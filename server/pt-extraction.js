// Extraction (Amber Ebb) server core: one place for the run, the boxes, the evacuation and finish receipt, the daily
// market and the spare-copy exchange. Everything that grants Shards or items is decided here; the client only names an
// account action (runId, boxId, window, slot, idem) and never sends value, rarity, price or a score.
// The mode is off unless EXTRACTION_ENABLED=true: every route answers 503 disabled and no table is created.
// Writes are conditional UPDATE/INSERT statements bound to one db.batch, so a repeat or a second tab cannot pay twice.
// GET state is read-only: it never creates the schema and never closes a run (POST start/abandon does that).
import { json, soft, body, gameContext, playerRow, dbError, dayOf, MAX_DEX, BOARD_TTL, originOf } from './pt-game.js';
import { MAX_SAVE_BYTES } from './pt-cloud.js';
import { finishStates } from './extraction-move-config.js';
import { extractionTakeEnabled, PICKUP_CAP } from './extraction-take-config.js';
import { linkedOut } from './public-ranking.js';
import { plausibleExtraction } from './plausible.js';
import { SHORE_START_SQL, isShoreRun, shoreEnabled, shoreRequested, extractionPayoutEnabled, extractionEnabled, extractionWindow, extractionPhase, extractionRules, windowBounds, runPhase, EXTRACTION_EVENT, EXTRACTION_RULES_VERSION, EXTRACTION_DRAFT } from './extraction-config.js';
import { EXTRACTION_SCHEMA, EXTRACTION_TABLES, ensureExtractionSchema } from './extraction-schema.js';
import { lostStatements, shoreReceipt, STREAK_SQL } from './pt-extraction-terminal.js';
import { copiesOf, starsOf, protectedSpecies, rarityOf, isLegendary, shardsFor } from './extraction-save.js';
import { earnCeiling, RATES as ECONOMY_RATES, BURST as ECONOMY_BURST, MARGIN as ECONOMY_MARGIN } from './pt-economy.js';
import { extractionPrepEnabled, extractionStorageEnabled } from './extraction-hub-config.js';
import { prepareLoadout, replayClosedStart } from './extraction-loadout.js';

export { EXTRACTION_SCHEMA, EXTRACTION_TABLES, ensureExtractionSchema };
export { EXTRACTION_EVENT, EXTRACTION_RULES_VERSION, EXTRACTION_DRAFT, extractionWindow, extractionPhase, extractionEnabled };

const DAY = 86400000;
const RUN_ID = v => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const SESSION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{0,64}$/.test(v) ? v : '');
const IDEM = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(v) ? v : '');
const receiptOf = row => { try { return row && row.finish_receipt ? JSON.parse(row.finish_receipt) : null; } catch { return null; } };
const gotEntry = e => (e && typeof e === 'object' ? (Number.isFinite(e.got) ? Math.min(999, Math.max(0, e.got)) : 1) : 0);
const sumGot = box => (box && typeof box === 'object' && !Array.isArray(box) ? Object.values(box).reduce((n, e) => n + gotEntry(e), 0) : 0);

/* A small deterministic PRNG (mulberry32) for the seed-derived layout and loot. The server owns the seed. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rng, list) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

/* FNV-1a over a short key, for a per-account/per-day market seed. */
function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

const DEPTH_WEIGHTS = Object.freeze({ shore: [60, 25, 10, 4, 1], shallows: [40, 30, 18, 9, 3], deep: [20, 28, 28, 18, 6] });
const CATEGORIES = Object.freeze({
  crate: [[70, 'salvage'], [20, 'gear'], [8, 'consumable'], [2, 'key']],
  vault: [[40, 'gear'], [35, 'consumable'], [25, 'key']],
  supply: [[100, 'consumable']],
  shard: [[100, 'shard']]
});
const GEAR = Object.freeze(['tool', 'boots', 'charm', 'lantern']);
const CONSUMABLES = Object.freeze(['ration', 'tonic', 'flare']);

export function rarityRoll(rng, tier) {
  const weights = DEPTH_WEIGHTS[tier] || DEPTH_WEIGHTS.shore;
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < weights.length; i++) { roll -= weights[i]; if (roll < 0) return i + 1; }
  return 1;
}

function categoryRoll(rng, type) {
  const table = CATEGORIES[type];
  let roll = rng() * 100;
  for (const [weight, category] of table) { roll -= weight; if (roll < 0) return category; }
  return table[table.length - 1][1];
}

export function itemFor(rng, type, rarity, tier, rules) {
  const category = categoryRoll(rng, type);
  if (category === 'salvage') return { category, itemKey: `salvage-${rarity}`, value: Math.floor(rules.itemValue[rarity] * 0.4 * rules.depth[tier]) };
  if (category === 'key') return { category, itemKey: `key-vault-${rarity}`, value: Math.floor(rules.itemValue[rarity] * 0.2 * rules.depth[tier]) };
  if (category === 'shard') return { category, itemKey: `shard-cache-${rarity}`, value: Math.floor(rules.itemValue[rarity] * rules.depth[tier]) };
  if (category === 'gear') return { category, itemKey: `gear-${pick(rng, GEAR)}-${rarity}`, value: Math.floor(rules.itemValue[rarity] * rules.depth[tier]) };
  return { category, itemKey: `consumable-${pick(rng, CONSUMABLES)}-${rarity}`, value: Math.floor(rules.itemValue[rarity] * rules.depth[tier]) };
}

const tierOf = x => (x < 250 ? 'shore' : x < 600 ? 'shallows' : 'deep');

/* The DRAFT per-run layout: 24 crates, 4 vaults, 6 supply caches and 3 shard nodes. Coordinates are 0..1000 in map
   units; vaults are always placed in the deep ring. Loot is rolled once from the seed and stored, never sent before open. */
export function boxPlan(seed, rules = EXTRACTION_DRAFT, shore = false) {
  const rng = seeded(seed);
  const types = [];
  for (const type of ['crate', 'vault', 'supply', 'shard']) for (let i = 0; i < rules.boxes[type]; i++) types.push(type);
  const boxes = [];
  let cursor = 0;
  for (const type of ['vault', 'crate', 'supply', 'shard']) {
    const count = types.filter(x => x === type).length;
    for (let i = 0; i < count; i++) {
      const x = type === 'vault' ? 620 + Math.floor(rng() * 360) : Math.floor(20 + rng() * 940);
      const y = Math.floor(20 + rng() * 960);
      const tier = tierOf(x);
      const rarity = rarityRoll(rng, tier);
      const item = itemFor(rng, type, rarity, tier, rules);
      boxes.push({ id: 'b' + (++cursor), type, tier, x, y, rarity, itemKey: item.itemKey, value: item.value,
        requiresKey: type === 'vault' ? 1 : 0 });
    }
  }
  if (shore) {
    // Two tiles east of the landing pad. Native placement chooses a connected floor cell.
    const crate = boxes.find(box => box.type === 'crate');
    Object.assign(crate, { x: 531, y: 500, tier: 'shore', rarity: 1, itemKey: 'gear-boots-1', value: rules.itemValue[1] });
    // Keep the short approach from spawn clear of other chests and their interaction circles.
    for (const box of boxes) {
      if (box !== crate && Math.hypot(box.x - 500, box.y - 500) < 64) box.y += 128;
    }
  }
  return boxes;
}

function publicRules(rules) {
  return { version: EXTRACTION_RULES_VERSION, draft: true, runMs: rules.runMs, windows: rules.windows,
    holdMs: rules.holdMs, nightHoldMs: rules.nightHoldMs, backpack: rules.backpack,
    track: rules.track, ach: rules.ach, prizes: rules.prizes,
    market: { offers: rules.market.offers, refreshPrice: rules.market.refreshPrice, refreshMax: rules.market.refreshMax },
    dupes: { rates: rules.dupes.rates, shiny: rules.dupes.shiny, star: rules.dupes.star, qtyPerDeal: rules.dupes.qtyPerDeal,
      perDay: rules.dupes.perDay, perEvent: rules.dupes.perEvent } };
}

function publicState(window, now, rules) {
  const phase = extractionPhase(window, now);
  return { ok: true, id: EXTRACTION_EVENT, v: EXTRACTION_RULES_VERSION, phase, now,
    start: window ? window.start : null, end: window ? window.end : null, claimUntil: window ? window.claimUntil : null,
    rules: publicRules(rules) };
}

function dayBounds(now) {
  const s = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  return [s, s + DAY];
}

export async function balanceOf(db, account) {
  try {
    const row = await db.prepare("SELECT COALESCE(SUM(delta),0) AS n FROM extraction_ledger WHERE account_id = ? AND event = ?").bind(account, EXTRACTION_EVENT).first();
    return Number(row && row.n) || 0;
  } catch { return 0; }
}

async function progressOf(db, account) {
  try { return await db.prepare('SELECT * FROM extraction_players WHERE account_id = ? AND event = ?').bind(account, EXTRACTION_EVENT).first(); }
  catch { return null; }
}

async function activeOf(db, account) {
  try { return await db.prepare("SELECT id, started_at, expires_at, session_id FROM extraction_runs WHERE account_id = ? AND event = ? AND status = 'active' ORDER BY id DESC LIMIT 1").bind(account, EXTRACTION_EVENT).first(); }
  catch { return null; }
}

async function runOf(db, account, runId) {
  return db.prepare('SELECT * FROM extraction_runs WHERE id = ? AND account_id = ? AND event = ?').bind(runId, account, EXTRACTION_EVENT).first();
}

/* ---------- state ---------- */
/* GET /api/extraction/state: window, numbers and the caller's balance/active run. Read-only: no schema creation,
   no run closing, no market generation. */
