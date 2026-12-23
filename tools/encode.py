"""Raw bakes (build/raw/*.npz) to web/assets/tex/<name>_c.avif and _n.avif,
and the models beside them to web/assets/models (tools/pack.py).

    python tools/encode.py [name...]      every raw bake when no name is given

Grounds from tools/blender/terrain.py lose their number on the way
(ground_0_loam.npz becomes ground_loam_c.avif): there the alpha of _c is height,
0.5 = mean, and _n holds world normal X and Y, roughness and occlusion.
Atlases of models get the gaps between their islands filled first.
"""
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
import pack

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def fill(c, n):
    """Spread the islands of an atlas over the empty texels around them. Left black,
    these darken every smaller mip, and simplified meshes, whose edges cut across
    gaps, show them as cracks."""
    a = np.concatenate([c, n], -1).astype('f4')
    w = ((c > 0).any(-1) | (n[..., 2:] > 0).any(-1)).astype('f4')       # the bake never writes roughness 0
    if w.all() or not w.any() or a.shape[0] != a.shape[1] or a.shape[0] & (a.shape[0] - 1):
        return c, n
    down = [(a * w[..., None], w)]
    while len(down[-1][1]) > 1:
        v, w = down[-1]
        h = len(w) // 2
        down.append((v.reshape(h, 2, h, 2, -1).mean((1, 3)), w.reshape(h, 2, h, 2).mean((1, 3))))
    out = None
    for v, w in reversed(down):
        own = v / np.maximum(w, 1e-9)[..., None]
        out = own if out is None else np.where(w[..., None] > 0, own, out.repeat(2, 0).repeat(2, 1))
    out = (out + 0.5).clip(0, 255).astype('u1')
    return out[..., :c.shape[2]], out[..., c.shape[2]:]


def one(name):
    d = dict(np.load(f'{ROOT}/build/raw/{name}.npz'))
    out = f'{ROOT}/web/assets/tex'
    to = re.sub(r'^ground_\d+_', 'ground_', name)
    size = 0
    if 'c' in d and 'n' in d and not to.startswith(('ground_', 'decal_')):
        d['c'], d['n'] = fill(d['c'], d['n'])
    for key, q in (('c', 64), ('n', 50)) if to.startswith('ground_') else (('c', 70), ('n', 56)):
        if key in d:
            p = f'{out}/{to}_{key}.avif'
            Image.fromarray(d[key], 'RGBA' if d[key].shape[2] == 4 else 'RGB').save(p + '~', 'AVIF', quality=q, subsampling='4:4:4', speed=3)
            size += os.path.getsize(p + '~')
            os.replace(p + '~', p)
    return name, size


if __name__ == '__main__':
    os.makedirs(f'{ROOT}/web/assets/tex', exist_ok=True)
    names = sys.argv[1:] or sorted(f[:-4] for f in os.listdir(f'{ROOT}/build/raw') if f.endswith('.npz'))
    with ProcessPoolExecutor(8) as ex:
        for n, s in ex.map(one, names):
            print(f'  {n}: {s // 1024} KiB of textures')
    pack.main(sys.argv[1:])
