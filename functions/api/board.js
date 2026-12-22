import { handleBoard } from '../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleBoard(request, env);
