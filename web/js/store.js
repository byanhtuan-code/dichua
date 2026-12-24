// Settings live in localStorage, saved matches in IndexedDB.

import { hex, pick } from './util.js';

const FIRST = ['Rêu', 'Gai', 'Sương', 'Vỏ', 'Nhựa', 'Dương', 'Mờ', 'Cỏ', 'Lách', 'Tầm', 'Sồi', 'Mắt'];
const LAST = ['Xanh', 'Đen', 'Vàng', 'Sắt', 'Gió', 'Bóng', 'Kim', 'Ngà', 'Đỏ', 'Sáng'];

const defaults = {
  name: '', quality: -1, res: 0, textures: -1, mood: 0, spiders: true, bars: false, fps: false, scale: 1,
  edge: true, pace: 1, sound: 0.8, music: 0.5, nature: 0.7, stun: true, ice: '', meet: '', first: true, chat: 'all', pointer: 'amber', pointersize: 1,
};

let data;
try { data = { ...defaults, ...JSON.parse(localStorage.getItem('instar.settings') || '{}') }; } catch { data = { ...defaults }; }
if (!data.autoV2) { data.autoV2 = 1; if (data.textures === 0) data.textures = -1; try { localStorage.setItem('instar.settings', JSON.stringify(data)); } catch {} }

const heard = [];
export const settings = {
  get: (k) => data[k],
  set(k, v) {
    data[k] = v;
    try { localStorage.setItem('instar.settings', JSON.stringify(data)); } catch { /* private window */ }
    heard.forEach((f) => f(k, v));
  },
  watch: (f) => heard.push(f),
};
if (!data.name) settings.set('name', pick(FIRST) + ' ' + pick(LAST));

/** Proves to a room that we are the same player after a reload. One per tab. */
export function secret() {
  let s;
  try { s = sessionStorage.getItem('instar.secret'); } catch { /* blocked */ }
  if (!s) {
    s = hex(8);
    try { sessionStorage.setItem('instar.secret', s); } catch { /* blocked */ }
  }
  return s;
}
/** Online matches this browser has been in lately: { secret, code, at }, the latest first. */
const seats = {
  all() { try { return JSON.parse(localStorage.getItem('instar.seats') ?? '[]').filter((m) => Date.now() - m.at < 3 * 3600e3); } catch { return []; } },
  keep(m) { try { localStorage.setItem('instar.seats', JSON.stringify([...(m.code ? [m] : []), ...this.all().filter((x) => x.secret !== m.secret)].slice(0, 8))); } catch { /* blocked */ } },
};

/** The online match this tab was in, if it may still be running. */
export const lastMatch = {
  get() { try { const m = JSON.parse(sessionStorage.getItem('instar.match')); return m && Date.now() - m.at < 3 * 3600e3 ? m : null; } catch { return null; } },
  set(code) {
    const at = Date.now();
    try { sessionStorage.setItem('instar.match', JSON.stringify({ code, at })); } catch { /* blocked */ }
    seats.keep({ secret: secret(), code, at });
  },
  clear() {
    try { sessionStorage.removeItem('instar.match'); } catch { /* blocked */ }
    seats.keep({ secret: secret() });
  },
};

/** Be this player for as long as the tab lives. False if another tab is. */
const hold = (s, wait) => new Promise((ok) => {
  if (!navigator.locks) return ok(true);
  navigator.locks.request(`instar.${s}`, wait ? { signal: AbortSignal.timeout(wait) } : { ifAvailable: true }, (l) => { ok(!!l); return l ? new Promise(() => {}) : null; }).catch(() => ok(false));
});
/**
 * Settle who this tab is, once at the start. A reloaded tab stays who it was, a copied tab
 * becomes someone new, and a new tab takes over the seat of one that was closed in a match.
 */
export async function identify() {
  try {
    const mine = sessionStorage.getItem('instar.secret');
    // After a reload it may take a moment until the old page has let go.
    if (mine && await hold(mine, 1200)) return;
    sessionStorage.removeItem('instar.secret');
    sessionStorage.removeItem('instar.match');
    for (const m of seats.all()) {
      if (!(await hold(m.secret))) continue;
      sessionStorage.setItem('instar.secret', m.secret);
      sessionStorage.setItem('instar.match', JSON.stringify({ code: m.code, at: m.at }));
      return;
    }
  } catch { /* storage is blocked */ }
  hold(secret());
}

let dbp;
const open = () => (dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('instar', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('saves', { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
}));
const run = async (mode, f) => {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction('saves', mode), q = f(t.objectStore('saves'));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => no(t.error);
  });
};
export const saves = {
  /** Newest first, without the bulky state. */
  async list() {
    try { return (await run('readonly', (s) => s.getAll())).map(({ data: _, ...m }) => m).sort((a, b) => b.at - a.at); } catch { return []; }
  },
  get: (id) => run('readonly', (s) => s.get(id)),
  put: (entry) => run('readwrite', (s) => s.put(entry)),
  drop: (id) => run('readwrite', (s) => s.delete(id)),
};
