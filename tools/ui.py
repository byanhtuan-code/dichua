"""Interface art: python tools/ui.py [title] [bark] [icons]

    title   build/raw/title.npy (tools/blender/title.py)   -> web/assets/ui/title.avif
    bark    painted here, tiles seamlessly                  -> web/assets/ui/bark.avif
    icons   build/icon/*.npy (tools/blender/run.sh --icon)  -> web/assets/ui/icons.avif, icons.json
"""
import json
import os
import re
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = f'{ROOT}/web/assets/ui'


def save(a, name, q):
    p = f'{OUT}/{name}.avif'
    Image.fromarray(a, 'RGBA' if a.shape[2] == 4 else 'RGB').save(p, quality=q, subsampling='4:4:4', speed=3)
    print(f'{name}: {a.shape[1]}x{a.shape[0]}, {os.path.getsize(p) // 1024} KiB')


def title():
    a = np.load(f'{ROOT}/build/raw/title.npy')
    ys, xs = np.nonzero(a[..., 3] > 8)
    a = a[max(0, ys.min() - 6):ys.max() + 6, max(0, xs.min() - 6):xs.max() + 6]
    save(a, 'title', 78)


def noise(n, rng, power, stretch=(1, 1)):
    """Periodic noise with a 1/f^power spectrum."""
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.rfftfreq(n) * n, indexing='ij')
    f = np.hypot(fx * stretch[0], fy * stretch[1])
    f[0, 0] = 1
    s = (rng.normal(size=f.shape) + 1j * rng.normal(size=f.shape)) / f ** power
    s[0, 0] = 0
    a = np.fft.irfft2(s, (n, n))
    return a / a.std()


def bark():
    """Old bark in raking light: long plates with dark furrows between them."""
    n, rng = 512, np.random.default_rng(5)
    warp = noise(n, rng, 2.2) * 7
    y, x = np.mgrid[0:n, 0:n]
    at = lambda a, dx, dy=0: a[(y + np.round(dy)).astype(int) % n, (x + np.round(dx)).astype(int) % n]
    ridges = at(noise(n, rng, 1.7, (0.55, 2.6)), warp)
    plates = 1 - np.abs(np.tanh(ridges * 1.1))
    grain = at(noise(n, rng, 1.0, (0.5, 5.0)), warp)
    pores = noise(n, rng, 0.7)
    h = 1.5 * (1 - plates ** 2.2) + 0.16 * grain + 0.07 * pores
    gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)), (np.roll(h, -1, 0) - np.roll(h, 1, 0))
    nz = 1 / np.sqrt(1 + (gx * 2.2) ** 2 + (gy * 2.2) ** 2)
    light = np.clip(nz * (0.62 - 0.55 * gx * 2.2 - 0.62 * gy * 2.2), 0, 1.6)
    t = np.clip((h - np.percentile(h, 3)) / np.ptp(np.percentile(h, [3, 97])), 0, 1)[..., None]
    dark, mid, high = np.array([14, 8, 4.0]), np.array([74, 48, 27.0]), np.array([126, 88, 53.0])
    c = np.where(t < 0.5, dark + (mid - dark) * t * 2, mid + (high - mid) * (t * 2 - 1))
    c = c * (0.35 + 0.95 * light[..., None]) * (1 + 0.05 * noise(n, rng, 1.6)[..., None])
    save(np.clip(c, 0, 255).astype('u1'), 'bark', 58)


# Which rendered asset stands for which entry.
def table():
    src = open(f'{ROOT}/crates/client/src/cast.rs', encoding='utf8').read()
    names = lambda key: re.findall(r'"(\w+)"', re.search(key + r'[^=]*=\s*\[(.*?)\];', src, re.S)[1])
    out = {f'u{i}': n for i, n in enumerate(names('UNIT_MODELS'))}
    out |= {f'b{i}': n for i, n in enumerate(names('BUILDING_MODELS'))}
    # Stalk, Blossom, ResinBead, Pebble, Carcass, AmberHeart, Landmark; then the four stores.
    out |= {'n0': 'stalk_2', 'n1': 'blossom_1', 'n2': 'resin_1', 'n3': 'pebble_1', 'n4': 'hornworm', 'n5': 'amber_heart', 'n6': 'landmark_0'}
    out |= {'r0': 'icon_nectar', 'r1': 'icon_fibre', 'r2': 'icon_resin', 'r3': 'icon_grit'}
    return out


def lit(a):
    """Portraits are looked at three centimetres wide: lift the shadows."""
    c = a[..., :3] / 255.0
    y = c.max(-1, keepdims=True)
    up = np.clip(1.16 * np.maximum(y, 1e-4) ** 0.74, 0, 1) / np.maximum(y, 1e-4)
    c = np.clip(c * up, 0, 1)
    g = c.mean(-1, keepdims=True)
    c = np.clip(g + (c - g) * 1.10, 0, 1)
    return np.concatenate([(c * 255 + 0.5).astype('u1'), a[..., 3:]], -1)


def icons():
    want, cells, at = table(), [], {}
    for key, name in want.items():
        p = f'{ROOT}/build/icon/{name}.npy'
        if os.path.exists(p):
            at[key] = len(cells)
            cells.append(lit(np.load(p)))
        else:
            print('no icon yet:', key, name)
    cols = 8
    rows = -(-len(cells) // cols)
    px = cells[0].shape[0]
    a = np.zeros((rows * px, cols * px, 4), 'u1')
    for i, c in enumerate(cells):
        a[i // cols * px:(i // cols + 1) * px, i % cols * px:(i % cols + 1) * px] = c
    save(a, 'icons', 76)
    json.dump({'cols': cols, 'rows': rows, 'at': at}, open(f'{OUT}/icons.json', 'w'))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for job in sys.argv[1:] or ['title', 'bark', 'icons']:
        globals()[job]()
