// Effects, ambience and music. Everything is decoded on first use.

import { settings } from './store.js';
import { clamp } from './util.js';

const DIR = 'assets/audio/';
const QUIET = [18, 40];

export class Audio {
  constructor() {
    this.ready = false;
    this.buf = new Map();
    this.live = new Map();
    this.loops = new Map();
    this.want = {};
    this.last = {};
  }
  async load() {
    try { this.manifest = await (await fetch(DIR + 'manifest.json')).json(); } catch { this.manifest = { sfx: {}, loops: {}, music: {} }; }
    this.gate();
  }
  /** Browsers allow sound only after the first gesture. */
  gate() {
    const start = () => {
      if (!this.ctx) this.open();
      this.ctx.resume();
      if (this.ctx.state === 'running') for (const t of ['pointerdown', 'keydown']) removeEventListener(t, start, true);
    };
    for (const t of ['pointerdown', 'keydown']) addEventListener(t, start, true);
  }
  open() {
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    const out = c.createDynamicsCompressor();
    Object.assign(out.threshold, { value: -10 });
    out.ratio.value = 5; out.attack.value = 0.004; out.release.value = 0.18;
    out.connect(c.destination);
    const all = c.createGain();
    all.gain.value = 1.6;
    all.connect(out);
    this.bus = {};
    for (const k of ['sound', 'music', 'nature']) { this.bus[k] = c.createGain(); this.bus[k].gain.value = settings.get(k) ** 1.6; this.bus[k].connect(all); }
    settings.watch((k, v) => this.bus[k]?.gain.setTargetAtTime(v ** 1.6, c.currentTime, 0.05));
    this.ready = true;
    // The common ones first, so that nothing is late.
    const early = ['click', 'hover', 'sel_worker', 'ack_worker', 'bite', 'clash', 'place', 'error'];
    for (const k of [...early, ...Object.keys(this.manifest.sfx)]) for (const f of this.manifest.sfx[k]?.files ?? []) this.fetch(f);
  }
  fetch(file) {
    let b = this.buf.get(file);
    if (!b) {
      b = { data: null };
      b.job = fetch(DIR + file).then((r) => { if (!r.ok) throw r.status; return r.arrayBuffer(); }).then((a) => this.ctx.decodeAudioData(a)).then((d) => (b.data = d)).catch(() => null);
      this.buf.set(file, b);
    }
    return b;
  }

  play(key, gain = 1, pan = 0) {
    if (!this.ready || document.hidden) return;
    const s = this.manifest.sfx[key];
    if (!s?.files.length) return;
    const c = this.ctx, now = c.currentTime;
    const live = (this.live.get(key) ?? []).filter((t) => t > now);
    // Many at once would only be louder noise.
    if (live.length >= (s.max ?? 4) || now - (this.last[key] ?? -1) < 0.035) return;
    let n = Math.floor(Math.random() * s.files.length);
    if (s.files.length > 1 && n === s.prev) n = (n + 1) % s.files.length;
    s.prev = n;
    const data = this.fetch(s.files[n]).data;
    if (!data) return;
    const src = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
    src.buffer = data;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * (s.pitch ?? 0);
    g.gain.value = (s.gain ?? 1) * gain * (0.88 + Math.random() * 0.24);
    p.pan.value = clamp(pan, -1, 1);
    src.connect(g).connect(p).connect(this.bus.sound);
    src.start();
    live.push(now + data.duration);
    this.live.set(key, live);
    this.last[key] = now;
  }

  /** Wanted ambience: { amb_day: 0.8, amb_water: 0.2 } */
  nature(want) {
    if (!this.ready) return;
    const c = this.ctx;
    for (const k of new Set([...this.loops.keys(), ...Object.keys(want)])) {
      const level = want[k] ?? 0;
      let l = this.loops.get(k);
      if (!l && level > 0 && this.manifest.loops[k]) {
        const m = this.manifest.loops[k], data = this.fetch(m.file ?? m.files[0]).data;
        if (!data) continue;
        const src = c.createBufferSource(), g = c.createGain();
        src.buffer = data; src.loop = true; g.gain.value = 0;
        src.connect(g).connect(this.bus.nature); src.start(0, Math.random() * data.duration);
        l = { g, src, base: m.gain ?? 1, level: -1 };
        this.loops.set(k, l);
      }
      if (l && Math.abs(l.level - level) > 0.01) { l.level = level; l.g.gain.setTargetAtTime(level * l.base, c.currentTime, 0.9); }
    }
  }

  /** 'menu', 'peace', 'war' or null for silence. Call now and then. */
  mood(mood) {
    if (!this.ready) return;
    const c = this.ctx, now = c.currentTime;
    const war = mood === 'war';
    if (this.tune && this.tune.mood !== mood) {
      // Peaceful pieces wait under the drums and return where they were.
      if (war && this.tune.mood === 'peace') { this.under = this.tune; this.fade(this.tune, 0.0, 1.2); this.tune = null; }
      else if (this.tune.mood === 'war' && mood === 'peace' && this.under && this.under.end > now) { this.stop(this.tune, 4); this.tune = this.under; this.under = null; this.fade(this.tune, 1, 3); }
      else { this.stop(this.tune, mood ? 2.5 : 1.2); this.tune = null; if (this.under) { this.stop(this.under, 1); this.under = null; } this.rest = now + 1; }
    }
    if (this.tune && this.tune.end < now) { this.tune = null; this.rest = now + QUIET[0] + Math.random() * (QUIET[1] - QUIET[0]); }
    if (!mood || this.tune || now < (this.rest ?? 0)) return;
    const all = Object.entries(this.manifest.music).filter(([, m]) => m.mood === mood);
    if (!all.length) return;
    const fresh = all.filter(([k]) => k !== this.prev);
    const [key, m] = (fresh.length ? fresh : all)[Math.floor(Math.random() * (fresh.length || all.length))];
    const b = this.fetch(m.file);
    if (!b.data) return;
    this.prev = key;
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = b.data; src.loop = !!m.loop;
    g.gain.value = 0; g.gain.setTargetAtTime(m.gain ?? 1, now, war ? 0.5 : 0.08);
    src.connect(g).connect(this.bus.music); src.start();
    this.tune = { mood, src, g, title: m.title, base: m.gain ?? 1, end: m.loop ? Infinity : now + b.data.duration };
    // Music is large; keep only the current piece decoded.
    for (const [, o] of all) if (o.file !== m.file) this.buf.delete(o.file);
  }
  fade(t, to, sec) { t.g.gain.cancelScheduledValues(this.ctx.currentTime); t.g.gain.setTargetAtTime(to * t.base, this.ctx.currentTime, sec / 3); }
  stop(t, sec) { this.fade(t, 0, sec); try { t.src.stop(this.ctx.currentTime + sec * 1.6); } catch { /* already over */ } }
}
