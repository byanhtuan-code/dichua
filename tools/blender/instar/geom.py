"""Geometry kit. Everything is numpy until `Model.to_object`.

Conventions: +X forward, +Y left, Z up, 1 unit = 1 tile, ground at z = 0.
A `Part` has one material slot; a `Model` is a list of parts.
UVs are laid out in world units so texel density is even after packing.
"""
import math
import numpy as np

TAU = math.tau


def v3(*a):
    return np.array(a, dtype=float)


def unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.where(n < 1e-12, 1, n)


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def curve(ts, vs, t):
    """Monotone-ish cubic through control points (ts ascending)."""
    ts, vs, t = np.asarray(ts, float), np.asarray(vs, float), np.asarray(t, float)
    if vs.ndim > 1:
        return np.stack([curve(ts, vs[:, i], t) for i in range(vs.shape[1])], -1)
    h = np.diff(ts)
    d = np.diff(vs) / h
    m = np.zeros_like(vs)
    if len(ts) > 2:
        w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
        same = d[:-1] * d[1:] > 0
        with np.errstate(divide='ignore', invalid='ignore'):
            m[1:-1] = np.where(same, (w1 + w2) / (w1 / d[:-1] + w2 / d[1:]), 0)
    m[0], m[-1] = d[0], d[-1]
    i = np.clip(np.searchsorted(ts, t, side='right') - 1, 0, len(ts) - 2)
    s = np.clip((t - ts[i]) / h[i], 0, 1)
    s2, s3 = s * s, s * s * s
    return ((2 * s3 - 3 * s2 + 1) * vs[i] + (s3 - 2 * s2 + s) * h[i] * m[i]
            + (-2 * s3 + 3 * s2) * vs[i + 1] + (s3 - s2) * h[i] * m[i + 1])


def rot(axis, deg):
    a = math.radians(deg)
    x, y, z = unit(axis)
    c, s = math.cos(a), math.sin(a)
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


_uid = [0]


