"""Skeleton posing: forward kinematics plus analytic leg IK.

Bones have identity rest orientation, so a bone's transform is simply
x -> P(rest + shift + scale * R (x - rest)), with P its parent's transform.
"""
import math
import numpy as np
from .geom import rot, unit, v3, smooth, TAU

I3 = np.eye(3)
UP = v3(0, 0, 1)


def basis(d, n):
    d = unit(d)
    n = unit(n - d * (n @ d))
    return np.stack([d, n, np.cross(d, n)], 1)


class Pose:
    def __init__(self, model):
        self.m = model
        self.R, self.T, self.S, self.feet = {}, {}, {}, {}

    # --- joints. Angles in degrees.
    def turn(self, bone, axis, deg):
        self.R[bone] = rot(axis, deg) @ self.R.get(bone, I3)
        return self

    def yaw(self, bone, deg):
        """Positive looks left."""
        return self.turn(bone, (0, 0, 1), deg)

    def pitch(self, bone, deg):
        """Positive raises the front."""
        return self.turn(bone, (0, 1, 0), -deg)

    def roll(self, bone, deg):
        """Positive leans to the right side down."""
        return self.turn(bone, (1, 0, 0), deg)

    def both(self, bone_l, axis, deg):
        """Mirrored rotation on a left/right pair."""
        from .geom import to_right
        ax = np.asarray(axis, float)
        self.turn(bone_l, ax, deg)
        self.turn(to_right(bone_l), ax * (-1, 1, -1), deg)
        return self

    def shift(self, bone, x=0.0, y=0.0, z=0.0):
        self.T[bone] = self.T.get(bone, np.zeros(3)) + (x, y, z)
        return self

    def size(self, bone, s):
        self.S[bone] = s
        return self

    # --- legs
    def foot(self, leg, dx=0.0, dy=0.0, dz=0.0, at=None, local=False, curl=0.0):
        """Put a toe at its rest spot plus an offset (dy is outward), or at an
        absolute point. `local` works in the body's own frame, for legs off the ground."""
        body, p = self.m.legs[leg]
        side = 1 if p[0][1] >= 0 else -1
        t = np.asarray(at, float) * (1, side, 1) if at is not None else p[3] + (dx, dy * side, dz)
        self.feet[leg] = (t, local, curl)
        return self

    def stand(self):
        for leg in self.m.legs:
            if leg not in self.feet:
                self.foot(leg)
        return self

    def solve(self):
        """Model-space skinning transforms: arrays R (B,3,3), T (B,3), S (B,)."""
        n = len(self.m.bones)
        R, T, S = np.zeros((n, 3, 3)), np.zeros((n, 3)), np.ones(n)
        done = {}
        leg_of = {}
        for leg in self.m.legs:
            for k in '_f', '_t', '_s':
                leg_of[leg + k] = leg
        solved = {}
        for i, (name, parent, rest) in enumerate(self.m.bones):
            pr, pt, ps = done[parent] if parent else (I3, np.zeros(3), 1.0)
            r = self.R.get(name, I3)
            leg = leg_of.get(name)
            if leg and leg in self.feet:
                if leg not in solved:
                    solved[leg] = self._ik(leg, done[self.m.legs[leg][0]])
                r = r @ solved[leg][name[-1]]
            s = self.S.get(name, 1.0)
            off = rest + self.T.get(name, 0.0)
            # x -> P(off + s r (x - rest))
            wr, ws = pr @ r, ps * s
            wt = pt + ps * (pr @ off) - ws * (wr @ rest)
            done[name] = (wr, wt, ws)
            R[i], T[i], S[i] = wr, wt, ws
        return R, T, S

    def _ik(self, leg, body):
        (_, (h, k, a, e)), (t, local, curl) = self.m.legs[leg], self.feet[leg]
        br, bt, bs = body
        inv = lambda x: (br.T @ (x - bt)) / bs
        up = UP if local else br.T @ UP
        tip = t if local else inv(t)
        # Tarsus keeps its rest slope, turned to follow the leg's heading.
        az = lambda v: math.atan2(v[1], v[0])
        if local:
            hd = I3
        else:
            root = br @ h * bs + bt
            hd = br.T @ rot((0, 0, 1), math.degrees(az(t - root) - az(e - h)))
        if curl:
            side = unit(np.cross(UP, e - h))
            hd = hd @ rot(side, curl)
        ank = tip - hd @ (e - a)
        l1, l2 = np.linalg.norm(k - h), np.linalg.norm(a - k)
        d = ank - h
        q = np.linalg.norm(d)
        q2 = min(max(q, abs(l1 - l2) * 1.02 + 1e-5), (l1 + l2) * 0.999)
        dn = d / max(q, 1e-9)
        pole = unit(up - dn * (up @ dn))
        c = (l1 * l1 + q2 * q2 - l2 * l2) / (2 * l1 * q2)
        c = min(max(c, -1), 1)
        knee = h + dn * l1 * c + pole * l1 * math.sqrt(1 - c * c)
        ank = h + dn * q2
        n0 = np.cross(a - h, UP)
        m0 = np.cross(k - h, a - k)
        m0 = n0 if np.linalg.norm(m0) < 1e-7 else m0 * (1 if m0 @ n0 >= 0 else -1)
        n1 = np.cross(dn, pole)
        rf = basis(knee - h, n1) @ basis(k - h, m0).T
        rt = basis(ank - knee, n1) @ basis(a - k, m0).T
        return {'f': rf, 't': rf.T @ rt, 's': rt.T @ hd}


