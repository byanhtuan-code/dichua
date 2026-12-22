import { handleMegaRegionPull } from '../../../server/mega-region-pull.js';
// Mega access A2 server-paid region pull; 404 while MEGA_REGION_POOLS is off (server/mega-region-pull.js).
export const onRequest = ({ request, env }) => handleMegaRegionPull(request, env);