class Part:
    """One surface. `variant` is a visibility mask (0 = always), `lod` the
    coarsest level it still appears in. Copies share the original's texture
    space, so mirrored legs cost nothing; use `fresh()` to bake one separately."""

    def __init__(self, co, faces, uv, mat, bone='root', aux=0.0, team=0.0, variant=0, smooth=True,
                 density=1.0, lod=2, nrm=None):
        _uid[0] += 1
        self.uid = _uid[0]
        self.lod = lod
        self.nrm = None if nrm is None else np.asarray(nrm, float)
        self.co = np.asarray(co, float)
        self.faces = [tuple(int(i) for i in f) for f in faces]
        self.uv = [np.asarray(u, float) for u in uv]      # one (k, 2) array per face
        self.mat = mat
        n = len(self.co)
        self.b0 = np.array([bone] * n, dtype=object)
        self.b1 = np.array([bone] * n, dtype=object)
        self.w0 = np.ones(n)
        self.aux = np.broadcast_to(np.asarray(aux, float), (n,)).copy()
        self.team = np.broadcast_to(np.asarray(team, float), (n,)).copy()
        self.variant = variant
        self.smooth = smooth
        self.density = density                           # texel density multiplier

    def copy(self):
        p = Part.__new__(Part)
        p.__dict__.update({k: (v.copy() if isinstance(v, np.ndarray) else v) for k, v in self.__dict__.items()})
        p.faces, p.uv = list(self.faces), [u.copy() for u in self.uv]
        return p

    def fresh(self):
        _uid[0] += 1
        self.uid = _uid[0]
        return self

    # --- placement
    def move(self, *d):
        self.co = self.co + np.asarray(d if len(d) == 3 else d[0], float)
        return self

    def scale(self, *s):
        s = np.asarray(s if len(s) == 3 else (s[0],) * 3, float)
        self.co = self.co * s
        if np.prod(s) < 0:
            self.flip()
        return self

    def turn(self, axis, deg, about=(0, 0, 0)):
        about = np.asarray(about, float)
        m = rot(axis, deg)
        self.co = (self.co - about) @ m.T + about
        if self.nrm is not None:
            self.nrm = self.nrm @ m.T
        return self

    def flip(self):
        self.faces = [f[::-1] for f in self.faces]
        self.uv = [u[::-1] for u in self.uv]
        return self

    def mirror(self, rename=None):
        """Reflect across the XZ plane, sharing UVs; `rename` maps bone names."""
        p = self.copy()
        p.co = p.co * (1, -1, 1)
        if p.nrm is not None:
            p.nrm = p.nrm * (1, -1, 1)
        p.flip()
        if rename:
            p.b0 = np.array([rename(b) for b in p.b0], dtype=object)
            p.b1 = np.array([rename(b) for b in p.b1], dtype=object)
        return p

    def deform(self, fn):
        """fn(co) -> co"""
        self.co = np.asarray(fn(self.co), float)
        return self

    # --- attributes
    def bind(self, bone, other=None, weight=None):
        """All to one bone, or blend: weight(co) is the share of `bone`."""
        self.b0[:] = bone
        self.b1[:] = other or bone
        self.w0[:] = 1.0 if weight is None else np.clip(weight(self.co), 0, 1)
        return self

    def set(self, aux=None, team=None, variant=None, density=None, lod=None, mat=None):
        if aux is not None:
            self.aux[:] = aux(self.co) if callable(aux) else aux
        if team is not None:
            self.team[:] = team(self.co) if callable(team) else team
        if variant is not None:
            self.variant = variant
        if density is not None:
            self.density = density
        if lod is not None:
            self.lod = lod
        if mat is not None:
            self.mat = mat
            self.fresh()
        return self

    # --- queries
    def tris(self):
        out = []
        for f in self.faces:
            for k in range(1, len(f) - 1):
                out.append((f[0], f[k], f[k + 1]))
        return np.array(out)

    def vertex_normals(self):
        t = self.tris()
        a, b, c = self.co[t[:, 0]], self.co[t[:, 1]], self.co[t[:, 2]]
        n = np.cross(b - a, c - a)
        out = np.zeros_like(self.co)
        for i in range(3):
            np.add.at(out, t[:, i], n)
        return unit(out)

    def sample(self, count, rng, keep=None):
        """Area-weighted surface points: positions, normals, bone names."""
        t = self.tris()
        a, b, c = self.co[t[:, 0]], self.co[t[:, 1]], self.co[t[:, 2]]
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        vn = self.vertex_normals()
        P, N, B = [], [], []
        while len(P) < count:
            i = rng.choice(len(t), count, p=area / area.sum())
            r1, r2 = np.sqrt(rng.random(count)), rng.random(count)
            w = np.stack([1 - r1, r1 * (1 - r2), r1 * r2], 1)
            p = (w[:, :, None] * self.co[t[i]]).sum(1)
            n = unit((w[:, :, None] * vn[t[i]]).sum(1))
            ok = np.ones(count, bool) if keep is None else keep(p, n)
            P += list(p[ok]); N += list(n[ok]); B += list(self.b0[t[i][:, 0]][ok])
            if keep is not None and not ok.any():
                break
        return np.array(P[:count]), np.array(N[:count]), B[:count]


# ------------------------------------------------------------------ builders

def loft(rings, mat, closed=True, uv_scale=1.0, **kw):
    """Skin a stack of rings, shape (R, S, 3), counter-clockwise when seen
    looking down the direction of travel from the far end. Rings collapsed to a point become poles.
    With closed=False the S direction is an open strip."""
    rings = np.asarray(rings, float)
    R, S = rings.shape[:2]
    co, idx = [], np.zeros((R, S), int)
    pole = [np.ptp(r, axis=0).max() < 1e-7 for r in rings]
    for i in range(R):
        if pole[i]:
            idx[i, :] = len(co)
            co.append(rings[i, 0])
        else:
            idx[i] = np.arange(S) + len(co)
            co += list(rings[i])
    # Even arc-length parameterisation, one rectangular island.
    nxt = np.roll(rings, -1, 1) if closed else np.concatenate([rings[:, 1:], rings[:, -1:]], 1)
    girth = np.linalg.norm(nxt - rings, axis=2).sum(1).max()
    mids = rings.mean(1)
    prof = np.linalg.norm(np.diff(rings, axis=0), axis=2).max(1)
    vv = np.concatenate([[0], np.cumsum(np.maximum(prof, 1e-6))])
    n = S if closed else S - 1
    uu = np.linspace(0, girth, n + 1)
    faces, uvs = [], []
    for i in range(R - 1):
        if pole[i] and pole[i + 1]:
            continue
        for j in range(n):
            k = (j + 1) % S
            a, b, c, d = idx[i, j], idx[i, k], idx[i + 1, k], idx[i + 1, j]
            ua, ub, uc, ud = (uu[j], vv[i]), (uu[j + 1], vv[i]), (uu[j + 1], vv[i + 1]), (uu[j], vv[i + 1])
            if pole[i]:
                m = ((uu[j] + uu[j + 1]) / 2, vv[i])
                faces.append((a, c, d)); uvs.append((m, uc, ud))
            elif pole[i + 1]:
                m = ((uu[j] + uu[j + 1]) / 2, vv[i + 1])
                faces.append((a, b, c)); uvs.append((ua, ub, m))
            else:
                faces.append((a, b, c, d)); uvs.append((ua, ub, uc, ud))
    return Part(co, faces, [np.array(u) * uv_scale for u in uvs], mat, **kw)


