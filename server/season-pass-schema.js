export async function passSchemaAvailable(db) {
  try {
    await db.prepare('SELECT 1 FROM season_pass_xp, season_pass_claims, season_pass_slots LIMIT 0').all();
    return true;
  } catch (error) {
    if (/no such table:\s*(?:main\.)?season_pass_(?:xp|claims|slots)\b/i.test(String(error.message))) return false;
    throw error;
  }
}
