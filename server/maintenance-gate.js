// Maintenance gate for page loads (1.7). Only document navigations to the game pages are checked: assets, /api, /admin
// and the privacy page pass untouched, so a tab that is already open keeps playing and saving. The flag is read from
// D1 at most once per 30 s per isolate (server/admin-core.js maintenance()).
import { maintenance, maintenancePage } from './admin-core.js';

const PASS = /^\/(api|admin|assets|css|js|privacy\.html|favicon\.ico|manifest\.webmanifest|sw\.js|version\.json|robots\.txt)(\/|$)/;
export function isPageLoad(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const path = new URL(request.url).pathname;
  if (PASS.test(path)) return false;
  const mode = request.headers.get('Sec-Fetch-Mode'), dest = request.headers.get('Sec-Fetch-Dest');
  if (mode || dest) return mode === 'navigate' || dest === 'document';
  return /text\/html/.test(request.headers.get('Accept') || '');
}

export async function maintenanceGate(request, env, next, { now = Date.now() } = {}) {
  if (env && env.DB && isPageLoad(request)) {
    const m = await maintenance(env.DB, now);
    if (m) {
      return new Response(maintenancePage(m, now), { status: 503, headers: {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': m.until > now ? String(Math.ceil((m.until - now) / 1000)) : '600',
        'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
    }
  }
  return next();
}
