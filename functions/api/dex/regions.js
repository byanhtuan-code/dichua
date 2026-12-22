import { handleRegions } from '../../../server/pt-dex.js';
export const onRequest = ({ request, env }) => handleRegions(request, env);
