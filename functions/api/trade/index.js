import { handleTradeCreate } from '../../../server/pt-trade.js';
export const onRequest = ({ request, env }) => handleTradeCreate(request, env);
