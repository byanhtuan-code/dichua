import { handleRegionClaim } from '../../../server/pt-dex.js';
export const onRequest = ({ request, env }) => handleRegionClaim(request, env);
