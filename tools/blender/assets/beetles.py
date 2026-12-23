"""Beetles: Courser, Stag Knight, Bombardier, Roller, Hercules, Luminary.

Beetle anatomy, as built here: the head sits in the pronotum, which carries the
fore legs and hinges (bone 'pro') on the main body ('thorax'); mid and hind legs
hang under the wing cases. Wing cases are two shells that meet at the suture,
so their part UVs run from suture (0) to side margin (1) and from tip to base.
"""
import math
import numpy as np
from instar import bug, mats
from instar.geom import Model, Part, around, ball, body, curve, fbm, frames, hairs, loft, plates, rot, smooth, spike, tube, unit, v3, TAU
from instar.registry import asset
from instar.rig import Pose, basis, bump, gait, key, wave


# ------------------------------------------------------------------ materials

def stroke(u, v, pts):
    """Signed distance to a brush stroke through (u, v, radius) points."""
    out = None
    for (ax, ay, ra), (bx, by, rb) in zip(pts, pts[1:]):
        dx, dy = bx - ax, by - ay
        pu, pv = u - ax, v - ay
        h = ((pu * dx + pv * dy) / (dx * dx + dy * dy)).sat()
        ex, ey = pu - h * dx, pv - h * dy
        d = (ex * ex + ey * ey) ** 0.5 - (h * (rb - ra) + ra)
        out = d if out is None else out.min(d)
    return out


def cuticle(name, base, dark, light=None, rough=0.3, punct=(120, 0.4), relief=1.0, soil=0.5, deep=None,
            rim=None, sculpt=None, team=False, kind='chitin', mottle=0.6, ao=0.25):
    """Beetle shell. punct = (per tile, depth) of the fine punctures, `deep`
    their colour; `rim` tints thin side margins of wing cases; `soil` is how
    much litter dust sits in the recesses. sculpt(g, col, rough, height) may
    repaint or carve before dust and team colour go on; it may return a fourth
    value, a mask that replaces the vertex attribute for the team colour. ao is
    the reach of the baked occlusion: short for skins that lie under another."""
    def fn(g):
        big = g.noise(6, 3, 0.55, 0.4)
        mid = g.noise(31, 4, 0.55)
        tiny = g.noise(260, 2, 0.5)
        nz = g.normal()[2]
        tone = (big * 0.6 + mid * 0.5 - 0.05) * mottle + (1 - mottle) * 0.5 + nz * 0.12
        col = g.ramp(tone.sat(), (0.16, dark), (0.58, base), (0.95, light or base))
        h = mid * 0.0011 * relief + tiny * 0.00022 * relief
        r = rough + (mid - 0.5) * 0.18 + (tiny - 0.5) * 0.10
        pit = None
        if punct and punct[1]:
            keep = g.noise(9, 3, 0.6, seed=6).step(0.34, 0.56) * 0.7 + 0.3
            pit = g.cells(punct[0], rand=0.75).step(0.42, 0.06) * keep
            h = h - pit * 0.26 / punct[0] * punct[1]
            col = g.mix(pit * 0.7 * min(punct[1] * 1.6, 1.0), col, deep or dark)
            r = r + pit * 0.35
        # Hairline scratches catch the light on a shell that has lived a while.
        scr = g.noise(1, 2, 0.5, 0.6, vec=g.stretch(190, 24, 60)).step(0.70, 0.76) * g.noise(8, 2, seed=8).step(0.5, 0.65)
        r = r + scr * 0.12
        h = h - scr * 0.0003
        if rim:
            s, _ = g.span()
            col = g.mix(s.step(0.80, 0.95) * 0.7, col, rim)
        mask = None
        if sculpt:
            out = sculpt(g, col, r, h)
            col, r, h = out[:3]
            mask = out[3] if len(out) > 3 else None
        col = g.mix(g.ao(min(ao, 0.045)).step(0.35, 0.92).inv() * 0.7, col, dark)
        dust = (g.noise(12, 5, 0.7, seed=3) - 0.5).step(0.0, 0.2) * (nz + 0.1).sat() * 0.35
        dust = (dust + g.ao(min(ao, 0.02)).step(0.92, 0.45) * (nz + 0.6).sat() * g.noise(40, 4, 0.7, seed=4).step(0.35, 0.65)) * soil
        out = dict(ao=ao)
        if team:
            wear = (g.noise(34, 6, 0.72, seed=9) - 0.35).step(0.0, 0.05)
            t = ((mask if mask is not None else g.attr('team')) + (mid - 0.5) * 0.22).step(0.44, 0.56) * wear
            # Pigment under cuticle: grain and punctures show through it.
            t = t * (dust * 0.5).inv() * (big * 0.25 + 0.80).min(1.0)
            out['team'] = t if pit is None else t * (pit * 0.45).inv()
            h = h + t * 0.0009
            r = r * (t.inv() * 0.75 + 0.25) + t * 0.27
        out.update(color=g.mix(dust * 0.55, col, '#7d6a50'), rough=(r + dust * 0.3).max(0.07).min(0.95), height=h)
        return out
    return mats.define(name, kind, fn)


def rows(n, depth, dots=0.0, lead=0.08, pitch=60, broad=0.5):
    """Sculpt: n lengthwise grooves across a wing case, optionally dotted with
    punctures. `broad` below 0.5 gives narrow grooves between wide ribs."""
    def f(g, col, r, h):
        s, _ = g.span()
        _, v = g.uv()
        q = ((s - lead) / (0.94 - lead)).sat() * n
        off = (q.fract() - 0.5).abs()                       # 0.5 in the groove
        cut = off.step(0.5 - broad, 0.5)
        fade = s.step(0.96, 0.88) * s.step(lead * 0.4, lead)
        h = h - cut * depth * fade
        col = g.mix(cut * fade * 0.55, col, '#070504')
        if dots:
            w = g.vec(q + 0.5, v * pitch + (q + 0.5).floor() * 0.37)
            x, y, _ = g.xyz(w)
            d = (((x.fract() - 0.5) * 1.0) ** 2 + ((y.fract() - 0.5) * 0.9) ** 2) ** 0.5
            hole = d.step(0.34, 0.16) * fade
            h = h - hole * dots
            col = g.mix(hole * 0.5, col, '#070504')
        return col, r, h
    return f


def livery(inner, x_pad=0.05, edge='#0a0503', rim=0.90, soft=0.02):
    """Sculpt: a panel of team colour down the outer half of each wing case,
    leaving a dark wedge along the suture. inner = (t, s) points of its inner
    boundary from tip (0) to base (1)."""
    def f(g, col, r, h):
        s, t = g.span()
        lim = None
        for (t0, s0), (t1, s1) in zip(inner, inner[1:]):
            lim = t.step(t0, t1) * (s1 - s0) + (s0 if lim is None else lim)
        n = (g.noise(38, 4, 0.65, seed=2) - 0.5) * 0.07
        d = (lim - s).max(s - rim).max(inner[0][0] + x_pad - t).max(t - inner[-1][0] + x_pad) + n
        col = g.mix((s.step(0.07, 0.015) + s.step(rim, rim + 0.07) + t.step(0.94, 0.985)).sat() * 0.85, col, edge)
        col = g.mix(d.step(soft * 3.5, 0.0) * 0.8, col, edge)
        return col, r, h, d.step(soft * 0.5, -soft * 0.5)
    return f


def then(*fns):
    """Run several sculpts in turn; a team mask from any of them is kept."""
    def f(g, col, r, h):
        m = None
        for fn in fns:
            out = fn(g, col, r, h)
            col, r, h = out[:3]
            m = out[3] if len(out) > 3 else m
        return (col, r, h) if m is None else (col, r, h, m)
    return f


def ends(tip, root, a=0.35, b=0.12, grain=0.0016):
    """Sculpt: horn that darkens towards its point and its socket, with fine
    lengthwise grain."""
    def f(g, col, r, h):
        s, t = g.span()
        w = g.noise(1, 3, 0.6, vec=g.vec(s * 26, t * 5, 0.0))
        col = g.mix((w - 0.5).step(0.02, -0.15) * 0.28, col, tip)
        col = g.mix(t.step(1 - a, 0.96) * 0.9, col, tip)
        col = g.mix(t.step(b, 0.0) * 0.8, col, root)
        return col, r + (w - 0.5) * 0.12, h + w * grain
    return f


def shagreen(scale=150, depth=0.0016, tint=None):
    """Sculpt: fine leathery granules, the satin of a horned beetle's armour."""
    def f(g, col, r, h):
        d = g.cells(scale, 'SMOOTH_F1', rand=0.9, smooth=0.3).step(0.62, 0.08)
        if tint:
            col = g.mix(d * 0.3, col, tint)
        return col, r + (d - 0.5) * -0.08, h + d * depth
    return f


# ------------------------------------------------------------------ geometry

def stations(xs, n, sharp=None):
    e = 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, n))
    t = xs[0] + (xs[-1] - xs[0]) * (0.5 * e + 0.5 * np.linspace(0, 1, n))
    return t if sharp is None else np.unique(np.concatenate([t, np.asarray(sharp, float)]))


def even(p, n):
    """Points at equal distances along a smooth curve through p. n may be a
    list instead: how many steps to take between each two control points, which
    keeps a vertex on every one of them so that edges stay crisp."""
    d = np.concatenate([[0], np.cumsum(np.maximum(np.linalg.norm(np.diff(p, axis=0), axis=1), 1e-6))])
    if np.ndim(n):
        t = np.concatenate([[0]] + [d[i] + (d[i + 1] - d[i]) * np.arange(1, k + 1) / k for i, k in enumerate(n)])
        return curve(d, p, t)
    f = curve(d, p, np.linspace(0, d[-1], 90))
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(f, axis=0), axis=1))])
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, f[:, i]) for i in range(f.shape[1])], 1)


def hull(xs, half, mat, segs=13, rings=28, sharp=None, nose=0.3, **kw):
    """Body part symmetric about the XZ plane. half[i] is the cross-section at
    xs[i]: (y, z) points from the ridge of the back, round the left side, to
    the belly. Every section has the same number of points; segs as in even()."""
    xs, q = np.asarray(xs, float), np.asarray(half, float)
    t = stations(xs, rings, sharp)
    q = curve(xs, q.reshape(len(xs), -1), t).reshape(len(t), -1, 2)
    out = []
    for x, c in zip(t, q):
        p = even(c, segs if np.ndim(segs) else segs + 1)[::-1]
        p = np.concatenate([p, p[1:-1][::-1] * (-1, 1)])
        out.append(np.column_stack([np.full(len(p), x), p]))
    for i, s in ((0, -1), (-1, 1)):
        c = out[i].mean(0)
        r = np.ptp(out[i][:, 2]) / 2
        cap = np.repeat([c + (s * r * nose, 0, 0)], len(out[i]), 0)
        out = [cap, *out] if i == 0 else [*out, cap]
    return loft(np.array(out), mat, **kw)


def elytra(xs, wide, top, low, mat, segs=13, rings=26, crown=2.3, seam=0.005, lip=0.012, split=None, cut=0.0, sharp=None, **kw):
    """Left wing case, to be mirrored. Control points run from tip to base:
    half width, height of the suture, height of the side margin. `split` opens
    the suture (y of the inner edge), `cut` folds a blunt hind edge under."""
    xs = np.asarray(xs, float)
    t = stations(xs, rings, sharp)
    get = lambda c: np.broadcast_to(np.asarray(c, float), xs.shape)
    W, T, L, I, C = (curve(xs, get(c), t) for c in (wide, top, low, 0.0008 if split is None else split, crown))
    a = np.linspace(0, math.pi / 2, 60)
    out = []
    for i, x in enumerate(t):
        w, e = max(W[i] - I[i], 1e-4), 2 / C[i]
        k = min(1.0, w / 0.05)
        y, z = I[i] + w * np.sin(a) ** e, L[i] + (T[i] - L[i]) * np.cos(a) ** e
        arc = np.column_stack([y, z])
        arc = np.concatenate([arc, [[W[i] - lip * 0.35 * k, L[i] - lip * 0.8 * k], [W[i] - lip * 1.7 * k, L[i] - lip * 0.75 * k]]])
        arc = arc[arc[:, 0] >= I[i] + seam * 1.1 * k] if w > seam * 3 else arc[1:]
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(arc, axis=0), axis=1))])
        u = np.linspace(0, s[-1], segs)
        p = np.stack([np.interp(u, s, arc[:, j]) for j in (0, 1)], 1)
        p = np.concatenate([[[I[i], p[0, 1] - seam * k]], p])
        out.append(np.column_stack([np.full(len(p), x), p]))
    if cut:
        r = out[0].copy()
        c = v3(r[0, 0], r[:, 1].mean() * 0.8, L[0])
        out = [c + (r - c) * 0.80 + (cut * 0.4, 0, 0), c + (r - c) * 0.97 - (cut * 0.45, 0, 0), *out]
    part = loft(np.array(out), mat, closed=False, **kw).flip()
    part.cols = segs + 1                                    # for trace()
    return part


