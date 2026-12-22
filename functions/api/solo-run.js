import { handleSoloRun } from '../../server/solo-run.js';
export const onRequest = ({ request, env }) => handleSoloRun(request, env);
