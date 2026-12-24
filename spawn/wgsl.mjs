// Takes what is needed out of INSTAR's own shaders and puts it into the words Spawn knows.
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL(`../crates/client/src/shaders/${f}.wgsl`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** Everything at the top of a file: name -> text. */
function pieces(src) {
  src = src.replace(/\/\/[^\n]*/g, '');
  const out = new Map(); let i = 0;
  const head = /\s*((?:@\w+(?:\([^)]*\))?\s*)*)(fn|struct|const|var(?:<[^>]*>)?)\s+(\w+)/y;
  while (true) {
    head.lastIndex = i; const m = head.exec(src);
    if (!m) { const r = src.slice(i).trim(); if (r && r !== ';') { if (r[0] === ';') { i = src.indexOf(';', i) + 1; continue; } throw new Error('Do not understand: ' + r.slice(0, 80)); } break; }
    let j = head.lastIndex;
    if (m[2] === 'fn' || m[2] === 'struct') { j = src.indexOf('{', j); let d = 0; do { if (src[j] === '{') d++; if (src[j] === '}') d--; j++; } while (d); }
    else j = src.indexOf(';', j) + 1;
    const text = src.slice(m.index, j).trim().replace(/@(vertex|fragment|compute|invariant|workgroup_size\([^)]*\)|group\(\d+\)|binding\(\d+\)|location\(\d+\)|builtin\(\w+\)|interpolate\([^)]*\))\s*/g, '');
    out.set(m[3], { kind: m[2], text }); i = j;
  }
  return out;
}
const words = (t) => new Set(t.match(/[A-Za-z_]\w*/g));
const SAMPLERS = { smp: 'linearSampler', smp_l: 'linearSampler', smp_rep: 'repeatSampler', smp_cmp: 'shadowSampler' };
/** Where Spawn has it otherwise. Each has to be there, or the game has changed and this file has to follow. */
const OTHER = {
  lighting: [
    ['textureSampleLevel(env_map, smp_rep, ', 'env_at('], ['textureSampleLevel(fow_map, smp, ', 'fow_at('], ['height_map', 'inHeight'], ['dapple_map', 'inDapple'], ['shadow_map', 'inShade'],
    ['let c = frame.light_vp * vec4f(q, 1.0);', 'let c = lit_seat(frame.light_vp * vec4f(q, 1.0));'], ['let c = frame.light_vp * vec4f(p, 1.0);', 'let c = lit_seat(frame.light_vp * vec4f(p, 1.0));'],
    [/if \(frame\.opts\.x > 0\.5\) \{\s*ao \*= textureSampleLevel\(ssao_map[^}]*\}/, ''],
  ],
  model: [[/\binsts\[(idx)\]/g, 'inst_of($1)']],
  model_fs: [['textureSample(tex_c, smp_rep, ', 'skin_c('], ['textureSample(tex_n, smp_rep, ', 'skin_n('], [/\binsts\[(o\.inst)\]/g, 'inst_of($1)']],
  terrain: [
    [/textureLoad\(ground_id, (clamp\(.*?, hi\)), 0\)\.r/g, 'ground_at($1)'], ['textureSampleLevel(ground_c, smp_rep, ', 'ground_soft('], ['textureSampleGrad(ground_c, smp_rep, ', 'ground_c_at('], ['textureSampleGrad(ground_n, smp_rep, ', 'ground_n_at('],
    ['textureSampleLevel(fow_map, smp, ', 'fow_at('], ['let c = chunks[ci];\n    let q', 'let c = chunks[ci + u32(inNums.x)];\n    let q'],
  ],
  decal: [[/\bdecals\[([\w.]+)\]/g, 'decal_of($1)'], ['textureSample(leaf_c, smp_rep, ', 'leaf_c_at('], ['textureSample(leaf_n, smp_rep, ', 'leaf_n_at('], ['textureSampleLevel(leaf_c, smp, ', 'leaf_soft(']],
  post: [['var c = tap(o.uv);\n    if (frame.focus.y', 'var c = smoothed(o.uv) * shade_of(o.uv);\n    if (frame.focus.y'], ['textureSampleLevel(bloom, smp_l, o.uv, 0.0).rgb', 'glow'], ['frame.screen.z * 2.0', 'inNums.y * 2.0'], ['frame.screen.w * 2.0', 'inNums.z * 2.0']],
};
/** The roots and all they need, every name with `in_` before it. `own` replaces pieces of the game. */
export function carry(files, roots, own) {
  const all = new Map();
  for (const [f, names] of files) {
    let src = read(f);
    for (const [from, to] of OTHER[f] ?? []) { const was = src; src = typeof from === 'string' ? src.split(from).join(to) : src.replace(from, to); if (src === was) throw new Error(`${f}: not there: ${from}`); }
    // Corners stay in the world, Spawn's camera takes them from there. What is hidden falls into one point.
    src = src.replace(/frame\.view_proj \* /g, '').replace(/vec4f\(0\.0, 0\.0, -2\.0, 1\.0\)/g, 'vec4f(frame.eye.xyz, 1.0)');
    for (const [from, to] of Object.entries(names ?? {})) src = src.replace(new RegExp(`\\b${from}\\b`, 'g'), to);
    for (const [k, v] of pieces(src)) { if (all.has(k) && all.get(k).text !== v.text) throw new Error(`${f}: a second ${k}`); all.set(k, v); }
  }
  for (const [k, v] of pieces(own)) all.set(k, v);
  const need = new Set(), go = (k) => { if (need.has(k)) return; need.add(k); const t = all.get(k).text; for (const w of words(t)) if (all.has(w) && w !== k && (all.get(w).kind !== 'fn' || new RegExp(`\\b${w}\\(`).test(t))) go(w); };
  for (const r of roots) { if (!all.has(r)) throw new Error('No such piece: ' + r); go(r); }
  for (const s of Object.keys(SAMPLERS)) need.delete(s);
  // Pictures that Spawn has by our name are not said again.
  const text = [...all].filter(([k, v]) => need.has(k) && !(/^in[A-Z]/.test(k) && /^var \w+: texture/.test(v.text))).map(([, v]) => (v.kind === 'fn' ? '@diagnostic(off, derivative_uniformity) ' : '') + v.text);
  const left = text.filter((t) => /^var \w+: (texture|sampler)/.test(t)); if (left.length) throw new Error('Pictures of the game that nothing stands for: ' + left.join(' '));
  // The fields of a struct keep their names.
  return text.map((t) => t.replace(/^struct/.test(t) ? /(?<!\.)\b[A-Za-z_]\w*\b(?!\s*:)/g : /(?<!\.)\b[A-Za-z_]\w*\b/g, (w) => SAMPLERS[w] ?? (need.has(w) && !/^in[A-Z]/.test(w) ? 'in_' + w : w))).join('\n');
}
