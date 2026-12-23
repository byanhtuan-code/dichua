"""War buildings: pit, gallery, run, hollow, forge, tower, walls and gates, spire, monument.

Everything is found or made the way insects make things: packed soil, bitten
twigs, thorns, husks, shells, shed cuticle, quartz, silk, resin.
"""
import math
import numpy as np
import bpy
from mathutils.bvhtree import BVHTree
import assets.common  # noqa: F401  (shared materials)
from instar import mats, props
from instar.bug import crystal
from instar.props import pennant
from instar.geom import Model, Part, TAU, ball, curve, fbm, frames, hairs, loft, rot, sheet, smooth, spike, tube, unit, v3
from instar.registry import asset
from instar.rig import key

# ------------------------------------------------------------------ materials
# On parts that do not wear the player's colour the `team` attribute is free,
# so it carries a random number per part (and +3 on a cut end) for the shader.


def roll(g, around=1.0, along=1.0):
    """Coordinates wrapped round a lofted part without a seam, in tiles,
    shifted per part so that no two twigs share their grain."""
    u, v = g.uv()
    s, _ = g.span()
    k = u / s.max(1e-3) * (around / TAU)
    a = s * TAU
    o = g.attr('team') * 31.0
    return g.vec(a.cos() * k + o, a.sin() * k, v * along)


def rind(name, base, dark, light, grain=(34, 3.2), rough=0.82, cut='#c7a676', lichen=0.0, moss=0.0, lent=0.0,
         crack=0.6, relief=1.0, char=0.0, ao=0.25, tip=None, kind='fibre'):
    """Bark, root or cane with the grain along the part whichever way it lies.
    Cut ends (team > 2) show pale wood. `tip` darkens towards the far end."""
    def fn(g):
        p = roll(g)
        s = g.noise(1, 6, 0.64, 0.35, vec=g.stretch(grain[0], grain[0], grain[1], vec=p))
        blot = g.noise(4.5, 5, 0.62, vec=p, seed=2)
        fine = g.noise(110, 3, 0.6, vec=p)
        ck = g.cells(1, 'DISTANCE_TO_EDGE', vec=g.stretch(grain[0] * 0.42, grain[0] * 0.42, grain[1] * 0.75, vec=p)).step(0.13, 0.0)
        col = g.ramp(s * 0.72 + blot * 0.40 + (fine - 0.5) * 0.2, (0.33, dark), (0.56, base), (0.84, light))
        col = g.mix(ck * crack, col, dark)
        h = s * 0.42 / grain[0] - ck * 0.30 / grain[0] * crack + fine * 0.0012
        r = rough + (s - 0.5) * 0.18
        if lent:                                            # pale breathing pores of young twigs
            d = g.cells(1, rand=0.9, vec=g.stretch(14, 14, 42, vec=p)).step(0.24, 0.14) * lent
            col = g.mix(d * 0.8, col, light)
            h = h + d * 0.004
        if tip:
            _, t = g.span()
            col = g.mix((t + (s - 0.5) * 0.3).step(0.35, 0.95), col, tip)
        if char:
            col = g.mix((g.noise(3.5, 5, 0.6, seed=8) - 0.62 + char * 0.4).step(0.0, 0.16), col, '#0d0a08')
        if lichen:
            m = (g.noise(6, 6, 0.7, seed=4) - 0.70 + lichen * 0.22).step(0.0, 0.05)
            c = g.noise(60, 4, 0.7, seed=5)
            col = g.mix(m, col, g.ramp(c, (0.3, '#6d7a5c'), (0.7, '#b9c2a0')))
            h = h + m * (0.002 + c * 0.004)
        if moss:
            m = (g.normal()[2] * 0.42 + g.noise(3.6, 5, 0.66, seed=5) - 0.80 + moss * 0.45).step(0.0, 0.13)
            f = g.noise(74, 4, 0.72, seed=6)
            col = g.mix(m, col, g.ramp(f, (0.28, '#1b2a08'), (0.55, '#4a6a17'), (0.82, '#93a83c')))
            h = h + m * (0.008 + f * 0.014)
            r = g.math('ADD', r * m.inv(), m * 0.95)
        col = g.mix(g.ao(0.10).step(0.25, 0.9).inv() * 0.65, col, dark)
        if cut:
            e = (g.attr('team') - 1.3).step(0.0, 0.5)
            _, v = g.uv()
            rings = ((v * 90).sin() * 0.5 + 0.5) * 0.35 + s * 0.4
            col = g.mix(e, col, g.mix(rings, cut, light))
        return dict(color=col, rough=r.min(1.0), height=h, ao=ao)
    return mats.define(name, kind, fn)


def repaint(name, base, change):
    """A new material from an old one: change(g, channels) edits its outputs."""
    kind, fn = mats.REGISTRY[base]

    def f(g):
        d = fn(g)
        return change(g, d) or d
    return mats.define(name, kind, f)


def halved(name, base):
    """The same surface in (x, |y|, z), so that the two faces of a wall agree
    where the tile edge cuts them."""
    kind, fn = mats.REGISTRY[base]

    def f(g):
        x, y, z = g.xyz()
        g._cache['pos'] = g.vec(x, y.abs(), z)
        return fn(g)
    return mats.define(name, kind, f)


def thorny(name, foot, mid, tip, rough=0.34, streak=0.5):
    """Prickle: corky at the foot, polished and dark at the point."""
    def fn(g):
        _, t = g.span()
        p = roll(g)
        s = g.noise(1, 5, 0.6, vec=g.stretch(60, 60, 7, vec=p))
        b = g.noise(9, 4, 0.6, vec=p)
        x = t + (s - 0.5) * 0.35 * streak + (b - 0.5) * 0.25
        col = g.ramp(x, (0.0, foot), (0.30, mid), (0.72, tip), (1.0, tip))
        cork = t.step(0.22, 0.04)
        col = g.mix(cork * (s * 0.8), col, '#b8a07c')
        return dict(color=col, rough=(rough + cork * 0.4 + (s - 0.5) * 0.2).sat(), height=s * 0.004 + b * 0.004)
    return mats.define(name, 'fibre', fn)


def elytra(name, base, dark, light, lines=9, rough=0.24, team=False, dust=0.35, stripe=None, blotch=1.0):
    """Wing case: rows of punctures in furrows that run together at the tip."""
    def fn(g):
        s, t = g.span()
        u, v = g.uv()
        fur = ((s * lines).fract() - 0.5).abs().step(0.16, 0.0)
        dots = ((v * 44 + (s * lines).floor() * 0.37).fract() - 0.5).abs().step(0.34, 0.10) * fur
        n = g.noise(6, 4, 0.6)
        f = g.noise(70, 4, 0.6)
        col = g.ramp((n * 0.75 + f * 0.25 - 0.5) * blotch + 0.5, (0.28, dark), (0.52, base), (0.82, light))
        if stripe:                                          # metal sheen running down the flank
            at, w, tone = stripe
            q = ((s - at).abs() + (n - 0.5) * 0.10).step(w, w * 0.25) * t.step(0.02, 0.15) * t.step(0.98, 0.80)
            col = g.mix(q * 0.85, col, tone)
        col = g.mix(fur * 0.45, col, dark)
        edge = s.min(s.inv()).step(0.03, 0.0).max(t.step(0.96, 1.0))
        col = g.mix(edge * 0.6, col, dark)
        dirt = (g.noise(10, 6, 0.7, seed=3) - 0.50).step(0.0, 0.2) * (g.normal()[2] + 0.2).sat() * dust
        col = g.mix(dirt, col, '#7d6a4e')
        r = rough + (f - 0.5) * 0.15 + fur * 0.12 + dirt * 0.5
        h = f * 0.0014 - fur * 0.0045 - dots * 0.0045
        out = dict(color=col, rough=r.max(0.08).min(0.95), height=h)
        if team:
            wear = (g.noise(26, 6, 0.72, seed=9) - 0.35).step(0.0, 0.05)
            k = (g.attr('team') + (f - 0.5) * 0.3).step(0.42, 0.58) * wear * (dirt * 0.6).inv()
            out['team'] = k
            out['rough'] = g.math('ADD', r * (k.inv() * 0.7 + 0.3), k * 0.24).max(0.08).min(0.95)
        return out
    return mats.define(name, 'chitin', fn)


def cord(name, base, dark, light, twist=46, kind='fibre'):
    """Twisted silk or chewed fibre; strands run aslant across each turn."""
    def fn(g):
        u, v = g.uv()
        st = ((u * twist + v * twist * 0.55).fract() - 0.5).abs() * 2
        f = g.noise(1, 4, 0.6, vec=g.stretch(130, 130, 40))
        col = g.mix(st.step(0.55, 1.0) * 0.75, g.ramp(f, (0.3, base), (0.8, light)), dark)
        col = g.mix(g.ao(0.05).step(0.3, 0.9).inv() * 0.7, col, dark)
        return dict(color=col, rough=0.75, height=(1 - st) * 0.35 / twist + f * 0.002)
    return mats.define(name, kind, fn)


def loam(name, base, dark, light, grain=18, rough=0.95, grit='#c9bda4', height=1.0, streak=0.0, bed=0.0, ao=0.25, team=False):
    """Soil carried here a mouthful at a time: pellets of two sizes, rubbed
    smooth in patches, with the odd grain of quartz. `streak` adds rain-washed
    runnels down the slope, `bed` the ledges left by successive days' work."""
    def fn(g):
        big = g.noise(2.6, 5, 0.62)
        fine = g.noise(grain * 5, 4, 0.68)
        wob = g.noise(grain * 0.35, 4, 0.6, seed=1)
        a = g.cells(grain, 'SMOOTH_F1', smooth=0.2).step(0.72, 0.08)
        b = g.cells(grain * 2.3, 'SMOOTH_F1', smooth=0.2).step(0.72, 0.08)
        sel = g.noise(grain * 0.16, 3, 0.6, seed=2).step(0.42, 0.60)
        rub = g.noise(grain * 0.11, 4, 0.6, seed=3).step(0.52, 0.68)
        lump = g.math('ADD', a * sel, b * sel.inv() * 0.55)
        tone = g.cells(grain, out='Color') * 0.22 + big * 0.55 + fine * 0.22 + (wob - 0.5) * 0.35
        col = g.ramp(tone, (0.28, dark), (0.52, base), (0.82, light))
        col = g.mix(lump.inv() * 0.62 * (rub * 0.7).inv(), col, dark)
        h = (lump * 0.50 * (rub * 0.75).inv() + wob * 0.55) / grain * height + fine * 0.05 / grain
        if streak:
            w = g.noise(1, 5, 0.6, 0.5, vec=g.stretch(9, 9, 0.9), seed=5)
            col = g.mix((w - 0.52).step(0.0, 0.16) * streak, col, light)
            col = g.mix((0.46 - w).step(0.0, 0.14) * streak, col, dark)
            h = h + w * 0.05 * streak
        if bed:
            z = g.xyz()[2] * 7 + (g.noise(1.7, 3) - 0.5) * 2.2
            e = (z.fract() - 0.5).abs().step(0.12, 0.0)
            col = g.mix(e * 0.45 * bed, col, dark)
            h = h - e * 0.014 * bed
        if grit:
            c = g.cells(grain * 0.9, rand=1.0, vec=g.stretch(1, 1, 1, offset=(3.1, 7.7, 1.9)))
            k = (g.cells(grain * 0.9, out='Color', vec=g.stretch(1, 1, 1, offset=(3.1, 7.7, 1.9))) - 0.955).step(0.0, 0.01) * c.step(0.34, 0.24)
            col = g.mix(k * 0.8, col, grit)
            h = h + k * 0.25 / grain
        col = g.mix(g.ao(0.18).step(0.2, 0.95).inv() * 0.6, col, dark)
        out = dict(color=col, rough=(rough + (fine - 0.5) * 0.16 - rub * 0.10).sat(), height=h, ao=ao)
        if team:
            t = (g.attr('team') + (fine - 0.5) * 0.45 + (lump - 0.5) * 0.25).step(0.40, 0.62)
            out['team'] = t * 0.88
        return out
    return mats.define(name, 'earth', fn)


def grit(name, base, dark, light, scale=7, rough=0.55, veil=0.0, stain='#7a4a22', kind='stone', ao=0.25):
    """Pebble or quartz: cloudy bands, healed cracks stained with iron, soil in
    the crevices. `veil` adds the milky depth of quartz."""
    def fn(g):
        n = g.noise(scale, 6, 0.62, 0.5)
        v = g.noise(scale * 0.42, 4, 0.55, 1.6, seed=4)
        f = g.noise(scale * 15, 4, 0.7)
        cr = g.cells(scale * 0.55, 'DISTANCE_TO_EDGE').step(0.022, 0.0) * g.noise(scale * 0.6, 3, seed=7).step(0.42, 0.58)
        col = g.ramp(n * 0.45 + v * 0.50 + (f - 0.5) * 0.22, (0.30, dark), (0.50, base), (0.74, light))
        if veil:
            m = g.noise(scale * 0.8, 5, 0.6, 2.2, seed=9).step(0.52, 0.72)
            col = g.mix(m * veil * 0.7, col, '#f4efe6')
            col = g.mix(g.noise(scale * 0.5, 3, seed=12).step(0.56, 0.74) * 0.4, col, stain)
        col = g.mix(cr * 0.75, col, g.mix(0.5, dark, stain))
        low = (g.normal()[2] * -0.5 + g.noise(9, 4, seed=3) - 0.35).step(0.0, 0.5) * 0.35
        col = g.mix(low.max(g.ao(0.08).step(0.2, 0.85).inv() * 0.7), col, '#3a2a1b')
        r = rough + (n - 0.5) * 0.25 + cr * 0.3 + low * 0.5
        return dict(color=col, rough=r.max(0.07).min(1.0), height=(n * 0.10 + f * 0.010 - cr * 0.05) / scale, ao=ao)
    return mats.define(name, kind, fn)


def crystalline(name, base, dark, light, rough=0.10, tint=None):
    """Clear quartz point: smoky foot, milky veils, growth lines across the faces."""
    def fn(g):
        _, t = g.span()
        p = g.pos()
        v = g.noise(4, 5, 0.6, 2.5, vec=p, seed=3)
        w = g.noise(9, 5, 0.62, 1.2, vec=p, seed=6)
        f = g.noise(60, 3, 0.6, vec=p)
        x = t * 0.55 + (v - 0.5) * 0.9 + 0.18
        col = g.ramp(x, (0.12, dark), (0.45, base), (0.82, light))
        plume = w.step(0.56, 0.70) * t.step(0.95, 0.35)
        col = g.mix(plume * 0.75, col, '#f6f1e8')
        fl = g.cells(3.2, 'DISTANCE_TO_EDGE').step(0.018, 0.0)
        col = g.mix(fl * 0.5, col, '#fffaf0')
        if tint:
            col = g.mix(v.step(0.35, 0.65) * 0.5, col, tint)
        col = g.mix(t.step(0.22, 0.02) * 0.6, col, '#4a3a28')
        _, vv = g.uv()
        lines = ((vv * 55 + v * 4).fract() - 0.5).abs().step(0.10, 0.0)
        return dict(color=col, rough=(rough + plume * 0.18 + f * 0.06 + t.step(0.2, 0.0) * 0.5).sat(), height=lines * 0.0016 + w * 0.006)
    return mats.define(name, 'stone', fn)


loam('w_soil', '#5a4129', '#26170d', '#8f6c46')
halved('w_bank', 'w_soil')
loam('w_sand', '#a88a5e', '#6f5333', '#d2b98c', grain=26, grit='#efe6cf')
loam('w_mound_raw', '#86583a', '#40240f', '#bd8a5c', grain=17, rough=0.92, streak=0.8, bed=0.30, ao=0.8, team=True)
rind('w_twig', '#6b5641', '#2c211a', '#9d8768', lent=0.6, lichen=0.25)
rind('w_twig_red', '#6a3a2b', '#2a130f', '#99614a', grain=(30, 2.6), lent=0.8, rough=0.6, crack=0.3)
rind('w_twig_mossy', '#5b4a36', '#251b13', '#8b7453', moss=0.62, lichen=0.5)
rind('w_withy', '#8b6f4f', '#3d2c1d', '#bfa27a', lent=0.6, crack=0.4)
rind('w_withy_red', '#8d5139', '#3f1d13', '#bd8063', grain=(30, 2.6), lent=0.8, rough=0.6, crack=0.3)
rind('w_root', '#5e4632', '#22160e', '#94775a', grain=(24, 2.4), lichen=0.4, moss=0.30, crack=0.8)
rind('w_sheath', '#8a7147', '#43341b', '#bda573', grain=(64, 2.2), cut=None, crack=0.7, rough=0.8)
rind('w_bitten', '#5f4a38', '#271c14', '#8f7657', cut='#d9b98a', lichen=0.2)
thorny('w_thorn', '#7d6748', '#6d4128', '#150806')
thorny('w_thorn_dark', '#5e4a31', '#4a2817', '#120605')
cord('w_cord', '#94794c', '#33241a', '#c4a872')
repaint('w_cord_paint', 'w_cord', lambda g, d: d.update(team=g.attr('team').step(0.4, 0.6) * (g.noise(20, 5, 0.7, seed=9) - 0.32).step(0.0, 0.08) * 0.92))
mats.chitin('w_jaw', '#3d130a', '#0b0302', '#7a3014', rough=0.20, pits=0.0, mottle=0.7, grain=0.6, team=True)
elytra('w_elytron', '#33210f', '#0f0804', '#6e4a20')
elytra('w_elytron_green', '#1d2a14', '#070b05', '#4b5a26')
elytra('w_elytron_red', '#4a1a0d', '#150604', '#8a3d1a')
elytra('w_elytron_paint', '#33210f', '#0f0804', '#6e4a20', team=True)


def _walnut(g):
    # aux: 1 at the bottom of a wrinkle.
    s, t = g.span()
    x, y, z = g.xyz()
    inner = s.step(0.720, 0.735)
    rim = s.step(0.690, 0.700) * s.step(0.745, 0.735)
    n = g.noise(5, 6, 0.65, 0.6)
    f = g.noise(60, 4, 0.65)
    fib = g.noise(1, 5, 0.65, 0.5, vec=g.stretch(48, 9, 48), seed=3)
    net = (g.noise(1, 3, 0.5, 0.9, vec=g.stretch(7.5, 3.0, 7.5), seed=5) - 0.5).abs().step(0.075, 0.0)
    d = (g.attr('aux') + (fib - 0.5) * 0.30).max(net * 0.60)
    col = g.ramp(n * 0.45 + fib * 0.45 + f * 0.15, (0.30, '#87592f'), (0.52, '#b68850'), (0.74, '#dcb87f'))
    col = g.mix(d.step(0.30, 0.80) * 0.8, col, '#6b4220')
    col = g.mix(d.step(0.70, 1.0) * 0.8, col, '#2a160a')
    skin = g.ramp(n * 0.6 + fib * 0.4, (0.3, '#2c1a0e'), (0.55, '#5b3b20'), (0.8, '#83603a'))
    col = g.mix(inner, col, skin)
    col = g.mix(rim, col, g.ramp(f, (0.3, '#a8804c'), (0.7, '#dcbb86')))
    grime = (g.noise(5, 5, 0.7, seed=6) - z * 0.55 - 0.16).step(0.0, 0.3) * inner.inv()
    col = g.mix(grime * 0.6, col, '#3c2a1a')
    paint = (g.attr('team') + (f - 0.5) * 0.35).step(0.42, 0.58) * inner.inv() * d.step(0.95, 0.55)
    paint = paint * (g.noise(22, 6, 0.72, seed=9) - 0.36).step(0.0, 0.05)
    return dict(color=col, rough=(0.50 + (f - 0.5) * 0.3 + d * 0.2 + inner * 0.25 - paint * 0.05).sat(),
                height=fib * 0.010 + f * 0.0015 - net * 0.016, team=paint * 0.92, ao=0.5)


mats.define('w_walnut', 'stone', _walnut)


def _rings(g):
    """End grain of a sawn-through twig, bitten flat: growth rings, rays, acid burns (team)."""
    s, t = g.span()
    x, y = s - 0.52, t - 0.47
    n = g.noise(4, 4, 0.6)
    f = g.noise(80, 4, 0.65)
    r = (x * x + y * y) ** 0.5 * (n * 0.16 + 0.92)
    a = g.math('ARCTAN2', y, x)
    late = (r * 15 + n * 0.4).fract().step(0.45, 0.98)
    ray = ((a * 34 + n * 2).sin()).step(0.75, 1.0)
    crack = ((a * (3 / TAU) + 0.13 + n * 0.05).fract() - 0.5).abs().step(0.022, 0.004) * r.step(0.04, 0.12)
    col = g.ramp(late * 0.55 + f * 0.35 + n * 0.1, (0.15, '#e0bd84'), (0.45, '#b98a50'), (0.8, '#7d5128'))
    col = g.mix(ray * 0.22, col, '#ecd09c')
    col = g.mix(r.step(0.42, 0.49), col, '#6d4524')
    col = g.mix(crack * 0.9, col, '#24140a')
    b = g.attr('team') + (n - 0.5) * 0.30
    col = g.mix(b.step(0.10, 0.45) * 0.75, col, '#a08a1e')
    col = g.mix(b.step(0.32, 0.62), col, '#3a210d')
    col = g.mix(b.step(0.66, 0.95), col, '#0c0704')
    return dict(color=col, rough=(0.72 - b.step(0.3, 0.6) * 0.3).sat(), height=late * 0.004 + f * 0.002 - crack * 0.02)


mats.define('w_rings', 'fibre', _rings)


def burn(name, base, pale='#c9c43a', scorch='#4a2a0c'):
    """A leaf eaten by acid where team = 1."""
    def change(g, d):
        n = g.noise(16, 5, 0.65, seed=21)
        b = g.attr('team') + (n - 0.5) * 0.35
        c = g.mix(b.step(0.08, 0.40) * 0.85, d['color'], pale)
        c = g.mix(b.step(0.40, 0.66), c, scorch)
        d['color'] = g.mix(b.step(0.74, 0.96), c, '#0d0703')
        d['height'] = d['height'] + b.step(0.3, 0.8) * 0.008
    return repaint(name, base, change)


mats.leaf('w_leaf', '#55812a', '#2a4a12', '#a3c95a', veins=11, rough=0.45)
burn('w_leaf_burnt', 'w_leaf')
mats.plain('w_dew', 'dew', '#7f9791', rough=0.04, vary=0.35, scale=5, bump=0.004, dark='#4d625c')
mats.resin('w_acid', '#c8dc24', '#98b212', '#ebf67e', rough=0.05, bubbles=0.9)


def _cupule(g):
    """Acorn cup: felted overlapping scales outside, smooth within (team = 1)."""
    p = roll(g)
    c = g.cells(15, rand=0.35, vec=g.stretch(1, 1, 1.25, vec=p))
    tone = g.cells(15, rand=0.35, out='Color', vec=g.stretch(1, 1, 1.25, vec=p))
    f = g.noise(70, 4, 0.65)
    lump = c.step(0.62, 0.10)
    inside = g.attr('aux')
    col = g.ramp(tone * 0.35 + f * 0.3 + lump * 0.35, (0.2, '#3f2a18'), (0.5, '#82603c'), (0.85, '#b8966a'))
    col = g.mix(lump.inv() * 0.7, col, '#24170d')
    col = g.mix(inside, col, g.ramp(f, (0.3, '#5d3d20'), (0.7, '#94693d')))
    return dict(color=col, rough=0.75, height=(lump * 0.022 + f * 0.002) * inside.inv())


mats.define('w_cupule', 'stone', _cupule)


def cone(name, base, dark, light, team=False):
    """Pine cone scale: fibrous neck, swollen weathered head, dark umbo."""
    def fn(g):
        s, t = g.span()
        n = g.noise(7, 5, 0.62)
        f = g.noise(70, 4, 0.65)
        off = (s - 0.5).abs()
        ray = g.noise(1, 5, 0.62, 0.2, vec=g.vec((s - 0.5) / (t.inv() * 0.9 + 0.35) * 26, t * 5, g.attr('team') * 9))
        head = (t + (n - 0.5) * 0.10 - off * 0.24).step(0.40, 0.56)
        low = (t + off * 0.35 + (n - 0.5) * 0.12).step(0.80, 0.98)
        x = head * 0.26 + n * 0.30 + ray * 0.42 + low * 0.20 - 0.06
        col = g.ramp(x, (0.16, dark), (0.48, base), (0.84, light))
        um = (((s - 0.5) / 0.10) ** 2 + ((t - 0.775) / 0.045) ** 2).step(1.6, 0.4)
        col = g.mix(um * 0.85, col, dark)
        keel = ((t - 0.775) + off * 0.10).abs().step(0.030, 0.0) * head
        col = g.mix(keel * 0.35, col, light)
        above = (t + off * 0.10).step(0.76, 0.60) * head
        col = g.mix(above * 0.45, col, dark)
        rim = s.min(s.inv()).step(0.06, 0.0).max(t.step(0.94, 1.0))
        col = g.mix(rim * 0.55, col, dark)
        grey = (g.noise(5, 6, 0.7, seed=3) - 0.52).step(0.0, 0.16) * 0.55
        col = g.mix(grey, col, '#8b8069')
        out = dict(color=col, rough=(0.66 + (f - 0.5) * 0.3 - head * 0.08).sat(), height=ray * 0.014 * head + f * 0.0014 + keel * 0.004)
        if team:
            wear = (g.noise(22, 6, 0.72, seed=9) - 0.40).step(0.0, 0.06) * ray.step(0.26, 0.40)
            out['team'] = (head + (f - 0.5) * 0.3).step(0.42, 0.62) * wear * (um * 0.8).inv() * 0.95
        return out
    return mats.define(name, 'stone', fn)


cone('w_cone', '#6d4629', '#24140b', '#b08a5c')
cone('w_cone_dark', '#573721', '#1b0f08', '#947049')
cone('w_cone_paint', '#6d4629', '#24140b', '#b08a5c', team=True)


def _straw(g):
    p = roll(g)
    s = g.noise(1, 5, 0.6, vec=g.stretch(75, 75, 5, vec=p))
    tone = g.attr('team').fract()
    b = g.noise(3, 3, vec=p, seed=2)
    col = g.ramp(s * 0.45 + tone * 0.35 + b * 0.25, (0.22, '#7a5c24'), (0.5, '#b8923f'), (0.85, '#e6cc80'))
    return dict(color=col, rough=0.5 + (s - 0.5) * 0.2, height=s * 0.004)


mats.define('w_straw', 'fibre', _straw)


def _litter(g, d):
    x, y, z = g.xyz()
    n = g.noise(4, 5, 0.65, seed=11)
    bed = (y + (n - 0.5) * 0.9).step(-0.95, -0.25) * (x.abs() + (n - 0.5) * 0.3).step(1.42, 1.22)
    st = None
    for k, a in enumerate((0.3, 1.25, 2.2, 2.9)):            # four lays of trodden straw
        u, v = x * math.cos(a) + y * math.sin(a), y * math.cos(a) - x * math.sin(a)
        q = g.vec(u * 3.2 + k * 7.7, v * 34, z * 6)
        c = g.noise(1, 3, 0.55, 0.25, vec=q, seed=k).step(0.50, 0.62)
        st = c * (1 - 0.12 * k) if st is None else st.max(c * (1 - 0.12 * k))
    f = g.noise(50, 4, 0.65, seed=4)
    col = g.ramp(st * 0.7 + f * 0.3, (0.12, '#3d2a16'), (0.45, '#8d6c33'), (0.75, '#c9a552'), (0.95, '#ead18a'))
    k = bed * (st * 0.5 + 0.55).sat()
    d['color'] = g.mix(k * 0.94, d['color'], col)
    d['height'] = g.math('ADD', d['height'] * (k * 0.8).inv(), k * st * 0.012)


repaint('w_litter', 'w_soil', _litter)


def _moss(g):
    n = g.noise(9, 5, 0.66)
    f = g.noise(74, 5, 0.78, seed=2)
    col = g.ramp(f * 0.62 + n * 0.42, (0.32, '#16200a'), (0.48, '#3b5412'), (0.62, '#66821f'), (0.80, '#98aa45'))
    col = g.mix(g.ao(0.05).step(0.15, 0.85).inv() * 0.7, col, '#141d08')
    return dict(color=col, rough=0.95, height=n * 0.030 + f * 0.016, ao=0.12)


mats.define('w_moss', 'stone', _moss)
mats.bark('w_bark', '#6e5a46', '#2b2119', '#a99476', scale=1.6, axis=0, rough=0.8, moss=0.04)
mats.hair('w_moss_hair', '#2b400e', '#8fa43c')
rind('w_splint', '#96683f', '#4e2f1a', '#d3ad7a', grain=(42, 3.0), cut=None, crack=0.8, rough=0.85)


def _stump(g):
    """Furrowed bark; its broken upper edge (aux > 0.76) shows rotten wood."""
    s = g.attr('aux')
    x, y, z = g.xyz()
    nz = g.normal()[2]
    n = g.noise(2.6, 5, 0.6)
    fib = g.noise(1, 6, 0.65, 0.4, vec=g.stretch(26, 26, 3.4))
    ed = g.cells(1, 'DISTANCE_TO_EDGE', vec=g.stretch(6.5, 6.5, 1.7, vec=g.pos()))
    crack = (ed + (fib - 0.5) * 0.10).step(0.16, 0.02)
    f = g.noise(60, 4, 0.7)
    col = g.ramp(fib * 0.5 + n * 0.35 + f * 0.18, (0.30, '#33271d'), (0.52, '#6a5541'), (0.80, '#a28a6b'))
    col = g.mix(crack * 0.9, col, '#1a110b')
    wood = g.ramp(fib * 0.7 + f * 0.3, (0.3, '#54331c'), (0.55, '#936540'), (0.8, '#cfa877'))
    torn = (s + (fib - 0.5) * 0.10).step(0.735, 0.785)
    split = g.cells(1, 'DISTANCE_TO_EDGE', vec=g.stretch(15, 15, 1.3)).step(0.12, 0.0)
    wood = g.mix(split * 0.8, wood, '#2c170b')
    col = g.mix(torn, col, wood)
    lich = (g.noise(5, 6, 0.7, seed=4) - 0.61).step(0.0, 0.05) * torn.inv()
    col = g.mix(lich * 0.85, col, g.ramp(f, (0.3, '#7d8a6c'), (0.7, '#c3caa9')))
    m = (nz * 0.55 + g.noise(2.4, 5, 0.66, seed=5) * 1.1 - z * 0.10 + y * 0.16 - 0.80 - torn * 0.12).step(0.0, 0.16)
    fz = g.noise(46, 5, 0.75, seed=6)
    col = g.mix(m, col, g.ramp(fz, (0.28, '#121a08'), (0.52, '#3a5015'), (0.80, '#7f9238')))
    soot = (g.noise(3.4, 5, 0.6, seed=8) * 0.6 + (y + 1.0).abs().step(0.45, 0.10) * x.abs().step(0.95, 0.45) - 0.86).step(0.0, 0.35)
    col = g.mix(soot * 0.9, col, '#0b0908')
    h = fib * 0.014 - crack * 0.055 * torn.inv() - split * torn * 0.02 + m * (0.012 + fz * 0.022)
    return dict(color=col, rough=(0.86 + (f - 0.5) * 0.2).sat(), height=h, ao=0.35)


mats.define('w_stump', 'stone', _stump)


def _hollow(g):
    """Inside of the stump: brown rot in cubes, darker and sootier further in."""
    x, y, z = g.xyz()
    fib = g.noise(1, 6, 0.65, 0.4, vec=g.stretch(20, 20, 2.6))
    cube = g.cells(1, 'DISTANCE_TO_EDGE', rand=0.8, vec=g.stretch(9, 9, 3.6)).step(0.12, 0.0) * g.noise(3, 3, seed=5).step(0.42, 0.62)
    n = g.noise(3, 5, 0.6)
    col = g.ramp(fib * 0.75 + n * 0.32, (0.3, '#2f1a0d'), (0.52, '#6b4224'), (0.8, '#a8794a'))
    col = g.mix(cube * 0.7, col, '#170c06')
    soot = (g.noise(2.2, 5, 0.6, seed=8) * 0.9 + y * 0.42 - (z - 0.7).abs() * 0.22 - 0.36).step(0.0, 0.30)
    col = g.mix(soot * 0.92, col, '#0a0807')
    col = g.mix(z.step(0.9, 0.05) * 0.5, col, '#120a06')
    return dict(color=col, rough=0.9, height=fib * 0.016 - cube * 0.04, ao=0.9)


