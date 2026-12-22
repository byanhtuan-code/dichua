/* Duel worker entry: it exports the DuelHall class for the DUEL_HALLS binding and nothing else. The Pages Functions
   handler (server/pt-duel.js) owns the public routes; this worker is not deployed by this package. */
export { DuelHall } from './hall.js';

export default {
  async fetch() { return new Response('duel worker: Durable Object binding only', { status: 404 }); }
};
