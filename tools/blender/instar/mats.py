"""Procedural Cycles materials written as expressions.

    @material('red_chitin', kind='chitin')
    def _(g):
        n = g.noise(12)
        return dict(color=g.ramp(n, (0, '#3a0d04'), (1, '#8a2f12')), rough=0.3 + n * 0.1, height=n * 0.002)

Channels: color (albedo), rough 0..1, height (world units, becomes the normal
map), team 0..1 (how much of the surface wears the player's colour).
Frequencies are in cycles per tile, so a 0.6-tile ant wants noise at 8 to 300.
"""
import bpy

# Render material classes, shared with the shader. Order is the contract.
KINDS = ['chitin', 'soft', 'eye', 'wing', 'hair', 'glow', 'leaf', 'earth', 'fibre',
         'resin', 'stone', 'fungus', 'metal', 'wax', 'dew']

REGISTRY = {}


def material(name, kind):
    assert kind in KINDS, kind

    def deco(fn):
        REGISTRY[name] = (kind, fn)
        return fn
    return deco


def define(name, kind, fn):
    """Register without decorator syntax; returns the name for use as Part.mat."""
    REGISTRY[name] = (kind, fn)
    return name


def lin(c):
    """'#rrggbb' or an (r, g, b) in sRGB to linear RGBA."""
    if isinstance(c, str):
        c = c.lstrip('#')
        c = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c[:3]) + (1.0,)


class S:
    """A node socket you can do arithmetic on."""

    def __init__(self, g, sock):
        self.g, self.s = g, sock

    def __add__(a, b): return a.g.math('ADD', a, b)
    __radd__ = __add__
    def __sub__(a, b): return a.g.math('SUBTRACT', a, b)
    def __rsub__(a, b): return a.g.math('SUBTRACT', b, a)
    def __mul__(a, b): return a.g.math('MULTIPLY', a, b)
    __rmul__ = __mul__
    def __truediv__(a, b): return a.g.math('DIVIDE', a, b)
    def __rtruediv__(a, b): return a.g.math('DIVIDE', b, a)
    def __pow__(a, b): return a.g.math('POWER', a, b)
    def __neg__(a): return a.g.math('MULTIPLY', a, -1.0)
    def abs(a): return a.g.math('ABSOLUTE', a)
    def sin(a): return a.g.math('SINE', a)
    def cos(a): return a.g.math('COSINE', a)
    def fract(a): return a.g.math('FRACT', a)
    def floor(a): return a.g.math('FLOOR', a)
    def min(a, b): return a.g.math('MINIMUM', a, b)
    def max(a, b): return a.g.math('MAXIMUM', a, b)
    def sat(a): return a.g.math('MAXIMUM', a.g.math('MINIMUM', a, 1.0), 0.0)
    def step(a, lo, hi): return a.g.step(a, lo, hi)
    def inv(a): return a.g.math('SUBTRACT', 1.0, a)