export async function handleExtractionState(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const w = extractionWindow(env, given), rules = extractionRules(overrides), pub = publicState(w, now, rules);
    if (new URL(request.url).searchParams.get('me') !== '1') return json(200, pub, { 'Cache-Control': 'no-store' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    if (!c.account) return json(200, { ...pub, signedIn: false });
    const { db, account } = c;
    const active = await activeOf(db, account), p = await progressOf(db, account);
    return json(200, { ...pub, signedIn: true, me: {
      balance: await balanceOf(db, account),
      earned: p ? p.earned : 0, runs: p ? p.runs : 0, evacs: p ? p.evacs : 0,
      active: active ? { runId: active.id, startedAt: active.started_at, expiresAt: active.expires_at,
        windows: rules.windows.map(x => windowBounds(active.started_at, x.n, rules)) } : null
    } });
  } catch (e) { return dbError(e); }
}

/* ---------- start ---------- */
/* Closed window, PREP ON: authenticate, read the body and look up a stored versioned-start receipt; null -> the caller answers 'closed'. */
async function closedStartReplay(request, env, now, cfg) {
  const c = await gameContext(request, env, now, cfg); if (c.error || !c.account) return null;
  const b = await body(request, 4096); if (!b || typeof b !== 'object') return null;
  return replayClosedStart(c.db, { account: c.account, sessionId: SESSION(b.sessionId), body: b });
}
/* POST /api/extraction/start {sessionId}: close the previous active run, enforce 1/20 s and 8/day in the same batch,
   insert the run and its seed-derived boxes. The answer lists the boxes without value or item_key. */
export async function handleExtractionStart(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const w = extractionWindow(env, given);
    // 1.46 S1 (PREP ON only): a committed versioned start answers its stored receipt even after the window closed (read-only).
    const shore = shoreEnabled(env);
    if (!shore && (shoreRequested(env) || extractionPhase(w, now) !== 'live')) return (extractionPrepEnabled(env) && await closedStartReplay(request, env, now, cfg)) || soft('closed');
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return soft('signed-out');
    if (!(await playerRow(db, account))) return soft('no-nick');
    await ensureExtractionSchema(db);
    const rules = extractionRules(overrides);
    const b = await body(request, 4096); if (b === null) return json(400, { error: 'bad-body' });
    const sessionId = SESSION(b.sessionId);
    if (b.route !== undefined && b.route !== 'shore') return soft('closed');
    if (b.route === 'shore' && !shore) {
      return (extractionPrepEnabled(env) && await replayClosedStart(db,{account,sessionId,body:b})) || soft('closed');
    }
    // 1.46 S1 gear on start (extraction-loadout.js): only while EXTRACTION_PREP_ENABLED; OFF, the body's other fields are ignored as before.
    const prep = extractionPrepEnabled(env) ? await prepareLoadout(db, { account, sessionId, body: b, now }) : null;
    if (prep && prep.out) return prep.out;
    const gear = prep && !prep.legacy ? prep : null;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
    const nonce = crypto.randomUUID().replace(/-/g, '');
    const closeNonce = crypto.randomUUID().replace(/-/g, '');
    const [from, to] = dayBounds(now);
    const expiresAt = now + rules.runMs;
    const plan = boxPlan(seed, rules, shore);
    // A pause shifts started_at and expires_at by the same duration. Charge the
    // shore quota to the original UTC start day even after a midnight resume.
    const quotaStart = shore ? SHORE_START_SQL : 'started_at';
    const stats = shore ? { route: 'shore', firstCrate: plan.find(b => b.type === 'crate').id, brought: gear?.loadout || [] } : {};
    // Shore can run with only the shipped core and storage schemas. If replacing a
    // seasonal run, preserve its loss progress wherever the seasonal table exists.
    const countPriorLoss = extractionPayoutEnabled(env) && (!shore ||
      !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='extraction_players'").first());
    const closing = [
      // The implicit close of a still-active earlier run: its own nonce (closeNonce, not the new run's) gates the pocket copy and
      // the loss counters, so only the start that really closed a run copies, and a start that closed nothing copies nothing.
      ...lostStatements(db, { account, nonce: closeNonce, now, withWindow: false, payout: countPriorLoss,
        where: `account_id = ? AND event = ? AND status = 'active'
          AND NOT EXISTS (SELECT 1 FROM extraction_closed_sessions WHERE account_id = extraction_runs.account_id AND event = extraction_runs.event AND session_id = ?)
          AND NOT EXISTS (SELECT 1 FROM extraction_runs WHERE account_id = ? AND event = ? AND ${quotaStart} > ?)
          AND (SELECT COUNT(*) FROM extraction_runs WHERE account_id = ? AND event = ? AND ${quotaStart} >= ? AND ${quotaStart} < ?) < ?${gear ? gear.chainSql : ''}`,
        bind: [account, EXTRACTION_EVENT, sessionId, account, EXTRACTION_EVENT, now - rules.startGapMs, account, EXTRACTION_EVENT, from, to, rules.runsPerDay, ...(gear ? gear.chainBind(nonce) : [])] })
    ];
    // Versioned start (PREP ON): the operation claim goes first and carries the same start limits as the run INSERT.
    const claim = gear ? [gear.claim(nonce, `NOT EXISTS (SELECT 1 FROM extraction_closed_sessions WHERE account_id = ? AND event = ? AND session_id = ?)
          AND NOT EXISTS (SELECT 1 FROM extraction_runs WHERE account_id = ? AND event = ? AND ${quotaStart} > ?)
          AND (SELECT COUNT(*) FROM extraction_runs WHERE account_id = ? AND event = ? AND ${quotaStart} >= ? AND ${quotaStart} < ?) < ?`,
      [account, EXTRACTION_EVENT, sessionId, account, EXTRACTION_EVENT, now - rules.startGapMs, account, EXTRACTION_EVENT, from, to, rules.runsPerDay])] : [];
    const closeCount = claim.length + closing.length;
    const statements = [
      ...claim,
      ...closing,
      db.prepare(`INSERT INTO extraction_runs(event, account_id, session_id, seed, started_at, expires_at, status, stats_json, nonce)
        SELECT ?, ?, ?, ?, ?, ?, 'active', ?, ? WHERE
          NOT EXISTS (SELECT 1 FROM extraction_closed_sessions WHERE account_id = ? AND event = ? AND session_id = ?)
          AND NOT EXISTS (SELECT 1 FROM extraction_runs WHERE account_id = ? AND event = ? AND ${quotaStart} > ?)
          AND (SELECT COUNT(*) FROM extraction_runs WHERE account_id = ? AND event = ? AND ${quotaStart} >= ? AND ${quotaStart} < ?) < ?${gear ? gear.chainSql : ''}`)
        .bind(EXTRACTION_EVENT, account, sessionId, seed, now, expiresAt, JSON.stringify(stats), nonce,
          account, EXTRACTION_EVENT, sessionId, account, EXTRACTION_EVENT, now - rules.startGapMs, account, EXTRACTION_EVENT, from, to, rules.runsPerDay, ...(gear ? gear.chainBind(nonce) : []))
    ];
    for (const box of plan) {
      statements.push(db.prepare(`INSERT INTO extraction_boxes(run_id, box_id, tier, x, y, value, item_key, rarity, state, requires_key)
        SELECT id, ?, ?, ?, ?, ?, ?, ?, 'sealed', ? FROM extraction_runs WHERE account_id = ? AND event = ? AND nonce = ? AND status = 'active'`)
        .bind(box.id, box.tier, box.x, box.y, box.value, box.itemKey, box.rarity, box.requiresKey, account, EXTRACTION_EVENT, nonce));
    }
    if (gear) statements.push(...gear.statements(nonce));
    const out = await db.batch(statements);
    const created = out[closeCount]; if (!created || !created.meta || Number(created.meta.changes) !== 1) return (gear && await gear.after()) || soft('too-often');
    const run = await db.prepare('SELECT id FROM extraction_runs WHERE account_id = ? AND event = ? AND nonce = ?').bind(account, EXTRACTION_EVENT, nonce).first();
    if (!run) return soft('too-often');
    return json(200, { ok: true, runId: run.id, seed, startedAt: now, expiresAt, stats,
      windows: rules.windows.map(x => windowBounds(now, x.n, rules)),
      boxes: plan.map(x => ({ id: x.id, tier: x.tier, x: x.x, y: x.y, requires_key: x.requiresKey, boxType: x.type })),
      ...(prep ? { loadout: gear ? gear.loadout : [], repeat: false, ...(gear ? { operationId: gear.operationId } : {}) } : {}) });
  } catch (e) { return dbError(e); }
}

/* ---------- open ---------- */
/* POST /api/extraction/open {runId, boxId, keyItemId?}: the item is precomputed on start; this reveals it, moves the box to
   carried and spends a vault key in the same batch. A repeat returns the same item. Full backpack/carried count is capped. */
export const EXTRACTION_CLOSE_ABI = 'session-close-v1';
export const EXTRACTION_OPEN_ABI = 'key-operation-v1';
export function publicExtractionBoxType(run, box, rules = EXTRACTION_DRAFT) {
  const planned = boxPlan(run.seed, rules, isShoreRun(run)).find(b => b.id === (box.box_id || box.id));
  if (!planned || planned.x !== box.x || planned.y !== box.y || Number(planned.requiresKey) !== Number(box.requires_key ?? box.requiresKey)) throw Error('BOX_PLAN_IDENTITY');
  return planned.type;
}

/* Atomic open is an exclusive replacement for the legacy timestamp-linked spend, not a second endpoint.
   Every statement belongs to ONE native db.batch. Unique operation/box/key claims + proof CHECK fence partial commits. */
export async function handleExtractionOpen(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
 try {
  if (!extractionEnabled(env)) return json(503, {error:'disabled'});
  if (request.method !== 'POST') return json(405, {error:'method'});
  const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
  const {db,account} = c; if (!account) return soft('signed-out');
  await ensureExtractionSchema(db);
  const b = await body(request,4096); if (!b || Object.keys(b).some(k=>!['runId','boxId','keyItemId','opId','sessionId'].includes(k))) return json(400,{error:'bad-body'});
  const runId=RUN_ID(b.runId),boxId=typeof b.boxId==='string'&&/^b\d{1,3}$/.test(b.boxId)?b.boxId:'';
  const opId=b.opId===undefined?'open-'+boxId:b.opId;
  if(!runId||!boxId||typeof opId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(opId))return json(400,{error:'bad-operation'});
  const run=await runOf(db,account,runId);if(!run)return soft('run');
  if(typeof b.sessionId!=='string'||b.sessionId!==run.session_id)return soft('session');
  if(await db.prepare('SELECT 1 FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?').bind(account,EXTRACTION_EVENT,runId).first())return soft('dead');
  const first=await db.prepare('SELECT * FROM extraction_boxes WHERE run_id=? AND box_id=?').bind(runId,boxId).first();if(!first)return soft('box');
  const rules=extractionRules(overrides),boxType=publicExtractionBoxType(run,first,rules);
  const keyId=first.requires_key?b.keyItemId:null;
  if(first.requires_key&&(!Number.isSafeInteger(keyId)||keyId<=0)||!first.requires_key&&b.keyItemId!==undefined)return soft('key');
  const payload=JSON.stringify({operation:'open',runId,sessionId:run.session_id,boxId,keyItemId:keyId});
  const operation=()=>db.prepare('SELECT * FROM extraction_open_operations WHERE account_id=? AND event=? AND run_id=? AND op_id=?').bind(account,EXTRACTION_EVENT,runId,opId).first();
  const respond=(op,repeat)=>{if(op.payload!==payload)return soft('op-conflict');if(!op.receipt)throw Error('OPERATION_NOT_COMMITTED');const receipt=JSON.parse(op.receipt);return json(200,{ok:true,boxId,boxType:op.box_type,itemKey:receipt.itemKey,rarity:receipt.rarity,value:receipt.value,requiresKey:!!op.key_item_id,opened:!repeat,repeat,operation:receipt});};
  const prior=await operation();if(prior)return respond(prior,true);
  if(first.state!=='sealed'||first.opened_at!==null)return soft('opened');
  if(run.status!=='active')return soft('run');if(now>run.expires_at)return soft('expired');
  const nonce=crypto.randomUUID().replace(/-/g,'');
  const statements=[
   db.prepare(`INSERT INTO extraction_open_operations(account_id,event,run_id,session_id,op_id,payload,nonce,box_id,box_type,key_item_id,key_item_key,committed_at,revision)
    SELECT ?,?,?,?,?,?,?,?,?,?,(SELECT item_key FROM extraction_items WHERE id=? AND account_id=?),?,COALESCE((SELECT MAX(revision) FROM extraction_open_operations WHERE run_id=?),0)+1
    WHERE EXISTS(SELECT 1 FROM extraction_runs WHERE id=? AND account_id=? AND event=? AND session_id=? AND seed=? AND status='active' AND expires_at>=?)
    AND NOT EXISTS(SELECT 1 FROM extraction_closed_sessions WHERE account_id=? AND event=? AND session_id=?)
    AND EXISTS(SELECT 1 FROM extraction_boxes WHERE run_id=? AND box_id=? AND state='sealed' AND opened_at IS NULL AND x=? AND y=? AND requires_key=?)
    AND (? IS NULL OR EXISTS(SELECT 1 FROM extraction_items WHERE id=? AND account_id=? AND event=? AND item_key LIKE 'key-%' AND state='stored'))
    AND (SELECT COUNT(*) FROM extraction_boxes WHERE run_id=? AND state='carried')<?
    AND ?-COALESCE((SELECT MAX(opened_at) FROM extraction_boxes WHERE run_id=?),0)>=?
    ON CONFLICT DO NOTHING`).bind(account,EXTRACTION_EVENT,runId,run.session_id,opId,payload,nonce,boxId,boxType,keyId,keyId,account,now,runId,
      runId,account,EXTRACTION_EVENT,run.session_id,run.seed,now,account,EXTRACTION_EVENT,run.session_id,runId,boxId,first.x,first.y,first.requires_key,keyId,keyId,account,EXTRACTION_EVENT,runId,rules.backpack,now,runId,rules.boxGapMs),
   db.prepare(`UPDATE extraction_boxes SET state='carried',opened_at=?,key_used=CASE WHEN requires_key=1 THEN 1 ELSE key_used END
    WHERE run_id=? AND box_id=? AND state='sealed' AND opened_at IS NULL
    AND EXISTS(SELECT 1 FROM extraction_open_operations WHERE nonce=?)`).bind(now,runId,boxId,nonce),
   // Red night hook (SPEC v3.7): a box opened during the phase gets its value scaled before the receipt is written, so the receipt, the run view
   // and the finish value all agree. The phase is derived from the server clock and the run row (extraction-config.js runPhase); the multiplier is
   // a DRAFT placeholder (x1.0 = no statement is added at all), AWAITING OWNER. Each box opens once, so re-opening cannot reach it.
   ...(!isShoreRun(run)&&runPhase(run,now,rules)==='red'&&rules.redNight.lootMultiplierPermille!==1000?[db.prepare(`UPDATE extraction_boxes SET value=CAST(value*?/1000 AS INTEGER)
    WHERE run_id=? AND box_id=? AND state='carried' AND opened_at=? AND EXISTS(SELECT 1 FROM extraction_open_operations WHERE nonce=?)`).bind(rules.redNight.lootMultiplierPermille,runId,boxId,now,nonce)]:[]),
   db.prepare(`UPDATE extraction_items SET state='used' WHERE id=? AND account_id=? AND event=? AND item_key LIKE 'key-%' AND state='stored'
    AND EXISTS(SELECT 1 FROM extraction_open_operations o JOIN extraction_boxes b ON b.run_id=o.run_id AND b.box_id=o.box_id
      WHERE o.nonce=? AND o.key_item_id=extraction_items.id AND b.state='carried' AND b.opened_at=o.committed_at AND b.key_used=1)`).bind(keyId,account,EXTRACTION_EVENT,nonce),
   db.prepare(`UPDATE extraction_open_operations SET proof=CASE WHEN
    EXISTS(SELECT 1 FROM extraction_boxes b WHERE b.run_id=extraction_open_operations.run_id AND b.box_id=extraction_open_operations.box_id AND b.state='carried' AND b.opened_at=extraction_open_operations.committed_at)
    AND (key_item_id IS NULL OR EXISTS(SELECT 1 FROM extraction_items k WHERE k.id=key_item_id AND k.account_id=extraction_open_operations.account_id AND k.event=extraction_open_operations.event AND k.state='used')) THEN 1 ELSE 0 END,
    receipt=(SELECT json_object('operationId',op_id,'eventId','extraction-open:'||nonce,'kind','container.openCommitted','accountId',account_id,'sessionId',session_id,'runId',extraction_open_operations.run_id,
     'boxId',extraction_open_operations.box_id,'boxType',box_type,'itemKey',b.item_key,'rarity',b.rarity,'value',b.value,'from','sealed','to','carried','committedAt',committed_at,'revision',revision,
     'keyUse',CASE WHEN key_item_id IS NULL THEN json('null') ELSE json_object('eventId','extraction-key:'||nonce,'kind','key.usedCommitted','itemId',key_item_id,'itemKey',key_item_key,'from','stored','to','used') END)
     FROM extraction_boxes b WHERE b.run_id=extraction_open_operations.run_id AND b.box_id=extraction_open_operations.box_id)
    WHERE nonce=?`).bind(nonce)
  ];
  await db.batch(statements);
  const committed=await operation();if(committed)return respond(committed,committed.nonce!==nonce);
  if((await runOf(db,account,runId))?.status!=='active')return soft('run');
  if(first.requires_key){const k=await db.prepare("SELECT 1 FROM extraction_items WHERE id=? AND account_id=? AND event=? AND state='stored' AND item_key LIKE 'key-%'").bind(keyId,account,EXTRACTION_EVENT).first();if(!k)return soft('key');}
  const used=await db.prepare('SELECT 1 FROM extraction_open_operations WHERE run_id=? AND box_id=?').bind(runId,boxId).first();if(used)return soft('opened');
  const count=await db.prepare("SELECT COUNT(*) n FROM extraction_boxes WHERE run_id=? AND state='carried'").bind(runId).first();if(count.n>=rules.backpack)return soft('full');
  return soft('pace-or-refused');
 } catch(e){return dbError(e);}
}

/* ---------- stand start / evac ---------- */
/* POST /api/extraction/stand-start (alias /evac) {runId, window}: the server records the moment the player entered the
   evacuation circle, only inside that run's window. finish checks the real hold against this record. */
export async function handleExtractionStandStart(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return soft('signed-out');
    await ensureExtractionSchema(db);
    const b = await body(request, 4096); if (b === null) return json(400, { error: 'bad-body' });
    const runId = RUN_ID(b.runId), n = Number(b.window);
    if (!runId || !Number.isSafeInteger(n) || n < 1 || n > 5) return json(400, { error: 'bad-window' });
    const rules = extractionRules(overrides);
    const run = await runOf(db, account, runId);
    if (!run) return soft('run');
    if (run.status !== 'active') return soft('finished');
    if (now > run.expires_at) return soft('expired');
    const w = windowBounds(run.started_at, n, rules);
    if (!w || now < w.startMs || now > w.endMs) return soft('window');
    // A new circle entry is allowed in the same window (a new timer) and in a later window (the player was pushed out
    // or lost the connection and tries again). Only the latest entry counts for finish; going back to an earlier window
    // is refused. Exactly-once lives in the finish status/nonce, not here.
    const storedWindow = Number(run.evac_window) || 0;
    if (storedWindow > n) return soft('window');
    const holdMs = n === 5 ? rules.nightHoldMs : rules.holdMs;
    const out = await db.prepare(`UPDATE extraction_runs SET evac_started_at = ?, evac_window = ?
      WHERE id = ? AND account_id = ? AND event = ? AND status = 'active' AND evac_window <= ?`).bind(now, n, runId, account, EXTRACTION_EVENT, n).run();
    if (Number(out && out.meta && out.meta.changes) === 1) return json(200, { ok: true, runId, window: n, startedAt: now, holdMs, windowEnd: w.endMs });
    const fresh = await runOf(db, account, runId);
    if (fresh && fresh.status !== 'active') return soft('finished');
    return soft('window');
  } catch (e) { return dbError(e); }
}
export const handleExtractionEvac = handleExtractionStandStart;

