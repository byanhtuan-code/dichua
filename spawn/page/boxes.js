// Draws the page with Spawn's boxes, and tells the page where everything lies.
import { performance, document, window, news, Element_, Text_, Input_, Canvas_, Select_, Event_ } from "./dom.js";
import { pictures as art } from "./files.js";
import { rules, frames, fill, rems, spaced, split, glass } from "./css.js";
export const root = { rem: 16 };
/** A length in pixels, of the kinds the page's own letters are measured by. */
export function pixels(v, em = 16) {
  const t = v.replace(/env\(\s*safe-area-inset-(\w+)\s*(?:,[^)]*)?\)/g, (_, s) => `${glass.safe?.[s] ?? 0}px`).replace(/calc\(/g, "(");
  const s = t.replace(/(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|vh|vw|vmin|vmax|dvh|%)?/g, (_, n, u) => `(${n * ({ rem: root.rem, em, vh: glass.h / 100, dvh: glass.h / 100, vw: glass.w / 100, vmin: Math.min(glass.w, glass.h) / 100, vmax: Math.max(glass.w, glass.h) / 100, "%": glass.w / 100 }[u] ?? 1)})`);
  return sum(s);
}
/** Reads a sum by hand: a game on Spawn has no eval. */
function sum(s) {
  let i = 0; const skip = () => { while (s[i] === " " || s[i] === "\n") i++; };
  const list = () => { const l = []; for (;;) { l.push(add()); skip(); if (s[i] === ",") { i++; continue; } if (s[i] === ")") i++; return l; } };
  const atom = () => { skip(); if (s[i] === "-") { i++; return -atom(); } if (s[i] === "+") { i++; return atom(); } if (s[i] === "(") { i++; return list()[0]; } let m = /^(min|max|clamp)\(/.exec(s.slice(i)); if (m) { i += m[0].length; const l = list(); return m[1] === "min" ? Math.min(...l) : m[1] === "max" ? Math.max(...l) : Math.max(l[0], Math.min(l[1], l[2])); } m = /^\d*\.?\d+(e-?\d+)?/.exec(s.slice(i)); if (!m) { i = s.length; return 0; } i += m[0].length; return +m[0]; };
  const mul = () => { let v = atom(); for (;;) { skip(); if (s[i] === "*") { i++; v *= atom(); } else if (s[i] === "/") { i++; v /= atom(); } else return v; } };
  const add = () => { let v = mul(); for (;;) { skip(); if (s[i] === "+") { i++; v += mul(); } else if (s[i] === "-") { i++; v -= mul(); } else return v; } };
  return add();
}
// ------------------------------------------------------------ Drawings
const INK = /^(fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|stroke-dashoffset|fill-opacity|stroke-opacity|fill-rule|opacity|color|transform|transform-origin|paint-order|font|font-size|font-family|font-weight|letter-spacing)$/;
const pictures = new Map();
function drawing(svg, vars, color) {
  const one = (el, vars, top) => {
    const r = rules(el)[""], own = varsOf(r, vars), css = []; for (const [k, v] of r) if (INK.test(k) && !(top && (k === "opacity" || k === "transform" || k === "color"))) { const f = fill(v, own); if (f !== null && f !== "") css.push(`${k}:${rems(f, root.rem)}`); }
    if (top) css.push(`color:${color}`);
    let a = ""; for (const [k, v] of el.attrs) if (!/^(class|aria-|data-|role|width|height)/.test(k)) a += ` ${k === "viewbox" ? "viewBox" : k}="${v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`;
    if (top) { const [, , w, h] = (el.getAttribute("viewBox") ?? "0 0 24 24").split(/[\s,]+/).map(Number); a += ` xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"`; }
    return `<${el.localName}${a} style="${css.join(";").replace(/"/g, "'")}">${el.childNodes.map((n) => (n instanceof Text_ ? n.data.replace(/&/g, "&amp;").replace(/</g, "&lt;") : one(n, own, false))).join("")}</${el.localName}>`;
  };
  const text = one(svg, vars, true); let url = pictures.get(text);
  if (!url) { if (pictures.size > 1500) pictures.clear(); url = `data:image/svg+xml;base64,${btoa(String.fromCharCode(...new TextEncoder().encode(text)))}`; pictures.set(text, url); }
  return url;
}
/** A canvas that is painted once is a picture like any other. */
function painting(c) {
  if (c.shot !== c.turns) { c.shot = c.turns; c.real.convertToBlob().then((b) => { c.url = URL.createObjectURL(b); news.some.add(c); }, () => {}); }
  return c.url ? `background:url("${c.url}") 0 0/100% 100% no-repeat;` : "";
}
// ------------------------------------------------------------ Looks
function varsOf(r, vars) {
  let own = null; for (const [k, v] of r) if (k[0] === "-" && k[1] === "-") (own ??= Object.create(vars))[k] = v;
  if (own) for (const k of Object.keys(own)) { const up = own[k]; if (up.includes("var(")) { const f = fill(up.includes(`var(${k}`) ? up.replaceAll(`var(${k}`, `var(--was${k}`) : up, Object.assign(Object.create(own), { [`--was${k}`]: vars[k] })); if (f === null) delete own[k]; else own[k] = f; } }
  return own ?? vars;
}
const seconds = (w) => (/^-?[\d.]+m?s$/.test(w) ? parseFloat(w) * (w.endsWith("ms") ? 0.001 : 1) : NaN);
const DROP = /^(content|display|fill|stroke\S*|paint-order|vector-effect|text-size-adjust|color-scheme|quotes|columns|column-\w+|break-inside|counter\S*|list-style\S*|outline\S*|text-wrap|hyphens|table-layout|border-collapse|direction)$/;
/** The style of one box. */
function written(el, m, vars, part) {
  let css = "", moving = null, name = "";
  for (const [k, raw] of m) {
    if (k[0] === "-" && k[1] === "-") continue; if (DROP.test(k) && k !== "column-gap") continue;
    let v = fill(raw, vars); if (v === null || v === "") continue; v = rems(v, root.rem); if (v.includes("url(assets/") || v.includes("url(../assets/")) v = v.replace(/url\((?:\.\.\/)?(assets\/[^)]+)\)/g, (_, f) => (art[f] ? `url("${art[f].url}")` : "none"));
    if (k === "font-family" || k === "font") v = v.replace(/ui-monospace|system-ui/g, (f) => (f[0] === "u" ? "monospace" : "sans-serif"));
    if (k === "animation" || k === "animation-name") moving = v; if (k === "animation" || k === "animation-name") name = v;
    css += `${k}:${v};`;
  }
  if (moving && moving !== "none") {
    const used = split(moving, ",").flatMap((a) => spaced(a).filter((w) => frames.has(w))), n = el.gen ? `-r${el.gen}` : "";
    if (n) for (const f of used) css = css.replace(new RegExp(`(animation(?:-name)?:[^;]*?)(?<![\\w-])${f}(?![\\w-])`), `$1${f}${n}`);
    for (const f of new Set(used)) css += `@keyframes ${f}${n}{${frames.get(f).map(([at, d]) => `${at}{${d.map(([k, v]) => [k, fill(v, vars)]).filter(([k, v]) => v !== null && !DROP.test(k)).map(([k, v]) => `${k}:${rems(v, root.rem)}`).join(";")}}`).join("")}}`;
    if (!part) { if (el.moves !== moving + n) { el.moves = moving + n; const w = spaced(split(moving, ",")[0]), t = w.map(seconds).filter((x) => !Number.isNaN(x)); el.ends = /\binfinite\b/.test(moving) ? 0 : performance.now() + 1000 * ((t[0] ?? 0) + (t[1] ?? 0)); el.playing = used[0]; } }
  } else if (!part) { if (el.moves) el.gen++; el.moves = null; el.ends = 0; }
  return css;
}
const ending = new Set();
const said = (v, el) => { const parts = v.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|attr\([^)]*\)/g); if (!parts) return null; return parts.map((p) => (p[0] === "a" ? el.getAttribute(p.slice(5, -1).trim()) ?? "" : p.slice(1, -1).replace(/\\([\da-f]{1,6}) ?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))))).join(""); };
const INLINE = /^inline/;
/** Works out how an element looks, and all it holds. */
function restyle(el, up) {
  const r = rules(el), m = r[""], vars = varsOf(m, up.vars), was = el.looks, look = { vars, display: fill(m.get("display") ?? "block", vars) ?? "block" };
  const of = (k) => { const v = m.get(k); return v === undefined ? undefined : fill(v, vars); };
  el.looks = look; el.deep = false; if (el.hasAttribute("hidden")) look.display = "none";
  if (look.display === "none") { if (el.moves) el.moves = null; el.ends = 0; for (const n of el.childNodes) if (n instanceof Element_) hush(n); return; }
  const color = of("color"); look.color = !color || color === "inherit" ? up.color : /currentcolor/i.test(color) ? up.color : color;
  const pe = of("pointer-events"); look.pe = !pe || pe === "inherit" ? up.pe : pe; look.z = parseFloat(of("z-index")) || 0; look.seen = of("visibility") !== "hidden" && (of("visibility") === "visible" || up.seen !== false);
  look.rolls = /auto|scroll/.test(of("overflow") ?? "") || /auto|scroll/.test(of("overflow-y") ?? ""); look.clips = look.rolls || /hidden|clip/.test(of("overflow") ?? ""); look.rollsX = /auto|scroll/.test(of("overflow-x") ?? "");
  look.r = r; let css = written(el, m, vars);
  let d = look.display; if (el.localName === "svg") { const [, , w, h] = (el.getAttribute("viewBox") ?? "0 0 24 24").split(/[\s,]+/).map(Number); d = d === "inline" ? "inline-block" : d; if (!(m.has("width") && m.has("height"))) css = `aspect-ratio:${w}/${h};` + css; css += `background:url("${drawing(el, vars, look.color)}") 50% 50%/contain no-repeat;`; }
  else if (el.localName === "img") { const p = art[el.getAttribute("src")]; if (p) css = `aspect-ratio:${p.w}/${p.h};${css}background:url("${p.url}") 50% 50%/100% 100% no-repeat;`; }
  else if (el instanceof Canvas_) { if (!el.id) css += painting(el); }
  look.css = `display:${d === "contents" ? "block" : d};${css}`; if (el.ends) ending.add(el);
  if (el === document.documentElement) look.css = `position:fixed;inset:0;pointer-events:none;${look.css}font-size:${root.rem}px;`;
  if (el.localName === "svg") return;
  for (const n of el.childNodes) if (n instanceof Element_) restyle(n, look);
}
/** What is not shown begins anew when it is shown again. */
function hush(el) { el.looks = { display: "none" }; el.moves = null; el.ends = 0; for (const n of el.childNodes) if (n instanceof Element_) hush(n); }
const TOP = { vars: {}, color: "#ffffff", pe: "auto", seen: true };
let round = 0;
/** Works out what has changed, without drawing it. */
export function looks() {
  if (!news.all && !news.some.size) return; round++;
  if (news.all) { news.all = false; news.some.clear(); const html = document.documentElement; const r = rules(html)[""], v = varsOf(r, {}); root.rem = pixels(fill(r.get("font-size") ?? "16px", v) ?? "16px"); restyle(html, TOP); stale = true; return; }
  const l = [...news.some]; news.some.clear();
  for (let el of l) { for (let p = el; p instanceof Element_; p = p.parentNode) if (p.localName === "svg") el = p; if (!el.isConnected || !el.looks || el.looks.display === "none") continue; if (el.deep || el.localName === "svg" || el.childNodes.length === 0) { const up = el.parentNode instanceof Element_ ? el.parentNode.looks : TOP; if (up?.vars) restyle(el, up); } else { const r = rules(el), k = el.looks; k.r = r; k.css = `display:${k.display === "contents" ? "block" : k.display};` + written(el, r[""], k.vars); if (el.ends) ending.add(el); } late.add(el); }
}
document.looks = looks;
// ------------------------------------------------------------ Boxes
let stale = true; const late = new Set();
export const told = { boxes: 0, made: 0, ms: 0, rounds: 0 };
const kill = (b) => { if (!b) return; told.boxes--; destroy(b); };
/** A box is only told what is another than before. */
function put(holder, key, css, text, extra) {
  let b = holder[key];
  if (!b) { told.boxes++; told.made++; b = holder[key] = { t: spawn({ inmine: true, style: css, at: [0, 0, 0, 0], size: [0, 0, 0], ...(text === undefined ? {} : { text }), ...extra }), css, text, kids: [] }; return b; }
  if (b.css !== css) b.t.style = b.css = css; if (b.text !== text) { b.text = text; if (text === undefined) delete b.t.text; else b.t.text = text; } return b;
}
const hang = (b, kids) => { if (kids.length === b.kids.length && kids.every((k, i) => k === b.kids[i])) return; b.kids = kids; b.t.children = kids; };
function drop(el) { for (const k of ["b", "before", "after", "track", "thumb"]) if (el.box_?.[k]) { kill(el.box_[k].t); } for (const w of el.words ?? []) (kill(w.b?.t), (w.b = null)); el.words = null; el.box_ = null; for (const n of el.childNodes) if (n instanceof Element_ && n.box_) drop(n); }
const lost = new Set();
/** The boxes that stand for an element in the list of its holder. */
function draw(el) {
  const k = el.looks; if (!k || k.display === "none") { if (el.box_) drop(el); return []; }
  const own = (el.box_ ??= {}); live.add(el);
  const tick = el instanceof Input_ && el.type === "checkbox", typed = el instanceof Input_ && el.type !== "range" && !tick; let kids = [], text;
  const pseudo = (name, key) => { const m = k.r?.[name], c = m?.get("content"); if (c === undefined || c === "none") { if (own[key]) { kill(own[key].t); own[key] = null; } return; } const vars = varsOf(m, k.vars), d = fill(m.get("display") ?? (/^(absolute|fixed)$/.test(m.get("position") ?? "") ? "block" : "inline"), vars); if (d === "none") { if (own[key]) { kill(own[key].t); own[key] = null; } return; } const t = said(fill(c, vars) ?? "", el); kids.push(put(own, key, `display:${d};${written(el, m, vars, true)}`, t || undefined).t); };
  if (el.localName === "svg" || el.localName === "img" || el instanceof Canvas_) { /* a picture */ }
  else if (tick) { text = el.checked ? "\u2713" : ""; const c = `display:inline-grid;place-items:center;flex:none;font:700 1em/1 sans-serif;border-radius:.25em;border:1px solid #8a6231;background:${el.checked ? "#dd9434" : "#0a0604"};color:#251402;cursor:pointer;`; if (!k.css.endsWith(c)) k.css += c; }
  else if (el instanceof Select_) { text = el.chosen?.textContent ?? ""; kids = [put(own, "after", "position:absolute;right:.55em;top:0;bottom:0;display:grid;place-items:center;font-size:.7em;opacity:.8;pointer-events:none;", "\u25bc").t]; kids.unshift(put(own, "before", "display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", text || "\u00a0").t); text = undefined; }
  else if (el instanceof Input_ && el.type === "range") {
    const m1 = k.r["-webkit-slider-runnable-track"], m2 = k.r["-webkit-slider-thumb"], share = (el.value - el.min) / (el.max - el.min || 1);
    if (!m1) { kids.push(put(own, "track", `position:absolute;left:0;right:0;top:50%;margin-top:-.2em;height:.4em;border-radius:.2em;background:linear-gradient(90deg,#dd9434 ${(share * 100).toFixed(1)}%,#3b2b1a 0);`).t, put(own, "thumb", `position:absolute;left:calc(${(share * 100).toFixed(2)}% - ${(share).toFixed(3)}em);top:50%;margin-top:-.5em;width:1em;height:1em;border-radius:50%;background:#ffcd74;box-shadow:0 1px 3px #000;`).t); if (!k.css.startsWith("min-height")) k.css = `min-height:1.2em;${k.css}`; }
    if (m1) kids.push(put(own, "track", `position:absolute;left:0;right:0;top:50%;margin-top:-${pixels(m1.get("height") ?? "0.5rem") / 2}px;${written(el, m1, k.vars, true)}`).t);
    if (m2) { const m = new Map(m2), w = pixels(m.get("width") ?? "1rem"), h = pixels(m.get("height") ?? "1rem"); m.delete("margin-top"); kids.push(put(own, "thumb", `position:absolute;left:calc(${(share * 100).toFixed(2)}% - ${(share * w).toFixed(1)}px);top:50%;margin-top:-${h / 2}px;${written(el, m, k.vars, true)}`).t); }
    k.css = `position:relative;${k.css}`;
  } else if (typed) {
    text = el.value; if (!text && document.activeElement !== el && el.placeholder) { const p = k.r.placeholder; text = el.placeholder; k.shown = k.css + (p ? written(el, p, k.vars, true) : "opacity:.6;"); } else k.shown = `white-space:${el.type === "textarea" ? "pre-wrap" : "pre"};${k.css}`;
  } else {
    pseudo("before", "before"); const nodes = el.childNodes, only = nodes.length === 1 && nodes[0] instanceof Text_ && k.r?.before?.get("content") === undefined && k.r?.after?.get("content") === undefined;
    if (only) { text = nodes[0].data; if (el.words) { for (const w of el.words) (kill(w.b?.t), (w.b = null)); el.words = null; } }
    else {
      const flex = /flex|grid/.test(k.display), words = new Set(), inline = (n) => n instanceof Element_ && INLINE.test(n.looks?.display ?? "") && !/^(absolute|fixed)$/.test(n.looks?.r?.[""].get("position") ?? "");
      nodes.forEach((n, i) => {
        if (n instanceof Element_) { kids.push(...draw(n)); return; }
        if (!n.data) return;
        if (!/[^\s]/.test(n.data) && !n.data.includes("\u00a0")) { if (flex || !(inline(nodes[i - 1]) && nodes.slice(i + 1).some((x) => (x instanceof Text_ ? /\S/.test(x.data) : inline(x))))) return; }
        words.add(n); kids.push(put(n, "b", flex ? "display:block" : "display:inline", n.data).t);
      });
      if (el.words) for (const w of el.words) if (!words.has(w) && w.b) { kill(w.b.t); w.b = null; } el.words = words;
    }
    pseudo("after", "after");
  }
  if (k.display === "contents") { if (own.b) { kill(own.b.t); own.b = null; } return kids; }
  const extra = {}; if (k.rolls || k.rollsX) extra.scroll = {}; if (typed) extra.textInput = {};
  const fresh = !own.b, b = put(own, "b", typed ? k.shown : k.css, text, extra);
  if ((k.rolls || k.rollsX) && !b.t.scroll) b.t.scroll = {}; if (fresh && el.scrollTop_) el.wants = [el.scrollTop_, 4];
  hang(b, kids); return [b.t];
}
let live = new Set(), before = new Set();
/** Called once a frame: what changed on the page changes on the glass. */
export function show() {
  const t = performance.now(); looks();
  if (stale) { stale = false; late.clear(); told.rounds++; const was = live; live = new Set(); draw(document.documentElement); for (const el of was) if (!live.has(el) && el.box_) drop(el); }
  else if (late.size) { for (const el of late) if (el.isConnected && el.looks?.display !== "none") draw(el); late.clear(); }
  const now = performance.now();
  for (const el of ending) if (!el.ends) ending.delete(el); else if (now >= el.ends) { el.ends = 0; ending.delete(el); if (el.isConnected) el.dispatchEvent(new Event_("animationend", { animationName: el.playing })); }
  for (const el of live) if (el.wants) { const s = el.box_?.b?.t.scroll; if (s) { const y = Math.max(0, Math.min(el.wants[0], s.end ?? 0)); if (s.y !== y) s.y = y; } if (--el.wants[1] <= 0) el.wants = null; }
  for (const el of live) if (el instanceof Input_ && !/^(range|checkbox)$/.test(el.type)) types(el);
  told.ms = performance.now() - t;
}
/** Who types: Spawn's own text field takes the keys, and the page hears what became of it. */
export const keyboard = { says: null, freed: 0 };
function types(el) {
  const b = el.box_?.b, s = b?.t.textInput; if (!s) return; const on = document.activeElement === el && el.offsetParent !== undefined;
  if (on && !s.focused) {
    // It had the keys and has lost them: that was Escape.
    // Unless it had them for no more than a moment: a mouse button let go elsewhere takes them away. Then it asks again.
    if (el.typed && performance.now() - el.asked < 700 && performance.now() - keyboard.freed > 700) { s.focused = true; return; }
    if (el.typed) { el.typed = false; const was = el.held; el.held = false; if (!was) { el.refused = true; return; } if (performance.now() - keyboard.freed > 400) keyboard.says("Escape"); if (document.activeElement === el) el.blur(); return; }
    if (el.refused) return; // Spawn did not give it the keys: a tap on it will.
    el.asked = performance.now(); // a field that has only just come may be deaf for a moment: it is asked again
    s.focused = true; const n = el.value.length, [a, z] = el.marks ?? [n, n]; s.start = Math.min(a, n); s.end = Math.min(z, n); el.marks = null; el.typed = true; return;
  }
  if (s.held) el.held = true;
  if (!on) { el.refused = el.held = false; if (s.focused) { if (el.typed) { s.focused = false; el.typed = false; } else { el.focus(); el.typed = true; } } return; }
  const raw = b.t.text ?? ""; if (raw === (b.text ?? "")) return;
  const one = el.type !== "textarea", enter = one && /[\r\n]/.test(raw); let v = one ? raw.replace(/[\r\n]+/g, "") : raw; if (el.maxLength >= 0) v = v.slice(0, el.maxLength);
  b.text = v; if (v !== raw) { b.t.text = v; s.start = s.end = Math.min(s.start, v.length); }
  if (v !== el.value) { el.value_ = v; el.dispatchEvent(new Event_("input")); } if (enter) keyboard.says("Enter");
}
// ------------------------------------------------------------ Places
document.rect = (el) => {
  // A rectangle in a drawing lies where the drawing's own measure puts it.
  if (el.localName === "rect") { const s = el.closest("svg"), [, , W, H] = (s?.getAttribute("viewBox") ?? "0 0 1 1").split(/[\s,]+/).map(Number), o = document.rect(s), a = (k) => +(el.attrs.get(k) ?? 0), x = o.left + (a("x") / W) * o.width, y = o.top + (a("y") / H) * o.height, w = (a("width") / W) * o.width, h = (a("height") / H) * o.height; return { x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }; }
  let b = el.box_?.b?.t; if (el === document.documentElement || el === document.body) return { x: 0, y: 0, left: 0, top: 0, right: glass.w, bottom: glass.h, width: glass.w, height: glass.h };
  if (!b) for (const n of el.parentNode ? [] : []) b = n; if (!b?.size || !b.at) return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  const w = b.size.x, h = b.size.y, x = b.at.x - w / 2, y = b.at.y - h / 2; return { x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
};
document.rolled = (el) => el.wants?.[0] ?? el.box_?.b?.t.scroll?.y ?? el.scrollTop_;
document.rolls = (el) => (el.box_?.b?.t.scroll?.end ?? 0) + el.clientHeight;
document.roll = (el, v) => { el.scrollTop_ = v; el.wants = [v, 4]; };
document.shows = (el) => { for (let p = el.parentElement; p; p = p.parentElement) if (p.looks?.rolls) { const a = el.getBoundingClientRect(), b = p.getBoundingClientRect(); if (a.top < b.top) p.scrollTop += a.top - b.top; else if (a.bottom > b.bottom) p.scrollTop += a.bottom - b.bottom; return; } };
/** What lies under a point: the last drawn, of those that take a pointer. */
export function under(x, y, el = document.documentElement) {
  const k = el.looks; if (!k || k.display === "none" || el.inert) return null; const r = k.display === "contents" ? null : document.rect(el), is = r && x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  if (r && k.clips && !is) return null;
  if (el.localName === "svg") { const r = [...el.all()].find((n) => n.localName === "rect" && n.attrs.get("fill") === "transparent"); if (r && is && k.seen) return r; }
  else { const l = el.children.map((c, i) => [c, c.looks?.z ?? 0, i]).sort((a, b) => b[1] - a[1] || b[2] - a[2]); for (const [c] of l) { const hit = under(x, y, c); if (hit) return hit; } }
  return is && k.pe !== "none" && k.seen && el !== document.documentElement ? el : null;
}
/** How the pointer looks over an element: its own word for it, or that of whoever holds it. */
export function pointerOver(el) {
  for (; el instanceof Element_; el = el.parentNode) { const v = el.looks?.r?.[""].get("cursor"), f = v && fill(v, el.looks.vars); if (f && f !== "inherit") return f; }
  return "default";
}
export function computed(el) {
  if (news.all) looks(); const get = (k) => { if (k === "font-size" && el === document.documentElement) return `${root.rem}px`; const m = rules(el)[""], vars = el.looks?.vars ?? varsOf(m, {}); let v = m.get(k); if (v === undefined && /^padding-/.test(k) && m.has("padding")) { const p = spaced(fill(m.get("padding"), vars) ?? "0"), i = ["top", "right", "bottom", "left"].indexOf(k.slice(8)); v = p[i] ?? p[i - 2] ?? p[0]; } if (v === undefined && k === "overflow-y") v = m.get("overflow"); v = v === undefined ? "" : fill(v, vars) ?? ""; return /^(padding|margin|width|height|left|right|top|bottom)/.test(k) && v ? `${pixels(v)}px` : v; };
  return new Proxy({}, { get: (_, k) => (k === "getPropertyValue" ? (n) => (n.startsWith("--") ? el.looks?.vars[n] ?? "" : get(n)) : get(String(k).replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()))) });
}
