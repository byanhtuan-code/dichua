import { handleAdmin } from '../../server/pt-game.js';
// /admin itself (the catch-all beside this file serves /admin/api/<action>).
export const onRequest = ({ request, env }) => handleAdmin(request, env, '');
