import { readCanonicalAppearance } from '../../../server/sc-appearance.js';
import { ensureEventSchema } from '../../../server/pt-event.js';
import { json, gameContext } from '../../../server/pt-game.js';
import { scWindow, scStateShape, scProgress, scBest, scClaimsOf } from '../../../server/sc-event.js';

/* GET /api/event/sc-state[?me=1]: public rules/window; &me=1 adds this account's charge and
   true place (computed over the whole ledger, not only the board). OFF returns enabled:false and no rows. */
export const onRequest = async ({ request, env }) => {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const url = new URL(request.url);
    const w = scWindow(env);
    if (!w) return json(200, { enabled: false, me: null });
    if (url.searchParams.has('id')) return json(400, { error: 'server-event' });
    const shape = scStateShape(w, Date.now());
    if (url.searchParams.get('me') !== '1') return json(200, shape);
    const c = await gameContext(request, env);
    if (c.error) return c.error;

    if (!c.account) return json(200, { ...shape, signedIn: !!c.account, me: null });
    await ensureEventSchema(c.db);
    const progress = await scProgress(c.db, w, c.account);
    const best = await scBest(c.db, w, c.account);
    const appearance = await readCanonicalAppearance(c.db, c.account);
    const claims = await scClaimsOf(c.db, w, c.account, shape.now);
    return json(200, { ...shape, signedIn: true, me: { appearance, charge: progress.charge,
      rank: best ? best.rank : null, score: best ? best.score : 0, time: best ? best.time_s : 0, kills: best ? best.kills : 0, claims } });
  } catch (e) {
    return /quota|limit|exceeded/i.test(String(e && e.message)) ? json(503, { error: 'quota' }) : json(503, { error: 'unavailable' });
  }
};
