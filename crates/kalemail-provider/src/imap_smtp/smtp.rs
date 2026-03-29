use kalemail_core::OutgoingMessage;
use lettre::message::header::ContentType;
use lettre::message::{Mailbox, MultiPart, SinglePart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use tracing::debug;

use crate::ProviderError;

#[derive(Debug, Clone)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub accept_invalid_certs: bool,
    pub from_email: String,
    pub from_name: Option<String>,
}

pub struct SmtpSender {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
}

impl SmtpSender {
    pub fn new(config: &SmtpConfig) -> Result<Self, ProviderError> {
        let creds = Credentials::new(config.username.clone(), config.password.clone());

        let mut builder =
            AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&config.host)
                .map_err(|e| ProviderError::Smtp(format!("SMTP relay setup failed: {}", e)))?
                .port(config.port)
                .credentials(creds);

        if config.accept_invalid_certs {
            let tls_params = lettre::transport::smtp::client::TlsParameters::builder(
                config.host.clone(),
            )
            .dangerous_accept_invalid_certs(true)
            .build()
            .map_err(|e| ProviderError::Smtp(format!("TLS params failed: {}", e)))?;
            builder = builder.tls(lettre::transport::smtp::client::Tls::Required(tls_params));
        }

        let transport = builder.build();

        let from: Mailbox = if let Some(ref name) = config.from_name {
            format!("{} <{}>", name, config.from_email)
                .parse()
                .map_err(|e| ProviderError::Smtp(format!("Invalid from address: {}", e)))?
        } else {
            config
                .from_email
                .parse()
                .map_err(|e| ProviderError::Smtp(format!("Invalid from address: {}", e)))?
        };

        Ok(Self { transport, from })
    }

    pub async fn send(&self, msg: &OutgoingMessage) -> Result<(), ProviderError> {
        let mut builder = Message::builder().from(self.from.clone());

        for addr in &msg.to {
            let mbox: Mailbox = if let Some(ref name) = addr.name {
                format!("{} <{}>", name, addr.addr)
                    .parse()
                    .map_err(|e| ProviderError::Smtp(format!("Invalid to address: {}", e)))?
            } else {
                addr.addr
                    .parse()
                    .map_err(|e| ProviderError::Smtp(format!("Invalid to address: {}", e)))?
            };
            builder = builder.to(mbox);
        }

        for addr in &msg.cc {
            let mbox: Mailbox = addr
                .addr
                .parse()
                .map_err(|e| ProviderError::Smtp(format!("Invalid cc address: {}", e)))?;
            builder = builder.cc(mbox);
        }

        for addr in &msg.bcc {
            let mbox: Mailbox = addr
                .addr
                .parse()
                .map_err(|e| ProviderError::Smtp(format!("Invalid bcc address: {}", e)))?;
            builder = builder.bcc(mbox);
        }

        builder = builder.subject(&msg.subject);

        if let Some(ref reply_to) = msg.in_reply_to {
            builder = builder.in_reply_to(reply_to.to_string());
        }

        for reference in &msg.references {
            builder = builder.references(reference.to_string());
        }

        let email = if let Some(ref html) = msg.html_body {
            builder
                .multipart(
                    MultiPart::alternative()
                        .singlepart(
                            SinglePart::builder()
                                .header(ContentType::TEXT_PLAIN)
                                .body(msg.text_body.clone()),
                        )
                        .singlepart(
                            SinglePart::builder()
                                .header(ContentType::TEXT_HTML)
                                .body(html.clone()),
                        ),
                )
                .map_err(|e| ProviderError::Smtp(format!("Failed to build email: {}", e)))?
        } else {
            builder
                .body(msg.text_body.clone())
                .map_err(|e| ProviderError::Smtp(format!("Failed to build email: {}", e)))?
        };

        self.transport
            .send(email)
            .await
            .map_err(|e| ProviderError::Smtp(format!("SMTP send failed: {}", e)))?;

        debug!("Email sent to {:?}", msg.to);
        Ok(())
    }
}
