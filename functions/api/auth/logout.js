import { cloudConfig, handleLogout } from '../../../server/pt-cloud.js';
export const onRequest = ({ request, env }) => handleLogout(request, cloudConfig(env));
