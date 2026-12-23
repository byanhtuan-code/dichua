"""The living and the lying: plants, fallen flowers, resin, stones, the big scenery
of the forest floor, loose litter, and small things that fly."""
import math
import numpy as np
from instar import mats
from instar.geom import Model, Part, ball, curve, fbm, frames, hairs, loft, rot, sheet, smooth, spike, tube, unit, v3, TAU
from instar.props import stick
from instar.registry import asset
from . import common                                            # noqa: F401

Z = v3(0, 0, 1)

# ------------------------------------------------------------------ materials


def grass(name, base, dark, light, tip='#b0985a', foot='#8b8a52', veins=11, dry=0.3, rough=0.46):
    """Blade of grass: parallel veins, a keel, and a tip that dries to straw."""
    def fn(g):
        s, t = g.span()
        off = (s - 0.5).abs()
        n, f = g.noise(2.6, 5, 0.62), g.noise(55, 3, 0.6)
        lane = g.noise(1, 4, 0.62, vec=g.vec(s * 15.0, t * 2.4, 3.0))
        rib = ((s * veins).fract() - 0.5).abs().step(0.26, 0.5)
        keel = off.step(0.05, 0.012)
        col = g.ramp(n * 0.42 + lane * 0.42 + f * 0.16, (0.34, dark), (0.50, base), (0.66, light))
        col = g.mix(rib * 0.13, col, light)
        col = g.mix(keel * 0.45, col, light)
        col = g.mix(t.step(0.17, 0.0) * 0.7, col, foot)
        # Age creeps down from the tip and in from the edges, behind a brown front.
        k = t * 0.95 + off * 0.35 + (lane - 0.5) * 0.9 + (n - 0.5) * 0.5 - 1.26 + dry * 0.9
        old, front = k.step(0.0, 0.05), k.step(-0.06, 0.0) * k.step(0.07, 0.02)
        col = g.mix(old, col, g.ramp(lane, (0.36, '#80602f'), (0.64, tip)))
        col = g.mix(front * 0.75, col, '#5c3a1a')
        rust = (g.cells(16, out='Color') - 0.90).step(0.0, 0.01) * g.cells(16).step(0.22, 0.12)
        col = g.mix(rust * 0.6, col, '#6a4520')
        return dict(color=col, rough=(rough + old * 0.25 + (f - 0.5) * 0.2).sat(), height=rib * 0.0035 + keel * 0.008 + n * 0.006)
    return mats.define(name, 'leaf', fn)


def stem(name, base, dark, light, ribs=9, joints=0, rough=0.5, foot=None, down=0.0, kind='leaf'):
    """Living stalk with fine ribs along it. `down` whitens it with short hairs."""
    def fn(g):
        s, t = g.span()
        n, f = g.noise(6, 4, 0.6), g.noise(80, 3, 0.6)
        rib = ((s * ribs).fract() - 0.5).abs().step(0.2, 0.5)
        lane = g.noise(1, 3, 0.6, vec=g.vec(s * 9.0, t * 5.0, 1.0))
        col = g.ramp(n * 0.4 + lane * 0.35 + rib * 0.18 + 0.02, (0.3, dark), (0.5, base), (0.72, light))
        if foot:
            col = g.mix(t.step(0.45, 0.0) * 0.75, col, foot)
        if down:
            col = g.mix((f - 0.45).step(0.0, 0.12) * down, col, '#dfe0c4')
        return dict(color=col, rough=(rough + (f - 0.5) * 0.25).sat(), height=rib * 0.004 + f * 0.0015)
    return mats.define(name, kind, fn)


def green(name, base, dark, light, vein=None, pairs=7, slant=0.9, rough=0.5, net=34, mark=None, foot=None, blotch=0.25, rim=None, fine=1.0):
    """Broad leaf or petal with a midrib and slanting side veins, in span
    coordinates. `mark` = colour of a clover's pale crescent, `foot` = colour at the
    base, `rim` = colour of the edge."""
    def fn(g):
        s, t = g.span()
        off = (s - 0.5).abs()
        n, f = g.noise(5, 5, 0.6), g.noise(60, 4, 0.62)
        warp = (n - 0.5) * 0.4
        side = (((t * pairs - off * pairs * slant + warp).fract()) - 0.5).abs()
        ve = (side.step(0.085 * fine, 0.02 * fine) * off.step(0.0, 0.06) * 0.7).max(off.step(0.030 * fine, 0.008 * fine))
        cell = g.cells(net, 'DISTANCE_TO_EDGE').step(0.09, 0.0)
        col = g.ramp(n * 0.62 + f * 0.36, (0.3, dark), (0.5, base), (0.7, light))
        if mark:
            m = ((t - 0.50 + off * 0.62 + (n - 0.5) * 0.10).abs()).step(0.10, 0.045) * off.step(0.46, 0.36)
            col = g.mix(m * 0.62, col, mark)
        if foot:
            c, reach = foot
            col = g.mix((t + (f - 0.5) * 0.25).step(reach, reach * 0.35), col, c)
        col = g.mix(ve * 0.6, col, vein or light)
        col = g.mix(cell * 0.16, col, dark)
        bad = (g.noise(7, 5, 0.65, seed=5) + off * 0.35 - 0.86 + blotch * 0.3).step(0.0, 0.07)
        col = g.mix(bad * 0.7, col, '#7a5a26')
        if rim:
            col = g.mix((off - 0.5 + 0.09 + (f - 0.5) * 0.05).step(0.0, 0.05) * 0.8, col, rim)
        return dict(color=col, rough=(rough + (f - 0.5) * 0.22 + bad * 0.2).sat(),
                    height=ve * -0.006 + cell * -0.0012 + n * 0.007 + f * 0.0012)
    return mats.define(name, 'leaf', fn)


def petal(name, base, foot, tip, lines=None, count=15, rough=0.5, reach=0.4, ao=0.25):
    """Petal: colour runs from foot to tip, with nectar guides if `lines` is a colour.
    Give densely packed ones a short `ao` reach, or they bake black."""
    def fn(g):
        s, t = g.span()
        off = (s - 0.5).abs()
        n, f = g.noise(7, 4, 0.6), g.noise(75, 3, 0.6)
        run = g.noise(1, 3, 0.6, vec=g.vec(s * 26.0, t * 2.0, 5.0))
        col = g.ramp((t + (n - 0.5) * 0.3 + (run - 0.5) * 0.25).sat(), (reach * 0.35, foot), (reach, base), (1.0, tip))
        col = g.tint(col, val=0.84 + run * 0.32)
        ridge = ((s * count + (n - 0.5) * 0.7).fract() - 0.5).abs().step(0.22, 0.03)
        if lines:
            fade = (t + off * 0.8).step(0.78, 0.30)
            col = g.mix(ridge * fade * 0.85, col, lines)
        return dict(color=col, rough=(rough + (f - 0.5) * 0.15).sat(), height=run * 0.005 - ridge * 0.0015 + n * 0.004, ao=ao)
    return mats.define(name, 'leaf', fn)


def scaly(name, base, dark, light, rows=9, cols=5, rough=0.6, kind='leaf', tip=None):
    """Overlapping bracts, as on a spikelet, a bud or a cone, in span coordinates."""
    def fn(g):
        s, t = g.span()
        n, f = g.noise(9, 4, 0.6), g.noise(70, 3, 0.6)
        r = t * rows
        row = r.floor()
        x = ((s * cols + (row * 0.5).fract()).fract() - 0.5).abs()
        y = r.fract()
        lip = (y - 0.62 + x * x * 2.2).step(-0.04, 0.10)               # where the bract above begins
        k = y * 0.6 + 0.2 - x * 0.4
        col = g.ramp((k * 0.5 + n * 0.4 + f * 0.12), (0.2, dark), (0.5, base), (0.8, light))
        col = g.mix(lip * 0.65, col, dark)
        if tip:
            col = g.mix(t.step(0.72, 1.0), col, tip)
        return dict(color=col, rough=rough + (f - 0.5) * 0.2, height=(x.inv() * 0.6 + y) * 0.014 * lip.inv() + f * 0.002)
    return mats.define(name, kind, fn)


grass('gr_soft', '#567f22', '#35570f', '#86ab3e')
grass('gr_young', '#6f9c2b', '#48711a', '#a3c654', dry=0.05)
grass('gr_old', '#64782c', '#3f5216', '#929f4c', dry=0.62)
grass('gr_blue', '#4c7443', '#2f5030', '#80a56b', tip='#a4936a', veins=15, dry=0.34, rough=0.42)
grass('gr_blue_old', '#5b7340', '#3b5129', '#8a9c62', tip='#9c855a', veins=15, dry=0.66, rough=0.5)
grass('gr_wide', '#6a8f2c', '#416313', '#9cba50', veins=17, dry=0.22, rough=0.4)
grass('gr_wide_old', '#7f8a35', '#52611c', '#b0b45e', veins=17, dry=0.58)
grass('gr_straw', '#a78c50', '#6d5328', '#cdb67a', tip='#8f7747', foot='#5d4524', dry=0.45, rough=0.62)
stem('st_grass', '#7c9a41', '#55752a', '#a5bd66', foot='#8a7a4a')
stem('st_clover', '#7f9c48', '#587432', '#a9bf70', foot='#8a5f4a', down=0.2)
green('lf_clover', '#4a7a26', '#2f5714', '#6f9c3f', pairs=11, slant=0.7, mark='#93b46c', net=30, blotch=0.0)
green('lf_clover_old', '#6b8a2e', '#46651a', '#93ab4c', pairs=11, slant=0.7, mark='#a5b673', net=30, blotch=0.5)
stem('st_fern', '#8a9a45', '#5c6a26', '#b5bd6c', foot='#5b3d20', ribs=5)
green('lf_fern', '#58862a', '#38611a', '#86ad48', pairs=10, slant=0.55, net=44, blotch=0.1)
green('lf_fern_new', '#86ac3d', '#5e8526', '#b3cf6a', pairs=10, slant=0.55, net=44, blotch=0.0)
mats.hair('hair_fern', '#5b3516', '#b98a4c')
stem('st_dandelion', '#93a35a', '#6f7f3a', '#bcc583', foot='#8e5a4c', ribs=13)
green('lf_dandelion', '#4d7d26', '#305812', '#78a340', vein='#a9b872', pairs=9, slant=0.8, foot=('#8a7a52', 0.16), blotch=0.4)
petal('pt_dandelion', '#e2b600', '#c79200', '#efcf1c', count=5)
scaly('bud_dandelion', '#5f8334', '#38541b', '#8dab58', rows=5, cols=9, tip='#8d8a3a')


def horsetail_stem(g):
    """Ribbed stem; at every joint a pale sheath ends in a ring of dark teeth."""
    s, t = g.span()
    n, f = g.noise(6, 4, 0.6), g.noise(80, 3, 0.6)
    rib = ((s * 12.0).fract() - 0.5).abs()
    j = (t * 12.0).fract()
    col = g.ramp(n * 0.5 + rib * 0.5, (0.28, '#3f6a22'), (0.48, '#5f8f34'), (0.7, '#8fb557'))
    sheath = j.step(0.30, 0.24)
    col = g.mix(sheath * 0.6, col, '#a3ad6b')
    teeth = (j - 0.13 - rib * 0.30).step(0.0, 0.03) * j.step(0.32, 0.29)
    col = g.mix(teeth * 0.9, col, '#2c1d14')
    return dict(color=col, rough=0.55 + (f - 0.5) * 0.2, height=rib * 0.008 + sheath * 0.006 + f * 0.001)


mats.define('st_horsetail', 'leaf', horsetail_stem)
stem('lf_horsetail', '#5d9134', '#3d6c20', '#8fbd55', ribs=3, rough=0.5)
scaly('sp_brome', '#a49a55', '#6f6a30', '#cfc487', rows=6, cols=3, rough=0.55)
scaly('sp_sedge', '#6b4224', '#321a0c', '#a87b45', rows=11, cols=5, rough=0.6)

# ------------------------------------------------------------------ growing things


def way(az):
    """Horizontal direction at an azimuth in degrees."""
    a = math.radians(az)
    return v3(math.cos(a), math.sin(a), 0)


def arch(foot, az, length, lean, droop, power=1.5, n=14, swing=0.0, snap=None, floor=0.03):
    """Path of a blade that leaves the ground `lean` degrees off upright and has
    turned to `droop` by its tip, and the level direction across it. `snap` =
    (share of the length, extra degrees) breaks it there."""
    t = (np.arange(n) + 0.5) / n
    th = lean + (droop - lean) * t ** power
    if snap:
        th = th + (t > snap[0]) * snap[1]
    th, a = np.radians(th), np.radians(az + swing * t)
    d = np.stack([np.sin(th) * np.cos(a), np.sin(th) * np.sin(a), np.cos(th)], 1) * length / n
    p = np.asarray(foot, float) + np.concatenate([np.zeros((1, 3)), np.cumsum(d, 0)])
    low = p[:, 2] < floor
    p[low, 2] = floor * (1 - 0.3 * np.linspace(1, 0, low.sum())) if low.any() else 0
    p[0] = foot
    return p, way(az + 90 + swing / 2)


def slim(part, most=5.0, least=0.42):
    """Give long thin parts fewer texels along than across: fibres run lengthwise,
    and an island as long as the atlas would hold everything else down."""
    a = np.concatenate(part.uv)
    w, h = np.ptp(a, axis=0)
    k = float(np.clip(most * w / max(h, 1e-9), least, 1))
    part.uv = [u * (1, k) for u in part.uv]
    return part


