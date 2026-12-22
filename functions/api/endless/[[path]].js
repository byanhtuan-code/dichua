import { handleEndless } from '../../../server/endless.js';
export const onRequest = ({ request, env }) => handleEndless(request, env);
