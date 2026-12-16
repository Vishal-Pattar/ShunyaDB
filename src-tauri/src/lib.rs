mod safety;
mod secrets;
mod sqlite_driver;
mod storage;

use std::{collections::HashMap, path::PathBuf, sync::Arc, time::Instant};

use rusqlite::Connection;
use shunyadb_core::{
    AppError, AppInfo, DatabaseEngine, ErrorCode, ErrorPayload,
    connections::{ConnectionInput, ConnectionProfile, ConnectionTestResult, SecretStore},
    diagnostics::{
        ConnectionDiagnosticsReport, DiagnosticStepResult, DiagnosticStepStatus, diagnose_error,
    },
    query::{
        AlterColumnAction, AlterTableColumnRequest, CellUpdateRequest, CellValue, CollectionStats,
        CreateObjectRequest, DropObjectRequest, ExportFormat, IndexInfo, QueryHistoryItem,
        QueryRequest, QueryResult, RenameObjectRequest, SaveQueryInput, SavedQuery, SchemaItem,
        TableColumnInfo, TruncateObjectsRequest, TruncateTableDependencies, TruncateTarget,
    },
    safety::{
        SessionSafetyState, StatementKind, check_execution_allowed, classify_mongo, classify_sql,
    },
};
use tauri::{Manager, State};
use tauri_specta::{Builder, collect_commands};
use tokio::{net::TcpStream, sync::Mutex, task::spawn_blocking, time::Duration};
use tokio_util::sync::CancellationToken;
use tracing_subscriber::EnvFilter;
use uuid::Uuid;

use crate::{
    safety::SafetyManager,
    secrets::KeyringSecretStore,
    storage::{AuditLogPage, NewQueryHistory, SqliteStore},
};

#[derive(Debug)]
pub struct AppState {
    pub store: Arc<SqliteStore>,
    pub secrets: Arc<KeyringSecretStore>,
    pub safety: Arc<SafetyManager>,
    pub active_queries: Arc<Mutex<HashMap<String, CancellationToken>>>,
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
            shunyadb_driver_mysql::engine(),
            DatabaseEngine::Sqlite,
        ],
    })
}

#[tauri::command]
#[specta::specta]
async fn create_sample_database(
    state: State<'_, AppState>,
) -> Result<ConnectionProfile, ErrorPayload> {
    let store = Arc::clone(&state.store);
    spawn_blocking(move || store.ensure_sample_database())
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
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
        let mut has_ssh_secret = secrets.get_secret(&ssh_secret_key(&id))?.is_some();
        if let Some(ssh_secret) = input.ssh_secret.as_deref()
            && !ssh_secret.is_empty()
        {
            secrets.set_secret(&ssh_secret_key(&id), ssh_secret)?;
            has_ssh_secret = true;
        }
        store.upsert_connection(&input, has_secret, has_ssh_secret)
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
        secrets.delete_secret(&ssh_secret_key(&id))?;
        secrets.delete_secret(&id)
    })
    .await
    .map_err(|_| map_err(&AppError::Internal))?
    .map_err(|e| map_err(&e))
}

