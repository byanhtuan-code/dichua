import { handleMega } from '../../server/c8-mega-ledger.js';
import { c8MegaEnabled, c8MegaDisabled } from '../../server/c8-release-policy.js';
export const onRequest = ({ request, env }) => c8MegaEnabled(env) ? handleMega(request, env) : c8MegaDisabled();
