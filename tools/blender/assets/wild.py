"""Fliers, singers and wild things: Cicada, Hornet, Orchid Mantis, Aphid,
Woodlouse, Hornworm, Wolf Spider, Assassin Bug."""
import math
import bpy
import numpy as np
from instar import bug, mats
from instar.geom import (Model, around, ball, body, curve, fbm, frames, hairs, loft, plates, rot,
                         sheet, smooth, spike, tube, unit, v3)
from instar.mats import material
from instar.registry import asset
from instar.rig import UP, basis, bump, gait, key, wave

TAU = math.tau


# ------------------------------------------------------------------ markings drawn with numpy

def paint(g, name, draw, u, v, lo, hi, px=(900, 600)):
    """Sample a drawing at sockets (u, v). draw(U, V) returns one to three masks
    over the box lo..hi; they come back as sockets."""
    w, h = px
    U, V = np.meshgrid(lo[0] + (np.arange(w) + 0.5) / w * (hi[0] - lo[0]), lo[1] + (np.arange(h) + 0.5) / h * (hi[1] - lo[1]))
    got = draw(U, V)
    got = got if isinstance(got, (tuple, list)) else (got,)
    a = np.zeros((h, w, 4), 'f4')
    a[..., 3] = 1
    for i, k in enumerate(got):
        a[..., i] = np.clip(k, 0, 1)
    im = bpy.data.images.new(name, w, h, alpha=True, float_buffer=True, is_data=True)
    im.pixels.foreach_set(a.ravel())
    n = g.node('ShaderNodeTexImage', interpolation='Cubic', extension='EXTEND')
    n.image = im
    g.link(g.vec((u - lo[0]) * (1 / (hi[0] - lo[0])), (v - lo[1]) * (1 / (hi[1] - lo[1]))), n.inputs['Vector'])
    out = g.xyz(mats.S(g, n.outputs['Color']))
    return out[:len(got)] if len(got) > 1 else out[0]


def near(U, V, pts):
    """Distance from every texel to a polyline, and the place along it (0..1)."""
    pts = np.asarray(pts, float)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    best, along = np.full(U.shape, 1e9), np.zeros(U.shape)
    for i, (a, b) in enumerate(zip(pts[:-1], pts[1:])):
        d = b - a
        t = np.clip(((U - a[0]) * d[0] + (V - a[1]) * d[1]) / max(d @ d, 1e-12), 0, 1)
        q = np.hypot(U - a[0] - t * d[0], V - a[1] - t * d[1])
        along = np.where(q < best, (L[i] + t * (L[i + 1] - L[i])) / L[-1], along)
        best = np.minimum(q, best)
    return best, along


def ink(d, half, soft):
    """1 where the distance d is within `half`, fading out over `soft`."""
    return 1 - smooth((d - half) / soft + 0.5)


def oval(U, V, at, r, deg=0.0):
    """Normalised radius in a turned ellipse: 0 in the middle, 1 on the rim."""
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    x, y = U - at[0], V - at[1]
    return np.hypot((x * c + y * s) / r[0], (y * c - x * s) / r[1])


# ------------------------------------------------------------------ anatomy

def bristle(name, root, tip, length):
    """Hair that runs from root to tip colour over its own length in tiles;
    mats.hair takes 0.07 for it, more than most hairs here have. All hairs of a
    part share one island, so without `ao` the shadow of one chance hair would
    lie on the whole coat."""
    def fn(g):
        _, v = g.uv()
        return dict(color=g.mix((v * (1 / length)).sat(), root, tip), rough=0.6, ao=0.001)
    return mats.define(name, 'hair', fn)


bristle('hair_wisp', '#a79a68', '#f2ebd2', 0.013)       # the clear hairs of soft and green things
bristle('hair_silver', '#4d5038', '#aeb096', 0.015)     # the down of a cicada


def blend(x0, x1, axis=0):
    """Bone weight rising from 0 to 1 between x0 and x1."""
    return lambda c: smooth((c[:, axis] - x0) / (x1 - x0))


def spine_of(part):
    """Centre of the ring each vertex of an X-wise loft belongs to."""
    x = np.round(part.co[:, 0], 6)
    ctr = part.co.copy()
    for k in np.unique(x):
        ctr[x == k] = part.co[x == k].mean(0)
    return ctr


def pinch(part, cuts, depth=0.05, width=0.012, top=1.0, belly=1.0, swell=0.0):
    """Creases between the rings of a soft body lofted along X, deepest on the
    flanks: `top` and `belly` scale them there. `swell` plumps the rings."""
    ctr = spine_of(part)
    x, o = part.co[:, 0], part.co - ctr
    f = np.zeros(len(x))
    for c in cuts:
        f = np.maximum(f, np.exp(-((x - c) / width) ** 2))
    up = unit(o)[:, 2]
    k = 1 + (top - 1) * np.clip(up, 0, 1) ** 1.5 + (belly - 1) * np.clip(-up, 0, 1) ** 1.5
    inside = (x > min(cuts)) & (x < max(cuts))
    part.co = ctr + o * (1 - depth * f * k + swell * (1 - f) * inside * (1 - np.abs(up)))[:, None]
    return part


