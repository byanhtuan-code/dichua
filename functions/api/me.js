import { handleMe } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleMe(request, env);
