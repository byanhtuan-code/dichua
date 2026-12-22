import { handleDailyFinish } from '../../../server/pt-daily.js';
import { finalizeDailyMegaClaim } from '../../../server/c8-daily-claims.js';
import { c8MegaEnabled, c8MegaDisabled } from '../../../server/c8-release-policy.js';
export const onRequest=({request,env})=>{
  const legacy=request.clone();
  return handleDailyFinish(request,env,{finalize:(original,bindings,context)=>Object.hasOwn(context.body,'megaClaim')?
    (c8MegaEnabled(bindings)?finalizeDailyMegaClaim(original,bindings,context):c8MegaDisabled()):handleDailyFinish(legacy,bindings,{now:context.now,cfg:context.cfg})});
};
