// Shared admission primitives for server-owned feature lists; future features can reuse them without new flags.
export const ALLOWLIST_MAX = 256, ALLOWLIST_MAX_LENGTH = 8192;
// pwd_ = password-login accounts: exactly 32 lowercase hex, the shape the id generator in w3-11-password-auth.js emits.
const ACCOUNT_ID = /^(?:tg_[1-9]\d{0,19}|google_[a-f0-9]{64}|pwd_[a-f0-9]{32})$/;

export function parseAccountList(value) {
  if (typeof value !== 'string' || value.length > ALLOWLIST_MAX_LENGTH) return [];
  const ids = [];
  for (const token of value.split(/[\s,]+/)) {
    if (!ACCOUNT_ID.test(token) || ids.includes(token)) continue;
    ids.push(token);
    if (ids.length === ALLOWLIST_MAX) break;
  }
  return ids;
}

export function accountListMode(value, absentMode = 'closed') {
  if (value === undefined || value === null) return absentMode;
  return parseAccountList(value).length ? 'list' : 'closed';
}

export function accountListAllowed(value, uid, aliases = [], absentMode = 'closed') {
  // An alias list can never authenticate a guest.
  if (typeof uid !== 'string' || !uid) return false;
  const mode = accountListMode(value, absentMode);
  if (mode !== 'list') return mode === 'off';
  const ids = new Set(parseAccountList(value));
  return [uid, ...(Array.isArray(aliases) ? aliases : [])].some(id => typeof id === 'string' && ids.has(id));
}

// The caller supplies the canonical session account, never an id or aliases from a request body.
export async function accountAliases(db, uid) {
  const aliases = [uid];
  if (typeof uid !== 'string' || !uid.startsWith('tg_')) return aliases;
  let links;
  try { links = await db.prepare('SELECT google_id FROM account_links WHERE tg_id = ? LIMIT 101').bind(uid).all(); }
  catch (e) { if (!/no such table/i.test(String(e?.message))) throw e; return aliases; }
  if (links.results.length > 100) throw Object.assign(new Error('account-unavailable'), { code: 'account-unavailable', status: 503 });
  aliases.push(...links.results.map(r => r.google_id).filter(id => /^google_[a-f0-9]{64}$/.test(id)));
  return aliases;
}
