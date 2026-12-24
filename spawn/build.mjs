// Puts INSTAR for Spawn into the clone of a Spawn game: node spawn/build.mjs <folder>
// First the pictures, shapes and sounds have to be made (assets.py) and sent to the store of that game (stored.json).
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { carry } from './wgsl.mjs';
import { parts } from './parts.mjs';
const out = process.argv[2]; if (!out) throw new Error('Which folder?');
const at = (p) => new URL(p, import.meta.url), text = (p) => readFileSync(at(p), 'utf8').replace(/\r\n/g, '\n'), json = (p) => JSON.parse(text(p));
const once = (s, a, b, where) => { if (s.split(a).length !== 2) throw new Error(`${where}: not there exactly once: ${a}`); return s.replace(a, () => b); };
mkdirSync(`${out}/page`, { recursive: true });
// ------------------------------------------------------------ The game's code: its rules are packed as they are
let js = text('../web/pkg/instar.js');
// The page it is given is ours, and it fetches nothing by itself.
for (const w of ['globalThis', 'self', 'window']) js = once(js, `typeof ${w} === 'undefined' ? undefined : ${w}`, 'page', 'instar.js');
const a = js.indexOf('async function __wbg_load('), b = js.indexOf('function initSync('), c = js.indexOf('async function __wbg_init(');
if (a < 0 || b < a || c < b) throw new Error('The glue looks different than expected');
js = js.slice(0, a) + js.slice(b, c).replace(/let __wbg_init_promise;\s*$/, '') + 'export { initSync };\n';
writeFileSync(`${out}/instar.js`, `// Made by wasm-bindgen from INSTAR's Rust. Do not edit.\nimport { page } from "./device.js";\n${js}`);
// A Spawn game's folder carries text only, so the packed code goes in as base64.
writeFileSync(`${out}/instar.wasm.gz.base64.txt`, gzipSync(readFileSync(at('../web/pkg/instar_bg.wasm')), { level: 9 }).toString('base64').replace(/.{1,120}/g, '$&\n'));
// ------------------------------------------------------------ Its files, which lie in the store
const made = json('sheets.json'), stored = json('stored.json'), store = (f) => { if (!stored[f]) throw new Error('Not in the store yet: ' + f); return stored[f]; };
const Cap = (s) => s[0].toUpperCase() + s.slice(1);
const sheets = Object.fromEntries(Object.entries(made.sheets).flatMap(([kind, l]) => Object.entries(l).map(([k, s]) => [`in${Cap(kind)}${Cap(k)}`, [store(s.file).replace('https://www.spawn.co', ''), s.cell]])));
writeFileSync(`${out}/page/manifest.js`, `// Where INSTAR's files lie. Made by spawn/build.mjs. Do not edit.\nexport const names = ${JSON.stringify(made.skins)};\nexport const count = ${JSON.stringify(made.totals)};\nexport const wide = ${JSON.stringify({ 'assets/ui/title.avif': [1712, 445], 'assets/ui/icons.avif': [1536, 1344], 'assets/ui/bark.avif': [512, 512] })};\nexport const packs = ${JSON.stringify(made.shapes.map(store), null, 1)};\nexport const at = ${JSON.stringify(Object.fromEntries(Object.entries(made.files).map(([k, f]) => [k, store(f)])), null, 1)};\n`);
// ------------------------------------------------------------ Its paint
const wgsl = carry([['common'], ['lighting'], ['model'], ['model_fs'], ['terrain'], ['decal'], ['fx'], ['rain'], ['tone'], ['post']],
  ['shape', 'paint', 'gone', 'cast_shape', 'casts', 'cast_land', 'land', 'paint_land', 'vs_water', 'paint_water', 'mark', 'paint_mark', 'vs_mote', 'fs_mote', 'POut', 'vs_rain', 'fs_rain', 'vs_splash', 'fs_splash', 'ROut', 'vs_bar', 'fs_bar', 'BOut', 'behind', 'finish', 'glows'], text('look.wgsl'));
