import { handleRunClear } from '../../../server/run-clear.js';
export const onRequest = ({ request, env }) => handleRunClear(request, env);
