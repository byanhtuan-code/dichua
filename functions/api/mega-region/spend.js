import { handleMegaRegionSpend } from '../../../server/mega-region-spend.js';
// Mega access A2 server-side stone spend; new spends only while MEGA_REGION_POOLS or MEGA_LEVELS is on (server/mega-region-spend.js).
export const onRequest = ({ request, env }) => handleMegaRegionSpend(request, env);