class Graph:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()
        self._cache = {}

    def node(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, value, sock):
        if isinstance(value, S):
            self.nt.links.new(value.s, sock)
        elif value is None:
            pass
        elif isinstance(value, str):
            sock.default_value = lin(value)
        elif isinstance(value, (tuple, list)) and len(sock.default_value) == 4 and len(value) == 3:
            sock.default_value = tuple(value) + (1.0,)
        else:
            sock.default_value = value

    def once(self, key, make):
        if key not in self._cache:
            self._cache[key] = make()
        return self._cache[key]

    # --- inputs
    def pos(self):
        """Rest position in model space."""
        return self.once('pos', lambda: S(self, self.node('ShaderNodeAttribute', attribute_name='rest').outputs['Vector']))

    def xyz(self, vec=None):
        n = self.node('ShaderNodeSeparateXYZ')
        self.link(vec or self.pos(), n.inputs[0])
        return S(self, n.outputs[0]), S(self, n.outputs[1]), S(self, n.outputs[2])

    def normal(self):
        """Geometric normal in model space, as (x, y, z)."""
        return self.once('nrm', lambda: self.xyz(S(self, self.node('ShaderNodeTexCoord').outputs['Normal'])))

    def attr(self, name):
        """Vertex attribute: 'aux', 'team', or anything in Part.extra_attrs."""
        return self.once('a_' + name, lambda: S(self, self.node('ShaderNodeAttribute', attribute_name=name).outputs['Fac']))

    def uv(self):
        """Part UVs in world units: (around, along)."""
        n = self.once('uv', lambda: self.node('ShaderNodeAttribute', attribute_name='local'))
        x, y, _ = self.once('uvx', lambda: self.xyz(S(self, n.outputs['Vector'])))
        return x, y

    def span(self):
        """Part UVs normalised to 0..1: (around, along)."""
        n = self.once('span', lambda: self.node('ShaderNodeAttribute', attribute_name='span'))
        x, y, _ = self.once('spanx', lambda: self.xyz(S(self, n.outputs['Vector'])))
        return x, y

    def vec(self, x, y, z=0.0):
        n = self.node('ShaderNodeCombineXYZ')
        for i, v in enumerate((x, y, z)):
            self.link(v, n.inputs[i])
        return S(self, n.outputs[0])

    def stretch(self, sx, sy, sz, vec=None, offset=(0, 0, 0)):
        """Coordinates scaled per axis, for anisotropic noise."""
        n = self.node('ShaderNodeMapping')
        self.link(vec or self.pos(), n.inputs['Vector'])
        n.inputs['Scale'].default_value = (sx, sy, sz)
        n.inputs['Location'].default_value = offset
        return S(self, n.outputs[0])

    # --- textures
    def noise(self, scale, detail=4.0, rough=0.5, distort=0.0, vec=None, seed=0.0):
        n = self.node('ShaderNodeTexNoise', noise_dimensions='4D')
        self.link(vec or self.pos(), n.inputs['Vector'])
        n.inputs['W'].default_value = seed
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough
        n.inputs['Distortion'].default_value = distort
        return S(self, n.outputs[0])

    def cells(self, scale, feature='F1', rand=1.0, vec=None, out='Distance', smooth=0.5):
        """Voronoi. 'F1' distance to seed, 'DISTANCE_TO_EDGE' for cracks and
        facets, out='Color' for a random value per cell."""
        n = self.node('ShaderNodeTexVoronoi', feature=feature)
        self.link(vec or self.pos(), n.inputs['Vector'])
        n.inputs['Scale'].default_value = scale
        n.inputs['Randomness'].default_value = rand
        if feature == 'SMOOTH_F1':
            n.inputs['Smoothness'].default_value = smooth
        s = S(self, n.outputs[out])
        return self.xyz(s)[0] if out == 'Color' else s

    def ao(self, dist=0.1, inside=False, samples=8):
        n = self.node('ShaderNodeAmbientOcclusion', samples=samples, inside=inside)
        n.inputs['Distance'].default_value = dist
        return S(self, n.outputs['AO'])

    def edge(self):
        """Pointiness: about 0.5 on flats, higher on ridges."""
        return self.once('edge', lambda: S(self, self.node('ShaderNodeNewGeometry').outputs['Pointiness']))

    # --- shaping
    def math(self, op, a, b=None):
        n = self.node('ShaderNodeMath', operation=op)
        self.link(a if isinstance(a, S) else float(a), n.inputs[0])
        if b is not None:
            self.link(b if isinstance(b, S) else float(b), n.inputs[1])
        return S(self, n.outputs[0])

    def step(self, x, lo, hi, a=0.0, b=1.0):
        """Smooth step from a to b as x runs lo..hi (lo may exceed hi)."""
        n = self.node('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        if lo > hi:
            lo, hi, a, b = hi, lo, b, a
        for i, v in enumerate((x, lo, hi, a, b)):
            self.link(v if isinstance(v, S) else float(v), n.inputs[i])
        return S(self, n.outputs[0])

    def mix(self, f, a, b, mode='MIX'):
        """Blend colours."""
        n = self.node('ShaderNodeMix', data_type='RGBA', blend_type=mode)
        fac, ca, cb = n.inputs[0], n.inputs[6], n.inputs[7]
        self.link(f if isinstance(f, S) else float(f), fac)
        self.link(a, ca)
        self.link(b, cb)
        return S(self, n.outputs[2])

    def ramp(self, x, *stops):
        """Colour ramp: ramp(x, (0, '#...'), (0.6, '#...'))."""
        n = self.node('ShaderNodeValToRGB')
        el = n.color_ramp.elements
        while len(el) < len(stops):
            el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position, e.color = p, lin(c)
        self.link(x, n.inputs[0])
        return S(self, n.outputs[0])

    def tint(self, color, hue=0.0, sat=1.0, val=1.0):
        """Shift a colour; hue in turns, any argument may be a socket."""
        n = self.node('ShaderNodeHueSaturation')
        self.link(hue + 0.5, n.inputs['Hue'])
        self.link(sat, n.inputs['Saturation'])
        self.link(val, n.inputs['Value'])
        self.link(color, n.inputs['Color'])
        return S(self, n.outputs[0])


class Built:
    def __init__(self, name):
        self.kind, fn = REGISTRY[name]
        self.g = g = Graph(name)
        ch = fn(g)
        self.mat = g.mat
        self.color = ch['color'] if isinstance(ch['color'], S) else g.mix(0.0, ch['color'], ch['color'])
        self.rough = ch.get('rough', 0.5)
        self.team = ch.get('team', 0.0)
        self.height = ch.get('height')
        self.ao = g.ao(ch.get('ao', 0.25), samples=12)
        self.out = g.node('ShaderNodeOutputMaterial')
        self.emit = g.node('ShaderNodeEmission')
        self.bump = None
        if self.height is not None:
            self.bump = g.node('ShaderNodeBump')
            self.bump.inputs['Distance'].default_value = 1.0
            self.bump.inputs['Strength'].default_value = 1.0
            g.link(self.height, self.bump.inputs['Height'])
        self.packed = g.vec(self.rough, self.team, self.ao)
        self.target = g.node('ShaderNodeTexImage')

    def use(self, channel, image=None):
        """Wire the output for one bake pass or for a beauty render."""
        g, links = self.g, self.g.nt.links
        surf = self.out.inputs['Surface']
        for l in list(surf.links):
            links.remove(l)
        if image is not None:
            self.target.image = image
            g.nt.nodes.active = self.target
        if channel == 'color':
            links.new(self.color.s, self.emit.inputs['Color'])
            links.new(self.emit.outputs[0], surf)
        elif channel == 'packed':
            links.new(self.packed.s, self.emit.inputs['Color'])
            links.new(self.emit.outputs[0], surf)
        elif channel == 'normal':
            d = g.once('diffuse', lambda: g.node('ShaderNodeBsdfDiffuse'))
            if self.bump:
                links.new(self.bump.outputs[0], d.inputs['Normal'])
            links.new(d.outputs[0], surf)
        elif channel == 'beauty':
            links.new(self.beauty().outputs[0], surf)

    def beauty(self, team='#2f6fd0'):
        """Roughly what the game shader does, for previews."""
        def make():
            g = self.g
            p = g.node('ShaderNodeBsdfPrincipled')
            tm = self.team if isinstance(self.team, S) else g.math('ADD', float(self.team), 0.0)
            g.link(self.color if self.kind == 'wing' else g.mix(tm, self.color, team), p.inputs['Base Color'])
            g.link(self.rough, p.inputs['Roughness'])
            if self.bump:
                g.nt.links.new(self.bump.outputs[0], p.inputs['Normal'])
            k = self.kind
            if k == 'chitin':
                p.inputs['Coat Weight'].default_value = 0.35
                p.inputs['Coat Roughness'].default_value = 0.12
            elif k == 'eye':
                p.inputs['Coat Weight'].default_value = 1.0
                p.inputs['Coat Roughness'].default_value = 0.05
            elif k in ('soft', 'fungus', 'wax'):
                p.inputs['Subsurface Weight'].default_value = 0.5
                p.inputs['Subsurface Radius'].default_value = (1.0, 0.5, 0.25)
                p.inputs['Subsurface Scale'].default_value = 0.04
            elif k in ('leaf', 'hair', 'fibre'):
                p.inputs['Transmission Weight'].default_value = 0.0
                p.inputs['Sheen Weight'].default_value = 0.3
            elif k == 'wing':                       # the team channel is opacity here
                g.link(tm, p.inputs['Alpha'])
            elif k in ('resin', 'dew'):
                p.inputs['Transmission Weight'].default_value = 0.85
                p.inputs['IOR'].default_value = 1.45 if k == 'resin' else 1.33
            elif k == 'glow':
                g.link(self.color, p.inputs['Emission Color'])
                p.inputs['Emission Strength'].default_value = 4.0
            elif k == 'metal':
                p.inputs['Metallic'].default_value = 1.0
            return p
        return self.g.once('beauty', make)


# ------------------------------------------------------------------ library
# Factories return a material name to pass as Part.mat.

def chitin(name, base, dark, light=None, rough=0.3, pits=0.0, pit_scale=90, wrinkle=0.0, grain=1.0,
           mottle=0.5, team=False, stripes=None, edge=None, fuzz=0.0, kind='chitin'):
    """Insect cuticle. base/dark/light colours, `pits` punctures (0..1),
    `wrinkle` lengthwise striae depth, `stripes` = (count, colour) rings along X,
    `team=True` paints the part's `team` attribute."""
    def fn(g):
        x, y, z = g.xyz()
        big = g.noise(5, 3, 0.55, 0.4)
        fine = g.noise(46, 5, 0.6)
        micro = g.noise(320, 2, 0.5)
        nz = g.normal()[2]
        # Darker towards the underside and in the joints, as thick cuticle is.
        shade = (big * 0.7 + fine * 0.5 - 0.1) * mottle + (1 - mottle) * 0.5
        shade = shade + nz * 0.12
        col = g.ramp(shade.sat(), (0.12, dark), (0.62, base), (1.0, light or base))
        joint = g.ao(0.05).step(0.35, 0.9)
        col = g.mix(joint.inv() * 0.75, col, dark)
        if stripes:
            n, c = stripes
            band = ((x * n + big * 0.12).fract() - 0.5).abs().step(0.22, 0.30)
            col = g.mix(band * 0.95, col, c)
        if edge:
            col = g.mix(g.edge().step(0.52, 0.62) * 0.7, col, edge)
        # Fine net-like sculpture gives cuticle its satin rather than plastic sheen.
        net = g.cells(260, 'DISTANCE_TO_EDGE', rand=0.9).step(0.0, 0.16)
        h = fine * 0.0016 * grain + micro * 0.0003 * grain + net * 0.0004 * grain
        r = rough + (fine - 0.5) * 0.22 + (micro - 0.5) * 0.1
        if pits:
            c = g.cells(pit_scale, rand=0.85)
            pit = c.step(0.36, 0.12)
            h = h - pit * 0.0035 * pits
            col = g.mix(pit * 0.45 * pits, col, dark)
            r = r + pit * 0.2
        if wrinkle:
            s = g.noise(1, 3, 0.6, vec=g.stretch(7, 95, 95))
            h = h + s * 0.004 * wrinkle
            col = g.mix((s - 0.5).step(0.0, -0.12) * 0.5, col, dark)
        dust = (g.noise(11, 5, 0.7, seed=3) - 0.52).step(0, 0.16) * (nz + 0.15).sat()
        col = g.mix(dust * 0.16, col, '#7a6a52')
        r = r + dust * 0.22
        out = dict(color=col, rough=r.max(0.08).min(0.95), height=h)
        if team:
            wear = (g.noise(30, 6, 0.72, seed=9) - 0.36).step(0.0, 0.05)
            t = (g.attr('team') + (fine - 0.5) * 0.35).step(0.42, 0.58) * wear
            out['team'] = t
            out['height'] = h + t * 0.0012
            out['rough'] = g.math('ADD', r * (t.inv() * 0.8 + 0.2), t * 0.38).max(0.08).min(0.95)
        return out
    return define(name, kind, fn)


def soft(name, base, dark, light, rough=0.45, fold=1.0, spots=None, team=False):
    """Membrane and larval skin: waxy, folded, translucent in the shader."""
    def fn(g):
        big = g.noise(6, 3, 0.5)
        fine = g.noise(70, 4, 0.6)
        folds = g.noise(1, 2, 0.5, vec=g.stretch(60, 6, 6))
        col = g.ramp((big * 0.7 + fine * 0.3), (0.25, dark), (0.5, base), (0.8, light))
        col = g.mix(g.ao(0.05).step(0.3, 0.9).inv() * 0.6, col, dark)
        h = folds * 0.004 * fold + fine * 0.0012
        if spots:
            scale, c = spots
            s = g.cells(scale, rand=1.0).step(0.32, 0.22)
            col = g.mix(s, col, c)
        out = dict(color=col, rough=rough + (fine - 0.5) * 0.2, height=h)
        if team:
            out['team'] = (g.attr('team') + (fine - 0.5) * 0.35).step(0.42, 0.58)
        return out
    return define(name, 'soft', fn)


def eye(name, base='#12080a', glint='#5a2a1a', facets=650):
    """Compound eye. `facets` per tile: about 12 across one eye reads well."""
    def fn(g):
        d = g.cells(facets, 'DISTANCE_TO_EDGE', rand=0.12)
        rim = d.step(0.0, 0.12)
        col = g.mix(rim, base, glint)
        col = g.mix(g.noise(9, 2).step(0.4, 0.7) * 0.6, col, base)
        return dict(color=col, rough=0.16, height=rim * 0.18 / facets)
    return define(name, 'eye', fn)


def hair(name, root, tip):
    def fn(g):
        _, v = g.uv()
        col = g.mix((v * 14).sat(), root, tip)
        return dict(color=g.tint(col, val=0.75 + g.noise(40, 2) * 0.5), rough=0.6)
    return define(name, 'hair', fn)


def wing(name, tint='#c9b48a', vein='#3a2413', cells=16, stretch=0.35, smoke=0.0):
    """Membrane with a vein network in part UVs. The team channel doubles as
    opacity for this class: veins opaque, membrane clear."""
    def fn(g):
        u, v = g.uv()
        p = g.vec(u, v * stretch)
        d = g.cells(cells, 'DISTANCE_TO_EDGE', rand=0.8, vec=p)
        ve = d.step(0.055, 0.02)
        lead = g.attr('aux').step(0.75, 0.95)
        ve = ve.max(lead)
        film = g.noise(9, 3, 0.5)
        col = g.mix(ve, g.ramp(film, (0.3, tint), (0.7, g_shift(tint))), vein)
        return dict(color=col, rough=0.18 + ve * 0.25, height=ve * 0.004 + film * 0.004,
                    team=(ve * 0.8 + 0.16 + smoke).min(1.0))
    return define(name, 'wing', fn)


def g_shift(c, k=1.18):
    c = c.lstrip('#')
    return '#' + ''.join('%02x' % min(255, int(int(c[i:i + 2], 16) * k)) for i in (0, 2, 4))


def plain(name, kind, color, rough=0.5, vary=0.3, scale=20, bump=0.002, dark=None, team=0.0):
    """Lightly varied single colour, for small things."""
    def fn(g):
        n = g.noise(scale, 5, 0.6)
        col = g.mix(n.step(0.35, 0.65) * vary, color, dark or '#1a120c')
        return dict(color=col, rough=rough + (n - 0.5) * 0.25, height=n * bump, team=team)
    return define(name, kind, fn)


def bark(name, base, dark, light, scale=1.0, axis=2, rough=0.85, moss=0.0):
    """Fibrous wood or dry stem, grain along `axis`."""
    def fn(g):
        k = [26 * scale] * 3
        k[axis] = 2.6 * scale
        s = g.noise(1, 6, 0.65, 0.3, vec=g.stretch(*k))
        crack = g.cells(1, 'DISTANCE_TO_EDGE', vec=g.stretch(*[q * 0.55 for q in k])).step(0.09, 0.0)
        blot = g.noise(5 * scale, 4, 0.6, seed=2)
        col = g.ramp((s * 0.75 + blot * 0.35), (0.3, dark), (0.55, base), (0.85, light))
        col = g.mix(crack * 0.8, col, dark)
        col = g.mix(g.ao(0.12).step(0.3, 0.95).inv() * 0.6, col, dark)
        r = rough + (s - 0.5) * 0.15
        h = s * 0.02 / scale - crack * 0.02 / scale
        if moss:
            m = (g.normal()[2] * 0.5 + g.noise(4, 5, 0.65, seed=5) - 0.72 + moss * 0.35).step(0.0, 0.14)
            fuzz = g.noise(90, 4, 0.7, seed=6)
            col = g.mix(m, col, g.ramp(fuzz, (0.3, '#1f2c0a'), (0.6, '#4c6a1a'), (0.9, '#8ba03a')))
            h = h + m * (0.012 + fuzz * 0.012)
            r = g.math('ADD', r * m.inv(), m * 0.95)
        return dict(color=col, rough=r.min(1.0), height=h)
    return define(name, 'fibre', fn)


def earth(name, base, dark, light, grain=38, rough=0.95, damp=0.0, height=1.0, bits=None, team=False):
    """Packed soil: pellets, crumbs and grit."""
    def fn(g):
        big = g.noise(3.2, 5, 0.6)
        wob = g.noise(grain * 0.7, 3, 0.6)
        pel = g.cells(grain, 'SMOOTH_F1', smooth=0.25)
        tone = g.cells(grain, out='Color')
        fine = g.noise(grain * 6, 4, 0.65)
        lump = pel.step(0.75, 0.1)
        col = g.ramp((tone * 0.4 + big * 0.45 + fine * 0.25), (0.25, dark), (0.52, base), (0.85, light))
        col = g.mix(lump.inv() * 0.7, col, dark)
        col = g.mix(g.ao(0.2).step(0.25, 0.95).inv() * 0.6, col, dark)
        if bits:
            sel = (g.cells(grain * 1.7, out='Color') - 0.9).step(0.0, 0.03)
            col = g.mix(sel * g.cells(grain * 1.7).step(0.5, 0.3), col, bits)
        h = (lump * 0.45 + wob * 0.3) / grain * height + fine * 0.05 / grain * height
        r = rough - damp * 0.45 + (fine - 0.5) * 0.2
        out = dict(color=col, rough=r.sat(), height=h)
        if team:
            t = (g.attr('team') + (fine - 0.5) * 0.4 + (lump - 0.5) * 0.25).step(0.4, 0.62)
            out['team'] = t * 0.85
        return out
    return define(name, 'earth', fn)


def stone(name, base, dark, light, scale=8, rough=0.55, cracks=0.5, sparkle=0.0, kind='stone'):
    def fn(g):
        n = g.noise(scale, 7, 0.62, 0.5)
        v = g.noise(scale * 0.4, 4, 0.55, 1.2, seed=4)
        cr = g.cells(scale * 0.45, 'DISTANCE_TO_EDGE', vec=None).step(0.03, 0.0)
        fine = g.noise(scale * 16, 4, 0.7)
        col = g.ramp(n * 0.6 + v * 0.45, (0.3, dark), (0.52, base), (0.8, light))
        col = g.mix(cr * cracks, col, dark)
        col = g.mix(g.edge().step(0.52, 0.64) * 0.5, col, light)
        r = rough + (n - 0.5) * 0.3
        if sparkle:
            s = (g.cells(scale * 14, out='Color') - 0.93).step(0, 0.02)
            r = r - s * 0.4 * sparkle
        return dict(color=col, rough=r.max(0.06).min(1.0), height=(n * 0.12 + fine * 0.012 - cr * 0.05 * cracks) / scale)
    return define(name, kind, fn)


def leaf(name, base, dark, light, veins=9, rough=0.5, dry=0.0, edge='#6b4a1e', team=False):
    """Leaf or petal: midrib along V at u-centre. Uses part UVs normalised in
    the 'span' attribute if present, otherwise raw world units."""
    def fn(g):
        s, t = g.span()
        off = (s - 0.5).abs()
        side = ((t * veins - off * veins * 0.9).fract() - 0.5).abs()
        v2 = side.step(0.1, 0.0) * off.step(0.0, 0.05)
        mid = off.step(0.03, 0.008)
        net = g.cells(70, 'DISTANCE_TO_EDGE').step(0.07, 0.0)
        n = g.noise(9, 5, 0.6)
        f = g.noise(60, 4, 0.6)
        col = g.ramp(n * 0.7 + f * 0.35, (0.3, dark), (0.52, base), (0.8, light))
        col = g.mix((mid.max(v2 * 0.7)) * 0.65, col, light)
        col = g.mix(net * 0.18, col, dark)
        r = rough + (f - 0.5) * 0.2
        if dry:
            d = (g.noise(5, 6, 0.65, seed=7) + off * 0.5 - 0.85 + dry * 0.5).step(0, 0.2)
            col = g.mix(d, col, g.ramp(f, (0.3, '#3b2410'), (0.7, edge)))
            r = r + d * 0.2
        h = mid * 0.012 + v2 * 0.006 + net * 0.0012 + n * 0.006
        out = dict(color=col, rough=r.sat(), height=h)
        if team:
            out['team'] = g.attr('team').step(0.4, 0.6) * (0.85 + (f - 0.5) * 0.3)
        return out
    return define(name, 'leaf', fn)


def glow(name, core, rim, scale=14):
    def fn(g):
        n = g.noise(scale, 4, 0.55)
        return dict(color=g.ramp(n, (0.3, rim), (0.65, core)), rough=0.35, height=n * 0.004)
    return define(name, 'glow', fn)


def resin(name, base, deep, light, rough=0.12, bubbles=0.5):
    def fn(g):
        n = g.noise(4, 4, 0.5, 0.8)
        b = g.cells(26, rand=1.0).step(0.2, 0.12) * bubbles
        col = g.ramp(n, (0.25, deep), (0.5, base), (0.8, light))
        col = g.mix(b * 0.5, col, light)
        return dict(color=col, rough=rough + (g.noise(30, 4) - 0.5) * 0.12, height=n * 0.02 + b * 0.004)
    return define(name, 'resin', fn)


def fungus(name, base, dark, light, gills=0.0, spots=None):
    def fn(g):
        n = g.noise(8, 5, 0.55)
        f = g.noise(80, 4, 0.6)
        col = g.ramp(n * 0.7 + f * 0.3, (0.3, dark), (0.5, base), (0.8, light))
        col = g.mix(g.ao(0.1).step(0.3, 0.95).inv() * 0.5, col, dark)
        h = n * 0.006 + f * 0.0015
        if spots:
            scale, c = spots
            s = g.cells(scale, rand=0.9).step(0.4, 0.3)
            col = g.mix(s, col, c)
            h = h + s * 0.008
        return dict(color=col, rough=0.6 + (f - 0.5) * 0.2, height=h)
    return define(name, 'fungus', fn)
