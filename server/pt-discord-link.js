// 1.2: the game side of the Discord link (the Discord side is server/discord/link.js, command /link).
//   GET  /api/discord/link          signed in: { ok, linked, reward:null, rewardEligibility, rewardReason, canRetryGift };
//   POST /api/discord/link/start    signed in, reward pending or not linked: { ok, code, expiresAt, reward } (12 characters, 10 minutes,
//                                   one use, only its SHA-256 is stored, at most 5 codes in 10 minutes), or
//                                   { ok, linked: true } when already rewarded;
//   POST /api/discord/link/unlink   signed in: removes this account's link. The reward ledger stays, so a later link
//                                   brings no second gift.
// The account is the session's canonical account (a Google account linked to Telegram acts as its Telegram anchor).
// DISCORD_LINK=true turns the routes and the game's buttons on; without it they answer 404 disabled.
import { sessionAccount } from './pt-cloud.js';
import { boundedText } from './body-limit.js';
import { ensureGameSchema } from './pt-game.js';
import { ensureDiscordLinkSchema, newCode, showCode, codeHash, CODE_TTL_MS, STARTS_PER_WINDOW, RATE_WINDOW_MS, DISCORD_LINK_TAG } from './discord/link.js';

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
const originOf = request => { try { return new URL(request.url).origin; } catch { return ''; } };
export const discordLinkOn = cfg => !!(cfg.enabled && cfg.discordLink);

async function gate(request, cfg, now, method) {
  if (!discordLinkOn(cfg)) return { error: json(404, { error: 'disabled' }) };
  if (request.method !== method) return { error: json(405, { error: 'method' }) };
  if (originOf(request) !== cfg.origin || (method !== 'GET' && request.headers.get('Origin') !== cfg.origin)) return { error: json(403, { error: 'origin' }) };
  if (method !== 'GET') { const text = await boundedText(request, 2000); if (text === null || text.length > 2000) return { error: json(413, { error: 'too-large' }) }; }
  let account;
  try { account = await sessionAccount(cfg, request.headers.get('Cookie'), now); } catch { return { error: json(503, { error: 'unavailable' }) }; }
  if (!account) return { error: json(401, { error: 'signed-out' }) };
  try { await ensureGameSchema(cfg.db); await ensureDiscordLinkSchema(cfg.db); } catch { return { error: json(503, { error: 'unavailable' }) }; }
  return { account, db: cfg.db };
}
// One SQLite/D1 read snapshot. Never trust a Discord id supplied by the browser or infer it from a code.
export async function discordLinkRewardStatus(db, account) {
  const r = await db.prepare(`SELECT l.discord_user_id,
    EXISTS(SELECT 1 FROM discord_link_rewards WHERE account_id = a.account) AS received,
    EXISTS(SELECT 1 FROM gifts WHERE account_id = a.account AND from_admin = ?) AS mailed,
    EXISTS(SELECT 1 FROM discord_link_rewards WHERE discord_user_id = l.discord_user_id) AS discord_received,
    EXISTS(SELECT 1 FROM players WHERE account_id = a.account AND banned <> 0) AS banned,
    EXISTS(SELECT 1 FROM account_links WHERE google_id = a.account) AS archived,
    (SELECT COUNT(*) FROM (SELECT 1 FROM runs WHERE account_id = a.account AND flags = '' LIMIT 3)) AS runs
    FROM (SELECT ? AS account) a LEFT JOIN discord_links l ON l.account_id = a.account`)
    .bind(DISCORD_LINK_TAG, account).first();
  if (!r) throw new Error('Discord reward status unavailable');
  const linked = !!r.discord_user_id;
  let rewardEligibility = 'unknown', rewardReason = 'discord-unknown', canRetryGift = false;
  if (r.received || r.mailed) { rewardEligibility = 'received'; rewardReason = 'account-already-rewarded'; }
  else if (r.discord_received) { rewardEligibility = 'ineligible'; rewardReason = 'discord-already-rewarded'; }
  else if (r.archived || account.startsWith('arch_')) { rewardEligibility = 'ineligible'; rewardReason = 'archived'; }
  else if (r.banned) { rewardEligibility = 'ineligible'; rewardReason = 'banned'; }
  else if (linked) {
    canRetryGift = true;
    rewardEligibility = r.runs < 3 ? 'ineligible' : 'unknown';
    rewardReason = r.runs < 3 ? 'runs-required' : 'requirements-unverified';
  }
  // joined_at is verified only by the signed Discord interaction and is not stored. Neither route can promise eligibility.
  // reward:null also suppresses the old cached client's unconditional reward line. Retry control is a separate field.
  return { linked, reward: null, rewardEligibility, rewardReason, canRetryGift };
}

/* GET /api/discord/link */
export async function handleDiscordLinkStatus(request, cfg, { now = Date.now() } = {}) {
  const g = await gate(request, cfg, now, 'GET');
  if (g.error) return g.error;
  try { return json(200, { ok: true, ...await discordLinkRewardStatus(g.db, g.account) }); }
  catch { return json(503, { error: 'unavailable' }); }
}

/* POST /api/discord/link/start */
export async function handleDiscordLinkStart(request, cfg, { now = Date.now() } = {}) {
  const g = await gate(request, cfg, now, 'POST');
  if (g.error) return g.error;
  const { db, account } = g;
  try {
    const status = await discordLinkRewardStatus(db, account);
    if (status.linked && !status.canRetryGift) return json(200, { ok: true, ...status });
    const r = await db.prepare('SELECT COUNT(*) AS n FROM discord_link_codes WHERE owner = ? AND created_at > ?').bind(account, now - RATE_WINDOW_MS).first();
    if ((Number(r && r.n) || 0) >= STARTS_PER_WINDOW) return json(429, { error: 'rate' });
    const code = newCode();
    await db.prepare('INSERT INTO discord_link_codes(code_hash, owner, created_at, expires_at) VALUES(?, ?, ?, ?)').bind(await codeHash(code), account, now, now + CODE_TTL_MS).run();
    return json(200, { ok: true, code: showCode(code), expiresAt: now + CODE_TTL_MS, ...status });
  } catch { return json(503, { error: 'unavailable' }); }
}

/* POST /api/discord/link/unlink */
export async function handleDiscordUnlink(request, cfg, { now = Date.now() } = {}) {
  const g = await gate(request, cfg, now, 'POST');
  if (g.error) return g.error;
  try {
    const r = await g.db.prepare('DELETE FROM discord_links WHERE account_id = ?').bind(g.account).run();
    return json(200, { ok: true, unlinked: (Number(r.meta && r.meta.changes) || 0) > 0 });
  } catch { return json(503, { error: 'unavailable' }); }
}