/* ---------- finish ---------- */
/* POST /api/extraction/finish {runId, window}: one batch closes the run, computes value from carried boxes in the same
   UPDATE, writes the receipt, and pays the ledger and progress only for a clean run. A repeat returns the same receipt. */
export async function handleExtractionFinish(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return soft('signed-out');
    await ensureExtractionSchema(db);
    const b = await body(request, 4096); if (b === null) return json(400, { error: 'bad-body' });
    const runId = RUN_ID(b.runId), n = Number(b.window);
    if (!runId || !Number.isSafeInteger(n) || n < 1 || n > 5) return json(400, { error: 'bad-window' });
    const rules = extractionRules(overrides);
    const run = await runOf(db, account, runId);
    if (!run) return soft('run');
    if (run.status !== 'active') {
      const receipt = receiptOf(run);
      if (receipt) return json(200, { ok: true, repeat: true, ...receipt, balance: await balanceOf(db, account) });
      return soft('finished');
    }
    if (now > run.expires_at) return soft('expired');
    if (!run.evac_started_at) return soft('evac');
    if (run.evac_window !== n) return soft('window');
    const holdMs = n === 5 ? rules.nightHoldMs : rules.holdMs;
    if (now - run.evac_started_at < holdMs - rules.holdToleranceMs) return soft('hold');
    const w = windowBounds(run.started_at, n, rules);
    if (!w || now > w.endMs + holdMs + rules.takeoffMs + rules.networkMs) return soft('late');
    const elapsedMs = Math.max(1, now - run.started_at);
    const valueCeiling = Math.floor(Math.max(1, elapsedMs / 60000) * rules.valuePerMinute);
    const openCeiling = Math.max(2, Math.floor(Math.max(1, elapsedMs / 60000) * rules.opensPerMinute));
    const nonce = crypto.randomUUID().replace(/-/g, '');
    const shore = isShoreRun(run);
    const payout = !shore && extractionPayoutEnabled(env);
    // 1.46 hub (MAIN 19.11, the owner 14.11/18.11): with STORAGE + PAYOUT ON a clean evacuation puts its loot (backpack, worn and pocket
    // boxes) into Storage as items and pays NO tokens for it; tokens come only from selling (hub sale, SELL_PCT). The run's own
    // in-run sale proceeds (run_sold_tokens) are sale income and are still credited. OFF: the base receipt and payout, unchanged.
    const toStorage = shore || (payout && extractionStorageEnabled(env));
    const counted = shore ? "state IN ('carried','worn')" : finishStates(env);
    const out = await db.batch([
      db.prepare(`UPDATE extraction_runs SET status = 'extracted', finished_at = ?, window = ?,
        value = (SELECT COALESCE(SUM(value),0) FROM extraction_boxes WHERE run_id = ? AND ${counted}),
        flags = CASE WHEN (SELECT COALESCE(SUM(value),0) FROM extraction_boxes WHERE run_id = ? AND ${counted}) > ? THEN 'suspect:value-rate'
                     WHEN (SELECT COALESCE(SUM(value),0) FROM extraction_boxes WHERE run_id = ? AND ${counted}) > ? THEN 'suspect:value-max'
                     WHEN (SELECT COUNT(*) FROM extraction_boxes WHERE run_id = ? AND requires_key = 1 AND opened_at IS NOT NULL) > ? THEN 'suspect:vaults'
                     WHEN (SELECT COUNT(*) FROM extraction_boxes WHERE run_id = ? AND opened_at IS NOT NULL) > ? THEN 'suspect:opens' ELSE '' END,
        nonce = ? WHERE id = ? AND account_id = ? AND event = ? AND status = 'active' AND expires_at >= ?
          AND evac_started_at IS NOT NULL AND evac_window = ? AND ? - evac_started_at >= ?`)
        .bind(now, n, runId, runId, valueCeiling, runId, rules.maxValue, runId, rules.maxVaults, runId, openCeiling,
          nonce, runId, account, EXTRACTION_EVENT, now, n, now, holdMs - rules.holdToleranceMs),
      // Payout OFF: the receipt is the unchanged zero receipt. Payout ON: the receipt also carries the streak length s and the sold
      // part; s counts the current run and is computed here once (after the flip, so the current run is excluded by id), and a replay
      // returns this stored JSON without re-reading history. shards = value * shardsPerValue * streak factor + run_sold_tokens.
      // The factor table ships empty (a missing entry means 1000/1000); whether it should also scale the sold part is AWAITING OWNER.
      payout
        ? db.prepare(`WITH st(s) AS (SELECT ${STREAK_SQL}) UPDATE extraction_runs SET finish_receipt = json_object(
            'listed', CASE WHEN flags = '' THEN 1 ELSE 0 END, 'value', value,
            'shards', CASE WHEN flags = '' THEN CAST((value * ? * COALESCE(json_extract(?, '$[' || ((SELECT s FROM st) - 1) || ']'), 1000)) / 1000 AS INTEGER) + run_sold_tokens ELSE 0 END,
            'window', window, 'flags', flags, 's', CASE WHEN flags = '' THEN (SELECT s FROM st) ELSE 0 END,
            'sold', CASE WHEN flags = '' THEN run_sold_tokens ELSE 0 END)
          WHERE id = ? AND account_id = ? AND nonce = ?`).bind(account, EXTRACTION_EVENT, runId, account, EXTRACTION_EVENT, runId,
            toStorage ? 0 : rules.shardsPerValue, JSON.stringify(rules.streakFactorPermille || []), runId, account, nonce)
        : db.prepare(`UPDATE extraction_runs SET finish_receipt = json_object('listed', CASE WHEN flags = '' THEN 1 ELSE 0 END,
            'value', value, 'shards', CASE WHEN flags = '' THEN value * ? ELSE 0 END, 'window', window, 'flags', flags)
            WHERE id = ? AND account_id = ? AND nonce = ?`).bind(0, runId, account, nonce),
      // Storage: one stored item per looted box of the clean run, written only by the batch that flipped it (its nonce); the source_ref
      // evac:<run>:<box> is UNIQUE per account, so a second writer would fail the batch instead of adding a copy. Brought gear is not a
      // box (it returns through the loadout settlement).
      ...(toStorage ? [db.prepare(`INSERT INTO extraction_items(account_id, event, item_key, state, data, source_ref, at)
        SELECT r.account_id, r.event, b.item_key, 'stored', json_object('runId', b.run_id, 'boxId', b.box_id, 'value', b.value, 'rarity', b.rarity${shore ? ", 'route', 'shore'" : ''}),
          'evac:' || b.run_id || ':' || b.box_id, ?
        FROM extraction_boxes b JOIN extraction_runs r ON r.id = b.run_id
        WHERE r.id = ? AND r.account_id = ? AND r.event = ? AND r.nonce = ? AND r.status = 'extracted' AND r.flags = ''
          AND (b.${counted} OR b.state = 'pocket')
        ORDER BY b.box_id`).bind(now, runId, account, EXTRACTION_EVENT, nonce)] : []),
      ...(shore ? [shoreReceipt(db, account, EXTRACTION_EVENT, nonce)] : []),
      ...(payout ? [
        db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at)
        SELECT account_id, event, json_extract(finish_receipt, '$.shards'), 'finish', CAST(id AS TEXT), ? FROM extraction_runs WHERE id = ? AND account_id = ? AND nonce = ? AND flags = ''`)
        .bind(now, runId, account, nonce),
      db.prepare(`INSERT INTO extraction_players(account_id, event, earned, runs, evacs, boxes, vaults, night_evacs, best_run_id)
        SELECT account_id, event, value * ?, 1, 1,
          (SELECT COUNT(*) FROM extraction_boxes WHERE run_id = ? AND opened_at IS NOT NULL),
          (SELECT COUNT(*) FROM extraction_boxes WHERE run_id = ? AND requires_key = 1 AND opened_at IS NOT NULL),
          CASE WHEN window = 5 THEN 1 ELSE 0 END, id
        FROM extraction_runs WHERE id = ? AND account_id = ? AND nonce = ? AND flags = ''
        ON CONFLICT(account_id, event) DO UPDATE SET earned = earned + excluded.earned, runs = runs + 1, evacs = evacs + 1,
          boxes = boxes + excluded.boxes, vaults = vaults + excluded.vaults, night_evacs = night_evacs + excluded.night_evacs,
          best_run_id = CASE WHEN excluded.earned > COALESCE((SELECT value FROM extraction_runs WHERE id = extraction_players.best_run_id), 0)
            THEN excluded.best_run_id ELSE extraction_players.best_run_id END`)
        .bind(rules.shardsPerValue, runId, runId, runId, account, nonce)
      ] : [])
    ]);
    if (Number(out[0] && out[0].meta && out[0].meta.changes) !== 1) {
      const fresh = await runOf(db, account, runId), receipt = receiptOf(fresh);
      if (receipt) return json(200, { ok: true, repeat: true, ...receipt, balance: await balanceOf(db, account) });
      return soft('stale');
    }
    const done = await runOf(db, account, runId), receipt = receiptOf(done);
    return json(200, { ok: true, repeat: false, ...receipt, balance: await balanceOf(db, account),
      best: { value: done.value, runId } });
  } catch (e) { return dbError(e); }
}

/* ---------- abandon ---------- */
/* POST /api/extraction/abandon {runId, sessionId}: an explicit leave or a new tab closes the active run as lost. A pocket
   item (no pocket endpoint in stage 1) would move to the store; the receipt is the same lost receipt on a repeat. */
export async function handleExtractionAbandon(request, env, { now = Date.now(), cfg = null, window: given } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return soft('signed-out');
    await ensureExtractionSchema(db);
    const b = await body(request, 4096); if (b === null) return json(400, { error: 'bad-body' });
    const runId = RUN_ID(b.runId);
    if (!runId) return json(400, { error: 'bad-run' });
    const run = await runOf(db, account, runId);
    if (!run) return soft('run');
    if (run.status === 'active') {
      const nonce = crypto.randomUUID().replace(/-/g, '');
      await db.batch(lostStatements(db, { account, nonce, now, payout: !isShoreRun(run) && extractionPayoutEnabled(env),
        where: "id = ? AND account_id = ? AND event = ? AND status = 'active'", bind: [runId, account, EXTRACTION_EVENT] }));
    }
    const fresh = await runOf(db, account, runId), receipt = receiptOf(fresh);
    return json(200, { ok: true, lost: fresh ? fresh.status === 'lost' : false, ...(receipt || { listed: 0, value: 0, shards: 0 }) });
  } catch (e) { return dbError(e); }
}

/* ---------- market ---------- */
function marketSeed(account, day, refresh) { return hash32(account + ':' + day + ':' + refresh); }
function marketPlan(seed, rules) {
  const rng = seeded(seed), weights = [50, 30, 14, 5, 1], out = [];
  for (let slot = 0; slot < rules.market.offers; slot++) {
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rng() * total, rarity = 1;
    for (let i = 0; i < weights.length; i++) { roll -= weights[i]; if (roll < 0) { rarity = i + 1; break; } }
    const gear = rng() < 0.5;
    const itemKey = gear ? `gear-${pick(rng, GEAR)}-${rarity}` : `consumable-${pick(rng, CONSUMABLES)}-${rarity}`;
    out.push({ slot, itemKey, rarity, price: rules.market.prices[rarity] });
  }
  return out;
}
export async function ensureMarketDay(db, account, now, rules) {
  const day = dayOf(now);
  await db.prepare('INSERT INTO extraction_market_days(account_id, event, day, refresh_count) VALUES(?, ?, ?, 0) ON CONFLICT DO NOTHING').bind(account, EXTRACTION_EVENT, day).run();
  const row = await db.prepare('SELECT refresh_count FROM extraction_market_days WHERE account_id = ? AND event = ? AND day = ?').bind(account, EXTRACTION_EVENT, day).first();
  const refresh = row ? Number(row.refresh_count) || 0 : 0;
  const count = await db.prepare('SELECT COUNT(*) AS n FROM extraction_market WHERE account_id = ? AND event = ? AND day = ?').bind(account, EXTRACTION_EVENT, day).first();
  if (Number(count && count.n) < rules.market.offers) {
    const plan = marketPlan(marketSeed(account, day, refresh), rules);
    await db.batch(plan.map(x => db.prepare('INSERT INTO extraction_market(account_id, event, day, slot, item_key, price, sold) VALUES(?, ?, ?, ?, ?, ?, 0) ON CONFLICT DO NOTHING')
      .bind(account, EXTRACTION_EVENT, day, x.slot, x.itemKey, x.price)));
  }
  return { day, refresh };
}
export async function marketView(db, account, now) {
  const day = dayOf(now);
  const offers = (await db.prepare('SELECT slot, item_key, price, sold FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? ORDER BY slot').bind(account, EXTRACTION_EVENT, day).all()).results || [];
  const row = await db.prepare('SELECT refresh_count FROM extraction_market_days WHERE account_id = ? AND event = ? AND day = ?').bind(account, EXTRACTION_EVENT, day).first();
  return { day, refreshCount: row ? Number(row.refresh_count) || 0 : 0, balance: await balanceOf(db, account),
    offers: offers.map(x => ({ slot: x.slot, itemKey: x.item_key, price: x.price, sold: !!x.sold })) };
}

/* GET/POST /api/extraction/market: five personal offers of the UTC day. GET creates the day lazily; POST buys or refreshes
   through a conditional ledger row, so the balance is always SUM(ledger.delta) and can never go negative. */
export async function handleExtractionMarket(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return soft('signed-out');
    await ensureExtractionSchema(db);
    const rules = extractionRules(overrides);
    const phase = extractionPhase(extractionWindow(env, given), now);
    if (phase === 'off' || phase === 'before') return soft('closed');
    if (request.method === 'GET') {
      await ensureMarketDay(db, account, now, rules);
      return json(200, { ok: true, phase, ...(await marketView(db, account, now)) });
    }
    if (request.method !== 'POST') return json(405, { error: 'method' });
    if (phase !== 'live') return soft('closed');
    const b = await body(request, 4096); if (b === null) return json(400, { error: 'bad-body' });
    const { day } = await ensureMarketDay(db, account, now, rules);
    if (b.action === 'buy') {
      const slot = Number(b.slot);
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= rules.market.offers) return json(400, { error: 'bad-slot' });
      const offer = await db.prepare('SELECT * FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND slot = ?').bind(account, EXTRACTION_EVENT, day, slot).first();
      if (!offer) return soft('sold');
      const ref = 'buy:' + day + ':' + slot;
      const out = await db.batch([
        db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at)
          SELECT ?, ?, ?, 'market-buy', ?, ? WHERE
            EXISTS (SELECT 1 FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND slot = ? AND sold = 0)
            AND (SELECT COALESCE(SUM(delta),0) FROM extraction_ledger WHERE account_id = ? AND event = ?) >= ?
            AND NOT EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'market-buy' AND ref = ?)`)
          .bind(account, EXTRACTION_EVENT, -offer.price, ref, now, account, EXTRACTION_EVENT, day, slot, account, EXTRACTION_EVENT, offer.price, account, EXTRACTION_EVENT, ref),
        db.prepare('UPDATE extraction_market SET sold = 1 WHERE account_id = ? AND event = ? AND day = ? AND slot = ? AND sold = 0 AND EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = \'market-buy\' AND ref = ?)')
          .bind(account, EXTRACTION_EVENT, day, slot, account, EXTRACTION_EVENT, ref),
        db.prepare(`INSERT INTO extraction_items(account_id, event, item_key, state, data, source_ref, at)
          SELECT ?, ?, ?, 'stored', json_object('market', ?, 'slot', ?, 'price', ?), ?, ? WHERE
            EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'market-buy' AND ref = ?)
            AND NOT EXISTS (SELECT 1 FROM extraction_items WHERE account_id = ? AND source_ref = ?)`)
          .bind(account, EXTRACTION_EVENT, offer.item_key, day, slot, offer.price, ref, now, account, EXTRACTION_EVENT, ref, account, ref)
      ]);
      if (Number(out[0] && out[0].meta && out[0].meta.changes) === 1) {
        const item = await db.prepare('SELECT id, item_key FROM extraction_items WHERE account_id = ? AND source_ref = ?').bind(account, ref).first();
        return json(200, { ok: true, bought: true, slot, itemKey: offer.item_key, itemId: item && item.id, balance: await balanceOf(db, account) });
      }
      const already = await db.prepare("SELECT 1 FROM extraction_items WHERE account_id = ? AND source_ref = ?").bind(account, ref).first();
      if (already) return json(200, { ok: true, bought: false, repeat: true, slot, itemKey: offer.item_key, balance: await balanceOf(db, account) });
      const fresh = await db.prepare('SELECT sold FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND slot = ?').bind(account, EXTRACTION_EVENT, day, slot).first();
      if (fresh && fresh.sold) return soft('sold');
      return soft('balance');
    }
    if (b.action === 'refresh') {
      const dayRow = await db.prepare('SELECT refresh_count FROM extraction_market_days WHERE account_id = ? AND event = ? AND day = ?').bind(account, EXTRACTION_EVENT, day).first();
      const refresh = dayRow ? Number(dayRow.refresh_count) || 0 : 0;
      const idem = typeof b.idem === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(b.idem) ? b.idem : '';
      const ref = 'refresh:' + day + ':' + (idem || String(refresh));
      const prior = await db.prepare("SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'market-refresh' AND ref = ?").bind(account, EXTRACTION_EVENT, ref).first();
      if (prior) return json(200, { ok: true, refreshed: false, repeat: true, ...(await marketView(db, account, now)) });
      if (refresh >= rules.market.refreshMax) return soft('refresh');
      const price = Math.floor(rules.market.refreshPrice * Math.pow(rules.market.refreshFactor, refresh));
      const plan = marketPlan(marketSeed(account, day, refresh + 1), rules);
      const statements = [
        db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at)
          SELECT ?, ?, ?, 'market-refresh', ?, ? WHERE
            EXISTS (SELECT 1 FROM extraction_market_days WHERE account_id = ? AND event = ? AND day = ? AND refresh_count = ?)
            AND (SELECT COALESCE(SUM(delta),0) FROM extraction_ledger WHERE account_id = ? AND event = ?) >= ?
            AND NOT EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'market-refresh' AND ref = ?)`)
          .bind(account, EXTRACTION_EVENT, -price, ref, now, account, EXTRACTION_EVENT, day, refresh, account, EXTRACTION_EVENT, price, account, EXTRACTION_EVENT, ref),
        db.prepare('UPDATE extraction_market_days SET refresh_count = refresh_count + 1 WHERE account_id = ? AND event = ? AND day = ? AND refresh_count = ? AND EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = \'market-refresh\' AND ref = ?) AND changes() = 1')
          .bind(account, EXTRACTION_EVENT, day, refresh, account, EXTRACTION_EVENT, ref),
        db.prepare('DELETE FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND sold = 0 AND changes() = 1')
          .bind(account, EXTRACTION_EVENT, day),
        ...plan.map(x => db.prepare(`INSERT INTO extraction_market(account_id, event, day, slot, item_key, price, sold)
          SELECT ?, ?, ?, ?, ?, ?, 0 WHERE EXISTS (SELECT 1 FROM extraction_market_days WHERE account_id = ? AND event = ? AND day = ? AND refresh_count = ?)
          AND NOT EXISTS (SELECT 1 FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND slot = ?)`)
          .bind(account, EXTRACTION_EVENT, day, x.slot, x.itemKey, x.price, account, EXTRACTION_EVENT, day, refresh + 1, account, EXTRACTION_EVENT, day, x.slot))
      ];
      const out = await db.batch(statements);
      if (Number(out[0] && out[0].meta && out[0].meta.changes) === 1) return json(200, { ok: true, refreshed: true, price, ...(await marketView(db, account, now)) });
      const already = await db.prepare("SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'market-refresh' AND ref = ?").bind(account, EXTRACTION_EVENT, ref).first();
      if (already) return json(200, { ok: true, refreshed: false, repeat: true, ...(await marketView(db, account, now)) });
      return soft('refresh');
    }
    return json(400, { error: 'action' });
  } catch (e) { return dbError(e); }
}

/* ---------- dupes ---------- */
/* POST /api/extraction/dupes {dex, shiny, qty, idem}: exchange spare copies for Amber Shards. The receipt row is the
   idempotency key; the save update, done marker, ledger and progress run in one batch. A repeat with the same idem and
   payload returns the stored receipt, a different payload is refused, and a suspect save changes nothing. */
export async function handleExtractionDupes(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return soft('signed-out');
    await ensureExtractionSchema(db);
    const b = await body(request, 4096); if (b === null) return json(400, { error: 'bad-body' });
    const idem = IDEM(b.idem), dex = Number(b.dex), qty = Number(b.qty), shiny = b.shiny === true;
    if (!idem || !Number.isSafeInteger(dex) || dex < 1 || dex > MAX_DEX || !Number.isSafeInteger(qty) || qty < 1) return json(400, { error: 'bad-dupe' });
    const rules = extractionRules(overrides), dupes = rules.dupes;
    if (qty > dupes.qtyPerDeal) return soft('limit');
    const day = dayOf(now);
    const existing = await db.prepare('SELECT * FROM extraction_dupes WHERE account_id = ? AND event = ? AND idem = ?').bind(account, EXTRACTION_EVENT, idem).first();
    const answer = row => {
      const receipt = { idem: row.idem, dex: row.dex, shiny: !!row.shiny, qty: row.qty, stars: row.stars, shards: row.shards, caches: row.caches,
        day: row.day, state: row.state, flags: row.flags };
      return { ok: true, shards: row.shards, qty: row.qty, stars: row.stars, caches: row.caches, receipt };
    };
    if (existing) {
      if (existing.dex !== dex || !!existing.shiny !== shiny || existing.qty !== qty) return soft('idem');
      if (existing.state === 'done') return json(200, { ...answer(existing), total: await balanceOf(db, account) });
      if (existing.state === 'rejected') return json(200, { ok: false, error: 'review', receipt: answer(existing).receipt, total: await balanceOf(db, account) });
      return soft('busy');
    }
    const phase = extractionPhase(extractionWindow(env, given), now);
    if (phase !== 'live') return soft('closed');
    const saveRow = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
    if (!saveRow) return soft('signed-out');
    let save; try { save = JSON.parse(saveRow.save); } catch { return soft('save'); }
    const rarity = rarityOf(dex);
    if (!rarity) return soft('dex');
    if (isLegendary(dex)) return soft('legendary');
    if (protectedSpecies(save, dex)) return soft('protected');
    const free = copiesOf(save, dex, shiny);
    if (free - qty < 1) return soft('last');
    // Dupe anomaly (R6 P2): a save flagged by the economy shadow, or one whose lifetime copies exceed the server's
    // earn ceiling with a x2 allowance, is not exchanged. The receipt is kept for review and nothing is paid or written.
    let flagged = null;
    try { flagged = await db.prepare("SELECT 1 FROM economy_flags WHERE account_id = ? AND currency IN ('got','shinyGot') AND at >= ? LIMIT 1").bind(account, now - 30 * DAY).first(); } catch { flagged = null; }
    const player = await playerRow(db, account);
    const ceiling = earnCeiling(now - Number(player && player.created_at || now), ECONOMY_RATES, ECONOMY_BURST, ECONOMY_MARGIN * 2);
    const gotNow = sumGot(save.owned) + sumGot(save.shiny), shinyNow = sumGot(save.shiny);
    if (flagged || gotNow > ceiling.got || shinyNow > ceiling.shinyGot) {
      const token = crypto.randomUUID().replace(/-/g, '');
      await db.prepare(`INSERT INTO extraction_dupes(account_id, event, idem, token, dex, shiny, rarity, qty, stars, shards, caches, day, state, flags, rev_before, created_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 'rejected', 'suspect:got', ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM extraction_dupes WHERE account_id = ? AND event = ? AND idem = ?) ON CONFLICT DO NOTHING`)
        .bind(account, EXTRACTION_EVENT, idem, token, dex, shiny ? 1 : 0, rarity, qty, day, Number(saveRow.rev) || 0, now, account, EXTRACTION_EVENT, idem).run();
      const row = await db.prepare('SELECT * FROM extraction_dupes WHERE account_id = ? AND event = ? AND idem = ?').bind(account, EXTRACTION_EVENT, idem).first();
      return json(200, { ok: false, error: 'review', receipt: row ? answer(row).receipt : null });
    }
    const stars = starsOf(save, dex, dupes.maxStars);
    const shards = shardsFor(rarity, shiny, stars, dupes) * qty;
    if (shards <= 0) return soft('rate');
    const eventRow = await db.prepare("SELECT COALESCE(SUM(qty),0) AS n, COALESCE(SUM(caches),0) AS c FROM extraction_dupes WHERE account_id = ? AND event = ? AND state = 'done'").bind(account, EXTRACTION_EVENT).first();
    const eventQty = Number(eventRow && eventRow.n) || 0, beforeEventCaches = Number(eventRow && eventRow.c) || 0;
    const caches = Math.max(0, Math.min(dupes.cachesMax, Math.floor((eventQty + qty) / dupes.cachesEvery) - Math.floor(eventQty / dupes.cachesEvery), dupes.cachesMax - beforeEventCaches));
    const cacheKey = 'consumable-supply-' + ((eventQty % 5) + 1);
    const token = crypto.randomUUID().replace(/-/g, '');
    const revBefore = Number(saveRow.rev) || 0;
    const next = JSON.parse(JSON.stringify(save));
    next.owned = next.owned && typeof next.owned === 'object' ? next.owned : {};
    next.shiny = next.shiny && typeof next.shiny === 'object' ? next.shiny : {};
    const box = shiny ? next.shiny : next.owned, entry = box[dex];
    if (!entry) return soft('last');
    entry.out = (Number.isSafeInteger(entry.out) ? entry.out : 0) + qty;
    next.updated = now;
    const encoded = JSON.stringify(next);
    if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return soft('save');
    const statements = [
      db.prepare(`INSERT INTO extraction_dupes(account_id, event, idem, token, dex, shiny, rarity, qty, stars, shards, caches, day, state, flags, rev_before, created_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', ?, ? WHERE
          (SELECT COALESCE(SUM(qty),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND day = ? AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(qty),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(qty),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND day = ? AND dex = ? AND shiny = ? AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(qty),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND day = ? AND rarity = ? AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(qty),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND day = ? AND shiny = 1 AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(qty),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND shiny = 1 AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(qty),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND rarity = 5 AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(shards),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND day = ? AND state = 'done') + ? <= ?
          AND (SELECT COALESCE(SUM(shards),0) FROM extraction_dupes WHERE account_id = ? AND event = ? AND state = 'done') + ? <= ?
        ON CONFLICT(account_id, event, idem) DO NOTHING`)
        .bind(account, EXTRACTION_EVENT, idem, token, dex, shiny ? 1 : 0, rarity, qty, stars, shards, caches, day, revBefore, now,
          account, EXTRACTION_EVENT, day, qty, dupes.perDay,
          account, EXTRACTION_EVENT, qty, dupes.perEvent,
          account, EXTRACTION_EVENT, day, dex, shiny ? 1 : 0, qty, dupes.perSpeciesDay,
          account, EXTRACTION_EVENT, day, rarity, qty, dupes.rarityDay[rarity] || 0,
          account, EXTRACTION_EVENT, day, shiny ? qty : 0, dupes.shinyDay,
          account, EXTRACTION_EVENT, shiny ? qty : 0, dupes.shinyEvent,
          account, EXTRACTION_EVENT, rarity === 5 ? qty : 0, dupes.rarityEvent5,
          account, EXTRACTION_EVENT, day, shards, dupes.shardsDay,
          account, EXTRACTION_EVENT, shards, dupes.shardsEvent),
      db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND save = ?
        AND EXISTS (SELECT 1 FROM extraction_dupes WHERE account_id = ? AND event = ? AND idem = ? AND token = ? AND state = 'pending')`)
        .bind(encoded, now, account, revBefore, saveRow.save, account, EXTRACTION_EVENT, idem, token),
      db.prepare(`UPDATE extraction_dupes SET state = 'done', rev_after = rev_before + 1, done_at = ?
        WHERE account_id = ? AND event = ? AND idem = ? AND token = ? AND state = 'pending' AND changes() = 1`)
        .bind(now, account, EXTRACTION_EVENT, idem, token),
      db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at)
        SELECT account_id, event, shards, 'dupes', idem, ? FROM extraction_dupes
        WHERE account_id = ? AND event = ? AND idem = ? AND token = ? AND state = 'done'`)
        .bind(now, account, EXTRACTION_EVENT, idem, token),
      db.prepare(`INSERT INTO extraction_players(account_id, event, earned, runs, evacs, boxes, vaults, night_evacs)
        SELECT account_id, event, shards, 0, 0, 0, 0, 0 FROM extraction_dupes
        WHERE account_id = ? AND event = ? AND idem = ? AND token = ? AND state = 'done'
        ON CONFLICT(account_id, event) DO UPDATE SET earned = earned + excluded.earned`)
        .bind(account, EXTRACTION_EVENT, idem, token),
      db.prepare(`DELETE FROM extraction_dupes WHERE account_id = ? AND event = ? AND idem = ? AND token = ? AND state = 'pending'
        AND NOT EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'dupes' AND ref = ?)`)
        .bind(account, EXTRACTION_EVENT, idem, token, account, EXTRACTION_EVENT, idem)
    ];
    for (let i = 0; i < caches; i++) {
      statements.push(db.prepare(`INSERT INTO extraction_items(account_id, event, item_key, state, data, source_ref, at)
        SELECT ?, ?, ?, 'stored', json_object('source', 'dupes', 'idem', ?), 'dupes:' || ? || ':' || ?, ?
        WHERE EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'dupes' AND ref = ?)
        AND NOT EXISTS (SELECT 1 FROM extraction_items WHERE account_id = ? AND source_ref = 'dupes:' || ? || ':' || ?)`)
        .bind(account, EXTRACTION_EVENT, cacheKey, idem, idem, i, now, account, EXTRACTION_EVENT, idem, account, idem, i));
    }
    const batchOut = await db.batch(statements);
    const inserted = Number(batchOut[0] && batchOut[0].meta && batchOut[0].meta.changes) === 1;
    const done = await db.prepare('SELECT * FROM extraction_dupes WHERE account_id = ? AND event = ? AND idem = ?').bind(account, EXTRACTION_EVENT, idem).first();
    if (!done) return soft(inserted ? 'stale' : 'limit');
    if (done.state === 'done') return json(200, { ...answer(done), total: await balanceOf(db, account) });
    if (done.state === 'pending') return soft('busy');
    return json(200, { ...answer(done), total: await balanceOf(db, account) });
  } catch (e) { return dbError(e); }
}

/* ---------- board ---------- */
/* One row per account: extraction_players.best_run_id points at the clean best run, so a player cannot occupy several
   places. Banned and linked-away accounts are excluded, as on the event board. The public board is cached for 60 s;
   &me=1 is a separate uncached query. Reads never create the schema: an old database simply has an empty board. */
const BOARD_LIMIT = 100;
const BOARD_SQL = `SELECT p.account_id, q.nick, q.avatar_dex, q.avatar_shiny, q.frame, r.id AS run_id, r.value, r.started_at, r.finished_at, r.window,
  (SELECT COUNT(*) FROM extraction_boxes b WHERE b.run_id = r.id AND b.opened_at IS NOT NULL) AS opens,
  (SELECT COUNT(*) FROM extraction_boxes b WHERE b.run_id = r.id AND b.requires_key = 1 AND b.opened_at IS NOT NULL) AS vaults
  FROM extraction_players p
  JOIN extraction_runs r ON r.id = p.best_run_id AND r.event = p.event
  JOIN players q ON q.account_id = p.account_id
  WHERE p.event = ? AND r.status = 'extracted' AND r.flags = '' AND q.banned = 0 AND ${linkedOut('q.account_id')}
  ORDER BY r.value DESC, r.finished_at ASC LIMIT ?`;
async function boardRows(db, event = EXTRACTION_EVENT, limit = BOARD_LIMIT) {
  try { return (await db.prepare(BOARD_SQL).bind(event, limit).all()).results || []; } catch { return []; }
}
async function bestOf(db, account) {
  try {
    return await db.prepare(`SELECT r.id AS run_id, r.value, r.finished_at, r.window FROM extraction_players p
      JOIN extraction_runs r ON r.id = p.best_run_id AND r.event = p.event
      JOIN players q ON q.account_id = p.account_id
      WHERE p.event = ? AND p.account_id = ? AND r.status = 'extracted' AND r.flags = '' AND q.banned = 0 AND ${linkedOut('q.account_id')}`)
      .bind(EXTRACTION_EVENT, account).first();
  } catch { return null; }
}
async function rankOf(db, best) {
  if (!best) return 0;
  try {
    const row = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM extraction_players p
      JOIN extraction_runs r ON r.id = p.best_run_id AND r.event = p.event
      JOIN players q ON q.account_id = p.account_id
      WHERE p.event = ? AND r.status = 'extracted' AND r.flags = '' AND q.banned = 0 AND ${linkedOut('q.account_id')}
        AND (r.value > ? OR (r.value = ? AND r.finished_at < ?)) LIMIT 1000)`).bind(EXTRACTION_EVENT, best.value, best.value, best.finished_at).first();
    return Math.min(1000, (Number(row && row.n) || 0) + 1);
  } catch { return 0; }
}
const boardShape = (rows, now = Date.now()) => ({
  ok: true, id: EXTRACTION_EVENT, top: BOARD_LIMIT, at: now,
  rows: rows.map((r, i) => ({ rank: i + 1, nick: r.nick, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny,
    frame: r.frame || '', value: r.value, window: r.window, finishedAt: r.finished_at }))
});

