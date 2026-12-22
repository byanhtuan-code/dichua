/* D3 of DECISIONS-MM-OWNER-20261025: two searches, "Обычный" and "Прокачанный"; the queues are separate and the player
   picks one when pressing "Найти игру". The client sends the mode only — whether an account counts as advanced is the
   server's own decision, taken from data the account already uploads. No new counter, no new column and no migration.

   Metric: the total of the species upgrade levels in the cloud save (save.speciesUpg, js/core/db.js: dex -> {upgrade id ->
   level}), each level clamped to the largest per-upgrade maximum of js/data/species-upgrades.js. Why this and not wins or
   owned species: a species upgrade is bought with stardust and applies to the partner in every run (systems/economy.js
   prices, data/species-upgrades.js effects), so it is the one existing number that measures how strong a player actually
   brings into a co-op room. Wins and collection size measure time played and luck, and neither changes what the partner
   gets. No new field is stored anywhere: the verdict is recomputed from the save on every advanced find.

   The threshold and the clamp are the only numbers here and both are marked: the threshold is an ASSUMPTION for the
   owner's playtest, the clamp mirrors the client's upgrade table. */
export const ADVANCED_MIN_LEVELS = 40; // ASSUMPTION: about half of one fully upgraded species (81 levels), i.e. a mid-game investment, not an endgame one.
export const ADVANCED_MAX_LEVEL = 10; // Largest `max` in js/data/species-upgrades.js (hp, atk, crit), so an edited save cannot inflate one level past the table.

/* Total levels of species upgrades in a save. Only safe positive integers of known shape count: keys must look like a
   dex, values must be whole levels. The save is written by the client, so this is a gate for honest players, not an
   anti-cheat boundary; a save that fails to parse simply counts as zero. */
export function advancedLevels(save) {
  const upg = save && save.speciesUpg;
  if (!upg || typeof upg !== 'object' || Array.isArray(upg)) return 0;
  let total = 0;
  for (const dex of Object.keys(upg)) {
    if (!/^[0-9]{1,4}$/.test(dex) || Number(dex) < 1) continue;
    const levels = upg[dex];
    if (!levels || typeof levels !== 'object' || Array.isArray(levels)) continue;
    for (const id of Object.keys(levels)) {
      const level = levels[id];
      if (!Number.isSafeInteger(level) || level <= 0) continue;
      total += Math.min(level, ADVANCED_MAX_LEVEL);
    }
  }
  return total;
}

export function isAdvanced(save) { return advancedLevels(save) >= ADVANCED_MIN_LEVELS; }

/* The cloud save of one account, read only when a player asks for the advanced queue. A database without the saves
   table (a fresh local stand, or a deployment that never stored a save) means "no save" rather than an error; any other
   failure is rethrown, so the route answers coop-unavailable instead of pretending the account is weak. */
export async function cloudSaveOf(db, uid) {
  if (!db) return null;
  try {
    const row = await db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(uid).first();
    if (!row || typeof row.save !== 'string') return null;
    const save = JSON.parse(row.save);
    return save && typeof save === 'object' && !Array.isArray(save) ? save : null;
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return null;
    throw e;
  }
}

/* The server's verdict for one find: the mode the client asked for and whether this account may use it. */
export async function advancedVerdict(db, uid, mode) {
  if (mode !== 'advanced') return false;
  return isAdvanced(await cloudSaveOf(db, uid));
}
