// Extraction hub read/write contracts for U1 (1.46, SPEC-EXTRACTION-U1-146-20261119 S1-S3), dispatched by the route
// (extraction-host.js) after it has authenticated the account and the run session; the account is never taken from the body.
//   prep        S1 read  {}                                         EXTRACTION_PREP_ENABLED
//   storage     S2 read  {}                                         EXTRACTION_STORAGE_ENABLED
//   market      S3 read  {}                                         EXTRACTION_MARKET_ENABLED
//   market-buy  S3 write {day, slot, itemKey, price, operationId}   EXTRACTION_MARKET_ENABLED + EXTRACTION_PAYOUT_ENABLED
// The hub sale (S2 write) stays the existing 'hubsell' op (pt-extraction-economy.js), priced by SELL_PCT under the storage flag.
// Replies are the handler bodies: {ok:true,...} or {ok:false, error}. Malformed args throw an upper-case code (route answers 400).
import { EXTRACTION_EVENT, SHORE_START_SQL, shoreEnabled, extractionWindow, extractionPhase, extractionRules, extractionPayoutEnabled } from './extraction-config.js';
import { ensureExtractionSchema } from './extraction-schema.js';
import { EXTRACTION_HUB_POLICY, ensureExtractionHubSchema, describeItem } from './extraction-hub-config.js';
import { settleLoadouts, storageSnapshot } from './extraction-loadout.js';
import { ensureMarketDay, marketView, balanceOf } from './pt-extraction.js';
import { dayOf } from './pt-game.js';

export const MARKET_BUY_FIELDS = Object.freeze(['day', 'slot', 'itemKey', 'price', 'operationId']);
const need = (ok, code) => { if (!ok) throw Error(code); };
const DAY = 86400000;
async function sha256Hex(text) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function ready(db) { await ensureExtractionSchema(db); await ensureExtractionHubSchema(db); }

/* S1: the gear the account may bring, the slots, and the revision the start must quote. */
export async function hubPrep({ db, account, now, env, args = {} }) {
  await ready(db); await settleLoadouts(db, account, now);
  const s = await storageSnapshot(db, account, { gearOnly: true, priorityId: args.itemId });
  const shore = shoreEnabled(env);
  const last = shore && await db.prepare(`SELECT id, status, finish_receipt FROM extraction_runs
    WHERE account_id = ? AND event = ? AND status <> 'active' AND json_extract(stats_json,'$.route') = 'shore'
    ORDER BY finished_at DESC, id DESC LIMIT 1`).bind(account, EXTRACTION_EVENT).first();
  let retryAt = now;
  if (shore) {
    const rules = extractionRules(), from = Math.floor(now / DAY) * DAY;
    const starts = await db.prepare(`SELECT MAX(${SHORE_START_SQL}) AS latest,
      COUNT(CASE WHEN ${SHORE_START_SQL} >= ? THEN 1 END) AS today FROM extraction_runs
      WHERE account_id = ? AND event = ? AND started_at >= ?`).bind(from,account,EXTRACTION_EVENT,from - rules.startGapMs).first();
    retryAt = Math.max(now, Number(starts.latest) + rules.startGapMs, starts.today >= rules.runsPerDay ? from + DAY : 0);
  }
  return { ok: true, ...(shore ? {waitMs:retryAt-now} : {}), ...(last ? {lastRun:{runId:last.id, accountId:account, status:last.status, receipt:JSON.parse(last.finish_receipt)}} : {}),
    revision: s.revision, slots: [...EXTRACTION_HUB_POLICY.slots], allowEmpty: EXTRACTION_HUB_POLICY.allowEmpty,
    items: s.items.map(({ itemId, itemKey, rarity, slot, version, state, runId }) => ({ itemId, itemKey, rarity, slot, version, state, runId })), truncated: s.truncated };
}

/* S2: every stored or in-run item with its version and nullable sale quote, the wallet balance and the sale policy. */
export async function hubStorage({ db, account, now, env }) {
  await ready(db); await settleLoadouts(db, account, now);
  const s = await storageSnapshot(db, account);
  return { ok: true, revision: s.revision, balance: await balanceOf(db, account), capacity: null,
    sale: { enabled: extractionPayoutEnabled(env), sellPct: EXTRACTION_HUB_POLICY.sellPct }, items: s.items, truncated: s.truncated };
}

function marketPhase(env, given, now) { return extractionPhase(extractionWindow(env, given), now); }
const withRarity = view => ({ ...view, offers: view.offers.map(o => ({ ...o, rarity: describeItem(o.itemKey).rarity })) });

/* S3 read: the day's five personal offers (created lazily, deterministic per account/day as on the base), the balance, the day
   identity and when it ends. Buying is possible only while the event is live and payout is on (canBuy). */
export async function hubMarket({ db, account, now, env, window: given, rules: overrides }) {
  const phase = marketPhase(env, given, now);
  if (phase === 'off' || phase === 'before') return { ok: false, error: 'closed' };
  await ready(db);
  const rules = extractionRules(overrides);
  await ensureMarketDay(db, account, now, rules);
  const view = withRarity(await marketView(db, account, now)), start = Date.parse(view.day + 'T00:00:00Z');
  return { ok: true, phase, canBuy: phase === 'live' && extractionPayoutEnabled(env), dayEndsAt: start + DAY, ...view };
}

/* S3 write. One db.batch whose statements chain on changes() (the pattern of hubsell): the debit row, the sold flag, the stored
   item and the operation reply commit together or not at all. The debit is conditional on the offer still being exactly what
   the client saw (day, slot, item key, price, unsold) and on the balance covering the price, so the balance never goes negative
   and an old tab after midnight or a refresh can only be refused. Same operationId + same payload -> the stored reply. */
