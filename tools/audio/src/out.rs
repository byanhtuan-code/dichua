//! Files: WAV out, ffmpeg's Opus encoder, Ogg remuxing for loops, decoding back,
//! and the measurements every file has to pass.

use crate::dsp::*;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}
pub fn assets() -> PathBuf {
    root().join("web/assets/audio")
}
pub fn work() -> PathBuf {
    root().join("build/audio")
}

/// 32-bit float WAV, for listening to a stage of the work or feeding ffmpeg.
pub fn write_wav(path: &Path, ch: &[&[f32]]) {
    let (n, c) = (ch[0].len(), ch.len());
    let bytes = (n * c * 4) as u32;
    let mut b = Vec::with_capacity(bytes as usize + 44);
    b.extend(b"RIFF");
    b.extend((36 + bytes).to_le_bytes());
    b.extend(b"WAVEfmt ");
    b.extend(16u32.to_le_bytes());
    b.extend(3u16.to_le_bytes());
    b.extend((c as u16).to_le_bytes());
    b.extend(48_000u32.to_le_bytes());
    b.extend((48_000 * 4 * c as u32).to_le_bytes());
    b.extend((4 * c as u16).to_le_bytes());
    b.extend(32u16.to_le_bytes());
    b.extend(b"data");
    b.extend(bytes.to_le_bytes());
    for i in 0..n {
        for x in ch {
            b.extend(x[i].to_le_bytes());
        }
    }
    std::fs::write(path, b).unwrap();
}

/// The low delay profile is the one that never takes a cricket for a person: the
/// others may switch to Opus's speech coder, which is poor at clicks and crackle.
/// Phase inversion saves bits by setting high bands of left and right against each
/// other, which leaves holes in them on a single speaker.
fn encode(ch: &[&[f32]], kbps: u32, name: &str) -> Vec<u8> {
    let wav = work().join(format!("{name}.tmp.wav"));
    let ogg = work().join(format!("{name}.tmp.ogg"));
    write_wav(&wav, ch);
    let ok = Command::new("ffmpeg")
        .args(["-y", "-v", "error", "-bitexact", "-i"])
        .arg(&wav)
        .args(["-map_metadata", "-1", "-c:a", "libopus", "-application", "lowdelay", "-apply_phase_inv", "0", "-vbr", "on", "-frame_duration", "20"])
        .args(["-b:a", &format!("{kbps}k"), "-flags:a", "+bitexact", "-fflags", "+bitexact"])
        .arg(&ogg)
        .status()
        .expect("ffmpeg must be on PATH")
        .success();
    assert!(ok, "ffmpeg failed on {name}");
    let b = std::fs::read(&ogg).unwrap();
    std::fs::remove_file(&ogg).ok();
    std::fs::remove_file(&wav).ok();
    b
}

/// Writes web/assets/audio/<name>.ogg. The codec moves peaks about, so what it
/// made is decoded and, if that comes back too hot, made again a little softer.
fn settle(ch: &[&[f32]], name: &str, make: impl Fn(&[&[f32]]) -> Vec<u8>) {
    let path = assets().join(format!("{name}.ogg"));
    let mut g = 0.0;
    for _ in 0..4 {
        let soft: Vec<Buf> = ch.iter().map(|c| c.iter().map(|x| x * db(g) as f32).collect()).collect();
        std::fs::write(&path, make(&soft.iter().map(|c| &c[..]).collect::<Vec<_>>())).unwrap();
        let over = to_db(decode(&path, ch.len()).iter().map(|c| true_peak(c)).fold(0.0, f64::max)) - PEAK;
        if over <= 0.0 {
            break;
        }
        g -= over + 0.15;
    }
}
/// True peak of the decoded file, dBTP.
pub const PEAK: f64 = -1.1;

/// Has a player skip to sample `from` of an encoded stream and stop `n` samples on:
/// the container's pre-skip and end position say so.
fn part(ogg: &[u8], from: usize, n: usize) -> Vec<u8> {
    let packets = ogg_packets(ogg);
    let mut head = packets[0].clone();
    let skip = u16::from_le_bytes([head[10], head[11]]) as usize + from;
    head[10..12].copy_from_slice(&(skip as u16).to_le_bytes());
    ogg_write(&head, &packets[2..], (skip + n) as u64)
}

/// The codec's block and how far two of them overlap, in samples.
const BLOCK: usize = 960;
const LAP: usize = 120;

/// Writes a sound that may begin at full tilt. The codec smears a trace of an
/// attack over the block it falls in, and starting in the middle of that clicks. So
/// the sound comes right where a block begins, after a silent one, and what is
/// played starts at the end of that silence, 3 ms ahead.
pub fn save(ch: &[&[f32]], kbps: u32, name: &str) {
    const LEAD: usize = LAP + 24;
    settle(ch, name, |ch| {
        let late: Vec<Buf> = ch.iter().map(|c| [&[0.0; BLOCK], *c].concat()).collect();
        let ogg = encode(&late.iter().map(|c| &c[..]).collect::<Vec<_>>(), kbps, name);
        part(&ogg, BLOCK - LEAD, LEAD + ch[0].len())
    });
}

