import { ensureEventSchema } from '../../../server/pt-event.js';
import { json, gameContext } from '../../../server/pt-game.js';
import { scWindow, scBoardRows, scBoardClanTags, scBest, SC_BOARD_SIZE } from '../../../server/sc-event.js';

/* GET /api/event/sc-board[?me=1]: top 100 in the R6 order, read-only after freeze.
   &me=1 adds this account's place even outside the top 100. */
export const onRequest = async ({ request, env }) => {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const url = new URL(request.url);
    const w = scWindow(env);
    if (!w) return json(200, { ok: true, enabled: false, rows: [], me: null });
    if (url.searchParams.has('id')) return json(400, { error: 'server-event' });
    const c = await gameContext(request, env);
    if (c.error) return c.error;

    if (c.account) await ensureEventSchema(c.db);
    const rows = await scBoardRows(c.db, w);
    const tags = await scBoardClanTags(c.db, rows);
    const shape = { ok: true, enabled: true, id: w.id, frozen: Date.now() >= w.freezeAt, top: SC_BOARD_SIZE,
      // Public rows carry no account id (it is the sign-in provider's id); rank, nick and the run numbers are enough. Display fields are a
      // read-only projection of existing profile and clan columns: the avatar as the trainer card reads it, and the clan tag if any.
      rows: rows.map((r, i) => ({ rank: i + 1, nick: r.nick || '', score: r.score,
        time: r.time_s, kills: r.kills, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny, frame: r.frame || '', avatarArt: r.avatar_art || '', partner: r.run_partner || 0,
        clanTag: tags.get(r.account_id) || '' })) };
    if (url.searchParams.get('me') !== '1') return json(200, shape);
    if (!c.account) return json(200, { ...shape, signedIn: false, me: null });
    const best = await scBest(c.db, w, c.account);
    return json(200, { ...shape, signedIn: true,
      me: best ? { rank: best.rank, score: best.score, time: best.time_s, kills: best.kills } : null });
  } catch (e) {
    return /quota|limit|exceeded/i.test(String(e && e.message)) ? json(503, { error: 'quota' }) : json(503, { error: 'unavailable' });
  }
};
