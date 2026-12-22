import { cloudConfig } from '../../../server/pt-cloud.js';
import { handleLinkPeek } from '../../../server/pt-link.js';
// 1.15.1: the same route as /api/link/peek (the name the client uses).
export const onRequest = ({ request, env }) => handleLinkPeek(request, cloudConfig(env));