mats.define('w_hollow', 'stone', _hollow)


def _turkey(g):
    """Banded bracket fungus; one of its zones takes the player's colour."""
    s, t = g.span()
    a = s * TAU
    n = g.noise(6, 4, 0.6)
    f = g.noise(70, 4, 0.65)
    q = t + (n - 0.5) * 0.05
    zone = ((q * 62).sin() * 0.5 + 0.5)
    top = g.ramp(zone * 0.6 + f * 0.25 + n * 0.15, (0.15, '#4a3426'), (0.45, '#8a6a4a'), (0.75, '#c7a878'), (0.95, '#6d7a78'))
    top = g.mix(q.step(0.60, 0.55), top, '#efe6d0')
    pores = g.mix(g.cells(70).step(0.1, 0.5), '#8f7d5e', '#dccfae')
    col = g.mix(q.step(0.485, 0.505), pores, top)
    k = q.step(0.575, 0.590) * q.step(0.715, 0.700) + q.step(0.765, 0.775) * q.step(0.815, 0.805)
    wear = (g.noise(24, 6, 0.72, seed=9) - 0.36).step(0.0, 0.06)
    return dict(color=col, rough=0.7, height=zone * 0.006 + f * 0.0015, team=k * wear * 0.92)


mats.define('w_turkey', 'fungus', _turkey)


def _dung(g):
    n = g.noise(4, 5, 0.6)
    f = g.noise(46, 5, 0.7)
    st = None
    for k, sc in enumerate(((7, 44, 44), (44, 7, 44), (40, 40, 7), (30, 12, 60))):
        c = g.noise(1, 3, 0.5, 0.4, vec=g.stretch(*sc), seed=k * 3).step(0.60, 0.68)
        st = c if st is None else st.max(c)
    col = g.ramp(n * 0.5 + f * 0.5, (0.28, '#20160c'), (0.52, '#4d3820'), (0.80, '#7d6239'))
    col = g.mix(st * 0.7, col, g.ramp(f, (0.3, '#8a7038'), (0.7, '#c2a663')))
    col = g.mix(g.ao(0.15).step(0.2, 0.9).inv() * 0.6, col, '#1a1108')
    return dict(color=col, rough=0.93, height=n * 0.03 + f * 0.012 + st * 0.010)


mats.define('w_dung', 'earth', _dung)


def _kiln(g):
    """Clay laid on in arcs, a mouthful at a time, each load a little different;
    fired red round the mouth and black above it. team = pigment."""
    s, t = g.span()
    x, y, z = g.xyz()
    n = g.noise(3.2, 5, 0.62)
    f = g.noise(64, 4, 0.7)
    k = (t * 34 + 0.5).floor()
    load = g.noise(1, 2, 0.5, vec=g.vec(k * 5.13, (s * TAU).cos() * 0.55, (s * TAU).sin() * 0.55))
    pel = g.cells(1, 'SMOOTH_F1', smooth=0.25, vec=g.stretch(15, 15, 24)).step(0.75, 0.05)
    x_ = load * 0.62 + n * 0.30 + (f - 0.5) * 0.28 + pel * 0.10
    col = g.ramp(x_, (0.30, '#5e3b22'), (0.50, '#99683f'), (0.72, '#c79a6b'))
    seam = ((t * 34).fract() - 0.5).abs().step(0.12, 0.0)
    col = g.mix(seam * 0.0, col, '#3a2415')
    u, v, w = x + 0.32, y + 0.42, z - 0.44
    d = (u * u + v * v + w * w) ** 0.5
    red = (d + (n - 0.5) * 0.5).step(0.95, 0.35)
    col = g.mix(red * 0.62, col, g.ramp(x_, (0.3, '#6e2a14'), (0.7, '#c2633a')))
    up = ((u * u + v * v) ** 0.5 + (n - 0.5) * 0.35 - w * 0.16).step(0.62, 0.22) * w.step(0.02, 0.25) * z.step(1.55, 0.9)
    top = (z + (n - 0.5) * 0.5).step(1.50, 2.02)
    soot = up.max(top) * 0.92
    col = g.mix(soot, col, g.ramp(f, (0.3, '#0b0907'), (0.8, '#2a211a')))
    cr = g.cells(2.7, 'DISTANCE_TO_EDGE').step(0.020, 0.0) * g.noise(2, 3, seed=7).step(0.46, 0.60)
    col = g.mix(cr * 0.85, col, '#22130a')
    col = g.mix(g.ao(0.16).step(0.2, 0.9).inv() * 0.6, col, '#2c1a0e')
    dab = ((((s * 24).fract() - 0.5) / 0.26) ** 2 + ((z - 0.60) / 0.030) ** 2).step(1.3, 0.6) * g.attr('aux')
    pig = (g.attr('team').max(dab * 0.8) + (f - 0.5) * 0.45 + (pel - 0.5) * 0.25 + (n - 0.5) * 0.3).step(0.44, 0.58)
    return dict(color=col, rough=(0.90 + (f - 0.5) * 0.2).sat(), height=pel * 0.012 + f * 0.003 + n * 0.012 - cr * 0.02, ao=0.3, team=pig * soot.inv() * cr.inv() * 0.9)


mats.define('w_kiln', 'stone', _kiln)


def _coal(g):
    """Charcoal alight: black crust, fire in the cracks (glow class, so dark
    albedo is simply dark)."""
    e = g.cells(9, 'DISTANCE_TO_EDGE').step(0.20, 0.0)
    n = g.noise(5, 5, 0.65)
    f = g.noise(40, 4, 0.7)
    hot = (e * 0.55 + n * 0.75 + (g.attr('team') - 0.5) * 0.5 - 0.30 + (f - 0.5) * 0.2).sat()
    col = g.ramp(hot, (0.12, '#050201'), (0.34, '#5c0f02'), (0.55, '#e0470a'), (0.76, '#ff9a2e'), (0.95, '#ffe08a'))
    return dict(color=col, rough=0.9, height=n * 0.02 + e * -0.02, aux=0.8)


mats.define('w_coal', 'glow', _coal)
mats.plain('w_char', 'stone', '#1b1714', rough=0.72, vary=0.5, scale=9, bump=0.012, dark='#060505')


def _ashes(g, d):
    x, y, z = g.xyz()
    n = g.noise(4, 5, 0.65, seed=11)
    f = g.noise(46, 5, 0.7, seed=4)
    u, v = x + 0.22, (y + 0.98) * 1.1
    r = (u * u + v * v) ** 0.5 + (n - 0.5) * 0.55
    d['color'] = g.mix(r.step(0.95, 0.45) * 0.85, d['color'], g.ramp(f, (0.3, '#15110e'), (0.8, '#41352a')))
    ash = (r + (g.noise(11, 5, 0.7, seed=8) - 0.5) * 0.7).step(0.52, 0.16)
    d['color'] = g.mix(ash * 0.8, d['color'], g.ramp(f, (0.3, '#39332e'), (0.55, '#7a726a'), (0.8, '#a39a90')))
    d['height'] = g.math('ADD', d['height'] * (r.step(0.7, 0.3) * 0.6).inv(), ash * f * 0.006)


repaint('w_ashes', 'w_soil', _ashes)
elytra('w_jewel_paint', '#125a2c', '#083319', '#3a8a34', lines=10, rough=0.13, dust=0.16, team=True, stripe=(0.40, 0.17, '#a8501c'), blotch=0.6)
elytra('w_elytron_blue', '#0f1c33', '#04070f', '#2b4a6e', rough=0.18)
elytra('w_elytron_copper', '#6b2c10', '#240c04', '#c0662c', rough=0.18)


def _reed(g):
    """Culm of reed: silky straw, purplish joints with a waxy bloom under them
    (aux near 1), pith inside (aux near 2). team = pigment."""
    p = roll(g)
    x, y, z = g.xyz()
    a = g.attr('aux')
    s = g.noise(1, 6, 0.62, 0.2, vec=g.stretch(58, 58, 2.0, vec=g.pos()))
    n = g.noise(3.4, 5, 0.62)
    f = g.noise(80, 4, 0.68)
    col = g.ramp(s * 0.62 + n * 0.42 + (f - 0.5) * 0.15, (0.32, '#5f4a24'), (0.52, '#977c47'), (0.76, '#c8b078'))
    col = g.mix((z * 0.32 + (n - 0.5) * 0.8 - 0.55).step(0.0, 0.5) * 0.45, col, '#8f9a4c')
    node = a.step(0.35, 0.95) * a.step(1.4, 1.2)
    bloom = a.step(0.02, 0.30) * a.step(0.62, 0.34)
    col = g.mix(bloom * 0.45, col, '#ded6bd')
    col = g.mix(node * 0.85, col, g.ramp(s, (0.3, '#3c2517'), (0.7, '#7d5636')))
    m = (g.noise(9, 6, 0.75, seed=4) - 0.54).step(0.0, 0.07) * g.noise(2.0, 3, seed=6).step(0.38, 0.55)
    col = g.mix(m * 0.75, col, '#2a2118')
    low = (z + (n - 0.5) * 0.5).step(0.42, 0.05)
    col = g.mix(low * 0.7, col, '#4a3520')
    pith = a.step(1.4, 1.7)
    col = g.mix(pith, col, g.mix(a.step(1.8, 2.6) * 0.92, g.ramp(f, (0.3, '#cdb988'), (0.7, '#efe3c0')), '#1d130a'))
    pig = (g.attr('team') + (f - 0.5) * 0.4 + (s - 0.5) * 0.5 + (n - 0.5) * 0.35).step(0.42, 0.56) * pith.inv()
    return dict(color=col, rough=(0.52 + (s - 0.5) * 0.25 + m * 0.3 + pith * 0.35).sat(), height=s * 0.006 + f * 0.0012 + node * f * 0.004, team=pig * 0.9)


mats.define('w_reed', 'fibre', _reed)


def weave(name, rows, stakes, base='#8d7448', dark='#2a1d10', light='#c4aa74'):
    """Basketwork across a part: `rows` withies along v in and out of `stakes`."""
    def fn(g):
        s, t = g.span()
        r = (t * rows).floor()
        k = ((t * rows).fract() - 0.5).abs() * 2
        c = (s * stakes * math.pi + r * math.pi).cos()
        tone = g.noise(1, 2, 0.5, vec=g.vec(r * 3.7, s * 2.3, 0.5))
        f = g.noise(1, 5, 0.65, vec=g.vec(s * stakes * 3.0, t * rows * 7, 1.7))
        n = g.noise(4, 4, 0.6)
        h = (1 - k * k) * (0.74 + 0.26 * c)
        col = g.ramp(tone * 0.55 + f * 0.40 + n * 0.12, (0.28, dark), (0.50, base), (0.76, light))
        col = g.mix(h.step(0.40, 0.08) * 0.85, col, '#1a1008')
        return dict(color=col, rough=0.78, height=h * 0.55 / rows + f * 0.002, ao=0.25)
    return mats.define(name, 'fibre', fn)


weave('w_basket', 13, 46)


def _lane(g, d):
    x, y, z = g.xyz()
    n = g.noise(5, 5, 0.65, seed=11)
    n2 = g.noise(2.2, 4, 0.6, seed=13)
    k = (x + (n - 0.5) * 0.4 + (n2 - 0.5) * 0.5).step(0.20, 0.42) * (x + (n - 0.5) * 0.4 - (n2 - 0.5) * 0.4).step(1.42, 1.18) * (y.abs() + (n - 0.5) * 0.6).step(1.46, 1.16)
    f = g.noise(40, 5, 0.7, seed=4)
    drag = g.noise(1, 4, 0.6, 0.8, vec=g.stretch(12, 3, 9), seed=6).step(0.55, 0.70)
    sand = g.ramp(f * 0.55 + n * 0.25 + n2 * 0.2, (0.3, '#6f5535'), (0.52, '#9c7f56'), (0.8, '#c9ae82'))
    sand = g.mix(drag * 0.6, sand, '#5c4329')
    spill = g.cells(3.3, rand=1.0) + (n - 0.5) * 0.25
    hit = (g.cells(3.3, rand=1.0, out='Color') - 0.52).step(0.0, 0.05) * y.step(-0.5, 0.1)
    sand = g.mix(spill.step(0.34, 0.20) * hit * 0.8, sand, '#8a8526')
    sand = g.mix(spill.step(0.20, 0.10) * hit, sand, '#2a1c0d')
    d['color'] = g.mix(k * 0.93, d['color'], sand)
    d['height'] = g.math('ADD', d['height'] * (k * 0.75).inv(), k * (f * 0.004 - drag * 0.004))


repaint('w_lane', 'w_soil', _lane)


def _mound(g, d):
    x, y, z = g.xyz()
    n = g.noise(1.3, 5, 0.62, seed=31)
    f = g.noise(46, 4, 0.7, seed=4)
    v = g.noise(1, 5, 0.62, 0.4, vec=g.stretch(7, 7, 0.6), seed=33)
    c = d['color']
    pale = ((z * 0.16 + (n - 0.5) * 1.1 + (v - 0.5) * 0.9 - 0.42).step(0.0, 0.40)) * 0.55
    c = g.mix(pale, c, g.ramp(f, (0.3, '#a37a50'), (0.75, '#dcb98a')))
    fresh = (g.noise(1.9, 5, 0.6, 0.8, seed=35) - 0.575).step(0.0, 0.035)     # mended lately, still damp
    c = g.mix(fresh * 0.75, c, g.ramp(f, (0.3, '#331a0d'), (0.75, '#74452a')))
    grey = (g.noise(2.6, 6, 0.7, seed=37) - 0.58 + g.normal()[1] * 0.05).step(0.0, 0.06) * z.step(3.6, 1.2)
    c = g.mix(grey * 0.55, c, g.ramp(f, (0.3, '#6c6a52'), (0.75, '#a8a585')))
    low = (z + (n - 0.5) * 0.9).step(0.62, 0.02)
    c = g.mix(low * 0.75, c, g.ramp(f, (0.3, '#2a1a0f'), (0.75, '#6d5035')))
    d['color'] = c
    brush = g.noise(1, 4, 0.6, vec=g.stretch(14, 14, 3), seed=39)
    d['team'] = (g.attr('team') + (brush - 0.5) * 0.42 + (f - 0.5) * 0.10).step(0.46, 0.52) * (v - 0.33).step(0.0, 0.08) * 0.90


repaint('w_mound', 'w_mound_raw', _mound)


def _court(g, d):
    x, y, z = g.xyz()
    n = g.noise(5, 5, 0.65, seed=11)
    f = g.noise(48, 5, 0.7, seed=4)
    k = (x.abs() + (n - 0.5) * 0.45).step(0.46, 0.26) * y.step(-1.0, -1.4) * (y + (n - 0.5) * 0.3).step(-1.95, -1.80)
    scuff = g.noise(1, 4, 0.6, 1.2, vec=g.stretch(12, 4, 9), seed=6).step(0.56, 0.70)
    sand = g.mix(scuff * 0.55, g.ramp(f * 0.6 + n * 0.4, (0.3, '#7d5f3c'), (0.55, '#a88858'), (0.8, '#cdb184')), '#5f462c')
    red = ((x * x + y * y) ** 0.5 + (n - 0.5) * 0.6).step(1.95, 1.55) * 0.6
    c = g.mix(red, d['color'], g.ramp(f, (0.3, '#4a2c19'), (0.7, '#8d6040')))
    d['color'] = g.mix(k * 0.9, c, sand)
    d['height'] = g.math('ADD', d['height'] * (k * 0.7).inv(), k * (f * 0.004 - scuff * 0.005))


repaint('w_court', 'w_soil', _court)


def _yard(g, d):
    x, y, z = g.xyz()
    n = g.noise(4, 5, 0.65, seed=11)
    f = g.noise(40, 4, 0.7, seed=4)
    soot = ((x * x + (y - 0.1) * (y - 0.1)) ** 0.5 + (n - 0.5) * 0.7).step(1.25, 0.65)
    u, v = x - 1.02, y + 1.12
    a = g.math('ARCTAN2', v, u)
    burst = ((u * u + v * v) ** 0.5 * ((a * 9 + n * 4).sin() * 0.22 + 1) + (n - 0.5) * 0.12).step(0.34, 0.10)
    soot = soot.max(burst)
    d['color'] = g.mix(soot * 0.72, d['color'], g.ramp(f, (0.3, '#0c0a08'), (0.8, '#2e251c')))


repaint('w_yard', 'w_soil', _yard)


def _fit(g):
    """Fitted grains of quartz and pebble in clay. team = tone of the stone
    (+2: painted), aux = 1 on its face and 0 down in the joint. Works in
    (x, |y|, z) so that both halves of a stone cut by the tile edge agree."""
    x, y, z = g.xyz()
    q = g.vec(x, y.abs(), z)
    a = g.attr('team')
    tone = a.fract()
    off = g.vec(x + (tone * 37).floor() * 1.7, y.abs(), z + tone * 5)
    n = g.noise(6, 6, 0.62, 0.5, vec=off)
    v = g.noise(2.6, 4, 0.55, 1.4, vec=off, seed=4)
    f = g.noise(70, 4, 0.7, vec=q)
    base = g.ramp(tone, (0.0, '#443d33'), (0.17, '#6b604c'), (0.34, '#8b7d64'), (0.48, '#7b5a38'), (0.62, '#998a70'), (0.76, '#7f6148'), (0.88, '#b9ad98'), (1.0, '#554b3d'))
    col = g.mix((n * 0.6 + v * 0.5 + (f - 0.5) * 0.3 - 0.32).step(0.0, 0.42).inv() * 0.62, base, '#3a3025')
    veil = g.noise(5, 5, 0.6, 2.2, vec=off, seed=9).step(0.54, 0.72) * tone.step(0.3, 0.5)
    col = g.mix(veil * 0.45, col, '#d9cfbd')
    rust = g.noise(3.1, 5, 0.6, vec=q, seed=12).step(0.58, 0.74)
    col = g.mix(rust * 0.42, col, '#8a4f24')
    cr = g.cells(2.4, 'DISTANCE_TO_EDGE', vec=off).step(0.012, 0.0) * g.noise(3, 3, vec=q, seed=7).step(0.54, 0.64)
    col = g.mix(cr * 0.7, col, '#2c2118')
    joint = (g.attr('aux') + (f - 0.5) * 0.35 + (n - 0.5) * 0.2).step(0.72, 0.38)
    clay = g.ramp(f * 0.6 + n * 0.4, (0.3, '#3b281a'), (0.55, '#6d4e33'), (0.8, '#94714c'))
    col = g.mix(joint, col, clay)
    sap = (g.attr('aux') + (n - 0.5) * 0.3).step(0.95, 0.55) * (g.noise(2.3, 4, 0.6, vec=q, seed=21) - 0.55 - z.step(0.96, 1.02) * 0.045).step(0.0, 0.05)
    col = g.mix(sap * 0.9, col, g.ramp(n, (0.3, '#5a2606'), (0.55, '#99500d'), (0.8, '#cf8a2b')))
    paint = (a - 1.4).step(0.0, 0.2) * joint.inv() * (g.noise(18, 6, 0.72, vec=q, seed=9) - 0.37).step(0.0, 0.05)
    m = (g.noise(5, 5, 0.7, vec=q, seed=15) + joint * 0.10 - z * 0.16 - 0.50).step(0.0, 0.12)
    col = g.mix(m * 0.85, col, g.ramp(f, (0.3, '#1c270c'), (0.6, '#4d6420'), (0.85, '#8c9c48')))
    low = (z + (n - 0.5) * 0.3).step(0.22, 0.0)
    col = g.mix(low * 0.6, col, '#4a3520')
    col = g.mix(g.ao(0.10).step(0.2, 0.9).inv() * 0.55, col, '#24190f')
    return dict(color=col, rough=g.math('ADD', (0.46 + (n - 0.5) * 0.25 + joint * 0.42 + m * 0.35 - veil * 0.12).sat() * sap.inv(), sap * 0.10), height=n * 0.012 + f * 0.0022 - cr * 0.008 + joint * f * 0.004, ao=0.18, team=paint * 0.92)


mats.define('w_fit', 'stone', _fit)


def _pit(g, d):
    x, y, z = g.xyz()
    n = g.noise(7, 5, 0.65, seed=11)
    r = ((x / 0.80) ** 2 + ((y + 0.02) / 0.80) ** 2) ** 0.5
    floor = (r + (n - 0.5) * 0.35).step(1.02, 0.86) * z.step(0.20, 0.10)
    path = (x.abs() + (n - 0.5) * 0.3).step(0.34, 0.20) * y.step(-0.7, -0.9) * (y + (n - 0.5) * 0.5).step(-1.42, -1.18)
    k = floor.max(path)
    f = g.noise(48, 5, 0.7, seed=4)
    scuff = g.noise(1, 4, 0.6, 1.2, vec=g.stretch(5, 11, 9), seed=6).step(0.56, 0.70)
    sand = g.ramp(f * 0.6 + n * 0.4, (0.3, '#8d6f47'), (0.55, '#b7976a'), (0.8, '#d8bf93'))
    sand = g.mix(scuff * 0.55, sand, '#6f5335')
    d['color'] = g.mix(k * 0.92, d['color'], sand)
    d['height'] = g.math('ADD', d['height'] * (k * 0.72).inv(), k * (f * 0.004 - scuff * 0.006))


repaint('w_pit', 'w_soil', _pit)


def _gold(g):
    """Beeswax gone the colour of honey: poured, dribbled, thumbed."""
    n = g.noise(5, 5, 0.6, 0.8, seed=2)
    f = g.noise(60, 4, 0.65)
    w = g.noise(1, 4, 0.6, 1.0, vec=g.stretch(16, 16, 3), seed=5)
    col = g.ramp(n * 0.6 + w * 0.4 + (f - 0.5) * 0.12, (0.30, '#7d410a'), (0.50, '#b9741a'), (0.70, '#dda23c'))
    col = g.mix(g.ao(0.10).step(0.25, 0.95).inv() * 0.65, col, '#4d2505')
    dust = (g.noise(9, 5, 0.7, seed=3) - 0.54).step(0.0, 0.12) * g.normal()[2].step(0.2, 0.9)
    col = g.mix(dust * 0.35, col, '#9b8258')
    return dict(color=col, rough=(0.36 + (n - 0.5) * 0.25 + dust * 0.25 + (f - 0.5) * 0.10).sat(), height=w * 0.007 + n * 0.006 + f * 0.0006, ao=0.2)


mats.define('w_gold', 'wax', _gold)
grit('w_grit', '#6b6152', '#39322a', '#9c917c')
grit('w_quartz', '#a59b8a', '#6a5f50', '#e2dace', rough=0.20, veil=0.7)
crystalline('w_crystal', '#9a917f', '#4d463b', '#e9e3d6')

# ------------------------------------------------------------------ placing


def parts(p):
    return [q for a in p for q in parts(a)] if isinstance(p, (list, tuple)) else [p]


def clone(p):
    return [q.copy() for q in parts(p)]


def _frame(p, at, m, s):
    for q in parts(p):
        q.co = (q.co * s) @ m + np.asarray(at, float)
        if q.nrm is not None:
            q.nrm = q.nrm @ m
    return p


def lay(p, at, x=(1, 0, 0), z=(0, 0, 1), s=1.0):
    """Take parts modelled at the origin to `at`, their X exactly along x and
    their Z as near z as that allows."""
    x = unit(x)
    y = unit(np.cross(z, x))
    return _frame(p, at, np.stack([x, y, np.cross(x, y)]), s)


def stand(p, at, z=(0, 0, 1), x=(1, 0, 0), s=1.0):
    """The same with Z exact and X as near as it can be."""
    z = unit(z)
    y = unit(np.cross(z, x))
    return _frame(p, at, np.stack([np.cross(y, z), y, z]), s)


def seed(p, rng):
    for q in parts(p):
        q.team[:] = q.team + rng.random()
    return p


def over(*ps):
    """Look straight down on a surface: f(x, y) -> (point, normal)."""
    co, faces, n = [], [], 0
    for p in parts(ps):
        co.append(p.co)
        faces += [tuple(i + n for i in f) for f in p.faces]
        n += len(p.co)
    tree = BVHTree.FromPolygons([tuple(c) for c in np.concatenate(co)], faces)

    def f(x, y, top=20.0):
        hit, nrm, _, _ = tree.ray_cast((x, y, top), (0, 0, -1))
        if hit is None:
            return v3(x, y, 0), v3(0, 0, 1)
        n = np.array(nrm)
        return np.array(hit), n if n[2] > 0 else -n
    return f


def fold(p, n=2, gap=0.07, axis=0):
    """Stack a long texture strip in n shorter ones so that it packs well.
    Only for materials that work from position, not from the part's UVs."""
    a = np.concatenate(p.uv)
    lo, hi = a.min(0), a.max(0)
    w, h = (hi - lo)[axis] / n, (hi - lo)[1 - axis] + gap
    for i, u in enumerate(p.uv):
        k = min(n - 1, int((u[:, axis].mean() - lo[axis]) / w))
        q = u.copy()
        q[:, axis] -= k * w
        q[:, 1 - axis] += k * h
        p.uv[i] = q
    return p


def polar(r, deg, z=0.0):
    a = math.radians(deg)
    return v3(r * math.cos(a), r * math.sin(a), z)


# ------------------------------------------------------------------ pieces

def twig(a, b, r, rng, mat='w_twig', wander=0.05, taper=0.8, segs=8, rings=None, knots=0.10, **kw):
    """Crooked stick with bitten ends, its own grain."""
    q = props.stick(a, b, r, mat, rng, wander, taper, segs, rings, knots, **kw)
    q.team[:] = rng.random()
    q.team[[0, -1]] += 3.0
    return q


def cane(path, radii, rng, mat='w_twig', segs=7, rings=None, **kw):
    """Bent stick through a path."""
    q = tube(path, radii, mat, segs, rings, **kw)
    r = float(np.mean(radii))
    q.deform(lambda c: c + fbm(c, 1.2 / r, 2, int(rng.integers(99)))[:, None] * r * 0.14)
    q.team[:] = rng.random()
    if kw.get('close', True):
        q.team[[0, -1]] += 3.0
    return q


def thorn(L=1.0, r=0.11, hook=0.16, flat=0.72, segs=6, rings=7, mat='w_thorn', flare=1.7, rng=None, foot=False, **kw):
    """Prickle standing at the origin, point up, hooked towards +X."""
    t = np.concatenate([[0, 0.05], np.linspace(0.16, 1, rings - 2)])
    rad = r * (1 - t) ** 0.8 * (1 + (flare - 1) * np.exp(-t * 16))
    p = np.stack([hook * L * t ** 2.2, np.zeros_like(t), L * t], 1)
    a = np.linspace(0, TAU, segs, endpoint=False)
    T = unit(np.gradient(p, axis=0))
    S = np.stack([T[:, 2], 0 * t, -T[:, 0]], 1)
    g = p[:, None] + rad[:, None, None] * (np.cos(a)[None, :, None] * S[:, None] + (np.sin(a) * flat)[None, :, None] * v3(0, 1, 0))
    g[-1] = p[-1]
    q = loft(np.concatenate([np.broadcast_to(p[0] - (0, 0, 0.12 * r), (1, segs, 3)), g]) if foot else g, mat, **kw)
    q.team[:] = 0 if rng is None else rng.random()
    return q


def lash(at, axis, r, rng, turns=4, w=0.02, segs=10, mat='w_cord', **kw):
    """Cord wound round something, one ridge per turn."""
    n = turns * 2 + 1
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = []
    for k in range(n):
        q = r + w * (0.50 if k % 2 else 0.10)
        q = r * 0.96 if k in (0, n - 1) else q
        g.append(np.stack([np.cos(a) * q, np.sin(a) * q, np.full(segs, (k / (n - 1) - 0.5) * turns * w)], 1))
    p = loft(np.array(g), mat, **kw)
    p.turn(unit(rng.normal(0, 1, 3) * (1, 1, 0) + 1e-6), rng.uniform(2, 9))
    return stand(p, at, axis, (1, 0, 0) if abs(unit(axis)[0]) < 0.9 else (0, 1, 0))


def binding(at, axis, along, a, b, rng, turns=4, w=0.013, pitch=2.1, mat='w_cord'):
    """Loose turns of cord round two things at once: an ellipse a by b."""
    n = turns * 14 + 1
    t = np.linspace(0, turns * TAU, n)
    k = 1 + 0.03 * np.sin(t * 1.7 + rng.uniform(0, 6))
    path = np.stack([np.cos(t) * a * k, np.sin(t) * b * k, (t / TAU - turns / 2) * w * pitch + 0.006 * np.sin(t * 2.3)], 1)
    return stand(tube(path, [w], mat, 5, n), at, axis, along)


def collar(r, rng, mat='soil', segs=11, **kw):
    """Crumbs heaped round the foot of a post."""
    p = props.soil([(r * 2.5, -0.03), (r * 1.95, r * 0.30), (r * 1.35, r * 0.75), (r * 0.8, r * 0.95)], mat, rng, segs, 5, r * 0.5, 1.6 / r, floor=-0.03, **kw)
    return p


def plate(L, width, height, mat, lip=0.02, across=6, along=9, ease=0.6, **kw):
    """Convex tile rooted at the origin and lying along +X. width(t) gives the
    half widths (left, right), height(t, s) the surface; the rim turns down by
    `lip`, which is what makes it look thick."""
    t = np.linspace(0, 1, along + 1)
    t = (1 - ease) * t + ease * np.sin(t * math.pi / 2)
    t = np.concatenate([t, [1.0]])
    s = np.concatenate([[1.0], np.linspace(1, -1, across + 1), [-1.0]])
    g = np.zeros((len(t), len(s), 3))
    for i, ti in enumerate(t):
        l, r = width(ti)
        y = np.where(s > 0, s * l, s * r)
        z = height(ti, s)
        z = z - lip * ((np.arange(len(s)) == 0) | (np.arange(len(s)) == len(s) - 1) | (i == len(t) - 1))
        g[i] = np.stack([np.full(len(s), ti * L), y, z], 1)
    return loft(g, mat, closed=False, **kw)


def wingcase(L=1.0, W=0.42, mat='w_elytron', dome=0.42, lip=0.03, across=6, along=9, **kw):
    """One elytron, seam edge towards -Y, shoulder at the origin, tip along +X."""
    ts = [0, 0.05, 0.18, 0.55, 0.80, 0.94, 1.0]
    outer = [0.62, 0.86, 1.0, 1.0, 0.74, 0.36, 0.05]
    inner = [0.10, 0.13, 0.15, 0.15, 0.14, 0.10, 0.02]

    def width(t):
        return W * float(curve(ts, outer, t)), W * float(curve(ts, inner, t))

    def height(t, s):
        l, r = width(t)
        y = np.where(s > 0, s * l, s * r)
        k = np.clip((y + 0.15 * W) / (1.15 * W), 0, 1)
        arch = np.sqrt(np.clip(1 - (k * 0.98) ** 2.4, 0, 1))
        nose = math.sin(math.pi * min(1, 0.12 + t * 0.62)) ** 0.6
        return dome * W * arch * (0.35 + 0.65 * nose) * (1 - 0.75 * t ** 5)
    return plate(L, width, height, mat, lip * L, across, along, **kw)


