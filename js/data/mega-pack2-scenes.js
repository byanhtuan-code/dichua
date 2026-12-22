G.MEGA_SCENE = Object.freeze({ ...G.MEGA_SCENE,
  ...Object.fromEntries(G.MEGA_PACK2.forms.filter(form => form.releaseReady).map(form => [form.dex, Object.freeze({
    dex: form.dex, form: form.form, kind: form.kind, titleKind: 'mega.mega', nameKey: form.dex,
    art: form.art, shinyArt: form.shinyArt, palette: form.types[0], accent: form.types[1],
    focus: Object.freeze([0.5, 0.4]), placeholder: false, releaseReady: true
  })])),
  ...Object.fromEntries((G.MEGA_PACK3_RELEASE || []).map(form => [form.dex, Object.freeze({
    dex: form.dex, form: form.form, kind: form.kind, titleKind: 'mega.' + form.kind, nameKey: form.dex,
    art: form.art, shinyArt: null, palette: form.palette, accent: form.accent,
    focus: Object.freeze([0.5, 0.4]), placeholder: false, releaseReady: true
  })]))
});
