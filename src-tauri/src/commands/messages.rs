use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_core::{Envelope, Message};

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
    let message = state.store.get_message(envelope_id)?;
    Ok(message)
}

#[tauri::command]
pub async fn mark_read(
    state: State<'_, AppState>,
    envelope_id: i64,
    is_read: bool,
) -> Result<(), AppError> {
    state.store.mark_read(envelope_id, is_read)?;
    Ok(())
}
