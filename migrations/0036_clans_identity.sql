-- Clans V2 block 3/B4 identity (Review A 92c0a6b6 F3; spec §2 B4): tag, description and join requirements. Additive only.
-- tag: 3-5 letters/digits, stored upper case, unique among live clans (case-insensitive). description: optional, <= 120 chars.
-- req_level / req_wins: join requirements; their values are owner questions, so the server stores 0 (disabled) only.
ALTER TABLE clans ADD COLUMN tag TEXT CHECK(tag IS NULL OR length(tag) BETWEEN 3 AND 5);
ALTER TABLE clans ADD COLUMN description TEXT CHECK(description IS NULL OR length(description) <= 120);
ALTER TABLE clans ADD COLUMN req_level INTEGER NOT NULL DEFAULT 0 CHECK(req_level = 0);
ALTER TABLE clans ADD COLUMN req_wins INTEGER NOT NULL DEFAULT 0 CHECK(req_wins = 0);
CREATE UNIQUE INDEX IF NOT EXISTS clans_tag_live ON clans(tag COLLATE NOCASE) WHERE tag IS NOT NULL AND archived_at IS NULL;
