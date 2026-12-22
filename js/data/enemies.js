/* Wild species are grouped by base-stat-total tiers. A small cast per tier keeps each run varied without preloading hundreds of sheets. Combat stats derive from tier templates and species health/speed. Behaviors include chase, charger, ranged, tank, healer, shielder, summoner, bomber, beamer, zoner, fan, jumper and runner. Telegraphs use systems/hazards.js. Normal bosses are strong non-legendaries; legendary encounters belong to rifts. */
G.Enemies = (() => {
  const TIERS = [
    { from: 0,   bst: [180, 330], hp: 17,  spd: 56, dmg: 6,  xp: 3.5, cast: 7 },
    { from: 70,  bst: [300, 405], hp: 32,  spd: 62, dmg: 8.5, xp: 5,  cast: 7 },
    { from: 160, bst: [385, 465], hp: 52,  spd: 60, dmg: 11, xp: 8,  cast: 7 },
    { from: 260, bst: [445, 515], hp: 88,  spd: 70, dmg: 14, xp: 13, cast: 7 },
    { from: 380, bst: [495, 560], hp: 150, spd: 66, dmg: 22, xp: 24, cast: 7 },
    { from: 500, bst: [530, 620], hp: 250, spd: 72, dmg: 28, xp: 38, cast: 7 }
  ];

  TIERS.forEach((tier,i) => tier.from=G.DIFFICULTY.tierFrom[i]);

  // Boss slots define spawn time, base health and allowed BST range.
  const BOSS_SLOTS = [
    { at: 180, hp: 1400,  dmg: 34, xp: 220,  bst: [490, 545] },
    { at: 360, hp: 3200,  dmg: 42, xp: 420,  bst: [520, 580] },
    { at: 540, hp: 5600,  dmg: 48, xp: 680,  bst: [540, 600] },
    { at: 720, hp: 9000,  dmg: 56, xp: 1000, bst: [580, 700] },
    { at: 900, hp: 16000, dmg: 68, xp: 1800, bst: [600, 700] }
  ];

  // Approximate original base stats by reversing the data-import scaling.
  const baseHp = p => (p.hp - 70) / 0.45;
  const baseSpd = p => (p.spd - 78) / 0.42;

  const H = (d, s) => G.U.hash(d, 7, s);

  // At most this many enemies of each support role may be alive at once; extra spawns become plain chasers.
  const ROLE_CAP = { healer: 3, shielder: 3, summoner: 3 };

  // Fixed roles for selected species.
  const HEAL = new Set([35, 36, 113, 173, 183, 184, 242, 301, 440, 531, 594, 700, 764, 858]);
  const SHIELD = new Set([95, 122, 208, 213, 227, 306, 375, 410, 411, 436, 437, 439, 476, 703]);
  const BOMB = new Set([74, 75, 76, 100, 101, 102, 109, 110, 337, 338, 343, 344]);
  // Summoner mapped to its offspring species.
  const SUMMON = { 15: 13, 18: 16, 24: 23, 28: 27, 31: 29, 34: 32, 42: 41, 51: 50, 53: 52, 57: 56, 59: 58,
                   62: 60, 68: 66, 73: 72, 78: 77, 82: 81, 85: 84, 91: 90, 117: 116, 130: 129, 168: 167, 169: 41,
                   199: 79, 230: 116, 262: 261, 334: 333, 405: 403, 416: 415, 462: 81, 466: 239, 553: 551, 637: 636 };

  function behaviorOf(p) {
    const t = p.types, h = H(p.dex, 11);
    const has = (...xs) => xs.some(x => t.includes(x));
    if (HEAL.has(p.dex)) return 'healer';
    if (SHIELD.has(p.dex)) return 'shielder';
    if (BOMB.has(p.dex)) return 'bomber';
    if (SUMMON[p.dex] && G.SPRITE_META[SUMMON[p.dex]]) return 'summoner';
    // Some Bug species summon more of their own kind from the first tier.
    if (has('bug') && h >= 0.6 && h < 0.78) return 'summoner';
    if (has('electric', 'psychic', 'dragon', 'ice') && h < 0.18) return 'beamer';
    if (has('fire', 'ground', 'poison') && h < 0.18) return 'zoner';
    if (has('water', 'grass', 'bug', 'fairy') && h >= 0.18 && h < 0.32) return 'fan';
    if (has('fighting', 'ground', 'normal', 'rock') && h >= 0.42 && h < 0.56) return 'jumper';
    if (has('psychic', 'electric', 'ghost', 'fairy') && h < 0.4) return 'ranged';
    if (has('fire', 'water', 'poison', 'ice') && h < 0.22) return 'ranged';
    if (has('fighting', 'normal', 'ground', 'rock', 'dragon', 'steel', 'dark') && h < 0.4) return 'charger';
    if (baseHp(p) > 95 && baseSpd(p) < 50) return 'tank';
    return 'chase';
  }

  /* Build a species enemy definition for one tier. */
  function defFor(p, tier, ti) {
    const hpK = G.U.clamp(baseHp(p) / 65, 0.7, 1.6);
    const spdK = G.U.clamp(0.75 + baseSpd(p) / 260, 0.75, 1.3);
    const behavior = behaviorOf(p);
    const d = {
      dex: p.dex, name: p.name, behavior,
      hp: Math.round(tier.hp * hpK * (behavior === 'tank' ? 1.5 : 1)),
      spd: Math.round(tier.spd * spdK * (behavior === 'tank' ? 0.7 : 1)),
      dmg: Math.round(tier.dmg * (behavior === 'tank' ? 1.2 : 1)),
      xp: Math.max(3, Math.round(tier.xp * (behavior === 'tank' ? 1.3 : 1)))
    };
    // Ranged behavior defines shot damage, cooldown and engagement range.
    const CD = { ranged: 2.2 - ti * 0.15, fan: 3.2 - ti * 0.15, beamer: 4.4 - ti * 0.2, zoner: 4.6 - ti * 0.2,
                 healer: 3.5, summoner: 7 };
    if (CD[behavior]) {
      d.shotDmg = Math.round(tier.dmg * (behavior === 'fan' ? 0.7 : 0.8));
      d.shotCd = +CD[behavior].toFixed(2);
      d.range = (behavior === 'beamer' ? 260 : behavior === 'healer' || behavior === 'summoner' ? 230 : 190) + ti * 6;
    }
    if (behavior === 'summoner') d.minion = SUMMON[p.dex];
    if (behavior === 'fan') d.fanN = ti < 2 ? 3 : 5;             // Widen the projectile fan in later tiers.
    if (behavior === 'zoner') d.zones = ti < 2 ? 1 : ti < 4 ? 2 : 3;   // Increase the number of marked zones in later tiers.
    if (behavior === 'bomber') { d.spd = Math.round(d.spd * 1.25); d.hp = Math.round(d.hp * 0.8); }
    return d;
  }

  /* Candidates in this tier, excluding legendary and mythical rarity. */
  function candidates(tier) {
    return G.DEX.filter(p => p.rarity < 5 && p.bst >= tier.bst[0] && p.bst <= tier.bst[1] && G.SPRITE_META[p.dex]);
  }

  // Run cast.

  const PLAIN = ['chase', 'charger', 'ranged', 'tank'];
  const SUPPORT = ['healer', 'shielder', 'summoner'];

  /* Every cast includes a support role when available. From tier two onward it also includes a telegraphed attacker. The first tier introduces fewer special behaviors. */
  function castFor(tier) {
    const all = candidates(tier);
    const kind = p => behaviorOf(p);
    // Choose a support role uniformly, then choose the species.
    const kinds = SUPPORT.filter(k => all.some(p => kind(p) === k));
    const sk = kinds.length ? kinds[Math.floor(Math.random() * kinds.length)] : null;
    const pick = sk ? G.U.pickN(all.filter(p => kind(p) === sk), 1) : [];
    if (tier.from > 0) pick.push(...G.U.pickN(all.filter(p => !PLAIN.includes(kind(p)) && !SUPPORT.includes(kind(p))), 1));
    if (tier.from === 0) return pick.concat(G.U.pickN(all.filter(p => !pick.includes(p) && PLAIN.includes(kind(p))), tier.cast - pick.length));
    return pick.concat(G.U.pickN(all.filter(p => !pick.includes(p)), tier.cast - pick.length));
  }

  let cast = null;      // [{ from, list: [def] }]
  let bosses = null;    // Boss definitions.
  const REGION_GEN = {kanto:1,johto:2,hoenn:3,sinnoh:4,unova:5,kalos:6,alola:7,galar:8,paldea:9};
  let runGen = null;

  // Keep the small preload cast and its original support/plain/special counts.
  // Guarantee representation; the 70/30 weight is applied per appearance later.
  function regionalCast(picked, all, keepRoles = false) {
    if(!runGen||picked.length<2)return picked;
    const role=p=>SUPPORT.includes(behaviorOf(p))?'support':PLAIN.includes(behaviorOf(p))?'plain':'special';
    for(const own of [true,false]){
      const belongs=p=>(p.gen===runGen)===own;
      if(picked.some(belongs))continue;
      const options=all.filter(p=>belongs(p)&&!picked.includes(p));
      for(let i=picked.length-1;i>=0;i--){
        const allowed=options.filter(p=>!keepRoles||role(p)===role(picked[i]));
        if(allowed.length){picked[i]=G.U.pick(allowed);break;}
      }
    }
    return picked;
  }

  function pickRegional(list) {
    if(!list.length)return null;
    if(!runGen)return G.U.pick(list);
    const own=list.filter(d=>G.DEX_BY[d.dex].gen===runGen),other=list.filter(d=>G.DEX_BY[d.dex].gen!==runGen);
    if(!own.length||!other.length)return G.U.pick(own.length?own:other);
    return G.U.pick(Math.random()<G.REGIONS.ownGenerationChance?own:other);
  }

  /* Roll a new run's cast. */
  function rollRun(regionId = null) {
    runGen = REGION_GEN[regionId] || null;
    cast = TIERS.map((tier, ti) => ({
      from: tier.from,
      list: castFor(tier).map(p => defFor(p, tier, ti))
    }));
    const used = new Set();
    bosses = BOSS_SLOTS.map(slot => {
      const ok = p => !p.leg && G.SPRITE_META[p.dex] && !used.has(p.dex);
      let pool = G.DEX.filter(p => ok(p) && p.bst >= slot.bst[0] && p.bst <= slot.bst[1]);
      if (!pool.length) pool = G.DEX.filter(p => ok(p) && p.bst >= 580);
      const p = G.U.pick(pool);
      used.add(p.dex);
      return {
        at: slot.at, dex: p.dex, name: p.name,
        // Existing boss tuning uses healthx1.35 and damagex1.2.
        hp: Math.round(slot.hp * 1.35), spd: Math.round(G.U.clamp(40 + baseSpd(p) * 0.5, 40, 100)),
        dmg: Math.round(slot.dmg * 1.2), xp: slot.xp,
        behavior: behaviorOf(p) === 'ranged' ? 'ranged' : (baseSpd(p) > 90 ? 'charger' : 'chase'),
        shotDmg: Math.round(slot.dmg * 0.55), shotCd: 1.1, range: 260
      };
    });
    // Boss selection consumes exactly the legacy RNG sequence before regional additions.
    if(runGen)cast=cast.map((tr,ti)=>({from:tr.from,list:regionalCast(tr.list.map(d=>G.DEX_BY[d.dex]),candidates(TIERS[ti]),true).map(p=>defFor(p,TIERS[ti],ti))}));
    for (const tier of cast) {
      const plain = tier.list.filter(d => d.behavior === 'chase' || d.behavior === 'charger' || d.behavior === 'tank');
      const r = plain.sort((a, b) => b.spd - a.spd)[0];
      if (r) { r.behavior = 'runner'; r.spd = Math.round(r.spd * 1.6); r.hp = Math.round(r.hp * 0.7); }
    }
    return { cast, bosses };
  }

  // There is no extra-time mode after minute60:
  // Judgment ends runs at minute30; see systems/judgment.js.
  /* Early ease: health and damage multiplier, k until G.EARLY_EASE.until, rising linearly to 1 at .full. Speed is not eased. */
  function earlyK(t) {
    const E = G.EARLY_EASE;
    return t <= E.until ? E.k : t >= E.full ? 1 : E.k + (1 - E.k) * (t - E.until) / (E.full - E.until);
  }

  function scale(t) {
    const k = earlyK(t);
    return { hp: (1 + t / 95) * k, dmg: (1 + t / 420) * k, spd: 1 + Math.min(0.35, t / 1400) };
  }

  /* G.EARLY_HP: health of an ordinary enemy appearing at run second t, against full strength (no G.EARLY_EASE): k until
     G.EARLY_EASE.until, falling linearly to 1 by .full, so new enemies never step down at 5:00. It is applied once when the
     enemy appears, so an enemy on screen never changes its health. The event mode (Ghost Night) keeps production health. */
  function earlyHp(t) {
    if (G.EventMode && G.EventMode.active) return 1;
    const E = G.EARLY_EASE, k = G.EARLY_HP.k;
    return t <= E.until ? k : t >= E.full ? 1 : k + (1 - k) * (t - E.until) / (E.full - E.until);
  }
  /* The same factor for an enemy whose health already carries scale(t): the health part of G.EARLY_EASE is taken back out. */
  function earlyHpScaled(t) { return G.EventMode && G.EventMode.active ? 1 : earlyHp(t) / earlyK(t); }

  /* Boss templates already scale base health across slots, so their time scaling is gentler than ordinary enemies; the normal curve previously produced excessive late-boss health. */
  function bossScale(t) { const k = earlyK(t); return { hp: (1 + t / 600) * k, dmg: (1 + t / 600) * k, spd: 1 }; }

  /* Tier active at simulation second t. */
  function tierAt(t) { let ti = 0; TIERS.forEach((tr, i) => { if (t >= tr.from) ti = i; }); return ti; }

  const NO_HORDE = new Set(['bomber', 'healer', 'shielder', 'summoner']);
  /* Types with enough eligible current-tier species for a typed horde. */
  function hordeTypes(t) {
    const all = candidates(TIERS[tierAt(t)]).filter(p => !NO_HORDE.has(behaviorOf(p)));
    return Object.keys(G.U.TYPE_COLOR).filter(ty => all.filter(p => p.types.includes(ty)).length >= 3);
  }
  /* Up to four species of one type using current-tier stats. */
  function hordeDefs(type, t) {
    const ti = tierAt(t);
    const pool = candidates(TIERS[ti]).filter(p => p.types.includes(type) && !NO_HORDE.has(behaviorOf(p)));
    return regionalCast(G.U.pickN(pool, 4),pool).map(p => defFor(p, TIERS[ti], ti));
  }

  /* Enemy pool available at simulation time t. */
  function bagAt(t) {
    // A typed horde temporarily replaces ordinary appearances with its own type pool.
    const horde = G.Events && G.Events.bag();
    if (horde) return horde;
    if (!cast) rollRun();
    const bag = [];
    for (const tier of cast) {
      if (t < tier.from) continue;
      const w = t - tier.from > 260 ? 3 : 10;       // Reduce the contribution of older tiers.
      for (const e of tier.list) for (let i = 0; i < w; i++) bag.push(e);
    }
    return bag.length ? bag : cast[0].list;
  }

  function pickAt(t) {
    if(!runGen)return G.U.pick(bagAt(t));
    if(!cast)rollRun();
    const horde=G.Events&&G.Events.bag();
    if(horde)return pickRegional(horde);
    const active=cast.filter(tr=>t>=tr.from);
    if(!active.length)return pickRegional(cast[0].list);
    const weight=tr=>tr.list.length*(t-tr.from>260?3:10);
    let r=Math.random()*active.reduce((n,tr)=>n+weight(tr),0);
    for(const tr of active){r-=weight(tr);if(r<0)return pickRegional(tr.list);}
    return pickRegional(active[active.length-1].list);
  }

  /* Cast dex IDs appearing soon, used for sprite preloading. */
  function upcomingDex(t, ahead = 60) {
    if (!cast) rollRun();
    const out = [];
    for (const tier of cast) if (tier.from <= t + ahead) for (const e of tier.list) out.push(e.dex);
    for (const b of bosses) if (b.at <= t + ahead) out.push(b.dex);
    return out;
  }

  /* 1.42f: the host's own definition of a species at run time t (host-resume validation); null for a species the host cannot spawn. */
  function resumeDef(dex, t) { const p = G.DEX_BY[dex]; if (!p || !G.SPRITE_META[dex]) return null; const ti = tierAt(t); return defFor(p, TIERS[ti], ti); }

  return { captureSolo() { return {cast,bosses,runGen}; },
    restoreSolo(s) { ({cast,bosses,runGen}=s); },  resumeDef, duelCheckpoint(s) { if (s) ({ cast, bosses, runGen } = s); return { cast, bosses, runGen }; },
    ROLE_CAP, TIERS, BOSS_SLOTS, rollRun, earlyK, earlyHp, earlyHpScaled, scale, bossScale, bagAt, pickAt, pickCrowd:()=>{if(!cast)rollRun();return pickRegional(cast[0].list);}, upcomingDex, candidates, hordeTypes, hordeDefs,
    get BOSSES() { if (!bosses) rollRun(); return bosses; },
    get cast() { if (!cast) rollRun(); return cast; }
  };
})();
