// Feature admission uses only canonical server sessions and the shared account matcher.
import { accountAliases, accountListAllowed } from './account-access.js';
export function socialEnabled(env, feature) {
  return ['true', 'allowlist'].includes(String(env?.[feature + '_ENABLED'] ?? '').trim().toLowerCase());
}
export async function socialAllowed(env, feature, uid) {
  if (!socialEnabled(env, feature) || typeof uid !== 'string' || !uid) return false;
  const mode = String(env[feature + '_ENABLED']).trim().toLowerCase();
  const list = env[feature + '_ALLOWLIST'];
  const absent = mode === 'true' ? 'off' : 'closed';
  if (!accountListAllowed(list, uid, [], absent) && (list === undefined || list === null)) return false;
  return accountListAllowed(list, uid, await accountAliases(env.DB, uid), absent);
}