def body(xs, zc, half, top, bot, mat, segs=28, rings=32, power=2.0, yc=0.0, sharp=None, **kw):
    """Loft along X from control points: centre height, half width, height
    above and below centre. `power` > 2 squares the section off. `sharp` lists
    extra ring positions, for crisp steps such as overlapping plates."""
    xs = np.asarray(xs, float)
    ease = 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, rings))
    t = xs[0] + (xs[-1] - xs[0]) * (0.55 * ease + 0.45 * np.linspace(0, 1, rings))
    if sharp is not None:
        t = np.unique(np.concatenate([t, np.asarray(sharp, float)]))
    get = lambda c: np.broadcast_to(np.asarray(c, float), xs.shape)
    z, w, u, d = (curve(xs, get(c), t) for c in (zc, half, top, bot))
    pw = curve(xs, get(power), t)
    # Seam along the belly.
    a = np.linspace(0, TAU, segs, endpoint=False) - math.pi / 2
    out = np.zeros((len(t), segs, 3))
    for i in range(len(t)):
        e = 2.0 / pw[i]
        cy = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e
        sz = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e
        out[i, :, 0] = t[i]
        out[i, :, 1] = yc + max(w[i], 0) * cy
        out[i, :, 2] = z[i] + np.where(sz > 0, max(u[i], 0), max(d[i], 0)) * sz
        if max(w[i], u[i], d[i]) < 1e-5:
            out[i] = (t[i], yc, z[i])
    ends = []
    for i, s in ((0, -1), (-1, 1)):
        r = min(max(w[i], 0), max(u[i], d[i], 0))
        ends.append(np.repeat([[t[i] + s * r * 0.35, yc, z[i] + (max(u[i], 0) - max(d[i], 0)) / 2]], segs, 0) if r >= 1e-5 else None)
    out = [r for r in (ends[0], *out, ends[1]) if r is not None]
    return loft(np.array(out), mat, **kw)


def around(cuts, gap=0.0015):
    """Ring positions that make plate edges crisp: pass as body(sharp=...)."""
    c = np.asarray(cuts, float)
    return np.sort(np.concatenate([c - gap, c + gap]))


def plates(part, cuts, depth=0.06, width=0.02, axis=0):
    """Step a lofted body into overlapping plates: each plate swells towards
    its rear lip, then the next one starts tucked underneath. Give body() the
    same cuts through sharp=around(cuts)."""
    c = np.sort(np.asarray(cuts, float))[::-1]
    mid = lambda co: co[:, axis]
    x = mid(part.co)
    ctr = part.co.copy()
    lo, hi = x.min(), x.max()
    grow = np.zeros(len(x))
    edges = np.concatenate([[hi], c, [lo]])
    for k in range(len(edges) - 1):
        a, b = edges[k], edges[k + 1]          # plate runs from a (front) to b (rear)
        inside = (x <= a) & (x > b)
        s = (a - x) / max(a - b, 1e-6)
        grow = np.where(inside, depth * (np.clip(s, 0, 1) ** 1.5) - depth * 0.35, grow)
    # Only push outward from the body axis at each station.
    keys = np.round(x, 6)
    for k in np.unique(keys):
        m = keys == k
        ctr[m] = part.co[m].mean(0)
    part.co = ctr + (part.co - ctr) * (1 + grow[:, None])
    return part


def frames(path):
    """Parallel-transported (tangent, side, up) along a polyline."""
    path = np.asarray(path, float)
    t = unit(np.gradient(path, axis=0))
    up = v3(0, 0, 1)
    if abs(t[0] @ up) > 0.95:
        up = v3(1, 0, 0)
    side = unit(np.cross(up, t[0]))
    S, U = [side], [unit(np.cross(t[0], side))]
    for i in range(1, len(path)):
        s = S[-1] - t[i] * (S[-1] @ t[i])
        s = unit(s)
        S.append(s)
        U.append(np.cross(t[i], s))
    return t, np.array(S), np.array(U)


