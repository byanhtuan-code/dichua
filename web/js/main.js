import init, { Game } from '../pkg/instar.js';
import { loadAll } from './assets.js';
import { $, el } from './util.js';
import { settings, saves, lastMatch, identify } from './store.js';
import { loadAtlas, setStudies, pointers } from './icons.js';
import { Audio } from './audio.js';
import { Hud } from './hud.js';
import { Menu } from './menu.js';
import { Steps } from './steps.js';
import { Wire } from './net.js';
import { wireInput } from './input.js';

const canvas = $('#view'), veil = $('#veil'), query = new URLSearchParams(location.search);
navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});

// lock-mobile-zoom-start
(() => {
  if (window.__instarNoZoom) return;
  window.__instarNoZoom = true;

  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }

  document.addEventListener('dblclick', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t?.closest('input, textarea')) e.preventDefault();
  }, { passive: false });

  let lastEnd = 0, lastX = 0, lastY = 0;
  document.addEventListener('touchend', (e) => {
    if (e.touches.length > 0) return;
    const touch = e.changedTouches?.[0];
    if (!touch) return;
    const now = performance.now();
    const near = Math.hypot(touch.clientX - lastX, touch.clientY - lastY) < 36;
    const fast = now - lastEnd < 350;
    lastEnd = now;
    lastX = touch.clientX;
    lastY = touch.clientY;
    if (!fast || !near) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest('#menu, #steps, #feed, #say, dialog, input, textarea, select, a, summary')) return;
    e.preventDefault();
  }, { passive: false });

  document.addEventListener('touchstart', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (e.touches.length > 1 && !t?.closest('#view')) {
      e.preventDefault();
    }
  }, { passive: false });
})();
// lock-mobile-zoom-end

const PERF_KEY = 'instar.perf.v2';
const readPerf = (sig) => {
  try {
    const v = JSON.parse(localStorage.getItem(PERF_KEY) || 'null');
    if (v && v.sig === sig && Date.now() - (v.at || 0) < 30 * 864e5) return v;
  } catch {}
  return null;
};
const savePerf = (data) => {
  try { localStorage.setItem(PERF_KEY, JSON.stringify({ ...data, at: Date.now() })); } catch {}
};
const clearPerf = () => {
  try { localStorage.removeItem(PERF_KEY); } catch {}
};

const fail = (title, text) => {
  veil.hidden = false;
  veil.classList.remove('gone');
  veil.classList.add('failed');
  const retry = el('button.btn.gold', {
    style: { marginTop: '1em' },
    onclick: () => location.replace(location.pathname + '?r=' + Date.now()),
  }, 'Tải lại');
  $('p', veil).replaceChildren(el('b', {}, title), ' ', text, el('br'), retry);
};

