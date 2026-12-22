/* Gamepad API layer: device ownership, dead zones, edge-triggered semantic actions and local bindings.
 * Contract v1 actions: move, dash, interact, cast1..4, toggle1..4, pause, map, confirm, back, tabPrev, tabNext,
 * spectatePrev, spectateNext. cast1..4 are aliases of toggle1..4 in this base (CastMode.castSlot === toggleSlot).
 * In menus the right stick sends 'scroll' (not bindable); it does nothing during gameplay.
 * Unknown nonstandard pads with at least four axes and twelve buttons use a provisional standard layout.
 * No keyboard events are synthesized. Rumble, adaptive triggers and other proprietary features are not used.
 * Bindings are stored in this browser only (localStorage), never in the synced save or on the server. */
G.Gamepad = (() => {
  const STORE = 'pt.gamepad.v1';
  const BUTTONS = 17;
  // Standard mapping indices.
  const DPAD = { up: 12, down: 13, left: 14, right: 15 };
  const START = 9, SELECT = 8;
  const PRESS_AT = 0.5, RELEASE_AT = 0.3;            // Analog trigger hysteresis.
  const NAV_ON = 0.5, NAV_OFF = 0.35;                // Stick-as-direction hysteresis for UI navigation.
  const CLAIM_STICK = 0.6;                           // Stick deflection that may claim an unowned controller.
  const TAKEOVER_IDLE = 500;                         // Owner must be idle this long before another pad takes over.
  const REPEAT_DELAY = 350, REPEAT_RATE = 110;       // UI navigation repeat timing (ms).
  const STALE = 250;                                 // Axis reads older than this are treated as released.
  const SCROLL_DT = 50;                              // Longest poll gap one right-stick scroll step may cover (ms).
  const RESET_HOLD = 2000;                           // Start + Select held this long restores default bindings.
  const DEADZONES = [0.12, 0.2, 0.28, 0.36];

  // Layers: 'game' while playing, 'spectate' while a dead player observes, 'ui' while a DOM screen is on top.
  // Contexts reported by setContext: 'game', 'spectate', 'ui', or 'overlay' (a run overlay such as pause or the full map).
  const LAYERS = {
    game: ['dash', 'interact', 'map', 'pause', 'toggle1', 'toggle2', 'toggle3', 'toggle4'],
    spectate: ['spectatePrev', 'spectateNext'],
    ui: ['confirm', 'back', 'tabPrev', 'tabNext', 'help']
  };
  const DEFAULTS = {
    dash: [0], interact: [2], map: [3], pause: [START],
    toggle1: [4], toggle2: [5], toggle3: [6], toggle4: [7],
    spectatePrev: [4], spectateNext: [5],
    confirm: [0], back: [1], tabPrev: [4], tabNext: [5], help: [SELECT]
  };
  // Actions that must always keep a button so the player cannot lock themselves out.
  const REQUIRED = ['pause', 'confirm', 'back'];

  /* Explicit tables for controllers that do not report the standard mapping, keyed by 'vendor:product'
   * (lowercase hex). buttons[i] is the raw button index for standard index i; axes the same for axes 0..3.
   * Entries are added only after verification on real hardware; none are verified in this base. */
  const NONSTANDARD = {};

  // The only table of product names and button symbols; these are not translated (owner decision 22.10).
  const LABELS = {
    ps: { name: 'PlayStation', buttons: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS'] },
    xbox: { name: 'Xbox', buttons: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→', 'Xbox'] }
  };

  let source = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []);
  let clock = () => performance.now();
  let contextFn = () => 'game';
  const handlers = [];        // Consumers of semantic action edges; the first that returns true consumes it.
  const listeners = [];       // Status events: connect, disconnect, owner, unsupported, reset.

  let cfg = load();
  let owner = null;           // { index, id, family }
  let held = new Array(BUTTONS).fill(false);
  let latched = new Set();    // Buttons that must be released before they may fire again.
  let axisV = [0, 0], lastPoll = -1e9, lastCtx = 'game', ownerIdleSince = 0;
  let nav = { dir: '', next: 0 }, stickDir = '', lastScroll = -1e9;
  let capture = null;         // Remap capture callback for the next button press.
  let resetSince = 0;
  const lastEdge = new Array(BUTTONS).fill(-1e9);   // Time of each button's previous press, in any context.
  const unsupportedSeen = new Set();
  let running = false;

  // Settings.

  function defaults() { return { v: 1, bindings: clone(DEFAULTS), prompts: 'auto', deadzone: 0.2 }; }
  function clone(b) { const o = {}; for (const k of Object.keys(b)) o[k] = b[k].slice(); return o; }
  function validButton(n) { return Number.isInteger(n) && n >= 0 && n < BUTTONS && !Object.values(DPAD).includes(n); }
  function load() {
    const d = defaults();
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { raw = null; }
    if (!raw || raw.v !== 1 || typeof raw !== 'object') return d;
    if (['auto', 'ps', 'xbox'].includes(raw.prompts)) d.prompts = raw.prompts;
    if (DEADZONES.includes(raw.deadzone)) d.deadzone = raw.deadzone;
    if (raw.bindings && typeof raw.bindings === 'object') {
      for (const a of Object.keys(DEFAULTS)) {
        const v = raw.bindings[a];
        if (Array.isArray(v) && v.length && v.length <= 2 && v.every(validButton)) d.bindings[a] = v.slice();
      }
    }
    if (!consistent(d.bindings)) d.bindings = clone(DEFAULTS);
    return d;
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch (e) { /* Storage may be unavailable. */ } }
  function layerOf(action) { return Object.keys(LAYERS).find(l => LAYERS[l].includes(action)) || null; }
  /* No button may serve two actions of the same layer, and required actions stay bound. */
  function consistent(b) {
    for (const l of Object.keys(LAYERS)) {
      const seen = new Set();
      for (const a of LAYERS[l]) for (const n of b[a] || []) { if (seen.has(n)) return false; seen.add(n); }
    }
    return REQUIRED.every(a => b[a] && b[a].length);
  }

  /* Bind action to a single button. A button already used in the same layer is swapped onto the old buttons. */
  function bind(action, button) {
    const l = layerOf(action);
    if (!l || !validButton(button)) return false;
    const b = cfg.bindings, old = b[action].slice();
    for (const other of LAYERS[l]) {
      if (other !== action && b[other].includes(button)) b[other] = b[other].filter(n => n !== button).concat(old.filter(n => !b[other].includes(n)));
    }
    b[action] = [button];
    if (!consistent(b)) { cfg.bindings = clone(DEFAULTS); save(); return false; }
    save();
    return true;
  }
  function resetBindings() {
    cfg.bindings = clone(DEFAULTS);
    save();
    latchAll();
    emit('reset', {});
  }
  function setPrompts(p) { if (['auto', 'ps', 'xbox'].includes(p)) { cfg.prompts = p; save(); } }
  function setDeadzone(z) { if (DEADZONES.includes(z)) { cfg.deadzone = z; save(); } }

  // Device identification.

  function ids(id) {
    const s = String(id || '');
    let m = /Vendor:\s*([0-9a-f]{1,4})\s+Product:\s*([0-9a-f]{1,4})/i.exec(s) || /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(s);
    return m ? m[1].toLowerCase().padStart(4, '0') + ':' + m[2].toLowerCase().padStart(4, '0') : '';
  }
  /* Label family for prompts: 'ps', 'xbox' or 'generic' (shown with Xbox-style letters). */
  function family(id) {
    const s = String(id || ''), v = ids(s).slice(0, 4);
    if (v === '054c' || /dualsense|dualshock|playstation/i.test(s)) return 'ps';
    if (v === '045e' || /xbox|xinput/i.test(s)) return 'xbox';
    return 'generic';
  }
  function fallback(p) { return !!p && p.mapping !== 'standard' && !NONSTANDARD[ids(p.id)] && p.axes?.length >= 4 && p.buttons?.length >= 12; }
  function supported(p) { return !!p && (p.mapping === 'standard' || !!NONSTANDARD[ids(p.id)] || fallback(p)); }

  /* Read a pad as standard-mapped arrays. */
  function read(p) {
    const t = p.mapping === 'standard' ? null : NONSTANDARD[ids(p.id)];
    const btn = i => { const r = t ? t.buttons[i] : i; return r == null ? null : p.buttons[r]; };
    const ax = i => { const r = t ? t.axes[i] : i; const v = r == null ? 0 : p.axes[r]; return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0; };
    const b = [];
    for (let i = 0; i < BUTTONS; i++) {
      const x = btn(i);
      b.push(x ? { pressed: !!x.pressed, value: Number.isFinite(x.value) ? x.value : (x.pressed ? 1 : 0) } : { pressed: false, value: 0 });
    }
    return { b, x: ax(0), y: ax(1), rx: ax(2), ry: ax(3) };
  }
  function isDown(s, i, was) {
    const v = s.b[i].value, analog = i === 6 || i === 7;
    if (!analog) return s.b[i].pressed || v > PRESS_AT;
    return was ? v > RELEASE_AT : v > PRESS_AT;
  }
  /* Radial dead zone with rescale; the result never exceeds length 1, so diagonals are not faster. */
  function stick(x, y, dz = cfg.deadzone) {
    const m = Math.hypot(x, y);
    if (!(m > dz)) return [0, 0];
    const k = Math.min(1, (m - dz) / (1 - dz)) / m;
    return [x * k, y * k];
  }

  // Polling.

  function pads() {
    let list = [];
    try { list = Array.from(source() || []); } catch (e) { list = []; }
    return list.filter(p => p && p.connected !== false);
  }
  function activeInput(s, dzActive = true) {
    for (let i = 0; i < BUTTONS; i++) if (isDown(s, i, false)) return true;
    const [x, y] = dzActive ? stick(s.x, s.y) : [s.x, s.y];
    if (x !== 0 || y !== 0) return true;
    // In menus the right stick scrolls, so it is the owner's input there too; gameplay ignores it.
    const ctx = contextFn() || 'game';
    if (ctx !== 'ui' && ctx !== 'overlay') return false;
    const [rx, ry] = stick(s.rx, s.ry);
    return rx !== 0 || ry !== 0;
  }
  function latchAll() { for (let i = 0; i < BUTTONS; i++) if (held[i]) latched.add(i); nav = { dir: '', next: 0 }; }
  function clearState() {
    held = new Array(BUTTONS).fill(false);
    latched.clear();
    axisV = [0, 0];
    nav = { dir: '', next: 0 };
    stickDir = '';
    resetSince = 0;
  }
  function release(reason) {
    if (!owner) return;
    const was = owner;
    owner = null;
    clearState();
    if (G.Input && G.Input.releaseGamepad) G.Input.releaseGamepad();
    emit('owner', { owner: null, was, reason });
  }

  function claim(p, s, now) {
    owner = { index: p.index, id: p.id, mapping: p.mapping || '', fallback: fallback(p), family: family(p.id) };
    clearState();
    // The claiming press is consumed: hold every currently pressed button until it is released.
    for (let i = 0; i < BUTTONS; i++) if (isDown(s, i, false)) { held[i] = true; latched.add(i); }
    ownerIdleSince = now;
    if (G.Input && G.Input.releaseGamepad) G.Input.releaseGamepad();
    emit('owner', { owner: Object.assign({}, owner) });
  }

  function poll(now = clock()) {
    const list = pads();
    for (const p of list) if (!supported(p) && !unsupportedSeen.has(p.id)) { unsupportedSeen.add(p.id); emit('unsupported', { id: p.id, mapping: p.mapping }); }
    let cur = owner && list.find(p => p.index === owner.index && p.id === owner.id);
    if (owner && !cur) release('disconnect');
    const usable = list.filter(supported).sort((a, b) => a.index - b.index);
    if (!owner) {
      // Deterministic claim: the lowest index with a button press or a firm stick push.
      for (const p of usable) {
        const s = read(p);
        let hit = false;
        for (let i = 0; i < BUTTONS && !hit; i++) hit = isDown(s, i, false);
        if (hit || Math.hypot(s.x, s.y) > CLAIM_STICK) { claim(p, s, now); cur = p; break; }
      }
    } else {
      // Takeover by a button press on another pad, only after the owner has been idle.
      const os = read(cur);
      if (activeInput(os)) ownerIdleSince = now;
      else if (now - ownerIdleSince >= TAKEOVER_IDLE) {
        for (const p of usable) {
          if (p === cur) continue;
          const s = read(p);
          let hit = false;
          for (let i = 0; i < BUTTONS && !hit; i++) hit = isDown(s, i, false);
          if (hit) { claim(p, s, now); cur = p; break; }
        }
      }
    }
    lastPoll = now;
    if (!owner || !cur) { axisV = [0, 0]; return; }
    step(read(cur), now);
  }

  function step(s, now) {
    const ctx = contextFn() || 'game';
    if (ctx !== lastCtx) { lastCtx = ctx; latchAll(); }
    const edges = [];
    for (let i = 0; i < BUTTONS; i++) {
      const d = isDown(s, i, held[i]);
      if (d && !held[i] && !latched.has(i)) edges.push(i);
      if (!d) latched.delete(i);
      held[i] = d;
    }
    if (activeInput(s)) ownerIdleSince = now;

    // Emergency reset chord on physical Start + Select; not remappable. The member pressed second does not run
    // its own action; the one pressed first already did (a single press cannot know a chord is coming).
    if (held[START] && held[SELECT]) {
      for (let k = edges.length - 1; k >= 0; k--) if (edges[k] === START || edges[k] === SELECT) edges.splice(k, 1);
      if (!resetSince) resetSince = now;
      else if (now - resetSince >= RESET_HOLD) { resetSince = 0; capture = null; resetBindings(); return; }
    } else resetSince = 0;

    // Movement: D-pad wins over the stick; menus never move the player.
    const dx = (held[DPAD.right] ? 1 : 0) - (held[DPAD.left] ? 1 : 0), dy = (held[DPAD.down] ? 1 : 0) - (held[DPAD.up] ? 1 : 0);
    const st = stick(s.x, s.y);
    const menu = ctx === 'ui' || ctx === 'overlay';
    if (menu) axisV = [0, 0];
    else if (dx || dy) { const m = Math.hypot(dx, dy); axisV = [dx / m, dy / m]; }
    else axisV = st;

    if (capture) {
      const e = edges.find(i => validButton(i));
      if (e !== undefined) { const cb = capture; capture = null; latchAll(); cb(e); }
      return;
    }

    if (menu) { navigate(s, now); scroll(s, now); }
    // Layers in precedence order; the first layer that uses a button consumes it (contract v1.1: while spectating,
    // L1/R1 switch the observed teammate and do not toggle the dead player's move slots).
    const layers = menu ? ['ui'] : ctx === 'spectate' ? ['spectate', 'game'] : ['game'];
    for (const i of edges) {
      let hit = false;
      const sincePrev = now - lastEdge[i];
      lastEdge[i] = now;
      for (const l of layers) {
        for (const a of LAYERS[l]) if (cfg.bindings[a].includes(i)) { hit = true; route(a, { button: i, ctx, sincePrev }); }
        if (hit) break;
      }
      // Run overlays (pause screen, full map) still accept the pause and map buttons when no menu action uses them.
      if (ctx === 'overlay' && !hit) for (const a of ['pause', 'map']) if (cfg.bindings[a].includes(i)) route(a, { button: i, ctx, sincePrev });
    }
  }

  /* D-pad and stick produce navUp/navDown/navLeft/navRight with a deliberate repeat delay. */
  function navigate(s, now) {
    const x = s.x, y = s.y, ax = Math.abs(x), ay = Math.abs(y);
    const keep = stickDir && ((stickDir === 'navLeft' && x < -NAV_OFF) || (stickDir === 'navRight' && x > NAV_OFF) ||
      (stickDir === 'navUp' && y < -NAV_OFF) || (stickDir === 'navDown' && y > NAV_OFF));
    if (!keep) stickDir = Math.max(ax, ay) > NAV_ON ? (ax > ay ? (x < 0 ? 'navLeft' : 'navRight') : (y < 0 ? 'navUp' : 'navDown')) : '';
    const pad = held[DPAD.up] && !latched.has(DPAD.up) ? 'navUp' : held[DPAD.down] && !latched.has(DPAD.down) ? 'navDown'
      : held[DPAD.left] && !latched.has(DPAD.left) ? 'navLeft' : held[DPAD.right] && !latched.has(DPAD.right) ? 'navRight' : '';
    const dir = pad || stickDir;
    if (!dir) { nav = { dir: '', next: 0 }; return; }
    if (dir !== nav.dir) { nav = { dir, next: now + REPEAT_DELAY }; route(dir, { repeat: false, ctx: lastCtx }); return; }
    if (now >= nav.next) { nav.next = now + REPEAT_RATE; route(dir, { repeat: true, ctx: lastCtx }); }
  }

  /* Right stick scrolls menus: 'scroll' carries the dead-zoned deflection and the time since the previous poll.
   * It is not a bindable action; gameplay ignores the right stick. */
  function scroll(s, now) {
    const [x, y] = stick(s.rx, s.ry);
    const dt = Math.max(0, Math.min(SCROLL_DT, now - lastScroll));
    lastScroll = now;
    if (x || y) route('scroll', { x, y, dt, ctx: lastCtx });
  }

  function route(action, info) {
    for (const h of handlers) { try { if (h(action, info)) return; } catch (e) { console.error('[Gamepad] handler failed:', e); } }
    if (G.Input && G.Input.gamepadAction) G.Input.gamepadAction(action, info);
  }
  function emit(type, data) { for (const f of listeners) { try { f(type, data); } catch (e) { console.error('[Gamepad] listener failed:', e); } } }

  // Lifecycle.

  function tick() {
    if (!running) return;
    poll();
    if (!pads().length && !owner) { running = false; return; }
    requestAnimationFrame(tick);
  }
  function start() { if (!running) { running = true; requestAnimationFrame(tick); } }
  function suspend() { latchAll(); axisV = [0, 0]; if (G.Input && G.Input.releaseGamepad) G.Input.releaseGamepad(); }

  if (typeof addEventListener === 'function') {
    addEventListener('gamepadconnected', e => { emit('connect', { id: e.gamepad && e.gamepad.id, index: e.gamepad && e.gamepad.index }); start(); });
    addEventListener('gamepaddisconnected', e => {
      emit('disconnect', { id: e.gamepad && e.gamepad.id, index: e.gamepad && e.gamepad.index });
      if (owner && e.gamepad && e.gamepad.index === owner.index) release('disconnect');
    });
    addEventListener('blur', suspend);
    addEventListener('pagehide', suspend);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
  }
  // Some browsers expose already-connected pads only through polling.
  try { if (pads().length) start(); } catch (e) { /* Ignored. */ }

  return {
    ACTIONS: Object.keys(DEFAULTS), LAYERS, DEFAULTS, DEADZONES, NONSTANDARD, BUTTONS, START, SELECT,
    poll, start, stick, family, ids, supported, read, fallback,
    /* Movement vector of the owning controller; zero when stale, unowned or in menus. */
    axis() { return owner && clock() - lastPoll <= STALE ? axisV.slice() : [0, 0]; },
    held(action) { return !!owner && (cfg.bindings[action] || []).some(i => held[i] && !latched.has(i)); },
    get owner() { return owner ? Object.assign({}, owner) : null; },
    get connected() { return pads().map(p => ({ index: p.index, id: p.id, mapping: p.mapping, supported: supported(p) })); },
    get config() { return { prompts: cfg.prompts, deadzone: cfg.deadzone, bindings: clone(cfg.bindings) }; },
    bind, resetBindings, setPrompts, setDeadzone,
    /* Prompt family in use: setting override, otherwise the owner's family. */
    promptFamily() { const f = cfg.prompts !== 'auto' ? cfg.prompts : owner ? owner.family : 'generic'; return f === 'ps' ? 'ps' : 'xbox'; },
    label(button, fam) { return (LABELS[fam || this.promptFamily()] || LABELS.xbox).buttons[button] || '#' + button; },
    /* Product name for a prompt family ('ps' or 'xbox'). */
    familyName(fam) { return (LABELS[fam] || LABELS.xbox).name; },
    labelFor(action, fam) { return (cfg.bindings[action] || []).map(i => this.label(i, fam)).join(' / '); },
    /* Capture the next button press (remapping). Returns a cancel function. */
    capture(cb) { capture = cb; latchAll(); return () => { if (capture === cb) capture = null; }; },
    get capturing() { return !!capture; },
    onAction(fn) { handlers.push(fn); },
    on(fn) { listeners.push(fn); },
    setContext(fn) { contextFn = fn; },
    suspend,
    // Test seams; production uses navigator.getGamepads and performance.now.
    _setSource(fn) { source = fn; }, _setClock(fn) { clock = fn; },
    _reload() { cfg = load(); owner = null; clearState(); lastCtx = 'game'; capture = null; unsupportedSeen.clear(); }
  };
})();
