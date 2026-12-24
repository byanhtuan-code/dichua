// Line glyphs drawn here, and portraits from the rendered atlas.

import { el } from './util.js';

const G = {
  // orders
  back: 'M20 12H5M11 6l-6 6 6 6',
  economy: 'M5 19C4 10 10 4 20 4c0 10-6 16-15 15zM5 19l9-9M9.5 14.5V10M12 12h4.2',
  military: 'M12 3l7 3v6c0 5-3 7.5-7 9-4-1.5-7-4-7-9V6zM8.5 9c0 4 1.5 6 3.5 7 2-1 3.5-3 3.5-7',
  repair: 'M4 20l8-8M9.5 7.500l4-4 7 7-4 4zM11.5 5.500l7 7',
  enter: 'M4 21c0-7 4-11 8-11s8 4 8 11zM12 3v12M8.5 11.500L12 15l3.5-3.5',
  eject: 'M4 21c0-7 4-11 8-11s8 4 8 11zM12 17V3M8.5 6.500L12 3l3.5 3.5',
  deliver: 'M12 3v10M8 9l4 4 4-4M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3',
  stop: 'M8.5 3.500h7l5 5v7l-5 5h-7l-5-5v-7zM8.5 12h7',
  delete: 'M6 6l12 12M18 6L6 18',
  amove: 'M3 12h12M11 7.500l4.5 4.500L11 16.500M19 4c-1.5 5-1.5 11 0 16',
  patrol: 'M4 9h14l-3.5-3.500M20 15H6l3.5 3.5',
  guard: 'M12 3l7 3v6c0 5-3 7.5-7 9-4-1.5-7-4-7-9V6zM12 8v4M12 15.500v.1',
  aground: 'M12 2.500v5M12 16.500v5M2.5 12h5M16.5 12h5M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  sway: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.8 16.200a6 6 0 0 1 0-8.400M16.2 7.800a6 6 0 0 1 0 8.400M4.9 19.100a10 10 0 0 1 0-14.200M19.1 4.900a10 10 0 0 1 0 14.2',
  mend: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8',
  drop: 'M12 3v12M7 10l5 5 5-5M5 20h14',
  aggressive: 'M7 3C3 8 4 15 11 20M17 3c4 5 3 12-4 17M5 9.500l3.5 1M19 9.500l-3.5 1M7 14l3 .3M17 14l-3 .3',
  defensive: 'M12 3l7 3v6c0 5-3 7.5-7 9-4-1.5-7-4-7-9V6zM12 3v18',
  standground: 'M12 3v10M7 8h10M5 20l7-7 7 7M3 20h18',
  passive: 'M4 7c5-3 11-3 16 0-1 7-4 11-8 13-4-2-7-6-8-13zM12 5v15',
  line: 'M5 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM19 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  box: 'M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM16 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM16 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  loose: 'M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM11 11a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2.500H4zM10 21.500h4M12 5V2.5',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.500v2',
  rally: 'M6 21V3.500M6 4.500c4-2 7 2 12 0v8.500c-5 2-8-2-12 0',
  // facts and study badges
  attack: 'M7 3C3 8 4 15 11 20M17 3c4 5 3 12-4 17M5 9.500l3.5 1M19 9.500l-3.5 1M7 14l3 .3M17 14l-3 .3',
  armor: 'M12 6c-5 0-7 3.5-7 7.500S8 21.5 12 21.500s7-4 7-8S17 6 12 6zM12 6v15.500M8.5 6.500C8.5 4 10 2.5 12 2.500S15.5 4 15.5 6.5',
  range: 'M4 20C5 11 11 5 20 4M14 3.500l6 .5-.5 6M4 20h3',
  speed: 'M3 8h8M3 12h12M3 16h6M14.5 7l5 5-5 5',
  load: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11zM9.5 14.500a2.6 2.6 0 0 0 2.5 2.5',
  kills: 'M7 6c-3 3-3 9 0 12l2 2.500h6L17 18c3-3 3-9 0-12-3-3-7-3-10 0zM8.5 11l2.5 2.500M11 11l-2.5 2.500M13 11l2.5 2.500M15.5 11L13 13.5',
  glow: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.500V5M12 19v2.500M2.5 12H5M19 12h2.500M5.3 5.300L7 7M17 17l1.7 1.700M18.7 5.300L17 7M7 17l-1.7 1.7',
  pop: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  heart: 'M12 21L4 11.5 7.5 5h9L20 11.500zM4 11.500h16M9 11.500l3 9.5 3-9.500L12 5z',
  hp: 'M12 20.500S4.5 16 4.5 10A4 4 0 0 1 12 8a4 4 0 0 1 7.5 2c0 6-7.5 10.5-7.5 10.500z',
  reload: 'M19 12a7 7 0 1 1-2.3-5.200M17.5 2.800v4.400h-4.4',
  eye: 'M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  more: 'M12 5v14M5 12h14',
  up: 'M6 12.500l6-6 6 6M6 18.500l6-6 6 6',
  age: 'M12 2.500c5.5 4.5 5.5 14.5 0 19-5.5-4.5-5.5-14.5 0-19zM8.2 8.500c2 1 5.6 1 7.6 0M7.9 13c2 1 6.2 1 8.2 0M9 17.300c1.7.6 4.3.6 6 0',
  // page
  menu: 'M4 7h16M4 12h16M4 17h16',
  idle: 'M5 4h7l-7 7h7M14 12h5.500L14 18h5.5',
  army: 'M7 3C3 8 4 15 11 20M17 3c4 5 3 12-4 17',
  home: 'M3 20c1-8 5-14 9-14s8 6 9 14zM10 20v-4a2 2 0 0 1 4 0v4',
  ping: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  chat: 'M4 5h16v11H10l-4 4v-4H4z',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4.500l12 7.5-12 7.500z',
  fast: 'M4 5.500l8 6.5-8 6.500zM13 5.500l8 6.5-8 6.500z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2.5',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  dice: 'M12 2.500l8.5 4.800v9.400L12 21.500l-8.5-4.800V7.300zM12 12v9M12 12L4 7.500M12 12l8-4.5',
  check: 'M4.5 12.500l5 5 10-11',
  crown: 'M4 18h16l1-10-5 4-4-7-4 7-5-4z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2.500v3M12 18.500v3M2.5 12h3M18.5 12h3M5.3 5.300l2.1 2.100M16.6 16.600l2.1 2.100M18.7 5.300l-2.1 2.100M7.4 16.600l-2.1 2.1',
  book: 'M12 6c-2-2-5-2.5-8-2v14c3-.5 6 0 8 2 2-2 5-2.5 8-2V4c-3-.5-6 0-8 2zM12 6v14',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 7 7 6 7.5 4S11 3.5 12 7c1-3.5 4-5 4.5-3S15 7 12 7',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  wait: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9',
};

