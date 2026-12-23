"""Model files as Blender writes them (build/models, version 1) to the small ones
the game downloads (web/assets/models, version 2). Layout in docs/ASSETS.md.

    python tools/pack.py [name...]        every model when no name is given
"""
import os
import struct
import sys
import zlib
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Bits kept of the first ten columns of a vertex: position, sway weight, normal, tangent, uv.
KEPT = [(13, 0), (13, 0), (13, 0), (8, 0), (9, 1), (9, 1), (7, 1), (7, 1), (13, 0), (13, 0)]


def planes(a):
    a = np.asarray(a).astype('<u2')
    return (a & 255).astype('u1').tobytes() + (a >> 8).astype('u1').tobytes()


def zigzag(d):
    d = np.asarray(d).astype('u2').astype('i2')
    return ((d << 1) ^ (d >> 15)).astype('u2')


def delta(a):
    a = np.asarray(a).astype('i4')
    return np.diff(a, prepend=np.zeros((1,) + a.shape[1:], 'i4'), axis=0)


def first_use(ix, n):
    """New order of the vertices: as the triangles need them, unused ones last."""
    seen, first = np.unique(ix, return_index=True)
    order = seen[np.argsort(first)]
    order = np.concatenate([order, np.setdiff1d(np.arange(n), order)]).astype('i8')
    to = np.empty(n, 'i8')
    to[order] = np.arange(n)
    return order, to


def pack(b):
    magic, version, _ = struct.unpack_from('<4sII', b)
    assert magic == b'IMDL' and version == 1, 'not a version 1 model'
    lods, bones, clips, frames, points = struct.unpack_from('<5I', b, 44)
    table = [struct.unpack_from('<II', b, 64 + 16 * i) for i in range(lods)]
    at = 64 + 16 * lods + 32 * clips + 36 * points
    out = [b[:4], struct.pack('<I', 2), b[8:at]]
    verts, index = [], []
    for v, _ in table:
        verts.append(np.frombuffer(b, '<u2', v * 14, at).reshape(v, 14))
        at += v * 28
    for _, i in table:
        index.append(np.frombuffer(b, '<u2', i, at).astype('i8'))
        at += (i * 2 + 3) // 4 * 4
    anim = np.frombuffer(b, '<u2', frames * bones * 8, at).reshape(frames, bones, 8)
    assert at + anim.nbytes == len(b), 'model file has a tail'
    for k, (v, ix) in enumerate(zip(verts, index)):
        order, to = first_use(ix, len(v))
        v, index[k] = v[order], to[ix]
        for c, (bits, signed) in enumerate(KEPT):
            x = v[:, c].astype('i2').astype('f8') / 32767 if signed else v[:, c] / 65535
            out.append(planes(zigzag(delta(np.round(x * ((1 << (bits - signed)) - 1))))))
        out += [planes(v[:, c]) for c in range(10, 14)]
    for ix in index:
        high = np.maximum.accumulate(np.concatenate([[-1], ix[:-1]])) if len(ix) else ix
        out.append(planes(high + 1 - ix))
    d = zigzag(delta(anim)) if frames else anim
    out += [planes(d[:, :, c].T.ravel()) for c in range(8)]
    return zlib.compress(b''.join(out), 9)


def one(name):
    b = open(f'{ROOT}/build/models/{name}.imdl', 'rb').read()
    p = pack(b)
    with open(f'{ROOT}/web/assets/models/{name}.imdl', 'wb') as f:
        f.write(p)
    return len(b), len(p)


def main(names):
    os.makedirs(f'{ROOT}/web/assets/models', exist_ok=True)
    names = names or sorted(f[:-5] for f in os.listdir(f'{ROOT}/build/models') if f.endswith('.imdl'))
    sizes = [one(n) for n in names if os.path.exists(f'{ROOT}/build/models/{n}.imdl')]
    if sizes:
        a, b = map(sum, zip(*sizes))
        print(f'  {len(sizes)} models packed: {a / 1e6:.1f} -> {b / 1e6:.1f} MB')


if __name__ == '__main__':
    main(sys.argv[1:])
