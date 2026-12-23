"""Ground textures and leaf decals: real geometry, photographed from straight above.

    blender -b --factory-startup -noaudio --python tools/blender/terrain.py -- [options] name...

    --view      lit pictures of the maps in build/view/: 3 x 3 repeat, close up, game camera
    --look      only the pictures, from the raw maps made earlier
    --draft     half size and few samples
    name        loam moss litter sand mud shallow deep wood, leaf0 ... leaf5, or 'ground', 'decals', 'all'

A ground texture covers 4 x 4 tiles. Everything is built on a height field that
wraps round: grains, chips, needles and leaves are dropped on it one after another,
each comes to rest on what lies there already, and what crosses one edge reappears
at the opposite one. Cycles then renders colour, normal, roughness, occlusion and
height in one go as AOVs, with no light in the scene.

Raw maps go to build/raw/ground_<i>_<name>.npz and build/raw/decal_leaf<i>.npz:
c = sRGB colour with height (ground) or coverage (decals) in alpha,
n = normal X, normal Y, roughness, occlusion. tools/encode.py makes the AVIFs.
"""
import math
import os
import subprocess
import sys
import time
import traceback

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

from instar import mats, scene                                  # noqa: E402
from instar.geom import TAU, curve, fbm, smooth, unit           # noqa: E402
from instar.mats import S                                       # noqa: E402

T = 4.0                                                         # tiles along one edge
MARGIN = 0.45                                                   # built beyond the edge, for occlusion
LAYERS = ['loam', 'moss', 'litter', 'sand', 'mud', 'shallow', 'deep', 'wood']


# ------------------------------------------------------------------ periodic fields
# Maps are (n, n) arrays, row = y, column = x, both rising, one period = T tiles.

def perlin(n, cells, seed):
    rng = np.random.default_rng(seed)
    a = rng.uniform(0, TAU, (cells, cells))
    gx, gy = np.cos(a), np.sin(a)
    x = (np.arange(n) + 0.5) * cells / n
    i = np.floor(x).astype(int)
    f = x - i
    u = f * f * f * (f * (f * 6 - 15) + 10)
    i0, i1 = i % cells, (i + 1) % cells
    fx, fy = f[None, :], f[:, None]

    def corner(iy, ix, dx, dy):
        k = np.ix_(iy, ix)
        return gx[k] * dx + gy[k] * dy
    a00, a10 = corner(i0, i0, fx, fy), corner(i0, i1, fx - 1, fy)
    a01, a11 = corner(i1, i0, fx, fy - 1), corner(i1, i1, fx - 1, fy - 1)
    ux, uy = u[None, :], u[:, None]
    return (((a00 * (1 - ux) + a10 * ux) * (1 - uy) + (a01 * (1 - ux) + a11 * ux) * uy) * 1.5).astype('f4')


def field(n, cells, octaves=4, gain=0.5, seed=0):
    """Fractal noise, about -1..1. `cells` lumps across the texture in the first octave."""
    out, amp, tot = 0, 1.0, 0.0
    for o in range(octaves):
        c = cells * 2 ** o
        if c > n / 2:
            break
        out = out + perlin(n, c, seed * 101 + o) * amp
        tot += amp
        amp *= gain
    return out / tot


def at(M, x, y):
    """Bilinear lookup at positions in tiles."""
    n = len(M)
    u, v = np.asarray(x) * n / T - 0.5, np.asarray(y) * n / T - 0.5
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    i0, j0, i1, j1 = i % n, j % n, (i + 1) % n, (j + 1) % n
    return (M[j0, i0] * (1 - a) + M[j0, i1] * a) * (1 - b) + (M[j1, i0] * (1 - a) + M[j1, i1] * a) * b


def blur(M, sigma):
    """Gaussian blur, sigma in tiles."""
    n = len(M)
    f = np.fft.fftfreq(n, T / n)
    k = np.exp(-2 * (math.pi * sigma) ** 2 * (f[None, :n // 2 + 1] ** 2 + f[:, None] ** 2))
    return np.fft.irfft2(np.fft.rfft2(M) * k, s=(n, n)).astype('f4')


def slope(M):
    k = len(M) / T / 2
    return (np.roll(M, -1, 1) - np.roll(M, 1, 1)) * k, (np.roll(M, -1, 0) - np.roll(M, 1, 0)) * k


def warp(M, dx, dy):
    """M looked up at positions pushed about by dx, dy (tiles)."""
    n = len(M)
    g = (np.arange(n) + 0.5) * T / n
    return at(M, g[None, :] + dx, g[:, None] + dy).astype('f4')


def worley(n, cells, seed, jitter=0.9):
    """Periodic cells: distance to the nearest seed, to the second, and the nearest one's number."""
    rng = np.random.default_rng(seed)
    p = 0.5 + jitter * (rng.random((cells, cells, 2)) - 0.5)
    x = (np.arange(n) + 0.5) * cells / n
    X, Y = np.meshgrid(x, x)
    I, J = np.floor(X).astype(int), np.floor(Y).astype(int)
    d1, d2, who = np.full((n, n), 9.0, 'f4'), np.full((n, n), 9.0, 'f4'), np.zeros((n, n), int)
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            a, b = (I + di) % cells, (J + dj) % cells
            q = p[b, a]
            d = np.hypot(I + di + q[..., 0] - X, J + dj + q[..., 1] - Y).astype('f4')
            near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d))
            who = np.where(near, b * cells + a, who)
            d1 = np.where(near, d, d1)
    k = T / cells
    return d1 * k, d2 * k, who


def spread(count, rng, tries=12):
    """Evenly spread random points (each new one keeps away from the others)."""
    pts = np.zeros((count, 2))
    for i in range(count):
        c = rng.uniform(0, T, (tries, 2))
        if i:
            d = np.abs(c[:, None] - pts[None, :i])
            d = np.minimum(d, T - d)
            c = c[(d ** 2).sum(2).min(1).argmax()][None]
        pts[i] = c[0]
    return pts


# ------------------------------------------------------------------ settling

class Bed:
    """The surface so far. Things dropped on it rest on it and become part of it."""

    def __init__(self, H, rng):
        self.H = np.array(H, 'f4')
        self.n = len(self.H)
        self.k = self.n / T
        self.rng = rng
        self._cap = {}

    def cap(self, r):
        m = max(1.0, round(r * self.k * 2) / 2)
        if m not in self._cap:
            g = np.arange(-int(m), int(m) + 1)
            X, Y = np.meshgrid(g, g)
            d = (X * X + Y * Y) / (m * m)
            ok = d <= 1
            self._cap[m] = X[ok], Y[ok], np.sqrt(1 - d[ok]).astype('f4')
        return self._cap[m]

    def _under(self, x, y, r):
        X, Y, prof = self.cap(r)
        return ((int(y * self.k) + Y) % self.n) * self.n + (int(x * self.k) + X) % self.n, prof

    def roll(self, x, y, r, q=0.8, tries=5, reach=0.8, sink=0.15):
        """Drop a ball of radius r (height q r) at x, y, let it roll about for the
        lowest place nearby, and leave it there. Returns its centre."""
        H = self.H.reshape(-1)
        best = None
        for t in range(tries + 1):
            a, b = (x, y) if t == 0 else (best[1] + self.rng.normal(0, reach * r), best[2] + self.rng.normal(0, reach * r))
            i, prof = self._under(a, b, r)
            z = float((H[i] + prof * r * q).max())
            if best is None or z < best[0]:
                best = (z, a, b, i, prof)
        z, x, y, i, prof = best
        z -= sink * r * q
        H[i] = np.maximum(H[i], z + prof * r * q)
        return x % T, y % T, z

    def balls(self, P, R, q=0.8, tries=5, reach=0.8, sink=0.15):
        out = np.zeros((len(R), 3))
        for k, r in enumerate(R):
            out[k] = self.roll(P[k, 0], P[k, 1], r, q, tries, reach, sink)
        return out

    def sprinkle(self, P, R, lift=0.3):
        """Dust: laid on the surface, too small to change it."""
        return np.stack([P[:, 0], P[:, 1], at(self.H, P[:, 0], P[:, 1]) + R * lift], 1)

    def stamp(self, x, y, z):
        """Raise the surface to the points given (a cloud denser than the map)."""
        i = (np.floor(np.asarray(y) * self.k).astype(int) % self.n) * self.n + np.floor(np.asarray(x) * self.k).astype(int) % self.n
        np.maximum.at(self.H.reshape(-1), i.ravel(), np.asarray(z, 'f4').ravel())

    def lean(self, P, sigma=0.03):
        """Surface normals at P, taken from a smoothed surface."""
        gx, gy = slope(blur(self.H, sigma))
        return unit(np.stack([-at(gx, P[:, 0], P[:, 1]), -at(gy, P[:, 0], P[:, 1]), np.ones(len(P))], 1))


def spin(rng, n):
    """Random orientations as rotation matrices."""
    q = unit(rng.normal(0, 1, (n, 4)))
    w, x, y, z = q.T
    return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], 1),
                     np.stack([2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], 1),
                     np.stack([2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)], 1)], 1)


def upright(N, yaw, tilt=0.0, rng=None):
    """Orientations whose z axis follows N (with random tilt), turned by yaw."""
    N = np.asarray(N, float)
    if tilt:
        N = unit(N + rng.normal(0, tilt, N.shape))
    a = np.stack([np.cos(yaw), np.sin(yaw), np.zeros(len(N))], 1)
    x = unit(a - N * (a * N).sum(1, keepdims=True))
    return np.stack([x, np.cross(N, x), N], 2)


# ------------------------------------------------------------------ prototypes: (positions, triangles[, vertex values])

_ico = {}


