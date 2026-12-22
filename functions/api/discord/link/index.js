import { cloudConfig } from '../../../../server/pt-cloud.js';
import { handleDiscordLinkStatus } from '../../../../server/pt-discord-link.js';
// 1.2: whether this account is linked to Discord.
export const onRequest = ({ request, env }) => handleDiscordLinkStatus(request, cloudConfig(env));
