import { cloudConfig } from '../../../../server/pt-cloud.js';
import { handleDiscordLinkStart } from '../../../../server/pt-discord-link.js';
// 1.2: a one-time code for /link in the PokéTide Discord server.
export const onRequest = ({ request, env }) => handleDiscordLinkStart(request, cloudConfig(env));
