//! Signal kit: random numbers, curves, filters, damped sines, FFT convolution,
//! loudness and limiting. No dependencies; everything runs at 48 kHz.

pub use std::f64::consts::PI;

pub const SR: f64 = 48_000.0;
pub const TAU: f64 = 2.0 * PI;
pub type Buf = Vec<f32>;

// ----------------------------------------------------------------- numbers

/// Seconds to samples.
pub fn ns(sec: f64) -> usize {
    (sec * SR).round().max(0.0) as usize
}
pub fn zeros(sec: f64) -> Buf {
    vec![0.0; ns(sec)]
}
pub fn db(x: f64) -> f64 {
    10f64.powf(x / 20.0)
}
pub fn to_db(x: f64) -> f64 {
    20.0 * x.max(1e-12).log10()
}
/// MIDI pitch to Hz.
pub fn hz(p: f64) -> f64 {
    440.0 * 2f64.powf((p - 69.0) / 12.0)
}
pub fn cents(c: f64) -> f64 {
    2f64.powf(c / 1200.0)
}
pub fn lerp(a: f64, b: f64, x: f64) -> f64 {
    a + (b - a) * x
}
pub fn smooth(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// SplitMix64. Shared freely: drawing a number needs no exclusive access.
#[derive(Clone)]
pub struct Rng(std::cell::Cell<u64>);
impl Rng {
    pub fn new(seed: u64) -> Rng {
        Rng(std::cell::Cell::new(seed ^ 0x5851_F42D_4C95_7F2D))
    }
    /// A stream that depends only on a name and a number, so that changing one
    /// sound never changes another.
    pub fn named(name: &str, i: usize) -> Rng {
        let mut h = 0xcbf2_9ce4_8422_2325u64;
        for b in name.bytes() {
            h = (h ^ b as u64).wrapping_mul(0x100_0000_01b3);
        }
        Rng::new(h.wrapping_add((i as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15)))
    }
    pub fn fork(&self) -> Rng {
        Rng::new(self.next())
    }
    fn next(&self) -> u64 {
        self.0.set(self.0.get().wrapping_add(0x9E37_79B9_7F4A_7C15));
        let mut z = self.0.get();
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    /// Uniform in 0..1.
    pub fn f(&self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn r(&self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.f()
    }
    /// Uniform on a logarithmic scale.
    pub fn lr(&self, a: f64, b: f64) -> f64 {
        a * (b / a).powf(self.f())
    }
    /// Normal, mean 0, deviation 1.
    pub fn g(&self) -> f64 {
        let u = 1.0 - self.f();
        (-2.0 * u.ln()).sqrt() * (TAU * self.f()).cos()
    }
    /// A factor near 1 with relative deviation `s`.
    pub fn jit(&self, s: f64) -> f64 {
        1.0 + s * self.g().clamp(-2.2, 2.2)
    }
    /// Waiting time with the given mean.
    pub fn exp(&self, mean: f64) -> f64 {
        -mean * (1.0 - self.f()).ln()
    }
    pub fn i(&self, n: usize) -> usize {
        ((self.f() * n as f64) as usize).min(n - 1)
    }
    pub fn chance(&self, p: f64) -> bool {
        self.f() < p
    }
    pub fn sign(&self) -> f64 {
        if self.f() < 0.5 { -1.0 } else { 1.0 }
    }
    /// White noise sample, roughly unit variance.
    pub fn w(&self) -> f64 {
        (self.f() - 0.5) * 3.4641
    }
}

/// Breakpoint curve. `bend` > 0 moves fast first, < 0 moves late.
#[derive(Clone)]
pub struct Curve {
    p: Vec<(f64, f64)>,
    bend: f64,
    geo: bool,
}
pub fn curve(p: &[(f64, f64)]) -> Curve {
    Curve { p: p.to_vec(), bend: 0.0, geo: false }
}
/// The same, interpolated geometrically: for frequencies and rates.
pub fn sweep(p: &[(f64, f64)]) -> Curve {
    Curve { p: p.to_vec(), bend: 0.0, geo: true }
}
impl Curve {
    pub fn bend(mut self, k: f64) -> Curve {
        self.bend = k;
        self
    }
    pub fn at(&self, t: f64) -> f64 {
        let p = &self.p;
        if t <= p[0].0 {
            return p[0].1;
        }
        for i in 1..p.len() {
            if t < p[i].0 {
                let (a, b) = (p[i - 1], p[i]);
                let mut x = (t - a.0) / (b.0 - a.0);
                if self.bend.abs() > 1e-3 {
                    x = (1.0 - (-self.bend * x).exp()) / (1.0 - (-self.bend).exp());
                }
                return if self.geo { a.1 * (b.1 / a.1).powf(x) } else { lerp(a.1, b.1, x) };
            }
        }
        p[p.len() - 1].1
    }
    pub fn end(&self) -> f64 {
        self.p[self.p.len() - 1].0
    }
}

/// Smooth random wandering in about -1..1, `rate` new targets per second.
pub struct Drift {
    a: f64,
    b: f64,
    x: f64,
    step: f64,
    rng: Rng,
}
impl Drift {
    pub fn new(rate: f64, rng: &Rng) -> Drift {
        let rng = rng.fork();
        let (a, b, x) = (rng.r(-1.0, 1.0), rng.r(-1.0, 1.0), rng.f());
        Drift { a, b, x, step: rate / SR, rng }
    }
    pub fn next(&mut self) -> f64 {
        self.x += self.step;
        if self.x >= 1.0 {
            self.x -= 1.0;
            self.a = self.b;
            self.b = self.rng.r(-1.0, 1.0);
        }
        lerp(self.a, self.b, smooth(self.x))
    }
}

// ----------------------------------------------------------------- filters

#[derive(Clone)]
pub struct Biquad {
    b: [f64; 3],
    a: [f64; 2],
    z: [f64; 2],
}
impl Biquad {
    fn make(b: [f64; 3], a: [f64; 3]) -> Biquad {
        Biquad {
            b: [b[0] / a[0], b[1] / a[0], b[2] / a[0]],
            a: [a[1] / a[0], a[2] / a[0]],
            z: [0.0; 2],
        }
    }
    fn wa(f: f64, q: f64) -> (f64, f64) {
        let w = TAU * f.clamp(5.0, SR * 0.48) / SR;
        (w.cos(), w.sin() / (2.0 * q))
    }
    pub fn lp(f: f64, q: f64) -> Biquad {
        let (c, al) = Self::wa(f, q);
        Self::make([(1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0], [1.0 + al, -2.0 * c, 1.0 - al])
    }
    pub fn hp(f: f64, q: f64) -> Biquad {
        let (c, al) = Self::wa(f, q);
        Self::make([(1.0 + c) / 2.0, -1.0 - c, (1.0 + c) / 2.0], [1.0 + al, -2.0 * c, 1.0 - al])
    }
    /// Band-pass, 0 dB at the centre.
    pub fn bp(f: f64, q: f64) -> Biquad {
        let (c, al) = Self::wa(f, q);
        Self::make([al, 0.0, -al], [1.0 + al, -2.0 * c, 1.0 - al])
    }
    pub fn high_shelf(f: f64, gain: f64) -> Biquad {
        let (c, al) = Self::wa(f, 0.707);
        let a = 10f64.powf(gain / 40.0);
        let s = 2.0 * a.sqrt() * al;
        Self::make(
            [
                a * ((a + 1.0) + (a - 1.0) * c + s),
                -2.0 * a * ((a - 1.0) + (a + 1.0) * c),
                a * ((a + 1.0) + (a - 1.0) * c - s),
            ],
            [(a + 1.0) - (a - 1.0) * c + s, 2.0 * ((a - 1.0) - (a + 1.0) * c), (a + 1.0) - (a - 1.0) * c - s],
        )
    }
    #[inline]
    pub fn run(&mut self, x: f64) -> f64 {
        let y = self.b[0] * x + self.z[0];
        self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1];
        self.z[1] = self.b[2] * x - self.a[1] * y;
        y
    }
    pub fn on(mut self, x: &mut [f32]) {
        for s in x {
            *s = self.run(*s as f64) as f32;
        }
    }
    /// Periodic steady state: for material that loops.
    pub fn on_loop(mut self, x: &mut [f32]) {
        let n = x.len();
        for s in &x[n - n.min(48_000)..] {
            self.run(*s as f64);
        }
        self.on(x);
    }
}

/// State-variable filter that stays stable while its centre moves.
#[derive(Clone, Default)]
pub struct Svf {
    g: f64,
    k: f64,
    s1: f64,
    s2: f64,
}
impl Svf {
    pub fn set(&mut self, f: f64, q: f64) {
        self.g = (PI * f.clamp(10.0, SR * 0.45) / SR).tan();
        self.k = 1.0 / q;
    }
    /// Low, band (0 dB at the centre) and high outputs.
    #[inline]
    pub fn run(&mut self, x: f64) -> (f64, f64, f64) {
        let h = (x - (self.g + self.k) * self.s1 - self.s2) / (1.0 + self.g * (self.g + self.k));
        let b = self.g * h + self.s1;
        let l = self.g * b + self.s2;
        self.s1 = self.g * h + b;
        self.s2 = self.g * b + l;
        (l, b * self.k, h)
    }
}

/// One-pole low-pass.
#[derive(Clone, Default)]
pub struct Lp1 {
    c: f64,
    pub y: f64,
}
impl Lp1 {
    pub fn new(f: f64) -> Lp1 {
        Lp1 { c: 1.0 - (-TAU * f / SR).exp(), y: 0.0 }
    }
    pub fn set(&mut self, f: f64) {
        self.c = 1.0 - (-TAU * f / SR).exp();
    }
    #[inline]
    pub fn run(&mut self, x: f64) -> f64 {
        self.y += self.c * (x - self.y);
        self.y
    }
}

/// Two-pole resonator: an impulse in gives a unit damped sine out.
#[derive(Clone, Default)]
pub struct Reso {
    a1: f64,
    a2: f64,
    b0: f64,
    y1: f64,
    y2: f64,
}
impl Reso {
    pub fn new(f: f64, t60: f64) -> Reso {
        let mut r = Reso::default();
        r.set(f, t60);
        r
    }
    pub fn set(&mut self, f: f64, t60: f64) {
        let r = 10f64.powf(-3.0 / (t60 * SR));
        let w = TAU * f.min(SR * 0.47) / SR;
        self.a1 = 2.0 * r * w.cos();
        self.a2 = -r * r;
        self.b0 = w.sin();
    }
    #[inline]
    pub fn run(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.a1 * self.y1 + self.a2 * self.y2;
        self.y2 = self.y1;
        self.y1 = y;
        y
    }
}

// ----------------------------------------------------------------- buffers

pub fn add(out: &mut [f32], at: usize, x: &[f32], g: f64) {
    if at >= out.len() {
        return;
    }
    let g = g as f32;
    for (o, s) in out[at..].iter_mut().zip(x) {
        *o += *s * g;
    }
}
pub fn scale(x: &mut [f32], g: f64) {
    let g = g as f32;
    x.iter_mut().for_each(|s| *s *= g);
}
pub fn peak(x: &[f32]) -> f64 {
    x.iter().fold(0f32, |m, s| m.max(s.abs())) as f64
}
pub fn rms(x: &[f32]) -> f64 {
    (x.iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / x.len().max(1) as f64).sqrt()
}
/// Raised-cosine fades at both ends, in seconds.
pub fn fade(x: &mut [f32], fin: f64, fout: f64) {
    let n = x.len();
    let (a, b) = (ns(fin).min(n), ns(fout).min(n));
    for i in 0..a {
        x[i] *= (0.5 - 0.5 * (PI * i as f64 / a as f64).cos()) as f32;
    }
    for i in 0..b {
        x[n - 1 - i] *= (0.5 - 0.5 * (PI * i as f64 / b as f64).cos()) as f32;
    }
}
/// Per-sample gain from a function of time.
pub fn shape(x: &mut [f32], f: impl Fn(f64) -> f64) {
    for (i, s) in x.iter_mut().enumerate() {
        *s *= f(i as f64 / SR) as f32;
    }
}
/// Gentle saturation; `drive` 1 leaves small signals alone.
pub fn warm(x: &mut [f32], drive: f64) {
    for s in x {
        *s = ((*s as f64 * drive).tanh() / drive) as f32;
    }
}

const SINC: usize = 8;
/// Windowed-sinc interpolation at a fractional position.
pub fn read(x: &[f32], pos: f64) -> f64 {
    let i0 = pos.floor() as isize;
    let fr = pos - i0 as f64;
    let mut y = 0.0;
    for k in -(SINC as isize) + 1..=SINC as isize {
        let j = i0 + k;
        if j >= 0 && (j as usize) < x.len() {
            y += x[j as usize] as f64 * sinc_w(k as f64 - fr);
        }
    }
    y
}
fn sinc_w(d: f64) -> f64 {
    if d.abs() < 1e-9 {
        return 1.0;
    }
    let w = d / SINC as f64;
    if w.abs() >= 1.0 {
        return 0.0;
    }
    (PI * d).sin() / (PI * d) * (0.42 + 0.5 * (PI * w).cos() + 0.08 * (TAU * w).cos())
}
/// Adds a band-limited unit impulse at a fractional position.
pub fn impulse(out: &mut [f32], pos: f64, a: f64) {
    let i0 = pos.floor() as isize;
    let fr = pos - i0 as f64;
    for k in -(SINC as isize) + 1..=SINC as isize {
        let j = i0 + k;
        if j >= 0 && (j as usize) < out.len() {
            out[j as usize] += (a * sinc_w(k as f64 - fr)) as f32;
        }
    }
}
// ------------------------------------------------------------ damped sines

/// One vibration mode: Hz, seconds to -60 dB, gain.
#[derive(Clone, Copy, Debug)]
pub struct M(pub f64, pub f64, pub f64);

/// Adds a damped sine. The first `rise` seconds are the contact; the pitch
/// starts `drop` (relative) high and settles within `tau`.
pub fn ring(out: &mut [f32], t: f64, m: M, amp: f64, rise: f64, drop: f64, tau: f64) {
    let start = t * SR;
    let i0 = start.ceil().max(0.0) as usize;
    let r = 10f64.powf(-3.0 / (m.1.max(1e-4) * SR));
    let w = TAU * m.0 / SR;
    if m.0 > SR * 0.46 {
        return;
    }
    let mut env = amp * m.2;
    let rise = (rise * SR).max(1.0);
    let mut ph = (i0 as f64 - start) * w;
    let mut dr = drop;
    let k = if drop != 0.0 { (-1.0 / (tau * SR)).exp() } else { 0.0 };
    for (i, o) in out.iter_mut().skip(i0).enumerate() {
        let up = if (i as f64) < rise { smooth(i as f64 / rise) } else { 1.0 };
        *o += (env * up * ph.sin()) as f32;
        ph += w * (1.0 + dr);
        dr *= k;
        env *= r;
        if env.abs() < 2e-6 {
            break;
        }
    }
}

/// Strikes a set of modes with a contact of `tc` seconds: long contacts are
/// dull, short ones bright.
pub fn strike(out: &mut [f32], t: f64, modes: &[M], tc: f64, amp: f64) {
    for m in modes {
        let g = 1.0 / (1.0 + (2.0 * m.0 * tc).powi(2));
        ring(out, t, *m, amp * g, tc * 0.7, 0.0, 1.0);
    }
}

// --------------------------------------------------------------------- FFT

pub struct Fft {
    n: usize,
    tw: Vec<(f64, f64)>,
}
impl Fft {
    pub fn new(n: usize) -> Fft {
        assert!(n.is_power_of_two());
        let tw = (0..n / 2)
            .map(|i| {
                let a = -TAU * i as f64 / n as f64;
                (a.cos(), a.sin())
            })
            .collect();
        Fft { n, tw }
    }
    pub fn run(&self, re: &mut [f64], im: &mut [f64], inverse: bool) {
        let n = self.n;
        let bits = n.trailing_zeros();
        for i in 0..n {
            let j = i.reverse_bits() >> (usize::BITS - bits);
            if j > i {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut len = 2;
        while len <= n {
            let (half, step) = (len / 2, n / len);
            for s in (0..n).step_by(len) {
                for k in 0..half {
                    let (c, mut d) = self.tw[k * step];
                    if inverse {
                        d = -d;
                    }
                    let (a, b) = (s + k, s + k + half);
                    let (xr, xi) = (re[b] * c - im[b] * d, re[b] * d + im[b] * c);
                    re[b] = re[a] - xr;
                    im[b] = im[a] - xi;
                    re[a] += xr;
                    im[a] += xi;
                }
            }
            len *= 2;
        }
        if inverse {
            let g = 1.0 / n as f64;
            re.iter_mut().for_each(|x| *x *= g);
            im.iter_mut().for_each(|x| *x *= g);
        }
    }
}

/// Convolution by overlap-add; the result is x.len() + h.len() - 1 long.
pub fn convolve(x: &[f32], h: &[f32]) -> Buf {
    let mut out = vec![0f32; x.len() + h.len() - 1];
    let n = (h.len() * 4).next_power_of_two().clamp(1024, 1 << 19);
    let block = n - h.len() + 1;
    let fft = Fft::new(n);
    let (mut hr, mut hi) = (vec![0.0; n], vec![0.0; n]);
    for (a, b) in hr.iter_mut().zip(h) {
        *a = *b as f64;
    }
    fft.run(&mut hr, &mut hi, false);
    // Two blocks at a time: one in the real part, one in the imaginary part.
    let (mut re, mut im) = (vec![0.0; n], vec![0.0; n]);
    for at in (0..x.len()).step_by(2 * block) {
        re.fill(0.0);
        im.fill(0.0);
        let mid = (at + block).min(x.len());
        for (a, b) in re.iter_mut().zip(&x[at..mid]) {
            *a = *b as f64;
        }
        for (a, b) in im.iter_mut().zip(&x[mid..(mid + block).min(x.len())]) {
            *a = *b as f64;
        }
        fft.run(&mut re, &mut im, false);
        for i in 0..n {
            let (a, b) = (re[i], im[i]);
            re[i] = a * hr[i] - b * hi[i];
            im[i] = a * hi[i] + b * hr[i];
        }
        fft.run(&mut re, &mut im, true);
        for (o, s) in out[at..].iter_mut().zip(&re) {
            *o += *s as f32;
        }
        if mid < x.len() {
            for (o, s) in out[mid..].iter_mut().zip(&im) {
                *o += *s as f32;
            }
        }
    }
    out
}

/// Power spectrum in dB of a Hann-windowed slice, `n` a power of two.
pub fn spectrum(x: &[f32], n: usize) -> Vec<f64> {
    let (mut re, mut im) = (vec![0.0; n], vec![0.0; n]);
    let m = x.len().min(n);
    for i in 0..m {
        re[i] = x[i] as f64 * (0.5 - 0.5 * (TAU * i as f64 / m as f64).cos());
    }
    Fft::new(n).run(&mut re, &mut im, false);
    (0..n / 2).map(|i| 10.0 * (re[i] * re[i] + im[i] * im[i] + 1e-20).log10()).collect()
}

// --------------------------------------------------------------- loudness

/// ITU-R BS.1770: integrated loudness and the loudest 400 ms.
#[derive(Clone, Copy, Debug)]
pub struct Loud {
    pub i: f64,
    pub m: f64,
}
pub fn loudness(ch: &[&[f32]]) -> Loud {
    let hop = ns(0.1);
    let blocks = ch[0].len().div_ceil(hop);
    let mut e = vec![0.0f64; blocks + 8];
    for c in ch {
        let mut s1 = Biquad {
            b: [1.53512485958697, -2.69169618940638, 1.19839281085285],
            a: [-1.69065929318241, 0.73248077421585],
            z: [0.0; 2],
        };
        let mut s2 = Biquad { b: [1.0, -2.0, 1.0], a: [-1.99004745483398, 0.99007225036621], z: [0.0; 2] };
        for (i, s) in c.iter().enumerate() {
            let y = s2.run(s1.run(*s as f64));
            e[i / hop] += y * y;
        }
    }
    let lu = |p: f64| -0.691 + 10.0 * (p.max(1e-14)).log10();
    // Windows hanging over either end count, so that short sounds have a value.
    let win: Vec<f64> =
        (0..blocks + 3).map(|i| (0..4).map(|k| if i >= k { e[i - k] } else { 0.0 }).sum::<f64>() / (4 * hop) as f64).collect();
    let m = win.iter().fold(-120.0f64, |a, p| a.max(lu(*p)));
    let full: Vec<f64> = if blocks > 4 { win[3..blocks].to_vec() } else { win.clone() };
    let gate = |thr: f64| {
        let v: Vec<f64> = full.iter().copied().filter(|p| lu(*p) > thr).collect();
        if v.is_empty() { 1e-14 } else { v.iter().sum::<f64>() / v.len() as f64 }
    };
    let i = lu(gate((lu(gate(-70.0)) - 10.0).max(-70.0)));
    Loud { i, m }
}

/// Peak between the samples, by 4x interpolation around the loud ones.
pub fn true_peak(x: &[f32]) -> f64 {
    let p = peak(x);
    let mut best = p;
    for i in 0..x.len() {
        if x[i].abs() as f64 > p * 0.6 {
            for k in 1..4 {
                best = best.max(read(x, i as f64 + k as f64 * 0.25).abs());
            }
        }
    }
    best
}

/// Look-ahead limiter: true peaks end up at or below `ceil`.
pub fn limit(ch: &mut [&mut Buf], ceil: f64, release: f64) {
    let n = ch[0].len();
    let look = ns(0.0025);
    let mut need = vec![1f64; n];
    for c in ch.iter() {
        for i in 0..n {
            let a = c[i].abs() as f64;
            if a > ceil * 0.7 {
                let mut p = a;
                for k in 1..4 {
                    p = p.max(read(c, i as f64 + k as f64 * 0.25).abs());
                    p = p.max(read(c, i as f64 - k as f64 * 0.25).abs());
                }
                if p > ceil {
                    need[i] = need[i].min(ceil / p);
                }
            }
        }
    }
    if need.iter().all(|g| *g >= 1.0) {
        return;
    }
    // Lowest gain needed within reach, released slowly, then smoothed so that
    // it is fully down when the peak arrives.
    let mut hold = vec![1f64; n];
    let mut dq: std::collections::VecDeque<usize> = Default::default();
    for i in 0..n + look {
        if i < n {
            while dq.back().is_some_and(|j| need[*j] >= need[i]) {
                dq.pop_back();
            }
            dq.push_back(i);
        }
        while dq.front().is_some_and(|j| *j + 2 * look < i) {
            dq.pop_front();
        }
        if i >= look {
            hold[i - look] = dq.front().map_or(1.0, |j| need[*j]);
        }
    }
    let k = (-1.0 / (release * SR)).exp();
    let mut g = 1.0;
    for h in hold.iter_mut() {
        g = if *h < g { *h } else { 1.0 - (1.0 - g) * k };
        g = g.min(*h);
        *h = g;
    }
    let mut sum = look as f64;
    let mut out = vec![1f64; n];
    for i in 0..n {
        // Average over i-look/2 .. i+look/2.
        let j = i + look / 2;
        sum += if j < n { hold[j] } else { 1.0 };
        sum -= if j >= look { hold[(j - look).min(n - 1)] } else { 1.0 };
        out[i] = sum / look as f64;
    }
    for c in ch.iter_mut() {
        for i in 0..n {
            c[i] = (c[i] as f64 * out[i]) as f32;
        }
    }
}

// ------------------------------------------------------------------ stereo

#[derive(Clone, Default)]
pub struct Stereo {
    pub l: Buf,
    pub r: Buf,
}
impl Stereo {
    pub fn new(n: usize) -> Stereo {
        Stereo { l: vec![0.0; n], r: vec![0.0; n] }
    }
    pub fn len(&self) -> usize {
        self.l.len()
    }
    /// Adds a mono signal; `pan` runs from -1 to 1 at constant power, with a
    /// hint of arrival-time difference.
    pub fn put(&mut self, at: usize, x: &[f32], pan: f64, g: f64) {
        let a = (pan.clamp(-1.0, 1.0) + 1.0) * PI / 4.0;
        let late = ns(0.00025 * pan.abs());
        let (dl, dr) = if pan > 0.0 { (late, 0) } else { (0, late) };
        add(&mut self.l, at + dl, x, g * a.cos() * 1.4142);
        add(&mut self.r, at + dr, x, g * a.sin() * 1.4142);
    }
    pub fn mix(&mut self, o: &Stereo, g: f64) {
        self.mix_at(o, 0, g);
    }
    pub fn mix_at(&mut self, o: &Stereo, at: usize, g: f64) {
        add(&mut self.l, at, &o.l, g);
        add(&mut self.r, at, &o.r, g);
    }
    pub fn scale(&mut self, g: f64) {
        scale(&mut self.l, g);
        scale(&mut self.r, g);
    }
    pub fn eq(&mut self, f: Biquad) {
        f.clone().on(&mut self.l);
        f.on(&mut self.r);
    }
    /// The same for a signal that goes round.
    pub fn eq_loop(&mut self, f: Biquad) {
        f.clone().on_loop(&mut self.l);
        f.on_loop(&mut self.r);
    }
    pub fn loud(&self) -> Loud {
        loudness(&[&self.l, &self.r])
    }
    /// Folds everything after `n` back onto the start: the tail of a loop.
    pub fn wrap(&mut self, n: usize) {
        for c in [&mut self.l, &mut self.r] {
            wrap(c, n);
        }
    }
}
pub fn wrap(c: &mut Buf, n: usize) {
    for i in n..c.len() {
        c[i % n] += c[i];
    }
    c.truncate(n);
}
