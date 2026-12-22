import { handleNick } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleNick(request, env);
