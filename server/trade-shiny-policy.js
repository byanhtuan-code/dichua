// 1.41.9c (C11): shiny copies in the trade window. Off unless TRADE_SHINY=1.
// The flag only changes what the offer lists show and say: a player's last shiny copy is listed as locked
// with the rule instead of disappearing, and the spare-shiny wording is used. Copy counters, acceptance,
// recycling, partner stars and legendary protection are untouched, so with the flag off both the JSON and
// the screen stay exactly as before.
import { envStr } from './env.js';

export const tradeShinyEnabled = env => envStr(env, 'TRADE_SHINY') === '1';
