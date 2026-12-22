import { handlePing } from '../../server/pt-ping.js';
// Anonymous play counter (rc-1.1b): always 204.
export const onRequest = ({ request, env }) => handlePing(request, env);
