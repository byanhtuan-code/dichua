import {handleMegaRun} from '../../server/c8-mega-claims.js';
import {c8MegaEnabled,c8MegaDisabled} from '../../server/c8-release-policy.js';
export function onRequest({request,env}){return c8MegaEnabled(env)?handleMegaRun(request,env):c8MegaDisabled();}
