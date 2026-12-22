import { handleGifts } from '../../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleGifts(request, env, null);
