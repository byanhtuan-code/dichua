/* Single native seam: Judgment delegates only when the source flag was explicitly enabled. */
G.BossFinal = (() => {
  const listeners = new Set();
  function onKO(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function bind(native) {
    if (G.BOSS_FINAL?.on !== true) return native;
    let fight = null, target = null, back = null, player = null, result = null, claimed = false, previousSafe = null;
    const owned = new Set();
    function clearHazards() {
      const all = G.Hazards.all;
      for (let i = all.length - 1; i >= 0; i--) if (owned.has(all[i])) all.splice(i, 1);
      owned.clear();
    }
    function leave(reason) {
      if (!fight || !back) return;
      fight.stop(reason); clearHazards();
      if (target) { target.closed = true; G.EnemyMgr.removeRemote(target.id, false); }
      target = null;
      G.EnemyMgr.rebuildGrid();
      G.World.setArena(null);
      if (back) {
        G.World.setBiome(back.biome, true);
        if (player) { player.x = back.x; player.y = back.y; }
      }
      back = null;
      G.Projectiles.clear(); G.Combat.clearFields(); G.Pickups.clear();
      // Stashed enemies are restored without death, kill counters or grants.
      G.EnemyMgr.restore();
      if (player) { G.Camera.x = player.x; G.Camera.y = player.y; }
    }
    function reset() {
      const hadArena = !!back;
      leave('reset');
      // Native startRun already clears enemies before Judgment.reset; do not reintroduce the old stash.
      if (hadArena) G.EnemyMgr.clear();
      fight = null; target = null; player = null; result = null; claimed = false; previousSafe = null;
      native.reset();
    }
    function finish(outcome) {
      if (!fight || result) return;
      result = outcome;
      leave(outcome);
      if (outcome === 'victory') {
        const s = fight.snapshot(), event = Object.freeze({ event: 'boss:ko', region: s.region, dex: s.dex,
          kind: 'region-final', reward: null });
        for (const fn of [...listeners]) {
          try { fn(event); } catch (_) { /* A notification cannot prevent cleanup. */ }
        }
        // T040 (owner OK 24.11): the victory ends the ordinary solo run; the server proof may grant the regional win mark.
        try { G.RegionFinalNet?.victory(s); } catch (_) { /* The proof never blocks the run end. */ }
        G.Game.finaleWon?.();
      }
    }
    function enter(pl) {
      const t = G.BOSS_FINAL.tune, ts = G.World.TS;
      const region = G.World.region;
      const tx = t.arenaTile, ty = t.arenaTile;
      back = { x: pl.x, y: pl.y, biome: G.World.biome };
      player = pl; claimed = true;
      const center = { x: tx * ts + ts / 2, y: ty * ts + ts / 2 };
      fight = G.BossEncounter122.create(region, center);
      G.Rift.reset(); G.EnemyMgr.stash();
      G.Projectiles.clear(); G.Combat.clearFields(); G.Hazards.clear(); G.Pickups.clear();
      G.Events.reset(); G.Weather.clear();
      // A local clear theme keeps all movement routes open without mutating the shared theme.
      G.World.setArena({ tx, ty, r: t.tileRadius, th: null, type: 'normal' });
      G.World.arena.th = { ...G.World.arena.th, pillars: 0, pools: 0, props: {}, clear: t.tileRadius };
      pl.x = center.x + t.entryX; pl.y = center.y + t.entryY;
      previousSafe = { x: pl.x, y: pl.y };
      G.Camera.x = pl.x; G.Camera.y = pl.y;
      const s = fight.snapshot();
      class FinaleTarget extends G.Enemy {
        update(dt) {
          if (G.Game.player === player && player.dead && !result) { finish('defeat'); return; }
          if (!this.closed) { this.anim.update(dt); this.bob += dt; this.flash = Math.max(0, this.flash - dt); }
        }
        hurt(n, color) {
          if (this.closed || result || !Number.isFinite(n) || n <= 0) return;
          const before = fight.snapshot().phase;
          fight.damage(n); this.hp = Math.max(1, fight.snapshot().hp); this.flash = 0.09;
          // T040: each newly crossed phase threshold is reported live, so the server stamps it on its own clock.
          for (let p = before + 1; p <= fight.snapshot().phase; p++) G.RegionFinalNet?.phase(p);
          if (!G.Settings?.get('calm')) this.showHurt(n, color);
          if (fight.snapshot().state === 'victory') finish('victory');
        }
        // Never mark the entity dead: native EnemyMgr death accounting must not run.
        die() { if (!this.closed) this.hurt(t.hp); }
        applySlow() {}
        applyBurn() {}
        applyPoison() {}
      }
      target = new FinaleTarget({ dex: s.dex, hp: t.hp, spd: 0, dmg: t.contactDamage, xp: 0, behavior: 'region-final' },
        s.boss.x, s.boss.y, { hp: 1, spd: 1, dmg: 1 }, true);
      target.judge = true; target.maxHp = t.hp; target.hp = t.hp; target.r = t.bodyRadius;
      G.EnemyMgr.add(target); G.EnemyMgr.rebuildGrid();
      G.Sprites.preload([s.dex]);
      G.RegionFinalNet?.boss();   // T040: the server marks the boss phase of an opened solo run (no-op when not opened)
      G.RunClearNet?.boss(G.Game.runEpoch);
    }
    function update(dt, pl, time) {
      if (G.BOSS_FINAL.on !== true) {
        if (fight && !result) { result = 'disabled'; leave('disabled'); }
        // All public projections must return to native ownership, including its cinematic.
        fight = null; target = null; player = null; previousSafe = null;
        return native.update(dt, pl, time);
      }
      if (fight) {
        if (result) return;
        if (G.Game.player !== player || pl !== player || !pl || pl.dead) { finish('defeat'); return; }
        const correction = fight.constrain(pl, previousSafe);
        if (correction) { Object.assign(pl, correction); previousSafe = correction; }
        for (const shape of fight.tick(dt, pl)) owned.add(G.Hazards.add(shape));
        return;
      }
      // T040: ordinary solo only (spec Q4); duel, training, Mega mode and extraction keep native Judgment too. Dual-flag contract
      // (spec): the finale engages only when the server mark is on as well (/api/config regionFinalMark); client ON with server
      // OFF keeps native Judgment and the native run end, exactly as with the client flag off.
      if (claimed || native.active || G.Cloud?.regionFinalMark !== true || G.Coop.active || G.Game.daily || G.Game.event || G.EventMode?.active ||
          G.Game.duel || G.Game.training || G.Game.localExtractionActive || G.MegaMode?.isPlayer?.(pl) ||
          !G.BOSS_FINAL.regions.includes(G.World.region) || !G.BOSS_FINAL.bosses[G.World.region]) return native.update(dt, pl, time);
      if (Number.isFinite(time) && time >= native.AT && pl && !pl.dead && !G.Rift.inArena &&
          !G.Events.current && G.Game.state === 'playing' && !pl.evolving) { enter(pl); return; }
      // Eligible finales preserve native DPS sampling before the deadline, and wait on pending exclusions.
      if (time < native.AT) return native.update(dt, pl, time);
    }
    const api = Object.create(native);
    Object.defineProperties(api, {
      active: { get: () => !!fight && !result || native.active },
      cinematic: { get: () => !fight && native.cinematic },
      music: { get: () => fight && !result ? 'boss' : native.music },
      bossState: { get: () => fight ? { ...fight.snapshot(), result } : null }
    });
    Object.assign(api, {
      reset, update,
      drawable() { return fight && !result ? { y: fight.snapshot().center.y - G.BOSS_FINAL.tune.radius,
        draw: ctx => G.BossView122.draw(ctx, fight) } : native.drawable(); },
      drawOverlay(ctx, w, h) { if (fight) G.BossView122.hud(ctx, w, fight, result); else native.drawOverlay(ctx, w, h); },
      drawAir(ctx) { if (!fight) native.drawAir(ctx); },
      summary: () => native.summary()
    });
    return api;
  }
  return { bind, onKO };
})();
