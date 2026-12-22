import { handleClans } from '../../../server/pt-clans.js';
export const onRequest = ({ request,env }) => handleClans(request,env);
