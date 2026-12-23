//! Writing music down: a small text notation, chords and how they connect,
//! tempo, and the habits of human players.
//!
//! Notation, as passed to `Pen::w`: tokens separated by blanks.
//!     D4:2      a note and its length in beats (kept until the next length)
//!     D3+A3:4   several at once          r:1   rest
//!     |         bar line; the beats before it must add up
//! Marks before a note: `(` tied into the next one, `>` accent, `<` softly,
//! `'` short, `^` `_` grace note from above or below, `~` tremolo.

use crate::dsp::*;
use crate::inst::{Ev, GRACE, GRACE_LOW, SLUR, STAC, TREM};

/// Beats, beats, MIDI pitch, 0..1.
#[derive(Clone, Copy, Debug)]
pub struct Note {
    pub t: f64,
    pub d: f64,
    pub p: f64,
    pub v: f64,
    pub fl: u32,
}
pub type Line = Vec<Note>;

const NAMES: [&str; 12] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];
pub fn name(p: f64) -> String {
    let p = p.round() as i32;
    format!("{}{}", NAMES[p.rem_euclid(12) as usize], p.div_euclid(12) - 1)
}
fn pitch_class(s: &str) -> (i32, &str) {
    let b = s.as_bytes();
    let base = match b[0] {
        b'C' => 0,
        b'D' => 2,
        b'E' => 4,
        b'F' => 5,
        b'G' => 7,
        b'A' => 9,
        b'B' => 11,
        _ => panic!("not a pitch: {s}"),
    };
    match b.get(1) {
        Some(b'#') => (base + 1, &s[2..]),
        Some(b'b') => (base + 11, &s[2..]),
        _ => (base, &s[1..]),
    }
}
pub fn pitch(s: &str) -> f64 {
    let (pc, rest) = pitch_class(s);
    // Cb and B# do not occur here, so the octave digit is the written one.
    (pc % 12 + 12 * (rest.parse::<i32>().unwrap_or_else(|_| panic!("not a pitch: {s}")) + 1)) as f64
}

/// Writes notes one after another.
#[derive(Clone)]
pub struct Pen {
    pub bar: f64,
    pub t: f64,
    pub v: f64,
    pub up: f64,
    pub line: Line,
}
impl Pen {
    pub fn new(bar: f64) -> Pen {
        Pen { bar, t: 0.0, v: 0.6, up: 0.0, line: vec![] }
    }
    pub fn at(&mut self, bar: usize) -> &mut Pen {
        self.t = bar as f64 * self.bar;
        self
    }
    pub fn v(&mut self, v: f64) -> &mut Pen {
        self.v = v;
        self
    }
    /// Transposes what follows.
    pub fn up(&mut self, semitones: f64) -> &mut Pen {
        self.up = semitones;
        self
    }
    pub fn w(&mut self, s: &str) -> &mut Pen {
        let start = self.t;
        let mut d = 1.0;
        for tok in s.split_whitespace() {
            if tok == "|" {
                let r = ((self.t - start) / self.bar).fract();
                assert!(r < 1e-6 || r > 1.0 - 1e-6, "bar does not add up before beat {} of: {s}", self.t - start);
                continue;
            }
            let (mut body, mut fl, mut v) = (tok, 0, self.v);
            loop {
                match body.as_bytes()[0] {
                    b'(' => fl |= SLUR,
                    b'\'' => fl |= STAC,
                    b'^' => fl |= GRACE,
                    b'_' => fl |= GRACE_LOW,
                    b'~' => fl |= TREM,
                    b'>' => v = (v * 1.22).min(1.0),
                    b'<' => v *= 0.74,
                    _ => break,
                }
                body = &body[1..];
            }
            if let Some((a, b)) = body.split_once(':') {
                d = b.parse().unwrap_or_else(|_| panic!("bad length in {tok}"));
                body = a;
            }
            if body != "r" {
                for p in body.split('+') {
                    self.line.push(Note { t: self.t, d, p: pitch(p) + self.up, v, fl });
                }
            }
            self.t += d;
        }
        self
    }
    /// Strokes on a grid of `step` beats, one character each; blanks and bars
    /// are ignored, `.` rests. A stroke after `!` is accented, after `,` soft.
    pub fn hits(&mut self, step: f64, s: &str) -> &mut Pen {
        let mut mark = 1.0;
        for c in s.chars() {
            match c {
                ' ' | '|' => continue,
                '!' => {
                    mark = 1.35;
                    continue;
                }
                ',' => {
                    mark = 0.6;
                    continue;
                }
                '.' => {}
                _ => self.line.push(Note { t: self.t, d: step, p: c as u32 as f64, v: (self.v * mark).min(1.15), fl: 0 }),
            }
            mark = 1.0;
            self.t += step;
        }
        self
    }
    pub fn done(&mut self) -> Line {
        let mut l = std::mem::take(&mut self.line);
        l.sort_by(|a, b| a.t.total_cmp(&b.t).then(a.p.total_cmp(&b.p)));
        l
    }
}

