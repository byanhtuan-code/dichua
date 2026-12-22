// Slice 1: frozen wallet + ordinary draw/Mega result/pity authority. No upload field funds a draw.
import { gameContext, playerRow, json, body, dbError } from './pt-game.js';
import { MAX_SAVE_BYTES } from './pt-cloud.js';
import { megaRegionPoolsEnabled, megaLimitedDropsEnabled } from './mega-region-flags.js';
import { ensureMegaRegionSchema } from './mega-region-server.js';
import { ivevEnabled } from './ivev-merge.js';
import { effectivePlayerMegas } from './c8-mega-ledger.js';
import { loadSandbox, sandboxPull, sandboxTarget, replayLegacyRegion, sandboxLimited, limitedSelected, bannerOf, tuningOf, LIMITED, windowRefusal } from './mega-region-pull.js';
import { bannerWindow } from './limited-window.js';
import { walletEnabled, walletRow, walletExists, seedWallet, projection, syncStatements, stable, WALLET_PROTOCOL } from './mega-region-wallet.js';

const random = () => crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const update = () => json(426,{error:'update-required',updateRequired:true,messageKey:'megaRegion.updateRequired',message:'Update the game to use region banners. Your progress is kept.'});
const idOK = value => typeof value==='string' && /^[A-Za-z0-9_-]{16,64}$/.test(value);
const failure = error => ({status:409,error,terminal:false,committed:false});
// 'banner' (1.46, MEGA_LIMITED_DROPS) is present only in a Limited draw, so every region intent keeps its A2 shape.
const fields = ['id','protocol','epoch','created','action','gen','banner','n','use','targetRevision','kind','value'];
const intentOf = b => Object.fromEntries(fields.filter(k=>b[k]!==undefined).map(k=>[k,b[k]]));
async function currentSave(db,account) { return db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(account).first(); }
function wire(row,current) {
  const state=JSON.parse(row.state), save=projection(JSON.parse(current.save),state,row);
  // The balance is the accepted save's: every writer's committed progress, never an older wallet copy (Review A F3/F4).
  return {ok:true,account:row.account_id,protocol:WALLET_PROTOCOL,epoch:row.epoch,economyRevision:row.revision,targetRevision:state.a2Economy?.targetRevision||0,
    wallet:{tickets:save.tickets,coins:save.coins},save,rev:current.rev};
}
async function lookup(db,account,epoch,id,intent=null) {
  const op=await db.prepare('SELECT intent,receipt FROM a2_draw_op WHERE account_id=? AND epoch=? AND id=?').bind(account,epoch,id).first();
  if (!op) return null;
  if (intent!==null && op.intent!==intent) return failure('intent-mismatch');
  const row=await walletRow(db,account), current=await currentSave(db,account);
  if (!row || !current || row.epoch!==epoch) return failure('epoch');
  const receipt=JSON.parse(op.receipt);
  if (receipt.refused==='window-closed') return windowRefusal(JSON.parse(op.intent));
  return {status:200,...wire(row,current),repeat:true,terminal:true,committed:true,receipt,operation:{state:'committed',intent:JSON.parse(op.intent)}};
}
async function transact(db,account,row,b,env,now,rng) {
  const canonical=stable(intentOf(b));
  const replay=await lookup(db,account,row.epoch,b.id,canonical);
  if (replay) return replay;
  // Flag OFF pauses a new draw. A window refusal occupies its operation ID without debiting or advancing the save.
  const limited=b.banner===LIMITED, window=limited?bannerWindow(env,now):null;
  if (limited && !megaLimitedDropsEnabled(env)) return failure('paused');
  if (window && window.phase!=='live') {
    await db.prepare('INSERT INTO a2_draw_op(account_id,epoch,id,intent,receipt,token) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING')
      .bind(account,row.epoch,b.id,canonical,JSON.stringify({refused:'window-closed'}),crypto.randomUUID()).run();
    return lookup(db,account,row.epoch,b.id,canonical);
  }
  const current=await currentSave(db,account);
  if (!current) return failure('save-line');
  const state=JSON.parse(row.state), save=projection(JSON.parse(current.save),state,row), opening=structuredClone(save);
  if (save.created!==b.created) return failure('save-line');
  const sync=syncStatements(db,account,row,state,opening,current.rev);
  if (!sync) return failure('invalid-wallet');
  const targetRevision=state.a2Economy?.targetRevision||0;
  await loadSandbox();
  await ensureMegaRegionSchema(db);
  const MR=globalThis.MegaRegion, banner=bannerOf(b,env), region=banner.region, megas=effectivePlayerMegas(env);
  let pulled={results:[]}, stones=[], nextTarget=targetRevision;
  const counter=await db.prepare('SELECT pulls,drops,miss FROM mega_region_counter WHERE account_id=? AND region=?').bind(account,region).first()||{pulls:0,drops:0,miss:0};
  if (b.action==='target') {
    if (b.kind==='mega') {
      if (b.value!==null && !MR.pool(region,megas,banner.open).includes(b.value)) return failure('bad-target');
      const d=MR.data(save), old=d.target[region]??null;
      // Pity and sequence are D1's; a target change keeps the earned pity (spec 1.46 assumption 3, Review A F7).
      d.drops[region]=counter.drops; d.miss[region]=counter.miss;
      if (old!==b.value) {
        if (b.targetRevision!==targetRevision) return failure('target-revision');
        d.target[region]=b.value; nextTarget++;
      }
    } else if (b.kind==='ordinary') {
      if (b.targetRevision!==targetRevision || !sandboxTarget(save,b.gen,b.value)) return failure('target-revision');
      if (stable(save.target)!==stable(state.target)) nextTarget++;
    } else return failure('bad-target');
  } else {
    if (b.targetRevision!==targetRevision) return failure('target-revision');
    pulled=window?sandboxLimited(save,b.n,b.use,window.id,rng,ivevEnabled(env)):sandboxPull(save,b.gen,b.n,b.use,rng,ivevEnabled(env));
    if (!pulled) return failure('tickets-or-region');
    if (MR.pool(region,megas,banner.open).length) {
      const d=MR.data(save); d.drops[region]=counter.drops; d.miss[region]=counter.miss;
      if (window) d.target[region]=limitedSelected(save);   // Limited: the selected Mega is the target (no second picker)
      stones=MR.roll(save,b.gen,pulled.results.length,{rng,nonce:()=>crypto.randomUUID(),megas,owns:()=>null,shinyOwns:()=>null,levels:false,open:banner.open,region:banner.ctxRegion})
        .map(s=>({...s,seq:d.stones[s.id].at}));
    }
  }
  const revision=row.revision+1, count=pulled.results.length;
  save.a2Economy={protocol:WALLET_PROTOCOL,epoch:row.epoch,revision,paidPulls:(state.a2Economy?.paidPulls||0)+count,targetRevision:nextTarget};
  save.updated=now;
  const encoded=JSON.stringify(save);
  if (new TextEncoder().encode(encoded).length>MAX_SAVE_BYTES) return failure('too-large');
  const deltas={t1:save.tickets.t1-opening.tickets.t1,t10:save.tickets.t10-opening.tickets.t10,coins:save.coins-opening.coins};
  if (![save.coins,save.tickets.t1,save.tickets.t10,...Object.values(deltas)].every(Number.isSafeInteger) || Math.min(save.coins,save.tickets.t1,save.tickets.t10)<0) return failure('invalid-wallet');
  const receipt={...intentOf(b),results:pulled.results,...(pulled.steps?{steps:pulled.steps}:{}),stones,tuning:'a2-approved-20261117',...tuningOf(banner),
    ...(window?{earned:pulled.earned,total:pulled.total,window:window.id}:{}),deltas,economyRevision:revision,paidPulls:save.a2Economy.paidPulls};
  const token=crypto.randomUUID();
  const statements=[
    db.prepare('UPDATE saves SET save=?,rev=rev+1,updated_at=? WHERE account_id=? AND rev=? AND save=?').bind(encoded,now,account,current.rev,current.save),
    db.prepare('UPDATE a2_wallet SET state=?,revision=revision+1,token=? WHERE account_id=? AND epoch=? AND revision=? AND state=? AND changes()=1')
      .bind(encoded,token,account,row.epoch,row.revision,row.state),
    db.prepare("INSERT INTO a2_draw_op(account_id,epoch,id,intent,receipt,token) VALUES(?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'a2-wallet-cas-conflict' END),?)")
      .bind(account,row.epoch,b.id,canonical,JSON.stringify(receipt),token),
    ...sync,
    ...Object.entries(deltas).filter(([,delta])=>delta!==0).map(([instrument,delta])=>db.prepare('INSERT INTO a2_wallet_entry(account_id,epoch,id,instrument,delta,revision) VALUES(?,?,?,?,?,?)')
      .bind(account,row.epoch,b.id,instrument,delta,revision)),
    ...stones.map(s=>db.prepare('INSERT INTO mega_region_receipt(id,account_id,region,form,shiny,seq,created) VALUES(?,?,?,?,?,?,?)')
      .bind(s.id,account,s.region,s.form,s.shiny?1:0,s.seq,now)),
    db.prepare(`INSERT INTO mega_region_counter(account_id,region,pulls,drops,miss,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(account_id,region) DO UPDATE SET pulls=excluded.pulls,drops=excluded.drops,miss=excluded.miss,updated_at=excluded.updated_at`)
      .bind(account,region,counter.pulls+count,save.megaRegion?.drops?.[region]??counter.drops,save.megaRegion?.miss?.[region]??counter.miss,now)
  ];
  try { await db.batch(statements); }
  catch (error) {
    const winner=await lookup(db,account,row.epoch,b.id,canonical);
    if (winner) return winner;
    if (/malformed JSON|UNIQUE|constraint/i.test(String(error))) return failure('conflict');
    throw error;
  }
  return {status:200,...wire({...row,state:encoded,revision},{save:encoded,rev:current.rev+1}),terminal:true,committed:true,receipt,operation:{state:'committed',intent:intentOf(b)}};
}

