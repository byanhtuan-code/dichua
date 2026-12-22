/* Controlled partner entity with foot-based coordinates. Prototype move slots attack automatically; each cast plays the corresponding Attack, Shoot or Charge sprite animation. */
G.Player = class Player {
  /* @param mon Entry in G.DEX. @param perks Resolved permanent upgrades; see data/upgrades.js. */
  constructor(mon, perks = {}, shiny = false, visualOptions = {}) {
    this.visualCritical = !!visualOptions.critical;
    this.visualDisposed = false;
    this.mon = mon;
    this.dex = mon.dex;
    this.starterDex = mon.dex; this.evolutionStage = 0;
    this.evolutionQueue = [];
    this.newSeen = new Set();
    this.shiny = shiny && G.Sprites.hasShiny(mon.dex);
    this.anim = this.makeVisualAnimator(mon.dex, 1, this.shiny);
    this.x = 0; this.y = 0;
    this.r = G.Sprites.bodyRadius(mon.dex);     // Sprite-sized: shadow, rings, walls and visuals.
    this.hitR = G.PLAYER_HIT_R;                 // Same for every partner: damage taken.
    this.bodyH = G.Sprites.bodyHeight(mon.dex);

    // Characteristics: lab, items, cards and buffs groups resolved by systems/stats.js.
    // The legacy multipliers below hold only sources outside the groups (evolution, altar powers).
    this.mods = { lab: Object.assign({}, perks.lab || {}), items: {}, cards: {}, buffs: {} };
    this.buffSrc = {};         // Named temporary buffs summed into the buffs group.
    this.statsVer = 0;
    this.S = G.Stats.total(this.mods);
    this.armorK = 1;           // Eviolite armor multiplier.
    this._atkMul = 1; this._spdMul = 1; this._cdMul = 1; this._xpMul = 1; this._coinMul = 1;
    this._magnet = 78;
    this.dmgReduce = 0;
    this.regenFlat = 0;

    this.maxHp = mon.hp;
    this._statHp = 0;
    this.hp = this.maxHp;
    this.refreshStats();
    this.hp = this.maxHp;
    this.baseSpd = mon.spd;
    this.baseAtk = mon.atk;

    this.moves = [];           // All learned moves.
    this.slots = [];           // Slots contain groups of moves that fire together.
    this.active = 0;           // Selected slot used by compatibility logic.
    this.maxMoves = 4;         // Move slots.
    this.bonds = 0;            // Unspent bonds awarded by legendary victories.

    this.buffs = {
      atk: { n: 0, t: 0, amount: 0 },
      spd: { n: 0, t: 0, amount: 0 },
      def: { n: 0, t: 0, amount: 0 },
      regen: { n: 0, t: 0, amount: 0 }
    };

    this.level = 1;
    this.xp = 0;
    this.xpNext = Player.xpFor(1);
    this.kills = 0;
    this.bosses = 0;
    this.rerolls = 0;          // Level-up rerolls used in this run.
    this.rerollBonus = perks.rerolls || 0;   // Purchased rerolls in addition to the free allowance.
    this.skips = perks.skips || 0;           // Level-up card skips (Lab), each pays gold.
    this.cardBansMax = perks.bans || 0;       // Level-up card bans per run (Lab "ban" level).
    this.choices = 3 + (perks.choices || 0); // Cards offered per level-up.
    this.labRevive = perks.revive || 0;      // Lab revive at 50% HP, once per run.
    this.items = {};                         // Run items: id -> stacks.
    this.minis = 0;                          // Mini-bosses defeated in this run.
    this.ko = {};                            // Knockouts by species in this run.
    this.bossKills = []; this.legendWins = []; this.megaKills = []; this.megaForms = [];   // Research and Mega records.
    this.banned = new Set();                 // Vetoed moves excluded from level-up offers.
    this.bind = {};                          // Move ID mapped to a preferred slot0–3.
    this.coins = 0;            // Gold collected during this run.
    this.hypnoUses = 0;        // Confirmed move-forgetting purchases in this run.
    this.t1 = 0; this.t10 = 0; // Gacha tickets collected during this run.
    this.dmgDealt = 0;

    this.dashCd = 0; this.dashLeft = 0; this.dashGrace = 0; this.dashHits = new Set();
    this.invuln = 0;
    this.flash = 0;
    this.aim = Math.PI / 2;
    this.moveAngle = Math.PI / 2;
    this.walking = false;
    this.inLiquid = false;
    this.lavaTick = 0;
    this.attackFace = 0;       // Time to retain aim after an attack.
    this.dead = false;
    this.power = null;         // Active altar power: { def, t, dur }.
    this.slowT = 0;            // Sticky trap state.
    this.item = null;          // Unused since 1.1 (run items live in this.items).
    this.bellHeal = 0;         // Pending lifesteal healing.
    this.statsTaken = {};      // Acquired stat upgrades used as evolution conditions.
  }

  /* Seconds spent beside a fallen teammate to revive them. */
  static get REVIVE_TIME() { return 3; }

  // Existing XP progression was increased to slow excessively fast leveling.
  static xpFor(level) {
    const C = G.XP_CURVE || { from: Infinity, k: 0, pow: 1 };
    const k = 1 + C.k * Math.pow(Math.max(0, level - C.from), C.pow);   // rc-1.1b: steeper after level 20.
    return Math.floor((8 + level * 6 + Math.pow(level, 1.75) * 1.6) * 4 * k);
  }

  cy() { return this.y; }

  /* Recompute totals after any group changed. Stat HP (flat and percent) follows the base max HP. */
  refreshStats() {
    const S = this.S = G.Stats.total(this.mods);
    S.armor *= this.armorK || 1;
    this.statsVer++;
    const base = this.maxHp - (this._statHp || 0) - (this._c8MegaHp || 0);
    const bonus = Math.round(S.hp + base * (S.hpPct - 1));
    const megaHp = this.mods.c8Mega ? (base + bonus) * (G.MEGA_PLAYER.hp - 1) : 0;
    const delta = bonus - (this._statHp || 0) + megaHp - (this._c8MegaHp || 0);
    this._statHp = bonus;
    this._c8MegaHp = megaHp;
    this.maxHp = base + bonus + megaHp;
    if (delta > 0) this.hp += delta;
    // A rebuild inside hurt() (Metronome reset) must not lift a lethal hit back to 1 HP.
    this.hp = this.dead || this.hp <= 0 ? Math.min(this.maxHp, this.hp) : Math.max(1, Math.min(this.maxHp, this.hp));
  }

  /* Add values to the level-up cards group. */
  addCard(stats) { G.Stats.add(this.mods.cards, stats); this.refreshStats(); }
  /* Set or clear a named temporary buff (buffs group). */
  setBuff(name, stats) {
    if (stats) this.buffSrc[name] = stats; else delete this.buffSrc[name];
    const g = {};
    for (const k in this.buffSrc) G.Stats.add(g, this.buffSrc[k]);
    this.mods.buffs = g;
    this.refreshStats();
  }

  // Grouped multipliers on top of the legacy sources; assignments keep the groups out of the legacy part.
  get atkMul() { return this._atkMul * this.S.dmg; }
  set atkMul(v) { this._atkMul = v / this.S.dmg; }
  get spdMul() { return this._spdMul * this.S.spd; }
  set spdMul(v) { this._spdMul = v / this.S.spd; }
  get cdMul() {
    const swift = G.MegaPassives?.FLAG === true ? G.CoopPassives?.stat(this, 'swift', 0) || 0 : 0;
    return this._cdMul * this.S.cdr / this.S.atkSpd * (1 - swift);
  }
  set cdMul(v) {
    const swift = G.MegaPassives?.FLAG === true ? G.CoopPassives?.stat(this, 'swift', 0) || 0 : 0;
    this._cdMul = v * this.S.atkSpd / this.S.cdr / (1 - swift);
  }
  get xpMul() { return this._xpMul * this.S.xp; }
  set xpMul(v) { this._xpMul = v / this.S.xp; }
  get coinMul() { return this._coinMul * this.S.gold; }
  set coinMul(v) { this._coinMul = v / this.S.gold; }
  get magnet() { return this._magnet * this.S.pickup; }
  set magnet(v) { this._magnet = v / this.S.pickup; }
  get critChance() { return this.S.crit; }
  get critMul() { return 1.75 * this.S.critDmg; }
  get luck() { return this.S.luck; }

  // Effective stats.
  get atk() {
    const bonus = G.MegaPassives?.FLAG === true ? G.CoopPassives?.stat(this, 'flat-damage', 0) || 0 : 0;
    return this.baseAtk * this.atkMul * (1 + bonus) * (1 + this.buffs.atk.n * this.buffs.atk.amount);
  }
  get spd() {
    const s = this.baseSpd * this.spdMul * (1 + this.buffs.spd.n * this.buffs.spd.amount) * (this.slowT > 0 ? 0.5 : 1);
    const w = G.Weather.speedFor(this.mon.types);
    const slow = this.inLiquid ? G.World.liquidEffect(this.mon.types).slow || 1 : 1;
    const solo = G.MegaPassives?.FLAG === true ? G.MegaPassives.modifiers?.(this)?.speedMul ?? 1 : 1;
    return s * slow * w * (G.Moves12Combat?.playerModifiers(this).speed || 1) * solo;
  }
  get reduction() {
    const armor=G.Moves12Combat?.playerModifiers(this).armor||0;
    const resist = G.MegaPassives?.FLAG === true ? G.CoopPassives?.stat(this, 'flat-resist', 0) || 0 : 0;
    return 1-G.Stats.taken(armor?{...this.S,armor:this.S.armor+armor}:this.S,Math.min(0.8,this.dmgReduce+resist+this.buffs.def.n*this.buffs.def.amount));
  }
  get regen() { return this.regenFlat + this.S.regen + this.buffs.regen.n * this.buffs.regen.amount; }

  // Moves.
  addMove(id) {
    if ((!this.hypnoVacancy && this.slots.length >= this.maxMoves) || this.hasMove(id)) return false;
    const m = G.Moves.instance(id, 1);
    this.moves.push(m);
    const group = this.hypnoVacancy;
    if (group) {
      if (!this.slots.includes(group)) this.slots.push(group);
      group.push(m);
    }
    else this.slots.push([m]);
    this.hypnoVacancies?.shift();
    this.arrange();
    // Learning a move never deactivates another move.
    return true;
  }

  /* Preferred move bindings preserve muscle memory. Place each bound move in its requested slot, or the closest available slot until enough moves exist; unbound moves fill remaining slots in learning order. */
  arrange() {
    const n = this.slots.length;
    if (n < 2 || !this.bind) return;
    const want = g => { let k = Infinity; for (const m of g) if (this.bind[m.id] != null) k = Math.min(k, this.bind[m.id]); return k; };
    const cur = this.slots[this.active];
    const out = new Array(n).fill(null);
    const bound = this.slots.filter(g => want(g) < Infinity).sort((a, b) => want(a) - want(b));
    for (const g of bound) {
      let p = Math.min(want(g), n - 1);
      while (p >= 0 && out[p]) p--;                          // Keep the previous occupied slot.
      if (p < 0) { p = 0; while (out[p]) p++; }              // Otherwise use the first empty slot.
      out[p] = g;
    }
    for (const g of this.slots) if (!out.includes(g)) out[out.indexOf(null)] = g;
    this.slots = out;
    if (cur) this.active = out.indexOf(cur);
  }

  get hypnoVacancy() { return this.hypnoVacancies?.[0] || null; }
  hypnoReserved(group) { return this.hypnoVacancies?.filter(slot => slot === group).length || 0; }

  /* Preserve a fused group's replacement place without changing its other moves. */
  forgetMove(id) {
    if (this.moves.length <= 1) return false;
    const m = this.moves.find(move => move.id === id);
    if (!m) return false;
    const group = this.slots.find(slot => slot.includes(m));
    if (!group) return false;
    const activeGroup = this.slots[this.active];
    this.moves.splice(this.moves.indexOf(m), 1);
    group.splice(group.indexOf(m), 1);
    this.slots = this.slots.filter(slot => slot.length);
    (this.hypnoVacancies ||= []).push(group);
    this.active = this.slots.includes(activeGroup) ? this.slots.indexOf(activeGroup) : Math.max(0, Math.min(this.active, this.slots.length - 1));
    this.arrange();
    G.Projectiles.clearOrbs(this);
    return true;
  }

  hasMove(id) { return this.moves.some(m => m.id === id); }

  setActive(i) {
    if (G.PROTO) return;
    if (i < 0 || i >= this.slots.length || i === this.active) return;
    this.active = i;
    G.Projectiles.clearOrbs(this);
    G.Audio.sfx('select');
    for (const m of this.slots[i]) m.t = Math.min(m.t, m.cd * 0.35);
    const m = this.slots[i][0];
    G.FX.ring(this.x, this.y - G.LIFT * 0.5, 6, this.r * 3.4, G.U.TYPE_COLOR[m.type], 0.3, 3);
  }

  cycle(dir) {
    if (!this.slots.length) return;
    this.setActive((this.active + dir + this.slots.length) % this.slots.length);
  }

  // Bonds and move fusion.
  // Each defeated legendary awards a bond that groups moves
  // into one slot for simultaneous casting. Extend an unfinished group
  // up to BOND_MAX, otherwise join two unlinked moves.
  static get BOND_MAX() { return 4; }

  /* Available bond actions: extend a group or join two unlinked moves. */
  bondOptions() {
    const loose = this.slots.filter(s => s.length === 1).map(s => s[0]);
    const grow = this.slots.find(s => s.length > 1 && s.length < Player.BOND_MAX - this.hypnoReserved(s));
    if (grow) return loose.length ? { mode: 'add', group: grow, loose } : null;
    return loose.length >= 2 ? { mode: 'pair', group: null, loose } : null;
  }

  /* Fuse unlinked moves into an existing or new group and spend one bond. */
  fuse(moves, group = null) {
    const target = group || this.slots.find(s => s[0] === moves[0]);
    for (const m of moves) {
      if (target.includes(m) || (this.hypnoReserved(target) && target.length >= Player.BOND_MAX - this.hypnoReserved(target))) continue;
      const i = this.slots.findIndex(s => s.length === 1 && s[0] === m);
      if (i < 0) continue;
      const source = this.slots[i];
      const reserved = this.hypnoReserved(target) + this.hypnoReserved(source);
      if (reserved && target.length + 1 + reserved > Player.BOND_MAX) continue;
      if (this.hypnoVacancies) this.hypnoVacancies = this.hypnoVacancies.map(slot => slot === source ? target : slot);
      this.slots.splice(i, 1);
      target.push(m);
    }
    this.arrange();
    this.active = this.slots.indexOf(target);
    this.bonds = Math.max(0, this.bonds - 1);
    G.Projectiles.clearOrbs(this);
    return target;
  }

  /* Moves currently available for automatic casting. */
  activeGroup() { return this.slots.flat(); }

  activeMove() { return this.activeGroup()[0]; }

  /* Called by combat.js on cast. Select the corresponding sprite animation and speed it up when cooldown is shorter, allowing attacks to chain cleanly. */
  cast(m) {
    // Pose: ranged families shoot, lingering or delayed ones charge, the trail walks; every other family attacks.
    const has = list => list.includes(m.kind);
    const anim = has(['beam', 'projectile', 'boomerang', 'chain', 'cone', 'homing', 'bounce']) ? 'Shoot'
      : has(['aura', 'buff', 'orbit', 'mine', 'meteor', 'turret', 'charge', 'vortex', 'stun']) ? 'Charge'
      : m.kind === 'trail' ? 'Walk' : 'Attack';
    // Families without a cast sound of their own borrow the sound of the family named first.
    const SOUND_LIKE = [['projectile', ['boomerang', 'cone', 'homing', 'bounce']], ['beam', ['chain', 'charge']],
      ['nova', ['mine', 'meteor', 'quake', 'shove', 'stun']], ['melee', ['dash', 'spin']], ['aura', ['trail', 'vortex']],
      ['buff', ['turret']]];
    const soundKind = (SOUND_LIKE.find(([, kinds]) => has(kinds)) || [m.kind])[0];
    // Do not play a trail sound for every puddle, avoiding a constant buzz.
    if (m.kind !== 'trail') G.Audio.sfx('shot', { kind: soundKind, type: m.type });
    if (m.kind === 'trail') return;
    // Do not restart an unfinished animation, which would visibly stutter.
    if (this.anim.busy() && this.anim.progress() < 0.65) return;
    const meta = G.Sprites.animMeta(this.dex, anim);
    const len = meta ? meta.d.reduce((a, b) => a + b, 0) / 60 : 0.4;
    const cd = Math.max(0.12, m.cd * this.cdMul);
    this.anim.play(anim, { speed: Math.max(1, len / (cd * 0.9)) });
    this.attackFace = 0.35;
  }

  // Swept movement in short collision-resolved steps: walls cannot be skipped.
  dash() {
    if (this.dead || this.frozen || this.evolving || this.dashCd > 0 || G.Game.state !== 'playing') return false;
    const [x,y] = G.Input.axis();
    const angle = x || y ? Math.atan2(y,x) : this.moveAngle;
    this.dashX = Math.cos(angle); this.dashY = Math.sin(angle);
    this.dashLeft = G.DASH.time; this.dashCd = G.DASH.cd;
    this.dashGrace = Math.max(G.DASH.iframes, G.DASH.time);
    this.invuln = Math.max(this.invuln, this.dashGrace);
    this.dashHits.clear();
    // 1.3.1 Dash in place: the same sweep (walls, hits, damage, protection) runs on a stand-in; the partner stays put.
    this.dashGhost = G.Settings.get('dashInPlace') ? { x: this.x, y: this.y, r: this.r } : null;
    if (G.MegaPassives?.FLAG === true) G.MegaPassives.recordDash?.(this);
    return true;
  }

  dashStep(dt) {
    let traveled = 0;
    const duration = Math.min(dt, this.dashLeft);
    const distance = G.DASH.dist * duration / G.DASH.time;
    const steps = Math.max(1, Math.ceil(distance / Math.max(1,this.r/2)));
    const m = this.dashGhost || this;
    for (let i=0;i<steps;i++) {
      const x=m.x,y=m.y;
      m.x += this.dashX*distance/steps; m.y += this.dashY*distance/steps;
      G.World.collide(m);
      const dx=m.x-x,dy=m.y-y,len=dx*dx+dy*dy;
      traveled += Math.sqrt(len);
      for (const e of G.EnemyMgr.all()) {
        if (e.dead || this.dashHits.has(e)) continue;
        const t=len ? G.U.clamp(((e.x-x)*dx+(e.y-y)*dy)/len,0,1) : 0;
        if (Math.hypot(e.x-x-t*dx,e.y-y-t*dy) > this.r+e.r) continue;
        this.dashHits.add(e);
        e.hurt(G.DASH.dmg*(1+G.DASH.dmgPerLvl*this.level),'#ffcb3d',this.dashX,this.dashY,G.DASH.knock);
        if(this===G.Game.player)G.RunStats?.damage('dash',G.DASH.dmg*(1+G.DASH.dmgPerLvl*this.level));
      }
    }
    this.dashLeft = Math.max(0,this.dashLeft-duration);
    if (this.dashGhost) { if (!this.dashLeft) this.dashGhost = null; return 0; }
    return traveled;
  }

  // Damage and healing.
  /* @param type Attack type for effectiveness and weather, or absent for untyped damage. pure bypasses defensive and melee mitigation for Judgment. */
  hurt(amount, type = null, pure = false) {
    if (!pure && this === G.Game?.player) amount *= G.MegaMode?.damageFactor(this, G.Game.st.time) ?? 1;
    if (this === G.Game?.player && G.Game.megaEvolutionPaused) return;
    if (G.Moves12Combat?.playerModifiers(this).invulnerable) return;
    if (this.invuln > 0 || this.dashGrace > 0 || this.dead || this.evolving) return;
    // Dodge (items, at most 60%).
    if (!pure && this.S.dodge > 0 && Math.random() < this.S.dodge) {
      this.invuln = 0.2;
      G.FX.dmgText(this.x, this.y - this.bodyH - 4, G.L('eco.dodge'), '#9ae6ff');
      return;
    }
    let eff = null;
    if (type) {
      const k = G.Types.mult(type, this.mon.types);
      eff = G.Types.label(k);
      amount *= k * G.Weather.mult(type);
    }
    // Existing melee mitigation reduces incoming damage by25%
    // to compensate for fighting at contact range.
    const close = this.activeGroup().some(m => m.kind === 'melee') ? 0.75 : 1;
    const nativeDamage = pure ? Math.max(1, amount) : Math.max(1, amount * (1 - this.reduction) * close);
    const passive = !pure && G.MegaPassives?.FLAG === true ? G.MegaPassives.takeDamage?.(this, nativeDamage) : null;
    const d = passive?.amount ?? nativeDamage;
    if (passive && d === 0 && passive.survivorHp == null) return;
    const beforeHp=Math.max(0,this.hp);this.hp -= d;
    if (passive?.survivorHp != null) this.hp = Math.max(this.hp, passive.survivorHp);
    G.Moves12Combat?.onIncomingDamage(this,Math.min(beforeHp,d));
    if (this === G.Game?.player) { G.RunStats?.hurt(); G.TG?.haptic('hit'); }
    this.invuln = 0.45;
    this.flash = 0.14;
    G.Audio.sfx('hurt');
    G.Camera.kick(0.28);
    G.FX.dmgText(this.x, this.y - this.bodyH - 4, '-' + Math.round(d), eff === 'super' ? '#ff3048' : eff === 'weak' ? '#c9a0a8' : '#ff6b7a', eff === 'super');
    G.FX.burst(this.x, this.y - this.bodyH * 0.5, '#ff5f6d', 6, 90);
    G.RunItems.onHurt(this, d);
    if (passive) G.MegaPassives.finishDamage(passive);
    if (this.hp <= 0 && G.RunItems.onLethal(this)) return;
    if (this.hp <= 0) {
      this.hp = 0; this.dead = true;
      if (G.MegaPassives?.FLAG === true) G.MegaPassives.stop?.(this);
      G.DuelNet?.playerFainted?.(this);
      G.Moves12Bridge?.clear(this);
      this.anim.play('Faint', { hold: true });
      G.FXStage3?.faint(this);   // VFX stage 3: the iris closes on the local player (visual only)
      G.Projectiles.clearOrbs(this);
      this.reviveT = 0;
    }
  }

  applySlow(duration) {
    const solo = G.MegaPassives?.FLAG === true ? G.MegaPassives.modifiers?.(this)?.slowDurationMul ?? 1 : 1;
    this.slowT = duration * solo;
  }

  heal(amount, source) {
    amount *= this.S ? this.S.heal : 1;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    if (this === G.Game?.player) G.RunStats?.heal(source, this.hp - before);
    const got = Math.round(this.hp - before);
    if (got >= 1) G.FX.dmgText(this.x, this.y - this.bodyH - 6, '+' + got, '#5fe08a');
  }

  addMaxHp(amount) { this.maxHp += amount; this.hp += amount; }

  /* Return how many levels were gained, including multiple levels at once. */
  gainXp(amount) {
    this.xp += amount * this.xpMul;
    let leveled = 0;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.evolveStarter();
      this.xpNext = Player.xpFor(this.level);
      leveled++;
    }
    return leveled;
  }

  // Each Animator owns one dedicated scope; callers own the Player's lifetime.
  // A pinned fusion skin (js/systems/sc-look.js) only swaps the sheet of a numeric species; without one this is unchanged.
  makeVisualAnimator(dex, scale, shiny) {
    const sheet = this.scLooks && G.SCLook ? G.SCLook.sheetFor(this, dex, shiny) : { key: dex, shiny };
    return new G.Sprites.Animator(sheet.key, scale, sheet.shiny, G.Sprites.createScope({ critical: this.visualCritical }));
  }

  visualAnimators() {
    const animators = new Set([this.anim]);
    for (const scene of this.evolutionQueue) { animators.add(scene.from); animators.add(scene.to); }
    return animators;
  }

  disposeVisuals() {
    if (G.MegaPassives?.FLAG === true) G.MegaPassives.stop?.(this);
    if (this.visualDisposed) return;
    G.MegaSequence?.cancel(this, 'player-disposed');
    this.visualDisposed = true;
    for (const anim of this.visualAnimators()) if (anim) anim.dispose();
    this.evolutionQueue.length = 0;
  }

  /* Co-op replica: show the species and shiny state a teammate reports (in-run evolution, Mega, a partner changed after the lobby list was sent). Visual only. */
  setLook(mon, shiny) {
    if (this.visualDisposed) return;
    // An authoritative look invalidates obsolete visual transitions, not progression.
    for (const anim of this.visualAnimators()) if (anim) anim.dispose();
    this.evolutionQueue.length = 0;
    this.mon = mon; this.dex = mon.dex;
    this.shiny = !!shiny && G.Sprites.hasShiny(mon.dex);
    this.anim = this.makeVisualAnimator(mon.dex, 1, this.shiny);
    this.r = G.Sprites.bodyRadius(mon.dex); this.bodyH = G.Sprites.bodyHeight(mon.dex);
    G.Sprites.preload([mon.dex], 8000, this.shiny);
  }

  evolveStarter() {
    if (G.MegaMode?.isPlayer(this)) return;
    if (this.visualDisposed) return;
    // T037 (flag G.PROTO.evolutionBranch, OFF): an approved branching family waits for the player's choice instead.
    if (G.EvoBranch?.handles(this)) return;
    const line = G.EVOLUTIONS[this.starterDex];
    if (!line) return;
    while (this.evolutionStage < 2 && this.level >= G.EVOLUTION.levels[this.evolutionStage]) {
      const dex = line[++this.evolutionStage];
      if (!G.SPRITE_META[dex] || !G.DEX_BY[dex]) continue;
      this.evolveTo(dex, this.evolutionStage, true);
    }
  }

  /* One evolution step into dex: form, size for the given stage, the existing HP and damage bonus, animation.
     seen=false records no newly seen species (T037 branch choice adds no discovery credit). */
  evolveTo(dex, stage, seen) {
      const from=this.anim,fromDex=this.dex;
      this.dex=dex; this.mon=G.DEX_BY[dex];
      if (seen && this === G.Game?.player && !G.DB.save?.owned?.[dex] && !G.DB.save?.seen?.[dex]) this.newSeen.add(dex);
      this.shiny=this.shiny && G.Sprites.hasShiny(dex);
      // rc-1.1b: each evolution stage draws the hero 8% larger (Charizard > Charmeleon > Charmander).
      // Nearest-neighbour scaling of the art (image smoothing stays off); the damage hit radius does not change.
      const k=1+(G.EVOLUTION.grow??0.08)*stage;
      this.anim=this.makeVisualAnimator(dex,k,this.shiny);
      this.r=G.Sprites.bodyRadius(dex,k);this.bodyH=G.Sprites.bodyHeight(dex,k);
      this.hp*=G.EVOLUTION.hp;this.maxHp*=G.EVOLUTION.hp;this._statHp*=G.EVOLUTION.hp;this.atkMul*=G.EVOLUTION.damage;this.flash=0.6;
      G.RunItems.rebuild(this);
      G.Sprites.preload([dex],8000,this.shiny);
      this.evolutionQueue.push({from,to:this.anim,fromDex,toDex:dex,t:0});
      if (this === G.Game?.player) G.TG?.haptic('evolve');
      G.FX.ring(this.x,this.y,8,100,'#fff7b0',0.7,5);
      G.FX.burst(this.x,this.y-this.bodyH/2,'#fff7b0',24,160);
      G.FXSheets?.preload('evo');
  }

  get evolving() { return this.evolutionQueue.length>0; }

  tickEvolution(dt) {
    const scene=this.evolutionQueue[0];if(!scene)return;
    // 1.3.1 Skip cinematics: the solo evolution scene ends at once (in co-op it never pauses the group and plays as before).
    if (G.Settings.get('skipCinematics') && !G.Coop.active) dt = G.EVOLUTION.duration;
    scene.t=Math.min(G.EVOLUTION.duration,scene.t+dt);
    scene.from.update(dt);scene.to.update(dt);
    if(scene.t>=G.EVOLUTION.duration){
      this.evolutionQueue.shift();
      const surviving = this.visualAnimators();
      for (const anim of new Set([scene.from, scene.to])) if (!surviving.has(anim)) anim.dispose();
      G.FX.ring(this.x,this.y,12,90,'#fff7b0',0.55,4);
      G.Audio.sfx('levelup');
    }
  }

  evolutionPose() {
    const scene=this.evolutionQueue[0];if(!scene)return null;
    const c=G.EVOLUTION,progress=G.U.clamp(scene.t/c.duration,0,1),calm=G.Settings.get('calm');
    const rise=G.U.clamp(scene.t/c.riseTime,0,1),settle=G.U.clamp((scene.t-c.settleAt)/(c.duration-c.settleAt),0,1);
    const impact=G.U.clamp((scene.t-c.swapAt)/c.impactTime,0,1);
    return {scene,progress,calm,impact,lift:calm?0:(1-Math.pow(1-rise,3))*(1-settle*settle)*c.lift,
      anim:scene.t<c.swapAt?scene.from:scene.to,
      white:calm||Math.abs(scene.t-c.swapAt)<0.16||(scene.t<c.swapAt&&Math.floor(scene.t*c.flickerHz)%2===0)};
  }

  drawEvolution(ctx,w,h) {
    const e=this.evolutionPose();if(!e)return;
    const c=G.EVOLUTION,t=e.scene.t,energy=Math.sin(e.progress*Math.PI),impact=e.impact>0?1-e.impact:0;
    // VFX stage 2: the baked evolution sheet (streaks gather, light pillar, white swap frame, shock ring, stars) rides
    // with the partner to the top of its lift, so the change happens up there. The drawn aura stays as the fallback.
    if(!e.calm&&G.FXSheets&&G.FXSheets.get('evo')){
      ctx.save();
      ctx.fillStyle='rgba(12,20,60,'+energy*0.4+')';ctx.fillRect(0,0,w,h);
      ctx.fillStyle='rgba(255,249,208,'+impact*c.impactWash*0.5+')';ctx.fillRect(0,0,w,h);
      ctx.scale(G.Camera.scale,G.Camera.scale);G.Camera.apply(ctx);
      const y=this.y-e.lift,f=Math.floor(t*30);
      ctx.save();ctx.globalAlpha=0.28;ctx.fillStyle='#000';ctx.beginPath();ctx.ellipse(this.x,this.y,this.r*0.9,this.r*0.35,0,0,Math.PI*2);ctx.fill();ctx.restore();
      G.FXSheets.draw(ctx,'evo',f,this.x,y,{back:true});
      e.anim.draw(ctx,this.x,y,{flash:e.white,alpha:1});
      G.FXSheets.draw(ctx,'evo',f,this.x,y);
      ctx.restore();
    } else {
    ctx.save();
    ctx.fillStyle='rgba(21,24,57,'+(e.calm?0.12:energy*0.28)+')';ctx.fillRect(0,0,w,h);
    ctx.fillStyle='rgba(255,249,208,'+(e.calm?0.08:energy*c.wash+impact*c.impactWash)+')';ctx.fillRect(0,0,w,h);
    ctx.scale(G.Camera.scale,G.Camera.scale);G.Camera.apply(ctx);
    const y=this.y-e.lift,cy=y-this.bodyH/2,r=c.auraRadius;
    const glow=ctx.createRadialGradient(this.x,cy,0,this.x,cy,r);
    glow.addColorStop(0,'rgba(255,255,255,0.98)');glow.addColorStop(0.3,'rgba(255,250,190,0.8)');glow.addColorStop(1,'rgba(140,225,255,0)');
    ctx.fillStyle=glow;ctx.fillRect(this.x-r,cy-r,r*2,r*2);
    if(!e.calm){
      const beam=ctx.createLinearGradient(0,cy-r*2,0,this.y+12);
      beam.addColorStop(0,'rgba(255,255,255,0)');beam.addColorStop(0.6,'rgba(255,255,230,0.5)');beam.addColorStop(1,'rgba(255,245,160,0)');
      ctx.fillStyle=beam;ctx.fillRect(this.x-c.beamWidth/2,cy-r*2,c.beamWidth,this.y+12-cy+r*2);
      ctx.strokeStyle='rgba(255,255,240,0.7)';ctx.lineWidth=2;
      for(let i=0;i<c.rays;i++){
        const a=i*Math.PI*2/c.rays+t*0.45,reach=r*(0.65+0.3*Math.sin(t*3+i));
        ctx.beginPath();ctx.moveTo(this.x+Math.cos(a)*22,cy+Math.sin(a)*22);ctx.lineTo(this.x+Math.cos(a)*reach,cy+Math.sin(a)*reach);ctx.stroke();
      }
      for(let i=0;i<c.particles;i++){
        const phase=(t*0.7+i/c.particles)%1,a=i*2.39996+t*0.4;
        const x=this.x+Math.cos(a)*(24+phase*r),py=this.y-phase*(c.lift+r);
        ctx.globalAlpha=Math.sin(phase*Math.PI)*(0.55+0.45*Math.sin(t*5+i)**2);
        ctx.fillStyle=i%2?'#ffffff':'#fff49d';ctx.fillRect(x-2,py-6,4,12);ctx.fillRect(x-6,py-2,12,4);
      }
      ctx.globalAlpha=1;
      if(e.impact>0&&e.impact<1){
        ctx.strokeStyle='rgba(255,255,255,'+(1-e.impact)+')';ctx.lineWidth=6*(1-e.impact)+1;
        ctx.beginPath();ctx.ellipse(this.x,this.y,18+e.impact*r*2,8+e.impact*r,0,0,Math.PI*2);ctx.stroke();
      }
    }
    e.anim.draw(ctx,this.x,y,{flash:e.white,alpha:1});
    ctx.restore();
    }
    // Screen-space labels remain readable on narrow and landscape phones.
    ctx.save();ctx.textAlign='center';ctx.font='700 18px Pixelify, sans-serif';ctx.lineWidth=4;ctx.strokeStyle='#172035';ctx.fillStyle='#fff7b0';
    const label=G.L('evolution.transforming',G.DEX_BY[e.scene.toDex].name),labelY=h<500?h*0.66:Math.max(90,h*0.19);
    ctx.strokeText(label,w/2,labelY);ctx.fillText(label,w/2,labelY);
    ctx.font='700 12px Pixelify, sans-serif';const bonus=G.L('evolution.bonus',Math.round((c.hp-1)*100),Math.round((c.damage-1)*100));
    ctx.strokeText(bonus,w/2,labelY+18);ctx.fillText(bonus,w/2,labelY+18);ctx.restore();
  }

  // Run items (stacks); see systems/run-items.js.
  hasItem(id) { return !!(this.items && this.items[id]); }
  stacks(id) { return (this.items && this.items[id]) || 0; }

  /* Lifesteal heals from dealt damage, at most 4% of max HP per second. */
  onDealt(dmg) {
    if (this.S.lifesteal > 0) this.bellHeal = Math.min(this.maxHp * G.ITEM_EFFECTS.bellQueue, this.bellHeal + dmg * this.S.lifesteal);
    if (G.MegaPassives?.FLAG === true) G.CoopPassives?.onDealt(this, dmg);
  }

  /* Apply and automatically remove an altar power; see systems/interact.js. */
  addPower(def, dur) {
    if (this.power) this.power.def.off(this);
    def.on(this);
    this.power = { def, t: dur, dur };
  }

  addBuff(stat, amount, dur, maxStacks) {
    const b = this.buffs[stat];
    if (!b) return;
    b.amount = amount;
    b.n = Math.min(maxStacks, b.n + 1);
    b.t = dur;
  }

  // Update loop.
  update(dt) {
    if (this.visualDisposed) return;
    if(G.Coop.active&&this.evolving)this.tickEvolution(dt);
    this.anim.update(dt);
    if (this.dead) return;
    this.dashCd = Math.max(0,this.dashCd-dt);
    this.dashGrace = Math.max(0,this.dashGrace-dt);
    if (this.invuln > 0) this.invuln -= dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.attackFace > 0) this.attackFace -= dt;

    for (const k in this.buffs) {
      const b = this.buffs[k];
      if (b.n > 0) { b.t -= dt; if (b.t <= 0) b.n = 0; }
    }
    if (this.slowT > 0) this.slowT -= dt;
    if (this.bellHeal > 0) {
      const queued = this.bellHeal, amount = Math.min(queued, this.maxHp * G.ITEM_EFFECTS.bellRate * dt);
      const source = G.MegaPassives?.FLAG === true ? G.CoopPassives?.healSource(this) : null;
      const share = source ? Math.min(1, this.bellPassive / queued) : 0;
      const before = this.hp;
      this.hp = Math.min(this.maxHp, this.hp + amount);
      this.bellHeal -= amount;
      if (share) this.bellPassive = this.bellHeal > 0 ? Math.max(0, this.bellPassive - amount * share) : 0;
      if (this === G.Game?.player) {
        const healed = this.hp - before;
        if (share) G.RunStats?.heal(source, healed * share);
        if (share < 1) G.RunStats?.heal('item:shellbell', healed * (1 - share));
      }
    }
    if (G.MegaPassives?.FLAG === true) G.CoopPassives?.update(this, dt);
    G.RunItems.tick(this, dt);
    if (this.power && (this.power.t -= dt) <= 0) { this.power.def.off(this); this.power = null; }
    if (this.regen > 0) { const before = this.hp; this.hp = Math.min(this.maxHp, this.hp + this.regen * dt); if (this === G.Game?.player) G.RunStats?.regen(this, this.hp - before); }

    // Movement with collision handling.
    // A cooperative pause menu stops only the local player's movement.
    const [ax, ay] = this.frozen || this.evolving ? [0, 0] : G.Input.axis();
    this.walking = ax !== 0 || ay !== 0;
    const s = this.spd;
    // Ice changes velocity gradually to create sliding.
    const slide = this.inLiquid && G.World.liquidEffect(this.mon.types).slide;
    this.svx = slide ? G.U.damp(this.svx || 0, ax * s * 1.15, 1.6, dt) : ax * s;
    this.svy = slide ? G.U.damp(this.svy || 0, ay * s * 1.15, 1.6, dt) : ay * s;
    const oldX=this.x,oldY=this.y;
    let distance=0;
    if (this.dashLeft > 0) distance=this.dashStep(dt);
    else {
      this.x += this.svx * dt;
      this.y += this.svy * dt;
      G.World.collide(this);
      distance=Math.hypot(this.x-oldX,this.y-oldY);
    }
    G.Eggs.walk(distance);
    if (G.MegaPassives?.FLAG === true) G.MegaPassives.update?.(this, dt, this.x !== oldX || this.y !== oldY);
    if (this.walking) this.moveAngle = Math.atan2(ay, ax);

    // Liquid terrain effects.
    this.inLiquid = G.World.isLiquid(this.x, this.y);
    if (this.inLiquid) {
      const le = G.World.liquidEffect(this.mon.types);
      if (le.dmg) {
        this.lavaTick -= dt;
        if (this.lavaTick <= 0) {
          this.lavaTick = le.every; this.invuln = 0;
          this.hurt(Math.max(le.flat, this.maxHp * le.dmg * 0.5));
          G.FX.burst(this.x, this.y - 4, le.color, 5, 70);
        }
      } else if (this.walking && G.U.fxRandom() < dt * 8) {
        G.FX.burst(this.x, this.y, le.slide ? '#ffffff' : '#b3defa', 2, 40);
      }
    }

    // Aim toward a target, falling back to movement direction.
    // Target priority follows attack range:
    // ranged attacks prioritize an in-range boss, then contact threats, then nearest enemies;
    // melee and other attacks prioritize contact threats, then the boss, then nearest enemies.
    // A crowd nearly always contains a contact threat; letting that always win
    // would prevent ranged attacks from reaching the boss.
    // Without enemy targets, aim at the nearest breakable rock or chest.
    const all = G.EnemyMgr.all();
    const m = this.activeMove();
    const ranged = !!m && (m.kind === 'projectile' || m.kind === 'beam');
    const threat = G.Projectiles.nearest(all, this.x, this.y, this.r + 24);
    const boss = all.find(e => e.boss && !e.dead && G.U.dist(this.x, this.y, e.x, e.y) < 330);
    const tg = (ranged ? boss || threat : threat || boss)
            || G.Projectiles.nearest(all, this.x, this.y, 520)
            || G.World.nearestBreakable(this.x, this.y, 200);
    this.target = tg;
    if (tg) this.aim = Math.atan2(tg.y - this.y, tg.x - this.x);
    else if (this.walking) this.aim = this.moveAngle;

    // Face the attack target while casting, otherwise face movement direction.
    const face = this.attackFace > 0 || !this.walking ? this.aim : this.moveAngle;
    this.anim.dir = G.Sprites.dirFromAngle(face);
    this.anim.loop(this.walking ? 'Walk' : 'Idle', this.walking ? s / 110 : 1);
  }

  /* Revive after assistance from a cooperative teammate. */
  revive(frac = 0.5) {
    this.dead = false;
    this.hp = Math.max(1, this.maxHp * frac);
    this.invuln = 2;
    this.reviveT = 0;
    this.anim._start('Idle', false);
    // VFX stage 3 revive A replaces this ring and burst once its sheet has loaded (fx-moves.js); quiet keeps the ring.
    if (!G.FXStage3?.revive(this)) {
      G.FX.ring(this.x, this.y, 6, 70, '#5fe08a', 0.5, 4);
      G.FX.burst(this.x, this.y - this.bodyH * 0.5, '#9dffb8', 18, 150);
    }
    G.Audio.sfx('heal');
  }

  // Cooperative partner replica.

  /* Remote partner state interpolates position, health, attack, aim and revive progress. Network fields include x,y,ang,walk,hp,maxHp,dead,mv,ml,mag,aim and rev. */
  netUpdate(dt) {
    if (this.visualDisposed) return;
    this.anim.update(dt);
    G.Coop?.updateRenderPose?.(this, dt, 300, 14);
    const n = this.net;
    if (!n) return;
    if (this.flash > 0) this.flash -= dt;
    if (this.attackFace > 0) this.attackFace -= dt;
    if (G.U.dist2(this.x, this.y, n.x, n.y) > 300 * 300) { this.x = n.x; this.y = n.y; }
    else { this.x = G.U.damp(this.x, n.x, 14, dt); this.y = G.U.damp(this.y, n.y, 14, dt); }
    if (n.hp < this.hp - 0.5 && !n.dead) this.flash = 0.14;
    this.hp = n.hp; this.maxHp = n.maxHp;
    this.magnet = n.mag || this.magnet;
    this.reviveT = n.rev || 0;
    if (n.dead && !this.dead) { this.dead = true; this.anim.play('Faint', { hold: true }); G.Projectiles.clearOrbs(this); }
    else if (!n.dead && this.dead) this.revive(n.hp / (n.maxHp || 1));
    // Selected move metadata for the aura, HUD and orbit effects.
    if (n.mv && (!this.moves[0] || this.moves[0].id !== n.mv || this.moves[0].lvl !== n.ml) && G.Moves.BY_ID[n.mv]) {
      this.moves = [G.Moves.instance(n.mv, n.ml || 1)];
      this.slots = [this.moves.slice()];
      this.active = 0;
      G.Projectiles.clearOrbs(this);
    }
    if (this.dead) return;
    this.walking = !!n.walk;
    this.moveAngle = n.ang;
    this.aim = n.aim;
    const face = this.attackFace > 0 || !this.walking ? this.aim : this.moveAngle;
    this.anim.dir = G.Sprites.dirFromAngle(face);
    this.anim.loop(this.walking ? 'Walk' : 'Idle', this.walking ? this.baseSpd / 110 : 1);
  }

  draw(ctx) {
    const pose = G.Coop?.renderPose?.(this);
    if (!pose) return this.drawSimulationPose(ctx);
    ctx.save();
    try {
      ctx.translate(pose.x - this.x, pose.y - this.y);
      return this.drawSimulationPose(ctx);
    } finally { ctx.restore(); }
  }

  drawSimulationPose(ctx) {
    if (this.visualDisposed) return;
    if (G.Moves12Combat?.playerModifiers(this).hidden) return;
    // Ground halo colored by the selected move type.
    const m = this.activeMove();
    if (m && !this.dead) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = G.U.TYPE_COLOR[m.type];
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(this.x, this.y, this.r * 1.5, this.r * 0.6, 0, 0, 6.2832); ctx.stroke();
      ctx.restore();
    }
    G.Sprites.drawShadow(ctx, this.dex, this.x, this.y);
    // Altar power: a pulsing colored ring under the player's feet.
    if (this.power && !this.dead) {
      ctx.save();
      ctx.globalAlpha = 0.35 + Math.sin(performance.now() / 120) * 0.15;
      ctx.strokeStyle = this.power.def.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(this.x, this.y, this.r * 2.1, this.r * 0.85, 0, 0, 6.2832); ctx.stroke();
      ctx.restore();
    }

    const alpha = this.invuln > 0 && !this.dead ? (Math.floor(this.invuln * 18) % 2 ? 0.45 : 1) : 1;
    const evolution=this.evolutionPose();
    // Mega Evolve in place; a signature pose owns the sprite in either draw branch.
    const mfx=G.PROTO.megaFieldEvolve===true&&!evolution&&G.MegaField?.active(this)&&!G.MegaSequence?.presenting(this);
    const hidesCaster=G.MegaSignatureFX?.hidesCaster?.(this);
    if(mfx && !hidesCaster)G.MegaField.drawHero(ctx, this, alpha, ()=>this.anim.draw(ctx, this.x, this.y, { flash: this.flash > 0, softFlash: true, alpha, color: '#ffcb3d' })); else
    if(!evolution && !G.MegaSequence?.presenting(this) && !hidesCaster)this.anim.draw(ctx, this.x, this.y, { flash: this.flash > 0, softFlash: true, alpha, color: '#ffcb3d' });

    // 16 x 2 art pixels with a 1 art-pixel outline under the feet (world scale is PX). Full health fades it;
    // a hit brightens it for 2 s and the lost part turns white and flickers, then melts (G.HUD.hpTrail).
    {
      const hpFrac = G.U.clamp(this.hp/this.maxHp,0,1), px=G.Sprites.PX;
      // The Atlas demo page has no HUD module: plain bar there.
      const tr = G.HUD ? G.HUD.hpTrail(this._hpTrail || (this._hpTrail = {}), hpFrac) : { trail: hpFrac, alpha: 1 };
      const bx = Math.round(this.x/px-8)*px, by = Math.round(this.y/px+3)*px;
      ctx.save();
      ctx.globalAlpha = tr.alpha;
      ctx.fillStyle='#141028'; ctx.fillRect(bx-px,by-px,18*px,4*px);
      ctx.fillStyle='#2a2f4a'; ctx.fillRect(bx,by,16*px,2*px);
      if (tr.trail > hpFrac) { ctx.globalAlpha = tr.alpha * (tr.flash ?? 1); ctx.fillStyle='#ffffff'; ctx.fillRect(bx,by,Math.round(16*tr.trail)*px,2*px); ctx.globalAlpha = tr.alpha; }
      ctx.fillStyle=hpFrac>0.5?'#5fe08a':hpFrac>0.25?'#FFD640':'#ff5f6d';
      ctx.fillRect(bx,by,Math.max(hpFrac>0?1:0,Math.round(16*hpFrac))*px,2*px);
      ctx.restore();
    }

    // Buff arcs around the feet.
    const COL = { atk: '#ff6b4d', spd: '#7fe0ff', def: '#b0b8c8', regen: '#5fe08a' };
    let i = 0;
    for (const k in this.buffs) {
      const b = this.buffs[k];
      if (b.n <= 0) continue;
      ctx.save();
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = COL[k];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(this.x, this.y, this.r * 1.8 + i * 5, (this.r * 1.8 + i * 5) * 0.42, 0, 0, 6.2832 * (b.n / 5));
      ctx.stroke();
      ctx.restore();
      i++;
    }

    // Co-op revival ring and name label.
    if (this.dead && this.reviveT > 0) {
      ctx.save();
      ctx.strokeStyle = '#5fe08a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(this.x, this.y, this.r * 2.4, this.r * 1.0, 0, -Math.PI / 2, -Math.PI / 2 + 6.2832 * Math.min(1, this.reviveT / G.Player.REVIVE_TIME));
      ctx.stroke();
      ctx.restore();
    }
    if (this.tag) {
      ctx.save();
      ctx.font = '700 7px Pixelify,"Segoe UI",sans-serif';
      ctx.textAlign = 'center';
      const y = this.y - this.bodyH - 8;
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.strokeText(this.tag, this.x, y);
      ctx.fillStyle = this.dead ? '#ff8a96' : this.tagColor || '#fff';
      ctx.fillText(this.tag, this.x, y);
      if (this.dead) {
        ctx.font = '700 6px Pixelify,"Segoe UI",sans-serif';
        ctx.strokeText(this.revLabel || '', this.x, y - 8);
        ctx.fillText(this.revLabel || '', this.x, y - 8);
      }
      ctx.restore();
    }
  }
};

G.Player.prototype.c8MegaStatsVersion = 'coop-mega/1';