// ----------------------------------------------------------------- harmony

#[derive(Clone, Debug)]
pub struct Chord {
    pub t: f64,
    pub d: f64,
    pub name: String,
    pub bass: i32,
    pub pcs: Vec<i32>,
}
impl Chord {
    fn parse(s: &str) -> (i32, Vec<i32>) {
        let (sym, slash) = s.split_once('/').map_or((s, None), |(a, b)| (a, Some(b)));
        let (root, kind) = pitch_class(sym);
        let iv: &[i32] = match kind {
            "" => &[0, 4, 7],
            "m" => &[0, 3, 7],
            "5" => &[0, 7],
            "sus4" => &[0, 5, 7],
            "sus2" => &[0, 2, 7],
            "6" => &[0, 4, 7, 9],
            "7" => &[0, 4, 7, 10],
            "m7" => &[0, 3, 7, 10],
            "maj7" => &[0, 4, 7, 11],
            "add9" => &[0, 4, 7, 2],
            "madd9" => &[0, 3, 7, 2],
            "m9" => &[0, 3, 7, 10, 2],
            "maj9" => &[0, 4, 7, 11, 2],
            // Room for a melody on the raised fourth.
            "maj7no5" => &[0, 4, 11],
            _ => panic!("unknown chord {s}"),
        };
        let bass = slash.map_or(root, |b| pitch_class(b).0).rem_euclid(12);
        (bass, iv.iter().map(|i| (root + i).rem_euclid(12)).collect())
    }
    /// The bass note at or above `lo`.
    pub fn low(&self, lo: f64) -> f64 {
        lo + (self.bass as f64 - lo).rem_euclid(12.0)
    }
}
/// "Dm | G | F C | Dm:4 G:2": chords share their bar equally unless told otherwise.
pub fn chords(bar: f64, start: usize, s: &str) -> Vec<Chord> {
    let mut out = vec![];
    for (i, b) in s.split('|').map(str::trim).filter(|b| !b.is_empty()).enumerate() {
        let names: Vec<&str> = b.split_whitespace().collect();
        let mut t = (start + i) as f64 * bar;
        for n in &names {
            let (n, d) = n.split_once(':').map_or((*n, bar / names.len() as f64), |(n, d)| (n, d.parse().unwrap()));
            let (bass, pcs) = Chord::parse(n);
            out.push(Chord { t, d, name: n.into(), bass, pcs });
            t += d;
        }
        assert!((t - (start + i + 1) as f64 * bar).abs() < 1e-6, "chords do not fill bar {i}: {b}");
    }
    out
}

