/* Explicit Ghost Night reward forms from server/pt-event.js EVENT_BOOK and EVENT_PRIZES.
   Enemy pools and random eggs do not define collectible event forms. The directed test pins this projection. */
G.EventDex = (() => {
  const forms = Object.freeze([92, 93, 94, 607].map(dex => Object.freeze({ dex, shiny: true })));
  const has = dex => forms.some(form => form.dex === dex);
  const owned = (save, dex) => !!(save.shiny && save.shiny[dex]);
  return Object.freeze({ forms, has, owned });
})();
