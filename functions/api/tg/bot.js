import { handleGameBot } from '../../../server/pt-tgbot.js';
// 1.15b: the game bot's webhook (/start, /play, /about). Only requests with TG_BOT_WEBHOOK_SECRET in the secret header get in.
// waitUntil is called through the context, never detached from it.
export const onRequest = context => handleGameBot(context.request, context.env, { waitUntil: p => context.waitUntil(p) });