export async function hubMarketBuy({ db, account, now, env, args, window: given, rules: overrides }) {
  const day = args.day, slot = args.slot, itemKey = args.itemKey, price = args.price, operationId = args.operationId;
  need(typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day), 'MARKET_DAY');
  need(Number.isSafeInteger(slot) && slot >= 0 && slot < 64, 'MARKET_SLOT');
  need(typeof itemKey === 'string' && /^[a-z0-9-]{1,64}$/.test(itemKey), 'MARKET_ITEM');
  need(Number.isSafeInteger(price) && price > 0, 'MARKET_PRICE');
  need(typeof operationId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(operationId), 'OPERATION_ID');
  if (!extractionPayoutEnabled(env)) return { ok: false, error: 'payout-disabled' };
  await ready(db);
  const key = [account, 'market-buy', operationId].join('|'), hash = await sha256Hex(JSON.stringify([day, slot, itemKey, price]));
  const same = async repeat => {
    const stored = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key = ?').bind(key).first();
    if (!stored) return null;
    return stored.payload_hash === hash ? { ...JSON.parse(stored.reply_json), repeat, balance: await balanceOf(db, account) } : { ok: false, error: 'op-conflict' };
  };
  const prior = await same(true); if (prior) return prior;
  const phase = marketPhase(env, given, now);
  if (phase !== 'live') return { ok: false, error: 'closed' };
  const rules = extractionRules(overrides);
  if (slot >= rules.market.offers) return { ok: false, error: 'offer' };
  if (day !== dayOf(now)) return { ok: false, error: 'stale-day' };
  await ensureMarketDay(db, account, now, rules);
  const offer = await db.prepare('SELECT item_key, price, sold FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND slot = ?').bind(account, EXTRACTION_EVENT, day, slot).first();
  if (!offer) return { ok: false, error: 'offer' };
  if (offer.item_key !== itemKey || Number(offer.price) !== price) return { ok: false, error: 'stale-offer' };
  if (offer.sold) return { ok: false, error: 'sold' };
  const ref = 'buy:' + day + ':' + slot;
  const OFFER = `SELECT 1 FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND slot = ? AND item_key = ? AND price = ? AND sold = 0`;
  let mine = false;
  try {
    const out = await db.batch([
      db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at) SELECT ?, ?, ?, 'market-buy', ?, ? WHERE
          EXISTS (${OFFER})
          AND (SELECT COALESCE(SUM(delta), 0) FROM extraction_ledger WHERE account_id = ? AND event = ?) >= ?
          AND NOT EXISTS (SELECT 1 FROM extraction_ledger WHERE account_id = ? AND event = ? AND reason = 'market-buy' AND ref = ?)
          AND NOT EXISTS (SELECT 1 FROM extraction_ops WHERE op_key = ?)`)
        .bind(account, EXTRACTION_EVENT, -price, ref, now, account, EXTRACTION_EVENT, day, slot, itemKey, price, account, EXTRACTION_EVENT, price, account, EXTRACTION_EVENT, ref, key),
      db.prepare(`UPDATE extraction_market SET sold = 1 WHERE account_id = ? AND event = ? AND day = ? AND slot = ? AND item_key = ? AND price = ? AND sold = 0 AND changes() = 1`)
        .bind(account, EXTRACTION_EVENT, day, slot, itemKey, price),
      db.prepare(`INSERT INTO extraction_items(account_id, event, item_key, state, data, source_ref, at)
          SELECT ?, ?, ?, 'stored', json_object('market', ?, 'slot', ?, 'price', ?), ?, ? WHERE changes() = 1`)
        .bind(account, EXTRACTION_EVENT, itemKey, day, slot, price, ref, now),
      db.prepare(`INSERT INTO extraction_ops(op_key, account_id, run_id, session_id, action, payload_hash, reply_json, nonce, created_at)
          SELECT ?, ?, 0, '', 'market-buy', ?, json_object('ok', json('true'), 'bought', json('true'), 'day', ?, 'slot', ?, 'itemKey', ?, 'price', ?,
            'itemId', (SELECT id FROM extraction_items WHERE account_id = ? AND source_ref = ?), 'operationId', ?), '', ? WHERE changes() = 1`)
        .bind(key, account, hash, day, slot, itemKey, price, account, ref, operationId, now)
    ]);
    mine = Number(out && out[3] && out[3].meta && out[3].meta.changes) === 1;
  } catch (e) {
    // A twin with the same operationId committed first: its PRIMARY KEY rolled this whole batch back.
    if (/UNIQUE|PRIMARY KEY|constraint/i.test(String(e && e.message))) { const again = await same(true); if (again) return again; }
    throw e;
  }
  const done = await same(!mine); if (done) return done;
  const fresh = await db.prepare('SELECT item_key, price, sold FROM extraction_market WHERE account_id = ? AND event = ? AND day = ? AND slot = ?').bind(account, EXTRACTION_EVENT, day, slot).first();
  if (!fresh || fresh.item_key !== itemKey || Number(fresh.price) !== price) return { ok: false, error: 'stale-offer' };
  if (fresh.sold) return { ok: false, error: 'sold' };
  return { ok: false, error: (await balanceOf(db, account)) < price ? 'balance' : 'stale-offer' };
}

export const HUB_HANDLERS = Object.freeze({ prep: hubPrep, storage: hubStorage, market: hubMarket, 'market-buy': hubMarketBuy });
export async function handleHubOp(op, ctx) {
  const fn = HUB_HANDLERS[op]; if (!fn) throw Error('HUB_OPERATION');
  return fn(ctx);
}
