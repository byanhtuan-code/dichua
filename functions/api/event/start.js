import { handleEventStart } from '../../../server/pt-event.js';
export const onRequest = ({ request, env }) => handleEventStart(request, env);