TRIPOD = {'fore_l': 0.0, 'mid_r': 0.03, 'hind_l': 0.06, 'fore_r': 0.5, 'mid_l': 0.53, 'hind_r': 0.56}


def gait(pose, t, stride, lift=0.05, duty=0.6, phase=TRIPOD, reach=1.0, only=None):
    """Feet for one walk cycle. Planted feet slide back at exactly body speed."""
    a = stride * duty
    for leg in pose.m.legs:
        if leg not in phase or (only and leg not in only):
            continue
        u = (t + phase[leg]) % 1.0
        if u < duty:
            x, z = a * (0.5 - u / duty), 0.0
        else:
            s = (u - duty) / (1 - duty)
            x, z = a * (smooth(s) - 0.5), lift * math.sin(math.pi * s) ** 0.8
        pose.foot(leg, x * reach, 0.0, z)
    return pose


def wave(t, n=1, phase=0.0):
    return math.sin(TAU * (n * t + phase))


def bump(t, a, b):
    """0 -> 1 -> 0 over a..b."""
    if t <= a or t >= b:
        return 0.0
    return math.sin(math.pi * (t - a) / (b - a)) ** 2


def key(t, *pts):
    """Eased keyframes: key(t, (0, a), (0.3, b), (1, c)). Values may be tuples."""
    if t <= pts[0][0]:
        return np.asarray(pts[0][1], float) if np.ndim(pts[0][1]) else pts[0][1]
    for (t0, v0), (t1, v1) in zip(pts, pts[1:]):
        if t <= t1:
            k = float(smooth((t - t0) / max(t1 - t0, 1e-9)))
            v = np.asarray(v0, float) + (np.asarray(v1, float) - np.asarray(v0, float)) * k
            return v if np.ndim(v0) else float(v)
    return np.asarray(pts[-1][1], float) if np.ndim(pts[-1][1]) else pts[-1][1]


def sample(model, clip):
    """All frames of a clip: list of (R, T, S)."""
    name, frames, fps, loop, fn = clip
    out = []
    for f in range(frames):
        p = Pose(model)
        fn(p, f / frames if loop else f / (frames - 1))
        out.append(p.solve())
    return out


def quat(m):
    """Rotation matrix to (x, y, z, w)."""
    t = np.trace(m)
    if t > 0:
        s = math.sqrt(t + 1) * 2
        q = ((m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4)
    else:
        i = int(np.argmax(np.diag(m)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = math.sqrt(max(1 + m[i, i] - m[j, j] - m[k, k], 1e-12)) * 2
        q = [0, 0, 0, (m[k, j] - m[j, k]) / s]
        q[i], q[j], q[k] = s / 4, (m[j, i] + m[i, j]) / s, (m[k, i] + m[i, k]) / s
    q = np.array(q)
    return q / np.linalg.norm(q)
