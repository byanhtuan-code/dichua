// T039 profile showcase (spec ops/specs/SPEC-PROFILE-SHOWCASE-145-20261117.md, owner «ок» with the recommended answers).
// Additive fields of GET /api/profile/<nick>. Both server flags default OFF; with both OFF the response is unchanged.
//   PROFILE_V2_ENABLED     phase 1: region progress (owned species / total per region), the clan line (only while
//                          CLANS_ENABLED is 'true') and the season Duel rating. Read-only, from rows the server already has.
//   PROFILE_MEGAS_ENABLED  phase 2: `megas`, up to three Mega forms the owner chose in save.profile.megas, each published
//                          only when the server itself proves the account owns that form, plus `megaCount`.
// Ownership proof (T039 Review A): server rows only, read by one bounded query per source; never the upload, never a save
// field (no save receipt, no save stone mirror, no bare owned flag, no save.megaForms):
//   - C8 ledger (only while C8_MEGA_ENABLED is 'true'): the account's own event_claims 'mega' ownership rows (a spent stone
//     naming the dex, a legacy unlock, a typed form record, and the owner test-cycle rows; see c8OwnedSql for the bounds),
//     with the C8 ownership rule (knownOwned + testMegaOwned in server/c8-mega-typed-ledger.js). A Limited form counts only
//     when this ledger records it; the Limited receipts in the save are client-written and are not a proof here.
//   - A2 region stones, whatever MEGA_REGION_POOLS says (T094 rule: an issued and spent stone stays owned): mega_region_spend
//     'unlock'/'shiny' joined to its own issued mega_region_receipt of the stored save line, the rows rowOwnership in
//     server/mega-region-server.js reads. T094 (work/T094r) builds the unified A2 + C8 ownership check; it is not on main yet.
//     SWAP: when it lands, call its ownership function here instead of c8OwnedForms/a2OwnedForms.
// A shiny entry is published as shiny only when a proof source says shiny; otherwise it is published as normal.
import { REGION_DEX } from './pokedex-gens.js';
import { c8MegaEnabled } from './c8-release-policy.js';
import { seasonOf as duelSeason } from './duel-store.js';
import { DUEL } from './duel-config.js';
import { effectiveMegaTypedForms } from './c8-mega-stone-types.js';
import { testMegaOwned, TEST_MEGA_CYCLE, TEST_MEGA_RIGHT } from './c8-test-mega-reopen.js';

const on = v => v === true || v === 'true';
export const profileV2Enabled = env => on(env?.PROFILE_V2_ENABLED);
export const profileMegasEnabled = env => on(env?.PROFILE_MEGAS_ENABLED);
const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const SHOWCASE_MEGAS = 3;
// Display filter shared with the page (G.MegaForms.HIDDEN_FROM_LIST): never shown on a profile until introduced.
const HIDDEN_FORMS = Object.freeze(['382/f/0001']);
const FORM_RE = /^[1-9]\d{0,3}\/f\/\d{4}$/;

/* Owned species per region, from the same save the profile already reads for its species count. */
export function regionProgress(save) {
  const owned = record(save?.owned) ? save.owned : {};
  return REGION_DEX.regions.map(r => ({ id: r.id, owned: r.dex.filter(d => record(owned[d])).length, total: r.dex.length }));
}

/* The owner's choice as stored in the save: well-formed, distinct forms, cut to three before any proof. */
export function megaChoice(save) {
  const list = Array.isArray(save?.profile?.megas) ? save.profile.megas : [];
  const seen = new Set(), out = [];
  for (const m of list) {
    if (!record(m) || typeof m.form !== 'string' || !FORM_RE.test(m.form) || seen.has(m.form)) continue;
    seen.add(m.form); out.push({ form: m.form, shiny: m.shiny === true });
  }
  return out.slice(0, SHOWCASE_MEGAS);
}

/* Published entries: the choice filtered by proof; shiny only with a shiny proof. */
export function publicMegas(choice, proven) {
  return choice.filter(m => !HIDDEN_FORMS.includes(m.form) && proven.has(m.form))
    .map(m => ({ form: m.form, shiny: m.shiny && proven.get(m.form).shiny === true }));
}

