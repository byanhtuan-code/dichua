import {handleDailyMegaRun} from '../../server/c8-daily-claims.js';
import {c8MegaEnabled,c8MegaDisabled} from '../../server/c8-release-policy.js';
export const onRequest=({request,env})=>c8MegaEnabled(env)?handleDailyMegaRun(request,env):c8MegaDisabled();
