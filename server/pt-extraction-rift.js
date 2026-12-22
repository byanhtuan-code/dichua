// Extraction rift proof (SPEC-EXTRACTION-RIFT-PROOF-20261118; owner feedback 12.11 item 2: a won rift leaves ONE chest item on the
// ground, taken through the existing take path). The server is the only source of rift encounters:
//   rift-open  {runId, openId, x, y}                         -> issues one random encounter for the run (at most one open per run)
//   rift-claim {runId, encounterId, elapsedMs, kills, bossHp} -> consumes that encounter once and mints the chest pickup
//   rift-close {runId, encounterId}                          -> a lost or left rift: the encounter ends, nothing is granted
// The fight time is measured by the SERVER clock from the open, net of run pause time; the client's elapsedMs and evidence are
// only plausibility filters. The claim is ONE db.batch: (a) encounter open->won under every run fence, the fight-time bound and
// the per-run count guards, (b) the pickup, (c) the receipt (UNIQUE per account/run/encounter), (d) the stored reply; (b)-(d) are
// chained on changes()=1. The item is rolled from the run seed and the reward index, so a retry can never re-roll it.
// No ledger, currency or save write here: the chest is a pickup, its value enters the account only through take -> evac/finish.
import { json, soft, body, gameContext, dbError } from './pt-game.js';
import { EXTRACTION_EVENT, extractionRules } from './extraction-config.js';
import { ensureExtractionSchema } from './extraction-schema.js';
import { PICKUP_CAP } from './extraction-take-config.js';
import { seeded, rarityRoll, itemFor } from './pt-extraction.js';
import { extractionRiftProofEnabled, ensureExtractionRiftSchema, RIFT_PROOF_FIELDS, RIFT_PROOF_CONFIG_VERSION } from './extraction-rift-config.js';

const need = (ok, code) => { if (!ok) throw Error(code); };
const OPERATION = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const SESSION = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const ENCOUNTER = v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const UNIT = v => (Number.isFinite(v) ? Math.max(0, Math.min(999, Math.floor(v))) : -1);
const INT = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

/* Shared validation for the run-service port: exact fields, map units 0..999 (clamped; display only). */
export function riftProofPayload(op, args, sessionId) {
  const fields = RIFT_PROOF_FIELDS[op];
  need(fields && args && typeof args === 'object' && !Array.isArray(args) && Object.keys(args).every(k => fields.includes(k)), 'RIFT_FIELDS');
  need(Number.isSafeInteger(args.runId) && args.runId > 0, 'RUN_ID');
  need(SESSION(sessionId), 'SESSION');
  if (op === 'rift-open') {
    need(OPERATION(args.openId), 'OPERATION_ID');
    need(UNIT(args.x) >= 0 && UNIT(args.y) >= 0, 'RIFT_POSITION');
    return { runId: args.runId, sessionId, openId: args.openId, x: UNIT(args.x), y: UNIT(args.y) };
  }
  need(ENCOUNTER(args.encounterId), 'RIFT_ENCOUNTER');
  if (op === 'rift-close') return { runId: args.runId, sessionId, encounterId: args.encounterId };
  need(INT(args.elapsedMs, 0, 3600000) && INT(args.kills, 0, 100000) && INT(args.bossHp, 1, 1e9), 'RIFT_EVIDENCE');
  return { runId: args.runId, sessionId, encounterId: args.encounterId, elapsedMs: args.elapsedMs, kills: args.kills, bossHp: args.bossHp };
}

/* The n-th rift reward of a run (n from 1): deterministic from the run seed, deep tier, vault contents table. */
export function riftItem(seed, n, rules) {
  const rng = seeded(String(seed) + ':rift:' + n), rarity = rarityRoll(rng, 'deep');
  return { rarity, ...itemFor(rng, 'vault', rarity, 'deep', rules) };
}

