"""Ants and their neighbours: Forager, Biter, Pincer (an earwig), Spitter, Nasute (a termite), Bullet Ant."""
import math
import numpy as np
from instar import bug, mats, rig
from instar.geom import (Model, around, ball, body, curve, frames, loft, plates, smooth, spike, tube, unit, v3)
from instar.registry import asset
from instar.rig import bump, key, wave

# ------------------------------------------------------------------ materials


def cuticle(name, base, dark, light, rough=0.36, rugae=0.0, pits=0.0, silk=None, lips=(), hem='#a86a2c',
            hems=0.8, tips=None, patch=None, seams=None, team=False, grain=1.0, fine_at=120, limb=False, crest=None, crests=0.75):
    """Ant skin the way macro photographs show it: satin from sculpture too fine to see, colour that
    deepens in the folds and glows where the shell is thin.
    rugae  lengthwise wrinkles, a number or fn(g)    pits   punctures the hairs grow from
    silk   (colour, amount) of fine lying hair       tips   colour of thin edges, teeth and claws
    lips   texture heights of overlapping plate edges, from `along`; `hem` colours their see-through rim, `hems` says how much
    seams  fn(g) -> how much of a suture is here, 0..1       limb   wrinkles follow the part, not the body
    crest  colour of the wrinkles' backs, `crests` how much of it
    patch  fn(g, colour) -> colour, the markings of one species"""
    def fn(g):
        nz = g.normal()[2]
        big = g.noise(7, 3, 0.55, 0.3)
        fine = g.noise(64, 5, 0.62)
        micro = g.noise(420, 2, 0.5)
        net = g.cells(430, 'DISTANCE_TO_EDGE', rand=0.8).step(0.0, 0.2)
        col = g.ramp((big * 0.8 + fine * 0.38 + nz * 0.13 - 0.12).sat(), (0.2, dark), (0.52, base), (0.9, light))
        if patch:
            col = patch(g, col)
        h = fine * 0.00036 * grain + micro * 0.00012 * grain + net * 0.00012 * grain
        r = rough + (fine - 0.5) * 0.20 + (big - 0.5) * 0.16 + (micro - 0.5) * 0.12
        if rugae:
            k = rugae(g) if callable(rugae) else rugae
            s = g.noise(1, 2, 0.5, 0.12, vec=g.vec(g.uv()[0] * fine_at, g.uv()[1] * 8) if limb else g.stretch(10, fine_at, fine_at))
            ridge = (s * 2 - 1).abs().step(0.0, 0.28)
            h = h + ridge * 0.0011 * k
            col = g.mix(ridge.inv() * 0.38 * k, col, dark)
            r = r + (ridge.inv() * 0.10 + 0.05) * k
            if crest:
                col = g.mix(ridge * (big * 1.6 - 0.35).sat() * crests, col, crest)
        if pits:
            pit = g.cells(74, rand=0.9).step(0.20, 0.07)
            h = h - pit * 0.0016 * pits
            col = g.mix(pit * 0.5 * pits, col, dark)
        if silk:
            c, k = silk
            s = g.noise(1, 3, 0.7, 0.1, vec=g.stretch(38, 330, 330))
            col = g.mix((s - 0.42).step(0.0, 0.2) * k, col, c)
            h = h + s * 0.0005 * k
            r = r + 0.10 * k
        if tips:
            col = g.mix(g.ao(0.0055, inside=True).step(0.8, 0.1) * 0.6, col, tips)
        if lips:
            v = g.uv()[1] + (big - 0.5) * 0.006
            for c in lips:
                d = v - c
                rim = d.step(-0.0015, 0.0005) * d.step(0.0075, 0.004)
                col = g.mix(d.step(0.0, 0.004) * d.step(0.030, 0.010) * 0.7, col, dark)
                col = g.mix(rim * hems, col, hem)
                col = g.mix(d.step(-0.016, -0.002) * d.step(0.001, -0.001) * 0.85, col, dark)
                h = h - rim * 0.0006
        if seams:
            k = seams(g)
            h = h - k * 0.0022
            col = g.mix(k * 0.75, col, dark)
            r = r + k * 0.1
        joint = g.ao(0.045).step(0.30, 0.92).inv()
        col = g.mix(joint * 0.7, col, dark)
        dust = (g.noise(12, 5, 0.7, seed=3) - 0.54).step(0, 0.16) * (nz + 0.1).sat() * (joint * 0.6 + 0.4)
        col = g.mix(dust * 0.20, col, '#8a7654')
        r = r + dust * 0.25 + joint * 0.1
        out = dict(color=col, rough=r.max(0.1).min(0.95), height=h)
        if team:
            t = (g.attr('team') + (g.noise(34, 5, 0.7, seed=9) - 0.5) * 0.55 + (fine - 0.5) * 0.25).step(0.40, 0.56)
            for c in lips:                      # the hem of each plate keeps its own colour
                d = v - c
                t = t * (d.step(-0.012, -0.004) * d.step(0.020, 0.012)).inv()
            out['team'] = t * (0.94 - joint * 0.5)
            out['rough'] = (r + t * 0.06).max(0.2).min(0.95)
            out['height'] = h + t * 0.0004
        return out
    return mats.define(name, 'chitin', fn)


def line(d, w=0.004):
    """A groove of half width w where the socket d passes through zero."""
    return d.abs().step(w, w * 0.25)


def face(x0, half, z0, back, bite=0.010, w=0.0022):
    """Sutures of an ant's head for cuticle(seams=...): the clypeus begins at x0 between the feelers and slants
    forward to its half width, the frontal line runs back from it over the length `back`. Nothing below z0."""
    def fn(g):
        x, y, z = g.xyz()
        ay = y.abs()
        edge = line(x - x0 - (ay - bite).max(0.0) * 0.62, w) * ay.step(half, half * 0.78)
        mid = line(y, w * 0.8) * x.step(x0 - back - 0.010, x0 - back + 0.008) * x.step(x0 + 0.001, x0 - 0.006)
        return edge.max(mid * 0.8) * z.step(z0, z0 + 0.010)
    return fn


def husk(name, base, dark, light, axis=0, rough=0.24):
    """Seed husk and thorn under a coat of dried resin: what a veteran wears."""
    def fn(g):
        k = [150, 150, 150]
        k[axis] = 9
        s = g.noise(1, 5, 0.62, 0.25, vec=g.stretch(*k))
        b = g.noise(9, 3, 0.55, seed=4)
        col = g.ramp((s * 0.7 + b * 0.42 - 0.05).sat(), (0.22, dark), (0.50, base), (0.80, light))
        col = g.mix(g.ao(0.02).step(0.35, 0.9).inv() * 0.75, col, dark)
        col = g.mix(g.edge().step(0.53, 0.66) * 0.55, col, light)
        chip = (g.noise(40, 5, 0.7, seed=6) - 0.62).step(0, 0.04)
        return dict(color=g.mix(chip * 0.5, col, dark), rough=(rough + (s - 0.5) * 0.25 + chip * 0.3).max(0.1).min(0.9), height=s * 0.0016 - chip * 0.0008)
    return mats.define(name, 'chitin', fn)


def horn(name, dark_at):
    """Old jaws and forceps: amber horn, black along the working edge and where dark_at(g) says."""
    def fn(g):
        s = g.noise(1, 4, 0.6, 0.2, vec=g.stretch(16, 150, 150))
        n = g.noise(11, 3)
        col = g.ramp((s * 0.35 + n * 0.75 - 0.05).sat(), (0.25, '#6b320b'), (0.5, '#ab6a22'), (0.8, '#dba955'))
        col = g.mix((g.ao(0.010, inside=True).step(0.75, 0.25) * 0.9).max(dark_at(g)), col, '#1a0805')
        return dict(color=col, rough=0.20 + s * 0.14, height=s * 0.0009)
    return mats.define(name, 'chitin', fn)


def warning(name, base, dark, light, rim, black='#0d0705'):
    """Wasp colours for `plate`: a band along the rear edge, scalloped where it runs out into black."""
    def fn(g):
        s, t = g.span()
        n = g.noise(34, 5, 0.65)
        side = (s * 2.5 - 1).abs()
        front = 0.80 - side.step(0.20, 0.0) * 0.36 - (side - 0.52).abs().step(0.16, 0.0) * 0.24 + (n - 0.5) * 0.20
        col = g.ramp((n * 0.8 + g.noise(8, 3) * 0.3 - 0.05).sat(), (0.22, dark), (0.46, base), (0.8, light))
        if rim:
            col = g.mix(t.step(0.36, 0.26), col, rim)
        col = g.mix(g.cells(74, rand=0.9).step(0.20, 0.08) * 0.6, col, dark)
        on = (t - front).step(0.07, -0.05) * t.step(0.02, 0.07) * side.step(1.0, 0.93)
        col = g.mix(on.inv() * 0.97, col, black)
        return dict(color=col, rough=0.33 + (n - 0.5) * 0.2 + on * 0.08, height=n * 0.0006)
    return mats.define(name, 'chitin', fn)


# ------------------------------------------------------------------ shaping

def push(part, at, radii, by, both=True):
    """Soft sculpting: move the skin around `at` by the vector `by`, fading over `radii`. Mirrored unless at y = 0."""
    at, by, radii = (np.asarray(q, float) for q in (at, by, np.broadcast_to(radii, (3,))))

    def f(c):
        out = c
        for s in ((1, -1) if both and at[1] else (1,)):
            q = (c - at * (1, s, 1)) / radii
            out = out + by * (1, s, 1) * np.exp(-(q ** 2).sum(1))[:, None]
        return out
    return part.deform(f)


def along(part, xs):
    """Texture heights of stations x on an undeformed `body` loft, for cuticle(lips=...)."""
    x = np.concatenate([part.co[list(f), 0] for f in part.faces])
    v = np.concatenate(part.uv)[:, 1]
    o = np.argsort(x)
    return [float(q) for q in np.interp(xs, x[o], v[o])]


def drape(part, grid, core, lift):
    """Move a grid of points along the rays from `core` (same shape) onto the skin of `part`, `lift` clear of it."""
    t = part.tris()
    a, b, c = part.co[t[:, 0]], part.co[t[:, 1]], part.co[t[:, 2]]
    e1, e2 = b - a, c - a
    R, S = grid.shape[:2]
    far = np.full((R, S), np.nan)
    d = unit(grid - core)
    for i in range(R):
        for j in range(S):
            h = np.cross(d[i, j], e2)
            det = (e1 * h).sum(1)
            f = 1 / np.where(np.abs(det) < 1e-14, 1e-14, det)
            s = core[i, j] - a
            u = f * (s * h).sum(1)
            q = np.cross(s, e1)
            v = f * (q @ d[i, j])
            k = f * (e2 * q).sum(1)
            ok = (u > -1e-6) & (v > -1e-6) & (u + v < 1 + 1e-6) & (k > 0)
            if ok.any():
                far[i, j] = k[ok].max()
    assert not np.isnan(far).any(), f'drape: {int(np.isnan(far).sum())} of {R * S} rays miss the body'
    return core + d * (far + lift)[..., None]


def slab(grid, mat, thick, **kw):
    """`sheet` with thickness whose texture goes where it shows: `span` around runs 0..0.8 over the upper face, rim and
    underside share the rest; along, it runs from edge to edge."""
    g = np.asarray(grid, float)
    n = unit(np.cross(np.gradient(g, axis=1), np.gradient(g, axis=0))) * np.broadcast_to(thick, g.shape[:2])[..., None] / 2
    ring = np.concatenate([g + n, (g - n)[:, ::-1]], 1)
    end = lambda i: np.concatenate([g[i], g[i, ::-1]])[None]
    p = loft(np.concatenate([end(0), ring, end(-1)]), mat, **kw)
    girth = max(u[:, 0].max() for u in p.uv)
    top = girth * (g.shape[1] - 1) / (2 * g.shape[1])
    for u in p.uv:
        u[:, 0] = np.where(u[:, 0] > top, top + (u[:, 0] - top) * 0.25 * top / (girth - top), u[:, 0])
    return p


def plate(part, x0, x1, zc, spread, mat, lift=0.006, thick=0.005, rows=9, cols=11, aim=0.0, bow=0.0, tuck=0.6, keel=0.0, fan=None, **kw):
    """Armour plate moulded on the back of `part` from x0 (rear) to x1 (front). `spread` lists its half width
    in degrees round the axis at height zc, rear to front; `aim` turns it off the midline; `bow` curves the
    front and rear edges backwards; `tuck` is how far the rim hugs the body; `keel` raises a ridge along the
    middle; `fan` = (x, k) draws the rays towards one centre by the share k, for round things like heads."""
    u, w = np.linspace(0, 1, rows)[:, None], np.linspace(1, -1, cols)[None, :]
    a = np.radians(aim + w * curve(np.linspace(0, 1, len(spread)), spread, u[:, 0])[:, None])
    x = x0 + (x1 - x0) * u - bow * np.abs(w) ** 2
    g = np.stack([x, 0.1 * np.sin(a), zc + 0.1 * np.cos(a)], -1)
    fx, fk = fan or (0, 0)
    core = np.stack([x + (fx - x) * fk, np.zeros_like(x), np.full_like(x, zc)], -1)
    edge = np.maximum(np.abs(w), np.abs(2 * u - 1))
    return slab(drape(part, g, core, lift * (1 - tuck * edge ** 4) + keel * (1 - np.abs(w)) ** 2.5 * (1 - 0.6 * u)), mat, thick * (1 - 0.5 * edge ** 6), **kw)


# ------------------------------------------------------------------ anatomy

