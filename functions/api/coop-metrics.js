import { handleMetrics, metricsEnabled } from '../../server/coop-metrics.js';
export const onRequest = ({ request, env, next }) => metricsEnabled(env) ? handleMetrics(request, env) : next();
