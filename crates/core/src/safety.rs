use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{AppError, connections::EnvironmentTag};

/// Classification of a statement before execution.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum StatementKind {
    Read,
    Write,
    Destructive,
}

impl StatementKind {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Write => "write",
            Self::Destructive => "destructive",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "read" => Ok(Self::Read),
            "write" => Ok(Self::Write),
            "destructive" => Ok(Self::Destructive),
            _ => Err(AppError::InvalidInput(format!(
                "unknown statement kind: {raw}"
            ))),
        }
    }
}

/// Runtime safety state for an active connection session (enforced in Rust).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionSafetyState {
    pub connection_id: String,
    pub connection_name: String,
    pub database: String,
    pub environment: EnvironmentTag,
    pub is_read_only: bool,
    pub prod_writes_unlocked: bool,
}

impl SessionSafetyState {
    /// Creates the initial safety state for a connection.
    /// `prod` connections always start read-only with `prod_writes_unlocked = false`.
    #[must_use]
    pub fn new(
        connection_id: String,
        connection_name: String,
        database: String,
        environment: EnvironmentTag,
        read_only_default: bool,
    ) -> Self {
        let is_read_only = environment == EnvironmentTag::Prod || read_only_default;
        Self {
            connection_id,
            connection_name,
            database,
            environment,
            is_read_only,
            prod_writes_unlocked: false,
        }
    }
}

/// Local audit log entry recorded for every executed statement.
/// Never stores secrets or query result data.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuditEntry {
    pub id: String,
    pub timestamp_utc: String,
    pub connection_id: String,
    pub connection_name: String,
    pub environment: EnvironmentTag,
    pub statement_kind: StatementKind,
    pub statement_preview: String,
    pub status: String,
}

/// Strips leading SQL line/block comments and whitespace for classification.
fn strip_leading_sql_comments(input: &str) -> &str {
    let mut s = input.trim_start();
    loop {
        if let Some(rest) = s.strip_prefix("--") {
            s = rest
                .split_once('\n')
                .map_or("", |(_, after)| after.trim_start());
        } else if let Some(rest) = s.strip_prefix("/*") {
            s = rest
                .split_once("*/")
                .map_or("", |(_, after)| after.trim_start());
        } else {
            break;
        }
    }
    s
}

/// Classifies a SQL statement (`PostgreSQL` / `SQLite`) before execution.
#[must_use]
pub fn classify_sql(sql: &str) -> StatementKind {
    let cleaned = strip_leading_sql_comments(sql);
    let upper = cleaned.to_ascii_uppercase();
    let first_word = upper.split_whitespace().next().unwrap_or("");

    match first_word {
        "" | "SELECT" | "SHOW" | "EXPLAIN" | "DESCRIBE" | "WITH" | "VALUES" => StatementKind::Read,
        "PRAGMA" => {
            if upper.contains('=') {
                StatementKind::Write
            } else {
                StatementKind::Read
            }
        }
        "DROP" | "TRUNCATE" => StatementKind::Destructive,
        "DELETE" | "UPDATE" => {
            if has_where_clause(&upper) {
                StatementKind::Write
            } else {
                StatementKind::Destructive
            }
        }
        _ => StatementKind::Write,
    }
}

fn has_where_clause(upper_sql: &str) -> bool {
    upper_sql
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .any(|tok| tok == "WHERE")
}

/// Classifies a `MongoDB` operation name before execution.
#[must_use]
pub fn classify_mongo(operation: &str) -> StatementKind {
    let normalized = operation.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "find"
        | "findone"
        | "aggregate"
        | "countdocuments"
        | "estimateddocumentcount"
        | "distinct"
        | "listcollections"
        | "ping" => StatementKind::Read,
        "drop" | "dropcollection" | "dropdatabase" | "deleteone" | "deletemany" => {
            StatementKind::Destructive
        }
        _ => StatementKind::Write,
    }
}

/// Enforces read-only and destructive confirmation rules in the Rust layer.
pub fn check_execution_allowed(
    state: &SessionSafetyState,
    kind: StatementKind,
    destructive_confirmed: bool,
) -> Result<(), AppError> {
    if state.is_read_only && kind != StatementKind::Read {
        return Err(AppError::ReadOnlyViolation);
    }
    if kind == StatementKind::Destructive && !destructive_confirmed {
        return Err(AppError::DestructiveConfirmationRequired);
    }
    Ok(())
}

/// Truncates a statement for audit logging without storing excessive text.
#[must_use]
pub fn truncate_preview(raw: &str, max_chars: usize) -> String {
    let normalized: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.chars().count() <= max_chars {
        normalized
    } else {
        let mut out: String = normalized.chars().take(max_chars).collect();
        out.push_str("...");
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_sql_statements_accurately() {
        assert_eq!(classify_sql("SELECT * FROM users"), StatementKind::Read);
        assert_eq!(classify_sql("-- comment\nSELECT 1"), StatementKind::Read);
        assert_eq!(
            classify_sql("DELETE FROM users WHERE id = 1"),
            StatementKind::Write
        );
        assert_eq!(
            classify_sql("DELETE FROM users"),
            StatementKind::Destructive
        );
        assert_eq!(
            classify_sql("UPDATE users SET active = false"),
            StatementKind::Destructive
        );
        assert_eq!(classify_sql("DROP TABLE users"), StatementKind::Destructive);
        assert_eq!(
            classify_sql("TRUNCATE TABLE events"),
            StatementKind::Destructive
        );
    }

    #[test]
    fn classifies_mongo_operations_accurately() {
        assert_eq!(classify_mongo("find"), StatementKind::Read);
        assert_eq!(classify_mongo("aggregate"), StatementKind::Read);
        assert_eq!(classify_mongo("insertOne"), StatementKind::Write);
        assert_eq!(classify_mongo("replaceOne"), StatementKind::Write);
        assert_eq!(classify_mongo("deleteOne"), StatementKind::Destructive);
        assert_eq!(classify_mongo("deleteMany"), StatementKind::Destructive);
        assert_eq!(classify_mongo("drop"), StatementKind::Destructive);
    }

    #[test]
    fn prod_starts_read_only_and_blocks_writes() {
        let state = SessionSafetyState::new(
            "conn-1".to_owned(),
            "Prod DB".to_owned(),
            "analytics".to_owned(),
            EnvironmentTag::Prod,
            false,
        );
        assert!(state.is_read_only);
        assert!(!state.prod_writes_unlocked);
        assert!(check_execution_allowed(&state, StatementKind::Read, false).is_ok());
        assert!(matches!(
            check_execution_allowed(&state, StatementKind::Write, false),
            Err(AppError::ReadOnlyViolation)
        ));
    }

    #[test]
    fn destructive_requires_explicit_confirmation_even_when_writable() {
        let state = SessionSafetyState::new(
            "conn-2".to_owned(),
            "Dev DB".to_owned(),
            "dev_db".to_owned(),
            EnvironmentTag::Dev,
            false,
        );
        assert!(!state.is_read_only);
        assert!(matches!(
            check_execution_allowed(&state, StatementKind::Destructive, false),
            Err(AppError::DestructiveConfirmationRequired)
        ));
        assert!(check_execution_allowed(&state, StatementKind::Destructive, true).is_ok());
    }
}
