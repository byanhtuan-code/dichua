import { handleChat } from '../../../server/pt-chat.js';
export const onRequest = ({ request, env }) => handleChat(request, env);
