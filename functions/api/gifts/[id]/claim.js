import { handleGifts } from '../../../../server/pt-game.js';
export const onRequest = ({ request, env, params }) => handleGifts(request, env, params.id);