async fn verify_driver_ping(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<String, AppError> {
    match profile.engine {
        DatabaseEngine::Sqlite => {
            let db_path = PathBuf::from(profile.database.trim());
            spawn_blocking(move || -> Result<String, AppError> {
                let conn = Connection::open(&db_path)
                    .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
                conn.query_row("SELECT 1", [], |row| row.get::<_, i64>(0))
                    .map_err(|e| {
                        AppError::ConnectionFailed(format!("SQLite health query failed: {e}"))
                    })?;
                Ok("SQLite SELECT 1 health check passed.".to_owned())
            })
            .await
            .map_err(|_| AppError::Internal)?
        }
        DatabaseEngine::Postgres => {
            if profile.database.trim().is_empty() {
                let dbs = shunyadb_driver_postgres::list_databases(profile, secret, cancel).await?;
                Ok(format!("Authenticated & listed {} database(s).", dbs.len()))
            } else {
                let items =
                    shunyadb_driver_postgres::list_schema_items(profile, secret, cancel).await?;
                Ok(format!(
                    "Authenticated to '{}' & found {} schema object(s).",
                    profile.database,
                    items.len()
                ))
            }
        }
        DatabaseEngine::Mysql => {
            if profile.database.trim().is_empty() {
                let dbs = shunyadb_driver_mysql::list_databases(profile, secret, cancel).await?;
                Ok(format!("Authenticated & listed {} database(s).", dbs.len()))
            } else {
                let items =
                    shunyadb_driver_mysql::list_schema_items(profile, secret, cancel).await?;
                Ok(format!(
                    "Authenticated to '{}' & found {} schema object(s).",
                    profile.database,
                    items.len()
                ))
            }
        }
        DatabaseEngine::MongoDb => {
            if profile.database.trim().is_empty() {
                let dbs = shunyadb_driver_mongo::list_databases(profile, secret, cancel).await?;
                Ok(format!("Authenticated & listed {} database(s).", dbs.len()))
            } else {
                let cols = shunyadb_driver_mongo::list_collections(profile, secret, cancel).await?;
                Ok(format!(
                    "Authenticated to '{}' & found {} collection(s).",
                    profile.database,
                    cols.len()
                ))
            }
        }
    }
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_lines)]
async fn test_connection(
    state: State<'_, AppState>,
    id: String,
) -> Result<ConnectionTestResult, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let secrets = Arc::clone(&state.secrets);
    let (profile, secret) = spawn_blocking(move || -> Result<_, AppError> {
        let mut profile = store.get_connection(&id)?;
        attach_ssh_secret(&mut profile, &*secrets)?;
        Ok((profile, secrets.get_secret(&id)?))
    })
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
        DatabaseEngine::MongoDb
            if secret
                .as_deref()
                .is_some_and(|s| s.starts_with("mongodb+srv://")) =>
        {
            let cancel = CancellationToken::new();
            let res = tokio::time::timeout(
                Duration::from_secs(8),
                shunyadb_driver_mongo::list_collections(&profile, secret.as_deref(), cancel),
            )
            .await;
            let latency_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
            match res {
                Ok(Ok(_)) => Ok(ConnectionTestResult {
                    ok: true,
                    latency_ms,
                    message: "MongoDB SRV cluster reachable.".to_owned(),
                }),
                Ok(Err(e)) => Err(map_err(&e)),
                Err(_) => Err(map_err(&AppError::ConnectionFailed(
                    "MongoDB SRV connection timed out".to_owned(),
                ))),
            }
        }
        DatabaseEngine::Postgres | DatabaseEngine::MongoDb | DatabaseEngine::Mysql => {
            let (reach_host, reach_port) = if profile.ssh_enabled {
                (profile.ssh_host.trim(), profile.ssh_port)
            } else {
                (profile.host.trim(), profile.port)
            };
            let addr = format!("{reach_host}:{reach_port}");
            let connect_res =
                tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addr)).await;

            let engine_label = match profile.engine {
                DatabaseEngine::Postgres => "PostgreSQL",
                DatabaseEngine::MongoDb => "MongoDB",
                DatabaseEngine::Sqlite => "SQLite",
                DatabaseEngine::Mysql => "MySQL",
            };
            match connect_res {
                Ok(Ok(_stream)) => {}
                Ok(Err(e)) => {
                    return Err(map_err(&AppError::ConnectionFailed(format!(
                        "could not reach {addr}: {e}"
                    ))));
                }
                Err(_) => {
                    return Err(map_err(&AppError::ConnectionFailed(format!(
                        "connection to {addr} timed out after 5s"
                    ))));
                }
            }

            let cancel = CancellationToken::new();
            let verify_res = tokio::time::timeout(
                Duration::from_secs(6),
                verify_driver_ping(&profile, secret.as_deref(), cancel),
            )
            .await;

            let latency_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
            match verify_res {
                Ok(Ok(_)) => Ok(ConnectionTestResult {
                    ok: true,
                    latency_ms,
                    message: format!("Connected & verified: {engine_label} at {addr}"),
                }),
                Ok(Err(e)) => Err(map_err(&e)),
                Err(_) => Err(map_err(&AppError::ConnectionFailed(format!(
                    "{engine_label} authentication/handshake timed out at {addr}"
                )))),
            }
        }
    }
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_lines)]
async fn diagnose_connection(
    state: State<'_, AppState>,
    id: String,
) -> Result<ConnectionDiagnosticsReport, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let secrets = Arc::clone(&state.secrets);
    let (profile, secret) = spawn_blocking(move || -> Result<_, AppError> {
        let mut profile = store.get_connection(&id)?;
        attach_ssh_secret(&mut profile, &*secrets)?;
        Ok((profile, secrets.get_secret(&id)?))
    })
    .await
    .map_err(|_| map_err(&AppError::Internal))?
    .map_err(|e| map_err(&e))?;

    let started = Instant::now();
    let mut steps = Vec::new();

    // Step 1: Profile & Credential Store check
    let mut can_continue = true;
    match profile.engine {
        DatabaseEngine::Sqlite => {
            let trimmed = profile.database.trim();
            if trimmed.is_empty() {
                can_continue = false;
                steps.push(DiagnosticStepResult {
                    id: "config".to_owned(),
                    label: "Profile & File Path".to_owned(),
                    status: DiagnosticStepStatus::Failed,
                    latency_ms: Some(0),
                    detail: "SQLite file path is empty.".to_owned(),
                    hint: Some(
                        "Edit the connection and select a valid .db / .sqlite file.".to_owned(),
                    ),
                });
            } else {
                steps.push(DiagnosticStepResult {
                    id: "config".to_owned(),
                    label: "Profile & File Path".to_owned(),
                    status: DiagnosticStepStatus::Passed,
                    latency_ms: Some(0),
                    detail: format!("Target file: {trimmed}"),
                    hint: None,
                });
            }
        }
        DatabaseEngine::Postgres | DatabaseEngine::MongoDb | DatabaseEngine::Mysql => {
            let host = profile.host.trim();
            let is_srv = secret
                .as_deref()
                .is_some_and(|s| s.starts_with("mongodb+srv://"));
            if host.is_empty() && !is_srv {
                can_continue = false;
                steps.push(DiagnosticStepResult {
                    id: "config".to_owned(),
                    label: "Profile & Credentials".to_owned(),
                    status: DiagnosticStepStatus::Failed,
                    latency_ms: Some(0),
                    detail: "Host is empty.".to_owned(),
                    hint: Some(
                        "Edit the connection and enter a hostname or IP address.".to_owned(),
                    ),
                });
            } else {
                let cred_note = if secret.as_deref().is_some_and(|s| !s.is_empty()) {
                    "Credentials loaded from Windows Credential Manager."
                } else {
                    "No password/URI saved (using trust/empty auth)."
                };
                steps.push(DiagnosticStepResult {
                    id: "config".to_owned(),
                    label: "Profile & Credentials".to_owned(),
                    status: DiagnosticStepStatus::Passed,
                    latency_ms: Some(0),
                    detail: cred_note.to_owned(),
                    hint: None,
                });
            }
        }
    }

    // Step 2: Network / File Accessibility
    if can_continue {
        let step_start = Instant::now();
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                let exists = db_path.exists();
                let latency = u32::try_from(step_start.elapsed().as_millis()).unwrap_or(u32::MAX);
                if exists {
                    steps.push(DiagnosticStepResult {
                        id: "network".to_owned(),
                        label: "File Accessibility".to_owned(),
                        status: DiagnosticStepStatus::Passed,
                        latency_ms: Some(latency),
                        detail: "SQLite file exists on disk.".to_owned(),
                        hint: None,
                    });
                } else {
                    can_continue = false;
                    steps.push(DiagnosticStepResult {
                        id: "network".to_owned(),
                        label: "File Accessibility".to_owned(),
                        status: DiagnosticStepStatus::Failed,
                        latency_ms: Some(latency),
                        detail: "SQLite file was not found at the configured path.".to_owned(),
                        hint: Some(
                            "Verify the file path or create the database file first.".to_owned(),
                        ),
                    });
                }
            }
            DatabaseEngine::MongoDb
                if secret
                    .as_deref()
                    .is_some_and(|s| s.starts_with("mongodb+srv://")) =>
            {
                steps.push(DiagnosticStepResult {
                    id: "network".to_owned(),
                    label: "DNS & SRV Discovery".to_owned(),
                    status: DiagnosticStepStatus::Passed,
                    latency_ms: Some(0),
                    detail: "Using mongodb+srv:// DNS discovery via driver.".to_owned(),
                    hint: None,
                });
            }
            DatabaseEngine::Postgres | DatabaseEngine::MongoDb | DatabaseEngine::Mysql => {
                let (reach_host, reach_port) = if profile.ssh_enabled {
                    (profile.ssh_host.trim(), profile.ssh_port)
                } else {
                    (profile.host.trim(), profile.port)
                };
                let addr = format!("{reach_host}:{reach_port}");
                let tcp_res =
                    tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addr)).await;
                let latency = u32::try_from(step_start.elapsed().as_millis()).unwrap_or(u32::MAX);
                match tcp_res {
                    Ok(Ok(_)) => {
                        steps.push(DiagnosticStepResult {
                            id: "network".to_owned(),
                            label: "DNS & TCP Reachability".to_owned(),
                            status: DiagnosticStepStatus::Passed,
                            latency_ms: Some(latency),
                            detail: format!("TCP connection to {addr} succeeded."),
                            hint: None,
                        });
                    }
                    Ok(Err(e)) => {
                        can_continue = false;
                        let msg = format!("could not reach {addr}: {e}");
                        let diag = diagnose_error(ErrorCode::ConnectionFailed, &msg);
                        steps.push(DiagnosticStepResult {
                            id: "network".to_owned(),
                            label: "DNS & TCP Reachability".to_owned(),
                            status: DiagnosticStepStatus::Failed,
                            latency_ms: Some(latency),
                            detail: msg,
                            hint: diag.suggestions.into_iter().next().or(Some(diag.cause)),
                        });
                    }
                    Err(_) => {
                        can_continue = false;
                        let msg = format!("TCP connection to {addr} timed out after 5s");
                        let diag = diagnose_error(ErrorCode::ConnectionFailed, &msg);
                        steps.push(DiagnosticStepResult {
                            id: "network".to_owned(),
                            label: "DNS & TCP Reachability".to_owned(),
                            status: DiagnosticStepStatus::Failed,
                            latency_ms: Some(latency),
                            detail: msg,
                            hint: diag.suggestions.into_iter().next().or(Some(diag.cause)),
                        });
                    }
                }
            }
        }
    } else {
        steps.push(DiagnosticStepResult {
            id: "network".to_owned(),
            label: "Network / File Reachability".to_owned(),
            status: DiagnosticStepStatus::Skipped,
            latency_ms: None,
            detail: "Skipped due to invalid profile configuration.".to_owned(),
            hint: None,
        });
    }

    // Step 3: TLS, Auth & Driver Health Ping
    if can_continue {
        let step_start = Instant::now();
        let cancel = CancellationToken::new();
        let ping_res: Result<String, AppError> = match tokio::time::timeout(
            Duration::from_secs(8),
            verify_driver_ping(&profile, secret.as_deref(), cancel),
        )
        .await
        {
            Ok(inner) => inner,
            Err(_) => Err(AppError::ConnectionFailed(
                "Driver authentication and ping timed out after 8s".to_owned(),
            )),
        };

        let latency = u32::try_from(step_start.elapsed().as_millis()).unwrap_or(u32::MAX);
        match ping_res {
            Ok(detail) => {
                steps.push(DiagnosticStepResult {
                    id: "driver".to_owned(),
                    label: "TLS, Auth & Health Ping".to_owned(),
                    status: DiagnosticStepStatus::Passed,
                    latency_ms: Some(latency),
                    detail,
                    hint: None,
                });
            }
            Err(err) => {
                let payload = ErrorPayload::from(&err);
                let hint = payload.diagnosis.as_ref().and_then(|d| {
                    d.suggestions
                        .first()
                        .cloned()
                        .or_else(|| Some(d.cause.clone()))
                });
                steps.push(DiagnosticStepResult {
                    id: "driver".to_owned(),
                    label: "TLS, Auth & Health Ping".to_owned(),
                    status: DiagnosticStepStatus::Failed,
                    latency_ms: Some(latency),
                    detail: payload.message,
                    hint,
                });
            }
        }
    } else {
        steps.push(DiagnosticStepResult {
            id: "driver".to_owned(),
            label: "TLS, Auth & Health Ping".to_owned(),
            status: DiagnosticStepStatus::Skipped,
            latency_ms: None,
            detail: "Skipped because the network/file step failed.".to_owned(),
            hint: None,
        });
    }

    let total_latency_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    let failed_step = steps
        .iter()
        .find(|s| s.status == DiagnosticStepStatus::Failed);
    let ok = failed_step.is_none();
    let summary = match failed_step {
        None => format!("All checks passed ({total_latency_ms}ms). Ready to connect."),
        Some(step) => format!("Failed at {}: {}", step.label, step.detail),
    };

    Ok(ConnectionDiagnosticsReport {
        connection_id: profile.id,
        ok,
        summary,
        total_latency_ms,
        steps,
    })
}