def tube(path, radii, mat, segs=8, rings=None, flat=1.0, close=True, power=2.0, **kw):
    """Sweep a round (or flattened) section along control points."""
    path = np.asarray(path, float)
    n = rings or max(6, len(path) * 3)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    t = np.linspace(0, s[-1], n)
    p = curve(s, path, t) if len(path) > 2 else path[0] + (path[1] - path[0]) * (t / s[-1])[:, None]
    r = np.asarray(radii, float)
    r = curve(np.linspace(0, s[-1], len(r)), r, t) if len(r) > 1 else np.full(n, r[0])
    _, S, U = frames(p)
    a = np.linspace(0, TAU, segs, endpoint=False)
    e = 2.0 / power
    ca = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e
    sa = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e
    rings_ = [p[i] + r[i] * (ca[:, None] * S[i] + flat * sa[:, None] * U[i]) for i in range(n)]
    if close:
        rings_ = [np.repeat(p[:1], segs, 0)] + rings_ + [np.repeat(p[-1:], segs, 0)]
    return loft(np.array(rings_), mat, **kw)


def ball(c, r, mat, segs=16, rings=10, axis='z', power=2.0, **kw):
    """Ellipsoid with poles along `axis`."""
    r = np.broadcast_to(np.asarray(r, float), (3,))
    e = 2.0 / power
    pw = lambda x: np.sign(x) * np.abs(x) ** e
    out = []
    for th in np.linspace(-math.pi / 2, math.pi / 2, rings + 1):
        a = np.linspace(0, TAU, segs, endpoint=False)
        cr = pw(np.cos(th)) if abs(abs(th) - math.pi / 2) > 1e-9 else 0.0
        pts = np.stack([cr * pw(np.cos(a)), cr * pw(np.sin(a)), np.full(segs, pw(np.sin(th)))], 1)
        if axis == 'x':
            pts = pts[:, [2, 0, 1]]
        elif axis == 'y':
            pts = pts[:, [1, 2, 0]]
        out.append(np.asarray(c, float) + pts * r)
    return loft(np.array(out), mat, **kw)


def spike(base, tip, r, mat, segs=6, bend=(0, 0, 0), rings=5, power=0.9, **kw):
    """Tapering thorn from base to tip, optionally bowed."""
    base, tip, bend = (np.asarray(x, float) for x in (base, tip, bend))
    t = np.linspace(0, 1, rings)
    p = base + (tip - base) * t[:, None] + bend * (4 * t * (1 - t))[:, None]
    rad = r * (1 - t) ** power
    _, S, U = frames(p)
    a = np.linspace(0, TAU, segs, endpoint=False)
    rs = [p[i] + rad[i] * (np.cos(a)[:, None] * S[i] + np.sin(a)[:, None] * U[i]) for i in range(rings)]
    rs[-1] = np.repeat(p[-1:], segs, 0)
    return loft(np.array(rs), mat, **kw)


def sheet(grid, mat, thick=0.0, uv_scale=1.0, **kw):
    """Surface through an (R, S, 3) grid of points. With `thick` it gets a
    second side and a rim; otherwise it is a single layer."""
    g = np.asarray(grid, float)
    if thick <= 0:
        return loft(g, mat, closed=False, uv_scale=uv_scale, **kw)
    du, dv = np.gradient(g, axis=1), np.gradient(g, axis=0)
    n = unit(np.cross(du, dv))
    a, b = g + n * thick / 2, g - n * thick / 2
    # Wrap each row round the edge: top left-to-right, bottom back again.
    rows = np.concatenate([a, b[:, ::-1]], 1)
    rows = np.concatenate([rows.mean(1, keepdims=True).repeat(rows.shape[1], 1)[:1], rows,
                           rows.mean(1, keepdims=True).repeat(rows.shape[1], 1)[-1:]], 0)
    return loft(rows, mat, uv_scale=uv_scale, **kw)


