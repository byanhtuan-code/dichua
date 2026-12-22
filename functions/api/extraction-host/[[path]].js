import { handleExtractionHost } from '../../../server/extraction-host.js';
export const onRequest = ({ request, env }) => handleExtractionHost(request, env);
