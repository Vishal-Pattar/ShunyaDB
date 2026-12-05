mod safety;
mod secrets;
mod storage;

use std::{path::PathBuf, sync::Arc, time::Instant};

use rusqlite::Connection;
use shunyadb_core::{
    AppError, AppInfo, DatabaseEngine, ErrorPayload,
    connections::{ConnectionInput, ConnectionProfile, ConnectionTestResult, SecretStore},
    safety::{AuditEntry, SessionSafetyState, StatementKind},
};
use tauri::{Manager, State};
use tauri_specta::{Builder, collect_commands};
use tokio::{net::TcpStream, task::spawn_blocking, time::Duration};
use tracing_subscriber::EnvFilter;
use uuid::Uuid;

use crate::{safety::SafetyManager, secrets::KeyringSecretStore, storage::SqliteStore};

#[derive(Debug)]
pub struct AppState {
    pub store: Arc<SqliteStore>,
    pub secrets: Arc<KeyringSecretStore>,
    pub safety: Arc<SafetyManager>,
}

fn map_err(err: &AppError) -> ErrorPayload {
    ErrorPayload::from(err)
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::unnecessary_wraps)]
fn get_app_info() -> Result<AppInfo, ErrorPayload> {
    Ok(AppInfo {
        name: "ShunyaDB".to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        phase: "Phase 1 — Connections, Secrets & Production Safety".to_owned(),
        engines: vec![
            shunyadb_driver_postgres::engine(),
            shunyadb_driver_mongo::engine(),
            DatabaseEngine::Sqlite,
        ],
    })
}

#[tauri::command]
#[specta::specta]
async fn list_connections(
    state: State<'_, AppState>,
) -> Result<Vec<ConnectionProfile>, ErrorPayload> {
    let store = Arc::clone(&state.store);
    spawn_blocking(move || store.list_connections())
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
}

#[tauri::command]
#[specta::specta]
async fn save_connection(
    state: State<'_, AppState>,
    mut input: ConnectionInput,
) -> Result<ConnectionProfile, ErrorPayload> {
    let id = input
        .id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    input.id = Some(id.clone());

    let store = Arc::clone(&state.store);
    let secrets = Arc::clone(&state.secrets);

    spawn_blocking(move || {
        let mut has_secret = secrets.get_secret(&id)?.is_some();
        if let Some(secret) = input.secret.as_deref()
            && !secret.is_empty()
        {
            secrets.set_secret(&id, secret)?;
            has_secret = true;
        }
        store.upsert_connection(&input, has_secret)
    })
    .await
    .map_err(|_| map_err(&AppError::Internal))?
    .map_err(|e| map_err(&e))
}

#[tauri::command]
#[specta::specta]
async fn delete_connection(state: State<'_, AppState>, id: String) -> Result<(), ErrorPayload> {
    let active = state.safety.get_active().await;
    if active.as_ref().is_some_and(|s| s.connection_id == id) {
        state.safety.clear_active().await;
    }

    let store = Arc::clone(&state.store);
    let secrets = Arc::clone(&state.secrets);
    spawn_blocking(move || {
        store.delete_connection(&id)?;
        secrets.delete_secret(&id)
    })
    .await
    .map_err(|_| map_err(&AppError::Internal))?
    .map_err(|e| map_err(&e))
}

#[tauri::command]
#[specta::specta]
async fn test_connection(
    state: State<'_, AppState>,
    id: String,
) -> Result<ConnectionTestResult, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let profile = spawn_blocking(move || store.get_connection(&id))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))?;

    let started = Instant::now();
    match profile.engine {
        DatabaseEngine::Sqlite => {
            let db_path = PathBuf::from(profile.database.trim());
            if db_path.as_os_str().is_empty() {
                return Err(map_err(&AppError::InvalidInput(
                    "SQLite file path is required".to_owned(),
                )));
            }
            spawn_blocking(move || -> Result<(), AppError> {
                let conn = Connection::open(&db_path)
                    .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
                conn.query_row("SELECT 1", [], |row| row.get::<_, i64>(0))
                    .map_err(|e| {
                        AppError::ConnectionFailed(format!("SQLite health query failed: {e}"))
                    })?;
                Ok(())
            })
            .await
            .map_err(|_| map_err(&AppError::Internal))?
            .map_err(|e| map_err(&e))?;

            let latency_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
            Ok(ConnectionTestResult {
                ok: true,
                latency_ms,
                message: "SQLite database opened and verified.".to_owned(),
            })
        }
        DatabaseEngine::Postgres | DatabaseEngine::MongoDb => {
            let addr = format!("{}:{}", profile.host.trim(), profile.port);
            let connect_res =
                tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addr)).await;

            let latency_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
            match connect_res {
                Ok(Ok(_stream)) => Ok(ConnectionTestResult {
                    ok: true,
                    latency_ms,
                    message: format!("TCP reachable at {addr}."),
                }),
                Ok(Err(e)) => Err(map_err(&AppError::ConnectionFailed(format!(
                    "could not reach {addr}: {e}"
                )))),
                Err(_) => Err(map_err(&AppError::ConnectionFailed(format!(
                    "connection to {addr} timed out after 5s"
                )))),
            }
        }
    }
}

