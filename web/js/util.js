// Small helpers for building and finding elements.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** el('button.big', { onclick }, 'text', child, [more]) */
export function el(spec, props = {}, ...kids) {
  const [tag, ...classes] = spec.split('.');
  const e = document.createElement(tag || 'div');
  if (classes.length) e.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'html') e.innerHTML = v;
    else if (k === 'data') Object.assign(e.dataset, v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x);
    else if (k in e && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  add(e, kids);
  return e;
}
function add(e, kids) {
  for (const k of kids) {
    if (Array.isArray(k)) add(e, k);
    else if (k != null && k !== false) e.append(k);
  }
}

export const clock = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, t = String(Math.floor(s % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${t}` : `${m}:${t}`;
};
export const mods = (e) => (e.shiftKey ? 1 : 0) | (e.ctrlKey || e.metaKey ? 2 : 0) | (e.altKey ? 4 : 0);
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const roman = (n) => ['I', 'II', 'III', 'IV'][n] ?? String(n + 1);