#[tauri::command]
#[specta::specta]
async fn connect_session(
    state: State<'_, AppState>,
    id: String,
    database: Option<String>,
) -> Result<SessionSafetyState, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let profile = spawn_blocking(move || store.get_connection(&id))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))?;

    let session = state.safety.set_active(&profile, database.as_deref()).await;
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
    offset: Option<u32>,
) -> Result<AuditLogPage, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let max_rows = limit.unwrap_or(25).clamp(1, 500);
    let row_offset = offset.unwrap_or(0);
    spawn_blocking(move || store.list_audit_log(max_rows, row_offset))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
}

fn ssh_secret_key(connection_id: &str) -> String {
    format!("{connection_id}:ssh")
}

fn attach_ssh_secret<S: SecretStore>(
    profile: &mut ConnectionProfile,
    secrets: &S,
) -> Result<(), AppError> {
    profile.ssh_secret = secrets.get_secret(&ssh_secret_key(&profile.id))?;
    Ok(())
}

async fn load_profile_for_session(
    state: &AppState,
    connection_id: &str,
) -> Result<(ConnectionProfile, Option<String>), ErrorPayload> {
    let store = Arc::clone(&state.store);
    let secrets = Arc::clone(&state.secrets);
    let id = connection_id.to_owned();

    let (mut profile, secret) = spawn_blocking(move || -> Result<_, AppError> {
        let mut profile = store.get_connection(&id)?;
        attach_ssh_secret(&mut profile, &*secrets)?;
        Ok((profile, secrets.get_secret(&id)?))
    })
    .await
    .map_err(|_| map_err(&AppError::Internal))?
    .map_err(|e| map_err(&e))?;

    if let Some(session) = state.safety.get_active().await
        && session.connection_id == profile.id
        && !session.database.trim().is_empty()
    {
        profile.database = session.database;
    }

    Ok((profile, secret))
}

