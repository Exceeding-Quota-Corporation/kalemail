use async_imap::types::Fetch;
use chrono::{DateTime, Utc};
use futures::TryStreamExt;
use kalemail_core::{Address, Attachment, Envelope, FetchedMessage, Folder, Message, SpecialUse};
use mail_parser::{MessageParser, MimeHeaders};
use tracing::{debug, warn};

use super::connection::ImapSession;
use crate::decode::decode_rfc2047;
use crate::ProviderError;

/// List all mailboxes/folders for the account.
pub async fn list_folders(
    session: &mut ImapSession,
    account_id: &str,
) -> Result<Vec<Folder>, ProviderError> {
    let mailboxes: Vec<_> = session
        .list(Some(""), Some("*"))
        .await
        .map_err(|e| ProviderError::Imap(format!("LIST failed: {}", e)))?
        .try_collect()
        .await
        .map_err(|e| ProviderError::Imap(format!("LIST stream failed: {}", e)))?;

    let mut folders = Vec::new();
    for mb in &mailboxes {
        let name = mb.name().to_string();
        let path = mb.name().to_string();
        let special_use = detect_special_use(&name, mb.attributes());

        // Get message counts from server via STATUS command
        let (total_count, unread_count) = match session.status(&path, "(MESSAGES UNSEEN)").await {
            Ok(status) => {
                let total = status.exists;
                let unseen = status.unseen.unwrap_or(0);
                (total, unseen)
            }
            Err(e) => {
                debug!("STATUS {} failed: {}, using 0", path, e);
                (0, 0)
            }
        };

        folders.push(Folder {
            id: 0,
            account_id: account_id.to_string(),
            name: display_name(&name),
            path,
            special_use,
            total_count,
            unread_count,
        });
    }

    Ok(folders)
}

/// Fetch envelope metadata for messages in a folder in batches,
/// from newest to oldest, up to `max_messages` total.
/// Calls `on_progress(fetched_so_far, total_on_server)` after each batch.
pub async fn fetch_envelopes<F>(
    session: &mut ImapSession,
    folder: &str,
    account_id: &str,
    folder_id: i64,
    max_messages: u32,
    mut on_progress: F,
) -> Result<(Vec<Envelope>, Option<u32>), ProviderError>
where
    F: FnMut(u32, u32),
{
    let mailbox = session
        .select(folder)
        .await
        .map_err(|e| ProviderError::Imap(format!("SELECT {} failed: {}", folder, e)))?;

    let uid_validity = mailbox.uid_validity;
    let total = mailbox.exists;

    debug!(
        "SELECT {}: exists={}, uid_validity={:?}",
        folder, total, uid_validity
    );

    if total == 0 {
        on_progress(0, 0);
        return Ok((vec![], uid_validity));
    }

    let batch_size = 50u32;
    let limit = max_messages.min(total);
    let mut all_envelopes = Vec::new();
    let mut cursor = total; // sequence number cursor, starts at the end

    while (all_envelopes.len() as u32) < limit && cursor > 0 {
        let remaining = limit - all_envelopes.len() as u32;
        let fetch_count = batch_size.min(remaining).min(cursor);
        let start = cursor - fetch_count + 1;
        let seq_range = format!("{}:{}", start, cursor);

        debug!("Fetching seq {} from {} ({}/{} of {})", seq_range, folder, all_envelopes.len(), limit, total);

        let fetch_result = session
            .fetch(&seq_range, "(UID FLAGS ENVELOPE RFC822.SIZE)")
            .await;

        match fetch_result {
            Ok(stream) => {
                match stream.try_collect::<Vec<_>>().await {
                    Ok(fetches) => {
                        for fetch in &fetches {
                            if let Some(envelope) = parse_envelope(fetch, account_id, folder_id) {
                                all_envelopes.push(envelope);
                            }
                        }
                    }
                    Err(e) => {
                        warn!("FETCH stream error for seq {} in {}: {}, stopping", seq_range, folder, e);
                        break;
                    }
                }
            }
            Err(e) => {
                warn!("FETCH failed for seq {} in {}: {}, stopping", seq_range, folder, e);
                break;
            }
        }

        on_progress(all_envelopes.len() as u32, total);
        cursor = start.saturating_sub(1);
    }

    debug!(
        "Fetched {} envelopes from {} (uid_validity={:?})",
        all_envelopes.len(),
        folder,
        uid_validity,
    );

    Ok((all_envelopes, uid_validity))
}

