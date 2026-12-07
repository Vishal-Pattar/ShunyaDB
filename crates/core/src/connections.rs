use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{AppError, DatabaseEngine};

/// Target environment for a saved database connection.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum EnvironmentTag {
    Dev,
    Staging,
    Prod,
}

impl EnvironmentTag {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Dev => "dev",
            Self::Staging => "staging",
            Self::Prod => "prod",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "dev" => Ok(Self::Dev),
            "staging" => Ok(Self::Staging),
            "prod" => Ok(Self::Prod),
            _ => Err(AppError::InvalidInput(format!(
                "unknown environment tag: {raw}"
            ))),
        }
    }
}

/// TLS/SSL mode for network database connections.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum SslMode {
    Disable,
    #[default]
    Prefer,
    Require,
    VerifyFull,
}

impl SslMode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Disable => "disable",
            Self::Prefer => "prefer",
            Self::Require => "require",
            Self::VerifyFull => "verifyFull",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "disable" => Ok(Self::Disable),
            "prefer" => Ok(Self::Prefer),
            "require" => Ok(Self::Require),
            "verifyFull" => Ok(Self::VerifyFull),
            _ => Err(AppError::InvalidInput(format!("unknown ssl mode: {raw}"))),
        }
    }
}

/// Non-sensitive connection metadata stored in local SQLite.
/// Secrets (passwords / connection URIs) are never included here.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfile {
    pub id: String,
    pub name: String,
    pub engine: DatabaseEngine,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    pub environment: EnvironmentTag,
    pub ssl_mode: SslMode,
    pub read_only_default: bool,
    pub has_secret: bool,
    pub created_at: String,
    pub updated_at: String,
}

/// Input payload for creating or updating a connection profile.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInput {
    pub id: Option<String>,
    pub name: String,
    pub engine: DatabaseEngine,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    pub environment: EnvironmentTag,
    pub ssl_mode: SslMode,
    #[serde(default)]
    pub read_only_default: bool,
    /// Optional password or connection URI; stored only in Windows Credential Manager.
    pub secret: Option<String>,
}

/// Result of testing a connection profile.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub latency_ms: u32,
    pub message: String,
}

/// Abstraction over OS credential storage (Windows Credential Manager in production).
pub trait SecretStore: Send + Sync {
    fn get_secret(&self, key: &str) -> Result<Option<String>, AppError>;
    fn set_secret(&self, key: &str, secret: &str) -> Result<(), AppError>;
    fn delete_secret(&self, key: &str) -> Result<(), AppError>;
}
