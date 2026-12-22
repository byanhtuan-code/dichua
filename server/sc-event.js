// SC fusion mini-event (id sc-fusion-1) - server rewards and board. OFF by default: without
// SC_FUSION_EVENT=1 and a valid window no statement is built and no table is touched.
//
// CORRECTION 20261109 (Mega6 findings F1-F3, team 18:27):
//   F1 - the run charge is now gated on the *current* receipt insertion winner. Every credit call carries
//        a fresh `creditNonce` that is stored inside its own receipt; the progress upsert only runs while a
//        receipt with that exact nonce exists. A replay of the same runId/rid/nonce inserts nothing (having
//        a different nonce), so it can no longer add charge. Receipt existence alone is not the gate.
//   F2 - the board and the place prizes are read from the credited-run ledger (`event_claims` kind='run'
//        joined to its `runs` row), ordered score DESC, time_s DESC, kills DESC, account_id ASC. Best-run
//        bookkeeping in `event_players` is gone, so an equal-score run can no longer be ignored, and the
//        board no longer depends on a timestamp tiebreak. Banned, suspect-flagged and linked-away accounts
//        are excluded; clean-run admission stays the /api/run seam's contract.
//   F3 - a claim whose receipt already exists returns `claimed` with the stored reward BEFORE any new-choice
//        entitlement check, so a lost-answer retry of a skin claim recovers its reward. A different claim
//        trying to take the same skin is still refused.
//
// Exactly-once storage reuse: existing `event_claims` ledger and the existing `event_players` progress row
// (hw26 columns: `candles` = charge, `today_day`/`today_n` = daily cap). A claim reward is written into the
// account's `saves` row in the same batch as its receipt (C3v2 F3/F4 correction); the client only replaces its
// copy with the answer's save. Save markers are event-scoped: `sc:<event>:<kind>:<key>`.
// Stones are minted as native gift stones (`gift:<id>`), the only proof class the collection consumer accepts.

export const SC_EVENT_ID = 'sc-fusion-1';
export const SC_EVENT_VERSION = 1;
const DAY = 86400000;

import { dailyDeliverySaveFence } from './c8-daily-delivery-schema.js';
import { typedMegaPendingFence } from './c8-mega-stone-types.js';
import { linkedAccount } from './pt-cloud.js';
import { SC_CHARGE_RULES, SC_CHARGE_LIMITS, SC_BOOK, SC_PRIZES, SC_BOARD_SIZE, SC_CLAIM_GRACE_DAYS, SC_SCORE_WEIGHTS } from './sc-draft-numbers.js';
export { SC_CHARGE_RULES, SC_CHARGE_LIMITS, SC_BOOK, SC_PRIZES, SC_BOARD_SIZE, SC_CLAIM_GRACE_DAYS, SC_SCORE_WEIGHTS };

// The three owner-decided fusion skins. A skin is a cosmetic entitlement of the base species.
export const SC_SKINS = Object.freeze(['571/f/0001', '646/f/0001', '646/f/0002']);
export const SC_SKIN_BASE = Object.freeze({ '571/f/0001': 571, '646/f/0001': 646, '646/f/0002': 646 });

const int = v => (Number.isSafeInteger(v) ? v : 0);
const setting = (env, k) => Number(env && env[k]);
const eventOf = given => (given && typeof given.id === 'string' && given.id) || SC_EVENT_ID;
const CREDIT_NONCE = /^[A-Za-z0-9_-]{16,64}$/;
const LINKED_OUT = "substr(c.account_id, 1, 5) <> 'arch_' AND NOT EXISTS (SELECT 1 FROM account_links l WHERE l.google_id = c.account_id)";
// Recheck A (1.46): every id of one player is resolved INSIDE the statement that uses it, never from a list read before
// the write: the given id, its kept id (current Telegram link), every web id linked to the kept id and every archived line
// of the kept id (link_events.archive_id: keep=web archive, keep=tg web line). Same shape as PERSON in server/pt-event.js.
// Every fu26 receipt guard, replay, projection, skin check and award allocation uses this one set.
const CANON_SQL = 'COALESCE((SELECT tg_id FROM account_links WHERE google_id = ?), ?)';
export const personIn = (col, id) => ({
  sql: `${col} IN (SELECT ? UNION SELECT ${CANON_SQL} UNION SELECT archive_id FROM link_events WHERE tg_id = ${CANON_SQL}
    UNION SELECT google_id FROM account_links WHERE tg_id = ${CANON_SQL})`,
  args: [id, id, id, id, id, id, id] });

/* Whether the feature is switched on at all. Default OFF; the client flag G.SC_FORMS_ENABLED is separate. */
export function scEnabled(env = {}) { return String((env && env.SC_FUSION_EVENT) ?? '') === '1'; }