#[tauri::command]
#[specta::specta]
async fn list_server_databases(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<Vec<String>, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let secrets = Arc::clone(&state.secrets);
    let id = connection_id.clone();

    let (profile, secret) = spawn_blocking(move || -> Result<_, AppError> {
        let mut profile = store.get_connection(&id)?;
        attach_ssh_secret(&mut profile, &*secrets)?;
        Ok((profile, secrets.get_secret(&id)?))
    })
    .await
    .map_err(|_| map_err(&AppError::Internal))?
    .map_err(|e| map_err(&e))?;

    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => Ok(vec![profile.database]),
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::list_databases(&profile, secret.as_deref(), cancel).await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::list_databases(&profile, secret.as_deref(), cancel).await
            }
            DatabaseEngine::MongoDb => {
                shunyadb_driver_mongo::list_databases(&profile, secret.as_deref(), cancel).await
            }
        }
    })
    .await;

    match res {
        Ok(Ok(dbs)) => Ok(dbs),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn list_schema_items(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<Vec<SchemaItem>, ErrorPayload> {
    let (profile, secret) = load_profile_for_session(&state, &connection_id).await?;

    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                spawn_blocking(move || sqlite_driver::list_schema_items(&db_path))
                    .await
                    .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::list_schema_items(&profile, secret.as_deref(), cancel)
                    .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::list_schema_items(&profile, secret.as_deref(), cancel).await
            }
            DatabaseEngine::MongoDb => {
                shunyadb_driver_mongo::list_collections(&profile, secret.as_deref(), cancel).await
            }
        }
    })
    .await;

    match res {
        Ok(Ok(items)) => Ok(items),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn get_table_structure(
    state: State<'_, AppState>,
    connection_id: String,
    schema: String,
    name: String,
) -> Result<Vec<TableColumnInfo>, ErrorPayload> {
    let (profile, secret) = load_profile_for_session(&state, &connection_id).await?;

    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                spawn_blocking(move || sqlite_driver::describe_table(&db_path, &name))
                    .await
                    .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::describe_table(
                    &profile,
                    secret.as_deref(),
                    &schema,
                    &name,
                    cancel,
                )
                .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::describe_table(
                    &profile,
                    secret.as_deref(),
                    &schema,
                    &name,
                    cancel,
                )
                .await
            }
            DatabaseEngine::MongoDb => {
                shunyadb_driver_mongo::describe_collection(
                    &profile,
                    secret.as_deref(),
                    &name,
                    cancel,
                )
                .await
            }
        }
    })
    .await;

    match res {
        Ok(Ok(cols)) => Ok(cols),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

fn require_mongo(profile: &ConnectionProfile) -> Result<(), ErrorPayload> {
    if profile.engine != DatabaseEngine::MongoDb {
        return Err(map_err(&AppError::InvalidInput(
            "operation is only available for MongoDB connections".to_owned(),
        )));
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn get_collection_stats(
    state: State<'_, AppState>,
    connection_id: String,
    collection: String,
) -> Result<CollectionStats, ErrorPayload> {
    let (profile, secret) = load_profile_for_session(&state, &connection_id).await?;
    require_mongo(&profile)?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        shunyadb_driver_mongo::collection_stats(&profile, secret.as_deref(), &collection, cancel)
            .await
    })
    .await;
    match res {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn list_indexes(
    state: State<'_, AppState>,
    connection_id: String,
    collection: String,
) -> Result<Vec<IndexInfo>, ErrorPayload> {
    let (profile, secret) = load_profile_for_session(&state, &connection_id).await?;
    require_mongo(&profile)?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        shunyadb_driver_mongo::list_indexes(&profile, secret.as_deref(), &collection, cancel).await
    })
    .await;
    match res {
        Ok(Ok(indexes)) => Ok(indexes),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn create_index(
    state: State<'_, AppState>,
    connection_id: String,
    collection: String,
    keys: String,
    name: Option<String>,
    unique: bool,
) -> Result<String, ErrorPayload> {
    let (profile, secret, active) =
        authorize_schema_mutation(&state, &connection_id, StatementKind::Write, false).await?;
    require_mongo(&profile)?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        shunyadb_driver_mongo::create_index(
            &profile,
            secret.as_deref(),
            &collection,
            &keys,
            name.as_deref(),
            unique,
            cancel,
        )
        .await
    })
    .await;
    let status = match &res {
        Ok(Ok(_)) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Write,
        &format!("CREATE INDEX {keys} ON {collection}"),
        status,
    )
    .await;
    match res {
        Ok(Ok(index_name)) => Ok(index_name),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn drop_index(
    state: State<'_, AppState>,
    connection_id: String,
    collection: String,
    index_name: String,
) -> Result<(), ErrorPayload> {
    let (profile, secret, active) =
        authorize_schema_mutation(&state, &connection_id, StatementKind::Write, false).await?;
    require_mongo(&profile)?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        shunyadb_driver_mongo::drop_index(
            &profile,
            secret.as_deref(),
            &collection,
            &index_name,
            cancel,
        )
        .await
    })
    .await;
    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Write,
        &format!("DROP INDEX {index_name} ON {collection}"),
        status,
    )
    .await;
    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::cast_possible_truncation)]
