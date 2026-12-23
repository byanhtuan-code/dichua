"""The end of the trailer: an ant in amber, close enough to touch, then the whole word.

    blender -b --factory-startup -noaudio --python tools/trailer/logo.py -- 96 1920 0-184,188-380/4
    (samples, width, pictures; without them all from 0 to 379)

Writes build/film/logo/NNNN.png with a transparent background, 30 pictures a second. Towards
the end the camera hardly moves: edit.py makes up what is missing between two pictures.
Picture 60 is the blow on which the light goes on (picture 2560 of the trailer).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'blender'))
sys.dont_write_bytecode = True
import title                                               # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SAMPLES, WIDTH = int(args[0]) if args else 96, int(args[1]) if len(args) > 1 else 1920
wanted = args[2] if len(args) > 2 else '0-379'
FRAMES = []
for w in wanted.split(','):                                 # 5  or  0-184  or  188-380/4
    span, _, step = w.partition('/')
    a, _, b = span.partition('-')
    FRAMES += range(int(a), int(b or a) + 1, int(step or 1))
HIT, LAST = 60, 379

clamp = lambda x: min(max(x, 0.0), 1.0)
smooth = lambda x: clamp(x) ** 2 * (3 - 2 * clamp(x))
lerp = lambda a, b, t: a + (b - a) * t

sc, amber, right, at = title.word()
mid = right / 2
title.ambience(sc, 0.10)
key = title.area(sc, (mid - 2.2, -2.6, 3.0), (mid, 0, 0.5), (2.4, 0.5), 0, (1.0, 0.88, 0.70))
cool = title.area(sc, (mid + 3.2, -2.4, 1.2), (mid, 0, 0.4), (0.7, 1.8), 0, (0.62, 0.78, 1.0))
back = title.area(sc, (mid, 1.5, 2.2), (mid, 0, 0.7), (6.0, 0.5), 0, (1.0, 0.62, 0.26))
# A narrow light that wanders along the word: the glint on the amber.
glint = title.area(sc, (0, -2.0, 1.9), (0, 0, 0.5), (0.35, 0.9), 0, (1.0, 0.93, 0.82))
low = title.area(sc, (mid, 1.2, -1.4), (mid, 0, 0.5), (5.0, 0.4), 0, (1.0, 0.45, 0.12))
glow = amber.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.angle = math.radians(30)
cam.data.clip_start = 0.01
cam.data.dof.use_dof = True
ant = Vector((at['A'] + 0.45, -0.10, 0.385))


def pose(f):
    """Everything that moves, as it is at picture f."""
    t = f - HIT
    # The heart of the amber beats twice before the light goes on.
    beat = sum(math.exp(-((f - b) / 5.0) ** 2) for b in (16, 23, 44, 51))
    on = smooth(t / 3)
    flash = math.exp(-t / 9) if t >= 0 else 0
    ember = smooth(f / 30)
    back.data.energy = lerp(0.8 * ember + 5.0 * beat, 150 + 420 * flash, on)
    low.data.energy = lerp(0.5 * ember + 2.0 * beat, 26 + 60 * flash, on)
    key.data.energy = lerp(1.6 * ember, 78, on)
    cool.data.energy = lerp(1.5 * ember, 24, on)
    glow.default_value = lerp(0.015 * ember + 0.12 * beat, 0.26 + 0.5 * flash, on)
    run = (t - 50) / 70
    glint.location = (lerp(-1.6, right + 1.6, run), -2.0, 1.9)
    glint.data.energy = 60 * math.sin(math.pi * clamp(run)) ** 2
    # Out from the ant to the whole word: at once, then ever slower.
    u = 1 - (1 - clamp(t / 34)) ** 3 if t > 0 else 0
    d0, d1 = 1.05 + 0.0035 * f, 15.6 - 0.0046 * max(t, 0)
    d = math.exp(lerp(math.log(d0), math.log(d1), u))
    look = ant.lerp(Vector((mid, 0, 0.40)), u)
    side = lerp(-0.34, 0.0, u) + 0.0009 * max(t, 0) - 0.12 * u
    eye = look + Vector((math.sin(side), -math.cos(side), lerp(0.30, 0.055, u))).normalized() * d
    cam.location = eye
    cam.rotation_euler = (look - eye).to_track_quat('-Z', 'Y').to_euler()
    cam.data.dof.focus_distance = d
    cam.data.dof.aperture_fstop = lerp(1.1, 4.0, u) * 0.36


moving = [(cam, 'location'), (cam, 'rotation_euler'), (cam.data.dof, 'focus_distance'), (cam.data.dof, 'aperture_fstop'), (glint, 'location'), (glow, 'default_value')] + [(li.data, 'energy') for li in (key, cool, back, glint, low)]
for f in range(min(FRAMES) - 1, max(FRAMES) + 2):
    pose(f)
    for what, name in moving:
        what.keyframe_insert(name, frame=f)
r = sc.render
r.film_transparent = True
r.use_motion_blur, r.motion_blur_shutter = True, 0.5
r.use_persistent_data = True
r.resolution_x, r.resolution_y, r.resolution_percentage = WIDTH, WIDTH * 9 // 16, 100
r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = 'PNG', 'RGBA', '16'
sc.cycles.samples, sc.cycles.use_adaptive_sampling, sc.cycles.use_denoising = SAMPLES, True, True
out = f'{ROOT}/build/film/logo'
os.makedirs(out, exist_ok=True)
for f in FRAMES:
    sc.frame_set(f)
    r.filepath = f'{out}/{f:04d}.png'
    bpy.ops.render.render(write_still=True)
    print('picture', f, flush=True)
os._exit(0)