/* The event window from the environment, or null when the feature is off or the window is invalid. */
export function scWindow(env = {}, given = null) {
  if (!scEnabled(env)) return null;
  const start = setting(env, 'SC_FUSION_START'), end = setting(env, 'SC_FUSION_END');
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start || start <= 0) return null;
  const claimUntil = Number.isSafeInteger(setting(env, 'SC_FUSION_CLAIM_UNTIL')) ? setting(env, 'SC_FUSION_CLAIM_UNTIL') : end + SC_CLAIM_GRACE_DAYS * DAY;
  return Object.freeze({ id: eventOf(given), v: SC_EVENT_VERSION, start, end, freezeAt: end, claimUntil: Math.max(claimUntil, end) });
}
export function scPhase(w, now = Date.now()) {
  if (!w) return 'off';
  if (now < w.start) return 'soon';
  if (now < w.end) return 'live';
  if (now < w.claimUntil) return 'after';
  return 'closed';
}
export const scCanClaim = (w, now = Date.now()) => { const p = scPhase(w, now); return p === 'live' || p === 'after'; };
export const scFrozen = (w, now = Date.now()) => !w || now >= w.freezeAt;

/* Charge and score of one accepted run (DRAFT numbers). Both are server-computed from the run body. */
export function chargeOfRun(run) {
  if (!run || typeof run !== 'object') return 0;
  let points = 0;
  for (const rule of SC_CHARGE_RULES) if (int(run[rule.field]) >= rule.min) points += rule.points;
  return Math.max(0, Math.min(SC_CHARGE_LIMITS.runCap, points));
}
export function scoreOfRun(run) {
  if (!run || typeof run !== 'object') return 0;
  const kills = Math.max(0, int(run.kills)), level = Math.max(0, int(run.level)), time = Math.max(0, int(run.time_s));
  return kills * SC_SCORE_WEIGHTS.killPoints + level * SC_SCORE_WEIGHTS.levelPoints + Math.floor(time / SC_SCORE_WEIGHTS.secondsPerPoint);
}

/* Public state shape; `rules` and `rewards` are what the client renders. The client never hardcodes them. */
export function scStateShape(w, now = Date.now()) {
  return Object.freeze({ ok: true, id: w ? w.id : SC_EVENT_ID, v: SC_EVENT_VERSION, enabled: !!w,
    phase: scPhase(w, now), start: w ? w.start : 0, end: w ? w.end : 0, freezeAt: w ? w.freezeAt : 0,
    claimUntil: w ? w.claimUntil : 0, now, boardSize: SC_BOARD_SIZE,
    rules: Object.freeze({ charge: SC_CHARGE_RULES, limits: SC_CHARGE_LIMITS, score: SC_SCORE_WEIGHTS }),
    rewards: Object.freeze({ book: SC_BOOK, prizes: SC_PRIZES, skins: SC_SKINS }) });
}

/* Statements for one tagged, clean run. Both must run in the same batch/transaction:
   1. the receipt, keyed by the real `runs.id`, storing this call's fresh `creditNonce` and score;
   2. the charge upsert, gated on a receipt that carries that exact nonce (F1).
   Returns [] when the event is off, the run is not eligible, or no nonce can be established. */
