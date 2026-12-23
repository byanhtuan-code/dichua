"""Civic and economic buildings: the mound, homes, stores, yards, garden, market,
shrine and archive, the scaffolding they rise in and the rubble they leave."""
import math
import numpy as np
from instar import bug, mats
from instar.geom import (Model, Part, ball, curve, fbm, frames, hairs, loft, rot, sheet, smooth, tube, unit, v3, TAU)
from instar.props import blade, leaf_outline, pennant
from instar.registry import asset

# ------------------------------------------------------------------ materials


def grained(name, base, dark, light, across=60, along=5, depth=0.004, rough=0.8, kind='fibre', moss=0.0, bands=None, blots=0.35, grime=0.65):
    """Fibrous stem whose grain follows the part's own length (UV v), so sticks
    may point anywhere. `bands` = (per tile, colour) nodes or stripes."""
    def fn(g):
        u, v = g.uv()
        x, y, z = g.xyz()
        p = g.vec(u * across, v * along, x + y * 1.3 + z * 0.7)
        fib = g.noise(1.0, 5, 0.65, 0.4, vec=p)
        crack = g.cells(0.5, 'DISTANCE_TO_EDGE', vec=p).step(0.07, 0.0)
        blot = g.noise(5, 4, 0.6, seed=2)
        col = g.ramp(fib * (1 - blots) + blot * blots + 0.02, (0.30, dark), (0.52, base), (0.76, light))
        col = g.mix(crack * 0.6, col, dark)
        h = fib * depth - crack * depth * 0.7
        if bands:
            n, c = bands
            b = ((v * n + blot * 0.5).fract() - 0.5).abs().step(0.10, 0.02)
            col = g.mix(b * 0.8, col, c)
            h = h + b * depth * 1.2
        col = g.mix(g.ao(0.1).step(0.25, 0.95).inv() * grime, col, dark)
        r = rough + (fib - 0.5) * 0.2
        if moss:
            k = (g.normal()[2] * 0.5 + g.noise(5, 5, 0.65, seed=5) - 0.72 + moss * 0.35).step(0.0, 0.12)
            f = g.noise(95, 4, 0.7, seed=6)
            col = g.mix(k, col, g.ramp(f, (0.3, '#1f2c0a'), (0.6, '#4f6c1c'), (0.9, '#8ba03a')))
            h, r = h + k * (0.008 + f * 0.010), g.math('ADD', r * k.inv(), k * 0.95)
        return dict(color=col, rough=r.sat(), height=h)
    return mats.define(name, kind, fn)


def pelleted(name, base, dark, light, size=14, rough=0.95, bits='#d9c8a4', height=1.0, team=False, paint=0.92):
    """Wall of hand-placed soil balls: big pellets, crumbs between, wet joints dark."""
    def fn(g):
        big = g.noise(2.6, 5, 0.6)
        w = g.stretch(1, 1, 1.25)
        pel = g.cells(size, 'SMOOTH_F1', smooth=0.18, vec=w)
        tone = g.cells(size, out='Color', vec=w)
        crumb = g.cells(size * 3.4, 'SMOOTH_F1', smooth=0.3).step(0.75, 0.1)
        fine = g.noise(size * 11, 4, 0.7)
        lump = pel.step(0.62, 0.08)
        col = g.ramp(tone * 0.42 + big * 0.40 + fine * 0.28, (0.26, dark), (0.54, base), (0.86, light))
        col = g.mix(lump.step(0.45, 0.05) * 0.8, col, dark)
        col = g.mix(g.ao(0.18).step(0.2, 0.95).inv() * 0.55, col, dark)
        if bits:
            sel = (g.cells(size * 2.3, out='Color', vec=w) - 0.93).step(0.0, 0.02) * g.cells(size * 2.3, vec=w).step(0.42, 0.28)
            col = g.mix(sel, col, bits)
        h = (lump * 0.55 + crumb * 0.10 + fine * 0.05) / size * height
        out = dict(color=col, rough=(rough + (fine - 0.5) * 0.2).sat(), height=h)
        if team:
            # A mosaic: at team = 1 four pellets in five are dyed, joints stay earth.
            out['team'] = (g.attr('team') * 0.95 - tone + (fine - 0.5) * 0.25).step(0.0, 0.08) * lump.step(0.12, 0.45) * paint
        return out
    return mats.define(name, 'earth', fn)


pelleted('cv_wall', '#7d5c3b', '#38230f', '#b18e62')
pelleted('cv_wall_paint', '#8a6844', '#3c2714', '#bb9869', team=True)
pelleted('cv_spill', '#664829', '#2c1b0d', '#96734a', size=22)
pelleted('cv_ramp', '#a5835a', '#604529', '#d0b083', size=34, height=0.55)
mats.earth('cv_void', '#0d0805', '#040201', '#1c120a', grain=22, rough=1.0)

grained('cv_twig', '#6b5239', '#2b1e13', '#a68a62')
grained('cv_twig_dark', '#4a3524', '#1b120b', '#7d6245')
grained('cv_twig_moss', '#5c4a33', '#251a10', '#8f7653', moss=0.55)
grained('cv_root', '#54412c', '#20160d', '#87704f', across=26, along=4, depth=0.010, moss=-0.75)


def channel(name, kind):
    """Decorator: register a one-off material expression."""
    return lambda fn: mats.define(name, kind, fn)


@channel('cv_cap', 'fibre')
def _(g):
    """The cap beneath its scales, in their pattern: from far away it is all that is left."""
    n, f = g.noise(9, 5, 0.6), g.noise(120, 4, 0.7)
    w = g.stretch(1, 1, 1.35)
    d, r = g.cells(7.2, vec=w), g.cells(7.2, out='Color', vec=w)
    col = g.ramp(n * 0.35 + f * 0.20 + r * 0.42, (0.28, '#5d4124'), (0.50, '#94734c'), (0.74, '#c6ab83'))
    col = g.mix(d.step(0.40, 0.68) * 0.5, col, '#3a2411')
    return dict(color=col, rough=0.9, height=d.step(0.7, 0.2) * 0.012 + f * 0.0015)


@channel('cv_scale', 'fibre')
def _(g):
    """Acorn-cap scale: grey down worn off a brown tip, every one its own tone."""
    s, t = g.span()
    n, f = g.noise(13, 5, 0.65), g.noise(170, 3, 0.7)
    each = g.noise(5.5, 1, 0.5, seed=3).step(0.34, 0.66)
    down = g.ramp(n * 0.55 + f * 0.40, (0.30, '#53391f'), (0.50, '#8a6a45'), (0.74, '#bda27a'))
    col = g.tint(down, sat=each * 0.25 + 0.72, val=each * 0.5 + 0.68)
    col = g.mix((s + (n - 0.5) * 0.7).step(0.60, 0.98) * 0.85, col, '#3a200e')
    col = g.mix(g.ao(0.05).step(0.35, 0.95).inv() * 0.85, col, '#1d1006')
    return dict(color=col, rough=0.82 + (f - 0.5) * 0.25, height=f * 0.0026 + n * 0.007)


@channel('cv_cocoon', 'soft')
def _(g):
    """Ant cocoon: papery cream silk with the dark spot at one end."""
    u, v = g.uv()
    s, t = g.span()
    th = g.noise(1, 4, 0.7, 0.6, vec=g.vec(u * 38, v * 22, g.xyz()[2]))
    n = g.noise(7, 3, 0.5)
    col = g.ramp(th * 0.5 + n * 0.5, (0.3, '#a98a55'), (0.52, '#d9c492'), (0.78, '#f3e7c6'))
    col = g.mix((t + (th - 0.5) * 0.05).step(0.13, 0.08), col, '#2c1b10')
    return dict(color=col, rough=0.5 + (th - 0.5) * 0.3, height=th * 0.004)


@channel('cv_larva', 'soft')
def _(g):
    """Larval skin: fat folds along v, amber gut showing through."""
    _, v = g.uv()
    fold = ((v * 170).sin() * 0.5 + 0.5)
    n = g.noise(9, 3, 0.5)
    col = g.ramp(n * 0.5 + fold * 0.45, (0.15, '#b3915c'), (0.45, '#e4d2aa'), (0.85, '#fbf3dc'))
    return dict(color=col, rough=0.30 + n * 0.1, height=fold * 0.004)


@channel('cv_paper', 'fibre')
def _(g):
    """Wasp paper: chewed wood laid on in thin grey and tan strips."""
    x, y, z = g.xyz()
    wob = g.noise(7, 3, 0.5)
    band = z * 46 + wob * 3.0
    tone = g.noise(1, 0, 0.5, vec=g.vec(band.floor() * 3.7, 0.0, 0.0))
    seam = (band.fract() - 0.5).abs().step(0.36, 0.5)
    fib = g.noise(1, 4, 0.7, vec=g.stretch(60, 60, 240))
    col = g.ramp(tone * 0.8 + fib * 0.35 - 0.05, (0.30, '#54452f'), (0.52, '#8f7c5f'), (0.76, '#c4b494'))
    col = g.mix(seam * 0.35, col, '#4a3d2d')
    return dict(color=g.mix(g.ao(0.07).step(0.3, 0.95).inv() * 0.75, col, '#2a1e12'), rough=0.92, height=fib * 0.003 - seam * 0.002)


@channel('cv_silkcap', 'soft')
def _(g):
    """Spun lid over a brood cell: felted white threads."""
    x, y, z = g.xyz()
    a = g.noise(1, 3, 0.75, 1.2, vec=g.stretch(26, 90, 40))
    b = g.noise(1, 3, 0.75, 1.2, vec=g.stretch(90, 26, 40), seed=4)
    w = a.max(b)
    col = g.ramp(w, (0.42, '#9c8d6d'), (0.58, '#d8ccae'), (0.72, '#f6efdc'))
    return dict(color=g.mix(g.ao(0.05).step(0.3, 0.95).inv() * 0.6, col, '#6b5a3c'), rough=0.7, height=w * 0.006)


# ------------------------------------------------------------------ helpers