def mandible(L=1.0, mat='w_jaw', segs=9, rings=14, tooth=0.40, fork=0.24):
    """A stag beetle's jaw standing on its hinge: +Z towards the tip, teeth
    towards +X. A list of parts."""
    t = np.linspace(0, 1, rings)
    c = curve([0, 0.25, 0.5, 0.78, 1], [[0, 0], [-0.10, 0.25], [-0.145, 0.49], [-0.075, 0.76], [0.14, 0.965]], t)
    hw = curve([0, 0.07, 0.28, 0.5, 0.6, 0.8, 1], [0.095, 0.118, 0.088, 0.074, 0.088, 0.052, 0.012], t)
    ht = curve([0, 0.08, 0.4, 0.8, 1], [0.080, 0.092, 0.060, 0.038, 0.010], t)
    T = unit(np.gradient(c, axis=0))
    a = np.linspace(0, TAU, segs, endpoint=False)
    ca, sa = np.cos(a), np.sin(a) * (1 - 0.35 * np.clip(np.cos(a), 0, 1) ** 2)
    g = np.zeros((rings, segs, 3))
    for i in range(rings):
        n = v3(T[i, 1], 0, -T[i, 0])
        g[i] = v3(c[i, 0], 0, c[i, 1]) + hw[i] * ca[:, None] * n + ht[i] * sa[:, None] * v3(0, 1, 0)
    g = np.concatenate([np.repeat(g[:1].mean(1, keepdims=True) - v3(0, 0, 0.03), segs, 1), g,
                        np.repeat(g[-1:].mean(1, keepdims=True) + v3(0.012, 0, 0.006), segs, 1)])
    out = [loft(g, mat)]

    def at(u):
        q = np.array([np.interp(u, t, c[:, k]) for k in (0, 1)])
        d = np.array([np.interp(u, t, T[:, k]) for k in (0, 1)])
        return v3(q[0], 0, q[1]), v3(d[1], 0, -d[0]), v3(d[0], 0, d[1]), np.interp(u, t, hw)
    p, n, d, w = at(0.585)
    out.append(spike(p, p + n * tooth + d * 0.13, 0.060, mat, 7, d * -0.045, 6, power=0.75))
    p, n, d, w = at(0.86)
    out.append(spike(p - n * w * 0.2, p - n * 0.06 + d * fork, 0.036, mat, 6, -n * 0.03, 5, power=0.75))
    for u, k in ((0.665, 0.055), (0.72, 0.07), (0.775, 0.05), (0.36, 0.045), (0.42, 0.055)):
        p, n, d, w = at(u)
        out.append(spike(p + n * w * 0.55, p + n * (w + k) + d * 0.012, 0.020, mat, 5, rings=3).set(lod=1))
    out.append(ball((0, 0, 0.0), (0.115, 0.095, 0.075), mat, 9, 6))
    for q in out:
        q.scale(L)
    return out


def flipped(ps):
    """Mirror image across the YZ plane."""
    return [q.copy().scale(-1, 1, 1) for q in parts(ps)]


def earthwork(profile, mat, rng, segs=96, rings=30, power=2.6, lump=0.05, scale=4.5, shape=None, floor=-0.03, **kw):
    """A ring of heaped soil from (radius, height) points, outer foot over the
    crest to the middle. `power` squares the plan off to fill its tiles;
    shape(angle, r, z) -> (r, z) opens gates and moves crests."""
    pr = np.asarray(profile, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    q = curve(s, pr, np.linspace(0, s[-1], rings))
    a = np.linspace(0, TAU, segs, endpoint=False)
    k = (np.abs(np.cos(a)) ** power + np.abs(np.sin(a)) ** power) ** (-1 / power)
    g = np.zeros((rings, segs, 3))
    for i, (r, z) in enumerate(q):
        rr, zz = np.full(segs, max(r, 0)), np.full(segs, max(z, floor))
        if shape:
            rr, zz = shape(a, rr, zz)
        g[i] = np.stack([rr * k * np.cos(a), rr * k * np.sin(a), zz], 1)
    p = loft(g, mat, **kw)
    sd = int(rng.integers(999))
    n = p.vertex_normals()
    d = fbm(p.co, scale, 4, sd) * lump + fbm(p.co, scale * 4, 3, sd + 1) * lump * 0.4
    p.co = p.co + n * (d * (0.12 + 0.88 * smooth(p.co[:, 2] / 0.28)) * smooth((p.co[:, 2] - floor) / 0.05))[:, None]
    return p


def pad(rx, ry, mat, rng, height=0.05, power=4.0, rings=13, segs=64, wob=0.04, edge=0.25, lump=0.02, scale=5.0, floor=-0.03, **kw):
    """Trodden ground: a rounded slab, `height` tall (a number or f(x, y)),
    running out to nothing at the rim. Texture laid on from above."""
    a = np.linspace(0, TAU, segs, endpoint=False)
    c, s_ = np.cos(a), np.sin(a)
    R = (np.abs(c / rx) ** power + np.abs(s_ / ry) ** power) ** (-1 / power)
    sd = int(rng.integers(999))
    R = R * (1 + wob * fbm(np.stack([c, s_, 0 * a], 1), 2.6, 3, sd))
    rho = np.linspace(0, 1, rings + 1)[1:]
    rho = rho * (1.25 - 0.25 * rho)                         # closer rings towards the rim
    P = [np.zeros((1, 3))] + [np.stack([R * r * c, R * r * s_, 0 * a], 1) for r in rho]
    k = np.concatenate([[0]] + [np.full(segs, r) for r in rho])
    co = np.concatenate(P)
    h = height(co[:, 0], co[:, 1]) if callable(height) else np.full(len(co), float(height))
    n = fbm(co, scale, 4, sd + 1) * lump + fbm(co, scale * 4, 3, sd + 2) * lump * 0.4
    run = smooth((1 - k) / edge)
    co[:, 2] = np.where(k > 0.9999, floor, np.maximum(h * run + n * run, 0.004))
    at = lambda i, j: 1 + i * segs + j % segs
    faces = [(0, at(0, j), at(0, j + 1)) for j in range(segs)]
    faces += [(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)) for i in range(rings - 1) for j in range(segs)]
    uv = [co[list(f), :2] + 5 for f in faces]
    return Part(co, faces, uv, mat, **kw)


def crumbs(ground, spots, r, rng, mat='pellet', lod=0, sink=0.35, kinds=3, segs=6, rings=4):
    """Loose pellets, grit or seeds on the ground at (x, y) spots."""
    P, N = zip(*(ground(x, y) for x, y in spots))
    return [q.set(lod=lod) for q in props.pellets(P, N, r, mat, rng, kinds, sink, 0.8, 0.35, segs, rings)]


# ------------------------------------------------------------------ Mandible Pit

def scarred(h, r, rng, cuts=6, mat='w_bitten'):
    """Training post: notched by jaws down to the pale wood, splintered on top."""
    p = props.stick((0, 0, -0.06), (0, 0, h), r, mat, rng, 0.03, 0.92, 14, 12, 0.05)
    a, z = np.arctan2(p.co[:, 1], p.co[:, 0]), p.co[:, 2]
    bite = np.zeros(len(z))
    for i in range(cuts):
        z0, a0 = h * (0.30 + 0.62 * (i + rng.uniform(0, 0.8)) / cuts), rng.uniform(0, TAU)
        d = np.abs((a - a0 + math.pi) % TAU - math.pi)
        bite = np.maximum(bite, np.exp(-((z - z0) / 0.030) ** 2) * smooth(1.25 - d * 0.8))
    p.co[:, :2] *= (1 - 0.42 * bite)[:, None]
    p.team[:] = rng.random() + 3 * bite
    p.team[-1] += 3
    out = [p]
    for i in range(6):
        q = polar(r * 0.55, i * 60 + rng.uniform(-15, 15), h - 0.02)
        s = spike(q, q * (1.25, 1.25, 1) + (0, 0, rng.uniform(0.05, 0.13)), r * 0.42, mat, 5, rings=3)
        s.team[:] = 3 + rng.random()
        out.append(s.set(lod=1))
    return out


def bark_strip(path, width, rng, mat='twig_x', arch=0.55, across=8, rows=30, ragged=0.25, thick=0.022, **kw):
    """Curled strip of bark along a path, edges torn, arched over its middle."""
    path = np.asarray(path, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    p = curve(s, path, np.linspace(0, s[-1], rows))
    T, S, U = frames(p)
    sd = int(rng.integers(99))
    g = []
    for i in range(rows):
        e = [1 + ragged * float(fbm(np.array([[i * 0.31, k * 9.0, sd]]), 1.0, 3, sd)[0]) for k in (0, 1)]
        q = np.linspace(-1, 1, across + 1)
        w = np.where(q < 0, q * e[0], q * e[1]) * width / 2
        z = -arch * width * 0.5 * np.abs(q) ** 2.0 + 0.10 * width * fbm(np.stack([p[i, 0] + w, w, 0 * w + sd], 1), 5, 2, sd)
        g.append(p[i] - w[:, None] * S[i] + z[:, None] * U[i])
    return sheet(np.array(g), mat, thick, **kw)


def moss(at, r, rng, normal=(0, 0, 1), cache={}, tuft=True, lod=2):
    """Cushion of moss; four are baked, the rest are copies."""
    key_ = id(rng)
    if key_ not in cache:
        cache.clear()
        cache[key_] = []
        for k in range(4):
            b = ball((0, 0, 0), (0.12, 0.12, 0.050), 'w_moss', 18, 8)
            u, a = unit(b.co), np.arctan2(b.co[:, 1], b.co[:, 0])
            lobes = np.zeros(len(u))
            for d in unit(np.stack([np.cos(np.arange(7) * 0.9 + k), np.sin(np.arange(7) * 0.9 + k), rng.uniform(-0.1, 0.9, 7)], 1)):
                lobes = np.maximum(lobes, np.exp(-np.arccos(np.clip(u @ d, -1, 1)) ** 2 / 0.16) * rng.uniform(0.5, 1))
            b.co *= (0.62 + 0.52 * lobes + 0.10 * fbm(b.co, 30, 2, 31 + k))[:, None]
            P, N, B = b.sample(120, rng, lambda p, n: n[:, 2] > -0.2)
            cache[key_].append([b, hairs(P - N * 0.008, N, B, 0.030, 0.007, 'w_moss_hair', rng, (0, 0, 0.4), 0.9)])
    src = cache[key_][int(rng.integers(4))]
    k = r / 0.10
    out = [q.copy().turn((0, 0, 1), 0) for q in (src if tuft else src[:1])]
    a = rng.uniform(0, 360)
    for q in out:
        q.turn((0, 0, 1), a)
        stand(q, at, normal, (1, 0, 0) if abs(unit(normal)[0]) < 0.9 else (0, 1, 0), k * rng.uniform(0.85, 1.2))
    out[0].set(lod=lod)
    return out


def wedge(p, r, rng, n, spread, mats_=('w_grit', 'w_quartz'), lod=2, sink=0.3, ground=None):
    """Stones jammed in round a foot."""
    out = []
    kinds = [stone(r, rng, mats_[k % len(mats_)]) for k in range(3)]
    for i in range(n):
        a = 360 * (i + rng.uniform(-0.3, 0.3)) / n
        k = rng.uniform(0.7, 1.25)
        s = r * k
        q = kinds[i % 3].copy().scale(k).turn(rng.normal(0, 1, 3), rng.uniform(0, 360))
        c = np.asarray(p) + polar(spread * rng.uniform(0.9, 1.1), a)
        c[2] = ground(c[0], c[1])[0][2] if ground else c[2]
        out.append(q.move(c + (0, 0, s * (1 - 2 * sink))).set(lod=lod))
    return out


def stone(r, rng, mat='w_grit', cuts=7, segs=9, rings=6, squash=0.85, smooth_=True, **kw):
    """Water-worn pebble or fractured grain: a ball with flats knocked off."""
    b = ball((0, 0, 0), 1, mat, segs, rings, **kw)
    d = unit(rng.normal(0, 1, (cuts, 3)))
    for n, k in zip(d, rng.uniform(0.62, 0.92, cuts)):
        h = b.co @ n
        b.co = b.co - np.outer(np.maximum(h - k, 0) * 0.9, n)
    b.co = (b.co + 0.07 * fbm(b.co, 1.7, 2, int(rng.integers(99)))[:, None] * unit(b.co)) * (1, rng.uniform(0.75, 1), squash) * r
    b.uv = [u * r for u in b.uv]
    b.smooth = smooth_
    return b


@asset('mandible_pit', 'buildings')
def mandible_pit():
    rng = np.random.default_rng(11)
    m = Model('mandible_pit', tris=(28000, 5000, 1500), ground=True)
    m.point('door', (0, -1.3, 0.05))
    sq = lambda deg: (abs(math.cos(math.radians(deg))) ** 2.7 + abs(math.sin(math.radians(deg))) ** 2.7) ** (-1 / 2.7)

    def gate(a, r, z):
        wob = fbm(np.stack([np.cos(a), np.sin(a), 0 * a], 1), 2.2, 3, 5)
        tall = z * (1 + 0.20 * wob)
        r = r * (1 + 0.04 * wob * smooth(z / 0.2))
        off = np.abs((a - math.pi * 1.5 + math.pi) % TAU - math.pi) * np.maximum(r, 0.5)
        k = smooth((off - 0.20) / 0.20)
        low = np.minimum(z, 0.034 * smooth((1.47 - r) / 0.14))
        return r, low + (tall - low) * k
    ring = earthwork([(1.48, -0.03), (1.38, 0.05), (1.26, 0.28), (1.15, 0.50), (1.04, 0.56), (0.95, 0.50), (0.885, 0.27),
                      (0.84, 0.085), (0.78, 0.03), (0.70, 0.0)], 'w_pit', rng, 104, 28, 2.7, 0.085, 5, gate)
    m.add(fold(ring, 2).set(density=0.8))
    m.add(pad(0.93, 0.93, 'w_pit', rng, 0.040, 2.7, 9, 48, 0.0, 0.08, 0.012))
    ground = over(*m.parts)

    # Palisade: thorn stakes leaning out of the crest, laced with two withies.
    stakes = [thorn(1, 0.062, h, 0.85, 6, 7, flare=1.15, rng=rng) for h in (0.10, 0.22, 0.03)]
    n = 52
    for i in range(n):
        a = 360 * (i + rng.uniform(-0.3, 0.3)) / n
        if abs((a - 270 + 180) % 360 - 180) < 21:
            continue
        p, _ = ground(*polar(1.11 * sq(a), a)[:2])
        out, back = polar(1, a), 28 < a < 152
        L = rng.uniform(0.44, 0.82) * (0.62 if back else 1.0)
        d = unit(out * rng.uniform(0.30, 0.62) * (1.3 if back else 1) + rng.normal(0, 0.09, 3) + (0, 0, 1))
        m.add(stand(stakes[i % 3].copy(), p - d * 0.15, d, out, L + 0.04))
    for k, (h, a0, a1) in enumerate(((0.13, -66, 34), (0.26, -62, 32), (0.12, 146, 246), (0.25, 148, 242))):
        path = []
        for a in np.linspace(a0, a1, 17):
            p, _ = ground(*polar(1.08 * sq(a), a)[:2])
            path.append(p + polar(0.03 + h * 0.46 + 0.03 * math.sin(a * 0.9 + k * 3), a, h + 0.02 * math.sin(a * 0.23 + k)))
        m.add(cane(path, [0.020, 0.017, 0.012], rng, 'w_twig_red', 5, 34))

    # Quarters: a crescent of shed wing cases over the back of the ring.
    def roof(a, q):
        k = 1 + 0.6 * (sq(a) - 1)
        if q >= 0:
            return polar((1.13 - 0.54 * q) * k, a, 1.30 - 0.32 * q - 0.18 * q * q)
        return polar((1.13 - 0.30 * q) * k, a, 1.30 + 0.34 * q - 0.26 * q * q)
    cases = [wingcase(0.33, 0.172, mt, 0.36, 0.035, 5, 7).set(aux=x) for mt, x in (('w_elytron', 0.2), ('w_elytron_green', 0.45), ('w_elytron_red', 0.2))]
    cases = [c.mirror().fresh() if i == 1 else c for i, c in enumerate(cases)]
    dyed = [cases[0].copy().set(mat='w_elytron_paint', team=1.0), cases[1].copy().set(mat='w_elytron_paint', team=1.0)]
    for r, (q0, cnt) in enumerate(((-0.66, 19), (-0.32, 18), (-0.01, 17), (0.72, 11), (0.48, 13), (0.24, 15), (0.01, 17))):
        for i in range(cnt):
            a = 25 + 130 * (i + 0.5 + rng.uniform(-0.1, 0.1)) / cnt
            p, step = roof(a, q0), 0.05 if r > 2 else -0.05
            down, across = roof(a, q0 + step) - p, polar(1, a + 90)
            nz = np.cross(down, across)
            nz = unit(nz if nz[2] > 0 else -nz)
            paint = (r == 3 and i % 2 == 0) or (r == 0 and i % 3 == 1) or (r == 5 and i % 5 == 2)
            q = (dyed[i % 2] if paint else cases[int(rng.choice(3, p=(0.5, 0.3, 0.2)))]).copy()
            m.add(lay(q, p + nz * 0.028, unit(down) + nz * 0.12 + across * rng.normal(0, 0.06), nz, rng.uniform(0.95, 1.12)))
    aa = np.linspace(28, 152, 21)
    under = np.array([[roof(a, q) - (0, 0, 0.03) for a in aa] for q in (-0.95, -0.5, 0.0, 0.35, 0.7, 0.98)])
    m.add(sheet(under, 'leaf_dry').set(density=0.35))
    m.add(cane([roof(a, 0.98) - (0, 0, 0.045) for a in np.linspace(19, 161, 11)], [0.032, 0.040, 0.030], rng, 'w_twig', 7, 26))
    m.add(cane([roof(a, 0) + (0, 0, 0.040) for a in np.linspace(17, 163, 11)], [0.028, 0.036, 0.026], rng, 'w_twig', 7, 26))
    for a in (23, 157):
        m.add(cane([roof(a, q) + (0, 0, 0.012) for q in (1.06, 0.6, 0.2, 0.0)], [0.022, 0.026, 0.022], rng, 'w_twig', 6, 9))
        m.add(cane([roof(a, q) + (0, 0, 0.012) for q in (-0.98, -0.5, 0.0)], [0.022, 0.026, 0.022], rng, 'w_twig', 6, 9))
    foot = collar(0.045, rng, 'w_sand')
    for a in (30, 72, 108, 150):
        top = roof(a, 0.98) - (0, 0, 0.03)
        p, _ = ground(top[0], top[1])
        m.add(twig(p - (0, 0, 0.05), top + (0, 0, 0.10), 0.034, rng, wander=0.04, segs=7))
        m.add(lash(top, (0, 0, 1), 0.036, rng, 4, 0.016))
        m.add(foot.copy().move(p))
    for a in (24, 58, 90, 122, 156):
        top = roof(a, -0.85)
        p, _ = ground(*(polar(1.36, a) * sq(a))[:2])
        m.add(twig(p - (0, 0, 0.06), top + (0, 0, 0.03), 0.030, rng, wander=0.04, segs=6))

    # Trophies: shed jaws hung in pairs from the eave.
    jaw = mandible(1.0)
    for a, L in ((52, 0.40), (90, 0.50), (128, 0.42)):
        p, out, side = roof(a, 1.0) - (0, 0, 0.10), polar(1, a), polar(1, a + 90)
        for s in (1, -1):
            src = clone(jaw) if s > 0 else flipped(jaw)
            m.add(stand(src, p - side * s * 0.10 * L / 0.42 - out * 0.05, (0, 0, -1), side * 1.0, L))
        m.add(cane([p - side * 0.14, p + (0, 0, 0.09), p + side * 0.14], [0.012], rng, 'w_cord', 5, 7))

    # Gate: two great mandibles, tips almost touching.
    great = mandible(1.0, tooth=0.27, fork=0.20)
    for s in (1, -1):
        base = v3(-s * 0.47, -1.08, -0.06)
        big = clone(great) if s > 0 else flipped(great)
        stand(big, base, (s * 0.13, 0.07, 1), (1, 0, 0), 1.56)
        big[0].fresh().set(team=lambda c: smooth((c[:, 2] - 0.42) / 0.02) * smooth((0.61 - c[:, 2]) / 0.02) + smooth((c[:, 2] - 0.66) / 0.02) * smooth((0.70 - c[:, 2]) / 0.02))
        m.add(big)
        fang = big[1].co[np.argmax(big[1].co[:, 0] * s)]
        for k in range(4):                                  # instar IV: resin beads on a thread
            m.add(ball(fang - (s * 0.05, 0, 0.05 + 0.075 * k), 0.030 + 0.005 * (k == 3), 'amber', 8, 6).set(variant=32))
        m.add(tube([fang - (s * 0.05, 0, -0.03), fang - (s * 0.05, 0, 0.28)], [0.006], 'w_cord', 4, 2).set(variant=32))
        post = base + (-s * 0.17, 0.10, 0)
        m.add(twig(post - (0, 0, 0.05), post + (-s * 0.01, 0.03, 0.80), 0.062, rng, 'w_bitten', segs=9))
        m.add(binding(base + (-s * 0.105, 0.055, 0.50), (s * 0.10, 0.06, 1), (1, -s * 0.5, 0), 0.185, 0.115, rng))
        m.add(wedge(base, 0.08, rng, 9, 0.21, ground=ground))
        m.add(pennant(post + (-s * 0.01, 0.03, 0.78), 0.5, 0.15, 'silk_paint', (-s, -0.25, 0), 0.5))
    # Practice posts to worry at.
    for x, y, h, r in ((-0.36, -0.18, 0.46, 0.075), (0.34, -0.34, 0.40, 0.085), (0.12, 0.26, 0.52, 0.070)):
        p, _ = ground(x, y)
        for q in scarred(h, r, rng):
            m.add(q.move(p))
        m.add(collar(r * 0.85, rng, 'w_sand').move(p))
    spots = []
    while len(spots) < 90:
        a, r = rng.uniform(0, 360), rng.uniform(0.86, 1.42)
        if abs((a - 270 + 180) % 360 - 180) > 17:
            spots.append(polar(r * sq(a), a)[:2])
    m.add(crumbs(ground, spots, 0.028, rng, 'w_soil'))
    kinds = [stone(0.035, rng, mt, segs=7, rings=5) for mt in ('w_grit', 'w_grit', 'w_quartz')]
    for i, a in enumerate(rng.uniform(0, 360, 26)):
        p, _ = ground(*polar(rng.choice((rng.uniform(0.80, 0.95), rng.uniform(1.2, 1.44))) * sq(a), a)[:2])
        m.add(kinds[i % 3].copy().scale(rng.uniform(0.65, 1.4)).turn(rng.normal(0, 1, 3), rng.uniform(0, 360)).move(p + (0, 0, 0.01)).set(lod=1))

    # Instar III: a crest of jaws along the ridge and longer thorns by the gate.
    for i, a in enumerate((38, 64, 90, 116, 142)):
        p, out, side = roof(a, 0.0) + (0, 0, 0.03), polar(1, a), polar(1, a + 90)
        L = 0.62 if i == 2 else 0.46 if i % 2 else 0.38
        for s in (1, -1):
            src = clone(jaw) if s > 0 else flipped(jaw)
            m.add([q.set(variant=16) for q in stand(src, p - side * s * L * 0.16, (0, 0, 1) - side * s * 0.12 + out * 0.10, side, L)])
        m.add(lash(p + (0, 0, 0.0), side, 0.05, rng, 4, 0.02).set(variant=16))
    for s in (1, -1):
        for k, (x, y, L) in enumerate(((0.78, -1.16, 0.95), (0.93, -1.02, 0.80), (0.66, -1.24, 0.62))):
            p, _ = ground(s * x, y)
            d = unit(v3(s * 0.38, -0.55, 1))
            m.add(stand(stakes[k].copy(), p - d * 0.12, d, (s, -1, 0), L).scale(1).set(variant=16))
    # Instar IV: resin beads on the jaw bands, quartz at their feet, gold wax.
    for s in (1, -1):
        for k, (x, y, L) in enumerate(((0.30, -1.27, 0.34), (0.70, -1.26, 0.42), (0.52, -1.33, 0.26))):
            p, _ = ground(s * x, y)
            d = unit(v3(s * 0.25, -0.28, 1))
            m.add(crystal(p + d * L * 0.18, L, L * 0.19, rng, 'w_crystal', axis=d).set(variant=32))
    for a in np.linspace(33, 147, 10):
        m.add(ball(roof(a, 1.0) - (0, 0, 0.10), (0.034, 0.034, 0.046), 'amber', 8, 6).set(variant=32))
    return m


# ------------------------------------------------------------------ Spitter Gallery

def cutout(outline, holes, step, mat, rng, burnt=0.10, **kw):
    """Flat sheet in the XY plane with holes in it, meshed to fit. Texture lies
    flat; `team` runs up to 1 at the rim of every hole."""
    from mathutils.geometry import delaunay_2d_cdt
    loops = [np.asarray(outline, float)] + [np.asarray(h, float) for h in holes]

    def inside(p, poly):
        a, b = poly, np.roll(poly, -1, 0)
        up = (a[:, 1] > p[1]) != (b[:, 1] > p[1])
        with np.errstate(divide='ignore', invalid='ignore'):
            x = a[:, 0] + (p[1] - a[:, 1]) / (b[:, 1] - a[:, 1]) * (b[:, 0] - a[:, 0])
        return bool((up & (p[0] < x)).sum() % 2)
    pts, edges = [], []
    for q in loops:
        n = len(pts)
        pts += [tuple(c) for c in q]
        edges += [(n + i, n + (i + 1) % len(q)) for i in range(len(q))]
    lo, hi = loops[0].min(0), loops[0].max(0)
    hard = np.concatenate(loops)
    for x in np.arange(lo[0], hi[0], step):
        for y in np.arange(lo[1], hi[1], step * 0.87):
            c = np.array([x, y]) + rng.uniform(-0.2, 0.2, 2) * step
            if inside(c, loops[0]) and not any(inside(c, h) for h in loops[1:]) and np.linalg.norm(hard - c, axis=1).min() > step * 0.45:
                pts.append(tuple(c))
    v, _, f, *_ = delaunay_2d_cdt(pts, edges, [], 0, 1e-5)
    v = np.array([(c[0], c[1]) for c in v])
    keep = [t for t in f if inside(v[list(t)].mean(0), loops[0]) and not any(inside(v[list(t)].mean(0), h) for h in loops[1:])]
    keep = [t if np.cross(v[t[1]] - v[t[0]], v[t[2]] - v[t[0]]) > 0 else t[::-1] for t in keep]
    d = np.min([np.linalg.norm(v[:, None] - h[None], axis=2).min(1) for h in loops[1:]], 0) if holes else np.ones(len(v))
    p = Part(np.concatenate([v, np.zeros((len(v), 1))], 1), keep, [v[list(t)] for t in keep], mat, **kw)
    p.team[:] = np.clip(1 - d / burnt, 0, 1)
    return p


def cup(r, h, fill=None, level=0.78, segs=20):
    """Acorn cup standing open side up, with something in it."""
    prof = [(0, 0), (0.42, 0.03), (0.78, 0.22), (0.98, 0.58), (1.04, 0.90), (0.99, 1.0), (0.90, 0.97), (0.84, 0.70), (0.64, 0.34), (0.32, 0.18), (0, 0.15)]
    a = np.linspace(0, TAU, segs, endpoint=False)
    g = np.array([np.stack([r * k * np.cos(a), r * k * np.sin(a), np.full(segs, h * z)], 1) for k, z in prof])
    p = loft(g, 'w_cupule')
    p.aux[:] = (np.arange(len(p.co)) > 1 + 5 * segs - 1).astype(float)
    p.co[:, 2] += 0.02 * h * np.sin(np.arctan2(p.co[:, 1], p.co[:, 0]) * 3)
    out = [p]
    if fill:
        k = 0.865 * r
        out.append(loft(np.array([np.stack([k * q * np.cos(a), k * q * np.sin(a), np.full(segs, h * level + z)], 1) for q, z in ((1.0, 0.0), (0.93, -0.012 * h), (0.5, -0.016 * h), (0, -0.016 * h))]), fill))
    return out


def blob(c, r, rng, n=11, rough=0.25):
    a = np.linspace(0, TAU, n, endpoint=False)
    k = 1 + rough * np.sin(a * 2 + rng.uniform(0, 6)) * rng.uniform(0.3, 1) + rng.normal(0, rough * 0.3, n)
    return np.stack([c[0] + np.cos(a) * r * k, c[1] + np.sin(a) * r * k], 1)


def bullseye(r, rng, thick=0.10, hits=6, mat='w_rings'):
    """Slice of a twig standing on edge, face towards +Z before it is placed:
    growth rings make the target, acid has pitted it."""
    segs, rings = 36, 11
    a = np.linspace(0, TAU, segs, endpoint=False)
    edge = 1 + 0.05 * fbm(np.stack([np.cos(a), np.sin(a), 0 * a], 1), 2.4, 3, int(rng.integers(99)))
    rho = np.linspace(0, 1, rings + 1)[1:]
    co = np.concatenate([np.zeros((1, 3))] + [np.stack([r * q * edge * np.cos(a), r * q * edge * np.sin(a), 0 * a], 1) for q in rho])
    pit = np.zeros(len(co))
    for i in range(hits):
        c = polar(r * rng.uniform(0.0, 0.62), rng.uniform(0, 360))
        w = r * rng.uniform(0.13, 0.24)
        d = np.linalg.norm(co - c, axis=1) / w
        pit = np.maximum(pit, np.exp(-d ** 2 * 1.3))
        run = np.exp(-((co[:, 0] - c[0]) / (w * 0.42)) ** 2) * smooth((c[1] - co[:, 1]) / (w * 0.6)) * smooth((co[:, 1] - c[1] + w * 3.4) / (w * 1.5))
        pit = np.maximum(pit, run * 0.62)                   # it dribbles down
    co[:, 2] = -pit * thick * 0.55 + 0.004 * fbm(co, 14, 2, 5)
    at = lambda i, j: 1 + i * segs + j % segs
    faces = [(0, at(0, j), at(0, j + 1)) for j in range(segs)]
    faces += [(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)) for i in range(rings - 1) for j in range(segs)]
    face = Part(co, faces, [co[list(f), :2] for f in faces], mat)
    face.team[:] = pit
    bark = loft(np.array([np.stack([r * edge * k * np.cos(a), r * edge * k * np.sin(a), np.full(segs, z)], 1)
                          for k, z in ((0.0, -thick), (0.96, -thick), (1.05, -thick * 0.8), (1.07, -thick * 0.4), (1.05, -0.01), (0.99, 0.012))]), 'w_bitten')
    bark.team[:] = rng.random()
    bark.team[0] += 3
    return [face, bark]


def walnut(ry, rx, h, thick=0.07, rings=66, outer=58, inner=18):
    """Half a walnut lying open side down, long axis along Y, pointed at -Y."""
    t = np.sin(np.linspace(-math.pi / 2, math.pi / 2, rings))
    prof = lambda u: np.where(u < 0, np.clip(1 - np.abs(u) ** 1.75, 0, 1) ** 0.62, np.clip(1 - np.abs(u) ** 2.3, 0, 1) ** 0.5)
    g = []
    for u in t:
        k, k2 = prof(u), prof(np.clip(u * 1.075, -1, 1))
        a = np.linspace(0, math.pi, outer)
        o = np.stack([rx * k * np.cos(a), np.full(outer, ry * u), h * k * np.sin(a) ** 0.92], 1)
        b = np.linspace(math.pi, 0, inner)
        q = np.stack([(rx - thick) * k2 * np.cos(b), np.full(inner, ry * u * 0.93), (h - thick) * k2 * np.sin(b)], 1)
        g.append(np.concatenate([o, q]))
    g[0][:], g[-1][:] = g[0].mean(0), g[-1].mean(0)
    p = loft(np.array(g), 'w_walnut')
    # Broad swellings between narrow branching furrows that run tip to tip.
    c = p.co
    lon = np.arctan2(c[:, 2] / h, c[:, 0] / rx)             # 0 and pi at the seam
    q = np.stack([lon * 1.0, c[:, 1] * 0.55, 0 * lon], 1)
    n1 = np.abs(fbm(q + 0.10 * fbm(q, 2.2, 2, 21)[:, None], 2.7, 2, 4))
    n2 = np.abs(fbm(q, 6.5, 2, 9))
    deep = np.clip(1 - n1 * 5.0, 0, 1) ** 1.3
    fine = np.clip(1 - n2 * 4.5, 0, 1) ** 1.5
    skin = np.linalg.norm(c / (rx, ry, h), axis=1)
    out = (np.arange(len(c)) == len(c) - 1) | (np.arange(len(c)) == 0)
    row = (np.arange(len(c)) - 1) % (outer + inner)
    out = np.where(out, 0.3, np.where(row < outer, 1.0, 0.0))
    seam = np.exp(-(lon / 0.16) ** 2) + np.exp(-((math.pi - lon) / 0.16) ** 2)
    keel = np.exp(-((lon - math.pi / 2) / 0.10) ** 2)
    n = unit(c / (np.array([rx, ry, h]) ** 2))
    d = 0.050 * np.clip(n1 * 2.6, 0, 1) ** 0.6 + 0.018 * np.clip(n2 * 3, 0, 1) - 0.035 + 0.045 * seam + 0.012 * keel
    p.co = c + n * (d * out)[:, None]
    p.aux[:] = np.clip(np.maximum(deep, fine * 0.55) * (1 - seam * 0.6), 0, 1) * out
    return p