async function detectHardware() {
  try {
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isIPad = /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) >= 700);
    const isAndroid = /Android/i.test(ua);
    const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIOS;
    const mobile = isIOS || isAndroid || matchMedia('(pointer: coarse)').matches || /Mobi/i.test(ua);
    const cores = navigator.hardwareConcurrency || 4;
    const ram = navigator.deviceMemory ?? null;
    const screenDpr = Math.max(1, devicePixelRatio || 1);
    const minSide = Math.min(screen.width || innerWidth, screen.height || innerHeight);
    const maxSide = Math.max(screen.width || innerWidth, screen.height || innerHeight);

    let info = {}, isSoftware = false, maxBuf = 0, hasF16 = false;
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      isSoftware = !!adapter?.isFallbackAdapter;
      info = adapter?.info ?? (await adapter?.requestAdapterInfo?.().catch(() => null)) ?? {};
      maxBuf = adapter?.limits?.maxBufferSize ?? 0;
      hasF16 = !!adapter?.features?.has?.('shader-f16');
    } catch { /* fallback */ }

    const raw = [info.vendor, info.device, info.description, info.architecture].filter(Boolean).join(' ').trim();
    const s = raw.toLowerCase().replace(/\(tm\)|\(r\)|®|™/g, ' ').replace(/\s+/g, ' ');
    isSoftware ||= /swiftshader|llvmpipe|basic render|microsoft basic|software|lavapipe/.test(s);
    const maskedGpu = !s || /^(apple|qualcomm|arm|google|angle|vulkan|metal|d3d12|unknown)(\s+gpu)?$/.test(s);

    const pcStrong = /rtx\s*(20|30|40|50|60|a\d)|rx\s*(6[6-9]|7[0-9]|8[0-9]|9[0-9])|radeon\s*pro|apple\s*m[1-9]|gtx\s*(10[78]|16[56])|arc\s*(a7|b5|b7)|quadro\s*rtx/.test(s);
    const pcMid = /gtx|rtx|rx\s*[4567]|radeon\s*(680m|760m|780m|880m|890m)?|geforce|arc\s*a[35]|iris\s*xe|apple/.test(s);
    const pcWeak = /uhd|hd\s*graphics|vega\s*[368]|mx\s*[123]\d\d/.test(s);

    const androidHigh = /adreno\s*(7[3-9]\d|8\d\d|9\d\d)|immortalis|mali-g(72\d|9\d\d)|xclipse\s*(9[4-9]\d)|maleoon\s*(9[1-9]\d)/.test(s);
    const androidMid = /adreno\s*(6[4-9]\d|7[0-2]\d)|mali-g(61[05]|62\d|71[05]|7[6-9])|xclipse\s*(920|5[3-9]\d)|maleoon/.test(s);
    const androidWeak = /adreno\s*([345]\d\d|6[0-3]\d)|mali-g(31|42|5\d|68)|mali-t|powervr/.test(s);

    let tier = 1;
    if (isSoftware) {
      tier = 0;
    } else if (isIOS) {
      // Safari WebGPU chi chay tren Apple Silicon doi moi -> 1x MSAA chay muot muc Cao (tier 2)
      const highIOS = isIPad || screenDpr >= 3 || maxSide >= 812 || hasF16;
      tier = highIOS ? 2 : 1;
    } else if (isAndroid) {
      if (androidHigh && (ram === null || ram >= 6)) tier = 2;
      else if (androidWeak || (ram !== null && ram <= 4)) tier = 0;
      else if (androidMid) tier = (ram !== null && ram >= 8 && screenDpr >= 2.5 && hasF16) ? 2 : 1;
      else if (maskedGpu) tier = (ram !== null && ram >= 8 && cores >= 8 && screenDpr >= 2.5) ? 2 : (cores >= 6 ? 1 : 0);
      else tier = cores >= 8 && (ram === null || ram >= 6) ? 1 : 0;
    } else if (pcStrong && (ram === null || ram >= 8)) {
      tier = 2;
    } else if (isMac) {
      tier = cores >= 8 ? 2 : 1;
    } else if ((ram !== null && ram <= 4) || (pcWeak && !pcMid)) {
      tier = 0;
    } else if (pcMid || (cores >= 8 && (ram === null || ram >= 8) && maxBuf >= 536870912)) {
      tier = 2;
    } else {
      tier = cores <= 4 ? 0 : 1;
    }

    // Texture tu dong: 1024px (dat 2048px, model 1024px) cho iPhone & may tam trung/manh -> sac net va an toan RAM
    const maxTexture = isSoftware ? 256
      : (!mobile && tier >= 2 && (ram === null || ram >= 8) && (pcStrong || isMac)) ? 0
      : (tier >= 2 || isIOS || (tier === 1 && (ram === null || ram >= 6))) ? 1024
      : 512;

    const maxTier = mobile ? 2 : 3;
    const gpuName = (!maskedGpu && raw)
      ? raw.slice(0, 38)
      : (isIPad ? 'Apple GPU (iPad)' : isIOS ? 'Apple GPU (iPhone)' : isAndroid ? `GPU Android (${cores} nhân${ram ? ` · ${ram}GB` : ''})` : isMac ? 'Apple Silicon / Mac' : 'GPU tích hợp');
    const sig = `${isIOS ? 'ios' : isAndroid ? 'and' : 'pc'}|${s || 'masked'}|${Math.round(minSide)}x${Math.round(maxSide)}@${screenDpr.toFixed(1)}|c${cores}|r${ram ?? 0}`;
    return { tier, maxTier, maxTexture, mobile, isIOS, isIPad, isAndroid, gpuName, cores, ram, isSoftware, maskedGpu, sig };
  } catch {
    return { tier: 1, maxTier: 2, maxTexture: 1024, mobile: true, isIOS: false, isIPad: false, isAndroid: false, gpuName: 'GPU mặc định', cores: 4, ram: null, isSoftware: false, maskedGpu: true, sig: 'fallback' };
  }
}

