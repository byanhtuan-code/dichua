/* Limited Mega banner window. The window is configuration, never a launch date invented in source: it arrives in the
 * LIMITED_GACHA_WINDOW environment value and stays disabled until that value names an enabled window of exactly
 * fourteen days that ends on a UTC hour boundary with the owner's 17:00 UTC end. The browser asks this endpoint and
 * refuses paid pulls while the phase is not live, so a client clock cannot open or extend the banner. */
export const WINDOW_MS = 14 * 86400000;
export const END_HOUR_UTC = 17;
export const draftWindow = Object.freeze({ enabled: false, id: '', start: 0, end: 0 });

export function bannerWindow(env, now = Date.now()) {
  let config = draftWindow;
  try { if (env && env.LIMITED_GACHA_WINDOW) config = JSON.parse(env.LIMITED_GACHA_WINDOW); } catch (error) { config = draftWindow; }
  if (!config || typeof config !== 'object') config = draftWindow;
  const enabled = config.enabled === true && /^[a-z0-9_-]{1,48}$/.test(config.id || '') &&
    Number.isSafeInteger(config.start) && Number.isSafeInteger(config.end) &&
    config.end - config.start === WINDOW_MS && config.end % 3600000 === 0 &&
    new Date(config.end).getUTCHours() === END_HOUR_UTC;
  const phase = !enabled ? 'disabled' : now < config.start ? 'before' : now >= config.end ? 'after' : 'live';
  return { id: enabled ? config.id : '', enabled, start: enabled ? config.start : 0, end: enabled ? config.end : 0, now, phase };
}
