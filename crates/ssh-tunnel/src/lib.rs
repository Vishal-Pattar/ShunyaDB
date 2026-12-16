//! SSH local port forwarding shared by the TCP database drivers.
//!
//! Each driver operation opens a short-lived tunnel: an ephemeral loopback
//! listener whose single allowed target is the configured database host/port.
//! The driver then connects to `127.0.0.1:<local port>` exactly as it would
//! to a local server, and the tunnel is dropped when the operation ends.
//!
//! Host-key verification: v1 accepts any server host key and logs its
//! fingerprint at `warn` level (the same posture as an `EncryptedOnly`
//! TLS verifier). Strict known-hosts verification is a follow-up; do not
//! expose this build to untrusted networks expecting host authentication.

use std::{net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};

use russh::client;
use shunyadb_core::{
    AppError,
    connections::{ConnectionProfile, SshAuthType},
};
use tokio::{net::TcpListener, task::JoinHandle};
use tokio_util::sync::CancellationToken;

/// Authentication material for the SSH jump host.
#[derive(Debug, Clone)]
pub enum SshAuth {
    /// Password authentication (secret from the OS credential store).
    Password(String),
    /// Public-key authentication from a local private-key file.
    PrivateKey {
        /// Path to the OpenSSH private key file.
        path: PathBuf,
        /// Optional key passphrase (secret from the OS credential store).
        passphrase: Option<String>,
    },
}

/// Everything needed to open one tunnel to a target database endpoint.
#[derive(Debug, Clone)]
pub struct SshTunnelConfig {
    /// SSH jump-host hostname or IP.
    pub host: String,
    /// SSH jump-host port (usually 22).
    pub port: u16,
    /// SSH username.
    pub username: String,
    /// Authentication material.
    pub auth: SshAuth,
    /// Database host reachable from the jump host.
    pub target_host: String,
    /// Database port reachable from the jump host.
    pub target_port: u16,
}

impl SshTunnelConfig {
    /// Builds a tunnel config from a connection profile, or returns `None`
    /// when the profile has SSH tunneling disabled.
    ///
    /// # Errors
    /// Returns an error when tunneling is enabled but required fields are
    /// missing (host, username, or the matching secret/key path).
    pub fn from_profile(
        profile: &ConnectionProfile,
        target_host: &str,
        target_port: u16,
    ) -> Result<Option<Self>, AppError> {
        if !profile.ssh_enabled {
            return Ok(None);
        }
        let host = profile.ssh_host.trim();
        let username = profile.ssh_username.trim();
        if host.is_empty() || username.is_empty() {
            return Err(AppError::InvalidInput(
                "SSH tunnel is enabled but host or username is empty".to_owned(),
            ));
        }
        let auth = match profile.ssh_auth_type {
            SshAuthType::Password => {
                let secret = profile.ssh_secret.clone().unwrap_or_default();
                if secret.is_empty() {
                    return Err(AppError::InvalidInput(
                        "SSH tunnel requires a saved SSH password".to_owned(),
                    ));
                }
                SshAuth::Password(secret)
            }
            SshAuthType::PrivateKey => {
                let key_path = profile.ssh_key_path.trim();
                if key_path.is_empty() {
                    return Err(AppError::InvalidInput(
                        "SSH tunnel requires a private key file path".to_owned(),
                    ));
                }
                SshAuth::PrivateKey {
                    path: PathBuf::from(key_path),
                    passphrase: profile.ssh_secret.clone().filter(|s| !s.trim().is_empty()),
                }
            }
        };
        Ok(Some(Self {
            host: host.to_owned(),
            port: if profile.ssh_port == 0 {
                22
            } else {
                profile.ssh_port
            },
            username: username.to_owned(),
            auth,
            target_host: target_host.to_owned(),
            target_port,
        }))
    }
}

struct TunnelHandler;

impl client::Handler for TunnelHandler {
    type Error = russh::Error;

    fn check_server_key(
        &mut self,
        server_public_key: &russh::keys::PublicKeyOrCertificate,
    ) -> impl std::future::Future<Output = Result<bool, Self::Error>> {
        tracing::warn!(
            fingerprint = %server_public_key
                .public_key()
                .fingerprint(russh::keys::HashAlg::Sha256),
            "SSH host key accepted without verification (v1)"
        );
        std::future::ready(Ok(true))
    }
}

