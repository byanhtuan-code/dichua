import { cloudConfig } from '../../../server/pt-cloud.js';
import { handleLinkFinish } from '../../../server/pt-link.js';
// 1.15.1: links the Telegram and the browser account and keeps the chosen progress.
export const onRequest = ({ request, env }) => handleLinkFinish(request, cloudConfig(env));
