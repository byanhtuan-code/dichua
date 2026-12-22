-- Pending manual review only. No automatic approval, grant or expiry.
CREATE TABLE IF NOT EXISTS solo_history_quarantine (
  delivery_id TEXT PRIMARY KEY, quarantine_id TEXT NOT NULL, account_id TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL, legacy_rid TEXT, raw_body TEXT NOT NULL,
  received_at INTEGER NOT NULL, review_state TEXT NOT NULL DEFAULT 'pending' CHECK(review_state='pending')
);
CREATE INDEX IF NOT EXISTS solo_history_quarantine_account
  ON solo_history_quarantine(account_id,quarantine_id,received_at,delivery_id);