def trace(wing, s, t0, t1, n=12, lift=0.0):
    """Points along a wing case made by elytra(): s from suture 0 to margin 1,
    t from tip 0 to base 1. Returns points and surface normals."""
    k = wing.cols
    g, nr = wing.co.reshape(-1, k, 3), wing.vertex_normals().reshape(-1, k, 3)
    v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(g[:, k // 2], axis=0), axis=1))])
    t = np.linspace(t0, t1, n)
    s = np.broadcast_to(np.asarray(s, float), (n,)) if np.ndim(s) == 0 or len(s) == n else np.interp(t, np.linspace(t0, t1, len(s)), s)
    P, N = np.zeros((n, 3)), np.zeros((n, 3))
    for i in range(n):
        j = min(int(s[i] * (k - 1)), k - 2)
        f = s[i] * (k - 1) - j
        for a, out in ((g, P), (nr, N)):
            col = a[:, j] * (1 - f) + a[:, j + 1] * f
            out[i] = [np.interp(t[i], v / v[-1], col[:, c]) for c in range(3)]
    N = unit(N)
    return P + N * lift, N


def stalk(p, r, mat, segs=8, flat=1.0, power=2.0, **kw):
    """Like tube(), with one ring per point given, for beaded or knobbed things."""
    p = np.asarray(p, float)
    n = len(p)
    r, flat = np.broadcast_to(np.asarray(r, float), (n,)), np.broadcast_to(np.asarray(flat, float), (n,))
    _, S, U = frames(p)
    a = np.linspace(0, TAU, segs, endpoint=False)
    ca, sa = (np.sign(q) * np.abs(q) ** (2 / power) for q in (np.cos(a), np.sin(a)))
    g = [p[i] + r[i] * (ca[:, None] * S[i] + flat[i] * sa[:, None] * U[i]) for i in range(n)]
    return loft(np.array([np.repeat(p[:1], segs, 0), *g, np.repeat(p[-1:], segs, 0)]), mat, **kw)


def press(part, at, r, depth):
    """Dent the surface (or raise it, depth < 0) around a point; r may be per axis."""
    n = part.vertex_normals()
    d = ((part.co - np.asarray(at, float)) / np.broadcast_to(np.asarray(r, float), (3,))) ** 2
    part.co = part.co - n * (depth * np.exp(-2 * d.sum(1)))[:, None]
    return part


def beads(a, b, n, sag=(0, 0, 0), last=1.0):
    """Points and radius factors for n cone-shaped joints from a to b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    w = np.ones(n)
    w[-1] = last
    e = np.concatenate([[0], np.cumsum(w)]) / w.sum()
    t, r = [], []
    for i in range(n):
        d = e[i + 1] - e[i]
        t += [e[i], e[i] + d * 0.85]
        r += [0.62, 1.0]
    t, r = np.array(t + [1.0]), np.array(r + [0.6])
    return a + (b - a) * t[:, None] + np.asarray(sag, float) * (4 * t * (1 - t))[:, None], r


def stance(hip, toe, stride, duty, foot=0.10, ratio=0.48, slack=1.03, rise=0.042):
    """Joints of a leg just long enough to walk with this stride: hip, knee,
    ankle, toe. foot = length of the tarsus, ratio = femur share of the rest."""
    hip, toe = np.asarray(hip, float), np.asarray(toe, float)

    def ankle(dx):
        e = toe + (dx, 0, 0)
        return e - unit((e - hip) * (1, 1, 0)) * foot + (0, 0, rise)
    need = slack * max(np.linalg.norm(ankle(x) - hip) for x in np.linspace(-0.5, 0.5, 9) * stride * duty)
    l1, l2 = need * ratio, need * (1 - ratio)
    d = ankle(0) - hip
    q = np.linalg.norm(d)
    d = d / q
    c = np.clip((l1 * l1 + q * q - l2 * l2) / (2 * l1 * q), -1, 1)
    pole = unit(v3(0, 0, 1) - d * d[2])
    return hip, hip + d * l1 * c + pole * l1 * math.sqrt(1 - c * c), ankle(0), toe


def tine(b, d, k, r, flat, mat, bend=(0, 0, 0), segs=7, n=5):
    """A branch growing out of a beam of radius k at b. It starts on the beam's
    axis no thicker than the beam, flares there and only ever tapers, so
    neither a rim nor a neck shows."""
    d = np.asarray(d, float)
    u = np.linspace(0, 1, n + 2) ** 1.15
    p = np.asarray(b, float) + d * u[:, None] + np.asarray(bend, float) * (4 * u * (1 - u))[:, None]
    w = min(r * 1.22, k * 0.93) * ((1 - u) ** 1.12 * 0.97 + 0.03 * (1 - u))
    w[-1] = r * 0.03
    return stalk(p, w, mat, segs, flat)


def leg(m, name, hip, knee, ankle, toe, r, mat, on='thorax', foot=None, femur=(0.75, 1.2, 1.25, 0.95, 0.7), tibia=(0.62, 0.66, 0.74, 0.86),
        deep=1.15, blade=0.8, bow=(0, 0, 0), teeth=(), tooth=1.5, edge=None, spurs=1.6, tarsus=0.36, joints=5, claw=1.6, coxa=1.5, hair=None, rng=None, segs=8):
    """One mirrored pair of beetle legs: coxa, spindle-shaped femur, tibia that
    widens to a spurred end, beaded tarsus, claws. teeth = positions (0..1)
    along the outer edge of the tibia; edge overrides which way they point;
    tarsus = 0 leaves the foot out.
    hair = (material, length, count)."""
    h, k, a, e = (np.asarray(p, float) for p in (hip, knee, ankle, toe))
    foot = foot or mat
    m.leg_pair(name, h, k, a, e, on)
    fb, tb, sb = (f'{name}_l_{c}' for c in 'fts')
    up = (0, 0, r * 0.3)
    ax, fx = unit(a - k), unit(k - h)
    # The coxa lies across the breast, from near the midline out to the hip.
    out = [ball(h * (1, 0.60, 1) + (0, 0, r * 0.1), (r * coxa * 0.82, h[1] * 0.46 + r * 0.5, r * coxa * 0.70), mat, 7, 5, axis='y').bind(on),
           ball(h, r * coxa * 0.78, mat, 6, 4).bind(fb, on, lambda c: np.full(len(c), 0.55))]
    fem = tube([h, h + (k - h) * 0.3 + up, h + (k - h) * 0.7 + up, k], r * np.asarray(femur), mat, segs, 7, flat=deep).bind(fb)
    q = np.asarray(tibia, float) * r
    cap = ball(k, (max(q[0], r * femur[-1]) * 1.04,) * 3, mat, 7, 4).bind(tb, fb, lambda c: np.full(len(c), 0.5))
    tp = [k, k + (a - k) * 0.33 + np.asarray(bow) * 0.8, k + (a - k) * 0.68 + np.asarray(bow) * 0.8, a]
    tib = tube(tp, q, mat, segs, 8, flat=blade).bind(tb)
    if tarsus:
        p, w = beads(a, e, joints, (0, 0, r * 0.22), 1.7)
        tar = stalk(p, w * r * tarsus * np.linspace(1.1, 0.85, len(w)), foot, 5).bind(sb)
    else:                                                   # a digger walks on the end of the shin
        tar = spike(a, e, q[-1] * 0.8, mat, 6, rings=4, power=0.7).bind(sb)
    out += [fem, cap, tib, tar]
    d = unit((e - a) * (1, 1, 0.15))
    s = unit(np.cross((0, 0, 1), d))
    for i in (1, -1) if tarsus else ():
        out.append(spike(e, e + (d * 0.8 + s * i * 0.75) * r * claw - (0, 0, e[2] * 0.7), r * tarsus * 0.55, foot, 4, (0, 0, r * 0.35), 4).bind(sb).set(lod=1))
    ext = unit(fx - ax) if edge is None else unit(edge)
    ext = unit(ext - ax * (ext @ ax))
    for u in teeth:
        b = curve([0, 0.33, 0.68, 1], tp, [u])[0]
        w = np.interp(u, [0, 0.33, 0.68, 1], q)
        out.append(spike(b + ext * w * 0.35, b + ext * w * 0.7 + (ext * 0.75 + ax * 0.55) * tooth * r, w * 0.55, mat, 5, ax * r * -0.12, 4, 1.15).bind(tb).set(lod=1))
    if spurs:
        for i in (1, -1):
            out.append(spike(a, a + (ax * 0.8 + s * i * 0.5 - ext * 0.25) * spurs * r, q[-1] * 0.33, mat, 4, rings=3).bind(tb).set(lod=0))
    if hair:
        hm, hl, cnt = hair
        for part, b, c in ((fem, fb, cnt // 4), (tib, tb, cnt - cnt // 4)):
            P, N, _ = part.sample(c, rng)
            out.append(hairs(P, N, [b] * len(P), hl, hl * 0.06, hm, rng, lean=ax * 0.5))
    m.pair(*out)


def whip(m, path, r, mat, joints=11, head='head', taper=0.7, bare=None, name='ant', split=3):
    """Thread-like antenna pair, one bead per joint. The first `split` joints
    move with bone _a, the rest with _b. bare = material of the first joints."""
    path = np.asarray(path, float)
    p = even(path, joints + 1)
    m.bone_pair(f'{name}_l_a', head, p[0])
    m.bone_pair(f'{name}_l_b', f'{name}_l_a', p[split])
    f = even(path, joints * 3 + 1)
    w = np.tile([0.78, 0.96, 1.0], joints)
    w = np.append(w, 0.5) * r * np.linspace(1.12, taper, len(f))
    c = split * 3
    m.pair(ball(p[0], r * 1.7, bare or mat, 7, 5).bind(head),
           stalk(f[:c + 1], w[:c + 1], bare or mat, 6).bind(f'{name}_l_a'),
           stalk(f[c:], w[c:], mat, 6).bind(f'{name}_l_b'))


def chain(part, base, joints, blend=0.03):
    """Skin a part to a row of bones running towards -X. joints = (x, bone):
    each bone owns what lies behind its x, with a soft change-over."""
    u = -part.co[:, 0]
    part.bind(base)
    prev = base
    for x, bone in joints:
        k = smooth((u + x + blend) / (2 * blend))
        on = k >= 1
        part.b0[on], part.b1[on], part.w0[on] = bone, bone, 1.0
        mix = (k > 0) & (k < 1)
        part.b0[mix], part.b1[mix], part.w0[mix] = bone, prev, k[mix]
        prev = bone
    return part


def skin(part, keep, lift, mat):
    """A second layer over those faces of a part whose corners satisfy keep(co)."""
    ok = keep(part.co)
    sel = [i for i, f in enumerate(part.faces) if all(ok[j] for j in f)]
    q = part.copy()
    q.co = part.co + part.vertex_normals() * lift
    used = np.unique(np.concatenate([part.faces[i] for i in sel]))
    new = np.zeros(len(part.co), int)
    new[used] = np.arange(len(used))
    q.faces, q.uv = [tuple(new[j] for j in part.faces[i]) for i in sel], [part.uv[i] for i in sel]
    for a in ('co', 'b0', 'b1', 'w0', 'aux', 'team'):
        setattr(q, a, getattr(q, a)[used])
    return q.set(mat=mat)


def posed(m, fn, t, at, bone):
    """Where a point fixed to a bone ends up in a clip, in model space."""
    p = Pose(m)
    fn(p, t)
    R, T, S = p.solve()
    i = m.bone_index(bone)
    return S[i] * (R[i] @ np.asarray(at, float)) + T[i]


def palps(m, at, d, length, r, mat, head='head'):
    """Short feelers beside the mouth."""
    at, d = np.asarray(at, float), np.asarray(d, float)
    p, w = beads(at, at + unit(d) * length, 3, (0, 0, length * 0.2))
    m.pair(stalk(p, w * r * np.linspace(0.8, 1.15, len(w)), mat, 5).bind(head).set(lod=0))


# ------------------------------------------------------------------ animation

def clasp(p, leg, toe, heel, pole=None):
    """Pose a leg that does not stand on the ground: puts its toe and ankle at
    points in model space, the knee on the side it has in the rest pose (or
    towards `pole`), where the stock solver would turn it upwards."""
    on, (h, k, a, e) = p.m.legs[leg]
    R, T, S = p.solve()
    b = p.m.bone_index(on)
    ank, tip = (R[b].T @ (np.asarray(x, float) - T[b]) / S[b] for x in (heel, toe))
    d0 = unit(a - h)
    n0 = np.cross(d0, k - h)
    up = unit((k - h) - d0 * ((k - h) @ d0)) if pole is None else R[b].T @ np.asarray(pole, float)
    l1, l2 = np.linalg.norm(k - h), np.linalg.norm(a - k)
    q = np.linalg.norm(ank - h)
    dn = (ank - h) / q
    q = min(max(q, abs(l1 - l2) * 1.02 + 1e-5), (l1 + l2) * 0.999)
    up = unit(up - dn * (up @ dn))
    c = min(max((l1 * l1 + q * q - l2 * l2) / (2 * l1 * q), -1), 1)
    knee, ank = h + dn * l1 * c + up * l1 * math.sqrt(1 - c * c), h + dn * q
    n1 = np.cross(dn, up)
    rf = basis(knee - h, n1) @ basis(k - h, n0).T
    rt = basis(ank - knee, n1) @ basis(a - k, n0).T
    rs = align(rt @ (e - a), tip - ank) @ rt
    p.feet.pop(leg, None)
    p.R[leg + '_f'], p.R[leg + '_t'], p.R[leg + '_s'] = rf, rf.T @ rt, rt.T @ rs


def align(a, b):
    """Smallest rotation that takes direction a to direction b."""
    a, b = unit(a), unit(b)
    ax = np.cross(a, b)
    n = np.linalg.norm(ax)
    return np.eye(3) if n < 1e-9 else rot(ax / n, math.degrees(math.atan2(n, float(a @ b))))


def between(a, b, k):
    """Rotation a fraction k of the way from a to b."""
    q = a.T @ b
    ax = v3(q[2, 1] - q[1, 2], q[0, 2] - q[2, 0], q[1, 0] - q[0, 1])
    n = np.linalg.norm(ax)
    return a if n < 1e-9 else a @ rot(ax / n, k * math.degrees(math.atan2(n / 2, (np.trace(q) - 1) / 2)))


class Beetle(bug.Walker):
    """Walker whose corpse really comes to rest on the ground, whatever its
    shape: it is lowered until its lowest point touches, legs drawn in over the
    belly as dying beetles do, antennae gone limp."""

    # Where femur, tibia and tarsus of a folded left leg point.
    FOLDED = {'fore': ((0.60, 0.62, -0.50), (-0.62, -0.42, -0.66), (-0.45, -0.70, 0.20)),
              'mid': ((0.05, 0.80, -0.60), (0.12, -0.74, -0.66), (0.10, -0.85, 0.40)),
              'hind': ((-0.40, 0.72, -0.56), (0.62, -0.52, -0.58), (0.45, -0.75, 0.35))}

    def __init__(self, m, stride, apart=(), face=1, **kw):
        """apart = bones that do not belong to the body, such as a ball;
        face = -1 when the animal walks backwards."""
        super().__init__(m, stride, **kw)
        self.face = face
        limb = {l + e for l in m.legs for e in ('_f', '_t', '_s')}
        self.solid, self.feeler = {}, {}
        for p in m.parts:
            if p.variant or mats.REGISTRY[p.mat][0] == 'hair' or set(p.b0) & set(apart):
                continue
            ant = str(p.b0[0]).startswith('ant')
            key_ = p.b0[0][:5] if ant else 'limb' if set(p.b0) & limb else 'body'
            d = (self.feeler if ant else self.solid).setdefault(key_, [])
            d.append((p.co, np.array([m.bone_index(b) for b in p.b0]), np.array([m.bone_index(b) for b in p.b1]), p.w0))
        join = lambda v: tuple(np.concatenate(q) for q in zip(*v))
        self.solid = {k: join(v) for k, v in self.solid.items()}
        self.feeler = {k: join(v) for k, v in self.feeler.items()}
        self.clear = self.solid['body'][0][:, 2].min()
        self.half = np.abs(self.solid['body'][0][:, 1]).max()

    @staticmethod
    def height(f, cloud):
        R, T, S = f
        co, a, b, w = cloud
        z = lambda i: S[i] * np.einsum('ij,ij->i', R[i, 2], co) + T[i, 2]
        return z(a) * w + z(b) * (1 - w)

    def ground(self, p, gap=0.0, limbs=0.0):
        """Shift the body so its lowest point is `gap` above the ground; limbs
        that would then go under prop it up by that share (0..1)."""
        f = p.solve()
        z = gap - self.height(f, self.solid['body']).min()
        if limbs:
            z += max(0.0, -(self.height(f, self.solid['limb']).min() + z)) * limbs
        p.shift(self.tx, z=z)

    @staticmethod
    def place(f, cloud):
        R, T, S = f
        co, a, b, w = cloud
        at = lambda i: S[i][:, None] * np.einsum('nij,nj->ni', R[i], co) + T[i]
        return at(a) * w[:, None] + at(b) * (1 - w)[:, None]

    def settle(self, p, k):
        """Tip a fallen body until it rests on something both ahead of and
        behind its middle, k = 0..1."""
        if k <= 0:
            return
        i, base = self.m.bone_index(self.tx), p.R.get(self.tx, np.eye(3))
        lo, hi = -24.0, 24.0
        for _ in range(8):
            mid = (lo + hi) / 2
            p.R[self.tx] = rot((0, 1, 0), -mid) @ base
            f = p.solve()
            q = self.place(f, self.solid['body'])
            ahead = q[:, 0] > (f[2][i] * (f[0][i] @ self.m.bones[i][2]) + f[1][i])[0]
            if q[ahead, 2].min() < q[~ahead, 2].min():
                lo = mid
            else:
                hi = mid
        p.R[self.tx] = rot((0, 1, 0), -mid * k) @ base

    def limp(self, p, k):
        """Let the antennae sink to the ground beside the head, k = 0..1."""
        if k <= 0:
            return
        for name, cloud in self.feeler.items():
            bone = name + '_a'
            i, root0 = self.m.bone_index(bone), self.m.bones[self.m.bone_index(bone)][2]
            on = self.m.bone_index(self.m.bones[i][1])
            tip0 = cloud[0][np.argmax(np.linalg.norm(cloud[0] - root0, axis=1))] - root0
            f = p.solve()
            root, d = f[2][i] * (f[0][i] @ root0) + f[1][i], f[0][i] @ tip0
            lat = (f[0][on] @ v3(0, np.sign(tip0[1]), 0))[1]
            flat = unit(v3(0.6 * np.sign(tip0[0]), 0.9 * lat, 0))
            dive = np.clip((0.012 - root[2]) / np.linalg.norm(d), -0.95, 0.95)
            aim = flat * math.sqrt(1 - dive * dive) + (0, 0, dive)
            w = between(np.eye(3), align(d, aim), k)
            p.R[bone] = f[0][on].T @ w @ f[0][i]
            for _ in range(2):
                f = p.solve()
                z = self.height(f, cloud)
                j = int(np.argmin(z))
                if z[j] >= 0.001:
                    break
                b = cloud[1][j]
                q = f[2][b] * (f[0][b] @ cloud[0][j]) + f[1][b] - root
                ax = unit(np.cross(q, (0, 0, 1)))
                p.turn(bone, f[0][on].T @ ax, math.degrees(min((0.003 - z[j]) / max(np.linalg.norm(q), 0.04), 0.6)))

    def fold(self, p, c, planted=0.0, twitch=0.0, t=0.0):
        """Draw the legs in, c = 0 standing .. 1 folded over the belly.
        planted = share of the pose that still keeps the feet on the ground."""
        f = p.solve()
        for i, (leg, (on, (h, k, a, e))) in enumerate(self.m.legs.items()):
            side = 1 if h[1] >= 0 else -1
            want = [unit(v3(*d) * (1, side, 1) + (0.10 * math.sin(i * 2.7), 0, 0.10 * math.sin(i * 1.9 + 1))) for d in self.FOLDED[leg.split('_')[0]]]
            sh = twitch * math.sin(i * 2.1 + t * 70)
            glob, seq = [], (1.0, 1.08, 1.12)
            for d0, d1, q in zip((k - h, a - k, e - a), want, seq):
                q = min(c * q, 1.0) if c < 1 else 1.0
                glob.append(rot((1, 0, 0), sh * side) @ between(np.eye(3), align(d0, d1), q))
            loc = {'f': glob[0], 't': glob[0].T @ glob[1], 's': glob[1].T @ glob[2]}
            if planted > 0:
                ik = self.planted(p, leg, on, f)
                loc = {q: between(loc[q], ik[q], planted) for q in 'fts'}
            p.feet.pop(leg, None)
            for q in 'fts':
                p.R[f'{leg}_{q}'] = loc[q]

    def planted(self, p, leg, on, f):
        """Joint rotations that keep a foot where it stands at rest."""
        p.foot(leg)
        b = self.m.bone_index(on)
        return p._ik(leg, (f[0][b], f[1][b], f[2][b]))

    def death(self, p, t, side=1, final=168, slide=0.0, level=0.0):
        """Stagger, keel over on to the back, rock, lie still. level = pitch
        that brings a body modelled at a slant back to horizontal."""
        a = key(t, (0, 0), (0.12, -9), (0.46, final + 10), (0.60, final - 14), (0.74, final + 5), (0.88, final - 2), (1, final))
        c = key(t, (0, 0), (0.14, 0.0), (0.52, 0.88), (0.74, 1.0), (1, 1.0))
        p.shift(self.tx, x=slide * key(t, (0, 0), (0.6, 1), (1, 1)), y=-side * self.half * key(t, (0, 0), (0.12, -0.1), (0.5, 0.75), (1, 0.8)))
        p.pitch(self.tx, level * key(t, (0, 0), (0.10, 0), (0.45, 1), (1, 1))).roll(self.tx, a * side)
        if self.has('pro'):
            p.pitch('pro', -self.face * key(t, (0, 0), (0.6, 8), (1, 6)))
        p.pitch(self.hd, -self.face * key(t, (0, 0), (0.7, 12), (1, 9)))
        self.gape(p, key(t, (0, 0), (0.3, self.jaw * 0.8), (1, self.jaw * 0.4)))
        self.perish(p, t)
        self.settle(p, key(t, (0, 0), (0.34, 0), (0.62, 1), (1, 1)))
        gap = self.clear * key(t, (0, 1), (0.12, 1.25), (0.30, 0.7), (0.42, 0), (1, 0))
        on = 1 - float(smooth((t - 0.18) / 0.18))
        if on > 0:
            self.ground(p, gap)
        self.fold(p, c, on, 9 * bump(t, 0.30, 0.95), t)
        self.ground(p, gap, float(smooth((t - 0.16) / 0.10)))
        self.limp(p, key(t, (0.05, 0), (0.48, 1), (1, 1)))

    def perish(self, p, t):
        """Extra movement of the dying, before the body is laid on the ground."""


# ------------------------------------------------------------------ Courser

def courser_marks(g, col, r, h):
    """Green metal that slides to copper at the edges, cream lunules, and a
    tail panel of team colour fenced in by them."""
    x, _, _ = g.xyz()
    s, _ = g.span()
    wob = (g.noise(26, 4, 0.6, seed=1) - 0.5) * 0.010
    u, v = x + wob, s * 0.17 + wob * 0.6
    cream = stroke(u, v, [(0.030, 0.140, 0.006), (-0.020, 0.150, 0.0075), (-0.050, 0.132, 0.0065), (-0.052, 0.104, 0.009)])
    cream = cream.min(stroke(u, v, [(-0.118, 0.160, 0.008), (-0.146, 0.128, 0.006), (-0.146, 0.088, 0.006), (-0.176, 0.058, 0.007), (-0.176, 0.034, 0.010)]))
    cream = cream.min(stroke(u, v, [(-0.262, 0.158, 0.010), (-0.318, 0.146, 0.0065), (-0.352, 0.112, 0.007), (-0.352, 0.076, 0.010)]))
    cream = cream.min(stroke(u, v, [(-0.318, 0.150, 0.006), (-0.388, 0.140, 0.007), (-0.408, 0.060, 0.006)]))
    c = cream.step(0.002, -0.002)
    # Deep water-green pits, a row of larger ones beside the suture.
    sheen = g.noise(7, 4, 0.6, 0.8, seed=12)
    col = g.mix(sheen.step(0.42, 0.62) * 0.75, col, '#5c5410')
    col = g.mix(sheen.step(0.46, 0.30) * 0.6, col, '#053a34')
    line = ((x * 27).fract() - 0.5) / 27
    pit = (line * line + (v - 0.030) * (v - 0.030)) ** 0.5
    pit = pit.step(0.0070, 0.0015) * (x + 0.36).step(0.0, 0.02)
    col = g.mix(pit * 0.9, col, '#03202a')
    col = g.mix((s.step(0.10, 0.03) + s.step(0.84, 0.97)).sat() * 0.9, col, '#6a2c0c')
    col = g.mix(cream.step(0.012, 0.002) * c.inv() * 0.75, col, '#07180f')
    col = g.mix(c, col, g.ramp(g.noise(44, 3), (0.3, '#b89c62'), (0.6, '#e2d2a2')))
    # Panel: a rounded lozenge that leans the way the middle band does.
    qx = (x + 0.268 - v * 0.34 + 0.030).abs() - 0.044
    qv = (v - 0.099).abs() - 0.030
    qx, qv = qx.max(0.0), qv.max(0.0)
    panel = (qx * qx + qv * qv) ** 0.5 - 0.021 + wob * 0.7
    col = g.mix(panel.step(0.012, 0.001) * c.inv() * 0.7, col, '#061a10')
    return col, r + c * 0.10, h - pit * 0.0030 + c * 0.0008, panel.step(0.0025, -0.0025) * c.inv()


def flush(x_amount, tone, *more):
    """Sculpt: colour that slides with the direction a surface faces, as
    structural metal does. tone goes on what faces forward or sideways."""
    def f(g, col, r, h):
        nx, ny, nz = g.normal()
        k = (nx * x_amount + ny.abs() * 0.5 + (g.noise(9, 3, 0.6, seed=5) - 0.5) * 0.9).step(0.05, 0.62)
        col = g.mix(k * 0.85, col, tone)
        for fn in more:
            col, r, h = fn(g, col, r, h)
        return col, r, h
    return f


def ringed(x0, tone, count, width=0.0025):
    """Sculpt: fine cross wrinkles, as on the pronotum of a tiger beetle."""
    def f(g, col, r, h):
        w = g.noise(1, 3, 0.6, 0.5, vec=g.stretch(count, count * 0.22, count * 0.22))
        return g.mix((w - 0.5).step(0.0, -0.16) * 0.4, col, tone), r, h + w * width
    return f


def lens(name, base, glow, facets=420):
    """Large compound eye: fine facets over a drifting bronze sheen with the
    dark false pupils of a living one."""
    def fn(g):
        d = g.cells(facets, 'DISTANCE_TO_EDGE', rand=0.22)
        edge, dome = d.step(0.0, 0.16), d.step(0.0, 0.5)
        n = g.noise(11, 3, 0.5, 0.6)
        nx, ny, nz = g.normal()
        col = g.ramp((n * 0.7 + nz * 0.35 + 0.1).sat(), (0.25, '#070404'), (0.55, base), (0.95, glow))
        pupil = ((nx - 0.25) * (nx - 0.25) + (nz - 0.35) * (nz - 0.35)) ** 0.5
        col = g.mix(pupil.step(0.30, 0.12) * 0.85, col, '#050303')
        return dict(color=g.mix(edge.inv() * 0.30, col, '#050303'), rough=0.10, height=dome * 0.05 / facets)
    return mats.define(name, 'eye', fn)


lens('eye_big', '#2c1a0c', '#7a5c2c', 330)
cuticle('courser_shell', '#12502a', '#052415', '#2f6420', rough=0.30, punct=(200, 0.55), deep='#063a3c', soil=0.35, sculpt=courser_marks, team=True, mottle=0.9)
cuticle('courser_body', '#1a5a2a', '#08261a', '#7a5a18', rough=0.27, punct=(210, 0.35), deep='#0a4440', soil=0.45, mottle=0.9,
        sculpt=flush(0.5, '#6e3010', ringed(0, '#06180f', 130, 0.004)))
cuticle('courser_belly', '#0f4a4a', '#051a1e', '#3a5a20', rough=0.30, punct=(170, 0.4), soil=0.6)
cuticle('courser_leg', '#3d4a1c', '#141a08', '#7c9a3e', rough=0.27, punct=(230, 0.35), soil=0.4, mottle=1.0, sculpt=flush(0.3, '#6b4119'))
cuticle('courser_foot', '#24402c', '#0d180e', '#5f7a3a', rough=0.36, punct=None, soil=0.6)
cuticle('courser_rib', '#87431a', '#2c0e05', '#cf9242', rough=0.20, punct=None, soil=0.2, sculpt=ends('#2a0d05', '#5c2408', 0.35, 0.10, 0.0006))
cuticle('ivory', '#c9b47e', '#76592c', '#e6d8ae', rough=0.32, punct=(200, 0.2), soil=0.6)
cuticle('jaw_black', '#1c100c', '#080504', '#5a2a12', rough=0.18, punct=None, soil=0.25)


def ivory_root(g, col, r, h):
    """Sickles are bone-pale outside at the base, black at the edge and tip."""
    _, t = g.span()
    _, ny, nz = g.normal()
    k = (t + ny * -0.22 + (g.noise(30, 3) - 0.5) * 0.1).step(0.42, 0.18)
    return g.mix(k, col, '#cdb87f'), r + k * 0.08, h


cuticle('courser_jaw', '#1c100c', '#080504', '#4a2210', rough=0.18, punct=None, soil=0.2, sculpt=ivory_root)


class CourserGait(Beetle):
    def idle(self, p, t):
        """Never quite still: the head snaps from one point to the next."""
        super().idle(p, t)
        look = key(t, (0, 0), (0.12, 0), (0.15, 16), (0.38, 16), (0.41, -12), (0.60, -12), (0.63, 5), (0.86, 5), (0.90, 0), (1, 0))
        p.yaw(self.hd, look).yaw('pro', look * 0.35).pitch(self.tx, 2.0 * bump(t, 0.38, 0.9))
        self.gape(p, 16 * bump(t, 0.44, 0.50) + 12 * bump(t, 0.52, 0.58))

    def attack(self, p, t):
        """Sinks, springs, shears shut at 0.4, worries the prey and skips back."""
        L = self.lunge
        p.shift(self.tx, x=key(t, (0, 0), (0.22, -L * 0.7), (0.40, L), (0.62, L * 0.8), (1, 0)), z=key(t, (0, 0), (0.22, -0.045), (0.33, 0.025), (0.42, -0.012), (0.62, 0.0), (1, 0)))
        p.pitch(self.tx, key(t, (0, 0), (0.22, 7), (0.33, 4), (0.42, -9), (0.66, -4), (1, 0)))
        p.pitch('pro', key(t, (0, 0), (0.22, 5), (0.42, -6), (0.66, 0), (1, 0)))
        p.pitch(self.hd, key(t, (0, 0), (0.22, 9), (0.42, -11), (0.66, -2), (1, 0)))
        p.yaw('pro', 6 * math.sin((t - 0.42) * 48) * bump(t, 0.41, 0.80)).yaw(self.hd, 9 * math.sin((t - 0.42) * 48) * bump(t, 0.41, 0.80))
        self.gape(p, key(t, (0, 0), (0.18, self.jaw), (0.34, self.jaw + 4), (0.40, -12), (0.70, -9), (0.84, 6), (1, 0)))
        p.both('ant_l_a', (0, 1, 0), -30 * bump(t, 0.12, 0.9))
        for s in 'lr':
            p.foot('fore_' + s, key(t, (0, 0), (0.24, 0), (0.38, 0.09), (0.80, 0.09), (0.94, 0), (1, 0)), 0, 0.06 * bump(t, 0.23, 0.39) + 0.04 * bump(t, 0.79, 0.95))
        p.stand()


@asset('courser', 'units')
def courser():
    rng = np.random.default_rng(11)
    m = Model('courser', tris=(14000, 3000, 900))
    m.bone('thorax', 'root', (0.0, 0, 0.165))
    m.bone('abdomen', 'thorax', (-0.05, 0, 0.165))
    m.bone('pro', 'thorax', (0.078, 0, 0.195))
    m.bone('head', 'pro', (0.190, 0, 0.222))

    wing = elytra([-0.422, -0.412, -0.375, -0.300, -0.18, -0.06, 0.020, 0.054, 0.068, 0.072],
                  [0.004, 0.040, 0.090, 0.128, 0.138, 0.128, 0.120, 0.108, 0.084, 0.060],
                  [0.150, 0.165, 0.194, 0.222, 0.240, 0.247, 0.245, 0.239, 0.224, 0.196],
                  [0.144, 0.146, 0.150, 0.157, 0.163, 0.170, 0.177, 0.182, 0.184, 0.180], 'courser_shell', 15, 32, crown=2.5, seam=0.006)
    wing.bind('thorax').set(aux=0.95)
    m.pair(wing)
    cuts = [-0.10, -0.165, -0.225, -0.28, -0.33]
    belly = body([-0.414, -0.39, -0.32, -0.20, -0.08, 0.02, 0.07, 0.105], [0.147, 0.149, 0.154, 0.160, 0.163, 0.170, 0.182, 0.196],
                 [0.004, 0.050, 0.104, 0.126, 0.118, 0.106, 0.066, 0.034], [0.004, 0.012, 0.02, 0.03, 0.04, 0.045, 0.036, 0.022],
                 [0.004, 0.020, 0.040, 0.054, 0.066, 0.068, 0.050, 0.028], 'courser_belly', 20, 24, sharp=around(cuts))
    plates(belly, cuts, depth=0.05)
    m.add(belly.bind('thorax').set(aux=0.7, density=0.6))
    scut = hull([0.018, 0.030, 0.052, 0.066], [[(0, 0.2475), (0.002, 0.247), (0.003, 0.244), (0, 0.242)], [(0, 0.2505), (0.008, 0.249), (0.011, 0.244), (0, 0.238)],
                                               [(0, 0.2500), (0.017, 0.247), (0.022, 0.240), (0, 0.230)], [(0, 0.238), (0.018, 0.236), (0.024, 0.230), (0, 0.220)]], 'courser_body', 5, 8)
    m.add(scut.bind('thorax').set(aux=0.8))

    sec = lambda w, hi, lo, sh=0.80: [(0, hi), (w * 0.58, hi - (hi - lo) * 0.045), (w * sh + w * 0.10, hi - (hi - lo) * 0.24), (w, hi - (hi - lo) * 0.52), (w * 0.72, lo + (hi - lo) * 0.12), (0, lo)]
    pro = hull([0.066, 0.072, 0.086, 0.094, 0.104, 0.130, 0.158, 0.170, 0.176, 0.188, 0.196],
               [sec(0.050, 0.234, 0.170), sec(0.069, 0.252, 0.160), sec(0.070, 0.254, 0.154), sec(0.064, 0.245, 0.154), sec(0.071, 0.258, 0.152), sec(0.080, 0.265, 0.156),
                sec(0.079, 0.264, 0.164), sec(0.068, 0.251, 0.172), sec(0.069, 0.259, 0.176), sec(0.068, 0.260, 0.182), sec(0.052, 0.247, 0.192)], 'courser_body', 13, 25)
    pro.deform(lambda c: c - np.outer(0.005 * np.exp(-(c[:, 1] / 0.0055) ** 2) * (c[:, 2] > 0.215) * smooth((c[:, 0] - 0.09) / 0.012) * smooth((0.172 - c[:, 0]) / 0.012), (0, 0, 1)))
    m.add(pro.bind('pro').set(aux=0.9))

    top = lambda w, hi, lo, dip=0.0: [(0, hi - dip), (w * 0.45, hi - dip * 0.5), (w * 0.86, hi - (hi - lo) * 0.10), (w, hi - (hi - lo) * 0.45), (w * 0.70, lo + (hi - lo) * 0.10), (0, lo)]
    head = hull([0.182, 0.194, 0.216, 0.248, 0.278, 0.298, 0.314, 0.322],
                [top(0.044, 0.250, 0.198), top(0.060, 0.264, 0.190), top(0.076, 0.274, 0.184, 0.003), top(0.078, 0.275, 0.180, 0.007), top(0.064, 0.266, 0.178, 0.004),
                 top(0.054, 0.250, 0.178), top(0.050, 0.234, 0.180), top(0.040, 0.222, 0.186)], 'courser_body', 12, 20)
    m.add(head.bind('head').set(aux=0.85))
    c = v3(0.240, 0.086, 0.236)
    m.pair(ball(c, (0.049, 0.040, 0.046), 'eye_big', 16, 10, axis='y').bind('head').set(density=1.6).turn((1, 0, 0), 16, c).turn((0, 0, 1), 10, c))
    # Pale upper lip over the crossed sickles.
    lip = body([0.306, 0.316, 0.334, 0.348, 0.354], [0.222, 0.222, 0.215, 0.207, 0.203], [0.030, 0.049, 0.046, 0.033, 0.014],
               [0.007, 0.011, 0.010, 0.007, 0.003], [0.006, 0.008, 0.008, 0.006, 0.003], 'ivory', 14, 9, power=2.5).bind('head')
    lip.deform(lambda q: q + np.outer(0.005 * np.cos(q[:, 1] * 200) * smooth((q[:, 0] - 0.33) / 0.02), (1, 0, 0)))
    m.add(lip)
    m.bone_pair('jaw_l', 'head', (0.302, 0.050, 0.196))
    path = even(np.array([(0.292, 0.046, 0.196), (0.330, 0.070, 0.197), (0.382, 0.074, 0.193), (0.424, 0.058, 0.188), (0.450, 0.028, 0.186), (0.458, -0.006, 0.189), (0.452, -0.026, 0.192)]), 15)
    blade = stalk(path, np.interp(np.linspace(0, 1, 15), [0, 0.15, 0.5, 0.8, 0.95, 1], [0.020, 0.023, 0.0125, 0.0075, 0.004, 0.0008]), 'courser_jaw', 10, flat=0.55).bind('jaw_l')
    fangs = [spike(b, np.add(b, d), w, 'jaw_black', 5, (0.002, 0, 0), 4, 1.1).bind('jaw_l').set(lod=1) for b, d, w in
             (((0.350, 0.066, 0.195), (0.004, -0.036, 0), 0.010), ((0.374, 0.066, 0.193), (0.012, -0.040, 0), 0.009), ((0.398, 0.062, 0.191), (0.014, -0.034, 0), 0.008), ((0.420, 0.052, 0.189), (0.013, -0.024, 0), 0.006))]
    m.pair(blade, *fangs)
    palps(m, (0.306, 0.030, 0.182), (0.8, 0.45, -0.35), 0.075, 0.0050, 'ivory')
    whip(m, [(0.288, 0.050, 0.242), (0.318, 0.096, 0.276), (0.378, 0.170, 0.300), (0.452, 0.262, 0.278), (0.505, 0.345, 0.215)], 0.0068, 'courser_foot', bare='courser_leg', split=4)

    kw = dict(rng=rng, foot='courser_foot', tarsus=0.40, spurs=2.0, claw=1.8, coxa=1.5, tibia=(0.58, 0.52, 0.52, 0.62), femur=(0.7, 1.15, 1.2, 0.85, 0.62))
    st = dict(stride=0.74, duty=0.50, foot=0.090)
    leg(m, 'fore', *stance((0.125, 0.056, 0.158), (0.365, 0.345, 0.005), **st), 0.0165, 'courser_leg', 'pro', hair=('hair_pale', 0.026, 34), **kw)
    leg(m, 'mid', *stance((0.014, 0.102, 0.120), (0.040, 0.475, 0.005), **st), 0.0165, 'courser_leg', hair=('hair_pale', 0.026, 34), **kw)
    leg(m, 'hind', *stance((-0.084, 0.104, 0.114), (-0.405, 0.418, 0.005), **st), 0.0175, 'courser_leg', hair=('hair_pale', 0.026, 38), **kw)
    bug.fuzz(m, belly, 150, 0.030, 'hair_pale', rng, lean=(-0.2, 0, -0.5), width=0.045, keep=lambda p, n: (n[:, 2] < 0.1) & (p[:, 0] > -0.2))
    bug.fuzz(m, pro, 80, 0.026, 'hair_pale', rng, lean=(0, 0, -0.3), width=0.045, keep=lambda p, n: n[:, 2] < 0.2)
    bug.fuzz(m, head, 26, 0.026, 'hair_pale', rng, lean=(0.5, 0, 0.2), width=0.045, keep=lambda p, n: (p[:, 0] > 0.265))
    # Swift Courser: copper ribs and swept-back spines, a second pair of fangs,
    # blades on the shins.
    for c, a0, a1, r in (((0.20, 0.27, 0.30), 0.10, 0.93, 0.0050), ((0.50, 0.58, 0.60), 0.16, 0.95, 0.0055)):
        P, N = trace(wing, c, a0, a1, 14)
        m.pair(stalk(P - N * 0.0012, r * np.interp(np.linspace(0, 1, 14), [0, 0.25, 0.9, 1], [0.1, 1, 1, 0.4]), 'courser_rib', 5, 1.4).bind('thorax').set(variant=16, lod=1, aux=0.6))
    for s_, t_, d, r in ((0.97, 0.90, (-0.120, 0.060, 0.030), 0.013), (0.97, 0.70, (-0.105, 0.044, 0.026), 0.012), (0.95, 0.46, (-0.095, 0.034, 0.022), 0.011), (0.45, 0.06, (-0.085, 0.010, 0.012), 0.010)):
        P, N = trace(wing, s_, t_, t_ + 0.01, 2)
        m.pair(tine(P[0] - N[0] * 0.006, d, 0.016, r, 0.7, 'courser_rib', (0, 0, 0.010), 6, 4).bind('thorax').set(variant=16, lod=1, aux=0.6))
    m.pair(tine((0.120, 0.074, 0.222), (-0.066, 0.052, 0.034), 0.016, 0.012, 0.8, 'courser_rib', (0, 0, 0.008), 6, 4).bind('pro').set(variant=16, lod=1, aux=0.6),
           stalk(even([(0.300, 0.056, 0.212), (0.352, 0.112, 0.226), (0.424, 0.120, 0.224), (0.486, 0.084, 0.214), (0.520, 0.034, 0.208)], 10),
                 np.interp(np.linspace(0, 1, 10), [0, 0.2, 0.7, 1], [0.013, 0.0125, 0.0075, 0.0006]), 'courser_jaw', 7, 0.7).bind('jaw_l').set(variant=16, lod=1))
    for name in ('mid', 'hind'):
        _, (h, k, a, e) = m.legs[name + '_l']
        ax, back = unit(a - k), unit(np.cross(unit(a - k), np.cross((-1, 0, 0.6), unit(a - k))))
        for u, l in ((0.30, 0.050), (0.52, 0.060), (0.74, 0.050)):
            b = k + (a - k) * u
            m.pair(spike(b, b + back * l * 0.75 - ax * l * 0.55, 0.0065, 'courser_rib', 5, ax * 0.006, 4).bind(name + '_l_t').set(variant=16, lod=1, aux=0.6))
    for p in m.parts:
        if p.mat in ('courser_leg', 'courser_foot'):
            p.set(aux=0.55)
    CourserGait(m, stride=0.74, lift=0.075, duty=0.5, bob=0.009, sway=1.5, jaws=30, lunge=0.13).clips(work=None, attack=1.0)
    return m


# ------------------------------------------------------------------ Stag Knight

lens('eye_jet', '#0f0908', '#3a281c', 340)
cuticle('stag_shell', '#451908', '#140603', '#823d10', rough=0.25, punct=(230, 0.45), soil=0.4, team=True, mottle=0.7,
        sculpt=then(rows(7, 0.0009, 0.0, broad=0.22), livery([(0.06, 0.40), (0.55, 0.46), (0.97, 0.66)])))
cuticle('stag_black', '#170e0b', '#060303', '#33201a', rough=0.33, punct=(150, 0.25), soil=0.40, sculpt=shagreen(170, 0.0012, '#2c1a12'))
cuticle('stag_horn', '#471809', '#100504', '#8f4a18', rough=0.20, punct=(240, 0.15), soil=0.15, sculpt=ends('#0e0404', '#180805', 0.30, 0.16))
cuticle('stag_rib', '#1c0d08', '#080303', '#4a2010', rough=0.22, punct=None, soil=0.35)
cuticle('stag_leg', '#22120c', '#080404', '#4a2614', rough=0.28, punct=(220, 0.3), soil=0.5)
cuticle('stag_belly', '#24120b', '#0a0504', '#4a2816', rough=0.34, punct=(150, 0.4), soil=0.7)


def antler(path, radii, tines, mat, n=18, segs=10, flat=0.8, ridge=0.0, bone='jaw_l', extra=()):
    """A branching horn. tines = (where 0..1, direction and length, radius, bend).
    The beam swells towards each tine; `ridge` pinches the section into a blade
    along its inner side. extra = more tines, (variant, lod, *tine), for tiers."""
    p = even(np.asarray(path, float), n)
    u = np.linspace(0, 1, n)
    r = curve(np.linspace(0, 1, len(radii)), np.asarray(radii, float), u)
    fl = np.interp(u, np.linspace(0, 1, np.size(flat)), np.atleast_1d(flat))
    beam = stalk(p, r, mat, segs, fl)
    out = [beam]
    if ridge:
        _, S, _ = frames(p)
        near = np.argmin(np.linalg.norm(beam.co[:, None] - p[None], axis=2), 1)
        k = np.einsum('ij,ij->i', beam.co - p[near], S[near]) / np.maximum(r[near], 1e-6)
        beam.co = beam.co - S[near] * (r[near] * ridge * smooth((-k - 0.55) / 0.45))[:, None]
    at = lambda w: np.array([np.interp(w, u, p[:, i]) for i in range(3)])
    for w, d, rr, bend in tines:
        k = np.interp(w, u, r)
        q = np.linalg.norm((beam.co - at(w)) / (k * 1.6), axis=1)
        beam.co = beam.co + np.outer(k * 0.42 * np.exp(-2 * q ** 2), unit(d))
        small = np.linalg.norm(d) < k * 2
        out.append(tine(at(w), d, k, rr, np.interp(w, u, fl), mat, bend, 5 if small else 7, 3 if small else 5).set(lod=1 if small else 2))
    for var, lod, w, d, rr, bend in extra:
        out.append(tine(at(w), d, np.interp(w, u, r), rr, np.interp(w, u, fl), mat, bend).set(variant=var, lod=lod))
    return [q.bind(bone) for q in out]


def stud(at, n, r, mat='amber', seat=None, tall=0.72, segs=8, bone='thorax'):
    """A bead of amber sitting in a dark collar on a shell."""
    at, n = np.asarray(at, float), unit(n)
    ax = np.cross((0, 0, 1), n)
    ax = ax if np.linalg.norm(ax) > 1e-6 else v3(1, 0, 0)
    deg = math.degrees(math.acos(np.clip(n[2], -1, 1)))
    a = np.linspace(0, TAU, segs, endpoint=False)
    ring = lambda k, z: np.stack([np.cos(a) * r * k, np.sin(a) * r * k, np.full(segs, r * z)], 1)
    out = [loft(np.array([ring(1.0, -0.25), ring(1.0, tall * 0.35), ring(0.72, tall * 0.80), ring(0, tall)]), mat)]
    if seat:
        out.append(loft(np.array([ring(1.55, -0.35), ring(1.30, 0.12), ring(0.98, 0.14)]), seat))
    return [q.turn(ax, deg).move(at).bind(bone) for q in out]


def lamellate(m, base, elbow, wrist, tip, r, mat, plates=4, size=0.05, fan=(0, 0, 1), club=None, head='head', name='ant'):
    """Elbowed antenna with a club of flat plates: stag beetles and chafers."""
    base, elbow, wrist, tip, fan = (np.asarray(q, float) for q in (base, elbow, wrist, tip, fan))
    m.bone_pair(f'{name}_l_a', head, base)
    m.bone_pair(f'{name}_l_b', f'{name}_l_a', elbow)
    out = [ball(base, r * 1.6, mat, 7, 5).bind(head), stalk([base, base + (elbow - base) * 0.5, elbow], (r * 0.8, r * 0.95, r * 1.35), mat, 6).bind(f'{name}_l_a')]
    p, w = beads(elbow, wrist, 4)
    out.append(stalk(p, w * r, mat, 6).bind(f'{name}_l_b'))
    ax = unit(tip - wrist)
    side = unit(fan - ax * (fan @ ax))
    for i in range(plates):
        c = wrist + (tip - wrist) * (i + 0.4) / plates
        l = size * (0.70 + 0.30 * (i + 1) / plates)
        lean = ax * l * (0.10 + 0.10 * i)
        out.append(stalk([c - side * r * 0.5, c + side * l * 0.3 + lean * 0.2, c + side * l * 0.75 + lean * 0.7, c + side * l + lean],
                         (r * 0.9, r * 1.5, r * 1.7, r * 0.7), club or mat, 6, flat=0.32).bind(f'{name}_l_b'))
    m.pair(*out)


SHIELD = (4, 3, 3, 1, 1, 2, 2)


def shield(w, hi, lo, keel=0.50, lip=0.012, sag=0.0, dome=0.05):
    """Half cross-section of a pronotum for hull(segs=SHIELD): half width, top,
    bottom; `keel` is how far down the crisp side margin sits."""
    d = hi - lo
    e = min(lip, w * 0.3)
    return [(0, hi - sag), (w * 0.52, hi - d * dome * 0.7 - sag * 0.3), (w * 0.85, hi - d * (dome + (keel - dome) * 0.42)), (w - e * 0.55, hi - d * keel + e * 0.75),
            (w, hi - d * keel), (w - e * 0.8, hi - d * keel - e * 0.55), (w * 0.72, lo + d * 0.12), (0, lo)]


BROW = (3, 3, 1, 1, 3, 2, 2)


def brow(w, mid, ridge, side, lo, y=0.84, lip=0.012):
    """Half cross-section of a head for hull(segs=BROW) with a sharp ridge above each eye."""
    return [(0, mid), (w * 0.42, mid + (ridge - mid) * 0.12), (w * y - lip, ridge - lip * 0.35), (w * y, ridge), (w * y + lip * 0.8, ridge - lip),
            (w, side), (w * 0.84, lo + 0.022), (0, lo)]


class StagGait(Beetle):
    def idle(self, p, t):
        """Weighs its antlers: a slow lift and turn, jaws working."""
        super().idle(p, t)
        p.pitch('pro', 2.0 * wave(t, 1, 0.55)).pitch(self.hd, 3.5 * wave(t, 1, 0.45) + 2)
        self.gape(p, 5 * bump(t, 0.35, 0.62) - 3 * bump(t, 0.62, 0.74))

    def attack(self, p, t):
        """Head down, antlers wide; clamp at 0.4; heave up, shake, let go."""
        L = self.lunge
        p.shift(self.tx, x=key(t, (0, 0), (0.24, -L * 0.75), (0.31, -L * 0.70), (0.40, L), (0.60, L * 0.75), (0.80, L * 0.3), (1, 0)),
                z=key(t, (0, 0), (0.28, -0.030), (0.40, -0.020), (0.56, 0.034), (0.72, 0.018), (1, 0)))
        p.pitch(self.tx, key(t, (0, 0), (0.28, -3), (0.40, -3), (0.56, 13), (0.70, 10), (1, 0)))
        p.pitch('pro', key(t, (0, 0), (0.28, -4), (0.40, -3), (0.56, 7), (0.70, 5), (1, 0)))
        p.pitch(self.hd, key(t, (0, 0), (0.28, -10), (0.40, -7), (0.56, 21), (0.70, 14), (0.84, 2), (1, 0)))
        shake = math.sin((t - 0.44) * 46) * bump(t, 0.44, 0.80)
        p.roll('pro', 5 * shake).yaw(self.hd, 5 * shake)
        self.gape(p, key(t, (0, 0), (0.22, self.jaw), (0.32, self.jaw + 2), (0.40, -8), (0.72, -7), (0.86, 9), (1, 0)))
        self.feel(p, t, 0.6)
        for s in 'lr':
            p.foot('fore_' + s, key(t, (0, 0), (0.28, 0), (0.40, 0.055), (0.78, 0.055), (0.92, 0), (1, 0)), 0, 0.04 * bump(t, 0.27, 0.41) + 0.035 * bump(t, 0.76, 0.93))
        p.stand()


@asset('stag_knight', 'units')
def stag_knight():
    rng = np.random.default_rng(21)
    m = Model('stag_knight', tris=(14000, 3200, 950))
    m.bone('thorax', 'root', (-0.10, 0, 0.170))
    m.bone('abdomen', 'thorax', (-0.16, 0, 0.170))
    m.bone('pro', 'thorax', (-0.045, 0, 0.180))
    m.bone('head', 'pro', (0.100, 0, 0.185))

    wing = elytra([-0.512, -0.503, -0.464, -0.38, -0.27, -0.15, -0.085, -0.058, -0.050],
                  [0.004, 0.058, 0.124, 0.186, 0.214, 0.214, 0.206, 0.182, 0.150],
                  [0.165, 0.186, 0.222, 0.256, 0.274, 0.276, 0.268, 0.254, 0.226],
                  [0.155, 0.156, 0.158, 0.162, 0.166, 0.169, 0.171, 0.174, 0.176], 'stag_shell', 14, 24, crown=2.35, seam=0.007, lip=0.016)
    m.pair(wing.bind('thorax').set(aux=0.10))
    cuts = [-0.20, -0.27, -0.335, -0.395, -0.445]
    belly = body([-0.504, -0.48, -0.41, -0.29, -0.18, -0.09, -0.04, 0.0], [0.158, 0.160, 0.165, 0.168, 0.168, 0.172, 0.180, 0.186],
                 [0.004, 0.068, 0.146, 0.194, 0.196, 0.182, 0.130, 0.070], [0.004, 0.015, 0.03, 0.04, 0.05, 0.05, 0.045, 0.03],
                 [0.004, 0.024, 0.048, 0.066, 0.084, 0.086, 0.066, 0.036], 'stag_belly', 14, 12, power=2.3, sharp=around(cuts))
    m.add(plates(belly, cuts, depth=0.05).bind('thorax').set(density=0.55))
    # Champion: two keels down each wing case. Paragon: amber set along the outer one.
    for c, a0, a1, r in (((0.17, 0.24, 0.29), 0.14, 0.94, 0.0080), ((0.37, 0.52, 0.60), 0.18, 0.955, 0.0095)):
        P, N = trace(wing, c, a0, a1, 12)
        m.pair(stalk(P - N * 0.001, r * np.interp(np.linspace(0, 1, 12), [0, 0.2, 0.9, 1], [0.15, 1, 1, 0.5]), 'stag_rib', 5, 1.3).bind('thorax').set(variant=16, lod=1))
    P, N = trace(wing, (0.37, 0.52, 0.60), 0.36, 0.88, 4, 0.006)
    for i in range(4):
        m.pair(*[q.set(variant=32, lod=1) for q in stud(P[i], N[i], 0.0135 + 0.0018 * i, seat='stag_rib', segs=7)])
    m.add(hull([-0.118, -0.100, -0.072, -0.052], [[(0, 0.279), (0.002, 0.279), (0.003, 0.276), (0, 0.270)], [(0, 0.283), (0.013, 0.281), (0.018, 0.274), (0, 0.266)],
               [(0, 0.280), (0.028, 0.276), (0.036, 0.266), (0, 0.256)], [(0, 0.262), (0.030, 0.258), (0.038, 0.250), (0, 0.240)]], 'stag_black', 5, 8).bind('thorax'))

    pro = hull([-0.070, -0.062, -0.050, -0.012, 0.036, 0.078, 0.092, 0.100],
               [shield(0.176, 0.238, 0.126), shield(0.198, 0.262, 0.114), shield(0.207, 0.272, 0.110), shield(0.219, 0.284, 0.106, sag=0.004), shield(0.222, 0.286, 0.108, sag=0.005),
                shield(0.208, 0.274, 0.116, sag=0.002), shield(0.200, 0.262, 0.122), shield(0.178, 0.238, 0.136)], 'stag_black', (3, 3, 2, 1, 1, 2, 2), 16)
    # Fore corners reach forward beside the head; a dimple either side of the midline.
    pro.deform(lambda c: c + np.outer(0.034 * smooth((np.abs(c[:, 1]) - 0.12) / 0.07) * smooth((c[:, 0] - 0.05) / 0.05), (1, 0, 0)))
    pro.deform(lambda c: c - np.outer(0.006 * np.exp(-(c[:, 1] / 0.010) ** 2) * (c[:, 2] > 0.23) * smooth((c[:, 0] + 0.045) / 0.02) * smooth((0.085 - c[:, 0]) / 0.03), (0, 0, 1)))
    for y in (1, -1):
        press(pro, (0.012, 0.112 * y, 0.272), (0.046, 0.036, 0.05), 0.013)
        press(pro, (0.045, 0.045 * y, 0.284), (0.030, 0.030, 0.05), -0.006)
    m.add(pro.bind('pro'))
    # Champion: thorned flanks. Paragon: an amber collar and a golden mane.
    for x, y, z, d, r in ((-0.034, 0.200, 0.202, (-0.036, 0.078, 0.014), 0.018), (0.030, 0.204, 0.204, (0.004, 0.088, 0.016), 0.020), (0.086, 0.180, 0.202, (0.056, 0.070, 0.016), 0.018)):
        m.pair(tine((x, y, z), d, 0.02, r, 0.8, 'stag_horn', (0, 0, 0.008), 6, 4).bind('pro').set(variant=16, lod=1))
    for y, x, z, r in ((0.0, -0.030, 0.2815, 0.020), (0.066, -0.030, 0.2815, 0.0175), (0.127, -0.031, 0.2700, 0.0155)):
        for q in stud((x, y, z), (-0.25, y * 2.2, 1), r, seat='stag_rib', bone='pro', segs=7):
            q.set(variant=32, lod=1)
            m.pair(q) if y else m.add(q)

    head = hull([0.080, 0.100, 0.120, 0.150, 0.188, 0.222, 0.250, 0.266],
                [brow(0.140, 0.226, 0.224, 0.190, 0.138), brow(0.174, 0.246, 0.262, 0.214, 0.126), brow(0.196, 0.246, 0.280, 0.224, 0.120), brow(0.199, 0.243, 0.278, 0.216, 0.118),
                 brow(0.182, 0.234, 0.254, 0.204, 0.118), brow(0.170, 0.218, 0.230, 0.194, 0.122), brow(0.142, 0.200, 0.206, 0.182, 0.130), brow(0.096, 0.184, 0.185, 0.170, 0.140, lip=0.008)],
                'stag_black', (3, 2, 1, 1, 2, 2, 2), 18)
    head.deform(lambda c: c - np.outer(0.012 * smooth((np.abs(c[:, 1]) - 0.10) / 0.07) * smooth((0.115 - c[:, 0]) / 0.03), (1, 0, 0)))
    m.add(head.bind('head'))
    m.add(hull([0.248, 0.262, 0.288, 0.304], [shield(0.046, 0.194, 0.166, lip=0.005), shield(0.046, 0.192, 0.164, lip=0.005), shield(0.030, 0.182, 0.164, lip=0.004), shield(0.008, 0.174, 0.166, lip=0.002)],
               'stag_black', (2, 1, 1, 1, 1, 1, 1), 5).bind('head'))
    m.pair(ball((0.180, 0.183, 0.194), (0.027, 0.020, 0.022), 'eye_jet', 10, 6, axis='y').bind('head'))

    m.bone_pair('jaw_l', 'head', (0.236, 0.112, 0.178))
    m.pair(*antler([(0.218, 0.100, 0.176), (0.275, 0.144, 0.180), (0.355, 0.206, 0.180), (0.450, 0.234, 0.180), (0.545, 0.212, 0.187), (0.615, 0.154, 0.198), (0.655, 0.094, 0.210), (0.668, 0.050, 0.218)],
                   [0.044, 0.041, 0.034, 0.031, 0.026, 0.021, 0.014, 0.0015],
                   [(0.50, (0.045, -0.136, 0.006), 0.031, (0.022, 0.004, 0)), (0.80, (-0.006, -0.080, 0.012), 0.021, (0.014, 0, 0)),
                    (0.29, (0.022, -0.048, 0.006), 0.018, (0.004, 0, 0)), (0.62, (0.012, -0.036, 0.004), 0.013, (0, 0, 0)), (0.70, (0.008, -0.032, 0.004), 0.012, (0, 0, 0))],
                   'stag_horn', 18, 9, (0.86, 0.80, 0.70, 0.62), 0.35, extra=[
                       (16, 2, 0.42, (0.046, 0.112, 0.040), 0.029, (-0.020, 0.010, -0.006)), (16, 1, 0.66, (0.100, 0.062, 0.026), 0.024, (-0.004, 0.016, 0)),
                       (16, 1, 0.38, (0.040, -0.086, 0.006), 0.024, (0.014, 0, 0)), (32, 1, 0.52, (0.030, 0.020, 0.112), 0.028, (-0.024, 0, 0)),
                       (32, 1, 0.80, (0.082, 0.046, 0.052), 0.020, (0, 0.012, -0.004)), (32, 1, 0.24, (0.000, 0.040, 0.094), 0.030, (-0.020, 0.004, 0))]))
    # Champion: a pair of brow horns; Paragon wears amber between them.
    m.pair(tine((0.136, 0.150, 0.262), (-0.012, 0.046, 0.108), 0.022, 0.023, 1.0, 'stag_horn', (0.022, 0.006, 0), 7, 5).bind('head').set(variant=16, lod=1))
    for q in stud((0.150, 0, 0.2395), (0.12, 0, 1), 0.026, seat='stag_rib', bone='head', segs=10):
        m.add(q.set(variant=32, lod=1))
    lamellate(m, (0.206, 0.166, 0.174), (0.262, 0.286, 0.214), (0.318, 0.336, 0.210), (0.366, 0.356, 0.202), 0.0080, 'stag_leg', 4, 0.056, (0.35, -0.6, -0.25))
    palps(m, (0.262, 0.036, 0.150), (0.9, 0.35, -0.25), 0.075, 0.0080, 'stag_leg')

    kw = dict(rng=rng, tarsus=0.40, claw=1.7, foot='stag_leg')
    st = dict(stride=0.54, duty=0.58, foot=0.105)
    leg(m, 'fore', *stance((0.036, 0.146, 0.122), (0.322, 0.460, 0.007), **st), 0.0250, 'stag_leg', 'pro', tibia=(0.62, 0.62, 0.80, 1.0),
        teeth=(0.36, 0.56, 0.76, 0.93), tooth=1.3, edge=(0.6, 0.8, 0.2), hair=('hair_gold', 0.030, 24), **kw)
    leg(m, 'mid', *stance((-0.112, 0.162, 0.108), (-0.132, 0.560, 0.007), **st), 0.0240, 'stag_leg', teeth=(0.62,), tooth=1.0, hair=('hair_gold', 0.030, 24), **kw)
    leg(m, 'hind', *stance((-0.224, 0.160, 0.104), (-0.516, 0.486, 0.007), **st), 0.0250, 'stag_leg', teeth=(0.62,), tooth=0.9, hair=('hair_gold', 0.030, 24), **kw)
    # Golden fringe where the plates meet, and a brush under the chin.
    bug.fuzz(m, pro, 130, 0.022, 'hair_gold', rng, lean=(-1.4, 0, 0.0), width=0.055, jitter=0.35, keep=lambda p, n: (p[:, 0] < -0.056) & (p[:, 2] > 0.17))
    n0 = len(m.parts)
    bug.fuzz(m, pro, 200, 0.040, 'hair_gold', rng, lean=(-1.7, 0, 0.10), width=0.05, jitter=0.5, keep=lambda p, n: (p[:, 0] < -0.056) & (p[:, 2] > 0.18))
    m.parts[n0].set(variant=32)
    bug.fuzz(m, pro, 90, 0.020, 'hair_gold', rng, lean=(1.4, 0, 0.0), width=0.055, jitter=0.35, keep=lambda p, n: (p[:, 0] > 0.088) & (p[:, 2] > 0.17))
    bug.fuzz(m, belly, 60, 0.032, 'hair_gold', rng, lean=(0, 0, -0.4), width=0.05, keep=lambda p, n: (n[:, 2] < 0) & (p[:, 0] > -0.24))
    bug.fuzz(m, head, 50, 0.036, 'hair_gold', rng, lean=(1.4, 0, -0.1), width=0.05, jitter=0.4, keep=lambda p, n: (p[:, 0] > 0.250) & (p[:, 2] < 0.17))
    StagGait(m, stride=0.54, lift=0.055, duty=0.58, bob=0.006, sway=1.6, jaws=26, lunge=0.10).clips(work=None, attack=1.5)
    return m


# ------------------------------------------------------------------ Bombardier

def fascia(ribs, t0, t1, jag=0.04, lead=0.08, edge='#05070b'):
    """Sculpt: a band of team colour across ribbed wing cases. It ends in a
    rounded finger on every rib, some longer than others, as the bands of real
    ground beetles do."""
    def f(g, col, r, h):
        s, t = g.span()
        q = ((s - lead) / (0.94 - lead)).sat() * ribs + 0.5
        i, k = q.floor(), (q.fract() - 0.5).abs()
        a = (g.noise(1, 0, vec=g.vec(i * 5.37, 0.5, 0.5)) - 0.5) * jag * 2.6
        b = (g.noise(1, 0, vec=g.vec(i * 5.37, 7.5, 0.5)) - 0.5) * jag * 2.6
        tip = k * k * 0.16
        fine = (g.noise(60, 3, 0.6, seed=2) - 0.5) * 0.016
        d = (t * -1.0 + t0 + a + tip).max(t - t1 - b + tip).max(s * -1.0 + 0.085).max(s - 0.94) + fine
        col = g.mix(d.step(0.03, 0.0) * 0.8, col, edge)
        return col, r, h, d.step(0.006, -0.006)
    return f


def segments(cuts, tone, pale, soft=0.014):
    """Sculpt: abdomen rings, each darker at its hind edge and paler at the side."""
    def f(g, col, r, h):
        x, y, z = g.xyz()
        k = None
        for c in cuts:
            b = (x - c).step(soft * 1.4, 0.0) * (x - c).step(-0.003, 0.0)
            k = b if k is None else k.max(b)
        col = g.mix((y.abs() - 0.09).step(0.0, 0.05) * 0.4, col, pale)
        return g.mix(k * 0.85, col, tone), r + k * 0.05, h
    return f


def nape(g, col, r, h):
    """Sculpt: head and pronotum of a ground beetle, a fine furrow down the
    middle and cross wrinkles that fade towards the sides."""
    x, y, _ = g.xyz()
    up = g.normal()[2].step(0.15, 0.75)
    line = (y.abs() + (g.noise(50, 2) - 0.5) * 0.003).step(0.0046, 0.0006) * (x - 0.016).step(0.0, 0.022) * (x - 0.178).step(0.0, -0.022) * up
    w = g.noise(1, 3, 0.6, 0.5, vec=g.stretch(100, 22, 22))
    fold = (w - 0.5).step(0.02, -0.15) * (up * 0.7 + 0.3)
    return g.mix((line * 0.85).max(fold * 0.40), col, '#2c0c03'), r + fold * 0.10, h - line * 0.0032 - fold * 0.0012


GUT = [-0.17, -0.225, -0.28, -0.335, -0.385, -0.43, -0.468, -0.502]
cuticle('bomb_shell', '#16263a', '#05080e', '#3a5a7c', rough=0.50, punct=(170, 0.45), relief=1.3, soil=0.55, team=True, mottle=0.8,
        sculpt=then(rows(8, 0.0042, 0.0, broad=0.5), fascia(8, 0.40, 0.70)))
cuticle('bomb_rust', '#8c3107', '#350d03', '#cc641a', rough=0.36, punct=(150, 0.65), deep='#3c1003', soil=0.55, mottle=1.25, sculpt=flush(0.35, '#5a1a05', nape))
cuticle('bomb_leg', '#944009', '#3a1203', '#d17a26', rough=0.35, punct=(230, 0.25), soil=0.5, mottle=1.15)
cuticle('bomb_jaw', '#7c2a08', '#1c0803', '#b85a1c', rough=0.24, punct=None, soil=0.2, sculpt=ends('#0e0503', '#4a1604', 0.55, 0.1, 0.0004))
cuticle('bomb_gut', '#74300f', '#260d05', '#b5581c', rough=0.36, punct=(150, 0.35), soil=0.4, sculpt=segments(GUT, '#1c0905', '#c8742a'))
cuticle('bomb_under', '#2a1710', '#0c0706', '#4a2a1a', rough=0.45, punct=(140, 0.3), soil=0.5)
cuticle('scorched', '#241812', '#080505', '#4a3426', rough=0.58, punct=(150, 0.6), relief=2.2, soil=0.2, sculpt=shagreen(120, 0.003, '#5a4432'))


def scald(g):
    """Crust over boiling glands: black scale, split by glowing seams."""
    x, y, z = g.xyz()
    seam = None
    wob = (g.noise(40, 3, 0.6) - 0.5) * 0.010
    for c in GUT[4:]:
        d = (x + wob - c - 0.003).abs()
        seam = d if seam is None else seam.min(d)
    seam = seam.step(0.0048, 0.0006) * (g.noise(24, 3, 0.6, seed=5).step(0.36, 0.60) * 0.72 + 0.28)
    net = g.cells(34, 'DISTANCE_TO_EDGE', rand=1.0, vec=g.stretch(1.0, 1.4, 1.4)).step(0.085, 0.0) * g.noise(14, 3, seed=3).step(0.46, 0.60)
    hot = (seam + net * 0.8).sat()
    col = g.ramp(hot, (0.0, '#070302'), (0.30, '#3a0a02'), (0.62, '#a82c05'), (0.86, '#ee5f10'), (1.0, '#ff9432'))
    col = g.mix(hot.step(0.12, 0.0) * g.noise(60, 4).step(0.35, 0.7) * 0.5, col, '#1c100a')
    return dict(color=col, rough=0.6, height=hot * -0.004 + g.noise(60, 4) * 0.003)


mats.define('scald', 'glow', scald)


class BombGait(Beetle):
    CHAIN = ('ab1', 'ab2', 'ab3', 'ab4')

    def curl(self, p, k, wag=0.0):
        """Swing the abdomen down and forward beneath the body, k = 0..1. The
        tip leads and tucks in, so the swing needs little room. In all it stays
        well below half a turn: poses are blended the short way round, and past
        that the short way back would lead through the wing cases."""
        for b, a, lag, tuck in zip(self.CHAIN, (34, 47, 46, 36), (0.8, 0.55, 0.25, 0.0), (0, 0, 16, 26)):
            q = min(max(k * 1.8 - lag, 0.0), 1.0) if k > 0.12 else k
            p.pitch(b, a * q + tuck * bump(k, 0.12, 0.98))
        p.shift('ab4', x=-0.045 * k).shift('ab3', x=-0.030 * k)      # the turret telescopes out
        p.yaw('ab4', wag)

    def idle(self, p, t):
        super().idle(p, t)
        self.curl(p, 0.05 + 0.05 * wave(t, 2, 0.2), 7 * wave(t, 1, 0.6) * bump(t, 0.3, 0.9))

    def walk(self, p, t):
        super().walk(p, t)
        self.curl(p, 0.03 + 0.02 * wave(t, 2), 3 * wave(t, 1, 0.5))

    def attack(self, p, t):
        """Braces wide, rises, swings the turret under and fires in pulses."""
        up = key(t, (0, 0), (0.05, -0.12), (0.20, 1), (0.40, 1), (0.80, 1), (0.98, 0), (1, 0))
        k = key(t, (0, 0), (0.08, 0), (0.35, 1.03), (0.40, 1), (0.60, 1), (0.92, 0), (1, 0))
        kick = bump(t, 0.385, 0.47) + 0.6 * bump(t, 0.47, 0.53) + 0.4 * bump(t, 0.53, 0.59)
        buzz = math.sin(t * 190) * bump(t, 0.40, 0.62)
        p.shift(self.tx, x=-0.040 * kick - 0.02 * up, z=0.132 * up + 0.003 * buzz)
        p.pitch(self.tx, 9 * up + 4 * kick)
        p.pitch('pro', 5 * up).pitch(self.hd, 7 * up - 5 * kick)
        self.curl(p, k + 0.012 * buzz, 1.5 * buzz)
        self.gape(p, 12 * kick)
        p.both('ant_l_a', (0, 1, 0), -34 * up)
        self.feel(p, t, 0.4)
        p.stand()

    def perish(self, p, t):
        c = key(t, (0, 0), (0.3, 0.1), (0.7, 0.34), (1, 0.26))
        for b in self.CHAIN:
            p.pitch(b, 40 * c)


@asset('bombardier', 'units')
def bombardier():
    rng = np.random.default_rng(31)
    m = Model('bombardier', tris=(13500, 3000, 900))
    m.bone('thorax', 'root', (-0.05, 0, 0.175))
    m.bone('pro', 'thorax', (0.020, 0, 0.198))
    m.bone('head', 'pro', (0.185, 0, 0.200))
    m.bone('ab1', 'thorax', (-0.150, 0, 0.178))
    m.bone('ab2', 'ab1', (-0.245, 0, 0.176))
    m.bone('ab3', 'ab2', (-0.340, 0, 0.174))
    m.bone('ab4', 'ab3', (-0.425, 0, 0.174))

    wing = elytra([-0.466, -0.460, -0.436, -0.36, -0.26, -0.14, -0.04, -0.002, 0.012, 0.018],
                  [0.142, 0.162, 0.186, 0.206, 0.208, 0.188, 0.154, 0.134, 0.110, 0.082],
                  [0.232, 0.238, 0.249, 0.268, 0.280, 0.277, 0.261, 0.250, 0.236, 0.214],
                  [0.180, 0.181, 0.184, 0.189, 0.192, 0.192, 0.190, 0.188, 0.188, 0.190], 'bomb_shell', 16, 26, crown=2.5, seam=0.007, lip=0.014,
                  split=[0.005, 0.003, 0.0015, 0.001, 0.001, 0.001, 0.001, 0.001, 0.001, 0.001], cut=0.020)
    m.pair(wing.bind('thorax').set(aux=0.25))
    # Breast and the dark back beneath the wing cases stay put; the gut swings.
    m.add(body([-0.445, -0.42, -0.30, -0.18, -0.09, 0.0, 0.04, 0.07], [0.205, 0.205, 0.205, 0.196, 0.180, 0.182, 0.190, 0.196],
               [0.02, 0.120, 0.176, 0.176, 0.168, 0.122, 0.070, 0.036], [0.004, 0.020, 0.040, 0.048, 0.056, 0.048, 0.036, 0.022],
               [0.004, 0.012, 0.020, 0.040, 0.078, 0.080, 0.052, 0.028], 'bomb_under', 18, 18, power=2.4).bind('thorax').set(density=0.55))
    gut = body([-0.542, -0.530, -0.505, -0.468, -0.42, -0.34, -0.24, -0.15, -0.10], [0.180, 0.180, 0.180, 0.178, 0.174, 0.170, 0.166, 0.164, 0.166],
               [0.020, 0.040, 0.078, 0.122, 0.158, 0.180, 0.182, 0.160, 0.10], [0.012, 0.020, 0.030, 0.036, 0.036, 0.024, 0.016, 0.010, 0.004],
               [0.012, 0.020, 0.032, 0.044, 0.054, 0.060, 0.062, 0.052, 0.02], 'bomb_gut', 22, 20, power=2.2, sharp=around(GUT))
    plates(gut, GUT, depth=0.10)
    m.add(chain(gut, 'thorax', [(-0.150, 'ab1'), (-0.245, 'ab2'), (-0.340, 'ab3'), (-0.425, 'ab4')], 0.036))
    # The turret: a scorched collar with a dark throat.
    vent = [(-0.526, 0, 0.180), (-0.540, 0, 0.180), (-0.548, 0, 0.180), (-0.560, 0, 0.181), (-0.565, 0, 0.181), (-0.560, 0, 0.181), (-0.542, 0, 0.181)]
    m.add(stalk(vent, (0.030, 0.027, 0.0195, 0.0205, 0.0185, 0.0140, 0.011), 'scorched', 10, 0.72).bind('ab4'))
    m.add(hull([-0.044, -0.030, -0.006, 0.012], [[(0, 0.279), (0.002, 0.279), (0.003, 0.276), (0, 0.270)], [(0, 0.279), (0.010, 0.277), (0.014, 0.271), (0, 0.262)],
               [(0, 0.268), (0.022, 0.265), (0.028, 0.256), (0, 0.246)], [(0, 0.248), (0.024, 0.245), (0.030, 0.238), (0, 0.228)]], 'bomb_rust', 4, 7).bind('thorax'))

    pro = hull([0.004, 0.012, 0.030, 0.050, 0.095, 0.140, 0.168, 0.184, 0.192],
               [shield(0.060, 0.240, 0.162), shield(0.073, 0.256, 0.150), shield(0.076, 0.262, 0.144, sag=0.003), shield(0.074, 0.264, 0.140, sag=0.005), shield(0.092, 0.270, 0.138, sag=0.005),
                shield(0.104, 0.270, 0.140, sag=0.004), shield(0.098, 0.263, 0.146, sag=0.002), shield(0.084, 0.252, 0.154), shield(0.062, 0.238, 0.164)], 'bomb_rust', SHIELD, 20)
    pro.deform(lambda c: c - np.outer(0.006 * np.exp(-(c[:, 1] / 0.006) ** 2) * (c[:, 2] > 0.22) * smooth((c[:, 0] - 0.03) / 0.02) * smooth((0.172 - c[:, 0]) / 0.02), (0, 0, 1)))
    for y in (1, -1):
        press(pro, (0.036, 0.048 * y, 0.262), (0.016, 0.014, 0.05), 0.008)
    m.add(pro.bind('pro'))
    top = lambda w, hi, lo, dip=0.0: [(0, hi - dip), (w * 0.45, hi - dip * 0.4), (w * 0.86, hi - (hi - lo) * 0.12), (w, hi - (hi - lo) * 0.45), (w * 0.70, lo + (hi - lo) * 0.10), (0, lo)]
    head = hull([0.172, 0.186, 0.212, 0.250, 0.290, 0.322, 0.344, 0.354],
                [top(0.050, 0.236, 0.170), top(0.066, 0.250, 0.158), top(0.079, 0.260, 0.150), top(0.080, 0.262, 0.148, 0.003), top(0.068, 0.254, 0.150, 0.006), top(0.056, 0.238, 0.156, 0.003),
                 top(0.044, 0.222, 0.164), top(0.030, 0.210, 0.172)], 'bomb_rust', 11, 18)
    m.add(head.bind('head'))
    m.pair(ball((0.250, 0.078, 0.222), (0.030, 0.021, 0.029), 'eye_jet', 11, 7, axis='y').bind('head'))
    m.bone_pair('jaw_l', 'head', (0.330, 0.032, 0.180))
    m.pair(*antler([(0.322, 0.030, 0.180), (0.352, 0.046, 0.180), (0.384, 0.042, 0.178), (0.406, 0.020, 0.178), (0.408, -0.004, 0.180)], (0.017, 0.0165, 0.012, 0.007, 0.001),
                   [(0.55, (0.004, -0.020, 0), 0.008, (0, 0, 0))], 'bomb_jaw', 9, 7, 0.65))
    palps(m, (0.342, 0.022, 0.166), (0.8, 0.5, -0.3), 0.068, 0.0062, 'bomb_leg')
    whip(m, [(0.312, 0.048, 0.226), (0.345, 0.096, 0.268), (0.412, 0.190, 0.294), (0.482, 0.305, 0.276), (0.520, 0.420, 0.214)], 0.0100, 'bomb_leg', bare='bomb_rust', split=3, taper=0.8)

    st = dict(stride=0.42, duty=0.62, foot=0.105, slack=1.19)
    kw = dict(rng=rng, tarsus=0.42, claw=1.6, coxa=1.5, femur=(0.75, 1.25, 1.35, 0.95, 0.66), tibia=(0.58, 0.56, 0.60, 0.70), hair=('hair_gold', 0.024, 26))
    leg(m, 'fore', *stance((0.100, 0.072, 0.146), (0.325, 0.345, 0.006), **st), 0.0195, 'bomb_leg', 'pro', **kw)
    leg(m, 'mid', *stance((-0.030, 0.142, 0.128), (-0.008, 0.485, 0.006), **st), 0.0195, 'bomb_leg', **kw)
    leg(m, 'hind', *stance((-0.128, 0.160, 0.124), (-0.400, 0.450, 0.006), **st), 0.0210, 'bomb_leg', **kw)
    bug.fuzz(m, wing, 90, 0.018, 'hair_gold', rng, lean=(-1.4, 0, 0.1), width=0.05, jitter=0.35, keep=lambda p, n: n[:, 2] > 0.1)
    m.parts += [m.parts[-1].mirror()]
    down = lambda p, n: n[:, 2] > 0.0
    bug.fuzz(m, pro, 120, 0.014, 'hair_gold', rng, lean=(-1.2, 0, 0.15), width=0.05, jitter=0.4, keep=down)
    bug.fuzz(m, head, 90, 0.014, 'hair_gold', rng, lean=(-1.1, 0, 0.2), width=0.05, jitter=0.4, keep=down)
    bug.fuzz(m, gut, 70, 0.022, 'hair_gold', rng, lean=(-1.2, 0, 0.1), width=0.05, keep=lambda p, n: p[:, 0] < -0.46)

    # Scalding Bombardier: a crust over glowing seams, a hot throat, thorned
    # shutters, a collar thick with scale.
    m.add(skin(gut, lambda c: c[:, 0] < -0.405, 0.0036, 'scald').set(variant=16, lod=2, aux=0.45))
    m.add(ball((-0.561, 0, 0.181), (0.004, 0.0165, 0.012), 'ember', 8, 4, axis='x').bind('ab4').set(variant=16, lod=1, aux=0.6))
    rough_ring = stalk([(-0.522, 0, 0.180), (-0.538, 0, 0.180), (-0.560, 0, 0.181), (-0.572, 0, 0.181), (-0.566, 0, 0.181), (-0.552, 0, 0.181)], (0.034, 0.036, 0.032, 0.026, 0.019, 0.016), 'scorched', 11, 0.76)
    rough_ring.deform(lambda c: c + (c - (0, 0, 0.181)) * (0, 1, 1) * (fbm(c, 60, 2, 4) * 0.35)[:, None])
    m.add(rough_ring.set(variant=16, lod=1).bind('ab4'))
    for s_, l in ((0.22, 0.050), (0.42, 0.060), (0.62, 0.066), (0.82, 0.060)):
        P, N = trace(wing, s_, 0.09, 0.13, 2)
        m.pair(tine(P[0] - N[0] * 0.006, (-l, l * 0.35 * s_, l * 0.36), 0.02, 0.0095, 1.0, 'scorched', (0, 0, 0.006), 6, 3).set(variant=16, lod=1).bind('thorax'))
    for x, y, z, d in ((0.150, 0.092, 0.216, (0.030, 0.060, 0.012)), (0.100, 0.086, 0.214, (0.000, 0.058, 0.010))):
        m.pair(tine((x, y, z), d, 0.016, 0.014, 0.9, 'bomb_rust', (0, 0, 0.006), 6, 3).set(variant=16, lod=1).bind('pro'))
    w = BombGait(m, stride=0.42, lift=0.045, duty=0.62, bob=0.006, sway=1.8, jaws=22, lunge=0.08, abdomen='-').clips(work=None, attack=2.5, death=1.4)
    m.point('muzzle', posed(m, w.attack, 0.40, (-0.570, 0, 0.181), 'ab4'), 0.05)
    return m


# ------------------------------------------------------------------ Roller

BALL, BALL_R = v3(0.270, 0, 0.310), 0.310


def panel(s0, s1, t0, t1, round_=0.10, edge='#050403', aspect=0.9):
    """Sculpt: one rounded panel of team colour per wing case."""
    def f(g, col, r, h):
        s, t = g.span()
        n = (g.noise(34, 4, 0.65, seed=2) - 0.5) * 0.07
        x = (((s - (s0 + s1) / 2).abs() - (s1 - s0) / 2 + round_) * aspect).max(0.0)
        y = ((t - (t0 + t1) / 2).abs() - (t1 - t0) / 2 + round_).max(0.0)
        d = (x * x + y * y) ** 0.5 - round_ + n
        col = g.mix(d.step(0.07, 0.0) * 0.7, col, edge)
        return col, r, h, d.step(0.012, -0.012)
    return f


def dung(g):
    """Packed earth and dung, rolled smooth, matted with chopped straw, with
    daubs of the colony's pigment round its tread."""
    big, mid, fine = g.noise(4, 5, 0.6, 0.6), g.noise(24, 5, 0.62), g.noise(150, 3, 0.6)
    lump = g.cells(17, 'SMOOTH_F1', smooth=0.7).step(0.70, 0.12)
    clod = g.cells(44, 'SMOOTH_F1', smooth=0.5).step(0.70, 0.10)
    col = g.ramp((big * 0.45 + mid * 0.40 + clod * 0.12), (0.30, '#1b1009'), (0.50, '#442c17'), (0.74, '#7a5a35'))
    col = g.mix((lump * 0.6 + clod * 0.4).inv() * 0.6, col, '#150c06')
    mat, chop = None, None
    for i, k in enumerate(((150, 13, 120), (13, 150, 110), (120, 140, 12))):
        q = g.stretch(*k, offset=(i * 3.1, i * 1.7, 0.4))
        f = g.noise(1, 2, 0.5, 0.8, vec=q)                  # fine matted fibres
        mat = f if mat is None else mat.max(f)
        bit = g.cells(1, rand=1.0, vec=g.stretch(*[x * 0.62 for x in k], offset=(i, 0.3, i))).step(0.26, 0.14) * (g.cells(1, rand=1.0, vec=g.stretch(*[x * 0.62 for x in k], offset=(i, 0.3, i)), out='Color') - 0.84).step(0.0, 0.04)
        chop = bit if chop is None else chop.max(bit)
    mat = mat.step(0.60, 0.74) * g.noise(9, 3, seed=5).step(0.40, 0.62)
    col = g.mix(mat * 0.55, col, '#8d7143')
    col = g.mix(chop * 0.75, col, g.ramp(g.noise(45, 3), (0.3, '#6d5229'), (0.7, '#ab8d52')))
    x, y, z = g.xyz()
    px, py, pz = (x - BALL[0]) / BALL_R, y / BALL_R, (z - BALL[2]) / BALL_R
    wob = (g.noise(13, 5, 0.65, seed=8) - 0.5) * 0.50 + (fine - 0.5) * 0.10
    d = None
    for a, off, r in ((24, 0.16, 0.27), (112, -0.20, 0.24), (200, 0.10, 0.28), (290, -0.12, 0.24)):
        cx, cz = math.cos(math.radians(a)), math.sin(math.radians(a))
        e = (((px - cx) ** 2 + (pz - cz) ** 2) * 0.40 + (py - off) ** 2) ** 0.5 - r
        d = e if d is None else d.min(e)
    daub = (d + wob).step(0.06, -0.06) * (lump * 0.4 + clod * 0.3 + 0.35) * (chop * 0.7).inv()
    h = lump * 0.0075 + clod * 0.0032 + mid * 0.0050 + fine * 0.0010 + mat * 0.0012 + chop * 0.0016
    return dict(color=col, rough=0.88 - chop * 0.2 - daub * 0.12, height=h, team=daub * 0.72)


def chaff(g):
    """Bits of dry stalk, grain along their length wherever they lie."""
    s, t = g.span()
    n = g.noise(1, 4, 0.6, vec=g.vec(s * 9, t * 1.6, 0.0))
    col = g.ramp(n, (0.30, '#5b431f'), (0.52, '#94773f'), (0.75, '#bd9f62'))
    col = g.mix((t.step(0.10, 0.02) + t.step(0.90, 0.98)).sat() * 0.8, col, '#2e1e0c')
    return dict(color=g.mix(g.noise(30, 3).step(0.5, 0.7) * 0.5, col, '#4a3216'), rough=0.62, height=n * 0.0035)


mats.define('chaff', 'fibre', chaff)
mats.define('dung_ball', 'earth', dung)
mats.stone('smoky', '#9c8c76', '#4e4234', '#ddd0ba', scale=11, rough=0.16, cracks=0.35, sparkle=0.5)
mats.stone('lodged', '#443a2d', '#211b14', '#6d604c', scale=14, rough=0.72)
mats.hair('hair_rust', '#3a1406', '#b0602a')
cuticle('roll_shell', '#1a1512', '#070504', '#3b3029', rough=0.50, punct=(170, 0.45), relief=1.5, soil=0.75, team=True, mottle=0.8,
        sculpt=then(rows(6, 0.0030, 0.0, broad=0.26), panel(0.30, 0.80, 0.30, 0.80)))
cuticle('roll_black', '#1a1411', '#070504', '#3d3028', rough=0.52, punct=(130, 0.55), relief=1.5, soil=0.75, mottle=0.8, sculpt=shagreen(95, 0.0022, '#33271f'))
cuticle('roll_leg', '#1d1613', '#070504', '#46342a', rough=0.42, punct=(200, 0.4), soil=0.75, mottle=0.9)
cuticle('roll_tooth', '#241712', '#080404', '#5a3422', rough=0.26, punct=None, soil=0.45, sculpt=ends('#0a0504', '#1a0f0a', 0.4, 0.1, 0.0006))
cuticle('roll_club', '#a8551a', '#4c1e08', '#d99242', rough=0.5, punct=None, soil=0.2)


class RollerGait(Beetle):
    """Walks backwards, head down, hind feet on the ball."""
    STEPS = 6                                                # strides per turn of the ball
    HOLD = v3(-0.60, 0.60, 0.529)                            # where a hind foot rests on it, as a direction

    @classmethod
    def spot(cls, psi=0.0, off=0.0, side=1, d=0.0, hop=0.0):
        """Toe and ankle of a hind foot after the ball under it has turned by psi degrees."""
        n = rot((0, 1, 0), psi) @ (cls.HOLD * (1, side, 1))
        toe = BALL + (d, 0, hop) + n * (BALL_R + 0.004 + off)
        back = unit(np.cross((0, 1, 0), n))
        return toe, toe + n * 0.034 - back * 0.066 + (0, side * 0.012, 0)

    def ball(self, p, d=0.0, hop=0.0):
        """Roll the ball d tiles forward without sliding."""
        p.shift('ball', x=d, z=hop).turn('ball', (0, 1, 0), math.degrees(d / BALL_R))

    def hold(self, p, psi=(0.0, 0.0), off=(0.0, 0.0), d=0.0, hop=0.0):
        for s, a, o, side in zip('lr', psi, off, (1, -1)):
            clasp(p, 'hind_' + s, *self.spot(a, o, side, d, hop))

    def planted(self, p, leg, on, f):
        if not leg.startswith('hind'):
            return super().planted(p, leg, on, f)
        clasp(p, leg, *self.spot(side=1 if leg.endswith('l') else -1))
        return {q: p.R[f'{leg}_{q}'] for q in 'fts'}

    def idle(self, p, t):
        """Leans on its load and lets it rock; pats the ground, looks about."""
        d = 0.013 * wave(t, 1)
        self.ball(p, d)
        p.shift(self.tx, x=d * 0.7, z=0.003 * wave(t, 2, 0.1)).pitch(self.tx, 1.0 * wave(t, 1, 0.2)).roll(self.tx, 1.0 * wave(t, 1, 0.4))
        p.pitch('pro', -3.0 * bump(t, 0.40, 0.90)).yaw(self.hd, 9 * wave(t, 1, 0.1) * bump(t, 0.35, 1.0)).pitch(self.hd, 3 * wave(t, 2, 0.3) - 6 * bump(t, 0.42, 0.88))
        p.foot('fore_l', 0.02 * bump(t, 0.10, 0.30), 0, 0.045 * bump(t, 0.10, 0.20) + 0.045 * bump(t, 0.20, 0.30)).foot('fore_r').foot('mid_l').foot('mid_r', 0, 0.01 * bump(t, 0.60, 0.72), 0.025 * bump(t, 0.60, 0.72))
        self.feel(p, t, 0.8)
        self.hold(p, (math.degrees(d / BALL_R),) * 2, d=d)

    def walk(self, p, t):
        n = self.STEPS
        u = (t * n) % 1.0
        hop, sway = 0.004 * wave(t, 3, 0.2), 0.006 * wave(t, 1)
        p.shift('ball', y=sway, z=hop).turn('ball', (0, 1, 0), 360 * t)
        p.shift(self.tx, x=0.006 * wave(t, 2 * n, 0.3), y=sway, z=0.005 * wave(t, 2 * n, 0.1))
        p.yaw(self.tx, 1.8 * wave(t, n, 0.05) + 1.5 * wave(t, 1)).roll(self.tx, 2.2 * wave(t, n, 0.3)).pitch(self.tx, 1.2 * wave(t, 2 * n, 0.35))
        p.pitch('pro', 2.0 * wave(t, 2 * n, 0.55)).yaw(self.hd, 3 * wave(t, n, 0.6)).pitch(self.hd, 2.5 * wave(t, 2 * n, 0.7) - 2)
        self.feel(p, t, 0.6, 3)
        gait(p, u, self.stride / n, self.lift, self.duty, self.phase, only=('fore_l', 'fore_r', 'mid_l', 'mid_r'))
        # Hind feet ride up with the surface, then step back down it.
        a = math.degrees(self.stride / n * self.duty / BALL_R)
        psi, off = [], []
        for leg in ('hind_l', 'hind_r'):
            q = (u + self.phase[leg]) % 1.0
            s = (q - self.duty) / (1 - self.duty)
            psi.append(a * (q / self.duty - 0.5) if q < self.duty else a * (0.5 - float(smooth(s))))
            off.append(0.0 if q < self.duty else 0.040 * math.sin(math.pi * s) ** 0.8)
        self.hold(p, psi, off, 0.0, hop)

    def attack(self, p, t):
        """Draws the ball close, kicks it forward to land at 0.4, hauls it back."""
        d = key(t, (0, 0), (0.24, -0.050), (0.29, -0.052), (0.40, 0.235), (0.48, 0.215), (0.56, 0.220), (0.70, 0.13), (0.76, 0.125), (0.94, 0.0), (1, 0))
        hop = 0.075 * bump(t, 0.285, 0.402) + 0.012 * bump(t, 0.40, 0.45)
        jolt = bump(t, 0.395, 0.47)
        self.ball(p, d, hop)
        x = key(t, (0, 0), (0.24, -0.055), (0.29, -0.055), (0.39, 0.120), (0.56, 0.115), (0.72, 0.05), (0.94, 0), (1, 0))
        p.shift(self.tx, x=x, z=key(t, (0, 0), (0.24, -0.018), (0.30, -0.018), (0.38, 0.050), (0.46, 0.010), (0.60, 0.012), (0.94, 0), (1, 0)))
        p.pitch(self.tx, key(t, (0, 0), (0.24, -9), (0.30, -9), (0.38, 11), (0.47, 3), (0.60, 4), (0.94, 0), (1, 0)) - 3 * jolt)
        p.pitch('pro', key(t, (0, 0), (0.24, 5), (0.39, -8), (0.60, -2), (1, 0))).pitch(self.hd, key(t, (0, 0), (0.24, 8), (0.39, -10), (0.62, 4), (1, 0)))
        tug = math.sin((t - 0.56) * 40) * bump(t, 0.56, 0.94)
        p.yaw(self.tx, 3.0 * tug)
        self.feel(p, t, 0.5)
        for s, k in (('l', 0.0), ('r', 0.03)):
            for leg, a in (('fore_', 0.0), ('mid_', 0.02)):
                go = key(t, (0, 0), (0.28 + k + a, 0), (0.385, 0.105), (0.60 + k * 2 + a, 0.105), (0.72 + k * 2 + a, 0.03), (0.80 + k * 2, 0.03), (0.92, 0), (1, 0))
                p.foot(leg + s, go, 0, 0.035 * bump(t, 0.28 + k + a, 0.39) + 0.030 * bump(t, 0.60 + k * 2 + a, 0.72 + k * 2 + a) + 0.025 * bump(t, 0.80 + k * 2, 0.92))
        psi = key(t, (0, 0), (0.24, -9), (0.30, -9), (0.40, -12), (0.56, -8), (0.70, 8), (0.78, 8), (0.94, 0), (1, 0))
        self.hold(p, (psi + 5 * tug, psi - 5 * tug), (0.012 * max(tug, 0), 0.012 * max(-tug, 0)), d, hop)

    def death(self, p, t, **kw):
        self.ball(p, key(t, (0, 0), (0.25, 0.015), (0.70, 0.085), (0.85, 0.070), (1, 0.072)))
        super().death(p, t, slide=-0.075, level=-self.tilt, **kw)


@asset('roller', 'units')
def roller():
    rng = np.random.default_rng(41)
    m = Model('roller', tris=(14000, 3200, 950))
    # The beetle is modelled level and head first, then laid against the ball.
    tilt, at = 34, v3(-0.302, 0, 0.226)
    ca, sa = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
    lay = lambda q: q.turn((0, 1, 0), tilt).turn((0, 0, 1), 180).move(at)
    W = lambda x, y, z: at + (-(x * ca + z * sa), y, z * ca - x * sa)
    m.bone('ball', 'root', BALL)
    m.bone('thorax', 'root', W(-0.05, 0, 0))
    m.bone('pro', 'thorax', W(0.004, 0, 0.0))
    m.bone('head', 'pro', W(0.158, 0, -0.008))

    # --- the ball
    load = ball(BALL, BALL_R - 0.002, 'dung_ball', 28, 18, axis='y')
    load.deform(lambda c: c + unit(c - BALL) * (fbm(c, 4.5, 3, 2) * 0.012 + fbm(c, 13, 2, 5) * 0.006)[:, None])
    m.add(load.bind('ball').set(density=0.72))
    rind = lambda n: BALL + unit(n) * (BALL_R + 0.002)
    dirs = [unit(v3(math.cos(a) * math.cos(b), math.sin(b), math.sin(a) * math.cos(b))) for a, b in
            zip(np.arange(46) * 2.39996, np.arcsin(np.linspace(-0.93, 0.93, 46)))]
    rng.shuffle(dirs)

    def lodge(part, n, spin, sink=0.0):
        """Set a part built at the origin (outside = +Z) into the ball."""
        q = part.copy().turn((0, 0, 1), spin)
        r = align((0, 0, 1), n)
        q.co = q.co @ r.T + rind(n) - unit(n) * sink
        return q.bind('ball')
    straws = [tube([(-l, 0, -0.008), (-l * 0.35, w, -0.001), (l * 0.35, w * 0.8, -0.001), (l, -w * 0.5, -0.010)], (0.0055, 0.0064, 0.0060, 0.0046), 'chaff', 5, 5, flat=0.75) for l, w in ((0.056, 0.004), (0.036, -0.003), (0.074, 0.006))]
    for i in range(15):
        m.add(lodge(straws[i % 3], dirs[i], rng.uniform(0, 360)).set(lod=1))
    stones = []
    for r in ((0.024, 0.017, 0.013), (0.016, 0.014, 0.011)):
        q = ball((0, 0, 0), r, 'lodged', 8, 5, power=2.8)
        stones.append(q.deform(lambda c: c * (1 + fbm(c, 40, 2, 3) * 0.5)[:, None]))
    for i in range(7):
        m.add(lodge(stones[i % 2], dirs[15 + i], rng.uniform(0, 360), 0.006).set(lod=1))
    # Great Roller: a thicker crust, bristling with quartz and thorns.
    crust = ball(BALL, BALL_R + 0.016, 'dung_ball', 24, 16, axis='y')
    crust.deform(lambda c: c + unit(c - BALL) * (fbm(c, 7, 3, 9) * 0.022)[:, None])
    m.add(crust.bind('ball').set(density=0.6, variant=16, lod=2))
    chips = [bug.crystal((0, 0, z), l, r, rng, 'smoky', 6, (0.10, 0.04, 1), 0.74) for z, l, r in ((0.030, 0.170, 0.021), (0.022, 0.130, 0.017), (0.016, 0.100, 0.013))]
    horns = [stalk([(0, 0, -0.02), (0.002, 0, 0.012), (0.012, 0, 0.056), (0.036, 0, 0.112)], (0.025, 0.021, 0.0110, 0.0008), 'thorn', 6),
             stalk([(0, 0, -0.02), (-0.002, 0, 0.012), (-0.008, 0, 0.046), (-0.024, 0, 0.088)], (0.021, 0.018, 0.0095, 0.0008), 'thorn', 6)]
    for i in range(9):
        a = rng.uniform(0, 360)
        for j, (lean, size) in enumerate(((0, 0), (0.42, 1), (-0.36, 2))[:3 if i % 2 else 2]):
            n = dirs[22 + i]
            t = unit(np.cross(n, (0.3, 1, 0.2)))
            m.add(lodge(chips[size], unit(n + t * lean * 0.20), a + 70 * j).set(variant=16, lod=1 if size else 2))
    for i in range(14):
        m.add(lodge(horns[i % 2], dirs[31 + i], rng.uniform(0, 360)).set(variant=16, lod=1))

    # --- the beetle
    wing = elytra([-0.302, -0.296, -0.268, -0.20, -0.11, -0.03, -0.004, 0.006],
                  [0.060, 0.094, 0.146, 0.190, 0.207, 0.203, 0.188, 0.160],
                  [-0.004, 0.018, 0.050, 0.086, 0.104, 0.105, 0.096, 0.074],
                  [-0.034, -0.033, -0.031, -0.028, -0.024, -0.019, -0.016, -0.012], 'roll_shell', 15, 22, crown=2.45, seam=0.006, lip=0.016, cut=0.012)
    m.pair(lay(wing).bind('thorax'))
    belly = body([-0.306, -0.290, -0.24, -0.15, -0.05, 0.02, 0.06], [-0.030, -0.030, -0.030, -0.030, -0.030, -0.026, -0.020],
                 [0.050, 0.092, 0.140, 0.180, 0.180, 0.150, 0.090], [0.026, 0.040, 0.050, 0.05, 0.05, 0.06, 0.05], [0.030, 0.052, 0.074, 0.084, 0.086, 0.078, 0.050],
                 'roll_black', 18, 15, power=2.4)
    m.add(lay(belly).bind('thorax').set(density=0.6))

    pro = hull([-0.006, 0.002, 0.014, 0.050, 0.095, 0.138, 0.158, 0.168],
               [shield(0.170, 0.072, -0.070), shield(0.194, 0.100, -0.084), shield(0.204, 0.108, -0.090), shield(0.216, 0.114, -0.094), shield(0.210, 0.110, -0.092),
                shield(0.178, 0.086, -0.080), shield(0.152, 0.062, -0.068), shield(0.122, 0.040, -0.056)], 'roll_black', SHIELD, 20)
    # Finely toothed side margins, front corners drawn forward beside the head.
    pro.deform(lambda c: c * np.where((np.abs(c[:, 1]) > 0.12)[:, None], (1, 1, 1) + np.outer(0.012 * np.sin(c[:, 0] * 330) * smooth((c[:, 0] - 0.01) / 0.02), (0, 1, 0)), 1))
    pro.deform(lambda c: c + np.outer(0.030 * smooth((np.abs(c[:, 1]) - 0.09) / 0.05) * smooth((c[:, 0] - 0.12) / 0.04), (1, 0, 0)))
    for y in (1, -1):
        press(pro, (0.060, 0.128 * y, 0.075), (0.030, 0.024, 0.05), 0.010)
        press(pro, (0.030, 0.050 * y, 0.108), (0.022, 0.034, 0.05), 0.005)
        press(pro, (0.105, 0.060 * y, 0.105), (0.026, 0.030, 0.05), -0.005)
    m.add(lay(pro).bind('pro'))

    # The rake: a flat shovel of a head with six teeth.
    flat = lambda w, hi, lo, sag=0.0: shield(w, hi, lo, 0.62, 0.010, sag, 0.03)
    head = hull([0.140, 0.156, 0.180, 0.206, 0.232, 0.256, 0.272, 0.280],
                [flat(0.094, 0.042, -0.054), flat(0.118, 0.052, -0.056), flat(0.146, 0.046, -0.050), flat(0.150, 0.034, -0.044), flat(0.132, 0.020, -0.038, 0.002),
                 flat(0.098, 0.004, -0.030, 0.004), flat(0.066, -0.008, -0.025, 0.003), flat(0.038, -0.014, -0.022)], 'roll_black', SHIELD, 18, nose=0.2)
    m.add(lay(head).bind('head'))
    m.pair(*[lay(tine(b, d, 0.03, r, 0.42, 'roll_tooth', (0, 0, -0.004), 7, 4)).bind('head') for b, d, r in
             (((0.248, 0.022, -0.016), (0.068, 0.006, -0.008), 0.021), ((0.232, 0.062, -0.012), (0.066, 0.034, -0.008), 0.022), ((0.196, 0.106, -0.004), (0.044, 0.062, -0.006), 0.024))])
    # Great Roller: a horn on the brow and spurs on the shoulders.
    m.add(lay(stalk([(0.200, 0, 0.022), (0.205, 0, 0.052), (0.196, 0, 0.094), (0.168, 0, 0.128)], (0.024, 0.021, 0.0125, 0.0008), 'roll_tooth', 7)).bind('head').set(variant=16, lod=1))
    m.pair(lay(tine((0.118, 0.186, 0.022), (0.052, 0.062, 0.022), 0.02, 0.019, 0.8, 'roll_tooth', (0, 0, 0.006), 6, 4)).bind('pro').set(variant=16, lod=1))
    m.pair(lay(ball((0.168, 0.118, 0.020), (0.022, 0.016, 0.014), 'eye_jet', 9, 6, axis='y')).bind('head'))
    lamellate(m, W(0.196, 0.096, -0.034), W(0.224, 0.172, -0.024), W(0.254, 0.206, -0.020), W(0.286, 0.230, -0.016), 0.0070, 'roll_leg', 3, 0.036, (0.3, 0.8, 0.3), 'roll_club')
    palps(m, W(0.236, 0.034, -0.040), (-0.8, 0.4, -0.35), 0.050, 0.0065, 'roll_club')

    st = dict(stride=2 * math.pi * BALL_R / RollerGait.STEPS, duty=0.62, slack=1.10)
    kw = dict(rng=rng, coxa=1.5)
    leg(m, 'fore', *stance(W(0.092, 0.110, -0.078), (-0.452, 0.330, 0.004), foot=0.036, rise=0.026, ratio=0.44, **st), 0.0270, 'roll_leg', 'pro', tarsus=0, femur=(0.8, 1.25, 1.3, 1.0, 0.75), tibia=(0.62, 0.95, 1.35, 1.15),
        blade=0.50, teeth=(0.30, 0.52, 0.74, 0.95), tooth=1.9, edge=(-0.75, 0.75, 0.1), spurs=0, hair=('hair_rust', 0.036, 34), **kw)
    leg(m, 'mid', *stance(W(-0.040, 0.150, -0.090), (-0.172, 0.450, 0.006), foot=0.085, **st), 0.0230, 'roll_leg', tarsus=0.40, claw=1.4, femur=(0.8, 1.25, 1.3, 1.0, 0.7), tibia=(0.62, 0.72, 0.90, 1.05),
        teeth=(0.45, 0.72), tooth=0.9, hair=('hair_rust', 0.034, 34), **kw)
    toe, heel = RollerGait.spot()
    hip = W(-0.110, 0.135, -0.086)
    knee = v3(-0.115, 0.312, 0.300)
    leg(m, 'hind', hip, knee, heel, toe, 0.0230, 'roll_leg', tarsus=0.40, claw=1.4, femur=(0.8, 1.2, 1.25, 1.0, 0.7), tibia=(0.60, 0.66, 0.78, 0.92), bow=(-0.010, 0.026, 0.014),
        teeth=(0.5, 0.75), tooth=0.8, edge=(-0.4, 0.9, 0.3), hair=('hair_rust', 0.038, 44), **kw)
    ring = lambda k: lambda p, n: (n @ v3(sa, 0, -ca) > -0.35) & (np.abs(p[:, 1]) > k)
    bug.fuzz(m, m.parts[[q.mat for q in m.parts].index('roll_black') + 1], 170, 0.036, 'hair_rust', rng, lean=(-0.3, 0, -0.5), width=0.05, keep=ring(0.10))
    RollerGait(m, stride=2 * math.pi * BALL_R, lift=0.036, duty=0.62, jaws=0, apart=('ball',), face=-1).clips(work=None, attack=3.0, death=1.5)
    # One turn of the ball needs more frames than an ordinary stride.
    m.clips = [(n, 96, f, l, fn) if n == 'walk' else (n, k, f, l, fn) for n, k, f, l, fn in m.clips]
    return m


RollerGait.tilt = 34


# ------------------------------------------------------------------ Hercules

def leopard(scale, tone, base_dark=0.93):
    """Sculpt: irregular black spots of all sizes on a pale wing case, black at
    the base, the suture and the margin. They break up team colour as well."""
    def f(g, col, r, h):
        s, t = g.span()
        w = (g.noise(30, 3, 0.6, seed=4) - 0.5) * 0.35
        d = None
        for k, lo, seed in ((scale, 0.45, 0.0), (scale * 2.3, 0.72, 9.0)):
            v = g.stretch(k, k, k, offset=(seed, seed * 0.7, 0))
            c = g.cells(1, rand=1.0, vec=v)
            on = g.cells(1, rand=1.0, vec=v, out='Color')
            e = c + w - (on - lo).step(0.0, 0.5) * 0.30 + (on - lo).step(0.0, -0.02)
            d = e if d is None else d.min(e)
        spot = d.step(0.13, 0.07)
        rim = (s.step(0.055, 0.02) + s.step(0.925, 0.96) + (t + w * 0.05).step(base_dark, base_dark + 0.03)).sat()
        halo = d.step(0.34, 0.10) * 0.35
        col = g.mix(halo, col, '#5d4a12')
        k = spot.max(rim)
        return g.mix(k * 0.96, col, tone), r - k * 0.04, h + spot * 0.0005
    return f


def saddle(t0, t1, slope, s0=0.075, s1=0.915, edge='#080604'):
    """Sculpt: a broad band of team colour over the hind part of both wing
    cases, its front edge running back towards the margin."""
    def f(g, col, r, h):
        s, t = g.span()
        n = (g.noise(30, 4, 0.65, seed=2) - 0.5) * 0.06
        d = (t0 - t).max(t - t1 + (s - 0.5) * slope).max((s0 - s) * 0.6).max((s - s1) * 0.6) + n
        ink = (d - 0.016).abs().step(0.016, 0.006)
        return g.mix(ink * 0.92, col, edge), r, h, d.step(0.008, -0.008) * dimness(g, col).inv()
    return f


def dimness(g, col):
    """How black a colour already is, 0..1."""
    n = g.node('ShaderNodeRGBToBW')
    g.link(col, n.inputs[0])
    return mats.S(g, n.outputs[0]).step(0.050, 0.020)


def velvet(g, col, r, h):
    """Underside of the great horn: a golden pile."""
    nz = g.normal()[2]
    k = (nz + (g.noise(60, 3) - 0.5) * 0.5).step(-0.30, -0.62) * g.xyz()[0].step(0.055, 0.10)
    f = g.noise(1, 3, 0.6, vec=g.stretch(60, 420, 420))
    return g.mix(k, col, g.ramp(f, (0.3, '#6a3a0c'), (0.7, '#d9982f'))), r + k * 0.6, h + k * f * 0.002


cuticle('herc_shell', '#7d6c1f', '#4a3c0e', '#a8953a', rough=0.27, punct=(130, 0.16), relief=0.8, soil=0.30, deep='#4a3a10', team=True, mottle=0.8,
        sculpt=then(leopard(9.0, '#0a0705'), saddle(0.13, 0.50, 0.16)))
cuticle('herc_black', '#120c0a', '#040202', '#2c1b13', rough=0.15, punct=(170, 0.14), relief=0.7, soil=0.28, mottle=0.8, sculpt=velvet)
cuticle('herc_club', '#3d1c0c', '#180a04', '#6b3a1c', rough=0.42, punct=None, soil=0.3)
cuticle('herc_rough', '#17100c', '#060303', '#33231a', rough=0.30, punct=(150, 0.35), soil=0.40, sculpt=shagreen(150, 0.0012, '#2c1d14'))
cuticle('herc_horn', '#160d09', '#050202', '#3a2114', rough=0.15, punct=None, relief=0.8, soil=0.12, sculpt=then(ends('#070303', '#0a0504', 0.30, 0.10, 0.0010), velvet))
cuticle('herc_tine', '#1c0f09', '#060303', '#4a2814', rough=0.16, punct=None, soil=0.12, sculpt=ends('#080303', '#0c0604', 0.35, 0.10, 0.0008))
cuticle('herc_leg', '#17100c', '#050303', '#36241a', rough=0.20, punct=(210, 0.22), soil=0.45)
cuticle('herc_belly', '#23150e', '#080403', '#43291a', rough=0.34, punct=(140, 0.4), soil=0.65)


class HerculesGait(Beetle):
    def idle(self, p, t):
        """Ponderous: the great horn rises and sinks with each breath."""
        super().idle(p, t)
        p.pitch('pro', 1.8 * wave(t, 1, 0.55)).yaw('pro', 2.2 * wave(t, 1, 0.0)).pitch(self.hd, 5 * bump(t, 0.30, 0.55) - 3 * bump(t, 0.60, 0.80))

    def attack(self, p, t):
        """Horn to the ground, scoop, clamp at 0.4 and toss the head up."""
        L = self.lunge
        p.shift(self.tx, x=key(t, (0, 0), (0.24, -L * 0.75), (0.30, -L * 0.6), (0.40, L), (0.58, L * 0.85), (0.80, L * 0.25), (1, 0)),
                z=key(t, (0, 0), (0.27, -0.026), (0.38, -0.024), (0.56, 0.042), (0.72, 0.020), (1, 0)))
        p.pitch(self.tx, key(t, (0, 0), (0.27, -8), (0.38, -8), (0.55, 15), (0.68, 12), (1, 0)))
        p.pitch('pro', key(t, (0, 0), (0.27, -8), (0.37, -9), (0.55, 13), (0.68, 9), (1, 0)))
        p.pitch(self.hd, key(t, (0, 0), (0.27, -10), (0.34, -9), (0.41, 11), (0.70, 10), (0.84, -4), (1, 0)))
        shake = math.sin((t - 0.44) * 40) * bump(t, 0.44, 0.78)
        p.roll('pro', 5 * shake).yaw('pro', 4 * shake)
        self.feel(p, t, 0.5)
        for s in 'lr':
            p.foot('fore_' + s, key(t, (0, 0), (0.27, 0), (0.39, 0.075), (0.78, 0.075), (0.93, 0), (1, 0)), 0, 0.05 * bump(t, 0.26, 0.40) + 0.04 * bump(t, 0.77, 0.94))
            p.foot('mid_' + s, key(t, (0, 0), (0.30, 0), (0.41, 0.040), (0.82, 0.040), (0.96, 0), (1, 0)), 0, 0.03 * bump(t, 0.29, 0.42) + 0.03 * bump(t, 0.81, 0.97))
        p.stand()


@asset('hercules', 'units')
def hercules():
    rng = np.random.default_rng(51)
    m = Model('hercules', tris=(14000, 3300, 950))
    m.bone('thorax', 'root', (-0.17, 0, 0.235))
    m.bone('abdomen', 'thorax', (-0.24, 0, 0.235))
    m.bone('pro', 'thorax', (-0.085, 0, 0.250))
    m.bone('head', 'pro', (0.115, 0, 0.225))

    wing = elytra([-0.606, -0.596, -0.552, -0.455, -0.335, -0.21, -0.125, -0.094, -0.084],
                  [0.004, 0.078, 0.166, 0.243, 0.279, 0.276, 0.256, 0.226, 0.186],
                  [0.236, 0.262, 0.314, 0.371, 0.400, 0.404, 0.391, 0.370, 0.334],
                  [0.220, 0.220, 0.220, 0.223, 0.227, 0.231, 0.236, 0.241, 0.246], 'herc_shell', 14, 23, crown=2.35, seam=0.008, lip=0.018)
    m.pair(wing.bind('thorax').set(aux=0.06))
    cuts = [-0.28, -0.355, -0.425, -0.485, -0.54]
    belly = body([-0.594, -0.565, -0.49, -0.37, -0.24, -0.13, -0.07, -0.02], [0.222, 0.223, 0.226, 0.228, 0.230, 0.232, 0.236, 0.242],
                 [0.006, 0.088, 0.180, 0.246, 0.254, 0.232, 0.170, 0.10], [0.004, 0.02, 0.03, 0.05, 0.06, 0.07, 0.06, 0.04],
                 [0.006, 0.040, 0.082, 0.114, 0.130, 0.128, 0.098, 0.05], 'herc_belly', 14, 11, power=2.3, sharp=around(cuts))
    m.add(plates(belly, cuts, depth=0.05).bind('thorax').set(density=0.5))
    m.add(hull([-0.158, -0.136, -0.106, -0.086], [[(0, 0.4045), (0.002, 0.404), (0.004, 0.400), (0, 0.394)], [(0, 0.409), (0.020, 0.406), (0.026, 0.398), (0, 0.388)],
               [(0, 0.405), (0.040, 0.400), (0.049, 0.388), (0, 0.374)], [(0, 0.386), (0.042, 0.381), (0.051, 0.370), (0, 0.356)]], 'herc_black', 5, 8).bind('thorax'))

    # The shield narrows into the root of the great horn like a funnel.
    pro = hull([-0.106, -0.097, -0.082, -0.035, 0.020, 0.066, 0.100, 0.132, 0.172, 0.225, 0.290],
               [shield(0.196, 0.342, 0.176, lip=0.010), shield(0.226, 0.378, 0.160, lip=0.012), shield(0.236, 0.392, 0.152, lip=0.012), shield(0.248, 0.418, 0.146, dome=0.07), shield(0.236, 0.436, 0.148, dome=0.09),
                shield(0.200, 0.446, 0.162, dome=0.12), shield(0.158, 0.452, 0.200, 0.47, 0.014, dome=0.14), shield(0.118, 0.458, 0.272, 0.46, 0.016, dome=0.15), shield(0.083, 0.466, 0.340, 0.46, 0.020, dome=0.15),
                shield(0.058, 0.476, 0.376, 0.48, 0.020, dome=0.15), shield(0.044, 0.483, 0.402, 0.5, 0.018, dome=0.15)], 'herc_black', SHIELD, 27)
    for y in (1, -1):
        press(pro, (0.030, 0.150 * y, 0.385), (0.050, 0.034, 0.06), 0.012)
        press(pro, (-0.030, 0.100 * y, 0.412), (0.040, 0.040, 0.06), -0.005)
    m.add(pro.bind('pro'))

    beam = antler([(0.190, 0, 0.424), (0.250, 0, 0.436), (0.340, 0, 0.449), (0.440, 0, 0.454), (0.545, 0, 0.444), (0.660, 0, 0.415), (0.765, 0, 0.374), (0.850, 0, 0.322)],
                  [0.034, 0.041, 0.040, 0.036, 0.032, 0.027, 0.020, 0.0015],
                  [(0.32, (0.046, 0.074, -0.018), 0.026, (0, 0.008, 0)), (0.32, (0.046, -0.074, -0.018), 0.026, (0, -0.008, 0)), (0.80, (-0.016, 0, -0.050), 0.019, (0.006, 0, 0)),
                   (0.60, (0.004, 0.024, -0.032), 0.013, (0, 0, 0)), (0.60, (0.004, -0.024, -0.032), 0.013, (0, 0, 0))],
                  'herc_horn', 18, 12, (1.0, 1.0, 1.0, 1.06, 1.1), 0.0, 'pro', extra=[
                      (16, 1, 0.12, (0.026, 0, 0.082), 0.030, (-0.012, 0, 0)), (16, 1, 0.38, (0.040, 0, 0.074), 0.024, (-0.010, 0, 0)), (16, 1, 0.62, (0.048, 0, 0.054), 0.018, (-0.006, 0, 0)),
                      (16, 1, 0.52, (0.050, 0.064, 0.004), 0.018, (0, 0.006, 0)), (16, 1, 0.52, (0.050, -0.064, 0.004), 0.018, (0, -0.006, 0))])
    for q in beam[1:]:
        q.set(mat='herc_tine')
    m.add(*beam)

    head = hull([0.084, 0.104, 0.130, 0.168, 0.208, 0.240, 0.258],
                [shield(0.062, 0.262, 0.172, lip=0.006), shield(0.082, 0.278, 0.160, lip=0.006), shield(0.092, 0.280, 0.152, lip=0.007), shield(0.094, 0.272, 0.150, lip=0.007), shield(0.080, 0.256, 0.154, lip=0.007),
                 shield(0.058, 0.236, 0.164, lip=0.006), shield(0.036, 0.218, 0.174, lip=0.004)], 'herc_rough', SHIELD, 16)
    m.add(head.bind('head'))
    m.pair(tine((0.236, 0.034, 0.196), (0.040, 0.020, -0.006), 0.02, 0.017, 0.5, 'herc_rough', segs=6, n=3).bind('head'))
    m.pair(ball((0.172, 0.088, 0.222), (0.026, 0.020, 0.023), 'eye_jet', 10, 6, axis='y').bind('head'))
    m.add(*antler([(0.150, 0, 0.238), (0.215, 0, 0.246), (0.305, 0, 0.242), (0.410, 0, 0.252), (0.510, 0, 0.284), (0.590, 0, 0.334), (0.632, 0, 0.384)], [0.052, 0.048, 0.037, 0.030, 0.025, 0.018, 0.0015],
                  [(0.44, (-0.006, 0, 0.056), 0.018, (0.006, 0, 0)), (0.66, (-0.018, 0, 0.056), 0.017, (0.004, 0, 0)), (0.86, (0.046, 0, 0.012), 0.013, (0, 0, 0))],
                  'herc_tine', 16, 10, (0.9, 1.0, 1.05), 0.0, 'head', extra=[
                      (16, 1, 0.52, (0.036, 0.060, 0.020), 0.018, (0, 0.006, 0)), (16, 1, 0.52, (0.036, -0.060, 0.020), 0.018, (0, -0.006, 0)), (16, 1, 0.30, (-0.004, 0, 0.044), 0.017, (0, 0, 0))]))
    lamellate(m, (0.196, 0.076, 0.196), (0.238, 0.150, 0.214), (0.284, 0.184, 0.210), (0.322, 0.200, 0.204), 0.0082, 'herc_leg', 3, 0.050, (0.35, -0.6, -0.25), 'herc_club')
    palps(m, (0.244, 0.028, 0.170), (0.85, 0.4, -0.35), 0.068, 0.0078, 'herc_leg')

    # Elder Hercules: a second pair of horns on the shoulders, keels set with
    # amber on the wing cases, a golden mane.
    m.pair(*[q.set(variant=16) for q in antler([(0.020, 0.130, 0.360), (0.105, 0.196, 0.392), (0.205, 0.240, 0.424), (0.300, 0.244, 0.446), (0.372, 0.214, 0.452)], [0.050, 0.041, 0.030, 0.019, 0.0015],
                                              [(0.50, (0.026, 0.052, 0.020), 0.018, (0, 0, 0))], 'herc_tine', 12, 9, (0.8, 0.9, 1.0), 0.0, 'pro')])
    for c, a0, a1, r in (((0.20, 0.26, 0.30), 0.16, 0.92, 0.0085), ((0.44, 0.54, 0.60), 0.20, 0.93, 0.0100)):
        P, N = trace(wing, c, a0, a1, 12)
        m.pair(stalk(P - N * 0.001, r * np.interp(np.linspace(0, 1, 12), [0, 0.2, 0.9, 1], [0.12, 1, 1, 0.5]), 'herc_tine', 5, 1.3).bind('thorax').set(variant=16, lod=1))
    P, N = trace(wing, (0.44, 0.54, 0.60), 0.34, 0.86, 4, 0.006)
    for i in range(4):
        m.pair(*[q.set(variant=16, lod=1) for q in stud(P[i], N[i], 0.0155 + 0.0022 * i, seat='herc_tine')])

    st = dict(stride=0.60, duty=0.62, foot=0.150, rise=0.055, slack=1.06)
    kw = dict(rng=rng, claw=2.1, coxa=1.5, joints=5, tarsus=0.36, femur=(0.8, 1.25, 1.3, 1.0, 0.72))
    leg(m, 'fore', *stance((0.050, 0.156, 0.168), (0.340, 0.500, 0.008), **st), 0.0310, 'herc_leg', 'pro', tibia=(0.62, 0.66, 0.84, 1.0), teeth=(0.44, 0.68, 0.92), tooth=1.4, edge=(0.6, 0.8, 0.2),
        hair=('hair_gold', 0.034, 26), **kw)
    leg(m, 'mid', *stance((-0.150, 0.196, 0.146), (-0.140, 0.630, 0.008), **st), 0.0290, 'herc_leg', tibia=(0.62, 0.62, 0.72, 0.90), teeth=(0.55,), tooth=1.0, hair=('hair_gold', 0.034, 24), **kw)
    leg(m, 'hind', *stance((-0.275, 0.196, 0.142), (-0.590, 0.560, 0.008), **st), 0.0310, 'herc_leg', tibia=(0.62, 0.62, 0.72, 0.90), teeth=(0.55,), tooth=1.0, hair=('hair_gold', 0.034, 24), **kw)

    bug.fuzz(m, beam[0], 180, 0.030, 'hair_gold', rng, lean=(0.9, 0, -0.5), width=0.06, jitter=0.4, keep=lambda p, n: (n[:, 2] < -0.45) & (p[:, 0] > 0.28) & (p[:, 0] < 0.70))
    bug.fuzz(m, pro, 150, 0.032, 'hair_gold', rng, lean=(0.8, 0, -0.5), width=0.055, jitter=0.4, keep=lambda p, n: (p[:, 0] > 0.075) & (n[:, 2] < -0.25))
    bug.fuzz(m, pro, 70, 0.024, 'hair_gold', rng, lean=(-1.3, 0, 0.0), width=0.055, jitter=0.35, keep=lambda p, n: (p[:, 0] < -0.09) & (p[:, 2] > 0.22))
    bug.fuzz(m, belly, 50, 0.036, 'hair_gold', rng, lean=(0, 0, -0.4), width=0.05, keep=lambda p, n: (n[:, 2] < 0) & (p[:, 0] > -0.34))
    n0 = len(m.parts)
    bug.fuzz(m, pro, 100, 0.052, 'hair_gold', rng, lean=(-1.7, 0, 0.12), width=0.05, jitter=0.5, keep=lambda p, n: (p[:, 0] < -0.09) & (p[:, 2] > 0.22))
    m.parts[n0].set(variant=16)
    HerculesGait(m, stride=0.60, lift=0.060, duty=0.62, bob=0.008, sway=1.4, jaws=0, lunge=0.13).clips(work=None, attack=2.0, death=1.6)
    return m


# ------------------------------------------------------------------ Luminary

DARK_CUTS, LAMP_CUTS = [-0.045, -0.092, -0.140, -0.186], [-0.258, -0.310]


def soft_case(g, col, r, h):
    """Firefly wing case: finely wrinkled leather, faint ribs, pale piping all
    round, and a broad stripe of team colour."""
    s, t = g.span()
    w = (g.noise(30, 4, 0.6, seed=1) - 0.5) * 0.05
    wrinkle = g.noise(1, 3, 0.6, 0.6, vec=g.stretch(75, 150, 150))
    rib = ((s * 4.4 - 0.2).fract() - 0.5).abs().step(0.10, 0.0) * s.step(0.10, 0.16) * s.step(0.88, 0.80)
    pale = (s.step(0.085, 0.045) + (s + w).step(0.845, 0.885) + (t + w).step(0.085, 0.045)).sat()
    cream = g.ramp(g.noise(50, 3), (0.3, '#a5884c'), (0.65, '#dcc68c'))
    col = g.mix((wrinkle - 0.5).step(0.0, -0.18) * 0.4, col, '#0a0504')
    col = g.mix(rib * 0.35, col, '#5a3d28')
    col = g.mix(pale, col, cream)
    x = ((s + w * 1.4 - 0.47).abs() - 0.155 + 0.10).max(0.0)
    y = ((t + w - 0.55).abs() - 0.31 + 0.16).max(0.0)
    d = (x * x + y * y * 0.6) ** 0.5 - 0.11 + w * 0.6
    return g.mix(d.step(0.04, 0.0) * 0.6, col, '#0a0504'), r + pale * 0.05, h + wrinkle * 0.0014 + rib * 0.0011, d.step(0.010, -0.010)


def rosette(g, col, r, h):
    """The shield of a firefly: rose disc, dark heart, a clear horn-pale rim."""
    x, y, z = g.xyz()
    w = (g.noise(26, 4, 0.6, seed=3) - 0.5) * 0.030
    u, v = (x - 0.117) / 0.098, y / 0.104
    e = (u * u + v * v) ** 0.5 + w * 2.0
    rose = e.step(0.92, 0.62)
    col = g.mix(rose, g.ramp(g.noise(40, 3), (0.3, '#b89a5c'), (0.7, '#e6d3a0')), g.ramp(g.noise(22, 4), (0.3, '#8e2f26'), (0.7, '#d4705a')))
    spot = ((u * u * 0.55 + v * v * 2.6) ** 0.5 + w * 2.5).step(0.40, 0.27)
    col = g.mix(spot * 0.94, col, '#1a0a07')
    return g.mix(e.step(0.97, 1.04) * 0.6, col, '#5b3c1c'), r, h


def lampwork(g):
    """Lantern of a firefly: grains of light in two pale segments."""
    x, y, z = g.xyz()
    n = g.noise(16, 4, 0.6)
    grain = g.cells(190, rand=1.0).step(0.60, 0.05)
    big = g.noise(7, 2, 0.5, seed=2)
    col = g.ramp((n * 0.50 + big * 0.35 + grain * 0.18), (0.30, '#6ba51a'), (0.52, '#b9e840'), (0.74, '#ecff94'))
    seam = None
    for c in LAMP_CUTS:
        d = (x - c + 0.001).abs().step(0.0075, 0.0015)
        seam = d if seam is None else seam.max(d)
    col = g.mix((seam * 0.85).max((x + 0.219).step(-0.006, 0.004)), col, '#2c3f08')
    return dict(color=col, rough=0.35, height=grain * 0.0006 - seam * 0.002)


mats.define('lum_lamp', 'glow', lampwork)
cuticle('lum_case', '#2b1c13', '#0d0705', '#4c3422', rough=0.52, punct=(230, 0.30), relief=0.8, soil=0.25, team=True, mottle=0.8, sculpt=soft_case)
cuticle('lum_shield', '#c9a878', '#8a5a34', '#e4cfa0', rough=0.36, punct=(200, 0.22), relief=0.8, soil=0.20, kind='soft', sculpt=rosette)
cuticle('lum_gut', '#231610', '#0b0605', '#49311f', rough=0.46, punct=(170, 0.25), soil=0.25, sculpt=segments(DARK_CUTS, '#0a0504', '#8a6a3c'))
cuticle('lum_tail', '#938a5e', '#5d5632', '#b9b084', rough=0.40, punct=(190, 0.15), soil=0.15, kind='soft', sculpt=segments(LAMP_CUTS, '#4a4424', '#a9a072'), ao=0.0015)
cuticle('lum_leg', '#4a3020', '#1a0d07', '#96703f', rough=0.42, punct=(240, 0.25), soil=0.45, mottle=1.0)
cuticle('lum_plume', '#1d120c', '#0a0504', '#3a2618', rough=0.55, punct=None, soil=0.1)


def plume(m, path, r, mat, reach=0.066, barbs=22, head='head', split=0.30):
    """Feathered antenna pair: a jointed shaft with two dense rows of barbs."""
    n = 24
    p = even(np.asarray(path, float), n + 1)
    k = int(split * n) // 2 * 2
    m.bone_pair('ant_l_a', head, p[0])
    m.bone_pair('ant_l_b', 'ant_l_a', p[k])
    w = np.where(np.arange(n + 1) % 2, 1.10, 0.84) * r * np.linspace(1.25, 0.45, n + 1)
    m.pair(ball(p[0], r * 1.9, mat, 7, 5).bind(head), stalk(p[:k + 1], w[:k + 1], mat, 6).bind('ant_l_a'), stalk(p[k:], w[k:], mat, 6).bind('ant_l_b'))
    T, S, U = frames(p)
    for i in range(barbs):
        u = 0.10 + 0.885 * i / (barbs - 1)
        j = min(int(u * n), n - 1)
        b = p[j] + (p[j + 1] - p[j]) * (u * n - j)
        l = reach * (math.sin(math.pi * min(u * 0.96 + 0.06, 1.0)) ** 0.7 * 0.88 + 0.12)
        for q in (1, -1):
            d = unit(S[j] * q + T[j] * 0.72 + U[j] * 0.10)
            m.pair(spike(b, b + d * l, r * 0.50, mat, 3, T[j] * l * -0.05, 3, 0.45).bind('ant_l_a' if j < k else 'ant_l_b').set(lod=1 if i % 2 else 2, density=0.4))


HEART = v3(0.098, 0, 0.386)


def facets(tris, mat, **kw):
    """Flat-shaded part from loose triangles, each with its own patch of texture."""
    tris = np.asarray(tris, float)
    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    x = unit(b - a)
    y = unit(np.cross(np.cross(b - a, c - a), b - a))
    flat = np.stack([np.zeros((len(tris), 2)), np.stack([((b - a) * x).sum(1), np.zeros(len(tris))], 1), np.stack([((c - a) * x).sum(1), ((c - a) * y).sum(1)], 1)], 1)
    flat = flat - flat.min(1, keepdims=True)
    # Shelves of falling height.
    size, gap = flat.max(1), flat.max() * 0.05
    wide, at, shelf, uv = math.sqrt(((size + gap).prod(1)).sum()) * 1.1, np.zeros(2), 0.0, [None] * len(tris)
    for i in np.argsort(-size[:, 1]):
        if at[0] + size[i, 0] > wide:
            at = np.array([0.0, at[1] + shelf])
            shelf = 0.0
        shelf = max(shelf, size[i, 1] + gap)
        uv[i] = flat[i] + at
        at = at + (size[i, 0] + gap, 0)
    return Part(tris.reshape(-1, 3), [(i * 3, i * 3 + 1, i * 3 + 2) for i in range(len(tris))], uv, mat, smooth=False, **kw)


def amber_heart(c, r, rng):
    """Cloven heart of amber, burst into sharp chunks by the light inside it."""
    def heart(p):                                            # sphere to heart
        x, y, z = p.T
        return np.stack([x * 0.74 * (1 + 0.10 * z), y * (1.02 + 0.10 * z), (z + 0.62 * np.abs(y) - 0.16) * 0.92], 1)
    # An icosahedron divided once.
    q = (1 + 5 ** 0.5) / 2
    v = unit(np.array([(-1, q, 0), (1, q, 0), (-1, -q, 0), (1, -q, 0), (0, -1, q), (0, 1, q), (0, -1, -q), (0, 1, -q), (q, 0, -1), (q, 0, 1), (-q, 0, -1), (-q, 0, 1)], float))
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    ball_ = []
    for i, j, k in f:
        a, b, d = v[i], v[j], v[k]
        ab, bd, da = unit(a + b), unit(b + d), unit(d + a)
        ball_ += [(a, ab, da), (ab, b, bd), (da, bd, d), (ab, bd, da)]
    ball_ = np.array(ball_)
    ball_ = unit(ball_ + 0.10 * np.stack([fbm(ball_.reshape(-1, 3), 1.7, 2, s_).reshape(-1, 3) for s_ in (3, 5, 8)], -1))
    seeds = unit(rng.normal(0, 1, (13, 3)))
    for _ in range(12):                                      # spread them out
        d = seeds[:, None] - seeds[None]
        seeds = unit(seeds + 0.10 * (d / (np.linalg.norm(d, axis=2) ** 3 + 0.05)[..., None]).sum(1))
    of = np.argmax(unit(ball_.mean(1)) @ seeds.T, 1)
    out = []
    for g in np.unique(of):
        t = ball_[of == g]
        edges = {}
        for tri in t:
            for i in range(3):
                e = (tuple(tri[i].round(5)), tuple(tri[(i + 1) % 3].round(5)))
                edges[e] = (tri[i], tri[(i + 1) % 3])
        rim = [p for k, p in edges.items() if (k[1], k[0]) not in edges]
        mid = heart(t.reshape(-1, 3)).mean(0)
        lift = 1.0 + 0.05 * rng.uniform(-1, 1)
        top = lambda p: (mid + (heart(np.atleast_2d(p)) - mid) * 0.90) * lift
        low = lambda p: heart(np.atleast_2d(p)) * 0.60
        tris = [top(tri) for tri in t]
        for a, b in rim:
            a0, b0, a1, b1 = top(a)[0], top(b)[0], low(a)[0], low(b)[0]
            tris += [np.array([a0, a1, b0]), np.array([b0, a1, b1])]
        out.append(np.array(tris))
    amber = facets(np.concatenate(out) * r + c, 'amber', density=0.45)
    core = ball((0, 0, 0), r, 'ember', 14, 10)
    core.co = heart(core.co / r) * r * 0.86 + c
    return [core.set(aux=0.35, density=0.6), amber]


class LuminaryGait(Beetle):
    CHAIN = ('ab1', 'ab2', 'ab3', 'ab4')

    def hoist(self, p, k, wag=0.0):
        """Raise the lantern over the back: -small hangs, 1 points it forward."""
        for b, a in zip(self.CHAIN, (30, 40, 44, 38)):
            p.pitch(b, -a * k).yaw(b, wag * 0.25)

    def part(self, p, k):
        """Open the wing cases, k = 0..1."""
        p.both('case_l', (0, 1, 0), 13 * k).both('case_l', (0, 0, 1), -36 * k).both('case_l', (1, 0, 0), 14 * k)

    def shine(self, p, k):
        """Lantern: 0 dark (drawn in under the pale skin), 1 lit, above that swollen."""
        p.size('lamp', 0.50 + 0.50 * min(k, 1.0) + 0.09 * max(k - 1.0, 0.0))

    def idle(self, p, t):
        super().idle(p, t)
        self.hoist(p, 0.11 + 0.04 * wave(t, 1, 0.1), 4 * wave(t, 1, 0.4))
        self.shine(p, 1.0 + 0.25 * bump(t, 0.05, 0.45) + 0.25 * bump(t, 0.55, 0.95))

    def walk(self, p, t):
        """Unhurried and level, lantern carried high."""
        super().walk(p, t)
        self.hoist(p, 0.17 + 0.02 * wave(t, 2, 0.1), 3 * wave(t, 1, 0.5))
        self.shine(p, 1.1)

    def carry(self, p, t):
        """Four legs walk, the front pair steadies the heart overhead."""
        p.shift(self.tx, z=0.016 + self.bob * wave(t, 2, 0.1)).pitch(self.tx, 5 + 0.8 * wave(t, 2, 0.35)).yaw(self.tx, self.sway * wave(t, 1, 0.05)).roll(self.tx, self.sway * 0.7 * wave(t, 1, 0.3))
        p.pitch(self.hd, 4).shift('heart', z=0.022 + 0.004 * wave(t, 2, 0.3)).yaw('heart', 3 * wave(t, 1))
        self.hoist(p, 0.10 + 0.02 * wave(t, 2, 0.1), 3 * wave(t, 1, 0.5))
        self.shine(p, 1.0)
        self.feel(p, t, 0.6)
        gait(p, t, self.stride, self.lift, self.duty, self.phase, only=('mid_l', 'mid_r', 'hind_l', 'hind_r'))
        self.bear(p, 1.0)

    def bear(self, p, k):
        """Fore feet on the flanks of the heart."""
        R, T, S = p.solve()
        i = self.m.bone_index('heart')
        for s, q in (('l', 1), ('r', -1)):
            toe = R[i] @ (HEART + (0.020, 0.066 * q, -0.020)) + T[i]
            heel = R[i] @ (HEART + (0.036, 0.118 * q, -0.052)) + T[i]
            clasp(p, 'fore_' + s, toe, heel, (0.25, 0.95 * q, -0.15))

    def display(self, p, t):
        """Bows, parts its wing cases and holds the lantern over its back; it
        swells and fades twice while the body rocks from side to side."""
        up = 0.90 + 0.10 * wave(t, 2, -0.15)
        p.shift(self.tx, y=0.020 * wave(t, 1), z=-0.012 + 0.006 * wave(t, 2)).yaw(self.tx, 6 * wave(t, 1, 0.06)).roll(self.tx, 3 * wave(t, 1, 0.0)).pitch(self.tx, -7 + 1.5 * wave(t, 2, 0.1))
        p.pitch('pro', 5).pitch(self.hd, 6 + 2 * wave(t, 2, 0.3))
        self.part(p, 0.93 + 0.07 * wave(t, 2, 0.05))
        self.hoist(p, up, 12 * wave(t, 1, -0.12))
        glow = 0.5 - 0.5 * math.cos(TAU * 2 * t)
        self.shine(p, 1.9 * glow ** 1.3)
        self.feel(p, t, 0.8)
        p.both('ant_l_a', (0, 1, 0), -14)
        p.stand()

    def mend(self, p, t):
        """Leans over the patient and strokes it with both plumes in turn."""
        p.shift(self.tx, x=0.040 + 0.010 * wave(t, 2, 0.1), z=-0.024).pitch(self.tx, -9 + 1.2 * wave(t, 2)).yaw(self.tx, 2.5 * wave(t, 1, 0.1))
        p.pitch('pro', -5).pitch(self.hd, -8 + 4 * wave(t, 2, 0.4)).yaw(self.hd, 5 * wave(t, 1, 0.2))
        for s, q, ph in (('l', 1, 0.0), ('r', -1, 0.5)):
            stroke_ = wave(t, 2, ph)
            p.yaw(f'ant_{s}_a', q * (-18 + 13 * stroke_)).pitch(f'ant_{s}_a', 10 + 8 * wave(t, 2, ph + 0.25))
            p.yaw(f'ant_{s}_b', q * (-14 + 12 * stroke_)).pitch(f'ant_{s}_b', -6 + 9 * wave(t, 2, ph + 0.10))
        self.part(p, 0.12)
        self.hoist(p, 0.30 + 0.05 * wave(t, 2, 0.2), 5 * wave(t, 1, 0.3))
        self.shine(p, 1.0 + 0.6 * (0.5 - 0.5 * math.cos(TAU * 2 * t)))
        pat = bump(t, 0.10, 0.30) + bump(t, 0.60, 0.80)
        p.foot('fore_l', 0.045 * bump(t, 0.05, 0.42), 0, 0.050 * bump(t, 0.05, 0.42) * (1 - 0.6 * pat)).foot('fore_r', 0.045 * bump(t, 0.55, 0.92), 0, 0.050 * bump(t, 0.55, 0.92) * (1 - 0.6 * pat))
        p.stand()

    def perish(self, p, t):
        """The wing cases fall open and the light goes out."""
        k = key(t, (0, 0), (0.45, 0.55), (0.7, 0.30), (1, 0.34))
        self.part(p, k)
        self.hoist(p, -0.22 * key(t, (0, 0), (0.6, 1), (1, 0.8)))
        self.shine(p, key(t, (0, 1.2), (0.30, 1.6), (0.60, 0.5), (0.72, 0.8), (0.92, 0), (1, 0)))
        p.shift('heart', z=-0.04 * key(t, (0, 0), (0.3, 1), (1, 1)))


@asset('luminary', 'units')
def luminary():
    rng = np.random.default_rng(61)
    m = Model('luminary', tris=(13000, 3000, 900))
    m.bone('thorax', 'root', (-0.02, 0, 0.195))
    m.bone('pro', 'thorax', (0.066, 0, 0.215))
    m.bone('head', 'pro', (0.148, 0, 0.196))
    m.bone('ab1', 'thorax', (-0.040, 0, 0.196))
    m.bone('ab2', 'ab1', (-0.100, 0, 0.190))
    m.bone('ab3', 'ab2', (-0.160, 0, 0.186))
    m.bone('ab4', 'ab3', (-0.215, 0, 0.183))
    m.bone('lamp', 'ab4', (-0.290, 0, 0.176))
    m.bone_pair('case_l', 'thorax', (0.070, 0.058, 0.236))
    m.bone('heart', 'pro', HEART)

    wing = elytra([-0.296, -0.288, -0.256, -0.170, -0.06, 0.04, 0.074, 0.086],
                  [0.022, 0.048, 0.083, 0.106, 0.111, 0.107, 0.095, 0.072],
                  [0.201, 0.208, 0.222, 0.240, 0.250, 0.252, 0.246, 0.231],
                  [0.186, 0.186, 0.188, 0.193, 0.198, 0.202, 0.206, 0.208], 'lum_case', 14, 24, crown=2.3, seam=0.004, lip=0.010,
                  split=[0.012, 0.009, 0.004, 0.0015, 0.001, 0.001, 0.001, 0.001])
    m.pair(wing.bind('case_l'))
    m.add(body([-0.055, -0.02, 0.04, 0.085, 0.11], [0.192, 0.190, 0.190, 0.198, 0.206], [0.070, 0.088, 0.090, 0.072, 0.040], [0.022, 0.032, 0.036, 0.030, 0.018],
               [0.040, 0.060, 0.064, 0.048, 0.022], 'lum_gut', 16, 11, power=2.2).bind('thorax').set(density=0.6))
    gut = body([-0.238, -0.234, -0.18, -0.10, -0.03, 0.02, 0.045], [0.183, 0.183, 0.186, 0.191, 0.194, 0.196, 0.198], [0.086, 0.0925, 0.091, 0.089, 0.084, 0.070, 0.04],
               [0.029, 0.0325, 0.030, 0.026, 0.022, 0.018, 0.01], [0.052, 0.0565, 0.056, 0.057, 0.058, 0.050, 0.02], 'lum_gut', 20, 13, power=2.3, sharp=around(DARK_CUTS))
    plates(gut, DARK_CUTS, depth=0.10)
    m.add(chain(gut, 'thorax', [(-0.040, 'ab1'), (-0.100, 'ab2'), (-0.160, 'ab3'), (-0.215, 'ab4')], 0.026))

    def tail(grow, mat):
        q = body([-0.386, -0.377, -0.352, -0.308, -0.262, -0.226, -0.210], [0.173, 0.173, 0.174, 0.177, 0.180, 0.182, 0.183],
                 np.array([0.006, 0.025, 0.053, 0.074, 0.083, 0.079, 0.060]) + grow, np.array([0.004, 0.013, 0.021, 0.026, 0.027, 0.023, 0.015]) + grow,
                 np.array([0.005, 0.020, 0.036, 0.046, 0.050, 0.045, 0.030]) + grow, mat, 20, 12, power=2.25, sharp=around(LAMP_CUTS))
        return plates(q, LAMP_CUTS, depth=0.08)
    # Pale skin with the glowing shell well clear of it, so that decimated
    # levels do not cut through one another.
    m.add(tail(-0.0034, 'lum_tail').bind('ab4').set(density=0.7), tail(0.0026, 'lum_lamp').bind('lamp').set(aux=0.12))
    m.point('light', (-0.300, 0, 0.180), 1.5, 'lamp')

    disc = lambda w, hi, rim: [(0, hi), (w * 0.50, hi - (hi - rim) * 0.14), (w * 0.82, hi - (hi - rim) * 0.58), (w - 0.006, rim + 0.0045), (w, rim), (w - 0.005, rim - 0.0045), (w * 0.72, rim - 0.006), (0, rim - 0.010)]
    xs = np.array([0.052, 0.059, 0.082, 0.112, 0.145, 0.175, 0.198, 0.212, 0.220])
    wide = 0.106 * np.sqrt(np.clip(1 - (np.maximum(xs - 0.070, 0) / 0.155) ** 2.3, 0.0, 1)) * np.array([0.93, 0.98, 1, 1, 1, 1, 1, 1, 1])
    shieldlet = hull(xs, [disc(max(w, 0.02), hi, rim) for w, hi, rim in zip(wide, (0.238, 0.247, 0.255, 0.259, 0.256, 0.248, 0.237, 0.227, 0.219), (0.212, 0.211, 0.210, 0.210, 0.210, 0.211, 0.212, 0.212, 0.212))],
                     'lum_shield', (3, 3, 3, 1, 1, 2, 2), 18, nose=0.15)
    shieldlet.deform(lambda c: c - np.outer(0.0035 * np.exp(-(c[:, 1] / 0.006) ** 2) * (c[:, 2] > 0.224) * smooth((c[:, 0] - 0.06) / 0.02) * smooth((0.19 - c[:, 0]) / 0.04), (0, 0, 1)))
    m.add(shieldlet.bind('pro'))
    m.add(body([0.045, 0.075, 0.105, 0.140, 0.160], [0.190, 0.188, 0.190, 0.194, 0.198], [0.050, 0.060, 0.056, 0.044, 0.026], 0.02, [0.030, 0.044, 0.042, 0.030, 0.014], 'lum_gut', 12, 8).bind('pro').set(density=0.5))

    top = lambda w, hi, lo: [(0, hi), (w * 0.5, hi - 0.002), (w * 0.9, hi - (hi - lo) * 0.22), (w, hi - (hi - lo) * 0.5), (w * 0.66, lo + (hi - lo) * 0.1), (0, lo)]
    m.add(hull([0.134, 0.146, 0.172, 0.200, 0.222, 0.234], [top(0.030, 0.208, 0.176), top(0.042, 0.211, 0.166), top(0.050, 0.212, 0.158), top(0.043, 0.208, 0.158), top(0.030, 0.200, 0.166), top(0.018, 0.192, 0.174)],
               'lum_leg', 9, 12).bind('head'))
    m.pair(ball((0.186, 0.043, 0.184), (0.030, 0.025, 0.029), 'eye_jet', 12, 8, axis='y').bind('head'))
    m.bone_pair('jaw_l', 'head', (0.220, 0.012, 0.168))
    m.pair(spike((0.218, 0.014, 0.168), (0.248, 0.003, 0.160), 0.0055, 'jaw_black', 5, (0.004, 0.008, 0), 4).bind('jaw_l').set(lod=1))
    palps(m, (0.216, 0.016, 0.162), (0.7, 0.5, -0.5), 0.045, 0.0046, 'lum_leg')
    plume(m, [(0.214, 0.026, 0.198), (0.262, 0.062, 0.222), (0.322, 0.130, 0.256), (0.374, 0.212, 0.276), (0.402, 0.302, 0.268)], 0.0052, 'lum_plume')

    st = dict(stride=0.38, duty=0.62, foot=0.074, rise=0.034, slack=1.12)
    kw = dict(rng=rng, tarsus=0.46, claw=1.7, coxa=1.6, blade=0.7, deep=1.3, femur=(0.8, 1.2, 1.25, 0.95, 0.70), tibia=(0.60, 0.62, 0.64, 0.68), hair=('hair_gold', 0.016, 24))
    leg(m, 'fore', *stance((0.112, 0.048, 0.158), (0.232, 0.216, 0.005), **st), 0.0128, 'lum_leg', 'pro', **kw)
    leg(m, 'mid', *stance((0.022, 0.078, 0.148), (0.020, 0.282, 0.005), **st), 0.0128, 'lum_leg', **kw)
    leg(m, 'hind', *stance((-0.040, 0.078, 0.146), (-0.205, 0.250, 0.005), **st), 0.0134, 'lum_leg', **kw)
    n0 = len(m.parts)
    bug.fuzz(m, wing, 130, 0.014, 'hair_gold', rng, lean=(-1.6, 0, 0.1), width=0.055, jitter=0.35, keep=lambda p, n: n[:, 2] > 0.0)
    m.parts.append(m.parts[n0].mirror(lambda b: b.replace('_l', '_r')))
    bug.fuzz(m, shieldlet, 90, 0.013, 'hair_gold', rng, lean=(1.2, 0, 0.0), width=0.055, jitter=0.4, keep=lambda p, n: n[:, 2] > -0.2)

    # The Amber Heart: a glowing core gripped by facets of amber, riding in a
    # cradle of silk spun on to the shield.
    c = HEART
    gem = [q.bind('heart') for q in amber_heart(c, 0.086, rng)]
    # Two families of threads cross on their way up, as in a woven stand.
    strands = []
    for a in range(8):
        for turn in (0.55, -0.55):
            k = a * TAU / 8 + (0.2 if turn > 0 else 0.0)
            lo = v3(0.108 + 0.064 * math.cos(k), 0.080 * math.sin(k), 0.240 - 0.016 * abs(math.sin(k)))
            hi = c + (0.046 * math.cos(k + turn), 0.050 * math.sin(k + turn), -0.050)
            mid = (lo + hi) / 2 * (1, 0.62, 1) + (c[0] * 0.38 - (lo + hi)[0] * 0.19, 0, 0)
            q = tube([lo, mid, hi], [0.0036, 0.0020, 0.0030], 'silk', 4, 6)
            strands.append(q.bind('heart', 'pro', lambda co, lo=lo, hi=hi: smooth((co[:, 2] - lo[2]) / (hi[2] - lo[2]))))
    m.add(*[q.set(variant=64) for q in gem], *[q.set(variant=64, lod=1) for q in strands])

    w = LuminaryGait(m, stride=0.38, lift=0.038, duty=0.62, bob=0.0035, sway=0.9, jaws=10, lunge=0.05, abdomen='-').clips(work=None, attack=None, death=1.6)
    m.clip('sway', 3.0, w.display, 24)
    m.clip('mend', 2.0, w.mend, 24)
    m.clip('carry', 0.8, w.carry, 30)
    return m