writeFileSync(`${out}/inscene.js`, once(once(text('inscene.js'), '/*INSTAR*/', '\n' + wgsl + '\n', 'inscene.js'), '/*SHEETS*/', Object.entries(sheets).map(([k, [u, n]]) => `${k}: { source: "${u}", cell: [${n}, ${n}], format: "rgba8unorm" },`).join('\n  '), 'inscene.js'));
for (const f of ['boot.js', 'device.js', 'inshade.js', 'inkeys.js', 'insave.js', 'inpost.js', 'ineye.js', 'inmine.js', 'look.js', 'you.yml', 'world.yml']) copyFileSync(at(f), `${out}/${f}`);
const PARTS = JSON.parse(/export const PARTS = (\{.*\});/.exec(text('device.js'))[1].replace(/(\w+):/g, '"$1":'));
for (const [name, code] of Object.entries(parts(PARTS))) writeFileSync(`${out}/${name}.js`, code);
// ------------------------------------------------------------ Its page: its files as they are, but with a browser that is ours
for (const f of readdirSync(at('page/'))) copyFileSync(at('page/' + f), `${out}/page/${f}`);
const GLOBALS = ['document', 'window', 'localStorage', 'sessionStorage', 'navigator', 'matchMedia', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'location', 'history', 'screen', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'console', 'performance', 'fetch', 'createImageBitmap', 'Image', 'prompt', 'URLSearchParams', 'chance'];
/** The few places where Spawn wants something else than a browser. Each has to be there exactly once. */
const between = (s, from, to, by, where) => { const i = s.indexOf(from), j = s.indexOf(to, i); if (i < 0 || j < 0 || s.indexOf(from, i + 1) >= 0) throw new Error(`${where}: not there exactly once: ${from}`); return s.slice(0, i) + by + s.slice(j); };
const OTHER = {
  'main.js': [["import init, { Game } from '../pkg/instar.js';", 'import { Game } from "../instar.js";'], ['  await init();\n', ''],
    ["new Worker(new URL('ticker.js', import.meta.url))", 'new Worker("page/ticker.js", { type: "module" })'],
    ['  const attend = () => {\n', "  wire.chats = (m) => {\n    if (!st.online && !(menu.name === 'table' && menu.online)) return;\n    const seat = JSON.parse(game.table())?.seats.find((s) => s.name === m.name);\n    happen.chat({ color: seat?.color ?? 0, team: false, ...m });\n    audio.play('chat', 0.6);\n  };\n  wire.fixed = () => { if (st.game && st.online) hud.note({ text: 'Your match had drifted apart from the host\\'s and was put right.', kind: 'warn' }); };\n  const attend = () => {\n"]],
  // Whoever plays has the name Spawn knows them by.
  'store.js': [["  get: (k) => data[k],\n", "  get: (k) => (k === 'name' && me?.name ? String(me.name).slice(0, 20) : data[k]),\n"]],
  'hud.js': [["this.game.chat(settings.get('chat') === 'allies', input.value)", 'this.says(input.value)']],
  'menu.js': [["this.game.chat(false, v)", 'this.wire.says(v)'],
    // Spawn takes the first click beside a field that has the cursor only to leave it.
    ["autofocus: true, oninput: () => { code.value", "oninput: () => { code.value"], ["'Browser to browser, two to eight players'", "'Two to eight players, here on Spawn'"],
    ["`You set the table and ${alone ? 'send each friend an invitation' : 'get a code for your friends'}. The match runs directly between your browsers.`", "'You set the table. Everybody in this Spawn room can take a seat, and you can invite friends into it.'"],
    ["const name = el('input', { value: settings.get('name'), maxlength: 20, spellcheck: false, 'aria-label': 'Your name', onchange: () => settings.set('name', name.value.trim() || settings.get('name')) });", "const name = el('p', {}, settings.get('name'));"],
    ["const name = el('input', { value: settings.get('name'), maxlength: 20, onchange: () => settings.set('name', name.value.trim() || settings.get('name')) });", ''], [", row('Your name', name)", ''],
    ["button('Copy link', (e) => this.copyLink(e.currentTarget), '', 'copy')", "button('Invite friends', () => open('spawn:invite'), '.gold', 'chat')"],
    ["isHost ? button(roomless() ? 'Invite a friend' : 'Invite by hand', () => this.inviteByHand(), roomless() ? '.gold' : '', 'chat') : '',", ''],
    ["    this.name = null;\n    root.addEventListener('pointerover'", "    this.name = null;\n    this.public = true;\n    root.addEventListener('pointerover'"],
    ["        row('Textures', choice('textures', [[0, 'Full'], [512, 'Half'], [256, 'Small']]), 'Takes effect after reloading'),\n", '']],
};
const CUT = {
  // Spawn gives every player one thing of their own, so no two tabs argue about a seat.
  'store.js': (s) => between(s.slice(0, s.indexOf('let dbp;')), '  if (!navigator.locks)', '});\n/**\n * Settle', '  ok(true);\n', 'store.js') + `/** Matches lie on this device, in what Spawn keeps for the game there. */
const KEY = 'instar.saves', read = async (k) => { const b = await storage.read(k); return b?.length ? new Uint8Array(b) : null; };
/** Spawn says nothing when it could not keep something, so look whether it is there. */
const write = async (k, b) => { await storage.write(k, new Uint8Array(b)); if (b.length && (await read(k))?.length !== b.length) throw new Error('This device did not keep the match.'); };
const index = async () => { try { const b = await read(KEY); return b ? JSON.parse(new TextDecoder().decode(b)) : []; } catch { return []; } };
export const saves = {
  /** Newest first, without the bulky state. */
  async list() { return (await index()).sort((a, b) => b.at - a.at); },
  async get(id) { const m = (await index()).find((x) => x.id === id), data = m && (await read(KEY + '.' + id)); if (!data) throw new Error('This match is not on this device any more.'); return { ...m, data }; },
  async put({ data, ...m }) { await write(KEY + '.' + m.id, data); await write(KEY, new TextEncoder().encode(JSON.stringify([m, ...(await index()).filter((x) => x.id !== m.id)]))); },
  async drop(id) { await write(KEY, new TextEncoder().encode(JSON.stringify((await index()).filter((x) => x.id !== id)))); await write(KEY + '.' + id, new Uint8Array(0)); },
};
`,
  'menu.js': (s) => between(between(s, "      el('details', { open: !!arg.invitation }", '  }\n  copyBox(text)', "      '']);\n", 'menu.js'), "      el('div.card', {}, el('h2', {}, 'Connections')", '  }\n\n  page_load()', "      ''));\n", 'menu.js'),
};
for (const f of readdirSync(at('../web/js/')).filter((f) => f.endsWith('.js') && f !== 'net.js')) {
  let s = text('../web/js/' + f); for (const [a, b] of OTHER[f] ?? []) s = once(s, a, b, f); if (CUT[f]) s = CUT[f](s);
  if (f === 'hud.js') s = once(s, '  talk(on) {\n', '  says(text) { this.hooks.says(text); }\n  talk(on) {\n', f);
  if (f === 'main.js') s = once(s, '    chat: () => hud.talk(true),\n', '    chat: () => hud.talk(true),\n    says: (text) => wire.says(text),\n', f);
  s = s.replaceAll('Math.random()', 'chance()'); // Spawn's own dice fall the same way on every device
  const code = s.replace(/^\s*(\/\/|\*|\/\*).*$/gm, ''), uses = f === 'ticker.js' ? [] : GLOBALS.filter((g) => new RegExp(`(?<![.\\w$'"-])${g}(?![\\w$'":-])`).test(code) && !new RegExp(`^export (?:const|function) ${g}\\b`, 'm').test(code));
  writeFileSync(`${out}/page/${f}`, `// INSTAR's web/js/${f}, copied by spawn/build.mjs. Do not edit.\n${uses.length ? `import { ${uses.join(', ')} } from "./browser.js";\n` : ''}${s}`);
}
writeFileSync(`${out}/page/net.js`, text('net.js'));
const html = text('../web/index.html'), body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<noscript>'));
writeFileSync(`${out}/page/sheets.js`, `// INSTAR's style sheet and the skeleton of its page, copied by spawn/build.mjs. Do not edit.\nexport const styles = ${JSON.stringify(text('../web/css/style.css') + text('extra.css'))};\nexport const body = ${JSON.stringify(body)};\n`);
console.log('shader text', wgsl.length);
