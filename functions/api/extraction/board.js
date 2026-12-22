import { handleExtractionBoard } from '../../../server/pt-extraction.js';
export const onRequest = ({ request, env }) => handleExtractionBoard(request, env);