/// A live local port forward. Dropping (or explicitly closing) the tunnel
/// stops the listener and tears down any bridged connections.
#[derive(Debug)]
pub struct SshTunnel {
    local_addr: SocketAddr,
    shutdown: CancellationToken,
    handle: Option<JoinHandle<()>>,
}

impl SshTunnel {
    /// Loopback address drivers should connect to instead of the real host.
    #[must_use]
    pub const fn local_addr(&self) -> SocketAddr {
        self.local_addr
    }

    /// Starts the tunnel: SSH handshake + auth, then a loopback listener
    /// bridged to direct-tcpip channels toward the target endpoint.
    ///
    /// # Errors
    /// Returns `ConnectionFailed` for network/handshake/auth failures.
    pub async fn start(config: SshTunnelConfig) -> Result<Self, AppError> {
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|e| AppError::ConnectionFailed(format!("SSH tunnel listen failed: {e}")))?;
        let local_addr = listener
            .local_addr()
            .map_err(|e| AppError::ConnectionFailed(format!("SSH tunnel listen failed: {e}")))?;

        let client = connect_and_authenticate(&config).await?;

        let shutdown = CancellationToken::new();
        let accept_shutdown = shutdown.clone();
        let target_host = config.target_host.clone();
        let target_port = config.target_port;
        let handle = tokio::spawn(async move {
            let client = client;
            loop {
                let accepted = tokio::select! {
                    () = accept_shutdown.cancelled() => break,
                    accepted = listener.accept() => accepted,
                };
                let Ok((mut tcp_stream, _)) = accepted else {
                    break;
                };
                // The russh client handle is single-owner, so channels are
                // opened sequentially here and bridged in spawned tasks.
                let channel = tokio::select! {
                    () = accept_shutdown.cancelled() => break,
                    res = client.channel_open_direct_tcpip(
                        target_host.clone(),
                        u32::from(target_port),
                        "127.0.0.1",
                        u32::from(local_addr.port()),
                    ) => res,
                };
                let Ok(channel) = channel else {
                    continue;
                };
                let conn_shutdown = accept_shutdown.clone();
                tokio::spawn(async move {
                    let mut channel_stream = channel.into_stream();
                    tokio::select! {
                        () = conn_shutdown.cancelled() => (),
                        res = tokio::io::copy_bidirectional(&mut tcp_stream, &mut channel_stream) => {
                            let _ = res;
                        },
                    }
                });
            }
        });

        Ok(Self {
            local_addr,
            shutdown,
            handle: Some(handle),
        })
    }

    /// Stops the listener and waits for the accept loop to finish.
    pub async fn close(mut self) {
        self.shutdown.cancel();
        if let Some(handle) = self.handle.take() {
            let _ = handle.await;
        }
    }
}

impl Drop for SshTunnel {
    fn drop(&mut self) {
        self.shutdown.cancel();
    }
}

async fn connect_and_authenticate(
    config: &SshTunnelConfig,
) -> Result<client::Handle<TunnelHandler>, AppError> {
    let russh_config = Arc::new(client::Config {
        inactivity_timeout: Some(Duration::from_secs(3600)),
        keepalive_interval: Some(Duration::from_secs(15)),
        keepalive_max: 3,
        ..client::Config::default()
    });
    let connect_future = client::connect(
        russh_config,
        (config.host.as_str(), config.port),
        TunnelHandler,
    );
    let mut client = tokio::time::timeout(Duration::from_secs(20), connect_future)
        .await
        .map_err(|_| AppError::ConnectionFailed("SSH tunnel connection timed out".to_owned()))?
        .map_err(|e| {
            AppError::ConnectionFailed(format!(
                "SSH tunnel to {}:{} failed: {e}",
                config.host, config.port
            ))
        })?;

    let authenticated = tokio::time::timeout(Duration::from_secs(20), async {
        match &config.auth {
            SshAuth::Password(password) => client
                .authenticate_password(&config.username, password)
                .await
                .map(|result| result.success())
                .map_err(|e| AppError::ConnectionFailed(format!("SSH authentication failed: {e}"))),
            SshAuth::PrivateKey { path, passphrase } => {
                let key =
                    russh::keys::load_secret_key(path, passphrase.as_deref()).map_err(|e| {
                        AppError::ConnectionFailed(format!(
                            "failed to load SSH private key {}: {e}",
                            path.display()
                        ))
                    })?;
                client
                    .authenticate_publickey(
                        &config.username,
                        russh::keys::PrivateKeyWithHashAlg::new(Arc::new(key), None),
                    )
                    .await
                    .map(|result| result.success())
                    .map_err(|e| {
                        AppError::ConnectionFailed(format!("SSH authentication failed: {e}"))
                    })
            }
        }
    })
    .await
    .map_err(|_| AppError::ConnectionFailed("SSH authentication timed out".to_owned()))??;

    if !authenticated {
        return Err(AppError::ConnectionFailed(format!(
            "SSH authentication failed for user {} at {}:{}",
            config.username, config.host, config.port
        )));
    }
    Ok(client)
}

