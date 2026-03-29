use kalemail_core::{Attachment, Envelope, Folder, Message};

use crate::db::Store;
use crate::models::{envelope_from_row, folder_from_row};
use crate::StoreError;

impl Store {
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
                "SELECT id, account_id, folder_id, uid, message_id, subject,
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
                "SELECT id, account_id, folder_id, uid, message_id, subject,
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

    pub fn search_envelopes(&self, query: &str) -> Result<Vec<Envelope>, StoreError> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT e.id, e.account_id, e.folder_id, e.uid, e.message_id, e.subject,
                        e.from_name, e.from_addr, e.to_addrs, e.cc_addrs, e.date,
                        e.is_read, e.is_flagged, e.is_answered, e.has_attachments,
                        e.preview, e.size_bytes
                 FROM envelopes e
                 JOIN envelopes_fts fts ON fts.rowid = e.id
                 WHERE envelopes_fts MATCH ?1
                 ORDER BY rank
                 LIMIT 50",
            )?;

            let results = stmt
                .query_map(rusqlite::params![query], envelope_from_row)?
                .collect::<Result<Vec<_>, _>>()?;

            Ok(results)
        })
    }
}