export function chargeStatements(db, w, account, { runId, run, rid, nonce, now, creditNonce, since } = {}) {
  if (!w || scPhase(w, now) !== 'live') return [];
  const nativeInsert = runId === undefined;
  if (!nativeInsert && (!Number.isSafeInteger(runId) || runId <= 0)) return [];
  if (nativeInsert && (!Number.isSafeInteger(since) || since < 0)) return [];
  if (typeof rid !== 'string' || !rid || typeof nonce !== 'string' || !nonce) return [];
  const credit = CREDIT_NONCE.test(String(creditNonce || ''))
    ? String(creditNonce)
    : (typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() : null);
  if (!credit) return [];
  const charge = chargeOfRun(run), score = scoreOfRun(run);
  if (charge <= 0 || score <= 0) return [];
  const event = w.id, cap = SC_CHARGE_LIMITS.dailyCap, day = new Date(now).toISOString().slice(0, 10);
  const receipt = JSON.stringify({ event, runId: nativeInsert ? null : runId, credit, charge, score,
    time_s: int(run.time_s), kills: int(run.kills), level: int(run.level), at: now });
  const used = 'CASE WHEN event_players.today_day = excluded.today_day THEN event_players.today_n ELSE 0 END';
  const add = `MAX(0, MIN(excluded.today_n, ${cap} - (${used})))`;
  return [
    db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at)
      SELECT ?, ?, 'run', CAST(id AS TEXT), json_set(?, '$.runId', id), ? FROM runs
      WHERE (? IS NULL OR id = ?) AND account_id = ? AND COALESCE(flags, '') = ''
        AND json_extract(build, '$.rid') = ? AND json_extract(build, '$.nonce') = ?
        AND (? IS NULL OR created_at >= ?) ORDER BY id DESC LIMIT 1
      ON CONFLICT DO NOTHING`)
      .bind(event, account, receipt, now, nativeInsert ? null : runId, nativeInsert ? null : runId, account, rid, nonce, nativeInsert ? since : null, nativeInsert ? since : null),
    db.prepare(`INSERT INTO event_players(event, account_id, candles, today_day, today_n)
      SELECT ?, ?, ?, ?, ? WHERE EXISTS
        (SELECT 1 FROM event_claims WHERE event = ? AND account_id = ? AND kind = 'run' AND (key = ? OR (? IS NULL AND key = CAST((SELECT id FROM runs WHERE account_id = ? AND json_extract(build, '$.rid') = ? AND json_extract(build, '$.nonce') = ? AND created_at >= ? ORDER BY id DESC LIMIT 1) AS TEXT)))
           AND json_extract(reward, '$.credit') = ?)
      ON CONFLICT(event, account_id) DO UPDATE SET
        candles = candles + ${add}, today_n = (${used}) + ${add}, today_day = excluded.today_day`)
      .bind(w.id, account, charge, day, charge, w.id, account, nativeInsert ? null : String(runId), nativeInsert ? null : runId, account, rid, nonce, nativeInsert ? since : 0, credit)
  ];
}

/* One progress row: charge and today's counters only (best-run data lives in the ledger, F2). */
export async function scProgress(db, w, account) {
  const row = await db.prepare('SELECT candles, today_day, today_n FROM event_players WHERE event = ? AND account_id = ?')
    .bind(w.id, account).first();
  return { charge: int(row && row.candles), todayDay: (row && row.today_day) || '', todayN: int(row && row.today_n) };
}

/* Read-only claim projection for the Fusions tab (state?me=1). Built from this account's ledger rows only, never from
   a client save or the charge total: claimed milestone tiers, the place prize allocated by awardScPrizes (if any) and
   whether that allocation was claimed, today's credited charge against the daily cap, and whether the final places are
   stored (settled). Writes nothing. */
export async function scClaimsOf(db, w, account, now = Date.now()) {
  if (!w || typeof account !== 'string' || !account) return null;
  // `skin` = the FIRST skin receipt (the one choice, Review A P2); rows of every id of the player count (P1).
  const who = personIn('account_id', account);
  const rows = (await db.prepare(`SELECT kind, key, reward FROM event_claims WHERE event = ? AND ${who.sql}
      AND kind IN ('milestone', 'prize', 'prize-claim') ORDER BY at, rowid`).bind(w.id, ...who.args).all()).results || [];
  const milestones = [], allocated = new Set(), claimedPrize = new Set();
  let skin = null;
  for (const row of rows) {
    const key = String(row.key);
    if (row.kind === 'milestone') {
      if (!milestones.includes(key)) milestones.push(key);
      const r = stored(row);
      if (!skin && r && plain(r.skin) && SC_SKINS.includes(r.skin.formKey)) skin = r.skin.formKey;
    } else if (row.kind === 'prize') allocated.add(key);
    else claimedPrize.add(key);
  }
  milestones.sort((a, b) => Number(a) - Number(b));
  // 1.46 cumulative tiers: every allocated tier, in SC_PRIZES order; `prize` stays the first one for older clients.
  const prizes = SC_PRIZES.filter(p => allocated.has(p.id)).map(p => ({ id: p.id, claimed: claimedPrize.has(p.id) }));
  const progress = await scProgress(db, w, account), day = new Date(now).toISOString().slice(0, 10);
  return { milestones, prizes, prize: prizes[0] || null, skin,
    today: progress.todayDay === day ? progress.todayN : 0, dailyCap: SC_CHARGE_LIMITS.dailyCap, settled: await scSettled(db, w) };
}

/* Credited-run ledger projection: every receipt joined to its run and player. Score comes from the receipt,
   the tie fields from the run row, so the R6 order is exact (F2). */
const LEDGER_FROM = `FROM event_claims c
  JOIN runs r ON r.id = CAST(c.key AS INTEGER)
  JOIN players p ON p.account_id = c.account_id
  WHERE c.event = ? AND c.kind = 'run' AND p.banned = 0 AND COALESCE(r.flags, '') = '' AND ${LINKED_OUT}`;
const BOARD_SQL = `SELECT c.account_id, c.at, p.nick, p.avatar_dex, p.avatar_shiny, p.frame, p.avatar_art, r.partner_dex AS run_partner,
    r.id AS run_id, r.kills, r.time_s, COALESCE(json_extract(c.reward, '$.score'), 0) AS score
  ${LEDGER_FROM}
  ORDER BY score DESC, r.time_s DESC, r.kills DESC, c.account_id ASC`;

/* Best credited run per account, in R6 order; top 100. Suspect/banned/linked-away excluded. */
export async function scBoardRows(db, w) {
  if (!w) return [];
  const rows = (await db.prepare(BOARD_SQL).bind(w.id).all()).results || [];
  const seen = new Set(), out = [];
  for (const row of rows) {
    if (seen.has(row.account_id)) continue;
    seen.add(row.account_id);
    out.push(row);
    if (out.length >= SC_BOARD_SIZE) break;
  }
  return out;
}

/* Read-only: the clan tag of each listed account (board rows only), from the existing clans tables. Archived clans and clans without a tag
   give nothing; a database without the clan tables or the tag column (older shape) gives an empty map, never an error. No write. */
export async function scBoardClanTags(db, rows) {
  const out = new Map();
  try {
    const ids = [...new Set((rows || []).map(r => r.account_id).filter(Boolean))];
    if (!ids.length) return out;
    const res = (await db.prepare(`SELECT m.account_id AS account_id, c.tag AS tag FROM clan_members m JOIN clans c ON c.id = m.clan_id
      WHERE c.archived_at IS NULL AND c.tag IS NOT NULL AND m.account_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all()).results || [];
    for (const r of res) if (typeof r.tag === 'string' && r.tag && !out.has(r.account_id)) out.set(r.account_id, r.tag);
  } catch { /* no clan tables or no tag column */ }
  return out;
}

