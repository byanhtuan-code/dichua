// T117: server-held grants for /api/save. A grant is a reward the server issued for one save line and keeps in its own D1 row
// (no new table): a C8 Daily delivery (c8_daily_reward_deliveries, id 'd:'+id, effect {t1}) or a typed Mega unlock that wrote
// the save (event_claims mega-operation-v2, id 'm:'+key, no save effect: ownership lives in event_claims).
//
// Rules (server/pt-cloud.js applies them on every accepted same-line upload):
//  1. Rebase: an upload based on revision b while the stored save is at c > b is accepted on c only when EVERY revision in
//     (b, c] was written by a grant producer of this account (Daily credited_revision, typed unlock receipt.revision with a
//     spent stone). Those writes changed nothing but grant effects, the server-only c8Economy markers and the stamp, so the
//     upload loses nothing; any other write in between stays a normal 409.
//  2. Applied, by the server's own records, never by balances or markers:
//       - a held grant (its effect is not in the stored save): applied only if its id is in the upload's c8Grants;
//       - any other grant: applied if the upload is based on a revision at or after the one the producer wrote (it descends
//         from a save that holds the effect); otherwise (only possible through rule 1) it is not in the upload.
//     Every state change happens at an accepted upload, so the current row state is the state at the upload's base.
//  3. After the write: applied grants are acknowledged; the others become held (ack_revision / heldRev = the new revision) and
//     are returned to the page, which applies each one whose id its save lacks, records the id and uploads again.
// A held grant never blocks an upload or a producer; it waits, server-side, until a save that carries its id is accepted.
//
// Save generation (Review A #1749 P1-1): deleting the cloud save and uploading the same `created` line again starts the
// revisions over, so a revision number alone never names a grant write. A first upload that finds grant rows of this line
// (they belong to the deleted save) stores a server-owned c8Gen.since = its own time; only grants issued at or after `since`
// belong to the stored save (no c8Gen = 0: every grant is newer than the save). Within one generation each revision is
// written once, so a grant of this generation whose producer wrote revision r is the writer of r.
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const tables = async db => new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('c8_daily_reward_deliveries','event_claims')").all()).results || []).map(r => r.name));
const WRITES_MAX = 16;
export const genSince = save => (Number.isSafeInteger(save?.c8Gen?.since) ? save.c8Gen.since : 0);

export async function saveGrants(db, account, line, since = 0) {
  if (!Number.isSafeInteger(line)) return [];
  const have = await tables(db), out = [];
  if (have.has('c8_daily_reward_deliveries')) {
    for (const r of ((await db.prepare('SELECT id,state,credited_revision,ack_revision,original_reward,committed_at FROM c8_daily_reward_deliveries WHERE account_id=? AND save_created=?').bind(account, line).all()).results || [])) {
      let reward = null; try { reward = JSON.parse(r.original_reward); } catch { reward = null; }
      const t1 = isMap(reward) && Object.keys(reward).join() === 't1' && Number.isSafeInteger(reward.t1) && reward.t1 > 0 ? reward.t1 : null;
      if (!['committed', 'acknowledged', 'held'].includes(r.state) || !Number.isSafeInteger(r.credited_revision) || !(r.committed_at >= since)) continue;
      out.push({ kind: 'daily', row: r.id, id: 'd:' + r.id, wrote: r.credited_revision, held: r.state === 'held', heldRev: r.state === 'held' ? r.ack_revision : null,
        acked: r.state === 'acknowledged', t1, at: r.committed_at });
    }
  }
  if (have.has('event_claims')) {
    for (const r of ((await db.prepare("SELECT key,reward,at FROM event_claims WHERE event='mega' AND account_id=? AND kind='mega-operation-v2' AND json_extract(reward,'$.state')='committed' AND json_extract(reward,'$.intent.created')=?").bind(account, line).all()).results || [])) {
      let op = null; try { op = JSON.parse(r.reward); } catch { op = null; }
      const rev = op?.receipt?.revision;
      const at = Number.isSafeInteger(op?.receipt?.committedAt) ? op.receipt.committedAt : r.at;
      if (!Number.isSafeInteger(rev) || !(at >= since)) continue;
      // A unlock that found the form already owned wrote no save revision (receipt.stoneIds is empty then).
      const wroteSave = Array.isArray(op.receipt.stoneIds) && op.receipt.stoneIds.length > 0;
      out.push({ kind: 'mega', row: r.key, id: 'm:' + r.key, wrote: wroteSave ? rev : null, rev, held: Number.isSafeInteger(op.heldRev), heldRev: Number.isSafeInteger(op.heldRev) ? op.heldRev : null,
        acked: !!op.acknowledged, at });
    }
  }
  return out;
}

