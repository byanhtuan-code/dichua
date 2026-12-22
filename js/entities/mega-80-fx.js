/* Mega 80 Shell Spin effect, v70 (frozen and accepted by the owner, 14.11.2026). Presentation only: draws on the canvas, changes nothing in the world.
 * Classic-script port of reports/mega9f-fbf-80-v70-20261114/effect.mjs (sha256 3c6317668cc4f99a1bf8361bf4fe85329221248969ecb2b8e02b041ce4360662):
 * the body between the BEGIN/END markers is that file with the "export " keywords removed and nothing else changed.
 * Original PokéTide render code, 2026; drawn on our own art grid, no third-party pixels. Off by default: js/entities/mega-80-scene.js decides when it runs. */
G.Mega80FX = (() => {
/* BEGIN effect.mjs v70 */
// FBF 80 v16 (Mega 9e, 13.11): Shell Spin rebuilt 1:1 from reports/mega-80-reference-study-20261113 (own render, nothing copied).
// Everything pixel-like is drawn on the reference ART GRID: one art pixel = 2 world units (6.4 canvas px at camera scale 3.2), nearest, no AA.
// Shell: 8-spike ball, spin eased from 6.4 to 10.4 deg/frame (per-frame phase table measured by track.cjs on the reference), five tones
// #1d1530 #4a3f66 #8472a6 #c4b5e2 #f8f2ff, light fixed at the upper left. Ring: 19-frame sawtooth pulse, tiles #0a2a5a #6ab0ff #c8e4ff.
// v17: cell edges snapped to whole canvas pixels (no AA seams); shading = soft blotches; ring/pool/mud/dots on the grid.
// Droplets: the two reference sprites (3x4 and 5x6) redrawn as our own arrays, ~6 frame pops on an annulus. Pool and mud stay soft.
const enabled = false, registered = false, nativeReady = false;
const formKey = '80/f/0001', effectId = 'mega28-shell-spin';
const DURATION = 3.60;      // age 0 = reference frame 22 (first shell frame); 60 fps
const SCALE = 0.96;

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
function h(i, salt = 0) { let n = Math.imul((i | 0) + 0x9e3779b9, 0x85ebca6b) ^ Math.imul((salt | 0) + 0xc2b2ae35, 0x27d4eb2f); n ^= n >>> 15; n = Math.imul(n, 0x2c1b3c6d); n ^= n >>> 12; return ((n >>> 0) % 100000) / 100000; }
const AP = 2;                                   // art pixel in world units
const GX = 0.24, GY = -0.36;                    // grid phase relative to the feet (measured: x 5.65, y 2.05 canvas px)
const TONE = ['#1d1530', '#4a3f66', '#8472a6', '#c4b5e2', '#f8f2ff'];
const SHELL_UP = [0, -122 / 3.2];               // shell centre relative to feet (world), measured centroid (639,278) vs feet (640,400)
const FACET = 0.14;                             // amplitude of the straight facet blocks added on top of the v19 blotch shading
const THICK_LR = false;                          // v36: thicker lower-right outline off (outline share target ~13%)
const RT = 24, RV = 15.6, PEXP = 2.8;         // tip / valley radius in art px
const LIGHT_AZ = -135;                          // screen-space light azimuth, upper left
const SPIN = [27.8,34.2,41.1,48.2,56.2,64,72.8,81.7,90.8,100.8,110.7,121,132,142.1,153.1,162.9,174.1,184.6,195,205.3,215.4,226.2,236.5,247.6,257.8,268.3,278.4,289.2,299.9,310.5,320.5,331.1,342.9,352.4,362.7,373,384.4,394.4,404.9,415.3,425.9,436.7,446.7,457.8,468.1,478.2,488.8,499.4,510.4,520.3,530.7,541.6,552.2,562.2,573.2,583.5,594,604.4,615.1,626.4,636,645.8,657.3,667.7,677.7,688.1,699.5,709.5,720.2,730.5,741,751.3,762,772.6,783.3,793.1,804.1,814.6,825.3,835.1,845.9,856.5,866.8,877.2,888.4,899,909.1,919,930.1,941.1,951.1,961.2,973,982.4,992.9,1003.7,1014.5,1024.5,1034.8,1045.6,1056.5,1066.5,1077.2,1087.8,1098.8,1108.4,1119.1,1129.5,1140.9,1150.5,1160.8,1171.3,1182.2,1192.9,1202.9,1213.8,1224.7,1234.4,1245.2,1255.9,1266.3,1276.3,1287.7,1297.8,1307.8,1318.5,1329.8,1339.5,1350.1,1360.7,1371.3,1381.8,1392.2,1403,1413.7,1423.4,1434.2,1444.6,1455.7,1465.2,1476.1,1486.4,1497.4,1507.7,1518.2,1528.8,1539.4,1549.7,1560.5,1571.1,1581.4,1591.2,1602.8,1612.7,1623.3,1633.5,1644.8,1654.7,1665.2,1676.3,1686.6,1697,1707.5,1718,1728.9,1738.6,1749.2,1759.7,1770.9,1780.9,1791.4,1801,1811.7,1823.2,1833.5,1844.1,1854.4,1864.5,1875.7,1918.6,1963.1,2005.7,2045.4,2046.3,2050,2062.3,2068.7,2069];
const F_END = 209, FPS = 60;
const RESETS = [21, 40, 59, 78, 96, 115, 134, 153, 172, 190];   // ring pulse restarts (reference frames, measured)
const DROP_S = ['.#.', '#w#', '#o#', '.#.'];
const DROP_B = ['..#..', '.#o#.', '#owo#', '#oWw#', '#ooo#', '.###.'];
const DCOL = { '#': '#0a2a5a', o: '#6ab0ff', w: '#c8e4ff', W: '#ffffff' };

function timeline(age) { const f = 22 + age * FPS; return { f, shell: f < 233 ? 1 : 0, ring: f < 223 ? 1 : 0, ghost: f >= 209 && f < 233 ? 1 : 0 }; }

function spinPhase(f) {            // degrees, f in reference frames (can be fractional)
  const i = f - 22, n = SPIN.length;
  if (i <= 0) return SPIN[0] + i * 6.4;
  if (i >= n - 1) return SPIN[n - 1] + (i - (n - 1)) * 10.4;
  const a = Math.floor(i), t = i - a; return SPIN[a] * (1 - t) + SPIN[a + 1] * t;
}

// plan(ev, age, o) -> {ground(ctx, light), above(ctx, light)}; ev = {x,y: host feet centre (world)}
function plan(ev, age, o = {}) {
  if (!(age >= 0 && age < DURATION) || o.hidden || o.ghost || o.reduceMotion || o.alpha === 0) return null;
  const T = timeline(age), A = o.alpha ?? 1, f = T.f, PS = o.passScale ?? 3.2;
  const fx = Math.round(ev.x), fy = Math.round(ev.y);
  // art-grid cell(s); edges are snapped to whole canvas pixels so neighbouring cells abut without antialiasing seams
  const rect = (ctx, i, j, w = 1, hh = 1) => {
    const x0 = Math.round((fx + GX + i * AP) * PS) / PS, x1 = Math.round((fx + GX + (i + w) * AP) * PS) / PS;
    const y0 = Math.round((fy + GY + j * AP) * PS) / PS, y1 = Math.round((fy + GY + (j + hh) * AP) * PS) / PS;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  };
  const scx = (SHELL_UP[0] - GX) / AP, scy = (SHELL_UP[1] - GY) / AP;                                          // shell centre in cells
  const RING_DY = 13 / 3.2 / AP;                                                                                // ring centre below the feet, cells
  // ---- shell geometry (rotating 8-spike star); from f204 it splits into two halves that slide apart and fade
  const ph = o.shellPhase ?? spinPhase(f), gapC = f < 203.5 ? 0 : Math.round(5.5 + (f - 204) * 0.9);
  const shellA = f < 212 ? 1 : f < 214 ? 1 - (f - 212) * 0.19 : f < 220 ? 0.62 : clamp(0.52 * (1 - (f - 220) / 13)), dropA = f < 226 ? 1 : clamp(1 - (f - 226) / 7);
  const radius = (ang) => { const rel = (((ang - ph) % 45) + 45) % 45, d = Math.min(rel, 45 - rel); return RV + (RT - RV) * Math.pow(1 - d / 22.5, PEXP); };
  const insideAt = (i, j) => { const dx = i + 0.5 - scx, dy = j + 0.5 - scy; return Math.hypot(dx, dy) <= radius(Math.atan2(dy, dx) * 180 / Math.PI); };
  // smooth value noise in the shell's own (rotating) frame: soft blotches that turn with the shell
  const cph = Math.cos(-ph * Math.PI / 180), sph = Math.sin(-ph * Math.PI / 180);
  const vn = (u, v) => { const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv); const a = h(iu * 57 + iv, 41), b = h((iu + 1) * 57 + iv, 41), c = h(iu * 57 + iv + 1, 41), d = h((iu + 1) * 57 + iv + 1, 41); return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv; };
  function tone(i, j) {
    const dx = i + 0.5 - scx, dy = j + 0.5 - scy, r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) * 180 / Math.PI;
    const R = radius(ang), t = clamp(r / Math.max(1, R)), rel = (((ang - ph) % 45) + 45) % 45, side = rel < 22.5 ? 1 : -1, d = Math.min(rel, 45 - rel);
    const tipAng = ang - (rel < 22.5 ? rel : rel - 45), ks = ((Math.round((tipAng - ph) / 45) % 8) + 8) % 8;
    const lx = (dx * cph - dy * sph) / 3.2, ly = (dx * sph + dy * cph) / 3.2;                 // shell-frame coordinates for the blotch noise
    // light fixed in screen space: bright dome at the upper left, shadow toward the lower right
    const dome = clamp(1 - Math.hypot(dx + 7, dy + 7) / 24), shade = clamp((dx + dy) / (1.3 * RT));
    const half = Math.floor(((((ang - ph) % 360) + 360) % 360) / 22.5), sec = ((half % 16) + 16) % 16, band = t < 0.34 ? 0 : t < 0.62 ? 1 : t < 0.84 ? 2 : 3;
    let b = 0.42 + 0.20 * dome - 0.16 * shade + ((vn(lx * 1.0 + 20, ly * 1.0 + 20) - 0.5) * 0.42 + 0) + side * 0.05 + (h(ks, 77) - 0.5) * 0.04 + (h(sec * 5 + band, 61) - 0.5) * FACET * 0.5;
    if (d < 1.2 && t > 0.25) b += 0.04;                                                       // ridge line
    b += 0.10 * Math.cos((tipAng - LIGHT_AZ) * Math.PI / 180) * (t > 0.35 ? 1 : 0.3);       // spikes that point toward the light are a little lighter
    if (d > 21.4 && t > 0.3) b -= 0.18;                                                       // valley fold line
    const sx = dx * 0.819 - dy * 0.574, sy = dx * 0.574 + dy * 0.819;                           // crisp diagonal streak through the centre, lower left to upper right as in the reference
    if (Math.abs(sy) < 0.55 && Math.abs(sx) < 15) b += 0.13;
    else if (Math.abs(sx) < 17 && ((Math.abs(sy) > 1.6 && Math.abs(sy) < 3.4) || (Math.abs(sy) > 6.2 && Math.abs(sy) < 7.6))) b -= 0.20;
    if (r < 2.4) b = ((i + j) & 1) ? 0.92 : 0.5;                                              // dithered core
    return b < 0.44 ? 1 : b < 0.55 ? 2 : b < 0.69 ? 3 : 4;
  }
  // ---- two-layer split of the v26 shading (same terms, grouped by what they depend on) ----
  // rotating part: depends on the shell frame (noise, facets, per-spike jitter, ridge, spike-light term, valley fold)
  function rotB(i, j) {
    const dx = i + 0.5 - scx, dy = j + 0.5 - scy, r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) * 180 / Math.PI;
    const R = radius(ang), t = clamp(r / Math.max(1, R)), rel = (((ang - ph) % 45) + 45) % 45, side = rel < 22.5 ? 1 : -1, d = Math.min(rel, 45 - rel);
    const tipAng = ang - (rel < 22.5 ? rel : rel - 45), ks = ((Math.round((tipAng - ph) / 45) % 8) + 8) % 8;
    const lx = (dx * cph - dy * sph) / 3.2, ly = (dx * sph + dy * cph) / 3.2;
    const half = Math.floor(((((ang - ph) % 360) + 360) % 360) / 22.5), sec = ((half % 16) + 16) % 16, band = t < 0.34 ? 0 : t < 0.62 ? 1 : t < 0.84 ? 2 : 3;
    let b = 0.42 + ((vn(lx * 1.0 + 20, ly * 1.0 + 20) - 0.5) * 0.42 + 0) + side * 0.05 + (h(ks, 77) - 0.5) * 0.04 + (h(sec * 5 + band, 61) - 0.5) * FACET * 0.5;
    if (d < 1.2 && t > 0.25) b += 0.04;
    b += 0.10 * Math.cos((tipAng - LIGHT_AZ) * Math.PI / 180) * (t > 0.35 ? 1 : 0.3);
    if (d > 21.4 && t > 0.3) b -= 0.18;
    return b;
  }
  // screen-fixed light part: dome (upper left), shade (lower right), the thin diagonal streak and its side bands, the dithered core
  function lightAt(i, j) {
    const dx = i + 0.5 - scx, dy = j + 0.5 - scy, r = Math.hypot(dx, dy);
    if (r < 2.4) return { L: 0, core: ((i + j) & 1) ? 0.92 : 0.5 };
    const dome = clamp(1 - Math.hypot(dx + 7, dy + 7) / 24), shade = clamp((dx + dy) / (1.3 * RT));
    let L = 0.20 * dome - 0.16 * shade;
    const sx = dx * 0.819 - dy * 0.574, sy = dx * 0.574 + dy * 0.819;
    if (Math.abs(sy) < 0.55 && Math.abs(sx) < 15) L += 0.13;
    else if (Math.abs(sx) < 17 && ((Math.abs(sy) > 1.6 && Math.abs(sy) < 3.4) || (Math.abs(sy) > 6.2 && Math.abs(sy) < 7.6))) L -= 0.20;
    return { L, core: null };
  }
  const quant = b => b < 0.44 ? 1 : b < 0.55 ? 2 : b < 0.69 ? 3 : 4;
  const FB = [0, 0.38, 0.495, 0.62, 0.80];                 // base brightness of the four interior facet tones (tone index 1..4)
  function layerTone(i, j, LY) {
    let lt;
    if (LY.light && LY.light !== 'v26') { const lm = LY.light, mx = Math.floor(i + 0.5 - scx + lm.size / 2), my = Math.floor(j + 0.5 - scy + lm.size / 2); const g = (mx < 0 || my < 0 || mx >= lm.size || my >= lm.size) ? 128 : lm.data[my * lm.size + mx]; lt = { L: (g - 128) / 255, core: null }; }
    else lt = lightAt(i, j);
    if (lt.core !== null) return quant(lt.core);
    let b;
    if (LY.facet) { const M = LY.facet, ms = M.size, mc = ms / 2, dx = i + 0.5 - scx, dy = j + 0.5 - scy, cs = Math.cos(ph * Math.PI / 180), sn = Math.sin(ph * Math.PI / 180); const mx = Math.floor(dx * cs + dy * sn + mc), my = Math.floor(-dx * sn + dy * cs + mc); let v = (mx < 0 || my < 0 || mx >= ms || my >= ms) ? 0 : M.data[my * ms + mx]; if (v < 2) v = 3; b = FB[v - 1]; }
    else b = rotB(i, j);
    return quant(b + lt.L);
  }
  // ---- pass-2 compose (port of D/source/build_master2.py compose(), shading only; silhouette and outline come from v26) ----
  const XLEN = 12, XBOOST = 0.3, STREAK_R = 9.6, LAMK = 1.9, GRADK = 0.45;   // v37: X through the centre, streak limited to the centre 40%, radial-facet weight up, dome weight down
