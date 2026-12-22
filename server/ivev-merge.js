const lines = ['hp', 'dmg', 'spd', 'cdr', 'reduce', 'crit'];
const iv = value => Number.isInteger(value) && value >= -300 && value <= 300 ? value : null;
const points = value => Number.isSafeInteger(value) && value > 0 ? value : 0;

export function mergeIvEv(save, previous) {
  if (save.ivm || previous?.ivm) {
    const best = {};
    for (const dex of new Set([...Object.keys(save.ivm || {}), ...Object.keys(previous?.ivm || {})])) {
      if (!/^[1-9][0-9]{0,3}$/.test(dex)) continue;
      const current = iv(save.ivm?.[dex]), older = iv(previous?.ivm?.[dex]);
      if (current !== null || older !== null) best[dex] = Math.max(current ?? (save.owned?.[dex] || save.shiny?.[dex] ? 0 : -300),
        older ?? (previous?.owned?.[dex] || previous?.shiny?.[dex] ? 0 : -300));
    }
    save.ivm = best;
  }
  if (save.evs || previous?.evs) {
    const counters = {};
    for (const line of new Set([...Object.keys(save.evs || {}).filter(line => lines.includes(line)), ...lines])) {
      const value = Math.max(points(save.evs?.[line]), points(previous?.evs?.[line]));
      if (value) counters[line] = value;
    }
    save.evs = counters;
  }
  return save;
}

export function rollIv(save, dex, newSpecies, rng) {
  const rolled = Math.floor(rng() * 301) + Math.floor(rng() * 301) - 300;
  (save.ivm ||= {})[dex] = Math.max(iv(save.ivm?.[dex]) ?? (newSpecies ? -300 : 0), rolled);
  return rolled;
}

export const ivevEnabled = env => env?.IVEV_ENABLED === 'true';
