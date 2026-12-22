import { handleEventClaim } from '../../../server/pt-event.js';
export const onRequest = ({ request, env }) => handleEventClaim(request, env);
