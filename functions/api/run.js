import { handleRun } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleRun(request, env);
