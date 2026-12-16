use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use shunyadb_core::{
    AppError, DatabaseEngine,
    connections::{ConnectionInput, ConnectionProfile, EnvironmentTag, SshAuthType, SslMode},
    query::{QueryHistoryItem, SaveQueryInput, SavedQuery},
    safety::{AuditEntry, StatementKind, truncate_preview},
};
use uuid::Uuid;

/// Paginated local audit log response.
#[derive(Debug, Clone, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogPage {
    pub entries: Vec<AuditEntry>,
    pub total: u32,
}

/// Local SQLite store for non-sensitive connection metadata and audit logs.
#[derive(Debug, Clone)]
pub struct SqliteStore {
    db_path: PathBuf,
}

/// Input for recording a query execution in local `SQLite` history.
#[derive(Debug)]
pub struct NewQueryHistory<'a> {
    pub connection_id: &'a str,
    pub connection_name: &'a str,
    pub engine: DatabaseEngine,
    pub query_text: &'a str,
    pub collection: Option<&'a str>,
    pub status: &'a str,
    pub elapsed_ms: u32,
}

/// Built-in connection id for the first-run sample database.
pub const SAMPLE_CONNECTION_ID: &str = "sample-sqlite";
/// File name of the bundled sample database, next to the local store.
pub const SAMPLE_DB_FILE: &str = "sample.db";

