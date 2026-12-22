import { handleRegionFinal } from '../../../server/region-final.js';
export const onRequest = ({ request, env }) => handleRegionFinal(request, env);
