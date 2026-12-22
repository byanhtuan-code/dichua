import { handleCoopT7 } from '../../../server/coop-t7/handler.js';
export const onRequest = ({ request, env }) => handleCoopT7(request, env);
