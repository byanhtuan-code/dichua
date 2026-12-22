/* T036 Endless mode (ops/specs/SPEC-ENDLESS-145-20261117.md, owner «ок» 24.11 with the spec recommendations).
   Client flag endless145, default OFF: with it off the menu tile stays hidden and no Endless code path runs. The server board
   has its own flag (ENDLESS_145_ENABLED, server/endless-config.js); with the server off an attempt is practice only.
   DRAFT numbers (owner's knobs, one at a time): 60-second waves, a boss every 5 waves, +5% enemy health per wave; damage, speed,
   population and enemy tier follow the ordinary run curve and stop at its 30:00 values (the ordinary Judgment minute). */
G.ENDLESS_FLAGS = Object.freeze({ endless145: true });
G.ENDLESS = Object.freeze({
  waveS: 60,          // DRAFT: game seconds of spawning per wave; the wave clears when its timer and its enemies are done
  bossEvery: 5,       // DRAFT: every 5th wave adds a boss to the wave
  hpPerWave: 0.05,    // DRAFT: +5% enemy health per wave after the first (linear: wave n has x(1 + 0.05 (n - 1)))
  baseCapS: 1800      // DRAFT: the ordinary-curve time used for damage, speed, population and tier never passes 30:00
});
