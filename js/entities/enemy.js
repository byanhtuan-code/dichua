/* Wild enemy entities and their manager. Coordinates track feet. Idle/Walk, Charge, Attack, Shoot, Hurt and Faint animations match behavior. Hovering, ghost and boss entities bypass terrain; other enemies collide with walls/props and react to liquids. A per-frame spatial grid supports separation and projectile collisions. */
(() => {
  let nextId = 1;
  /* Yellow tickets for a G.TICKETS count: its whole part, and one more with the fraction as chance. */
  const ticketCount = n => Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
  /* Bosses scale toward roughly110 units of visual height depending on their sprite. */
  function bossScale(dex) {
    const m = G.Sprites.animMeta(dex, 'Idle');
    const h = (m ? m.ay : 30) * G.Sprites.PX;
    // Use half-step scales so art pixels align with whole screen pixels
    // at common camera zooms instead of distorting the image.
    return G.U.clamp(Math.round(110 / h * 2) / 2, 1, 2);
  }

  class Enemy {
    constructor(def, x, y, sc, boss = false, visual = {}) {
      this.id = nextId++;
      this.def = def;
      this.dex = def.dex;
      this.name = (G.DEX_BY[def.dex] && G.DEX_BY[def.dex].name) || def.name;
      this.x = x; this.y = y;
      this.boss = boss;
      this.scale = boss ? bossScale(def.dex) : 1;
      // The explicit boss role protects local bosses; replica creation opts out.
      this.visualCritical = visual.critical === true || (visual.critical !== false && boss);
      this.visualTerminal = false; this.visualSuspended = false;
      this.visualPrevious = null; this.visualReady = false; this.visualState = null;
      this.visualProbeRecords = new Set();
      this.createVisuals(def.dex, this.scale, false);
      this.r = G.Sprites.bodyRadius(def.dex, this.scale);
      this.bodyH = G.Sprites.bodyHeight(def.dex, this.scale);

      const D = G.DIFFICULTY;
      // A replica carries the host's authoritative values, which already include the difficulty multipliers; applying
      // this page's multipliers again would scale every guest copy twice (contact damage x1.05 above the host).
      const replica = visual.replica === true;
      this.maxHp = Math.round(def.hp * sc.hp * (replica ? 1 : (D.enemyHp || 1)));
      this.hp = this.maxHp;
      this.spd = def.spd * sc.spd;
      this.dmg = def.dmg * sc.dmg * (replica ? 1 : (D.enemyDmg || 1));
      this.xp = def.xp;
      this.behavior = def.behavior;

      const types = (G.DEX_BY[def.dex] && G.DEX_BY[def.dex].types) || [];
      this.types = types.length ? types : ['normal'];
      this.atkType = this.types[0];         // Contact attack type for the type chart.
      // Only artwork marked as hovering crosses rocks and water; a walking Flying type
      // still collides. Large bosses also bypass terrain.
      this.flying = boss || G.Sprites.hovers(def.dex);

      this.flash = 0;
      this.slow = 0; this.slowT = 0;
      this.stunT = 0;
      this.stunRecoveryT = 0;    // Rift legendary post-stun grace: a new stun cannot refresh this window.
      this.stunImmuneT = 0;      // Rift legendary entry grace; rift.js sets it on spawn.
      this.burn = 0; this.burnT = 0; this.burnTick = 0;
      this.poison = 0; this.poisonT = 0; this.poisonTick = 0;
      this.lavaTick = 0;
      this.kx = 0; this.ky = 0;
      this.touchCd = 0;
      this.healLockT = 0;
      this.dead = false;
      this.fade = 0;             // Fade duration after defeat.

      // Charge state.
      this.phase = 'walk'; this.pt = 0; this.dx = 0; this.dy = 0;
      // Ranged attacks.
      this.shotCd = def.shotCd ? G.U.rand(0.3, def.shotCd) : 0;
      // Obstacle recovery.
      this.stuckT = 0; this.sideT = 0; this.side = 1;
      this.bob = Math.random() * 6.28;
      this.shiny = false;
      this.sparkT = 0;
      // Behavior roles.
      this.sc = sc;                       // Run scaling reused for summoned offspring.
      this.shield = 0; this.shieldT = 0;  // Damage-absorbing shield.
      this.skillCd = G.U.rand(1, 4);      // Shields and jumps.
      this.minions = [];
      this.jump = null;                   // { sx, sy, tx, ty, t, dur }
      // Reposition enemies that fall far behind the fleeing player and leave the view.
      // Respawn ahead of the player; see EnemyMgr.update.
      this.lagT = 0;
    }

    cy() { return this.y; }

    createVisuals(dex, scale, shiny) {
      const scope = G.Sprites.createScope({ critical: this.visualCritical });
      this.anim = new G.Sprites.Animator(dex, scale, shiny, scope);
      this.visualProbe = G.Sprites.createScope({ critical: this.visualCritical });
    }

    closeVisuals() {
      this.anim.dispose(); this.visualPrevious?.dispose(); this.visualPrevious = null;
      this.visualProbe.close(); this.visualProbeRecords.clear(); this.visualReady = false;
    }

    disposeVisuals() {
      if (this.visualTerminal) return;
      this.visualTerminal = true; this.closeVisuals(); this.visualState = null;
    }

    suspendVisuals() {
      if (this.visualTerminal || this.visualSuspended) return;
      this.visualState = {};
      for (const key of ['dex', 'scale', 'shiny', 'base', 'cur', 'frame', 't', 'speed', 'once', 'hold', 'done', 'dir'])
        this.visualState[key] = this.anim[key];
      this.closeVisuals(); this.visualSuspended = true;
    }

    resumeVisuals() {
      if (this.visualTerminal || !this.visualSuspended) return;
      const state = this.visualState;
      this.createVisuals(state.dex, state.scale, state.shiny);
      for (const key of ['base', 'cur', 'frame', 't', 'speed', 'once', 'hold', 'done', 'dir']) this.anim[key] = state[key];
      this.visualState = null; this.visualSuspended = false;
    }

    replaceVisuals(dex, scale, shiny = false) {
      if (this.visualTerminal) return;
      const suspended = this.visualSuspended;
      if (suspended) this.resumeVisuals();
      const old = this.anim;
      if (this.visualReady) {
        this.visualPrevious?.dispose(); this.visualPrevious = old;
      } else old.dispose();
      this.visualProbe.close(); this.visualProbeRecords.clear();
      this.createVisuals(dex, scale, shiny); this.visualReady = false;
      if (suspended) this.suspendVisuals();
    }

    drawVisuals(ctx, x, y, opts) {
      if (this.visualTerminal || this.visualSuspended) return;
      const requested = new Set(), a = this.anim;
      const current = this.visualProbe.sheet(a.dex, a.cur, a.shiny);
      if (current) requested.add(current);
      let ready = !!current?.ready;
      if (!ready) {
        const idle = this.visualProbe.sheet(a.dex, 'Idle', a.shiny);
        if (idle) requested.add(idle);
        ready = !!idle?.ready;
      }
      for (const record of this.visualProbeRecords) if (!requested.has(record)) this.visualProbe.release(record);
      this.visualProbeRecords = requested;
      if (!ready && this.visualPrevious) this.visualPrevious.draw(ctx, x, y, opts);
      else {
        a.draw(ctx, x, y, opts);
        if (ready) {
          this.visualReady = true;
          this.visualPrevious?.dispose(); this.visualPrevious = null;
        }
      }
    }

    /* Convert to shiny: alternate sprite, higher durability and much more XP. */
    makeShiny() {
      this.shiny = true;
      const skin = this.skin && G.Sprites.hasShiny(this.skin) ? this.skin : this.dex;   // Mega forms (1.1).
      this.replaceVisuals(skin, this.scale, true);
      this.maxHp *= 2; this.hp = this.maxHp;
      this.xp *= 5;
      G.Sprites.preload([this.dex], 4000, true);
    }

    /* Golden hour doubles experience and may award coins; see events.js. */
    makeGolden() {
      if (this.golden || this.boss || this.behavior === 'thief') return;
      this.golden = true;
      this.xp *= 2;
    }

    /* @param eff Effectiveness label: super, weak or null, for presentation only. */
    hurt(amount, color = '#fff', dirX = 0, dirY = 0, knock = 0, eff = null, damageLimit = null) {
      if (this.dead) return;
      const rounded = Math.max(1, Math.round(amount));
      const durability = damageLimit === null ? 0 : Math.max(0, this.hp) + Math.max(0, this.shield || 0);
      const d = damageLimit === null ? rounded : Math.min(rounded, damageLimit, durability);
      if (damageLimit !== null && !(d > 0)) return;
      // Forward hits on replicated enemies to the authoritative host,
      // while displaying only local damage numbers, flashes and animations.
      if (this.remote) {
        G.Coop.hit(this, d, color, dirX, dirY, knock);
        this.hp = Math.max(1, this.hp - d);
        this.showHurt(d, color, dirX, dirY, eff);
        return;
      }
      // Shields absorb damage first.
      if (this.shield > 0) {
        const a = Math.min(this.shield, d);
        this.shield -= a;
        if (a >= d) { G.FX.dmgText(this.x, this.y - this.bodyH - 4, d, '#9fd8ff'); this.flash = 0.05; return; }
        amount = d - a;
      }
      const beforeHp=Math.max(0,this.hp);
      const hpDamage = damageLimit === null ? Math.max(1, Math.round(amount)) : d >= durability ? beforeHp : Math.min(d, amount, beforeHp);
      this.hp -= hpDamage;
      G.Judgment.noteDmg(damageLimit === null ? amount : hpDamage, this);
      this.showHurt(d, color, dirX, dirY, eff);
      if (knock > 0 && !this.boss) {
        const [nx, ny] = G.U.norm(dirX, dirY);
        this.kx += nx * knock;
        this.ky += ny * knock;
      }
      if (G.Coop.isHost) G.Coop.hurtShown(this, d, color);
      if (this.hp <= 0) this.die();
      G.Moves12Bridge?.enemyHurt(this,Math.max(0,beforeHp-Math.max(0,this.hp)));
    }

    /* Visible response to receiving a hit. */
    showHurt(d, color, dirX = 0, dirY = 0, eff = null) {
      this.flash = 0.09;
      // Ordinary hits are white; critical hits are yellow, 20% larger and carry a spark; super-effective hits are large; weak hits are gray.
      G.FX.dmgText(this.x, this.y - this.bodyH - 4, d, eff === 'crit' ? '#FFD640' : eff === 'super' ? '#ffe14d' : eff === 'weak' ? '#a3abb8' : '#ffffff',
                   this.boss || eff === 'super', { crit: eff === 'crit' });
      G.FX.spark(this.x, this.y - this.bodyH * 0.5, color, dirX, dirY, 3);
      if (!this.anim.busy() && this.phase !== 'dash') this.anim.play('Hurt');
      G.Audio.sfx('hit');
    }

    applyStun(seconds) {
      const protectedLegend = this.legend &&
        (this.stunImmuneT > 0 || this.stunRecoveryT > 0 || this.stunT > 0);
      if (protectedLegend) return;
      const remaining = Math.max(seconds, this.stunT || 0);
      this.stunT = remaining;
      if (this.legend) this.stunRecoveryT = remaining;
    }

    applySlow(factor, dur = G.ITEM_EFFECTS.slowDuration) {
      if (this.remote) { G.Coop.status(this, 's', factor); return; }
      if (!this.slow && G.Eco) G.Eco.tally('slowed');
      this.slow = Math.max(this.slow, factor);
      this.slowT = Math.max(this.slowT, dur);
    }
    applyBurn(stacks = 1) {
      if (this.remote) { G.Coop.status(this, 'b', stacks); return; }
      if (!this.burn && G.Eco) G.Eco.tally('burned');
      this.burn = Math.min(G.ITEM_EFFECTS.burnStacks, this.burn + stacks); this.burnT = G.ITEM_EFFECTS.burnDuration;
    }
    applyPoison(stacks = 1) {
      if (this.remote) { G.Coop.status(this, 'p', stacks); return; }
      this.poison = Math.min(G.ITEM_EFFECTS.poisonStacks, this.poison + stacks); this.poisonT = G.ITEM_EFFECTS.poisonDuration;
    }

    die() {
      if (this.dead) return;
      this.dead = true;
      this.fade = 0.9;
      this.anim.play('Faint', { hold: true });
      const col = this.boss ? '#ffd95e' : '#ffffff';
      const cy = this.y - this.bodyH * 0.5;
      G.FX.burst(this.x, cy, col, this.boss ? 34 : 9, this.boss ? 260 : 120);
      G.FX.ring(this.x, this.y, this.r, this.r * (this.boss ? 6 : 2.6), col, this.boss ? 0.6 : 0.3, this.boss ? 6 : 3);
      // The host owns loot and shiny awards for replicated enemies.
      if (this.remote) {
        if (this.boss) G.Camera.kick(0.9);
        G.Audio.sfx(this.boss ? 'bossDown' : 'faint');
        if (this.shiny) { G.FX.burst(this.x, cy, '#ffe9a0', 30, 220); G.FX.ring(this.x, this.y, this.r, this.r * 7, '#9ae6ff', 0.7, 5); }
        return;
      }
      if (this.boss && !this.legend && !this.judge) G.Eggs.drop('boss',this.x,this.y);
      // Judgment's legendary entities only award XP.
      if (this.boss && !this.judge) {
        G.Camera.kick(0.9);
        for (let i = 0; i < 10; i++) G.Pickups.drop('coin', this.x + G.U.rand(-40, 40), this.y + G.U.rand(-30, 30), 5);
        // Ordinary bosses always drop a free Pokeball, one rarity step higher.
        G.Pickups.drop('item', this.x - 26, this.y - 10, this.mega ? G.MEGA.ballBoost : 1);   // Mega bosses: two steps up.
        // Ticket quantities and chances are read from the owner-approved G.TICKETS configuration.
        const T = G.TICKETS, src = this.legend ? 'legend' : this.mega ? 'mega' : 'boss';
        const t1 = this.legend ? T.legendT1 : this.mega ? T.megaT1 : T.bossT1, t10 = this.legend ? T.legendT10 : this.mega ? T.megaT10 : T.bossT10;
        for (let i = 0, n = ticketCount(t1); i < n; i++) G.Pickups.drop('ticket', this.x + G.U.rand(-30, 30), this.y + G.U.rand(-20, 20), 1, src);
        if (Math.random() < t10) G.Pickups.drop('ticket10', this.x, this.y - 20, 1, src);
      }
      G.Pickups.dropXp(this.x, this.y, this.xp, this.boss, !!this.legend, !!this.judge);
      if (this.golden && Math.random() < 0.35) G.Pickups.drop('coin', this.x + 6, this.y - 4, 3);
      // Treasure thieves drop coins for Meowth or a ten-pull ticket for Gholdengo.
      if (this.behavior === 'thief') {
        const n = this.def.loot === 'ticket10' ? 6 : 20;
        for (let i = 0; i < n; i++) G.Pickups.drop('coin', this.x + G.U.rand(-36, 36), this.y + G.U.rand(-26, 26), 5);
        // rc-1.1b: Gholdengo pays a ten-pull ticket only sometimes (G.TICKETS.thiefT10), otherwise yellow tickets (thiefT1).
        if (this.def.loot === 'ticket10') {
          if (Math.random() < G.TICKETS.thiefT10) G.Pickups.drop('ticket10', this.x, this.y - 12, 1, 'event');
          else for (let i = 0, n = ticketCount(G.TICKETS.thiefT1); i < n; i++) G.Pickups.drop('ticket', this.x + 8 * i, this.y - 12, 1, 'event');
        }
        G.FX.ring(this.x, this.y, this.r, this.r * 5, '#ffd23f', 0.6, 4);
      }
      if (this.legend) {
        // Rift legendaries also drop coins; their tickets come with the boss rewards above.
        for (let i = 0; i < 10; i++) G.Pickups.drop('coin', this.x + G.U.rand(-50, 50), this.y + G.U.rand(-35, 35), 8);
      }
      G.Audio.sfx(this.boss ? 'bossDown' : 'faint');
      if (this.shiny) {
        G.FX.burst(this.x, cy, '#ffe9a0', 30, 220);
        G.FX.ring(this.x, this.y, this.r, this.r * 7, '#9ae6ff', 0.7, 5);
        if (G.onShinyCaught) G.onShinyCaught(this);
      }
    }

    /* A replicated enemy interpolates toward its latest host position, including estimated velocity, and follows the host's motion or one-shot animation. */
    netUpdate(dt) {
      if (this.visualTerminal || this.visualSuspended) return;
      this.anim.update(dt);
      if (this.flash > 0) this.flash -= dt;
      if (this.dead) { this.fade -= dt; return; }
      if (this.touchCd > 0) this.touchCd -= dt;
      this.bob += dt * 6;
      if (this.shiny) {
        this.sparkT -= dt;
        if (this.sparkT <= 0) { this.sparkT = 0.22; G.FX.twinkle(this.x + G.U.fxRand(-this.r, this.r) * 1.2, this.y - G.U.fxRand(4, this.bodyH * 1.1)); }
      }
      G.Coop?.updateRenderPose?.(this, dt, 160, 12);
      const n = this.net;
      if (!n) return;
      // Extrapolate up to 0.3 seconds; TURN delivers four positions per second.
      const lead = Math.min(0.3, n.age);
      n.age += dt;
      const tx = n.x + n.vx * lead, ty = n.y + n.vy * lead;
      const ox = this.x, oy = this.y;
      if (G.U.dist2(this.x, this.y, tx, ty) > 160 * 160) { this.x = tx; this.y = ty; }
      else { this.x = G.U.damp(this.x, tx, 12, dt); this.y = G.U.damp(this.y, ty, 12, dt); }
      const vx = (this.x - ox) / (dt || 1), vy = (this.y - oy) / (dt || 1);
      const moving = Math.abs(vx) + Math.abs(vy) > 8;
      this.anim.dir = n.dir;
      // One-shot charge or shot animations started by the host.
      if (n.anim !== this.lastNetAnim) {
        this.lastNetAnim = n.anim;
        const a = G.Coop.ANIMS[n.anim];
        if (a && a !== 'Idle' && a !== 'Walk' && a !== 'Faint') this.anim.play(a, { speed: 1.4 });
      }
      this.anim.loop(moving ? 'Walk' : 'Idle');
    }

    update(dt, pl) {
      if (this.visualTerminal || this.visualSuspended) return;
      const packFromX=this.x,packFromY=this.y;
      try {
      this.healLockT=Math.max(0,this.healLockT-dt);
      const factor=G.Spawner.damageFactor(G.Game.st.time);
      this.dmg *= factor/(this.protoDamageFactor || 1);
      this.protoDamageFactor=factor;
      // Off-screen enemies still move and think but need not animate.
      const seen = G.Camera.sees(this.x, this.y, 120);
      if (seen || this.dead) this.anim.update(dt);
      if (this.flash > 0) this.flash -= dt;
      if (this.dead) { this.fade -= dt; return; }
      if (this.shiny && seen) {
        this.sparkT -= dt;
        if (this.sparkT <= 0) {
          this.sparkT = 0.22;
          G.FX.twinkle(this.x + G.U.fxRand(-this.r, this.r) * 1.2, this.y - G.U.fxRand(4, this.bodyH * 1.1));
        }
      }
      if (this.touchCd > 0) this.touchCd -= dt;
      this.bob += dt * 6;

      // Status effects.
      if (this.slowT > 0) { this.slowT -= dt; if (this.slowT <= 0) this.slow = 0; }
      if (this.stunImmuneT > 0) this.stunImmuneT = Math.max(0, this.stunImmuneT - dt);
      if (this.burn > 0) {
        this.burnT -= dt; this.burnTick -= dt;
        if (this.burnTick <= 0) { this.burnTick = 0.5; this.hurt(1.6 * this.burn * (1 + pl.level * 0.06), '#ff9a4d'); }
        if (this.burnT <= 0) this.burn = 0;
      }
      if (this.poison > 0) {
        this.poisonT -= dt; this.poisonTick -= dt;
        if (this.poisonTick <= 0) { this.poisonTick = 0.6; this.hurt(this.maxHp * 0.012 * this.poison + 1, '#d47cf0'); }
        if (this.poisonT <= 0) this.poison = 0;
      }
      if (this.dead) return;

      // Terrain effects.
      let terrainMul = 1;
      // Rift legendaries are immune to their own arena effects, as are Judgment entities.
      if (!this.flying && !this.legend && !this.judge && G.World.isLiquid(this.x, this.y)) {
        const le = G.World.liquidEffect(this.types);
        if (le.dmg) {
          this.lavaTick -= dt;
          if (this.lavaTick <= 0) { this.lavaTick = le.every; this.hurt(6 + this.maxHp * 0.04, le.color); }
          if (this.dead) return;
        } else if (le.slow) terrainMul = le.slow < 0.5 ? 0.45 : 0.55;
      }

      if (this.stunT > 0) {
        this.stunT = dt >= this.stunT ? 0 : this.stunT - dt;
        this.anim.loop('Idle');
        return;
      }
      if (this.stunRecoveryT > 0) this.stunRecoveryT = Math.max(0, this.stunRecoveryT - dt);
      if (G.Moves12Combat?.control(this)) { this.anim.loop('Walk');return; }

      const spd = this.spd * (1 - this.slow) * terrainMul * G.Weather.speedFor(this.types);
      let [dx, dy] = G.U.norm(pl.x - this.x, pl.y - this.y);
      const dist = G.U.dist(this.x, this.y, pl.x, pl.y);
      if (G.MegaPassives?.FLAG === true && G.MegaPassives.enemyControl?.(this)?.feared) {
        this.x -= dx * spd * dt; this.y -= dy * spd * dt;
        G.World.collide(this);
        this.anim.dir = G.Sprites.dirFromAngle(Math.atan2(-dy, -dx));
        this.anim.loop('Walk');
        return;
      }
      // Treasure thieves flee in a zigzag when the player approaches.
      if (this.behavior === 'thief') {
        this.zig = (this.zig || 0) + dt;
        const near = dist < 300, a = Math.atan2(-dy, -dx) + Math.sin(this.zig * 2.2) * 0.7;
        const k = near ? 1 : 0.35;
        const vx0 = Math.cos(a) * spd * k, vy0 = Math.sin(a) * spd * k;
        const ox = this.x, oy = this.y;
        this.x += (vx0 + this.kx) * dt; this.y += (vy0 + this.ky) * dt;
        this.kx *= Math.pow(0.0015, dt); this.ky *= Math.pow(0.0015, dt);
        if (G.World.collide(this) && Math.hypot(this.x - ox, this.y - oy) < spd * k * dt * 0.3) this.zig += 1.4;
        if (G.U.fxRandom() < dt * 6 && G.Camera.sees(this.x, this.y, 0)) G.FX.twinkle(this.x + G.U.fxRand(-this.r, this.r), this.y - G.U.fxRand(4, this.bodyH));
        this.anim.dir = G.Sprites.dirFromAngle(a);
        this.anim.loop('Walk', 1.4);
        return;
      }
      // Runners intercept the player's predicted position instead of merely following.
      if (this.behavior === 'runner' && pl._vx != null) {
        const lead = G.U.clamp(dist / Math.max(60, spd), 0, 1.4);
        [dx, dy] = G.U.norm(pl.x + pl._vx * lead - this.x, pl.y + pl._vy * lead - this.y);
        if (G.Camera.sees(this.x, this.y, 0) && G.U.fxRandom() < dt * 10) G.FX.px(this.x - dx * 8 + G.U.fxRand(-4, 4), this.y, '#e8dcc0', { vy: -12, life: 0.35 });
      }

      // Special behaviors: shields, jumps and explosions.
      if (this.shieldT > 0 && (this.shieldT -= dt) <= 0) this.shield = 0;
      if (this.jump) { this.updateJump(dt); return; }
      if (this.behavior === 'bomber' && this.phase === 'fuse') {
        this.pt -= dt;
        this.flash = Math.floor(this.pt * 10) % 2 ? 0.05 : 0;
        if (this.pt <= 0) { this.hp = 0; this.die(); }
        this.anim.loop('Idle');
        return;
      }
      if (this.behavior === 'bomber' && dist < this.r + pl.r + 26) { this.startFuse(); return; }
      if (this.behavior === 'shielder' || this.behavior === 'jumper') {
        this.skillCd -= dt;
        if (this.skillCd <= 0) {
          if (this.behavior === 'shielder') { this.skillCd = 6; this.castShields(); }
          else if (dist < 250) { this.skillCd = G.U.rand(5, 7); this.startJump(pl); return; }
          else this.skillCd = 0.5;
        }
      }

      // When stuck against an obstacle, attempt a side route.
      if (this.sideT > 0) {
        this.sideT -= dt;
        const a = Math.atan2(dy, dx) + this.side * 1.25;
        dx = Math.cos(a); dy = Math.sin(a);
      }

      // Grounded enemies follow a route around obstacles.
      if (!this.flying && this.phase !== 'dash' && this.sideT <= 0) {
        const pd = G.Path.dirFor(this, pl);
        if (pd && !(this.keepsDistance() && dist < (this.def.range || 200) * 0.82)) { dx = pd[0]; dy = pd[1]; }
      }

      let vx = dx * spd, vy = dy * spd;
      let animBase = 'Walk';

      if (this.boss) {
        [vx, vy, animBase] = this.bossMove(dt, pl, dist, dx, dy, spd);
      } else if (this.behavior === 'charger') {
        this.pt -= dt;
        if (this.phase === 'walk') {
          if (dist < 200 && this.pt <= 0) {
            this.phase = 'aim'; this.pt = 0.55;
            this.anim.play('Charge', { speed: 1.6 });
          }
        } else if (this.phase === 'aim') {
          vx = vy = 0; animBase = 'Idle';
          if (this.pt <= 0) {
            this.phase = 'dash'; this.pt = 0.42;
            // A charge keeps its unit heading when navigation limits a final waypoint step.
            [this.dx, this.dy] = G.U.norm(dx, dy);
            this.anim.play('Attack', { speed: 1.4 });
            G.FX.ring(this.x, this.y, this.r, this.r * 2.4, '#ff6b6b', 0.25, 2);
          }
        } else if (this.phase === 'dash') {
          vx = this.dx * spd * 3.4; vy = this.dy * spd * 3.4;
          if (this.pt <= 0) { this.phase = 'walk'; this.pt = 1.1; }
        }
      } else if (this.keepsDistance()) {
        const range = this.def.range || 200;
        const keep = range * 0.82;
        // Retreat along the direct player vector rather than reversing the path.
        const [ddx, ddy] = G.U.norm(pl.x - this.x, pl.y - this.y);
        if (dist < keep * 0.75) { vx = -ddx * spd * 0.8; vy = -ddy * spd * 0.8; }
        else if (dist < keep) { vx *= 0.1; vy *= 0.1; animBase = 'Idle'; }
        this.shotCd -= dt;
        if (this.shotCd <= 0 && dist < range) {
          this.shotCd = this.def.shotCd || 2;
          this.special(pl, ddx, ddy);
        }
      }

      // Integrate movement.
      const ox = this.x, oy = this.y;
      this.x += this.kx * dt; this.y += this.ky * dt;
      this.kx *= Math.pow(0.0015, dt); this.ky *= Math.pow(0.0015, dt);
      this.x += vx * dt; this.y += vy * dt;

      if (!this.flying && G.World.collide(this)) {
        // Detect movement substantially smaller than the intended displacement.
        const want = Math.hypot(vx, vy) * dt;
        const got = Math.hypot(this.x - ox, this.y - oy);
        if (want > 0.5 && got < want * 0.35) {
          this.stuckT += dt;
          if (this.stuckT > 0.35 && this.sideT <= 0) {
            this.sideT = 0.7; this.stuckT = 0;
            this.side = Math.random() < 0.5 ? -1 : 1;
          }
        } else this.stuckT = 0;
      }

      // Animation state.
      const moving = Math.abs(vx) + Math.abs(vy) > 2;
      const faceA = this.phase === 'dash' ? Math.atan2(this.dy, this.dx)
                  : moving ? Math.atan2(vy, vx) : Math.atan2(pl.y - this.y, pl.x - this.x);
      this.anim.dir = G.Sprites.dirFromAngle(faceA);
      this.anim.loop(moving ? animBase : 'Idle', moving ? Math.max(0.6, spd / 70) : 1);
      } finally { G.Moves12Bridge?.constrain(this,packFromX,packFromY); }
    }

    // Boss behaviors.
    // Bosses and rift legendaries have four attacks: two close-range
    // options, including stomp plus charge or jump, and two type-based ranged attacks.
    // Alternate chasing and ranged phases so ranged bosses also approach
    // and melee bosses also fire at a distance.
    // Ground markers telegraph every attack. Below half health,
    // enrage increases speed, shortens delays and may chain two attacks.

    bossInit() {
      const T = this.types, has = (...xs) => xs.some(x => T.includes(x));
      const melee = ['slam', G.U.hash(this.dex, 3, 7) < 0.5 ? 'dash' : 'leap'];
      const pref = has('fire', 'ground', 'poison', 'rock', 'grass') ? 'rain'
                 : has('electric', 'psychic', 'dragon', 'ice', 'steel') ? 'beam'
                 : has('fairy', 'ghost', 'water', 'flying') ? 'nova' : 'volley';
      const others = ['rain', 'beam', 'nova', 'volley'].filter(x => x !== pref);
      const ranged = [pref, others[Math.floor(G.U.hash(this.dex, 5, 9) * 3) % 3]];
      const far = this.behavior === 'ranged';
      this.ai = { melee, ranged, farLike: far ? 0.65 : 0.35, mode: far ? 'far' : 'close', modeT: G.U.rand(6, 8),
                  cd: 1.6, cast: null, fury: false, side: Math.random() < 0.5 ? -1 : 1 };
    }

    bossMove(dt, pl, dist, dx, dy, spd) {
      if (!this.ai) this.bossInit();
      const ai = this.ai;
      if (!ai.fury && this.hp < this.maxHp * 0.5) this.enrage();
      const k = ai.fury ? 1.25 : 1;
      if (ai.cast) return this.bossCast(dt, pl);
      ai.modeT -= dt; ai.cd -= dt * k;
      // Always alternate modes, spending7–9seconds at the preferred distance and4–5seconds in the other mode.
      if (ai.modeT <= 0) {
        ai.mode = ai.mode === 'far' ? 'close' : 'far';
        ai.modeT = (ai.mode === 'far') === (ai.farLike > 0.5) ? G.U.rand(7, 9) : G.U.rand(4, 5);
        ai.side = -ai.side;
      }
      let vx = dx * spd * k * 1.1, vy = dy * spd * k * 1.1;
      let [ddx, ddy] = G.U.norm(pl.x - this.x, pl.y - this.y);
      if (ai.mode === 'far') {
        // Exact overlap has no retreat direction; reuse the existing unit patrol side.
        if (!ddx && !ddy) ddx = ai.side;
        if (dist < 170) { vx = -ddx * spd; vy = -ddy * spd; }
        else if (dist < 300) { vx = -ddy * spd * 0.55 * ai.side; vy = ddx * spd * 0.55 * ai.side; }   // Circle the player.
      }
      if (ai.cd <= 0) {
        let id = null;
        if (ai.mode === 'close') {
          const ok = ai.melee.filter(m => m === 'slam' ? dist < 125 : dist < 320);
          // Occasionally fire even while close to the player.
          id = ok.length && Math.random() < 0.8 ? G.U.pick(ok) : dist < 480 ? G.U.pick(ai.ranged) : null;
        } else {
          id = dist < 115 ? 'slam' : dist < 430 ? G.U.pick(ai.ranged) : null;
        }
        if (id) this.bossStart(id, pl);
      }
      return [vx, vy, 'Walk'];
    }

    enrage() {
      this.ai.fury = true;
      this.spd *= 1.15;
      if (!this.judge) G.Spawner.say(G.L('enemy.enraged', this.name), 2.4);
      G.FX.ring(this.x, this.y, this.r, this.r * 5, '#ff4a4a', 0.6, 5);
      G.Camera.kick(0.5);
      G.Audio.sfx('boss');
    }

    bossStart(id, pl) {
      const ai = this.ai, f = ai.fury ? 0.8 : 1, type = this.atkType;
      const col = G.U.TYPE_COLOR[type] || '#ff7a9e';
      const ang = Math.atan2(pl.y - this.y, pl.x - this.x);
      const c = ai.cast = { id, t: 0, wind: 0.6 * f, after: 0.35, ang };
      switch (id) {
        case 'slam':       // Stomp creates a surrounding shockwave.
          c.wind = 0.85 * f;
          G.Hazards.add({ kind: 'zone', x: this.x, y: this.y, r: 96 + this.r, delay: c.wind, dmg: this.attackDamage * 1.3, type, color: col });
          this.anim.play('Charge', { speed: 1.2 });
          break;
        case 'dash':       // Charge in a straight line.
          c.wind = 0.75 * f; c.len = 330; c.dur = 0.32;
          G.Hazards.add({ kind: 'beam', x: this.x, y: this.y, angle: ang, len: c.len + this.r, w: this.r * 2 + 16,
                          delay: c.wind + c.dur, dmg: this.attackDamage * 1.2, type, color: col });
          this.anim.play('Charge', { speed: 1.3 });
          break;
        case 'leap':       // Jump and land at the player position.
          this.jump = { sx: this.x, sy: this.y, tx: pl.x, ty: pl.y, t: -0.5 * f, dur: 0.65 };
          G.Hazards.add({ kind: 'zone', x: pl.x, y: pl.y, r: 82, delay: 0.5 * f + 0.65, dmg: this.attackDamage * 1.25, type, color: col });
          this.anim.play('Charge', { speed: 1.4 });
          ai.cast = null; ai.cd = G.U.rand(1.4, 2) + 0.6;
          break;
        case 'rain': {     // Marked impact zones around the player.
          const n = ai.fury ? 6 : 4;
          for (let i = 0; i < n; i++) {
            const a = i ? Math.random() * 6.2832 : 0, d = i ? G.U.rand(40, 120) : 0;
            G.Hazards.add({ kind: 'zone', x: pl.x + Math.cos(a) * d, y: pl.y + Math.sin(a) * d * 0.8, r: 50,
                            delay: 1.05 + i * 0.12, dmg: this.shotDmg() * 1.15, type, color: col });
          }
          c.wind = 0.5; this.anim.play('Shoot');
          break;
        }
        case 'beam': {     // Fan of beams.
          const n = ai.fury ? 5 : 3, sp = ai.fury ? 0.42 : 0.5;
          for (let i = 0; i < n; i++) {
            G.Hazards.add({ kind: 'beam', x: this.x, y: this.y, angle: ang + (i - (n - 1) / 2) * sp, len: 400, w: 26,
                            delay: 1.0, dmg: this.shotDmg() * 1.2, type, color: col });
          }
          c.wind = 1.0; c.after = 0.25; this.anim.play('Charge', { speed: 1.1 });
          break;
        }
        case 'volley':     // Projectile fan.
        case 'nova':       // Projectile ring.
          c.wind = (id === 'nova' ? 0.7 : 0.5) * f;
          this.anim.play('Charge', { speed: 1.4 });
          G.FX.ring(this.x, this.y, this.r, this.r * 2.4, col, c.wind, 2);
          break;
      }
    }

    bossCast(dt, pl) {
      const ai = this.ai, c = ai.cast;
      c.t += dt;
      if (c.id === 'dash' && c.t >= c.wind) {
        if (!c.go) { c.go = true; this.anim.play('Attack', { speed: 1.6 }); }
        if (c.t >= c.wind + c.dur) return this.bossEnd();
        const sp = c.len / c.dur;
        return [Math.cos(c.ang) * sp, Math.sin(c.ang) * sp, 'Walk'];
      }
      if (c.t >= c.wind && !c.fired) {
        c.fired = true;
        const [ax, ay] = G.U.norm(pl.x - this.x, pl.y - this.y);
        if (c.id === 'volley') this.shoot(ax, ay, 1.1, ai.fury ? 9 : 7, 0.8);
        else if (c.id === 'nova') { const n = ai.fury ? 18 : 14; this.shoot(ax, ay, 6.2832 * (n - 1) / n, n, 0.7); }
        else if (c.id === 'slam') this.anim.play('Attack', { speed: 1.4 });
      }
      if (c.t >= c.wind + c.after) return this.bossEnd();
      return [0, 0, 'Idle'];
    }

    bossEnd() {
      const ai = this.ai;
      ai.cast = null;
      ai.cd = G.U.rand(1.3, 2.0);
      if (ai.fury && Math.random() < 0.35) ai.cd = 0.3;    // Chain another attack.
      return [0, 0, 'Idle'];
    }

    keepsDistance() { return ['ranged', 'fan', 'beamer', 'zoner', 'healer', 'summoner'].includes(this.behavior); }

    get attackDamage() {
      if (G.MegaPassives?.FLAG !== true) return this.dmg;
      return this.dmg * (1 - (G.MegaPassives.enemyControl?.(this)?.weaken || 0));
    }

    shotDmg() { return (this.def.shotDmg || 10) * (this.attackDamage / this.def.dmg); }

    /* Ordinary enemy shot, either single or spread. */
    shoot(ax, ay, spread = 0, n = 1, k = 1) {
      const sp = 190, type = this.atkType;
      const base = Math.atan2(ay, ax);
      for (let i = 0; i < n; i++) {
        const a = base + (n === 1 ? 0 : (i / (n - 1) - 0.5) * spread);
        const shot = G.Projectiles.spawn({
          x: this.x, y: this.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          dmg: this.shotDmg() * k, r: 7, life: 2.4, friendly: false, color: '#ff7a9e', mtype: type,
          vis: G.VFX.forType(type)
        });
        if (G.Coop.isHost) G.Coop.enemyShot(shot, type);
      }
      this.anim.play('Shoot');
      G.FX.ring(this.x, this.y - G.LIFT, 4, 14, '#ff7a9e', 0.2, 2);
    }

    /* Execute a behavior's scheduled action on the host or in solo play. */
    special(pl, dx, dy) {
      const col = G.U.TYPE_COLOR[this.atkType] || '#ff7a9e';
      switch (this.behavior) {
        case 'fan': { const n = this.def.fanN || 5; this.shoot(dx, dy, n === 3 ? 0.6 : 0.9, n, 0.65); break; }
        case 'beamer':
          // Telegraphed beam: show the warning strip on the ground first.
          G.Hazards.add({ kind: 'beam', x: this.x, y: this.y, angle: Math.atan2(dy, dx), len: 360, w: 22,
                          delay: 1.0, dmg: this.shotDmg() * 1.05, type: this.atkType, color: col });
          this.anim.play('Charge', { speed: 1.2 });
          break;
        case 'zoner': {
          const n = G.U.randInt(1, this.def.zones || 3);
          for (let i = 0; i < n; i++) {
            G.Hazards.add({ kind: 'zone', x: pl.x + (i ? G.U.rand(-70, 70) : 0), y: pl.y + (i ? G.U.rand(-55, 55) : 0), r: 44,
                            delay: 1.2, dmg: this.shotDmg() * 0.95, type: this.atkType, color: col });
          }
          this.anim.play('Shoot');
          break;
        }
        case 'healer': this.healAround(); break;
        case 'summoner': this.summon(); break;
        default: this.shoot(dx, dy);
      }
    }

    healAround() {
      // A target can receive only one bounded heal per cooldown, even when
      // several healers overlap. Healers cannot sustain one another.
      const c=G.ENEMY_HEAL;
      let n = 0;
      const targets=G.EnemyMgr.queryCircle(this.x,this.y,c.radius)
        .filter(e=>!e.dead&&!e.boss&&e.behavior!=='healer'&&e.hp<e.maxHp&&!(e.healLockT>0))
        .sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp).slice(0,c.maxTargets);
      for (const e of targets) {
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * c.fraction);
        e.healLockT=c.receiveCooldown;
        G.FX.burst(e.x, e.y - e.bodyH * 0.6, '#7dffb0', 5, 60);
        n++;
      }
      this.anim.play('Charge');
      G.FX.ring(this.x, this.y, 8, c.radius, '#5fe08a', 0.5, 3);
      if (G.Coop.isHost) G.Coop.broadcast(['fxr', Math.round(this.x), Math.round(this.y), c.radius, '#5fe08a']);
      if (n && G.Camera.sees(this.x, this.y, 0)) G.Audio.sfx('heal');
    }

    castShields() {
      const near = G.EnemyMgr.queryCircle(this.x, this.y, 160).filter(e => !e.dead)
        .sort((a, b) => G.U.dist2(a.x, a.y, this.x, this.y) - G.U.dist2(b.x, b.y, this.x, this.y)).slice(0, 6);
      for (const e of near) { e.shield = Math.max(e.shield, e.maxHp * 0.35); e.shieldT = 8; }
      this.anim.play('Charge');
      G.FX.ring(this.x, this.y, 8, 160, '#7fc8ff', 0.5, 3);
      if (G.Coop.isHost) G.Coop.broadcast(['fxr', Math.round(this.x), Math.round(this.y), 160, '#7fc8ff']);
    }

    summon() {
      this.minions = this.minions.filter(m => !m.dead && G.EnemyMgr.get(m.id));
      // Apply a small allowance around the ordinary enemy cap.
      if (this.minions.length >= 4 || G.EnemyMgr.count > G.Spawner.CAP + 15) return;
      const dex = this.def.minion || this.dex;
      const mon = G.DEX_BY[dex];
      const def = { dex, name: mon ? mon.name : '', hp: Math.round(this.def.hp * 0.35), spd: Math.round(this.def.spd * 1.1),
                    dmg: Math.round(this.def.dmg * 0.6), xp: Math.max(1, Math.round(this.def.xp * 0.25)), behavior: 'chase' };
      for (let i = 0; i < 2; i++) {
        const a = Math.random() * 6.2832;
        const m = new Enemy(def, this.x + Math.cos(a) * 30, this.y + Math.sin(a) * 22, this.sc || { hp: 1, spd: 1, dmg: 1 });
        G.EnemyMgr.add(m);
        this.minions.push(m);
        G.FX.burst(m.x, m.y - 8, '#c47bff', 8, 90);
      }
      this.anim.play('Charge');
      G.FX.ring(this.x, this.y, 8, 50, '#c47bff', 0.4, 3);
    }

    startFuse() {
      this.phase = 'fuse'; this.pt = 1.0;
      G.Hazards.add({ kind: 'zone', x: this.x, y: this.y, r: 62, delay: 1.0, dmg: this.attackDamage * 1.4, type: this.atkType, color: '#ff7b3d' });
    }

    startJump(pl) {
      const tx = pl.x, ty = pl.y;
      this.jump = { sx: this.x, sy: this.y, tx, ty, t: -0.45, dur: 0.6 };
      this.anim.play('Charge', { speed: 1.4 });
      G.Hazards.add({ kind: 'zone', x: tx, y: ty, r: 50, delay: 1.05, dmg: this.attackDamage * 1.2, type: this.atkType,
                      color: G.U.TYPE_COLOR[this.atkType] || '#ff7a9e' });
    }

    /* Jump: crouch, travel in an arc and land at the previous target position. */
    updateJump(dt) {
      const j = this.jump;
      j.t += dt;
      if (j.t < 0) { this.anim.loop('Idle'); return; }
      const k = Math.min(1, j.t / j.dur);
      this.x = j.sx + (j.tx - j.sx) * k;
      this.y = j.sy + (j.ty - j.sy) * k;
      this.jumpLift = Math.sin(k * Math.PI) * 46;
      this.anim.dir = G.Sprites.dirFromAngle(Math.atan2(j.ty - j.sy, j.tx - j.sx));
      if (k >= 1) {
        this.jump = null; this.jumpLift = 0;
        if (!this.flying) G.World.collide(this);
        this.anim.play('Attack', { speed: 1.4 });
      }
    }

    /* Called by combat.js on contact to play a hit animation. */
    strike(pl) {
      if (!this.anim.busy()) {
        this.anim.dir = G.Sprites.dirFromAngle(Math.atan2(pl.y - this.y, pl.x - this.x));
        this.anim.play('Attack', { speed: 1.5 });
      }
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
      if (this.visualTerminal || this.visualSuspended) return;
      const alpha = this.dead ? G.U.clamp(this.fade / 0.5, 0, 1) : 1;
      if (alpha <= 0) return;

      const player=G.Game.player;
      if (G.Weather.vignette>0 && player && Math.hypot(this.x-player.x,this.y-player.y)>160) {
        ctx.save();
        this.drawVisuals(ctx,this.x,this.y-(this.jumpLift||0),{alpha,silhouette:true});ctx.restore();return;
      }
      const gold = this.golden || this.behavior === 'thief' || (this.remote && !this.boss && G.Events.golden);
      if ((this.boss || this.shiny || gold) && !this.dead) {
        ctx.save();
        ctx.globalAlpha = (gold && !this.boss ? 0.32 : 0.22) + Math.sin(this.bob * 0.5) * 0.06;
        ctx.fillStyle = this.ai && this.ai.fury ? '#ff4a4a' : this.shiny ? '#9ae6ff' : gold ? '#ffd23f' : '#ffd95e';
        ctx.beginPath(); ctx.ellipse(this.x, this.y, this.r * 1.6, this.r * 0.6, 0, 0, 6.2832); ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      G.Sprites.drawShadow(ctx, this.skin || this.dex, this.x, this.y, this.scale);
      // Hovering artwork is already airborne, so only add a gentle bob.
      // Jumping entities follow their separate arc.
      const lift = (this.flying && !this.boss ? 1 + Math.sin(this.bob) * 1.5 : 0) + (this.jumpLift || 0);
      this.drawVisuals(ctx, this.x, this.y - lift, { flash: this.flash > 0, alpha });
      ctx.restore();

      if (this.dead) return;

      if (this.stunT > 0) {
        const phases = G.Settings.fx < 1 ? [0] : [0, 2.094, 4.188];
        const phase = performance.now() / 1000 * 5;
        const centerY = this.y - lift - this.bodyH - 6;
        for (const offset of phases) {
          const angle = phase + offset;
          G.VFX.draw(ctx, 'star', 'electric', this.x + 9 * Math.cos(angle), centerY + 3 * Math.sin(angle), { alpha, scale: 0.6 });
        }
      }

      // Blue shield bubble.
      if (this.shield > 0 || (this.net && this.net.st & 4)) {
        ctx.save();
        ctx.globalAlpha = 0.35 + Math.sin(this.bob) * 0.08;
        ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = 2;
        ctx.fillStyle = 'rgba(127,200,255,.14)';
        ctx.beginPath(); ctx.ellipse(this.x, this.y - this.bodyH * 0.45, this.r * 1.5, this.bodyH * 0.65, 0, 0, 6.2832);
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }

      if (this.burn > 0 || this.poison > 0 || (this.net && this.net.st & 3)) {
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = this.burn > 0 || (this.net && this.net.st & 1) ? '#ff8a3d' : '#c86bdc';
        ctx.beginPath(); ctx.ellipse(this.x, this.y, this.r * 1.2, this.r * 0.5, 0, 0, 6.2832); ctx.fill();
        ctx.restore();
      }

      // Show support-role icons above enemies so they can be prioritized.
      const SUP = { healer: 'heart', shielder: 'shield', summoner: 'friends' };
      if (SUP[this.behavior]) G.Icons.draw(ctx, SUP[this.behavior], Math.round(this.x - 6), Math.round(this.y - this.bodyH - (this.hp < this.maxHp ? 26 : 18)), 12);

      if (this.boss || this.hp < this.maxHp) {
        const w = this.boss ? 90 : Math.max(22, this.r * 2);
        const y = this.y - this.bodyH - 10;
        ctx.fillStyle = 'rgba(0,0,0,.6)';
        ctx.fillRect(this.x - w / 2, y, w, 3.4);
        ctx.fillStyle = this.boss ? '#ffcb3d' : '#ff5f6d';
        ctx.fillRect(this.x - w / 2, y, w * Math.max(0, this.hp / this.maxHp), 3.4);
      }
    }
  }

  // Enemy manager.

  G.Enemy = Enemy;

  G.EnemyMgr = (() => {
    let list = [];            // Living enemies.
    let corpses = [];         // Falling or fading out.
    const CELL = 52;
    const grid = new Map();

    const byId = new Map();
    function retire(enemies) { for (const e of new Set(enemies)) e.disposeVisuals(); }
    function clear() {
      retire([...list, ...corpses, ...(stashed || [])]);
      list = []; corpses = []; stashed = null; grid.clear(); byId.clear();
    }
    function all() { return list; }
    function add(e) {
      list.push(e);
      byId.set(e.id, e);
      if (G.Coop.isHost) G.Coop.enemyAdded(e);
      return e;
    }
    function get(id) { return byId.get(id); }

    /* Create a local replica of a host-owned enemy. */
    function addRemote(o) {
      if (byId.has(o.id)) return byId.get(o.id);
      const def = { dex: o.dex, hp: o.hp, spd: 0, dmg: o.dmg, xp: 0, behavior: o.beh || 'remote' };
      const e = new Enemy(def, o.x, o.y, { hp: 1, spd: 1, dmg: 1 }, o.boss, { critical: false, replica: true });
      e.id = o.id;
      e.remote = true;
      if (o.shiny) e.makeShiny();
      e.maxHp = o.hp; e.hp = o.hp;
      e.net = { x: o.x, y: o.y, vx: 0, vy: 0, age: 0, dir: 0, anim: 0, st: 0 };
      list.push(e);
      byId.set(e.id, e);
      // 1.15a: a co-op guest with a larger view zoom sees the host's spawns appear in the same edge band.
      G.Spawner.edgeFx(e);
      return e;
    }

    // Rift arena state.
    let stashed = null;

    /* Stash regional-map enemies during the arena encounter. */
    function stash(player) {
      if (player) {
        for (let index = list.length - 1; index >= 0; index--) {
          const enemy = list[index];
          if (!enemy.remote && enemy.dead) recordDeath(index, player);
        }
      }
      const saved = list.filter(e => !e.dead), retained = new Set(saved);
      retire([...(stashed || []), ...corpses, ...list].filter(e => !retained.has(e)));
      stashed = saved;
      for (const e of stashed) e.suspendVisuals();
      for (const e of stashed) byId.delete(e.id);
      list = []; corpses = [];
    }

    /* On return, remove arena enemies and restore the map population, notifying peers. */
    function restore() {
      for (const e of list) { byId.delete(e.id); if (G.Coop.isHost) G.Coop.enemyGone(e, false); }
      const saved = new Set(stashed || []);
      retire([...list, ...corpses].filter(e => !saved.has(e)));
      list = []; corpses = [];
      for (const e of stashed || []) { e.resumeVisuals(); add(e); }
      stashed = null;
    }

    /* Guests discard replicas and wait for refreshed host state. */
    function clearRemote() {
      retire([...list, ...corpses].filter(e => e.remote));
      for (const e of list) if (e.remote) byId.delete(e.id);
      list = list.filter(e => !e.remote);
      corpses = corpses.filter(e => !e.remote);
    }

    /* Remove a replica after the host reports its defeat or departure. */
    function removeRemote(id, died) {
      const e = byId.get(id);
      if (!e) return;
      byId.delete(id);
      if (died) { e.die(); G.Progress.kill(e); }
      const i = list.indexOf(e);
      if (i >= 0) list.splice(i, 1);
      if (died) corpses.push(e);
      else e.disposeVisuals();
    }

    function key(cx, cy) { return cx * 73856093 ^ cy * 19349663; }

    function rebuildGrid() {
      grid.clear();
      for (const e of list) {
        if (e.dead) continue;
        const k = key(Math.floor(e.x / CELL), Math.floor(e.y / CELL));
        let b = grid.get(k);
        if (!b) grid.set(k, b = []);
        b.push(e);
      }
    }

    /* Living enemies whose circles overlap the query circle. */
    function queryCircle(x, y, r) {
      const out = [];
      const c0x = Math.floor((x - r) / CELL) - 1, c1x = Math.floor((x + r) / CELL) + 1;
      const c0y = Math.floor((y - r) / CELL) - 1, c1y = Math.floor((y + r) / CELL) + 1;
      for (let cy = c0y; cy <= c1y; cy++) {
        for (let cx = c0x; cx <= c1x; cx++) {
          const b = grid.get(key(cx, cy));
          if (!b) continue;
          for (const e of b) {
            if (e.dead) continue;
            const rr = r + e.r;
            if (G.U.dist2(x, y, e.x, e.y) <= rr * rr) out.push(e);
          }
        }
      }
      return out;
    }

    function separate(dt) {
      for (const e of list) {
        if (e.dead) continue;
        const cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
        let px = 0, py = 0, n = 0;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const b = grid.get(key(cx + i, cy + j));
            if (!b) continue;
            for (const o of b) {
              if (o === e || o.dead) continue;
              const min = (e.r + o.r) * 0.82;
              const dx = e.x - o.x, dy = e.y - o.y;
              const d2 = dx * dx + dy * dy;
              if (d2 > min * min || d2 < 1e-4) continue;
              const d = Math.sqrt(d2);
              const f = (min - d) / min;
              px += (dx / d) * f; py += (dy / d) * f;
              if (++n > 6) break;
            }
          }
        }
        if (n) {
          const fromX=e.x,fromY=e.y;
          e.x += px * 42 * dt;
          e.y += py * 42 * dt;
          if (!e.flying) G.World.collide(e);
          G.Moves12Bridge?.constrain(e,fromX,fromY);
        }
      }
    }

    /* Nearest living player; fallen players do not attract enemies. */
    function nearestPlayer(players, x, y) {
      let best = null, bd = Infinity;
      for (const p of players) {
        if (p.dead) continue;
        const d = G.U.dist2(x, y, p.x, p.y);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    }

    /* @param players Local player followed by teammates. Run kill and boss statistics are recorded on the first entry. */
    // Seconds an off-screen straggler waits before being moved ahead.
    const LAG_T = 2.5;

    function recordDeath(index, player) {
      const enemy = list[index];
      player.kills++;
      G.RunStats?.kill();
      if (enemy.boss && !enemy.judge) player.bosses++;
      if (G.Eco) G.Eco.onKill(player, enemy);
      G.Progress.kill(enemy);
      corpses.push(enemy);
      list.splice(index, 1);
      byId.delete(enemy.id);
      if (G.Coop.isHost) G.Coop.enemyGone(enemy, true);
    }

    function update(dt, players) {
      if (!Array.isArray(players)) players = [players];
      const pl = players[0];
      // Smoothed velocity for local and remote players.
      for (const p of players) {
        if (p._px != null && dt > 0) {
          const k = Math.min(1, dt * 5);
          p._vx += ((p.x - p._px) / dt - p._vx) * k; p._vy += ((p.y - p._py) / dt - p._vy) * k;
          if (Math.abs(p.x - p._px) > 200 || Math.abs(p.y - p._py) > 200) p._vx = p._vy = 0;    // Teleport detection.
        } else { p._vx = 0; p._vy = 0; }
        p._px = p.x; p._py = p.y;
      }
      rebuildGrid();
      for (const e of list) {
        if (e.remote) e.netUpdate(dt);
        else e.update(dt, nearestPlayer(players, e.x, e.y) || pl);
      }
      if (!G.Coop.active || G.Coop.isHost) separate(dt);
      for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i];
        if (e.remote) continue;
        if (e.dead) {
          recordDeath(i, pl);
          continue;
        }
        const near = nearestPlayer(players, e.x, e.y) || pl;
        // The treasure thief escapes after its capture window expires.
        if (e.behavior === 'thief' && (e.life -= dt) <= 0) {
          G.FX.burst(e.x, e.y - 10, '#ffd23f', 16, 140);
          G.Spawner.say(G.L('enemy.escaped', e.name), 2.4);
          list.splice(i, 1); byId.delete(e.id);
          e.disposeVisuals();
          if (G.Coop.isHost) G.Coop.enemyGone(e, false);
          continue;
        }
        if (e.boss || e.shiny || G.Rift.inArena || G.Moves12Combat?.control(e)) continue;
        // Enemies that remain behind and out of every player's view
        // are repositioned ahead, preventing indefinite empty flight
        // without ever removing a currently visible enemy.
        const d2 = G.U.dist2(e.x, e.y, near.x, near.y);
        // 1.15a: judged against the base 100 % view, so the view zoom does not change relocation.
        const R = G.Camera.baseOuterRadius() + 40;
        const unseen = d2 > R * R && !G.Camera.baseSees(e.x, e.y, 60);
        const sp = Math.hypot(near._vx || 0, near._vy || 0);
        const behind = sp > 40 && ((e.x - near.x) * near._vx + (e.y - near.y) * near._vy) < -0.2 * Math.sqrt(d2) * sp;
        if (unseen && behind) e.lagT += dt;
        else if (!unseen) e.lagT = 0;
        if ((unseen && e.lagT > LAG_T) || d2 > 1400 * 1400) {
          e.lagT = 0;
          if (!G.Spawner.ahead(e, near)) { list.splice(i, 1); byId.delete(e.id); e.disposeVisuals(); if (G.Coop.isHost) G.Coop.enemyGone(e, false); }
        }
      }
      for (let i = corpses.length - 1; i >= 0; i--) {
        if (corpses[i].remote) corpses[i].netUpdate(dt); else corpses[i].update(dt, pl);
        if (corpses[i].fade <= 0) { corpses[i].disposeVisuals(); corpses.splice(i, 1); }
      }
      if (corpses.length > 120) retire(corpses.splice(0, corpses.length - 120));
    }

    /* Return drawables for shared Y-sorted scene rendering. */
    function drawables(cam) {
      const out = [];
      for (const e of corpses) if (cam.sees(G.Coop?.renderPose?.(e)?.x ?? e.x, G.Coop?.renderPose?.(e)?.y ?? e.y, 80)) out.push(e);
      for (const e of list) if (cam.sees(G.Coop?.renderPose?.(e)?.x ?? e.x, G.Coop?.renderPose?.(e)?.y ?? e.y, 80)) out.push(e);
      return out;
    }

    function bossAlive() { return list.some(e => e.boss && !e.dead); }
    function shinies() { return list.filter(e => e.shiny && !e.dead); }

    return { captureSolo() { return {list,corpses,stashed,nextId}; },
      restoreSolo(s) {
        clear(); ({list,corpses,stashed,nextId}=s);
        for (const e of [...list,...corpses,...(stashed||[])]) byId.set(e.id,e);
        rebuildGrid();
      },  duelCheckpoint(s) { if (s) { clear(); ({ list, corpses, stashed, nextId } = s); for (const e of [...list, ...corpses]) byId.set(e.id, e); rebuildGrid(); } return { list, corpses, stashed, nextId }; }, clear, all, add, get, addRemote, removeRemote, stash, restore, clearRemote, update, drawables, queryCircle, rebuildGrid, bossAlive, shinies, nearestPlayer,
             get count() { return list.filter(e => !e.crowd).length; } };
  })();
})();
