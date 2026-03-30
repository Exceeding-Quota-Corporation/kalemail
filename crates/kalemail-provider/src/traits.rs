use async_trait::async_trait;
use tokio::sync::mpsc;

use kalemail_core::{Envelope, FetchedMessage, Flag, Folder, OutgoingMessage};

use crate::ProviderError;

#[derive(Debug, Clone)]
pub enum IdleEvent {
    NewMail { folder: String },
    Expunge { folder: String, uid: u32 },
    FlagChange { folder: String, uid: u32 },
}

#[async_trait]
pub trait MailProvider: Send + Sync {
    async fn list_folders(&self) -> Result<Vec<Folder>, ProviderError>;

    async fn list_envelopes(
        &self,
        folder: &str,
        page: u32,
        page_size: u32,
    ) -> Result<Vec<Envelope>, ProviderError>;

    async fn get_message(&self, folder: &str, uid: u32) -> Result<FetchedMessage, ProviderError>;

    async fn send_message(&self, message: &OutgoingMessage) -> Result<(), ProviderError>;

    async fn move_message(
        &self,
        uid: u32,
        from: &str,
        to: &str,
    ) -> Result<(), ProviderError>;

    async fn delete_message(&self, folder: &str, uid: u32) -> Result<(), ProviderError>;

    async fn set_flags(
        &self,
        folder: &str,
        uid: u32,
        flags: &[Flag],
        add: bool,
    ) -> Result<(), ProviderError>;

    async fn search_messages(
        &self,
        folder: &str,
        folder_id: i64,
        query: &str,
    ) -> Result<Vec<Envelope>, ProviderError>;

    async fn idle(
        &self,
        folder: &str,
        tx: mpsc::Sender<IdleEvent>,
    ) -> Result<(), ProviderError>;
}
