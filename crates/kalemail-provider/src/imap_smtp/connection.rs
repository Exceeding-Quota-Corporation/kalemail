use async_imap::Session;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_native_tls::TlsStream;
use tracing::{debug, info, warn};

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
///
/// Tries implicit TLS first. If that fails, connects plaintext,
/// sends STARTTLS, upgrades to TLS, then authenticates.
pub async fn connect(config: &ImapConfig) -> Result<ImapSession, ProviderError> {
    debug!("Connecting to IMAP {}:{}", config.host, config.port);

    let tls_connector = build_tls_connector(config.accept_invalid_certs)?;

    // Try implicit TLS first
    match connect_implicit_tls(config, &tls_connector).await {
        Ok(session) => return Ok(session),
        Err(e) => {
            debug!("Implicit TLS failed ({}), trying STARTTLS", e);
        }
    }

    // Fall back to STARTTLS
    connect_starttls(config, &tls_connector).await
}

fn build_tls_connector(
    accept_invalid_certs: bool,
) -> Result<tokio_native_tls::TlsConnector, ProviderError> {
    let mut builder = native_tls::TlsConnector::builder();
    if accept_invalid_certs {
        builder.danger_accept_invalid_certs(true);
    }
    let connector = builder
        .build()
        .map_err(|e| ProviderError::Connection(format!("TLS connector build failed: {}", e)))?;
    Ok(tokio_native_tls::TlsConnector::from(connector))
}

async fn connect_implicit_tls(
    config: &ImapConfig,
    tls_connector: &tokio_native_tls::TlsConnector,
) -> Result<ImapSession, ProviderError> {
    let tcp = TcpStream::connect((&*config.host, config.port))
        .await
        .map_err(|e| ProviderError::Connection(format!("TCP connect failed: {}", e)))?;

    let tls = tls_connector
        .connect(&config.host, tcp)
        .await
        .map_err(|e| ProviderError::Connection(format!("TLS handshake failed: {}", e)))?;

    let client = async_imap::Client::new(tls);

    let session = client
        .login(&config.username, &config.password)
        .await
        .map_err(|(e, _)| ProviderError::Auth(format!("IMAP login failed: {}", e)))?;

    info!("IMAP connected (implicit TLS) for {}", config.username);
    Ok(session)
}

async fn connect_starttls(
    config: &ImapConfig,
    tls_connector: &tokio_native_tls::TlsConnector,
) -> Result<ImapSession, ProviderError> {
    let mut tcp = TcpStream::connect((&*config.host, config.port))
        .await
        .map_err(|e| ProviderError::Connection(format!("TCP connect failed: {}", e)))?;

    // Read the server greeting
    let mut greeting = vec![0u8; 4096];
    let n = tcp
        .read(&mut greeting)
        .await
        .map_err(|e| ProviderError::Connection(format!("Failed to read greeting: {}", e)))?;
    let greeting_str = String::from_utf8_lossy(&greeting[..n]);
    debug!("IMAP greeting: {}", greeting_str.trim());

    // Send STARTTLS command
    tcp.write_all(b"a001 STARTTLS\r\n")
        .await
        .map_err(|e| ProviderError::Connection(format!("Failed to send STARTTLS: {}", e)))?;

    // Read the OK response
    let mut response = vec![0u8; 4096];
    let n = tcp
        .read(&mut response)
        .await
        .map_err(|e| ProviderError::Connection(format!("Failed to read STARTTLS response: {}", e)))?;
    let response_str = String::from_utf8_lossy(&response[..n]);
    debug!("STARTTLS response: {}", response_str.trim());

    if !response_str.contains("a001 OK") {
        return Err(ProviderError::Connection(format!(
            "STARTTLS rejected: {}",
            response_str.trim()
        )));
    }

    // Upgrade to TLS
    let tls = tls_connector
        .connect(&config.host, tcp)
        .await
        .map_err(|e| ProviderError::Connection(format!("STARTTLS TLS upgrade failed: {}", e)))?;

    let client = async_imap::Client::new(tls);

    let session = client
        .login(&config.username, &config.password)
        .await
        .map_err(|(e, _)| ProviderError::Auth(format!("IMAP login failed: {}", e)))?;

    info!("IMAP connected (STARTTLS) for {}", config.username);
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
