import { handleSocialFollow } from '../../../server/pt-social-follow.js';
export const onRequest = ({ request, env }) => handleSocialFollow(request, env);