@asset('spitter_gallery', 'buildings')
def spitter_gallery():
    rng = np.random.default_rng(23)
    m = Model('spitter_gallery', tris=(27000, 5000, 1500), ground=True)
    m.point('door', (0.80, -1.30, 0.05))

    def lie(x, y):
        berm = np.exp(-((y - 1.08 - 0.06 * np.sin(x * 5)) / 0.17) ** 2) * smooth((x - 0.02) / 0.35) * smooth((1.46 - x) / 0.25) * 0.42
        kerb = 0.05 * (np.exp(-((x - 0.20) / 0.09) ** 2) + np.exp(-((x - 1.40) / 0.08) ** 2)) * smooth((1.3 - np.abs(y)) / 0.2)
        return 0.045 + berm + kerb + 0.05 * smooth((-x - 0.2) / 0.5)
    base = pad(1.47, 1.47, 'w_lane', rng, lie, 5, 22, 88, 0.035, 0.13, 0.035)
    m.add(base)
    ground = over(base)

    # The shelter: half a walnut, propped open towards the lane.
    shell = walnut(1.24, 0.76, 0.84).set(density=0.8)
    band = lambda y, a, b: smooth((y - a) / 0.025) * smooth((b - y) / 0.025)
    shell.set(team=lambda c: band(c[:, 1], -0.60, -0.38) + band(c[:, 1], -0.31, -0.25) + band(c[:, 1], 0.50, 0.66))
    tilt = lambda q: q.turn((0, 1, 0), -21, (-0.76, 0, 0)).turn((0, 0, 1), -5).move(-0.67, 0.08, 0.05)
    m.add(tilt(shell))
    prof = lambda u: (1 - abs(u) ** (1.75 if u < 0 else 2.3)) ** (0.62 if u < 0 else 0.5)
    for y, r in ((-0.72, 0.060), (-0.06, 0.068), (0.64, 0.060)):
        top = tilt(Part([(0.72 * prof(y / 1.24), y, 0.02)], [], [], 'w_twig')).co[0]
        p, _ = ground(top[0] + 0.08, top[1])
        m.add(twig(p - (0, 0, 0.06), top + (0, 0, 0.03), r, rng, 'w_bitten', 0.05, segs=8))
        m.add(lash(p + (top - p) * 0.80, top - p, r * 1.02, rng, 4, 0.018))
        m.add(collar(r, rng).move(p))

    # Targets in front of an earth butt: slices of twig and a stretched leaf.
    def easel(at, face, r, lean):
        """Two crossed sticks and a prop behind a target."""
        side = unit(np.cross((0, 0, 1), face))
        back = -unit(v3(face[0], face[1], 0))
        out = []
        for s in (1, -1):
            p, _ = ground(*(at + side * s * r * 0.72 + back * 0.06)[:2])
            out.append(twig(p - (0, 0, 0.05), at + side * s * r * 0.25 + back * 0.09 + (0, 0, r * 1.02), 0.026, rng, segs=6))
        p, _ = ground(*(at + back * lean)[:2])
        out.append(twig(p - (0, 0, 0.04), at + back * 0.08 + (0, 0, r * 0.5), 0.026, rng, segs=6))
        return out
    for x, y, r, z, az, el in ((0.54, 0.80, 0.36, 0.42, -92, 22), (1.20, 0.40, 0.23, 0.28, -105, 26)):
        face = polar(math.cos(math.radians(el)), az, math.sin(math.radians(el)))
        g0, _ = ground(x, y)
        at = g0 + (0, 0, z)
        m.add([stand(q, at, face, (1, 0, 0)) for q in bullseye(r, rng, 0.10, 6 if r > 0.3 else 4)])
        m.add(easel(at - face * 0.10, face, r, 0.30))
    # The leaf: a hoop, thongs, burnt holes.
    face = polar(math.cos(math.radians(16)), -84, math.sin(math.radians(16)))
    at = v3(1.05, 1.12, 0.88)
    lt, lw = props.leaf_outline('beech', 18)
    half = np.stack([lw * 1.10, lt - 0.5], 1)
    leaf_ = cutout(np.concatenate([half, (half * (-1, 1))[::-1][1:-1]]) * 0.95,
                   [blob(c, r, rng) for c, r in (((0.03, 0.06), 0.060), ((-0.12, -0.11), 0.040), ((0.10, -0.17), 0.030), ((-0.07, 0.19), 0.026))], 0.055, 'w_leaf_burnt', rng, 0.075)
    leaf_.co[:, 2] = 0.05 * np.cos(leaf_.co[:, 0] * 6) + 0.018 * fbm(leaf_.co, 6, 2, 3)
    m.add(stand(leaf_, at, face, (1, 0, 0)))
    side = unit(np.cross((0, 0, 1), face))
    up = np.cross(face, side)
    hoop = [at + side * 0.40 * math.cos(a) + up * 0.52 * math.sin(a) - face * 0.02 for a in np.linspace(-1.45, TAU - 1.65, 17)]
    m.add(cane(hoop, [0.020, 0.024, 0.016], rng, 'w_twig_red', 6, 30))
    for a in (20, 62, 118, 160, 205, 250, 290, 335):
        c, d = math.cos(math.radians(a)), math.sin(math.radians(a))
        m.add(tube([at + side * 0.41 * c + up * 0.53 * d, at + side * 0.25 * c + up * 0.40 * d + face * 0.01], [0.007], 'w_cord', 4, 2, close=False).set(lod=0))
    for s in (1, -1):
        p, _ = ground(*(at + side * s * 0.30)[:2])
        m.add(twig(p - (0, 0, 0.08), at + side * s * 0.36 + (0, 0, 0.42), 0.030, rng, segs=6))
        m.add(lash(at + side * s * 0.365 + (0, 0, 0.20), (0, 0, 1), 0.033, rng, 3, 0.016))

    # Firing line: a rail on forked sticks, cups of acid to drink from.
    a, b = v3(0.26, -1.00, 0.36), v3(1.36, -1.04, 0.38)
    m.add(twig(a - (0.10, 0, 0), b + (0.08, 0, 0), 0.034, rng, wander=0.05))
    for q, lean in ((a, -0.03), (b, 0.03)):
        p, _ = ground(q[0], q[1])
        m.add(twig(p - (0, 0, 0.06), q + (lean, 0.0, 0.42), 0.042, rng, 'w_bitten', 0.06))
        m.add(binding(q, (0, 0, 1), (0, 1, 0), 0.060, 0.062, rng, 3, 0.011))
        m.add(collar(0.042, rng).move(p))
        m.add(pennant(q + (lean, 0, 0.40), 0.56, 0.18, 'silk_paint', (0.12 if lean > 0 else -0.6, 0.9, 0), 0.45))
    bowl = cup(0.17, 0.19, 'w_acid')
    for i, (x, y, k) in enumerate(((0.20, -0.62, 1.0), (0.12, 0.36, 0.86), (0.52, -1.24, 0.80), (-0.02, -1.02, 1.12))):
        p, _ = ground(x, y)
        m.add([q.copy().scale(k).turn((0, 0, 1), i * 77).turn(rng.normal(0, 1, 3) * (1, 1, 0), 5).move(p - (0, 0, 0.02)) for q in bowl])
    for x, y, r in ((0.52, 0.50, 0.05), (0.62, 0.44, 0.032), (1.02, 0.24, 0.045), (1.12, 0.16, 0.026), (0.40, 0.36, 0.028), (0.84, 0.62, 0.035)):
        p, _ = ground(x, y)
        m.add(ball(p + (0, 0, r * 0.25), (r, r * 0.9, r * 0.5), 'w_acid', 10, 5).set(lod=1))
    # Floor litter and the stones that hold the lane.
    kinds = [stone(0.05, rng, mt, segs=8, rings=5) for mt in ('w_grit', 'w_quartz', 'w_grit')]
    for i in range(24):
        y = -1.2 + 2.0 * (i // 2) / 11 + rng.uniform(-0.05, 0.05)
        x = (0.24 if i % 2 else 1.40) + rng.uniform(-0.03, 0.03)
        if i % 2 and -0.85 < y < 0.55 and rng.random() < 0.35:
            continue
        p, _ = ground(x, y)
        m.add(kinds[i % 3].copy().scale(rng.uniform(0.6, 1.35)).turn(rng.normal(0, 1, 3), rng.uniform(0, 360)).move(p + (0, 0, 0.012)).set(lod=1))
    m.add(crumbs(ground, [(rng.uniform(-1.4, 0.2), rng.uniform(-1.42, 1.3)) for _ in range(50)], 0.026, rng, 'w_soil'))
    m.add(crumbs(ground, [(rng.uniform(0.3, 1.35), rng.uniform(-1.4, 0.9)) for _ in range(26)], 0.022, rng, 'w_sand'))
    for x, y, az, L, kind, mt in ((-0.28, -1.22, 20, 0.52, 'birch', 'leaf_dry'), (-1.12, -1.12, 130, 0.42, 'oak', 'leaf_rust'), (-0.05, 1.22, 200, 0.55, 'oak', 'leaf_dry')):
        p, _ = ground(x, y)
        d = polar(1, az)
        m.add(props.blade([p + (0, 0, 0.02), p + d * L * 0.5 + (0, 0, 0.07), p + d * L + (0, 0, 0.03)], L, mt, kind, 0.35, 3, ripple=0.3, rng=rng, sway=False).set(lod=1))
    return m


# ------------------------------------------------------------------ Beetle Run

def cone_scale(L=0.40, W=0.19, mat='w_cone', across=6, along=9, **kw):
    """Pine cone scale rooted at the origin, swollen head towards +X."""
    ts = [0, 0.25, 0.5, 0.70, 0.80, 0.90, 1.0]
    ws = [0.30, 0.46, 0.84, 1.0, 0.90, 0.58, 0.12]

    def width(t):
        w = W * float(curve(ts, ws, t))
        return w, w

    def height(t, s):
        head = float(smooth((t - 0.42) / 0.20)) * (1 - 0.75 * float(smooth((t - 0.78) / 0.22)))
        z = 0.11 * L * head * (1 - 0.62 * np.abs(s) ** 1.5) + 0.02 * L
        z = z + 0.065 * L * math.exp(-((t - 0.775) / 0.050) ** 2) * (1 - np.abs(s) ** 1.5)
        return z + 0.075 * L * math.exp(-((t - 0.80) / 0.045) ** 2) * np.exp(-(s / 0.17) ** 2)
    return plate(L, width, height, mat, 0.085 * L, across, along, ease=0.3, **kw)


def horn(L=1.0, r=0.085, mat='w_jaw', fork=True, segs=9):
    """Head horn of a rhinoceros beetle, rising from the origin and sweeping
    towards +X, forked at the tip."""
    c = np.array([(-0.02, 0, -0.06), (0.0, 0, 0.12), (0.05, 0, 0.36), (0.17, 0, 0.60), (0.36, 0, 0.78), (0.56, 0, 0.84)]) * L
    q = tube(c, np.array([1.25, 1.1, 0.80, 0.66, 0.60, 0.50]) * r * L, mat, segs, 20, flat=0.82)
    out = [q]
    if fork:
        for s in (1, -1):
            out.append(spike(c[-1] - (0.03 * L, 0, 0), c[-1] + np.array([0.15, s * 0.16, 0.05]) * L, r * L * 0.46, mat, 7, np.array([0.03, s * 0.02, -0.01]) * L, 6, power=0.7))
    out.append(spike(c[3] + (0, 0, 0.0), c[3] + np.array([0.20, 0, -0.10]) * L, r * L * 0.34, mat, 6, rings=5, power=0.8))
    return out


def straws(ground, spots, rng, L=0.36, r=0.008, kinds=4, up=0.02, lod=0, variant=0):
    """Loose stalks lying where they fell."""
    base = []
    for k in range(kinds):
        q = tube([(-L / 2, 0, 0), (0, rng.normal(0, 0.03), rng.uniform(0, 0.02)), (L / 2, 0, 0)], [r, r * 1.1, r * 0.8], 'w_straw', 3, 4, close=False)
        q.team[:] = rng.random()
        base.append(q)
    out = []
    for i, (x, y) in enumerate(spots):
        p, n = ground(x, y)
        d = polar(1, rng.uniform(0, 360)) + (0, 0, rng.normal(0, 0.10))
        out.append(lay(base[i % kinds].copy(), p + n * (r + rng.uniform(0, up)), d, n, rng.uniform(0.6, 1.25)).set(lod=lod, variant=variant))
    return out


def sheaf(L, r, rng, stalks=26):
    """Bundle of dry grass tied round the middle, lying along X."""
    t = np.linspace(0, 1, 9)
    rad = r * (1.12 - 0.42 * np.exp(-((t - 0.5) / 0.16) ** 2))
    a = np.linspace(0, TAU, 14, endpoint=False)
    k = 1 + 0.07 * np.sin(a * 5) + 0.05 * np.cos(a * 9)
    g = np.array([np.stack([np.full(14, (u - 0.5) * L * 0.9), np.cos(a) * q * k, np.sin(a) * q * k * 0.9], 1) for u, q in zip(t, rad)])
    g = np.concatenate([g[:1].mean(1, keepdims=True).repeat(14, 1), g, g[-1:].mean(1, keepdims=True).repeat(14, 1)])
    core = loft(g, 'w_straw')
    out = [core]
    kinds = []
    for i in range(3):
        q = tube([(-L * 0.55, 0, 0), (0, 0, 0), (L * 0.55, 0, 0)], [r * 0.085, r * 0.095, r * 0.06], 'w_straw', 3, 3, close=False)
        q.team[:] = rng.random()
        kinds.append(q)
    for i in range(stalks):
        b, e = rng.uniform(0, TAU), rng.uniform(0.8, 1.35)
        q = kinds[i % 3].copy()
        x = q.co[:, 0] / (L * 0.55)
        w = r * (0.74 + 0.42 * np.abs(x) * e)
        q.co[:, 1] += math.cos(b) * w
        q.co[:, 2] += math.sin(b) * w * 0.9
        q.co[:, 0] += rng.normal(0, L * 0.05)
        out.append(q.set(lod=1))
    for s in (-0.035, 0.035):
        out.append(lash((s * L, 0, 0), (1, 0, 0), r * 0.80, rng, 2, 0.022, 12))
    return out


@asset('beetle_run', 'buildings')
def beetle_run():
    rng = np.random.default_rng(37)
    m = Model('beetle_run', tris=(29000, 5000, 1500), ground=True)
    m.point('door', (0.25, -1.30, 0.05))
    base = pad(1.47, 1.47, 'w_litter', rng, lambda x, y: 0.045 + 0.03 * smooth((y + 0.2) / 0.4), 5, 18, 80, 0.035, 0.13, 0.03)
    m.add(base)
    ground = over(base)

    # Bow roof: open at the front, sweeping down to the ground behind.
    prof = np.array([(-0.16, 0.90), (0.10, 1.20), (0.44, 1.41), (0.80, 1.36), (1.10, 1.05), (1.30, 0.55), (1.37, 0.0)])
    arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    end = arc[-1]

    def roof(x, a):
        y, z = curve(arc, prof, np.clip(a, 0, end))
        if a < 0:
            y, z = y + a * 0.70, z + a * 0.71
        sag = 1.07 - 0.11 * (x / 1.3) ** 2
        return v3(x, y + 0.02 * math.sin(x * 2.3), z * sag)

    def facing(x, a):
        d = unit(roof(x, a + 0.04) - roof(x, a - 0.04))
        return d, unit(np.cross((1, 0, 0), d))
    top = 0.86                                              # arc length at the ridge
    kinds = [cone_scale(0.44, 0.195, mt) for mt in ('w_cone', 'w_cone_dark', 'w_cone', 'w_cone_dark')]
    for i, q in enumerate(kinds):
        q.team[:] = i * 0.31
    dyed = cone_scale(0.44, 0.195, 'w_cone_paint').set(team=0.8)
    rows = [(a, 1) for a in np.arange(end - 0.06, top + 0.02, -0.215)] + [(a, -1) for a in np.arange(-0.05, top - 0.02, 0.200)]
    for r, (tip, way) in enumerate(rows):
        n = 8 + r % 2
        for i in range(n):
            x = -1.31 + 2.62 * (i + 0.5) / n + rng.normal(0, 0.025)
            a, k = tip + rng.normal(0, 0.018), rng.uniform(0.92, 1.12)
            d, nz = facing(x, np.clip(a - way * 0.08, 0.02, end - 0.02))
            paint = way < 0 and ((tip < 0 and i % 2 == 0) or (0.3 < tip < 0.4 and i % 3 == 1)) or (way > 0 and r == 2 and i % 3 == 0)
            q = (dyed if paint else kinds[int(rng.integers(4))]).copy().turn((1, 0, 0), rng.normal(0, 5))
            m.add(lay(q, roof(x, a) - d * way * 0.42 * k + nz * 0.01, d * way + nz * 0.13 + v3(rng.normal(0, 0.09), 0, 0), nz, k))
    xs = np.linspace(-1.30, 1.30, 9)
    under = np.array([[roof(x, a) - facing(x, min(a, end - 0.05))[1] * 0.035 for x in xs[::-1]] for a in np.linspace(0.0, end - 0.02, 12)])
    m.add(sheet(under, 'leaf_dry').set(density=0.35))
    for x in (-1.30, -0.44, 0.44, 1.30):                    # bent withies
        m.add(cane([roof(x, a) - facing(x, min(a, end - 0.05))[1] * 0.075 for a in (0.02, 0.35, 0.7, 1.05, 1.4, 1.75, end)], [0.040, 0.046, 0.044, 0.036], rng, 'w_twig', 7, 20))
        p, _ = ground(x, -0.14)
        head = roof(x, 0.0) - (0, 0, 0.07)
        m.add(twig(p - (0, 0, 0.06), head + (0, 0, 0.09), 0.052, rng, 'w_twig', 0.035, segs=9))
        m.add(lash(head, (0, 0, 1), 0.054, rng, 5, 0.017))
        m.add(collar(0.052, rng, 'w_soil').move(p))
    for x in (-0.87, 0.0, 0.87):                            # rounded lintels
        pts = [(x - 0.40, -0.15, 0.52), (x - 0.32, -0.17, 0.72), (x, -0.18, 0.84), (x + 0.32, -0.17, 0.72), (x + 0.40, -0.15, 0.52)]
        m.add(cane(pts, [0.026, 0.024, 0.028], rng, 'w_twig_red', 6, 14))
    for a in (0.0, top):
        m.add(cane([roof(x, a) + facing(x, max(a, 0.02))[1] * (0.055 if a else -0.05) for x in np.linspace(-1.42, 1.42, 7)], [0.034, 0.042, 0.032], rng, 'w_twig', 7, 24))
    cap = [roof(x, top - 0.02) + (0, 0, 0.115) for x in np.linspace(-1.40, 1.40, 9)]
    m.add(bark_strip(cap, 0.42, rng, 'w_bark', 0.75, 7, 34).set(density=0.55))
    for x, a in ((-1.0, top + 0.42), (-0.7, top + 0.60), (-0.86, top + 0.25), (0.35, top + 0.70), (0.55, top + 0.50), (1.12, 0.50), (0.98, 0.62), (-0.25, top + 0.05), (-0.12, top + 0.16)):
        p, (d, nz) = roof(x, a), facing(x, a)
        m.add(moss(p + nz * 0.075, rng.uniform(0.09, 0.15), rng, nz))
    for x in (-1.1, -0.55, 0.0, 0.55, 1.1):                 # thorns pin the ridge
        for s in (1, -1):
            q = thorn(0.34, 0.032, 0.05, 0.9, 5, 6, flare=1.0, rng=rng).set(lod=1)
            p, (d, nz) = roof(x, top), facing(x, top)
            m.add(stand(q, p + nz * 0.0 - d * s * 0.11, nz + d * s * 0.95 + v3(0.12 * s, 0, 0), d * s))
    for s in (1, -1):                                       # wattle ends
        for i, a in enumerate(np.linspace(0.42, end - 0.28, 8)):
            h = roof(s * 1.29, a)
            p, _ = ground(h[0], h[1])
            m.add(twig(p - (0, 0, 0.05), h - facing(h[0], a)[1] * 0.05, 0.026, rng, segs=6, wander=0.03))
        for z in (0.18, 0.42, 0.68, 0.94):
            y1 = float(np.interp(-z, -prof[3:, 1], prof[3:, 0]))
            pts = [(s * (1.29 + 0.035 * (-1) ** i), y, z + 0.02 * math.sin(i)) for i, y in enumerate(np.linspace(0.08, y1 - 0.05, 9))]
            m.add(cane(pts, [0.020, 0.018, 0.016], rng, 'w_twig_red', 5, 18).set(lod=1))
    for x in (-0.44, 0.44):                                 # stalls
        for z in (0.20, 0.40):
            m.add(twig((x, -0.14, z), (x, 1.10, z + 0.03), 0.026, rng, segs=6, wander=0.04).set(lod=1))
    for s in (1, -1):
        p = roof(s * 1.36, top) + (0, 0, 0.02)
        m.add(twig(p - (0, 0, 0.16), p + (s * 0.04, 0, 0.52), 0.028, rng, segs=6))
        m.add(pennant(p + (s * 0.04, 0, 0.50), 0.62, 0.20, 'silk_paint', (-s, -0.35, 0), 0.40))

    # Yard: a rail on forked posts, a split pod for water, sheaves, straw.
    posts = [(-1.36, -0.40), (-1.38, -0.92), (-1.22, -1.36), (-0.62, -1.38), None, (0.86, -1.38), (1.34, -1.26), (1.38, -0.72)]
    prev = None
    for q in posts:
        if q is None:
            prev = None
            continue
        p, _ = ground(*q)
        m.add(twig(p - (0, 0, 0.06), p + (0, 0, 0.44), 0.040, rng, 'w_bitten', 0.05))
        m.add(collar(0.040, rng, 'w_soil').move(p))
        if prev is not None:
            u = unit(p - prev)
            for z in (0.19, 0.35):
                m.add(twig(prev - u * 0.08 + (0, 0, z + rng.normal(0, 0.012)), p + u * 0.08 + (0, 0, z + rng.normal(0, 0.012)), 0.027, rng, 'w_twig', 0.05, segs=7))
            m.add(lash(p + (0, 0, 0.35), (0, 0, 1), 0.044, rng, 3, 0.016).set(lod=1))
        prev = p
    pod = [(0, 0.0), (0.10, 0.62), (0.25, 0.92), (0.5, 1.0), (0.75, 0.92), (0.9, 0.62), (1.0, 0.0)]
    t = np.linspace(0, 1, 15)
    w = curve([q[0] for q in pod], [q[1] for q in pod], t) * 0.13
    a1, a2 = np.linspace(math.pi, TAU, 9), np.linspace(TAU, math.pi, 7)
    g = [np.concatenate([np.stack([np.full(9, (u - 0.5) * 0.86), np.cos(a1) * k, 0.17 + np.sin(a1) * k * 1.1], 1),
                         np.stack([np.full(7, (u - 0.5) * 0.80), np.cos(a2) * k * 0.86, 0.17 + np.sin(a2) * k * 0.90], 1)]) for u, k in zip(t, w)]
    trough = loft(np.array(g), 'husk')
    water = loft(np.array([np.stack([np.full(5, (u - 0.5) * 0.78), np.linspace(k, -k, 5) * 0.84, np.full(5, 0.145)], 1) for u, k in zip(t, w)]), 'w_dew', closed=False)
    m.add([q.turn((0, 0, 1), 82).move(1.04, -0.52, 0.04) for q in (trough, water)])
    s1 = sheaf(0.62, 0.115, rng)
    m.add([q.copy().turn((0, 0, 1), 14).move(-0.92, -0.52, 0.15) for q in s1])
    m.add([q.copy().turn((1, 0, 0), 70).turn((0, 0, 1), -24).move(-0.90, -0.76, 0.14) for q in s1])
    m.add([q.copy().turn((1, 0, 0), 150).turn((0, 0, 1), 4).move(-0.93, -0.61, 0.33) for q in s1])
    spots = [(rng.uniform(-1.25, 1.25), rng.uniform(-0.55, 0.75)) for _ in range(120)] + [(rng.normal(0, 0.7), rng.uniform(-1.3, -0.5)) for _ in range(50)]
    m.add(straws(ground, [q for q in spots if abs(q[0]) < 1.36], rng))
    m.add(crumbs(ground, [(rng.uniform(-1.4, 1.4), rng.uniform(-1.42, -0.6)) for _ in range(36)], 0.028, rng, 'w_soil'))

    # Instar III: horns of old champions on the ridge and over the stalls.
    great = horn(1.0)
    for x, L, v in ((0.0, 0.92, 16), (-0.86, 0.60, 16), (0.86, 0.60, 16)):
        p, (d, nz) = roof(x, top - 0.10), facing(x, top - 0.10)
        m.add([q.set(variant=v) for q in stand(clone(great), p + nz * 0.02, v3(0, -0.12, 1), (0, -1, 0), L)])
        m.add(binding(p + (0, 0, 0.07), (0, 0, 1), (1, 0, 0), 0.10 * L / 0.8, 0.10 * L / 0.8, rng, 3, 0.012).set(variant=v))
    # Instar IV: gold wax on the ridge, amber lamps between the stalls.
    for x in np.linspace(-1.22, 1.22, 13):
        p = roof(x, top) + (0, 0, 0.075)
        m.add(ball(p, (0.055, 0.045, 0.040), 'wax', 7, 5).set(variant=32))
    for x in (-1.30, -0.44, 0.44, 1.30):
        p = roof(x, 0.0) - (0, 0.13, 0.19)
        m.add(ball(p, (0.045, 0.045, 0.060), 'amber', 10, 7).set(variant=32))
        m.add(tube([p + (0, 0, 0.05), p + (0, 0.06, 0.16)], [0.008], 'w_cord', 4, 2, close=False).set(variant=32))
    return m


# ------------------------------------------------------------------ Siege Hollow

def stump(rng):
    """A hollow stump snapped off crooked and rotted through at the front:
    furrowed bark outside, rot inside. Returns the two skins and rim(angle)."""
    n, no, ni = 176, 17, 12
    deg = np.linspace(96, 96 - 360, n + 1)                  # clockwise, seam at the back
    th = np.radians(deg)
    c, s = np.cos(th), np.sin(th)
    loop = np.stack([c, s, 0 * c], 1)
    loop[-1] = loop[0]
    c, s = loop[:, 0], loop[:, 1]
    near = lambda a: (deg - a + 180) % 360 - 180
    A = np.array([-90, -52, -22, 14, 48, 84, 118, 150, 182, 208, 232, 270])
    Z = np.array([1.0, 1.05, 1.48, 1.02, 1.30, 1.86, 2.02, 1.42, 1.10, 1.36, 1.22, 1.0])
    d90 = (deg + 90) % 360 - 90
    H = curve(A, Z, d90) + 0.10 * fbm(loop, 6, 3, 7)
    for a, h, w in ((-26, 0.34, 3.2), (-12, 0.16, 2.6), (88, 0.30, 3.4), (117, 0.42, 4.0), (128, 0.24, 2.6), (60, 0.22, 3.0), (197, 0.26, 3.0), (212, 0.36, 3.2), (150, 0.18, 2.4)):
        H = H + h * np.clip(1 - np.abs(near(a)) / w / 1.6, 0, 1) ** 1.2
    dist = np.abs(near(-88)) * math.pi / 180 * 1.15 + 0.05 * fbm(loop, 7, 2, 21)
    H = 0.10 + (H - 0.10) * smooth((dist - 0.60) / 0.15)
    H[-1] = H[0]
    R0 = 1.09 * (1 + 0.085 * fbm(loop, 1.3, 2, 5) + 0.03 * np.cos(th * 5 + 1))
    R0[-1] = R0[0]
    roots = np.zeros_like(th)
    for a, k in ((-152, 1.0), (-36, 1.0), (16, 0.7), (76, 0.8), (142, 1.0), (-122, 0.6), (-58, 0.5)):
        roots = np.maximum(roots, k * np.exp(-(near(a) / 13) ** 2))
    out, inn = np.zeros((n + 1, no + 5, 3)), np.zeros((n + 1, ni, 3))

    def bark(i, z, t):
        zz = np.maximum(z, 0)
        r = R0[i] * (1 + 0.09 * np.exp(-zz / 0.22) - 0.03 * zz) + roots[i] * 0.24 * np.exp(-(zz / 0.38) ** 1.3)
        rid = fbm(np.stack([0 * z + c[i], 0 * z + s[i], z * 0.22], 1), 5.2, 2, 11)
        return np.minimum(r + (0.085 * np.clip(np.abs(rid) * 3.2, 0, 1) ** 0.7 - 0.055) * (1 - 0.5 * t ** 6), 1.45)
    for i in range(n + 1):
        t = np.linspace(0, 1, no)
        z = -0.06 + (H[i] + 0.06) * t
        r = bark(i, z, t)
        w = 0.17 + 0.06 * float(fbm(loop[i:i + 1], 3, 2, 9)[0])
        re, dip = r[-1], 0.05 * float(fbm(loop[i:i + 1], 14, 2, 19)[0])
        row = list(zip(r, z)) + [(re - w * 0.25, H[i] + 0.02 + dip), (re - w * 0.55, H[i] - 0.03 + dip * 2), (re - w * 0.85, H[i] - 0.02 - dip), (re - w * 1.0, H[i] - 0.10), (re - w * 1.02, H[i] - 0.18)]
        out[i] = [(a * c[i], a * s[i], b) for a, b in row]
        zi = np.linspace(H[i] - 0.09, 0.0, ni)
        ri = np.minimum(bark(i, zi, 0 * zi) - w - 0.03 + 0.05 * fbm(np.stack([0 * zi + c[i], 0 * zi + s[i], zi * 0.6], 1), 4, 2, 13), re - w * 0.9 + 0.05 * (H[i] - zi))
        inn[i] = [(a * c[i], a * s[i], b) for a, b in zip(ri, zi)]
    outer = loft(out, 'w_stump', closed=False)
    outer.aux[:] = np.tile(np.linspace(0, 1, no + 5), n + 1)
    fold(outer, 2, axis=1)
    inner = loft(inn, 'w_hollow', closed=False)

    def rim(a, k=0):
        return out[int(np.argmin(np.abs(near(a)))), no + 1 + k] * 1.0

    def skin(a, z):
        i = int(np.argmin(np.abs(near(a))))
        return v3(c[i], s[i], 0) * float(bark(i, np.array([z]), np.array([0.5]))[0]) + (0, 0, z)
    return outer, inner, rim, skin


def bracket(r, rng, mat='w_turkey'):
    """Shelf fungus growing towards +X from the origin."""
    b = ball((0, 0, 0), (r, r * 1.15, r * 0.20), mat, 18, 9)
    a = np.arctan2(b.co[:, 1], b.co[:, 0])
    k = 1 + 0.07 * np.sin(a * 5 + rng.uniform(0, 6)) + 0.05 * np.sin(a * 9)
    k = k * (1 - 0.62 * smooth(-b.co[:, 0] / r * 1.5))      # flat against the wood
    d = np.hypot(b.co[:, 0], b.co[:, 1]) / r
    b.co[:, :2] *= k[:, None]
    b.co[:, 2] += -0.10 * r * d ** 2 + 0.05 * r * np.sin(a * 5) * d ** 3
    return b


@asset('siege_hollow', 'buildings')
def siege_hollow():
    rng = np.random.default_rng(41)
    m = Model('siege_hollow', tris=(29000, 5000, 1500), ground=True)
    m.point('door', (0.0, -1.32, 0.05))
    m.point('smoke', (0.25, 0.35, 1.55), 0.35)
    base = pad(1.47, 1.47, 'w_yard', rng, lambda x, y: 0.05 + 0.13 * smooth((1.05 - np.hypot(x, y - 0.05)) / 0.35) * smooth((y + 1.0) / 0.4), 5, 18, 80, 0.035, 0.13, 0.035, density=0.72)
    m.add(base)
    ground = over(base)
    outer, inner, rim, skin = stump(rng)
    m.add(outer.set(density=0.62), inner.set(density=0.42))

    # The boulder on its slip, one side still being built up from pellets.
    c, r = v3(0.06, -0.62, 0.66), 0.50
    ball_ = ball((0, 0, 0), r, 'w_dung', 30, 20, density=0.75)
    q = unit(ball_.co)
    todo = unit(v3(-0.62, -0.18, 0.76))
    bare = smooth((q @ todo - 0.52 + 0.10 * fbm(q, 2.3, 2, 4)) / 0.10)
    ball_.co *= (1 + 0.045 * fbm(q, 2.6, 3, 8) - 0.13 * bare)[:, None]
    m.add(ball_.move(c))
    lumps = []
    while len(lumps) < 46:
        d = unit(rng.normal(0, 1, 3))
        if d @ todo > 0.50:
            lumps.append(d)
    m.add([p.set(lod=1) for p in props.pellets([c + d * r * rng.uniform(0.86, 0.96) for d in lumps], lumps, 0.075, 'w_dung', rng, 4, 0.30, 0.9, 0.22, 8, 5)])
    for s in (1, -1):                                       # slip rails and cleats
        a, b = v3(s * 0.32 + 0.06, -0.22, 0.24), v3(s * 0.36 + 0.06, -1.46, 0.03)
        m.add(twig(a, b, 0.060, rng, 'w_bitten', 0.03, segs=9))
    for i, y in enumerate(np.linspace(-0.98, -1.40, 5)):
        z = 0.24 - 0.21 * (-0.22 - y) / 1.24
        m.add(twig((-0.40, y, z + 0.035), (0.52, y + rng.normal(0, 0.02), z + 0.04), 0.036, rng, 'w_twig', 0.03, segs=6))
    for s in (1, -1):
        m.add(wedge(c + (s * 0.40, -0.10, 0), 0.07, rng, 4, 0.09, ground=ground))
    # A root arched over the mouth carries the hoist.
    top = v3(0.02, -1.00, 1.46)
    arch = [skin(-150, 0.02) * (1.05, 1.05, 0), skin(-148, 0.34) * (1.03, 1.03, 1), skin(-144, 0.74) * (1.03, 1.03, 1), skin(-138, 1.02) + (0.0, -0.02, 0.10),
            top + (-0.38, 0.02, -0.05), top + (0.02, 0.03, 0.03), top + (0.36, 0.0, -0.10), skin(-40, 1.00) + (0.02, 0, 0.06), skin(-32, 0.62) * (1.04, 1.04, 1), skin(-30, 0.28) * (1.04, 1.04, 1), skin(-26, 0.02) * (1.05, 1.05, 0)]
    root = cane(arch, [0.085, 0.078, 0.074, 0.070, 0.060, 0.054, 0.058, 0.064, 0.070, 0.078, 0.085], rng, 'w_root', 9, 54)
    root.co += 0.030 * np.stack([fbm(root.co, 3.1, 2, k) for k in (3, 4, 5)], 1)
    m.add(root)
    for i, (k, d) in enumerate(((0.30, (0.3, -0.5, 1)), (0.62, (0.5, -0.3, 0.8)), (0.44, (-0.2, -0.8, 0.5)))):  # broken rootlets
        p = root.co[int(len(root.co) * k)]
        m.add(cane([p, p + unit(d) * 0.10, p + unit(d) * 0.20 + (0.03, 0, -0.03)], [0.020, 0.014, 0.007], rng, 'w_root', 5, 6).set(lod=1))
    m.add(binding(top + (0.05, 0.02, 0.02), (1, 0, -0.1), (0, 1, 0), 0.072, 0.072, rng, 5, 0.012))
    m.add(tube([top + (0.05, -0.06, -0.02), top + (0.05, 0.10, -0.16), c + (0.0, -0.02, r * 0.98)], [0.013], 'w_cord', 5, 8, close=False))
    for k in (0.0, 0.9):
        m.add(tube([c + (r + 0.012) * v3(math.cos(k) * math.sin(u), math.sin(k) * math.sin(u), math.cos(u)) for u in np.linspace(-1.5, 1.5, 9)], [0.012], 'w_cord', 4, 14, close=False).set(lod=1))

    # Bracket fungus, banded in the player's colour.
    shelf = [bracket(0.25, rng) for _ in range(2)]
    for i, (a, z, k) in enumerate(((176, 0.62, 1.15), (189, 0.84, 0.90), (170, 0.95, 0.72), (200, 0.52, 0.66), (14, 0.60, 1.10), (2, 0.80, 0.86), (26, 0.86, 0.80), (98, 1.02, 1.20), (110, 1.30, 0.92), (86, 1.36, 0.76), (120, 0.92, 0.72), (58, 0.78, 0.9), (-52, 0.52, 0.72), (-143, 0.42, 0.66))):
        p = skin(a, z)
        m.add(lay(shelf[i % 2].copy(), p - polar(0.05, a), polar(1, a + rng.normal(0, 8)) + (0, 0, rng.uniform(-0.05, 0.12)), (0, 0, 1), k))
    # Splinters left standing along the break.
    chips = [spike((0, 0, -0.03), (0.02, 0, 1), 0.10, 'w_splint', 5, (0.03, 0.01, 0), 3, power=0.8).set(team=rng.random()) for _ in range(3)]
    for q in chips:
        q.uv = [u * 0.16 for u in q.uv]
    for i, a in enumerate(rng.uniform(-44, 226, 74)):
        e = rim(a, int(rng.integers(0, 4)))
        k = rng.uniform(0.06, 0.19)
        out_ = polar(1, a)
        q = stand(chips[i % 3].copy(), e - (0, 0, 0.03), v3(0, 0, 1) + out_ * rng.uniform(-0.25, 0.25) + rng.normal(0, 0.08, 3), out_, k)
        m.add(q.set(lod=1 if k > 0.12 else 0))
    # Resin kept hot in an acorn cup, to seal the finished shot.
    hot, _ = ground(-0.42, 0.10)
    m.add([q.move(hot + (0, 0, 0.02)) for q in cup(0.15, 0.14, 'ember')])
    m.point('ember', hot + (0, 0, 0.18), 0.10)
    m.point('light', hot + (0, 0, 0.35), 1.2)
    # Moss on the ledges and the root spread.
    for a in (176, 42, 64, 228):
        p = rim(a, 1)
        m.add(moss(p, rng.uniform(0.09, 0.14), rng, unit(polar(0.5, a) + (0, 0, 1))))
    for a in (-152, -36, 16, 76, 142, 128, 206, 60, -20):
        for k in range(2):
            z = rng.uniform(0.02, 0.24)
            p = skin(a + rng.normal(0, 6), z)
            m.add(moss(p, rng.uniform(0.09, 0.16), rng, unit(polar(0.9, a) + (0, 0, 0.6)), tuft=k == 0))
    for a, k in ((132, 1), (-20, -1)):
        p = rim(a, 1)
        m.add(twig(p - (0, 0, 0.14) * np.array(1.0), p + (0.02 * k, 0, 0.58), 0.026, rng, segs=6))
        m.add(pennant(p + (0.02 * k, 0, 0.56), 0.60, 0.20, 'silk_paint', (0.8, -0.5, 0), 0.42))

    # Ammunition: a finished ball, a heap of pellets, great thorns against the wall.
    small = ball((0, 0, 0), 0.21, 'w_dung', 16, 11)
    small.co *= (1 + 0.05 * fbm(small.co, 9, 3, 3))[:, None]
    p, _ = ground(-1.12, -1.10)
    m.add(small.move(p + (0, 0, 0.17)))
    heap = [(-0.78, -1.26, 0), (-0.64, -1.18, 0), (-0.70, -1.34, 0), (-0.84, -1.38, 0), (-0.72, -1.25, 0.10), (-0.92, -1.36, 0)]
    m.add(props.pellets([ground(x, y)[0] + (0, 0, h) for x, y, h in heap], [(0, 0, 1)] * 6, 0.085, 'w_dung', rng, 3, 0.15, 0.9, 0.12, 9, 6))
    for i, a in enumerate((-8, 0, 7)):
        q = thorn(0.95, 0.075, 0.12, 0.85, 8, 8, flare=1.1, rng=rng)
        b, t = skin(a, 0.02) * (1.17, 1.17, 0), skin(a - 3, 0.75) * (1.03, 1.03, 1)
        b[2] = 0.0
        m.add(stand(q, b, t - b, polar(-1, a)))
    m.add(crumbs(ground, [polar(rng.uniform(1.15, 1.46), a)[:2] for a in rng.uniform(0, 360, 50)], 0.028, rng, 'w_soil'))
    for x, y, L, az, kind, mt in ((1.22, 1.05, 0.5, 200, 'oak', 'leaf_rust'), (-1.25, 0.95, 0.42, -40, 'birch', 'leaf_dry')):
        p, _ = ground(x, y)
        d = polar(1, az)
        m.add(props.blade([p + (0, 0, 0.02), p + d * L * 0.5 + (0, 0, 0.08), p + d * L + (0, 0, 0.03)], L, mt, kind, 0.35, 3, ripple=0.3, rng=rng, sway=False).set(lod=1))
    return m


# ------------------------------------------------------------------ Chitin Forge

def kiln(rng, segs=52, coils=34):
    """Potter wasp's jug grown to a furnace, its neck drawn up to a chimney.
    The wall is dented in at the mouth to make a real cavity."""
    prof = np.array([(0.90, -0.03), (0.885, 0.10), (0.875, 0.30), (0.83, 0.52), (0.73, 0.74), (0.58, 0.92), (0.43, 1.05), (0.325, 1.18), (0.265, 1.34),
                     (0.232, 1.56), (0.212, 1.80), (0.205, 2.00), (0.235, 2.12), (0.25, 2.16)])
    l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    n = coils * 2 + 1
    q = curve(l, prof, np.linspace(0, l[-1], n))
    a = np.linspace(0, TAU, segs, endpoint=False)
    c, s = np.cos(a), np.sin(a)
    T = unit(np.gradient(q, axis=0))
    g = []
    for i, (r, z) in enumerate(q):
        wave = 0.024 * np.sin(2 * a + 0.6) + 0.014 * np.sin(3 * a + 2 + i * 0.05)
        arc = (0.5 + 0.5 * np.cos(i * math.pi)) * (0.030 + 0.012 * fbm(np.stack([c, s, 0 * a + i * 0.8], 1), 1.6, 2, 5))
        k = np.interp(z, [0.0, 0.1, 1.1, 1.5], [0, 1, 1, 0.8])
        rr = r + arc * k * T[i, 1] + 0.05 * r * fbm(np.stack([c, s, 0 * a + z * 0.7], 1), 1.4, 2, 9)
        zz = z + wave * k + arc * -T[i, 0]
        lean = smooth((z - 1.0) / 1.3)
        g.append(np.stack([rr * c - 0.12 * lean, rr * s + 0.14 * lean, zz], 1))
    top = g[-1]
    mid = top.mean(0)
    for f, dz in ((0.86, 0.012), (0.70, -0.03), (0.62, -0.20), (0.0, -0.22)):
        g.append(mid + (top - mid) * (f, f, 0) + (0, 0, dz))
    p = loft(np.array(g), 'w_kiln')
    return p, mid


@asset('chitin_forge', 'buildings')
def chitin_forge():
    rng = np.random.default_rng(53)
    m = Model('chitin_forge', tris=(29000, 5000, 1500), ground=True)
    m.point('door', (0.35, -1.32, 0.05))
    K = v3(-0.48, 0.42, 0)
    pot, top = kiln(rng)
    pot.move(K)
    top = top + K
    base = pad(1.47, 1.47, 'w_ashes', rng, lambda x, y: 0.05 + 0.10 * smooth((1.25 - np.hypot(x - K[0], y - K[1])) / 0.4), 5, 18, 80, 0.035, 0.13, 0.035, density=0.85)
    m.add(base)
    ground = over(base)

    # Mouth: a flared collar over a cavity full of burning charcoal.
    d = unit(v3(0.20, -1.0, 0.16))
    axis0 = K + v3(0, 0, 0.44)
    hit = axis0 + d * 0.86
    rel = pot.co - axis0
    along = rel @ d
    off = np.linalg.norm(rel - np.outer(along, d), axis=1)
    dent = smooth((0.292 - off) / 0.10) * (along > 0)
    pot.co -= np.outer(dent * 0.46, d)
    pot.team[:] = np.exp(-((pot.co[:, 2] - 0.80) / 0.075) ** 4) * 1.0
    pot.aux[:] = 1.0
    m.add(pot)
    prof = [(0.30, -0.16), (0.325, -0.02), (0.345, 0.10), (0.40, 0.19), (0.47, 0.235), (0.475, 0.265), (0.42, 0.262), (0.335, 0.20), (0.275, 0.10), (0.255, -0.04), (0.29, -0.22)]
    a = np.linspace(0, TAU, 30, endpoint=False)
    X = unit(np.cross((0, 0, 1), d))
    Y = np.cross(d, X)
    g = []
    for r, u in prof:
        w = 1 + 0.05 * np.sin(3 * a + 1) + 0.03 * np.sin(7 * a)
        g.append(hit + d * u + (r * w * np.cos(a))[:, None] * X + (r * 0.92 * w * np.sin(a))[:, None] * Y)
    m.add(loft(np.array(g), 'w_kiln'))
    bed = hit - d * 0.18 - v3(0, 0, 0.20)
    coals = [stone(0.085, rng, 'w_coal', 6, 7, 5) for _ in range(4)]
    for i, q in enumerate(coals):
        q.team[:] = (0.35, 0.8, 0.55, 1.0)[i]
    for i in range(26):
        u, v = rng.uniform(-1, 1), rng.uniform(-0.6, 1.3)
        p = bed + X * u * 0.19 + d * v * 0.14 + (0, 0, 0.05 + 0.10 * (1 - u * u) - 0.05 * v)
        m.add(coals[i % 4].copy().turn(rng.normal(0, 1, 3), rng.uniform(0, 360)).scale(rng.uniform(0.7, 1.15)).move(p).set(lod=2 if i < 12 else 1))
    m.add(ball(bed - d * 0.10 + (0, 0, 0.02), (0.25, 0.20, 0.19), 'w_coal', 12, 7).set(team=0.9))
    m.point('ember', hit + d * 0.10 + (0, 0, 0.05), 0.24)
    m.point('light', hit + d * 0.45 + (0, 0, 0.12), 2.0)
    m.point('smoke', top + (0, 0, 0.08), 0.5)

    # Roof: the shed wing cases of a giant jewel beetle propped on four posts.
    crown, back = v3(0.70, -0.40, 1.24), v3(0.76, 1.05, 0.92)
    along, up = unit(back - crown), v3(0, 0.2, 1)
    dyed = wingcase(1.58, 0.66, 'w_jewel_paint', 0.46, 0.022, 9, 18)
    dyed.aux[:] = 0.55
    u = dyed.co[:, 0] / 1.58
    dyed.team[:] = np.exp(-((u - 0.20) / 0.075) ** 4)
    shed = [lay(dyed.copy(), crown + (0.012, 0, 0.02), along, up), lay(dyed.copy().scale(1, -1, 1), crown + (-0.012, 0, 0), along, up)]
    m.add(shed)
    under = wingcase(1.56, 0.65, 'w_elytron', 0.45, 0.004, 6, 10, density=0.5).flip().move((0, 0, -0.020))
    m.add(lay(under.copy(), crown + (0.012, 0, 0.02), along, up), lay(under.copy().scale(1, -1, 1), crown + (-0.012, 0, 0), along, up))
    cover = over(*[p.copy() for p in shed])
    for x, y, r in ((0.16, -0.22, 0.044), (1.28, -0.26, 0.046), (1.20, 0.86, 0.042), (0.42, 0.98, 0.040)):
        p, _ = cover(x, y)
        g0, _ = ground(x, y)
        z = min(p[2], 1.4) + 0.02
        m.add(twig(g0 - (0, 0, 0.05), (x, y, z), r, rng, 'w_twig', 0.04, segs=8))
        m.add(collar(r, rng, 'w_soil').move(g0))
        if y < 0:                                           # a forked crutch under the front edge
            for k in (1, -1):
                m.add(twig((x, y, z - 0.20), (x + 0.15 * k, y, z + 0.01), r * 0.6, rng, segs=6))
            m.add(lash((x, y, z - 0.19), (0, 0, 1), r * 1.1, rng, 4, 0.017))
    m.add(cane([(0.10, -0.24, 1.10), (0.40, -0.27, 1.17), (1.0, -0.29, 1.16), (1.36, -0.27, 1.08)], [0.030], rng, 'w_twig_red', 7, 14))

    # Anvil: a flat quartz pebble bedded on a section of twig, work in progress on it.
    at, _ = ground(0.66, -0.60)
    block = props.stick(at - (0, 0, 0.04), at + (0.01, 0, 0.21), 0.19, 'w_twig', rng, 0.0, 1.0, 14, 4, 0.05)
    block.team[:] = 0.4
    block.team[[0, -1]] += 3
    m.add(block)
    rock = stone(0.25, rng, 'w_quartz', 5, 16, 10, 0.55)
    rock.co[:, 2] = np.minimum(rock.co[:, 2], 0.085)
    m.add(rock.move(at + (0, 0, 0.28)))
    top_ = at + (0, 0, 0.365)
    case = {k: wingcase(0.46, 0.165, k, 0.40, 0.014, 6, 9) for k in ('w_elytron_green', 'w_elytron_copper', 'w_elytron_blue', 'w_elytron_paint')}
    for k, q in case.items():
        q.aux[:] = {'w_elytron_paint': 0.25}.get(k, 0.5)
        q.team[:] = 1.0 if k == 'w_elytron_paint' else 0
    m.add(lay(case['w_elytron_copper'].copy(), top_ + (-0.20, -0.07, -0.01), (1, 0.25, 0), (0, 0, 1), 0.86))
    handle = twig(top_ + (0.16, -0.36, 0.05), top_ + (0.02, 0.17, 0.10), 0.018, rng, 'w_twig_red', 0.03, segs=6)
    m.add(handle, binding(top_ + (0.035, 0.115, 0.095), (0, 1, 0.05), (1, 0, 0), 0.028, 0.040, rng, 4, 0.008))
    m.add(stone(0.075, rng, 'w_grit', 6, 9, 6, 0.8).scale(1.5, 0.8, 0.8).move(top_ + (0.03, 0.12, 0.075)))
    # Tongs from an earwig, quench cup of dew, heap of charcoal.
    jaw = mandible(0.40, tooth=0.10, fork=0.05)
    for q in jaw:
        q.team[:] = 0
    p, _ = ground(0.16, -0.96)
    for k, ps in ((1, jaw), (-1, flipped(jaw))):
        m.add(lay(clone(ps), p + (0.055 * k, 0.05, 0.035), (1, 0.1 * k, 0), (0, -1, 0.05)))
    p, _ = ground(0.28, -0.60)
    m.add([q.move(p - (0, 0, 0.02)) for q in cup(0.17, 0.17, 'w_dew')])
    chars = [stone(0.075, rng, 'w_char', 9, 7, 5, 0.9, smooth_=False) for _ in range(4)]
    for i in range(44):
        r, a_ = 0.31 * math.sqrt(rng.random()), rng.uniform(0, 360)
        c = v3(-1.16, -0.52, 0) + polar(r, a_) * (0.8, 1.1, 1)
        z = ground(c[0], c[1])[0][2] + max(0, 0.24 * (1 - r / 0.30)) * rng.uniform(0.7, 1) + 0.03
        m.add(chars[i % 4].copy().scale(rng.uniform(0.6, 1.25)).turn(rng.normal(0, 1, 3), rng.uniform(0, 360)).move((c[0], c[1], z)).set(lod=1 if i > 9 else 2))
    m.add(ball((-1.16, -0.52, 0.03), (0.22, 0.27, 0.17), 'w_char', 9, 5, density=0.6))

    # Finished plates: a nested stack, and wing cases on a rack like shields.
    order = ['w_elytron_green', 'w_elytron_copper', 'w_elytron_blue', 'w_elytron_green', 'w_elytron_paint', 'w_elytron_copper', 'w_elytron_green']
    for (x, y, az), n, first in (((1.24, -0.92, 100), 7, 0), ((0.98, -1.30, 172), 4, 2)):
        p, _ = ground(x, y)
        for i in range(n):
            a_ = az + rng.normal(0, 7)
            m.add(lay(case[order[(i + first) % 7]].copy(), p + (rng.normal(0, 0.012), rng.normal(0, 0.012), 0.015 + 0.030 * i) - polar(0.22, a_), polar(1, a_) + (0, 0, rng.normal(0, 0.03)), (0, 0, 1)))
    rail = [v3(-1.31, -1.24, 0.40), v3(-0.42, -1.27, 0.42)]
    m.add(cane([rail[0] - (0.10, 0, 0), rail[0] * 0.6 + rail[1] * 0.4 + (0, 0, 0.02), rail[1] + (0.10, 0, 0)], [0.024], rng, 'w_twig', 7, 10))
    for q in rail:
        g0, _ = ground(q[0], q[1])
        for k in (1, -1):
            m.add(twig(g0 + (0, 0.13 * k, -0.04), q + (0, -0.03 * k, 0.09), 0.026, rng, segs=6))
        m.add(lash(q + (0, 0, 0.0), (1, 0, 0), 0.040, rng, 3, 0.015, 8))
    for i, k in enumerate(('w_elytron_paint', 'w_elytron_copper', 'w_elytron_paint', 'w_elytron_green', 'w_elytron_paint')):
        x = -1.24 + 0.175 * i
        m.add(lay(case[k].copy(), v3(x - 0.05, -1.26, 0.49), v3(rng.normal(0, 0.04), -0.20, -0.96), (0, -1, 0.1), 1.02))
    p = K + v3(-0.62, 0.42, 0)
    g0, _ = ground(-1.22, 1.10)
    m.add(twig(g0 - (0, 0, 0.05), g0 + (-0.03, 0.02, 1.62), 0.036, rng, segs=8), collar(0.036, rng, 'w_soil').move(g0))
    m.add(pennant(g0 + (-0.03, 0.02, 1.58), 0.62, 0.22, 'silk_paint', (-0.55, -0.85, 0), 0.40))
    m.add(crumbs(ground, [(rng.uniform(-1.4, 1.4), rng.uniform(-1.42, -0.5)) for _ in range(34)], 0.024, rng, 'w_char'))
    return m


# ------------------------------------------------------------------ Sting Tower

def reed(h, r, rng, nodes=(0.62, 1.30, 1.92), cut=0.16, segs=22, lean=0.0, extra=()):
    """Reed stalk from the ground to `h`, cut off aslant, hollow at the top."""
    z = [-0.05, 0.05, 0.25]
    for n in nodes:
        z += [n - 0.16, n - 0.055, n - 0.022, n, n + 0.020, n + 0.045, n + 0.16]
    z = np.array(sorted(z + [h - 0.42, h - 0.20, h] + list(extra)))
    a = np.linspace(0, TAU, segs, endpoint=False)
    c, s = np.cos(a), np.sin(a)
    g, mark = [], []
    for u in z:
        d = min(abs(u - n) for n in nodes)
        near = min(nodes, key=lambda n: abs(u - n))
        k = 1 + 0.13 * math.exp(-(d / 0.022) ** 2) - (0.05 * math.exp(-((u - near + 0.05) / 0.03) ** 2))
        rr = r * (1 - 0.13 * u / h) * k * (1 + 0.02 * np.cos(2 * a + u * 3))
        top = cut * smooth((u - h + 0.42) / 0.42) * (0.5 + 0.5 * np.cos(a + 0.9))
        g.append(np.stack([rr * c + lean * u * u, rr * s, u + top], 1))
        mark.append(math.exp(-(d / 0.030) ** 2) if u >= near - 0.03 else 0.30 * math.exp(-(d / 0.07) ** 2))
    e = g[-1]
    mid = e.mean(0) * (1, 1, 0)
    for f, dz, q in ((0.80, 0.004, 1.55), (0.76, -0.05, 1.8), (0.74, -0.34, 2.6), (0, -0.34, 2.6)):
        w = mid + (e - mid) * (f, f, 1) + (0, 0, dz)
        w[:, 2] = w[:, 2] if dz > -0.3 else h - 0.30
        g.append(w)
        mark.append(q)
    p = loft(np.array(g), 'w_reed')
    p.aux[:] = np.repeat(mark, segs)[:len(p.co)] if len(p.co) == len(mark) * segs else np.concatenate([np.repeat(mark[:-1], segs), mark[-1:]])
    return p


def husk_sheath(r, z0, z1, rng, turn=0.0, mat='w_sheath', cols=34, rows=8):
    """Dry leaf sheath still wrapped round a stalk, torn along its top."""
    a = np.radians(np.linspace(turn, turn + 345, cols))
    v = np.linspace(0, 1, cols)
    g = []
    for t in np.linspace(0, 1, rows):
        rag = 0.055 * np.abs(fbm(np.stack([np.cos(a), np.sin(a), 0 * a + turn], 1), 9, 3, 4)) * t
        z = z0 + (z1 - z0) * t * (0.55 + 0.45 * np.sin(math.pi * v) ** 0.8) + rag
        rr = r * (1.03 + 0.07 * t ** 2 + 0.07 * v + 0.45 * t ** 3 * (np.abs(v - 0.5) * 2) ** 6)
        g.append(np.stack([rr * np.cos(a), rr * np.sin(a), z], 1))
    p = sheet(np.array(g), mat, 0.0)
    p.team[:] = rng.random()
    return p


def ringlet(r, z, w, rng, mat='w_twig_red', waves=0, amp=0.0, wob=0.02, segs=6, n=44, phase=0.0, **kw):
    """Withy bent into a hoop."""
    a = np.linspace(0, TAU, n, endpoint=False)
    q = r * (1 + wob * fbm(np.stack([np.cos(a), np.sin(a), 0 * a + z * 3], 1), 1.5, 2, int(rng.integers(99))))
    c = np.stack([q * np.cos(a), q * np.sin(a), z + amp * np.cos(waves * a + phase)], 1)
    b = np.linspace(0, TAU, segs, endpoint=False)
    g = np.zeros((n + 1, segs, 3))
    for i in range(n + 1):
        k = i % n
        o = v3(math.cos(a[k]), math.sin(a[k]), 0)
        g[i] = c[k] - np.cos(b)[:, None] * w * o + np.sin(b)[:, None] * w * v3(0, 0, 1)
    p = loft(g, mat, **kw)
    p.team[:] = rng.random()
    return p


@asset('sting_tower', 'buildings')
def sting_tower():
    rng = np.random.default_rng(67)
    m = Model('sting_tower', tris=(15000, 3600, 900), ground=True)
    P = 2.14
    m.point('muzzle', (0, 0, P + 0.42))
    m.point('door', (0, -0.52, 0.05))
    foot = props.soil([(0.475, -0.03), (0.40, 0.06), (0.30, 0.15), (0.20, 0.24), (0.10, 0.27)], 'w_soil', rng, 40, 12, 0.030, 9, floor=-0.03)
    m.add(foot)
    ground = over(foot)
    stalk = reed(2.78, 0.185, rng, lean=0.010, extra=(1.44, 1.48, 1.66, 1.70))
    stalk.team[:] = (np.abs(stalk.co[:, 2] - 1.57) < 0.10) * (stalk.aux < 1.2) * 1.0
    m.add(stalk)
    m.add(husk_sheath(0.186, 0.63, 1.16, rng, 200).set(lod=1), husk_sheath(0.170, 1.93, 2.10, rng, 40).set(lod=0))

    # Crow's nest: a basket floor on thorn brackets, its rim two withies thick.
    a = np.linspace(0, TAU, 40, endpoint=False)
    prof = [(0.150, 0.0), (0.24, 0.012), (0.33, 0.012), (0.405, 0.028), (0.440, 0.085), (0.462, 0.150), (0.435, 0.152), (0.40, 0.03), (0.36, -0.040), (0.24, -0.050), (0.150, -0.050)]
    g = [np.stack([r * np.cos(a), r * np.sin(a), P + z + 0.006 * np.sin(5 * a + r * 9)], 1) for r, z in prof]
    m.add(loft(np.array(g[::-1]), 'w_basket'))
    m.add(ringlet(0.452, P + 0.155, 0.021, rng, 'w_twig_red', 9, 0.012), ringlet(0.448, P + 0.158, 0.019, rng, 'w_twig', 9, 0.012, phase=math.pi))
    m.add(ringlet(0.375, P - 0.035, 0.018, rng, 'w_twig', 0, 0, segs=5, n=30).set(lod=1))
    for i in range(6):
        t = 60 * i + 20
        m.add(twig(polar(0.150, t, P - 0.46), polar(0.385, t, P - 0.02), 0.024, rng, 'w_twig', 0.03, segs=6))
    m.add(lash((0.02, 0, P - 0.43), (0, 0, 1), 0.172, rng, 5, 0.020, 16))

    # Crown of thorns, and a collar of them lower down against climbers.
    kinds = [thorn(1, 0.115, h, 0.8, 7, 8, flare=1.25, rng=rng) for h in (0.10, 0.26, 0.18)]
    for i in range(15):
        t = 24 * i + rng.uniform(-4, 4)
        L = (0.44 if i % 3 == 0 else 0.33) * rng.uniform(0.92, 1.08)
        o = polar(1, t)
        m.add(stand(kinds[i % 3].copy(), polar(0.437, t, P + 0.125), v3(0, 0, 1) + o * rng.uniform(0.02, 0.18), -o if i % 3 else o, L))
    for i in range(9):
        t = 40 * i + rng.uniform(-6, 6)
        o = polar(1, t)
        m.add(stand(kinds[i % 3].copy(), polar(0.150, t, 1.20 + 0.02 * (i % 2)), o + v3(0, 0, 0.12), (0, 0, -1), 0.31))
    m.add(lash((0.01, 0, 1.21), (0, 0, 1), 0.172, rng, 4, 0.022, 16))
    # Pegs to climb by.
    for i in range(12):
        z = 0.30 + 0.145 * i
        t = -90 + 124 * (i % 2) - 62 + rng.uniform(-6, 6)
        if abs(z - 1.21) > 0.09:
            m.add(stand(kinds[1].copy(), polar(0.150, t, z), polar(1, t) + (0, 0, 0.25), (0, 0, 1), 0.18).set(lod=1))

    # Colours: petals hung from the rim, a streamer in the hollow of the cut.
    for i in range(5):
        t = 72 * i - 90
        o, q = polar(1, t), polar(0.470, t, P + 0.13)
        cloth = props.blade([q, q + o * 0.030 + (0, 0, -0.20), q + o * 0.012 + (0, 0, -0.44)], 0.40, 'petal_paint', 'petal', 0.30, 3, ripple=0.18, rng=rng)
        m.add(cloth.set(team=1.0))
    m.add(twig((0.10, 0.03, 2.55), (0.13, 0.05, 3.30), 0.021, rng, segs=6))
    m.add(pennant((0.13, 0.05, 3.27), 0.62, 0.20, 'silk_paint', (0.9, -0.4, 0), 0.35))
    # Foot: stones jammed in, roots, a leaf blown against it.
    m.add(wedge((0, 0, 0), 0.10, rng, 7, 0.29, sink=0.52, ground=ground))
    for t in (35, 160, 285):
        m.add(cane([polar(0.13, t, 0.46), polar(0.24, t + 6, 0.30), polar(0.36, t + 14, 0.09), polar(0.45, t + 18, -0.03)], [0.045, 0.036, 0.026, 0.014], rng, 'w_root', 6, 9))
    m.add(crumbs(ground, [polar(rng.uniform(0.25, 0.46), t)[:2] for t in rng.uniform(0, 360, 16)], 0.020, rng, 'w_soil'))
    return m


# ------------------------------------------------------------------ Thorn Wall
# One post in the middle of the tile and four arms, all copies of the +X arm
# turned about Z. Whatever crosses the edge does so at y = 0 with odd symmetry
# (or in pairs either side of it), so any arm meets any other.

ARMS = ((1, 0), (2, 90), (4, 180), (8, 270))


def rail(f, r, mat, rng, x0, x1=0.5, rings=9, segs=6, taper=None, **kw):
    """Tube along X whose rings all stand in planes of constant x, so that it
    ends flat and exactly at x1. f(x) -> (y, z)."""
    xs = np.linspace(x0, x1, rings)
    b = np.linspace(0, TAU, segs, endpoint=False) + math.pi / 2
    g = []
    for i, x in enumerate(xs):
        y, z = f(x)
        k = r * (taper(x) if taper else 1)
        g.append(np.stack([np.full(segs, x), y - k * np.cos(b), z + k * np.sin(b)], 1))
    p = loft(np.array(g), mat, **kw)
    p.team[:] = rng.random()
    return p


def bristle(rng, n=3, mat='w_thorn_dark', segs=5, rings=5, L=1.0, r=0.10):
    return [thorn(L, r, h, 0.8, segs, rings, mat, flare=1.2, rng=rng, foot=True) for h in np.linspace(0.06, 0.26, n)]


def hedge_arm(rng, spikes, edge_only=False):
    """The +X arm of the thorn fence: withies woven on two stakes."""
    out = []
    A = 0.043
    zs = (0.085, 0.195, 0.305, 0.415, 0.520)
    end = lambda x: smooth((0.5 - x) / 0.12)                # nothing strays near the edge
    for i, z in enumerate(zs):
        s, ph = (1 if i % 2 else -1), rng.uniform(0, 6)
        f = lambda x, s=s, z=z, ph=ph: (s * A * math.sin(6 * math.pi * x), z + 0.022 * math.sin(9 * x + ph) * end(x))
        out.append(rail(f, 0.0265 - 0.001 * i, ('w_withy', 'w_withy_red', 'w_withy')[i % 3], rng, 0.02, rings=10, segs=6))
    for x, h, lean in ((3 / 12, 0.655, 0.05), (5 / 12, 0.600, -0.06)):
        out.append(twig((x, 0, -0.05), (x + 0.008, lean * 0.3, h), 0.028, rng, 'w_withy', 0.015, 0.8, 6, 4, 0.06))
        out += stand([spikes[1].copy()], (x + 0.008, lean * 0.3, h - 0.03), (0.03, lean, 1), (0, np.sign(lean), 0), 0.17)
    # Bramble thrown over the top, arching from post to edge and on.
    f = lambda x: (0.034 * math.sin(4 * math.pi * x) * end(x), 0.60 + 0.065 * math.cos(2 * math.pi * x) ** 2)
    out.append(rail(f, 0.0165, 'w_withy_red', rng, 0.02, rings=11, segs=5))
    for i, x in enumerate((0.13, 0.20, 0.29, 0.345, 0.455)):
        y, z = f(x)
        o = v3(0.25, (-1) ** i * 1.0, 0.9)
        out += [q.set(lod=0) for q in stand([spikes[2].copy()], (x, y, z), o, (1, 0, 0), 0.085)]
    # Great thorns driven through the weave, points up and out to either side.
    for i, (x, z, s, up, L) in enumerate(((0.185, 0.235, 1, 0.95, 0.44), (0.290, 0.225, -1, 0.85, 0.46), (0.375, 0.250, 1, 0.95, 0.43), (0.468, 0.230, -1, 0.90, 0.45),
                                          (0.215, 0.10, -1, 0.35, 0.27), (0.330, 0.36, 1, 0.45, 0.27), (0.405, 0.12, 1, 0.35, 0.26), (0.160, 0.40, -1, 0.75, 0.30))):
        o = unit(v3(rng.uniform(-0.2, 0.2), s, up))
        q = stand([spikes[i % 3].copy()], v3(x, 0, z) - o * 0.045, o, (0, 0, 1), L * rng.uniform(0.93, 1.07))
        out += [k.set(lod=2 if i < 4 else 1) for k in q]
    # Banked soil, the same section at every edge.
    prof = np.array([(-0.155, -0.02), (-0.105, 0.030), (-0.045, 0.062), (0.045, 0.062), (0.105, 0.030), (0.155, -0.02)])
    xs = np.linspace(0.0, 0.5, 8)
    g = np.zeros((8, 6, 3))
    for i, x in enumerate(xs):
        n = fbm(np.stack([np.full(6, x), prof[:, 0], 0 * prof[:, 0]], 1), 9, 3, 7) * end(x)
        g[i] = np.stack([np.full(6, x), prof[:, 0] * (1 + 0.25 * n), prof[:, 1] * (1 + 0.6 * n)], 1)
    out.append(loft(g[:, ::-1], 'w_bank', closed=False))
    return out


@asset('thorn_wall', 'buildings')
def thorn_wall():
    rng = np.random.default_rng(71)
    m = Model('thorn_wall', tris=(6900, 2050, 520), ground=True)
    spikes = bristle(rng)
    # Post: three stakes bound together, a sheaf of thorns at the top.
    for (x, y), (tx, ty), r, h in (((0.0, 0.0), (0.01, 0.0), 0.060, 0.74), ((0.075, 0.045), (-0.01, 0.055), 0.042, 0.66), ((-0.055, -0.070), (-0.045, 0.0), 0.044, 0.69), ((-0.05, 0.08), (0.035, -0.045), 0.034, 0.62)):
        m.add(twig((x, y, -0.06), (x + tx, y + ty, h), r, rng, 'w_withy', 0.02, 0.78, 8, 6, 0.08))
    m.add(lash((0, 0, 0.47), (0.05, 0, 1), 0.106, rng, 4, 0.021, 12, 'w_cord_paint').set(team=1.0))
    m.add(lash((0.01, 0.01, 0.20), (0, 0.05, 1), 0.122, rng, 3, 0.019, 12))
    for i in range(5):
        t = 72 * i + 20
        o = polar(1, t)
        m.add(stand(spikes[i % 3].copy(), polar(0.055, t, 0.58), v3(0, 0, 1) + o * (0.42 + 0.12 * (i % 2)), -o, 0.34))
    m.add(stand(spikes[0].copy(), (0.01, 0, 0.70), (0.05, 0.05, 1), (1, 0, 0), 0.22))
    for i in range(6):
        t = 60 * i + rng.uniform(-10, 10)
        o = polar(1, t)
        m.add(stand(spikes[i % 3].copy(), polar(0.08, t, 0.28 + 0.07 * (i % 2)), o + v3(0, 0, 0.55), (0, 0, 1), 0.27).set(lod=1))
    mound = props.soil([(0.30, -0.03), (0.22, 0.045), (0.14, 0.085), (0.0, 0.10)], 'w_soil', rng, 16, 5, 0.035, 9, floor=-0.03)
    m.add(mound)
    arm = hedge_arm(rng, spikes)
    for bit, deg in ARMS:
        m.add([q.copy().turn((0, 0, 1), deg).set(variant=bit) for q in arm])
    return m


# ------------------------------------------------------------------ Thorn Gate

@asset('thorn_gate', 'buildings')
def thorn_gate():
    rng = np.random.default_rng(73)
    m = Model('thorn_gate', tris=(15000, 4200, 1100), ground=True)
    spikes = bristle(rng)
    X, Y0, Z0 = 1.0, -0.125, 1.10
    arm = hedge_arm(rng, spikes)
    m.add([q.copy().move((X, 0, 0)) for q in arm], [q.copy().turn((0, 0, 1), 180).move((-X, 0, 0)) for q in arm])

    # Two bundles of stakes, taller than the fence.
    for s in (1, -1):
        c = v3(s * X, 0, 0)
        for (x, y), (tx, ty), r, h in (((0.0, 0.03), (0.015 * s, 0.0), 0.078, 1.30), ((0.085 * s, -0.03), (-0.01 * s, 0.045), 0.050, 1.04), ((0.02 * s, 0.13), (0.0, -0.045), 0.046, 1.10), ((0.10 * s, 0.09), (-0.03 * s, -0.03), 0.040, 0.86)):
            m.add(twig(c + (x, y, -0.06), c + (x + tx, y + ty, h), r, rng, 'w_withy', 0.02, 0.80, 9, 8, 0.08))
        for z, w, mt in ((0.24, 0.150, 'w_cord'), (0.62, 0.140, 'w_cord_paint'), (0.90, 0.122, 'w_cord')):
            m.add(lash(c + (0.035 * s, 0.045, z), (0, 0, 1), w, rng, 4, 0.021, 14, mt).set(team=1.0 if mt.endswith('paint') else 0))
        for k in (1, -1):                                   # raking shores
            m.add(twig(c + (0.10 * s, 0.43 * k, -0.04), c + (0.02 * s, 0.07 * k, 0.80), 0.040, rng, 'w_withy', 0.04, 0.75, 7, 7))
        for i in range(7):
            t = 360 * i / 7 + 12
            o = polar(1, t)
            m.add(stand(spikes[i % 3].copy(), c + (0.01, 0.03, 1.16) + polar(0.05, t), v3(0, 0, 1) + o * (0.50 + 0.15 * (i % 2)), -o, 0.36))
        m.add(stand(spikes[0].copy(), c + (0.015 * s, 0.03, 1.25), (0.05, 0.03, 1), (1, 0, 0), 0.26))
        for i in range(7):                                  # none point into the way
            o = polar(1, (90 if i % 2 else -90) + s * rng.uniform(-70, -5) * (1 if i % 2 else -1))
            m.add(stand(spikes[i % 3].copy(), c + (0.03 * s, 0.03, 0.34 + 0.09 * i) + o * 0.08, o + v3(0, 0, 0.6), (0, 0, 1), 0.30).set(lod=1))
        m.add(props.soil([(0.40, -0.03), (0.30, 0.05), (0.18, 0.11), (0.0, 0.13)], 'w_soil', rng, 20, 6, 0.035, 8, floor=-0.03).move(c + (0.04 * s, 0, 0)))
        m.add(wedge(c + (0.05 * s, 0, 0.03), 0.075, rng, 6, 0.25, sink=0.45, lod=1))
        p = c + (0.02 * s, 0.10, 1.05)
        m.add(twig(p, p + (0.02 * s, 0.02, 0.86), 0.024, rng, segs=6))
        m.add(pennant(p + (0.02 * s, 0.02, 0.84), 0.60, 0.21, 'silk_paint', (s * 0.9, -0.35, 0), 0.38))
    # Crutch that catches the end of the boom, and the pin it turns on.
    for k in (1, -1):
        m.add(twig((X - 0.015, Y0 + 0.02, 0.80), (X - 0.01, Y0 - 0.01 + 0.075 * k, Z0 + 0.10), 0.026, rng, segs=6))
    m.add(lash((X - 0.01, Y0 + 0.02, 0.84), (0, 0, 1), 0.044, rng, 3, 0.015, 9))
    m.add(twig((-X, 0.13, Z0), (-X, Y0 - 0.13, Z0), 0.026, rng, 'w_withy_red', 0.0, 1.0, 7, 2))
    m.add(binding((-X, 0.0, Z0 + 0.01), (0, 0, 1), (1, 0, 0), 0.095, 0.145, rng, 4, 0.013))
    # Trodden way through.
    m.add(pad(0.90, 0.47, 'w_soil', rng, 0.030, 3.2, 5, 28, 0.05, 0.4, 0.012, 7, floor=-0.012, density=0.8))

    # The leaf: a hurdle bound under a boom, weighed up by a pebble.
    m.bone('leaf', 'root', (-X, Y0, Z0))
    leaf = [twig((-1.45, Y0, Z0 + 0.03), (1.13, Y0, Z0 + 0.005), 0.056, rng, 'w_bitten', 0.018, 0.66, 9, 16, 0.05)]
    sway = lambda x, k: 0.030 * math.sin((x - 0.02) * math.pi / 0.140 + k * math.pi)
    xs = np.arange(-0.78, 0.80, 0.140)
    for i, x in enumerate(xs):
        z0 = 0.10 + 0.05 * math.sin(i * 2.1)
        leaf.append(twig((x, Y0, Z0 + 0.09), (x + rng.normal(0, 0.012), Y0, z0), 0.024, rng, 'w_withy', 0.018, 0.85, 6, 6))
        leaf += stand([spikes[i % 3].copy()], (x, Y0, z0 + 0.045), (rng.normal(0, 0.1), rng.normal(0, 0.1), -1), (0, 1, 0), 0.13)
    for k, z in enumerate((0.24, 0.42, 0.60, 0.78, 0.93)):
        f = lambda x, k=k, z=z: (Y0 + sway(x, k), z + 0.012 * math.sin(4 * x + k))
        leaf.append(rail(f, 0.021, ('w_withy_red', 'w_withy')[k % 2], rng, -0.87, 0.87, 34, 5))
    leaf.append(twig((-0.80, Y0 - 0.055, 0.95), (0.55, Y0 - 0.055, 0.16), 0.026, rng, 'w_withy', 0.02, 0.8, 6, 9))
    for i in range(30):
        x = -0.80 + 1.60 * (i + 0.5) / 30
        z, sd = 0.20 + 0.72 * ((i * 0.618) % 1), (1 if i % 2 else -1)
        o = unit(v3(rng.uniform(-0.45, 0.45), sd, rng.uniform(-0.15, 0.85)))
        leaf += [q.set(lod=2 if i % 3 else 1) for q in stand([spikes[i % 3].copy()], v3(x, Y0, z) - o * 0.03, o, (0, 0, 1), (0.42 if i % 5 < 2 else 0.31) * rng.uniform(0.9, 1.1))]
    for x in (-0.64, -0.22, 0.20, 0.62):
        leaf.append(binding((x, Y0, Z0), (1, 0, 0), (0, 1, 0), 0.060, 0.062, rng, 3, 0.011))
    for x, L in ((-0.42, 0.40), (0.0, 0.52), (0.42, 0.40)):
        for sd in (1, -1):
            q = v3(x, Y0 + sd * 0.060, Z0 - 0.01)
            cloth = props.blade([q, q + (0, sd * 0.05, -0.5 * L), q + (0, sd * 0.055, -L)], L, 'petal_paint', 'petal', 0.22, 3, ripple=0.15, rng=rng)
            leaf.append(cloth.set(team=1.0, lod=2 if sd < 0 else 1))
    rock = stone(0.150, rng, 'w_grit', 7, 12, 8, 0.9)
    leaf.append(rock.move((-1.33, Y0 - 0.01, Z0 - 0.135)))
    leaf.append(binding((-1.33, Y0, Z0 - 0.075), (1, 0, 0), (0, 1, 0), 0.158, 0.215, rng, 3, 0.013))
    leaf.append(binding((-1.31, Y0, Z0 - 0.075), (0.9, 0.5, 0), (-0.5, 0.9, 0), 0.160, 0.215, rng, 2, 0.013))
    m.add([q.bind('leaf') for q in leaf])
    m.clip('open', 1.1, lambda P, t: P.pitch('leaf', key(t, (0, 0.0), (0.10, -1.2), (0.72, 87.0), (0.86, 82.0), (1.0, 84.0))), loop=False)
    m.point('door', (0, -0.6, 0.05))
    return m


# ------------------------------------------------------------------- Grit Wall

def cells(seeds, hull, stretch=1.0):
    """Voronoi cells of 2D seeds inside a convex polygon; v counts `stretch` times."""
    k = np.array([1.0, stretch])
    S, H = np.asarray(seeds, float) * k, np.asarray(hull, float) * k
    out = []
    for i, c in enumerate(S):
        poly = H
        for j in np.argsort(((S - c) ** 2).sum(1))[1:]:
            n, mid = S[j] - c, (S[j] + c) / 2
            e = (poly - mid) @ n
            if (e <= 0).all():
                continue
            q = []
            for a in range(len(poly)):
                b = (a + 1) % len(poly)
                if e[a] <= 0:
                    q.append(poly[a])
                if (e[a] <= 0) != (e[b] <= 0):
                    q.append(poly[a] + (poly[b] - poly[a]) * e[a] / (e[a] - e[b]))
            poly = np.array(q)
            if len(poly) < 3:
                break
        out.append(poly / k if len(poly) >= 3 else None)
    return out


def middle(poly):
    a, b = poly, np.roll(poly, -1, 0)
    w = a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]
    return ((a + b) * w[:, None]).sum(0) / (3 * w.sum())


