// Server receipts survive client saves. This guards stale clients, not the baseline's entire client economy.
import '../js/systems/limited-merge.js';
import '../js/data/mega-pack3-release.js';
import '../js/data/limited-mega.js';
export function checkMegaEconomySave(previous, incoming) {
  if (!globalThis.LimitedTargetPolicy.allows(previous, incoming)) return false;
  const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(k => [k,sorted(value[k])])) : value;
  // Retain legacy evidence verbatim in meaning; client-owned fields never become authoritative grants.
  if (JSON.stringify(sorted(previous?.unlockedMega)) !== JSON.stringify(sorted(incoming?.unlockedMega))) return false;
  // The limited banner (js/systems/limited-merge.js) grows limitedMega on every pull. pt-cloud.js merges the stored copy
  // of the same save line into the upload with the same rule, which only raises, so a stale tab or an older client
  // cannot lower it there. Here a value is refused only when that merge cannot read it.
  const map = value => !!value && typeof value === 'object' && !Array.isArray(value);
  if (incoming?.limitedMega != null && !map(incoming.limitedMega)) return false;
  try { globalThis.LimitedMerge.mergeLimitedMega(map(previous?.limitedMega) ? previous.limitedMega : null, incoming?.limitedMega ?? null); }
  catch { return false; }
  const old = previous?.c8Economy, next = incoming?.c8Economy;
  const normalized = value => value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(k => ['calendar','limited','dailyOriginal'].includes(k) && Number.isSafeInteger(value[k]) && value[k] >= 0);
  if (!old) return next === undefined;
  if (!normalized(old) || !normalized(next)) return false;
  return JSON.stringify(Object.entries(old).sort()) === JSON.stringify(Object.entries(next).sort());
}

export function legacyMegaOutstanding(save) {
  return !!(save?.limitedMega?.total > 0 || Object.keys(save?.limitedMega?.owned || {}).length ||
    Object.keys(save?.limitedMega?.receipts || {}).length || Object.keys(save?.unlockedMega || {}).length);
}
