/* Move switches (rc-1.1b, replaces the R12 auto / manual / auto-from-10:00 modes).
 * Every move fires by itself. Key 1-4 or a tap on a slot icon switches that slot off and on again; a switched-off
 * move does not fire and its icon turns grey. The switch lives on the run's move instance (m.off), so it lasts for
 * the run. Dash moves start switched off until 10:00 of the run (as R12 did), unless the player switched them on.
 * Orbit moves cannot be switched off. Card, Pokeball and pause screens keep their own 1-3 keys. */
G.CastMode = (() => {
  const LATE_AT = 600;
  const kindOf = id => { const d = G.Moves.BY_ID[id]; return d ? d.kind : ''; };
  /* Shown name of a learned move: a committed Mega's signature name via G.MegaSignatures.view (the damage table's source). */
  const shownName = (pl, m) => (G.MegaSignatures?.view(pl, m) || m).name;
  function runTime() { return G.Game && G.Game.st ? G.Game.st.time : 0; }

  /* Whether move instance m is switched off at run time t. */
  function offAt(m, t) {
    if (!m || m.kind === 'orbit') return false;
    if (typeof m.off === 'boolean') return m.off;
    return m.kind === 'dash' && t < LATE_AT;
  }
  /* combat.js asks this before a move fires: a switched-off move waits with its cooldown at 0. */
  function manualNow(m) { return offAt(m, runTime()); }
  /* Badge of a move: 'auto', 'off' or 'late' (a dash still waiting for 10:00). */
  function state(m) {
    if (offAt(m, runTime())) return typeof m.off === 'boolean' ? 'off' : 'late';
    return 'auto';
  }
  /* Switch slot i off or back on; fused moves follow the first move. Returns the new state or null. */
  function toggleSlot(pl, i) {
    if (G.Game?.megaEvolutionPaused) return null;
    const g = pl && !pl.dead && pl.slots[i];
    if (!g || !g.length || g[0].kind === 'orbit') return null;
    const off = !offAt(g[0], runTime());
    for (const m of g) if (m.kind !== 'orbit') m.off = off;
    const attacks = pl.slots.flat().filter(m => m.dmg > 0);
    const disabled = attacks.filter(m => offAt(m, runTime())).length;
    const warning = off && attacks.length && (disabled === attacks.length ? 'cast.allOff' : disabled >= 2 && attacks.length - disabled === 1 ? 'cast.mostOff' : '');
    G.UI.toast(warning ? G.L(warning) : G.L('cast.toast', shownName(pl, g[0]), G.L(off ? 'cast.off' : 'cast.on')), warning ? 4500 : 1400);
    G.Audio.sfx('select');
    return off ? 'off' : 'auto';
  }
  /* Keys 1-4 also pick level-up cards. A digit or slot tap meant for cards that are still coming (the evolution
     scene holds them back) or a quick second press right after a pick must not switch a move off for the run. */
  const QUIET = 0.5;
  function cardsDue(pl) {
    return !!(pl && pl.evolving) || (G.RunUI && G.RunUI.closedFor ? G.RunUI.closedFor() < QUIET : false);
  }
  /* Kept for callers of the R12 API: a slot tap or key now switches the slot. */
  const castSlot = toggleSlot, cycleSlot = toggleSlot;

  /* One hint the first time a dash waits for 10:00. */
  function watch(pl) {
    const s = G.DB.save;
    if (!s || !pl || pl.remote) return;
    if (!s.settings || typeof s.settings !== 'object') s.settings = {};
    if (s.settings.castHint2) return;
    const i = pl.slots.findIndex(g => g.some(m => m.kind === 'dash' && state(m) === 'late'));
    if (i < 0) return;
    s.settings.castHint2 = 1;
    G.DB.commit();
    const m = pl.slots[i].find(x => x.kind === 'dash');
    G.UI.toast(G.L('cast.hint', shownName(pl, m), i + 1), 4000);
  }

  // Keys 1-4 switch the slot. Card screens keep their own 1-3 handling.
  addEventListener('keydown', e => {
    const k = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
    if (!k || e.repeat || !G.Game || G.Game.state !== 'playing' || !G.Game.player) return;
    if ((G.SettingsUI && G.SettingsUI.isOpen) || (G.Judgment && G.Judgment.cinematic)) return;
    if (['scr-levelup', 'scr-bond', 'scr-item', 'scr-pause'].some(id => G.UI.isOpen(id))) return;
    if (cardsDue(G.Game.player)) return;
    toggleSlot(G.Game.player, +k[1] - 1);
  });

  return { LATE_AT, kindOf, offAt, manualNow, state, toggleSlot, castSlot, cycleSlot, watch, cardsDue };
})();