/// Fetch the full body of a single message by UID.
pub async fn fetch_body(
    session: &mut ImapSession,
    folder: &str,
    uid: u32,
) -> Result<FetchedMessage, ProviderError> {
    session
        .select(folder)
        .await
        .map_err(|e| ProviderError::Imap(format!("SELECT {} failed: {}", folder, e)))?;

    let fetches: Vec<_> = session
        .uid_fetch(uid.to_string(), "(UID FLAGS ENVELOPE RFC822)")
        .await
        .map_err(|e| ProviderError::Imap(format!("UID FETCH body failed: {}", e)))?
        .try_collect()
        .await
        .map_err(|e| ProviderError::Imap(format!("UID FETCH body stream failed: {}", e)))?;

    let fetch = fetches
        .first()
        .ok_or_else(|| ProviderError::Imap(format!("Message UID {} not found", uid)))?;

    let raw = fetch
        .body()
        .ok_or_else(|| ProviderError::Imap("No body in FETCH response".to_string()))?;

    let parser = MessageParser::default();
    let parsed = parser
        .parse(raw)
        .ok_or_else(|| ProviderError::Imap("Failed to parse MIME message".to_string()))?;

    let text_body = parsed.body_text(0).map(|s| s.to_string());
    let html_body = parsed.body_html(0).map(|s| s.to_string());

    let attachments: Vec<Attachment> = parsed
        .attachments()
        .map(|att| {
            let content_type = att
                .content_type()
                .map(|ct| {
                    let mut s = ct.ctype().to_string();
                    if let Some(sub) = ct.subtype() {
                        s.push('/');
                        s.push_str(sub);
                    }
                    s
                })
                .unwrap_or_else(|| "application/octet-stream".to_string());

            Attachment {
                id: 0,
                filename: att.attachment_name().map(|s| s.to_string()),
                content_type,
                size_bytes: Some(att.len() as u64),
                content_id: att.content_id().map(|s| s.to_string()),
            }
        })
        .collect();

    let envelope = parse_envelope(fetch, "", 0).unwrap_or_else(|| Envelope {
        id: 0,
        account_id: String::new(),
        folder_id: 0,
        uid,
        message_id: None,
        in_reply_to: None,
        thread_id: None,
        subject: parsed.subject().map(|s| s.to_string()),
        from: None,
        to: vec![],
        cc: vec![],
        date: Utc::now(),
        is_read: false,
        is_flagged: false,
        is_answered: false,
        has_attachments: !attachments.is_empty(),
        preview: None,
        size_bytes: None,
    });

    Ok(FetchedMessage {
        message: Message {
            envelope,
            text_body,
            html_body,
            attachments,
        },
        raw_mime: raw.to_vec(),
    })
}

/// Search messages on the IMAP server using TEXT search.
pub async fn search_messages(
    session: &mut ImapSession,
    folder: &str,
    account_id: &str,
    folder_id: i64,
    query: &str,
) -> Result<Vec<Envelope>, ProviderError> {
    session
        .select(folder)
        .await
        .map_err(|e| ProviderError::Imap(format!("SELECT {} failed: {}", folder, e)))?;

    // Escape quotes in query for IMAP TEXT search
    let escaped = query.replace('\\', "\\\\").replace('"', "\\\"");
    let search_criteria = format!("TEXT \"{}\"", escaped);

    debug!("IMAP SEARCH {} in {}", search_criteria, folder);

    let uids = session
        .uid_search(&search_criteria)
        .await
        .map_err(|e| ProviderError::Imap(format!("UID SEARCH failed: {}", e)))?;

    if uids.is_empty() {
        return Ok(vec![]);
    }

    // Cap to 50 most recent UIDs
    let mut uid_list: Vec<u32> = uids.into_iter().collect();
    uid_list.sort_unstable();
    uid_list.reverse();
    uid_list.truncate(50);

    let uid_set = uid_list
        .iter()
        .map(|u| u.to_string())
        .collect::<Vec<_>>()
        .join(",");

    let fetches: Vec<_> = session
        .uid_fetch(&uid_set, "(UID FLAGS ENVELOPE RFC822.SIZE)")
        .await
        .map_err(|e| ProviderError::Imap(format!("UID FETCH failed: {}", e)))?
        .try_collect()
        .await
        .map_err(|e| ProviderError::Imap(format!("UID FETCH stream failed: {}", e)))?;

    let mut envelopes = Vec::new();
    for fetch in &fetches {
        if let Some(env) = parse_envelope(fetch, account_id, folder_id) {
            envelopes.push(env);
        }
    }

    envelopes.sort_by(|a, b| b.date.cmp(&a.date));
    Ok(envelopes)
}