async fn create_database(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
    collection: String,
    capped: bool,
    capped_size_bytes: Option<f64>,
    max_documents: Option<f64>,
) -> Result<(), ErrorPayload> {
    let (profile, secret, active) =
        authorize_schema_mutation(&state, &connection_id, StatementKind::Write, false).await?;
    require_mongo(&profile)?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        shunyadb_driver_mongo::create_database(
            &profile,
            secret.as_deref(),
            &database,
            &collection,
            capped,
            capped_size_bytes.map(|v| v as i64),
            max_documents.map(|v| v as i64),
            cancel,
        )
        .await
    })
    .await;
    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Write,
        &format!("CREATE DATABASE {database}.{collection}"),
        status,
    )
    .await;
    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn drop_database(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
    destructive_confirmed: bool,
) -> Result<(), ErrorPayload> {
    let (profile, secret, active) = authorize_schema_mutation(
        &state,
        &connection_id,
        StatementKind::Destructive,
        destructive_confirmed,
    )
    .await?;
    require_mongo(&profile)?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(30), async {
        shunyadb_driver_mongo::drop_database(&profile, secret.as_deref(), &database, cancel).await
    })
    .await;
    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Destructive,
        &format!("DROP DATABASE {database}"),
        status,
    )
    .await;
    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn explain_find(
    state: State<'_, AppState>,
    connection_id: String,
    collection: String,
    filter: String,
    sort: Option<String>,
    projection: Option<String>,
) -> Result<String, ErrorPayload> {
    let (profile, secret) = load_profile_for_session(&state, &connection_id).await?;
    require_mongo(&profile)?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(30), async {
        shunyadb_driver_mongo::explain_find(
            &profile,
            secret.as_deref(),
            &collection,
            &filter,
            sort.as_deref(),
            projection.as_deref(),
            cancel,
        )
        .await
    })
    .await;
    match res {
        Ok(Ok(plan)) => Ok(plan),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

async fn dispatch_query(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    request: &QueryRequest,
    page_size: u32,
    cancel: CancellationToken,
) -> Result<QueryResult, AppError> {
    match profile.engine {
        DatabaseEngine::Sqlite => {
            let db_path = PathBuf::from(profile.database.trim());
            let sql = request.query.clone();
            let page = request.page;
            spawn_blocking(move || {
                sqlite_driver::execute_query(&db_path, &sql, page, page_size, &cancel)
            })
            .await
            .map_err(|_| AppError::Internal)?
            .map(QueryResult::Relational)
        }
        DatabaseEngine::Postgres => shunyadb_driver_postgres::execute_query(
            profile,
            secret,
            &request.query,
            request.page,
            page_size,
            cancel,
        )
        .await
        .map(QueryResult::Relational),
        DatabaseEngine::Mysql => shunyadb_driver_mysql::execute_query(
            profile,
            secret,
            &request.query,
            request.page,
            page_size,
            cancel,
        )
        .await
        .map(QueryResult::Relational),
        DatabaseEngine::MongoDb => {
            let collection = request
                .collection
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| {
                    AppError::InvalidInput("MongoDB collection name is required".to_owned())
                })?;
            shunyadb_driver_mongo::execute_operation(
                profile, secret, collection, request, page_size, cancel,
            )
            .await
            .map(QueryResult::Documents)
        }
    }
}

fn audit_statement(profile: &ConnectionProfile, request: &QueryRequest) -> String {
    if profile.engine == DatabaseEngine::MongoDb {
        format!(
            "{} on collection {}",
            request.mongo_operation.as_deref().unwrap_or("find"),
            request.collection.as_deref().unwrap_or("<unknown>")
        )
    } else {
        request.query.clone()
    }
}

#[tauri::command]
#[specta::specta]
async fn execute_query(
    state: State<'_, AppState>,
    request: QueryRequest,
) -> Result<QueryResult, ErrorPayload> {
    let active = state.safety.get_active().await.ok_or_else(|| {
        map_err(&AppError::NotFound(
            "no active connection session".to_owned(),
        ))
    })?;

    if active.connection_id != request.connection_id {
        return Err(map_err(&AppError::InvalidInput(
            "connection_id does not match active session".to_owned(),
        )));
    }

    let (profile, secret) = load_profile_for_session(&state, &request.connection_id).await?;

    let stmt_kind = match profile.engine {
        DatabaseEngine::Sqlite | DatabaseEngine::Postgres | DatabaseEngine::Mysql => {
            classify_sql(&request.query)
        }
        DatabaseEngine::MongoDb => {
            classify_mongo(request.mongo_operation.as_deref().unwrap_or("find"))
        }
    };
    let safe_audit_statement = audit_statement(&profile, &request);

    if let Err(err) = check_execution_allowed(&active, stmt_kind, request.destructive_confirmed) {
        let audit_store = Arc::clone(&state.store);
        let q = safe_audit_statement;
        let (pid, pname, penv) = (
            profile.id.clone(),
            profile.name.clone(),
            profile.environment,
        );
        let _ = spawn_blocking(move || {
            audit_store.record_audit(&pid, &pname, penv, stmt_kind, &q, "blocked")
        })
        .await;
        return Err(map_err(&err));
    }

    let cancel = CancellationToken::new();
    state
        .active_queries
        .lock()
        .await
        .insert(request.query_id.clone(), cancel.clone());

    let timeout_ms = u64::from(request.timeout_ms.clamp(500, 120_000));
    let page_size = request.page_size.clamp(1, 500);
    let exec_res = tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        dispatch_query(
            &profile,
            secret.as_deref(),
            &request,
            page_size,
            cancel.clone(),
        ),
    )
    .await;

    state.active_queries.lock().await.remove(&request.query_id);

    let final_res = if let Ok(res) = exec_res {
        res
    } else {
        cancel.cancel();
        Err(AppError::QueryTimeout)
    };

    let status_label = match &final_res {
        Ok(_) => "ok",
        Err(AppError::QueryCancelled) => "cancelled",
        Err(AppError::QueryTimeout) => "timeout",
        Err(_) => "error",
    };

    let elapsed_ms = match &final_res {
        Ok(QueryResult::Relational(page)) => page.elapsed_ms,
        Ok(QueryResult::Documents(page)) => page.elapsed_ms,
        Err(_) => 0,
    };

    record_execution_logs(
        &state.store,
        &profile,
        &request,
        stmt_kind,
        status_label,
        elapsed_ms,
    )
    .await;

    final_res.map_err(|e| map_err(&e))
}

async fn record_execution_logs(
    store: &Arc<SqliteStore>,
    profile: &ConnectionProfile,
    request: &QueryRequest,
    stmt_kind: StatementKind,
    status_label: &'static str,
    elapsed_ms: u32,
) {
    let audit_store = Arc::clone(store);
    let q = request.query.clone();
    let audit_statement = audit_statement(profile, request);
    let coll = request.collection.clone();
    let (pid, pname, penv, pengine) = (
        profile.id.clone(),
        profile.name.clone(),
        profile.environment,
        profile.engine,
    );
    let _ = spawn_blocking(move || {
        let _ = audit_store.record_audit(
            &pid,
            &pname,
            penv,
            stmt_kind,
            &audit_statement,
            status_label,
        );
        audit_store.record_query_history(&NewQueryHistory {
            connection_id: &pid,
            connection_name: &pname,
            engine: pengine,
            query_text: &q,
            collection: coll.as_deref(),
            status: status_label,
            elapsed_ms,
        })
    })
    .await;
}

