use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_provider::imap_smtp::connection::connect;
use kalemail_provider::imap_smtp::imap;
use tauri::Emitter;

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

    let providers = state.providers.lock().await;
    let provider = providers
        .get(&account_id)
        .ok_or_else(|| AppError::Internal("No provider for account".to_string()))?;

    let imap_config = provider.imap_config().clone();
    drop(providers);

    let _ = app_handle.emit("sync-status", format!("Connecting..."));

    tracing::debug!("Manual sync for {}/{}", account_id, folder_path);

    let mut session = connect(&imap_config)
        .await
        .map_err(|e| AppError::Internal(format!("Connect failed: {}", e)))?;

    let _ = app_handle.emit("sync-status", format!("Fetching {}...", folder_name));

    let (envelopes, _uid_validity) =
        imap::fetch_envelopes(&mut session, &folder_path, &account_id, folder_id, 0)
            .await
            .map_err(|e| AppError::Internal(format!("Fetch failed: {}", e)))?;

    let _ = session.logout().await;

    let _ = app_handle.emit("sync-status", format!("Saving {} messages...", envelopes.len()));

    // Clear existing envelopes for this folder and re-insert
    let existing = state.store.list_envelopes(folder_id, 0, 10000)?;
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

    let _ = app_handle.emit("sync-status", "idle");

    tracing::info!("Manual sync: {} envelopes for {}", envelopes.len(), folder_path);
    Ok(())
}
