/* Mega 362 Blizzard effect, v37 look (Controller v6 CLOSE ENOUGH TO PORT, 14.11.2026). Presentation only: draws on the canvas, changes nothing in the world.
 * Classic-script port of tools/mega-362-source/effect.mjs (sha256 2a0e9c6683473d15845c83ff6656fab1182d1fdbcba53bc4124db3eb7f960aaa): the body between the markers is that file with the "export " keywords removed and nothing else changed.
 * Original PokeTide render code, 2026, drawn on our own art grid, no third-party pixels. At run time only the smooth plate (plan part 'plate') is drawn from here;
 * the detail layer is the baked pack assets/mega-signatures/signature-362-v37-frames.bin (tools/mega-362-bake.cjs + tools/mega-362-pack.py).
 * Off by default: js/entities/mega-362-scene.js decides when it runs. */
G.Mega362FX = (() => {
// BEGIN effect.mjs
// FBF 362 v4 (Mega2 v3, 11.11): Blizzard, third pass — this version answers the controller's NEEDS_FIX list
// (reports/controller-v2-mega2v2-fbf-362-v3-20261111/VERDICT.md, 12:42): broken branching cracks instead of
// wagon spokes, many more square dots and snowflakes spread evenly over the whole plate, a dotted rim that is
// actually visible at 1x, a dark (not light) plate edge, visible round patches, the third and fourth casts that
// v3 did not draw at all, the mouth orb on the very first cast frame (f26), and a residual plate tone with faint
// cracks through f140-f160. v1/v2/v3 are untouched; this is a new folder.
//
// What the recording has, per frame: a flat pale green-blue plate, a 1 px DOTTED rim, round lighter patches,
// broken pale-blue cracks that fork, dozens of bordered square pixel dots and white pixel snowflakes spread over
// the whole plate, short blue bars, white snow banks at the rim, a blue-white orb at the mouth on the cast frame,
// and a faint plate + cracks that survive the decay. The caster's own animation (mouth open at f26, turn at f76,
// tilt at f90) is the game's native sprite work and is NOT drawn here: our comparison plate is the static frame 0.
//
// Soft glows go through the shared light plane (createSoftLightPass, C3v2 ade53fea, integer frame scales only —
// this effect expresses them in screen pixels through o.passScale). Everything else is drawn on the canvas
// snapped to one reference screen pixel. Procedural only: no reference bytes, no other game's ids or names.
const enabled = false, registered = false, nativeReady = false;
const formKey = '362/f/0001', effectId = 'mega28-mega-blizzard';
const DURATION = 2.55;
const SCALE = 0.96;

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => t * t * (3 - 2 * t);
const rise = (age, a, b) => ease(clamp((age - a) / (b - a)));
const fall = (age, a, b) => 1 - rise(age, a, b);
function h(i, salt = 0) { let n = Math.imul((i | 0) + 0x9e3779b9, 0x85ebca6b) ^ Math.imul((salt | 0) + 0xc2b2ae35, 0x27d4eb2f); n ^= n >>> 15; n = Math.imul(n, 0x2c1b3c6d); n ^= n >>> 12; return ((n >>> 0) % 100000) / 100000; }
const g3 = (i, s) => (h(i, s) + h(i, s + 1) + h(i, s + 2)) / 3 - 0.5;
const PX = 1 / 3.2;                    // one reference screen pixel in world units
const q = v => Math.round(v * 3.2) / 3.2;

function timeline(age) {
  return {
    orb: fall(age, 0.06, 0.22),                                  // ref: mouth open + blue sphere on the cast frame
    zone: rise(age, 0.10, 0.26) * (1 - 0.30 * rise(age, 1.66, 1.76)) * fall(age, 1.82, 2.10),
    res: rise(age, 0.30, 1.00) * fall(age, 2.16, 2.55),           // residual plate tone the controller sees to f150
    dens: rise(age, 0.24, 0.44) * fall(age, 1.98, 2.30),
    rays: rise(age, 0.09, 0.24) * fall(age, 1.80, 2.20),
    raysRes: rise(age, 0.30, 0.90) * fall(age, 1.92, 2.36),       // faint cracks left in the residual
    banks: rise(age, 0.26, 0.62) * fall(age, 0.90, 1.32),
    breath: rise(age, 0.0, 0.12) * fall(age, 0.46, 0.84)
  };
}

// plan(ev, age, o) -> {queue(pass), ground(ctx), above(ctx)}; ev = {x,y: feet centre, mx,my: mouth}
function plan(ev, age, o = {}) {
  if (!(age >= 0 && age < DURATION) || o.hidden || o.ghost || o.reduceMotion || o.alpha === 0) return null;
  const S = o.scale ?? SCALE, T = timeline(age), A = o.alpha ?? 1, PS = o.passScale ?? 1;
  const onPass = (v) => { for (const k of ['x', 'y', 'radius', 'radiusX', 'radiusY']) if (v[k] !== undefined) v[k] *= PS; return v; };
  const cx = Math.round(ev.x), cy = Math.round(ev.y + 2 * S), FLAT = 0.65;
  const PLATE = Math.max(T.zone, 0.30 * T.res);                          // plate + its residual tone
  const R = (57 + 57 * ease(clamp((age - 0.15) / 0.20)) + 14 * ease(clamp((age - 0.36) / 0.26))) * S * (age < 0.15 ? 0.45 + 0.55 * ease(clamp(age / 0.15)) : 1);
  const RX = R, RY = R * FLAT;
  const col = (r, g, b, a) => `rgba(${r},${g},${b},${clamp(a * A).toFixed(3)})`;

  // ---- square pixel dots: many, spread evenly over the plate (the reference fills the whole plate with them)
  const dots = [];
  for (let i = 0; i < 200; i += 2) {   // v43: half the dots
    const life = 0.55 + 0.55 * h(i, 3), birth = h(i, 4) * 0.30, t = age - birth;
    if (t < 0) continue;
    const cyc = Math.floor(t / life), ph = (t - cyc * life) / life, id = i + 977 * cyc;
    const env = Math.pow(Math.sin(Math.PI * ph), 0.4) * T.dens;
    if (env < 0.06 || h(id, 9) > 0.24 + 0.76 * T.dens) continue;
    const ang = h(id, 11) * Math.PI * 2, rad = Math.sqrt(h(id, 12)) * 1.0;   // uniform over the disc, no clumps
    dots.push({
      x: q(cx + Math.cos(ang) * rad * RX), y: q(cy + Math.sin(ang) * rad * RY - h(id, 13) * 10 * S),
      s: (h(id, 14) < 0.45 ? 10 : 13) * PX, big: h(id, 15) > 0.62,
      a: Math.min(1, env * 1.35)
    });
  }
  const pale = [];
  for (let i = 0; i < 28; i += 2) {   // v43: half the pale dots
    const life = 0.5 + 0.5 * h(i, 23), birth = h(i, 24) * 0.3, t = age - birth;
    if (t < 0) continue;
    const ph = (t % life) / life, id = i + 613 * Math.floor(t / life);
    const env = Math.pow(Math.sin(Math.PI * ph), 0.5) * T.dens;
    if (env < 0.08 || h(id, 29) > T.dens) continue;
    const ang = h(id, 31) * Math.PI * 2, rad = Math.sqrt(h(id, 32)) * 1.02;
    pale.push({ x: q(cx + Math.cos(ang) * rad * RX), y: q(cy + Math.sin(ang) * rad * RY), s: (h(id, 34) > 0.75 ? 6 : 4) * PX, a: env * 0.7 });
  }

  // ---- short blue bars, spread over the plate
  const bars = [];
  for (let i = 0; i < 22; i++) {
    const life = 0.6 + 0.5 * h(i, 41), birth = 0.04 + h(i, 42) * 0.34, t = age - birth;
    if (t < 0) continue;
    const ph = (t % life) / life, id = i + 331 * Math.floor(t / life);
    const env = Math.pow(Math.sin(Math.PI * ph), 0.5) * T.dens;
    if (env < 0.12 || h(id, 43) > T.dens) continue;
    const ang = h(id, 44) * Math.PI * 2, rad = 0.20 + 0.80 * Math.sqrt(h(id, 45));
    bars.push({ x: q(cx + Math.cos(ang) * rad * RX), y: q(cy + Math.sin(ang) * rad * RY), rot: (h(id, 47) - 0.5) * 0.9, a: env });
  }

  // ---- white pixel snowflakes: more of them, spread evenly (the reference has them all over, not in 3 clumps)
  const flakes = [];
  for (let i = 0; i < 10; i++) {   // v27 fewer, bigger flakes
    const life = 0.7 + 0.6 * h(i, 51), birth = 0.05 + h(i, 52) * 0.38, t = age - birth;
    if (t < 0) continue;
    const ph = (t % life) / life, id = i + 227 * Math.floor(t / life);
    const env = Math.pow(Math.sin(Math.PI * ph), 0.45) * T.dens;
    if (env < 0.10 || h(id, 53) > 0.30 + 0.70 * T.dens) continue;
    // v46: even spread - each of the 10 slots owns a 36-degree sector (shuffled order) and a radius band, small jitter
    const sec = (i * 7) % 10, ang = (sec / 10 + (h(id, 54) - 0.5) * 0.09) * Math.PI * 2, rad = 0.50 + 0.46 * (((sec * 3) % 10) / 9) + (h(id, 55) - 0.5) * 0.08;
    const size = (9 + 5 * h(id, 61)) * S;
    flakes.push({
      x: q(cx + Math.cos(ang) * rad * RX), y: q(cy + Math.sin(ang) * rad * RY - h(id, 59) * 8 * S),
      r: size * 0.5, a: env, spin: Math.floor(h(id, 62) * 6) * Math.PI / 12, halo: h(id, 63) > 0.55
    });
  }

  // ---- round lighter patches, visible at 1x (flat pale circles with a faint darker rim)
  const patches = [];
  for (let i = 0; i < 16; i++) {
    const ang = h(i, 71) * Math.PI * 2, rad = Math.sqrt(h(i, 72)) * 0.84;
    patches.push({ x: Math.round(cx + Math.cos(ang) * rad * RX), y: Math.round(cy + Math.sin(ang) * rad * RY), r: (10 + 9 * h(i, 73)) * S, a: 0.20 + 0.14 * h(i, 74) });
  }

  // v27 blue dash arcs along the rim (replace flat white banks)
  const arcs = [];
  for (let b = 0; b < 9; b++) {
    const k = Math.min(rise(age, 0.20 + 0.04 * h(b, 84), 0.50), fall(age, 0.90 + 0.06 * h(b, 86), 1.24));
    if (k < 0.05) continue;
    const a0 = h(b, 81) * Math.PI * 2 + age * 0.35 * (b % 2 ? 1 : -1), span = 0.5 + 0.5 * h(b, 85), rr = 0.80 + 0.40 * h(b, 82);
    const pts = [], n = Math.round(span * rr * 16);
    for (let j = 0; j < n; j++) { if (j % 3 === 2) continue; const an = a0 + span * j / n; pts.push([q(cx + Math.cos(an) * rr * RX), q(cy + Math.sin(an) * rr * RY)]); }
    arcs.push({ pts, k });
  }

  // ---- snow banks at the rim: pixel-stepped white blobs with a dotted outline
  const banks = [];
  for (let b = 0; b < 0; b++) {   // v27 flat banks off
    const ang = (b / 6) * Math.PI * 2 + (h(b, 81) - 0.5) * 0.55;
    const bx = cx + Math.cos(ang) * (1.00 + 0.14 * h(b, 82)) * RX, by = cy + Math.sin(ang) * (1.05 + 0.16 * h(b, 83)) * RY;
    const k = Math.min(rise(age, 0.26 + 0.04 * h(b, 84), 0.62 + 0.05 * h(b, 85)), fall(age, 0.90 + 0.06 * h(b, 86), 1.24 + 0.06 * h(b, 87)));
    if (k < 0.03) continue;
    const lobes = [], n = 2 + Math.floor(h(b, 88) * 3);
    for (let j = 0; j < n; j++) lobes.push({ dx: (h(b * 7 + j, 89) - 0.5) * 30 * S, dy: (h(b * 7 + j, 90) - 0.5) * 20 * S, r: (5 + 5 * h(b * 7 + j, 91)) * S });
    banks.push({ bx, by, lobes, k, a: 0.74 + 0.22 * h(b, 92) });
  }

  // ---- broken, branching cracks (the reference's are jagged and fork; they are not spokes from one point)
  const cracks = [];
  const grow = rise(age, 0.09, 0.24), keep = Math.max(T.rays, T.raysRes * 0.55);
  // v47: irregular broken cracks, no radial spokes. Each crack starts at its own point inside the disc with a random heading
  // (never along the line from the centre), turns hard on every segment, forks often, and breaks into pieces with gaps.
  const inDisc = (x, y, f) => { const dx = (x - cx) / RX, dy = (y - cy) / RY; return dx * dx + dy * dy < f * f; };
  for (let k = 0; k < 16; k++) {
    if (keep < 0.03) break;
    const sa = h(k, 101) * Math.PI * 2, sr = (0.10 + 0.72 * Math.sqrt(h(k, 102)));
    let px = cx + Math.cos(sa) * sr * RX, py = cy + Math.sin(sa) * sr * RY, aa = h(k, 120) * Math.PI * 2;
    const steps = 5 + Math.floor(h(k, 104) * 5), seg0 = (9 + 9 * h(k, 103)) * S, limbs = [];
    let cur = { pts: [[px, py]], w: 1 };
    for (let j = 0; j < steps; j++) {
      aa += (h(k * 17 + j, 105) - 0.5) * 1.3;                                       // jagged: hard turn on each segment
      const seg = seg0 * (0.6 + 0.8 * h(k * 31 + j, 106));
      const nx = px + Math.cos(aa) * seg, ny = py + Math.sin(aa) * seg * FLAT;
      if (!inDisc(nx, ny, 0.92)) break;
      if (h(k * 29 + j, 114) > 0.82) {                                              // break: close this piece, jump a gap, start a new piece
        if (cur.pts.length > 1) limbs.push(cur);
        px = nx + Math.cos(aa) * seg * 0.7; py = ny + Math.sin(aa) * seg * 0.7 * FLAT;
        if (!inDisc(px, py, 0.92)) { cur = { pts: [], w: 1 }; break; }
        cur = { pts: [[px, py]], w: 1 }; continue;
      }
      px = nx; py = ny; cur.pts.push([px, py]);
      if (j > 0 && h(k * 7 + j, 107) > 0.68) {                                       // fork
        const branch = [[px, py]], ba = aa + (h(k * 11 + j, 108) > 0.5 ? 1 : -1) * (0.7 + 0.7 * h(k * 13 + j, 109));
        let bx2 = px, by2 = py, ba2 = ba;
        for (let t2 = 0; t2 < 2 + Math.floor(h(k * 5 + j, 110) * 3); t2++) {
          ba2 += (h(k * 19 + t2 + j, 111) - 0.5) * 1.0;
          const s2 = seg * (0.6 + 0.6 * h(k * 23 + t2, 112)), tx = bx2 + Math.cos(ba2) * s2, ty = by2 + Math.sin(ba2) * s2 * FLAT;
          if (!inDisc(tx, ty, 0.92)) break;
          bx2 = tx; by2 = ty; branch.push([bx2, by2]);
        }
        if (branch.length > 1) limbs.push({ pts: branch, w: 0.75 });
      }
    }
    if (cur.pts.length > 1) limbs.push(cur);
    if (limbs.length) cracks.push({ limbs, a: 0.5 + 0.28 * h(k, 113) });
  }
  // short ice streaks near the feet
  const streaks = [];
  for (let i = 0; i < 6; i++) streaks.push({ a0: h(i, 111) * Math.PI * 2, L: (26 + 30 * h(i, 112)) * S, a: 0.3 + 0.3 * h(i, 113) });

  const stats = { dots: dots.filter(d => d.a > 0.35).length, pale: pale.filter(d => d.a > 0.35).length, bars: bars.length, flakes: flakes.length, banks: banks.length, cracks: cracks.length };
  return {
    stats,
    queue(pass) {
      if (o.part === 'plate') return;
      if (PLATE > 0.01) {
        for (const p of []) pass.radialGlow(onPass({ x: p.x, y: p.y, radiusX: p.r, radiusY: p.r * 0.8, color: '#e2f0ec', alpha: clamp(p.a * 0.5 * PLATE * A, 0.001, 1), falloff: 0.55, blend: 'screen', layer: 'ground' }));
      }
      for (const b of banks) pass.radialGlow(onPass({ x: b.bx, y: b.by, radiusX: 34 * S, radiusY: 22 * S, color: '#ffffff', alpha: clamp(0.07 * b.k * A, 0.001, 1), falloff: 1.3, blend: 'screen', layer: 'ground' }));
      if (T.dens > 0.01) for (const f of flakes) if (f.halo) pass.radialGlow(onPass({ x: f.x, y: f.y, radius: f.r * 1.9, color: '#eef8ff', alpha: clamp(0.20 * f.a * A, 0.001, 1), falloff: 1.5, blend: 'lighter', layer: 'ground' }));
      if (T.orb > 0.01) {
        pass.radialGlow(onPass({ x: ev.mx, y: ev.my, radius: 11 * S, color: '#7cc8ee', alpha: clamp(0.7 * T.orb * A, 0.001, 1), falloff: 1.6, blend: 'lighter', layer: 'above' }));
        pass.bloom(onPass({ x: ev.mx, y: ev.my, radius: 5 * S, steps: 3, spread: 0.65, color: '#cfeaff', alpha: clamp(0.28 * T.orb * A, 0.001, 1), blend: 'lighter', layer: 'above' }));
      }
      if (T.breath > 0.01) for (let i = 0; i < 5; i++) pass.radialGlow(onPass({ x: ev.mx + (18 + 16 * i) * S, y: ev.my + (10 + 9 * i) * S, radiusX: (16 + 5 * i) * S, radiusY: (9 + 3 * i) * S, color: '#cfe6f6', alpha: clamp(0.16 * T.breath * A, 0.001, 1), falloff: 1.7, blend: 'screen', layer: 'above' }));
    },
    ground(ctx) {
      if (PLATE > 0.01) {
        if (o.part !== 'detail') {
        // green-blue plate: strongest around the caster, tint at the rim; the reference is greener and less milky than v3
        ctx.save(); ctx.translate(q(cx), q(cy)); ctx.scale(1, FLAT);
        const gplate = ctx.createRadialGradient(0, 0, 0, 0, 0, RX);
        gplate.addColorStop(0, col(196, 224, 222, 0.25 * PLATE));
        gplate.addColorStop(0.55, col(196, 224, 222, 0.24 * PLATE));
        gplate.addColorStop(0.90, col(198, 228, 232, 0.25 * PLATE));
        gplate.addColorStop(0.965, col(206, 236, 242, 0.16 * PLATE));
        gplate.addColorStop(1, col(198, 230, 236, 0));
        ctx.fillStyle = gplate; ctx.beginPath(); ctx.arc(0, 0, RX, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'screen';
        const gscr = ctx.createRadialGradient(0, 0, 0, 0, 0, RX);
        gscr.addColorStop(0, col(150, 206, 242, 0.21 * PLATE));
        gscr.addColorStop(0.50, col(150, 206, 242, 0.19 * PLATE));
        gscr.addColorStop(0.90, col(150, 206, 242, 0.22 * PLATE));
        gscr.addColorStop(0.965, col(150, 206, 242, 0.12 * PLATE));
        gscr.addColorStop(1, col(138, 198, 236, 0));
        ctx.fillStyle = gscr; ctx.beginPath(); ctx.arc(0, 0, RX, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = col(92, 150, 128, 0.14 * PLATE); ctx.lineWidth = RX * 0.2; ctx.beginPath(); ctx.arc(0, 0, RX * 0.88, 0, Math.PI * 2); ctx.stroke();   // v36 two-tone: flat outer band, no lighter inner ellipse
        for (let bi = 0; bi < 0; bi++) {   // v35 gloss blobs off (was v26 pale soft blobs) instead of hard tiers
          const ba = h(bi, 150) * Math.PI * 2, br = Math.sqrt(h(bi, 151)) * 0.72, bx = Math.cos(ba) * br * RX, by = Math.sin(ba) * br * RX, brad = RX * (0.07 + 0.08 * h(bi, 152));
          const bg = ctx.createRadialGradient(bx, by, 0, bx, by, brad);
          bg.addColorStop(0, col(232, 248, 244, 0.7 * PLATE)); bg.addColorStop(0.7, col(232, 248, 244, 0.45 * PLATE)); bg.addColorStop(1, col(226, 246, 242, 0));
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(bx, by, brad, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
        // v41: 8 soft pale round blobs (18-24 px across, alpha ~0.25) at fixed spots inside the disc, drawn unscaled so they stay round
        const BLOBS = [[-0.62, -0.30, 11], [-0.30, 0.42, 10], [-0.08, -0.62, 12], [0.22, 0.20, 9], [0.50, -0.38, 11], [0.66, 0.30, 10], [-0.70, 0.18, 9], [0.12, 0.68, 12]];
        for (const [ux, uy, br0] of BLOBS) {
          const bx = q(cx + ux * RX), by = q(cy + uy * RY), brr = br0 * S;
          const bg2 = ctx.createRadialGradient(bx, by, 0, bx, by, brr);
          bg2.addColorStop(0, col(232, 248, 244, 0.40 * PLATE)); bg2.addColorStop(0.75, col(232, 248, 244, 0.35 * PLATE)); bg2.addColorStop(1, col(226, 246, 242, 0));
          ctx.fillStyle = bg2; ctx.beginPath(); ctx.arc(bx, by, brr, 0, Math.PI * 2); ctx.fill();
        }
        }
        if (o.part !== 'plate') {
        // tier edges: sparse pale dotted rings (v19)
        for (const tr of []) {
          const nd = Math.round(RX * tr * 1.1);
          for (let i = 0; i < nd; i++) {
            if (h(i + 1000 * tr, 131) > 0.55) continue;
            const a = i / nd * Math.PI * 2;
            ctx.fillStyle = col(236, 250, 252, 0.8 * Math.min(1, PLATE * 1.6));
            ctx.fillRect(q(cx + Math.cos(a) * RX * tr), q(cy + Math.sin(a) * RY * tr), PX, PX);
          }
        }
        ctx.save(); ctx.strokeStyle = col(226, 246, 248, 0.55 * Math.min(1, PLATE * 1.6)); ctx.lineWidth = PX;
        for (const tr of []) { ctx.beginPath(); ctx.ellipse(q(cx) + 0.5 * PX, q(cy) + 0.5 * PX, RX * tr, RY * tr, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
        // dark plate edge (the controller saw ours as light): a soft dark green ring, then the dotted rim
        ctx.save();
        ctx.strokeStyle = col(44, 72, 40, 0.46 * Math.min(1, PLATE * 1.6)); ctx.lineWidth = 2.6 * PX;
        ctx.beginPath(); ctx.ellipse(q(cx) + 0.5 * PX, q(cy) + 0.5 * PX, RX, RY, 0, 0, Math.PI * 2); ctx.stroke();
        const ND = Math.max(80, Math.round(RX * 1.5));
        for (let i = 0; i < ND; i++) {
          if (h(i, 121) > 0.5 || h(Math.floor(i / ND * 7), 140) > 0.6) continue;
          const a = i / ND * Math.PI * 2;
          ctx.fillStyle = col(255, 255, 255, 0.55 * Math.min(1, PLATE * 1.6));
          ctx.fillRect(q(cx + Math.cos(a) * RX), q(cy + Math.sin(a) * RY), 3 * PX, 3 * PX);
        }
        ctx.restore();
        }
      }
      if (keep > 0.01 && o.part !== 'plate') {
        ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const c of cracks) {
          for (const limb of c.limbs) {
            const path = () => { ctx.beginPath(); limb.pts.forEach((p, j) => j ? ctx.lineTo(q(p[0]), q(p[1])) : ctx.moveTo(q(p[0]), q(p[1]))); };
            ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 4 * PX; ctx.strokeStyle = col(150, 205, 240, 0.10 * keep); path(); ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
            ctx.lineWidth = (limb.w > 0.9 ? 3.2 : 2.4) * PX;   // v37 ~1px, pale blue
            ctx.strokeStyle = col(176, 218, 246, Math.min(1, (0.7 + 0.2 * c.a) * keep));
            path(); ctx.stroke();
          }
        }
        for (const s of streaks) {
          const ex = cx + Math.cos(s.a0) * (16 + s.L) * S, ey = cy + Math.sin(s.a0) * (16 + s.L) * S * FLAT;
          ctx.lineWidth = 1.5 * PX; ctx.strokeStyle = col(214, 236, 250, s.a * keep);
          ctx.beginPath(); ctx.moveTo(q(cx + Math.cos(s.a0) * 12 * S), q(cy + Math.sin(s.a0) * 12 * S * FLAT)); ctx.lineTo(q(ex), q(ey)); ctx.stroke();
        }
        ctx.restore();
      }
      for (const ar of arcs) for (const pt of ar.pts) {
        ctx.fillStyle = col(70,140,215,0.85*ar.k*A); ctx.fillRect(pt[0]-2*PX, pt[1]-2*PX, 8*PX, 8*PX);
        ctx.fillStyle = col(170,222,252,0.95*ar.k*A); ctx.fillRect(pt[0], pt[1], 4*PX, 4*PX);
      }
      if (o.part !== 'plate' && T.dens > 0.01) drawDots(ctx, dots, pale);
      if (o.part !== 'plate') { ctx.save(); for (const b of bars) drawBar(ctx, b); ctx.restore(); }
    },
    above(ctx) {
      if (o.part === 'plate') return;
      if (T.dens > 0.01) { drawFlakes(ctx, flakes.slice(0, Math.ceil(flakes.length * 0.5))); drawDots(ctx, dots.filter(d => d.big), []); }
      if (T.orb > 0.01) {
        const r = 13 * S, g = ctx.createRadialGradient(ev.mx, ev.my, 0, ev.mx, ev.my, r);
        g.addColorStop(0, col(246, 253, 255, 0.95 * T.orb)); g.addColorStop(0.45, col(150, 214, 246, 0.8 * T.orb)); g.addColorStop(1, col(110, 180, 226, 0));
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ev.mx, ev.my, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      if (T.dens > 0.01) drawFlakes(ctx, flakes.slice(Math.ceil(flakes.length * 0.5)));
    }
  };

  function squareDot(ctx, x, y, s, a, core, edge) {
    ctx.fillStyle = col(...core, a); ctx.fillRect(x, y, s, s);
    if (edge) {
      const e = PX; ctx.fillStyle = col(...edge, a * 0.95);
      ctx.fillRect(x - e, y - e, s + 2 * e, e); ctx.fillRect(x - e, y + s, s + 2 * e, e);
      ctx.fillRect(x - e, y, e, s); ctx.fillRect(x + s, y, e, s);
    }
  }
  function drawDots(ctx, list, listPale) {
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    for (const d of list) squareDot(ctx, d.x, d.y, d.s, Math.min(1, d.a * 1.2), [252, 254, 255], [30, 72, 132]);
    for (const d of listPale) { ctx.fillStyle = col(208, 232, 244, d.a); ctx.fillRect(d.x, d.y, d.s, d.s); }
    ctx.restore();
  }
  function drawBar(ctx, b) {
    const L = 13 * PX, W = 8 * PX, ca = Math.cos(b.rot), sa = Math.sin(b.rot);
    const at = (u, v) => [q(b.x + ca * u - sa * v), q(b.y + sa * u + ca * v)];
    const poly = [at(-L, -W / 2), at(-L, W / 2), at(L, W / 2), at(L, -W / 2)];
    ctx.globalAlpha = clamp(b.a * A);
    ctx.fillStyle = 'rgb(12,36,68)'; ctx.beginPath(); poly.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill();
    const inner = [at(-L + PX, -W / 2 + PX), at(-L + PX, W / 2 - PX), at(L - PX, W / 2 - PX), at(L - PX, -W / 2 + PX)];
    ctx.fillStyle = 'rgb(88,163,224)'; ctx.beginPath(); inner.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill();
    const hi = [at(-L + 2 * PX, -W / 2 + PX), at(-L + 2 * PX, -W / 2 + 2 * PX), at(L - 2 * PX, -W / 2 + 2 * PX), at(L - 2 * PX, -W / 2 + PX)];
    ctx.fillStyle = 'rgb(196,229,250)'; ctx.beginPath(); hi.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgb(240,250,255)'; ctx.fillRect(at(-L + PX, -PX)[0], at(-L + PX, -PX)[1], PX, 2 * PX);
    ctx.globalAlpha = 1;
  }
  function drawFlakes(ctx, list) {
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    for (const f of list) {
      const rpx = Math.max(3, Math.round(f.r * 3.2 * 1.5)), a = clamp(f.a) * A, w = 4.5 * PX;
      ctx.fillStyle = col(255, 255, 255, 0.96 * a);
      for (let k = 0; k < 3; k++) {
        const an = k * Math.PI / 3 + f.spin, ca = Math.cos(an), sa = Math.sin(an);
        for (let s = 1; s <= rpx; s++) {
          const u = s * PX, x = f.x + ca * u, y = f.y + sa * u;
          ctx.fillRect(q(x), q(y), w, w); ctx.fillRect(q(f.x - ca * u), q(f.y - sa * u), w, w);
          if (s === Math.round(rpx * 0.6) || s === Math.round(rpx * 0.88)) {
            const tl = (s === Math.round(rpx * 0.6) ? 2.4 : 1.6) * S * 1.5;
            const tx = Math.cos(an + 1.05) * tl, ty = Math.sin(an + 1.05) * tl;
            ctx.fillRect(q(x + tx), q(y + ty), w, w); ctx.fillRect(q(f.x - ca * u - tx), q(f.y - sa * u - ty), w, w);
          }
        }
      }
      ctx.fillStyle = col(255, 255, 255, 0.96 * a); ctx.fillRect(q(f.x - PX), q(f.y - PX), 3 * PX, 3 * PX);
    }
    ctx.restore();
  }
  function drawBanks(ctx, list) {
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    for (const b of list) {
      const rows = [];
      let top = 1e9, bot = -1e9;
      for (const l of b.lobes) { top = Math.min(top, b.by + l.dy - l.r); bot = Math.max(bot, b.by + l.dy + l.r); }
      const y0 = Math.round(top * 3.2) / 3.2, y1 = Math.round(bot * 3.2) / 3.2;
      for (let y = y0; y <= y1; y += PX) {
        let x0 = 1e9, x1 = -1e9;
        for (const l of b.lobes) {
          const dy = y - (b.by + l.dy), q2 = l.r * l.r - dy * dy;
          if (q2 <= 0) continue;
          const hw = Math.sqrt(q2) * b.k;
          x0 = Math.min(x0, b.bx + l.dx - hw); x1 = Math.max(x1, b.bx + l.dx + hw);
        }
        if (x1 <= x0) continue;
        // torn edge:? row gets its own noise so the outline is ragged, not a smooth oval
        const yy = Math.round(y * 3.2), yb = Math.floor(yy / 4), wob = 0.88 + 0.20 * h(yb, 71 + Math.round(b.bx)) + 0.06 * h(yy, 72);
        if (h(yb, 73 + Math.round(b.by)) > 0.93) continue;
        rows.push([q(b.bx + (x0 - b.bx) * wob), y, Math.max(PX, q(b.bx + (x1 - b.bx) * wob) - q(b.bx + (x0 - b.bx) * wob))]);
      }
      ctx.fillStyle = col(252, 254, 255, 0.97 * b.a * A);
      for (const r of rows) ctx.fillRect(r[0], r[1], r[2], PX);
      ctx.fillStyle = col(255, 255, 255, 0.85 * b.a * A);
      for (let i = 0; i < rows.length; i += 4) {
        const r = rows[i];
        ctx.fillRect(r[0] - PX * 1.5, r[1], PX, PX);
        ctx.fillRect(r[0] + r[2] + PX * 1.5, r[1], PX, PX);
      }
      const firstRow = rows[0], lastRow = rows[rows.length - 1];
      if (firstRow) for (let x = firstRow[0]; x < firstRow[0] + firstRow[2]; x += 4 * PX) ctx.fillRect(q(x), firstRow[1] - PX * 1.5, PX, PX);
      if (lastRow) for (let x = lastRow[0]; x < lastRow[0] + lastRow[2]; x += 4 * PX) ctx.fillRect(q(x), lastRow[1] + PX * 1.5, PX, PX);
    }
    ctx.restore();
  }
}
// END effect.mjs
return Object.freeze({ plan, DURATION });
})();