/* One account's best credited run and true place over the whole ledger (for state?me=1). Rank is computed
   with the same R6 order but without the top-100 cut, so `me` also answers outside the board. */
const BEST_SQL = `WITH credited AS (SELECT c.account_id, c.at, p.nick, p.avatar_dex, p.avatar_shiny,
      r.id AS run_id, r.kills, r.time_s, COALESCE(json_extract(c.reward, '$.score'), 0) AS score
    ${LEDGER_FROM}
  ), best AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY account_id
      ORDER BY score DESC, time_s DESC, kills DESC, account_id ASC) AS per
    FROM credited
  ), ranked AS (SELECT *, ROW_NUMBER() OVER (ORDER BY score DESC, time_s DESC, kills DESC, account_id ASC) AS rank
    FROM best WHERE per = 1
  )
  SELECT rank, account_id, at, nick, avatar_dex, avatar_shiny, run_id, kills, time_s, score
  FROM ranked WHERE account_id = ?`;
export async function scBest(db, w, account) {
  if (!w || typeof account !== 'string' || !account) return null;
  return (await db.prepare(BEST_SQL).bind(w.id, account).first()) || null;
}
export async function scRank(db, w, account) {
  const best = await scBest(db, w, account);
  return best ? best.rank : null;
}

/* The region of the player's best credited run, for a regional Mega stone; null when there is none. */

const stored = row => {
  if (!row || typeof row.reward !== 'string') return null;
  try { const r = JSON.parse(row.reward); return r && typeof r === 'object' ? r : null; } catch { return null; }
};

/* Rewards are applied on the server, in the same D1 batch as the receipt, so a double click, a reload, a
   retried answer and two tabs all end with exactly one grant:
     * the save update is CAS'd on (rev, save.created) and on "this receipt does not exist yet";
     * the receipt insert runs only when that update won (`changes() = 1`).
   The client never applies a reward: it replaces its copy with the answer's `save`.
   D1 (accepted R6): public kind stays stable across a retry, storage kind keeps its own identity. */
const MAX_SAVE_BYTES = 512 * 1024;
// 1.46 fu26 owner amounts: up to 200 t1 per milestone and 3 stones per leaderboard tier.
export const SC_TICKET_ADD_MAX = 1000;
export const SC_STONE_QTY_MAX = 5;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* C3v2 F2: the only stone proof the collection consumer accepts is the native gift stone
   (`save.limitedMega.stones['gift:<id>']` spent into `limited:<created>:stoneUse:gift:<id>`).
   The id is deterministic per event claim and must match the native gift charset, so a regional event id
   that has no accepted proof is not minted at all. */
