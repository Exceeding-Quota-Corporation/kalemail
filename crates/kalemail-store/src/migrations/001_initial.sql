-- Accounts
CREATE TABLE IF NOT EXISTS accounts (
    id          TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    email       TEXT NOT NULL,
    provider    TEXT NOT NULL DEFAULT 'imap_smtp',
    imap_host   TEXT,
    imap_port   INTEGER,
    smtp_host   TEXT,
    smtp_port   INTEGER,
    username    TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Folders / Mailboxes
CREATE TABLE IF NOT EXISTS folders (
    id          INTEGER PRIMARY KEY,
    account_id  TEXT NOT NULL REFERENCES accounts(id),
    name        TEXT NOT NULL,
    path        TEXT NOT NULL,
    special_use TEXT,
    uid_validity INTEGER,
    total_count INTEGER NOT NULL DEFAULT 0,
    unread_count INTEGER NOT NULL DEFAULT 0,
    last_synced TEXT,
    UNIQUE(account_id, path)
);

-- Envelopes (message metadata, always cached)
CREATE TABLE IF NOT EXISTS envelopes (
    id          INTEGER PRIMARY KEY,
    account_id  TEXT NOT NULL REFERENCES accounts(id),
    folder_id   INTEGER NOT NULL REFERENCES folders(id),
    uid         INTEGER NOT NULL,
    message_id  TEXT,
    subject     TEXT,
    from_name   TEXT,
    from_addr   TEXT,
    to_addrs    TEXT,
    cc_addrs    TEXT,
    date        TEXT NOT NULL,
    is_read     INTEGER NOT NULL DEFAULT 0,
    is_flagged  INTEGER NOT NULL DEFAULT 0,
    is_answered INTEGER NOT NULL DEFAULT 0,
    has_attachments INTEGER NOT NULL DEFAULT 0,
    preview     TEXT,
    size_bytes  INTEGER,
    UNIQUE(folder_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_envelopes_folder_date ON envelopes(folder_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_envelopes_message_id ON envelopes(message_id);

-- Message bodies (fetched on demand, cached)
CREATE TABLE IF NOT EXISTS bodies (
    envelope_id INTEGER PRIMARY KEY REFERENCES envelopes(id),
    text_body   TEXT,
    html_body   TEXT,
    raw_mime    BLOB,
    fetched_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Attachments metadata
CREATE TABLE IF NOT EXISTS attachments (
    id          INTEGER PRIMARY KEY,
    envelope_id INTEGER NOT NULL REFERENCES envelopes(id),
    filename    TEXT,
    content_type TEXT NOT NULL,
    size_bytes  INTEGER,
    content_id  TEXT,
    disk_path   TEXT
);

-- Full-text search via FTS5
CREATE VIRTUAL TABLE IF NOT EXISTS envelopes_fts USING fts5(
    subject,
    from_name,
    from_addr,
    preview,
    content=envelopes,
    content_rowid=id,
    tokenize='porter unicode61'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS envelopes_ai AFTER INSERT ON envelopes BEGIN
    INSERT INTO envelopes_fts(rowid, subject, from_name, from_addr, preview)
    VALUES (new.id, new.subject, new.from_name, new.from_addr, new.preview);
END;

CREATE TRIGGER IF NOT EXISTS envelopes_ad AFTER DELETE ON envelopes BEGIN
    INSERT INTO envelopes_fts(envelopes_fts, rowid, subject, from_name, from_addr, preview)
    VALUES ('delete', old.id, old.subject, old.from_name, old.from_addr, old.preview);
END;

CREATE TRIGGER IF NOT EXISTS envelopes_au AFTER UPDATE ON envelopes BEGIN
    INSERT INTO envelopes_fts(envelopes_fts, rowid, subject, from_name, from_addr, preview)
    VALUES ('delete', old.id, old.subject, old.from_name, old.from_addr, old.preview);
    INSERT INTO envelopes_fts(rowid, subject, from_name, from_addr, preview)
    VALUES (new.id, new.subject, new.from_name, new.from_addr, new.preview);
END;

-- Body full-text search
CREATE VIRTUAL TABLE IF NOT EXISTS bodies_fts USING fts5(
    text_body,
    content=bodies,
    content_rowid=envelope_id,
    tokenize='porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS bodies_ai AFTER INSERT ON bodies BEGIN
    INSERT INTO bodies_fts(rowid, text_body)
    VALUES (new.envelope_id, new.text_body);
END;

CREATE TRIGGER IF NOT EXISTS bodies_ad AFTER DELETE ON bodies BEGIN
    INSERT INTO bodies_fts(bodies_fts, rowid, text_body)
    VALUES ('delete', old.envelope_id, old.text_body);
END;

-- App settings (key-value)
CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Default settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('max_sync_messages', '500');
