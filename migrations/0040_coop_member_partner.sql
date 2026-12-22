-- 0040_coop_member_partner.sql - co-op leaderboard V2: each member's partner Pokemon for the team board icons (spec
-- reports/SPEC-COOP-LEADERBOARD-V2-20261117.md §0.2 item 9; MAIN 17.11). Additive, NOT applied by this source change.
-- The value is the partner the member chose for THEMSELVES in the lobby and the Directory already shows to the teammates
-- (workers/coop/directory.js member dex/shiny, validated by workers/coop/common.js partner()). It is display only, never
-- part of ranking, and is written only by the V2 finish path from the server's Directory view, never from the host body.
-- NULL when the Directory no longer holds the member (older runs, runs answered from the accepted claim after cleanup).
ALTER TABLE coop_run_members ADD COLUMN partner_dex INTEGER;
ALTER TABLE coop_run_members ADD COLUMN partner_shiny INTEGER;
