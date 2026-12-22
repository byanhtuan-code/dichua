/* Initial move data for all 29 original starters; the first-partner offer uses 27 evolving lines. */
G.STARTERS = [
  { dex: 1,   start: 'vine-whip',     traits: ['loyal', 'patient'] },
  { dex: 4,   start: 'ember',         traits: ['brave', 'impulsive'] },
  { dex: 7,   start: 'water-gun',     traits: ['careful', 'loyal'] },
  { dex: 152, start: 'vine-whip',     traits: ['sweet', 'patient'] },
  { dex: 155, start: 'ember',         traits: ['shy', 'impulsive'] },
  { dex: 158, start: 'water-gun',     traits: ['mischievous', 'brave'] },
  { dex: 252, start: 'razor-leaf',    traits: ['serene', 'clever'] },
  { dex: 255, start: 'ember',         traits: ['cheerful', 'brave'] },
  { dex: 258, start: 'water-gun',     traits: ['tenacious', 'loyal'] },
  { dex: 387, start: 'vine-whip',     traits: ['patient', 'tenacious'] },
  { dex: 390, start: 'ember',         traits: ['mischievous', 'cheerful'] },
  { dex: 393, start: 'bubble',        traits: ['proud', 'careful'] },
  { dex: 495, start: 'razor-leaf',    traits: ['proud', 'clever'] },
  { dex: 498, start: 'ember',         traits: ['tenacious', 'cheerful'] },
  { dex: 501, start: 'water-gun',     traits: ['brave', 'mischievous'] },
  { dex: 650, start: 'vine-whip',     traits: ['mischievous', 'tenacious'] },
  { dex: 653, start: 'ember',         traits: ['clever', 'serene'] },
  { dex: 656, start: 'water-gun',     traits: ['serene', 'clever'] },
  { dex: 722, start: 'razor-leaf',    traits: ['serene', 'sweet'] },
  { dex: 725, start: 'ember',         traits: ['solitary', 'proud'] },
  { dex: 728, start: 'bubble',        traits: ['cheerful', 'sweet'] },
  { dex: 810, start: 'vine-whip',     traits: ['cheerful', 'mischievous'] },
  { dex: 813, start: 'ember',         traits: ['impulsive', 'cheerful'] },
  { dex: 816, start: 'water-gun',     traits: ['shy', 'clever'] },
  { dex: 906, start: 'razor-leaf',    traits: ['solitary', 'clever'] },
  { dex: 909, start: 'ember',         traits: ['calm', 'tenacious'] },
  { dex: 912, start: 'water-gun',     traits: ['proud', 'careful'] },
  { dex: 54,  start: 'confusion',     traits: ['chaotic', 'shy'] },
  { dex: 79,  start: 'confusion',     traits: ['calm', 'patient'] }
];

G.STARTER_BY = {};
for (const s of G.STARTERS) G.STARTER_BY[s.dex] = s;

/* Starting move for any owned species, including starters and gacha results. */
G.startMoveOf = dex => {
  const s = G.STARTER_BY[dex];
  return s ? s.start : G.Moves.startFor(G.DEX_BY[dex]);
};

/* Second starting move (Lab Repertoire, perks.startMoves >= 2). save.pstart2[dex] holds a move id, or '' for an explicit
   random pick; a missing entry is random too. Eligible: the species pool without buff-only moves, without moves marked
   `original` (none exist in this catalog, so nothing is excluded by that rule), without the first move and without the
   bans used in the run. An ineligible stored choice falls back to the existing random pick. Daily runs never read it. */
G.start2Bans = (save, dex) => {
  const perks = G.Upgrades.perks(G.Eco.lab(save));
  return (save && save.pban && Array.isArray(save.pban[dex]) ? save.pban[dex] : []).slice(0, perks.bans);
};
G.start2Allowed = save => !!save && G.Upgrades.perks(G.Eco.lab(save)).startMoves >= 2;
G.start2Choices = (dex, first = G.startMoveOf(dex), bans = []) => {
  const mon = G.DEX_BY[dex];
  if (!mon) return [];
  return G.Moves.poolFor(mon).filter(id => {
    const d = G.Moves.BY_ID[id];
    return d && d.kind !== 'buff' && !d.original && id !== first && !bans.includes(id);
  });
};
/* The stored choice when it is legal for this first move and these bans, otherwise null (random). */
G.startMove2Of = (dex, save, first = G.startMoveOf(dex), bans = []) => {
  const pick = save && save.pstart2 && save.pstart2[dex];
  return pick && G.start2Choices(dex, first, bans).includes(pick) ? pick : null;
};
G.setStartMove2 = (save, dex, id) => {
  if (!save || !G.DEX_BY[dex] || !G.start2Allowed(save)) return false;
  if (id !== '' && !G.start2Choices(dex, G.startMoveOf(dex), G.start2Bans(save, dex)).includes(id)) return false;
  save.pstart2 = save.pstart2 || {}; save.pstart2[dex] = id;
  return true;
};
/* Keep only '' or a choice legal next to the current first move; used on load and after a merge. Bans are checked at run start. */
G.cleanStart2 = save => {
  if (!save) return;
  if (!save.pstart2 || typeof save.pstart2 !== 'object' || Array.isArray(save.pstart2)) save.pstart2 = {};
  for (const d of Object.keys(save.pstart2)) {
    const v = save.pstart2[d];
    if (!G.DEX_BY[d] || typeof v !== 'string' || (v !== '' && !G.start2Choices(+d).includes(v))) delete save.pstart2[d];
  }
};

