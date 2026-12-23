"""Contact sheets for judging a model by eye without starting the game."""
import math
import os
import bpy
import numpy as np
from . import mats, rig
from .scene import make_object

GROUND = '#4a3a28'


def world(sc):
    w = sc.world
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out, bg = nt.nodes.new('ShaderNodeOutputWorld'), nt.nodes.new('ShaderNodeBackground')
    tc, sep, ramp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    nt.links.new(sep.outputs[2], ramp.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (0.10, 0.12, 0.05, 1)
    e[1].position, e[1].color = 0.55, (0.55, 0.72, 0.95, 1)
    m = e.new(0.12)
    m.color = (0.35, 0.42, 0.25, 1)
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 0.9
    nt.links.new(bg.outputs[0], out.inputs[0])
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy, sun.angle, sun.color = 4.5, 0.03, (1.0, 0.9, 0.74)
    o = bpy.data.objects.new('sun', sun)
    o.rotation_euler = (math.radians(42), math.radians(-18), math.radians(35))
    sc.collection.objects.link(o)


def floor(sc):
    if '_floor' not in mats.REGISTRY:
        mats.earth('_floor', GROUND, '#241a10', '#77624a', grain=30)
    b = mats.Built('_floor')
    b.use('beauty')
    bpy.ops.mesh.primitive_plane_add(size=60)
    ob = bpy.context.object
    a = ob.data.attributes.new('rest', 'FLOAT_VECTOR', 'POINT')
    co = np.empty(len(ob.data.vertices) * 3, 'f4')
    ob.data.vertices.foreach_get('co', co)
    a.data.foreach_set('vector', co)
    ob.data.materials.append(b.mat)
    return ob


def shoot(sc, eye, look, w, h, fov=30, samples=48, path=None):
    cam = bpy.data.objects.get('cam')
    if cam is None:
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        sc.collection.objects.link(cam)
        sc.camera = cam
    from mathutils import Vector
    eye, look = Vector(eye), Vector(look)
    cam.location = eye
    cam.rotation_euler = (look - eye).to_track_quat('-Z', 'Y').to_euler()
    cam.data.angle = math.radians(fov)
    cam.data.clip_start = 0.005
    r = sc.render
    r.use_persistent_data = True
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.use_denoising = True
    r.image_settings.file_format = 'PNG'
    tmp = path or os.path.join(bpy.app.tempdir, 'v.png')
    r.filepath = tmp
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(tmp)
    a = np.empty(w * h * 4, 'f4')
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1]


def save(rows, path):
    a = np.concatenate([np.concatenate(r, 1) for r in rows], 0)
    h, w = a.shape[:2]
    im = bpy.data.images.new('sheet', w, h, alpha=False)
    im.pixels.foreach_set(a[::-1].astype('f4').ravel())
    im.filepath_raw, im.file_format = path, 'JPEG' if path.endswith('jpg') else 'PNG'
    im.save()
    bpy.data.images.remove(im)


def poser(model, frame):
    R, T, S = frame
    ix = {b[0]: i for i, b in enumerate(model.bones)}

    def f(p):
        a = np.array([ix[b] for b in p.b0])
        c = np.array([ix[b] for b in p.b1])
        at = lambda k: np.einsum('nij,nj->ni', R[k], p.co) * S[k][:, None] + T[k]
        return at(a) * p.w0[:, None] + at(c) * (1 - p.w0)[:, None]
    return f


def visible(model, variant):
    return [p for p in model.parts if p.variant == 0 or p.variant & variant]


def sheet(model, lib, path, variant=0, wh=(560, 420), samples=48, pose=None):
    """Six fixed views: in-game angle, front three-quarter, side, top, rear, macro."""
    sc = bpy.context.scene
    ps = visible(model, variant)
    ob = make_object('view', ps, lib, posed=pose)
    lib.use('beauty')
    fl = floor(sc)
    co = np.concatenate([p.co for p in ps])
    lo, hi = np.percentile(co, 0.5, 0), np.percentile(co, 99.5, 0)
    c, r = (lo + hi) / 2, float(np.linalg.norm(hi - lo)) / 2
    d = r / math.sin(math.radians(15)) * 0.92
    cam = lambda az, el, k=1.0: c + d * k * np.array([math.cos(math.radians(az)) * math.cos(math.radians(el)),
                                                      math.sin(math.radians(az)) * math.cos(math.radians(el)), math.sin(math.radians(el))])
    w, h = wh
    v = [shoot(sc, cam(-50, 50), c, w, h, samples=samples), shoot(sc, cam(-35, 16), c, w, h, samples=samples),
         shoot(sc, cam(-90, 6), c, w, h, samples=samples), shoot(sc, cam(-90.1, 89), c, w, h, samples=samples),
         shoot(sc, cam(145, 28), c, w, h, samples=samples), shoot(sc, cam(-28, 22, 0.5), c + (r * 0.25, 0, 0), w, h, samples=samples)]
    save([v[:3], v[3:]], path)
    bpy.data.objects.remove(ob)
    bpy.data.objects.remove(fl)


