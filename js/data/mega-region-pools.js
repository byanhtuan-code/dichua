/* Mega access A2 (spec SPEC-MEGA-ACCESS-A2-20261117.md, owner "yes" to the A2 table on
 * 17.11.2026): every pull on a region banner may drop a Mega stone of that region's pool, the player picks one target
 * per region, and a stone of an already owned form raises its Mega level. This file is the only tuning source; the
 * model lives in js/systems/mega-region.js and the Pages Function imports both, so the numbers are written once.
 *
 * Both features stay off unless the server flags MEGA_REGION_POOLS / MEGA_LEVELS are the string 'true'
 * (server/mega-region-flags.js). With both off nothing here is read by any live path.
 *
 * `open` holds the owner's answers to the spec's open questions (DECISIONS.md 17.11.2026, via MAIN). Change a value
 * only with the owner's word in DECISIONS.md. Question 4 (earlier activation) was answered "no knob for now", so it
 * has no entry here and no code. */
(function (root) {
  const f = (dex, form) => dex + '/f/' + (form || '0001');
  root.MEGA_REGION_POOLS = Object.freeze({
    v: 1,
    // Approved table (owner 17.11): 1/3000 per pull, 1 in 10 shiny, 50% target, 3rd stone is the target after 2 misses.
    dropOneIn: 3000,
    shinyOneIn: 10,
    targetShare: 0.5,
    targetPityMisses: 2,
    // Approved table: Mega level 0..5, +6% damage and +6% HP per level, applied while Mega.
    levelMax: 5,
    levelDamage: 0.06,
    levelHp: 0.06,
    open: Object.freeze({
      overflowDust: 3000,          // Q1: a stone that cannot unlock, shiny-unlock or level (level max) pays 3000 dust.
      oldStonesLevelUp: true,      // Q2: a stored limited universal stone may unlock OR level up (player choice).
      galarTab: true,              // Q3: the Galar banner stays, with no Mega section (its pool is empty).
      bossFormsDisplay: 'comingShadow' // Q5: Alola/Paldea show "Coming soon" with silhouettes of existing sprites.
    }),
    // Spec section 2. A form drops only while it is a playable Mega (G.PLAYER_MEGAS) and not hidden from the UI;
    // every other listed form is "coming" and cannot drop.
    // T094 (option A): 254 (hoenn) and 701 (kalos) are listed for the new Mega forms; js/data/mega-new-forms.js (poolListed)
    // keeps each out of its list until both its move flag and its pool flag are on, so the page lists read as before.
    regions: Object.freeze({
      kanto: Object.freeze([f(6), f(65), f(94), f(115), f(142), f(150, '0002'), f(80, '0002')]),
      johto: Object.freeze([f(208), f(229), f(248), f(227)]),
      hoenn: Object.freeze([f(282), f(302), f(303), f(310), f(319), f(323), f(334), f(354), f(359), f(362), f(380),
        f(381), f(383), f(384), f(308), f(254)]),
      sinnoh: Object.freeze([f(428), f(448), f(475), f(491, '0002')]),
      unova: Object.freeze([f(530), f(604)]),
      kalos: Object.freeze([f(719), f(670, '0006'), f(691), f(701)]),
      alola: Object.freeze([f(780), f(807)]),
      galar: Object.freeze([]),
      paldea: Object.freeze([f(978, '0003')])
    }),
    // Region banner generation -> region id (js/data/regions.js order).
    genRegion: Object.freeze({ 1: 'kanto', 2: 'johto', 3: 'hoenn', 4: 'sinnoh', 5: 'unova', 6: 'kalos', 7: 'alola', 8: 'galar', 9: 'paldea' }),
    /* 1.46 banner Mega (gdd/SPEC-A2-BANNER-MEGA-146-20261119.md, the owner 19.11 16:15 + MAIN D1-D7). Read only while the
     * server flags MEGA_BANNER_OPEN_POOL (alola, galar, paldea) or MEGA_LIMITED_DROPS (limited) are on. Every number here
     * is a DRAFT placeholder (D4: the approved A2 table) until the owner's playtest; change one knob at a time, owner word
     * in DECISIONS.md first. `pool`: 'open' = the union of the `openFrom` region pools, 'limited' = the Limited banner's
     * featured forms (G.LIMITED_MEGA.forms); both filtered to playable, not hidden forms at runtime. The key is also
     * the D1 counter key, so target pity is kept per banner (D6). Regions not listed keep the approved values above. */
    openFrom: Object.freeze(['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos']),
    banners: Object.freeze({
      alola: Object.freeze({ pool: 'open', draft: true, dropOneIn: 3000, shinyOneIn: 10, targetShare: 0.5, targetPityMisses: 2 }),
      galar: Object.freeze({ pool: 'open', draft: true, dropOneIn: 3000, shinyOneIn: 10, targetShare: 0.5, targetPityMisses: 2 }),
      paldea: Object.freeze({ pool: 'open', draft: true, dropOneIn: 3000, shinyOneIn: 10, targetShare: 0.5, targetPityMisses: 2 }),
      limited: Object.freeze({ pool: 'limited', draft: true, dropOneIn: 3000, shinyOneIn: 10, targetShare: 0.5, targetPityMisses: 2 })
    }),
    tuning: 'a2-banner-draft-20261119'
  });
})(typeof G !== 'undefined' ? G : globalThis);
