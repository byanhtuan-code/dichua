// Mega access A2: D1 tables of the server-paid region pull (server/mega-region-pull.js) and the save-route rule that
// keeps page-authored stones out. MAIN decisions 17.11.2026: the drop is rolled only by the server, inside the paid
// pull's single D1 batch; a save upload rolls nothing and never reads stats.pulls or megaRegion.pulls.

// Same statements as migrations/0042_mega_region_pools.sql (the route creates them if absent while the flag is on).
export const MEGA_REGION_SCHEMA = Object.freeze([
  'CREATE TABLE IF NOT EXISTS mega_region_counter (account_id TEXT NOT NULL, region TEXT NOT NULL, pulls INTEGER NOT NULL DEFAULT 0, drops INTEGER NOT NULL DEFAULT 0, miss INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (account_id, region))',
  'CREATE TABLE IF NOT EXISTS mega_region_receipt (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, region TEXT NOT NULL, form TEXT NOT NULL, shiny INTEGER NOT NULL, seq INTEGER NOT NULL, created INTEGER NOT NULL, UNIQUE (account_id, region, seq))',
  'CREATE TABLE IF NOT EXISTS mega_region_op (account_id TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, intent TEXT NOT NULL, receipt TEXT, error TEXT, at INTEGER NOT NULL, PRIMARY KEY (account_id, id))'
]);
const ready = new WeakSet();
export async function ensureMegaRegionSchema(db) {
  if (ready.has(db)) return;
  await db.batch(MEGA_REGION_SCHEMA.map(s => db.prepare(s)));
  ready.add(db);
}
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);

const tableExists = async (db, name) =>
  !!(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first());

/* Read only, never creates a table: the server's own A2 rows of one save line. `issued` holds the stones the paid pull
 * issued (mega_region_receipt), `spends` their one consumption (mega_region_spend), `counters` the D1 pity/sequence.
 * A stone id carries its save line ('mr:<created>:...'), so a stone of another line never counts here. Review A F2:
 * ownership, levels and stone state come only from these rows, never from an accepted upload. */
export async function a2Rows(db, account, created) {
  const prefix = 'mr:' + (created ?? 'na') + ':', issued = new Map(), spends = new Map(), counters = new Map();
  if (await tableExists(db, 'mega_region_receipt')) {
    for (const r of ((await db.prepare('SELECT id, region, form, shiny, seq FROM mega_region_receipt WHERE account_id = ?').bind(account).all()).results || []))
      if (typeof r.id === 'string' && r.id.startsWith(prefix)) issued.set(r.id, { id: r.id, region: r.region, form: r.form, shiny: !!r.shiny, at: r.seq });
  }
  if (issued.size && await tableExists(db, 'mega_region_counter')) {
    for (const r of ((await db.prepare('SELECT region, drops, miss FROM mega_region_counter WHERE account_id = ?').bind(account).all()).results || []))
      counters.set(r.region, { drops: r.drops, miss: r.miss });
  }
  if (issued.size && await tableExists(db, 'mega_region_spend')) {
    for (const r of ((await db.prepare('SELECT stone_id, op, use, form, dust FROM mega_region_spend WHERE account_id = ?').bind(account).all()).results || []))
      if (issued.has(r.stone_id) && r.form === issued.get(r.stone_id).form) spends.set(r.stone_id, { use: r.use, form: r.form, dust: r.dust, op: r.op });
  }
  return { issued, spends, counters };
}
/* T101: the bounded form of the A2 ownership read the C8 ledger needs (T094). a2Rows reads every receipt, counter and spend of
 * the account (cost grows with spend history); ownership needs only "has this form a spent unlock/shiny stone of this save
 * line", one probe per known form: an EXISTS on mega_region_spend, a range seek on the index (account_id, form, use, stone_id)
 * (migrations/0057, mega_region_spend_form) over this save line's stone ids ('mr:<created>:' up to 'mr:<created>;'), joined to
 * its receipt by primary key. A stone id carries its save line, so spends of older lines are outside the range and cost
 * nothing. One probe per form asked (the whole catalogue, no cap: owned forms are never reported unowned), each stops at its
 * first hit; no history scan. Same result as
 * rowOwnership(await a2Rows(...)).owned.keys() for the forms asked; works (slower) before the index migration is applied. */
