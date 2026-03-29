use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_core::{Envelope, Message};
use kalemail_provider::MailProvider;

#[tauri::command]
pub async fn list_messages(
    state: State<'_, AppState>,
    folder_id: i64,
    page: u32,
    page_size: u32,
) -> Result<Vec<Envelope>, AppError> {
    let envelopes = state.store.list_envelopes(folder_id, page, page_size)?;
    Ok(envelopes)
}

#[tauri::command]
pub async fn get_message(
    state: State<'_, AppState>,
    envelope_id: i64,
) -> Result<Option<Message>, AppError> {
    // Try cache first
    let cached = state.store.get_message(envelope_id)?;
    if let Some(ref msg) = cached {
        if msg.text_body.is_some() || msg.html_body.is_some() {
            return Ok(cached);
        }

        // Body not cached — fetch from provider
        let envelope = &msg.envelope;
        let providers = state.providers.lock().await;
        if let Some(provider) = providers.get(&envelope.account_id) {
            // Find folder path
            let folders = state.store.list_folders()?;
            if let Some(folder) = folders.iter().find(|f| f.id == envelope.folder_id) {
                match provider.get_message(&folder.path, envelope.uid).await {
                    Ok(fetched) => {
                        // Cache the body
                        state.store.insert_body(
                            envelope_id,
                            fetched.text_body.as_deref(),
                            fetched.html_body.as_deref(),
                            None,
                        )?;

                        return Ok(Some(Message {
                            envelope: envelope.clone(),
                            text_body: fetched.text_body,
                            html_body: fetched.html_body,
                            attachments: fetched.attachments,
                        }));
                    }
                    Err(e) => {
                        tracing::warn!("Failed to fetch body from provider: {}", e);
                    }
                }
            }
        }
    }

    Ok(cached)
}

#[tauri::command]
pub async fn mark_read(
    state: State<'_, AppState>,
    envelope_id: i64,
    is_read: bool,
) -> Result<(), AppError> {
    state.store.mark_read(envelope_id, is_read)?;

    // Also update on the server in the background
    let store = state.store.clone();
    let providers = state.providers.lock().await;

    if let Ok(Some(msg)) = store.get_message(envelope_id) {
        if let Some(provider) = providers.get(&msg.envelope.account_id) {
            let folders = store.list_folders()?;
            if let Some(folder) = folders.iter().find(|f| f.id == msg.envelope.folder_id) {
                let flags = if is_read {
                    vec![kalemail_core::Flag::Read]
                } else {
                    vec![]
                };
                let provider = provider.clone();
                let folder_path = folder.path.clone();
                let uid = msg.envelope.uid;
                tokio::spawn(async move {
                    if let Err(e) = provider.set_flags(&folder_path, uid, &flags).await {
                        tracing::warn!("Failed to sync read flag to server: {}", e);
                    }
                });
            }
        }
    }

    Ok(())
}