// Run fence shared by every write: owner, event, session, active, before the deadline, not paused, session not closed, no death.
const FENCE = `EXISTS (SELECT 1 FROM extraction_runs WHERE id = ? AND account_id = ? AND event = ? AND session_id = ? AND status = 'active' AND expires_at >= ? AND paused_since IS NULL)
  AND NOT EXISTS (SELECT 1 FROM extraction_closed_sessions WHERE account_id = ? AND event = ? AND session_id = ?)
  AND NOT EXISTS (SELECT 1 FROM extraction_deaths WHERE account_id = ? AND event = ? AND run_id = ?)`;
const fenceArgs = (p, account, now) => [p.runId, account, EXTRACTION_EVENT, p.sessionId, now, account, EXTRACTION_EVENT, p.sessionId, account, EXTRACTION_EVENT, p.runId];
// Server fight time of an encounter: wall time since the open minus the run pause accumulated since the open.
const FIGHT_SQL = `(? - extraction_rift_encounters.opened_at - ((SELECT paused_total_ms FROM extraction_runs WHERE id = extraction_rift_encounters.run_id) - extraction_rift_encounters.paused_ms_at_open))`;
export const fightMs = (enc, run, now) => now - Number(enc.opened_at) - ((Number(run.paused_total_ms) || 0) - Number(enc.paused_ms_at_open));

async function prelude(request, env, now, cfg) {
  if (!extractionRiftProofEnabled(env)) return { error: json(503, { error: 'disabled' }) };
  if (request.method !== 'POST') return { error: json(405, { error: 'method' }) };
  const c = await gameContext(request, env, now, cfg); if (c.error) return { error: c.error };
  if (!c.account) return { error: soft('signed-out') };
  await ensureExtractionSchema(c.db); await ensureExtractionRiftSchema(c.db);
  return { db: c.db, account: c.account, b: await body(request, 4096) };
}
const storedReply = (db, key) => async repeat => {
  const row = await db.prepare('SELECT reply_json FROM extraction_ops WHERE op_key = ?').bind(key).first();
  return row ? json(200, { ...JSON.parse(row.reply_json), repeat }) : null;
};
const UNIQUE = e => /UNIQUE|PRIMARY KEY|constraint/i.test(String(e && e.message));
async function liveRun(db, account, p, now) {
  const run = await db.prepare('SELECT * FROM extraction_runs WHERE id = ? AND account_id = ? AND event = ?').bind(p.runId, account, EXTRACTION_EVENT).first();
  if (!run || run.session_id !== p.sessionId || run.status !== 'active' || now > run.expires_at) return { refusal: soft('run') };
  if (run.paused_since != null) return { refusal: soft('paused') };
  return { run };
}

