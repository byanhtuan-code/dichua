import { handleAdmin } from '../../server/pt-game.js';
// /admin is the page; /admin/api/<action> are its POST actions. Everyone outside ADMIN_ACCOUNT_IDS gets 404.
export const onRequest = ({ request, env, params }) => {
  const p = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  if (p.length === 0) return handleAdmin(request, env, '');
  if (p.length === 2 && p[0] === 'api') return handleAdmin(request, env, p[1]);
  return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
};
