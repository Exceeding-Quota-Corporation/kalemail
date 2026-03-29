use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_core::Envelope;

#[tauri::command]
pub async fn search_messages(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<Envelope>, AppError> {
    let results = state.store.search_envelopes(&query)?;
    Ok(results)
}
