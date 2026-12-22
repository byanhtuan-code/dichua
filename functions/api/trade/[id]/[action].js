import { handleTradeAction } from '../../../../server/pt-trade.js';
// POST /api/trade/<id>/accept or /decline. A counter-offer is POST /api/trade with parent.
export const onRequest = ({ request, env, params }) => handleTradeAction(request, env, params.id, params.action);
