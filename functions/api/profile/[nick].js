import { handleProfile } from '../../../server/pt-game.js';
export const onRequest = ({ request, env, params }) => handleProfile(request, env, params.nick);