/// Chooses `n` voices between `lo` and `hi` for every chord so that the whole
/// sequence moves as little as possible, without doubled thirds, muddy spacing or
/// parallel fifths and octaves: among themselves, with the bass, or with the
/// melodies in `around`.
pub fn voice(ch: &[Chord], n: usize, lo: f64, hi: f64, around: &[&Line]) -> Vec<Vec<f64>> {
    // What the other lines do across each change of chord: (from, to, weight).
    let sound = |l: &Line, t: f64| l.iter().rev().find(|n| n.t <= t && t < n.t + n.d).map(|n| n.p);
    let outer: Vec<Vec<(f64, f64, f64)>> = (0..ch.len())
        .map(|i| {
            if i == 0 {
                return vec![];
            }
            let mut v = vec![(ch[i - 1].low(36.0), ch[i].low(36.0), 9.0)];
            v.extend(around.iter().filter_map(|l| Some((sound(l, ch[i].t - 0.01)?, sound(l, ch[i].t + 0.01)?, 9.0))));
            v
        })
        .collect();
    let mut all: Vec<Vec<Vec<f64>>> = vec![];
    for c in ch {
        let mut sets: Vec<Vec<f64>> = vec![];
        // Bare fifths may need more room than the others.
        let mut room = 0;
        while sets.is_empty() {
            let tones: Vec<f64> = (lo as i32 - room..=hi as i32 + room).filter(|p| c.pcs.contains(&p.rem_euclid(12))).map(f64::from).collect();
            pick(&tones, n, 0, &mut vec![], &mut sets);
            room += 1;
        }
        all.push(sets);
    }
    let centre = 0.5 * (lo + hi);
    let own = |c: &Chord, s: &[f64]| {
        let mut cost = 0.0;
        for pc in &c.pcs {
            if !s.iter().any(|p| (*p as i32).rem_euclid(12) == *pc) {
                // The fifth may go; the third or the colour may not.
                cost += if c.pcs.len() > n && *pc == c.pcs[2 % c.pcs.len()] { 1.0 } else if c.pcs.len() > n && *pc == c.pcs[0] { 2.0 } else { 7.0 };
            }
        }
        for w in s.windows(2) {
            let gap = w[1] - w[0];
            cost += if gap > 9.0 { gap - 9.0 } else { 0.0 };
            cost += if gap < 3.0 { if w[0] < 60.0 { 5.0 } else { 1.5 } } else { 0.0 };
            cost += if gap < 5.0 && w[0] < 50.0 { 4.0 } else { 0.0 };
        }
        // Doubled third.
        let thirds = s.iter().filter(|p| c.pcs.len() > 2 && (**p as i32).rem_euclid(12) == c.pcs[1]).count();
        cost += 3.0 * thirds.saturating_sub(1) as f64;
        cost + 0.25 * (s.iter().sum::<f64>() / s.len() as f64 - centre).abs()
    };
    let step = |a: &[f64], b: &[f64], outer: &[(f64, f64, f64)]| {
        let mut cost = 0.0;
        for i in 0..n {
            let m = (a[i] - b[i]).abs();
            cost += m + if m > 4.0 { (m - 4.0) * 1.5 } else { 0.0 };
            for (p, q, w) in outer {
                let (x, y) = ((p - a[i]).abs().rem_euclid(12.0), (q - b[i]).abs().rem_euclid(12.0));
                if x == y && (x == 7.0 || x == 0.0) && (b[i] - a[i]) * (q - p) > 0.0 {
                    cost += w;
                }
            }
            for j in i + 1..n {
                let (x, y) = ((a[j] - a[i]).rem_euclid(12.0), (b[j] - b[i]).rem_euclid(12.0));
                if x == y && (x == 7.0 || x == 0.0) && a[i] != b[i] {
                    cost += 6.0;
                }
            }
        }
        cost
    };
    let mut cost: Vec<Vec<f64>> = vec![all[0].iter().map(|s| own(&ch[0], s)).collect()];
    let mut from: Vec<Vec<usize>> = vec![vec![0; all[0].len()]];
    for i in 1..ch.len() {
        let (mut c, mut f) = (vec![], vec![]);
        for s in &all[i] {
            let (k, best) = all[i - 1].iter().enumerate().map(|(k, p)| (k, cost[i - 1][k] + step(p, s, &outer[i]))).min_by(|a, b| a.1.total_cmp(&b.1)).unwrap();
            c.push(best + own(&ch[i], s));
            f.push(k);
        }
        cost.push(c);
        from.push(f);
    }
    let last = ch.len() - 1;
    let mut k = (0..cost[last].len()).min_by(|a, b| cost[last][*a].total_cmp(&cost[last][*b])).unwrap();
    let mut out = vec![vec![]; ch.len()];
    for i in (0..ch.len()).rev() {
        out[i] = all[i][k].clone();
        k = from[i][k];
    }
    out
}
fn pick(tones: &[f64], n: usize, from: usize, cur: &mut Vec<f64>, out: &mut Vec<Vec<f64>>) {
    if cur.len() == n {
        out.push(cur.clone());
        return;
    }
    for i in from..tones.len() {
        if cur.last().is_some_and(|l| tones[i] - l > 14.0) {
            break;
        }
        cur.push(tones[i]);
        pick(tones, n, i + 1, cur, out);
        cur.pop();
    }
}

