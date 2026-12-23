//! The score of the launch trailer: the theme of the game, held back, broken off
//! and in the end allowed to finish. `PLAN` says what comes when. Every section is a
//! small piece of its own that is played, mixed and levelled by itself and laid
//! after the one before, so that lengths can change without breaking anything.
//!
//! 112.5 beats a minute, four to the bar: a beat is 16 pictures, a bar 64, a
//! sixteenth 4. Beats count from the start of a section.

use crate::bang::{self, breath, crickets, hall, rain, rise, stage, suck, wind};
use crate::dsp::*;
use crate::epic::*;
use crate::inst::*;
use crate::music::{self, part, Piece, Voice};
use crate::out;
use crate::score::*;
use crate::space::HOLLOW;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

pub const BPM: f64 = 112.5;
/// Seconds.
pub const BEAT: f64 = 60.0 / BPM;
const BAR: f64 = 4.0;
/// Pictures.
pub const BAR_FRAMES: usize = 64;

pub struct Section {
    pub name: &'static str,
    pub bars: usize,
    /// Bars its notes were written for. With more or fewer `bars` the body goes
    /// round or is cut short; the last bar stays the last.
    own: usize,
    /// LUFS of the music from start to end, in the finished mix.
    pub level: f64,
    /// Seconds in which it dies away once the next section has begun.
    ring: f64,
    /// LUFS the sounds of the game should reach here, if there are enough of them.
    pub game: f64,
    harmony: &'static str,
    write: fn(&mut Band),
}
#[rustfmt::skip]
const fn s(name: &'static str, bars: usize, own: usize, level: f64, ring: f64, game: f64, harmony: &'static str, write: fn(&mut Band)) -> Section {
    Section { name, bars, own, level, ring, game, harmony, write }
}
#[rustfmt::skip]
pub const PLAN: &[Section] = &[
    //  name     bars own  LUFS  ring   game  harmony
    s("face",      2, 2, -28.0, 2.50, -34.0, "D5 | D5",                       face),
    s("trail",     2, 2, -26.0, 1.50, -32.0, "D5 | G/D",                      trail),
    s("stalk",     2, 2, -22.5, 0.80, -28.0, "Fmaj7 | G",                     stalk),
    s("colony",    2, 2, -18.5, 0.10, -27.0, "C/E F | G:2 Asus4:1 A:1",       colony),
    s("kingdom",   2, 2, -15.4, 0.05, -26.0, "Bb | C7",                       kingdom),
    s("ants",      2, 2, -16.0, 0.20, -23.5, "Dm | Gm A",                     ants),
    s("beetles",   2, 2, -16.0, 0.20, -22.5, "Bbm | Gb",                      beetles),
    s("hornets",   2, 2, -15.8, 0.15, -22.5, "Gm | E7/G#",                    hornets),
    s("mantids",   2, 2, -21.5, 0.10, -26.0, "A5 | A5",                       mantids),
    s("mist",      2, 2, -29.0, 0.60, -34.0, "D5 | D5",                       mist),
    s("charge",    1, 1, -16.5, 0.00, -24.0, "A",                             charge),
    s("war",       4, 4, -10.3, 0.15, -19.0, "Dm | Bb C | F C | Gm A",        war),
    s("slow",      2, 2, -15.6, 0.30, -21.5, "Bb | C7",                       slow),
    s("fury",      4, 4, -10.3, 0.12, -19.0, "Fm | Db Eb | Ab Eb | Bbm C7",   fury),
    s("game",      4, 4, -16.8, 0.05, -24.0, "F | G | Am C | Bb5:1 C5:1 A5:2", game),
    s("climax",    4, 4, -10.1, 0.03, -18.5, "Dm F | C F/A | Bb C | Gm:2 Asus4:1 A:1", climax),
    s("black",     1, 1, -16.5, 1.50, -60.0, "D5",                            black),
    s("logo",      2, 2, -19.5, 1.50, -60.0, "Bb C | D",                      logo),
    s("browser",   3, 3, -26.0, 0.60, -60.0, "D | D | D",                     browser),
    s("night",     2, 2, -25.0, 0.00, -30.0, "D5 | D5",                       night),
];
/// What has to stand on its picture: section, beat, and what it is.
#[rustfmt::skip]
pub const MARKS: &[(&str, f64, &str)] = &[
    ("stalk", 4.0, "the stalk lands"),
    ("kingdom", 0.0, "first great chord"),
    ("ants", 0.0, "ants"), ("beetles", 0.0, "beetles"), ("hornets", 0.0, "hornets"), ("mantids", 0.0, "mantids"),
    ("mantids", 6.0, "one blow"),
    ("mist", 0.0, "heart"), ("mist", 2.0, "heart"), ("mist", 4.0, "heart"), ("mist", 6.0, "heart"),
    ("charge", 0.0, "charge"),
    ("war", 0.0, "the drop"), ("war", 2.0, "beat 3"), ("war", 4.0, "beat 1"), ("war", 8.0, "beat 1"), ("war", 12.0, "beat 1"),
    ("slow", 0.0, "slow motion"), ("slow", 4.0, "second braam"),
    ("fury", 0.0, "theme again"), ("fury", 8.0, "beat 1"),
    ("game", 0.0, "title"), ("game", 4.0, "title"), ("game", 8.0, "title"),
    ("game", 12.0, "no download"), ("game", 13.0, "no server"), ("game", 14.0, "no mercy"),
    ("climax", 0.0, "climax"), ("climax", 8.0, "beat 1"),
    ("black", 0.0, "black"),
    ("logo", 0.0, "logo"),
    ("browser", 0.0, "play free"),
    ("night", 4.5, "the spider"),
];
/// Where every bus is silent, whatever the cut list says: section, beats from and to.
pub const HUSH: &[(&str, f64, f64)] = &[("charge", 3.75, 4.0)];

/// First picture of a section.
pub fn start(name: &str) -> usize {
    PLAN.iter().take_while(|s| s.name != name).map(|s| s.bars * BAR_FRAMES).sum()
}
pub fn frames() -> usize {
    PLAN.iter().map(|s| s.bars * BAR_FRAMES).sum()
}
/// The harmony at a picture of the film.
pub fn chord_at(frame: f64) -> Chord {
    let (mut f, mut last) = (frame.max(0.0), None);
    for s in PLAN {
        let n = (s.bars * BAR_FRAMES) as f64;
        let ch = s.chords();
        if f < n {
            let beat = f / 16.0;
            return ch.iter().rev().find(|c| c.t <= beat + 1e-6).unwrap_or(&ch[0]).clone();
        }
        f -= n;
        last = ch.last().cloned();
    }
    last.unwrap()
}

impl Section {
    /// Which bar of the material sounds in bar `i`.
    fn source(&self, i: usize) -> usize {
        if i + 1 == self.bars { self.own - 1 } else { i % (self.own - 1).max(1) }
    }
    fn chords(&self) -> Vec<Chord> {
        let own = chords(BAR, 0, self.harmony);
        let bar = |i: usize| own.iter().filter(move |c| (c.t / BAR) as usize == i);
        (0..self.bars).flat_map(|i| bar(self.source(i)).map(move |c| Chord { t: c.t + (i as f64 - (c.t / BAR).floor()) * BAR, ..c.clone() })).collect()
    }
    /// Notes written for `own` bars, laid out over `bars`.
    fn fit(&self, l: &Line) -> Line {
        if self.bars == self.own {
            return l.clone();
        }
        let mut out = vec![];
        for i in 0..self.bars {
            let k = self.source(i);
            let goes_on = i + 1 < self.bars && self.source(i + 1) == k + 1;
            for n in l.iter().filter(|n| (n.t / BAR + 1e-9) as usize == k) {
                let room = (k + 1) as f64 * BAR - n.t;
                out.push(Note { t: n.t + (i as f64 - k as f64) * BAR, d: if goes_on { n.d } else { n.d.min(room) }, ..*n });
            }
        }
        out
    }
    /// The same for a moment.
    fn moment(&self, beat: f64) -> f64 {
        let bar = (beat / BAR + 1e-9) as usize;
        if bar + 1 >= self.own { beat + (self.bars as f64 - self.own as f64) * BAR } else { beat }
    }
}

// --------------------------------------------------------------------- band

