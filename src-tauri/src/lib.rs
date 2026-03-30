mod commands;
mod error;
mod keychain;
mod state;
mod sync_event;

use state::AppState;
use tauri::Manager;
use tracing::error;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "kalemail=debug,tauri=info".into()),
        )
        .init();

    let app_state = AppState::new().expect("failed to initialize app state");

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            commands::folders::list_folders,
            commands::messages::list_messages,
            commands::messages::get_message,
            commands::messages::get_thread,
            commands::messages::mark_read,
            commands::messages::archive_message,
            commands::messages::get_attachment_data,
            commands::compose::send_message,
            commands::compose::search_contacts,
            commands::search::search_messages,
            commands::search::search_messages_remote,
            commands::sync::sync_folder,
            commands::sync::get_setting,
            commands::sync::set_setting,
            commands::accounts::list_accounts,
            commands::accounts::add_account,
            commands::accounts::test_connection,
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            tauri::async_runtime::spawn(async move {
                let state = handle.state::<AppState>();
                if let Err(e) = state.start_sync(handle.clone()).await {
                    error!("Failed to start sync: {}", e);
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