async function giftIdFor(event, kind, key) {
  // Full exact-tuple SHA-256 fits the native64-character gift ID limit. No lossy stem/truncation.
  // This is collision-resistant, not a mathematical injectivity claim; the existing stone guard remains.
  const bytes = new TextEncoder().encode(JSON.stringify(['sc-gift-v2', event, kind, key]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/* Apply one reward. Validation happens before any mutation so a claim that cannot be represented is refused
   without a marker, and the caller then commits no receipt (C3v2 F1). Reasons: 'applied' (this claim is
   already in the save), 'currency' (balance would leave the safe-integer range), 'stone' (no accepted
   identity), 'skin' (unknown form). Returns { ok, reason }. */
async function applyReward(save, reward, kind, key, now, event) {
  if (!plain(save)) return { ok: false, reason: 'save' };
  // F3: event-scoped marker; a legacy `sc:<kind>:<key>` marker only blocks the same event.
  const marker = 'sc:' + event + ':' + kind + ':' + key;
  const legacy = 'sc:' + kind + ':' + key;
  if (!plain(save.scClaims)) save.scClaims = {};
  if (has(save.scClaims, marker)) return { ok: false, reason: 'applied' };
  if (has(save.scClaims, legacy) && plain(save.scClaims[legacy]) && save.scClaims[legacy].event === event) return { ok: false, reason: 'applied' };

  const patch = {};
  if (plain(reward.tickets)) {
    const held = plain(save.tickets) ? save.tickets : {};
    const nextTickets = { t1: Number.isSafeInteger(held.t1) && held.t1 > 0 ? held.t1 : 0,
      t10: Number.isSafeInteger(held.t10) && held.t10 > 0 ? held.t10 : 0 };
    for (const tier of ['t1', 't10']) {
      const add = Number.isSafeInteger(reward.tickets[tier]) && reward.tickets[tier] > 0 && reward.tickets[tier] <= SC_TICKET_ADD_MAX ? reward.tickets[tier] : 0;
      if (!add) continue;
      const next = nextTickets[tier] + add;
      // F1: preserve legitimate balances; never clamp. An unrepresentable sum refuses the whole claim.
      if (!Number.isSafeInteger(next) || next < 0) return { ok: false, reason: 'currency' };
      nextTickets[tier] = next;
    }
    patch.tickets = nextTickets;
  }
  // 1.46 fu26: a stone reward may carry quantity 1..SC_STONE_QTY_MAX; one native gift stone per unit. Unit 0 keeps the
  // pre-1.46 id, unit i > 0 hashes key + '#' + i, so every unit has its own deterministic id per claim.
  const stones = [];
  if (plain(reward.megaStone)) {
    const qty = reward.megaStone.quantity === undefined ? 1 : reward.megaStone.quantity;
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > SC_STONE_QTY_MAX) return { ok: false, reason: 'stone' };
    for (let i = 0; i < qty; i++) {
      const giftId = await giftIdFor(event, kind, i === 0 ? key : key + '#' + i);
      if (!giftId) return { ok: false, reason: 'stone' };
      const stoneId = 'gift:' + giftId;
      if (plain(save.limitedMega) && plain(save.limitedMega.stones) && has(save.limitedMega.stones, stoneId)) return { ok: false, reason: 'stone' };
      stones.push({ stoneId, gift: giftId });
    }
  }
  let skin = null;
  if (plain(reward.skin)) {
    const formKey = reward.skin.formKey;
    if (!SC_SKINS.includes(formKey)) return { ok: false, reason: 'skin' };
    if (!plain(save.scForms) || !has(save.scForms, formKey)) skin = formKey;
  }
  // #1 place prize: the shiny right of every listed form. A form already held keeps its first grant time and source;
  // only its `shiny` becomes true. Nothing to upgrade = already applied.
  let shinySet = null;
  if (plain(reward.shinySet)) {
    const forms = reward.shinySet.forms;
    if (!Array.isArray(forms) || forms.length !== SC_SKINS.length || new Set(forms).size !== forms.length || !forms.every(k => SC_SKINS.includes(k)))
      return { ok: false, reason: 'skin' };
    const held = plain(save.scForms) ? save.scForms : {};
    const upgrade = forms.filter(k => !(plain(held[k]) && held[k].shiny === true));
    if (upgrade.length) shinySet = upgrade;
  }
  if (!patch.tickets && !stones.length && !skin && !shinySet) return { ok: false, reason: 'applied' };

  if (patch.tickets) save.tickets = patch.tickets;
  if (stones.length) {
    if (!plain(save.limitedMega)) save.limitedMega = {};
    if (!plain(save.limitedMega.stones)) save.limitedMega.stones = {};
    for (const stone of stones)
      save.limitedMega.stones[stone.stoneId] = { id: stone.stoneId, atPull: 0, window: 'gift:' + stone.gift,
        used: false, form: null, gift: stone.gift };
  }
  if (skin) {
    if (!plain(save.scForms)) save.scForms = {};
    save.scForms[skin] = { at: now, from: 'event', shiny: false };
  }
  if (shinySet) {
    if (!plain(save.scForms)) save.scForms = {};
    for (const k of shinySet) {
      const prev = plain(save.scForms[k]) ? save.scForms[k] : null;
      save.scForms[k] = { at: prev && Number.isSafeInteger(prev.at) && prev.at >= 0 ? prev.at : now,
        from: prev && typeof prev.from === 'string' ? prev.from : 'prize', shiny: true };
    }
  }
  save.scClaims[marker] = { at: now, event };
  return { ok: true, reason: null };
}
function encodeSave(save) {
  const text = JSON.stringify(save);
  return new TextEncoder().encode(text).length <= MAX_SAVE_BYTES ? text : null;
}

async function currentSave(db, account) {
  const row = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!row) return null;
  try { const save = JSON.parse(row.save); return plain(save) ? { save, rev: Number(row.rev) || 0 } : null; } catch { return null; }
}

/* Answer for an already committed claim: the stored reward plus the current save, so a stale tab or a lost
   response recovers by replacing its copy rather than re-applying anything. */
async function replayClaim(db, w, account, kind, key, publicKind = kind) {
  // Recheck A: a receipt on ANY id of the player is this claim's receipt (same set as the write guard in claimOnce).
  const who = personIn('account_id', account);
  const row = await db.prepare(`SELECT reward FROM event_claims WHERE event = ? AND kind = ? AND key = ? AND ${who.sql} ORDER BY at, rowid LIMIT 1`)
    .bind(w.id, kind, key, ...who.args).first();
  if (!row) return null;
  const now = await currentSave(db, account);
  return { status: 'claimed', kind: publicKind, key, reward: stored(row), account,
    save: now ? now.save : null, rev: now ? now.rev : 0 };
}

/* Reward as the player receives it: a skin choice needs the picked formKey; a regional stone takes the
   region of the best run and falls back to the universal stone when no run region is known. */
async function resolveReward(db, w, account, base, pick) {
  if (!base || typeof base !== 'object') return { ok: false, error: 'unknown' };
  if (base.shinySet) return { ok: true, reward: { shinySet: { forms: [...SC_SKINS] } } };
  // 1.46 fu26: a reward may combine parts (milestone 6 = skin of choice + 1 stone); all parts share one receipt.
  const reward = {};
  if (base.tickets) reward.tickets = { ...base.tickets };
  if (base.skin) {
    // Review A P2 (1.46): the player has ONE event skin choice. Any earlier fu26 skin receipt of this player (for example
    // the old draft book's tier 5 on Preview) is that choice: this claim then grants its other parts only, never a second
    // skin, whatever `pick` says. This claim's own receipt was replayed before we got here.
    const who = personIn('account_id', account);
    const prior = await db.prepare(`SELECT json_extract(reward, '$.skin.formKey') AS formKey FROM event_claims WHERE event = ?
      AND ${who.sql} AND kind IN ('milestone', 'prize-claim')
      AND json_extract(reward, '$.skin.formKey') IS NOT NULL ORDER BY at, rowid LIMIT 1`).bind(w.id, ...who.args).first();
    if (!prior) {
      if (!SC_SKINS.includes(pick)) return { ok: false, error: 'pick' };
      reward.skin = { formKey: pick, baseDex: SC_SKIN_BASE[pick] };
    }
  }
  if (base.megaStone) {
    // C3v2 F2: a regional event token has no accepted native ownership/import proof, so every event stone is
    // minted as the universal native gift stone. Quantity comes from the owner table (1, 2 or 3).
    const quantity = base.megaStone.quantity === undefined ? 1 : base.megaStone.quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > SC_STONE_QTY_MAX) return { ok: false, error: 'unknown' };
    reward.megaStone = { tone: 'universal', quantity };
  }
  return Object.keys(reward).length ? { ok: true, reward } : { ok: false, error: 'unknown' };
}