#[tauri::command]
#[specta::specta]
async fn cancel_query(state: State<'_, AppState>, query_id: String) -> Result<bool, ErrorPayload> {
    let map = state.active_queries.lock().await;
    if let Some(token) = map.get(&query_id) {
        token.cancel();
        Ok(true)
    } else {
        Ok(false)
    }
}

#[tauri::command]
#[specta::specta]
async fn update_cell(
    state: State<'_, AppState>,
    request: CellUpdateRequest,
) -> Result<(), ErrorPayload> {
    let active = state.safety.get_active().await.ok_or_else(|| {
        map_err(&AppError::NotFound(
            "no active connection session".to_owned(),
        ))
    })?;

    if active.connection_id != request.connection_id {
        return Err(map_err(&AppError::InvalidInput(
            "connection_id does not match active session".to_owned(),
        )));
    }

    check_execution_allowed(&active, StatementKind::Write, false).map_err(|e| map_err(&e))?;

    let (profile, secret) = load_profile_for_session(&state, &request.connection_id).await?;

    let res = match profile.engine {
        DatabaseEngine::Sqlite => {
            let db_path = PathBuf::from(profile.database.trim());
            let req_clone = request.clone();
            spawn_blocking(move || sqlite_driver::update_cell(&db_path, &req_clone))
                .await
                .unwrap_or(Err(AppError::Internal))
        }
        DatabaseEngine::Postgres => {
            shunyadb_driver_postgres::update_cell(&profile, secret.as_deref(), &request).await
        }
        DatabaseEngine::Mysql => {
            shunyadb_driver_mysql::update_cell(&profile, secret.as_deref(), &request).await
        }
        DatabaseEngine::MongoDb => Err(AppError::InvalidInput(
            "use MongoDB updateOne for document edits".to_owned(),
        )),
    };

    let status = if res.is_ok() { "ok" } else { "error" };
    let audit_store = Arc::clone(&state.store);
    let preview = format!(
        "UPDATE {}.{} SET {} WHERE {} = <pk>",
        request.schema, request.table, request.column, request.pk_column
    );
    let _ = spawn_blocking(move || {
        audit_store.record_audit(
            &profile.id,
            &profile.name,
            profile.environment,
            StatementKind::Write,
            &preview,
            status,
        )
    })
    .await;

    res.map_err(|e| map_err(&e))
}

#[tauri::command]
#[specta::specta]
async fn list_query_history(
    state: State<'_, AppState>,
    limit: Option<u32>,
) -> Result<Vec<QueryHistoryItem>, ErrorPayload> {
    let store = Arc::clone(&state.store);
    let max_rows = limit.unwrap_or(50).min(200);
    spawn_blocking(move || store.list_query_history(max_rows))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
}

#[tauri::command]
#[specta::specta]
async fn list_saved_queries(state: State<'_, AppState>) -> Result<Vec<SavedQuery>, ErrorPayload> {
    let store = Arc::clone(&state.store);
    spawn_blocking(move || store.list_saved_queries())
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
}

#[tauri::command]
#[specta::specta]
async fn save_query_item(
    state: State<'_, AppState>,
    input: SaveQueryInput,
) -> Result<SavedQuery, ErrorPayload> {
    let store = Arc::clone(&state.store);
    spawn_blocking(move || store.upsert_saved_query(&input))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
}

#[tauri::command]
#[specta::specta]
async fn delete_saved_query(state: State<'_, AppState>, id: String) -> Result<(), ErrorPayload> {
    let store = Arc::clone(&state.store);
    spawn_blocking(move || store.delete_saved_query(&id))
        .await
        .map_err(|_| map_err(&AppError::Internal))?
        .map_err(|e| map_err(&e))
}

fn cell_to_string(cell: &CellValue) -> String {
    match cell {
        CellValue::Null => String::new(),
        CellValue::Bool(v) => v.to_string(),
        CellValue::Int(v) => v.to_string(),
        CellValue::Float(v) => v.to_string(),
        CellValue::Text(v) | CellValue::Json(v) => v.clone(),
    }
}

fn escape_csv_field(field: &str) -> String {
    if field.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field.to_owned()
    }
}

fn format_export_payload(format: ExportFormat, result: &QueryResult) -> Result<String, AppError> {
    match (format, result) {
        (ExportFormat::Json, QueryResult::Relational(page)) => {
            let objects: Vec<serde_json::Map<String, serde_json::Value>> = page
                .rows
                .iter()
                .map(|row| {
                    page.columns
                        .iter()
                        .zip(row.iter())
                        .map(|(col, cell)| {
                            let val = match cell {
                                CellValue::Null => serde_json::Value::Null,
                                CellValue::Bool(b) => serde_json::Value::Bool(*b),
                                CellValue::Int(i) => serde_json::Value::Number((*i).into()),
                                CellValue::Float(f) => serde_json::Number::from_f64(*f)
                                    .map_or(serde_json::Value::Null, serde_json::Value::Number),
                                CellValue::Text(s) => serde_json::Value::String(s.clone()),
                                CellValue::Json(j) => serde_json::from_str(j)
                                    .unwrap_or_else(|_| serde_json::Value::String(j.clone())),
                            };
                            (col.name.clone(), val)
                        })
                        .collect()
                })
                .collect();
            serde_json::to_string_pretty(&objects)
                .map_err(|e| AppError::StorageError(format!("JSON export failed: {e}")))
        }
        (ExportFormat::Json, QueryResult::Documents(page)) => {
            let values: Vec<serde_json::Value> = page
                .documents
                .iter()
                .map(|d| {
                    serde_json::from_str(d).unwrap_or_else(|_| serde_json::Value::String(d.clone()))
                })
                .collect();
            serde_json::to_string_pretty(&values)
                .map_err(|e| AppError::StorageError(format!("JSON export failed: {e}")))
        }
        (ExportFormat::Csv, QueryResult::Relational(page)) => {
            let mut lines = Vec::with_capacity(page.rows.len() + 1);
            lines.push(
                page.columns
                    .iter()
                    .map(|c| escape_csv_field(&c.name))
                    .collect::<Vec<_>>()
                    .join(","),
            );
            for row in &page.rows {
                lines.push(
                    row.iter()
                        .map(|c| escape_csv_field(&cell_to_string(c)))
                        .collect::<Vec<_>>()
                        .join(","),
                );
            }
            Ok(lines.join("\n"))
        }
        (ExportFormat::Csv, QueryResult::Documents(page)) => {
            let mut lines = Vec::with_capacity(page.documents.len() + 1);
            lines.push("document".to_owned());
            for doc in &page.documents {
                lines.push(escape_csv_field(doc));
            }
            Ok(lines.join("\n"))
        }
    }
}