#[tauri::command]
#[specta::specta]
async fn connect_session(
    state: State<'_, AppState>,
    id: String,
) -> Result<SessionSafetyState, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let profile = spawn_blocking(move || store.get_connection(&id))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))?;

    let session = state.safety.set_active(&profile).await;
    let audit_store = Arc::clone(&state.store);
    let conn_id = profile.id.clone();
    let conn_name = profile.name.clone();
    let env = profile.environment;

    let _ = spawn_blocking(move || {
        audit_store.record_audit(
            &conn_id,
            &conn_name,
            env,
            StatementKind::Read,
            "SESSION CONNECT",
            "ok",
        )
    })
    .await;

    Ok(session)
}

#[tauri::command]
#[specta::specta]
async fn disconnect_session(state: State<'_, AppState>) -> Result<(), ErrorPayload> {
    state.safety.clear_active().await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn get_active_session(
    state: State<'_, AppState>,
) -> Result<Option<SessionSafetyState>, ErrorPayload> {
    Ok(state.safety.get_active().await)
}

#[tauri::command]
#[specta::specta]
async fn unlock_prod_writes(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<SessionSafetyState, ErrorPayload> {
    let updated = state
        .safety
        .unlock_prod_writes(&connection_id)
        .await
        .map_err(|e| map_err(&e))?;

    let audit_store = Arc::clone(&state.store);
    let conn_id = updated.connection_id.clone();
    let conn_name = updated.connection_name.clone();
    let env = updated.environment;
    let _ = spawn_blocking(move || {
        audit_store.record_audit(
            &conn_id,
            &conn_name,
            env,
            StatementKind::Write,
            "SESSION UNLOCK PROD WRITES",
            "unlocked",
        )
    })
    .await;

    Ok(updated)
}

#[tauri::command]
#[specta::specta]
async fn lock_prod_writes(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<SessionSafetyState, ErrorPayload> {
    let updated = state
        .safety
        .lock_prod_writes(&connection_id)
        .await
        .map_err(|e| map_err(&e))?;

    let audit_store = Arc::clone(&state.store);
    let conn_id = updated.connection_id.clone();
    let conn_name = updated.connection_name.clone();
    let env = updated.environment;
    let _ = spawn_blocking(move || {
        audit_store.record_audit(
            &conn_id,
            &conn_name,
            env,
            StatementKind::Read,
            "SESSION LOCK PROD WRITES",
            "locked",
        )
    })
    .await;

    Ok(updated)
}

#[tauri::command]
#[specta::specta]
async fn list_audit_log(
    state: State<'_, AppState>,
    limit: Option<u32>,
) -> Result<Vec<AuditEntry>, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let max_rows = limit.unwrap_or(50).min(500);
    spawn_blocking(move || store.list_audit_log(max_rows))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
}

fn init_tracing() {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let _ = tracing_subscriber::fmt().with_env_filter(filter).try_init();
}

fn build_specta() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new().commands(collect_commands![
        get_app_info,
        list_connections,
        save_connection,
        delete_connection,
        test_connection,
        connect_session,
        disconnect_session,
        get_active_session,
        unlock_prod_writes,
        lock_prod_writes,
        list_audit_log,
    ])
}

/// Starts the Tauri application runtime.
pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    init_tracing();
    let builder = build_specta();

    #[cfg(debug_assertions)]
    builder.export(
        specta_typescript::Typescript::default(),
        "../src/bindings.ts",
    )?;

    tauri::Builder::default()
        .invoke_handler(builder.invoke_handler())
        .setup(move |app| {
            builder.mount_events(app);
            let data_dir = app.path().app_data_dir()?;
            let db_path = data_dir.join("shunyadb.db");
            let store = Arc::new(SqliteStore::init(db_path)?);
            app.manage(AppState {
                store,
                secrets: Arc::new(KeyringSecretStore),
                safety: Arc::new(SafetyManager::default()),
            });
            tracing::info!("ShunyaDB initialized");
            Ok(())
        })
        .run(tauri::generate_context!())?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn get_app_info_returns_expected_engines() {
        let info = get_app_info().unwrap_or_else(|e| panic!("unexpected error: {e:?}"));
        assert_eq!(info.name, "ShunyaDB");
        assert_eq!(info.engines.len(), 3);
    }

    #[test]
    fn export_typescript_bindings_succeeds() {
        let builder = build_specta();
        let bindings_path = std::path::Path::new("../src/bindings.ts");
        let res = builder.export(specta_typescript::Typescript::default(), bindings_path);
        assert!(res.is_ok(), "bindings export failed: {res:?}");
        assert!(bindings_path.exists(), "bindings.ts was not created");
    }
}
