use crate::error::AppError;

#[tauri::command]
pub async fn send_message(
    to: String,
    subject: String,
    body: String,
) -> Result<(), AppError> {
    // TODO: wire up SMTP provider
    tracing::info!("send_message to={} subject={}", to, subject);
    let _ = body;
    Ok(())
}
