import { linkedOut } from './public-ranking.js';
// Neither query reads a save JSON. The schema rollout is external and explicitly gated.
const eligible = `p.banned = 0 AND ${linkedOut('p.account_id')} AND EXISTS (SELECT 1 FROM saves s WHERE s.account_id = p.account_id)`;
const fields = 'p.account_id,p.nick,p.avatar_dex,p.avatar_shiny,p.frame,p.created_at,p.shiny_species';
export const SHINY_TOP_SQL = `SELECT ${fields} FROM players p WHERE ${eligible} ORDER BY p.shiny_species DESC,p.created_at ASC,p.account_id ASC LIMIT 100`;
export const SHINY_OWN_SQL = `SELECT ${fields} FROM players p WHERE p.account_id = ? AND ${eligible}`;
export const SHINY_RANK_SQL = `SELECT COUNT(*) + 1 AS rank FROM players p WHERE ${eligible} AND (p.shiny_species > ? OR (p.shiny_species = ? AND ((p.created_at IS NULL AND ? IS NOT NULL) OR p.created_at < ? OR ((p.created_at = ? OR (p.created_at IS NULL AND ? IS NULL)) AND p.account_id < ?))))`;
const output = (row, rank) => row ? {rank,nick:row.nick,avatarDex:row.avatar_dex||0,avatarShiny:!!row.avatar_shiny,frame:row.frame||'',shinySpecies:row.shiny_species} : null;
export async function materializedShinyBoard(db, account = null, mine = false) {
  if (mine && !account) return {rows:[],me:null};
  try {
    if (mine) {
      const own = await db.prepare(SHINY_OWN_SQL).bind(account).first();
      if (!own) return {rows:[],me:null};
      const rank = await db.prepare(SHINY_RANK_SQL).bind(own.shiny_species,own.shiny_species,own.created_at,own.created_at,own.created_at,own.created_at,own.account_id).first();
      return {rows:[],me:output(own,rank.rank)};
    }
    const rows = (await db.prepare(SHINY_TOP_SQL).all()).results || [];
    return {rows:rows.map((row,i)=>output(row,i+1)),me:null};
  } catch (error) {
    if (/no such (column|table)/i.test(String(error?.message))) return {rows:[],me:null};
    throw error;
  }
}
