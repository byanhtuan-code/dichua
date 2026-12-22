// POST /api/gengar/code: Gengar creates or disables promo codes for Discord staff. LEVEL A (writes reward codes).
// Spec: SPEC-GENGAR-CODE-CREATE-20261118.md
// - OFF unless GENGAR_CODE_CREATE_ENABLED === 'true'; every auth failure answers 404 like an unknown route.
// - Signed: X-Gengar-Ts (unix seconds, +-300 s) and X-Gengar-Sig = hex HMAC-SHA256(GENGAR_GAME_SECRET, ts + "\n" + rawBody).
// - Staff: actor_discord_id must be in GENGAR_STAFF_DISCORD_IDS (comma list), checked here, not only by slash permission.
// - Rewards and limits mirror the admin panel's promo-create (server/pt-game.js adminAction): cleanReward whitelist,
//   max_uses > 0 or 0 = unlimited, expires_at > 0 or 0 = never, note up to 200 chars. No extra caps (owner 18.11).
// - Idempotent by code: an existing code is never changed. Replays of a request_id return the stored answer.
// - Claims (handlePromo) are untouched. Every write and every denial leaves one admin_log row.
import { cleanReward } from './pt-game.js';

const SKEW_S = 300;
const CODE = /^[A-Z0-9-]{3,32}$/;
const SNOWFLAKE = /^\d{17,20}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' } });
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

