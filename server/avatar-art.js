// Event avatars (04.11.2026): players.avatar_art is a picture shown in place of the avatar_dex portrait; '' is none.
// A leaf module, so the board queries of public-ranking.js and w3-0-shiny-board.js can make sure of the column without
// importing pt-game.js (which imports them back). The column itself is listed in GAME_COLUMNS (pt-game.js).

// Event avatars a player may wear; the account must own the one it sets (eventCosmeticOk, server/pt-event.js).
export const AVATAR_ART_RE = /^(|hw26|hw26-top10|hw26-champ)$/;

/* The same ADD COLUMN as GAME_COLUMNS, once per database object; nothing once ensureGameSchema ran (avatarArtReady). For
   the board queries that run outside the game routes: public boards, Discord, the shiny board, cached event boards. */
const ready = new WeakSet();
export const avatarArtReady = db => { ready.add(db); };
export async function ensureAvatarArt(db) {
  if (ready.has(db)) return;
  try { await db.prepare("ALTER TABLE players ADD COLUMN avatar_art TEXT DEFAULT ''").run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  ready.add(db);
}
