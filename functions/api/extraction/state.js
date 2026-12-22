import { handleExtractionState } from '../../../server/pt-extraction.js';
export const onRequest = ({ request, env }) => handleExtractionState(request, env);