/* GET /api/extraction/board[?me=1]: the top 100 clean runs, one per account. */
export async function handleExtractionBoard(request, env, { now = Date.now(), cfg = null, window: given, cache = globalThis.caches && globalThis.caches.default } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const url = new URL(request.url), w = extractionWindow(env, given), phase = extractionPhase(w, now);
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    if (url.searchParams.get('me') === '1') {
      const rows = w ? await boardRows(c.db) : [], best = w && c.account ? await bestOf(c.db, c.account) : null;
      if (!c.account) return json(200, { ...boardShape(rows), signedIn: false, me: null, phase });
      return json(200, { ...boardShape(rows), signedIn: true, phase,
        me: best ? { rank: await rankOf(c.db, best), value: best.value, window: best.window, finishedAt: best.finished_at } : null });
    }
    const key = new Request(`${originOf(request)}/api/extraction/board?event=${EXTRACTION_EVENT}`);
    if (cache) { const hit = await cache.match(key); if (hit) return hit; }
    const rows = w ? await boardRows(c.db) : [];
    const res = json(200, { ...boardShape(rows), phase }, { 'Cache-Control': `public, max-age=${BOARD_TTL}` });
    if (cache) await cache.put(key, res.clone());
    return res;
  } catch (e) { return dbError(e); }
}

