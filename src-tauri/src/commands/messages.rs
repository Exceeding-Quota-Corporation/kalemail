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
                        // Cache the body and raw MIME
                        state.store.insert_body(
                            envelope_id,
                            fetched.message.text_body.as_deref(),
                            fetched.message.html_body.as_deref(),
                            Some(&fetched.raw_mime),
                        )?;

                        return Ok(Some(Message {
                            envelope: envelope.clone(),
                            text_body: fetched.message.text_body,
                            html_body: fetched.message.html_body,
                            attachments: fetched.message.attachments,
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
pub async fn get_thread(
    state: State<'_, AppState>,
    envelope_id: i64,
) -> Result<Vec<Message>, AppError> {
    let mut thread = state.store.get_thread(envelope_id)?;

    // For the selected message, try to fetch body from IMAP if not cached
    if let Some(msg) = thread.iter_mut().find(|m| m.envelope.id == envelope_id) {
        if msg.text_body.is_none() && msg.html_body.is_none() {
            let envelope = &msg.envelope;
            let providers = state.providers.lock().await;
            if let Some(provider) = providers.get(&envelope.account_id) {
                let folders = state.store.list_folders()?;
                if let Some(folder) = folders.iter().find(|f| f.id == envelope.folder_id) {
                    match provider.get_message(&folder.path, envelope.uid).await {
                        Ok(fetched) => {
                            state.store.insert_body(
                                envelope_id,
                                fetched.message.text_body.as_deref(),
                                fetched.message.html_body.as_deref(),
                                Some(&fetched.raw_mime),
                            )?;
                            msg.text_body = fetched.message.text_body;
                            msg.html_body = fetched.message.html_body;
                            msg.attachments = fetched.message.attachments;
                        }
                        Err(e) => {
                            tracing::warn!("Failed to fetch body for thread message: {}", e);
                        }
                    }
                }
            }
        }
    }

    Ok(thread)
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
                let flags = vec![kalemail_core::Flag::Read];
                let provider = provider.clone();
                let folder_path = folder.path.clone();
                let uid = msg.envelope.uid;
                tokio::spawn(async move {
                    if let Err(e) = provider.set_flags(&folder_path, uid, &flags, is_read).await {
                        tracing::warn!("Failed to sync read flag to server: {}", e);
                    }
                });
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn archive_message(
    state: State<'_, AppState>,
    envelope_id: i64,
) -> Result<(), AppError> {
    let msg = state.store.get_message(envelope_id)?;
    let Some(msg) = msg else {
        return Err(AppError::Internal("Message not found".to_string()));
    };

    let envelope = &msg.envelope;
    let folders = state.store.list_folders()?;

    tracing::debug!(
        "Archive: looking for archive folder among: {:?}",
        folders.iter().map(|f| format!("{}({:?}, path={})", f.name, f.special_use, f.path)).collect::<Vec<_>>()
    );

    let source_folder = folders
        .iter()
        .find(|f| f.id == envelope.folder_id)
        .ok_or_else(|| AppError::Internal("Source folder not found".to_string()))?;

    // Find the Archive folder — prefer one named "Archive" over "All Mail"
    // since "All Mail" is often a virtual/read-only folder (e.g. ProtonMail Bridge)
    let archive_folder = folders
        .iter()
        .find(|f| {
            let lower = f.path.to_lowercase();
            lower == "archive"
        })
        .or_else(|| {
            folders.iter().find(|f| {
                f.special_use.as_ref().map(|s| s == &kalemail_core::SpecialUse::Archive).unwrap_or(false)
                    && f.path.to_lowercase() != "all mail"
            })
        })
        .or_else(|| {
            // Last resort: any folder tagged as Archive
            folders.iter().find(|f| {
                f.special_use.as_ref().map(|s| s == &kalemail_core::SpecialUse::Archive).unwrap_or(false)
            })
        })
        .ok_or_else(|| AppError::Internal("No archive folder found".to_string()))?;

    tracing::info!("Archive: moving from {} to {} (path={})", source_folder.path, archive_folder.name, archive_folder.path);

    let archive_path = archive_folder.path.clone();
    let source_path = source_folder.path.clone();
    let folder_id = source_folder.id;
    let uid = envelope.uid;
    let account_id = envelope.account_id.clone();

    // Remove from local store immediately (optimistic)
    let was_unread = !msg.envelope.is_read;
    state.store.delete_envelope(envelope_id)?;
    state.store.decrement_folder_counts(folder_id, was_unread)?;

    // Move on server in background
    let providers = state.providers.lock().await;
    if let Some(provider) = providers.get(&account_id) {
        let provider = provider.clone();
        tokio::spawn(async move {
            if let Err(e) = provider.move_message(uid, &source_path, &archive_path).await {
                tracing::error!("Failed to archive on server: {}", e);
            } else {
                tracing::info!("Archived UID {} from {} to {}", uid, source_path, archive_path);
            }
        });
    }

    Ok(())
}

#[tauri::command]
pub async fn get_attachment_data(
    state: State<'_, AppState>,
    envelope_id: i64,
    content_id: String,
) -> Result<Option<String>, AppError> {
    // Try to get cached raw MIME
    let raw_mime = state.store.get_raw_mime(envelope_id)?;

    if let Some(raw) = raw_mime {
        Ok(kalemail_provider::mime::extract_cid_data(&raw, &content_id))
    } else {
        // Raw MIME not cached — fetch from provider and cache it
        let msg = state.store.get_message(envelope_id)?;
        if let Some(msg) = msg {
            let envelope = &msg.envelope;
            let providers = state.providers.lock().await;
            if let Some(provider) = providers.get(&envelope.account_id) {
                let folders = state.store.list_folders()?;
                if let Some(folder) = folders.iter().find(|f| f.id == envelope.folder_id) {
                    match provider.get_message(&folder.path, envelope.uid).await {
                        Ok(fetched) => {
                            state.store.insert_body(
                                envelope_id,
                                fetched.message.text_body.as_deref(),
                                fetched.message.html_body.as_deref(),
                                Some(&fetched.raw_mime),
                            )?;
                            return Ok(kalemail_provider::mime::extract_cid_data(
                                &fetched.raw_mime,
                                &content_id,
                            ));
                        }
                        Err(e) => {
                            tracing::warn!("Failed to fetch raw MIME: {}", e);
                        }
                    }
                }
            }
        }
        Ok(None)
    }
}