async fn authorize_schema_mutation(
    state: &AppState,
    connection_id: &str,
    kind: StatementKind,
    destructive_confirmed: bool,
) -> Result<(ConnectionProfile, Option<String>, SessionSafetyState), ErrorPayload> {
    let active = state.safety.get_active().await.ok_or_else(|| {
        map_err(&AppError::NotFound(
            "no active connection session".to_owned(),
        ))
    })?;
    if active.connection_id != connection_id {
        return Err(map_err(&AppError::InvalidInput(
            "connection_id does not match active session".to_owned(),
        )));
    }
    check_execution_allowed(&active, kind, destructive_confirmed).map_err(|e| map_err(&e))?;
    let (profile, secret) = load_profile_for_session(state, connection_id).await?;
    Ok((profile, secret, active))
}

async fn record_ddl_audit(
    state: &AppState,
    active: &SessionSafetyState,
    kind: StatementKind,
    statement: &str,
    status: &str,
) {
    let audit_store = Arc::clone(&state.store);
    let conn_id = active.connection_id.clone();
    let conn_name = active.connection_name.clone();
    let env = active.environment;
    let stmt = statement.to_owned();
    let st = status.to_owned();
    let _ = spawn_blocking(move || {
        audit_store.record_audit(&conn_id, &conn_name, env, kind, &stmt, &st)
    })
    .await;
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::cast_possible_truncation)]
async fn create_schema_object(
    state: State<'_, AppState>,
    request: CreateObjectRequest,
) -> Result<(), ErrorPayload> {
    let (profile, secret, active) =
        authorize_schema_mutation(&state, &request.connection_id, StatementKind::Write, false)
            .await?;
    let schema = request.schema.clone().unwrap_or_else(|| {
        if profile.engine == DatabaseEngine::Mysql {
            profile.database.clone()
        } else {
            "public".to_owned()
        }
    });
    let name = request.name.clone();
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                let cols = request.columns.clone();
                let n = name.clone();
                spawn_blocking(move || sqlite_driver::create_table(&db_path, &n, &cols))
                    .await
                    .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::create_table(
                    &profile,
                    secret.as_deref(),
                    &schema,
                    &name,
                    &request.columns,
                    cancel,
                )
                .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::create_table(
                    &profile,
                    secret.as_deref(),
                    &schema,
                    &name,
                    &request.columns,
                    cancel,
                )
                .await
            }
            DatabaseEngine::MongoDb => {
                shunyadb_driver_mongo::create_collection(
                    &profile,
                    secret.as_deref(),
                    &name,
                    request.capped.unwrap_or(false),
                    request.capped_size_bytes.map(|v| v as i64),
                    request.max_documents.map(|v| v as i64),
                    cancel,
                )
                .await
            }
        }
    })
    .await;

    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Write,
        &format!("CREATE {}", request.name),
        status,
    )
    .await;

    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn rename_schema_object(
    state: State<'_, AppState>,
    request: RenameObjectRequest,
) -> Result<(), ErrorPayload> {
    let (profile, secret, active) =
        authorize_schema_mutation(&state, &request.connection_id, StatementKind::Write, false)
            .await?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                let old_name = request.old_name.clone();
                let new_name = request.new_name.clone();
                let kind = request.kind;
                spawn_blocking(move || {
                    sqlite_driver::rename_object(&db_path, &old_name, &new_name, kind)
                })
                .await
                .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::rename_object(
                    &profile,
                    secret.as_deref(),
                    &request.schema,
                    &request.old_name,
                    &request.new_name,
                    request.kind,
                    cancel,
                )
                .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::rename_object(
                    &profile,
                    secret.as_deref(),
                    &request.schema,
                    &request.old_name,
                    &request.new_name,
                    request.kind,
                    cancel,
                )
                .await
            }
            DatabaseEngine::MongoDb => {
                shunyadb_driver_mongo::rename_collection(
                    &profile,
                    secret.as_deref(),
                    &request.old_name,
                    &request.new_name,
                    cancel,
                )
                .await
            }
        }
    })
    .await;

    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Write,
        &format!("RENAME {} TO {}", request.old_name, request.new_name),
        status,
    )
    .await;

    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn drop_schema_object(
    state: State<'_, AppState>,
    request: DropObjectRequest,
) -> Result<(), ErrorPayload> {
    let (profile, secret, active) = authorize_schema_mutation(
        &state,
        &request.connection_id,
        StatementKind::Destructive,
        request.destructive_confirmed,
    )
    .await?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                let name = request.name.clone();
                let kind = request.kind;
                spawn_blocking(move || sqlite_driver::drop_object(&db_path, &name, kind))
                    .await
                    .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::drop_object(
                    &profile,
                    secret.as_deref(),
                    &request.schema,
                    &request.name,
                    request.kind,
                    cancel,
                )
                .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::drop_object(
                    &profile,
                    secret.as_deref(),
                    &request.schema,
                    &request.name,
                    request.kind,
                    cancel,
                )
                .await
            }
            DatabaseEngine::MongoDb => {
                shunyadb_driver_mongo::drop_collection(
                    &profile,
                    secret.as_deref(),
                    &request.name,
                    cancel,
                )
                .await
            }
        }
    })
    .await;

    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Destructive,
        &format!("DROP {}", request.name),
        status,
    )
    .await;

    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn inspect_truncate_dependencies(
    state: State<'_, AppState>,
    connection_id: String,
    targets: Vec<TruncateTarget>,
) -> Result<Vec<TruncateTableDependencies>, ErrorPayload> {
    let (profile, secret) = load_profile_for_session(&state, &connection_id).await?;

    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                spawn_blocking(move || {
                    sqlite_driver::inspect_truncate_dependencies(&db_path, &targets)
                })
                .await
                .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::inspect_truncate_dependencies(
                    &profile,
                    secret.as_deref(),
                    &targets,
                    cancel,
                )
                .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::inspect_truncate_dependencies(
                    &profile,
                    secret.as_deref(),
                    &targets,
                    cancel,
                )
                .await
            }
            DatabaseEngine::MongoDb => Ok(Vec::new()),
        }
    })
    .await;

    match res {
        Ok(Ok(deps)) => Ok(deps),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn truncate_schema_objects(
    state: State<'_, AppState>,
    request: TruncateObjectsRequest,
) -> Result<(), ErrorPayload> {
    let (profile, secret, active) = authorize_schema_mutation(
        &state,
        &request.connection_id,
        StatementKind::Destructive,
        request.destructive_confirmed,
    )
    .await?;

    let cancel = CancellationToken::new();
    let target_summary = request
        .targets
        .iter()
        .map(|t| format!("{}.{}", t.schema, t.name))
        .collect::<Vec<_>>()
        .join(", ");
    let res = tokio::time::timeout(Duration::from_secs(30), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                let targets = request.targets.clone();
                spawn_blocking(move || sqlite_driver::truncate_tables(&db_path, &targets))
                    .await
                    .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::truncate_tables(
                    &profile,
                    secret.as_deref(),
                    &request.targets,
                    request.cascade,
                    cancel,
                )
                .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::truncate_tables(
                    &profile,
                    secret.as_deref(),
                    &request.targets,
                    request.cascade,
                    cancel,
                )
                .await
            }
            DatabaseEngine::MongoDb => {
                shunyadb_driver_mongo::truncate_collections(
                    &profile,
                    secret.as_deref(),
                    &request.targets,
                    cancel,
                )
                .await
            }
        }
    })
    .await;

    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    let mode = if request.cascade { " CASCADE" } else { "" };
    record_ddl_audit(
        &state,
        &active,
        StatementKind::Destructive,
        &format!("TRUNCATE {target_summary}{mode}"),
        status,
    )
    .await;

    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn alter_table_column(
    state: State<'_, AppState>,
    request: AlterTableColumnRequest,
) -> Result<(), ErrorPayload> {
    let (kind, destructive_confirmed) = match &request.operation {
        AlterColumnAction::Drop {
            destructive_confirmed,
            ..
        } => (StatementKind::Destructive, *destructive_confirmed),
        AlterColumnAction::Add { .. } | AlterColumnAction::Rename { .. } => {
            (StatementKind::Write, false)
        }
    };
    let (profile, secret, active) =
        authorize_schema_mutation(&state, &request.connection_id, kind, destructive_confirmed)
            .await?;
    let cancel = CancellationToken::new();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        match profile.engine {
            DatabaseEngine::Sqlite => {
                let db_path = PathBuf::from(profile.database.trim());
                let table = request.table.clone();
                let op = request.operation.clone();
                spawn_blocking(move || sqlite_driver::alter_table_column(&db_path, &table, &op))
                    .await
                    .map_err(|_| AppError::Internal)?
            }
            DatabaseEngine::Postgres => {
                shunyadb_driver_postgres::alter_table_column(
                    &profile,
                    secret.as_deref(),
                    &request.schema,
                    &request.table,
                    &request.operation,
                    cancel,
                )
                .await
            }
            DatabaseEngine::Mysql => {
                shunyadb_driver_mysql::alter_table_column(
                    &profile,
                    secret.as_deref(),
                    &request.schema,
                    &request.table,
                    &request.operation,
                    cancel,
                )
                .await
            }
            DatabaseEngine::MongoDb => Err(AppError::InvalidInput(
                "MongoDB collections do not have fixed SQL columns".to_owned(),
            )),
        }
    })
    .await;

    let status = match &res {
        Ok(Ok(())) => "ok",
        _ => "error",
    };
    record_ddl_audit(
        &state,
        &active,
        kind,
        &format!("ALTER TABLE {}", request.table),
        status,
    )
    .await;

    match res {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(map_err(&e)),
        Err(_) => Err(map_err(&AppError::QueryTimeout)),
    }
}

