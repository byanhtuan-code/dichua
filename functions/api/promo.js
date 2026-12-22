import { handlePromo } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handlePromo(request, env);
