import { cloudConfig, handleCallback } from '../../../../server/pt-cloud.js';
export const onRequestGet = ({ request, env }) => handleCallback(request, cloudConfig(env));