#[tauri::command]
#[specta::specta]
async fn export_query_result(
    path: String,
    format: ExportFormat,
    result: QueryResult,
) -> Result<(), ErrorPayload> {
    let trimmed = path.trim().to_owned();
    if trimmed.is_empty() {
        return Err(map_err(&AppError::InvalidInput(
            "export file path is required".to_owned(),
        )));
    }
    spawn_blocking(move || -> Result<(), AppError> {
        let content = format_export_payload(format, &result)?;
        std::fs::write(&trimmed, content)
            .map_err(|e| AppError::StorageError(format!("failed to write export file: {e}")))
    })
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
        create_sample_database,
        list_connections,
        save_connection,
        delete_connection,
        test_connection,
        diagnose_connection,
        connect_session,
        disconnect_session,
        get_active_session,
        unlock_prod_writes,
        lock_prod_writes,
        list_audit_log,
        list_server_databases,
        list_schema_items,
        get_table_structure,
        create_schema_object,
        rename_schema_object,
        drop_schema_object,
        inspect_truncate_dependencies,
        truncate_schema_objects,
        alter_table_column,
        get_collection_stats,
        list_indexes,
        create_index,
        drop_index,
        create_database,
        drop_database,
        explain_find,
        execute_query,
        cancel_query,
        update_cell,
        list_query_history,
        list_saved_queries,
        save_query_item,
        delete_saved_query,
        export_query_result,
    ])
}

/// Starts the Tauri application runtime.
pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    init_tracing();
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let builder = build_specta();

    #[cfg(debug_assertions)]
    builder.export(
        specta_typescript::Typescript::default(),
        "../src/bindings.ts",
    )?;

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(builder.invoke_handler())
        .setup(move |app| {
            builder.mount_events(app);
            let data_dir = app.path().app_data_dir()?;
            let db_path = data_dir.join("shunyadb.db");
            let store = Arc::new(SqliteStore::init(db_path)?);
            // First run (no saved connections): seed the bundled sample
            // SQLite database so there is something to explore immediately.
            match store.list_connections() {
                Ok(existing) if existing.is_empty() => {
                    if let Err(err) = store.ensure_sample_database() {
                        tracing::warn!(error = %err, "failed to seed sample database");
                    }
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!(error = %err, "failed to check connections for sample seeding");
                }
            }
            app.manage(AppState {
                store,
                secrets: Arc::new(KeyringSecretStore),
                safety: Arc::new(SafetyManager::default()),
                active_queries: Arc::new(Mutex::new(HashMap::new())),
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
        assert_eq!(info.engines.len(), 4);
        assert!(info.engines.contains(&DatabaseEngine::Mysql));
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
