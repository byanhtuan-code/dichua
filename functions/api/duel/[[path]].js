import { handleDuel } from '../../../server/pt-duel.js';
export const onRequest = ({ request, env }) => handleDuel(request, env);