def ico(level):
    if level not in _ico:
        p = (1 + 5 ** 0.5) / 2
        v = [(-1, p, 0), (1, p, 0), (-1, -p, 0), (1, -p, 0), (0, -1, p), (0, 1, p), (0, -1, -p), (0, 1, -p), (p, 0, -1), (p, 0, 1), (-p, 0, -1), (-p, 0, 1)]
        f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
             (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
        v, f = unit(np.array(v, float)), np.array(f)
        for _ in range(level):
            e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
            u, inv = np.unique(e, axis=0, return_inverse=True)
            m = inv.reshape(3, -1) + len(v)
            v = np.concatenate([v, unit(v[u[:, 0]] + v[u[:, 1]])])
            f = np.concatenate([np.stack([f[:, 0], m[0], m[2]], 1), np.stack([f[:, 1], m[1], m[0]], 1), np.stack([f[:, 2], m[2], m[1]], 1), m.T])
        _ico[level] = v, f
    return _ico[level]


def clod(seed, level=4, lumps=22, size=(0.28, 0.5), rough=0.16):
    """Soil aggregate: small pellets stuck together, broken flat here and there."""
    rng = np.random.default_rng(seed)
    d, f = ico(level)
    c = unit(rng.normal(0, 1, (lumps, 3))) * rng.uniform(0.3, 0.72, (lumps, 1)) * (1, rng.uniform(0.7, 1), rng.uniform(0.6, 0.9))
    r = rng.uniform(*size, lumps)
    b = (d + 0.10 * np.stack([fbm(d, 5, 2, seed + k) for k in range(3)], 1)) @ c.T
    q = b * b - (c * c).sum(1) + r * r
    t = np.maximum(np.where(q > 0, b + np.sqrt(np.maximum(q, 0)), 0).max(1), 0.45)
    n = unit(rng.normal(0, 1, (7, 3)))
    cut = (np.maximum(d @ n.T, 1e-3) / rng.uniform(0.62, 0.95, 7)).max(1)
    t = np.minimum(t, 1 / cut)
    p = d * (t * (1 + rough * fbm(d, 4, 2, seed) + rough * 0.7 * fbm(d, 11, 3, seed + 9)))[:, None]
    return p / np.abs(p).max(), f


def shard(seed, level=3, planes=16, soft=9.0, flat=1.0, rough=0.02):
    """Mineral grain: a worn polyhedron. `soft` large = sharp edges."""
    rng = np.random.default_rng(seed)
    d, f = ico(level)
    n = unit(rng.normal(0, 1, (planes, 3)))
    k = rng.uniform(0.62, 1.0, planes)
    t = np.maximum(d @ n.T, 1e-3) / k
    t = (t ** soft).sum(1) ** (-1 / soft)
    p = d * (t * (1 + rough * fbm(d, 3, 3, seed)))[:, None] * (1, rng.uniform(0.72, 1), rng.uniform(0.6, 0.9) * flat)
    return p / np.abs(p).max(), f


def cobble(seed, level=4, rough=0.05):
    """Stream-worn pebble."""
    rng = np.random.default_rng(seed)
    d, f = ico(level)
    e = rng.uniform(2.1, 3.0)
    t = (np.abs(d) ** e).sum(1) ** (-1 / e)
    p = d * (t * (1 + 0.16 * fbm(d, 0.9, 2, seed) + rough * fbm(d, 2.6, 2, seed + 7)))[:, None]
    p = p * (1, rng.uniform(0.62, 0.95), rng.uniform(0.42, 0.72))
    return p / np.abs(p).max(), f


def flake(seed, rings=7, segs=30, curl=0.25, torn=0.3, long=1.0, thick=0.04):
    """Thin scrap of bark or leaf with a torn outline."""
    rng = np.random.default_rng(seed)
    a = np.linspace(0, TAU, segs, endpoint=False)
    e = np.stack([np.cos(a), np.sin(a), np.zeros(segs)], 1)
    out = 1 + torn * fbm(e, 1.4, 4, seed) + torn * 0.4 * fbm(e, 6, 2, seed + 3)
    co = [np.zeros((1, 3))]
    for i in range(1, rings + 1):
        co.append(e * (out * i / rings)[:, None])
    co = np.concatenate(co) * (long, 1 / long ** 0.5, 1)
    k = rng.uniform(0, TAU)
    s = co[:, 0] * math.cos(k) + co[:, 1] * math.sin(k)
    co[:, 2] = curl * (s * s - 0.25) * rng.choice([-1, 1]) + 0.10 * fbm(co, 2.2, 3, seed + 5)
    f = [(0, 1 + j, 1 + (j + 1) % segs) for j in range(segs)]
    for i in range(rings - 1):
        for j in range(segs):
            p, q = 1 + i * segs, 1 + (j + 1) % segs + i * segs
            f += [(p + j, p + j + segs, q + segs), (p + j, q + segs, q)]
    f = np.array(f)
    # Second side, so that edges have some body.
    n = len(co)
    rim = [(n - segs + j, 2 * n - segs + j, 2 * n - segs + (j + 1) % segs) for j in range(segs)] + \
          [(n - segs + j, 2 * n - segs + (j + 1) % segs, n - segs + (j + 1) % segs) for j in range(segs)]
    return np.concatenate([co + (0, 0, thick / 2), co - (0, 0, thick / 2)]), np.concatenate([f, f[:, ::-1] + n, np.array(rim)])


def leaves(at_, along, out, length, width, rng, fold=0.35, droop=0.25):
    """Tiny pointed leaves, eight triangles each, folded along the middle. at_: feet,
    along: directions they point in, out: which way their faces look."""
    n = len(at_)
    d = unit(along)
    side = unit(np.cross(out, d))
    up = np.cross(d, side)
    l, w = np.broadcast_to(length, (n,))[:, None], np.broadcast_to(width, (n,))[:, None]
    spot = lambda t, s, h: at_ + d * l * t + side * w * s - up * (w * h + l * droop * t * t)
    co = np.stack([spot(0, 0, 0), spot(0.24, 0.5, 0), spot(0.26, 0, fold), spot(0.24, -0.5, 0),
                   spot(0.62, 0.3, 0), spot(0.64, 0, fold * 0.6), spot(0.62, -0.3, 0), spot(1, 0, 0)], 1).reshape(-1, 3)
    f = np.array([(0, 2, 1), (0, 3, 2), (1, 2, 5), (1, 5, 4), (2, 3, 6), (2, 6, 5), (4, 5, 7), (5, 6, 7)])
    f = (np.arange(n)[:, None, None] * 8 + f[None]).reshape(-1, 3)
    return co, f, np.tile([0.0, 0.3, 0.2, 0.3, 0.7, 0.6, 0.7, 1.0], n), np.repeat(rng.random(n), 8)


def shoot(rng, P, D, O, L, A):
    """Returns a function that wraps a path (k, 3) in overlapping leaves, like a plaited cord."""
    def cover(path, n, size, tone, open_=0.45, thick=0.16):
        t = np.linspace(0.0, 1, n)
        k = np.linspace(0, 1, len(path))
        p = np.stack([np.interp(t, k, path[:, i]) for i in range(3)], 1)
        d = unit(np.gradient(p, axis=0))
        s = unit(np.cross(d, (0, 0, 1)))
        u = np.cross(s, d)
        # Only the upper two thirds of the cord is ever seen.
        a = math.pi / 2 + np.sin(np.arange(n) * 2.4 + rng.uniform(0, 6)) * 2.0 + rng.normal(0, 0.2, n)
        r = np.cos(a)[:, None] * s + np.sin(a)[:, None] * u
        z = size * (1.08 - 0.5 * t ** 2.5) * rng.uniform(0.8, 1.2, n)
        P.append(p + r * size * thick)
        D.append(d + r * (open_ * (1 - 0.5 * t[:, None]) * rng.uniform(0.6, 1.4, (n, 1))))
        O.append(unit(r + d * 0.15))
        L.append(z)
        A.append(tone + 0.42 * t ** 1.5)
    return cover


def frond(seed, pairs=13, per=74, wide=0.36):
    """One feather of moss, stem along +X from 0 to 1: side branches in two rows,
    every branch plaited from small leaves."""
    rng = np.random.default_rng(seed)
    P, D, O, L, A = [], [], [], [], []
    cover = shoot(rng, P, D, O, L, A)
    bend = rng.normal(0, 0.22)
    sag = rng.uniform(0.06, 0.2)

    def spine(t):
        return np.stack([t, bend * t * t, sag * 4 * t * (1 - t) * 0.6 - 0.04 * t], -1)
    q = np.linspace(0, 1, 12)
    for i in range(pairs):
        t = 0.08 + 0.87 * (i / (pairs - 1)) ** 0.9
        reach = wide * math.sin(math.pi * (0.12 + 0.82 * t)) ** 0.8 * rng.uniform(0.6, 1.15) * (1 - 0.15 * t)
        for sgn in (-1, 1):
            if rng.random() < 0.08:
                continue
            b = spine(np.array(t + rng.uniform(-0.02, 0.02)))
            ang = math.radians(rng.uniform(44, 66) - 20 * t)
            v = np.array([math.cos(ang), sgn * math.sin(ang), rng.uniform(-0.12, 0.2)])
            path = b + v * (q[:, None] * reach) + np.array([rng.uniform(0.1, 0.5), 0, rng.uniform(-0.35, 0.05)]) * (q[:, None] ** 2 * reach)
            cover(path, max(10, int(per * reach / wide)), 0.031, 0.18 + 0.32 * t)
    cover(spine(q), 170, 0.042, 0.22, 0.35)
    P, D, O, L, A = (np.concatenate(v) for v in (P, D, O, L, A))
    co, f, v, r = leaves(P, D, O, L, L * 0.42, rng, 0.25, 0.1)
    return co, f, dict(reach=v, lot=r, young=np.repeat(A, 8))


def star(seed, whorls=6, each=9):
    """An upright moss shoot seen from above: whorls of narrow leaves, radius 1."""
    rng = np.random.default_rng(seed)
    P, D, O, L, A = [], [], [], [], []
    for w in range(whorls):
        k = w / (whorls - 1)
        n = each - (w > 2)
        a = np.arange(n) * TAU / n + w * 2.4 + rng.normal(0, 0.13, n)
        el = math.radians(8 + 58 * k ** 1.4) + rng.normal(0, 0.08, n)
        e = np.stack([np.cos(a), np.sin(a), np.zeros(n)], 1)
        P.append(e * 0.05 + np.array([0, 0, 0.55 * k]))
        D.append(e * np.cos(el)[:, None] + np.stack([np.zeros(n), np.zeros(n), np.sin(el)], 1))
        O.append(unit(np.array([0, 0, 1.0]) * np.cos(el)[:, None] - e * np.sin(el)[:, None]))
        L.append(rng.uniform(0.85, 1.1, n) * (1.0 - 0.45 * k))
        A.append(np.full(n, 0.15 + 0.6 * k))
    P, D, O, L, A = (np.concatenate(v) for v in (P, D, O, L, A))
    co, f, v, r = leaves(P, D, O, L, 0.13, rng, 0.35, 0.3)
    return co, f, dict(reach=v, lot=r, young=np.repeat(A, 8))


# ------------------------------------------------------------------ materials

class G(mats.Graph):
    """Expression graph (see mats.py) with inputs for scattered things and for the periodic ground."""

    merged = False                                              # one mesh holding many things, instead of instances

    def own(self, name):
        """A value of the grain this point belongs to."""
        kind = 'GEOMETRY' if self.merged else 'INSTANCER'
        return self.once('i_' + name, lambda: S(self, self.node('ShaderNodeAttribute', attribute_name=name, attribute_type=kind).outputs['Fac']))

    def vmath(self, op, a, b, c=None):
        n = self.node('ShaderNodeVectorMath', operation=op)
        for v, i in zip((a, b, c), n.inputs):
            if v is not None:
                self.link(v, i)
        return S(self, n.outputs[0])

    def grain(self):
        """Position inside a scattered grain, in tiles, unlike any other grain's."""
        def make():
            s, k = self.own('size'), self.own('seed')
            p = self.vmath('MULTIPLY', self.pos(), self.vec(s, s, s))
            return self.vmath('ADD', p, self.vec(k * 91.0, k * 37.0, k * 53.0))
        return self.once('grain', make)

    def place(self):
        return self.once('place', lambda: self.xyz(S(self, self.node('ShaderNodeNewGeometry').outputs['Position'])))

    def up(self):
        """How much the surface faces the sky."""
        return self.once('up', lambda: self.xyz(S(self, self.node('ShaderNodeNewGeometry').outputs['Normal']))[2])

    def ring(self):
        """The ground wrapped on a torus in four dimensions: noise read there is periodic."""
        def make():
            x, y, _ = self.place()
            a, b = x * (TAU / T), y * (TAU / T)
            r = T / TAU
            return self.vec(a.cos() * r, a.sin() * r, b.cos() * r), b.sin() * r
        return self.once('ring', make)

    def turf(self, scale, detail=4.0, rough=0.5, seed=0.0):
        """Periodic noise over the ground plane."""
        v, w = self.ring()
        n = self.node('ShaderNodeTexNoise', noise_dimensions='4D')
        self.link(self.vmath('ADD', v, (seed * 7.1, seed * 3.3, seed * 5.9)), n.inputs['Vector'])
        self.link(w, n.inputs['W'])
        for k, x in (('Scale', scale), ('Detail', detail), ('Roughness', rough)):
            n.inputs[k].default_value = x
        return S(self, n.outputs[0])

    def chart(self, name):
        """A periodic numpy map, made available with `charts`."""
        def make():
            x, y, _ = self.place()
            n = self.node('ShaderNodeTexImage', image=bpy.data.images[name], interpolation='Linear', extension='REPEAT')
            self.link(self.vec(x / T, y / T), n.inputs[0])
            return S(self, n.outputs[0])
        return self.once('c_' + name, make)

    def cavity(self, dist=0.22):
        return self.once('cav', lambda: self.ao(dist, samples=2))


def chart(name, M):
    im = bpy.data.images.new(name, M.shape[1], M.shape[0], float_buffer=True, is_data=True)
    a = np.ones(M.shape + (4,), 'f4')
    a[..., :3] = M[..., None]
    im.pixels.foreach_set(a.ravel())
    im.update()
    return im


def surface(name, fn, merged=False):
    """fn(g) gives color, rough and height (tiles) as in mats.py; the result
    carries them as render passes instead of light."""
    g = G(name)
    g.merged = merged
    ch = fn(g)
    col = ch['color'] if isinstance(ch['color'], S) else g.mix(0.0, ch['color'], ch['color'])
    if ch.get('height') is not None:
        b = g.node('ShaderNodeBump')
        b.inputs['Distance'].default_value, b.inputs['Strength'].default_value = 1.0, 1.0
        g.link(ch['height'], b.inputs['Height'])
        n = S(g, b.outputs[0])
    else:
        n = S(g, g.node('ShaderNodeNewGeometry').outputs['Normal'])
    for k, v in (('alb', col), ('nrm', n), ('pak', g.vec(ch.get('rough', 0.8), g.cavity(), g.place()[2]))):
        o = g.node('ShaderNodeOutputAOV')
        o.aov_name = k
        g.link(v, o.inputs['Color'])
    # An opaque surface: rays would pass through a dark emitter and add up the passes.
    g.nt.links.new(g.node('ShaderNodeBsdfDiffuse').outputs[0], g.node('ShaderNodeOutputMaterial').inputs['Surface'])
    return g.mat


# ------------------------------------------------------------------ into Blender

def mesh(name, co, faces, mat, smooth_=True, **attrs):
    """Triangles or quads as an (m, k) array; attrs are per-vertex floats or vectors."""
    co, faces = np.asarray(co, 'f4'), np.asarray(faces, 'i4')
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(co))
    me.vertices.foreach_set('co', co.ravel())
    me.loops.add(faces.size)
    me.loops.foreach_set('vertex_index', faces.ravel())
    me.polygons.add(len(faces))
    k = faces.shape[1]
    me.polygons.foreach_set('loop_start', np.arange(0, faces.size, k, dtype='i4'))
    me.polygons.foreach_set('loop_total', np.full(len(faces), k, 'i4'))
    me.update(calc_edges=True)
    me.polygons.foreach_set('use_smooth', np.full(len(faces), smooth_))
    for nm, a in attrs.items():
        a = np.asarray(a, 'f4')
        vec = a.ndim == 2
        me.attributes.new(nm, 'FLOAT_VECTOR' if vec else 'FLOAT', 'POINT').data.foreach_set('vector' if vec else 'value', a.ravel())
    me.materials.append(mat)
    return bpy.data.objects.new(name, me)


def show(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def around(ob):
    """An object that wraps: linked copies one period away on every side."""
    show(ob)
    for dx in (-T, 0, T):
        for dy in (-T, 0, T):
            if dx or dy:
                show(bpy.data.objects.new(ob.name, ob.data)).location = (dx, dy, 0)


def base(H, mat):
    """The bare ground as one displaced grid, a margin wider than the texture."""
    n = len(H)
    m = int(math.ceil(MARGIN * n / T))
    i = np.arange(-m, n + m)
    x = (i + 0.5) * T / n
    X, Y = np.meshgrid(x, x)
    co = np.stack([X, Y, H[np.ix_(i % n, i % n)]], 2).reshape(-1, 3)
    w = len(i)
    a = (np.arange(w - 1)[:, None] * w + np.arange(w - 1)[None, :]).ravel()
    return show(mesh('ground', co, np.stack([a, a + 1, a + w + 1, a + w], 1), mat))


_group = [None]


def scatter(name, protos, mat, P, rot, scale, rng, pick=None, **own):
    """Instances of the prototypes at P with rotation matrices and scales (n,) or
    (n, 3). `own` values reach the material through g.own(); `size` and `seed`
    always do."""
    P = np.asarray(P, float)
    n = len(P)
    col = bpy.data.collections.new(name)
    for i, (co, f, *more) in enumerate(protos):
        col.objects.link(mesh(f'{name}{i:03}', co, f, mat, rest=co, **(more[0] if more else {})))
    scale = np.asarray(scale, float)
    s3 = np.repeat(scale[:, None], 3, 1) if scale.ndim == 1 else scale
    idx = rng.integers(0, len(protos), n) if pick is None else pick
    eul = np.stack([np.arctan2(rot[:, 2, 1], rot[:, 2, 2]), -np.arcsin(np.clip(rot[:, 2, 0], -1, 1)), np.arctan2(rot[:, 1, 0], rot[:, 0, 0])], 1)
    own = dict(own, size=s3.max(1), seed=rng.random(n))
    # Repeat whatever reaches over an edge.
    xy = P[:, :2] % T
    keep = []
    for dx in (-T, 0, T):
        for dy in (-T, 0, T):
            q = xy + (dx, dy)
            r = MARGIN + s3.max(1)
            ok = ((q > -r[:, None]) & (q < T + r[:, None])).all(1)
            keep.append((np.nonzero(ok)[0], q[ok]))
    k = np.concatenate([a for a, _ in keep])
    co = np.concatenate([np.concatenate([b for _, b in keep]), P[k, 2:3]], 1)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(k))
    me.vertices.foreach_set('co', co.astype('f4').ravel())

    def put(nm, kind, fld, a):
        me.attributes.new(nm, kind, 'POINT').data.foreach_set(fld, np.asarray(a)[k].ravel())
    put('idx', 'INT', 'value', np.asarray(idx, 'i4'))
    put('rot', 'FLOAT_VECTOR', 'vector', eul.astype('f4'))
    put('scl', 'FLOAT_VECTOR', 'vector', s3.astype('f4'))
    for nm, a in own.items():
        put(nm, 'FLOAT', 'value', np.broadcast_to(np.asarray(a, 'f4'), (n,)))
    ob = show(bpy.data.objects.new(name, me))
    ng = bpy.data.node_groups.new(name, 'GeometryNodeTree')
    for io in ('INPUT', 'OUTPUT'):
        ng.interface.new_socket('Geometry', in_out=io, socket_type='NodeSocketGeometry')
    N, L = ng.nodes.new, ng.links.new

    def named(kind, nm):
        a = N('GeometryNodeInputNamedAttribute')
        a.data_type = kind
        a.inputs[0].default_value = nm
        return next(s for s in a.outputs if s.enabled)
    gi, go, inst, ci, e = N('NodeGroupInput'), N('NodeGroupOutput'), N('GeometryNodeInstanceOnPoints'), N('GeometryNodeCollectionInfo'), N('FunctionNodeEulerToRotation')
    ci.inputs['Collection'].default_value = col
    ci.inputs['Separate Children'].default_value = ci.inputs['Reset Children'].default_value = True
    inst.inputs['Pick Instance'].default_value = True
    L(gi.outputs[0], inst.inputs['Points'])
    L(ci.outputs[0], inst.inputs['Instance'])
    L(named('INT', 'idx'), inst.inputs['Instance Index'])
    L(named('FLOAT_VECTOR', 'rot'), e.inputs[0])
    L(e.outputs[0], inst.inputs['Rotation'])
    L(named('FLOAT_VECTOR', 'scl'), inst.inputs['Scale'])
    L(inst.outputs[0], go.inputs[0])
    ob.modifiers.new('scatter', 'NODES').node_group = ng
    return ob


def support(s, h):
    """The straight line a stiff thing comes to rest on when dropped over heights
    h at stations s: it touches one point on either side of its middle."""
    hull = []
    for p in zip(s, h):
        while len(hull) > 1 and (hull[-1][0] - hull[-2][0]) * (p[1] - hull[-2][1]) >= (hull[-1][1] - hull[-2][1]) * (p[0] - hull[-2][0]):
            hull.pop()
        hull.append(p)
    mid = (s[0] + s[-1]) / 2
    for a, b in zip(hull, hull[1:]):
        if a[0] <= mid <= b[0]:
            break
    return a[1] + (b[1] - a[1]) / max(b[0] - a[0], 1e-9) * (s - a[0])


