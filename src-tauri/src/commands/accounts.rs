use crate::error::AppError;

#[tauri::command]
pub async fn add_account(
    email: String,
    imap_host: String,
    imap_port: u16,
    smtp_host: String,
    smtp_port: u16,
    username: String,
    password: String,
) -> Result<String, AppError> {
    // TODO: wire up account creation + keychain storage
    tracing::info!("add_account email={} imap={}:{}", email, imap_host, imap_port);
    let _ = (smtp_host, smtp_port, username, password);
    Ok("placeholder-account-id".to_string())
}

#[tauri::command]
pub async fn test_connection(
    imap_host: String,
    imap_port: u16,
    username: String,
    password: String,
) -> Result<bool, AppError> {
    // TODO: wire up IMAP connection test
    tracing::info!("test_connection imap={}:{}", imap_host, imap_port);
    let _ = (username, password);
    Ok(true)
}