def settle(fixed, free, hull, rng, stretch=1.2, rounds=3, limit=None):
    """Seeds for fitted stones: `fixed` ones stay, `free` ones spread out."""
    H = np.asarray(hull, float)
    lo, hi = H.min(0), H.max(0)
    fixed = np.asarray(fixed, float).reshape(-1, 2)
    p = rng.uniform(lo, hi, (free, 2))
    for _ in range(rounds):
        c = cells(np.concatenate([fixed, p]), H, stretch)
        p = np.array([middle(q) if q is not None else rng.uniform(lo, hi) for q in c[len(fixed):]])
        if limit is not None:
            p[:, 0] = np.minimum(p[:, 0], limit)
    return np.concatenate([fixed, p])


def masonry(polys, place, tones, rng, h=0.04, gap=0.007, sink=0.025, cut=None, mat='w_fit', shoulder=0.88, dome=1.18, uv=1.0, **kw):
    """Stones filling polygons on a surface: place(u, v, d) -> 3D, d outward.
    Along u = cut they are sliced flush, so that a mirror image completes them."""
    P, F, T, A = [], [], [], []
    for poly, tone in zip(polys, tones):
        if poly is None or len(poly) < 3:
            continue
        on = np.abs(poly[:, 0] - cut) < 1e-7 if cut is not None else np.zeros(len(poly), bool)
        c = middle(poly)
        if on.any():
            c = np.array([cut, poly[on, 1].mean()])
        size = math.sqrt(abs(np.cross(poly, np.roll(poly, -1, 0)).sum()) / 2)
        q, flat = [], []
        for i in range(len(poly)):                          # knock the corners off
            a, b, d = poly[i - 1], poly[i], poly[(i + 1) % len(poly)]
            if on[i]:
                q.append(b); flat.append(True)
                continue
            for e in (a, d):
                l = np.linalg.norm(e - b)
                q.append(b + (e - b) * min(0.28, 0.30 * size / max(l, 1e-6))); flat.append(False)
        q, flat = np.array(q), np.array(flat)
        n = len(q)
        k = 1 - gap * 2 / max(size, 0.02)
        hh = h * (0.72 + 0.56 * ((tone * 7.3) % 1)) * min(1.2, size / 0.15)
        i0 = len(P)
        for s, d, a_ in ((k, -sink, 0.0), (k * shoulder, hh, 1.0)):
            for r in c + (q - c) * s:
                P.append((r[0], r[1], d)); T.append(tone); A.append(a_)
        P.append((c[0], c[1], hh * dome)); T.append(tone); A.append(1.0)
        for i in range(n):
            j = (i + 1) % n
            if flat[i] and flat[j]:
                continue
            F.append((i0 + i, i0 + j, i0 + n + j, i0 + n + i))
            F.append((i0 + n + i, i0 + n + j, i0 + 2 * n))
    P = np.array(P)
    co = np.array([place(*r) for r in P])
    if cut is not None:
        edge = np.abs(P[:, 0] - cut) < 1e-7
        co[edge, 0] = cut
    p = Part(co, F, [P[list(f), :2] * uv + 5 for f in F], mat, aux=np.array(A), team=np.array(T), **kw)
    p.nrm = p.vertex_normals()
    if cut is not None:
        p.nrm[edge] = unit(p.nrm[edge] * (0, 1, 1))
    return p


