import { handleShinyBoard } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleShinyBoard(request, env);
