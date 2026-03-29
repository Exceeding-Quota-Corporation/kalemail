use chrono::{DateTime, Utc};
use kalemail_core::{Address, Envelope, Folder};
use rusqlite::Row;

pub fn folder_from_row(row: &Row) -> rusqlite::Result<Folder> {
    let special_use_str: Option<String> = row.get("special_use")?;
    let special_use = special_use_str.and_then(|s| serde_json::from_str(&format!("\"{}\"", s)).ok());

    Ok(Folder {
        id: row.get("id")?,
        account_id: row.get("account_id")?,
        name: row.get("name")?,
        path: row.get("path")?,
        special_use,
        total_count: row.get("total_count")?,
        unread_count: row.get("unread_count")?,
    })
}

pub fn envelope_from_row(row: &Row) -> rusqlite::Result<Envelope> {
    let from_name: Option<String> = row.get("from_name")?;
    let from_addr: Option<String> = row.get("from_addr")?;
    let from = from_addr.map(|addr| Address {
        name: from_name,
        addr,
    });

    let to_json: Option<String> = row.get("to_addrs")?;
    let to: Vec<Address> = to_json
        .and_then(|j| serde_json::from_str(&j).ok())
        .unwrap_or_default();

    let cc_json: Option<String> = row.get("cc_addrs")?;
    let cc: Vec<Address> = cc_json
        .and_then(|j| serde_json::from_str(&j).ok())
        .unwrap_or_default();

    let date_str: String = row.get("date")?;
    let date: DateTime<Utc> = date_str
        .parse()
        .unwrap_or_else(|_| Utc::now());

    Ok(Envelope {
        id: row.get("id")?,
        account_id: row.get("account_id")?,
        folder_id: row.get("folder_id")?,
        uid: row.get("uid")?,
        message_id: row.get("message_id")?,
        in_reply_to: row.get("in_reply_to")?,
        thread_id: row.get("thread_id")?,
        subject: row.get("subject")?,
        from,
        to,
        cc,
        date,
        is_read: row.get::<_, i32>("is_read")? != 0,
        is_flagged: row.get::<_, i32>("is_flagged")? != 0,
        is_answered: row.get::<_, i32>("is_answered")? != 0,
        has_attachments: row.get::<_, i32>("has_attachments")? != 0,
        preview: row.get("preview")?,
        size_bytes: row.get("size_bytes")?,
    })
}