/** Emblems of the four colonies, 32 units wide. */
const E = [
  '<circle cx="16" cy="7" r="3.2"/><ellipse cx="16" cy="13.5" rx="2" ry="3"/><ellipse cx="16" cy="23" rx="4.3" ry="5.8"/><path d="M14 4.500L10.5 1.500M18 4.500l3.5-3M14 12.500L8.5 8.5 5 9.500M14 14.500H7.500L4 18M14.3 16L9.5 20 7 26M18 12.500l5.5-4 3.5 1M18 14.500h6.500L28 18M17.7 16l4.8 4 2.5 6"/>',
  '<path d="M16 11c-6 0-8.5 4-8.5 9S11 30 16 30s8.5-5 8.5-10-2.5-9-8.5-9zM16 11v19M10 11.500C10 8.5 12.5 7 16 7s6 1.5 6 4.500M13.5 7C12 5 12 3 9 1.500M18.5 7C20 5 20 3 23 1.500M8.5 15L4 12.500M7.5 20H3M9 25.500L5 29M23.5 15l4.5-2.500M24.5 20H29M23 25.500l4 3.5"/>',
  '<circle cx="16" cy="6.5" r="3"/><ellipse cx="16" cy="12" rx="2.8" ry="2.5"/><path d="M16 14.500c-4 2-4.5 7-3 10.500l3 5.5 3-5.500c1.5-3.5 1-8.5-3-10.500zM12.9 19h6.200M12.7 23h6.600M13.5 11.500C8 8 3 9 1.5 13c4 3 9 2 12 .5M18.5 11.500C24 8 29 9 30.5 13c-4 3-9 2-12 .5M14.5 4L12 1.500M17.5 4L20 1.5"/>',
  '<path d="M9.5 4.500L16 13l6.5-8.500C19 2.5 13 2.5 9.5 4.500zM16 13v5M16 18c-2.5 3-2.5 8 0 12.5 2.5-4.5 2.5-9.5 0-12.500zM15 15.500L6 19l-2.5-9L9 14.500M17 15.500l9 3.5 2.5-9L23 14.500M12 4L9 1M20 4l3-3"/>',
];

export const glyph = (name, cls = '') =>
  `<svg class="glyph ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${G[name] ?? G.more}"/></svg>`;
export const emblem = (f, cls = '') => `<svg class="glyph emblem ${cls}" viewBox="0 0 32 32" aria-hidden="true">${E[f] ?? '<path d="M11 12a5 5 0 1 1 7 4.500c-1.5.7-2 1.5-2 3.500M16 25v.2"/>'}</svg>`;