def limbs(m, joints, r, mat, foot=None, body='thorax', names=('fore', 'mid', 'hind'), thick=(1, 1, 1), swell=1.25,
          coxa=1.5, hair=None, rng=None, segs=8, spur=1.5, bristle=0):
    """Three mirrored pairs of ant legs. joints[i] = (root, hip, knee, ankle, toe) on the left. The coxa, fixed to
    the body, runs from root to hip; the foot has five joints and lies down on the ground."""
    foot = foot or mat
    for name, (o, h, k, a, e), f in zip(names, joints, thick):
        o, h, k, a, e = (np.asarray(p, float) for p in (o, h, k, a, e))
        q = r * f
        m.leg_pair(name, h, k, a, e, body)
        fb, tb, sb = f'{name}_l_f', f'{name}_l_t', f'{name}_l_s'
        cx = tube([o, o + (h - o) * 0.5, h], [q * coxa, q * coxa * 1.05, q * 0.95], mat, segs, 5).bind(body)
        tro = ball(h, q * 0.92, mat, segs, 5).bind(fb, body, lambda c: np.full(len(c), 0.6)).set(lod=1)
        up = np.array((0, 0, 1.0))
        fem = tube([h, h + (k - h) * 0.4 + up * q * 0.55, h + (k - h) * 0.78 + up * q * 0.35, k],
                   [q * 0.62, q * 0.92, q * swell, q * swell * 0.94, q * 0.76, q * 0.60], mat, segs, 9).bind(fb)
        knee = ball(k, q * 0.605, mat, segs, 5).bind(tb, fb, lambda c: np.full(len(c), 0.5)).set(lod=1)
        out_ = unit(np.cross(a - k, np.cross(a - k, up)))
        tib = tube([k, k + (a - k) * 0.35 - out_ * q * 0.35, k + (a - k) * 0.7 - out_ * q * 0.2, a],
                   [q * 0.50, q * 0.58, q * 0.70, q * 0.74, q * 0.60], mat, segs, 8).bind(tb)
        tib.co[-1] += unit(a - k) * q * 0.45                  # a rounded end, not a sawn one
        parts = [cx, tro, fem, knee, tib]
        # Foot: one long joint, four short ones, each flaring towards its end.
        cut = np.cumsum([0, 0.40, 0.17, 0.14, 0.11, 0.18])
        low = np.array([a, a + (e - a) * (0.42, 0.42, 0.80), a + (e - a) * (0.7, 0.7, 0.985), e])
        s, rad = [], []
        for i in range(5):
            b = q * (0.46 - 0.05 * i)
            s += [cut[i] + 1e-3, cut[i] + (cut[i + 1] - cut[i]) * 0.55, cut[i + 1] - 0.012]
            rad += [b * 0.62, b * 0.82, b * 1.02]
        p = curve([0, 0.42, 0.7, 1], low, np.array(s))
        _, S, U = frames(p)
        an = np.linspace(0, math.tau, 6, endpoint=False)
        ring = [p[i] + rad[i] * (np.cos(an)[:, None] * S[i] + np.sin(an)[:, None] * U[i]) for i in range(len(s))]
        ring = [np.repeat(p[:1], 6, 0)] + ring + [np.repeat(p[-1:], 6, 0)]
        parts.append(loft(np.array(ring), foot).bind(sb))
        d = unit((e - a) * (1, 1, 0))
        n = v3(-d[1], d[0], 0)
        for w in (1, -1):
            parts.append(spike(e - d * q * 0.1, e + d * q * 1.15 + n * w * q * 0.85 - up * min(q * 0.12, e[2] * 0.8), q * 0.2, foot, 4, up * q * 0.35, 3).bind(sb).set(lod=1))
        if spur:
            parts.append(spike(a - (a - k) * 0.02, a + unit(e - a) * q * spur + (unit(a - k) - out_) * q * 0.5, q * 0.2, foot, 4, rings=3).bind(tb).set(lod=0))
        for i in range(bristle):
            u = 0.35 + 0.55 * i / max(bristle - 1, 1)
            b0 = k + (a - k) * u
            parts.append(spike(b0, b0 + (unit(a - k) + out_ * 0.8 + n * (0.5 if i % 2 else -0.5)) * q * 1.3, q * 0.16, foot, 4, rings=3).bind(tb).set(lod=0))
        if hair:
            hm, hl, cnt = hair
            for prt, b, c in ((fem, fb, cnt // 3), (tib, tb, cnt - cnt // 3)):
                P, N, _ = prt.sample(c, rng)
                parts.append(bug.hairs(P, N, [b] * len(P), hl, hl * 0.06, hm, rng, lean=unit(a - k) * 0.7))
        m.pair(*parts)


def feeler(m, base, elbow, tip, r, mat, socket, beads=10, club=1.25, droop=(0, 0, 0), head='head', tip_mat=None, bow=(0, 0, 0), segs=6):
    """Elbowed antenna pair on the bones the stock clips expect: a long scape in its socket, a pedicel, then beads."""
    base, elbow, tip, bow = (np.asarray(p, float) for p in (base, elbow, tip, bow))
    m.bone_pair('ant_l_a', head, base)
    m.bone_pair('ant_l_b', 'ant_l_a', elbow)
    ax = unit(elbow - base)
    out = [ball(base - ax * r * 1.05, r * 1.45, socket, 10, 6).bind(head).set(lod=0),
           tube([base, base + (elbow - base) * 0.12, base + (elbow - base) * 0.55 + bow, elbow], [r * 0.62, r * 0.70, r * 0.92, r * 1.08, r * 1.0], mat, segs, 8).bind('ant_l_a')]
    n = beads + 1
    size = np.concatenate([[1.25], np.linspace(0.95, 1.05, beads)])
    cut = np.concatenate([[0], np.cumsum(size) / size.sum()])
    s, rad = [], []
    for i in range(n):
        b = r * (0.80 + (club - 0.80) * (i / (n - 1)) ** 1.5)
        s += [cut[i] + 1e-3, cut[i] + (cut[i + 1] - cut[i]) * 0.45, cut[i + 1] - 0.010]
        rad += [b * 0.70, b * 1.0, b * (1.02 if i < n - 1 else 0.55)]
    s = np.array(s)
    p = elbow + (tip - elbow) * s[:, None] + np.asarray(droop, float) * (4 * s * (1 - s))[:, None]
    _, S, U = frames(p)
    an = np.linspace(0, math.tau, segs, endpoint=False)
    ring = [p[i] + rad[i] * (np.cos(an)[:, None] * S[i] + np.sin(an)[:, None] * U[i]) for i in range(len(s))]
    ring = [np.repeat(p[:1], segs, 0)] + ring + [np.repeat(p[-1:] + (p[-1:] - p[-2:-1]) * 0.25, segs, 0)]
    out.append(loft(np.array(ring), tip_mat or mat).bind('ant_l_b'))
    m.pair(*out)


def whip(m, path, r, mat, beads=13, club=0.6, bead=0.25, joint=0.3, head='head', tip_mat=None, segs=6, collar=1.5):
    """Antenna without an elbow, along a path of points: `bead` is how deeply its segments are pinched (0..1)."""
    path = np.asarray(path, float)
    q = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    q /= q[-1]
    s = np.concatenate([[i / beads + 1e-3, (i + 0.5) / beads, (i + 0.93) / beads] for i in range(beads)])
    rad = np.concatenate([np.array([1 - bead, 1 + bead * 0.2, 1 - bead * 0.35]) for _ in range(beads)]) * r * (1 + (club - 1) * s)
    rad[:3] *= 1.35                                           # stout first joint
    p = curve(q, path, s)
    _, S, U = frames(p)
    an = np.linspace(0, math.tau, segs, endpoint=False)
    ring = [p[i] + rad[i] * (np.cos(an)[:, None] * S[i] + np.sin(an)[:, None] * U[i]) for i in range(len(s))]
    ring = [np.repeat(p[:1], segs, 0)] + ring + [np.repeat(p[-1:] + (p[-1:] - p[-2:-1]) * 0.3, segs, 0)]
    whip_ = loft(np.array(ring), mat)
    m.bone_pair('ant_l_a', head, path[0])
    at = curve(q, path, np.array([joint]))[0]
    m.bone_pair('ant_l_b', 'ant_l_a', at)
    k = np.concatenate([[0], np.repeat(s, segs), [1]])
    whip_.b0[:], whip_.b1[:] = 'ant_l_b', 'ant_l_a'
    whip_.w0[:] = smooth((k - joint) / 0.24 + 0.5)
    m.pair(ball(path[0] - unit(path[1] - path[0]) * r * 0.5, r * collar, mat, 8, 5).bind(head).set(lod=1), whip_)


def chain(part, pivots, names, soft=0.02):
    """Bind to a row of bones along -X. pivots[i] is where names[i] begins; names[0] owns everything in front."""
    x = part.co[:, 0]
    part.b0[:], part.b1[:], part.w0[:] = names[0], names[0], 1.0
    for i in range(1, len(names)):
        near = x < pivots[i] + soft
        part.b0[near], part.b1[near] = names[i], names[i - 1]
        part.w0[near] = smooth((pivots[i] + soft - x[near]) / (2 * soft))
    return part


def shears(hinge, L, mat, width, bow, tip=0.0, teeth=5, thick=0.2, drop=0.0, tilt=0.2, tooth=0.10, first=0.36, bone='jaw_l', segs=8, edge=0.22, last=0.93, wane=0.80):
    """One left mandible: a curved blade, stout along the outer edge, thin and toothed along the inner one.
    `bow` is how far it swings outward, `tip` the y its point ends at, `width` a list from root to point (in L),
    `edge` the thickness left at the inner side, 1 for a round section."""
    h = np.asarray(hinge, float)
    s = list(np.linspace(0, first, 5))
    bite = [0.0] * 5
    e = np.linspace(first, last, teeth + 1)
    for i in range(teeth):
        w = e[i + 1] - e[i]
        s += [e[i] + w * 0.12, e[i] + w * 0.66, e[i] + w * 0.86]
        k = 0.62 + 0.38 * i / max(teeth - 1, 1)
        bite += [0.0, tooth * k, tooth * 0.55 * k]
    tail = [q for q in (0.45, 0.6, 0.75, 0.87, 0.95, 0.985, 1.0) if q > last + 0.01]
    s += tail
    bite += [0] * len(tail)
    s, bite = np.array(s), np.array(bite) * L
    mid = curve([0, 0.38, 0.75, 1], [(h[0], h[1]), (h[0] + L * 0.36, h[1] + bow), (h[0] + L * 0.76, tip + (h[1] - tip) * 0.62 + bow * 0.55), (h[0] + L, tip)], s)
    d = unit(np.gradient(mid, axis=0))
    n = np.stack([-d[:, 1], d[:, 0]], 1)                      # outward
    w = curve(np.linspace(0, 1, len(width)), width, s) * L
    th = L * thick * (1 - wane * s ** 1.4) * (0.08 + 0.92 * np.sqrt(np.clip((1 - s) / 0.12, 0, 1)))      # drawn out to a point
    a = np.linspace(0, math.tau, segs, endpoint=False)
    ring = []
    for i in range(len(s)):
        lat = np.cos(a)
        off = np.where(lat > 0, lat * w[i] / 2, lat * (w[i] / 2 + bite[i]))
        zz = np.sin(a) * th[i] / 2 * (edge + (1 - edge) * ((1 + lat) / 2) ** 0.8)
        xy = mid[i] + n[i] * off[:, None]
        ring.append(np.stack([xy[:, 0], xy[:, 1], h[2] - drop * s[i] ** 1.3 + zz + tilt * off], 1))
    ring = [np.repeat(ring[0].mean(0)[None], segs, 0)] + ring + [np.repeat(ring[-1].mean(0)[None], segs, 0)]
    return loft(np.array(ring), mat).bind(bone)


def spot(at, radii, feather=0.25, both=True):
    """Team paint: a soft-edged patch, an ellipsoid of influence around `at`."""
    at = np.asarray(at, float)

    def f(c):
        out = np.zeros(len(c))
        for s in ((1, -1) if both and at[1] else (1,)):
            d = np.linalg.norm((c - at * (1, s, 1)) / np.broadcast_to(radii, (3,)), axis=1)
            out = np.maximum(out, smooth((1 - d) / feather + 0.5))
        return out
    return f


def saddle(x0, x1, z0, feather=0.012, arch=0.0):
    """Team paint: a band over the back between x0 and x1, down to height z0; `arch` lowers it in the middle of the band."""
    def f(c):
        mid = 1 - ((c[:, 0] - (x0 + x1) / 2) / ((x1 - x0) / 2)) ** 2
        return (smooth((c[:, 0] - x0) / feather + 0.5) * smooth((x1 - c[:, 0]) / feather + 0.5)
                * smooth((c[:, 2] - z0 + arch * np.clip(mid, 0, 1)) / feather + 0.5))
    return f


# ------------------------------------------------------------------ behaviour

class Ant(bug.Walker):
    """Stock clips with a corpse that comes to rest on the ground."""
    fall = dict(side=1, roll=168.0, land=0.52, feelers=(18, 38))

    def lowest(self, p, trunk=False):
        """Height of the lowest bare-skin vertex in a pose, feelers aside; `trunk` leaves out the legs too."""
        if not hasattr(self, 'skin'):
            ix = {b[0]: i for i, b in enumerate(self.m.bones)}
            ps = [q for q in self.m.parts if q.variant == 0 and mats.REGISTRY[q.mat][0] != 'hair' and not str(q.b0[0]).startswith('ant_')]
            cat = lambda f: np.concatenate([f(q) for q in ps])
            leg = {b for l in self.m.legs for b in (l + '_f', l + '_t', l + '_s')}
            self.skin = cat(lambda q: q.co), cat(lambda q: np.array([ix[b] for b in q.b0])), cat(lambda q: np.array([ix[b] for b in q.b1])), cat(lambda q: q.w0)
            self.torso = cat(lambda q: np.array([b not in leg for b in q.b0]))
        co, a, b, w = (q[self.torso] for q in self.skin) if trunk else self.skin
        R, T, S = p.solve()
        z = lambda k: np.einsum('nj,nj->n', R[k][:, 2], co) * S[k] + T[k][:, 2]
        return float((z(a) * w + z(b) * (1 - w)).min())

    def rest(self, p, t, land):
        """Keep a falling body above the ground, and on it once it has landed."""
        z = self.lowest(p) - 0.0005
        p.shift(self.tx, z=-min(z, 0) - max(z, 0) * float(smooth((t - land * 0.75) / (land * 0.35))))

    def clear(self, p, gap=0.004):
        """Lift the body if some part of it would dip into the soil."""
        p.shift(self.tx, z=max(0.0, gap - self.lowest(p, True)))

    def fold(self, p, c, femur=52, tibia=48, foot=45, twitch=0.0):
        """Legs drawn in as dead insects have them: every joint flexed in its own plane; c runs 0..1."""
        for i, (leg, (_, (h, k, a, e))) in enumerate(self.m.legs.items()):
            n = unit(np.cross(k - h, a - k))
            v = 1 + 0.16 * math.sin(i * 2.4 + 0.6)
            w = twitch * math.sin(1.0 + i * 1.7)
            p.turn(leg + '_f', n, (femur * v + w * 14) * c).turn(leg + '_f', (0, 0, 1), 9 * c * math.sin(i * 1.9))
            p.turn(leg + '_t', n, (tibia * (2 - v) + w * 30) * c)
            p.turn(leg + '_s', n, foot * v * c)

    def work(self, p, t):
        super().work(p, t)
        self.clear(p)

    def death(self, p, t):
        f = self.fall
        side, land = f['side'], f['land']
        h = float(self.m.bones[self.m.bone_index(self.tx)][2][2])
        c = key(t, (0, 0), (0.18, 0.06), (0.62, 0.86), (0.8, 0.94), (1, 1.0))
        p.pitch(self.tx, key(t, (0, 0), (0.14, 7), (0.34, -5), (land, 0), (1, 0)))
        p.roll(self.tx, side * key(t, (0, 0), (0.14, -9), (land, f['roll'] + 5), (land + 0.12, f['roll'] - 7), (1, f['roll'])))
        p.shift(self.tx, y=-side * key(t, (0, 0), (land, h * 0.9), (1, h)), z=key(t, (0, 0), (0.14, h * 0.10), (0.3, h * 0.25), (land, 0), (1, 0)))
        if self.has(self.ab):
            p.pitch(self.ab, -key(t, (0, 0), (0.3, 6), (0.7, -14), (1, -10)))
        p.pitch(self.hd, -key(t, (0, 0), (0.2, -10), (0.7, 16), (1, 12))).yaw(self.hd, side * key(t, (0, 0), (0.6, 5), (1, 8)))
        self.gape(p, key(t, (0, 0), (0.3, self.jaw * 0.8), (1, self.jaw * 0.35)))
        if self.an and self.has('ant_l_a'):
            for b, d in zip(('ant_l_a', 'ant_l_b'), f['feelers']):
                p.both(b, (0, 1, 0), d * c)
        self.fold(p, c, twitch=(1 - 0.75 * c) * bump(t, 0.15, 0.98) * math.sin(t * 48))
        self.rest(p, t, land)
        return p


# ------------------------------------------------------------------ armour for the higher tiers

def scute(name, light, base, dark, ribs=7):
    """Lacquered husk for `plate`: a shard of beetle wing case, grooved and dotted lengthwise, rubbed pale on the ribs
    and dark at the rim."""
    def fn(g):
        s, t = g.span()
        s = s / 0.8                                 # 0..1 across the upper face
        n, m = g.noise(34, 5, 0.6, 0.5), g.noise(10, 3, 0.55, seed=5)
        a, b = (s * 2 - 1).abs(), (t * 2 - 1).abs()
        rib = ((s * ribs + (n - 0.5) * 0.30).fract() - 0.5).abs()     # 0 on a rib, 0.5 in the groove
        groove = rib.step(0.26, 0.45)
        dot = ((g.uv()[1] * 150 + n * 2.2).fract() - 0.5).abs().step(0.42, 0.10) * rib.step(0.33, 0.47) * (m * 2.2 - 0.45).sat()
        col = g.ramp((n * 0.5 + m * 0.62 - 0.05).sat(), (0.30, dark), (0.50, base), (0.74, light))
        col = g.mix(rib.step(0.20, 0.0) * 0.30, col, light)
        col = g.mix((groove * 0.50).max(dot * 0.80), col, dark)
        rim = ((a ** 6 + b ** 6) ** 0.167 + (n - 0.5) * 0.10).step(0.80, 0.98)
        col = g.mix(rim * 0.85, col, dark)
        chip = (g.noise(46, 5, 0.7, seed=6) - 0.63).step(0, 0.03) * (rim * 0.7 + 0.3)
        col = g.mix(chip * 0.55, col, '#c9a878')
        return dict(color=col, rough=(0.17 + (n - 0.5) * 0.16 + groove * 0.12 + chip * 0.4 + rim * 0.12).max(0.09).min(0.9),
                    height=(rib.step(0.0, 0.5).inv()) * 0.0016 - dot * 0.0014 - chip * 0.0008)
    return mats.define(name, 'chitin', fn)


scute('ant_scute', '#d28c36', '#935014', '#2a0d05')
mats.eye('ant_eye', '#040202', '#20110c', facets=560)
husk('ant_thorn', '#d9bd86', '#6b3a1a', '#f4e6bf', rough=0.30)
mats.resin('ant_glue', '#b8690f', '#5a2606', '#e8a23a', rough=0.14, bubbles=0.3)


def thorns(m, spec, mat, bone, variant, segs=7, collar='ant_glue'):
    """Prickles glued on with resin: spec = (base, tip, radius[, bend]) on the left or at y = 0."""
    for base, tip, r, *bend in spec:
        ps = [spike(base, tip, r, mat, segs, bend[0] if bend else (0, 0, 0), 5).bind(bone).set(variant=variant)]
        if collar:
            ps.append(ball(base, (r * 1.5, r * 1.5, r * 0.8), collar, 8, 5).bind(bone).set(variant=variant, lod=0))
        m.pair(*ps) if abs(base[1]) > 1e-6 else m.add(*ps)


# ------------------------------------------------------------------ Forager

def forager_seams(g):
    x, y, z = g.xyz()
    d = z - 0.125
    return line(x + d * 0.55 - 0.020, 0.0030).max(line(x + d * 0.10 + 0.034, 0.0030)) * z.step(0.108, 0.124)


cuticle('forager_red', '#7c3110', '#2d0e05', '#b8622a', rough=0.37, rugae=0.45, pits=0.15, tips='#b8662c', team=True, seams=forager_seams)
cuticle('forager_head', '#762b0d', '#2a0c04', '#b0581f', rough=0.33, rugae=lambda g: g.xyz()[0].step(0.12, 0.17) * 0.55 + 0.05, pits=0.25, tips='#b8662c', seams=face(0.203, 0.036, 0.112, 0.052),
        patch=lambda g, col: g.mix((g.xyz()[0].step(0.150, 0.100) * 0.55).max(g.xyz()[0].step(0.222, 0.236) * 0.45), col, '#3a1206'))
cuticle('forager_leg', '#5e270f', '#230c05', '#9c5426', rough=0.36, rugae=0.4, limb=True, tips='#a5602c')
cuticle('forager_jaw', '#3e170a', '#130604', '#7c3614', rough=0.24, rugae=0.5, fine_at=90, tips='#a04c1c')


@asset('forager', 'units')
def forager():
    rng = np.random.default_rng(1)
    m = Model('forager', tris=(11000, 2800, 800))
    m.bone('thorax', 'root', (0.01, 0, 0.115))
    m.bone('petiole', 'thorax', (-0.09, 0, 0.105))
    m.bone('abdomen', 'petiole', (-0.125, 0, 0.11))
    m.bone('head', 'thorax', (0.108, 0, 0.128))

    thorax = body([-0.100, -0.092, -0.070, -0.046, -0.030, -0.008, 0.022, 0.052, 0.080, 0.100, 0.110],
                  [0.104, 0.105, 0.109, 0.112, 0.112, 0.115, 0.121, 0.125, 0.127, 0.128, 0.128],
                  [0.005, 0.016, 0.026, 0.028, 0.024, 0.027, 0.036, 0.040, 0.033, 0.017, 0.006],
                  [0.005, 0.016, 0.027, 0.029, 0.022, 0.029, 0.037, 0.037, 0.028, 0.014, 0.006],
                  [0.005, 0.014, 0.026, 0.031, 0.031, 0.033, 0.034, 0.030, 0.023, 0.013, 0.006], 'forager_red', 24, 32, power=2.1, sharp=around([-0.034], 0.004))
    push(thorax, (-0.034, 0, 0.136), (0.006, 0.05, 0.02), (0, 0, -0.005))
    push(thorax, (0.058, 0.032, 0.148), (0.014, 0.013, 0.014), (0.001, 0.006, 0.004))
    thorax.bind('thorax').set(team=spot((0.050, 0, 0.162), (0.032, 0.036, 0.022)))
    node = body([-0.134, -0.127, -0.118, -0.111, -0.104, -0.095, -0.084], [0.109, 0.108, 0.111, 0.113, 0.110, 0.106, 0.105],
                [0.009, 0.013, 0.021, 0.024, 0.019, 0.012, 0.010], [0.008, 0.013, 0.026, 0.033, 0.024, 0.011, 0.008], [0.008, 0.010, 0.014, 0.016, 0.014, 0.011, 0.008],
                'forager_red', 16, 18)
    push(node, (-0.111, 0, 0.147), (0.016, 0.009, 0.010), (0, 0, -0.004))
    node.bind('petiole', 'abdomen', lambda c: smooth((c[:, 0] + 0.134) / 0.016))
    cuts = [-0.214, -0.262, -0.302, -0.330]
    gaster = body([-0.352, -0.345, -0.326, -0.288, -0.240, -0.190, -0.152, -0.132, -0.124],
                  [0.100, 0.100, 0.104, 0.112, 0.119, 0.121, 0.117, 0.112, 0.110],
                  [0.004, 0.014, 0.034, 0.062, 0.077, 0.074, 0.048, 0.022, 0.006],
                  [0.004, 0.013, 0.031, 0.054, 0.067, 0.065, 0.043, 0.019, 0.006],
                  [0.004, 0.013, 0.030, 0.051, 0.062, 0.060, 0.041, 0.019, 0.006], 'forager_gaster', 28, 36, sharp=around(cuts))
    cuticle('forager_gaster', '#3a190d', '#130604', '#713619', rough=0.30, pits=0.30, silk=('#8f6232', 0.26), lips=along(gaster, cuts), hem='#8a4a1e', hems=0.7, team=True)
    plates(gaster, cuts, depth=0.055)
    gaster.bind('abdomen').set(team=saddle(-0.212, -0.150, 0.136, 0.016, 0.034))
    head = body([0.102, 0.108, 0.124, 0.150, 0.178, 0.204, 0.222, 0.232, 0.236],
                [0.129, 0.129, 0.130, 0.128, 0.123, 0.117, 0.112, 0.110, 0.109],
                [0.010, 0.036, 0.057, 0.065, 0.062, 0.051, 0.039, 0.027, 0.010],
                [0.008, 0.024, 0.037, 0.043, 0.040, 0.030, 0.020, 0.013, 0.005],
                [0.008, 0.022, 0.034, 0.038, 0.036, 0.030, 0.022, 0.015, 0.005], 'forager_head', 28, 30, power=2.25).bind('head')
    push(head, (0.106, 0.036, 0.138), (0.026, 0.024, 0.04), (-0.010, 0.002, 0.005))          # occipital lobes, a notch between them
    push(head, (0.104, 0, 0.140), (0.022, 0.018, 0.04), (0.007, 0, -0.005))
    push(head, (0.196, 0.018, 0.150), (0.020, 0.010, 0.02), (0, 0, 0.006))
    push(head, (0.200, 0.034, 0.146), (0.018, 0.010, 0.02), (0, 0, -0.005))
    push(head, (0.228, 0, 0.122), (0.014, 0.024, 0.02), (0.006, 0, 0.004))
    m.add(thorax, node, gaster, head)
    bug.eyes(m, (0.158, 0.0585, 0.138), (0.0165, 0.0090, 0.0140), 'ant_eye', segs=14, rings=9, tilt=16)
    hinge = (0.220, 0.032, 0.107)
    m.bone_pair('jaw_l', 'head', hinge)
    m.pair(shears(hinge, 0.078, 'forager_jaw', [0.42, 0.46, 0.48, 0.40, 0.24, 0.03], bow=0.013, tip=-0.003, teeth=5, thick=0.26, drop=0.010, tooth=0.075, first=0.38),
           ball((0.220, 0.033, 0.109), (0.011, 0.012, 0.011), 'forager_jaw', 8, 6).bind('head').set(lod=1))
    feeler(m, (0.200, 0.020, 0.146), (0.245, 0.085, 0.188), (0.372, 0.130, 0.118), 0.0058, 'forager_leg', 'forager_head', beads=10, club=1.30, droop=(0.010, 0.014, 0.022), bow=(0.0, 0.003, 0.004))
    limbs(m, [((0.056, 0.014, 0.112), (0.070, 0.036, 0.094), (0.128, 0.112, 0.178), (0.205, 0.190, 0.040), (0.247, 0.228, 0.0045)),
              ((0.008, 0.014, 0.106), (0.012, 0.036, 0.088), (0.012, 0.146, 0.186), (0.024, 0.252, 0.040), (0.034, 0.308, 0.0045)),
              ((-0.046, 0.014, 0.104), (-0.050, 0.036, 0.086), (-0.112, 0.130, 0.194), (-0.214, 0.216, 0.040), (-0.262, 0.256, 0.0045))],
          0.0122, 'forager_leg', thick=(1, 0.95, 1.08), hair=('hair_gold', 0.018, 26), rng=rng, coxa=1.45, swell=1.2, bristle=2)
    m.pair(spike((-0.074, 0.016, 0.126), (-0.100, 0.026, 0.146), 0.0062, 'forager_red', 6, (0.003, 0, 0.003), 4).bind('thorax').set(lod=1))
    bug.fuzz(m, gaster, 200, 0.025, 'hair_gold', rng)
    bug.fuzz(m, thorax, 80, 0.020, 'hair_gold', rng)
    bug.fuzz(m, head, 80, 0.017, 'hair_gold', rng, lean=(0.4, 0, 0.1))
    bug.cargo(m, (0.292, 0, 0.112), 0.075)
    Ant(m, stride=0.36, lift=0.045).clips(carry=True)
    return m


# ------------------------------------------------------------------ Biter

def biter_brow(g, col):
    """Lobes darken towards the crown, the face stays mahogany."""
    x, y, z = g.xyz()
    return g.mix((x.step(0.16, 0.05) * 0.75).max(x.step(0.255, 0.285) * 0.6), col, '#260b05')


cuticle('biter_red', '#43170b', '#160705', '#74311a', rough=0.36, rugae=0.5, tips='#a04a1c', team=True,
        seams=lambda g: line(g.xyz()[0] + (g.xyz()[2] - 0.12) * 0.35 - 0.012, 0.003) * g.xyz()[2].step(0.150, 0.140))
cuticle('biter_head', '#5e1f0c', '#200905', '#93401a', rough=0.30, rugae=lambda g: g.xyz()[0].step(0.10, 0.20) * 0.62 + 0.06, pits=0.3, tips='#a04a1c', seams=face(0.240, 0.066, 0.116, 0.110, bite=0.024, w=0.0028), patch=biter_brow)
cuticle('biter_leg', '#3a150a', '#130604', '#6f3016', rough=0.36, rugae=0.45, limb=True, tips='#7a3818')
cuticle('biter_jaw', '#1c0906', '#080302', '#4a1a0c', rough=0.24, rugae=0.5, tips='#7a2c10', fine_at=80)
horn('biter_horn', lambda g: g.xyz()[0].step(0.292, 0.274).max(g.xyz()[0].step(0.385, 0.415)))


class Biter(Ant):
    def idle(self, p, t):
        """On guard: now and then she lifts her head and works the shears."""
        super().idle(p, t)
        k = bump(t, 0.52, 0.80)
        p.pitch(self.hd, 7 * k)
        self.gape(p, 17 * k - 9 * bump(t, 0.62, 0.72))

    def attack(self, p, t):
        """Threat gape, lunge, shears shut at 0.4, then she wrenches."""
        w = math.sin((t - 0.4) * 38) * float(smooth((t - 0.4) / 0.05)) * (1 - float(smooth((t - 0.45) / 0.3)))
        p.shift(self.tx, x=key(t, (0, 0), (0.24, -0.075), (0.4, 0.105), (0.55, 0.075), (0.72, 0.045), (1, 0)),
                z=key(t, (0, 0), (0.24, 0.030), (0.4, -0.012), (0.55, 0.006), (1, 0)))
        p.pitch(self.tx, key(t, (0, 0), (0.24, 15), (0.4, -7), (0.6, 2), (1, 0))).yaw(self.tx, 3 * w)
        p.pitch(self.hd, key(t, (0, 0), (0.24, 20), (0.4, -11), (0.56, 6), (0.75, 3), (1, 0))).yaw(self.hd, 9 * w).roll(self.hd, 11 * w)
        self.gape(p, key(t, (0, 0), (0.18, 40), (0.33, 44), (0.4, -7), (0.72, -5), (1, 0)))
        p.pitch(self.ab, key(t, (0, 0), (0.24, -16), (0.42, 12), (0.6, 4), (1, 0)))
        self.feel(p, t, 0.5)
        up = bump(t, 0.05, 0.42)
        for s in 'lr':
            p.foot(f'fore_{s}', key(t, (0, 0), (0.25, -0.01), (0.4, 0.05), (0.72, 0.05), (0.92, 0), (1, 0)), 0.012 * up, 0.055 * up + 0.02 * bump(t, 0.72, 0.92))
        self.clear(p)
        p.stand()


@asset('biter', 'units')
def biter():
    rng = np.random.default_rng(2)
    m = Model('biter', tris=(14000, 3000, 900))
    m.bone('thorax', 'root', (0.0, 0, 0.125))
    m.bone('petiole', 'thorax', (-0.098, 0, 0.118))
    m.bone('abdomen', 'petiole', (-0.178, 0, 0.122))
    m.bone('head', 'thorax', (0.080, 0, 0.142))

    # Mesosoma: humped pronotum, waist behind it, squarer propodeum with a pair of spines.
    thorax = body([-0.112, -0.104, -0.080, -0.052, -0.022, 0.004, 0.034, 0.062, 0.084, 0.092],
                  [0.112, 0.114, 0.120, 0.124, 0.123, 0.128, 0.134, 0.137, 0.140, 0.140],
                  [0.006, 0.024, 0.036, 0.038, 0.032, 0.046, 0.058, 0.050, 0.026, 0.006],
                  [0.006, 0.022, 0.032, 0.032, 0.026, 0.038, 0.048, 0.042, 0.022, 0.006],
                  [0.006, 0.020, 0.034, 0.040, 0.042, 0.046, 0.044, 0.034, 0.020, 0.006], 'biter_red', 28, 38, power=2.2, sharp=around([-0.030, 0.006], 0.004))
    push(thorax, (-0.030, 0, 0.150), (0.0055, 0.06, 0.03), (0, 0, -0.008))
    push(thorax, (0.006, 0, 0.170), (0.0050, 0.07, 0.03), (0, 0, -0.005))
    push(thorax, (0.046, 0.046, 0.158), (0.016, 0.016, 0.016), (0.002, 0.012, 0.007))
    thorax.bind('thorax').set(team=spot((0.038, 0, 0.180), (0.030, 0.066, 0.046)))
    # Two waist segments, the first a stalk with a high scale, the second a low bead.
    node = body([-0.190, -0.184, -0.170, -0.158, -0.150, -0.143, -0.133, -0.122, -0.108, -0.094],
                [0.122, 0.122, 0.125, 0.121, 0.117, 0.118, 0.119, 0.114, 0.112, 0.113],
                [0.012, 0.022, 0.032, 0.027, 0.014, 0.019, 0.026, 0.015, 0.011, 0.012],
                [0.010, 0.016, 0.024, 0.018, 0.010, 0.021, 0.036, 0.016, 0.009, 0.008], [0.008, 0.014, 0.018, 0.015, 0.010, 0.013, 0.016, 0.013, 0.010, 0.008],
                'biter_red', 16, 26)
    push(node, (-0.133, 0, 0.158), (0.02, 0.010, 0.012), (0, 0, -0.006))
    node.bind('petiole', 'abdomen', lambda c: smooth((c[:, 0] + 0.188) / 0.03))
    cuts = [-0.262, -0.306, -0.336, -0.352]
    gaster = body([-0.366, -0.358, -0.336, -0.296, -0.248, -0.206, -0.184, -0.176],
                  [0.108, 0.108, 0.112, 0.120, 0.126, 0.126, 0.123, 0.122],
                  [0.0, 0.018, 0.048, 0.080, 0.088, 0.066, 0.030, 0.0],
                  [0.0, 0.016, 0.042, 0.066, 0.072, 0.054, 0.024, 0.0],
                  [0.0, 0.016, 0.040, 0.058, 0.062, 0.048, 0.022, 0.0], 'biter_gaster', 30, 36, sharp=around(cuts))
    cuticle('biter_gaster', '#24100a', '#0a0403', '#52230f', rough=0.28, pits=0.35, silk=('#7a5a34', 0.22), lips=along(gaster, cuts), hem='#8a4d20', team=True)
    plates(gaster, cuts, depth=0.05)
    gaster.bind('abdomen').set(team=saddle(-0.260, -0.186, 0.116, 0.015, 0.022))

    # Head: heart-shaped, two great muscle lobes with a cleft between them.
    head = body([0.062, 0.070, 0.096, 0.138, 0.184, 0.226, 0.258, 0.274, 0.280],
                [0.150, 0.150, 0.150, 0.148, 0.143, 0.136, 0.130, 0.127, 0.126],
                [0.010, 0.062, 0.108, 0.129, 0.126, 0.108, 0.086, 0.064, 0.020],
                [0.010, 0.036, 0.062, 0.074, 0.070, 0.054, 0.036, 0.024, 0.008],
                [0.010, 0.032, 0.054, 0.062, 0.058, 0.048, 0.038, 0.026, 0.010], 'biter_head', 36, 38, power=2.35)
    push(head, (0.074, 0.074, 0.158), (0.052, 0.046, 0.070), (-0.040, 0.004, 0.012))
    push(head, (0.066, 0, 0.170), (0.040, 0.026, 0.08), (0.022, 0, -0.012))
    push(head, (0.130, 0, 0.226), (0.085, 0.016, 0.05), (0, 0, -0.011))
    push(head, (0.150, 0.064, 0.215), (0.060, 0.036, 0.05), (0, 0.002, 0.009))
    push(head, (0.228, 0.034, 0.188), (0.024, 0.014, 0.03), (0, 0, 0.011))
    push(head, (0.236, 0.056, 0.180), (0.018, 0.014, 0.03), (0, 0, -0.008))
    push(head, (0.276, 0, 0.140), (0.018, 0.034, 0.03), (0.010, 0, 0.006))
    head.bind('head')
    m.add(thorax, node, gaster, head)
    bug.eyes(m, (0.198, 0.110, 0.163), (0.0165, 0.0085, 0.0140), 'ant_eye', segs=14, rings=8)

    hinge = (0.262, 0.068, 0.124)
    jaw = shears(hinge, 0.138, 'biter_jaw', [0.44, 0.48, 0.43, 0.31, 0.17, 0.02], bow=0.024, tip=-0.006, teeth=5, thick=0.30, drop=0.018, tooth=0.085)
    m.bone_pair('jaw_l', 'head', hinge)
    m.pair(jaw, ball((0.262, 0.070, 0.126), (0.022, 0.024, 0.022), 'biter_jaw', 10, 7).bind('head'))
    feeler(m, (0.238, 0.043, 0.186), (0.250, 0.128, 0.224), (0.356, 0.214, 0.136), 0.0064, 'biter_leg', 'biter_head', beads=10, club=1.35, droop=(0.012, 0.012, 0.022), bow=(0.004, 0, 0.006))
    limbs(m, [((0.050, 0.026, 0.108), (0.066, 0.058, 0.092), (0.128, 0.146, 0.182), (0.196, 0.214, 0.050), (0.252, 0.262, 0.0050)),
              ((-0.004, 0.024, 0.104), (0.000, 0.056, 0.086), (0.000, 0.166, 0.192), (0.010, 0.262, 0.050), (0.018, 0.330, 0.0050)),
              ((-0.062, 0.022, 0.106), (-0.064, 0.054, 0.088), (-0.128, 0.152, 0.198), (-0.226, 0.232, 0.050), (-0.284, 0.278, 0.0050))],
          0.0165, 'biter_leg', thick=(1.05, 0.98, 1.08), hair=('hair_gold', 0.020, 30), rng=rng, bristle=3)
    m.pair(spike((-0.082, 0.020, 0.140), (-0.118, 0.034, 0.176), 0.0085, 'biter_red', 7, (0.004, 0, 0.004)).bind('thorax'))
    bug.fuzz(m, gaster, 170, 0.028, 'hair_gold', rng)
    bug.fuzz(m, thorax, 70, 0.024, 'hair_gold', rng)
    bug.fuzz(m, head, 130, 0.018, 'hair_gold', rng, lean=(0.4, 0, 0.1))

    # Tier 2, Mandible Guard: lacquered husks on brow and back, long spines.
    brow = plate(head, 0.052, 0.200, 0.142, [20, 29, 31, 27, 12], 'ant_scute', lift=0.009, thick=0.006, rows=10, cols=8, aim=37, fan=(0.125, 0.55))
    m.pair(brow.bind('head').set(variant=16))
    m.add(plate(thorax, -0.100, 0.002, 0.120, [30, 62, 66, 48], 'ant_scute', lift=0.008, thick=0.005, rows=7, cols=9).bind('thorax').set(variant=16))
    thorns(m, [((-0.074, 0.024, 0.156), (-0.146, 0.070, 0.222), 0.0115, (0.006, 0, 0.014))], 'ant_thorn', 'thorax', 16)
    thorns(m, [((0.040, 0.092, 0.188), (-0.026, 0.138, 0.214), 0.0125, (0.004, 0.006, 0.010))], 'ant_thorn', 'head', 16)
    # Tier 3, Dread Mandible: a crest of thorns and a second, serrated edge on the shears.
    thorns(m, [((0.168, 0.052, 0.224), (0.112, 0.074, 0.286), 0.0115, (0.004, 0, 0.012)), ((0.118, 0.058, 0.234), (0.058, 0.084, 0.292), 0.0125, (0.004, 0, 0.012)),
               ((0.070, 0.062, 0.224), (0.006, 0.086, 0.272), 0.0115, (0.004, 0, 0.012))], 'ant_thorn', 'head', 32)
    m.pair(shears((0.264, 0.068, 0.124), 0.154, 'biter_horn', [0.36, 0.50, 0.48, 0.37, 0.21, 0.02], bow=0.029, tip=-0.008, teeth=7, thick=0.36, drop=0.021, tooth=0.115).set(variant=32))
    m.add(plate(gaster, -0.342, -0.268, 0.118, [40, 62, 66], 'ant_scute', lift=0.008, thick=0.005, rows=7, cols=11).bind('abdomen').set(variant=32))
    Biter(m, stride=0.40, lift=0.05, jaws=34, lunge=0.10).clips(attack=1.0)
    return m


# ------------------------------------------------------------------ Pincer, an earwig

EAR = [0.075, -0.012, -0.062, -0.112, -0.160, -0.204]            # where each link of the abdomen turns
EAR_BONES = ['thorax', 'abdomen', 'ab2', 'ab3', 'ab4', 'ab5']


def pincer_shield(g, col):
    """Pronotum: pale see-through margins round a dark disc."""
    x, y, z = g.xyz()
    d = ((x - 0.158) / 0.046).abs() ** 3 + (y / 0.050).abs() ** 3
    return g.mix(d.step(0.42, 0.85) * 0.9, col, '#b57f3e')


def pincer_wing(g, col):
    x, y, z = g.xyz()
    return g.mix(y.abs().step(0.042, 0.055), col, '#c9924a')


def dusky(g, col, dark='#4a2410', k=0.75):
    """Limbs with smoky joints and a smoky ring below the middle."""
    v = g.span()[1] + (g.noise(30, 3) - 0.5) * 0.10
    return g.mix((v.step(0.16, 0.0).max(v.step(0.80, 1.0)).max((v - 0.60).abs().step(0.13, 0.03) * 0.55)) * k, col, dark)


cuticle('pincer_shield', '#5a240c', '#240b04', '#8d471b', rough=0.22, pits=0.2, grain=0.7, patch=pincer_shield,
        seams=lambda g: line(g.xyz()[1], 0.0022) * 0.7)
cuticle('pincer_wing', '#9a5f25', '#4f260c', '#c78e48', rough=0.32, rugae=0.2, pits=0.12, grain=0.8, team=True, patch=pincer_wing)
cuticle('pincer_leg', '#a47838', '#523210', '#d2aa66', rough=0.27, pits=0.12, grain=0.6, patch=dusky)
cuticle('pincer_side', '#8f5a28', '#40200c', '#bd8648', rough=0.42, rugae=0.3, grain=1.2)
cuticle('pincer_claw', '#7a300e', '#260b04', '#bd6420', rough=0.16, grain=0.6, pits=0.1,
        patch=lambda g, col: g.mix(g.xyz()[0].step(-0.350, -0.415), g.mix(g.xyz()[0].step(-0.262, -0.236) * 0.7, col, '#2a0c05'), '#160603'))
cuticle('pincer_jaw', '#4a1a08', '#160604', '#7a3412', rough=0.22)
cuticle('pincer_feeler', '#7a4418', '#3a1a08', '#b37a3a', rough=0.42, tips='#c99556')
horn('pincer_horn', lambda g: g.xyz()[0].step(-0.262, -0.242).max(g.xyz()[0].step(-0.400, -0.450)))


def forceps(L, mat, width, bow, y=0.030, x=-0.232, z=0.082, **kw):
    """Left cercus: a mandible turned to face the rear."""
    return shears((0, y, z), L, mat, width, bow, bone='clasp_l', **kw).scale(-1, 1, 1).move(x, 0, 0)


class Pincer(Ant):
    fall = dict(side=-1, roll=172.0, land=0.50, feelers=(9, -12))

    def arc(self, p, *deg):
        """Raise the links of the abdomen by these angles, front to rear."""
        for b, d in zip(EAR_BONES[1:], deg):
            p.pitch(b, -d)

    def clasp(self, p, deg):
        """Forceps apart by deg on either side."""
        p.both('clasp_l', (0, 0, 1), -deg)

    def idle(self, p, t):
        super().idle(p, t)
        k = 0.5 + 0.5 * wave(t, 1, -0.2)
        self.arc(p, 1 + 3 * k, 2 + 4 * k, 3 + 4 * k, 3 + 3 * k, 2 + 2 * k)
        for i, b in enumerate(EAR_BONES[1:]):
            p.yaw(b, 2.4 * wave(t, 1, 0.1 - 0.06 * i))
        self.clasp(p, 6 + 9 * bump(t, 0.30, 0.52) - 7 * bump(t, 0.50, 0.62) + 8 * bump(t, 0.60, 0.80))

    def walk(self, p, t):
        super().walk(p, t)
        self.arc(p, 2, 3, 3, 3, 2)
        for i, b in enumerate(EAR_BONES[1:]):
            p.yaw(b, 3.6 * wave(t, 1, 0.5 - 0.11 * i))
        self.clasp(p, 5 + 2 * wave(t, 2))

    def attack(self, p, t):
        """Up and over the back like a scorpion; the forceps shut on the target at 0.4."""
        k = key(t, (0, 0.04), (0.20, 0.72), (0.29, 0.67), (0.40, 1.0), (0.56, 0.97), (0.68, 0.74), (0.90, 0.08), (1, 0.04))
        cock = key(t, (0, 0), (0.18, 30), (0.30, 46), (0.40, 0), (0.60, 0), (1, 0))      # tail tip held back, then flung
        # Less than half a turn in all, body included: blends take the short way round.
        self.arc(p, 53 * k, 48 * k, 37 * k - cock * 0.2, 14 * k - cock * 0.4, 4 * k - cock * 0.5)
        w = math.sin((t - 0.4) * 40) * float(smooth((t - 0.4) / 0.05)) * (1 - float(smooth((t - 0.45) / 0.22)))
        p.roll('ab4', 9 * w).yaw('ab5', 8 * w)
        self.clasp(p, key(t, (0, 5), (0.18, 34), (0.34, 40), (0.40, -5), (0.62, -4), (0.75, 12), (1, 5)))
        p.shift(self.tx, x=key(t, (0, 0), (0.28, -0.050), (0.40, 0.085), (0.60, 0.070), (1, 0)), z=key(t, (0, 0), (0.28, 0.010), (0.40, 0.036), (0.6, 0.032), (1, 0)))
        p.pitch(self.tx, key(t, (0, 0), (0.26, 5), (0.40, -23), (0.60, -19), (1, 0)))
        p.pitch(self.hd, key(t, (0, 0), (0.26, 4), (0.40, 14), (0.60, 12), (1, 0)))
        self.feel(p, t, 0.5)
        k = key(t, (0, 0), (0.25, 1), (0.6, 1), (1, 0))
        p.both('ant_l_a', (0, 0, 1), 38 * k).both('ant_l_a', (0, 1, 0), -16 * k)
        p.stand()

    def work(self, p, t):
        super().work(p, t)
        self.arc(p, 6, 8 + 3 * wave(t, 1), 8, 6, 4)
        self.clasp(p, 10 + 9 * wave(t, 2))
        p.both('ant_l_a', (0, 1, 0), -22)
        self.clear(p)

    def death(self, p, t):
        super().death(p, t)
        c = key(t, (0, 0), (0.25, 0.9), (0.45, 0.1), (0.62, 0.70), (0.82, -0.12), (1, -0.16))      # one last curl, then limp
        self.arc(p, -5 * c, -8 * c, -10 * c, -8 * c, -6 * c)
        self.clasp(p, key(t, (0, 5), (0.25, 26), (0.6, 14), (1, 11)))
        self.rest(p, t, self.fall['land'])


@asset('pincer', 'units')
def pincer():
    rng = np.random.default_rng(3)
    m = Model('pincer', tris=(13500, 3000, 900))
    z0 = 0.080
    m.bone('thorax', 'root', (0.080, 0, z0))
    for i in range(1, 6):
        m.bone(EAR_BONES[i], EAR_BONES[i - 1], (EAR[i], 0, z0))
    m.bone_pair('clasp_l', 'ab5', (-0.236, 0.028, z0 + 0.001))
    m.bone('head', 'thorax', (0.202, 0, z0 + 0.004))

    # Trunk: pale and wrinkled below, hidden above by pronotum and wing covers.
    trunk = body([-0.005, 0.010, 0.050, 0.100, 0.150, 0.190, 0.212, 0.222], z0 - 0.004,
                 [0.030, 0.048, 0.052, 0.046, 0.038, 0.030, 0.020, 0.010], [0.010, 0.020, 0.024, 0.024, 0.022, 0.020, 0.014, 0.008],
                 [0.012, 0.024, 0.028, 0.028, 0.026, 0.022, 0.015, 0.008], 'pincer_side', 20, 18, power=2.3).bind('thorax')
    # Abdomen: flat overlapping rings, widest past the middle.
    cuts = [0.012, -0.020, -0.052, -0.084, -0.116, -0.146, -0.174, -0.198]
    belly = body([-0.243, -0.238, -0.222, -0.190, -0.140, -0.085, -0.030, 0.020, 0.050, 0.060], z0,
                 [0.030, 0.046, 0.054, 0.062, 0.071, 0.072, 0.064, 0.053, 0.040, 0.020],
                 [0.012, 0.020, 0.026, 0.031, 0.035, 0.036, 0.033, 0.026, 0.018, 0.008],
                 [0.010, 0.018, 0.024, 0.028, 0.032, 0.033, 0.030, 0.026, 0.018, 0.008], 'pincer_belly', 26, 40, power=2.35, sharp=around(cuts))
    cuticle('pincer_belly', '#4a1b09', '#140602', '#85401a', rough=0.19, pits=0.22, lips=along(belly, cuts), hem='#7d4218', hems=0.55, grain=0.7,
            patch=lambda g, col: g.mix((g.xyz()[1].abs().step(0.034, 0.066) * 0.55).max(g.xyz()[0].step(-0.196, -0.215) * 0.7), col, '#7a3512'))
    plates(belly, cuts, depth=0.085)
    chain(belly, EAR, EAR_BONES)
    # Pronotum: a squarish shield with turned-up margins.
    u, w = np.linspace(0, 1, 12)[:, None], np.linspace(1, -1, 13)[None, :]
    half = 0.0475 * (1 - np.abs(2 * u - 1) ** 5 * 0.45) * (1 - 0.06 * u)
    x = 0.113 + 0.090 * u - 0.010 * np.abs(w) ** 2.5 * (2 * u - 1)
    rise = 0.028 * (1 - np.abs(w) ** 2.6 * 0.85) * (1 - np.abs(2 * u - 1) ** 4 * 0.35) + 0.004 * smooth((np.abs(w) - 0.8) / 0.2)
    shield = slab(np.stack([x, half * w, z0 + rise], -1), 'pincer_shield', 0.0055).bind('thorax')
    # Wing covers: short, square-cut, a little apart at the rear. The folded hind wings peep out behind.
    u, w = np.linspace(0, 1, 10)[:, None], np.linspace(1, 0, 9)[None, :]
    x = 0.002 + 0.124 * u + 0.018 * (1 - u) ** 3 * smooth((w - 0.55) / 0.45) + 0.006 * (1 - u) ** 3 * smooth((0.25 - w) / 0.25)
    y = 0.0012 + 0.0035 * (1 - u) ** 2 + (0.0565 - 0.006 * u) * w
    zz = z0 + 0.041 - 0.040 * w ** 2.7 - 0.007 * np.abs(2 * u - 1) ** 3 - 0.004 * (1 - w) ** 6
    cover = slab(np.stack([x, y, zz], -1), 'pincer_wing', 0.0055).bind('thorax').set(team=lambda c: smooth((0.0505 - np.abs(c[:, 1])) / 0.008) * smooth((c[:, 0] - 0.009) / 0.008 + 0.5))
    pad = slab(np.stack([-0.014 + 0.05 * u + 0.012 * w ** 2 * (1 - u), 0.002 + 0.034 * w + 0 * u, z0 + 0.0325 - 0.010 * w ** 2 + 0 * u], -1), 'pincer_side', 0.004).bind('thorax')
    # Head: flat, rounded, broadest at the eyes.
    head = body([0.200, 0.206, 0.220, 0.240, 0.262, 0.280, 0.292, 0.298], [0.084, 0.084, 0.084, 0.083, 0.080, 0.077, 0.075, 0.074],
                [0.012, 0.030, 0.043, 0.0465, 0.042, 0.031, 0.020, 0.006], [0.006, 0.016, 0.024, 0.027, 0.023, 0.015, 0.009, 0.004],
                [0.006, 0.016, 0.022, 0.024, 0.022, 0.017, 0.011, 0.004], 'pincer_head', 26, 22, power=2.2).bind('head')
    push(head, (0.206, 0, 0.100), (0.016, 0.014, 0.03), (0.007, 0, -0.004))
    cuticle('pincer_head', '#64260b', '#210a04', '#9a4a19', rough=0.20, pits=0.2, grain=0.6,
            patch=lambda g, col: g.mix(g.xyz()[0].step(0.268, 0.290), col, '#b06a2c'),
            seams=lambda g: (line(g.xyz()[1], 0.002) * g.xyz()[0].step(0.246, 0.238)).max(line(g.xyz()[0] - 0.240 - g.xyz()[1].abs() * 0.85, 0.002) * g.xyz()[1].abs().step(0.032, 0.026)) * g.xyz()[2].step(0.085, 0.092))
    m.add(trunk, belly, shield, head)
    m.pair(cover, pad)
    bug.eyes(m, (0.254, 0.0400, 0.0855), (0.0130, 0.0085, 0.0110), 'ant_eye', segs=14, rings=8)
    m.bone_pair('jaw_l', 'head', (0.280, 0.016, 0.071))
    m.pair(shears((0.278, 0.016, 0.071), 0.031, 'pincer_jaw', [0.52, 0.48, 0.34, 0.08], bow=0.002, tip=-0.002, teeth=2, thick=0.34, tooth=0.10))
    m.add(ball((0.293, 0, 0.0765), (0.0125, 0.0150, 0.0052), 'pincer_head', 12, 7, power=2.4).bind('head').set(lod=1))
    m.pair(tube([(0.272, 0.022, 0.064), (0.292, 0.034, 0.056), (0.310, 0.030, 0.046)], [0.0036, 0.0040, 0.0034], 'pincer_leg', 6, 7).bind('head'),
           tube([(0.280, 0.008, 0.060), (0.296, 0.013, 0.052), (0.306, 0.010, 0.044)], [0.0030, 0.0034, 0.0028], 'pincer_leg', 5, 6).bind('head').set(lod=1))
    whip(m, [(0.274, 0.029, 0.086), (0.312, 0.058, 0.114), (0.376, 0.104, 0.128), (0.446, 0.142, 0.112), (0.508, 0.164, 0.088)], 0.0052, 'pincer_feeler', beads=14, club=0.62, bead=0.34, joint=0.34)
    limbs(m, [((0.154, 0.018, 0.070), (0.160, 0.041, 0.058), (0.198, 0.106, 0.122), (0.234, 0.160, 0.036), (0.266, 0.196, 0.0048)),
              ((0.086, 0.022, 0.068), (0.086, 0.047, 0.056), (0.082, 0.128, 0.128), (0.078, 0.196, 0.036), (0.076, 0.244, 0.0048)),
              ((0.030, 0.022, 0.068), (0.024, 0.047, 0.056), (-0.034, 0.133, 0.136), (-0.098, 0.200, 0.036), (-0.138, 0.234, 0.0048))],
          0.0112, 'pincer_leg', thick=(1, 1, 1.12), hair=('hair_gold', 0.014, 36), rng=rng, coxa=1.3, bristle=3, swell=1.18)
    m.pair(forceps(0.200, 'pincer_claw', [0.215, 0.185, 0.115, 0.092, 0.066, 0.010], 0.045, tip=-0.004, teeth=5, tooth=0.022, first=0.05, last=0.40, thick=0.165, edge=0.70, tilt=0.0, wane=0.66, drop=-0.022))
    bug.fuzz(m, belly, 130, 0.016, 'hair_gold', rng, lean=(-0.8, 0, 0.1), keep=lambda p, n: p[:, 0] < 0.0)
    bug.fuzz(m, head, 24, 0.012, 'hair_gold', rng, lean=(0.4, 0, 0.1))

    # Tier 2, Pincer Warden: husks down the back, spines along the flanks, saw-edged forceps, horned shield.
    for a, b in [(-0.056, -0.018), (-0.088, -0.050), (-0.120, -0.082), (-0.150, -0.114), (-0.178, -0.144)]:
        q = plate(belly, a, b, z0 - 0.02, [16, 42, 46, 43], 'ant_scute', lift=0.0055, thick=0.004, rows=6, cols=9, bow=-0.004, tuck=0.35, keel=0.006)
        m.add(chain(q, EAR, EAR_BONES).set(variant=16))
        c = (a + b) / 2
        y = float(np.interp(-c, [0.03, 0.085, 0.14, 0.19], [0.064, 0.072, 0.071, 0.062]))
        q = spike((c + 0.006, y - 0.008, z0 + 0.004), (c - 0.030, y + 0.036, z0 + 0.016), 0.0085, 'ant_thorn', 6, (0, 0.005, 0), 4)
        m.pair(chain(q, EAR, EAR_BONES).set(variant=16))
    m.add(plate(shield, 0.120, 0.196, z0 - 0.02, [30, 36, 34, 24], 'ant_scute', lift=0.0065, thick=0.005, rows=7, cols=9, tuck=0.5).bind('thorax').set(variant=16))
    thorns(m, [((0.178, 0.034, 0.100), (0.212, 0.078, 0.122), 0.0095, (0.008, 0, 0.004))], 'ant_thorn', 'thorax', 16)
    m.pair(forceps(0.218, 'pincer_horn', [0.235, 0.225, 0.170, 0.140, 0.098, 0.010], 0.050, tip=-0.006, teeth=7, tooth=0.055, first=0.08, last=0.80, thick=0.215, edge=0.60, tilt=0.0, wane=0.66, drop=-0.024).set(variant=16))
    Pincer(m, stride=0.29, lift=0.035, jaws=18, lunge=0.05, bob=0.004).clips(attack=1.5, idle=4.5)
    return m


# ------------------------------------------------------------------ Spitter, a wood ant

def curled(m, walker, clip, t, bone, at):
    """Where a point fixed to `bone` is at time t of a clip, in model space."""
    p = rig.Pose(m)
    clip(p, t)
    R, T, S = p.solve()
    i = m.bone_index(bone)
    return S[i] * R[i] @ np.asarray(at, float) + T[i]


def spitter_face(g, col):
    """Wood ant colours: a dusky crown over red cheeks and mouth."""
    x, y, z = g.xyz()
    n = (g.noise(18, 4, 0.55) - 0.5) * 0.9
    d = ((x - 0.118) / 0.066) ** 2 + (y / 0.056) ** 2 + ((z - 0.180) / 0.044) ** 2 + n
    return g.mix(d.step(1.15, 0.55) * 0.95, col, '#190906')


def spitter_back(g, col):
    x, y, z = g.xyz()
    n = (g.noise(16, 3) - 0.5) * 0.03
    return g.mix((((x - 0.030) / 0.045) ** 2 + ((z + n - 0.182) / 0.022) ** 2).step(1.0, 0.45) * 0.85, col, '#3a120a')


cuticle('spitter_red', '#a83a12', '#4a1206', '#dc6a26', rough=0.38, pits=0.15, silk=('#e0a060', 0.10), team=True, patch=spitter_back,
        seams=lambda g: line(g.xyz()[0] + (g.xyz()[2] - 0.14) * 0.55 - 0.028, 0.003).max(line(g.xyz()[0] + (g.xyz()[2] - 0.14) * 0.2 + 0.034, 0.003)) * g.xyz()[2].step(0.125, 0.140))
cuticle('spitter_head', '#a03610', '#451105', '#d06224', rough=0.31, rugae=0.16, pits=0.2, patch=spitter_face, seams=face(0.181, 0.030, 0.124, 0.040, w=0.0018))
cuticle('spitter_leg', '#4f1c0c', '#1a0805', '#8a3b1a', rough=0.36, rugae=0.35, limb=True, tips='#8a4a20')
cuticle('spitter_jaw', '#5a1c0a', '#1c0804', '#9a4318', rough=0.26, rugae=0.6, fine_at=90, tips='#a04a1c')
warning('spitter_yellow', '#d49a10', '#7a4a06', '#efc63e', None)
warning('spitter_orange', '#cf4a10', '#842208', '#ee8236', '#eadfc6')


class Spitter(Ant):
    fall = dict(side=1, roll=112.0, land=0.50, feelers=(12, 30))

    def idle(self, p, t):
        """The acid keeps her restless: the tip of the gaster pumps and points."""
        super().idle(p, t)
        k = bump(t, 0.30, 0.62)
        p.pitch('ab2', 3 * wave(t, 3) + 16 * k).pitch(self.ab, 7 * k).size('ab2', 1 + 0.015 * wave(t, 3, 0.25))

    def attack(self, p, t):
        """Rises on four legs, tucks the gaster through underneath and lets fly forward at 0.4."""
        up = key(t, (0, 0), (0.13, 0.86), (0.24, 1), (0.60, 1), (0.88, 0.25), (1, 0))
        k = key(t, (0, 0), (0.05, 0.02), (0.25, 1.03), (0.32, 1), (0.58, 1), (0.84, 0.02), (1, 0))
        tuck = bump(t, 0.02, 0.29) + bump(t, 0.56, 0.88)
        kick = bump(t, 0.385, 0.52)
        shiver = math.sin(t * 160) * bump(t, 0.38, 0.62)
        p.shift(self.tx, x=-0.020 * up - 0.026 * kick, z=0.112 * up + 0.006 * kick)
        p.pitch(self.tx, 12 * up + 27 * k + 5 * kick + 0.8 * shiver)
        # Less than half a turn in all, body included: blends take the short way round.
        p.pitch('petiole', 60 * k + 10 * tuck).pitch('abdomen', 44 * k + 12 * tuck).pitch('ab2', 20 * k + 20 * tuck - 9 * kick + 1.5 * shiver)
        p.pitch(self.hd, -8 * up - 17 * k + 6 * kick)
        self.gape(p, 4 + 22 * k)
        self.feel(p, t, 0.6)
        for s, d in (('l', 0.0), ('r', 0.6)):
            p.foot(f'fore_{s}', -0.030 * up, -0.020 * up, (0.120 + 0.02 * math.sin(t * 20 + d)) * up)
            p.foot(f'mid_{s}', 0.020 * k, 0.012 * k)
        self.clear(p)
        p.stand()


@asset('spitter', 'units')
def spitter():
    rng = np.random.default_rng(4)
    m = Model('spitter', tris=(13500, 3000, 900))
    m.bone('thorax', 'root', (0.0, 0, 0.142))
    m.bone('petiole', 'thorax', (-0.098, 0, 0.130))
    m.bone('abdomen', 'petiole', (-0.136, 0, 0.133))
    m.bone('ab2', 'abdomen', (-0.232, 0, 0.140))
    m.bone('head', 'thorax', (0.088, 0, 0.152))

    thorax = body([-0.106, -0.099, -0.080, -0.056, -0.034, -0.012, 0.014, 0.044, 0.068, 0.086, 0.094],
                  [0.131, 0.131, 0.134, 0.137, 0.136, 0.141, 0.147, 0.150, 0.151, 0.151, 0.151],
                  [0.005, 0.015, 0.023, 0.024, 0.019, 0.021, 0.029, 0.034, 0.028, 0.015, 0.006],
                  [0.005, 0.015, 0.025, 0.027, 0.018, 0.025, 0.033, 0.034, 0.027, 0.013, 0.006],
                  [0.005, 0.013, 0.024, 0.030, 0.030, 0.032, 0.032, 0.028, 0.022, 0.012, 0.006], 'spitter_red', 24, 34, sharp=around([-0.034], 0.004))
    push(thorax, (-0.034, 0, 0.154), (0.006, 0.05, 0.02), (0, 0, -0.005))
    thorax.bind('thorax').set(team=spot((0.048, 0, 0.182), (0.031, 0.042, 0.027)))
    node = body([-0.142, -0.134, -0.126, -0.120, -0.114, -0.106, -0.092], [0.131, 0.131, 0.133, 0.135, 0.133, 0.130, 0.130],
                [0.008, 0.010, 0.018, 0.022, 0.018, 0.011, 0.010], [0.006, 0.010, 0.026, 0.040, 0.028, 0.010, 0.008], [0.007, 0.010, 0.013, 0.014, 0.013, 0.010, 0.009],
                'spitter_red', 16, 18)
    push(node, (-0.120, 0, 0.176), (0.02, 0.009, 0.010), (0, 0, -0.005))
    node.bind('petiole', 'abdomen', lambda c: smooth((c[:, 0] + 0.142) / 0.016))
    cuts = [-0.188, -0.232, -0.270, -0.300]
    gaster = body([-0.336, -0.330, -0.312, -0.280, -0.236, -0.190, -0.156, -0.140, -0.133],
                  [0.139, 0.139, 0.140, 0.141, 0.143, 0.143, 0.139, 0.135, 0.133],
                  [0.004, 0.011, 0.026, 0.046, 0.060, 0.059, 0.040, 0.020, 0.006],
                  [0.004, 0.011, 0.025, 0.044, 0.058, 0.056, 0.036, 0.018, 0.006],
                  [0.004, 0.010, 0.023, 0.040, 0.052, 0.052, 0.036, 0.018, 0.006], 'spitter_gaster', 28, 38, sharp=around(cuts))
    cuticle('spitter_gaster', '#1b0f0b', '#070403', '#45291c', rough=0.34, pits=0.15, silk=('#9a8468', 0.30), lips=along(gaster, cuts), hem='#6a4022', hems=0.6, team=True)
    plates(gaster, cuts, depth=0.055)
    gaster.bind('abdomen', 'ab2', lambda c: smooth((c[:, 0] + 0.252) / 0.045)).set(team=saddle(-0.188, -0.142, 0.134, 0.016, 0.026))
    # Head: a rounded triangle, wide behind the big eyes.
    head = body([0.080, 0.086, 0.100, 0.124, 0.150, 0.176, 0.196, 0.206, 0.210],
                [0.152, 0.152, 0.151, 0.148, 0.143, 0.137, 0.132, 0.129, 0.128],
                [0.010, 0.030, 0.046, 0.054, 0.052, 0.043, 0.032, 0.021, 0.008],
                [0.008, 0.020, 0.030, 0.036, 0.034, 0.026, 0.017, 0.011, 0.005],
                [0.008, 0.018, 0.028, 0.032, 0.030, 0.025, 0.018, 0.012, 0.005], 'spitter_head', 28, 30, power=2.15).bind('head')
    push(head, (0.082, 0, 0.160), (0.02, 0.018, 0.03), (0.004, 0, -0.002))
    push(head, (0.176, 0.014, 0.166), (0.018, 0.009, 0.02), (0, 0, 0.004))
    push(head, (0.200, 0, 0.140), (0.014, 0.022, 0.02), (0.006, 0, 0.004))
    m.add(thorax, node, gaster, head)
    bug.eyes(m, (0.126, 0.0475, 0.162), (0.0165, 0.0085, 0.0135), 'ant_eye', segs=14, rings=9, tilt=24)
    for x, y in ((0.108, 0), (0.100, 0.010), (0.100, -0.010)):
        m.add(ball((x, y, 0.1815 - abs(y) * 0.12), (0.0042, 0.0042, 0.0034), 'ant_eye', 7, 5).bind('head').set(lod=0))
    hinge = (0.198, 0.026, 0.124)
    m.bone_pair('jaw_l', 'head', hinge)
    m.pair(shears(hinge, 0.066, 'spitter_jaw', [0.40, 0.46, 0.50, 0.42, 0.24, 0.03], bow=0.010, tip=-0.003, teeth=5, thick=0.24, drop=0.010, tooth=0.07, first=0.42))
    feeler(m, (0.178, 0.017, 0.160), (0.218, 0.090, 0.214), (0.352, 0.150, 0.140), 0.0056, 'spitter_leg', 'spitter_head', beads=11, club=1.12, droop=(0.010, 0.014, 0.026), bow=(0.0, 0.003, 0.004))
    limbs(m, [((0.060, 0.016, 0.130), (0.072, 0.040, 0.108), (0.130, 0.130, 0.216), (0.206, 0.212, 0.064), (0.262, 0.256, 0.0042)),
              ((0.004, 0.016, 0.126), (0.008, 0.038, 0.104), (0.004, 0.152, 0.226), (0.014, 0.264, 0.066), (0.024, 0.334, 0.0042)),
              ((-0.046, 0.015, 0.124), (-0.050, 0.037, 0.102), (-0.120, 0.142, 0.234), (-0.234, 0.232, 0.066), (-0.296, 0.282, 0.0042))],
          0.0112, 'spitter_leg', thick=(1, 0.95, 1.08), hair=('hair_gold', 0.014, 26), rng=rng, coxa=1.45, swell=1.15, spur=1.8)
    bug.fuzz(m, gaster, 190, 0.020, 'hair_pale', rng, lean=(-0.7, 0, 0.1))
    bug.fuzz(m, thorax, 60, 0.018, 'hair_gold', rng)
    bug.fuzz(m, head, 50, 0.015, 'hair_gold', rng, lean=(0.4, 0, 0.1))
    # The acid pore, with its fringe of hairs.
    m.add(tube([(-0.330, 0, 0.139), (-0.341, 0, 0.139)], [0.0075, 0.0055], 'spitter_leg', 8, 4).bind('ab2'))

    # Tier 2, Vitriol Spitter: sulphur bands. Tier 3, Caustic Marksman: orange ones edged with white, husks and spines.
    soft = lambda c: smooth((c[:, 0] + 0.252) / 0.045)
    for a, b in [(-0.231, -0.192), (-0.269, -0.236), (-0.299, -0.274)]:
        m.add(plate(gaster, a, b, 0.140, [100, 106, 106, 98], 'spitter_yellow', lift=0.0026, thick=0.003, rows=5, cols=17, tuck=0.6).bind('abdomen', 'ab2', soft).set(variant=16))
        m.add(plate(gaster, a - 0.002, b, 0.140, [100, 106, 106, 98], 'spitter_orange', lift=0.0062, thick=0.0036, rows=5, cols=17, tuck=0.4).bind('abdomen', 'ab2', soft).set(variant=32))
    m.add(plate(thorax, -0.094, -0.042, 0.134, [36, 68, 62, 34], 'ant_scute', lift=0.006, thick=0.004, rows=6, cols=9, keel=0.005).bind('thorax').set(variant=16))
    m.add(plate(head, 0.090, 0.166, 0.146, [34, 62, 60, 46, 14], 'ant_scute', lift=0.0048, thick=0.004, rows=9, cols=11, keel=0.004, fan=(0.126, 0.35)).bind('head').set(variant=32))
    thorns(m, [((-0.078, 0.018, 0.160), (-0.128, 0.044, 0.208), 0.0082, (0.004, 0, 0.008))], 'ant_thorn', 'thorax', 32)
    w = Spitter(m, stride=0.40, lift=0.055, jaws=24, lunge=0.06).clips(attack=1.5)
    m.point('muzzle', curled(m, w, w.attack, 0.4, 'ab2', (-0.344, 0, 0.139)))
    return m


# ------------------------------------------------------------------ Nasute, a termite

def pulp(name, base, dark, light, lips=(), plate_=None, gut=None, team=False, rough=0.42):
    """Soft termite skin: wax-pale, folded, with the darker gut showing through. `plate_` tints the thin back plates."""
    def fn(g):
        x, y, z = g.xyz()
        nz = g.normal()[2]
        big, fine = g.noise(8, 3, 0.55, 0.4), g.noise(70, 4, 0.6)
        fold = g.noise(1, 3, 0.55, vec=g.stretch(120, 22, 22))
        col = g.ramp((big * 0.7 + fine * 0.3 + nz * 0.10 - 0.03).sat(), (0.25, dark), (0.5, base), (0.8, light))
        if gut:
            c, at, r = gut
            d = ((x - at[0]) / r[0]) ** 2 + ((z - at[2]) / r[2]) ** 2
            col = g.mix((d + (g.noise(16, 4, 0.6, 0.6) - 0.5) * 1.6).step(1.0, 0.15) * nz.step(0.9, 0.2) * 0.72, col, c)
        h = fold * 0.0011 + fine * 0.0005
        r = rough + (fine - 0.5) * 0.18
        out = {}
        v = g.uv()[1] + (big - 0.5) * 0.004
        hem = None
        for q in lips:
            k = (v - q - 0.0005).abs().step(0.0046, 0.0014)
            hem = k if hem is None else hem.max(k)
        if plate_:
            on = nz.step(0.05, 0.40) * (hem.inv() if hem else 1.0)
            col = g.mix(on * (0.55 + fine * 0.5), col, plate_)
            h = h + on * 0.0010 - fold * on * 0.0007
            r = r - on * 0.06
        if hem:
            col = g.mix(hem * 0.42, col, light)
        col = g.mix(g.ao(0.04).step(0.3, 0.9).inv() * 0.6, col, dark)
        if team:
            t = (g.attr('team') + (g.noise(34, 5, 0.7, seed=9) - 0.5) * 0.45).step(0.42, 0.56)
            out['team'] = t * (hem.inv() if hem else 1.0) * 0.93
        return dict(out, color=col, rough=r.max(0.15).min(0.9), height=h)
    return mats.define(name, 'soft', fn)


def nasute_nose(g, col):
    """Chestnut bulb, the nozzle redder and clearer towards its tip."""
    x, y, z = g.xyz()
    return g.mix(x.step(0.180, 0.330) * 0.8, col, '#8f3f16')


cuticle('nasute_head', '#43170a', '#160604', '#84391a', rough=0.17, pits=0.18, grain=0.5, patch=nasute_nose)
pulp('nasute_leg', '#cfa262', '#87582a', '#ecd09a')
pulp('nasute_trunk', '#c39a5c', '#7a5426', '#e6cb95', plate_='#9a6a34')
cuticle('nasute_feeler', '#a8743a', '#5a3414', '#d6a866', rough=0.36, grain=0.6)


class Nasute(Ant):
    fall = dict(side=-1, roll=150.0, land=0.55, feelers=(10, 18))

    def idle(self, p, t):
        """Blind: she listens with her feelers and swings her head."""
        super().idle(p, t)
        p.yaw(self.hd, 9 * wave(t, 1, 0.6)).pitch(self.hd, 3 * wave(t, 2, 0.2))
        self.feel(p, t, 0.8, 2)
        p.size('ab2', 1 + 0.012 * wave(t, 2, -0.12))

    def walk(self, p, t):
        super().walk(p, t)
        p.yaw('ab2', -2.5 * wave(t, 1, -0.1)).size('ab2', 1 + 0.010 * wave(t, 2))
        self.feel(p, t, 0.6, 2)

    def attack(self, p, t):
        """Swings the nozzle on to the target, squeezes, and is thrown back as the glue leaves at 0.4."""
        aim = key(t, (0, 0), (0.17, 1), (0.60, 1), (0.92, 0), (1, 0))
        hunt = math.sin(t * 34) * bump(t, 0.0, 0.30)
        kick = key(t, (0, 0), (0.390, 0), (0.435, 1), (0.52, 0.45), (0.60, 0.55), (0.80, 0), (1, 0))
        squeeze = key(t, (0, 0), (0.30, 1), (0.39, 1.25), (0.45, -0.5), (0.60, 0), (1, 0))
        p.shift(self.tx, x=0.030 * aim - 0.075 * kick, z=0.010 * aim + 0.008 * kick)
        p.pitch(self.tx, 5 * aim + 7 * kick).yaw(self.tx, 4 * hunt)
        p.pitch(self.hd, -4 * aim + 15 * kick).yaw(self.hd, 8 * hunt)
        p.pitch(self.ab, -5 * aim - 5 * kick).size(self.ab, 1 - 0.045 * squeeze).size('ab2', 1 - 0.05 * squeeze)
        self.feel(p, t, 0.4)
        p.both('ant_l_a', (0, 0, 1), 26 * aim).both('ant_l_a', (0, 1, 0), -14 * aim - 14 * kick)
        self.clear(p)
        p.stand()

    def work(self, p, t):
        """Lays droplets of glue: dab, dab."""
        u = (t * 2) % 1
        d = key(u, (0, 0), (0.38, 1), (0.55, 0.9), (1, 0))
        p.shift(self.tx, x=0.035 * d, z=-0.012 * d).pitch(self.tx, 2 - 9 * d)
        p.pitch(self.hd, 5 - 15 * d).yaw(self.hd, 10 * wave(t, 1))
        p.pitch(self.ab, 4 * d).size(self.ab, 1 - 0.03 * bump(u, 0.3, 0.7))
        self.feel(p, t, 0.7, 2)
        self.clear(p)
        p.stand()


@asset('nasute', 'units')
def nasute():
    rng = np.random.default_rng(5)
    m = Model('nasute', tris=(13000, 3000, 900))
    m.bone('thorax', 'root', (0.0, 0, 0.118))
    m.bone('abdomen', 'thorax', (-0.048, 0, 0.116))
    m.bone('ab2', 'abdomen', (-0.178, 0, 0.114))
    m.bone('head', 'thorax', (0.056, 0, 0.128))

    trunk = body([-0.070, -0.060, -0.036, -0.010, 0.014, 0.036, 0.056, 0.070, 0.078],
                 [0.116, 0.116, 0.116, 0.116, 0.117, 0.120, 0.124, 0.127, 0.128],
                 [0.020, 0.042, 0.048, 0.045, 0.041, 0.036, 0.029, 0.020, 0.008], [0.016, 0.030, 0.034, 0.032, 0.031, 0.029, 0.024, 0.016, 0.006],
                 [0.016, 0.030, 0.034, 0.032, 0.030, 0.027, 0.022, 0.015, 0.006], 'nasute_trunk', 22, 20, sharp=around([-0.034, 0.002])).bind('thorax')
    plates(trunk, [-0.034, 0.002], depth=0.05)
    # Pronotum: a little saddle with its front lobe turned up.
    u, w = np.linspace(0, 1, 9)[:, None], np.linspace(1, -1, 11)[None, :]
    half = 0.0415 * (1 - 0.30 * smooth((u - 0.45) / 0.55)) * (1 - np.abs(2 * u - 1) ** 6 * 0.35)
    saddle_ = slab(np.stack([0.004 + 0.062 * u - 0.012 * np.abs(w) ** 2 * (2 * u - 1), half * w, 0.1515 - 0.020 * np.abs(w) ** 2.4 + 0.012 * smooth((u - 0.62) / 0.38) + 0.003 * u], -1), 'nasute_trunk', 0.0045).bind('thorax')
    # Abdomen: a soft bag of ten rings with thin plates on the back.
    cuts = [-0.066, -0.096, -0.126, -0.156, -0.186, -0.215, -0.243, -0.268, -0.290]
    bag = body([-0.322, -0.316, -0.300, -0.268, -0.222, -0.170, -0.118, -0.074, -0.046, -0.034], [0.104, 0.104, 0.106, 0.110, 0.114, 0.116, 0.117, 0.117, 0.117, 0.117],
               [0.006, 0.020, 0.040, 0.064, 0.079, 0.082, 0.073, 0.056, 0.036, 0.016], [0.004, 0.015, 0.031, 0.050, 0.061, 0.063, 0.057, 0.044, 0.028, 0.012],
               [0.004, 0.016, 0.034, 0.053, 0.063, 0.064, 0.057, 0.043, 0.028, 0.012], 'nasute_bag', 30, 34, sharp=around(cuts, 0.0022))
    pulp('nasute_bag', '#d3b478', '#93683a', '#f1e2b9', lips=along(bag, cuts), plate_='#b1854a', gut=('#4c3a22', (-0.20, 0, 0.100), (0.095, 1, 0.045)), team=True, rough=0.34)
    plates(bag, cuts, depth=0.045)
    bag.bind('abdomen', 'ab2', lambda c: smooth((c[:, 0] + 0.225) / 0.09))
    wide = lambda x: curve([-0.290, -0.262, -0.215, -0.160, -0.110, -0.080, -0.066], [0.0, 0.020, 0.043, 0.049, 0.040, 0.022, 0.0], np.clip(x, -0.290, -0.066))
    bag.set(team=lambda c: smooth((wide(c[:, 0]) - np.abs(c[:, 1])) / 0.014 + 0.5) * smooth((c[:, 2] - 0.130) / 0.01))
    # Head: a pear drawn out into the glue nozzle. No eyes, no jaws to speak of.
    head = body([0.036, 0.042, 0.058, 0.090, 0.126, 0.156, 0.178, 0.198, 0.230, 0.272, 0.314, 0.336, 0.341],
                [0.132, 0.132, 0.132, 0.133, 0.135, 0.139, 0.143, 0.146, 0.148, 0.150, 0.152, 0.153, 0.153],
                [0.010, 0.032, 0.059, 0.078, 0.078, 0.062, 0.042, 0.027, 0.0185, 0.0135, 0.0098, 0.0092, 0.0070],
                [0.008, 0.026, 0.046, 0.059, 0.058, 0.045, 0.031, 0.022, 0.0165, 0.0125, 0.0094, 0.0090, 0.0070],
                [0.008, 0.026, 0.046, 0.060, 0.060, 0.050, 0.036, 0.024, 0.0165, 0.0125, 0.0094, 0.0090, 0.0070], 'nasute_head', 28, 44).bind('head')
    push(head, (0.050, 0, 0.165), (0.03, 0.022, 0.04), (0.006, 0, -0.005))
    m.add(trunk, saddle_, bag, head)
    m.add(ball((0.3425, 0, 0.153), (0.0022, 0.0052, 0.0052), 'pincer_jaw', 8, 5, axis='x').bind('head').set(lod=0))
    # Mouthparts tucked under the bulb.
    m.add(ball((0.166, 0, 0.096), (0.016, 0.015, 0.010), 'nasute_trunk', 10, 6).bind('head'))
    m.pair(spike((0.168, 0.018, 0.098), (0.190, 0.006, 0.090), 0.0055, 'pincer_jaw', 5, (0, 0.004, 0), 4).bind('head').set(lod=1),
           tube([(0.156, 0.022, 0.092), (0.176, 0.031, 0.080), (0.192, 0.027, 0.066)], [0.0034, 0.0040, 0.0034], 'nasute_leg', 6, 6).bind('head').set(lod=1))
    whip(m, [(0.158, 0.046, 0.122), (0.200, 0.083, 0.142), (0.262, 0.126, 0.152), (0.340, 0.168, 0.142)], 0.0062, 'nasute_feeler', beads=13, club=0.92, bead=0.52, joint=0.28, collar=1.35, segs=8)
    limbs(m, [((0.036, 0.014, 0.106), (0.044, 0.036, 0.090), (0.094, 0.114, 0.172), (0.152, 0.182, 0.046), (0.196, 0.218, 0.0042)),
              ((-0.004, 0.016, 0.104), (-0.002, 0.038, 0.088), (-0.006, 0.134, 0.178), (0.000, 0.226, 0.046), (0.006, 0.282, 0.0042)),
              ((-0.040, 0.016, 0.104), (-0.044, 0.038, 0.088), (-0.110, 0.132, 0.184), (-0.194, 0.208, 0.046), (-0.244, 0.248, 0.0042))],
          0.0100, 'nasute_leg', thick=(1, 0.96, 1.08), hair=('hair_pale', 0.013, 24), rng=rng, coxa=1.4, swell=1.12, bristle=2)
    bug.fuzz(m, bag, 130, 0.018, 'hair_pale', rng, lean=(-0.6, 0, 0.1))
    bug.fuzz(m, head, 46, 0.020, 'hair_gold', rng, lean=(0.3, 0, 0.1), keep=lambda p, n: p[:, 0] < 0.17)
    bug.fuzz(m, head, 10, 0.016, 'hair_gold', rng, lean=(1.2, 0, 0), keep=lambda p, n: p[:, 0] > 0.322)
    m.point('muzzle', (0.345, 0, 0.153), bone='head')

    # Tier 2, Elder Nasute: scutes down both flanks and over the brow, old glue set hard round the nozzle.
    soft = lambda c: smooth((c[:, 0] + 0.225) / 0.09)
    for i in range(1, 7):
        a, b = cuts[i], cuts[i - 1]
        m.pair(plate(bag, a - 0.004, b + 0.004, 0.110, [16, 21, 22, 20], 'ant_scute', lift=0.0060, thick=0.004, rows=5, cols=6, aim=64, tuck=0.45).bind('abdomen', 'ab2', soft).set(variant=16))
    m.add(plate(head, 0.052, 0.180, 0.134, [40, 66, 68, 60, 42, 16], 'ant_scute', lift=0.0036, thick=0.0040, rows=11, cols=13, keel=0.0035, fan=(0.105, 0.45)).bind('head').set(variant=16))
    m.add(plate(saddle_, 0.014, 0.054, 0.118, [34, 46, 44, 28], 'ant_scute', lift=0.0050, thick=0.004, rows=6, cols=9, tuck=0.4, keel=0.004).bind('thorax').set(variant=16),
          plate(trunk, -0.064, 0.002, 0.112, [44, 62, 60, 44], 'ant_scute', lift=0.0055, thick=0.004, rows=7, cols=9, tuck=0.4, keel=0.004).bind('thorax').set(variant=16))
    for x, r in ((0.206, 0.0295), (0.238, 0.0225), (0.268, 0.0180)):
        a = np.linspace(0, math.tau, 13)[:-1]
        ring = ball((x, 0, float(np.interp(x, [0.198, 0.272], [0.146, 0.150]))), (0.0075, r, r * 0.95), 'ant_glue', 12, 6, axis='x').bind('head').set(variant=16)
        m.add(ring.deform(lambda c: c + np.stack([0 * c[:, 0], 0 * c[:, 0], -0.0035 * smooth((0.146 - c[:, 2]) / 0.02) * (1 + np.sin(c[:, 1] * 260 + x * 90))], 1)))
    m.add(ball((0.349, 0, 0.151), (0.0105, 0.0100, 0.0110), 'ant_glue', 10, 7).bind('head').set(variant=16))
    Nasute(m, stride=0.35, lift=0.040, jaws=0, lunge=0.05, sway=2.4).clips(attack=1.75)
    return m


# ------------------------------------------------------------------ Bullet Ant

def bullet_seams(g):
    x, y, z = g.xyz()
    d = z - 0.150
    return line(x + d * 0.5 - 0.026, 0.0032).max(line(x + d * 0.15 + 0.032, 0.0032)) * z.step(0.128, 0.146)


cuticle('bullet_black', '#1a0c08', '#070302', '#381a0f', rough=0.36, rugae=1.25, fine_at=96, crest='#58260f', crests=0.32, pits=0.3, tips='#6e3014', team=True, seams=bullet_seams)
cuticle('bullet_head', '#1c0c07', '#070302', '#3c1b0f', rough=0.34, rugae=1.2, fine_at=100, crest='#5e280f', crests=0.36, pits=0.25, tips='#6e3014', seams=face(0.222, 0.040, 0.136, 0.070, w=0.0026))
cuticle('bullet_leg', '#22100a', '#090403', '#4e2212', rough=0.34, rugae=0.6, limb=True, tips='#84401c')
cuticle('bullet_jaw', '#220c06', '#090302', '#52200d', rough=0.24, rugae=0.6, fine_at=90, tips='#84360f')
cuticle('bullet_sting', '#8a4a16', '#2a0d04', '#d69a48', rough=0.12, grain=0.3, tips='#d6902c')
horn('bullet_horn', lambda g: g.xyz()[0].step(0.268, 0.254).max(g.xyz()[0].step(0.330, 0.352)))


class Bullet(Ant):
    fall = dict(side=1, roll=106.0, land=0.48, feelers=(14, 34))

    def idle(self, p, t):
        """Slow and sure of herself; now and then the sting shows."""
        super().idle(p, t)
        p.pitch('ab2', 4 * wave(t, 2, 0.1) + 8 * bump(t, 0.55, 0.85)).shift('sting', x=-0.030 * bump(t, 0.60, 0.80))

    def attack(self, p, t):
        """Jaws first, at a quarter of the way; then the gaster comes through underneath and stabs at 0.4."""
        k = key(t, (0, 0), (0.12, 0.0), (0.33, 0.93), (0.40, 1.0), (0.45, 0.93), (0.50, 1.0), (0.56, 0.95), (0.84, 0.0), (1, 0))
        up = key(t, (0, 0), (0.10, 0.12), (0.26, 0.95), (0.40, 1), (0.58, 0.95), (0.86, 0.15), (1, 0))
        tuck = bump(t, 0.10, 0.38) + bump(t, 0.56, 0.86)
        p.shift(self.tx, x=key(t, (0, 0), (0.12, -0.055), (0.25, 0.060), (0.40, 0.070), (0.60, 0.045), (1, 0)), z=0.104 * up)
        p.pitch(self.tx, key(t, (0, 0), (0.12, 7), (0.25, 8), (0.40, 27), (0.58, 24), (0.86, 0), (1, 0)))
        p.pitch('petiole', 60 * k + 14 * tuck).pitch('abdomen', 50 * k + 16 * tuck).pitch('ab2', 30 * k + 40 * tuck)
        p.shift('sting', x=-0.052 * key(t, (0, 0), (0.28, 0.1), (0.40, 1), (0.45, 0.55), (0.50, 1), (0.60, 0.6), (0.8, 0), (1, 0)))
        w = math.sin(t * 50) * bump(t, 0.26, 0.62)
        p.pitch(self.hd, key(t, (0, 0), (0.12, 12), (0.25, -14), (0.40, -33), (0.58, -29), (0.86, 0), (1, 0))).yaw(self.hd, 4 * w)
        self.gape(p, key(t, (0, 0), (0.10, 32), (0.20, 34), (0.25, -4), (0.62, -2), (0.72, 14), (1, 0)))
        self.feel(p, t, 0.4)
        p.both('ant_l_a', (0, 0, 1), 22 * up)
        for s, d in (('l', 0.0), ('r', 0.8)):
            p.foot(f'fore_{s}', 0.045 * up, -0.050 * up, (0.085 + 0.015 * math.sin(t * 30 + d)) * up)
            p.foot(f'mid_{s}', 0.030 * k, 0.012 * k)
        self.clear(p)
        p.stand()


@asset('bullet_ant', 'units')
def bullet_ant():
    rng = np.random.default_rng(6)
    m = Model('bullet_ant', tris=(14000, 3100, 900))
    m.bone('thorax', 'root', (0.0, 0, 0.152))
    m.bone('petiole', 'thorax', (-0.124, 0, 0.142))
    m.bone('abdomen', 'petiole', (-0.204, 0, 0.146))
    m.bone('ab2', 'abdomen', (-0.296, 0, 0.148))
    m.bone('sting', 'ab2', (-0.420, 0, 0.142))
    m.bone('head', 'thorax', (0.112, 0, 0.162))

    thorax = body([-0.134, -0.126, -0.104, -0.072, -0.040, -0.008, 0.026, 0.060, 0.088, 0.108, 0.117],
                  [0.140, 0.141, 0.145, 0.148, 0.149, 0.150, 0.154, 0.158, 0.160, 0.161, 0.161],
                  [0.006, 0.020, 0.031, 0.034, 0.032, 0.033, 0.041, 0.047, 0.039, 0.021, 0.008],
                  [0.006, 0.019, 0.031, 0.036, 0.034, 0.036, 0.041, 0.042, 0.033, 0.017, 0.007],
                  [0.006, 0.018, 0.032, 0.040, 0.042, 0.042, 0.042, 0.037, 0.028, 0.016, 0.007], 'bullet_black', 26, 34, power=2.25)
    push(thorax, (0.066, 0.040, 0.182), (0.014, 0.013, 0.015), (0.005, 0.013, 0.013))         # the shoulder knobs
    push(thorax, (-0.034, 0, 0.186), (0.008, 0.06, 0.02), (0, 0, -0.005))
    thorax.bind('thorax').set(team=spot((0.054, 0, 0.198), (0.039, 0.042, 0.026)))
    node = body([-0.214, -0.206, -0.194, -0.180, -0.166, -0.154, -0.144, -0.132, -0.118], [0.146, 0.146, 0.150, 0.155, 0.156, 0.152, 0.145, 0.142, 0.142],
                [0.013, 0.017, 0.023, 0.027, 0.027, 0.024, 0.018, 0.014, 0.012], [0.011, 0.016, 0.030, 0.043, 0.046, 0.036, 0.018, 0.012, 0.010], [0.010, 0.013, 0.017, 0.020, 0.022, 0.022, 0.017, 0.013, 0.011],
                'bullet_black', 18, 22, power=2.2)
    push(node, (-0.158, 0, 0.128), (0.012, 0.010, 0.012), (0.006, 0, -0.012))
    node.bind('petiole', 'abdomen', lambda c: smooth((c[:, 0] + 0.214) / 0.022))
    cuts = [-0.288, -0.342, -0.380, -0.404]
    gaster = body([-0.428, -0.422, -0.404, -0.372, -0.334, -0.302, -0.288, -0.268, -0.238, -0.214, -0.204, -0.200],
                  [0.142, 0.142, 0.143, 0.146, 0.149, 0.149, 0.148, 0.148, 0.148, 0.147, 0.146, 0.146],
                  [0.004, 0.012, 0.027, 0.049, 0.064, 0.066, 0.060, 0.063, 0.052, 0.030, 0.016, 0.006],
                  [0.004, 0.011, 0.025, 0.046, 0.060, 0.061, 0.055, 0.058, 0.047, 0.026, 0.014, 0.006],
                  [0.004, 0.011, 0.025, 0.044, 0.056, 0.057, 0.052, 0.054, 0.044, 0.026, 0.014, 0.006], 'bullet_gaster', 28, 38, sharp=around(cuts))
    cuticle('bullet_gaster', '#1d0d08', '#070302', '#4a2110', rough=0.36, pits=0.4, silk=('#8a5426', 0.30), lips=along(gaster, cuts), hem='#7a3a16', hems=0.7, team=True)
    plates(gaster, cuts, depth=0.055)
    gaster.bind('abdomen', 'ab2', lambda c: smooth((c[:, 0] + 0.320) / 0.05)).set(team=saddle(-0.284, -0.214, 0.146, 0.016, 0.028))
    # Head: a rounded box with long cheeks and bulging eyes at mid-length.
    head = body([0.106, 0.112, 0.126, 0.152, 0.182, 0.212, 0.238, 0.254, 0.260],
                [0.162, 0.162, 0.161, 0.158, 0.153, 0.147, 0.141, 0.138, 0.137],
                [0.012, 0.038, 0.060, 0.071, 0.072, 0.066, 0.054, 0.040, 0.014],
                [0.010, 0.026, 0.039, 0.046, 0.044, 0.036, 0.025, 0.016, 0.006],
                [0.010, 0.024, 0.036, 0.043, 0.042, 0.037, 0.029, 0.020, 0.007], 'bullet_head', 30, 32, power=2.45).bind('head')
    push(head, (0.110, 0, 0.180), (0.024, 0.024, 0.04), (0.007, 0, -0.005))
    push(head, (0.122, 0.044, 0.180), (0.030, 0.026, 0.04), (-0.006, 0.002, 0.004))
    push(head, (0.206, 0.022, 0.186), (0.026, 0.010, 0.02), (0, 0, 0.0085))
    push(head, (0.206, 0.042, 0.182), (0.024, 0.012, 0.02), (0, 0, -0.0065))
    push(head, (0.254, 0, 0.152), (0.016, 0.028, 0.02), (0.007, 0, 0.005))
    for p in (thorax, node, gaster, head):
        p.set(aux=0.12)                                         # a breath of oil on the black
    m.add(thorax, node, gaster, head)
    bug.eyes(m, (0.172, 0.0665, 0.170), (0.0165, 0.0110, 0.0145), 'ant_eye', segs=16, rings=10, tilt=14)
    hinge = (0.246, 0.043, 0.134)
    m.bone_pair('jaw_l', 'head', hinge)
    m.pair(shears(hinge, 0.094, 'bullet_jaw', [0.42, 0.46, 0.46, 0.36, 0.20, 0.02], bow=0.017, tip=-0.004, teeth=6, thick=0.27, drop=0.014, tooth=0.08, first=0.34),
           ball((0.246, 0.044, 0.136), (0.015, 0.016, 0.014), 'bullet_jaw', 8, 6).bind('head'))
    feeler(m, (0.214, 0.030, 0.182), (0.256, 0.124, 0.244), (0.406, 0.196, 0.166), 0.0066, 'bullet_leg', 'bullet_head', beads=11, club=1.10, droop=(0.012, 0.014, 0.030), bow=(0.0, 0.004, 0.006))
    limbs(m, [((0.074, 0.024, 0.140), (0.090, 0.056, 0.114), (0.158, 0.160, 0.236), (0.238, 0.246, 0.068), (0.300, 0.294, 0.0052)),
              ((0.002, 0.022, 0.134), (0.006, 0.054, 0.108), (0.004, 0.184, 0.246), (0.012, 0.302, 0.070), (0.022, 0.376, 0.0052)),
              ((-0.074, 0.020, 0.132), (-0.080, 0.050, 0.106), (-0.160, 0.172, 0.254), (-0.286, 0.270, 0.070), (-0.354, 0.324, 0.0052))],
          0.0148, 'bullet_leg', thick=(1, 0.96, 1.08), hair=('hair_gold', 0.024, 38), rng=rng, coxa=1.45, swell=1.2, spur=1.8, bristle=3)
    # The sting: sheath always out a little, the lancet slides.
    m.add(tube([(-0.420, 0, 0.142), (-0.434, 0, 0.1405)], [0.0092, 0.0062], 'bullet_leg', 8, 5).bind('ab2'),
          spike((-0.392, 0, 0.142), (-0.458, 0, 0.134), 0.0058, 'bullet_sting', 7, (0, 0, 0.004), 7, power=0.75).bind('sting'))
    bug.fuzz(m, gaster, 215, 0.036, 'hair_gold', rng, width=0.05)
    bug.fuzz(m, thorax, 110, 0.030, 'hair_gold', rng, width=0.05)
    bug.fuzz(m, node, 25, 0.028, 'hair_gold', rng, width=0.05)
    bug.fuzz(m, head, 110, 0.024, 'hair_gold', rng, lean=(0.4, 0, 0.1), width=0.05)

    # Tier 2, Elder Bullet Ant: horned shoulders, a spined crest from brow to waist, horn shears.
    soft = lambda c: smooth((c[:, 0] + 0.320) / 0.05)
    m.add(plate(head, 0.112, 0.204, 0.154, [42, 64, 60, 44, 14], 'ant_scute', lift=0.0045, thick=0.0045, rows=9, cols=11, keel=0.004, fan=(0.156, 0.35)).bind('head').set(variant=16),
          plate(thorax, -0.108, -0.010, 0.146, [34, 62, 66, 60, 40], 'ant_scute', lift=0.007, thick=0.005, rows=8, cols=9, keel=0.006).bind('thorax').set(variant=16),
          plate(gaster, -0.340, -0.292, 0.146, [44, 70, 74, 68], 'ant_scute', lift=0.007, thick=0.005, rows=6, cols=11, keel=0.005).bind('abdomen', 'ab2', soft).set(variant=16),
          plate(gaster, -0.379, -0.346, 0.146, [30, 60, 66, 62], 'ant_scute', lift=0.007, thick=0.005, rows=5, cols=11, keel=0.005).bind('ab2').set(variant=16))
    thorns(m, [((0.072, 0.052, 0.196), (0.080, 0.118, 0.250), 0.0125, (0.012, 0.010, 0)), ((-0.088, 0.022, 0.180), (-0.142, 0.054, 0.234), 0.0098, (0.005, 0, 0.010))], 'ant_thorn', 'thorax', 16)
    thorns(m, [((-0.168, 0, 0.198), (-0.206, 0, 0.262), 0.0105, (0.006, 0, 0.008))], 'ant_thorn', 'petiole', 16)
    m.pair(shears((0.248, 0.043, 0.134), 0.104, 'bullet_horn', [0.46, 0.52, 0.52, 0.42, 0.24, 0.02], bow=0.020, tip=-0.005, teeth=7, thick=0.34, drop=0.016, tooth=0.11, first=0.30).set(variant=16))
    Bullet(m, stride=0.46, lift=0.055, jaws=28, lunge=0.08).clips(attack=1.0)
    return m
