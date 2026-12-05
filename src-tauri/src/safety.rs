use shunyadb_core::{AppError, connections::ConnectionProfile, safety::SessionSafetyState};
use tokio::sync::RwLock;

/// Tracks the active connection session's safety state in the Rust layer.
#[derive(Debug, Default)]
pub struct SafetyManager {
    active: RwLock<Option<SessionSafetyState>>,
}

impl SafetyManager {
    pub async fn set_active(
        &self,
        profile: &ConnectionProfile,
        database_override: Option<&str>,
    ) -> SessionSafetyState {
        let effective_db = database_override
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| profile.database.trim())
            .to_owned();
        let state = SessionSafetyState::new(
            profile.id.clone(),
            profile.name.clone(),
            effective_db,
            profile.environment,
            profile.read_only_default,
        );
        let mut guard = self.active.write().await;
        *guard = Some(state.clone());
        state
    }

    pub async fn clear_active(&self) {
        let mut guard = self.active.write().await;
        *guard = None;
    }

    pub async fn get_active(&self) -> Option<SessionSafetyState> {
        self.active.read().await.clone()
    }

    pub async fn unlock_prod_writes(
        &self,
        connection_id: &str,
    ) -> Result<SessionSafetyState, AppError> {
        let mut guard = self.active.write().await;
        let state = guard
            .as_mut()
            .ok_or_else(|| AppError::NotFound("no active connection session".to_owned()))?;
        if state.connection_id != connection_id {
            return Err(AppError::InvalidInput(
                "connection_id does not match active session".to_owned(),
            ));
        }
        state.is_read_only = false;
        state.prod_writes_unlocked = true;
        Ok(state.clone())
    }

    pub async fn lock_prod_writes(
        &self,
        connection_id: &str,
    ) -> Result<SessionSafetyState, AppError> {
        let mut guard = self.active.write().await;
        let state = guard
            .as_mut()
            .ok_or_else(|| AppError::NotFound("no active connection session".to_owned()))?;
        if state.connection_id != connection_id {
            return Err(AppError::InvalidInput(
                "connection_id does not match active session".to_owned(),
            ));
        }
        state.is_read_only = true;
        state.prod_writes_unlocked = false;
        Ok(state.clone())
    }
}
