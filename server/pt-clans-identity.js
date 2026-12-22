// Clans V2 identity (spec §2 B4; Review A 92c0a6b6 F3): tag, description, join requirements. Gated by CLAN_FOUNDING_V2_ENABLED
// together with migration 0036. Requirement values are owner questions: the server accepts only 0 (disabled), never a threshold.
import { nickProblem, textProblem } from './nick.js';

export const IDENTITY = Object.freeze({ tagMin: 3, tagMax: 5, descriptionMax: 120 });
export async function identityInstalled(db) {
  const cols = new Set(((await db.prepare('PRAGMA table_info(clans)').all()).results || []).map(c => c.name));
  return ['tag', 'description', 'req_level', 'req_wins'].every(c => cols.has(c));
}
// Validates the optional identity fields of a request body. Absent/empty = null. Returns {tag, description} or {error}.
export function identityFields(b) {
  const raw = v => (v === undefined || v === null ? '' : v);
  const tagIn = raw(b.tag), descIn = raw(b.description);
  if (typeof tagIn !== 'string' || typeof descIn !== 'string') return { error: 'bad-body' };
  for (const k of ['reqLevel', 'reqWins']) if (b[k] !== undefined && b[k] !== 0) return { error: 'req-disabled' };
  let tag = null, description = null;
  if (tagIn !== '') {
    if (!/^[A-Za-z0-9]+$/.test(tagIn) || tagIn.length < IDENTITY.tagMin || tagIn.length > IDENTITY.tagMax) return { error: 'tag' };
    if (nickProblem(tagIn)) return { error: 'tag' };
    tag = tagIn.toUpperCase();
  }
  if (descIn !== '') {
    if (/\p{Cc}/u.test(descIn)) return { error: 'description' };
    const d = descIn.trim();
    if (d.length > IDENTITY.descriptionMax || textProblem(d)) return { error: 'description' };
    description = d || null;
  }
  return { tag, description };
}
export async function tagTaken(db, tag, exceptClan = null) {
  if (!tag) return false;
  return !!await db.prepare('SELECT 1 FROM clans WHERE tag=? COLLATE NOCASE AND archived_at IS NULL AND id IS NOT ?').bind(tag, exceptClan).first();
}
export const isTagConflict = e => /clans_tag_live|UNIQUE constraint failed: clans\.tag/i.test(String(e && e.message));
