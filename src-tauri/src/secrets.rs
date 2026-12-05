use keyring::{Entry, Error as KeyringError};
use shunyadb_core::{AppError, connections::SecretStore};

const SERVICE_NAME: &str = "shunyadb";

/// Stores database passwords and connection URIs in Windows Credential Manager.
#[derive(Debug, Default)]
pub struct KeyringSecretStore;

impl SecretStore for KeyringSecretStore {
    fn get_secret(&self, key: &str) -> Result<Option<String>, AppError> {
        let entry = Entry::new(SERVICE_NAME, key)
            .map_err(|e| AppError::SecretStoreError(format!("failed to open entry: {e}")))?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(e) => Err(AppError::SecretStoreError(format!(
                "failed to read secret: {e}"
            ))),
        }
    }

    fn set_secret(&self, key: &str, secret: &str) -> Result<(), AppError> {
        let entry = Entry::new(SERVICE_NAME, key)
            .map_err(|e| AppError::SecretStoreError(format!("failed to open entry: {e}")))?;
        entry
            .set_password(secret)
            .map_err(|e| AppError::SecretStoreError(format!("failed to save secret: {e}")))
    }

    fn delete_secret(&self, key: &str) -> Result<(), AppError> {
        let entry = Entry::new(SERVICE_NAME, key)
            .map_err(|e| AppError::SecretStoreError(format!("failed to open entry: {e}")))?;
        match entry.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(e) => Err(AppError::SecretStoreError(format!(
                "failed to delete secret: {e}"
            ))),
        }
    }
}
