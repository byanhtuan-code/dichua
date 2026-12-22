import { cloudConfig, sessionAccount, seal, unseal, archivedLine, archivedReply, MAX_SAVE_BYTES } from './pt-cloud.js';
import { boundedText } from './body-limit.js';
import { SOCIAL_PLATFORMS, socialCode, socialFollowConfig, socialReceived, SOCIAL_FAMILY, socialFamilyArgs } from './social-follow-core.js';
import { typedMegaPendingFence } from './c8-mega-stone-types.js';
import { dailyDeliverySaveFence } from './c8-daily-delivery-schema.js';
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
} });
const TTL = 30 * 60 * 1000;
// Existing schema is a prerequisite. Missing tables fail closed; this handler executes no DDL.
export async function handleSocialFollow(request, env, { now = Date.now(), cfg = cloudConfig(env) } = {}) {
  const links = socialFollowConfig(env);
  if (!links || !cfg.enabled) return reply(404, { error: 'disabled' });
  if (!['GET', 'POST'].includes(request.method)) return reply(405, { error: 'method' });
  if (new URL(request.url).origin !== cfg.origin || (request.method === 'POST' && request.headers.get('Origin') !== cfg.origin)) return reply(403, { error: 'origin' });
  try {
    const account = await sessionAccount(cfg, request.headers.get('Cookie'), now), db = cfg.db;
    if (request.method === 'GET') {
      const items = [];
      for (const platform of SOCIAL_PLATFORMS) items.push({ platform, url: links[platform], received: !!account && await socialReceived(db, account, platform) });
      return reply(200, { ok: true, signedIn: !!account, items });
    }
    if (!account) return reply(401, { error: 'signed-out' });
    const text = await boundedText(request, 4096);
    if (text === null || new TextEncoder().encode(text).length > 4096) return reply(413, { error: 'too-large' });
    let input; try { input = JSON.parse(text); } catch { return reply(400, { error: 'body' }); }
    const platform = input?.platform;
    if (!SOCIAL_PLATFORMS.includes(platform) || !['open', 'claim'].includes(input.action)) return reply(400, { error: 'intent' });
    if (!links[platform]) return reply(409, { error: 'link-unavailable' });
    const gone = await archivedLine(db, account, input.created);
    if (gone) return reply(409, archivedReply(gone));
    if (account.startsWith('arch_') || await db.prepare('SELECT 1 FROM players WHERE account_id = ? AND banned <> 0').bind(account).first()) return reply(403, { error: 'account' });
    if (input.action === 'open') {
      const token = await seal(cfg.sessionSecret, 'social-follow', { a: account, p: platform, u: links[platform], e: now + TTL });
      return reply(200, { ok: true, platform, url: links[platform], token });
    }
    const token = await unseal(cfg.sessionSecret, 'social-follow', input.token, now);
    if (!token || token.a !== account || token.p !== platform || token.u !== links[platform]) return reply(403, { error: 'open-required' });
    const row = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
    if (!row) return reply(409, { error: 'save-required' });
    const save = JSON.parse(row.save);
    if (!Number.isSafeInteger(input.created) || save.created !== input.created) return reply(409, { error: 'line' });
    const response = async already => {
      const latest = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
      if (!latest || JSON.parse(latest.save).created !== input.created) return reply(409, { error: 'line' });
      return reply(200, { ok: true, platform, already, save: JSON.parse(latest.save), rev: latest.rev });
    };
    if (await socialReceived(db, account, platform)) return response(true);
    if (!Number.isSafeInteger(input.rev) || input.rev !== row.rev) return reply(409, { error: 'conflict' });
    if (!Number.isSafeInteger(save.tickets?.t10) || save.tickets.t10 < 0 || save.tickets.t10 >= Number.MAX_SAFE_INTEGER) return reply(409, { error: 'wallet' });
    const megaFence = await typedMegaPendingFence(db, account), dailyFence = await dailyDeliverySaveFence(db, account);
    if (megaFence.pending || dailyFence.pending) return reply(409, { error: 'reward-pending' });
    save.tickets.t10 += 1;
    save.socialFollowReceived = { ...save.socialFollowReceived, [platform]: true };
    save.updated = now;
    const updated = JSON.stringify(save);
    if (new TextEncoder().encode(updated).length > MAX_SAVE_BYTES) return reply(413, { error: 'too-large' });
    // The ledger key and credited save are one D1 transaction. The insert checks the current identity and raw save
    // inside the transaction; a simultaneous link/upload either precedes it or sees the incremented revision.
    const written = await db.batch([
      db.prepare(`INSERT INTO promo_redemptions(code, account_id, at)
        SELECT ?, ?, ? FROM saves s WHERE s.account_id = ? AND s.rev = ? AND s.save = ?
        AND NOT EXISTS(SELECT 1 FROM account_links WHERE google_id = ?)
        AND NOT EXISTS(SELECT 1 FROM players WHERE account_id = ? AND banned <> 0) AND ${megaFence.sql} AND ${dailyFence.sql}
        AND NOT EXISTS(SELECT 1 FROM promo_redemptions WHERE code = ? AND account_id IN (${SOCIAL_FAMILY}))`)
        .bind(socialCode(platform), account, now, account, row.rev, row.save, account, account, ...megaFence.args, ...dailyFence.args, socialCode(platform), ...socialFamilyArgs(account)),
      db.prepare('UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND changes() = 1')
        .bind(updated, now, account, row.rev)
    ]);
    if (Number(written[0]?.meta?.changes) !== 1) {
      if (await socialReceived(db, account, platform)) return response(true);
      return reply(409, { error: 'conflict' });
    }
    if (Number(written[1]?.meta?.changes) !== 1) throw Error('social credit invariant');
    return response(false);
  } catch { return reply(503, { error: 'unavailable' }); }
}
