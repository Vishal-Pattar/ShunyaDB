use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use shunyadb_core::{
    AppError, DatabaseEngine,
    connections::{ConnectionInput, ConnectionProfile, EnvironmentTag, SslMode},
    safety::{AuditEntry, StatementKind, truncate_preview},
};
use uuid::Uuid;

/// Local SQLite store for non-sensitive connection metadata and audit logs.
#[derive(Debug, Clone)]
pub struct SqliteStore {
    db_path: PathBuf,
}

impl SqliteStore {
    /// Opens (and migrates if needed) the local `SQLite` database at `db_path`.
    pub fn init(db_path: PathBuf) -> Result<Self, AppError> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| AppError::StorageError(format!("failed to create data dir: {e}")))?;
        }
        let conn = Self::open_conn(&db_path)?;
        Self::migrate(&conn)?;
        Ok(Self { db_path })
    }

    fn open_conn(path: &Path) -> Result<Connection, AppError> {
        let conn = Connection::open(path)
            .map_err(|e| AppError::StorageError(format!("failed to open sqlite db: {e}")))?;
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(|e| AppError::StorageError(format!("failed to enable WAL: {e}")))?;
        conn.pragma_update(None, "foreign_keys", "ON")
            .map_err(|e| AppError::StorageError(format!("failed to enable FKs: {e}")))?;
        Ok(conn)
    }

    fn migrate(conn: &Connection) -> Result<(), AppError> {
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(|e| AppError::StorageError(format!("failed to read user_version: {e}")))?;

        if version < 1 {
            conn.execute_batch(
                "
                CREATE TABLE IF NOT EXISTS connections (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    host TEXT NOT NULL,
                    port INTEGER NOT NULL,
                    database_name TEXT NOT NULL,
                    username TEXT NOT NULL,
                    environment TEXT NOT NULL,
                    ssl_mode TEXT NOT NULL,
                    read_only_default INTEGER NOT NULL DEFAULT 0,
                    has_secret INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audit_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp_utc TEXT NOT NULL,
                    connection_id TEXT NOT NULL,
                    connection_name TEXT NOT NULL,
                    environment TEXT NOT NULL,
                    statement_kind TEXT NOT NULL,
                    statement_preview TEXT NOT NULL,
                    status TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_audit_log_ts ON audit_log(id DESC);
                PRAGMA user_version = 1;
                ",
            )
            .map_err(|e| AppError::StorageError(format!("migration v1 failed: {e}")))?;
        }
        Ok(())
    }

    pub fn list_connections(&self) -> Result<Vec<ConnectionProfile>, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, engine, host, port, database_name, username, environment,
                        ssl_mode, read_only_default, has_secret, created_at, updated_at
                 FROM connections
                 ORDER BY name COLLATE NOCASE ASC",
            )
            .map_err(|e| AppError::StorageError(format!("prepare list_connections: {e}")))?;

        let rows = stmt
            .query_map([], map_connection_row)
            .map_err(|e| AppError::StorageError(format!("query list_connections: {e}")))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| AppError::StorageError(format!("read row: {e}")))?);
        }
        Ok(out)
    }

    pub fn get_connection(&self, id: &str) -> Result<ConnectionProfile, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        conn.query_row(
            "SELECT id, name, engine, host, port, database_name, username, environment,
                    ssl_mode, read_only_default, has_secret, created_at, updated_at
             FROM connections
             WHERE id = ?1",
            params![id],
            map_connection_row,
        )
        .optional()
        .map_err(|e| AppError::StorageError(format!("get_connection: {e}")))?
        .ok_or_else(|| AppError::NotFound(format!("connection {id} not found")))
    }

    pub fn upsert_connection(
        &self,
        input: &ConnectionInput,
        has_secret: bool,
    ) -> Result<ConnectionProfile, AppError> {
        let trimmed_name = input.name.trim();
        if trimmed_name.is_empty() {
            return Err(AppError::InvalidInput(
                "connection name cannot be empty".to_owned(),
            ));
        }

        let conn = Self::open_conn(&self.db_path)?;
        let now = Utc::now().to_rfc3339();
        let id = input
            .id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let read_only_default = i64::from(input.environment == EnvironmentTag::Prod);

        let existing_created_at: Option<String> = conn
            .query_row(
                "SELECT created_at FROM connections WHERE id = ?1",
                params![&id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| AppError::StorageError(format!("check existing connection: {e}")))?;

        let created_at = existing_created_at.unwrap_or_else(|| now.clone());

        conn.execute(
            "INSERT INTO connections (
                id, name, engine, host, port, database_name, username,
                environment, ssl_mode, read_only_default, has_secret, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                engine = excluded.engine,
                host = excluded.host,
                port = excluded.port,
                database_name = excluded.database_name,
                username = excluded.username,
                environment = excluded.environment,
                ssl_mode = excluded.ssl_mode,
                read_only_default = excluded.read_only_default,
                has_secret = excluded.has_secret,
                updated_at = excluded.updated_at",
            params![
                id,
                trimmed_name,
                input.engine.as_str(),
                input.host.trim(),
                i64::from(input.port),
                input.database.trim(),
                input.username.trim(),
                input.environment.as_str(),
                input.ssl_mode.as_str(),
                read_only_default,
                i64::from(has_secret),
                created_at,
                now,
            ],
        )
        .map_err(|e| AppError::StorageError(format!("upsert_connection: {e}")))?;

        self.get_connection(&id)
    }

    pub fn delete_connection(&self, id: &str) -> Result<(), AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let affected = conn
            .execute("DELETE FROM connections WHERE id = ?1", params![id])
            .map_err(|e| AppError::StorageError(format!("delete_connection: {e}")))?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("connection {id} not found")));
        }
        Ok(())
    }

    pub fn record_audit(
        &self,
        connection_id: &str,
        connection_name: &str,
        environment: EnvironmentTag,
        kind: StatementKind,
        statement: &str,
        status: &str,
    ) -> Result<AuditEntry, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let ts = Utc::now().to_rfc3339();
        let preview = truncate_preview(statement, 160);

        conn.execute(
            "INSERT INTO audit_log (
                timestamp_utc, connection_id, connection_name,
                environment, statement_kind, statement_preview, status
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                ts,
                connection_id,
                connection_name,
                environment.as_str(),
                kind.as_str(),
                preview,
                status,
            ],
        )
        .map_err(|e| AppError::StorageError(format!("record_audit: {e}")))?;

        let id = conn.last_insert_rowid().to_string();
        Ok(AuditEntry {
            id,
            timestamp_utc: ts,
            connection_id: connection_id.to_owned(),
            connection_name: connection_name.to_owned(),
            environment,
            statement_kind: kind,
            statement_preview: preview,
            status: status.to_owned(),
        })
    }

    pub fn list_audit_log(&self, limit: u32) -> Result<Vec<AuditEntry>, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let mut stmt = conn
            .prepare(
                "SELECT id, timestamp_utc, connection_id, connection_name,
                        environment, statement_kind, statement_preview, status
                 FROM audit_log
                 ORDER BY id DESC
                 LIMIT ?1",
            )
            .map_err(|e| AppError::StorageError(format!("prepare list_audit_log: {e}")))?;

        let rows = stmt
            .query_map(params![i64::from(limit)], |row| {
                let env_raw: String = row.get(4)?;
                let kind_raw: String = row.get(5)?;
                let environment = EnvironmentTag::parse(&env_raw).map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        4,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?;
                let statement_kind = StatementKind::parse(&kind_raw).map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        5,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?;
                let row_id: i64 = row.get(0)?;
                Ok(AuditEntry {
                    id: row_id.to_string(),
                    timestamp_utc: row.get(1)?,
                    connection_id: row.get(2)?,
                    connection_name: row.get(3)?,
                    environment,
                    statement_kind,
                    statement_preview: row.get(6)?,
                    status: row.get(7)?,
                })
            })
            .map_err(|e| AppError::StorageError(format!("query list_audit_log: {e}")))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| AppError::StorageError(format!("read audit row: {e}")))?);
        }
        Ok(out)
    }
}

