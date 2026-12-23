"""Cuts the trailer: takes, titles, windows and logo become one film.

    python tools/trailer/edit.py                     the whole picture  -> build/film/picture.mkv
    python tools/trailer/edit.py --only 640-900,2500-2600   only the parts with these pictures again
    python tools/trailer/edit.py --stills 60,1350    single pictures    -> build/film/edit_NNNN.jpg
    python tools/trailer/edit.py --sheet 32          every 32nd picture -> build/film/sheet_NN.jpg
    python tools/trailer/edit.py --cut               only build/film/cut.json, for the mixer
    python tools/trailer/edit.py --mux [--crf 16] [--rate 20] [--out name.mp4]
                                                     picture and sound  -> build/film/instar-trailer.mp4,
                                                     never more than `rate` million bits a second
    python tools/trailer/edit.py --art               docs/trailer.jpg and the picture that links to the game show

30 pictures a second, 112.5 beats a minute: a beat is 16 pictures, a bar 64.
"""
import functools
import json
import math
import multiprocessing as mp
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FILM = os.path.join(ROOT, 'build', 'film')
W, H, FPS, LENGTH = 1920, 1080, 30, 3008

# ---------------------------------------------------------------- the cut
# (picture at which it starts, take, first picture of the take, how loud its own sounds are)
SHOTS = [
    (0, 'eye', 0, 0.8), (128, 'trail', 0, 0.9), (256, 'timber', 0, 1.0), (352, 'haul', 4, 0.9), (384, 'rise', 0, 0.7), (512, 'kingdom', 0, 0.6),
    (640, 'formic_a', 0, 0.8), (704, 'formic_b', 0, 0.8), (768, 'elytran_a', 0, 0.8), (832, 'elytran_b', 0, 0.8),
    (896, 'vespine_a', 0, 0.8), (960, 'vespine_b', 0, 0.8), (1024, 'mantid_a', 0, 0.8), (1088, 'mantid_b', 0, 1.0),
    (1152, 'standoff', 0, 0.7), (1216, 'face_red', 0, 0.8), (1248, 'face_blue', 0, 0.8),
    (1280, 'charge_red', 0, 1.0), (1300, 'charge_blue', 0, 1.0), (1320, 'closing', 0, 1.0), (1340, None, 0, 0),
    (1344, 'clash', 0, 1.0), (1408, 'thick', 8, 1.0), (1440, 'volley', 14, 1.0), (1472, 'dive', 26, 1.0), (1504, 'boil', 14, 1.0), (1536, 'rollers', 27, 1.0), (1568, 'reap', 14, 1.0),
    (1600, 'titan', 4, 0.9), (1664, 'duel', 8, 0.9), (1728, 'siege', 0, 1.0), (1792, 'glow', 20, 0.9), (1824, 'heart', 16, 0.9),
    (1856, 'legs', 2, 1.0), (1872, 'dive', 6, 1.0), (1888, 'thick', 32, 1.0), (1904, 'charge_red', 24, 1.0), (1920, 'fall', 0, 1.0),
    (1984, 'play_colony', 6, 0.6), (2048, 'play_front', 6, 0.8), (2080, 'play_dive', 2, 0.8), (2112, 'windows', 0, 0.0),
    (2176, 'play_front', 48, 0.5), (2192, 'play_colony', 46, 0.5), (2208, 'play_dive', 56, 0.5),
    (2224, 'face_red', 30, 0.0), (2228, 'vespine_a', 40, 0.0), (2232, 'mantid_a', 40, 0.0), (2236, 'face_blue', 28, 0.0),
    (2240, 'everything', 0, 1.0), (2496, None, 0, 0), (2500, 'logo', 0, 0.0), (2880, 'spider', 0, 1.0), (2990, None, 0, 0),
]
# Blows: a flash, a push of the picture towards us, a shake. (at, flash, push, shake)
BLOWS = [(320, 0.10, 0.0, 0.0), (512, 0.35, 0.03, 0), (640, 0.55, 0.05, 6), (672, 0.0, 0.02, 7), (768, 0.35, 0.05, 6), (784, 0.35, 0.04, 9), (896, 0.45, 0.05, 6), (1024, 0.45, 0.05, 6), (1120, 0.25, 0.04, 8),
         (1280, 0.12, 0.03, 4), (1300, 0.0, 0.03, 4), (1320, 0.0, 0.03, 4), (1344, 1.0, 0.09, 16), (1408, 0.10, 0.03, 6), (1440, 0.10, 0.03, 5), (1472, 0.10, 0.03, 5), (1504, 0.10, 0.03, 5), (1536, 0.10, 0.03, 5),
         (1568, 0.10, 0.03, 5), (1600, 0.55, 0.06, 10), (1664, 0.40, 0.05, 8), (1728, 0.60, 0.05, 10), (1760, 0.20, 0.04, 12), (1792, 0.12, 0.03, 4), (1824, 0.12, 0.03, 4), (1856, 0.12, 0.04, 6),
         (1872, 0.10, 0.04, 6), (1888, 0.10, 0.04, 6), (1904, 0.10, 0.04, 6), (1920, 0.25, 0.04, 8), (1984, 0.45, 0.03, 0), (2048, 0.40, 0.03, 0), (2080, 0.12, 0.0, 0), (2112, 0.35, 0.0, 0),
         (2176, 0.35, 0.05, 10), (2192, 0.35, 0.05, 10), (2208, 0.45, 0.06, 14), (2224, 0.0, 0.03, 0), (2228, 0.0, 0.03, 0), (2232, 0.0, 0.03, 0), (2236, 0.0, 0.03, 0), (2240, 0.80, 0.06, 12), (2952, 0.0, 0.0, 0)]
# Takes are 16:9, the first acts 2.39:1. How many pixels lower than the middle the wide frame
# sits (138 at most): at the beginning and at the end of a shot, or at given pictures of it.
# Then how much light is added.
FRAME = {'eye': (138, 138), 'trail': (30, 10), 'haul': (96, 84), 'rise': (30, -110), 'formic_a': [(0, 104), (9, 104), (17, 6), (27, 6), (37, 100), (64, 110)], 'elytran_a': [(0, 104), (10, 124), (19, -4), (64, 26)], 'elytran_b': (-10, 84), 'vespine_a': (64, 74), 'mantid_a': (120, 132), 'mantid_b': (112, 100),
         'standoff': (40, 40), 'face_red': (64, 64), 'face_blue': (118, 118), 'charge_red': (80, 80), 'charge_blue': (76, 76)}
