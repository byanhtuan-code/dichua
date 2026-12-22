import { handleTop3 } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleTop3(request, env);