/// Idempotent sample schema + data: safe to re-run against an existing
/// sample file (existing rows are kept, missing tables/rows are added).
const SAMPLE_SQL: &str = "
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL DEFAULT 'customer',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0,
    attributes TEXT
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    total REAL NOT NULL DEFAULT 0,
    ordered_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS support_tickets (
    id INTEGER PRIMARY KEY,
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    priority TEXT NOT NULL DEFAULT 'normal',
    assignee TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE VIEW IF NOT EXISTS order_summary AS
    SELECT o.id AS order_id, o.status, o.total, o.ordered_at,
           u.name AS customer, u.email AS customer_email
    FROM orders o JOIN users u ON u.id = o.user_id;

INSERT OR IGNORE INTO users (id, name, email, role, is_active, created_at) VALUES
    (1, 'Ada Lovelace', 'ada@example.com', 'admin', 1, '2025-01-15'),
    (2, 'Grace Hopper', 'grace@example.com', 'staff', 1, '2025-02-03'),
    (3, 'Alan Turing', 'alan@example.com', 'customer', 1, '2025-03-21'),
    (4, 'Edsger Dijkstra', 'edsger@example.com', 'customer', 1, '2025-05-10'),
    (5, 'Margaret Hamilton', 'margaret@example.com', 'staff', 1, '2025-06-28'),
    (6, 'Katherine Johnson', 'katherine@example.com', 'customer', 0, '2025-08-19'),
    (7, 'Donald Knuth', 'donald@example.com', 'customer', 1, '2025-10-02'),
    (8, 'Barbara Liskov', 'barbara@example.com', 'customer', 1, '2025-11-14');

INSERT OR IGNORE INTO products (id, sku, name, category, price, stock, attributes) VALUES
    (1, 'KB-001', 'Mechanical Keyboard', 'hardware', 129.99, 42, '{\"switches\":\"hot-swap\",\"layout\":\"75%\"}'),
    (2, 'MS-002', 'Wireless Mouse', 'hardware', 59.50, 120, '{\"dpi\":26000}'),
    (3, 'MN-003', '27 inch 4K Monitor', 'hardware', 399.00, 15, NULL),
    (4, 'BK-101', 'Database Internals', 'books', 54.95, 30, '{\"pages\":420}'),
    (5, 'BK-102', 'Designing Data-Intensive Apps', 'books', 64.00, 22, '{\"pages\":616}'),
    (6, 'CH-201', 'USB-C Dock', 'hardware', 89.99, 0, '{\"ports\":7}'),
    (7, 'NT-301', 'Linen Notebook', 'stationery', 12.25, 200, NULL),
    (8, 'PN-302', 'Gel Pen Pack', 'stationery', 8.90, 350, '{\"count\":12}');

INSERT OR IGNORE INTO orders (id, user_id, status, total, ordered_at) VALUES
    (1, 1, 'paid', 189.49, '2026-01-05'),
    (2, 3, 'paid', 399.00, '2026-01-12'),
    (3, 4, 'pending', 54.95, '2026-02-02'),
    (4, 2, 'shipped', 139.89, '2026-02-18'),
    (5, 5, 'paid', 64.00, '2026-03-03'),
    (6, 7, 'cancelled', 8.90, '2026-03-15'),
    (7, 8, 'paid', 218.98, '2026-04-01'),
    (8, 1, 'shipped', 12.25, '2026-04-22'),
    (9, 3, 'pending', 89.99, '2026-05-09'),
    (10, 6, 'paid', 129.99, '2026-05-30');

INSERT OR IGNORE INTO order_items (id, order_id, product_id, quantity, unit_price) VALUES
    (1, 1, 1, 1, 129.99),
    (2, 1, 2, 1, 59.50),
    (3, 2, 3, 1, 399.00),
    (4, 3, 4, 1, 54.95),
    (5, 4, 1, 1, 129.99),
    (6, 4, 7, 1, 12.25),
    (7, 5, 5, 1, 64.00),
    (8, 6, 8, 1, 8.90),
    (9, 7, 4, 2, 54.95),
    (10, 7, 5, 1, 64.00),
    (11, 8, 7, 1, 12.25),
    (12, 9, 6, 1, 89.99),
    (13, 10, 1, 1, 129.99);

INSERT OR IGNORE INTO support_tickets (id, subject, status, priority, assignee, created_at) VALUES
    (1, 'Keyboard spacebar double-fires', 'open', 'high', 'grace@example.com', '2026-05-31'),
    (2, 'Invoice copy for order 7', 'closed', 'normal', NULL, '2026-04-03'),
    (3, 'Monitor dead pixel', 'open', 'normal', NULL, '2026-05-10'),
    (4, 'Dock firmware update', 'in_progress', 'low', 'margaret@example.com', '2026-05-20'),
    (5, 'Bulk order quote', 'open', 'normal', NULL, '2026-05-28');
";

impl SqliteStore {
    /// Directory holding the local store (and the sample database file).
    #[must_use]
    pub fn db_dir(&self) -> PathBuf {
        self.db_path
            .parent()
            .map_or_else(|| PathBuf::from("."), Path::to_path_buf)
    }

    /// Ensures the bundled sample SQLite database and its connection
    /// profile exist, creating them on first use. Safe to call repeatedly:
    /// an existing sample file/profile is reused as-is.
    pub fn ensure_sample_database(&self) -> Result<ConnectionProfile, AppError> {
        let sample_path = self.db_dir().join(SAMPLE_DB_FILE);
        {
            let conn = Connection::open(&sample_path).map_err(|e| {
                AppError::StorageError(format!("failed to open sample database: {e}"))
            })?;
            conn.execute_batch(SAMPLE_SQL).map_err(|e| {
                AppError::StorageError(format!("failed to seed sample database: {e}"))
            })?;
        }
        if let Ok(existing) = self.get_connection(SAMPLE_CONNECTION_ID) {
            return Ok(existing);
        }
        self.upsert_connection(
            &ConnectionInput {
                id: Some(SAMPLE_CONNECTION_ID.to_owned()),
                name: "Sample Database (SQLite)".to_owned(),
                engine: DatabaseEngine::Sqlite,
                host: "local".to_owned(),
                port: 0,
                database: sample_path.to_string_lossy().into_owned(),
                username: String::new(),
                environment: EnvironmentTag::Dev,
                ssl_mode: SslMode::Disable,
                ssh_enabled: false,
                ssh_host: String::new(),
                ssh_port: 0,
                ssh_username: String::new(),
                ssh_auth_type: shunyadb_core::connections::SshAuthType::Password,
                ssh_key_path: String::new(),
                ssh_secret: None,
                read_only_default: false,
                secret: None,
            },
            false,
            false,
        )
    }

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

        if version < 2 {
            conn.execute_batch(
                "
                CREATE TABLE IF NOT EXISTS query_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    connection_id TEXT NOT NULL,
                    connection_name TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    query_text TEXT NOT NULL,
                    collection_name TEXT,
                    executed_at_utc TEXT NOT NULL,
                    status TEXT NOT NULL,
                    elapsed_ms INTEGER NOT NULL DEFAULT 0
                );

                CREATE INDEX IF NOT EXISTS idx_query_history_ts ON query_history(id DESC);

                CREATE TABLE IF NOT EXISTS saved_queries (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    query_text TEXT NOT NULL,
                    collection_name TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                PRAGMA user_version = 2;
                ",
            )
            .map_err(|e| AppError::StorageError(format!("migration v2 failed: {e}")))?;
        }

        if version < 3 {
            conn.execute_batch(
                "
                ALTER TABLE connections ADD COLUMN ssh_enabled INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE connections ADD COLUMN ssh_host TEXT NOT NULL DEFAULT '';
                ALTER TABLE connections ADD COLUMN ssh_port INTEGER NOT NULL DEFAULT 22;
                ALTER TABLE connections ADD COLUMN ssh_username TEXT NOT NULL DEFAULT '';
                ALTER TABLE connections ADD COLUMN ssh_auth_type TEXT NOT NULL DEFAULT 'password';
                ALTER TABLE connections ADD COLUMN ssh_key_path TEXT NOT NULL DEFAULT '';
                ALTER TABLE connections ADD COLUMN has_ssh_secret INTEGER NOT NULL DEFAULT 0;

                PRAGMA user_version = 3;
                ",
            )
            .map_err(|e| AppError::StorageError(format!("migration v3 failed: {e}")))?;
        }
        Ok(())
    }

    pub fn list_connections(&self) -> Result<Vec<ConnectionProfile>, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, engine, host, port, database_name, username, environment,
                        ssl_mode, read_only_default, has_secret, created_at, updated_at,
                        ssh_enabled, ssh_host, ssh_port, ssh_username, ssh_auth_type,
                        ssh_key_path, has_ssh_secret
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
                    ssl_mode, read_only_default, has_secret, created_at, updated_at,
                    ssh_enabled, ssh_host, ssh_port, ssh_username, ssh_auth_type,
                    ssh_key_path, has_ssh_secret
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
        has_ssh_secret: bool,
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
        let read_only_default =
            i64::from(input.read_only_default || input.environment == EnvironmentTag::Prod);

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
                environment, ssl_mode, read_only_default, has_secret, created_at, updated_at,
                ssh_enabled, ssh_host, ssh_port, ssh_username, ssh_auth_type, ssh_key_path,
                has_ssh_secret
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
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
                ssh_enabled = excluded.ssh_enabled,
                ssh_host = excluded.ssh_host,
                ssh_port = excluded.ssh_port,
                ssh_username = excluded.ssh_username,
                ssh_auth_type = excluded.ssh_auth_type,
                ssh_key_path = excluded.ssh_key_path,
                has_ssh_secret = excluded.has_ssh_secret,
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
                i64::from(input.ssh_enabled),
                input.ssh_host.trim(),
                i64::from(if input.ssh_port == 0 { 22 } else { input.ssh_port }),
                input.ssh_username.trim(),
                input.ssh_auth_type.as_str(),
                input.ssh_key_path.trim(),
                i64::from(has_ssh_secret),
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

    pub fn list_audit_log(&self, limit: u32, offset: u32) -> Result<AuditLogPage, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let total_i64: i64 = conn
            .query_row("SELECT COUNT(*) FROM audit_log", [], |row| row.get(0))
            .map_err(|e| AppError::StorageError(format!("count audit_log: {e}")))?;
        let total = u32::try_from(total_i64.max(0)).unwrap_or(u32::MAX);

        let mut stmt = conn
            .prepare(
                "SELECT id, timestamp_utc, connection_id, connection_name,
                        environment, statement_kind, statement_preview, status
                 FROM audit_log
                 ORDER BY id DESC
                 LIMIT ?1 OFFSET ?2",
            )
            .map_err(|e| AppError::StorageError(format!("prepare list_audit_log: {e}")))?;

        let rows = stmt
            .query_map(params![i64::from(limit), i64::from(offset)], |row| {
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

        let mut entries = Vec::new();
        for row in rows {
            entries.push(row.map_err(|e| AppError::StorageError(format!("read audit row: {e}")))?);
        }
        Ok(AuditLogPage { entries, total })
    }

    pub fn record_query_history(&self, entry: &NewQueryHistory<'_>) -> Result<(), AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let ts = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO query_history (
                connection_id, connection_name, engine, query_text,
                collection_name, executed_at_utc, status, elapsed_ms
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                entry.connection_id,
                entry.connection_name,
                entry.engine.as_str(),
                entry.query_text,
                entry.collection,
                ts,
                entry.status,
                i64::from(entry.elapsed_ms),
            ],
        )
        .map_err(|e| AppError::StorageError(format!("record_query_history: {e}")))?;
        Ok(())
    }

    pub fn list_query_history(&self, limit: u32) -> Result<Vec<QueryHistoryItem>, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let mut stmt = conn
            .prepare(
                "SELECT id, connection_id, connection_name, engine, query_text,
                        collection_name, executed_at_utc, status, elapsed_ms
                 FROM query_history
                 ORDER BY id DESC
                 LIMIT ?1",
            )
            .map_err(|e| AppError::StorageError(format!("prepare list_query_history: {e}")))?;

        let rows = stmt
            .query_map(params![i64::from(limit)], |row| {
                let row_id: i64 = row.get(0)?;
                let engine_raw: String = row.get(3)?;
                let elapsed_i64: i64 = row.get(8)?;
                let engine = DatabaseEngine::parse(&engine_raw).map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        3,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?;
                Ok(QueryHistoryItem {
                    id: row_id.to_string(),
                    connection_id: row.get(1)?,
                    connection_name: row.get(2)?,
                    engine,
                    query_text: row.get(4)?,
                    collection: row.get(5)?,
                    executed_at_utc: row.get(6)?,
                    status: row.get(7)?,
                    elapsed_ms: u32::try_from(elapsed_i64).unwrap_or(0),
                })
            })
            .map_err(|e| AppError::StorageError(format!("query list_query_history: {e}")))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| AppError::StorageError(format!("read history row: {e}")))?);
        }
        Ok(out)
    }

    pub fn upsert_saved_query(&self, input: &SaveQueryInput) -> Result<SavedQuery, AppError> {
        let trimmed_name = input.name.trim();
        if trimmed_name.is_empty() {
            return Err(AppError::InvalidInput(
                "saved query name cannot be empty".to_owned(),
            ));
        }

        let conn = Self::open_conn(&self.db_path)?;
        let now = Utc::now().to_rfc3339();
        let id = input
            .id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let existing_created_at: Option<String> = conn
            .query_row(
                "SELECT created_at FROM saved_queries WHERE id = ?1",
                params![&id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| AppError::StorageError(format!("check saved_query: {e}")))?;
        let created_at = existing_created_at.unwrap_or_else(|| now.clone());

        conn.execute(
            "INSERT INTO saved_queries (
                id, name, engine, query_text, collection_name, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                engine = excluded.engine,
                query_text = excluded.query_text,
                collection_name = excluded.collection_name,
                updated_at = excluded.updated_at",
            params![
                id,
                trimmed_name,
                input.engine.as_str(),
                input.query_text,
                input.collection,
                created_at,
                now,
            ],
        )
        .map_err(|e| AppError::StorageError(format!("upsert_saved_query: {e}")))?;

        Ok(SavedQuery {
            id,
            name: trimmed_name.to_owned(),
            engine: input.engine,
            query_text: input.query_text.clone(),
            collection: input.collection.clone(),
            created_at,
            updated_at: now,
        })
    }

    pub fn list_saved_queries(&self) -> Result<Vec<SavedQuery>, AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, engine, query_text, collection_name, created_at, updated_at
                 FROM saved_queries
                 ORDER BY updated_at DESC",
            )
            .map_err(|e| AppError::StorageError(format!("prepare list_saved_queries: {e}")))?;

        let rows = stmt
            .query_map([], |row| {
                let engine_raw: String = row.get(2)?;
                let engine = DatabaseEngine::parse(&engine_raw).map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        2,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?;
                Ok(SavedQuery {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    engine,
                    query_text: row.get(3)?,
                    collection: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            })
            .map_err(|e| AppError::StorageError(format!("query list_saved_queries: {e}")))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| AppError::StorageError(format!("read saved query: {e}")))?);
        }
        Ok(out)
    }

    pub fn delete_saved_query(&self, id: &str) -> Result<(), AppError> {
        let conn = Self::open_conn(&self.db_path)?;
        let affected = conn
            .execute("DELETE FROM saved_queries WHERE id = ?1", params![id])
            .map_err(|e| AppError::StorageError(format!("delete_saved_query: {e}")))?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("saved query {id} not found")));
        }
        Ok(())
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
    let ssh_auth_raw: String = row.get(17)?;
    let ssh_auth_type = SshAuthType::parse(&ssh_auth_raw).unwrap_or_default();
    let ssh_port_i64: i64 = row.get(15)?;
    let ssh_port = u16::try_from(ssh_port_i64).unwrap_or(22);
    let ssh_enabled_i64: i64 = row.get(13)?;
    let has_ssh_secret_i64: i64 = row.get(19)?;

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
        ssh_enabled: ssh_enabled_i64 != 0,
        ssh_host: row.get(14)?,
        ssh_port,
        ssh_username: row.get(16)?,
        ssh_auth_type,
        ssh_key_path: row.get(18)?,
        has_ssh_secret: has_ssh_secret_i64 != 0,
        ssh_secret: None,
        read_only_default: ro_i64 != 0,
        has_secret: has_secret_i64 != 0,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

