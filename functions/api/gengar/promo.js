import { handleGengarFeed } from '../../../server/gengar-feed.js';
export const onRequest = ({ request, env }) => handleGengarFeed(request, env, 'promo');