/* ---------- claims (track, achievements, prizes) ---------- */
const claimOf = async (db, account, kind, key) => {
  try { return await db.prepare('SELECT * FROM extraction_claims WHERE account_id = ? AND event = ? AND kind = ? AND key = ?')
    .bind(account, EXTRACTION_EVENT, kind, String(key)).first(); } catch { return null; }
};
const claimReward = row => { try { return JSON.parse(row.reward); } catch { return {}; } };
const claimAnswer = (row, balance) => ({ ok: true, kind: row.kind, key: row.key, reward: claimReward(row), claimed: true, balance });
const canClaim = (w, now) => {
  const phase = extractionPhase(w, now);
  return phase === 'live' || (phase === 'after' && now < w.claimUntil);
};

/* Achievement goals from the server's own aggregates. five-vaults is omitted: the DRAFT layout has four vaults a run. */
async function achGoal(db, account, id) {
  const p = await progressOf(db, account);
  if (!p) return false;
  if (id === 'first-evac') return (Number(p.evacs) || 0) >= 1;
  if (id === 'ten-evacs') return (Number(p.evacs) || 0) >= 10;
  if (id === 'hundred-boxes') return (Number(p.boxes) || 0) >= 100;
  if (id === 'first-vault') return (Number(p.vaults) || 0) >= 1;
  if (id === 'night-evac') return (Number(p.night_evacs) || 0) >= 1;
  if (id === 'big-run') {
    const row = await db.prepare("SELECT 1 FROM extraction_runs WHERE account_id = ? AND event = ? AND status = 'extracted' AND flags = '' AND json_extract(stats_json, '$.route') IS NOT 'shore' AND value >= 10000 LIMIT 1").bind(account, EXTRACTION_EVENT).first();
    return !!row;
  }
  if (id === 'epic-item') {
    const row = await db.prepare(`SELECT 1 FROM extraction_boxes b JOIN extraction_runs r ON r.id = b.run_id
      WHERE r.account_id = ? AND r.event = ? AND json_extract(r.stats_json, '$.route') IS NOT 'shore' AND b.rarity >= 4 AND b.opened_at IS NOT NULL LIMIT 1`).bind(account, EXTRACTION_EVENT).first();
    return !!row;
  }
  if (id === 'streak-3') {
    const rows = (await db.prepare("SELECT status, flags FROM extraction_runs WHERE account_id = ? AND event = ? AND finished_at IS NOT NULL AND json_extract(stats_json, '$.route') IS NOT 'shore' ORDER BY finished_at DESC, id DESC LIMIT 3").bind(account, EXTRACTION_EVENT).all()).results || [];
    return rows.length === 3 && rows.every(r => r.status === 'extracted' && r.flags === '');
  }
  return false;
}

