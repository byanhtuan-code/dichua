// Small tools for camera moves.

export const lerp = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * t) : a + (b - a) * t);
export const clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
/** Fast at first, then gliding out. */
export const out = (t, k = 3) => 1 - (1 - clamp(t)) ** k;
export const into = (t, k = 3) => clamp(t) ** k;
/** Between a and b as t runs from t0 to t1, eased. */
export const ramp = (t, t0, t1, a, b, ease = smooth) => lerp(a, b, ease((t - t0) / (t1 - t0)));

/** Random numbers that are the same every time. */
export const dice = (seed) => { let s = Math.floor(seed * 1000) >>> 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d); s = Math.imul(s ^ (s >>> 12), 0x297a2d39); s ^= s >>> 15; return (s >>> 0) / 2 ** 32; }; };

/** A smooth path through points [t, value…]. */
export function path(...keys) {
  return (t) => {
    const n = keys.length;
    if (t <= keys[0][0]) return keys[0].slice(1);
    if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
    let i = 0;
    while (keys[i + 1][0] < t) i++;
    const [a, b, c, d] = [keys[Math.max(i - 1, 0)], keys[i], keys[i + 1], keys[Math.min(i + 2, n - 1)]];
    const h = c[0] - b[0], u = (t - b[0]) / h;
    return b.slice(1).map((_, k) => {
      k++;
      const m0 = i > 0 ? (c[k] - a[k]) / (c[0] - a[0]) * h : (c[k] - b[k]);
      const m1 = i + 2 < n ? (d[k] - b[k]) / (d[0] - b[0]) * h : (c[k] - b[k]);
      const u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * b[k] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * c[k] + (u3 - u2) * m1;
    });
  };
}
/** The unrest of a camera in somebody's hands. */
export function hand(t, amount = 1, seed = 0) {
  const n = (f, p) => Math.sin(t * f * 6.283 + p + seed) + 0.6 * Math.sin(t * f * 2.31 * 6.283 + p * 2.7 + seed * 1.7) + 0.35 * Math.sin(t * f * 4.7 * 6.283 + p * 5.1);
  return [n(0.31, 0.4), n(0.27, 2.1), n(0.36, 4.4)].map((v) => v * amount * 0.5);
}
export const add = (a, b) => a.map((v, i) => v + b[i]);
/** A place at `dist` from `p`, in direction `deg` on the map, `h` higher. */
export const off = (p, deg, dist, h = 0) => [p[0] + Math.cos(deg * Math.PI / 180) * dist, p[1] + Math.sin(deg * Math.PI / 180) * dist, p[2] + h];
