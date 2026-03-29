#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("Invalid email address: {0}")]
    InvalidAddress(String),

    #[error("Missing required field: {0}")]
    MissingField(String),
}