/* Review A on 084ec62a (P1-1, P1-2): a grant row is evidence about the STORED save only as far as it is tied to it. Rows of a
 * save that was deleted and uploaded again before generations existed name revisions of the deleted save. `belongs` keeps the
 * rows that can be the stored save's and marks how each is tied to it:
 *  - a row whose write revision is above the stored revision is not the stored save's: left out, never held, never acknowledged;
 *  - sure: issued at or after `since`, the time from which the server knows this very save has been stored (the generation row
 *    of `beside`, or the c8Gen stamp); null = not known, then no row is sure;
 *  - proven: it wrote the stored revision itself: the producer writes the save row and the grant row with one time, so the
 *    stored row's updated_at is the grant's time.
 * Only a sure or proven row is ever bridged (rule 1) or moved to held. */
export function belongs(grants, storedRev, since, updatedAt) {
  return grants.filter(g => (g.wrote ?? g.rev) <= storedRev).map(g => ({ ...g, sure: Number.isSafeInteger(since) && g.at >= since,
    proven: g.wrote === storedRev && Number.isSafeInteger(updatedAt) && g.at === updatedAt }));
}
// Rule 1. `grants` come from `belongs`, and the caller applies the rule only to an upload that names the stored generation
// (`beside`, below). Every bridged revision needs a sure writer (at most 16 revisions); where the server cannot be sure, one
// revision is bridged and only over the proven writer of the stored revision. Anything else is a normal conflict.
export function canRebase(grants, base, current) {
  if (!Number.isSafeInteger(base) || base < 1 || !(current > base) || current - base > WRITES_MAX) return false;
  const sure = new Set(grants.filter(g => g.sure).map(g => g.wrote).filter(Number.isSafeInteger));
  let all = true;
  for (let r = base + 1; r <= current; r++) if (!sure.has(r)) { all = false; break; }
  return all || (current - base === 1 && grants.some(g => g.proven && g.wrote === current));
}
/* Review A #1749 P1-3: the last accepted upload's id and the revision it became, kept OUTSIDE the save (the stored save stays
 * exactly what the page sent) in one event_claims row per account (event 'save', kind 'upload'; no new table). Written in the
 * same batch as the save, only if that write landed; read back in every /api/save answer so a page can tell its own write
 * even after grant producers changed the save on later revisions. Skipped where event_claims does not exist. */
const claimsReady = new WeakSet();
async function hasClaims(db) {
  if (claimsReady.has(db)) return true;
  const ok = !!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='event_claims'").first();
  if (ok) claimsReady.add(db);
  return ok;
}
/* Cycle 4 (#1755): what the server keeps BESIDE the save in event_claims (event 'save'; the stored save stays what the page sent):
 *  - kind 'gen', key 'cur': { gen } = the server time of the first upload that made the stored save, when a current page made
 *    it (an upload with an upload id; a save made by an older page stays generation 0, as every save made before). Deleting the cloud save and
 *    uploading again starts the revisions over, so a revision number alone does not say which save an upload descends from. Every
 *    /api/save answer to a current page carries `gen` (absent = 0); the page keeps it with its sync mark and sends it back, and rule 1 (rebase) is applied only to
 *    an upload that names the stored generation. A page that sends none counts as 0, the generation of a save made before this
 *    row existed, so an upload from a deleted save is never merged onto a newer one (#1755 P1-1).
 *    The row also holds `since`: the server time from which this very save is known to be stored (its creation, or for a save
 *    made before the row existed, the first accepted upload of a current page: gen stays 0, see seedStatements). Grants issued
 *    at or after `since` are surely the stored save's (`belongs`).
 *  - kind 'upload', key 'last': { id, rev, gen } of the last accepted upload (see above).
 * Both rows go with the save: the delete removes them in its own batch (forgetStatements). */
