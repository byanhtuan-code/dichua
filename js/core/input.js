/* Keyboard and mouse input; touch controls are in touch.js, controllers in gamepad.js.
 * Semantic actions (contract v1): action(name) is true during the frame the action was triggered by any device.
 * Gamepad presses never become keyboard events: tap(code) also reports the semantic gamepad action that the
 * existing game loop reads through that code, so current callers keep working until they move to action(). */
G.Input = (() => {
  const down = new Set(), suppressed = new Set();
  const pressed = new Set();   // Clear every frame.
  const pressedAt = new Map(); // Press generation for the current frame's fresh-choice fence.
  const gpPressed = new Set(); // Semantic gamepad actions waiting for the game loop; cleared every frame.
  let pressGen = 0;
  let mx = 0, my = 0, mdown = false;

  const MOVE_KEYS = {
    up: ['keyw', 'arrowup'], down: ['keys', 'arrowdown'],
    left: ['keya', 'arrowleft'], right: ['keyd', 'arrowright']
  };
  // Keyboard side of the semantic actions. Existing per-screen key handlers stay where they are.
  const KEY_ACTIONS = {
    dash: ['space'], interact: ['keye'], pause: ['escape', 'keyp'], map: ['keym'],
    confirm: ['enter', 'numpadenter'], back: ['escape'],
    toggle1: ['digit1', 'numpad1'], toggle2: ['digit2', 'numpad2'], toggle3: ['digit3', 'numpad3'], toggle4: ['digit4', 'numpad4'],
    tabPrev: [], tabNext: [], spectatePrev: ['comma'], spectateNext: ['period']
  };
  for (let i = 1; i <= 4; i++) KEY_ACTIONS['cast' + i] = KEY_ACTIONS['toggle' + i];
  // Codes that the game loop polls with tap(), and the gamepad actions that stand for them there.
  const CODE_ACTIONS = { space: ['dash'], enter: ['confirm'], escape: ['back', 'pause'], keym: ['map'] };

  function code(e) { return (e.code || e.key).toLowerCase(); }

  addEventListener('keydown', e => {
    const c = code(e);
    // Menu focus belongs to the browser. During a run, Tab retains the existing input handling.
    // T134: with the interface choice the old look needs it too, or the switch cannot be reached from the keyboard.
    if (c === 'tab' && (G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) && G.Game?.state === 'ui') return;
    if (suppressed.has(c)) { e.preventDefault(); return; }
    if (G.PROTO && /^(keyq|keye)$/.test(c)) return;
    // Digits are polled by the level-up/bond/item choice branches; keep them out of text fields.
    if (editable(e.target) && /^(digit[1-4]|numpad[1-4])$/.test(c)) return;
    if (!down.has(c)) { pressed.add(c); pressedAt.set(c, ++pressGen); }
    down.add(c);
    // Prevent arrow and space keys from scrolling during gameplay.
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'space', 'tab'].includes(c)) e.preventDefault();
    // Spectator switching has no older key handler; it is only live while a dead player observes.
    if (!e.repeat && (c === 'comma' || c === 'period') && !editable(e.target) && spectating()) spectate(c === 'comma' ? 'prev' : 'next');
  });
  addEventListener('keyup', e => { const c = code(e); down.delete(c); suppressed.delete(c); });
  addEventListener('blur', () => { down.clear(); suppressed.clear(); gpPressed.clear(); });
  addEventListener('mousemove', e => { mx = e.clientX; my = e.clientY; });
  addEventListener('mousedown', () => mdown = true);
  addEventListener('mouseup', () => mdown = false);

  // Typing into a text field must not trigger game actions.
  function editable(t) {
    return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
  }

  // Coder 3 publishes G.Spectator; until then these are inert adapters.
  function spectating() {
    const S = G.Spectator;
    return !!(S && typeof S.active === 'function' && S.active());
  }
  function spectate(dir) {
    const S = G.Spectator;
    if (S && typeof S[dir] === 'function') S[dir]();
  }

  /* Gameplay side of a gamepad action that no UI handler consumed. */
  function gamepadAction(a) {
    if (G.Game?.megaEvolutionPaused) return;
    const Game = G.Game, pl = Game && Game.player;
    if (a === 'spectatePrev' || a === 'spectateNext') { if (spectating()) spectate(a === 'spectatePrev' ? 'prev' : 'next'); return; }
    const t = /^(?:toggle|cast)([1-4])$/.exec(a);
    if (t) {
      // Same guards as the 1-4 key handler in cast-mode.js.
      if (!Game || Game.state !== 'playing' || !pl || !G.CastMode) return;
      if ((G.SettingsUI && G.SettingsUI.isOpen) || (G.Judgment && G.Judgment.cinematic)) return;
      if (['scr-levelup', 'scr-bond', 'scr-item', 'scr-pause'].some(id => G.UI.isOpen(id))) return;
      if (G.CastMode.cardsDue && G.CastMode.cardsDue(pl)) return;
      G.CastMode.toggleSlot(pl, +t[1] - 1);
      return;
    }
    if (a === 'interact') { if (G.MapObj && G.MapObj.pressE) G.MapObj.pressE(); return; }
    if (['dash', 'pause', 'map', 'confirm', 'back'].includes(a)) gpPressed.add(a);
  }

  return {
    /* Get the player movement vector from touch joystick, keyboard or controller. */
    axis() {
      if (G.Game?.megaEvolutionPaused) return [0, 0];
      const t = G.Touch && G.Touch.vector();
      if (t && (t[0] || t[1])) return t;
      let x = 0, y = 0;
      if (MOVE_KEYS.left.some(k => down.has(k))) x -= 1;
      if (MOVE_KEYS.right.some(k => down.has(k))) x += 1;
      if (MOVE_KEYS.up.some(k => down.has(k))) y -= 1;
      if (MOVE_KEYS.down.some(k => down.has(k))) y += 1;
      if (x || y) return G.U.norm(x, y);
      return G.Gamepad ? G.Gamepad.axis() : [0, 0];
    },
    held(c) { return !G.Game?.megaEvolutionPaused && down.has(c); },
    /* True only during the frame when the key was first pressed (or its gamepad action was triggered). */
    tap(c) { return !G.Game?.megaEvolutionPaused && (pressed.has(c) || (CODE_ACTIONS[c] || []).some(a => gpPressed.has(a))); },
    /* A press that arrived after the current choice step was rendered. */
    tapSince(c, since) { return !G.Game?.megaEvolutionPaused && pressed.has(c) && (pressedAt.get(c) || 0) > since; },
    pressGen() { return pressGen; },
    /* Semantic action triggered this frame by keyboard or controller. */
    action(name) { return !G.Game?.megaEvolutionPaused && ((KEY_ACTIONS[name] || []).some(k => pressed.has(k)) || gpPressed.has(name)); },
    /* Semantic action currently held by keyboard or controller. */
    actionHeld(name) { return !G.Game?.megaEvolutionPaused && ((KEY_ACTIONS[name] || []).some(k => down.has(k)) || !!(G.Gamepad && G.Gamepad.held(name))); },
    mouse() { return { x: mx, y: my, down: !G.Game?.megaEvolutionPaused && mdown }; },
    endFrame() { pressed.clear(); gpPressed.clear(); },
    // Presentation gestures must not become gameplay presses after the same frame resumes.
    discardGameplay() { for (const c of down) suppressed.add(c); down.clear(); pressed.clear(); gpPressed.clear(); mdown = false; },
    suppressUntilRelease(c) { c = String(c).toLowerCase(); suppressed.add(c); down.delete(c); pressed.delete(c); gpPressed.clear(); mdown = false; },
    gamepadAction,
    /* Drop pending controller actions (disconnect, owner change, focus loss). */
    releaseGamepad() { gpPressed.clear(); },
    presentationSuppressed: c => suppressed.has(String(c).toLowerCase()),
    KEY_ACTIONS
  };
})();
