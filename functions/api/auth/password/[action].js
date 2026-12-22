import { handlePassword } from '../../../../server/w3-11-password-auth.js';
export const onRequest = ({request,env,params}) => handlePassword(request,env,Array.isArray(params.action)?params.action.join('/'):params.action);