def hairs(points, normals, bones, length, width, mat, rng, lean=(0, 0, 0), jitter=0.5, segs=1, **kw):
    """Tapered blades, one triangle each (or a bent pair with segs=2)."""
    co, faces, uv, bn, nn = [], [], [], [], []
    lean = np.asarray(lean, float)
    for p, n, b in zip(points, normals, bones):
        d = unit(n + lean + rng.normal(0, jitter, 3) * 0.5)
        l = length * rng.uniform(0.55, 1.15)
        s = unit(np.cross(d, rng.normal(0, 1, 3))) * width * 0.5
        i = len(co)
        q = p - n * width * 0.5
        if segs == 1:
            co += [q - s, q + s, q + d * l]
            faces.append((i, i + 1, i + 2)); uv.append(((0, 0), (width, 0), (width / 2, l)))
            bn += [b] * 3
            nn += [n] * 3
        else:
            m = q + d * l * 0.55
            tip = q + d * l + lean * l * 0.5
            co += [q - s, q + s, m + s * 0.7, m - s * 0.7, tip]
            faces += [(i, i + 1, i + 2, i + 3), (i + 3, i + 2, i + 4)]
            uv += [((0, 0), (width, 0), (width, l / 2), (0, l / 2)), ((0, l / 2), (width, l / 2), (width / 2, l))]
            bn += [b] * 5
            nn += [n] * 5
    kw.setdefault('density', 0.2)
    kw.setdefault('lod', 0)
    p = Part(co, faces, uv, mat, nrm=nn, **kw)
    p.b0[:] = bn
    p.b1[:] = bn
    return p


def fbm(p, scale=1.0, octaves=4, seed=0, gain=0.5):
    """Smooth 3D noise in about -1..1 for displacing geometry."""
    p = np.asarray(p, float) * scale
    out, amp, tot = np.zeros(len(p)), 1.0, 0.0
    for o in range(octaves):
        q = p * 2 ** o + seed * 17.3 + o * 5.7
        i = np.floor(q).astype(np.int64)
        f = q - i
        f = f * f * (3 - 2 * f)
        acc = np.zeros(len(p))
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    h = (i[:, 0] + dx) * 374761393 + (i[:, 1] + dy) * 668265263 + (i[:, 2] + dz) * 2147483647 + seed * 974711
                    h = (h ^ (h >> 13)) * 1274126177
                    h = ((h ^ (h >> 16)) & 0xFFFF) / 32767.5 - 1
                    w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                    acc += h * w
        out += acc * amp
        tot += amp
        amp *= gain
    return out / tot


class Model:
    """Everything one .imdl holds: parts, skeleton, clips."""

    def __init__(self, name, tris=(12000, 3000, 900), size=1024, ground=False, ao=0.25):
        self.name = name
        self.parts = []
        self.bones = [('root', None, v3(0, 0, 0))]
        self.legs = {}
        self.clips = []
        self.points = []
        self.stride = 1.0
        self.tris, self.size, self.ground, self.ao = tris, size, ground, ao

    def add(self, *ps):
        for p in ps:
            self.parts.extend(p) if isinstance(p, (list, tuple)) else self.parts.append(p)
        return ps[0]

    def pair(self, *ps):
        """Add parts and their mirror images; bones ending _l become _r."""
        for p in ps:
            for q in (p if isinstance(p, (list, tuple)) else [p]):
                self.parts += [q, q.mirror(to_right)]

    def bone(self, name, parent, at):
        self.bones.append((name, parent, np.asarray(at, float)))
        return name

    def bone_pair(self, name, parent, at):
        """`name` and `parent` end in _l when they have a side."""
        at = np.asarray(at, float)
        self.bone(name, parent, at)
        self.bone(to_right(name), to_right(parent), at * (1, -1, 1))
        return name

    def leg_pair(self, name, hip, knee, ankle, toe, body='thorax'):
        """Bones <name>_l_f/_t/_s and their right-hand twins, solved by IK."""
        for side, s in (('_l', 1), ('_r', -1)):
            p = [np.asarray(v, float) * (1, s, 1) for v in (hip, knee, ankle, toe)]
            n = name + side
            self.bone(n + '_f', body, p[0])
            self.bone(n + '_t', n + '_f', p[1])
            self.bone(n + '_s', n + '_t', p[2])
            self.legs[n] = (body, p)

    def point(self, name, at, value=0.0, bone='root'):
        """Named spot the game looks up: 'smoke', 'light', 'muzzle', 'flag'...
        Several points may share a name."""
        self.points.append((name, np.asarray(at, float), float(value), bone))

    def bone_index(self, name):
        for i, b in enumerate(self.bones):
            if b[0] == name:
                return i
        raise KeyError(f'{self.name}: no bone called {name}')

    def clip(self, name, seconds, fn, fps=30, loop=True):
        """fn(pose, t) with t in 0..1 (exclusive of 1 when looping)."""
        frames = max(2, round(seconds * fps))
        self.clips.append((name, frames, fps, loop, fn))


def to_right(b):
    if b is None:
        return None
    return b[:-2] + '_r' if b.endswith('_l') else b.replace('_l_', '_r_')
