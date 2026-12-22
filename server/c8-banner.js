import {testMegaRightStatement} from './c8-test-mega-reopen.js';
import {typedMegaStoneStatement} from './c8-mega-typed-ledger.js';
import {resolveMegaLimitedTarget,megaLimitedCatalog,MEGA_TARGET_INTENT_FIELDS} from './c8-mega-stone-types.js';
// Server-paid limited draws. Rules are adapted from native G.Gacha and the retained W5-1 model.
import catalog from './c8-banner-catalog.json' with { type: 'json' };
import { json, body, gameContext, playerRow, dbError } from './pt-game.js';
import { archivedLine, archivedReply, MAX_SAVE_BYTES } from './pt-cloud.js';
import { ensureEventSchema } from './pt-event.js';
import { rollIv, ivevEnabled } from './ivev-merge.js';
import { PLAYER_MEGAS, stoneStatement, megaState } from './c8-mega-ledger.js';
import { legacyMegaOutstanding } from './c8-save-guard.js';

export const GUARANTEE = 600, WINDOW_MS = 14 * 86400000;
export const draftWindow = Object.freeze({ enabled: false, id: '', start: 0, end: 0 });
export function bannerWindow(env, now) {
  let config = draftWindow;
  try { if (env.C8_BANNER_WINDOW) config = JSON.parse(env.C8_BANNER_WINDOW); } catch { config = draftWindow; }
  const enabled = config.enabled === true && /^[a-z0-9_-]{1,48}$/.test(config.id || '') &&
    Number.isSafeInteger(config.start) && Number.isSafeInteger(config.end) && config.end - config.start === WINDOW_MS &&
    new Date(config.end).getUTCHours() === 17 && config.end % 3600000 === 0;
  return { ...config, enabled, now, phase: !enabled ? 'disabled' : now < config.start ? 'before' : now >= config.end ? 'after' : 'live' };
}
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const rates = [[1,45], [2,30], [3,17], [4,6.5], [5,1.5]], refund = { 1:15, 2:30, 3:60, 4:120, 5:300 };
function rarity(rng, floor = 1) {
  const eligible = rates.filter(([r]) => r >= floor);
  let at = rng() * eligible.reduce((n, [,weight]) => n + weight, 0);
  for (const [r, weight] of eligible) { at -= weight; if (at <= 0) return r; }
  return eligible.at(-1)[0];
}
function near(r) {
  for (const delta of [0,-1,1,-2,2,-3,3,-4,4]) {
    const list = catalog.species.filter(p => p.rarity === r + delta);
    if (list.length) return list;
  }
  throw Error('c8-empty-catalog');
}
function addCopy(save, mon, shiny, now, iv) {
  save.owned ||= {}; save.shiny ||= {};
  const newSpecies = !save.owned[mon.dex];
  const result = iv ? { iv: rollIv(save, mon.dex, newSpecies, iv) } : {};
  if (shiny && !save.owned[mon.dex]) save.owned[mon.dex] = { at: now, from: 'gacha', got: 1, out: 0, rec: 0 };
  const collection = shiny ? save.shiny : save.owned, entry = collection[mon.dex];
  if (!entry) { collection[mon.dex] = { at: now, from: 'gacha', got: 1, out: 0, rec: 0 }; return { isNew: true, refund: 0, ...result }; }
  const count = Math.max(0, (entry.got ?? 1) - (entry.out || 0) - (entry.used || 0) - (entry.rec || 0));
  if ((count < 5 || save.settings?.recycle === false) && (entry.got ?? 1) < 999) {
    entry.got = (entry.got ?? 1) + 1; entry.out ||= 0;
    return { isNew: false, refund: 0, ...result };
  }
  return { isNew: false, refund: refund[mon.rarity] * (shiny ? 3 : 1), ...result };
}
export function drawLimited(save, n, use, now, rng = random, ivev = false) {
  if (![1,10].includes(n) || !['t1','t10'].includes(use) || (use === 't10' && n !== 10)) return null;
  const cost = use === 't10' ? 1 : n;
  if (!Number.isSafeInteger(save.tickets?.[use]) || save.tickets[use] < cost) return null;
  save.tickets[use] -= cost;
  save.pity ||= {}; save.fresh ||= {}; save.owned ||= {}; save.shiny ||= {}; save.stats ||= {};
  const results = [];
  for (let i = 0; i < n; i++) {
    save.pity.limited = (save.pity.limited || 0) + 1;
    const want = save.pity.limited >= 70 ? 5 : rarity(rng, n === 10 && i === 9 && !results.some(r => r.rarity >= 4) ? 4 : 1);
    let pool = near(want);
    if ((save.fresh.limited || 0) + 1 >= 15) {
      for (let r = pool[0].rarity; r <= 5; r++) {
        const fresh = catalog.species.filter(p => p.rarity === r && !save.owned[p.dex]);
        if (fresh.length) { pool = fresh; break; }
      }
    }
    let mon = pool[Math.floor(rng() * pool.length)], shiny = rng() < .01 && mon.shiny;
    if (shiny && save.shiny[mon.dex]) {
      const missing = pool.filter(p => p.shiny && !save.shiny[p.dex]);
      if (missing.length) mon = missing[Math.floor(rng() * missing.length)]; else shiny = false;
    }
    save.fresh.limited = save.owned[mon.dex] ? (save.fresh.limited || 0) + 1 : 0;
    const copy = addCopy(save, mon, shiny, now, ivev ? rng : null);
    save.coins = (save.coins || 0) + copy.refund;
    if (mon.rarity === 5) save.pity.limited = 0;
    results.push({ dex: mon.dex, rarity: mon.rarity, shiny, ...copy });
  }
  save.stats.pulls = (save.stats.pulls || 0) + n;
  return results;
}
export async function bannerTotal(db, account) {
  const row = await db.prepare("SELECT COALESCE(SUM(json_extract(reward,'$.n')),0) AS total FROM event_claims WHERE event = 'limited' AND account_id = ? AND kind = 'purchase'")
    .bind(account).first();
  return Number(row.total);
}
const purchaseId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(value);
const intentOf=b=>({id:b.id,created:b.created,window:b.window,dex:b.dex,n:b.n,use:b.use,...(b.catalogRevision?Object.fromEntries(MEGA_TARGET_INTENT_FIELDS.map(k=>[k,b[k]])):{})});
const sameIntent=(a,b)=>['id','created','window','dex','n','use',...((a?.catalogRevision||b?.catalogRevision)?MEGA_TARGET_INTENT_FIELDS:[])].every(k=>a?.[k]===b?.[k]);
const operationRow = (db,account,id) => db.prepare("SELECT reward FROM event_claims WHERE event = 'limited' AND account_id = ? AND kind = 'operation' AND key = ?").bind(account,id).first();
export async function pendingLimitedOperation(db,account) {
  const row = await db.prepare("SELECT key,reward FROM event_claims WHERE event = 'limited' AND account_id = ? AND kind = 'operation' AND json_extract(reward,'$.state') = 'committed' AND COALESCE(json_extract(reward,'$.acknowledged'),0) = 0 ORDER BY at,key LIMIT 1").bind(account).first();
  return row ? {...JSON.parse(row.reward),id:row.key} : null;
}
async function operationOutcome(db,account,id,expected = null) {
  const row = await operationRow(db,account,id);
  if (!row) return null;
  const operation = {...JSON.parse(row.reward),id};
  if (expected && !sameIntent(operation.intent,expected)) return {status:409,error:'request-reused',operation,terminal:false};
  if (operation.state === 'rejected') return {status:409,error:operation.error,operation,repeat:true,terminal:true,committed:false};
  if (operation.state !== 'committed') return {status:503,error:'operation-state',operation,terminal:false};
  const paid = await db.prepare("SELECT reward FROM event_claims WHERE event = 'limited' AND account_id = ? AND kind = 'purchase' AND key = ?").bind(account,id).first();
  if (!paid) return {status:503,error:'receipt-missing',operation,terminal:false,committed:true};
  const receipt = JSON.parse(paid.reward);
  const current = await db.prepare('SELECT save,rev FROM saves WHERE account_id = ?').bind(account).first();
  const save = current && JSON.parse(current.save);
  if (!save || save.created !== operation.intent.created) return {status:409,error:'save-line',operation,receipt,terminal:true,committed:true};
  return {status:200,ok:true,repeat:true,terminal:true,committed:true,operation,receipt,save,rev:current.rev};
}
async function rejectPurchase(db,account,b,error,now) {
  const operation = {v:1,state:'rejected',intent:intentOf(b),error,acknowledged:true};
  await db.prepare("INSERT INTO event_claims(event,account_id,kind,key,reward,at) VALUES('limited',?,'operation',?,?,?) ON CONFLICT DO NOTHING")
    .bind(account,b.id,JSON.stringify(operation),now).run();
  // If an in-flight success won the key, return that committed result instead of asserting no debit.
  return operationOutcome(db,account,b.id,intentOf(b));
}
export async function acknowledgeLimited(db,account,{id,created,rev},now) {
  if (!purchaseId(id) || !Number.isSafeInteger(created) || !Number.isSafeInteger(rev)) return {status:400,error:'bad-ack'};
  const row = await operationRow(db,account,id);
  if (!row) return {status:409,error:'operation-missing'};
  const operation = JSON.parse(row.reward);
  if (operation.intent.created !== created) return {status:409,error:'save-line'};
  const current = await db.prepare('SELECT save,rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!current || current.rev !== rev || JSON.parse(current.save).created !== created) return {status:409,error:'conflict'};
  if (operation.state !== 'committed') return {status:409,error:'not-committed'};
  const ack = await db.prepare("UPDATE event_claims SET reward = json_set(reward,'$.acknowledged',1,'$.ackAt',?) WHERE event = 'limited' AND account_id = ? AND kind = 'operation' AND key = ? AND EXISTS (SELECT 1 FROM saves WHERE account_id = ? AND rev = ? AND json_extract(save,'$.created') = ?)")
    .bind(now,account,id,account,rev,created).run();
  if (!ack.meta?.changes) return {status:409,error:'conflict'};
  return {status:200,ok:true,acknowledged:true,id};
}
export async function cancelLimited(db,account,b,now) {
  if (!purchaseId(b.id) || !PLAYER_MEGAS.some(m=>m.dex === b.dex) || !Number.isSafeInteger(b.created) ||
      ![1,10].includes(b.n) || !['t1','t10'].includes(b.use) || (b.use === 't10' && b.n !== 10) || !/^[a-z0-9_-]{1,48}$/.test(b.window || '')) return {status:400,error:'bad-purchase'};
  const had = await operationOutcome(db,account,b.id,intentOf(b));
  if (had) return had;
  const current = await db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(account).first();
  if (!current || JSON.parse(current.save).created !== b.created) return {status:409,error:'save-line'};
  return rejectPurchase(db,account,b,'cancelled',now);
}

export async function buyLimited(db, account, b, env, now, rng = random) {
  if (!purchaseId(b.id) || !PLAYER_MEGAS.some(m=>m.dex === b.dex) || !Number.isSafeInteger(b.created) || !Number.isSafeInteger(b.rev) || b.rev < 1 ||
      ![1,10].includes(b.n) || !['t1','t10'].includes(b.use) || (b.use === 't10' && b.n !== 10) || !/^[a-z0-9_-]{1,48}$/.test(b.window || '')) return {status:400,error:'bad-purchase'};
  const replay = await operationOutcome(db,account,b.id,intentOf(b));
  if (replay) return replay;
  const oldPaid = await db.prepare("SELECT key FROM event_claims WHERE event = 'limited' AND account_id = ? AND kind = 'purchase' AND key = ?").bind(account,b.id).first();
  if (oldPaid) return {status:409,error:'legacy-operation',terminal:false};
  const target=await resolveMegaLimitedTarget(env,b);
  if(!target)return {status:409,error:'typed-target-required',terminal:false};
  b=target;
  const unresolved = await pendingLimitedOperation(db,account);
  if (unresolved) return {status:409,error:'pending-operation',operation:unresolved,terminal:false};
  const window = bannerWindow(env,now);
  if (window.phase !== 'live' || b.window !== window.id) return rejectPurchase(db,account,b,'window',now);
  const current = await db.prepare('SELECT save,rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!current || current.rev !== b.rev) return rejectPurchase(db,account,b,'conflict',now);
  const save = JSON.parse(current.save);
  if (save.created !== b.created) return rejectPurchase(db,account,b,'save-line',now);
  if (legacyMegaOutstanding(save)) return rejectPurchase(db,account,b,'legacy-reconciliation',now);
  if (!Number.isSafeInteger(save.coins) || save.coins < 0) return rejectPurchase(db,account,b,'invalid-economy',now);
  const before = await bannerTotal(db,account), results = drawLimited(save,b.n,b.use,now,rng,ivevEnabled(env));
  if (!results) return rejectPurchase(db,account,b,'tickets',now);
  const total = before + b.n, earned = Math.floor(total/GUARANTEE)-Math.floor(before/GUARANTEE);
  if (!Number.isSafeInteger(total)) return rejectPurchase(db,account,b,'counter',now);
  save.c8Economy = {...(save.c8Economy || {}),limited:total}; save.updated = now;
  const encoded = JSON.stringify(save);
  if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return rejectPurchase(db,account,b,'too-large',now);
  const receipt = {id:b.id,created:b.created,n:b.n,use:b.use,dex:b.dex,window:b.window,total,results,earned,version:2,...Object.fromEntries(MEGA_TARGET_INTENT_FIELDS.map(k=>[k,b[k]]))};
  const operation = {v:1,state:'committed',intent:intentOf(b),committedRev:b.rev+1,acknowledged:false};
  const statements = [
    db.prepare("UPDATE saves SET save = ?,rev = rev + 1,updated_at = ? WHERE account_id = ? AND rev = ? AND save = ? AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event = 'limited' AND account_id = ? AND kind = 'operation' AND json_extract(reward,'$.state') = 'committed' AND COALESCE(json_extract(reward,'$.acknowledged'),0) = 0)")
      .bind(encoded,now,account,b.rev,current.save,account),
    db.prepare("INSERT INTO event_claims(event,account_id,kind,key,reward,at) VALUES('limited',?,'purchase',?,json(CASE WHEN changes() = 1 THEN ? ELSE 'c8-banner-cas-conflict' END),?)")
      .bind(account,b.id,JSON.stringify(receipt),now),
    // Plain INSERT: a durable rejection or competing same-id operation aborts the entire save/debit batch.
    db.prepare("INSERT INTO event_claims(event,account_id,kind,key,reward,at) VALUES('limited',?,'operation',?,?,?)")
      .bind(account,b.id,JSON.stringify(operation),now)
  ];
  if (earned) {
    statements.push(typedMegaStoneStatement(db,{version:2,issuanceId:'limited-'+Math.floor(total/GUARANTEE),canonicalAccount:account,stoneType:b.rewardStoneType,quantity:1,sourceRef:{kind:'limited',revision:b.catalogRevision,key:'limited-'+Math.floor(total/GUARANTEE)},issuedAt:now},{sql:"SELECT 1 FROM event_claims WHERE event='limited' AND account_id=? AND kind='purchase' AND key=? AND json_extract(reward,'$.catalogRevision')=? AND json_extract(reward,'$.targetId')=?",args:[account,b.id,b.catalogRevision,b.targetId]}));
    statements.push(testMegaRightStatement(db,{account,formKey:b.formKey,operationId:b.id,acquiredVia:'limited',now}));
    statements.push(db.prepare("INSERT INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'mega-form-v2',?,?,? WHERE NOT EXISTS(SELECT 1 FROM event_claims WHERE event='mega' AND account_id=? AND ((kind='mega-stone' AND reward=?) OR (kind='mega-unlock' AND key=?) OR (kind='mega-form-v2' AND key=?)))").bind(account,b.formKey,JSON.stringify({version:2,formKey:b.formKey,dex:b.dex,acquiredVia:'limited',operationId:b.id}),now,account,String(b.dex),String(b.dex),b.formKey));
    statements.push(db.prepare("INSERT INTO event_claims(event,account_id,kind,key,reward,at) VALUES('mega',?,'mega-unlock',?,'limited',?) ON CONFLICT DO NOTHING").bind(account,String(b.dex),now));
  }
  try { await db.batch(statements); }
  catch (e) {
    if (/malformed JSON|UNIQUE constraint/i.test(String(e.message))) {
      const winner = await operationOutcome(db,account,b.id,intentOf(b));
      if (winner) return winner;
      const pending = await pendingLimitedOperation(db,account);
      if (pending) return {status:409,error:'pending-operation',operation:pending,terminal:false};
      return rejectPurchase(db,account,b,'conflict',now);
    }
    throw e;
  }
  return {status:200,ok:true,terminal:true,committed:true,receipt,operation:{...operation,id:b.id},save,rev:b.rev+1,mega:await megaState(db,account)};
}

export async function handleBanner(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (!['GET','POST'].includes(request.method)) return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (request.method === 'GET') {
      await ensureEventSchema(c.db);
      const total = c.account ? await bannerTotal(c.db, c.account) : 0;
      const operationId = new URL(request.url).searchParams.get('operation');
      if (operationId) {
        if (!c.account) return json(401,{error:'signed-out'});
        if (!purchaseId(operationId)) return json(400,{error:'bad-operation'});
        const outcome = await operationOutcome(c.db,c.account,operationId);
        return json(outcome?.status || 404,outcome || {error:'operation-missing'},{'Cache-Control':'no-store'});
      }
      const pending = c.account ? await pendingLimitedOperation(c.db,c.account) : null;
      return json(200, { ...bannerWindow(env, now), ...await megaLimitedCatalog(env), total, progress: total % GUARANTEE, pending }, { 'Cache-Control': 'no-store' });
    }
    if (!c.account) return json(401, { error: 'signed-out' });
    if ((await playerRow(c.db, c.account))?.banned) return json(403, { error: 'locked' });
    const b = await body(request);
    if (!b) return json(400, { error: 'bad-body' });
    const archived = await archivedLine(c.db, c.account, b.created);
    if (archived) return json(409, archivedReply(archived));
    await ensureEventSchema(c.db);
    const result = b.action === 'ack' ? await acknowledgeLimited(c.db,c.account,b,now)
      : b.action === 'cancel' ? await cancelLimited(c.db,c.account,b,now) : await buyLimited(c.db, c.account, b, env, now);
    return json(result.status, result, { 'Cache-Control': 'no-store' });
  } catch (e) { return dbError(e); }
}