/// Held chords; a voice that keeps its note is not struck again within
/// `breath` beats.
pub fn hold(ch: &[Chord], vo: &[Vec<f64>], v: f64, breath: f64) -> Line {
    let mut out: Line = vec![];
    for i in 0..vo[0].len() {
        let mut k = 0;
        while k < ch.len() {
            let (t, p) = (ch[k].t, vo[k][i]);
            let mut end = ch[k].t + ch[k].d;
            k += 1;
            while k < ch.len() && vo[k][i] == p && end - t < breath {
                end = ch[k].t + ch[k].d;
                k += 1;
            }
            out.push(Note { t, d: end - t, p, v, fl: 0 });
        }
    }
    out.sort_by(|a, b| a.t.total_cmp(&b.t).then(a.p.total_cmp(&b.p)));
    out
}
/// One voice of a voicing as a melody of its own, tied within the phrase.
pub fn inner(ch: &[Chord], vo: &[Vec<f64>], i: usize, v: f64, breath: f64) -> Line {
    let one: Vec<Vec<f64>> = vo.iter().map(|s| vec![s[i]]).collect();
    let mut l = hold(ch, &one, v, breath);
    for (k, n) in l.iter_mut().enumerate() {
        n.fl = if k % 4 == 3 { 0 } else { SLUR };
    }
    l
}
/// Broken chords. Every character of `pat` is one `step`: a digit picks a voice
/// from the bottom, `b` the bass at or above `low`, `.` rests. The pattern
/// starts again with each bar (or runs over several bars if it is longer).
pub fn arp(ch: &[Chord], vo: &[Vec<f64>], bar: f64, pat: &str, step: f64, low: f64, v: f64) -> Line {
    let pat: Vec<char> = pat.chars().filter(|c| *c != ' ' && *c != '|').collect();
    let mut out = vec![];
    let (Some(first), Some(last)) = (ch.first(), ch.last()) else { return out };
    let n = ((last.t + last.d - first.t) / step).round() as usize;
    let mut k = 0;
    for i in 0..n {
        let t = first.t + i as f64 * step;
        while k + 1 < ch.len() && t >= ch[k + 1].t - 1e-6 {
            k += 1;
        }
        let c = pat[i % pat.len()];
        let p = match c {
            '.' => continue,
            'b' => ch[k].low(low),
            _ => {
                let i = c.to_digit(10).unwrap() as usize;
                vo[k][i % vo[k].len()] + 12.0 * (i / vo[k].len()) as f64
            }
        };
        // Lean on the bar, then on its middle.
        let beat = (t / bar).fract() * bar;
        let w = if beat < 1e-6 { 1.0 } else if (beat - bar / 2.0).abs() < 1e-6 { 0.9 } else { 0.78 };
        out.push(Note { t, d: step, p, v: v * w, fl: 0 });
    }
    out
}

/// A progression together with one way of voicing it. Bars count from the start
/// of the piece.
#[derive(Clone)]
pub struct Voiced {
    pub ch: Vec<Chord>,
    pub vo: Vec<Vec<f64>>,
    bar: f64,
}
impl Voiced {
    pub fn new(ch: &[Chord], bar: f64, n: usize, lo: f64, hi: f64) -> Voiced {
        Voiced::around(ch, bar, n, lo, hi, &[])
    }
    /// The same, keeping out of the way of melodies.
    pub fn around(ch: &[Chord], bar: f64, n: usize, lo: f64, hi: f64, lines: &[&Line]) -> Voiced {
        Voiced { ch: ch.to_vec(), vo: voice(ch, n, lo, hi, lines), bar }
    }
    pub fn cut(&self, a: usize, b: usize) -> Voiced {
        let inside = |c: &Chord| c.t >= a as f64 * self.bar - 0.01 && c.t < b as f64 * self.bar - 0.01;
        let (ch, vo) = self.ch.iter().zip(&self.vo).filter(|(c, _)| inside(c)).map(|(c, v)| (c.clone(), v.clone())).unzip();
        Voiced { ch, vo, bar: self.bar }
    }
    pub fn arp(&self, a: usize, b: usize, pat: &str, step: f64, low: f64, v: f64) -> Line {
        let x = self.cut(a, b);
        arp(&x.ch, &x.vo, self.bar, pat, step, low, v)
    }
    pub fn hold(&self, a: usize, b: usize, v: f64, breath: f64) -> Line {
        let x = self.cut(a, b);
        hold(&x.ch, &x.vo, v, breath)
    }
    pub fn inner(&self, a: usize, b: usize, i: usize, v: f64, breath: f64) -> Line {
        let x = self.cut(a, b);
        inner(&x.ch, &x.vo, i, v, breath)
    }
    /// The bass line in whole chords, at or above `lo`.
    pub fn floor(&self, a: usize, b: usize, lo: f64, v: f64) -> Line {
        let x = self.cut(a, b);
        let mut out: Line = vec![];
        for c in &x.ch {
            let p = c.low(lo);
            match out.last_mut() {
                Some(l) if l.p == p && l.d < 2.0 * self.bar => l.d += c.d,
                _ => out.push(Note { t: c.t, d: c.d, p, v, fl: 0 }),
            }
        }
        out
    }
}

