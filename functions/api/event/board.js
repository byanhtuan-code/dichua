import { handleEventBoard } from '../../../server/pt-event.js';
export const onRequest = ({ request, env }) => handleEventBoard(request, env);
