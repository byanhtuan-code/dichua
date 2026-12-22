import { handleDailyStart } from '../../../server/pt-daily.js';
export const onRequest = ({ request, env }) => handleDailyStart(request, env);
