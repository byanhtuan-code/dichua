"""Insect anatomy shared by the unit models, plus stock animation.

Clip contract (docs/ASSETS.md): attack lands its blow at 40% of the clip;
walk covers model.stride tiles per loop; death ends lying still.
"""
import math
import numpy as np
from .geom import (Part, ball, body, curve, hairs, loft, smooth as ease, spike, tube, unit, v3)
from .rig import TRIPOD, bump, gait, key, wave


def legs(m, joints, r, mat, foot_mat=None, body='thorax', names=('fore', 'mid', 'hind'),
         thick=(1, 1, 1), swell=1.35, spurs=None, hair=None, rng=None, segs=8, claws=True, coxa=1.5):
    """Three mirrored pairs. joints[i] = (hip, knee, ankle, toe) for the left
    side; r is femur radius; thick[i] scales each pair. spurs = (mat, length,
    per_tibia). hair = (mat, length, count per leg)."""
    foot_mat = foot_mat or mat
    for name, (h, k, a, e), f in zip(names, joints, thick):
        h, k, a, e = (np.asarray(p, float) for p in (h, k, a, e))
        q = r * f
        m.leg_pair(name, h, k, a, e, body)
        fb, tb, sb = f'{name}_l_f', f'{name}_l_t', f'{name}_l_s'
        cx = ball(h, (q * coxa, q * coxa * 0.8, q * coxa * 1.05), mat, 8, 6).bind(fb, body, lambda c: np.full(len(c), 0.6))
        fem = tube([h, h + (k - h) * 0.35 + (0, 0, q * 0.4), h + (k - h) * 0.75 + (0, 0, q * 0.25), k],
                   [q * 0.8, q * swell, q * 1.05, q * 0.72], mat, segs, 9).bind(fb)
        knee = ball(k, q * 0.7, mat, 8, 6).bind(tb, fb, lambda c: np.full(len(c), 0.5))
        mid = (k + a) / 2 + unit(np.cross(a - k, np.cross(a - k, (0, 0, 1)))) * -q * 0.5
        tib = tube([k, k + (mid - k) * 0.4, mid + (a - mid) * 0.4, a], [q * 0.62, q * 0.7, q * 0.62, q * 0.46], mat, segs, 8).bind(tb)
        # Tarsus: bead segments ending in a pair of claws.
        n = 4
        t = np.linspace(0, 1, n * 3 + 1)
        path = a + (e - a) * t[:, None] + (0, 0, 1) * (np.sin(t * math.pi) * q * 0.35)[:, None]
        rad = np.array([q * (0.42 - 0.16 * x) * (1.0 if i % 3 else 0.72) for i, x in enumerate(t)])
        tar = tube(path, rad, foot_mat, 6, len(t)).bind(sb)
        out = [cx, fem, knee, tib, tar]
        if claws:
            d = unit((e - a) * (1, 1, 0))
            s = v3(-d[1], d[0], 0)
            for w in (1, -1):
                out.append(spike(e, e + d * q * 1.5 + s * w * q * 0.9 - (0, 0, q * 0.1), q * 0.2, foot_mat, 4, (0, 0, q * 0.3), 3).bind(sb))
        if spurs:
            sm, sl, cnt = spurs
            ax = unit(a - k)
            back = unit(np.cross(ax, np.cross((0, 0, 1), ax)))
            for i in range(cnt):
                u = 0.3 + 0.62 * i / max(cnt - 1, 1)
                p = k + (a - k) * u
                w = unit(-back + np.cross(ax, back) * (0.7 if i % 2 else -0.7) + ax * 0.6)
                out.append(spike(p, p + w * sl * f, q * 0.2, sm, 4, rings=3).bind(tb).set(lod=1))
        if hair:
            hm, hl, cnt = hair
            for prt, b, c in ((fem, fb, cnt // 2), (tib, tb, cnt - cnt // 2)):
                P, N, _ = prt.sample(c, rng)
                out.append(hairs(P, N, [b] * len(P), hl, hl * 0.07, hm, rng, lean=unit(a - k) * 0.5))
        m.pair(*out)


def antenna(m, base, elbow, tip, r, mat, head='head', club=1.0, segs=6, beads=9, droop=(0, 0, 0), name='ant', tip_mat=None):
    """Elbowed antenna pair on bones <name>_l_a (scape) and _b (funiculus).
    `elbow` may be None for a simple whip."""
    base, tip = np.asarray(base, float), np.asarray(tip, float)
    m.bone_pair(f'{name}_l_a', head, base)
    start = base
    out = [ball(base, r * 1.7, mat, 8, 6).bind(head)]
    if elbow is not None:
        elbow = np.asarray(elbow, float)
        out.append(tube([base, base + (elbow - base) * 0.5, elbow], [r * 0.8, r, r * 1.12], mat, segs, 6).bind(f'{name}_l_a'))
        start = elbow
    m.bone_pair(f'{name}_l_b', f'{name}_l_a', start)
    t = np.linspace(0, 1, beads * 2 + 1)
    p = start + (tip - start) * t[:, None] + np.asarray(droop, float) * (4 * t * (1 - t))[:, None]
    rad = r * (0.72 + (club - 0.72) * t ** 1.6) * np.where(np.arange(len(t)) % 2, 1.12, 0.84)
    out.append(tube(p, rad, tip_mat or mat, segs, len(t)).bind(f'{name}_l_b'))
    m.pair(*out)


def jaws(m, hinge, length, mat, head='head', width=0.35, curve_in=0.6, teeth=4, thick=0.16, drop=0.0, name='jaw', rings=9, tooth=0.16, gape=0.0):
    """Mandible pair: a curved blade, toothed on the inner edge. `gape` turns
    the rest pose outward in degrees."""
    h = np.asarray(hinge, float)
    m.bone_pair(f'{name}_l', head, h)
    L = length
    s = np.linspace(0, 1, rings)
    cx = h[0] + L * s
    # Bows outward, then sweeps in to meet its partner on the midline.
    cy = h[1] + L * (0.20 * np.sin(s * math.pi * 0.9)) - s ** 2 * h[1] * curve_in
    w = L * width * (1 - 0.72 * s ** 1.3) * np.where(s > 0.97, 0.25, 1)
    z = h[2] - drop * s
    ring = []
    segs = 8
    for i in range(rings):
        a = np.linspace(0, math.tau, segs, endpoint=False)
        ring.append(np.stack([np.full(segs, cx[i]), cy[i] + np.cos(a) * w[i] / 2,
                              z[i] + np.sin(a) * L * thick * (1 - 0.65 * s[i]) / 2], 1))
    ring = [np.repeat(ring[0].mean(0)[None], segs, 0)] + ring + [np.repeat(ring[-1].mean(0)[None] + (L * 0.06, -L * 0.03, 0), segs, 0)]
    out = [loft(np.array(ring), mat).bind(f'{name}_l')]
    for i in range(teeth):
        u = 0.42 + 0.5 * i / max(teeth - 1, 1)
        x, y, ww, zz = (np.interp(u, s, q) for q in (cx, cy, w, z))
        p = v3(x, y - ww * 0.42, zz)
        out.append(spike(p, p + (L * 0.05, -L * tooth, 0), L * 0.055, mat, 5, rings=3).bind(f'{name}_l').set(lod=1))
    if gape:
        for p in out:
            p.turn((0, 0, 1), gape, h)
    m.pair(*out)


def eyes(m, at, r, mat, head='head', segs=14, rings=9, tilt=0):
    e = ball(at, r, mat, segs, rings, axis='y').bind(head)
    if tilt:
        e.turn((1, 0, 0), tilt, at)
    m.pair(e)
    return e


def fuzz(m, part, count, length, mat, rng, lean=(-0.4, 0, 0.1), keep=None, width=0.06, jitter=0.5, segs=1, lod=0):
    P, N, B = part.sample(count, rng, keep)
    if len(P):
        m.add(hairs(P, N, B, length, length * width, mat, rng, lean, jitter, segs, lod=lod))


# ------------------------------------------------------------------ carried goods

def cargo(m, at, size, bone='head'):
    """The four loads (variant bits 0..3) held at `at`. Materials come from
    assets/common.py."""
    x, y, z = at
    s = size
    drop = ball((x + s * 0.2, y, z), (s * 0.62, s * 0.6, s * 0.56), 'load_nectar', 16, 11)
    m.add(drop.bind(bone).set(variant=1))
    for i, (dy, dz, a) in enumerate(((0, 0, 4), (0.16, 0.12, -7), (-0.15, 0.1, 10), (0.02, 0.24, -2))):
        st = tube([(x - s * 0.1, y - s * 1.5, z), (x + s * 0.05, y, z + s * 0.08), (x - s * 0.05, y + s * 1.5, z)],
                  [s * 0.15, s * 0.17, s * 0.13], 'load_fibre', 7, 7)
        st.turn((0, 0, 1), a, (x, y, z)).move(dy * s, 0, dz * s)
        m.add(st.bind(bone).set(variant=2))
    lump = ball((x + s * 0.2, y, z + s * 0.05), (s * 0.66, s * 0.6, s * 0.55), 'load_resin', 14, 10)
    from .geom import fbm
    lump.deform(lambda c: c + unit(c - (x + s * 0.2, y, z)) * (fbm(c, 1.6 / s, 3, 4) * s * 0.22)[:, None])
    m.add(lump.bind(bone).set(variant=4))
    rng = np.random.default_rng(5)
    for i in range(3):
        o = v3(x + s * 0.15, y, z) + rng.normal(0, s * 0.18, 3)
        m.add(crystal(o, s * (0.62 if i == 0 else 0.4), s * 0.3, rng, 'load_grit').bind(bone).set(variant=8))


def crystal(c, length, r, rng, mat, sides=6, axis=None, blunt=0.62, **kw):
    """Hexagonal quartz point, flat shaded."""
    from .geom import frames
    d = unit(rng.normal(0, 1, 3) * (1, 1, 0.6) + (0, 0, 0.3)) if axis is None else unit(axis)
    c = np.asarray(c, float)
    t, S, U = frames(np.array([c - d * length / 2, c, c + d * length / 2]))
    a = np.arange(sides) * math.tau / sides
    rr = r * rng.uniform(0.75, 1.2, sides)
    ring = lambda u, k: c + d * length * u + ((np.cos(a) * rr * k)[:, None] * S[0] + (np.sin(a) * rr * k)[:, None] * U[0])
    tip = np.repeat((c + d * length * 0.5 + S[0] * r * 0.12)[None], sides, 0)
    bot = np.repeat((c - d * length * 0.5)[None], sides, 0)
    return loft(np.array([bot, ring(-0.42, 0.85), ring(blunt - 0.5, 1.0), tip]), mat, smooth=False, **kw)


# ------------------------------------------------------------------ stock clips

class Walker:
    """Default clip set for a six-legged unit. Override pieces by subclassing
    or by adding more clips to the model afterwards.

    height  extra body lift while walking; bob, sway in tiles/degrees
    jaws    degrees the mandibles open in a bite (0 when there are none)
    """

    def __init__(self, m, stride, lift=0.05, duty=0.6, bob=0.006, sway=2.0, jaws=28, thorax='thorax', abdomen='abdomen', head='head', antennae=True, lunge=0.08, scale=1.0, phase=TRIPOD):
        self.m, self.stride, self.lift, self.duty, self.bob, self.sway = m, stride, lift, duty, bob, sway
        self.jaw, self.tx, self.ab, self.hd, self.an, self.lunge = jaws, thorax, abdomen, head, antennae, lunge
        self.scale, self.phase = scale, phase
        self.names = {b[0] for b in m.bones}
        m.stride = stride

    def has(self, b):
        return b in self.names

    def feel(self, p, t, amp=1.0, n=1):
        """Restless antennae."""
        if self.an and self.has('ant_l_a'):
            for s, ph in (('l', 0.0), ('r', 0.37)):
                k = 1 if s == 'l' else -1
                p.yaw(f'ant_{s}_a', k * (6 + 11 * wave(t, n, ph)) * amp)
                p.pitch(f'ant_{s}_a', 9 * wave(t, 2 * n, ph + 0.2) * amp)
                p.yaw(f'ant_{s}_b', k * 14 * wave(t, 2 * n, ph + 0.5) * amp)
                p.pitch(f'ant_{s}_b', 16 * wave(t, n, ph + 0.1) * amp)

    def gape(self, p, deg):
        if self.has('jaw_l'):
            p.both('jaw_l', (0, 0, 1), deg)

    def idle(self, p, t):
        s = self.scale
        p.shift(self.tx, z=0.003 * s * wave(t, 1))
        p.pitch(self.tx, 0.8 * wave(t, 1, 0.1))
        if self.has(self.ab):
            p.pitch(self.ab, 2.0 * wave(t, 2, 0.2)).size(self.ab, 1 + 0.012 * wave(t, 2))
        p.yaw(self.hd, 7 * wave(t, 1, 0.15) * abs(wave(t, 1)) + 3 * wave(t, 2, 0.4))
        p.pitch(self.hd, 3 * wave(t, 1, 0.3))
        self.gape(p, 3 + 3 * wave(t, 2))
        self.feel(p, t)
        p.stand()

    def walk(self, p, t):
        p.shift(self.tx, z=self.bob * wave(t, 2, 0.1), y=self.bob * 0.5 * wave(t, 1))
        p.yaw(self.tx, self.sway * wave(t, 1, 0.05)).roll(self.tx, self.sway * 0.7 * wave(t, 1, 0.3))
        p.pitch(self.tx, 1.0 * wave(t, 2, 0.35))
        if self.has(self.ab):
            p.yaw(self.ab, -self.sway * 1.4 * wave(t, 1, 0.0)).pitch(self.ab, 1.6 * wave(t, 2, 0.6))
        p.yaw(self.hd, -self.sway * wave(t, 1, 0.12)).pitch(self.hd, 1.5 * wave(t, 2, 0.5))
        self.feel(p, t, 0.8, 1)
        gait(p, t, self.stride, self.lift, self.duty, self.phase)
        p.stand()

    def carry(self, p, t):
        self.walk(p, t)
        p.pitch(self.hd, 15)
        self.gape(p, 15)

    def attack(self, p, t):
        """Rear back, lunge, clamp at 0.4, shake, settle."""
        L = self.lunge
        x = key(t, (0, 0), (0.22, -L * 0.8), (0.4, L), (0.62, L * 0.7), (1, 0))
        p.shift(self.tx, x=x, z=key(t, (0, 0), (0.22, L * 0.25), (0.4, -L * 0.1), (1, 0)))
        p.pitch(self.tx, key(t, (0, 0), (0.22, 11), (0.4, -7), (0.7, -3), (1, 0)))
        p.pitch(self.hd, key(t, (0, 0), (0.22, 14), (0.4, -10), (0.7, -4), (1, 0)))
        p.yaw(self.hd, 9 * math.sin(max(0, t - 0.4) * 42) * max(0, 1 - max(0, t - 0.4) / 0.3) if t > 0.4 else 0)
        self.gape(p, key(t, (0, 0), (0.2, self.jaw), (0.34, self.jaw), (0.4, -6), (0.7, -4), (1, 0)))
        if self.has(self.ab):
            p.pitch(self.ab, key(t, (0, 0), (0.25, -10), (0.45, 8), (1, 0)))
        self.feel(p, t, 0.5)
        p.stand()

    def work(self, p, t):
        """Two bites and a tug per loop."""
        L = self.lunge * 0.55
        u = (t * 2) % 1
        p.shift(self.tx, x=key(u, (0, -L), (0.35, L), (0.6, L * 0.6), (1, -L)), z=-L * 0.2)
        p.pitch(self.tx, key(u, (0, 3), (0.35, -7), (1, 3)))
        p.pitch(self.hd, key(u, (0, 8), (0.35, -13), (0.6, -4), (1, 8)))
        p.yaw(self.hd, 8 * wave(t, 1)).roll(self.hd, 7 * wave(t, 1, 0.25))
        self.gape(p, key(u, (0, self.jaw * 0.8), (0.28, self.jaw * 0.9), (0.4, -4), (0.7, 2), (1, self.jaw * 0.8)))
        self.feel(p, t, 0.6, 2)
        p.stand()

    def death(self, p, t, height=None, side=1):
        """Stagger, tip over, legs fold in."""
        h = height if height is not None else float(self.m.bones[self.m.bone_index(self.tx)][2][2])
        a = key(t, (0, 0), (0.12, -8), (0.5, 172), (0.62, 164), (1, 176))
        c = key(t, (0, 0), (0.2, 0.05), (0.75, 1.0), (1, 1.0))
        z = key(t, (0, 0), (0.12, h * 0.15), (0.3, h * 0.55), (0.5, -h * 0.30), (0.6, -h * 0.22), (1, -h * 0.34))
        p.shift(self.tx, z=z, y=-side * key(t, (0, 0), (0.5, h * 0.8), (1, h * 0.9)))
        p.roll(self.tx, a * side)
        if self.has(self.ab):
            p.pitch(self.ab, -key(t, (0, 0), (0.6, 16), (1, 10)))
        p.pitch(self.hd, -key(t, (0, 0), (0.7, 14), (1, 11)))
        self.gape(p, key(t, (0, 0), (0.3, self.jaw * 0.8), (1, self.jaw * 0.35)))
        if self.an and self.has('ant_l_a'):
            p.both('ant_l_a', (0, 1, 0), 20 * c)
            p.both('ant_l_b', (0, 1, 0), 45 * c)
        w = 0.05 * (1 - c) * math.sin(t * 60)
        for i, (leg, (body, q)) in enumerate(self.m.legs.items()):
            hip, knee, ank, toe = q
            fold = v3(hip[0] * 0.75 + toe[0] * 0.18, hip[1] * 0.6 + toe[1] * 0.10, hip[2] - h * (0.75 + 0.12 * (i % 3)))
            at = toe + (fold - toe) * c + (0, 0, w * h * 4)
            p.foot(leg, at=at * (1, 1 if hip[1] >= 0 else -1, 1), local=t > 0.0, curl=55 * c)
        return p

    def clips(self, idle=4.0, attack=0.8, work=1.3, death=1.3, carry=False, walk_fps=None):
        m = self.m
        m.clip('idle', idle, self.idle, 20)
        m.clip('walk', 0.8, self.walk, 30)
        if carry:
            m.clip('carry', 0.8, self.carry, 30)
        if attack:
            m.clip('attack', attack, self.attack, 40, loop=False)
        if work:
            m.clip('work', work, self.work, 30)
        m.clip('death', death, self.death, 30, loop=False)
        return self