def strands(name, bed, rng, mat, P, length, radius, bend=0.4, stiff=True, segs=6, taper=(0.7, 0.35), flat=1.0, bury=0.3, knots=0.0, tone=None):
    """Needles, twigs and rootlets as one mesh. `bend` is the turn (radians) over
    the whole length. Stiff ones lie on the two highest points under them, limp
    ones follow the ground. Vertex values: rest = (across, across, along), tone, seed."""
    co, faces, rest, tn, sd, base_ = [], [], [], [], [], 0
    ring_a = np.linspace(0, TAU, segs, endpoint=False)
    for i, (x, y) in enumerate(P):
        L, r = length[i], radius[i]
        m = int(np.clip(L / 0.02, 7, 90))
        s = np.linspace(-L / 2, L / 2, m)
        turn = np.cumsum(np.interp(s, np.linspace(s[0], s[-1], 6), rng.normal(0, 1, 6))) * bend * 2.2 / m
        a = rng.uniform(0, TAU) + turn - turn[m // 2]
        px, py = np.cumsum(np.cos(a)) * L / m, np.cumsum(np.sin(a)) * L / m
        px, py = px - px[m // 2] + x, py - py[m // 2] + y
        nx, ny = -np.sin(a), np.cos(a)
        h = np.maximum(at(bed.H, px, py), np.maximum(at(bed.H, px + nx * r * 0.6, py + ny * r * 0.6), at(bed.H, px - nx * r * 0.6, py - ny * r * 0.6)))
        if stiff:
            z = support(s, h)
        else:
            z = h.copy()
            for _ in range(int(3 + 0.05 * m)):
                z = np.maximum(h, np.convolve(np.pad(z, 2, 'edge'), (0.15, 0.2, 0.3, 0.2, 0.15), 'valid') - 0.002)
            z = np.convolve(np.pad(z, 2, 'edge'), (0.1, 0.2, 0.4, 0.2, 0.1), 'valid')
        z = z + r * flat * (1 - bury)
        t = np.linspace(0, 1, m)
        w = r * np.minimum(1, np.minimum((t + 0.012) / 0.05 * (1 - taper[0]) + taper[0], (1.012 - t) / 0.12 * (1 - taper[1]) + taper[1]))
        if knots:
            w = w * (1 + knots * np.interp(t, np.linspace(0, 1, max(5, m // 5)), rng.normal(0, 1, max(5, m // 5))))
        c, sn = np.cos(ring_a)[None, :], np.sin(ring_a)[None, :]
        X = px[:, None] + nx[:, None] * c * w[:, None]
        Y = py[:, None] + ny[:, None] * c * w[:, None]
        Z = z[:, None] + sn * w[:, None] * flat
        ends = np.array([[px[0], py[0], z[0]], [px[-1], py[-1], z[-1]]])
        co += [np.stack([X, Y, Z], 2).reshape(-1, 3), ends]
        rest += [np.stack([c * w[:, None], sn * w[:, None], np.repeat(s[:, None], segs, 1)], 2).reshape(-1, 3), np.array([[0, 0, s[0]], [0, 0, s[-1]]])]
        k = m * segs + 2
        j = np.arange(segs)
        q = (np.arange(m - 1)[:, None] * segs + j).ravel()
        q2 = (np.arange(m - 1)[:, None] * segs + (j + 1) % segs).ravel()
        faces += [np.stack([q, q2, q2 + segs, q + segs], 1) + base_,
                  np.stack([np.full(segs, k - 2), (j + 1) % segs, j, j], 1) + base_,
                  np.stack([np.full(segs, k - 1), (m - 1) * segs + j, (m - 1) * segs + (j + 1) % segs, (m - 1) * segs + (j + 1) % segs], 1) + base_]
        tn.append(np.full(k, rng.random() if tone is None else tone[i]))
        sd.append(np.full(k, rng.random()))
        base_ += k
        # Let later things lie on it.
        ss = np.linspace(0, m - 1, max(4, int(L * bed.k * 1.6)))
        for o in np.linspace(-0.9, 0.9, max(1, int(r * bed.k * 3))):
            f = lambda v: np.interp(ss, np.arange(m), v)
            bed.stamp(f(px + nx * w * o), f(py + ny * w * o), f(z) + f(w) * flat * math.sqrt(1 - o * o))
    co, faces = np.concatenate(co), np.concatenate(faces)
    # The end caps are triangles with a doubled corner.
    tri = faces[:, 2] == faces[:, 3]
    v = dict(rest=np.concatenate(rest), tone=np.concatenate(tn), seed=np.concatenate(sd), size=np.ones(len(co)))
    around(mesh(name, co, np.concatenate([faces[~tri][:, [0, 1, 2]], faces[~tri][:, [0, 2, 3]], faces[tri][:, :3]]), mat, **v))


def soften(Z):
    """3 x 3 blur that keeps the borders where they are."""
    Q = np.pad(Z, 1, 'edge')
    Q = Q[:-2] + 2 * Q[1:-1] + Q[2:]
    return (Q[:, :-2] + 2 * Q[:, 1:-1] + Q[:, 2:]) / 16


def torn(rng, X, Y, R, holes=1.2, rag=1.0):
    """Outline of a torn leaf scrap about 2 R across: positive inside, in tiles."""
    q = np.stack([X.ravel(), Y.ravel(), np.zeros(X.size)], 1)
    sd = int(rng.integers(9999))
    k = int(rng.integers(3, 7))
    a = (np.arange(k) + rng.uniform(-0.32, 0.32, k)) * TAU / k + rng.uniform(0, TAU)
    f = np.min([R * rng.uniform(0.62, 1.12) - X * np.cos(b) - Y * np.sin(b) for b in a], 0)
    f = f + R * rag * (0.26 * fbm(q, 1.3 / R, 2, sd) + 0.10 * fbm(q, 6 / R, 3, sd + 1)).reshape(X.shape)
    for _ in range(rng.poisson(holes)):
        c, r = rng.uniform(-0.75, 0.75, 2) * R, R * rng.uniform(0.04, 0.2)
        f = np.minimum(f, np.hypot(X - c[0], (Y - c[1]) * rng.uniform(0.6, 1.6)) - r * (1 + 0.5 * fbm(q, 2 / r, 2, sd + 2).reshape(X.shape)))
    # The patch it is cut from ends at 1.35 R: never let that show as a straight edge.
    return np.minimum(f, R * (1.17 + 0.20 * fbm(q, 2.4 / R, 3, sd + 3).reshape(X.shape).clip(-1, 0.7)) - np.hypot(X, Y))


def sheet_mesh(X, Y, Z, f):
    """Quads of a grid where f > 0, with the border pulled onto f = 0. Returns
    positions, quads and the indices of the grid points used."""
    h = X[0, 1] - X[0, 0]
    gy, gx = np.gradient(f, h)
    g2 = np.maximum(gx * gx + gy * gy, 0.05)
    out = f < 0
    st = np.clip(-f / g2, 0, 2.5 * h) * out
    X, Y = X + gx * st, Y + gy * st
    ok = np.maximum(np.maximum(f[1:, 1:], f[:-1, :-1]), np.maximum(f[1:, :-1], f[:-1, 1:])) > 0
    j, i = np.nonzero(ok)
    w = X.shape[1]
    q = np.stack([j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i], 1)
    used, inv = np.unique(q, return_inverse=True)
    return X, Y, inv.reshape(q.shape), used


def scraps(name, bed, rng, mat, P, size, curl=0.25, soft=0.6, holes=1.2, rag=1.0, tone=None, outline=None, cells=52, gap=0.006, yaw=None, crumple=0.06, rim=0.10):
    """Leaf fragments that sag onto the ground, as one mesh. Vertex values:
    rest = position on the leaf they were torn from, edge = distance from the
    outline, tone, seed."""
    acc = {k: [] for k in ('co', 'f', 'rest', 'edge', 'tone', 'seed')}
    base_ = 0
    for i, (x, y) in enumerate(P):
        R = size[i]
        g = np.linspace(-1.35 * R, 1.35 * R, cells)
        X, Y = np.meshgrid(g, g)
        f = (outline or torn)(rng, X, Y, R, holes, rag)
        a = rng.uniform(0, TAU) if yaw is None else yaw[i]
        c, s_ = math.cos(a), math.sin(a)
        wx, wy = x + c * X - s_ * Y, y + s_ * X + c * Y
        G_ = at(bed.H, wx, wy)
        # Its own shape: rolled about some axis, crumpled a little.
        b = rng.uniform(0, TAU)
        r = X * math.cos(b) + Y * math.sin(b)
        q = np.stack([X.ravel(), Y.ravel(), np.zeros(X.size)], 1)
        own_ = rng.normal(0, curl) * r * r / R + crumple * R * fbm(q, 1.8 / R, 3, int(rng.integers(9999))).reshape(X.shape)
        # Dry edges turn up or down.
        own_ += np.clip(1 - f / (0.45 * R), 0, 1.3) ** 2 * R * rng.normal(rim * 0.6, rim)
        # It lies on the high points, then sags between them.
        m = f > 0
        if m.sum() < 8:
            continue
        A = np.stack([X[m], Y[m], np.ones(m.sum())], 1)
        k = np.linalg.lstsq(A, G_[m] - own_[m], rcond=None)[0]
        z = own_ + k[0] * X + k[1] * Y + k[2]
        z += np.percentile((G_ - z)[m], 96 - 45 * soft)
        for _ in range(int(4 + 10 * soft)):
            z = np.maximum(soften(z), G_ + gap)
        z = soften(soften(z))
        Xs, Ys, quads, used = sheet_mesh(X, Y, z, f)
        wx, wy = x + c * Xs - s_ * Ys, y + s_ * Xs + c * Ys
        acc['co'].append(np.stack([wx, wy, z], 2).reshape(-1, 3)[used])
        acc['f'].append(quads + base_)
        o = rng.uniform((-2, -4), (2, 4))
        acc['rest'].append(np.stack([Xs + o[0], Ys + o[1], np.zeros_like(X)], 2).reshape(-1, 3)[used])
        acc['edge'].append(np.maximum(f, 0).ravel()[used])
        n = len(used)
        acc['tone'].append(np.full(n, rng.random() if tone is None else tone[i]))
        acc['seed'].append(np.full(n, rng.random()))
        base_ += n
        # Later things lie on it. Three points per cell each way leave no pinholes.
        for u in (0, 1 / 3, 2 / 3):
            for v in (0, 1 / 3, 2 / 3):
                mix = lambda M: (M[:-1, :-1] * (1 - u) + M[:-1, 1:] * u) * (1 - v) + (M[1:, :-1] * (1 - u) + M[1:, 1:] * u) * v
                ok = mix(f) > 0
                bed.stamp(mix(wx)[ok], mix(wy)[ok], mix(z)[ok])
    acc = {k: np.concatenate(v) for k, v in acc.items()}
    co, f = acc.pop('co'), acc.pop('f')
    around(mesh(name, co, f, mat, size=np.ones(len(co)), **acc))


def photograph(size, samples, width=T, transparent=False):
    """Render the passes from above. Returns alb, nrm, pak, alpha; top row first."""
    import OpenImageIO as oiio
    sc = bpy.context.scene
    vl = bpy.context.view_layer
    for k in ('alb', 'nrm', 'pak'):
        a = vl.aovs.add()
        a.name, a.type = k, 'COLOR'
    cam = show(bpy.data.objects.new('above', bpy.data.cameras.new('above')))
    cam.location = (width / 2, width / 2, 8)
    cam.data.type, cam.data.ortho_scale, cam.data.clip_end = 'ORTHO', width, 20
    sc.camera = cam
    c, r = sc.cycles, sc.render
    c.samples, c.use_adaptive_sampling, c.use_denoising = samples, False, False
    c.filter_width = 1.3
    c.max_bounces = 0
    r.film_transparent = transparent
    r.resolution_x = r.resolution_y = size
    r.resolution_percentage = 100
    r.image_settings.media_type = 'MULTI_LAYER_IMAGE'
    r.image_settings.file_format, r.image_settings.color_depth = 'OPEN_EXR_MULTILAYER', '32'
    r.filepath = os.path.join(bpy.app.tempdir, 'passes.exr')
    bpy.ops.render.render(write_still=True)
    i, out, k = oiio.ImageInput.open(r.filepath), {}, 0
    while i.seek_subimage(k, 0):
        names = i.spec().channelnames
        a = i.read_image('float').reshape(size, size, -1)
        for c_, nm in enumerate(names):
            out[nm.split('.', 1)[-1]] = a[..., c_]
        k += 1
    i.close()
    os.remove(r.filepath)
    get = lambda n: np.stack([out[f'{n}.{c}'] for c in 'RGB'], -1)
    return get('alb'), get('nrm'), get('pak'), out['Combined.A']


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x < 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-6) ** (1 / 2.4) - 0.055)


def linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def byte(x):
    return (np.clip(x, 0, 1) * 255 + 0.5).astype('u1')


def luma(a):
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def even_out(a, sigma=0.10, reach=0.36):
    """Soft limit on how far any patch wider than sigma tiles strays from the
    average colour, so that no single leaf or stone gives the repeat away."""
    out = []
    for c in range(3):
        x = np.log(np.maximum(blur(a[..., c], sigma), 1e-4) / a[..., c].mean())
        out.append(a[..., c] * np.exp(reach * np.tanh(x / reach) - x))
    return np.stack(out, -1)


EVEN = dict(loam=0.20, litter=0.15, deep=0.16, moss=0.30, shallow=0.28, mud=0.30, wood=0.24)
GAIN = dict(litter=1.20, deep=1.10)                              # exposure, to keep the layers in one family


def develop(name, i, size, samples):
    """Render a built ground and store its maps."""
    alb, nrm, pak, _ = photograph(size, samples)
    alb = even_out(alb, reach=EVEN.get(name, 0.36)) * GAIN.get(name, 1.0)
    z = pak[..., 2]
    mid = z.mean()
    reach = max(np.percentile(z, 99.7) - mid, mid - np.percentile(z, 0.3))
    length = np.linalg.norm(nrm, axis=2, keepdims=True)
    n = nrm / np.maximum(length, 1e-6)
    # Bumps too fine for the texture still scatter light.
    rough = np.sqrt(np.clip(pak[..., 0] ** 2 + (1 - np.clip(length[..., 0], 0, 1)) * 0.5, 0, 1))
    c = np.concatenate([srgb(alb), 0.5 + 0.5 * (z - mid)[..., None] / reach], 2)
    n = np.concatenate([n[..., :2] * 0.5 + 0.5, rough[..., None], pak[..., 1:2]], 2)
    out = f'{ROOT}/build/raw/ground_{i}_{name}.npz'
    np.savez_compressed(out, c=byte(c), n=byte(n), span=np.float32(reach * 2))
    lum = luma(alb)
    print(f'[{name}] albedo {lum.mean():.3f} (5% {np.percentile(lum, 5):.3f}, 95% {np.percentile(lum, 95):.3f}), '
          f'rgb {alb.mean((0, 1)).round(3)}, rough {rough.mean():.2f}, occlusion {pak[..., 1].mean():.2f}, height 0..1 = {reach * 2:.3f} tiles')
    return out


# ------------------------------------------------------------------ the eight grounds

def soil_color(g, tone, fine, dark='#40301f', base='#765940', light='#ab8862'):
    return g.ramp((tone * 0.66 + fine * 0.34).sat(), (0.2, dark), (0.52, base), (0.84, light))


def crumb_mat(g):
    """Soil aggregate: matt, porous, with specks of sand and humus."""
    p, s = g.grain(), g.own('size')
    big, fine = g.noise(14, 4, 0.6, vec=p), g.noise(120, 4, 0.7, vec=p)
    pore = g.cells(75, 'SMOOTH_F1', vec=p, smooth=0.3)
    col = soil_color(g, g.own('tone') * 0.72 + big * 0.28, fine)
    pick = g.cells(62, out='Color', vec=p)
    dot = g.cells(62, vec=p).step(0.42, 0.3)
    spec = (pick - 0.94).step(0.0, 0.01) * dot
    col = g.mix(spec * 0.55, col, '#b9a182')
    col = g.mix((pick - 0.09).step(0.0, -0.01) * dot * 0.6, col, '#22160e')
    col = g.mix(g.cavity().step(0.1, 0.8).inv() * 0.5, col, '#21150d')
    return dict(color=col, rough=0.93 - spec * 0.45, height=(pore * 0.005 + fine * 0.008).min(s * 0.5))


def mineral_mat(g):
    """Quartz, feldspar, a little iron. tone picks the kind, 0..1."""
    p, k = g.grain(), g.own('tone')
    v = g.noise(30, 4, 0.6, 0.6, vec=p)
    fine = g.noise(150, 3, 0.6, vec=p)
    col = g.ramp(k, (0.0, '#3d3630'), (0.10, '#6b5a48'), (0.25, '#a8743f'), (0.45, '#b99a70'), (0.62, '#c9b596'), (0.8, '#d6cbb8'), (1.0, '#b4a796'))
    col = g.tint(col, val=0.72 + v * 0.5)
    col = g.mix(g.cavity().step(0.1, 0.8).inv() * 0.45, col, '#3a2a1c')
    return dict(color=col, rough=(0.3 + fine * 0.4 + v * 0.1).sat(), height=fine * 0.0035)


def bare_soil(g):
    big, mid, fine = g.turf(1.6, 4, 0.55), g.turf(22, 4, 0.6, 1), g.turf(130, 4, 0.65, 2)
    col = soil_color(g, big * 0.4 + mid * 0.45, fine)
    col = g.mix(g.cavity().step(0.1, 0.8).inv() * 0.6, col, '#21150d')
    return dict(color=col, rough=0.95, height=mid * 0.012 + fine * 0.006)


def scrap_mat(g):
    """Bits of bark and leaf far gone in decay."""
    p, k = g.grain(), g.own('tone')
    a, f = g.noise(1, 4, 0.65, vec=g.stretch(18, 90, 40, vec=p)), g.noise(120, 3, 0.6, vec=p)
    b = g.noise(16, 4, 0.6, vec=p)
    col = g.ramp(k, (0.0, '#2c1c12'), (0.3, '#4f3421'), (0.55, '#74512f'), (0.8, '#8a6844'), (1.0, '#786653'))
    col = g.tint(col, val=0.45 + a * 0.6 + b * 0.5)
    col = g.mix((b - 0.5).step(0.0, 0.12) * 0.55, col, '#3a2718')
    col = g.mix(g.cavity().step(0.1, 0.8).inv() * 0.5, col, '#21150d')
    return dict(color=col, rough=0.75 + f * 0.2, height=a * 0.009 + f * 0.003)


def root_mat(g):
    """Rootlets and plant fibre."""
    p, k = g.pos(), g.own('tone')
    v = g.noise(1, 3, 0.6, vec=g.vmath('ADD', g.stretch(120, 120, 14), g.vec(g.own('seed') * 77.0, 0.0, 0.0)))
    col = g.ramp(k, (0.0, '#38261a'), (0.45, '#6f5034'), (0.8, '#a07f55'), (1.0, '#b99c72'))
    col = g.tint(col, val=0.65 + v * 0.7)
    return dict(color=g.mix(g.cavity().step(0.1, 0.7).inv() * 0.5, col, '#21150d'), rough=0.7, height=v * 0.004)


def lognorm(rng, n, mid, spread_, lo, hi):
    return np.clip(mid * np.exp(rng.normal(0, spread_, n)), lo, hi)


def crumbs(bed, rng, mat, protos, sizes, name, tone=(0.5, 0.2), sink=0.2, q=0.8, tries=5, P=None, reach=0.8):
    """Settle soil crumbs of the given radii, largest first."""
    R = np.sort(sizes)[::-1]
    P = bed.balls(rng.uniform(0, T, (len(R), 2)) if P is None else P, R, q, tries, reach, sink)
    scatter(name, protos, mat, P, spin(rng, len(R)), R * 1.12, rng, tone=np.clip(rng.normal(*tone, len(R)), 0, 1))
    return P


def loam(rng):
    n = 1024
    H = 0.11 * field(n, 5, 3, 0.55, 1) + 0.04 * field(n, 14, 4, 0.6, 2)
    bed = Bed(H, rng)
    base(H, surface('soil', bare_soil))
    crumb = surface('crumb', crumb_mat)
    clods = [clod(i, 5, 26) for i in range(20)]
    small = [clod(40 + i, 3, 12, (0.35, 0.6)) for i in range(16)]
    dust = [clod(80 + i, 1, 6, (0.5, 0.7)) for i in range(8)]
    # A crumb floor, clods on it, then finer stuff that runs into the gaps.
    crumbs(bed, rng, crumb, small, lognorm(rng, 7000, 0.0155, 0.35, 0.008, 0.035), 'floor', (0.42, 0.2), 0.3)
    crumbs(bed, rng, crumb, clods, lognorm(rng, 330, 0.082, 0.3, 0.05, 0.15), 'clod', (0.54, 0.12), 0.34, tries=3, P=spread(330, rng), reach=0.5)
    crumbs(bed, rng, crumb, clods, lognorm(rng, 2300, 0.030, 0.36, 0.016, 0.06), 'lump', (0.53, 0.2), 0.25, tries=7)
    crumbs(bed, rng, crumb, small, lognorm(rng, 9000, 0.0125, 0.32, 0.007, 0.024), 'crumb', (0.5, 0.24), tries=8, reach=1.6)
    m = 24000
    R = lognorm(rng, m, 0.0052, 0.35, 0.002, 0.010)
    scatter('dust', dust, crumb, bed.sprinkle(rng.uniform(0, T, (m, 2)), R), spin(rng, m), R * 1.1, rng, tone=np.clip(rng.normal(0.5, 0.28, m), 0, 1))
    # Scraps, rootlets, grit.
    m = 380
    R = lognorm(rng, m, 0.028, 0.4, 0.014, 0.065)
    P = bed.balls(spread(m, rng, 5), R * 0.6, 0.35, 4)
    scatter('scrap', [flake(i, long=1 + 0.8 * (i % 4), torn=0.5) for i in range(20)], surface('scrap', scrap_mat), P,
            upright(bed.lean(P), rng.uniform(0, TAU, m), 0.25, rng), R, rng, tone=0.10 + 0.72 * rng.random(m) ** 1.3)
    m = 150
    strands('root', bed, rng, surface('root', root_mat, True), spread(m, rng, 4), lognorm(rng, m, 0.36, 0.4, 0.15, 0.8), lognorm(rng, m, 0.0034, 0.3, 0.002, 0.006), 0.9, False, tone=rng.random(m) ** 2 * 0.8)
    m = 1300
    R = lognorm(rng, m, 0.0078, 0.4, 0.004, 0.017)
    P = bed.balls(rng.uniform(0, T, (m, 2)), R, 0.8, 3)
    scatter('grit', [shard(i, 2) for i in range(12)], surface('grit', mineral_mat), P, spin(rng, m), R * 1.1, rng, tone=rng.beta(1.6, 1.8, m))


def moss_mat(g):
    a = g.attr
    fine = g.noise(26, 3, 0.6)
    age = (a('young') * 0.70 + g.own('tone') * 0.46 + a('reach') * 0.26 + (a('lot') - 0.5) * 0.30 - 0.15).sat()
    col = g.ramp(age, (0.05, '#363a12'), (0.3, '#55661a'), (0.55, '#7f9129'), (0.8, '#a9b442'), (1.0, '#d0d06a'))
    col = g.tint(col, hue=(g.own('seed') - 0.5) * 0.035, sat=0.95, val=0.86 + fine * 0.28)
    col = g.mix(g.cavity().step(0.05, 0.62).inv() * 0.78, col, '#13140a')
    return dict(color=col, rough=0.60 + fine * 0.15)


def moss_floor(g):
    f = g.turf(40, 4, 0.6)
    return dict(color=g.ramp(f, (0.3, '#12110a'), (0.7, '#2c280f')), rough=0.95, height=f * 0.01)


def moss(rng):
    n = 512
    H = 0.10 * field(n, 6, 2, 0.45, 5) + 0.05 * field(n, 13, 2, 0.5, 6)
    bed = Bed(H, rng)
    base(H - 0.24, surface('mossfloor', moss_floor))
    green = surface('moss', moss_mat)
    fronds, stars = [frond(i) for i in range(18)], [star(i) for i in range(10)]
    way = field(n, 4, 2, 0.5, 9) * 5

    thick = np.zeros((128, 128), 'f4')
    u, v = np.meshgrid(np.linspace(-0.42, 0.42, 20), np.linspace(-0.3, 0.3, 14))
    ok = (u / 0.45) ** 2 + (v / 0.30) ** 2 < 1
    u, v = u[ok], v[ok]

    def lay(name, protos, m, z, size, tone, lift, loose=0.7):
        """Shoots go wherever the carpet is still thin."""
        R = lognorm(rng, m, size, 0.2, size * 0.6, size * 1.6)
        P, yaw = np.zeros((m, 2)), np.zeros(m)
        for i in range(m):
            c = rng.uniform(0, T, (40, 2))
            a = at(way, c[:, 0], c[:, 1]) + rng.normal(0, loose, 40)
            x = c[:, :1] + (np.cos(a)[:, None] * u - np.sin(a)[:, None] * v) * R[i]
            y = c[:, 1:] + (np.sin(a)[:, None] * u + np.cos(a)[:, None] * v) * R[i]
            q = (np.floor(y * 32).astype(int) % 128) * 128 + np.floor(x * 32).astype(int) % 128
            b = thick.reshape(-1)[q].mean(1).argmin()
            P[i], yaw[i] = c[b], a[b]
            thick.reshape(-1)[np.unique(q[b])] += 1
        thick[:] = np.minimum(thick, np.median(thick)) * 0.5
        N = bed.lean(np.concatenate([P, np.zeros((m, 1))], 1), 0.12)
        # Tips point up a little, out of the carpet.
        head = np.stack([np.cos(yaw), np.sin(yaw), np.zeros(m)], 1)
        N = unit(N + rng.normal(0, 0.12, (m, 3)) - head * rng.uniform(*lift, m)[:, None])
        q = np.stack([P[:, 0], P[:, 1], at(H, P[:, 0], P[:, 1]) + z + rng.normal(0, 0.03, m)], 1)
        if lift[1]:
            q[:, :2] -= head[:, :2] * R[:, None] * 0.5
        scatter(name, protos, green, q, upright(N, yaw), R, rng, tone=np.clip(rng.normal(*tone, m), 0, 1))
    lay('under', fronds, 330, -0.20, 0.85, (0.16, 0.05), (0, 0.15))
    lay('tuft', stars, 260, -0.17, 0.12, (0.4, 0.1), (0, 0), 3)
    lay('mid', fronds, 120, -0.10, 0.85, (0.44, 0.08), (0.02, 0.22))
    lay('top', fronds, 58, 0.0, 0.85, (0.68, 0.07), (0.05, 0.28))


def veins(g, p, spacing=0.5):
    """Leaf venation in leaf coordinates (x across from the midrib, y along).
    Returns the big veins, the ladder between them and the finest net, 0..1."""
    wob = g.noise(1.6, 2, 0.5, vec=p) - 0.5
    fine = g.noise(9, 2, 0.5, vec=p) - 0.5
    x, y, _ = g.xyz(p)
    off = x.abs()
    s = y - off * 0.85 + wob * 0.5
    a = ((s / spacing).fract() - 0.5).abs() * spacing
    big = a.step(0.022, 0.006).max((off + fine * 0.01).step(0.045, 0.02))
    t = (off * 0.85 + y * 0.7 + wob * 0.7 + fine * 0.16) / (spacing * 0.17)
    b = (t.fract() - 0.5).abs() * spacing * 0.17
    lad = b.step(0.009, 0.002)
    net = g.cells(44, 'DISTANCE_TO_EDGE', vec=p).step(0.10, 0.02)
    return big, lad, net


def deadleaf_mat(g):
    """Leaf litter in every stage of decay; tone runs from black through russet to straw."""
    p = g.vmath('ADD', g.pos(), g.vec(0.0, 0.0, g.own('seed') * 40.0))
    big, lad, net = veins(g, p)
    n, f = g.noise(3.2, 5, 0.62, vec=p), g.noise(70, 4, 0.62, vec=p)
    k = g.own('tone')
    col = g.ramp(k, (0.0, '#2a1d14'), (0.2, '#4a3320'), (0.4, '#704b2a'), (0.58, '#8d673a'), (0.78, '#ab8b58'), (0.92, '#8f7f64'), (1.0, '#b19a70'))
    col = g.tint(col, hue=(g.own('seed') - 0.52) * 0.028, val=0.60 + n * 0.62 + f * 0.22)
    # Rot spreads in blotches, darker towards the edges; some of it bleaches the leaf.
    rot = (n + g.attr('edge').step(0.10, 0.0) * 0.18 - 0.56).step(0.0, 0.10)
    col = g.mix(rot * 0.68, col, '#271910')
    pale = (g.noise(4.5, 4, 0.6, vec=p, seed=4) - 0.60).step(0.0, 0.06)
    col = g.mix(pale * 0.16, col, '#94846a')
    vein = (big * 0.62).max(lad * 0.30).max(net * 0.17)
    col = g.mix(vein * k.step(0.75, 0.30), col, '#a5834f')
    col = g.mix(vein * k.step(0.45, 0.85) * 0.8, col, '#5b3d22')
    spots = (g.cells(11, out='Color', vec=p) - 0.86).step(0.0, 0.01) * g.cells(11, vec=p).step(0.24, 0.16)
    col = g.mix(spots * 0.8, col, '#1d130d')
    col = g.mix(g.cavity().step(0.12, 0.85).inv() * 0.72, col, '#170f09')
    h = big * 0.012 + lad * 0.005 + net * 0.0022 + n * 0.024 + f * 0.0035
    return dict(color=col, rough=(0.62 + f * 0.22 + rot * 0.12 - big * 0.08).sat(), height=h)


def needle_mat(g):
    """Fallen conifer needles: a groove along the middle, a dull shine."""
    p = g.vmath('ADD', g.stretch(1, 1, 0.12), g.vec(0.0, 0.0, g.own('seed') * 55.0))
    x, _, z = g.xyz()
    v, f = g.noise(60, 3, 0.6, vec=p), g.noise(5, 3, 0.6, vec=p)
    col = g.ramp(g.own('tone'), (0.0, '#33211a'), (0.3, '#64401f'), (0.6, '#8f6230'), (0.85, '#a98048'), (1.0, '#8e8468'))
    col = g.tint(col, val=0.62 + v * 0.45 + f * 0.35)
    col = g.mix((x.abs()).step(0.010, 0.002) * 0.4, col, '#3a2415')
    col = g.mix(g.cavity().step(0.08, 0.7).inv() * 0.5, col, '#1c120b')
    return dict(color=col, rough=0.42 + v * 0.25, height=v * 0.004 + (x.abs()).step(0.0, 0.010) * 0.006)


def twig_mat(g):
    p = g.vmath('ADD', g.stretch(1, 1, 0.2), g.vec(0.0, 0.0, g.own('seed') * 55.0))
    s, f = g.noise(48, 5, 0.65, 0.4, vec=p), g.noise(140, 3, 0.6, vec=p)
    crack = g.cells(26, 'DISTANCE_TO_EDGE', vec=p).step(0.10, 0.0)
    col = g.ramp((s * 0.8 + g.own('tone') * 0.35 - 0.08), (0.25, '#2c1f15'), (0.5, '#5a4430'), (0.8, '#8a7052'))
    col = g.mix(crack * 0.6, col, '#22170f')
    col = g.mix(g.cavity().step(0.08, 0.7).inv() * 0.5, col, '#1c120b')
    return dict(color=col, rough=0.85, height=s * 0.012 + f * 0.003 - crack * 0.010)


def litter(rng):
    n = 1024
    bed = Bed(0.10 * field(n, 5, 3, 0.55, 11) + 0.03 * field(n, 14, 4, 0.6, 12), rng)
    base(bed.H, surface('soil', bare_soil))
    crumb = surface('crumb', crumb_mat)
    clods = [clod(i, 4, 24) for i in range(14)]
    small = [clod(40 + i, 3, 12, (0.35, 0.6)) for i in range(16)]
    crumbs(bed, rng, crumb, clods, lognorm(rng, 900, 0.045, 0.35, 0.02, 0.10), 'clod', (0.42, 0.18), 0.35, tries=3)
    crumbs(bed, rng, crumb, small, lognorm(rng, 9000, 0.0145, 0.34, 0.007, 0.03), 'crumb', (0.42, 0.22))
    leaf = surface('deadleaf', deadleaf_mat, True)
    even = lambda m, a, b: np.clip(rng.normal(a, b, m), 0, 1)
    needle, twig = surface('needle', needle_mat, True), surface('twig', twig_mat, True)

    def cast(name, m, size, tone, curl=0.25, soft=0.35, holes=1.0, cells=48, gap=0.012, rim=0.10):
        scraps(name, bed, rng, leaf, spread(m, rng, 10), lognorm(rng, m, size, 0.24, size * 0.5, size * 1.6), curl, soft, holes, 1.25, tone=even(m, *tone).clip(0.06, 0.68), cells=cells, gap=gap, rim=rim)

    def needles(name, m):
        strands(name, bed, rng, needle, spread(m, rng, 8), lognorm(rng, m, 0.95, 0.28, 0.35, 1.5), lognorm(rng, m, 0.0195, 0.16, 0.014, 0.027), 0.25, True, 8, (0.7, 0.1), 0.62, tone=even(m, 0.42, 0.2))
    cast('shred', 150, 0.17, (0.20, 0.12), 0.25, cells=34)
    cast('piece', 95, 0.32, (0.34, 0.17), 0.25, cells=60)
    needles('needle', 24)
    m = 16
    strands('twig', bed, rng, twig, spread(m, rng), lognorm(rng, m, 0.8, 0.35, 0.4, 1.4), lognorm(rng, m, 0.020, 0.3, 0.012, 0.034), 0.5, True, 8, (0.9, 0.7), knots=0.10)
    cast('leaf', 36, 0.40, (0.42, 0.10), 0.18, 0.35, 1.6, cells=80, gap=0.02, rim=0.13)
    cast('chip', 100, 0.22, (0.44, 0.15), 0.3, 0.2, gap=0.015, rim=0.16)
    needles('needle2', 14)
    cast('bit', 170, 0.075, (0.45, 0.22), 0.4, 0.2, 0.4, cells=24)
    # Crumbs gather where the ground is low and in loose drifts.
    drift = field(n, 5, 3, 0.6, 31)
    P = rng.uniform(0, T, (9000, 2))
    P = P[at(drift, P[:, 0], P[:, 1]) + rng.normal(0, 0.12, len(P)) > 0.16]
    crumbs(bed, rng, crumb, small, lognorm(rng, len(P), 0.0115, 0.36, 0.005, 0.026), 'top', (0.46, 0.22), tries=9, reach=2.5, P=P)
    P = rng.uniform(0, T, (26000, 2))
    P = P[at(drift, P[:, 0], P[:, 1]) + rng.normal(0, 0.2, len(P)) > 0.16]
    m = len(P)
    R = lognorm(rng, m, 0.0048, 0.35, 0.002, 0.010)
    scatter('dust', [clod(80 + i, 1, 6, (0.5, 0.7)) for i in range(8)], crumb, bed.sprinkle(P, R), spin(rng, m), R * 1.1, rng, tone=even(m, 0.5, 0.28))


def sand_mat(g):
    """Quartz grains, some stained with iron, some clear, a few dark minerals."""
    p, k, sd = g.grain(), g.own('tone'), g.own('seed')
    v, f = g.noise(26, 4, 0.6, 0.8, vec=p), g.noise(170, 3, 0.6, vec=p)
    col = g.ramp(k, (0.0, '#3d352d'), (0.05, '#5a4a3c'), (0.09, '#8a5a30'), (0.25, '#ad8049'), (0.45, '#bd9760'), (0.65, '#c4a577'), (0.82, '#d2bd95'), (0.93, '#b5a88f'), (1.0, '#9d8a70'))
    col = g.tint(col, hue=(sd - 0.5) * 0.03, val=0.66 + v * 0.52)
    # Clouds inside the clear ones, rust in the hollows.
    col = g.mix((v - 0.52).step(0.0, 0.1) * k.step(0.5, 0.8) * 0.4, col, '#e8dcc2')
    col = g.mix(g.cavity().step(0.05, 0.75).inv() * 0.62, col, '#4a3420')
    clear = (sd - 0.72).step(0.0, 0.05)
    return dict(color=col, rough=(0.52 - clear * 0.34 + (f - 0.5) * 0.35 + (v - 0.5) * 0.2).max(0.10).sat(), height=f * 0.0022 * (clear.inv() * 0.8 + 0.2))


def sand_floor(g):
    f = g.turf(90, 4, 0.65)
    return dict(color=g.ramp(f, (0.3, '#3d2a18'), (0.7, '#6d5031')), rough=0.9, height=f * 0.012)


def sand(rng):
    n = 1024
    bed = Bed(0.055 * field(n, 4, 3, 0.5, 21) + 0.02 * field(n, 12, 3, 0.5, 22), rng)
    base(bed.H - 0.03, surface('sandfloor', sand_floor))
    grain = surface('sand', sand_mat)
    kinds = [shard(i, 4, 17, 6 + i % 5 * 1.5, rough=0.035) for i in range(28)]
    fine = [shard(50 + i, 2, 16, 8) for i in range(12)]

    def pour(name, m, mid, sd, lo, hi, tries, reach=1.0):
        R = np.sort(lognorm(rng, m, mid, sd, lo, hi))[::-1] if name == 'under' else lognorm(rng, m, mid, sd, lo, hi)
        P = bed.balls(rng.uniform(0, T, (m, 2)), R, 0.8, tries, reach, 0.12)
        scatter(name, kinds if mid > 0.012 else fine, grain, P, spin(rng, m), R * 1.12, rng, tone=np.clip(0.22 + 0.72 * rng.beta(2.0, 1.8, m) - (rng.random(m) < 0.02) * 0.9 * rng.uniform(0.6, 1, m), 0, 1))
    pour('under', 15000, 0.022, 0.32, 0.011, 0.046, 6)
    pour('over', 9000, 0.0235, 0.36, 0.011, 0.052, 9)
    pour('fines', 16000, 0.0075, 0.35, 0.004, 0.014, 6, 2.0)
    # What the wind left: crumbs of humus and a few fibres.
    m = 260
    crumbs(bed, rng, surface('crumb', crumb_mat), [clod(40 + i, 3, 12, (0.35, 0.6)) for i in range(10)], lognorm(rng, m, 0.012, 0.4, 0.005, 0.03), 'humus', (0.3, 0.2), tries=6)
    m = 26
    strands('fibre', bed, rng, surface('root', root_mat, True), spread(m, rng, 4), lognorm(rng, m, 0.3, 0.4, 0.12, 0.6), lognorm(rng, m, 0.0032, 0.3, 0.002, 0.005), 0.9, False, tone=rng.random(m) * 0.5)


def mud_mat(g):
    """Silt and clay with a film of water. Charts: wet (0 dry .. 1 standing in water), crack."""
    wet, crack = g.chart('wet'), g.chart('crack')
    big, mid, fine = g.turf(1.3, 4, 0.55), g.turf(9, 4, 0.55, 1), g.turf(110, 4, 0.65, 2)
    col = g.ramp((big * 0.45 + mid * 0.35 + fine * 0.25), (0.25, '#58432e'), (0.5, '#765c41'), (0.78, '#98795a'))
    col = g.mix(wet * 0.45, col, '#4b3a2a')
    col = g.mix(crack * 0.6, col, '#2c2017')
    pick = g.turf(230, 2, 0.5, 5)
    col = g.mix((pick - 0.65).step(0.0, 0.05) * 0.35, col, '#b09a7a')
    col = g.mix((pick - 0.35).step(0.0, -0.05) * 0.35, col, '#2c2017')
    col = g.mix(g.cavity().step(0.05, 0.7).inv() * 0.4, col, '#1f1610')
    rough = 0.58 - wet * 0.40 + (fine - 0.5) * 0.3 * (wet.inv() * 0.8 + 0.2) + crack * 0.3
    return dict(color=col, rough=rough.max(0.20).sat(), height=(mid * 0.010 + fine * 0.0055 * (wet.inv() * 0.8 + 0.2)))


def mud(rng):
    n = 1024
    wx, wy = 0.20 * field(n, 5, 4, 0.55, 31), 0.20 * field(n, 5, 4, 0.55, 32)
    d1, d2, who = worley(n, 5, 33, 0.95)
    edge = warp(d2 - d1, wx, wy) * 0.6
    # Cracks open and close along their length; the fine ones come in patches.
    wide = 0.020 * np.clip(0.80 + 2.3 * field(n, 6, 3, 0.5, 34), 0, 1.5)
    d1, d2, _ = worley(n, 12, 35, 0.95)
    edge2 = warp(d2 - d1, wx * 0.7, wy * 0.7) * 0.6
    wide2 = 0.0095 * np.clip(-0.15 + 3.6 * field(n, 5, 3, 0.5, 36), 0, 2.0)
    cut = lambda e, w: np.clip(1 - e / np.maximum(w, 1e-4), 0, 1) * np.clip(w / 0.006, 0, 1)
    c1, c2 = cut(edge, wide), cut(edge2, wide2)
    # Plates sink towards the middle and curl up a little at the rim.
    rim = np.exp(-edge / 0.06) * np.clip(wide / 0.021, 0, 1.4)
    lie = blur(np.random.default_rng(37).normal(0, 1, 25)[who], 0.05) * 0.014
    H = 0.060 * field(n, 4, 3, 0.45, 38) + 0.022 * field(n, 13, 3, 0.5, 39) + 0.004 * field(n, 60, 3, 0.6, 41) + 0.026 * rim + lie
    H = H - 0.10 * smooth(c1 * 1.5) - 0.035 * smooth(c2 * 1.6)
    # Bubbles that burst.
    for x, y in spread(190, rng):
        r = rng.uniform(0.006, 0.022)
        m = int(r * n / T * 2) + 1
        g = np.arange(-m, m + 1)
        X, Y = np.meshgrid(g, g)
        d = np.hypot(X, Y) * T / n / r
        i = np.ix_((int(y * n / T) + g) % n, (int(x * n / T) + g) % n)
        H[i] += r * (-0.55 * np.clip(1 - d ** 2, 0, 1) + 0.20 * np.exp(-((d - 1.15) / 0.28) ** 2))
    H = blur(H, 0.0035)
    low = blur(H, 0.02) - blur(H, 0.5)
    chart('wet', np.clip(0.66 - low * 12 + 0.40 * field(n, 5, 4, 0.55, 40) - rim * 0.35, 0, 1))
    chart('crack', np.clip(c1 * 1.2 + c2 * 1.0, 0, 1))
    base(H, surface('mud', mud_mat))
    bed = Bed(H, rng)
    grit, crumb = surface('grit', mineral_mat), surface('crumb', crumb_mat)
    m = 2600
    R = lognorm(rng, m, 0.0085, 0.45, 0.003, 0.028)
    P = bed.balls(rng.uniform(0, T, (m, 2)), R, 0.8, 1, 0.8, 0.85)
    scatter('grit', [shard(i, 3) for i in range(16)], grit, P, spin(rng, m), R * 1.1, rng, tone=rng.beta(1.3, 2.4, m) * 0.85)
    small = [clod(40 + i, 3, 12, (0.35, 0.6)) for i in range(12)]
    crumbs(bed, rng, crumb, small, lognorm(rng, 1300, 0.0095, 0.45, 0.003, 0.028), 'crumb', (0.40, 0.18), 0.6, tries=12, reach=3.0)
    m = 44
    strands('fibre', bed, rng, surface('root', root_mat, True), spread(m, rng, 4), lognorm(rng, m, 0.35, 0.4, 0.12, 0.8), lognorm(rng, m, 0.0036, 0.3, 0.002, 0.006), 0.9, False, bury=0.9, tone=rng.random(m) * 0.5)


def algae(g, col, p, up, k):
    """A brown-green film on whatever faces the light."""
    a, f = g.noise(3.2, 5, 0.62, vec=p, seed=6), g.noise(80, 4, 0.65, vec=p, seed=7)
    m = ((a - 0.60 + k) * 3.2 + (up - 0.62)).sat() * (0.55 + f * 0.7).sat()
    return g.mix(m * 0.78, col, g.ramp(f, (0.3, '#35371a'), (0.55, '#565a28'), (0.8, '#858142'))), m


def cobble_mat(g):
    """Stream gravel of many origins: seed picks the pattern, tone the colour."""
    p, k, sd = g.grain(), g.own('tone'), g.own('seed')
    n, f = g.noise(5, 5, 0.6, 0.6, vec=p), g.noise(90, 4, 0.65, vec=p)
    col = g.ramp(k, (0.0, '#4a4644'), (0.16, '#6e6a64'), (0.32, '#84786a'), (0.48, '#97805f'), (0.62, '#8a5f42'), (0.74, '#77706c'), (0.87, '#a3967f'), (1.0, '#5d5a50'))
    col = g.tint(col, val=0.66 + n * 0.55 + f * 0.16)
    grit = g.cells(95, out='Color', vec=p)
    col = g.mix((sd - 0.62).step(0.0, 0.02) * (grit - 0.72).step(0.0, 0.05) * 0.6, col, '#c4b8a4')
    col = g.mix((sd - 0.62).step(0.0, 0.02) * (grit - 0.20).step(0.0, -0.05) * 0.7, col, '#2c2826')
    band = ((g.xyz(p)[0] * 11 + n * 2.4).fract() - 0.5).abs().step(0.30, 0.38)
    col = g.mix((sd - 0.34).step(0.0, -0.02) * band * 0.35, col, '#4d4238')
    col, m = algae(g, col, p, g.up(), 0.07)
    col = g.mix(g.cavity().step(0.1, 0.8).inv() * 0.6, col, '#1f1b12')
    return dict(color=col, rough=(0.42 + f * 0.25 + m * 0.2).sat(), height=n * 0.006 + f * 0.0022)


def silt_mat(g):
    big, mid, fine = g.turf(1.6, 4, 0.55, 3), g.turf(14, 4, 0.6, 4), g.turf(120, 4, 0.68, 5)
    col = g.ramp((big * 0.4 + mid * 0.35 + fine * 0.35), (0.3, '#4d432e'), (0.52, '#6d6044'), (0.8, '#958666'))
    green = (g.turf(3.5, 5, 0.62, 8) - 0.50).step(0.0, 0.13)
    col = g.mix(green * 0.5, col, '#56572c')
    col = g.mix(g.cavity().step(0.1, 0.8).inv() * 0.6, col, '#1f1b12')
    return dict(color=col, rough=0.75, height=mid * 0.012 + fine * 0.007)


def weed_mat(g):
    k = g.own('tone')
    v = g.noise(1, 3, 0.6, vec=g.vmath('ADD', g.stretch(120, 120, 10), g.vec(g.own('seed') * 77.0, 0.0, 0.0)))
    col = g.ramp(k, (0.0, '#2b2f14'), (0.5, '#4d5a20'), (1.0, '#7f8838'))
    col = g.tint(col, val=0.7 + v * 0.6)
    return dict(color=g.mix(g.cavity().step(0.05, 0.7).inv() * 0.5, col, '#1f1b12'), rough=0.6)


def shallow(rng):
    n = 1024
    bed = Bed(0.10 * field(n, 4, 3, 0.5, 51) + 0.03 * field(n, 12, 3, 0.5, 52), rng)
    stone = surface('cobble', cobble_mat)
    big, mid, small = [cobble(i, 5) for i in range(18)], [cobble(30 + i, 4) for i in range(18)], [cobble(60 + i, 3) for i in range(14)]
    floor = bed.H.copy()

    def gravel(name, kinds, m, size, sd, lo, hi, tries, sink, even=False, hues=(0, 1)):
        R = np.sort(lognorm(rng, m, size, sd, lo, hi))[::-1]
        P = bed.balls(spread(m, rng) if even else rng.uniform(0, T, (m, 2)), R * 0.86, 0.62, tries, 0.7, sink)
        N = bed.lean(P, 0.1)
        scatter(name, kinds, stone, P, upright(N, rng.uniform(0, TAU, m), 0.28, rng), R * 1.05, rng, tone=rng.uniform(*hues, m))
    gravel('sandy', small, 9000, 0.019, 0.38, 0.008, 0.04, 2, 0.3)
    gravel('stone', big, 95, 0.20, 0.24, 0.12, 0.33, 3, 0.42, True, (0.10, 0.48))
    gravel('gravel', mid, 620, 0.085, 0.30, 0.045, 0.16, 6, 0.3)
    gravel('fine', small, 5200, 0.027, 0.40, 0.010, 0.055, 9, 0.25)
    # Silt has settled in the hollows.
    silt = blur(bed.H, 0.22) - 0.075 + 0.035 * field(n, 9, 4, 0.55, 53)
    base(np.maximum(silt, floor - 0.02), surface('silt', silt_mat))
    bed.H = np.maximum(bed.H, silt)
    gravel('grit', small, 2600, 0.0085, 0.4, 0.004, 0.018, 8, 0.45)
    # Threads of algae, combed by the current.
    c = spread(26, rng)
    m = 260
    P = (c[rng.integers(0, len(c), m)] + rng.normal(0, 0.14, (m, 2))) % T
    strands('weed', bed, rng, surface('weed', weed_mat, True), P, lognorm(rng, m, 0.42, 0.4, 0.15, 0.9), lognorm(rng, m, 0.0026, 0.3, 0.0016, 0.0045), 2.6, False, segs=5, tone=rng.random(m) * 0.7)


def deepsilt_mat(g):
    big, mid, fine = g.turf(1.4, 4, 0.55, 13), g.turf(11, 5, 0.6, 14), g.turf(130, 4, 0.68, 15)
    col = g.ramp((big * 0.4 + mid * 0.4 + fine * 0.3), (0.3, '#41392a'), (0.54, '#5b513b'), (0.82, '#7d7154'))
    col = g.mix((g.turf(2.6, 5, 0.62, 18) - 0.50).step(0.0, 0.14) * 0.45, col, '#474a2a')
    col = g.mix((fine - 0.60).step(0.0, 0.1) * 0.25, col, '#93876a')
    col = g.mix(g.cavity(0.3).step(0.1, 0.8).inv() * 0.55, col, '#1a170f')
    return dict(color=col, rough=0.85, height=mid * 0.016 + fine * 0.007)


def sunken_mat(g):
    """Leaves on the bottom: dark, soft, dusted with silt."""
    ch = deadleaf_mat(g)
    x, y, z = g.place()
    n, f = g.turf(4.5, 5, 0.62, 23), g.turf(120, 4, 0.65, 24)
    dust = ((n - 0.46) * 4.0 + (f - 0.5) * 1.6 + g.attr('edge').step(0.05, 0.0) * 0.35).sat()
    col = g.tint(ch['color'], sat=0.72, val=0.80)
    col = g.mix(dust * 0.85 + 0.10, col, g.ramp(f, (0.3, '#3f3727'), (0.75, '#5f543d')))
    return dict(color=col, rough=0.8, height=ch['height'] * (dust.inv() * 0.8 + 0.2) + f * 0.006 * dust)


def deep(rng):
    n = 1024
    H = 0.10 * field(n, 4, 3, 0.45, 61) + 0.030 * field(n, 11, 4, 0.55, 62)
    # Soft mounds and the holes of things that live down there.
    for x, y in spread(70, rng):
        r = rng.uniform(0.05, 0.13)
        m = int(r * n / T * 3) + 1
        g = np.arange(-m, m + 1)
        X, Y = np.meshgrid(g, g)
        d = np.hypot(X, Y) * T / n / r
        i = np.ix_((int(y * n / T) + g) % n, (int(x * n / T) + g) % n)
        H[i] += r * (0.32 * np.exp(-d ** 2 * 1.2) - (0.45 * np.exp(-(d / 0.24) ** 4) if rng.random() < 0.5 else 0))
    bed = Bed(H, rng)
    leaf = surface('sunken', sunken_mat, True)
    even = lambda m, a, b: np.clip(rng.normal(a, b, m), 0.03, 0.75)
    for name, m, size, cells in (('shred', 70, 0.14, 34), ('leaf', 15, 0.38, 84), ('piece', 34, 0.23, 52)):
        scraps(name, bed, rng, leaf, spread(m, rng), lognorm(rng, m, size, 0.26, size * 0.5, size * 1.6), 0.14, 0.7, 1.6, 1.8, tone=even(m, 0.32, 0.11), cells=cells, gap=0.008, rim=0.07)
    m = 18
    strands('twig', bed, rng, surface('twig', twig_mat, True), spread(m, rng), lognorm(rng, m, 0.42, 0.35, 0.18, 0.75), lognorm(rng, m, 0.014, 0.3, 0.008, 0.024), 0.7, True, 8, (0.9, 0.7), knots=0.10, bury=1.0)
    # Silt creeps over the edges of everything.
    creep = H + 0.030 + 0.060 * field(n, 8, 4, 0.55, 63)
    base(creep, surface('deepsilt', deepsilt_mat))
    bed.H = np.maximum(bed.H, creep)
    crumb = surface('crumb', crumb_mat)
    crumbs(bed, rng, crumb, [clod(40 + i, 3, 12, (0.35, 0.6)) for i in range(12)], lognorm(rng, 2200, 0.0075, 0.45, 0.003, 0.022), 'crumb', (0.22, 0.16), 0.45, tries=5, reach=2.0)


def heartwood_mat(g):
    """The face of an old stump: weathered end grain, red-brown and cracked into
    cubes where the rot is in. Charts: rot, crack, tone (one value per cube)."""
    rot_, crack, tone = g.chart('rot'), g.chart('crack'), g.chart('tone')
    big, mid, fine = g.turf(1.4, 4, 0.55), g.turf(13, 5, 0.66, 1), g.turf(120, 4, 0.68, 2)
    pore = g.turf(260, 2, 0.5, 5)
    sound = g.ramp((big * 0.22 + mid * 0.40 + fine * 0.38), (0.30, '#443020'), (0.5, '#866749'), (0.70, '#c0a077'))
    sound = g.mix((big - 0.52).step(0.0, 0.14) * 0.45, sound, '#91836d')
    sound = g.mix((pore - 0.58).step(0.0, 0.06) * 0.55, sound, '#33210f')
    red = g.ramp((tone * 0.34 + mid * 0.32 + fine * 0.34), (0.28, '#35190b'), (0.5, '#70401f'), (0.74, '#a56b3b'))
    col = g.mix((rot_ + (mid - 0.5) * 0.9).step(0.32, 0.62), sound, red)
    col = g.mix(crack * 0.75, col, '#1a0d06')
    col = g.mix(g.cavity().step(0.05, 0.75).inv() * 0.62, col, '#1e1008')
    return dict(color=col, rough=0.86 + (fine - 0.5) * 0.2, height=mid * 0.020 + fine * 0.011 + (pore - 0.58).step(0.0, 0.06) * -0.006)


def splinter_mat(g):
    """Chips and slivers of the same wood, paler where it broke last."""
    p, k = g.grain(), g.own('tone')
    a, f = g.noise(1, 4, 0.65, vec=g.stretch(60, 60, 9, vec=p)), g.noise(120, 3, 0.6, vec=p)
    col = g.ramp(k, (0.0, '#43210f'), (0.35, '#7d4723'), (0.7, '#ad7a45'), (1.0, '#d8b480'))
    col = g.tint(col, val=0.55 + a * 0.75)
    col = g.mix(g.cavity().step(0.1, 0.8).inv() * 0.5, col, '#1e1008')
    return dict(color=col, rough=0.82 + f * 0.12, height=a * 0.006 + f * 0.003)


def wood(rng):
    n = 1024
    wx, wy = 0.15 * field(n, 4, 4, 0.55, 51), 0.15 * field(n, 4, 4, 0.55, 52)
    rot_ = smooth((field(n, 11, 4, 0.6, 62) + 0.25 * field(n, 4, 2, 0.5, 64) - 0.11) / 0.20)
    # Nearly square cells, split again into finer ones in places.
    d1, d2, who = worley(n, 11, 53, 0.72)
    edge = warp(d2 - d1, wx, wy) * 0.6
    g_ = (np.arange(n) + 0.5) * T / n
    i, j = np.floor((g_[None, :] + wx) * n / T).astype(int) % n, np.floor((g_[:, None] + wy) * n / T).astype(int) % n
    who = who[j, i]
    wide = 0.020 * np.clip(0.9 + 2.2 * field(n, 6, 3, 0.5, 54), 0.2, 1.7) * rot_
    d1, d2, _ = worley(n, 25, 55, 0.8)
    edge2 = warp(d2 - d1, wx * 0.8, wy * 0.8) * 0.6
    wide2 = 0.011 * np.clip(0.35 + 3.0 * field(n, 5, 3, 0.5, 56), 0, 1.6) * rot_
    cut = lambda e, w: np.clip(1 - e / np.maximum(w, 1e-4), 0, 1) * np.clip(w / 0.005, 0, 1)
    c1, c2 = cut(edge, wide), cut(edge2, wide2)
    luck = np.random.default_rng(57)
    lie, tone, gone = luck.normal(0, 1, 121), luck.random(121), luck.random(121) < 0.22
    # Sound wood stands proud and is torn into short stubs; the rot has sunk and crumbled.
    stub = np.abs(field(n, 30, 4, 0.62, 63))
    H = 0.060 * field(n, 4, 4, 0.5, 58) + 0.022 * field(n, 18, 4, 0.6, 59) + (1 - rot_) * (0.050 + 0.030 * stub)
    H = H + rot_ * blur((lie * 0.026 - gone * 0.060)[who], 0.010) - 0.024 * rot_ * np.exp(-edge / 0.030)
    H = H - 0.080 * smooth(c1 * 1.6) - 0.034 * smooth(c2 * 1.6)
    H = blur(H, 0.0035)
    chart('rot', rot_)
    chart('crack', np.clip(c1 * 1.2 + c2, 0, 1))
    chart('tone', np.clip(blur(tone[who], 0.006), 0, 1))
    base(H, surface('heartwood', heartwood_mat))
    bed = Bed(H, rng)
    # Crumbled cubes and slivers settle in the gaps and lie thickest on the rot.
    chip = surface('chip', splinter_mat)
    cubes = [shard(i, 3, 9, 14, rough=0.03) for i in range(18)]

    def litter_of(m, share):
        P = rng.uniform(0, T, (m, 2))
        return P[rng.random(m) < share + (1 - share) * at(rot_, P[:, 0], P[:, 1])]
    P = litter_of(9500, 0.22)
    m = len(P)
    R = np.sort(lognorm(rng, m, 0.0125, 0.55, 0.004, 0.055))[::-1]
    P = bed.balls(P, R, 0.8, 7, 1.6, 0.25)
    scatter('cube', cubes, chip, P, spin(rng, m), R * 1.15, rng, tone=np.clip(rng.normal(0.30, 0.18, m), 0, 1))
    m = 620
    R = lognorm(rng, m, 0.027, 0.5, 0.010, 0.080)
    P = bed.balls(spread(m, rng, 5), R * 0.5, 0.35, 3)
    scatter('sliver', [shard(40 + i, 3, 8, 14, rough=0.03) for i in range(12)], chip, P, upright(bed.lean(P), rng.uniform(0, TAU, m), 0.15, rng),
            np.stack([R * 2.2, R * 0.34, R * 0.26], 1), rng, tone=np.clip(rng.normal(0.55, 0.22, m), 0, 1))
    small = [clod(40 + i, 3, 12, (0.35, 0.6)) for i in range(12)]
    crumbs(bed, rng, surface('crumb', crumb_mat), small, lognorm(rng, 5200, 0.0090, 0.45, 0.003, 0.028), 'crumb', (0.32, 0.18), 0.5, tries=10, reach=2.6)
    # Threads of the fungus that is eating it.
    m = 34
    strands('thread', bed, rng, surface('root', root_mat, True), spread(m, rng, 4), lognorm(rng, m, 0.35, 0.4, 0.15, 0.7), lognorm(rng, m, 0.0030, 0.3, 0.002, 0.005), 1.2, False, bury=0.6, tone=0.6 + 0.3 * rng.random(m))


BUILD = dict(loam=loam, moss=moss, litter=litter, sand=sand, mud=mud, shallow=shallow, deep=deep, wood=wood)


# ------------------------------------------------------------------ whole leaves, for decals

LEAF = 7.0                                                      # tiles across one decal


def signed(X, Y, poly, band=0.5):
    """Distance from a closed outline, positive inside, exact only near the line."""
    d = np.full(X.shape, band, 'f4')
    odd = np.zeros(X.shape, bool)
    x0, y0, h = X[0, 0], Y[0, 0], X[0, 1] - X[0, 0]
    for a, b in zip(poly, np.roll(poly, -1, 0)):
        lo, hi = np.minimum(a, b), np.maximum(a, b)
        j0, j1 = np.searchsorted(Y[:, 0], lo[1]), np.searchsorted(Y[:, 0], hi[1])
        if j1 > j0:
            y = Y[j0:j1, :1]
            odd[j0:j1] ^= X[j0:j1] < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
        w = slice(max(0, int((lo[1] - band - y0) / h)), int((hi[1] + band - y0) / h) + 2), slice(max(0, int((lo[0] - band - x0) / h)), int((hi[0] + band - x0) / h) + 2)
        if d[w].size:
            d[w] = np.minimum(d[w], segment(X[w], Y[w], a, b)[0])
    return np.where(odd, d, -d)


def segment(X, Y, a, b):
    """Distance to the segment ab, and how far along it the nearest point is."""
    v = b - a
    t = np.clip(((X - a[0]) * v[0] + (Y - a[1]) * v[1]) / max(v @ v, 1e-12), 0, 1)
    return np.hypot(X - a[0] - v[0] * t, Y - a[1] - v[1] * t), t


class Net:
    """Leaf veins drawn into a grid: height of the ridges and distance to the nearest line."""

    def __init__(self, X, Y):
        self.X, self.Y = X, Y
        self.ridge = np.zeros(X.shape, 'f4')
        self.gap = np.full(X.shape, 9.0, 'f4')
        self.h = X[0, 1] - X[0, 0]

    def line(self, pts, w0, w1, power=1.0):
        pts = np.asarray(pts, float)
        s = np.linspace(0, 1, len(pts))
        for k in range(len(pts) - 1):
            a, b = pts[k], pts[k + 1]
            wa, wb = w0 + (w1 - w0) * s[k], w0 + (w1 - w0) * s[k + 1]
            r = max(wa, wb) * 2.2 + 0.05
            i = [slice(max(0, int((min(a[c], b[c]) - r - o[0, 0]) / self.h)), int((max(a[c], b[c]) + r - o[0, 0]) / self.h) + 2) for c, o in ((1, self.Y), (0, self.X))]
            i = tuple(i)
            if not self.X[i].size:
                continue
            d, t = segment(self.X[i], self.Y[i], a, b)
            w = wa + (wb - wa) * t
            self.ridge[i] = np.maximum(self.ridge[i], power * np.exp(-(d / w) ** 2 * 1.6))
            self.gap[i] = np.minimum(self.gap[i], d - w * 0.8)

    def ladder(self, a, b, rng, step=0.13, w=0.011, power=0.26):
        """Cross veins between two neighbouring side veins."""
        a, b = np.asarray(a), np.asarray(b)
        n = max(2, int(np.linalg.norm(np.diff(a, axis=0), axis=1).sum() / step))
        get = lambda q, v: np.array([np.interp(v, np.linspace(0, 1, len(q)), q[:, c]) for c in (0, 1)])
        for t in (np.arange(n) + 0.5) / n:
            p, q = get(a, t), get(b, np.clip(t + rng.normal(0, 0.25 / n) + 0.06, 0, 1))
            path = p + (q - p) * np.linspace(0, 1, 5)[:, None]
            path[1:-1] += rng.normal(0, 0.05, (3, 2)) * np.linalg.norm(q - p)
            self.line(flow(path, 13), w, w, power * rng.uniform(0.6, 1.2))


def flow(pts, n):
    """Smooth curve through points."""
    pts = np.asarray(pts, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    return curve(s, pts, np.linspace(0, s[-1], n))


def pinnate(rng, base_, tip, halfwidth, pairs, angle, bend=0.0, reach=0.97, up=0.35, run=0.80):
    """Midrib from base to tip and the side veins of an ordinary leaf, spread over `run`
    of its length. halfwidth(t, side)."""
    base_, tip = np.asarray(base_, float), np.asarray(tip, float)
    L = np.linalg.norm(tip - base_)
    d = (tip - base_) / L
    e = np.array([d[1], -d[0]])
    mid = flow([base_ + d * L * t + e * bend * L * math.sin(math.pi * t) for t in np.linspace(0, 1, 7)], 40)
    at_ = lambda t: np.array([np.interp(t, np.linspace(0, 1, 40), mid[:, c]) for c in (0, 1)])
    sides = {-1: [], 1: []}
    for sd in (-1, 1):
        for i in range(pairs):
            t = 0.05 + run * (max(i + 0.25 * (sd > 0) + rng.normal(0, 0.06), 0) / pairs) ** 0.95
            p = at_(t)
            a = math.radians(angle * (1.1 - 0.35 * t) + rng.normal(0, 1.5))
            v = d * math.cos(a) + e * sd * math.sin(a)
            # Follow the vein out to the margin.
            q, path = p.copy(), [p]
            for _ in range(200):
                q = q + v * 0.05
                v = unit(v + d * 0.05 * up / max(halfwidth(0.4, sd), 0.2))
                y = (q - base_) @ d / L
                x = abs((q - at_(np.clip(y, 0, 1))) @ e)
                if y >= 0.995 or x > reach * halfwidth(np.clip(y, 0, 1), sd):
                    break
                path.append(q.copy())
            if len(path) > 3:
                sides[sd].append(np.array(path))
    return mid, sides, at_, d, e, L


def outline(mid_at, e, d, L, halfwidth, teeth=lambda t, s: (0.0, 0.0), n=420):
    """Closed polygon round a leaf with one midrib. teeth(t, side) = outward, forward offsets."""
    t = np.linspace(0, 1, n)
    out = []
    for sd in (1, -1):
        w = np.array([halfwidth(x, sd) for x in t])
        o, f = np.array([teeth(x, sd) for x in t]).T
        p = np.array([mid_at(x) for x in t])
        q = p + e * (sd * (w + o))[:, None] + d * f[:, None]
        out.append(q if sd > 0 else q[::-1])
    return np.concatenate(out)


def hump(t, lean):
    """0 at either end of a leaf, 1 where it is widest."""
    return max(math.sin(math.pi * min(max(t, 0), 1) ** lean), 0)


def saw(x):
    x = x % 1
    return np.where(x < 0.72, x / 0.72, (1 - x) / 0.28)


def decal(name, X, Y, Z, f, ridge, mat, **more):
    """The leaf as a mesh, centred in the picture."""
    Xs, Ys, quads, used = sheet_mesh(X, Y, Z, f)
    if 'bendto' in more:
        P = more.pop('bendto')(Xs, Ys, Z)
    else:
        P = np.stack([Xs, Ys, Z], 2)
    pick = lambda M: np.asarray(M).reshape(-1)[used]
    show(mesh(name, P.reshape(-1, 3)[used] + (LEAF / 2, LEAF / 2, 0), quads, mat, rest=np.stack([Xs, Ys, 0 * X], 2).reshape(-1, 3)[used],
              vein=pick(ridge), edge=pick(np.maximum(f, 0)), **{k: pick(v) for k, v in more.items()}))


def leaf_mat(dark, base_, light, vein, blot='#2c1b10', rot=0.5, net=26, green=None, spots=None, rough=0.52, back=None, sunk=False, stain=None):
    def fn(g):
        p = g.pos()
        n, f = g.noise(0.9, 6, 0.62, vec=p), g.noise(26, 4, 0.62, vec=p)
        m = g.noise(4.2, 5, 0.6, 0.4, vec=p, seed=2)
        v = g.attr('vein')
        nets = g.cells(net, 'DISTANCE_TO_EDGE', vec=p).step(0.10, 0.01)
        nets2 = g.cells(net * 0.36, 'DISTANCE_TO_EDGE', vec=p).step(0.045, 0.0)
        col = g.ramp((n * 0.5 + m * 0.4 + f * 0.14), (0.32, dark), (0.51, base_), (0.70, light))
        if green:
            c, reach = green
            col = g.mix((g.attr('off').step(reach, 0.0) + (m - 0.5) * 0.9).sat() * 0.75, col, c)
        if stain:
            c, k = stain
            col = g.mix((g.noise(1.5, 5, 0.6, vec=p, seed=9) - 0.62 + k * 0.25).step(0.0, 0.10) * 0.75, col, c)
        col = g.mix((v * 0.95).max(nets2 * 0.30).max(nets * 0.20), col, vein)
        # Brown creeps in from the edge and out of old wounds.
        bad = (g.noise(1.9, 6, 0.65, vec=p, seed=5) + g.attr('edge').step(0.35, 0.0) * 0.30 - 0.78 + rot * 0.24).step(0.0, 0.10)
        col = g.mix(bad * 0.72, col, g.mix(f, blot, dark))
        if spots:
            c, dens, size = spots
            s = (g.cells(dens, out='Color', vec=p) - 0.58).step(0.0, 0.01) * g.cells(dens, vec=p).step(size, size * 0.7)
            col = g.mix(s * 0.85, col, c)
        if back:
            b = S(g, g.node('ShaderNodeNewGeometry').outputs['Backfacing'])
            col = g.mix(b * 0.75, col, g.tint(back, val=0.72 + f * 0.35 + m * 0.25))
        col = g.mix(g.cavity(0.5).step(0.05, 0.7).inv() * 0.55, col, '#1a1009')
        h = (v * 0.040 + nets2 * 0.007 + nets * 0.004) * (-1 if sunk else 1) + m * 0.030 + f * 0.005
        return dict(color=col, rough=(rough + (f - 0.5) * 0.25 + bad * 0.18 - v * 0.06).sat(), height=h)
    return fn


def leafgrid(n=800):
    x = (np.arange(n) + 0.5) / n * LEAF - LEAF / 2
    return np.meshgrid(x, x)


def lumps(X, Y, *octaves, seed=0):
    """Sum of noise at the given (cycles per tile, amplitude) pairs."""
    q = np.stack([X.ravel(), Y.ravel(), np.zeros(X.size)], 1)
    return sum(fbm(q, s, 2, seed + i) * a for i, (s, a) in enumerate(octaves)).reshape(X.shape)


def stalk(net, a, b, w, f, X, Y, rng, bend=0.12):
    """Leaf stalk: a line that widens the outline."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    m = (a + b) / 2 + np.array([b[1] - a[1], a[0] - b[0]]) * bend
    path = flow([a, m, b], 12)
    net.line(path, w * 0.8, w, 1.0)
    d = np.min([segment(X, Y, p, q)[0] for p, q in zip(path, path[1:])], 0)
    return np.maximum(f, w - d)


def blend(a, b, k):
    """Union of two outlines with rounded inner corners."""
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def leaf_oak(rng):
    X, Y = leafgrid()
    L, y0 = 5.75, -2.65
    mid = flow([(0, y0), (0.06, y0 + L * 0.33), (-0.05, y0 + L * 0.66), (0.02, y0 + L * 0.97)], 40)
    at_ = lambda t: np.array([np.interp(t, np.linspace(0, 1, 40), mid[:, k]) for k in (0, 1)])

    def bud(f, a, b, r0, r1, k):
        d, t = segment(X, Y, np.asarray(a), np.asarray(b))
        g = r0 + (r1 - r0) * smooth(t) - d
        return g if f is None else blend(f, g, k)
    # A narrow body, then one rounded lobe after another.
    f = bud(None, at_(0.0), at_(0.42), 0.06, 0.50, 0)
    f = bud(f, at_(0.42), at_(0.84), 0.50, 0.46, 0.05)
    f = bud(f, at_(0.80), at_(0.955), 0.40, 0.34, 0.10)
    net = Net(X, Y)
    net.line(mid, 0.050, 0.012)
    reach, size = [0.62, 1.05, 1.42, 1.50, 1.08], [0.22, 0.29, 0.35, 0.36, 0.30]
    for sd in (1, -1):
        side = []
        for i, t in enumerate((0.13, 0.27, 0.42, 0.57, 0.72)):
            t = t + rng.normal(0, 0.008) + 0.018 * (sd > 0)
            a, ang = at_(t), math.radians(52 - 4 * i + rng.normal(0, 3))
            k = reach[i] * rng.uniform(0.92, 1.08)
            b = a + np.array([sd * math.sin(ang), math.cos(ang)]) * k
            f = bud(f, a, b, 0.20, size[i] * rng.uniform(0.94, 1.08), 0.10)
            v = flow([a, (a + b) / 2 + (sd * 0.05, -0.06), b + (b - a) / k * size[i] * 0.72], 16)
            net.line(v, 0.032, 0.010, 0.9)
            side.append(v)
            # Short veins fork off towards the bays and inside the lobes.
            for u, turn in ((0.45, 36), (0.62, -34), (0.76, 32), (0.30, -36)):
                p, q = v[int(u * 15)], v[int(u * 15) + 1]
                c, s_ = math.cos(math.radians(turn * sd)), math.sin(math.radians(turn * sd))
                w = unit(q - p) @ np.array([[c, -s_], [s_, c]])
                net.line(flow([p, p + w * 0.22, p + w * 0.42 + (0, 0.04)], 8), 0.016, 0.006, 0.6)
        for a, b in zip(side, side[1:]):
            net.ladder(a, b, rng, 0.17)
    f = f + lumps(X, Y, (1.3, 0.05), (5, 0.018), seed=4)
    f = stalk(net, (0, y0 + 0.1), (0.12, y0 - 0.62), 0.055, f, X, Y, rng)
    holes(f, X, Y, rng, 4, 0.05, 0.14)
    Z = lumps(X, Y, (0.35, 0.34), (0.9, 0.12), seed=8) + 0.10 * np.exp(-np.abs(X) / 0.6) - 0.04 * np.clip(1 - f / 0.4, 0, 1)
    decal('oak', X, Y, Z, f, net.ridge * (f > 0), surface('oak', leaf_mat('#4f3216', '#80572b', '#a47f46', '#b5925c', rot=0.50, stain=('#64431f', 0.5))))


def holes(f, X, Y, rng, n, lo, hi):
    """Where something had lunch."""
    k = np.argwhere(f > hi * 1.2)
    for i in rng.choice(len(k), n, replace=False):
        c, r = (X[tuple(k[i])], Y[tuple(k[i])]), rng.uniform(lo, hi)
        d = np.hypot(X - c[0], (Y - c[1]) * rng.uniform(0.7, 1.4))
        w = d < r * 3
        d[w] -= r * (1 + 0.45 * fbm(np.stack([X[w], Y[w], 0 * X[w]], 1), 1.6 / r, 2, i % 97))
        f[w] = np.minimum(f[w], d[w])


def leaf_maple(rng):
    X, Y = leafgrid()
    k, y0 = 3.55, -1.12
    half = [(0.012, 0.0), (0.10, -0.075), (0.22, -0.10), (0.42, -0.13), (0.37, -0.02), (0.50, 0.02), (0.345, 0.105), (0.48, 0.15), (0.67, 0.17), (0.615, 0.265),
            (0.86, 0.42), (0.645, 0.415), (0.66, 0.55), (0.50, 0.465), (0.225, 0.365), (0.245, 0.55), (0.41, 0.66), (0.25, 0.70), (0.255, 0.83), (0.115, 0.85), (0.0, 1.09)]
    soft = {1, 2, 6, 14}                                        # rounded corners, the rest are points
    poly, tips = [], []
    for sd in (1, -1):
        p = np.array(half) * (sd, 1) * k + (0, y0) + np.pad(rng.normal(0, 0.05, (len(half) - 2, 2)), ((1, 1), (0, 0)))
        tips.append(p)
        q = []
        for a, b in zip(p, p[1:]):
            t = np.linspace(0, 1, 14, endpoint=False)[:, None]
            m = (a + b) / 2 + (np.array([0, y0 + 0.36 * k]) - (a + b) / 2) * 0.075
            q.append((1 - t) ** 2 * a + 2 * t * (1 - t) * m + t * t * b)
        q = np.concatenate(q + [p[-1:]])
        for _ in range(3):                                      # take the needle points off
            q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
        poly.append(q if sd > 0 else q[::-1])
    poly = np.concatenate(poly)
    poly = poly + lumps(poly[:, 0], poly[:, 1], (0.9, 0.05), (4, 0.02), seed=14)[:, None]
    f = signed(X, Y, poly)
    net, o = Net(X, Y), np.array([0, y0])
    for sd, p in zip((1, -1), tips):
        for tip, teeth in ((p[3], (5,)), (p[10], (8, 12)), (p[-1], (16, 18))):
            v = flow([o, (o + tip) / 2 + np.array([0.02 * sd, 0.10 if tip[0] else 0]), tip], 40)
            net.line(v, 0.046, 0.010)
            for i in teeth:
                a = v[int((0.42 if i in (16, 12, 5) else 0.64) * 39)]
                net.line(flow([a, (a + p[i]) / 2 + (0, 0.05), p[i]], 9), 0.026, 0.007, 0.85)
            # Side veins, shorter towards the tip, bending with the lobe.
            R = np.linalg.norm(tip - o)
            for j, u in enumerate(np.linspace(0.12, 0.93, 13)):
                p0, w = v[int(u * 38)], unit(v[int(u * 38) + 1] - v[int(u * 38)])
                for turn in (-1, 1):
                    e = np.array([w[1], -w[0]]) * turn
                    r = R * (0.19 * math.sin(math.pi * min(1, u * 1.1 + 0.05)) + 0.02) * rng.uniform(0.55, 1.2)
                    p0 = v[int(np.clip(u * 38 + rng.normal(0, 1.1), 0, 38))]
                    net.line(flow([p0, p0 + (w * 0.62 + e * 0.55) * r * 0.55, p0 + (w * rng.uniform(1.1, 1.5) + e * rng.uniform(0.85, 1.1)) * r], 9), 0.010, 0.004, rng.uniform(0.16, 0.32))
    f = stalk(net, (0, y0), (-0.35, y0 - 2.05), 0.045, f, X, Y, rng, 0.10)
    holes(f, X, Y, rng, 6, 0.05, 0.13)
    r = np.hypot(X, Y - y0)
    Z = lumps(X, Y, (0.4, 0.30), (1.1, 0.10), seed=18) + 0.06 * net.ridge - 0.02 * r * r * 0.3
    decal('maple', X, Y, Z, f, net.ridge * (f > 0), surface('maple', leaf_mat('#76380f', '#a5611f', '#bb8636', '#c9a052', rot=0.34, stain=('#7f3212', 0.75), spots=('#3a2110', 1.6, 0.16), rough=0.48)))


def leaf_birch(rng):
    X, Y = leafgrid()
    L, y0 = 5.0, -2.15
    prof = lambda t, s=1: float(curve([0, 0.03, 0.10, 0.27, 0.45, 0.68, 0.86, 0.95, 1.0], [0.03, 0.62, 1.38, 1.86, 1.66, 1.02, 0.42, 0.14, 0.0], np.array([t]))[0])
    mid, sides, at_, d, e, L = pinnate(rng, (0, y0), (0.1, y0 + L), prof, 7, 52, 0.012)

    def teeth(t, s):
        k = min(1, t / 0.12) * min(1, (1 - t) / 0.06)
        a, b = saw(t * 13 + 0.3 * s), saw(t * 41 + 0.1 * s)
        return k * (0.13 * (a - 0.4) + 0.055 * (b - 0.4)), k * (0.10 * a + 0.04 * b)
    f = signed(X, Y, outline(at_, e, d, L, prof, teeth, 900))
    net = Net(X, Y)
    net.line(mid, 0.040, 0.008)
    for sd in (1, -1):
        for v in sides[sd]:
            net.line(v, 0.026, 0.008, 0.85)
        for a, b in zip(sides[sd], sides[sd][1:]):
            net.ladder(a, b, rng, 0.17)
    f = stalk(net, (0, y0), (0.22, y0 - 1.05), 0.036, f, X, Y, rng, 0.14)
    holes(f, X, Y, rng, 4, 0.05, 0.12)
    Z = lumps(X, Y, (0.4, 0.26), (1.2, 0.09), seed=28) + 0.09 * np.abs(X) ** 1.3
    decal('birch', X, Y, Z, f, net.ridge * (f > 0), surface('birch', leaf_mat('#7a5317', '#a27a28', '#b99644', '#c4a65c', rot=0.36, green=('#7d7a2e', 0.45), spots=('#33200f', 3.0, 0.20), rough=0.5)), off=np.abs(X))


def leaf_beech(rng):
    X, Y = leafgrid(1150)
    L, y0 = 5.7, -2.55
    prof = lambda t, s=1: 1.80 * hump(t, 0.92) ** 0.72 * (1 - 0.10 * t) + 0.02
    mid, sides, at_, d, e, L = pinnate(rng, (0, y0), (0, y0 + L), prof, 10, 48, -0.02, up=0.15, run=0.92)
    f = signed(X, Y, outline(at_, e, d, L, prof, lambda t, s: (0.045 * math.cos(t * 8.8 * TAU + s) * min(1, t * 6) * min(1, (1 - t) * 8), 0.0)))
    net = Net(X, Y)
    net.line(mid, 0.046, 0.012)
    for sd in (1, -1):
        for v in sides[sd]:
            net.line(v, 0.030, 0.013, 0.9)
        # Faint cross veins in every field, the one at the stalk and the one at the tip included.
        v, along = sides[sd], lambda q: (q - (0, y0)) @ d / L
        low = np.array([at_(t) + e * sd * prof(t) * 0.96 for t in np.linspace(0.01, along(v[0][-1]), 12)])
        top = np.array([at_(t) for t in np.linspace(along(v[-1][0]), 0.985, 12)])
        for a, b in zip([low] + v, v + [top]):
            net.ladder(a, b, rng, 0.13, 0.012, 0.09)
    f = stalk(net, (0, y0), (-0.18, y0 - 0.68), 0.05, f, X, Y, rng, -0.12)
    # Snails and springtails have left only the veins over much of it.
    a, b, _ = worley(len(X), 62, 5, 0.9)
    lace = (b - a) * LEAF / T * 0.5
    eaten = lumps(X, Y, (0.42, 0.75), (1.4, 0.30), (5, 0.08), seed=33) + X * 0.24 + (Y - 0.5) * 0.12 + 0.10
    gone = lumps(X, Y, (0.6, 0.6), (2.2, 0.28), seed=39) + eaten * 0.45 - 0.42
    keep = np.maximum(np.where(net.gap < 8, 0.004 - net.gap, -1), 0.0085 - lace)
    f = np.minimum(f, np.maximum(-eaten * 0.35, keep))
    f = np.minimum(f, np.maximum(-gone * 0.35, 0.006 - np.where(net.gap < 8, net.gap, 9)))
    Z = lumps(X, Y, (0.35, 0.30), (0.9, 0.10), seed=38) + 0.03 * net.ridge
    decal('beech', X, Y, Z, f, np.maximum(net.ridge, 0.75 * smooth(eaten * 6)) * (f > 0), surface('beech', leaf_mat('#5a3216', '#8d5a2c', '#ad7d48', '#a98555', rot=0.45, rough=0.55)))


def leaf_willow(rng):
    X, Y = leafgrid(900)
    a, b = np.array([-2.62, -2.95]), np.array([2.95, 3.05])
    prof = lambda t, s=1: 0.64 * hump(t, 0.86) ** 0.95 * (1 + 0.10 * math.sin(t * 11 + s)) + 0.004
    mid, sides, at_, d, e, L = pinnate(rng, a, b, prof, 17, 58, 0.045, 0.82, 0.30)
    f = signed(X, Y, outline(at_, e, d, L, prof, lambda t, s: (0.030 * (saw(t * 62) - 0.4) * min(1, t * 9) * min(1, (1 - t) * 9), 0.018 * saw(t * 62)), 1100))
    net = Net(X, Y)
    net.line(mid, 0.050, 0.010)
    for sd in (1, -1):
        for v in sides[sd]:
            net.line(v, 0.014, 0.005, 0.7)
    f = stalk(net, a, a + (-0.30, -0.26), 0.042, f, X, Y, rng, 0.2)
    holes(f, X, Y, rng, 3, 0.04, 0.09)
    off = np.min([segment(X, Y, p, q)[0] for p, q in zip(mid, mid[1:])], 0)
    along = (X - a[0]) * d[0] + (Y - a[1]) * d[1]
    Z = lumps(X, Y, (0.4, 0.20), (1.3, 0.07), seed=48) + 0.42 * off ** 1.4 + 0.10 * np.sin(along * 1.1)
    decal('willow', X, Y, Z, f, net.ridge * (f > 0), surface('willow', leaf_mat('#7f5c18', '#a88428', '#c0a043', '#c9b069', rot=0.42, green=('#7c7a2a', 0.22), spots=('#4a2c12', 2.6, 0.17), rough=0.46)), off=off)


def leaf_curled(rng):
    X, Y = leafgrid(900)
    L, y0 = 5.6, -2.45
    prof = lambda t, s=1: 1.95 * hump(t, 0.88) ** 0.78 * (1 - 0.12 * t) + 0.02
    mid, sides, at_, d, e, L = pinnate(rng, (0, y0), (0.15, y0 + L), prof, 8, 54, 0.02)
    f = signed(X, Y, outline(at_, e, d, L, prof, lambda t, s: (0.05 * (saw(t * 26) - 0.4) * min(1, t * 9) * min(1, (1 - t) * 9), 0.03 * saw(t * 26)), 700))
    f = f + lumps(X, Y, (2.2, 0.05), seed=52) * (f < 0.3)
    net = Net(X, Y)
    net.line(mid, 0.050, 0.012)
    for sd in (1, -1):
        for v in sides[sd]:
            net.line(v, 0.030, 0.010, 0.9)
        for a, b in zip(sides[sd], sides[sd][1:]):
            net.ladder(a, b, rng, 0.17)
    f = stalk(net, (0, y0), (0.30, y0 - 0.75), 0.05, f, X, Y, rng, 0.2)
    holes(f, X, Y, rng, 4, 0.05, 0.14)
    crease = lumps(X, Y, (0.7, 0.16), (1.8, 0.07), seed=58)

    def roll(x, y, z):
        """Both sides roll up and inwards, one more than the other; the tip nods over."""
        t = np.clip((y - y0) / L, 0, 1)
        u = x - 0.05 + 0.20 * np.sin(t * 3.0)
        rho = np.where(u > 0, 0.50 + 0.50 * (1 - t), 0.78 + 0.55 * t)
        a = np.abs(u) / rho
        a = np.where(a > 0.35, 0.35 + (a - 0.35) * 0.95, a)
        px = np.sign(u) * rho * np.sin(np.minimum(a, 4.2))
        pz = rho * (1 - np.cos(np.minimum(a, 4.2)))
        px = px + 0.22 * np.sin(t * 4.2 + 0.4)
        w = np.clip((t - 0.72) / 0.28, 0, 1)
        py = y - w * w * 0.55
        return np.stack([px, py + 0.12 * np.sin(px * 2.0), pz * 0.9 + crease + z + w ** 1.5 * 0.55], 2)
    Z = lumps(X, Y, (0.5, 0.10), seed=59) + 0.02 * net.ridge
    decal('curled', X, Y, Z, f, net.ridge * (f > 0), surface('curled', leaf_mat('#4b2d17', '#7a4f2a', '#9d7145', '#ab8658', rot=0.5, rough=0.5, back='#a58a63')), bendto=roll)


LEAVES = [leaf_oak, leaf_maple, leaf_birch, leaf_beech, leaf_willow, leaf_curled]


def bleed(a, cover, levels=11):
    """Fill what is not covered with the colours nearby, so that edges stay
    clean when the texture is filtered or shrunk."""
    pyr = [(a * cover[..., None], cover)]
    while len(pyr) < levels and pyr[-1][1].shape[0] > 1:
        c, w = pyr[-1]
        half = lambda m: (m[::2, ::2] + m[1::2, ::2] + m[::2, 1::2] + m[1::2, 1::2]) / 4
        pyr.append((half(c), half(w)))
    c, w = pyr[-1]
    fill = c / np.maximum(w, 1e-6)[..., None]
    for c, w in pyr[-2::-1]:
        up = fill.repeat(2, 0).repeat(2, 1)
        k = np.clip(w, 0, 1)[..., None]
        fill = c + up * (1 - k)
    return fill


def press(i, size, samples):
    """Render a built leaf and store its maps."""
    alb, nrm, pak, cover = photograph(size, samples, LEAF, True)
    cover = np.clip(cover, 0, 1)
    k = 1 / np.maximum(cover, 1e-3)[..., None]
    alb, nrm, pak = alb * k, nrm * k, pak * k
    n = nrm / np.maximum(np.linalg.norm(nrm, axis=2, keepdims=True), 1e-6)
    solid = np.where(cover > 0.35, cover, 0)
    alb, n, pak = bleed(alb, solid), bleed(n, solid), bleed(pak, solid)
    n = n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
    c = np.concatenate([srgb(alb), cover[..., None]], 2)
    n = np.concatenate([n[..., :2] * 0.5 + 0.5, pak[..., :2]], 2)
    out = f'{ROOT}/build/raw/decal_leaf{i}.npz'
    np.savez_compressed(out, c=byte(c), n=byte(n))
    m = cover > 0.9
    print(f'[leaf{i}] albedo {luma(alb)[m].mean():.3f}, rgb {alb[m].mean(0).round(3)}, covers {cover.mean():.2f}, rough {pak[..., 0][m].mean():.2f}, occlusion {pak[..., 1][m].mean():.2f}')
    return out


# ------------------------------------------------------------------ looking at the result

def picture(name, raw, out):
    """Light the maps the way the game does and photograph them from three places."""
    from instar import preview
    sc = scene.reset()
    preview.world(sc)

    def image(nm, a):
        im = bpy.data.images.new(nm, a.shape[1], a.shape[0], float_buffer=True, is_data=True)
        b = np.ones(a.shape[:2] + (4,), 'f4')
        b[..., :a.shape[2]] = a
        im.pixels.foreach_set(b[::-1].ravel())
        im.update()
        return im

    def lit(nm, path, alpha):
        d = np.load(path)
        c, n = d['c'].astype('f4') / 255, d['n'].astype('f4') / 255
        xy = n[..., :2] * 2 - 1
        nz = np.sqrt(np.clip(1 - (xy ** 2).sum(-1, keepdims=True), 0, 1))
        g = mats.Graph(nm)
        tex = lambda k, a: S(g, g.node('ShaderNodeTexImage', image=image(nm + k, a)).outputs[0])
        p = g.node('ShaderNodeBsdfPrincipled')
        col = linear(c[..., :3]) * (0.35 + 0.65 * n[..., 3:4])
        g.link(tex('col', col), p.inputs['Base Color'])
        g.link(g.xyz(tex('rgh', n[..., 2:3].repeat(3, 2)))[0], p.inputs['Roughness'])
        k = g.node('ShaderNodeNormalMap')
        g.link(tex('nrm', np.concatenate([n[..., :2], nz * 0.5 + 0.5], 2)), k.inputs['Color'])
        g.nt.links.new(k.outputs[0], p.inputs['Normal'])
        if alpha:
            g.link(g.xyz(tex('cov', c[..., 3:4].repeat(3, 2)))[0], p.inputs['Alpha'])
        g.nt.links.new(p.outputs[0], g.node('ShaderNodeOutputMaterial').inputs['Surface'])
        return g.mat

    def card(mat, at_, w, z, repeat, turn=0.0):
        me = bpy.data.meshes.new('card')
        me.from_pydata([(-w / 2, -w / 2, 0), (w / 2, -w / 2, 0), (w / 2, w / 2, 0), (-w / 2, w / 2, 0)], [], [(0, 1, 2, 3)])
        me.uv_layers.new(name='uv').data.foreach_set('uv', np.array([0, 0, 1, 0, 1, 1, 0, 1], 'f4') * repeat)
        me.materials.append(mat)
        ob = show(bpy.data.objects.new('card', me))
        ob.location, ob.rotation_euler = (*at_, z), (0, 0, turn)
        return ob
    leaves_ = name.startswith('leaf')
    card(lit('floor', f'{ROOT}/build/raw/ground_0_loam.npz' if leaves_ else raw, False), (24, 24), 48.0, 0, 12)
    if leaves_:
        m = lit('leaf', raw, True)
        card(m, (24, 24), LEAF, 0.03, 1)
        for x, y, r in ((33, 28, 1.9), (14, 27, 4.1), (18, 18, 2.6), (31, 17, 5.2), (25, 33, 0.7)):
            card(m, (x, y), LEAF, 0.03, 1, r)
    # An ant for scale.
    from assets import common, ants                             # noqa: F401
    from instar.registry import ASSETS
    lib = scene.Mats()
    ant = scene.make_object('ant', [p for p in ASSETS['forager'][1]().parts if not p.variant], lib)
    lib.use('beauty')
    ant.location = (24.3, 23.2, 0.03 if leaves_ else 0)

    def shot(at_, across, wh, el=50, fov=28):
        e = math.radians(el)
        dist = across / 2 / math.tan(math.radians(fov) / 2)
        return preview.shoot(sc, (at_[0], at_[1] - dist * math.cos(e), dist * math.sin(e)), (at_[0], at_[1], 0), *wh, fov=fov, samples=64)
    preview.save([[shot((24, 24), 28, (1600, 900))]], f'{out}_game.jpg')
    preview.save([[shot((24, 23.4), 3.6, (1600, 900))]], f'{out}_close.jpg')
    ant.hide_render = True
    cam = bpy.data.objects['cam']
    cam.location, cam.rotation_euler = (24, 24, 30), (0, 0, 0)
    cam.data.type, cam.data.ortho_scale, cam.data.clip_end = 'ORTHO', LEAF if leaves_ else 12, 100
    r = sc.render
    r.resolution_x = r.resolution_y = 1500
    r.image_settings.file_format, r.filepath = 'JPEG', f'{out}_{"top" if leaves_ else "3x3"}.jpg'
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    flags = {a for a in args if a.startswith('--')}
    names = [a for a in args if not a.startswith('--')]
    known = {n: f'ground_{i}_{n}' for i, n in enumerate(LAYERS)} | {f'leaf{i}': f'decal_leaf{i}' for i in range(6)}
    todo = [n for n in known if n in names or 'all' in names or ('ground' if n in LAYERS else 'decals') in names]
    missing = [n for n in names if n not in known and n not in ('all', 'ground', 'decals')]
    if missing or not todo:
        print('unknown texture:', missing or 'none given', file=sys.stderr)
        return 2
    os.makedirs(f'{ROOT}/build/view', exist_ok=True)
    os.makedirs(f'{ROOT}/build/raw', exist_ok=True)
    draft, bad, raws = '--draft' in flags, [], []
    for n in todo:
        t = time.time()
        try:
            if '--look' not in flags:
                scene.reset()
                if n in LAYERS:
                    i = LAYERS.index(n)
                    BUILD[n](np.random.default_rng(100 + i))
                    develop(n, i, 1024 if draft else 2048, 48 if draft else 256)
                else:
                    i = int(n[4:])
                    LEAVES[i](np.random.default_rng(200 + i))
                    press(i, 1024, 64 if draft else 256)
                raws.append(known[n])
            if flags & {'--view', '--look'}:
                shown = f'ground_{n}' if n in LAYERS else known[n]
                picture(n, f'{ROOT}/build/raw/{known[n]}.npz', f'{ROOT}/build/view/{shown}')
            print(f'[{n}] {time.time() - t:.0f}s')
        except Exception:
            traceback.print_exc()
            bad.append(n)
    if raws and not draft and '--view' not in flags:
        if subprocess.run(['python', f'{ROOT}/tools/encode.py', *raws]).returncode:
            bad.append('encode')
    if bad:
        print('FAILED:', ', '.join(bad), file=sys.stderr)
    return 1 if bad else 0


code = main()
sys.stdout.flush()
os._exit(code)
