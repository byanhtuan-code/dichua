import { handleFriendsBoard } from '../../../server/pt-friends.js';
export const onRequest = ({ request, env }) => handleFriendsBoard(request, env);