export const OWNERSHIP_ROWS_MAX = 512;
async function tablesExist(db, names) {
  const rows = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN (${names.map(() => '?').join(',')})`).bind(...names).all()).results || [];
  return rows.length === names.length;
}
/* C8 reads (Review A cycle 3): both index-backed and bounded in what they read, not only in what they return.
 *  - points: exact primary-key lookups (event, account_id, kind, key) for the candidate forms only: legacy unlocks by dex, typed
 *    form records and the owner test-cycle rows by form key. At most 4 x the candidate count rows can exist.
 *  - stones: a primary-key range read of the account's 'mega-stone' rows, stopped after C8_STONE_SCAN_MAX rows inside the
 *    subquery; the spent ones (reward = dex) are kept outside it. More stones than the cap fail closed (forms past it not shown). */
export const C8_STONE_SCAN_MAX = 512;
export function c8OwnedSql(dexCount, formCount) {
  const marks = n => Array.from({ length: Math.max(1, n) }, () => '?').join(',');
  return {
    points: `SELECT kind, key, reward FROM event_claims WHERE event = 'mega' AND account_id = ? AND kind = 'mega-unlock' AND key IN (${marks(dexCount)})
      UNION ALL SELECT kind, key, reward FROM event_claims WHERE event = 'mega' AND account_id = ? AND kind IN ('mega-form-v2', ?, ?) AND key IN (${marks(formCount)})`,
    stones: `SELECT kind, key, reward FROM (SELECT kind, key, reward FROM event_claims WHERE event = 'mega' AND account_id = ? AND kind = 'mega-stone'
      ORDER BY key LIMIT ${C8_STONE_SCAN_MAX}) WHERE reward <> ''`
  };
}
/* C8: ownership rows only (no grants, spends or operations, no wallet), with the C8 knownOwned + testMegaOwned rule. */
export async function c8OwnedForms(db, account, env) {
  const out = new Map();
  if (!(await tablesExist(db, ['event_claims']))) return out;
  const forms = effectiveMegaTypedForms(env);
  if (!forms.length) return out;
  const dexes = [...new Set(forms.map(f => String(f.dex)))], keys = [...new Set(forms.map(f => f.formKey))], sql = c8OwnedSql(dexes.length, keys.length);
  const points = (await db.prepare(sql.points).bind(account, ...dexes, account, TEST_MEGA_CYCLE, TEST_MEGA_RIGHT, ...keys).all()).results || [];
  const stones = (await db.prepare(sql.stones).bind(account).all()).results || [];
  const list = [...points, ...stones];
  for (const f of forms) {
    const native = list.some(r => (r.kind === 'mega-stone' && r.reward === String(f.dex)) || (r.kind === 'mega-unlock' && r.key === String(f.dex)) || (r.kind === 'mega-form-v2' && r.key === f.formKey));
    if (testMegaOwned(list, f, native)) out.set(f.formKey, { shiny: false });
  }
  return out;
}
/* A2: spent unlock/shiny stones of this save line joined to their own issuance. The read itself is bounded (Review A cycle 2):
 * the inner query is a primary-key range scan of mega_region_spend (account_id, stone_id) over this save line's stone ids
 * ('mr:<created>:' up to 'mr:<created>;'), stopped after A2_SCAN_MAX rows; each kept row joins its receipt by primary key.
 * No index or table is added (no migration). An account with more spends on one save line than A2_SCAN_MAX fails closed:
 * forms past the cap are simply not shown. */
export const A2_SCAN_MAX = 2048;
export function a2OwnedSql() {
  return `SELECT s.form, s.use, r.shiny FROM (SELECT stone_id, use, form FROM mega_region_spend WHERE account_id = ? AND stone_id >= ? AND stone_id < ?
    ORDER BY stone_id LIMIT ${A2_SCAN_MAX}) s JOIN mega_region_receipt r ON r.id = s.stone_id AND r.account_id = ? AND r.form = s.form WHERE s.use IN ('unlock', 'shiny')`;
}
export async function a2OwnedForms(db, account, created) {
  const out = new Map();
  if (!Number.isSafeInteger(created) || !(await tablesExist(db, ['mega_region_spend', 'mega_region_receipt']))) return out;
  const from = 'mr:' + created + ':', to = 'mr:' + created + ';';
  const rows = (await db.prepare(a2OwnedSql()).bind(account, from, to, account).all()).results || [];
  for (const r of rows) out.set(r.form, { shiny: out.get(r.form)?.shiny === true || r.use === 'shiny' || !!r.shiny });
  return out;
}

/* formKey -> {shiny}: every form the server's own rows prove this account owns. A source that cannot be read proves nothing. */
export async function provenMegaForms(db, account, save, env) {
  const out = new Map();
  const add = (form, shiny) => { if (typeof form === 'string') out.set(form, { shiny: shiny === true || out.get(form)?.shiny === true }); };
  if (c8MegaEnabled(env)) {
    try { for (const [form, v] of await c8OwnedForms(db, account, env)) add(form, v.shiny); } catch { /* no C8 proof */ }
  }
  try { for (const [form, v] of await a2OwnedForms(db, account, record(save) ? save.created : null)) add(form, v.shiny); } catch { /* no A2 proof */ }
  return out;
}

/* The clan of the profile account, by index only (Review A cycle 2 P1). Same membership as the clan code's
 * COALESCE((SELECT tg_id FROM account_links WHERE google_id = m.account_id), m.account_id) = account, split into two indexed arms:
 * a membership row of the account itself (clan_members UNIQUE(account_id)) that no link maps elsewhere (account_links PRIMARY KEY),
 * and membership rows of Google ids linked to it (account_links_tg index, then clan_members by account_id). The linked ids read are
 * capped inside the subquery (CLAN_LINKS_MAX, an index range stopped early; tg_id is not unique), each probed by clan_members'
 * unique account_id index. More links than the cap fail closed (a membership past it is not shown). */
export const CLAN_LINKS_MAX = 16;
export function clanLineSql(withTag) {
  const cols = `c.id, c.name, c.icon${withTag ? ', c.tag' : ''}`;
  return `SELECT ${cols} FROM clan_members m JOIN clans c ON c.id = m.clan_id
      WHERE m.account_id = ? AND NOT EXISTS (SELECT 1 FROM account_links l0 WHERE l0.google_id = m.account_id) AND c.archived_at IS NULL
    UNION ALL SELECT ${cols} FROM (SELECT google_id FROM account_links WHERE tg_id = ? LIMIT ${CLAN_LINKS_MAX}) l JOIN clan_members m ON m.account_id = l.google_id
      JOIN clans c ON c.id = m.clan_id WHERE c.archived_at IS NULL LIMIT 2`;
}
async function clanLine(db, account) {
  try {
    const cols = new Set(((await db.prepare('PRAGMA table_info(clans)').all()).results || []).map(c => c.name));
    if (!(await tablesExist(db, ['account_links']))) return null;
    const rows = (await db.prepare(clanLineSql(cols.has('tag'))).bind(account, account).all()).results || [];
    if (rows.length !== 1) return null;   // none, or an unresolved linked pair: show nothing rather than guess
    const r = rows[0];
    return { id: String(r.id), name: String(r.name || ''), icon: String(r.icon || ''), tag: typeof r.tag === 'string' ? r.tag : '' };
  } catch { return null; }
}
async function duelRating(db, account, now) {
  try {
    const row = await db.prepare('SELECT rating FROM duel_ratings WHERE season = ? AND mode = ? AND account_id = ?').bind(duelSeason(now), DUEL.mode, account).first();
    return row && Number.isSafeInteger(row.rating) ? row.rating : null;
  } catch { return null; }
}

/* The additive fields for one profile response. {} while both flags are off. */
export async function profileShowcaseFields(db, account, save, env, now = Date.now()) {
  const out = {};
  if (profileV2Enabled(env)) {
    out.regions = regionProgress(save);
    out.clan = String(env?.CLANS_ENABLED ?? '').trim().toLowerCase() === 'true' ? await clanLine(db, account) : null;
    out.duelRating = await duelRating(db, account, now);
  }
  if (profileMegasEnabled(env)) {
    const proven = await provenMegaForms(db, account, save, env);
    out.megas = publicMegas(megaChoice(save), proven);
    out.megaCount = [...proven.keys()].filter(form => !HIDDEN_FORMS.includes(form)).length;
  }
  return out;
}