// First-partner offers are independent from the walking-egg incubator and full roster.
// rc-1.1b offer (v 2): one of Bulbasaur / Charmander / Squirtle, one starter of each of the two other types,
// Mareep (179), Houndour (228) and one more random starter from the three pools; exactly one of the three classics.
G.FIRST_PARTNER = { taps: 5, classic: { grass: 1, fire: 4, water: 7 }, extra: [179, 228], pools: {
  fire: [4,155,255,390,498,653,725,813,909],
  water: [7,158,258,393,501,656,728,816,912],
  grass: [1,152,252,387,495,650,722,810,906]
} };
G.FirstPartner = (() => {
  const types = Object.keys(G.FIRST_PARTNER.pools);
  const classic = Object.values(G.FIRST_PARTNER.classic);
  const allPool = () => types.flatMap(t => G.FIRST_PARTNER.pools[t]);
  /* Type of an offered egg: its starter pool, otherwise the species' first type (egg colour). */
  function typeOf(dex) {
    const t = types.find(k => G.FIRST_PARTNER.pools[k].includes(dex));
    return t || (G.DEX_BY && G.DEX_BY[dex] ? G.DEX_BY[dex].types[0] : 'normal');
  }
  function create(random = Math.random) {
    const pick = list => list[Math.floor(random() * list.length)];
    const t0 = pick(types), first = G.FIRST_PARTNER.classic[t0];
    const others = types.filter(t => t !== t0).map(t => pick(G.FIRST_PARTNER.pools[t].filter(d => !classic.includes(d))));
    const used = new Set([first, ...others, ...G.FIRST_PARTNER.extra]);
    const last = pick(allPool().filter(d => !used.has(d) && !classic.includes(d)));
    const ids = [first, ...others, ...G.FIRST_PARTNER.extra, last];
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return { v: 2, ids, cracks: [0,0,0,0,0,0], selected: null, begun: false };
  }
  function valid(o) {
    if (!(o && o.v === 2 && Array.isArray(o.ids) && o.ids.length === 6 && new Set(o.ids).size === 6)) return false;
    const pool = allPool();
    if (!G.FIRST_PARTNER.extra.every(d => o.ids.includes(d))) return false;
    if (o.ids.filter(d => classic.includes(d)).length !== 1) return false;
    if (!o.ids.every(d => pool.includes(d) || G.FIRST_PARTNER.extra.includes(d))) return false;
    return Array.isArray(o.cracks) && o.cracks.length === 6 && o.cracks.every(n => Number.isInteger(n) && n >= 0 && n <= G.FIRST_PARTNER.taps);
  }
  function ensure(save) {
    // A save that already has its partner keeps whatever offer it has (v 1 included).
    if (save.partner && save.firstPartner) return save.firstPartner;
    if (!valid(save.firstPartner)) save.firstPartner = create();
    const o = save.firstPartner;
    if (!Number.isInteger(o.selected) || o.selected < 0 || o.selected > 5 || o.cracks[o.selected] !== G.FIRST_PARTNER.taps) o.selected = null;
    return o;
  }
  function confirm(save) {
    if (save.partner || !valid(save.firstPartner)) return false;
    const o = save.firstPartner, i = o.selected;
    if (!Number.isInteger(i) || i < 0 || i > 5 || o.cracks[i] !== G.FIRST_PARTNER.taps) return false;
    const dex = o.ids[i];
    save.partner = save.starter = dex;
    save.owned[dex] = save.owned[dex] || { at: Date.now(), from: 'starter' };
    return true;
  }
  return { create, valid, ensure, confirm, typeOf };
})();
