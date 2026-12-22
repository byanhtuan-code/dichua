// Mega access A2, block 9: the server-paid region pull (spec reports/mega-a2-144-block9-spec-20261117.md, MAIN ok
// 17.11.2026). With MEGA_REGION_POOLS on, a signed-in region-banner pull is paid here: the server reads the stored
// save, debits its tickets, runs the ordinary pull with the real js/systems/gacha.js, rolls one Mega stone chance per
// pull with crypto randomness (approved table, D1 pity and sequence), and writes the save, the operation, the stone
// receipts and the pull counter in ONE db.batch, mirroring server/c8-banner.js buyLimited. The server counts the pulls
// itself; it never reads stats.pulls or megaRegion.pulls.
//
// Exactly once: the page sends an idempotency key `id`. A replay of the same id returns the stored receipt and the
// current save without a second debit; the same id with another body is refused; a rejection is durable for its id.
// Two tabs on the same rev: the CAS save write lets one batch land; the other batch aborts as a whole.
//
// Tickets stay in the save the page uploads (accepted for 1.45; server-owned tickets are BACKLOG-145 row 65).
import { json, body, gameContext, playerRow, dbError } from './pt-game.js';
import { archivedLine, archivedReply, MAX_SAVE_BYTES } from './pt-cloud.js';
import { megaRegionPoolsEnabled, megaBannerOpenPoolEnabled, megaLimitedDropsEnabled } from './mega-region-flags.js';
import { bannerWindow } from './limited-window.js';
import { ensureMegaRegionSchema } from './mega-region-server.js';
import { effectivePlayerMegas } from './c8-mega-ledger.js';
import { ivevEnabled } from './ivev-merge.js';

const cryptoRng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const cryptoNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), x => x.toString(16).padStart(2, '0')).join('');
const num = v => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

/* The page's own gacha modules, loaded once into a private object `G`. They read a global `G`, and shared modules of
 * this Worker pick their home with `typeof G !== 'undefined' ? G : globalThis`, so `G` is the global ONLY while these
 * modules load and while one synchronous pull runs; it is restored right after. The modules are not imported by any
 * other server file, so their first evaluation happens here. */
let sandbox = null, loading = null;
function withG(G, fn, ivev = false) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'G'), prev = globalThis.G;
  globalThis.G = G;
  const previousFlag = G.IVEV_ENABLED;
  G.IVEV_ENABLED = ivev;
  try { return fn(); } finally { G.IVEV_ENABLED = previousFlag; if (had) globalThis.G = prev; else delete globalThis.G; }
}
export function loadSandbox() {
  if (sandbox) return Promise.resolve(sandbox);
  if (loading) return loading;
  // G.U.pick is the only util helper on the pull path; js/core/util.js:17 itself writes window.G, which a Worker lacks.
  // Same expression as util.js:17; tests/mega-a2-pull-server.node.mjs test 8 runs the real util.js against it.
  const G = { L: k => k, U: { pick: arr => arr[Math.floor(Math.random() * arr.length)] } };
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'G'), prev = globalThis.G;
  globalThis.G = G;
  loading = (async () => {
    try {
      await import('../js/core/proto-config.js');
      await import('../js/data/pokedex.js');
      await import('../js/data/sprites-meta.js');
      await import('../js/data/regions.js');
      await import('../js/systems/copies.js');
      await import('../js/systems/ivev.js');
      await import('../js/systems/gacha.js');
      // 1.46 Limited server pull (MEGA_LIMITED_DROPS): the page's own counter/receipt code; it defines G.Limited only.
      G.LIMITED_MEGA = globalThis.LIMITED_MEGA;
      await import('../js/systems/limited-mega.js');
    } finally { if (had) globalThis.G = prev; else delete globalThis.G; }
    // js/core/sprites.js hasShiny, without its canvas code: a local shiny sheet exists for this species.
    G.Sprites = { hasShiny: dex => !!((G.SPRITE_META[dex] || (G.SPRITE_FORMS && G.SPRITE_FORMS[dex]) || null)?.sh) };
    sandbox = G;
    return G;
  })();
  return loading;
}

