import { trainerPublicFields } from './public-ranking.js';
// Reuse the existing public card validator and pinned species inventory.
export function shinySpeciesCount(save) {
  return trainerPublicFields(save).shinySpecies;
}
// Compare the exact committed revision and bytes again inside this statement. A delayed older push cannot overwrite a newer count.
export async function updateShinyCounter(db, account, save, revision, committedJSON) {
  try {
    const result = await db.prepare('UPDATE players SET shiny_species = ? WHERE account_id = ? AND EXISTS (SELECT 1 FROM saves s WHERE s.account_id = players.account_id AND s.rev = ? AND s.save = ?)').bind(shinySpeciesCount(save), account, revision, committedJSON).run();
    return Number(result.meta?.changes ?? result.changes) === 1;
  } catch { /* Counter rollout/failure must never change an accepted save response. */ return false; }
}
