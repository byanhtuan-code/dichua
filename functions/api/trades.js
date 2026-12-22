import { handleTradeList } from '../../server/pt-trade.js';
export const onRequest = ({ request, env }) => handleTradeList(request, env);