let coopSettlementLoading;
export async function withCoopSettlement(fn, ivev = false) {
  const game = await loadSandbox();
  if (!coopSettlementLoading) {
    coopSettlementLoading = (async () => {
      const had = Object.hasOwn(globalThis, 'G'), previous = globalThis.G;
      globalThis.G = game;
      try {
        await import('../js/core/util.js');
        game.U.TYPE_NAME = Object.fromEntries(Object.keys(game.U.TYPE_COLOR).map(type => [type, type]));
        await import('../js/data/moves.js');
        await import('../js/data/achievements.js');
        await import('../js/data/missions.js');
        await import('../js/data/enemies.js');
        await import('../js/data/eggs.js');
        await import('../js/net/ranking.js');
        await import('../js/systems/eggs.js');
        await import('../js/systems/mastery.js');
        await import('../js/systems/research.js');
        await import('../js/systems/progress.js');
        await import('../js/systems/economy.js');
      } finally {
        if (had) globalThis.G = previous;
        else delete globalThis.G;
      }
    })();
  }
  await coopSettlementLoading;
  return withG(game, () => fn(game), ivev);
}
/* One ordinary region pull on `save` (mutated) with the page's rules. null: not enough tickets or a closed region. */
export function sandboxPull(save, gen, n, use, rng = null, ivev = false) {
  if (!sandbox) throw Error('mega-region-sandbox-not-loaded');
  const previousRandom=Math.random;
  if (rng) Math.random=rng;
  try { return withG(sandbox, () => {
    const batch = n === 100 ? sandbox.Gacha.pullBatch(save, gen, use) : null;
    const results = n === 100 ? batch && batch.results : sandbox.Gacha.pull(save, n, gen, use);
    if (!results) return null;
    return { results, steps: batch ? batch.steps : null };
  }, ivev); } finally { Math.random=previousRandom; }
}
/* One Limited banner pull on `save` (mutated) with the page's own rules (js/systems/limited-mega.js G.Limited.apply;
 * the 100-pull is ten ten-pulls on a draft, exactly as js/ui/gacha-ui.js pullLimited). `windowId` is the live window of
 * the server clock, already checked by the caller. null: not enough tickets (the save is unchanged). */
export function sandboxLimited(save, n, use, windowId, rng = null, ivev = false) {
  if (!sandbox) throw Error('mega-region-sandbox-not-loaded');
  const previousRandom = Math.random;
  if (rng) Math.random = rng;
  try { return withG(sandbox, () => {
    sandbox.LimitedWindow = { live: () => true };
    try {
      if (n !== 100) {
        const out = sandbox.Limited.apply(save, n, use, windowId);
        return out ? { results: out.results, steps: null, earned: out.earned, total: out.total } : null;
      }
      if (!(use === 't10' ? save.tickets?.t10 >= 10 : save.tickets?.t1 >= 100)) return null;
      const draft = structuredClone(save), steps = [], earned = [];
      for (let i = 0; i < 10; i++) {
        const step = sandbox.Limited.apply(draft, 10, use, windowId);
        if (!step) return null;
        steps.push(step.results); earned.push(...step.earned);
      }
      for (const k of Object.keys(save)) delete save[k];
      Object.assign(save, draft);
      return { results: steps.flat(), steps, earned, total: save.limitedMega.total };
    } finally { delete sandbox.LimitedWindow; }
  }, ivev); } finally { Math.random = previousRandom; }
}
/* The selected Limited Mega (G.Limited.selected: the stored choice, else the first featured form). */
export const limitedSelected = save => withG(sandbox, () => sandbox.Limited.selected(save)?.key ?? null);
export function sandboxTarget(save,gen,value) { return withG(sandbox,()=>sandbox.Gacha.setTarget(save,gen,value)); }
const regionOpen = (save, gen) => withG(sandbox, () => sandbox.Regions.genOpen(gen, save));

// Region intents keep their exact A2 shape, so every committed A2 receipt replays unchanged; a Limited intent (1.46,
// MEGA_LIMITED_DROPS) names the banner instead of a generation. A body that carries `banner` is never a region pull.
export const LIMITED = 'limited';
const isLimited = b => !!b && Object.hasOwn(b, 'banner');
const intentOf = b => isLimited(b) ? { id: b.id, created: b.created, banner: b.banner, n: b.n, use: b.use }
  : { id: b.id, created: b.created, gen: b.gen, n: b.n, use: b.use };
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(id);
function valid(b) {
  return validId(b.id) && Number.isSafeInteger(b.created) && Number.isSafeInteger(b.rev) && b.rev >= 1 &&
    (isLimited(b) ? b.banner === LIMITED && b.gen === undefined : Number.isSafeInteger(b.gen) && b.gen >= 1 && b.gen <= 9) &&
    [1, 10, 100].includes(b.n) && ['t1', 't10'].includes(b.use) && (b.use !== 't10' || b.n === 10 || b.n === 100);
}
/* The stone banner of a pull (1.46): D1 counter key, pool switch and rate table. With both new flags off every region
 * pull keeps exactly the A2 pool and table, and its receipt carries no new field. */