export async function handleExtractionRiftOpen(request, env, { now = Date.now(), cfg = null, rules: overrides } = {}) {
  try {
    const pre = await prelude(request, env, now, cfg); if (pre.error) return pre.error;
    const { db, account, b } = pre;
    let p; try { p = riftProofPayload('rift-open', b && { runId: b.runId, openId: b.openId, x: b.x, y: b.y }, b && b.sessionId); } catch { return json(400, { error: 'rift-request' }); }
    const rules = extractionRules(overrides);
    const stored = storedReply(db, [account, p.sessionId, p.runId, 'rift-open', p.openId].join('|'));
    const prior = await stored(true); if (prior) return prior;
    const { run, refusal } = await liveRun(db, account, p, now); if (refusal) return refusal;
    const encounters = (await db.prepare('SELECT * FROM extraction_rift_encounters WHERE run_id = ?').bind(p.runId).all()).results;
    if (encounters.filter(e => e.state === 'won').length >= rules.riftRewards) return soft('rift-limit');
    const open = encounters.find(e => e.state === 'open');
    if (open && fightMs(open, run, now) <= rules.riftMaxFightMs) return soft('rift-busy');
    const netNow = now - (Number(run.paused_total_ms) || 0);
    if (encounters.some(e => netNow - (Number(e.opened_at) - Number(e.paused_ms_at_open)) < rules.riftGapMs)) return soft('rift-gap');
    const encounterId = hex(16);
    const reply = { ok: true, runId: p.runId, encounterId, openedAt: now };
    let mine = false;
    try {
      const out = await db.batch([
        // A stale open encounter (past the longest fight) expires in the same batch as the new open.
        db.prepare(`UPDATE extraction_rift_encounters SET state = 'expired' WHERE run_id = ? AND state = 'open' AND ${FIGHT_SQL} > ?`).bind(p.runId, now, rules.riftMaxFightMs),
        db.prepare(`INSERT INTO extraction_rift_encounters(run_id, encounter_id, account_id, session_id, state, opened_at, paused_ms_at_open, x, y)
          SELECT ?, ?, ?, ?, 'open', ?, r.paused_total_ms, ?, ? FROM extraction_runs r WHERE r.id = ? AND ${FENCE}
            AND NOT EXISTS (SELECT 1 FROM extraction_rift_encounters WHERE run_id = ? AND state = 'open')
            AND (SELECT COUNT(*) FROM extraction_rift_encounters WHERE run_id = ? AND state = 'won') < ?
            AND NOT EXISTS (SELECT 1 FROM extraction_rift_encounters e WHERE e.run_id = ? AND (? - r.paused_total_ms) - (e.opened_at - e.paused_ms_at_open) < ?)`)
          .bind(p.runId, encounterId, account, p.sessionId, now, p.x, p.y, p.runId, ...fenceArgs(p, account, now),
            p.runId, p.runId, rules.riftRewards, p.runId, now, rules.riftGapMs),
        db.prepare(`INSERT INTO extraction_ops(op_key, account_id, run_id, session_id, action, payload_hash, reply_json, nonce, created_at)
          SELECT ?, ?, ?, ?, 'rift-open', '', ?, '', ? WHERE changes() = 1`).bind([account, p.sessionId, p.runId, 'rift-open', p.openId].join('|'), account, p.runId, p.sessionId, JSON.stringify(reply), now)
      ]);
      mine = Number(out && out[2] && out[2].meta && out[2].meta.changes) === 1;
    } catch (e) {
      if (UNIQUE(e)) { const again = await stored(true); if (again) return again; return soft('rift-busy'); }
      throw e;
    }
    return (await stored(!mine)) || soft('rift-refused');
  } catch (e) { return dbError(e); }
}

