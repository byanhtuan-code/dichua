// Clans V2 block 3 (level A): founding requirements and the capacity v2 configuration.
// Owner 17.11 (DECISIONS Q4): founding costs 5000 dust + play on 7 different days + 5 wins; seats 30, +10 per filled piggy bank, max 300.
// Dust lives only in the serialized save (saves.save $.coins). The founding debit, its receipt and the new clan are ONE D1 batch.
import { json } from './pt-game.js';

export const clanCapacityV2Enabled = env => String(env?.CLAN_CAPACITY_V2_ENABLED ?? '').trim().toLowerCase() === 'true';
export const clanFoundingV2Enabled = env => String(env?.CLAN_FOUNDING_V2_ENABLED ?? '').trim().toLowerCase() === 'true';

// Owner-approved numbers (Q4). FOUNDING_WINS_SOURCE (owner 17.11, DECISIONS): a "win" is a FINISHED RUN of the account, any mode,
// since the game's first day, counted only from server tables (FINISHED_RUNS_SQL). A client claim is never trusted.
// Founding never refunds its dust, also not on disband (owner 17.11): no code path credits clans_founding back.
export const CLAN_FOUNDING = Object.freeze({ version: 2, dustCost: 5000, distinctDays: 7, wins: 5, winsEnforced: true, winsSource: 'finished-runs',
  // Finished duels (duel_matches status 'done') also count. OPEN MAIN QUESTION: the owner said 'from the server runs table'; one team relay
  // says duels are approved, another says not approved. One switch: set false to count the runs table only.
  countDuels: true });

// Capacity v2 (spec §0.2/§0.3). Seats and step are the owner's numbers. The per-bank price is the §0.3 PROPOSAL and stays
// DISABLED until the owner says yes: `approved:false` makes expansionConfigV2() answer null, so the expansion routes stay closed
// ('expansion-draft') even with CLANS_EXPANSION_ENABLED=true. Enabling = flip `approved` in code (one config change, Review A).
// poolOnlyFromStep keeps the v1 rule (first step leader-payable, later steps pool-only) until the owner decides otherwise.
// Owner 17.11: price approved (round(5000 x seats / 30) to 100 dust); first bank may be paid by the leader alone, later banks pool-only (spec R2-5).
export const CLAN_CAPACITY_V2 = Object.freeze({ version: 2, initialCapacity: 30, maxCapacity: 300, capacityStep: 10, approved: true, poolOnlyFromStep: 1,
  price: seats => Math.round(5000 * seats / 30 / 100) * 100 });
export function expansionConfigV2(cfg = CLAN_CAPACITY_V2) {
  if (!cfg || cfg.approved !== true) return null;
  const { initialCapacity: i, maxCapacity: m, capacityStep: s } = cfg;
  if (![i, m, s].every(v => Number.isSafeInteger(v) && v > 0) || m <= i || (m - i) % s) return null;
  const n = (m - i) / s, dustPrices = Array.from({ length: n }, (_, k) => cfg.price(i + k * s));
  if (!dustPrices.every(v => Number.isSafeInteger(v) && v > 0)) return null;
  return { initialCapacity: i, maxCapacity: m, capacityStep: s, dustPrices, poolOnlyFromStep: cfg.poolOnlyFromStep, version: cfg.version };
}
// §0.2 seat mapping of migration 0034 (exported for the report and its test): 20/25 -> 30, 35 -> 40, 40 stays.
export const mapSeatsV2 = old => Math.max(30, Math.ceil(old / 10) * 10);

export async function capacityV2Installed(db) {
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='clan_capacity_meta'").first();
}
async function foundingInstalled(db) {
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='clans_founding'").first();
}

const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const ASSERT = 'INSERT INTO clan_exp_assert(ok,tag) SELECT CASE WHEN ';
const cond = (db, sql, tag, ...args) => db.prepare(ASSERT + sql + ' THEN 1 ELSE 0 END,?').bind(...args, tag);
const err = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
// Distinct UTC days with an accepted, unflagged run on any identity linked to the canonical account. Server timestamps only.
const DAYS_SQL = `SELECT COUNT(DISTINCT date(created_at/1000,'unixepoch')) FROM runs WHERE (account_id=? OR account_id IN (SELECT google_id FROM account_links WHERE tg_id=?)) AND flags=''`;
// Finished runs (owner 17.11), every server table that stores a finished run of the account or its linked aliases:
// - runs (migrations/0002_game.sql:4): one row per submitted run end, every mode (classic, daily, event; mode lives in build JSON,
//   server/profile-p2.js:6-10), and the per-player co-op history row (flags 'coop', server/pt-game.js:463). Rows the server flagged
//   'suspect' (plausibility gate or banned player, server/pt-game.js:463) are not counted.
// - duel_matches (migrations/0017_duel.sql:7-31): a duel counts once it is finished (status 'done'), for both sides a and b.
// Ranked co-op rows (coop_run_members, migrations/0023_coop_boards.sql:16) are NOT added: the same finished co-op run is already
// the member's 'coop' row in runs, so adding them would count it twice.
const ALIASES = '(SELECT ? UNION SELECT google_id FROM account_links WHERE tg_id=?)';
const FINISHED_RUNS_SQL = `SELECT (SELECT COUNT(*) FROM runs WHERE account_id IN ${ALIASES} AND flags IN ('','coop'))
  + (CASE WHEN EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='duel_matches')
      THEN (SELECT COUNT(*) FROM duel_matches WHERE status='done' AND (a IN ${ALIASES} OR b IN ${ALIASES})) ELSE 0 END)`;
