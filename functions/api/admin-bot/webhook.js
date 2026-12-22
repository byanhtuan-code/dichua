import { handleAdminBot } from '../../../server/admin-bot.js';
// Telegram admin bot webhook (1.7). Only requests with the derived secret header get in; only ADMIN_TG_IDS get answers.
export const onRequest = ({ request, env }) => handleAdminBot(request, env);