/// Writes a loop. The codec needs a run-up and hates sudden ends, so it is given
/// the loop with a stretch of itself before and after, of which one round is played.
/// The end of that round and its beginning are then the same music coded twice, each
/// time a little wrong in its own way; the cut goes where the two agree best, at most
/// 50 ms before the beginning.
pub fn save_loop(ch: &[&[f32]], kbps: u32, name: &str) {
    const RUN: usize = BLOCK * 12;
    settle(ch, name, |ch| {
        let n = ch[0].len();
        let long: Vec<Buf> = ch.iter().map(|c| (0..n + 2 * RUN).map(|i| c[(i + n - RUN % n) % n]).collect()).collect();
        let ogg = encode(&long.iter().map(|c| &c[..]).collect::<Vec<_>>(), kbps, name);
        let tmp = work().join(format!("{name}.tmp.loop.ogg"));
        std::fs::write(&tmp, &ogg).unwrap();
        let y = decode(&tmp, ch.len());
        std::fs::remove_file(&tmp).ok();
        let gap = |i: usize| y.iter().map(|c| (i - 1..i + 2).map(|j| (c[j] - c[j + n]).powi(2)).sum::<f32>()).sum::<f32>();
        let cut = (RUN - BLOCK * 5 / 2..=RUN).min_by(|a, b| gap(*a).total_cmp(&gap(*b))).unwrap();
        part(&ogg, cut, n)
    });
}

fn ogg_packets(b: &[u8]) -> Vec<Vec<u8>> {
    let (mut at, mut out, mut cur) = (0, vec![], vec![]);
    while at + 27 <= b.len() {
        assert_eq!(&b[at..at + 4], b"OggS");
        let segs = b[at + 26] as usize;
        let table = &b[at + 27..at + 27 + segs];
        let mut p = at + 27 + segs;
        for s in table {
            cur.extend(&b[p..p + *s as usize]);
            p += *s as usize;
            if *s < 255 {
                out.push(std::mem::take(&mut cur));
            }
        }
        at = p;
    }
    out
}
fn ogg_write(head: &[u8], packets: &[Vec<u8>], end: u64) -> Vec<u8> {
    let mut out = vec![];
    let mut seq = 0u32;
    let mut page = |flags: u8, granule: u64, ps: &[&[u8]]| {
        let mut table = vec![];
        for p in ps {
            table.extend(std::iter::repeat_n(255u8, p.len() / 255));
            table.push((p.len() % 255) as u8);
        }
        let mut b = Vec::from(*b"OggS");
        b.extend([0, flags]);
        b.extend(granule.to_le_bytes());
        b.extend(1u32.to_le_bytes());
        b.extend(seq.to_le_bytes());
        b.extend([0; 4]);
        b.push(table.len() as u8);
        b.extend(&table);
        ps.iter().for_each(|p| b.extend(*p));
        let mut crc = 0u32;
        for x in &b {
            crc ^= (*x as u32) << 24;
            for _ in 0..8 {
                crc = if crc & 0x8000_0000 != 0 { (crc << 1) ^ 0x04C1_1DB7 } else { crc << 1 };
            }
        }
        b[22..26].copy_from_slice(&crc.to_le_bytes());
        out.extend(b);
        seq += 1;
    };
    page(2, 0, &[head]);
    let mut tags = Vec::from(*b"OpusTags");
    tags.extend(6u32.to_le_bytes());
    tags.extend(b"INSTAR");
    tags.extend(0u32.to_le_bytes());
    page(0, 0, &[&tags]);
    let used = end.div_ceil(960) as usize;
    assert!(used <= packets.len());
    let mut at = 0;
    while at < used {
        let (mut k, mut segs) = (at, 0);
        while k < used && k - at < 50 && segs + packets[k].len() / 255 < 255 {
            segs += packets[k].len() / 255 + 1;
            k += 1;
        }
        let ps: Vec<&[u8]> = packets[at..k].iter().map(|p| &p[..]).collect();
        let last = k == used;
        page(if last { 4 } else { 0 }, if last { end } else { k as u64 * 960 }, &ps);
        at = k;
    }
    out
}

