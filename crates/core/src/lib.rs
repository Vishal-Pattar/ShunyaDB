pub mod connections;
pub mod diagnostics;
pub mod query;
pub mod safety;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use specta::Type;
use thiserror::Error;
use tokio_util::sync::CancellationToken;

/// Application metadata returned by the Phase 0 health/info command.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub phase: String,
    pub engines: Vec<DatabaseEngine>,
}

/// Supported database engines.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DatabaseEngine {
    Postgres,
    MongoDb,
    Sqlite,
    Mysql,
}

impl DatabaseEngine {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Postgres => "postgres",
            Self::MongoDb => "mongoDb",
            Self::Sqlite => "sqlite",
            Self::Mysql => "mysql",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "postgres" => Ok(Self::Postgres),
            "mongoDb" => Ok(Self::MongoDb),
            "sqlite" => Ok(Self::Sqlite),
            "mysql" => Ok(Self::Mysql),
            _ => Err(AppError::InvalidInput(format!("unknown engine: {raw}"))),
        }
    }
}

/// Stable machine-readable error codes exposed across the IPC boundary.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    InvalidInput,
    NotFound,
    ConnectionFailed,
    ReadOnlyViolation,
    DestructiveConfirmationRequired,
    SecretStoreError,
    StorageError,
    QueryTimeout,
    QueryCancelled,
    Internal,
}

/// Serializable error payload sent to the frontend (never contains raw driver errors or secrets).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ErrorPayload {
    pub code: ErrorCode,
    pub message: String,
    pub retryable: bool,
    pub diagnosis: Option<diagnostics::ErrorDiagnosis>,
}

/// Core error enum for `ShunyaDB` domain and driver operations.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("invalid input: {0}")]
    InvalidInput(String),

    #[error("record not found: {0}")]
    NotFound(String),

    #[error("connection failed: {0}")]
    ConnectionFailed(String),

    #[error("operation blocked: connection is read-only")]
    ReadOnlyViolation,

    #[error("destructive statement requires explicit confirmation")]
    DestructiveConfirmationRequired,

    #[error("credential store error: {0}")]
    SecretStoreError(String),

    #[error("local storage error: {0}")]
    StorageError(String),

    #[error("query timed out")]
    QueryTimeout,

    #[error("query cancelled")]
    QueryCancelled,

    #[error("internal error")]
    Internal,
}

impl From<&AppError> for ErrorPayload {
    fn from(err: &AppError) -> Self {
        let (code, message, retryable) = match err {
            AppError::InvalidInput(msg) => (ErrorCode::InvalidInput, msg.clone(), false),
            AppError::NotFound(msg) => (ErrorCode::NotFound, msg.clone(), false),
            AppError::ConnectionFailed(msg) => (ErrorCode::ConnectionFailed, msg.clone(), true),
            AppError::ReadOnlyViolation => (ErrorCode::ReadOnlyViolation, err.to_string(), false),
            AppError::DestructiveConfirmationRequired => (
                ErrorCode::DestructiveConfirmationRequired,
                err.to_string(),
                false,
            ),
            AppError::SecretStoreError(msg) => (ErrorCode::SecretStoreError, msg.clone(), false),
            AppError::StorageError(msg) => (ErrorCode::StorageError, msg.clone(), false),
            AppError::QueryTimeout => (ErrorCode::QueryTimeout, err.to_string(), true),
            AppError::QueryCancelled => (ErrorCode::QueryCancelled, err.to_string(), false),
            AppError::Internal => (
                ErrorCode::Internal,
                "An unexpected internal error occurred.".to_owned(),
                false,
            ),
        };
        let diagnosis = Some(diagnostics::diagnose_error(code, &message));
        Self {
            code,
            message,
            retryable,
            diagnosis,
        }
    }
}

/// Capability flags describing what a database driver supports.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[allow(clippy::struct_excessive_bools)]
pub struct DriverCapabilities {
    pub sql_queries: bool,
    pub document_queries: bool,
    pub schemas: bool,
    pub transactions: bool,
}

/// Shared async driver contract implemented by each database engine.
#[async_trait]
pub trait DatabaseDriver: Send + Sync {
    /// Returns the engine kind for this driver.
    fn engine(&self) -> DatabaseEngine;

    /// Returns static capability flags for UI adaptation.
    fn capabilities(&self) -> DriverCapabilities;

    /// Verifies connectivity using a cancellation token.
    async fn ping(&self, cancel: CancellationToken) -> Result<(), AppError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_payload_maps_read_only_violation() {
        let err = AppError::ReadOnlyViolation;
        let payload = ErrorPayload::from(&err);
        assert_eq!(payload.code, ErrorCode::ReadOnlyViolation);
        assert!(!payload.retryable);
    }
}
