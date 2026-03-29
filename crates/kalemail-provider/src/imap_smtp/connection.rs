use async_imap::Session;
use tokio::net::TcpStream;
use tokio_native_tls::TlsStream;
use tracing::{debug, warn};

use crate::ProviderError;

pub type ImapSession = Session<TlsStream<TcpStream>>;

#[derive(Debug, Clone)]
pub struct ImapConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub accept_invalid_certs: bool,
}

/// Creates a new authenticated IMAP session.
pub async fn connect(config: &ImapConfig) -> Result<ImapSession, ProviderError> {
    debug!("Connecting to IMAP {}:{}", config.host, config.port);

    let tcp = TcpStream::connect((&*config.host, config.port))
        .await
        .map_err(|e| ProviderError::Connection(format!("TCP connect failed: {}", e)))?;

    let mut tls_builder = native_tls::TlsConnector::builder();
    if config.accept_invalid_certs {
        tls_builder.danger_accept_invalid_certs(true);
    }
    let tls_connector = tls_builder
        .build()
        .map_err(|e| ProviderError::Connection(format!("TLS connector build failed: {}", e)))?;
    let tls_connector = tokio_native_tls::TlsConnector::from(tls_connector);

    let tls = tls_connector
        .connect(&config.host, tcp)
        .await
        .map_err(|e| ProviderError::Connection(format!("TLS handshake failed: {}", e)))?;

    let client = async_imap::Client::new(tls);

    let session = client
        .login(&config.username, &config.password)
        .await
        .map_err(|(e, _)| ProviderError::Auth(format!("IMAP login failed: {}", e)))?;

    debug!("IMAP session established for {}", config.username);
    Ok(session)
}

/// Checks if a session is still alive by sending NOOP.
pub async fn check_session(session: &mut ImapSession) -> bool {
    match session.noop().await {
        Ok(_) => true,
        Err(e) => {
            warn!("IMAP session health check failed: {}", e);
            false
        }
    }
}