def ribbon(path, half, mat, side, rows=9, cols=2, fold=0.25, twist=0.0, turn=0.0, wave=0.0, waves=4.0, nose=None, rake=None,
           sway=(0.0, 1.0), bow=1.5, twin=None, phase=0.0, **kw):
    """Blade, leaflet or petal along a path, upper face towards the path's inner
    side. `half` = half widths at even stations; `fold` lifts the edges, `twist`
    turns the tip against the foot, `nose(k)` pushes the end out or in across the
    width (k = -1..1, in lengths), `rake` slides the edges back along the path, per
    row. `twin` = a blade whose texture this one borrows."""
    t = np.linspace(0, 1, rows + 1)
    path = np.asarray(path, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    p = curve(s, path, t * s[-1])
    w = np.maximum(curve(np.linspace(0, 1, len(half)), np.asarray(half, float), t), 0)
    T = unit(np.gradient(p, axis=0))
    side = np.asarray(side, float)
    S = unit(side - T * (T @ side)[:, None])
    U = np.cross(T, S)
    a = np.radians(turn + twist * t)[:, None]
    S, U = S * np.cos(a) + U * np.sin(a), U * np.cos(a) - S * np.sin(a)
    k = np.linspace(-1, 1, cols + 1)
    g = p[:, None] - (k * w[:, None])[..., None] * S[:, None]
    up = fold * np.abs(k) ** 1.5 * w[:, None]
    if wave:
        up = up + wave * w[:, None] * k ** 2 * np.sin(TAU * waves * t[:, None] + phase + (k > 0) * 2.2)
    g = g + up[..., None] * U[:, None]
    if nose is not None:
        g = g + (nose(k) * s[-1] * (t ** 5)[:, None])[..., None] * T[:, None]
    if rake is not None:
        g = g - (np.asarray(rake)[:, None] * np.abs(k))[..., None] * T[:, None]
    if w[-1] < 1e-6:
        g[-1] = p[-1]
    q = slim(loft(g, mat, closed=False, **kw))
    ax = sway[0] + (sway[1] - sway[0]) * t ** bow
    q.aux[:] = np.concatenate([np.full(1 if np.ptp(r, axis=0).max() < 1e-7 else cols + 1, x) for r, x in zip(g, ax)])
    if twin is not None:
        q.uid = twin.uid
    return q


def every(p, k):
    """Each k-th point of a path and the last one."""
    return p[np.unique(np.r_[0:len(p):k, len(p) - 1])]


def flex(part, path, a, b, bow=1.5):
    """Wind sway of a stalk: from a at the start of its path to b at the end."""
    path = np.asarray(path, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    i = ((part.co[:, None] - path[None]) ** 2).sum(2).argmin(1)
    part.aux[:] = a + (b - a) * (s[i] / s[-1]) ** bow
    return slim(part)


class Shared:
    """Hands out the first part made under a key, so that later ones wear its texture."""

    def __init__(self):
        self.first = {}

    def __call__(self, key, part):
        part.uid = self.first.setdefault(key, part).uid
        return part


def understudy(path, half, mat, side, key, same, rows=1, sink=0.008, sway=(0, 1), bow=1.5):
    """One to three flat triangles just under a detailed part (lod = 1) with the same
    texture: unseen near by, they keep the outline in the farthest level."""
    q = ribbon(path, half, mat, side, rows, 1, 0, sway=sway, bow=bow)
    return same(key, q.move(0, 0, -sink))


BLADE = np.array([0.62, 0.84, 0.97, 1.0, 0.97, 0.90, 0.78, 0.60, 0.35, 0.0])


def tussock(m, rng, kinds, shoots, leaves, length, half, lean, droop, spread=0.30, rows=9, fold=0.35, broken=0.08, straw=None, twist=30):
    """Shoots of grass on a round foot, each with leaves to either side of its own plane."""
    same = Shared()
    n = 0
    for i in range(shoots):
        u = (i + 0.5) / shoots
        az = i * 137.5 + rng.uniform(-18, 18)
        foot = way(az) * spread * math.sqrt(u)
        plane = az + rng.uniform(-60, 60)
        for j in range(leaves):
            v = j / max(leaves - 1, 1)
            d = way(plane + 180 * (j % 2) + rng.normal(0, 14)) + way(az) * u * 0.9
            out = math.degrees(math.atan2(d[1], d[0]))
            L = length * (1.04 - 0.42 * v - 0.18 * u) * rng.uniform(0.86, 1.12)
            snap = (rng.uniform(0.45, 0.72), rng.uniform(45, 85)) if rng.random() < broken + 0.12 * v else None
            p, side = arch(foot + rng.normal(0, 0.015, 3) * (1, 1, 0), out, L, lean * (0.25 + 0.9 * v + 0.4 * u) + rng.normal(0, 2),
                           droop * (0.72 + 0.55 * v) * rng.uniform(0.8, 1.2), 1.5, swing=rng.normal(0, 12), snap=snap)
            old = straw and j == leaves - 1 and rng.random() < 0.5
            mat = straw if old else kinds[n % len(kinds)]
            w = half * rng.uniform(0.86, 1.14) * (1 - 0.15 * v)
            m.add(same((mat, n % 3), ribbon(p, BLADE * w, mat, side, rows, 2, fold, rng.normal(0, twist), sway=(0, 0.75 + 0.25 * L / length), bow=1.4)))
            n += 1


@asset('stalk_0', 'nature')
def soft_grass():
    """Broad soft grass, fresh green, arching over at the tips."""
    m, rng = Model('stalk_0', tris=(4000, 880, 240), size=512), np.random.default_rng(10)
    tussock(m, rng, ['gr_soft', 'gr_young', 'gr_soft', 'gr_old'], 17, 4, 3.35, 0.094, 9, 104, 0.33, straw='gr_straw')
    return m


@asset('stalk_1', 'nature')
def wide_grass():
    """Fewer, wider blades that spread like a fountain."""
    m, rng = Model('stalk_1', tris=(4000, 880, 240), size=512), np.random.default_rng(21)
    tussock(m, rng, ['gr_wide', 'gr_wide', 'gr_wide_old'], 11, 4, 2.95, 0.150, 13, 128, 0.29, rows=10, fold=0.45, straw='gr_straw', twist=22)
    return m


@asset('stalk_2', 'nature')
def sedge():
    """Stiff blue-green sedge with a few dark flowering spikes."""
    m, rng = Model('stalk_2', tris=(4000, 880, 240), size=512), np.random.default_rng(34)
    tussock(m, rng, ['gr_blue', 'gr_blue', 'gr_blue_old'], 19, 4, 3.1, 0.066, 8, 72, 0.34, rows=8, fold=0.6, broken=0.12, straw='gr_straw', twist=45)
    same = Shared()
    for i, (az, h) in enumerate(((40, 3.3), (165, 2.9), (285, 3.1))):
        p, _ = arch(way(az) * 0.12, az, h, 4, 34, 2.2)
        m.add(same('culm', flex(tube(every(p, 2), [0.034, 0.026, 0.018], 'st_grass', 3, 7), p, 0, 0.8)))
        up = unit(p[-1] - p[-2])
        for k, (s, r) in enumerate(((0.0, 0.055), (0.30, 0.075), (0.52, 0.07))):
            at = p[-1] - up * s
            d = unit(up + way(az + 90 + k * 170) * (0.0 if k == 0 else 0.55))
            q = ball((0, 0, 0), (r, r, 0.20 if k == 0 else 0.17), 'sp_sedge', 7, 5)
            a = np.cross(Z, d)
            q = q.move(0, 0, 0.15).turn(a if np.linalg.norm(a) > 1e-6 else (1, 0, 0), math.degrees(math.acos(d[2]))).move(at)
            m.add(same('spike', q).set(aux=0.8))
    return m


def leaflet(at, d, size, mat, twist=0.0, fold=0.2, sway=(0.6, 0.85), rise=0.10, cols=6, rows=6, twin=None):
    """Notched clover leaflet pointing along d."""
    at, d = np.asarray(at, float), unit(d)
    p = [at + d * size * x + Z * size * rise * z for x, z in ((0, 0), (0.3, 0.9), (0.65, 1.0), (1.0, 0.25))]
    lobe = lambda k: np.interp(np.abs(k), [0, 0.34, 0.67, 1], [-0.15, -0.025, 0.0, -0.085])
    return ribbon(p, np.array([0.03, 0.21, 0.37, 0.465, 0.485, 0.42, 0.27]) * size, mat, np.cross(Z, d), rows, cols, fold, turn=twist,
                  nose=lobe, sway=sway, bow=1.0, twin=twin)


def clover(m, rng, leaves, size, r=0.026, spread=0.28, same=None, sway=0.62):
    """leaves = (azimuth, height, lean) of each petiole."""
    same = same or Shared()
    for i, (az, h, lean) in enumerate(leaves):
        foot = way(az + rng.uniform(-30, 30)) * spread * rng.uniform(0.2, 1.0)
        p, _ = arch(foot, az, h * 1.04, lean, lean * 0.4 + 6, 1.0, swing=rng.normal(0, 25))
        m.add(same(('petiole', i % 2), flex(tube(every(p, 2), [r * 1.35, r, r * 0.8], 'st_clover', 5, 6), p, 0, sway)))
        turn, tilt, face = rng.uniform(0, 120), rng.uniform(4, 24), way(az + rng.uniform(-50, 50))
        s = size * rng.uniform(0.85, 1.12)
        for k in range(3):
            q = leaflet(p[-1], way(turn + k * 120 + rng.normal(0, 4)), s, 'lf_clover' if i % 4 else 'lf_clover_old', rng.normal(0, 6), sway=(sway, sway + 0.22))
            m.add(same(('leaflet', i % 4 == 0, k), q.turn(np.cross(Z, face), tilt, p[-1])))


@asset('stalk_3', 'nature')
def tall_clover():
    m, rng = Model('stalk_3', tris=(3600, 880, 240), size=512), np.random.default_rng(45)
    clover(m, rng, [(i * 137.5, 2.42 - 1.35 * (i / 13) ** 1.2 + rng.normal(0, 0.08), 4 + 26 * (i / 13)) for i in range(12)], 0.82)
    return m


def coil(foot, az, height, r0, r1, turns, lean=4, n=16, per=17):
    """Path of a fern crozier: up, then round and round; the coil starts at index n."""
    out = way(az)
    p, th = [np.asarray(foot, float)], math.radians(lean)
    for i in range(n):
        th += math.radians(2.0 * math.sin(i * 0.5))
        p.append(p[-1] + (out * math.sin(th) + Z * math.cos(th)) * height / n)
    m = int(turns * per)
    for i in range(m):
        r = r0 + (r1 - r0) * (i / m) ** 0.8
        th += TAU / per
        p.append(p[-1] + (out * math.sin(th) + Z * math.cos(th)) * r * TAU / per)
    return np.array(p)


def crozier(m, same, rng, foot, az, height, r0, turns, r, scales=140):
    n = 16
    p = coil(foot, az, height, r0, r0 * 0.24, turns, n=n)
    side = way(az + 90)
    k = len(p)
    w = np.interp(np.arange(k), [0, n, k - 1], [r * 1.25, r, r * 0.42])
    i = np.unique(np.r_[0:n:4, n:k:2, k - 1])
    t = tube(p[i], w[i], 'st_fern', 6, 4 + (k - n) // 2 + 6)
    top = 0.75
    m.add(same('stipe', flex(t, p, 0, top)))
    ax = lambda i: top * min(1, (i / (n + 8)) ** 1.5)
    # Rolled pinnae sit in two rows on the inner side of the coil.
    mid = p[n:].mean(0)
    for i in range(n - 6, k - 4):
        q = r0 * np.interp(i, [n - 6, n, k], [0.10, 0.25, 0.13])
        inner = unit(mid - p[i]) if i > n else way(az)
        along = unit(p[i + 1] - p[i])
        for sd in (-1, 1):
            if i < n and (i + (sd > 0)) % 2:
                continue
            b = ball((0, 0, 0), (1, 1, 1), 'lf_fern_new', 4 if i > n + 12 else 5, 3)
            c, b.uv = b.co, [u * q for u in b.uv]
            # Its long axis points to the middle of the coil.
            b.co = p[i] + side * sd * (w[i] * 0.8 + q * 0.12) + inner * q * 0.62 + (c[:, 2:] * inner * q + c[:, 1:2] * side * q * 0.48 + c[:, :1] * along * q * 0.44)
            m.add(same(('bud', i % 3), b.set(aux=ax(i), lod=1 if i % 2 else 0)))
    # A web across the coil shows between them and stands in for them far away.
    a = np.linspace(0, TAU, 9, endpoint=False)
    out = way(az)
    disc = [mid + (np.cos(a)[:, None] * out + np.sin(a)[:, None] * Z) * r0 * k for k in (0.86, 0.0)]
    m.add(same('web', loft(np.array(disc), 'lf_fern_new').set(aux=ax(k // 2))))
    P, N, B = t.sample(scales, rng, keep=lambda c, nn: rng.random(len(c)) < np.interp(c[:, 2], [0, height], [1.0, 0.45]))
    h = hairs(P, N, B, 0.13, 0.022, 'hair_fern', rng, lean=(0, 0, 0.5), jitter=0.6, lod=1, density=0.4)
    i = ((h.co[:, None] - p[None]) ** 2).sum(2).argmin(1)
    h.aux[:] = [ax(x) for x in i]
    m.add(h)


def pinnae(m, same, rng, path, pairs, reach, half, mat, a=0.0, b=0.9, start=0.22, rows=6, tag=''):
    """An unrolled frond: rachis with toothed pinnae to either side."""
    path = np.asarray(path, float)
    m.add(same('rachis' + tag, flex(tube(every(path, 2), [0.042, 0.03, 0.012], 'st_fern', 4, 8), path, a, b)))
    t = np.linspace(0, 1, len(path))
    T = unit(np.gradient(path, axis=0))
    out = unit(v3(*(path[-1] - path[0])[:2], 0))
    side = np.cross(Z, out)
    tooth = np.where(np.arange(rows + 1) % 2, 1.0, 0.55)
    prof = curve([0, 0.18, 0.6, 0.9, 1], [0.55, 1.0, 0.86, 0.5, 0], np.linspace(0, 1, rows + 1)) * tooth
    prof[-1] = 0
    for i in range(pairs):
        v = start + (1 - start) * (i + 0.3) / pairs
        at = np.array([np.interp(v, t, path[:, c]) for c in range(3)])
        T_ = unit(np.array([np.interp(v, t, T[:, c]) for c in range(3)]))
        L = reach * math.sin(math.pi * min(1, 0.22 + 0.80 * (i + 0.5) / pairs)) ** 0.9 * rng.uniform(0.9, 1.08)
        ax = a + (b - a) * v ** 1.5
        for sd in (-1, 1):
            d = unit(side * sd + T_ * (0.32 + 0.5 * v))
            up = np.cross(T_, side)
            p = [at + d * L * x + up * L * z for x, z in ((0, 0), (0.4, 0.06), (0.75, 0.0), (1.0, -0.14))]
            m.add(same(('pinna' + tag, i % 3), ribbon(p, prof * half * (0.55 + 0.45 * L / reach), mat, np.cross(up, d), rows, 2, 0.25,
                                                     rake=(1 - tooth) * -0.14 * half, sway=(ax, min(1, ax + 0.2)), bow=1.0, lod=1)))
            m.add(understudy(p, np.array([0.5, 0.8, 0.0]) * half * (0.55 + 0.45 * L / reach), mat, np.cross(up, d), ('pinna' + tag, i % 3), same, 2, 0.010, (ax, min(1, ax + 0.2)), 1.0))


@asset('stalk_4', 'nature')
def fern():
    """Fiddleheads in every stage of unrolling, with two young fronds spread."""
    m, rng = Model('stalk_4', tris=(4000, 880, 240), size=512), np.random.default_rng(52)
    same = Shared()
    crozier(m, same, rng, (0.02, 0.05, 0), 20, 2.05, 0.36, 2.1, 0.055, 130)
    crozier(m, same, rng, (-0.20, -0.10, 0), 215, 1.25, 0.26, 1.7, 0.046, 70)
    for az, L, d in ((118, 2.75, 96), (292, 2.9, 88), (352, 2.1, 104)):
        p, _ = arch(way(az) * 0.16, az, L, 8, d, 1.5, 20)
        pinnae(m, same, rng, p, 13, 0.72, 0.092, 'lf_fern')
    return m


@asset('stalk_5', 'nature')
def horsetail():
    """Jointed stems with whorls of thin branches: a fir tree without needles."""
    m, rng = Model('stalk_5', tris=(4000, 880, 240), size=512), np.random.default_rng(63)
    same = Shared()
    for az, off, H, joints, per, reach in ((30, 0.05, 3.3, 12, 13, 0.98), (200, 0.27, 2.2, 8, 10, 0.70)):
        p, _ = arch(way(az) * off, az, H, 3, 13, 1.5, 24)
        n = 12
        r = lambda t: 0.060 * (H / 3.3) ** 0.5 * (1 - 0.72 * t)
        ts = np.sort(np.concatenate([np.arange(n + 1) / n, np.clip((np.arange(n) + 0.30) / n, 0, 1), (np.arange(n) + 0.33) / n]))
        q = np.stack([np.interp(ts, np.linspace(0, 1, len(p)), p[:, c]) for c in range(3)], 1)
        w = np.array([r(t) * (1.32 if 0.005 < (t * n) % 1 < 0.31 else 1.0) for t in ts])
        _, S, U = frames(q)
        a = np.linspace(0, TAU, 7, endpoint=False)
        rings = [c + x * (np.cos(a)[:, None] * s + np.sin(a)[:, None] * u) for c, x, s, u in zip(q, w, S, U)]
        rings.append(np.repeat(q[-1:] + (0, 0, 0.03), 7, 0))
        m.add(same('stem', flex(loft(np.array(rings), 'st_horsetail'), p, 0, 0.85)))
        for j in range(1, joints):
            t = (j + 0.30) / n * (n / joints) if joints < n else (j + 0.30) / n
            t = (round(t * n - 0.30) + 0.30) / n
            if t > 0.96:
                break
            at = np.array([np.interp(t, np.linspace(0, 1, len(p)), p[:, c]) for c in range(3)])
            L = reach * np.interp(t, [0.05, 0.22, 0.6, 1.0], [0.45, 1.0, 0.72, 0.12])
            ax = 0.85 * t ** 1.5
            for k in range(per):
                b, side = arch(at, k * 360 / per + j * 13 + rng.normal(0, 5), L * rng.uniform(0.85, 1.1), 52 + rng.normal(0, 4), 100 - 40 * t + rng.normal(0, 8), 1.2, 6, floor=0.02)
                b = b + way(k * 360 / per + j * 13) * r(t)
                m.add(same(('twig', k % 2), ribbon(b, [0.016, 0.016, 0.013, 0.0], 'lf_horsetail', side, 3, 2, 1.0, sway=(ax, min(1, ax + 0.15)), bow=1.0, lod=1)))
                m.add(understudy(b, [0.017, 0.0], 'lf_horsetail', side, ('twig', k % 2), same, 1, 0.004, (ax, min(1, ax + 0.15)), 1.0))
    return m


def spikelet(at, d, size, same, sway, awns=3, mat='sp_brome'):
    """Flattened ear with bristles, hanging from `at` along d."""
    d = unit(d)
    q = loft([np.stack([np.cos(a) * w * 0.55, np.sin(a) * w, np.full(6, z)], 1) for z, w in
              ((0, 0), (0.12, 0.13), (0.42, 0.20), (0.75, 0.13), (1.0, 0.0)) for a in [np.linspace(0, TAU, 6, endpoint=False)]], mat)
    ax = np.cross(Z, d)
    turn = lambda x: x.scale(size).turn(ax if np.linalg.norm(ax) > 1e-6 else (1, 0, 0), math.degrees(math.acos(np.clip(d[2], -1, 1)))).move(at)
    out = [same('ear', turn(q).set(aux=sway, lod=1))]
    g = np.array([[(0, 0, 0)] * 2, [(0.0, -0.17, 0.45), (0.0, 0.17, 0.45)], [(0, 0, 1.0)] * 2], float)
    out.append(same('ear', turn(loft(g, mat, closed=False)).set(aux=sway)))              # a flat one inside, for the distance
    if awns:
        co, f, uv = [], [], []
        for i in range(awns):
            z, y = 0.45 + 0.22 * i, 0.12 * (1 if i % 2 else -1) * (1 - 0.3 * i)
            k = len(co)
            co += [(0, y - 0.018, z), (0, y + 0.018, z), (0, y * 2.6, z + 0.75)]
            f.append((k, k + 1, k + 2))
            uv.append(((0, 0), (0.036, 0), (0.018, 0.7)))
        out.append(same('awn', turn(Part(co, f, uv, 'gr_straw', density=0.3, lod=1)).set(aux=sway)))
    return out


@asset('stalk_6', 'nature')
def seeding_grass():
    """Tall culms with nodding heads of ripening seed over a tuft of leaves."""
    m, rng = Model('stalk_6', tris=(4000, 880, 240), size=512), np.random.default_rng(77)
    tussock(m, rng, ['gr_soft', 'gr_old', 'gr_young'], 11, 3, 2.3, 0.088, 13, 104, 0.27, rows=8, straw='gr_straw')
    same = Shared()
    for az, h, d, n in ((25, 3.75, 118, 15), (150, 3.3, 96, 12), (265, 3.0, 122, 11)):
        p, _ = arch(way(az) * 0.13, az, h, 5, d, 3.4, 26)
        m.add(same('culm', flex(tube(every(p, 3), [0.034, 0.030, 0.022, 0.010], 'st_grass', 5, 12), p, 0, 0.85)))
        # A leaf half way up, wrapped round the culm at its foot.
        i = 9
        q, side = arch(p[i], az + 70, 1.3, 22, 112, 1.3)
        m.add(same('flag', ribbon(q, BLADE * 0.10, 'gr_young', side, 8, 2, 0.4, 25, sway=(0.85 * (i / 26) ** 1.5, 0.8))))
        for k in range(n):
            t = 0.70 + 0.30 * (k + 0.5) / n
            at = np.array([np.interp(t, np.linspace(0, 1, len(p)), p[:, c]) for c in range(3)])
            ax = 0.85 * t ** 1.5
            L = 0.46 * (1.15 - 0.9 * (t - 0.7) / 0.3) * rng.uniform(0.8, 1.2)
            b, _ = arch(at, az + 90 + 180 * (k % 2) + rng.normal(0, 38), L, 62, 150, 1.1, 5)
            m.add(same('branch', flex(tube(b[[0, 1, 3, 5]], [0.009, 0.007], 'st_grass', 3, 6, close=False, lod=1), b, ax, ax + 0.1)))
            m.add(spikelet(b[-1], b[-1] - b[-2] + (0, 0, -0.10), 0.40 * rng.uniform(0.85, 1.15), same, ax + 0.1))
    return m


def runcinate(rng, L, half, teeth=5):
    """Half widths and backward rake of a dandelion leaf, one value per row."""
    w, r = [0.16, 0.14], [0.0, 0.0]
    for i in range(teeth):
        k = 0.45 + 0.55 * (i + 1) / teeth
        w += [k * rng.uniform(0.9, 1.1), 0.34 + 0.16 * i / teeth]
        r += [0.055 * L, 0.0]
    w += [0.86, 0.60, 0.0]
    r += [0.0, 0.0, 0.0]
    return np.array(w) * half, np.array(r)


@asset('stalk_7', 'nature')
def dandelion():
    """Rosette of toothed leaves; one tall stem in flower, one still in bud."""
    m, rng = Model('stalk_7', tris=(3600, 880, 240), size=512), np.random.default_rng(88)
    same = Shared()
    for i in range(15):
        u = i / 14
        L = 1.95 - 0.8 * u + rng.normal(0, 0.08)
        w, r = runcinate(rng, L, 0.25)
        p, side = arch(way(i * 137.5) * 0.07, i * 137.5 + rng.normal(0, 8), L, 12 + 36 * u, 82 + 26 * u, 1.2, floor=0.05)
        m.add(same(('leaf', i % 3), ribbon(p, w, 'lf_dandelion', side, len(w) - 1, 2, 0.22, rng.normal(0, 14), rake=r, wave=0.2, waves=2.5, phase=i, sway=(0, 0.55))))
    for az, h, bloom, r in ((60, 2.55, 1.0, 0.050), (230, 1.75, 0.3, 0.044), (320, 1.05, 0.0, 0.040)):
        p, _ = arch(way(az) * 0.05, az, h, 5, 16, 1.4, 20)
        m.add(same('stem', flex(tube(every(p, 3), [r * 1.1, r, r * 0.85], 'st_dandelion', 7, 8), p, 0, 0.75)))
        head(m, same, rng, p[-1], unit(p[-1] - p[-2]), bloom, 0.75, 0.88)
    return m


def head(m, same, rng, at, up, bloom, sway, size=1.0):
    """Dandelion head: cup of green bracts, and as many rays as `bloom` (0..1) allows."""
    parts = []
    r = 0.12 * size
    cup = loft([np.stack([np.cos(a) * w * r, np.sin(a) * w * r, np.full(9, z * r)], 1) for z, w in
                ((-0.1, 0.0), (0.0, 0.62), (0.7, 1.05), (1.7, 0.92 if bloom else 0.75), (2.3, 0.62 if bloom else 0.40), (2.5, 0.0))
                for a in [np.linspace(0, TAU, 9, endpoint=False)]], 'bud_dandelion')
    parts.append(same(('cup', bloom > 0), cup))
    for i in range(9):
        p, side = arch(way(i * 40 + 11) * r * 0.75, i * 40 + 11, 0.17 * size, 60, 172, 0.8, 6, floor=-1)
        parts.append(same('bract', ribbon(p, [0.03 * size, 0.026 * size, 0.0], 'lf_dandelion', side, 3, 1, 0, lod=1)))
    if bloom:
        a = np.linspace(0, TAU, 8, endpoint=False)                       # a plain yellow cushion under the rays
        k = 0.24 * size * (0.35 + 0.65 * bloom)
        g = [np.stack([np.cos(a) * w * k, np.sin(a) * w * k, np.full(8, r * 1.9 + z * size)], 1) for w, z in ((1.0, 0.035), (0.0, 0.055 + 0.09 * (1 - bloom)))]
        parts.append(same('cushion', loft(np.array(g), 'pt_dandelion')))
        for ring, (n, L, lean) in enumerate(((17, 0.34, 78), (14, 0.29, 58), (11, 0.22, 36), (7, 0.15, 14))):
            for i in range(n):
                a = i * 360 / n + ring * 17 + rng.normal(0, 4)
                k = lean * (0.3 + 0.7 * bloom) + rng.normal(0, 5)
                p, side = arch(way(a) * r * (0.62 - 0.16 * ring) + Z * r * 1.9, a, L * size * (0.6 + 0.4 * bloom), k * 0.7, k + 16, 1, 5, floor=-1)
                parts.append(same(('ray', ring % 2), ribbon(p, np.array([0.022, 0.034, 0.032, 0.024]) * size, 'pt_dandelion', side, 3, 1, 0, lod=1)))
    ax = np.cross(Z, up)
    for q in parts:
        q.turn(ax if np.linalg.norm(ax) > 1e-6 else (1, 0, 0), math.degrees(math.acos(np.clip(up[2], -1, 1)))).move(at).set(aux=sway)
    m.add(parts)


stem('st_cut', '#8a9050', '#5d6530', '#b3b478', foot='#6b5130', ribs=7)
mats.bark('cut_face', '#cdc48a', '#8a7440', '#ebe5b8', scale=5.0, rough=0.8)


@asset('stalk_stump', 'nature')
def stump():
    """What the shears leave: a ring of bitten stubs and a few shreds."""
    m, rng = Model('stalk_stump', tris=(900, 320, 110), size=256), np.random.default_rng(95)
    same = Shared()
    n = 9
    a = np.linspace(0, TAU, n, endpoint=False)
    for i in range(11):
        u = (i + 0.5) / 11
        at = way(i * 137.5 + rng.uniform(-15, 15)) * 0.34 * math.sqrt(u)
        r, h = rng.uniform(0.045, 0.085), rng.uniform(0.13, 0.25) * (1 - 0.3 * u)
        lean = way(rng.uniform(0, 360)) * rng.uniform(0, 0.05) + unit(at) * 0.05 * u
        # Folded leaves: flat ovals, torn at the top.
        oval, turn = rng.uniform(0.45, 1.0), rng.uniform(0, TAU)
        c = np.stack([np.cos(a), np.sin(a) * oval, 0 * a], 1) @ rot(Z, math.degrees(turn)).T
        jag = rng.normal(0, 0.022, n) + 0.035 * np.cos(a - rng.uniform(0, TAU))
        top = c * r * 0.92 + lean + Z * h + jag[:, None] * Z
        wall = [c * r * 1.15 - Z * 0.03, c * r + lean * 0.4 + Z * h * 0.45, top]
        m.add(same(('stub', i % 3), loft(np.array(wall) + at, 'st_cut')))
        mid = top.mean(0) - Z * 0.02
        m.add(same(('face', i % 2), loft(np.array([top, top * 0.5 + mid * 0.5 - Z * 0.015, np.repeat(mid[None], n, 0)]) + at, 'cut_face')))
    for i in range(7):
        az = i * 51 + rng.uniform(-15, 15)
        p, side = arch(way(az) * rng.uniform(0.1, 0.35), az + rng.uniform(-50, 50), rng.uniform(0.3, 0.62), 66, 104, 1.0, 8, swing=rng.normal(0, 40), floor=0.015)
        m.add(same(('shred', i % 3), ribbon(p, np.array([0.7, 1, 0.95, 0.8, 0.45]) * 0.055, ['gr_soft', 'gr_old', 'gr_straw'][i % 3], side, 5, 2, 0.4, rng.normal(0, 60), sway=(0, 0))))
    return m


# ------------------------------------------------------------------ fallen flowers


def tilt(parts, axis, deg, about=(0, 0, 0)):
    for q in parts:
        q.turn(axis, deg, about)
    return parts


def settle(parts, sink=0.0, skip=()):
    """Set a group down so that its lowest point is `sink` below the ground."""
    low = min(q.co[:, 2].min() for q in parts if q.mat not in skip)
    for q in parts:
        q.move(0, 0, -low - sink)
    return parts


def floret(az, L, half, mat, lift, droop, r0=0.0, z0=0.0, rows=5, cols=4, fold=0.12, blunt=0.16, power=1.2, sway=0.10, swing=0.0, **kw):
    """Petal growing outwards from a flower that faces up. `lift` and `droop` =
    slope at foot and tip in degrees above the horizontal, `blunt` rounds the end."""
    p, side = arch(way(az) * r0 + Z * z0, az, L, 90 - lift, 90 - droop, power, 8, swing=swing, floor=-9)
    nose = (lambda k: -blunt * np.abs(k) ** 2) if blunt else None
    return ribbon(p, half, mat, side, rows, cols, fold, nose=nose, sway=(0, sway), bow=1.0, **kw)


def bead(at, r, mat, same, up=Z, squash=0.86, segs=10, rings=7):
    """Clinging drop; the lower part is sunk into what it sits on."""
    q = ball((0, 0, 0), (1, 1, squash), mat, segs, rings)
    up = unit(up)
    ax = np.cross(Z, up)
    if np.linalg.norm(ax) > 1e-6:
        q.turn(ax, math.degrees(math.acos(np.clip(up[2], -1, 1))))
    q.uv = [u * r for u in q.uv]
    return same((mat, 'bead'), q.scale(r).move(np.asarray(at, float) + up * r * squash * 0.62))


def beads(m, same, on, rng, sizes, keep, mat='nectar'):
    """Scatter drops over parts, wherever keep(points, normals) allows."""
    P, N = [], []
    for q in on:
        a, b, _ = q.sample(60, rng)
        P.append(a)
        N.append(b)
    P, N = np.concatenate(P), np.concatenate(N)
    N = np.where(N[:, 2:] < 0, -N, N)
    ok = keep(P, N)
    P, N = P[ok], N[ok]
    done = []
    for r in sorted(sizes, reverse=True):
        for i in rng.permutation(len(P)):
            if all(np.linalg.norm(P[i] - c) > (r + d) * 1.08 for c, d in done):
                done.append((P[i], r))
                m.add(bead(P[i], r, mat, same, unit(N[i] + Z * 0.6)))
                break


mats.resin('nectar', '#eda51e', '#9a5206', '#ffdc72', rough=0.05, bubbles=0.15)
petal('pt_violet', '#5a26a6', '#e8e0f2', '#7441c2', lines='#2c0f5a', count=13, reach=0.34)
petal('pt_violet_top', '#4b1d94', '#9a80c8', '#6535b4', lines='#2c0f5a', count=11, reach=0.25)
petal('pt_daisy', '#efece2', '#cfd3a6', '#f1dfe4', count=5, reach=0.25, rough=0.55)
petal('pt_buttercup', '#e9b200', '#a87200', '#f2c60a', lines='#c58a05', count=17, reach=0.30, rough=0.2)
petal('pt_clover', '#d982b2', '#f1e6e2', '#c2417f', count=4, reach=0.55, ao=0.015)
petal('pt_clover_core', '#8f4a72', '#7a5a50', '#a85a88', count=9)
petal('pt_clover_old', '#a07a52', '#c8b48c', '#7d5634', count=4, reach=0.5, rough=0.7, ao=0.06)
green('lf_violet', '#3f7326', '#264d12', '#689a40', vein='#8db268', pairs=6, slant=0.9, net=26, blotch=0.15)
green('lf_sepal', '#648a36', '#3f5f1c', '#93b25c', pairs=4, slant=0.4)
mats.plain('pollen', 'fungus', '#e89a10', rough=0.75, vary=0.5, scale=60, bump=0.01, dark='#a85c06')
mats.plain('filament', 'leaf', '#d9c95a', rough=0.5, vary=0.3, scale=40)


def disc(name, base, dark, light, a=13, b=21, rows=9.0):
    """Packed florets of a flower's eye: two families of spirals crossing."""
    def fn(g):
        s, t = g.span()
        n, f = g.noise(20, 3, 0.6), g.noise(120, 3, 0.6)
        u = (s * a + t * rows * 0.62).fract() - 0.5
        v = (s * b - t * rows).fract() - 0.5
        d = (u * u + v * v)
        k = d.step(0.26, 0.02)
        col = g.ramp(k * 0.75 + n * 0.3 - 0.05, (0.15, dark), (0.5, base), (0.85, light))
        col = g.mix(t.step(0.72, 0.95) * 0.5, col, '#9a9a30')
        return dict(color=col, rough=0.7 + (f - 0.5) * 0.2, height=k * 0.016 + f * 0.002)
    return mats.define(name, 'fungus', fn)


disc('eye_daisy', '#e2a410', '#8f5a06', '#f8cf3e')


def dome(r, h, mat, segs=20, rings=6, z=0.0, under=0.35):
    """Low cushion facing up, closed underneath."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    prof = [(0.0, -under * h), (0.75, -under * h * 0.8), (1.0, 0.0)] + [(math.cos(x), math.sin(x)) for x in np.linspace(0, math.pi / 2, rings + 1)[1:]]
    return loft(np.array([np.stack([np.cos(a) * w * r, np.sin(a) * w * r, np.full(segs, z + (y * h if y > 0 else y))], 1) for w, y in prof]), mat)


@asset('blossom_0', 'nature')
def violet():
    """Sweet violet on one of its own leaves."""
    m, rng = Model('blossom_0', tris=(2600, 800, 220), size=512), np.random.default_rng(101)
    same = Shared()
    f = []
    W = np.array([0.22, 0.55, 0.86, 1.0, 0.98, 0.80, 0.56])
    for az, L, half, mat, lift, droop in ((62, 0.45, 0.17, 'pt_violet_top', 62, 8), (118, 0.44, 0.17, 'pt_violet_top', 58, 0),
                                          (188, 0.42, 0.165, 'pt_violet', 24, -14), (-8, 0.42, 0.165, 'pt_violet', 28, -10),
                                          (270, 0.50, 0.215, 'pt_violet', 14, -22)):
        f.append(floret(az, L, W * half, mat, lift, droop, 0.035, 0.0, 6, 6, 0.16, 0.20, wave=0.10, waves=1.7, phase=az, turn=rng.normal(0, 5)))
    f.append(tube([(0, 0.02, 0.06), (0, 0.03, -0.03), (0, 0.10, -0.12), (0, 0.17, -0.12)], [0.050, 0.062, 0.050, 0.028], 'pt_violet_top', 7, 7))   # spur
    f.append(ball((0, -0.012, 0.055), (0.032, 0.032, 0.05), 'pollen', 8, 5))
    for k in range(5):
        f.append(same('sepal', floret(k * 72 + 20, 0.17, [0.03, 0.045, 0.032, 0.0], 'lf_sepal', -8, -40, 0.03, -0.025, 3, 2, 0.2, 0)))
    p, _ = arch((0, 0.05, -0.05), 75, 0.62, 150, 78, 1.0, 8, floor=-9)
    f.append(tube(every(p, 2), [0.026, 0.022, 0.024], 'st_clover', 5, 7))
    tilt(f, (1, 0, 0), 24)
    settle(f, -0.07)
    leaf = [floret(az, L, np.array([0.30, 0.86, 1.0, 0.93, 0.74, 0.45, 0.0]) * L * 0.47, 'lf_violet', 9, -13, 0.02, 0.05, 7, 6, 0.16, 0, wave=0.10, waves=2.2, phase=az, sway=0.05)
            for az, L in ((205, 0.60), (328, 0.50))]
    m.add(f, leaf)
    beads(m, same, f[:5] + leaf, rng, [0.082, 0.072, 0.062, 0.05, 0.045, 0.034, 0.028], lambda P, N: (N[:, 2] > 0.55) & (np.hypot(P[:, 0], P[:, 1]) < 0.42) & (np.hypot(P[:, 0], P[:, 1]) > 0.10))
    return m


@asset('blossom_1', 'nature')
def daisy():
    """Daisy with a dew-heavy skirt."""
    m, rng = Model('blossom_1', tris=(2600, 800, 220), size=512), np.random.default_rng(112)
    same = Shared()
    f, rays = [dome(0.135, 0.085, 'eye_daisy', 22, 5)], []
    for ring, (n, L, lift, droop) in enumerate(((17, 0.345, 6, -20), (16, 0.33, 16, -8))):
        for i in range(n):
            if rng.random() < 0.05:
                continue
            q = floret(i * 360 / n + ring * 10 + rng.normal(0, 3.5), L * rng.uniform(0.9, 1.08), np.array([0.55, 0.85, 1.0, 0.95, 0.70]) * 0.043,
                       'pt_daisy', lift + rng.normal(0, 5), droop + rng.normal(0, 9), 0.105, -0.012 + ring * 0.012, 5, 2, -0.18, 0.05, swing=rng.normal(0, 8), turn=rng.normal(0, 9))
            rays.append(same(('ray', i % 4), q))
    f += rays
    for k in range(13):
        f.append(same('sepal', floret(k * 360 / 13, 0.15, [0.022, 0.03, 0.024, 0.0], 'lf_sepal', 4, -8, 0.05, -0.05, 3, 1, 0, 0, lod=1)))
    p, _ = arch((0, 0, -0.03), 100, 0.66, 165, 86, 0.8, 8, floor=-9)
    f.append(tube(every(p, 2), [0.034, 0.028, 0.030], 'st_dandelion', 6, 7))
    tilt(f, (1, 0.25, 0), 21)
    settle(f, 0.0)
    m.add(f)
    beads(m, same, rays, rng, [0.078, 0.066, 0.058, 0.05, 0.04, 0.034, 0.03], lambda P, N: (N[:, 2] > 0.6) & (np.hypot(P[:, 0], P[:, 1]) < 0.42))
    return m


@asset('blossom_2', 'nature')
def buttercup():
    """Buttercup: five lacquered bowls round a brush of stamens."""
    m, rng = Model('blossom_2', tris=(2600, 800, 220), size=512), np.random.default_rng(123)
    same = Shared()
    f = []
    W = np.array([0.18, 0.48, 0.78, 0.97, 1.0, 0.86, 0.60])
    for i in range(5):
        f.append(floret(i * 72 + rng.normal(0, 4), 0.46, W * 0.225, 'pt_buttercup', 36 + (i % 2) * 6 + rng.normal(0, 3), 22 + rng.normal(0, 8), 0.03, (i % 2) * 0.008, 6, 6, 0.26, 0.15, wave=0.05, waves=1.2, phase=i, turn=rng.normal(0, 4)))
    for ring, (n, r, L, lean) in enumerate(((16, 0.075, 0.15, 40), (12, 0.055, 0.13, 18))):
        for i in range(n):
            a = i * 360 / n + ring * 11 + rng.normal(0, 5)
            k = lean + rng.normal(0, 6)
            foot = way(a) * r + Z * 0.02
            tip = foot + (way(a) * math.sin(math.radians(k)) + Z * math.cos(math.radians(k))) * L * rng.uniform(0.85, 1.1)
            f.append(same('thread', spike(foot, tip, 0.007, 'filament', 3, rings=2, lod=1)))
            f.append(same('anther', ball(tip, (0.015, 0.015, 0.024), 'pollen', 5, 3).set(lod=1)))
    core = ball((0, 0, 0.055), (0.06, 0.06, 0.07), 'eye_daisy', 10, 6)
    f.append(core.deform(lambda c: c + unit(c - (0, 0, 0.05)) * (0.012 * np.sin(np.arctan2(c[:, 1], c[:, 0]) * 5 + c[:, 2] * 60))[:, None]))
    for k in range(5):
        f.append(same('sepal', floret(k * 72 + 36, 0.22, [0.05, 0.075, 0.055, 0.0], 'lf_sepal', -20, -55, 0.03, -0.02, 3, 2, 0.3, 0)))
    p, _ = arch((0, 0, -0.03), 60, 0.68, 160, 82, 0.8, 8, floor=-9)
    f.append(tube(every(p, 2), [0.030, 0.024, 0.026], 'st_clover', 6, 7))
    tilt(f, (1, -0.3, 0), 17)
    settle(f, 0.0)
    m.add(f)
    beads(m, same, f[:5], rng, [0.085, 0.07, 0.06, 0.05, 0.042, 0.034, 0.03], lambda P, N: (N[:, 2] > 0.35) & (np.hypot(P[:, 0], P[:, 1]) < 0.36) & (np.hypot(P[:, 0], P[:, 1]) > 0.14))
    return m


@asset('blossom_3', 'nature')
def clover_head():
    """Clover head toppled over on its leaf."""
    m, rng = Model('blossom_3', tris=(2800, 800, 220), size=512), np.random.default_rng(134)
    same = Shared()
    f = [ball((0, 0, 0.16), (0.135, 0.135, 0.165), 'pt_clover_core', 9, 6)]
    n = 96
    # From the belt outwards: the first ones carry the texture and stand in the open there.
    for i in sorted(range(n), key=lambda i: abs(i - n * 0.55)):
        v = (i + 0.5) / n                                     # 0 = top, 1 = the withered skirt
        th = math.acos(1 - 1.72 * v)
        az = i * 137.5
        d = way(az) * math.sin(th) + Z * math.cos(th)
        at = v3(0, 0, 0.16) + d * (0.095, 0.095, 0.12)
        old = v > 0.86
        L = 0.185 * (0.72 + 0.4 * math.sin(math.pi * v)) * rng.uniform(0.92, 1.1)
        t1 = math.degrees(th)
        p, side = arch(at, az, L, t1, t1 - (22 if not old else -45), 1.0, 5, floor=-9)
        f.append(same(('floret', old, i % 3), ribbon(p, np.array([0.45, 0.85, 1.0, 0.70]) * 0.036, 'pt_clover_old' if old else 'pt_clover', side, 3, 2, 0.9,
                                                   nose=lambda k: -0.14 * np.abs(k), sway=(0, 0.05), bow=1.0, lod=2 if i % 3 == 0 else 1)))
    p, _ = arch((0, 0, 0.05), 20, 0.60, 178, 95, 1.6, 8, floor=-9)
    f.append(tube(every(p, 2), [0.034, 0.028, 0.030], 'st_clover', 6, 7))
    tilt(f, (0.3, 1, 0), -58, (0, 0, 0.16))
    settle(f, 0.0)
    for q in f:
        q.move(0.10, 0.0, 0.015)
    leaf = [leaflet((0.02, -0.02, 0.045), way(a), s, 'lf_clover', fold=0.12, sway=(0, 0.05), rise=0.04) for a, s in ((222, 0.47), (338, 0.44), (100, 0.45))]
    m.add(f, leaf)
    beads(m, same, f[1:n + 1], rng, [0.080, 0.066, 0.054, 0.042], lambda P, N: (N[:, 2] > 0.35) & (P[:, 2] > 0.36))
    beads(m, same, leaf, rng, [0.070, 0.056, 0.045, 0.036, 0.030], lambda P, N: (N[:, 2] > 0.55) & (np.hypot(P[:, 0] - 0.10, P[:, 1]) > 0.25) & (np.hypot(P[:, 0], P[:, 1]) < 0.44))
    return m


# ------------------------------------------------------------------ resin and stones


def drift(g, amount, scale, stretch=(1, 1, 1), seed=0.0):
    """Model coordinates pushed about by noise, so that cells lose their straight edges."""
    x, y, z = g.xyz()
    n = [g.noise(scale, 4, 0.6, seed=seed + k * 3.7) - 0.5 for k in range(3)]
    return g.vec(*[(c + d * amount) * k for c, d, k in zip((x, y, z), n, stretch)])


def pine_bark(name, base='#644227', dark='#25170d', light='#94683f', lichen=0.25):
    """Flaking bark: layers of cork, split here and there along the grain (X)."""
    def fn(g):
        p = drift(g, 0.30, 4.0, (0.8, 3.4, 3.4))
        n, f = g.noise(7, 6, 0.65, 0.5, vec=p), g.noise(70, 4, 0.68, vec=p)
        lay = g.noise(2.6, 5, 0.6, 0.6, vec=p, seed=3) * 11.0
        lip = lay.fract().step(0.20, 0.0)
        tone = (lay.floor() * 0.37).fract()                                # every flake its own shade
        split = g.cells(2.2, 'DISTANCE_TO_EDGE', vec=p).step(0.05, 0.0) * (g.noise(3.0, 3, seed=6) - 0.46).step(0.0, 0.08)
        col = g.ramp(n * 0.55 + tone * 0.20 + f * 0.25, (0.28, dark), (0.5, base), (0.74, light))
        col = g.mix(lip * 0.6, col, dark)
        col = g.mix(split * 0.9, col, '#120b06')
        k = (g.noise(4.5, 6, 0.7, seed=8) + g.normal()[2] * 0.22 - 0.80).step(0.0, 0.04) * lichen
        col = g.mix(k, col, g.ramp(f, (0.3, '#727a5e'), (0.7, '#b4bb9c')))
        return dict(color=col, rough=0.88 + (f - 0.5) * 0.2, height=(lay.floor() + lip.inv() * 0.4) * 0.008 + n * 0.014 - split * 0.03 + f * 0.004 + k * 0.004)
    return mats.define(name, 'fibre', fn)


def pitch(name, base, deep, light, rough=0.08, crust=0.0):
    """Conifer resin with flow lines, bubbles and the odd speck; `crust` dulls and whitens it."""
    def fn(g):
        n = g.noise(4, 4, 0.55, 0.9)
        x, y, z = g.xyz()
        flow = g.noise(1, 3, 0.5, 0.6, vec=g.stretch(5, 5, 16))
        col = g.ramp(n * 0.6 + flow * 0.4, (0.32, deep), (0.5, base), (0.70, light))
        bub = g.cells(30).step(0.20, 0.12) * (g.cells(30, out='Color') - 0.6).step(0.0, 0.02)
        col = g.mix(bub * 0.6, col, light)
        bit = g.cells(17).step(0.16, 0.10) * (g.cells(17, out='Color') - 0.86).step(0.0, 0.01)
        col = g.mix(bit * 0.9, col, '#2a1508')
        r = rough + (g.noise(26, 4) - 0.5) * 0.12
        h = flow * 0.010 + bub * 0.004 + n * 0.012
        if crust:
            c = (g.noise(6, 6, 0.7, seed=4) - 0.62 + crust * 0.25).step(0.0, 0.08)
            col = g.mix(c * 0.75, col, '#e9d6a6')
            r = g.math('ADD', r * c.inv(), c * 0.55)
            h = h + c * 0.004
        return dict(color=col, rough=r.sat(), height=h)
    return mats.define(name, 'resin', fn)


pine_bark('bark_pine')
pitch('resin_gold', '#d9831a', '#7f3806', '#f5b84a')
pitch('resin_deep', '#b8560e', '#551c04', '#e5922e')
pitch('resin_pale', '#dfa548', '#a2641c', '#f3d38a', rough=0.16, crust=0.8)


def scrap(L, W, thick, mat, rng, bow=0.25, rows=11, cols=6, rag=0.12, lift=0.0):
    """Curved piece of bark, long side along X, hollow side down."""
    x, y = np.linspace(-1, 1, rows), np.linspace(-1, 1, cols)
    X, Y = np.meshgrid(x, y, indexing='ij')
    q = np.stack([X.ravel() * 2, Y.ravel() * 2, 0 * X.ravel()], 1)
    sd = int(rng.integers(999))
    j = rag * np.stack([fbm(q, 1.7, 2, sd), fbm(q, 1.7, 2, sd + 1)], 1).reshape(rows, cols, 2)
    X, Y = X * (1 - 0.12 * np.abs(Y) ** 3) + j[..., 0] * 1.6, Y * (1 - 0.35 * np.abs(X) ** 4) + j[..., 1] * 1.6
    z = bow * W * (1 - Y ** 2) + 0.5 * thick * fbm(q, 1.6, 3, sd + 2).reshape(rows, cols) + lift * X
    g = np.stack([X * L / 2, -Y * W / 2, z + thick / 2], 2)
    return sheet(g, mat, thick)


def blob(at, r, mat, rng, segs=12, rings=8, lump=0.10, drip=0.0):
    """Drop of resin; `drip` draws it out downwards."""
    r = np.broadcast_to(np.asarray(r, float), (3,))
    q = ball((0, 0, 0), 1, mat, segs, rings)
    sd = int(rng.integers(999))
    q.co = q.co * (1 + lump * fbm(q.co, 1.1, 2, sd))[:, None]
    if drip:
        low = np.clip(-q.co[:, 2], 0, 1)
        q.co[:, :2] *= (1 - 0.35 * low)[:, None]
        q.co[:, 2] -= drip * low ** 2
    q.uv = [u * r.mean() for u in q.uv]
    return q.scale(*r).turn(Z, rng.uniform(0, 360)).move(at)


def chunk(r, mat, rng, planes=10, soft=0.10, segs=12, rings=8, rough=0.05, cut=(0.55, 0.88), **kw):
    """Stone: a ball cut by random planes and worn. r = half sizes."""
    r = np.broadcast_to(np.asarray(r, float), (3,))
    q = ball((0, 0, 0), 1, mat, segs, rings, **kw)
    N, D = unit(rng.normal(0, 1, (planes, 3))), rng.uniform(*cut, planes)
    d = q.co @ N.T
    k = np.where(d > 1e-3, D / np.maximum(d, 1e-3), 9.0)
    k = -soft * np.log(np.exp(-k / soft).sum(1) + math.exp(-1 / soft))
    q.co = q.co * np.maximum(k, 0.2)[:, None]
    q.co = q.co * (1 + rough * fbm(q.co, 2.4, 3, int(rng.integers(999))))[:, None]
    q.uv = [u * r.mean() for u in q.uv]
    return q.scale(*r)


def low_on(q, sink=0.0):
    return q.move(0, 0, -q.co[:, 2].min() - sink)


@asset('resin_0', 'nature')
def resin_plate():
    """Two swollen tears and their satellites on a plate of bark."""
    m, rng = Model('resin_0', tris=(2400, 700, 200), size=512), np.random.default_rng(141)
    b = scrap(1.0, 0.72, 0.085, 'bark_pine', rng, 0.16)
    m.add(b)
    top = lambda x, y: max(b.co[np.argsort(np.hypot(b.co[:, 0] - x, b.co[:, 1] - y))[:5], 2])
    for x, y, r, mat, sq in ((-0.13, 0.06, 0.215, 'resin_gold', 0.92), (0.17, -0.07, 0.175, 'resin_deep', 0.88), (0.05, 0.21, 0.105, 'resin_gold', 0.85), (-0.31, -0.13, 0.10, 'resin_deep', 0.8),
                             (0.34, 0.10, 0.085, 'resin_gold', 0.8), (0.02, -0.21, 0.075, 'resin_pale', 0.8), (-0.36, 0.13, 0.055, 'resin_gold', 0.8), (0.37, -0.14, 0.05, 'resin_deep', 0.8)):
        big = r > 0.1
        m.add(blob((x, y, top(x, y) + r * sq * 0.50), (r, r * 0.94, r * sq), mat, rng, 16 if big else 9, 11 if big else 6))
    # A run that crept over the edge.
    m.add(tube([(0.24, -0.13, 0.17), (0.28, -0.27, 0.15), (0.29, -0.36, 0.08), (0.30, -0.39, 0.02)], [0.06, 0.055, 0.045, 0.062], 'resin_deep', 9, 10))
    c = chunk((0.10, 0.07, 0.035), 'bark_pine', rng, 7, 0.08, 8, 5)
    k = c.copy().scale(0.7).turn(Z, 150)
    m.add(low_on(c.turn(Z, 40)).move(-0.45, -0.32, 0), low_on(k).move(0.42, 0.34, 0))
    return m


@asset('resin_1', 'nature')
def resin_twig():
    """Beads strung along a snapped twig."""
    m, rng = Model('resin_1', tris=(2400, 700, 200), size=512), np.random.default_rng(152)
    a, b = v3(-0.48, -0.16, 0.10), v3(0.47, 0.13, 0.15)
    m.add(stick(a, b, 0.088, 'bark_pine', rng, 0.05, 0.8, 10, 7))
    m.add(stick(a + (b - a) * 0.62, (0.36, 0.44, 0.20), 0.045, 'bark_pine', rng, 0.08, 0.7, 6, 5))
    for t, side, h, r, mat, drip in ((0.20, -0.05, 0.10, 0.15, 'resin_gold', 0.15), (0.42, 0.03, 0.13, 0.195, 'resin_gold', 0.0), (0.60, -0.07, 0.07, 0.13, 'resin_deep', 0.35),
                                     (0.76, 0.02, 0.10, 0.125, 'resin_gold', 0.0), (0.90, -0.02, 0.05, 0.09, 'resin_deep', 0.0), (0.06, 0.03, 0.05, 0.085, 'resin_pale', 0.0), (0.31, 0.11, 0.05, 0.08, 'resin_deep', 0.0)):
        p = a + (b - a) * t + v3(-0.29, 0.95, 0) * side
        m.add(blob(p + Z * h, (r, r * 0.92, r * 0.9), mat, rng, 14, 9, drip=drip))
    # Where it dripped on the ground it set in flat cakes.
    for x, y, r in ((0.10, -0.28, 0.15), (-0.27, -0.33, 0.09), (0.27, -0.12, 0.07)):
        m.add(blob((x, y, 0.02), (r, r * 0.85, 0.05), 'resin_deep', rng, 12, 6))
    return m


def flow(runs, mat, n=(34, 24), soft=0.010, flat=0.75, low=-0.03):
    """Liquid that ran and set: height field over the (x, y) plane, the smooth union
    of runs = (x0, y0, r0, x1, y1, r1)."""
    runs = np.asarray(runs, float)
    r = runs[:, [2, 5]].max()
    x = np.linspace(runs[:, [0, 3]].min() - r, runs[:, [0, 3]].max() + r, n[0])
    y = np.linspace(runs[:, [1, 4]].min() - r, runs[:, [1, 4]].max() + r, n[1])
    X, Y = np.meshgrid(x, y, indexing='ij')
    h = []
    for x0, y0, r0, x1, y1, r1 in runs:
        d = np.array([x1 - x0, y1 - y0])
        t = np.clip(((X - x0) * d[0] + (Y - y0) * d[1]) / max(d @ d, 1e-9), 0, 1)
        w = r0 + (r1 - r0) * t ** 1.5
        h.append(w * w - (X - x0 - d[0] * t) ** 2 - (Y - y0 - d[1] * t) ** 2)
    h = soft * np.log(np.exp(np.clip(np.array(h) / soft, -60, 60)).sum(0))
    z = np.where(h > 0, np.sqrt(np.maximum(h, 0)) * flat, low)
    ok = np.zeros((n[0] - 1, n[1] - 1), bool)
    for i in (0, 1):
        for j in (0, 1):
            ok |= h[i:n[0] - 1 + i, j:n[1] - 1 + j] > 0
    at = np.arange(n[0] * n[1]).reshape(n)
    i, j = np.nonzero(ok)
    q = np.stack([at[i, j], at[i + 1, j], at[i + 1, j + 1], at[i, j + 1]], 1)
    used, q = np.unique(q, return_inverse=True)
    q = q.reshape(-1, 4)
    co = np.stack([X, Y, z], 2).reshape(-1, 3)[used]
    return Part(co, q, [co[f][:, :2] for f in q], mat)


@asset('resin_2', 'nature')
def resin_flow():
    """Resin that ran down a splinter of bark, dripped and set."""
    m, rng = Model('resin_2', tris=(2600, 700, 200), size=512), np.random.default_rng(163)
    slope = 47
    stand = lambda q: q.turn((1, 0, 0), slope).move(0, 0.10, 0.20)
    m.add(stand(scrap(0.94, 0.62, 0.08, 'bark_pine', rng, 0.03)))
    m.add(low_on(scrap(0.66, 0.40, 0.06, 'bark_pine', rng, 0.12, 8, 5).turn(Z, 22)).move(0.08, -0.24, 0))
    runs = [(-0.05, 0.20, 0.10, -0.30, 0.10, 0.07), (-0.05, 0.20, 0.12, 0.24, 0.13, 0.07), (-0.30, 0.10, 0.075, -0.27, -0.14, 0.085), (-0.12, 0.18, 0.09, -0.11, -0.20, 0.115),
            (0.04, 0.20, 0.09, 0.07, -0.10, 0.10), (0.24, 0.13, 0.06, 0.23, -0.02, 0.085), (0.07, -0.10, 0.07, 0.09, -0.20, 0.075)]
    m.add(stand(flow(runs, 'resin_gold').move(0, 0, 0.03)))
    # Fat drops at the end of every run, and what fell.
    for x, y, r, mat in ((-0.27, -0.16, 0.095, 'resin_gold'), (-0.11, -0.24, 0.125, 'resin_deep'), (0.08, -0.22, 0.085, 'resin_gold'), (0.23, -0.04, 0.095, 'resin_deep'), (0.02, 0.20, 0.13, 'resin_gold')):
        m.add(stand(blob((x, y, 0.075), (r, r * 1.08, r * 0.95), mat, rng, 13, 9)))
    for x, y, r, h, mat in ((-0.12, -0.31, 0.16, 0.075, 'resin_gold'), (0.13, -0.33, 0.13, 0.11, 'resin_deep'), (0.33, -0.20, 0.085, 0.075, 'resin_gold'), (-0.36, -0.20, 0.075, 0.065, 'resin_pale'), (0.40, 0.03, 0.055, 0.05, 'resin_deep')):
        m.add(blob((x, y, h * 0.45), (r, r * 0.9, h), mat, rng, 13, 7))
    return m


def quartz(name, base, dark, light, vein='#a87c48', rough=0.22, frost=0.4, veins=0.55, kind='stone'):
    """Milky quartz: clouds, a few crooked healed cracks with iron in them, chipped and polished patches."""
    def fn(g):
        n, c = g.noise(3.6, 5, 0.6, 1.2), g.noise(13, 5, 0.65, 0.6)
        f = g.noise(130, 3, 0.65)
        line = lambda sc, sd, w: (g.noise(sc, 3, 0.5, 1.3, seed=sd) - 0.5).abs().step(w, w * 0.25)
        heal = (line(1.7, 21, 0.011) * (g.noise(2.6, 2, seed=5) - 0.44).step(0.0, 0.1)).max(line(2.9, 33, 0.008) * (g.noise(3.1, 2, seed=7) - 0.52).step(0.0, 0.1))
        col = g.ramp(n * 0.66 + c * 0.34, (0.30, dark), (0.5, base), (0.70, light))
        stain = (g.noise(2.4, 6, 0.7, seed=6) - 0.50).step(0.0, 0.16) * (0.35 + g.normal()[2] * -0.25)
        col = g.mix(stain.sat(), col, vein)
        col = g.mix(heal * veins, col, vein)
        col = g.mix(g.ao(0.12).step(0.35, 0.95).inv() * 0.6, col, dark)
        chip = (c - 0.5).step(-0.02, 0.10)
        return dict(color=col, rough=(rough + chip * frost * 0.5 + (f - 0.5) * 0.15).max(0.06).sat(), height=n * 0.014 + c * 0.006 + f * 0.001 * chip - heal * 0.003)
    return mats.define(name, kind, fn)


quartz('q_milk', '#c2b9a6', '#877a66', '#e6dfcf')
quartz('q_rose', '#bd8d7a', '#7f5547', '#dcbcaa', vein='#8c4a30')
quartz('q_smoke', '#75685a', '#40372e', '#a89a86', vein='#c9b796', rough=0.16, veins=0.8)
quartz('q_glass', '#cfd4cf', '#98a0a2', '#f6f7f2', rough=0.06, frost=0.12, veins=0.25, kind='resin')


def crystal(at, d, r, L, mat, rng, same=None, key='crystal'):
    """Six-sided prism with an off-centre point."""
    a = np.linspace(0, TAU, 6, endpoint=False) + rng.uniform(0, 1)
    w = rng.uniform(0.82, 1.12, 6)
    ring = np.stack([np.cos(a) * w, np.sin(a) * w, 0 * a], 1)
    sh = 0.74 + 0.10 * rng.normal(0, 0.5, 6).clip(-1, 1)
    top = rng.normal(0, 0.18, 2)
    g = [ring * r * 0.94, ring * r + sh[:, None] * Z * L, np.repeat([[top[0] * r, top[1] * r, L]], 6, 0)]
    q = loft(np.array(g), mat, smooth=False)
    d = unit(d)
    ax = np.cross(Z, d)
    if np.linalg.norm(ax) > 1e-6:
        q.turn(ax, math.degrees(math.acos(np.clip(d[2], -1, 1))))
    q.move(at)
    return same(key, q) if same else q


@asset('pebble_0', 'nature')
def quartz_pebbles():
    """River-worn quartz in three colours."""
    m, rng = Model('pebble_0', tris=(2400, 700, 200), size=512), np.random.default_rng(171)
    for x, y, r, h, mat in ((-0.17, 0.10, 0.27, 0.23, 'q_milk'), (0.21, 0.05, 0.215, 0.20, 'q_rose'), (0.02, -0.25, 0.20, 0.16, 'q_milk'), (-0.34, -0.17, 0.13, 0.11, 'q_smoke'),
                            (0.33, -0.21, 0.125, 0.10, 'q_milk'), (0.12, 0.33, 0.12, 0.10, 'q_smoke')):
        q = chunk((r, r * 0.84, h), mat, rng, 11, 0.16, 16, 11, 0.04, (0.70, 0.95)).turn(Z, rng.uniform(0, 360)).turn((1, 0, 0), rng.normal(0, 9))
        m.add(low_on(q, h * 0.10).move(x, y, 0))
    q = chunk((0.155, 0.13, 0.115), 'q_rose', rng, 11, 0.16, 14, 9, 0.04, (0.70, 0.95)).turn((1, 0.4, 0), 20)
    m.add(low_on(q).move(0.03, 0.03, 0.27))
    grit(m, rng, 14)
    return m


def grit(m, rng, n, reach=(0.32, 0.50), size=(0.022, 0.055), kinds=('q_milk', 'q_smoke', 'pebble')):
    """Small change round the foot of a pile."""
    base = [chunk(1.0, k, rng, 9, 0.12, 6, 4) for k in kinds]
    for q in base:
        q.uv = [u * 0.06 for u in q.uv]
    for i in range(n):
        r = rng.uniform(*size)
        q = base[i % len(base)].copy().scale(r, r * 0.85, r * 0.75).turn(Z, rng.uniform(0, 360)).set(lod=1)
        m.add(low_on(q, r * 0.25).move(way(rng.uniform(0, 360)) * rng.uniform(*reach)))


@asset('pebble_1', 'nature')
def quartz_crystals():
    """A sheaf of rock crystal on its matrix."""
    m, rng = Model('pebble_1', tris=(1800, 600, 200), size=512), np.random.default_rng(187)
    m.add(low_on(chunk((0.40, 0.33, 0.17), 'q_smoke', rng, 12, 0.10, 16, 9, 0.12), 0.05))
    same = Shared()
    for i, (az, lean, r, L, x, y) in enumerate(((20, 9, 0.098, 0.56, 0.02, 0.03), (200, 30, 0.078, 0.46, -0.09, -0.02), (95, 34, 0.070, 0.42, 0.02, 0.12), (-35, 38, 0.074, 0.43, 0.12, -0.06),
                                               (255, 48, 0.056, 0.36, -0.03, -0.12), (150, 52, 0.050, 0.34, -0.15, 0.09), (45, 46, 0.052, 0.34, 0.14, 0.10), (300, 60, 0.040, 0.28, 0.06, -0.17), (225, 66, 0.036, 0.26, -0.18, -0.10))):
        k = math.radians(lean)
        m.add(crystal((x, y, 0.06), way(az) * math.sin(k) + Z * math.cos(k), r, L, 'q_glass', rng, same, ('c', i % 4)))
    for x, y, r, mat in ((-0.33, 0.22, 0.11, 'q_milk'), (0.36, 0.16, 0.10, 'q_rose'), (0.27, -0.29, 0.12, 'q_milk')):
        m.add(low_on(chunk((r, r * 0.8, r * 0.75), mat, rng, 11, 0.12, 11, 7, 0.05, (0.65, 0.95)).turn(Z, rng.uniform(0, 360)), r * 0.15).move(x, y, 0))
    grit(m, rng, 12)
    return m


@asset('pebble_2', 'nature')
def broken_quartz():
    """A split cobble, its glassy heart showing, with sharp chips around it."""
    m, rng = Model('pebble_2', tris=(2200, 700, 200), size=512), np.random.default_rng(196)
    big = chunk((0.32, 0.27, 0.25), 'q_milk', rng, 9, 0.05, 18, 12, 0.05, (0.62, 0.9)).turn((0, 1, 0), 18)
    m.add(low_on(big, 0.04).move(-0.14, 0.09, 0))
    for x, y, z, r, mat in ((0.24, -0.06, 0, 0.20, 'q_smoke'), (0.02, -0.29, 0, 0.17, 'q_rose'), (-0.36, -0.20, 0, 0.12, 'q_milk'), (0.24, 0.29, 0, 0.13, 'q_milk'), (0.14, -0.02, 0.21, 0.12, 'q_milk')):
        q = chunk((r, r * 0.78, r * 0.80), mat, rng, 7, 0.03, 12, 8, 0.04, (0.45, 0.85)).turn(unit(rng.normal(0, 1, 3)), rng.uniform(0, 180))
        m.add(low_on(q, r * 0.1 if z == 0 else 0).move(x, y, z))
    same = Shared()
    for i, (x, y, az, L) in enumerate(((0.05, 0.10, 60, 0.30), (0.10, 0.18, 10, 0.24), (0.40, -0.18, -20, 0.22), (-0.16, -0.32, 250, 0.22))):
        m.add(crystal((x, y, 0.05 + 0.10 * (i < 2)), way(az) * 0.75 + Z * 0.65, 0.052, L, 'q_glass', rng, same, ('c', i % 2)))
    grit(m, rng, 16)
    return m


# ------------------------------------------------------------------ the relic


def heart_shell(g):
    """Clear amber skin: the team channel is opacity for this class."""
    n = g.noise(7, 4, 0.55, 0.8)
    x, y, z = g.xyz()
    swirl = g.noise(1, 3, 0.5, 1.2, vec=g.vec(x * 9.0, y * 9.0, z * 26.0))
    col = g.ramp(n * 0.6 + swirl * 0.4, (0.35, '#c96a0c'), (0.65, '#f4ab3a'))
    return dict(color=col, rough=0.05 + n * 0.04, team=(0.16 + (swirl - 0.5) * 0.35 + z.step(0.11, 0.0) * 0.45).max(0.08).sat(), height=n * 0.005)


def heart_core(g):
    """Lit honey: bright flakes in the middle, a dark rind."""
    n, f = g.noise(9, 4, 0.55, 1.4), g.noise(26, 4, 0.6)
    z = g.xyz()[2]
    k = n * 0.75 + f * 0.25 + (z - 0.10) * 1.2
    col = g.ramp(k, (0.30, '#3a1002'), (0.47, '#7a2f04'), (0.62, '#b4640a'), (0.80, '#d99a22'))
    flake = (g.cells(19, out='Color') - 0.72).step(0.0, 0.02) * g.cells(19).step(0.34, 0.18)
    col = g.mix(flake * 0.7, col, '#e9b43c')
    return dict(color=col, rough=0.35, height=n * 0.006)


mats.define('heart_shell', 'wing', heart_shell)
mats.define('heart_core', 'glow', heart_core)
mats.plain('gnat', 'soft', '#241107', rough=0.5, vary=0.5, scale=60, dark='#0a0402')
mats.wing('gnat_wing', '#7a4a14', '#170a03', cells=70, smoke=0.30)


@asset('amber_heart', 'nature')
def amber_heart():
    """Relic: a tear of living amber. Embers glow in its belly; above them hangs a gnat."""
    m, rng = Model('amber_heart', tris=(2800, 1000, 280), size=512), np.random.default_rng(207)
    prof = [(0.0, 0.0), (0.085, 0.004), (0.150, 0.035), (0.190, 0.095), (0.201, 0.165), (0.190, 0.240), (0.160, 0.305), (0.116, 0.360), (0.066, 0.406), (0.026, 0.437), (0.0, 0.450)]
    a = np.linspace(0, TAU, 22, endpoint=False)
    # Embers: a lumpy bowl in the lower half, its top scooped out under the gnat.
    core = ball((0, 0, 0), 1, 'heart_core', 22, 14)
    d = core.co.copy()
    r = np.interp(np.degrees(np.arcsin(np.clip(d[:, 2], -1, 1))), [-90, -45, 0, 25, 50, 90], [0.125, 0.138, 0.150, 0.120, 0.075, 0.045])
    core.co = d * (r * (1 + 0.20 * fbm(d, 2.6, 3, 8)))[:, None] + (0, 0, 0.140)
    core.uv = [u * 0.13 for u in core.uv]
    m.add(core)
    for i in range(9):                                                  # sparks rising from them
        q = way(i * 137.5) * rng.uniform(0.05, 0.12) + Z * rng.uniform(0.22, 0.34)
        m.add(ball(q, rng.uniform(0.004, 0.009), 'heart_core', 5, 3).set(lod=1))
    g = [ball((0, 0, 0.030), (0.017, 0.016, 0.021), 'gnat', 8, 6), ball((0, 0.004, 0.059), (0.011, 0.012, 0.010), 'gnat', 8, 5),
         tube([(0, 0, 0.016), (0, -0.006, -0.012), (0, 0.002, -0.050), (0, 0.010, -0.066)], [0.011, 0.014, 0.010, 0.004], 'gnat', 7, 8)]
    for sd in (-1, 1):
        g.append(sheet(np.array([[(sd * (0.012 + t * 0.080), -0.004 + 0.006 * t, 0.034 - 0.030 * t + w * 0.022 * math.sin(math.pi * min(t * 0.9 + 0.08, 1))) for w in (1, 0, -1)] for t in np.linspace(0, 1, 7)]), 'gnat_wing'))
        for h, out, up in ((0.040, 0.050, 0.038), (0.028, 0.062, -0.012), (0.018, 0.050, -0.062)):
            g.append(tube([(sd * 0.010, 0.008, h), (sd * out * 0.62, 0.020, h + up * 0.35 + 0.014), (sd * out, 0.012, h + up)], [0.0036, 0.0030, 0.0020], 'gnat', 3, 6))
        g.append(tube([(sd * 0.004, 0.008, 0.066), (sd * 0.018, 0.014, 0.082), (sd * 0.030, 0.012, 0.086)], [0.0028, 0.0020, 0.0014], 'gnat', 3, 5))
    for q in g:
        q.density = 2.0
        q.scale(1.28).turn((1, 0, 0), -48).turn(Z, 25).move(0, -0.012, 0.268)
    m.add(g)
    shell = loft(np.array([np.stack([np.cos(a) * r, np.sin(a) * r, np.full(22, z)], 1) for r, z in prof]), 'heart_shell')
    shell.co = shell.co + (fbm(shell.co, 6, 2, 3)[:, None] * 0.010) * unit(shell.co - (0, 0, 0.2))
    m.add(shell)
    m.point('light', (0, 0, 0.18), 2.6)
    return m


# ------------------------------------------------------------------ landmarks


def cone_scale(g):
    """Woody scale: dark and ribbed where it was shut, weathered grey on the tip, with a small boss."""
    s, t = g.span()
    n, f = g.noise(9, 5, 0.62), g.noise(70, 4, 0.66)
    x = (s * 2.0).fract() - 0.5                                          # each face from edge to edge
    grain = g.noise(1, 4, 0.62, vec=g.vec(s * 34.0, t * 3.0, 2.0))
    col = g.ramp(grain * 0.5 + n * 0.35 + f * 0.15, (0.30, '#3a2213'), (0.5, '#6d4425'), (0.72, '#97653a'))
    tip = (t + (n - 0.5) * 0.12).step(0.60, 0.72)
    col = g.mix(tip, col, g.ramp(n * 0.5 + f * 0.3 + grain * 0.2, (0.30, '#5e4634'), (0.5, '#8a6c52'), (0.72, '#b89c7d')))
    lip = (t - 0.655).abs().step(0.035, 0.008)
    col = g.mix(lip * 0.6, col, '#2e1b0f')
    boss = t.step(0.92, 0.97)
    col = g.mix(boss * 0.7, col, '#4a3222')
    col = g.mix(g.ao(0.30).step(0.15, 0.85).inv() * 0.75, col, '#1c0f07')
    return dict(color=col, rough=0.72 + (f - 0.5) * 0.25, height=grain * 0.012 + n * 0.02 + tip * f * 0.012 - lip * 0.012 + x * 0.0)


mats.define('cone_scale', 'fibre', cone_scale)
mats.plain('cone_core', 'fibre', '#38220f', rough=0.9, vary=0.6, scale=9, bump=0.02, dark='#140a05')
mats.bark('wood_torn', '#b08e5e', '#6d4d2b', '#dcc296', scale=2.2, axis=0, rough=0.85)


def scale_of_cone(L, W, H, bend, mat='cone_scale'):
    """One scale: a keeled wedge that widens to a rhombic knob. Points along +X, its back towards -Z."""
    a = np.array([[1, 0], [0.52, 0.62], [-0.52, 0.62], [-1, 0], [-0.52, -0.75], [0.52, -0.75]])
    g = []
    for x, w, h in ((0.0, 0.42, 0.30), (0.45, 0.80, 0.42), (0.85, 1.0, 1.0), (0.955, 0.74, 0.77), (1.0, 0.24, 0.26)):
        z = bend * x ** 2.2
        g.append(np.stack([np.full(6, x * L), a[:, 0] * w * W, a[:, 1] * h * H + z], 1))
    g.append(np.repeat([[L * 0.985, 0, bend]], 6, 0))
    return loft(np.array(g), mat)


@asset('landmark_0', 'nature')
def pinecone():
    """An open pine cone lying on its side."""
    m, rng = Model('landmark_0', tris=(6000, 1500, 400), size=1024, ao=0.5), np.random.default_rng(301)
    X0, X1 = -1.22, 1.30                                               # from the stalk to the tip
    R = lambda x: np.interp(x, [X0, -0.95, -0.4, 0.3, 0.9, X1], [0.20, 0.40, 0.46, 0.38, 0.22, 0.05])
    xs = np.linspace(X0, X1, 9)
    a = np.linspace(0, TAU, 9, endpoint=False)
    core = [np.stack([np.full(9, x), np.cos(a) * R(x), np.sin(a) * R(x)], 1) for x in xs]
    q = [loft(np.array([np.repeat(core[0].mean(0)[None], 9, 0)] + core + [np.repeat(core[-1].mean(0)[None], 9, 0)]), 'cone_core', density=0.25)]
    n = 104
    u = (np.arange(n) + 0.5) / n
    x = X0 + (X1 - X0) * (u ** 0.96)
    items = []
    for i in range(n):
        v = u[i]
        az = i * 137.508
        open_ = np.interp(v, [0, 0.12, 0.45, 0.8, 1.0], [138, 112, 78, 46, 14]) + rng.normal(0, 3)   # degrees off the axis
        L = np.interp(v, [0, 0.15, 0.45, 0.8, 1.0], [0.34, 0.52, 0.62, 0.52, 0.30]) * rng.uniform(0.95, 1.05)
        W = np.interp(v, [0, 0.15, 0.45, 0.8, 1.0], [0.13, 0.20, 0.245, 0.19, 0.09])
        t = scale_of_cone(L, W, W * 0.42, -0.10 * L + rng.normal(0, 0.01))
        # Local +X outwards, local +Z towards the cone's tip.
        t.turn((0, 1, 0), 0).turn((1, 0, 0), rng.normal(0, 4))
        k = math.radians(open_)
        out, tip = v3(0, math.cos(math.radians(az)), math.sin(math.radians(az))), v3(1, 0, 0)
        d = out * math.sin(k) + tip * math.cos(k)
        up = unit(tip * math.sin(k) - out * math.cos(k))
        side = np.cross(up, d)
        t.co = v3(x[i], 0, 0) + out * R(x[i]) * 0.72 + t.co[:, :1] * d + t.co[:, 1:2] * side + t.co[:, 2:] * up
        items.append((v, az, t))
    # The cone has rolled to rest: lift it so that the lowest scales press into the ground.
    low = np.sort([t.co[:, 2].min() for _, _, t in items])[6]
    # Textures are shared by scales of a kind; the first of each kind lies on top, in the light.
    items.sort(key=lambda e: (-round(e[2].co[:, 2].mean() * 2), e[1]))
    same = Shared()
    for i, (v, az, t) in enumerate(items):
        t.move(0, 0, -low)
        if t.co[:, 2].max() < 0.06:
            continue
        q.append(same(('scale', i % 6), t))
    q[0].move(0, 0, -low)
    stalk = stick((X0 + 0.05, 0, -low), (X0 - 0.30, -0.06, -low - 0.05), 0.13, 'bark_pine', rng, 0.05, 0.8, 8, 5)
    m.add(q, stalk)
    for t in m.parts:
        t.turn((0, 1, 0), 3.5).turn(Z, 4)
    return m


def nut_skin(g):
    """Acorn: polished tan shell with darker stripes from base to point, a pale foot and a scuffed bloom."""
    s, t = g.span()
    n, f = g.noise(2.2, 4, 0.6), g.noise(40, 4, 0.62)
    lane = g.noise(1, 5, 0.62, vec=g.vec(s * 40.0, t * 1.6, 3.0))
    wide = g.noise(1, 3, 0.5, vec=g.vec(s * 11.0, t * 0.8, 9.0))
    col = g.ramp(lane * 0.42 + wide * 0.40 + n * 0.25 - 0.03, (0.30, '#5c3312'), (0.5, '#95602a'), (0.70, '#c39250'))
    col = g.mix(t.step(0.40, 0.18) * 0.55, col, '#d0ab6c')
    col = g.mix(t.step(0.84, 0.97) * 0.8, col, '#4a2c14')
    dust = (g.noise(5, 6, 0.7, seed=4) - 0.52).step(0.0, 0.14)
    col = g.mix(dust * 0.18, col, '#a99474')
    nick = (g.noise(1, 3, 0.6, vec=g.vec(s * 22.0, t * 5.0, 14.0)) - 0.70).step(0.0, 0.03)
    col = g.mix(nick * 0.7, col, '#3a200c')
    return dict(color=col, rough=(0.26 + dust * 0.30 + (f - 0.5) * 0.10 + nick * 0.3).sat(), height=lane * 0.004 + n * 0.02 - nick * 0.006)


mats.define('acorn_nut', 'chitin', nut_skin)
mats.plain('cup_wall', 'fibre', '#6f5a40', rough=0.9, vary=0.6, scale=14, bump=0.02, dark='#33261a')


def cup_scale(g):
    s, t = g.span()
    n, f = g.noise(16, 5, 0.65), g.noise(90, 3, 0.65)
    col = g.ramp(n * 0.6 + f * 0.4, (0.28, '#594631'), (0.5, '#8a7253'), (0.74, '#b9a27c'))
    col = g.mix((t - 0.72).step(0.0, 0.25) * 0.7, col, '#4a3523')
    col = g.mix(((s - 0.5).abs()).step(0.34, 0.5) * 0.5, col, '#40301f')
    return dict(color=col, rough=0.9, height=(s - 0.5).abs().step(0.5, 0.0) * 0.02 + f * 0.006)


mats.define('cup_scale', 'fibre', cup_scale)


@asset('landmark_1', 'nature')
def acorn():
    """A ripe acorn still in its cup, fallen on its side among leaf scraps."""
    m, rng = Model('landmark_1', tris=(6000, 1500, 400), size=1024, ao=0.4), np.random.default_rng(312)
    ring = lambda r, z, k: np.stack([np.cos(np.linspace(0, TAU, k, endpoint=False)) * r, np.sin(np.linspace(0, TAU, k, endpoint=False)) * r, np.full(k, z)], 1)
    prof = curve([0, 0.10, 0.30, 0.55, 0.78, 0.90, 0.955, 0.98, 1.0], np.array([(0.44, 0.0), (0.545, 0.16), (0.60, 0.52), (0.555, 0.98), (0.36, 1.34), (0.17, 1.49), (0.060, 1.545), (0.038, 1.61), (0.0, 1.635)]), np.linspace(0, 1, 20))
    nut = loft(np.array([ring(max(r, 0), z, 30) for r, z in prof[:-1]] + [np.repeat([[0, 0, 1.635]], 30, 0)]), 'acorn_nut')
    nut.deform(lambda c: c * (1 + 0.018 * fbm(c, 1.6, 2, 5))[:, None])
    q = [nut]
    # The cup, a thick bowl, with its shingles.
    cup = [(0.0, -0.26), (0.20, -0.245), (0.42, -0.165), (0.58, -0.01), (0.655, 0.18), (0.655, 0.335), (0.625, 0.352), (0.592, 0.30)]
    q.append(loft(np.array([ring(r, z, 30) if r else np.repeat([[0, 0, z]], 30, 0) for r, z in cup]), 'cup_wall', density=0.35))
    path = np.array(cup[1:6])
    sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    same = Shared()
    rows = 9
    for i in range(rows):
        v = (i + 0.35) / rows * sl[-1]
        r, z = np.interp(v, sl, path[:, 0]), np.interp(v, sl, path[:, 1])
        r2, z2 = np.interp(min(v + 0.02, sl[-1]), sl, path[:, 0]), np.interp(min(v + 0.02, sl[-1]), sl, path[:, 1])
        k = max(9, int(TAU * r / 0.150))
        for j in range(k):
            az = (j + 0.5 * (i % 2)) * 360 / k + rng.normal(0, 1.5)
            out = way(az)
            d = unit(out * (r2 - r) + Z * (z2 - z)) if v + 0.02 < sl[-1] else Z
            nrm = np.cross(np.cross(Z, out), d)
            w, L = 0.098 * rng.uniform(0.94, 1.06), 0.150 * rng.uniform(0.92, 1.08)
            e = np.cross(Z, out)
            at = out * r + Z * z
            p = [at - d * 0.02 + nrm * 0.006, at + d * L * 0.5 + nrm * 0.040, at + d * L + nrm * 0.022]
            g = np.array([[p[0] + e * w * c for c in (-0.5, 0, 0.5)], [p[1] + e * w * 0.52 * c + nrm * (0.012 * (c == 0)) for c in (-1, 0, 1)], [p[2] + e * w * 0.06 * c for c in (-1, 0, 1)]])
            t = loft(g, 'cup_scale', closed=False)
            if np.array(t.vertex_normals()).mean(0) @ nrm < 0:
                t.flip()
            q.append(same(('scale', i % 2, j % 3), t))
    q.append(tube([(0, 0, -0.22), (0.02, 0, -0.34), (0.09, 0.02, -0.46), (0.20, 0.03, -0.53)], [0.11, 0.072, 0.066, 0.088], 'bark_pine', 9, 8))
    for t in q:
        t.move(0, 0, -0.60).turn((0, 1, 0), 94)
    low = min(q[0].co[:, 2].min(), q[1].co[:, 2].min())
    for t in q:
        t.move(0, 0, -low - 0.04).turn(Z, 24)
    m.add(q)
    for x, y, r, az in ((-0.55, 0.62, 0.34, 20), (0.72, -0.42, 0.30, 140), (-0.20, -0.72, 0.26, 260)):
        m.add(scrap_leaf(rng, r, ('lf_dead', 'lf_dead_red')[int(rng.integers(2))], 0.25).turn(Z, az).move(x, y, 0.02))
    return m


green('lf_dead', '#7a5230', '#4b2f18', '#a67a4c', vein='#b8966a', pairs=3.2, slant=0.9, rough=0.62, net=24, blotch=0.35, rim='#4a2f19', fine=0.6)
green('lf_dead_red', '#7d3f20', '#4a2110', '#a9633a', vein='#b98a5e', pairs=3.2, slant=0.9, rough=0.58, net=24, blotch=0.30, rim='#3f2010', fine=0.6)
green('lf_dead_pale', '#a88c62', '#75593a', '#cdb68c', vein='#dccaa4', pairs=3.2, slant=0.9, rough=0.66, net=24, blotch=0.45, rim='#7a5c3c', fine=0.6)
green('lf_dead_dark', '#4a3322', '#2a1b11', '#6d4f36', vein='#7d6146', pairs=3.2, slant=0.9, rough=0.55, net=24, blotch=0.30, rim='#23160d', fine=0.6)


def patch(X, Y, f, Z_, mat, **kw):
    """Part of a sheet: the cells of a grid where f > 0, with the border pulled onto the outline."""
    h = X[0, 1] - X[0, 0]
    gy, gx = np.gradient(f, h)
    st = np.clip(-f / np.maximum(gx * gx + gy * gy, 0.05), 0, 1.6 * h) * (f < 0)
    X, Y = X + gx * st, Y + gy * st
    ok = np.maximum(np.maximum(f[1:, 1:], f[:-1, :-1]), np.maximum(f[1:, :-1], f[:-1, 1:])) > 0
    j, i = np.nonzero(ok)
    w = X.shape[1]
    q = np.stack([j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i], 1)
    used, q = np.unique(q, return_inverse=True)
    q = q.reshape(-1, 4)
    co = np.stack([X, Y, Z_], 2).reshape(-1, 3)[used]
    return Part(co, q, [co[k][:, :2] for k in q], mat, **kw)


def scrap_leaf(rng, r, mat, curl=0.4, n=9, planes=5, rag=0.30, lift=0.35):
    """Torn, curled piece of a dead leaf about 2 r across, lying at the origin."""
    g = np.linspace(-1.25 * r, 1.25 * r, n)
    X, Y = np.meshgrid(g, g)
    q = np.stack([X.ravel(), Y.ravel(), 0 * X.ravel()], 1)
    sd = int(rng.integers(9999))
    a = (np.arange(planes) + rng.uniform(-0.3, 0.3, planes)) * TAU / planes + rng.uniform(0, TAU)
    f = np.min([r * rng.uniform(0.68, 1.08) - X * np.cos(b) - Y * np.sin(b) for b in a], 0) + r * rag * fbm(q, 1.7 / r, 3, sd).reshape(X.shape)
    b = rng.uniform(0, TAU)
    u, v = X * math.cos(b) + Y * math.sin(b), Y * math.cos(b) - X * math.sin(b)
    z = curl * u * u / r + 0.12 * r * fbm(q, 1.6 / r, 2, sd + 1).reshape(X.shape)
    z = z + np.clip(1 - np.maximum(f, 0) / (0.5 * r), 0, 1) ** 2 * r * rng.normal(0.0, 0.16)
    z = z + v * rng.normal(0, 0.10)
    p = patch(X, Y, f, z, mat)
    p.co[:, 2] -= p.co[:, 2].min()
    return p


def mossy(name, base, dark, light, kind='fibre', cover=0.5, grain=(26, 26, 26), lichen=0.5, scale=1.0, rough=0.85, crack=0.0):
    """Bark or stone under moss: `cover` = how far the moss comes down from the top."""
    def fn(g):
        nz = g.normal()[2]
        p = drift(g, 0.35, 2.2 * scale)
        n = g.noise(1, 6, 0.65, 0.3, vec=g.stretch(*grain, vec=p))
        big, f = g.noise(1.6 * scale, 5, 0.6, seed=2), g.noise(75, 4, 0.68)
        col = g.ramp(n * 0.55 + big * 0.35 + f * 0.12, (0.30, dark), (0.5, base), (0.74, light))
        h = n * 0.030 + big * 0.05 + f * 0.004
        if crack:
            c = g.cells(1.5 * scale, 'DISTANCE_TO_EDGE', vec=p).step(0.030, 0.0) * (big - 0.42).step(0.0, 0.1)
            col = g.mix(c * 0.9, col, dark)
            h = h - c * crack
        # Crusts of lichen: pale rosettes with a darker middle.
        for k, (sc, ca, cb, seed) in enumerate(((2.3, '#8f9a7c', '#c5ccb0', 3.0), (3.4, '#a8853a', '#d6b65a', 6.0))):
            d = g.cells(sc * scale, vec=drift(g, 0.16, 7.0, seed=seed))
            on = (g.cells(sc * scale, out='Color', vec=drift(g, 0.16, 7.0, seed=seed)) - (1.0 - lichen * (0.62 if k == 0 else 0.22))).step(0.0, 0.01)
            disc = (d + (f - 0.5) * 0.10).step(0.34, 0.27) * on
            col = g.mix(disc * 0.92, col, g.ramp(f * 0.5 + d * 1.0, (0.18, ca), (0.55, cb)))
            h = h + disc * (0.006 + f * 0.008)
        col = g.mix(g.ao(0.25).step(0.25, 0.95).inv() * 0.7, col, dark)
        tuft = g.noise(12, 4, 0.62, seed=8)
        fuzz = g.noise(110, 4, 0.72, seed=6)
        m = (nz * 0.55 + g.noise(1.5 * scale, 5, 0.62, seed=5) * 0.9 + (tuft - 0.5) * 0.55 + (fuzz - 0.5) * 0.16 - 1.10 + cover * 0.62).step(0.0, 0.07)
        shade = g.noise(2.6 * scale, 4, 0.6, seed=12)
        young = g.ramp(fuzz * 0.60 + tuft * 0.42, (0.36, '#1d280a'), (0.52, '#475d1a'), (0.70, '#8a9c3c'))
        old = g.ramp(fuzz * 0.60 + tuft * 0.42, (0.36, '#2a240e'), (0.52, '#645a22'), (0.70, '#a5964a'))
        col = g.mix(m, col, g.mix((shade - 0.50).step(0.0, 0.10) * 0.75, young, old))
        h = h + m * (0.02 + tuft * 0.07 + fuzz * 0.020)
        r = rough + (f - 0.5) * 0.18
        return dict(color=col, rough=g.math('ADD', r * m.inv(), m * 0.95).sat(), height=h)
    return mats.define(name, kind, fn)


mossy('log_bark', '#5f4a36', '#281c12', '#8f765a', cover=0.52, grain=(2.6, 13, 13), lichen=0.7, crack=0.03)
mossy('boulder', '#77736b', '#3f3d3a', '#a9a59a', 'stone', cover=0.50, grain=(5, 5, 5), lichen=0.75, crack=0.05, scale=0.8, rough=0.75)
mossy('st_bare', '#77736b', '#3f3d3a', '#a9a59a', 'stone', cover=-0.6, grain=(9, 9, 9), lichen=0.4, crack=0.02, scale=2.0, rough=0.7)
mats.hair('fuzz_moss', '#26330c', '#7f9438')
mats.hair('fuzz_moss_dry', '#3f3812', '#a39247')


def moss_leaf(name, base, dark, light, tip):
    """Narrow translucent leaf of a moss plant: dark where it clasps the stem, pale at the tip."""
    def fn(g):
        s, t = g.span()
        n, f = g.noise(11, 4, 0.6), g.noise(120, 3, 0.6)
        rib = (s - 0.5).abs().step(0.11, 0.03)
        col = g.ramp((t * 0.80 + (n - 0.5) * 0.45 + (f - 0.5) * 0.15).sat(), (0.02, dark), (0.40, base), (0.74, light), (1.0, tip))
        col = g.mix(rib * 0.40, col, dark)
        return dict(color=col, rough=(0.52 + (f - 0.5) * 0.2).sat(), height=rib * -0.0006 + f * 0.0004)
    return mats.define(name, 'leaf', fn)


moss_leaf('lf_moss', '#5f7f22', '#2f4310', '#93ae42', '#c3cf7c')


def fuzz(m, part, rng, count, cover, length=0.075, width=0.016, seed=0):
    """Moss standing off a mossy() surface. `cover(points, normals)` -> chance."""
    P, N, B = part.sample(count, rng, keep=lambda c, n: rng.random(len(c)) < cover(c, n))
    if len(P):
        k = rng.random(len(P)) < 0.82
        for sel, mat in ((k, 'fuzz_moss'), (~k, 'fuzz_moss_dry')):
            if sel.any():
                m.add(hairs(P[sel] - N[sel] * 0.01, N[sel], [b for b, y in zip(B, sel) if y], length, width, mat, rng, lean=(0, 0, 0.45), jitter=0.8))


def moss_shoots(rng, spots, h=0.13, leaves=18, mat='lf_moss', width=0.016):
    """Star-shaped moss plants, one part: narrow leaves all the way up short stems."""
    co, f, uv, ax = [], [], [], []
    for at, up, s in spots:
        up = unit(up)
        e = unit(np.cross(up, rng.normal(0, 1, 3)))
        g = np.cross(up, e)
        H = h * s
        for i in range(leaves):
            t = (i + 0.6) / leaves
            a = i * 2.4 + rng.normal(0, 0.2)
            out = e * math.cos(a) + g * math.sin(a)
            lift = 0.25 + 1.3 * t
            d = unit(out + up * lift)
            root = np.asarray(at) + up * H * t * 0.85
            L = H * (0.62 - 0.30 * t) * rng.uniform(0.85, 1.15)
            w = np.cross(up, out) * width * s * 0.5
            k = len(co)
            co += [root - w, root + w, root + d * L]
            f.append((k, k + 1, k + 2))
            uv.append(((0, 0), (width, 0), (width / 2, L)))
            ax += [0.10 * t, 0.10 * t, 0.10 * t + 0.08]
    return Part(co, f, uv, mat, aux=np.array(ax), density=0.6)


def bracket(at, out, r, rng, mat='bracket_top'):
    """Small shelf fungus growing out along `out`."""
    out = unit(v3(out[0], out[1], 0))
    e = np.cross(Z, out)
    n = 15
    a = np.linspace(-1.75, 1.75, n)
    wave = 1 + 0.06 * np.sin(a * 3.2 + rng.uniform(0, 6))
    g = []
    for k, z in ((0.0, 0.16), (0.35, 0.17), (0.70, 0.13), (0.93, 0.04), (1.0, -0.02), (0.90, -0.05), (0.40, -0.09), (0.0, -0.10)):
        g.append([np.asarray(at) + (out * math.cos(x) * k * w + e * math.sin(x) * k * w * 0.95) * r + Z * r * (z + 0.05 * math.sin(x * 3) * k) for x, w in zip(a, wave)])
    p = loft(np.array(g), mat, closed=False)
    if (p.vertex_normals()[n:2 * n, 2]).mean() < 0:
        p.flip()
    return p


def zoned(g):
    """Bracket fungus: silky bands, pale growing edge, creamy pores beneath."""
    s, t = g.span()
    n, f = g.noise(8, 4, 0.6), g.noise(80, 3, 0.6)
    k = t * 6.5 + (n - 0.5) * 1.4
    band = (k.fract() - 0.5).abs() * 2.0
    col = g.ramp(band * 0.55 + n * 0.45, (0.28, '#5a3a22'), (0.5, '#8d6a45'), (0.72, '#b89c74'))
    col = g.mix((t - 0.56).abs().step(0.07, 0.03), col, '#e6dcc2')
    col = g.mix(t.step(0.62, 0.66), col, g.ramp(f, (0.3, '#c9ba96'), (0.7, '#e8dfc6')))
    return dict(color=col, rough=0.75 + (f - 0.5) * 0.2, height=band * 0.006 + f * 0.003)


mats.define('bracket_top', 'fungus', zoned)


@asset('landmark_2', 'nature')
def mossy_twig():
    """A fallen branch end, grown over: moss on its back, shelves on its flank."""
    m, rng = Model('landmark_2', tris=(6000, 1500, 400), size=1024, ao=0.4), np.random.default_rng(323)
    P = np.array([(-1.92, -0.10, 0.33), (-1.2, 0.05, 0.31), (-0.3, 0.09, 0.34), (0.6, -0.03, 0.30), (1.3, -0.08, 0.27), (1.93, 0.06, 0.25)])
    n, S = 30, 18
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    t = np.linspace(0, 1, n)
    p = curve(s, P, t * s[-1])
    r = np.interp(t, [0, 0.27, 0.33, 0.40, 0.62, 0.68, 0.75, 1], [0.355, 0.33, 0.375, 0.32, 0.30, 0.33, 0.275, 0.25])
    _, A, U = frames(p)
    a = np.linspace(0, TAU, S, endpoint=False)
    g = np.array([p[i] + r[i] * (np.cos(a)[:, None] * A[i] + np.sin(a)[:, None] * U[i]) for i in range(n)])
    log = loft(g, 'log_bark')
    nn = log.vertex_normals()
    log.co = log.co + nn * (0.050 * fbm(log.co * (0.7, 2.2, 2.2), 2.4, 4, 3) + 0.020 * fbm(log.co, 9, 2, 4))[:, None]
    m.add(log)
    # Broken ends: a dished face of pale wood with splinters standing out of it.
    for e, sgn in ((0, -1), (n - 1, 1)):
        ring = log.co[e * S:(e + 1) * S]
        ring[:, 0] += sgn * (0.13 * fbm(ring, 3.2, 3, 31 + e) + 0.16 * np.cos(a - 1.1 - e) + rng.normal(0, 0.03, S))
        log.co[e * S:(e + 1) * S] = ring
        c = ring.mean(0)
        face = [ring, c + (ring - c) * 0.86 + (sgn * 0.02, 0, 0)]
        for k in (0.60, 0.32):
            q = c + (ring - c) * k
            q[:, 0] += sgn * (0.02 + rng.normal(0, 0.055, S))
            face.append(q)
        face.append(np.repeat((c - (sgn * 0.05, 0, 0))[None], S, 0))
        f = loft(np.array(face), 'wood_torn', density=0.7)
        m.add(f if sgn > 0 else f.flip())
        long = int(np.argmax(sgn * ring[:, 0]))                          # the side that tore out last
        for k in range(5):
            j = (long + rng.integers(-3, 4)) % S
            q = c + (ring[j] - c) * rng.uniform(0.45, 0.9)
            tip = q + v3(sgn * rng.uniform(0.05, 0.24), rng.normal(0, 0.05), rng.normal(0.0, 0.05))
            w = spike(q - (sgn * 0.10, 0, 0), tip, rng.uniform(0.04, 0.085), 'wood_torn', 5, rings=3, power=0.6, lod=1)
            w.co = q + (w.co - q) * (1, 1, 0.45) if k % 2 else q + (w.co - q) * (1, 0.45, 1)
            m.add(w)
    # Stubs of side twigs.
    for x, az, el, L, q in ((-0.82, 70, 34, 0.62, 0.115), (0.63, -62, 22, 0.70, 0.105), (0.55, 100, 60, 0.42, 0.085)):
        i = int(np.argmin(np.abs(p[:, 0] - x)))
        d = way(az) * math.cos(math.radians(el)) + Z * math.sin(math.radians(el))
        k = stick(p[i] + d * r[i] * 0.6, p[i] + d * (r[i] + L), q, 'log_bark', rng, 0.10, 0.72, 9, 6)
        m.add(k)
        tip = p[i] + d * (r[i] + L)
        for _ in range(3):
            m.add(spike(tip - d * 0.05, tip + d * rng.uniform(0.05, 0.13) + rng.normal(0, 0.03, 3), 0.035, 'wood_torn', 4, rings=3, lod=1))
    # Shelf fungi low on one flank and a few on the other.
    for x, az, z, q in ((-0.45, -88, 0.02, 0.29), (-0.10, -92, 0.13, 0.23), (0.16, -86, -0.02, 0.18), (-0.72, -90, 0.12, 0.17), (1.12, 92, 0.06, 0.21), (1.36, 90, -0.03, 0.15)):
        i = int(np.argmin(np.abs(p[:, 0] - x)))
        h = np.clip(z / r[i], -0.9, 0.9)
        m.add(bracket(v3(x, p[i, 1], p[i, 2] + z) + way(az) * r[i] * math.sqrt(1 - h * h) * 0.90, way(az), q, rng))
    on = lambda c, nrm: smooth((nrm[:, 2] - 0.15 + 0.55 * fbm(c, 1.6, 3, 9)) / 0.5) * (np.abs(c[:, 0]) < 1.85)
    fuzz(m, log, rng, 950, on, 0.085, 0.020)
    P_, N_, _ = log.sample(26, rng, keep=lambda c, nrm: (nrm[:, 2] > 0.45) & (fbm(c, 1.6, 3, 9) > 0.0) & (np.abs(c[:, 0]) < 1.7))
    m.add(moss_shoots(rng, [(a_, b_ + Z * 0.8, rng.uniform(0.8, 1.5)) for a_, b_ in zip(P_, N_)], 0.16, 16, width=0.022))
    for i in range(9):
        x = rng.uniform(-1.8, 1.8)
        q = chunk(rng.uniform(0.05, 0.10), 'bark_pine', rng, 8, 0.08, 6, 4)
        m.add(low_on(q.scale(1.3, 0.8, 0.5).turn(Z, rng.uniform(0, 360))).move(x, rng.choice([-1, 1]) * rng.uniform(0.36, 0.48), 0).set(lod=1))
    return m


@asset('landmark_3', 'nature')
def mossy_stone():
    """A boulder, to an ant: grey stone under a cushion of moss, grass at its foot."""
    m, rng = Model('landmark_3', tris=(6000, 1500, 400), size=1024, ao=0.5), np.random.default_rng(337)
    q = chunk((1.36, 1.22, 1.02), 'boulder', rng, 15, 0.055, 40, 24, 0.0, (0.66, 0.93))
    q.co = q.co * (1 + 0.075 * fbm(q.co, 1.1, 4, 21) + 0.022 * fbm(q.co, 5, 3, 22))[:, None]
    q.turn((1, 0.4, 0), 9).turn(Z, 20)
    q.move(0, 0, -q.co[:, 2].min() - 0.32)
    q.co[:, 2] = np.maximum(q.co[:, 2], -0.06)
    m.add(q)
    for x, y, r, h in ((1.18, -0.72, 0.27, 0.20), (-1.20, -0.62, 0.22, 0.15), (0.35, -1.30, 0.17, 0.12), (-0.98, 0.98, 0.25, 0.17), (1.28, 0.42, 0.14, 0.11), (-0.35, -1.28, 0.12, 0.09)):
        m.add(low_on(chunk((r, r * 0.85, h), 'st_bare', rng, 11, 0.07, 12, 7, 0.05, (0.62, 0.92)).turn(Z, rng.uniform(0, 360)), h * 0.25).move(x, y, 0))
    on = lambda c, nrm: smooth((nrm[:, 2] - 0.10 + 0.5 * fbm(c, 1.3, 3, 9)) / 0.6)
    fuzz(m, q, rng, 1100, on, 0.10, 0.024)
    P_, N_, _ = q.sample(34, rng, keep=lambda c, nrm: (nrm[:, 2] > 0.4) & (fbm(c, 1.3, 3, 9) > -0.1))
    m.add(moss_shoots(rng, [(a_, b_ + Z * 0.9, rng.uniform(0.8, 1.6)) for a_, b_ in zip(P_, N_)], 0.17, 16, width=0.024))
    same = Shared()
    for i, (x, y) in enumerate(((-1.05, -0.95), (0.95, -1.05), (1.22, 0.86), (-1.28, 0.42))):
        for k in range(5):
            az = math.degrees(math.atan2(y, x)) + rng.normal(0, 45)
            b, side = arch((x + rng.normal(0, 0.06), y + rng.normal(0, 0.06), 0), az, rng.uniform(0.7, 1.35), rng.uniform(4, 22), rng.uniform(60, 115), 1.4, 9, swing=rng.normal(0, 20))
            m.add(same(('grass', i % 2, k % 3), ribbon(b, BLADE * 0.062, ('gr_soft', 'gr_old')[i % 2], side, 6, 2, 0.4, rng.normal(0, 40), sway=(0, 0.55), bow=1.5)))
    m.add(scrap_leaf(rng, 0.36, 'lf_dead', 0.3).turn(Z, 40).move(-0.70, -1.12, 0.02), scrap_leaf(rng, 0.30, 'lf_dead_red', 0.4).turn(Z, 200).move(0.70, 1.16, 0.02))
    return m


def cap_skin(name, base, dark, light, rim, mid):
    """Mushroom cap: darker eye, radial fibres, small pressed scales, paler margin."""
    def fn(g):
        s, t = g.span()                                                 # t runs from the crown over the rim
        n, f = g.noise(3.2, 5, 0.6), g.noise(70, 4, 0.64)
        fib = g.noise(1, 4, 0.62, vec=g.vec(s * 70.0, t * 4.0, 1.0))
        col = g.ramp(n * 0.45 + fib * 0.40 + f * 0.15, (0.30, dark), (0.5, base), (0.72, light))
        col = g.mix((t + (n - 0.5) * 0.12).step(0.38, 0.04) * 0.75, col, mid)
        col = g.mix((t + (fib - 0.5) * 0.08).step(0.78, 0.96) * 0.75, col, rim)
        d = g.cells(17, vec=drift(g, 0.05, 20.0))
        sc = d.step(0.36, 0.22) * t.step(0.75, 0.30) * (n - 0.42).step(0.0, 0.1)
        col = g.mix(sc * 0.65, col, mid)
        wet = (g.noise(2.0, 3, 0.5, seed=4) - 0.5).step(-0.04, 0.10)
        return dict(color=col, rough=(0.34 + wet * 0.28 + (f - 0.5) * 0.15 + sc * 0.2).sat(), height=fib * 0.006 + sc * 0.010 + n * 0.02)
    return mats.define(name, 'fungus', fn)


def gills(name, base, dark, count=64):
    def fn(g):
        s, t = g.span()
        n = g.noise(10, 4, 0.6)
        k = ((s * count).fract() - 0.5).abs() * 2.0
        half = ((s * count + 0.5).fract() - 0.5).abs() * 2.0
        k = k.max(half * t.step(0.52, 0.48))                            # short gills between the long ones
        col = g.ramp(k * 0.75 + n * 0.25, (0.18, dark), (0.85, base))
        return dict(color=col, rough=0.75, height=k * 0.03)
    return mats.define(name, 'fungus', fn)


cap_skin('cap_honey', '#9a6730', '#683f18', '#c4924f', '#d9b67c', '#4f2c12')
cap_skin('cap_young', '#8a5526', '#59320f', '#b07a3c', '#c99c60', '#442409')
gills('gills', '#d8c3a0', '#7d5f40')


def stem_skin(g):
    s, t = g.span()
    n, f = g.noise(5, 5, 0.62), g.noise(75, 4, 0.64)
    fib = g.noise(1, 5, 0.62, vec=g.vec(s * 26.0, t * 3.0, 4.0))
    col = g.ramp(fib * 0.55 + n * 0.30 + f * 0.15, (0.30, '#9c8259'), (0.5, '#cdb78f'), (0.72, '#ece0c4'))
    col = g.mix((t + (n - 0.5) * 0.3).step(0.55, 0.05) * 0.8, col, '#6b4526')
    fl = (g.cells(15, vec=g.stretch(1, 1, 0.45)).step(0.34, 0.24)) * (n - 0.40).step(0.0, 0.1) * t.step(0.80, 0.70)
    col = g.mix(fl * 0.55, col, '#8d6438')
    return dict(color=col, rough=0.72 + (f - 0.5) * 0.2, height=fib * 0.012 + fl * 0.010)


mats.define('mush_stem', 'fungus', stem_skin)
mats.earth('forest_soil', '#4b3625', '#22160d', '#775a3e', grain=17, bits='#a9977a', height=1.2)


def mushroom(at, top, r, hood, rng, same, young=False, ring=True):
    """Stem from `at` to `top`, cap of radius r. `hood` 0 = flat, 1 = bell."""
    at, top = np.asarray(at, float), np.asarray(top, float)
    H = np.linalg.norm(top - at)
    w = r * (0.23 if not young else 0.34)
    mid = (at + top) / 2 + rng.normal(0, 0.04, 3) * H
    path = np.array([at - (0, 0, 0.06), at * 0.75 + mid * 0.25 + (0, 0, 0.02), mid, top])
    out = [tube(path, [w * 1.75, w * 1.22, w, w * 1.05], 'mush_stem', 11, 10, close=False)]
    S = 24 if r > 0.3 else 16
    a = np.linspace(0, TAU, S, endpoint=False)
    rim = 1 + 0.035 * np.sin(a * 3 + rng.uniform(0, 6)) + 0.02 * np.sin(a * 7 + rng.uniform(0, 6))
    prof = [(0.0, 0.42), (0.18, 0.41), (0.40, 0.355), (0.62, 0.27), (0.80, 0.165), (0.93, 0.05), (0.995, -0.055), (0.985, -0.10)]
    z = lambda x, y: (y * (0.75 + 1.05 * hood) - (0.35 * hood) * x ** 3) * r
    cap = loft(np.array([np.stack([np.cos(a) * x * r * (1 + (rim - 1) * x), np.sin(a) * x * r * (1 + (rim - 1) * x), np.full(S, z(x, y)) + r * 0.05 * x * np.sin(a * 3 + 1)], 1) for x, y in prof]), 'cap_young' if young else 'cap_honey')
    if cap.vertex_normals()[0, 2] < 0:
        cap.flip()
    under = [(0.985, -0.10), (0.90, -0.03), (0.55, 0.12), (0.24, 0.17), (0.20, 0.10)]
    gl = loft(np.array([np.stack([np.cos(a) * x * r * (1 + (rim - 1) * x), np.sin(a) * x * r * (1 + (rim - 1) * x), np.full(S, z(x, y)) + r * 0.05 * x * np.sin(a * 3 + 1)], 1) for x, y in under]), 'gills')
    if gl.vertex_normals()[S:2 * S, 2].mean() > 0:
        gl.flip()
    d = unit(top - mid)
    ax = np.cross(Z, d)
    k = math.degrees(math.acos(np.clip(d[2], -1, 1)))
    for q in (cap, gl):
        if np.linalg.norm(ax) > 1e-6:
            q.turn(ax, k)
        q.move(top - d * z(0.2, 0.10))
        out.append(q)
    if ring and r > 0.25:
        c = mid * 0.45 + top * 0.55
        n = 14
        b = np.linspace(0, TAU, n, endpoint=False)
        e = unit(np.cross(d, (1, 0.2, 0)))
        f = np.cross(d, e)
        g = [c + (np.cos(b)[:, None] * e + np.sin(b)[:, None] * f) * w * x + d * (y * w + 0.10 * w * np.sin(b * 4)[:, None] * (x > 1.2)) for x, y in ((0.95, 0.25), (1.35, 0.05), (1.75, -0.45), (1.60, -0.50), (0.95, -0.05))]
        out.append(loft(np.array(g), 'mush_stem').flip())
        if out[-1].vertex_normals()[n:2 * n] @ d @ np.ones(n) < 0:
            out[-1].flip()
    return out


@asset('landmark_4', 'nature')
def mushrooms():
    """A clump of honey-brown mushrooms, old and young, from one mossy foot."""
    m, rng = Model('landmark_4', tris=(6000, 1500, 400), size=1024, ao=0.45), np.random.default_rng(349)
    same = Shared()
    for at, top, r, hood, young in (((0.05, 0.10), (0.14, 0.22, 1.52), 0.60, 0.25, False), ((-0.16, 0.02), (-0.46, -0.16, 1.13), 0.47, 0.40, False),
                                    ((0.16, -0.08), (0.50, -0.38, 0.83), 0.40, 0.45, False), ((-0.10, 0.20), (-0.44, 0.52, 0.86), 0.33, 0.55, False),
                                    ((0.02, -0.16), (-0.05, -0.62, 0.50), 0.245, 0.75, True), ((0.24, 0.18), (0.66, 0.36, 0.52), 0.215, 0.85, True),
                                    ((-0.28, -0.12), (-0.62, -0.50, 0.33), 0.16, 0.95, True), ((0.22, -0.24), (0.36, -0.68, 0.24), 0.13, 1.0, True)):
        m.add(mushroom((*at, 0.05), top, r, hood, rng, same, young))
    from instar.props import soil
    base = soil([(0.98, -0.03), (0.90, 0.03), (0.66, 0.12), (0.40, 0.19), (0.18, 0.21), (0, 0.21)], 'forest_soil', rng, 30, 11, 0.05, 3.0, squash=0.92, density=0.6)
    m.add(base)
    on = lambda c, nrm: smooth((0.15 + fbm(c, 1.9, 3, 4)) / 0.5) * (np.hypot(c[:, 0], c[:, 1]) < 0.93)
    fuzz(m, base, rng, 520, on, 0.085, 0.020)
    P_, N_, _ = base.sample(30, rng, keep=lambda c, nrm: (fbm(c, 1.9, 3, 4) > -0.05) & (np.hypot(c[:, 0], c[:, 1]) < 0.9))
    m.add(moss_shoots(rng, [(a_, b_ + Z, rng.uniform(0.8, 1.5)) for a_, b_ in zip(P_, N_)], 0.14, 14, width=0.020))
    m.add(scrap_leaf(rng, 0.27, 'lf_dead', 0.3).turn(Z, 70).move(0.62, -0.50, 0.09), scrap_leaf(rng, 0.24, 'lf_dead_red', 0.3).turn(Z, 10).move(-0.72, 0.20, 0.08))
    return m


# ------------------------------------------------------------------ the great stump
# Its rim stands in pieces round the middle of one map: bark outside (+X), torn wood inside.

def thick_bark(g, axis=2):
    """Old bark with its grain along `axis`: long plates that interlace, black furrows, moss from below."""
    nz, z = g.normal()[2], g.xyz()[2]
    along = lambda a, b, vec: g.stretch(*[b if i == axis else a for i in range(3)], vec=vec)
    p = drift(g, 0.42, 1.5)
    fine, big = g.noise(85, 4, 0.68), g.noise(1.5, 5, 0.6, seed=2)
    grain = g.noise(1, 6, 0.65, 0.3, vec=along(20, 2.6, p))
    plate = g.cells(1, 'DISTANCE_TO_EDGE', vec=along(4.2, 0.85, p))
    tone = g.cells(1, out='Color', vec=along(4.2, 0.85, p))
    flake = g.cells(1, 'DISTANCE_TO_EDGE', vec=along(10, 4.4, p)).step(0.0, 0.10)
    ridge = plate.step(0.015, 0.20)
    col = g.ramp(grain * 0.52 + big * 0.22 + fine * 0.16 + tone * 0.12, (0.32, '#2e2016'), (0.5, '#66503b'), (0.70, '#a48c70'))
    col = g.mix(flake.inv() * ridge * 0.55, col, '#2a1c12')
    col = g.mix(ridge.inv() * 0.88, col, '#140c07')
    h = ridge * 0.075 + flake * ridge * 0.016 + grain * 0.018 + fine * 0.004
    # Crusts of lichen keep to the ridges.
    for sc, on_, ca, cb, sd in ((5.2, 0.30, '#8f9a7c', '#c5ccb0', 3.0), (7.5, 0.10, '#a8853a', '#d6b65a', 6.0)):
        q = drift(g, 0.22, 9.0, seed=sd)
        d = g.cells(sc, vec=q)
        disc = (d + (fine - 0.5) * 0.35).step(0.40, 0.26) * (g.cells(sc, out='Color', vec=q) - (1.0 - on_)).step(0.0, 0.01) * (big - 0.44).step(0.0, 0.08) * ridge
        col = g.mix(disc * 0.8, col, g.ramp(fine * 0.5 + d, (0.18, ca), (0.55, cb)))
        h = h + disc * 0.006
    col = g.mix(g.ao(0.25).step(0.2, 0.95).inv() * 0.7, col, '#1a1009')
    tuft, fuzz = g.noise(12, 4, 0.62, seed=8), g.noise(110, 4, 0.72, seed=6)
    m = (nz * 0.50 + (0.62 - z).step(-0.35, 0.75) * 0.55 + g.noise(1.6, 5, 0.62, seed=5) * 0.95 + (tuft - 0.5) * 0.55 + (fuzz - 0.5) * 0.16 - 0.98).step(0.0, 0.08)
    young = g.ramp(fuzz * 0.60 + tuft * 0.42, (0.36, '#1d280a'), (0.52, '#475d1a'), (0.70, '#8a9c3c'))
    old = g.ramp(fuzz * 0.60 + tuft * 0.42, (0.36, '#2a240e'), (0.52, '#645a22'), (0.70, '#a5964a'))
    col = g.mix(m, col, g.mix((g.noise(2.6, 4, 0.6, seed=12) - 0.50).step(0.0, 0.10) * 0.75, young, old))
    return dict(color=col, rough=g.math('ADD', (0.86 + (fine - 0.5) * 0.18) * m.inv(), m * 0.95).sat(), height=h + m * (0.02 + tuft * 0.06 + fuzz * 0.02))


def stump_heart(g):
    """Heartwood laid bare: long fibres, pale where it tore, red-brown and split into cubes where the rot is in."""
    z = g.xyz()[2]
    p = drift(g, 0.22, 1.4)
    fine, big = g.noise(95, 4, 0.66), g.noise(1.3, 5, 0.6, seed=3)
    fib = g.noise(1, 6, 0.66, 0.35, vec=g.stretch(26, 26, 1.1, vec=p))
    rot_ = (big * 1.1 + (1.0 - z) * 0.22 - 0.58).step(0.0, 0.16)
    split = g.cells(1, 'DISTANCE_TO_EDGE', vec=g.stretch(3.4, 3.4, 0.26, vec=p)).step(0.055, 0.0)
    cube = g.cells(1, 'DISTANCE_TO_EDGE', vec=g.stretch(4.6, 4.6, 3.6, vec=p))
    tone = g.cells(1, out='Color', vec=g.stretch(4.6, 4.6, 3.6, vec=p))
    crack = cube.step(0.045, 0.0) * rot_
    pale = g.ramp(fib * 0.66 + big * 0.18 + fine * 0.16, (0.32, '#5c3d22'), (0.5, '#a17a4d'), (0.70, '#d8b684'))
    red = g.ramp(fib * 0.44 + tone * 0.34 + fine * 0.2, (0.26, '#38190b'), (0.5, '#73401f'), (0.76, '#a86c3c'))
    col = g.mix(rot_, pale, red)
    grey = (g.noise(2.2, 5, 0.62, seed=9) - 0.5).step(0.0, 0.14)
    col = g.mix(grey * 0.40, col, '#8f8069')
    col = g.mix(split * 0.8, col, '#1d1008')
    col = g.mix(crack * 0.65, col, '#180c05')
    col = g.mix(g.ao(0.25).step(0.2, 0.95).inv() * 0.6, col, '#1d1008')
    return dict(color=col, rough=0.85 + (fine - 0.5) * 0.2, height=fib * 0.030 - split * 0.05 - crack * 0.045 + tone * rot_ * 0.03 + fine * 0.004)


mats.define('stump_bark', 'fibre', thick_bark)
mats.define('root_bark', 'fibre', lambda g: thick_bark(g, 0))
mats.define('stump_heart', 'fibre', stump_heart)
mats.bark('stump_pale', '#b18c5c', '#6a4826', '#dcc095', scale=1.7, axis=2, rough=0.85)
RIM = 11.0                                                              # radius of the whole ring, in tiles


def stump_wall(name, seed, tall, roots, shelves=(), cover=0.4, tris=(9000, 2300, 650)):
    """One stretch of the rim, 4.9 tiles along Y, splintered along the top."""
    m, rng = Model(name, tris=tris, size=1024, ao=0.6), np.random.default_rng(seed)
    n, half = 76, 2.45
    u = np.linspace(-1, 1, n)
    line = np.stack([u * half, 0 * u, 0 * u], 1)
    top = tall * (1 - 0.62 * np.abs(u) ** 5) * (0.74 + 0.42 * fbm(line, 0.75, 2, seed))
    for _ in range(17):                                                 # where the fibres tore, one long side each
        a, w, h = rng.uniform(-0.95, 0.95), rng.uniform(0.05, 0.17), rng.uniform(0.08, 0.27) * tall
        d = (u - a) / w
        top += h * np.clip(1 - np.where(d < 0, -d * rng.uniform(0.5, 2.2), d * rng.uniform(0.5, 2.2)), 0, 1) ** 1.2
    top = np.maximum(top, 0.16 * tall)
    foot = sum(np.exp(-((u - y / half) / 0.15) ** 2) for y, _ in roots)

    def face(side):
        rows = 17
        k = np.linspace(0, 1, rows) ** 0.85
        g = np.zeros((rows, n, 3))
        for i, v in enumerate(k):
            z = -0.30 + (top + 0.30) * v
            up = np.clip(z / np.maximum(top, 0.1), 0, 1)
            thick = (0.10 + 0.74 * (1 - up) ** 1.15) * (1 - np.abs(u) ** 9)
            q = np.stack([u * half + 40 * side, 0 * u, z * 0.26], 1)
            if side > 0:
                furrow = 1 - np.abs(fbm(q, 2.7, 3, seed + 3)) * 3.2
                off = thick * 0.5 + (0.115 * furrow + 0.10 * fbm(q, 0.9, 2, seed + 4)) * np.clip(4 * (1 - up), 0, 1)
                off += (0.16 + 0.62 * foot) * np.exp(-np.maximum(z, 0) / 0.42) * (1 - np.abs(u) ** 9)
            else:
                off = -thick * 0.5 - (0.10 * fbm(q, 2.2, 3, seed + 5) + 0.09 * fbm(q * (1, 1, 3), 1.1, 2, seed + 6)) * np.clip(4 * (1 - up), 0, 1)
                off -= (0.20 + 0.22 * fbm(q, 1.3, 2, seed + 7)) * np.exp(-np.maximum(z, 0) / 0.26) * (1 - np.abs(u) ** 9)
            r = RIM + off * (1 - np.abs(u) ** 12)
            a = u * half / RIM
            g[i] = np.stack([r * np.cos(a) - RIM, r * np.sin(a), z], 1)
        return g
    out, inn = face(1), face(-1)
    inn[-1] = out[-1] = (out[-1] + inn[-1]) / 2

    def skin(g, mat):
        """Loft whose texture runs straight up the wall, however ragged its top is."""
        q = loft(g, mat, closed=False)
        x, y = u * half, np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(g, axis=0), axis=2).mean(1))])
        q.uv = [np.array([(x[j], y[i]), (x[j + 1], y[i]), (x[j + 1], y[i + 1]), (x[j], y[i + 1])]) for i in range(len(g) - 1) for j in range(n - 1)]
        return q
    bark = skin(out, 'stump_bark')
    if bark.vertex_normals()[n * 8:n * 9, 0].mean() < 0:
        bark.flip()
    wood = skin(inn, 'stump_heart')
    if wood.vertex_normals()[n * 8:n * 9, 0].mean() > 0:
        wood.flip()
    m.add(bark, wood)
    # Long splinters that stayed standing.
    for _ in range(12):
        j = int(rng.integers(5, n - 5))
        at, h = out[-1, j], rng.uniform(0.10, 0.27) * tall ** 0.6
        w = spike(at - (rng.uniform(-0.02, 0.10), 0, h * 0.9), at + (rng.normal(-0.03, 0.05), rng.normal(0, 0.06), h), rng.uniform(0.06, 0.13), 'stump_pale', 6, rings=5, power=0.6, lod=1)
        w.co = at + (w.co - at) * (0.42, 1, 1)
        m.add(w)
    # Roots run out from the buttresses and dive into the soil.
    for y, L in roots:
        a = y / RIM
        d, e = v3(math.cos(a), math.sin(a), 0), v3(-math.sin(a), math.cos(a), 0)
        o = d * (RIM + 0.30) - (RIM, 0, 0)
        b = rng.normal(0, 0.20)
        t = tube([o + Z * 0.30, o + d * L * 0.33 + e * b * 0.4 + Z * 0.20, o + d * L * 0.68 + e * b + Z * 0.08, o + d * L + e * b * 1.9 - Z * 0.14], [0.40, 0.30, 0.20, 0.07], 'root_bark', 11, 15)
        t.deform(lambda c: c + fbm(c * (0.6, 2, 2), 2.4, 3, seed + 9)[:, None] * 0.075 * unit(c - o * (1, 1, 0) + 1e-6))
        m.add(t)
        P_, N_, _ = t.sample(9, rng, keep=lambda c, nrm: nrm[:, 2] > 0.55)
        if len(P_):
            m.add(moss_shoots(rng, [(a_, b_ + Z * 0.8, rng.uniform(0.8, 1.6)) for a_, b_ in zip(P_, N_)], 0.16, 13, width=0.022))
    for y, z, r in shelves:
        i, j = int(np.argmin(np.abs(out[:, n // 2, 2] - z))), int(np.argmin(np.abs(out[8, :, 1] - y)))
        i = int(np.argmin(np.abs(out[:, j, 2] - z)))
        a = y / RIM
        m.add(bracket(out[i, j] - v3(0.06, 0, 0), (math.cos(a), math.sin(a), 0), r, rng))
    # Moss climbs the bark from the damp side and sits on every ledge.
    on = lambda c, nrm: smooth((nrm[:, 2] * 0.9 - 0.10 + cover * np.exp(-np.maximum(c[:, 2], 0) / 0.7) + 0.55 * fbm(c, 1.1, 3, 9)) / 0.5) * (c[:, 2] > 0.02)
    fuzz(m, bark, rng, 900, on, 0.095, 0.022)
    # What has crumbled off lies at the foot.
    for i in range(13):
        sd = 1 if i % 3 else -1
        a = rng.uniform(-0.9, 0.9) * half / RIM
        q = chunk(rng.uniform(0.06, 0.15), 'bark_pine' if sd > 0 else 'stump_pale', rng, 8, 0.08, 6, 4)
        r = RIM + sd * rng.uniform(0.62, 1.05)
        m.add(low_on(q.scale(1.5, 0.8, 0.5).turn(Z, rng.uniform(0, 360))).move(r * math.cos(a) - RIM, r * math.sin(a), 0).set(lod=1))
    return m


for name_, fn_ in (('landmark_5', lambda: stump_wall('landmark_5', 511, 2.75, ((-1.25, 1.7), (0.85, 2.1)), ((0.1, 0.95, 0.36), (0.42, 1.22, 0.27), (-0.22, 1.42, 0.20), (-1.7, 0.8, 0.22)))),
                   ('landmark_6', lambda: stump_wall('landmark_6', 527, 1.85, ((-0.35, 2.0), (1.55, 1.5)), ((-1.3, 0.75, 0.33), (-1.62, 1.02, 0.24), (0.75, 0.9, 0.22)), 0.55)),
                   ('landmark_7', lambda: stump_wall('landmark_7', 541, 0.95, ((-1.5, 1.4), (0.35, 1.7)), ((1.35, 0.42, 0.22),), 0.8, (7500, 2000, 600)))):
    fn_.__doc__ = 'A stretch of the great stump\'s rim.'
    asset(name_, 'nature')(fn_)


@asset('landmark_8', 'nature')
def stump_root():
    """A root of the great stump, thick as a hall, running out along +X and into the soil."""
    m, rng = Model('landmark_8', tris=(6000, 1500, 420), size=1024, ao=0.5), np.random.default_rng(557)
    P = np.array([(-2.7, 0.0, 0.42), (-1.7, 0.16, 0.34), (-0.6, 0.10, 0.24), (0.5, -0.20, 0.20), (1.5, -0.12, 0.06), (2.4, 0.22, -0.16)])
    t = tube(P, [0.60, 0.50, 0.42, 0.33, 0.24, 0.10], 'root_bark', 18, 34)
    t.co = t.co + t.vertex_normals() * (0.075 * fbm(t.co * (0.6, 2.0, 2.0), 1.9, 4, 3) + 0.022 * fbm(t.co, 8, 2, 4))[:, None]
    m.add(t)
    for at, az, L, r in (((-0.9, 0.35, 0.18), 58, 1.5, 0.20), ((0.35, -0.42, 0.12), -52, 1.3, 0.16), ((-1.9, -0.3, 0.2), -70, 1.1, 0.17)):
        d, o = way(az), np.asarray(at, float)
        q = tube([o - d * 0.25, o + d * L * 0.4 + Z * 0.02, o + d * L * 0.75 - Z * 0.06, o + d * L - Z * 0.24], [r, r * 0.85, r * 0.55, r * 0.2], 'root_bark', 9, 11)
        q.deform(lambda c: c + fbm(c, 3.0, 2, 8)[:, None] * 0.05)
        m.add(q)
    on = lambda c, nrm: smooth((nrm[:, 2] - 0.22 + 0.55 * fbm(c, 1.5, 3, 9)) / 0.5) * (c[:, 2] > 0.05)
    fuzz(m, t, rng, 1000, on, 0.09, 0.021)
    P_, N_, _ = t.sample(30, rng, keep=lambda c, nrm: (nrm[:, 2] > 0.5) & (fbm(c, 1.5, 3, 9) > 0.0) & (c[:, 2] > 0.1))
    m.add(moss_shoots(rng, [(a_, b_ + Z * 0.8, rng.uniform(0.8, 1.6)) for a_, b_ in zip(P_, N_)], 0.17, 16, width=0.023))
    m.add(bracket(v3(-1.15, 0.52, 0.36), way(96), 0.24, rng), bracket(v3(-0.82, 0.47, 0.44), way(92), 0.17, rng))
    m.add(scrap_leaf(rng, 0.34, 'lf_dead', 0.3).turn(Z, 40).move(-1.3, -0.95, 0.03), scrap_leaf(rng, 0.28, 'lf_dead_red', 0.4).turn(Z, 200).move(0.9, 0.55, 0.03))
    return m


# ------------------------------------------------------------------ clutter


def bit(name, tris=(300, 100, 40), seed=0):
    return Model(name, tris=tris, size=256), np.random.default_rng(seed)


quartz('st_grey', '#7b7469', '#47433c', '#a9a193', vein='#c4b89e', rough=0.42, frost=0.5, veins=0.7)
quartz('st_tan', '#9a7a55', '#604630', '#c4a680', vein='#7c4a28', rough=0.40, frost=0.5, veins=0.5)
quartz('st_dark', '#4a4643', '#262422', '#77716a', vein='#a59c8c', rough=0.34, frost=0.4, veins=0.6)
quartz('q_amber', '#c08a45', '#7d4f20', '#e3bd80', vein='#8a4a1c', rough=0.14, frost=0.3, veins=0.3)
stem('nd_brown', '#8b5a30', '#5a3518', '#bb8d58', ribs=3, rough=0.42, foot='#4a2a14', kind='fibre')
stem('nd_green', '#7d7a35', '#4f5220', '#aaa35c', ribs=3, rough=0.42, foot='#5b3d1c', kind='fibre')


def grain_model(name, seed, r, mat, planes=8, soft=0.06):
    m, rng = bit(name, (100, 60, 30), seed)
    m.add(low_on(chunk(r, mat, rng, planes, soft, 8, 5, 0.03, (0.55, 0.92)), r[2] * 0.15))
    return m


def pebble_model(name, seed, r, mat, planes=10, soft=0.12):
    m, rng = bit(name, (200, 90, 40), seed)
    m.add(low_on(chunk(r, mat, rng, planes, soft, 13, 8, 0.05, (0.66, 0.95)), r[2] * 0.22))
    return m


for name_, fn_ in (('c_grain0', lambda: grain_model('c_grain0', 401, (0.052, 0.043, 0.038), 'q_glass')),
                   ('c_grain1', lambda: grain_model('c_grain1', 402, (0.040, 0.034, 0.028), 'q_amber')),
                   ('c_grain2', lambda: grain_model('c_grain2', 403, (0.032, 0.030, 0.024), 'st_dark')),
                   ('c_pebble0', lambda: pebble_model('c_pebble0', 411, (0.170, 0.130, 0.085), 'st_grey')),
                   ('c_pebble1', lambda: pebble_model('c_pebble1', 414, (0.105, 0.088, 0.066), 'st_tan')),
                   ('c_pebble2', lambda: pebble_model('c_pebble2', 419, (0.140, 0.112, 0.052), 'st_dark', 8, 0.05))):
    asset(name_, 'clutter')(fn_)


def lying(rng, L, sag=0.05, bend=0.10, n=5, z=0.03):
    """Path of something thin that lies on the ground along X, touching it here and there."""
    x = np.linspace(-L / 2, L / 2, n)
    return np.stack([x, bend * L * (0.25 - (x / L) ** 2) * rng.choice([-1, 1]) + rng.normal(0, 0.012, n), z + sag * np.abs(np.sin(np.linspace(0.2, 2.8, n) + rng.normal(0, 0.2)))], 1)


@asset('c_needle0', 'clutter')
def needle_pair():
    """Pine needles, still joined at the sheath."""
    m, rng = bit('c_needle0', (200, 90, 36), 421)
    a = v3(-0.72, 0, 0.035)
    for sd, mat, L, up in ((-1, 'nd_brown', 1.46, 0.05), (1, 'nd_brown', 1.40, 0.10)):
        t = np.linspace(0, 1, 6)
        p = a + np.stack([t * L, sd * (0.02 + 0.20 * t ** 1.6), up * np.sin(math.pi * t ** 0.8) * 1.0 + 0.0 * t], 1)
        m.add(slim(tube(p, [0.024, 0.029, 0.028, 0.024, 0.006], mat, 5, 8, flat=0.7)))
    m.add(tube([a - (0.05, 0, 0), a + (0.05, 0, 0.004), a + (0.16, 0, 0.012)], [0.036, 0.047, 0.036], 'bark_pine', 6, 5))
    return m


@asset('c_needle1', 'clutter')
def needle_single():
    m, rng = bit('c_needle1', (120, 60, 24), 424)
    m.add(slim(tube(lying(rng, 1.25, 0.05, 0.22), [0.030, 0.029, 0.027, 0.022, 0.006], 'nd_green', 5, 10, flat=0.7)))
    return m


def twig_model(name, seed, L, r, stubs, mat='bark_pine'):
    m, rng = bit(name, (300, 110, 44), seed)
    p = lying(rng, L, r * 0.5, 0.16, 5, r * 0.85)
    p[1:-1] += rng.normal(0, r * 0.7, (3, 3)) * (1, 1, 0.3)
    t = tube(p, r * np.array([1.05, 0.95, 1.1, 0.9, 0.8]), mat, 7, 11)
    t.deform(lambda c: c + fbm(c, 1.2 / r, 2, seed)[:, None] * r * 0.16)
    m.add(t)
    for x, az, k in stubs:
        q = np.array([np.interp(x, [0, 0.25, 0.5, 0.75, 1], p[:, c]) for c in range(3)])
        d = unit(way(az) + (0, 0, 0.22))
        m.add(tube([q, q + d * k * 0.5 + (0.02 * k, 0, 0.01), q + d * k], [r * 0.72, r * 0.6, r * 0.5], mat, 5, 5))
    for e, d in ((p[0], p[0] - p[1]), (p[-1], p[-1] - p[-2])):
        m.add(spike(e - unit(d) * r * 0.3, e + unit(d) * r * 0.55 + rng.normal(0, r * 0.35, 3), r * 0.86, 'wood_torn', 6, rings=3, power=0.45, lod=0))
    return m


for name_, fn_ in (('c_twig0', lambda: twig_model('c_twig0', 431, 0.62, 0.036, ((0.6, 60, 0.13),))),
                   ('c_twig1', lambda: twig_model('c_twig1', 434, 0.95, 0.044, ((0.35, -65, 0.22), (0.72, 80, 0.12)))),
                   ('c_twig2', lambda: twig_model('c_twig2', 437, 1.20, 0.052, ((0.55, 48, 0.30),), 'log_bark'))):
    asset(name_, 'clutter')(fn_)


def leafbit_model(name, seed, r, mat, curl, planes=5, rag=0.30):
    """Scrap of a dead leaf, pressed down to litter height."""
    m, rng = bit(name, (200, 90, 40), seed)
    p = scrap_leaf(rng, r, mat, curl, 10, planes, rag)
    p.co[:, 2] = 0.012 + p.co[:, 2] * min(1.0, 0.135 / max(p.co[:, 2].max(), 1e-6))
    p.aux[:] = 0.04 * p.co[:, 2] / 0.14
    m.add(p)
    return m


for name_, fn_ in (('c_leafbit0', lambda: leafbit_model('c_leafbit0', 441, 0.36, 'lf_dead', 0.30)),
                   ('c_leafbit1', lambda: leafbit_model('c_leafbit1', 446, 0.25, 'lf_dead_red', 0.75)),
                   ('c_leafbit2', lambda: leafbit_model('c_leafbit2', 449, 0.31, 'lf_dead_pale', 0.45, 4, 0.40)),
                   ('c_leafbit3', lambda: leafbit_model('c_leafbit3', 453, 0.19, 'lf_dead_dark', 0.60, 6, 0.35))):
    asset(name_, 'clutter')(fn_)


def moss_model(name, seed, r, h, mat='lf_moss', width=0.020):
    """Cushion of star moss. Farther away it keeps fewer, broader leaves."""
    m, rng = bit(name, (300, 100, 40), seed)
    spots = []
    n = 15
    for i in range(n):
        u = (i + 0.4) / n
        at = way(i * 137.5 + rng.uniform(-20, 20)) * r * math.sqrt(u)
        spots.append((at, Z + unit(at + (1e-6, 0, 0)) * 0.55 * math.sqrt(u) + rng.normal(0, 0.08, 3), (1.1 - 0.45 * u) * rng.uniform(0.85, 1.15)))
    m.add(moss_shoots(rng, spots[:5], h * 0.88, 8, mat, width * 1.7).set(lod=2), moss_shoots(rng, spots[5:], h * 0.88, 6, mat, width * 1.4).set(lod=1),
          moss_shoots(rng, spots, h, 12, mat, width * 0.9).set(lod=0))
    return m


moss_leaf('lf_moss_star', '#728f2c', '#3d5216', '#a9bf52', '#d6dc94')
moss_leaf('lf_moss_dry', '#7f772e', '#463e16', '#b0a357', '#d8c98a')
for name_, fn_ in (('c_moss0', lambda: moss_model('c_moss0', 461, 0.150, 0.106)),
                   ('c_moss1', lambda: moss_model('c_moss1', 464, 0.120, 0.100, 'lf_moss_star', 0.017)),
                   ('c_moss2', lambda: moss_model('c_moss2', 467, 0.160, 0.095, 'lf_moss_dry'))):
    asset(name_, 'clutter')(fn_)


stem('st_sprout', '#9aa764', '#768447', '#c4cc93', foot='#b08a72', ribs=4)
green('lf_sprout', '#6b9a34', '#477320', '#98bf5a', vein='#b5cf82', pairs=4, slant=0.7, net=40, blotch=0.0)


def sprout_model(name, seed, h, seedling, size, first=None):
    """Seedling: two round seed leaves and, on the older one, the first pair of real ones."""
    m, rng = bit(name, (260, 100, 40), seed)
    p, _ = arch((0, 0, -0.01), rng.uniform(0, 360), h, 14, -6, 1.0, 8, floor=-1)
    m.add(flex(tube(every(p, 2), [0.016, 0.013, 0.012], 'st_sprout', 5, 6), p, 0, 0.35))
    same = Shared()
    top = p[-1]
    for k in range(2):
        q = floret(20 + 180 * k + rng.normal(0, 6), size, np.array([0.10, 0.34, 0.46, 0.44, 0.24]) * size, 'lf_sprout', 28, -6, 0, 0, 4, 2, 0.35, 0.10 if seedling else 0.0)
        m.add(same('seed', q.move(top).set(aux=0.40)))
    if first:
        up = top + (0, 0, first * 0.55)
        m.add(tube([top, up], [0.011, 0.009], 'st_sprout', 4, 3).set(aux=0.38))
        for k in range(2):
            q = floret(110 + 180 * k + rng.normal(0, 8), first, np.array([0.08, 0.26, 0.34, 0.25, 0.0]) * first, 'lf_sprout', 52, 4, 0, 0, 5, 2, 0.5, 0.0, wave=0.15)
            m.add(same('leaf', q.move(up).set(aux=0.48)))
    return m


asset('c_sprout0', 'clutter')(lambda: sprout_model('c_sprout0', 471, 0.36, True, 0.19))
asset('c_sprout1', 'clutter')(lambda: sprout_model('c_sprout1', 474, 0.27, False, 0.15, 0.24))


@asset('c_clover0', 'clutter')
def small_clover():
    m, rng = bit('c_clover0', (300, 120, 60), 481)
    same = Shared()
    for i, (az, h, lean) in enumerate(((20, 0.46, 6), (140, 0.36, 24), (255, 0.31, 28), (330, 0.24, 34))):
        p, _ = arch(way(az) * 0.03, az, h, lean, lean + 8, 1.0, 6, floor=-1)
        m.add(same('petiole', flex(tube(every(p, 3), [0.013, 0.010], 'st_clover', 3, 4), p, 0, 0.4)))
        turn, face, tip_ = rng.uniform(0, 120), way(az), rng.uniform(4, 18)
        for k in range(3):
            q = leaflet(p[-1], way(turn + 120 * k), 0.165 * rng.uniform(0.85, 1.1), 'lf_clover' if i % 3 else 'lf_clover_old', sway=(0.4, 0.5), cols=2, rows=3)
            m.add(same(('leaf', i % 3 == 0, k), q.turn(np.cross(Z, face), tip_, p[-1])))
    return m


def blade_model(name, seed, blades, mats_):
    m, rng = bit(name, (220, 90, 40), seed)
    same = Shared()
    for i, (az, L, lean, droop, w) in enumerate(blades):
        p, side = arch(way(az) * 0.025, az, L, lean, droop, 1.4, 10, swing=rng.normal(0, 18))
        m.add(same(mats_[i % len(mats_)], ribbon(p, BLADE * w, mats_[i % len(mats_)], side, 7, 2, 0.45, rng.normal(0, 35), sway=(0, 0.35 + 0.35 * L), bow=1.4, lod=2 if i < 3 else 1)))
    return m


asset('c_blade0', 'clutter')(lambda: blade_model('c_blade0', 491, ((30, 1.05, 5, 62, 0.040), (170, 0.80, 10, 84, 0.036), (280, 0.60, 16, 96, 0.034)), ('gr_soft', 'gr_old')))
asset('c_blade1', 'clutter')(lambda: blade_model('c_blade1', 494, ((200, 0.78, 7, 74, 0.032), (75, 0.66, 12, 80, 0.030), (320, 0.52, 18, 92, 0.028), (130, 0.42, 26, 100, 0.026)), ('gr_young', 'gr_soft')))
asset('c_blade2', 'clutter')(lambda: blade_model('c_blade2', 497, ((100, 0.66, 9, 100, 0.036), (250, 0.56, 14, 112, 0.034)), ('gr_old', 'gr_straw')))


def pip(g):
    s, t = g.span()
    n, f = g.noise(9, 4, 0.6), g.noise(120, 3, 0.6)
    lane = g.noise(1, 4, 0.6, vec=g.vec(s * 24.0, t * 2.0, 1.0))
    col = g.ramp(lane * 0.5 + n * 0.5, (0.3, '#38190b'), (0.5, '#6b3616'), (0.72, '#9d6230'))
    col = g.mix(t.step(0.16, 0.02) * 0.7, col, '#c59d6a')
    return dict(color=col, rough=0.26 + (f - 0.5) * 0.12, height=lane * 0.006)


mats.define('pip', 'chitin', pip)
petal('wing_paper', '#c9a873', '#8a5f34', '#dcc598', lines='#8a6236', count=17, reach=0.3, rough=0.6)


@asset('c_seed0', 'clutter')
def seed_pip():
    """Glossy brown pip."""
    m, rng = bit('c_seed0', (180, 80, 36), 501)
    a = np.linspace(0, TAU, 10, endpoint=False)
    g = [np.stack([np.full(10, x), np.cos(a) * r, 0.052 + np.sin(a) * r * 0.62], 1) for x, r in ((-0.125, 0.0), (-0.112, 0.030), (-0.07, 0.062), (0.0, 0.078), (0.06, 0.064), (0.11, 0.030), (0.142, 0.0))]
    q = loft(np.array(g), 'pip')
    q.deform(lambda c: c + fbm(c, 7, 2, 4)[:, None] * 0.006)
    m.add(low_on(q.turn((0, 1, 0), 6), 0.006))
    return m


@asset('c_seed1', 'clutter')
def seed_winged():
    """Birch seed: a nutlet between two paper wings."""
    m, rng = bit('c_seed1', (200, 90, 40), 504)
    q = ball((0, 0, 0.030), (0.070, 0.036, 0.024), 'pip', 9, 6, axis='x')
    m.add(q)
    same = Shared()
    for sd in (-1, 1):
        w = floret(90 * sd, 0.155, np.array([0.055, 0.095, 0.105, 0.085, 0.045]), 'wing_paper', 10, 22 - 30 * (sd > 0), 0.012, 0.030, 4, 4, 0.10, 0.10)
        m.add(same('wing', w))
    for sd in (-1, 1):
        m.add(spike((0.062, 0, 0.034), (0.118, 0.018 * sd, 0.052), 0.006, 'nd_brown', 3, rings=3, lod=0))
    return m


asset('c_bark0', 'clutter')(lambda: bark_model('c_bark0', 511, 0.58, 0.34, 0.040, 0.16))
asset('c_bark1', 'clutter')(lambda: bark_model('c_bark1', 514, 0.36, 0.25, 0.034, 0.10))


def bark_model(name, seed, L, W, thick, bow):
    m, rng = bit(name, (240, 100, 40), seed)
    m.add(low_on(scrap(L, W, thick, 'bark_pine', rng, bow, 8, 5, 0.16), 0.012))
    return m


petal('pt_blossom', '#ecccd2', '#f4ecec', '#d98ca0', count=7, reach=0.45, rough=0.45)


def weed(g):
    n, f = g.noise(11, 4, 0.6), g.noise(70, 3, 0.6)
    air = g.cells(52, 'SMOOTH_F1', smooth=0.4)                             # air chambers under the skin
    col = g.ramp(n * 0.6 + f * 0.25 + air * 0.25 - 0.02, (0.32, '#47721a'), (0.5, '#6d9c2b'), (0.70, '#9dc24e'))
    up = g.normal()[2]
    col = g.mix(up.step(0.75, 0.35) * 0.5, col, '#b9cf7a')
    return dict(color=col, rough=0.34 + (f - 0.5) * 0.15, height=n * 0.006 - air * 0.004)


mats.define('lf_duckweed', 'leaf', weed)


@asset('c_petal0', 'clutter')
def loose_petal():
    """Blossom petal, cupped, afloat."""
    m, rng = bit('c_petal0', (160, 80, 36), 521)
    q = floret(0, 0.40, np.array([0.03, 0.085, 0.140, 0.165, 0.150, 0.090]), 'pt_blossom', -6, 16, 0, 0, 7, 6, 0.36, 0.0, wave=0.10, waves=1.3)
    q.move(-0.20, 0, 0)
    m.add(q.move(0, 0, -q.co[:, 2].min() + 0.002))
    return m


@asset('c_duckweed0', 'clutter')
def duckweed():
    """Three fronds budding from each other and a loose one."""
    m, rng = bit('c_duckweed0', (300, 110, 44), 524)
    same = Shared()
    for i, (x, y, r, az) in enumerate(((0.0, 0.0, 0.092, 20), (0.125, 0.055, 0.072, 60), (0.055, -0.118, 0.066, -70), (-0.165, 0.110, 0.058, 150))):
        S = 11
        a = np.linspace(0, TAU, S, endpoint=False)
        rim = np.stack([np.cos(a) * 1.18, np.sin(a) * 0.92], 1)
        g = [np.concatenate([rim * k, np.full((S, 1), z)], 1) * r for k, z in ((0.95, -0.05), (1.0, 0.05), (0.74, 0.19), (0.0, 0.25))]
        q = loft(np.array(g), 'lf_duckweed')
        if q.vertex_normals()[-1, 2] < 0:
            q.flip()
        m.add(same(i % 2, q.turn(Z, az).move(x, y, 0.004)))
    return m


@asset('c_reed0', 'clutter')
def reed():
    """Young reed for the water's edge."""
    m, rng = bit('c_reed0', (300, 120, 56), 531)
    p, _ = arch((0, 0, -0.10), 40, 1.45, 2, 9, 1.4, 12, floor=-1)
    m.add(flex(tube(every(p, 3), [0.034, 0.030, 0.022, 0.008], 'st_grass', 5, 8), p, 0, 0.75))
    same = Shared()
    for i, (h, az, L, lean, droop, w) in enumerate(((0.10, 60, 1.25, 8, 40, 0.050), (0.10, 235, 1.10, 10, 52, 0.048), (0.45, 150, 0.95, 16, 84, 0.052), (0.75, 330, 0.85, 18, 92, 0.050), (0.98, 85, 0.62, 16, 78, 0.042))):
        at = np.array([np.interp(h, np.linspace(0, 1.45, len(p)), p[:, c]) for c in range(3)])
        ax = 0.75 * (h / 1.45) ** 1.5
        b, side = arch(at, az, L, lean, droop, 1.5, 10, swing=rng.normal(0, 14), floor=-1)
        m.add(same(('gr_blue', 'gr_wide')[i % 2], ribbon(b, BLADE * w, ('gr_blue', 'gr_wide')[i % 2], side, 7, 2, 0.5, rng.normal(0, 25), sway=(ax, min(1, ax + 0.45)), bow=1.3)))
    return m


# ------------------------------------------------------------------ things that fly, and small props


def acid(g):
    n, w = g.noise(14, 4, 0.55, 1.0), g.noise(34, 3, 0.6)
    col = g.ramp(n * 0.7 + w * 0.3, (0.32, '#3f7a0c'), (0.5, '#86c81c'), (0.70, '#d6f26a'))
    bub = g.cells(46).step(0.24, 0.14) * (g.cells(46, out='Color') - 0.55).step(0.0, 0.02)
    col = g.mix(bub * 0.7, col, '#eefbb4')
    return dict(color=col, rough=0.06, height=n * 0.004 + bub * 0.002)


mats.define('acid', 'dew', acid)
mats.plain('glue', 'wax', '#ebe6d8', rough=0.22, vary=0.25, scale=40, bump=0.003, dark='#b5ab95')


def thorn_skin(g):
    x, y, z = g.xyz()
    n = g.noise(1, 5, 0.62, vec=g.stretch(9, 60, 60))
    k = ((x + 0.17) / 0.35).sat()
    col = g.mix((k + (n - 0.5) * 0.25).step(0.45, 1.0), g.ramp(n, (0.3, '#3c1c10'), (0.5, '#6e3a20'), (0.7, '#96603a')), '#dcb98a')
    return dict(color=col, rough=0.32 + (n - 0.5) * 0.2, height=n * 0.005)


mats.define('thorn_x', 'chitin', thorn_skin)


def small_prop(name, seed, tris=(260, 120, 40)):
    return Model(name, tris=tris, size=256), np.random.default_rng(seed)


@asset('shot_acid', 'props')
def shot_acid():
    """Flying drop of acid with two droplets in its wake."""
    m, rng = small_prop('shot_acid', 601)
    a = np.linspace(0, TAU, 12, endpoint=False)
    g = [np.stack([np.full(12, x), np.cos(a) * r, np.sin(a) * r], 1) for x, r in
         ((-0.098, 0.0), (-0.078, 0.007), (-0.050, 0.015), (-0.022, 0.029), (0.006, 0.040), (0.030, 0.042), (0.050, 0.034), (0.063, 0.018), (0.068, 0.0))]
    q = loft(np.array(g), 'acid')
    m.add(q.deform(lambda c: c + fbm(c, 16, 2, 3)[:, None] * (0.0, 0.004, 0.004)))
    m.add(ball((-0.118, 0.010, 0.006), (0.013, 0.010, 0.010), 'acid', 7, 5).set(lod=1), ball((-0.146, -0.006, -0.003), (0.008, 0.006, 0.006), 'acid', 6, 4).set(lod=0))
    return m


@asset('shot_thorn', 'props')
def shot_thorn():
    m, rng = small_prop('shot_thorn', 604, (200, 100, 36))
    a = np.linspace(0, TAU, 9, endpoint=False)
    g = [np.stack([np.full(9, x), np.cos(a) * r * 1.12 , np.sin(a) * r + 0.10 * (x - 0.0) ** 2], 1) for x, r in
         ((-0.170, 0.0), (-0.168, 0.030), (-0.150, 0.034), (-0.115, 0.027), (-0.05, 0.021), (0.03, 0.015), (0.11, 0.008), (0.180, 0.0))]
    m.add(loft(np.array(g), 'thorn_x'))
    return m


@asset('shot_glue', 'props')
def shot_glue():
    """Spat silk glue: a wet clot dragging beaded threads."""
    m, rng = small_prop('shot_glue', 607, (460, 160, 44))
    t = np.linspace(0, 1, 9)
    a = np.linspace(0, TAU, 9, endpoint=False)
    r = np.interp(t, [0, 0.12, 0.3, 0.55, 0.78, 0.93, 1], [0.0, 0.004, 0.008, 0.014, 0.020, 0.013, 0.0])
    x = -0.070 + 0.130 * t
    q = loft(np.array([np.stack([np.full(9, u), np.cos(a) * k, np.sin(a) * k], 1) for u, k in zip(x, r)]), 'glue')
    m.add(q.deform(lambda c: c + fbm(c, 22, 2, 5)[:, None] * (0.004, 0.007, 0.007)))
    for i, (y, z, L) in enumerate(((0.009, 0.005, 0.165), (-0.011, 0.003, 0.130), (0.002, -0.010, 0.105))):
        u = np.linspace(0, 1, 7)
        p = np.stack([0.018 - L * u, y * (1 - 0.3 * u) + 0.018 * np.sin(u * 5.0 + i * 2.1) * u, z * (1 - 0.3 * u) + 0.010 * np.sin(u * 3.6 + i * 1.3 + 1) * u], 1)
        m.add(tube(p, [0.0075, 0.0040, 0.0026, 0.0046, 0.0022, 0.0036, 0.0010], 'glue', 4, 13, lod=2 if i < 2 else 1))
    return m


def clod(g):
    """Crumbly earth at the scale of a pinch: lumps of every size, no even pellets."""
    big, mid, fine = g.noise(22, 5, 0.62, 0.4), g.noise(70, 5, 0.68, 0.5), g.noise(230, 4, 0.7)
    pit = (mid - 0.44).step(0.0, -0.09)
    col = g.ramp(big * 0.30 + mid * 0.45 + fine * 0.28, (0.36, '#33231a'), (0.51, '#6b4f36'), (0.68, '#997755'))
    col = g.mix(pit * 0.75, col, '#23170f')
    sand = (g.noise(150, 2, 0.5, seed=7) - 0.70).step(0.0, 0.03)
    col = g.mix(sand * 0.7, col, '#a8906c')
    return dict(color=col, rough=0.96 - sand * 0.3, height=big * 0.018 + mid * 0.016 + fine * 0.004 + sand * 0.002, ao=0.06)


mats.define('soil_clod', 'earth', clod)


@asset('shot_chip', 'props')
def shot_chip():
    """Clod of earth, shedding crumbs."""
    m, rng = small_prop('shot_chip', 611, (300, 120, 40))
    m.add(chunk((0.062, 0.050, 0.044), 'soil_clod', rng, 11, 0.06, 13, 8, 0.16, (0.60, 0.92)))
    for at, r in (((-0.074, 0.020, 0.010), 0.013), ((-0.066, -0.030, -0.012), 0.010), ((-0.095, -0.006, 0.004), 0.007)):
        m.add(chunk(r, 'soil_clod', rng, 6, 0.08, 6, 4).move(at).set(lod=0))
    return m


@asset('rally', 'props')
def rally():
    """Rallying mark: a petal dyed in the colony's colour, tied to a straw stuck in a pinch of soil."""
    m, rng = Model('rally', tris=(900, 340, 110), size=256), np.random.default_rng(615)
    p = np.array([(0, 0, -0.02), (0.012, 0.004, 0.30), (0.004, -0.006, 0.62), (0.022, 0.0, 0.90)])
    m.add(flex(tube(p, [0.017, 0.013, 0.011, 0.008], 'straw', 6, 9), p, 0, 0.10))
    t = np.linspace(0, 1, 9)
    c = v3(0.018, 0, 0.775) + np.stack([0.46 * t, 0.045 * np.sin(t * 5.2) * t, 0.05 * np.sin(t * 3.0) - 0.13 * t ** 1.8], 1)
    f = ribbon(c, np.array([0.035, 0.080, 0.125, 0.148, 0.140, 0.095, 0.030]), 'petal_paint', v3(0, 0.0, 1), 10, 5, 0.30, 0, turn=0, wave=0.16, waves=1.4, sway=(0.10, 0.95), bow=1.1)
    f.team[:] = 1.0
    m.add(f)
    for z in (0.742, 0.775, 0.806):                                    # silk lashing
        q = np.array([(0.018 + math.cos(a) * 0.017, math.sin(a) * 0.017, z + 0.006 * math.sin(a * 2)) for a in np.linspace(0, TAU, 9)])
        m.add(tube(q, [0.006], 'silk', 4, 9, close=False).set(aux=0.09, lod=1))
    m.add(bead((0.022, 0, 0.892), 0.021, 'amber', Shared(), segs=8, rings=6).set(aux=0.10))
    from instar.props import soil
    m.add(soil([(0.125, -0.03), (0.100, 0.014), (0.062, 0.040), (0.026, 0.056), (0, 0.058)], 'soil_clod', rng, 16, 8, 0.024, 11.0))
    for i in range(6):
        r = rng.uniform(0.014, 0.026)
        m.add(low_on(chunk(r, 'soil_clod' if i % 3 else 'st_tan', rng, 7, 0.08, 6, 4).move(way(i * 61 + rng.uniform(-20, 20)) * rng.uniform(0.09, 0.14)), 0.004).set(lod=1))
    return m


@asset('ant_egg', 'props')
def ant_egg():
    """Sausage-shaped egg, moist and pearly."""
    m, rng = small_prop('ant_egg', 621, (200, 90, 36))
    a = np.linspace(0, TAU, 14, endpoint=False)
    g = [np.stack([np.full(14, x), np.cos(a) * r, np.sin(a) * r + 0.030 + 1.1 * x * x], 1) for x, r in
         ((-0.060, 0.0), (-0.056, 0.012), (-0.042, 0.023), (-0.018, 0.030), (0.010, 0.030), (0.036, 0.025), (0.052, 0.014), (0.058, 0.0))]
    m.add(loft(np.array(g), 'egg'))
    return m


def egg_skin(g):
    n, f = g.noise(16, 4, 0.55), g.noise(110, 3, 0.6)
    return dict(color=g.ramp(n, (0.3, '#d3c8ac'), (0.6, '#eee7d5'), (0.8, '#faf6ea')), rough=0.24 + (f - 0.5) * 0.12, height=n * 0.002)


mats.define('egg', 'wax', egg_skin)