export function bannerOf(b, env) {
  if (isLimited(b)) return { region: LIMITED, open: true, ctxRegion: LIMITED };
  const region = globalThis.MEGA_REGION_POOLS.genRegion[b.gen];
  const open = megaBannerOpenPoolEnabled(env) && globalThis.MEGA_REGION_POOLS.banners?.[region]?.pool === 'open';
  return { region, open, ctxRegion: undefined };
}
export const tuningOf = banner => (banner.open ? { tuning: globalThis.MEGA_REGION_POOLS.tuning } : {});
export const WINDOW_CLOSED = Object.freeze({ status: 409, error: 'window-closed', terminal: true, committed: false, messageKey: 'megaBanner.windowClosed' });
// Only a persisted refusal can release a sent client intent: its ID can never charge in a later window.
export const windowRefusal = intent => ({ ...WINDOW_CLOSED, operation: { state: 'rejected', intent } });
const PAUSED = Object.freeze({ status: 409, error: 'paused', terminal: false, committed: false });
const tableExists = async (db, name) => !!(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first());
async function outcome(db, account, b) {
  const row = await db.prepare('SELECT state, intent, receipt, error FROM mega_region_op WHERE account_id = ? AND id = ?').bind(account, b.id).first();
  if (!row) return null;
  if (row.intent !== JSON.stringify(intentOf(b))) return { status: 409, error: 'intent-mismatch', terminal: true, committed: false };
  if (row.state === 'rejected' && row.error === 'window-closed' && isLimited(b)) return windowRefusal(intentOf(b));
  if (row.state !== 'committed') return { status: 409, error: row.error || 'rejected', terminal: true, committed: false };
  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  return { status: 200, ok: true, repeat: true, terminal: true, committed: true, receipt: JSON.parse(row.receipt),
    operation: { state: 'committed', intent: intentOf(b) }, ...(current ? { save: JSON.parse(current.save), rev: current.rev } : {}) };
}
// Recovery only: an old committed purchase remains readable after a wallet protocol upgrade; never execute a draw.
export async function replayLegacyRegion(db,account,b) {
  if(!b||!validId(b.id)||!Number.isSafeInteger(b.created))return null;
  if(!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mega_region_op'").first())return null;
  const result=await outcome(db,account,b);
  return result?.committed===true||result?.operation?.state==='rejected'||result?.error==='intent-mismatch'?result:null;
}
async function reject(db, account, b, error, now) {
  await db.prepare("INSERT INTO mega_region_op(account_id, id, state, intent, receipt, error, at) VALUES(?, ?, 'rejected', ?, NULL, ?, ?) ON CONFLICT DO NOTHING")
    .bind(account, b.id, JSON.stringify(intentOf(b)), error, now).run();
  // If a committed operation won this id meanwhile, its result is returned instead of a rejection.
  return (await outcome(db, account, b)) || { status: 409, error, terminal: true, committed: false };
}

export async function pullRegion(db, account, b, env, now, rng = cryptoRng, nonce = cryptoNonce) {
  if (!valid(b)) return { status: 400, error: 'bad-pull' };
  // Limited with its flag off: a committed operation stays readable (rollback); anything else is paused, nothing written.
  if (isLimited(b) && !megaLimitedDropsEnabled(env)) return (await tableExists(db, 'mega_region_op') && await outcome(db, account, b)) || { ...PAUSED };
  await ensureMegaRegionSchema(db);
  const replay = await outcome(db, account, b);
  if (replay) return replay;
  // A closed-window ID is durably refused before the client retires it. A committed racing purchase wins its ID.
  const window = isLimited(b) ? bannerWindow(env, now) : null;
  if (window && window.phase !== 'live') return reject(db, account, b, 'window-closed', now);
  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!current || current.rev !== b.rev) return reject(db, account, b, 'conflict', now);
  const save = JSON.parse(current.save);
  if (save.created !== b.created) return reject(db, account, b, 'save-line', now);
  if (!Number.isSafeInteger(save.coins) || save.coins < 0) return reject(db, account, b, 'invalid-economy', now);
  await loadSandbox();
  const banner = bannerOf(b, env);
  const pulled = window ? sandboxLimited(save, b.n, b.use, window.id, null, ivevEnabled(env)) : sandboxPull(save, b.gen, b.n, b.use, null, ivevEnabled(env));
  if (!pulled) return reject(db, account, b, window || regionOpen(save, b.gen) ? 'tickets' : 'region-locked', now);
  const MR = globalThis.MegaRegion;
  const region = banner.region, megas = effectivePlayerMegas(env);
  const row = await db.prepare('SELECT pulls, drops, miss FROM mega_region_counter WHERE account_id = ? AND region = ?').bind(account, region).first()
    || { pulls: 0, drops: 0, miss: 0 };
  const count = pulled.results.length;
  let stones = [], drops = num(row.drops), miss = num(row.miss);
  if (MR.pool(region, megas, banner.open).length) {
    const d = MR.data(save);
    d.miss[region] = miss; d.drops[region] = drops;       // pity and sequence come from D1, never from the save
    // Limited: the target is the banner's selected Mega at this pull (no second picker; changing it changes the target).
    if (window) d.target[region] = limitedSelected(save);
    stones = MR.roll(save, b.gen, count, { rng, nonce, megas, owns: () => null, shinyOwns: () => null, levels: false, open: banner.open, region: banner.ctxRegion })
      .map(s => ({ ...s, seq: d.stones[s.id].at }));
    drops = num(d.drops[region]); miss = num(d.miss[region]);
  }
  const pulls = num(row.pulls) + count;
  if (!Number.isSafeInteger(pulls)) return reject(db, account, b, 'counter', now);
  save.updated = now;
  const encoded = JSON.stringify(save);
  if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return reject(db, account, b, 'too-large', now);
  const receipt = { ...intentOf(b), results: pulled.results, ...(pulled.steps ? { steps: pulled.steps } : {}), stones, pulls,
    ...(window ? { earned: pulled.earned, total: pulled.total, window: window.id } : {}), ...tuningOf(banner) };
  const statements = [
    db.prepare('UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND save = ?').bind(encoded, now, account, b.rev, current.save),
    // Right after the CAS: a lost CAS makes json() fail, which aborts the whole batch (as server/c8-banner.js does).
    // Plain INSERT: an existing row for this id (a racing replay or a durable rejection) also aborts it.
    db.prepare("INSERT INTO mega_region_op(account_id, id, state, intent, receipt, error, at) VALUES(?, ?, 'committed', ?, json(CASE WHEN changes() = 1 THEN ? ELSE 'mega-region-cas-conflict' END), NULL, ?)")
      .bind(account, b.id, JSON.stringify(intentOf(b)), JSON.stringify(receipt), now),
    ...stones.map(s => db.prepare('INSERT INTO mega_region_receipt(id, account_id, region, form, shiny, seq, created) VALUES(?, ?, ?, ?, ?, ?, ?)')
      .bind(s.id, account, s.region, s.form, s.shiny ? 1 : 0, s.seq, now)),
    db.prepare(`INSERT INTO mega_region_counter(account_id, region, pulls, drops, miss, updated_at) VALUES(?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_id, region) DO UPDATE SET pulls = excluded.pulls, drops = excluded.drops, miss = excluded.miss, updated_at = excluded.updated_at`)
      .bind(account, region, pulls, drops, miss, now)
  ];
  try { await db.batch(statements); }
  catch (e) {
    if (/malformed JSON|UNIQUE constraint/i.test(String(e?.message))) return (await outcome(db, account, b)) || reject(db, account, b, 'conflict', now);
    throw e;
  }
  return { status: 200, ok: true, terminal: true, committed: true, receipt, operation: { state: 'committed', intent: intentOf(b) }, save, rev: b.rev + 1 };
}

export async function handleMegaRegionPull(request, env, { now = Date.now(), cfg = null, rng } = {}) {
  try {
    const { handlePaidRegion } = await import('./mega-region-paid.js');
    const paid = await handlePaidRegion(request,env,{now,cfg,rng});
    if (paid) return paid;
    if (!megaRegionPoolsEnabled(env)) return json(404, { error: 'not-found' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (!c.account) return json(401, { error: 'signed-out' });
    if ((await playerRow(c.db, c.account))?.banned) return json(403, { error: 'locked' });
    const b = await body(request);
    if (!b) return json(400, { error: 'bad-body' });
    const archived = await archivedLine(c.db, c.account, b.created);
    if (archived) return json(409, archivedReply(archived));
    const result = await pullRegion(c.db, c.account, b, env, now, rng || cryptoRng);
    return json(result.status, result, { 'Cache-Control': 'no-store' });
  } catch (e) { return dbError(e); }
}
