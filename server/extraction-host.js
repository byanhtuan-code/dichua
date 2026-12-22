// Production Extraction route: POST /api/extraction-host/bootstrap and /api/extraction-host/run.
// Derived from the accepted stand adapter (route.mjs of the 0ca1fe7 package) with the loopback gate replaced by the
// real site origin. Every write stays in the accepted handlers (pt-extraction.js, pt-extraction-move.js); this file only
// authenticates, binds a run session to the signed-in account and dispatches. EXTRACTION_ENABLED must be 'true',
// otherwise every call answers 503 before any auth, schema or database work.
import { cloudConfig, seal, unseal, readCookie } from './pt-cloud.js';
import { boundedText } from './body-limit.js';
import { gameContext, dbError } from './pt-game.js';
import * as X from './pt-extraction.js';
import * as M from './pt-extraction-move.js';
import * as T from './pt-extraction-take.js';
import * as E from './pt-extraction-economy.js';
import { extractionTakeEnabled, TAKE_FIELDS } from './extraction-take-config.js';
import { shoreEnabled, extractionEnabled, extractionPayoutEnabled, EXTRACTION_DRAFT } from './extraction-config.js';
import { createRunService } from './extraction-run-service.mjs';
import { handleExtractionPause, PAUSE_FIELDS } from './pt-extraction-pause.js';
import { handleExtractionRiftOpen, handleExtractionRiftClaim, handleExtractionRiftClose, riftProofPayload } from './pt-extraction-rift.js';
import { extractionRiftProofEnabled, ensureExtractionRiftSchema, RIFT_PROOF_FIELDS } from './extraction-rift-config.js';
import { extractionPrepEnabled, extractionStorageEnabled, extractionMarketEnabled, ensureExtractionHubSchema } from './extraction-hub-config.js';
import { handleHubOp, MARKET_BUY_FIELDS } from './pt-extraction-hub.js';

export const SESSION_PURPOSE = 'extraction-host';
const answer = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const HANDLERS = {
  start: X.handleExtractionStart, open: X.handleExtractionOpen, evac: X.handleExtractionStandStart, finish: X.handleExtractionFinish,
  abandon: X.handleExtractionAbandon, close: X.handleExtractionCloseSession, death: X.handleExtractionDeath, drop: X.handleExtractionDrop,
  move: M.handleExtractionMove, equip: M.handleExtractionMove, unequip: M.handleExtractionMove,
  take: T.handleExtractionTake,
  'rift-open': handleExtractionRiftOpen, 'rift-claim': handleExtractionRiftClaim, 'rift-close': handleExtractionRiftClose,
  pause: handleExtractionPause, resume: handleExtractionPause,
  sell: E.handleExtractionSell, hubsell: E.handleExtractionHubSell
};
// Sales are routed only while EXTRACTION_PAYOUT_ENABLED is on (like move/equip behind their flag); with it off they are 400 operation-fields.
const SALE_FIELDS = { sell: [...E.SELL_FIELDS], hubsell: [...E.HUBSELL_FIELDS] };
const FIELDS = {
  start: ['sessionId', 'route'], recover: ['sessionId'], open: ['runId', 'boxId', 'keyItemId', 'opId'], view: ['runId'], evac: ['runId', 'window'],
  finish: ['runId', 'window'], abandon: ['runId', 'sessionId'], close: ['runId'], death: ['runId', 'operationId'], drop: ['runId', 'boxId'],
  pause: PAUSE_FIELDS.pause, resume: PAUSE_FIELDS.resume
};