/* One claim: replay first, then CAS-apply reward + receipt in one batch. `gate` is the claim-specific
   condition (threshold for a milestone, the award row for a prize); it is part of the same save update. */
async function claimOnce(db, w, account, { storageKind, publicKind, key, reward, created = null, gate = '', gateArgs = [], identitySource = null, now }) {
  const current = await currentSave(db, account);
  if (!current) return { status: 'no-save' };
  if (created != null && current.save.created !== created) return { status: 'save-line' };
  const applied = await applyReward(current.save, reward, publicKind, key, now, w.id);
  if (!applied.ok) return await replayClaim(db, w, account, storageKind, key, publicKind) || { status: applied.reason };
  const encoded = encodeSave(current.save);
  if (!encoded) return { status: 'too-large' };
  // Port to 1.42d: the ordinary save route refuses to write while a typed Mega unlock or a daily delivery is pending
  // (server/pt-cloud.js handleSave). A server-side save write must honour the same two fences, in the same UPDATE.
  const mega = await typedMegaPendingFence(db, account), daily = await dailyDeliverySaveFence(db, account);
  if (mega.pending) return { status: 'conflict', reason: 'mega-unlock-pending', account, save: current.save, rev: current.rev };
  if (daily.pending) return { status: 'conflict', reason: 'daily-delivery-pending', account, save: current.save, rev: current.rev };
  // Recheck A: the saved line must still be the kept identity of `source`, and no id of the player (resolved now, inside
  // this UPDATE) may hold this receipt. A link that commits before this batch is seen; one after it moves a whole line.
  const source = identitySource == null ? account : identitySource, who = personIn('account_id', account);
  const update = db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ?
    WHERE account_id = ? AND rev = ? AND json_extract(save, '$.created') = ?
      AND ${daily.sql} AND ${mega.sql}
      AND substr(account_id, 1, 5) <> 'arch_' AND ${CANON_SQL} = account_id
      AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event = ? AND kind = ? AND key = ? AND ${who.sql})
      ${gate}`)
    .bind(encoded, now, account, current.rev, current.save.created, ...daily.args, ...mega.args,
      source, source, w.id, storageKind, key, ...who.args, ...gateArgs);
  const insert = db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at)
    SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1 ON CONFLICT DO NOTHING`)
    .bind(w.id, account, storageKind, key, JSON.stringify(reward), now);
  const out = await db.batch([update, insert]);
  const won = (Number(out && out[1] && out[1].meta && out[1].meta.changes) || 0) === 1;
  const fresh = await currentSave(db, account);
  if (won) return { status: 'granted', kind: publicKind, key, reward, account, save: fresh ? fresh.save : null, rev: fresh ? fresh.rev : 0 };
  const replay = await replayClaim(db, w, account, storageKind, key, publicKind);
  if (replay) return replay;
  return { status: 'conflict', account, save: fresh ? fresh.save : null, rev: fresh ? fresh.rev : 0 };
}

