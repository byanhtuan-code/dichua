/* Main game loop and screen flow. The first session selects a partner, then the menu leads to runs and results. States include ui, playing, levelup, paused and over. In cooperative play the host owns enemies, drops and XP; choices leave the world running and nearby allies can revive a fallen partner. See net/coop.js. */
G.Game = (() => {
  let cv, ctx, dpr = 1, w = 0, h = 0;
  let state = 'ui';
  let time = 0, last = 0, pendingLevels = 0;
  let pl = null;
  let extractionLocal = null;   // Extraction lease (S1b): null for every ordinary run; the hooks below are inert while it is null
  const nativeCoopHurt = new WeakMap();
  const nativeCoopUi = new WeakMap();
  let caught = [];          // Shiny variants collected during this run.
  let biome = -1;
  let soloEvKey = null;
  let runRegion = null,regionLevel=0,coopHistoryRegion=null;

  const st = { get time() { return time; } };
  const MIN_BOARD_S = 10;    // Shortest run sent to a leaderboard (1.15a).
  const RUN_MAX_S = 3600;    // Longest ordinary run the board accepts (server/plausible.js MAX_TIME_S; a test keeps them in line).

  // Startup.

  function init() {
    cv = document.getElementById('game');
    ctx = cv.getContext('2d');
    resize();
    addEventListener('resize', resize);
    // Dynamic viewport CSS can settle without another window resize callback.
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
      if (cv.clientWidth !== w || cv.clientHeight !== h) resize();
    }).observe(cv);
    addEventListener('orientationchange', checkOrientation);
    screen.orientation?.addEventListener?.('change', checkOrientation);
    G.Touch.init(cv);
    // Switching apps or rotating a touch screen to portrait pauses the run.
    document.addEventListener('visibilitychange', () => {
      syncPause(document.hidden ? 'hidden' : 'visible');
      if (document.hidden) autoPause(true);
    });
    G.RunUI.wirePause(resumePause, quitRun);
    G.Settings.on(k => { if (k === 'battery') resize(); });
    initViewZoom();
    Backdrop.init();
    last = performance.now();
    requestAnimationFrame(loop);
  }

  /* 1.15a view zoom: the saved setting applies at once; a change during a run eases in. The mouse wheel over the game
     canvas steps it during a run only; windows, menus and the pause screen keep their own wheel scrolling. */
  function initViewZoom() {
    G.Camera.setZoom(G.Settings.get('viewZoom') / 100, true);
    G.Settings.on((k, v) => { if (k === 'viewZoom') G.Camera.setZoom(v / 100, state !== 'playing'); });
    let acc = 0, nextAt = 0;
    cv.addEventListener('wheel', e => {
      if (state !== 'playing' || !pl) return;
      e.preventDefault();
      // One step per wheel notch; touchpads send many small deltas, which add up to a notch.
      acc += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      const now = performance.now();
      if (Math.abs(acc) < 50 || now < nextAt) return;
      const steps = G.Settings.VIEW_ZOOMS, i = steps.indexOf(G.Settings.get('viewZoom'));
      const j = G.U.clamp(i + (acc > 0 ? 1 : -1), 0, steps.length - 1);
      acc = 0; nextAt = now + 120;
      if (j === i) return;
      G.Settings.set('viewZoom', steps[j]);
      G.UI.toast(G.L('set.viewZoomNow', steps[j]), 1200);
    }, { passive: false });
  }

  function resize() {
    // Limit the internal pixel ratio to 1.5; rendering every physical pixel
    // costs much more on high-density screens without improving pixel art.
    // Battery saver renders at three quarters of the usual resolution.
    dpr = Math.min(1.5, window.devicePixelRatio || 1) * (G.Settings.get('battery') ? 0.75 : 1);
    w = cv.clientWidth; h = cv.clientHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    G.Camera.resize(w, h, dpr);
    checkOrientation();
  }

  /* Portrait touch screens show a rotation prompt and pause. */
  function checkOrientation() {
    const portrait = window.PT_CHECK_ORIENTATION();
    const el = document.getElementById('rotate');
    if (!el) return;
    // Keep the legacy hidden contract when an existing browser reuses old CSS.
    el.classList.toggle('hidden', !portrait);
    if (portrait && !document.getElementById('rotate-ico').innerHTML) document.getElementById('rotate-ico').innerHTML = G.Icons.html('phone', 48);
    if (portrait) autoPause();
    // Cho phep choi ca doc lan ngang
  }

  const syncPause = (source = 'game') => {
    if (endlessRun) G.Endless.syncPause(source);
    G.RunClearNet?.pause(runEpoch, state === 'paused');
  };

  /* Automatic pause applies to solo play; other cooperative players continue. */
  function autoPause(fromHide = false) {
    if (extractionLocal) { extractionLocal.onSuspend("hidden-or-pause"); return; }
    G.Touch.reset();
    if (state === 'megaevolution') {
      state = 'paused';
      syncPause();
      if (!G.MegaSequence?.suspend(pl, 'external-pause')) G.MegaSequence?.cancel(pl, 'external-pause');
      G.RunUI.showPause(); return;
    }
    if (state === 'playing' && !G.Coop.active && !duelRun) { state = 'paused'; if (!fromHide) syncPause(); else G.RunClearNet?.pause(runEpoch, true); G.RunUI.showPause(); }
  }

  /* Toggle pause with Esc, P or the touch pause button. */
  let holdBy = [];                   // Cooperative players currently choosing a fusion; simulation waits.

  function togglePause() {
    if (extractionLocal) { extractionLocal.onSuspend("pause"); return; }
    if (megaPause) { autoPause(); return; }
    if (window.PT_CHECK_ORIENTATION()) { autoPause(); return; }
    // A local pause menu does not stop the cooperative simulation or a duel (owner, 03.11: the opponent's clock and
    // the match result must not wait for a paused survivor).
    if (G.Coop.active || duelRun) {
      if (state !== 'playing') return;
      if (G.UI.isOpen('scr-pause')) G.UI.hide('scr-pause');
      else { G.RunUI.showPause(G.Coop.active); G.Audio.sfx('pause'); }
      return;
    }
    if (state === 'playing') { state = 'paused'; syncPause(); G.RunUI.showPause(); G.Audio.sfx('pause'); }
    else if (state === 'paused') resumePause();
  }

  // Native Resume returns a suspended Mega scene atomically, never bypassing its Continue.
  function resumePause() {
    if (window.PT_CHECK_ORIENTATION() || document.hidden || G.SettingsUI?.isOpen) return;
    if (G.MegaSequence?.hasSuspension(pl)) {
      if (state !== 'paused') return;
      state = 'playing';
      if (!G.MegaSequence.resumePaused(pl)) { if (state === 'playing') state = 'paused'; if (state === 'paused') G.RunUI.showPause(); return; }
    } else state = 'playing';
    syncPause();
    G.UI.hideAll();
  }

  /* 1.4: M or a tap on the minimap opens the full map. A solo run pauses; a co-op run or a duel keeps going. */
  function toggleMap() {
    if (megaPause) return;
    if (G.HudMap.open) {
      G.HudMap.closeBig();
      if (state === 'paused' && mapPaused) { state = 'playing'; syncPause(); }
      mapPaused = false;
      return;
    }
    if (state !== 'playing' || !pl || !G.Settings.get('minimap')) return;
    if (!G.Coop.active && !duelRun) { state = 'paused'; syncPause(); mapPaused = true; }
    G.Audio.sfx('pause');
    G.HudMap.openBig();
  }
  let mapPaused = false;

  // Run lifecycle.

  /* @param coop Group session descriptor: seed, host and members.
     @param opts.daily 1.3 daily challenge {config, ranked}: the day's region, partner and seed, with no Lab or partner upgrades. */
  let dailyRun = null, eventRun = null, duelRun = null, c8Run = null, c8Session = null;
  // T036 Endless run {ranked, attemptId, partner} (js/systems/endless.js) and its reward-gate generation (G.DuelRewards).
  let endlessRun = null, endlessGate = 0;
  // Wall-clock moment the open duel level-up cards were shown; they close by themselves after G.Coop.PICK_MS (owner, 03.11).
  let duelPickAt = 0;
  let runEpoch = 0, failedDuel = false, trainingRun = false;
  function abortDuel(epoch, rewardGeneration) {
    if (epoch !== runEpoch) return;
    // Detach first: cleanup/render callbacks may throw, but this run can never settle as ordinary solo.
    failedDuel = true; state = 'over'; duelRun = null; pendingLevels = 0;
    if (G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) G.MovesUI?.dropRun?.();
    const retired = pl; G.Mega?.retireSoloAuthority?.(retired?._c8RunAuthority); pl = null;
    try { G.DuelRewards?.end(rewardGeneration); } finally {
      try { retired?.disposeVisuals(); } catch (error) { console.error('[Duel] failed visual cleanup', error); }
    }
  }
  function startRun(coop = null, opts = {}) {
    if (extractionLocal) throw Error("ORDINARY_RUN_DURING_EXTRACTION");
    if (G.SoloRun?.interceptStart(coop, opts)) return;
    if (opts.megaMode && !G.MegaMode) throw Error('Mega mode is unavailable');
    const megaMode = G.MegaMode?.admission(coop, opts);
    G.Mega?.retireSoloAuthority?.(pl?._c8RunAuthority);
    const epoch = ++runEpoch;
    G.MegaRegionClient?.captureRun?.(epoch);   // Mega A2: ownership and levels of this run, fixed at its start.
    G.MegaSequence?.cancel(null, 'run-start');
    trainingRun = !!opts.training;
    let attemptedDuel = !!(duelRun || opts.duel), rewardGeneration;
    try {
    if (duelRun) abortDuel(epoch, G.DuelRewards?.generation);
    if (epoch !== runEpoch) return;
    G.DuelRewards?.end();
    failedDuel = false;
    if (coop && coop.host === G.Net.uid && coop.members.length > G.Net.playerLimit()) throw new Error(G.L('coop.mobileLimit'));
    const previousPlayer = pl;
    const previousRetired = state === 'over' || state === 'ui';
    holdBy = []; awayBy = null; bondDeferred = false;
    const save = G.DB.save;
    dailyRun = !coop && opts.daily && G.DEX_BY[opts.daily.config.partner] ? opts.daily : null;
    if (dailyRun?.c8Claim) {
      const issued = G.C8MegaClaims.dailyRun(dailyRun.c8Claim);
      if (!issued) throw Error('Daily claim token is not active');
      dailyRun = issued; // Server seed/partner/region/config replace caller presentation data.
    }
    // Halloween event run {ranked, runId, seed, region} (js/systems/event-mode.js): Daily terms with the player's own partner.
    eventRun = !coop && !dailyRun && opts.event ? opts.event : null;
    // T036 Endless run (flag endless145): the player's own owned partner, its own waves; no Judgment, no finale, no rewards.
    endlessRun = !coop && !dailyRun && !eventRun && opts.endless && G.Endless?.enabled() ? opts.endless : null;
    if (endlessRun && !G.DB.owns(endlessRun.partner)) { endlessRun = null; throw Error('Endless partner is not owned'); }
    // Duel v1 run {matchId, seed, region, partner} (js/net/duel.js): equal terms, its own map seed and starter.
    duelRun = !coop && !dailyRun && !eventRun && !endlessRun && opts.duel ? opts.duel : null;
    // D-1 (owner, 01.11): a duel must not turn into ordinary loot or meta progress. The reward surface is gated for the
    // whole run; the in-match resources (run gold, counters, level) stay untouched.
    attemptedDuel = !!duelRun;
    if (duelRun && G.DuelRewards) { G.DuelRewards.begin(); rewardGeneration = G.DuelRewards.generation; }
    // T036 (spec Q3): an Endless run credits no resources and no ordinary-mode progress; the same reviewed gate as a duel.
    if (endlessRun && G.DuelRewards) { G.DuelRewards.begin(); endlessGate = G.DuelRewards.generation; }
    const daily = dailyRun && dailyRun.config, equal = !!(daily || eventRun || duelRun);
    const mon = G.DEX_BY[megaMode ? megaMode.dex : daily ? daily.partner : duelRun ? duelRun.partner : endlessRun ? endlessRun.partner : save.partner];
    // A daily challenge or event run is the same for everyone: no Lab perks.
    const perks = G.Upgrades.perks(equal ? {} : G.Eco.lab(save));

    G.UI.hideAll();
    G.UI.chrome(false);
    G.FX.clear();
    G.FXStage3?.preload();
    G.Projectiles.clear();
    G.Combat.clearFields();
    G.EnemyMgr.clear();
    G.Pickups.clear();
    G.Eggs.begin();
    soloEvKey=G.IvEv?.on() && !coop ? 's:' + Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join('') : null;
    runRegion=coop?null:daily?daily.region:eventRun?eventRun.region:duelRun?duelRun.region:G.Regions.ensure(save).selected;
    c8Run = dailyRun?.c8Claim || null;
    c8Session = coop ? G.CoopUIRender?.session() : null;
    // Keep the co-op world unchanged; history uses the validated room region captured at this run's start.
    const historyRoomRegion = opts.coopResume ? opts.coopHistoryRegion : c8Session?.room?.region;
    coopHistoryRegion = coop && Object.hasOwn(G.Regions.BY || {}, historyRoomRegion) ? historyRoomRegion : null;
    if (coop?.megaBinding) {
      const token = G.C8MegaClaims.current, binding = coop.megaBinding;
      const mode = coop.host === G.Net.uid ? 'coop-host' : 'coop-member';
      if (!G.C8MegaClaims.active(token) || token.record.mode !== mode || token.record.room !== binding.room ||
          token.record.runId !== binding.run || token.record.admission?.state !== 'admitted') throw Error('Native co-op claim token is not active');
      c8Run = token; // Provider persisted and admitted this exact native run before Flow.
    } else if (!megaMode && !duelRun && !coop && !c8Run) G.C8MegaClaims.beginReady({ mode: !daily && !eventRun && !endlessRun && !opts.training ? 'ordinary-solo' : 'unsupported', region: runRegion }).then(token => { if (epoch === runEpoch && token && G.C8MegaClaims.current === token) c8Run = token; });
    G.Spawner.reset(runRegion);
    G.Rift.reset();
    G.Judgment.reset();
    G.Events.reset();
    G.Weather.reset();
    G.Path.clear();
    G.Hazards.clear();
    regionLevel=0;
    G.World.reset(coop ? coop.seed : daily ? daily.seed : eventRun ? eventRun.seed : duelRun ? duelRun.seed : Math.floor(Math.random() * 1e6),runRegion);
    biome=runRegion?G.Tiles.REGION_BIOMES[runRegion]:0;
    G.World.setBiome(biome, true);
    time = 0; pendingLevels = 0;
    G.World.setRegionTime(time);
    runReal = performance.now(); tampered = false;

    pl = new G.Player(mon, perks, !megaMode && !daily && !duelRun && !!save.partnerShiny && G.DB.ownsShiny(mon.dex), { critical: true });
    // Fusion skin: pinned at run admission for the local hero only, where a shiny partner may show (visual, no stat change).
    if (!megaMode && !daily && !duelRun) G.SCLook?.pin(pl);
    G.Eco.resetRunCounters(pl);
    // 1.6: partner stars (+3% damage and max HP each) in their own stats group; 1.15: species upgrades of the partner
    // in the species group. The daily challenge and the event run are the same for all: both groups stay empty, like the Lab.
    if (!equal) {
      pl.mods.species = G.SpeciesUpgrades ? G.SpeciesUpgrades.perks(G.DB.speciesOf(mon.dex)).species : {};
      pl.mods.partner = G.Stars.mods(save, mon.dex); Object.assign(pl.mods, G.IvEv ? G.IvEv.groups(save, mon.dex) : {}); pl.refreshStats(); pl.hp = pl.maxHp;
    }
    if (megaMode) G.MegaMode.start(pl, megaMode);
    G.RunStats.reset();
    G.Ping.send('start', { r: runRegion || (coop ? 'coop' : ''), p: mon.dex }, speedK === 1);
    choiceQ.length = 0; openItem = null; openBond = null;
    G.Balls.reset();
    G.Mega.reset();
    G.KoMega?.reset(); G.KoMegaFx?.reset();
    G.MapObj.reset(pl);
    if (eventRun && G.EventMode) G.EventMode.begin(eventRun, pl);
    if (endlessRun && G.Endless) G.Endless.begin(endlessRun, pl);
    banked = { t1: 0, t10: 0 };
    caught = [];
    // Restore fixed move-slot bindings from save.pbind[dex].
    // addMove applies these bindings before any new move is learned.
    if (!daily && !duelRun) (save.pbind && save.pbind[mon.dex] || []).forEach((id, i) => { if (id) pl.bind[id] = i; });
    pl.addMove(G.startMoveOf(mon.dex));
    // The veto upgrade excludes unwanted move offers.
    pl.banned = new Set((save.pban && save.pban[mon.dex] || []).slice(0, perks.bans));
    // Repertoire upgrade grants a second attack: the stored species choice when it is still legal, otherwise random.
    if (perks.startMoves >= 2) {
      const chosen = daily || !G.startMove2Of ? null : G.startMove2Of(mon.dex, save, pl.moves[0].id, [...pl.banned]);
      if (chosen) pl.addMove(chosen);
      else {
        const pool = G.Moves.poolFor(mon).filter(id => !pl.hasMove(id) && !pl.banned.has(id) && G.Moves.BY_ID[id].kind !== 'buff');
        if (pool.length) pl.addMove(G.U.pick(pool));
      }
      pl.setActive(0);
    }

    if (coop) {
      G.Coop.begin(coop, pl, coopApi);
      // Choice invulnerability is local to this hidden mode, including hazards that clear invuln.
      const hurt = pl.hurt;
      nativeCoopUi.set(pl, G.UI.isOpen);
      pl.hurt = function (...args) { if (!coopChoosing()) return hurt.apply(this, args); };
      nativeCoopHurt.set(pl, pl.hurt);
      G.Social.setPlaying(true);
    }
    G.Camera.x = pl.x; G.Camera.y = pl.y; G.Camera.shake = 0;
    // Preload local sprite sheets for the partner and early enemies.
    G.Sprites.preload([mon.dex], 8000, pl.shiny);
    G.Audio.music(G.BIOME_MUSIC[0]);
    // The ranking service records a session start timestamp.
    if (!megaMode && (!coop || G.Coop.isHost)) if (!endlessRun) G.Ranking.runStarted(coop ? 'g' : 's');
    deathT = 0;

    state = 'playing';
    // T040: an ordinary solo region run opens its server run-clear proof (no request unless the finale and its mark are on).
    G.RegionFinalNet?.start({ epoch, ordinary: !coop && !megaMode && !dailyRun && !eventRun && !duelRun && !trainingRun, region: runRegion });
    G.RunClearNet?.start({ epoch, ordinary: !coop && !megaMode && !dailyRun && !eventRun && !endlessRun && !duelRun && !trainingRun, region: runRegion });
    // Capture once at native run entry, never from a later Calendar tick or first gesture.
    // Ephemeral original authority is neither serialized with the player nor rebound by later UI.
    Object.defineProperty(pl, '_c8RunAuthority', { enumerable: false,
      value: !megaMode && !coop && !dailyRun && !eventRun && !endlessRun && !duelRun && !trainingRun ? G.Mega.captureSoloAuthority?.(pl) || null : null });
    if (coop && opts.coopResume) {
      // A restored pending card must keep its phase after ordinary run initialization.
      G.Coop.restorePartner(opts.coopResume);
      G.Camera.x = pl.x; G.Camera.y = pl.y;
    }
    checkOrientation();
    if (opts.soloAdmission) G.SoloRun.started();
    // A successful replacement no longer renders or borrows the old local generation.
    if (previousRetired && previousPlayer && G.Coop.local !== previousPlayer) previousPlayer.disposeVisuals();    } catch (error) {
      G.Mega?.retireSoloAuthority?.(pl?._c8RunAuthority);
      if (attemptedDuel) abortDuel(epoch, rewardGeneration);
      throw error;
    }
  }

  let endRunKeyHint = null;   // quitRun leaves the room (which clears the run) before endRun: the key is handed over here (the endRun signature is pinned by tests/q34-run-limit.node.mjs)
  function quitRun() {
    if (G.Endless?.active && !G.Endless.confirmQuit()) return;   // T036: Quit in an Endless run is confirmed first
    const key = G.Coop.active && G.Coop.runKey ? G.Coop.runKey() : null;   // Coop.leave() clears the run: keep its key for the once-per-run reward marker
    if (G.Coop.active) G.Coop.leave();
    endRunKeyHint = key;
    try { endRun(false); } finally { endRunKeyHint = null; }
  }

  /* All players in the run, with the local player first. */
  function everyone() { return G.Coop.active ? G.Coop.players() : [pl]; }

  /* XP required for the next level, used by locked chests. */
  function levelXp() {
    if (!pl) return 20;
    const k = (G.Coop.active ? G.Coop.xpFactor() : 1) * (pl.xpMul || 1);
    return Math.ceil((pl.xpNext - pl.xp + 1) / k);
  }

  // Full-screen flash during rift travel.
  let flashT = 0, flashDur = 1, flashCol = '#fff';
  function flash(col, dur) { flashCol = col; flashDur = dur; flashT = dur; }

  function teamState() {
    return { time, level: pl.level, xp: pl.xp, xpNext: pl.xpNext, kills: pl.kills, bosses: pl.bosses, coins: pl.coins, t1: pl.t1, t10: pl.t10 };
  }
  function summary() { return { t: time, ki: pl.kills, bo: pl.bosses, co: pl.coins, lv: pl.level, t1: pl.t1, t10: pl.t10, lg: G.Eco.runCounters(pl).legends }; }

  /* Game context exposed to cooperative play. */
  /* Reward settlement shared by Game.endRun and by a host whose reload ended its co-op run (settleOrphanedRun): the SAME statements, in the same order, for the same kinds
     (stardust incl. the hard-altar bonus and the first-run-of-the-day bonus, run coins into the save, eggs, tickets, run/kill/time/level/coin stats, kill tables, minis, mega forms,
     research, mastery, judgment, missions + groupRuns via the runEnd event, achievements, the save commit). Nothing here is a new formula. */
  function settleRunRewards(p, t, o) {
    const result = G.Eco.settleRunRewards(G.DB.save, p, t, { ...o, bank: o.bank ? () => bankTickets(false) : null });
    result.committed = !!G.DB.commit('run');   // T025: the A1 journal is marked applied only after a commit that returned
    return result;
  }

  /* Exactly-once for a co-op HOST run, keyed by runKey (R1/R4). Two persistent records, both written before any credit:
       save.coopCredited[runKey]   in the save, committed with the credit (settleRunRewards ends with DB.commit);
       the journal (localStorage, per save line) {by:'orphan'|'end', state:'pending'|'applied', totals?, dex?} shared by every tab of this save line.
     A reload, a duplicated host tab, the old tab's own endRun, and a retry can each ask; only the first is granted. An orphan entry keeps its (clamped) totals so that a credit that could not be
     applied yet (save not ready: 'pending', R7) or was lost to a cloud pull that replaced the save (marker gone, R7) is applied once on a later load (reconcileCoopCredits). A guest, a solo run and a run
     without a runKey are not deduplicated (unchanged). */
  const COOP_JOURNAL_KEY = 'pt.coopCredit.v1.';
  function journalRead(line) { try { const j = JSON.parse(localStorage.getItem(COOP_JOURNAL_KEY + line) || '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch (e) { return {}; } }
  function journalWrite(line, j) {
    const keys = Object.keys(j);
    if (keys.length > 32) for (const k of keys.sort((a, b) => (j[a].at || 0) - (j[b].at || 0)).slice(0, keys.length - 32)) delete j[k];
    try { localStorage.setItem(COOP_JOURNAL_KEY + line, JSON.stringify(j)); } catch (e) { /* the save marker still holds */ }
  }
  function markCredited(save, runKey) {
    save.coopCredited = save.coopCredited && typeof save.coopCredited === 'object' && !Array.isArray(save.coopCredited) ? save.coopCredited : {};
    save.coopCredited[runKey] = Date.now();
    const keys = Object.keys(save.coopCredited);
    if (keys.length > 32) for (const k of keys.sort((a, b) => save.coopCredited[a] - save.coopCredited[b]).slice(0, keys.length - 32)) delete save.coopCredited[k];
  }
  /* The payment's position in the save's own history: save.stats.runs after the credit (settleRunRewards increments it). The save markers are capped (markCredited), so a synced save can lose this
     run's marker while still containing the credit. reconcileCoopCredits re-pays an 'applied' entry only when the loaded save is provably OLDER than the payment (stats.runs below the stamp), i.e. a
     cloud pull really replaced the paid save (R7b). An applied entry without a stamp is never re-paid (the safe side: at most a lost credit, never a double). */
  function stampApplied(line, runKey, save) {
    const j = journalRead(line), e = j[runKey];
    if (e && e.by === 'orphan') { e.runs = save.stats.runs; journalWrite(line, j); }
  }
  // by: 'end' (Game.endRun of this tab: no totals to replay) or 'orphan' (a reloaded host: totals kept). Returns true for the first caller only.
  function claimCoopReward(runKey, by, totals, dex, evBase) {
    if (typeof runKey !== 'string' || !runKey) return true;
    const save = G.DB && G.DB.save, line = save && save.created;
    if (!save) return false;
    if (save.coopCredited && save.coopCredited[runKey]) return false;
    const j = journalRead(line), e = j[runKey];
    if (e && !(by === 'orphan' && e.by === 'orphan' && e.state === 'pending')) return false;   // another tab / an earlier attempt owns this run
    j[runKey] = { at: Date.now(), by, state: 'applied', ...(totals ? { totals, dex: dex || 0, ...(evBase ? { evBase } : {}) } : {}) };
    journalWrite(line, j);
    markCredited(save, runKey);
    return true;
  }
  /* T025 A1: the run end of an A1 member is journaled 'pending' WITH its clamped totals before the credit, and marked
     'applied' only after the save commit of that credit returned. A tab that dies in between leaves a pending entry that
     the next load pays once (reconcileCoopCredits); the save marker committed with the credit keeps it exactly once. */
  // The first journal write of this entry is 'pending' (never 'applied' first); the save marker follows in memory and is committed with the credit.
  function claimA1Reward(runKey, totals, dex) {
    if (typeof runKey !== 'string' || !runKey) return false;
    const save = G.DB && G.DB.save;
    if (!save) return false;
    if (save.coopCredited && save.coopCredited[runKey]) return false;
    const line = save.created, j = journalRead(line);
    if (j[runKey]) return false;   // another tab or an earlier attempt owns this run
    j[runKey] = { at: Date.now(), by: 'end', a1: true, state: 'pending', totals: clampA1Totals(totals || {}), dex: dex || 0, ...(G.IvEv?.on() ? { evBase: G.IvEv.evs(save) } : {}) };
    journalWrite(line, j);
    if (journalRead(line)[runKey]?.state !== 'pending') return false;   // the journal could not hold it: no credit without its recovery record
    markCredited(save, runKey);
    return true;
  }
  function settledA1Reward(runKey) {
    const save = G.DB.save, j = journalRead(save.created), e = j[runKey];
    if (!e || e.by !== 'end' || e.a1 !== true) return;
    e.state = 'applied'; e.runs = save.stats.runs; journalWrite(save.created, j);
  }
  /* The save commit of an A1 credit failed: the entry stays pending and the commit is tried again a few times; once one
     returns, the entry is applied. Still failing, the entry waits for the next load (reconcileCoopCredits). */
  function retryA1Commit(runKey, left = 3) {
    setTimeout(() => {
      if (!G.DB.save || !(G.DB.save.coopCredited && G.DB.save.coopCredited[runKey])) return;
      if (G.DB.commit('run')) settledA1Reward(runKey); else if (left > 1) retryA1Commit(runKey, left - 1);
    }, 2000);
  }
  function afterA1Settle(runKey, committed) { if (committed) settledA1Reward(runKey); else retryA1Commit(runKey); }
  /* What an A1 run end pays besides the orphan totals: the run's unbanked tickets, its egg cargo and its Judgment result,
     clamped to what one run can hold (ticket caps, eggs per run, Judgment time and bosses). */
  function clampA1Totals(t) {
    const c = clampOrphanTotals(t), T = G.TICKETS || {}, E = G.EGGS || {};
    const int = (x, hi) => (Number.isFinite(x) ? Math.max(0, Math.min(hi, Math.floor(x))) : 0);
    c.t1 = int(t.t1, T.capT1 || 0); c.t10 = int(t.t10, T.capT10 || 0);
    c.eggCargo = (Array.isArray(t.eggCargo) ? t.eggCargo : []).filter(x => typeof x === 'string' && Object.hasOwn(G.EGG_TIERS || {}, x)).slice(0, E.perRun || 0);
    c.judge = t.judge && typeof t.judge === 'object' ? { time: int(t.judge.time, RUN_MAX_S), bosses: int(t.judge.bosses, 118) } : null;
    return c;
  }

  /* The checkpoint of this host's run totals (written with every co-op checkpoint, about once a second, by js/net/coop.js). Plain data only. */
  function checkpointRun() {
    if (!pl) return null;
    const n = x => (Number.isFinite(x) ? x : 0), arr = a => Array.from(a || []).filter(Number.isFinite);
    return { time: n(time), level: n(pl.level), kills: n(pl.kills), bosses: n(pl.bosses), minis: n(pl.minis), goldTotal: n(pl.goldTotal), coins: n(pl.coins),
      ko: Object.assign({}, pl.ko), bossKills: arr(pl.bossKills), legendWins: arr(pl.legendWins), megaKills: arr(pl.megaKills), megaForms: Array.from(pl.megaForms || []).filter(x => typeof x === 'string'),
      newSeen: arr(pl.newSeen), shinies: caught.length, legends: n(G.Eco.runCounters(pl).legends), evo: n(pl.evolutionStage), starterDex: n(pl.starterDex), types: Array.from((pl.mon && pl.mon.types) || []).filter(x => typeof x === 'string'),
      hardReward: G.MapObj && G.MapObj.hard && G.MapObj.hardK ? n(G.MapObj.hardK.reward) : 0, ...(G.IvEv?.on() && (coopHistoryRegion || runRegion) ? { region: coopHistoryRegion || runRegion } : {}) };
  }

  /* A checkpoint is the player's own local text: clamp every total to what one co-op run can produce before it is turned into rewards. The numbers are the 1.42e peer-bound caps
     (js/net/coop.js on that line; sources there): run time 3600 s (RUN_MAX_S), level 10000, kills 10,000,000 (server/plausible.js format ceiling), bosses and legends 118, mega 118,
     run gold 4,420,600; shinies and new forms are bounded by list length. No balance value. */
  const ORPHAN_CAP = { time: RUN_MAX_S, level: 10000, kills: 10000000, bosses: 118, legends: 118, mega: 118, gold: 4420600, shinies: 512, seen: 64 };
  function clampOrphanTotals(t) {
    const num = (x, lo, hi) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo);
    const list = (a, max, ok) => (Array.isArray(a) ? a.filter(ok).slice(0, max) : []);
    const dex = x => Number.isInteger(x) && !!G.DEX_BY[x];
    const kills = Math.floor(num(t.kills, 0, ORPHAN_CAP.kills));
    const bosses = Math.floor(num(t.bosses, 0, Math.min(kills, ORPHAN_CAP.bosses)));
    const ko = {}; let koLeft = kills;
    for (const [d, c] of Object.entries(t.ko && typeof t.ko === 'object' ? t.ko : {})) { if (!dex(+d)) continue; const m = Math.min(koLeft, Math.floor(num(c, 0, kills))); if (m > 0) { ko[d] = m; koLeft -= m; } }
    const hr = Number.isFinite(t.hardReward) && t.hardReward > 1 && t.hardReward <= 2 ? t.hardReward : 0;
    return { time: num(t.time, 0, ORPHAN_CAP.time), level: Math.floor(num(t.level, 1, ORPHAN_CAP.level)), kills, bosses, minis: Math.floor(num(t.minis, 0, kills)),
      goldTotal: Math.floor(num(t.goldTotal, 0, ORPHAN_CAP.gold)), coins: Math.floor(num(t.coins, 0, ORPHAN_CAP.gold)), ko,
      bossKills: list(t.bossKills, Math.min(bosses, ORPHAN_CAP.bosses), dex), legendWins: list(t.legendWins, Math.min(bosses, ORPHAN_CAP.legends), dex), megaKills: list(t.megaKills, ORPHAN_CAP.mega, dex),
      megaForms: list(t.megaForms, ORPHAN_CAP.mega, x => typeof x === 'string' && x.length <= 32), newSeen: list(t.newSeen, ORPHAN_CAP.seen, dex),
      shinies: Math.floor(num(t.shinies, 0, ORPHAN_CAP.shinies)), legends: Math.floor(num(t.legends, 0, Math.min(bosses, ORPHAN_CAP.legends))), evo: Math.floor(num(t.evo, 0, 3)),
      starterDex: dex(t.starterDex) ? t.starterDex : 0, types: list(t.types, 2, x => typeof x === 'string' && x.length <= 16), hardReward: hr,
      ...(G.IvEv?.on() && typeof t.region === 'string' && Object.hasOwn(G.Regions?.BY || {}, t.region) ? { region: t.region } : {}) };
  }

  /* A co-op host whose tab reloaded mid-run has no world left, so endRun never runs for it (js/net/coop.js restoreSession, host branch). It is settled here from the last checkpoint, through
     settleRunRewards (the same code endRun uses, so missions, achievements, dust, coins, stats, research and mastery all follow), exactly once per runKey. Rewards earned after the last checkpoint
     (about one second of play) are lost. The totals are the player's own local numbers (the game clock and the local counters, nothing server-measured): they are clamped by clampOrphanTotals. */
  function applyOrphanTotals(c, partnerDex, evKey, evBase) {
    const stand = { kills: c.kills, bosses: c.bosses, minis: c.minis, level: c.level, goldTotal: c.goldTotal, coins: c.coins, ko: c.ko, bossKills: c.bossKills, legendWins: c.legendWins,
      megaKills: c.megaKills, megaForms: c.megaForms, newSeen: c.newSeen, evolutionStage: c.evo, starterDex: c.starterDex || partnerDex || 0, mon: { types: c.types } };
    if (G.Eco.resetRunCounters) G.Eco.resetRunCounters(stand, c.legends);
    return settleRunRewards(stand, c.time, { coop: true, megaMode: false, region: null, shinies: c.shinies, hardK: c.hardReward ? { reward: c.hardReward } : null, judge: null, bank: false, evKey: evBase ? evKey : null, evRegion: c.region || null, evBase });
  }
  function settleOrphanedRun(t, runKey, partnerDex, line) {
    const c = clampOrphanTotals(t || {});
    const save = G.DB && G.DB.save;
    if (!save || !save.stats) {
      // R7: the save is not loaded yet: journal the clamped totals under the save line the checkpoint names; the next load applies them once (reconcileCoopCredits).
      const j = journalRead(line);
      if (typeof runKey === 'string' && runKey && !j[runKey]) { j[runKey] = { at: Date.now(), by: 'orphan', state: 'pending', totals: c, dex: partnerDex || 0 }; journalWrite(line, j); }
      return { ok: false, why: 'save-not-ready', journaled: true };
    }
    const evBase = G.IvEv?.on() ? G.IvEv.evs(save) : null;
    if (!claimCoopReward(runKey, 'orphan', c, partnerDex, evBase)) return { ok: false, why: 'already-settled' };
    const r = applyOrphanTotals(c, partnerDex, runKey, evBase);
    stampApplied(save.created, runKey, save);
    return { ok: true, coins: r.coins, time: c.time, totals: c };
  }
  /* R2/R5: before the reload checkpoint is retired the totals are journaled as 'unconfirmed' (nothing is paid). They are paid only after the server confirms that this host was in a live run
     (confirmOrphanCredit, called by js/net/coop.js once the room read shows host + run) and dropped when the server says there is no such run (dropOrphanCredit). A page that dies in between leaves the
     entry: the next load asks the server again (unconfirmedCredits). */
  function journalOrphanCredit(t, runKey, dex, line, room, host) {
    if (typeof runKey !== 'string' || !runKey) return false;
    const j = journalRead(line);
    if (j[runKey]) return false;
    j[runKey] = { at: Date.now(), by: 'orphan', state: 'unconfirmed', room, host, totals: clampOrphanTotals(t || {}), dex: dex || 0 };
    journalWrite(line, j); return true;
  }
  function confirmOrphanCredit(runKey, line) {
    const j = journalRead(line), e = j[runKey];
    if (!e || e.by !== 'orphan' || !e.totals) return { ok: false, why: 'no-entry' };
    if (e.state === 'unconfirmed') { e.state = 'pending'; journalWrite(line, j); }
    return settleOrphanedRun(e.totals, runKey, e.dex, line);
  }
  function dropOrphanCredit(runKey, line) { const j = journalRead(line); if (j[runKey] && j[runKey].state === 'unconfirmed') { delete j[runKey]; journalWrite(line, j); return true; } return false; }
  function unconfirmedCredits() {
    const save = G.DB && G.DB.save; if (!save) return [];
    const j = journalRead(save.created);
    return Object.entries(j).filter(([, e]) => e.by === 'orphan' && e.state === 'unconfirmed' && typeof e.room === 'string').map(([runKey, e]) => ({ runKey, room: e.room, host: e.host, line: save.created }));
  }
  // Load-time reconciliation: applies every journaled orphan credit whose marker is not in the CURRENT save (save was not ready, or a cloud pull replaced the save). Idempotent: it sets the marker.
  function reconcileCoopCredits() {
    const save = G.DB && G.DB.save;
    if (!save || !save.stats) return 0;
    const j = journalRead(save.created); let n = 0;
    for (const [k, e] of Object.entries(j)) {
      // T025: an A1 run end that died between its journal entry and its save commit is paid here once (not while that tab may still be committing).
      const a1End = e.by === 'end' && e.a1 === true && e.state === 'pending' && Date.now() - (e.at || 0) >= 60000;
      if ((e.by !== 'orphan' && !a1End) || e.state === 'unconfirmed' || !e.totals || (save.coopCredited && save.coopCredited[k])) continue;
      if (e.state === 'applied' && !(Number.isFinite(e.runs) && Number.isFinite(save.stats.runs) && save.stats.runs < e.runs)) continue;   // already paid and this save is not provably older
      if (G.IvEv?.on() && e.state === 'pending' && !e.evBase && e.totals.region) {
        e.evBase = G.IvEv.evs(save);
        journalWrite(save.created, j);
      }
      markCredited(save, k);
      if (a1End) {
        // T025: a recovered A1 credit is applied only after its save commit returned; otherwise it stays pending and the
        // commit is retried (the in-memory marker keeps this page from paying it twice meanwhile).
        const r = applyA1Totals(clampA1Totals(e.totals), e.dex, k, e.evBase);
        if (r.committed) { e.state = 'applied'; e.runs = save.stats.runs; } else { e.retry = true; retryA1Commit(k); }
      } else { e.state = 'applied'; applyOrphanTotals(clampOrphanTotals(e.totals), e.dex, k, e.evBase); e.runs = save.stats.runs; }
      n++;
    }
    if (n) journalWrite(save.created, j);
    return n;
  }
  function applyA1Totals(c, partnerDex, evKey, evBase) {
    const save = G.DB.save;
    save.tickets = save.tickets || { t1: 0, t10: 0 };
    save.tickets.t1 += c.t1 || 0; save.tickets.t10 += c.t10 || 0;
    const stand = { kills: c.kills, bosses: c.bosses, minis: c.minis, level: c.level, goldTotal: c.goldTotal, coins: c.coins, ko: c.ko, bossKills: c.bossKills, legendWins: c.legendWins,
      megaKills: c.megaKills, megaForms: c.megaForms, newSeen: c.newSeen, evolutionStage: c.evo, starterDex: c.starterDex || partnerDex || 0, mon: { types: c.types } };
    if (G.Eco.resetRunCounters) G.Eco.resetRunCounters(stand, c.legends);
    return settleRunRewards(stand, c.time, { coop: true, megaMode: false, region: null, shinies: c.shinies, hardK: c.hardReward ? { reward: c.hardReward } : null,
      judge: c.judge, eggCargo: (c.eggCargo || []).map(tier => ({ tier, steps: 0 })), bank: false, evKey: evBase ? evKey : null, evRegion: c.region || null, evBase });
  }

  /* Bank collected tickets immediately so closing the tab cannot lose them. banked tracks tickets from this run that are already stored in the save. */
  let banked = { t1: 0, t10: 0 };
  function bankTickets(save_ = true) {
    if (extractionLocal || endlessRun) return;     // T036: Endless tickets stay in the run (no resources credited)
    const sv = G.DB.save;
    if (!sv || !pl) return;
    sv.tickets = sv.tickets || { t1: 0, t10: 0 };
    const d1 = Math.max(0, pl.t1 - banked.t1), d10 = Math.max(0, pl.t10 - banked.t10);
    if (!d1 && !d10) return;
    sv.tickets.t1 += d1; sv.tickets.t10 += d10;
    banked = { t1: pl.t1, t10: pl.t10 };
    if (save_) G.DB.commit('run');
    if (G.Coop.active) G.Coop.checkpoint();
  }

  /* Native choices own protection even after their hold deadline. DOM visibility and public callbacks are not authority. */
  function coopChoosing() {
    if (nativeCoopUi.has(pl) && G.UI.isOpen !== nativeCoopUi.get(pl)) tampered = true;
    return state === 'choice' || state === 'levelup' || !!openItem || !!openBond;
  }

  const coopApi = {
    team: teamState,
    checkpointTeam() { return { time, banked: { t1: banked.t1, t10: banked.t10 } }; },
    checkpointRun,
    rewardTotals() {
      const totals = checkpointRun();
      return totals && { ...totals, eggCargo: (G.Eggs.cargo || []).map(egg => egg.tier), judge: G.Judgment.summary(),
        t1: Math.max(0, pl.t1 - banked.t1), t10: Math.max(0, pl.t10 - banked.t10) };
    },
    /* T025 A1: a member that takes over the run re-enters it in this tab; the run totals it already holds (synced from
       the former leader) are kept instead of starting from zero. Plain clamped data only. */
    restoreRunTotals(t) {
      if (!pl || !t || typeof t !== 'object') return;
      const n = x => (Number.isFinite(x) && x >= 0 ? x : 0), list = a => (Array.isArray(a) ? a.filter(Number.isFinite).slice(0, 512) : []);
      pl.kills = n(t.kills); pl.bosses = n(t.bosses); pl.minis = n(t.minis); pl.goldTotal = n(t.goldTotal); pl.coins = n(t.coins);
      pl.ko = {}; for (const [d, c] of Object.entries(t.ko && typeof t.ko === 'object' ? t.ko : {})) if (G.DEX_BY[+d] && Number.isFinite(c) && c > 0) pl.ko[d] = c;
      pl.bossKills = list(t.bossKills); pl.legendWins = list(t.legendWins); pl.megaKills = list(t.megaKills);
      pl.megaForms = Array.isArray(t.megaForms) ? t.megaForms.filter(x => typeof x === 'string' && x.length <= 32).slice(0, 118) : [];
      pl.newSeen = new Set(list(t.newSeen));
      if (Number.isFinite(t.t1)) pl.t1 = n(t.t1); if (Number.isFinite(t.t10)) pl.t10 = n(t.t10);
    },
    restoreTeam(t) {
      time = Number.isFinite(t.time) ? t.time : 0;
      // Preserve this tab's already banked counters so reconnect never banks them twice.
      if (t.banked) for (const k of ['t1', 't10']) if (Number.isFinite(t.banked[k]) && t.banked[k] >= 0) banked[k] = t.banked[k];
    },
    summary,
    // Guests receive the clock and team state from the host.
    syncTeam(t) {
      if (Math.abs(t.time - time) > 0.4) time = t.time;
      if (t.level > pl.level) G.Audio.sfx('xp');
      pl.level = t.level; pl.xp = t.xp; pl.xpNext = t.xpNext;
      pl.kills = t.kills; pl.bosses = t.bosses; pl.coins = t.coins;
      if (t.t1 > pl.t1 || t.t10 > pl.t10) G.Audio.sfx('shiny');
      pl.t1 = t.t1 || 0; pl.t10 = t.t10 || 0;
      bankTickets();
    },
    levelStart(level) {
      // Restore a pending item choice after level-up selection finishes.
      if (state === 'choice' && openItem && G.Coop.active) G.Coop.holdEnd();
      state = 'levelup';
      G.UI.hide('scr-pause');
      G.Audio.sfx('levelup');
      G.RunUI.showLevelUp(level, G.LevelUp.offer(pl), card => {
        G.Audio.sfx('confirm');
        if (card) card.apply(pl);
        G.Coop.localPicked();
      }, true);
    },
    waiting(names, selfNames) { G.RunUI.setWaiting(names, selfNames); },
    /* Choose the first card for a player who stayed on the level-up screen too long; see G.Coop PICK_MS. */
    autoPick() { if (state === 'levelup') G.RunUI.pick(0); },
    autoChoice() {
      if (G.UI.isOpen('scr-bond')) { G.RunUI.pickBond(0); if (G.UI.isOpen('scr-bond')) G.RunUI.pickBond(0); }
      else {
        const scr = ['scr-item', 'scr-pick'].map(id => document.getElementById(id)).find(el => el && !el.classList.contains('hidden'));
        const card = scr && [...scr.querySelectorAll('.card:not(.off), button:not([disabled]), .btn:not(.off)')].find(el => el.offsetParent);
        card?.click();
      }
    },
    /* This player's item or bond choice stopped holding the team: the world runs on while the screen stays open and the partner stands still. */
    holdExpired() { if (state === 'choice') state = 'playing'; },
    resume() {
      // Close this local card after its choice; the next round waits independently of simulation.
      G.RunUI.closeLevelUp();
      if (state === 'levelup') { state = awayBy ? 'held' : 'playing'; afterLevelUp(); }
    },
    /* Whether the local partner is selecting and therefore invulnerable. */
    choosing() { return coopChoosing(); },
    inLevelUp() { return state === 'levelup'; },
    shiny(dex) { G.onShinyCaught({ dex, name: (G.DEX_BY[dex] || {}).name || '' }); },
    over(d) {
      if (d) Object.assign(pl, { kills: d.ki, bosses: d.bo, coins: d.co, level: Math.max(pl.level, d.lv || 1), t1: d.t1 || pl.t1, t10: d.t10 || pl.t10 });
      if (d) G.Eco.resetRunCounters(pl, d.lg);
      if (d && d.t) time = d.t;
      if (d && d.why === 'host') G.UI.toast(G.L('text.18fd311caf'), 3200);
      // 'time': the host's ordinary run reached RUN_MAX_S, a finish for the whole team.
      const up = !!(d && d.why === 'time');
      endRun(!(d && (d.why === 'host' || up)), up);
    },
    lost(msg) { G.UI.toast(msg, 3600); endRun(false); },
    /* 1.42f: the host could not re-enter its run (Coop already ran today's end path); back to the menu, nothing is settled here. */
    resumeFailed() { G.UI.toast(G.L('coop.resumeFailed'), 4200); G.Flow.goMenu(); },
    item(boost) { G.Balls.open({ free: true, boost: boost | 0 }); },
    mateLeft() {},
    /* Choice names are informational; selecting never holds the shared world. */
    hold(names) { holdBy = names || []; },
    mateLink(m, up) { G.Spawner.say(up ? '' : G.L('coop.reconnecting', m.name), up ? 0 : 60, true); },
    /* A guest waits when the host leaves the tab or stops responding. */
    away(name) {
      awayBy = name || null;
      if (awayBy) {
        if (state === 'playing') state = 'held';
        G.Spawner.say(awayText(), 999, true);
      } else {
        if (state === 'held') state = 'playing';
        G.Spawner.say('', 0, true);
      }
    }
  };
  let awayBy = null;
  let openBond = null;
  let bondDeferred = false;  // The player left this offer; the unspent bond waits for the next explicit rift offer.
  const awayText = () => G.L('text.66b8943170') + awayBy + G.L('text.4b9491803f');

  /* A rescued lost species joins the collection; see events.js. */
  G.onRescue = (dex, name) => {
    if (!G.DB.save || !pl || failedDuel) return;
    const copy = G.Copies.add(G.DB.save, dex, false, 'rescue');
    if (copy.recycled) G.DB.save.coins += 150;
    G.DB.commit(true);
    G.Spawner.say(copy.isNew ? '' + name + G.L('text.4bbb27935e')
      : copy.recycled ? G.L('copies.rescueRecycled', name, 150) : G.L('copies.rescueCopy', name, copy.copies), 4);
    G.Audio.sfx('shinyGet');
  };

  /* Defeating a wild shiny grants both its shiny form and any missing normal form. */
  G.onShinyCaught = e => {
    if (!G.DB.save || !pl || failedDuel) return;
    if (G.Coop.isHost) G.Coop.shinyCaught(e);
    const copy = G.Copies.add(G.DB.save, e.dex, true, 'wild');
    const isNew = copy.isNew;
    G.DB.save.stats.shinies++;
    if (copy.recycled) G.DB.save.coins += 300;
    G.DB.commit(true);
    caught.push({ dex: e.dex, isNew });
    G.Spawner.say(isNew ? G.L('text.954e8adcdc') + e.name + G.L('text.bb0154314f')
      : copy.recycled ? G.L('copies.shinyRecycled', e.name, 300) : G.L('copies.shinyCopy', e.name, copy.copies), 4);
    G.Audio.sfx('shinyGet');
    G.TG?.haptic('shiny');
  };

  function endRun(dead = true, timeUp = false, victory = false) {
    if (extractionLocal) { extractionLocal.onSuspend("native-end"); return; }
    if (G.SoloRun?.finishing) return;
    const soloRunId=G.SoloRun?.runId;
    const endingDuel = duelRun, rewardGeneration = G.DuelRewards?.generation, epoch = runEpoch;
    try {
    if (state === 'over' || !pl) return;
    G.RunClearNet?.end(epoch, { dead, victory, time, kills: pl.kills });
    G.RegionFinalNet?.end(epoch, dead, victory);   // T040: a run that did not win its finale closes its own server run as lost/quit
    G.Mega?.retireSoloAuthority?.(pl._c8RunAuthority);
    G.C8MegaClaims.invalidatePreparation();
    G.Moves12Bridge?.clear(pl);
    G.Ping.send('end', { r: runRegion || '', p: pl.dex || 0, t: Math.floor(time), lvl: pl.level, ko: pl.kills, y: pl.t1 || 0, p10: pl.t10 || 0 }, speedK === 1 && clean());
    G.RiftIntro.reset();
    // A daily challenge run does not open regions: its region is the day's, not the player's.
    const daily = dailyRun; dailyRun = null; const duel = duelRun; duelRun = null;
    // An event run closes the mode here; its result goes to the server after the summary opens.
    const ev = G.EventMode && G.EventMode.active ? G.EventMode.finish(pl, time) : null; eventRun = null;
    // T036: an Endless run closes its mode here (death = lost, otherwise a confirmed Quit); the result goes out after the summary.
    const en = G.Endless && G.Endless.active ? G.Endless.finish(pl, time, dead) : null; endlessRun = null;
    const megaMode = G.MegaMode?.isPlayer(pl);
    if (megaMode) G.MegaMode.finish(pl);
    if(runRegion&&!daily&&!ev&&!en&&!duel&&!megaMode)G.Regions.record(runRegion,pl.level);
    const coop = !!pl.uid;                    // Only cooperative runs attach a user ID.
    const serverReward = coop && G.Cloud?.coopRewards === true;
    if (serverReward) {
      G.Coop.checkpointReward?.(true);
      G.Cloud.requestCoopRewards();
    }
    const wasHost = !!pl.coopHost;
    // T025 A1: in an A1 run every member settles once per runKey, because a member may carry or rejoin the run in a tab.
    const a1Key = coop && G.Coop.a1EndKey ? G.Coop.a1EndKey() : null;
    const coopRunKey = coop && wasHost ? (endRunKeyHint || (G.Coop.runKey ? G.Coop.runKey() : null) || a1Key) : a1Key;   // read before Coop.end() clears the run
    const evKey = coop ? coopRunKey || G.Coop.runKey?.() : soloEvKey;
    const a1NoResult = coop && G.Coop.a1NoResult === true;   // A1: a leader that handed the run on posts no result for it
    if (wasHost && G.Coop.hostResumed) G.Coop.finishResumedRun();   // 1.42f: a resumed host has no provider session; its board finish goes out here
    const team = coop ? G.Coop.members.slice() : [];
    if (G.Coop.active) G.Coop.end();
    if (coop) G.Social.setPlaying(false);
    state = 'over';
    if (G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) G.MovesUI?.dropRun?.();   // a run that ends under Upcoming goes to its results, not back to the pause menu
    G.Audio.music(null);
    G.Audio.sfx(dead ? 'gameover' : 'back');
    const save = G.DB.save;
    // 1.1: stardust from time, bosses, mini-bosses and shinies; x2 on the first run of the UTC day.
    // Gold stays in the run and is not converted.
    // D-1: a duel settles nothing into the save. Dust, permanent coins, tickets, eggs, mastery, statistics,
    // achievements/missions and the first-run-of-the-day bonus are all skipped; the run's own gold and counters stay in
    // the summary, and the match result goes through js/net/duel.js as before. No save restore is involved: nothing is
    // written in the first place.
    // The reward block is the shared settleRunRewards. A co-op host run settles once per runKey: when a reloaded tab (or another tab) already settled it, this end pays nothing again.
    const judge = G.Judgment.summary();
    const a1Settle = !!coopRunKey && coopRunKey === a1Key;
    const settle = !duel && !en && !serverReward && (!coopRunKey || (a1Settle ? claimA1Reward(coopRunKey, coopApi.rewardTotals(), pl.starterDex || pl.dex) : claimCoopReward(coopRunKey, 'end')));
    let dustRun = null, parts = {}, coins = 0, record = false, runEnd = {}, mastery = null, committedRun = false;
    if (settle) {
      ({ dustRun, parts, coins, record, runEnd, mastery, committed: committedRun } = settleRunRewards(pl, time, { coop, megaMode, region: runRegion, evRegion: runRegion || coopHistoryRegion, evKey, evBase: a1Settle && G.IvEv?.on() ? journalRead(save.created)[coopRunKey]?.evBase : null, shinies: caught.length, hardK: G.MapObj.hard ? G.MapObj.hardK : null,
        judge, bank: true, afterJudge: () => G.Judgment.reset() }));
      if (a1Settle) afterA1Settle(coopRunKey, committedRun);   // applied only after a commit that returned
      if (megaMode) G.MegaMode.settled?.();   // F1: settleRunRewards ended with the commit that stores this run's settlement (js/systems/mega-mode.js)
      if (G.SoloRun?.running) G.SoloRun.finish();
      if (G.Social.me) G.Social.publishProfile();
    } else G.Judgment.reset();

    // Solo players submit their own scores; the host submits group scores.
    const mark = { t: Math.floor(time), lv: pl.level, kills: pl.kills };
    // Modified runs fail clean() and skip ranking submission without affecting other progress.
    const ok = clean();
    // 1.15a: runs shorter than MIN_BOARD_S seconds (a misclick, an instant quit) are not sent to any leaderboard.
    const boardable = ok && Math.floor(time) >= MIN_BOARD_S;
    const sent = boardable && !coop && !ev && !en && !duel ? G.Ranking.submitSolo(Object.assign(mark, { dex: pl.dex, shiny: pl.shiny }))
               : boardable && wasHost && !a1NoResult ? G.Ranking.submitGroup(Object.assign(mark, { members: team })) : null;
    if (sent) sent.then(b => { if (b && b.some(p => p !== 'a')) G.DB.commit(true); }).catch(() => {});
    // 1.2 leaderboard: signed-in solo runs go to the server once, at the end; the summary shows the place.
    // P2 #8: a finished co-op run also produces a history row (mode 'coop') through the same submission path; the server
    // stores it with the 'coop' flag, so no board, season place or reward is written for it.
    const runForBoard = boardable && !daily && !ev && !en && !duel ? { region: coop ? coopHistoryRegion : runRegion, partner_dex: pl.starterDex || pl.dex, time_s: Math.floor(time), kills: pl.kills, level: pl.level, rules: G.RULES_VERSION,
      ...(soloRunId?{soloRunId}:{}),
      ...(coop ? { mode: 'coop' } : {}),
      build: pl.moves.map(m => ({ id: m.id, lvl: m.lvl, evo: !!m.evolved })), stats: { bosses: pl.bosses, coins: pl.coins, dmg: Math.round(pl.dmgDealt || 0) } } : null;

    // The duel result is submitted from the run's own closing numbers, not from the summary screen (js/net/duel.js).
    if (duel && G.DuelNet) G.DuelNet.runEnded({ time, level: pl.level, kills: pl.kills, bosses: pl.bosses, coins: pl.coins,
      balls: (G.Balls && G.Balls.opened) | 0, rifts: (G.Rift && (G.Rift.fights | 0)) || 0, riftsWon: (pl.legendWins && pl.legendWins.length) | 0, hpMax: pl.maxHp });
    const endingPlayer = pl;
    let retired = false;
    const retireSummary = () => {
      if (retired || pl !== endingPlayer) return false;
      retired = true;
      G.Mega?.retireSoloAuthority?.(endingPlayer._c8RunAuthority);
      endingPlayer.disposeVisuals();
      pl = null;
      return true;
    };
    if (duel) G.DuelRewards?.end(rewardGeneration);
    if (en) G.DuelRewards?.end(endlessGate);
    G.RunUI.showOver({
      dead, timeUp, victory, time, level: pl.level, kills: pl.kills, bosses: pl.bosses, coins, record, t1: pl.t1, t10: pl.t10, judge, noRewards: !!en,   // T114: an Endless run credits nothing, so its summary shows no earned dust or tickets
      moves: pl.moves.map(m => G.MegaSignatures?.view(pl, m) || m), caught, stats: G.RunStats.summary(pl), portrait: G.RunUI.portraitHtml(pl),
      dust: dustRun, eco: runEnd, items: Object.assign({}, pl.items), gold: pl.coins, tkSrc: pl.tkSrc || {}, mastery,
      breakdown: Object.entries(parts).filter(([, v]) => v).map(([k, v]) => `${G.L('end.part.' + k)} +${v}`).join(' · ')
    }, () => { if (retireSummary()) G.Flow.afterRun(); },
    () => { if (!retireSummary()) return; if (coop || G.Social.room || daily || ev || en || duel || megaMode) G.Flow.afterRun(); else startRun(); });
    // The profile history row never replaces the existing completion: the co-op row is queued by afterRun's history-only
    // branch, and the C8 completion branch below runs on its own exactly as before.
    if (runForBoard && G.OnlineUI) G.OnlineUI.afterRun(runForBoard, c8Run).catch(() => {});
    if (coop && c8Run && ok) {
      const token = c8Run, session = c8Session, elapsedMs = Math.floor(time * 1000);
      G.C8MegaClaims.finish(token, { elapsedMs }).then(() => {
        // Native reward acceptance owns no later UI after leave, a new session or a changed save line.
        if (token.record.mode !== 'coop-host' || !token.record.receipt?.accepted || !session ||
            G.CoopUIRender?.session() !== session || session.incomingStartBlocked || G.C8MegaClaims.current !== token ||
            session.nativeRun?.room !== token.record.room || session.nativeRun?.run !== token.record.runId ||
            session.hostMegaAdmission?.id !== token.record.admission?.id ||
            G.Server.historyKey() !== token.record.owner || G.DB.save.created !== token.record.created) return;
        const finish = token.record.finish;
        return session.finishRun({ finishId: finish.finishId, elapsedMs: finish.elapsedMs, defeats: finish.defeats });
      }).catch(() => {});
    } else if (!megaMode && !duel && !daily && !coop) { const unfinished = c8Run; G.C8MegaClaims.cancelUnfinished(unfinished).catch(() => {}); G.C8MegaClaims.cancel(); }
    // A co-op run that ended without a submittable finish is cancelled like a solo one, but only for the host: a guest's
    // cancelled admission cannot be claimed, so a slow or reloaded guest would lose a reward the host really earned. The
    // guest's slot frees itself through the admission lifetime instead.
    else if (coop && c8Run?.record?.mode === 'coop-host') G.C8MegaClaims.cancelUnfinished(c8Run).catch(() => {});
    if (ev) G.EventMode.afterRun(ev, ok).catch(() => {});
    if (en && G.EndlessUI) G.EndlessUI.afterRun(en, ok).catch(() => {});
    if (daily?.c8Claim) {
      if (ok) G.OnlineUI.afterRun({ time_s: Math.floor(time), kills: pl.kills, level: pl.level, rules: G.RULES_VERSION }, daily.c8Claim).catch(() => {});
      else G.C8MegaClaims.cancelUnfinished(daily.c8Claim).catch(() => {});
    } else if (daily && G.DailyUI) G.DailyUI.afterRun(daily, ok ? { time_s: Math.floor(time), kills: pl.kills, level: pl.level, rules: G.RULES_VERSION } : null).catch(() => {});
    } catch (error) {
      if (endingDuel) abortDuel(epoch, rewardGeneration);
      throw error;
    } finally {
      if (endingDuel) {
        if (G.DuelRewards?.end(rewardGeneration) && duelRun === endingDuel) duelRun = null;
      }
    }
  }

  /* Reject clearly impossible client runs using generous limits: simulation time outrunning wall time, replaced player methods, impossible health or combat multipliers, or debug shortcuts. Failed checks only suppress ranking submission; these checks are not server replay validation. */
  let runReal = 0, tampered = false;
  function clean() {
    if (G.MegaMode?.isPlayer(pl)) return false;
    if (tampered) return false;
    if (time > (performance.now() - runReal) / 1000 + 10) return false;
    if (nativeCoopHurt.has(pl) && pl.hurt !== nativeCoopHurt.get(pl)) return false;
    if (nativeCoopUi.has(pl) && G.UI.isOpen !== nativeCoopUi.get(pl)) return false;
    for (const k of ['hurt', 'update', 'heal', 'gainXp']) if (Object.prototype.hasOwnProperty.call(pl, k) &&
      !(k === 'hurt' && nativeCoopHurt.has(pl) && pl.hurt === nativeCoopHurt.get(pl))) return false;
    if (!isFinite(pl.hp) || !isFinite(pl.maxHp) || pl.hp > pl.maxHp + 1 || pl.maxHp > 50000) return false;
    if (pl.atkMul > 2000 || pl.spdMul > 25 || pl.cdMul < 0.03 || pl.level > 20 + time / 3) return false;
    return true;
  }

  // Level-up flow.

  function maybeLevelUp(restoredKeys = null) {
    if (pendingLevels <= 0 || state !== 'playing' || pl.evolving || (G.Coop.active && G.Coop.levelPending)) return;
    if (G.Coop.active) {
      // Cooperative cards share a round; the world keeps running during each choice.
      if (G.Coop.players().every(p => p.dead)) return;
      pendingLevels--;
      G.Coop.levelStart(pl.level);
      return;
    }
    // Never open level-up cards for a fallen partner, including same-frame XP collection.
    if (pl.dead) return;
    pendingLevels--;
    state = 'levelup';
    G.Audio.sfx('levelup');
    G.RunUI.showLevelUp(pl.level, restoredKeys ? G.LevelUp.restoreOffers(pl, restoredKeys) : G.LevelUp.offer(pl), card => {
      G.Audio.sfx('confirm');
      if (card) card.apply(pl);
      state = 'playing';
      afterLevelUp();
    }, false, { noAuto: !!restoredKeys || !!duelRun });
    if (duelRun) duelPickAt = Date.now();
  }

  // Bond choices.

  /* A legendary bond fuses existing moves. Keep it pending until enough unlinked moves exist. Reopen the choice after any overlapping pause or cooperative level-up screen closes. quiet suppresses notices while a choice is unavailable. */
  function offerBond(quiet = false) {
    if(pl&&pl.evolving)return;
    if (!pl || pl.bonds <= 0 || pl.dead || (state !== 'playing' && state !== 'held') || G.Rift.inArena) return;
    if (['scr-bond', 'scr-pause', 'scr-item', 'scr-levelup'].some(G.UI.isOpen)) return;
    // Leaving an offer does not spend the bond and does not reopen the window by itself; the next rift victory may ask again.
    if (bondDeferred) {
      if (quiet) return;
      bondDeferred = false;
    }
    const opt = pl.bondOptions();
    if (!opt) {
      if (!quiet) G.Spawner.say(G.L('text.5e9022b129'), 3, true);
      return;
    }
    // Report a local choice without holding the cooperative world.
    const token = {}; openBond = token;
    state = 'choice';
    if (G.Coop.active) G.Coop.holdStart();
    G.Audio.sfx('levelup');
    const endBondChoice = () => {
      if (openBond === token) openBond = null;
      if (state === 'choice') state = awayBy ? 'held' : 'playing';
      if (G.Coop.active) G.Coop.holdEnd();
      afterLevelUp();
    };
    G.RunUI.showBond(opt, picked => {
      const group = pl.fuse(picked, opt.group);
      G.Audio.sfx('legend');
      G.FX.ring(pl.x, pl.y, 8, 130, '#ff8ad8', 0.8, 6);
      G.FX.burst(pl.x, pl.y - pl.bodyH * 0.5, '#ffb3e6', 40, 240);
      G.Spawner.say(G.L('text.fd20e6e50b') + group.length + G.L('text.d0ec820ead'), 2.6, true);
      endBondChoice();
    }, () => {
      // Skip: no fuse, no cost. The bond stays with the player for the next offer.
      bondDeferred = true;
      G.Spawner.say(G.L('bond.kept'), 2.6, true);
      endBondChoice();
    });
  }

  // Pickup collection.

  const PICK_SFX = { egg: 'legend', xp: 'xp', xpBig: 'xp', coin: 'coin', heal: 'heal', bomb: 'break', magnet: 'confirm', ticket: 'shiny', ticket10: 'legend', item: 'legend' };

  function collectRiftPickups(collectAll = false) {
    const players = everyone().filter(player => !player.dead);
    if (!players.length) return false;
    const collect = extractionLocal ? extractionCollect : onCollect;
    G.Pickups.settle(players, (pickup, player) => collect(pickup, player, false), collectAll);
    return true;
  }

  /* Item choices (Pokeballs, Meowth, Ditto, Snorlax) pause the run. A choice that comes while level-up
     cards, a bond choice or another item choice is open waits in a queue and opens when that screen closes. */
  const choiceQ = [];
  let openItem = null;           // Open item choice while its screen is shown.
  function afterLevelUp() {
    if (state !== 'playing' && state !== 'held') return;
    // A live choice owns the head of the flow; do not rotate its pending FIFO.
    if (openItem) return;
    if (choiceQ.length) openChoice(choiceQ.shift());
  }
  /* A level-up may hide a live choice. Restore its existing cards and callback without rerolling or paying again. */
  function healChoice() {
    if (!openItem || G.UI.isOpen('scr-pick')) return;
    if (state !== 'choice' && state !== 'playing' && state !== 'held') return;
    state = 'choice';
    if (G.Coop.active) G.Coop.holdStart();
    G.UI.show('scr-pick');
  }
  /* show(done) renders a choice screen and calls done() once when it closes. */
  let keyGuard = false;
  function openChoice(show, recipe = null) {
    if (recipe) show.duelRecipe = recipe;
    if (!pl || pl.dead) return;
    if (openItem || state === 'levelup' || G.UI.isOpen('scr-levelup') || (state !== 'playing' && state !== 'held')) { choiceQ.push(show); return; }
    state = 'choice';
    if (G.Coop.active) G.Coop.holdStart();
    const token = { show, closed: false };
    openItem = token;
    show(() => {
      if (token.closed || openItem !== token) return;
      token.closed = true; openItem = null; keyGuard = true;   // The key that closed the screen must not pause the run.
      if (state === 'choice') state = awayBy ? 'held' : 'playing';
      if (G.Coop.active) G.Coop.holdEnd();
      afterLevelUp();
    });
  }

  /* Rare Candy: n whole levels right away. */
  function grantLevels(n) {
    if (!pl) return;
    let need = pl.xpNext - pl.xp;
    for (let i = 1; i < n; i++) need += G.Player.xpFor(pl.level + i);
    pendingLevels += pl.gainXp(need / (pl.xpMul || 1) + 0.001);
  }

  /* @param who Player who collected the item, possibly a cooperative teammate. */
  function onCollect(p, who = pl, allowMagnetPull = true) {
    if (failedDuel) return;
    const mine = who === pl;
    if (G.Coop.active && !G.Coop.isHost) {
      // A replicated host item uses the effect chosen by the host.
      if (mine) G.Audio.sfx(PICK_SFX[p.kind]);
      return;
    }
    if (G.Coop.active) G.Coop.collected(p, who, allowMagnetPull);
    if (mine || p.kind === 'bomb') G.Audio.sfx(PICK_SFX[p.kind]);
    if (p.kind === 'xp' || p.kind === 'xpBig') {
      pendingLevels += pl.gainXp(p.value * (G.Coop.active ? G.Coop.xpFactor() : 1));
      return;
    }
    if (duelRun && (p.kind === 'egg' || p.kind === 'ticket' || p.kind === 'ticket10')) return;   // D-1: no ordinary loot
    if (p.kind === 'egg') {
      G.Eggs.collect(p.value); G.UI.toast(G.L('eggs.collected')); return;
    }
    if (p.kind === 'coin') {
      const got = G.Balls.gold(pl, p.value);
      G.FX.dmgText(who.x, who.y - who.bodyH - 6, '+' + got, '#ffd23f');
      return;
    }
    // A dropped Pokeball (bosses, mini-bosses, chests): free choice; value = rarity boost.
    if (p.kind === 'item') {
      if (mine) G.Balls.open({ free: true, boost: p.value | 0 });
      return;
    }
    if (p.kind === 'ticket' || p.kind === 'ticket10') {
      if (p.kind === 'ticket') pl.t1++; else pl.t10++;
      const src = (pl.tkSrc = pl.tkSrc || {})[p.src || 'other'] = pl.tkSrc[p.src || 'other'] || { t1: 0, t10: 0 };   // Run summary: tickets by source.
      if (p.kind === 'ticket') src.t1++; else src.t10++;
      bankTickets();
      G.FX.dmgText(who.x, who.y - who.bodyH - 8, p.kind === 'ticket' ? G.L('text.d45ccb7768') : G.L('text.418c9fa258'), p.kind === 'ticket' ? '#ffd23f' : '#d9a6ff', true);
      G.FX.ring(who.x, who.y, 6, 50, p.kind === 'ticket' ? '#ffd23f' : '#c47bff', 0.4, 3);
      return;
    }
    if (p.kind === 'heal') {
      if (mine) pl.heal(pl.maxHp * 0.3);
      G.FX.ring(who.x, who.y, 6, 60, '#5fe08a', 0.4, 3);
      return;
    }
    if (p.kind === 'magnet') {
      if (allowMagnetPull) G.Pickups.pullAll();
      G.FX.ring(who.x, who.y, 10, 420, '#ff9ed8', 0.6, 4);
      return;
    }
    if (p.kind === 'bomb') {
      if (G.U.dist2(who.x, who.y, pl.x, pl.y) < 500 * 500) G.Camera.kick(0.8);
      // 1.15a: the bomb hits the base 100 % view, whatever the view zoom.
      const R = G.Camera.baseOuterRadius();
      G.FX.ring(who.x, who.y, 20, R, '#ff7b3d', 0.5, 6);
      for (const e of G.EnemyMgr.all()) {
        if (mine ? !G.Camera.baseSees(e.x, e.y, 0) : G.U.dist2(e.x, e.y, who.x, who.y) > R * R) continue;
        e.hurt(60 + pl.level * 14, '#ff7b3d', e.x - who.x, e.y - who.y, 160);
      }
    }
  }

  // Keyboard controls.

  function handleKeys() {
    if(extractionLocal&&state!=='levelup'){if(G.Input.action("dash"))pl.dash();if(G.Input.action("pause"))extractionLocal.onSuspend("pause");return;}
    if (megaPause) return;
    if (keyGuard) { keyGuard = false; return; }
    if (state === 'riftintro') return;
    if (G.SettingsUI.isOpen) { if (G.Input.tap('escape')) G.SettingsUI.close(); return; }
    // Space, Enter or Esc can skip the Judgment animation when allowed.
    if (G.Judgment.cinematic && state === 'playing') {
      if (['space', 'enter', 'escape'].some(k => G.Input.tap(k))) G.Judgment.skip();
      return;
    }
    if (state === 'levelup') {
      // Ban mode first, so B then a digit in the same frame bans that card.
      if (G.Input.tap('keyb')) G.RunUI.toggleBan();
      if (G.Input.tap('keyr')) G.RunUI.reroll();
      if (G.Input.tap('keys') && G.RunUI.openFor() > 0.5) G.RunUI.skip();   // S also walks down.
      for (let i = 0; i < 4; i++) {
        if (G.Input.tap('digit' + (i + 1)) || G.Input.tap('numpad' + (i + 1))) G.RunUI.pick(i);
      }
      return;
    }
    // The bond and item windows take their digits in js/ui/run-ui.js (one keydown listener); the loop only stays out.
    if (G.UI.isOpen('scr-bond') || G.UI.isOpen('scr-item')) return;
    if (state === 'ui') {
      // Esc returns from a menu sub-screen to the main menu.
      if (G.Input.tap('escape') && !G.UI.isOpen('scr-profile') && ['scr-dex', 'scr-upgrades', 'scr-gacha', 'scr-friends', 'scr-rank', 'scr-goals'].some(G.UI.isOpen)
          && document.getElementById('pull-fx').classList.contains('hidden')) {
        if (G.UI_V2_ENABLED !== true || !G.UIV2.leavePicker()) G.MenuUI.open();
      }
      return;
    }
    if (G.Input.tap('space') && state === 'playing') pl.dash();
    // 1.4: the full map closes with M or Esc.
    if (G.HudMap.open && (G.Input.tap('keym') || G.Input.tap('escape'))) { toggleMap(); return; }
    if (G.Input.tap('keym') && state === 'playing') { toggleMap(); return; }
    if (G.Input.tap('escape') || G.Input.tap('keyp')) {
      // UI v2: Esc inside a pause sub-screen returns to the pause menu in every active run. Co-op and duels keep
      // state 'playing' under their local pause, so the open screen decides; a finished run stays in its results.
      if ((G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) && (state === 'playing' || state === 'paused') && (G.SettingsUI.isOpen || G.MovesUI.inRun)) {
        if (G.Input.tap('escape')) { if (G.SettingsUI.isOpen) G.SettingsUI.close(); else G.MovesUI.close(); }
        return;
      }
      togglePause(); return;
    }
    if (state !== 'playing' || !pl) return;

  }

  // Main loop.

  let deathT = 0;
  let finaleEpoch = 0;   // T040: the run whose regional finale was won; it ends at the start of its next frame

  let frameDt = 0, speedK = 1;
  let fpsShown = 60, fpsAcc = 0, fpsN = 0;
  // Request the next frame before processing so a mid-frame failure cannot stop scheduling.
  // Keep the simulation recoverable after an update error instead of freezing until reload.
  // A rift opening previously exposed this unrecoverable state.
  // Repeated frame failures trigger recovery.
  // After roughly three seconds of repeated frame failures, finish and save the run
  // including records and ranking state instead of leaving a black screen.
  let loopErrs = 0, errRun = 0, lastTick = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    // Battery saver caps the loop at 30 frames per second; skipped frames do no work.
    if (G.Settings.get('battery') && ts - lastTick < 1000 / 30 - 2) return;
    lastTick = ts;
    try { frame(ts); errRun = 0; }
    catch (e) {
      if (loopErrs++ < 5) console.error('[Game] frame failed:', e);
      G.Input.endFrame();
      if (++errRun === 180 && pl && state !== 'ui' && state !== 'over') {
        try {
          G.UI.hideAll();
          quitRun();
          G.UI.toast(G.L('text.1fc1a89452'), 5000);
        } catch (e2) { console.error(G.L('text.3aa5116f08'), e2); }
      }
    }
  }

  // Owned solo presentation state: never release a pause acquired by another screen or run.
  let megaPause = null;
  function acquireMegaPause(player) {
    if (megaPause || state !== 'playing' || player !== pl || !pl || pl.dead || pl.evolving ||
        G.Coop.active || dailyRun || eventRun || duelRun || trainingRun) return null;
    const epoch = runEpoch;
    const token = Object.freeze({
      active: () => megaPause === token && state === 'megaevolution' && pl === player &&
        runEpoch === epoch && !G.Coop.active,
      release() {
        if (megaPause !== token) return;
        megaPause = null;
        if (state === 'megaevolution' && pl === player && runEpoch === epoch) state = 'playing';
        frameDt = 0;
        G.Touch.reset(); G.Input.discardGameplay();
      }
    });
    megaPause = token; state = 'megaevolution'; frameDt = 0;
    G.Touch.reset(); G.Input.discardGameplay();
    return token;
  }

  let presentationDt = 0;
  let coopStartNotice = null;
  function syncCoopStartNotice() {
    // Co-op opens its local pause menu without changing the simulation state.
    const pending = state === 'playing' && G.Coop.active && G.Coop.startPending &&
      !G.UI.isOpen('scr-pause') && !G.UI.isOpen('scr-menu');
    if (pending && !coopStartNotice) {
      coopStartNotice = document.createElement('div');
      coopStartNotice.id = 'coop-start-notice';
      coopStartNotice.setAttribute('role', 'status');
      coopStartNotice.setAttribute('aria-live', 'polite');
      coopStartNotice.style.cssText = 'position:fixed;left:50%;top:35%;transform:translateX(-50%);z-index:9000;padding:14px 20px;border-radius:8px;background:rgba(0,0,0,.88);color:#fff;font:700 18px sans-serif;pointer-events:none;text-align:center';
      document.body.appendChild(coopStartNotice);
    }
    if (coopStartNotice) {
      coopStartNotice.hidden = !pending;
      if (pending) coopStartNotice.textContent = G.L('coop.ui.waitingPartner');
    }
  }
  function frame(ts) {
    syncCoopStartNotice();
    const real = (ts - last) / 1000 || 0;
    const dt = Math.min(1 / 30, real) * speedK;
    last = ts;
    if (state === 'playing') G.Settings.sample(real);
    // Limit drawing only: input, simulation and network retain their original cadence.
    const drawFrame = !G.W49Presentation || G.W49Presentation.allowFrame(ts, G.Settings.get('fpsLimit'));
    presentationDt += dt;
    fpsAcc += real; if (drawFrame) fpsN++;
    if (fpsAcc >= 0.5) { fpsShown = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
    // A duel keeps running while its level-up cards are open (owner, 03.11), like a co-op choice round.
    const coopChoice = () => G.Coop.active && !awayBy && ['levelup', 'choice'].includes(state) || !!duelRun && state === 'levelup';
    // Weather particles advance by active time accumulated since the last draw.
    frameDt += state === 'playing' || coopChoice() ? dt : 0;

    const megaPausedFrame = !!megaPause;
    // The presentation consumes wall-frame time even when simulation/drawing is paused or slowed.
    G.MegaSequence?.update(Math.max(0, Math.min(1 / 30, real)));
    if (!megaPausedFrame && !G.SoloRun?.holding) {
      healChoice(); handleKeys();
      if (state === 'playing' && choiceQ.length) afterLevelUp();
      if (state === 'playing' || coopChoice()) update(dt);
      else if (pl && state !== 'ui') { G.FX.update(dt * 0.25); pl.anim.update(dt * 0.25); }
    }
    G.SoloRun?.tick();
    // Network processing continues while level-up cards are open.
    if (G.Coop.active && pl && state !== 'ui' && state !== 'over') G.Coop.tick(dt);
    // A duel player who stays on the level-up cards gets the first card after PICK_MS, as in co-op (owner, 03.11).
    if (duelRun && state === 'levelup' && duelPickAt && Date.now() - duelPickAt >= G.Coop.PICK_MS) {
      duelPickAt = 0;
      // An armed ban would spend a ban on the first card instead of picking it.
      if (G.UI.$('cards').classList.contains('banning')) G.RunUI.toggleBan();
      coopApi.autoPick();
    }

    if (drawFrame) {
      G.SoloRun?.presentation(true);
      try {if (pl && state !== 'ui') render(); else Backdrop.render(ctx, w, h, dpr, presentationDt);}
      finally {G.SoloRun?.presentation(false);}
      presentationDt = 0; frameDt = 0;
    }
    G.UI.tick(dt);

    G.Input.endFrame();
  }

  function update(dt) {
    if (extractionLocal) { tickLocalExtraction(dt); return; }
    if (G.C8MegaClaims.waiting) return; // Descriptor simulation time stays fixed until the native arm.
    const coop = G.Coop.active;
    // Keep the world at its initial state until every remaining guest has entered.
    // The outer frame still renders and ticks Coop, including start retries and disconnects.
    if (coop && G.Coop.startPending) return;
    if (coop) G.Coop.interpolate();
    // Solo evolution pauses simulation, not just the player's movement.
    // Level-up cards wait until the transformation is visible and complete.
    if(pl.evolving&&!coop){
      pl.tickEvolution(dt);G.FX.update(dt);G.Camera.follow(pl.x,pl.y,dt);
      if(!pl.evolving)maybeLevelUp();
      return;
    }
    if (flashT > 0) flashT -= dt;
    // Judgment pauses all other simulation during its cinematic.
    if (G.Judgment.cinematic) {
      G.Judgment.cineTick(dt);
      pl.anim.update(dt);
      if (coop) for (const p of G.Coop.puppets()) p.netUpdate(dt);
      G.World.update(dt, G.Camera);
      G.FX.update(dt);
      G.Audio.music(G.Judgment.music);
      return;
    }
    // T040: the regional finale victory ends an ordinary solo run (js/systems/boss-final.js); it wins over a same-frame faint.
    if (finaleEpoch && finaleEpoch === runEpoch && !coop) { finaleEpoch = 0; endRun(false, false, true); return; }
    // Let the Faint animation finish before showing the run summary.
    // Falling inside a rift returns the player to the regional map instead.
    if (pl.dead && !coop && !G.Rift.inArena) {
      deathT += dt;
      pl.update(dt);
      G.EnemyMgr.update(dt * 0.3, pl);
      G.FX.update(dt);
      G.Camera.follow(pl.x, pl.y, dt);
      if (deathT > 1.3) { deathT = 0; endRun(true); }
      return;
    }
    time += dt;
    G.KoMega?.update(pl, time);
    // An ordinary run finishes on its own at the board's time limit, in game time like the clock above (pause, hidden
    // tab, cards, evolution and the Judgment cinematic do not count). The event and the Daily keep their own limits;
    // in co-op only the host's clock ends the run, for everyone.
    if (time >= RUN_MAX_S && !dailyRun && !eventRun && !endlessRun && (!coop || G.Coop.isHost)) {
      time = RUN_MAX_S;
      if (coop) G.Coop.over(Object.assign(summary(), { why: 'time' }));
      endRun(false, true);
      return;
    }
    if(runRegion)G.World.setRegionTime(time);

    const b = Math.floor(time / 240);
    if (!runRegion && !G.PROTO.singleWorld && b !== biome && !G.Rift.inArena && !G.Judgment.active) {
      biome = b;
      G.World.setBiome(b);
      G.Audio.sfx('biome');
      G.Spawner.say('— ' + G.World.biomeName() + ' —', 3);
      G.FX.ring(pl.x, pl.y, 10, G.Camera.outerRadius(), '#ffffff', 0.7, 6);
    }

    // While a duel level-up is open the partner stands still and cannot be hurt, as in a co-op choice (owner, 03.11).
    // Under the duel pause menu the partner also stands still but stays vulnerable (owner, 03.11).
    const duelChoosing = !!duelRun && state === 'levelup';
    pl.frozen = coop && (coopChoosing() || G.UI.isOpen('scr-pause')) || duelChoosing || !!duelRun && G.UI.isOpen('scr-pause');
    if (coop && coopChoosing() || duelChoosing) pl.invuln = Math.max(pl.invuln, dt + 0.1);
    pl.update(dt);
    if (coop) {
      for (const p of G.Coop.puppets()) { p.netUpdate(dt); G.Combat.ghostOrbit(p, dt, time); }
      // The co-op layer owns the revive window (REVIVE_MS, host-authoritative), so the host must not also run
      // the legacy local timer: two clocks raised a teammate twice or lost the raise. A guest keeps the local
      // tick only as presentation; the host's result still overrides it.
      if (pl.dead && !G.Coop.isHost) reviveTick(dt);
    }
    // A host that lies down past its window (flag on) watches the nearest standing teammate while the world keeps running.
    const spectated = coop ? G.Coop.spectate?.() : null;
    G.Camera.follow(spectated ? spectated.x : pl.x, spectated ? spectated.y : pl.y, dt);
    G.World.update(dt, G.Camera);

    const all = everyone();
    // T036: the Endless mode owns spawning like the event mode, and skips rifts, Judgment and map events the same way.
    const en = !coop && !!(G.Endless && G.Endless.active);
    const ev = !!(G.EventMode && G.EventMode.active) || en;
    if (!coop || G.Coop.isHost) {
      G.Path.update(dt, all);
      // The event mode owns spawning; it ends the run at its time ceiling.
      if (en) G.Endless.update(dt, pl, time);
      else if (ev) { if (G.EventMode.update(dt, pl, time)) { endRun(false); return; } }
      else G.Spawner.update(dt, all, time);
    }
    else G.Spawner.tickBanner(dt);
    G.EnemyMgr.update(dt, all);
    G.EnemyMgr.rebuildGrid();
    G.FX.owned(true);
    G.Combat.tick(dt, pl, time);
    G.Projectiles.update(dt, pl, G.EnemyMgr.all());
    G.Combat.resolve(dt, pl, time);
    G.Combat.updateFields(dt);
    G.FX.owned(false);
    G.Pickups.update(dt, all, onCollect);
    // T037: a solo evolution branch sheet opened by this pickup stops the rest of the tick (hazards, rifts, events), as evolution does.
    if((pl.evolving||G.EvoBranch?.holds(pl))&&!coop)return;
    G.Hazards.update(dt);
    G.Interact.update(dt, pl);
    G.MapObj.update(dt, pl, time);
    G.Mega.update(dt);
    // Rifts, Judgment and map events do not run in the event mode.
    if (!ev) G.Rift.update(dt, pl, time);
    if (state === 'riftintro') return;
    if (!ev) G.Judgment.update(dt, pl, time);
    G.Eggs.noteJudgment(pl);
    if (!ev) G.Events.update(dt, all, time);
    G.Weather.update(dt, time, pl);
    G.FX.update(dt);

    G.Audio.music(G.Judgment.active ? G.Judgment.music : G.Rift.inArena ? 'rift' : G.EnemyMgr.bossAlive() ? 'boss' : G.BIOME_MUSIC[runRegion?0:biome % G.BIOME_MUSIC.length]);
    if(runRegion&&!ev&&!duelRun&&pl.level>regionLevel){regionLevel=pl.level;G.Regions.record(runRegion,pl.level);}
    if (!coop || G.Coop.isHost) maybeLevelUp();
    if (pl.bonds > 0) offerBond(true);
    if (G.Coop.isHost) checkAllDown(dt);
  }

  /* Nearby cooperative teammates gradually revive a fallen player. */
  function reviveTick(dt) {
    const helper = G.Coop.puppets().some(p => !p.dead && G.U.dist2(p.x, p.y, pl.x, pl.y) < 56 * 56);
    pl.reviveT = helper ? (pl.reviveT || 0) + dt : Math.max(0, (pl.reviveT || 0) - dt * 0.5);
    if (pl.reviveT >= G.Player.REVIVE_TIME) pl.revive(0.5);
  }

  /* The host ends the group run after the last player's Faint animation. */
  function checkAllDown(dt) {
    // No extra "down pending" guard here: that flag is true exactly when every dead player owns a down window,
    // which is precisely the case this check must end, so the guard would make the check unreachable and let a
    // total wipe run into DOWN_MS. A downed player still counts as dead in this code base (`isDown` reads the same
    // flag), so a wipe with every down window open is ended here after 1.6 s; only a live teammate keeps
    // `every(dead)` false and resets the timer.
    // A teammate inside its reconnect grace (slot held, no frames, e.g. a guest reloading the page) is not a
    // confirmed death: hold the wipe timer until it returns or its slot actually closes (G.Coop.unreachable).
    if (G.Rift.inArena || G.Coop.unreachable?.() || !G.Coop.players().every(p => p.dead)) { deathT = 0; return; }
    deathT += dt;
    if (deathT > 1.6) {
      deathT = 0;
      G.Coop.over(summary());
      endRun(true);
    }
  }

  // Rendering.

  function drawScene(cam, extra) {
    const t = performance.now() / 1000;
    G.World.drawGround(ctx, cam);
    G.World.drawLiquid(ctx, cam, t);
    if(extractionLocal)extractionLocal.drawFx("ground",ctx,cam);
    G.Hazards.draw(ctx);
    if (!G.Settings.get('hideAttacks')) G.Combat.drawGroundFields(ctx);
    G.FX.drawUnder(ctx);
    G.Pickups.draw(ctx);

    // Sort props, enemies and players by their foot Y coordinate.
    const items = [];
    // Flat props, such as springs and traps, render below other entities.
    for (const p of G.World.visibleProps(cam)) items.push({ y: p.flat ? p.y - 4000 : p.y, prop: p });
    for (const e of G.EnemyMgr.drawables(cam)) items.push({ y: G.Coop?.renderPose?.(e)?.y ?? e.y, ent: e });
    for (const e of extra) items.push({ y: G.Coop?.renderPose?.(e)?.y ?? e.y, ent: e });
    const rift = G.Rift.drawable();
    if (rift) items.push({ y: rift.y, ent: rift });
    const arceus = pl && state !== 'ui' ? G.Judgment.drawable() : null;
    if (arceus) items.push({ y: arceus.y, ent: arceus });
    if (pl && state !== 'ui') for (const d of G.Events.drawables()) items.push({ y: d.y, ent: d });
    if (pl && state !== 'ui') for (const d of G.MapObj.drawables()) items.push({ y: d.y, ent: d });
    if (pl && state !== 'ui') for (const d of G.Mega.drawables()) items.push({ y: d.y, ent: d });
    if (pl && state !== 'ui' && G.EventMode) for (const d of G.EventMode.drawables()) items.push({ y: d.y, ent: d });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) {
      if (it.prop) G.World.drawProp(ctx, it.prop, t);
      else it.ent.draw(ctx);
    }
  }

  function render() {
    G.MegaCalendarUI.runControl();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    ctx.scale(G.Camera.scale, G.Camera.scale);
    G.Camera.apply(ctx);
    // 1.2: a Ghost Night run is played on the night ground of the menu (G.EventTheme.GROUND); the tint lives only for this
    // frame and only while the event mode is on, so it ends with the run (finish, quit, abandon) and never reaches other runs.
    // 1.3.3: no tint while the night theme is switched off (G.EventTheme.enabled).
    G.World.groundTint = G.EventMode && G.EventMode.active && G.EventTheme && G.EventTheme.enabled ? G.EventTheme.GROUND : null;
    // The local player is drawn after every world FX layer so skill and Mega effects never cover its sprite.
    drawScene(G.Camera, G.Coop.active ? G.Coop.puppets() : []);
    G.World.groundTint = null;
    if(extractionLocal)extractionLocal.drawFx("air",ctx,G.Camera);
    G.Projectiles.draw(ctx);
    if (!G.Settings.get('hideAttacks')) G.Combat.drawAirFields(ctx);
    // Minimum live-contact cues stay visible even when friendly attack effects are hidden.
    G.MegaGameplay?.drawContactCues?.(ctx);
    G.FX.draw(ctx);
    pl.draw?.(ctx);
    G.Judgment.drawAir(ctx);
    ctx.restore();

    G.Weather.draw(ctx, w, h, frameDt);
    if (G.EventMode) G.EventMode.drawDark(ctx, w, h, pl);
    G.World.drawVignette(ctx, w, h);
    pl.drawEvolution(ctx,w,h);
    G.KoMegaFx?.draw(ctx,w,h,pl,frameDt);
    G.MegaSequence?.draw(ctx,w,h);
    if (!G.Judgment.cinematic) {
      // In the full-screen Telegram Mini App the HUD starts below Telegram's header and right of a side cut-out;
      // right and bottom edges stay where they are (see js/core/tg.js and G.Touch.safeArea).
      const o = G.TG ? G.TG.hudOrigin() : null;
      if (o) { ctx.save(); ctx.translate(o.x, o.y); G.Touch.origin(o.x, o.y); }
      G.HUD.draw(ctx, w - (o ? o.x : 0), h - (o ? o.y : 0), pl, st);
      G.MapObj.drawScreen(ctx, w - (o ? o.x : 0), h - (o ? o.y : 0));
      if (G.EventMode) G.EventMode.drawScreen(ctx, w - (o ? o.x : 0), h - (o ? o.y : 0), pl);
      if (G.Endless) G.Endless.drawScreen(ctx, w - (o ? o.x : 0), h - (o ? o.y : 0));
      if (o) { ctx.restore(); G.Touch.origin(0, 0); }
    }
    G.KoMegaFx?.drawFlash(ctx, w, h, frameDt);
    G.Judgment.drawOverlay(ctx, w, h);
    G.Touch.draw(ctx);
    if (G.Settings.get('fps')) {
      ctx.save();
      ctx.font = '700 11px Pixelify, monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = fpsShown >= 50 ? '#5fe08a' : fpsShown >= 30 ? '#ffd23f' : '#ff5f6d';
      ctx.fillText(fpsShown + G.L('text.96b6d46dcd'), w - 10, h - 8);
      ctx.restore();
    }
    if (flashT > 0 && !G.Settings.get('reduceMotion')) {
      ctx.save();
      // Reduced flashes limits the screen flash to one third.
      ctx.globalAlpha = Math.min(1, flashT / flashDur * 1.4) * (G.Settings.get('calm') ? 0.3 : 1);
      ctx.fillStyle = flashCol;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    const waitingEncounter = G.C8MegaClaims.waitingEncounter;
    if (waitingEncounter) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.font = '700 18px Pixelify, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = waitingEncounter === 'rift' ? G.L('c8.wait.rift') : G.L('c8.wait.boss');
      ctx.fillText(label, w / 2, h / 2, Math.max(1, w - 32));
      ctx.restore();
    }
  }

  // Menu backdrop.

  /* Render the actual world with wandering wild creatures and a drifting camera, giving the menu the same visual style as gameplay. */
  const Backdrop = (() => {
    let wanderers = [], t = 0, ready = false, biomeT = 0, bi = 0;
    const CAST = G.DEX.filter(p => G.SPRITE_META[p.dex]).map(p => p.dex);
    // Ghost Night (G.EventTheme): only ghost and dark species walk the backdrop while the event window is live.
    const cast = () => (G.EventTheme && G.EventTheme.on && G.EventTheme.backdropCast && G.EventTheme.backdropCast()) || CAST;

    function replaceWanderers(next) {
      const retained = new Set(next.map(wd => wd.anim));
      for (const anim of new Set(wanderers.map(wd => wd.anim))) if (!retained.has(anim)) anim.dispose();
      wanderers = next;
    }

    function init() {
      G.World.reset(4242);
      G.World.setBiome(0, true);
      G.Camera.x = 0; G.Camera.y = 0;
      // Retain the on-screen population while selecting from the complete roster.
      replaceWanderers(G.U.fxPickN(cast(), 20).map(dex => spawn(dex, true)));
      ready = true;
    }

    function spawn(dex, anywhere) {
      const a = new G.Sprites.Animator(dex, 1, false, G.Sprites.createScope());
      const r = G.Sprites.bodyRadius(dex);
      let x = 0, y = 0;
      for (let i = 0; i < 20; i++) {
        x = G.Camera.x + G.U.fxRand(-1, 1) * (anywhere ? G.Camera.w * 0.6 : G.Camera.w * 0.7);
        y = G.Camera.y + G.U.fxRand(-1, 1) * (anywhere ? G.Camera.h * 0.6 : G.Camera.h * 0.7);
        if (G.World.isFree(x, y, r)) break;
      }
      return { dex, anim: a, x, y, r, vx: 0, vy: 0, t: 0, draw(ctx) {
        G.Sprites.drawShadow(ctx, this.dex, this.x, this.y);
        this.anim.draw(ctx, this.x, this.y);
      } };
    }

    function step(dt) {
      t += dt;
      G.World.update(dt, G.Camera);
      // Slow camera drift.
      G.Camera.x += Math.cos(t * 0.05) * 14 * dt;
      G.Camera.y += Math.sin(t * 0.037) * 10 * dt;
      G.Camera.follow(G.Camera.x, G.Camera.y, dt);

      biomeT += dt;
      if (!G.PROTO.singleWorld && biomeT > 30) { biomeT = 0; bi = (bi + 1) % 3; G.World.setBiome(bi); }

      for (const wd of wanderers) {
        wd.t -= dt;
        if (wd.t <= 0) {
          // Wander, rest or occasionally play an attack animation.
          wd.t = G.U.fxRand(1, 3.5);
          const r = G.U.fxRandom();
          if (r < 0.55) {
            const a = G.U.fxRandom() * 6.2832, s = G.U.fxRand(25, 55);
            wd.vx = Math.cos(a) * s; wd.vy = Math.sin(a) * s;
          } else {
            wd.vx = wd.vy = 0;
            if (r > 0.85) wd.anim.play(G.U.fxPick(['Attack', 'Shoot', 'Charge']));
          }
        }
        wd.x += wd.vx * dt; wd.y += wd.vy * dt;
        G.World.collide(wd);
        const moving = Math.abs(wd.vx) + Math.abs(wd.vy) > 1;
        if (moving) wd.anim.dir = G.Sprites.dirFromAngle(Math.atan2(wd.vy, wd.vx));
        wd.anim.loop(moving ? 'Walk' : 'Idle');
        wd.anim.update(dt);
        // Replace wanderers that leave the camera view.
        if (!G.Camera.sees(wd.x, wd.y, 120)) {
          const replacement = spawn(G.U.fxPick(cast()), false);
          wd.anim.dispose();
          Object.assign(wd, replacement);
        }
      }
    }

    function render(ctx, w, h, dpr, dt) {
      if (!ready) return;
      step(dt);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.scale(G.Camera.scale, G.Camera.scale);
      G.Camera.apply(ctx);
      // Ghost Night darkens the menu ground; of the runs only an event run sets the tint (render below).
      G.World.groundTint = G.EventTheme && G.EventTheme.on && G.EventTheme.GROUND;
      drawScene(G.Camera, wanderers);
      G.World.groundTint = null;
      ctx.restore();
      G.World.drawVignette(ctx, w, h);
    }

    /* Restore the menu world after returning from a run. */
    function restore() {
      G.World.reset(4242);
      G.World.setBiome(bi, true);
      G.FX.clear(); G.Projectiles.clear(); G.Combat.clearFields(); G.EnemyMgr.clear(); G.Pickups.clear();
      replaceWanderers(G.U.fxPickN(cast(), 20).map(dex => spawn(dex, true)));
    }

    /* A new cast in place (the event theme switched on or off); the camera and the world stay. */
    function recast() { if (ready) replaceWanderers(G.U.fxPickN(cast(), 20).map(dex => spawn(dex, true))); }

    return { init, render, restore, recast, dexes: () => wanderers.map(o => o.dex) };
  })();

  // Extraction host (S1b). Actual Player/Combat/World functions; no ordinary run admission/end settlement. Inert while extractionLocal is null.
  function beginLocalExtraction(request) {
    if (G.ExtractionHost?.installed !== true || G.Cloud?.extractionEnabled !== true) throw Error('EXTRACTION_UNAVAILABLE');
    if (extractionLocal || !['ui','over'].includes(state) || !request || !Number.isSafeInteger(request.run?.runId) || request.run.status !== 'active' || !Number.isFinite(request.spawn?.x) || !Number.isFinite(request.spawn?.y) || typeof request.afterTick !== 'function' || typeof request.onSuspend !== 'function' || typeof request.beforeTick !== 'function' || typeof request.isTerminal !== 'function') throw Error('LOCAL_EXTRACTION_ADMISSION');
    const mon = G.DEX_BY[G.DB.save?.partner];
    if (!mon || !G.DB.owns(mon.dex)) throw Error('LOCAL_OWNED_PARTNER_REQUIRED');
    for(const [o,key]of [[G.Stars,'mods'],[G.MapObj,'reset'],[G.Spawner,'reset'],[G.Player?.prototype,'update'],[G.World,'reset'],[G.RunStats,'reset']])if(typeof o?.[key]!=="function")throw Error("LOCAL_NATIVE_PORT_REQUIRED:"+key);
    const previous={player:pl,state,time,region:runRegion,biome,pendingLevels,deathT,dailyRun,eventRun,duelRun,trainingRun,caught,choiceQ:choiceQ.slice(),openItem};let created=null;
    // Admission clears the menu world and the ordinary-run scalars. Failure and dispose put them back (the menu world via the same Backdrop.restore() an ordinary return uses).
    const restoreRunScalars=keepPlayer=>{time=previous.time;runRegion=previous.region;biome=previous.biome;pendingLevels=previous.pendingLevels;deathT=previous.deathT;dailyRun=previous.dailyRun;eventRun=previous.eventRun;duelRun=previous.duelRun;trainingRun=previous.trainingRun;caught=previous.caught;choiceQ.length=0;choiceQ.push(...previous.choiceQ);openItem=previous.openItem;if(!keepPlayer)pl=previous.player;};
    try{
    G.UI.hideAll();G.UI.chrome(false);
    G.FX.clear();G.Projectiles.clear();G.Combat.clearFields();G.EnemyMgr.clear();G.Pickups.clear();
    G.Path.clear();G.Hazards.clear();G.Rift.reset();G.Judgment.reset();G.Events.reset();G.Weather.reset();G.Balls.reset();G.Mega.reset();
    runRegion='hoenn';biome=G.Tiles.REGION_BIOMES[runRegion];
    // Terrain is the exact accepted C4 authored seed; the admitted seed owns server chest layout.
    G.World.reset(request.terrainSeed,runRegion);G.World.setBiome(biome,true);
    if(typeof request.preparePlacement!=="function")throw Error("PLACEMENT_INITIALIZER_PORT_REQUIRED");
    request.preparePlacement(G.World,(request.terrainSeed|0)||1);
    G.Spawner.reset(runRegion);
    time=0;pendingLevels=0;deathT=0;dailyRun=null;eventRun=null;duelRun=null;trainingRun=false;
    runEpoch++;G.MegaRegionClient?.captureRun?.(runEpoch);pl=new G.Player(mon,G.Upgrades.perks(G.Eco.lab(G.DB.save)),!!G.DB.save.partnerShiny&&G.DB.ownsShiny(mon.dex),{critical:true});
    created=pl;pl.mods.species=G.SpeciesUpgrades?G.SpeciesUpgrades.perks(G.DB.speciesOf(mon.dex)).species:{};pl.mods.partner=G.Stars.mods(G.DB.save,mon.dex);Object.assign(pl.mods,G.IvEv?G.IvEv.groups(G.DB.save,mon.dex):{});pl.refreshStats();pl.hp=pl.maxHp;pl.x=request.spawn.x;pl.y=request.spawn.y;pl.addMove(G.startMoveOf(mon.dex));G.Eco.resetRunCounters(pl);G.RunStats.reset();
    G.World.setRegionTime(0);G.Camera.x=pl.x;G.Camera.y=pl.y;G.Camera.shake=0;
    caught=[];choiceQ.length=0;openItem=null;extractionLocal=request;state='playing';G.MapObj.reset(pl);
    G.Sprites.preload([mon.dex],8000,pl.shiny);
    return Object.freeze({player:pl,runEpoch,dispose(){if(extractionLocal!==request)return;extractionLocal=null;state='ui';pl.disposeVisuals();restoreRunScalars(true);G.FX.clear();G.Projectiles.clear();G.Combat.clearFields();G.EnemyMgr.clear();G.Pickups.clear();Backdrop.restore();G.UI.chrome(true);G.MenuUI.open();},stop(){if(extractionLocal===request)request.onSuspend('leave');}});
    }catch(error){extractionLocal=null;created?.disposeVisuals();restoreRunScalars(false);state=previous.state;try{Backdrop.restore();}catch{}G.UI.chrome(true);G.MenuUI.open();throw error;}
  }
  function extractionCollect(p, who = pl, allowMagnetPull = true){const k=p.kind;if(k==='xp'||k==='xpBig'){G.Audio.sfx(PICK_SFX[k]);pendingLevels+=pl.gainXp(p.value);return;}if(k==='heal'||k==='magnet'||k==='bomb')onCollect(p,who,allowMagnetPull);}
  function tickLocalExtraction(dt) {
    const lease=extractionLocal;if(!lease||state!=='playing')return;
    try{lease.beforeTick();}catch(error){lease.onSuspend('authority-loss');return;}
    // The ordinary update() fades the screen flash; it returns into this tick first, so fade it here too (rift return flash, rift.js finish).
    if(flashT>0)flashT-=dt;
    if(lease.isTerminal()){time+=dt;G.FX.update(dt);return;}
    // As update(): solo evolution pauses the simulation and game time until the transformation completes. Native observation pauses
    // with it (like the level-up modal) and resumes on the next tick, so the lease sees no time gap.
    if(pl.evolving){pl.tickEvolution(dt);G.FX.update(dt);G.Camera.follow(pl.x,pl.y,dt);if(!pl.evolving)maybeLevelUp();return;}
    time+=dt;G.World.setRegionTime(time);pl.update(dt);G.Camera.follow(pl.x,pl.y,dt);G.World.update(dt,G.Camera);
    const all=[pl];G.Path.update(dt,all);G.Spawner.update(dt,all,time);G.EnemyMgr.update(dt,all);G.EnemyMgr.rebuildGrid();
    G.Combat.tick(dt,pl,time);G.Projectiles.update(dt,pl,G.EnemyMgr.all());G.Combat.resolve(dt,pl,time);G.Combat.updateFields(dt);
    // Owner 12.11 item 2: rifts open as in the ordinary run only while the server routes the rift proof (run view riftProof); the lease
    // asks the server to open, claim or close each encounter. Without it Extraction has no rifts, as on the base.
    if(!pl.dead&&extractionLocal.riftsEnabled?.()===true)G.Rift.update(dt,pl,time);
    // Stand v2 (owner 12.11): XP drops and level-up cards work as in the ordinary run; coins, eggs, tickets and Pokeballs are swallowed, no ordinary rewards.
    G.Pickups.update(dt,all,extractionCollect);
    // As update(): boss telegraphs strike/expire and armed enemy Megas transform; skipped in the tick an evolution begins.
    if(!pl.evolving){G.Hazards.update(dt);G.Mega.update(dt);}
    G.Weather.update(dt,time,pl);G.FX.update(dt);
    if(!pl.evolving)maybeLevelUp();
    // Sample death through the native observer; only the actual run controller may settle it.
    return lease.afterTick(dt);
  }

  return {
    captureSolo() {
      if (!pl || extractionLocal || !['playing','paused','over'].includes(state) || dailyRun || eventRun || endlessRun || duelRun || trainingRun ||
          G.Coop.active || G.MegaMode?.isPlayer(pl) || openItem || choiceQ.length || pl.evolving ||
          G.Judgment.cinematic || G.Judgment.bossState || G.C8MegaClaims.waiting || megaPause || G.KoMega?.isActive?.(pl)) return null;
      return {pl,time,caught,biome,runRegion,regionLevel,pendingLevels,banked,bondDeferred,
        legends:G.Eco.runCounters(pl).legends,tampered,...(G.IvEv?.on()&&soloEvKey?{soloEvKey}:{}),
        megaProof:G.Mega.validateSoloAuthority(pl,pl._c8RunAuthority)?G.Mega.soloProofView():null};
    },
    restoreSolo(s) {
      G.Mega?.retireSoloAuthority?.(pl?._c8RunAuthority); pl?.disposeVisuals();
      ++runEpoch; G.MegaRegionClient?.captureRun?.(runEpoch); dailyRun=null; eventRun=null; endlessRun=null; duelRun=null; c8Run=null; c8Session=null; trainingRun=false; failedDuel=false;
      ({pl,time,caught,biome,runRegion,regionLevel,pendingLevels,banked,bondDeferred,tampered}=s); soloEvKey=G.IvEv?.on() && /^s:[0-9a-f]{32}$/.test(s.soloEvKey) ? s.soloEvKey : null;
      if (!G.IvEv?.on() && (pl.mods.potential || pl.mods.ev)) {
        delete pl.mods.potential; delete pl.mods.ev; pl.refreshStats();
      }
      G.Eco.resetRunCounters(pl,s.legends);
      choiceQ.length=0; openItem=null; holdBy=[]; awayBy=null; deathT=0; mapPaused=false;
      runReal=performance.now()-time*1000; state='paused';
      Object.defineProperty(pl,'_c8RunAuthority',{enumerable:false,value:G.Mega.restoreSoloAuthority(pl,s.megaProof)});
      G.Path.clear(); G.FX.clear(); G.RiftIntro.reset(); G.Touch.reset();
      G.Camera.x=pl.x; G.Camera.y=pl.y;
      G.UI.hideAll(); G.UI.chrome(false); G.RunUI.showPause();
    },
    soloEnd() { endRun(false); },
    /* T040: the regional finale was won (js/systems/boss-final.js, flag G.BOSS_FINAL.on); ordinary solo only. */
    finaleWon() { if (pl && state !== 'over' && !G.Coop.active && !dailyRun && !eventRun && !duelRun && !trainingRun && !G.MegaMode?.isPlayer(pl)) finaleEpoch = runEpoch; },
    restoreSoloClaims(token) { if(G.SoloRun?.restoringPlayer(pl)&&state==='paused')c8Run=token; },
    get localExtractionActive(){return !!extractionLocal;}, extractionRift(kind,info){extractionLocal?.onRift?.(kind,info);}, beginLocalExtraction, debugLocalExtractionTick:tickLocalExtraction, resizeLocalExtraction:resize, drawLocalExtraction(){if(extractionLocal&&ctx)render();}, debugLocalExtractionDraw(layer,context,camera){extractionLocal?.drawFx(layer,context,camera);},
    settleOrphanedRun, reconcileCoopCredits, journalOrphanCredit, confirmOrphanCredit, dropOrphanCredit, unconfirmedCredits, a1Claim: claimA1Reward, a1Settled: settledA1Reward, a1AfterSettle: afterA1Settle,
    get c8Claim() { return c8Run; },
    init, startRun, everyone, get daily() { return dailyRun; }, get event() { return eventRun; }, get endless() { return endlessRun; },
    /* T036: the Quit of the Endless Continue prompt (already confirmed there). */
    quitEndless() { if (G.Endless?.active && pl && state !== 'over') endRun(false); }, get duel() { return duelRun; }, get training() { return trainingRun; }, levelXp, flash, offerBond, openChoice, grantLevels, collectRiftPickups,
    /* Test hook: jump the run clock. */
    debugTime(t) { tampered = true; time = t; },
    /* Closed Preview: retire this run's original financial journal before a synthetic time jump. */
    debugMegaTime() {
      const target = G.Mega?.soloAt;
      if (!Number.isSafeInteger(target) || target <= 0) return false;
      if (typeof location === 'undefined' || location.origin !== 'https://example.invalid' ||
          state !== 'playing' || dailyRun || eventRun || duelRun || trainingRun || G.Coop.active ||
          !pl || pl.dex !== 94 || pl.dead || pl.evolving || pl.playerMega || time >= target) return false;
      const unfinished = c8Run || G.C8MegaClaims.current;
      if (unfinished && (unfinished.record.mode !== 'ordinary-solo' ||
          unfinished.record.owner !== G.Server.historyKey() || unfinished.record.created !== G.DB.save.created)) return false;
      const cancellation = G.C8MegaClaims.cancelUnfinished(unfinished);
      cancellation.catch(() => {}); // Original durable cancellation remains recoverable; it does not hold presentation.
      if (unfinished && (!unfinished.ended || !unfinished.record.cancelRequested)) return false;
      G.C8MegaClaims.cancel();
      if (G.C8MegaClaims.current || G.C8MegaClaims.waiting) return false;
      c8Run = null; tampered = true; time = target;
      G.Spawner.debugSkipTo(target);
      return true;
    },
    /* A failed scene restore must retain Duel reward isolation. */
    abortDuelRestore() { if (duelRun) abortDuel(runEpoch, G.DuelRewards?.generation); },
    duelCheckpoint(s) {
      if (!duelRun || failedDuel || !pl || ['ui','over'].includes(state)) return null;
      if (s) {
        pl.disposeVisuals(); ({ pl, time, pendingLevels, caught, biome, runRegion, regionLevel, banked, duelRun, deathT, bondDeferred, duelPickAt } = s);
        state = ['levelup','choice','riftintro'].includes(s.state) ? 'playing' : s.state;
        runReal = performance.now() - time * 1000; G.World.setRegionTime(time);
        G.Camera.x = pl.x; G.Camera.y = pl.y;
        if (s.state === 'levelup') { pendingLevels++; const deadline = duelPickAt; maybeLevelUp(s.levelKeys); duelPickAt = deadline; }
        const restoreChoice = recipe => recipe.kind === 'ball' ? G.Balls.open(recipe.spec, recipe) : G.MapObj.restoreDuelChoice(recipe);
        if (s.openChoice) restoreChoice(s.openChoice);
        for (const recipe of s.choices || []) restoreChoice(recipe);
        if (s.state === 'choice' && !s.openChoice) offerBond(true);
        G.Rift.resumeDuelIntro();
      }
      const choices = choiceQ.map(show => { if (!show.duelRecipe) throw Error('Duel choice recipe'); return show.duelRecipe; });
      if (openItem && !openItem.show.duelRecipe) throw Error('Duel open choice recipe');
      return { pl, time, pendingLevels, caught, biome, runRegion, regionLevel, banked, duelRun, deathT, bondDeferred, duelPickAt, state,
        levelKeys: state === 'levelup' ? G.RunUI.duelCheckpoint() : null, openChoice: openItem?.show.duelRecipe || null, choices };
    },
    debugChoice() { return { state, open: !!openItem, queued: choiceQ.length, screen: G.UI.isOpen('scr-pick') }; },
    /* Capture hook: slow motion; 0.5 means half speed. */
    debugSpeed(k) { if (k > 1) tampered = true; speedK = k; },
    /* 1.1a: species walking on the menu backdrop, preloaded behind the loading bar. */
    backdropDex() { return Backdrop.dexes(); },
    backdropRecast() { Backdrop.recast(); },
    togglePause, toggleMap,
    /* Pause a single-player run as when the tab is hidden (Telegram's deactivated event). */
    autoPause,
    /* Leave the current run, including when signing out through settings. */
    quit() { if (state !== 'ui' && state !== 'over') quitRun(); },
    /* Capture hook: open the level-up selection. */
    debugLevelUp() { tampered = true; pl.level++; pendingLevels++; },
    toUI() { if(extractionLocal){extractionLocal.onSuspend("scene-exit");return;} const epoch = runEpoch; G.RunClearNet?.end(epoch, {}); if (duelRun) abortDuel(epoch, G.DuelRewards?.generation); if (epoch !== runEpoch) return; G.DuelRewards?.end(); duelRun = null; if (G.Endless?.active) G.Endless.finish(pl, time, false); endlessRun = null; G.Mega?.retireSoloAuthority?.(pl?._c8RunAuthority); G.RiftIntro.reset(); state = 'ui'; G.MegaSequence?.cancel(pl, 'scene-exit'); checkOrientation(); Backdrop.restore(); },
    riftIntro(on) {
      if (on) { state = 'riftintro'; flashT = 0; }
      else if (state === 'riftintro') state = 'playing';
      G.Touch.reset(); G.Input.endFrame();
      checkOrientation();
    },
    acquireMegaPause,
    get megaEvolutionPaused() { return !!megaPause?.active(); },
    get runEpoch() { return runEpoch; },
    get state() { return state; }, get player() { return pl; }, st
  };
})();