LIGHT = {'elytran_a': 1.2, 'spider': 1.12}
# Black before and after: (first, last, from, to)
FADES = [(0, 26, 0, 1), (376, 384, 1, 1), (632, 640, 1, 0.0), (1140, 1152, 1, 0), (1152, 1170, 0, 1), (1974, 1984, 1, 0.0), (2866, 2880, 1, 0), (2880, 2900, 0, 1)]

SERIF, ITALIC, BOLD, SANS, SEMI = [os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts', f) for f in ('pala.ttf', 'palai.ttf', 'palab.ttf', 'segoeui.ttf', 'seguisb.ttf')]
GOLD = ((1.0, 0.985, 0.94), (1.0, 0.80, 0.50))
AMBER = np.array([1.0, 0.60, 0.20], 'f4')
RED, BLUE, YELLOW, PINK = (0.90, 0.20, 0.14), (0.30, 0.42, 1.0), (1.0, 0.76, 0.16), (1.0, 0.42, 0.78)

# Words: at, until, text and how they are set.
TITLES = [
    dict(at=24, to=118, text='IN-ENGINE FOOTAGE', font=SEMI, size=19, y=1010, track=0.34, look='small'),
    dict(at=146, to=250, text='BENEATH THE LEAVES', size=88, y=540),
    dict(at=520, to=636, text='KINGDOMS RISE', size=104, y=540),
    dict(at=1158, to=1214, text='ONE FOREST FLOOR', size=84, y=540),
    dict(at=1219, to=1279, text='NO ROOM FOR TWO', size=84, y=790),
    dict(at=1984, to=2016, text='RAISE A COLONY', size=112, y=560, look='hit'),
    dict(at=2048, to=2078, text='COMMAND THE SWARM', size=112, y=560, look='hit'),
    dict(at=2112, to=2142, text='2–8 PLAYERS', size=118, y=540, look='hit'),
    dict(at=2144, to=2176, text='BROWSER TO BROWSER', size=104, y=540, look='hit'),
    dict(at=1990, to=2176, text='ACTUAL GAMEPLAY', font=SEMI, size=19, y=1046, x=1700, track=0.30, look='small'),
    dict(at=2176, to=2192, text='NO INSTALL.', size=220, y=540, look='stab'),
    dict(at=2192, to=2208, text='NO GAME SERVERS.', size=176, y=540, look='stab'),
    dict(at=2208, to=2224, text='NO MERCY.', size=250, y=540, look='stab'),
    dict(at=2606, to=2880, text='Kingdoms of the Leaf Litter', font=ITALIC, size=58, y=700, track=0.05, look='quiet'),
    dict(at=2688, to=2880, text='PLAY FREE IN YOUR BROWSER', size=62, y=838),
    dict(at=2712, to=2880, text='samg-coder.github.io/instar', font=SEMI, size=36, y=914, track=0.05, look='quiet'),
    dict(at=2736, to=2880, text='Every model, texture, sound and note in this trailer was made by code.  Cinematic scenes were rendered in the game’s own WebGPU engine.', font=SANS, size=19, y=1012, track=0.02, look='small'),
]
for start, name, motto, tint in [(640, 'FORMIC LEAGUE', 'Many small hands', RED), (768, 'ELYTRAN ORDER', 'Slow to anger, slower to die', BLUE), (896, 'VESPINE COURT', 'Strike, vanish, strike again', YELLOW), (1024, 'MANTID SYNOD', 'Patience, then one blow', PINK)]:
    TITLES += [dict(at=start + 6, to=start + 64, text='THE', size=28, y=796, x=150, align='left', track=0.5, look='side', tint=tint),
               dict(at=start + 9, to=start + 64, text=name, size=80, y=862, x=146, align='left', track=0.16, look='side', tint=tint),
               dict(at=start + 70, to=start + 122 - (26 if start == 1024 else 0), text=motto, font=ITALIC, size=54, y=872, track=0.04, look='quiet')]

clamp = lambda x, a=0.0, b=1.0: min(max(x, a), b)


def smooth(x):
    x = clamp(x)
    return x * x * (3 - 2 * x)


def ease_out(x, k=3):
    return 1 - (1 - clamp(x)) ** k


def screen(a, b):
    """Light added to light, without ever burning out hard."""
    return 1 - (1 - a) * (1 - np.clip(b, 0, 1))


# ---------------------------------------------------------------- reading takes
class Reader:
    """The pictures of a take in order, from a given one on."""

    def __init__(self, take, first):
        self.take, self.next = take, first
        pick = f"select='gte(n,{first})',scale=in_range=full:in_color_matrix=bt709:out_range=full:flags=accurate_rnd+full_chroma_int"
        self.size = (960, 540) if take.startswith('play_eye') else (W, H)
        self.p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', os.path.join(FILM, 'takes', take + '.mkv'), '-vf', pick, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-'], stdout=subprocess.PIPE, bufsize=1 << 24)
        self.last = None

    def read(self, k):
        size = self.size[0] * self.size[1] * 3 * 2
        while self.next <= k:
            b = self.p.stdout.read(size)
            self.next += 1
            if len(b) < size:
                break                                       # past the end: hold the last picture
            self.last = b
        if self.last is None:
            raise RuntimeError(f'{self.take} has no picture {k}')
        return np.frombuffer(self.last, '<u2').reshape(self.size[1], self.size[0], 3).astype('f4') / 65535

    def close(self):
        self.p.kill()
        self.p.stdout.close()
        self.p.wait()


class Shelf:
    """Open takes. Pictures are asked for in order, so each is read once."""

    def __init__(self):
        self.open = {}

    def get(self, key, take, k):
        r = self.open.get(key)
        if r is None or r.take != take or r.next > k + 1 or r.next < k - 40:
            if r:
                r.close()
            r = self.open[key] = Reader(take, k)
        return r.read(k)

    def close(self):
        for r in self.open.values():
            r.close()
        self.open.clear()


def shot_at(f):
    i = max(i for i, s in enumerate(SHOTS) if s[0] <= f)
    return i, SHOTS[i]


# ---------------------------------------------------------------- moving the whole picture
def warp(a, zoom=1.0, dx=0.0, dy=0.0):
    """Scale around the middle and shift, with fractions of pixels."""
    if abs(zoom - 1) < 1e-4 and abs(dx) < 0.05 and abs(dy) < 0.05:
        return a
    w, h = W / zoom, H / zoom
    x0, y0 = clamp((W - w) / 2 - dx, 0, W - w), clamp((H - h) / 2 - dy, 0, H - h)
    return np.stack([np.asarray(Image.fromarray(a[..., c]).resize((W, H), Image.BICUBIC, box=(x0, y0, x0 + w, y0 + h))) for c in range(3)], -1)