/* Milestone claim: threshold, reward and receipt are applied in one server batch. */
export async function claimMilestone(db, w, account, { key, pick = null, created = null } = {}, now = Date.now()) {
  if (!w) return { status: 'off' };
  const tier = SC_BOOK.find(t => String(t.tier) === String(key));
  if (!tier) return { status: 'unknown' };
  const replay = await replayClaim(db, w, account, 'milestone', String(tier.tier));
  if (replay) return replay;
  if (!scCanClaim(w, now)) return { status: 'closed' };
  const progress = await scProgress(db, w, account);
  if (progress.charge < tier.need) return { status: 'locked', charge: progress.charge, need: tier.need };
  const resolved = await resolveReward(db, w, account, tier.reward, pick);
  if (!resolved.ok) return { status: resolved.error, skins: resolved.error === 'pick' ? SC_SKINS : undefined };
  return claimOnce(db, w, account, { storageKind: 'milestone', publicKind: 'milestone', key: String(tier.tier),
    reward: resolved.reward, created, now,
    gate: 'AND EXISTS (SELECT 1 FROM event_players WHERE event = ? AND account_id = ? AND candles >= ?)',
    gateArgs: [w.id, account, tier.need] });
}

/* Place prize claim: only what awardScPrizes wrote, once, applied by the server. The #1 shiny set has no claim window
   and never expires (owner 17.11 18:54, DECISIONS.md:2302): it is granted at award time, and this route is only the
   fallback when that grant could not be written (no cloud save yet, a pending save fence). Other bands keep the window. */
export async function claimPrize(db, w, account, { id, pick = null, created = null } = {}, now = Date.now()) {
  if (!w) return { status: 'off' };
  const band = SC_PRIZES.find(p => p.id === id);
  if (!band) return { status: 'unknown' };
  const replay = await replayClaim(db, w, account, 'prize-claim', band.id, 'prize');
  if (replay) return replay;
  if (!band.reward.shinySet && !scCanClaim(w, now)) return { status: 'closed' };
  return grantPlacePrize(db, w, account, band, { pick, created, now });
}
/* One place-prize grant (b1 and the cumulative tiers): the kept identity of the frozen winner receives it. The allocation
   may sit on any id of the player (kept id, a web line left by keep=tg, an archived keep=web line); one claim receipt per
   tier exists across all of them (Recheck A). Reward + receipt are written by claimOnce in one batch. */
async function grantPlacePrize(db, w, source, band, { pick = null, created = null, now }) {
  const account = await linkedAccount(db, source);
  const replay = await replayClaim(db, w, account, 'prize-claim', band.id, 'prize');
  if (replay) {
    if (replay.account === account) return replay;
    const current = await currentSave(db, account);
    return { ...replay, account, save: current?.save || null, rev: current?.rev || 0 };
  }
  const who = personIn('account_id', account);
  const award = await db.prepare(`SELECT reward FROM event_claims WHERE event = ? AND kind = 'prize' AND key = ? AND ${who.sql} ORDER BY at, rowid LIMIT 1`)
    .bind(w.id, band.id, ...who.args).first();
  if (!award) return { status: 'locked' };
  const resolved = await resolveReward(db, w, account, stored(award), pick);
  if (!resolved.ok) return { status: resolved.error, skins: resolved.error === 'pick' ? SC_SKINS : undefined };
  return claimOnce(db, w, account, { storageKind: 'prize-claim', publicKind: 'prize', key: band.id,
    reward: resolved.reward, created, now, identitySource: source,
    gate: `AND EXISTS (SELECT 1 FROM event_claims WHERE event = ? AND kind = 'prize' AND key = ? AND ${who.sql})`,
    gateArgs: [w.id, band.id, ...who.args] });
}
/* The stored final ranking, or null. One ledger row per event (account '', kind 'prize-snapshot', key 'final'). */
const SNAPSHOT_SQL = "SELECT reward FROM event_claims WHERE event = ? AND account_id = '' AND kind = 'prize-snapshot' AND key = 'final'";
export async function scSettled(db, w) {
  if (!w) return false;
  return !!(await db.prepare(SNAPSHOT_SQL).bind(w.id).first());
}
export const SC_TOP1_MAIL = 'i18n:scFusion.mail.top1';
/* Every tier a place earns (cumulative, OWNER 20.11), in SC_PRIZES order: #1 -> b1, top10, top50, top100. */
export const tiersOfPlace = place => SC_PRIZES.filter(p => place >= p.from && place <= p.to);

/* Owner-run award after the event end (no route; INT runs it on the owner's command). Two steps, both idempotent:
   1. Freeze: the first run stores the final places (R6 board order, top SC_BOARD_SIZE) as one snapshot row. Every later
      run, a retry after a partial failure or a run after a moderation change allocates from that stored snapshot, so no
      account moves band and nobody new enters.
   2. Allocate, in ONE D1 batch: one prize row per account (kind 'prize', never a second one for an account) and, for #1,
      one mailbox notice (gifts row with an empty reward: the mail itself grants nothing) guarded by its own 'prize-mail'
      receipt. A failed batch writes no allocation and no mail.
   3. Grant #1 directly (see below). Bands 2-100 are still claimed by the player inside the claim window. */
