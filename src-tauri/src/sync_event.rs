use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type")]
pub enum SyncEvent {
    #[serde(rename = "start")]
    Start { folder: String },
    #[serde(rename = "progress")]
    Progress { folder: String, fetched: u32, total: u32 },
    #[serde(rename = "done")]
    Done { folder: String, count: u32 },
    #[serde(rename = "error")]
    Error { folder: String, message: String },
}

pub fn emit(app_handle: &AppHandle, event: SyncEvent) {
    let _ = app_handle.emit("sync-event", &event);
}