def backing(stones, pts, faces, place, depth=-0.006, flip=False):
    """What is left of a wall of stones at the coarsest level: the flat face
    behind them, wearing the stones' own texels. Nearer levels hide it."""
    a = np.concatenate(stones.uv)
    lo, hi = a.min(0), a.max(0)
    pts = np.asarray(pts, float)
    uv = lo + (pts - pts.min(0)) / np.ptp(pts, axis=0) * (hi - lo)
    faces = [f[::-1] for f in faces] if flip else faces
    q = Part([place(u, v, depth) for u, v in pts], faces, [uv[list(f)] for f in faces], stones.mat, aux=1.0, team=np.median(stones.team) % 1)
    q.uid = stones.uid
    stones.set(lod=1)
    return q


def panel(hull, nu=1, nv=1):
    lo, hi = np.min(hull, 0), np.max(hull, 0)
    pts = [(lo[0] + (hi[0] - lo[0]) * i / nu, lo[1] + (hi[1] - lo[1]) * j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    at = lambda i, j: j * (nu + 1) + i
    return pts, [(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)) for j in range(nv) for i in range(nu)]


WALL_H = 1.04
WALL_EDGE = (0.08, 0.255, 0.42, 0.60, 0.775, 0.945)          # stones shared by both sides of a tile edge
WALL_TONE = (0.05, 0.45, 0.70, 0.22, 0.88, 0.36)


def wall_half(z):
    return 0.232 - 0.040 * np.asarray(z, float)


def grit_arm(rng):
    """The +X arm of the quartz wall, sliced exactly at x = 0.5."""
    out, H, x0 = [], WALL_H, 0.14
    hull = [(x0, -0.02), (0.5, -0.02), (0.5, H), (x0, H)]
    for sd in (-1, 1):
        s = settle([(0.5, z) for z in WALL_EDGE], 11, hull, rng, 1.25, 4, 0.36)
        tone = np.concatenate([WALL_TONE, rng.random(11)])
        polys = cells(s, hull, 1.25)
        if sd > 0:                                          # keep them anticlockwise from outside
            polys = [None if q is None else q[::-1] for q in polys]
        at = lambda u, v, d, sd=sd: (u, sd * (float(wall_half(v)) + d), v)
        out.append(masonry(polys, at, tone, rng, 0.034, cut=0.5))
        out.append(backing(out[-1], *panel(hull, 2, 3), lambda u, v, d, at=at: at(u, v, d + 0.012 * math.sin(v * 13) * (u < 0.45)), flip=sd > 0))
    w = float(wall_half(H)) + 0.022
    hull = [(x0, -w), (0.5, -w), (0.5, w), (x0, w)]
    s = settle([(0.5, -0.145), (0.5, 0.0), (0.5, 0.145)], 6, hull, rng, 1.0, 4, 0.37)
    out.append(masonry(cells(s, hull), lambda u, v, d: (u, v, H + d), np.concatenate([(0.30, 0.62, 0.30), rng.random(6)]), rng, 0.016, 0.006, 0.03, 0.5, shoulder=0.93, dome=1.0))
    out.append(backing(out[-1], *panel(hull, 1, 1), lambda u, v, d: (u, v, H + d)))
    a, b = float(wall_half(-0.03)), float(wall_half(H))
    prof = [(a, -0.03), (b, H), (-b, H), (-a, -0.03)]
    core = loft(np.array([[(x, y, z) for y, z in prof] for x in (0.0, 0.5)]), 'w_fit', closed=False, density=0.5)
    out.append(core.set(aux=0.0, team=0.3, lod=1))
    # Spilt soil at the foot, resin run out of the joints.
    end = lambda x: smooth((0.5 - x) / 0.12)
    py = np.array([-0.36, -0.29, -0.225, 0.225, 0.29, 0.36])
    pz = np.array([-0.02, 0.030, 0.085, 0.085, 0.030, -0.02])
    g = []
    for x in np.linspace(0.0, 0.5, 7):
        n = fbm(np.stack([np.full(6, x), py, 0 * py], 1), 8, 3, 7) * end(x)
        g.append(np.stack([np.full(6, x), py * (1 + 0.12 * n), pz * (1 + 0.7 * n)], 1))
    out.append(loft(np.array(g)[:, ::-1], 'w_bank', closed=False))
    for x, z, sd, k in ((0.31, 0.62, -1, 1.0), (0.41, 0.30, -1, 0.75), (0.34, 0.44, 1, 1.0), (0.42, 0.80, 1, 0.75)):
        y = sd * (float(wall_half(z)) + 0.016)
        out.append(ball((x, y, z), (0.034 * k, 0.022, 0.062 * k), 'amber', 8, 6).set(lod=1))
        out.append(ball((x + 0.008, y * 1.01, z - 0.068 * k), (0.015 * k, 0.015, 0.036 * k), 'amber', 6, 4).set(lod=0))
    return out


def drum(cx, rx, ry, H, rng, n, batter=0.03, h=0.036, top_n=8, paint=True):
    """Oval tower of fitted stones standing on the ground at (cx, 0)."""
    R = (rx + ry) / 2
    L = TAU * R
    hull = [(-L, -0.02), (2 * L, -0.02), (2 * L, H), (-L, H)]
    s = np.stack([rng.uniform(0, L, n), rng.uniform(0.05, H - 0.05, n)], 1)
    wrap = lambda s: np.concatenate([s, s - (L, 0), s + (L, 0)])
    for _ in range(4):
        s = np.array([middle(q) for q in cells(wrap(s), hull, 1.2)[:n]])
    at = lambda u, v, d: (cx + (rx - batter * v + d) * math.cos(u / R), (ry - batter * v + d) * math.sin(u / R), v)
    out = [masonry(cells(wrap(s), hull, 1.2)[:n], at, rng.random(n), rng, h)]
    uv = np.concatenate(out[0].uv) - 5
    lo, hi = uv.min(0), uv.max(0)                           # goes round once and a bit; the overlap tucks in behind
    us, vs = np.append(np.linspace(lo[0], lo[0] + L, 17), hi[0]), np.linspace(lo[1], hi[1], 3)
    faces = [(j * 18 + i, j * 18 + i + 1, j * 18 + i + 19, j * 18 + i + 18) for j in range(2) for i in range(17)]
    back = lambda u, v, d: at(u, v, d - 0.03 * (u > lo[0] + L + 1e-6))
    out.append(backing(out[0], [(u, v) for v in vs for u in us], faces, back))
    a = np.linspace(0, TAU, 20, endpoint=False)
    x1, y1 = rx - batter * H + 0.012, ry - batter * H + 0.012
    rim = np.stack([x1 * np.cos(a), y1 * np.sin(a)], 1)
    t = np.arange(top_n) * TAU / top_n + 0.25 + rng.normal(0, 0.06, top_n)
    s = np.concatenate([[(0.0, 0.0)], np.stack([0.68 * x1 * np.cos(t), 0.70 * y1 * np.sin(t)], 1)])
    tone = rng.random(top_n + 1)
    tone[0] = 2.7 if paint else tone[0]
    out.append(masonry(cells(s, rim), lambda u, v, d: (cx + u, v, H + d + 0.004), tone, rng, 0.022, 0.006, 0.03, shoulder=0.93, dome=1.05))
    out.append(backing(out[-1], rim, [tuple(range(20))], lambda u, v, d: (cx + u, v, H + d + 0.004)))
    ring = lambda k, z: np.stack([cx + (rx - batter * z) * k * np.cos(a), (ry - batter * z) * k * np.sin(a), np.full(20, z)], 1)
    out.append(loft(np.array([ring(1, -0.03), ring(1, H * 0.5), ring(1, H), ring(0, H)]), 'w_fit', density=0.45).set(aux=0.0, team=0.3, lod=1))
    return out


@asset('grit_wall', 'buildings')
def grit_wall():
    rng = np.random.default_rng(79)
    m = Model('grit_wall', tris=(7000, 2100, 540), ground=True)
    # Post: a round bastion, its middle stone wearing the player's colour.
    m.add(drum(0.0, 0.285, 0.285, 1.10, rng, 34, 0.022, 0.034, 7))
    m.add(props.soil([(0.43, -0.03), (0.35, 0.035), (0.27, 0.10), (0.20, 0.10)], 'w_soil', rng, 22, 5, 0.03, 8, floor=-0.03))
    arm = grit_arm(rng)
    for bit, deg in ARMS:
        m.add([q.copy().turn((0, 0, 1), deg).set(variant=bit) for q in arm])
    return m


# ------------------------------------------------------------------- Grit Gate

@asset('grit_gate', 'buildings')
def grit_gate():
    rng = np.random.default_rng(83)
    m = Model('grit_gate', tris=(19000, 5000, 1300), ground=True)
    X, H = 1.16, 1.72
    arm = grit_arm(rng)
    m.add([q.copy().move((1.0, 0, 0)) for q in arm], [q.copy().turn((0, 0, 1), 180).move((-1.0, 0, 0)) for q in arm])
    for s in (1, -1):
        m.add(drum(s * X, 0.300, 0.405, H, rng, 58))
        m.add(props.soil([(0.60, -0.03), (0.50, 0.04), (0.40, 0.11), (0.30, 0.11)], 'w_soil', rng, 26, 5, 0.03, 7, floor=-0.03).scale(0.80, 0.85, 1).move((s * (X - 0.02), 0, 0)))
        # Quartz points growing out of the crown, away from the gateway.
        for t, L, r in ((-62, 0.30, 0.050), (-20, 0.44, 0.068), (24, 0.36, 0.058), (66, 0.27, 0.046), (105, 0.20, 0.038), (-104, 0.21, 0.040)):
            o = polar(1, t) * (s, 1, 1)
            d = unit(v3(0, 0, 1) + o * 0.42)
            at = v3(s * X, 0, H - 0.05) + o * (0.225, 0.315, 0)
            m.add(crystal(at + d * L * 0.5, L * 1.1, r, rng, 'w_crystal', axis=d, density=1.3))
            m.add(crystal(at + d * L * 0.25 + o * 0.045, L * 0.6, r * 0.62, rng, 'w_crystal', axis=unit(d + o * 0.35)).set(lod=1))
        # Banners down both faces.
        for k in (1, -1):
            q = v3(s * X, k * 0.415, 1.52)
            m.add(twig(q + (-0.17, 0, 0), q + (0.17, 0, 0.01), 0.018, rng, 'w_twig_red', 0.02, segs=6))
            m.add(props.blade([q, q + (0, 0.045 * k, -0.34), q + (0, 0.050 * k, -0.68)], 0.52, 'petal_paint', 'petal', 0.12, 3, ripple=0.12, rng=rng).set(team=1.0))

    # Two beams carry the walk over the gate, a slot between them.
    Z = 1.33
    for k in (1, -1):
        m.add(twig((-1.02, 0.205 * k, 1.150), (1.02, 0.205 * k, 1.155), 0.082, rng, 'w_bitten', 0.012, 0.95, 9, 9, 0.05))
        lo, hi = (0.085, 0.330) if k > 0 else (-0.330, -0.085)
        box = [(hi, 1.20), (hi, Z), (lo, Z), (lo, 1.20)]
        m.add(loft(np.array([[(x, y, z) for y, z in box + box[:1]] for x in (-0.95, 0.95)]), 'w_fit', closed=False, density=0.45).set(aux=0.0, team=0.3, lod=1))
        hull = [(-0.93, lo - 0.012), (0.93, lo - 0.012), (0.93, hi + 0.012), (-0.93, hi + 0.012)]
        sd = settle([], 20, hull, rng, 1.0, 4)
        m.add(masonry(cells(sd, hull), lambda u, v, d: (u, v, Z + d), rng.random(20), rng, 0.020, 0.006, 0.03, shoulder=0.93, dome=1.0))
        m.add(backing(m.parts[-1], *panel(hull), lambda u, v, d: (u, v, Z + d)))
        hull = [(-0.93, 1.19), (0.93, 1.19), (0.93, Z), (-0.93, Z)]
        sd = settle([], 12, hull, rng, 1.0, 3)
        polys = cells(sd, hull)
        polys = [None if q is None else q[::-1] for q in polys] if k > 0 else polys
        m.add(masonry(polys, lambda u, v, d: (u, (0.330 + d) * k, v), rng.random(12), rng, 0.026, 0.006, 0.02))
        m.add(backing(m.parts[-1], *panel(hull), lambda u, v, d: (u, (0.330 + d) * k, v), flip=k > 0))
        for s in (1, -1):                                   # braces make an arch of it
            m.add(cane([(s * 0.86, 0.205 * k, 0.74), (s * 0.80, 0.205 * k, 0.96), (s * 0.60, 0.205 * k, 1.10)], [0.050, 0.046, 0.038], rng, 'w_twig', 7, 8))
            m.add(lash((s * 0.78, 0.205 * k, 1.155), (1, 0, 0), 0.090, rng, 4, 0.018, 12, 'w_cord_paint').set(team=1.0))
    # Guide posts and the gallows the gate is hauled up to.
    for s in (1, -1):
        m.add(twig((s * 0.880, 0, -0.05), (s * 0.880, 0, 2.36), 0.050, rng, 'w_twig', 0.008, 0.85, 8, 12, 0.05))
        m.add(binding((s * 0.880, 0, 2.27), (0, 0, 1), (1, 0, 0), 0.055, 0.062, rng, 3, 0.012))
    m.add(twig((-1.06, 0.01, 2.27), (1.06, 0.01, 2.275), 0.052, rng, 'w_bitten', 0.015, 0.9, 8, 12, 0.05))
    for x in (-0.40, 0.40):
        m.add(binding((x, 0.01, 2.272), (1, 0, 0), (0, 1, 0), 0.062, 0.062, rng, 4, 0.011))
        m.add(tube([(x, -0.052, 2.27), (x, -0.045, 1.8), (x, -0.02, 1.32)], [0.011], 'w_cord', 5, 5, close=False))
    m.add(pad(0.86, 0.48, 'w_soil', rng, 0.020, 3.2, 5, 28, 0.05, 0.4, 0.010, 7, density=0.8))

    # Portcullis: long thorns, points down, glued with resin at the crossings.
    m.bone('gate', 'root', (0, 0, 0))
    bars = []
    fang = [thorn(1.0, 0.040, h, 0.9, 7, 9, 'w_thorn_dark', flare=1.05, rng=rng, foot=True) for h in (0.0, 0.02)]
    xs = np.linspace(-0.735, 0.735, 9)
    for i, x in enumerate(xs):
        q = stand([fang[i % 2].copy()], (x, 0, 1.19), (0, 0, -1), (1 if i % 4 < 2 else -1, 0, 0), 1.165)
        for p in q:
            p.co[:, :2] = (p.co[:, :2] - (x, 0)) * 0.92 + (x, 0)
        bars += q
    for j, z in enumerate((0.36, 0.72, 1.06)):
        bars.append(twig((-0.815, 0.0, z), (0.815, 0.0, z + 0.006), 0.034 if j < 2 else 0.046, rng, 'w_twig_red' if j < 2 else 'w_bitten', 0.010, 0.92, 7, 10, 0.05))
        for i, x in enumerate(xs):
            bars.append(ball((x + rng.normal(0, 0.008), 0, z), (0.052, 0.056, 0.047 * rng.uniform(0.85, 1.2)), 'amber', 8, 6).set(lod=2 if j == 1 or i % 2 else 1))
    m.add([q.bind('gate') for q in bars])
    m.clip('open', 1.3, lambda P, t: P.shift('gate', z=key(t, (0, 0.0), (0.08, -0.012), (0.80, 1.06), (0.90, 1.02), (1.0, 1.03))), loop=False)
    m.point('door', (0, -0.6, 0.05))
    m.point('muzzle', (0, 0, 1.62))
    return m


# ----------------------------------------------------------------------- Spire
# Modelled as a distance field, the way termites build: columns of clay grown
# into one another, then vents, a mouth and balconies hollowed out of them.

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


class Field:
    """Signed distance sampled on a grid; meshed by Blender's own OpenVDB."""

    def __init__(self, lo, hi, h):
        self.lo, self.h = np.asarray(lo, float), h
        n = np.ceil((np.asarray(hi, float) - self.lo) / h).astype(int) + 1
        self.x, self.y, self.z = np.meshgrid(*[self.lo[i] + h * np.arange(n[i]) for i in range(3)], indexing='ij')
        self.d = np.full(tuple(n), 9.0)

    def noise(self, sx, sy, sz, octaves, seed):
        p = np.stack([self.x * sx, self.y * sy, self.z * sz], -1).reshape(-1, 3)
        return fbm(p, 1.0, octaves, seed).reshape(self.x.shape)

    def at(self, p):
        """Value at a point (trilinear)."""
        q = (np.asarray(p, float) - self.lo) / self.h
        i = np.clip(np.floor(q).astype(int), 0, np.array(self.d.shape) - 2)
        f = np.clip(q - i, 0, 1)
        c = self.d[i[0]:i[0] + 2, i[1]:i[1] + 2, i[2]:i[2] + 2]
        c = c[0] * (1 - f[0]) + c[1] * f[0]
        c = c[0] * (1 - f[1]) + c[1] * f[1]
        return float(c[0] * (1 - f[2]) + c[1] * f[2])

    def march(self, start, way, reach=6.0):
        """First surface point from outside along a ray."""
        p, way = np.asarray(start, float), unit(way)
        t = 0.0
        while t < reach:
            v = self.at(p + way * t)
            if v < 0.004:
                return p + way * t
            t += max(v * 0.7, 0.01)
        return p + way * reach

    def slope(self, p, e=0.05):
        return unit(v3(*[self.at(np.asarray(p) + d) - self.at(np.asarray(p) - d) for d in np.eye(3) * e]))

    def mesh(self):
        import openvdb
        g = openvdb.FloatGrid(9.0)
        g.copyFromArray(self.d.astype('f4'), tolerance=0.0)
        co, quads = g.convertToQuads(isovalue=0.0)
        return co.astype(float) * self.h + self.lo, quads.astype(int)


def unwrap(co, faces, angle=62, margin=0.0015):
    """Charts for a free-form mesh, by Blender's Smart UV Project, in tiles."""
    me = bpy.data.meshes.new('unwrap')
    me.from_pydata([tuple(c) for c in co], [], [tuple(int(i) for i in f) for f in faces])
    ob = bpy.data.objects.new('unwrap', me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.6, correct_aspect=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=False, shape_method='CONCAVE', margin_method='FRACTION', margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')
    n = len(me.loops)
    uv = np.empty(n * 2)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(n, 2)
    area = np.empty(len(me.polygons))
    me.polygons.foreach_get('area', area)
    start = np.empty(len(me.polygons), 'i4')
    total = np.empty(len(me.polygons), 'i4')
    me.polygons.foreach_get('loop_start', start)
    me.polygons.foreach_get('loop_total', total)
    out = [uv[a:a + k] for a, k in zip(start, total)]
    flat = sum(abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])) / 2 for q in out)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    k = math.sqrt(area.sum() / max(flat, 1e-9))
    return [q * k for q in out]


