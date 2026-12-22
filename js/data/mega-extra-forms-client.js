(() => {
  const active = () => G.MEGA_EXTRA_FORMS.list((G.Cloud?.megaExtraForms || []).join(','));
  const base = Object.fromEntries(['MEGAS', 'PLAYER_MEGAS', 'MEGA_COLLECTION_CATALOG', 'MEGA_SCENE', 'SPRITE_FORMS'].map(key => [key, G[key]]));
  const entry = form => Object.freeze({ dex: form.dex, form: form.form, key: form.key, kind: form.kind });
  for (const key of ['MEGAS', 'PLAYER_MEGAS', 'MEGA_COLLECTION_CATALOG']) Object.defineProperty(G, key, {
    enumerable: true,
    get() {
      /* A ported form that the released data already offers (for example 80) must not be listed twice: only extras
         whose key is not already in the base list are appended. */
      const extra = active().filter(form => !base[key].some(entry => entry.key === form.key || entry.dex === form.dex));
      return extra.length ? Object.freeze(base[key].concat(extra.map(form => Object.freeze({ ...entry(form), ...(key === 'MEGA_COLLECTION_CATALOG' ? { previewOnly: false } : {}) })))) : base[key];
    }
  });
  const metadata = Object.freeze({"s":1,"a":{"Idle":{"w":40,"h":48,"n":4,"r":8,"d":[16,16,16,16],"ax":19.5,"ay":27.5},"Walk":{"w":40,"h":56,"n":8,"r":8,"d":[10,8,8,8,10,8,8,8],"ax":19.5,"ay":31.5},"Attack":{"w":80,"h":80,"n":10,"r":8,"d":[2,4,1,1,1,2,2,2,2,2],"ax":39.5,"ay":42.5},"Shoot":{"w":80,"h":80,"n":10,"r":8,"d":[2,4,1,1,1,2,2,2,2,2],"ax":39.5,"ay":42.5},"Charge":{"w":40,"h":48,"n":4,"r":8,"d":[16,16,16,16],"ax":19.5,"ay":27.5},"Hurt":{"w":40,"h":48,"n":4,"r":8,"d":[16,16,16,16],"ax":19.5,"ay":27.5},"Faint":{"w":40,"h":48,"n":4,"r":8,"d":[16,16,16,16],"ax":19.5,"ay":27.5}},"sh":1});
  Object.defineProperty(G, 'SPRITE_FORMS', { enumerable: true, get() {
    return active().some(form => form.dex === 319) ? { ...base.SPRITE_FORMS, '319/f/0001': metadata } : base.SPRITE_FORMS;
  }});
  Object.defineProperty(G, 'MEGA_SCENE', { enumerable: true, get() {
    return active().some(form => form.dex === 319) ? Object.freeze({ ...base.MEGA_SCENE, 319: Object.freeze({ dex: 319, form: '0001', kind: 'mega', titleKind: 'mega.mega', nameKey: 319,
      art: 'assets/pokemon/319/f/0001/portrait.png', shinyArt: 'assets/pokemon/319/f/0001/s/portrait.png', palette: 'water', accent: 'dark', focus: Object.freeze([0.5, 0.4]), releaseReady: true }) }) : base.MEGA_SCENE;
  }});
})();
