import { handleOfferable } from '../../../server/pt-trade.js';
export const onRequest = ({ request, env }) => handleOfferable(request, env);
