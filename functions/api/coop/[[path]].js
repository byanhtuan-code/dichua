import { handleCoop } from '../../../server/pt-coop.js';
export const onRequest = ({ request, env }) => handleCoop(request, env);
