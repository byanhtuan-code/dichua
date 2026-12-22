import { handleGengarCode } from '../../../server/gengar-code.js';
export const onRequest = ({ request, env }) => handleGengarCode(request, env);