export async function handleExtractionRiftClaim(request, env, { now = Date.now(), cfg = null, rules: overrides } = {}) {
  try {
    const pre = await prelude(request, env, now, cfg); if (pre.error) return pre.error;
    const { db, account, b } = pre;
    let p; try { p = riftProofPayload('rift-claim', b && { runId: b.runId, encounterId: b.encounterId, elapsedMs: b.elapsedMs, kills: b.kills, bossHp: b.bossHp }, b && b.sessionId); } catch { return json(400, { error: 'rift-request' }); }
    const rules = extractionRules(overrides);
    // The key is the SERVER encounter id: a new client operation id cannot buy a second chest.
    const key = [account, p.sessionId, p.runId, 'rift-claim', p.encounterId].join('|');
    const stored = storedReply(db, key);
    const prior = await stored(true); if (prior) return prior;
    const { run, refusal } = await liveRun(db, account, p, now); if (refusal) return refusal;
    const enc = await db.prepare('SELECT * FROM extraction_rift_encounters WHERE run_id = ? AND encounter_id = ? AND account_id = ?').bind(p.runId, p.encounterId, account).first();
    if (!enc || enc.session_id !== p.sessionId || enc.state === 'won') return soft('rift-encounter');
    if (enc.state !== 'open') return soft('rift-' + enc.state);
    const fight = fightMs(enc, run, now);
    if (fight > rules.riftMaxFightMs) {
      await db.prepare(`UPDATE extraction_rift_encounters SET state = 'expired' WHERE run_id = ? AND encounter_id = ? AND state = 'open'`).bind(p.runId, p.encounterId).run();
      return soft('rift-expired');
    }
    if (fight < rules.riftMinFightMs) return soft('rift-early');
    if (p.elapsedMs > fight + rules.riftSkewMs) return soft('rift-elapsed');
    if (p.kills > Math.floor(fight / rules.riftMinKillMs)) return soft('rift-evidence');
    const counts = await db.prepare("SELECT (SELECT COUNT(*) FROM extraction_pickups WHERE run_id = ? AND source = 'rift') AS n, (SELECT COUNT(*) FROM extraction_pickups WHERE run_id = ?) AS total").bind(p.runId, p.runId).first();
    const done = Number(counts.n), total = Number(counts.total), n = done + 1;
    if (n > rules.riftRewards) return soft('rift-limit');
    if (total >= PICKUP_CAP) return soft('pickup-cap');
    const item = riftItem(run.seed, n, rules), pickupId = 'g' + (total + 1), nonce = hex(16);
    const reply = { ok: true, runId: p.runId, encounterId: p.encounterId, pickupId, rift: n, itemKey: item.itemKey, rarity: item.rarity };
    let mine = false;
    try {
      const out = await db.batch([
        db.prepare(`UPDATE extraction_rift_encounters SET state = 'won', won_at = ? WHERE run_id = ? AND encounter_id = ? AND account_id = ? AND session_id = ? AND state = 'open'
            AND ${FENCE} AND ${FIGHT_SQL} BETWEEN ? AND ?
            AND (SELECT COUNT(*) FROM extraction_pickups WHERE run_id = ? AND source = 'rift') = ? AND ? < ?
            AND (SELECT COUNT(*) FROM extraction_pickups WHERE run_id = ?) = ? AND ? < ?`)
          .bind(now, p.runId, p.encounterId, account, p.sessionId, ...fenceArgs(p, account, now), now, rules.riftMinFightMs, rules.riftMaxFightMs,
            p.runId, done, done, rules.riftRewards, p.runId, total, total, PICKUP_CAP),
        db.prepare(`INSERT INTO extraction_pickups(run_id, pickup_id, account_id, tier, x, y, value, item_key, rarity, source, src_box_id, state, created_at)
          SELECT ?, ?, ?, 'deep', ?, ?, ?, ?, ?, 'rift', '', 'ground', ? WHERE changes() = 1`)
          .bind(p.runId, pickupId, account, enc.x, enc.y, item.value, item.itemKey, item.rarity, now),
        db.prepare(`INSERT INTO extraction_rift_receipts(account_id, run_id, encounter_id, pickup_id, nonce, fight_ms, config_version, created_at)
          SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`).bind(account, p.runId, p.encounterId, pickupId, nonce, fight, RIFT_PROOF_CONFIG_VERSION, now),
        db.prepare(`INSERT INTO extraction_ops(op_key, account_id, run_id, session_id, action, payload_hash, reply_json, nonce, created_at)
          SELECT ?, ?, ?, ?, 'rift-claim', '', ?, ?, ? WHERE changes() = 1`).bind(key, account, p.runId, p.sessionId, JSON.stringify(reply), nonce, now)
      ]);
      mine = Number(out && out[3] && out[3].meta && out[3].meta.changes) === 1;
    } catch (e) {
      if (UNIQUE(e)) { const again = await stored(true); if (again) return again; return soft('rift-refused'); }
      throw e;
    }
    return (await stored(!mine)) || soft('rift-refused');
  } catch (e) { return dbError(e); }
}

export async function handleExtractionRiftClose(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    const pre = await prelude(request, env, now, cfg); if (pre.error) return pre.error;
    const { db, account, b } = pre;
    let p; try { p = riftProofPayload('rift-close', b && { runId: b.runId, encounterId: b.encounterId }, b && b.sessionId); } catch { return json(400, { error: 'rift-request' }); }
    await db.prepare(`UPDATE extraction_rift_encounters SET state = 'lost' WHERE run_id = ? AND encounter_id = ? AND account_id = ? AND session_id = ? AND state = 'open'`)
      .bind(p.runId, p.encounterId, account, p.sessionId).run();
    const enc = await db.prepare('SELECT state, session_id FROM extraction_rift_encounters WHERE run_id = ? AND encounter_id = ? AND account_id = ?').bind(p.runId, p.encounterId, account).first();
    if (!enc || enc.session_id !== p.sessionId) return soft('rift-encounter');
    return json(200, { ok: true, runId: p.runId, encounterId: p.encounterId, state: enc.state });
  } catch (e) { return dbError(e); }
}
