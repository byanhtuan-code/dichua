// Social campaign metadata uses existing promo_redemptions; no schema changes.
export const SOCIAL_PLATFORMS = Object.freeze(['instagram', 'youtube']);
export const socialCode = platform => 'campaign:social-follow:v1:' + platform;
export function socialFollowConfig(env) {
  if (typeof env?.SOCIAL_FOLLOW !== 'string' || env.SOCIAL_FOLLOW.trim() !== 'true') return null;
  let input; try { input = JSON.parse(env.SOCIAL_FOLLOW_LINKS || '{}'); } catch { input = {}; }
  const links = {};
  for (const platform of SOCIAL_PLATFORMS) {
    links[platform] = null;
    try {
      const raw = input?.[platform];
      if (typeof raw !== 'string' || raw.length > 2048) continue;
      const u = new URL(raw);
      const hosts = platform === 'instagram' ? ['instagram.com', 'www.instagram.com'] : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'];
      if (u.protocol === 'https:' && !u.username && !u.password && !u.port && hosts.includes(u.hostname)) links[platform] = u.href;
    } catch { /* Missing owner URLs leave a visible disabled button. */ }
  }
  return links;
}
// Both gameplay lines remain reward subjects after linking, including a discarded archived line.
export const SOCIAL_FAMILY = `SELECT ? AS account_id UNION SELECT google_id FROM account_links WHERE tg_id = ?
 UNION SELECT archive_id FROM link_events WHERE tg_id = ?`;
export const socialFamilyArgs = account => [account, account, account];
export async function socialReceived(db, account, platform) {
  return !!await db.prepare(`SELECT 1 FROM promo_redemptions WHERE code = ? AND account_id IN (${SOCIAL_FAMILY}) LIMIT 1`)
    .bind(socialCode(platform), ...socialFamilyArgs(account)).first();
}
// A cached tab refreshes before replacing a credited wallet. New clients carry the stamp even after spending.
export function socialSaveCompatible(prior, next) {
  return SOCIAL_PLATFORMS.every(platform => (prior?.socialFollowReceived?.[platform] === true) === (next?.socialFollowReceived?.[platform] === true));
}
