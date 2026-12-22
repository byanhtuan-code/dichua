// Extraction hub contracts (1.46, SPEC-EXTRACTION-U1-146-20261119 S1-S3): flags, the sale policy, the additive schema of
// migration 0048 and the account hooks. This module imports only the Extraction config modules, so the account owners
// (pt-game.js) can import it without an import cycle.
//
// Three flags, each OFF unless exactly 'true' (trimmed, any case) AND EXTRACTION_ENABLED is on:
//   EXTRACTION_PREP_ENABLED     S1: 'prep' read (gear the account may bring) and gear on 'start'.
//   EXTRACTION_STORAGE_ENABLED  S2: 'storage' read, and the hub sale priced by SELL_PCT with version/quote guards.
//   EXTRACTION_MARKET_ENABLED   S3: 'market' read; 'market-buy' additionally needs EXTRACTION_PAYOUT_ENABLED (it spends tokens).
// Flags OFF: none of the new ops is routed (400 operation-fields, exactly as on the base), start accepts only sessionId, the
// hub sale is the base code path, and no table of this module is created or written.
import { extractionEnabled } from './extraction-config.js';
import { EXTRACTION_MOVE_CONFIG } from './extraction-move-config.js';

const on = (env, name) => {
  const v = env && env[name];
  return typeof v === 'string' && v.trim().toLowerCase() === 'true' && extractionEnabled(env);
};
export const extractionPrepEnabled = (env = {}) => on(env, 'EXTRACTION_PREP_ENABLED');
export const extractionStorageEnabled = (env = {}) => on(env, 'EXTRACTION_STORAGE_ENABLED');
export const extractionMarketEnabled = (env = {}) => on(env, 'EXTRACTION_MARKET_ENABLED');

export const EXTRACTION_HUB_ABI = 'hub-contracts-v1';

export const EXTRACTION_HUB_POLICY = Object.freeze({
  // OWNER DECISION (DECISIONS 18.11 03:46 + 03:48, the owner): sale price = a static percent of the item value; SELL_PCT = 50.
  sellPct: 50,
  // The worn slots a brought item may fill: the gear kinds the server already rolls (extraction-move-config.js wornSlots;
  // ASSUMPTION there: a gear kind is its own slot). One item per slot.
  slots: EXTRACTION_MOVE_CONFIG.wornSlots,
  // ASSUMPTION A1 (no owner number): bringing gear is optional; a start with no gear is today's start.
  allowEmpty: true,
  // Read bound, not balance: at most this many rows are listed per read (the reply says truncated). No storage cap is enforced:
  // the chest size ("expand the chest with tokens", 13.11) has no owner number yet.
  listMax: 200
});

// Migration 0048 (number: next free after 0047; 0042-0047 are taken). Must equal migrations/0048_extraction_hub.sql exactly.
// extraction_market and extraction_market_days are copied byte for byte from EXTRACTION_SCHEMA_ECONOMY (extraction-schema.js),
// so the unrouted base market handler and the routed market contract share one set of rows.
export const EXTRACTION_SCHEMA_HUB = Object.freeze([
  `CREATE TABLE IF NOT EXISTS extraction_loadout (account_id TEXT NOT NULL, event TEXT NOT NULL, run_id INTEGER NOT NULL, item_id INTEGER NOT NULL, slot TEXT NOT NULL, item_key TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'in-run' CHECK(state IN ('in-run','returned','burned')), applied_at INTEGER NOT NULL, settled_at INTEGER, PRIMARY KEY(run_id, slot), UNIQUE(run_id, item_id))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS extraction_loadout_live ON extraction_loadout(item_id) WHERE state='in-run'`,
  `CREATE INDEX IF NOT EXISTS extraction_loadout_account ON extraction_loadout(account_id, event, state)`,
  `CREATE TABLE IF NOT EXISTS extraction_market (account_id TEXT NOT NULL, event TEXT NOT NULL, day TEXT NOT NULL, slot INTEGER NOT NULL, item_key TEXT NOT NULL, price INTEGER NOT NULL, sold INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', PRIMARY KEY(account_id, event, day, slot))`,
  `CREATE INDEX IF NOT EXISTS extraction_market_account ON extraction_market(account_id, day)`,
  `CREATE TABLE IF NOT EXISTS extraction_market_days (account_id TEXT NOT NULL, event TEXT NOT NULL, day TEXT NOT NULL, refresh_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(account_id, event, day))`
]);
export const EXTRACTION_HUB_TABLES = Object.freeze(['extraction_loadout', 'extraction_market', 'extraction_market_days']);

const ready = new WeakSet();
export async function ensureExtractionHubSchema(db) {
  if (ready.has(db)) return;
  await db.batch(EXTRACTION_SCHEMA_HUB.map(sql => db.prepare(sql)));
  ready.add(db);
}

/* Account delete: its own batch (the caller wraps it in try/catch), so a database without migration 0048 keeps the core
   Extraction delete intact. */
export function extractionHubDeleteStatements(db, account) {
  return EXTRACTION_HUB_TABLES.map(t => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(account));
}

/* Account link / whole-account transfer: server/extraction-account.js (every Extraction table, the hub tables included, in the
   account move's own batch; wired into the account owners' files by the glue patch of reports/EXTRACTION-CORRECTION-146-20261119). */

/* Item key grammar of the server rolls (pt-extraction.js itemFor/marketPlan): gear-<kind>-<r>, consumable-<kind>-<r>,
   salvage-<r>, key-vault-<r>, shard-cache-<r>. Anything else is listed with category 'other' and no slot. */
export function describeItem(itemKey, data) {
  const key = String(itemKey || ''), parts = key.split('-'), category = ['gear', 'consumable', 'salvage', 'key', 'shard'].includes(parts[0]) ? parts[0] : 'other';
  const tail = Number(parts[parts.length - 1]);
  const rarity = Number.isSafeInteger(tail) && tail >= 1 && tail <= 5 ? tail : (Number.isSafeInteger(data && data.rarity) ? data.rarity : null);
  const slot = category === 'gear' && parts.length === 3 && EXTRACTION_HUB_POLICY.slots.includes(parts[1]) ? parts[1] : null;
  return { category, rarity, slot };
}

/* The sale quote of a stored item: floor(value * sellPct / 100), where value is the item value the SERVER recorded when it
   created the row (data.value: the box value of a pocket copy). No recorded value -> null ("no price"): nothing is derived
   from rarity or from a buy price (ASSUMPTION A3, no owner value for market or spare-copy items). */
export function quoteOf(data, policy = EXTRACTION_HUB_POLICY) {
  if (data?.route === 'shore') return null;
  const value = data && data.value;
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  const q = Math.floor(value * policy.sellPct / 100);
  return q > 0 ? q : null;
}
export function parseData(text) {
  try { const d = JSON.parse(text); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; }
}
