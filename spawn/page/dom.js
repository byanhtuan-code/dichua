// A page that is not there: just as much of a browser's document as INSTAR's own menus ask for.
// What it holds is drawn by boxes.js. Nothing here knows of Spawn.
import { matches, parseSelector, glass } from "./css.js";
/** Spawn lets nobody change its console, so the page has one of its own, which others can listen to. */
export const heard = { by: null };
const tell = (how) => (...a) => { globalThis.console[how](...a); if (how === "error") heard.by?.(a.map((x) => x?.stack ?? String(x)).join(" ").slice(0, 400)); };
export const console = { log: tell("log"), info: tell("info"), warn: tell("warn"), error: tell("error"), debug: tell("debug") };
export const news = { all: true, some: new Set() };
/** Something changed that may give any element another look. */
const stir = () => { news.all = true; };
const touch = (el) => { news.some.add(el); };

/** Shift, control and alt, as they are held right now. */
export const held = { shift: false, ctrl: false, alt: false };
export class Event_ {
  constructor(type, init = {}) { Object.assign(this, { bubbles: true, cancelable: true, isTrusted: false, button: 0, buttons: 0, pointerType: "mouse", pointerId: 1, clientX: 0, clientY: 0, movementX: 0, movementY: 0, code: "", key: "", repeat: false, deltaMode: 0, relatedTarget: null, shiftKey: held.shift, ctrlKey: held.ctrl, altKey: held.alt, metaKey: false }, init); this.type = type; this.defaultPrevented = false; this.stopped = false; }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = this.halted = true; }
  composedPath() { const p = []; for (let n = this.target; n; n = n.parentNode) p.push(n); return p; }
}
export class Target {
  constructor() { this.heard = null; }
  addEventListener(type, f, how) {
    if (!f) return; this.heard ??= new Map(); if (!this.heard.has(type)) this.heard.set(type, []);
    const l = this.heard.get(type), capture = how === true || !!how?.capture; if (!l.some((x) => x.f === f && x.capture === capture)) l.push({ f, capture, once: !!how?.once });
    how?.signal?.addEventListener?.("abort", () => this.removeEventListener(type, f, how));
  }
  removeEventListener(type, f, how) { const l = this.heard?.get(type), capture = how === true || !!how?.capture; if (l) this.heard.set(type, l.filter((x) => x.f !== f || x.capture !== capture)); }
  hear(e, capture) {
    e.currentTarget = this;
    for (const x of [...(this.heard?.get(e.type) ?? [])]) { if (x.capture !== capture && this !== e.target) continue; if (this === e.target && x.capture !== capture) continue; if (x.once) this.removeEventListener(e.type, x.f, x.capture); try { typeof x.f === "function" ? x.f.call(this, e) : x.f.handleEvent(e); } catch (err) { console.error(err); } if (e.halted) return; }
    if (!capture && typeof this["on" + e.type] === "function") try { this["on" + e.type](e); } catch (err) { console.error(err); }
  }
  dispatchEvent(e) {
    e.target ??= this; const way = []; for (let n = this.parentNode; n; n = n.parentNode) way.push(n); if (this !== window) { if (way.at(-1) !== document && this !== document) { /* not in the page */ } else way.push(window); }
    for (let i = way.length - 1; i >= 0 && !e.stopped; i--) way[i].hear(e, true);
    if (!e.stopped) this.hear(e, true); if (!e.stopped) this.hear(e, false);
    if (e.bubbles) for (const n of way) { if (e.stopped) break; n.hear(e, false); }
    return !e.defaultPrevented;
  }
}
export class Node_ extends Target {
  constructor() { super(); this.parentNode = null; }
  get parentElement() { return this.parentNode instanceof Element_ ? this.parentNode : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === document; }
  remove() { const p = this.parentNode; if (!p) return; if (document.activeElement && (this === document.activeElement || this.contains?.(document.activeElement))) document.activeElement = document.body; p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; stir(); }
  get nextElementSibling() { const l = this.parentNode?.children ?? []; return l[l.indexOf(this) + 1] ?? null; }
  get previousElementSibling() { const l = this.parentNode?.children ?? []; return l[l.indexOf(this) - 1] ?? null; }
  put(list, at) { const nodes = list.map((n) => (n instanceof Node_ ? n : new Text_(String(n)))); for (const n of nodes) { if (n.parentNode) { const i = n.parentNode.childNodes.indexOf(n); if (n.parentNode === this && i < at) at--; n.parentNode.childNodes.splice(i, 1); } n.parentNode = this; } this.childNodes.splice(at, 0, ...nodes); stir(); }
  before(...l) { this.parentNode?.put(l, this.parentNode.childNodes.indexOf(this)); }
  after(...l) { this.parentNode?.put(l, this.parentNode.childNodes.indexOf(this) + 1); }
  replaceWith(...l) { this.before(...l); this.remove(); }
}
export class Text_ extends Node_ { constructor(t) { super(); this.data = t; } get textContent() { return this.data; } set textContent(t) { this.data = String(t); this.parentNode && touch(this.parentNode); } }

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), kebab = (s) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
/** An element's own style. */
function styleOf(el) {
  const m = el.own;
  const set = (k, v) => { v = v === null || v === undefined ? "" : String(v); if ((m.get(k) ?? "") === v) return; if (v === "") m.delete(k); else m.set(k, v); k[0] === "-" && k[1] === "-" ? (el.deep = true, touch(el)) : touch(el); };
  return new Proxy({}, {
    get: (_, k) => (k === "setProperty" ? set : k === "removeProperty" ? (n) => set(n, "") : k === "getPropertyValue" ? (n) => m.get(n) ?? "" : k === "cssText" ? [...m].map(([a, b]) => `${a}:${b}`).join(";") : m.get(kebab(String(k))) ?? ""),
    set: (_, k, v) => { if (k === "cssText") { m.clear(); for (const p of String(v).split(";")) { const i = p.indexOf(":"); if (i > 0) m.set(p.slice(0, i).trim(), p.slice(i + 1).trim()); } el.deep = true; touch(el); } else set(kebab(k), v); return true; },
  });
}
const VOID = /^(input|br|img|path|circle|rect|ellipse|line|polygon|polyline|use|hr)$/;
const entity = (t) => (t.includes("&") ? t.replace(/&(#x?[\da-f]+|\w+);/gi, (a, n) => (n[0] === "#" ? String.fromCodePoint(n[1] === "x" ? parseInt(n.slice(2), 16) : +n.slice(1)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", middot: "\u00b7", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", times: "\u00d7" })[n] ?? a)) : t);
const plain = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"), quoted = (t) => plain(t).replace(/"/g, "&quot;");
export function parse(html) {
  const top = [], open = [], add = (n) => { const p = open.at(-1); if (p) { n.parentNode = p; p.childNodes.push(n); } else top.push(n); };
  const tag = /<!--[^]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g; let at = 0, m;
  while ((m = tag.exec(html))) {
    if (m.index > at) add(new Text_(entity(html.slice(at, m.index)))); at = tag.lastIndex;
    if (m[1]) { const i = open.findLastIndex((e) => e.localName === m[1].toLowerCase()); if (i >= 0) open.length = i; }
    else if (m[2]) {
      const el = make(m[2]); for (const a of m[3].matchAll(/([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) el.attr(a[1], entity(a[2] ?? a[3] ?? a[4] ?? ""));
      if (el.localName === "li" && open.at(-1)?.localName === "li") open.pop(); add(el); if (!m[4] && !VOID.test(el.localName)) open.push(el);
    }
  }
  if (at < html.length) add(new Text_(entity(html.slice(at)))); return top;
}
export class Element_ extends Node_ {
  constructor(name) { super(); this.localName = name; this.tagName = name.toUpperCase(); this.childNodes = []; this.attrs = new Map(); this.names = new Set(); this.own = new Map(); this.style = styleOf(this); this.scrollLeft_ = 0; this.scrollTop_ = 0; this.gen = 0; }
  // ---- What it says of itself
  attr(k, v) { if (k === "class") this.names = new Set(v.split(/\s+/).filter(Boolean)); else if (k === "style") { this.style.cssText = v; return; } this.attrs.set(k, v); if (k === "value") this.value_ = v; stir(); }
  setAttribute(k, v) { v = String(v); if (this.attrs.get(k) !== v) this.attr(k, v); }
  getAttribute(k) { return k === "class" ? this.className : this.attrs.get(k) ?? null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { if (this.attrs.delete(k)) { if (k === "class") this.names = new Set(); stir(); } }
  toggleAttribute(k, on = !this.attrs.has(k)) { on ? this.setAttribute(k, "") : this.removeAttribute(k); return on; }
  get id() { return this.attrs.get("id") ?? ""; } set id(v) { this.setAttribute("id", v); }
  get className() { return [...this.names].join(" "); } set className(v) { const n = String(v); if (n !== this.className) { this.names = new Set(n.split(/\s+/).filter(Boolean)); stir(); } }
  get classList() { const el = this, n = this.names; return this.list_ ??= { add: (...l) => { for (const c of l) if (!el.names.has(c)) { el.names.add(c); stir(); } }, remove: (...l) => { for (const c of l) if (el.names.delete(c)) stir(); }, toggle: (c, on = !el.names.has(c)) => { if (on !== el.names.has(c)) { on ? el.names.add(c) : el.names.delete(c); stir(); } return on; }, contains: (c) => el.names.has(c), get length() { return el.names.size; }, [Symbol.iterator]: () => el.names[Symbol.iterator]() }; }
  get dataset() { const el = this; return this.data_ ??= new Proxy({}, { get: (_, k) => (typeof k === "string" ? el.attrs.get("data-" + kebab(k)) : undefined), set: (_, k, v) => (el.setAttribute("data-" + kebab(k), v), true), has: (_, k) => el.attrs.has("data-" + kebab(String(k))), deleteProperty: (_, k) => (el.removeAttribute("data-" + kebab(k)), true), ownKeys: () => [...el.attrs.keys()].filter((k) => k.startsWith("data-")).map((k) => camel(k.slice(5))), getOwnPropertyDescriptor: (_, k) => (el.attrs.has("data-" + kebab(String(k))) ? { value: el.attrs.get("data-" + kebab(String(k))), enumerable: true, configurable: true, writable: true } : undefined) }); }
  // ---- What is in it
  get children() { return this.childNodes.filter((n) => n instanceof Element_); }
  get childElementCount() { return this.children.length; }
  get firstChild() { return this.childNodes[0] ?? null; } get lastChild() { return this.childNodes.at(-1) ?? null; }
  get firstElementChild() { return this.childNodes.find((n) => n instanceof Element_) ?? null; } get lastElementChild() { return this.childNodes.findLast((n) => n instanceof Element_) ?? null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(t) { t = String(t ?? ""); const one = this.childNodes; if (one.length === 1 && one[0] instanceof Text_) { if (one[0].data !== t) { const was = one[0].data; one[0].data = t; (was === "") === (t === "") ? touch(this) : stir(); } return; } if (!one.length && t === "") return; this.clear(); if (t !== "") { const n = new Text_(t); n.parentNode = this; one.push(n); } stir(); }
  clear() { if (document.activeElement !== this && this.contains(document.activeElement)) document.activeElement = document.body; for (const n of this.childNodes) n.parentNode = null; this.childNodes.length = 0; }
  get innerHTML() { return this.childNodes.map((n) => (n instanceof Text_ ? plain(n.data) : n.outerHTML)).join(""); }
  set innerHTML(h) { h = String(h); if (h === "" && !this.childNodes.length) return; this.clear(); for (const n of parse(h)) { n.parentNode = this; this.childNodes.push(n); } stir(); }
  get outerHTML() { const a = [...this.attrs].filter(([k]) => k !== "class").map(([k, v]) => ` ${k}="${quoted(v)}"`).join("") + (this.names.size ? ` class="${this.className}"` : "") + (this.own.size ? ` style="${quoted(this.style.cssText)}"` : ""); return `<${this.localName}${a}>${VOID.test(this.localName) && !this.childNodes.length ? "" : this.innerHTML + `</${this.localName}>`}`; }
  append(...l) { this.put(l, this.childNodes.length); } prepend(...l) { this.put(l, 0); } appendChild(n) { this.append(n); return n; }
  insertBefore(n, at) { const i = at ? this.childNodes.indexOf(at) : -1; if (at && i < 0) throw new Error("insertBefore: not a child of this"); this.put([n], at ? i : this.childNodes.length); return n; }
  cloneNode(deep) { const n = make(this.localName); for (const [k, v] of this.attrs) n.setAttribute(k, v); n.className = this.className; if (this.style.cssText) n.style.cssText = this.style.cssText; if (deep) n.append(...this.childNodes.map((c) => (c instanceof Text_ ? new Text_(c.data) : c.cloneNode(true)))); return n; }
  replaceChildren(...l) { this.clear(); this.append(...l); stir(); }
  insertAdjacentHTML(where, h) { const l = parse(h); where === "beforeend" ? this.append(...l) : where === "afterbegin" ? this.prepend(...l) : where === "beforebegin" ? this.before(...l) : this.after(...l); }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  *all() { for (const n of this.childNodes) if (n instanceof Element_) { yield n; yield* n.all(); } }
  matches(s) { return parseSelector(s).some((x) => matches(this, x)); }
  closest(s) { const l = parseSelector(s); for (let n = this; n instanceof Element_; n = n.parentNode) if (l.some((x) => matches(n, x))) return n; return null; }
  querySelector(s) { const l = parseSelector(s, this); for (const n of this.all()) if (l.some((x) => matches(n, x, this))) return n; return null; }
  querySelectorAll(s) { const l = parseSelector(s, this); return [...this.all()].filter((n) => l.some((x) => matches(n, x, this))); }
  // ---- What one can do with it
  focus() { const d = document; if (this.disabled || d.activeElement === this || !this.isConnected) return; const was = d.activeElement; d.activeElement = this; stir(); if (was && was !== d.body) was.dispatchEvent(new Event_("focusout", { relatedTarget: this })); this.dispatchEvent(new Event_("focusin", { relatedTarget: was })); }
  blur() { if (document.activeElement !== this) return; document.activeElement = document.body; stir(); this.dispatchEvent(new Event_("focusout", { relatedTarget: null })); }
  click() { if (!this.disabled) this.pressed(new Event_("click")); }
  /** A click, and what a browser does by itself when nobody minds. */
  pressed(e) {
    const box = this instanceof Input_ && this.type === "checkbox"; if (box) this.checked = !this.checked;
    if (!this.dispatchEvent(e)) { if (box) this.checked = !this.checked; return; }
    if (box) { for (const t of ["input", "change"]) this.dispatchEvent(new Event_(t)); return; }
    const fold = this.closest("summary"); if (fold) { fold.parentElement?.toggleAttribute("open"); return; }
    const label = this.closest("label"), to = label && [...label.all()].find((n) => n instanceof Input_ || n instanceof Select_);
    if (to && !to.contains(this) && !to.disabled && !this.closest("button")) { if (to.type === "checkbox") to.pressed(new Event_("click")); else if (to instanceof Input_) to.focus(); }
  }
  // ---- A dialog
  showModal() { if (this.open) return; this.shade_ = make("div"); this.shade_.className = "backdrop_"; this.before(this.shade_); this.open = true; this.querySelector("button,input,textarea")?.focus(); }
  close() { if (!this.open) return; this.open = false; this.shade_?.remove(); this.dispatchEvent(new Event_("close", { bubbles: false })); }
  select() { this.marks = [0, 1e9]; } setSelectionRange(a, b) { this.marks = [a, b]; } setPointerCapture(id) { document.caught.set(id, this); } releasePointerCapture(id) { document.caught.delete(id); } getAnimations() { return []; }
  requestPointerLock() { return document.locks(this); }
  requestFullscreen() { return document.wide(); }
  /** Reading its size makes a browser look at every style at once, and an animation taken off and put on again starts anew. */
  get offsetWidth() { document.looks?.(); return this.box?.() ?.width ?? 0; } get offsetHeight() { return this.getBoundingClientRect().height; }
  get offsetLeft() { return this.getBoundingClientRect().left; } get offsetTop() { return this.getBoundingClientRect().top; }
  get clientWidth() { return this.getBoundingClientRect().width || glass.w; } get clientHeight() { return this.getBoundingClientRect().height || glass.h; }
  get offsetParent() { document.looks?.(); for (let n = this; n instanceof Element_; n = n.parentNode) if (n.looks?.display === "none") return null; return this.isConnected ? this.parentElement : null; }
  getBoundingClientRect() { return document.rect(this); }
  get scrollTop() { return document.rolled(this); } set scrollTop(v) { document.roll(this, v); } get scrollHeight() { return document.rolls(this); }
  scrollIntoView() { document.shows(this); }
  get hidden() { return this.attrs.has("hidden"); } set hidden(v) { this.toggleAttribute("hidden", !!v); }
  get disabled() { return this.attrs.has("disabled"); } set disabled(v) { this.toggleAttribute("disabled", !!v); }
  get inert() { return this.attrs.has("inert"); } set inert(v) { this.toggleAttribute("inert", !!v); }
  get open() { return this.attrs.has("open"); } set open(v) { this.toggleAttribute("open", !!v); }
  get tabIndex() { return +(this.attrs.get("tabindex") ?? -1); } set tabIndex(v) { this.setAttribute("tabindex", v); }
  get title() { return this.attrs.get("title") ?? ""; } set title(v) { this.setAttribute("title", v); }
}
/** What stands behind `onclick` and the like before anybody sets it. */
for (const k of ["click", "input", "change", "keydown", "keyup", "focus", "blur", "close", "error", "load", "pointerdown", "pointerup", "pointermove", "contextmenu", "submit"]) Object.defineProperty(Element_.prototype, "on" + k, { value: null, writable: true, configurable: true });
export class Button_ extends Element_ { get type() { return this.attrs.get("type") ?? "submit"; } set type(v) { this.setAttribute("type", v); } }
export class Option_ extends Element_ { get value() { return this.attrs.get("value") ?? this.textContent; } set value(v) { this.setAttribute("value", v); } }
/** A choice among several. Its list is made when it is asked for. */
export class Select_ extends Element_ {
  get options() { return [...this.all()].filter((n) => n instanceof Option_); }
  get chosen() { const l = this.options; return l.find((o) => o.value === this.value_) ?? l[0] ?? null; }
  get value() { return this.chosen?.value ?? ""; } set value(v) { this.value_ = String(v); touch(this); }
  get selectedIndex() { return this.options.indexOf(this.chosen); }
}
export class Input_ extends Element_ {
  get type() { return this.attrs.get("type") ?? "text"; } set type(v) { this.setAttribute("type", v); } get min() { return this.attrs.get("min") ?? ""; } set min(v) { this.setAttribute("min", v); } get max() { return this.attrs.get("max") ?? ""; } set max(v) { this.setAttribute("max", v); } get step() { return this.attrs.get("step") ?? ""; } set step(v) { this.setAttribute("step", v); }
  get checked() { return this.attrs.has("checked"); } set checked(v) { this.toggleAttribute("checked", !!v); }
  get readOnly() { return this.attrs.has("readonly"); } set readOnly(v) { this.toggleAttribute("readonly", !!v); }
  get placeholder() { return this.attrs.get("placeholder") ?? ""; } set placeholder(v) { this.setAttribute("placeholder", v); }
  get maxLength() { return +(this.attrs.get("maxlength") ?? -1); }
  get value() { return this.value_ ?? this.attrs.get("value") ?? ""; } set value(v) { v = String(v); if (v !== this.value) { this.value_ = v; this.said = true; stir(); } }
}
export class Area_ extends Input_ { get type() { return "textarea"; } }
/** The time of this device, a step a frame. Spawn's own `performance` is the clock all devices share, and is set right now and then. */
export const performance = { t: 0, real: Date.now(), now() { return this.t + Math.max(0, Math.min(Date.now() - this.real, 60000)); }, at(t) { this.t = Math.max(t, this.now()); this.real = Date.now(); } };
/** The little map: a picture of Spawn's, which never changes its size. */
export const over = {
  real: new OffscreenCanvas(512, 512), w: 300, h: 300, by: 1, g: null,
  fits() { this.by = 512 / this.w; },
  context() { if (this.g) return this.g; const g = (this.g = this.real.getContext("2d")); g.set = g.setTransform.bind(g); g.setTransform = (a, b, c, d, e, f) => g.set(a * this.by, b * this.by, c * this.by, d * this.by, e * this.by, f * this.by); const draws = g.drawImage.bind(g); g.drawImage = (pic, ...a) => draws(pic instanceof Canvas_ ? pic.real : pic, ...a); return g; },
};
/** A canvas is a real one, only that nobody has put it into a page. */
export class Canvas_ extends Element_ {
  constructor(n) { super(n); this.real = new OffscreenCanvas(300, 150); this.turns = 0; }
  get width() { return this.over ? over.w : this.real.width; } set width(v) { v = Math.max(1, v); this.turns++; if (this.over) { over.w = v; over.fits(); } else this.real.width = v; }
  get height() { return this.over ? over.h : this.real.height; } set height(v) { v = Math.max(1, v); this.turns++; if (this.over) { over.h = v; over.fits(); } else this.real.height = v; }
  /** The one over the picture is a picture of Spawn's, and such a one never changes its size. */
  get over() { return this.attrs.get("id") === "mini"; }
  get view() { return this.attrs.get("id") === "view"; }
  getContext(kind, how) {
    if (this.view) return document.glass?.() ?? null; if (this.over) return over.context(); const g = this.real.getContext(kind, how), draws = g.drawImage.bind(g), el = this;
    // Spawn does not hand out its picture, so whoever wants to copy it gets nothing.
    if (!Object.hasOwn(g, "drawImage")) g.drawImage = (pic, ...a) => { if (pic instanceof Canvas_) { if (pic.view) return; pic = pic.real; } draws(pic, ...a); el.turns++; };
    return g;
  }
}
const SORTS = { button: Button_, input: Input_, textarea: Area_, canvas: Canvas_, select: Select_, option: Option_ };
export const make = (name) => { name = name.replace(/^[A-Z]+$/, (n) => n.toLowerCase()); return new (SORTS[name] ?? Element_)(name); };

class Document_ extends Node_ {
  constructor() { super(); this.childNodes = []; this.activeElement = null; this.pointerLockElement = null; this.fullscreenElement = null; this.fullscreenEnabled = false; this.hidden = false; this.title = "INSTAR"; this.caught = new Map(); this.baseURI = "spawn:/"; }
  get children() { return this.childNodes; }
  createElement(n) { return make(n); } createElementNS(_, n) { return make(n); } createTextNode(t) { return new Text_(t); }
  getElementById(id) { for (const n of this.documentElement.all()) if (n.attrs.get("id") === id) return n; return null; }
  querySelector(s) { return this.documentElement.matches(s) ? this.documentElement : this.documentElement.querySelector(s); }
  querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  contains(n) { return !!n && (n === this || this.documentElement.contains(n)); }
  exitPointerLock() { this.frees?.(); } exitFullscreen() { return Promise.resolve(); } hasFocus() { return true; } execCommand() { return false; } get visibilityState() { return "visible"; }
  rect(el) { const i = el.isConnected ? [...this.documentElement.all()].indexOf(el) : 0; return { left: 0, right: 100, width: 0, height: 0, top: i * 10, bottom: i * 10 + 8, x: 0, y: i * 10 }; }
  rolled(el) { return el.scrollTop_; } roll(el, v) { el.scrollTop_ = v; } rolls() { return 0; } shows() {} locks() { return Promise.resolve(); } wide() { return Promise.resolve(); }
}
export const document = new Document_(), window = new Target();
document.documentElement = make("html"); document.documentElement.parentNode = document; document.childNodes.push(document.documentElement);
document.head = make("head"); document.body = make("body"); document.documentElement.append(document.head, document.body); document.activeElement = document.body;