#[cfg(test)]
mod tests {
    use shunyadb_core::query::SchemaItemKind;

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
            ssh_enabled: true,
            ssh_host: "jump.internal".to_owned(),
            ssh_port: 2222,
            ssh_username: "deploy".to_owned(),
            ssh_auth_type: SshAuthType::PrivateKey,
            ssh_key_path: "/home/deploy/.ssh/id_ed25519".to_owned(),
            ssh_secret: Some("key-passphrase".to_owned()),
            read_only_default: true,
            secret: Some("super_secret_pw".to_owned()),
        };

        let saved = store
            .upsert_connection(&input, true, true)
            .unwrap_or_else(|e| panic!("upsert failed: {e}"));
        assert!(saved.read_only_default);
        assert!(saved.has_secret);
        assert!(saved.ssh_enabled);
        assert_eq!(saved.ssh_host, "jump.internal");
        assert_eq!(saved.ssh_port, 2222);
        assert_eq!(saved.ssh_auth_type, SshAuthType::PrivateKey);
        assert!(saved.has_ssh_secret);
        assert!(saved.ssh_secret.is_none());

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
            .list_audit_log(10, 0)
            .unwrap_or_else(|e| panic!("list audit failed: {e}"));
        assert_eq!(logs.total, 1);
        assert_eq!(logs.entries.len(), 1);

        store
            .delete_connection(&saved.id)
            .unwrap_or_else(|e| panic!("delete failed: {e}"));
        let after = store
            .list_connections()
            .unwrap_or_else(|e| panic!("list after delete failed: {e}"));
        assert_eq!(after.len(), 0);

        let _ = std::fs::remove_dir_all(dir);
    }

    fn sample_count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |row| row.get(0))
            .unwrap_or_else(|e| panic!("count query failed ({sql}): {e}"))
    }

    #[test]
    fn sample_database_seeds_once_and_is_idempotent() {
        let (store, dir) = temp_store("sample");

        let profile = store
            .ensure_sample_database()
            .unwrap_or_else(|e| panic!("seed failed: {e}"));
        assert_eq!(profile.id, SAMPLE_CONNECTION_ID);
        assert_eq!(profile.name, "Sample Database (SQLite)");
        assert_eq!(profile.engine, DatabaseEngine::Sqlite);
        assert_eq!(profile.host, "local");
        assert_eq!(profile.port, 0);
        assert!(!profile.has_secret);
        assert!(Path::new(&profile.database).exists());
        assert!(profile.database.ends_with(SAMPLE_DB_FILE));

        let conn = Connection::open(&profile.database)
            .unwrap_or_else(|e| panic!("open sample db failed: {e}"));
        assert_eq!(sample_count(&conn, "SELECT COUNT(*) FROM users"), 8);
        assert_eq!(sample_count(&conn, "SELECT COUNT(*) FROM products"), 8);
        assert_eq!(sample_count(&conn, "SELECT COUNT(*) FROM orders"), 10);
        assert_eq!(sample_count(&conn, "SELECT COUNT(*) FROM order_items"), 13);
        assert_eq!(
            sample_count(&conn, "SELECT COUNT(*) FROM support_tickets"),
            5
        );
        assert_eq!(
            sample_count(&conn, "SELECT COUNT(*) FROM order_summary"),
            10
        );
        // Referential integrity: no orphan orders, NULL assignees exist,
        // and every non-null product attribute is valid JSON.
        assert_eq!(
            sample_count(
                &conn,
                "SELECT COUNT(*) FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE u.id IS NULL"
            ),
            0
        );
        assert_eq!(
            sample_count(
                &conn,
                "SELECT COUNT(*) FROM support_tickets WHERE assignee IS NULL"
            ),
            3
        );
        assert_eq!(
            sample_count(
                &conn,
                "SELECT COUNT(*) FROM products WHERE attributes IS NOT NULL AND json_valid(attributes) = 0"
            ),
            0
        );

        // Second call reuses the same profile and does not duplicate data.
        let again = store
            .ensure_sample_database()
            .unwrap_or_else(|e| panic!("second seed failed: {e}"));
        assert_eq!(again.id, profile.id);
        assert_eq!(sample_count(&conn, "SELECT COUNT(*) FROM users"), 8);

        let all = store
            .list_connections()
            .unwrap_or_else(|e| panic!("list failed: {e}"));
        assert_eq!(all.len(), 1);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn sample_database_preserves_user_edits_and_recreates_deleted_profile() {
        let (store, dir) = temp_store("sample-edits");
        let profile = store
            .ensure_sample_database()
            .unwrap_or_else(|e| panic!("seed failed: {e}"));

        {
            let conn = Connection::open(&profile.database)
                .unwrap_or_else(|e| panic!("open sample db failed: {e}"));
            conn.execute("UPDATE users SET name = 'Renamed Person' WHERE id = 1", [])
                .unwrap_or_else(|e| panic!("update failed: {e}"));
            conn.execute(
                "INSERT INTO users (id, name, email, created_at) VALUES (99, 'Custom User', 'custom@example.com', '2026-01-01')",
                [],
            )
            .unwrap_or_else(|e| panic!("insert failed: {e}"));
        }

        store
            .delete_connection(SAMPLE_CONNECTION_ID)
            .unwrap_or_else(|e| panic!("delete profile failed: {e}"));

        let recreated = store
            .ensure_sample_database()
            .unwrap_or_else(|e| panic!("re-seed failed: {e}"));
        assert_eq!(recreated.id, SAMPLE_CONNECTION_ID);

        let conn = Connection::open(&recreated.database)
            .unwrap_or_else(|e| panic!("reopen sample db failed: {e}"));
        let name: String = conn
            .query_row("SELECT name FROM users WHERE id = 1", [], |row| row.get(0))
            .unwrap_or_else(|e| panic!("read renamed user failed: {e}"));
        assert_eq!(name, "Renamed Person");
        assert_eq!(sample_count(&conn, "SELECT COUNT(*) FROM users"), 9);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn sample_database_repairs_empty_existing_file() {
        let (store, dir) = temp_store("sample-empty");
        let sample_path = dir.join(SAMPLE_DB_FILE);
        std::fs::write(&sample_path, b"")
            .unwrap_or_else(|e| panic!("write empty file failed: {e}"));

        let profile = store
            .ensure_sample_database()
            .unwrap_or_else(|e| panic!("seed failed: {e}"));
        let conn = Connection::open(&profile.database)
            .unwrap_or_else(|e| panic!("open sample db failed: {e}"));
        assert_eq!(sample_count(&conn, "SELECT COUNT(*) FROM users"), 8);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn sample_database_lists_in_schema_explorer() {
        let (store, dir) = temp_store("sample-explorer");
        let profile = store
            .ensure_sample_database()
            .unwrap_or_else(|e| panic!("seed failed: {e}"));

        let items = crate::sqlite_driver::list_schema_items(Path::new(&profile.database))
            .unwrap_or_else(|e| panic!("list schema items failed: {e}"));
        let by_name = |name: &str| items.iter().find(|item| item.name == name);
        assert_eq!(
            by_name("users").map(|i| i.kind),
            Some(SchemaItemKind::Table)
        );
        assert_eq!(
            by_name("order_summary").map(|i| i.kind),
            Some(SchemaItemKind::View)
        );

        let _ = std::fs::remove_dir_all(dir);
    }
}
