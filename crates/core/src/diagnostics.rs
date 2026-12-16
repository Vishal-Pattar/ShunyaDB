use serde::{Deserialize, Serialize};
use specta::Type;

use crate::ErrorCode;

/// High-level category for diagnosed errors so the UI can show tailored guidance.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiagnosticCategory {
    Network,
    Tls,
    Auth,
    NotFound,
    Syntax,
    Permission,
    ReadOnly,
    Timeout,
    Config,
    Unknown,
}

/// Optional 1-click recovery action suggested by the diagnostic engine.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiagnosticQuickAction {
    Retry,
    EditConnection,
    RunDiagnostics,
    UnlockWrites,
}

/// Actionable diagnosis attached to an `ErrorPayload`.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ErrorDiagnosis {
    pub category: DiagnosticCategory,
    pub title: String,
    pub cause: String,
    pub suggestions: Vec<String>,
    pub quick_action: Option<DiagnosticQuickAction>,
}

/// Status of an individual step in the multi-step connection doctor.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiagnosticStepStatus {
    Passed,
    Failed,
    Warning,
    Skipped,
}

/// Single step result inside `ConnectionDiagnosticsReport`.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticStepResult {
    pub id: String,
    pub label: String,
    pub status: DiagnosticStepStatus,
    pub latency_ms: Option<u32>,
    pub detail: String,
    pub hint: Option<String>,
}

/// Full multi-step connection doctor report returned by `diagnose_connection`.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionDiagnosticsReport {
    pub connection_id: String,
    pub ok: bool,
    pub summary: String,
    pub total_latency_ms: u32,
    pub steps: Vec<DiagnosticStepResult>,
}