export async function beside(db, account) {
  if (!await hasClaims(db)) return { table: false, gen: null, since: null, upload: null };
  const rows = (await db.prepare("SELECT kind,reward FROM event_claims WHERE event='save' AND account_id=? AND ((kind='upload' AND key='last') OR (kind='gen' AND key='cur'))").bind(account).all()).results || [];
  const out = { table: true, gen: null, since: null, upload: null };
  for (const row of rows) {
    let v = null; try { v = JSON.parse(row.reward); } catch { v = null; }
    if (row.kind === 'gen' && Number.isSafeInteger(v?.gen)) { out.gen = v.gen; out.since = Number.isSafeInteger(v.since) ? v.since : v.gen > 0 ? v.gen : null; }
    if (row.kind === 'upload' && typeof v?.id === 'string' && Number.isSafeInteger(v.rev)) out.upload = { id: v.id, rev: v.rev, gen: Number.isSafeInteger(v.gen) ? v.gen : 0 };
  }
  return out;
}
// The generation of a stored save: its 'gen' row, else the c8Gen stamp of a save made over rows of a deleted one, else 0.
export const generationOf = (kept, save) => (Number.isSafeInteger(kept?.gen) ? kept.gen : genSince(save));
// The echo for an answer: only the last upload of the stored generation, never one ahead of the stored revision.
export const echoOf = (kept, gen, rev) => (kept?.upload && kept.upload.gen === gen && kept.upload.rev <= rev ? { id: kept.upload.id, rev: kept.upload.rev } : null);
const LANDED = 'EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=? AND save=?)';
/* The echo of an accepted upload, in the save batch. It is recorded only where the stored row is this revision and these bytes,
 * written at this request's time, AND the echo kept so far is of another generation or an earlier revision: of two concurrent uploads with the same bytes the one
 * answered 409 finds the other's echo on that very revision and leaves it (#1755 P1-3). */
export function uploadStatements(db, kept, account, id, rev, gen, json, now) {
  if (!kept?.table) return [];
  return [db.prepare(`INSERT INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'save',?,'upload','last',?,? WHERE ${LANDED} AND EXISTS(SELECT 1 FROM saves WHERE account_id=? AND updated_at=?) ON CONFLICT(event,account_id,kind,key) DO UPDATE SET reward=excluded.reward,at=excluded.at WHERE COALESCE(json_extract(event_claims.reward,'$.gen'),0)<>? OR COALESCE(json_extract(event_claims.reward,'$.rev'),0)<?`)
    .bind(account, JSON.stringify({ id, rev, gen }), now, account, rev, json, account, now, gen, rev)];
}
// A first upload names the new generation: recorded only if this very insert made the stored row (revision 1, these bytes, this time).
export function generationStatements(db, kept, account, gen, json) {
  if (!kept?.table) return [];
  return [db.prepare("INSERT INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'save',?,'gen','cur',?,? WHERE EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=1 AND save=? AND updated_at=?) ON CONFLICT(event,account_id,kind,key) DO UPDATE SET reward=excluded.reward,at=excluded.at")
    .bind(account, JSON.stringify({ gen, since: gen }), gen, account, json, gen)];
}
// A save stored before the row existed (generation 0): the first accepted upload of a current page records from when the server
// knows this save is the stored one. Never over an existing row; only if this very write landed.
export function seedStatements(db, kept, account, rev, json, now) {
  if (!kept?.table || kept.gen !== null) return [];
  return [db.prepare(`INSERT INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'save',?,'gen','cur',?,? WHERE ${LANDED} AND EXISTS(SELECT 1 FROM saves WHERE account_id=? AND updated_at=?) ON CONFLICT(event,account_id,kind,key) DO NOTHING`)
    .bind(account, JSON.stringify({ gen: 0, since: now }), now, account, rev, json, account, now)];
}
// With the save row gone, its generation and echo rows go too, in the delete's own batch (run after the save delete).
export async function forgetStatements(db, account) {
  if (!await hasClaims(db)) return [];
  return [db.prepare("DELETE FROM event_claims WHERE event='save' AND account_id=? AND kind IN ('gen','upload') AND NOT EXISTS(SELECT 1 FROM saves WHERE account_id=?)").bind(account, account)];
}
// A first upload: true when grant rows of this line exist (they belong to a deleted save of the same line).
export async function staleGrantsExist(db, account, line) {
  return (await saveGrants(db, account, line)).length > 0;
}

