import { handleFriendAction } from '../../../../server/pt-friends.js';
// POST /api/friends/<id>/accept or /decline.
export const onRequest = ({ request, env, params }) => handleFriendAction(request, env, params.id, params.action);
