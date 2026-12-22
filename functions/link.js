import { cloudConfig } from '../server/pt-cloud.js';
import { handleLinkPage } from '../server/pt-link.js';
// 1.15.1: /link?c=<code> from the Mini App keeps the code in a sealed cookie and opens the game on /?link=1.
export const onRequestGet = ({ request, env }) => handleLinkPage(request, cloudConfig(env));
