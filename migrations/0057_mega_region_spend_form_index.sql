-- T101: bounded A2 ownership read (T094 ownership, server/mega-region-server.js a2OwnedFormKeys and the C8 commit predicate
-- a2OwnedSql): per-form range seek (account_id, form, use, stone_id) on the spend table: the stone id carries the save line
-- ('mr:<created>:...'), so older save lines are outside the range. Instead of a scan of the account's spend history.
-- Additive, one index, no data change. NOT applied anywhere; the code returns the same answers without it (slower).
CREATE INDEX IF NOT EXISTS mega_region_spend_form ON mega_region_spend (account_id, form, use, stone_id);
