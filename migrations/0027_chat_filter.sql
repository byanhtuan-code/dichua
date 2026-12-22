-- 0027_chat_filter.sql — owner-editable chat word filter (B04, behind CHAT_MOD_BOT).
-- FILE ONLY: the package never applies it; `wrangler d1 migrations apply` needs the owner's approval.
-- 0024 belongs to the 1.42 co-op claims and 0025/0026 to the Mega release; this is the next free number.
-- Idempotent: one row per folded rule, so adding the same rule twice keeps one row.
CREATE TABLE IF NOT EXISTS chat_filter_rules (
  rule TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL,
  added_by TEXT NOT NULL
);