/// What a browser would hear: the file, decoded.
pub fn decode(path: &Path, channels: usize) -> Vec<Buf> {
    let o = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-f", "f32le", "-ac", &channels.to_string(), "-ar", "48000", "-"])
        .stderr(Stdio::inherit())
        .output()
        .expect("ffmpeg must be on PATH");
    let mut ch = vec![vec![]; channels];
    for (i, b) in o.stdout.chunks_exact(4).enumerate() {
        ch[i % channels].push(f32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    }
    ch
}

pub struct Stats {
    pub sec: f64,
    pub peak: f64,
    pub dc: f64,
    /// The first or last sample, whichever is larger, in dBFS: a step from silence clicks.
    pub ends: f64,
    pub lead: f64,
    pub trail: f64,
    pub loud: Loud,
    /// Spectral centroid in Hz.
    pub centre: f64,
    /// Lag-free correlation of left and right.
    pub corr: f64,
    pub bytes: u64,
}
pub fn stats(path: &Path, channels: usize) -> (Stats, Vec<Buf>) {
    let ch = decode(path, channels);
    let n = ch[0].len();
    let pk = ch.iter().map(|c| true_peak(c)).fold(0.0, f64::max);
    let quiet = db(-60.0);
    let loud_at = |i: &usize| ch.iter().any(|c| c[*i].abs() as f64 > quiet * pk.max(0.05));
    let lead = (0..n).find(loud_at).unwrap_or(n);
    let trail = n - 1 - (0..n).rev().find(loud_at).unwrap_or(0);
    let refs: Vec<&[f32]> = ch.iter().map(|c| &c[..]).collect();
    let dc = ch.iter().map(|c| (c.iter().map(|s| *s as f64).sum::<f64>() / n as f64).abs()).fold(0.0, f64::max);
    let (mut num, mut den) = (0.0, 1e-20);
    for at in (0..n).step_by(ns(0.5).max(1)) {
        for (k, p) in spectrum(&ch[0][at..(at + 4096).min(n)], 4096).iter().enumerate() {
            let e = 10f64.powf(p / 10.0);
            num += e * k as f64 * SR / 4096.0;
            den += e;
        }
    }
    let corr = if channels == 2 {
        let (mut a, mut b, mut c) = (0.0, 1e-20, 1e-20);
        for (l, r) in ch[0].iter().zip(&ch[1]) {
            a += (*l * *r) as f64;
            b += (*l * *l) as f64;
            c += (*r * *r) as f64;
        }
        a / (b * c as f64).sqrt()
    } else {
        1.0
    };
    let s = Stats {
        sec: n as f64 / SR,
        peak: to_db(pk),
        dc: to_db(dc),
        ends: to_db(ch.iter().map(|c| c[0].abs().max(c[n - 1].abs())).fold(0.0, f32::max) as f64),
        lead: lead as f64 / SR * 1000.0,
        trail: trail as f64 / SR * 1000.0,
        loud: loudness(&refs),
        centre: num / den,
        corr,
        bytes: std::fs::metadata(path).map(|m| m.len()).unwrap_or(0),
    };
    (s, ch)
}
/// How a loop's seam compares with its surroundings. First: how sharply the wave
/// bends there, over what nine tenths of the 100 ms around it stay under (a break
/// gives several times that). Second: high frequency energy in the 2 ms around the
/// seam, in dB over the loudest hundredth of the second around it (a click would
/// stand out by far).
pub fn seam(ch: &[Buf]) -> (f64, f64) {
    let (mut bend, mut click) = (0.0f64, -99.0f64);
    for c in ch {
        let half = 24_000;
        let mut y: Buf = c[c.len() - half..].iter().chain(&c[..half]).copied().collect();
        let mut k: Vec<f32> = y[half - 2400..half + 2400].windows(3).map(|w| (w[0] - 2.0 * w[1] + w[2]).abs()).collect();
        let here = k[2398].max(k[2399]);
        k.sort_by(f32::total_cmp);
        bend = bend.max((here / k[k.len() * 9 / 10].max(1e-9)) as f64);
        Biquad::hp(7000.0, 0.7).on(&mut y);
        Biquad::hp(7000.0, 0.7).on(&mut y);
        let w = 96;
        let e: Vec<f64> = (2000..y.len() - w).step_by(w / 2).map(|i| rms(&y[i..i + w])).collect();
        let mid = (half - 2000) / (w / 2);
        let at = e[mid - 2..mid + 2].iter().fold(0.0f64, |a, b| a.max(*b));
        let mut s = e.clone();
        s.sort_by(|a, b| a.total_cmp(b));
        click = click.max(to_db(at / s[s.len() * 99 / 100].max(1e-9)));
    }
    (bend, click)
}

/// Spectrogram of any audio file ffmpeg can read, to build/audio/<name>.png.
pub fn picture(src: &Path, name: &str, size: &str, log: bool) {
    let f = format!("showspectrumpic=s={size}:legend=1:color=magma:scale=log:drange=90:limit=-10:fscale={}", if log { "log" } else { "lin" });
    Command::new("ffmpeg").args(["-y", "-v", "error", "-i"]).arg(src).args(["-lavfi", &f]).arg(work().join(format!("{name}.png"))).status().ok();
}

pub fn say(s: &str) {
    let mut o = std::io::stdout().lock();
    writeln!(o, "{s}").ok();
}