def scaled(a, w, h, how=Image.BILINEAR):
    return np.stack([np.asarray(Image.fromarray(a[..., c]).resize((w, h), how)) for c in range(a.shape[2])], -1)


def bloom(a, floor=0.6, size=5, amount=0.5, tint=(1.0, 0.86, 0.66)):
    s = scaled(np.maximum(a - floor, 0), W // 8, H // 8, Image.BOX)
    s = gaussian_filter(s, (size, size, 0)) + 0.6 * gaussian_filter(s, (size * 3, size * 3, 0))
    return screen(a, scaled(s, W, H) * np.array(tint, 'f4') * amount / (1 - floor))


# ---------------------------------------------------------------- words
@functools.lru_cache(None)
def face(path, size):
    return ImageFont.truetype(path, size)


@functools.lru_cache(4096)
def glyph(path, size, ch):
    """A letter twice as large as needed, with room to be blurred: mask, left edge, baseline."""
    f, pad = face(path, size * 2), 60
    l, t, r, b = f.getbbox(ch, anchor='ls')
    im = Image.new('L', (max(r - l, 1) + 2 * pad, max(b - t, 1) + 2 * pad))
    ImageDraw.Draw(im).text((pad - l, pad - t), ch, font=f, fill=255, anchor='ls')
    return im, l - pad, t - pad


@functools.lru_cache(None)
def spacing(path, size, text):
    f = face(path, size * 2)
    return [f.getlength(text[i:i + 2]) - f.getlength(text[i + 1:i + 2]) if i + 1 < len(text) else f.getlength(text[i]) for i in range(len(text))]


@functools.lru_cache(8)
def veil(x, y, rx, ry):
    ys, xs = np.mgrid[0:H, 0:W].astype('f4')
    return np.exp(-(np.abs((xs - x) / rx) ** 3 + ((ys - y) / ry) ** 2))[..., None]


def words(a, f, t):
    """Set one title into picture `a`."""
    age, left = f - t['at'], t['to'] - f
    look, path, size, text = t.get('look', 'card'), t.get('font', SERIF), t['size'], t['text']
    n = len(text)
    track = t.get('track', 0.20) * size * 2
    grow = {'card': 0.0011, 'hit': 0.0010, 'stab': 0.004, 'quiet': 0.0004, 'side': 0.0006, 'small': 0}[look]
    adv = spacing(path, size, text)
    room = (W - 2 * (110 if look == 'stab' else 150)) * 2
    if sum(adv) + track * (n - 1) > room and look in ('stab', 'hit', 'card'):     # nothing runs off the picture
        fit = room / (sum(adv) + track * (n - 1))
        size, track = int(size * fit), track * fit
        adv = spacing(path, size, text)
    drift = 90 * (1 - math.exp(-age / 90))                  # letters drift apart, but not for ever
    zoom, track = 1 + grow * drift, track * (1 + {'card': 0.0035, 'side': 0.002}.get(look, 0) * drift)
    if look == 'stab':
        zoom *= 1 + 0.45 * math.exp(-age / 1.6)
    if look == 'hit':
        zoom *= 1 + 0.22 * math.exp(-age / 1.9)
    wide = sum(adv) + track * (n - 1)
    reach = int(wide * zoom / 2) + 240 if look != 'stab' else W * 2 - 40
    tall = int(size * 2 * 1.5 * (1.6 if look == 'stab' else 1)) + 200
    layer = Image.new('L', (min(2 * reach, W * 2 * 2), tall))
    cx, base = layer.width / 2, tall / 2 + size * 2 * 0.35
    x = -wide / 2
    order = np.random.default_rng(n * 77 + size).permutation(n)
    acc = np.zeros((tall, layer.width), 'f4')
    for i, ch in enumerate(text):
        if ch != ' ':
            if look in ('stab', 'hit'):
                p, soft = 1.0, max(0.0, 7 - 4 * age)
            else:
                # Letters come out of the dark one after the other.
                delay = {'card': 0.9 * order[i], 'side': 0.7 * i, 'quiet': 0.35 * i, 'small': 0}[look]
                p = smooth((age - delay) / {'card': 15, 'side': 9, 'quiet': 12, 'small': 14}[look])
                soft = (1 - p) * (16 if look != 'small' else 0)
            if p > 0:
                m, l, top = glyph(path, size, ch)
                if soft > 0.3:
                    m = m.filter(ImageFilter.GaussianBlur(float(soft)))
                gx, gy = cx + (x + l) * zoom, base + top * zoom + (1 - p) * 10 * (look == 'card')
                gw, gh = max(int(round(m.width * zoom)), 1), max(int(round(m.height * zoom)), 1)
                ix, iy = math.floor(gx), math.floor(gy)
                m = m.transform((gw + 2, gh + 2), Image.AFFINE, (1 / zoom, 0, -(gx - ix) / zoom, 0, 1 / zoom, -(gy - iy) / zoom), Image.BICUBIC)
                x0, y0, x1, y1 = max(ix, 0), max(iy, 0), min(ix + m.width, layer.width), min(iy + m.height, tall)
                if x1 > x0 and y1 > y0:
                    acc[y0:y1, x0:x1] += np.asarray(m, 'f4')[y0 - iy:y1 - iy, x0 - ix:x1 - ix] / 255 * p
        x += adv[i] + track
    acc = np.minimum(acc[:tall // 2 * 2, :layer.width // 2 * 2], 1)
    m = acc.reshape(acc.shape[0] // 2, 2, acc.shape[1] // 2, 2).mean((1, 3))
    # Going again: a quick fade, stabs are simply cut.
    out = 1.0 if look == 'stab' else smooth(left / {'small': 14, 'quiet': 12}.get(look, 9))
    if t['to'] in (2880, 1279):
        out = 1.0
    h, w = m.shape
    px = t.get('x', W / 2)
    left_edge = int(round(px - (w / 2 - wide * zoom / 4))) if t.get('align') == 'left' else int(round(px - w / 2))
    top = int(round(t['y'] - (base / 2 - size * 0.35)))
    x0, y0, x1, y1 = max(left_edge, 0), max(top, 0), min(left_edge + w, W), min(top + h, H)
    if x1 <= x0 or y1 <= y0:
        return a
    # The picture steps back while there is something to read.
    if look in ('card', 'side', 'quiet') and t['at'] < 1984:
        s = smooth(age / 14) * smooth(left / 9)
        mid = px + wide / 4 if t.get('align') == 'left' else px
        a = a * (1 - {'card': 0.62, 'side': 0.5, 'quiet': 0.55}[look] * s * veil(round(mid), round(t['y'] - 0.1 * size), wide / 4 * 1.35 + 90, size * 2.1 + 60))
    # The halo needs more room than the letters.
    m = m[y0 - top:y1 - top, x0 - left_edge:x1 - left_edge] * out
    ys, xs = np.mgrid[y0:y1, x0:x1].astype('f4')
    v = np.clip((ys - (t['y'] - size * 0.42)) / (size * 0.84), 0, 1)[..., None]
    color = np.array(GOLD[0], 'f4') * (1 - v) + np.array(GOLD[1], 'f4') * v
    part = a[y0:y1, x0:x1]
    if look == 'small':
        return put(a, x0, y0, x1, y1, part * (1 - m[..., None] * 0.62) + np.array((0.95, 0.90, 0.80), 'f4') * m[..., None] * 0.62)
    if look in ('card', 'side', 'hit', 'stab'):
        # A gleam that runs over the letters.
        run = (age - {'card': 26, 'side': 14, 'hit': 4, 'stab': 1}[look]) / {'card': 46, 'side': 30, 'hit': 30, 'stab': 16}[look]
        at = px + ((run - 0.5) * (wide * zoom / 2 * 1.5) if t.get('align') != 'left' else run * wide * zoom / 2)
        color = color * (1 + 0.55 * np.exp(-((xs + (ys - t['y']) * 0.5 - at) / (size * 1.1)) ** 2))[..., None]
    far = gaussian_filter(m, size * 0.32, truncate=3)
    near = gaussian_filter(m, 4)
    dark = np.clip(far * 1.5, 0, 1)[..., None] * {'hit': 0.75, 'stab': 0.6}.get(look, 0.5)
    glow = (far[..., None] * 0.55 + near[..., None] * 0.22) * np.array(t.get('tint', AMBER), 'f4') * (0.9 if look in ('hit', 'stab') else 0.7)
    part = screen(part * (1 - dark), glow)
    return put(a, x0, y0, x1, y1, part * (1 - m[..., None]) + np.minimum(color, 1.15) * m[..., None])


def put(a, x0, y0, x1, y1, b):
    a[y0:y1, x0:x1] = b
    return a


# ---------------------------------------------------------------- eight browsers, one match
def layout(n):
    """Middle and width of each of n windows."""
    if n <= 4:
        return [(530, 262, 690), (1390, 818, 690), (1390, 262, 690), (530, 818, 690)][:n]
    return [(270 + 460 * i, 250 if j == 0 else 830, 420) for j in range(2) for i in range(4)]


BIRTH = {0: 0, 1: 0, 2: 16, 3: 16, 4: 32, 5: 32, 6: 32, 7: 32}
PLACE = {2: [0, 1], 4: [0, 1, 2, 3], 8: [1, 6, 2, 5, 0, 3, 4, 7]}


@functools.lru_cache(None)
def frame_mask(w, h, r):
    m = Image.new('L', (w * 4, h * 4))
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w * 4 - 1, h * 4 - 1), r * 4, fill=255)
    return np.asarray(m.resize((w, h), Image.LANCZOS), 'f4') / 255


def windows(shelf, k, f):
    n = 2 if k < 16 else 4 if k < 32 else 8
    before = {2: 2, 4: 2, 8: 4}[n]
    u = ease_out((k % 16 if k < 48 else 16) / 9)
    ys, xs = np.mgrid[0:H, 0:W].astype('f4')
    r = np.hypot((xs - W / 2) / W, (ys - H / 2) / H)
    a = (np.array((0.115, 0.062, 0.030), 'f4') * np.clip(1.25 - 1.7 * r, 0.1, 1)[..., None]).astype('f4')
    now, then = layout(n), layout(before)
    spots = {}
    for i in range(n):
        x, y, w = now[PLACE[n][i]]
        if i < before and n != before:
            x0, y0, w0 = then[PLACE[before][i]]
            x, y, w = x0 + (x - x0) * u, y0 + (y - y0) * u, w0 + (w - w0) * u
            on = 1.0
        else:
            on = ease_out((k - BIRTH[i]) / 7)
            w = w * (0.72 + 0.28 * on)
        spots[i] = (x, y, w, on)
    # Everybody talks to everybody: threads of light, with sparks running along.
    net = Image.new('L', (W // 2, H // 2))
    d = ImageDraw.Draw(net)
    for i in spots:
        for j in spots:
            if j > i:
                p, q = spots[i], spots[j]
                s = int(150 * min(p[3], q[3]))
                d.line((p[0] / 2, p[1] / 2, q[0] / 2, q[1] / 2), fill=s, width=2)
    net = np.asarray(net, 'f4') / 255
    spark = np.zeros_like(net)
    for i in spots:
        for j in spots:
            if i != j:
                p, q = spots[i], spots[j]
                s = ((f * 0.045 + (i * 7 + j * 3) * 0.137) % 1)
                x, y = (p[0] + (q[0] - p[0]) * s) / 2, (p[1] + (q[1] - p[1]) * s) / 2
                if 0 <= int(x) < W // 2 and 0 <= int(y) < H // 2:
                    spark[int(y), int(x)] += 60 * min(p[3], q[3])
    light = net * 0.55 + gaussian_filter(net, 7) * 1.6 + gaussian_filter(spark, 1.6) * 0.9 + gaussian_filter(spark, 7) * 1.5
    light = np.asarray(Image.fromarray(light).resize((W, H), Image.BILINEAR))
    a = screen(a, light[..., None] * AMBER)
    for i, (x, y, w, on) in spots.items():
        w = int(round(w / 2)) * 2
        bar = max(int(w * 0.036), 12)
        h = int(round(w * 9 / 16))
        x0, y0 = int(round(x - w / 2)), int(round(y - (h + bar) / 2))
        shot = shelf.get(('w', i), f'play_eye{i}', k)
        win = np.empty((h + bar, w, 3), 'f4')
        win[bar:] = scaled(shot, w, h, Image.LANCZOS)
        win[:bar] = (0.16, 0.115, 0.078)
        top = Image.new('RGB', (w * 2, bar * 2), (41, 29, 20))
        d = ImageDraw.Draw(top)
        for q, c in enumerate(((236, 106, 94), (244, 190, 79), (98, 196, 84))):
            d.ellipse((bar * (0.7 + q * 1.0), bar * 0.66, bar * (0.7 + q * 1.0) + bar * 0.62, bar * 1.28), fill=c)
        d.rounded_rectangle((w * 0.5, bar * 0.36, w * 1.5, bar * 1.64), bar * 0.5, fill=(24, 16, 11))
        if bar >= 14:
            d.text((w, bar), 'samg-coder.github.io/instar', font=face(SANS, int(bar * 0.95)), fill=(214, 190, 150), anchor='mm')
        win[:bar] = np.asarray(top.resize((w, bar), Image.LANCZOS), 'f4') / 255
        m = frame_mask(w, h + bar, 9)[..., None] * on
        X0, Y0, X1, Y1 = max(x0 - 40, 0), max(y0 - 30, 0), min(x0 + w + 40, W), min(y0 + h + bar + 50, H)
        yy, xx = np.mgrid[Y0:Y1, X0:X1].astype('f4')
        dx, dy = np.maximum(np.maximum(x0 - xx, xx - x0 - w), 0), np.maximum(np.maximum(y0 + 14 - yy, yy - y0 - h - bar - 8), 0)
        a[Y0:Y1, X0:X1] *= 1 - (0.7 * on * np.exp(-(dx ** 2 + dy ** 2) / 420))[..., None]
        cx0, cy0, cx1, cy1 = max(x0, 0), max(y0, 0), min(x0 + w, W), min(y0 + h + bar, H)
        mm, ww = m[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0], win[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0]
        a[cy0:cy1, cx0:cx1] = a[cy0:cy1, cx0:cx1] * (1 - mm) + ww * mm
    return a


# ---------------------------------------------------------------- the word in amber
@functools.lru_cache(3)
def amber(k):
    """Picture `k` of tools/trailer/logo.py, its colours multiplied with alpha."""
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(FILM, 'logo', f'{k:04d}.png'), '-f', 'rawvideo', '-pix_fmt', 'rgba64le', '-'], stdout=subprocess.PIPE, check=True)
    a = np.frombuffer(p.stdout, '<u2').reshape(-1, W, 4).astype('f4') / 65535
    a[..., :3] *= a[..., 3:]
    return a


def lettering(k):
    """Late in the reveal only every fourth picture exists. In between the camera has come a
    little closer: both neighbours are brought to the same distance and mixed."""
    if k <= 184:
        return amber(k)
    lo = k // 4 * 4
    if lo == k:
        return amber(k)
    away = lambda f: 15.6 - 0.0046 * (f - 60)
    out = 0
    for s, share in ((lo, 1 - (k - lo) / 4), (lo + 4, (k - lo) / 4)):
        z = away(s) / away(k)
        a = amber(s)
        w, h = W / z, H / z
        out = out + share * np.stack([np.asarray(Image.fromarray(a[..., c]).transform((W, H), Image.AFFINE, (1 / z, 0, (W - w) / 2, 0, 1 / z, (H - h) / 2), Image.BICUBIC)) for c in range(4)], -1)
    return np.clip(out, 0, 1)


@functools.lru_cache(None)
def motes():
    r = np.random.default_rng(12)
    n = 120
    return dict(x=r.uniform(0, W, n), y=r.uniform(0, H, n), z=r.uniform(0.3, 1.6, n) ** 1.6, vx=r.normal(0.25, 0.5, n), vy=r.uniform(-0.9, -0.15, n), p=r.uniform(0, 6.28, n), w=r.uniform(0.02, 0.09, n))


def honey(rgb):
    """Thick amber swallows red and turns olive: back to honey, leaving the white and the blue alone."""
    k = np.clip((np.minimum(rgb[..., 0], rgb[..., 1]) - rgb[..., 2]) / (rgb.max(-1) + 1e-4) * 1.6, 0, 1)
    rgb[..., 1] -= k * np.maximum(rgb[..., 1] - 0.61 * rgb[..., 0], 0) * 0.85
    rgb[..., 2] *= 1 - 0.45 * k
    return rgb


def logo(shelf, k, f):
    """`k` counts from picture 2500; the light goes on at 60."""
    a4 = lettering(min(k, 380))
    rgb, al = honey(a4[..., :3].copy()), a4[..., 3:]        # rgb has been multiplied with alpha
    lit = smooth((k - 60) / 3)
    flash = math.exp(-(k - 60) / 10) if k >= 60 else 0
    ys, xs = np.mgrid[0:H, 0:W].astype('f4')
    # A glint runs over the word before the last line comes.
    if 140 < k < 200:
        band = (xs + 0.42 * (ys - 515) - (150 + 1650 * smooth((k - 144) / 48))) / 75
        rgb = screen(rgb, rgb * (np.exp(-band ** 2) * 1.5 + np.exp(-(band / 3.2) ** 2) * 0.35)[..., None])
    r2 = ((xs - W / 2) / 900) ** 2 + ((ys - 515) / 380) ** 2
    beat = sum(math.exp(-((k - b) / 5.0) ** 2) for b in (16, 23, 44, 51))
    back = np.exp(-r2 * 1.6) * (0.16 * lit + 0.55 * flash + 0.03 * beat)
    bg = back[..., None] * np.array((1.0, 0.52, 0.17), 'f4')
    # Shafts of light: the bright parts of the word, drawn out from the middle.
    small = scaled(rgb, W // 4, H // 4, Image.BOX)
    ray = np.maximum(small - 0.25, 0)
    cx, cy = W / 8, 505 / 4
    # Each round doubles their number; the farther out, the fainter.
    for s, w in [(1.016 ** 2 ** i, 0.955 ** 2 ** i) for i in range(6)]:
        im = np.stack([np.asarray(Image.fromarray(ray[..., c]).transform((W // 4, H // 4), Image.AFFINE, (1 / s, 0, cx - cx / s, 0, 1 / s, cy - cy / s), Image.BILINEAR)) for c in range(3)], -1)
        ray = (ray + im * w) / (1 + w) * 1.05
    rays = scaled(gaussian_filter(ray, (1.6, 1.6, 0)), W, H) * np.array((1.0, 0.62, 0.26), 'f4')
    bg = screen(bg, rays * (0.55 * lit + 2.2 * flash))
    out = bg * (1 - al) + rgb
    # Dust in the light.
    m = motes()
    dust = np.zeros((H // 2, W // 2), 'f4')
    for i in range(len(m['x'])):
        x, y = (m['x'][i] + m['vx'][i] * k * m['z'][i]) % W, (m['y'][i] + m['vy'][i] * k * m['z'][i]) % H
        rad = 1.1 + 2.6 * abs(m['z'][i] - 0.8)
        amp = (0.5 + 0.5 * math.sin(k * m['w'][i] + m['p'][i])) * 0.55 / (0.7 + rad * 0.5) * math.exp(-(((x - W / 2) / 950) ** 2 + ((y - 520) / 460) ** 2))
        X, Y, R = x / 2, y / 2, int(rad * 2 + 3)
        i0, i1, j0, j1 = max(int(X) - R, 0), min(int(X) + R + 1, W // 2), max(int(Y) - R, 0), min(int(Y) + R + 1, H // 2)
        if i1 > i0 and j1 > j0:
            yy, xx = np.mgrid[j0:j1, i0:i1]
            dust[j0:j1, i0:i1] += amp * np.clip(rad + 0.7 - np.hypot(xx - X, yy - Y), 0, 1)
    dust = np.asarray(Image.fromarray(dust).resize((W, H), Image.BILINEAR))
    out = screen(out, dust[..., None] * np.array((1.0, 0.74, 0.40), 'f4') * (0.12 + 0.5 * lit + flash))
    out = bloom(out, 0.62, 4, 0.35 + 0.9 * flash)
    return out * smooth(k / 22)


# ---------------------------------------------------------------- one picture
@functools.lru_cache(None)
def grain():
    r = np.random.default_rng(5)
    g = [gaussian_filter(r.normal(0, 1, (H + 256, W + 256)).astype('f4'), 0.62) for _ in range(3)]
    return [x / x.std() for x in g]


def picture(shelf, f):
    i, (start, take, first, _) = shot_at(f)
    k = first + f - start
    if take is None:
        a = np.zeros((H, W, 3), 'f4')
    elif take == 'windows':
        a = windows(shelf, k, f)
    elif take == 'logo':
        a = logo(shelf, k, f)
    else:
        a = shelf.get('main', take, k)
        zoom, dx, dy = 1.0, 0.0, 0.0
        for at, _, push, shake in BLOWS:
            q = f - at
            if 0 <= q < 26 and start <= at + 1:
                zoom += push * math.exp(-q / 5)
                s = shake * math.exp(-q / 6)
                dx, dy = dx + s * math.sin(q * 2.9 + at), dy + s * math.cos(q * 3.7 + at)
        if abs(dx) + abs(dy) > 0.1:
            zoom = max(zoom, 1 + 2.2 * max(abs(dx) / W, abs(dy) / H))
        if take in LIGHT:
            a = 1 - (1 - a) ** LIGHT[take]
        if take in ('elytran_a', 'elytran_b'):              # nothing is fresh and green in a storm
            leaf = np.maximum(a[..., 1] - np.maximum(a[..., 0], a[..., 2]), 0)
            a = np.stack([a[..., 0] * 0.95 + leaf * 0.10, a[..., 1] - leaf * 0.62, a[..., 2] * 1.03 + leaf * 0.16], -1)
        if take in FRAME and f < 1344:
            keys = FRAME[take]
            if isinstance(keys, tuple):
                keys = [(0, keys[0]), (SHOTS[i + 1][0] - start, keys[1])]
            low = keys[0][1]
            for (a0, b0), (a1, b1) in zip(keys, keys[1:]):
                if f - start >= a0:
                    low = b0 + (b1 - b0) * smooth((f - start - a0) / (a1 - a0))
            a = np.stack([np.asarray(Image.fromarray(a[..., c]).transform((W, H), Image.AFFINE, (1, 0, 0, 0, 1, low), Image.BICUBIC if low % 1 else Image.NEAREST)) for c in range(3)], -1)
        a = warp(a, zoom, dx, dy)
        if 2176 <= f < 2224:                                # behind the big words
            a = scaled(gaussian_filter(scaled(a, W // 4, H // 4, Image.BOX), (3, 3, 0)), W, H) * 0.34
        elif 1984 <= f < 2112:
            a = a * (0.55 + 0.45 * smooth((min((f - 1984) % 64, 40) - 18) / 12)) if f < 2080 else a
        elif f >= 2952:                                     # the spider: less green, more fright
            g = a.mean(-1, keepdims=True)
            a = np.clip(g + (a - g) * 0.75, 0, 1) ** 0.92 * 1.12
    flash = sum(amount * math.exp(-(f - at) / 3.2) for at, amount, _, _ in BLOWS if 0 <= f - at < 24 and take)
    if flash > 0.01 and take not in ('logo',):
        a = bloom(a, 0.45, 6, 1.4 * flash)
        a = screen(a, np.full((1, 1, 3), 1, 'f4') * np.array((1.0, 0.90, 0.72), 'f4') * min(flash, 1) * 0.62)
    for t in TITLES:
        if t['at'] <= f < t['to']:
            a = words(a if a.flags.writeable else a.copy(), f, t)
    level = 1.0
    for f0, f1, v0, v1 in FADES:
        if f0 <= f < f1:
            level = v0 + (v1 - v0) * smooth((f - f0) / (f1 - f0))
    a = a * level
    # Grain, most of it in the middle tones.
    r = np.random.default_rng(f)
    x, y = r.integers(0, 256, 2)
    lum = a.mean(-1)
    a = a + (grain()[f % 3][y:y + H, x:x + W] * 0.011 * np.clip(lum * 5, 0, 1) * (1.15 - 0.7 * np.clip(lum, 0, 1)))[..., None]
    # Wide until the armies meet.
    bar = 138 * (1 - ease_out((f - 1344) / 6, 2)) if f < 1352 else 0
    if bar > 0.5:
        a = a.copy() if not a.flags.writeable else a
        b = int(round(bar))
        a[:b] = 0
        a[H - b:] = 0
        for t in TITLES:                                    # small print sits in the black
            if t.get('look') == 'small' and t['at'] <= f < t['to'] and t['y'] > H - b:
                a = words(a, f, t)
    return np.clip(a, 0, 1)


def developed(a):
    return (a * 65535 + 0.5).astype('<u2')


# ---------------------------------------------------------------- the whole film
def part(job):
    n, a, b = job
    shelf = Shelf()
    out = os.path.join(FILM, 'parts', f'{n:03d}.mkv')
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                          '-vf', 'scale=in_range=full:out_range=full:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv444p10le', '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '6',
                          '-x265-params', 'log-level=error:range=full:colorprim=bt709:transfer=bt709:colormatrix=bt709:pools=2:frame-threads=1', '-color_range', 'pc', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', out], stdin=subprocess.PIPE)
    for f in range(a, b):
        p.stdin.write(developed(picture(shelf, f)).tobytes())
    p.stdin.close()
    shelf.close()
    if p.wait():
        raise RuntimeError(f'part {n} was not written')
    return n


def one(f):
    shelf = Shelf()
    a = picture(shelf, f)
    shelf.close()
    return f, (a * 255 + 0.5).astype('u1')


def art():
    """The Hercules beetle above the swarm, with the word in amber."""
    shelf = Shelf()
    a = np.array(shelf.get('main', 'titan', 40))
    shelf.close()
    word = Image.open(os.path.join(ROOT, 'web/assets/ui/title.avif')).convert('RGBA')
    ys, xs = np.mgrid[0:H, 0:W].astype('f4')

    def lettered(a, cx, cy, wide, play=None, small=30):
        h = int(wide * word.height / word.width)
        w = np.asarray(word.resize((wide, h), Image.LANCZOS), 'f4') / 255
        w = np.concatenate([honey(w[..., :3].copy()), w[..., 3:]], -1)
        a = a * (1 - 0.62 * np.exp(-(np.abs((xs - cx) / (wide * 0.72)) ** 3 + ((ys - cy) / (h * 1.25)) ** 2)))[..., None]
        x0, y0 = int(cx - wide / 2), int(cy - h / 2)
        m = np.zeros((H, W), 'f4')
        m[y0:y0 + h, x0:x0 + wide] = w[..., 3]
        a = screen(a, gaussian_filter(m, 38)[..., None] * AMBER * 0.42)
        a[y0:y0 + h, x0:x0 + wide] = a[y0:y0 + h, x0:x0 + wide] * (1 - w[..., 3:]) + w[..., :3] * w[..., 3:]
        a = words(a, 60, dict(at=0, to=999, text='Kingdoms of the Leaf Litter', font=ITALIC, size=small, x=cx, y=y0 + h + small * 1.15, track=0.05, look='quiet'))
        if play:
            px, py, r = play
            big = Image.new('L', (W, H))
            d = ImageDraw.Draw(big)
            d.ellipse((px - r, py - r, px + r, py + r), fill=150)
            d.ellipse((px - r * 0.93, py - r * 0.93, px + r * 0.93, py + r * 0.93), fill=60)
            ring = np.asarray(big.filter(ImageFilter.GaussianBlur(1)), 'f4')[..., None] / 255
            tri = Image.new('L', (W, H))
            ImageDraw.Draw(tri).polygon([(px - r * 0.30, py - r * 0.46), (px - r * 0.30, py + r * 0.46), (px + r * 0.52, py)], fill=255)
            tri = np.asarray(tri.filter(ImageFilter.GaussianBlur(1)), 'f4')[..., None] / 255
            a = a * (1 - ring) + np.array(GOLD[0], 'f4') * ring
            a = a * (1 - tri) + np.array(GOLD[0], 'f4') * tri
        return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype('u1'))

    lettered(a.copy(), 960, 205, 900, play=(1500, 560, 92), small=50).resize((1280, 720), Image.LANCZOS).save(os.path.join(ROOT, 'docs/trailer.jpg'), quality=86, optimize=True, progressive=True)
    card = lettered(a.copy(), 960, 225, 1000, small=54).crop((0, 20, W, 20 + round(W * 630 / 1200)))
    card.resize((1200, 630), Image.LANCZOS).save(os.path.join(ROOT, 'web/assets/ui/card.jpg'), quality=86, optimize=True, progressive=True)


def cut_list():
    """What the mixer needs to know."""
    shots = [{'take': take, 'at': at, 'from': first, 'frames': (SHOTS[i + 1][0] if i + 1 < len(SHOTS) else LENGTH) - at, 'gain': gain}
             for i, (at, take, first, gain) in enumerate(SHOTS) if take and gain > 0 and take not in ('logo', 'windows')]
    h = lambda at, kind, gain=1.0, pan=0.0, **more: dict(at=at, kind=kind, gain=gain, pan=pan, **more)
    hits = [
        # Beneath the leaves
        h(0, 'wind', 0.5, len=256), h(132, 'skitter', 0.45, 0.3, len=110), h(146, 'text', 0.5), h(320, 'timber', 1.0), h(320, 'boom', 0.8), h(384, 'whoosh', 0.5),
        h(512, 'hit', 0.7), h(512, 'shimmer', 0.5), h(520, 'text', 0.7),
        # Four colonies
        h(640, 'hit', 0.9), h(649, 'text', 0.5), h(656, 'whoosh', 0.5, 0.2), h(672, 'stomp', 0.8), h(704, 'whoosh', 0.5, -0.3), *[h(704 + 16 * i, 'stomp', 0.7 if i == 0 else 0.45, 0.4 * (-1) ** i) for i in range(4)],
        h(768, 'hit', 0.9), h(768, 'boom', 0.8), h(777, 'text', 0.5), h(784, 'whoosh', 0.7), h(784, 'crack', 0.8), h(784, 'boom', 0.7), h(785, 'clank', 0.5, 0.3), *[h(832 + 16 * i, 'stomp', 0.9 if i % 2 == 0 else 0.6, 0.3 * (-1) ** i) for i in range(4)],
        h(896, 'hit', 0.9), h(905, 'text', 0.5), h(912, 'wings', 0.7, -0.4), h(966, 'wings', 1.0, 0.6), h(992, 'wings', 0.9, -0.6),
        h(1024, 'hit', 0.8), h(1024, 'shimmer', 0.5), h(1033, 'text', 0.4), h(1120, 'whoosh', 0.8), h(1120, 'hit', 0.8), h(1121, 'crack', 0.6), h(1150, 'reverse', 0.4, len=40),
        # Face to face
        h(1152, 'wind', 0.8, len=128), *[h(1152 + 32 * i, 'heart', 0.6 + 0.1 * i) for i in range(4)], h(1158, 'text', 0.4), h(1219, 'text', 0.4), h(1280, 'riser', 0.6, len=64),
        h(1280, 'stomp', 1.0), h(1300, 'stomp', 1.0, 0.3), h(1320, 'stomp', 1.0, -0.3), h(1340, 'riser', 0.9, len=60), h(1340, 'silence', 1.0, len=4),
        # War
        h(1344, 'boom', 1.0), h(1344, 'hit', 1.0), h(1344, 'sub', 1.0), h(1408, 'clank', 0.7, -0.3), h(1440, 'whoosh', 0.6, 0.4), h(1472, 'wings', 1.0), h(1488, 'wings', 0.9, -0.5),
        h(1536, 'stomp', 0.8), h(1552, 'stomp', 1.0), h(1568, 'whoosh', 0.7, 0.4), h(1600, 'boom', 1.0), h(1600, 'drop', 0.8), h(1622, 'whoosh', 0.8), h(1664, 'boom', 0.8), h(1694, 'whoosh', 0.6, -0.4), h(1714, 'whoosh', 0.8, 0.4), h(1716, 'clank', 0.8),
        h(1728, 'riser', 0.7, len=56), h(1728, 'boom', 1.0), h(1728, 'rain', 1.0, len=66), h(1760, 'hit', 1.0), h(1760, 'timber', 0.9), h(1760, 'crack', 1.0), h(1792, 'night', 1.0, len=66), h(1792, 'shimmer', 0.7),
        h(1824, 'heart', 0.8), h(1840, 'heart', 0.8), h(1824, 'shimmer', 0.6), h(1856, 'stomp', 1.0), h(1872, 'wings', 0.9), h(1888, 'stomp', 0.9), h(1888, 'clank', 0.7), h(1904, 'stomp', 1.0), h(1936, 'crack', 1.0), h(1952, 'timber', 1.0), h(1952, 'boom', 1.0),
        # The game as it is played
        h(1984, 'riser', 0.6, len=40), h(1984, 'text', 1.0), h(1991, 'tick', 0.8, -0.2), h(2008, 'tick', 0.9, 0.2), h(2024, 'tick', 0.9, -0.4), h(2048, 'text', 1.0), h(2065, 'tick', 1.0, 0.2), h(2098, 'whoosh', 0.9), h(2112, 'text', 1.0),
        h(2128, 'tick', 1.0, -0.3), h(2144, 'tick', 1.0, 0.3), h(2144, 'text', 0.8), h(2176, 'text', 1.0), h(2176, 'boom', 0.7), h(2192, 'text', 1.0), h(2192, 'boom', 0.8), h(2208, 'text', 1.0), h(2208, 'boom', 1.0),
        *[h(2224 + 4 * i, 'tick', 0.9) for i in range(4)],
        # Everything
        h(2240, 'riser', 1.0, len=30), h(2240, 'boom', 1.0), h(2240, 'sub', 0.9), h(2304, 'whoosh', 0.7, 0.4), h(2342, 'wings', 0.9, 0.2), h(2362, 'wings', 1.0, -0.6), h(2496, 'riser', 0.9, len=110), h(2496, 'boom', 1.0), h(2496, 'sub', 1.0),
        # Amber
        h(2516, 'heart', 0.7), h(2544, 'heart', 0.8), h(2560, 'reverse', 0.8, len=40), h(2560, 'hit', 0.6), h(2560, 'shimmer', 1.0), h(2688, 'text', 0.7), h(2712, 'shimmer', 0.4),
        # One more thing
        h(2880, 'wind', 0.6, len=80), h(2900, 'skitter', 0.5, -0.4, len=18), h(2930, 'skitter', 0.7, 0.4, len=16), h(2946, 'silence', 1.0, len=6), h(2952, 'screech', 1.0), h(2952, 'hit', 1.0), h(2990, 'silence', 1.0, len=18)]
    with open(os.path.join(FILM, 'cut.json'), 'w', encoding='utf8', newline='\n') as o:
        json.dump({'fps': FPS, 'frames': LENGTH, 'shots': shots, 'hits': sorted(hits, key=lambda x: x['at'])}, o, indent=1)


def main():
    args = sys.argv[1:]
    value = lambda n, d=None: args[args.index(n) + 1] if n in args else d
    jobs = int(value('--jobs', 8))
    if '--art' in args:
        return art()
    cut_list()
    if '--cut' in args:
        return
    if '--stills' in args or '--sheet' in args:
        a, b = [int(x) for x in value('--range', f'0-{LENGTH}').split('-')]
        want = [int(x) for x in value('--stills').split(',')] if '--stills' in args else list(range(a, b, int(value('--sheet'))))
        with mp.Pool(min(jobs, len(want))) as pool:
            done = pool.map(one, want, chunksize=1)
        if '--stills' in args:
            for f, im in done:
                Image.fromarray(im).save(os.path.join(FILM, f'edit_{f:04d}.jpg'), quality=93)
            return
        cols, w, h = 4, 480, 270
        for s in range(0, len(done), 24):
            some = done[s:s + 24]
            sheet = Image.new('RGB', (cols * (w + 4), math.ceil(len(some) / cols) * (h + 4)))
            for i, (f, im) in enumerate(some):
                t = Image.fromarray(im).resize((w, h), Image.LANCZOS)
                ImageDraw.Draw(t).text((6, 4), str(f), font=face(SEMI, 18), fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
                sheet.paste(t, ((i % cols) * (w + 4), (i // cols) * (h + 4)))
            sheet.save(os.path.join(FILM, f'sheet_{s // 24:02d}.jpg'), quality=90)
        return
    if '--mux' not in args:
        os.makedirs(os.path.join(FILM, 'parts'), exist_ok=True)
        # Parts begin where a shot does, so that no take is read twice.
        starts, step = [0], LENGTH / 28
        for at in [s[0] for s in SHOTS][1:] + [2310, 2370, 2430, 2580, 2660, 2740, 2820]:
            starts.append(at)
        starts = sorted(set(starts))
        cuts = [0]
        for s in starts[1:]:
            if s - cuts[-1] >= step:
                cuts.append(s)
        todo = [(n, a, b) for n, (a, b) in enumerate(zip(cuts, cuts[1:] + [LENGTH]))]
        if '--only' in args:
            again = [[int(x) for x in r.split('-')] for r in value('--only').split(',')]
            todo = [t for t in todo if any(a <= t[2] - 1 and b >= t[1] for a, b in again) or not os.path.exists(os.path.join(FILM, 'parts', f'{t[0]:03d}.mkv'))]
        with mp.Pool(min(jobs, len(todo))) as pool:
            for i, n in enumerate(pool.imap_unordered(part, todo, chunksize=1)):
                print('part', n, 'done,', len(todo) - i - 1, 'to go', flush=True)
        with open(os.path.join(FILM, 'parts', 'list.txt'), 'w') as o:
            o.writelines(f"file '{n:03d}.mkv'\n" for n in range(len(cuts)))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', os.path.join(FILM, 'parts', 'list.txt'), '-c', 'copy', os.path.join(FILM, 'picture.mkv')], check=True)
    else:
        rate = float(value('--rate', '20'))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(FILM, 'picture.mkv'), '-i', os.path.join(FILM, 'sound.wav'), '-map', '0:v', '-map', '1:a',
                        '-vf', 'scale=in_range=full:out_range=limited:in_color_matrix=bt709:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int+lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-crf', value('--crf', '16'), '-maxrate', f'{rate}M', '-bufsize', f'{rate * 2}M',
                        '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-t', str(LENGTH / FPS), '-movflags', '+faststart',
                        '-metadata', 'title=INSTAR: Kingdoms of the Leaf Litter', os.path.join(FILM, value('--out', 'instar-trailer.mp4'))], check=True)


if __name__ == '__main__':
    main()
