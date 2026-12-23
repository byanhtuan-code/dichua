// The match in hindsight: one measure over time, one line per colony.
// Player colours are fixed by the game and not all safe for colour-blind
// eyes, so every line also has its own dash and its name at the end.

import { el, clock } from './util.js';

const DASH = ['', '7 4', '2 4', '12 4', '8 3 2 3', '4 3', '14 3 3 3', '1 5'];
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
const nice = (max) => { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => max / s <= 4.2) ?? p * 10; };

/** series: [{name, color, me, values}], step: seconds between values */
export function lines(series, step, label) {
  const W = 860, H = 320, L = 52, R = 150, T = 16, B = 30;
  const n = Math.max(2, ...series.map((s) => s.values.length));
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const tick = Math.max(1, nice(max)), top = Math.ceil(max / tick) * tick;
  const x = (i) => L + (i / (n - 1)) * (W - L - R), y = (v) => H - B - (v / top) * (H - T - B);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `${label} theo thời gian` });
  for (let v = 0; v <= top; v += tick) {
    root.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v ? 'grid' : 'grid base' }), svg('text', { x: L - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(v)));
  }
  const span = (n - 1) * step, every = [60, 120, 300, 600, 900, 1200, 1800, 3600].find((s) => span / s <= 7) ?? 7200;
  for (let t = every; t <= span; t += every) root.append(svg('text', { x: x(t / step), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, clock(t)));
  // Our own line last, on top.
  const order = [...series].sort((a, b) => a.me - b.me);
  for (const s of order) {
    const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
    root.append(svg('path', { d, class: s.me ? 'line me' : 'line', stroke: s.color, 'stroke-dasharray': s.me ? '' : DASH[series.indexOf(s) % 8] }));
  }
  // Names at the ends, pushed apart where lines finish close together.
  const ends = series.map((s) => ({ s, at: x(s.values.length - 1), y: y(s.values.at(-1) ?? 0) })).sort((a, b) => a.y - b.y);
  let last = -1e9;
  for (const e of ends) { e.ly = Math.max(e.y, last + 17); last = e.ly; }
  const over = Math.max(0, last - (H - B));
  for (let i = ends.length - 1, lim = H - B; over && i >= 0; i--) { ends[i].ly = Math.min(ends[i].ly, lim); lim = ends[i].ly - 17; }
  for (const e of ends) {
    root.append(svg('path', { d: `M${e.at} ${e.y}L${W - R + 10} ${e.ly}h10`, class: 'lead', stroke: e.s.color }), svg('text', { x: W - R + 25, y: e.ly + 4, class: e.s.me ? 'name me' : 'name' }, e.s.name));
  }
  const hair = svg('line', { y1: T, y2: H - B, class: 'hair', visibility: 'hidden' });
  const hit = svg('rect', { x: L, y: 0, width: W - L - R, height: H, fill: 'transparent' });
  root.append(hair, hit);
  const tip = el('div.charttip.plate', { hidden: true });
  const box = el('div.chartbox', { tabIndex: 0 }, root, tip);
  let cur = n - 1;
  const show = (i) => {
    cur = Math.min(n - 1, Math.max(0, i));
    hair.setAttribute('x1', x(cur)); hair.setAttribute('x2', x(cur)); hair.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.replaceChildren(el('p', {}, clock(cur * step)), ...[...series].map((s) => ({ s, v: s.values[cur] })).filter((r) => r.v != null).sort((a, b) => b.v - a.v)
      .map(({ s, v }) => el('div', {}, svg('svg', { viewBox: '0 0 18 4', width: 18, height: 4 }, svg('path', { d: 'M0 2h18', stroke: s.color, 'stroke-width': 3, 'stroke-dasharray': s.me ? '' : DASH[series.indexOf(s) % 8] })), el('b', {}, v), el('span', {}, s.name))));
    const f = x(cur) / W;
    tip.style.left = f > 0.55 ? '' : `${f * 100 + 2}%`;
    tip.style.right = f > 0.55 ? `${(1 - f) * 100 + 2}%` : '';
  };
  const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); };
  hit.addEventListener('pointermove', (e) => { const b = hit.getBoundingClientRect(); show(Math.round(((e.clientX - b.left) / b.width) * (n - 1))); });
  hit.addEventListener('pointerleave', hide);
  box.addEventListener('blur', hide);
  box.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(cur + d); } });
  return box;
}
