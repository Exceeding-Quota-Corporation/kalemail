use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_core::{Envelope, SpecialUse};
use kalemail_provider::MailProvider;

#[tauri::command]
pub async fn search_messages(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<Envelope>, AppError> {
    let results = state.store.search_envelopes(&query)?;
    Ok(results)
}

#[tauri::command]
pub async fn search_messages_remote(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<Envelope>, AppError> {
    // Search key folders on each account
    let search_uses = [SpecialUse::Inbox, SpecialUse::Archive, SpecialUse::Sent];
    let folders = state.store.list_folders()?;
    let mut all_results = Vec::new();

    let providers = state.providers.lock().await;
    for (account_id, provider) in providers.iter() {
        for special_use in &search_uses {
            let search_folder = folders.iter().find(|f| {
                f.account_id == *account_id && f.special_use.as_ref() == Some(special_use)
            });
            if let Some(folder) = search_folder {
                match provider.search_messages(&folder.path, folder.id, &query).await {
                    Ok(envelopes) => {
                        for env in &envelopes {
                            let _ = state.store.upsert_envelope(
                                &env.account_id,
                                env.folder_id,
                                env.uid,
                                env.message_id.as_deref(),
                                env.in_reply_to.as_deref(),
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
                            );
                        }
                        all_results.extend(envelopes);
                    }
                    Err(e) => {
                        tracing::warn!("Remote search failed for {} in {:?}: {}", account_id, special_use, e);
                    }
                }
            }
        }
    }

    all_results.sort_by(|a, b| b.date.cmp(&a.date));
    all_results.truncate(50);
    Ok(all_results)
}