/* POST /api/extraction/claim {kind:'track'|'ach'|'prize', key}: the claim row is the exactly-once key; the positive
   ledger row is written in the same batch only for the insert winner (`changes() = 1`). A repeat returns the stored
   reward, not a second payment. Claims stay open in `after` until claimUntil; before/closed are refused. */
export async function handleExtractionClaim(request, env, { now = Date.now(), cfg = null, window: given, rules: overrides } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return soft('signed-out');
    const w = extractionWindow(env, given);
    if (!canClaim(w, now)) return soft('closed');
    await ensureExtractionSchema(db);
    const b = await body(request, 4096); if (b === null) return json(400, { error: 'bad-body' });
    const kind = b.kind, key = typeof b.key === 'number' || typeof b.key === 'string' ? String(b.key) : '';
    const rules = extractionRules(overrides);
    if (!['track', 'ach', 'prize'].includes(kind) || !key) return json(400, { error: 'bad-claim' });
    if (kind === 'track') {
      const tier = rules.track.find(x => String(x.tier) === key);
      if (!tier) return json(400, { error: 'bad-claim' });
      const had = await claimOf(db, account, 'track', key);
      if (had) return json(200, claimAnswer(had, await balanceOf(db, account)));
      const reward = JSON.stringify({ shards: tier.shards });
      const ref = 'track:' + key;
      await db.batch([
        db.prepare(`INSERT INTO extraction_claims(account_id, event, kind, key, reward, at)
          SELECT ?, ?, 'track', ?, ?, ? WHERE EXISTS (SELECT 1 FROM extraction_players WHERE account_id = ? AND event = ? AND earned >= ?)
          ON CONFLICT(account_id, event, kind, key) DO NOTHING`).bind(account, EXTRACTION_EVENT, key, reward, now, account, EXTRACTION_EVENT, tier.at),
        db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at)
          SELECT account_id, event, ?, 'claim', ?, ? FROM extraction_claims
          WHERE account_id = ? AND event = ? AND kind = 'track' AND key = ? AND changes() = 1`)
          .bind(tier.shards, ref, now, account, EXTRACTION_EVENT, key)
      ]);
      const row = await claimOf(db, account, 'track', key);
      return row ? json(200, claimAnswer(row, await balanceOf(db, account))) : soft('locked');
    }
    if (kind === 'ach') {
      if (!Object.prototype.hasOwnProperty.call(rules.ach, key)) return json(400, { error: 'bad-claim' });
      const had = await claimOf(db, account, 'ach', key);
      if (had) return json(200, claimAnswer(had, await balanceOf(db, account)));
      if (!(await achGoal(db, account, key))) return soft('locked');
      const reward = JSON.stringify({ shards: rules.ach[key] });
      const ref = 'ach:' + key;
      await db.batch([
        db.prepare(`INSERT INTO extraction_claims(account_id, event, kind, key, reward, at)
          SELECT ?, ?, 'ach', ?, ?, ? WHERE ? = 1 ON CONFLICT(account_id, event, kind, key) DO NOTHING`)
          .bind(account, EXTRACTION_EVENT, key, reward, now, 1),
        db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at)
          SELECT account_id, event, ?, 'claim', ?, ? FROM extraction_claims
          WHERE account_id = ? AND event = ? AND kind = 'ach' AND key = ? AND changes() = 1`)
          .bind(rules.ach[key], ref, now, account, EXTRACTION_EVENT, key)
      ]);
      const row = await claimOf(db, account, 'ach', key);
      return row ? json(200, claimAnswer(row, await balanceOf(db, account))) : soft('locked');
    }
    const prize = await claimOf(db, account, 'prize', key);
    if (!prize) return soft('locked');
    const had = await claimOf(db, account, 'prize-claim', key);
    if (had) return json(200, claimAnswer(had, await balanceOf(db, account)));
    const reward = prize.reward, ref = 'prize:' + key;
    await db.batch([
      db.prepare(`INSERT INTO extraction_claims(account_id, event, kind, key, reward, at)
        SELECT ?, ?, 'prize-claim', ?, reward, ? FROM extraction_claims
        WHERE account_id = ? AND event = ? AND kind = 'prize' AND key = ?
        ON CONFLICT(account_id, event, kind, key) DO NOTHING`)
        .bind(account, EXTRACTION_EVENT, key, now, account, EXTRACTION_EVENT, key),
      db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at)
        SELECT account_id, event, json_extract(reward, '$.shards'), 'claim', ?, ? FROM extraction_claims
        WHERE account_id = ? AND event = ? AND kind = 'prize-claim' AND key = ? AND changes() = 1`)
        .bind(ref, now, account, EXTRACTION_EVENT, key)
    ]);
    const row = await claimOf(db, account, 'prize-claim', key);
    return row ? json(200, claimAnswer(row, await balanceOf(db, account))) : soft('locked');
  } catch (e) { return dbError(e); }
}

/* ---------- prepared operations: review queue and place prizes (no public route) ---------- */
async function reviewMap(db, event = EXTRACTION_EVENT) {
  const out = new Map();
  try {
    const rows = (await db.prepare("SELECT key, reward FROM extraction_claims WHERE event = ? AND kind = 'review'").bind(event).all()).results || [];
    for (const r of rows) { try { out.set(String(r.key), JSON.parse(r.reward)); } catch { /* ignore malformed review */ } }
  } catch { /* no tables yet */ }
  return out;
}
/* Read-only dry run: the final top N clean runs and their review state. The owner reviews the pending rows and only then
   runs awardExtractionPrizes. Refuses before the window ends. */
export async function extractionPrizePlan(db, event, now = Date.now(), { topN = BOARD_LIMIT, window: w } = {}) {
  if (!w) return { ok: false, error: 'off' };
  if (now < w.end) return { ok: false, error: 'not-ended' };
  const rows = await boardRows(db, event, topN), reviews = await reviewMap(db, event);
  return { ok: true, event, topN, rows: rows.map((r, i) => {
    const reasons = plausibleExtraction({ elapsedMs: Math.max(0, Number(r.finished_at) - Number(r.started_at)), value: r.value, opens: r.opens, vaults: r.vaults });
    return { rank: i + 1, account: r.account_id, nick: r.nick, value: r.value, runId: r.run_id, finishedAt: r.finished_at,
      reasons, review: (reviews.get(String(r.run_id)) || {}).state || 'pending' };
  }) };
}
/* Manual review of one top run. Rejecting a clean run marks it off the board and recomputes the account's best run from
   the remaining clean runs; approving leaves a clean run as is and never launders a suspect flag. */
export async function reviewExtractionRun(db, event, { runId, state, admin, now = Date.now() } = {}) {
  if (!Number.isSafeInteger(Number(runId)) || Number(runId) <= 0) return { ok: false, error: 'run' };
  if (!['approved', 'rejected'].includes(state)) return { ok: false, error: 'state' };
  const run = await db.prepare('SELECT * FROM extraction_runs WHERE id = ? AND event = ?').bind(Number(runId), event).first();
  if (!run) return { ok: false, error: 'run' };
  if (run.status !== 'extracted' || isShoreRun(run)) return { ok: false, error: 'run' };
  const review = { state, admin: String(admin || ''), at: now, runId: run.id };
  await db.prepare(`INSERT INTO extraction_claims(account_id, event, kind, key, reward, at) VALUES(?, ?, 'review', ?, ?, ?)
    ON CONFLICT(account_id, event, kind, key) DO UPDATE SET reward = excluded.reward, at = excluded.at`)
    .bind(run.account_id, event, String(run.id), JSON.stringify(review), now).run();
  let listed = run.flags === '';
  if (state === 'rejected' && run.flags === '') {
    await db.prepare("UPDATE extraction_runs SET flags = 'review:rejected' WHERE id = ? AND event = ? AND account_id = ? AND flags = ''")
      .bind(run.id, event, run.account_id).run();
    listed = false;
  }
  if (state === 'approved' && run.flags === 'review:rejected') {
    // A later approval restores a run the operator rejected earlier; the best run is recomputed from clean runs again.
    await db.prepare("UPDATE extraction_runs SET flags = '' WHERE id = ? AND event = ? AND account_id = ? AND flags = 'review:rejected'")
      .bind(run.id, event, run.account_id).run();
    listed = true;
  }
  if (state === 'rejected' && run.flags === '' || state === 'approved' && run.flags === 'review:rejected') {
    const best = await db.prepare("SELECT id FROM extraction_runs WHERE account_id = ? AND event = ? AND status = 'extracted' AND flags = '' AND json_extract(stats_json, '$.route') IS NOT 'shore' ORDER BY value DESC, finished_at ASC LIMIT 1").bind(run.account_id, event).first();
    await db.prepare('UPDATE extraction_players SET best_run_id = ? WHERE account_id = ? AND event = ?').bind(best ? best.id : null, run.account_id, event).run();
  }
  try { await db.prepare('INSERT INTO admin_log(admin, action, payload, at) VALUES(?, ?, ?, ?)')
    .bind(String(admin || ''), 'extraction-review', JSON.stringify(review), now).run(); } catch { /* admin_log may be absent */ }
  return { ok: true, runId: run.id, state, listed, review };
}
/* After every top-N run is approved, create one prize row per place. The marker, all prize rows and the log share one
   batch; a second run finds the marker and refuses. The player then claims each prize exactly once through claim. */
export async function awardExtractionPrizes(db, event, { admin, now = Date.now(), topN = BOARD_LIMIT, window: w, rules: overrides } = {}) {
  const rules = extractionRules(overrides);
  const plan = await extractionPrizePlan(db, event, now, { topN, window: w });
  if (!plan.ok) return plan;
  const pending = plan.rows.filter(r => r.review !== 'approved');
  if (pending.length) return { ok: false, error: 'review', pending: pending.map(r => ({ rank: r.rank, runId: r.runId, review: r.review })) };
  const marker = "EXISTS (SELECT 1 FROM extraction_claims WHERE event = ? AND account_id = '__award__' AND kind = 'award' AND key = 'once' AND reward = ?)";
  if (await db.prepare("SELECT 1 FROM extraction_claims WHERE event = ? AND account_id = '__award__' AND kind = 'award' AND key = 'once'").bind(event).first()) return { ok: false, error: 'awarded' };
  const entries = [];
  for (const row of plan.rows) {
    const tier = rules.prizes.find(z => row.rank >= z.from && row.rank <= z.to);
    if (tier) entries.push({ account: row.account, id: tier.id, reward: JSON.stringify({ shards: tier.shards }) });
  }
  const nonce = JSON.stringify({ nonce: crypto.randomUUID() });
  const out = await db.batch([
    db.prepare("INSERT OR IGNORE INTO extraction_claims(account_id, event, kind, key, reward, at) VALUES('__award__', ?, 'award', 'once', ?, ?)").bind(event, nonce, now),
    db.prepare(`INSERT OR IGNORE INTO extraction_claims(account_id, event, kind, key, reward, at)
      SELECT q.account_id, ?, 'prize', json_extract(j.value, '$.id'), json_extract(j.value, '$.reward'), ?
      FROM json_each(?) j JOIN players q ON q.account_id = json_extract(j.value, '$.account')
      WHERE ${marker} AND q.banned = 0 AND ${linkedOut('q.account_id')}
      AND NOT EXISTS (SELECT 1 FROM extraction_claims c WHERE c.event = ? AND c.account_id = q.account_id AND c.kind = 'prize')`)
      .bind(event, now, JSON.stringify(entries), event, nonce, event),
    db.prepare(`INSERT INTO admin_log(admin, action, payload, at)
      SELECT ?, 'extraction-prizes', json_object('event', ?, 'players', ?, 'inserted',
        (SELECT COUNT(*) FROM extraction_claims WHERE event = ? AND kind = 'prize')), ? WHERE ${marker}`)
      .bind(String(admin || ''), event, plan.rows.length, event, now, event, nonce)
  ]);
  if (!(Number(out[0].meta && out[0].meta.changes) || 0)) return { ok: false, error: 'awarded' };
  return { ok: true, event, players: plan.rows.length, inserted: Number(out[1].meta && out[1].meta.changes) || 0 };
}

/* Authenticated session-close; no reward substitute. Tombstone fences late start/open, native abandon preserves pocket and an already committed finish. */
export async function handleExtractionCloseSession(request,env,{now=Date.now(),cfg=null}={}){
 try{
  if(!extractionEnabled(env))return json(503,{error:'disabled'});
  if(request.method!=='POST')return json(405,{error:'method'});
  const c=await gameContext(request,env,now,cfg);if(c.error)return c.error;if(!c.account)return soft('signed-out');
  const b=await body(request,4096);if(!b||Object.keys(b).some(k=>!['sessionId','runId'].includes(k))||typeof b.sessionId!=='string'||!b.sessionId||SESSION(b.sessionId)!==b.sessionId)return json(400,{error:'bad-session'});
  await ensureExtractionSchema(c.db);
  if(b.runId!==undefined){const owned=await runOf(c.db,c.account,RUN_ID(b.runId));if(!owned||owned.session_id!==b.sessionId)return soft('run');}
  await c.db.prepare('INSERT INTO extraction_closed_sessions(account_id,event,session_id,closed_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING').bind(c.account,EXTRACTION_EVENT,b.sessionId,now).run();
  const rows=(await c.db.prepare('SELECT id FROM extraction_runs WHERE account_id=? AND event=? AND session_id=? ORDER BY started_at DESC,id DESC').bind(c.account,EXTRACTION_EVENT,b.sessionId).all()).results;
  for(const row of rows){const run=await runOf(c.db,c.account,row.id);if(run.status!=='active')continue;
   const r=await handleExtractionAbandon(new Request(new URL('/api/extraction/abandon',request.url),{method:'POST',headers:request.headers,body:JSON.stringify({runId:row.id,sessionId:b.sessionId})}),env,{now,cfg});const reply=await r.json();if(!reply.ok)return r.status>=500?json(r.status,reply):soft('close-unconfirmed');
  }
  if(!rows.length)return json(200,{ok:true,sessionClosed:true,noRun:true});
  const run=await runOf(c.db,c.account,b.runId===undefined?rows[0].id:RUN_ID(b.runId));
  if(!run||run.status==='active'||!receiptOf(run))return soft('close-unconfirmed');
  return json(200,{ok:true,sessionClosed:true,runId:run.id,status:run.status,receipt:receiptOf(run)});
 }catch(e){return dbError(e);}
}

/* Authenticated irreversible native-host death observation. No client HP/value/reward inputs. */
export const EXTRACTION_DEATH_ABI='death-fact-v1';
export async function handleExtractionDeath(request,env,{now=Date.now(),cfg=null}={}){
 try{
  if(!extractionEnabled(env))return json(503,{error:'disabled'});if(request.method!=='POST')return json(405,{error:'method'});
  const c=await gameContext(request,env,now,cfg);if(c.error)return c.error;const {db,account}=c;if(!account)return soft('signed-out');
  const b=await body(request,4096);if(!b||Object.keys(b).some(k=>!['runId','sessionId','operationId'].includes(k))||!RUN_ID(b.runId)||typeof b.sessionId!=='string'||!b.sessionId||SESSION(b.sessionId)!==b.sessionId||typeof b.operationId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(b.operationId))return json(400,{error:'death-request'});
  await ensureExtractionSchema(db);const runId=RUN_ID(b.runId),run=await runOf(db,account,runId);if(!run||run.session_id!==b.sessionId)return soft('session');
  const payload=JSON.stringify({runId,sessionId:b.sessionId}),prior=await db.prepare('SELECT * FROM extraction_deaths WHERE account_id=? AND event=? AND operation_id=?').bind(account,EXTRACTION_EVENT,b.operationId).first();if(prior&&prior.payload!==payload)return soft('op-conflict');
  const eventId='death:'+crypto.randomUUID().replace(/-/g,'');
  const out=await db.batch([
   db.prepare(`INSERT INTO extraction_deaths(account_id,event,run_id,session_id,operation_id,payload,event_id,at)
    SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM extraction_runs WHERE id=? AND account_id=? AND event=? AND session_id=? AND status IN ('active','lost')) ON CONFLICT DO NOTHING`).bind(account,EXTRACTION_EVENT,runId,b.sessionId,b.operationId,payload,eventId,now,runId,account,EXTRACTION_EVENT,b.sessionId),
   ...lostStatements(db,{account,nonce:eventId,now,payout:!isShoreRun(run) && extractionPayoutEnabled(env),
    where:"id=? AND account_id=? AND event=? AND status='active' AND EXISTS(SELECT 1 FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=? AND event_id=?)",
    bind:[runId,account,EXTRACTION_EVENT,account,EXTRACTION_EVENT,runId,eventId]})
  ]);
  const fact=await db.prepare('SELECT * FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?').bind(account,EXTRACTION_EVENT,runId).first(),fresh=await runOf(db,account,runId),receipt=receiptOf(fresh);
  const conflict=await db.prepare('SELECT payload FROM extraction_deaths WHERE account_id=? AND event=? AND operation_id=?').bind(account,EXTRACTION_EVENT,b.operationId).first();if(conflict&&conflict.payload!==payload)return soft('op-conflict');
  if(!fresh||fresh.status==='active'||!receipt)return soft('death-unconfirmed');
  const death=fact?{eventId:fact.event_id,operationId:fact.operation_id,kind:'run.deathObserved',accountId:account,sessionId:fact.session_id,runId,committedAt:fact.at}:null;
  return json(200,{ok:true,runId,status:fresh.status,repeat:Number(out[0]?.meta?.changes)!==1,alreadyTerminal:!fact,death,receipt});
 }catch(e){return dbError(e);}
}

/* Explicit carried-loot discard. No new roll, stored item mutation, effect or currency entry. */
export const EXTRACTION_DROP_ABI='carried-drop-v1';
export async function handleExtractionDrop(request,env,{now=Date.now(),cfg=null}={}){
 try{
  if(!extractionEnabled(env))return json(503,{error:'disabled'});if(request.method!=='POST')return json(405,{error:'method'});
  const c=await gameContext(request,env,now,cfg);if(c.error)return c.error;const {db,account}=c;if(!account)return soft('signed-out');
  const b=await body(request,4096);if(!b||Object.keys(b).some(k=>!['runId','boxId','sessionId'].includes(k))||!RUN_ID(b.runId)||typeof b.boxId!=='string'||!/^b\d{1,3}$/.test(b.boxId)||typeof b.sessionId!=='string'||!b.sessionId||SESSION(b.sessionId)!==b.sessionId)return json(400,{error:'drop-request'});
  if(!Number.isFinite(now)||now<0)return json(400,{error:'clock'});await ensureExtractionSchema(db);
  const runId=RUN_ID(b.runId),run=await runOf(db,account,runId);if(!run||run.session_id!==b.sessionId||run.status!=='active'||now>run.expires_at)return soft('run');
  const takeOn=extractionTakeEnabled(env);
  const dropStmt=db.prepare(`UPDATE extraction_boxes SET state='dropped' WHERE run_id=? AND box_id=? AND state='carried'
   AND EXISTS(SELECT 1 FROM extraction_runs WHERE id=? AND account_id=? AND event=? AND session_id=? AND status='active' AND expires_at>=?)
   AND NOT EXISTS(SELECT 1 FROM extraction_closed_sessions WHERE account_id=? AND event=? AND session_id=?)
   AND NOT EXISTS(SELECT 1 FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?)${takeOn?' AND (SELECT COUNT(*) FROM extraction_pickups WHERE run_id=?)<?':''}`).bind(runId,b.boxId,runId,account,EXTRACTION_EVENT,b.sessionId,now,account,EXTRACTION_EVENT,b.sessionId,account,EXTRACTION_EVENT,runId,...(takeOn?[runId,PICKUP_CAP]:[]));
  // Take (flag-gated): the server, and only the server, creates the ground pickup in the same batch as the drop. With the flag on the
  // drop itself is refused ('pickup-cap', the item stays in the bag) once the run holds PICKUP_CAP pickups (team default, awaiting
  // the owner); the pickup INSERT repeats the cap and is conditional on the drop UPDATE's changes()=1.
  const out=takeOn?(await db.batch([dropStmt,db.prepare(`INSERT INTO extraction_pickups(run_id,pickup_id,account_id,tier,x,y,value,item_key,rarity,source,src_box_id,state,created_at)
   SELECT b.run_id,'g'||((SELECT COUNT(*) FROM extraction_pickups WHERE run_id=?)+1),?,b.tier,b.x,b.y,b.value,b.item_key,b.rarity,'drop',b.box_id,'ground',? FROM extraction_boxes b
   WHERE b.run_id=? AND b.box_id=? AND b.state='dropped' AND changes()=1 AND (SELECT COUNT(*) FROM extraction_pickups WHERE run_id=?)<?`).bind(runId,account,now,runId,b.boxId,runId,PICKUP_CAP)]))[0]:await dropStmt.run();
  if(Number(out?.meta?.changes)===1){if(!takeOn)return json(200,{ok:true,runId,boxId:b.boxId,state:'dropped'});const pk=await db.prepare('SELECT pickup_id FROM extraction_pickups WHERE run_id=? AND src_box_id=? ORDER BY created_at DESC,pickup_id DESC').bind(runId,b.boxId).first();return json(200,{ok:true,runId,boxId:b.boxId,state:'dropped',pickupId:pk?pk.pickup_id:null});}
  const row=await db.prepare('SELECT state FROM extraction_boxes WHERE run_id=? AND box_id=?').bind(runId,b.boxId).first();
  if(takeOn&&row?.state==='carried'&&Number((await db.prepare('SELECT COUNT(*) n FROM extraction_pickups WHERE run_id=?').bind(runId).first())?.n)>=PICKUP_CAP)return soft('pickup-cap');
  return soft(row?.state==='dropped'?'dropped':'drop-refused');
 }catch(e){return dbError(e);}
}
