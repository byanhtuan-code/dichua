"""Pack part islands into one atlas and bake the texture channels."""
import os
import bpy
import numpy as np
from .scene import make_object, spans


def pack(parts, size, pad=5):
    """Rectangles for every distinct (uid, material). Skyline packing with a
    binary search for the largest scale that fits."""
    items = {}
    for p in parts:
        key = (p.uid, p.mat)
        if key not in items:
            _, s = spans(p)
            items[key] = np.maximum(s * p.density, 1e-5)
    keys = list(items)
    m = pad / size

    def attempt(k):
        need = []
        for key in keys:
            w, h = items[key] * k
            # Never let a sliver vanish: a few texels each way at least.
            w, h = max(w, 6 / size), max(h, 6 / size)
            turned = h > w
            need.append((key, max(w, h) + 2 * m, min(w, h) + 2 * m, turned))
        need.sort(key=lambda r: (-r[2], -r[1]))
        sky, out = [(0.0, 0.0, 1.0)], {}         # x, y, width
        for key, w, h, turned in need:
            best = None
            for i in range(len(sky)):
                x = sky[i][0]
                if x + w > 1 + 1e-9:
                    break
                y, left, j = 0.0, w, i
                while left > 1e-9 and j < len(sky):
                    y = max(y, sky[j][1])
                    left -= sky[j][2]
                    j += 1
                if y + h <= 1 + 1e-9 and (best is None or (y + h, x) < best[:2]):
                    best = (y + h, x, y)
            if best is None:
                return None
            _, x, y = best
            out[key] = (x + m, y + m, w - 2 * m, h - 2 * m, turned)
            new, end = [], x + w
            for sx, sy, sw in sky:
                if sx + sw <= x + 1e-9 or sx >= end - 1e-9:
                    new.append((sx, sy, sw))
                    continue
                if sx < x:
                    new.append((sx, sy, x - sx))
                if sx + sw > end:
                    new.append((end, sy, sx + sw - end))
            new.append((x, y + h, w))
            new.sort()
            sky = [new[0]]
            for s in new[1:]:
                if abs(s[1] - sky[-1][1]) < 1e-9:
                    sky[-1] = (sky[-1][0], sky[-1][1], sky[-1][2] + s[2])
                else:
                    sky.append(s)
        return out

    lo, hi = 0.0, 64.0
    best = attempt(1e-6)
    if best is None:
        raise RuntimeError('too many islands for this texture size')
    for _ in range(26):
        mid = (lo + hi) / 2
        got = attempt(mid)
        if got:
            best, lo = got, mid
        else:
            hi = mid
    return best, lo * size


def bake(model, lib, rects, out, samples=48):
    """Bake to <out>.npz: c (H, W, 4) and n (H, W, 4), uint8, top row first."""
    sc = bpy.context.scene
    size = model.size
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    b = sc.render.bake
    b.margin, b.margin_type, b.use_clear = 4, 'EXTEND', False
    b.use_selected_to_active = False
    imgs = {c: bpy.data.images.new(c, size, size, alpha=True, float_buffer=True, is_data=True)
            for c in ('color', 'packed', 'normal')}
    imgs['normal'].generated_color = (0.5, 0.5, 1, 1)

    seen, first, rest = set(), [], []
    for p in model.parts:
        k = (p.uid, p.mat)
        (rest if k in seen else first).append(p)
        seen.add(k)
    # Hair bakes apart so its roots leave no specks of occlusion on the skin.
    # Alternative parts (variant bits) never shade the base or one another.
    from .mats import REGISTRY
    tag = lambda p: (p.variant, REGISTRY[p.mat][0] == 'hair')
    groups = sorted({tag(p) for p in model.parts})
    base = (0, False)
    obs = {}
    for v in groups:
        a, r = [p for p in first if tag(p) == v], [p for p in rest if tag(p) == v]
        obs[v] = (make_object(f'bake{v}', a, lib, rects) if a else None,
                  make_object(f'occ{v}', r, lib) if r else None)
    if model.ground:
        bpy.ops.mesh.primitive_plane_add(size=40)
    for ch in ('color', 'packed', 'normal'):
        lib.use(ch, imgs[ch])
        for v in groups:
            ob = obs[v][0]
            if ob is None:
                continue
            for w, pair in obs.items():
                for o in pair:
                    if o is not None:
                        o.hide_render = not (w == v or w == base)
            bpy.ops.object.select_all(action='DESELECT')
            ob.select_set(True)
            bpy.context.view_layer.objects.active = ob
            if ch == 'normal':
                bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', use_clear=False, margin=4)
            else:
                bpy.ops.object.bake(type='EMIT', use_clear=False, margin=4)

    def grab(c):
        a = np.empty(size * size * 4, 'f4')
        imgs[c].pixels.foreach_get(a)
        return a.reshape(size, size, 4)[::-1]
    col, pk, nrm = grab('color'), grab('packed'), grab('normal')
    srgb = np.where(col < 0.0031308, col * 12.92, 1.055 * np.clip(col, 1e-6, None) ** (1 / 2.4) - 0.055)
    c = np.concatenate([srgb[..., :3], pk[..., 1:2]], -1)
    n = np.concatenate([nrm[..., :2], pk[..., 0:1], pk[..., 2:3]], -1)
    q = lambda x: (np.clip(x, 0, 1) * 255 + 0.5).astype('u1')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    np.savez_compressed(out, c=q(c), n=q(n))
    for pair in obs.values():
        for o in pair:
            if o is not None:
                bpy.data.objects.remove(o)
    for o in list(sc.collection.objects):
        bpy.data.objects.remove(o)
