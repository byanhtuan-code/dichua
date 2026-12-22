/* T040 regional finales (ops/specs/SPEC-REGION-FINAL-BOSSES-145-20261117.md, owner OK 24.11): ordinary solo only, at minute 30
   in the four launch regions; victory ends the run. The permanent win mark is server-side only (js/net/region-final.js,
   server/region-final.js, flag REGION_FINAL_MARK_ENABLED). No save field and no resource. */
G.BOSS_FINAL = {
  on: true,
  // Owner OK 24.11 (spec Q2): Kanto/150, Johto/249, Hoenn/382, Sinnoh/483, existing legendary artwork.
  regions: ['kanto', 'johto', 'hoenn', 'sinnoh'],
  bosses: {
    kanto: { dex: 150, mechanic: 'circle', type: 'psychic', color: '#d79dff' },
    johto: { dex: 249, mechanic: 'columns', type: 'flying', color: '#8fdcf3' },
    hoenn: { dex: 382, mechanic: 'tides', type: 'water', color: '#68bfff' },
    sinnoh: { dex: 483, mechanic: 'lanes', type: 'dragon', color: '#78e0db' }
  },
  tune: Object.freeze({
    // DRAFT (spec Q5, owner OK 24.11 on the prototype starting values; the owner tunes one knob at a time): hp, phaseTwo/phaseThree,
    // interval (attack s per phase), delay (warning s per phase), damage (per phase). No added scaling. Existing balance untouched.
    hp: 18000, phaseTwo: 2 / 3, phaseThree: 1 / 3, radius: 340, minRadius: 180,
    shrink: 1.5, bodyRadius: 28, bossY: -100, entryX: -100, entryY: -140, firstAttack: 2,
    interval: Object.freeze([3.8, 3.2, 2.8]), delay: Object.freeze([1.5, 1.3, 1.2]),
    damage: Object.freeze([28, 34, 40]), contactDamage: 28, zoneRadius: 46, novaRadius: 145,
    spread: 100, beamWidth: 24, beamLength: 720, fanSpread: 0.32,
    columnR: 32, columnX: 130, columnY: 20, columnBack: 140, collisionMargin: 0.01,
    laneWidth: 62, laneGap: 100, waveOffset: 250, waveWidth: 72,
    tileRadius: 16, arenaTile: -12000, maxStep: 0.25,
    // ASSUMPTION: cosmetic values and temporary stone-column geometry.
    line: 3, columnHeight: 65, titleSize: 16, lineHeight: 23, hudX: 16,
    hudY: 16, hudWidth: 260, hudHeight: 94, padding: 12, bar: 7
  })
};
