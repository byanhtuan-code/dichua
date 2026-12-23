"""Still lifes for the interface: the four stores. Rendered with --icon only."""
import math
import numpy as np
from instar.bug import crystal
from instar.geom import Model, ball, fbm, tube, unit, v3
from instar.props import blade
from instar.registry import asset


@asset('icon_nectar', 'icons')
def icon_nectar():
    m = Model('icon_nectar')
    t = np.linspace(0, math.pi, 26)
    # A hanging drop turned upright: round foot, drawn-out tip.
    r = 0.36 * np.sin(t) * (1 - 0.62 * np.clip((t - 1.45) / 1.7, 0, 1) ** 0.8)
    z = 0.42 - 0.40 * np.cos(t) + 0.34 * np.clip((t - 1.6) / 1.55, 0, 1) ** 2.2
    path = np.stack([0.05 * np.clip(z - 0.6, 0, 1) ** 1.3, 0 * z, z], 1)
    m.add(tube(path, np.maximum(r, 0.004), 'honeydew', 40, close=True))
    m.add(ball((0.38, -0.30, 0.13), (0.13, 0.13, 0.115), 'load_nectar', 26, 18))
    m.add(ball((-0.30, -0.36, 0.09), (0.085, 0.085, 0.075), 'load_nectar', 22, 14))
    for a in (20, 95, 165, 235, 305):
        d = v3(math.cos(math.radians(a)), math.sin(math.radians(a)), 0)
        m.add(blade([d * 0.05 + (0, 0, 0.0), d * 0.34 + (0, 0, 0.03), d * 0.62 + (0, 0, 0.16)], 0.95, 'petal_paint', kind='petal', cup=0.3))
    return m


@asset('icon_fibre', 'icons')
def icon_fibre():
    m = Model('icon_fibre')
    rng = np.random.default_rng(3)
    for i in range(17):
        a, q = i * 2.4, 0.17 * math.sqrt(i / 17)
        y, x = q * math.cos(a), q * math.sin(a)
        k = rng.uniform(0.85, 1.12)
        spread = 1.0 + rng.uniform(0.15, 0.5)
        p = [(x * spread - 0.03, y * spread, 0.02), (x * 0.9, y * 0.9, 0.42), (x * spread * 1.1 + rng.normal(0, 0.03), y * spread * 1.1, 0.98 * k)]
        m.add(tube(p, [0.045, 0.047, 0.036], ['load_fibre', 'green_stem', 'straw'][i % 5 % 3], 9, 16))
    for z in (0.36, 0.41, 0.46):
        a = np.linspace(0, math.tau, 40)
        m.add(tube(np.stack([0.215 * np.cos(a), 0.215 * np.sin(a), z + 0.02 * np.sin(a * 2)], 1), np.full(40, 0.024), 'silk', 8, 40))
    m.add(blade([(0.10, -0.16, 0.42), (0.34, -0.34, 0.64), (0.62, -0.46, 0.56)], 0.6, 'leaf_green', kind='willow', cup=0.2))
    m.add(blade([(-0.08, -0.18, 0.42), (-0.28, -0.40, 0.58), (-0.42, -0.62, 0.44)], 0.6, 'leaf_green', kind='willow', cup=0.2))
    return m


@asset('icon_resin', 'icons')
def icon_resin():
    m = Model('icon_resin')
    for c, r, s in (((0, 0, 0.34), 0.40, 4), ((0.44, -0.26, 0.17), 0.21, 7), ((-0.34, -0.34, 0.14), 0.17, 9), ((-0.42, 0.18, 0.2), 0.22, 2)):
        b = ball(c, (r, r, r * 0.92), 'amber' if r > 0.3 else 'load_resin', 34, 24)
        b.deform(lambda p, c=c, r=r, s=s: p + unit(p - c) * (fbm(p, 1.3 / r, 3, s) * r * 0.16)[:, None])
        m.add(b)
    m.add(tube([(-0.62, 0.30, 0.04), (0.05, 0.26, 0.02), (0.66, 0.12, 0.05)], [0.075, 0.085, 0.06], 'twig_x', 12, 20))
    return m


@asset('icon_grit', 'icons')
def icon_grit():
    m = Model('icon_grit')
    rng = np.random.default_rng(8)
    for (x, y, l, r, ax) in ((0, 0, 0.95, 0.17, (0.08, 0.02, 1)), (0.24, -0.12, 0.62, 0.13, (0.55, -0.25, 1)), (-0.23, -0.10, 0.68, 0.135, (-0.5, -0.2, 1)),
                             (0.05, -0.27, 0.44, 0.11, (0.12, -0.75, 1)), (-0.08, 0.22, 0.6, 0.12, (-0.2, 0.5, 1)), (0.36, 0.12, 0.36, 0.09, (0.95, 0.3, 0.9)), (-0.38, 0.06, 0.34, 0.085, (-1, 0.2, 0.8))):
        d = unit(ax)
        m.add(crystal(np.array([x * 0.6, y * 0.6, 0.02]) + d * l * 0.42, l, r, rng, 'quartz' if l > 0.6 else 'load_grit', axis=ax))
    for i in range(16):
        a, q = i * 2.4 + 0.4, 0.34 + 0.3 * rng.random()
        s = rng.uniform(0.035, 0.075)
        m.add(ball((q * math.cos(a), q * math.sin(a), s * 0.6), (s, s * 0.9, s * 0.8), 'load_grit', 7, 5, smooth=False))
    return m
