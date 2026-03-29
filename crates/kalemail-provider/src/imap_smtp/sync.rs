use std::time::Duration;

use tokio::sync::mpsc;
use tracing::{debug, error, info, warn};

use super::connection::{connect, ImapConfig};
use crate::traits::IdleEvent;

/// Runs IMAP IDLE on a folder, sending events when new mail arrives.
/// Reconnects automatically on failure. Runs until shutdown_rx fires.
pub async fn idle_loop(
    config: ImapConfig,
    folder: String,
    tx: mpsc::Sender<IdleEvent>,
    mut shutdown_rx: tokio::sync::broadcast::Receiver<()>,
) {
    loop {
        tokio::select! {
            _ = shutdown_rx.recv() => {
                info!("IDLE loop shutting down for {}", folder);
                return;
            }
            result = run_idle_once(&config, &folder, &tx) => {
                match result {
                    Ok(_) => debug!("IDLE cycle completed for {}, restarting", folder),
                    Err(e) => {
                        warn!("IDLE error on {}: {}, retrying in 10s", folder, e);
                        tokio::time::sleep(Duration::from_secs(10)).await;
                    }
                }
            }
        }
    }
}

async fn run_idle_once(
    config: &ImapConfig,
    folder: &str,
    tx: &mpsc::Sender<IdleEvent>,
) -> Result<(), crate::ProviderError> {
    let mut session = connect(config).await?;
    session
        .select(folder)
        .await
        .map_err(|e| crate::ProviderError::Imap(format!("SELECT failed: {}", e)))?;

    debug!("Entering IDLE on {}", folder);

    let mut idle = session.idle();
    idle.init()
        .await
        .map_err(|e| crate::ProviderError::Imap(format!("IDLE init failed: {}", e)))?;

    // idle.wait() returns (Future, StopSource) — we await the future
    let (idle_future, _stop_source) = idle.wait();

    let timeout = Duration::from_secs(29 * 60);
    let response = tokio::time::timeout(timeout, idle_future).await;

    match response {
        Ok(Ok(_)) => {
            debug!("IDLE event on {}", folder);
            let _ = tx
                .send(IdleEvent::NewMail {
                    folder: folder.to_string(),
                })
                .await;
        }
        Ok(Err(e)) => {
            return Err(crate::ProviderError::Imap(format!("IDLE wait error: {}", e)));
        }
        Err(_) => {
            debug!("IDLE timeout on {}, re-entering", folder);
        }
    }

    Ok(())
}

/// Periodic sync: fetch new envelopes at a fixed interval.
/// Runs until shutdown_rx fires.
pub async fn poll_loop(
    interval: Duration,
    tx: mpsc::Sender<IdleEvent>,
    folders: Vec<String>,
    mut shutdown_rx: tokio::sync::broadcast::Receiver<()>,
) {
    let mut ticker = tokio::time::interval(interval);
    ticker.tick().await; // skip the immediate first tick

    loop {
        tokio::select! {
            _ = shutdown_rx.recv() => {
                info!("Poll loop shutting down");
                return;
            }
            _ = ticker.tick() => {
                debug!("Periodic sync tick");
                for folder in &folders {
                    if tx.send(IdleEvent::NewMail { folder: folder.clone() }).await.is_err() {
                        error!("Sync event channel closed");
                        return;
                    }
                }
            }
        }
    }
}
