import { handleDailyBoard } from '../../../server/pt-daily.js';
export const onRequest = ({ request, env }) => handleDailyBoard(request, env);
