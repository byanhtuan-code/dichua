// Extraction (Amber Ebb) save-side helpers shared by the dupe exchange (server/pt-extraction.js) and the save gate
// (fixTradedCopies in server/pt-trade.js). Pure functions over the cloud save plus one read of done dupe rows.
// A free copy is n = got - out - used - rec, the same rule as js/systems/copies.js and server/pt-trade.js.
import RARITY from './pokedex-rarity.json' with { type: 'json' };
import { LEGENDARY } from './legendary.js';

export const EXTRACTION_MAX_DEX = 1025;

const int = (v, fallback = 0) => (Number.isSafeInteger(v) && v >= 0 ? v : fallback);
export const entryOf = (save, dex, shiny) => save && (shiny ? save.shiny : save.owned) && (shiny ? save.shiny : save.owned)[dex];
export const outOf = entry => int(entry && entry.out);
export const usedOf = entry => int(entry && entry.used);
export const recOf = entry => int(entry && entry.rec);
export function countOf(entry) {
  if (!entry) return 0;
  return Math.max(0, int(entry.got, 1) - outOf(entry) - usedOf(entry) - recOf(entry));
}
export const copiesOf = (save, dex, shiny) => countOf(entryOf(save, dex, shiny));
export const starsOf = (save, dex, max = 4) => Math.min(max, usedOf(entryOf(save, dex, false)) + usedOf(entryOf(save, dex, true)));

/* Partner, PC favourite and profile favourites are protected, like the client's G.Copies.protectedSpecies. The profile
   list stores {dex, shiny} objects, so an exchange checks the object's dex instead of comparing the object itself. */
export function protectedSpecies(save, dex) {
  if (!save) return false;
  if (String(save.partner) === String(dex)) return true;
  if (save.fav && save.fav[dex] && save.fav[dex].on) return true;
  const favs = save.profile && Array.isArray(save.profile.favs) ? save.profile.favs : [];
  return favs.some(x => x && (typeof x === 'object' ? String(x.dex) === String(dex) : String(x) === String(dex)));
}

export const rarityOf = dex => (Number.isSafeInteger(RARITY[dex]) ? RARITY[dex] : 0);
export const isLegendary = dex => LEGENDARY.has(Number(dex));

/* DRAFT: floor(base * (shiny ? 3 : 1) * (1 + 0.25 * stars)). Stars are a price bonus, not spent here. */
export function shardsFor(rarity, shiny, stars, dupes) {
  const base = dupes.rates[rarity];
  if (!Number.isSafeInteger(base) || base <= 0) return 0;
  return Math.floor(base * (shiny ? dupes.shiny : 1) * (1 + dupes.star * stars));
}

/* Total copies already exchanged for this account, by dex and shiny. An absent table (old database) reads as none. */
export async function dupesOut(db, account) {
  const out = new Map();
  try {
    const rows = (await db.prepare("SELECT dex, shiny, SUM(qty) AS qty FROM extraction_dupes WHERE account_id = ? AND state = 'done' GROUP BY dex, shiny").bind(account).all()).results || [];
    for (const row of rows) {
      const key = String(row.dex) + (row.shiny ? 's' : '');
      out.set(key, (out.get(key) || 0) + int(row.qty));
    }
  } catch { /* no extraction tables yet */ }
  return out;
}

/* P3 offline-recycle mitigation: a copy traded or exchanged on one device and recycled offline on another can count
   twice (out and rec) for a single copy. Only the part that can be explained by an Extraction exchange for this dex is
   forgiven: excess rec above got - out - used is clamped by at most `exchanged`, and only a fully repaired entry is
   exempt from the "a copy must stay" rejection. An overspend with no exchange stays an untrusted client update. */
export function clampRecycled(save, exchanged = new Map()) {
  const clamped = new Set();
  for (const shiny of [false, true]) {
    const box = save && (shiny ? save.shiny : save.owned);
    if (!box || typeof box !== 'object') continue;
    for (const dex of Object.keys(box)) {
      const e = box[dex];
      if (!e || typeof e !== 'object') continue;
      const normalMax = Math.max(0, int(e.got, 1) - outOf(e) - usedOf(e));
      const excess = recOf(e) - normalMax;
      if (excess <= 0) continue;
      const forgiven = Math.min(excess, int(exchanged.get(String(dex) + (shiny ? 's' : ''))));
      if (forgiven < excess) continue;                       // more than the exchange can explain: leave it to the guard
      e.rec = normalMax;
      clamped.add((shiny ? 's:' : 'n:') + dex);
    }
  }
  return clamped;
}
