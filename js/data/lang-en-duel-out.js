/* Duel "you are out" screen (duel.*), English source. The text a player sees comes from js/data/duel-lang.js, which the
   duel UI loads on demand; this catalog keeps the same two keys inside the shared English set so that every
   lang-<code>.js carries their translation. Keep both values byte-identical to the en block of js/data/duel-lang.js. */
G.I18n.register('en', {
  "duel.outTitle": "You are out",
  "duel.outText": "The server has not heard from your game for over 30 seconds, so you are out of this match. The result will appear here."
});
