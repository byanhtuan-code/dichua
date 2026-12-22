import { handleDaily } from '../../../server/pt-daily.js';
export const onRequest = ({ request, env }) => handleDaily(request, env);
