import { cloudConfig } from '../../../server/pt-cloud.js';
import { handleLinkStart } from '../../../server/pt-link.js';
// 1.15.1: a one-time code that links the Telegram and the browser account.
export const onRequest = ({ request, env }) => handleLinkStart(request, cloudConfig(env));
