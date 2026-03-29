use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use crate::sync_event::{self, SyncEvent};
use kalemail_provider::imap_smtp::connection::connect;
use kalemail_provider::imap_smtp::imap;

#[tauri::command]
pub async fn sync_folder(
    state: State<'_, AppState>,
    app_handle: tauri::AppHandle,
    folder_id: i64,
) -> Result<(), AppError> {
    let folders = state.store.list_folders()?;
    let folder = folders
        .iter()
        .find(|f| f.id == folder_id)
        .ok_or_else(|| AppError::Internal("Folder not found".to_string()))?;

    let folder_path = folder.path.clone();
    let folder_name = folder.name.clone();
    let account_id = folder.account_id.clone();

    let max_messages = state.store.get_max_sync_messages();

    let providers = state.providers.lock().await;
    let provider = providers
        .get(&account_id)
        .ok_or_else(|| AppError::Internal("No provider for account".to_string()))?;

    let imap_config = provider.imap_config().clone();
    drop(providers);

    sync_event::emit(&app_handle, SyncEvent::Start { folder: folder_name.clone() });

    tracing::debug!("Manual sync for {}/{} (limit: {})", account_id, folder_path, max_messages);

    let mut session = connect(&imap_config)
        .await
        .map_err(|e| {
            sync_event::emit(&app_handle, SyncEvent::Error {
                folder: folder_name.clone(),
                message: e.to_string(),
            });
            AppError::Internal(format!("Connect failed: {}", e))
        })?;

    let handle = app_handle.clone();
    let name = folder_name.clone();
    let (envelopes, _uid_validity) =
        imap::fetch_envelopes(
            &mut session,
            &folder_path,
            &account_id,
            folder_id,
            max_messages,
            |fetched, total| {
                sync_event::emit(&handle, SyncEvent::Progress {
                    folder: name.clone(),
                    fetched,
                    total,
                });
            },
        )
            .await
            .map_err(|e| {
                sync_event::emit(&app_handle, SyncEvent::Error {
                    folder: folder_name.clone(),
                    message: e.to_string(),
                });
                AppError::Internal(format!("Fetch failed: {}", e))
            })?;

    let _ = session.logout().await;

    // Clear existing envelopes for this folder and re-insert
    let existing = state.store.list_envelopes(folder_id, 0, 100000)?;
    for env in &existing {
        state.store.delete_envelope(env.id)?;
    }

    for env in &envelopes {
        state.store.upsert_envelope(
            &account_id,
            folder_id,
            env.uid,
            env.message_id.as_deref(),
            env.subject.as_deref(),
            env.from.as_ref(),
            &env.to,
            &env.cc,
            &env.date.to_rfc3339(),
            env.is_read,
            env.is_flagged,
            env.is_answered,
            env.has_attachments,
            env.preview.as_deref(),
            env.size_bytes,
        )?;
    }

    state.store.update_folder_counts(folder_id)?;

    sync_event::emit(&app_handle, SyncEvent::Done {
        folder: folder_name,
        count: envelopes.len() as u32,
    });

    tracing::info!("Manual sync: {} envelopes for {}", envelopes.len(), folder_path);
    Ok(())
}

#[tauri::command]
pub async fn get_setting(
    state: State<'_, AppState>,
    key: String,
) -> Result<Option<String>, AppError> {
    Ok(state.store.get_setting(&key)?)
}

#[tauri::command]
pub async fn set_setting(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> Result<(), AppError> {
    state.store.set_setting(&key, &value)?;
    Ok(())
}
