import { handleEventState } from '../../../server/pt-event.js';
export const onRequest = ({ request, env }) => handleEventState(request, env);