/// Seconds, pitch.
type Maker = fn(f64, f64, &Rng) -> Stereo;
#[derive(Clone)]
enum Who {
    /// A bowed section and how much it trembles.
    Long(&'static Bowed, f64),
    Short(&'static Bowed),
    Blow(&'static Brass),
    Braam,
    /// Effort, bite, and the vowel over beats.
    Choir(f64, f64, &'static [(f64, f64)]),
    Viol(usize, f64),
    Pluck(&'static Gut),
    Bar(Bars),
    Flute,
    Glass,
    /// Seconds of glide and how far the throat opens.
    Hum(f64, f64),
    Deep(f64),
    /// Attack and release.
    Cicada(f64, f64),
    Horde,
    /// Reversed chords that end where the notes end.
    Suck,
    /// Anything made to a length, on a pitch.
    Scene(Maker),
}
use Who::*;

struct Track {
    name: &'static str,
    who: Who,
    lines: Vec<Line>,
    /// LUFS of its loudest 400 ms within the section, before that is levelled.
    loud: f64,
    pan: f64,
    /// dB sent to the stage and to the hall.
    stage: f64,
    hall: f64,
    habit: Habit,
    /// Gain in dB over beats.
    ride: Vec<(f64, f64)>,
    /// dB by which every note falls back once it has been struck.
    fall: f64,
    /// Hz above which it is not heard, 0 for none.
    lid: f64,
    /// Plays on when the others are cut off.
    over: bool,
}
impl Track {
    fn pan(&mut self, x: f64) -> &mut Track {
        self.pan = x;
        self
    }
    fn rooms(&mut self, stage: f64, hall: f64) -> &mut Track {
        (self.stage, self.hall) = (stage, hall);
        self
    }
    fn ride(&mut self, p: &[(f64, f64)]) -> &mut Track {
        self.ride = p.to_vec();
        self
    }
    fn fall(&mut self, x: f64) -> &mut Track {
        self.fall = x;
        self
    }
    fn lid(&mut self, hz: f64) -> &mut Track {
        self.lid = hz;
        self
    }
    fn over(&mut self) -> &mut Track {
        self.over = true;
        self
    }
    /// Plucked and bowed short, the note is over before it is held.
    fn sustains(&self) -> bool {
        matches!(self.who, Long(..) | Blow(_) | Braam | Choir(..) | Viol(..) | Flute | Glass | Hum(..) | Deep(_) | Cicada(..))
    }
}
const OFF: f64 = -90.0;

pub struct Band {
    ch: Vec<Chord>,
    tracks: Vec<Track>,
    /// Beat at which all but the tracks marked `over` are cut off, and the seconds that takes.
    cut: Option<(f64, f64)>,
    /// Hz, width and dB, for the whole.
    tone: Vec<(f64, f64, f64)>,
    /// dB by which everything held steps back when the big drums strike.
    pump: f64,
    /// dB more or less of the hall for everybody.
    wash: f64,
}
impl Band {
    fn add(&mut self, name: &'static str, who: Who, loud: f64, lines: Vec<Line>) -> &mut Track {
        let (pan, stage, hall, lag, loose, touch, roll) = match &who {
            Long(b, _) => (seat(b.name), OFF, -8.0, -0.022, 0.007, 0.05, 0.0),
            Short(b) => (seat(b.name), -9.0, -13.0, 0.0, 0.0028, 0.07, 0.0),
            Blow(_) => (0.0, -14.0, -8.0, -0.010, 0.005, 0.05, 0.0),
            Braam => (0.0, OFF, -8.0, 0.0, 0.0, 0.0, 0.0),
            Choir(..) => (0.0, OFF, -5.0, -0.030, 0.010, 0.05, 0.0),
            Viol(..) => (-0.12, OFF, -6.0, -0.02, 0.010, 0.04, 0.0),
            Pluck(_) => (-0.2, -16.0, -9.0, 0.0, 0.005, 0.08, 0.008),
            Bar(_) => (0.1, -12.0, -10.0, 0.0, 0.004, 0.09, 0.006),
            Flute => (0.15, OFF, -6.0, 0.0, 0.010, 0.05, 0.0),
            Glass => (0.0, OFF, -3.0, -0.10, 0.020, 0.06, 0.03),
            Hum(..) => (0.0, -16.0, OFF, 0.0, 0.002, 0.03, 0.0),
            Deep(_) => (0.0, OFF, OFF, 0.0, 0.0, 0.0, 0.0),
            Cicada(..) => (0.0, OFF, -7.0, 0.0, 0.01, 0.05, 0.0),
            Horde => (0.0, -8.0, -17.0, 0.0, 0.0028, 0.07, 0.0),
            Suck => (0.0, OFF, OFF, 0.0, 0.0, 0.0, 0.0),
            Scene(_) => (0.0, OFF, -14.0, 0.0, 0.0, 0.0, 0.0),
        };
        self.tracks.push(Track { name, who, lines, loud, pan, stage, hall, habit: Habit { lag, loose, touch, roll }, ride: vec![], fall: 0.0, lid: 0.0, over: false });
        self.tracks.last_mut().unwrap()
    }
    fn drums(&mut self, name: &'static str, loud: f64, v: f64, sixteenths: &str) -> &mut Track {
        self.strokes(name, loud, v, sixteenths, 16)
    }
    /// The same, twice as fine.
    fn rolls(&mut self, name: &'static str, loud: f64, v: f64, fine: &str) -> &mut Track {
        self.strokes(name, loud, v, fine, 32)
    }
    fn strokes(&mut self, name: &'static str, loud: f64, v: f64, s: &str, steps: usize) -> &mut Track {
        for (i, bar) in s.split('|').enumerate() {
            let n = bar.chars().filter(|c| !" !,".contains(*c)).count();
            assert!(n == steps, "{name}, bar {}: {n} strokes for {steps} in {bar}", i + 1);
        }
        let t = self.add(name, Horde, loud, vec![Pen::new(BAR).v(v).hits(BAR / steps as f64, s).done()]);
        // Small and fast ones stand closer: their echo would only blur them.
        if !s.contains(['O', 'B', 'A', 'P', 'K', 'Z']) {
            t.rooms(-13.0, -20.0);
        }
        t
    }
    fn voiced(&self, n: usize, lo: f64, hi: f64, around: &[&Line]) -> Voiced {
        Voiced::around(&self.ch, BAR, n, lo, hi, around)
    }
    /// The bass of the harmony at or above `lo`, struck anew with every chord.
    fn roots(&self, lo: f64, v: f64) -> Line {
        self.ch.iter().map(|c| Note { t: c.t, d: c.d, p: c.low(lo), v, fl: 0 }).collect()
    }
}
/// From the front: high strings left, low strings right.
fn seat(name: &str) -> f64 {
    match name {
        "violins" => -0.35,
        "violas" => 0.12,
        "celli" => 0.32,
        _ => 0.12,
    }
}
fn ln(v: f64, s: &str) -> Line {
    Pen::new(BAR).v(v).w(s).done()
}
fn lns(v: f64, s: &[&str]) -> Vec<Line> {
    s.iter().map(|s| ln(v, s)).collect()
}
/// The voices of a voicing as lines, tied where they can be.
fn tied(v: &Voiced, vel: f64) -> Vec<Line> {
    (0..v.vo[0].len()).map(|i| v.inner(0, 99, i, vel, 6.0)).collect()
}
/// The same, struck where `pat` has a mark, sixteen to the bar: `X` holds until the
/// next mark, `x` is short.
fn struck(v: &Voiced, vel: f64, pat: &str) -> Vec<Line> {
    let pat: Vec<char> = pat.chars().filter(|c| !" |".contains(*c)).collect();
    (0..v.vo[0].len())
        .map(|k| {
            let mut l: Line = vec![];
            for (i, c) in pat.iter().enumerate().filter(|(_, c)| **c != '.') {
                let t = i as f64 * 0.25;
                let Some(j) = v.ch.iter().rposition(|c| c.t <= t + 1e-6) else { continue };
                let end = pat[i + 1..].iter().position(|c| *c != '.').map_or(pat.len(), |n| i + 1 + n) as f64 * 0.25;
                let lean = if i % 8 == 0 { 1.0 } else { 0.88 };
                l.push(Note { t, d: if *c == 'x' { 0.22 } else { end - t }, p: v.vo[j][k], v: vel * lean, fl: 0 });
            }
            l
        })
        .collect()
}
/// The running figure of the war music, eight sixteenths leaning on 1, 4 and 7. In it
/// the theme goes by at four times its speed.
fn run(ch: &[Chord], lo: f64, v: f64) -> Line {
    let mut l = vec![];
    for c in ch {
        let fig: [f64; 8] = match c.name.as_str() {
            "Gm" | "Bbm" => [0.0, 0.0, 5.0, 7.0, 0.0, 10.0, 7.0, 0.0],
            "C" | "G" | "Eb" => [0.0, 0.0, 7.0, 9.0, 0.0, 12.0, 10.0, 0.0],
            "C/E" => [0.0, 0.0, 3.0, 5.0, 0.0, 8.0, 3.0, 0.0],
            "Bb" | "F" | "Ab" | "Db" | "Gb" | "Fmaj7" => [0.0, 0.0, 7.0, 9.0, 0.0, 12.0, 11.0, 0.0],
            "G/D" => [0.0, 0.0, 5.0, 9.0, 0.0, 12.0, 9.0, 0.0],
            _ => [0.0, 0.0, 5.0, 7.0, 0.0, 10.0, 8.0, 0.0],
        };
        for i in 0..(c.d * 4.0).round() as usize {
            let lean = if [0, 3, 6].contains(&(i % 8)) { 1.0 } else { 0.72 };
            l.push(Note { t: c.t + i as f64 * 0.25, d: 0.25, p: c.low(lo) + fig[i % 8], v: v * lean, fl: 0 });
        }
    }
    l
}
/// One pitch per chord in a rhythm of sixteenths: `X` strong, `x` weak.
fn pulse(ch: &[Chord], lo: f64, v: f64, pat: &str) -> Line {
    let pat: Vec<char> = pat.chars().filter(|c| !" |".contains(*c)).collect();
    let end = ch.last().map_or(0.0, |c| c.t + c.d);
    (0..(end * 4.0).round() as usize)
        .filter(|i| pat[i % pat.len()] != '.')
        .map(|i| {
            let t = i as f64 * 0.25;
            let c = ch.iter().rev().find(|c| c.t <= t + 1e-6).unwrap();
            let gap = (1..8).find(|k| pat[(i + k) % pat.len()] != '.').unwrap_or(8) as f64 * 0.25;
            Note { t, d: gap.min(end - t), p: c.low(lo), v: if pat[i % pat.len()] == 'X' { v } else { v * 0.74 }, fl: 0 }
        })
        .collect()
}
/// Many hands: every note repeated `step` beats apart for as long as it lasts.
fn trem(l: &Line, step: f64) -> Line {
    let mut out = vec![];
    for n in l {
        let k = (n.d / step).round().max(1.0) as usize;
        out.extend((0..k).map(|i| Note { t: n.t + i as f64 * step, d: step, v: n.v * if i == 0 { 1.0 } else if i % 2 == 0 { 0.8 } else { 0.66 }, ..*n }));
    }
    out
}
fn up(l: &Line, semis: f64) -> Line {
    shift(l, 0.0, semis)
}

// --------------------------------------------------------------- performance

/// A line in seconds. Hard strokes, and all that falls on a cut, are led by somebody
/// who is exactly on time; the rest is played by people.
fn timed(l: &Line, h: Habit, strict: bool, g: &Rng) -> Vec<Ev> {
    let bars = l.last().map_or(1, |n| (n.t / BAR) as usize + 1);
    let mut ev = perform(l, &Tempo::new(BAR, bars, &[(0.0, BPM)], 1.0, 0.0), h, g);
    for (e, n) in ev.iter_mut().zip(l) {
        if n.t < 1e-6 || strict && n.v > 0.9 {
            e.t = n.t * BEAT;
        } else if n.v > 0.9 {
            // Voices and bows may lean into an accent, but not give it away.
            e.t = e.t.max(n.t * BEAT - 0.008);
        }
    }
    ev
}
fn play(t: &Track, len: usize, section: &str) -> Stereo {
    let g = Rng::named(t.name, section.bytes().map(usize::from).sum());
    let strict = matches!(t.who, Horde | Short(_) | Blow(_) | Bar(_) | Pluck(_) | Braam);
    let mut ev: Vec<Vec<Ev>> = t.lines.iter().filter(|l| !l.is_empty()).map(|l| timed(l, t.habit, strict, &g)).collect();
    if t.sustains() && !matches!(t.who, Glass | Cicada(..)) {
        for (e, l) in ev.iter_mut().zip(t.lines.iter().filter(|l| !l.is_empty())) {
            legato(e, l);
        }
    }
    let flat = |ev: &[Vec<Ev>]| {
        let mut v = ev.concat();
        v.sort_by(|a, b| a.t.total_cmp(&b.t));
        v
    };
    // Strong and weak notes of an instrument, evened out over all its lines.
    let level = |ev: &mut Vec<Vec<Ev>>, f: &dyn Fn(&[Ev], usize, &Rng) -> Stereo| {
        let mut all = ev.concat();
        even(&mut all, f);
        ev.iter_mut().flatten().zip(all).for_each(|(e, a)| e.g = a.g);
    };
    match &t.who {
        Long(b, trem) => {
            level(&mut ev, &|e, n, g| bowed(&[e.to_vec()], b, *trem, n, g));
            bowed(&ev, b, *trem, len, &g)
        }
        Short(b) => {
            level(&mut ev, &|e, n, g| spicc(e, b, n, g));
            spicc(&flat(&ev), b, len, &g)
        }
        Blow(b) => {
            level(&mut ev, &|e, n, g| brass(&[e.to_vec()], b, n, g));
            brass(&ev, b, len, &g)
        }
        Pluck(b) => {
            level(&mut ev, &|e, n, g| b.play(e, n, g));
            b.play(&flat(&ev), len, &g)
        }
        Bar(k) => {
            level(&mut ev, &|e, n, g| bars(*k, e, n, g));
            bars(*k, &flat(&ev), len, &g)
        }
        Viol(n, size) => ev.iter().fold(Stereo::new(len), |mut s, e| {
            s.mix(&viols(e, *n, *size, len, &g), 1.0);
            s
        }),
        Flute => ev.iter().fold(Stereo::new(len), |mut s, e| {
            s.mix(&flute(e, len, &g), 1.0);
            s
        }),
        Braam => braam(&flat(&ev), len, &g),
        Choir(effort, bite, vowel) => {
            let v = curve(&vowel.iter().map(|(b, x)| (b * BEAT, *x)).collect::<Vec<_>>());
            // Fewer singers to a line when there are many lines.
            let n = if ev.len() > 3 { 9 } else { 12 };
            chorus(&ev, &Chorus { n, effort: *effort, attack: 0.085, bite: *bite }, &v, len, &g)
        }
        Glass => glass(&flat(&ev), len, &g),
        Hum(glide, throat) => hum(&flat(&ev), 5, *glide, *throat, len, &g),
        Deep(glide) => deep(&flat(&ev), *glide, len, &g),
        Cicada(a, r) => cicadas(&flat(&ev), *a, *r, len, &g),
        Horde => horde(&flat(&ev), len, &g),
        Suck => {
            let (mut s, all) = (Stereo::new(len), flat(&ev));
            for (i, e) in all.iter().enumerate().filter(|(i, e)| *i == 0 || all[i - 1].t < e.t) {
                let notes: Vec<f64> = all[i..].iter().take_while(|n| n.t == e.t).map(|n| n.p).collect();
                s.mix_at(&suck(e.d, &notes, &g), ns(e.t), e.v);
            }
            s
        }
        Scene(make) => {
            let mut s = Stereo::new(len);
            for e in flat(&ev) {
                s.mix_at(&make(e.d, e.p, &g), ns(e.t), e.v);
            }
            s
        }
    }
}

/// Lets at most eight threads work through `n` jobs: somebody else is using this machine.
pub fn crew(n: usize, job: impl Fn(usize) + Sync) {
    let next = AtomicUsize::new(0);
    let hands = std::thread::available_parallelism().map_or(4, |n| n.get()).min(8).min(n);
    std::thread::scope(|s| {
        for _ in 0..hands {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= n {
                    break;
                }
                job(i);
            });
        }
    });
}

impl Section {
    fn band(&self) -> Band {
        let mut b = Band { ch: chords(BAR, 0, self.harmony), tracks: vec![], cut: None, tone: vec![], pump: 0.0, wash: 0.0 };
        (self.write)(&mut b);
        // The giants are tuned to the bass.
        for t in b.tracks.iter_mut() {
            for l in t.lines.iter_mut() {
                for n in l.iter_mut().filter(|n| matches!(t.who, Horde) && n.p == 'O' as u32 as f64) {
                    n.fl = b.ch.iter().rev().find(|c| c.t <= n.t + 1e-6).unwrap_or(&b.ch[0]).low(29.0) as u32;
                }
                *l = self.fit(l);
            }
            t.ride.iter_mut().for_each(|p| p.0 = self.moment(p.0));
        }
        b.ch = self.chords();
        b.cut = b.cut.map(|(t, d)| (self.moment(t), d));
        b
    }
    pub fn sec(&self) -> f64 {
        self.bars as f64 * BAR * BEAT
    }
    fn file(&self) -> PathBuf {
        out::root().join(format!("build/film/score/{}.wav", self.name))
    }
    /// What `perform_all` left of this section.
    fn played(&self) -> Option<Stereo> {
        let b = std::fs::read(self.file()).ok()?;
        let b = b.get(44..)?;
        if b.len() != 8 * (ns(self.sec()) + ns(self.ring)) {
            return None;
        }
        let f = |i: usize| f32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
        Some(Stereo { l: (0..b.len() / 8).map(|i| f(8 * i)).collect(), r: (0..b.len() / 8).map(|i| f(8 * i + 4)).collect() })
    }
}
/// Samples for which the drums' claim to room stays the same.
const STEP: usize = 64;
/// How much room the big drums claim, 0 to 1.
fn pumped(b: &Band, len: usize) -> Vec<f64> {
    let mut r = vec![0f64; len / STEP + 1];
    for n in b.tracks.iter().filter(|t| matches!(t.who, Horde)).flat_map(|t| t.lines.iter().flatten()) {
        let w = match n.p as u8 {
            b'O' => 1.0,
            b'B' => 0.75,
            b'K' | b'T' => 0.45,
            _ => continue,
        } * n.v.powi(2).min(1.0);
        let from = ns((n.t * BEAT - 0.008).max(0.0)) / STEP;
        for (i, r) in r.iter_mut().enumerate().skip(from).take(ns(0.5) / STEP) {
            let t = (i * STEP) as f64 / SR - n.t * BEAT;
            *r = r.max(w * smooth((t + 0.008) / 0.008) * (-(t - 0.035).max(0.0) / 0.085).exp());
        }
    }
    r
}
/// Low notes pile up when drums, brass and wings meet on one pitch, and thin out when
/// they do not: brings what lies below 120 Hz closer to its mean.
fn floor(x: &mut Stereo, n: usize) {
    let (mut a, mut b) = (Biquad::lp(120.0, 0.7), Lp1::new(240.0));
    let low: Buf = x.l.iter().zip(&x.r).map(|(l, r)| b.run(a.run((l + r) as f64 * 0.5)) as f32).collect();
    let mut env = Lp1::new(7.0);
    let e: Vec<f64> = low.iter().map(|s| env.run((*s as f64).powi(2)).max(1e-12)).collect();
    let mean = e[..n].iter().sum::<f64>() / n as f64;
    let ahead = ns(0.018);
    let g: Vec<f64> = (0..e.len())
        .map(|i| {
            let d = 10.0 * (e[(i + ahead).min(e.len() - 1)] / mean).log10();
            -0.65 * (d - 1.0).max(0.0) + 0.35 * (-2.0 - d).clamp(0.0, 8.0)
        })
        .collect();
    for c in [&mut x.l, &mut x.r] {
        let (mut a, mut b) = (Biquad::lp(120.0, 0.7), Lp1::new(240.0));
        for (s, g) in c.iter_mut().zip(&g) {
            *s += (b.run(a.run(*s as f64)) * (db(*g) - 1.0)) as f32;
        }
    }
}
/// Balances, places in the rooms, joins and levels. Also returns a line per track.
fn mixdown(s: &Section, b: &Band, stems: &[Stereo], table: bool) -> (Stereo, Vec<String>) {
    let (n, len) = (ns(s.sec()), stems[0].len());
    let new = || Stereo::new(len);
    let (mut skins, mut rest, mut over, mut to_stage, mut to_hall) = (new(), new(), new(), new(), new());
    let mut notes = vec![];
    let room = pumped(b, len);
    for (t, x) in b.tracks.iter().zip(stems) {
        let mut x = x.clone();
        if !t.ride.is_empty() {
            let c = curve(&t.ride);
            for ch in [&mut x.l, &mut x.r] {
                for (i, v) in ch.chunks_mut(64).enumerate() {
                    scale(v, db(c.at(i as f64 * 64.0 / SR / BEAT)));
                }
            }
        }
        if t.lid > 0.0 {
            x.eq(Biquad::lp(t.lid, 0.6));
        }
        if t.fall > 0.0 {
            let mut at: Vec<f64> = t.lines.iter().flatten().map(|n| n.t * BEAT).collect();
            at.sort_by(f64::total_cmp);
            at.dedup_by(|b, a| *b - *a < 0.03);
            let mut k = 0;
            for i in 0..x.len().div_ceil(STEP) {
                let now = (i * STEP) as f64 / SR + 0.02;
                while k + 1 < at.len() && at[k + 1] <= now {
                    k += 1;
                }
                let g = db(-t.fall * (1.0 - (-(now - at[k] - 0.07).max(0.0) / 0.13).exp()));
                for c in [&mut x.l, &mut x.r] {
                    let end = ((i + 1) * STEP).min(c.len());
                    scale(&mut c[i * STEP..end], g);
                }
            }
        }
        let l = loudness(&[&x.l[..n], &x.r[..n]]);
        if l.m < -100.0 {
            continue;
        }
        let k = db(t.loud - l.m);
        let a = (t.pan + 1.0) * PI / 4.0;
        scale(&mut x.l, k * a.cos() * 1.4142);
        scale(&mut x.r, k * a.sin() * 1.4142);
        if table {
            // Whole, loudest, highest, and how much of it lies in the middle and at the top.
            let band = |lo: f64, hi: f64| {
                let mut m: Buf = x.l[..n].iter().zip(&x.r[..n]).map(|(l, r)| (l + r) * 0.5).collect();
                [Biquad::hp(lo, 0.7), Biquad::lp(hi, 0.7)].into_iter().for_each(|f| f.on(&mut m));
                to_db(rms(&m) + 1e-9)
            };
            notes.push(format!("   {:16} {:6.1} LUFS, loudest {:6.1}, peak {:5.1} dB; 0.6-2.5 kHz {:5.1}, above {:5.1}", t.name, l.i + to_db(k), t.loud, to_db(peak(&x.l).max(peak(&x.r))), band(600.0, 2500.0), band(2500.0, 16000.0)));
        }
        if t.over {
            over.mix(&x, 1.0);
            continue;
        }
        if b.pump > 0.0 && !matches!(t.who, Horde) {
            // Bows and plectrums strike with the drums, so they give way less.
            let k = b.pump * if t.sustains() { 1.0 } else { 0.4 };
            for c in [&mut x.l, &mut x.r] {
                c.chunks_mut(STEP).zip(&room).for_each(|(c, r)| scale(c, db(-k * r)));
            }
        }
        if matches!(t.who, Horde) { &mut skins } else { &mut rest }.mix(&x, 1.0);
        for (bus, send, more) in [(&mut to_stage, t.stage, 0.0), (&mut to_hall, t.hall, b.wash)] {
            if send > OFF {
                bus.mix(&x, db(send + more));
            }
        }
    }
    // Skins give way a little when everybody hits at once.
    limit(&mut [&mut skins.l, &mut skins.r], 1.7, 0.030);
    warm(&mut skins.l, 0.45);
    warm(&mut skins.r, 0.45);
    rest.mix(&skins, 1.0);
    for (mut bus, room, low) in [(to_stage, stage(), 95.0), (to_hall, hall(), 140.0)] {
        bus.eq(Biquad::hp(low, 0.6));
        let wet = room.alone(&bus);
        rest.mix(&wet, 1.0);
    }
    for (f, q, gain) in &b.tone {
        tone(&mut rest, *f, *q, *gain);
    }
    if b.pump > 0.0 {
        floor(&mut rest, n);
    }
    if let Some((beat, sec)) = b.cut {
        for c in [&mut rest.l, &mut rest.r] {
            shape(c, |t| 1.0 - smooth((t - beat * BEAT) / sec));
        }
    }
    rest.mix(&over, 1.0);
    let k = db(s.level - loudness(&[&rest.l[..n], &rest.r[..n]]).i);
    let ring = ns(s.ring);
    rest.scale(k);
    limit(&mut [&mut rest.l, &mut rest.r], 0.85, 0.07);
    for c in [&mut rest.l, &mut rest.r] {
        c.resize(n + ring, 0.0);
        fade(c, 0.0, s.ring.max(0.002));
    }
    (rest, notes)
}

/// Plays the sections whose names are wanted, or that were never played at their
/// present length, and leaves each in build/film/score.
pub fn perform_all(want: &(dyn Fn(&str) -> bool + Sync), table: bool) {
    std::fs::create_dir_all(out::root().join("build/film/score")).unwrap();
    let todo: Vec<(&Section, Band)> = PLAN.iter().filter(|s| want(s.name) || s.played().is_none()).map(|s| (s, s.band())).collect();
    let jobs: Vec<(usize, usize)> = todo.iter().enumerate().flat_map(|(i, (_, b))| (0..b.tracks.len()).map(move |k| (i, k))).collect();
    let done: Vec<Mutex<Vec<Option<Stereo>>>> = todo.iter().map(|(_, b)| Mutex::new(b.tracks.iter().map(|_| None).collect())).collect();
    crew(jobs.len(), |j| {
        let (i, k) = jobs[j];
        let (s, b) = &todo[i];
        let clock = std::time::Instant::now();
        let x = play(&b.tracks[k], ns(s.sec() + s.ring.max(0.3)), s.name);
        if table && clock.elapsed().as_secs_f64() > 2.0 {
            out::say(&format!("   {} {}: {:.1} s of work", s.name, b.tracks[k].name, clock.elapsed().as_secs_f64()));
        }
        let mut all = done[i].lock().unwrap();
        all[k] = Some(x);
        if all.iter().all(|x| x.is_some()) {
            // The last one in mixes.
            let stems: Vec<Stereo> = all.iter_mut().map(|x| x.take().unwrap()).collect();
            drop(all);
            let (x, notes) = mixdown(s, b, &stems, table);
            out::write_wav(&s.file(), &[&x.l, &x.r]);
            if table {
                out::say(&format!("{} ({} bars at {:.1} LUFS)\n{}", s.name, s.bars, s.level, notes.join("\n")));
            }
        }
    });
}
/// All sections one after another, as they were last played.
pub fn assemble() -> Stereo {
    let mut s = Stereo::new(frames() * 1600);
    for p in PLAN {
        s.mix_at(&p.played().expect("a section that was not played"), start(p.name) * 1600, 1.0);
    }
    s
}
/// Has the proof-reader of the game's music go through every section.
pub fn proof(want: &dyn Fn(&str) -> bool) {
    for s in PLAN.iter().filter(|s| want(s.name)) {
        let b = s.band();
        let mut parts = vec![];
        for t in b.tracks.iter().filter(|t| !matches!(t.who, Horde | Scene(_) | Suck)) {
            for l in &t.lines {
                parts.push(part(t.name, if t.sustains() { Voice::Viols(1, 1.0) } else { Voice::Lute }, l.clone(), 0.0));
            }
        }
        music::proof(&Piece {
            key: s.name,
            title: "",
            mood: "",
            tonic: "",
            bpm: BPM,
            looped: false,
            bar: BAR,
            bars: s.bars,
            tempo: Tempo::new(BAR, s.bars, &[(0.0, BPM)], 1.0, 0.0),
            harmony: b.ch.clone(),
            open: &[],
            space: &HOLLOW,
            parts,
            level: 0.0,
        });
    }
}

// ------------------------------------------------------------------ sections

/// The theme of the war music, two of its bars in one.
const THEME: &str = "D4:1.5 G4:.5 A4:2 | C5:1.5 Bb4:.5 G4:2 | A4:1.5 C5:.5 E5:2 | D5:1 Bb4:.5 G4:.5 A4:2";

/// An ant, very close: a drone, dew on glass, and something ticking inside the head.
fn face(b: &mut Band) {
    b.add("celli", Long(&CELLI, 0.0), -30.0, lns(0.36, &["D2:8", "A2:8"])).ride(&[(0.0, 1.0), (1.0, -1.0), (4.0, 0.0), (8.0, -1.0)]);
    b.add("basses", Long(&BASSES, 0.0), -32.0, lns(0.42, &["D1:8"])).ride(&[(0.0, -5.0), (5.0, 0.0)]);
    b.add("glass", Glass, -32.0, vec![ln(0.5, "A5:2.5 E6:2.5 D6:3")]);
    b.add("dew", Bar(Bars::Quartz), -41.0, vec![ln(0.4, "r:.375 A6:.25 r:2.625 D7:.25 r:3 A6:.25 r:1.25")]).rooms(OFF, -3.0);
    b.add("breath", Scene(|d, _, g| breath(d, g)), -35.0, vec![ln(0.8, "r:.25 C4:3.25 r:1 C4:3.25 r:.25")]);
    b.drums("mandibles", -33.0, 0.42, "...c..,c.c.....,c.|...c..,c...c.,c..c").rooms(-10.0, -8.0);
    b.add("cicadas", Cicada(2.5, 1.0), -40.0, vec![ln(0.8, "D5+A5:8")]);
    b.tone = vec![(3000.0, 0.6, 1.0), (9000.0, 0.5, 2.0)];
}
/// The trail in the sun: one player remembers how the theme begins.
fn trail(b: &mut Band) {
    b.add("viol", Viol(1, 1.4), -26.5, vec![ln(0.6, "(D4:1.5 (G4:.5 A4:2 | (C5:1.5 B4:2.5")]);
    b.add("lute", Pluck(&LUTE), -29.5, vec![ln(0.42, "D3:.5 A3 D4 E4 A4 E4 D4 A3 | D3 B3 D4 G4 B4 G4 D4 B3")]);
    b.add("harp", Pluck(&HARP), -34.0, vec![ln(0.4, "r:1.25 A5:.25 D6:.5 r:1.75 E6:.25 | r:1.25 G5:.25 B5:.5 r:1.25 D6:.75")]).pan(0.35).rooms(OFF, -4.0);
    b.add("celli", Long(&CELLI, 0.0), -31.5, lns(0.36, &["D2:4 | D2:4", "(A2:4 | D3:4"]));
    b.add("light", Long(&VIOLINS, 0.35), -35.0, lns(0.22, &["(E5:4 | D5:4", "(A5:4 | G5:4"])).rooms(OFF, -3.0).ride(&[(0.0, -10.0), (3.0, 0.0), (8.0, 0.0)]);
    b.drums("feet", -37.0, 0.4, "f.f.f.f.f.f.f.ff|f.f.f.f.f.f.ffff");
    b.drums("mandibles", -38.0, 0.35, "......c...c.....|...c..c.......c.").rooms(-9.0, -9.0);
    b.tone = vec![(3000.0, 0.6, 1.0), (9000.0, 0.5, 2.0)];
}
/// The stalk leans, falls and lands on the first beat of the second bar.
fn stalk(b: &mut Band) {
    let tune = ln(0.7, "(A4:1.5 (C5:.5 E5:2 | D5:4");
    b.add("viols", Viol(3, 1.4), -24.5, vec![tune.clone()]);
    b.add("flute", Flute, -29.0, vec![tune]);
    b.add("lute", Pluck(&LUTE), -28.0, vec![ln(0.5, "F3:.5 C4 E4 A4 C5 A4 E4 C4 | G3:.25 D4 G4 B4 D5 B4 G4 D4 G3 D4 G4 B4 D5 B4 G4 D4")]);
    b.add("harp", Pluck(&HARP), -31.0, vec![ln(0.5, "r:4 | G4:.25 B4 D5 G5 B5 G5 D5 B4 G4 B4 D5 G5 B5 G5 D5 B4")]).pan(0.35);
    b.add("violas", Long(&VIOLAS, 0.6), -30.0, lns(0.4, &["(C4:4 | B3:4", "(E4:4 | D4:4"])).ride(&[(0.0, -8.0), (4.0, 0.0)]);
    b.add("low strings", Long(&CELLI, 0.0), -27.0, lns(0.6, &["F2:4 | G2:4"])).ride(&[(0.0, -8.0), (3.9, 0.0), (8.0, -2.0)]);
    b.add("basses", Long(&BASSES, 0.0), -28.0, lns(0.6, &["F1:4 | G1:4"])).ride(&[(0.0, -9.0), (3.9, 0.0), (8.0, -2.0)]);
    let ch = cut_chords(&b.ch, 4.0);
    b.add("spiccato", Short(&CELLI), -30.0, vec![run(&ch, 43.0, 0.45)]).ride(&[(4.0, -8.0), (8.0, 2.0)]);
    b.add("horns", Blow(&HORNS), -30.0, lns(0.42, &["r:4 | G3:4", "r:4 | D4:4"])).ride(&[(4.0, -6.0), (8.0, 0.0)]);
    b.add("deep", Deep(0.05), -27.0, vec![ln(0.8, "r:4 | G1:3.5 r:.5")]).ride(&[(4.0, 0.0), (8.0, -10.0)]);
    b.drums("giants", -21.0, 0.80, "................|!O.......,O.....,O.");
    b.drums("drums", -27.0, 0.50, "................|!B.....,T...,T.,T.,T,T");
    b.drums("rims", -36.0, 0.4, "c...c...c...c.c.|c.c.c.c.c.cccccc");
    b.tone = vec![(650.0, 0.8, -2.0), (3000.0, 0.6, 1.5), (9000.0, 0.5, 2.5)];
}
/// The chords from `beat` on.
fn cut_chords(ch: &[Chord], beat: f64) -> Vec<Chord> {
    ch.iter().filter(|c| c.t >= beat - 1e-6).cloned().collect()
}
/// A colony in four seconds: everybody comes in, nobody stops.
fn colony(b: &mut Band) {
    let ch = b.ch.clone();
    let tune = ln(0.8, "(E5:1 G5 (F5 A5 | (G5 B5 (A5 C#6");
    let grow: &[(f64, f64)] = &[(0.0, 0.62), (2.0, 1.0)];
    b.add("violins", Long(&VIOLINS, 0.3), -20.0, vec![tune.clone(), up(&tune, -12.0)]).ride(&[(0.0, -7.0), (8.0, 0.0)]);
    let v = b.voiced(4, 52.0, 72.0, &[&tune]);
    b.add("choir", Choir(0.6, 0.2, &[(0.0, 0.0), (4.0, 0.8), (8.0, 2.0)]), -20.5, tied(&v, 0.85)).ride(&[(0.0, -13.0), (4.0, -6.0), (8.0, 0.0)]);
    b.add("violas", Short(&VIOLAS), -23.0, vec![swell(run(&ch, 52.0, 0.85), BAR, grow)]);
    b.add("celli", Short(&CELLI), -22.0, vec![swell(run(&ch, 40.0, 0.9), BAR, grow)]);
    b.add("basses", Long(&BASSES, 0.0), -23.0, vec![b.roots(28.0, 0.85)]).ride(&[(0.0, -8.0), (8.0, 0.0)]);
    let v = b.voiced(3, 60.0, 77.0, &[]);
    b.add("lute", Pluck(&LUTE), -25.0, vec![swell(v.arp(0, 2, "0121 0212", 0.25, 50.0, 0.8), BAR, grow)]);
    b.add("kantele", Pluck(&KANTELE), -27.0, vec![swell(up(&v.arp(0, 2, ".2.1.0.1", 0.25, 50.0, 0.8), 12.0), BAR, grow)]).pan(0.35);
    b.add("marimba", Bar(Bars::Marimba), -27.0, vec![swell(v.arp(0, 2, "2010 1021", 0.25, 50.0, 0.8), BAR, grow)]);
    let v = b.voiced(3, 50.0, 66.0, &[]);
    b.add("horns", Blow(&HORNS), -22.0, tied(&v, 0.8)).ride(&[(0.0, -30.0), (3.5, -16.0), (8.0, 0.0)]).pan(-0.2);
    b.add("trombones", Blow(&TROMBONES), -23.0, lns(0.85, &["r:4 | r:2 (D3:1 C#3:1", "r:4 | r:2 A3:2", "r:4 | r:2 E4:2"])).ride(&[(6.0, -12.0), (8.0, 0.0)]).pan(0.25);
    b.add("deep", Deep(0.05), -22.0, vec![b.roots(29.0, 0.9)]).ride(&[(0.0, -10.0), (8.0, 0.0)]);
    b.add("rise", Scene(|d, p, g| rise(d, p, g)), -21.0, vec![ln(1.0, "r:3 A3:5")]);
    let more: &[(f64, f64)] = &[(0.0, -9.0), (4.0, -4.0), (8.0, 0.0)];
    b.drums("barrels", -19.0, 0.95, "!B.......B.....B.|!B...B...!B.B.BBBB").ride(more);
    b.drums("drums", -20.0, 0.9, "....T..T....T.T,T|T.,T.T.,T.T,T,TTT,T,TT").ride(more);
    b.drums("rims", -28.0, 0.8, "..R...R...R..,RR.|R.,R.R.,R.R,R,RRR,R,RR").ride(more);
    b.rolls("tight", -25.0, 0.8, "................................|................S...S...S.S.SSSS").ride(more);
    b.drums("mandibles", -26.0, 0.9, "c.,cc,c.,cc,c.,cc,c.,cc|c.,cc,c.,ccK,c,ccKKKK").ride(more);
    b.drums("files", -29.0, 0.8, "h.H,hh.H,hh.H,hh.H,h|h,hH,hh,hH,hh,hH,hh,hH,h").ride(more);
    b.pump = 2.0;
}
/// The whole kingdom at once, for seven beats. The eighth is taken away.
fn kingdom(b: &mut Band) {
    let tune = ln(1.0, "D4:1.5 G4:.5 A4:2 | C5:1.5 Bb4:.5 G4:1 r:1");
    b.add("horns", Blow(&HORNS), -16.5, vec![tune.clone()]).pan(-0.2);
    b.add("trumpets", Blow(&TRUMPETS), -20.0, vec![tune.clone()]).pan(0.1);
    b.add("violins", Long(&VIOLINS, 0.0), -17.5, vec![up(&tune, 12.0), up(&tune, 24.0)]);
    b.add("choir", Choir(0.9, 0.3, &[(0.0, 2.0)]), -16.0, lns(1.0, &["Bb2:4 | C3:3 r:1", "F3:4 | G3:3 r:1", "D4:4 | E4:3 r:1", "(Bb4:2 A4:2 | (Bb4:2 C5:1 r:1", "F5:4 | (E5:1.5 G5:1.5 r:1"]));
    b.add("trombones", Blow(&TROMBONES), -18.5, lns(0.95, &["F3:4 | G3:3 r:1", "Bb3:4 | Bb3:3 r:1", "D4:4 | E4:3 r:1"])).pan(0.25);
    b.add("tubas", Blow(&TUBAS), -20.0, lns(0.95, &["Bb1:4 | C2:3 r:1"])).pan(0.12);
    b.add("celli", Long(&CELLI, 0.0), -21.0, lns(0.95, &["Bb2:4 | C3:3 r:1"]));
    b.add("basses", Long(&BASSES, 0.0), -21.0, lns(0.95, &["Bb1:4 | C2:3 r:1"]));
    b.add("violas", Long(&VIOLAS, 0.9), -22.0, lns(0.9, &["F4:4 | G4:3 r:1", "D4:4 | E4:3 r:1"]));
    b.add("harp", Pluck(&HARP), -22.5, vec![ln(0.8, "Bb2:.25 F3 Bb3 D4 F4 A4 D5 F5 A5 F5 D5 A4 F4 D4 A4 D5 | C3 G3 C4 E4 G4 Bb4 E5 G5 Bb5 G5 E5 Bb4 r:1")]).pan(0.3);
    b.add("bells", Bar(Bars::Quartz), -26.0, vec![up(&tune, 24.0)]);
    b.add("cicadas", Cicada(0.03, 0.10), -25.0, vec![ln(1.0, "D5+F5+D6:4 | C5+E5+G5+Bb5:3 r:1")]);
    b.add("deep", Deep(0.05), -18.0, vec![ln(1.0, "Bb1:4 | C2:2.8 r:1.2")]);
    b.drums("giants", -14.0, 1.0, "!O.......O...O.O.|!O.......O.......");
    b.drums("barrels", -16.5, 1.0, "!B.....B.B...B.BB|!B.....B.B.......");
    b.drums("drums", -19.0, 0.9, "!T.,T!T.,T!T,T!T.,T!T,T,T!T,T|!T.,T!T.,T!T,T!TTTT....");
    b.drums("wing cases", -21.0, 1.0, "Z...............|Z...............").rooms(OFF, -8.0);
    b.drums("mandibles", -20.5, 1.0, "....K.......K...|....K...........");
    b.drums("files", -27.0, 0.9, "h.H,hh.H,hh.H,hh.H,h|h.H,hh.H,hh.H,h....");
    b.add("back", Suck, -18.0, vec![ln(1.0, "r:4 | r:3 D3+A3+D4+F4+A4:1")]).over();
    b.cut = Some((7.0, 0.16));
    b.pump = 3.0;
    b.wash = -1.5;
    b.tone = FULL.to_vec();
}
/// Many sustained voices pile up around 1 kHz and leave the floor of the brass thin.
const FULL: [(f64, f64, f64); 3] = [(118.0, 0.8, 2.0), (950.0, 0.7, -2.5), (9000.0, 0.5, 1.5)];
/// Ants. The theme in hundreds of plucks and clicks; nobody does much, but nobody rests.
fn ants(b: &mut Band) {
    let ch = b.ch.clone();
    let tune = ln(0.95, "D4:1.5 G4:.5 A4:2 | D5:1 Bb4:.5 G4:.5 A4:2");
    b.add("lute", Pluck(&LUTE), -18.0, vec![trem(&tune, 0.125)]);
    b.add("kantele", Pluck(&KANTELE), -19.0, vec![trem(&up(&tune, 12.0), 0.125)]).pan(0.4);
    b.add("bells", Bar(Bars::Quartz), -25.0, vec![up(&tune, 24.0)]);
    b.add("husks", Bar(Bars::Husk), -21.0, vec![run(&ch, 62.0, 0.95)]).pan(-0.45);
    b.add("marimba", Bar(Bars::Marimba), -21.0, vec![shift(&run(&ch, 50.0, 0.9), 0.0, 0.0)]).pan(0.4);
    b.add("violas", Short(&VIOLAS), -20.0, vec![run(&ch, 62.0, 0.9)]);
    b.add("celli", Short(&CELLI), -19.0, vec![run(&ch, 50.0, 0.95)]);
    b.add("basses", Short(&BASSES), -20.0, vec![pulse(&ch, 33.0, 0.95, "X.xX.xX.")]);
    b.add("violins", Short(&VIOLINS), -23.0, vec![ln(0.9, "r:1.5 A5:.125 G5 F5 G5 r:1.5 A5:.125 Bb5 C6 D6 | r:.5 D6:.125 C6 Bb5 A5 r:1 A5:.125 G5 F5 E5 r:.5 C#5:.125 E5 G5 A5 >C#6 D6 E6 G6")]);
    let v = b.voiced(3, 45.0, 62.0, &[&tune]);
    b.add("trombones", Blow(&TROMBONES), -18.0, struck(&v, 1.0, "x.....x.........|x.......x.....x.")).pan(0.25);
    b.add("tubas", Blow(&TUBAS), -20.0, vec![pulse(&ch, 26.0, 1.0, "X...............").into_iter().map(|n| Note { d: 0.4, ..n }).collect()]).pan(0.12);
    b.add("horns", Blow(&HORNS), -22.0, vec![tune.clone()]).pan(-0.2).ride(&[(0.0, -3.0), (8.0, 0.0)]);
    b.add("deep", Deep(0.03), -20.0, vec![pulse(&ch, 29.0, 0.95, "X.....X.X.....X.").into_iter().map(|n| Note { d: n.d * 0.7, ..n }).collect()]);
    b.drums("giants", -15.5, 1.0, "!O...............|!O.......O.......");
    b.drums("barrels", -17.0, 0.9, "!B.....B.!B.....B.|!B.....B.!B...B.BB");
    b.drums("march", -18.0, 0.85, "!S..,S!S.,S.!S..,S!S.,S,S|!S..,S!S.,S.!S.,S,S!S,SSS");
    b.drums("drums", -20.0, 0.8, "..T..T.,T..T..T.,T|..T..T.,T..T.,TTTT");
    b.drums("rims", -24.0, 0.8, "!R.,RR!R.,RR!R.,RR!R.,RR|!R.,RR!R.,RR!R,R,RR!R,RRR").pan(-0.3);
    b.drums("mandibles", -20.0, 1.0, "....K.......K...|....K.......K.K.");
    b.rolls("clicks", -23.5, 0.75, "!c.,cc,c.,c.!c.,cc,c.,c,c!c.,cc,c.,c.!c.,cc,c.,cc|!c.,cc,c.,c.!c.,cc,c.,c,c!c.,cc,c.,c,c!c,cc,cc,ccc").pan(0.3);
    b.rolls("feet", -27.0, 0.8, "!f.,f.f.,f.!f.,f.f.,f.!f.,f.f.,f.!f.,f.f.,f.|!f.,f.f.,f.!f.,f.f.,f.!f.,f.f.,f.!f.,f.f.,f.");
    b.drums("wing cases", -23.0, 0.9, "Z...............|................").rooms(OFF, -8.0);
    b.pump = 2.5;
    b.tone = vec![(118.0, 0.8, 1.5), (1000.0, 0.8, -1.5)];
}
/// Beetles in the rain: the same notes at a third of the pace and five times the weight.
fn beetles(b: &mut Band) {
    let tune = ln(1.0, ">Bb2:1.5 Eb3:.5 F3:2 | >Ab3:1.5 Gb3:.5 Eb3:2");
    b.add("trombones", Blow(&TROMBONES), -14.5, vec![tune.clone()]).pan(0.2);
    b.add("tubas", Blow(&TUBAS), -16.5, vec![up(&tune, -12.0)]).pan(0.1);
    b.add("horns", Blow(&HORNS), -20.0, lns(0.9, &["F3:4 | Gb3:4", "Bb3:4 | Bb3:4", "Db4:4 | Db4:4"])).pan(-0.25);
    b.add("braam", Braam, -16.0, vec![ln(1.0, "Bb1:2.5 r:1.5 | Gb1:2 r:2")]);
    b.add("choir", Choir(0.7, 0.9, &[(0.0, 1.0), (8.0, 1.5)]), -18.5, lns(1.0, &[">Bb2:4 | >Gb2:4", ">F3:4 | >Gb3:4", ">Bb3:4 | >Bb3:4", ">Db4:4 | >Eb4:4"]));
    b.add("celli", Short(&CELLI), -20.0, vec![pulse(&b.ch, 34.0, 1.05, "X..x..x.X..x..x.")]);
    b.add("basses", Short(&BASSES), -20.0, vec![pulse(&b.ch, 28.0, 1.05, "X..x..x.X..x..x.")]);
    b.add("growl", Hum(0.12, 0.5), -21.0, vec![pulse(&b.ch, 30.0, 1.0, "X.......X.......")]);
    b.add("deep", Deep(0.05), -17.5, vec![b.roots(29.0, 1.0)]);
    b.add("rain", Scene(|d, _, g| rain(d, g)), -33.0, vec![ln(1.0, "C4:8")]);
    b.drums("giants", -13.0, 1.1, "!O.......O.......|!O.......O...O...");
    b.drums("barrels", -16.0, 1.0, "!B.....B.!B.....,BB|!B.....B.!B...,B,BBB");
    b.drums("drums", -22.0, 1.0, "............T.TT|........T..TTTTT");
    b.drums("anvils", -18.0, 1.0, "....A.......A...|....A.......A.A.").rooms(-9.0, -9.0);
    b.drums("armour", -18.5, 1.0, "P.......P.....P.|P.......P.....P.");
    b.drums("files", -27.0, 1.0, "..H...H...H...H.|..H...H...H...H.");
    b.drums("wing cases", -22.0, 1.0, "Z...............|................").rooms(OFF, -8.0);
    b.pump = 3.0;
    b.tone = vec![(350.0, 0.8, -1.5), (2500.0, 0.6, 1.5), (9000.0, 0.5, 1.5)];
}
/// Hornets: strike, vanish, strike again. The bass is four of them.
fn hornets(b: &mut Band) {
    b.add("violins", Long(&VIOLINS, 0.85), -17.5, lns(1.0, &[
        ">D6:.75 r:.75 >D6:1 r:.5 D6:.25 r:.25 >Eb6:.5 | >D6:.5 r:.5 >E6:.5 r:.25 E6:.25 r:.5 >E6:1.5",
        ">Bb5:.75 r:.75 >Bb5:1 r:.5 Bb5:.25 r:.25 >C6:.5 | >B5:.5 r:.5 >B5:.5 r:.25 B5:.25 r:.5 >D6:1.5",
    ])).ride(&[(0.0, 0.0), (6.4, -5.0), (8.0, 3.0)]);
    b.add("violas", Long(&VIOLAS, 0.85), -20.0, lns(1.0, &[
        ">G4:.75 r:.75 >G4:1 r:.5 G4:.25 r:.25 >A4:.5 | >G#4:.5 r:.5 >G#4:.5 r:.25 G#4:.25 r:.5 >B4:1.5",
        ">D4:.75 r:.75 >D4:1 r:.5 D4:.25 r:.25 >Eb4:.5 | >E4:.5 r:.5 >D4:.5 r:.25 D4:.25 r:.5 >E4:1.5",
    ])).ride(&[(0.0, 0.0), (6.4, -5.0), (8.0, 3.0)]);
    b.add("runs", Short(&VIOLINS), -20.0, vec![ln(1.0, "r:.75 G5:.125 A5 Bb5 C6 C#6 D6 r:1 Bb5:.125 A5 G5 F#5 r:1 | r:.5 G#5:.125 A5 B5 C6 r:.5 E5:.125 F5 r:.25 B4:.125 D5 E5 F5 G#5 B5 D6 E6 F6 G#6 B6 D7 E6 F6 G#6 B6")]);
    b.add("horns", Blow(&HORNS), -20.0, lns(1.0, &[">G3:.4 r:1.1 >G3:.4 r:2.1 | >G#3:.4 r:.6 >G#3:.4 r:1.1 >G#3:1.5", ">D4:.4 r:1.1 >D4:.4 r:2.1 | >B3:.4 r:.6 >B3:.4 r:1.1 >B3:1.5"])).pan(-0.2);
    b.add("trumpets", Blow(&TRUMPETS), -19.5, lns(1.0, &[">D5:.3 r:1.2 >D5:.3 r:1.7 Eb5:.5 | >D5:.3 r:.7 >E5:.3 r:1.2 >E5:1.5", ">Bb4:.3 r:1.2 >Bb4:.3 r:1.7 C5:.5 | >B4:.3 r:.7 >B4:.3 r:1.2 >D5:1.5"])).pan(0.15);
    b.add("hum", Hum(0.10, 0.9), -14.5, vec![ln(1.0, "(G1:.75 (D2:.25 (G1:.5 (G1:.5 (Bb1:.5 (C2:.5 (C#2:.5 D2:.5 | (G#1:.75 (D2:.25 (G#1:.5 (B1:.5 (D2:.5 (E2:.5 (F2:.5 G#2:.5")]);
    b.add("deep", Deep(0.06), -19.0, vec![ln(1.0, "G1:1 r:.5 G1:1 r:.5 G1:1 | G#1:1 r:.25 G#1:.75 r:.5 G#1:1.5")]);
    b.add("passing", Scene(|_, p, g| bang::pass(if p > 60.0 { 1.0 } else { -1.0 }, g)), -20.0, vec![ln(1.0, "r:.2 C5:1.8 r:.7 C3:1.3 | r:1.4 C5:2 r:.6")]).rooms(-12.0, OFF);
    b.drums("giants", -15.5, 1.05, "!O.....O.........|!O...O...........");
    b.drums("barrels", -16.5, 1.05, "!B.....B.!B...B.,B.|!B...B.....,B,B!B,B,BB");
    b.drums("drums", -18.0, 1.0, "!T.,T...T.!T...T.,TT|!T...T..,T..,T,T!T,T,TT");
    b.rolls("tight", -21.0, 0.9, "SSSSSS......SSSSSSSS....S.S.SSSS|SSSS....SSSS....S...SSSSSSSSSSSS").ride(&[(0.0, 0.0), (6.0, -4.0), (8.0, 2.0)]);
    b.rolls("files", -23.0, 0.9, "hhhhhhhh....hhhhhhhh....hhhhhhhh|hhhh....hhhh..hh....hhhhhhhhhhhh");
    b.drums("mandibles", -20.0, 1.0, "......K.....K...|....K......K..KK");
    b.drums("wing cases", -22.0, 1.0, "Z...............|................").rooms(OFF, -8.0);
    b.pump = 2.5;
}
/// A mantid waits. Then it does not.
fn mantids(b: &mut Band) {
    b.add("brass", Blow(&TROMBONES), -14.0, lns(1.0, &[">A2:.5 r:7.5", ">E3:.5 r:7.5", ">A3:.5 r:7.5"])).rooms(-9.0, -3.0);
    b.add("tubas", Blow(&TUBAS), -16.0, lns(1.0, &[">A1:.5 r:7.5"])).rooms(-9.0, -4.0);
    b.drums("start", -12.0, 1.1, "O...............|................").rooms(-6.0, -6.0);
    b.drums("start too", -14.0, 1.1, "B...............|................").rooms(-6.0, -8.0);
    b.drums("wing cases", -21.0, 0.8, "Z...............|................").rooms(OFF, -5.0);
    b.add("glass", Glass, -22.0, vec![ln(0.7, "r:.75 A5:1.25 D6:.5 E6:1.5 | G6:1 F6:.9 r:2.1")]).rooms(OFF, -1.0);
    b.add("rim", Glass, -27.0, vec![ln(0.6, "r:2.5 E5:1.5 | Eb5:1.8 r:2.2")]).rooms(OFF, 0.0);
    b.add("strings", Long(&VIOLAS, 0.7), -31.0, lns(0.3, &["r:1 (E4:3 | Eb4:1.9 r:2.1", "r:1 A3:4.9 r:2.1"])).ride(&[(1.0, -8.0), (4.0, 0.0), (5.9, 1.0)]);
    b.add("deep", Deep(0.05), -29.0, vec![ln(0.7, "A1:5.8 r:2.2")]).ride(&[(0.0, 4.0), (2.5, 0.0), (5.8, -8.0)]);
    b.add("breath", Scene(|d, _, g| breath(d, g)), -24.0, vec![ln(1.0, "r:2.6 C4:3.35 r:2.05")]);
    b.drums("joints", -29.0, 0.6, "......cc.....c..|..c.c...........").rooms(-7.0, -5.0);
    // The blow.
    b.add("cut", Short(&VIOLINS), -12.0, vec![ln(1.15, "r:6 A5+Bb5+E6+F6:.25 r:1.75")]).rooms(-6.0, -12.0);
    b.add("cut too", Short(&CELLI), -13.0, vec![ln(1.15, "r:6 A2+E3+Bb3:.25 r:1.75")]).rooms(-6.0, -12.0);
    b.add("whip", Scene(|_, _, g| bang::whip(g)), -10.0, vec![ln(1.0, "r:5.8 C4:1 r:1.2")]).rooms(-8.0, OFF);
    b.drums("blow", -11.0, 1.15, "................|........K.......").rooms(-7.0, OFF);
    b.drums("blow too", -12.0, 1.15, "................|........S.......").rooms(-7.0, OFF);
    b.drums("blow three", -12.0, 1.0, "................|........B.......").rooms(-9.0, OFF);
    b.cut = Some((6.45, 0.20));
}
/// Two armies in the mist. A heart, one high note, and D against E flat.
fn mist(b: &mut Band) {
    b.drums("heart", -24.0, 0.62, "O.,O.....O.,O.....|O.,O.....O.,O.....").rooms(-10.0, -8.0);
    b.add("heart too", Scene(|_, _, g| bang::beat(g)), -26.0, vec![ln(1.0, "C4:2 C4:2 C4:2 C4:2")]).ride(&[(0.0, -2.0), (8.0, 1.0)]);
    b.add("violins", Long(&VIOLINS, 0.0), -31.0, vec![ln(0.30, "A6:8")]).rooms(OFF, -2.0).ride(&[(0.0, -7.0), (5.0, 0.0), (8.0, 3.0)]);
    b.add("glass", Glass, -34.0, vec![ln(0.5, "r:1 E6:7")]).ride(&[(0.0, -6.0), (8.0, 0.0)]);
    b.add("low", Long(&CELLI, 0.9), -30.0, lns(0.5, &["r:2 D2:6", "r:4 Eb2:4"])).ride(&[(2.0, -16.0), (8.0, 4.0)]);
    b.add("basses", Long(&BASSES, 0.7), -31.0, lns(0.5, &["r:2 D1:6"])).ride(&[(2.0, -16.0), (8.0, 4.0)]);
    b.add("choir", Choir(0.2, 0.0, &[(0.0, 0.0)]), -33.0, lns(0.5, &["r:4 D3:4", "r:5 Eb3:3", "r:4 A3:4"])).ride(&[(4.0, -12.0), (8.0, 3.0)]);
    b.add("wind", Scene(|d, _, g| wind(d, g)), -33.0, vec![ln(1.0, "C4:8")]).ride(&[(0.0, -8.0), (2.0, 0.0), (8.0, 0.0)]);
    b.drums("somebody", -40.0, 0.4, "..........c.....|......c......cc.").rooms(-6.0, -3.0);
}
/// They run. Ends one sixteenth early, in nothing at all.
fn charge(b: &mut Band) {
    let more: &[(f64, f64)] = &[(0.0, -9.0), (3.75, 0.0)];
    b.add("violins", Long(&VIOLINS, 0.9), -19.0, lns(0.95, &["(A4:1 (C#5:1 (E5:1 G5:.75 r:.25", "(E4:1 (G4:1 (A4:1 C#5:.75 r:.25"])).ride(more);
    b.add("violas", Short(&VIOLAS), -20.0, vec![swell(ln(0.95, "A3:.25 A3 A3 A3 C#4 C#4 C#4 C#4 E4 E4 E4 E4 G4 A4 C#5 r"), 1.0, &[(0.0, 0.7), (4.0, 1.1)])]);
    b.add("celli", Short(&CELLI), -20.0, vec![swell(ln(0.95, "A2:.25 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 Bb2 C#3 E3 r"), 1.0, &[(0.0, 0.7), (4.0, 1.1)])]);
    b.add("horns", Blow(&HORNS), -19.5, lns(0.95, &["A3:3.75 r:.25", "E4:3.75 r:.25", "C#4:3.75 r:.25"])).ride(&[(0.0, -14.0), (3.75, 0.0)]).pan(-0.2);
    b.add("trombones", Blow(&TROMBONES), -20.0, lns(0.95, &["A2:3.75 r:.25", "E3:3.75 r:.25", "G3:3.75 r:.25"])).ride(&[(0.0, -16.0), (3.75, 0.0)]).pan(0.25);
    b.add("choir", Choir(0.9, 0.0, &[(0.0, 0.2), (3.75, 2.0)]), -19.0, lns(0.95, &["A2:3.75 r:.25", "E3:3.75 r:.25", "C#4:3.75 r:.25", "(E4:2 G4:1.75 r:.25", "(A4:2 C#5:1.75 r:.25"])).ride(&[(0.0, -13.0), (3.75, 0.0)]);
    b.add("rise", Scene(|d, p, g| rise(d, p, g)), -17.0, vec![ln(1.0, "A3:3.75 r:.25")]);
    b.add("hum", Hum(1.6, 0.6), -20.0, vec![ln(0.95, "(A1:.5 A2:3.25 r:.25")]).ride(more);
    b.add("deep", Deep(0.05), -20.0, vec![ln(0.95, "A1:3.75 r:.25")]).ride(more);
    b.drums("giants", -15.0, 1.0, "!O.......O...O...").ride(&[(0.0, -3.0), (3.75, 0.0)]);
    b.drums("barrels", -15.5, 1.0, "B...B...B.B.BBB.").ride(more);
    b.drums("drums", -16.0, 1.0, "!T.T.!T.T.!T,TT,T!TTT.").ride(more);
    b.rolls("tight", -20.0, 0.9, "................S.S.S.S.SSSSSS..").ride(more);
    b.drums("mandibles", -20.0, 1.0, "....K...K.K.KKK.").ride(more);
    b.rolls("feet", -22.0, 1.0, "f.f.f.f.f.f.f.f.ffffffffffffff..").ride(more);
    b.drums("files", -26.0, 1.0, "h.h.h.h.hhhhhhh.").ride(more);
    b.cut = Some((3.75, 0.010));
    b.pump = 2.0;
}

/// What the war sounds like whoever sings the tune: engine room, drums, insects.
/// `heat` runs from 0 to 1.
fn engine(b: &mut Band, heat: f64) {
    let ch = b.ch.clone();
    b.add("celli", Short(&CELLI), -18.5, vec![run(&ch, 48.0, 1.0)]);
    b.add("violas", Short(&VIOLAS), -19.5, vec![run(&ch, 60.0, 1.0)]);
    b.add("basses", Short(&BASSES), -19.0, vec![pulse(&ch, 28.0, 1.0, "X.xX.xX.")]);
    b.add("hum", Hum(0.07, 0.6), -19.5, vec![pulse(&ch, 29.0, 1.0, "X..x..x.").into_iter().map(|n| Note { fl: SLUR, ..n }).collect()]).lid(1500.0);
    b.add("deep", Deep(0.04), -17.5, vec![pulse(&ch, 29.0, 1.0, "X.....x.")]);
    b.drums("giants", -11.8, 1.1, "!O.......!O.......|!O.......!O.....,O.|!O.......!O.......|!O.......!O...,O...");
    b.drums("barrels", -13.6, 1.0, "!B..B..B.!B..B..B.|!B..B..B.!B..B..B,B|!B..B..B.!B..B..B.|!B..B..B.!B.,BB!B,BBB");
    b.drums("drums", -15.8, 0.95, "!T,T,T!T,T,T!T,T!T,T,T!T,T,T!T,T|!T,T,T!T,T,T!T,T!T,T,T!T,T,T!TT|!T,T,T!T,T,T!T,T!T,T,T!T,T,T!T,T|!T,T,T!T,T,T!T,T!T,TT,T!TTTT");
    b.drums("tight", -18.5 + heat, 0.9, "....!S..,S....!S.,S,S|....!S..,S....!S.,SS|....!S..,S....!S.,S,S|....!S..,S..!S.SSSS");
    b.drums("mandibles", -15.0, 1.0, "....K.......K...|....K.......K.,K.|....K.......K...|....K.....K.K.KK").pan(-0.1);
    b.drums("clicks", -24.5, 0.85, "!c,c,c!c,c,c!c,c!c,c,c!c,c,c!c,c|!c,c,c!c,c,c!c,c!c,c,c!c,c,c!c,c|!c,c,c!c,c,c!c,c!c,c,c!c,c,c!c,c|!c,c,c!c,c,c!c,c!c,cc,c!cccc").pan(0.35);
    b.drums("files", -23.0 + heat, 0.9, "h,hH,hh,hH,hh,hH,hh,hH,h|h,hH,hh,hH,hh,hH,hh,hH,h|h,hH,hh,hH,hh,hH,hh,hH,h|h,hH,hh,hH,hhHhHhHhH").pan(-0.3);
    b.drums("sticks", -17.5, 1.05, "R.......R.......|R.......R.......|R.......R.......|R.......R.......").rooms(-11.0, -20.0);
    b.pump = 3.5;
    b.wash = -4.0;
    b.tone = FULL.to_vec();
}
/// The drop: the theme as the game knows it, twice as fast and ten times as large.
fn war(b: &mut Band) {
    let tune = ln(1.0, THEME);
    engine(b, 0.0);
    b.add("horns", Blow(&HORNS), -15.0, vec![tune.clone()]).pan(-0.2);
    b.add("trumpets", Blow(&TRUMPETS), -18.0, vec![tune.clone()]).pan(0.15);
    b.add("violins", Long(&VIOLINS, 0.0), -17.5, vec![up(&tune, 12.0)]);
    let v = b.voiced(3, 45.0, 60.0, &[&tune]);
    b.add("trombones", Blow(&TROMBONES), -15.5, struck(&v, 1.05, "x.....x.x..x..x.|x.....x.x..x..x.|x.....x.x..x..x.|x.....x.x..x..x.")).pan(0.25);
    b.add("tubas", Blow(&TUBAS), -18.5, vec![b.roots(29.0, 1.0)]).pan(0.12).fall(6.0);
    let v = b.voiced(4, 48.0, 74.0, &[&tune]);
    b.add("choir", Choir(1.0, 0.7, &[(0.0, 2.0)]), -17.0, struck(&v, 1.0, "X.......X.......|X.......X.......|X.......X.......|X.......X.......")).fall(4.0);
    b.add("cicadas", Cicada(0.02, 0.08), -26.0, vec![b.voiced(3, 69.0, 82.0, &[]).hold(0, 4, 1.0, 0.0)]).fall(5.0);
    b.drums("wing cases", -21.0, 1.1, "Z...............|................|Z...............|................").rooms(OFF, -8.0);
    b.drums("anvils", -23.0, 1.0, "A...............|........A.......|A...............|........A...A...").rooms(-8.0, -10.0);
}
/// Time stretches: two braams, and one voice high above them.
fn slow(b: &mut Band) {
    let tune = ln(0.9, "(D5:1.5 (G5:.5 A5:2 | (Bb5:2 (G5:1 E5:1");
    b.add("braam", Braam, -12.5, vec![ln(1.1, "Bb1:3.2 r:.8 | C2:3 r:1")]);
    b.add("violins", Long(&VIOLINS, 0.0), -18.5, vec![tune.clone(), up(&tune, 12.0)]).rooms(OFF, -4.0);
    b.add("soprano", Choir(0.6, 0.0, &[(0.0, 1.2), (4.0, 2.0)]), -19.0, vec![tune]).rooms(OFF, -3.0);
    b.add("choir", Choir(0.5, 0.4, &[(0.0, 0.6), (8.0, 1.4)]), -20.0, lns(0.9, &["Bb2:4 | C3:4", "F3:4 | G3:4", "D4:4 | E4:4", "F4:4 | (G4:2 Bb4:2"]));
    b.add("harp", Pluck(&HARP), -26.0, vec![ln(0.7, "r:2 D5:.5 F5 A5 D6 | r:2 E5:.5 G5 Bb5 C6")]).pan(0.35).rooms(OFF, -4.0);
    b.add("deep", Deep(0.1), -16.5, vec![b.roots(29.0, 1.0)]);
    b.drums("giants", -12.5, 1.15, "!O...........,O...|!O.......,O...,O...").rooms(-6.0, -8.0);
    b.drums("barrels", -14.5, 1.1, "!B...............|!B...............").rooms(-6.0, -8.0);
    b.drums("wing cases", -20.0, 1.1, "Z...............|Z...............").rooms(OFF, -6.0);
    b.drums("anvils", -23.0, 0.9, "........A.......|........A.......").rooms(-9.0, -4.0);
    b.drums("back in", -18.0, 1.0, "................|............TTTT").ride(&[(6.9, -8.0), (8.0, 0.0)]);
    b.pump = 2.5;
    b.tone = FULL.to_vec();
    b.add("rise", Scene(|d, p, g| rise(d, p, g)), -20.0, vec![ln(1.0, "r:4 | r:2 C4:2")]);
}
/// The same theme a third higher, for those who thought that was all.
fn fury(b: &mut Band) {
    let tune = up(&ln(1.0, THEME), 3.0);
    engine(b, 1.0);
    b.add("trumpets", Blow(&TRUMPETS), -15.5, vec![tune.clone()]).pan(0.15);
    b.add("horns", Blow(&HORNS), -16.5, vec![ln(1.0, "F3:1 Ab3:1 C4:.5 Eb4 F4 Ab4 | F4:1.5 Eb4:.5 Bb3:.5 Db4 Eb4 G4 | Eb4:1.5 C4:.5 Bb3:.5 Eb4 G4 Bb4 | Bb3:1 Db4:.5 F4:.5 G4:.5 E4 G4 C5")]).pan(-0.25);
    b.add("violins", Long(&VIOLINS, 0.0), -16.5, vec![up(&tune, 12.0), tune.clone()]);
    let v = b.voiced(3, 45.0, 61.0, &[&tune]);
    b.add("trombones", Blow(&TROMBONES), -15.0, struck(&v, 1.05, "x..x..x.x..x..x.|x..x..x.x..x..x.|x..x..x.x..x..x.|x..x..x.x.x.x.x.")).pan(0.25);
    b.add("tubas", Blow(&TUBAS), -18.0, vec![b.roots(29.0, 1.0)]).pan(0.12).fall(6.0);
    let v = b.voiced(4, 48.0, 72.0, &[&tune]);
    let mut all = struck(&v, 1.0, "X.......X.......|X.......X.......|X.......X.......|X.......X.......");
    all.push(tune);
    b.add("choir", Choir(1.0, 0.8, &[(0.0, 2.0)]), -16.0, all).fall(3.0);
    b.add("cicadas", Cicada(0.02, 0.08), -24.5, vec![b.voiced(3, 70.0, 84.0, &[]).hold(0, 4, 1.0, 0.0)]).fall(5.0);
    b.drums("wing cases", -20.0, 1.1, "Z...............|Z...............|Z...............|Z...............").rooms(OFF, -8.0);
    b.drums("anvils", -21.5, 1.0, "A.......A.......|A.......A...A...|A.......A.......|A...A...A.A.A.A.").rooms(-8.0, -10.0);
    b.rolls("fill", -19.0, 1.0, "................................|................................|................................|................SSSSSSSSSSSSSSSS").ride(&[(14.0, -7.0), (16.0, 1.0)]);
}
/// The game itself: fingers and bells over drums on a short leash, then three words.
fn game(b: &mut Band) {
    let ch: Vec<Chord> = b.ch.iter().filter(|c| c.t < 12.0).cloned().collect();
    let tune = ln(0.95, "D4:1.5 G4:.5 A4:2 | C5:1.5 B4:.5 G4:2 | A4:1.5 C5:.5 E5:2");
    b.add("kantele", Pluck(&KANTELE), -16.5, vec![up(&tune, 12.0)]).pan(0.2);
    b.add("bells", Bar(Bars::Quartz), -19.5, vec![up(&tune, 24.0)]).rooms(-12.0, -8.0);
    b.add("lute", Pluck(&LUTE), -18.5, vec![trem(&tune, 0.25)]);
    b.add("harp", Pluck(&HARP), -23.0, vec![ln(0.7, "r:2 C6:.25 A5 F5 C5 A4 C5 F5 A5 | r:2 D6:.25 B5 G5 D5 B4 D5 G5 B5 | r:2 E6:.25 C6 G5 E5 C5 E5 G5 C6")]).pan(0.4);
    let v = Voiced::new(&ch, BAR, 3, 57.0, 72.0);
    b.add("husks", Bar(Bars::Husk), -21.0, vec![v.arp(0, 3, "0.21.0.2 1.02.1.2", 0.25, 50.0, 0.9)]).pan(-0.4);
    b.add("marimba", Bar(Bars::Marimba), -20.5, vec![run(&ch, 50.0, 0.85)]).pan(0.35);
    b.add("celli", Short(&CELLI), -20.5, vec![run(&ch, 41.0, 0.75)]);
    b.add("violas", Short(&VIOLAS), -23.0, vec![pulse(&ch, 57.0, 0.7, "..X...X...X..X.X")]);
    b.add("bass", Pluck(&BASS), -17.5, vec![pulse(&ch, 29.0, 1.0, "X..x..X.x.x...x.")]).pan(0.0).rooms(-18.0, OFF);
    b.add("hum", Hum(0.05, 0.8), -22.0, vec![pulse(&ch, 29.0, 1.0, "X..x..X.x.x...x.").into_iter().map(|n| Note { d: n.d * 0.55, ..n }).collect()]);
    b.add("light", Long(&VIOLINS, 0.3), -25.0, lns(0.5, &["(C6:4 | (D6:4 | (C6:2 G5:2 | r:4", "(A5:4 | (G5:4 | (E5:2 E5:2 | r:4"]));
    // The war ends on the first beat; its echo lies under the new bar.
    for (name, who, loud, notes) in [
        ("end trombones", Blow(&TROMBONES), -14.0, "F2+C3+F3:.6 r:3.4"),
        ("end horns", Blow(&HORNS), -15.0, "A3+C4+F4:.6 r:3.4"),
        ("end tubas", Blow(&TUBAS), -17.0, "F1:.8 r:3.2"),
        ("end choir", Choir(1.0, 0.9, &[(0.0, 2.0)]), -15.5, "F3+C4+F4+A4:.7 r:3.3"),
        ("end violins", Short(&VIOLINS), -17.0, "F5+A5+C6+F6:.25 r:3.75"),
    ] {
        b.add(name, who, loud, chordal(1.1, &format!("{notes} | r:4 | r:4 | r:4"))).rooms(-8.0, -11.0);
    }
    b.drums("end giants", -12.5, 1.15, "!O...............|................|................|................").rooms(-7.0, -11.0);
    b.drums("end barrels", -13.5, 1.15, "!B...............|................|................|................").rooms(-7.0, -11.0);
    b.drums("end sticks", -16.0, 1.15, "!R...............|................|................|................").rooms(-9.0, -13.0);
    // Bar four: no download, no server, no mercy.
    b.drums("barrels", -15.0, 1.0, "!B.....B.!B.......|!B.....B.!B.....,B.|!B.....B.!B...B.,BB|................");
    b.drums("mandibles", -18.0, 1.0, "....K.......K...|....K.......K..K|....K.......K.K.|................");
    b.drums("files", -23.0, 0.9, "h,hH,hh,hH,hh,hH,hh,hH,h|h,hH,hh,hH,hh,hH,hh,hH,h|h,hH,hh,hH,hh,hH,hh,hH,h|................").pan(-0.3);
    b.drums("clicks", -23.5, 0.8, "..c..c.c..c..c.c|..c..c.c..c..c.c|..c..c.c..c..ccc|................").pan(0.4);
    b.drums("rims", -24.0, 0.8, "!R..R..R...R.,R...|!R..R..R...R.,R...|!R..R..R...R.,RRRR|................").pan(-0.5);
    b.drums("giants", -16.0, 0.95, "!O...............|!O...............|!O...............|................");
    b.pump = 2.0;
    let stab = "r:4 | r:4 | r:4 |";
    for (name, who, loud, v, notes) in [
        ("stab trombones", Blow(&TROMBONES), -13.0, 1.05, "Bb2+F3+Bb3:.3 r:.7 C3+G3+C4:.3 r:.7 >A2+E3+A3:.4 r:1.6"),
        ("stab horns", Blow(&HORNS), -14.5, 1.05, "D4+F4:.3 r:.7 E4+G4:.3 r:.7 >C#4+E4:.4 r:1.6"),
        ("stab tubas", Blow(&TUBAS), -16.0, 1.05, "Bb1:.3 r:.7 C2:.3 r:.7 >A1:.4 r:1.6"),
        ("stab violins", Short(&VIOLINS), -16.0, 1.1, "D5+F5+Bb5:.25 r:.75 E5+G5+C6:.25 r:.75 >E5+A5+C#6+E6:.25 r:1.75"),
        ("stab celli", Short(&CELLI), -16.0, 1.1, "Bb2+F3:.25 r:.75 C3+G3:.25 r:.75 >A2+E3:.25 r:1.75"),
    ] {
        b.add(name, who, loud, chordal(v, &format!("{stab} {notes}"))).rooms(-8.0, -14.0);
    }
    b.drums("stab giants", -12.5, 1.1, "................|................|................|O...O...!O.......").rooms(-7.0, OFF);
    b.drums("stab barrels", -13.0, 1.1, "................|................|................|B...B...!B.......").rooms(-7.0, OFF);
    b.drums("stab mandibles", -15.0, 1.1, "................|................|................|K...K...!K.......").rooms(-7.0, OFF);
    b.drums("stab anvils", -20.0, 1.1, "................|................|................|........A.......").rooms(-7.0, OFF);
    b.add("rise", Scene(|d, p, g| rise(d, p, g)), -14.0, vec![ln(1.0, "r:4 | r:4 | r:4 | r:2.75 A3:1.25")]);
    b.rolls("back in", -17.0, 1.0, "................................|................................|................................|........................TTTTTTTT").ride(&[(15.0, -8.0), (16.0, 0.0)]);
}
/// Notes struck together, given to one player each.
fn chordal(v: f64, s: &str) -> Vec<Line> {
    let all = ln(v, s);
    let most = all.iter().map(|n| all.iter().filter(|m| m.t == n.t).count()).max().unwrap_or(1);
    let mut out = vec![vec![]; most];
    for (i, n) in all.iter().enumerate() {
        let k = all[..i].iter().filter(|m| m.t == n.t).count();
        let of = all.iter().filter(|m| m.t == n.t).count();
        out[k].push(*n);
        // Where there are fewer notes than players, the last one is shared.
        if k + 1 == of {
            for o in out.iter_mut().skip(of) {
                o.push(*n);
            }
        }
    }
    out
}
/// Everything. The second half of the theme climbs, with one more layer in every bar,
/// and is cut off one note before its end.
fn climax(b: &mut Band) {
    let tune = ln(1.0, "D4:1.5 G4:.5 A4:1 C5:1 | E5:1.5 G5:.5 A5:2 | F5:1.5 Bb5:.5 C6:2 | Bb5:1 C6:1 D6:1 C#6:1");
    engine(b, 1.0);
    b.add("trumpets", Blow(&TRUMPETS), -15.5, vec![tune.clone()]).pan(0.15);
    b.add("horns", Blow(&HORNS), -15.5, vec![ln(1.0, "D4:1.5 G4:.5 A4:1 C5:1 | E4:1.5 G4:.5 A4:2 | F4:1.5 Bb4:.5 C5:2 | Bb4:1 C5:1 D5:1 C#5:1")]).pan(-0.25);
    b.add("violins", Long(&VIOLINS, 0.0), -16.0, vec![up(&tune, 12.0), tune.clone()]);
    let v = b.voiced(3, 45.0, 61.0, &[&tune]);
    b.add("trombones", Blow(&TROMBONES), -15.0, struck(&v, 1.05, "x..x..x.x..x..x.|x..x..x.x..x..x.|x..x..x.x..x..x.|X...X...X...X...")).pan(0.25);
    b.add("tubas", Blow(&TUBAS), -18.0, vec![b.roots(29.0, 1.0)]).pan(0.12).fall(6.0);
    let v = b.voiced(4, 48.0, 72.0, &[&tune]);
    let mut all = struck(&v, 1.0, "X.......X.......|X.......X.......|X.......X.......|X.......X...X...");
    all.push(ln(1.0, "D4:1.5 G4:.5 A4:1 C5:1 | E5:1.5 G5:.5 A5:2 | F5:1.5 G5:.5 G5:2 | Bb5:2 A5:2"));
    b.add("choir", Choir(1.0, 0.8, &[(0.0, 2.0)]), -15.5, all).ride(&[(0.0, -2.0), (16.0, 1.0)]).fall(2.5);
    b.add("cicadas", Cicada(0.02, 0.05), -23.5, vec![b.voiced(3, 70.0, 84.0, &[]).hold(0, 4, 1.0, 0.0)]).ride(&[(0.0, -8.0), (4.0, 0.0)]).fall(4.0);
    b.add("harp", Pluck(&HARP), -23.0, vec![ln(0.9, "r:4 | r:4 | Bb3:.125 D4 F4 Bb4 D5 F5 Bb5 D6 Bb5 F5 D5 Bb4 F4 Bb4 D5 F5 C4 E4 G4 C5 E5 G5 C6 E6 C6 G5 E5 C5 G4 C5 E5 G5 | G3 Bb3 D4 G4 Bb4 D5 G5 Bb5 D6 Bb5 G5 D5 Bb4 D5 G5 Bb5 A4 D5 E5 A5 D6 E6 D6 A5 A4 C#5 E5 A5 C#6 E6 A6 C#7")]).pan(0.35);
    b.add("rise", Scene(|d, p, g| rise(d, p, g)), -17.5, vec![ln(1.0, "r:4 | r:4 | r:4 | A3:4")]).over();
    // Everybody but the riser stops for a blink before the picture does.
    b.cut = Some((15.86, 0.03));
    b.drums("wing cases", -19.5, 1.1, "Z...............|Z...............|Z.......Z.......|Z.......Z.......").rooms(OFF, -8.0);
    b.drums("anvils", -20.5, 1.0, "................|A.......A...A...|A...A...A...A...|A...A...A.A.A.A.").rooms(-8.0, -10.0);
    b.rolls("fill", -18.5, 1.0, "................................|................................|................SSSSSSSSSSSSSSSS|S...SSSSS...SSSSSSSSSSSSSSSSSSSS").ride(&[(8.0, -6.0), (16.0, 1.0)]);
    b.rolls("feet", -23.0, 1.0, "................................|................................|f.f.f.f.f.f.f.f.f.f.f.f.f.f.f.f.|ffffffffffffffffffffffffffffffff");
    // From two who fight to thousands: some are only heard when the picture gets that far.
    for t in &mut b.tracks {
        match t.name {
            "trumpets" | "violins" => t.ride = vec![(0.0, -7.0), (3.5, -3.0), (4.0, 0.0), (16.0, 1.0)],
            "drums" | "tight" | "clicks" | "files" => t.ride = vec![(0.0, -7.0), (4.0, -2.5), (8.0, 0.0), (16.0, 1.0)],
            "barrels" | "trombones" | "violas" | "hum" => t.ride = vec![(0.0, -3.0), (4.0, -1.0), (8.0, 0.0), (16.0, 1.0)],
            _ => {}
        }
    }
}
/// Black. One blow, and what is left of it.
fn black(b: &mut Band) {
    b.add("trombones", Blow(&TROMBONES), -13.0, lns(1.1, &["D2:.45 r:3.55", "A2:.45 r:3.55", "D3:.45 r:3.55"])).rooms(-10.0, -3.0);
    b.add("horns", Blow(&HORNS), -14.0, lns(1.1, &["A3:.45 r:3.55", "D4:.45 r:3.55"])).rooms(-10.0, -3.0).pan(-0.2);
    b.add("tubas", Blow(&TUBAS), -15.0, lns(1.1, &["D2:.45 r:3.55"])).rooms(-10.0, -4.0);
    b.add("choir", Choir(1.0, 1.0, &[(0.0, 1.6)]), -14.0, lns(1.1, &["D3:.4 r:3.6", "A3:.4 r:3.6", "D4:.4 r:3.6", "A4:.4 r:3.6", "D5:.4 r:3.6"])).rooms(OFF, -1.0);
    b.add("strings", Short(&CELLI), -16.0, vec![ln(1.1, "D2+A2+D3:.25 r:3.75")]);
    b.add("strings too", Short(&VIOLINS), -17.0, vec![ln(1.1, "A4+D5+A5+D6:.25 r:3.75")]);
    b.add("deep", Deep(0.05), -16.0, vec![ln(1.1, "D2:3.5 r:.5")]).ride(&[(0.0, 2.0), (3.5, -26.0)]);
    b.drums("giants", -10.0, 1.2, "O...............").rooms(-6.0, -4.0);
    b.drums("barrels", -11.0, 1.2, "B...............").rooms(-6.0, -4.0);
    b.drums("drums", -13.0, 1.2, "T...............").rooms(-6.0, -4.0);
    b.drums("anvils", -17.0, 1.1, "A...............").rooms(-8.0, -4.0);
    b.drums("wing cases", -15.0, 1.2, "Z...............").rooms(OFF, -3.0);
    b.drums("mandibles", -14.0, 1.2, "K...............").rooms(-6.0, -6.0);
}
/// The name in amber. The theme is allowed to come home, and it is major.
fn logo(b: &mut Band) {
    let tune = ln(0.7, "(F4:1.5 (D4:.5 (E4:1.5 (C4:.5 | D4:4");
    b.add("horns", Blow(&HORNS), -20.0, vec![tune.clone()]).pan(-0.15).rooms(OFF, -4.0);
    b.add("violins", Long(&VIOLINS, 0.0), -20.5, vec![up(&tune, 12.0)]).rooms(OFF, -5.0);
    b.add("viols", Viol(3, 1.4), -22.0, vec![tune.clone()]);
    b.add("choir", Choir(0.45, 0.0, &[(0.0, 1.3), (4.0, 1.9), (8.0, 0.6)]), -19.0, lns(0.75, &["(Bb2:2 (C3:2 | D3:4", "(F3:2 (G3:2 | A3:4", "(Bb3:2 (C4:2 | D4:4", "(D4:2 (E4:2 | F#4:4", "(F4:2 (G4:2 | A4:4"])).rooms(OFF, -3.0);
    b.add("celli", Long(&CELLI, 0.0), -22.5, lns(0.65, &["(Bb2:2 (C3:2 | D3:4", "(F3:2 (G3:2 | A3:4"]));
    b.add("basses", Long(&BASSES, 0.0), -23.0, lns(0.65, &["(Bb1:2 (C2:2 | D2:4"]));
    b.add("tubas", Blow(&TUBAS), -25.0, lns(0.6, &["(Bb1:2 (C2:2 | D2:4"]));
    b.add("deep", Deep(0.2), -23.0, vec![ln(0.8, "(Bb1:2 (C2:2 | D2:4")]);
    b.add("harp", Pluck(&HARP), -21.5, vec![ln(0.7, "Bb2:.25 F3 Bb3 D4 F4 Bb4 D5 F5 C3 G3 C4 E4 G4 C5 E5 G5 | D3 A3 D4 F#4 A4 D5 F#5 A5 D6:2")]).pan(0.3).rooms(OFF, -4.0);
    b.add("bells", Bar(Bars::Quartz), -25.0, vec![up(&ln(0.6, "F4+Bb4:1.5 D4:.5 E4+G4:1.5 C4:.5 | D4+F#4+A4:4"), 24.0)]).rooms(OFF, -4.0);
    b.add("kantele", Pluck(&KANTELE), -25.0, vec![up(&tune, 24.0)]).pan(0.35).rooms(OFF, -4.0);
    b.add("cicadas", Cicada(0.5, 1.2), -32.0, vec![ln(0.8, "D5+F5:2 E5+G5:2 | D5+F#5+A5:4")]);
    b.drums("giants", -21.0, 0.55, "O...............|O...............").rooms(-9.0, -4.0);
    b.drums("wing cases", -29.0, 0.35, "Z...............|Z...............").rooms(OFF, -3.0);
}
/// The lute again, with three notes left.
fn browser(b: &mut Band) {
    b.add("lute", Pluck(&LUTE), -23.0, vec![ln(0.62, "D3+A3+D4:.5 G4:.5 A4:3 | r:2 D4:2 | D3:4")]).rooms(OFF, -5.0).ride(&[(7.0, 0.0), (8.0, -7.0)]);
    b.add("kantele", Pluck(&KANTELE), -26.5, vec![ln(0.55, "D5:.5 G5:.5 A5:3 | r:2 D6:2 | r:.5 A5:3.5")]).pan(0.35).rooms(OFF, -3.0).ride(&[(7.0, 0.0), (8.0, -9.0)]);
    b.add("bells", Bar(Bars::Quartz), -29.0, vec![ln(0.5, "D6+A6:4 | r:4 | r:4")]).rooms(OFF, -3.0);
    b.add("harp", Pluck(&HARP), -27.0, vec![ln(0.5, "D2+D3:.5 A3:.5 F#4:.5 D5:2.5 | r:4 | r:4")]).pan(0.3).rooms(OFF, -4.0);
    b.add("glass", Glass, -31.0, vec![ln(0.5, "r:1 A5:3 | F#5:3 D6:1 | D6:2.5 r:1.5")]).rooms(OFF, -1.0).ride(&[(7.0, 0.0), (11.0, -14.0)]);
    b.add("choir", Choir(0.2, 0.0, &[(0.0, 0.5), (6.0, 0.0)]), -26.0, lns(0.5, &["D3:9 r:3", "A3:9 r:3", "D4:8 r:4", "F#4:8 r:4"])).rooms(OFF, -2.0).ride(&[(0.0, 0.0), (9.0, -20.0)]);
    b.add("celli", Long(&CELLI, 0.0), -28.0, lns(0.4, &["D2:11 r:1", "A2:10 r:2"])).ride(&[(0.0, 0.0), (8.0, -12.0), (11.0, -26.0)]);
    b.drums("drum", -24.0, 0.5, "O...............|................|................").rooms(-9.0, -4.0);
}
/// Night. Then feet, then teeth.
fn night(b: &mut Band) {
    b.add("crickets", Scene(|d, _, g| crickets(d, g)), -23.5, vec![ln(1.0, "C4:3.5 r:4.5")]).ride(&[(0.0, -14.0), (0.6, 0.0), (3.4, 0.0)]).rooms(OFF, OFF);
    b.add("night air", Scene(|d, _, g| wind(d, g)), -29.0, vec![ln(1.0, "C3:4.4 r:3.6")]).ride(&[(0.0, -14.0), (0.6, 0.0), (3.6, 0.0), (4.4, -6.0)]).rooms(OFF, OFF);
    b.add("violins", Long(&VIOLINS, 0.7), -13.0, chordal(1.1, "r:4.5 C#6+D6+Ab6+A6:1 r:2.5")).rooms(-10.0, OFF);
    b.add("violas", Short(&VIOLAS), -14.0, vec![ln(1.1, "r:4.5 G4+Ab4+C#5+D5:.25 r:3.25")]).rooms(-10.0, OFF);
    b.add("trombones", Blow(&TROMBONES), -14.0, chordal(1.1, "r:4.5 D2+Ab2+C#3:.9 r:2.6")).rooms(-10.0, OFF);
    b.drums("giants", -13.0, 1.2, "................|..O.............").rooms(-9.0, OFF);
    b.drums("barrels", -14.0, 1.2, "................|..B.............").rooms(-9.0, OFF);
    b.drums("mandibles", -15.0, 1.2, "................|..K.............").rooms(-9.0, OFF);
    b.cut = Some((6.2, 0.18));
}
