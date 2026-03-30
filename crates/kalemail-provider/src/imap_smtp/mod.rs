pub mod connection;
pub mod imap;
pub mod smtp;
pub mod sync;

use async_trait::async_trait;
use futures::TryStreamExt;
use tokio::sync::mpsc;
use tracing::debug;

use connection::{connect, ImapConfig};
use smtp::{SmtpConfig, SmtpSender};

use kalemail_core::{Envelope, FetchedMessage, Flag, Folder, OutgoingMessage};

use crate::traits::{IdleEvent, MailProvider};
use crate::ProviderError;

pub struct ImapSmtpProvider {
    imap_config: ImapConfig,
    smtp_sender: SmtpSender,
    account_id: String,
}

impl ImapSmtpProvider {
    pub fn new(
        imap_config: ImapConfig,
        smtp_config: SmtpConfig,
        account_id: String,
    ) -> Result<Self, ProviderError> {
        let smtp_sender = SmtpSender::new(&smtp_config)?;
        Ok(Self {
            imap_config,
            smtp_sender,
            account_id,
        })
    }

    pub fn imap_config(&self) -> &ImapConfig {
        &self.imap_config
    }
}

#[async_trait]
impl MailProvider for ImapSmtpProvider {
    async fn list_folders(&self) -> Result<Vec<Folder>, ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        let folders = imap::list_folders(&mut session, &self.account_id).await?;
        let _ = session.logout().await;
        Ok(folders)
    }

    async fn list_envelopes(
        &self,
        folder: &str,
        page: u32,
        page_size: u32,
    ) -> Result<Vec<Envelope>, ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        let (mut envelopes, _uid_validity) =
            imap::fetch_envelopes(&mut session, folder, &self.account_id, 0, 50, |_, _| {}).await?;
        let _ = session.logout().await;

        // Sort by date descending and apply pagination
        envelopes.sort_by(|a, b| b.date.cmp(&a.date));
        let start = (page * page_size) as usize;
        let end = start + page_size as usize;
        let page_envelopes = envelopes
            .into_iter()
            .skip(start)
            .take(end - start)
            .collect();

        Ok(page_envelopes)
    }

    async fn get_message(&self, folder: &str, uid: u32) -> Result<FetchedMessage, ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        let fetched = imap::fetch_body(&mut session, folder, uid).await?;
        let _ = session.logout().await;
        Ok(fetched)
    }

    async fn send_message(&self, message: &OutgoingMessage) -> Result<(), ProviderError> {
        self.smtp_sender.send(message).await
    }

    async fn move_message(
        &self,
        uid: u32,
        from: &str,
        to: &str,
    ) -> Result<(), ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        session
            .select(from)
            .await
            .map_err(|e| ProviderError::Imap(format!("SELECT failed: {}", e)))?;

        session
            .uid_mv(uid.to_string(), to)
            .await
            .map_err(|e| ProviderError::Imap(format!("MOVE failed: {}", e)))?;

        let _ = session.logout().await;
        debug!("Moved UID {} from {} to {}", uid, from, to);
        Ok(())
    }

    async fn delete_message(&self, folder: &str, uid: u32) -> Result<(), ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        session
            .select(folder)
            .await
            .map_err(|e| ProviderError::Imap(format!("SELECT failed: {}", e)))?;

        let _: Vec<_> = session
            .uid_store(uid.to_string(), "+FLAGS (\\Deleted)")
            .await
            .map_err(|e| ProviderError::Imap(format!("STORE +Deleted failed: {}", e)))?
            .try_collect()
            .await
            .map_err(|e| ProviderError::Imap(format!("STORE stream failed: {}", e)))?;

        let _: Vec<_> = session
            .expunge()
            .await
            .map_err(|e| ProviderError::Imap(format!("EXPUNGE failed: {}", e)))?
            .try_collect()
            .await
            .map_err(|e| ProviderError::Imap(format!("EXPUNGE stream failed: {}", e)))?;

        let _ = session.logout().await;
        debug!("Deleted UID {} from {}", uid, folder);
        Ok(())
    }

    async fn set_flags(
        &self,
        folder: &str,
        uid: u32,
        flags: &[Flag],
        add: bool,
    ) -> Result<(), ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        session
            .select(folder)
            .await
            .map_err(|e| ProviderError::Imap(format!("SELECT failed: {}", e)))?;

        let flag_str: Vec<&str> = flags
            .iter()
            .map(|f| match f {
                Flag::Read => "\\Seen",
                Flag::Flagged => "\\Flagged",
                Flag::Answered => "\\Answered",
            })
            .collect();

        let prefix = if add { "+FLAGS" } else { "-FLAGS" };
        let flags_param = format!("{} ({})", prefix, flag_str.join(" "));
        let _: Vec<_> = session
            .uid_store(uid.to_string(), &flags_param)
            .await
            .map_err(|e| ProviderError::Imap(format!("STORE flags failed: {}", e)))?
            .try_collect()
            .await
            .map_err(|e| ProviderError::Imap(format!("STORE flags stream failed: {}", e)))?;

        let _ = session.logout().await;
        Ok(())
    }

    async fn search_messages(
        &self,
        folder: &str,
        folder_id: i64,
        query: &str,
    ) -> Result<Vec<Envelope>, ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        let results = imap::search_messages(&mut session, folder, &self.account_id, folder_id, query).await?;
        let _ = session.logout().await;
        Ok(results)
    }

    async fn idle(
        &self,
        folder: &str,
        tx: mpsc::Sender<IdleEvent>,
    ) -> Result<(), ProviderError> {
        let mut session = connect(&self.imap_config).await?;
        session
            .select(folder)
            .await
            .map_err(|e| ProviderError::Imap(format!("SELECT failed: {}", e)))?;

        let mut idle_handle = session.idle();
        idle_handle
            .init()
            .await
            .map_err(|e| ProviderError::Imap(format!("IDLE init failed: {}", e)))?;

        let (idle_future, _stop_source) = idle_handle.wait();
        let timeout = std::time::Duration::from_secs(29 * 60);
        match tokio::time::timeout(timeout, idle_future).await {
            Ok(Ok(_)) => {
                let _ = tx
                    .send(IdleEvent::NewMail {
                        folder: folder.to_string(),
                    })
                    .await;
            }
            Ok(Err(e)) => {
                return Err(ProviderError::Imap(format!("IDLE error: {}", e)));
            }
            Err(_) => {
                debug!("IDLE timeout on {}", folder);
            }
        }

        Ok(())
    }
}