/// Starts a tunnel for `profile` when SSH is enabled, returning the tunnel
/// plus the loopback endpoint (host/port) the driver should dial instead.
///
/// # Errors
/// Propagates tunnel configuration and connection failures.
pub async fn tunnel_endpoint(
    profile: &ConnectionProfile,
    target_host: &str,
    target_port: u16,
) -> Result<Option<(SshTunnel, String, u16)>, AppError> {
    let Some(config) = SshTunnelConfig::from_profile(profile, target_host, target_port)? else {
        return Ok(None);
    };
    let tunnel = SshTunnel::start(config).await?;
    let addr = tunnel.local_addr();
    Ok(Some((tunnel, "127.0.0.1".to_owned(), addr.port())))
}

#[cfg(test)]
mod tests {
    use shunyadb_core::connections::{EnvironmentTag, SslMode};

    use super::*;

    fn profile() -> ConnectionProfile {
        ConnectionProfile {
            id: "conn-1".to_owned(),
            name: "Test".to_owned(),
            engine: shunyadb_core::DatabaseEngine::Postgres,
            host: "10.0.0.5".to_owned(),
            port: 5432,
            database: "app".to_owned(),
            username: "dbuser".to_owned(),
            environment: EnvironmentTag::Dev,
            ssl_mode: SslMode::Prefer,
            ssh_enabled: false,
            ssh_host: String::new(),
            ssh_port: 0,
            ssh_username: String::new(),
            ssh_auth_type: SshAuthType::Password,
            ssh_key_path: String::new(),
            has_ssh_secret: false,
            ssh_secret: None,
            read_only_default: false,
            has_secret: false,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn disabled_tunnel_needs_no_config() {
        let config = SshTunnelConfig::from_profile(&profile(), "10.0.0.5", 5432)
            .unwrap_or_else(|e| panic!("{e}"));
        assert!(config.is_none());
    }

    #[test]
    fn password_auth_requires_saved_secret() {
        let mut p = profile();
        p.ssh_enabled = true;
        p.ssh_host = "jump.example.com".to_owned();
        p.ssh_username = "deploy".to_owned();
        let err = SshTunnelConfig::from_profile(&p, "10.0.0.5", 5432)
            .err()
            .unwrap_or_else(|| panic!("expected error"));
        assert!(err.to_string().contains("SSH password"));

        p.ssh_secret = Some("s3cret".to_owned());
        let config = SshTunnelConfig::from_profile(&p, "10.0.0.5", 5432)
            .unwrap_or_else(|e| panic!("{e}"))
            .unwrap_or_else(|| panic!("expected config"));
        assert_eq!(config.port, 22);
        assert!(matches!(config.auth, SshAuth::Password(ref s) if s == "s3cret"));
        assert_eq!(config.target_host, "10.0.0.5");
        assert_eq!(config.target_port, 5432);
    }

    #[test]
    fn key_auth_uses_path_and_optional_passphrase() {
        let mut p = profile();
        p.ssh_enabled = true;
        p.ssh_host = "jump.example.com".to_owned();
        p.ssh_port = 2222;
        p.ssh_username = "deploy".to_owned();
        p.ssh_auth_type = SshAuthType::PrivateKey;
        p.ssh_key_path = "/home/deploy/.ssh/id_ed25519".to_owned();
        p.ssh_secret = Some("passphrase".to_owned());
        let config = SshTunnelConfig::from_profile(&p, "10.0.0.5", 5432)
            .unwrap_or_else(|e| panic!("{e}"))
            .unwrap_or_else(|| panic!("expected config"));
        assert_eq!(config.port, 2222);
        match config.auth {
            SshAuth::PrivateKey { path, passphrase } => {
                assert_eq!(path, PathBuf::from("/home/deploy/.ssh/id_ed25519"));
                assert_eq!(passphrase.as_deref(), Some("passphrase"));
            }
            SshAuth::Password(_) => panic!("expected private key auth"),
        }
    }
}
