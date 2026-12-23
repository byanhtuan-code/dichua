//! `--bench`: plays every instrument over its range and measures tuning, level
//! and decay, since nobody is listening while this program is being written.
//! Names after the flag play only those.

use crate::bang;
use crate::dsp::*;
use crate::epic::{self, *};
use crate::inst::*;
use crate::out::{say, work, write_wav};

/// Strongest partial near `f0`, as an error in cents.
fn tuning(x: &[f32], f0: f64) -> f64 {
    const N: usize = 1 << 18;
    let s = spectrum(x, N);
    let bin = |f: f64| f / SR * N as f64;
    let (a, b) = (bin(f0 * cents(-80.0)) as usize, bin(f0 * cents(80.0)) as usize + 1);
    let k = (a..=b).max_by(|i, j| s[*i].total_cmp(&s[*j])).unwrap();
    let (l, m, r) = (s[k - 1], s[k], s[k + 1]);
    let k = k as f64 + 0.5 * (l - r) / (l - 2.0 * m + r);
    1200.0 * (k / bin(f0)).log2()
}
fn t60(x: &[f32]) -> f64 {
    // From the level 0.1 s in to where it has fallen by 30 dB.
    let e: Vec<f64> = x.chunks(2400).map(rms).collect();
    let top = e.iter().cloned().fold(0.0, f64::max);
    let from = e.iter().position(|v| *v == top).unwrap();
    let to = e[from..].iter().position(|v| *v < top * db(-30.0)).unwrap_or(e.len() - from);
    to as f64 * 0.05 * 2.0
}