export async function awardScPrizes(db, w, admin = 'owner', now = Date.now()) {
  if (!w) return { ok: false, error: 'off' };
  if (now < w.end) return { ok: false, error: 'not-ended' };
  let snapshot = await db.prepare(SNAPSHOT_SQL).bind(w.id).first(), reused = !!snapshot;
  if (!snapshot) {
    const rows = await scBoardRows(db, w), places = [];
    for (let i = 0; i < rows.length; i++) {
      // `band` = the highest tier of this place (kept for the snapshot format); the cumulative tiers are derived from
      // `place` below, so a snapshot stored before 1.46 allocates the same way.
      const place = i + 1, tiers = tiersOfPlace(place);
      if (tiers.length) places.push({ account: rows[i].account_id, place, band: tiers[0].id });
    }
    await db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at) VALUES (?, '', 'prize-snapshot', 'final', ?, ?)
      ON CONFLICT DO NOTHING`).bind(w.id, JSON.stringify({ places, admin, at: now }), now).run();
    snapshot = await db.prepare(SNAPSHOT_SQL).bind(w.id).first();
  }
  const frozen = stored(snapshot);
  if (!frozen || !Array.isArray(frozen.places)) return { ok: false, error: 'snapshot' };
  // 1.46 CUMULATIVE tiers: one 'prize' allocation row per (account, tier), PK(event, account_id, kind, key) makes each
  // insert exactly-once; a rerun inserts nothing. All allocations and the #1 mail go in ONE batch.
  const statements = [], planned = [], kinds = [];
  for (const { account: frozenAccount, place } of frozen.places) {
    if (typeof frozenAccount !== 'string' || !frozenAccount || !Number.isSafeInteger(place) || place < 1) continue;
    for (const band of tiersOfPlace(place)) {
      // Recheck A: the destination (kept id of the frozen winner) and the one-allocation-per-tier check over every id of
      // the player are both resolved INSIDE the insert, so an award racing a move or a second award cannot split a tier.
      const account = frozenAccount, who = personIn('account_id', frozenAccount);
      planned.push({ account, place, band: band.id });
      kinds.push('alloc');
      statements.push(db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at)
        SELECT ?, ${CANON_SQL}, 'prize', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM event_claims WHERE event = ? AND kind = 'prize' AND key = ?
          AND ${who.sql})
        ON CONFLICT DO NOTHING`)
        .bind(w.id, account, account, band.id, JSON.stringify({ ...band.reward, place, band: band.id, admin }), now, w.id, band.id, ...who.args));
      if (band.reward.shinySet) {
        kinds.push('mail', 'mail-receipt');
        statements.push(db.prepare(`INSERT INTO gifts(account_id, reward, message, from_admin, created_at)
          SELECT ${CANON_SQL}, '{}', ?, ?, ? WHERE NOT EXISTS
            (SELECT 1 FROM event_claims WHERE event = ? AND kind = 'prize-mail' AND key = ? AND ${who.sql})`)
          .bind(account, account, SC_TOP1_MAIL, w.id + ':' + band.id, now, w.id, band.id, ...who.args));
        statements.push(db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at)
          SELECT ?, ${CANON_SQL}, 'prize-mail', ?, ?, ? WHERE NOT EXISTS
            (SELECT 1 FROM event_claims WHERE event = ? AND kind = 'prize-mail' AND key = ? AND ${who.sql})
          ON CONFLICT DO NOTHING`)
          .bind(w.id, account, account, band.id, JSON.stringify({ message: SC_TOP1_MAIL }), now, w.id, band.id, ...who.args));
      }
    }
  }
  const out = statements.length ? await db.batch(statements) : [];
  const changed = k => (Number(out[k] && out[k].meta && out[k].meta.changes) || 0);
  const awarded = [];
  let mailed = 0;
  for (let k = 0, i = 0; k < kinds.length; k++) {
    if (kinds[k] === 'alloc') { if (changed(k) === 1) awarded.push(planned[i]); i++; }
    else if (kinds[k] === 'mail') mailed += changed(k);
  }
  // #1 direct grant (owner 17.11 18:54, DECISIONS.md:2302): after the allocation batch committed, the shiny set is written
  // into the #1 save through the same claimOnce batch (save CAS + 'prize-claim' receipt), so a crash between the two
  // batches leaves an allocation without a grant, never a partial grant, and the next run finishes it. A replay finds
  // the receipt and writes nothing. A grant that cannot be written now (no cloud save, a pending save fence, a lost CAS
  // three times) is reported in `pending`; rerunning the award or the fallback claim completes it later.
  const granted = [], pending = [];
  for (const p of planned) {
    const band = SC_PRIZES.find(b => b.id === p.band);
    if (!band.reward.shinySet) continue;
    if (await replayClaim(db, w, p.account, 'prize-claim', band.id, 'prize')) continue;
    let r = null;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        r = await grantPlacePrize(db, w, p.account, band, { now });
        if (r.status !== 'conflict' || r.reason) break;
      }
    } catch (e) { r = { status: 'error', error: String(e && e.message || e).slice(0, 120) }; }
    if (r.status === 'granted') granted.push(p.account);
    else if (r.status !== 'claimed' && !await replayClaim(db, w, await linkedAccount(db, p.account), 'prize-claim', band.id, 'prize'))
      pending.push({ account: p.account, band: band.id, status: r.status, ...(r.reason ? { reason: r.reason } : {}) });
  }
  return { ok: true, snapshot: reused ? 'reused' : 'stored', awarded, mailed, granted, pending, complete: pending.length === 0 };
}
