/* Mega 1.45 per-form gameplay registry (owner 17.11 spec: fixed 3 s cadence, aim at enemies, damage per second x1.10 of the base move
 * through the normal hit path). One shared hook in js/systems/combat.js (run / updateFields / clearFields) dispatches to the form module
 * registered for a resolved signature id, and only while that form's release flag is exactly true; with the flag off the native start
 * move runs unchanged. Form modules (js/systems/mega-<name>-<dex>.js) call register({ id, flag, cast, update, clear }). */
G.MegaGameplay = (() => {
  const forms = new Map(), contactCues = new Map();
  const on = f => !!f && G.MEGA_FLAGS?.[f.flag] === true;
  function register(form) {
    if (!form || typeof form.id !== 'string' || typeof form.flag !== 'string' || typeof form.cast !== 'function' || forms.has(form.id)) return false;
    forms.set(form.id, Object.freeze({ ...form }));
    return true;
  }
  const handles = m => on(forms.get(m?.megaSignature));
  const aimFor = m => handles(m) ? forms.get(m.megaSignature).aim : undefined;
  // Optional per-form cooldown (seconds) while the form's flag is exactly true; undefined keeps the shared signature cooldown.
  const cooldownFor = m => handles(m) ? forms.get(m.megaSignature).cooldown : undefined;
  const cast = (pl, m, sig, ghost) => { const f = forms.get(m?.megaSignature); return on(f) ? f.cast(pl, m, sig, ghost) : false; };
  function update(dt) { for (const f of forms.values()) f.update?.(dt); }
  function draw(ctx) { for (const f of forms.values()) if (on(f)) f.draw?.(ctx); }
  // Minimum live-contact cues are independent of the ordinary friendly-FX visibility gate.
  function registerContactCue(id, fn) {
    if (typeof id !== 'string' || !id || typeof fn !== 'function' || contactCues.has(id)) return false;
    contactCues.set(id, fn);
    return true;
  }
  function drawContactCues(ctx) {
    for (const fn of contactCues.values()) {
      ctx.save();
      try { fn(ctx); } catch { /* One optional cue cannot interrupt the frame or another cue. */ }
      finally { ctx.restore(); }
    }
  }
  function clear(owner) { for (const f of forms.values()) f.clear?.(owner); }
  return Object.freeze({ register, registerContactCue, drawContactCues, handles, aimFor, cooldownFor, cast, update, draw, clear, get ids() { return [...forms.keys()]; } });
})();
