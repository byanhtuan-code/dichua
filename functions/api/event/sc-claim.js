import { ensureEventSchema } from '../../../server/pt-event.js';
import { json, body, gameContext } from '../../../server/pt-game.js';
import { scWindow, claimMilestone, claimPrize } from '../../../server/sc-event.js';

/* POST /api/event/sc-claim {kind:'milestone',key,pick?,created} | {kind:'prize',id,pick?,created}.
   The reward is applied to the save by the server in one batch with its receipt, so a double click, a
   retry, a reload or a second tab cannot apply it twice. 409 conflict means "reload the save and retry". */
export const onRequest = async ({ request, env }) => {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const w = scWindow(env);
    if (!w) return json(200, { ok: false, status: 'off' });
    const c = await gameContext(request, env);
    if (c.error) return c.error;
    if (!c.account) return json(401, { error: 'signed-out' });
    await ensureEventSchema(c.db);
    const b = await body(request);
    if (!b) return json(400, { error: 'bad-body' });
    const allowed = b.kind === 'milestone' ? ['kind','key','pick','created','rev'] : b.kind === 'prize' ? ['kind','id','pick','created','rev'] : [];
    if (!allowed.length || Object.keys(b).some(k => !allowed.includes(k)) || !Number.isSafeInteger(b.created) || b.created <= 0 || (b.rev !== undefined && (!Number.isSafeInteger(b.rev) || b.rev < 0)))
      return json(400, { error: 'claim-contract' });
    const created = Number.isSafeInteger(b.created) ? b.created : null;
    const pick = typeof b.pick === 'string' ? b.pick : null;
    const answer = b.kind === 'milestone'
      ? await claimMilestone(c.db, w, c.account, { key: String(b.key ?? ''), pick, created }, Date.now())
      : b.kind === 'prize'
        ? await claimPrize(c.db, w, c.account, { id: String(b.id ?? ''), pick, created }, Date.now())
        : { status: 'unknown' };
    if (answer.status === 'conflict') return json(409, { ok: false, ...answer });
    if (answer.status === 'granted' || answer.status === 'claimed') return json(200, { ok: true, ...answer });
    if (answer.status === 'off') return json(200, { ok: false, ...answer });
    return json(200, { ok: false, ...answer });
  } catch (e) {
    return /quota|limit|exceeded/i.test(String(e && e.message)) ? json(503, { error: 'quota' }) : json(503, { error: 'unavailable' });
  }
};