fn parse_envelope(fetch: &Fetch, account_id: &str, folder_id: i64) -> Option<Envelope> {
    let uid = fetch.uid?;
    let env = fetch.envelope()?;

    let subject = env
        .subject
        .as_ref()
        .map(|s| decode_rfc2047(&String::from_utf8_lossy(s)));

    let from = env.from.as_ref().and_then(|addrs| {
        addrs.first().map(|a| Address {
            name: a.name.as_ref().map(|s| decode_rfc2047(&String::from_utf8_lossy(s))),
            addr: format!(
                "{}@{}",
                a.mailbox
                    .as_ref()
                    .map(|s| String::from_utf8_lossy(s).to_string())
                    .unwrap_or_default(),
                a.host
                    .as_ref()
                    .map(|s| String::from_utf8_lossy(s).to_string())
                    .unwrap_or_default()
            ),
        })
    });

    let to = env
        .to
        .as_ref()
        .map(|addrs| {
            addrs
                .iter()
                .map(|a| Address {
                    name: a.name.as_ref().map(|s| decode_rfc2047(&String::from_utf8_lossy(s))),
                    addr: format!(
                        "{}@{}",
                        a.mailbox
                            .as_ref()
                            .map(|s| String::from_utf8_lossy(s).to_string())
                            .unwrap_or_default(),
                        a.host
                            .as_ref()
                            .map(|s| String::from_utf8_lossy(s).to_string())
                            .unwrap_or_default()
                    ),
                })
                .collect()
        })
        .unwrap_or_default();

    let cc = env
        .cc
        .as_ref()
        .map(|addrs| {
            addrs
                .iter()
                .map(|a| Address {
                    name: a.name.as_ref().map(|s| decode_rfc2047(&String::from_utf8_lossy(s))),
                    addr: format!(
                        "{}@{}",
                        a.mailbox
                            .as_ref()
                            .map(|s| String::from_utf8_lossy(s).to_string())
                            .unwrap_or_default(),
                        a.host
                            .as_ref()
                            .map(|s| String::from_utf8_lossy(s).to_string())
                            .unwrap_or_default()
                    ),
                })
                .collect()
        })
        .unwrap_or_default();

    let date = env
        .date
        .as_ref()
        .and_then(|d| {
            let s = String::from_utf8_lossy(d);
            DateTime::parse_from_rfc2822(&s).ok()
        })
        .map(|dt| dt.with_timezone(&Utc))
        .unwrap_or_else(Utc::now);

    let message_id = env
        .message_id
        .as_ref()
        .map(|s| String::from_utf8_lossy(s).to_string());

    let in_reply_to = env
        .in_reply_to
        .as_ref()
        .map(|s| String::from_utf8_lossy(s).to_string());

    let flags: Vec<_> = fetch.flags().collect();
    let is_read = flags.iter().any(|f| matches!(f, async_imap::types::Flag::Seen));
    let is_flagged = flags.iter().any(|f| matches!(f, async_imap::types::Flag::Flagged));
    let is_answered = flags.iter().any(|f| matches!(f, async_imap::types::Flag::Answered));

    let size_bytes = fetch.size;

    let preview: Option<String> = None;

    Some(Envelope {
        id: 0,
        account_id: account_id.to_string(),
        folder_id,
        uid,
        message_id,
        in_reply_to,
        thread_id: None, // computed at upsert time
        subject,
        from,
        to,
        cc,
        date,
        is_read,
        is_flagged,
        is_answered,
        has_attachments: false,
        preview,
        size_bytes: size_bytes.map(|s| s as u64),
    })
}

fn detect_special_use(name: &str, attrs: &[async_imap::types::NameAttribute]) -> Option<SpecialUse> {
    // Check IMAP attributes (RFC 6154 SPECIAL-USE)
    for attr in attrs {
        if let async_imap::types::NameAttribute::Extension(ref s) = attr {
            let lower = s.to_lowercase();
            if lower.contains("\\inbox") {
                return Some(SpecialUse::Inbox);
            }
            if lower.contains("\\sent") {
                return Some(SpecialUse::Sent);
            }
            if lower.contains("\\drafts") {
                return Some(SpecialUse::Drafts);
            }
            if lower.contains("\\trash") {
                return Some(SpecialUse::Trash);
            }
            if lower.contains("\\archive") {
                return Some(SpecialUse::Archive);
            }
            if lower.contains("\\junk") || lower.contains("\\spam") {
                return Some(SpecialUse::Spam);
            }
            if lower.contains("\\flagged") {
                return Some(SpecialUse::Starred);
            }
        }
    }

    // Fallback: match by name
    match name.to_lowercase().as_str() {
        "inbox" => Some(SpecialUse::Inbox),
        "sent" | "sent mail" | "sent items" => Some(SpecialUse::Sent),
        "drafts" | "draft" => Some(SpecialUse::Drafts),
        "trash" | "deleted" | "deleted items" => Some(SpecialUse::Trash),
        "archive" | "archives" | "all mail" => Some(SpecialUse::Archive),
        "spam" | "junk" | "junk mail" => Some(SpecialUse::Spam),
        "starred" | "flagged" => Some(SpecialUse::Starred),
        _ => None,
    }
}

fn display_name(path: &str) -> String {
    let segment = path.rsplit('/').next().unwrap_or(path);
    // Title-case common all-caps IMAP names
    if segment.chars().all(|c| c.is_ascii_uppercase() || !c.is_alphabetic()) {
        let mut chars = segment.chars();
        match chars.next() {
            Some(first) => {
                let mut s = first.to_string();
                s.extend(chars.map(|c| c.to_ascii_lowercase()));
                s
            }
            None => segment.to_string(),
        }
    } else {
        segment.to_string()
    }
}