const hexBytes = h => (/^[0-9a-f]{64}$/i.test(h) ? new Uint8Array(h.match(/../g).map(b => parseInt(b, 16))) : null);
async function signatureOk(secret, ts, sigHex, raw) {
  const sig = hexBytes(String(sigHex || ''));
  if (!sig) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(`${ts}\n${raw}`));  // constant-time
}
export async function signGengar(secret, ts, raw) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}\n${raw}`)))].map(b => b.toString(16).padStart(2, '0')).join('');
}

const SCHEMA = 'CREATE TABLE IF NOT EXISTS gengar_requests (request_id TEXT PRIMARY KEY, actor TEXT NOT NULL, op TEXT NOT NULL, code TEXT NOT NULL, status INTEGER NOT NULL, answer TEXT NOT NULL, at INTEGER NOT NULL)';
const PENDING_STALE_MS = 60_000;  // a claim left by a crashed run (its batch never committed) can be retaken
// Claim age is measured by the database clock at the moment each statement runs, never by the request's captured now:
// a request held anywhere (even inside its own write batch) past the lease cannot write.
const DB_NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
// Same generator and alphabet as the admin panel's promo-create (server/pt-game.js code8).
const code8 = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(8)); return [...r].map(x => a[x % a.length]).join(''); };

/* Exactly-once per request_id:
   1. Claim the id (status 0) before any effect: a random claim token kept in the pending row's answer, and a
      lease start (at) from the database clock. A second request with the same id sees the claim and only reads.
      A claim at least 60 s old (crashed run) can be retaken, which replaces the token.
   2. Every write is ONE batch that starts with the fence: a conditional UPDATE that matches only while our token
      is still there AND the lease is under 60 s old by the database clock. The rest is chained by changes():
      fence -> effect (only if fenced) -> ledger UPDATE (token, only if the effect changed a row) -> audit (only
      if the ledger moved). Outcomes without an effect: fence -> ledger answer (-> denial audit).
   3. A request that lost its claim or outlived its lease writes nothing and answers the stored answer, or 409.
   4. Any failure rolls the batch back, releases our own live claim only, and answers 503: no partial effect. */
export async function handleGengarCode(request, env, { now = Date.now() } = {}) {
  if (env.GENGAR_CODE_CREATE_ENABLED !== 'true' || !env.DB) return notFound();
  const secret = String(env.GENGAR_GAME_SECRET || '');
  if (secret.length < 32 || request.method !== 'POST') return notFound();
  const ts = request.headers.get('X-Gengar-Ts') || '';
  if (!/^\d{9,11}$/.test(ts) || Math.abs(Math.floor(now / 1000) - Number(ts)) > SKEW_S) return notFound();
  const raw = await request.text();
  if (raw.length > 4096 || !(await signatureOk(secret, ts, request.headers.get('X-Gengar-Sig'), raw))) return notFound();
  let b;
  try { b = JSON.parse(raw); } catch { return json(400, { status: 'rejected', reason: 'body' }); }
  if (!b || typeof b !== 'object') return json(400, { status: 'rejected', reason: 'body' });
  const op = b.op;
  // Create mirrors the admin panel: an omitted, non-string or blank code gets a generated one. Disable needs a code.
  const given = typeof b.code === 'string' && b.code.trim() ? b.code.trim().toUpperCase() : '';
  const code = given || (op === 'create' ? code8() : '');
  const actor = String(b.actor_discord_id || ''), requestId = String(b.request_id || '');
  if (!['create', 'disable'].includes(op) || !CODE.test(code) || !SNOWFLAKE.test(actor) || !REQUEST_ID.test(requestId))
    return json(400, { status: 'rejected', reason: 'fields' });
  const db = env.DB, who = `discord:${actor}`;
  let claimed = false;
  const token = JSON.stringify({ pending: crypto.randomUUID() });  // claim ownership; replaced by a stale takeover
  const LIVE = `request_id = ? AND status = 0 AND answer = ? AND at > ${DB_NOW_MS} - ${PENDING_STALE_MS}`;
  // The fence: first statement of every write batch. changes() = 1 only while our claim is live.
  const fence = () => db.prepare(`UPDATE gengar_requests SET at = at WHERE ${LIVE}`).bind(requestId, token);
  const gatedLedger = (status, answer) => db.prepare('UPDATE gengar_requests SET status = ?, answer = ? WHERE request_id = ? AND status = 0 AND answer = ? AND changes() = 1')
    .bind(status, JSON.stringify(answer), requestId, token);
  const gatedAudit = (action, payload) => db.prepare('INSERT INTO admin_log(admin, action, payload, at) SELECT ?, ?, ?, ? WHERE changes() = 1')
    .bind(who, action, JSON.stringify({ ...payload, code, request_id: requestId }).slice(0, 4000), now);
  // Lost the claim (stale takeover) or someone else answered: report what the ledger holds, never our own outcome.
  const resolve = async () => {
    const seen = await db.prepare('SELECT status, answer FROM gengar_requests WHERE request_id = ?').bind(requestId).first();
    if (seen && Number(seen.status) > 0) return json(Number(seen.status), JSON.parse(seen.answer));
    return json(409, { status: 'in-progress' });
  };
  const finish = async (status, answer, audit) => {
    const [f] = await db.batch([fence(), gatedLedger(status, answer), ...(audit ? [audit] : [])]);
    return Number(f.meta?.changes) === 1 ? json(status, answer) : resolve();
  };
  try {
    await db.prepare(SCHEMA).run();
    const claim = await db.prepare(`INSERT OR IGNORE INTO gengar_requests(request_id, actor, op, code, status, answer, at) VALUES(?, ?, ?, ?, 0, ?, ${DB_NOW_MS})`)
      .bind(requestId, actor, op, code, token).run();
    if (Number(claim.meta?.changes) !== 1) {
      const retake = await db.prepare(`UPDATE gengar_requests SET at = ${DB_NOW_MS}, code = ?, answer = ? WHERE request_id = ? AND status = 0 AND at <= ${DB_NOW_MS} - ${PENDING_STALE_MS}`)
        .bind(code, token, requestId).run();
      if (Number(retake.meta?.changes) !== 1) return await resolve();  // answered, or the first request is still running
    }
    claimed = true;

    const staff = String(env.GENGAR_STAFF_DISCORD_IDS || '').split(',').map(s => s.trim()).filter(id => SNOWFLAKE.test(id));
    if (!staff.includes(actor)) {
      const answer = { status: 'rejected', reason: 'not-staff' };
      // fence -> ledger (moves only if fenced) -> the single denial audit row (only if the ledger moved).
      return await finish(403, answer, gatedAudit('gengar-promo-denied', { op, reason: 'not-staff' }));
    }

    if (op === 'disable') {
      const row = await db.prepare('SELECT expires_at FROM promo_codes WHERE code = ?').bind(code).first();
      if (!row) return await finish(404, { status: 'not-found' });
      // Claims expire a code only when now > expires_at, so expires_at === now is still live and is disabled here.
      const answer = { status: 'disabled', code };
      const [f, up] = await db.batch([
        fence(),
        db.prepare('UPDATE promo_codes SET expires_at = ? WHERE code = ? AND (expires_at IS NULL OR expires_at = 0 OR expires_at >= ?) AND changes() = 1')
          .bind(now - 1, code, now),
        gatedLedger(200, answer),
        gatedAudit('gengar-promo-disable', { expires_at: now - 1 }),
      ]);
      if (Number(f.meta?.changes) !== 1) return await resolve();
      if (Number(up.meta?.changes) === 1) return json(200, answer);
      return await finish(200, { status: 'already-disabled', code });
    }

    const reward = cleanReward(b.reward);
    if (!reward) return await finish(400, { status: 'rejected', reason: 'reward' });
    // Same normalisation as the admin panel's promo-create.
    const maxUses = Number.isSafeInteger(b.max_uses) && b.max_uses > 0 ? b.max_uses : 0;
    const expiresAt = Number.isSafeInteger(b.expires_at) && b.expires_at > 0 ? b.expires_at : 0;
    const note = String(b.note || '').replace(/#discord/gi, '').trim().slice(0, 191).trim().concat(' #discord').trim();
    const rewardText = JSON.stringify(reward);
    const answer = { status: 'created', code };
    const [f, ins] = await db.batch([
      fence(),
      db.prepare('INSERT OR IGNORE INTO promo_codes(code, reward, max_uses, uses, expires_at, created_by, created_at, note) SELECT ?, ?, ?, 0, ?, ?, ?, ? WHERE changes() = 1')
        .bind(code, rewardText, maxUses, expiresAt, who, now, note),
      gatedLedger(200, answer),
      gatedAudit('gengar-promo-create', { reward, max_uses: maxUses, expires_at: expiresAt }),
    ]);
    if (Number(f.meta?.changes) !== 1) return await resolve();
    if (Number(ins.meta?.changes) === 1) return json(200, answer);
    const row = await db.prepare('SELECT reward, max_uses, expires_at FROM promo_codes WHERE code = ?').bind(code).first();
    const same = row && row.reward === rewardText && Number(row.max_uses) === maxUses && Number(row.expires_at) === expiresAt;
    return await finish(same ? 200 : 409, { status: same ? 'exists-same' : 'exists-different', code });
  } catch {
    // The failed batch rolled back; release our own live claim (never a newer one) so a retry can run. Best effort: a leftover claim goes stale in 60 s.
    if (claimed) await db.prepare(`DELETE FROM gengar_requests WHERE ${LIVE}`).bind(requestId, token).run().catch(() => {});
    return json(503, { status: 'error' });
  }
}