def limbs(m, joints, mat, fem, tib, tar, body='thorax', names=('fore', 'mid', 'hind'), foot=None, segs=8, bow=0.5,
          sag=0.35, claws=1.6, hair=None, spines=None, rng=None, coxa=1.5, beads=4, knee=0.95, rings=10):
    """Mirrored walking legs. fem, tib, tar: thickness profile from base to tip,
    one list for all pairs or a list per pair. spines = (mat, length, count,
    radius) in two rows down the tibia; hair = (mat, length, count per leg), or several.
    beads=0 gives a smooth last segment that carries spines and hair as well."""
    per = lambda r, i: r[i] if np.ndim(r[0]) else r
    foot = foot or mat
    for i, (name, q) in enumerate(zip(names, joints)):
        h, k, a, e = (np.asarray(p, float) for p in q)
        F, T, X = per(fem, i), per(tib, i), per(tar, i)
        bod = body if isinstance(body, str) else body[i]
        m.leg_pair(name, h, k, a, e, bod)
        fb, tb, sb = f'{name}_l_f', f'{name}_l_t', f'{name}_l_s'
        up = v3(0, 0, 1)
        t = np.linspace(0, 1, 5)[:, None]
        femur = tube(h + (k - h) * t + up * np.sin(t * math.pi) * bow * max(F), F, mat, segs, rings).bind(fb)
        ax = unit(a - k)
        out_ = unit(np.cross(ax, np.cross(up, ax)))              # outer face of the shin
        tibia = tube(k + (a - k) * t + out_ * np.sin(t * math.pi) * sag * max(T), T, mat, segs, rings).bind(tb)
        parts = [ball(h, (F[0] * coxa, F[0] * coxa * 0.9, F[0] * coxa), mat, 8, 6).bind(fb, bod, lambda c: np.full(len(c), 0.6)).set(lod=1),
                 femur, ball(k, max(F[-1], T[0]) * knee, mat, 7, 5).bind(tb, fb, lambda c: np.full(len(c), 0.5)).set(lod=1), tibia]
        # Tarsus: a string of beads that settles onto the ground.
        n = beads * 3 + 1 if beads else rings
        s = np.linspace(0, 1, n)
        path = a + (e - a) * s[:, None] + up * (np.sin(s * math.pi) * max(X) * 0.8)[:, None]
        rad = np.interp(s, np.linspace(0, 1, len(X)), X) * (np.where(np.arange(n) % 3, 1.0, 0.7) if beads else 1)
        toe = tube(path, rad, foot, 6 if beads else segs, n).bind(sb)
        parts.append(toe)
        if claws:
            d = unit((e - a) * (1, 1, 0))
            w = v3(-d[1], d[0], 0)
            r = max(X) if beads else X[-1] * 1.4
            for c in (1, -1):
                parts.append(spike(e - d * r * 0.3, e + d * r * 1.6 * claws + w * c * r * 0.9 * claws - up * r * 0.3, r * 0.45, foot, 4, up * r * 0.8, 4).bind(sb).set(lod=1))
        rows = [(k, a, tb, tibia, T)] + ([] if beads else [(a, e, sb, toe, X)])
        if spines:
            sm, sl, cnt, sr = spines
            for p0, p1, bone, _, R in rows:
                ax = unit(p1 - p0)
                o = unit(np.cross(ax, np.cross(up, ax)))
                side = unit(np.cross(ax, o))
                for j in range(cnt):
                    u = 0.18 + 0.72 * j / max(cnt - 1, 1)
                    w = unit(-o * 0.6 + side * (0.9 if j % 2 else -0.9) + ax * 0.8)
                    p = p0 + (p1 - p0) * u + w * np.interp(u, np.linspace(0, 1, len(R)), R) * 0.5
                    parts.append(spike(p, p + w * sl * (1.15 - 0.4 * u), sr, sm, 4, ax * sl * 0.08, 3).bind(bone).set(lod=1))
        rows = [(h, k, fb, femur, F)] + rows
        for hm, hl, cnt in ([hair] if isinstance(hair, tuple) else hair or []):
            for p0, p1, bone, prt, _ in rows:
                P, N, _ = prt.sample(cnt // len(rows), rng)
                parts.append(hairs(P, N, [bone] * len(P), hl, hl * 0.07, hm, rng, lean=unit(p1 - p0) * 0.5))
        m.pair(*parts)


def lowest(p, parts):
    """Height of the lowest vertex of `parts` in a pose."""
    R, T, S = p.solve()
    ix = {b[0]: i for i, b in enumerate(p.m.bones)}
    z = []
    for q in parts:
        for b, w in ((q.b0, q.w0), (q.b1, 1 - q.w0)):
            k = np.array([ix[n] for n in b])
            z.append((np.einsum('nj,nj->n', R[k][:, 2], q.co) * S[k] + T[k][:, 2]) * w)
    n = len(z) // 2
    return min(float((z[2 * i] + z[2 * i + 1]).min()) for i in range(n))


def ground(p, parts, bone='thorax', share=1.0, sink=0.004):
    """Let the body lie on the ground: shift `bone` until its lowest point touches."""
    p.shift(bone, z=-(lowest(p, parts) + sink) * share)
    return p


def reach(p, leg, toe, pole=(0, 0, 1), foot=None):
    """Bend a leg to an absolute spot in the body's own frame, knee towards
    `pole`, tarsus along `foot` (rest direction if None). Left-hand numbers:
    right legs mirror them. For feet that are off the ground."""
    _, (h, k, a, e) = p.m.legs[leg]
    s = v3(1, 1 if h[1] >= 0 else -1, 1)
    toe, pole = np.asarray(toe, float) * s, unit(np.asarray(pole, float) * s)
    way = e - a if foot is None else unit(np.asarray(foot, float) * s) * np.linalg.norm(e - a)
    l1, l2 = np.linalg.norm(k - h), np.linalg.norm(a - k)
    d = toe - way - h
    q = np.linalg.norm(d)
    dn = d / max(q, 1e-9)
    q = min(max(q, abs(l1 - l2) * 1.02 + 1e-5), (l1 + l2) * 0.999)
    pole = unit(pole - dn * (pole @ dn))
    c = min(max((l1 * l1 + q * q - l2 * l2) / (2 * l1 * q), -1), 1)
    knee = h + dn * l1 * c + pole * l1 * math.sqrt(1 - c * c)
    n1 = np.cross(dn, pole)
    m0 = np.cross(k - h, a - k)
    n0 = np.cross(a - h, UP)
    m0 = n0 if np.linalg.norm(m0) < 1e-7 else m0 * (1 if m0 @ n0 >= 0 else -1)
    rf = basis(knee - h, n1) @ basis(k - h, m0).T
    rt = basis(h + dn * q - knee, n1) @ basis(a - k, m0).T
    r, w = unit(e - a), unit(way)
    ax = np.cross(r, w)
    n = np.linalg.norm(ax)
    rs = rot(ax, math.degrees(math.atan2(n, r @ w))) if n > 1e-6 else np.eye(3)
    p.R[leg + '_f'], p.R[leg + '_t'], p.R[leg + '_s'] = rf, rf.T @ rt, rt.T @ rs
    p.feet.pop(leg, None)
    return p


def between(a, b, k):
    """Rotation part way from a to b."""
    d = b @ a.T
    ang = math.degrees(math.acos(min(max((np.trace(d) - 1) / 2, -1), 1)))
    ax = v3(d[2, 1] - d[1, 2], d[0, 2] - d[2, 0], d[1, 0] - d[0, 1])
    return a if ang < 1e-4 or np.linalg.norm(ax) < 1e-9 else rot(ax, ang * k) @ a


def fold(p, c, tuck, pole=(0, 1, -0.1), foot=(0.1, -0.8, -0.6), only=None, twitch=0.0, t=0.0):
    """Life leaves the legs: c runs 0..1 from standing to drawn in under the
    body. tuck(leg, hip, toe) gives the final toe in the body's own frame."""
    c = float(c)
    for i, (leg, (_, q)) in enumerate(p.m.legs.items()):
        if only and leg not in only:
            continue
        s = v3(1, 1 if q[0][1] >= 0 else -1, 1)
        hip, toe, way = q[0] * s, q[3] * s, unit((q[3] - q[2]) * s)
        at = toe + (np.asarray(tuck(leg, hip, toe), float) - toe) * c + v3(0, 0, twitch * math.sin(t * 70 + i * 2.1))
        reach(p, leg, at, v3(0, 0, 1) * (1 - c) + np.asarray(pole, float) * c, way * (1 - c) + np.asarray(foot, float) * c)
    return p


def lay(p, leg, toe, pole, foot, body=None):
    """reach() towards a spot in the world, for limbs that end up on the ground."""
    j = {b[0]: i for i, b in enumerate(p.m.bones)}[p.m.legs[leg][0]]
    R, T, S = (x[j] for x in body or p.solve())
    s = v3(1, 1 if p.m.legs[leg][1][0][1] >= 0 else -1, 1)
    return reach(p, leg, R.T @ (np.asarray(toe, float) - T) / S * s, R.T @ np.asarray(pole, float) * s, R.T @ np.asarray(foot, float) * s)


def clear(p, share=1.0, skin=0.010):
    """Whatever of a slack leg would lie under the ground lies on it instead:
    toe and ankle rise to the surface, the knee swings up no more than it must.
    Call it last, once the body rests where it should."""
    if share <= 0:
        return p
    now = R, T, S = p.solve()
    ix = {b[0]: i for i, b in enumerate(p.m.bones)}
    spot = lambda bone, x: S[ix[bone]] * R[ix[bone]] @ x + T[ix[bone]]
    up = lambda x: x + UP * max(skin - x[2], 0) * share
    for leg, (bod, (h, k, a, e)) in p.m.legs.items():
        if leg in p.feet:
            continue
        H, K, A, E = spot(bod, h), spot(leg + '_f', k), spot(leg + '_t', a), spot(leg + '_s', e)
        if min(K[2], A[2], E[2]) >= skin:
            continue
        bend, low = unit(K - (H + A) / 2), min(up(K)[2], skin)

        def knee(w):
            lay(p, leg, up(E), bend * (1 - w) + UP * w, up(E) - up(A), now)
            return spot(bod, h + p.R[leg + '_f'] @ (k - h))[2]
        lo, hi = 0.0, 1.0
        if knee(0.0) < low:
            for _ in range(12):
                mid = (lo + hi) / 2
                lo, hi = (lo, mid) if knee(mid) >= low else (mid, hi)
            knee(hi)
    return p


# ------------------------------------------------------------------ aphid

APHID_CUTS = [-0.232, -0.186, -0.138, -0.090, -0.043, 0.004, 0.066, 0.122]


def aphid_marks(U, V):
    """Seen through the skin: the dark gut, and unborn daughters with red eyes."""
    gut = ink(near(U, V, [(-0.25, 0), (0.17, 0)])[0], 0.020 + 0.009 * np.sin(U * 70) + 0.006 * np.sin(U * 163), 0.045)
    young, spots = np.zeros(U.shape), np.zeros(U.shape)
    for i, (x, y, a) in enumerate([(-0.205, 0.050, 40), (-0.160, 0.098, 20), (-0.150, 0.046, 12), (-0.105, 0.128, 8), (-0.098, 0.070, -6),
                                   (-0.050, 0.110, -14), (-0.045, 0.055, 4), (0.012, 0.085, -20), (0.020, 0.040, -10)]):
        young = np.maximum(young, 1 - smooth(oval(U, V, (x, y), (0.027, 0.017), a) * 1.6 - 0.5))
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        for k in (-1, 1):
            spots = np.maximum(spots, ink(np.hypot(U - x - 0.015 * c + k * 0.006 * s, V - y - 0.015 * s - k * 0.006 * c), 0.0020, 0.003))
    return gut, young, spots


@material('aphid_skin', 'soft')
def aphid_skin(g):
    x, y, z = g.xyz()
    _, ny, nz = g.normal()
    big, fine, grain = g.noise(8, 4, 0.55), g.noise(48, 5, 0.65), g.noise(230, 2, 0.5)
    gut, young, spots = paint(g, 'aphid', aphid_marks, x + (big - 0.5) * 0.03, y.abs() + (g.noise(9, 3, seed=4) - 0.5) * 0.03, (-0.36, 0), (0.34, 0.2), (900, 280))
    # Pale and yellow where light comes through the flanks, deep green over the gut.
    col = g.ramp(big * 0.65 + fine * 0.35, (0.28, '#5c8a1a'), (0.5, '#86b02c'), (0.72, '#b0cf52'))
    col = g.mix((ny.abs() - 0.45).sat() * 0.7, col, '#cfdc7c')
    up = (nz * 1.2 + 0.1).sat()
    col = g.mix(young * 0.6 * up, col, '#4d7a16')
    col = g.mix(gut * 0.8 * up, col, '#2c5510')
    col = g.mix(spots * 0.8 * up, col, '#6a150c')
    # A dusting of wax, thickest in the folds.
    dust = (g.noise(24, 7, 0.8, seed=2) - 0.50).step(0.0, 0.16)
    crease = g.ao(0.030).step(0.45, 0.95).inv()
    col = g.mix(crease * 0.45, col, '#436415')
    col = g.mix((dust * 0.20 + crease * dust * 0.4).sat(), col, '#e6edc4')
    t = (g.attr('team') + (fine - 0.5) * 0.9 + (big - 0.5) * 0.7).step(0.40, 0.56) * (1 - dust * 0.35)
    return dict(color=col, rough=(0.34 + (fine - 0.5) * 0.35 + dust * 0.22).max(0.12), height=fine * 0.0022 + grain * 0.0006 + big * 0.004, team=t * 0.9)


@material('aphid_limb', 'soft')
def aphid_limb(g):
    """Pale and glassy, darkening at each joint."""
    _, v = g.span()
    fine = g.noise(70, 4, 0.6)
    joint = (v - 0.5).abs().step(0.36, 0.5)
    col = g.ramp(fine, (0.25, '#86983a'), (0.55, '#a9bb5c'), (0.8, '#ccd88e'))
    col = g.mix(joint * 0.8, col, '#3f3c18')
    return dict(color=col, rough=0.38 + (fine - 0.5) * 0.3, height=fine * 0.0012)


mats.chitin('aphid_tip', '#3a3a1c', '#17160a', '#6d6a34', rough=0.4, mottle=0.5)
mats.eye('aphid_eye', '#4a0c08', '#a83420', facets=800)


class Grazer(bug.Walker):
    """The aphid: rolls from foot to foot, dips her tail, is in no hurry."""

    def idle(self, p, t):
        p.shift('thorax', z=0.004 * wave(t, 1), x=0.006 * wave(t, 1, 0.3))
        p.roll('thorax', 1.8 * wave(t, 1, 0.1)).pitch('thorax', 1.5 * wave(t, 1, 0.55))
        p.pitch('abdomen', 2.4 * wave(t, 2, 0.2) - 4 * bump(t, 0.55, 0.8)).size('abdomen', 1 + 0.014 * wave(t, 2, 0.1))
        p.yaw('head', 6 * wave(t, 1, 0.2)).pitch('head', 4 * wave(t, 1, 0.7))
        self.feel(p, t, 0.9)
        k = bump(t, 0.56, 0.78)                 # now and then a hind leg shakes itself
        if k:
            p.foot('hind_l', dx=-0.02 * k + 0.012 * k * math.sin(t * 90), dy=0.03 * k, dz=0.05 * k)
        p.stand()

    def walk(self, p, t):
        super().walk(p, t)
        p.roll('thorax', 3.2 * wave(t, 1, 0.3))
        p.yaw('abdomen', 2.0 * wave(t, 1, 0.45))

    def death(self, p, t):
        """Legs give way, she tips onto her side and goes slack."""
        c = key(t, (0, 0), (0.25, 0.1), (0.7, 1), (1, 1))
        p.roll('thorax', key(t, (0, 0), (0.15, -7), (0.5, 108), (0.62, 98), (0.75, 104), (1, 103)))
        p.pitch('thorax', key(t, (0, 0), (0.5, -5), (1, -3))).yaw('thorax', 14 * c)
        p.pitch('abdomen', -9 * c).size('abdomen', 1 - 0.07 * key(t, (0, 0), (0.5, 0), (1, 1)))
        p.pitch('head', -16 * c)
        for s in 'lr':
            p.pitch(f'ant_{s}_a', -20 * c).yaw(f'ant_{s}_b', (24 if s == 'l' else -24) * c).pitch(f'ant_{s}_b', -22 * c)
        fold(p, c, lambda leg, hip, toe: v3(hip[0] + (toe[0] - hip[0]) * 0.4, 0.045, hip[2] - 0.165), twitch=0.05 * (1 - c) * c, t=t)
        ground(p, self.m.trunk, share=key(t, (0, 0), (0.15, 0.05), (0.45, 1), (1, 1)))
        clear(p, smooth(t / 0.15), 0.008)


@asset('aphid', 'units')
def aphid():
    rng = np.random.default_rng(4)
    m = Model('aphid', tris=(11500, 2700, 850))
    m.bone('thorax', 'root', (0.09, 0, 0.195))
    m.bone('abdomen', 'thorax', (0.03, 0, 0.20))
    m.bone('head', 'thorax', (0.185, 0, 0.197))

    trunk = body([-0.290, -0.275, -0.225, -0.135, -0.04, 0.06, 0.135, 0.19, 0.205],
                 [0.240, 0.240, 0.229, 0.215, 0.206, 0.200, 0.198, 0.197, 0.197],
                 [0.0, 0.050, 0.125, 0.172, 0.166, 0.130, 0.100, 0.078, 0.0],
                 [0.0, 0.042, 0.106, 0.140, 0.131, 0.100, 0.077, 0.058, 0.0],
                 [0.0, 0.040, 0.096, 0.124, 0.116, 0.084, 0.060, 0.046, 0.0], 'aphid_skin', 32, 40, power=2.12, sharp=around(APHID_CUTS, 0.005))
    pinch(trunk, APHID_CUTS, 0.045, 0.0085, top=0.3, belly=0.5, swell=0.018)
    trunk.deform(lambda c: c + (fbm(c, 9, 3, 2) * 0.004)[:, None] * unit(c - (-0.05, 0, 0.21)))
    trunk.bind('thorax', 'abdomen', blend(-0.03, 0.09))
    # The dab: one loose stroke across the back, a little off centre.
    trunk.set(team=lambda c: smooth(1.5 - near(c[:, 0] + c[:, 1] * 0.25, c[:, 1], [(-0.118, -0.062), (-0.096, 0.0), (-0.066, 0.074)])[0] / (0.042 + 0.10 * np.clip(c[:, 1] + 0.05, 0, 0.12))) * (c[:, 2] > 0.23))
    head = body([0.168, 0.176, 0.205, 0.240, 0.266, 0.282], [0.198, 0.198, 0.199, 0.200, 0.201, 0.202],
                [0.030, 0.071, 0.080, 0.073, 0.056, 0.022], [0.020, 0.050, 0.056, 0.050, 0.036, 0.012],
                [0.020, 0.040, 0.046, 0.042, 0.032, 0.012], 'aphid_skin', 22, 16, power=2.2)
    head.deform(lambda c: c - np.stack([smooth(1 - np.abs(c[:, 1]) / 0.03) * smooth((c[:, 0] - 0.25) / 0.03) * 0.010, 0 * c[:, 0], 0 * c[:, 0]], 1))
    head.bind('head')
    m.add(trunk, head)
    m.trunk = [trunk, head]
    bug.eyes(m, (0.230, 0.070, 0.207), (0.017, 0.010, 0.017), 'aphid_eye', segs=11, rings=7)
    m.pair(ball((0.212, 0.074, 0.214), 0.0055, 'aphid_eye', 7, 5).bind('head').set(lod=0),
           ball((0.272, 0.036, 0.212), (0.022, 0.018, 0.018), 'aphid_skin', 10, 7).bind('head'))
    bug.antenna(m, (0.286, 0.042, 0.219), (0.306, 0.057, 0.237), (0.505, 0.230, 0.225), 0.0058, 'aphid_limb', club=0.5,
                beads=11, droop=(0.0, 0.0, 0.062), tip_mat='aphid_limb')
    m.add(tube([(0.262, 0, 0.170), (0.235, 0, 0.125), (0.170, 0, 0.100)], [0.015, 0.012, 0.005], 'aphid_limb', 8, 8).bind('head'))

    # Cornicles, tail and the sweet beads everyone keeps her for.
    pipe = tube([(-0.150, 0.082, 0.312), (-0.178, 0.101, 0.362), (-0.218, 0.124, 0.402)], [0.022, 0.0120, 0.0105, 0.0125], 'aphid_limb', 10, 11).bind('abdomen')
    lip = tube([(-0.211, 0.120, 0.396), (-0.224, 0.1275, 0.408)], [0.0130, 0.0150], 'aphid_tip', 10, 3).bind('abdomen')
    bead = ball((-0.229, 0.131, 0.414), 0.0135, 'honeydew', 10, 7).bind('abdomen')
    m.pair(pipe, lip, bead)
    m.add(tube([(-0.268, 0, 0.250), (-0.315, 0, 0.266), (-0.350, 0, 0.294)], [0.030, 0.018, 0.009], 'aphid_skin', 10, 8).bind('abdomen'))
    m.add(ball((-0.359, 0, 0.309), (0.030, 0.029, 0.028), 'honeydew', 14, 9).bind('abdomen'))

    limbs(m, [((0.140, 0.052, 0.150), (0.205, 0.168, 0.245), (0.305, 0.238, 0.030), (0.338, 0.255, 0.004)),
              ((0.080, 0.064, 0.140), (0.092, 0.222, 0.258), (0.108, 0.338, 0.030), (0.114, 0.372, 0.004)),
              ((0.015, 0.064, 0.135), (-0.092, 0.228, 0.282), (-0.262, 0.342, 0.030), (-0.292, 0.362, 0.004))],
          'aphid_limb', [0.0105, 0.0125, 0.0100, 0.0078], [0.0070, 0.0062, 0.0056, 0.0060], [0.0056, 0.0046], foot='aphid_tip',
          hair=('hair_wisp', 0.017, 26), rng=rng, coxa=1.9)
    bug.fuzz(m, trunk, 190, 0.017, 'hair_wisp', rng, keep=lambda p, n: n[:, 2] > -0.3)
    bug.fuzz(m, head, 50, 0.016, 'hair_wisp', rng, lean=(0.4, 0, 0.1))
    Grazer(m, stride=0.27, lift=0.040, bob=0.008).clips(idle=4.8, attack=0, work=0, death=1.4)
    return m


# ------------------------------------------------------------------ hornworm

# Segment borders from head to tail: T1 T2 T3 A1..A8 and the anal plate.
WORM_X = [0.458, 0.405, 0.345, 0.275, 0.190, 0.105, 0.020, -0.065, -0.150, -0.235, -0.318, -0.395, -0.475]
WORM_C = [(a + b) / 2 for a, b in zip(WORM_X, WORM_X[1:])]
WORM_BONES = ['head', 't2', 't3', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8']
WORM_AT = [0.475, 0.405, WORM_C[2], *WORM_C[3:10], -0.375]


def worm_marks(U, V):
    """Along the body (U) and round it (V: 0 back, 1 belly): white slashes, their
    dark upper edge, the pale wash below."""
    white, dark, pale = (np.zeros(U.shape) for _ in range(3))
    for i, c in enumerate(WORM_C[3:10]):
        k = np.array([(c + 0.040, 0.70), (c + 0.014, 0.58), (c - 0.030, 0.42), (c - 0.080, 0.24), (c - 0.122, 0.105)]) * (1, 0.36)
        d, s = near(U, V * 0.36, k)
        w = 0.0085 * np.sin(np.pi * np.clip(s * 0.94 + 0.05, 0, 1)) ** 0.7 * (1.35 if i == 6 else 1)
        white = np.maximum(white, ink(d, w, 0.005))
        d, s = near(U, V * 0.36, k + (0.011, -0.005))
        dark = np.maximum(dark, ink(d, 0.0060 * np.sin(np.pi * np.clip(s, 0, 1)) ** 0.6, 0.006))
        d, s = near(U, V * 0.36, k + (-0.016, 0.006))
        pale = np.maximum(pale, ink(d, 0.004, 0.036) * np.sin(np.pi * np.clip(s, 0, 1)) ** 0.5)
    return white, dark * (1 - white), pale


def worm_holes(U, V):
    """Spiracles: dark slit, cream ring, yellow halo."""
    slit, ring, halo = (np.zeros(U.shape) for _ in range(3))
    for c in [WORM_C[0], *WORM_C[3:11]]:
        r = oval(U, V * 0.36, (c + 0.004, 0.545 * 0.36), (0.0075, 0.0125), 8)
        slit = np.maximum(slit, 1 - smooth((r - 0.62) * 5 + 0.5))
        ring = np.maximum(ring, 1 - smooth((r - 1.0) * 5 + 0.5))
        halo = np.maximum(halo, 1 - smooth((r - 1.45) * 2.4 + 0.5))
    return slit, ring, halo


@material('worm_skin', 'soft')
def worm_skin(g):
    x, y, z = g.xyz()
    _, _, nz = g.normal()
    u, _ = g.span()
    w = (u - 0.5).abs() * 2
    big, fine, grain = g.noise(7, 4, 0.55), g.noise(52, 5, 0.62), g.noise(260, 2, 0.5)
    jx, jw = x + (g.noise(16, 3, seed=1) - 0.5) * 0.012, w + (g.noise(16, 3, seed=2) - 0.5) * 0.035
    white, dark, pale = paint(g, 'worm', worm_marks, jx, jw, (-0.5, 0), (0.5, 1), (1500, 520))
    slit, ring, halo = paint(g, 'worm2', worm_holes, x, w, (-0.5, 0), (0.5, 1), (1500, 520))
    col = g.ramp(big * 0.55 + fine * 0.3 + nz * 0.10 + 0.04, (0.25, '#47701c'), (0.5, '#73a034'), (0.76, '#a9c95c'))
    col = g.mix(w.step(0.45, 0.0) * 0.42, col, '#8dbb74')               # sea-green bloom along the back
    col = g.mix(w.step(0.68, 1.0) * 0.6, col, '#4f6f24')
    col = g.mix(pale * 0.45, col, '#d3e2a4')
    # Eight fine rings to every segment, each carrying a row of white grains.
    ring8 = (x * 98 + (big - 0.5) * 0.9).fract()
    groove = (ring8 - 0.5).abs().step(0.30, 0.5) * (0.35 + g.noise(13, 3, seed=5) * 1.1).sat()
    dots = g.cells(118, rand=0.75).step(0.24, 0.12) * (1 - groove) * (fine - 0.30).step(0.0, 0.2)
    col = g.mix(groove * 0.30, col, '#42681a')
    col = g.mix(dots * 0.75, col, '#e9efcf')
    col = g.mix(w.step(0.075, 0.02) * x.step(-0.36, -0.30) * 0.6, col, '#2f5f28')
    col = g.mix(dark * 0.88, col, '#17280f')
    col = g.mix(white * 0.95, col, g.ramp(fine, (0.3, '#dfe3c4'), (0.6, '#f7f6ea')))
    col = g.mix(halo * 0.7, col, '#c9c05a')
    col = g.mix(ring, col, '#efe9cd')
    col = g.mix(slit, col, '#160d0a')
    crease = g.ao(0.035).step(0.40, 0.95).inv()
    col = g.mix(crease * 0.55, col, '#5d7a22')
    col = g.mix(g.ao(0.012).step(0.5, 0.9).inv() * 0.5, col, '#2c4710')
    h = fine * 0.0020 + grain * 0.0006 + dots * 0.0016 - groove * 0.0030 + ring * 0.0025 - slit * 0.005 + white * 0.0010
    return dict(color=col, rough=(0.42 + (fine - 0.5) * 0.35 - dots * 0.05 + white * 0.1).max(0.15), height=h)


@material('worm_foot', 'soft')
def worm_foot(g):
    """Prolegs: green stockings ending in a tan sole with a rim of dark hooks."""
    _, _, z = g.xyz()
    fine = g.noise(60, 5, 0.6)
    col = g.ramp(fine, (0.3, '#54791f'), (0.6, '#84ab3c'), (0.85, '#b0cc66'))
    fold = g.noise(1, 3, 0.55, vec=g.stretch(12, 12, 90))
    col = g.mix(z.step(0.046, 0.022), col, g.ramp(fine, (0.3, '#8a7436'), (0.7, '#c9b26a')))
    col = g.mix(z.step(0.012, 0.005), col, '#3a2413')
    return dict(color=col, rough=0.45 + (fine - 0.5) * 0.3, height=fold * 0.004 + fine * 0.0015)


@material('worm_horn', 'soft')
def worm_horn(g):
    _, v = g.span()
    fine = g.noise(80, 5, 0.65)
    knob = g.cells(150, rand=0.8).step(0.42, 0.15)
    col = g.ramp(v + (fine - 0.5) * 0.3, (0.0, '#8a9a34'), (0.16, '#b0432c'), (0.6, '#b32a20'), (1.0, '#4d0e10'))
    return dict(color=g.mix(knob * 0.35, col, '#e88a62'), rough=0.38 + (fine - 0.5) * 0.3, height=knob * 0.0022 + fine * 0.001)


mats.chitin('wild_claw', '#33160c', '#100604', '#6e3a1c', rough=0.26, mottle=0.5)


def worm_face(U, V):
    """Head capsule from the front (y, z): dark cheek bars, pale forehead seam, mouth."""
    seam = np.maximum(ink(near(U, V, [(0, 0.19), (0, 0.128), (0.020, 0.094)])[0], 0.0006, 0.0022),
                      ink(near(U, V, [(0, 0.128), (-0.020, 0.094)])[0], 0.0006, 0.0022))
    bar = np.zeros(U.shape)
    for k in (-1, 1):
        d, s = near(U, V, [(k * 0.021, 0.172), (k * 0.029, 0.140), (k * 0.034, 0.098)])
        bar = np.maximum(bar, ink(d, 0.0045 * (0.5 + s), 0.005))
    return seam, bar, 1 - smooth((V - 0.082) / 0.010 + 0.5)


@material('worm_head', 'soft')
def worm_head(g):
    x, y, z = g.xyz()
    fine, big = g.noise(70, 5, 0.62), g.noise(14, 3, 0.5)
    seam, bar, mouth = paint(g, 'worm3', worm_face, y + (big - 0.5) * 0.006, z, (-0.07, 0.05), (0.07, 0.19), (420, 420))
    front = x.step(0.470, 0.492)
    col = g.ramp(big * 0.5 + fine * 0.4, (0.25, '#4f7420'), (0.5, '#7fa442'), (0.75, '#b3cb78'))
    col = g.mix(bar * front * 0.75, col, '#23340f')
    col = g.mix(seam * front * 0.8, col, '#e3e6bd')
    col = g.mix(mouth * front * 0.7, col, '#6b4a22')
    pit = g.cells(170, rand=0.9).step(0.34, 0.14)
    return dict(color=g.mix(pit * 0.3, col, '#dfe6b4'), rough=0.40 + (fine - 0.5) * 0.3, height=fine * 0.0012 + pit * 0.0008 - seam * front * 0.0016)


mats.chitin('worm_claw', '#8d5a36', '#2a120a', '#cf9a6a', rough=0.35, mottle=0.5)


class Worm:
    """Bones hang off the root one by one and are laid along a curve."""

    def __init__(self, m):
        self.m = m
        self.at = np.array([m.bones[m.bone_index(b)][2] for b in WORM_BONES])
        self.gap = np.linalg.norm(np.diff(self.at, axis=0), axis=1)

    def lay(self, p, pts, roll=0.0, size=1.0):
        """Put the bones at pts (head first), each facing along the curve. The
        up vector is carried from the tail so nothing flips past vertical."""
        pts = np.asarray(pts, float)
        way, rest = (unit(np.gradient(q, axis=0) * -1) for q in (pts, self.at))
        roll, size = np.broadcast_to(roll, len(pts)), np.broadcast_to(size, len(pts))
        up = UP
        for i in range(len(pts) - 1, -1, -1):
            b, f = WORM_BONES[i], way[i]
            up = unit(up - f * (up @ f))
            p.R[b] = rot(f, roll[i]) @ basis(f, up) @ basis(rest[i], UP).T
            p.T[b], p.S[b] = pts[i] - self.at[i], float(size[i])
        return p

    def chain(self, tail, lift, turn=None, start=None):
        """Points forward of bone index `tail` when each joint adds its lift
        (degrees up) and turn (degrees left); bones behind stay at rest."""
        pts = self.at.copy() if start is None else np.array(start, float)
        up = yaw = 0.0
        for i in range(tail - 1, -1, -1):
            up += lift[i]
            yaw += 0 if turn is None else turn[i]
            d = self.at[i] - self.at[i + 1]
            a = math.degrees(math.asin(d[2] / np.linalg.norm(d))) + up
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
            pts[i] = pts[i + 1] + np.linalg.norm(d) * v3(c * math.cos(math.radians(yaw)), c * math.sin(math.radians(yaw)), s)
        return pts

    def grope(self, p, t, k=1.0):
        """The six little legs never quite rest."""
        for i, n in enumerate(('claw1', 'claw2', 'claw3')):
            p.both(n + '_l', (1, 0, 0), k * 10 * wave(t, 2, i * 0.21))
            p.both(n + '_l', (0, 1, 0), k * 14 * wave(t, 2, i * 0.21 + 0.3))

    def idle(self, p, t):
        nod = wave(t, 1, 0.05)
        lift = np.array([-26 + 5 * wave(t, 2, 0.3), 3 + 2 * nod, 6 + 2.5 * nod, 10 + 2 * nod, 7, 0, 0, 0, 0, 0, 0])
        turn = np.array([8, 6, 5, 3, 1, 0, 0, 0, 0, 0, 0]) * wave(t, 1, 0.2)
        pts = self.chain(5, lift, turn)
        s = np.arange(len(pts))
        self.lay(p, pts, size=1 + 0.016 * np.sin(TAU * (t * 2 + s * 0.09)))
        self.grope(p, t)

    def walk(self, p, t, duty=0.60, lag=0.74, lift=0.046):
        """A hump runs from tail to head. Planted segments drift back at body speed."""
        s = (self.at[:, 0] - self.at[-1, 0]) / (self.at[0, 0] - self.at[-1, 0])
        u = (t - lag * s) % 1.0
        a = self.m.stride * duty
        w = np.clip((u - duty) / (1 - duty), 0, 1)
        dx = np.where(u < duty, a * (0.5 - u / duty), a * (smooth(w) - 0.5))
        dz = np.where(u < duty, 0, lift * np.sin(math.pi * w) ** 1.2)
        pts = self.at + np.stack([dx, 0 * dx, dz], 1)
        pts[0, 2] += 0.012
        self.lay(p, pts, size=1 + 0.035 * np.sin(math.pi * w))
        self.grope(p, t, 1.2)

    def attack(self, p, t):
        """Rears to its full height, then flails down and across at 0.4."""
        r = key(t, (0, 0), (0.24, 1), (0.31, 1), (0.40, -0.28), (0.52, -0.12), (1, 0))
        side = key(t, (0, 0), (0.24, -1), (0.31, -1.1), (0.40, 0.55), (0.55, 0.35), (1, 0))
        lift = np.array([-22 - 20 * max(r, 0), 5 + 9 * r, 6 + 16 * r, 8 + 22 * r, 5 + 22 * r, 14 * r, 0, 0, 0, 0, 0])
        turn = np.array([10, 13, 12, 9, 6, 4, 0, 0, 0, 0, 0]) * side
        pts = self.chain(6, lift, turn)
        push = key(t, (0, 0), (0.24, -0.035), (0.40, 0.055), (0.6, 0.03), (1, 0))
        pts[:, 0] += push * np.linspace(1, 0.1, len(pts)) ** 0.7
        pts[:6, 2] = np.maximum(pts[:6, 2], 0.105)
        self.lay(p, pts, roll=np.linspace(-14, 0, len(pts)) * side)
        self.grope(p, t, 2.0)

    def death(self, p, t):
        """One last heave, then it rolls over and goes slack along its side."""
        r = bump(t, 0.02, 0.42)
        c = key(t, (0, 0), (0.18, 0), (0.62, 1), (1, 1))
        lift = np.array([-22, 4, 6, 9, 6, 0, 0, 0, 0, 0, 0]) * (1 - c) + np.array([-18, 10, 15, 18, 14, 6, 0, 0, 0, 0, 0]) * r
        up = self.chain(6, lift, np.array([14, 12, 10, 6, 0, 0, 0, 0, 0, 0, 0]) * r)
        # The slack corpse: a loose hook in the ground plane.
        turn = np.radians(np.cumsum([-14, -3, 1, 4, 6, 8, 9, 9, 8, 7]))
        flat = np.zeros((11, 3))
        flat[0] = (0.40, 0.10, 0)
        for i in range(1, 11):
            flat[i] = flat[i - 1] - self.gap[i - 1] * 0.97 * v3(math.cos(turn[i - 1] - 0.45), math.sin(turn[i - 1] - 0.45), 0)
        flat[:, 0] -= flat[:, 0].mean() + 0.0
        flat[:, 1] -= flat[:, 1].mean() - 0.02
        flat[:, 2] = [0.066, 0.078, 0.092, 0.104, 0.108, 0.109, 0.109, 0.109, 0.107, 0.100, 0.086]
        lag = np.clip(c * 1.5 - np.linspace(0.5, 0, 11), 0, 1)[:, None]
        lag = lag * lag * (3 - 2 * lag)
        self.lay(p, up * (1 - lag) + flat * lag, roll=94 * lag[:, 0] + 5 * bump(t, 0.6, 0.85), size=1 - 0.05 * lag[:, 0])
        for n in ('claw1', 'claw2', 'claw3'):
            p.both(n + '_l', (1, 0, 0), -32 * c)


@asset('hornworm', 'units')
def hornworm():
    rng = np.random.default_rng(6)
    m = Model('hornworm', tris=(13800, 3000, 900))
    axis_z = lambda x: curve([-0.48, -0.40, -0.30, 0.10, 0.28, 0.40, 0.48], [0.128, 0.138, 0.150, 0.152, 0.148, 0.140, 0.132], x)
    for b, x in zip(WORM_BONES, WORM_AT):
        m.bone(b, 'root', (x, 0, float(axis_z(x))))
    xs = [-0.482, -0.470, -0.440, -0.390, -0.320, -0.20, -0.05, 0.10, 0.22, 0.30, 0.37, 0.425, 0.462, 0.470]
    half = [0.0, 0.040, 0.068, 0.090, 0.108, 0.116, 0.118, 0.118, 0.114, 0.104, 0.090, 0.076, 0.058, 0.0]
    top = [0.0, 0.026, 0.052, 0.086, 0.112, 0.120, 0.121, 0.121, 0.116, 0.104, 0.090, 0.074, 0.054, 0.0]
    bot = [0.0, 0.030, 0.050, 0.074, 0.096, 0.104, 0.106, 0.106, 0.102, 0.092, 0.080, 0.066, 0.050, 0.0]
    cuts = WORM_X[1:-1]
    trunk = body(xs, axis_z(np.array(xs)), half, top, bot, 'worm_skin', 30, 74, power=2.1, sharp=around(cuts, 0.004))
    pinch(trunk, cuts, 0.085, 0.0105, top=0.8, belly=0.9, swell=0.028)
    trunk.deform(lambda c: c + unit(c - np.stack([c[:, 0], 0 * c[:, 0], axis_z(c[:, 0])], 1)) * (fbm(c, 14, 3, 5) * 0.0030)[:, None])
    # Every vertex blends the two nearest segment bones.
    at = np.array(WORM_AT)
    i = np.clip(np.searchsorted(-at, -trunk.co[:, 0]) - 1, 0, len(at) - 2)
    names = np.array(WORM_BONES, dtype=object)
    trunk.b0, trunk.b1 = names[i], names[i + 1]
    trunk.w0 = smooth((trunk.co[:, 0] - at[i + 1]) / (at[i] - at[i + 1]))
    m.add(trunk)

    # Head capsule, tucked under the first ring, with six-lens eyes and small dark jaws.
    cap = body([0.440, 0.450, 0.470, 0.492, 0.508, 0.518], [0.126, 0.125, 0.122, 0.119, 0.116, 0.113],
               [0.020, 0.044, 0.053, 0.051, 0.038, 0.016], [0.022, 0.044, 0.053, 0.050, 0.038, 0.016],
               [0.018, 0.036, 0.045, 0.046, 0.036, 0.016], 'worm_head', 24, 18, power=2.15)
    cap.deform(lambda c: c - np.stack([smooth(1 - np.abs(c[:, 1]) / 0.012) * smooth((c[:, 0] - 0.47) / 0.03) * 0.004, 0 * c[:, 0], 0 * c[:, 0]], 1))
    m.add(cap.bind('head'))
    m.pair(*[ball((0.500 - 0.004 * abs(q), 0.036 + 0.005 * math.cos(q), 0.100 + 0.010 * math.sin(q)), 0.0034, 'eye_dark', 6, 4).bind('head').set(lod=0)
             for q in np.linspace(-1.9, 1.9, 5)])
    m.add(ball((0.510, 0, 0.088), (0.011, 0.017, 0.008), 'worm_head', 10, 6).bind('head').set(lod=1))
    m.pair(spike((0.503, 0.020, 0.086), (0.515, 0.003, 0.070), 0.0115, 'wild_claw', 6, (0.004, 0.005, 0)).bind('head'),
           tube([(0.505, 0.030, 0.090), (0.519, 0.036, 0.081)], [0.0052, 0.0022], 'worm_head', 6, 4).bind('head').set(lod=1))

    # Three pairs of real legs, little hooks folded under the chest.
    for n, b, x, y, z in (('claw1', 't2', 0.430, 0.034, 0.088), ('claw2', 't2', 0.378, 0.042, 0.080), ('claw3', 't3', 0.315, 0.048, 0.070)):
        m.bone_pair(n + '_l', b, (x, y, z))
        m.pair(tube([(x, y, z), (x + 0.006, y + 0.022, z - 0.022), (x + 0.014, y + 0.018, z - 0.050)], [0.0165, 0.0130, 0.0090, 0.0062], 'worm_claw', 8, 8).bind(n + '_l'),
               spike((x + 0.013, y + 0.0185, z - 0.047), (x + 0.017, y + 0.003, z - 0.067), 0.0062, 'wild_claw', 6, (0.004, 0.004, -0.002)).bind(n + '_l'))

    # Prolegs on A3..A6 and the claspers behind: fleshy, gripping with a ring of hooks.
    sole = lambda x, y, r, b, lean=0.0: tube([(x - lean, y * 0.72, 0.092), (x - lean * 0.4, y * 0.95, 0.050), (x, y * 1.05, 0.016), (x, y * 1.08, 0.001)],
                                             [r * 1.35, r * 0.98, r * 0.92, r * 1.16, r * 1.02], 'worm_foot', 14, 13).bind(b)
    for k, b in zip(WORM_C[5:9], ('a3', 'a4', 'a5', 'a6')):
        m.pair(sole(k, 0.062, 0.0270, b))
        P = [(k + 0.029 * math.cos(q), 0.067 + 0.029 * math.sin(q), 0.010) for q in np.linspace(-0.5, math.pi + 0.5, 7)]
        m.pair(*[spike(a, np.array(a) + ((a[0] - k) * 0.35, (a[1] - 0.067) * 0.35, -0.010), 0.0042, 'wild_claw', 4, rings=3).bind(b).set(lod=0) for a in P])
    m.pair(tube([(-0.405, 0.030, 0.112), (-0.424, 0.048, 0.066), (-0.440, 0.056, 0.020), (-0.442, 0.057, 0.001)],
                [0.048, 0.040, 0.034, 0.038, 0.034], 'worm_foot', 14, 13, flat=1.0).bind('a8'),
           ball((-0.446, 0.047, 0.078), (0.030, 0.020, 0.040), 'worm_head', 14, 9).turn((0, 1, 0), 24, (-0.446, 0.047, 0.078)).bind('a8'))
    m.add(ball((-0.450, 0, 0.142), (0.046, 0.050, 0.020), 'worm_head', 16, 9).turn((0, 1, 0), -38, (-0.450, 0, 0.142)).bind('a8'))

    horn = tube([(-0.332, 0, 0.245), (-0.352, 0, 0.292), (-0.392, 0, 0.332), (-0.446, 0, 0.352)], [0.0235, 0.0165, 0.0125, 0.0085, 0.0030], 'worm_horn', 10, 16).bind('a8')
    m.add(horn)
    bug.fuzz(m, trunk, 130, 0.014, 'hair_wisp', rng, lean=(0, 0, 0.1))
    m.stride = 0.26
    w = Worm(m)
    m.clip('idle', 4.6, w.idle, 20)
    m.clip('walk', 0.9, w.walk, 30)
    m.clip('attack', 1.1, w.attack, 40, loop=False)
    m.clip('death', 1.7, w.death, 30, loop=False)
    return m


# ------------------------------------------------------------------ woodlouse

# Every back plate is a gore of one sphere, so that curled up they shut into a
# perfect ball. Bend (degrees) and gap (tiles) to the next bone when open; when
# shut the gaps are 0 and the bends are half the sum of neighbouring arcs.
PILL = 0.166
PILL_BONES = ['head', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'q1', 'q2', 'tail']
PILL_ARC = np.array([36, 46, 35, 34, 34, 34, 33, 31, 27, 18, 32], float)
PILL_BEND = np.array([33, 11, 4, 2, 2, 4, 8, 17, 20, 20], float)
PILL_GAP = np.array([0.014, 0.058, 0.067, 0.070, 0.070, 0.067, 0.058, 0.036, 0.005, 0.006])
PILL_TILT = 9.0
PILL_LIFT = 0.060


def pill_frames(c, mid=(0.0, 0.0, PILL_LIFT), pitch=0.0):
    """Centre and pitch of every plate, c = 0 open to 1 shut, built out from p4."""
    c = np.broadcast_to(c, (10,))
    bend = PILL_BEND * (1 - c) + (PILL_ARC[1:] + PILL_ARC[:-1]) / 2 * c
    gap = PILL_GAP * (1 - c)
    at, th = np.zeros((11, 3)), np.zeros(11)
    at[4], th[4] = mid, pitch
    way = lambda a: v3(math.cos(math.radians(a)), 0, math.sin(math.radians(a)))
    for i in range(3, -1, -1):
        th[i] = th[i + 1] - bend[i]
        at[i] = at[i + 1] + gap[i] * way((th[i] + th[i + 1]) / 2)
    for i in range(5, 11):
        th[i] = th[i - 1] + bend[i - 1]
        at[i] = at[i - 1] - gap[i - 1] * way((th[i] + th[i - 1]) / 2)
    near_ = np.concatenate([gap[:1], np.maximum(gap[1:], gap[:-1]), gap[-1:]])
    return at, th - PILL_TILT * np.clip(near_ / 0.067, 0, 1)


def shield(arc, mat, half=93, width=1.0, lobe=0.78, lean=0.0, lap=5.0, rows=7, cols=25, at=0.0, taper=0.0, shingle=0.085):
    """One plate in its own ball frame: sphere centre at the origin, crest up,
    front towards +X. `half` is its reach down the flanks in degrees, `lobe`
    the breadth of the side flaps, `lean` pulls those forward or back, `taper`
    narrows the plate towards its rear edge."""
    R = PILL
    a0 = np.radians(np.linspace(-half, half, cols))
    side = np.clip((np.abs(np.degrees(a0)) - half * 0.80) / (half * 0.20), 0, 1)
    round_ = np.sqrt(1 - 0.86 * side ** 2.4)
    flank = smooth((np.abs(np.degrees(a0)) - 35) / 50)
    k = np.linspace(0, 1, rows)
    f = np.concatenate([at + arc / 2 - k * (arc + lap), [at - arc / 2 - lap * 1.02, at - arc / 2 - lap * 0.2]])
    k = np.concatenate([k, [1, 1]])
    lip = np.concatenate([np.zeros(rows), [0.030, 0.059]])            # the rear rim folds under
    crest = 1 - 0.034 * (1 - k) ** 2.5 + 0.014 * k ** 3 - lip
    flap = 1 + shingle * (k - 0.5) - lip                              # an even slope keeps the flaps shingled at the poles
    g = []
    for fi, kk, r0, r1 in zip(np.radians(f), k, crest, flap):
        r = R * (r0 + (r1 - r0) * flank)
        a = a0 * (1 - taper * kk ** 1.4)
        w = np.maximum(r * np.cos(a), r * lobe) * round_
        x = w * np.sin(fi - math.radians(at)) * np.cos(math.radians(at)) + np.cos(a) * r * math.cos(fi - math.radians(at)) * math.sin(math.radians(at))
        z = np.cos(a) * r * math.cos(fi - math.radians(at)) * math.cos(math.radians(at)) - w * np.sin(fi - math.radians(at)) * math.sin(math.radians(at))
        g.append(np.stack([x + lean * flank * R, r * np.sin(a) * width, z], 1))
    p = sheet(np.array(g), mat)
    n = p.vertex_normals()
    return p if (n * unit(p.co)).sum() > 0 else p.flip()


@material('louse_shell', 'chitin')
def louse_shell(g):
    """Slate cuticle with cream muscle scars in rows and a pale hem to each plate."""
    x, y, z = g.xyz()
    u, v = g.span()
    side = y.abs()
    big, fine, grain = g.noise(9, 4, 0.6), g.noise(75, 5, 0.65), g.noise(330, 2, 0.5)
    col = g.ramp(big * 0.55 + fine * 0.45, (0.28, '#201f20'), (0.5, '#3c3b3b'), (0.75, '#646260'))
    col = g.mix((big - 0.5).step(0.0, 0.14) * 0.5, col, '#54483a')
    scar = g.noise(1, 5, 0.66, 0.6, vec=g.stretch(30, 17, 17), seed=3)
    rows = side.step(0.024, 0.040) * side.step(0.088, 0.066) + side.step(0.110, 0.122) * side.step(0.146, 0.134) * 0.75
    scar = (scar + rows * 0.16 - 0.66).step(0.0, 0.06) * rows
    col = g.mix(scar * 0.8, col, g.ramp(fine, (0.3, '#9c8250'), (0.65, '#d3c08c')))
    col = g.mix(side.step(0.010, 0.003) * (fine - 0.25).step(0, 0.3) * 0.45, col, '#8f8468')
    hem = v.step(0.70, 0.80) * (0.7 + (fine - 0.5) * 1.2)
    col = g.mix(hem.sat() * 0.55, col, '#91866f')
    skirt = (u - 0.5).abs().step(0.40, 0.5) * side.step(0.09, 0.13)
    col = g.mix(skirt * 0.65, col, '#948973')
    col = g.mix(g.ao(0.03).step(0.35, 0.95).inv() * 0.7, col, '#0f0f10')
    pit = g.cells(230, rand=0.95).step(0.26, 0.10) * (fine - 0.35).step(0, 0.25)
    dust = (g.noise(17, 6, 0.72, seed=7) - 0.53).step(0, 0.14) * (g.normal()[2] + 0.2).sat()
    col = g.mix(dust * 0.28, col, '#8a7a60')
    return dict(color=g.mix(pit * 0.35, col, '#151515'), rough=(0.33 + (fine - 0.5) * 0.4 + dust * 0.3).max(0.12),
                height=fine * 0.0016 + grain * 0.0004 - pit * 0.0009 + hem * 0.0010)


@material('louse_belly', 'soft')
def louse_belly(g):
    """Cream plates between pale folds, faintly grey where the gut shows."""
    x, y, z = g.xyz()
    fine, big = g.noise(80, 5, 0.6), g.noise(12, 3, 0.5)
    fold = ((x * 14.5 + 0.5).fract() - 0.5).abs().step(0.40, 0.5)
    col = g.ramp(big * 0.5 + fine * 0.4, (0.25, '#7f7a6c'), (0.5, '#b0aa97'), (0.8, '#d8d3c2'))
    col = g.mix(y.abs().step(0.030, 0.0) * 0.4, col, '#6b6a5e')
    col = g.mix(fold * 0.6, col, '#5f584b')
    return dict(color=col, rough=0.42 + (fine - 0.5) * 0.3, height=fine * 0.0014 - fold * 0.002)


@material('louse_gill', 'soft')
def louse_gill(g):
    """Thin milky plates with a chalk-white lung in each."""
    x, y, z = g.xyz()
    fine = g.noise(90, 5, 0.6)
    u, v = g.span()
    col = g.ramp(fine, (0.3, '#8d8878'), (0.55, '#b5af9c'), (0.8, '#cbc6b4'))
    lung = (g.noise(16, 3, 0.5, seed=2) - 0.47).step(0.0, 0.16) * x.step(-0.312, -0.296)
    col = g.mix(lung * 0.55, col, '#e2decf')
    col = g.mix(g.ao(0.025).step(0.35, 0.95).inv() * 0.65, col, '#4a4437')
    return dict(color=col, rough=0.36 + (fine - 0.5) * 0.3, height=fine * 0.0006)


mats.eye('louse_eye', '#0b0908', '#2c2622', facets=1100)
mats.chitin('louse_leg', '#7a6f5f', '#37302a', '#b3a78f', rough=0.4, mottle=0.5)


class Louse:
    """Pose the plates by how far shut the ball is; legs fold in as it closes."""

    def __init__(self, m):
        self.m = m
        self.at, self.th = pill_frames(0)
        self.legs = [f'l{i}' for i in range(1, 8)]
        # A ripple runs forward along each side, the two sides half a beat apart.
        self.phase = {f'{n}_{s}': (-i * 0.135 + (0.5 if s == 'r' else 0)) % 1.0 for i, n in enumerate(self.legs) for s in 'lr'}

    def shape(self, p, c, mid=None, pitch=0.0, roll=0.0, yaw=0.0):
        at, th = pill_frames(c, (0, 0, PILL_LIFT) if mid is None else mid, pitch)
        G = rot((0, 0, 1), yaw) @ rot((1, 0, 0), roll)
        for b, q, a, q0, a0 in zip(PILL_BONES, at, th, self.at, self.th):
            pivot = at[4]
            p.R[b] = G @ rot((0, 1, 0), -(a - a0))
            p.T[b] = pivot + G @ (q - pivot) - q0
        return p

    def feel(self, p, t, k=1.0):
        for s, ph in (('l', 0.0), ('r', 0.31)):
            w = 1 if s == 'l' else -1
            p.yaw(f'ant_{s}_a', w * (4 + 12 * wave(t, 2, ph)) * k).pitch(f'ant_{s}_a', 7 * wave(t, 4, ph + 0.2) * k)
            p.yaw(f'ant_{s}_b', w * 15 * wave(t, 2, ph + 0.6) * k).pitch(f'ant_{s}_b', 12 * wave(t, 4, ph) * k)

    def tuck(self, p, c):
        """Legs and feelers into the ball."""
        for i, n in enumerate(self.legs):
            o = self.at[i + 1]
            for s in 'lr':
                _, (h, k, a, e) = self.m.legs[f'{n}_{s}']
                toe = e * v3(1, 1 if s == 'l' else -1, 1)
                k2 = smooth(c)
                reach(p, f'{n}_{s}', toe * (1 - k2) + (o + v3(0.004, 0.050, 0.028)) * k2, v3(0, 0.2 * k2, 1), v3(0.0, 1 - 1.8 * k2, -0.6))
        for s, w in (('l', 1), ('r', -1)):
            p.yaw(f'ant_{s}_a', -w * 34 * c).pitch(f'ant_{s}_a', -58 * c).yaw(f'ant_{s}_b', -w * 70 * c)
            p.size(f'ant_{s}_a', 1 - 0.55 * smooth(c * 1.2 - 0.2))
        return p

    def idle(self, p, t):
        self.shape(p, 0.012 * wave(t, 1), (0.004 * wave(t, 1, 0.3), 0, PILL_LIFT + 0.003 * wave(t, 1)), yaw=1.6 * wave(t, 1, 0.1))
        p.yaw('head', 5 * wave(t, 1, 0.2))
        self.feel(p, t)
        k = bump(t, 0.3, 0.5)
        p.foot('l2_r', dx=0.025 * k, dz=0.018 * k)
        p.stand()

    def walk(self, p, t):
        self.shape(p, 0.010 * wave(t, 2), (0, 0.002 * wave(t, 1), PILL_LIFT + 0.003 * wave(t, 2)), pitch=0.8 * wave(t, 2, 0.2), yaw=1.2 * wave(t, 1))
        self.feel(p, t, 0.8)
        gait(p, t, self.m.stride, 0.026, 0.62, self.phase)
        p.stand()

    def curl(self, p, t):
        """Flinches flat, then snaps shut head and tail together."""
        c = float(key(t, (0, 0), (0.12, -0.03), (0.72, 0.97), (0.86, 1.0), (1, 1.0)))
        z = key(t, (0, PILL_LIFT), (0.12, PILL_LIFT - 0.014), (0.55, PILL + 0.055), (0.80, PILL - 0.002), (0.88, PILL + 0.006), (1, PILL - 0.002))
        self.shape(p, c, (0, 0, z), pitch=key(t, (0, 0), (0.12, 0), (0.72, 40), (0.84, 24), (0.93, 34), (1, 31)))
        self.tuck(p, max(0.0, float(key(t, (0, 0), (0.10, 0), (0.55, 1), (1, 1)))))

    def death(self, p, t):
        """Bucks, rolls onto its back, half curls and lets go."""
        r = key(t, (0, 0), (0.14, -10), (0.46, 168), (0.58, 186), (0.70, 176), (1, 180))
        c = key(t, (0, 0), (0.2, 0.05), (0.5, 0.42), (0.75, 0.20), (1, 0.24))
        up = PILL * (1 - 0.10 * float(c)) + 0.002
        z = key(t, (0, PILL_LIFT), (0.14, PILL_LIFT + 0.02), (0.32, up + 0.10), (0.48, up), (1, up))
        self.shape(p, c, (0, 0, z), pitch=0, roll=r, yaw=16 * key(t, (0, 0), (0.6, 1), (1, 1)))
        k = key(t, (0, 0), (0.3, 0.15), (0.85, 1), (1, 1))
        fold(p, k, lambda leg, hip, toe: v3(hip[0] + (int(leg[1]) % 3 - 1) * 0.012, 0.028 + 0.012 * (int(leg[1]) % 2), hip[2] - 0.088),
             pole=(0, 1, 0.1), foot=(0.2, -0.9, -0.5), twitch=0.05 * bump(t, 0.4, 0.95), t=t)
        for s, w in (('l', 1), ('r', -1)):
            p.yaw(f'ant_{s}_a', w * 20 * k).pitch(f'ant_{s}_a', -25 * k).pitch(f'ant_{s}_b', -30 * k)


@asset('woodlouse', 'units')
def woodlouse():
    rng = np.random.default_rng(8)
    m = Model('woodlouse', tris=(14000, 3000, 900))
    at, th = pill_frames(0)
    for b, q in zip(PILL_BONES, at):
        m.bone(b, 'root', q)

    def put(part, i):
        return part.turn((0, 1, 0), -th[i]).move(at[i]).bind(PILL_BONES[i])

    # Seven broad thoracic plates.
    wide = [1.0, 0.995, 0.99, 0.985, 0.98, 0.97, 0.95]       # never wider than the one in front, or it cuts through
    lean = [0.16, 0.04, 0.0, -0.03, -0.06, -0.10, -0.16]
    for i in range(7):
        m.add(put(shield(PILL_ARC[i + 1], 'louse_shell', 94, wide[i], 0.98 if i == 0 else 0.80, lean[i]), i + 1))
    # Five narrow ones behind, three and two to a bone, then tail plate and uropods.
    for j, off in enumerate((9.0, 0.0, -9.0)):
        m.add(put(shield(9.0, 'louse_shell', (70, 74, 90)[j], (0.90, 0.88, 0.88)[j], 0.36, -0.10 - 0.05 * j, 4.5, 4, 21, at=off), 8))
    for j, off in enumerate((4.5, -4.5)):
        m.add(put(shield(9.0, 'louse_shell', (88, 84)[j], (0.84, 0.79)[j], 0.34, -0.20 - 0.05 * j, 4.5, 4, 21, at=off), 9))
    m.add(put(shield(31.0, 'louse_shell', 33, 0.98, 0.40, 0.0, 1.0, 7, 15, taper=0.72), 10))
    uro = shield(27.0, 'louse_shell', 19, 0.98, 0.30, 0.0, 0.5, 7, 11, taper=0.45).scale(1, 1, 0.985).turn((1, 0, 0), -36)
    m.pair(put(uro, 10))

    # Head: a broad cap, a face behind it, eyes on the corners.
    m.add(put(shield(34.0, 'louse_shell', 60, 0.92, 0.60, 0.05, 6.0, 7, 21), 0))
    m.add(put(ball((0.024, 0, PILL * 0.66), (0.034, 0.098, 0.050), 'louse_shell', 18, 11, power=2.2), 0))
    eye_ = ball((0, 0, 0), (0.0125, 0.0095, 0.0052), 'louse_eye', 12, 6).turn((1, 0, 0), -41).move(0.006, 0.0985, PILL * 0.752)
    m.pair(put(eye_, 0))
    m.add(put(ball((0.036, 0, PILL * 0.42), (0.016, 0.030, 0.020), 'louse_leg', 12, 8), 0))

    # Pale underside, one skin across all the bones, creased where the plates meet.
    seams = (at[1:7, 0] + at[2:8, 0]) / 2
    xs = np.linspace(at[-1][0] + 0.004, at[0][0] + 0.004, 9)
    belly = body(xs, np.interp(xs, at[::-1, 0], at[::-1, 2]) + 0.038, [0.070, 0.126, 0.141, 0.146, 0.147, 0.146, 0.142, 0.128, 0.070],
                 [0.012, 0.022, 0.03, 0.03, 0.03, 0.03, 0.03, 0.024, 0.012], [0.014, 0.022, 0.026, 0.027, 0.027, 0.027, 0.026, 0.022, 0.012],
                 'louse_belly', 14, 10, power=2.8, sharp=np.sort(np.concatenate([seams - 0.009, seams, seams + 0.009])))
    dip = np.exp(-((belly.co[:, 0][:, None] - seams) / 0.005) ** 2).max(1)
    belly.co[:, 2] += 0.0085 * dip * (belly.vertex_normals()[:, 2] < 0.3)
    i = np.clip(np.searchsorted(-at[:, 0], -belly.co[:, 0]) - 1, 0, 9)
    names = np.array(PILL_BONES, dtype=object)
    belly.b0, belly.b1 = names[i], names[i + 1]
    belly.w0 = np.clip((belly.co[:, 0] - at[i + 1, 0]) / np.maximum(at[i, 0] - at[i + 1, 0], 1e-6), 0, 1)
    m.add(belly.set(density=0.6))
    m.add(ball((0.246, 0, 0.078), (0.050, 0.092, 0.020), 'louse_belly', 14, 6, power=2.4).bind('head').set(density=0.6))     # the lip plates
    # Gill plates tiled under the tail; the first two pairs carry the white lungs.
    for j, (b, x, z, w) in enumerate((('q1', -0.250, 0.062, 0.046), ('q1', -0.279, 0.060, 0.043), ('q2', -0.307, 0.057, 0.038), ('tail', -0.333, 0.053, 0.031))):
        m.pair(ball((0, 0, 0), (0.026, w, 0.0075), 'louse_gill', 11, 6, power=2.3).turn((0, 1, 0), -13).turn((0, 0, 1), 8).move(x, w * 0.93, z).bind(b).set(density=0.8))

    # Feelers: a stout elbowed stalk and a two-jointed whip.
    b = put(tube([(0, 0, 0), (0, 0, 0.01)], [0.001, 0.001], 'louse_leg', 4, 2), 0)      # just to learn where the face is
    o = b.co.mean(0) + rot((0, 1, 0), -th[0]) @ v3(0.050, 0, PILL * 0.62)
    base = o + (0, 0.046, 0)
    elbow = base + (0.040, 0.066, 0.022)
    tip = elbow + (0.150, 0.030, -0.052)
    m.bone_pair('ant_l_a', 'head', base)
    m.bone_pair('ant_l_b', 'ant_l_a', elbow)
    t = np.linspace(0, 1, 13)[:, None]
    whip = elbow + (tip - elbow) * t + v3(0, 0, 0.024) * np.sin(t * math.pi)
    m.pair(ball(base, 0.0125, 'louse_leg', 8, 6).bind('head'),
           tube([base, (base + elbow) / 2 + (0, 0, 0.004), elbow], [0.0095, 0.0080, 0.0090], 'louse_leg', 7, 7).bind('ant_l_a'),
           ball(elbow, 0.0090, 'louse_leg', 7, 5).bind('ant_l_b'),
           tube(whip, 0.0074 * (1 - 0.62 * t[:, 0]) * np.where(np.arange(13) % 3, 1.0, 0.78), 'louse_leg', 7, 13).bind('ant_l_b'))

    # Seven pairs of legs that only just show beneath the skirt.
    joints = []
    for i in range(1, 8):
        x, f = at[i][0], (4 - i) / 3.0
        joints.append(((x + 0.004, 0.066, 0.066), (x + 0.012 * f, 0.116, 0.088), (x + 0.026 * f, 0.147, 0.020), (x + 0.044 * f, 0.190, 0.003)))
    limbs(m, joints, 'louse_leg', [0.0110, 0.0118, 0.0092], [0.0086, 0.0072, 0.0058], [0.0054, 0.0038], body=PILL_BONES[1:8],
          names=[f'l{i}' for i in range(1, 8)], segs=6, claws=1.1, beads=2, coxa=1.2, rings=7)
    m.stride = 0.23
    w = Louse(m)
    m.clip('idle', 4.4, w.idle, 20)
    m.clip('walk', 0.7, w.walk, 30)
    m.clip('curl', 0.65, w.curl, 40, loop=False)
    m.clip('death', 1.3, w.death, 30, loop=False)
    return m


# ------------------------------------------------------------------ wolf spider

def pelt(g, col, along=(26, 170, 170), vec=None, rough=0.72, lift=0.0030):
    """Short lying fur over a colour: streaks that catch the light, darker between."""
    lay = g.noise(1, 5, 0.66, 0.25, vec=g.stretch(*along, vec=vec))
    tuft = g.noise(34, 4, 0.6, seed=6)
    fine = g.noise(240, 3, 0.6)
    col = g.tint(col, val=(0.10 + lay * 1.35 + (tuft - 0.5) * 0.7).max(0.12))
    col = g.mix((lay - 0.60).step(0.0, 0.12) * 0.30, col, '#c9b48c')
    col = g.mix(g.ao(0.06).step(0.35, 0.95).inv() * 0.75, col, '#0b0705')
    return dict(color=col, rough=(rough + (lay - 0.5) * 0.4).min(1.0).max(0.3), height=lay * lift + tuft * lift * 0.8 + fine * 0.0005)


def spider_shield(U, V):
    """Carapace from above: pale stripe, dark bands rayed from the pit, pale hem."""
    stripe = ink(V, np.interp(U, [0.0, 0.05, 0.12, 0.19, 0.26, 0.34, 0.40], [0.010, 0.013, 0.020, 0.024, 0.017, 0.012, 0.010]), 0.010)
    ang, r = np.arctan2(V, U - 0.115), np.hypot(U - 0.115, V)
    rays = (0.5 + 0.5 * np.cos(ang * 9.0)) ** 3 * smooth((r - 0.025) / 0.03)
    wide = np.interp(U, [0.0, 0.05, 0.10, 0.16, 0.22, 0.28, 0.40], [0.075, 0.125, 0.146, 0.145, 0.128, 0.104, 0.080])
    q = V / wide
    band = smooth((0.70 + 0.05 * np.cos(ang * 9) - q) / 0.10 + 0.5) * (1 - 0.6 * rays)
    hem = ink(np.abs(q - 0.83), 0.055, 0.08) * (0.6 + 0.4 * np.cos(ang * 9))
    return stripe, band, hem


def spider_belly(U, V):
    """Abdomen from above: spear mark, chevrons down to the spinnerets, dark sides."""
    s = np.clip((-0.02 - U) / 0.20, 0, 1)
    w = 0.030 * np.sin(np.pi * s ** 0.62) ** 0.8
    spear = ink(V - w, 0.0, 0.007) * (U < -0.02) * (U > -0.225)
    edge = ink(np.abs(V - w - 0.007), 0.0035, 0.007) * (U < 0.0) * (U > -0.24)
    pale, dark = spear * 0.9, edge
    for i, c in enumerate((-0.232, -0.276, -0.316, -0.352, -0.385, -0.414)):
        k = 0.066 * (1 - i * 0.13)
        d, a = near(U, V, [(c, 0), (c - 0.012, k * 0.45), (c - 0.034, k)])
        pale = np.maximum(pale, ink(d, 0.0055 * (1.1 - i * 0.1), 0.007) * (0.75 + 0.25 * a))
        pale = np.maximum(pale, 1 - smooth(oval(U, V, (c - 0.034, k + 0.004), (0.010, 0.008)) * 1.6 - 0.5))
        d, a = near(U, V, [(c - 0.013, 0), (c - 0.025, k * 0.45), (c - 0.046, k + 0.012)])
        dark = np.maximum(dark, ink(d, 0.0060 * (1.1 - i * 0.1), 0.008))
    flank = ink(np.abs(V - np.interp(U, [-0.46, -0.3, -0.1, 0], [0.035, 0.090, 0.082, 0.05])), 0.018, 0.045)
    return pale, np.maximum(dark, flank * 0.7) * (1 - pale), flank


@material('spider_carapace', 'fibre')
def spider_carapace(g):
    x, y, z = g.xyz()
    big, fine = g.noise(10, 4, 0.6), g.noise(60, 4, 0.65)
    jag = g.noise(1, 4, 0.7, vec=g.stretch(40, 130, 130), seed=8) - 0.5
    stripe, band, hem = paint(g, 'spider1', spider_shield, x + jag * 0.030, y.abs() + jag * 0.028, (-0.01, 0), (0.42, 0.16), (820, 320))
    col = g.ramp(big * 0.5 + fine * 0.45, (0.28, '#403123'), (0.5, '#6b5742'), (0.75, '#9c8767'))
    col = g.mix(hem * 0.65, col, '#bcab8c')
    col = g.mix(band * 0.92, col, g.ramp(fine, (0.3, '#140c08'), (0.7, '#36281d')))
    col = g.mix(stripe * 0.92, col, g.ramp(fine, (0.25, '#a78c60'), (0.7, '#ead8ae')))
    col = g.mix(x.step(0.340, 0.385) * y.abs().step(0.012, 0.022) * 0.75, col, '#150d08')
    col = g.mix(z.step(0.158, 0.130) * 0.85, col, '#1a110b')
    out = pelt(g, col, (30, 150, 150))
    pit = x.step(0.082, 0.092) * x.step(0.140, 0.126) * y.abs().step(0.0045, 0.0015)
    out['color'] = g.mix(pit * 0.9, out['color'], '#0d0806')
    out['height'] = out['height'] - pit * 0.006
    return out


@material('spider_abdomen', 'fibre')
def spider_abdomen(g):
    x, y, z = g.xyz()
    big, fine = g.noise(11, 5, 0.62), g.noise(64, 4, 0.65)
    up = (g.normal()[2] + 0.35).step(0.0, 0.5)
    jag = g.noise(1, 4, 0.7, vec=g.stretch(40, 120, 120), seed=8) - 0.5
    pale, dark, flank = paint(g, 'spider2', spider_belly, x + jag * 0.036, y.abs() + jag * 0.030, (-0.48, 0), (0.01, 0.17), (960, 330))
    col = g.ramp(big * 0.6 + fine * 0.4, (0.28, '#34271b'), (0.5, '#614e39'), (0.74, '#967f60'))
    col = g.mix(dark * up * 0.92, col, '#1a110b')
    col = g.mix(pale * up * 0.85, col, g.ramp(fine, (0.25, '#a8946c'), (0.7, '#e6d8b2')))
    speck = g.cells(46, rand=1.0).step(0.24, 0.12) * (1 - up * 0.4)
    col = g.mix(speck * 0.45, col, '#b39d72')
    return pelt(g, col, (24, 150, 150))


@material('spider_leg', 'fibre')
def spider_leg(g):
    """Banded grey-brown, fur lying down the leg."""
    u, v = g.uv()
    _, s = g.span()
    big, fine = g.noise(12, 4, 0.6), g.noise(70, 4, 0.65)
    jag = g.noise(1, 4, 0.7, vec=g.stretch(120, 30, 1, vec=g.vec(u, v))) - 0.5
    w = s + jag * 0.34 + (big - 0.5) * 0.12
    ring = ((w * 2.6 + 0.12).fract() - 0.5).abs().step(0.16, 0.34) * (0.45 + big * 1.0)
    col = g.ramp(big * 0.45 + fine * 0.5, (0.28, '#3e3024'), (0.5, '#6f5b46'), (0.75, '#a28b6c'))
    col = g.mix(ring.sat() * 0.90, col, '#1a110b')
    return pelt(g, col, (150, 24, 1), vec=g.vec(u, v))


@material('spider_jaw', 'fibre')
def spider_jaw(g):
    """Chelicerae: near black at the toothed end, rust-coloured fur above."""
    _, v = g.span()
    fine = g.noise(64, 4, 0.65)
    col = g.ramp(v + (fine - 0.5) * 0.3, (0.1, '#6d3f1c'), (0.45, '#4a240f'), (0.8, '#160906'))
    return pelt(g, col, (90, 90, 24), rough=0.55)


@material('spider_eye', 'eye')
def spider_eye(g):
    """Simple lenses, not facets: black glass with a deep brown rim."""
    n = g.noise(40, 2, 0.5)
    return dict(color=g.ramp(n, (0.3, '#040303'), (0.8, '#150d08')), rough=0.05, height=n * 0.0001)


mats.chitin('spider_fang', '#3a130a', '#0c0403', '#8a3a18', rough=0.16, mottle=0.5)
bristle('hair_wolf', '#291e15', '#86715a', 0.036)
bristle('hair_ash', '#63543f', '#c0ae8d', 0.030)
bristle('hair_rust', '#3f1b0a', '#9c5c2b', 0.030)


class Spider:
    """Eight legs: 1 and 3 of one side move with 2 and 4 of the other."""
    PHASE = {'l1_l': 0.00, 'l2_r': 0.05, 'l3_l': 0.10, 'l4_r': 0.15, 'l1_r': 0.50, 'l2_l': 0.55, 'l3_r': 0.60, 'l4_l': 0.65}

    def __init__(self, m):
        self.m = m

    def palps(self, p, t, k=1.0):
        for s, ph in (('l', 0.0), ('r', 0.5)):
            w = 1 if s == 'l' else -1
            p.pitch(f'palp_{s}_a', k * 9 * wave(t, 3, ph)).yaw(f'palp_{s}_a', w * k * 4 * wave(t, 1, ph))
            p.pitch(f'palp_{s}_b', k * 12 * wave(t, 3, ph + 0.2))

    def fangs(self, p, spread, drop):
        p.both('fang_l', (0, 0, 1), spread)
        p.both('fang_l', (0, 1, 0), -drop)

    def idle(self, p, t):
        p.shift('thorax', z=0.004 * wave(t, 1))
        p.pitch('thorax', 0.8 * wave(t, 1, 0.2))
        p.pitch('abdomen', 1.6 * wave(t, 1, 0.1)).size('abdomen', 1 + 0.010 * wave(t, 2))
        self.palps(p, t)
        self.fangs(p, 1.5 + 1.5 * wave(t, 2), 0)
        # One foreleg lifts and tastes the air.
        k = bump(t, 0.30, 0.72)
        p.foot('l1_l', dx=0.03 * k, dz=0.17 * k + 0.02 * k * math.sin(t * 50))
        k = bump(t, 0.72, 0.92)
        p.foot('l2_r', dx=0.03 * k, dz=0.05 * k)
        p.stand()

    def walk(self, p, t):
        p.shift('thorax', z=0.006 * wave(t, 2, 0.1), y=0.004 * wave(t, 1))
        p.yaw('thorax', 1.8 * wave(t, 1, 0.05)).roll('thorax', 1.4 * wave(t, 1, 0.3)).pitch('thorax', 1.0 * wave(t, 2, 0.35))
        p.yaw('abdomen', -3.0 * wave(t, 1)).pitch('abdomen', 1.6 * wave(t, 2, 0.6))
        self.palps(p, t, 0.8)
        gait(p, t, self.m.stride, 0.085, 0.56, self.PHASE)
        p.stand()

    def attack(self, p, t):
        """Threat: chest up, forelegs high and wide. Then everything comes down at once."""
        r = key(t, (0, 0), (0.22, 1), (0.31, 1), (0.40, 0), (1, 0))
        hit = key(t, (0, 0), (0.31, 0), (0.40, 1), (0.60, 0.9), (1, 0))
        p.shift('thorax', x=-0.07 * r + 0.24 * hit, z=0.055 * r - 0.035 * hit)
        p.pitch('thorax', 27 * r - 9 * hit).pitch('abdomen', -30 * r + 7 * hit)
        shake = math.sin(t * 60) * bump(t, 0.40, 0.72)
        p.yaw('thorax', 3.5 * shake)
        self.fangs(p, 16 * r + 5 * hit, 34 * r + 8 * hit)
        for s in 'lr':
            p.pitch(f'palp_{s}_a', 34 * r - 12 * hit).pitch(f'palp_{s}_b', 24 * r)
        _, q = self.m.legs['l1_l']
        for s in 'lr':
            up, down = v3(0.62, 0.50, 0.62 + 0.03 * math.sin(t * 40)), v3(0.88, 0.17, 0.02)
            at = q[3] * (1 - r) + up * r
            at = at * (1 - hit) + down * hit + v3(0, 0, 0.10 * math.sin(math.pi * min(1, max(0, (t - 0.62) / 0.38))) * (t > 0.62))
            p.foot(f'l1_{s}', at=at)
            _, q2 = self.m.legs['l2_l']
            p.foot(f'l2_{s}', dx=0.10 * hit - 0.02 * r, dy=0.05 * r - 0.08 * hit, dz=0.20 * r + 0.05 * bump(t, 0.6, 0.95))
        p.stand()

    def death(self, p, t):
        """Over onto its back, and the legs close like a hand."""
        c = key(t, (0, 0), (0.15, 0.05), (0.50, 0.60), (0.80, 1), (1, 1))
        p.roll('thorax', key(t, (0, 0), (0.12, -9), (0.46, 186), (0.60, 174), (1, 178)))
        p.pitch('thorax', key(t, (0, 0), (0.5, -5), (1, -9))).yaw('thorax', -18 * c)
        p.pitch('abdomen', -7 * c).size('abdomen', 1 - 0.09 * c)
        self.fangs(p, 8 * c, 14 * c)
        for s in 'lr':
            p.pitch(f'palp_{s}_a', -30 * c).pitch(f'palp_{s}_b', -34 * c)
        way = {'1': (0.110, 0.40), '2': (0.035, 0.10), '3': (-0.040, -0.10), '4': (-0.105, -0.40)}
        for n, (x, k) in way.items():
            fold(p, c, lambda leg, hip, toe: v3(0.185 + x, 0.020 + 0.018 * (int(n) % 2), 0.020 - 0.022 * (int(n) % 3)), pole=(k, 1, -0.55), foot=(-k * 0.3, -0.42, 0.90),
                 only=(f'l{n}_l', f'l{n}_r'), twitch=0.05 * bump(t, 0.35, 0.9), t=t + int(n) * 0.3)
        rise = key(t, (0, 0), (0.14, 0.02), (0.30, 0.16), (0.46, 0), (1, 0))
        ground(p, self.m.trunk, share=key(t, (0, 0), (0.14, 0), (0.30, 0.6), (0.46, 1), (1, 1)))
        p.shift('thorax', z=rise)
        clear(p, smooth(t / 0.12), 0.020)


@asset('wolf_spider', 'units')
def wolf_spider():
    rng = np.random.default_rng(13)
    m = Model('wolf_spider', tris=(14000, 3000, 900))
    m.bone('thorax', 'root', (0.16, 0, 0.170))
    m.bone('abdomen', 'thorax', (0.0, 0, 0.175))

    shell = body([-0.004, 0.006, 0.040, 0.095, 0.155, 0.215, 0.275, 0.325, 0.365, 0.390, 0.402],
                 [0.170, 0.170, 0.171, 0.172, 0.173, 0.174, 0.176, 0.178, 0.180, 0.180, 0.178],
                 [0.020, 0.060, 0.116, 0.147, 0.147, 0.128, 0.105, 0.093, 0.086, 0.070, 0.030],
                 [0.010, 0.026, 0.050, 0.070, 0.078, 0.077, 0.080, 0.086, 0.086, 0.066, 0.024],
                 [0.008, 0.020, 0.034, 0.038, 0.038, 0.036, 0.034, 0.036, 0.044, 0.046, 0.030], 'spider_carapace', 30, 27, power=2.15)
    # Furrows running out from the pit to each leg base.
    def furrow(c):
        a, r = np.arctan2(np.abs(c[:, 1]), c[:, 0] - 0.115), np.hypot(c[:, 0] - 0.115, c[:, 1])
        d = (0.5 + 0.5 * np.cos(a * 9 + math.pi)) ** 2 * smooth((r - 0.02) / 0.04) * smooth((0.15 - r) / 0.05) * (c[:, 2] > 0.18)
        return c - np.stack([0 * d, 0 * d, d * 0.0065], 1)
    shell.deform(furrow).bind('thorax')
    rear = body([-0.476, -0.468, -0.435, -0.365, -0.27, -0.165, -0.075, -0.022, 0.004, 0.012],
                [0.178, 0.178, 0.182, 0.190, 0.196, 0.196, 0.190, 0.182, 0.176, 0.174],
                [0.0, 0.028, 0.076, 0.128, 0.160, 0.154, 0.120, 0.074, 0.030, 0.0],
                [0.0, 0.022, 0.062, 0.106, 0.136, 0.134, 0.108, 0.068, 0.028, 0.0],
                [0.0, 0.020, 0.054, 0.092, 0.118, 0.114, 0.086, 0.050, 0.020, 0.0], 'spider_abdomen', 28, 28, power=2.05)
    rear.deform(lambda c: c + unit(c - (-0.23, 0, 0.19)) * (fbm(c, 10, 3, 3) * 0.006)[:, None]).bind('abdomen')
    m.add(shell, rear, ball((0.165, 0, 0.134), (0.128, 0.080, 0.032), 'spider_leg', 12, 6).bind('thorax'))
    m.trunk = [shell, rear]
    m.pair(tube([(-0.452, 0.020, 0.172), (-0.500, 0.030, 0.166)], [0.015, 0.012, 0.007], 'spider_leg', 8, 5).bind('abdomen'),
           tube([(-0.455, 0.014, 0.186), (-0.492, 0.018, 0.190)], [0.012, 0.010, 0.006], 'spider_leg', 8, 5).bind('abdomen'))

    # The face: two headlamps, two watching the sky, a row of four small ones.
    m.pair(ball((0.379, 0.034, 0.232), (0.025, 0.0305, 0.0305), 'spider_eye', 13, 8, axis='x').bind('thorax'),
           ball((0.326, 0.060, 0.249), (0.023, 0.020, 0.021), 'spider_eye', 11, 6).bind('thorax'),
           ball((0.398, 0.0125, 0.188), (0.008, 0.0100, 0.0100), 'spider_eye', 8, 5, axis='x').bind('thorax').set(lod=1),
           ball((0.392, 0.0365, 0.184), (0.008, 0.0090, 0.0090), 'spider_eye', 8, 5, axis='x').bind('thorax').set(lod=1))
    # Chelicerae and fangs on one bone each, so the whole jaw opens.
    m.bone_pair('fang_l', 'thorax', (0.372, 0.036, 0.168))
    jaw = tube([(0.362, 0.035, 0.172), (0.402, 0.041, 0.136), (0.420, 0.040, 0.086), (0.408, 0.034, 0.050)], [0.033, 0.043, 0.042, 0.033, 0.019], 'spider_jaw', 10, 9).bind('fang_l')
    fang = tube([(0.418, 0.034, 0.060), (0.444, 0.038, 0.038), (0.442, 0.026, 0.008), (0.422, 0.010, -0.006)], [0.0165, 0.0140, 0.0085, 0.0010], 'spider_fang', 7, 10).bind('fang_l')
    m.pair(jaw, fang)
    # Palps: short extra legs that never stop drumming.
    m.bone_pair('palp_l_a', 'thorax', (0.345, 0.074, 0.148))
    m.bone_pair('palp_l_b', 'palp_l_a', (0.452, 0.112, 0.196))
    pa = tube([(0.340, 0.070, 0.146), (0.398, 0.096, 0.186), (0.452, 0.112, 0.196)], [0.018, 0.021, 0.0185], 'spider_leg', 9, 9).bind('palp_l_a')
    pb = tube([(0.450, 0.111, 0.198), (0.500, 0.112, 0.158), (0.522, 0.104, 0.096), (0.516, 0.097, 0.040)], [0.0185, 0.0180, 0.0165, 0.0185, 0.0165, 0.0050], 'spider_leg', 8, 13).bind('palp_l_b')
    m.pair(pa, pb)

    limbs(m, [((0.290, 0.100, 0.150), (0.490, 0.262, 0.352), (0.735, 0.402, 0.168), (0.915, 0.486, 0.005)),
              ((0.225, 0.122, 0.146), (0.325, 0.366, 0.340), (0.435, 0.606, 0.156), (0.505, 0.768, 0.005)),
              ((0.150, 0.124, 0.146), (0.090, 0.340, 0.312), (0.010, 0.548, 0.146), (-0.040, 0.684, 0.005)),
              ((0.080, 0.104, 0.146), (-0.118, 0.334, 0.360), (-0.386, 0.544, 0.180), (-0.560, 0.672, 0.005))],
          'spider_leg', [0.0310, 0.0375, 0.0345, 0.0265], [0.0285, 0.0290, 0.0245, 0.0240, 0.0190], [0.0185, 0.0150, 0.0118, 0.0112],
          names=('l1', 'l2', 'l3', 'l4'), segs=7, rings=8, beads=0, bow=0.7, sag=0.5, claws=1.2, coxa=1.15, rng=rng,
          hair=[('hair_wolf', 0.040, 96), ('hair_ash', 0.038, 84)], spines=('spider_fang', 0.062, 4, 0.0032))

    lying = lambda p, n: n[:, 2] > -0.35
    bug.fuzz(m, shell, 260, 0.034, 'hair_wolf', rng, lean=(-0.75, 0, 0.0), keep=lambda p, n: lying(p, n) & (p[:, 0] < 0.33))
    bug.fuzz(m, shell, 110, 0.030, 'hair_ash', rng, lean=(-1.0, 0, 0.0), keep=lambda p, n: (n[:, 2] > 0.2) & (np.abs(p[:, 1]) < 0.024))
    bug.fuzz(m, rear, 480, 0.044, 'hair_wolf', rng, lean=(-0.85, 0, 0.05), width=0.046)
    bug.fuzz(m, rear, 340, 0.040, 'hair_ash', rng, lean=(-0.95, 0, 0.1), keep=lambda p, n: n[:, 2] > 0.0, width=0.046)
    bug.fuzz(m, rear, 60, 0.062, 'hair_wolf', rng, lean=(-0.5, 0, 0.2), keep=lambda p, n: n[:, 2] > 0.0, width=0.05)
    P, N, _ = jaw.sample(110, rng)
    m.pair(hairs(P, N, ['fang_l'] * len(P), 0.032, 0.0026, 'hair_rust', rng, (0.3, 0, -0.6)))
    P, N, _ = shell.sample(5000, rng)           # a moustache over the jaws
    k = np.flatnonzero((P[:, 0] > 0.36) & (P[:, 2] < 0.215) & (P[:, 1] > 0))[:60]
    m.pair(hairs(P[k], N[k], ['thorax'] * len(k), 0.028, 0.0022, 'hair_ash', rng, (0.3, 0, -0.7)))
    for q, b in ((pa, 'palp_l_a'), (pb, 'palp_l_b')):
        P, N, _ = q.sample(70, rng)
        m.pair(hairs(P, N, [b] * len(P), 0.028, 0.0023, 'hair_wolf', rng, (0.5, 0, -0.4)))
    m.stride = 0.62
    w = Spider(m)
    m.clip('idle', 4.6, w.idle, 20)
    m.clip('walk', 0.75, w.walk, 30)
    m.clip('attack', 0.95, w.attack, 40, loop=False)
    m.clip('death', 1.5, w.death, 30, loop=False)
    return m


# ------------------------------------------------------------------ assassin bug

def wheel(centre, r, teeth, mat, thick=0.013, start=-8, stop=196, segs=66, squash=1.0):
    """The cog-wheel crest: a lens-shaped disc standing along X, toothed on its rim."""
    c = np.asarray(centre, float)
    a = np.radians(np.linspace(start, stop, segs))
    u = (a - a[0]) / (a[-1] - a[0])
    cog = np.clip(0.5 + 0.9 * np.sin(u * teeth * TAU - 0.5 * math.pi), 0, 1) ** 1.3 * np.sin(np.clip(u * 1.06 - 0.03, 0, 1) * math.pi) ** 0.35
    ring = lambda k, y, bite: np.stack([c[0] + np.cos(a) * r * k * (1 + 0.24 * cog * bite), np.full(segs, y), c[2] + np.sin(a) * r * squash * k * (1 + 0.24 * cog * bite)], 1)
    rows = [ring(0.0, thick * 1.5, 0), ring(0.55, thick * 1.3, 0), ring(0.86, thick * 0.85, 0.2), ring(0.97, thick * 0.55, 0.9), ring(1.0, 0, 1.0)]
    rows += [q * (1, -1, 1) for q in rows[-2::-1]]
    p = loft(np.array(rows), mat)
    return p if ((p.vertex_normals() * (p.co - c)).sum(1)).mean() > 0 else p.flip()


def boat(xs, zc, half, edge, bot, dip, mat, segs=30, rings=34, **kw):
    """Abdomen with raised flaring rims: `edge` is the rim's height over zc,
    `dip` how far the back sinks between the rims."""
    t = np.linspace(xs[0], xs[-1], rings)
    z, w, e, b, d = (curve(xs, v, t) for v in (zc, half, edge, bot, dip))
    a = np.linspace(0, TAU, segs, endpoint=False) - math.pi / 2
    g = []
    for i in range(rings):
        s, c = np.sin(a), np.cos(a)
        y = np.sign(c) * np.abs(c) ** 0.85 * w[i]
        top = e[i] - d[i] * np.abs(s) ** 0.75
        low = e[i] - (e[i] + b[i]) * np.abs(s) ** 0.9
        g.append(np.stack([np.full(segs, t[i]), y, z[i] + np.where(s > 0, top, low)], 1))
    g = [np.repeat(g[0].mean(0)[None], segs, 0)] + g + [np.repeat(g[-1].mean(0)[None], segs, 0)]
    return loft(np.array(g), mat, **kw)


def hoar(g, base, dark, light, frost='#a59980', rough=0.62, amount=0.5):
    """Dull cuticle under a bloom of tiny lying hairs, patchy and rubbed off on the ridges."""
    big, fine = g.noise(8, 4, 0.6), g.noise(66, 5, 0.66)
    lay = g.noise(1, 4, 0.65, 0.2, vec=g.stretch(34, 190, 190))
    col = g.ramp(big * 0.55 + fine * 0.45, (0.28, dark), (0.5, base), (0.76, light))
    bloom = (lay + (big - 0.5) * 0.9 - 0.50).step(0.0, 0.16) * amount
    col = g.mix(bloom, col, frost)
    col = g.mix(g.ao(0.05).step(0.35, 0.95).inv() * 0.75, col, '#0e0907')
    return col, (rough + (fine - 0.5) * 0.35 + bloom * 0.25).max(0.15).min(0.95), fine * 0.0016 + lay * 0.0016, fine, big


@material('assassin_hide', 'chitin')
def assassin_hide(g):
    col, r, h, fine, big = hoar(g, '#4a3a2e', '#1c130e', '#74604b')
    x, y, z = g.xyz()
    wart = g.cells(95, rand=0.95).step(0.30, 0.14) * (big - 0.35).step(0.0, 0.2)
    col = g.mix(wart * 0.5, col, '#1a100b')
    col = g.mix(y.abs().step(0.010, 0.004) * x.step(0.30, 0.34) * 0.5, col, '#9c8f79')
    return dict(color=col, rough=r, height=h + wart * 0.0024)


@material('assassin_crest', 'chitin')
def assassin_crest(g):
    """The wheel: black-brown teeth, polished on their tips."""
    x, y, z = g.xyz()
    col, r, h, fine, _ = hoar(g, '#38281e', '#140c08', '#5e4736', amount=0.4)
    rim = ((x - 0.135) * (x - 0.135) + (z - 0.258) * (z - 0.258)) ** 0.5
    tip = rim.step(0.098, 0.122)
    ribs = g.noise(1, 3, 0.6, vec=g.stretch(60, 20, 60))
    return dict(color=g.mix(tip * 0.7, col, '#1a0d08'), rough=(r - tip * 0.22).max(0.18), height=h + ribs * 0.0030)


@material('assassin_belly', 'chitin')
def assassin_belly(g):
    """Abdomen: rust-brown, with a chequered rim."""
    x, y, z = g.xyz()
    u, _ = g.span()
    col, r, h, fine, _ = hoar(g, '#5a3420', '#241209', '#8a5836', amount=0.35)
    rim = ((u - 0.5).abs() - 0.25).abs().step(0.075, 0.045)
    bar = ((x * 13.2 + 0.25).fract() - 0.5).abs().step(0.20, 0.27)
    col = g.mix(rim * 0.9, col, g.mix(bar, '#17100b', g.ramp(fine, (0.3, '#a9845a'), (0.7, '#d9bd8e'))))
    seam = ((x * 13.2 - 0.02).fract() - 0.5).abs().step(0.46, 0.5)
    return dict(color=g.mix(seam * 0.5, col, '#150c07'), rough=r, height=h - seam * 0.0035)


def assassin_veins(U, V):
    """Forewing from above (x, y): seams of the leathery part, cells of the membrane."""
    v = np.zeros(U.shape)
    for pts, w in (([(0.05, 0.052), (-0.06, 0.058), (-0.17, 0.040), (-0.215, 0.018)], 0.0022), ([(0.05, 0.030), (-0.07, 0.020), (-0.17, 0.004)], 0.0022),
                   ([(-0.17, 0.090), (-0.195, 0.055), (-0.215, 0.018), (-0.17, 0.0)], 0.0026), ([(-0.195, 0.055), (-0.27, 0.060), (-0.34, 0.045), (-0.385, 0.018)], 0.0020),
                   ([(-0.215, 0.018), (-0.29, 0.014), (-0.36, 0.004)], 0.0020), ([(-0.27, 0.060), (-0.28, 0.014)], 0.0016), ([(-0.335, 0.046), (-0.345, 0.006)], 0.0016)):
        v = np.maximum(v, ink(near(U, V, pts)[0], w, 0.0030))
    film = smooth((-0.150 - U - (V - 0.05) * 0.5) / 0.03)
    return v, film


@material('assassin_wing', 'chitin')
def assassin_wing(g):
    x, y, z = g.xyz()
    col, r, h, fine, big = hoar(g, '#54463a', '#251b14', '#7e6b57', amount=0.6)
    vein, film = paint(g, 'assassin', assassin_veins, x, y, (-0.42, -0.08), (0.08, 0.12), (1000, 400))
    bronze = g.ramp(big * 0.6 + fine * 0.3, (0.25, '#1a100a'), (0.5, '#3a2414'), (0.8, '#6e4a26'))
    col = g.mix(film * 0.92, col, bronze)
    col = g.mix(vein * 0.7, col, '#120a06')
    return dict(color=col, rough=g.math('ADD', r * (film.inv() * 0.75 + 0.25), film * 0.10), height=h * (film.inv() * 0.8 + 0.2) + vein * 0.0030)


@material('assassin_leg', 'chitin')
def assassin_leg(g):
    u, v = g.uv()
    _, s = g.span()
    fine, big = g.noise(80, 5, 0.65), g.noise(12, 3, 0.5)
    ring = ((s * 2.2 + 0.2 + (fine - 0.5) * 0.1).fract() - 0.5).abs().step(0.28, 0.36)
    lay = g.noise(1, 4, 0.65, vec=g.stretch(170, 30, 1, vec=g.vec(u, v)))
    col = g.ramp(big * 0.4 + fine * 0.5, (0.25, '#2f190f'), (0.5, '#5a3320'), (0.8, '#8c6040'))
    col = g.mix(ring * 0.7, col, '#150c07')
    col = g.mix((lay - 0.54).step(0.0, 0.14) * 0.4, col, '#a48f70')
    col = g.mix((s - 0.5).abs().step(0.44, 0.5) * 0.6, col, '#140a06')
    return dict(color=col, rough=0.50 + (fine - 0.5) * 0.4, height=fine * 0.0012 + lay * 0.0010)


mats.eye('assassin_eye', '#1a0705', '#7a2412', facets=700)


class Assassin(Spider):
    """The six-legged stand-in: same clips and stance, a beak instead of fangs."""

    def feel(self, p, t, k=1.0):
        for s, ph in (('l', 0.0), ('r', 0.42)):
            w = 1 if s == 'l' else -1
            p.yaw(f'ant_{s}_a', w * (3 + 9 * wave(t, 1, ph)) * k).pitch(f'ant_{s}_a', 8 * wave(t, 2, ph + 0.2) * k)
            p.yaw(f'ant_{s}_b', w * 10 * wave(t, 2, ph + 0.5) * k).pitch(f'ant_{s}_b', 14 * wave(t, 1, ph + 0.1) * k)

    def idle(self, p, t):
        # Rocks on its stilts as twigs do in a draught.
        p.shift('thorax', x=0.010 * wave(t, 1), z=0.005 * wave(t, 2, 0.1)).roll('thorax', 1.6 * wave(t, 1, 0.25)).pitch('thorax', 1.4 * wave(t, 1, 0.5))
        p.pitch('abdomen', 1.5 * wave(t, 1, 0.2))
        p.yaw('head', 12 * wave(t, 1, 0.1) * abs(wave(t, 1))).pitch('head', 4 * wave(t, 1, 0.6))
        p.pitch('beak', 9 * bump(t, 0.2, 0.5))
        self.feel(p, t)
        k = bump(t, 0.55, 0.85)
        p.foot('fore_r', dx=0.02 * k, dz=0.12 * k + 0.014 * k * math.sin(t * 46))
        p.stand()

    def walk(self, p, t):
        p.shift('thorax', z=0.009 * wave(t, 2, 0.1), y=0.005 * wave(t, 1))
        p.yaw('thorax', 2.0 * wave(t, 1, 0.05)).roll('thorax', 2.4 * wave(t, 1, 0.3)).pitch('thorax', 1.6 * wave(t, 2, 0.35))
        p.yaw('head', -2.5 * wave(t, 1, 0.12)).pitch('head', 2.5 * wave(t, 2, 0.5)).pitch('abdomen', 1.5 * wave(t, 2, 0.6))
        self.feel(p, t, 0.8)
        gait(p, t, self.m.stride, 0.075, 0.58)
        p.stand()

    def attack(self, p, t):
        """Forelegs up, beak unfolds, and the whole bug falls forward on the point."""
        r = key(t, (0, 0), (0.22, 1), (0.31, 1), (0.40, 0), (1, 0))
        hit = key(t, (0, 0), (0.31, 0), (0.40, 1), (0.60, 0.92), (1, 0))
        p.shift('thorax', x=-0.08 * r + 0.23 * hit, z=0.07 * r - 0.035 * hit)
        p.pitch('thorax', 25 * r - 11 * hit).pitch('abdomen', -17 * r + 5 * hit)
        p.pitch('head', 8 * r - 16 * hit).yaw('head', 5 * math.sin(t * 62) * bump(t, 0.40, 0.7))
        out = key(t, (0, 0), (0.10, 0), (0.31, 88), (0.40, 122), (0.66, 118), (1, 0))
        p.pitch('beak', out).pitch('beak2', out * 0.28)
        self.feel(p, t, 0.4)
        for s in 'lr':
            p.pitch(f'ant_{s}_a', 26 * r + 24 * hit)
            _, q = self.m.legs['fore_l']
            at = q[3] * (1 - r) + v3(0.60, 0.40, 0.60 + 0.02 * math.sin(t * 40)) * r
            at = at * (1 - hit) + v3(0.80, 0.13, 0.03) * hit + v3(0, 0, 0.09 * math.sin(math.pi * min(1, max(0, (t - 0.62) / 0.38))) * (t > 0.62))
            p.foot(f'fore_{s}', at=at)
        p.stand()

    def death(self, p, t):
        """Topples sideways onto its back; the long legs fold up like a broken umbrella."""
        c = key(t, (0, 0), (0.15, 0.04), (0.52, 0.6), (0.85, 1), (1, 1))
        p.roll('thorax', key(t, (0, 0), (0.14, 8), (0.46, -150), (0.60, -128), (0.74, -138), (1, -136)))
        p.pitch('thorax', -5 * c).yaw('thorax', 20 * c)
        p.pitch('abdomen', -6 * c).pitch('head', -18 * c).yaw('head', 14 * c)
        p.pitch('beak', 34 * c)
        for s in 'lr':
            w = 1 if s == 'l' else -1
            low = 1 if s == 'l' else 0           # this one ends up along the ground
            p.pitch(f'ant_{s}_a', (-24 - 31 * low) * c).yaw(f'ant_{s}_a', w * 26 * c).pitch(f'ant_{s}_b', (-38 + 32 * low) * c)
        way = {'fore': (0.235, 0.30), 'mid': (0.10, 0.0), 'hind': (-0.05, -0.35)}
        for n, (x, k) in way.items():
            fold(p, c, lambda leg, hip, toe: v3(x, 0.035, -0.02 if n == 'mid' else 0.0), pole=(k, 1, -0.35), foot=(-k * 0.5, -0.75, 0.45),
                 only=(f'{n}_l', f'{n}_r'), twitch=0.05 * bump(t, 0.35, 0.9), t=t + len(n) * 0.3)
        ground(p, self.m.trunk, share=key(t, (0, 0), (0.14, 0), (0.30, 0.6), (0.46, 1), (1, 1)))
        p.shift('thorax', z=key(t, (0, 0), (0.14, 0.02), (0.30, 0.14), (0.46, 0), (1, 0)))
        clear(p, smooth(t / 0.12), 0.012)


@asset('assassin_bug', 'units')
def assassin_bug():
    rng = np.random.default_rng(17)
    m = Model('assassin_bug', tris=(14000, 3000, 900))
    m.bone('thorax', 'root', (0.12, 0, 0.190))
    m.bone('abdomen', 'thorax', (0.03, 0, 0.190))
    m.bone('head', 'thorax', (0.272, 0, 0.200))

    # Thorax: a narrow collar, a waist, then wide shoulders with a blunt spine each.
    chest = body([-0.010, 0.002, 0.035, 0.075, 0.125, 0.170, 0.195, 0.225, 0.262, 0.280, 0.286],
                 [0.190, 0.190, 0.192, 0.194, 0.194, 0.194, 0.194, 0.195, 0.198, 0.200, 0.200],
                 [0.020, 0.070, 0.112, 0.130, 0.118, 0.086, 0.066, 0.068, 0.054, 0.036, 0.010],
                 [0.020, 0.050, 0.072, 0.084, 0.078, 0.060, 0.044, 0.048, 0.040, 0.026, 0.008],
                 [0.020, 0.050, 0.064, 0.070, 0.068, 0.062, 0.056, 0.052, 0.040, 0.026, 0.008], 'assassin_hide', 26, 30, power=2.25).bind('thorax')
    crest = wheel((0.135, 0, 0.258), 0.100, 10, 'assassin_crest', 0.0125, squash=1.04).bind('thorax')
    m.add(chest, crest)
    m.pair(spike((0.062, 0.112, 0.226), (0.046, 0.160, 0.252), 0.022, 'assassin_hide', 8, (0, 0.004, 0.004), 5).bind('thorax'),
           spike((0.246, 0.040, 0.226), (0.262, 0.056, 0.262), 0.013, 'assassin_hide', 6, rings=4).bind('thorax').set(lod=1),
           *[ball((x, y, z), 0.0085, 'assassin_hide', 6, 4).bind('thorax').set(lod=0) for x, y, z in ((0.205, 0.040, 0.232), (0.232, 0.030, 0.242), (0.160, 0.066, 0.250), (0.118, 0.088, 0.262), (0.080, 0.084, 0.268))])
    m.add(spike((0.014, 0, 0.250), (-0.040, 0, 0.300), 0.034, 'assassin_hide', 10, (0.004, 0, -0.004), 6).bind('thorax'))

    rear = boat([-0.435, -0.415, -0.36, -0.27, -0.17, -0.07, 0.0, 0.040], [0.194, 0.192, 0.188, 0.184, 0.184, 0.188, 0.190, 0.190],
                [0.020, 0.062, 0.112, 0.152, 0.164, 0.146, 0.112, 0.060], [0.010, 0.020, 0.034, 0.046, 0.050, 0.044, 0.034, 0.024],
                [0.010, 0.026, 0.046, 0.064, 0.070, 0.066, 0.056, 0.040], [0.004, 0.010, 0.022, 0.032, 0.034, 0.024, 0.008, 0.0], 'assassin_belly', 30, 30)
    # The rim is scalloped, one bulge to a segment.
    rear.deform(lambda c: c * np.stack([1 + 0 * c[:, 0], 1 + 0.05 * np.abs(np.sin((c[:, 0] + 0.02) * 13.2 * math.pi)) * smooth((np.abs(c[:, 1]) - 0.06) / 0.05), 1 + 0 * c[:, 0]], 1))
    m.add(rear.bind('abdomen'))
    # Forewings lie crossed in the hollow of the back.
    t = np.linspace(0, 1, 15)
    k = np.linspace(0, 1, 7)
    x = 0.045 - 0.440 * t
    out_, in_ = curve([0, 0.12, 0.40, 0.70, 0.90, 1], [0.062, 0.092, 0.106, 0.088, 0.056, 0.016], t), curve([0, 0.12, 0.40, 0.55, 0.85, 1], [0.008, -0.006, -0.012, -0.022, -0.030, 0.004], t)
    y = in_[:, None] + (out_ - in_)[:, None] * k
    z = curve([0, 0.15, 0.5, 1], [0.254, 0.246, 0.228, 0.214], t)[:, None] + 0.020 * np.cos(y / 0.115 * 1.35) - 0.012
    wing = sheet(np.stack([np.repeat(x[:, None], 7, 1), y, z], 2), 'assassin_wing', 0.004).bind('abdomen')
    if (wing.vertex_normals()[:, 2] * (wing.co[:, 2] - np.interp(wing.co[:, 0], x[::-1], z.mean(1)[::-1]))).sum() < 0:
        wing.flip()
    m.add(wing.set(aux=0.25), wing.mirror().move(0, 0, -0.0055))

    # Head: a long neck, eyes like beads on a rod, and the beak folded under the throat.
    head = body([0.262, 0.272, 0.298, 0.322, 0.340, 0.366, 0.392, 0.425, 0.452, 0.464], [0.200, 0.201, 0.205, 0.210, 0.212, 0.213, 0.212, 0.210, 0.206, 0.203],
                [0.014, 0.022, 0.024, 0.034, 0.030, 0.036, 0.032, 0.026, 0.020, 0.008], [0.012, 0.020, 0.022, 0.030, 0.026, 0.032, 0.029, 0.026, 0.020, 0.008],
                [0.012, 0.020, 0.022, 0.026, 0.026, 0.030, 0.028, 0.024, 0.020, 0.008], 'assassin_hide', 18, 24).bind('head')
    m.add(head)
    bug.eyes(m, (0.366, 0.036, 0.216), (0.0240, 0.0190, 0.0245), 'assassin_eye', segs=12, rings=8)
    m.pair(ball((0.330, 0.016, 0.240), 0.0075, 'assassin_eye', 7, 5).bind('head').set(lod=0),
           spike((0.428, 0.018, 0.224), (0.446, 0.030, 0.246), 0.011, 'assassin_hide', 6, rings=4).bind('head').set(lod=1))
    m.bone('beak', 'head', (0.452, 0, 0.198))
    m.bone('beak2', 'beak', (0.452, 0, 0.122))
    m.add(tube([(0.440, 0, 0.206), (0.472, 0, 0.186), (0.474, 0, 0.150), (0.452, 0, 0.122)], [0.017, 0.0195, 0.0185, 0.0150], 'assassin_leg', 10, 10).bind('beak'),
          ball((0.452, 0, 0.122), 0.0155, 'assassin_leg', 9, 6).bind('beak2', 'beak', lambda c: np.full(len(c), 0.5)),
          tube([(0.452, 0, 0.122), (0.418, 0, 0.104), (0.372, 0, 0.104), (0.318, 0, 0.122)], [0.0145, 0.0125, 0.0085, 0.0012], 'spider_fang', 9, 12).bind('beak2'))
    bug.antenna(m, (0.440, 0.022, 0.226), (0.540, 0.108, 0.316), (0.800, 0.262, 0.214), 0.0074, 'assassin_leg', club=0.45, beads=9, droop=(0, 0, 0.030))

    limbs(m, [((0.232, 0.046, 0.158), (0.430, 0.218, 0.334), (0.640, 0.330, 0.040), (0.705, 0.362, 0.004)),
              ((0.110, 0.078, 0.142), (0.168, 0.352, 0.372), (0.220, 0.624, 0.040), (0.232, 0.700, 0.004)),
              ((0.030, 0.074, 0.142), (-0.200, 0.306, 0.408), (-0.468, 0.528, 0.040), (-0.532, 0.582, 0.004))],
          'assassin_leg', [[0.0165, 0.0215, 0.0185, 0.0130], [0.0130, 0.0150, 0.0130, 0.0115], [0.0140, 0.0165, 0.0140, 0.0125]], [0.0105, 0.0088, 0.0082, 0.0100], [0.0078, 0.0060],
          segs=8, bow=1.2, sag=0.8, claws=1.7, coxa=1.5, rng=rng, hair=('hair_ash', 0.024, 60), spines=('spider_fang', 0.020, 5, 0.0022))
    lying = lambda p, n: n[:, 2] > -0.3
    bug.fuzz(m, chest, 230, 0.020, 'hair_ash', rng, lean=(-0.9, 0, 0), keep=lying)
    bug.fuzz(m, rear, 150, 0.020, 'hair_ash', rng, lean=(-0.8, 0, 0), keep=lambda p, n: np.abs(p[:, 1]) > 0.10)
    bug.fuzz(m, head, 60, 0.016, 'hair_ash', rng, lean=(0.6, 0, 0.1))
    m.trunk = [chest, crest, rear]
    m.stride = 0.60
    w = Assassin(m)
    m.clip('idle', 4.6, w.idle, 20)
    m.clip('walk', 0.75, w.walk, 30)
    m.clip('attack', 0.95, w.attack, 40, loop=False)
    m.clip('death', 1.5, w.death, 30, loop=False)
    return m


# ------------------------------------------------------------------ insect wings

class Wing:
    """Planform with drawn venation. Plane coordinates: s from hinge to tip, c
    across it, leading edge positive. le, te are (s, c) control points; veins are
    ((points), half width) in the same plane."""

    def __init__(self, name, le, te, veins, clear, vein, rows=17, cols=8, film=0.10, turn=(0.0, 1.0), clouds=(), smoke='#2a1a0e', stain=None, rough=0.12, ridge=0.004, px=(420, 1000)):
        le, te = np.asarray(le, float), np.asarray(te, float)
        L = le[-1, 0]
        s = L * (1 - (1 - np.linspace(0, 1, rows)) ** 1.35)
        self.s, self.le, self.te = s, curve(le[:, 0], le[:, 1], s), curve(te[:, 0], te[:, 1], s)
        self.k = np.linspace(0, 1, cols)
        self.name = name

        def draw(U, V, at):
            S = np.interp(V, at, self.s)
            lead, trail = np.interp(S, self.s, self.le), np.interp(S, self.s, self.te)
            C = lead + (trail - lead) * U
            ink_ = np.zeros(U.shape)
            for pts, w in veins:
                d, a = near(S, C, curve(np.linspace(0, 1, len(pts)), np.asarray(pts, float), np.linspace(0, 1, max(8, len(pts) * 4))) if len(pts) > 2 else pts)
                ink_ = np.maximum(ink_, ink(d, w * (1 - 0.35 * a), 0.0035))
            edge = np.maximum(ink(np.abs(C - trail), 0.0016, 0.004), ink(np.abs(L - S), 0.002, 0.005))
            fog = np.zeros(U.shape)
            for a, b, r in clouds:
                fog = np.maximum(fog, 1 - smooth(np.hypot(S - a, C - b) / r))
            return np.maximum(ink_, edge), S / L, fog

        def fn(g):
            u, v = g.span()
            at = self.arc
            net, along, fog = paint(g, name, lambda U, V: draw(U, V, at), u, v, (0, 0), (1, 1), px)
            n = g.noise(9, 4, 0.55)
            col = g.ramp(n, (0.3, clear), (0.7, mats.g_shift(clear)))
            veins_ = g.mix(along.step(*turn), *(vein if isinstance(vein, tuple) else (vein, vein)))
            col = g.mix(net, col, veins_)
            op = net * 0.80 + film + (n - 0.5) * 0.05
            if clouds:
                col = g.mix(fog * (1 - net) * 0.9, col, smoke)
                op = op + fog * 0.5
            if stain:                                    # (s from, s to, colour, opacity)
                a, b, c, o = stain
                k = along.step(a, b)
                col = g.mix(k * (1 - net) * 0.8, col, c)
                op = op + k * o
            wrinkle = g.noise(26, 4, 0.6, 0.5)
            return dict(color=col, rough=rough + net * 0.25 + (wrinkle - 0.5) * 0.08, height=net * ridge + wrinkle * 0.0022, team=op.sat())
        mats.define(name, 'wing', fn)

    def part(self, hinge, tipward, forward, camber=0.10, ripple=0.0, sweep=None):
        """The sheet, hinge at `hinge`, running along `tipward`, leading edge
        towards `forward`. `sweep(s, c)` may add an offset along the normal."""
        t = unit(tipward)
        f = unit(np.asarray(forward, float) - t * (np.asarray(forward, float) @ t))
        n = np.cross(t, f) * (1 if np.cross(t, f)[2] >= 0 else -1)
        g = []
        for s, a, b in zip(self.s, self.le, self.te):
            c = a + (b - a) * self.k
            w = (a - b) * camber * np.sin(math.pi * self.k) ** 0.8 + ripple * np.cos(self.k * TAU * 2.5) * (a - b)
            if sweep is not None:
                w = w + sweep(s, c)
            g.append(np.asarray(hinge, float) + t * s + np.outer(c, f) + np.outer(w, n))
        g = np.array(g)
        prof = np.linalg.norm(np.diff(g, axis=0), axis=2).max(1)
        at = np.concatenate([[0], np.cumsum(np.maximum(prof, 1e-6))])
        self.arc = at / at[-1]
        p = sheet(g, self.name)
        if p.vertex_normals()[:, 2].sum() < 0:
            p.flip()
        lead = np.tile(np.exp(-(self.k / 0.09) ** 2), len(self.s))
        p.aux[:] = lead[:len(p.aux)]
        self.way = t, f
        return p

    def aim(self, p, bone, tipward, forward, k=1.0, side=None):
        """Swing the wing on `bone` (named for the left) and its twin from the rest
        pose towards new directions, k = 0..1. Left-hand numbers."""
        t0, f0 = self.way
        t1 = unit(t0 * (1 - k) + unit(tipward) * k)
        f1 = f0 * (1 - k) + unit(forward) * k
        r = basis(t1, f1) @ basis(t0, f0).T
        m = np.diag([1.0, -1.0, 1.0])
        if side in (None, 'l'):
            p.R[bone] = r
        if side in (None, 'r'):
            p.R[bone[:-2] + '_r'] = m @ r @ m
        return p


def flutter(t, frames, seed=0):
    """A value in -1..1 that jumps about from frame to frame, the same every loop."""
    i = int(round(t * frames)) % frames
    return (1 if i % 2 else -1) * (0.62 + 0.38 * math.sin(i * 12.9898 + seed * 78.233))


# ------------------------------------------------------------------ cicada

CICADA_CUTS = [-0.108, -0.172, -0.236, -0.298, -0.358, -0.412, -0.462, -0.508]


def cicada_front(U, V):
    """Head, collar and back from above: black figure on moss green, and the
    places that take the colony's pigment."""
    blot = lambda at, r, a=0, w=2.2: 1 - smooth(oval(U, V, at, r, a) * w - w * 0.55)
    line = lambda pts, w, soft=0.008: ink(near(U, V, pts)[0], w, soft)
    top = lambda *q: np.max(q, 0)
    # Head: a dark mask from eye to eye, round the three ocelli.
    head = top(blot((0.418, 0.0), (0.034, 0.080)), blot((0.396, 0.112), (0.030, 0.050), 20), line([(0.470, 0.026), (0.446, 0.085), (0.428, 0.140)], 0.005))
    # Pronotum: hourglass on the midline, two sunken furrows, dark front corners.
    waist = np.interp(U, [0.205, 0.236, 0.262, 0.300, 0.335, 0.368], [0.060, 0.056, 0.026, 0.014, 0.032, 0.070])
    pro = (U > 0.236) * (U < 0.372)
    neck = pro * top(ink(V - waist, 0.0, 0.010), line([(0.366, 0.062), (0.312, 0.084), (0.262, 0.126), (0.238, 0.142)], 0.0085),
                     line([(0.352, 0.118), (0.300, 0.142), (0.244, 0.182)], 0.0085), blot((0.356, 0.150), (0.026, 0.036)), blot((0.268, 0.082), (0.016, 0.020)),
                     blot((0.322, 0.114), (0.020, 0.012), -30))
    rim = np.maximum(ink(np.abs(U - 0.2375), 0.0045, 0.006), ink(np.abs(U - 0.203), 0.003, 0.006))
    # Mesonotum: black with narrow green arches.
    arch = top(line([(0.200, 0.026), (0.150, 0.033), (0.096, 0.052), (0.050, 0.050), (0.018, 0.030)], 0.0048),
               line([(0.200, 0.098), (0.140, 0.124), (0.070, 0.134), (0.010, 0.108)], 0.0052), ink(0.160 - V, 0.0, 0.012), blot((-0.030, 0.0), (0.040, 0.050)) * 0.9)
    k = top(head, neck, rim, (U < 0.200) * (1 - arch))
    dye = top(blot((0.108, 0.088), (0.092, 0.032), -7, 1.6), blot((0.112, 0.0), (0.072, 0.024), 0, 1.5),
              ink(np.abs(U - 0.220), 0.0120, 0.010) * smooth((V - 0.012) / 0.012) * smooth((0.182 - V) / 0.03))
    return k, dye * (1 - arch * 0.6)


def cicada_flank(U, V):
    """Side of the thorax (x, z): seams between the plates, soot round the legs."""
    seam = np.zeros(U.shape)
    for pts in ([(0.112, 0.300), (0.118, 0.230), (0.160, 0.170), (0.168, 0.110)], [(0.040, 0.300), (0.052, 0.220), (0.030, 0.170), (0.020, 0.110)],
                [(0.330, 0.250), (0.300, 0.205), (0.302, 0.120)], [(0.052, 0.220), (0.118, 0.215)], [(-0.030, 0.290), (-0.026, 0.200), (-0.050, 0.130)]):
        seam = np.maximum(seam, ink(near(U, V, pts)[0], 0.0022, 0.0055))
    soot = np.zeros(U.shape)
    for at, r, a in (((0.085, 0.262), (0.046, 0.024), 10), ((0.010, 0.190), (0.034, 0.050), 12), ((0.150, 0.150), (0.046, 0.036), 0), ((0.290, 0.148), (0.050, 0.034), 0),
                     ((0.226, 0.170), (0.018, 0.060), -8), ((0.345, 0.205), (0.024, 0.034), 0), ((0.100, 0.200), (0.020, 0.018), 0)):
        soot = np.maximum(soot, 1 - smooth(oval(U, V, at, r, a) * 1.8 - 0.8))
    return seam, soot


def cicada_rear(U, V):
    """Abdomen from above: a pale hem on every plate, a dyed saddle before it."""
    e = np.array([-0.050] + CICADA_CUTS + [-0.575])
    hem, dye = np.zeros(U.shape), np.zeros(U.shape)
    for i, (a, b) in enumerate(zip(e[:-1], e[1:])):
        w = a - b
        hem = np.maximum(hem, ink(np.abs(U - b - 0.0050), 0.0036, 0.005))
        half = np.interp(b, [-0.55, -0.4, -0.1], [0.022, 0.070, 0.098])
        if 0 < i < 8:
            d = np.abs(V - half * 0.56) / (half * 0.50)
            dye = np.maximum(dye, ink(np.abs(U - a + w * 0.46), w * (0.22 - 0.09 * np.clip(d, 0, 1) ** 2), 0.010) * smooth((1.15 - d) / 0.4))
    return hem, dye


def cicada_skin(g, k, dye, low, green, flour=0.0, seam=0.0):
    """Cuticle shared by body and head: k = black figure, dye = team pigment,
    low = belly side, flour = white bloom."""
    big, fine, grain = g.noise(9, 4, 0.6), g.noise(62, 5, 0.66), g.noise(240, 2, 0.5)
    speck = (g.noise(34, 5, 0.72, seed=5) - 0.50).step(0.0, 0.06)
    rug = g.noise(1, 4, 0.62, 0.9, vec=g.stretch(74, 34, 44), seed=3)              # crosswise wrinkles
    dot = g.cells(120, rand=0.95).step(0.30, 0.10)
    moss = g.ramp(big * 0.35 + fine * 0.35 + rug * 0.3, (0.30, green[0]), (0.50, green[1]), (0.72, green[2]))
    moss = g.mix((speck * 0.85 + dot * 0.5).sat(), moss, '#15140a')
    soot = g.ramp(fine * 0.7 + big * 0.3, (0.3, '#080705'), (0.55, '#16110b'), (0.8, '#33261a'))
    col = g.mix((k + (fine - 0.5) * 0.7).step(0.32, 0.62), moss, soot)
    col = g.mix(low * 0.85, col, g.ramp(fine, (0.3, '#6b5f3e'), (0.7, '#bfb084')))
    crease = g.ao(0.035).step(0.35, 0.95).inv()
    col = g.mix((crease * 0.75 + seam * 0.85).sat(), col, '#080604')
    lie = g.noise(1, 5, 0.7, 0.2, vec=g.stretch(60, 90, 60), seed=2)
    bloom = ((lie - 0.52 + flour * 0.24).step(0.0, 0.16) * (flour * 0.85 + low * 0.35 + 0.13)).sat()
    col = g.mix(bloom * 0.85, col, '#beb8a6')
    wear = (g.noise(34, 6, 0.74, seed=9) - 0.40).step(0.0, 0.06) * dot.inv()
    t = ((dye + (fine - 0.5) * 0.9 + (big - 0.5) * 0.5).step(0.40, 0.60) * wear * (1 - bloom * 0.5) * (1 - seam)).sat()
    return dict(color=col, rough=(0.44 + (fine - 0.5) * 0.5 + bloom * 0.35 + k * -0.08).max(0.16).min(0.95),
                height=fine * 0.0032 + rug * 0.0034 + grain * 0.0006 + big * 0.003 - dot * 0.0018 - seam * 0.0060, team=t * 0.92)


CICADA_MOSS = ('#26300f', '#4f6222', '#86944a')


@material('cicada_shell', 'chitin')
def cicada_shell(g):
    x, y, z = g.xyz()
    n = g.noise(30, 4, 0.6, seed=1) - 0.5
    up, low = z.step(0.232, 0.262), z.step(0.170, 0.118)
    k, dye = paint(g, 'cicada1', cicada_front, x + n * 0.016, y.abs() + n * 0.016, (-0.12, 0), (0.50, 0.22), (1000, 360))
    seam, soot = paint(g, 'cicada3', cicada_flank, x + n * 0.008, z + n * 0.008, (-0.12, 0.08), (0.40, 0.32), (900, 420))
    side = up.inv() * x.step(0.372, 0.360)
    return cicada_skin(g, g.mix(up, g.vec(soot, soot, soot), g.vec(k, k, k)) * 1.0, dye * up, low, CICADA_MOSS,
                       flour=x.step(0.03, -0.06) * 0.6 * side + low * 0.3, seam=seam * side)


@material('cicada_tergum', 'chitin')
def cicada_tergum(g):
    x, y, z = g.xyz()
    n = g.noise(34, 4, 0.6, seed=1) - 0.5
    mid = z - (x + 0.578) * 0.11 - 0.150
    hem, dye = paint(g, 'cicada2', cicada_rear, x + n * 0.009, y.abs() + n * 0.03, (-0.60, 0), (-0.02, 0.17), (1000, 300))
    low = mid.step(-0.020, -0.060)
    flour = (y.abs().step(0.085, 0.135) * x.step(-0.19, -0.11) * 0.62 + (x + 0.448).abs().step(0.040, 0.012) * mid.step(0.06, 0.0) * 0.6).sat() * low.inv()
    return cicada_skin(g, 1 - hem * 0.9, dye * mid.step(0.0, 0.03), low, ('#4a3a16', '#7c6a2c', '#ab9750'), flour=flour)


@material('cicada_face', 'chitin')
def cicada_face(g):
    """The swollen, ribbed pump-house of a sap drinker."""
    x, y, z = g.xyz()
    fine, big = g.noise(60, 5, 0.65), g.noise(10, 3, 0.5)
    groove = ((z * 62 + (fine - 0.5) * 0.25).fract() - 0.5).abs().step(0.24, 0.48) * y.abs().step(0.006, 0.016)
    col = g.ramp(big * 0.4 + fine * 0.5, (0.28, '#2c3413'), (0.52, '#5a672a'), (0.8, '#8e9150'))
    col = g.mix(groove * 0.94, col, '#0d0a06')
    col = g.mix((y.abs() + (fine - 0.5) * 0.02).step(0.014, 0.005) * 0.85, col, '#120e08')
    return dict(color=col, rough=0.38 + (fine - 0.5) * 0.4, height=fine * 0.0022 - groove * 0.003)


@material('cicada_limb', 'chitin')
def cicada_limb(g):
    _, s = g.span()
    fine, big = g.noise(64, 5, 0.65), g.noise(22, 4, 0.6)
    blot = (big + (s - 0.5).abs() * 0.35 - 0.57).step(0.0, 0.07)
    col = g.ramp(fine, (0.28, '#36361a'), (0.52, '#655d30'), (0.78, '#958754'))
    col = g.mix(blot * 0.9, col, g.ramp(fine, (0.3, '#0e0a06'), (0.7, '#2c1f0f')))
    col = g.mix(g.ao(0.03).step(0.35, 0.95).inv() * 0.6, col, '#0c0906')
    return dict(color=col, rough=0.44 + (fine - 0.5) * 0.45, height=fine * 0.0026)


mats.eye('cicada_eye', '#0b0705', '#2b1a0d', facets=620)
mats.chitin('cicada_claw', '#2a1b0d', '#0f0906', '#6a4c24', rough=0.24, mottle=0.4)
mats.earth('wild_earth', '#4d3a2a', '#24180f', '#836a4e', grain=44, height=1.2)


@material('cicada_ocellus', 'eye')
def cicada_ocellus(g):
    n = g.noise(60, 2, 0.5)
    return dict(color=g.ramp(n, (0.3, '#5e0d05'), (0.7, '#b02c14')), rough=0.08, height=n * 0.0001)


CICADA_FORE = Wing('cicada_fore',
    [(0, 0), (0.05, 0.020), (0.20, 0.040), (0.42, 0.047), (0.62, 0.030), (0.76, -0.008), (0.84, -0.060), (0.862, -0.105)],
    [(0, -0.040), (0.05, -0.078), (0.15, -0.142), (0.26, -0.196), (0.38, -0.224), (0.52, -0.232), (0.66, -0.216), (0.77, -0.180), (0.84, -0.135), (0.862, -0.105)],
    [([(0, -0.004), (0.05, 0.014), (0.20, 0.034), (0.42, 0.041), (0.62, 0.025), (0.76, -0.013), (0.838, -0.064)], 0.0056),
     ([(0, -0.018), (0.12, 0.010), (0.30, 0.026), (0.47, 0.034)], 0.0040),
     ([(0.0, -0.030), (0.09, -0.024), (0.22, -0.026), (0.335, -0.036)], 0.0034),
     ([(0.20, 0.016), (0.33, 0.006), (0.45, 0.004), (0.60, -0.004), (0.72, -0.024), (0.800, -0.056)], 0.0028),
     ([(0.335, -0.036), (0.44, -0.030), (0.53, -0.036), (0.66, -0.056), (0.812, -0.098)], 0.0028),
     ([(0.335, -0.036), (0.42, -0.070), (0.52, -0.088), (0.64, -0.112), (0.775, -0.150)], 0.0028),
     ([(0.09, -0.024), (0.105, -0.048), (0.17, -0.078), (0.26, -0.106)], 0.0032),
     ([(0.26, -0.106), (0.37, -0.112), (0.47, -0.128), (0.58, -0.158), (0.690, -0.190)], 0.0027),
     ([(0.26, -0.106), (0.32, -0.142), (0.390, -0.202)], 0.0027),
     ([(0.44, -0.121), (0.49, -0.160), (0.545, -0.213)], 0.0025),
     ([(0.02, -0.040), (0.10, -0.090), (0.20, -0.140), (0.34, -0.198), (0.385, -0.206)], 0.0032),
     ([(0.47, 0.034), (0.62, 0.012), (0.73, -0.018), (0.800, -0.056), (0.824, -0.104), (0.780, -0.150), (0.69, -0.190), (0.56, -0.213), (0.45, -0.212), (0.385, -0.206)], 0.0026),
     ([(0.44, 0.005), (0.475, -0.031)], 0.0027), ([(0.545, 0.0), (0.575, 0.018)], 0.0024), ([(0.555, -0.040), (0.565, -0.096)], 0.0027), ([(0.47, -0.080), (0.455, -0.122)], 0.0025),
     ([(0.655, -0.056), (0.645, -0.112)], 0.0022), ([(0.60, -0.102), (0.585, -0.158)], 0.0022)],
    '#8f8868', ('#5a6828', '#1a110a'), film=0.055, turn=(0.10, 0.55), clouds=[(0.458, -0.012, 0.030), (0.560, -0.066, 0.034), (0.800, -0.056, 0.018), (0.812, -0.098, 0.018), (0.775, -0.150, 0.018), (0.690, -0.190, 0.017)])

CICADA_HIND = Wing('cicada_hind',
    [(0, 0), (0.10, 0.018), (0.28, 0.024), (0.42, 0.000), (0.49, -0.052), (0.500, -0.075)],
    [(0, -0.040), (0.07, -0.115), (0.18, -0.170), (0.31, -0.180), (0.43, -0.142), (0.500, -0.075)],
    [([(0, -0.005), (0.10, 0.012), (0.28, 0.018), (0.42, -0.006), (0.485, -0.054)], 0.0040),
     ([(0, -0.018), (0.14, -0.014), (0.30, -0.018), (0.450, -0.060)], 0.0026), ([(0.14, -0.014), (0.26, -0.050), (0.445, -0.095)], 0.0024),
     ([(0, -0.030), (0.14, -0.062), (0.28, -0.092), (0.400, -0.130)], 0.0026), ([(0.14, -0.062), (0.24, -0.118), (0.310, -0.158)], 0.0024),
     ([(0, -0.038), (0.08, -0.090), (0.17, -0.150)], 0.0026), ([(0.27, -0.016), (0.265, -0.052)], 0.0022), ([(0.29, -0.058), (0.285, -0.094)], 0.0022),
     ([(0.450, -0.060), (0.460, -0.080), (0.400, -0.130), (0.310, -0.158), (0.17, -0.150)], 0.0022)],
    '#8f8868', ('#5a6828', '#20140b'), rows=11, cols=6, film=0.05, turn=(0.10, 0.6), px=(380, 620))


class Cicada(bug.Walker):
    """Heavy, deliberate, and very loud once she has dug herself in."""

    def bare(self, p):
        """No earth about her."""
        p.size('soil', 0.001).shift('soil', z=-0.5)

    def wings(self, p, k, lift=0.0, shake=0.0):
        """k = 0 folded like a roof .. 1 spread; `lift` raises the tips."""
        CICADA_FORE.aim(p, 'fwing_l', (-0.78, 0.60, 0.10 + lift + shake * 0.09), (0.52, 0.74, -0.42 - shake * 0.05), k)
        CICADA_HIND.aim(p, 'hwing_l', (-0.72, 0.68, -0.02 + lift - shake * 0.09), (0.60, 0.72, -0.34 + shake * 0.05), k)

    def idle(self, p, t):
        super().idle(p, t)
        self.bare(p)
        self.wings(p, 0.05 * bump(t, 0.34, 0.44) + 0.04 * bump(t, 0.44, 0.52))
        k = bump(t, 0.62, 0.86)                 # wipes an eye
        p.foot('fore_r', dx=-0.05 * k + 0.012 * k * math.sin(t * 60), dy=-0.05 * k, dz=0.13 * k)
        p.stand()

    def walk(self, p, t):
        super().walk(p, t)
        self.bare(p)
        p.roll('thorax', 2.2 * wave(t, 1, 0.3))
        self.wings(p, 0.02 + 0.015 * wave(t, 2, 0.2))

    def settle(self, p, c):
        """c = 0 standing .. 1 dug in, tail below ground and chest up."""
        c = float(c)
        p.pitch('thorax', 14.5 * c).shift('thorax', x=0.01 * c, z=-0.046 * c)
        p.pitch('head', -7 * c).pitch('abdomen', 6 * c)
        self.wings(p, 0.10 * c, lift=0.35)
        if c <= 0:
            return self.bare(p)
        p.shift('soil', z=-0.125 * (1 - c)).size('soil', 0.62 + 0.38 * c)

    def spread(self, p, c, dz=0.0):
        """Feet of a dug-in cicada: fore claws under, the rest braced wide."""
        for s in 'lr':
            p.foot(f'fore_{s}', dx=0.015 * c, dy=-0.055 * c, dz=-0.050 * c + dz)
            p.foot(f'mid_{s}', dx=0.05 * c, dy=0.015 * c, dz=0.010 * c)
            p.foot(f'hind_{s}', dx=0.0, dy=0.02 * c, dz=0.012 * c)

    def dig(self, p, t):
        """Scrapes, shuffles backwards into the hole and heaves the chest up."""
        c = key(t, (0, 0), (0.16, 0.06), (0.36, 0.34), (0.56, 0.58), (0.78, 0.92), (0.9, 1.0), (1, 1.0))
        busy = float(key(t, (0, 0), (0.12, 1), (0.74, 1), (0.92, 0), (1, 0)))
        self.settle(p, c)
        p.yaw('thorax', 4.0 * wave(t, 3) * busy).roll('thorax', 3.0 * wave(t, 3, 0.25) * busy)
        p.pitch('head', -9 * busy)
        self.spread(p, c)
        for s, ph in (('l', 0.0), ('r', 0.5)):
            u = (t * 5 + ph) % 1.0
            x = key(u, (0, 0.03), (0.55, -0.10), (1, 0.03))
            z = -0.03 if u < 0.55 else 0.06 * math.sin(math.pi * (u - 0.55) / 0.45)
            at = self.m.legs['fore_l'][1][3] + v3(0.015 * c, -0.055 * c, -0.050 * c)
            p.foot(f'fore_{s}', at=at + v3(x, -0.02, z) * busy)
        for s, ph in (('l', 0.2), ('r', 0.7)):
            p.foot(f'hind_{s}', dx=-0.03 * busy * max(0.0, wave(t, 3, ph)), dy=0.02 * c, dz=0.012 * c + 0.02 * busy * max(0.0, wave(t, 3, ph + 0.2)))
        p.stand()

    def sing(self, p, t):
        """Wings lift and blur, the drum of the abdomen pumps; loudest at 0.4."""
        e = float(key(t, (0, 0), (0.22, 0.80), (0.36, 0.94), (0.40, 1.0), (0.72, 0.92), (1, 0)))
        j = flutter(t, self.beat)
        self.settle(p, 1.0)
        self.wings(p, 0.10 + 0.55 * e, lift=0.35 + 0.10 * e, shake=1.0 * e * j)
        drum = wave(t, 9)
        p.pitch('abdomen', 5.0 * e + 2.8 * e * drum).size('abdomen', 1 + 0.035 * e * drum + 0.02 * e)
        p.pitch('thorax', 1.6 * e + 0.35 * e * j).shift('thorax', z=0.006 * e + 0.0014 * e * j)
        p.pitch('head', -3 * e)
        p.size('soil', 1 + 0.004 * e * j)
        self.spread(p, 1.0)
        p.stand()

    def death(self, p, t):
        """A last buzz, over onto her back, legs crossed on the chest."""
        c = key(t, (0, 0), (0.16, 0.05), (0.62, 1), (1, 1))
        self.bare(p)
        p.roll('thorax', key(t, (0, 0), (0.14, 9), (0.42, -150), (0.54, -186), (0.68, -172), (1, -175)))
        p.pitch('thorax', key(t, (0, 0), (0.42, 6), (1, 3))).yaw('thorax', 22 * c)
        p.pitch('abdomen', -8 * c).pitch('head', -5 * c)
        buzz = flutter(t, 45) * bump(t, 0.0, 0.62)
        for s, k in (('l', 0.85), ('r', 1.0)):
            CICADA_FORE.aim(p, 'fwing_l', (-0.93, 0.36, 0.015 + 0.10 * buzz), (0.36, 0.93, -0.02), c * k, s)
            CICADA_HIND.aim(p, 'hwing_l', (-0.86, 0.50, -0.02 - 0.10 * buzz), (0.50, 0.86, -0.02), c * k, s)
        fold(p, c, lambda leg, hip, toe: v3(hip[0] + (toe[0] - hip[0]) * 0.30, 0.030, hip[2] - 0.115), pole=(0, 1, 0.0), foot=(0.1, -0.9, -0.25), twitch=0.04 * bump(t, 0.35, 0.9), t=t)
        ground(p, self.m.trunk, share=key(t, (0, 0), (0.12, 0), (0.32, 0.8), (0.42, 1), (1, 1)))
        p.shift('thorax', z=key(t, (0, 0), (0.12, 0.03), (0.28, 0.13), (0.42, 0), (0.48, 0.025), (0.54, 0), (1, 0)))


@asset('cicada', 'units')
def cicada():
    from instar import props
    rng = np.random.default_rng(12)
    m = Model('cicada', tris=(14000, 3000, 900))
    m.bone('soil', 'root', (0, 0, 0))
    m.bone('thorax', 'root', (0.08, 0, 0.215))
    m.bone('abdomen', 'thorax', (-0.045, 0, 0.212))
    m.bone('head', 'thorax', (0.350, 0, 0.222))
    m.bone_pair('fwing_l', 'thorax', (0.105, 0.150, 0.306))
    m.bone_pair('hwing_l', 'thorax', (0.050, 0.143, 0.292))

    chest = body([-0.095, -0.080, -0.055, 0.00, 0.075, 0.145, 0.1965, 0.2035, 0.225, 0.290, 0.340, 0.366, 0.374],
                 [0.210, 0.210, 0.211, 0.213, 0.215, 0.216, 0.218, 0.218, 0.219, 0.222, 0.224, 0.225, 0.225],
                 [0.030, 0.090, 0.132, 0.162, 0.176, 0.178, 0.170, 0.207, 0.204, 0.184, 0.164, 0.146, 0.10],
                 [0.030, 0.076, 0.098, 0.126, 0.146, 0.139, 0.112, 0.124, 0.120, 0.094, 0.072, 0.058, 0.03],
                 [0.030, 0.076, 0.100, 0.114, 0.120, 0.117, 0.112, 0.114, 0.114, 0.108, 0.096, 0.082, 0.05], 'cicada_shell', 30, 26, power=2.3, sharp=[0.1965, 0.200, 0.2035]).bind('thorax')
    # The collar flares over the wing roots; furrows sink into the pronotum.
    def shape(c):
        x, y, z = c[:, 0], np.abs(c[:, 1]), c[:, 2]
        d, _ = near(x, y, [(0.362, 0.066), (0.312, 0.086), (0.262, 0.128)])
        e, _ = near(x, y, [(0.350, 0.122), (0.300, 0.142), (0.246, 0.180)])
        dip = (np.exp(-(d / 0.013) ** 2) + np.exp(-(e / 0.013) ** 2)) * 0.007 * (z > 0.24) * (x > 0.24)
        dome = np.exp(-((y - 0.075) / 0.035) ** 2) * smooth((0.19 - x) / 0.04) * smooth((x + 0.02) / 0.05) * 0.006 * (z > 0.24)
        return c + np.stack([0 * x, 0 * x, dome - dip], 1)
    chest.deform(shape)
    m.add(chest)
    # The cross-shaped boss behind the back plate.
    m.add(ball((-0.028, 0, 0.312), (0.032, 0.030, 0.018), 'cicada_shell', 12, 7).bind('thorax'))
    m.pair(tube([(-0.024, 0.004, 0.322), (0.000, 0.028, 0.336), (0.030, 0.050, 0.344)], [0.011, 0.010, 0.004], 'cicada_shell', 6, 6).bind('thorax').set(lod=1),
           tube([(-0.030, 0.004, 0.320), (-0.054, 0.030, 0.312), (-0.072, 0.058, 0.292)], [0.011, 0.010, 0.004], 'cicada_shell', 6, 6).bind('thorax').set(lod=1))

    rear = body([-0.578, -0.560, -0.505, -0.42, -0.32, -0.22, -0.12, -0.055, -0.030], [0.150, 0.151, 0.158, 0.170, 0.181, 0.190, 0.200, 0.208, 0.210],
                [0.010, 0.030, 0.070, 0.108, 0.135, 0.149, 0.151, 0.138, 0.080], [0.010, 0.028, 0.062, 0.090, 0.108, 0.117, 0.121, 0.110, 0.07],
                [0.010, 0.026, 0.055, 0.078, 0.090, 0.096, 0.098, 0.092, 0.06], 'cicada_tergum', 26, 18, power=2.15, sharp=around(CICADA_CUTS))
    m.add(plates(rear, CICADA_CUTS, 0.075).bind('abdomen'))
    m.pair(ball((-0.088, 0.126, 0.258), (0.046, 0.030, 0.044), 'cicada_tergum', 12, 8).bind('abdomen'),              # over the drums
           ball((-0.075, 0.070, 0.112), (0.070, 0.056, 0.014), 'cicada_tergum', 12, 6).bind('abdomen').set(lod=1),
           spike((-0.552, 0.012, 0.150), (-0.606, 0.006, 0.140), 0.012, 'cicada_claw', 6).bind('abdomen').set(lod=1))

    head = body([0.340, 0.352, 0.378, 0.408, 0.436, 0.462, 0.480], [0.222, 0.223, 0.225, 0.226, 0.225, 0.222, 0.220],
                [0.080, 0.146, 0.170, 0.160, 0.124, 0.074, 0.020], [0.030, 0.046, 0.053, 0.052, 0.045, 0.032, 0.010],
                [0.040, 0.075, 0.086, 0.086, 0.076, 0.056, 0.020], 'cicada_shell', 28, 16, power=2.35).bind('head')
    face = ball((0.458, 0, 0.186), (0.050, 0.062, 0.074), 'cicada_face', 16, 16)
    face.deform(lambda c: c + np.stack([0 * c[:, 0] + 0.0030 * np.cos((c[:, 2] * 62 - 0.5) * TAU) * smooth(np.abs(c[:, 1]) / 0.02), 0.0024 * np.sign(c[:, 1]) * np.cos((c[:, 2] * 62 - 0.5) * TAU) * smooth(np.abs(c[:, 1]) / 0.02), 0 * c[:, 0]], 1))
    m.add(head, face.bind('head'))
    bug.eyes(m, (0.390, 0.166, 0.238), (0.043, 0.037, 0.047), 'cicada_eye', segs=14, rings=9, tilt=14)
    m.add(ball((0.432, 0, 0.267), (0.0085, 0.0085, 0.0070), 'cicada_ocellus', 7, 4).bind('head').set(lod=1))
    m.pair(ball((0.408, 0.021, 0.2755), (0.0080, 0.0080, 0.0065), 'cicada_ocellus', 7, 4).bind('head').set(lod=1),
           ball((0.446, 0.088, 0.226), (0.024, 0.032, 0.011), 'cicada_shell', 9, 6).bind('head').set(lod=1),
           ball((0.466, 0.094, 0.212), 0.0090, 'cicada_claw', 7, 5).bind('head').set(lod=1),
           spike((0.468, 0.096, 0.213), (0.536, 0.146, 0.250), 0.0046, 'cicada_claw', 5, (0.006, 0, 0.010), 6).bind('head').set(lod=1))
    m.add(tube([(0.462, 0, 0.122), (0.440, 0, 0.090), (0.340, 0, 0.082), (0.210, 0, 0.088)], [0.017, 0.015, 0.010, 0.003], 'cicada_claw', 7, 10).bind('head').set(lod=1))

    out, down = (-0.86, 0.004, -0.170), (0, 0.80, -0.60)
    m.pair(CICADA_FORE.part((0.105, 0.150, 0.306), out, down, camber=0.10, ripple=0.004).bind('fwing_l'),
           CICADA_HIND.part((0.050, 0.143, 0.290), (-0.86, -0.004, -0.150), (0, 0.80, -0.60), camber=0.06).bind('hwing_l'),
           tube([(0.150, 0.146, 0.292), (0.106, 0.156, 0.303), (0.040, 0.166, 0.296)], [0.010, 0.017, 0.005], 'cicada_shell', 7, 7, flat=0.7).bind('fwing_l', 'thorax', lambda c: np.full(len(c), 0.5)).set(lod=1))

    limbs(m, [((0.292, 0.100, 0.122), (0.428, 0.192, 0.176), (0.486, 0.262, 0.036), (0.548, 0.290, 0.005)),
              ((0.150, 0.108, 0.112), (0.205, 0.262, 0.182), (0.220, 0.356, 0.036), (0.238, 0.426, 0.005)),
              ((0.020, 0.106, 0.112), (-0.062, 0.254, 0.176), (-0.172, 0.352, 0.036), (-0.238, 0.402, 0.005))],
          'cicada_limb', [[0.022, 0.036, 0.031, 0.020], [0.019, 0.023, 0.018, 0.014], [0.019, 0.023, 0.018, 0.015]], [0.0150, 0.0120, 0.0110], [0.0092, 0.0070],
          segs=7, rings=7, bow=0.35, claws=1.7, foot='cicada_claw', rng=rng, hair=('hair_silver', 0.017, 24), spines=('cicada_claw', 0.026, 4, 0.0042), beads=3)
    # Digging teeth under the fore thigh.
    m.pair(*[spike((0.292 + 0.136 * u, 0.100 + 0.092 * u, 0.122 + 0.054 * u - 0.016), (0.292 + 0.136 * u + 0.022, 0.100 + 0.092 * u + 0.012, 0.122 + 0.054 * u - 0.016 - l), 0.0095, 'cicada_claw', 5, rings=4).bind('fore_l_f').set(lod=1)
             for u, l in ((0.45, 0.034), (0.66, 0.044), (0.86, 0.032))])
    bug.fuzz(m, chest, 170, 0.017, 'hair_silver', rng, lean=(-1.5, 0, 0), keep=lambda p, n: (n[:, 2] < 0.75) & (n[:, 2] > -0.6))
    bug.fuzz(m, rear, 70, 0.016, 'hair_silver', rng, lean=(-1.6, 0, 0), keep=lambda p, n: (n[:, 2] < 0.7) & (n[:, 2] > -0.5))
    bug.fuzz(m, head, 50, 0.012, 'hair_silver', rng, lean=(0.9, 0, 0), keep=lambda p, n: n[:, 2] < 0.8)

    # Earth thrown up round the hole: a slumped, crumbling ring, lowest before her face.
    dirt = np.random.default_rng(3)
    ring = props.soil([(0.660, -0.03), (0.600, 0.012), (0.520, 0.062), (0.445, 0.080), (0.385, 0.036), (0.335, -0.03)], 'wild_earth', dirt, segs=38, rings=9, lump=0.050, scale=8.0, centre=(-0.06, 0), squash=0.86, floor=-0.03)

    def slump(c):
        a = np.arctan2(c[:, 1], c[:, 0] + 0.06)
        k = 0.78 + 0.55 * fbm(np.stack([np.cos(a), np.sin(a), 0 * a], 1), 2.6, 2, 4)
        out_ = 1 + 0.07 * fbm(np.stack([np.cos(a), np.sin(a), 0 * a + 3], 1), 3.4, 3, 8)
        return np.stack([(c[:, 0] + 0.06) * out_ - 0.06, c[:, 1] * out_, np.where(c[:, 2] > 0, c[:, 2] * k * (1 - 0.5 * smooth((c[:, 0] - 0.10) / 0.35)), c[:, 2])], 1)
    ring.deform(slump)
    P, N, _ = ring.sample(74, dirt, keep=lambda p, n: (n[:, 2] > 0.15) & (p[:, 2] > -0.004))
    k = np.argsort(-P[:, 2])                    # the first of each kind is the one that bakes: keep those in the open
    P, N = P[k], N[k]
    clods = []
    for k in range(4):                          # broken lumps, not balls
        q = ball((0, 0, 0), (1, 0.8, 0.7), 'wild_earth', 5, 3)
        q.deform(lambda c: c * (1 + 0.42 * fbm(c, 1.7, 2, 31 + k))[:, None])
        q.uv = [u * 0.03 for u in q.uv]
        clods.append(q)
    m.add(ring.bind('soil').set(variant=128, density=0.24))       # its strip is four tiles long; do not let it rule the atlas
    for i, (q, n) in enumerate(zip(P, N)):
        r = 0.010 + 0.026 * dirt.random() ** 3 if i > 3 else 0.026
        m.add(clods[i % 4].copy().scale(r).turn(dirt.normal(0, 1, 3), dirt.uniform(0, 360)).move(q + n * r * (0.35 if i > 3 else 0.80)).bind('soil').set(variant=128, lod=1 if r > 0.016 else 0))

    m.point('muzzle', (-0.120, 0, 0.330), 0.0, 'abdomen')
    m.trunk = [chest, rear, head]
    w = Cicada(m, stride=0.42, lift=0.045, duty=0.66, bob=0.004, sway=1.6, jaws=0, antennae=False)
    w.beat = 64
    m.clip('idle', 4.6, w.idle, 20)
    m.clip('walk', 0.9, w.walk, 30)
    m.clip('dig', 3.0, w.dig, 20, loop=False)
    m.clip('sing', 1.6, w.sing, 40)
    m.clip('death', 1.6, w.death, 30, loop=False)
    return m


# ------------------------------------------------------------------ hornet

FLY = 0.95                                      # how high the thorax hangs
HORNET_CUTS = [-0.126, -0.186, -0.242, -0.296, -0.346, -0.392]


def hornet_bands(U, V):
    """Gaster unrolled: x along, V the angle from the back (0) to the belly (pi).
    Dark roots of the plates with a point on the midline; one band is dyed."""
    e = [-0.050] + HORNET_CUTS + [-0.460]
    dark, dye, tone = np.zeros(U.shape), np.zeros(U.shape), np.zeros(U.shape)
    root = [0.86, 0.60, 0.40, 0.34, 0.30, 0.22, 0.0]
    for i, (a, b) in enumerate(zip(e[:-1], e[1:])):
        f = (a - U) / (a - b)
        here = (f >= 0) * (f < 1)
        edge = root[i] + (0.26 * np.exp(-(V / 0.20) ** 2) + 0.12 * np.exp(-((V - 1.05) / 0.22) ** 2)) * (0 < i < 6)
        k = 1 - smooth((f - edge) / 0.10 + 0.5)
        if 1 < i < 6:                           # drops of the root colour, one a side
            k = np.maximum(k, 1 - smooth(oval(f, V, (edge * 0 + 0.66, 0.62), (0.15, 0.13)) * 2.0 - 0.9))
        dark = np.maximum(dark, k * here)
        tone = np.where(here > 0, np.clip((f - edge) / max(1 - root[i], 0.1), 0, 1), tone)
        if i == 2:
            dye = np.maximum(dye, (1 - k) * here * smooth((0.99 - f) / 0.06) * smooth((2.1 - V) / 0.3))
    return dark, dye, tone


def hornet_shield(U, V):
    """Thorax from above: rust collar, dyed shield split by furrows, amber scutellum."""
    line = lambda pts, w: ink(near(U, V, pts)[0], w, 0.005)
    cut = np.maximum(line([(0.205, 0.0), (0.030, 0.0)], 0.0028), line([(0.190, 0.040), (0.120, 0.034), (0.052, 0.040)], 0.0030))
    dye = (1 - smooth(oval(U, V, (0.118, 0.0), (0.082, 0.070)) * 3.2 - 2.4)) * (1 - cut)
    rust = np.maximum(1 - smooth(oval(U, V, (0.232, 0.060), (0.036, 0.040), -40) * 1.8 - 0.8), 1 - smooth(oval(U, V, (0.016, 0.030), (0.014, 0.024)) * 1.8 - 0.8))
    return dye, rust, cut


def hornet_skin(g, dark, amber, dye, rough=0.34, furrow=0.0, pits=125, down=0.0):
    """Dark = 1 for the brown-black, 0 for amber; `down` lays short brown fur over it."""
    big, fine, grain = g.noise(9, 4, 0.6), g.noise(58, 5, 0.65), g.noise(230, 2, 0.5)
    dot = g.cells(pits, rand=0.95).step(0.28, 0.08)
    warm = g.ramp(big * 0.45 + fine * 0.5, (0.28, amber[0]), (0.52, amber[1]), (0.78, amber[2]))
    soot = g.ramp(fine * 0.6 + big * 0.4, (0.3, '#0c0603'), (0.55, '#241208'), (0.8, '#482511'))
    col = g.mix((dark + (fine - 0.5) * 0.45).step(0.34, 0.62), warm, soot)
    col = g.mix((g.ao(0.035).step(0.35, 0.95).inv() * 0.75 + furrow * 0.6).sat(), col, '#070302')
    col = g.mix(dot * 0.35, col, '#150a04')
    lay = 0.5
    if down:
        lay = g.noise(1, 5, 0.70, 0.3, vec=g.stretch(70, 300, 300), seed=6)
        col = g.mix(((lay - 0.44).step(0.0, 0.26) * down).sat(), col, g.ramp(big, (0.3, '#4a270e'), (0.7, '#8a5626')))
    wear = (g.noise(36, 6, 0.74, seed=9) - 0.38).step(0.0, 0.06)
    t = ((dye + (fine - 0.5) * 0.6 + (big - 0.5) * 0.3 + (lay - 0.5) * down * 1.2).step(0.40, 0.60) * wear * dot.inv()).sat()
    return dict(color=col, rough=(rough + (fine - 0.5) * 0.4 + dark * 0.06).max(0.14).min(0.95),
                height=fine * 0.0026 + grain * 0.0005 + big * 0.002 + (lay - 0.5) * down * 0.0050 - dot * 0.24 / pits - furrow * 0.004, team=t * 0.92)


HORNET_AMBER = ('#7d3a07', '#b8660f', '#dd9a34')


@material('hornet_gaster', 'chitin')
def hornet_gaster(g):
    x, y, z = g.xyz()
    n = g.noise(30, 4, 0.6, seed=1) - 0.5
    ang = g.math('ARCTAN2', y.abs(), z - FLY + 0.012 - (x + 0.06) * 0.075)
    dark, dye, tone = paint(g, 'hornet1', hornet_bands, x + n * 0.010, ang + n * 0.10, (-0.47, 0), (-0.05, math.pi), (1000, 500))
    out = hornet_skin(g, dark, HORNET_AMBER, dye, 0.28)
    blush = (0.62 - tone + n * 0.5).sat() * dark.inv()
    out['color'] = g.mix(blush * 0.75, g.mix((tone - 0.55).sat() * dark.inv() * 0.9, out['color'], '#e8b04a'), '#7c3006')
    return out


@material('hornet_thorax', 'chitin')
def hornet_thorax(g):
    x, y, z = g.xyz()
    n = g.noise(32, 4, 0.6, seed=1) - 0.5
    up = z.step(FLY + 0.030, FLY + 0.062)
    dye, rust, cut = paint(g, 'hornet2', hornet_shield, x + n * 0.010, y.abs() + n * 0.010, (-0.06, 0), (0.27, 0.12), (900, 340))
    return hornet_skin(g, 1 - rust * up * 0.9, ('#5a2508', '#94460f', '#bd6d24'), dye * up, 0.66, cut * up, 150, 0.62)


def hornet_face(U, V):
    """Front of the head (|y|, height): shield below, sockets, a dark brow."""
    rim = [(0.0, 0.004), (0.020, 0.000), (0.031, -0.018), (0.040, -0.050), (0.047, -0.078), (0.030, -0.093), (0.0, -0.088)]
    seam = ink(near(U, V, rim)[0], 0.0016, 0.0045)
    inside = smooth((np.interp(V, [-0.095, -0.078, -0.050, -0.018, 0.0, 0.004], [0.028, 0.047, 0.040, 0.031, 0.020, 0.0]) - U) / 0.006 + 0.5) * (V < 0.004) * (V > -0.095)
    pit = 1 - smooth(oval(U, V, (0.030, 0.026), (0.019, 0.017)) * 2.2 - 1.2)
    brow = np.maximum(1 - smooth(oval(U, V, (0.0, 0.074), (0.036, 0.026)) * 2.4 - 1.4), ink(near(U, V, [(0.0, 0.008), (0.0, 0.06)])[0], 0.0022, 0.006))
    brow = np.maximum(brow, ink(near(U, V, [(0.047, -0.078), (0.030, -0.093), (0.0, -0.088)])[0], 0.005, 0.008))
    return np.maximum(pit, brow), inside, seam


@material('hornet_head', 'chitin')
def hornet_head(g):
    x, y, z = g.xyz()
    n = g.noise(34, 4, 0.6, seed=1) - 0.5
    dark, shield, seam = paint(g, 'hornet3', hornet_face, y.abs() + n * 0.007, z - FLY + n * 0.007, (0, -0.11), (0.12, 0.10), (480, 840))
    front = x.step(0.292, 0.306)
    nape = x.step(0.262, 0.248)
    out = hornet_skin(g, (dark * front + nape + (1 - front) * dark * z.step(FLY + 0.05, FLY + 0.06)).sat() * 0.95, ('#6a2604', '#a34c0a', '#cf7a22'), 0.0, 0.36, seam * front, 210)
    out['color'] = g.mix(shield * front * 0.7, out['color'], g.ramp(g.noise(50, 4, 0.6), (0.3, '#b9701a'), (0.7, '#e6ad4c')))
    return out


@material('hornet_limb', 'chitin')
def hornet_limb(g):
    """Dark thighs, amber shins and feet."""
    _, s = g.span()
    z = g.xyz()[2]
    fine, big = g.noise(64, 5, 0.65), g.noise(16, 3, 0.5)
    low = (z + (fine - 0.5) * 0.05).step(FLY - 0.090, FLY - 0.130)
    col = g.mix(low, g.ramp(fine, (0.3, '#160a05'), (0.75, '#4a2410')), g.ramp(fine * 0.6 + big * 0.4, (0.28, '#7a3a0a'), (0.52, '#b26a18'), (0.78, '#dba040')))
    col = g.mix((s - 0.5).abs().step(0.42, 0.5) * 0.6, col, '#1c0d05')
    return dict(color=col, rough=0.36 + (fine - 0.5) * 0.4, height=fine * 0.0018)


bristle('hair_down', '#2e170a', '#a66f30', 0.024)
bristle('hair_gilt', '#8a5418', '#f0c164', 0.014)
bristle('hair_mane', '#6e3a0c', '#f2bd55', 0.046)
mats.eye('hornet_eye', '#0d0403', '#4a170b', facets=720)
mats.chitin('hornet_jaw', '#5a2208', '#120503', '#a04c14', rough=0.24, mottle=0.7)
mats.chitin('hornet_sting', '#3a1a0a', '#0a0403', '#8a4a1c', rough=0.14, mottle=0.4)


@material('hornet_blur', 'wing')
def hornet_blur(g):
    """What the eye keeps of a wing at a hundred beats a second: a smoky fan,
    streaked from the root, denser where the stroke turns."""
    u, v = g.span()
    streak = g.noise(1, 3, 0.6, vec=g.vec(u * 9.0, v * 0.7, 0.0))
    fine = g.noise(1, 2, 0.5, vec=g.vec(u * 34.0, v * 0.9, 4.0))
    side = u.step(0.0, 0.30) * u.step(1.0, 0.72)
    span = v.step(0.02, 0.30) * v.step(1.0, 0.86)
    lead = (u - 0.80).abs().step(0.10, 0.0) * 0.55
    op = (0.045 + (streak - 0.36).sat() * 0.36 + fine * 0.05 + lead * 0.16) * side * span
    return dict(color=g.ramp(streak, (0.3, '#6a4418'), (0.7, '#c79a56')), rough=0.35, height=streak * 0.002, team=op.sat())


HORNET_FORE = Wing('hornet_fore',
    [(0, 0), (0.05, 0.006), (0.20, 0.010), (0.32, 0.004), (0.39, -0.014), (0.420, -0.042)],
    [(0, -0.022), (0.06, -0.038), (0.16, -0.070), (0.26, -0.100), (0.34, -0.104), (0.40, -0.078), (0.420, -0.042)],
    [([(0, -0.004), (0.10, 0.003), (0.24, 0.005)], 0.0040), ([(0.236, 0.002), (0.266, -0.001)], 0.0058), ([(0.266, 0.001), (0.31, 0.000), (0.366, -0.008)], 0.0020),
     ([(0.165, -0.010), (0.235, -0.021), (0.30, -0.028), (0.366, -0.009)], 0.0019), ([(0.105, 0.002), (0.135, -0.020), (0.150, -0.042)], 0.0022), ([(0.165, -0.010), (0.135, -0.020)], 0.0018),
     ([(0, -0.012), (0.08, -0.019), (0.150, -0.042), (0.22, -0.066), (0.30, -0.086)], 0.0024), ([(0, -0.018), (0.07, -0.033), (0.16, -0.061), (0.212, -0.084)], 0.0021),
     ([(0.135, -0.020), (0.175, -0.035), (0.215, -0.040), (0.258, -0.046), (0.30, -0.051), (0.365, -0.062)], 0.0019),
     ([(0.205, -0.017), (0.215, -0.040)], 0.0017), ([(0.245, -0.022), (0.258, -0.046)], 0.0017), ([(0.285, -0.027), (0.30, -0.051)], 0.0017),
     ([(0.215, -0.040), (0.205, -0.061)], 0.0017), ([(0.275, -0.048), (0.272, -0.077)], 0.0017), ([(0.10, -0.024), (0.105, -0.043)], 0.0017)],
    '#b57a2c', ('#4a2208', '#2c1406'), rows=13, cols=6, film=0.17, turn=(0.1, 0.7), rough=0.16, ridge=0.003, px=(300, 900))

HORNET_HIND = Wing('hornet_hind',
    [(0, 0), (0.10, 0.004), (0.20, -0.004), (0.255, -0.020), (0.270, -0.032)],
    [(0, -0.020), (0.08, -0.050), (0.17, -0.068), (0.24, -0.054), (0.270, -0.032)],
    [([(0, -0.003), (0.10, 0.000), (0.17, -0.004)], 0.0030), ([(0, -0.009), (0.08, -0.014), (0.16, -0.022), (0.235, -0.030)], 0.0019), ([(0, -0.015), (0.07, -0.032), (0.15, -0.050)], 0.0018),
     ([(0.12, -0.002), (0.13, -0.019)], 0.0016), ([(0.115, -0.017), (0.105, -0.041)], 0.0016)],
    '#b57a2c', ('#4a2208', '#2c1406'), rows=9, cols=5, film=0.15, rough=0.16, ridge=0.003, px=(260, 560))


def fan(hinge, L, a0, a1, mat, lift=0.0, bend=0.05, rows=6, cols=9):
    """The space one half of a wingbeat sweeps, seen from above: a sector from
    angle a0 (behind) to a1 (ahead of straight out)."""
    a = np.radians(np.linspace(a0, a1, cols))
    r = L * np.linspace(0.06, 1, rows)
    edge = 0.72 + 0.28 * np.sin(np.linspace(0.12, 0.96, cols) * math.pi) ** 0.6       # rounded ends
    g = [np.asarray(hinge, float) + np.stack([np.sin(a) * q * (1 - (1 - edge) * q / L), np.cos(a) * q * (1 - (1 - edge) * q / L), lift + bend * (q / L) ** 2 + 0 * a], 1) for q in r]
    p = sheet(np.array(g), mat)
    return p if p.vertex_normals()[:, 2].sum() > 0 else p.flip()


class Hornet:
    """Never lands but once."""

    def __init__(self, m):
        self.m = m

    def beat(self, p, t, frames, k=1.0, sweep=0.0):
        """Fans shiver round the top, middle and bottom of the stroke; the solid
        wing is caught somewhere new in each frame."""
        for i, a in enumerate((42, 9, -24)):
            p.both(f'blur{i + 1}_l', (0, 0, 1), -sweep + 5 * flutter(t, frames, i + 7)).both(f'blur{i + 1}_l', (1, 0, 0), a * k + 6 * flutter(t, frames, i + 1))
        j = flutter(t, frames, 4)
        p.both('fwing_l', (0, 0, 1), -sweep).both('fwing_l', (1, 0, 0), 12 + 15 * j)
        p.both('hwing_l', (0, 0, 1), -sweep).both('hwing_l', (1, 0, 0), 9 + 13 * j)

    def trail(self, p, t, back=0.0, n=1, k=1.0):
        """Legs hang loose and sway with the hum."""
        for i, leg in enumerate(self.m.legs):
            w = 1 if leg.endswith('_l') else -1
            f = {'f': 0.7, 'm': 1.0, 'h': 0.8}[leg[0]]
            p.turn(leg + '_f', (0, 1, 0), back * f + 3.0 * k * wave(t, n, i * 0.17)).turn(leg + '_f', (1, 0, 0), w * 3 * k * wave(t, n, i * 0.23 + 0.4))
            p.turn(leg + '_t', (0, 1, 0), back * 0.5 * f + 5 * k * wave(t, n, i * 0.17 + 0.15)).turn(leg + '_s', (0, 1, 0), back * 0.3 + 6 * k * wave(t, n, i * 0.17 + 0.3))

    def feel(self, p, t, n=1):
        for s, ph in (('l', 0.0), ('r', 0.31)):
            w = 1 if s == 'l' else -1
            p.yaw(f'ant_{s}_a', w * 9 * wave(t, 2 * n, ph)).pitch(f'ant_{s}_a', 7 * wave(t, 3 * n, ph + 0.2)).pitch(f'ant_{s}_b', 10 * wave(t, 2 * n, ph + 0.1))

    def idle(self, p, t):
        p.shift('thorax', x=0.024 * wave(t, 1, 0.1) + 0.007 * wave(t, 3), y=0.028 * wave(t, 1, 0.35), z=0.028 * wave(t, 2) + 0.009 * wave(t, 5, 0.2))
        p.roll('thorax', -4 * wave(t, 1, 0.6) + 1.2 * wave(t, 4)).pitch('thorax', 13 + 3 * wave(t, 2, 0.3)).yaw('thorax', 6 * wave(t, 1, 0.1))
        p.pitch('abdomen', 9 + 4 * wave(t, 2, 0.45)).pitch('tail', 8 + 4 * wave(t, 2, 0.55)).yaw('abdomen', -4 * wave(t, 1, 0.2))
        p.size('tail', 1 + 0.02 * wave(t, 8))
        p.pitch('head', -10 - 3 * wave(t, 2, 0.3)).yaw('head', 14 * wave(t, 1, 0.22) * abs(wave(t, 1, 0.22)) - 5 * wave(t, 1, 0.1))
        p.both('jaw_l', (0, 0, 1), 5 + 9 * bump(t, 0.55, 0.65) + 9 * bump(t, 0.66, 0.76))
        self.beat(p, t, self.frames['idle'])
        self.trail(p, t, 0, 2)
        self.feel(p, t)

    def walk(self, p, t):
        """Forward flight: nose down, gaster streaming, legs swept back."""
        p.shift('thorax', z=0.020 * wave(t, 1) + 0.006 * wave(t, 3), y=0.014 * wave(t, 1, 0.25))
        p.roll('thorax', 3.5 * wave(t, 1, 0.5)).pitch('thorax', -13 + 2 * wave(t, 1, 0.2)).yaw('thorax', 1.5 * wave(t, 1, 0.1))
        p.pitch('abdomen', 7 + 3 * wave(t, 1, 0.4)).pitch('tail', 5 + 3 * wave(t, 1, 0.5))
        p.pitch('head', 9)
        p.both('jaw_l', (0, 0, 1), 4)
        self.beat(p, t, self.frames['walk'], sweep=8)
        self.trail(p, t, 26, 1)
        for s in 'lr':
            w = 1 if s == 'l' else -1
            p.yaw(f'ant_{s}_a', -w * 10 + 3 * wave(t, 2)).pitch(f'ant_{s}_b', 5 * wave(t, 2, 0.2))

    def attack(self, p, t):
        """Hangs back, drops on the prey, doubles up and drives the sting in under herself."""
        x = key(t, (0, 0), (0.13, -0.07), (0.40, 0.33), (0.52, 0.34), (0.78, 0.10), (1, 0))
        z = key(t, (0, 0), (0.13, 0.07), (0.40, -0.375), (0.52, -0.355), (0.80, -0.04), (1, 0))
        dive = key(t, (0, 0), (0.13, 0), (0.25, 1), (0.36, 0.1), (0.40, 0), (1, 0))
        hit = key(t, (0, 0), (0.20, 0.10), (0.40, 1), (0.54, 0.96), (0.80, 0.12), (1, 0))
        p.shift('thorax', x=x, z=z + 0.010 * math.sin(t * 80) * bump(t, 0.38, 0.62))
        p.pitch('thorax', 13 * (1 - hit) + 12 * bump(t, 0.0, 0.24) - 30 * dive + 34 * hit)
        p.pitch('abdomen', 9 + 45 * hit).pitch('tail', 8 + 56 * hit)
        p.shift('sting', x=-0.062 * key(t, (0, 0), (0.30, 0), (0.40, 1), (0.52, 1), (0.66, 0), (1, 0)))
        p.pitch('head', -10 - 14 * hit).both('jaw_l', (0, 0, 1), key(t, (0, 5), (0.22, 34), (0.38, 36), (0.42, 6), (0.7, 10), (1, 5)))
        self.beat(p, t, self.frames['attack'], sweep=-10 * hit)
        self.trail(p, t, 20 * dive, 1, 0.5)
        if hit > 0.12:                          # the legs clutch
            k = (hit - 0.12) / 0.88
            for s in 'lr':
                for n, at, pole in (('fore', (0.345, 0.075, FLY - 0.215), (0.6, 1, 0.3)), ('mid', (0.225, 0.155, FLY - 0.285), (0.5, 1, 0.2)), ('hind', (-0.010, 0.205, FLY - 0.275), (-0.5, 1, 0.3))):
                    q = self.m.legs[n + '_l'][1]
                    rest = q[3]
                    reach(p, f'{n}_{s}', rest + (v3(*at) - rest) * k, unit(q[1] - (q[0] + q[2]) / 2) * (1 - k) + unit(pole) * k, unit(q[3] - q[2]) * (1 - k) + unit(v3(0.25, -0.35, -0.9)) * k)
        self.feel(p, t)

    def death(self, p, t):
        """The hum breaks off; she spins down, strikes the ground and folds up."""
        land = 0.36
        s = min(1.0, (t / land) ** 1.8)
        c = key(t, (0, 0), (0.30, 0.05), (0.72, 1), (1, 1))
        live = float(1 - smooth(t / 0.30))
        p.roll('thorax', key(t, (0, 0), (0.12, 24), (0.36, -118), (0.46, -146), (0.60, -128), (1, -131)))
        p.yaw('thorax', key(t, (0, 0), (0.36, 95), (0.60, 126), (1, 128))).pitch('thorax', key(t, (0, 13), (0.18, -34), (0.36, -8), (0.5, 5), (1, 3)))
        p.pitch('abdomen', 9 + 17 * c + 6 * bump(t, 0.5, 0.75)).pitch('tail', 8 + 28 * c + 9 * bump(t, 0.52, 0.8)).yaw('tail', 7 * c)
        p.pitch('head', -10 - 14 * c).yaw('head', 10 * c).both('jaw_l', (0, 0, 1), 5 + 14 * c)
        p.shift('sting', x=-0.03 * c)
        for i in range(3):                      # the blur dies with her
            for q in 'lr':
                p.size(f'blur{i + 1}_{q}', max(live, 0.001))
        self.beat(p, t, self.frames['death'], k=live)
        way = {'fore': (0.215, 0.28), 'mid': (0.115, 0.05), 'hind': (-0.015, -0.30)}
        for n, (x, k) in way.items():
            for q in 'lr':
                h = self.m.legs[n + '_l'][1]
                at = h[3] + (v3(x, 0.040, FLY - 0.215) - h[3]) * c + v3(0, 0, 0.03 * bump(t, 0.4, 0.95) * math.sin(t * 66 + x * 40 + (q == 'l')))
                reach(p, f'{n}_{q}', at, unit(h[1] - (h[0] + h[2]) / 2) * (1 - c) + unit(v3(k, 1, -0.1)) * c, unit(h[3] - h[2]) * (1 - c) + unit(v3(-k * 0.4, -0.85, -0.2)) * c)
        for q, w_ in (('l', 1), ('r', -1)):
            p.pitch(f'ant_{q}_a', -26 * c).yaw(f'ant_{q}_a', w_ * 18 * c).pitch(f'ant_{q}_b', -30 * c)
        ground(p, self.m.trunk, share=s)
        p.shift('thorax', z=0.085 * math.sin(math.pi * min(1, max(0, (t - land) / 0.15))))
        self.drape(p, t, float(key(t, (0, 0), (0.10, 0.1), (0.42, 0.85), (0.62, 1), (1, 1))), float(key(t, (0, 0), (0.34, 0), (0.56, 1), (1, 1))))

    def drape(self, p, t, shut, flat):
        """Wings fold back as she falls; then one sticks out from under her and
        the other sinks to the soil on her far side."""
        if shut <= 0.05:
            return
        rest = {b[0]: b[2] for b in self.m.bones}
        R, T, _ = (x[self.m.bone_index('thorax')] for x in p.solve())
        ahead = unit(R[:, 0] * (1, 1, 0))
        shiver = 0.12 * flutter(t, self.frames['death'], 3) * bump(t, 0.1, 0.8)
        for q, w, back, tip, lead in (('l', 1, -0.62, (-0.90, 0.40, 0.17 + shiver), (0.42, 0.88, -0.22)), ('r', -1, -0.95, (-0.97, 0.12, 0.20 + shiver * 0.5), (0.16, 0.90, -0.40))):
            for wing, bone, lag in ((HORNET_FORE, 'fwing_l', 0.0), (HORNET_HIND, 'hwing_l', 0.30)):
                hinge = T + R @ (rest[bone] * (1, w, 1))
                way = unit(ahead * (back - lag) - np.cross(UP, ahead) * w)
                way = unit(way + UP * (0.012 - hinge[2]) / 0.40)
                local = lambda x: R.T @ x * (1, w, 1)
                wing.aim(p, bone, unit(v3(tip[0], tip[1] + lag * 0.27, tip[2] - lag * 0.13)) * (1 - flat) + local(way) * flat,
                         unit(lead) * (1 - flat) + local(np.cross(UP, way) * w) * flat, shut, q)


@asset('hornet', 'units')
def hornet():
    rng = np.random.default_rng(21)
    m = Model('hornet', tris=(14000, 3000, 900))
    Z = lambda *q: (q[0], q[1], q[2] + FLY)
    m.bone('thorax', 'root', Z(0.105, 0, 0.0))
    m.bone('abdomen', 'thorax', Z(-0.055, 0, -0.008))
    m.bone('tail', 'abdomen', Z(-0.215, 0, -0.018))
    m.bone('sting', 'tail', Z(-0.430, 0, -0.040))
    m.bone('head', 'thorax', Z(0.238, 0, 0.004))
    m.bone_pair('fwing_l', 'thorax', Z(0.125, 0.082, 0.070))
    m.bone_pair('hwing_l', 'thorax', Z(0.072, 0.080, 0.062))
    for i in range(3):
        m.bone_pair(f'blur{i + 1}_l', 'thorax', Z(0.105, 0.080, 0.070))

    chest = body([-0.050, -0.040, -0.012, 0.040, 0.100, 0.160, 0.208, 0.232, 0.246], FLY + np.array([-0.006, -0.006, 0.0, 0.002, 0.004, 0.004, 0.004, 0.004, 0.004]),
                 [0.022, 0.050, 0.080, 0.100, 0.106, 0.097, 0.074, 0.048, 0.022], [0.020, 0.048, 0.080, 0.106, 0.114, 0.106, 0.080, 0.050, 0.022],
                 [0.020, 0.046, 0.072, 0.090, 0.094, 0.086, 0.064, 0.042, 0.020], 'hornet_thorax', 26, 24, power=2.2)

    def seams(c):
        x, y, up = c[:, 0], np.abs(c[:, 1]), c[:, 2] > FLY + 0.03
        cut = np.exp(-((x - 0.034 - y * 0.10) / 0.0075) ** 2) * 0.010 + np.exp(-((x - 0.200 + y * 0.55) / 0.008) ** 2) * 0.007       # before the scutellum, behind the collar
        return c - unit(c - (0.10, 0, FLY)) * (cut * up)[:, None]
    chest.deform(seams).bind('thorax')
    m.add(chest, tube([Z(-0.030, 0, -0.004), Z(-0.056, 0, -0.008), Z(-0.082, 0, -0.012)], [0.026, 0.0165, 0.024], 'hornet_thorax', 10, 7).bind('abdomen', 'thorax', blend(-0.045, -0.065)))
    m.pair(tube([Z(0.158, 0.080, 0.056), Z(0.126, 0.098, 0.066), Z(0.088, 0.096, 0.062)], [0.007, 0.0145, 0.005], 'hornet_gaster', 7, 6, flat=0.7).bind('thorax').set(lod=1))

    # Cut off steeply in front, like every hornet's.
    rear = body([-0.450, -0.440, -0.410, -0.362, -0.300, -0.235, -0.170, -0.112, -0.086, -0.072, -0.064], FLY + np.array([-0.044, -0.043, -0.040, -0.034, -0.027, -0.021, -0.017, -0.014, -0.013, -0.012, -0.012]),
                [0.0, 0.020, 0.048, 0.081, 0.108, 0.121, 0.121, 0.108, 0.088, 0.058, 0.028], [0.0, 0.017, 0.040, 0.068, 0.093, 0.106, 0.107, 0.097, 0.080, 0.053, 0.026],
                [0.0, 0.016, 0.038, 0.062, 0.084, 0.094, 0.095, 0.086, 0.070, 0.047, 0.024], 'hornet_gaster', 26, 20, power=2.08, sharp=around(HORNET_CUTS))
    m.add(plates(rear, HORNET_CUTS, 0.070).bind('abdomen', 'tail', blend(-0.250, -0.180)))
    m.add(tube([Z(-0.350, 0, -0.032), Z(-0.430, 0, -0.042), Z(-0.500, 0, -0.050), Z(-0.560, 0, -0.050), Z(-0.606, 0, -0.040)], [0.0150, 0.0165, 0.0115, 0.0066, 0.0008], 'hornet_sting', 8, 11).bind('sting'))

    # A heart-shaped lens, flat in front, broad behind the eyes.
    head = body([0.238, 0.246, 0.264, 0.286, 0.306, 0.320, 0.330], FLY + np.array([0.004, 0.003, 0.002, 0.000, -0.004, -0.006, -0.008]),
                [0.040, 0.082, 0.107, 0.114, 0.106, 0.084, 0.044], [0.036, 0.062, 0.082, 0.087, 0.080, 0.062, 0.030],
                [0.040, 0.070, 0.092, 0.101, 0.098, 0.084, 0.050], 'hornet_head', 26, 15, power=2.35)
    head.deform(lambda c: c * np.stack([1 + 0 * c[:, 0], 1 - 0.34 * smooth((FLY - 0.020 - c[:, 2]) / 0.09), 1 + 0 * c[:, 0]], 1))      # narrow at the mouth
    m.add(head.bind('head'), ball(Z(0.324, 0, -0.046), (0.021, 0.043, 0.046), 'hornet_head', 14, 8, axis='x').bind('head'))
    eye = ball(Z(0.292, 0.087, 0.012), (0.033, 0.030, 0.066), 'hornet_eye', 14, 11)
    # Kidney-shaped: a bay for the antenna in the inner front edge.
    eye.deform(lambda c: c - np.stack([np.clip((c[:, 0] - 0.292) / 0.033, 0, 1), -0.45 * np.clip((c[:, 0] - 0.292) / 0.033, 0, 1), 0 * c[:, 0]], 1) * (0.019 * np.exp(-((c[:, 2] - FLY - 0.018) / 0.018) ** 2))[:, None])
    m.pair(eye.turn((1, 0, 0), 17, Z(0.292, 0.087, 0.012)).bind('head'))
    m.pair(ball(Z(0.284, 0.013, 0.085), 0.0060, 'cicada_ocellus', 6, 4).bind('head').set(lod=0))
    m.add(ball(Z(0.300, 0, 0.080), 0.0060, 'cicada_ocellus', 6, 4).bind('head').set(lod=0))
    bug.antenna(m, Z(0.330, 0.030, 0.026), Z(0.366, 0.082, 0.080), Z(0.486, 0.178, 0.022), 0.0088, 'hornet_limb', club=0.85, segs=7, beads=9, droop=(0.012, 0, 0.030), tip_mat='hornet_jaw')
    bug.jaws(m, Z(0.318, 0.046, -0.082), 0.092, 'hornet_jaw', width=0.44, curve_in=0.95, teeth=4, thick=0.26, drop=0.046, tooth=0.15)

    m.pair(HORNET_FORE.part(Z(0.125, 0.082, 0.070), (-0.30, 0.95, 0.06), (0.95, 0.30, 0.02), camber=0.05, ripple=0.004).bind('fwing_l'),
           HORNET_HIND.part(Z(0.072, 0.080, 0.062), (-0.46, 0.88, 0.03), (0.88, 0.46, 0.0), camber=0.05).bind('hwing_l'))
    for i, (a0, a1, L) in enumerate(((-46, 24, 0.43), (-52, 30, 0.44), (-44, 26, 0.42))):
        m.pair(fan(Z(0.105, 0.080, 0.070), L, a0, a1, 'hornet_blur', bend=(0.045, 0.02, -0.03)[i]).bind(f'blur{i + 1}_l').set(variant=128))

    limbs(m, [(Z(0.176, 0.046, -0.070), Z(0.246, 0.108, -0.092), Z(0.226, 0.112, -0.190), Z(0.178, 0.100, -0.262)),
              (Z(0.106, 0.054, -0.084), Z(0.122, 0.156, -0.096), Z(0.052, 0.170, -0.228), Z(-0.018, 0.162, -0.312)),
              (Z(0.030, 0.050, -0.078), Z(-0.062, 0.150, -0.068), Z(-0.190, 0.158, -0.206), Z(-0.288, 0.146, -0.284))],
          'hornet_limb', [0.0140, 0.0175, 0.0145, 0.0110], [0.0105, 0.0115, 0.0100, 0.0085], [0.0076, 0.0058], segs=7, rings=8, bow=0.5, claws=1.8, rng=rng, hair=('hair_gilt', 0.018, 20))
    bug.fuzz(m, chest, 1050, 0.027, 'hair_down', rng, lean=(-0.55, 0, 0.0), jitter=0.8, width=0.042)
    bug.fuzz(m, chest, 420, 0.034, 'hair_dark', rng, lean=(-0.40, 0, 0.0), jitter=0.8, width=0.034)
    bug.fuzz(m, head, 120, 0.014, 'hair_gilt', rng, lean=(0.2, 0, 0.2), width=0.05)
    bug.fuzz(m, rear, 160, 0.016, 'hair_gilt', rng, lean=(-1.0, 0, 0), width=0.05)

    # Elder Reaver: a mane, thorns on shoulder and back, barbs down the sting.
    elder = [spike(Z(0.196, 0.060, 0.056), Z(0.236, 0.136, 0.112), 0.020, 'hornet_jaw', 8, (0, 0.012, -0.010), 6).bind('thorax'),
             spike(Z(0.018, 0.030, 0.084), Z(-0.052, 0.060, 0.150), 0.017, 'hornet_jaw', 8, (-0.006, 0, 0.014), 6).bind('thorax')]
    m.pair(*[q.set(variant=16) for q in elder])
    P, N, B = chest.sample(520, rng, keep=lambda p, n: (p[:, 0] > 0.160) & (n[:, 2] > -0.6))
    m.add(hairs(P, N, B, 0.060, 0.0026, 'hair_mane', rng, lean=(-0.95, 0, 0.30), jitter=0.55).set(variant=16))
    m.add(*[spike(Z(x, 0, z), Z(x + 0.030, 0, z + k * 0.030), 0.0070, 'hornet_sting', 5, rings=4).bind('sting').set(variant=16, lod=1) for x, z, k in ((-0.566, -0.049, 1), (-0.540, -0.051, 1), (-0.510, -0.051, 1), (-0.553, -0.051, -1), (-0.524, -0.052, -1))])

    m.trunk = [chest, rear, head]
    m.stride = 1.2
    w = Hornet(m)
    w.frames = dict(idle=120, walk=23, attack=40, death=45)
    m.clip('idle', 4.0, w.idle, 30)
    m.clip('walk', 0.76, w.walk, 30)
    m.clip('attack', 1.0, w.attack, 40, loop=False)
    m.clip('death', 1.5, w.death, 30, loop=False)
    return m


# ------------------------------------------------------------------ orchid mantis

def bough(path, width, top, bot, mat, segs=22, rings=24, power=2.0, cuts=(), flare=0.0, **kw):
    """A body lofted along a curved path in the XZ plane, broad across Y. `cuts`
    (0..1 along the path) end the plates, each flaring by `flare` to its rear corner."""
    path = np.asarray(path, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    s /= s[-1]
    cuts = np.asarray(cuts, float)
    t = np.linspace(0, 1, rings)
    if len(cuts):
        t = np.unique(np.concatenate([t, cuts - 0.004, cuts + 0.004]))
    k = np.linspace(0, 1, len(width))
    c, w, a, b = curve(s, path, t), *(curve(k, v, t) for v in (width, top, bot))
    if len(cuts):
        e = np.concatenate([[0], cuts, [1]])
        i = np.clip(np.searchsorted(e, t, side='left') - 1, 0, len(e) - 2)
        g = ((t - e[i]) / (e[i + 1] - e[i])) ** 1.6
        w, a, b = w * (1 + flare * (g - 0.3)), a * (1 + flare * 0.6 * (g - 0.3)), b * (1 + flare * 0.6 * (g - 0.3))
    d = unit(np.gradient(c, t, axis=0))
    up = np.stack([-d[:, 2], 0 * t, d[:, 0]], 1) * np.where(d[0, 0] < 0, -1, 1)
    side = np.cross(up, d)
    q = np.linspace(0, TAU, segs, endpoint=False) - math.pi / 2
    e = 2.0 / power
    cy, sz = np.sign(np.cos(q)) * np.abs(np.cos(q)) ** e, np.sign(np.sin(q)) * np.abs(np.sin(q)) ** e
    g = [np.repeat(c[:1], segs, 0)] + [c[i] + np.outer(cy * w[i], side[i]) + np.outer(np.where(sz > 0, a[i], b[i]) * sz, up[i]) for i in range(len(t))] + [np.repeat(c[-1:], segs, 0)]
    return loft(np.array(g), mat, **kw)


def petal(a, b, side, W, mat, cup=0.18, bow=0.0, ruffle=0.10, rows=10, cols=7, blunt=0.62, lean=0.9, up=None, seed=0):
    """A lobe whose midrib runs from a to b, W = half widths towards +side and
    -side, `cup` drops the rims, `bow` arches the midrib."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ax = unit(b - a)
    side = unit(np.asarray(side, float) - ax * (np.asarray(side, float) @ ax))
    n = np.cross(ax, side)
    n = n * (1 if n @ np.asarray((0, 0, 1) if up is None else up, float) >= 0 else -1)
    W = W if isinstance(W, tuple) else (W, W)
    k = np.linspace(-1, 1, cols)
    g = []
    for t in np.linspace(0, 1, rows):
        out = math.sin(math.pi * t ** lean) ** blunt if 0 < t < 1 else 0.0
        w = np.where(k > 0, W[0], W[1]) * out
        wave_ = ruffle * w * np.sin(t * 13 + seed * 2.1 + np.sign(k) * 1.3) * np.abs(k) ** 2
        g.append(a + (b - a) * t + np.outer(k * w, side) + np.outer(bow * math.sin(math.pi * t) - cup * w * k ** 2 + wave_, n))
    p = sheet(np.array(g), mat)
    return p if (p.vertex_normals() @ n).sum() > 0 else p.flip()


def orchid(g, inner, mid, rim, hem=0.55):
    """Petal flesh: pale heart, flushed rim, veins fanning from the midrib."""
    u, v = g.span()
    big, fine = g.noise(9, 4, 0.55), g.noise(80, 4, 0.6)
    c = (u - 0.5).abs() * 2
    fan_ = ((v * 12 - c * 2.4 + (big - 0.5) * 0.8).fract() - 0.5).abs().step(0.10, 0.02)
    net = ((v * 31 - c * 5.0 + (big - 0.5) * 1.5).fract() - 0.5).abs().step(0.12, 0.02) * 0.45
    vein = fan_.max(net) * c.step(0.02, 0.12)
    lay = g.noise(1, 4, 0.65, vec=g.vec(c * 9.0, v * 60.0 - c * 6.0, u.step(0.49, 0.51) * 5.0))
    edge = (c + (big - 0.5) * 0.45 + (v - 0.5) * 0.25).step(hem - 0.22, hem + 0.42)
    edge = (edge + (lay - 0.5) * 0.5).sat()
    col = g.mix(edge, g.ramp(fine * 0.3 + big * 0.4 + lay * 0.3, (0.3, inner), (0.7, mid)), g.ramp(lay, (0.3, rim), (0.75, mats.g_shift(rim, 1.35))))
    col = g.mix(vein * 0.42, col, rim)
    col = g.mix(c.step(0.06, 0.0) * 0.35, col, '#b9b27c')
    freckle = (g.cells(70, rand=1.0).step(0.16, 0.08)) * (g.noise(16, 3, 0.6, seed=4) - 0.52).step(0.0, 0.1)
    col = g.mix(freckle * 0.55, col, '#7a3a44')
    t = (g.attr('team') + (big - 0.5) * 0.30 + (fine - 0.5) * 0.15).step(0.12, 0.90)
    return dict(color=col, rough=0.46 + (fine - 0.5) * 0.25, height=vein * 0.0018 + fine * 0.0009 + big * 0.003, team=t * 0.80)


@material('orchid_petal', 'leaf')
def orchid_petal(g):
    return orchid(g, '#d3bfae', '#ecdfd2', '#c25a80')


@material('orchid_frill', 'leaf')
def orchid_frill(g):
    return orchid(g, '#dda9b4', '#e6c0c4', '#a02a5e', 0.42)


TAIL_PATH = [(-0.108, 0, 0.246), (-0.195, 0, 0.236), (-0.290, 0, 0.258), (-0.372, 0, 0.328), (-0.414, 0, 0.422), (-0.416, 0, 0.500)]
TAIL_CUTS = [0.19, 0.33, 0.46, 0.58, 0.69, 0.79, 0.88]


def orchid_flesh(g, seams=0.0, stripe=0.0):
    """Skin like a petal's: aux = blush, team = the dyed wash."""
    u, v = g.uv()
    big, fine, grain = g.noise(8, 4, 0.6), g.noise(56, 5, 0.66), g.noise(220, 2, 0.5)
    lay = g.noise(1, 5, 0.68, 0.4, vec=g.stretch(190, 16, 1, vec=g.vec(u, v)))
    col = g.ramp(big * 0.45 + fine * 0.30 + lay * 0.25, (0.30, '#a98f80'), (0.46, '#d3bfae'), (0.60, '#e9dccb'), (0.78, '#f4ecdf'))
    blush = (g.attr('aux') * 1.1 + (big - 0.5) * 0.9 + (lay - 0.5) * 0.7).step(0.10, 1.05)
    col = g.mix(blush * 0.90, col, g.ramp(fine * 0.5 + lay * 0.5, (0.3, '#a5486c'), (0.7, '#d3849f')))
    col = g.mix((lay - 0.55).step(0.0, 0.14) * 0.30, col, '#9b6a5e')
    col = g.mix((g.ao(0.035).step(0.35, 0.95).inv() * 0.75 + seams * 0.8).sat(), col, '#7d4350')
    freckle = g.cells(85, rand=1.0).step(0.22, 0.10) * (g.noise(14, 3, 0.6, seed=4) - 0.47).step(0.0, 0.1)
    col = g.mix((freckle * 0.7 + stripe).sat(), col, '#6b3b36')
    t = (g.attr('team') + (big - 0.5) * 0.55 + (fine - 0.5) * 0.25 + (lay - 0.5) * 0.45).step(0.15, 1.0)
    return dict(color=col, rough=0.46 + (fine - 0.5) * 0.4, height=fine * 0.0024 + lay * 0.0022 + grain * 0.0004 + big * 0.004 - seams * 0.004, team=t * 0.74 * (1 - seams * 0.5))


@material('orchid_skin', 'soft')
def orchid_skin(g):
    x, y, z = g.xyz()
    # Leaf-green saddle where the raised prothorax begins, as in the living nymph.
    out = orchid_flesh(g)
    n = g.noise(40, 4, 0.6) - 0.5
    band = (x + z * 0.5 - 0.176 + n * 0.03).abs().step(0.017, 0.006) * x.step(-0.02, 0.0) * x.step(0.10, 0.08)
    out['color'] = g.mix(band * 0.75, out['color'], '#66702f')
    return out


@material('orchid_tail', 'soft')
def orchid_tail(g):
    """The abdomen, with its plate seams drawn from the side (x, z)."""
    x, y, z = g.xyz()
    path = np.asarray(TAIL_PATH, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    t = np.linspace(0, 1, 240)
    c = curve(s / s[-1], path, t)
    d = unit(np.gradient(c, t, axis=0))

    def draw(U, V):
        out = np.zeros(U.shape)
        for k in TAIL_CUTS:
            i = int(k * 239)
            q, w = c[i], v3(d[i][2], 0, -d[i][0])
            pts = [(q[0] + w[0] * h, q[2] + w[2] * h) for h in (-0.07, 0.07)]
            out = np.maximum(out, ink(near(U, V, pts)[0], 0.0011, 0.0045))
        return out
    n = g.noise(30, 4, 0.6) - 0.5
    seam = paint(g, 'orchid1', draw, x + n * 0.005, z + n * 0.005, (-0.46, 0.16), (-0.08, 0.52), (700, 660))
    return orchid_flesh(g, seam, y.abs().step(0.0035, 0.0012) * 0.35)


@material('orchid_limb', 'soft')
def orchid_limb(g):
    """White wax with pink joints and washed-out olive bands."""
    u, v = g.uv()
    _, s = g.span()
    big, fine = g.noise(14, 4, 0.55), g.noise(70, 4, 0.6)
    lay = g.noise(1, 4, 0.65, vec=g.stretch(220, 26, 1, vec=g.vec(u, v)))
    col = g.ramp(big * 0.4 + fine * 0.3 + lay * 0.3, (0.28, '#a78d7e'), (0.5, '#d8c5b4'), (0.75, '#efe4d6'))
    band = ((s * 2.4 + 0.30 + (big - 0.5) * 0.25 + (lay - 0.5) * 0.2).fract() - 0.5).abs().step(0.33, 0.43)
    col = g.mix(band * 0.70, col, '#6f6540')
    col = g.mix(((s - 0.5).abs() + (fine - 0.5) * 0.06).step(0.36, 0.5) * 0.8, col, '#a04a68')
    col = g.mix(g.ao(0.03).step(0.35, 0.95).inv() * 0.6, col, '#6c3844')
    return dict(color=col, rough=0.44 + (fine - 0.5) * 0.4, height=fine * 0.0020 + lay * 0.0012)


@material('mantis_eye', 'eye')
def mantis_eye(g):
    """Cones of smoky rose, faintly pin-striped, dark at the tip."""
    u, v = g.span()
    big = g.noise(30, 3, 0.5)
    pin = ((u * 17).fract() - 0.5).abs().step(0.10, 0.34)
    col = g.mix(pin * 0.55, '#5a2f3c', '#93646d')
    col = g.mix((v + (big - 0.5) * 0.2).step(0.50, 0.92) * 0.92, col, '#1d0a11')
    col = g.mix(v.step(0.16, 0.05) * 0.6, col, '#d9b8b0')
    return dict(color=col, rough=0.12, height=pin * 0.0002)


mats.chitin('mantis_thorn', '#7a3340', '#2a0f14', '#b86a70', rough=0.28, mottle=0.5)


class Mantis:
    """Four walking legs, two arms, and all the patience in the world."""
    STEP = {'mid_l': 0.00, 'hind_r': 0.05, 'mid_r': 0.50, 'hind_l': 0.55}

    def __init__(self, m):
        self.m = m
        h, k, a, e = m.legs['fore_l'][1]
        self.pray = a, unit(e - a), unit(k - (h + a) / 2)

    def arm(self, p, side, ankle, blade, elbow, k=1.0):
        """Foreleg from prayer (k = 0) towards a pose given by the end of the
        thigh, the direction of the blade and the way the elbow points."""
        a0, f0, e0 = self.pray
        _, (h, kn, a, e) = self.m.legs['fore_l']
        f = unit(f0 * (1 - k) + unit(blade) * k)
        at = a0 + (np.asarray(ankle, float) - a0) * k
        reach(p, f'fore_{side}', at + f * np.linalg.norm(e - a), e0 * (1 - k) + unit(elbow) * k, f)

    def stand(self, p, mid=(0, 0), hind=(0, 0)):
        for s in 'lr':
            for n, (x, y) in (('mid', mid), ('hind', hind)):
                if f'{n}_{s}' not in p.feet and f'{n}_{s}_f' not in p.R:
                    p.foot(f'{n}_{s}', dx=x, dy=y)
        return p

    def feel(self, p, t, k=1.0):
        for s, ph in (('l', 0.0), ('r', 0.4)):
            w = 1 if s == 'l' else -1
            p.yaw(f'ant_{s}_a', w * 7 * wave(t, 2, ph) * k).pitch(f'ant_{s}_a', 8 * wave(t, 3, ph + 0.2) * k).pitch(f'ant_{s}_b', 12 * wave(t, 2, ph + 0.5) * k)

    def idle(self, p, t):
        """Rocks from side to side like a bloom on its stalk; the head turns to look."""
        r = wave(t, 2)
        p.shift('thorax', y=0.013 * r, z=0.004 * wave(t, 4, 0.1)).roll('thorax', -3.4 * r).pitch('thorax', 1.4 * wave(t, 1, 0.3))
        p.roll('neck', 1.6 * r).yaw('neck', 5 * wave(t, 1, 0.1)).pitch('neck', 2.0 * wave(t, 2, 0.4))
        look = key(t, (0, 0), (0.10, 0), (0.15, 1), (0.40, 1), (0.46, -0.8), (0.72, -0.8), (0.77, 0), (1, 0))
        p.yaw('head', 34 * look).roll('head', 9 * look + 3 * r).pitch('head', 3 * wave(t, 1, 0.6))
        p.pitch('abdomen', -2.5 * wave(t, 1, 0.2)).roll('abdomen', -2.0 * wave(t, 2, 0.12)).pitch('tail', -4.0 * wave(t, 1, 0.1))
        self.feel(p, t)
        k = bump(t, 0.80, 0.98)
        self.arm(p, 'l', (0.330, 0.105, 0.330), (0.25, -0.25, -0.9), (0.2, 0.8, -0.5), 0.5 * k)
        self.arm(p, 'r', (0.330, 0.105, 0.330), (0.25, -0.25, -0.9), (0.2, 0.8, -0.5), 0.8 * bump(t, 0.50, 0.70))
        self.stand(p)

    def walk(self, p, t):
        """Stalks: each step a small sway forward and back."""
        p.shift('thorax', z=0.008 * wave(t, 2, 0.1), y=0.010 * wave(t, 1, 0.05), x=0.007 * wave(t, 2, 0.3))
        p.roll('thorax', -2.6 * wave(t, 1, 0.05)).yaw('thorax', 2.0 * wave(t, 1, 0.1)).pitch('thorax', 1.4 * wave(t, 2, 0.4))
        p.pitch('neck', -4 + 2.0 * wave(t, 2, 0.6)).yaw('neck', -1.6 * wave(t, 1, 0.1))
        p.pitch('head', 4 - 1.6 * wave(t, 2, 0.6)).yaw('head', -1.0 * wave(t, 1, 0.1))
        p.pitch('abdomen', 3.0 * wave(t, 2, 0.7)).yaw('abdomen', -2.0 * wave(t, 1, 0.2)).pitch('tail', 3.0 * wave(t, 2, 0.55))
        self.feel(p, t, 0.7)
        gait(p, t, self.m.stride, 0.060, 0.62, self.STEP)

    def camo(self, p, t):
        """Not an insect at all: a flower that happens to breathe."""
        r = wave(t, 1)
        p.shift('thorax', z=-0.082 + 0.002 * wave(t, 1, 0.3), y=0.005 * r, x=-0.01)
        p.roll('thorax', -1.7 * r).pitch('thorax', 4 + 0.9 * wave(t, 1, 0.3)).yaw('thorax', 1.2 * wave(t, 1, 0.15))
        p.pitch('neck', 20 + 0.8 * wave(t, 1, 0.4)).pitch('head', -46)
        p.pitch('abdomen', -13 + 1.0 * wave(t, 1, 0.55)).roll('abdomen', -0.8 * wave(t, 1, 0.1)).pitch('tail', -5 + 1.4 * wave(t, 1, 0.45))
        for s, w in (('l', 1), ('r', -1)):
            self.arm(p, s, (0.300, 0.092, 0.372), (0.10, -0.12, -0.98), (0.1, 0.9, -0.5), 1.0)
            p.pitch(f'ant_{s}_a', 34).yaw(f'ant_{s}_a', w * 12)
        self.stand(p, mid=(0.055, 0.060), hind=(-0.065, 0.055))

    def attack(self, p, t):
        """Leans back, then two arms that were not there a moment ago."""
        cock = key(t, (0, 0), (0.20, 1), (0.32, 1), (0.40, 0), (1, 0))
        out = key(t, (0, 0), (0.325, 0), (0.40, 1), (0.45, 1), (0.60, 0.40), (1, 0))
        grab = key(t, (0, 0), (0.40, 0), (0.47, 1), (0.74, 1), (1, 0))
        p.shift('thorax', x=-0.045 * cock + 0.095 * out, z=0.006 * cock - 0.030 * out)
        p.pitch('thorax', 6 * cock - 7 * out).pitch('neck', 11 * cock - 19 * out)
        p.pitch('head', -13 * cock + 20 * out - 16 * grab * (1 - out)).yaw('head', 7 * math.sin(t * 55) * bump(t, 0.5, 0.85))
        p.pitch('abdomen', -7 * cock + 7 * out).pitch('tail', -9 * cock + 14 * out)
        self.feel(p, t, 0.3)
        a0, f0, e0 = self.pray
        mix3 = lambda i, c, o, g: (np.asarray(i, float) * (1 - cock) + np.asarray(c, float) * cock) * (1 - out) + (np.asarray(o, float) * (1 - grab) + np.asarray(g, float) * grab) * out
        f1 = f0 * (1 - grab * (1 - out)) + unit(v3(0.12, -0.10, -0.98)) * grab * (1 - out)
        at = mix3(a0, (0.246, 0.082, 0.372), (0.492, 0.058, 0.292), (0.478, 0.044, 0.300))
        way = unit(mix3(f1, (0.16, -0.05, -0.98), (0.92, -0.12, -0.36), (-0.30, -0.16, -0.94)))
        pole = unit(mix3(e0, (0.30, 0.50, -0.80), (0.0, 0.78, -0.62), (0.0, 0.85, -0.50)))
        _, (h, kn, a, e) = self.m.legs['fore_l']
        for s in 'lr':
            reach(p, f'fore_{s}', at + way * np.linalg.norm(e - a), pole, way)
        self.stand(p)

    def death(self, p, t):
        """The stalk gives way: she sinks where she stood, spread like a fallen bloom."""
        c = key(t, (0, 0), (0.15, 0), (0.52, 1), (1, 1))
        p.roll('thorax', key(t, (0, 0), (0.15, -6), (0.48, 16), (0.60, 10), (1, 12)))
        p.pitch('thorax', key(t, (0, 0), (0.15, 7), (0.50, -4), (1, -2))).yaw('thorax', -9 * c)
        p.pitch('neck', key(t, (0, 0), (0.15, 9), (0.56, -39), (0.66, -32), (1, -35))).yaw('neck', -15 * c)
        p.pitch('head', key(t, (0, 0), (0.6, 4), (1, 8))).roll('head', 46 * c).yaw('head', -12 * c)
        p.pitch('abdomen', key(t, (0, 0), (0.15, -7), (0.50, 6), (1, 2))).yaw('abdomen', 6 * c)
        p.pitch('tail', key(t, (0, 0), (0.15, -10), (0.62, 58), (0.74, 47), (1, 51))).yaw('tail', 9 * c)
        for s, w in (('l', 1), ('r', -1)):
            p.pitch(f'ant_{s}_a', -34 * c).yaw(f'ant_{s}_b', w * 25 * c)
        ground(p, self.m.trunk, share=key(t, (0, 0), (0.15, 0), (0.46, 1), (1, 1)))
        # The legs slide apart until the lobes lie flat; one draws in, late.
        late = key(t, (0, 0), (0.62, 0), (0.92, 1), (1, 1))
        for leg, x, y in (('mid_l', 0.225, 0.520), ('mid_r', 0.255, 0.505), ('hind_l', -0.455 + 0.05 * late, 0.455 - 0.10 * late), ('hind_r', -0.345, 0.560)):
            e = self.m.legs[leg[:-1] + 'l'][1][3]
            p.foot(leg, at=e + (v3(x, y, 0.006) - e) * c + v3(0, 0, 0.05 * bump(t, 0.2, 0.5)))
        now = p.solve()
        for s, w, x, y in (('l', 1, 0.440, 0.150), ('r', -1, 0.330, -0.235)):
            self.arm(p, s, (0.330, 0.105, 0.330), (0.25, -0.25, -0.9), (0.2, 0.8, -0.5), 0.6 * bump(t, 0.05, 0.4))
            if c > 0:
                q = {k: p.R[f'fore_{s}_{k}'] for k in 'fts'}
                lay(p, f'fore_{s}', (x, y, 0.012), (0.2, w, 0.5), (-0.75, -0.55 * w, -0.05), now)
                for k in 'fts':
                    p.R[f'fore_{s}_{k}'] = between(q[k], p.R[f'fore_{s}_{k}'], c)


@asset('orchid_mantis', 'units')
def orchid_mantis():
    rng = np.random.default_rng(33)
    m = Model('orchid_mantis', tris=(14000, 3000, 900))
    m.bone('thorax', 'root', (-0.045, 0, 0.245))
    m.bone('abdomen', 'thorax', (-0.118, 0, 0.246))
    m.bone('tail', 'abdomen', (-0.262, 0, 0.250))          # lets the upturned end uncurl
    m.bone('neck', 'thorax', (0.005, 0, 0.262))
    m.bone('head', 'neck', (0.250, 0, 0.424))

    chest = body([-0.150, -0.136, -0.090, -0.030, 0.022, 0.046], [0.246, 0.246, 0.245, 0.247, 0.256, 0.262], [0.018, 0.044, 0.058, 0.056, 0.044, 0.014],
                 [0.018, 0.040, 0.048, 0.047, 0.040, 0.012], [0.018, 0.038, 0.047, 0.045, 0.036, 0.012], 'orchid_skin', 20, 18, power=2.2).bind('thorax')
    chest.set(aux=0.20)
    # The upturned abdomen: broad, thin-edged, notched along the sides.
    rear = bough(TAIL_PATH, [0.046, 0.104, 0.134, 0.126, 0.080, 0.012], [0.040, 0.050, 0.044, 0.032, 0.020, 0.005], [0.036, 0.054, 0.052, 0.036, 0.020, 0.005],
                 'orchid_tail', 26, 22, power=1.62, cuts=TAIL_CUTS, flare=0.13).bind('tail', 'abdomen', blend(-0.215, -0.345))
    rear.set(aux=lambda c: np.clip(smooth((np.abs(c[:, 1]) - 0.066) / 0.055) + smooth((c[:, 2] - 0.390) / 0.09), 0, 1),
             team=lambda c: smooth(1.35 - np.abs(c[:, 1]) / 0.062) * smooth((0.430 - c[:, 2]) / 0.09) * smooth((-0.120 - c[:, 0]) / 0.05))
    line = lambda x: np.interp(x, [-0.02, 0.06, 0.15, 0.225, 0.245], [0.252, 0.290, 0.348, 0.402, 0.415])
    neck = bough([(-0.020, 0, 0.252), (0.060, 0, 0.290), (0.150, 0, 0.348), (0.225, 0, 0.402), (0.250, 0, 0.420)],
                 [0.040, 0.031, 0.029, 0.045, 0.018], [0.036, 0.027, 0.027, 0.035, 0.012], [0.034, 0.026, 0.026, 0.032, 0.012], 'orchid_skin', 18, 18, power=2.1).bind('neck')
    neck.set(aux=lambda c: 0.40 * smooth((c[:, 0] - 0.16) / 0.06), team=lambda c: smooth((c[:, 2] - line(c[:, 0]) - 0.008) / 0.022) * smooth((0.200 - c[:, 0]) / 0.04) * smooth((c[:, 0] - 0.055) / 0.03))
    m.add(chest, rear, neck, tube([(0.236, 0, 0.412), (0.262, 0, 0.428), (0.286, 0, 0.438)], [0.020, 0.0150, 0.0170], 'orchid_limb', 10, 6).bind('neck', 'head', lambda c: 1 - smooth((c[:, 0] - 0.246) / 0.030)))

    # Wing buds, two pairs of small petals over the waist.
    for a, b, W in (((-0.012, 0.024, 0.292), (-0.138, 0.052, 0.304), 0.036), ((-0.062, 0.022, 0.292), (-0.182, 0.038, 0.296), 0.032)):
        q = petal(a, b, (0, 1, -0.25), W, 'orchid_petal', cup=0.35, bow=0.010, rows=8, cols=6).bind('thorax')
        m.pair(q.set(team=lambda c: 0.75 * smooth((c[:, 0] + 0.125) / 0.07)))

    # Head: a triangle with a cone at each upper corner.
    C = v3(0.288, 0, 0.449)
    skull = ball((0, 0, 0), (0.032, 0.070, 0.054), 'orchid_skin', 20, 14)
    skull.deform(lambda c: c * np.stack([0.75 + 0.35 * smooth((c[:, 2] + 0.05) / 0.09), 0.26 + 0.74 * smooth((c[:, 2] + 0.056) / 0.090), 1 + 0 * c[:, 0]], 1))
    q = np.linspace(0, 1, 9)
    cone = tube(v3(0.002, 0.040, 0.006) + np.outer(q, v3(0.010, 0.052, 0.066)), [0.018, 0.0265, 0.0270, 0.0215, 0.0135, 0.0060, 0.0015], 'mantis_eye', 13, 10)
    face = [skull.set(aux=lambda c: 0.55 * smooth((-0.01 - c[:, 2]) / 0.03)), ball((0.012, 0, -0.050), (0.013, 0.015, 0.015), 'mantis_thorn', 9, 6),
            tube([(0.022, 0, 0.034), (0.034, 0, 0.056), (0.032, 0, 0.084)], [0.0120, 0.0085, 0.0010], 'orchid_skin', 8, 6).set(aux=0.8)]
    for f in face + [cone]:
        f.turn((0, 1, 0), 14).move(C).bind('head')
    m.add(*face)
    m.pair(cone)
    m.pair(*[ball(C + v3(0.030, y, z), 0.0050, 'mantis_eye', 6, 4).bind('head').set(lod=0) for y, z in ((0.010, 0.036),)])
    bug.antenna(m, C + v3(0.034, 0.013, 0.020), None, C + v3(0.150, 0.088, 0.128), 0.0042, 'orchid_limb', club=0.45, segs=5, beads=7, droop=(0, 0, 0.024))

    joints = [((0.005, 0.044, 0.222), (0.090, 0.226, 0.326), (0.136, 0.342, 0.050), (0.164, 0.398, 0.005)),
              ((-0.088, 0.046, 0.222), (-0.232, 0.224, 0.342), (-0.322, 0.336, 0.050), (-0.362, 0.384, 0.005))]
    limbs(m, joints, 'orchid_limb', [0.0135, 0.0125, 0.0105, 0.0100], [0.0100, 0.0088, 0.0078, 0.0076], [0.0072, 0.0054], names=('mid', 'hind'), segs=8, rings=9, bow=0.3, claws=1.6, beads=4,
          rng=rng, spines=('mantis_thorn', 0.013, 4, 0.0022))
    # The petals she is named for, one broad lobe to a thigh.
    for n, (h, k, a, e), W in zip(('mid', 'hind'), joints, ((0.086, 0.060), (0.064, 0.086))):
        h, k = v3(*h), v3(*k)
        ax = k - h
        b = unit(np.cross((0, 0, 1), ax))
        m.pair(petal(h + ax * 0.10, k + ax * 0.03, b, W, 'orchid_petal', cup=0.16, bow=-0.004, rows=12, cols=9, blunt=0.58, lean=0.92, seed=1 if n == 'mid' else 4).bind(f'{n}_l_f'))
        # and a small one at the knee end of the shin
        k2, a2 = k, v3(*a)
        m.pair(petal(k2 + (a2 - k2) * 0.02, k2 + (a2 - k2) * 0.36, b, (0.017, 0.017), 'orchid_petal', cup=0.1, rows=6, cols=5, up=(0, 1, 0.3)).bind(f'{n}_l_t').set(lod=1))

    # Raptorial arms: hip, thigh blade with spines, shin that shuts on it like a clasp knife.
    c0, c1, c2, c3 = v3(0.216, 0.040, 0.372), v3(0.262, 0.072, 0.250), v3(0.330, 0.068, 0.390), v3(0.322, 0.064, 0.278)
    m.leg_pair('fore', c0, c1, c2, c3, 'neck')
    d, d2 = unit(c2 - c1), unit(c3 - c2)
    edge = unit(v3(0.90, 0, -0.42) - d * (v3(0.90, 0, -0.42) @ d))
    parts = [ball(c0, 0.0205, 'orchid_skin', 9, 6).bind('fore_l_f', 'neck', lambda c: np.full(len(c), 0.6)),
             tube([c0, (c0 + c1) / 2 + (0.006, 0.004, 0), c1], [0.0155, 0.0150, 0.0115, 0.0105], 'orchid_limb', 9, 8).bind('fore_l_f'),
             tube([c1 - d * 0.008, c1 + d * 0.030, c1 + d * 0.085, c1 + d * 0.130, c2 + d * 0.004], [0.0070, 0.0120, 0.0138, 0.0108, 0.0078], 'orchid_limb', 10, 12, flat=1.95).bind('fore_l_t'),
             tube([c2, c2 + d2 * 0.055, c3], [0.0092, 0.0084, 0.0066], 'orchid_limb', 8, 8, flat=1.25).bind('fore_l_s'),
             ball(c2, 0.0100, 'orchid_limb', 8, 5).bind('fore_l_s', 'fore_l_t', lambda c: np.full(len(c), 0.5)),
             spike(c3 - d2 * 0.004, c3 + d2 * 0.030 - edge * 0.020, 0.0066, 'mantis_thorn', 6, -d2 * 0.004 + edge * 0.010, 6).bind('fore_l_s'),
             tube([c3 + edge * 0.004, c3 + edge * 0.030 + (0, 0.004, -0.006), c3 + edge * 0.062 + (0, 0.010, 0.012)], [0.0044, 0.0038, 0.0022], 'orchid_limb', 5, 7).bind('fore_l_s').set(lod=1)]
    for i in range(6):
        u = 0.22 + 0.62 * i / 5
        q = c1 + d * u * 0.155 + edge * 0.021
        parts.append(spike(q, q + edge * (0.026 if i % 2 else 0.018) + d * 0.004, 0.0036, 'mantis_thorn', 5, rings=3).bind('fore_l_t').set(lod=1))
    for i in range(5):
        q = c2 + d2 * (0.030 + 0.016 * i) - edge * 0.007
        parts.append(spike(q, q - edge * 0.012 + d2 * 0.005, 0.0026, 'mantis_thorn', 4, rings=3).bind('fore_l_s').set(lod=1))
    m.pair(*parts)

    # Elder Orchid: a second whorl of petals, magenta at the rim.
    whorl = [(petal((0.090, 0.022, 0.330), (0.066, 0.140, 0.352), (1, 0.2, 0.3), 0.046, 'orchid_frill', cup=0.25, bow=0.012, rows=9, seed=2), 'neck'),
             (petal((0.168, 0.026, 0.382), (0.170, 0.134, 0.420), (1, 0.0, 0.5), 0.040, 'orchid_frill', cup=0.25, bow=0.012, rows=9, seed=5), 'neck'),
             (petal((-0.228, 0.104, 0.244), (-0.262, 0.196, 0.292), (1, 0.4, 0.1), 0.036, 'orchid_frill', cup=0.2, bow=0.008, rows=8, cols=6, seed=3), 'abdomen'),
             (petal((-0.328, 0.112, 0.290), (-0.392, 0.184, 0.362), (1, 0.6, 0.6), 0.034, 'orchid_frill', cup=0.2, bow=0.008, rows=8, cols=6, seed=6), 'tail'),
             (petal((0.276, 0.010, 0.488), (0.236, 0.040, 0.570), (0.3, 1, 0), 0.020, 'orchid_frill', cup=0.2, bow=0.006, rows=7, cols=5, up=(-1, 0, 0.3)), 'head')]
    m.pair(*[q.bind(b).set(variant=16) for q, b in whorl])

    m.trunk = [chest, rear, neck, skull]
    m.stride = 0.46
    w = Mantis(m)
    m.clip('idle', 4.8, w.idle, 20)
    m.clip('walk', 0.7, w.walk, 30)
    m.clip('camo', 5.0, w.camo, 15)
    m.clip('attack', 0.9, w.attack, 50, loop=False)
    m.clip('death', 1.5, w.death, 30, loop=False)
    return m
