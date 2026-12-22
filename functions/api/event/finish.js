import { handleEventFinish } from '../../../server/pt-event.js';
export const onRequest = ({ request, env }) => handleEventFinish(request, env);