def foil(path, width, mat, kind='beech', rows=9, across=2, cup=0.25, ripple=0.0, roll=0.0, rng=None, sway=0.0, tatter=0.0, **kw):
    """props.blade with a chosen number of rows, for petals and small leaves."""
    t, w = leaf_outline(kind)
    k = np.linspace(0, 1, rows) ** 0.9
    w = np.interp(k, t, w)
    path = np.asarray(path, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    p = curve(s, path, k * s[-1]) if len(path) > 2 else path[0] + (path[1] - path[0]) * k[:, None]
    T, S, U = frames(p)
    c, d = math.cos(math.radians(roll)), math.sin(math.radians(roll))
    S, U = S * c + U * d, U * c - S * d
    q = np.linspace(-1, 1, across * 2 + 1)
    ph = rng.uniform(0, 9) if rng is not None else 0
    g = []
    for i in range(rows):
        e = w[i] * width
        e2 = e * (1 + (rng.normal(0, tatter, len(q)) if tatter else 0))
        lift = cup * np.abs(q) ** 1.4 * e + ripple * e * np.abs(q) ** 2 * np.sin(k[i] * 17 + ph + (q > 0) * 1.9)
        g.append(p[i] - (q * e2)[:, None] * S[i] + lift[:, None] * U[i])
    part = sheet(np.array(g), mat, **kw).flip()
    if sway:
        r = np.linalg.norm(part.co - p[0], axis=1)
        part.aux[:] = (r / max(r.max(), 1e-6)) ** 1.4 * sway
    return part


def put(part, at, x=(1, 0, 0), up=(0, 0, 1), s=1.0):
    """A copy of `part` (built along +X, back to +Z), scaled and laid at `at`."""
    x, up = unit(x), np.asarray(up, float)
    z = up - x * (up @ x)
    if np.linalg.norm(z) < 1e-6:
        z = np.cross(x, (0.31, 0.95, 0.2))
    z = unit(z)
    m = np.stack([x, np.cross(z, x), z], 1)
    q = part.copy()
    q.co = (q.co * np.broadcast_to(np.asarray(s, float), (3,))) @ m.T + np.asarray(at, float)
    if q.nrm is not None:
        q.nrm = q.nrm @ m.T
    return q


def fuse(*ps, gap=0.01):
    """Parts of one material joined into a single baked part."""
    q = ps[0].copy().fresh()
    co, faces, uv, off, u0 = [], [], [], 0, 0.0
    for p in ps:
        a = np.concatenate(p.uv)
        lo, hi = a.min(0), a.max(0)
        co.append(p.co)
        faces += [tuple(i + off for i in f) for f in p.faces]
        uv += [u - lo + (u0, 0) for u in p.uv]
        off += len(p.co)
        u0 += hi[0] - lo[0] + gap
    q.co, q.faces, q.uv = np.concatenate(co), faces, uv
    for k in ('aux', 'team', 'w0', 'b0', 'b1'):
        setattr(q, k, np.concatenate([getattr(p, k) for p in ps]))
    return q


def crooked(L, r, mat, rng, segs=6, rings=6, wander=0.045, taper=0.75, stubs=0, knots=0.07, **kw):
    """Twig from the origin along +X: bowed, knotty, with broken side shoots."""
    t = np.linspace(0, 1, rings)
    off = sum(np.outer(np.sin(math.pi * k * t), rng.normal(0, 1, 2)) / k ** 1.3 for k in (1, 2, 3)) * L * wander
    p = np.column_stack([t * L, off])
    rad = r * (1 + (taper - 1) * t) * (1 + rng.normal(0, knots, rings))
    out = [tube(p, rad, mat, segs, rings, **kw)]
    for i in rng.permutation(np.arange(1, rings - 1))[:stubs]:
        d = unit(v3(0.8, *rng.normal(0, 1, 2)))
        out.append(tube([p[i], p[i] + d * r * rng.uniform(2.4, 4.2)], [rad[i] * 0.62, rad[i] * 0.40], mat, 5, 2, **kw))
    return fuse(*out) if stubs else out[0]


def fold(part, rows=2):
    """Wrap a long UV strip into rows so that it does not set the texel density
    of the whole atlas. Not for materials that read span()."""
    a = np.concatenate(part.uv)
    lo, hi = a.min(0), a.max(0)
    k = int(hi[1] - lo[1] > hi[0] - lo[0])                  # the long axis
    W, H = (hi[k] - lo[k]) / rows, hi[1 - k] - lo[1 - k] + 0.02
    out = []
    for u in part.uv:
        r = min(rows - 1, max(0, int((u[:, k].mean() - lo[k]) / W)))
        d = np.zeros(2)
        d[k], d[1 - k] = -r * W, r * H
        out.append(u - lo + d)
    part.uv = out
    return part


def expose(m):
    """Copies share the texels, and so the baked shade, of the first one in the
    model: put a copy that stands fairly free in that place."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    solid = [p for p in m.parts if p.variant == 0 and p.nrm is None]
    off = np.cumsum([0] + [len(p.co) for p in solid])
    tree = BVHTree.FromPolygons(np.concatenate([p.co for p in solid]).tolist(), [tuple(i + int(o) for i in f) for p, o in zip(solid, off) for f in p.faces])
    sky = unit(np.array([(0, 0, 1), (.8, 0, .6), (-.8, 0, .6), (0, .8, .6), (0, -.8, .6), (.65, .65, .15), (-.65, .65, .15), (-.65, -.65, .15), (.65, -.65, .15)]))
    def openness(i):
        p = m.parts[i]
        k = np.linspace(0, len(p.co) - 1, 9).astype(int)
        seen = total = 0.0
        for q, n in zip(p.co[k], p.vertex_normals()[k]):
            for d in sky:
                f = float(d @ n)
                if f > 0.15:
                    total += f
                    seen += f * (tree.ray_cast(Vector(q + n * 0.006), Vector(d), 0.6)[0] is None)
        return seen / max(total, 1e-6)
    groups = {}
    for i, p in enumerate(m.parts):
        groups.setdefault((p.uid, p.mat), []).append(i)
    for g in groups.values():
        if len(g) > 1:
            some = sorted(g[::max(1, len(g) // 14)], key=openness)
            a, b = g[0], some[round(0.75 * (len(some) - 1))]
            m.parts[a], m.parts[b] = m.parts[b], m.parts[a]
    return m


def building(name):
    """Decorator: register a model of the buildings group. Crumbs drop out of its
    coarsest level by themselves."""
    def make(fn):
        m = expose(fn())
        for p in m.parts:
            if p.lod == 2 and np.ptp(p.co, axis=0).max() < 0.10:
                p.lod = 1
        return m
    return lambda fn: asset(name, 'buildings')(lambda: make(fn))


class Sticks:
    """A few baked sticks; copies stretch between any two points."""

    def __init__(self, bases, length, r):
        self.bases, self.length, self.r, self.i = bases, length, r, -1

    def __call__(self, a, b, r=None, i=None, up=None, **attrs):
        a, b = np.asarray(a, float), np.asarray(b, float)
        self.i += 1
        k = (r or self.r) / self.r
        L = np.linalg.norm(b - a)
        i = self.i if i is None else i
        if up is None:
            up = rot((1, 0, 0), i * 137.5) @ v3(0, 0.3, 1)
        q = put(self.bases[i % len(self.bases)], a, b - a, up, (L / self.length, k, k))
        return q.set(**attrs) if attrs else q


def twigs(rng, mat='cv_twig', n=4, length=0.8, r=0.03, **kw):
    kw.setdefault('stubs', 1)
    return Sticks([crooked(length, r, mat, rng, **kw) for _ in range(n)], length, r)


def patch(outline, height, mat, segs=48, rings=7, ease=0.8, centre=(0, 0), skirt=0.03, **kw):
    """Ground-hugging surface on a radial grid: radius outline(angle), z height(x, y)."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    R = np.broadcast_to(outline(a) if callable(outline) else outline, a.shape)
    pts = [np.array([[centre[0], centre[1]]])]
    for k in np.linspace(0, 1, rings + 1)[1:] ** ease:
        pts.append(np.stack([centre[0] + R * k * np.cos(a), centre[1] + R * k * np.sin(a)], 1))
    xy = np.concatenate(pts)
    z = np.array(height(xy[:, 0], xy[:, 1]), float)
    z[-segs:] = -skirt
    faces = [(0, 1 + j, 1 + (j + 1) % segs) for j in range(segs)]
    for i in range(rings - 1):
        b, c = 1 + i * segs, 1 + (i + 1) * segs
        faces += [(b + j, c + j, c + (j + 1) % segs, b + (j + 1) % segs) for j in range(segs)]
    return Part(np.column_stack([xy, z]), faces, [xy[list(f)] for f in faces], mat, **kw)


def rough(part, amount, scale, seed=0, hold=None):
    """Push the surface in and out with noise; hold(co) scales the effect."""
    n = part.vertex_normals()
    d = fbm(part.co, scale, 4, seed) * amount
    if hold is not None:
        d = d * hold(part.co)
    part.co = part.co + n * d[:, None]
    return part


def crumb(r, mat, rng, segs=6, rings=4, squash=0.8, **kw):
    """One soil ball at the origin."""
    b = ball((0, 0, 0), (r, r, r * squash), mat, segs, rings, **kw)
    k = int(rng.integers(99))
    return b.deform(lambda c: c * (1 + fbm(c, 0.9 / r, 2, k) * 0.35)[:, None])


def dust(rng, base, spots, size=(0.6, 1.4)):
    """Copies of the crumbs in `base` dropped at (point, normal) pairs."""
    out = []
    for i, (p, n) in enumerate(spots):
        out.append(put(base[i % len(base)], p, rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(*size)))
    return out


def ring_spots(rng, n, r0, r1, z=0.0, centre=(0, 0), arc=(0, TAU), bias=1.6, box=None):
    """Random ground points between two radii, thinning outward."""
    out = []
    while len(out) < n:
        a = rng.uniform(*arc)
        r = r0 + (r1 - r0) * rng.random() ** bias
        p = v3(centre[0] + r * math.cos(a), centre[1] + r * math.sin(a), z)
        if box is None or max(abs(p[0]), abs(p[1])) < box:
            out.append((p, v3(0, 0, 1)))
    return out


def stand(part, at, up=(0, 0, 1), spin=0.0, s=1.0):
    """A copy of an upright part (built on +Z), its axis exactly along `up`."""
    z = unit(up)
    x = unit(np.cross((0, 1, 0), z)) if abs(z[1]) < 0.95 else unit(np.cross((1, 0, 0), z))
    x = rot(z, spin) @ x
    m = np.stack([x, np.cross(z, x), z], 1)
    q = part.copy()
    q.co = (q.co * np.broadcast_to(np.asarray(s, float), (3,))) @ m.T + np.asarray(at, float)
    if q.nrm is not None:
        q.nrm = q.nrm @ m.T
    return q


def top_of(parts, x, y):
    """Highest point over (x, y) on some parts, with its normal; None if there is none."""
    best = None
    for p in parts:
        t = p.tris()
        a, b, c = (p.co[t[:, i]] for i in range(3))
        d = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
        d = np.where(np.abs(d) < 1e-12, 1e-12, d)
        u = ((b[:, 1] - c[:, 1]) * (x - c[:, 0]) + (c[:, 0] - b[:, 0]) * (y - c[:, 1])) / d
        v = ((c[:, 1] - a[:, 1]) * (x - c[:, 0]) + (a[:, 0] - c[:, 0]) * (y - c[:, 1])) / d
        k = np.nonzero((u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6))[0]
        if len(k):
            z = u[k] * a[k, 2] + v[k] * b[k, 2] + (1 - u[k] - v[k]) * c[k, 2]
            i = int(np.argmax(z))
            if best is None or z[i] > best[0][2]:
                n = unit(np.cross(b[k[i]] - a[k[i]], c[k[i]] - a[k[i]]))
                best = (v3(x, y, z[i]), n if n[2] > 0 else -n)
    return best


def polar(az, r, z=0.0, c=(0, 0)):
    a = math.radians(az)
    return v3(c[0] + r * math.cos(a), c[1] + r * math.sin(a), z)


# ------------------------------------------------------------------ brood cell


def rod(path, radii, mat, segs=8, rings=8, bevel=0.10, **kw):
    """Tube with flat, crisply bevelled ends: cut or snapped stems."""
    path, radii = np.asarray(path, float), np.asarray(radii, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    b = bevel * radii.mean()
    t = np.unique(np.concatenate([[0, b], np.linspace(b, s[-1] - b, rings)[1:-1], [s[-1] - b, s[-1]]]))
    p = curve(s, path, t) if len(path) > 2 else path[0] + (path[1] - path[0]) * (t / s[-1])[:, None]
    r = curve(np.linspace(0, s[-1], len(radii)), radii, t) if len(radii) > 1 else np.full(len(t), radii[0])
    r[0], r[-1] = r[0] * 0.86, r[-1] * 0.86
    _, S, U = frames(p)
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = [p[i] + r[i] * (np.cos(a)[:, None] * S[i] + np.sin(a)[:, None] * U[i]) for i in range(len(t))]
    return loft(np.array([np.repeat(p[:1], segs, 0)] + g + [np.repeat(p[-1:], segs, 0)]), mat, **kw)


def scale_part(L, W, H, mat='cv_scale', skew=0.0):
    """One acorn-cap scale: blunt tip along +X, riding up on the row below."""
    co = [(-0.5 * L, -0.30 * W, 0), (-0.5 * L, 0.30 * W, 0), (0.04 * L, -0.5 * W, -0.05 * H), (-0.04 * L, skew * W, H), (0.0, 0.5 * W, -0.05 * H),
          (0.49 * L, (skew - 0.13) * W, 0.38 * H), (0.51 * L, (skew + 0.12) * W, 0.34 * H)]
    f = [(0, 2, 3), (0, 3, 1), (1, 3, 4), (2, 5, 3), (3, 5, 6), (3, 6, 4)]
    co = np.array(co, float)
    return Part(co, f, [co[list(q)][:, :2] for q in f], mat, density=1.5)


def acorn(c, r, h, rng, lean=(0, 0, 1), rows=11, n0=36, segs=28, warp=0.035):
    """Acorn-cap roof, slightly out of round, with its rim centred at c.
    Returns the parts and the rotation that leans it."""
    rim = lambda q: r * np.sin(q) ** 0.86
    prof = [(r * 0.62, h * 0.42), (r * 0.84, h * 0.14), (r * 0.90, 0.0), (r * 0.95, -0.03), (r * 0.995, -0.022)]
    prof += [(rim(a), h * math.cos(a)) for a in np.linspace(math.pi / 2, 0.0, 9)]
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = [np.stack([q * np.cos(a), q * np.sin(a), np.full(segs, z)], 1) for q, z in prof]
    g[-1] = np.zeros((segs, 3)) + (0, 0, h)
    out = [loft(np.array(g), 'cv_cap', density=0.3)]
    W, L = TAU * r / n0, 1.55 * (math.pi / 2 * (r + h) / 2) / rows
    kit = [scale_part(L * k, W * 1.28, 0.026 * q, skew=e) for k, q, e in ((1.0, 1.0, .1), (1.08, 1.5, 0), (0.92, 0.8, -.12), (1.0, 1.3, .05), (1.12, 1.0, -.05), (0.95, 1.6, .12), (1.04, 0.7, 0), (1, 1.2, -.1))]
    for i in range(rows):
        u = (i + 0.55) / rows
        th = math.pi / 2 * (1.0 - 0.93 * u)
        n = max(6, int(round(n0 * math.sin(th) ** 0.86 / (1 - 0.35 * u ** 2))))
        w = n0 * math.sin(th) ** 0.86 / n
        for j in range(n):
            az = (j + 0.5 * (i % 2)) * TAU / n + rng.normal(0, 0.016)
            rad = v3(math.cos(az), math.sin(az), 0)
            P = rad * rim(th) + v3(0, 0, h * math.cos(th))
            nn = unit(rad * math.sin(th) / r + v3(0, 0, math.cos(th) / h))
            d = unit(rad * r * math.cos(th) - v3(0, 0, h * math.sin(th)))
            d = unit(d + nn * rng.normal(0.05, 0.05) + np.cross(nn, d) * rng.normal(0, 0.10))
            out.append(put(kit[int(rng.integers(8))], P + nn * 0.002, d, nn, (rng.uniform(0.85, 1.1) * (1 - 0.25 * u), w * rng.uniform(0.92, 1.12), rng.uniform(0.7, 1.3))))
    z = unit(lean)
    x = unit(np.cross((0, 1, 0), z))
    m = np.stack([x, np.cross(z, x), z], 1)
    sd = int(rng.integers(99))
    for p in out:
        q = p.co * (1 / r)
        p.co = p.co + np.stack([fbm(q, 1.1, 2, sd + k) for k in range(3)], 1) * warp * np.array([1, 1, 0.8])
        p.co = p.co @ m.T + np.asarray(c, float)
    return out, m


def ring_wall(R, a0, a1, H, T, mat, rng, segs=30, c=(0, 0), lump=0.03):
    """Packed wall along an arc (degrees), open between a1 and a0."""
    a = np.radians(np.linspace(a0, a1, segs))
    sec = np.array([(-0.42, 0.62), (-0.36, 0.95), (0.05, 1.03), (0.42, 0.93), (0.58, 0.55), (0.95, 0.12), (1.05, -0.08)])
    out = [[(c[0] + (R + q * T) * math.cos(x), c[1] + (R + q * T) * math.sin(x), z * H) for q, z in sec] for x in a]
    p = fold(loft(np.array(out), mat, closed=False), 2)
    return rough(p, lump, 6, int(rng.integers(99)), lambda q: smooth(q[:, 2] / 0.06))


def porch(base, out, r, length, mat, rng, lip=0.07, segs=16, tall=0.92, floor=0.0, flare=0.0):
    """Mud entrance tunnel from `base` along `out`, with a rolled lip and a dark throat."""
    out = unit(out)
    side = unit(np.cross((0, 0, 1), out))
    up = np.cross(out, side)
    a = np.linspace(0, TAU, segs, endpoint=False) + math.pi / 2
    def ring(s, q):
        g = np.asarray(base, float) + out * s + np.cos(a)[:, None] * side * q + np.sin(a)[:, None] * up * q * tall
        g[:, 2] = np.maximum(g[:, 2], floor)
        return g
    e, L = r + lip, length
    prof = [(0, e * 0.98), (L * 0.5, e * 0.93), (L * 0.85, e * (0.98 + flare)), (L + lip * 0.25, e * (0.97 + flare)), (L + lip * 0.45, r * (1.06 + flare) + lip * 0.4), (L + lip * 0.2, r * (1 + flare)), (L * 0.55, r * 0.93)]
    tube_ = rough(loft(np.array([ring(*q) for q in prof]), mat), 0.022, 7, int(rng.integers(99)), lambda c: smooth((c[:, 2] - floor + 0.02) / 0.06))
    dark = loft(np.array([ring(L * 0.72, r * 0.99), ring(L * 0.30, r * 0.90), ring(L * 0.02, r * 0.6), np.repeat([np.asarray(base, float) - out * 0.02], segs, 0)]), 'cv_void', density=0.4)
    return [tube_, dark]


def comb(at, cells, r, mat='cv_paper', kinds=3):
    """Paper brood comb: (column, row, height, fan) hexagons sharing walls.
    Returns the parts and the mouth of every cell."""
    out, mouths, kit = [], [], []
    a = np.arange(6) * TAU / 6 + TAU / 12
    rg = lambda R, z: np.stack([np.full(6, z), np.cos(a) * R, np.sin(a) * R], 1)
    for i in range(kinds):
        g = [rg(r * 0.98, 0), rg(r * 1.03, 0.25), rg(r * 0.90, 0.254), rg(r * 0.80, 0.11), np.repeat([[0.10, 0, 0]], 6, 0)]
        kit.append(loft(np.array(g), mat, smooth=False))
    for i, (q, k, h, fan) in enumerate(cells):
        x, y = r * math.sqrt(3) * (q + 0.5 * (k % 2)), r * 1.5 * k
        up = unit(v3(x * fan, y * fan, 1))
        base = np.asarray(at, float) + v3(x, y, 0)
        out.append(put(kit[i % kinds], base - up * 0.02, up, np.cross((1, 0, 0), up), ((h + 0.02) / 0.25, 1, 1)))
        mouths.append((base + up * h, up))
    return out, mouths


def petal(path, width, rng, mat='petal_paint', sway=0.25, rows=8, across=2, cup=0.30, kind='petal', ripple=0.12, **kw):
    """Dyed petal along a path, claw first; team colour but for the claw."""
    path = np.asarray(path, float)
    q = foil(path, width, mat, kind, rows, across, cup, ripple, rng=rng, sway=sway, **kw)
    L = np.linalg.norm(path[-1] - path[0])
    return q.set(team=lambda c: smooth(np.linalg.norm(c - path[0], axis=1) / (L * 0.2)))


def grub(L, r, bend=0.5, segs=8, rings=10):
    """Fat pale larva curled in the XZ plane, head at +X."""
    t = np.linspace(0, 1, rings)
    a = (t - 0.5) * math.pi * bend
    R = L / (math.pi * bend)
    p = np.stack([np.sin(a) * R, np.zeros(rings), (1 - np.cos(a)) * R], 1)
    rad = r * np.sin(np.clip(t * 0.90 + 0.06, 0, 1) * math.pi) ** 0.5
    return tube(p, rad, 'cv_larva', segs, rings)


@building('brood_cell')
def brood_cell():
    rng = np.random.default_rng(11)
    m = Model('brood_cell', tris=(8500, 3200, 1500), ground=True)
    C, door = (-0.13, 0.13), -76
    apron = patch(lambda a: 0.92 + 0.05 * np.sin(a * 5 + 1) + 0.03 * np.sin(a * 9), lambda x, y: 0.075 * smooth((0.98 - np.hypot(x, y)) / 0.35), 'cv_spill', 40, 5, density=0.6)
    m.add(rough(apron, 0.03, 5, 3, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    m.add(ring_wall(0.58, door + 16, door + 344, 0.46, 0.17, 'cv_wall', rng, 28, C))
    lean = unit(polar(door + 170, 0.16, 1))
    roof, mat3 = acorn(v3(*C, 0.45), 0.74, 0.50, rng, lean)
    m.add(roof)
    tip = lambda *q: v3(*C, 0.45) + mat3 @ v3(*q)
    stalk = [tip(0, 0, 0.45), tip(0.01, 0, 0.56), tip(0.05, 0.02, 0.68), tip(0.13, 0.05, 0.76)]
    m.add(rod(stalk, [0.092, 0.056, 0.048, 0.062], 'cv_twig', 9, 7))
    # Entrance turret with the brood carried out to warm.
    hole = polar(door, 0.50, 0.17, C)
    m.add(porch(hole, polar(door, 1, 0.42), 0.185, 0.36, 'cv_wall_paint', rng, floor=0.0))
    for p in m.parts[-2:-1]:
        p.set(team=lambda c: smooth(((c - hole) @ unit(polar(door, 1, 0.42)) - 0.33) / 0.02))
    co = [ball((0, 0, 0), (0.135, 0.058, 0.056), 'cv_cocoon', 9, 8, axis='x') for _ in range(2)]
    for i, (r_, az, z, h) in enumerate(((0.79, door + 5, 0.21, 40), (0.76, door - 8, 0.19, -30), (0.95, door - 30, 0.10, 25), (0.90, door + 34, 0.11, 120))):
        m.add(put(co[i % 2], polar(az, r_, z, C), polar(h, 1, rng.uniform(-0.1, 0.1))).set(lod=1))
    # A paper comb against the wall: open cells with grubs, spun-over ones.
    K = polar(-18, 0.80, 0.02, C)
    m.add(ball(K + (0.02, 0, 0), (0.29, 0.27, 0.08), 'cv_spill', 12, 6))
    out, mouths = comb(K + (-0.06, -0.04, 0.0), [(-1, 0, .25, .5), (0, 0, .29, .5), (1, 0, .24, .5), (-1, 1, .29, .5), (0, 1, .27, .5), (-1, -1, .20, .5), (0, -1, .21, .5), (0, 2, .23, .5), (-1, 2, .25, .5)], 0.098)
    m.add(out)
    gr = grub(0.22, 0.062)
    lid = ball((0, 0, 0), (0.090, 0.090, 0.050), 'cv_silkcap', 8, 4)
    for i, (at, up) in enumerate(mouths):
        if i in (1, 3, 6):
            m.add(put(lid, at - up * 0.004, polar(i * 50, 1), up).set(lod=1))
        else:
            m.add(put(gr, at - up * 0.075, up, polar(i * 77 + 20, 1), (0.7, 1.15, 1.15)).set(lod=1))
    pel = [crumb(0.034, 'pellet', rng, 5, 4) for _ in range(3)]
    m.add(dust(rng, pel, ring_spots(rng, 42, 0.72, 1.0, 0.03, box=0.97)))
    leaves = []
    for L, w in ((0.72, 0.56), (0.64, 0.50)):
        th = np.linspace(0.10, L, 6)
        off = 0.035 + 0.02 * np.sin(np.linspace(0, 3, 6)) + 0.09 * np.linspace(0, 1, 6) ** 3
        leaves.append(petal([(0.74 * math.sin(q) ** 0.86 + o * math.sin(q), 0, 0.50 * math.cos(q) + o * math.cos(q)) for q, o in zip(th, off)], w, rng, rows=11))
    for i, az in enumerate((-55, -128, 155, 84, 12)):
        m.add(put(leaves[i % 2], tip(0, 0, 0), mat3 @ polar(az, 1), mat3 @ v3(0, 0, 1)))
    m.point('door', polar(door, 1.0, 0, C))
    return m


# ------------------------------------------------------------------ stores and yards

grained('cv_stalk', '#93a045', '#56642a', '#c9cf7c', across=70, along=3, depth=0.003, rough=0.5, bands=(1.6, '#6b7430'))
grained('cv_stalk_dry', '#b99c58', '#745a29', '#e6d092', across=70, along=3, depth=0.003, rough=0.55, bands=(1.5, '#86692f'))
grained('cv_stalk_brown', '#8a6c40', '#4b351a', '#bd9c66', across=70, along=3, depth=0.003, rough=0.65, bands=(1.7, '#5a4120'))
mats.leaf('cv_awning', '#6f9a35', '#3c6220', '#b4cf6c', veins=8, rough=0.42)
mats.leaf('cv_oak', '#a0622a', '#5a2f12', '#d69a50', veins=7, dry=0.5, rough=0.6)
mats.resin('cv_honey', '#e8a51e', '#a45f08', '#ffd45e', rough=0.05, bubbles=0.25)
mats.resin('cv_bead', '#d9780f', '#7c3206', '#ffb545', rough=0.10, bubbles=0.7)
mats.stone('cv_chip', '#a79f91', '#6b6356', '#e9e3d6', scale=11, rough=0.22, cracks=0.5, sparkle=0.6)
mats.stone('cv_chip_rose', '#b39a83', '#6e553f', '#e6d3bd', scale=11, rough=0.24, cracks=0.5, sparkle=0.6)
mats.stone('cv_clear', '#c9ccc6', '#8f958f', '#f4f6f0', scale=9, rough=0.10, cracks=0.6, kind='resin')


def granite(name, base, dark, light, grain=85, rough=0.6, stain='#8a5a30', specks=1.0, moss=0.0):
    """River-worn stone: crystals of three tones, rust stains, dirt in the hollows."""
    def fn(g):
        n = g.noise(4.5, 6, 0.62, 0.4)
        a, b = g.cells(grain, out='Color'), g.cells(grain * 1.8, out='Color')
        f = g.noise(grain * 4, 3, 0.7)
        col = g.ramp(n * 0.80 + a * 0.12 + f * 0.18, (0.34, dark), (0.54, base), (0.76, light))
        col = g.mix((b - 0.86).step(0.0, 0.03) * 0.42 * specks, col, '#262321')
        col = g.mix((b - 0.10).step(0.0, -0.03) * 0.30 * specks, col, '#ddd6c6')
        col = g.mix((g.noise(3, 5, 0.65, seed=6) - 0.54).step(0.0, 0.16) * 0.45, col, stain)
        col = g.mix(g.ao(0.16).step(0.2, 0.95).inv() * 0.7, col, '#2a1d12')
        r, h = rough + (f - 0.5) * 0.3, n * 0.02 + f * 0.0016
        if moss:
            k = (g.normal()[2] * 0.40 + g.noise(3.2, 7, 0.70, seed=5) * 1.9 - 1.42 + moss * 0.35).step(0.0, 0.10)
            q = g.noise(70, 5, 0.75, seed=6)
            col = g.mix(k, col, g.ramp(q, (0.30, '#1a2209'), (0.52, '#3f521a'), (0.76, '#7f8d3c')))
            r, h = g.math('ADD', r * k.inv(), k * 0.95), h + k * (0.010 + q * 0.018)
        return dict(color=col, rough=r.sat(), height=h)
    return mats.define(name, 'stone', fn)


granite('cv_granite', '#7c746a', '#494339', '#aba295')
granite('cv_granite_warm', '#86705a', '#4d3c2c', '#b59f84')
granite('cv_mossy', '#6f685d', '#3d382f', '#9d9484', moss=0.62)
granite('cv_mossy_dark', '#4c4a47', '#262524', '#7f7a72', moss=0.45)
mats.stone('cv_flint', '#4b4a4c', '#242327', '#85827d', scale=8, rough=0.38, cracks=0.2)
pelleted('cv_grit', '#9b9181', '#5b5346', '#cfc7b7', size=30, bits='#f4efe4')


@channel('cv_pith', 'fibre')
def _(g):
    """Cut end of a hollow stalk: pale ring of tubes round a dark bore."""
    s, t = g.span()
    r = ((s - 0.5) * (s - 0.5) + (t - 0.5) * (t - 0.5)) ** 0.5
    dots = g.cells(110, rand=0.9).step(0.34, 0.16)
    n = g.noise(24, 4, 0.7)
    col = g.mix(dots * 0.7, g.ramp(n, (0.3, '#a8955c'), (0.7, '#d9cc99')), '#75632f')
    col = g.mix((r + (n - 0.5) * 0.10).step(0.38, 0.47), col, '#76703a')
    bore = (r + (n - 0.5) * 0.12).step(0.17, 0.09)
    return dict(color=g.mix(bore, col, '#1a1207'), rough=0.8, height=bore * -0.01 - dots * 0.001)


@channel('cv_pot', 'earth')
def _(g):
    """Potter's clay: mouthfuls of mud smeared on in overlapping arcs, dried pale."""
    u, v = g.uv()
    n, k = g.noise(4, 4, 0.6), g.noise(9, 2, 0.5, seed=5)
    p = g.vec(u * 6.5 + (k - 0.5) * 1.8, v * 15 + (n - 0.5) * 2.4, 0.0)
    row = g.cells(1, 'SMOOTH_F1', smooth=0.5, rand=0.9, vec=p)
    rim = g.cells(1, 'DISTANCE_TO_EDGE', rand=0.9, vec=p)
    f = g.noise(75, 5, 0.68)
    soft = g.noise(6, 3, 0.6, seed=12).step(0.42, 0.62)
    lump, ridge = row.step(0.8, 0.1), rim.step(0.20, 0.05) * rim.step(0.0, 0.06) * soft
    col = g.ramp(n * 0.50 + k * 0.22 + f * 0.32, (0.32, '#77583a'), (0.52, '#a68660'), (0.76, '#d2b891'))
    col = g.mix(rim.step(0.08, 0.0) * soft * 0.30, col, '#5f3f23')
    col = g.mix(lump.inv() * 0.18, col, '#6b4727')
    col = g.mix(g.ao(0.15).step(0.25, 0.95).inv() * 0.6, col, '#3b2412')
    slip = (g.attr('team') + (g.noise(13, 6, 0.72, seed=8) - 0.52) * 1.3 + (lump - 0.6) * 0.2).step(0.44, 0.52)
    return dict(color=col, rough=0.88 - slip * 0.22 + (f - 0.5) * 0.15, height=lump * 0.012 + ridge * 0.0025 + f * 0.003, team=slip * 0.92)


@channel('cv_tie', 'fibre')
def _(g):
    """Silk cord wound round and round; team paint dyes it."""
    u, v = g.uv()
    w = (v * 62 + u * 1.5).fract()
    ply = g.noise(1, 3, 0.6, vec=g.vec(u * 60, v * 60, 0.0))
    ridge = (w - 0.5).abs().step(0.5, 0.08)
    col = g.mix(ridge, '#8d8062', g.ramp(ply, (0.35, '#cbbd97'), (0.65, '#f1e8cf')))
    return dict(color=col, rough=0.55, height=ridge * 0.007 + ply * 0.002, team=g.attr('team') * (ridge * 0.25 + 0.72))


@channel('cv_cloth_paint', 'leaf')
def _(g):
    """Spun sheet: crossed threads, slubs, dye that took unevenly."""
    u, v = g.uv()
    s, _ = g.span()
    n, k = g.noise(5, 5, 0.62), g.noise(2.2, 3, 0.5, seed=4)
    a = g.noise(1, 2, 0.6, vec=g.vec(u * 150, v * 9, 0.0))
    b = g.noise(1, 2, 0.6, vec=g.vec(u * 9, v * 150, 3.0))
    th = a.max(b)
    col = g.ramp(n * 0.5 + th * 0.5, (0.35, '#a99d84'), (0.55, '#d9cfb9'), (0.75, '#f6f0e2'))
    bare = (s - 0.87).abs().step(0.034, 0.022) * (0.75 + (th - 0.5))
    dye = g.attr('team').step(0.30, 0.55) * (0.80 + (th - 0.5) * 0.5 + (k - 0.5) * 0.35) * bare.sat().inv()
    return dict(color=col, rough=0.55 + (th - 0.5) * 0.3, height=th * 0.0035 + n * 0.004, team=dye.sat())


def tie(r, width=0.09, dyed=1.0, segs=12, bulge=1.10, squash=1.0):
    """Cord binding round the X axis."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = [np.stack([np.full(segs, x), np.cos(a) * r * k, np.sin(a) * r * k * squash], 1) for x, k in ((-width / 2, 0.97), (-width * 0.25, bulge), (width * 0.25, bulge), (width / 2, 0.97))]
    return loft(np.array(g), 'cv_tie').set(team=dyed)


def cord(pts, r=0.011, mat='silk', segs=4, rings=None, **kw):
    """Silk line through the points; three points make it sag."""
    return tube(pts, [r], mat, segs, rings or (2 if len(pts) == 2 else 7), close=False, density=0.5, **kw)


class Stalks:
    """Cut grass stems with pale hollow ends; call to lay one from a to b."""

    def __init__(self, rng, mats_=('cv_stalk', 'cv_stalk_dry', 'cv_stalk_dry', 'cv_stalk_brown'), length=1.4, r=0.052, rings=4, segs=6):
        self.kit = Sticks([tube(np.stack([np.linspace(0, length, 4), *(rng.normal(0, 0.008, (2, 4)))], 1), r * (1 + rng.normal(0, 0.05, 4)), k, segs, rings, close=False) for k in mats_], length, r)
        a = np.linspace(0, TAU, segs, endpoint=False)
        co = np.concatenate([[(0, 0, 0)], np.stack([np.zeros(segs), np.cos(a), np.sin(a)], 1) * r])
        fc = [(0, 1 + j, 1 + (j + 1) % segs) for j in range(segs)]
        self.end = Part(co, fc, [co[list(f)][:, 1:] for f in fc], 'cv_pith', density=1.4, lod=1)
        self.r = r

    def __call__(self, a, b, r=None, i=None, ends=(1, 1), **at):
        a, b = np.asarray(a, float), np.asarray(b, float)
        out = [self.kit(a, b, r, i, **at)]
        d, k = unit(b - a), (r or self.r) / self.r
        up = out[0].co[0] - a
        if ends[0]:
            out.append(put(self.end, a, -d, up, k).set(**at))
        if ends[1]:
            out.append(put(self.end, b, d, up, k).set(**at))
        return out


def shaving(rng, r=0.045, width=0.045, turns=1.3, rows=9, mat='cv_stalk_dry'):
    """Curl of peeled stem."""
    a = np.linspace(0, turns * TAU, rows)
    q = r * (1 - 0.35 * a / a[-1])
    g = np.stack([np.stack([np.cos(a) * q, a * 0.012 + w * width, np.sin(a) * q + r], 1) for w in (-0.5, 0.5)], 1)
    return sheet(g, mat, density=0.8, lod=0)


def heap(rng, kit, c, R, H, n, size=(0.85, 1.15), core='cv_spill', flat=0.0, squash=1.0, lod=2):
    """Goods piled on a low cone in a sunflower lay, biggest at the foot. With a
    `core` of their own colour the goods may drop out early (`lod`)."""
    out = [ball(c, (R * 0.98, R * 0.98 * squash, H * 0.92), core, 12, 6, density=0.5)] if core else []
    for i in range(n):
        k = math.sqrt((i + 0.4) / n)
        a = i * 2.39996 + rng.normal(0, 0.12)
        z = H * (1 - k ** 1.8) * 0.96
        p = np.asarray(c, float) + (R * k * math.cos(a), R * k * math.sin(a) * squash, z)
        nn = unit(v3(math.cos(a) * k * H / R * 1.8, math.sin(a) * k * H / R * 1.8, 1) + rng.normal(0, 0.25, 3) * (1 - flat))
        out.append(put(kit[int(rng.integers(len(kit)))], p, rng.normal(0, 1, 3), nn, rng.uniform(*size)).set(lod=lod))
    return out


def rock(r, mat, rng, cuts=10, segs=9, rings=7, smooth=False, squash=(1, 1, 1), **kw):
    """Faceted chip: a ball sheared by random planes."""
    b = ball((0, 0, 0), 1.0, mat, segs, rings, smooth=smooth, **kw)
    c = b.co
    for _ in range(cuts):
        n = unit(rng.normal(0, 1, 3))
        d = c @ n - rng.uniform(0.52, 0.80)
        c = c - n * np.maximum(d, 0)[:, None]
    b.co = c * np.asarray(squash, float) * r * 1.25
    b.uv = [u * r for u in b.uv]
    return b


def pot(c, r, h, mouth, rng, band=None, segs=20, lean=(0, 0, 1), fill=0.86, mat='cv_pot', lip=1.24, spin=130):
    """Coil-built mud pot. `fill` is the honey level (None for empty or lidded).
    Returns parts, with the pot first, and its rotation."""
    prof = np.array([(r * 0.60, -0.03), (r * 0.82, h * 0.09), (r * 0.99, h * 0.30), (r * 0.98, h * 0.52), (r * 0.80, h * 0.74), (mouth * 1.05, h * 0.89),
                     (mouth * lip, h * 0.985), (mouth * lip * 0.97, h * 1.015), (mouth * 1.0, h * 0.985), (mouth * 0.90, h * 0.86), (mouth * 0.92, h * 0.70)])
    a = np.linspace(0, TAU, segs, endpoint=False) + math.radians(spin)
    g = np.array([np.stack([q * np.cos(a), q * np.sin(a), np.full(segs, z)], 1) for q, z in prof])
    body_ = fold(loft(g, mat), 2 if r > 0.3 else 1)
    if band:
        body_.set(team=lambda q: smooth((q[:, 2] / h - band[0]) / 0.05 + 0.5) * smooth((band[1] - q[:, 2] / h) / 0.05 + 0.5) * (np.hypot(q[:, 0], q[:, 1]) > mouth * 1.02))
    rough(body_, 0.05 * r, 1.6 / r, int(rng.integers(99)), lambda q: smooth(q[:, 2] / 0.08))
    out = [body_]
    if fill:
        out.append(pool((0, 0, h * fill), mouth * 0.93, 0.012, 14))
    z = unit(lean)
    x = unit(np.cross((0, 1, 0), z))
    m = np.stack([x, np.cross(z, x), z], 1)
    for p in out:
        p.co = p.co @ m.T + np.asarray(c, float)
    return out, m


def pool(c, r, rise=0.012, segs=14, mat='cv_honey', wobble=0.0, seed=0):
    """Standing honeydew: a disc with a meniscus."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    w = 1 + wobble * (np.sin(a * 3 + seed) * 0.6 + np.sin(a * 5 + seed * 2) * 0.4)
    g = [np.stack([np.cos(a) * r * k * w, np.sin(a) * r * k * w, np.full(segs, z)], 1) for k, z in ((1.0, rise * 1.2), (0.90, 0.0), (0.55, rise * 0.4))]
    g.append(np.zeros((segs, 3)) + (0, 0, rise * 0.5))
    return loft(np.array(g), mat).move(c)


def cover(r, drop, rng, mat='petal_paint', segs=20):
    """Dyed petal drawn over a pot mouth, its skirt pleated below the cord."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    ph = rng.uniform(0, 6)
    pts = [np.array([[0, 0, r * 0.20]])]
    for k, z, w in ((0.55, r * 0.17, 0.0), (0.98, r * 0.05, 0.01), (1.06, -r * 0.16, 0.04), (1.00, -drop * 0.55, 0.05), (1.26, -drop * 1.0, 0.13)):
        q = r * k * (1 + w * np.cos(a * 7 + ph) + w * 1.1 * np.cos(a * 2 + 0.4))
        pts.append(np.stack([np.cos(a) * q, np.sin(a) * q, np.full(segs, z) + w * r * np.sin(a * 7 + ph) * 0.5 - w * r * np.cos(a * 2 + 0.4)], 1))
    co = np.concatenate(pts)
    fc = [(0, 1 + j, 1 + (j + 1) % segs) for j in range(segs)]
    for i in range(len(pts) - 2):
        b, c = 1 + i * segs, 1 + (i + 1) * segs
        fc += [(b + j, c + j, c + (j + 1) % segs, b + (j + 1) % segs) for j in range(segs)]
    # Laid out flat, as the petal was before it was pulled down.
    run = np.concatenate([[0], np.repeat(np.cumsum(r * np.array([0.55, 0.45, 0.22, 0.3, 0.3])), segs)])
    ang = np.concatenate([[0], np.tile(a, len(pts) - 1)])
    uv = np.stack([np.cos(ang) * run, np.sin(ang) * run], 1)
    return Part(co, fc, [uv[list(f)] for f in fc], mat).set(team=1.0)


def overflow(c, r, h, mouth, m, az, end, w, mat='cv_honey'):
    """Honey spilling over the lip of a pot() and creeping down its side to
    height `end` (share of h), fat at the bottom."""
    pr = [(mouth * 0.88, 0.862), (mouth * 1.02, 0.975), (mouth * 1.17, 1.012), (mouth * 1.25, 0.975), (mouth * 1.12, 0.89), (r * 0.83, 0.75), (r * 0.96, 0.62), (r * 1.02, 0.48), (r * 1.01, 0.32), (r * 0.92, 0.18)]
    pr = [q for q in pr if q[1] > end or q[0] < mouth * 1.12] + [(np.interp(end, [q[1] for q in pr[::-1]], [q[0] for q in pr[::-1]]), end)]
    a = polar(az, 1)
    pts = np.array([np.asarray(c, float) + m @ (a * q + (0, 0, z * h)) for q, z in pr])
    n = len(pts)
    rad = w * np.interp(np.linspace(0, 1, n), [0, 0.12, 0.3, 0.7, 0.92, 1.0], [0.45, 0.62, 0.80, 0.62, 1.0, 0.45])
    return tube(pts, rad, mat, 7, n * 2 - 1, flat=0.55)


@building('nectary')
def nectary():
    rng = np.random.default_rng(23)
    m = Model('nectary', tris=(15000, 4200, 1300), ground=True)
    base = patch(lambda a: 0.95 + 0.04 * np.sin(a * 4 + 2) + 0.03 * np.sin(a * 7), lambda x, y: 0.10 * smooth((0.99 - np.hypot(x, y)) / 0.4), 'cv_spill', 44, 6, density=0.6)
    m.add(rough(base, 0.035, 5, 8, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    big, r1 = pot((-0.17, 0.17, 0.03), 0.47, 0.80, 0.275, rng, (0.36, 0.55), 26, unit((0.05, -0.10, 1)))
    two, _ = pot((0.48, 0.24, 0.03), 0.32, 0.60, 0.195, rng, (0.40, 0.60), 20, unit((0.07, -0.03, 1)))
    thr, r3 = pot((-0.60, -0.42, 0.03), 0.285, 0.46, 0.165, rng, None, 18, unit((-0.08, -0.05, 1)), None)
    fou, r4 = pot((0.10, -0.52, 0.03), 0.275, 0.40, 0.185, rng, (0.40, 0.63), 18, unit((0.10, -0.12, 1)))
    fiv, r5 = pot((0.68, -0.36, 0.03), 0.215, 0.34, 0.125, rng, None, 16, unit((0.10, -0.05, 1)), None)
    m.add(big, two, thr, fou, fiv)
    lid = cover(0.215, 0.12, rng)
    bind = tie(0.200, 0.035, 0.0, 14)
    for c, r_, h, k, az in (((-0.60, -0.42, 0.03), r3, 0.46, 1.0, 20), ((0.68, -0.36, 0.03), r5, 0.34, 0.76, 145)):
        top = np.asarray(c) + r_ @ v3(0, 0, h * 1.0)
        m.add(put(lid, top, r_ @ polar(az, 1), r_ @ v3(0, 0, 1), k))
        m.add(put(bind, top - r_ @ v3(0, 0, 0.072 * k), r_ @ v3(0, 0, 1), r_ @ v3(1, 0, 0), k))
    # Overflow, licked up from a puddle on the step.
    m.add(overflow((0.10, -0.52, 0.03), 0.275, 0.40, 0.185, r4, -58, 0.16, 0.050), overflow((0.10, -0.52, 0.03), 0.275, 0.40, 0.185, r4, -100, 0.50, 0.034))
    m.add(overflow((-0.17, 0.17, 0.03), 0.47, 0.80, 0.275, r1, -62, 0.42, 0.055), overflow((-0.17, 0.17, 0.03), 0.47, 0.80, 0.275, r1, -88, 0.66, 0.040))
    m.add(pool((0.30, -0.82, 0.045), 0.135, 0.012, 12, wobble=0.18, seed=1))
    # Beech-leaf awning on four twigs, tipped to shed rain behind.
    path = [(-0.94, 0.12, 1.02), (-0.68, 0.27, 1.11), (-0.28, 0.48, 1.16), (0.20, 0.66, 1.14), (0.60, 0.75, 1.05), (0.90, 0.80, 0.90)]
    leaf = blade(path, 1.75, 'cv_awning', 'beech', cup=-0.20, across=4, roll=-20, ripple=0.10, rng=rng)
    leaf.aux *= 0.12
    m.add(leaf)
    m.add(rod([(-1.02, 0.04, 0.97), (-0.98, 0.08, 1.00), (-0.92, 0.13, 1.025)], [0.024, 0.019], 'cv_stalk', 6, 4))
    under = lambda x, y: leaf.co[np.argmin(np.hypot(leaf.co[:, 0] - x, leaf.co[:, 1] - y))]
    kit = twigs(rng, n=3, length=1.0, r=0.030, segs=6, rings=7, stubs=2)
    for (x, y), (fx, fy) in (((-0.62, 0.14), (-0.86, 0.06)), ((0.16, 0.90), (0.20, 0.92)), ((0.66, 0.56), (0.84, 0.62)), ((-0.56, 0.56), (-0.74, 0.72))):
        q = under(x, y)
        m.add(kit((fx, fy, -0.03), q - (0, 0, 0.012)))
    bead = ball((0, 0, 0), (0.045, 0.045, 0.052), 'cv_honey', 9, 6)
    for q in ((0.55, -0.12, 0.10), (-0.16, -0.80, 0.07), (0.44, -0.72, 0.08), (0.50, -0.80, 0.07), (-0.33, -0.55, 0.12)):
        m.add(bead.copy().move(q))
    pel = [crumb(0.032, 'pellet', rng, 5, 4) for _ in range(3)]
    m.add(dust(rng, pel, ring_spots(rng, 40, 0.70, 1.0, 0.03, box=0.97)))
    m.point('door', (0.35, -1.0, 0))
    return m


@building('fibre_yard')
def fibre_yard():
    rng = np.random.default_rng(31)
    m = Model('fibre_yard', tris=(14000, 4000, 1200), ground=True)
    base = patch(lambda a: 0.93 + 0.05 * np.sin(a * 3 + 2) + 0.03 * np.sin(a * 8), lambda x, y: 0.06 * smooth((0.99 - np.hypot(x, y)) / 0.4), 'cv_spill', 44, 6, density=0.6)
    m.add(rough(base, 0.035, 5, 18, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    st, tw = Stalks(rng), twigs(rng, n=3, length=1.0, r=0.034, segs=6, rings=6, stubs=2)
    # Sorting rack: two crossed frames, a ridge and long stems leaning on it.
    for x in (-0.80, 0.52):
        m.add(tw((x - 0.02, 0.18, -0.03), (x + 0.03, 0.62, 1.10)), tw((x + 0.05, 0.92, -0.03), (x - 0.02, 0.44, 1.10)))
    m.add(tw((-0.93, 0.53, 0.94), (0.68, 0.53, 0.95), 0.036))
    for i in range(15):
        x = -0.72 + 1.18 * i / 14 + rng.normal(0, 0.02)
        top = rng.uniform(1.02, 1.36)
        a = v3(x + rng.normal(0, 0.03), 0.93 - rng.uniform(0, 0.07), 0.0)
        b = v3(x + rng.normal(0, 0.06), 0.555, 0.985)
        m.add(st(a, a + (b - a) * top, 0.042, i))
    for i in range(7):
        x = -0.66 + 0.55 * i / 6 + rng.normal(0, 0.02)
        a = v3(x, 0.14 + rng.uniform(0, 0.05), 0.0)
        b = v3(x + rng.normal(0, 0.05), 0.505, 0.985)
        m.add(st(a, a + (b - a) * rng.uniform(0.98, 1.24), 0.042, i + 1))
    # The stack, staked and tied.
    n = 0
    for row, k in enumerate((6, 5, 4, 3)):
        for j in range(k):
            y = -0.50 + (j - (k - 1) / 2) * 0.112
            z = 0.085 + row * 0.097
            e = rng.normal(0, 0.035)
            m.add(st((-0.90 + e, y + rng.normal(0, 0.006), z), (0.40 + e + rng.normal(0, 0.03), y + rng.normal(0, 0.006), z), 0.055, n * 3 + row))
            n += 1
    for x in (-0.60, 0.12):
        m.add(tw((x, -0.90, -0.02), (x + 0.02, -0.84, 0.50), 0.026), tw((x, -0.11, -0.02), (x + 0.02, -0.17, 0.50), 0.026))
        m.add(cord([(x + 0.02, -0.845, 0.44), (x + 0.02, -0.52, 0.475), (x + 0.02, -0.165, 0.44)], 0.018, 'cv_tie', 5).set(team=1.0))
    # An upright sheaf in dyed silk.
    c = v3(0.68, -0.20, 0.0)
    for i in range(21):
        d = polar(i * 137.5, math.sqrt(i + 0.3) * 0.47)
        waist = c + d * 0.064 + (0, 0, 0.44)
        foot = c + d * 0.108
        t = waist + (waist - foot) * rng.uniform(0.85, 1.25) + d * 0.03
        m.add(st(foot, waist, 0.036, i, (0, 0)), st(waist, t, 0.036, i, (0, 1)))
    m.add(put(tie(0.158, 0.12), c + (0, 0, 0.44), (0, 0, 1), (1, 0, 0)))
    # Chopping block, heaped with peelings.
    m.add(rod([(-0.12, 0.02, -0.02), (-0.11, 0.02, 0.16)], [0.165, 0.150], 'cv_twig', 11, 4, 0.12))
    # Blades still on some stems.
    for i, (a, d, L) in enumerate((((0.66, -0.14, 0.72), (0.5, 0.35, 0.75), 0.62), ((0.72, -0.26, 0.70), (0.45, -0.6, 0.6), 0.55), ((-0.30, 0.52, 1.10), (-0.4, -0.55, 0.45), 0.66), ((0.28, 0.54, 1.16), (0.35, -0.5, 0.5), 0.6))):
        a, d = np.asarray(a, float), unit(d)
        t = np.linspace(0, 1, 6)[:, None]
        g = blade(a + d * L * t - (0, 0, 0.42 * L) * t ** 2.2, 1.5, 'cv_awning', 'grass', cup=0.5, across=1, rng=rng)
        g.aux *= 0.5
        m.add(g)
    curl = [shaving(rng, 0.045, 0.05, 1.2), shaving(rng, 0.035, 0.04, 1.6, mat='cv_stalk'), shaving(rng, 0.06, 0.045, 0.8)]
    for i in range(34):
        q = polar(rng.uniform(-100, 40), rng.uniform(0.35, 0.98), 0.05, (0.0, -0.05))
        if i < 9:
            q = polar(i * 40, 0.07 + 0.012 * i, 0.16, (-0.11, 0.02))
        if abs(q[0]) < 0.95 and abs(q[1]) < 0.95:
            m.add(put(curl[i % 3], q, polar(rng.uniform(0, 360), 1), rng.normal(0, 0.35, 3) + (0, 0, 1), rng.uniform(0.7, 1.2)))
    m.add(pennant((0.60, 0.53, 1.30), 0.60, 0.16, 'silk_paint', polar(-20, 1), 0.35))
    m.add(tw((0.55, 0.53, 0.60), (0.60, 0.53, 1.33), 0.020))
    m.point('door', (0.55, -1.0, 0))
    return m


@building('quarry_press')
def quarry_press():
    rng = np.random.default_rng(41)
    m = Model('quarry_press', tris=(15000, 4200, 1300), ground=True)
    base = patch(lambda a: 0.94 + 0.04 * np.sin(a * 4 + 1) + 0.03 * np.sin(a * 7), lambda x, y: 0.07 * smooth((0.99 - np.hypot(x, y)) / 0.4), 'cv_spill', 44, 6, density=0.6)
    m.add(rough(base, 0.035, 5, 28, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    tw = twigs(rng, n=3, length=1.0, r=0.034, segs=7, rings=8, stubs=2)
    # Bins of sorted stone and resin, kerbed with river grit.
    chips = [rock(0.082, k, rng, 9, 8, 6, squash=q) for k, q in (('cv_chip', (1.2, 0.9, 0.8)), ('cv_chip', (1, 1, 1)), ('cv_chip_rose', (1.1, 0.8, 1)), ('cv_clear', (1, 1, 0.9)))]
    chips += [bug.crystal((0, 0, 0), 0.25, 0.048, rng, k, axis=(1, 0, 0)) for k in ('cv_clear', 'cv_chip')]
    beads = [ball((0, 0, 0), (0.068, 0.064, 0.060), 'cv_bead', 8, 6).deform(lambda c: c * (1 + fbm(c, 14, 2, k) * 0.16)[:, None]) for k in range(3)]
    A, B = v3(0.30, -0.50, 0.04), v3(-0.56, -0.44, 0.04)
    m.add(heap(rng, chips, A, 0.35, 0.30, 46, (0.7, 1.2), core='cv_grit'))
    m.add(heap(rng, beads, B, 0.30, 0.26, 44, (0.65, 1.25), core='cv_bead', lod=1))
    curb = [rock(0.085, k, rng, 4, 8, 6, True, (1.2, 0.9, 0.75)) for k in ('cv_granite', 'cv_granite_warm', 'cv_flint')]
    for c, r_, n in ((A, 0.43, 14), (B, 0.375, 12)):
        for j in range(n):
            q = polar(j * 360 / n + 8 + rng.normal(0, 4), r_ + rng.normal(0, 0.012), 0.045, c)
            if max(abs(q[0]), abs(q[1])) < 0.93:
                m.add(put(curb[j % 3], q, polar(j * 360 / n + 98, 1), rng.normal(0, 0.2, 3) + (0, 0, 1), rng.uniform(0.6, 1.1)))
    # The press: a see-saw boom that lets a flint fall on the anvil.
    head, tail, nose = v3(-0.34, 0.30, 1.08), v3(-0.78, 0.02, 0.98), v3(0.38, 0.72, 1.22)
    nose = v3(0.40, 0.52, 1.24)
    m.bone('boom', 'root', head)
    m.bone('load', 'root', nose)
    for f in ((-0.62, 0.66, -0.03), (-0.66, 0.04, -0.03), (0.02, 0.22, -0.03)):
        m.add(tw(np.array(f), head + unit(head - f) * 0.10, 0.036))
    m.add(put(tie(0.072, 0.13, 1.0), head - (0, 0, 0.03), (0, 0, 1), (1, 0, 0)))
    d = unit(nose - tail)
    m.add(tw(tail, nose + d * 0.07, 0.042).bind('boom'))
    lash = tie(0.044, 0.06, 1.0, 9)
    for u in (0.36, 0.44, 0.93):
        m.add(put(lash, tail + (nose - tail) * u, d).bind('boom'))
    weight = tail + d * 0.07
    m.add(rock(0.105, 'cv_granite_warm', rng, 4, 9, 7, True).move(weight - (0, 0, 0.26)).bind('boom'))
    m.add(rock(0.075, 'cv_granite', rng, 4, 8, 6, True).move(weight + (0.05, 0.05, -0.17)).bind('boom'))
    for k in (-1, 1):
        m.add(cord([weight, weight + (0.09 * k, -0.07 * k, -0.24), weight - (0, 0, 0.385)], 0.012).bind('boom'))
    stone = nose - (0, 0, 0.50)
    m.add(cord([nose, stone + (0, 0, 0.20)], 0.013).bind('load'))
    m.add(rock(0.165, 'cv_granite', rng, 5, 12, 9, True, (0.9, 0.9, 1.15)).move(stone).bind('load'))
    for k in range(3):
        e = polar(k * 60 + 20, 0.178)
        m.add(cord([stone + (0, 0, 0.21), stone + e * 0.8 + (0, 0, 0.12), stone + e, stone - (0, 0, 0.19), stone - e, stone - e * 0.8 + (0, 0, 0.12), stone + (0, 0, 0.21)], 0.012, rings=11).bind('load'))
    m.add(put(tie(0.150, 0.045, 1.0, 14), stone + (0, 0, 0.075), (0, 0, 1), (1, 0, 0)).bind('load'))
    m.add(rock(0.27, 'cv_granite', rng, 3, 16, 9, True, (1.15, 1.0, 0.42)).move(nose[0] + 0.02, nose[1], 0.10))
    m.add(ball((nose[0] + 0.02, nose[1], 0.195), (0.23, 0.20, 0.035), 'cv_grit', 12, 4))
    for i in range(12):
        q = polar(i * 137.5, 0.05 + 0.055 * math.sqrt(i), 0.24 - 0.012 * i, nose)
        m.add(put(chips[i % 4], q, rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(0.35, 0.75)))
    flag = head + (0.0, 0.0, 0.13)
    m.add(tw(flag, flag + (-0.02, 0.02, 0.36), 0.018))
    m.add(pennant(flag + (-0.02, 0.02, 0.34), 0.54, 0.15, 'silk_paint', polar(-160, 1), 0.35))
    grit = [crumb(0.030, 'pellet', rng, 5, 4), rock(0.030, 'cv_chip', rng, 6, 5, 4), rock(0.036, 'cv_clear', rng, 6, 5, 4)]
    m.add(dust(rng, grit, ring_spots(rng, 40, 0.62, 1.0, 0.035, box=0.96)))
    m.point('door', (0.0, -1.0, 0))
    axis = unit(np.cross((0, 0, 1), d * (1, 1, 0)))

    def idle(p, t):
        """Hauled up slowly, held, let go, a small bounce. The model itself stands
        with the hammer up; turning the boom by +a lowers it on to the anvil."""
        if t < 0.70:
            up = smooth(t / 0.62)
        elif t < 0.755:
            up = 1 - ((t - 0.70) / 0.055) ** 2
        else:
            up = 0.10 * math.exp(-(t - 0.755) * 26) * abs(math.sin((t - 0.755) * 52))
        a = 22 * (1 - up)
        at = head + rot(axis, a) @ (nose - head) - nose
        p.turn('boom', axis, a)
        p.shift('load', *at)
        p.turn('load', axis, 2.5 * math.sin(TAU * t * 3) * up)
    m.clip('idle', 5.0, idle, 20)
    return m


# ------------------------------------------------------------------ garden


@channel('cv_mulch', 'earth')
def _(g):
    """Chewed leaf bed: overlapping scraps in olive and brown, laced with white threads."""
    n, k = g.noise(2.4, 5, 0.62), g.noise(11, 4, 0.6, seed=3)
    x, y, z = g.xyz()
    p = g.vec(x + (k - 0.5) * 0.05, y + (n - 0.5) * 0.08, z * 0.4)
    tone, edge = g.cells(21, out='Color', vec=p), g.cells(21, 'DISTANCE_TO_EDGE', vec=p)
    t2, e2 = g.cells(47, out='Color', vec=p), g.cells(47, 'DISTANCE_TO_EDGE', vec=p)
    f = g.noise(150, 4, 0.7)
    top = (n - 0.5).step(-0.10, 0.02)
    leafy = g.ramp(tone * 0.75 + f * 0.25, (0.12, '#17160a'), (0.34, '#2f3713'), (0.55, '#4a4f1d'), (0.72, '#54381a'), (0.92, '#76652f'))
    fine = g.ramp(t2 * 0.75 + f * 0.25, (0.15, '#120f08'), (0.45, '#2b2a13'), (0.70, '#3e2d16'), (0.92, '#655c2b'))
    col = g.mix(top, fine, leafy)
    col = g.mix(g.math('MULTIPLY', edge.step(0.07, 0.0), top) * 0.8, col, '#0f0c06')
    web = (g.noise(7, 6, 0.6, 1.4, seed=7) - 0.5).abs().step(0.022, 0.004).max((g.noise(17, 5, 0.6, 1.2, seed=9) - 0.5).abs().step(0.03, 0.0) * 0.8)
    felt = (g.noise(3.2, 6, 0.7, seed=11) - 0.55).step(0.0, 0.10)
    white = (web * (0.35 + felt * 0.5) + felt * (f - 0.30).step(0.0, 0.3) * 0.75).sat()
    col = g.mix(white, col, '#e4decb')
    col = g.mix(g.ao(0.12).step(0.2, 0.95).inv() * 0.6, col, '#120d07')
    h = (tone - 0.5) * 0.014 * top + edge.step(0.0, 0.10) * 0.006 + (t2 - 0.5) * 0.005 + white * 0.006 + f * 0.002
    return dict(color=col, rough=0.75 + white * 0.2 - (tone - 0.5).step(0.2, 0.4) * 0.2, height=h)


@channel('cv_shroom', 'fungus')
def _(g):
    """Small pale cap: ivory with a honey-brown eye, gills beneath."""
    s, t = g.span()
    n, f = g.noise(7, 4, 0.6), g.noise(1, 3, 0.7, vec=g.vec(s * 44, t * 2.2, 0.0))
    col = g.ramp(n * 0.6 + f * 0.4, (0.28, '#cbb58e'), (0.52, '#ece0c6'), (0.75, '#fdf8ea'))
    col = g.mix((t + (n - 0.5) * 0.12).step(0.34, 0.02) * 0.85, col, '#a8743c')
    gill = ((s * 34).fract() - 0.5).abs().step(0.30, 0.48)
    under = t.step(0.70, 0.74)
    col = g.mix(under * (0.35 + gill * 0.5), col, '#8d7350')
    return dict(color=g.mix(g.ao(0.06).step(0.25, 0.95).inv() * 0.4, col, '#7a5d38'), rough=0.42 + under * 0.3, height=f * 0.0025 - under * gill * 0.006)


mats.fungus('cv_stem', '#e2d6bb', '#a8946c', '#fbf4e0')


@channel('cv_mould', 'fungus')
def _(g):
    """Leafcutter fungus: cotton wool, greying where it is old."""
    k, f = g.noise(26, 5, 0.75, 1.0), g.noise(150, 4, 0.8, 0.6)
    n = g.noise(5, 3, 0.5)
    col = g.ramp(k * 0.55 + f * 0.30 + n * 0.20, (0.34, '#a59b80'), (0.50, '#e2dccb'), (0.66, '#fffefa'))
    return dict(color=g.mix(g.ao(0.05).step(0.2, 0.95).inv() * 0.55, col, '#7d7358'), rough=0.97, height=k * 0.020 + f * 0.006)


mats.hair('cv_thread', '#d8d0b8', '#fffdf4')


def mushroom(h, r, rng, cap='cv_shroom', stem='cv_stem', bend=0.12, dome=0.62, flare=0.0, segs=9, lean=0.0):
    """Upright toadstool at the origin: [stem, cap]."""
    top = v3(bend * h, 0, h * 0.90)
    st = tube([(0, 0, -0.02), (bend * h * 0.15, 0, h * 0.45), top], [r * 0.24, r * 0.17, r * 0.15], stem, 5, 3, close=False)
    a = np.linspace(0, TAU, segs, endpoint=False)
    prof = [(0.42, dome * 0.90), (0.80, dome * 0.55), (1.0 + flare, 0.06 + flare * 0.5), (0.96 + flare, -0.02 + flare * 0.4), (0.16, dome * 0.30)]
    g = [np.zeros((segs, 3)) + (0, 0, r * dome)] + [np.stack([np.cos(a) * r * q, np.sin(a) * r * q, np.full(segs, z * r)], 1) for q, z in prof]
    c = loft(np.array(g), cap).flip()
    c.co = c.co * (1 + fbm(c.co, 1.4 / r, 2, int(rng.integers(99))) * 0.12)[:, None]
    return [st, c.turn((0, 1, 0), lean + bend * 90).move(top - (0, 0, r * 0.10))]


def tuft(r, rng, lobes=3, segs=7, rings=4, fuzz=26):
    """Cushion of white fungus: [lobes, stray threads]."""
    out = []
    for i in range(lobes):
        q = polar(i * 120 + rng.uniform(-25, 25), r * 0.50 * (lobes > 1), r * rng.uniform(0.12, 0.30))
        e = r * rng.uniform(0.60, 0.78)
        b = ball(q, (e, e, e * 0.80), 'cv_mould', segs, rings)
        k = int(rng.integers(99))
        out.append(b.deform(lambda c: q + (c - q) * (1 + fbm(c, 1.5 / r, 3, k) * 0.45)[:, None]))
    p = fuse(*out)
    P, N, B = (q[:fuzz] for q in p.sample(60, rng, lambda c, n: (n[:, 2] > -0.1) & (c[:, 2] > r * 0.2)))
    return [p, hairs(P, N, B, r * 0.34, r * 0.06, 'cv_thread', rng, (0, 0, 0.1), 1.6, density=0.4)]


@building('fungus_garden')
def fungus_garden():
    rng = np.random.default_rng(53)
    m = Model('fungus_garden', tris=(23500, 5500, 2200), ground=True)
    N = 38
    u = np.linspace(-1, 1, N)
    U, V = np.meshgrid(u, u, indexing='ij')
    f = 1.40 * (1 - 0.13 * (U * V) ** 2) + 0.02 * np.sin(V * 9 + U * 3)
    X, Y = U * f, V * f
    e = np.maximum(np.abs(U), np.abs(V))
    flat = np.stack([X, Y, 0 * X], -1).reshape(-1, 3)
    Z = 0.062 + 0.020 * np.sin(Y * TAU / 0.56 + 0.8 * np.sin(X * 1.7)) + 0.022 * fbm(flat, 3.0, 4, 5).reshape(N, N) + 0.03 * smooth((e - 0.86) / 0.08)
    Z = np.where(e > 0.985, -0.03, Z * smooth((1.0 - e) / 0.05 + 0.25))
    height = lambda x, y: float(Z[np.unravel_index(np.argmin((X - x) ** 2 + (Y - y) ** 2), X.shape)])
    m.add(sheet(np.stack([X, Y, Z], -1).transpose(1, 0, 2), 'cv_mulch').flip())
    if m.parts[0].vertex_normals()[:, 2].mean() < 0:
        m.parts[0].flip()
    # Rim: twigs and soil balls keep the bed in; corner pegs carry dyed petals.
    tw = twigs(rng, 'cv_twig_dark', 4, 0.9, 0.036, segs=6, rings=6, stubs=1)
    pel = [crumb(0.052, 'cv_spill', rng, 6, 4) for _ in range(3)] + [crumb(0.050, 'cv_wall_paint', rng, 6, 4).set(team=1.0)]
    for k in range(4):
        r = rot((0, 0, 1), 90 * k)
        for a, b in ((-1.22, -0.36), (-0.44, 0.42), (0.34, 1.18)):
            j = rng.normal(0, 0.03, 2)
            m.add(tw(r @ v3(a, -1.36 + j[0], 0.052), r @ v3(b, -1.36 + j[1], 0.058)))
        for i in range(22):
            x = -1.22 + 2.44 * i / 21 + rng.normal(0, 0.03)
            side = rng.choice((-1, 1))
            q = r @ v3(x, -1.36 + side * rng.uniform(0.05, 0.10), 0.03)
            m.add(put(pel[int(rng.integers(3))], q, rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(0.6, 1.1)))
    leafy = [petal([(0, 0, 0), (0.07, 0, 0.02), (0.15, 0, 0.015), (0.22, 0, -0.03)], 0.24, rng, rows=6, across=2) for _ in range(2)]
    peg = twigs(rng, n=2, length=0.4, r=0.030, segs=6, rings=4, stubs=1)
    for k in range(4):
        c = polar(45 + 90 * k, 1.75)
        m.add(peg(c - (0, 0, 0.05), c + (0.02, 0.01, 0.30)))
        for j in range(4):
            m.add(put(leafy[j % 2], c + (0.02, 0.01, 0.285), polar(j * 90 + 30 + k * 40, 1, 0.12), (0, 0, 1), rng.uniform(0.9, 1.1)))
        for j in range(7):
            q = polar(45 + 90 * k, 1.75) + polar(j * 51, 0.10 + 0.05 * (j % 2), 0.035)
            m.add(put(pel[3], q, rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(0.6, 0.9)))
    # Curled leaf scraps not yet chewed.
    scrap = []
    for k in range(4):
        g = np.stack([np.stack([np.linspace(-1, 1, 3) * 0.055 * w, np.full(3, y * 0.11), 0.03 * np.linspace(-1, 1, 3) ** 2 + 0.02 * y * k], 1) for y, w in ((-0.5, 0.4), (0.0, 1.0), (0.5, 0.6))])
        scrap.append(sheet(g, ('cv_awning', 'cv_oak')[k % 2], lod=0))
    for i in range(46):
        x, y = rng.uniform(-1.22, 1.22, 2)
        m.add(put(scrap[i % 4], (x, y, height(x, y) + 0.004), polar(rng.uniform(0, 360), 1), rng.normal(0, 0.35, 3) + (0, 0, 1), rng.uniform(0.7, 1.3)))
    # White cultivated fungus, always there; mushrooms in three crops.
    tufts = [tuft(0.085, rng), tuft(0.100, rng), tuft(0.070, rng), tuft(0.060, rng, 1, fuzz=8), tuft(0.055, rng, 1, fuzz=8)]
    spots, tries = [], 0
    while len(spots) < 60 and tries < 6000:
        tries += 1
        q = rng.uniform(-1.18, 1.18, 2)
        if all(np.hypot(*(q - o)) > 0.235 for o in spots):
            spots.append(q)

    def fluff(x, y, n, size, bit=0):
        spin, up = rng.uniform(0, 360), rng.normal(0, 0.1, 3) + (0, 0, 1)
        m.add([stand(q, (x, y, height(x, y) - 0.02), up, spin, size).set(variant=bit, lod=min(q.lod, 1)) for q in tufts[n % 3 if not bit else 3 + n % 2]])
    order = sorted(range(len(spots)), key=lambda i: (i * 7) % 4)
    kits = [[mushroom(0.20, 0.085, rng, bend=0.10), mushroom(0.15, 0.065, rng, bend=-0.16, dome=0.8), mushroom(0.11, 0.045, rng, bend=0.2, dome=0.95, segs=7)],
            [mushroom(0.24, 0.100, rng, bend=0.08, dome=0.5), mushroom(0.17, 0.075, rng, bend=0.18, dome=0.7), mushroom(0.10, 0.045, rng, bend=-0.1, dome=1.0, segs=7)],
            [mushroom(0.28, 0.120, rng, bend=0.10, dome=0.42, flare=0.05), mushroom(0.20, 0.080, rng, bend=-0.12, dome=0.6), mushroom(0.12, 0.050, rng, bend=0.15, dome=0.9, segs=7)]]
    for n, i in enumerate(order):
        x, y = spots[i]
        k = n % 4
        if k == 3 or n > 47:
            fluff(x, y, n, rng.uniform(0.8, 1.15))
            continue
        bit = (1, 2, 4)[k]
        for j in range(int(rng.integers(2, 4))):
            q = np.array([x, y]) + rng.normal(0, 0.055, 2) * (j > 0)
            up, size = rng.normal(0, 0.16, 3) + (0, 0, 1), rng.uniform(0.85, 1.2)
            m.add([stand(part, (q[0], q[1], height(*q) - 0.005), up, j * 130 + n * 47, size).set(variant=bit) for part in kits[k][min(j, 2)]])
        fluff(x + 0.05, y - 0.04, n, 0.9, bit)
    return m


# ------------------------------------------------------------------ exchange


@channel('cv_tin', 'metal')
def _(g):
    """Old tin: dull bright metal, scratches, rust creeping in from the crimps.
    Team paint is a daubed ring of pigment."""
    x, y, z = g.xyz()
    n, f = g.noise(2.2, 6, 0.62), g.noise(60, 4, 0.7)
    a = g.noise(1, 3, 0.7, vec=g.stretch(4, 170, 40)).step(0.60, 0.70)
    b = g.noise(1, 3, 0.7, vec=g.stretch(150, 7, 40), seed=3).step(0.62, 0.72)
    scr = a.max(b)
    col = g.ramp(n * 0.6 + f * 0.3, (0.30, '#77736a'), (0.50, '#a8a49a'), (0.75, '#cfccc2'))
    col = g.mix(scr * 0.5, col, '#ebe9e2')
    rust = (g.noise(3.6, 7, 0.74, seed=5) + g.attr('aux') * 0.24 - 0.615).step(0.0, 0.07)
    rc = g.ramp(g.noise(24, 5, 0.7, seed=6) * 0.7 + f * 0.3, (0.30, '#2f1a10'), (0.52, '#69391f'), (0.78, '#a1683c'))
    pit = rust * (0.4 + f * 0.6)
    col = g.mix(rust * 0.92, col, rc)
    grime = g.ao(0.10).step(0.2, 0.95).inv()
    col = g.mix(grime * 0.6, col, '#2a1d14')
    t = (g.attr('team') + (g.noise(5, 7, 0.75, seed=8) - 0.56) * 2.6).step(0.45, 0.55) * (scr * 0.5).inv() * (rust * 0.55).inv()
    r = g.math('ADD', (0.34 + (n - 0.5) * 0.3 - scr * 0.08) * rust.inv(), rust * 0.85) + grime * 0.2 + t * 0.2
    return dict(color=col, rough=r.sat(), height=n * 0.010 + pit * 0.004 - scr * 0.0012 + t * 0.002, team=t * 0.93)


grained('cv_seed', '#8a6a3c', '#46301a', '#c9a66a', across=26, along=1.5, depth=0.004, rough=0.45)
grained('cv_seed_dark', '#4a3626', '#1d140d', '#86684a', across=30, along=1.5, depth=0.004, rough=0.40)
grained('cv_seed_pale', '#c9b27c', '#86693a', '#f0e0b2', across=20, along=1.0, depth=0.003, rough=0.45)


def crown_cap(R, rng, teeth=21, mat='cv_tin'):
    """A plain crown cork, top up, its skirt resting on z = 0: [shell, liner]."""
    H = R * 0.37
    segs = teeth * 4
    a = np.linspace(0, TAU, segs, endpoint=False) + TAU / segs / 2
    flute = np.sign(np.cos(a * teeth))                  # two corners up, two down: folded tin
    def ring(q, z, amp):
        r = R * q * (1 + amp * flute)
        return np.stack([np.cos(a) * r, np.sin(a) * r, np.full(segs, H * z) + (0.02 * R * flute * (amp > 0.05))], 1)
    outer = [np.repeat([[0, 0, H * 1.03]], segs, 0), ring(0.34, 1.03, 0), ring(0.60, 1.02, 0), ring(0.72, 0.985, 0), ring(0.800, 0.90, 0.002), ring(0.838, 0.76, 0.010),
             ring(0.868, 0.55, 0.026), ring(0.905, 0.32, 0.046), ring(0.955, 0.11, 0.060), ring(0.985, 0.0, 0.066)]
    inner = [ring(0.965, -0.012, 0.066), ring(0.93, 0.11, 0.060), ring(0.88, 0.34, 0.044), ring(0.835, 0.60, 0.024), ring(0.79, 0.86, 0.0), ring(0.60, 0.93, 0)]
    g = np.array(outer + inner)
    p = loft(g, mat, density=0.8)
    mid = np.stack([np.linalg.norm(g[:, :, :2], axis=2).mean(1), g[:, :, 2].mean(1)], 1)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(mid, axis=0), axis=1))])
    top, third, wide, deep = 5, segs // 3, TAU * R * 0.95 / 3, run[-1] - run[5] + 0.03
    def flat(i, j):
        if i <= top and band < top:
            return math.cos(a[0] + TAU * j / segs) * run[i], math.sin(a[0] + TAU * j / segs) * run[i]
        row = min(col // third, 2)
        return (j - row * third) / third * wide - wide / 2, -run[top] - 0.03 - row * deep - (run[i] - run[top])
    uvs = []
    for f in range(len(p.faces)):
        band, col = divmod(f, segs)
        q = [(band, col + 0.5), (band + 1, col + 1), (band + 1, col)] if band == 0 else [(band, col), (band, col + 1), (band + 1, col + 1), (band + 1, col)]
        uvs.append(np.array([flat(*e) for e in q]))
    p.uv = uvs
    p.flip()
    p.aux[:] = np.clip(1.0 - p.co[:, 2] / H * 2.1, 0, 1)
    liner = loft(np.array([ring(0.79, 0.90, 0), ring(0.70, 0.84, 0), ring(0.62, 0.90, 0), np.repeat([[0, 0, H * 0.90]], segs, 0)]), 'cv_cork', density=0.4)
    return [p, liner]


mats.plain('cv_cork', 'fibre', '#a58a5e', rough=0.9, vary=0.6, scale=26, bump=0.004, dark='#4e3b22')


def seed(L, r, mat, segs=8, rings=7, flat=0.7):
    """Plump seed along X with a pointed tip."""
    t = np.linspace(0, 1, rings)
    rad = r * np.sin(np.pi * t ** 0.8) ** 0.7
    rad[0] = rad[-1] = 0
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = [np.stack([np.full(segs, (q - 0.5) * L), np.cos(a) * w, np.sin(a) * w * flat], 1) for q, w in zip(t, rad)]
    return loft(np.array(g), mat)


def bundle(st, c, axis, n, L, r, rng, mat_tie=None, ties=(0.25, 0.75)):
    """Stems tied into a round faggot."""
    out, d = [], unit(axis)
    side = unit(np.cross((0, 0, 1), d))
    up = np.cross(d, side)
    for i in range(n):
        q = polar(i * 137.5, math.sqrt(i + 0.4) * 0.98 * r)
        o = np.asarray(c, float) + side * q[0] + up * q[1]
        e = rng.normal(0, 0.04)
        out += st(o - d * (L / 2 + e), o + d * (L / 2 - e), r, i)
    R = math.sqrt(n) * 0.98 * r + r * 0.75
    for u in ties:
        out.append(put(mat_tie or tie(R, 0.07), np.asarray(c, float) + d * L * (u - 0.5), d, up))
    return out


@building('exchange')
def exchange():
    rng = np.random.default_rng(61)
    m = Model('exchange', tris=(26000, 6500, 1900), ground=True)
    base = patch(lambda a: 1.42 + 0.05 * np.sin(a * 5 + 1) + 0.04 * np.sin(a * 9), lambda x, y: 0.08 * smooth((1.46 - np.hypot(x, y)) / 0.5), 'cv_spill', 56, 8, density=0.5)
    m.add(rough(base, 0.045, 3.5, 38, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    # The canopy, creased where it was once levered off, tipped open to -Y+X.
    F, B = polar(-50, 1), polar(130, 1)
    shell_, liner = crown_cap(1.28, rng)
    bend = lambda c: c - np.outer(np.maximum(0, (c @ polar(160, 1)) - 0.42) ** 1.25 * 0.42, (0, 0, 1))
    ding = lambda c: c - np.outer(0.085 * np.exp(-((c - polar(-20, 0.62, 0.5)) ** 2 * (1, 1, 0.2)).sum(1) / 0.045), (0, 0, 1))
    outside = np.arange(len(shell_.co)) < 1 + 9 * 84
    shell_.set(team=lambda c: smooth((np.hypot(c[:, 0], c[:, 1]) - 0.84) / 0.06) * smooth((c[:, 2] - 0.23) / 0.05) * outside)
    up = unit(B * math.sin(math.radians(19)) + (0, 0, math.cos(math.radians(19))))
    X = unit(F - up * (F @ up))
    Y = np.cross(up, X)
    M = np.stack([X, Y, up], 1) @ rot((0, 0, 1), 50)
    seat = B * 0.10 + (0, 0, 0.98)
    for p in (shell_, liner):
        p.co = ding(bend(p.co)) @ M.T + seat
    m.add(shell_, liner)
    rim = lambda az: seat + M @ (np.array([math.cos(math.radians(az)), math.sin(math.radians(az)), 0]) * 1.14 + (0, 0, 0.10))
    tw = twigs(rng, n=3, length=1.2, r=0.055, segs=7, rings=8, stubs=2)
    for az, foot in ((-100, 1.28), (0, 1.28), (75, 1.24), (175, 1.22)):
        q = rim(az)
        m.add(tw(polar(az, foot, -0.03), q + (0, 0, 0.03), 0.055))
        m.add(put(tie(0.066, 0.10, 1.0), q - (0, 0, 0.10) + unit(polar(az, foot) - q) * 0.05, unit(q - polar(az, foot)), (1, 0, 0)))
    stones = [rock(0.24, k, rng, 3, 12, 8, True, (1.2, 1.0, 0.62)) for k in ('cv_granite', 'cv_granite_warm')]
    m.add(put(stones[0], B * 1.12 + (0, 0, 0.12), polar(40, 1)), put(stones[1], B * 1.08 + polar(40, 0.06) + (0, 0, 0.36), polar(75, 1), (0.1, 0.1, 1), 0.85))
    # Goods, sorted into heaps under the open side.
    seeds = [seed(0.17, 0.056, 'cv_seed', 7, 6), seed(0.17, 0.056, 'cv_seed_dark', 7, 6), seed(0.16, 0.060, 'cv_seed', 7, 6)]
    grain = [seed(0.135, 0.056, 'cv_seed_pale', 6, 5, 0.9), seed(0.125, 0.058, 'cv_seed_pale', 6, 5, 0.9), seed(0.13, 0.052, 'cv_seed', 6, 5, 0.9)]
    beads = [ball((0, 0, 0), (0.075, 0.070, 0.066), 'cv_bead', 8, 6).deform(lambda c: c * (1 + fbm(c, 14, 2, k) * 0.16)[:, None]) for k in range(3)]
    m.add(heap(rng, seeds, polar(-92, 0.88, 0.05), 0.36, 0.30, 62, (0.9, 1.25), core='cv_seed', flat=0.7, lod=1))
    m.add(heap(rng, beads, polar(-45, 0.98, 0.05), 0.31, 0.27, 40, (0.65, 1.25), core='cv_bead', lod=1))
    m.add(heap(rng, grain, polar(-2, 0.90, 0.05), 0.33, 0.27, 84, (0.8, 1.2), core='cv_seed_pale', flat=0.4, lod=1))
    # Honey in paper cells, bundles of fibre at the back.
    out, mouths = comb(polar(-62, 0.36, 0.06), [(-1, 0, .22, .2), (0, 0, .26, .2), (1, 0, .22, .2), (-1, 1, .24, .2), (0, 1, .24, .2), (0, -1, .20, .2), (-1, -1, .19, .2)], 0.105)
    m.add(out)
    honey = pool((0, 0, 0), 0.086, 0.012, 9)
    m.add([stand(honey, at - u * 0.03, u) for at, u in mouths])
    st = Stalks(rng, length=0.9, r=0.036, rings=3)
    tb = tie(0.146, 0.06)
    for c, ax in ((polar(162, 0.95, 0.20), polar(80, 1)), (polar(188, 0.86, 0.19), polar(98, 1)), (polar(174, 0.98, 0.44), polar(88, 1, 0.03))):
        m.add(bundle(st, c, ax, 12, 0.85, 0.036, rng, tb))
    # Streamers on the two front poles.
    for az in (-100, 0):
        q = rim(az) + (0, 0, 0.02)
        m.add(tw(q, q + polar(az, 0.05, 0.48), 0.024))
        m.add(pennant(q + polar(az, 0.05, 0.46), 0.66, 0.19, 'silk_paint', polar(az - 65, 1), 0.40))
    pel = [crumb(0.036, 'pellet', rng, 5, 4), crumb(0.030, 'pellet', rng, 5, 4)] + grain[:1]
    m.add(dust(rng, pel, ring_spots(rng, 48, 1.05, 1.48, 0.03, box=1.46)))
    # Instar III: petal awnings either side over nuts and more beads.
    # Instar IV: strung amber along the open rim and a great lump on a stand.
    nut = ball((0, 0, 0), (0.105, 0.098, 0.100), 'nut', 9, 7).deform(lambda c: c * (1 + 0.10 * smooth(c[:, 2] / 0.1))[:, None])
    thin = twigs(rng, n=2, length=0.8, r=0.020, segs=5, rings=6, stubs=1)
    for az, side in ((38, 1), (-138, -1)):
        o = polar(az, 1.13, 0.04)
        for i in range(9):
            q = polar(i * 137.5, 0.075 * math.sqrt(i) + 0.02, 0.09 if i < 6 else 0.19, o)
            m.add(put(nut, q, rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(0.85, 1.1)).set(variant=16))
        d = polar(az, 1)
        for k in (-1, 1):
            e = polar(az + 90, 1) * k
            path = [o + e * 0.02 - d * 0.22 + (0, 0, 0.72), o + e * 0.14 - d * 0.05 + (0, 0, 0.72), o + e * 0.24 + d * 0.12 + (0, 0, 0.64), o + e * 0.30 + d * 0.24 + (0, 0, 0.48)]
            m.add(petal(path, 0.72, rng, cup=-0.15).set(variant=16))
            m.add(thin(o + e * 0.26 + d * 0.14 + (0, 0, -0.06), o + e * 0.22 + d * 0.10 + (0, 0, 0.63)).set(variant=16))
        m.add(thin(o - d * 0.22 + (0, 0, -0.06), o - d * 0.21 + (0, 0, 0.73)).set(variant=16))
    gem = beads[0]
    for k in range(-4, 5):
        q = seat + M @ (polar(-50 + 360 / 21 * k * 0.9, 1.24, 0.03))
        n = 3 + (k % 2)
        m.add(cord([q, q - (0, 0, 0.085 * n)], 0.008).set(variant=32))
        for j in range(n):
            m.add(put(gem, q - (0, 0, 0.06 + 0.085 * j), polar(k * 50 + j * 70, 1), (0, 0, 1), 0.62 - 0.05 * j).set(variant=32))
    at = polar(-70, 1.35, 0.0)
    m.add(put(stones[1], at + (0, 0, 0.10), polar(20, 1), (0, 0, 1), 0.72).set(variant=32))
    lump = ball((0, 0, 0), (0.19, 0.17, 0.20), 'amber', 14, 10).deform(lambda c: c * (1 + fbm(c, 5, 3, 4) * 0.30)[:, None])
    m.add(lump.move(at + (0, 0, 0.34)).set(variant=32))
    m.point('door', F * 1.5)
    return m


# ------------------------------------------------------------------ glow shrine


@channel('cv_shell', 'wax')
def _(g):
    """Garden snail: horn-yellow with chestnut bands down the whorl, chalky where worn."""
    s, _ = g.span()
    t = g.attr('aux')
    u, v = g.uv()
    n, f = g.noise(3.5, 5, 0.6), g.noise(60, 4, 0.7)
    lines = g.noise(1, 5, 0.72, vec=g.vec(v * 26, s * 2.5, n * 2))
    fine = g.noise(1, 3, 0.7, vec=g.vec(v * 120, s * 5, 0.0))
    col = g.ramp(lines * 0.55 + n * 0.45, (0.30, '#a77c48'), (0.52, '#d9bd8b'), (0.74, '#f3e6c8'))
    w = s + (n - 0.5) * 0.035
    for at, wide in ((0.965, 0.030), (0.865, 0.022), (0.765, 0.034), (0.10, 0.045)):
        band = (w - at).abs().step(wide, wide * 0.6) * (lines - 0.28).step(0.0, 0.12)
        col = g.mix(band * 0.85, col, '#5d2f13')
    worn = (g.noise(7, 6, 0.7, seed=4) - 0.60 + t.step(0.5, 0.0) * 0.12).step(0.0, 0.05)
    col = g.mix(worn * 0.8, col, '#efe9da')
    col = g.mix(g.ao(0.14).step(0.2, 0.95).inv() * 0.75, col, '#4a2c14')
    return dict(color=col, rough=0.26 + worn * 0.4 + (fine - 0.5) * 0.15, height=lines * 0.010 + fine * 0.002)


@channel('cv_nacre', 'wax')
def _(g):
    n = g.noise(6, 4, 0.6)
    return dict(color=g.ramp(n, (0.3, '#d9c3a4'), (0.6, '#fbf2df')), rough=0.22, height=n * 0.004)


@channel('cv_glow', 'glow')
def _(g):
    """Light in the throat of the shell: brown shadow at the lip, green-gold deep in."""
    s, t = g.span()
    n = g.noise(6, 4, 0.6)
    return dict(color=g.ramp(t + (n - 0.5) * 0.16, (0.03, '#070503'), (0.22, '#16170a'), (0.42, '#35460f'), (0.66, '#7fa524'), (0.92, '#e6ff9a')), rough=0.5, height=n * 0.01)


@channel('cv_lantern', 'glow')
def _(g):
    """Lantern fungus cap: brightest along the margin and in the gills."""
    s, t = g.span()
    n, r = g.noise(9, 4, 0.6), g.noise(1, 3, 0.6, vec=g.vec(s * 40, t * 2, 0.0))
    k = t.step(0.05, 0.62) * 0.75 + (r - 0.5) * 0.35 + (n - 0.5) * 0.3 + t.step(0.70, 0.75) * 0.25
    return dict(color=g.ramp(k, (0.05, '#1f4210'), (0.40, '#4f8f1c'), (0.72, '#9ad63a'), (0.96, '#e2ff8e')), rough=0.35, height=r * 0.003)


mats.fungus('cv_lantern_stem', '#a9b88a', '#5d6f42', '#dbe7b9')
mats.plain('cv_dew', 'dew', '#dff0ea', rough=0.04, vary=0.1, scale=10, bump=0.0, dark='#b8d4cc')


@channel('cv_bracket', 'fungus')
def _(g):
    """Bracket fungus: velvet arcs spreading from the wall, the pale margin edged with dye."""
    n, f = g.noise(5, 5, 0.65), g.noise(130, 3, 0.7)
    k = g.attr('aux') + (n - 0.5) * 0.16
    band = (k * 30).sin() * 0.5 + 0.5
    col = g.ramp(k + (f - 0.5) * 0.08, (0.05, '#5a4128'), (0.35, '#92704a'), (0.60, '#b8966a'), (0.86, '#dcc69c'), (0.97, '#f6ecd4'))
    col = g.mix(band * 0.38 * k.step(0.95, 0.80), col, '#4d3520')
    team = (k + (f - 0.5) * 0.05).step(0.80, 0.84) * (k + (f - 0.5) * 0.05).step(0.97, 0.93)
    return dict(color=col, rough=0.85, height=band * 0.004 + f * 0.003, team=team * g.attr('team') * 0.92)


def snail(turns, r, growth=2.15, tube_r=0.43, segs=16, per_turn=20, rise=0.62, flat=0.96):
    """Coiled shell: apex up, mouth at +X opening towards +Y, resting on z = 0.
    Returns the shell in pieces, then lip, glowing throat and a dyed sash."""
    n = int(turns * per_turn) + 1
    a = np.linspace(0, turns * TAU, n)
    rad = r * growth ** ((a - a[-1]) / TAU)
    tr = rad * tube_r * (1 + 0.10 * smooth((a - a[-1] + 1.2) / 1.2))
    b = np.linspace(0, TAU, segs, endpoint=False)
    def ring(i, k=1.0, push=0.0):
        th = a[i] - a[-1]
        o, d = v3(math.cos(th), math.sin(th), 0), v3(-math.sin(th), math.cos(th), 0)
        c = o * (rad[i] - tr[i]) + (0, 0, tr[-1] * flat + (rad[-1] - rad[i]) * rise) + d * push
        return c + np.cos(b)[:, None] * o * tr[i] * k - np.sin(b)[:, None] * v3(0, 0, 1) * tr[i] * k * flat
    R = [ring(i) for i in range(n)]
    for q in R:
        q[:, 2] = np.maximum(q[:, 2], 0.0)
    whole = loft(np.array([np.repeat(R[0].mean(0)[None], segs, 0)] + R), 'cv_shell')
    vn = whole.vertex_normals()
    # Cut across the whorl: every piece is a strip as wide as it needs to be. aux runs from apex to lip.
    cuts = [0] + [n - 1 - int(per_turn * k) for k in (2.6, 1.75, 1.1, 0.65, 0.3)] + [n - 1]
    shell_, v0 = [], 0.0
    for i, j in zip(cuts[:-1], cuts[1:]):
        q = loft(np.array(R[i:j + 1]), 'cv_shell', density=0.85)
        q.nrm = vn[1 + i * segs:1 + (j + 1) * segs]
        q.aux[:] = np.repeat(np.linspace(i, j, j + 1 - i) / (n - 1), segs)
        end = max(u[:, 1].max() for u in q.uv)
        q.uv = [u + (0, v0) for u in q.uv]
        v0 += end
        shell_.append(q)
    e = tr[-1]
    lip = loft(np.array([ring(n - 1, 0.99, -0.02), ring(n - 1, 1.075, e * 0.05), ring(n - 1, 1.10, e * 0.10), ring(n - 1, 1.04, e * 0.13), ring(n - 1, 0.93, e * 0.08), ring(n - 1, 0.885, e * 0.02)]), 'cv_nacre')
    # Rings running back into the shell, so the far end is the brightest.
    back = [ring(n - 1, 0.90, e * 0.04)] + [ring(n - 1 - k, 0.90 - 0.012 * k) for k in range(1, 8)]
    back.append(np.repeat(back[-1].mean(0)[None], segs, 0))
    k0, k1 = n - 6, n - 4
    sash = loft(np.array([ring(k0, 1.0, -0.01)] + [ring(k, 1.035 + 0.012 * (k % 2)) for k in range(k0, k1 + 1)] + [ring(k1, 1.0, 0.01)]), 'cv_cloth_paint', density=0.6).set(team=1.0)
    return shell_ + [lip, loft(np.array(back), 'cv_glow', density=0.4).set(aux=0.25), sash]


def bracket(r, rng, thick=0.05, segs=20):
    """Shelf fungus: a D-shaped tier growing towards +X from the origin, top at z = 0."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    w = np.where(np.cos(a) < 0, 1 - 0.52 * np.abs(np.cos(a)), 1) * (1 + 0.05 * np.sin(a * 5 + rng.uniform(0, 6)))
    def arc(q, z):
        return np.stack([np.cos(a) * r * q * w, np.sin(a) * r * q * w, np.full(segs, z)], 1)
    zones = (0.0, 0.35, 0.66, 0.90, 1.0, 1.0, 1.0, 1.0)
    g = [arc(0, 0.0), arc(0.35, -0.004), arc(0.66, 0.0), arc(0.90, 0.006), arc(1.0, -0.010), arc(0.97, -thick * 0.7), arc(0.6, -thick * 1.3), arc(0.25, -thick * 2.6)]
    p = loft(np.array(g), 'cv_bracket').flip()
    back = np.linalg.norm(p.co - (-0.5 * r, 0, 0), axis=1) / (1.5 * r)
    p.aux[:] = np.where(p.co[:, 2] < -0.012, 1.0, back * 0.55 + 0.45 * np.concatenate([[0.0]] + [np.full(segs, k) for k in zones[1:]]))
    return p.set(team=1.0)


def swag(a, b, sag, drop, rng, rows=13, cols=5, mat='cv_cloth_paint', pleats=3.0, depth=0.05):
    """Silk hung along a slack cord from a to b, its hem scalloped."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.linspace(0, 1, rows)
    c = a + (b - a) * t[:, None] - np.outer(4 * sag * t * (1 - t), (0, 0, 1))
    out = unit(np.cross(b - a, (0, 0, 1)))
    ph = rng.uniform(0, 6)
    g = []
    for i in range(rows):
        v = np.linspace(0, 1, cols)
        fall = drop * (0.55 + 0.45 * math.sin(math.pi * t[i])) * (1 + 0.10 * math.sin(t[i] * 23 + ph))
        fold_ = np.sin(t[i] * TAU * pleats + ph) * depth * v ** 0.8
        g.append(c[i] - np.outer(v * fall, (0, 0, 1)) + np.outer(fold_, out))
    p = sheet(np.array(g), mat)
    p.aux[:] = np.tile(np.linspace(0, 1, cols) ** 1.5 * 0.45, rows)
    p.team[:] = np.tile(smooth((np.linspace(0, 1, cols) - 0.05) / 0.12), rows)
    return p


def lanterns(rng, sizes, segs=9):
    """Baked lantern toadstools of the given heights, each [stem, cap]."""
    out = []
    for h in sizes:
        q = mushroom(h, h * 0.30, rng, 'cv_lantern', 'cv_lantern_stem', bend=rng.uniform(0.06, 0.2) * rng.choice((-1, 1)), dome=1.05, segs=segs)
        q[1].set(aux=0.35)
        out.append(q)
    return out


def clump(m, kit, at, up, rng, n, spread=0.10, size=1.0, variant=0, tall=None):
    """A troop of lanterns from one foot, tallest in the middle."""
    up = unit(up)
    side = unit(np.cross(up, (0.3, 1, 0.1)))
    for i in range(n):
        d = rot(up, i * 137.5) @ side
        r = spread * math.sqrt(i / max(n - 1, 1))
        k = kit[min(i, len(kit) - 1)] if tall is None else kit[tall[i % len(tall)]]
        spin = rng.uniform(0, 360)
        s = size * rng.uniform(0.85, 1.1)
        m.add([stand(p, np.asarray(at, float) + d * r - up * 0.01, up + d * (0.10 + 0.9 * r), spin, s).set(variant=variant) for p in k])


@building('glow_shrine')
def glow_shrine():
    rng = np.random.default_rng(71)
    m = Model('glow_shrine', tris=(26000, 6500, 2300), ground=True)
    base = patch(lambda a: 1.42 + 0.05 * np.sin(a * 5 + 2) + 0.04 * np.sin(a * 8), lambda x, y: 0.10 * smooth((1.46 - np.hypot(x, y)) / 0.5), 'cv_spill', 56, 8, density=0.5)
    m.add(rough(base, 0.045, 3.5, 48, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    # Plinth of river stones.
    st = [rock(0.30, k, rng, 3, 12, 8, True, q, density=0.75) for k, q in (('cv_mossy', (1.15, 0.95, 0.72)), ('cv_granite_warm', (1.0, 1.1, 0.68)), ('cv_mossy', (0.95, 1.05, 0.8)))]
    C = v3(-0.06, 0.14, 0)
    for i in range(9):
        az = 40 * i + 12
        m.add(put(st[i % 3], polar(az, 0.72, 0.11, C), polar(az + 90, 1), rng.normal(0, 0.12, 3) + (0, 0, 1), rng.uniform(0.92, 1.12)))
    m.add(rock(0.60, 'cv_mossy_dark', rng, 2, 18, 7, True, (1.3, 1.2, 0.20), density=0.75).move(*(C + (0, 0, 0.29))))
    # The shell lies over towards its spire, so the whole coil is bedded.
    lean = unit(polar(48, 0.34, 1))
    seat = C + polar(-125, 0.05)
    sh = [stand(p, seat, lean, -140) for p in snail(3.7, 1.06)]
    sink = 0.345 - min(p.co[:, 2].min() for p in sh)
    for p in sh:
        p.move(0, 0, sink)
    seat = seat + (0, 0, sink)
    m.add(sh)
    for az, r in ((-20, 0.62), (15, 0.74), (52, 0.80)):        # chocks under the coil
        m.add(put(st[1], polar(az, r, 0.44, C), polar(az + 80, 1), (0, 0, 1), 0.50))
    # Shelves for the hearts: bracket fungi on stones, in an arc before the mouth.
    kinds = [bracket(0.235, rng) for _ in range(2)]
    foot = rock(0.17, 'cv_granite_warm', rng, 3, 10, 7, True, (0.95, 1.05, 1.0))
    arc = ((-122, 1.20, 0.46), (-86, 1.20, 0.36), (-50, 1.28, 0.28), (-14, 1.20, 0.36), (22, 1.20, 0.46))
    for i, (az, r, z) in enumerate(arc):
        q = polar(az, r, 0)
        m.add(put(foot, q + polar(az + 180, 0.05, z * 0.42), polar(az + 90, 1), (0, 0, 1), (0.9, 0.8, z / 0.36)))
        m.add(put(kinds[i % 2], q + polar(az + 180, 0.06, z), polar(az, 1), (0, 0, 1)))
        m.point(f'heart{i}', q + (0, 0, z))
    # Lantern fungus in the gaps, by the mouth and on the shell itself.
    small, big = lanterns(rng, (0.24, 0.19, 0.14)), lanterns(rng, (0.58, 0.44, 0.32))
    for az, r in ((-104, 1.10), (-68, 1.13), (-32, 1.13), (4, 1.10)):
        clump(m, small, polar(az, r, 0.05), (0, 0, 1), rng, 3, 0.07)
    clump(m, big, polar(-158, 1.16, 0.04), polar(-158, 0.12, 1), rng, 4, 0.15)
    clump(m, big, polar(62, 1.18, 0.04), polar(62, 0.10, 1), rng, 4, 0.14, 0.95)
    clump(m, small, polar(150, 1.12, 0.05), (0, 0, 1), rng, 4, 0.12, 1.2)
    q, n = top_of(sh[:-3], -0.62, 0.52)
    clump(m, small, q, n + (0, 0, 1), rng, 4, 0.09, 1.15)
    # Dyed silk drawn round the back from post to post.
    tw = twigs(rng, 'cv_twig_moss', n=2, length=1.6, r=0.045, segs=6, rings=8, stubs=3, density=0.85)
    tops = []
    for az, h, r in ((-172, 1.52, 1.34), (128, 1.72, 1.42), (52, 1.56, 1.38)):
        foot_, top = polar(az, r + 0.03, -0.03), polar(az, r, h)
        tops.append(top - (0, 0, 0.03))
        m.add(tw(foot_, top + (0, 0, 0.05)))
        m.add(put(tie(0.052, 0.09, 1.0, 9), top - (0, 0, 0.05), (0, 0, 1), (1, 0, 0)))
        clump(m, small[1:], top + (0, 0, 0.03), (0, 0, 1), rng, 1, 0.0, 1.1)
    for a, b in ((tops[0], tops[1]), (tops[1], tops[2])):
        m.add(cord([a, (a + b) / 2 - (0, 0, 0.16), b], 0.013), swag(a, b, 0.16, 0.50, rng, 19, 6, pleats=4, depth=0.065))
    # Instar III: taller lanterns, dew strung before the shell. Instar IV: amber and a crown of light.
    tall = lanterns(rng, (0.92, 0.70, 0.50), 10)
    clump(m, tall, polar(-150, 1.20, 0.05), polar(-150, 0.16, 1), rng, 4, 0.20, variant=16)
    clump(m, tall, polar(40, 1.14, 0.05), polar(40, 0.12, 1), rng, 4, 0.18, 0.9, variant=16)
    dew = ball((0, 0, 0), (0.040, 0.040, 0.048), 'cv_dew', 8, 6)
    for a, b, sag in ((tops[0], tops[1], 0.30), (tops[1], tops[2], 0.30)):
        c = (a + b) / 2 - (0, 0, sag)
        m.add(cord([a, c, b], 0.009).set(variant=16))
        for u in np.linspace(0.1, 0.9, 9):
            m.add(dew.copy().move(a + (b - a) * u - (0, 0, 4 * sag * u * (1 - u) + 0.045)).set(variant=16))
    gem = ball((0, 0, 0), (0.075, 0.068, 0.062), 'cv_bead', 9, 7).deform(lambda c: c * (1 + fbm(c, 14, 2, 4) * 0.16)[:, None])
    for i in range(15):
        az = -140 + 190 * i / 14
        q = top_of([p for p in m.parts if p.mat in ('cv_mossy_dark',)], *polar(az, 0.80, 0, C)[:2])
        if q is not None:
            m.add(put(gem, q[0] + (0, 0, 0.03), polar(az * 3, 1), (0, 0, 1), rng.uniform(0.8, 1.25)).set(variant=32))
    whorl = [top_of(sh[:-3], *(C[:2] + polar(az, r)[:2])) for az, r in ((-160, 0.74), (175, 0.74), (150, 0.72), (122, 0.70), (95, 0.68))]
    for q in whorl:
        clump(m, lanterns(rng, (0.30, 0.22), 8) if q is whorl[0] else small, q[0], q[1] * 0.6 + (0, 0, 1), rng, 3, 0.07, 1.25, variant=32)
    pel = [crumb(0.036, 'pellet', rng, 5, 4), crumb(0.045, 'cv_granite', rng, 6, 4), crumb(0.030, 'pellet', rng, 5, 4)]
    m.add(dust(rng, pel, ring_spots(rng, 48, 0.95, 1.48, 0.03, box=1.46)))
    m.point('light', seat + polar(-140, 0.42, 0.60) + polar(-50, 0.25), 3.0)
    m.point('door', polar(-50, 1.6))
    return m


# ------------------------------------------------------------------ scent archive


@channel('cv_poppy', 'fibre')
def _(g):
    """Dry poppy head: straw-grey bloom, darker seams between the ribs, mottled with age."""
    s, t = g.span()
    u, v = g.uv()
    n, f = g.noise(4, 5, 0.62), g.noise(1, 5, 0.7, vec=g.vec(u * 34, v * 7, g.xyz()[2]))
    seam = ((s * 12).fract() - 0.5).abs().step(0.40, 0.50)
    col = g.ramp(n * 0.6 + f * 0.45, (0.32, '#5b4529'), (0.52, '#957548'), (0.76, '#ccb380'))
    col = g.mix((g.noise(2.2, 4, 0.6, seed=9) - 0.48).step(0.0, 0.2) * 0.45, col, '#8a8172')
    col = g.mix(seam * 0.55, col, '#46331c')
    spot = (g.noise(16, 6, 0.75, seed=3) - 0.60).step(0.0, 0.08)
    col = g.mix(spot * 0.55, col, '#4b3822')
    col = g.mix(g.ao(0.12).step(0.2, 0.95).inv() * 0.75, col, '#33240f')
    return dict(color=col, rough=0.66 + (f - 0.5) * 0.25, height=f * 0.007 - seam * 0.006)


@channel('cv_crown', 'fibre')
def _(g):
    """Stigma disc of a poppy head: twelve velvet rays on a thin scalloped roof."""
    s, t = g.span()
    n, f = g.noise(9, 4, 0.6), g.noise(130, 3, 0.7)
    ray = ((s * 12).fract() - 0.5).abs().step(0.24, 0.10) * t.step(0.02, 0.08) * t.step(0.60, 0.50)
    col = g.ramp(n * 0.6 + f * 0.4, (0.32, '#6b5231'), (0.54, '#a5875a'), (0.76, '#d2bd90'))
    col = g.mix(ray * 0.92, col, g.ramp(f, (0.3, '#20130d'), (0.7, '#4c3221')))
    tm = g.attr('team') * (t - 0.30).step(0.0, 0.03) * (n - 0.30 + ray.inv() * 0.1).step(0.0, 0.08)
    return dict(color=g.mix(g.ao(0.08).step(0.2, 0.95).inv() * 0.6, col, '#33240f'), rough=0.8, height=ray * 0.014 + f * 0.002, team=tm * 0.92)


@channel('cv_tablet', 'wax')
def _(g):
    """Wax tablet: comb pressed into it, some cells inked with scent."""
    u, v = g.uv()
    # Two offset lattices make hexagons.
    k = 13.0
    x, y = u * k, v * k / 1.732
    d1 = (((x).fract() - 0.5) * ((x).fract() - 0.5) + ((y).fract() - 0.5) * ((y).fract() - 0.5) * 3.0) ** 0.5
    d2 = (((x + 0.5).fract() - 0.5) * ((x + 0.5).fract() - 0.5) + ((y + 0.5).fract() - 0.5) * ((y + 0.5).fract() - 0.5) * 3.0) ** 0.5
    d = d1.min(d2)
    pit = d.step(0.46, 0.34)
    n, f = g.noise(6, 5, 0.6), g.noise(90, 4, 0.7)
    r1 = g.noise(1, 0, 0.5, vec=g.vec(x.floor() * 5.1, y.floor() * 7.7, 0.3))
    r2 = g.noise(1, 0, 0.5, vec=g.vec((x + 0.5).floor() * 5.1 + 40, (y + 0.5).floor() * 7.7, 0.3))
    near1 = (d2 - d1).step(-0.001, 0.001)
    pick = g.math('ADD', r1 * near1, r2 * near1.inv())
    col = g.ramp(n * 0.7 + f * 0.3, (0.30, '#a06a1c'), (0.52, '#dba23c'), (0.76, '#f6d684'))
    col = g.mix(pit * 0.55, col, '#8a5414')
    col = g.mix(pit * (pick - 0.60).step(0.0, 0.02) * 0.85, col, '#4a2814')
    col = g.mix(pit * (pick - 0.36).step(0.0, -0.02) * 0.9, col, '#f3e4bb')
    return dict(color=g.mix(g.ao(0.06).step(0.2, 0.95).inv() * 0.6, col, '#4b2c0c'), rough=0.38 + (f - 0.5) * 0.2, height=pit * -0.012 + f * 0.002)


def poppy(r, rng, segs=36, squash=1.0, dyed=0.0):
    """Seed head at the origin, stalk downwards: [capsule, crown]. About 1.5 r tall."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    rib = np.abs(np.cos(a * 6)) ** 0.6 - 0.6
    def ring(q, z, k=0.05):
        return np.stack([np.cos(a) * r * q * (1 + rib * k), np.sin(a) * r * q * (1 + rib * k), np.full(segs, z * r * squash)], 1)
    prof = [(0.15, -0.34, 0), (0.17, -0.10, 0), (0.27, -0.05, 0), (0.27, 0.02, 0), (0.20, 0.06, 0), (0.46, 0.13, .06), (0.80, 0.34, .08), (0.98, 0.66, .08), (0.97, 0.96, .08), (0.80, 1.20, .07), (0.62, 1.34, .04), (0.60, 1.44, 0)]
    cap = loft(np.array([ring(*q) for q in prof]), 'cv_poppy', density=0.85)
    lobe = np.abs(np.cos(a * 6)) ** 0.5
    def disc(q, z, k):
        e = 1 + k * (lobe - 0.5)
        return np.stack([np.cos(a) * r * q * e, np.sin(a) * r * q * e, r * squash * (z - 0.5 * k * (lobe - 0.5))], 1)
    crown = loft(np.array([np.zeros((segs, 3)) + (0, 0, 1.56 * r * squash), disc(0.30, 1.555, 0), disc(0.58, 1.52, 0.04), disc(0.80, 1.435, 0.16), disc(0.83, 1.395, 0.17), disc(0.52, 1.42, 0)]), 'cv_crown').flip()
    crown.set(team=dyed)
    k = int(rng.integers(99))
    for p in (cap, crown):
        p.co = p.co + fbm(p.co, 1.1 / r, 2, k)[:, None] * p.co * (0.09, 0.09, 0.0)
    return [cap, crown]


def tablet(w, h, d=0.045, mat='cv_tablet'):
    """Upright wax slab in the YZ plane, standing on z = 0, soft at the corners."""
    n, k = 5, 5
    y, z = np.linspace(-1, 1, n), np.linspace(-1, 1, k)
    Y, Z = np.meshgrid(y, z)
    c = 1 - 0.10 * (Y * Z) ** 4
    g = np.stack([np.full_like(Y, d / 2) * (1 - 0.35 * np.maximum(abs(Y), abs(Z)) ** 6), Y * w / 2 * c, (Z * c + 1) * h / 2], -1)
    front = sheet(g, mat)
    if front.vertex_normals()[:, 0].mean() < 0:
        front.flip()
    back = front.copy()
    back.co = back.co * (-1, 1, 1)
    back.flip()
    # The edge band closes the two faces.
    loop = [(0, j) for j in range(n)] + [(i, n - 1) for i in range(1, k)] + [(k - 1, j) for j in range(n - 2, -1, -1)] + [(i, 0) for i in range(k - 2, 0, -1)]
    e = np.array([g[i, j] for i, j in loop])
    rim = loft(np.array([e, e * (-1, 1, 1)]), 'cv_tablet_edge')
    if ((rim.co - rim.co.mean(0)) * rim.vertex_normals()).sum() < 0:
        rim.flip()
    return [front, back, rim]


mats.plain('cv_tablet_edge', 'wax', '#cf9434', rough=0.45, vary=0.45, scale=20, bump=0.004, dark='#7f4f16')


@building('scent_archive')
def scent_archive():
    rng = np.random.default_rng(83)
    m = Model('scent_archive', tris=(27000, 6500, 1900), ground=True)
    base = patch(lambda a: 1.42 + 0.05 * np.sin(a * 4 + 1) + 0.04 * np.sin(a * 9), lambda x, y: 0.09 * smooth((1.46 - np.hypot(x, y)) / 0.5), 'cv_spill', 56, 8, density=0.5)
    m.add(rough(base, 0.045, 3.5, 58, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    F, R = polar(-50, 1), polar(40, 1)
    # The great poppy head on a mud tower, two more on their stalks.
    big = poppy(0.56, rng, dyed=1.0)
    T = v3(-0.42, 0.44, 0)
    a_ = np.linspace(0, TAU, 30, endpoint=False)
    tower = loft(np.array([np.stack([T[0] + np.cos(a_) * q, T[1] + np.sin(a_) * q, np.full(30, z)], 1)
                           for q, z in ((0.76, -0.03), (0.63, 0.08), (0.54, 0.30), (0.47, 0.58), (0.40, 0.84), (0.33, 1.02), (0.24, 1.12), (0.10, 1.16))]), 'cv_wall_paint', density=0.8)
    tower.set(team=lambda c: smooth((c[:, 2] - 0.74) / 0.04) * smooth((0.96 - c[:, 2]) / 0.04))
    m.add(rough(fold(tower, 2), 0.05, 4, 7, lambda c: smooth(c[:, 2] / 0.08)))
    m.add(porch(T + polar(-98, 0.34, 0.20), polar(-98, 1, 0.16), 0.205, 0.36, 'cv_wall', rng))
    m.point('door', polar(-98, 1.1, 0, T))
    m.add([stand(p, T + (0, 0, 1.22), polar(100, 0.05, 1), 10) for p in big])
    mid = poppy(0.38, rng)
    def stalked(at, foot, k, up, spin, variant=0):
        m.add([stand(p, at, up, spin, k).set(variant=variant) for p in mid])
        a, b = np.asarray(foot, float), np.asarray(at, float) - unit(up) * 0.10
        m.add(rod([a, a + (b - a) * 0.5 + (0.05, 0.04, 0), b], [0.085 * k, 0.062 * k, 0.060 * k], 'cv_stalk_brown', 9, 7).set(variant=variant))
    stalked((0.62, 0.98, 1.38), (0.72, 1.10, -0.03), 1.0, (0.08, 0.0, 1), 40)
    stalked((-1.10, -0.30, 0.95), (-1.17, -0.20, -0.03), 0.84, (-0.05, -0.12, 1), 200)
    # Racks of wax tablets under a dry oak leaf.
    slab = tablet(0.44, 0.40)
    G = v3(0.56, -0.36, 0)
    tw = twigs(rng, n=3, length=1.0, r=0.034, segs=6, rings=7, stubs=2)
    ax = unit(R * 0.62 + F * 0.78 + (0, 0, 0.12))
    for d, z in ((0.34, 0.08), (-0.06, 0.29)):
        o = G + F * d
        for k in (-1, 1):
            m.add(tw(o - R * 0.70 + F * 0.10 * k + (0, 0, z), o + R * 0.70 + F * 0.10 * k + (0, 0, z + 0.01), 0.030))
        for i in range(8):
            q = o + R * (-0.56 + 1.12 * i / 7) + (0, 0, z + 0.01)
            if (i, z < 0.1) not in ((3, True), (6, False)):
                m.add([put(p, q, ax + (0, 0, rng.normal(0, 0.06)) + R * rng.normal(0, 0.05), (0, 0, 1), rng.uniform(0.90, 1.08)) for p in slab])
        for k in (-0.62, 0.62):
            m.add(rock(0.10, 'cv_granite_warm', rng, 3, 8, 6, True).move(*(o + R * k + (0, 0, z * 0.45))) if z > 0.1 else [])
    path = [G + F * a_ + R * b + (0, 0, z) for a_, b, z in ((-0.02, -1.02, 0.96), (-0.10, -0.66, 1.06), (-0.16, -0.20, 1.12), (-0.18, 0.30, 1.10), (-0.14, 0.72, 0.99), (-0.06, 1.00, 0.84))]
    roof = foil(path, 1.40, 'cv_oak', 'oak', 26, 4, cup=-0.18, ripple=0.10, roll=14, rng=rng, sway=0.08)
    m.add(roof)
    for (a, b) in ((0.10, -0.66), (0.12, 0.62), (-0.42, -0.50), (-0.46, 0.44)):
        q = G + F * a + R * b
        hit = top_of([roof], q[0], q[1])
        if hit is not None:
            m.add(tw((q[0] + F[0] * a * 0.15, q[1] + F[1] * a * 0.15, -0.03), hit[0] - (0, 0, 0.012), 0.032))
    # Scent jars along the foot of the tower.
    jar = [pot((0, 0, 0), 0.150, 0.25, 0.080, rng, (0.34, 0.60), 14, fill=None)[0], pot((0, 0, 0), 0.125, 0.29, 0.066, rng, None, 14, fill=None)[0]]
    cap_, bung = cover(0.105, 0.06, rng, segs=14), ball((0, 0, 0), (0.088, 0.088, 0.045), 'cv_tablet_edge', 10, 5)
    for i, (az, r, k, j) in enumerate(((-142, 0.98, 1.0, 0), (-125, 1.10, 0.9, 1), (-160, 0.92, 0.95, 1), (-133, 1.30, 0.8, 0), (-62, 0.88, 0.95, 0), (-68, 1.14, 0.85, 1), (-52, 1.08, 0.75, 0))):
        q, up = polar(az, r, 0.05, T), rng.normal(0, 0.04, 3) + (0, 0, 1)
        if max(abs(q[0]), abs(q[1])) > 1.36:
            continue
        m.add([stand(p, q, up, i * 77, k) for p in jar[j]])
        top = q + unit(up) * (0.25 if j == 0 else 0.29) * k
        m.add(stand(cap_, top, up, i * 50, k) if i % 3 != 1 else stand(bung, top, up, 0, k))
    # Silk from head to head, and what falls to the ground.
    m.add(cord([T + (0.30, 0.30, 1.92), (0.22, 0.86, 1.66), (0.50, 0.94, 1.80)], 0.011))
    m.add(cord([T + (-0.36, -0.36, 1.86), (-0.98, -0.18, 1.38), (-1.06, -0.26, 1.38)], 0.011))
    m.add(pennant(v3(0.62, 0.98, 1.36), 0.72, 0.15, 'silk_paint', polar(25, 1), 0.6, 1.2, 9))
    m.add(pennant(v3(-1.10, -0.30, 0.94), 0.58, 0.13, 'silk_paint', polar(-150, 1), 0.7, 1.2, 9))
    # Instar III: a fourth head and a second shelf of jars. Instar IV: lanterns and dyed crowns.
    stalked((1.10, 0.36, 1.02), (1.20, 0.44, -0.03), 0.80, (0.12, 0.03, 1), 120, 16)
    for i in range(5):
        q = polar(118 + 24 * i, 1.0, 0.05, T)
        if max(abs(q[0]), abs(q[1])) < 1.40:
            m.add([stand(p, q, (0, 0, 1), i * 77, 0.95).set(variant=16) for p in jar[i % 2]])
            m.add(stand(cap_, q + (0, 0, 0.24 if i % 2 == 0 else 0.275), (0, 0, 1), i * 50, 0.95).set(variant=16))
    kit = lanterns(rng, (0.34, 0.26, 0.19), 8)
    for az in (-140, -10, 100, 215):
        q = T + polar(az, 0.30, 1.22 + 1.42 * 0.56)
        clump(m, kit, q, polar(az, 0.3, 1), rng, 3, 0.06, 0.9, variant=32)
    # One troop always glows beside the tablets, to read by.
    for q, bit in ((G + R * 0.74 + F * 0.40, 0), (G - R * 0.78 + F * 0.36, 32)):
        clump(m, kit, q + (0, 0, 0.05), (0, 0, 1), rng, 4, 0.10, 1.2, variant=bit)
        if not bit:
            m.point('light', q + F * 0.05 + (0, 0, 0.42), 1.6)
    pel = [crumb(0.036, 'pellet', rng, 5, 4), crumb(0.030, 'pellet', rng, 5, 4), seed(0.05, 0.026, 'cv_seed_dark', 5, 4, 1.0)]
    m.add(dust(rng, pel, ring_spots(rng, 56, 0.95, 1.48, 0.03, box=1.46)))
    return m


# ------------------------------------------------------------------ great mound


@channel('cv_thatch', 'fibre')
def _(g):
    """Heaped pine needles over soil: nine crossing layers of single needles,
    projected from above and from the sides so that none are smeared."""
    x, y, z = g.xyz()
    nx, ny, nz = g.normal()
    n, f = g.noise(1.7, 5, 0.62), g.noise(130, 3, 0.7)
    pel = g.cells(17, 'SMOOTH_F1', smooth=0.25).step(0.62, 0.08)
    col = g.ramp(g.cells(17, out='Color') * 0.4 + n * 0.45 + f * 0.25, (0.26, '#1f130a'), (0.54, '#543a21'), (0.86, '#86643f'))
    col = g.mix(pel.inv() * 0.6, col, '#1a1009')
    h = pel * 0.016
    sides = ((x, y, nz.abs() * 1.15), (y, z * 1.02, nx.abs()), (x, z * 1.02, ny.abs()))
    angles = (17, 74, 128, 158, 41, 97, 63, 5, 143)
    for i, deg in enumerate(angles):
        a, b, face = sides[i % 3]
        c, d = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        L, W = 1.25 + 0.22 * (i % 4), 19 + 2.3 * (i % 5)
        bow = g.noise(2.0, 2, 0.5, seed=i) * 0.030
        p = g.vec((a * c + b * d) * L + i * 3.3, (b * c - a * d + bow) * W, i * 7.1)
        dist, r = g.cells(1.0, vec=p), g.cells(1.0, out='Color', vec=p)
        cover = 0.42 + 0.52 * (i // 3) / 2
        on = dist.step(0.47, 0.40) * (r - 1 + cover).step(0.0, 0.02) * face.step(0.40, 0.55) * (z + n * 0.5).step(0.18, 0.62)
        body_ = dist.step(0.47, 0.05)
        q = (r * 7.3).fract()
        tone = g.ramp(q, (0.05, '#4a2814'), (0.28, '#8a4e25'), (0.50, '#b3783d'), (0.70, '#987d58'), (0.86, '#d3a761'), (1.0, '#efcf88'))
        col = g.mix(on, col, g.mix(body_, '#24150b', tone))
        h = h * on.inv() + on * (0.010 + 0.0035 * i + body_ * 0.015)
    col = g.mix(g.ao(0.10).step(0.1, 0.8).inv() * 0.40, col, '#2a1a0e')
    col = g.tint(col, val=1.35)     # so the hill keeps its tone when the loose needles drop out
    moss = (nz * 0.3 + g.noise(2.4, 6, 0.7, seed=5) * 1.6 - 1.18 - z * 0.16).step(0.0, 0.10)
    m2 = g.noise(80, 4, 0.75, seed=6)
    col = g.mix(moss * 0.9, col, g.ramp(m2, (0.30, '#1a2209'), (0.52, '#44571c'), (0.76, '#86943f')))
    return dict(color=col, rough=0.86 + (f - 0.5) * 0.2, height=h * moss.inv() + moss * (0.02 + m2 * 0.02))


for _n, _c in (('red', ('#8f562b', '#4a2813', '#c98b50')), ('straw', ('#c6a263', '#7d6030', '#edd69c')), ('grey', ('#928069', '#514435', '#c0b196')), ('dark', ('#5c3d27', '#2b1a0f', '#8b6643'))):
    grained('cv_needle_' + _n, *_c, across=90, along=2.5, depth=0.0015, rough=0.55, blots=0.5, grime=0.3)


@channel('cv_thorn', 'fibre')
def _(g):
    """Rose thorn: red-brown horn paling to the point."""
    s, t = g.span()
    u, v = g.uv()
    fib = g.noise(1, 4, 0.65, vec=g.vec(u * 40, v * 5, g.xyz()[0]))
    n = g.noise(6, 4, 0.6)
    k = t + (fib - 0.5) * 0.25
    col = g.ramp(k, (0.05, '#2e130b'), (0.30, '#74331d'), (0.62, '#a85a35'), (0.84, '#d9ab7c'), (0.98, '#f3e2c4'))
    col = g.mix((n - 0.52).step(0.0, 0.12) * 0.4, col, '#4a2213')
    return dict(color=g.mix(g.ao(0.10).step(0.2, 0.95).inv() * 0.6, col, '#1d0c06'), rough=0.34 + (fib - 0.5) * 0.25, height=fib * 0.005)


def needle(L, r, mat, rng, bend=0.05, pair=False):
    """Pine needle centred on the origin along X; a pair shares one sheath."""
    def one(yaw):
        t = np.array([0.0, 0.5, 1.0])
        p = np.stack([(t - 0.5) * L, np.sin(t * math.pi) * L * bend, 0 * t], 1)
        a = np.arange(3) * TAU / 3 + 0.5
        g = [p[i] + r * k * np.stack([0 * a, np.cos(a), np.sin(a)], 1) for i, k in enumerate((0.8, 1.0, 0.0))]
        return loft(np.array(g), mat).turn((0, 0, 1), yaw, (-L / 2, 0, 0))
    return fuse(one(-5), one(6)) if pair else one(0)


def strew(surface, kit, count, rng, flow=(0, 0, -1), spread=45, lift=0.006, tilt=(3, 6), size=(0.75, 1.25), keep=None, **at):
    """Litter lying on a surface, heading more or less along `flow` (downhill)."""
    P, N, _ = surface.sample(count, rng, keep)
    out = []
    for i, (p, n) in enumerate(zip(P, N)):
        d = np.asarray(flow, float) - n * (n @ np.asarray(flow, float))
        d = unit(d) if np.linalg.norm(d) > 0.05 else unit(np.cross(n, rng.normal(0, 1, 3)))
        d = rot(n, rng.normal(0, spread) + 180 * rng.integers(2)) @ d
        d = unit(d + n * math.tan(math.radians(rng.normal(*tilt))))
        k = rng.uniform(*size)
        out.append(put(kit[int(rng.integers(len(kit)))], p + n * lift, d, n, (k, 1, 1)).set(**at))
    return out


def thorn(L, r, hook=0.25, mat='cv_thorn', segs=8, rings=7, flat=0.72):
    """Hooked thorn standing on the origin along +Z, its point leaning to +X."""
    t = np.linspace(0, 1, rings)
    c = np.stack([hook * L * t ** 2, 0 * t, L * t * (1 - 0.06 * t)], 1)
    rad = r * (1 - t) ** 0.78 * (1 + 0.55 * np.exp(-t * 9))
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = [c[i] + rad[i] * np.stack([np.cos(a), np.sin(a) * flat, -np.cos(a) * hook * t[i]], 1) for i in range(rings)]
    return loft(np.array(g), mat)


@channel('cv_dyed', 'earth')
def _(g):
    """A soil ball rolled in pigment, rubbed bare on its high spots."""
    n, f = g.noise(16, 5, 0.65), g.noise(110, 4, 0.7)
    col = g.ramp(n * 0.6 + f * 0.4, (0.3, '#4a3018'), (0.55, '#84623c'), (0.8, '#b8956a'))
    worn = (n + (f - 0.5) * 0.4 - 0.30).step(0.0, 0.06)
    return dict(color=g.mix(g.ao(0.08).step(0.2, 0.95).inv() * 0.6, col, '#24150b'), rough=0.85, height=n * 0.010 + f * 0.004, team=worn * g.attr('team') * 0.94)


def bore(part, inside):
    """Remove the faces whose centre satisfies inside(centres): a hole for a door."""
    c = np.array([part.co[list(f)].mean(0) for f in part.faces])
    keep = ~inside(c)
    part.faces = [f for f, k in zip(part.faces, keep) if k]
    part.uv = [u for u, k in zip(part.uv, keep) if k]
    return part


def plant(part, at, up, x, s=1.0):
    """A copy of an upright part, +Z exactly along `up` and +X turned towards `x`."""
    up, x = unit(up), np.asarray(x, float)
    return put(part, at, x - up * (x @ up), up, s)


class Mound:
    """The analytic great mound: a dome with four earth roots towards the
    corners of its footprint. Gives the radius at (azimuth, height)."""
    prof = np.array([(1.92, -0.03), (1.84, 0.07), (1.76, 0.32), (1.65, 0.64), (1.49, 0.98), (1.28, 1.30), (1.04, 1.58), (0.80, 1.80), (0.61, 1.93), (0.50, 1.97)])
    crater = np.array([(0.41, 1.92), (0.27, 1.76), (0.0, 1.68)])
    roots = ((-50, 0.10, 17), (138, 0.13, 22), (40, 0.11, 16), (-136, 0.09, 15))
    top = 1.97

    def r(self, az, z):
        az, z = np.asarray(az, float), np.asarray(z, float)
        a = np.radians(az)
        k = 0.965 + 0.028 * np.cos(a - 2.3) + 0.018 * np.cos(3 * a + 0.9) + 0.012 * np.cos(5 * a + 2.0) * smooth((1.7 - z) / 0.5)
        for at, amp, w in self.roots:
            d = (az - at + 180) % 360 - 180
            k = k + amp * np.exp(-(d / w) ** 2) * smooth((1.30 - z) / 1.15)
        q = np.interp(z, self.prof[:, 1], self.prof[:, 0]) * k
        return np.minimum(q, 1.91 / np.maximum(np.abs(np.cos(a)), np.abs(np.sin(a))))

    def at(self, az, z, out=0.0):
        """Point on the flank and its outward normal."""
        lo, hi = max(z - 0.05, -0.03), min(z + 0.05, self.top)
        slope = float(self.r(az, hi) - self.r(az, lo)) / (hi - lo)
        n = unit(polar(az, 1, -slope))
        return polar(az, float(self.r(az, z)), z) + n * out, n

    def mesh(self, segs=84, rings=26):
        az = np.linspace(0, 360, segs, endpoint=False)
        s_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(self.prof, axis=0), axis=1))])
        zs = curve(s_, self.prof[:, 1], np.linspace(0, s_[-1], rings))
        ring = lambda q, z: np.stack([np.cos(np.radians(az)) * q, np.sin(np.radians(az)) * q, np.full(segs, z)], 1)
        g = [ring(self.r(az, z), z) for z in zs] + [ring(q, z) for q, z in self.crater]
        p = fold(loft(np.array(g), 'cv_thatch'), 3)
        return rough(p, 0.07, 2.4, 21, lambda c: smooth((c[:, 2] + 0.03) / 0.10))


def chimney(at, h, r, rng, up=(0, 0, 1), mat='cv_wall'):
    """Mud vent with a dark throat, rolled lip; returns the parts and its mouth."""
    a = np.linspace(0, TAU, 14, endpoint=False)
    ring = lambda q, z: np.stack([np.cos(a) * q, np.sin(a) * q, np.full(14, z)], 1)
    body_ = loft(np.array([ring(r * 1.75, -0.10), ring(r * 1.40, h * 0.25), ring(r * 1.12, h * 0.6), ring(r * 1.06, h * 0.86), ring(r * 1.20, h * 0.96), ring(r * 1.02, h), ring(r * 0.78, h * 0.93)]), mat)
    hole = loft(np.array([ring(r * 0.80, h * 0.94), ring(r * 0.62, h * 0.55), np.zeros((14, 3)) + (0, 0, h * 0.5)]), 'cv_void', density=0.4)
    rough(body_, r * 0.16, 1.2 / r, int(rng.integers(99)))
    return [stand(p, at, up) for p in (body_, hole)], np.asarray(at, float) + unit(up) * h


@building('great_mound')
def great_mound():
    rng = np.random.default_rng(97)
    m = Model('great_mound', tris=(39000, 7500, 2100), size=2048, ground=True)
    M = Mound()
    apron = patch(lambda a: 1.98 / np.maximum(np.maximum(np.abs(np.cos(a)), np.abs(np.sin(a))), 0.86) - 0.03 + 0.04 * np.sin(a * 5 + 2) + 0.03 * np.sin(a * 11),
                  lambda x, y: 0.09 * smooth((2.10 - np.hypot(x, y)) / 0.35), 'cv_spill', 72, 5, ease=0.35, density=0.45)
    m.add(rough(apron, 0.05, 3.5, 68, lambda c: smooth((c[:, 2] + 0.02) / 0.05)))
    hill = m.add(M.mesh())
    F, R = polar(-50, 1), polar(40, 1)              # out of the gate; to its right as the player sees it

    # --- spiral ramp: from the ground left of the gate, over it, round the back to the crown
    N = 64
    t = np.linspace(0, 1, N)
    az = -146 + 416 * t
    zz = curve([0, 0.06, 0.14, 0.23, 0.45, 0.70, 0.92, 1.0], [-0.02, 0.22, 0.60, 0.98, 1.34, 1.64, 1.85, 1.90], t)
    foot = lambda u, d=0.0, e=0.0: polar(np.interp(u, t, az), float(M.r(np.interp(u, t, az), np.interp(u, t, zz))) + d * (1 - 0.25 * u) - 0.30 * smooth((u - 0.95) / 0.05), np.interp(u, t, zz) + e)
    g = []
    for a, z, u in zip(az, zz, t):
        k = float(smooth(u / 0.07))
        row = [foot(u, d, e * k) for d, e in ((-0.26, 0.17), (-0.17, 0.03), (-0.02, -0.004), (0.10, 0.002), (0.165, 0.045), (0.215, 0.030), (0.240, -0.05))]
        for dz, d in ((0.15, 0.05), (0.32, -0.10)):
            q = max(z - dz, -0.05)
            row.append(polar(a, float(M.r(a, q)) + d - 0.30 * float(smooth((u - 0.95) / 0.05)), q))
        g.append(row)
    ramp = fold(loft(np.array(g), 'cv_ramp', closed=False), 4)
    if ramp.vertex_normals()[:, 2].mean() < 0:
        ramp.flip()
    m.add(rough(ramp, 0.022, 6, 5))
    ball_ = [crumb(0.046, 'cv_spill', rng, 5, 3) for _ in range(3)] + [crumb(0.042, 'cv_granite', rng, 5, 3)]
    for i in range(92):
        u = 0.045 + 0.93 * i / 91 + rng.normal(0, 0.002)
        m.add(put(ball_[int(rng.integers(4))], foot(u, 0.180 + rng.normal(0, 0.014), 0.048), rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(0.6, 1.2)).set(lod=1))

    # --- thatch: loose needles and twigs all the way up
    kit = [needle(L, 0.017, 'cv_needle_' + k, rng, b, two) for L, k, b, two in (
        (0.62, 'red', 0.05, True), (0.70, 'straw', 0.03, True), (0.55, 'red', 0.02, False), (0.75, 'dark', 0.05, False), (0.60, 'straw', 0.06, False), (0.66, 'grey', 0.03, False), (0.50, 'red', 0.08, True))]
    def clear(c, n):
        a = (np.degrees(np.arctan2(c[:, 1], c[:, 0])) + 146) % 360
        on = np.zeros(len(c), bool)
        for turn in (0, 360):
            d = c[:, 2] - np.interp((a + turn) / 416, t, zz)
            on |= ((a + turn) < 412) & (d > -0.24) & (d < 0.13)
        return (c[:, 2] > 0.16) & ~on & ~((np.abs(c @ R) < 0.42) & (c @ F > 1.2) & (c[:, 2] < 0.80))
    m.add(strew(hill, kit, 560, rng, spread=52, lift=0.012, tilt=(4, 6), keep=clear, lod=0))
    tw = twigs(rng, 'cv_twig', 3, 0.7, 0.026, segs=5, rings=5, stubs=1)
    dk = twigs(rng, 'cv_twig_dark', 2, 0.7, 0.026, segs=5, rings=5, stubs=1)
    m.add(strew(hill, tw.bases + dk.bases, 64, rng, spread=40, lift=0.02, tilt=(5, 6), size=(0.6, 1.3), keep=clear, lod=1))
    scraps = [foil([(-0.13, 0, 0), (0, 0, 0.03), (0.13, 0, 0)], 0.55, k, 'beech', 5, 1, cup=0.3, rng=rng, tatter=0.3) for k in ('cv_oak', 'cv_oak', 'cv_awning')]
    m.add(strew(hill, scraps, 22, rng, spread=60, lift=0.03, tilt=(6, 8), keep=clear, lod=1))

    # --- main gate
    m.add(porch(F * 1.40 + (0, 0, 0.25), F + (0, 0, 0.20), 0.275, 0.60, 'cv_wall', rng, lip=0.10, segs=20, tall=1.12))
    big = Sticks([crooked(1.0, 0.055, 'cv_twig', rng, segs=8, rings=8, wander=0.03, taper=0.8, stubs=1) for _ in range(3)], 1.0, 0.055)
    for k in (-1, 1):
        m.add(big(F * 2.13 + R * 0.47 * k + (0, 0, -0.04), F * 1.80 + R * 0.38 * k + (0, 0, 0.92), 0.062))
        # Buttress logs leaning on the flank.
        for d, z, r in ((17, 0.98, 0.052), (25, 0.84, 0.046), (34, 0.92, 0.055)):
            q, n = M.at(-50 + d * k, z, 0.05)
            g0 = polar(-50 + d * k * 0.96, float(M.r(-50 + d * k, 0.05)) + 0.13, -0.04)
            m.add(big(g0, q + unit(q - g0) * 0.10, r))
    m.add(big(F * 1.92 - R * 0.60 + (0, 0, 0.77), F * 1.92 + R * 0.60 + (0, 0, 0.79), 0.060))
    m.add(big(F * 1.80 + R * 0.50 + (0, 0, 0.90), F * 1.80 - R * 0.52 + (0, 0, 0.89), 0.048))
    for k in (-1, 1):
        m.add(put(tie(0.070, 0.13, 1.0, 10), F * 1.905 + R * 0.405 * k + (0, 0, 0.78), R + F * 0.25 * k, (0, 0, 1)))
    bore(hill, lambda c: (np.abs(c @ R) < 0.27) & (c @ F > 1.2) & (c[:, 2] < 0.60))
    # A thick eave of sticks fanned over the lintel, needles on top.
    for i in range(23):
        q = -1 + 2 * i / 22
        a = F * 1.50 + R * 0.34 * q + (0, 0, 1.00 + 0.04 * (i % 2) + 0.05 * (1 - q * q))
        b = F * (2.13 + rng.normal(0, 0.035) - 0.10 * q * q) + R * 0.62 * q + (0, 0, 0.77 + 0.03 * (i % 2) + 0.03 * (1 - q * q))
        m.add((tw if i % 3 else dk)(a, b, rng.uniform(0.022, 0.032)))
    for i in range(26):
        q = rng.uniform(-1, 1)
        m.add(put(kit[i % 7], F * rng.uniform(1.72, 2.02) + R * 0.50 * q + (0, 0, 0.935 + rng.uniform(0, 0.03)), F + R * (q * 0.5 + rng.normal(0, 0.25)) + (0, 0, -0.34), (0, 0, 1), (rng.uniform(0.7, 1.0), 1.1, 1.1)).set(lod=0))
    # Dyed pellets round the arch.
    dye = [crumb(0.050, 'cv_dyed', rng, 7, 5).set(team=1.0) for _ in range(2)]
    for i, a in enumerate(np.linspace(-32, 212, 15)):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        m.add(put(dye[i % 2], F * (2.035 - 0.07 * sa) + R * 0.335 * ca + (0, 0, 0.345 + 0.355 * sa), rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(0.95, 1.2)))
    # Thorn tusks, sill stones, hanging banners.
    tusk = thorn(1.0, 0.100, 0.42, segs=10, rings=10)
    for k in (-1, 1):
        m.add(plant(tusk, F * 2.13 + R * 0.56 * k + (0, 0, -0.03), F * 0.16 + R * 0.10 * k + (0, 0, 1), -R * k + F * 0.35, 1.0 if k > 0 else 0.95))
        pole = F * 1.89 + R * 0.87 * k
        top = pole + (0, 0, 1.52)
        m.add(tw(pole + (0, 0, 0.0), top + (0, 0, 0.10), 0.034), tw(top - R * 0.23 + (0, 0, -0.03), top + R * 0.23 + (0, 0, 0.0), 0.020))
        m.add(swag(top - R * 0.19 + F * 0.03 + (0, 0, -0.05), top + R * 0.19 + F * 0.03 + (0, 0, -0.03), 0.01, 0.74, rng, 9, 7, pleats=2, depth=0.035))
        m.add(put(tie(0.042, 0.06, 1.0, 8), top - (0, 0, 0.02), (0, 0, 1), (1, 0, 0)))
    st = [rock(0.17, k, rng, 3, 10, 7, True, (1.15, 0.9, 0.40)) for k in ('cv_granite_warm', 'cv_mossy')]
    for i, (f, r) in enumerate(((2.15, -0.13), (2.17, 0.17), (2.37, 0.03))):
        m.add(put(st[i % 2], F * f + R * r + (0, 0, 0.0), polar(40 + 50 * i, 1), (0, 0, 1), 0.95 - 0.1 * (i == 2)))
    m.point('door', F * 2.35)

    # --- side doors, on the ground and on the ramp, each under a dyed petal hood
    hood = [petal([(0, 0, 0), (0.13, 0, 0.055), (0.27, 0, 0.035), (0.38, 0, -0.05)], 0.62, rng, rows=9), petal([(0, 0, 0), (0.12, 0.02, 0.06), (0.25, 0.03, 0.03), (0.34, 0.02, -0.06)], 0.62, rng, rows=9)]
    def opening(a, z, r):
        q, _ = M.at(a, z + r)
        o, s_ = polar(a, 1), polar(a + 90, 1)
        bore(hill, lambda c: (np.linalg.norm((c - q) @ np.stack([s_, v3(0, 0, 1)], 1), axis=1) < r * 1.05) & (c @ o > 0))
        m.add(porch(q - o * 0.16 + (0, 0, 0.0), o + (0, 0, 0.10), r, 0.32, 'cv_wall', rng, lip=0.06, segs=14, floor=z))
        for j, k in enumerate((-1, 0, 1)):
            m.add(put(hood[j % 2], q + o * 0.01 + s_ * k * r * 0.62 + (0, 0, r * (1.22 - 0.30 * abs(k))), o + s_ * k * 0.62 + (0, 0, 0.10), (0, 0, 1) + s_ * k * 0.5, 1.0 if k == 0 else 0.86))
    for a in (14, 97, 182):
        opening(a, 0.03, 0.185)
        m.point('door', polar(a, 2.05))
    for u in (0.135, 0.36, 0.60):
        opening(float(np.interp(u, t, az)), float(np.interp(u, t, zz)) + 0.02, 0.140)

    # --- crown: rose thorns round three breathing vents, the great banner behind
    horn = [thorn(0.72, 0.072, 0.30), thorn(0.60, 0.066, 0.42)]
    for i in range(12):
        a = 30 * i + rng.normal(0, 4)
        o = polar(a, 1)
        m.add(plant(horn[i % 2], o * 0.50 + (0, 0, 1.90 + rng.normal(0, 0.01)), o * rng.uniform(0.35, 0.55) + (0, 0, 1), o, rng.uniform(0.85, 1.15)))
    for a, r, h, w, v in ((-55, 0.17, 0.50, 0.105, 1.0), (75, 0.20, 0.42, 0.085, 0.8), (190, 0.20, 0.36, 0.075, 0.7)):
        ps, mouth = chimney(polar(a, r, 1.70), h, w, rng, polar(a, 0.12, 1))
        m.add(ps)
        m.point('spore', mouth, round(v * 0.28, 2))        # the game scatters specks this wide
    mast = polar(130, 0.36, 1.72)
    m.add(tw(mast, mast + (0.02, -0.02, 1.40), 0.036))
    m.add(pennant(mast + (0.02, -0.02, 1.36), 1.15, 0.30, 'cv_cloth_paint', polar(28, 1), 0.22, 1.1, 14))
    m.add(put(tie(0.044, 0.07, 1.0, 8), mast + (0.02, -0.02, 1.24), (0, 0, 1), (1, 0, 0)))
    for a, z, h, d in ((152, 0.92, 0.85, 80), (62, 0.86, 0.80, 25), (-128, 0.98, 0.80, 215), (-152, 0.14, 1.05, 250)):
        q, n = M.at(a, z, -0.05)
        b = q + unit(n * 0.35 + (0, 0, 1)) * h
        m.add(tw(q, b, 0.026), pennant(b - (0, 0, 0.03), 0.62, 0.17, 'silk_paint', polar(d, 1), 0.35, 1.1, 9))

    # --- what the mound grew over: roots, stones, a sunken oak leaf
    for a0, a1, z0, z1, r in ((172, 118, 0.02, 0.92, 0.085), (66, 26, 0.02, 0.62, 0.070)):
        path = [M.at(a0 + (a1 - a0) * u, z0 + (z1 - z0) * u ** 1.4, 0.03 if 0.05 < u < 0.9 else -0.08)[0] for u in np.linspace(0, 1, 7)]
        m.add(tube(path, [r * 1.2, r, r * 0.8, r * 0.72, r * 0.4], 'cv_root', 8, 18).deform(lambda c: c + fbm(c, 7, 2, 5)[:, None] * 0.022))
    lf = [M.at(-6 + 1.5 * u, 0.12 + 0.78 * u, 0.045 - 0.10 * (u > 0.95))[0] for u in np.linspace(0, 1, 6)]
    m.add(foil(lf, 1.05, 'cv_oak', 'oak', 20, 3, cup=0.12, ripple=0.10, rng=rng))
    bl = [rock(0.20, k, rng, 3, 10, 7, True, (1.1, 0.95, 0.75)) for k in ('cv_mossy', 'cv_granite_warm', 'cv_mossy')]
    for i, a in enumerate((-88, -112, -8, 30, 58, 78, 116, 146, 164, 204)):
        m.add(put(bl[i % 3], polar(a, float(M.r(a, 0.05)) + 0.02, 0.03), polar(a + 70 * i, 1), (0, 0, 1), rng.uniform(0.55, 1.15)))
    spots = []
    while len(spots) < 64:
        a = rng.uniform(0, 360)
        q = polar(a, float(M.r(a, 0.02)) + 0.02 + 0.40 * rng.random() ** 1.6, 0.03)
        if max(abs(q[0]), abs(q[1])) < 2.0 and not (abs(q @ R) < 0.34 and q @ F > 0):
            spots.append((q, v3(0, 0, 1)))
    m.add([p.set(lod=1) for p in dust(rng, ball_, spots, (0.5, 1.3))])

    # --- instar III: a palisade of thorns, amber on the arch, lanterns by the gate, more silk
    stake = thorn(0.56, 0.060, 0.30, segs=6, rings=6)
    for a in (-160, -150, -140, -130, -120, -110, -100, -92, -8, 0, 30, 38, 46, 54, 62, 70):
        q = polar(a, min(float(M.r(a, 0.03)) + 0.16, 1.93 / max(abs(math.cos(math.radians(a))), abs(math.sin(math.radians(a))))), 0)
        m.add(plant(stake, q, polar(a, 0.45 + rng.normal(0, 0.06), 1), polar(a, 1), rng.uniform(0.8, 1.15)).set(variant=16))
    gem = ball((0, 0, 0), (0.075, 0.068, 0.062), 'cv_bead', 9, 7).deform(lambda c: c * (1 + fbm(c, 14, 2, 4) * 0.16)[:, None])
    for i, q in enumerate(np.linspace(-0.56, 0.56, 7)):
        m.add(put(gem, F * 1.985 + R * q + (0, 0, 0.785 - 0.02 * (i % 2)), polar(70 * i, 1), (0, 0, 1), 1.0 - 0.3 * abs(q)).set(variant=16))
    for a, z, h, d in ((-20, 1.32, 0.80, 15), (-82, 1.36, 0.80, -140)):
        q, n = M.at(a, z, -0.05)
        b = q + unit(n * 0.35 + (0, 0, 1)) * h
        m.add(tw(q, b, 0.026).set(variant=16), pennant(b - (0, 0, 0.03), 0.62, 0.17, 'silk_paint', polar(d, 1), 0.35, 1.1, 9).set(variant=16))
    lamps = lanterns(rng, (0.40, 0.30, 0.21), 8)
    for k in (-1, 1):
        clump(m, lamps, F * 2.02 + R * 0.80 * k + (0, 0, 0.03), F * 0.3 + (0, 0, 1), rng, 4, 0.11, 1.0, 16)
    # --- instar IV: a flower of dyed petals under the crown, the amber lamp over the gate, lights up the ramp
    leaf_ = petal([(0, 0, 0), (0.20, 0, 0.02), (0.42, 0, -0.07), (0.62, 0, -0.26)], 0.95, rng, rows=10)
    for i in range(9):
        a = 40 * i + 12
        m.add(put(leaf_, polar(a, 0.50, 2.01), polar(a, 1), (0, 0, 1), rng.uniform(0.92, 1.06)).set(variant=32))
    seat = F * 1.66 + (0, 0, 1.10)
    m.add(ball((0, 0, 0), (0.20, 0.18, 0.22), 'amber', 14, 10).deform(lambda c: c * (1 + fbm(c, 5, 3, 4) * 0.26)[:, None]).move(seat + (0, 0, 0.20)).set(variant=32))
    claw = thorn(0.44, 0.046, 0.30, segs=6, rings=6)
    for i in range(5):
        a = -50 + 72 * i + 36
        m.add(plant(claw, seat + polar(a, 0.235, -0.04), polar(a, 0.12, 1), polar(a + 180, 1)).set(variant=32))
    for u in (0.10, 0.20, 0.31, 0.42, 0.53, 0.66, 0.78):
        clump(m, lamps[1:], foot(u, 0.17, 0.03), (0, 0, 1), rng, 2, 0.05, 0.85, 32)
    for a in (-100, 20, 150):
        q = polar(a, 0.44, 1.80)
        m.add(tw(q, q + (0, 0, 1.02), 0.028).set(variant=32), pennant(q + (0, 0, 0.99), 0.72, 0.20, 'silk_paint', polar(a + 8, 1), 0.30, 1.1, 9).set(variant=32))
    return m


# ------------------------------------------------------------------ scaffolding


@channel('cv_web', 'wing')
def _(g):
    """Spun corner web: spokes and scalloped threads; the team channel is opacity."""
    s, t = g.span()
    q = (s * 5).fract()
    spoke = (0.5 - (q - 0.5).abs()) * t
    ring = ((t + (q - 0.5) * (q - 0.5) * -0.16 + g.noise(5, 2, 0.5) * 0.05) * 9).fract()
    line = spoke.step(0.050, 0.022).max((0.5 - (ring - 0.5).abs()).step(0.13, 0.05)) * t.step(0.0, 0.1)
    return dict(color='#eef0ea', rough=0.4, height=line * 0.002, team=line * 0.85)


def web(c, a, b, belly=0.05):
    """Silk spun across the corner at c between two arms ending in a and b."""
    c, a, b = (np.asarray(q, float) for q in (c, a, b))
    n = unit(np.cross(a - c, b - c))
    g = []
    for r in np.linspace(0, 1, 5):
        g.append([c + ((a - c) * math.cos(h) + (b - c) * math.sin(h)) * r * (0.80 + 0.20 * abs(math.cos(2 * h))) + n * belly * math.sin(r * math.pi) for h in np.linspace(0, math.pi / 2, 6)])
    return sheet(np.array(g), 'cv_web', density=0.8, lod=1)


def scaffold(n, H, tris):
    """Twigs lashed with silk round an open n x n site, H tall."""
    rng = np.random.default_rng(300 + n)
    m = Model(f'scaffold_{n}', tris=tris, size=512 if n < 3 else 1024, ground=True)
    h = n / 2 - 0.14
    light = twigs(rng, 'cv_twig', 3, 1.0, 0.034, segs=6, rings=6, stubs=1, wander=0.030)
    dark = twigs(rng, 'cv_twig_dark', 2, 1.0, 0.034, segs=6, rings=6, stubs=1, wander=0.030)
    fat = 0.94 + 0.06 * n
    stick = lambda a, b, r, **k: m.add((light if rng.random() < 0.6 else dark)(a, b, r * fat, **k))
    knot = [tie(0.050 * fat, 0.075 * fat, d, 7 if n < 4 else 6) for d in (0.0, 1.0)]
    corners = [v3(x, y, 0) for x, y in ((-h, -h), (h, -h), (h, h), (-h, h))]
    P = []
    for s_ in range(4):
        for i in range(n):
            q = corners[s_] + (corners[(s_ + 1) % 4] - corners[s_]) * i / n
            if i:
                q = q + (*rng.normal(0, 0.035, 2), 0)
            tall = H * (rng.uniform(0.90, 0.98) if i == 0 else rng.uniform(0.70, 0.90))
            P.append((q - (0, 0, 0.05), q * (1 - 0.05 / n) + (*rng.normal(0, 0.030, 2), tall)))
            stick(*P[-1], 0.041 if i == 0 else 0.034)
    K = len(P)
    at = lambda i, z: P[i % K][0] + (P[i % K][1] - P[i % K][0]) * min((z + 0.05) / (P[i % K][1][2] + 0.05), 1.0)
    # Rails: each lies outside its posts, runs past them and is bound on.
    levels = 2 if H < 1.6 else 3 if H < 2.9 else 4
    zs = [H * (k + 0.75) / (levels + 0.30) for k in range(levels)]
    for k, z in enumerate(zs):
        for s_ in range(4):
            out, i = unit(corners[s_] + corners[(s_ + 1) % 4]) * 0.058, 0
            while i < n:
                step = min(n - i, 1 if n < 3 else int(rng.integers(1, 4)))
                a, b = at(s_ * n + i, z + rng.normal(0, 0.025)) + out, at(s_ * n + i + step, z + rng.normal(0, 0.025)) + out
                d = unit(b - a)
                stick(a - d * rng.uniform(0.05, 0.13), b + d * rng.uniform(0.05, 0.13), 0.028)
                for j, q in ((i, a), (i + step, b)):
                    if j or k % 2 == 0:
                        m.add(put(knot[int(j % n == 0 and k == levels - 1)], q - out * 0.5, d + (0, 0, rng.choice((-1.2, 1.2))), out, (1, 1.25, 1.0)).set(lod=1))
                i += step
        # Braces, one or more a side, in alternate directions.
        if k + 1 < levels or n == 1:
            for s_ in range(4):
                for i in range(int(rng.integers(0, 2)), n, 2 if n < 4 else 3):
                    lo, hi = (0.02 if k == 0 else z), (zs[k + 1] if k + 1 < levels else z)
                    e = (i + s_ + k) % 2
                    ins = unit(corners[s_] + corners[(s_ + 1) % 4]) * -0.055
                    stick(at(s_ * n + i + e, lo) + ins, at(s_ * n + i + 1 - e, hi) + ins, 0.024)
    # Earth packed round the feet.
    foot = [patch(lambda a: 0.15 + 0.02 * np.sin(a * 3 + q), lambda x, y: 0.075 * smooth(1.05 - np.hypot(x, y) / 0.15), 'cv_spill', 9, 2) for q in (0, 2)]
    for i, (a, _) in enumerate(P):
        m.add(put(foot[i % 2], a * (1, 1, 0), polar(i * 77, 1), (0, 0, 1), rng.uniform(0.85, 1.2)))
    # Silk: slack lines from top to top, webs in the angles.
    for s_ in range(4):
        a, b = P[s_ * n][1], P[(s_ * n + max(1, n // 2)) % K][1]
        m.add(cord([a - (0, 0, 0.06), (a + b) / 2 - (0, 0, 0.10 + 0.05 * n), b - (0, 0, 0.06)], 0.011).set(lod=1))
    for i in range(2 + n):
        j, k = (i * 5 + 1) % K, int(rng.integers(levels - 1))
        c = at(j, zs[k + 1] - 0.03)
        a = c + (at(j + 1, zs[k + 1]) - c) * min(0.8, 0.42 / np.linalg.norm(at(j + 1, 0) - at(j, 0)) + 0.2)
        m.add(web(c, a, at(j, zs[k + 1] - 0.46), 0.04))
    # A climbing twig, soil balls and stems waiting to be used.
    a, b = at(0, 0.0) * (0.62, 1, 0) + (0, 0.16, 0), at(1 if n > 1 else 1, zs[0]) + (0, 0.05, 0.02)
    stick(a, b + unit(b - a) * 0.10, 0.032)
    pel = [crumb(0.052, 'cv_wall', rng, 6, 4), crumb(0.044, 'cv_wall', rng, 6, 4)]
    for x, y, r in ((0.52, -0.50, 0.17), (-0.55, 0.58, 0.20), (-0.60, -0.45, 0.16))[:1 if n == 1 else 3]:
        k = 0.5 if n == 1 else 1.0
        m.add([p.set(lod=1) for p in heap(rng, pel, (x * h * k * (1 if n == 1 else 1.0), y * h * k, -0.02), r * (0.8 + 0.08 * n), 0.13 + 0.015 * n, 12 + 2 * n)])
    st = Stalks(rng, ('cv_stalk', 'cv_stalk_dry'), 0.8, 0.036, 3, 5)
    c = v3(0.10 * h, 0.62 * h, 0.03) if n > 1 else v3(0.04, 0.20, 0.03)
    L = 0.24 if n == 1 else 0.42
    for i, (u, w) in enumerate(((-1, 0), (0, 0), (1, 0), (-0.5, 1), (0.5, 1))):
        q = c + (rng.normal(0, 0.03), u * 0.074, w * 0.062)
        m.add([p.set(lod=1) for p in st(q - (L, 0.01 * i, 0), q + (L, 0.01 * i, 0))])
    # From three tiles up: a boom with its load of earth.
    if n >= 3:
        top = P[2 * n][1] - (0, 0, 0.12)
        d = unit(polar(-140 + rng.normal(0, 4), 1, 0.22))
        tip = top + d * (0.42 * n)
        stick(top - d * 0.28, tip, 0.036)
        m.add(put(knot[1], top, d, (0, 0, 1), 1.3))
        load = tip - d * 0.08 - (0, 0, 0.55 + 0.10 * n)
        m.add(cord([tip - d * 0.08, load], 0.012), put(crumb(0.115, 'cv_wall', rng, 9, 7), load - (0, 0, 0.09)), put(tie(0.112, 0.05, 0.0, 9), load - (0, 0, 0.09), (0.2, 1, 0)), put(tie(0.112, 0.05, 0.0, 9), load - (0, 0, 0.09), (1, -0.2, 0)))
    # Silk in the player's colour.
    for i, az in ((n, 38), (3 * n, 205))[:1 if n < 2 else 2]:
        b = P[i][1]
        stick(b - (0, 0, 0.30), b + (0, 0, 0.16), 0.022)
        m.add(pennant(b + (0, 0, 0.13), 0.34 + 0.06 * n, 0.12 + 0.012 * n, 'silk_paint', polar(az, 1), 0.35, 1.1, 8))
    return m


for _n, _h, _t in ((1, 1.2, (3600, 1300, 400)), (2, 1.4, (6500, 2100, 600)), (3, 2.0, (9800, 3000, 900)), (4, 2.6, (13000, 3900, 1150)), (5, 3.2, (16000, 4800, 1400))):
    building(f'scaffold_{_n}')(lambda n=_n, h=_h, t=_t: scaffold(n, h, t))


# ------------------------------------------------------------------ rubble


def rubble(n, tris):
    """What is left of an n x n building: a slump of broken crust and snapped twigs."""
    rng = np.random.default_rng(400 + n)
    m = Model(f'rubble_{n}', tris=tris, size=512 if n < 3 else 1024, ground=True)
    h = n / 2
    def edge(a):
        """Slumped outline: lobes and bites, so it never shows the square it came from."""
        lobes = 0.40 * np.sin(a * 3 + n) + 0.32 * np.sin(a * 7 + 1.7 * n) + 0.30 * np.sin(a * (8 + 2 * n) + 2.1) + 0.18 * np.sin(a * (13 + 3 * n) + n)
        return (h - 0.04) / np.maximum(np.maximum(np.abs(np.cos(a)), np.abs(np.sin(a))), 0.87) * (0.885 + 0.095 * lobes)
    def lie(x, y):
        a, r = np.arctan2(y, x), np.hypot(x, y)
        q = np.stack([x, y, 0 * x], 1) if np.ndim(x) else np.array([[x, y, 0.0]])
        k = r / edge(a)
        ringed = 0.45 + 0.55 * np.exp(-((k - 0.62) / 0.24) ** 2)        # the walls fell outwards, the middle caved in
        return (0.05 + (0.145 + 0.018 * n) * ringed * (0.55 + 0.80 * fbm(q, 2.6 - 0.18 * n, 4, n))) * smooth((1.02 - k) / 0.28)
    soil_ = patch(edge, lie, 'cv_spill', 30 + 10 * n, 5 + 2 * n, ease=1.0, density=0.7)
    m.add(rough(soil_, 0.035, 5, n, lambda c: smooth(c[:, 2] / 0.05)))
    z = lambda x, y: float(np.ravel(lie(np.array([x]), np.array([y])))[0])
    def spot(k0=0.0, k1=0.9):
        a, k = rng.uniform(0, TAU), math.sqrt(rng.uniform(k0 ** 2, k1 ** 2))
        r = float(edge(np.array(a))) * k
        return r * math.cos(a), r * math.sin(a)
    # Slabs of crust, a few still painted.
    slab = [rock(0.15, k, rng, 7, 9, 6, True, q) for k, q in (('cv_wall', (1.25, 0.95, 0.40)), ('cv_wall', (1.0, 1.0, 0.55)), ('cv_wall_paint', (1.2, 0.9, 0.38)))]
    slab[2].set(team=1.0)
    for i in range(int(4 + 4.5 * n ** 1.35)):
        x, y = spot(0.15, 0.82)
        up = rng.normal(0, 0.38, 3) + (0, 0, 1)
        k = rng.uniform(0.55, 1.25) * (0.86 + 0.10 * n) * (1.35 if i % 5 == 0 else 1)
        m.add(put(slab[2 if i % 4 == 1 else i % 2], (x, y, z(x, y) + 0.025 * k), rng.normal(0, 1, 3) * (1, 1, 0.1), up, k))
    # Snapped twigs, some still upright at the edge of the pit.
    light, dark = twigs(rng, 'cv_twig', 3, 0.8, 0.032, segs=6, rings=5, stubs=0), twigs(rng, 'cv_twig_dark', 2, 0.8, 0.032, segs=6, rings=5, stubs=1)
    for i in range(int(5 + 3.8 * n ** 1.25)):
        x, y = spot(0.0, 0.72)
        a, L = rng.uniform(0, 360), min(rng.uniform(0.34, 0.80), 0.55 * n) * (0.90 + 0.10 * n)
        d = polar(a, 1)
        p0, p1 = v3(x, y, 0) - d * L * 0.5, v3(x, y, 0) + d * L * 0.5
        lim = h - 0.08
        p0, p1 = np.clip(p0, -lim, lim), np.clip(p1, -lim, lim)
        p0[2], p1[2] = z(*p0[:2]) + 0.018, min(z(*p1[:2]) + 0.03 + abs(rng.normal(0, 0.06)), 0.30)
        m.add((light if i % 3 else dark)(p0, p1, rng.uniform(0.026, 0.042) * (0.92 + 0.08 * n)))
    for i in range(n + 1):
        x, y = spot(0.45, 0.72)
        m.add((light if i % 2 else dark)((x, y, z(x, y) - 0.05), (x + rng.normal(0, 0.05), y + rng.normal(0, 0.05), min(z(x, y) + rng.uniform(0.12, 0.20), 0.33)), 0.034))
    # Crumbs, husks, torn leaf, a rag of silk.
    pel = [crumb(0.044, 'cv_wall', rng, 5, 4), crumb(0.036, 'cv_spill', rng, 5, 4), crumb(0.040, 'cv_granite', rng, 5, 4)]
    for i in range(10 + 9 * n):
        x, y = spot(*((0.1, 0.9) if i % 5 < 2 else (0.92, 1.17)))      # most lie along the rim
        x, y = np.clip(x, -h + 0.05, h - 0.05), np.clip(y, -h + 0.05, h - 0.05)
        m.add(put(pel[int(rng.choice(3, p=(0.5, 0.38, 0.12)))], (x, y, z(x, y) + 0.012), rng.normal(0, 1, 3), rng.normal(0, 1, 3), rng.uniform(0.5, 1.3)).set(lod=1))
    bits = [foil([(-0.12, 0, 0), (0, 0, 0.035), (0.12, 0, 0.01)], 0.6, k, 'beech', 6, 1, cup=0.35, rng=rng, tatter=0.25) for k in ('cv_oak', 'cv_awning')]
    for i in range(1 + 2 * n):
        x, y = spot(0.1, 0.92)
        m.add(put(bits[0 if i % 4 else 1], (x, y, z(x, y) + 0.025), rng.normal(0, 1, 3) * (1, 1, 0.15), rng.normal(0, 0.25, 3) + (0, 0, 1), rng.uniform(0.7, 1.25)).set(lod=1))
    torn = petal([(0, 0, 0), (0.10, 0.02, 0.045), (0.22, 0, 0.02), (0.32, -0.03, 0.03)], 0.62, rng, rows=7, sway=0.05, tatter=0.10)
    for i in range((1, 2, 3, 3, 4)[n - 1]):
        x, y = spot(0.25, 0.75)
        m.add(put(torn, (x, y, z(x, y) + 0.03), polar(rng.uniform(0, 360), 1), rng.normal(0, 0.2, 3) + (0, 0, 1), rng.uniform(0.8, 1.1)))
    if n > 1:
        x, y = spot(0.2, 0.5)
        a = polar(rng.uniform(0, 360), 1)
        m.add(cord([(x, y, z(x, y) + 0.02), v3(x, y, z(x, y) + 0.05) + a * 0.2, v3(x, y, 0.06) + a * 0.45 + (0.1, 0.1, 0)], 0.012).set(lod=1))
    for p in m.parts:                                   # nothing stands taller than an ant
        p.co[:, 2] = np.where(p.co[:, 2] > 0.26, 0.26 + (p.co[:, 2] - 0.26) * 0.33, p.co[:, 2])
    return m


for _n, _t in ((1, (2700, 700, 200)), (2, (4700, 1200, 330)), (3, (6800, 1700, 480)), (4, (9000, 2300, 640)), (5, (11500, 2900, 800))):
    building(f'rubble_{_n}')(lambda n=_n, t=_t: rubble(n, t))
