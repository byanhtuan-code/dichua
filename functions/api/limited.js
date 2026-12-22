import { handleBanner } from '../../server/c8-banner.js';
import { c8MegaEnabled, c8MegaDisabled } from '../../server/c8-release-policy.js';
export const onRequest = ({ request, env }) => c8MegaEnabled(env) ? handleBanner(request, env) : c8MegaDisabled();
