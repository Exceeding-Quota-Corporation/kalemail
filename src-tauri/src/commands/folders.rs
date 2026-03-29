use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_core::Folder;

#[tauri::command]
pub async fn list_folders(
    state: State<'_, AppState>,
) -> Result<Vec<Folder>, AppError> {
    let folders = state.store.list_folders()?;
    Ok(folders)
}
