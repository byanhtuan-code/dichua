/* Mega and Primal forms (1.1, E9). Sprites: SpriteCollab forms in assets/pokemon/<dex>/f/<form>/ (G.SPRITE_FORMS,
 * tools/fetch_sprites.py --forms). Ordinary Mega bosses use the non-legendary forms; legendary forms appear in rifts.
 * kind picks the title text: mega, megaX, megaY or primal. */
G.MEGA = {
  from: 720,          // First boss slot that can be a Mega (12:00).
  every: 1,           // Every Nth boss from there: the 12:00 and 15:00 bosses (owner decision 20.10).
  riftFrom: 900,      // Rift legendaries may be Mega or Primal after 15:00 ...
  riftChance: 0.2,    // ... with this chance, when the species has such a form.
  transformAt: 2,     // Seconds in the normal form before the Mega Evolution.
  hp: 1.6, dmg: 1.2, size: 1.15,
  dust: 25, ballBoost: 2
};
G.MEGAS = [
  { dex: 6, form: '0001', kind: 'megaX' }, { dex: 65, form: '0001', kind: 'mega' }, { dex: 94, form: '0001', kind: 'mega' },
  { dex: 115, form: '0001', kind: 'mega' }, { dex: 142, form: '0001', kind: 'mega' }, { dex: 208, form: '0001', kind: 'mega' },
  { dex: 229, form: '0001', kind: 'mega' }, { dex: 248, form: '0001', kind: 'mega' }, { dex: 282, form: '0001', kind: 'mega' },
  { dex: 302, form: '0001', kind: 'mega' }, { dex: 303, form: '0001', kind: 'mega' }, { dex: 308, form: '0001', kind: 'mega' },
  { dex: 310, form: '0001', kind: 'mega' }, { dex: 323, form: '0001', kind: 'mega' }, { dex: 334, form: '0001', kind: 'mega' },
  { dex: 354, form: '0001', kind: 'mega' }, { dex: 359, form: '0001', kind: 'mega' }, { dex: 362, form: '0001', kind: 'mega' },
  { dex: 428, form: '0001', kind: 'mega' }, { dex: 448, form: '0001', kind: 'mega' }, { dex: 475, form: '0001', kind: 'mega' },
  { dex: 530, form: '0001', kind: 'mega' }, { dex: 604, form: '0001', kind: 'mega' }, { dex: 670, form: '0006', kind: 'mega' },
  { dex: 691, form: '0001', kind: 'mega' }, { dex: 780, form: '0001', kind: 'mega' }, { dex: 978, form: '0003', kind: 'mega' },
  // Legendary forms for rifts.
  { dex: 150, form: '0002', kind: 'megaY' }, { dex: 380, form: '0001', kind: 'mega' }, { dex: 381, form: '0001', kind: 'mega' },
  { dex: 382, form: '0001', kind: 'primal' }, { dex: 383, form: '0001', kind: 'primal' }, { dex: 384, form: '0001', kind: 'mega' },
  { dex: 491, form: '0002', kind: 'mega' }, { dex: 719, form: '0001', kind: 'mega' }, { dex: 807, form: '0001', kind: 'mega' }
];
for (const m of G.MEGAS) m.key = m.dex + '/f/' + m.form;
// Player choices are a separate allowlist; boss/rift availability remains unchanged.
G.PLAYER_MEGAS = Object.freeze([6, 65, 248, 94, 115, 142, 150, 80, 208, 229].map(dex =>
  Object.freeze(dex === 80 ? { dex, form: '0002', key: '80/f/0002', kind: 'mega' } : { ...G.MEGAS.find(m => m.dex === dex) })).concat(
    (G.MEGA_PACK3_RELEASE || []).map(({ dex, form, key, kind }) => Object.freeze({ dex, form, key, kind }))));
G.MEGA_PLAYER = Object.freeze({ at: 900, attack: 1.20, speed: 1.08, hp: 1.20, draw: 1.12 });
// KO-driven temporary Mega (solo only). Every number is a DRAFT until the owner's playtests; change one knob at a time.
// The permanent Mega above is untouched: this buff is a separate object and is applied reversibly through the buffs group.
G.KO_MEGA = Object.freeze({
  enabled: true,
  koToFill: 111,           // Owner 14.11: 111 KOs, always (flat, no growth).
  durationS: 20,           // Owner 14.11: 20 s first, then test (run time, not wall time).
  buff: Object.freeze({ hp: 1.20, attack: 1.10, speed: 1.00, draw: 1.12 }),
  fx: Object.freeze({ firstS: 2.4, flashS: 0.35, flashAlpha: 0.35 })
});
