/* Duel D-1 reward gate (owner decision 01.11.2026): while a duel run is active the ordinary reward and meta-progress
   surface is switched off, without touching the in-match mechanics (run gold, counters, level, pickups that only affect
   the run). game.js calls begin() right after it recognises opts.duel and end() at the end of endRun, so every path that
   writes to the permanent save — catches, rescues, egg walking and hatching, the end-of-run settlement, mission and
   achievement progress, region records, the profile publish — goes through a function this gate has replaced.

   Nothing is restored from an old save: the gated functions simply do not run, and the run-level numbers live on the
   player object only. A solo, daily, event or co-op run is never gated. */
G.DuelRewards = (() => {
  let saved = null, generation = 0;

  function swap(target, key, replacement) {
    if (!target || typeof target[key] !== 'function') return;
    saved.push({ target, key, fn: target[key] });
    target[key] = replacement;
  }

  /* Replaces every save-writing entry point for the duration of the duel run. Returns false when already gated. */
  function begin() {
    if (saved) return false;
    saved = [];
    generation++;
    try {
    swap(G, 'onShinyCaught', () => {});                 // no owned/shiny copies, no shiny stat, no +coins
    swap(G, 'onRescue', () => {});                      // no rescued copies and no +coins
    swap(G.Eco, 'runDust', () => ({ parts: {}, base: 0, dust: 0, first: false }));
    swap(G.Eco, 'endOfRun', () => ({}));                // no koByDex/minis/mega forms/region best/research
    swap(G.Eco, 'tally', () => {});                    // no account item-unlock counters from native status effects
    swap(G.CastMode, 'watch', () => {});               // defer the account hint/settings write until an ordinary run
    swap(G.Eggs, 'finish', () => null);                 // no egg progress or hatches at the end
    swap(G.Eggs, 'walk', () => {});                     // no distance, hatches or commits during the run
    swap(G.Eggs, 'collect', () => {});                  // a picked egg does not become cargo
    swap(G.Eggs, 'noteJudgment', () => {});             // no egg drop after the Judgment
    swap(G.Mastery, 'record', () => null);              // no species mastery or its dust
    swap(G.Regions, 'record', () => {});                // no regional progress during or after the duel
    swap(G.Progress, 'event', () => {});                // no mission/achievement counters
    swap(G.Progress, 'kill', e => {
      // The real Progress.kill also advances this run's Judgment summary; retain that local effect only.
      if (G.Judgment?.active && e?.boss) G.Judgment.bossDown();
    });
    swap(G.Progress, 'checkAch', () => {});             // no automatic achievement grant or its reward
    swap(G.Social, 'publishProfile', () => {});         // no profile publish from a duel
    return true;
    } catch (error) { end(); throw error; }
  }

  function end(expected = generation) {
    if (!saved || expected !== generation) return false;
    const replacements = saved; saved = null;
    let failure = null;
    for (let i = replacements.length - 1; i >= 0; i--) {
      try { replacements[i].target[replacements[i].key] = replacements[i].fn; }
      catch (error) { failure ||= error; }
    }
    if (failure) throw failure;
    return true;
  }

  return { begin, end, get active() { return !!saved; }, get generation() { return generation; } };
})();