/// Analyzes an error code and sanitized message to produce actionable diagnostic guidance.
#[must_use]
#[allow(clippy::too_many_lines)]
pub fn diagnose_error(code: ErrorCode, message: &str) -> ErrorDiagnosis {
    let lower = message.to_ascii_lowercase();

    match code {
        ErrorCode::ReadOnlyViolation => ErrorDiagnosis {
            category: DiagnosticCategory::ReadOnly,
            title: "Write blocked on read-only connection".to_owned(),
            cause: "This connection is currently in read-only mode (default for production connections) to prevent accidental data changes.".to_owned(),
            suggestions: vec![
                "Click 'Unlock Writes' in the safety banner if you intentionally need write access for this session.".to_owned(),
                "Or edit the connection profile if this is a development/staging database.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::UnlockWrites),
        },
        ErrorCode::QueryTimeout => ErrorDiagnosis {
            category: DiagnosticCategory::Timeout,
            title: "Query timed out".to_owned(),
            cause: "The database took longer than the configured timeout to respond.".to_owned(),
            suggestions: vec![
                "Add a LIMIT or a more selective WHERE filter to reduce scanned rows.".to_owned(),
                "Check whether the target table/collection is missing an index or locked by another transaction.".to_owned(),
                "Run Connection Diagnostics if the server feels unresponsive.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::Retry),
        },
        ErrorCode::QueryCancelled => ErrorDiagnosis {
            category: DiagnosticCategory::Unknown,
            title: "Operation cancelled".to_owned(),
            cause: "The query was cancelled before completion.".to_owned(),
            suggestions: vec!["Re-run the query whenever you are ready.".to_owned()],
            quick_action: Some(DiagnosticQuickAction::Retry),
        },
        ErrorCode::SecretStoreError => ErrorDiagnosis {
            category: DiagnosticCategory::Auth,
            title: "Credential lookup failed".to_owned(),
            cause: "ShunyaDB could not read or write the saved password/URI in Windows Credential Manager.".to_owned(),
            suggestions: vec![
                "Open Edit Connection, re-enter the password or connection URI, and save again.".to_owned(),
                "Ensure Windows Credential Manager is accessible for your user account.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::EditConnection),
        },
        ErrorCode::DestructiveConfirmationRequired => ErrorDiagnosis {
            category: DiagnosticCategory::Permission,
            title: "Destructive operation requires confirmation".to_owned(),
            cause: "Statements like DROP, TRUNCATE, DELETE/UPDATE without WHERE, or MongoDB drop/deleteMany are guarded against accidental runs.".to_owned(),
            suggestions: vec![
                "Review the statement carefully and confirm in the prompt if you intend to run it.".to_owned(),
                "Add a WHERE clause if you only meant to modify specific rows.".to_owned(),
            ],
            quick_action: None,
        },
        _ => diagnose_by_message(code, &lower),
    }
}

#[allow(clippy::too_many_lines)]
fn diagnose_by_message(code: ErrorCode, lower: &str) -> ErrorDiagnosis {
    // 0. No default database configured / database does not exist (SQLSTATE 3D000)
    if lower.contains("[3d000]") || lower.contains("no default database specified") {
        return ErrorDiagnosis {
            category: DiagnosticCategory::NotFound,
            title: "Database does not exist (3D000)".to_owned(),
            cause: "The target database does not exist on the server (or no default database was specified and 'postgres' was not found).".to_owned(),
            suggestions: vec![
                "Open Edit Connection and enter your specific Database name (e.g. kagaz, app_db).".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::EditConnection),
        };
    }

    // 1. Authentication / credentials (SQLSTATE 28P01 / 28000)
    if lower.contains("[28p01]")
        || lower.contains("[28000]")
        || lower.contains("password authentication failed")
        || lower.contains("authentication failed")
        || lower.contains("scram")
        || lower.contains("bad auth")
        || lower.contains("no pg_hba.conf entry")
        || lower.contains("invalid credentials")
    {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Auth,
            title: "Authentication rejected by server".to_owned(),
            cause: "The database rejected the username, password, or host access rule (pg_hba.conf / authSource).".to_owned(),
            suggestions: vec![
                "Verify username, password, and default database in Edit Connection.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::EditConnection),
        };
    }

    // 2. Network: connection refused
    if lower.contains("10061")
        || lower.contains("connection refused")
        || lower.contains("actively refused")
    {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Network,
            title: "Database server refused the connection".to_owned(),
            cause: "No database service is listening on that host and port, or a firewall is rejecting the connection.".to_owned(),
            suggestions: vec![
                "Start your local database service (e.g. the native PostgreSQL/MongoDB Windows services), or Docker containers (`just db-up` if Docker is installed).".to_owned(),
                "Verify the host and port (default: 5432 for PostgreSQL, 27017 for MongoDB).".to_owned(),
                "If connecting remotely, check VPN access, firewall rules, and server listen_addresses.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::RunDiagnostics),
        };
    }

    // 2. Network: DNS / unknown host
    if lower.contains("11001")
        || lower.contains("no such host")
        || lower.contains("failed to lookup address")
        || lower.contains("name or service not known")
        || lower.contains("dns")
    {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Network,
            title: "Hostname could not be resolved".to_owned(),
            cause: "DNS lookup failed for the configured host.".to_owned(),
            suggestions: vec![
                "Check the hostname for typos or extra spaces.".to_owned(),
                "Use `127.0.0.1` or `localhost` for databases running on this machine.".to_owned(),
                "Verify your internet or VPN connection if connecting to a private/cloud host."
                    .to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::EditConnection),
        };
    }

    // 3. Network: timeout
    if lower.contains("timed out") || lower.contains("10060") || lower.contains("timeout") {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Timeout,
            title: "Connection timed out".to_owned(),
            cause: "The server did not respond within the timeout window. Packets may be dropped by a firewall or security group.".to_owned(),
            suggestions: vec![
                "Check cloud security groups / IP allowlists (e.g. AWS RDS, Atlas, Neon, Supabase).".to_owned(),
                "Confirm the port number and that your VPN is active if required.".to_owned(),
                "Run Connection Diagnostics to pinpoint which network step stalled.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::RunDiagnostics),
        };
    }

    // 4. TLS / SSL handshake issues
    if lower.contains("tls")
        || lower.contains("ssl")
        || lower.contains("certificate")
        || lower.contains("handshake")
    {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Tls,
            title: "TLS / SSL handshake failed".to_owned(),
            cause: "The client and database server could not agree on an encrypted TLS/SSL connection.".to_owned(),
            suggestions: vec![
                "For local or Docker databases without TLS, change SSL Mode to `Disable` or `Prefer`.".to_owned(),
                "For cloud databases (Neon, Supabase, RDS, Atlas), set SSL Mode to `Require` or `Verify Full`.".to_owned(),
                "Check if the server's certificate hostname matches your connection host.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::EditConnection),
        };
    }

    // 5. Missing database / table / collection / column (SQLSTATE 42P01 / 42703)
    if lower.contains("[42p01]")
        || lower.contains("[42703]")
        || lower.contains("does not exist")
        || lower.contains("no such table")
        || lower.contains("no such column")
        || lower.contains("namespacenotfound")
        || lower.contains("unknown database")
    {
        return ErrorDiagnosis {
            category: DiagnosticCategory::NotFound,
            title: "Database, table, or column not found".to_owned(),
            cause: "The referenced database, schema, table, collection, or column does not exist (or has a different case/schema).".to_owned(),
            suggestions: vec![
                "Check spelling and casing—PostgreSQL identifiers with uppercase need double quotes (e.g. `\"MyTable\"`).".to_owned(),
                "Include the schema prefix if not in `public` (e.g. `analytics.events`).".to_owned(),
                "Refresh the Schema Explorer to inspect available tables/columns.".to_owned(),
            ],
            quick_action: None,
        };
    }

    // 7. Insufficient privileges (SQLSTATE 42501)
    if lower.contains("[42501]")
        || lower.contains("permission denied")
        || lower.contains("not authorized")
        || lower.contains("unauthorized")
        || lower.contains("insufficient privilege")
    {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Permission,
            title: "Permission denied by database".to_owned(),
            cause: "Your database user does not have privileges for this operation or object.".to_owned(),
            suggestions: vec![
                "Verify your role has SELECT / INSERT / UPDATE / DDL grants on this schema or collection.".to_owned(),
                "Switch to a privileged role if you need to inspect or alter this object.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::EditConnection),
        };
    }

    // 8. SQLite file open errors
    if lower.contains("sqlite open failed") || lower.contains("unable to open database file") {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Config,
            title: "Could not open SQLite database file".to_owned(),
            cause: "The SQLite file path could not be opened or created.".to_owned(),
            suggestions: vec![
                "Verify the file path exists and has read/write permissions.".to_owned(),
                "Check that another program does not hold an exclusive lock on the file."
                    .to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::EditConnection),
        };
    }

    // 9. Syntax / JSON format errors
    if lower.contains("syntax error")
        || lower.contains("near \"")
        || lower.contains("expected")
        || lower.contains("json")
        || lower.contains("unterminated")
    {
        return ErrorDiagnosis {
            category: DiagnosticCategory::Syntax,
            title: "Query syntax or format error".to_owned(),
            cause: "The database or parser could not understand the query or JSON payload.".to_owned(),
            suggestions: vec![
                "Check SQL keywords, missing commas, or unclosed quotes (`'text'` for strings, `\"col\"` for identifiers).".to_owned(),
                "For MongoDB, ensure your filter/document is valid JSON with double-quoted keys (e.g. `{\"status\": \"active\"}`).".to_owned(),
            ],
            quick_action: None,
        };
    }

    // 10. Generic fallback by ErrorCode
    match code {
        ErrorCode::ConnectionFailed => ErrorDiagnosis {
            category: DiagnosticCategory::Network,
            title: "Could not connect to database".to_owned(),
            cause: "The database connection attempt failed.".to_owned(),
            suggestions: vec![
                "Run Connection Diagnostics to test network reachability, TLS, and authentication step-by-step.".to_owned(),
                "Double-check host, port, database name, and SSL settings in Edit Connection.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::RunDiagnostics),
        },
        ErrorCode::InvalidInput => ErrorDiagnosis {
            category: DiagnosticCategory::Config,
            title: "Invalid input or query".to_owned(),
            cause: "The operation was rejected due to invalid input or a database constraint.".to_owned(),
            suggestions: vec![
                "Review the error details below and check column types, constraints, or query syntax.".to_owned(),
            ],
            quick_action: None,
        },
        _ => ErrorDiagnosis {
            category: DiagnosticCategory::Unknown,
            title: "Operation failed".to_owned(),
            cause: "An error occurred while executing the operation.".to_owned(),
            suggestions: vec![
                "Inspect the technical details below or retry the operation.".to_owned(),
            ],
            quick_action: Some(DiagnosticQuickAction::Retry),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diagnoses_connection_refused_as_network_with_diagnostics_action() {
        let diag = diagnose_error(
            ErrorCode::ConnectionFailed,
            "could not reach 127.0.0.1:5432: No connection could be made because the target machine actively refused it. (os error 10061)",
        );
        assert_eq!(diag.category, DiagnosticCategory::Network);
        assert_eq!(
            diag.quick_action,
            Some(DiagnosticQuickAction::RunDiagnostics)
        );
        assert_ne!(diag.suggestions, Vec::<String>::new());
    }

    #[test]
    fn diagnoses_tls_and_auth_separately() {
        let tls = diagnose_error(
            ErrorCode::ConnectionFailed,
            "PostgreSQL TLS connect failed: certificate verify failed",
        );
        assert_eq!(tls.category, DiagnosticCategory::Tls);

        let auth = diagnose_error(
            ErrorCode::ConnectionFailed,
            "PostgreSQL connect failed: password authentication failed for user \"postgres\"",
        );
        assert_eq!(auth.category, DiagnosticCategory::Auth);
        assert_eq!(
            auth.quick_action,
            Some(DiagnosticQuickAction::EditConnection)
        );
    }

    #[test]
    fn diagnoses_missing_relation_and_readonly() {
        let missing = diagnose_error(
            ErrorCode::InvalidInput,
            "PostgreSQL query error: relation \"users_typo\" does not exist",
        );
        assert_eq!(missing.category, DiagnosticCategory::NotFound);

        let ro = diagnose_error(
            ErrorCode::ReadOnlyViolation,
            "operation blocked: connection is read-only",
        );
        assert_eq!(ro.category, DiagnosticCategory::ReadOnly);
        assert_eq!(ro.quick_action, Some(DiagnosticQuickAction::UnlockWrites));
    }
}