const P2LX = -0.7071, P2LY = -0.7071;
  function p2Sample(F, px, py) {      // alpha-weighted bilinear sample of the facet layer at pixel-index coords (centres at integers)
    const n = F.size, x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0; let r = 0, g = 0, b = 0, w = 0;
    for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
      const x = x0 + dx, y = y0 + dy; if (x < 0 || y < 0 || x >= n || y >= n) continue; const k = (y * n + x) * 4, a = F.data[k + 3] / 255; if (!a) continue;
      const wt = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * a; r += F.data[k] * wt; g += F.data[k + 1] * wt; b += F.data[k + 2] * wt; w += wt;
    }
    return w > 0.02 ? [r / w, g / w, b / w, w] : null;
  }
  function p2Value(P, dx, dy, th) {   // value of one cell at offset (dx,dy) from the shell centre, spin angle th (radians)
    const c = Math.cos(th), sn = Math.sin(th), C = 24;
    let smp = null; for (let k = 0; k < 12 && !smp; k++) { const q = 1 - k * 0.04; smp = p2Sample(P.facet, c * dx * q + sn * dy * q + C, -sn * dx * q + c * dy * q + C); }   // past v26's longer thorn tips: sample further in along the radius
    if (!smp) smp = [128, 128, 128, 1];
    const nx = (smp[0] / 255 - 0.5) * 2, ny = (smp[1] / 255 - 0.5) * 2, rx = c * nx - sn * ny, ry = sn * nx + c * ny;
    const lx = Math.max(0, Math.min(48, Math.round(dx + C))), ly = Math.max(0, Math.min(48, Math.round(dy + C))), k2 = (ly * 49 + lx) * 4, LD = P.light.data;
    const lam = rx * P2LX + ry * P2LY, grad = (LD[k2] / 255 - 0.5) * 2, W = P.weights;
    const NF = P.nzf || [0.25, 0.55, 1.2], w = W.noise * Math.max(NF[0], Math.min(1.0, NF[1] + (grad + 0.1) * NF[2]));
    const rr2 = Math.hypot(dx, dy), dA = Math.abs(dx - dy) / 1.4142, dB = Math.abs(dx + dy) / 1.4142, xb = rr2 < XLEN && (dA < 0.5 || dB < 0.5) ? XBOOST * (1 - rr2 / (XLEN * 1.15)) : 0;
    const gS = rr2 > STREAK_R ? 0 : LD[k2 + 1];
    return { v: W.lam * lam * LAMK + W.grad * grad * GRADK + w * (smp[2] / 255 - 0.5) * 1.2 + xb, G: gS, B: LD[k2 + 2] };
  }
  let p2TH = null;
  function p2Thresholds(P) {          // fixed quantiles of the interior values at spin phase 0 (what the artist's tune() does, on v26's silhouette)
    if (p2TH) return p2TH; const vals = [], n0 = Math.ceil(RT + 2), r0 = a => { const rel = ((a % 45) + 45) % 45, d = Math.min(rel, 45 - rel); return RV + (RT - RV) * Math.pow(1 - d / 22.5, PEXP); };
    const ins = (i, j) => Math.hypot(i + 0.5 - scx, j + 0.5 - scy) <= r0(Math.atan2(j + 0.5 - scy, i + 0.5 - scx) * 180 / Math.PI);
    for (let j = Math.floor(scy - n0); j <= Math.ceil(scy + n0); j++) for (let i = Math.floor(scx - n0); i <= Math.ceil(scx + n0); i++) {
      if (!ins(i, j) || !ins(i - 1, j) || !ins(i + 1, j) || !ins(i, j - 1) || !ins(i, j + 1)) continue; vals.push(p2Value(P, i + 0.5 - scx, j + 0.5 - scy, 0).v);
    }
    vals.sort((a, b) => a - b); p2TH = P.cum.map(q => vals[Math.floor(vals.length * Math.min(Math.max(q, 0.01), 0.99))]); return p2TH;
  }
  function pass2Cells(P) {
    const TH = p2Thresholds(P), n = Math.ceil(RT + 2), th = ph * Math.PI / 180, tone = new Map(), keep = new Map();
    for (let j = Math.floor(scy - n); j <= Math.ceil(scy + n); j++) for (let i = Math.floor(scx - n); i <= Math.ceil(scx + n); i++) {
      if (!insideAt(i, j)) continue;
      if (!insideAt(i - 1, j) || !insideAt(i + 1, j) || !insideAt(i, j - 1) || !insideAt(i, j + 1)) { tone.set((i + 2048) * 4096 + (j + 2048), 0); continue; }
      const q = p2Value(P, i + 0.5 - scx, j + 0.5 - scy, th); let t = q.v < TH[0] ? 1 : q.v < TH[1] ? 2 : q.v < TH[2] ? 3 : 4;
      if (q.G === 255) t = 4; else if (q.G === 128 && t <= 2) t = 3; else if (q.G === 64 && t === 1) t = 2;
      if (q.B === 255) t = 4; else if (q.B === 128) t = 1;
      tone.set((i + 2048) * 4096 + (j + 2048), t); if (q.G || q.B) keep.set((i + 2048) * 4096 + (j + 2048), 1);
    }
    for (let pass = 0; pass < 2; pass++) for (const [key, t] of [...tone]) {     // despeckle: a cell unlike all its 4-neighbours takes the majority neighbour
      if (t === 0 || keep.has(key)) continue; const i = Math.floor(key / 4096) - 2048, j = key % 4096 - 2048, nb = [];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = tone.get((i + di + 2048) * 4096 + (j + dj + 2048)); if (u !== undefined && u !== 0) nb.push(u); }
      if (nb.length && nb.every(u => u !== t)) { const cnt = {}; for (const u of nb) cnt[u] = (cnt[u] || 0) + 1; tone.set(key, +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a - b)[0]); }
    }
    if (o.facetCap !== false) {   // v63: cap near-white facets in the lit upper-left: white cells touching a lower tone step down to lilac (c4b5e2), soft edge instead of a hard patch
      const dem = [];
      for (const [key, t] of tone) { if (t !== 4 || keep.has(key)) continue; const i = Math.floor(key / 4096) - 2048, j = key % 4096 - 2048; if (!(i + 0.5 < scx + 4 && j + 0.5 < scy + 4)) continue;
        let lo = 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = tone.get((i + di + 2048) * 4096 + (j + dj + 2048)); if (u !== undefined && u !== 0 && u < 4) lo++; } if (lo >= 2) dem.push(key); }
      for (const k of dem) tone.set(k, 3);
    }
    for (const [key, t] of [...tone]) {                                           // thicker lower-right outline, as in the artist's compose
      if (t !== 0) continue; const i = Math.floor(key / 4096) - 2048, j = key % 4096 - 2048; if (THICK_LR && (i + 0.5 - scx) + (j + 0.5 - scy) > 4) for (const [di, dj] of [[-1, 0], [0, -1], [-1, -1]]) { const k2 = (i + di + 2048) * 4096 + (j + dj + 2048); if (tone.has(k2) && tone.get(k2) !== 0) tone.set(k2, 0); }
    }
    const out = [];
    for (const [key, t] of tone) { const i = Math.floor(key / 4096) - 2048, j = key % 4096 - 2048, left = i + 0.5 < scx, cutEdge = gapC > 0 && (left ? i + 1.5 > scx : i - 0.5 < scx); out.push([i + (left ? -gapC : gapC), j, cutEdge ? 0 : t]); }
    return out;
  }
  // Shell cells -> [i, j, toneIndex] (0 = outline .. 4 = white), after the split offset. Three sources, one draw path:
  //  procedural (default), o.shellSprite.frames[f] (baked per-frame cells), o.shellSprite.master (one upright 49x49 tone-index sprite, rotated by the same phase).
  function shellCells() {
    const out = [], n = Math.ceil(RT + 2), sp = o.shellSprite, LY = o.shellLayers;
    if (LY && LY.pass2) return pass2Cells(LY.pass2);
    if (sp && sp.phaseFrames) {   // fallback: 8 pre-lit frames over the 45-degree symmetry, cells given relative to the shell centre
      const k = Math.floor((((ph % 45) + 45) % 45) / 45 * 8) % 8, ci = Math.round(scx), cj = Math.round(scy);
      for (const [di, dj, t] of sp.phaseFrames[k]) { const i = ci + di, j = cj + dj, left = i + 0.5 < scx, cutEdge = gapC > 0 && (left ? i + 1.5 > scx : i - 0.5 < scx); out.push([i + (left ? -gapC : gapC), j, cutEdge ? 0 : t]); }
      return out;
    }
    if (sp && sp.frames) { const fr = sp.frames[Math.round(f)]; if (fr) for (const c of fr) out.push(c); return out; }
    const M = sp && sp.master, ms = M ? M.size : 0, mc = ms / 2, cs = Math.cos(ph * Math.PI / 180), sn = Math.sin(ph * Math.PI / 180);
    const masterAt = (i, j) => { const dx = i + 0.5 - scx, dy = j + 0.5 - scy, mx = Math.floor(dx * cs + dy * sn + mc), my = Math.floor(-dx * sn + dy * cs + mc); return (mx < 0 || my < 0 || mx >= ms || my >= ms) ? 0 : M.data[my * ms + mx]; };
    const inside = M ? (i, j) => masterAt(i, j) !== 0 : insideAt;
    for (let j = Math.floor(scy - n); j <= Math.ceil(scy + n); j++) for (let i = Math.floor(scx - n); i <= Math.ceil(scx + n); i++) {
      if (!inside(i, j)) continue;
      const left = i + 0.5 < scx, cutEdge = gapC > 0 && (left ? i + 1.5 > scx : i - 0.5 < scx);
      const edge = cutEdge || (M ? masterAt(i, j) === 1 : (!insideAt(i - 1, j) || !insideAt(i + 1, j) || !insideAt(i, j - 1) || !insideAt(i, j + 1)));
      out.push([i + (left ? -gapC : gapC), j, edge ? 0 : (LY ? layerTone(i, j, LY) : M ? masterAt(i, j) - 1 : tone(i, j))]);
    }
    return out;
  }
  function drawShell(ctx) {
    const cells = shellCells();
    if (o.onShellCells) o.onShellCells(cells);
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = A * shellA;
    const lc = f >= 212 && f < 220 ? 0.55 * clamp(1 - (f - 216) / 4) : 0, gA = Math.max(0.05, shellA), comp = TONE.map(h0 => { const c = [1, 3, 5].map(k => parseInt(h0.slice(k, k + 2), 16)), g = [58, 122, 58]; return '#' + c.map((v, k) => Math.round(Math.max(0, Math.min(255, v * (1 - lc) + lc * ((v - (1 - gA) * g[k]) / gA))))).map(v => v.toString(16).padStart(2, '0')).join(''); });   // v67: halves keep lilac through f216 (pre-compensate for the grass showing through), back to plain tone by f220
    for (const [i, j, t0] of cells) { const t = t0; ctx.fillStyle = comp[t]; rect(ctx, i, j); }   // v66: no tone lift on the right half; v67: tone timing
    ctx.restore();
  }
  // ---- droplets: two reference sprites, ~6-frame pops on an annulus around the shell; ghosts are greyish teal remnants
  const GHOST = { '#': '#466f73', o: '#7aa7a6', w: '#a9c9c4', W: '#c8dcd6' };
  function dropList() {
    const out = [], t = f - 22; if (t < 0) return out;
    for (let s = 0; s < 21; s++) {   // v70: 11 -> 21 slots; the 10 added slots (s>=11) sit on the right half
      const P = 8, off = Math.floor(h(s, 5) * P), k = Math.floor((t + off) / P), u = (t + off) % P, life = 4 + Math.floor(h(s * 97 + k, 1) * 5);
      if (u >= life + 2) continue;
      const a = s >= 11 ? (h(s * 131 + k, 2) - 0.5) * Math.PI * 1.1 : h(s * 131 + k, 2) * Math.PI * 2, rr = 19 + 9 * h(s * 131 + k, 3), big = h(s * 131 + k, 4) > 0.5, dr = (Math.min(u, life) - life / 2) * 0.3;
      out.push({ i: Math.round(scx + Math.cos(a) * (rr + dr)), j: Math.round(scy + Math.sin(a) * (rr + dr) * 0.9), big, ghost: u >= life - 1 || T.ghost });
    }
    return out;
  }
  function drawDrop(ctx, d) {
    const spr = d.big ? DROP_B : DROP_S, w = spr[0].length, hh = spr.length;
    ctx.save(); ctx.globalAlpha = A * (d.ghost ? 0.55 : 1) * dropA;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const c = spr[y][x]; if (c === '.') continue; ctx.fillStyle = d.ghost ? GHOST[c] : DCOL[c]; rect(ctx, d.i - (w >> 1) + x, d.j - (hh >> 1) + y); }
    ctx.restore();
  }



  // ---- host shatter (f204-f220): a pale diamond over the head that opens into an X of light diagonal bands (navy checker only on the band edges), then thins to a short strip; blue drops around the head
  const HOST_CJ = -14;                                  // host body centre in cells above the feet
  function drawShatter(ctx) {
    const t = f - 204; if (t < -1 || t > 17) return;
    const tt = Math.max(0, t);
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    for (let j = HOST_CJ - 13; j <= HOST_CJ + 13; j++) for (let i = -12; i <= 12; i++) {
      const dx = i + 0.5, dy = j + 0.5 - HOST_CJ - (tt <= 4 ? -1 : 0); let v = -1;
      if (tt <= 4) { const dm = Math.abs(dx) / (4 + tt * 1.0) + Math.abs(dy - 1) / (6 + tt * 0.9); if (dm <= 1) v = dm > 0.6 ? 1 : 0; }                // diamond over the head
      else if (tt <= 12) {
        const e = Math.min(1, (tt - 4) / 3), th = tt <= 9 ? 3.4 : 3.4 - (tt - 9) * 0.8, len = tt <= 9 ? 5 + e * 7 : 12 - (tt - 9) * 2.2;
        const d1 = Math.abs(dx - dy * 0.75), d2 = Math.abs(dx + dy * 0.75);                                                       // two crossing diagonals
        const on1 = d1 <= th && Math.abs(dy) <= len, on2 = d2 <= th && Math.abs(dy) <= len * 0.8;
        if (on1 || on2) v = (Math.min(on1 ? d1 : 9, on2 ? d2 : 9) > th - 1.6) ? 1 : 0;
      } else if (tt <= 15) { const d1 = Math.abs(dx - dy * 0.75); if (d1 <= 1.2 && Math.abs(dy) <= 3) v = 0; }
      if (v < 0) continue;
      if (h(i * 31 + j + f * 7, 5) > 0.93) continue;
      ctx.fillStyle = v === 0 ? ((((i + j) & 3) === 0) ? '#ffffff' : '#7db6f0') : ((((i >> 1) + (j >> 1)) & 1) === 0 ? '#eef7ff' : '#1d3a78'); ctx.globalAlpha = A * (tt > 9 ? 0.75 : 0.97); rect(ctx, i, j);
    }
    ctx.globalAlpha = A;
    for (let k = 0; k < Math.max(3, Math.round(16 - tt * 1.1)); k++) {
      const u = (t + Math.floor(h(k, 8) * 6)) % 6; if (u > 3) continue;
      const a = h(k * 17 + Math.floor((t + h(k, 8) * 6) / 6), 9) * Math.PI * 2, rr = 2 + 6 * h(k * 13, 10);
      drawDrop(ctx, { i: Math.round(Math.cos(a) * rr * 1.2), j: Math.round(HOST_CJ - 8 + Math.sin(a) * rr * 0.8), big: h(k, 11) > 0.4, ghost: false });
    }
    ctx.restore();
  }
  // ---- ring: 19-frame sawtooth pulse; three-row band (dark outline, blue band, inner tick row), cell-exact on the art grid
  const ringDiam = () => { let r0 = RESETS[0]; for (const r of RESETS) if (f >= r) r0 = r; return Math.min(394, 246 + 8.2 * (f - r0)); };
  const ringA = f < 212 ? 1 : clamp(1 - (f - 212) / 10);
  function ringDist(dx, dy, rx, ry) {      // signed distance (cells) from the ellipse along its normal; + outside
    const th = Math.atan2(dy / ry, dx / rx), px = rx * Math.cos(th), py = ry * Math.sin(th), nx = Math.cos(th) / rx, ny = Math.sin(th) / ry, nl = Math.hypot(nx, ny);
    const rd = Math.hypot(dx, dy) - Math.hypot(px, py), ux = dx / Math.max(1e-6, Math.hypot(dx, dy)), uy = dy / Math.max(1e-6, Math.hypot(dx, dy));
    return rd * (ux * nx + uy * ny) / nl;
  }
  function drawRing(ctx) {
    const rx = ringDiam() / 2 / 6.4, ry = rx * 0.58, cy = RING_DY;
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = A * ringA * (1 - 0.25 * clamp((ringDiam() - 246) / 148));   // the pulse fades as it grows, as in the reference
    const n = Math.ceil(rx + 3);
    for (let j = Math.floor(cy - ry - 3); j <= Math.ceil(cy + ry + 3); j++) for (let i = -n; i <= n; i++) {
      const dx = i + 0.5, dy = j + 0.5 - cy; if (Math.hypot(dx / rx, dy / ry) < 0.55) continue;
      const dist = ringDist(dx, dy, rx, ry), low = dy > 0;
      let c = null;
      if (dist >= 0.4 && dist < 1.4) c = (i + j) % 3 !== 0 ? '#1f4f9a' : null;                // outer row: navy / blue teeth, the visible fringe
      else if (dist >= -0.6 && dist < 0.4) c = ((i + j) & 1) === 0 ? '#4a8ee8' : '#5a9cf0';   // v65: continuous mid-blue band   // v64: ring thinner (one band row + sparse fringe, no tick row), paler                                    // band
         // inner tick row
      else if (dist >= -1.4 && dist < -0.6 && f >= 140) c = ((i + j) & 1) === 0 ? '#8cc0f4' : '#9cc8f6';   // v69: second row paler; v68: second band row at large radius (f>=140), fade 0.42->0.15
      if (!c) continue; ctx.fillStyle = c; rect(ctx, i, j);
    }
    ctx.restore();
  }
  // ---- pool: crisp dark teal ellipse on the art grid with two thin concentric lines
  function drawPool(ctx) {
    const rx = ringDiam() / 2 / 6.4 - 2.4, ry = rx * 0.58, cy = RING_DY;
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    for (let j = Math.floor(cy - ry - 1); j <= Math.ceil(cy + ry + 1); j++) for (let i = -Math.ceil(rx + 1); i <= Math.ceil(rx + 1); i++) {
      const dx = i + 0.5, dy = j + 0.5 - cy, e = Math.hypot(dx / rx, dy / ry);
      if (e > 1) continue;
      const lines = Math.abs(e - 0.47) < 0.03;
      ctx.fillStyle = `rgba(${lines ? '70,150,150' : e < 0.45 ? '10,46,70' : '12,44,40'},${((lines ? 0.3 : e > 0.92 ? 0.4 : e < 0.45 ? 0.78 : 0.55) * A * ringA).toFixed(3)})`; rect(ctx, i, j);
    }
    ctx.restore();
  }
  // ---- mud: chunky beige blotches on the art grid (solid core, one softer outer cell ring)
  const MUD = [[-12, 0, 5, 3], [-11, -1, 3, 1], [-5, -1, 6, 3], [-4, 2, 3, 1], [3, 0, 5, 3], [4, 3, 3, 1], [9, -1, 4, 3], [10, 2, 3, 1], [-8, 3, 3, 2]];
  function drawMud(ctx) {
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    for (const [mi, mj, mw, mh] of MUD) {
      const cj = Math.round(RING_DY) + mj;
      ctx.fillStyle = `rgba(176,170,142,${(0.26 * A * ringA).toFixed(3)})`; rect(ctx, mi - 1, cj, mw + 2, mh);rect(ctx, mi, cj - 1, mw, mh + 2);
      ctx.fillStyle = `rgba(180,174,146,${(0.6 * A * ringA).toFixed(3)})`; rect(ctx, mi, cj, mw, mh);
    }
    ctx.restore();
  }
  // ---- spark dots: one-art-pixel white squares; a clockwise string around the shell and a short string on the front of the ring
  const DOTA = [1, 1, 1, 0.95, 0.9, 0.85, 0.78, 0.7, 0.62, 0.55, 0.48, 0.4];
  function drawDots(ctx) {
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    const t = f - 22;
    if (f < 212) {
      for (let s = 0; s < 2; s++) {
        const head = (-160 + s * 62 + Math.sin(t * 0.09 + s * 2) * 22), R0 = [26, 29][s];
        for (let k = 0; k < 8; k++) {
          if (h(k + s * 20, 91) < 0.1) continue;
          const a = (head - k * 5.6) * Math.PI / 180, rr = R0 + 0.6 * h(k, 92);
          ctx.fillStyle = `rgba(255,255,255,${(DOTA[k] * A).toFixed(3)})`; rect(ctx, Math.round(scx + Math.cos(a) * rr), Math.round(scy + Math.sin(a) * rr * 0.9), k % 3 === 0 ? 2 : 1, 1);
        }
      }
      const rx = ringDiam() / 2 / 6.4, ry = rx * 0.58;       // string on the front (lower) arc of the ring
      for (let k = 0; k < 7; k++) { const a = (55 + k * 10 + (t % 30)) * Math.PI / 180; ctx.fillStyle = `rgba(255,255,255,${((0.95 - 0.09 * k) * A * ringA).toFixed(3)})`; rect(ctx, Math.round((rx - 3) * Math.cos(a)), Math.round(RING_DY + (ry - 3) * Math.sin(a))); }
    }
    ctx.restore();
  }
  return {
    stats: { f, phase: +(ph % 45).toFixed(1) },
    ground(ctx, light) {
      if (!T.shell && !T.ring && !T.ghost) return;
      const rcx = fx + GX, rcy = fy + GY + RING_DY * AP;
      if (T.ring && light) light.frame(ctx, 'ground', L => { L.radialGlow({ x: rcx, y: rcy, radiusX: 46, radiusY: 22, color: '#9fd8e8', alpha: clamp(0.08 * A * ringA, 0, 1), blend: 'screen' }); });
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      if (T.ring) { drawPool(ctx); if (f >= 26) drawMud(ctx); drawRing(ctx); }
      ctx.restore();
    },
    above(ctx) {
      if (T.shell) drawShell(ctx);
      if (T.shell) drawDots(ctx);
      if (f >= 203 && f < 222) drawShatter(ctx);
      if (T.shell || T.ghost) for (const d of dropList()) drawDrop(ctx, d);
    }
  };
}
/* END effect.mjs v70 */
  // ---- render cache (follow-up to the v70 integration; the effect body above is untouched and still pinned by the test) ----
  // plan() recomputes every cell each frame (about 30 ms on desktop). The draw calls of one reference frame depend only on the frame number,
  // the layers and the alpha, and on the feet only through rect()'s whole-pixel snap. So each frame is recorded once by running the real plan()
  // with feet (0,0) and passScale 0.5, where rect() snaps exactly onto art cells (x = 2 * i, y = 2 * j), stored as cell ops (adjacent same-state
  // cells merged into one run), and replayed with the same snap formula for the real feet and scale: identical fillRect calls, in the same order.
  // The replay steps on whole reference frames (60 fps, the rate the effect was drawn at); the light object is not used (the game passes none).
  const BAKE_FRAMES = Math.round(DURATION * FPS), BAKE_PS = 0.5;
  let bakeKey = null, bakeLayers = null, bakeNext = 0;
  const bakes = [], styles = [], styleIdx = new Map();
  const intern = v => { let i = styleIdx.get(v); if (i === undefined) { i = styles.length; styles.push(v); styleIdx.set(v, i); } return i; };
  function record(ops, plan, part) {
    let len = 0, lastRect = -1; const st = { s: -1, a: -1, c: -1 };
    const push = (...v) => { for (const x of v) ops[len++] = x; };
    const reset = () => { st.s = st.a = st.c = -1; lastRect = -1; };
    const rec = {
      save() { push(0); reset(); }, restore() { push(1); reset(); },
      set fillStyle(v) { const i = intern(v); if (i !== st.s) { push(4, i); st.s = i; lastRect = -1; } },
      set globalAlpha(v) { const i = intern(+v); if (i !== st.a) { push(2, i); st.a = i; lastRect = -1; } },
      set globalCompositeOperation(v) { const i = intern(v); if (i !== st.c) { push(3, i); st.c = i; lastRect = -1; } },
      fillRect(x, y, w, hh) {
        const i = x / AP, j = y / AP, cw = w / AP, ch = hh / AP;
        if (![i, j, cw, ch].every(Number.isInteger)) throw new Error('bake: cell snap');
        if (lastRect >= 0 && ops[lastRect + 2] === j && ops[lastRect + 4] === ch && ops[lastRect + 1] + ops[lastRect + 3] === i) { ops[lastRect + 3] += cw; return; }
        lastRect = len; push(5, i, j, cw, ch);
      }
    };
    plan[part](rec, null);
    return Int32Array.from(ops.subarray(0, len));
  }
  function bakeFrame(k, A, layers) {
    const age = (k - 22) / FPS, p = plan({ x: 0, y: 0 }, age, { passScale: BAKE_PS, shellLayers: layers, alpha: A });
    if (!p) return { ground: new Int32Array(0), above: new Int32Array(0) };
    const buf = new Int32Array(40000);
    return { ground: record(buf, p, 'ground'), above: record(buf, p, 'above') };
  }
  function bakeReset(A, layers) { if (bakeKey !== A || bakeLayers !== layers) { bakes.length = 0; bakeNext = 0; bakeKey = A; bakeLayers = layers; } }
  function bakedFrame(k, A, layers) { bakeReset(A, layers); return bakes[k] || (bakes[k] = bakeFrame(k, A, layers)); }
  // Pre-bake one more frame (call from idle time); returns true while frames remain.
  function bakeStep(A, layers) {
    bakeReset(A, layers);
    if (bakeNext < 22) bakeNext = 22;
    while (bakeNext <= 22 + BAKE_FRAMES && bakes[bakeNext]) bakeNext++;
    if (bakeNext > 22 + BAKE_FRAMES) return false;
    bakes[bakeNext] = bakeFrame(bakeNext, A, layers); bakeNext++;
    return bakeNext <= 22 + BAKE_FRAMES;
  }
  const bakedAll = (A, layers) => bakeKey === A && bakeLayers === layers && bakeNext > 22 + BAKE_FRAMES;
  const bakedCount = () => bakes.reduce((n, b) => n + (b ? 1 : 0), 0);
  function replay(ctx, ops, ev, PS) {
    const fx = Math.round(ev.x), fy = Math.round(ev.y);
    for (let n = 0; n < ops.length;) {
      switch (ops[n]) {
        case 0: ctx.save(); n++; break;
        case 1: ctx.restore(); n++; break;
        case 2: ctx.globalAlpha = styles[ops[n + 1]]; n += 2; break;
        case 3: ctx.globalCompositeOperation = styles[ops[n + 1]]; n += 2; break;
        case 4: ctx.fillStyle = styles[ops[n + 1]]; n += 2; break;
        default: {
          const i = ops[n + 1], j = ops[n + 2], w = ops[n + 3], hh = ops[n + 4];
          const x0 = Math.round((fx + GX + i * AP) * PS) / PS, x1 = Math.round((fx + GX + (i + w) * AP) * PS) / PS;
          const y0 = Math.round((fy + GY + j * AP) * PS) / PS, y1 = Math.round((fy + GY + (j + hh) * AP) * PS) / PS;
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0); n += 5;
        }
      }
    }
  }
  // Shared cached-frame contact geometry; the frozen authored effect above remains byte-identical.
  function contactFrame(ev, age) {
    const frame = Math.round(22 + age * FPS);
    let reset = RESETS[0]; for (const at of RESETS) if (frame >= at) reset = at;
    const rx = Math.min(394, 246 + 8.2 * (frame - reset)) / 2 / 6.4 * AP;
    return { frame, x: Math.round(ev.x) + GX, y: Math.round(ev.y) + GY + 13 / 3.2, rx, ry: rx * 0.58,
      live: age >= 0 && age < DURATION && frame < 222 };
  }
  // Same contract as plan() when o.shellLayers is given (no light object); without layers it is plan().
  function planCached(ev, age, o = {}) {
    if (!o.shellLayers || o.hidden || o.ghost || o.reduceMotion || o.alpha === 0 || !(age >= 0 && age < DURATION)) return plan(ev, age, o);
    const contact = contactFrame(ev, age), k = contact.frame, A = o.alpha ?? 1, PS = o.passScale ?? 3.2;
    if (k < 22 || k > 22 + BAKE_FRAMES) return null;
    const b = bakedFrame(k, A, o.shellLayers);
    const T = timeline(age), ringA = T.f < 212 ? 1 : clamp(1 - (T.f - 212) / 10), fxr = Math.round(ev.x), fyr = Math.round(ev.y);
    return {
      contact,
      ground(ctx, light) {   // the soft ring glow is the only light call plan() makes; same call, same arguments (the game passes no light object)
        if (T.ring && light) light.frame(ctx, 'ground', L => { L.radialGlow({ x: fxr + GX, y: fyr + GY + 13 / 3.2 / AP * AP, radiusX: 46, radiusY: 22, color: '#9fd8e8', alpha: clamp(0.08 * A * ringA, 0, 1), blend: 'screen' }); });
        replay(ctx, b.ground, ev, PS);
      },
      above(ctx) { replay(ctx, b.above, ev, PS); }
    };
  }
  let layers = null;
  function setShellLayers(data) { if (!data || !data.pass2 || !data.pass2.facet || !data.pass2.light) return false; layers = data; return true; }
  return Object.freeze({ plan, planCached, contactFrame, bakeStep, bakedAll, bakedCount, DURATION, SCALE, formKey, effectId, setShellLayers, get shellLayers() { return layers; } });
})();
