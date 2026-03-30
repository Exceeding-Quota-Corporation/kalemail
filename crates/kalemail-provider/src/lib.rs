pub mod decode;
pub mod mime;
pub mod traits;
pub mod imap_smtp;

pub use traits::MailProvider;
pub use imap_smtp::ImapSmtpProvider;
pub use imap_smtp::connection::ImapConfig;
pub use imap_smtp::smtp::SmtpConfig;

#[derive(Debug, thiserror::Error)]
pub enum ProviderError {
    #[error("Connection failed: {0}")]
    Connection(String),

    #[error("Authentication failed: {0}")]
    Auth(String),

    #[error("IMAP error: {0}")]
    Imap(String),

    #[error("SMTP error: {0}")]
    Smtp(String),

    #[error("{0}")]
    Other(String),
}
