"""The word INSTAR poured in amber over bark, with ants on it.

    blender -b --factory-startup -noaudio --python tools/blender/title.py -- [samples] [width]

Writes build/raw/title.npy (RGBA); tools/ui.py turns it into web/assets/ui/title.avif.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import importlib                                          # noqa: E402
from instar import mats, preview, rig, scene              # noqa: E402
from instar.geom import curve                             # noqa: E402
from instar.registry import ASSETS                        # noqa: E402
for f in sorted(os.listdir(os.path.join(HERE, 'assets'))):
    if f.endswith('.py') and not f.startswith('_'):
        importlib.import_module('assets.' + f[:-3])        # materials are shared between families

# Centre lines, one unit tall. (points, width along the way)
FLARE = [(0, 1.5), (0.07, 1.12), (0.25, 0.92), (0.5, 0.86), (0.75, 0.92), (0.93, 1.12), (1, 1.5)]
TIP = [(0, 1.45), (0.1, 1.05), (0.5, 0.95), (0.85, 0.8), (1, 0.45)]
BEAD = [(0, 0.55), (0.12, 0.95), (0.3, 1.0), (0.7, 1.0), (0.88, 0.95), (1, 0.55)]
LETTERS = [
    ('I', 0.30, [([(0.12, 0), (0.12, 1)], FLARE)]),
    ('N', 0.92, [([(0.08, 0), (0.08, 1)], FLARE), ([(0.72, 0), (0.72, 1)], FLARE), ([(0.05, 1.0), (0.4, 0.47), (0.74, 0.0)], TIP[::-1])]),
    ('S', 0.72, [([(0.55, 0.80), (0.44, 0.95), (0.27, 0.99), (0.11, 0.91), (0.07, 0.75), (0.17, 0.60), (0.33, 0.50), (0.49, 0.39), (0.56, 0.23), (0.47, 0.07),
                   (0.29, 0.01), (0.12, 0.06), (0.03, 0.21)], BEAD)]),
    ('T', 0.88, [([(0.40, 0), (0.40, 0.97)], FLARE), ([(0.0, 0.86), (0.08, 0.95), (0.4, 0.985), (0.72, 0.95), (0.80, 0.86)], [(0, 0.7), (0.15, 1), (0.5, 0.85), (0.85, 1), (1, 0.7)])]),
    ('A', 0.92, [([(0.02, 0), (0.22, 0.52), (0.42, 1.03)], [(0, 1.5), (0.1, 1.1), (0.6, 0.85), (1, 0.8)]), ([(0.82, 0), (0.62, 0.52), (0.42, 1.03)], [(0, 1.5), (0.1, 1.15), (0.6, 1), (1, 0.8)]),
                 ([(0.17, 0.33), (0.42, 0.37), (0.67, 0.33)], [(0, 0.7), (0.5, 0.6), (1, 0.7)])]),
    ('R', 0.80, [([(0.08, 0), (0.08, 1)], FLARE), ([(0.06, 0.97), (0.28, 0.985), (0.49, 0.89), (0.53, 0.73), (0.43, 0.56), (0.24, 0.49), (0.08, 0.49)], [(0, 0.8), (0.4, 1), (0.8, 0.9), (1, 0.6)]),
                 ([(0.27, 0.50), (0.47, 0.25), (0.72, -0.02)], [(0, 0.8), (0.6, 1), (0.85, 1.15), (1, 0.7)])]),
]
W = 0.175


def stroke(pts, widths, x0, grow=0.0, depth=0.2, z=0.0, n=54, k=26):
    pts = np.array(pts, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    t = np.linspace(0, 1, n)
    p = np.stack([curve(s / s[-1], pts[:, i], t) for i in (0, 1)], 1)
    d = np.gradient(p, axis=0)
    d /= np.linalg.norm(d, axis=1)[:, None]
    w = curve([a for a, _ in widths], [b for _, b in widths], t) * W + grow
    if grow:
        p[0] -= d[0] * grow / 2
        p[-1] += d[-1] * grow / 2
    a = np.linspace(0, 2 * math.pi, k, endpoint=False)
    c, q = np.sign(np.cos(a)) * abs(np.cos(a)) ** 0.75, np.sign(np.sin(a)) * abs(np.sin(a)) ** 0.75
    side = np.stack([-d[:, 1], d[:, 0]], 1)
    v = np.zeros((n, k, 3))
    v[..., 0] = x0 + p[:, None, 0] + side[:, None, 0] * c * w[:, None] / 2
    v[..., 2] = p[:, None, 1] + side[:, None, 1] * c * w[:, None] / 2
    v[..., 1] = z + q * depth / 2 * (0.75 + 0.25 * (w / w.max())[:, None])
    f = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n - 1) for j in range(k)]
    f += [tuple(range(k))[::-1], tuple((n - 1) * k + j for j in range(k))]
    return v.reshape(-1, 3), f


def solid(name, strokes, voxel, smooth, mat, rough=0.0):
    vs, fs = [], []
    for v, f in strokes:
        o = sum(len(a) for a in vs)
        vs.append(v)
        fs += [tuple(i + o for i in q) for q in f]
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.concatenate(vs).tolist(), [], fs)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('r', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', voxel
    m = ob.modifiers.new('s', 'SMOOTH')
    m.iterations, m.factor = smooth, 0.5
    if rough:
        tx = bpy.data.textures.new(name, 'MUSGRAVE' if hasattr(bpy.types, 'MusgraveTexture') else 'CLOUDS')
        tx.noise_scale = 0.09
        m = ob.modifiers.new('d', 'DISPLACE')
        m.texture, m.strength, m.mid_level = tx, rough, 0.5
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    dg = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = done
    for p in done.polygons:
        p.use_smooth = True
    done.materials.clear()
    done.materials.append(mat)
    return ob


def nodes(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    return m, nt, nt.nodes['Principled BSDF'], nt.nodes['Material Output']


def amber():
    """Honey at the edges, embers in the depth, bubbles and dust inside."""
    m, nt, b, out = nodes('amber')
    n = nt.nodes
    link = nt.links.new
    tc, noise, ramp = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeValToRGB')
    noise.inputs['Scale'].default_value = 2.6
    noise.inputs['Detail'].default_value = 7
    noise.inputs['Distortion'].default_value = 1.4
    link(tc.outputs['Object'], noise.inputs['Vector'])
    # Lighter towards the foot, where the light behind comes through.
    sep, high = n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeMath')
    link(tc.outputs['Object'], sep.inputs[0])
    high.operation = 'MULTIPLY_ADD'
    link(sep.outputs[2], high.inputs[0])
    high.inputs[1].default_value = -0.34
    link(noise.outputs[0], high.inputs[2])
    link(high.outputs[0], ramp.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.06, (0.30, 0.040, 0.002, 1)
    e[1].position, e[1].color = 0.62, (1.0, 0.50, 0.055, 1)
    mid = e.new(0.32)
    mid.color = (0.82, 0.215, 0.008, 1)
    # Bubbles and specks: small cells, darker rim, bright middle.
    cell, dots = n.new('ShaderNodeTexVoronoi'), n.new('ShaderNodeValToRGB')
    cell.inputs['Scale'].default_value = 17
    link(tc.outputs['Object'], cell.inputs['Vector'])
    link(cell.outputs['Distance'], dots.inputs[0])
    d = dots.color_ramp.elements
    d[0].position, d[0].color = 0.05, (1.0, 0.86, 0.45, 1)
    d[1].position, d[1].color = 0.16, (1, 1, 1, 1)
    ring = d.new(0.105)
    ring.color = (0.40, 0.15, 0.03, 1)
    mix = n.new('ShaderNodeMix')
    mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
    mix.inputs[0].default_value = 0.75
    link(ramp.outputs[0], mix.inputs[6])
    link(dots.outputs[0], mix.inputs[7])
    link(mix.outputs[2], b.inputs['Base Color'])
    link(mix.outputs[2], b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 0.30
    b.inputs['Roughness'].default_value = 0.09
    b.inputs['IOR'].default_value = 1.54
    b.inputs['Subsurface Weight'].default_value = 1.0
    b.inputs['Subsurface Radius'].default_value = (0.5, 0.13, 0.02)
    b.inputs['Subsurface Scale'].default_value = 0.35
    b.inputs['Coat Weight'].default_value = 1.0
    b.inputs['Coat Roughness'].default_value = 0.025
    fine, bump = n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')
    fine.inputs['Scale'].default_value = 11
    fine.inputs['Detail'].default_value = 5
    link(tc.outputs['Object'], fine.inputs['Vector'])
    link(fine.outputs[0], bump.inputs['Height'])
    bump.inputs['Strength'].default_value = 0.22
    bump.inputs['Distance'].default_value = 0.025
    link(bump.outputs[0], b.inputs['Normal'])
    return m


def bark():
    m, nt, b, out = nodes('bark')
    n = nt.nodes
    tc, mp, noise, ramp, bump = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeValToRGB'), n.new('ShaderNodeBump')
    mp.inputs['Scale'].default_value = (14, 14, 3.4)
    noise.inputs['Detail'].default_value = 9
    noise.inputs['Roughness'].default_value = 0.62
    nt.links.new(tc.outputs['Object'], mp.inputs[0])
    nt.links.new(mp.outputs[0], noise.inputs['Vector'])
    nt.links.new(noise.outputs[0], ramp.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.36, (0.010, 0.005, 0.002, 1)
    e[1].position, e[1].color = 0.72, (0.13, 0.066, 0.028, 1)
    nt.links.new(ramp.outputs[0], b.inputs['Base Color'])
    nt.links.new(noise.outputs[0], bump.inputs['Height'])
    bump.inputs['Strength'].default_value = 0.9
    bump.inputs['Distance'].default_value = 0.05
    nt.links.new(bump.outputs[0], b.inputs['Normal'])
    b.inputs['Roughness'].default_value = 0.72
    return m


def feeler(points, r0, r1, mat, beads=0):
    cu = bpy.data.curves.new('feeler', 'CURVE')
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.resolution_u = '3D', 1.0, 6, 20
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(points) - 1)
    for i, (bp, p) in enumerate(zip(sp.bezier_points, points)):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
        t = i / (len(points) - 1)
        bp.radius = r0 + (r1 - r0) * t
    ob = bpy.data.objects.new('feeler', cu)
    cu.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)


def word():
    """The scene with letters, bark and ants: (scene, amber, width, where each letter starts)."""
    sc = scene.reset()
    sc.view_settings.view_transform = 'Standard'
    lib = scene.Mats()
    x, gold, back, at = 0.0, [], [], {}
    for ch, adv, strokes in LETTERS:
        at[ch] = x
        for pts, w in strokes:
            gold.append(stroke(pts, w, x))
            back.append(stroke(pts, w, x, grow=0.085, depth=0.17, z=0.105))
        x += adv + 0.13
    right = x - 0.13
    AMBER, BARK = amber(), bark()
    solid('amber', gold, 0.011, 9, AMBER)
    solid('bark', back, 0.011, 3, BARK, rough=0.035)

    chitin, nt, b, _ = nodes('chitin')
    b.inputs['Base Color'].default_value = (0.085, 0.022, 0.008, 1)
    b.inputs['Roughness'].default_value = 0.25
    b.inputs['Coat Weight'].default_value = 0.6
    ix = at['I'] + 0.12
    for s in (-1, 1):
        feeler([(ix + 0.03 * s, 0.0, 1.03), (ix + 0.10 * s, -0.03, 1.17), (ix + 0.19 * s, -0.05, 1.235), (ix + 0.30 * s, -0.07, 1.20), (ix + 0.36 * s, -0.09, 1.10)], 0.021, 0.013, chitin)

    # Foragers on the face of the letters: their up is towards the camera.
    ant = ASSETS['forager'][1]()
    walk = next(c for c in ant.clips if c[0] == 'walk')
    fr = rig.sample(ant, walk)
    ps = [p for p in ant.parts if p.variant == 0]
    co = np.concatenate([p.co for p in ps])
    size = np.ptp(co[:, 0])
    for i, (ch, px, py, turn, scale) in enumerate([('N', 0.71, 0.60, 82, 0.40), ('A', 0.45, 0.385, 176, 0.36), ('S', 0.33, 0.50, -32, 0.33)]):
        ob = scene.make_object(f'ant{i}', ps, lib, posed=preview.poser(ant, fr[(i * 7 + 3) % len(fr)]))
        k = scale / size
        a = math.radians(turn)
        # Columns: where the ant's x, y and z axes go.
        fx, fz = np.array([math.cos(a), 0, math.sin(a)]), np.array([0, -1, 0])
        fy = np.cross(fz, fx)
        m = Matrix([[fx[r] * k, fy[r] * k, fz[r] * k, (at[ch] + px, -0.098, py)[r]] for r in range(3)] + [[0, 0, 0, 1]])
        ob.matrix_world = m
    lib.use('beauty')
    return sc, AMBER, right, at


def ambience(sc, strength=0.55):
    w = sc.world
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background') or w.node_tree.nodes.new('ShaderNodeBackground')
    out = w.node_tree.nodes.get('World Output') or w.node_tree.nodes.new('ShaderNodeOutputWorld')
    w.node_tree.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs[0].default_value, bg.inputs[1].default_value = (0.30, 0.34, 0.36, 1), strength


def area(sc, pos, look, size, power, color):
    li = bpy.data.lights.new('area', 'AREA')
    li.shape, li.size, li.size_y, li.energy, li.color = 'RECTANGLE', size[0], size[1], power, color
    ob = bpy.data.objects.new('area', li)
    ob.location = pos
    ob.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(ob)
    return ob


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    samples, width = int(args[0]) if args else 256, int(args[1]) if len(args) > 1 else 1600
    sc, _, right, _ = word()
    mid = right / 2
    # Warm key from the upper left, cool fill, a strong light behind for the glow.
    ambience(sc)
    area(sc, (mid - 2.2, -2.6, 3.0), (mid, 0, 0.5), (2.4, 0.5), 120, (1.0, 0.88, 0.70))
    area(sc, (mid + 3.2, -2.4, 1.2), (mid, 0, 0.4), (0.7, 1.8), 30, (0.62, 0.78, 1.0))
    area(sc, (mid, 1.5, 2.2), (mid, 0, 0.7), (6.0, 0.5), 130, (1.0, 0.66, 0.30))
    sc.render.film_transparent = True
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    span, top, bottom = right + 0.62, 1.34, -0.17
    high = int(width * (top - bottom) / span)
    dist = 9.0
    im = preview.shoot(sc, (mid, -dist, 1.35), (mid, 0, (top + bottom) / 2), width, high, fov=math.degrees(2 * math.atan(span / 2 / dist)), samples=samples)
    os.makedirs(f'{ROOT}/build/raw', exist_ok=True)
    preview.save_rgba(im, f'{ROOT}/build/raw/title.npy')
    print('title', width, high)


if __name__ == '__main__':
    main()
    sys.stdout.flush()
    os._exit(0)
