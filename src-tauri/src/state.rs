use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use kalemail_provider::imap_smtp::sync;
use kalemail_provider::traits::IdleEvent;
use kalemail_provider::{ImapConfig, ImapSmtpProvider, SmtpConfig};
use kalemail_store::Store;
use tauri::Emitter;
use tokio::sync::{broadcast, mpsc, Mutex};
use tracing::{error, info, warn};

pub struct AppState {
    pub store: Arc<Store>,
    pub providers: Mutex<HashMap<String, Arc<ImapSmtpProvider>>>,
    pub shutdown_tx: broadcast::Sender<()>,
}

impl AppState {
    pub fn new() -> anyhow::Result<Self> {
        let store = Arc::new(Store::new_default()?);
        let (shutdown_tx, _) = broadcast::channel(1);

        Ok(Self {
            store,
            providers: Mutex::new(HashMap::new()),
            shutdown_tx,
        })
    }

    /// Load saved accounts, create providers, and start background sync.
    pub async fn start_sync(&self, app_handle: tauri::AppHandle) -> anyhow::Result<()> {
        let accounts = self.store.list_accounts()?;

        if accounts.is_empty() {
            info!("No accounts configured, skipping sync startup");
            return Ok(());
        }

        for account in &accounts {
            if account.provider != "imap_smtp" {
                warn!("Skipping unsupported provider: {}", account.provider);
                continue;
            }

            let Some(imap_host) = &account.imap_host else { continue };
            let Some(imap_port) = account.imap_port else { continue };
            let Some(smtp_host) = &account.smtp_host else { continue };
            let Some(smtp_port) = account.smtp_port else { continue };
            let Some(username) = &account.username else { continue };

            let password = match crate::keychain::get_password(&account.email) {
                Ok(p) => p,
                Err(e) => {
                    warn!("Failed to get password from keychain for {}: {}", account.email, e);
                    continue;
                }
            };

            let imap_config = ImapConfig {
                host: imap_host.clone(),
                port: imap_port,
                username: username.clone(),
                password: password.clone(),
                accept_invalid_certs: true, // ProtonMail Bridge uses self-signed certs
            };

            let smtp_config = SmtpConfig {
                host: smtp_host.clone(),
                port: smtp_port,
                username: username.clone(),
                password,
                accept_invalid_certs: true,
                from_email: account.email.clone(),
                from_name: Some(account.display_name.clone()),
            };

            match ImapSmtpProvider::new(imap_config.clone(), smtp_config, account.id.clone()) {
                Ok(provider) => {
                    let provider = Arc::new(provider);
                    self.providers.lock().await.insert(account.id.clone(), provider.clone());

                    // Start background sync for this account
                    self.spawn_sync(
                        account.id.clone(),
                        imap_config,
                        app_handle.clone(),
                    );

                    info!("Provider started for account {}", account.email);
                }
                Err(e) => {
                    error!("Failed to create provider for {}: {}", account.email, e);
                }
            }
        }

        Ok(())
    }

    pub fn spawn_sync(
        &self,
        account_id: String,
        imap_config: ImapConfig,
        app_handle: tauri::AppHandle,
    ) {
        let store = self.store.clone();
        let _shutdown_rx = self.shutdown_tx.subscribe();
        let (sync_tx, mut sync_rx) = mpsc::channel::<IdleEvent>(32);

        // Trigger an immediate initial sync
        let initial_tx = sync_tx.clone();
        tokio::spawn(async move {
            let _ = initial_tx
                .send(IdleEvent::NewMail {
                    folder: "INBOX".to_string(),
                })
                .await;
        });

        // Spawn IDLE listener on INBOX
        let idle_config = imap_config.clone();
        let idle_tx = sync_tx.clone();
        let idle_shutdown = self.shutdown_tx.subscribe();
        tokio::spawn(async move {
            sync::idle_loop(idle_config, "INBOX".to_string(), idle_tx, idle_shutdown).await;
        });

        // Spawn periodic poll (every 60s)
        let poll_tx = sync_tx.clone();
        let poll_shutdown = self.shutdown_tx.subscribe();
        tokio::spawn(async move {
            sync::poll_loop(
                Duration::from_secs(60),
                poll_tx,
                vec!["INBOX".to_string()],
                poll_shutdown,
            )
            .await;
        });

        // Spawn sync event processor
        let sync_imap_config = imap_config;
        let sync_account_id = account_id;
        tokio::spawn(async move {
            while let Some(event) = sync_rx.recv().await {
                match event {
                    IdleEvent::NewMail { folder } => {
                        if let Err(e) = do_incremental_sync(
                            &sync_imap_config,
                            &store,
                            &sync_account_id,
                            &folder,
                            &app_handle,
                        )
                        .await
                        {
                            error!("Sync error for {}/{}: {}", sync_account_id, folder, e);
                            let err_name = store.list_folders().ok()
                                .and_then(|fs| fs.iter().find(|f| f.path == folder).map(|f| f.name.clone()))
                                .unwrap_or_else(|| folder.clone());
                            crate::sync_event::emit(&app_handle, crate::sync_event::SyncEvent::Error {
                                folder: err_name,
                                message: e.to_string(),
                            });
                        }
                    }
                    _ => {}
                }
            }
        });
    }
}

async fn do_incremental_sync(
    imap_config: &ImapConfig,
    store: &Store,
    account_id: &str,
    folder_path: &str,
    app_handle: &tauri::AppHandle,
) -> anyhow::Result<()> {
    use kalemail_provider::imap_smtp::connection::connect;
    use kalemail_provider::imap_smtp::imap;

    // Find display name for this folder
    let all_folders = store.list_folders()?;
    let folder_name = all_folders.iter()
        .find(|f| f.path == folder_path)
        .map(|f| f.name.clone())
        .unwrap_or_else(|| folder_path.to_string());

    crate::sync_event::emit(app_handle, crate::sync_event::SyncEvent::Start {
        folder: folder_name.clone(),
    });

    let mut session = connect(imap_config).await?;

    // Sync folder list and counts from server
    let folders = imap::list_folders(&mut session, account_id).await?;
    for f in &folders {
        store.upsert_folder(
            account_id,
            &f.name,
            &f.path,
            f.special_use.as_ref(),
            None,
        )?;
        store.set_folder_counts(account_id, &f.path, f.total_count, f.unread_count)?;
    }

    // Find the folder_id for this path
    let all_folders = store.list_folders()?;
    let folder = all_folders.iter().find(|f| f.path == folder_path);
    let Some(folder) = folder else {
        warn!("Folder {} not found in store", folder_path);
        let _ = session.logout().await;
        return Ok(());
    };
    let folder_id = folder.id;

    // Fetch envelopes (background sync uses the configured limit)
    let max_messages = store.get_max_sync_messages();
    let (envelopes, _uid_validity) =
        imap::fetch_envelopes(&mut session, folder_path, account_id, folder_id, max_messages, |_, _| {}).await?;

    let _ = session.logout().await;

    let new_count = envelopes.len();
    for env in &envelopes {
        store.upsert_envelope(
            account_id,
            folder_id,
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
        )?;
    }

    info!("Synced {} envelopes for {}/{}", new_count, account_id, folder_path);
    crate::sync_event::emit(app_handle, crate::sync_event::SyncEvent::Done {
        folder: folder_name,
        count: new_count as u32,
    });
    let _ = app_handle.emit("new-mail", folder_path);

    Ok(())
}
