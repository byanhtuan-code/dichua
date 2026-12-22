import { cloudConfig, handleConfig } from '../../server/pt-cloud.js';
import { maintenance } from '../../server/admin-core.js';
// The maintenance flag rides on /api/config (one D1 read per 30 s per isolate, see admin-core.js).
export const onRequestGet = async ({ request, env }) => handleConfig(request, cloudConfig(env), env && env.DB ? await maintenance(env.DB) : null);
