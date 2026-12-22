import { cloudConfig } from '../../server/pt-cloud.js';
import { handleSaveAndGame } from '../../server/pt-game.js';
import { fixTradedCopies } from '../../server/pt-trade.js';
// Deleting the save also removes the 1.2 player data (nick, runs, places, gifts).
// Every upload gets its traded-away copies set by the server (1.3) and the economy shadow check (env: ECONOMY_SHADOW).
export const onRequest = ({ request, env }) => handleSaveAndGame(request, cloudConfig(env), { fix: fixTradedCopies, env });