type Play = Box<dyn Fn(&[Ev], usize, &Rng) -> Stereo + Sync>;
pub fn run(want: &dyn Fn(&str) -> bool) {
    let one = |e: &[Ev]| vec![e.to_vec()];
    let ah = Chorus { n: 9, effort: 0.8, attack: 0.09, bite: 0.0 };
    let all: Vec<(&str, f64, f64, Play)> = vec![
        ("lute", 45.0, 81.0, Box::new(|e, n, g| LUTE.play(e, n, g))),
        ("harp", 38.0, 86.0, Box::new(|e, n, g| HARP.play(e, n, g))),
        ("kantele", 57.0, 93.0, Box::new(|e, n, g| KANTELE.play(e, n, g))),
        ("bass", 26.0, 52.0, Box::new(|e, n, g| BASS.play(e, n, g))),
        ("marimba", 45.0, 88.0, Box::new(|e, n, g| bars(Bars::Marimba, e, n, g))),
        ("husk", 45.0, 81.0, Box::new(|e, n, g| bars(Bars::Husk, e, n, g))),
        ("quartz", 69.0, 98.0, Box::new(|e, n, g| bars(Bars::Quartz, e, n, g))),
        ("flute", 62.0, 90.0, Box::new(flute)),
        ("viols", 36.0, 81.0, Box::new(|e, n, g| viols(e, 1, 1.4, n, g))),
        ("viols3", 36.0, 81.0, Box::new(|e, n, g| viols(e, 3, 1.4, n, g))),
        ("choir", 43.0, 76.0, Box::new(|e, n, g| choir(e, &curve(&[(0.0, 1.0)]), n, g))),
        ("glass", 62.0, 95.0, Box::new(glass)),
        // The trailer's.
        ("violins", 55.0, 93.0, Box::new(move |e, n, g| bowed(&one(e), &VIOLINS, 0.0, n, g))),
        ("violas", 48.0, 81.0, Box::new(move |e, n, g| bowed(&one(e), &VIOLAS, 0.0, n, g))),
        ("celli", 36.0, 69.0, Box::new(move |e, n, g| bowed(&one(e), &CELLI, 0.0, n, g))),
        ("basses", 28.0, 52.0, Box::new(move |e, n, g| bowed(&one(e), &BASSES, 0.0, n, g))),
        ("horns", 45.0, 77.0, Box::new(move |e, n, g| brass(&one(e), &HORNS, n, g))),
        ("trombones", 34.0, 70.0, Box::new(move |e, n, g| brass(&one(e), &TROMBONES, n, g))),
        ("tubas", 26.0, 53.0, Box::new(move |e, n, g| brass(&one(e), &TUBAS, n, g))),
        ("trumpets", 58.0, 84.0, Box::new(move |e, n, g| brass(&one(e), &TRUMPETS, n, g))),
        ("chorus", 40.0, 81.0, Box::new(move |e, n, g| chorus(&one(e), &ah, &curve(&[(0.0, 1.9)]), n, g))),
        ("hum", 26.0, 57.0, Box::new(|e, n, g| hum(e, 5, 0.1, 0.4, n, g))),
        ("cicadas", 50.0, 81.0, Box::new(|e, n, g| cicadas(e, 0.1, 0.2, n, g))),
    ];
    for (name, lo, hi, play) in all.iter().filter(|a| want(a.0)) {
        let g = Rng::named(name, 7);
        let mut line = format!("{name:8}");
        let mut lv = vec![];
        let mut tape = Stereo::new(0);
        let steps = 8;
        let mut gains: Vec<Ev> = (0..=steps).map(|i| Ev { t: 0.0, d: 1.0, p: (lo + (hi - lo) * i as f64 / steps as f64).round(), v: 0.6, fl: 0, g: 1.0 }).collect();
        even(&mut gains, play);
        let gains: Vec<f64> = gains.iter().map(|e| e.g).collect();
        for i in 0..=steps {
            let p = (lo + (hi - lo) * i as f64 / steps as f64).round();
            // The trailer is played louder.
            let v = if epic::NAMES.contains(name) { 0.9 } else { 0.62 };
            let mut e = [Ev { t: 0.05, d: 1.6, p, v, fl: 0, g: 1.0 }];
            e[0].g = gains[i];
            let s = play(&e, ns(2.6), &g);
            let mid: Buf = s.l.iter().zip(&s.r).map(|(a, b)| a + b).collect();
            let l = s.loud().m;
            lv.push(l);
            line += &format!(" {p:.0}:{:+.1}c/{l:.0}/{:.1}s", tuning(&mid[ns(0.35)..ns(1.6)], hz(p)), t60(&s.l));
            tape.l.extend(&s.l);
            tape.r.extend(&s.r);
        }
        let spread = lv.iter().cloned().fold(f64::MIN, f64::max) - lv.iter().cloned().fold(f64::MAX, f64::min);
        say(&format!("{line}  spread {spread:.1} LU"));
        let k = 0.5 / peak(&tape.l).max(peak(&tape.r));
        tape.scale(k);
        write_wav(&work().join(format!("bench_{name}.wav")), &[&tape.l, &tape.r]);
    }
    if want("horde") {
        strokes("horde", "OBTSRKcfhHAPZ", 2.4, epic::horde);
    }
    bangs(want);
    if !want("drums") {
        return;
    }
    // One of each stroke, half a second apart.
    let ev: Vec<Ev> = "DtkSBrLMHxo/\\=cCw".chars().enumerate().map(|(i, c)| Ev { t: 0.1 + i as f64 * 0.7, d: 0.5, p: c as u32 as f64, v: 0.8, fl: 0, g: 1.0 }).collect();
    let mut s = drums(&ev, ns(12.6), &Rng::named("drums", 0));
    for (i, c) in "DtkSBrLMHxo/\\=cCw".chars().enumerate() {
        let a = ns(0.05 + i as f64 * 0.7);
        say(&format!("  {c}  {:6.1} LUFS-M  peak {:5.1} dB", loudness(&[&s.l[a..a + ns(0.65)], &s.r[a..a + ns(0.65)]]).m, to_db(peak(&s.l[a..a + ns(0.65)]).max(peak(&s.r[a..a + ns(0.65)])))));
    }
    let k = 0.5 / peak(&s.l);
    s.scale(k);
    write_wav(&work().join("bench_drums.wav"), &[&s.l, &s.r]);
}
/// Every effect of the trailer on D minor, each on its own tape, with 0.2 s before it.
fn bangs(want: &dyn Fn(&str) -> bool) {
    for k in bang::KINDS.iter().filter(|k| want(k.name)) {
        let clock = std::time::Instant::now();
        let c = bang::Cue { root: 26.0, chord: &[2, 5, 9], len: k.len / 30.0, dir: 1.0, g: &Rng::named(k.name, 0) };
        let (s, lead) = (k.make)(&c);
        let l = s.loud();
        say(&format!("{:8} {:5.2} s, {:.2} s of it before; {:6.1} LUFS-M, peak {:5.1} dB, made in {:.1} s", k.name, s.len() as f64 / SR, lead, l.m, to_db(peak(&s.l).max(peak(&s.r))), clock.elapsed().as_secs_f64()));
        write_wav(&work().join(format!("bang_{}.wav", k.name)), &[&s.l, &s.r]);
    }
}
/// Every stroke soft, middling and hard, `gap` seconds apart, on its own tape.
fn strokes(name: &str, all: &str, gap: f64, play: fn(&[Ev], usize, &Rng) -> Stereo) {
    let mut tape = Stereo::new(0);
    for c in all.chars() {
        let ev: Vec<Ev> = [0.4, 0.7, 1.0].iter().enumerate().map(|(i, v)| Ev { t: 0.1 + i as f64 * gap, d: 0.3, p: c as u32 as f64, v: *v, fl: 0, g: 1.0 }).collect();
        let s = play(&ev, ns(3.0 * gap), &Rng::named(name, c as usize));
        let of = |i: usize| [&s.l[ns(i as f64 * gap)..ns((i + 1) as f64 * gap)], &s.r[ns(i as f64 * gap)..ns((i + 1) as f64 * gap)]];
        let level: Vec<String> = (0..3).map(|i| format!("{:6.1}/{:5.1}", loudness(&of(i)).m, to_db(peak(of(i)[0]).max(peak(of(i)[1]))))).collect();
        say(&format!("  {c}  {} LUFS-M/peak dB", level.join("  ")));
        tape.l.extend(&s.l);
        tape.r.extend(&s.r);
    }
    write_wav(&work().join(format!("bench_{name}.wav")), &[&tape.l, &tape.r]);
}
