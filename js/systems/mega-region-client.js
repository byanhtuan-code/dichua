/* Mega access A2 page glue: reads the two flags from this page's /api/config (js/core/cloud.js), supplies every Mega
 * ownership source to the shared model (js/systems/mega-region.js) and requests server-paid region-banner pulls.
 * With MEGA_REGION_POOLS off, afterPull returns [] without reading or writing the save. */
G.MegaRegionClient = (() => {
  const on = () => G.Cloud?.megaRegionPools === true && !!G.MegaRegion && !!G.MEGA_REGION_POOLS;
  /* MAIN 17.11: only a signed-in cloud save collects region stones (the server rolls them on paid pulls). A guest or a
   * signed-out page sees the panel with a sign-in line; its pulls are not counted. */
  const collects = () => G.Cloud?.signedIn === true && G.DB?.guest !== true;
  const levelsOn = () => G.Cloud?.megaLevels === true && !!G.MegaRegion && !!G.MEGA_REGION_POOLS;
  /* 1.46 banner Mega (flags OFF by default; /api/config sends them only when on): MEGA_BANNER_OPEN_POOL lets Alola, Galar
   * and Paldea drop stones from the open pool, MEGA_LIMITED_DROPS makes a signed-in Limited pull server-paid with a stone
   * roll. openFor(region) is the `open` argument of the shared model (js/systems/mega-region.js pool/target/rates). */
  const openPool = () => on() && G.Cloud?.megaBannerOpenPool === true;
  const limitedServer = () => on() && collects() && G.Cloud?.megaLimitedDrops === true && typeof G.Cloud?.c8Operation === 'function';
  const openFor = region => region === 'limited' ? limitedServer() : G.MEGA_REGION_POOLS?.banners?.[region]?.pool === 'open' && openPool();
  const where = (gen, banner) => banner === 'limited' ? { banner: 'limited' } : { gen };
  /* Owner answer Q2: old universal stones may level a form. Needs its own flag, MEGA_LEVELS, the owner's config answer,
   * and a limited ledger that can record a level spend (G.Limited.levelStone, added only by the post-window commit;
   * until then this is always false and nothing is offered). */
  const oldOn = () => levelsOn() && G.Cloud?.megaOldStoneLevels === true && G.MEGA_REGION_POOLS.open?.oldStonesLevelUp === true &&
    typeof G.Limited?.levelStone === 'function';
  /* Ownership from every source: the canonical collection (C8 ledger + receipted limited grants) and spent region
   * stones. null while the collection cannot say, so the model keeps the stone stored instead of guessing. */
  function owns(save, formKey) {
    if (G.MegaRegion.ownedForms(save).has(formKey)) return true;
    const row = G.MegaForms?.list?.().find(r => r.formKey === formKey);
    return row ? (row.owned === true ? true : row.owned === false ? false : null) : null;
  }
  function shinyOwns(save, formKey) {
    if (G.MegaRegion.ownedForms(save).get(formKey)?.shiny === true) return true;
    return G.MegaForms?.list?.().find(r => r.formKey === formKey)?.shiny === true;
  }
  function nonce() {
    const b = new Uint8Array(6);
    crypto.getRandomValues(b);
    return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  }
  const ctx = save => ({ rng: Math.random, nonce, owns: k => owns(save, k), shinyOwns: k => shinyOwns(save, k), levels: levelsOn(), withOld: oldOn() });
  /* Called by the ordinary banner pull after the tickets were spent and before its single commit. */
  /* Block 9 (MAIN 17.11): a region pull of a signed-in page with MEGA_REGION_POOLS on is paid by the server
   * (server/mega-region-pull.js). The page never rolls a stone and writes no pull count; afterPull stays a no-op for
   * the page-paid path (flag off, guests). */
  function afterPull() { return []; }
  const walletMode = () => {
    if (G.Cloud?.a2ServerWallet === true || G.DB?.save?.a2Economy?.protocol === 2) return true;
    // Rollback still resolves a first paid request whose response never delivered the migration marker.
    const s=scope(), q=s&&readQueue(s);
    return !!q?.entries.some(active);
  };
  const serverPaid = () => collects() && (on() || walletMode());
  function pullId() {
    const b = new Uint8Array(18);
    crypto.getRandomValues(b);
    return 'mr' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  }
  // Queue records are not save projections and never debit or roll. A sent/uncertain intent keeps its ID forever.
  let queueOwner = null;
  const queueError = (error='queued') => ({ok:false,error,queued:error==='queued'});
  function scope() {
    const s=pendingScope();
    if(!s)return null;
    if(queueOwner===null)queueOwner=s.owner;
    return s.owner===queueOwner?s:null;
  }
  const readQueue=readPending,writeQueue=writePending;
  const active = e => !['done','canceled'].includes(e.state);
  function pending() {
    if (!walletMode()) return [];
    const s=scope(), q=s&&readQueue(s);
    return q?JSON.parse(JSON.stringify(q.entries.filter(active))):[];
  }
  async function queueLock(run) {
    if (!navigator.locks?.request) return queueError('unavailable');
    return navigator.locks.request('poketide-a2-queue',{ifAvailable:true},lock=>lock?run():queueError('busy'));
  }
  // A terminal label alone is insufficient (older servers did not persist window refusals). Retire only an exact,
  // server-recorded unpaid Limited intent. Transport/adoption failures and possibly committed purchases stay active.
  function settleWindowRefusal(s,e,r) {
    const b=r?.body, op=b?.operation, keys=Object.keys(e.payload).filter(k=>k!=='rev');
    if (e.payload.banner!=='limited' || b?.error!=='window-closed' || b.terminal!==true || b.committed!==false ||
        op?.state!=='rejected' || !keys.every(k=>op.intent?.[k]===e.payload[k]) ||
        G.Server.historyKey()!==s.owner || G.DB.save.created!==s.created) return null;
    const latest=readPending(s), entry=latest?.entries.find(row=>row.id===e.id);
    if (!entry) return queueError('storage');
    entry.state='done'; entry.error='window-closed'; entry.refusal=op;
    return writePending(s,latest)?queueError('window-closed'):queueError('storage');
  }
  async function pump(s,q) {
    const e=q.entries.find(active);
    if (!e) return queueError('empty');
    if(e.payload.protocol!==2)return legacyRequest(s,q,e);
    if (navigator.onLine===false) return queueError();
    if (e.owner!==s.owner || G.Server.historyKey()!==s.owner || G.DB.save.created!==s.created) return queueError('identity');
    if (!e.payload.epoch) {
      if (e.state!=='queued' || !on() || G.Cloud.a2ServerWallet!==true) return queueError('paused');
      await G.Server.refresh(true);
      if (G.Server.historyKey()!==s.owner) return queueError('identity');
      const response=await G.Cloud.api('/api/mega-region/pull');
      if (G.Server.historyKey()!==s.owner || G.DB.save.created!==s.created) return queueError('identity');
      const state=response.body;
      if (response.status!==200 || state?.protocol!==2 || typeof state.epoch!=='string' || state.save?.created!==s.created || !Number.isSafeInteger(state.targetRevision)) return queueError('wallet-unavailable');
      if (q.account && q.account!==state.account) return queueError('identity');
      q.account=state.account; q.epoch=state.epoch;
      e.payload.epoch=state.epoch; e.payload.targetRevision=state.targetRevision;
      if (!writeQueue(s,q)) return queueError('storage');
    }
    const wasSent=e.state!=='queued';
    e.state='sent';
    if (!writeQueue(s,q)) return queueError('storage');
    const expected={owner:s.owner,created:s.created};
    let r;
    if (wasSent) r=await G.Cloud.c8Operation('/api/mega-region/pull',e.payload,expected,{receiptOnly:true});
    if (!r || r.status===404) r=await G.Cloud.c8Operation('/api/mega-region/pull',e.payload,expected);
    if (!r?.ok || !r.durableAdopted || r.body?.receipt?.id!==e.id) {
      const settled=settleWindowRefusal(s,e,r); if(settled)return settled;
      e.error=r?.error||'unavailable'; writeQueue(s,q);
      return {ok:false,error:r?.status===426?'update-required':e.error,queued:r?.status===0||!r?.status};
    }
    // The paid save is durably adopted by the real Cloud client. No local stone spend or refund is inferred here.
    e.state='accepted'; e.error=null; e.receipt=r.body.receipt;
    if (!writeQueue(s,q)) return queueError('storage');
    return {ok:true,receipt:r.body.receipt,stones:r.body.receipt.stones||[]};
  }
  async function resume() {
    if (!walletMode()) return queueError('unavailable');
    return queueLock(async()=>{const s=scope(),q=s&&readQueue(s);return q?pump(s,q):queueError('identity');});
  }
  async function cancel(id) {
    const result=await queueLock(async()=>{
      const s=scope(),q=s&&readQueue(s),e=q?.entries.find(e=>e.id===id);
      if (!e || e.state!=='queued') return false;
      e.state='canceled';return writeQueue(s,q);
    });
    return result===true;
  }
  async function presented(id) {
    return queueLock(async()=>{const s=scope(),q=s&&readQueue(s),e=q?.entries.find(e=>e.id===id);if(!e||e.state!=='accepted')return false;e.state='done';return writeQueue(s,q);});
  }
  async function queuedPull(gen,n,use,banner) {
    return queueLock(async()=>{
      const s=scope(),q=s&&readQueue(s);
      if (!q) return queueError('storage');
      if (navigator.onLine!==false && q.entries.some(active)) return pump(s,q);
      if (!on() || G.Cloud.a2ServerWallet!==true) return queueError('paused');
      const id=pullId();
      q.entries.push({id,owner:s.owner,state:'queued',payload:{id,protocol:2,epoch:null,created:s.created,...where(gen,banner),n,use,targetRevision:0}});
      if (!writeQueue(s,q)) return queueError('storage');
      return navigator.onLine===false?queueError():pump(s,q);
    });
  }
  async function setTarget(gen,value,kind='mega') {
    if (!walletMode() || !on() || navigator.onLine===false) return queueError('unavailable');
    return queueLock(async()=>{
      const s=scope(),q=s&&readQueue(s);
      if (!q || q.entries.some(active)) return queueError('queued');
      await G.Server.refresh(true);
      const r=await G.Cloud.api('/api/mega-region/pull');
      if (G.Server.historyKey()!==s.owner || r.status!==200 || r.body?.save?.created!==s.created) return queueError('identity');
      const payload={id:pullId(),protocol:2,epoch:r.body.epoch,created:s.created,gen,n:0,use:'target',targetRevision:r.body.targetRevision,action:'target',kind,value};
      return G.Cloud.c8Operation('/api/mega-region/pull',payload,{owner:s.owner,created:s.created});
    });
  }
  // Shared versioned store for the legacy paid intent and the server-wallet offline queue.
  function pendingScope() {
    const owner=G.Server?.historyKey?.(),created=G.DB?.save?.created;
    return collects()&&owner&&Number.isSafeInteger(created)?{owner,created,key:'pt.a2.queue2.'+encodeURIComponent(owner)+'.'+created}:null;
  }
  function readPending(s) {
    try {
      const raw=localStorage.getItem(s.key);
      if (raw) {
        const q=JSON.parse(raw);
        return q.v===2&&q.owner===s.owner&&q.created===s.created&&Array.isArray(q.entries)?q:null;
      }
      // Preserve intents written by the first review correction; never replace their operation identity.
      const previous=localStorage.getItem('pt.a2.legacy-pending.'+encodeURIComponent(s.owner)+'.'+s.created);
      const payload=previous?JSON.parse(previous):null;
      if(payload&&payload.created!==s.created)return null;
      return {v:2,owner:s.owner,created:s.created,entries:payload?[{id:payload.id,owner:s.owner,state:'sent',payload}]:[]};
    } catch { return null; }
  }
  function writePending(s,q) {
    try {const raw=JSON.stringify(q);localStorage.setItem(s.key,raw);return localStorage.getItem(s.key)===raw;}catch{return false;}
  }
  const pendingActive=e=>!['done','canceled'].includes(e.state);
  async function legacyRequest(s,q,e) {
    if(e.owner!==s.owner||G.Server.historyKey()!==s.owner||G.DB.save.created!==s.created)return {ok:false,error:'identity'};
    const r=await G.Cloud.c8Operation('/api/mega-region/pull',e.payload,{created:s.created,owner:s.owner});
    if (!r || r.ok!==true || !r.body?.receipt) return settleWindowRefusal(s,e,r) || {ok:false,error:r?.error||'unavailable'};
    if(r.durableAdopted!==true)return {ok:false,error:'storage'};
    // 1.46: the page never spends a stone locally; new stones stay stored until the player spends them on the server.
    const stones=(r.body.receipt.stones||[]).map(stone=>({...stone,use:null}));
    const latest=readPending(s),entry=latest?.entries.find(row=>row.id===e.id);
    if(!entry)return {ok:false,error:'storage'};
    entry.state='done';entry.receipt=r.body.receipt;
    if(!writePending(s,latest))return {ok:false,error:'storage'};
    return {ok:true,receipt:r.body.receipt,stones};
  }
  async function legacyPull(gen,n,use,banner) {
    if(!navigator.locks?.request)return {ok:false,error:'unavailable'};
    return navigator.locks.request('poketide-a2-queue',{ifAvailable:true},async lock=>{
      if(!lock)return {ok:false,error:'busy'};
      const s=pendingScope(),q=s&&readPending(s);
      if(!q)return {ok:false,error:'storage'};
      let e=q.entries.find(pendingActive);
      if(e?.payload.protocol===2)return {ok:false,error:'update-required'};
      if(!e){const id=pullId();e={id,owner:s.owner,state:'sent',payload:{id,created:s.created,...where(gen,banner),n,use}};q.entries.push(e);}
      if(!writePending(s,q))return {ok:false,error:'storage'};
      return legacyRequest(s,q,e);
    });
  }
  async function pull(gen,n,use,banner) {
    if(!serverPaid()||typeof G.Cloud?.c8Operation!=='function')return {ok:false,error:'unavailable'};
    // A Limited pull goes to the server only with MEGA_LIMITED_DROPS on; otherwise the page pays it as before.
    if(banner!==undefined&&(banner!=='limited'||!limitedServer()))return {ok:false,error:'unavailable'};
    return walletMode()?queuedPull(gen,n,use,banner):legacyPull(gen,n,use,banner);
  }
  /* After a 200 save reply that carries megaRegion: unite it into the page copy. 1.46: nothing is spent here; the
   * server spends stones (spend below). Returns the stones that first reached this page, for the toasts. */
  function settle(megaRegion) {
    if (walletMode()) return [];
    if (!on() || !megaRegion || typeof megaRegion !== 'object') return [];
    current();   // a run in progress keeps its snapshot before the page copy changes
    const save = G.DB.save;
    const seen = new Set(Object.keys(save.megaRegion?.stones || {}));
    G.MegaRegion.mergeInto(save, { megaRegion });
    return G.MegaRegion.storedStones(save).filter(s => !seen.has(s.id)).map(s => ({ ...s, use: null }));
  }
  /* What spending a stored stone would do now (dry run on a copy, never on the save): {use, dust} or null. The page
   * shows this preview; the server checks the same use with the same model before it spends. */
  function preview(stoneId) {
    const save = G.DB?.save;
    // Wallet accounts preview and spend too: the spend route runs inside the wallet transaction (Review A F4).
    if ((!on() && !levelsOn()) || !save?.megaRegion?.stones?.[stoneId]) return null;
    const copy = JSON.parse(JSON.stringify({ created: save.created, megaRegion: save.megaRegion, megaLevel: save.megaLevel, coins: save.coins }));
    const use = G.MegaRegion.spendStored(copy, stoneId, ctx(save));
    // A stone unlocks a missing form of a Pokemon the player owns, never a new Pokemon (same rule on the server).
    if (use === 'unlock' && !save.owned?.[parseInt(copy.megaRegion.stones[stoneId].form, 10)]) return null;
    const stone = copy.megaRegion.stones[stoneId];
    return use ? { use, form: stone.form, shiny: stone.shiny === true, ...(use === 'dust' ? { dust: stone.dust } : {}) } : null;
  }
  /* Player spends a stored stone after the preview: one server operation (POST /api/mega-region/spend). The adopted
   * save carries the result; nothing is changed on the page before the server answers. A retry of the same stone in this
   * page reuses its operation id, so a lost answer can never spend twice (the server also keys the spend by stone). */
  const spendIds = new Map();
  async function spend(stoneId) {
    if (!collects() || typeof G.Cloud?.c8Operation !== 'function') return { ok: false, error: 'unavailable' };
    const p = preview(stoneId);
    if (!p) return { ok: false, error: 'not-allowed' };
    const key = stoneId + '|' + p.use;
    if (!spendIds.has(key)) spendIds.set(key, pullId());
    const r = await G.Cloud.c8Operation('/api/mega-region/spend', { id: spendIds.get(key), stone: stoneId, use: p.use, confirm: p.use === 'dust' });
    if (!r || r.ok !== true || !r.body?.receipt || r.durableAdopted !== true) return { ok: false, error: r?.error || 'unavailable' };
    spendIds.delete(key);
    refreshBaseline();   // spends happen between runs; the next run starts from this result
    return { ok: true, receipt: r.body.receipt };
  }
  /* Compatibility for old callers: a stored stone is never spent locally any more. */
  function spendStored() { return null; }
  /* Run snapshot (Review A F8, item 5): ownership and levels are read at run start and stay fixed for that run; a save
   * adopted, a stone spent or a cloud copy reconciled during the run applies from the next run. js/game.js calls
   * captureRun(epoch) at each run start. Between runs (G.Game.state 'ui' or 'over') reads are live and also refresh the
   * baseline; a run epoch that started without the hook takes that baseline, never the live save, so an adoption after
   * the start cannot reach the run. */
  const idle = () => !G.Game || G.Game.state === 'ui' || G.Game.state === 'over';
  function verified() {
    const save = G.DB?.save, levels = {}, owned = {};
    const region = save && (on() || levelsOn()) ? [...G.MegaRegion.ownedForms(save).keys()].sort() : [];
    if (!levelsOn() || !save) return { levels, owned, region };
    for (const form of Object.keys(save.megaLevel && typeof save.megaLevel === 'object' ? save.megaLevel : {}))
      levels[form] = G.MegaRegion.level(save, form, oldOn());
    const keys = new Set([...G.MegaRegion.ownedForms(save).keys(), ...(G.MegaForms?.list?.() || []).filter(r => r.owned === true).map(r => r.formKey)]);
    for (const formKey of keys) if (owns(save, formKey) === true) owned[formKey] = { shiny: shinyOwns(save, formKey) === true };
    return { levels, owned, region };
  }
  let runSnap = null, baseline = null;
  try { baseline = verified(); } catch { baseline = null; }
  function refreshBaseline() { try { baseline = verified(); } catch { /* keep the previous baseline */ } return baseline; }
  function captureRun(epoch) {
    if (!Number.isSafeInteger(epoch)) { runSnap = null; return; }
    runSnap = { epoch, ...refreshBaseline() };
  }
  /* The snapshot this run uses, or the live verified state between runs. */
  function current() {
    if (idle()) return refreshBaseline();
    const epoch = G.Game?.runEpoch;
    if (!Number.isSafeInteger(epoch)) return null;
    if (!runSnap || runSnap.epoch !== epoch) runSnap = { epoch, ...(baseline || { levels: {}, owned: {}, region: [] }) };
    return runSnap;
  }
  const runMap = () => current()?.levels || null;
  /* Mega level (MEGA_LEVELS on only). The Mega activation already multiplied atkMul and maxHp by G.MEGA_PLAYER; the level
   * raises that multiplier ADDITIVELY (owner 17.11: additive): x(1.20 + 0.06 level) via G.MegaPower, the one formula.
   * Refills hp like the activation itself. Off, level 0 or no run changes nothing. */
  function applyLevel(player, key) {
    if (!levelsOn() || !player || typeof key !== 'string' || !G.MegaPower) return 0;
    const lv = runMap()?.[key] || 0;
    if (!lv) return 0;
    const attack = G.MegaPower.attack(lv);
    player.atkMul *= attack / G.MEGA_PLAYER.attack;
    if (G.MegaPassives?.FLAG === true) G.MegaPassives.setAttackScale?.(player, attack);
    player.maxHp *= G.MegaPower.hp(lv) / G.MEGA_PLAYER.hp;
    player.hp = player.maxHp;
    return lv;
  }
  /* Read-only projection for other lanes (co-op Mega, team 19.11): every owned Mega form with its shiny flag and the
   * level, from the same run snapshot as applyLevel (ownership frozen too). null while MEGA_LEVELS is off. */
  function projection() {
    if (!levelsOn()) return null;
    const snap = current() || { levels: {}, owned: {} }, out = {};
    for (const [formKey, o] of Object.entries(snap.owned))
      out[formKey] = Object.freeze({ owned: true, shiny: o.shiny === true, level: snap.levels[formKey] || 0 });
    return Object.freeze(out);
  }
  /* Region-owned Mega forms of this run for the solo run proof (glue G1, js/systems/mega.js soloProof): forms unlocked by
   * a server-spent region stone, from the run snapshot (live between runs), signed-in cloud saves only. [] when off. */
  function soloOwned() {
    if ((!on() && !levelsOn()) || !collects()) return [];
    return [...(current()?.region || [])];
  }
  /* Stored limited universal stones that could level `formKey` now ([] when not allowed). */
  function oldStonesFor(save, formKey) {
    if (!oldOn() || owns(save, formKey) !== true || G.MegaRegion.level(save, formKey, true) >= G.MEGA_REGION_POOLS.levelMax) return [];
    return (G.Limited.availableStones?.(save) || []).filter(s => s && !s.stoneType && typeof s.id === 'string');
  }
  /* Spend one old universal stone as +1 level: the limited ledger records the spend and its own receipt
   * (G.Limited.levelStone), then the level row names it as 'lim:<id>'. One save change; the caller commits once. */
  function levelWithOldStone(stoneId, formKey) {
    const save = G.DB.save;
    if (!oldStonesFor(save, formKey).some(s => s.id === stoneId)) return false;
    if (G.Limited.levelStone(save, stoneId, formKey) !== true) return false;
    const row = G.MegaRegion.levelRow(save, formKey);
    if (!row.r.includes('lim:' + stoneId)) row.r.push('lim:' + stoneId);
    return true;
  }
  return Object.freeze({ on, collects, serverPaid, openPool, limitedServer, openFor, walletMode, pull, pending, resume, cancel, presented, setTarget, levelsOn, oldOn, afterPull, settle, preview, spend, spendStored, ctx, captureRun, applyLevel, projection, soloOwned, oldStonesFor, levelWithOldStone });
})();