def clips(model, lib, path, frames=7, cell=300, samples=48, only=None, variant=0, el=32):
    """One row per clip, evenly spaced frames, all in a single render."""
    sc = bpy.context.scene
    fl = floor(sc)
    ps = visible(model, variant)
    co = np.concatenate([p.co for p in ps])
    lo, hi = np.percentile(co, 0.3, 0), np.percentile(co, 99.7, 0)
    w = max(hi[0] - lo[0], hi[1] - lo[1]) * 1.25
    e = math.radians(el)
    tall = (hi[1] - lo[1]) * math.sin(e) + (hi[2] - lo[2]) * math.cos(e)
    dy = tall * 1.35 / math.sin(e)
    rows = [c for c in model.clips if not only or c[0] in only]
    obs = []
    for r, cl in enumerate(rows):
        fr = rig.sample(model, cl)
        for k in range(frames):
            i = min(len(fr) - 1, round(k * (len(fr) / frames if cl[3] else (len(fr) - 1) / (frames - 1))))
            ob = make_object('view', ps, lib, posed=poser(model, fr[i]))
            ob.location = (k * w, -r * dy, 0)
            obs.append(ob)
    lib.use('beauty')
    cx, cy = (frames - 1) * w / 2, -(len(rows) - 1) * dy / 2
    span = frames * w
    high = len(rows) * dy * math.sin(e) + (hi[2] - lo[2]) * math.cos(e) * 0.4
    cam = bpy.data.objects.new('grid', bpy.data.cameras.new('grid'))
    sc.collection.objects.link(cam)
    d = span * 3
    cam.location = (cx, cy - d * math.cos(e), d * math.sin(e))
    cam.rotation_euler = (math.radians(90) - e, 0, 0)
    cam.data.type, cam.data.ortho_scale, cam.data.clip_end = 'ORTHO', max(span, high), 1000
    old, sc.camera = sc.camera, cam
    r = sc.render
    r.resolution_x, r.resolution_y = int(cell * frames), int(cell * frames * high / span)
    sc.cycles.samples, sc.cycles.use_denoising = samples, True
    r.image_settings.file_format, r.filepath = 'JPEG', path
    bpy.ops.render.render(write_still=True)
    sc.camera = old
    for o in obs + [fl, cam]:
        bpy.data.objects.remove(o)


def icon(model, lib, path, px=192, variant=0, az=-38, el=24, pose=None, close=False):
    """Portrait with a transparent background for the interface. `close` leaves
    the outer legs out of the picture, for the sake of the body and the face."""
    sc = bpy.context.scene
    ps = [p for p in visible(model, variant)]
    ob = make_object('view', ps, lib, posed=pose)
    lib.use('beauty')
    co = np.concatenate([pose(p) if pose else p.co for p in ps])
    lo, hi = np.percentile(co, 1, 0), np.percentile(co, 99, 0)
    if close:
        size = hi - lo
        body = co[(abs(co[:, 1] - (lo[1] + hi[1]) / 2) < size[1] * 0.13) & (co[:, 2] > lo[2] + size[2] * 0.16)]
        lo, hi = np.percentile(body, 1.5, 0), np.percentile(body, 98.5, 0)
        lo[0] += (hi[0] - lo[0]) * 0.10
    c, r = (lo + hi) / 2, float(np.linalg.norm(hi - lo)) / 2
    d = r / math.sin(math.radians(12)) * (0.86 if close else 0.82)
    a, e = math.radians(az), math.radians(el)
    eye = c + d * np.array([math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)])
    sc.render.film_transparent = True
    im = shoot(sc, eye, c, px, px, fov=24, samples=96)
    save_rgba(im, path)
    sc.render.film_transparent = False
    bpy.data.objects.remove(ob)


def save_rgba(a, path):
    np.save(path, (np.clip(a, 0, 1) * 255 + 0.5).astype('u1'))
