import { cloudConfig } from '../../../server/pt-cloud.js';
import { handleLinkPeek } from '../../../server/pt-link.js';
// 1.15.1: both accounts of a link code, for the confirmation screen.
export const onRequest = ({ request, env }) => handleLinkPeek(request, cloudConfig(env));
