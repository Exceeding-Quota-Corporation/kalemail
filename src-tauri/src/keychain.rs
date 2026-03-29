use tracing::{debug, warn};

const SERVICE: &str = "com.kalemail.app";

pub fn store_password(account_id: &str, password: &str) -> anyhow::Result<()> {
    let entry = keyring::Entry::new(SERVICE, account_id)?;
    entry.set_password(password)?;
    debug!("Password stored in keychain for {}", account_id);
    Ok(())
}

pub fn get_password(account_id: &str) -> anyhow::Result<String> {
    let entry = keyring::Entry::new(SERVICE, account_id)?;
    let password = entry.get_password()?;
    debug!("Password retrieved from keychain for {}", account_id);
    Ok(password)
}

#[allow(dead_code)]
pub fn delete_password(account_id: &str) -> anyhow::Result<()> {
    let entry = keyring::Entry::new(SERVICE, account_id)?;
    match entry.delete_credential() {
        Ok(_) => debug!("Password deleted from keychain for {}", account_id),
        Err(e) => warn!("Failed to delete password from keychain: {}", e),
    }
    Ok(())
}