const finishedRunsSql = async db => (CLAN_FOUNDING.countDuels && await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='duel_matches'").first())
  ? FINISHED_RUNS_SQL : `SELECT (SELECT COUNT(*) FROM runs WHERE account_id IN ${ALIASES} AND flags IN ('','coop'))`;
const runsBinds = (sql, account) => Array((sql.match(/\?/g) || []).length).fill(account);
const ledgerOf = save => {
  const l = save && save.clanLedger;
  return l && Number.isSafeInteger(l.seq) ? { seq: l.seq, debited: l.debited | 0, refunded: l.refunded | 0 } : { seq: 0, debited: 0, refunded: 0 };
};
async function readSave(db, account) {
  const row = await db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(account).first();
  if (!row) return null;
  let save; try { save = JSON.parse(row.save); } catch { return null; }
  return save && typeof save === 'object' && !Array.isArray(save) ? { rev: row.rev, save } : null;
}

// What the no-clan screen shows: cost, own dust, days played, wins (not enforced). Read-only.
export async function foundingStatus(db, account) {
  const row = await db.prepare(`SELECT (${DAYS_SQL}) AS n`).bind(account, account).first();
  const days = Number(row && row.n) || 0;
  const s = await readSave(db, account);
  const dust = s && Number.isSafeInteger(s.save.coins) ? s.save.coins : null;
  const runsSql = await finishedRunsSql(db);
  const runs = Number((await db.prepare(`SELECT (${runsSql}) AS n`).bind(...runsBinds(runsSql, account)).first())?.n) || 0;
  return { cost: CLAN_FOUNDING.dustCost, dust, saveRevision: s ? s.rev : null, days, daysNeeded: CLAN_FOUNDING.distinctDays,
    wins: { needed: CLAN_FOUNDING.wins, enforced: CLAN_FOUNDING.winsEnforced, have: runs, source: CLAN_FOUNDING.winsSource },
    ready: days >= CLAN_FOUNDING.distinctDays && runs >= CLAN_FOUNDING.wins && dust !== null && dust >= CLAN_FOUNDING.dustCost };
}

// Stored answer for a retried founding request with the same operation key (null when there is none).
export async function foundingReplay(db, { account, body: b }) {
  if (!b || !KEY.test(String(b.operationKey)) || !await foundingInstalled(db)) return null;
  const r = await db.prepare('SELECT f.clan_id,f.rev_after,c.name FROM clans_founding f JOIN clans c ON c.id=f.clan_id WHERE f.account_id=? AND f.op_key=?').bind(account, b.operationKey).first();
  if (!r) return null;
  return r.name.toLowerCase() === String(b.name).toLowerCase() ? json(200, { ok: true, replay: true, saveRevision: r.rev_after }) : err(409, 'idempotency-conflict');
}
// POST create under CLAN_FOUNDING_V2_ENABLED. body: {name, icon, operationKey, expectedSaveRevision}. name/icon are validated by the caller.
export async function foundClan(db, { account, body: b, now, capacity, identity = null, admit }) {
  if (!await foundingInstalled(db)) return err(503, 'founding-unavailable');
  if (!KEY.test(String(b.operationKey)) || !Number.isSafeInteger(b.expectedSaveRevision) || b.expectedSaveRevision < 0) return err(400, 'bad-body');
  const replay = () => foundingReplay(db, { account, body: b });
  const old = await replay(); if (old) return old;
  const status = await foundingStatus(db, account);
  if (status.days < CLAN_FOUNDING.distinctDays) return err(409, 'founding-days', { days: status.days, needed: CLAN_FOUNDING.distinctDays });
  if (status.wins.have < CLAN_FOUNDING.wins) return err(409, 'founding-runs', { runs: status.wins.have, needed: CLAN_FOUNDING.wins });
  const s = await readSave(db, account);
  if (!s || !Number.isSafeInteger(s.save.coins) || s.save.coins < CLAN_FOUNDING.dustCost) return err(409, 'insufficient-dust');
  const runsSql = await finishedRunsSql(db);
  if (s.rev !== b.expectedSaveRevision) return err(409, 'stale-save', { saveRevision: s.rev });
  // Only a validated write attempt consumes creation admission; replay and every pre-write refusal above are free.
  if (!await admit()) return json(200, { ok: false, error: 'rate' });
  const clan = crypto.randomUUID(), fid = crypto.randomUUID(), nonce = crypto.randomUUID(), cost = CLAN_FOUNDING.dustCost;
  const before = s.rev, after = s.rev + 1, l = ledgerOf(s.save), ledger = { seq: l.seq + 1, debited: l.debited + cost, refunded: l.refunded, op: fid };
  const st = [
    // Receipt first: every later statement is gated by its fresh nonce. Requirements are re-checked inside the batch.
    db.prepare(`INSERT INTO clans_founding(id,account_id,op_key,clan_id,cost,nonce,rev_before,rev_after,created_at,config_version)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE (${DAYS_SQL})>=? AND (${runsSql})>=?
        AND NOT EXISTS(SELECT 1 FROM clan_members m WHERE COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)=?)`)
      .bind(fid, account, b.operationKey, clan, cost, nonce, before, after, now, CLAN_FOUNDING.version, account, account, CLAN_FOUNDING.distinctDays, ...runsBinds(runsSql, account), CLAN_FOUNDING.wins, account),
    db.prepare(`UPDATE saves SET save=json_set(save,'$.coins',CAST(? AS INTEGER),'$.clanLedger',json(?)),rev=rev+1
      WHERE account_id=? AND rev=? AND json_type(save,'$.coins')='integer' AND json_extract(save,'$.coins')>=?
        AND EXISTS(SELECT 1 FROM clans_founding WHERE id=? AND nonce=?)`).bind(s.save.coins - cost, JSON.stringify(ledger), account, before, cost, fid, nonce),
    // Review A F1 (17.11): proof that THIS batch's UPDATE wrote the row, not just that some save reached rev+1. A cloud PUT that
    // landed between the read and this batch also reaches rev+1, but it can never carry this request's server-random id
    // (pt-cloud.js keeps the PREVIOUS clanLedger on a PUT), nor the debited coin value together with it.
    cond(db, `EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=? AND json_extract(save,'$.clanLedger.op')=? AND json_extract(save,'$.clanLedger.seq')=?
      AND json_extract(save,'$.coins')=?) AND EXISTS(SELECT 1 FROM clans_founding WHERE id=? AND nonce=?)`, 'founding-debit', account, after, fid, ledger.seq, s.save.coins - cost, fid, nonce),
    db.prepare(`INSERT INTO clans(id,name,icon,leader_account,created_at${capacity ? ',capacity' : ''}${identity ? ',tag,description' : ''}) SELECT ?,?,?,?,?${capacity ? ',?' : ''}${identity ? ',?,?' : ''} WHERE EXISTS(SELECT 1 FROM clans_founding WHERE id=? AND nonce=?)`)
      .bind(clan, b.name, b.icon, account, now, ...(capacity ? [capacity] : []), ...(identity ? [identity.tag, identity.description] : []), fid, nonce),
    db.prepare('INSERT INTO clan_members(account_id,clan_id,joined_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM clans_founding WHERE id=? AND nonce=?)').bind(account, clan, now, fid, nonce),
    cond(db, 'EXISTS(SELECT 1 FROM clan_members WHERE account_id=? AND clan_id=?)', 'founding-clan', account, clan)
  ];
  try { await db.batch(st); }
  catch (x) {
    const won = await replay(); if (won) return won;
    throw x;   // name taken / member / assertion: mapped by the caller; nothing was written (one transaction).
  }
  return json(200, { ok: true, saveRevision: after, cost });
}

// Precondition of migration 0034 (spec §0.2): refund every OPEN v1 piggy bank in full through the existing settlement path
// (expansionRefundPlan: one batch per campaign with a full-credit assertion), reason 'config-migration'. Completed steps are
// never refunded. Run by the operator against a database BEFORE applying 0034; 0034 refuses while any campaign is open.
export async function refundOpenCampaignsForMigration(db, { now, plan }) {
  const open = (await db.prepare("SELECT id FROM clan_expansions WHERE state='open' ORDER BY created_at,id").all()).results || [];
  const out = { refunded: [], blocked: [] };
  for (const { id } of open) {
    const p = await plan(db, { campaignId: id, state: 'cancelled', reason: 'config-migration', now });
    if (p.blocked) { out.blocked.push(id); continue; }
    if (!p.empty) { await db.batch(p.statements); out.refunded.push(id); }
  }
  return out;
}
