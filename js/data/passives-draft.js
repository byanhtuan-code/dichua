/* Mega passives DRAFT data (inactive, flag OFF). Source of the roster: js/data/megas.js G.MEGAS (36 forms).
 * Source of the design rows: reports/owner-folder-20261116/passive-table.md, section "Proposed ours".
 * Values are for owner playtest behind the solo passive flag.
 * A passive only ever lives during that form's active transformation and never grants resources, rewards or shiny power.
 * 17.11 owner answers (DECISIONS.md:2239-2243): our power band; Lopunny -25% cooldown incl. the Mega move; crowd control
 * (slow, freeze, fear, weaken, dodge) applies to every enemy, bosses included; Mega level bonuses add (see combine()).
 * Rule vocabulary (t): see js/systems/mega-passives-hooks.js. Percent values are fractions (0.2 = 20%). */
G.MegaPassivesDraft = (() => {
  const deep = o => { if (o && typeof o === 'object') { for (const v of Object.values(o)) deep(v); Object.freeze(o); } return o; };
  const P = (key, name, ...rules) => deep({ key, name, draft: true, approved: false, rules });
  const CHARIZARD_X_BURST_RADIUS = null;
  const GENGAR_SLOW_DURATION = null;
  const LIST = [
    P('6/f/0001', 'Cinder Talons', { t: 'dmgMul', v: 0.2 }, { t: 'killBurst', frac: 0.6, radius: CHARIZARD_X_BURST_RADIUS, cd: 0.5, needs: 'burning' }),
    P('65/f/0001', 'Focus Thread', { t: 'nth', n: 4, req: { type: 'repeatHit', frac: 0.4, sameTarget: true } }),
    P('94/f/0001', 'Dusk Tether', { t: 'pulse', every: 1, req: { type: 'aura', radius: 120, frac: 0.2, slow: 0.15, slowDur: GENGAR_SLOW_DURATION } }, { t: 'killHeal', pct: 0.005, capPerSec: 0.02 }),
    P('115/f/0001', 'Family Echo', { t: 'echo', frac: 0.25 }),
    P('142/f/0001', 'Hunting Dive', { t: 'chargeMove', after: 2, mul: 0.4, cd: 3 }),
    P('208/f/0001', 'Iron Wake', { t: 'inMul', v: 0.8 }, { t: 'retaliate', frac: 0.6, radius: 60, cd: 1 }),
    P('229/f/0001', 'Ember Pursuit', { t: 'dmgMul', v: 0.15, when: 'tgt:burning' }),
    P('248/f/0001', 'Grit Mantle', { t: 'inMul', v: 0.8 }, { t: 'pulse', every: 1, req: { type: 'aura', radius: 120, frac: 0.15 } }),
    P('282/f/0001', 'Gentle Orbit', { t: 'regen', pct: 0.005 }, { t: 'chargeIdle', after: 3, mul: 0.25, keep: false }),
    P('302/f/0001', 'Gem Rebound', { t: 'retaliate', frac: 0.6, radius: 100, cd: 2 }),
    P('303/f/0001', 'Twin Bite', { t: 'nth', n: 3, req: { type: 'extraStrike', frac: 0.5, sameTarget: true } }),
    P('308/f/0001', 'Measured Breath', { t: 'chargeIdle', after: 2, mul: 0.2, keep: true }),
    P('310/f/0001', 'Live Circuit', { t: 'nth', n: 5, req: { type: 'arc', frac: 0.35, targets: 2 } }),
    P('323/f/0001', 'Caldera Heart', { t: 'dmgMul', v: 0.2 }, { t: 'killBurst', frac: 0.5, radius: 90, cd: 1 }),
    P('334/f/0001', 'Cloud Rest', { t: 'shieldIdle', after: 3, pct: 0.08, cd: 6 }),
    P('354/f/0001', 'Grudge Stitch', { t: 'pulse', every: 2, req: { type: 'curse', targets: 4, frac: 0.1, dur: 2, fear: 1 } }),
    P('359/f/0001', 'Omen Edge', { t: 'dmgMul', v: 0.4, when: 'firstFull' }, { t: 'dodge', n: 5 }),
    P('362/f/0001', 'Rime Rhythm', { t: 'nth', n: 4, req: { type: 'slow', amount: 0.3, dur: 1 } }, { t: 'dmgMul', v: 0.15, when: 'tgt:slowed' }),
    P('428/f/0001', 'Spring Step', { t: 'chargeDash', mul: 0.4, window: 2, cd: 3 }, { t: 'cdMul', v: 0.75, signature: true }),
    P('448/f/0001', 'Aura Cadence', { t: 'pulse', every: 3, req: { type: 'aura', radius: 120, frac: 0.5 } }, { t: 'dmgMul', v: 0.15 }),
    P('475/f/0001', 'Resolute Edge', { t: 'killStack', per: 0.02, cap: 0.2 }),
    P('530/f/0001', 'Drill Tempo', { t: 'streak', n: 3, mul: 0.2 }),
    P('604/f/0001', 'Leech Current', { t: 'speed', mul: 1.15 }, { t: 'pulse', every: 2, req: { type: 'arc', frac: 0.35, targets: 3, pick: 'strongest' } }),
    P('670/f/0006', 'Petal Shelter', { t: 'shieldTimed', every: 5, pct: 0.05 }),
    P('691/f/0001', 'Brine Mark', { t: 'markDot', dur: 3, frac: 0.15 }),
    P('780/f/0001', 'Hearth Guard', { t: 'inMul', v: 0.85, when: 'hpBelow', hp: 0.4 }),
    P('978/f/0003', 'Slipstream', { t: 'moveBuff', after: 2, mul: 0.15, clearStill: 0.5 }),
    P('150/f/0002', 'Mind Pressure', { t: 'dmgMul', v: 0.25, when: 'boss' }, { t: 'pulse', every: 4, req: { type: 'aura', radius: 120, slow: 0.25, slowDur: 1 } }),
    P('380/f/0001', 'Mist Shelter', { t: 'inMul', v: 0.85 }, { t: 'regen', pct: 0.003 }),
    P('381/f/0001', 'Clear Horizon', { t: 'dmgMul', v: 0.15 }, { t: 'onHit', req: { type: 'weaken', amount: 0.1, dur: 2 } }),
    P('382/f/0001', 'Tidal Pulse', { t: 'pulse', every: 4, req: { type: 'aura', radius: 100, frac: 0.6, slow: 0.2, slowDur: 1 } }),
    P('383/f/0001', 'Basalt Guard', { t: 'inMul', v: 0.85, when: 'still', after: 0.5 }),
    P('384/f/0001', 'Sky Freedom', { t: 'speed', mul: 1.15 }, { t: 'slowShorten', mul: 0.5 }),
    P('491/f/0002', 'Night Mark', { t: 'markConsume', dur: 3, mul: 0.4, cdPerFoe: 3 }),
    P('719/f/0001', 'Facet Guard', { t: 'inMul', v: 0.85 }, { t: 'surviveOnce', hpFrac: 0.1, scope: 'run' }),
    P('807/f/0001', 'Charge Relay', { t: 'nth', n: 4, req: { type: 'speedBuff', mul: 0.15, dur: 1, refreshOnly: true } })
  ];
  // Owner 17.11 03:06 (DECISIONS.md:2240): Mawile damage doubling only 'if it does not break'. Measurement-only candidate,
  // never active: create() uses it only with opts.candidate === true (tests/mega-passives-144.node.mjs, report numbers).
  const CANDIDATES = deep({ '303/f/0001': { key: '303/f/0001', name: 'Twin Bite', draft: true, approved: false, candidate: 'mawile-doubling',
    rules: [{ t: 'dmgMul', v: 1.0 }] } });
  const BY_KEY = Object.freeze(Object.fromEntries(LIST.map(p => [p.key, p])));
  return Object.freeze({ draft: true, approved: false, list: Object.freeze(LIST), byKey: BY_KEY, get: k => BY_KEY[k] || null, candidate: k => CANDIDATES[k] || null });
})();
