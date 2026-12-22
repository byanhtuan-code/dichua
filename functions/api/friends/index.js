import { handleFriends } from '../../../server/pt-friends.js';
// GET: friends and requests. POST {nick}: send a request; POST {remove}: unfriend.
export const onRequest = ({ request, env }) => handleFriends(request, env);
