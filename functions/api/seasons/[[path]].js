import { handleSeasons } from '../../../server/seasons.js';
export const onRequest = ({ request, env }) => handleSeasons(request, env);
