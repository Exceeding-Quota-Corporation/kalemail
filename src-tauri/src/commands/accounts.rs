use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use kalemail_core::Account;
use kalemail_provider::{ImapConfig, ImapSmtpProvider, SmtpConfig};
use std::sync::Arc;

#[tauri::command]
pub async fn list_accounts(
    state: State<'_, AppState>,
) -> Result<Vec<Account>, AppError> {
    let accounts = state.store.list_accounts()?;
    Ok(accounts)
}

#[tauri::command]
pub async fn add_account(
    state: State<'_, AppState>,
    app_handle: tauri::AppHandle,
    display_name: String,
    email: String,
    imap_host: String,
    imap_port: u16,
    smtp_host: String,
    smtp_port: u16,
    username: String,
    password: String,
) -> Result<String, AppError> {
    let account_id = uuid::Uuid::new_v4().to_string();

    let account = Account {
        id: account_id.clone(),
        display_name: display_name.clone(),
        email: email.clone(),
        provider: "imap_smtp".to_string(),
        imap_host: Some(imap_host.clone()),
        imap_port: Some(imap_port),
        smtp_host: Some(smtp_host.clone()),
        smtp_port: Some(smtp_port),
        username: Some(username.clone()),
    };

    state.store.insert_account(&account)?;

    // Store password in OS keychain, keyed by email (survives DB wipes)
    crate::keychain::store_password(&email, &password)
        .map_err(|e| AppError::Internal(format!("Failed to store password: {}", e)))?;
    let imap_config = ImapConfig {
        host: imap_host,
        port: imap_port,
        username: username.clone(),
        password: password.clone(),
        accept_invalid_certs: true,
    };

    let smtp_config = SmtpConfig {
        host: smtp_host,
        port: smtp_port,
        username,
        password,
        accept_invalid_certs: true,
        from_email: email.clone(),
        from_name: Some(display_name),
    };

    let provider = ImapSmtpProvider::new(imap_config.clone(), smtp_config, account_id.clone())
        .map_err(|e| AppError::Internal(format!("Failed to create provider: {}", e)))?;

    let provider = Arc::new(provider);
    state
        .providers
        .lock()
        .await
        .insert(account_id.clone(), provider);

    // Start sync for the new account
    state.spawn_sync(account_id.clone(), imap_config, app_handle);

    // Trigger an immediate sync
    let _ = state.store.list_folders(); // ensure tables exist

    tracing::info!("Account added: {}", email);
    Ok(account_id)
}

#[tauri::command]
pub async fn test_connection(
    imap_host: String,
    imap_port: u16,
    username: String,
    password: String,
) -> Result<bool, AppError> {
    let config = ImapConfig {
        host: imap_host,
        port: imap_port,
        username,
        password,
        accept_invalid_certs: true,
    };

    match kalemail_provider::imap_smtp::connection::connect(&config).await {
        Ok(mut session) => {
            let _ = session.logout().await;
            Ok(true)
        }
        Err(e) => {
            tracing::warn!("Connection test failed: {}", e);
            Ok(false)
        }
    }
}