// A2_PROBE_CHUNK = 5: D1 allows at most 5 terms in a compound SELECT (local SQLite allows more; Miniflare D1 enforces it).
export const A2_PROBE_CHUNK = 5;
export const A2_OWNED_PROBE_SQL = "SELECT ? AS form WHERE EXISTS(SELECT 1 FROM mega_region_spend s JOIN mega_region_receipt r ON r.id = s.stone_id AND r.account_id = s.account_id AND r.form = s.form WHERE s.account_id = ? AND s.form = ? AND s.use IN ('unlock', 'shiny') AND s.stone_id >= ? AND s.stone_id < ?)";
export async function a2OwnedFormKeys(db, account, created, formKeys) {
  const out = new Set();
  if (!Number.isSafeInteger(created) || !Array.isArray(formKeys)) return out;
  const keys = [...new Set(formKeys.filter(k => typeof k === 'string'))];
  if (!keys.length) return out;
  const tables = ((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('mega_region_spend','mega_region_receipt')").all()).results || []).length;
  if (tables !== 2) return out;
  const from = 'mr:' + created + ':', to = 'mr:' + created + ';';
  for (let i = 0; i < keys.length; i += A2_PROBE_CHUNK) {
    const part = keys.slice(i, i + A2_PROBE_CHUNK);
    const sql = part.map(() => A2_OWNED_PROBE_SQL).join(' UNION ALL ');
    const args = part.flatMap(k => [k, account, k, from, to]);
    for (const r of ((await db.prepare(sql).bind(...args).all()).results || [])) out.add(r.form);
  }
  return out;
}
/* Region ownership and level ids proven by server rows only: form -> {shiny}, form -> [stone ids] (Review A F2). */
export function rowOwnership(rows) {
  const owned = new Map(), levels = new Map();
  for (const [id, sp] of rows.spends) {
    const grant = rows.issued.get(id);
    if (sp.use === 'unlock') owned.set(sp.form, { shiny: owned.get(sp.form)?.shiny === true || grant.shiny === true });
    if (sp.use === 'shiny') owned.set(sp.form, { shiny: true });
    if (sp.use === 'level') levels.set(sp.form, [...(levels.get(sp.form) || []), id]);
  }
  return { owned, levels };
}

// Validate before merging: a spend may change use/used, never the server-issued grant identity. Every flag state, and
// only the issuance table is trusted (an accepted upload is never a grant). Read only.
export async function stoneIdentityConflict(db, account, save) {
  if (!isMap(save?.megaRegion?.stones)) return false;
  const { issued } = await a2Rows(db, account, save.created);
  for (const [id, stone] of Object.entries(save.megaRegion.stones)) {
    const trusted = issued.get(id);
    if (!trusted) continue; // Unknown IDs are removed by projectA2Save after the merge.
    if (!isMap(stone) || ['id', 'region', 'form', 'shiny', 'at'].some(k => stone[k] !== trusted[k])) return true;
  }
  return false;
}

/* Save route, after the merge, every flag state (Review A F1/F2): the stored megaRegion/megaLevel become the projection
 * of the server rows. A stone the paid pull never issued for this save line is dropped with its receipts; an issued
 * stone takes its identity from the issuance row and used/use/dust from its spend row (unspent without one); a level id
 * counts only when its spend row spent it as a level on that form; pity/sequence mirrors come from the D1 counter.
 * A save that never had either field is not touched (legacy identity). Nothing here writes D1. */
export async function projectA2Save(db, account, save) {
  const hasRegion = isMap(save?.megaRegion), hasLevel = isMap(save?.megaLevel);
  if (!hasRegion && !hasLevel) return;
  const rows = await a2Rows(db, account, save.created);
  if (hasRegion) {
    const d = save.megaRegion;
    const stones = isMap(d.stones) ? d.stones : (d.stones = {}), receipts = isMap(d.receipts) ? d.receipts : (d.receipts = {});
    for (const id of Object.keys(stones)) {
      const grant = rows.issued.get(id);
      if (!grant) { delete stones[id]; continue; }
      const sp = rows.spends.get(id), out = { ...(isMap(stones[id]) ? stones[id] : {}), id, region: grant.region, form: grant.form,
        shiny: grant.shiny, at: grant.at, used: !!sp, use: sp ? sp.use : null };
      if (sp?.use === 'dust') out.dust = sp.dust; else delete out.dust;
      stones[id] = out;
      if (sp) receipts['use:' + id] = { kind: sp.use, form: grant.form, shiny: grant.shiny, at: grant.at, ...(sp.use === 'dust' ? { dust: sp.dust } : {}) };
      else delete receipts['use:' + id];
    }
    for (const key of Object.keys(receipts)) {
      const id = key.startsWith('use:') ? key.slice(4) : key;
      if (!rows.issued.has(id) || !isMap(stones[id])) delete receipts[key];
    }
    for (const [region, c] of rows.counters) {
      if (!isMap(d.miss)) d.miss = {};
      if (!isMap(d.drops)) d.drops = {};
      if (Number.isSafeInteger(c.miss) && c.miss >= 0) d.miss[region] = c.miss;
      if (Number.isSafeInteger(c.drops) && c.drops >= 0) d.drops[region] = c.drops;
    }
  }
  if (hasLevel) {
    const L = save.megaLevel;
    for (const [form, row] of Object.entries(L)) {
      if (!isMap(row) || !Array.isArray(row.r)) { delete L[form]; continue; }
      // 'lim:' ids name Limited-ledger stones (MEGA_OLD_STONE_LEVELS, OFF); they count only with that ledger's own proof.
      row.r = [...new Set(row.r.filter(id => typeof id === 'string' && (id.startsWith('lim:') ||
        (rows.spends.get(id)?.use === 'level' && rows.spends.get(id).form === form))))];
    }
  }
  if (hasRegion) for (const [id, sp] of rows.spends) if (sp.use === 'level' && isMap(save.megaRegion.stones[id])) {
    if (!isMap(save.megaLevel)) save.megaLevel = {};
    const row = isMap(save.megaLevel[sp.form]) ? save.megaLevel[sp.form] : (save.megaLevel[sp.form] = { r: [] });
    if (!row.r.includes(id)) row.r.push(id);
  }
}

// 1.46 server stone spend (server/mega-region-spend.js); same statement as migrations/0043_mega_region_spend.sql.
export const MEGA_REGION_SPEND_SCHEMA = Object.freeze([
  'CREATE TABLE IF NOT EXISTS mega_region_spend (account_id TEXT NOT NULL, stone_id TEXT NOT NULL, op TEXT NOT NULL, use TEXT NOT NULL, form TEXT NOT NULL, dust INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (account_id, stone_id))'
]);
const spendReady = new WeakSet();
export async function ensureSpendSchema(db) {
  if (spendReady.has(db)) return;
  await ensureMegaRegionSchema(db);
  await db.batch(MEGA_REGION_SPEND_SCHEMA.map(s => db.prepare(s)));
  spendReady.add(db);
}

/* Save route fence, every flag state (Review A F2): every server-issued stone the upload shows as spent must have its
 * spend row with the same use. A page never spends a region stone locally, so anything else is refused before the save
 * changes. Read only: with no A2 table nothing was ever issued and nothing is checked. */
export async function unprovenStoneSpend(db, account, save) {
  if (!isMap(save?.megaRegion?.stones)) return false;
  const spent = Object.entries(save.megaRegion.stones).filter(([, s]) => isMap(s) && s.used === true);
  if (!spent.length) return false;
  const { issued, spends } = await a2Rows(db, account, save.created);
  return spent.some(([id, s]) => issued.has(id) && spends.get(id)?.use !== s.use);
}
