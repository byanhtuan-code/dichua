import { handleSeasonPass } from '../../server/season-pass.js';
export const onRequest = ({ request, env }) => handleSeasonPass(request, env);