export async function handlePaidRegion(request,env,{now,cfg,rng=random}={}) {
  const enabled=walletEnabled(env)&&megaRegionPoolsEnabled(env);
  if (!enabled && (!env?.DB || !await walletExists(env.DB))) return null;
  try {
    const c=await gameContext(request,env,now,cfg);
    if (c.error) return c.error;
    if (!c.account) return enabled?json(401,{error:'signed-out'}):null;
    let row=await walletRow(c.db,c.account);
    if (!enabled && !row) return null;
    if ((await playerRow(c.db,c.account))?.banned) return json(403,{error:'locked'});
    const url=new URL(request.url);
    if (request.method==='GET' && url.searchParams.has('operation')) {
      if (!row || !idOK(url.searchParams.get('operation'))) return json(404,{error:'unknown-operation'});
      const result=await lookup(c.db,c.account,url.searchParams.get('epoch'),url.searchParams.get('operation'));
      return json(result?.status||404,result||{error:'unknown-operation'},{'Cache-Control':'no-store'});
    }
    let b=null;
    if (request.method==='POST') {
      b=await body(request);
      if (!b || b.protocol!==WALLET_PROTOCOL) {
        const replay=await replayLegacyRegion(c.db,c.account,b);
        return replay?json(replay.status,replay,{'Cache-Control':'no-store'}):update();
      }
      if (!enabled) return json(409,{error:'paused',committed:false});
    } else if (request.method!=='GET') return json(405,{error:'method'});
    if (!row) {
      const seeded=await seedWallet(c.db,c.account,env,now);
      if (!seeded.row) return json(409,{error:seeded.error,committed:false,messageKey:'megaRegion.walletUnavailable'});
      row=seeded.row;
    }
    if (request.method==='GET') {
      const current=await currentSave(c.db,c.account);
      return current?json(200,wire(row,current),{'Cache-Control':'no-store'}):json(409,{error:'save-line'});
    }
    if (b.epoch!==row.epoch) return json(409,{error:'epoch',committed:false});
    const allowed=new Set([...fields,'rev']);
    // A Limited draw (1.46) names banner 'limited' and no generation; it is never a target change.
    const limitedBody=Object.hasOwn(b,'banner');
    if (Object.keys(b).some(k=>!allowed.has(k)) || !idOK(b.id) ||
        (limitedBody ? b.banner!==LIMITED || b.gen!==undefined || b.action==='target' : !Number.isSafeInteger(b.gen) || b.gen<1 || b.gen>9) ||
        !Number.isSafeInteger(b.created) || !Number.isSafeInteger(b.targetRevision) || b.targetRevision<0 ||
        (b.action!==undefined && !['draw','target'].includes(b.action)) ||
        (b.action!=='target' && (![1,10,100].includes(b.n) || !['t1','t10'].includes(b.use) || b.use==='t10'&&b.n===1))) return json(400,{error:'bad-pull'});
    const result=await transact(c.db,c.account,row,b,env,now,rng);
    return json(result.status,result,{'Cache-Control':'no-store'});
  } catch (error) { return dbError(error); }
}
