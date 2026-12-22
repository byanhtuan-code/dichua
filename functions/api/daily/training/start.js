import { handleDailyTrainingStart } from '../../../../server/c2-daily-parent.js';
import { c8MegaEnabled, c8MegaDisabled } from '../../../../server/c8-release-policy.js';
export const onRequest = ({ request, env }) => c8MegaEnabled(env) ? handleDailyTrainingStart(request, env) : c8MegaDisabled();
