"""Blender plumbing: device setup, turning parts into mesh objects."""
import json
import bpy
import numpy as np
from . import mats


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'NONE'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            on = [d for d in prefs.devices if d.type == kind]
            for d in prefs.devices:
                d.use = d.type == kind
            if on:
                sc.cycles.device = 'GPU'
                break
        except TypeError:
            continue
    sc.view_settings.view_transform = 'AgX'
    sc.world = bpy.data.worlds.new('w')
    return sc


class Mats:
    """One Blender material per (name, tag), built on demand."""

    def __init__(self):
        self.made = {}

    def get(self, name):
        if name not in self.made:
            if name not in mats.REGISTRY:
                raise KeyError(f'material {name!r} was never defined')
            self.made[name] = mats.Built(name)
        return self.made[name]

    def use(self, channel, image=None):
        for b in self.made.values():
            b.use(channel, image)


def spans(p):
    """Part UVs normalised to 0..1."""
    a = np.concatenate(p.uv)
    lo, hi = a.min(0), a.max(0)
    return lo, np.maximum(hi - lo, 1e-9)


def make_object(name, parts, lib, rects=None, bones=None, posed=None):
    """Join parts into one mesh object. Attributes: rest, local, span, aux,
    team, nrm; UV map 'uv' when packing rectangles are given; one vertex group
    per bone. `posed(part) -> co` overrides positions for previews."""
    co, rest, aux, team, nrm = [], [], [], [], []
    loops, starts, totals, slot, smooth = [], [], [], [], []
    uv, local, span = [], [], []
    slots, base, groups = {}, 0, []
    for p in parts:
        key = (p.mat, p.variant)
        k = slots.setdefault(key, len(slots))
        co.append(posed(p) if posed else p.co)
        rest.append(p.co)
        aux.append(p.aux)
        team.append(p.team)
        nrm.append(p.nrm if p.nrm is not None else np.zeros_like(p.co))
        lo, sz = spans(p)
        r = rects.get((p.uid, p.mat)) if rects else None
        for f, u in zip(p.faces, p.uv):
            starts.append(len(loops))
            totals.append(len(f))
            loops.extend(i + base for i in f)
            slot.append(k)
            smooth.append(p.smooth)
            s = (u - lo) / sz
            local.append(u)
            span.append(s)
            if r is not None:
                x, y, w, h, turned = r
                q = s[:, ::-1] * (1, -1) + (0, 1) if turned else s
                uv.append(np.stack([x + q[:, 0] * w, y + q[:, 1] * h], 1))
        groups.append((base, p))
        base += len(p.co)
    me = bpy.data.meshes.new(name)
    me.vertices.add(base)
    me.vertices.foreach_set('co', np.concatenate(co).astype('f4').ravel())
    me.loops.add(len(loops))
    me.loops.foreach_set('vertex_index', np.array(loops, 'i4'))
    me.polygons.add(len(starts))
    me.polygons.foreach_set('loop_start', np.array(starts, 'i4'))
    me.polygons.foreach_set('loop_total', np.array(totals, 'i4'))
    me.update(calc_edges=True)
    me.polygons.foreach_set('material_index', np.array(slot, 'i4'))
    me.polygons.foreach_set('use_smooth', np.array(smooth, bool))

    def point(nm, kind, field, data):
        a = me.attributes.new(nm, kind, 'POINT')
        a.data.foreach_set(field, np.concatenate(data).astype('f4').ravel())

    def corner(nm, data):
        d = np.concatenate(data)
        a = me.attributes.new(nm, 'FLOAT_VECTOR', 'CORNER')
        a.data.foreach_set('vector', np.concatenate([d, np.zeros((len(d), 1))], 1).astype('f4').ravel())
    point('rest', 'FLOAT_VECTOR', 'vector', rest)
    point('nrm', 'FLOAT_VECTOR', 'vector', nrm)
    point('aux', 'FLOAT', 'value', aux)
    point('team', 'FLOAT', 'value', team)
    corner('local', local)
    corner('span', span)
    if rects:
        layer = me.uv_layers.new(name='uv')
        layer.data.foreach_set('uv', np.concatenate(uv).astype('f4').ravel())
        me.uv_layers.active = layer
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for (m, _v) in slots:
        me.materials.append(lib.get(m).mat)
    ob['slots'] = json.dumps([[m, v] for m, v in slots])
    if bones:
        vg = {b: ob.vertex_groups.new(name=b) for b in bones}
        for off, p in groups:
            for b in set(p.b0) | set(p.b1):
                if b not in vg:
                    raise KeyError(f'part bound to unknown bone {b!r}')
                w = np.where(p.b0 == b, p.w0, 0) + np.where((p.b1 == b) & (p.b1 != p.b0), 1 - p.w0, 0)
                for val in np.unique(np.round(w, 3)):
                    if val > 0:
                        vg[b].add([int(i) + off for i in np.nonzero(np.round(w, 3) == val)[0]], float(val), 'REPLACE')
    me.validate()
    return ob
