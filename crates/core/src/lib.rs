pub mod connections;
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
}

impl DatabaseEngine {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Postgres => "postgres",
            Self::MongoDb => "mongoDb",
            Self::Sqlite => "sqlite",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "postgres" => Ok(Self::Postgres),
            "mongoDb" => Ok(Self::MongoDb),
            "sqlite" => Ok(Self::Sqlite),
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
        match err {
            AppError::InvalidInput(msg) => Self {
                code: ErrorCode::InvalidInput,
                message: msg.clone(),
                retryable: false,
            },
            AppError::NotFound(msg) => Self {
                code: ErrorCode::NotFound,
                message: msg.clone(),
                retryable: false,
            },
            AppError::ConnectionFailed(msg) => Self {
                code: ErrorCode::ConnectionFailed,
                message: msg.clone(),
                retryable: true,
            },
            AppError::ReadOnlyViolation => Self {
                code: ErrorCode::ReadOnlyViolation,
                message: err.to_string(),
                retryable: false,
            },
            AppError::DestructiveConfirmationRequired => Self {
                code: ErrorCode::DestructiveConfirmationRequired,
                message: err.to_string(),
                retryable: false,
            },
            AppError::SecretStoreError(msg) => Self {
                code: ErrorCode::SecretStoreError,
                message: msg.clone(),
                retryable: false,
            },
            AppError::StorageError(msg) => Self {
                code: ErrorCode::StorageError,
                message: msg.clone(),
                retryable: false,
            },
            AppError::QueryTimeout => Self {
                code: ErrorCode::QueryTimeout,
                message: err.to_string(),
                retryable: true,
            },
            AppError::QueryCancelled => Self {
                code: ErrorCode::QueryCancelled,
                message: err.to_string(),
                retryable: false,
            },
            AppError::Internal => Self {
                code: ErrorCode::Internal,
                message: "An unexpected internal error occurred.".to_owned(),
                retryable: false,
            },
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
