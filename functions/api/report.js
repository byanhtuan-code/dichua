import { handleReport } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleReport(request, env);