// ---------------------------------------------------------------- portraits

let atlas = null;
/** icons.json: {cols, rows, at: {u0: n, …}} next to icons.avif */
export async function loadAtlas() {
  try {
    const r = await fetch('assets/ui/icons.json');
    if (!r.ok) return;
    atlas = await r.json();
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = 'assets/ui/icons.avif'; });
    img.decode().catch(() => {}); // Not to be waited for: in a tab nobody looks at it never ends.
  } catch { atlas = null; }
}
let studies = {};
export function setStudies(techs) { for (const t of techs) studies[`t${t.id}`] = t.glyph; }

/** Picture for u3, b7, n1, r2, t12 or a command name. */
export function pic(id, cls = '') {
  if (id[0] === 't' && studies[id]) {
    const [badge, base] = studies[id];
    if (badge === 'age') return `<span class="pic study moult ${cls}">${glyph('age')}<i class="tier">${['I', 'II', 'III', 'IV'][base]}</i></span>`;
    return `<span class="pic study ${cls}">${base ? pic(base) : ''}<i class="badge">${glyph(badge)}</i></span>`;
  }
  const n = atlas?.at[id];
  if (n != null) {
    const x = n % atlas.cols, y = Math.floor(n / atlas.cols);
    const px = atlas.cols > 1 ? (x / (atlas.cols - 1)) * 100 : 0, py = atlas.rows > 1 ? (y / (atlas.rows - 1)) * 100 : 0;
    return `<span class="pic ${cls}" style="background-image:url(assets/ui/icons.avif);background-size:${atlas.cols * 100}% ${atlas.rows * 100}%;background-position:${px}% ${py}%"></span>`;
  }
  if (G[id]) return `<span class="pic line ${cls}">${glyph(id)}</span>`;
  const stand = { u: 'pop', b: 'home', n: 'economy', r: 'load', t: 'up' }[id[0]] ?? 'more';
  return `<span class="pic line ${cls}">${glyph(stand)}</span>`;
}
export const picEl = (id, cls) => el('span', { html: pic(id, cls) }).firstChild;

// ---------------------------------------------------------------- pointers

/** Các kiểu con trỏ chuột: [tên, mặc định, khi rê lên mục tiêu]. */
export const POINTERS = {
  amber: ['Hổ phách', '#ecd9ae', '#ffd36e'],
  white: ['Trắng', '#ffffff', '#fff3b0'],
  green: ['Xanh lá', '#a8f07a', '#e2ffc4'],
  blue: ['Xanh dương', '#86ccff', '#d8f0ff'],
  pink: ['Hồng', '#ff9ad5', '#ffd9ef'],
  system: ['Mặc định máy tính'],
};
/** Tạo giá trị CSS cursor theo từng tình huống, trả về cặp [tên, giá trị]. */
export function pointers(look = 'amber', size = 1) {
  const [, rest, over] = POINTERS[look] ?? POINTERS.amber, px = (n) => Math.round(n * (size || 1));
  const svg = (w, h, box, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${px(w)}" height="${px(h)}" viewBox="${box}" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  const mark = (name, color) => svg(34, 34, '-1 -1 26 26', `<path d="${G[name]}" stroke="#120a04" stroke-width="4.6"/><path d="${G[name]}" stroke="${color}" stroke-width="2.2"/>`);
  const arrow = (fill) => svg(30, 34, '0 0 30 34', `<path d="M3 2.500C3.800 10 4 17 3.500 25.500L9.500 20l5 10.500 4.500-2.200-5-10.200 8.500-.8C15.500 12.500 9 8 3 2.500z" fill="${fill}" stroke="#160c04" stroke-width="1.800"/>`);
  const one = (k, image, x, y, back) => [k, rest ? `url("data:image/svg+xml,${encodeURIComponent(image)}") ${px(x)} ${px(y)}, ${back}` : back];
  return [
    one('default', arrow(rest), 3, 2, 'default'), one('pick', arrow(over), 3, 2, 'pointer'),
    one('attack', mark('attack', '#ff5a38'), 17, 17, 'crosshair'), one('target', mark('aground', '#ffe08a'), 17, 17, 'crosshair'),
    one('gather', mark('load', '#ffd36e'), 17, 17, 'pointer'), one('build', mark('repair', '#ffd36e'), 5, 29, 'pointer'),
    one('enter', mark('enter', '#b8e07a'), 17, 17, 'pointer'), one('glow', mark('glow', '#c8f3e6'), 17, 17, 'pointer'),
  ];
}
