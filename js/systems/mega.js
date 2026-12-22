/* Mega bosses (1.1, E9). From G.MEGA.from every G.MEGA.every-th boss is a Mega form of a species from the run
 * region's generation (any generation when it has none). It spawns in its normal form and Mega Evolves after
 * G.MEGA.transformAt seconds with the 1.0 evolution glow. Stronger than the plain boss (HP, damage, size), with an
 * aura of its first type; same behaviour. After G.MEGA.riftFrom rift legendaries may appear Mega or Primal.
 * Rewards: a Pokeball two rarity steps up, stardust (economy.js runDust), +50% research of the base species. */
G.Mega = (() => {
  const SOLO_PLAYER_AT = 1800;
  let used = new Set(), forceRift = false;
  const C = () => G.MEGA;
  const has = m => !!(G.SPRITE_FORMS && G.SPRITE_FORMS[m.key]) && !!G.DEX_BY[m.dex];
  // Mega forms draw 12% larger than the same partner's normal sprite. Draw scale only: the hit radius, collisions and
  // damage keep the normal numbers, exactly like the 8% per evolution stage above.
  const visualScale = (player, isMega) =>
    (1 + (G.EVOLUTION.grow ?? 0.08) * (player.evolutionStage || 0)) * (isMega ? (G.MEGA_PLAYER.draw ?? 1.12) : 1);
  const calm = () => !!(G.Settings && G.Settings.get('calm'));

  // Ephemeral original-run authority. Only the native time-zero boundary may mint a token.
  const soloAuthorities = new WeakMap();
  let soloRun = null;
  // SHA-256 of a string (UTF-8), hex. Synchronous so the proof stays a plain read at the run boundary.
  function sha256(text) {
    const K = [], H = [], bytes = [...new TextEncoder().encode(text)], words = [];
    for (let n = 2, found = 0; found < 64; n++) {
      if ([...Array(n - 2).keys()].some(i => n % (i + 2) === 0)) continue;
      if (found < 8) H.push(Math.pow(n, 1 / 2) * 2 ** 32 | 0);
      K.push(Math.pow(n, 1 / 3) * 2 ** 32 | 0); found++;
    }
    const length = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (length >>> (i * 8)) & 255);
    for (let i = 0; i < bytes.length; i += 4) words.push(bytes[i] << 24 | bytes[i + 1] << 16 | bytes[i + 2] << 8 | bytes[i + 3]);
    const rot = (x, n) => x >>> n | x << (32 - n);
    for (let j = 0; j < words.length; j += 16) {
      const w = words.slice(j, j + 16), h = H.slice();
      for (let i = 0; i < 64; i++) {
        if (i >= 16) {
          const a = w[i - 15], b = w[i - 2];
          w[i] = (w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ a >>> 3) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ b >>> 10)) | 0;
        }
        const t1 = h[7] + (rot(h[4], 6) ^ rot(h[4], 11) ^ rot(h[4], 25)) + (h[4] & h[5] ^ ~h[4] & h[6]) + K[i] + w[i];
        const t2 = (rot(h[0], 2) ^ rot(h[0], 13) ^ rot(h[0], 22)) + (h[0] & h[1] ^ h[0] & h[2] ^ h[1] & h[2]);
        h.unshift((t1 + t2) | 0); h[4] = (h[4] + t1) | 0; h.pop();
      }
      for (let i = 0; i < 8; i++) H[i] = (H[i] + h[i]) | 0;
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  // Limited-banner Mega confirmed by their own receipts (G.MegaForms.limitedOwned), never by a collection row whose
  // source could be the C8 ledger, never by a bare owned flag and never by save.megaForms. The revision hashes only
  // the receipts that confirm a form (normal, shiny, stone use): a free species choice spent mid-run keeps the run.
  // JSON object field order is transport detail, not a change to a receipted entitlement.
  function canonicalReceipt(receipt) {
    const ordered = value => Array.isArray(value) ? value.map(ordered) :
      value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
    return JSON.stringify(ordered(JSON.parse(receipt)));
  }
  function limitedProof() {
    if (!G.Limited || typeof G.MegaForms?.limitedOwned !== 'function') return null;
    const rows = G.MegaForms.limitedOwned().filter(row => G.PLAYER_MEGAS.some(m => m.dex === row.dex));
    if (!rows.length) return null;
    const receipts = [...new Set(rows.flatMap(row => row.receipts).map(canonicalReceipt))].sort();
    return { owned: [...new Set(rows.map(row => row.dex))], revision: sha256(JSON.stringify(receipts)) };
  }
  // The shiny version is a Limited-banner entitlement: only a shiny receipt for that exact form offers it, never the
  // partner's shiny flag and never a bare save flag. The save keeps only the player's choice; shiny is the default.
  function shinyOwned(form) {
    try { return G.MegaForms?.limitedOwned?.().some(row => row.formKey === form.key && row.shiny === true) === true; }
    catch { return false; }
  }
  function megaStyle(key) {
    const form = G.PLAYER_MEGAS?.find(m => m.key === key);
    if (!form || !shinyOwned(form)) return 'normal';
    return G.DB?.save?.megaStyle?.[form.key] === 'normal' ? 'normal' : 'shiny';
  }
  function setMegaStyle(key, style) {
    const save = G.DB?.save, form = G.PLAYER_MEGAS?.find(m => m.key === key);
    if (!save || !form || (style !== 'normal' && style !== 'shiny') ||
        (style === 'shiny' && !shinyOwned(form))) return false;
    if (!save.megaStyle || typeof save.megaStyle !== 'object' || Array.isArray(save.megaStyle)) save.megaStyle = {};
    save.megaStyle[form.key] = style;
    return true;
  }
  function soloProof() {
    try {
      const proof = G.MegaLedger?.state, history = G.Server?.historyKey?.(), created = G.DB?.save?.created;
      if (!Number.isSafeInteger(created) || created < 0) return null;
      const ledger = !G.DB?.guest && !!proof && proof.version === 2 && proof.confirmed === true &&
          /^[a-f0-9]{32}$/.test(history || '') && proof.owner === history && proof.created === created &&
          /^[a-f0-9]{64}$/.test(proof.revision || '') && Array.isArray(proof.owned) &&
          proof.owned.length <= G.PLAYER_MEGAS.length && new Set(proof.owned).size === proof.owned.length &&
          proof.owned.every(dex => G.PLAYER_MEGAS.some(m => m.dex === dex));
      let banner = null;
      try { banner = limitedProof(); } catch { banner = null; }
      if (!ledger && !banner) return null;
      const owner = ledger ? history : 'local';
      const revision = ledger ? proof.revision : banner.revision;
      const owned = [...new Set([...(ledger ? proof.owned : []), ...(banner ? banner.owned : [])])].sort((a, b) => a - b);
      return { owner, created, revision, owned, ledger,
        signature: JSON.stringify([owner, created, revision, owned]) };
    } catch { return null; }
  }
  // Read-only copy for run UI: what the next run authority would hold and whether a C8 ledger backs it.
  function soloProofView() {
    const proof = soloProof();
    return proof && Object.freeze({ owner: proof.owner, created: proof.created, revision: proof.revision,
      owned: Object.freeze([...proof.owned]), ledger: proof.ledger });
  }
  function retireSoloAuthority(authority) {
    const entry = authority && soloAuthorities.get(authority);
    if (!entry) return false;
    entry.active = false;
    return true;
  }
  function validateSoloAuthority(player, authority) {
    const entry = authority && soloAuthorities.get(authority);
    if (!entry || !entry.active) return false;
    const game = G.Game, proof = soloProof();
    if (entry !== soloRun || game !== entry.game || game?.player !== player || player !== entry.player ||
        player.dead || player.visualDisposed || game.runEpoch !== entry.epoch || game.training || game.daily || game.event ||
        game.duel || G.Coop?.active || game.state === 'ui' || game.state === 'over' || !proof || proof.signature !== entry.signature) {
      entry.active = false;
      return false;
    }
    return true;
  }
  function captureSoloAuthority(player) {
    const game = G.Game, epoch = game?.runEpoch;
    if (!game || !player || !Number.isSafeInteger(epoch) || epoch < 1) return null;
    if (soloRun && (game !== soloRun.game || epoch < soloRun.epoch)) {
      soloRun.active = false;
      return null;
    }
    if (soloRun && epoch === soloRun.epoch) {
      if (game.player !== player || player !== soloRun.player) soloRun.active = false;
      return game.st?.time === 0 && validateSoloAuthority(player, soloRun.authority) ? soloRun.authority : null;
    }
    if (soloRun) soloRun.active = false;
    const entry = soloRun = { game, epoch, player, active: false, authority: null };
    const proof = soloProof();
    if (game.player !== player || game.st?.time !== 0 || game.state !== 'playing' || game.training || game.daily ||
        game.event || game.duel || G.Coop?.active || player.dead || player.visualDisposed || !proof) return null;
    const authority = Object.freeze({ version: 1, kind: 'solo-mega-original/1', owner: proof.owner, created: proof.created,
      runEpoch: epoch, playerRef: player, ledgerRevision: proof.revision, owned: Object.freeze(proof.owned) });
    entry.authority = authority; entry.signature = proof.signature; entry.active = true;
    soloAuthorities.set(authority, entry);
    return authority;
  }

  // Native account-checkpoint restoration retains the original proof; later unlocks cannot extend this run.
  function restoreSoloAuthority(player, original) {
    const game=G.Game, proof=soloProof(), view=soloProofView();
    if(!original || !proof || JSON.stringify(view)!==JSON.stringify(original) ||
        !G.SoloRun?.restoringPlayer(player) || game.player!==player || game.state!=='paused') return null;
    if(soloRun)soloRun.active=false;
    const authority=Object.freeze({version:1,kind:'solo-mega-original/1',owner:proof.owner,created:proof.created,
      runEpoch:game.runEpoch,playerRef:player,ledgerRevision:proof.revision,owned:Object.freeze(proof.owned)});
    soloRun={game,epoch:game.runEpoch,player,active:true,authority,signature:proof.signature};
    soloAuthorities.set(authority,soloRun);return authority;
  }

  function reset() { used = new Set(); }

  /* Is the boss spawning at time t a Mega? Counts the boss slots from G.MEGA.from up to t. */
  function isMegaSlot(t) {
    if (t < C().from) return false;
    const n = G.Enemies.BOSS_SLOTS.filter(s => s.at >= C().from && s.at <= t + 1e-6).length;
    return n > 0 && (n - 1) % C().every === 0;
  }

  /* Form for an ordinary Mega boss, or null. */
  function pick(t, rng = Math.random) {
    if (!isMegaSlot(t)) return null;
    const all = G.MEGAS.filter(m => has(m) && !G.DEX_BY[m.dex].leg && !used.has(m.key));
    const region = G.World && G.World.region;
    const gen = region ? G.Regions.ALL.findIndex(r => r.id === region) + 1 : 0;
    const own = all.filter(m => G.DEX_BY[m.dex].gen === gen);
    const pool = own.length ? own : all;
    if (!pool.length) return null;
    const m = pool[Math.floor(rng() * pool.length)];
    used.add(m.key);
    return m;
  }

  const title = m => G.L('mega.' + m.kind, G.DEX_BY[m.dex].name);

  /* Make e a Mega boss: stronger now, Mega Evolution after transformAt seconds. */
  function arm(e, m) {
    e.mega = { key: m.key, kind: m.kind, t: C().transformAt, done: false, fx: 0, title: title(m) };
    e.maxHp = e.hp = Math.round(e.maxHp * C().hp);
    e.dmg *= C().dmg;
    G.Sprites.preload([m.key], 4000, e.shiny);
    return e;
  }

  /* Rift legendary: its Mega or Primal form after riftFrom with riftChance (or when forced by the test hook). */
  function riftLegend(e, t, rng = Math.random) {
    const m = G.MEGAS.find(x => x.dex === e.dex && has(x));
    if (!m) return false;
    if (!forceRift && !(t >= C().riftFrom && rng() < C().riftChance)) return false;
    forceRift = false;
    arm(e, m);
    return true;
  }

  function transform(e) {
    const M = e.mega, shiny = e.shiny && !!G.SPRITE_FORMS[M.key].sh;
    M.done = true; M.fx = 1.1;
    e.name = M.title;                         // Boss bar and messages show the Mega name.
    e.skin = M.key;
    e.scale *= C().size;
    e.replaceVisuals(M.key, e.scale, shiny);
    e.r = G.Sprites.bodyRadius(M.key, e.scale);
    e.bodyH = G.Sprites.bodyHeight(M.key, e.scale);
    e.flash = 0.3;
    G.FX.ring(e.x, e.y, 10, 140, '#fff7b0', 0.7, 6);
    G.Camera.kick(0.8);
    G.Audio.sfx('legend');
    G.Spawner.say(M.title.toUpperCase(), calm() ? 1.6 : 3.2, true);
  }

  function update(dt) {
    for (const e of G.EnemyMgr.all()) {
      const M = e.mega;
      if (!M || e.dead || e.remote) continue;
      if (!M.done) { M.t -= dt; if (M.t <= 0) transform(e); }
      else if (M.fx > 0) M.fx = Math.max(0, M.fx - dt);
    }
  }

  /* Aura under a Mega boss and the evolution glow around the change. */
  function drawables() {
    const out = [], now = performance.now() / 1000;
    for (const e of G.EnemyMgr.all()) {
      const M = e.mega;
      if (!M || e.dead) continue;
      const col = G.U.TYPE_COLOR[(G.DEX_BY[e.dex] || { types: ['normal'] }).types[0]] || '#ffffff';
      if (M.done && !calm()) out.push({ y: e.y - 1, draw(ctx) {
        ctx.save();
        ctx.globalAlpha = 0.28 + Math.sin(now * 4) * 0.1;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.ellipse(e.x, e.y, e.r * 2.2, e.r * 0.9, 0, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = 0.5; ctx.strokeStyle = col; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(e.x, e.y, e.r * 2.6, e.r * 1.05, 0, 0, 6.2832); ctx.stroke();
        ctx.restore();
      } });
      // Glow: the last 0.7 s before the change and 1.1 s after it, as in the partner's evolution (G.EVOLUTION).
      const k = !M.done ? (M.t < 0.7 ? 1 - M.t / 0.7 : 0) : M.fx / 1.1;
      if (k > 0) out.push({ y: e.y + 1, draw(ctx) {
        const r = G.EVOLUTION.auraRadius * (calm() ? 0.5 : 1), cy = e.y - e.bodyH / 2;
        ctx.save();
        const g = ctx.createRadialGradient(e.x, cy, 0, e.x, cy, r);
        g.addColorStop(0, `rgba(255,255,255,${0.9 * k})`); g.addColorStop(0.3, `rgba(255,250,190,${0.7 * k})`); g.addColorStop(1, 'rgba(140,225,255,0)');
        ctx.fillStyle = g; ctx.fillRect(e.x - r, cy - r, r * 2, r * 2);
        ctx.restore();
      } });
    }
    return out;
  }

  function playerChoice(player, authority, context) {
    if (!validateSoloAuthority(player, authority)) return null;
    if (G.Game?.training || !player || player.dead || player.visualDisposed || player.evolving || player.playerMega ||
        !context || context.mode !== 'solo' || !Number.isFinite(context.time) || context.time < SOLO_PLAYER_AT) return null;
    return G.PLAYER_MEGAS.find(m => m.dex === player.dex && authority.owned.includes(m.dex) && has(m)) || null;
  }

  // Passive co-op choice only; the existing native activation/consumer owns entitlement, once and health.
  function coopPlayerChoice(player, ledger, context) {
    if (!player || player !== G.Coop?.local || player.remote || player.dead || player.visualDisposed || player.evolving ||
        player.playerMega || player.mods?.c8Mega || player._c8MegaHp || !context || (context.mv !== 'coop-mega/1' && !(context.mv === 'coop-mega/2' && G.MegaPassives?.FLAG === true)) ||
        context.mode !== 'normal' || context.phase !== 'playing' || context.enabled !== true || context.observer !== false ||
        context.down !== false || context.quarantined !== false || context.baselineReady !== true ||
        context.member !== player.uid || context.dex !== player.dex || !Number.isSafeInteger(context.hostTimeMs) ||
        context.hostTimeMs < G.MEGA_PLAYER.at * 1000 || !ledger || !Array.isArray(ledger.owned)) return null;
    return G.PLAYER_MEGAS.find(m => m.dex === player.dex && ledger.owned.includes(m.dex) && has(m)) || null;
  }

  // Solo context comes from the run owner; co-op uses its existing native activation consumer.
  function activatePlayer(player, authority, context) {
    const m = playerChoice(player, authority, context);
    if (!m) return false;
    const scale = visualScale(player, true);
    const shiny = megaStyle(m.key) === 'shiny' && !!G.SPRITE_FORMS[m.key].sh;
    const animator = player.makeVisualAnimator(m.key, scale, shiny);
    for (const old of player.visualAnimators()) if (old) old.dispose();
    player.evolutionQueue.length = 0;
    player.anim = animator;
    player.bodyH = G.Sprites.bodyHeight(m.key, scale);
    player.playerMega = { dex: m.dex, key: m.key, at: context.time };
    player.atkMul *= G.MEGA_PLAYER.attack;
    player.spdMul *= G.MEGA_PLAYER.speed;
    player.maxHp *= G.MEGA_PLAYER.hp;
    player.hp = player.maxHp;
    G.Sprites.preload([m.key], 8000, shiny);
    return true;
  }

  // Called only on fresh native grouped totals, never on an already resolved player.S object.
  function coopStats(out,mods) {
    if (mods?.c8Mega) { out.dmg *= G.MEGA_PLAYER.attack; out.spd *= G.MEGA_PLAYER.speed; }
  }
  // Must list every native field js/net/coop.js SNAP_FIELDS checkpoints, or commitLocalMegaDelivery refuses the partner.
  const COOP_PARTNER_FIELDS=['x','y','hp','maxHp','_statHp','_c8MegaHp','baseSpd','baseAtk','_atkMul','_spdMul','_cdMul','_xpMul','_coinMul','_magnet','armorK','level','xp','xpNext','dead','bonds','evolutionStage','starterDex','statsTaken','mods','items','rerolls','bind','active','hypnoUses'];
  function coopVisual(player,m,active=true){
    const scale=visualScale(player,!!active),key=active?m.key:player.dex;
    const shiny=!!player.shiny&&(active?!!G.SPRITE_FORMS[m.key].sh:G.Sprites.hasShiny(player.dex));
    return {key,scale,anim:player.makeVisualAnimator(key,scale,shiny)};
  }
  function installCoopVisual(player,m,visual,active=true){
    const old=[...player.visualAnimators()];player.evolutionQueue.length=0;player.anim=visual.anim;player.bodyH=G.Sprites.bodyHeight(visual.key,visual.scale);
    if(active)player.playerMega={dex:m.dex,key:m.key,kind:'coop'};else if(player.playerMega?.kind==='coop'){
      if (G.MegaPassives?.FLAG === true) G.CoopPassives?.clear(player);
      delete player.playerMega;
    }
    for(const anim of old)if(anim&&anim!==visual.anim)anim.dispose();
  }
  function setCoopVisual(player,form,active=true){
    const m=G.PLAYER_MEGAS.find(x=>x.key===form&&x.dex===player?.dex);
    if(!m||!has(m)||player.visualDisposed)return {ok:false,error:'player'};
    installCoopVisual(player,m,coopVisual(player,m,active),active);return {ok:true,remote:true};
  }
  // Prepare with the SAME native stat method on a shadow, without touching live health or a store.
  function prepareCoopPlayer(player,form){
    const m=G.PLAYER_MEGAS.find(x=>x.key===form&&x.dex===player?.dex);
    if(!m||!has(m)||player.dead||player.evolving||player.visualDisposed||player.mods?.c8Mega||player._c8MegaHp||player.c8MegaStatsVersion!=='coop-mega/1')return {ok:false,error:'baseline-unknown'};
    const before=JSON.stringify(COOP_PARTNER_FIELDS.map(k=>player[k]));
    const shadow=Object.assign(Object.create(Object.getPrototypeOf(player)),player);
    shadow.mods=JSON.parse(JSON.stringify(player.mods));shadow.mods.c8Mega=true;
    shadow.refreshStats();shadow.hp=shadow.maxHp;
    const base=G.Stats.total(player.mods);
    if(Math.abs(shadow.S.dmg-base.dmg*G.MEGA_PLAYER.attack)>1e-9||Math.abs(shadow.S.spd-base.spd*G.MEGA_PLAYER.speed)>1e-9)return {ok:false,error:'integration-required'};
    const partner={dex:player.dex,shiny:player.shiny,fields:{},moves:player.moves.map(m=>[m.id,m.lvl,!!m.evolved]),slots:player.slots.map(s=>s.map(m=>player.moves.indexOf(m)))};
    for(const k of COOP_PARTNER_FIELDS)partner.fields[k]=shadow[k];
    // The local checkpoint carries a fingerprint only for a listed form in a v2 run.
    const passive=G.Coop?.megaRunVersion === 'coop-mega/2' ? G.CoopPassives?.coopFingerprintFor(form) : null;
    if(passive)partner.passive=passive;
    const serialized=JSON.stringify(partner),visual=coopVisual(player,m);
    return {ok:true,partner:JSON.parse(serialized),discard(){visual.anim.dispose();},apply(committedPartner){
      // A peer block is accepted only when it matches this client's own allowlist and numbers; anything else is a bad delivery.
      if(committedPartner?.passive!==undefined&&!G.CoopPassives?.coopPeer(committedPartner.passive,form))throw Error('passive-mismatch');
      if(JSON.stringify(committedPartner)!==serialized||JSON.stringify(COOP_PARTNER_FIELDS.map(k=>player[k]))!==before)throw Error('delivery-changed');
      for(const k of COOP_PARTNER_FIELDS)if(Object.hasOwn(committedPartner.fields,k))player[k]=committedPartner.fields[k];
      player.S=shadow.S;player.statsVer=shadow.statsVer;
      installCoopVisual(player,m,visual);return {ok:true,healed:true};
    }};
  }
  function setCoopPlayer(player,form,{active=true,heal=false,hp=null,maxHp=null}={}) {
    const m=G.PLAYER_MEGAS.find(x=>x.key===form&&x.dex===player?.dex);
    if(!m||!has(m)||player.visualDisposed||player.evolving||player.c8MegaStatsVersion!=='coop-mega/1')return {ok:false,error:'integration-required'};
    const baseMods={...player.mods};delete baseMods.c8Mega;
    const base=G.Stats.total(baseMods),boost=G.Stats.total({...baseMods,c8Mega:true});
    if(Math.abs(boost.dmg-base.dmg*G.MEGA_PLAYER.attack)>1e-9||Math.abs(boost.spd-base.spd*G.MEGA_PLAYER.speed)>1e-9)return {ok:false,error:'integration-required'};
    const raw=player.maxHp-(player._statHp||0)-(player._c8MegaHp||0),nativeMax=raw+Math.round(base.hp+raw*(base.hpPct-1));
    const targetMax=active?nativeMax*G.MEGA_PLAYER.hp:nativeMax;
    if(hp!==null&&(!Number.isFinite(hp)||hp<0||!Number.isFinite(maxHp)||Math.abs(maxHp-targetMax)>1e-6||hp>maxHp))return {ok:false,error:'health-unknown'};
    const visual=coopVisual(player,m,active),before=player.hp;
    if(active)player.mods.c8Mega=true;else delete player.mods.c8Mega;
    player.refreshStats();
    player.hp=heal&&!player.dead?player.maxHp:Math.min(player.maxHp,hp===null?before:hp);
    installCoopVisual(player,m,visual,active);
    return {ok:true,maxHp:player.maxHp};
  }

  return { captureSolo() { return {used,forceRift}; },
    restoreSolo(s) { ({used,forceRift}=s); },  duelCheckpoint(s) { if (s) ({ used } = s); return { used }; },  get soloAt() { return SOLO_PLAYER_AT; }, soloProofView, captureSoloAuthority, restoreSoloAuthority, validateSoloAuthority, retireSoloAuthority, megaStyle, setMegaStyle, reset, isMegaSlot, pick, arm, riftLegend, update, drawables, title, playerChoice, coopPlayerChoice, activatePlayer, coopStats, setCoopPlayer, prepareCoopPlayer, setCoopVisual, visualScale,
           /* Test hook: the next rift legendary uses its Mega or Primal form when it has one. */
           forceNextRift() { forceRift = true; } };
})();