let stage = 'khởi tạo';

async function boot() {
  if (!navigator.gpu) return fail('Trình duyệt không hỗ trợ hiển thị trò chơi.', 'INSTAR sử dụng WebGPU. Hãy mở bằng Chrome, Edge, Firefox bản mới trên Windows/Mac hoặc Safari 26+.');
  const bar = $('.bar i', veil), sign = $('p', veil);
  let maxProg = 0, veilDone = false;
  const progress = (f, t) => {
    if (veilDone) return;
    const p = Math.max(maxProg, Math.min(1, Math.max(0, f)));
    maxProg = p;
    bar.style.width = `${p * 100}%`;
    if (t) sign.textContent = t;
  };
  progress(0.04, 'Đang tải…');

  stage = 'chuẩn bị tài nguyên';
  const [hw, atlas, known] = await Promise.all([detectHardware(), loadAtlas(), identify()]);

  stage = 'tải mã trò chơi';
  progress(0.08, 'Đang tải…');
  try {
    await init();
  } catch {
    await init({ module_or_path: new URL(`../pkg/instar_bg.wasm?v=${Date.now()}`, import.meta.url) });
  }
  progress(0.12, 'Đang tải…');

  const savedCal = readPerf(hw.sig);
  let guess = savedCal ? Math.max(0, Math.min(hw.maxTier, savedCal.tier)) : hw.tier;
  let resScale = savedCal ? Math.max(0.76, Math.min(1.15, savedCal.resScale)) : 1.0;
  let calState = savedCal ? 'Đã tối ưu' : 'Đang đo tự động';
  let fpsNow = 60, curDpr = 1, curPx = [0, 0];
  let skinsDone = false;

  const QNAMES = ['Thấp', 'Trung bình', 'Cao', 'Tối đa'];
  const auto = () => (settings.get('quality') < 0 ? guess : settings.get('quality'));

  // Tinh DPR sac net theo ngan sach diem anh (phu hop 1x MSAA tren iPhone, Android 3x & PC 4K)
  const computeDpr = () => {
    const q = auto();
    const resPreset = Number(settings.get('res') ?? 0);
    const nativeDpr = Math.min(Math.max(1, devicePixelRatio || 1), hw.mobile ? 3.0 : 2.25);
    const cssArea = Math.max(1, innerWidth * innerHeight);

    const mobCaps = [1.45, 1.85, 2.25, 1.65];
    const mobPx = [1_100_000, 1_550_000, 2_150_000, 1_450_000];
    const pcCaps = [1.15, 1.45, 1.85, 1.50];
    const pcPx = [1_650_000, 2_300_000, 3_400_000, 2_600_000];

    let maxDpr = (hw.mobile ? mobCaps : pcCaps)[q] ?? 1.5;
    let maxPx = (hw.mobile ? mobPx : pcPx)[q] ?? 1_600_000;

    if (resPreset === 1) { maxDpr *= 0.78; maxPx *= 0.65; }
    else if (resPreset === 2) { maxDpr = hw.mobile ? 1.9 : 1.5; maxPx = hw.mobile ? 1_700_000 : 2_400_000; }
    else if (resPreset === 3) { maxDpr = hw.mobile ? 2.65 : 2.25; maxPx = hw.mobile ? 2_900_000 : 4_800_000; }

    const budgetDpr = Math.sqrt(maxPx / cssArea);
    const baseDpr = Math.min(nativeDpr, maxDpr, budgetDpr);
    const mult = (settings.get('quality') < 0 && resPreset === 0) ? resScale : 1.0;
    return Math.max(0.85, Math.min(nativeDpr, baseDpr * mult));
  };

  const size = () => {
    curDpr = computeDpr();
    const w = Math.max(1, Math.round(innerWidth * curDpr));
    const h = Math.max(1, Math.round(innerHeight * curDpr));
    curPx = [w, h];
    return [w, h, innerWidth, innerHeight];
  };
  const fit = () => { const s = size(); canvas.width = s[0]; canvas.height = s[1]; return s; };

  stage = 'khởi tạo đồ họa';
  let game;
  try {
    game = await Game.boot(canvas, ...fit(), auto(), settings.get('mood'), Math.floor(Math.random() * 2 ** 31));
  } catch (e) {
    console.error(e);
    return fail('Không thể khởi động đồ họa WebGPU.', 'Hãy đóng mở lại trình duyệt hoặc kiểm tra hỗ trợ WebGPU trên thiết bị.');
  }

  stage = 'tải mô hình và hình ảnh';
  const texChoice = settings.get('textures');
  const maxTex = texChoice < 0 ? hw.maxTexture : texChoice;
  const { ready, all } = loadAll(game, query.has('bare') ? [] : Game.wanted(), {
    maxTexture: maxTex,
    mobile: hw.mobile,
    progress: (frac) => {
      const p = 0.12 + 0.86 * frac;
      progress(p, `Đang tải… ${Math.min(99, Math.round(p * 100))}%`);
    },
  });

  stage = 'tạo giao diện';
  const codex = JSON.parse(Game.codex());
  setStudies(codex.techs);

  let last = 0, frames = 0, warm = 0, downs = 0, upStreak = 0, upMoves = 0, coolUntil = 0, beat = 0, lastBeat = 0, broken = false;
  const dtBuf = [];

  const recalibrate = () => {
    clearPerf();
    guess = hw.tier;
    resScale = 1.0;
    downs = upStreak = upMoves = warm = frames = 0;
    dtBuf.length = 0;
    calState = 'Đang đo tự động';
    coolUntil = performance.now() + 1800;
    game.resize(...fit());
    game.option('quality', auto());
  };

  const now0 = { game: false, online: false, over: false, winner: null, saved: 0, lesson: false };
  const st = { ...now0 };
  const audio = new Audio();
  const wire = new Wire(game);
  const sound = (k) => audio.play(k, 0.7);
  const hooks = {
    sound,
    recalibrate,
    hw: () => {
      const dim = `${curPx[0]}×${curPx[1]} · ${curDpr.toFixed(2)}×`;
      return settings.get('quality') < 0
        ? `${calState}: ${QNAMES[auto()]} (${dim} · ${Math.round(fpsNow)} FPS) — ${hw.gpuName}`
        : `Đang chạy: ${QNAMES[auto()]} (${dim} · ${Math.round(fpsNow)} FPS) — ${hw.gpuName}`;
    },
    inGame: () => st.game, online: () => st.online, over: () => st.over,
    menu: () => { if (!st.online && !hud.d.state.paused) { game.pause(true); st.held = true; } menu.show('pause'); },
    resume: () => { menu.show(null); if (st.held) { game.pause(false); st.held = false; } canvas.focus({ preventScroll: true }); },
    pause: () => game.pause(!hud.d.state.paused),
    chat: () => hud.talk(true),
    player: (i) => { const p = hud.d.score[i]; if (p && i !== me() && p.alive && hud.d.state.alive && !st.over) menu.tribute(i, p, hud.d.top.have[12] > 0); },
    quit: async () => { wire.leave(); st.game = false; hud.root.hidden = true; steps.end(); steer?.reset?.(); await curtain(); menu.show('main'); },
    save: () => save(`Trận tại ${codex.maps[mapNow()]?.name ?? 'sàn rừng'}`, `m${Date.now()}`),
    load: (m) => { game.load(m.data); game.option('speed', m.speed ?? 1.5); },
    sample: (kind) => Game.sample_map(kind),
    watching: (on) => { if (on !== undefined) st.watch = on; return !!st.watch; },
    tutorial: () => { settings.set('first', false); st.lesson = true; game.tutorial(); },
  };
  const me = () => game.who();
  const mapNow = () => game.map_kind();
  const hud = new Hud($('#hud'), game, codex, hooks);
  hud.me = me;
  const menu = new Menu($('#menu'), game, codex, wire, hooks);
  const steps = new Steps(hud, game, sound);
  const steer = wireInput({ canvas, game, hud, menu, hooks });
  audio.load();

  const curtain = async () => {
    game.show_menu();
    if (!hw.mobile && hw.tier > 0) {
      for (let i = 0; i < 2; i++) { game.fast_forward(150); await new Promise((f) => setTimeout(f)); }
    }
  };
  const save = async (title, id) => {
    const data = game.save();
    if (data.length) await saves.put({ id, title, map: codex.maps[mapNow()].name, time: hud.d.top?.time ?? 0, speed: hud.d.state?.speed, at: Date.now(), data });
  };

  // ---------------------------------------------------------- settings

  const fpsBadge = el('div', { id: 'fps-badge', hidden: !settings.get('fps') }, '… FPS');
  document.body.classList.toggle('show-fps', !!settings.get('fps'));
  document.body.append(fpsBadge);
  let fpsUiAt = 0;
  const scale = () => document.documentElement.style.setProperty('--scale', settings.get('scale'));
  scale();
  const points = () => pointers(settings.get('pointer'), settings.get('pointersize')).forEach(([k, v]) => document.documentElement.style.setProperty(`--point-${k}`, v));
  points();
  game.option('spiders', +settings.get('spiders'));
  game.option('bars', +settings.get('bars'));
  settings.watch((k, v) => {
    if (k === 'quality') {
      resScale = 1.0;
      downs = upStreak = upMoves = warm = 0;
      dtBuf.length = 0;
      coolUntil = performance.now() + 2500;
      game.resize(...fit());
      game.option('quality', auto());
    } else if (k === 'res') {
      resScale = 1.0;
      game.resize(...fit());
    } else if (['mood', 'spiders', 'bars'].includes(k)) game.option(k, +v);
    else if (k === 'scale') scale();
    else if (k === 'pointer' || k === 'pointersize') points();
    else if (k === 'fps') { fpsBadge.hidden = !v; document.body.classList.toggle('show-fps', !!v); if (v) fpsUiAt = 0; }
  });
  let resizeT = 0;
  const onViewport = () => { clearTimeout(resizeT); resizeT = setTimeout(() => game.resize(...fit()), 140); };
  addEventListener('resize', onViewport);
  addEventListener('orientationchange', onViewport);

  // ---------------------------------------------------------- happenings

  const enter = (online, fresh) => {
    const held = st.lesson, { watch } = st;
    Object.assign(st, now0, { game: true, online, saved: performance.now(), lesson: held });
    if (watch && !online && !held && fresh) game.watch();
    hud.clear();
    steer?.reset?.();
    hud.root.hidden = false;
    menu.show(null);
    if (online && wire.code) lastMatch.set(wire.code);
    if (held) { st.lesson = false; steps.begin(); } else steps.end();
    coolUntil = Math.max(coolUntil, performance.now() + 2000);
    dtBuf.length = 0;
    canvas.focus({ preventScroll: true });
  };
  const happen = {
    table: () => menu.draw_table(),
    chat: (m) => { hud.heard(m); menu.heard(m); },
    note: (m) => hud.note(m),
    spot: (m) => hud.spot(m),
    signal: (m) => wire.signal(m.seat, m.data),
    start: (m) => enter(m.online, !m.loaded),
    refused: (m) => {
      wire.reset();
      game.table_forget();
      if (st.game && st.online) { lastMatch.clear(); hud.note({ text: m.why, kind: 'alarm' }); return; }
      if (menu.name === 'busy') lastMatch.clear();
      menu.show('online');
      menu.trouble(m.why);
    },
    hostlost: () => {},
    newhost: (m) => { if (m.mine) wire.crowned(); },
    cut: async () => {
      hud.note({ text: 'Mất kết nối. Đang kết nối lại…', kind: 'warn' });
      wire.cut();
      if (!(await wire.rejoin(wire.code, true))) game.play_on();
    },
  };
  const attend = () => {
    const ev = game.events();
    if (ev) for (const m of JSON.parse(ev)) happen[m.t]?.(m);
    wire.weave(performance.now());
    wire.flush();
  };

  // ---------------------------------------------------------- time & adaptive FPS (two-way calibration)

  const persistCal = () => {
    calState = 'Đã tối ưu';
    savePerf({ sig: hw.sig, tier: guess, resScale: +resScale.toFixed(2) });
  };
  const judge = (dt, now) => {
    if (dt > 1 && dt < 250) fpsNow = fpsNow * 0.9 + (1000 / dt) * 0.1;
    if (settings.get('quality') >= 0 || Number(settings.get('res') ?? 0) !== 0) return;
    if (!skinsDone || document.hidden || (menu.name && menu.name !== 'main')) return;
    if (dt <= 1 || dt > 250 || now < coolUntil || ++warm < 24) return;

    dtBuf.push(dt);
    if (dtBuf.length < 45) return;
    const sorted = [...dtBuf].sort((a, b) => a - b);
    const mean = dtBuf.reduce((a, b) => a + b, 0) / dtBuf.length;
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    dtBuf.length = 0;

    const fps = 1000 / mean;
    const card = game.gpu_ms();
    const apply = (nextTier, nextScale) => {
      const tierChanged = nextTier !== guess;
      guess = nextTier;
      resScale = Math.max(0.76, Math.min(1.15, +nextScale.toFixed(2)));
      warm = 0;
      game.resize(...fit());
      if (tierChanged) game.option('quality', guess);
      persistCal();
    };

    // Ha em theo thu tu: giam resScale nhe truoc -> chi ha tier khi that su nang (tranh mo dot ngot)
    if (fps < 46 || (fps < 50 && p90 > 27)) {
      upStreak = 0;
      downs++;
      coolUntil = now + 5500;
      if (resScale > 0.80) {
        apply(guess, Math.max(0.76, resScale - 0.10));
      } else if (guess > 0) {
        apply(guess - 1, 0.96);
      }
      return;
    }

    // Tu dong day len sac net hon neu may du 56-60 FPS on dinh (ho tro may bi an ten GPU)
    const smooth = fps >= 56 && p90 < 21.5 && (card === 0 || card < 13.5);
    if (smooth) {
      upStreak++;
      if (upStreak >= 3) {
        const allowMore = upMoves < 4 && (downs === 0 || upMoves < 2);
        const nativeDpr = Math.min(devicePixelRatio || 1, hw.mobile ? 3.0 : 2.25);
        if (allowMore && resScale < 1.0) {
          upMoves++; upStreak = 0; coolUntil = now + 8000;
          apply(guess, Math.min(1.0, resScale + 0.08));
        } else if (allowMore && guess < hw.maxTier) {
          upMoves++; upStreak = 0; coolUntil = now + 9000;
          apply(guess + 1, 0.92);
        } else if (allowMore && curDpr < nativeDpr - 0.08 && resScale < 1.12) {
          upMoves++; upStreak = 0; coolUntil = now + 9000;
          apply(guess, Math.min(1.12, resScale + 0.06));
        } else if (calState !== 'Đã tối ưu') {
          persistCal();
        }
      }
    } else {
      upStreak = 0;
      if (fps >= 52 && calState !== 'Đã tối ưu') persistCal();
    }
  };

  const tick = (now) => {
    steer();
    game.frame(now);
    attend();
    steps.look(game);
    const h = game.hud(now);
    if (h) {
      const d = JSON.parse(h);
      if (st.game) {
        hud.update(d);
        steps.watch(hud.d);
        if (d.state) outcome(d.state);
      }
    }
    if (st.game) hud.frame(now);
    if (!fpsBadge.hidden && now - fpsUiAt > 350) {
      fpsUiAt = now;
      const g = game.gpu_ms();
      fpsBadge.textContent = `${Math.round(fpsNow)} FPS${g > 0 ? ` · ${g.toFixed(1)}ms` : ''} · ${QNAMES[auto()]} ${curDpr.toFixed(2)}×`;
    }
    const q = game.cues();
    if (q && (st.game || menu.name === 'main')) for (const [k, g, p] of JSON.parse(q)) audio.play(k, st.game ? g : g * 0.35, p);
    if (beat++ % 20 === 0) tones();
  };
  const tones = () => {
    const s = hud.d.state;
    audio.mood(!st.game ? 'menu' : (s.war ?? 0) > 0.45 ? 'war' : (s.war ?? 0) < 0.15 || audio.tune?.mood !== 'war' ? 'peace' : 'war');
    const sky = settings.get('mood'), rain = sky === 5 ? 1 : 0;
    const night = sky < 2 ? 0 : sky === 3 ? 1 : 0.3;
    const lastRace = Math.min(...(st.over ? [] : s.races ?? []).map((r) => r.left));
    if (st.game && lastRace <= 10 && lastRace !== lastBeat) sound('countdown');
    lastBeat = lastRace;
    audio.nature({ amb_fire: st.game ? game.blaze() : 0, amb_rain: rain * 0.9, amb_day: (1 - night) * 0.9 * (1 - rain * 0.8), amb_dusk: (night * 0.9 + (sky === 1 ? 0.4 : 0)) * (1 - rain), amb_water: st.game ? game.near_water() : 0 });
  };
  const outcome = (s) => {
    if (st.over || (s.winner == null && s.alive)) return;
    st.over = true;
    lastMatch.clear();
    sound(s.won || s.watch ? 'victory' : 'defeat');
    setTimeout(() => { if (st.game && !menu.name) menu.show('end'); }, 3500);
  };
  const loop = (now) => {
    if (broken) return;
    requestAnimationFrame(loop);
    // Giam tai GPU khi dang mo bang Cai dat / Cam nang / Tam dung (offline)
    if (menu.name && menu.name !== 'main' && (!st.game || !st.online)) {
      if (now - last < 66) return;
      last = now;
      try { tick(now); } catch (e) { console.error(e); }
      return;
    }
    if (last) judge(now - last, now);
    last = now;
    try { tick(now); } catch (e) {
      broken = true;
      console.error(e);
      fail('Đã xảy ra sự cố khi chạy trò chơi.', 'Hãy tải lại trang. Bản lưu gần nhất vẫn an toàn.');
    }
  };
  try {
    const timer = new Worker(new URL('ticker.js', import.meta.url));
    timer.onmessage = () => {
      const now = performance.now();
      if (broken || now - last < 200) return;
      game.pump(now);
      attend();
    };
  } catch { /* khong chan khoi dong neu trinh duyet han che Worker */ }
  setInterval(() => {
    if (st.game && !st.online && !st.over && !document.hidden && performance.now() - st.saved > 180_000 && !hud.d.state.paused) {
      st.saved = performance.now();
      const n = (settings.get('auto') ?? 0) % 3;
      settings.set('auto', n + 1);
      save('Tự động lưu', `auto${n}`);
    }
  }, 5000);
  addEventListener('beforeunload', (e) => { if (st.game && !st.over && st.online) e.preventDefault(); });

  // ---------------------------------------------------------- go

  stage = 'hoàn tất nạp dữ liệu';
  await Promise.all([ready, game.awake()]);
  progress(0.92, 'Đang tải… 92%');
  await Promise.race([all, new Promise((r) => setTimeout(r, hw.mobile ? 900 : 1800))]);
  progress(1, 'Đang tải… 100%');
  veilDone = true;
  stage = 'mở sảnh chính';
  if (!query.has('still')) await curtain();
  menu.show('main');
  requestAnimationFrame(loop);
  setTimeout(() => { veil.classList.add('gone'); setTimeout(() => (veil.hidden = true), 900); }, 250);

  const invited = () => {
    const code = /^#([A-Za-z]{4})$/.exec(location.hash)?.[1], invitation = /^#(INSTAR-[\w-]+)$/.exec(location.hash)?.[1];
    if (!code && !invitation) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (st.game) return;
    if (code) menu.join(code.toUpperCase()); else menu.show('online', { invitation });
  };
  invited();
  addEventListener('hashchange', invited);
  all.then((missing) => {
    if (missing.length) console.info('Not there yet:', missing.join(', '));
    skinsDone = true;
    coolUntil = Math.max(coolUntil, performance.now() + 2500);
    warm = 0;
    dtBuf.length = 0;
    window.loaded = true;
    window.missing = missing;
  });

  if (query.has('dev')) {
    let clock = performance.now();
    const step = (n = 1, ms = 16.7) => { for (let i = 0; i < n; i++) { clock = Math.max(clock + ms, 0); last = clock; tick(clock); } return game.stats(); };
    const go = (x, y, z, n = 30) => { game.look_now(x, y, z); return step(n); };
    const parade = () => { game.parade(); step(2); hud.root.hidden = true; };
    Object.assign(window, { game, hud, menu, wire, audio, st, hw, step, go, parade, recalibrate });
  }
}
boot().catch((e) => { console.error(e); fail('Lỗi khi khởi động trò chơi.', `[${stage}] ${String(e?.message ?? e)}`); });