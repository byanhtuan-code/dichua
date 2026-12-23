"""Build assets.

    blender -b --factory-startup -noaudio --python tools/blender/build.py -- [options] name...

    --view        contact sheet to build/view/<name>.jpg (still) and _clips.jpg, no export
    --icon        interface portraits to build/icon/<name>.npy (tools/ui.py icons packs them)
    --clips a,b   only these clips in the sheet
    --variant N   show variant mask N in the sheet (bits add up)
    --draft       quarter-size textures, for quick looks in the game
    --list        print every asset name
    name          an asset, a group ('units', 'buildings', 'props'), or 'all'

Textures go through tools/encode.py (system Python with Pillow) to AVIF.
"""
import importlib
import os
import subprocess
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

from instar import bake, export, preview, scene        # noqa: E402
from instar.registry import ASSETS                      # noqa: E402

for f in sorted(os.listdir(os.path.join(HERE, 'assets'))):
    if f.endswith('.py') and not f.startswith('_'):
        importlib.import_module('assets.' + f[:-3])


def opt(args, name, value=False, default=None):
    if name not in args:
        return default
    i = args.index(name)
    args.pop(i)
    return args.pop(i) if value else True


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if opt(args, '--list'):
        for n, (g, _) in ASSETS.items():
            print(g, n)
        return 0
    view, draft, icon = opt(args, '--view'), opt(args, '--draft'), opt(args, '--icon')
    only, variant = opt(args, '--clips', True), int(opt(args, '--variant', True, 0))
    # The still lifes are pictures only, never models.
    names = [n for n, (g, _) in ASSETS.items() if ('all' in args or g in args or n in args) and (icon or view or g != 'icons')]
    missing = [a for a in args if a != 'all' and a not in ASSETS and a not in {g for g, _ in ASSETS.values()}]
    if missing or not names:
        print('unknown asset:', missing or 'none given', file=sys.stderr)
        return 2
    bad, raws = [], []
    os.makedirs(f'{ROOT}/build/view', exist_ok=True)
    os.makedirs(f'{ROOT}/build/raw', exist_ok=True)
    os.makedirs(f'{ROOT}/build/models', exist_ok=True)
    for n in names:
        t = time.time()
        try:
            sc = scene.reset()
            lib = scene.Mats()
            m = ASSETS[n][1]()
            if icon:
                preview.world(sc)
                os.makedirs(f'{ROOT}/build/icon', exist_ok=True)
                preview.icon(m, lib, f'{ROOT}/build/icon/{n}.npy', variant=variant, close=ASSETS[n][0] == 'units')
                continue
            if view:
                preview.world(sc)
                if not only:
                    preview.sheet(m, lib, f'{ROOT}/build/view/{n}.jpg', variant)
                if m.clips:
                    preview.clips(m, lib, f'{ROOT}/build/view/{n}_clips.jpg', only=only.split(',') if only else None, variant=variant)
                tri = sum(len(f) - 2 for p in m.parts for f in p.faces)
                print(f'[{n}] {tri} tris before reduction, {len(m.parts)} parts, {time.time() - t:.1f}s')
                continue
            if draft:
                m.size //= 4
            rects, density = bake.pack(m.parts, m.size)
            bake.bake(m, lib, rects, f'{ROOT}/build/raw/{n}.npz', samples=12 if draft else 48)
            table = export.export(m, lib, rects, f'{ROOT}/build/models/{n}.imdl')
            raws.append(n)
            print(f'[{n}] {density:.0f} texels/tile, lods {[i // 3 for _, i in table]} tris, {time.time() - t:.1f}s')
        except Exception:
            traceback.print_exc()
            bad.append(n)
    if raws:
        r = subprocess.run(['python', f'{ROOT}/tools/encode.py', *raws])
        if r.returncode:
            bad.append('encode')
    if bad:
        print('FAILED:', ', '.join(bad), file=sys.stderr)
    return 1 if bad else 0


code = main()
sys.stdout.flush()
os._exit(code)
