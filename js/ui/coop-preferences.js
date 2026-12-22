/* Additive presentation preference. Reading an old save never migrates or writes it. */
G.CoopUIPreferences = (() => {
  const VALUES = Object.freeze([100, 65, 30]);
  const mobile = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  function read(save = G.DB && G.DB.save, touch = mobile()) {
    const n = save && save.coopUI && save.coopUI.allyEffects;
    return VALUES.includes(n) ? n : n === 50 ? 65 : n === 25 ? 30 : touch ? 65 : 100;
  }
  function write(value, store = G.DB) {
    if (!VALUES.includes(value) || !store || !store.save || typeof store.commit !== 'function') return false;
    const save = store.save, before = save.coopUI, had = Object.hasOwn(save, 'coopUI');
    const previous = before && typeof before === 'object' && !Array.isArray(before) ? before : {};
    const after = { ...previous, allyEffects: value };
    save.coopUI = after;
    try { if (store.commit() !== false) return true; } catch (e) { /* Restore only this attempted preference change. */ }
    if (save.coopUI === after) {
      if (had) save.coopUI = before;
      else delete save.coopUI;
    }
    return false;
  }
  function drawAlly(ctx, draw, save, touch) {
    ctx.save();
    try { ctx.globalAlpha *= read(save, touch) / 100; return draw(); }
    finally { ctx.restore(); }
  }
  return { VALUES, read, write, drawAlly, alpha: (save, touch) => read(save, touch) / 100 };
})();
