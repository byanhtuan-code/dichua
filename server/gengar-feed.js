// Read-only feeds for the Gengar Discord bot: public promo codes and a daily aggregate snapshot.
// GET only, SELECT only. Disabled (404) unless GENGAR_FEED_TOKEN is set; callers send it as a Bearer token.
// Only codes whose admin note contains "#discord" are listed, so private or gift codes never leak.

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' } });
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

function sameSecret(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export const PUBLIC_TAG = '#discord';
export const DAY_MS = 86_400_000;

export function promoStatus(row, now) {
  const total = Number(row.max_uses) > 0 ? Number(row.max_uses) : null;
  const used = Math.max(0, Number(row.uses) || 0);
  const remaining = total === null ? null : Math.max(0, total - used);
  if (row.expires_at && now > Number(row.expires_at)) return { total, remaining, status: 'expired' };
  if (total !== null && remaining === 0) return { total, remaining, status: 'used-up' };
  return { total, remaining, status: 'active' };
}

export async function promoFeed(db, now) {
  const rows = (await db.prepare(`SELECT code, reward, max_uses, uses, expires_at, created_at FROM promo_codes
    WHERE instr(lower(COALESCE(note, '')), ?) > 0 ORDER BY created_at DESC LIMIT 100`).bind(PUBLIC_TAG).all()).results || [];
  return { source: 'd1', generated_at: now, codes: rows.map(r => {
    let rewards = {};
    try { rewards = JSON.parse(r.reward) || {}; } catch { rewards = {}; }
    return { code: r.code, rewards, expires_at: r.expires_at ? Number(r.expires_at) : null, created_at: Number(r.created_at) || null, ...promoStatus(r, now) };
  }) };
}

// Only figures with a confirmed server-side source. Catches, Megas and region clears are not stored per player
// on the server, so they are reported as null ("not tracked") instead of an invented number.
export async function statsSnapshot(db, now) {
  const since = now - DAY_MS;
  const one = async (sql, ...args) => (await db.prepare(sql).bind(...args).first()) || {};
  const many = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results || [];
  const players = await one('SELECT COUNT(*) AS n FROM players WHERE banned = 0');
  const fresh = await one('SELECT COUNT(*) AS n FROM players WHERE banned = 0 AND created_at >= ?', since);
  const active = await one('SELECT COUNT(*) AS n FROM players WHERE banned = 0 AND last_seen >= ?', since);
  const runs = await one("SELECT COUNT(*) AS n FROM runs WHERE flags = '' AND created_at >= ?", since);
  const partners = await many(`SELECT partner_dex AS dex, COUNT(*) AS runs FROM runs WHERE flags = '' AND created_at >= ? AND partner_dex > 0
    GROUP BY partner_dex ORDER BY runs DESC, dex ASC LIMIT 5`, since);
  const regions = await many(`SELECT region, COUNT(*) AS runs FROM runs WHERE flags = '' AND created_at >= ? AND COALESCE(region, '') <> ''
    GROUP BY region ORDER BY runs DESC, region ASC LIMIT 6`, since);
  let shinies = null;
  try {
    const row = await one('SELECT COALESCE(SUM(shiny_species), 0) AS n FROM players WHERE banned = 0');
    shinies = Number(row.n) || 0;
  } catch (error) {
    if (!/\bno such (?:column: (?:players\.)?shiny_species|table: (?:main\.)?players)\b/i.test(error?.message)) throw error;
  }
  return { source: 'd1', generated_at: now, window: { from: since, to: now },
    players_total: Number(players.n) || 0, new_players_24h: Number(fresh.n) || 0, active_players_24h: Number(active.n) || 0,
    runs_24h: Number(runs.n) || 0, shiny_species_total: shinies,
    top_partners: partners.map(p => ({ dex: Number(p.dex), runs: Number(p.runs) })),
    regions: regions.map(r => ({ region: String(r.region), runs: Number(r.runs) })),
    catches_24h: null, megas_24h: null, region_clears_24h: null };
}

export async function handleGengarFeed(request, env, kind, { now = Date.now() } = {}) {
  const secret = String(env.GENGAR_FEED_TOKEN || '').trim();
  if (!secret || !env.DB) return notFound();
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ') || !sameSecret(auth.slice(7).trim(), secret)) return notFound();
  if (request.method !== 'GET') return json(405, { error: 'method' });
  try {
    if (kind === 'promo') return json(200, await promoFeed(env.DB, now));
    if (kind === 'stats') return json(200, await statsSnapshot(env.DB, now));
    return notFound();
  } catch { return json(503, { error: 'unavailable' }); }
}
