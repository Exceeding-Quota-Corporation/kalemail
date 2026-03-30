use kalemail_core::{Account, Address, Attachment, Envelope, Folder, Message, SpecialUse};

use crate::db::Store;
use crate::models::{envelope_from_row, folder_from_row};
use crate::StoreError;

impl Store {
    // ---- Write methods ----

    pub fn list_accounts(&self) -> Result<Vec<Account>, StoreError> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, display_name, email, provider, imap_host, imap_port, smtp_host, smtp_port, username
                 FROM accounts",
            )?;

            let accounts = stmt
                .query_map([], |row| {
                    Ok(Account {
                        id: row.get("id")?,
                        display_name: row.get("display_name")?,
                        email: row.get("email")?,
                        provider: row.get("provider")?,
                        imap_host: row.get("imap_host")?,
                        imap_port: row.get("imap_port")?,
                        smtp_host: row.get("smtp_host")?,
                        smtp_port: row.get("smtp_port")?,
                        username: row.get("username")?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;

            Ok(accounts)
        })
    }

    pub fn insert_account(&self, account: &Account) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO accounts (id, display_name, email, provider, imap_host, imap_port, smtp_host, smtp_port, username)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                rusqlite::params![
                    account.id,
                    account.display_name,
                    account.email,
                    account.provider,
                    account.imap_host,
                    account.imap_port,
                    account.smtp_host,
                    account.smtp_port,
                    account.username,
                ],
            )?;
            Ok(())
        })
    }

    pub fn upsert_folder(
        &self,
        account_id: &str,
        name: &str,
        path: &str,
        special_use: Option<&SpecialUse>,
        uid_validity: Option<u32>,
    ) -> Result<i64, StoreError> {
        self.with_conn(|conn| {
            let special_use_str = special_use.map(|s| {
                serde_json::to_string(s).unwrap().trim_matches('"').to_string()
            });
            conn.execute(
                "INSERT INTO folders (account_id, name, path, special_use, uid_validity)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(account_id, path) DO UPDATE SET
                    name = excluded.name,
                    special_use = excluded.special_use,
                    uid_validity = excluded.uid_validity",
                rusqlite::params![account_id, name, path, special_use_str, uid_validity],
            )?;
            Ok(conn.last_insert_rowid())
        })
    }

    pub fn upsert_envelope(
        &self,
        account_id: &str,
        folder_id: i64,
        uid: u32,
        message_id: Option<&str>,
        in_reply_to: Option<&str>,
        subject: Option<&str>,
        from: Option<&Address>,
        to: &[Address],
        cc: &[Address],
        date: &str,
        is_read: bool,
        is_flagged: bool,
        is_answered: bool,
        has_attachments: bool,
        preview: Option<&str>,
        size_bytes: Option<u64>,
    ) -> Result<i64, StoreError> {
        self.with_conn(|conn| {
            // Compute thread_id: look up parent's thread_id, or fall back
            let thread_id: Option<String> = match in_reply_to {
                Some(parent_msg_id) => {
                    let parent_thread: Option<String> = conn
                        .query_row(
                            "SELECT thread_id FROM envelopes WHERE message_id = ?1 LIMIT 1",
                            rusqlite::params![parent_msg_id],
                            |row| row.get(0),
                        )
                        .ok()
                        .flatten();
                    Some(parent_thread.unwrap_or_else(|| parent_msg_id.to_string()))
                }
                None => message_id.map(|id| id.to_string()),
            };

            let to_json = serde_json::to_string(to)?;
            let cc_json = serde_json::to_string(cc)?;
            conn.execute(
                "INSERT INTO envelopes (account_id, folder_id, uid, message_id, in_reply_to, thread_id, subject,
                    from_name, from_addr, to_addrs, cc_addrs, date,
                    is_read, is_flagged, is_answered, has_attachments, preview, size_bytes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
                 ON CONFLICT(folder_id, uid) DO UPDATE SET
                    subject = excluded.subject,
                    from_name = excluded.from_name,
                    from_addr = excluded.from_addr,
                    to_addrs = excluded.to_addrs,
                    cc_addrs = excluded.cc_addrs,
                    in_reply_to = excluded.in_reply_to,
                    thread_id = excluded.thread_id,
                    is_read = excluded.is_read,
                    is_flagged = excluded.is_flagged,
                    is_answered = excluded.is_answered,
                    has_attachments = excluded.has_attachments,
                    preview = excluded.preview,
                    size_bytes = excluded.size_bytes",
                rusqlite::params![
                    account_id,
                    folder_id,
                    uid,
                    message_id,
                    in_reply_to,
                    thread_id,
                    subject,
                    from.and_then(|a| a.name.as_deref()),
                    from.map(|a| a.addr.as_str()),
                    to_json,
                    cc_json,
                    date,
                    is_read as i32,
                    is_flagged as i32,
                    is_answered as i32,
                    has_attachments as i32,
                    preview,
                    size_bytes,
                ],
            )?;
            Ok(conn.last_insert_rowid())
        })
    }

    pub fn insert_body(
        &self,
        envelope_id: i64,
        text_body: Option<&str>,
        html_body: Option<&str>,
        raw_mime: Option<&[u8]>,
    ) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            conn.execute(
                "INSERT OR REPLACE INTO bodies (envelope_id, text_body, html_body, raw_mime)
                 VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![envelope_id, text_body, html_body, raw_mime],
            )?;
            Ok(())
        })
    }

    pub fn get_raw_mime(&self, envelope_id: i64) -> Result<Option<Vec<u8>>, StoreError> {
        self.with_conn(|conn| {
            let result = conn.query_row(
                "SELECT raw_mime FROM bodies WHERE envelope_id = ?1",
                rusqlite::params![envelope_id],
                |row| row.get(0),
            );
            match result {
                Ok(data) => Ok(data),
                Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
                Err(e) => Err(e.into()),
            }
        })
    }

    pub fn insert_attachment(
        &self,
        envelope_id: i64,
        filename: Option<&str>,
        content_type: &str,
        size_bytes: Option<u64>,
        content_id: Option<&str>,
    ) -> Result<i64, StoreError> {
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO attachments (envelope_id, filename, content_type, size_bytes, content_id)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![envelope_id, filename, content_type, size_bytes, content_id],
            )?;
            Ok(conn.last_insert_rowid())
        })
    }

    pub fn delete_envelope(&self, envelope_id: i64) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            conn.execute("DELETE FROM bodies WHERE envelope_id = ?1", rusqlite::params![envelope_id])?;
            conn.execute("DELETE FROM attachments WHERE envelope_id = ?1", rusqlite::params![envelope_id])?;
            conn.execute("DELETE FROM envelopes WHERE id = ?1", rusqlite::params![envelope_id])?;
            Ok(())
        })
    }

    pub fn update_folder_counts(&self, folder_id: i64) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            conn.execute(
                "UPDATE folders SET
                    total_count = (SELECT COUNT(*) FROM envelopes WHERE folder_id = ?1),
                    unread_count = (SELECT COUNT(*) FROM envelopes WHERE folder_id = ?1 AND is_read = 0)",
                rusqlite::params![folder_id],
            )?;
            Ok(())
        })
    }

    pub fn decrement_folder_counts(&self, folder_id: i64, was_unread: bool) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            let unread_dec = if was_unread { 1 } else { 0 };
            conn.execute(
                "UPDATE folders SET
                    total_count = MAX(0, total_count - 1),
                    unread_count = MAX(0, unread_count - ?2)
                 WHERE id = ?1",
                rusqlite::params![folder_id, unread_dec],
            )?;
            Ok(())
        })
    }

    pub fn set_folder_counts(
        &self,
        account_id: &str,
        path: &str,
        total_count: u32,
        unread_count: u32,
    ) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            conn.execute(
                "UPDATE folders SET total_count = ?1, unread_count = ?2
                 WHERE account_id = ?3 AND path = ?4",
                rusqlite::params![total_count, unread_count, account_id, path],
            )?;
            Ok(())
        })
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, StoreError> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
            let value = stmt
                .query_row(rusqlite::params![key], |row| row.get::<_, String>(0))
                .ok();
            Ok(value)
        })
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                rusqlite::params![key, value],
            )?;
            Ok(())
        })
    }

    pub fn get_max_sync_messages(&self) -> u32 {
        self.get_setting("max_sync_messages")
            .ok()
            .flatten()
            .and_then(|v| v.parse().ok())
            .unwrap_or(500)
    }

    pub fn envelope_count_for_folder(&self, folder_id: i64) -> Result<u32, StoreError> {
        self.with_conn(|conn| {
            let count: u32 = conn.query_row(
                "SELECT COUNT(*) FROM envelopes WHERE folder_id = ?1",
                rusqlite::params![folder_id],
                |row| row.get(0),
            )?;
            Ok(count)
        })
    }

    // ---- Read methods ----

    pub fn list_folders(&self) -> Result<Vec<Folder>, StoreError> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, account_id, name, path, special_use, total_count, unread_count
                 FROM folders ORDER BY name",
            )?;

            let folders = stmt
                .query_map([], folder_from_row)?
                .collect::<Result<Vec<_>, _>>()?;

            Ok(folders)
        })
    }

    pub fn list_envelopes(
        &self,
        folder_id: i64,
        page: u32,
        page_size: u32,
    ) -> Result<Vec<Envelope>, StoreError> {
        self.with_conn(|conn| {
            let offset = page * page_size;
            let mut stmt = conn.prepare(
                "SELECT id, account_id, folder_id, uid, message_id, in_reply_to, thread_id, subject,
                        from_name, from_addr, to_addrs, cc_addrs, date,
                        is_read, is_flagged, is_answered, has_attachments,
                        preview, size_bytes
                 FROM envelopes
                 WHERE folder_id = ?1
                 ORDER BY date DESC
                 LIMIT ?2 OFFSET ?3",
            )?;

            let envelopes = stmt
                .query_map(
                    rusqlite::params![folder_id, page_size, offset],
                    envelope_from_row,
                )?
                .collect::<Result<Vec<_>, _>>()?;

            Ok(envelopes)
        })
    }

    pub fn get_message(&self, envelope_id: i64) -> Result<Option<Message>, StoreError> {
        self.with_conn(|conn| {
            // First get the envelope
            let mut stmt = conn.prepare(
                "SELECT id, account_id, folder_id, uid, message_id, in_reply_to, thread_id, subject,
                        from_name, from_addr, to_addrs, cc_addrs, date,
                        is_read, is_flagged, is_answered, has_attachments,
                        preview, size_bytes
                 FROM envelopes WHERE id = ?1",
            )?;

            let envelope = stmt
                .query_row(rusqlite::params![envelope_id], envelope_from_row)
                .ok();

            let Some(envelope) = envelope else {
                return Ok(None);
            };

            // Get the body
            let mut body_stmt = conn.prepare(
                "SELECT text_body, html_body FROM bodies WHERE envelope_id = ?1",
            )?;

            let body = body_stmt
                .query_row(rusqlite::params![envelope_id], |row| {
                    Ok((
                        row.get::<_, Option<String>>("text_body")?,
                        row.get::<_, Option<String>>("html_body")?,
                    ))
                })
                .ok();

            let (text_body, html_body) = body.unwrap_or((None, None));

            // Get attachments
            let mut att_stmt = conn.prepare(
                "SELECT id, filename, content_type, size_bytes, content_id
                 FROM attachments WHERE envelope_id = ?1",
            )?;

            let attachments = att_stmt
                .query_map(rusqlite::params![envelope_id], |row| {
                    Ok(Attachment {
                        id: row.get("id")?,
                        filename: row.get("filename")?,
                        content_type: row.get("content_type")?,
                        size_bytes: row.get("size_bytes")?,
                        content_id: row.get("content_id")?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;

            Ok(Some(Message {
                envelope,
                text_body,
                html_body,
                attachments,
            }))
        })
    }

    pub fn mark_read(&self, envelope_id: i64, is_read: bool) -> Result<(), StoreError> {
        self.with_conn(|conn| {
            conn.execute(
                "UPDATE envelopes SET is_read = ?1 WHERE id = ?2",
                rusqlite::params![is_read as i32, envelope_id],
            )?;
            Ok(())
        })
    }

    pub fn get_thread(&self, envelope_id: i64) -> Result<Vec<Message>, StoreError> {
        self.with_conn(|conn| {
            // Get the thread_id for this envelope
            let thread_id: Option<String> = conn
                .query_row(
                    "SELECT thread_id FROM envelopes WHERE id = ?1",
                    rusqlite::params![envelope_id],
                    |row| row.get(0),
                )
                .ok()
                .flatten();

            let thread_id = match thread_id {
                Some(tid) => tid,
                None => {
                    // No thread_id — return single message
                    return get_message_inner(conn, envelope_id)
                        .map(|msg| msg.into_iter().collect());
                }
            };

            // Get the account_id for scoping
            let account_id: String = conn
                .query_row(
                    "SELECT account_id FROM envelopes WHERE id = ?1",
                    rusqlite::params![envelope_id],
                    |row| row.get(0),
                )?;

            // Fetch all envelopes in this thread (cross-folder, same account)
            // Deduplicate by message_id (same message can exist in multiple folders e.g. Inbox + All Mail)
            let mut stmt = conn.prepare(
                "SELECT id, account_id, folder_id, uid, message_id, in_reply_to, thread_id, subject,
                        from_name, from_addr, to_addrs, cc_addrs, date,
                        is_read, is_flagged, is_answered, has_attachments,
                        preview, size_bytes
                 FROM envelopes
                 WHERE thread_id = ?1 AND account_id = ?2
                   AND id IN (SELECT MIN(id) FROM envelopes WHERE thread_id = ?1 AND account_id = ?2 GROUP BY COALESCE(message_id, id))
                 ORDER BY date ASC",
            )?;

            let envelopes: Vec<Envelope> = stmt
                .query_map(rusqlite::params![thread_id, account_id], envelope_from_row)?
                .collect::<Result<Vec<_>, _>>()?;

            // Build Message for each envelope with cached body + attachments
            let mut messages = Vec::new();
            for envelope in envelopes {
                let eid = envelope.id;

                let mut body_stmt = conn.prepare(
                    "SELECT text_body, html_body FROM bodies WHERE envelope_id = ?1",
                )?;
                let body = body_stmt
                    .query_row(rusqlite::params![eid], |row| {
                        Ok((
                            row.get::<_, Option<String>>("text_body")?,
                            row.get::<_, Option<String>>("html_body")?,
                        ))
                    })
                    .ok();
                let (text_body, html_body) = body.unwrap_or((None, None));

                let mut att_stmt = conn.prepare(
                    "SELECT id, filename, content_type, size_bytes, content_id
                     FROM attachments WHERE envelope_id = ?1",
                )?;
                let attachments = att_stmt
                    .query_map(rusqlite::params![eid], |row| {
                        Ok(Attachment {
                            id: row.get("id")?,
                            filename: row.get("filename")?,
                            content_type: row.get("content_type")?,
                            size_bytes: row.get("size_bytes")?,
                            content_id: row.get("content_id")?,
                        })
                    })?
                    .collect::<Result<Vec<_>, _>>()?;

                messages.push(Message {
                    envelope,
                    text_body,
                    html_body,
                    attachments,
                });
            }

            Ok(messages)
        })
    }

}

fn get_message_inner(conn: &rusqlite::Connection, envelope_id: i64) -> Result<Option<Message>, StoreError> {
        let mut stmt = conn.prepare(
            "SELECT id, account_id, folder_id, uid, message_id, in_reply_to, thread_id, subject,
                    from_name, from_addr, to_addrs, cc_addrs, date,
                    is_read, is_flagged, is_answered, has_attachments,
                    preview, size_bytes
             FROM envelopes WHERE id = ?1",
        )?;

        let envelope = stmt
            .query_row(rusqlite::params![envelope_id], envelope_from_row)
            .ok();

        let Some(envelope) = envelope else {
            return Ok(None);
        };

        let mut body_stmt = conn.prepare(
            "SELECT text_body, html_body FROM bodies WHERE envelope_id = ?1",
        )?;
        let body = body_stmt
            .query_row(rusqlite::params![envelope_id], |row| {
                Ok((
                    row.get::<_, Option<String>>("text_body")?,
                    row.get::<_, Option<String>>("html_body")?,
                ))
            })
            .ok();
        let (text_body, html_body) = body.unwrap_or((None, None));

        let mut att_stmt = conn.prepare(
            "SELECT id, filename, content_type, size_bytes, content_id
             FROM attachments WHERE envelope_id = ?1",
        )?;
        let attachments = att_stmt
            .query_map(rusqlite::params![envelope_id], |row| {
                Ok(Attachment {
                    id: row.get("id")?,
                    filename: row.get("filename")?,
                    content_type: row.get("content_type")?,
                    size_bytes: row.get("size_bytes")?,
                    content_id: row.get("content_id")?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(Some(Message {
            envelope,
            text_body,
            html_body,
            attachments,
        }))
    }

impl Store {
    pub fn search_contacts(&self, query: &str, limit: u32) -> Result<Vec<Address>, StoreError> {
        self.with_conn(|conn| {
            let pattern = format!("%{}%", query);
            let mut stmt = conn.prepare(
                "SELECT name, addr FROM (
                    SELECT from_name as name, from_addr as addr, COUNT(*) as freq
                    FROM envelopes WHERE from_addr IS NOT NULL AND from_addr LIKE ?1
                    GROUP BY from_addr
                    UNION ALL
                    SELECT json_extract(value, '$.name') as name,
                           json_extract(value, '$.addr') as addr,
                           COUNT(*) as freq
                    FROM envelopes, json_each(envelopes.to_addrs)
                    WHERE json_extract(value, '$.addr') LIKE ?1
                    GROUP BY json_extract(value, '$.addr')
                    UNION ALL
                    SELECT json_extract(value, '$.name') as name,
                           json_extract(value, '$.addr') as addr,
                           COUNT(*) as freq
                    FROM envelopes, json_each(envelopes.cc_addrs)
                    WHERE json_extract(value, '$.addr') LIKE ?1
                    GROUP BY json_extract(value, '$.addr')
                )
                GROUP BY addr
                ORDER BY SUM(freq) DESC
                LIMIT ?2",
            )?;

            let contacts = stmt
                .query_map(rusqlite::params![pattern, limit], |row| {
                    Ok(Address {
                        name: row.get("name")?,
                        addr: row.get("addr")?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;

            Ok(contacts)
        })
    }

    pub fn search_envelopes(&self, query: &str) -> Result<Vec<Envelope>, StoreError> {
        let fts_query = sanitize_fts_query(query);
        if fts_query.is_empty() {
            return Ok(vec![]);
        }

        self.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT e.id, e.account_id, e.folder_id, e.uid, e.message_id, e.in_reply_to, e.thread_id, e.subject,
                        e.from_name, e.from_addr, e.to_addrs, e.cc_addrs, e.date,
                        e.is_read, e.is_flagged, e.is_answered, e.has_attachments,
                        e.preview, e.size_bytes
                 FROM envelopes e
                 WHERE e.id IN (
                     SELECT fts.rowid FROM envelopes_fts fts WHERE envelopes_fts MATCH ?1
                     UNION
                     SELECT bfts.rowid FROM bodies_fts bfts WHERE bodies_fts MATCH ?1
                 )
                 ORDER BY e.date DESC
                 LIMIT 50",
            )?;

            let results = stmt
                .query_map(rusqlite::params![fts_query], envelope_from_row)?
                .collect::<Result<Vec<_>, _>>()?;

            Ok(results)
        })
    }
}

/// Sanitize user input for FTS5 MATCH queries.
/// Strips special FTS5 operators, joins tokens with spaces (implicit AND),
/// and appends * to the last token for prefix matching.
fn sanitize_fts_query(query: &str) -> String {
    let reserved = ["AND", "OR", "NOT", "NEAR"];
    let tokens: Vec<&str> = query
        .split_whitespace()
        .filter(|t| {
            !reserved.contains(&t.to_uppercase().as_str())
        })
        .map(|t| {
            // Strip FTS5 special characters
            t.trim_matches(|c: char| "\"'()*^{}".contains(c))
        })
        .filter(|t| !t.is_empty())
        .collect();

    if tokens.is_empty() {
        return String::new();
    }

    // Quote each token and append * to the last for prefix matching
    let mut parts: Vec<String> = tokens.iter()
        .map(|t| format!("\"{}\"", t.replace('"', "")))
        .collect();

    if let Some(last) = parts.last_mut() {
        last.push('*');
    }

    parts.join(" ")
}
