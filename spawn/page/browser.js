// The rest of what the game's files expect from a browser: sizes, frames, storage, input.
import * as dom from "./dom.js";
import { glass, holds, hovered, active } from "./css.js";
import { show, under, computed, pointerOver, told, keyboard } from "./boxes.js";
import { bytes, sizes } from "./files.js";
export const { document, window, make, console, performance } = dom;
const { Event_ } = dom;
export { told };
export const Element = dom.Element_, HTMLElement = dom.Element_, HTMLButtonElement = dom.Button_, HTMLInputElement = dom.Input_, HTMLTextAreaElement = dom.Area_, KeyboardEvent = Event_, Event = Event_, CustomEvent = Event_, PointerEvent = Event_;
export const addEventListener = (...a) => window.addEventListener(...a), removeEventListener = (...a) => window.removeEventListener(...a), dispatchEvent = (e) => { const t = /^key/.test(e.type) ? document.activeElement ?? document.body : window; return t.dispatchEvent(e); };
export const getComputedStyle = computed, scrollTo = () => {}, getSelection = () => null;
// Sizes: a changing number leaves a file as a live binding.
export let innerWidth = 1280, innerHeight = 720, devicePixelRatio = 1;
export const visualViewport = undefined;
export const screen = { get width() { return innerWidth; }, get height() { return innerHeight; }, orientation: null };
export const history = { state: null, pushState(s) { this.state = s; }, replaceState(s) { this.state = s; location.hash = ""; } };
export const location = { href: "", search: "", hash: "", hostname: "spawn", origin: "https://www.spawn.co", pathname: "/@samgcoder/instar", reload() {} };
export const matchMedia = (q) => ({ get matches() { return holds(q); }, addEventListener() {}, removeEventListener() {} });
const real = globalThis.navigator;
export const navigator = { maxTouchPoints: 0, platform: "Win32", userAgent: "Spawn", hardwareConcurrency: real?.hardwareConcurrency ?? 4, language: "en", onLine: true, userActivation: { hasBeenActive: true, isActive: true }, getGamepads: () => { try { return real?.getGamepads?.() ?? []; } catch { return []; } }, vibrate: (...a) => { try { return real?.vibrate?.(...a); } catch { return false; } } };
// ------------------------------------------------------------ Storage: a text on the player's own thing, which Spawn keeps
const kept = new Map(); let keeper = null, wrote = false;
export const keeps = (thing, text) => { keeper = thing; if (wrote) return store(); try { for (const [k, v] of Object.entries(JSON.parse(text || "{}"))) kept.set(k, v); } catch { /* nothing kept yet */ } };
const store = () => { if (kept.size) wrote = true; if (keeper) keeper(JSON.stringify(Object.fromEntries(kept))); };
export const localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); store(); }, removeItem: (k) => { if (kept.delete(k)) store(); }, key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; }, clear() { kept.clear(); store(); } };
// ------------------------------------------------------------ Frames
let calls = new Map(), nth = 0;
/** A save of the game's files that comes while somebody plays starts the page anew. Then only the newest of its loops goes on. */
const loops = [];
export const requestAnimationFrame = (f) => { nth++; if (f.name === "loop" && f !== loops.at(-1)) { if (loops.includes(f)) return nth; loops.push(f); for (const [k, g] of calls) if (g.name === "loop") calls.delete(k); } calls.set(nth, f); return nth; }, cancelAnimationFrame = (n) => calls.delete(n);
/** The size of the glass, as Spawn says it. */
export function measure(w, h, r, safe, coarse) {
  const s = { left: safe[0], top: safe[1], right: Math.max(0, w - safe[0] - safe[2]), bottom: Math.max(0, h - safe[1] - safe[3]) };
  const other = w !== innerWidth || h !== innerHeight || r !== devicePixelRatio; if (!other && glass.safe && s.top === glass.safe.top && s.left === glass.safe.left && s.right === glass.safe.right && s.bottom === glass.safe.bottom) return;
  innerWidth = glass.w = w; innerHeight = glass.h = h; devicePixelRatio = r; glass.safe = s; glass.coarse = coarse; navigator.maxTouchPoints = coarse ? 5 : 0; dom.news.all = true; window.dispatchEvent(new Event_("resize", { bubbles: false }));
}
export function turn() { const l = calls; calls = new Map(); const now = performance.now(); for (const f of l.values()) try { f(now); } catch (e) { console.error(e); } try { show(); } catch (e) { console.error(e); dom.news.all = true; } }
// ------------------------------------------------------------ Mouse and fingers
const chain = (el) => { const l = []; for (let n = el; n instanceof dom.Element_; n = n.parentNode) l.push(n); return l; };
const same = (set, l) => { if (set.size === l.length && l.every((e) => set.has(e))) return; set.clear(); for (const e of l) set.add(e); dom.news.all = true; };
const pressedOn = new Map(); let mx = 0, my = 0, held = 0, slides = null, looks = null;
const slide = (el, x) => { const r = el.getBoundingClientRect(), lo = +el.min, hi = +el.max, st = +el.step || 1, k = Math.max(0, Math.min(1, (x - r.left) / (r.width || 1))), v = +(lo + Math.round((k * (hi - lo)) / st) * st).toFixed(4); if (String(v) !== el.value) { el.value = v; el.dispatchEvent(new Event_("input")); } };
function fires(type, el, o) { if (type === "click") { const e = new Event_(type, { isTrusted: true, ...o }); el.pressed ? el.pressed(e) : el.dispatchEvent(e); return true; } return el.dispatchEvent(new Event_(type, { isTrusted: true, ...o })); }
/** Whoever has caught a pointer hears of it until it is let go. */
const caught = (el, o) => { const c = document.caught.get(o.pointerId ?? 1); return c?.isConnected ? c : el; };
// ------------------------------------------------------------ The list of a choice
let picks = null;
const shut = () => { picks?.list.remove(); picks = null; };
function choose(s) {
  const again = picks?.of === s; shut(); if (again || s.disabled) return;
  const r = s.getBoundingClientRect(), list = make("div"); list.className = "picks_"; list.style.fontSize = `${Math.max(11, Math.round(r.height * 0.42))}px`;
  for (const o of s.options) { const b = make("div"); b.className = "pick_" + (o === s.chosen ? " now_" : "") + (o.disabled ? " off_" : ""); b.textContent = o.textContent; b.pick = o; list.append(b); }
  const high = Math.min(innerHeight * 0.6, s.options.length * r.height * 0.84 + 8), up = r.bottom + high > innerHeight - 4;
  list.style.cssText = `font-size:${list.style.fontSize};left:${Math.round(r.left)}px;${up ? `bottom:${Math.max(4, Math.round(innerHeight - r.top + 2))}px` : `top:${Math.round(r.bottom + 2)}px`};min-width:${Math.round(r.width)}px`;
  document.body.append(list); picks = { of: s, list };
}
/** -> whether the press was for an open list, and for nothing else. */
function picking(el, o) {
  if (picks) { const p = el.closest?.(".pick_")?.pick, { of, list } = picks; if (list.contains(el)) { if (p && !p.disabled) { shut(); if (of.value !== p.value) { of.value = p.value; for (const t of ["input", "change"]) of.dispatchEvent(new Event_(t)); } } return true; } if (el.closest?.("select") !== of) shut(); }
  const s = o.button === 0 && el.closest?.("select"); if (s) { choose(s); return true; }
  return false;
}
export const trace = [];
const who = (el) => `${el?.localName}${el?.id ? '#' + el.id : ''}${el?.className ? '.' + el.className : ''}${el instanceof dom.Button_ ? ' "' + el.textContent.trim().slice(0, 14) + '"' : ''}`;
const note = (t) => { trace.push(t); if (trace.length > 7) trace.shift(); };
function lands(el, o) {
  note(`down ${o.button ?? 0} at ${Math.round(o.clientX)} ${Math.round(o.clientY)} on ${who(el)}`);
  if (picking(el, o)) return;
  pressedOn.set(o.pointerId, el); const touch = o.pointerType === "touch"; fires("pointerdown", el, o); if (touch) fires("touchstart", el, { ...o }); const on = touch || fires("mousedown", el, o);
  if (o.button === 0) { same(active, chain(el)); const f = el.closest?.("button,input,textarea,[tabindex]"); if (f && !f.disabled) f.focus(); else if (on && !touch) document.activeElement?.blur?.(); if (f instanceof dom.Input_ && f.type === "range") { slides = f; slide(f, o.clientX); } }
}
function lifts(el, o) {
  note(`up ${o.button ?? 0} on ${who(el)}`);
  const to = caught(el, o); document.caught.delete(o.pointerId ?? 1); fires("pointerup", to, o); if (o.button === 2) fires("contextmenu", el, o); if (o.pointerType === "touch") fires("touchend", el, { ...o }); else fires("mouseup", el, o); const from = pressedOn.get(o.pointerId); pressedOn.delete(o.pointerId);
  if (o.button === 0) { same(active, []); slides = null; if (from) { const l = new Set(chain(from)); const both = chain(el).find((e) => l.has(e)); if (both && !both.closest?.("[disabled]")) fires("click", both, o); } }
}
const fingers = new Map();
/** p: Spawn's pointer. dx, dy: how far the mouse went, also while it is held. */
export function point(p, all, dx, dy) {
  if (document.pointerLockElement) { const el = document.pointerLockElement, o = { clientX: mx, clientY: my, movementX: dx, movementY: dy, buttons: p.buttons }; if (dx || dy) { fires("pointermove", el, o); fires("mousemove", el, o); } mice(p.buttons, el, o); wheel(p.wheel, el, o); return; }
  if (p.touch) {
    const seen = new Set();
    for (const f of all) { if (!f.down) continue; const id = f.id ?? all.indexOf(f) + 2; seen.add(id); const o = { pointerType: "touch", pointerId: id, clientX: f.x, clientY: f.y, buttons: 1 }, was = fingers.get(id); if (!was) { const el = under(f.x, f.y) ?? document.body; fingers.set(id, { el, x: f.x, y: f.y }); lands(el, o); } else if (was.x !== f.x || was.y !== f.y) { o.movementX = f.x - was.x; o.movementY = f.y - was.y; was.x = f.x; was.y = f.y; fires("pointermove", caught(was.el, o), o); if (slides) slide(slides, f.x); } }
    for (const [id, f] of fingers) if (!seen.has(id)) { fingers.delete(id); lifts(under(f.x, f.y) ?? document.body, { pointerType: "touch", pointerId: id, clientX: f.x, clientY: f.y }); }
    return;
  }
  const { x, y } = p, went = x !== mx || y !== my, el = under(x, y) ?? document.body, o = { clientX: x, clientY: y, movementX: x - mx, movementY: y - my, buttons: p.buttons }; mx = x; my = y;
  const was = [...hovered][0]; if (was !== el) { const now = new Set(chain(el)); for (const n of [...hovered]) if (!now.has(n)) n.dispatchEvent(new Event_("pointerleave", { ...o, bubbles: false })); } same(hovered, chain(el));
  if (went) { if (was !== el) fires("pointerover", el, { ...o, relatedTarget: was ?? null }); fires("pointermove", caught(el, o), o); fires("mousemove", el, o); if (slides) slide(slides, x); }
  mice(p.buttons, el, o); wheel(p.wheel, el, o);
  const c = pointerOver(el); if (c !== looks) canvas.style.cursor = looks = c;
}
function mice(buttons, el, o) { for (const [bit, button] of [[1, 0], [2, 2], [4, 1], [8, 3], [16, 4]]) { const is = buttons & bit, was = held & bit; if (is && !was) lands(el, { ...o, button }); else if (!is && was) lifts(el, { ...o, button }); } held = buttons; }
function wheel(w, el, o) { if (w) fires("wheel", el, { ...o, deltaY: w }); }
// ------------------------------------------------------------ Keys
const WORDS = { Space: " ", Minus: "-", Equal: "=", Comma: ",", Period: ".", Slash: "/" };
export const keyOf = (code) => WORDS[code] ?? (/^Key/.test(code) ? code[3].toLowerCase() : /^Digit/.test(code) ? code[5] : code.replace(/(Left|Right)$/, "").replace("NumpadEnter", "Enter"));
/** One key goes down or up. Buttons that have the cursor are pressed by Enter, as in a browser. */
export function key(code, down, repeat = false) {
  if (code === "Escape") keyboard.freed = performance.now();
  if (/^Shift/.test(code)) dom.held.shift = down; if (/^Control/.test(code)) dom.held.ctrl = down; if (/^Alt/.test(code)) dom.held.alt = down;
  if (down && picks && code === "Escape") { shut(); return; }
  const talk = down && code === "Escape" ? document.querySelectorAll("dialog").findLast((d) => d.open) : null;
  const el = document.activeElement ?? document.body; if (!repeat) note(`${down ? 'key' : 'let go'} ${code} on ${who(el)}`); const e = new Event_(down ? "keydown" : "keyup", { code, key: keyOf(code), repeat, isTrusted: true }), on = el.dispatchEvent(e);
  if (on && down && !repeat && document.activeElement === el && el instanceof dom.Button_ && /^(Enter|NumpadEnter|Space)$/.test(code)) el.click();
  talk?.close();
}
keyboard.says = (code) => { key(code, true); key(code, false); };
// ------------------------------------------------------------ Holding the mouse
export const mouse = { wants: false, is: false };
document.locks = (el) => { mouse.wants = el; return Promise.resolve(); };
document.frees = () => { mouse.wants = false; };
/** is: whether Spawn holds the mouse right now. */
export function grips(is) { if (is === mouse.is) return; mouse.is = is; document.pointerLockElement = is ? mouse.wants || document.getElementById("view") : null; document.dispatchEvent(new Event_("pointerlockchange", { bubbles: false })); }
window.innerWidth = 0; for (const [k, get] of Object.entries({ innerWidth: () => innerWidth, innerHeight: () => innerHeight, devicePixelRatio: () => devicePixelRatio })) Object.defineProperty(window, k, { get, configurable: true });
Object.assign(window, { document, localStorage, navigator, matchMedia, getComputedStyle, requestAnimationFrame, cancelAnimationFrame, location, history, screen });
// ------------------------------------------------------------ Files
class Answer {
  constructor(name, b) { this.name = name; this.b = b; this.ok = !!b; this.status = b ? 200 : 404; this.body = b?.length ? { pipeThrough: (s) => new Blob([b]).stream().pipeThrough(s) } : null; }
  async arrayBuffer() { return this.b.buffer.slice(this.b.byteOffset, this.b.byteOffset + this.b.byteLength); }
  async text() { return new TextDecoder().decode(this.b); }
  async json() { return JSON.parse(await this.text()); }
  async blob() { return { picture: this.name }; }
}
/** The game may ask for its own files only. Its pictures are loaded by Spawn itself, so here they are but a name and a size. */
export async function fetch(name) { return new Answer(name, /^assets\/tex\//.test(name) ? new Uint8Array(1) : await bytes(name)); }
export async function createImageBitmap(p, how) { const n = how?.resizeWidth ?? (p.picture ? sizes(p.picture) : p.width); return { width: n, height: n, close() {} }; }
export class Image { set src(_) { setTimeout(() => this.onload?.()); } async decode() {} }
const page = new Map();
export const sessionStorage = { getItem: (k) => page.get(k) ?? null, setItem: (k, v) => { page.set(k, String(v)); }, removeItem: (k) => { page.delete(k); } };
export const prompt = () => null;
// ------------------------------------------------------------ The whole glass
document.fullscreenEnabled = true;
document.wide = async () => { await globalThis.document?.documentElement?.requestFullscreen?.(); document.fullscreenElement = document.documentElement; };
document.exitFullscreen = async () => { try { await globalThis.document?.exitFullscreen?.(); } finally { document.fullscreenElement = null; } };
navigator.clipboard = { writeText: async (t) => { await globalThis.navigator.clipboard.writeText(t); } };
/** What stands behind the question mark of an address. */
export class URLSearchParams { constructor(t) { this.m = new Map(String(t).replace(/^\?/, "").split("&").filter(Boolean).map((p) => { const [k, v = ""] = p.split("="); return [decodeURIComponent(k), decodeURIComponent(v)]; })); } has(k) { return this.m.has(k); } get(k) { return this.m.get(k) ?? null; } }
/** Dice that fall differently on each device. */
export const chance = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
