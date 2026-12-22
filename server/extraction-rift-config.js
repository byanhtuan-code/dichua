// Extraction rift proof (SPEC-EXTRACTION-RIFT-PROOF-20261118, the owner 19.11 default answers): flag, op fields and the additive schema.
// The server is the only source of rift encounters. A chest needs an open encounter that this server issued for this run and
// session, consumed once, after a server-timed fight net of pause. Combat still runs in the browser, so this bounds a cheater
// to what a fast honest player gets (3 chests per run, the owner 19.11 Q1); it does not prove the fight itself.
// Flag OFF: the rift ops are not routed (400 operation-fields, exactly as on the base), no rift table is created or written.
import { extractionEnabled } from './extraction-config.js';
import { extractionTakeEnabled } from './extraction-take-config.js';

export function extractionRiftProofEnabled(env = {}) {
  const v = env && env.EXTRACTION_RIFT_PROOF_ENABLED;
  return typeof v === 'string' && v.trim().toLowerCase() === 'true' && extractionEnabled(env) && extractionTakeEnabled(env);
}

// Op fields routed by the host only while the proof flag is on. The legacy unproven 'rift' op is never routed.
export const RIFT_PROOF_FIELDS = Object.freeze({
  'rift-open': Object.freeze(['runId', 'openId', 'x', 'y']),
  'rift-claim': Object.freeze(['runId', 'encounterId', 'elapsedMs', 'kills', 'bossHp']),
  'rift-close': Object.freeze(['runId', 'encounterId'])
});
export const RIFT_PROOF_CONFIG_VERSION = 1;

export const EXTRACTION_SCHEMA_RIFT = Object.freeze([
  `CREATE TABLE IF NOT EXISTS extraction_rift_encounters (run_id INTEGER NOT NULL, encounter_id TEXT NOT NULL, account_id TEXT NOT NULL, session_id TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','won','lost','expired')), opened_at INTEGER NOT NULL, paused_ms_at_open INTEGER NOT NULL, won_at INTEGER, x INTEGER NOT NULL, y INTEGER NOT NULL, PRIMARY KEY(run_id, encounter_id))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS extraction_rift_one_open ON extraction_rift_encounters(run_id) WHERE state='open'`,
  `CREATE TABLE IF NOT EXISTS extraction_rift_receipts (account_id TEXT NOT NULL, run_id INTEGER NOT NULL, encounter_id TEXT NOT NULL, pickup_id TEXT NOT NULL, nonce TEXT NOT NULL UNIQUE, fight_ms INTEGER NOT NULL, config_version INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(account_id, run_id, encounter_id))`
]);
export const EXTRACTION_RIFT_TABLES = Object.freeze(['extraction_rift_encounters', 'extraction_rift_receipts']);

const ready = new WeakSet();
export async function ensureExtractionRiftSchema(db) {
  if (ready.has(db)) return;
  await db.batch(EXTRACTION_SCHEMA_RIFT.map(sql => db.prepare(sql)));
  ready.add(db);
}

/* Account delete: kept apart from extractionDeleteStatements so a database without these flag-gated tables cannot abort the
   core delete batch; the caller runs it in its own try/catch. */
export function extractionRiftDeleteStatements(db, account) {
  return EXTRACTION_RIFT_TABLES.map(t => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(account));
}