/* Screen transitions. */
G.Flow = (() => {
let resumeLoginOwner = 0;
return {
  boot() {
    if (G.UI_V2_ENABLED === true) G.UIV2.init();
    G.UI.initChrome();
    G.LoginUI.init(); G.TestUI.init(); G.MenuUI.init(); G.GachaUI.init(); G.EggsUI.init();
    G.AtlasUI.init();
    G.RegionsUI.init();
    G.SocialUI.init(); G.RankingUI.init(); G.ModUI.init(); G.GoalsUI.init(); G.ProfileUI.init(); G.SettingsUI.init(); G.NewsUI.init(); G.ContactUI.init(); G.LangMenu.init(); G.Updater.init(); G.OnlineUI.init(); G.TradeUI.init(); G.FriendListUI.init(); G.DailyUI.init(); G.DailyCalendarUI?.init(); if (G.GengarCaveUI) G.GengarCaveUI.init();
    // Click the name in the upper-right corner to open the profile.
    // 1.3.9: signed in with a nick, it is the own online profile (stats, Avatar, Frames); otherwise the local one.
    document.getElementById('user-pill').onclick = () => { if (!(G.OnlineUI.openSelf && G.OnlineUI.openSelf())) G.GoalsUI.open('profile'); };
    G.Audio.menuMusic();     // Start audio after the first click, as required by browsers.
    G.Game.init();
    // Restore the previous local or cloud session.
    G.DB.onCommit(kind => G.Cloud.onCommit(kind));
    Promise.all([G.DB.ready(), G.Cloud.init().catch(() => {})])
      .then(([restored]) => {
        // A Mega claim never outlives its page: an unfinished run of a closed tab or a crashed process is dropped before
        // any upload, so ranking, Daily and gifts keep working (js/systems/mega-mode.js, normalize).
        G.MegaMode?.normalize?.();
        // 1.2: the cloud is known now; ask for the event window once, so a guest gets the night menu too (a signed-in
        // player also gets it from /api/me). G.Event.config never throws and keeps its once-a-minute cache.
        if (G.Event && G.Cloud.available) G.Event.config().catch(() => {});
        // 1.1a: a progress bar while the partner and the menu backdrop load, so the first screen is not grey
        // placeholders; it never waits longer than 5 s.
        return Promise.resolve().then(() => G.Flow.preloadBoot()).catch(() => {}).then(() => restored);
      })
      .then(restored => {
        // The loading screen goes first so a cloud save choice can be shown.
        document.getElementById('boot').classList.add('hidden');
        return G.Cloud.afterReady(restored).catch(() => restored);
      })
      .then(restored => {
      // Schedule audio initialization separately; its roughly 60ms setup must not block loading.
      // 1.45 option B: a reloaded co-op guest goes back into its run without waiting for the tap (see restoreBeforeTap).
      if (restored && G.Coop.restoreBeforeTap?.()) { setTimeout(() => this.restoreBeforeTap(), 0); return; }
      setTimeout(() => this.tapToStart(() => { if (restored) this.afterLogin(); else this.toLogin(); }), 0);
    });
  },
  /* 1.1a: loading bar on the boot screen. Resolves when the sprites are in or after 5 s. */
  preloadBoot() {
    const boot = document.getElementById('boot'), box = boot && boot.querySelector('.boot-in');
    const s = G.DB.save, dexes = [...new Set([s && s.partner, ...G.Game.backdropDex()].filter(d => d && G.DEX_BY[d]))];
    if (!box || !dexes.length) return Promise.resolve();
    let bar = box.querySelector('.boot-bar');
    if (!bar) { bar = document.createElement('div'); bar.className = 'boot-bar'; bar.innerHTML = '<i></i><b></b>'; box.appendChild(bar); }
    const fill = bar.querySelector('i'), pct = bar.querySelector('b');
    const show = f => { const p = Math.round(f * 100); fill.style.width = p + '%'; pct.textContent = p + '%'; bar.setAttribute('aria-valuenow', p); };
    bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
    show(0);
    return G.Sprites.preload(dexes, 5000, false, show).then(() => show(1));
  },
  /* Browsers require a user gesture before audio can start. This entry screen unlocks audio on a tap; omit it when audio is already available. */
  tapToStart(then) {
    G.Audio.unlock();
    if (G.Audio.canPlay()) { then(); return; }
    const el = document.getElementById('tap-start');
    el.classList.remove('hidden');
    const go = e => {
      if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      G.Audio.unlock();
      el.classList.add('hidden');
      el.removeEventListener('click', go); removeEventListener('keydown', go, true);
      then();
    };
    el.addEventListener('click', go);
    addEventListener('keydown', go, true);
  },
  /* 1.45 option B (reports/COOP-RELOAD-B-145-20261117.md): the restore runs now; the tap only turns sound on, through a small
     non-blocking hint whose gesture also reaches the game. If the run is not resumed and the checkpoint is still there
     (iOS without a gesture, deferred, invalid), today's tap screen follows and its tap runs today's path. One caller of
     afterLogin per path: the tap screen is installed only on the fallback. */
  async restoreBeforeTap() {
    const hint = document.getElementById('tap-sound');
    // The same gestures js/core/audio.js unlocks on (some browsers unlock only on a release). The AudioContext resumes
    // asynchronously with no time bound, so the hint follows the actual transition to running (G.Audio.onPlayable),
    // including the initial unlock, and releases its listeners and subscription when it closes.
    const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'keydown'];
    let unsubscribe = null;
    const off = () => { hint?.classList.add('hidden'); for (const k of GESTURES) removeEventListener(k, unlock, true); unsubscribe?.(); unsubscribe = null; };
    const unlock = () => { G.Audio.unlock(); if (G.Audio.canPlay()) off(); };
    G.Audio.unlock();
    if (!G.Audio.canPlay()) {
      hint?.classList.remove('hidden'); for (const k of GESTURES) addEventListener(k, unlock, true);
      unsubscribe = G.Audio.onPlayable?.(off) || null;
    }
    // afterLogin takes the next login generation synchronously; a later toLogin/goMenu/cancelLoginResume moves past it, and a
    // superseded attempt must not install the fallback or start a new login.
    const owner = resumeLoginOwner + 1;
    let fellBack = false;
    const fallback = gen => { fellBack = true; off(); this.tapToStart(() => { if (resumeLoginOwner === gen) this.afterLogin(); }); };
    // One deadline for the whole automatic attempt (identity, signaling, admission): at 8 s it is superseded through the
    // existing cancelLoginResume (a late commit cannot land) and today's tap screen takes over. A commit already in
    // progress or a terminal restore is left alone.
    const deadline = setTimeout(() => {
      if (resumeLoginOwner !== owner || G.Coop.active || G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
      const still = this.cancelLoginResume();
      if (still()) fallback(resumeLoginOwner);
    }, 8000);
    await this.afterLogin();
    clearTimeout(deadline);
    if (fellBack) return;
    if (resumeLoginOwner !== owner) { off(); return; }
    if (G.Coop.active || G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
    let left = false; try { left = sessionStorage.getItem('pt.coop.session.v1') !== null; } catch (e) { left = false; }
    if (!left) return;
    fallback(owner);
  },
  toLogin() { if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return; resumeLoginOwner++; G.Coop.cancelRestore?.(); G.Audio.menuMusic(); G.LoginUI.open(); },
  cancelLoginResume() {
    if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return () => false;
    const owner = ++resumeLoginOwner; G.Coop.cancelRestore?.();
    return () => owner === resumeLoginOwner && !G.Coop.restoreTerminal && !G.Coop.restoreCommitting;
  },
  async afterLogin() {
    if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
    const owner = ++resumeLoginOwner;
    const release = G.LoginUI.resumePending?.() || (() => {});
    const fromLogin = G.UI.isOpen('scr-login');
    const stillCurrent = () => owner === resumeLoginOwner && (fromLogin ? G.UI.isOpen('scr-login') : G.Game.state === 'ui');
    G.Audio.menuMusic();
    try {
      // Automatic boot can restore a signed-in save before the menu has loaded the server identity.
      // Stale-while-revalidate: the menu paints from the owner-keyed cache and the identity answer is applied when /api/me returns. Only a path
      // that needs the real identity first (a saved co-op session to restore, a pending daily delivery) still waits for it; anything unreadable waits too.
      let outcome, deferred = null, handoff = owner;
      if (G.Server?.on && !G.Server.historyKey?.()) {
        const refreshing = Promise.resolve(G.Server.refresh()).catch(() => {});
        let needsIdentity = true;
        try { needsIdentity = sessionStorage.getItem('pt.coop.session.v1') !== null || !!G.C8MegaClaims?.pendingDailyDelivery?.(); } catch { needsIdentity = true; }
        // Credit reconciliation (inside restoreSession) reads the save-line journal: it must not run before the identity settles. With nothing to
        // restore the menu does not wait; the credit-bearing restoreSession is deferred behind a check made when it would run (below), and its outcome is not awaited.
        if (needsIdentity) await refreshing; else deferred = refreshing;
      }
      if (!stillCurrent()) return;
      if (deferred) {
        outcome = { state: 'none' };
        const line = G.DB.save?.created;
        // The login generation this restore belongs to: afterLogin's own handoff to the menu (goMenu bumps resumeLoginOwner synchronously) is intentional and
        // is recorded below; any LATER bump (another login, menu, run) means this login was superseded.
        handoff = owner;
        // Refresh completion is not a usable identity (an obsolete or invalid answer also completes). Validate when the callback RUNS, before the
        // credit-bearing restore: this login is still the current one, the save line is unchanged, the owner is known, and no co-op session
        // appeared in the gap. Otherwise nothing runs now; the journal is reconciled on the next load.
        deferred.then(() => {
          let hasSession = true; try { hasSession = sessionStorage.getItem('pt.coop.session.v1') !== null; } catch { hasSession = true; }
          if (handoff !== resumeLoginOwner || G.Coop.restoreTerminal || G.Coop.restoreCommitting || G.DB.save?.created !== line || !G.Server?.on || !G.Server.historyKey?.() || hasSession) return;
          return G.Coop.restoreSession({ stillCurrent: () => handoff === resumeLoginOwner && G.DB.save?.created === line });
        }).catch(() => {});
      }
      else outcome = await G.Coop.restoreSession({ stillCurrent });
      if (owner !== resumeLoginOwner) return;
      const genBefore = resumeLoginOwner; let menuCalled = false;
      if (outcome.state === 'none' || outcome.state === 'host-unrecoverable') { if (!G.DB.save.partner) G.TestUI.start(); else { menuCalled = true; this.goMenu(); } }
      else if (outcome.state === 'deferred' || outcome.state === 'invalid') G.UI.toast(G.L('cloud.err.retry'));
      else if (outcome.state === 'initializer-failed') G.UI.toast(G.L('account.loadError', G.L('coop.ui.title')));
      // The exemption is bound to THIS goMenu call's own increment (goMenu bumps once, synchronously, before any hook): genBefore + 1. A reentrant
      // second goMenu from one of its hooks, or any later bump, moves the counter past it and supersedes this login. (goMenu may also return early
      // without a bump when a restore is terminal: then nothing was handed off and the current value is kept.)
      if (deferred) handoff = menuCalled && resumeLoginOwner !== genBefore ? genBefore + 1 : resumeLoginOwner;
    } catch (e) { if (owner === resumeLoginOwner && !G.Coop.restoreTerminal) G.UI.toast(G.L('cloud.err.retry')); }
    finally { release(G.Coop.restoreTerminal); }
  },
  async goMenu() {
    if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
    const owner = ++resumeLoginOwner;
    G.Coop.cancelRestore?.();
    if (G.Game.state !== 'ui') G.Game.toUI();
    if (G.C8MegaClaims.pendingDailyDelivery()) {
      const identity = G.Server.historyKey(), created = G.DB.save?.created;
      // Adopt/ACK the pending canonical save before MenuUI's legitimate period writers run.
      await G.C8MegaClaims.drain().catch(() => {});
      if (owner !== resumeLoginOwner || G.Game.state !== 'ui' || G.Coop.restoreTerminal || G.Coop.restoreCommitting ||
          G.Server.historyKey() !== identity || G.DB.save?.created !== created) return;
      if (G.C8MegaClaims.pendingDailyDelivery()) {
        // A resolved transport/adoption error is not ACK. Keep native progress writers behind this gate.
        const retry = () => {
          if (owner !== resumeLoginOwner || G.Game.state !== 'ui' || G.Server.historyKey() !== identity ||
              G.DB.save?.created !== created || G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
          return this.goMenu();
        };
        if (!G.UI.isOpen('scr-over')) {
          G.UI.$('over-title').textContent = G.L('cloud.err.retry');
          for (const id of ['over-stats', 'over-runstats', 'over-eco']) G.UI.$(id).textContent = '';
        }
        G.UI.$('over-rank').textContent = G.L('cloud.err.retry');
        for (const id of ['btn-over-menu', 'btn-again']) {
          const button = G.UI.$(id); button.disabled = false; button.onclick = retry;
        }
        G.UI.show('scr-over'); // Existing queued summary/back action; no synthetic run stats or forced Game state.
        return false;
      }
    }
    G.MenuUI.open();
    G.LoginUI.offerRecovery();
    G.Cloud.atMenu();
    // A co-op attempt that was abandoned on a page that went away (pagehide before the run started) left a durable
    // cancellation mark: retry it with the rest of the journal, in the background, so the menu never waits on it.
    if (G.C8MegaClaims.pendingCancellations?.()) G.C8MegaClaims.drain().catch(() => {});
  },
  /* After results, return to the room if still joined, otherwise to the menu. */
  afterRun() {
    if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
    if (G.Social.room) {
      if (G.Game.state !== 'ui') G.Game.toUI();
      G.Audio.menuMusic();
      if (G.Social.room.isHost) G.Social.setOpen(true);
      G.LobbyUI.open();
    } else return this.goMenu();
  },
  play() { G.RegionsUI.open(); },
  /* Start the group run received from the host. */
  startCoop(cfg) {
    // The new lobby holds the room in the session provider (G.CoopUIRender.session().room); the legacy
    // social room is still accepted so the old path keeps working.
    const session = G.CoopUIRender && G.CoopUIRender.session ? G.CoopUIRender.session() : null;
    if (G.Game.state !== 'ui' || (!G.Social.room && !(session && session.room))) return;
    G.LobbyUI.close();
    G.Game.startRun(cfg);
  }
};
})();
