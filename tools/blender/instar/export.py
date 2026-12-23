"""Write the .imdl model file (layout in docs/ASSETS.md)."""
import json
import struct
import bpy
import numpy as np
from . import mats, rig
from .scene import make_object

VERTEX = np.dtype([('pos', '<u2', 3), ('aux', '<u2'), ('nrm', '<i2', 2), ('tan', '<i2', 2), ('uv', '<u2', 2),
                   ('b0', 'u1'), ('b1', 'u1'), ('w0', 'u1'), ('mat', 'u1'), ('var', 'u1'), ('pad', 'u1', 3)])
assert VERTEX.itemsize == 28

TO_RENDER = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)


def octa(n):
    n = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9)
    f = (1 - np.abs(n[:, [1, 0]])) * np.where(n[:, :2] >= 0, 1, -1)
    return np.where(n[:, 2:3] < 0, f, n[:, :2])


def snorm(x):
    return np.round(np.clip(x, -1, 1) * 32767).astype('<i2')


def lod_mesh(model, lib, rects, level, target):
    parts = [p for p in model.parts if p.lod >= level]
    ob = make_object(f'lod{level}', parts, lib, rects, bones=[b[0] for b in model.bones])
    tri = sum(len(f) - 2 for p in parts for f in p.faces)
    if tri > target:
        ob.modifiers.new('t', 'TRIANGULATE')
        d = ob.modifiers.new('d', 'DECIMATE')
        d.ratio = target / tri
        d.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    me.calc_loop_triangles()
    me.calc_tangents(uvmap='uv')
    L, V = len(me.loops), len(me.vertices)

    def get(coll, field, n, k=1, dt='f4'):
        a = np.empty(n * k, dt)
        coll.foreach_get(field, a)
        return a.reshape(n, k) if k > 1 else a
    vi = get(me.loops, 'vertex_index', L, 1, 'i4')
    co = get(me.vertices, 'co', V, 3)[vi]
    nr = get(me.loops, 'normal', L, 3)
    tn = get(me.loops, 'tangent', L, 3)
    sg = get(me.loops, 'bitangent_sign', L)
    uv = get(me.uv_layers['uv'].data, 'uv', L, 2)
    aux = get(me.attributes['aux'].data, 'value', V)[vi]
    own = get(me.attributes['nrm'].data, 'vector', V, 3)[vi]
    has = np.linalg.norm(own, axis=1) > 0.5
    nr = np.where(has[:, None], own / np.maximum(np.linalg.norm(own, axis=1, keepdims=True), 1e-6), nr)
    T = len(me.loop_triangles)
    tl = get(me.loop_triangles, 'loops', T, 3, 'i4')
    tm = get(me.loop_triangles, 'material_index', T, 1, 'i4')
    slot = np.zeros(L, int)
    slot[tl.ravel()] = np.repeat(tm, 3)
    # Two strongest bones per vertex.
    B = len(model.bones)
    W = np.zeros((V, B), 'f4')
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    o = np.argsort(-W, 1)[:, :2]
    if o.shape[1] < 2:
        o = np.repeat(o, 2, 1)
    w = np.take_along_axis(W, o, 1)
    w0 = w[:, 0] / np.maximum(w.sum(1), 1e-6) if B > 1 else np.ones(V)
    w0 = np.where(w.sum(1) < 1e-6, 1, w0)
    slots = [(m, int(v)) for m, v in json.loads(ob['slots'])]
    kinds = np.array([mats.KINDS.index(mats.REGISTRY[m][0]) for m, _ in slots])
    var = np.array([v for _, v in slots])
    out = dict(co=co @ TO_RENDER.T, nr=nr @ TO_RENDER.T, tn=tn @ TO_RENDER.T, sg=sg, uv=uv, aux=aux,
               b0=o[vi, 0], b1=o[vi, 1], w0=w0[vi], mat=kinds[slot], var=var[slot], tri=tl)
    bpy.data.objects.remove(ob)
    return out


def export(model, lib, rects, path):
    lods = []
    for i, t in enumerate(model.tris):
        lods.append(lod_mesh(model, lib, rects, i, t))
    lo = np.min([l['co'].min(0) for l in lods], 0) - 1e-4
    hi = np.max([l['co'].max(0) for l in lods], 0) + 1e-4
    verts, index, table = [], [], []
    for l in lods:
        a = np.zeros(len(l['co']), VERTEX)
        a['pos'] = np.round((l['co'] - lo) / (hi - lo) * 65535)
        a['aux'] = np.round(np.clip(l['aux'], 0, 1) * 65535)
        a['nrm'], a['tan'] = snorm(octa(l['nr'])), snorm(octa(l['tn']))
        u = l['uv'].copy()
        u[:, 1] = 1 - u[:, 1]
        a['uv'] = np.round(np.clip(u, 0, 1) * 65535)
        a['b0'], a['b1'] = l['b0'], l['b1']
        a['w0'] = np.round(l['w0'] * 255)
        a['mat'] = l['mat'] | np.where(l['sg'] < 0, 128, 0)
        a['var'] = l['var']
        u, inv = np.unique(a.view('V28'), return_inverse=True)
        inv = inv.reshape(-1)
        # First-use order keeps the vertex cache reasonably warm.
        idx = inv[l['tri'].ravel()]
        first, seen = np.full(len(u), -1), 0
        order = []
        for k in idx:
            if first[k] < 0:
                first[k] = seen
                order.append(k)
                seen += 1
        assert seen < 65536, f'{model.name}: {seen} vertices'
        verts.append(u[order].tobytes())
        index.append(first[idx].astype('<u2').tobytes())
        table.append((seen, len(idx)))
    skinned = bool(model.clips)
    frames, clips, start = [], [], 0
    if skinned:
        for c in model.clips:
            fr = rig.sample(model, c)
            clips.append((c[0], start, len(fr), c[2], c[3]))
            frames += fr
            start += len(fr)
    rad = max([1e-3] + [float(np.abs(T).max()) for _, T, _ in frames]) * 1.0001
    with open(path, 'wb') as f:
        f.write(b'IMDL' + struct.pack('<II', 1, int(skinned)))
        f.write(struct.pack('<8f', *lo, *hi, rad, model.stride))
        f.write(struct.pack('<5I', len(lods), len(model.bones) if skinned else 0, len(clips), start, len(model.points)))
        for v, i in table:
            f.write(struct.pack('<IIfI', v, i, 0.0, 0))
        for n, s, k, fps, loop in clips:
            f.write(struct.pack('<16sIIfI', n.encode(), s, k, fps, int(loop)))
        for n, at, val, bone in model.points:
            f.write(struct.pack('<16s4fI', n.encode(), *(TO_RENDER @ at), val, model.bone_index(bone) if skinned else 0))
        for b in verts:
            f.write(b)
        for b in index:
            f.write(b)
            if len(b) % 4:
                f.write(b'\0\0')
        for R, T, S in frames:
            for r, t, s in zip(R, T, S):
                q = rig.quat(TO_RENDER @ r @ TO_RENDER.T)
                f.write(np.concatenate([snorm(q), snorm(TO_RENDER @ t / rad)]).tobytes())
                # Scale 0..4 in 14 bits of headroom, then padding to 16 bytes.
                f.write(struct.pack('<H', int(round(min(max(s, 0), 3.999) * 16384))))
    return table