# base x, y, top x, y, height, base radius, top radius, radial stretch
COLUMNS = [
    (0.04, 0.16, 0.10, 0.10, 5.66, 1.02, 0.060, 1.0),
    (-0.74, 0.34, -0.52, 0.30, 4.35, 0.62, 0.120, 1.2), (0.78, 0.44, 0.62, 0.32, 3.95, 0.60, 0.115, 1.2),
    (0.08, 1.00, 0.10, 0.76, 4.05, 0.60, 0.120, 1.2), (-0.50, -0.55, -0.40, -0.42, 3.42, 0.52, 0.055, 1.2),
    (0.60, -0.48, 0.48, -0.38, 3.66, 0.52, 0.055, 1.2),
    (0.02, -1.00, 0.02, -0.74, 2.42, 0.60, 0.055, 1.1)]
for _a, _h, _r, _d in ((-126, 1.80, 0.34, 1.42), (-152, 2.40, 0.36, 1.45), (-178, 1.60, 0.36, 1.44), (157, 2.66, 0.38, 1.42), (131, 1.75, 0.36, 1.46), (104, 2.45, 0.38, 1.40),
                       (78, 1.66, 0.36, 1.44), (52, 2.72, 0.38, 1.44), (27, 1.80, 0.36, 1.46), (3, 2.55, 0.38, 1.42), (-24, 1.66, 0.35, 1.45), (-52, 2.24, 0.34, 1.42)):
    _c, _s = math.cos(math.radians(_a)), math.sin(math.radians(_a))
    COLUMNS.append((_d * _c, _d * _s, _d * 0.74 * _c, _d * 0.74 * _s, _h, _r, 0.045, 1.75))
CHIMNEYS = (1, 2, 3)                                        # open at the top, breathing spores
BALCONIES = ((-90, 1.62, 0.40), (-30, 2.62, 0.33), (-146, 2.42, 0.33), (32, 2.52, 0.33), (156, 2.86, 0.33), (92, 2.55, 0.35))
VENTS = ((-108, 2.55, 0.085), (-71, 2.95, 0.095), (-60, 1.42, 0.085), (-139, 1.30, 0.080), (-13, 0.95, 0.095), (-12, 3.05, 0.080), (-168, 1.95, 0.090), (180, 3.35, 0.085), (143, 1.62, 0.090),
         (118, 2.95, 0.085), (66, 1.95, 0.090), (62, 3.30, 0.085), (40, 1.50, 0.080), (14, 2.05, 0.080), (20, 4.05, 0.080), (150, 4.0, 0.080), (-118, 1.05, 0.075), (91, 1.30, 0.090))


def mound(h=0.040):
    """The clay body as a field, with the places where things are fixed to it."""
    f = Field((-2.05, -2.05, -0.16), (2.05, 2.05, 5.86), h)
    x, y, z = f.x, f.y, f.z
    team = np.zeros(x.shape)
    best = np.full(x.shape, 9.0)
    for i, (bx, by, tx, ty, H, rb, rt, st) in enumerate(COLUMNS):
        zc = np.clip(z, 0, H)
        s = zc / H
        cx, cy = bx + (tx - bx) * s ** 0.9, by + (ty - by) * s ** 0.9
        dx, dy = x - cx, y - cy
        if st > 1:                                          # buttresses run in towards the middle
            q = math.hypot(bx, by)
            ux, uy = bx / q, by / q
            a, b = dx * ux + dy * uy, -dx * uy + dy * ux
            dx, dy = np.where(a > 0, a, a / st), b
        r = rt + (rb - rt) * ((1 - s) ** (1.45 if i == 0 else 1.25)) + 0.05 * np.sin(s * 9 + i) * (1 - s) * s
        if i in CHIMNEYS:
            r = r + 0.030 * smooth((s - 0.90) / 0.05) - 0.012 * smooth((s - 0.985) / 0.015)
        d = np.sqrt(dx * dx + dy * dy + (z - zc) ** 2) - r
        near = d < best
        if i == 0:
            band = np.maximum(0.090 - np.abs(z - 5.02), 0.085 - np.abs(z - 3.60))
        elif i < 6:
            band = (0.032 - np.abs(s - 0.80)) * H
        else:
            band = np.full(x.shape, -1.0)
        band = np.clip(0.5 + band / 0.22, 0, 1)
        team = np.where(near, band, team)
        best = np.minimum(best, d)
        f.d = smin(f.d, d, 0.10 if i > 6 else 0.13)
    calm = smooth((z + 0.3) / 1.0)
    for i in CHIMNEYS:                                      # their throats are kept in repair
        _, _, tx, ty, H = COLUMNS[i][:5]
        calm = calm * (1 - 0.80 * smooth((z - H + 0.55) / 0.3) * np.exp(-((x - tx) ** 2 + (y - ty) ** 2) / 0.10))
    f.d += 0.105 * f.noise(3.4, 3.4, 0.30, 3, 3) * calm + 0.05 * f.noise(1.1, 1.1, 0.8, 2, 7) + 0.022 * f.noise(6.5, 6.5, 4.0, 3, 11)
    f.d += 0.045 * (np.clip(1 - np.abs(f.noise(5.2, 5.2, 0.28, 2, 23)) * 7, 0, 1) - 0.25) * calm      # rain has cut runnels
    P = v3

    # Balconies: swallow's nests of clay, a door behind each.
    spots = []
    axis = lambda t: P(0.05, 0.12, t)
    for deg, z0, R in BALCONIES:
        o = polar(1, deg)
        p = f.march(axis(z0) + o * 2.6, -o)
        c = p + o * R * 0.42
        spots.append((c, o, R, p))
    cups = np.full(x.shape, 9.0)
    for c, o, R, p in spots + [(P(0.095, 0.105, 4.42), None, 0.43, None)]:
        rho = np.hypot(x - c[0], y - c[1])
        dz = z - c[2]
        d = np.hypot(rho, np.minimum(dz, 0) * (0.62 if o is not None else 0.85)) - R - 0.02 * np.sin(np.arctan2(y - c[1], x - c[0]) * 7 + c[2] * 5) * (dz > -0.12)
        d = smax(d, dz, 0.035)
        d = smax(d, -smax(rho - (R - 0.080), -0.085 - dz, 0.03), 0.025)
        cups = np.minimum(cups, d)
    f.d = smin(f.d, cups, 0.055)
    for c, o, R, p in spots:
        q = np.stack([x - p[0], y - p[1], z - c[2] + 0.085], -1)
        a = q @ o
        b = q @ v3(-o[1], o[0], 0)
        w = np.hypot(b, np.maximum(q[..., 2] - 0.17, 0)) - 0.105
        f.d = smax(f.d, -smax(np.maximum(w, -q[..., 2] + 0.0), np.abs(a + 0.05) - 0.26, 0.03), 0.03)

    # Vents, each with a rolled lip.
    for deg, z0, r in VENTS:
        for turn in (0, 7, -7, 14, -14, 21, -21):           # a glancing hit would leave a handle in the air
            o = polar(1, deg + turn)
            p = f.march(axis(z0 - 0.15) + o * 2.6, unit(-o + (0, 0, 0.03)))
            n = unit(f.slope(p) * (1, 1, 0.5))
            if n @ o > 0.78:
                break
        else:
            continue
        q = np.stack([x - p[0], y - p[1], z - p[2]], -1)
        a = q @ n
        rho = np.sqrt(np.maximum((q ** 2).sum(-1) - a * a, 0))
        f.d = smin(f.d, np.hypot(rho - r * 1.25, a - 0.005) - r * 0.48, 0.045)
        f.d = smax(f.d, -smax(rho - r, np.abs(a) - 0.21, 0.03), 0.022)
    for i in CHIMNEYS:
        _, _, tx, ty, H, _, rt, _ = COLUMNS[i]
        f.d = smax(f.d, -smax(np.hypot(x - tx, y - ty) - rt * 0.74, H - 0.30 - z, 0.03), 0.035)

    # The gate: a round-headed tunnel with a heavy lip.
    arch = lambda r: np.hypot(x - 0.02, np.maximum(z - 0.40, 0)) - r
    f.d = smin(f.d, np.hypot(arch(0.47), y + 1.53) - 0.105, 0.07)
    f.d = smax(f.d, -smax(arch(0.355 + 0.07 * smooth((-y - 1.35) / 0.3)), y + 0.55, 0.12), 0.045)
    return f, team, spots


def drips(a, rng, n, lo, hi, wide):
    """How far wax has run down at each angle: round-ended tongues."""
    d = np.full(len(a), lo * 0.6)
    for c in (np.arange(n) + rng.uniform(0.2, 0.8, n)) * TAU / n:
        x = ((a - c + math.pi) % TAU - math.pi) / (wide * rng.uniform(0.65, 1.3))
        d = np.maximum(d, (lo + (hi - lo) * rng.random() ** 1.7) * np.clip(1 - x * x, 0, 1) ** 0.42)
    return soften_ring(d)


def soften_ring(d):
    return (np.roll(d, 1) + 2 * d + np.roll(d, -1)) / 4


def trim(co, faces, keep):
    """Drop faces and the points nobody uses any more."""
    faces = faces[keep]
    used = np.unique(faces)
    lut = np.full(len(co), -1)
    lut[used] = np.arange(len(used))
    return co[used], lut[faces], used


def cloth(top, out, L, W, rng, mat='silk_paint', rows=9, lean=0.12):
    """Long banner hanging from a bar, forked at the foot, stirring in the wind."""
    top, out = np.asarray(top, float), unit(out)
    side = unit(np.cross((0, 0, 1), out))
    ph = rng.uniform(0, 6)
    g = []
    for t in np.linspace(0, 1, rows):
        w = W * (1 - 0.18 * t) * np.linspace(-0.5, 0.5, 5)
        fork = 0.16 * L * (np.abs(np.linspace(-1, 1, 5)) - 0.5) * smooth((t - 0.6) / 0.4)
        wave = 0.05 * W * np.sin(t * 7 + ph + np.linspace(0, 1.4, 5)) + lean * L * t * 0.35
        g.append(top + side * w[:, None] + out * wave[:, None] - v3(0, 0, 1) * (t * L + fork)[:, None])
    p = sheet(np.array(g), mat)
    p.aux[:] = np.repeat(np.linspace(0, 0.8, rows) ** 1.3, 5)[:len(p.co)]
    p.team[:] = 1.0
    return p


def toadstool(at, h, r, rng, cap='cap_brown', lean=0.15, tilt=(0, 0, 0)):
    """Pale stalk, domed cap with a turned-in rim."""
    d = v3(rng.normal(0, lean), rng.normal(0, lean), 1) + tilt
    top = np.asarray(at, float) + d * h
    stalk = tube([at, at + d * h * 0.5 + (rng.normal(0, 0.02), 0, 0), top], [r * 0.30, r * 0.20, r * 0.18], 'stem_pale', 7, 6)
    prof = [(0.0, -0.10), (0.35, -0.16), (0.86, -0.20), (1.0, -0.12), (0.96, 0.08), (0.74, 0.34), (0.42, 0.50), (0.0, 0.58)]
    a = np.linspace(0, TAU, 14, endpoint=False)
    g = np.array([np.stack([r * k * np.cos(a), r * k * np.sin(a), np.full(14, r * z)], 1) for k, z in prof])
    dome = loft(g, cap)
    return [stalk, stand(dome, top, unit(d + rng.normal(0, 0.12, 3)))]


@asset('spire', 'buildings')
def spire():
    rng = np.random.default_rng(97)
    m = Model('spire', tris=(32000, 6500, 2100), size=2048, ground=True)
    f, team, spots = mound()
    co, quads = f.mesh()
    co, quads, _ = trim(co, quads, co[quads][:, :, 2].max(1) > -0.05)
    idx = np.clip(np.round((co - f.lo) / f.h).astype(int), 0, np.array(team.shape) - 1)
    body = Part(co, quads, unwrap(co, quads), 'w_mound', team=team[idx[:, 0], idx[:, 1], idx[:, 2]] * 1.0)
    m.add(body)
    base = pad(1.96, 1.96, 'w_court', rng, lambda x, y: 0.055 + 0.11 * smooth((1.90 - np.hypot(x, y)) / 0.35) * (1 - smooth((0.62 - np.abs(x)) / 0.2) * (y < 0)), 4.5, 16, 96, 0.03, 0.10, 0.03, floor=-0.012, density=0.62)
    m.add(base)
    ground = over(base)
    m.point('door', (0, -1.95, 0.05))
    m.point('light', (0.02, -1.62, 0.45), 1.8)
    for i in CHIMNEYS:
        _, _, tx, ty, H = COLUMNS[i][:5]
        m.point('spore', (tx, ty, H + 0.12), 0.22)

    # Thorns along every rim, a dyed cloth hung from each.
    kinds = [thorn(1, 0.10, h, 0.82, 6, 7, 'w_thorn_dark', flare=1.15, rng=rng, foot=True) for h in (0.08, 0.20, 0.30)]
    for i, (c, o, R, p) in enumerate(spots):
        a0 = math.degrees(math.atan2(o[1], o[0]))
        m.point('muzzle', c + o * R * 0.5 + (0, 0, 0.24))
        for k in range(9):
            t = a0 + (k - 4) * 28 + rng.uniform(-5, 5)
            u = polar(1, t)
            L = (0.40 if k % 2 == 0 else 0.29) * rng.uniform(0.92, 1.1)
            m.add(stand(kinds[k % 3].copy(), c + u * (R - 0.045) - (0, 0, 0.04), v3(0, 0, 1) + u * rng.uniform(0.18, 0.42), -u if k % 3 else u, L))
        W = 0.34 if i == 0 else 0.26
        q = c + o * (R + 0.035) + (0, 0, -0.055)
        side = v3(-o[1], o[0], 0)
        m.add(twig(q - side * W * 0.68, q + side * W * 0.68, 0.018, rng, 'w_twig_red', 0.02, segs=6))
        m.add(cloth(q - (0, 0, 0.012), o, 0.60 if i == 0 else 0.86, W, rng))
    top = v3(0.095, 0.105, 4.42)
    m.point('muzzle', top + (0, 0, 0.30))
    for k in range(15):
        t = 24 * k + rng.uniform(-4, 4)
        u = polar(1, t)
        m.add(stand(kinds[k % 3].copy(), top + u * 0.385 - (0, 0, 0.04), v3(0, 0, 1) + u * rng.uniform(0.20, 0.40), -u if k % 3 else u, (0.46 if k % 3 == 0 else 0.32) * rng.uniform(0.93, 1.07)))
    # Finial.
    tip = v3(COLUMNS[0][2], COLUMNS[0][3], COLUMNS[0][4])
    for k in range(5):
        u = polar(1, 72 * k)
        m.add(stand(kinds[k % 3].copy(), tip + u * 0.045 - (0, 0, 0.10), v3(0, 0, 1) + u * 0.42, -u, 0.34))
    m.add(twig(tip - (0, 0, 0.1), tip + (0.02, 0, 0.72), 0.026, rng, 'w_twig', 0.03, segs=6))
    m.add(pennant(tip + (0.02, 0, 0.70), 1.05, 0.30, 'silk_paint', (0.92, -0.35, 0), 0.34))
    for i, away in ((4, (-0.9, -0.4, 0)), (5, (0.9, -0.4, 0)), (3, (0.3, 0.95, 0))):
        _, _, tx, ty, H = COLUMNS[i][:5]
        q = v3(tx, ty, H)
        m.add(twig(q - (0, 0, 0.12), q + (0.01, 0, 0.52), 0.022, rng, 'w_twig', 0.03, segs=6))
        m.add(pennant(q + (0.01, 0, 0.50), 0.62, 0.21, 'silk_paint', away, 0.36))

    # Two stag jaws guard the gate, pebbles edge the way in.
    jaw = mandible(1.18, tooth=0.30, fork=0.20)
    for q in jaw:
        q.team[:] = 0
    for k, ps in ((-1, jaw), (1, flipped(jaw))):
        at = v3(k * 0.70 + 0.02, -1.70, -0.02)
        m.add(stand(clone(ps), at, (0.10 * k, -0.10, 1), (1, 0, 0)))
        m.add(wedge(at + (0, 0, 0.06), 0.085, rng, 6, 0.15, sink=0.45, lod=1))
    for k in (1, -1):
        for j in range(4):
            x, y = k * (0.40 + 0.03 * j), -1.93 + 0.13 * j
            q = stone(0.062, rng, ('w_grit', 'w_quartz')[j % 2], 6, 8, 5, 0.8)
            m.add(q.move(ground(x, y)[0] + (0, 0, 0.02)).set(lod=1))

    # Clumps of the fungus they farm, grown out of the foot of the walls.
    for deg, r0, n in ((-37, 1.73, 7), (-141, 1.73, 5), (64, 1.74, 6), (171, 1.75, 4)):
        c = polar(r0, deg)
        for j in range(n):
            q = c + polar(0.045 + 0.034 * j, 137.5 * j + deg)
            h = (0.40 - 0.042 * j) * rng.uniform(0.85, 1.1)
            cap = 0.055 + 0.19 * h
            tip_ = unit(q - c + (1e-3, 0, 0)) * 0.30 + polar(0.10, deg)
            m.add([p.set(lod=1) for p in toadstool(ground(q[0], q[1])[0] - (0, 0, 0.03), h, cap, rng, lean=0.05, tilt=tip_)])
    # Foxfire lights the passage.
    for x, y, h in ((-0.27, -1.10, 0.20), (-0.22, -0.92, 0.28), (0.31, -1.02, 0.24), (0.27, -0.84, 0.15)):
        m.add([p.set(lod=1) for p in toadstool((x, y, 0.02), h, 0.055, rng, 'lantern')])

    # Instar III: a hedge of great thorns round the foot, a second crown aloft,
    # trophies on the gate balcony, cloths on the buttresses.
    def extra(ps, v):
        return [q.set(variant=v) for q in parts(ps)]
    for k in range(34):
        t = -90 + 360 * (k + 0.5) / 34 + rng.uniform(-3, 3)
        if abs((t + 90 + 180) % 360 - 180) < 30:
            continue
        u = polar(1, t)
        q = ground(*(u * (1.70 + 0.05 * (k % 2)))[:2])[0]
        m.add(extra(stand([kinds[k % 3].copy()], q - (0, 0, 0.05), v3(0, 0, 0.9) + u * rng.uniform(0.30, 0.55), -u, rng.uniform(0.42, 0.62)), 16))
    for k in range(12):
        u = polar(1, 30 * k + 12)
        m.add(extra(stand([kinds[k % 3].copy()], top + u * 0.30 - (0, 0, 0.33), u + v3(0, 0, 0.30), (0, 0, 1), 0.44), 16))
    for i in range(7, 19, 2):
        _, _, tx, ty, H = COLUMNS[i][:5]
        q = v3(tx, ty, H)
        for k in range(4):
            u = polar(1, 90 * k + 20 * i)
            m.add(extra(stand([kinds[k % 3].copy()], q + u * 0.035 - (0, 0, 0.07), v3(0, 0, 1) + u * 0.40, -u, 0.30), 16))
    c, o, R, _ = spots[0]
    small = mandible(0.62, tooth=0.30, fork=0.20)
    for q in small:
        q.team[:] = 0
    for k, ps in ((-1, small), (1, flipped(small))):
        m.add(extra(stand(clone(ps), c + (k * (R + 0.02), 0.02, -0.06), (0.32 * k, -0.35, 1), (1, 0, 0)), 16))

    # Instar IV: quartz crowns the lesser pinnacles, gold wax runs from the
    # high balcony, amber lamps hang under the rest.
    for i in range(8, 19, 2):
        _, _, tx, ty, H = COLUMNS[i][:5]
        q = v3(tx, ty, H)
        for L, r, lean in ((0.44, 0.072, 0.0), (0.27, 0.046, 0.55), (0.24, 0.042, -0.6)):
            d = unit(v3(tx, ty, 0) * lean * 0.6 + (0, lean * 0.3, 1))
            m.add(crystal(q + d * (L * 0.16), L, r, rng, 'w_crystal', axis=d, density=0.8).set(variant=32))
    wax = []
    a = np.linspace(0, TAU, 72, endpoint=False)
    drip = drips(a, rng, 15, 0.06, 0.34, 0.17)
    for r, z, k in ((0.335, -0.075, 0.0), (0.365, 0.030, 0.0), (0.415, 0.052, 0.0), (0.462, 0.015, 0.0), (0.468, -0.06, 0.35), (0.452, -0.05, 0.85), (0.425, -0.06, 1.0), (0.375, -0.05, 0.9)):
        zz = z - drip * k
        rr = r - 0.62 * drip * k * 0.62
        wax.append(np.stack([top[0] + rr * np.cos(a), top[1] + rr * np.sin(a), top[2] + zz], 1))
    m.add(loft(np.array(wax)[::-1], 'w_gold', density=0.8).set(variant=32))
    for c, o, R, _ in spots:
        for k in (1, -1):
            u = polar(1, math.degrees(math.atan2(o[1], o[0])) + 52 * k)
            q = c + u * (R + 0.03) - (0, 0, 0.05)
            m.add(tube([q, q - (0, 0, 0.16)], [0.008], 'w_cord', 4, 2, close=False).set(variant=32))
            m.add(ball(q - (0, 0, 0.215), (0.050, 0.050, 0.068), 'amber', 10, 8).set(variant=32))
    return m


# --------------------------------------------------------------- Amber Monument
# The game draws resin as tinted glass that hides whatever is behind it, so the
# inclusion exists twice: as an insect inside the drop, seen while the monument
# is being raised, and as the picture of it that a lens of resin would throw on
# the surface towards the camera, which stands at azimuth -45.

TOWARDS, RIGHT = unit(v3(1, -1, 0)), unit(v3(1, 1, 0))
HEART = v3(0, 0, 2.20)                                      # where the insect hangs
DROP = [(0.0, 0.66), (0.50, 0.70), (1.00, 0.95), (1.37, 1.40), (1.54, 2.00), (1.49, 2.60), (1.24, 3.16), (0.86, 3.66), (0.50, 4.10), (0.27, 4.50), (0.14, 4.86), (0.07, 5.10), (0.0, 5.18)]
GLASS_UP, LENS = math.radians(48), 1.38                     # assumed camera height; how much the drop magnifies
BACK_UP = 30                                                # the insect leans back this much


def chord(s, hind):
    """Width of an old dragonfly's wing along its span, 0..1."""
    if hind:
        return curve([0, 0.10, 0.28, 0.60, 0.84, 0.95, 1.0], [0.34, 0.86, 1.0, 0.90, 0.70, 0.42, 0.04], s)
    return curve([0, 0.15, 0.40, 0.66, 0.86, 0.96, 1.0], [0.20, 0.42, 0.82, 1.0, 0.86, 0.50, 0.04], s)


def old_wing(root, deg, L, C, hind, right, bend=0.0, rows=24, cols=8):
    """Grid of points and its (span, chord) coordinates; X right, Y head, Z back."""
    s, c = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 1, cols), indexing='ij')
    a = math.radians(deg)
    k = 1 if right else -1
    out, fwd = v3(k * math.cos(a), math.sin(a), 0), v3(-k * math.sin(a), math.cos(a), 0)
    w = chord(s, hind) * C
    lead = 0.03 * np.sin(s * math.pi) - 0.05 * smooth((s - 0.82) / 0.18)
    lift = 0.10 * s - 0.16 * s ** 2.4 + 0.007 * np.cos(c * math.pi * 5) * (1 - s * 0.6) + bend * np.maximum(s - 0.6, 0) ** 1.5
    g = np.asarray(root) + out * (s * L)[..., None] + fwd * (lead - c * w)[..., None] + v3(0, 0, 1) * lift[..., None]
    return g, s, c


def veins(s, c, L, C, hind):
    """How opaque a wing is: membrane, long veins that fan out, a net between."""
    w = np.maximum(chord(s, hind) * C, 1e-3)
    at = [0.0, 0.07, 0.16, 0.29, 0.45, 0.63, 0.82, 1.0]
    fan = 0.62 + 0.38 * smooth(s * 2.4)
    line = [k * (fan if 0 < k < 1 else 1) + 0.014 * np.sin(s * 8 + 5 * k) * (0 < k < 1) for k in at]
    out = np.full(s.shape, 0.34) + 0.10 * np.sin(s * 11 + c * 6) * np.sin(s * 5)
    for k, q in enumerate(line):
        out = np.maximum(out, 0.95 * smooth(1.5 - np.abs(c - q) * w / (0.0075 if k < 2 else 0.0048)))
    for k in range(len(line) - 1):
        pitch = 0.030 + 0.006 * (k * 5 % 3)
        wob = 0.18 * np.sin(s * 40 + k * 3)
        t = np.abs((s * L / pitch + wob + k * 0.37) % 1 - 0.5) * pitch
        inside = (c > line[k]) & (c <= line[k + 1])
        out = np.maximum(out, 0.80 * inside * smooth(1.5 - t / 0.0032))
    spot = (s > 0.80) & (s < 0.89) & (c < 0.13)             # the dark cell near the tip
    return np.where(spot, 1.0, out)


