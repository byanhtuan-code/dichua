import { cloudConfig } from '../../../../server/pt-cloud.js';
import { handleDiscordUnlink } from '../../../../server/pt-discord-link.js';
// 1.2: removes this account's Discord link.
export const onRequest = ({ request, env }) => handleDiscordUnlink(request, cloudConfig(env));
