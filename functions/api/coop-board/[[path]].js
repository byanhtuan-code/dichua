import { handleCoopBoard } from '../../../server/coop-board.js';
export const onRequest = ({ request, env }) => handleCoopBoard(request, env);
