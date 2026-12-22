/* Browser-local device settings, independent of the account. Audio volume is stored separately. Quality controls effects and particles; dmgNumbers, calm and fps control presentation; battery caps the frame rate and resolution; hideAttacks hides the local player's attack visuals; stick controls touch joystick size; minimap shows the HUD minimap (M opens the full map). fx exposes the resolved effective quality level.
   1.1a: uiScale ('auto' or 80/100/110/130/150 %) sizes windows (CSS --ui-scale) and the HUD; hpText (both, bar, num) picks
   how the partner's health shows on the HUD. 1.15a: viewZoom (100/115/130 %) is how much world the camera shows.
   1.3.1: dmgNumbers is all / key / none (saved true and false read as all and none); mobHp shows the thin bar over wounded
   enemies; skipCinematics skips scenes that may already be skipped; dashInPlace keeps the dash hit without the move; potato
   switches the light presets at once and turning it off restores the earlier values the player has not changed since. */
G.Settings = (() => {
  const KEY = 'ps.settings';
  // B34: the automatic level and the Auto Lite notice live for one tab session only. A closed tab, a crash or a new
  // session starts again from the normal level; nothing is written to localStorage.
  const LITE_KEY = 'ps.autoLite';
  const DEF = { quality: 'auto', dmgNumbers: 'all', calm: false, fps: false, stick: 1, battery: false, hideAttacks: false, minimap: true, vibration: true, uiScale: 'auto', hpText: 'both', viewZoom: 100 };
  // Owner decision: new devices and legacy settings start with camera shake off.
  DEF.screenShake = false; DEF.attackOpacity = 100;
  // B33: camera shake is a level, not only a switch. Default off keeps the owner's decision; a saved boolean maps
  // true to normal and false to off. screenShake stays written for an older build sharing the same storage.
  const SHAKES = ['off', 'low', 'normal'];
  DEF.shake = 'off';
  DEF.mobHp = true; DEF.skipCinematics = false; DEF.dashInPlace = false; DEF.potato = false;
  DEF.damageNumberSize = 100; DEF.reduceMotion = false; DEF.ownAttackOpacity = 'inherit'; DEF.allyAttackOpacity = 'inherit'; DEF.fpsLimit = 0;
  let s = Object.assign({}, DEF), saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; Object.assign(s, saved); } catch (e) { saved = {}; }
  if (typeof s.screenShake !== 'boolean') s.screenShake = false;
  // The level migration reads the SAVED object: DEF.shake already fills the merged value, so presence decides.
  if (!SHAKES.includes(s.shake) || (!Object.hasOwn(saved, 'shake') && typeof saved.screenShake === 'boolean')) {
    s.shake = s.screenShake === true ? 'normal' : 'off';
  }
  s.screenShake = s.shake !== 'off';
  if (!Number.isFinite(s.attackOpacity)) s.attackOpacity = 100;
  s.attackOpacity = Math.max(30, Math.min(100, s.attackOpacity));
  if (![75, 100, 125, 150].includes(s.damageNumberSize)) s.damageNumberSize = 100;
  if (typeof s.reduceMotion !== 'boolean') s.reduceMotion = false;
  if (!['inherit', 30, 65, 100].includes(s.allyAttackOpacity)) s.allyAttackOpacity = 'inherit';
  if (![0, 30, 60].includes(s.fpsLimit)) s.fpsLimit = 0;
  if (s.ownAttackOpacity !== 'inherit' && !(Number.isFinite(s.ownAttackOpacity) && s.ownAttackOpacity >= 30 && s.ownAttackOpacity <= 100)) s.ownAttackOpacity = 'inherit';
  const DMG = ['all', 'key', 'none'];
  if (s.dmgNumbers === true) s.dmgNumbers = 'all'; else if (s.dmgNumbers === false) s.dmgNumbers = 'none';
  if (!DMG.includes(s.dmgNumbers)) s.dmgNumbers = 'all';
  for (const k of ['mobHp', 'skipCinematics', 'dashInPlace', 'potato']) if (typeof s[k] !== 'boolean') s[k] = DEF[k];
  // Potato mode: the values it sets. The previous ones are kept in potatoPrev while it is on.
  const POTATO = { quality: 'low', dmgNumbers: 'key', calm: true, screenShake: false, shake: 'off', battery: true, mobHp: false, damageNumberSize: 75, reduceMotion: true, ownAttackOpacity: 30, allyAttackOpacity: 30, fpsLimit: 30 };
  if (s.potato) {
    if (!s.potatoPrev || typeof s.potatoPrev !== 'object' || Array.isArray(s.potatoPrev)) s.potatoPrev = {};
    // Extend an already enabled legacy preset without losing its earlier values.
    for (const k of ['damageNumberSize', 'reduceMotion', 'ownAttackOpacity', 'allyAttackOpacity', 'fpsLimit', 'shake']) {
      if (!Object.hasOwn(s.potatoPrev, k)) { s.potatoPrev[k] = s[k]; s[k] = POTATO[k]; }
    }
  } else delete s.potatoPrev;
  /* QoL auto pick (behind G.PROTO.autoPick): these keys exist in storage only after the player sets one, so with the
     flag off the saved object stays exactly as before. Reads fall back to the defaults. */
  const AP_ENUM = { autoPickLevel: ['off', 'priority', 'random'], autoPickPreset: ['attack', 'balanced', 'bulk', 'moves'], autoPickItem: ['off', 'priority', 'random'] };
  const AP_DEF = { autoPickLevel: 'off', autoPickPreset: 'balanced', autoPickItem: 'off', autoPickItems: [] };
  const apValid = (k, v) => AP_ENUM[k] ? AP_ENUM[k].includes(v)
    : k === 'autoPickItems' && Array.isArray(v) && v.length <= 64 && v.every(x => typeof x === 'string' && x.length > 0 && x.length <= 40);
  for (const k of Object.keys(AP_DEF)) if (Object.hasOwn(s, k) && !apValid(k, s[k])) delete s[k];
  const fns = new Set();

  // Automatic quality starts high, or medium on mobile, and drops when frames stutter.
  const touchy = matchMedia('(pointer: coarse)').matches;
  const autoMax = touchy ? 1 : 2;
  let autoLevel = autoMax, autoOff = false, liteNotified = false;
  let liteStore = null;
  try { liteStore = typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch (e) { liteStore = null; }
  let liteSaved = {};
  try { liteSaved = JSON.parse((liteStore && liteStore.getItem(LITE_KEY)) || '{}') || {}; } catch (e) { liteSaved = {}; }
  if (Number.isInteger(liteSaved.level) && liteSaved.level >= 0 && liteSaved.level <= autoMax) autoLevel = liteSaved.level;
  autoOff = !!liteSaved.off;
  liteNotified = !!liteSaved.notified;
  let acc = 0, frames = 0, slowT = 0, fastT = 0;
  function saveLite() {
    if (!liteStore) return;
    try { liteStore.setItem(LITE_KEY, JSON.stringify({ level: autoLevel, off: autoOff, notified: liteNotified })); } catch (e) { /* Ignored. */ }
  }

  const UI_SCALES = ['auto', 80, 100, 110, 130, 150];
  if (!UI_SCALES.includes(s.uiScale)) s.uiScale = 'auto';
  if (!['both', 'bar', 'num'].includes(s.hpText)) s.hpText = 'both';
  // 1.15a: view zoom in % (how much world the camera shows); settings saved before 1.15a have no key and get 100.
  const VIEW_ZOOMS = [100, 115, 130];
  if (!VIEW_ZOOMS.includes(s.viewZoom)) s.viewZoom = 100;
  /* Auto interface size in % (rule adapted from the sister project's ui-settings.js): tiny phones 85, phones and touch 100,
     desktops 110 from 1280 px, 130 from 1800x1000, 150 from 2400x1300. */
  function autoUiScale(w = innerWidth, h = innerHeight) {
    const short = Math.min(w, h);
    if (short < 350) return 85;
    if (touchy || short < 500) return 100;
    if (w >= 2400 && h >= 1300) return 150;
    if (w >= 1800 && h >= 1000) return 130;
    if (w >= 1280) return 110;
    return 100;
  }
  const uiScale = () => (s.uiScale === 'auto' ? autoUiScale() : s.uiScale) / 100;
  /* Window zoom actually applied: a large size is capped on small screens so windows still fit (130% up to 900 px wide,
     110% on phones held upright or short landscape screens). */
  function windowScale(w = innerWidth, h = innerHeight) {
    let k = uiScale();
    if (w <= 900) k = Math.min(k, 1.3);
    if (w <= 480 || h <= 520) k = Math.min(k, 1.1);
    return k;
  }
  function applyUiScale() { try { document.documentElement.style.setProperty('--ui-scale', String(windowScale())); } catch (e) { /* No DOM. */ } }
  applyUiScale();
  addEventListener('resize', applyUiScale);

  function save() { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* Ignored. */ } }
  function get(k) { return Object.hasOwn(AP_DEF, k) && !Object.hasOwn(s, k) ? AP_DEF[k] : s[k]; }
  function set(k, v) {
    if (k === 'potato') return setPotato(!!v);
    if (k === 'hpStyle' && (G.HP_STYLE_ENABLED !== true || (v !== 'classic' && v !== 'clear'))) return;
    if (k === 'screenShake') {
      // The legacy boolean stays a two-way alias of the level: on is normal, off is off.
      if (typeof v !== 'boolean') return;
      s.screenShake = v; s.shake = v ? 'normal' : 'off'; save(); fns.forEach(fn => { try { fn(k, v); } catch (e) { /* Ignored. */ } }); return;
    }
    if (Object.hasOwn(AP_DEF, k) && !apValid(k, v)) return;
    if (k === 'shake' && !SHAKES.includes(v)) return;
    if (k === 'damageNumberSize' && ![75, 100, 125, 150].includes(v)) return;
    if (k === 'reduceMotion' && typeof v !== 'boolean') return;
    if (k === 'allyAttackOpacity' && !['inherit', 30, 65, 100].includes(v)) return;
    if (k === 'fpsLimit' && ![0, 30, 60].includes(v)) return;
    if (k === 'ownAttackOpacity' && v !== 'inherit' && !(Number.isFinite(v) && v >= 30 && v <= 100)) return;
    if (k === 'quality') {
      // B34: a manual quality choice wins for the rest of the session; Auto re-enables the policy.
      autoOff = v !== 'auto';
      saveLite();
    }
    s[k] = v; if (k === 'shake') s.screenShake = v !== 'off'; save(); if (k === 'uiScale') applyUiScale(); fns.forEach(fn => { try { fn(k, v); } catch (e) { /* Ignored. */ } });
  }
  /* On: remember the current values and apply POTATO. Off: put back each remembered value unless the player changed that
     setting while Potato mode was on. */
  function setPotato(on) {
    if (on === !!s.potato) return;
    if (on) {
      s.potatoPrev = {};
      for (const k of Object.keys(POTATO)) s.potatoPrev[k] = s[k];
      s.potato = true; save();
      for (const [k, v] of Object.entries(POTATO)) if (s[k] !== v) set(k, v);
    } else {
      const prev = s.potatoPrev || {};
      s.potato = false; delete s.potatoPrev; save();
      for (const [k, v] of Object.entries(POTATO)) if (k in prev && s[k] === v && prev[k] !== v) set(k, prev[k]);
    }
    fns.forEach(fn => { try { fn('potato', on); } catch (e) { /* Ignored. */ } });
  }

  /* Called once per gameplay frame by the main loop. */
  function sample(dt) {
    if (s.quality !== 'auto' || autoOff || dt <= 0) return;
    acc += dt; frames++;
    if (acc < 1) return;
    const fps = frames / acc;
    acc = 0; frames = 0;
    // Lower quality after three seconds below 45 FPS; raise it after eight seconds above 57 FPS.
    if (fps < 45) { slowT++; fastT = 0; } else if (fps > 57) { fastT++; slowT = 0; } else { slowT = fastT = 0; }
    if (slowT >= 3 && autoLevel > 0) {
      autoLevel--; slowT = 0; saveLite();
      // One notice for the session; the Settings row stays while the level is below the session maximum.
      if (!liteNotified) {
        liteNotified = true; saveLite();
        fns.forEach(fn => { try { fn('autolite', true); } catch (e) { /* Ignored. */ } });
      }
    }
    if (fastT >= 8 && autoLevel < autoMax) {
      autoLevel++; fastT = 0; saveLite();
      if (autoLevel >= autoMax) fns.forEach(fn => { try { fn('autolite', false); } catch (e) { /* Ignored. */ } });
    }
  }

  /* B34: the player keeps full automatic quality for the rest of the session; the policy does not lower it again. */
  function autoLiteReturn() {
    autoLevel = autoMax; autoOff = true; saveLite();
    fns.forEach(fn => { try { fn('autolite', false); } catch (e) { /* Ignored. */ } });
  }

  return {
    get, set, sample, DEF, UI_SCALES, VIEW_ZOOMS, DMG, SHAKES, POTATO, autoUiScale, uiScale, windowScale,
    get hpStyle() { return s.hpStyle === 'clear' ? 'clear' : 'classic'; },
    clearHpBars: () => G.HP_STYLE_ENABLED === true && !s.potato && s.hpStyle === 'clear',
    // Shared renderers opt in per friendly effect; hostile warnings always retain full opacity.
    attackAlpha: (friendly, ally = false) => {
      if (!friendly) return 1;
      const value = ally ? s.allyAttackOpacity : s.ownAttackOpacity;
      return value === 'inherit' ? Math.max(30, Math.min(100, +s.attackOpacity || 100)) / 100 : value / 100;
    },
    /* HUD factor against the automatic size: 1 with Auto, so the HUD looks as before unless the player picks a size. */
    hudScale: () => uiScale() / (autoUiScale() / 100),
    on(fn) { fns.add(fn); },
    autoLiteReturn,
    get all() { return Object.assign({}, s); },
    get fx() { return s.quality === 'auto' ? autoLevel : s.quality === 'high' ? 2 : s.quality === 'mid' ? 1 : 0; },
    get autoLevel() { return autoLevel; },
    get autoLevelMax() { return autoMax; },
    get autoLite() { return autoLevel < autoMax && s.quality === 'auto' && !autoOff; },
    get touch() { return touchy; }
  };
})();
