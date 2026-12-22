import { cloudConfig, handleStart } from '../../../../server/pt-cloud.js';
export const onRequestGet = ({ request, env }) => handleStart(request, cloudConfig(env));
