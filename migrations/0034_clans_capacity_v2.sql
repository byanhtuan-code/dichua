-- Clans V2 block 3: capacity 30..300 (owner 17.11: 30 seats, +10 per filled piggy bank, max 300), spec §0.2.
-- PRECONDITION: every open v1 piggy bank was refunded in full first (server/pt-clans-founding.js refundOpenCampaignsForMigration,
-- reason 'config-migration'). This file REFUSES to apply while any campaign is still open: the guard row below fails its CHECK
-- and the whole migration rolls back. Seats map new = max(30, ceil(old/10)*10): 20/25 -> 30, 35 -> 40, 40 stays. Seats never
-- shrink and no member, receipt, refund, contribution or completed step is removed.
-- No table is dropped (foreign keys and the triggers of 0019/0020/0030 keep their targets): the capacity columns are swapped.
CREATE TABLE clan_capacity_v2_guard (ok INTEGER NOT NULL CHECK(ok=1));
INSERT INTO clan_capacity_v2_guard(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_expansions WHERE state='open') THEN 0 ELSE 1 END;
DROP TABLE clan_capacity_v2_guard;
-- Triggers that read clans.capacity are dropped and recreated unchanged around the swap.
DROP TRIGGER IF EXISTS clans_capacity_monotonic;
DROP TRIGGER IF EXISTS clan_members_guard;
ALTER TABLE clans ADD COLUMN capacity_v2 INTEGER NOT NULL DEFAULT 30 CHECK(capacity_v2 BETWEEN 30 AND 300);
UPDATE clans SET capacity_v2=MAX(30,((capacity+9)/10)*10),
  capacity_revision=capacity_revision+CASE WHEN MAX(30,((capacity+9)/10)*10)<>capacity THEN 1 ELSE 0 END;
ALTER TABLE clans DROP COLUMN capacity;
ALTER TABLE clans RENAME COLUMN capacity_v2 TO capacity;
CREATE TRIGGER IF NOT EXISTS clans_capacity_monotonic BEFORE UPDATE OF capacity ON clans WHEN NEW.capacity<OLD.capacity BEGIN
  SELECT RAISE(ABORT,'clans:capacity-shrink');
END;
CREATE TRIGGER clan_members_guard BEFORE INSERT ON clan_members BEGIN
  SELECT RAISE(ABORT,'clans:closed') WHERE NOT EXISTS (SELECT 1 FROM clans WHERE id=NEW.clan_id AND archived_at IS NULL);
  SELECT RAISE(ABORT,'clans:full') WHERE (SELECT COUNT(*) FROM clan_members WHERE clan_id=NEW.clan_id)>=(SELECT capacity FROM clans WHERE id=NEW.clan_id);
  SELECT RAISE(ABORT,'clans:member') WHERE EXISTS (
    SELECT 1 FROM clan_members m WHERE COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)
      = COALESCE((SELECT tg_id FROM account_links WHERE google_id=NEW.account_id),NEW.account_id));
END;
ALTER TABLE clan_expansions ADD COLUMN to_capacity_v2 INTEGER NOT NULL DEFAULT 0;
UPDATE clan_expansions SET to_capacity_v2=to_capacity;
ALTER TABLE clan_expansions DROP COLUMN to_capacity;
ALTER TABLE clan_expansions RENAME COLUMN to_capacity_v2 TO to_capacity;
-- The 0..40 column CHECK is gone with the old column; new campaigns are bounded by this trigger (<=300, above from_capacity).
CREATE TRIGGER IF NOT EXISTS clan_expansions_capacity_v2 BEFORE INSERT ON clan_expansions
  WHEN NEW.to_capacity>300 OR NEW.to_capacity<=NEW.from_capacity BEGIN
  SELECT RAISE(ABORT,'clans:capacity-range');
END;
-- Marks the database as capacity v2 for the server (config version 2: 30/+10/300).
CREATE TABLE IF NOT EXISTS clan_capacity_meta (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, migrated_at INTEGER NOT NULL);
INSERT OR IGNORE INTO clan_capacity_meta(id,version,migrated_at) VALUES(1,2,CAST(strftime('%s','now') AS INTEGER)*1000);
