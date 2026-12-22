/* Chat worker entry: it exports the ChatHub class for the CHAT_HUB binding and nothing else. The public routes live in
   server/pt-chat.js and the Pages Function; this worker is not deployed by this package. */
export { ChatHub } from './hub.js';

export default {
  async fetch() { return new Response('chat worker: Durable Object binding only', { status: 404 }); }
};