def griffin():
    """An insect from before the flowers: great net-veined wings, a long body,
    legs still pushing at the resin. Returns parts and wings as (grid, s, c, args)."""
    dark, out = 'w_fossil', []
    turn = lambda p: p.turn((0, 0, 1), 90)                  # built along +X, head to +Y
    path = curve([0, 0.3, 0.65, 1.0], np.array([(-0.10, 0, 0.01), (-0.38, 0.012, 0.045), (-0.72, 0.055, 0.005), (-1.02, 0.02, -0.10)]), np.linspace(0, 1, 61))
    seg = np.linspace(0, 10, 61)
    r = curve([0, 1, 2.4, 6, 8.4, 9.3, 10], [0.052, 0.062, 0.047, 0.042, 0.052, 0.046, 0.022], seg) * (1 + 0.10 * (seg % 1.0) ** 2 - 0.05)
    tail = tube(path, r, dark, 14, 61, flat=0.9)
    part = np.concatenate([[0], np.repeat(seg, 14), [10]])
    back = np.concatenate([[0], np.tile(np.abs(np.cos(np.linspace(0, TAU, 14, endpoint=False))), 61), [0]])
    tail.team[:] = ((part % 1 > 0.1) & (part % 1 < 0.45)) * (part < 8.5) * smooth((back - 0.10) / 0.35)      # amber rings, broken along the back
    out.append(turn(tail))
    for k in (1, -1):
        out.append(turn(spike((-1.01, 0.02 + k * 0.010, -0.10), (-1.10, 0.02 + k * 0.035, -0.12), 0.012, dark, 5)))
    t = np.linspace(-1, 1, 15)
    q = np.linspace(0, TAU, 20, endpoint=False)
    chest = loft(np.array([np.stack([np.full(20, 0.03 + 0.165 * u), 0.098 * (1 - u * u) ** 0.45 * np.cos(q), 0.02 + 0.100 * (1 - u * u) ** 0.42 * np.sin(q) * (1 + 0.25 * (np.sin(q) > 0) * (1 - u) / 2)], 1) for u in t]), dark)
    side = np.abs(chest.co[:, 1])
    chest.team[:] = (side > 0.045) * (side < 0.085) * (chest.co[:, 2] > 0.03) * (np.abs(chest.co[:, 0] - 0.03) < 0.125)
    out.append(turn(chest))
    out.append(turn(ball((0.236, 0, 0.004), (0.048, 0.052, 0.050), dark, 12, 8)))
    out += [turn(ball((0.228, k * 0.050, 0.026), (0.050, 0.054, 0.052), 'w_fossil_eye', 16, 10)) for k in (1, -1)]
    legs_ = [((0.15, 0.05), (0.30, 0.17), (0.43, 0.12), (0.47, 0.17)), ((0.15, -0.05), (0.26, -0.20), (0.42, -0.24), (0.47, -0.21)),
             ((0.06, 0.07), (0.10, 0.27), (-0.06, 0.36), (-0.10, 0.42)), ((0.06, -0.07), (0.13, -0.26), (0.02, -0.40), (0.05, -0.46)),
             ((-0.05, 0.06), (-0.16, 0.21), (-0.36, 0.24), (-0.43, 0.20)), ((-0.05, -0.06), (-0.20, -0.18), (-0.36, -0.29), (-0.44, -0.27))]
    for q in legs_:
        z = (-0.05, 0.02, -0.10, -0.13)
        pts = [v3(x, y, h) for (x, y), h in zip(q, z)]
        out.append(turn(tube(pts, [0.017, 0.015, 0.010, 0.007], dark, 6, 13)))
        for u in np.linspace(0.45, 0.62, 4):                # comb of spines on the shin
            a, b = curve([0, 0.33, 0.7, 1], np.array(pts), [u, u + 0.04])
            d = unit(np.cross(b - a, (0, 0, 1)))
            out.append(turn(spike(a, a + d * 0.045 + (b - a) * 0.5, 0.0035, dark, 3, rings=2)))
    wings = []
    for right, hind, deg, L, C, bend in ((True, False, 17, 0.84, 0.215, 0.0), (False, False, 11, 0.84, 0.215, -0.5), (True, True, -10, 0.78, 0.275, 0.25), (False, True, -17, 0.78, 0.275, 0.0)):
        k = 1 if right else -1
        g, s_, c_ = old_wing((k * 0.045, -0.035 if hind else 0.075, 0.095), deg, L, C, hind, right, bend)
        w = sheet(g if right else g[:, ::-1], 'w_old_wing')
        w.aux[:] = 0
        out.append(w)
        wings.append((g, s_, c_, (L, C, hind)))
    return out, wings


def in_drop(p):
    """From the insect's frame (right, head, back) to its place in the resin."""
    a = math.radians(BACK_UP)
    n = TOWARDS * math.cos(a) + v3(0, 0, math.sin(a))
    up = np.cross(n, RIGHT)
    p = np.asarray(p, float)
    return HEART + p[..., :1] * RIGHT + (p[..., 1:2] + 0.30) * up + p[..., 2:3] * n


def soften(a, s):
    """Gaussian blur, s in pixels."""
    n = a.shape[0]
    f = np.fft.fftfreq(n)
    k = np.exp(-2 * (math.pi * s) ** 2 * f * f)
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k[:, None] * k[None, :]))


def portrait(n=896, half=1.02):
    """The insect as the camera would see it, lit from above. Two pictures:
    colour and cover of the body; wings, glow and shadow. Values are linear."""
    up = -TOWARDS * math.sin(GLASS_UP) + v3(0, 0, math.cos(GLASS_UP))
    eye = TOWARDS * math.cos(GLASS_UP) + v3(0, 0, math.sin(GLASS_UP))
    sun = unit(eye * 0.50 + up * 0.70 - RIGHT * 0.50)
    half_way = unit(sun + eye)
    color, body, wing, depth = np.zeros((n, n, 3)), np.zeros((n, n)), np.zeros((n, n)), np.full((n, n), -9.0)

    def fill(P, tri, paint):
        q = in_drop(P) - HEART
        uv = np.stack([(q @ RIGHT / half + 1) * n / 2 - 0.5, (q @ up / half + 1) * n / 2 - 0.5], -1)
        for t in tri:
            a, b, c = uv[t[0]], uv[t[1]], uv[t[2]]
            lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int), 0)
            hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1, n)
            det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            if abs(det) < 1e-9 or (hi <= lo).any():
                continue
            x, y = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
            w1 = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / det
            w2 = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det
            ok = (w1 >= -0.02) & (w2 >= -0.02) & (w1 + w2 <= 1.02)
            if ok.any():
                paint(y[ok], x[ok], np.stack([1 - w1 - w2, w1, w2], -1)[ok], t)

    ps, wings = griffin()
    for g, s, c, args in wings:
        P, S_, C_ = g.reshape(-1, 3), s.ravel(), c.ravel()
        m = np.arange(len(P)).reshape(s.shape)
        a, b, d, e = m[:-1, :-1].ravel(), m[1:, :-1].ravel(), m[1:, 1:].ravel(), m[:-1, 1:].ravel()

        def paint(y, x, w, t):
            wing[y, x] = np.maximum(wing[y, x], veins(w @ S_[t], w @ C_[t], *args))
        fill(P, np.concatenate([np.stack([a, b, d], 1), np.stack([a, d, e], 1)]), paint)
    for p in ps:
        if p.mat == 'w_old_wing':
            continue
        nrm = in_drop(p.vertex_normals()) - in_drop(np.zeros(3))
        far = (in_drop(p.co) - HEART) @ eye
        gem = p.mat == 'w_fossil_eye'

        def paint(y, x, w, t):
            z = w @ far[t]
            ok = z > depth[y, x]
            if not ok.any():
                return
            y, x, w, z = y[ok], x[ok], w[ok], z[ok]
            N = unit(w @ nrm[t])
            lit, face = np.clip(N @ sun, 0, 1), np.clip(N @ eye, 0, 1)
            shine = np.clip(N @ half_way, 0, 1)
            k = (w @ p.team[t])[:, None]
            base = v3(0.30, 0.065, 0.014) if gem else v3(0.115, 0.027, 0.007) * (1 - k) + v3(0.62, 0.27, 0.050) * k
            c = base * (0.24 + 1.15 * lit)[:, None] + v3(1.0, 0.66, 0.28) * (shine ** (60 if gem else 22) * (0.75 if gem else 0.34))[:, None]
            color[y, x] = c + v3(0.30, 0.085, 0.012) * ((1 - face) ** 3 * 0.35)[:, None]             # light leaking round the edge
            body[y, x], depth[y, x] = 1.0, z
        fill(p.co, p.tris(), paint)
    unit_ = n / (2 * half)
    a = soften(body, 0.9)
    rgb = np.stack([soften(color[..., i], 0.9) for i in range(3)], -1) / np.maximum(a, 0.02)[..., None]
    both = np.maximum(body, wing * 0.75)
    glow = soften(both, 0.17 * unit_)
    shadow = np.roll(soften(np.maximum(body, wing * 0.45), 0.026 * unit_), (-int(0.11 * unit_), int(0.075 * unit_)), (0, 1))
    return np.concatenate([rgb, a[..., None]], -1), np.stack([soften(wing, 0.6), glow, shadow, np.ones((n, n))], -1), half


def _amber(g):
    x, y, z = g.xyz()
    from instar.mats import S
    one, two, half = portrait()
    w1, w2 = g.noise(1.5, 3, 0.5, seed=1) - 0.5, g.noise(1.5, 3, 0.5, seed=2) - 0.5
    deep = ((x - y) * 0.70711).abs()
    u = (x + y) * 0.70711 + w1 * 0.16
    v = (z - float(HEART[2])) * math.cos(GLASS_UP) - deep * math.sin(GLASS_UP) + w2 * 0.16
    k = 0.5 / (LENS * half)
    at, got = g.vec(u * k + 0.5, v * k + 0.5), []
    for i, pic in enumerate((one, two)):
        img = bpy.data.images.new(f'inclusion{i}', pic.shape[1], pic.shape[0], alpha=True, float_buffer=True, is_data=True)
        img.alpha_mode = 'CHANNEL_PACKED'
        img.pixels.foreach_set(np.clip(pic, 0, 1).astype('f4').ravel())
        t = g.node('ShaderNodeTexImage', interpolation='Cubic', extension='CLIP')
        t.image = img
        g.link(at, t.inputs['Vector'])
        got.append(t)
    skin, body = S(g, got[0].outputs['Color']), S(g, got[0].outputs['Alpha'])
    sp = g.node('ShaderNodeSeparateColor')
    g.nt.links.new(got[1].outputs['Color'], sp.inputs[0])
    wing, halo, shadow = (S(g, sp.outputs[i]) for i in range(3))

    big = g.noise(0.75, 2, 0.5, 0.6, seed=11)
    flow = g.noise(1, 2.5, 0.5, 1.3, vec=g.stretch(1.0, 1.0, 2.2), seed=12)
    fine = g.noise(26, 4, 0.6, seed=13)
    h = (z - 0.66) / 4.4
    # Deep and brown where the resin is thick above, lit up from below and round the insect.
    lum = (0.62 - h) * 0.62 + (big - 0.5) * 1.15 + (flow - 0.5) * 0.55 + halo * 0.62 + 0.34 + z.step(3.9, 5.0) * 0.55
    pour = (flow * 2.2 + h * 1.9 + big).fract()                               # a skin formed between pours
    lum = lum - (pour * pour) * pour.step(1.0, 0.80) * 0.15
    col = g.ramp(lum, (0.02, '#8a3407'), (0.26, '#c96a12'), (0.50, '#eda035'), (0.76, '#fdca68'), (1.0, '#ffe9ae'))
    milk = (g.noise(1.3, 3, 0.55, 1.5, seed=14) - 0.55).step(0.0, 0.26) * (halo * 1.4).sat().inv() * 0.45
    col = g.mix(milk, col, '#ffe7b4')
    col = g.mix(shadow * 0.50, col, '#8f3c08')                                # its shadow, further in
    haze = col
    col = g.mix(wing * 0.80, col, g.mix(wing.step(0.42, 0.88), '#c0701c', '#4a1a04'))
    skin = g.mix((g.noise(34, 4, 0.65, seed=20) - 0.5).step(0.0, 0.25) * 0.35, skin, '#1c0702')
    col = g.mix(body.step(0.06, 0.90) * 0.98, col, g.mix(0.09, skin, haze))

    # Air: strings of bubbles; and the round golden stress cracks of old amber.
    c = g.cells(9.0, vec=g.pos(), rand=1.0)
    pick = (g.cells(9.0, out='Color', rand=1.0) - 0.80).step(0.0, 0.02) * g.noise(1.4, 3, seed=16).step(0.48, 0.60)
    size = 0.13 + (g.cells(9.0, out='Color', rand=1.0) * 37.0).fract() * 0.13
    c = c / size
    ring = c.step(1.05, 0.92) * c.step(0.60, 0.85) * pick
    col = g.mix(ring * 0.75, col, '#7c3308')
    col = g.mix(c.step(0.75, 0.35) * pick * 0.55, col, '#ffedbf')
    q = g.vec(x + w1 * 0.2, y + w2 * 0.2, z + w1 * 0.1)
    c = g.cells(1.45, vec=q, rand=1.0)
    pick = (g.cells(1.45, out='Color', vec=q, rand=1.0) - 0.60).step(0.0, 0.02) * (halo * 2.4).sat().inv()
    ray = g.noise(15, 3, 0.7, 3.0, seed=18).step(0.44, 0.60) * g.noise(1.9, 2, seed=19).step(0.40, 0.56)
    disc = c.step(0.24, 0.20) * c.step(0.02, 0.20) * pick
    col = g.mix(disc * ray * 0.75, col, '#fff0bd')
    dirt = (g.cells(21, out='Color') - 0.962).step(0.0, 0.01) * g.cells(21).step(0.24, 0.14)
    col = g.mix(dirt * 0.8, col, '#4a1d06')
    grub = (0.95 - z + (fine - 0.5) * 0.4).step(0.0, 0.35)
    ripple = g.noise(3.2, 2, 0.5, 0.5, seed=21)
    return dict(color=g.mix(grub * 0.35, col, '#8a4a18'), rough=(0.06 + (fine - 0.5) * 0.04 + grub * 0.3).max(0.05), height=big * 0.05 + ripple * 0.007, ao=0.30)


mats.define('w_amber', 'resin', _amber)
mats.chitin('w_fossil_raw', '#3a1206', '#0c0301', '#7a3512', rough=0.28, pits=0.0, mottle=0.6)
repaint('w_fossil', 'w_fossil_raw', lambda g, d: d.update(color=g.mix(g.attr('team').step(0.35, 0.65) * 0.8, d['color'], '#b27a2c')))
mats.eye('w_fossil_eye', '#2a0d05', '#7a3a10', facets=420)
mats.wing('w_old_wing', tint='#d29a3c', vein='#3a1503', cells=17, stretch=0.6)




def hexes(g, u, v, size):
    """Honeycomb in the plane: distance from the nearest wall (0 at the wall,
    1 in the middle) and a random number per cell."""
    k = 1.7320508
    u, v = u / size, v / size
    au, av = u.floor() + 0.5, (v / k).floor() * k + k / 2
    bu, bv = (u - 0.5).floor() + 1.0, (v / k - 0.5).floor() * k + k
    da = (u - au) * (u - au) + (v - av) * (v - av)
    db = (u - bu) * (u - bu) + (v - bv) * (v - bv)
    near = g.math('LESS_THAN', da, db)
    cu, cv = bu + (au - bu) * near, bv + (av - bv) * near
    x, y = (u - cu).abs(), (v - cv).abs()
    edge = x.max(x * 0.5 + y * (k / 2))
    n = g.node('ShaderNodeTexWhiteNoise', noise_dimensions='2D')
    g.link(g.vec(cu, cv), n.inputs['Vector'])
    from instar.mats import S
    return (0.5 - edge) * 2, S(g, n.outputs['Value'])


def _comb(g):
    """Comb of golden wax: open cells dark with depth, cells brimming with honey,
    cells sealed under a pale cap."""
    u, v = g.uv()
    n = g.noise(4, 5, 0.6, 0.8, seed=2)
    f = g.noise(60, 4, 0.65)
    d, who = hexes(g, u + (n - 0.5) * 0.05, v + (n - 0.5) * 0.05, 0.158)
    wall = d.step(0.30, 0.12)
    cap = g.math('GREATER_THAN', who + (n - 0.5) * 1.1, 0.58)
    honey = g.math('GREATER_THAN', who, 0.13) * cap.inv()
    wax = g.ramp(n + (f - 0.5) * 0.12, (0.30, '#8a4a0c'), (0.52, '#c4811f'), (0.75, '#e6b24b'))
    deep = g.mix(honey, '#43200a', g.ramp(n + d * 0.25 + (who * 7.0).fract() * 0.3, (0.3, '#7c3204'), (0.62, '#c56a0c'), (0.9, '#eda32a')))
    col = g.mix(wall.max(cap), deep, wax)
    col = g.mix(cap * d.step(0.25, 0.7) * 0.40, col, '#efd08a')
    col = g.mix((d - 0.18).abs().step(0.10, 0.0) * 0.45, col, '#5b2a06')
    col = g.mix(g.ao(0.14).step(0.25, 0.95).inv() * 0.6, col, '#3d1c05')
    height = wall * 0.030 + cap * (0.018 + d * 0.010) + honey * 0.010 + n * 0.012 + f * 0.0008
    return dict(color=col, rough=(0.42 - honey * wall.inv() * 0.32 + (f - 0.5) * 0.12).sat(), height=height, ao=0.22)


mats.define('w_comb', 'wax', _comb)


def _rock(g):
    """Clear quartz: smoky root, milky plumes, hardly any colour of its own."""
    _, t = g.span()
    v = g.noise(3.0, 3, 0.5, 1.5, seed=3)
    w = g.noise(7, 4, 0.6, 1.4, seed=6)
    f = g.noise(60, 3, 0.6)
    col = g.ramp(t * 0.85 + (v - 0.5) * 0.7, (0.02, '#6f5a3f'), (0.28, '#b6a98f'), (0.70, '#e4ddcc'), (1.0, '#f6f2e8'))
    plume = w.step(0.54, 0.74) * t.step(0.95, 0.35)
    col = g.mix(plume * 0.8, col, '#fffdf6')
    fl = (g.cells(2.6, 'DISTANCE_TO_EDGE').step(0.03, 0.0) * g.noise(3, 2, seed=8).step(0.5, 0.6))
    col = g.mix(fl * 0.5, col, '#fffaf0')
    _, vv = g.uv()
    lines = ((vv * 48 + v * 4).fract() - 0.5).abs().step(0.10, 0.0)
    return dict(color=col, rough=(0.07 + plume * 0.12 + f * 0.05 + t.step(0.18, 0.0) * 0.5).sat(), height=lines * 0.0005 + w * 0.004, ao=0.25)


mats.define('w_rock', 'resin', _rock)


def _honeylight(g):
    n = g.noise(6, 4, 0.6, 0.8, seed=2)
    return dict(color=g.ramp(n, (0.3, '#7a2c03'), (0.55, '#b85c0a'), (0.8, '#dd8a1c')), rough=0.3, height=n * 0.01)


mats.define('w_honeylight', 'glow', _honeylight)


def _shrine(g, d):
    x, y, z = g.xyz()
    n = g.noise(4, 5, 0.65, seed=11)
    f = g.noise(48, 5, 0.7, seed=4)
    r = (x * x + y * y) ** 0.5
    k = (r + (n - 0.5) * 0.10).step(2.30, 2.20)
    rake = ((r * 62 + (g.noise(1.6, 3, seed=6) - 0.5) * 9).sin() * 0.5 + 0.5) * r.step(1.55, 1.70)
    sand = g.ramp(f * 0.55 + n * 0.45, (0.3, '#8d6d45'), (0.55, '#b8955f'), (0.8, '#dcc194'))
    sand = g.mix(rake.inv() * 0.45, sand, '#6b4e2f')
    d['color'] = g.mix(k * 0.95, d['color'], sand)
    d['height'] = g.math('ADD', d['height'] * (k * 0.85).inv(), k * (rake * 0.014 + f * 0.003))


repaint('w_shrine', 'w_soil', _shrine)


def drop_r(z):
    pr = np.array(DROP)
    k = np.linspace(0, 1, 200)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    q = curve(s, pr, k * s[-1])
    return np.interp(z, q[:, 1], q[:, 0])


def amber_drop(rng, rows=58, segs=84):
    """The great drop: one long pour over many others, tip drawn out and bent."""
    pr = np.array(DROP)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    q = curve(s, pr, np.linspace(0, s[-1], rows))
    a = np.linspace(0, TAU, segs, endpoint=False) + math.radians(45)
    runs = [(20, 4.7, 2.55, 0.20, 0.075), (74, 4.6, 1.75, 0.16, 0.060), (118, 4.5, 3.05, 0.24, 0.085), (160, 4.6, 2.05, 0.17, 0.065), (206, 4.7, 2.75, 0.22, 0.080),
            (250, 4.5, 1.55, 0.17, 0.060), (338, 4.6, 3.25, 0.21, 0.075), (294, 4.5, 3.55, 0.18, 0.060)]
    g = []
    for r, z in q:
        o = np.stack([np.cos(a), np.sin(a), np.full(segs, z)], 1)
        w = 1 + 0.030 * fbm(o * (1.1, 1.1, 0.7), 1.0, 2, 5) * 2
        rr = r * w
        for deg, z0, z1, wide, thick in runs:               # later runs down its sides
            d = (a - math.radians(deg) - 0.16 * math.sin(z * 2.1 + deg) + math.pi) % TAU - math.pi
            head = math.exp(-((z - z1 - 0.16) / 0.20) ** 2)
            on = smooth((z - z1) / 0.16) * (1 - smooth((z - z0 + 0.8) / 0.8))
            rr = rr + thick * on * (0.62 + 0.55 * head) * np.exp(-(d * max(r, 0.25) / (wide * (0.72 + 0.35 * head))) ** 2 * 1.1) * min(1, r * 2)
        lip = 3.02 + 0.30 * np.sin(a * 2 + 0.7) + 0.16 * np.sin(a * 5 + 2)     # and a last coat over the top
        rr = rr + 0.045 * smooth((z - lip) / 0.10) * min(1, r * 1.6)
        bend = 0.34 * smooth((z - 3.7) / 1.9) ** 1.3 * 1.6
        g.append(np.stack([rr * np.cos(a) + RIGHT[0] * -bend, rr * np.sin(a) + RIGHT[1] * -bend, np.full(segs, z)], 1))
    return loft(np.array(g), 'w_amber', density=0.85)


CLAWS = (-15, -75, 45, 105, 165, 225)                       # none stands before the picture, at -45


def prong(rng, k):
    """A root that has closed round the drop, like the claw that holds a gem.
    Built in the plane of +X; returns its parts and its middle line."""
    z = np.array([-0.10, 0.00, 0.16, 0.55, 1.10, 1.70, 2.25, 2.72, 3.00])
    rad = np.array([0.05, 0.10, 0.165, 0.150, 0.125, 0.105, 0.082, 0.055, 0.020])
    r = np.array([2.44, 2.28, 2.05, 1.90, 1.78, 0, 0, 0, 0])
    r[5:] = drop_r(z[5:]) + rad[5:] * (1.5, 1.05, 0.75, 0.6)
    y = 0.07 * np.sin(z * 2.3 + 2.1 * k) + 0.24 * smooth((z - 2.3) / 0.7) * (1 if k % 2 else -1)
    path = np.stack([r, y, z], 1)
    out = [cane(path, rad, rng, 'w_root', 10, 34)]
    t = np.linspace(0.14, 0.86, 26)
    c = curve(np.linspace(0, 1, 9), path, t)
    _, S, U = frames(c)
    a = t * 2.1 * TAU * (1 if k % 2 else -1) + 2 * k
    w = np.interp(t, np.linspace(0, 1, 9), rad) + 0.022
    out.append(cane(c + (np.cos(a) * w)[:, None] * S + (np.sin(a) * w)[:, None] * U, [0.052, 0.045, 0.036, 0.016], rng, 'w_twig_mossy', 6, 30))
    for q, L in ((1, 0.62), (-1, 0.50)):                    # feet
        out.append(cane([(2.00, 0, 0.20), (2.13, q * L * 0.38, 0.11), (2.20, q * L * 0.74, 0.02), (2.22, q * L, -0.06)], [0.10, 0.075, 0.050, 0.020], rng, 'w_root', 7, 10))
    out.append(cane([(1.90, 0.05, 0.60), (2.04, -0.10, 0.80), (2.10, -0.16, 1.05), (2.05, -0.10, 1.24)], [0.045, 0.034, 0.024, 0.008], rng, 'w_root', 6, 10))
    return out, path


@asset('amber_monument', 'buildings')
def amber_monument():
    rng = np.random.default_rng(2024)
    m = Model('amber_monument', tris=(32000, 6500, 2100), size=2048, ground=True)
    m.add(amber_drop(rng))
    ps, _ = griffin()
    for p in ps:
        p.co = in_drop(p.co)
        m.add(p.set(lod=0, density=0.6))
    m.point('light', (0, 0, 2.3), 5)

    base = pad(2.44, 2.44, 'w_shrine', rng, lambda x, y: 0.04 + 0.05 * smooth((2.3 - np.hypot(x, y)) / 0.3), 3.2, 14, 96, 0.025, 0.10, 0.02, density=0.55)
    m.add(base)
    ground = over(base)

    # A cup of comb under the drop, wax run over its rim, some cells alight.
    prof = np.array([(1.74, 0.0), (1.73, 0.14), (1.68, 0.34), (1.58, 0.56), (1.45, 0.76), (1.33, 0.92), (1.25, 1.02)])
    wobble = lambda a: 1 + 0.025 * np.sin(a * 3 + 1) + 0.018 * np.sin(a * 7)
    ring = lambda r, z, a: np.stack([r * wobble(a) * np.cos(a), r * wobble(a) * np.sin(a), np.broadcast_to(z, a.shape)], 1)
    a = np.linspace(0, TAU, 96, endpoint=False)
    cup_ = loft(np.array([ring(r, z, a) for r, z in prof]), 'w_comb', density=0.8)
    m.add(cup_)
    girth, tall = np.concatenate(cup_.uv).max(0)
    size, k3 = 0.158, math.sqrt(3)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    cells_ = [(u * size, v * size * k3) for u in np.arange(1.5, girth / size - 1) for v in (0.5, 1.5, 2.5, 3.5)] + [(u * size, v * size * k3) for u in np.arange(1.0, girth / size - 1) for v in (1.0, 2.0, 3.0)]
    lamp = None
    for i in rng.permutation(len(cells_))[:46]:
        u, v = cells_[i]
        if v > tall * 0.80:
            continue
        r, z = curve(along, prof, np.array([v / tall * along[-1]]))[0]
        th = u / girth * TAU
        o = unit(v3(math.cos(th), math.sin(th), 0.45))
        h = np.arange(6) * TAU / 6 + TAU / 12
        if lamp is None:
            rim = np.stack([np.cos(h), np.sin(h), 0 * h], 1) * size * 0.45
            lamp = loft(np.array([rim, rim * 0.72 + (0, 0, 0.012), np.repeat([[0, 0, 0.016]], 6, 0)]), 'w_honeylight', aux=0.25)
        m.add(stand(lamp.copy(), ring(r, z, np.array([th]))[0] + o * 0.006, o, unit(np.cross((0, 0, 1), o))))
    a = np.linspace(0, TAU, 168, endpoint=False)
    drip = drips(a, rng, 27, 0.06, 0.52, 0.095)
    wax = []
    for r, z, k in ((1.06, 1.02, 0), (1.14, 1.10, 0), (1.22, 1.125, 0), (1.30, 1.09, 0), (1.345, 1.02, 0.12), (1.37, 0.97, 0.45), (1.39, 0.95, 0.82), (1.375, 0.94, 1.0), (1.30, 0.95, 1.0)):
        zz = z - drip * k
        slope = np.interp(-zz, -prof[::-1, 1], prof[::-1, 0])
        rr = r if k == 0 else slope + (0.050 if k < 1 else 0.030 if r > 1.35 else -0.03) + 0.022 * (k in (0.45, 0.82)) * smooth((drip - 0.1) / 0.2)
        wax.append(ring(rr, zz, a))
    m.add(loft(np.array(wax)[::-1], 'w_gold', density=0.7))

    # Six roots hold it; a plaited hoop ties them.
    kinds = [prong(rng, k) for k in range(2)]
    for i, deg in enumerate(CLAWS):
        ps, path = kinds[i % 2]
        for p in clone(ps):
            m.add(p.turn((0, 0, 1), deg))
        for z, r, n, w, mat in ((0.98, 0.140, 3, 0.030, 'w_cord'), (1.93, 0.108, 4, 0.034, 'w_cord_paint')):
            j = np.interp(z, path[:, 2], np.arange(len(path)))
            q = np.array([np.interp(j, np.arange(len(path)), path[:, c]) for c in range(3)])
            d = np.array([np.interp(j + 0.3, np.arange(len(path)), path[:, c]) for c in range(3)]) - q
            m.add(lash(q, d, r + 0.010, rng, n, w, 12, mat).set(team=1.0 if mat != 'w_cord' else 0.0).turn((0, 0, 1), deg))
        side = 1 if i % 2 else -1
        rib = pennant(q + (0.11, 0.03 * side, 0.02), 0.95, 0.17, 'silk_paint', (0.72, 0.60 * side, 0), 0.62, 1.1, 12)
        m.add(rib.turn((0, 0, 1), deg))
    for k in range(3):
        m.add(ringlet(drop_r(1.36) + 0.135, 1.36, 0.030, rng, 'w_withy_red', 11, 0.052, 0.01, 5, 132, k * TAU / 3))

    # Sepals dyed in the colours of the colony; the gap towards the camera
    # stays open, as the front of the shrine.
    sepal = props.blade([(1.20, 0, 0.86), (1.48, 0, 1.05), (1.71, 0, 1.40), (1.86, 0, 1.76), (2.05, 0, 2.05), (2.32, 0, 2.20)], 1.55, 'petal_paint', 'beech', 0.20, 4, ripple=0.10, rng=rng)
    sepal.team[:] = 1.0
    for i in range(1, 6):
        m.add(sepal.copy().turn((0, 0, 1), -45 + 60 * i))

    # Quartz stands between the roots.
    shapes = [crystal((0, 0, L * 0.40), L, r, rng, 'w_rock', axis=(0, 0, 1)) for L, r in ((1.62, 0.185), (1.18, 0.140), (0.84, 0.100), (0.52, 0.068))]
    for i in range(6):
        for j, (kind, da, r, out_, along) in enumerate(((0, 15, 1.90, 0.40, 0.16), (1, -14, 1.92, 0.46, -0.22), (2, 7, 2.02, 0.66, 0.02), (2, 22, 2.00, 0.55, 0.40), (3, -21, 2.05, 0.70, -0.40), (3, 11, 2.16, 0.90, 0.20), (3, -7, 2.10, 0.80, -0.25), (2, -18, 1.84, 0.30, -0.10), (3, 1, 2.14, 1.00, 0.10))):
            t = -45 + 60 * i + da * (1 if i % 2 else -1) + rng.uniform(-3, 3)
            u, w = polar(1, t), polar(1, t + 90)
            s_ = rng.uniform(0.82, 1.12)
            m.add(stand(shapes[kind].copy().turn((0, 0, 1), rng.uniform(0, 360)), u * r - (0, 0, 0.05), v3(0, 0, 1) + u * out_ + w * along * (1 if i % 2 else -1), u, s_).set(lod=2 if kind < 2 else 1))

    # A kerb of pebbles round the raked sand, moss on the feet of the roots.
    kerb = [stone(1.0, rng, mat, 6, 8, 5, 0.75) for mat in ('w_quartz', 'w_grit', 'w_quartz', 'w_grit')]
    for q in kerb:
        q.uv = [u * 0.08 for u in q.uv]
    n = 58
    for i in range(n):
        t = 360 * i / n + rng.uniform(-1.5, 1.5)
        q = polar(2.33 + rng.uniform(-0.02, 0.02), t)
        m.add(kerb[int(rng.integers(4))].copy().turn((0, 0, 1), rng.uniform(0, 360)).scale(rng.uniform(0.062, 0.098)).move(ground(q[0], q[1])[0] + (0, 0, 0.025)).set(lod=1))
    for i, deg in enumerate(CLAWS):
        for da, r, k in ((6, 2.02, 0.12), (-9, 2.10, 0.08)):
            q = polar(r, deg + da * (1 if i % 2 else -1))
            m.add(moss(ground(q[0], q[1])[0], k, rng, lod=1))
    return m


# ---------------------------------------------------------------- flying bits

@asset('boulder_shard', 'props')
def boulder_shard():
    """What is left of a dung boulder after it lands: a chip with a bit of the
    trodden rind on one side, broken and full of straw on the others."""
    rng = np.random.default_rng(12)
    m = Model('boulder_shard', tris=(300, 150, 60), size=256)
    b = ball((0, 0, 0), 1, 'w_dung', 14, 9)
    cut = [(v3(0.2, 0.1, -1), 0.30), (v3(1, 0.3, 0.1), 0.62), (v3(-0.7, 0.8, -0.2), 0.58), (v3(-0.4, -1, 0.1), 0.66), (v3(0.7, -0.6, -0.5), 0.60)]
    for n, k in cut:
        n = unit(n)
        b.co = b.co - np.outer(np.maximum(b.co @ n - k, 0) * 0.94, n)
    b.co = (b.co + 0.09 * fbm(b.co, 2.2, 3, 4)[:, None] * unit(b.co)) * (0.086, 0.072, 0.070)
    b.uv = [u * 0.08 for u in b.uv]
    b.move(0, 0, 0.012 - b.co[:, 2].min() - 0.012)
    m.add(b)
    P, N, _ = b.sample(7, rng, lambda p, n: n[:, 2] < 0.6)
    for p, n in zip(P, N):
        d = unit(n + rng.normal(0, 0.5, 3))
        m.add(tube([p - d * 0.012, p + d * rng.uniform(0.018, 0.038)], [0.0032, 0.0024], 'w_straw', 4, 2).set(lod=1))
    return m
