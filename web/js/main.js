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
    const isAndroid = /Android/i.test(ua);
    const mobile = isIOS || isAndroid || matchMedia('(pointer: coarse)').matches || /Mobi/i.test(ua);
    const cores = navigator.hardwareConcurrency || 4;
    const ram = navigator.deviceMemory ?? null;
    let info = {}, isSoftware = false;
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      isSoftware = !!adapter?.isFallbackAdapter;
      info = adapter?.info ?? (await adapter?.requestAdapterInfo?.().catch(() => null)) ?? {};
    } catch { /* fallback */ }

    const raw = [info.vendor, info.device, info.description, info.architecture].filter(Boolean).join(' ').trim();
    const s = raw.toLowerCase().replace(/\(tm\)|\(r\)|®|™/g, ' ').replace(/\s+/g, ' ');
    isSoftware ||= /swiftshader|llvmpipe|basic render|software|lavapipe/.test(s);

    const pcStrong = /rtx\s*(20|30|40|50|60)|rx\s*(6[6-9]|7[6-9]|8[0-9]|9[0-9])|radeon\s*pro|apple\s*m[1-9]|gtx\s*(10[78]|166)|arc\s*a7|b580/.test(s);
    const pcMid = /gtx|rtx|rx\s*[4567]|radeon|geforce|arc\s*a[35]|iris\s*xe/.test(s);
    const pcWeak = /uhd|hd\s*graphics|vega\s*[368]/.test(s);

    const androidHigh = /adreno\s*(7[4-9]\d|8\d\d|9\d\d)|immortalis|mali-g(72\d|9\d\d)|xclipse\s*(9[4-9]\d)/.test(s);
    const androidMid = /adreno\s*(6[5-9]\d|7[1-3]\d)|mali-g(61[05]|62\d|71\d|7[7-9])|xclipse\s*(920|5[3-9]\d)/.test(s);
    const androidWeak = /adreno\s*([345]\d\d|6[0-4]\d)|mali-g(5\d|68)|mali-t|powervr/.test(s);

    let tier = 1;
    if (isSoftware) {
      tier = 0;
    } else if (isIOS) {
      const highIOS = (devicePixelRatio || 1) >= 3 || Math.max(screen.width, screen.height) >= 840;
      tier = highIOS ? 2 : 1;
    } else if (isAndroid) {
      if (androidHigh && (ram === null || ram >= 8)) tier = 2;
      else if (androidMid || (!androidWeak && ram !== null && ram >= 8 && cores >= 8)) tier = 1;
      else tier = 0;
    } else if (pcStrong && (ram === null || ram >= 8)) {
      tier = 2;
    } else if ((ram !== null && ram <= 4) || cores <= 4 || (pcWeak && !pcMid)) {
      tier = 0;
    }

    const baseDpr = [mobile ? 1.0 : 1.05, mobile ? 1.15 : 1.25, mobile ? 1.35 : 1.45, mobile ? 1.5 : 1.75][tier];
    const maxTexture = (mobile || tier <= 1) ? 512 : 1024;
    const maxTier = mobile ? 2 : 3;
    const gpuName = raw ? raw.slice(0, 38) : (isIOS ? 'Apple GPU (iOS)' : isAndroid ? 'GPU Android' : 'GPU tích hợp');
    return { tier, maxTier, baseDpr, maxTexture, mobile, isIOS, isAndroid, gpuName, cores, ram, isSoftware };
  } catch {
    return { tier: 1, maxTier: 2, baseDpr: 1.3, maxTexture: 512, mobile: true, isIOS: false, isAndroid: false, gpuName: 'GPU mặc định', cores: 4, ram: null, isSoftware: false };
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

  let guess = hw.tier, resScale = 1.0, fpsNow = 60;
  const QNAMES = ['Thấp', 'Trung bình', 'Cao', 'Tối đa'];
  const auto = () => (settings.get('quality') < 0 ? guess : settings.get('quality'));
  const dprCaps = hw.mobile ? [0.95, 1.1, 1.25, 1.4] : [1.0, 1.15, 1.3, 1.55];
  const size = () => {
    const cap = dprCaps[auto()] ?? hw.baseDpr;
    const dpr = Math.max(0.65, Math.min(devicePixelRatio || 1, cap) * resScale);
    return [Math.max(1, Math.round(innerWidth * dpr)), Math.max(1, Math.round(innerHeight * dpr)), innerWidth, innerHeight];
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

  const now0 = { game: false, online: false, over: false, winner: null, saved: 0, lesson: false };
  const st = { ...now0 };
  const audio = new Audio();
  const wire = new Wire(game);
  const sound = (k) => audio.play(k, 0.7);
  const hooks = {
    sound,
    hw: () => settings.get('quality') < 0
      ? `Tự chọn (ưu tiên nét): ${QNAMES[auto()]} (${Math.round(resScale * 100)}% độ phân giải · ${Math.round(fpsNow)} FPS) — ${hw.gpuName}`
      : `Thiết bị: ${hw.gpuName} (${Math.round(fpsNow)} FPS)`,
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
    if (k === 'quality') { resScale = 1.0; game.resize(...fit()); game.option('quality', auto()); }
    else if (['mood', 'spiders', 'bars'].includes(k)) game.option(k, +v);
    else if (k === 'scale') scale();
    else if (k === 'pointer' || k === 'pointersize') points();
    else if (k === 'fps') { fpsBadge.hidden = !v; document.body.classList.toggle('show-fps', !!v); if (v) fpsUiAt = 0; }
  });
  let resizeT = 0;
  addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => game.resize(...fit()), 120); });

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

  // ---------------------------------------------------------- time & adaptive FPS

  let last = 0, slow = 0, frames = 0, warm = 0, downs = 0, upStreak = 0, coolUntil = 0, beat = 0, lastBeat = 0, broken = false;
  const judge = (dt, now) => {
    if (dt > 0 && dt < 250) fpsNow = fpsNow * 0.92 + (1000 / dt) * 0.08;
    if (settings.get('quality') >= 0 || dt > 250 || now < coolUntil || ++warm < 20) return;
    slow += dt; frames++;
    if (frames < 30) return;
    const mean = slow / frames, card = game.gpu_ms();
    slow = frames = 0;
    const turn = (to) => { guess = to; warm = 0; game.resize(...fit()); game.option('quality', guess); };

    if (mean > 24 || (card > 14 && mean > 20)) {
      upStreak = 0; downs++; coolUntil = now + 3000;
      if (guess > 0) turn(guess - 1);
      else if (resScale > 0.72) { resScale = Math.max(0.72, +(resScale - 0.08).toFixed(2)); game.resize(...fit()); warm = 0; }
    } else if (mean < 17.5 && (card === 0 || card < 7.5)) {
      upStreak++;
      if (resScale < 1.0 && upStreak >= 2) {
        resScale = Math.min(1.0, +(resScale + 0.07).toFixed(2)); game.resize(...fit()); upStreak = 0; coolUntil = now + 5000;
      } else if (guess < hw.maxTier && downs < 2 && upStreak >= 3) {
        turn(guess + 1); upStreak = 0; coolUntil = now + 6000;
      }
    } else {
      upStreak = 0;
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
      fpsBadge.textContent = `${Math.round(fpsNow)} FPS${g > 0 ? ` · ${g.toFixed(1)}ms` : ''} · ${QNAMES[auto()]}`;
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
    if (menu.name && menu.name !== 'main' && !st.game) {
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
  await Promise.race([all, new Promise((r) => setTimeout(r, hw.mobile ? 800 : 1800))]);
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
  all.then((missing) => { if (missing.length) console.info('Not there yet:', missing.join(', ')); window.loaded = true; window.missing = missing; });

  if (query.has('dev')) {
    let clock = performance.now();
    const step = (n = 1, ms = 16.7) => { for (let i = 0; i < n; i++) { clock = Math.max(clock + ms, 0); last = clock; tick(clock); } return game.stats(); };
    const go = (x, y, z, n = 30) => { game.look_now(x, y, z); return step(n); };
    const parade = () => { game.parade(); step(2); hud.root.hidden = true; };
    Object.assign(window, { game, hud, menu, wire, audio, st, hw, step, go, parade });
  }
}
boot().catch((e) => { console.error(e); fail('Lỗi khi khởi động trò chơi.', `[${stage}] ${String(e?.message ?? e)}`); });