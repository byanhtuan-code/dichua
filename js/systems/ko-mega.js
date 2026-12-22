/* KO-driven temporary Mega (solo only, behind G.KO_MEGA.enabled). Run-only state: never written to the save, a request or
 * run history. Every counted KO (the single `pl.kills++` in the enemy death loop; this module reads the change of `pl.kills` once per tick, enemy.js is untouched) fills a meter; at G.KO_MEGA.koToFill the owned
 * Mega form of the run's partner starts by itself (no button) for G.KO_MEGA.durationS of run time, then the buff is removed
 * and the meter refills from zero. The buff is reversible: it rides the player's buffs group through refreshStats, never
 * G.Mega.activatePlayer / G.MegaSequence (those own the claim chain and a pausing scene). Co-op, Mega mode, daily, event, duel
 * and training runs stay idle. The permanent Mega time (G.Mega.soloAt) ends the temporary form for good. */
G.KoMega = (() => {
  const BUFF = 'koMega';
  const fresh = () => ({ epoch: null, player: null, phase: 'idle', charge: 0, kills: 0, form: null, formDex: null, dex: null,
    endT: 0, anim: null, activations: 0, done: false });
  let s = fresh();
  const cfg = () => G.KO_MEGA;
  const has = m => !!(G.SPRITE_FORMS && G.SPRITE_FORMS[m.key]) && !!G.DEX_BY[m.dex];

  // Same exclusions as the signature gates (mega-signatures.js committed): only an ordinary solo run qualifies.
  function eligible(pl) {
    const game = G.Game;
    return !!(cfg()?.enabled && game && pl && game.player === pl && game.state === 'playing' && game.training === false &&
      !game.daily && !game.event && !game.duel && !G.Coop?.active && !G.MegaMode?.isPlayer?.(pl) && !pl.dead && !pl.remote &&
      !pl.visualDisposed);
  }
  // The owned Mega form of the current partner, proven by the original-run authority (read only, resolved once per dex).
  function choice(pl) {
    const authority = pl._c8RunAuthority;
    if (!authority || !G.Mega?.validateSoloAuthority?.(pl, authority)) return null;
    return G.PLAYER_MEGAS.find(m => m.dex === pl.dex && authority.owned.includes(m.dex) && has(m)) || null;
  }
  function sync(pl) {
    if (s.player !== pl || s.epoch !== G.Game?.runEpoch) { s = fresh(); s.player = pl; s.epoch = G.Game?.runEpoch ?? null; s.kills = pl.kills || 0; }
  }
  const runTime = () => G.Game?.st?.time ?? 0;

  function activate(pl, time) {
    const m = s.form, c = cfg(), b = c.buff;
    const ratio = pl.maxHp > 0 ? pl.hp / pl.maxHp : 1;
    const scale = G.Mega.visualScale(pl, true);
    const shiny = G.Mega.megaStyle(m.key) === 'shiny' && !!G.SPRITE_FORMS[m.key].sh;
    const anim = pl.makeVisualAnimator(m.key, scale, shiny);
    if (pl.anim) pl.anim.dispose();
    pl.anim = anim; s.anim = anim;
    pl.bodyH = G.Sprites.bodyHeight(m.key, scale);
    pl.playerMega = { dex: m.dex, key: m.key, at: time, kind: 'ko' };
    // Reversible buff: max HP and a small damage bonus; speed only when the config asks for it.
    const stats = { dmg: b.attack - 1, hpPct: b.hp - 1 };
    if (b.speed !== 1) stats.spd = b.speed - 1;
    pl.setBuff(BUFF, stats);
    pl.hp = Math.max(1, Math.min(pl.maxHp, ratio * pl.maxHp));   // HP scales proportionally: no free heal.
    G.Sprites.preload([m.key], 8000, shiny);
    s.phase = 'active'; s.endT = time + c.durationS; s.dex = pl.dex; s.activations++;
    G.KoMegaFx?.start(pl, s.activations === 1, m);
  }

  function revert(pl, { quiet = false, final = false } = {}) {
    if (s.phase !== 'active') return;
    const ratio = pl.maxHp > 0 ? pl.hp / pl.maxHp : 1;
    pl.setBuff(BUFF, null);
    if (!pl.dead) pl.hp = Math.max(1, Math.min(pl.maxHp, ratio * pl.maxHp));   // Never kills, never heals.
    if (pl.playerMega?.kind === 'ko') delete pl.playerMega;
    if (G.MegaPassives?.FLAG === true) G.MegaPassives.stop(pl);
    // Rebuild the normal look only while the Mega look is still the player's own (an evolution may have replaced it).
    if (pl.anim === s.anim && !pl.visualDisposed) {
      const scale = G.Mega.visualScale(pl, false);
      const anim = pl.makeVisualAnimator(pl.dex, scale, pl.shiny);
      pl.anim.dispose(); pl.anim = anim;
      pl.bodyH = G.Sprites.bodyHeight(pl.dex, scale);
    }
    s.anim = null; s.charge = 0; s.phase = final ? 'idle' : 'filling';
    if (!quiet && !final) G.Spawner?.say(G.L('kmega.end'), 2.4);
  }

  /* Per tick after the run clock advanced (game.js). */
  function update(pl, time) {
    if (!cfg()?.enabled) { if (s.phase === 'active' && s.player) revert(s.player, { quiet: true, final: true }); return; }
    sync(pl);
    if (!eligible(pl)) { if (s.phase === 'active') revert(pl, { quiet: true, final: true }); s.phase = 'idle'; s.kills = pl.kills || 0; return; }
    // KOs since the last tick (solo only, where pl.kills is the host-side count of real deaths). Outside "filling" they are dropped.
    const dk = pl.kills - s.kills; s.kills = pl.kills;
    if (s.done) return;
    if (time >= G.Mega.soloAt) {   // The permanent Mega owns the run from here on.
      if (s.phase === 'active') revert(pl, { quiet: true, final: true });
      s.phase = 'idle'; s.done = true; return;
    }
    if (s.phase === 'idle' || (s.phase === 'filling' && s.formDex !== pl.dex)) {
      s.form = choice(pl); s.formDex = pl.dex;
      s.phase = s.form ? 'filling' : 'idle';
    }
    if (s.phase === 'filling' && dk > 0) s.charge = Math.min(cfg().koToFill, s.charge + dk);   // Surplus on the filling tick is dropped.
    if (s.phase === 'filling' && s.charge >= cfg().koToFill && !pl.evolving) activate(pl, time);
    else if (s.phase === 'active' && time >= s.endT) revert(pl);
  }

  function reset() { if (s.phase === 'active' && s.player) revert(s.player, { quiet: true, final: true }); s = fresh(); }
  // The meter is shown only while the temporary Mega can run in this run.
  function view(pl) {
    if (!pl || s.player !== pl || s.epoch !== G.Game?.runEpoch || !cfg()?.enabled || s.done || !eligible(pl)) return null;
    if (s.phase === 'filling') return { phase: 'filling', pct: Math.min(100, Math.floor(100 * s.charge / cfg().koToFill)) };
    if (s.phase === 'active') {
      const left = Math.max(0, s.endT - runTime());
      return { phase: 'active', pct: Math.min(100, Math.round(100 * left / cfg().durationS)), left: Math.ceil(left) };
    }
    return null;
  }
  const isActive = pl => s.phase === 'active' && s.player === pl && pl?.playerMega?.kind === 'ko' && cfg()?.enabled === true;

  // Solo run saves: only the meter travels. An active temporary form defers the checkpoint (js/game.js captureSolo), so a
  // restored run never carries the reversible buff without its owner; the form is resolved again on the next tick.
  function captureSoloState() { return { charge: s.charge, activations: s.activations, done: s.done }; }
  function restoreSoloState(saved, pl) {
    s = fresh(); s.player = pl; s.epoch = G.Game?.runEpoch ?? null; s.kills = pl.kills || 0;
    s.charge = saved.charge; s.activations = saved.activations; s.done = saved.done;
  }
  return { captureSolo: captureSoloState, restoreSolo(saved) { restoreSoloState(saved, G.Game.player); }, update, reset, view, isActive, eligible,
    get phase() { return s.phase; }, get charge() { return s.charge; }, get activations() { return s.activations; } };
})();
