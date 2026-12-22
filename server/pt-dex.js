// Region reward (DESIGN-C3-REGION-REWARD rev. 3): a fully collected region (generation) gives purple tickets once per account,
// plus its title, frame and mark, which the client derives from the same record. Exactly once by the event_claims primary key
// (event 'pokedex', kind 'region', key = region id); no new table. The reward is read back from the record, never recomputed.
import { archivedLine, archivedReply } from './pt-cloud.js';
import { json, soft, body, gameContext, playerRow, cloudSave, attempts, note, dbError } from './pt-game.js';
import { ensureEventSchema } from './pt-event.js';
import { REGION_DEX, REGION_BY } from './pokedex-gens.js';

// The one tuning knob: purple tickets per region. Owner decision 27.10 (3 per region); change only after playtests.
export const REGION_T10 = 3;
// Server guard, not balance: at most this many full-save checks per account and window on the "no record yet" path.
export const REGION_CHECKS = 6, REGION_CHECK_WINDOW = 10 * 60 * 1000;
const EVENT = 'pokedex', KIND = 'region';

const recordOf = (db, account, id) => db.prepare('SELECT reward, at FROM event_claims WHERE event = ? AND account_id = ? AND kind = ? AND key = ?')
  .bind(EVENT, account, KIND, id).first();
const answer = (status, id, row) => json(200, { ok: status === 'ok', ...(status === 'ok' ? {} : { error: status }), region: id, reward: JSON.parse(row.reward), at: row.at });

/* Whether every species of the region is in the cloud save's collection. */
export function regionComplete(save, id) {
  const r = REGION_BY[id], owned = (save && save.owned) || {};
  return !!r && r.dex.every(d => owned[d]);
}

/* Rate guard for the expensive path; a missing attempts table skips the guard instead of failing the claim. */
async function overLimit(db, account, now) {
  try {
    if (await attempts(db, account, KIND, REGION_CHECK_WINDOW, now) >= REGION_CHECKS) return true;
    await note(db, account, KIND, now).run();
  } catch (e) { if (!/no such table/i.test(String(e && e.message))) throw e; }
  return false;
}

/* POST /api/dex/region-claim {region, created}. Order: guest 401, archived line 409, unknown region, an existing record
   answers claimed with its reward before anything else is read, the rate guard, the cloud save check (locked), then one
   INSERT ... ON CONFLICT DO NOTHING; a lost race reads the winner's record back as claimed. */
export async function handleRegionClaim(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const b = await body(request); if (!b) return json(400, { error: 'bad-body' });
    const archived = await archivedLine(db, account, b.created);
    if (archived) return json(409, archivedReply(archived));
    const id = typeof b.region === 'string' && REGION_BY[b.region] ? b.region : null;
    if (!id) return json(400, { error: 'unknown-region' });
    await ensureEventSchema(db);
    const had = await recordOf(db, account, id);
    if (had) return answer('claimed', id, had);
    const pl = await playerRow(db, account);
    if (pl && pl.banned) return soft('locked');
    if (await overLimit(db, account, now)) return json(429, { error: 'slow-down' });
    if (!regionComplete(await cloudSave(db, account), id)) return soft('locked');
    const reward = { t10: REGION_T10, title: 'region-' + id, frame: 'region-' + id, catalog: REGION_DEX.digest };
    const r = await db.prepare('INSERT INTO event_claims(event, account_id, kind, key, reward, at) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(EVENT, account, KIND, id, JSON.stringify(reward), now).run();
    const row = await recordOf(db, account, id);
    return answer((Number(r.meta && r.meta.changes) || 0) === 1 ? 'ok' : 'claimed', id, row);
  } catch (e) { return dbError(e); }
}

/* GET /api/dex/regions: every region record of the account, also of a region later left out of the list (what was given
   stays given). Without the table yet the list is empty. */
export async function handleRegions(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    if (!c.account) return json(401, { error: 'signed-out' });
    let rows = [];
    try {
      rows = (await c.db.prepare('SELECT key, reward, at FROM event_claims WHERE event = ? AND account_id = ? AND kind = ? ORDER BY rowid')
        .bind(EVENT, c.account, KIND).all()).results || [];
    } catch (e) { if (!/no such table/i.test(String(e && e.message))) throw e; }
    return json(200, { ok: true, regions: rows.map(r => ({ region: r.key, reward: JSON.parse(r.reward), at: r.at })) });
  } catch (e) { return dbError(e); }
}

/* POST /api/me frame check for region-<id>: owned when the account has the region record. Any error means not owned. */
export async function regionFrameOk(db, account, frame) {
  try {
    const id = String(frame).replace(/^region-/, '');
    return !!(await recordOf(db, account, id));
  } catch { return false; }
}