const idsOf = save => new Set(Array.isArray(save?.c8Grants) ? save.c8Grants.filter(x => typeof x === 'string') : []);
// Rule 2 for one grant. A Mega unlock with no save write counts from its receipt revision (the revision the page adopts).
export function applied(g, save, base) {
  if (idsOf(save).has(g.id)) return true;
  if (g.held) return false;
  return base >= (g.wrote ?? g.rev);
}

/* The settlement of one accepted upload: which grants are acknowledged, which are held, the statements that record it (run in
 * the same batch as the save write, effective only if that write landed: same revision and bytes) and the held list for the
 * answer. Mega rows already acknowledged (by the journal) are left alone. */
export function settle(db, account, grants, save, base) {
  const ack = [], hold = [];
  for (const g of grants) {
    if (g.kind === 'mega' && g.acked) continue;
    if (applied(g, save, base)) { if (!g.acked) ack.push(g); }
    // A grant not yet held is moved to held only when it is surely or provably the stored save's (`belongs`): a row of a deleted
    // save that merely names a revision this upload was rebased over is left exactly as it is, and is never paid again.
    else if (g.held || g.sure || g.proven) hold.push(g);
  }
  // Review A #1749 P1-2: the stored copy keeps only ids of grants that are still held after this write (none in practice: an id
  // in the upload acknowledges its grant). An acknowledged grant is then read by revision (rule 2), so its id is never needed
  // again; the page keeps its own list and never trims it, so no id the server can still return is ever lost.
  const still = new Set(hold.map(g => g.id));
  const kept = Array.isArray(save.c8Grants) ? [...new Set(save.c8Grants.filter(x => typeof x === 'string' && still.has(x)))] : [];
  if (kept.length) save.c8Grants = kept; else delete save.c8Grants;
  const landed = 'EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=? AND save=?)';
  return {
    held: rev => hold.map(g => wire(g, rev)),
    statements: (rev, json, now) => [
      ...ack.filter(g => g.kind === 'daily').map(g => db.prepare(`UPDATE c8_daily_reward_deliveries SET state='acknowledged',ack_revision=?,acknowledged_at=COALESCE(acknowledged_at,?) WHERE id=? AND account_id=? AND state IN ('committed','held') AND ${landed}`)
        .bind(rev, now, g.row, account, account, rev, json)),
      ...hold.filter(g => g.kind === 'daily').map(g => db.prepare(`UPDATE c8_daily_reward_deliveries SET state='held',ack_revision=? WHERE id=? AND account_id=? AND state IN ('committed','acknowledged','held') AND ${landed}`)
        .bind(rev, g.row, account, account, rev, json)),
      ...ack.filter(g => g.kind === 'mega').map(g => db.prepare(`UPDATE event_claims SET reward=json_remove(json_set(reward,'$.acknowledged',1,'$.ackAt',?),'$.heldRev') WHERE event='mega' AND account_id=? AND kind='mega-operation-v2' AND key=? AND json_extract(reward,'$.state')='committed' AND ${landed}`)
        .bind(now, account, g.row, account, rev, json)),
      ...hold.filter(g => g.kind === 'mega').map(g => db.prepare(`UPDATE event_claims SET reward=json_set(reward,'$.heldRev',?) WHERE event='mega' AND account_id=? AND kind='mega-operation-v2' AND key=? AND json_extract(reward,'$.state')='committed' AND COALESCE(json_extract(reward,'$.acknowledged'),0)=0 AND ${landed}`)
        .bind(rev, account, g.row, account, rev, json))
    ]
  };
}
// What the page needs to apply a held grant: its id, line-bound kind, effect and the revision it was held at.
const wire = (g, rev) => ({ id: g.id, kind: g.kind, heldRev: rev, ...(g.kind === 'daily' ? { t1: g.t1 } : {}) });
// GET: the grants held for the stored line (the page applies them once its copy is synced at or after heldRev).
export async function heldGrants(db, account, save) {
  return (await saveGrants(db, account, save?.created, genSince(save))).filter(g => g.held && !(g.kind === 'mega' && g.acked)).map(g => wire(g, g.heldRev));
}