export async function handleExtractionHost(request, env, { now = Date.now(), cfg: given = null, window } = {}) {
  if (!extractionEnabled(env)) return answer(503, { error: 'disabled' });
  if (X.EXTRACTION_DROP_ABI !== 'carried-drop-v1' || X.EXTRACTION_DEATH_ABI !== 'death-fact-v1' || X.EXTRACTION_OPEN_ABI !== 'key-operation-v1' ||
    X.EXTRACTION_CLOSE_ABI !== 'session-close-v1' || typeof X.publicExtractionBoxType !== 'function') return answer(503, { error: 'native-open-abi-missing' });
  let u; try { u = new URL(request.url); } catch { return answer(400, { error: 'url' }); }
  if (request.method !== 'POST') return answer(405, { error: 'method' });
  if (!['/api/extraction-host/bootstrap', '/api/extraction-host/run'].includes(u.pathname)) return answer(404, { error: 'route' });
  try {
    const cfg = given || cloudConfig(env), at = now;
    if (!Number.isFinite(at) || at < 0) throw Error('SERVER_CLOCK');
    // The site origin only, in the URL and in the Origin header (CSRF), before auth or schema.
    if (!cfg.enabled || u.origin !== cfg.origin || request.headers.get('Origin') !== cfg.origin) return answer(403, { error: 'origin' });
    const auth = await gameContext(request, env, at, cfg);
    if (auth.error) return auth.error;
    if (!auth.account) return answer(401, { error: 'auth' });
    const text = await boundedText(request, 8192);
    if (text === null || text.length > 8192) return answer(413, { error: 'body' });
    let body; try { body = JSON.parse(text); } catch { return answer(400, { error: 'json' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return answer(400, { error: 'body' });
    if (u.pathname.endsWith('/bootstrap')) {
      if (Object.keys(body).length) return answer(400, { error: 'bootstrap-fields' });
      await X.ensureExtractionSchema(auth.db);
      const sessionId = crypto.randomUUID();
      const cookiePayload = await unseal(cfg.sessionSecret, 'session', readCookie(request.headers.get('Cookie'), cfg.secure ? '__Host-pt_session' : 'pt_session'), at);
      if (!cookiePayload) return answer(401, { error: 'auth' });
      // The session token lives no longer than the signed-in cookie (e) and is never a reward or admission token.
      const sessionToken = await seal(cfg.sessionSecret, SESSION_PURPOSE, { a: auth.account, s: sessionId, e: cookiePayload.e });
      return answer(200, { sessionId, sessionToken, now: at });
    }
    const token = await unseal(cfg.sessionSecret, SESSION_PURPOSE, request.headers.get('X-Extraction-Session'), at);
    if (!token || token.a !== auth.account || typeof token.s !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token.s)) return answer(403, { error: 'session' });
    const moveOn = M.extractionMoveEnabled(env), takeOn = extractionTakeEnabled(env), riftOn = extractionRiftProofEnabled(env);
    // 1.46 hub contracts (pt-extraction-hub.js): each op is routed only with its own flag; OFF they are 400 operation-fields.
    const prepOn = extractionPrepEnabled(env), storageOn = extractionStorageEnabled(env), marketOn = extractionMarketEnabled(env), payOn = extractionPayoutEnabled(env);
    const HUB = { ...(prepOn ? { prep: shoreEnabled(env) ? ['itemId'] : [] } : {}), ...(storageOn ? { storage: [] } : {}), ...(marketOn ? { market: [] } : {}), ...(marketOn && payOn ? { 'market-buy': [...MARKET_BUY_FIELDS] } : {}) };
    // Rift ops are routed only with the rift proof flag (which needs take); OFF they are 400 operation-fields like any unknown op.
    const allowed = { ...FIELDS, ...(moveOn ? M.MOVE_FIELDS : {}), ...(takeOn ? TAKE_FIELDS : {}), ...(riftOn ? RIFT_PROOF_FIELDS : {}), ...(payOn ? SALE_FIELDS : {}),
      ...(payOn && storageOn ? { hubsell: [...E.HUBSELL_FIELDS_STORAGE] } : {}), ...(prepOn ? { start: ['sessionId', 'route', 'gear', 'revision', 'operationId'] } : {}), ...HUB };
    if (Object.keys(body).some(k => !['op', 'args'].includes(k)) || !Object.hasOwn(allowed, body.op) || !body.args || typeof body.args !== 'object' ||
      Array.isArray(body.args) || Object.keys(body.args).some(k => !allowed[body.op].includes(k))) return answer(400, { error: 'operation-fields' });
    if (body.args.sessionId !== undefined && body.args.sessionId !== token.s) return answer(403, { error: 'session' });
    if (moveOn || takeOn) { await X.ensureExtractionSchema(auth.db); if (moveOn) await M.ensureMoveSchema(auth.db); if (riftOn) await ensureExtractionRiftSchema(auth.db); }
    if (prepOn) { await X.ensureExtractionSchema(auth.db); await ensureExtractionHubSchema(auth.db); }
    if (Object.hasOwn(HUB, body.op)) {
      // Hub reads and the market buy are account-scoped, not bound to a run: no run service, no run view.
      const reply = await handleHubOp(body.op, { db: auth.db, account: auth.account, now: at, env, window, args: body.args });
      return answer(200, { accountId: auth.account, sessionId: token.s, now: at, reply, run: null });
    }
    if (body.op === 'hubsell') {
      // Hub sale: not bound to a run, so it does not go through the run service (which reads a run view first).
      const req = new Request(u.origin + '/api/extraction/hubsell', { method: 'POST', headers: { Cookie: request.headers.get('Cookie') || '', Origin: u.origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body.args, sessionId: token.s }) });
      const reply = await (await E.handleExtractionHubSell(req, env, { now: at, cfg })).json();
      return answer(200, { accountId: auth.account, sessionId: token.s, now: at, reply, run: null });
    }
    const service = createRunService({
      prepEnabled: prepOn, moveEnabled: moveOn, movePayload: M.movePayload, takeEnabled: takeOn, takePayload: T.takePayload, riftEnabled: riftOn, riftPayload: riftProofPayload, EXTRACTION_ENABLED: true, db: auth.db, accountId: auth.account, sessionId: token.s,
      now: () => at, rules: EXTRACTION_DRAFT, publicBoxType: (run, box) => X.publicExtractionBoxType(run, box, EXTRACTION_DRAFT),
      invoke: async (op, payload) => {
        const fn = HANDLERS[op]; if (!fn) throw Error('NATIVE_HANDLER');
        const req = new Request(u.origin + '/api/extraction/' + op, { method: 'POST', headers: { Cookie: request.headers.get('Cookie') || '', Origin: u.origin, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        return (await fn(req, env, { now: at, cfg, window })).json();
      }
    });
    return answer(200, await service.call(body.op, body.args));
  } catch (error) {
    // Validation codes (need() in the run service and pause/move payloads, upper-case words) are the client's 400; anything else
    // is a database or runtime fault: 503 quota/unavailable with no raw message (pt-game.js dbError).
    const code = String(error && error.message);
    if (/^[A-Z][A-Z0-9_]{2,}$/.test(code)) return answer(400, { error: code });
    return dbError(error);
  }
}
