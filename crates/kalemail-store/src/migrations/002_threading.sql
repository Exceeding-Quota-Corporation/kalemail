ALTER TABLE envelopes ADD COLUMN in_reply_to TEXT;
ALTER TABLE envelopes ADD COLUMN thread_id TEXT;
CREATE INDEX IF NOT EXISTS idx_envelopes_thread_id ON envelopes(thread_id);