fn map_connection_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ConnectionProfile> {
    let engine_raw: String = row.get(2)?;
    let env_raw: String = row.get(7)?;
    let ssl_raw: String = row.get(8)?;
    let port_i64: i64 = row.get(4)?;
    let ro_i64: i64 = row.get(9)?;
    let has_secret_i64: i64 = row.get(10)?;

    let engine = DatabaseEngine::parse(&engine_raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(2, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let environment = EnvironmentTag::parse(&env_raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(7, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let ssl_mode = SslMode::parse(&ssl_raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(8, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let port = u16::try_from(port_i64).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Integer, Box::new(e))
    })?;

    Ok(ConnectionProfile {
        id: row.get(0)?,
        name: row.get(1)?,
        engine,
        host: row.get(3)?,
        port,
        database: row.get(5)?,
        username: row.get(6)?,
        environment,
        ssl_mode,
        read_only_default: ro_i64 != 0,
        has_secret: has_secret_i64 != 0,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_store(name: &str) -> (SqliteStore, PathBuf) {
        let dir = std::env::temp_dir().join(format!("shunyadb_test_{}_{}", name, Uuid::new_v4()));
        let db_path = dir.join("test.db");
        let store = SqliteStore::init(db_path.clone())
            .unwrap_or_else(|e| panic!("failed to init store: {e}"));
        (store, dir)
    }

    #[test]
    fn connection_crud_and_audit_log_persist_without_secrets() {
        let (store, dir) = temp_store("crud");

        let input = ConnectionInput {
            id: None,
            name: "Prod Analytics".to_owned(),
            engine: DatabaseEngine::Postgres,
            host: "db.prod.internal".to_owned(),
            port: 5432,
            database: "analytics".to_owned(),
            username: "readonly_user".to_owned(),
            environment: EnvironmentTag::Prod,
            ssl_mode: SslMode::Require,
            secret: Some("super_secret_pw".to_owned()),
        };

        let saved = store
            .upsert_connection(&input, true)
            .unwrap_or_else(|e| panic!("upsert failed: {e}"));
        assert!(saved.read_only_default);
        assert!(saved.has_secret);

        let all = store
            .list_connections()
            .unwrap_or_else(|e| panic!("list failed: {e}"));
        assert_eq!(all.len(), 1);

        let entry = store
            .record_audit(
                &saved.id,
                &saved.name,
                saved.environment,
                StatementKind::Read,
                "SELECT count(*) FROM events",
                "ok",
            )
            .unwrap_or_else(|e| panic!("audit failed: {e}"));
        assert_eq!(entry.statement_kind, StatementKind::Read);

        let logs = store
            .list_audit_log(10)
            .unwrap_or_else(|e| panic!("list audit failed: {e}"));
        assert_eq!(logs.len(), 1);

        store
            .delete_connection(&saved.id)
            .unwrap_or_else(|e| panic!("delete failed: {e}"));
        let after = store
            .list_connections()
            .unwrap_or_else(|e| panic!("list after delete failed: {e}"));
        assert_eq!(after.len(), 0);

        let _ = std::fs::remove_dir_all(dir);
    }
}
