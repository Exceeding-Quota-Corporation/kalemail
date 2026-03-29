use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_core::{Address, OutgoingMessage};
use kalemail_provider::MailProvider;

#[tauri::command]
pub async fn search_contacts(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<Address>, AppError> {
    let contacts = state.store.search_contacts(&query, limit.unwrap_or(10))?;
    Ok(contacts)
}

#[tauri::command]
pub async fn send_message(
    state: State<'_, AppState>,
    account_id: String,
    to: Vec<Address>,
    cc: Vec<Address>,
    bcc: Vec<Address>,
    subject: String,
    body: String,
    html_body: Option<String>,
    in_reply_to: Option<String>,
    references: Vec<String>,
) -> Result<(), AppError> {
    let providers = state.providers.lock().await;
    let provider = providers
        .get(&account_id)
        .ok_or_else(|| AppError::Internal("No provider for account".to_string()))?;

    let msg = OutgoingMessage {
        to,
        cc,
        bcc,
        subject,
        text_body: body,
        html_body,
        in_reply_to,
        references,
    };

    provider
        .send_message(&msg)
        .await
        .map_err(|e| AppError::Internal(format!("Send failed: {}", e)))?;

    Ok(())
}
