import { handleGift } from '../../../server/pt-game.js';
export const onRequest = ({ request, env }) => handleGift(request, env, 'claim');