// ------------------------------------------------------------------ dynamics

/// Scales velocities by a curve over bars.
pub fn swell(mut l: Line, bar: f64, c: &[(f64, f64)]) -> Line {
    let c = curve(c);
    for n in l.iter_mut() {
        n.v = (n.v * c.at(n.t / bar)).min(1.15);
    }
    l
}
/// Only the notes between two bars.
pub fn cut(l: &Line, bar: f64, a: usize, b: usize) -> Line {
    l.iter().copied().filter(|n| n.t >= a as f64 * bar - 1e-6 && n.t < b as f64 * bar - 1e-6).collect()
}
pub fn shift(l: &Line, beats: f64, semis: f64) -> Line {
    l.iter().map(|n| Note { t: n.t + beats, p: n.p + semis, ..*n }).collect()
}
pub fn join(ls: Vec<Line>) -> Line {
    let mut l: Line = ls.into_iter().flatten().collect();
    l.sort_by(|a, b| a.t.total_cmp(&b.t).then(a.p.total_cmp(&b.p)));
    l
}

// --------------------------------------------------------------------- time

/// Beats to seconds.
pub struct Tempo {
    at: Vec<f64>,
}
const FINE: f64 = 16.0;
impl Tempo {
    /// `marks` are (bar, beats per minute), joined smoothly. Every `phrase` bars
    /// the ensemble breathes: a little faster inside, slower at the joints.
    pub fn new(bar: f64, bars: usize, marks: &[(f64, f64)], phrase: f64, breath: f64) -> Tempo {
        let c = curve(marks);
        let (mut t, mut at) = (0.0, vec![0.0]);
        for i in 0..((bars + 8) as f64 * bar * FINE) as usize {
            let b = (i as f64 + 0.5) / FINE / bar;
            let x = (b / phrase).fract();
            let s = 0.35 * (PI * x).sin() - 0.9 * (-((1.0 - x) / 0.07).powi(2)).exp() - 0.25 * (-(x / 0.05).powi(2)).exp();
            let bpm = c.at(b) * (1.0 + breath * s);
            t += 60.0 / bpm / FINE;
            at.push(t);
        }
        Tempo { at }
    }
    pub fn sec(&self, beat: f64) -> f64 {
        let x = (beat * FINE).max(0.0);
        let i = (x as usize).min(self.at.len() - 2);
        lerp(self.at[i], self.at[i + 1], x - i as f64)
    }
}

/// How a player departs from the page.
#[derive(Clone, Copy)]
pub struct Habit {
    /// Usual lateness in seconds (negative: ahead of the beat).
    pub lag: f64,
    /// Deviation of single onsets, in seconds.
    pub loose: f64,
    /// Relative deviation of velocities.
    pub touch: f64,
    /// Seconds between the notes of a chord, low to high.
    pub roll: f64,
}
pub fn perform(l: &Line, tempo: &Tempo, h: Habit, g: &Rng) -> Vec<Ev> {
    let mut l = l.clone();
    l.sort_by(|a, b| a.t.total_cmp(&b.t).then(a.p.total_cmp(&b.p)));
    let mut out: Vec<Ev> = Vec::with_capacity(l.len());
    // Timing wanders as well as jitters: neighbours err together.
    let mut drift = 0.0;
    let mut k = 0;
    for (i, n) in l.iter().enumerate() {
        let with_last = i > 0 && (n.t - l[i - 1].t).abs() < 1e-6;
        if with_last {
            k += 1;
        } else {
            k = 0;
            drift = 0.7 * drift + 0.5 * h.loose * g.g().clamp(-2.0, 2.0);
        }
        let off = h.lag + drift + h.loose * 0.5 * g.g().clamp(-2.0, 2.0) + k as f64 * h.roll * g.jit(0.2);
        let (a, b) = (tempo.sec(n.t), tempo.sec(n.t + n.d));
        out.push(Ev { t: (a + off).max(0.0), d: b - a, p: n.p, v: (n.v * g.jit(h.touch)).clamp(0.02, 1.2), fl: n.fl, g: 1.0 });
    }
    out
}
/// For instruments that play one line: a note lasts until the next begins if it
/// did so on the page.
pub fn legato(ev: &mut [Ev], l: &Line) {
    for i in 0..ev.len().saturating_sub(1) {
        if (l[i].t + l[i].d - l[i + 1].t).abs() < 1e-3 {
            ev[i].d = ev[i + 1].t - ev[i].t;
        }
    }
}
