import { maintenanceGate } from '../server/maintenance-gate.js';
import { megaModeGate } from '../server/mega-mode-gate.js';
import { handleMetrics, metricsEnabled } from '../server/coop-metrics.js';
// 1.7: while the admin bot has maintenance on, page loads get the maintenance page; everything else passes through.
export const onRequest = async ({ request, env, next }) => {
  // Anonymous diagnostics use their own bounded reader before any general JSON parsing.
  if (metricsEnabled(env) && new URL(request.url).pathname === '/api/coop-metrics') return handleMetrics(request, env);
  return (await megaModeGate(request, env)) || maintenanceGate(request, env, next);
};
