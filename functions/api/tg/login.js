import { cloudConfig } from '../../../server/pt-cloud.js';
import { handleTgLogin } from '../../../server/pt-telegram.js';
// 1.7: sign-in from the Telegram Mini App with signed initData.
export const onRequest = ({ request, env }) => handleTgLogin(request, cloudConfig(env), env);
