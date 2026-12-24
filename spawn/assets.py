"""Makes INSTAR's pictures, shapes and sounds ready for Spawn's store.

    python spawn/assets.py <folder to put them in>

Spawn loads pictures as sheets that it cuts into layers. A layer there has no smaller
copies of itself, so each size is a sheet of its own. Shapes travel as text, because
the store takes no other bytes. What goes where is written to spawn/sheets.json.
"""
import base64, concurrent.futures as cf, glob, json, os, shutil, struct, sys, zlib
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, '..', 'web', 'assets')
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

# What fills the screen gets the finer pictures. They are the first layers of every size.
BIG = ['spire', 'amber_monument', 'great_mound', 'sting_tower', 'grit_gate', 'mandible_pit', 'scent_archive', 'thorn_gate', 'siege_hollow',
       'spitter_gallery', 'glow_shrine', 'fungus_garden', 'chitin_forge', 'beetle_run', 'exchange', 'nectary']
NAMES = sorted(os.path.basename(f)[:-5] for f in glob.glob(WEB + '/models/*.imdl'))
SKINS = BIG + [n for n in NAMES if n not in BIG]
GROUNDS = ['ground_' + g for g in ['loam', 'moss', 'litter', 'sand', 'mud', 'shallow', 'deep', 'wood']]
LEAVES = [f'decal_leaf{i}' for i in range(6)]

def halve(a):
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4

def light(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)

def dark(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 0) ** (1 / 2.4) - 0.055)

def sizes(job):
    """One picture in every wanted size. Colours are averaged as light, the rest as numbers."""
    name, part, wanted = job
    with Image.open(f'{WEB}/tex/{name}_{part}.avif') as i:
        a = np.asarray(i.convert('RGBA'), np.float32) / 255
    if part == 'c':
        a = np.concatenate([light(a[..., :3]), a[..., 3:]], -1).astype(np.float32)
    out = {}
    while a.shape[0] < max(wanted):
        a = a.repeat(2, 0).repeat(2, 1)
    while True:
        w = a.shape[0]
        if w in wanted:
            b = np.concatenate([dark(a[..., :3]), a[..., 3:]], -1) if part == 'c' else a
            out[w] = (np.clip(b, 0, 1) * 255 + 0.5).astype(np.uint8)
        if w <= min(wanted):
            return name, out
        a = halve(a)

def sheet(label, names, part, wanted, cols, first=None):
    """`first`: only so many of them in the finest size."""
    jobs = [(n, part, wanted if first is None or k < first else wanted[1:]) for k, n in enumerate(names)]
    made = {}
    with cf.ThreadPoolExecutor(5) as pool:
        for name, out in pool.map(sizes, jobs):
            made[name] = out
    files = {}
    for w in wanted:
        some = names if first is None or w != wanted[0] else names[:first]
        c = cols if len(some) > cols else len(some)
        if first is not None and w == wanted[0]:
            c = 4
        rows = -(-len(some) // c)
        s = np.zeros((rows * w, c * w, 4), np.uint8)
        for k, n in enumerate(some):
            y, x = divmod(k, c)
            s[y * w:(y + 1) * w, x * w:(x + 1) * w] = made[n][w]
        f = f'{label}_{part}{w}.avif'
        Image.fromarray(s, 'RGBA').save(f'{OUT}/{f}', quality=80 if w > 128 else 92, subsampling='4:4:4', speed=7)
        files[f'{part}{w}'] = {'file': f, 'cell': w, 'layers': len(some), 'mb': round(os.path.getsize(f'{OUT}/{f}') / 1e6, 2)}
    return files

def text(name, data):
    with open(f'{OUT}/{name}', 'w', newline='\n') as f:
        f.write(base64.b64encode(data).decode())
    return name

def main():
    told = {'skins': SKINS, 'sheets': {}, 'files': {}}
    for part in 'cn':
        for label, names, wanted, cols, first in [('skin', SKINS, [1024, 512, 128, 32], 8, len(BIG)), ('ground', GROUNDS, [1024, 256, 64], 4, None), ('leaf', LEAVES, [512, 128], 3, None)]:
            told['sheets'].setdefault(label, {}).update(sheet(label, names, part, wanted, cols, first))
            print(label, part, told['sheets'][label], flush=True)
    # Shapes, a few files of about three megabytes: name, length, bytes, one after the other.
    pack, n, totals = b'', 0, {'vertices': 0, 'indices': 0, 'bones': 0}
    shapes = []
    for name in NAMES:
        b = open(f'{WEB}/models/{name}.imdl', 'rb').read()
        d = zlib.decompress(b)
        lods, bones, _, frames, _ = struct.unpack_from('<5I', d, 44)
        for k in range(lods):
            v, i = struct.unpack_from('<2I', d, 64 + 16 * k)
            totals['vertices'] += v
            totals['indices'] += (i + 1) // 2 * 2
        totals['bones'] += frames * bones
        head = name.encode()
        pack += struct.pack('<2I', len(head), len(b)) + head + b
        if len(pack) > 2_700_000 or name == NAMES[-1]:
            shapes.append(text(f'shapes{n}.txt', pack))
            pack, n = b'', n + 1
    told['shapes'], told['totals'] = shapes, totals
    for f in sorted(glob.glob(WEB + '/title/*.sav')) + [WEB + '/ui/icons.json', WEB + '/audio/manifest.json']:
        key = 'assets/' + os.path.relpath(f, WEB).replace('\\', '/')
        told['files'][key] = text(key[7:].replace('/', '_').replace('.', '_') + '.txt', open(f, 'rb').read())
    for f in sorted(glob.glob(WEB + '/audio/*.ogg')) + [f'{WEB}/ui/{n}.avif' for n in ['bark', 'icons', 'title']]:
        key = 'assets/' + os.path.relpath(f, WEB).replace('\\', '/')
        shutil.copyfile(f, f'{OUT}/{os.path.basename(f)}')
        told['files'][key] = os.path.basename(f)
    json.dump(told, open(os.path.join(HERE, 'sheets.json'), 'w', newline='\n'), indent=1)

main()
