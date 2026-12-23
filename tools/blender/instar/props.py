"""Building blocks for architecture, plants and litter."""
import math
import numpy as np
from .geom import Part, ball, curve, fbm, loft, rot, sheet, smooth, spike, tube, unit, v3, TAU


def stick(a, b, r, mat, rng, wander=0.05, taper=0.8, segs=9, rings=None, knots=0.12, **kw):
    """A dry twig from a to b: crooked, slightly tapered, blunt broken ends."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = np.linalg.norm(b - a)
    n = rings or max(5, min(14, int(L / (r * 5)) + 3))
    t = np.linspace(0, 1, n)
    p = a + (b - a) * t[:, None]
    p[1:-1] += rng.normal(0, 1, (n - 2, 3)) * L * wander * 0.3
    rad = r * (1 + (taper - 1) * t) * (1 + rng.normal(0, knots, n))
    q = tube(p, rad, mat, segs, n * 2 - 1, **kw)
    return q.deform(lambda c: c + fbm(c, 3 / r, 2, int(rng.integers(99)))[:, None] * r * 0.12)


def soil(profile, mat, rng, segs=56, rings=30, lump=0.05, scale=5.0, centre=(0, 0), squash=1.0, seed=None, floor=-0.03, **kw):
    """Surface of revolution from (radius, height) points, bottom to top,
    roughened into hand-packed earth. Closes itself at the top when the last
    radius is 0."""
    pr = np.asarray(profile, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    q = curve(s, pr, np.linspace(0, s[-1], rings))
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = np.stack([np.stack([centre[0] + r * np.cos(a), centre[1] + r * np.sin(a) * squash, np.full(segs, z)], 1) for r, z in np.maximum(q, [0, floor])])
    part = loft(g, mat, **kw)
    sd = int(rng.integers(999)) if seed is None else seed
    n = part.vertex_normals()
    d = fbm(part.co, scale, 4, sd) * lump + fbm(part.co, scale * 4, 3, sd + 1) * lump * 0.35
    hold = smooth((part.co[:, 2] - floor) / 0.05)          # keep the skirt on the ground
    part.co = part.co + n * (d * hold)[:, None]
    return part


def pellets(points, normals, r, mat, rng, kinds=3, sink=0.35, squash=0.8, vary=0.35, segs=7, rings=5, **kw):
    """Dug-out soil balls (or pebbles, seeds) resting on a surface. Bakes only `kinds` of them."""
    base = []
    for k in range(kinds):
        b = ball((0, 0, 0), (1, 1, squash), mat, segs, rings, **kw)
        b.deform(lambda c: c * (1 + fbm(c, 1.3, 2, 11 + k) * 0.35)[:, None])
        b.uv = [u * r for u in b.uv]
        base.append(b)
    out = []
    for i, (p, n) in enumerate(zip(points, normals)):
        q = base[i % kinds].copy()
        s = r * (1 + rng.normal(0, vary)) if vary else r
        s = max(s, r * 0.35)
        q.scale(s).turn(rng.normal(0, 1, 3), rng.uniform(0, 360)).move(np.asarray(p) + np.asarray(n) * s * (1 - 2 * sink) * squash)
        out.append(q)
    return out


def merge(parts):
    """Join parts that share a material and texture into fewer objects. Purely
    for speed when there are hundreds of copies."""
    out = {}
    for p in parts:
        out.setdefault((p.uid, p.mat, p.variant, p.lod), []).append(p)
    return [q for g in out.values() for q in g]


def leaf_outline(kind, n=26):
    """Half width along the midrib, t in 0..1 from stalk to tip."""
    t = np.linspace(0, 1, n)
    if kind == 'grass':
        w = 0.055 * np.minimum(1, (t + 0.08) * 5) * (1 - t ** 2.2)
    elif kind == 'oak':
        w = 0.30 * np.sin(np.pi * t ** 0.75) ** 0.7 * (0.80 + 0.26 * np.cos(t * np.pi * 9))
    elif kind == 'birch':
        w = 0.36 * (1 - t) ** 0.85 * np.minimum(1, t * 6) + 0.012 * np.cos(t * 90) * (t > 0.06)
    elif kind == 'petal':
        w = 0.30 * np.sin(np.pi * np.clip(t, 0, 1) ** 1.5) ** 0.55
    elif kind == 'willow':
        w = 0.10 * np.sin(np.pi * t ** 0.8) ** 0.8
    elif kind == 'clover':
        w = 0.42 * np.sin(np.pi * t ** 1.25) ** 0.62 * (1 - 0.18 * (t > 0.93))
    else:                                                   # beech
        w = 0.27 * np.sin(np.pi * t ** 0.85) ** 0.8
    w = np.maximum(w, 0)
    w[-1] = 0.002
    w[0] = max(w[0] * 0.2, 0.006)
    return t, w


def blade(path, width, mat, kind='beech', cup=0.25, across=5, roll=0.0, ripple=0.0, rng=None, thick=0.0, sway=True, **kw):
    """Leaf, petal or grass blade laid along a 3D path. `width` scales the
    outline, `cup` folds the halves upward, `ripple` waves the edges. aux is
    set to grow from stalk to tip when `sway`."""
    from .geom import frames
    t, w = leaf_outline(kind)
    path = np.asarray(path, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    p = curve(s, path, t * s[-1]) if len(path) > 2 else path[0] + (path[1] - path[0]) * t[:, None]
    T, S, U = frames(p)
    if roll:
        S, U = S * math.cos(math.radians(roll)) + U * math.sin(math.radians(roll)), U * math.cos(math.radians(roll)) - S * math.sin(math.radians(roll))
    k = np.linspace(-1, 1, across * 2 + 1)
    ph = rng.uniform(0, 9) if rng is not None else 0
    g = []
    for i in range(len(t)):
        e = w[i] * width
        lift = cup * np.abs(k) ** 1.4 * e + ripple * e * np.abs(k) ** 2 * np.sin(t[i] * 17 + ph + (k > 0) * 1.9)
        # Rows run from +S to -S so the upper face looks along +U.
        g.append(p[i] - (k * e)[:, None] * S[i] + lift[:, None] * U[i])
    part = sheet(np.array(g), mat, thick, **kw)
    part.flip() if thick <= 0 else None
    if sway:
        base = p[0]
        reach = max(np.linalg.norm(p - base, axis=1).max(), 1e-6)
        part.aux[:] = np.clip(np.linalg.norm(part.co - base, axis=1) / reach, 0, 1) ** 1.4
    return part


def double(part):
    """A leaf needs no second side: the game draws leaf, wing, hair and fibre
    sheets two-sided. Here for completeness when a sheet uses another class."""
    q = part.copy().flip()
    return [part, q]


def pennant(top, length, width, mat, away=(1, 0, 0), drop=0.35, waves=1.3, rows=10):
    """Dyed-silk streamer hanging from `top`; the free end flutters (aux) and
    the whole cloth takes the player's colour (team = 1). Use a leaf-class
    material made with team=True."""
    top, away = np.asarray(top, float), unit(away)
    t = np.linspace(0, 1, rows)
    side = v3(0, 0, -1)
    out = unit(np.cross(away, side))
    g = []
    for u in t:
        c = top + away * length * u * (1 - 0.15 * u) + (0, 0, -1) * np.array(length * drop * u ** 1.6) + out * math.sin(u * TAU * waves) * length * 0.05
        w = width * (1 - 0.55 * u)
        g.append(np.stack([c + side * w * v for v in np.linspace(0, 1, 5)]))
    p = sheet(np.array(g), mat)
    p.aux[:] = np.clip(np.linalg.norm(p.co - top, axis=1) / length, 0, 1) ** 1.2
    p.team[:] = 1.0
    return p


def shell(turns, r, mat, growth=2.2, tube_r=0.42, segs=14, per_turn=18, rise=0.55, flat=1.0, seed=0, ribs=0.0, **kw):
    """Coiled snail shell, apex up, aperture at angle 0 towards +X, resting at z=0. Overall radius r."""
    n = int(turns * per_turn) + 1
    a = np.linspace(0, turns * TAU, n)
    k = growth ** ((a - a[-1]) / TAU)
    rad = r * k
    tr = rad * tube_r
    rings = []
    for i in range(n):
        c = v3(math.cos(-a[-1] + a[i]) * (rad[i] - tr[i]), math.sin(-a[-1] + a[i]) * (rad[i] - tr[i]), 0)
        c[2] = tr[-1] * flat + (rad[-1] - rad[i]) * rise
        o = unit(v3(c[0], c[1], 0)) if np.hypot(c[0], c[1]) > 1e-9 else v3(1, 0, 0)
        b = np.linspace(0, TAU, segs, endpoint=False)
        w = tr[i] * (1 + ribs * (0.5 + 0.5 * math.cos(a[i] * 9)))
        rings.append(c + np.cos(b)[:, None] * o * w - np.sin(b)[:, None] * v3(0, 0, 1) * w * flat)
    rings = [np.repeat(rings[0].mean(0)[None], segs, 0)] + rings
    p = loft(np.array(rings), mat, **kw)
    return p


def acorn_cap(c, r, mat, scale_mat=None, height=0.55, rows=9, rng=None, stem=True, **kw):
    """Upturned-bowl cap covered in overlapping scales, open side down."""
    c = np.asarray(c, float)
    prof = [(r * math.sin(x), r * height * math.cos(x)) for x in np.linspace(math.pi / 2, 0.02, 9)]
    a = np.linspace(0, TAU, 40, endpoint=False)
    g = [np.stack([rr * np.cos(a), rr * np.sin(a), np.full(40, z)], 1) for rr, z in prof]
    g.append(np.zeros((40, 3)) + (0, 0, r * height))
    out = [loft(np.array(g), mat, **kw).move(c)]
    inner = loft(np.array(g[::-1]), mat, **kw).scale(0.9, 0.9, 0.86).move(c)
    out.append(inner)
    sc = ball((0, 0, 0), (r * 0.10, r * 0.085, r * 0.035), scale_mat or mat, 7, 4, **kw)
    for i in range(rows):
        th = math.pi / 2 * (0.98 - 0.93 * i / rows)
        n = max(5, int(TAU * math.sin(th) * r / (r * 0.135)))
        for j in range(n):
            az = (j + 0.5 * (i % 2)) * 360 / n
            q = sc.copy().turn((0, 1, 0), math.degrees(th) * 0.92 + 14).move(r * 1.01 * math.sin(th), 0, r * height * 1.01 * math.cos(th)).turn((0, 0, 1), az)
            out.append(q.move(c).set(lod=1))
    if stem:
        out.append(tube([c + (0, 0, r * height * 0.95), c + (r * 0.05, 0, r * height * 1.3), c + (r * 0.18, r * 0.05, r * height * 1.55)], [r * 0.09, r * 0.07, r * 0.08], mat, 7, 6, **kw))
    return out


def ring_of(part_fn, n, radius, centre=(0, 0, 0), start=0.0, sweep=360.0):
    """part_fn(i) builds a part at the origin facing +X; place n of them on a circle facing outward."""
    out = []
    for i in range(n):
        az = start + sweep * i / n
        q = part_fn(i)
        for p in (q if isinstance(q, (list, tuple)) else [q]):
            out.append(p.move(radius, 0, 0).turn((0, 0, 1), az).move(centre))
    return out
