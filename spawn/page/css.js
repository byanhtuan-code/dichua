// Reads the game's own style sheets and says what each element of the page looks like.
import { Element_, Text_, document, news } from "./dom.js";
export const glass = { w: 1280, h: 720, calm: false, coarse: false };
export const hovered = new Set(), active = new Set();
// ------------------------------------------------------------ Selectors
const known = new Map();
/** Lists of steps, the last one first: { how: the way to the next, tests: [...] }. */
export function parseSelector(text) {
  let out = known.get(text); if (out) return out;
  out = split(text, ",").map(one); known.set(text, out); return out;
}
function split(s, by) { const out = []; let deep = 0, q = "", from = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === "(" || c === "[") deep++; else if (c === ")" || c === "]") deep--; else if (c === by && !deep) { out.push(s.slice(from, i)); from = i + 1; } } out.push(s.slice(from)); return out.map((x) => x.trim()).filter(Boolean); }
function one(s) {
  const steps = []; let i = 0, how = null, tests = [], weight = [0, 0, 0], pseudo = "";
  const word = () => { const m = /^(?:[\w-]|[^\x00-\x7f])+/.exec(s.slice(i)); i += m[0].length; return m[0]; };
  const args = () => { let d = 1, j = i + 1; while (d) { if (s[j] === "(") d++; else if (s[j] === ")") d--; j++; } const t = s.slice(i + 1, j - 1); i = j; return t; };
  const heavy = (l) => { let best = [0, 0, 0]; for (const x of l) if (cmp(x.weight, best) > 0) best = x.weight; weight = weight.map((w, k) => w + best[k]); };
  while (i < s.length) {
    const c = s[i];
    if (/[\s>+~]/.test(c)) { let w = " "; while (i < s.length && /[\s>+~]/.test(s[i])) { if (s[i] !== " " && s[i] !== "\n" && s[i] !== "\t") w = s[i]; i++; } if (tests.length || steps.length) steps.push({ tests, how }); how = w; tests = []; continue; }
    if (c === "*" || c === "&") { i++; continue; }
    if (c === "#") { i++; const v = word(); tests.push({ k: "id", v }); weight[0]++; }
    else if (c === ".") { i++; const v = word(); tests.push({ k: "class", v }); weight[1]++; }
    else if (c === "[") { const j = s.indexOf("]", i), m = /^([\w-]+)\s*(?:([~|^$*]?=)\s*["']?([^"']*)["']?)?$/.exec(s.slice(i + 1, j).trim()); i = j + 1; tests.push({ k: "attr", n: m[1], op: m[2], v: m[3] }); weight[1]++; }
    else if (c === ":") {
      i++; const two = s[i] === ":"; if (two) i++; const n = word(), a = s[i] === "(" ? args() : null;
      if (two || n === "before" || n === "after") { pseudo = n; weight[2]++; continue; }
      if (n === "not" || n === "is" || n === "where") { const l = parseSelector(a); tests.push({ k: n === "not" ? "not" : "is", l }); if (n !== "where") heavy(l); }
      else if (n === "has") { const l = split(a, ",").map((x) => { const w = /^[>+~]/.exec(x)?.[0] ?? " "; return { w, s: one(x.replace(/^[>+~]\s*/, "")) }; }); tests.push({ k: "has", l }); heavy(l.map((x) => x.s)); }
      else { weight[1]++; tests.push({ k: "state", n, a: a && nth(a) }); }
    } else { const v = word().toLowerCase(); tests.push({ k: "tag", v }); weight[2]++; }
  }
  steps.push({ tests, how }); return { steps: steps.reverse(), weight, pseudo };
}
const nth = (a) => { a = a.replace(/\s/g, ""); if (a === "odd") return [2, 1]; if (a === "even") return [2, 0]; const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(a); return m ? [m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : +m[1], +(m[2] ?? 0)] : [0, +a]; };
const isNth = (i, [a, b]) => (a === 0 ? i === b : (i - b) / a >= 0 && Number.isInteger((i - b) / a));
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
function test(el, t, root) {
  switch (t.k) {
    case "id": return el.attrs.get("id") === t.v;
    case "class": return el.names.has(t.v);
    case "tag": return el.localName === t.v;
    case "attr": { const v = t.n === "class" ? el.className : el.attrs.get(t.n); if (v === undefined) return false; switch (t.op) { case undefined: return true; case "=": return v === t.v; case "^=": return v.startsWith(t.v); case "$=": return v.endsWith(t.v); case "*=": return v.includes(t.v); case "~=": return v.split(/\s+/).includes(t.v); default: return false; } }
    case "not": return !t.l.some((x) => matches(el, x, root));
    case "is": return t.l.some((x) => matches(el, x, root));
    case "has": return t.l.some(({ w, s }) => { if (w === "+") { const n = el.nextElementSibling; return !!n && matches(n, s, el); } if (w === ">") return el.children.some((n) => matches(n, s, el)); if (w === "~") { const l = el.parentNode?.children ?? []; return l.slice(l.indexOf(el) + 1).some((n) => matches(n, s, el)); } for (const n of el.all()) if (matches(n, s, el)) return true; return false; });
    case "state": switch (t.n) {
      case "root": return el === document.documentElement; case "scope": return el === root;
      case "focus": case "focus-visible": return document.activeElement === el; case "focus-within": return el.contains(document.activeElement) && document.activeElement !== document.body;
      case "hover": return hovered.has(el); case "active": return active.has(el); case "disabled": return el.disabled; case "enabled": return !el.disabled; case "checked": return el.attrs.has("checked"); case "open": return el.attrs.has("open"); case "read-only": return el.attrs.has("readonly");
      case "empty": return !el.childNodes.length;
      case "first-child": return el.parentNode?.children[0] === el; case "last-child": return el.parentNode?.children.at(-1) === el; case "only-child": return el.parentNode?.children.length === 1;
      case "nth-child": return isNth((el.parentNode?.children.indexOf(el) ?? -1) + 1, t.a); case "nth-last-child": { const l = el.parentNode?.children ?? []; return isNth(l.length - l.indexOf(el), t.a); }
      default: return false;
    }
  }
}
export function matches(el, sel, root) { return sel.pseudo === "" && from(el, sel.steps, 0, root); }
function from(el, steps, i, root) {
  const st = steps[i]; for (const t of st.tests) if (!test(el, t, root)) return false;
  if (i === steps.length - 1) return true;
  const up = (n) => (n instanceof Element_ ? n : null);
  switch (st.how) {
    case ">": { const p = up(el.parentNode); return !!p && from(p, steps, i + 1, root); }
    case "+": { const p = el.previousElementSibling; return !!p && from(p, steps, i + 1, root); }
    case "~": { for (let p = el.previousElementSibling; p; p = p.previousElementSibling) if (from(p, steps, i + 1, root)) return true; return false; }
    default: { for (let p = up(el.parentNode); p; p = up(p.parentNode)) if (from(p, steps, i + 1, root)) return true; return false; }
  }
}
// ------------------------------------------------------------ Sheets
const byId = new Map(), byClass = new Map(), byTag = new Map(), rest = []; let rows = 0;
export const frames = new Map();
const says = (body) => { const out = []; for (const d of split(body, ";")) { const i = d.indexOf(":"); if (i < 1) continue; const k = d.slice(0, i).trim(); let v = d.slice(i + 1).trim(), hard = false; if (/!important$/.test(v)) { hard = true; v = v.replace(/\s*!important$/, ""); } if ((k.startsWith("-webkit-") && !/^-webkit-(text-stroke|line-clamp|box-orient)$/.test(k)) || /^(all|isolation|mix-blend-mode|text-rendering|font-variant\S*|font-stretch|font-kerning|font-feature-settings|outline-offset|contain|scroll-\S+|mask|touch-action|accent-color|overscroll-behavior|scrollbar-\w+|will-change|text-size-adjust|appearance|container-type|resize)$/.test(k)) continue; out.push([k, v, hard]); } return out; };
export const holds = (q) => split(q, ",").some((one) => one.split(/\band\b/).every((t) => {
  const m = /\(\s*([\w-]+)\s*(?::\s*([^)]+))?\)/.exec(t); if (!m) return !/\bprint\b/.test(t); const [, f, v = ""] = m, n = /\//.test(v) ? eval_(v) : parseFloat(v) * (/r?em\s*$/.test(v) ? 16 : 1);
  switch (f) { case "max-width": return glass.w <= n; case "min-width": return glass.w >= n; case "max-height": return glass.h <= n; case "min-height": return glass.h >= n; case "max-aspect-ratio": return glass.w / glass.h <= n; case "min-aspect-ratio": return glass.w / glass.h >= n; case "orientation": return (v.trim() === "portrait") === glass.h >= glass.w; case "prefers-reduced-motion": return (v.trim() === "reduce") === glass.calm; case "pointer": case "any-pointer": return (v.trim() === "coarse") === glass.coarse; case "hover": return (v.trim() === "hover") !== glass.coarse; default: return false; }
}));
const eval_ = (v) => { const [a, b] = v.split("/").map(Number); return a / b; };
export function sheet(text) { read(text.replace(/\/\*[^]*?\*\//g, ""), []); }
function read(s, media) {
  let i = 0;
  while (i < s.length) {
    const j = s.indexOf("{", i); if (j < 0) break; const head = s.slice(i, j).trim(); let d = 1, k = j + 1; while (d && k < s.length) { if (s[k] === "{") d++; else if (s[k] === "}") d--; k++; } const body = s.slice(j + 1, k - 1); i = k;
    if (head.startsWith("@keyframes")) { const l = []; for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) l.push([m[1].trim(), says(m[2])]); frames.set(head.slice(10).trim(), l); }
    else if (head.startsWith("@media")) read(body, [...media, head.slice(6).trim()]);
    else if (head[0] === "@") continue;
    else { const d = says(body); for (const sel of parseSelector(head)) { const r = { sel, d, n: rows++, media }; const t = sel.steps[0].tests, a = t.find((x) => x.k === "id"), b = t.find((x) => x.k === "class"), c = t.find((x) => x.k === "tag"); const put = (m, v) => { if (!m.has(v)) m.set(v, []); m.get(v).push(r); }; a ? put(byId, a.v) : b ? put(byClass, b.v) : c ? put(byTag, c.v) : rest.push(r); } }
  }
}
sheet(`b,strong,h1,h2,h3,h4{font-weight:bold} em,i,cite{font-style:italic} span,b,strong,em,i,small,kbd,a,label,output,q,cite,code,u,svg{display:inline} button,input,textarea,canvas,select{display:inline-block} select{position:relative;padding-right:1.6em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer} img{display:inline-block} head,style,script,noscript,meta,link,title,option,template{display:none !important} dialog:not([open]){display:none} dialog{position:fixed;inset:0;margin:auto;width:fit-content;height:fit-content;max-height:calc(100vh - 2em);overflow:auto;z-index:61} .backdrop_{position:fixed;inset:0;z-index:60;background:rgb(6 4 2 / .55)} details:not([open])>*:not(summary){display:none} details[open]>*+*{margin-top:.6em} table{display:table} thead{display:table-header-group} tbody{display:table-row-group} tr{display:table-row} th,td{display:table-cell} th{font-weight:bold;text-align:center} button{text-align:center} small{font-size:0.83em} h1{font-size:2em} h2{font-size:1.5em} h3{font-size:1.17em} code,kbd{font-family:monospace}`);
// ------------------------------------------------------------ Looks
const four = (v) => { const p = spaced(v); return [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]; };
export function spaced(s) { const out = []; let d = 0, from = 0; for (let i = 0; i <= s.length; i++) { const c = s[i]; if (c === "(") d++; else if (c === ")") d--; if (i === s.length || (d === 0 && /\s/.test(c))) { if (i > from) out.push(s.slice(from, i)); from = i + 1; } } return out; }
/** var() filled in. Null if one is missing and has no other word. */
export function fill(v, vars) {
  for (let at; (at = v.indexOf("var(")) >= 0;) { let d = 1, e = at + 4; while (d && e < v.length) { if (v[e] === "(") d++; else if (v[e] === ")") d--; e++; } const inner = v.slice(at + 4, e - 1), c = inner.indexOf(","), name = (c < 0 ? inner : inner.slice(0, c)).trim(); let to = vars[name]; if (to === undefined) { if (c < 0) return null; to = inner.slice(c + 1).trim(); } v = v.slice(0, at) + to + v.slice(e); }
  return v;
}
/** rem means the page's letters, which here are not always 16 pixels high. */
export const rems = (v, rem) => (v.includes("rem") ? v.replace(/(-?(?:\d+\.?\d*|\.\d+))rem\b/g, (_, n) => `${+(n * rem).toFixed(3)}px`) : v);
const PSEUDO = ["", "before", "after", "placeholder", "-webkit-slider-runnable-track", "-webkit-slider-thumb"];
const gathered = [];
/** Everything the sheets say about an element: one Map for itself, one each for what comes before and after. */
export function rules(el) {
  gathered.length = 0; const take = (l) => { if (l) for (const r of l) if (r.media.every(holds) && from(el, r.sel.steps, 0)) gathered.push(r); };
  const id = el.attrs.get("id"); if (id) take(byId.get(id)); for (const c of el.names) take(byClass.get(c)); take(byTag.get(el.localName)); take(rest);
  gathered.sort((a, b) => cmp(a.sel.weight, b.sel.weight) || a.n - b.n);
  const out = {}, hard = {};
  for (const r of gathered) { const p = r.sel.pseudo; if (!PSEUDO.includes(p)) continue; const m = (out[p] ??= new Map()); for (const [k, v, h] of r.d) { if (h) (hard[p] ??= []).push([k, v]); m.delete(k); m.set(k, v); } }
  out[""] ??= new Map(); for (const [k, v] of el.own) { out[""].delete(k); out[""].set(k, v); }
  for (const p in hard) for (const [k, v] of hard[p]) { out[p].delete(k); out[p].set(k, v); }
  return out;
}
export { cmp, four, split };
