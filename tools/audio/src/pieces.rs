//! The music. Six pieces on one family of notes (D dorian and its neighbours)
//! and one pulse: 144 to the minute, or that number over 2, 3/2, 4/3, 8/3.
//!
//! Everything grows out of a five-note cell, D G A C B: up a fourth, up a
//! step, up a third, and a sigh. It is stated in three notes, then five, then a
//! phrase, then a whole melody, the way its owners grow: one moult at a time.

use crate::music::{part, Piece, Voice::*};
use crate::inst::STAC;
use crate::score::*;
use crate::space::{HOLLOW, PIT};

pub fn all() -> Vec<fn() -> Piece> {
    vec![menu, dawn, forage, canopy, dusk, war]
}

/// Four Moults. Main theme, 6/8, the eighth at 144.
///
///   bars  0-5   egg         a drone, and three notes of the cell
///   bars  6-13  hatchling   lute alone: three notes, five, a phrase
///   bars 14-23  nymph       the flute finds the first half of the melody
///   bars 24-35  chrysalid   everything dissolves: the cell upside down, in B flat
///   bars 36-51  imago       the whole melody, everyone
///   bars 52-59  and the lute again, with three notes left
fn menu() -> Piece {
    const B: f64 = 6.0;
    let harmony = chords(
        B,
        0,
        "D5 | D5 | D5 | D5 | D5 | D5 |
         D5 | D5 | D5 | G/D | Dm | Gsus4:2 G:4 | C | D5 |
         Dm | Gsus4:2 G:4 | Fmaj7 | G | C/E | F | G | Am | Am | Dsus2 |
         Dm | Bb | Gm | A5 | Dm/F | Bb | Gm7 | C | F/A | Bb | C | Asus4 |
         Dm | Gsus4:2 G:4 | Fmaj7 | G | C/E | F | G | Am | Dm | Gsus4:2 G:4 | Am7 | C | Bb | C | F C | D5 |
         Dm | Gsus4/D:2 G/D:4 | C | D5 | D5 | Dsus2 | Dsus2 | Dsus2",
    );
    // The melody in full, as the last moult has it.
    let theme = "(D4:2 (G4:1 A4:3 | (C5:2 B4:4 | (A4:2 (C5:1 E5:3 | D5:6 |
                 (C5:1 (D5:1 (E5:1 G5:3 | (F5:2 (E5:1 C5:3 | (D5:1 (C5:1 (B4:1 (G4:2 B4:1 | A4:6 |
                 (D4:2 (G4:1 A4:3 | (C5:2 (B4:1 D5:3 | (E5:2 (G5:1 >A5:3 | (G5:4 E5:2 |
                 (F5:2 (D5:1 Bb4:3 | (E5:2 (C5:1 G4:3 | (A4:1 (C5:1 (D5:1 (E5:2 C5:1 | D5:6";

    let mut lute = Pen::new(B);
    lute.at(2).v(0.5).w("D4:2 G4:1 A4:3 | r:6 | D4:2 G4:1 A4:3 | r:3 <A3:1 <C4:1 <E4:1");
    lute.at(6).v(0.64).w("D4:2 G4:1 A4:3 | r:6 | D4:2 G4:1 A4:3 | ^C5:2 B4:4 | D4:2 G4:1 A4:3 | C5:2 B4:1 G4:3 | A4:2 G4:1 E4:3 | D4:6");
    lute.at(6).v(0.46).w("D3:3 A3:3 | D3:3 A3:2 <A3:1 | D3:3 A3:3 | D3:3 G3:3 | D3:3 A3:3 | G2:3 D3:3 | C3:3 G3:3 | D3:3 A3:3");
    // Under the flute: small answers in the gaps.
    lute.at(14).v(0.44).w("D3:3 r:3 | r:3 G3:1 B3:1 D4:1 | F3:3 r:3 | r:2 G3:1 B3:1 D4:1 G4:1 | E3:3 r:3 | r:3 F3:1 A3:1 C4:1 | G3:3 r:3 | r:1 E3:1 A3:1 C4:1 E4:1 A4:1 | r:2 C4:1 B3:2 A3:1 | D3+A3:4 r:2");
    lute.at(24).v(0.40).w("D3:3 A3:3 | r:6 | G3:3 D4:3 | r:3 A3:1 E4:1 A3:1 | F3:3 D4:3 | r:6 | G3:3 F4:3 | r:3 E4:1 C4:1 G3:1 | A3:2 C4:1 F4:3 | Bb3:2 D4:1 F4:3 | C4:2 E4:1 G4:3 | D4:1 E4:1 A4:1 D4:1 E4:1 A4:1");
    lute.at(36).v(0.66).w(&theme.replace('(', ""));
    lute.at(52).v(0.56).w("D4:2 G4:1 A4:3 | ^C5:2 B4:4 | r:6 | r:6 | D4:2 G4:1 A4:3 | r:6 | <D3+A3+E4:6 | r:6");
    lute.at(52).v(0.42).w("D3:3 A3:3 | D3:3 G3:3 | C3:3 G3:3 | D3:3 A3:3 | D3:3 A3:3 | r:6 | r:6 | r:6");

    let hv = Voiced::new(&harmony, B, 4, 52.0, 71.0);
    let run = |a: usize, b: usize, pat: &str, step: f64, v: f64| hv.arp(a, b, pat, step, 38.0, v);
    let harp = join(vec![
        run(10, 14, "b.1.2.", 1.0, 0.40),
        run(14, 22, "b12321 | b13231", 1.0, 0.50),
        run(22, 24, "b.123.", 1.0, 0.42),
        run(24, 30, "b...2. | ..3.1.", 1.0, 0.40),
        run(30, 33, "b12321", 1.0, 0.50),
        run(33, 35, "b01212321210", 0.5, 0.52),
        run(35, 36, "b01230123345", 0.5, 0.60),
        run(36, 44, "b01232123210 | b02132312120", 0.5, 0.50),
        run(44, 51, "b01234321210 | b12343234210", 0.5, 0.53),
        run(51, 52, "b0123.......", 0.5, 0.55),
        run(52, 56, "b.1.2.", 1.0, 0.42),
        run(56, 57, "b...3.", 1.0, 0.36),
        Pen::new(B).at(57).v(0.40).w("r:3 D4:1 A4:1 E5:1 | D2+A2+D3+A3+E4+A4:6").done(),
    ]);
    let harp = swell(harp, B, &[(14.0, 0.85), (21.0, 1.0), (30.0, 0.8), (36.0, 1.1), (50.0, 1.15), (56.0, 0.8), (59.0, 0.7)]);

    let mut bass = Pen::new(B);
    bass.at(14).v(0.55).w("D2:4 A2:2 | G2:5 r:1 | F2:4 C3:2 | G2:5 r:1 | E2:4 C2:2 | F2:4 A2:2 | G2:4 B2:2 | A2:5 r:1 | A2:4 E2:2 | D2:5 r:1");
    bass.at(28).v(0.50).w("F2:6 | Bb1:6 | G2:4 D2:2 | C2:4 G2:2 | A2:4 C3:2 | Bb2:4 F2:2 | C3:4 G2:2 | A2:2 A2:1 A2:1 A2:1 A2:1");
    bass.at(36).v(0.74).w(
        "D2:3 F2:2 D2:1 | G2:3 D3:2 G2:1 | F2:3 C3:2 F2:1 | G2:3 B2:3 | E2:3 C3:2 E2:1 | F2:3 A2:2 F2:1 | G2:3 D3:2 G2:1 | A2:3 E2:3 |
         D2:3 F2:2 D2:1 | G2:3 D3:2 G2:1 | A2:3 E3:2 A2:1 | C3:3 G2:2 C3:1 | Bb2:3 F2:2 Bb2:1 | C3:3 G2:2 C3:1 | F2:3 C3:3 | D2:6",
    );

    let mut flute = Pen::new(B);
    flute.at(14).v(0.60).w("(D4:2 (G4:1 A4:3 | (^C5:2 B4:4 | (A4:2 (C5:1 E5:3 | D5:5 r:1 | (C5:1 (D5:1 (E5:1 G5:3 | (F5:2 (E5:1 C5:3 | (D5:1 (C5:1 (B4:1 (G4:2 B4:1 | A4:6 | A4:2 r:4");
    flute.at(35).v(0.55).w("r:1 (A4:1 (B4:1 (C5:1 (D5:1 E5:1");
    flute.at(36).v(0.74).w(theme.split('\n').take(2).collect::<Vec<_>>().join("\n").trim_end_matches('|'));
    // Above the melody once it reaches for the canopy.
    flute.at(44).v(0.76).w("(A5:4 F5:2 | (G5:2 (A5:1 B5:3 | (C6:6 | (C6:4 G5:2 | (Bb5:3 D6:3 | (C6:6 | (A5:3 G5:3 | A5:6");
    flute.at(54).v(0.50).w("(A4:2 (G4:1 E4:3 | D4:5 r:1");

    // Bowed parts: a floor, a middle, and the melody.
    let mut low = Pen::new(B);
    low.at(0).v(0.34).w("D2:12").v(0.46).w("D2:12 | D2:12 | D2:12 | D2:12 | D2:6 | G2:6 | C3:6 | D2:6");
    low.at(24).v(0.46).w("D2:6 | Bb2:6 | G2:6 | A2:6 | F2:6 | (Bb2:6 | G2:6").v(0.54).w("(C3:6 | A2:6").v(0.62).w("(Bb2:6 | C3:6").v(0.72).w("A2:6");
    low.at(36).v(0.72).w("D2:6 | (G2:6 | F2:6 | G2:6 | (E2:6 | F2:6 | (G2:6 | A2:6 | D2:6 | (G2:6 | A2:6 | C3:6 | (Bb2:6 | C3:6 | (F2:3 C3:3 | D2:6");
    low.at(52).v(0.42).w("D2:12").v(0.36).w("C3:6 | D2:12").v(0.30).w("D2:12");
    let mut mid = Pen::new(B);
    mid.at(1).v(0.30).w("A2:12").v(0.40).w("A2:12 | A2:12 | A2:12 | (A2:3 G2:3 | A2:6 | (G2:3 D3:3 | (E3:3 C3:3 | A2:6");
    mid.at(18).v(0.42).w("(E4:4 D4:2 | (C4:3 A3:3 | (B3:3 D4:3 | (C4:3 E4:3 | (E4:4 C4:2 | (D4:3 A3:3");
    mid.at(24).v(0.44).w("F3:6 | (D3:3 F3:3 | (D3:4 G3:2 | E3:6 | (F3:3 A3:3 | (F3:3 D3:3 | (D3:3 F3:3 | (E3:3 G3:3 | (F3:3 C4:3").v(0.6).w("(D4:3 Bb3:3 | (E4:3 C4:3 | (A3:3 D4:3");
    mid.at(36).v(0.66).w(
        "(F3:3 A3:3 | (G3:3 B3:3 | (C4:3 A3:3 | (B3:2 (C4:1 D4:3 | (E4:3 G3:3 | (A3:3 C4:3 | (B3:3 D4:3 | (C4:2 (B3:1 A3:3 |
         (F3:3 A3:3 | (D4:2 (B3:1 D4:3 | (C4:3 E4:3 | (E4:4 C4:2 | (D4:3 F4:3 | (G4:3 E4:3 | (F4:3 G4:3 | (A4:3 A3:3",
    );
    mid.at(52).v(0.36).w("(F3:3 A3:3 | (D4:3 B3:3 | (G3:3 E3:3 | A3:12");
    let mut solo = Pen::new(B);
    solo.at(24).v(0.60).w("(A4:2 (E4:1 D4:3 | (Bb3:2 (C4:1 D4:3 | (G4:2 (D4:1 Bb3:3 | A3:5 r:1 | (A4:2 (G4:1 F4:3 | (D5:2 (C5:1 Bb4:3 | (G4:1 (A4:1 (Bb4:1 D5:3 | (E5:4 C5:2 |");
    solo.at(32).v(0.70).w("(C5:2 (A4:1 F4:3 | (D5:2 (Bb4:1 F4:3 | (E5:2 (C5:1 G4:3 | (D5:3 E5:3");
    let mut top = Pen::new(B);
    top.at(36).v(0.72).w(theme);

    let mv = Voiced::new(&harmony, B, 4, 57.0, 77.0);
    let mar = |a: usize, b: usize, pat: &str, v: f64| mv.arp(a, b, pat, 1.0, 45.0, v);
    let marimba = swell(
        join(vec![mar(28, 32, "0.2.1. | 0.213.", 0.5), mar(32, 36, "021321 | 031213", 0.6), mar(36, 44, "0.21.2 | 0.312.", 0.55), mar(44, 51, "0.2132 | 031.23", 0.6)]),
        B,
        &[(28.0, 0.6), (35.0, 1.15), (37.0, 0.9), (50.0, 1.05)],
    );

    let cv = Voiced::new(&harmony, B, 4, 45.0, 64.0);
    let mut choir = swell(cv.hold(24, 52, 0.62, 12.0), B, &[(24.0, 0.6), (31.0, 0.7), (36.0, 1.0), (46.0, 1.15), (51.0, 1.0)]);
    choir.extend(Pen::new(B).at(3).v(0.3).w("D3+A3:18").at(52).v(0.38).w("D3+A3:12 | C3+G3:6 | D3+A3:12").done());

    let mut glass = Pen::new(B);
    glass.at(1).v(0.45).w("A5:8 r:4 | E6:7 r:5 | D6:6");
    glass.at(17).v(0.40).w("G5+D6:8").at(21).w("E6:9").at(24).v(0.5).w("A5:6 | F5+D6:6 | G5:6 | E6:6 | A5+D6:6 | Bb5:6 | G5+D6:6 | E6:6");
    glass.at(51).v(0.5).w("A5+D6:9").at(55).v(0.4).w("A5:8 r:4 | E6:9");
    let mut quartz = Pen::new(B);
    quartz.at(3).v(0.34).w("r:1 D5:2 G5:1 A5:2").at(7).v(0.42).w("r:1 D5:2 G5:1 A5:2").at(57).v(0.34).w("D5:2 G5:1 A5:3");
    let kantele = join(vec![
        shift(&Pen::new(B).at(36).v(0.46).w(&theme.replace('(', "")).done(), 0.0, 12.0),
        Pen::new(B).at(13).v(0.34).w("r:3 A4:1 D5:1 E5:1").at(39).v(0.42).w("r:3 G5:.5 B5:.5 D6:.5 G6:1.5").at(43).w("r:3 A5:.5 C6:.5 E6:.5 A6:1.5").at(51).w("r:2 A5:.5 D6:.5 E6:.5 A6:2.5").done(),
    ]);

    let mut frame = Pen::new(B);
    frame.at(26).v(0.34).hits(1.0, "DD.... DD.... DD.... DD.... DD...k DD.k.k");
    frame.at(32).v(0.46).hits(1.0, "DD.D.k DD.D.k").hits(0.5, "D.D.k.D.k.kk").v(0.62).hits(0.5, ",kkk,ktkttttS!S");
    let a = "D..kt.D.k.tk";
    let b = "D.k.t.D.tkS.";
    let f = "D.tkt.S.ttSS";
    frame.at(36).v(0.62).hits(0.5, &format!("!{a}{b}{a}{f}!{a}{b}{a}{f}!{a}{b}{a}{f}!{b}{a}D.tkS.t!Stt!S!S!D..........."));
    let mut big = Pen::new(B);
    big.at(34).v(0.5).hits(1.0, "B....B").v(0.62).hits(1.0, "B..B.B").v(0.80);
    big.hits(1.0, "!B..... B...B. B..... B..B.B !B..... B...B. B..... B..B.. !B..... B...B. B...B. B..B.B !B...B. B...B. B..B.B !B.....");
    let mut shaker = Pen::new(B);
    shaker.at(36).v(0.5).hits(0.5, &"x.o.o.x.o.oo x.ooo.x.o.oo ".repeat(8)[..]);
    let shaker = cut(&shaker.done(), B, 36, 51);

    let parts = vec![
        part("lute", Lute, lute.done(), -20.5),
        part("harp", Harp, harp, -25.0),
        part("bass", Bass, bass.done(), -23.5),
        part("flute", Flute, flute.done(), -21.5),
        part("viol low", Viols(2, 1.0), low.done(), -26.0).pan(0.15),
        part("viol mid", Viols(2, 1.4), mid.done(), -27.0).pan(0.35),
        part("viol solo", Viols(1, 1.7), solo.done(), -22.0).pan(-0.15).send(0.7),
        part("viol top", Viols(3, 1.9), top.done(), -21.5).pan(-0.3),
        part("marimba", Marimba, marimba, -27.0),
        part("choir", Choir(&[(0.0, 0.0), (24.0, 0.0), (34.0, 0.5), (36.0, 1.2), (46.0, 1.9), (51.0, 1.0), (55.0, 0.1)]), choir, -27.5),
        part("glass", Glass, glass.done(), -33.0),
        part("quartz", Quartz, quartz.done(), -32.0),
        part("kantele", Kantele, kantele, -30.0),
        part("frame", Drums, frame.done(), -25.5).pan(-0.12),
        part("big", Drums, big.done(), -23.5),
        part("shaker", Drums, shaker, -37.0),
    ];
    Piece {
        key: "mus_menu",
        title: "Four Moults",
        mood: "menu",
        tonic: "D dorian",
        bpm: 144.0,
        looped: false,
        bar: B,
        bars: 60,
        tempo: Tempo::new(B, 60, &[(0.0, 134.0), (6.0, 138.0), (14.0, 146.0), (23.0, 144.0), (25.0, 136.0), (31.0, 142.0), (35.5, 140.0), (36.5, 150.0), (49.0, 150.0), (51.0, 136.0), (54.0, 132.0), (57.0, 116.0), (60.0, 96.0)], 4.0, 0.045),
        harmony,
        open: &[50.0, 57.0, 62.0, 64.0, 67.0, 69.0],
        space: &HOLLOW,
        parts,
        level: -18.0,
    }
}

/// Dew Before the Column. G mixolydian, 4/4, the quarter at 72.
///
///   bars  0-5   drops, and the cell on G in harp and quartz
///   bars  6-21  the flute's melody: the cell, then its outline climbing by thirds
///   bars 22-33  a viol, lower and closer, in A minor
///   bars 34-35  drops again
///   bars 36-51  the melody shared out: lute, flute, then both over a choir
///   bars 52-58  what is left of it when the sun is up
fn dawn() -> Piece {
    const B: f64 = 4.0;
    let harmony = chords(
        B,
        0,
        "Gsus2 | Gsus2 | C/G | Gsus2 | Gsus2 | Fadd9 |
         G | Csus4/G:1 C/G:3 | F | G/B | Em7 | C | Dm7 | G | Em | F | Dm/F | G | Am | C/E | Dm7 | G |
         Am | C | Dm | G/B | Am | F | Dm7 | Em | F | G/B | Am | G/B |
         C | Gsus4 |
         G | Csus4/G:1 C/G:3 | F | G/B | Em7 | C | Dm7 | G | Em | F | Dm/F | G | Am | C/E | Dm7 | G |
         F/G | Csus4/G:1 C/G:3 | F/G | C/G | Gsus2 | Gsus2 | Gsus2",
    );
    let one = "(G4:1 (C5:.5 D5:2.5 | (F5:1 E5:3 | (D5:1 (C5:.5 A4:2.5 | B4:3 r:1";
    let two = "(G4:1 (C5:.5 D5:2.5 | (E5:1 (G5:.5 (F5:.5 E5:2 | (D5:1.5 (C5:.5 A4:1 C5:1 | (B4:1 (A4:1 G4:1.5 r:.5";
    let three = "(B4:1 (D5:.5 G5:2.5 | (F5:1 (E5:.5 C5:2.5 | (A4:1 (C5:.5 F5:2.5 | (E5:1 (D5:.5 B4:2.5";
    let four = "(C5:1 (E5:.5 >A5:2.5 | (G5:1 (E5:.5 (D5:.5 C5:2 | (F5:1 (D5:1 (C5:1 A4:1 | G4:3 r:1";

    let mut flute = Pen::new(B);
    flute.at(6).v(0.56).w(one).v(0.62).w(two).v(0.68).w(three).v(0.74).w(four);
    flute.at(38).v(0.40).w("r:2 (A5:1 G5:1 | (E5:1 D5:2 r:1");
    flute.at(40).v(0.66).w(two).v(0.74).w(three).v(0.80).w(four);
    flute.at(53).v(0.44).w("(^F5:1 E5:3 | r:4 | (E5:1 (D5:1 C5:2 | D5:4");

    let mut lute = Pen::new(B);
    lute.at(36).v(0.66).up(-12.0).w(&one.replace('(', ""));
    lute.at(40).v(0.44).up(0.0).w("r:2 E4:1 G4:1 | r:2 G4:1 C4:1 | r:2 F4:1 D4:1 | r:2 D4:1 B3:1");
    lute.at(44).v(0.60).up(-12.0).w(&three.replace('(', "")).w(&four.replace('(', ""));
    lute.at(52).v(0.52).up(-12.0).w("G4:1 C5:.5 D5:2.5 | r:4 | G4:1 C5:.5 D5:2.5 | r:4 | r:4").up(0.0).v(0.46).w("G3:1 C4:.5 D4:2.5 | <G3+D4+A4:4");

    let hv = Voiced::new(&harmony, B, 4, 55.0, 74.0);
    let harp = swell(
        join(vec![
            hv.arp(0, 6, "b...1... | b...2.3.", 0.5, 43.0, 0.42),
            hv.arp(6, 14, "b.1.2.1. | b.1.3.2.", 0.5, 43.0, 0.46),
            hv.arp(14, 22, "b0213120 | b0123210", 0.5, 43.0, 0.46),
            hv.arp(22, 30, "b.2.1.2.", 0.5, 40.0, 0.38),
            hv.arp(30, 34, "b0123210", 0.5, 40.0, 0.46),
            hv.arp(34, 36, "b0123..3", 0.5, 40.0, 0.44),
            hv.arp(36, 44, "b0213120 | b0123210", 0.5, 43.0, 0.46),
            hv.arp(44, 51, "b012301232103210", 0.25, 40.0, 0.44),
            hv.arp(51, 52, "b0123210", 0.5, 43.0, 0.48),
            hv.arp(52, 56, "b.1.2.3.", 0.5, 43.0, 0.42),
            Pen::new(B).at(56).v(0.40).w("G2:1 D3:1 G3:1 A3:1 | D4:1 A4:3 | G2+D3+A3+D4+G4:4").done(),
        ]),
        B,
        &[(0.0, 0.8), (6.0, 1.0), (18.0, 1.12), (22.0, 0.9), (32.0, 1.1), (36.0, 0.95), (44.0, 1.0), (50.0, 1.12), (56.0, 0.85)],
    );

    // Drops: high, sparse, never on the beat for long.
    let mut quartz = Pen::new(B);
    quartz.at(0).v(0.42).w("r:2.5 D6:1.5 | r:1 G5:2.5 A5:.5 | r:4 | r:1.5 D6:.5 A5:2 | r:3 G5:1 | r:.5 C6:3.5");
    quartz.at(9).v(0.32).w("r:3 D6:.5 G6:.5").at(13).w("r:2.5 D6:.5 A5:1").at(17).w("r:3.5 G5:.5").at(21).w("r:3 A5:.5 D6:.5");
    quartz.at(34).v(0.40).w("r:.5 E6:1 C6:2.5 | r:1 D6:.5 A5:1 G5:1.5").at(39).v(0.32).w("r:3 D6:.5 G6:.5").at(43).w("r:3 A5:.5 D6:.5");
    quartz.at(52).v(0.38).w("r:3 C6:1 | r:2 G5:2 | r:3 A5:1 | r:4 | r:1.5 D6:.5 A5:2 | r:2.5 G6:1.5");
    let mut marimba = Pen::new(B);
    marimba.at(1).v(0.40).w("r:1.5 G4:.5 A4:.5 D5:1.5 | r:4 | r:1.5 D4:.5 G4:.5 A4:1.5 | r:4 | r:1.5 C5:.5 A4:.5 F4:1.5");
    let mv = Voiced::new(&harmony, B, 3, 55.0, 70.0);
    let marimba = join(vec![
        marimba.done(),
        mv.arp(14, 22, "0..1..2.", 0.5, 43.0, 0.40),
        mv.arp(30, 34, "0.12.1.2", 0.5, 43.0, 0.42),
        mv.arp(40, 44, "0..1..2.", 0.5, 43.0, 0.42),
        mv.arp(44, 52, "0.12.1.2 | 0.21.2.1", 0.5, 43.0, 0.52),
    ]);

    let mut solo = Pen::new(B);
    solo.at(22).v(0.60).w("(A3:1.5 (C4:.5 E4:2 | (G4:1.5 (F4:.5 E4:2 | (D4:1.5 (E4:.5 (F4:1 A4:1 | G4:3 r:1 |");
    solo.at(26).v(0.66).w("(A4:1.5 (G4:.5 E4:2 | (F4:1.5 (E4:.5 C4:2 | (D4:1.5 (C4:.5 (D4:1 F4:1 | E4:3.5 r:.5 |");
    solo.at(30).v(0.74).w("(C4:1 (F4:.5 G4:2.5 | (B4:1 (A4:.5 G4:2.5 | (A4:1 (B4:.5 C5:2.5 | (D5:2 (B4:1 A4:1").v(0.5).w("G4:4 | (F4:2 D4:1.5 r:.5");

    // Two inner voices and a floor.
    let flute = flute.done();
    let lute = lute.done();
    let solo = solo.done();
    let vv = Voiced::around(&harmony, B, 3, 50.0, 67.0, &[&flute, &lute, &solo]);
    let env = [(6.0, 0.6), (14.0, 0.85), (20.0, 1.0), (22.0, 0.75), (30.0, 1.0), (34.0, 0.7), (40.0, 0.85), (44.0, 1.1), (50.0, 1.2), (52.0, 0.7), (58.0, 0.55)];
    let alto = swell(join(vec![vv.inner(10, 34, 1, 0.52, 8.0), vv.inner(36, 56, 1, 0.58, 8.0)]), B, &env);
    let tenor = swell(join(vec![vv.inner(10, 34, 0, 0.52, 8.0), vv.inner(36, 56, 0, 0.58, 8.0)]), B, &env);
    let mut top = Pen::new(B);
    top.at(44).v(0.62).w("(B4:2 G4:2 | (C5:2 A4:2 | (F4:2 A4:2 | (D5:2 G4:2 | (C5:2 E5:2 | (G4:2 E4:2 | (A4:2 F4:2 | D4:4");
    let floor = swell(join(vec![hv.floor(6, 34, 36.0, 0.5), hv.floor(36, 58, 36.0, 0.58)]), B, &env);

    let cv = Voiced::new(&harmony, B, 4, 48.0, 67.0);
    let choir = swell(join(vec![cv.hold(26, 34, 0.42, 8.0), cv.hold(40, 56, 0.55, 8.0)]), B, &[(26.0, 0.6), (33.0, 1.0), (40.0, 0.7), (50.0, 1.15), (53.0, 0.6), (56.0, 0.4)]);
    let mut glass = Pen::new(B);
    glass.at(0).v(0.5).w("D5:7 r:1 | G5+D6:7 r:1 | A5:6 r:2").at(12).v(0.40).w("A5:4 | B5:4").at(20).w("C6:4 | D6:4");
    glass.at(34).v(0.46).w("E5+G5:4 | D5+G5:4").at(48).v(0.44).w("E6:4 | E6:4 | F6:4 | D6:4").at(52).v(0.46).w("C6:4 | C6:4 | A5:4 | G5:4 | D6:9");
    let mut frame = Pen::new(B);
    frame.at(40).v(0.36).hits(0.5, "D....... | ....D... | D....... | ....D.k. | D...k... | ..k.D... | D...k.k. | ..k.D..k |").v(0.44);
    frame.hits(0.5, "D..kD.k. ".repeat(3).as_str()).hits(0.5, "D..kD.kk D..kD.k. D..kD.k. D.kkD.S. D.......");
    let mut rustle = Pen::new(B);
    rustle.at(5).v(0.34).hits(1.0, "..w.").at(21).hits(1.0, "..w.").at(35).hits(1.0, ".w.w").at(43).hits(1.0, "..w.").at(55).hits(1.0, ".w..");

    let parts = vec![
        part("flute", Flute, flute, -20.0),
        part("lute", Lute, lute, -21.5),
        part("harp", Harp, harp, -24.0),
        part("quartz", Quartz, quartz.done(), -31.0),
        part("marimba", Marimba, marimba, -28.0),
        part("viol solo", Viols(1, 1.4), solo, -21.0).pan(-0.2).send(0.7),
        part("viol alto", Viols(2, 1.5), alto, -28.0).pan(0.3),
        part("viol tenor", Viols(2, 1.3), tenor, -28.0).pan(-0.35),
        part("viol top", Viols(2, 1.9), top.done(), -26.0).pan(-0.25),
        part("viol low", Viols(1, 1.0), floor, -27.0).pan(0.1),
        part("choir", Choir(&[(26.0, 0.0), (34.0, 0.4), (44.0, 0.8), (50.0, 1.5), (54.0, 0.2)]), choir, -29.0),
        part("glass", Glass, glass.done(), -32.5),
        part("frame", Drums, frame.done(), -29.0),
        part("rustle", Drums, rustle.done(), -36.0).send(0.7),
    ];
    Piece {
        key: "mus_dawn",
        title: "Dew Before the Column",
        mood: "peace",
        tonic: "G mixolydian",
        bpm: 72.0,
        looped: false,
        bar: B,
        bars: 59,
        tempo: Tempo::new(B, 59, &[(0.0, 66.0), (6.0, 71.0), (20.0, 74.0), (22.0, 69.0), (31.0, 73.0), (34.0, 66.0), (36.5, 71.0), (49.0, 74.0), (52.0, 68.0), (57.0, 58.0), (59.0, 48.0)], 4.0, 0.05),
        harmony,
        open: &[55.0, 57.0, 62.0, 67.0, 69.0, 74.0],
        space: &HOLLOW,
        parts,
        level: -18.0,
    }
}

/// Six Feet, Small Burdens. D dorian, 6/8, the dotted quarter at 72.
///
///   bars   0-7    the gait: marimba and husks step in alternate threes
///   bars   8-23   the lute's tune
///   bars  24-27   a breath
///   bars  28-43   the flute's tune, over the same ground
///   bars  44-51   logs and clicks talk it over
///   bars  52-67   the lute's tune again, dressed
///   bars  68-83   somewhere else: B flat, and the cell passed from hand to hand
///   bars  84-99   both tunes at once; they were halves of one thing
///   bars 100-109  home, one by one
fn forage() -> Piece {
    const B: f64 = 6.0;
    let ground = "Dm | Gsus4:2 G:4 | F C | Dm | Dm | C G | F G | Am | Dm | Gsus4:2 G:4 | F C | Dm | F | G | F C | Dm";
    let harmony = chords(
        B,
        0,
        &format!(
            "Dm | Dm | Dm | Dm | Dm | G/D | Dm | G/D | {ground} | F | G/F | F | G | {ground} |
             Dm | Dm | Dm | Dm | Dm | G/D | Dm | G/D | {ground} |
             Bb | C | Am | Dm | Bb | C | F | F/A | Gm | Am | Bb | F/A | Gm | Bb | Asus4 | A5 | {ground} |
             Dm | Gsus4/D:2 G/D:4 | Dm | Gsus4/D:2 G/D:4 | Dm | G/D | Dm | Dm | Dsus2 | D5"
        ),
    );
    let tune1 = "D4:2 G4:1 >A4:3 | ^C5:2 B4:1 G4:3 | A4:1 G4:1 F4:1 E4:2 C4:1 | D4:3 r:1 A3:1 C4:1 |
                 D4:2 G4:1 >A4:2 B4:1 | C5:2 E5:1 D5:3 | C5:1 B4:1 A4:1 G4:2 B4:1 | A4:4 r:2 |
                 D4:2 G4:1 >A4:3 | ^C5:2 B4:1 G4:3 | A4:1 G4:1 F4:1 E4:2 C4:1 | D4:3 r:1 A3:1 C4:1 |
                 F4:2 A4:1 >C5:3 | B4:2 G4:1 >D5:3 | C5:1 A4:1 F4:1 G4:2 E4:1 | D4:6";
    let tune2 = "(A4:3 D5:3 | (E5:2 (D5:1 B4:3 | (C5:3 G4:3 | A4:5 r:1 |
                 (F5:3 D5:3 | (E5:3 G5:3 | (F5:3 D5:3 | E5:5 r:1 |
                 (A4:2 (D5:1 F5:3 | (E5:2 D5:4 | (C5:3 (E5:2 G5:1 | (F5:3 (E5:1 D5:1.5 r:.5 |
                 (A5:4 G5:2 | (G5:2 (A5:1 B5:3 | (A5:3 G5:3 | (F5:2 (E5:1 D5:2.5 r:.5";

    let mut lute = Pen::new(B);
    lute.at(8).v(0.62).w(tune1);
    lute.at(28).v(0.40).w("r:3 A3:1 D4:1 F4:1 | r:3 B3:1 D4:1 G4:1 | r:6 | r:2 A3:1 D4:2 A3:1 | r:3 A3:1 D4:1 F4:1 | r:6 | r:6 | r:2 E4:1 A4:2 E4:1");
    lute.w("r:3 A3:1 D4:1 F4:1 | r:3 B3:1 D4:1 G4:1 | r:6 | r:2 A3:1 D4:2 A3:1 | r:3 A3:1 C4:1 F4:1 | r:3 B3:1 D4:1 G4:1 | r:6 | r:2 A3:1 D4:2 A3:1");
    lute.at(52).v(0.70).w(tune1).at(84).v(0.74).w(tune1);
    lute.at(100).v(0.56).w("D4:2 G4:1 A4:3 | r:6 | D4:2 G4:1 A4:3 | r:6 | r:3 r:1 A3:1 C4:1 | D4:6 | r:6 | r:3 r:1 <A3:1 <C4:1 | <D4:12");

    let mut flute = Pen::new(B);
    flute.at(28).v(0.62).w(tune2);
    flute.at(68).v(0.52).w("(F4:2 (Bb4:1 D5:3 | (E5:2 (D5:1 C5:3 | (E4:2 (A4:1 C5:3 | (D5:2 (C5:1 A4:2.5 r:.5");
    flute.at(76).v(0.60).w("(G4:2 (Bb4:1 D5:3 | (C5:2 (D5:1 E5:3 | (F5:2 (E5:1 D5:3 | (C5:2 (D5:1 F5:3 |").v(0.68).w("(G5:2 (F5:1 D5:3 | (F5:2 (D5:1 Bb4:3 | (A4:2 (D5:1 E5:3 | E5:4 r:2");
    flute.at(84).v(0.72).w(tune2).at(101).v(0.42).w("(^C5:2 B4:4 | r:6 | (^C5:2 B4:4 | A4:5 r:1");

    let hv = Voiced::new(&harmony, B, 4, 55.0, 74.0);
    let marimba = swell(
        join(vec![
            hv.arp(0, 8, "0.21.2 | 0.31.2", 1.0, 43.0, 0.56),
            hv.arp(8, 28, "0.21.2 | 0.31.2", 1.0, 43.0, 0.52),
            hv.arp(28, 44, "0.2.1. | 0.3.2.", 1.0, 43.0, 0.50),
            hv.arp(48, 52, "0.21.2 | 0.31.2", 1.0, 43.0, 0.56),
            hv.arp(52, 68, "0.2132 | 0.3123", 1.0, 43.0, 0.52),
            hv.arp(68, 84, "0.2.3. | 1.3.2.", 1.0, 43.0, 0.52),
            hv.arp(84, 100, "0.2132 | 0.3123", 1.0, 43.0, 0.56),
            hv.arp(100, 109, "0.21.2 | 0.31.2", 1.0, 43.0, 0.52),
        ]),
        B,
        &[(0.0, 0.6), (4.0, 1.0), (8.0, 0.85), (22.0, 1.0), (28.0, 0.85), (48.0, 0.7), (52.0, 0.95), (68.0, 0.7), (83.0, 1.15), (100.0, 0.95), (109.0, 0.4)],
    );
    let mut ends = Pen::new(B);
    ends.at(109).v(0.42).w("D3+D4:6");
    let marimba = join(vec![marimba, ends.done()]);
    let uv = Voiced::new(&harmony, B, 3, 62.0, 81.0);
    let husk = swell(
        join(vec![
            uv.arp(2, 28, ".2..1. | .1..2.", 1.0, 43.0, 0.44),
            uv.arp(44, 48, "2.1.02 | 1.2.10", 1.0, 43.0, 0.56),
            uv.arp(48, 68, ".2..1. | .1..2.", 1.0, 43.0, 0.46),
            uv.arp(76, 84, ".2..1. | .1..2.", 1.0, 43.0, 0.44),
            uv.arp(84, 107, ".2.21. | .1.12.", 1.0, 43.0, 0.46),
        ]),
        B,
        &[(2.0, 0.5), (8.0, 0.9), (24.0, 1.0), (44.0, 1.1), (76.0, 0.8), (84.0, 1.1), (100.0, 0.9), (107.0, 0.4)],
    );

    let lv = Voiced::new(&harmony, B, 4, 52.0, 71.0);
    let harp = swell(
        join(vec![
            lv.arp(24, 28, "b01232", 1.0, 40.0, 0.44),
            lv.arp(28, 44, "b.0.2. | b.1.3.", 1.0, 40.0, 0.42),
            lv.arp(60, 68, "b.0.2. | b.1.3.", 1.0, 40.0, 0.44),
            lv.arp(68, 82, "b01232 | b10323", 1.0, 40.0, 0.50),
            lv.arp(82, 84, "b01230123012", 0.5, 40.0, 0.56),
            lv.arp(84, 100, "b01232 | b13231", 1.0, 40.0, 0.50),
            Pen::new(B).at(108).v(0.40).w("r:3 D4:1 A4:1 E5:1 | D2+A2+D3+A3:6").done(),
        ]),
        B,
        &[(24.0, 0.8), (68.0, 0.8), (83.0, 1.15), (99.0, 1.1), (108.0, 0.8)],
    );
    let kantele = join(vec![
        shift(&Pen::new(B).at(60).v(0.40).w("D4:2 G4:1 A4:3 | C5:2 B4:1 G4:3 | A4:1 G4:1 F4:1 E4:2 C4:1 | D4:6 | F4:2 A4:1 C5:3 | B4:2 G4:1 D5:3 | C5:1 A4:1 F4:1 G4:2 E4:1 | D4:6").done(), 0.0, 12.0),
        Pen::new(B).at(24).v(0.36).w("r:3 A4:1 C5:1 F5:1 | r:3 B4:1 D5:1 G5:1 | r:3 C5:1 F5:1 A5:1 | r:3 D5:1 G5:1 B5:1").done(),
        Pen::new(B).at(82).v(0.40).w("r:3 A4:1 D5:1 E5:1 | A5:6").done(),
        shift(&Pen::new(B).at(92).v(0.42).w("D4:2 G4:1 A4:3 | C5:2 B4:1 G4:3 | A4:1 G4:1 F4:1 E4:2 C4:1 | D4:6 | F4:2 A4:1 C5:3 | B4:2 G4:1 D5:3 | C5:1 A4:1 F4:1 G4:2 E4:1 | D4:6").done(), 0.0, 12.0),
    ]);

    // The bass walks: root, fifth, and a step into the next bar now and then.
    // Once for the lute's tune, once for the flute's: neither may be shadowed.
    let walk = "D2:3 F2:3 | G2:3 D3:2 G2:1 | F2:3 C3:2 B2:1 | D2:3 A2:3 | D2:3 F2:3 | C3:3 B2:3 | A2:2 F2:1 G2:3 | C3:3 A2:3 |
                D2:3 A2:3 | G2:3 D3:2 G2:1 | F2:3 C3:2 B2:1 | D2:3 A2:3 | F2:3 A2:2 F2:1 | G2:3 B2:2 G2:1 | F2:3 C3:3 | D2:3 A2:2 D2:1";
    let walk2 = "D2:3 A2:3 | G2:3 D3:2 G2:1 | F2:3 E2:3 | D2:3 A2:3 | D2:3 A2:3 | C3:3 B2:3 | A2:3 B2:3 | A2:3 E2:3 |
                 D2:3 A2:3 | G2:3 D3:2 G2:1 | A2:3 C3:3 | D2:3 A2:2 D2:1 | F2:3 C3:2 F2:1 | G2:3 D3:2 G2:1 | F2:3 C3:3 | D2:3 A2:2 D2:1";
    let mut bass = Pen::new(B);
    bass.at(8).v(0.56).w(walk).at(24).w("F2:6 | F2:6 | F2:3 C3:3 | G2:3 B2:3").v(0.54).w(walk2).at(52).v(0.62).w(walk);
    bass.at(68).v(0.52).w("Bb2:6 | C3:6 | A2:6 | D2:6 | Bb2:3 F2:3 | C3:3 E2:3 | F2:3 A2:3 | A2:3 F2:3 |").v(0.60);
    bass.w("G2:3 D3:3 | A2:3 E2:3 | Bb2:3 F2:3 | A2:6 | G2:3 D3:3 | Bb2:3 F2:3 | A2:3 E2:2 A2:1 | A2:2 A2:1 A2:1 A2:1 A2:1 |");
    bass.v(0.72).w(walk).v(0.56).w("D2:3 A2:3 | D2:3 G2:3 | D2:3 A2:3 | D2:3 G2:3 | D2:6 | D2:6 | D2:6 | r:6 | r:6 | <D2:6");

    let mut top = Pen::new(B);
    top.at(72).v(0.58).w("(D4:2 (F4:1 Bb4:3 | (C5:2 (Bb4:1 G4:3 | (A4:2 (Bb4:1 C5:3 | A4:5 r:1");
    top.at(84).v(0.52).w("D4:6 | (D4:3 B3:3 | (C4:3 E4:3 | F4:6 | (F4:3 A4:3 | (G4:3 B4:3 | (A4:3 B4:3 | E4:6 | D4:6 | (C4:2 (B3:1 D4:3 | (F4:3 E4:3 | F4:6 | (C4:3 F4:3 | (D5:3 B4:3 | C5:6 | A4:6");
    let top = top.done();
    let flute = flute.done();
    let lute = lute.done();
    let vv = Voiced::around(&harmony, B, 3, 50.0, 66.0, &[&flute, &lute, &top]);
    let env = [(28.0, 0.7), (43.0, 1.0), (52.0, 0.75), (68.0, 0.8), (82.0, 1.2), (84.0, 1.05), (99.0, 1.15), (102.0, 0.7), (108.0, 0.4)];
    let line = |i: usize| swell(join(vec![vv.inner(28, 44, i, 0.52, 6.0), vv.inner(60, 106, i, 0.56, 6.0)]), B, &env);
    let (tenor, alto) = (line(0), line(1));
    let cv = Voiced::new(&harmony, B, 4, 47.0, 66.0);
    let choir = swell(join(vec![cv.hold(68, 84, 0.5, 12.0), cv.hold(84, 102, 0.6, 6.0)]), B, &[(68.0, 0.5), (83.0, 1.1), (84.0, 0.95), (99.0, 1.1), (102.0, 0.5)]);
    let mut glass = Pen::new(B);
    glass.at(24).v(0.42).w("A5:6 | B5:6 | C6:6 | D6:6").at(68).v(0.40).w("F5+D6:6 | E6:6 | E6:6 | D6:6").at(106).v(0.40).w("A5:11 r:1 | E6:10");

    // Hands, logs, seeds.
    let mut frame = Pen::new(B);
    frame.at(16).v(0.42).hits(1.0, "D.kt.k D.k..k D.kt.k D.kt.k D.kt.k D.k..k D.kt.k").hits(0.5, "D...t.k.k.kk");
    frame.at(36).v(0.40).hits(1.0, "D..... ..kt.. D..... ..kt.k D..... ..kt.. D..t.k D.kt.k");
    let step = "D.kt.k D.kt.k D.kt.k D.tk.k ";
    frame.at(52).v(0.50).hits(1.0, &step.repeat(3)).hits(1.0, "D.kt.k D.kt.k").hits(0.5, "D...k.t...k. D.k.k.t.S.kk");
    frame.at(76).v(0.44).hits(1.0, "D..... D..k.. D..... D..k.k D..t.k D.kt.k").hits(0.5, "D.k.k.t.k.k. D.kkt.kkt.S.");
    frame.at(84).v(0.62).hits(1.0, &step.repeat(3)).hits(1.0, "D.kt.k D.kt.k").hits(0.5, "D...k.t...k. D.k.k.t.S.kk").v(0.46).hits(1.0, "D.kt.k D.k..k D.kt.k D.k..k D..t.. D..... D.....");
    let mut logs = Pen::new(B);
    logs.at(44).v(0.50).hits(1.0, "L.MH.M L.MH.. L.MH.M L.HM.. L.MH.M L.MHHM L.MH.M").hits(0.5, "L...M.H.H.MM");
    logs.at(52).v(0.38).hits(1.0, &"L..... ...H.M L..... ..MH.. ".repeat(4)).at(84).v(0.46).hits(1.0, &"L..H.M L..... L..H.M L.MH.. ".repeat(4));
    let mut clicks = Pen::new(B);
    clicks.at(4).v(0.30).hits(1.0, "..c..C ..c..C ..c..C ..c.cC").at(44).v(0.44).hits(1.0, "..c..C ...c.c ..c..C .c.c.C ..c..C ...c.c ..c..C .c.ccC");
    clicks.at(52).v(0.30).hits(1.0, &"..c... .....C ".repeat(8)).at(84).v(0.34).hits(1.0, &"..c..C ...c.C ".repeat(8)).v(0.24).hits(1.0, "..c..C ...... ..c..C ...... ..c..C ...... ..c...");
    clicks.at(46).v(0.34).hits(1.0, "/..... ...... ...\\.. ......");
    let mut big = Pen::new(B);
    big.at(82).v(0.44).hits(1.0, "B..... B..B.B").v(0.60).hits(1.0, &"B..... ...B.. B..... B..B.. ".repeat(4)).v(0.44).hits(1.0, "B.....");
    let mut shaker = Pen::new(B);
    shaker.v(0.46).at(4).hits(1.0, &"x.ox.o ".repeat(20)).at(48).hits(1.0, &"x.ox.o ".repeat(20)).at(76).hits(1.0, &"xooxoo ".repeat(24)).hits(1.0, &"x.ox.o ".repeat(6));
    let shaker = swell(shaker.done(), B, &[(4.0, 0.5), (8.0, 0.9), (24.0, 0.8), (52.0, 0.9), (76.0, 0.6), (84.0, 1.1), (100.0, 0.9), (106.0, 0.3)]);

    let parts = vec![
        part("lute", Lute, lute, -18.5),
        part("flute", Flute, flute, -20.0),
        part("marimba", Marimba, marimba, -22.5),
        part("husk", Husk, husk, -27.0),
        part("harp", Harp, harp, -25.5),
        part("kantele", Kantele, kantele, -29.0),
        part("bass", Bass, bass.done(), -23.0),
        part("viol alto", Viols(2, 1.5), alto, -29.0).pan(0.3),
        part("viol tenor", Viols(2, 1.3), tenor, -29.0).pan(-0.35),
        part("viol top", Viols(2, 1.8), top, -26.0).pan(-0.25),
        part("choir", Choir(&[(68.0, 0.1), (83.0, 0.9), (92.0, 1.7), (100.0, 1.0)]), choir, -29.0),
        part("glass", Glass, glass.done(), -34.0),
        part("frame", Drums, frame.done(), -26.0).pan(-0.12),
        part("logs", Drums, logs.done(), -25.5),
        part("clicks", Drums, clicks.done(), -34.0),
        part("big", Drums, big.done(), -25.0),
        part("shaker", Drums, shaker, -37.0),
    ];
    Piece {
        key: "mus_forage",
        title: "Six Feet, Small Burdens",
        mood: "peace",
        tonic: "D dorian",
        bpm: 72.0,
        looped: false,
        bar: B,
        bars: 110,
        tempo: Tempo::new(B, 110, &[(0.0, 206.0), (8.0, 214.0), (24.0, 210.0), (28.0, 214.0), (52.0, 218.0), (68.0, 210.0), (82.0, 214.0), (83.9, 208.0), (85.0, 219.0), (99.0, 218.0), (105.0, 204.0), (108.0, 180.0), (110.0, 140.0)], 8.0, 0.02),
        harmony,
        open: &[50.0, 57.0, 62.0, 64.0, 67.0, 69.0],
        space: &HOLLOW,
        parts,
        level: -18.0,
    }
}

/// Green Weather. F lydian, 5/4, the quarter at 96.
///
///   bars  0-5   light through leaves: wires, glass
///   bars  6-21  a viol's long melody: the cell on F, where its sigh is bright
///   bars 22-39  cloud shadow: B flat, flute, then the viol again
///   bars 40-55  the melody returns as a duet, then in full
///   bars 56-61  leaves
fn canopy() -> Piece {
    const B: f64 = 5.0;
    let a1 = "Fmaj7no5 | Fmaj7:3 G/F:2 | C/G:2 G/B:3 | F/A | Dm9 | C/E:3 F/A:2 | Em7 | Am7";
    let a2 = "Fmaj7no5 | C/E | F/A:3 G/B:2 | Am7 | Dm7 | Dm7/C | G/B | F/A";
    let harmony = chords(
        B,
        0,
        &format!(
            "Fmaj7 | Fmaj7 | G/F | Fmaj7 | Fmaj7 | G/F | {a1} | {a2} | Dm | C |
             Bbmaj7 | C | Am7 | Dm | Bbmaj7 | F/A | Gm7 | C | F | C/E | Dm7 | Am/C | Bbmaj7 | Am7 | G/B | G |
             {a1} | {a2} | Fmaj7 | Fmaj7:3 G/F:2 | Fmaj7 | G/F | Fmaj7 | Fmaj7"
        ),
    );
    let m1 = "(F4:2 (B4:1 C5:2 | (E5:3 D5:2 | (C5:2 (B4:1 G4:2 | A4:4 r:1 | (A4:2 (D5:1 E5:2 | (G5:3 F5:2 | (E5:2 (D5:1 B4:2 | C5:4 r:1 |";
    let m2 = "(F4:2 (B4:1 C5:2 | (E5:2 (D5:1 G5:2 | (>A5:3 G5:2 | E5:4 r:1 | (F5:2 (D5:1 C5:2 | (D5:2 (C5:1 A4:2 | (B4:3 A4:2 | A4:4 r:1 |";

    let mut solo = Pen::new(B);
    solo.at(6).v(0.58).w(m1).v(0.68).w(m2);
    solo.at(32).v(0.62).w("(A4:3 C5:2 | (G4:3 E4:2 | (F4:2 (A4:1 C5:2 | (C5:2 (G4:1 A4:2 |").v(0.70).w("(Bb4:3 D5:2 | (C5:3 E5:2 | (D5:3 B4:2 | (B4:2 (A4:1 D5:1.5 r:.5");
    solo.at(40).v(0.50).w("(A4:3 G4:2 | (A4:3 B4:2 | (E4:3 D4:2 | C4:4 r:1 | (F4:5 | (E4:3 C4:2 | (G4:3 E4:2 | (E4:2 G4:2 r:1");
    let mut top = Pen::new(B);
    top.at(48).v(0.74).w(m2);

    let mut flute = Pen::new(B);
    flute.at(13).v(0.44).w("r:2 (E5:1 G5:2 | (A5:3 E5:1.5 r:.5");
    flute.at(24).v(0.60).w("(D5:3 F5:2 | (E5:3 C5:2 | (C5:2 (D5:1 E5:2 | D5:4 r:1 |").v(0.66).w("(D5:2 (F5:1 A5:2 | (G5:2 (F5:1 C5:2 | (Bb4:2 (D5:1 F5:2 | E5:4 r:1");
    flute.at(40).v(0.64).w(m1).v(0.72).w("(A5:3 C6:2 | (C6:3 G5:2 | (C6:3 B5:2 | (C6:3 G5:1.5 r:.5 | (A5:5 | (F5:5 | (D5:5 | C5:4 r:1");
    flute.at(57).v(0.40).w("(E5:3 D5:2 | C5:4 r:1");

    let hv = Voiced::new(&harmony, B, 4, 57.0, 76.0);
    let kantele = swell(
        join(vec![
            hv.arp(0, 6, "0.12.3.21. | 0.21.3.12.", 0.5, 45.0, 0.44),
            hv.arp(6, 22, "0.12.3.2.. | 0.21.3.1..", 0.5, 45.0, 0.40),
            hv.arp(22, 32, "0..2..1.3.", 0.5, 45.0, 0.38),
            hv.arp(32, 40, "0.12.3.21.", 0.5, 45.0, 0.42),
            hv.arp(40, 48, "0.12.3.21. | 0.21.3.12.", 0.5, 45.0, 0.42),
            hv.arp(48, 56, "0123.32123 | 0213.23121", 0.5, 45.0, 0.46),
            hv.arp(56, 60, "0.12.3.21. | 0.21.3.12.", 0.5, 45.0, 0.42),
        ]),
        B,
        &[(0.0, 0.7), (5.0, 1.0), (6.0, 0.85), (14.0, 1.0), (22.0, 0.8), (32.0, 0.95), (39.0, 1.1), (40.0, 0.9), (52.0, 1.12), (56.0, 0.9), (60.0, 0.5)],
    );
    let lv = Voiced::new(&harmony, B, 3, 52.0, 67.0);
    let harp = swell(
        join(vec![
            lv.arp(2, 6, "b...1.....", 0.5, 41.0, 0.42),
            lv.arp(6, 14, "b..0..1.2.", 0.5, 41.0, 0.44),
            lv.arp(14, 22, "b.01.2.10.", 0.5, 41.0, 0.46),
            lv.arp(22, 32, "b.0.1.2.1.", 0.5, 34.0, 0.44),
            lv.arp(32, 40, "b.01.2.10.", 0.5, 34.0, 0.48),
            lv.arp(40, 48, "b..0..1.2.", 0.5, 41.0, 0.46),
            lv.arp(48, 56, "b012.21012", 0.5, 41.0, 0.50),
            lv.arp(56, 60, "b..0..1.2.", 0.5, 41.0, 0.42),
            Pen::new(B).at(60).v(0.42).w("F2:1 C3:1 F3:1 G3:1 A3:1 | C4:1 E4:1 A4:3").done(),
        ]),
        B,
        &[(2.0, 0.8), (14.0, 1.0), (22.0, 0.85), (39.0, 1.1), (48.0, 1.1), (56.0, 0.9), (61.0, 0.75)],
    );
    let mut marimba = Pen::new(B);
    marimba.at(4).v(0.34).w("r:3.5 C4:.5 E4:.5 A4:.5 | r:2 B4:.5 D5:.5 r:2");
    let mv = Voiced::new(&harmony, B, 3, 53.0, 69.0);
    let marimba = swell(
        join(vec![marimba.done(), mv.arp(14, 22, "0..1..2.1.", 0.5, 43.0, 0.40), mv.arp(32, 40, "0..1..2.1.", 0.5, 43.0, 0.42), mv.arp(48, 56, "0.21.20.12", 0.5, 43.0, 0.48)]),
        B,
        &[(14.0, 0.8), (39.0, 1.1), (48.0, 1.0), (55.0, 1.1)],
    );
    let mut bass = Pen::new(B);
    bass.at(14).v(0.50).w("F2:3 A2:2 | E2:3 C3:2 | A2:3 B2:2 | A2:3 E2:2 | D2:3 A2:2 | C3:3 D3:2 | B2:3 G2:2 | A2:3 F2:2 | D2:5 | C2:5");
    bass.at(32).v(0.48).w("F2:3 C3:2 | E2:3 G2:2 | D2:3 A2:2 | C3:5 | Bb2:3 F2:2 | A2:3 E2:2 | B2:3 D3:2 | G2:5");
    bass.at(48).v(0.62).w("F2:3 A2:2 | E2:3 C3:2 | A2:3 B2:2 | A2:3 E2:2 | D2:3 A2:2 | C3:3 D3:2 | B2:3 G2:2 | A2:3 F2:2 | <F2:5");

    let flute = flute.done();
    let solo = solo.done();
    let top = top.done();
    let vv = Voiced::around(&harmony, B, 3, 50.0, 67.0, &[&flute, &solo, &top]);
    let env = [(6.0, 0.55), (14.0, 0.8), (20.0, 1.0), (24.0, 0.75), (31.0, 0.9), (38.0, 1.1), (40.0, 0.75), (48.0, 1.1), (54.0, 1.2), (57.0, 0.6), (62.0, 0.45)];
    let line = |i: usize| swell(vv.inner(6, 60, i, 0.55, 8.0), B, &env);
    let (tenor, alto) = (line(0), line(1));
    let floor = swell(vv.floor(0, 62, 36.0, 0.52), B, &[(0.0, 0.6), (6.0, 0.7), (20.0, 1.0), (24.0, 0.8), (38.0, 1.1), (40.0, 0.8), (54.0, 1.2), (58.0, 0.7), (62.0, 0.5)]);
    let cv = Voiced::new(&harmony, B, 4, 48.0, 67.0);
    let choir = swell(join(vec![cv.hold(22, 40, 0.5, 6.0), cv.hold(48, 60, 0.6, 6.0)]), B, &[(22.0, 0.6), (30.0, 0.9), (33.0, 0.7), (39.0, 1.1), (48.0, 0.9), (54.0, 1.15), (57.0, 0.6), (60.0, 0.4)]);
    let mut glass = Pen::new(B);
    glass.at(0).v(0.46).w("C6:9 r:1 | D6:5 | E6:9 r:1 | D6:5").at(20).v(0.38).w("D6:5 | C6:5").at(24).w("F6:5 | E6:5 | E6:5 | D6:5").at(54).w("D6:5 | C6:5 | E6:5 | D6:5 | C6:5 | B5:5 | E6:9");
    let mut quartz = Pen::new(B);
    quartz.at(1).v(0.34).w("r:3 F5:.5 B5:.5 C6:1 | r:5 | r:1.5 E6:.5 D6:3").at(23).w("r:3 E6:.5 C6:1.5").at(56).v(0.36).w("r:2 F5:.5 B5:.5 C6:2 | r:5 | r:3 F5:.5 B5:.5 C6:1 | r:5 | r:3 E6:2");

    let mut frame = Pen::new(B);
    frame.at(14).v(0.34).hits(0.5, &"D..k..D.k. D..k..t.k. ".repeat(4)).at(32).v(0.38).hits(0.5, &"D..k..D.k. D..k..t.k. ".repeat(4)).at(48).v(0.50).hits(0.5, &"D.kk.kD.tk D..kt.D.k. ".repeat(4)).v(0.36).hits(0.5, "D.........");
    let mut rustle = Pen::new(B);
    rustle.v(0.36).hits(1.0, "..w.. ..... .w... ....w ..... ..w..").at(13).hits(1.0, "...w.").at(21).hits(1.0, "..w.. .w..w ..... ...w. ..... .w... ..... ...w. .....").at(39).hits(1.0, "..w.w").at(47).hits(1.0, "...w.").at(55).hits(1.0, "..w.. .w... ...w. ..... .w... ..w..");
    let mut shaker = Pen::new(B);
    shaker.v(0.42).at(14).hits(0.5, &"x.ox.ox.o. ".repeat(8)).at(32).hits(0.5, &"x.ox.ox.o. ".repeat(8)).at(48).v(0.52).hits(0.5, &"xooxooxoxo ".repeat(8));

    let parts = vec![
        part("viol solo", Viols(1, 1.6), solo, -20.0).pan(-0.15).send(0.7),
        part("viol top", Viols(3, 1.9), top, -20.5).pan(-0.3),
        part("flute", Flute, flute, -20.5),
        part("kantele", Kantele, kantele, -25.0),
        part("harp", Harp, harp, -24.5),
        part("marimba", Marimba, marimba, -28.5),
        part("bass", Bass, bass.done(), -25.0),
        part("viol alto", Viols(2, 1.5), alto, -28.0).pan(0.3),
        part("viol tenor", Viols(2, 1.3), tenor, -28.0).pan(-0.35),
        part("viol low", Viols(1, 1.0), floor, -27.5).pan(0.1),
        part("choir", Choir(&[(22.0, 0.0), (39.0, 0.5), (48.0, 0.9), (54.0, 1.7), (58.0, 0.2)]), choir, -28.5),
        part("glass", Glass, glass.done(), -34.0),
        part("quartz", Quartz, quartz.done(), -33.0),
        part("frame", Drums, frame.done(), -30.0),
        part("rustle", Drums, rustle.done(), -35.0).send(0.7),
        part("shaker", Drums, shaker.done(), -39.0),
    ];
    Piece {
        key: "mus_canopy",
        title: "Green Weather",
        mood: "peace",
        tonic: "F lydian",
        bpm: 96.0,
        looped: false,
        bar: B,
        bars: 62,
        tempo: Tempo::new(B, 62, &[(0.0, 90.0), (6.0, 95.0), (20.0, 98.0), (23.0, 91.0), (26.0, 95.0), (38.0, 98.0), (39.8, 90.0), (42.0, 96.0), (53.0, 99.0), (56.0, 92.0), (59.0, 82.0), (62.0, 66.0)], 4.0, 0.045),
        harmony,
        open: &[53.0, 57.0, 60.0, 64.0, 67.0, 71.0],
        space: &HOLLOW,
        parts,
        level: -18.0,
    }
}

/// Lanterns in the Bracken. D minor leaning to dorian, 4/4, the quarter at 54.
///
///   bars  0-3   a heartbeat, a drone, the first lights
///   bars  4-11  a viol sings the cell upside down: A E D B flat C
///   bars 12-19  a flute answers it the right way up
///   bars 20-27  a chorale of small voices
///   bars 28-35  question and answer together
///   bars 36-42  the cell itself, once, with its bright sixth; lights out
fn dusk() -> Piece {
    const B: f64 = 4.0;
    let song = "Dm:3 Dm/F:1 | Bb | Gm | A5 | Dm/F | Bbmaj7 | Gm7 | Asus4:2 A5:2";
    let harmony = chords(
        B,
        0,
        &format!(
            "D5 | D5 | D5 | Dsus2 | {song} |
             F/A | C | Dm | Am/E:2 Am/C:2 | Bb | F/A:2 F:2 | Gm7 | Asus4:2 A5:2 |
             Dm:2 Bb:2 | C:2 C/E:2 | F:3 C/E:1 | G/D:2 G/B:2 | Am:2 F:2 | Bb:3 F/A:1 | Gm:2 Gm/Bb:2 | Asus4:2 A5:2 | {song} |
             D5 | Bb/D | Gm/D | D5 | Gsus4/D:1.5 G/D:2.5 | Dsus2 | D5"
        ),
    );
    let viol = "(A4:2 (E4:.4 D4:1.6 | (Bb3:1 (C4:.5 D4:2.5 | (G4:1.5 (D4:.5 Bb3:2 | A3:3 r:1 |
                (A4:1.5 (G4:.5 (F4:1 D4:1 | (D4:1 (F4:1 A4:2 | (G4:1 (Bb4:1 (A4:.4 G4:1.6 | E4:3 r:1 |";
    let mut solo = Pen::new(B);
    solo.at(4).v(0.56).w(viol).at(28).v(0.66).w(viol);
    solo.at(36).v(0.42).w("(A4:2 (E4:.5 D4:1.5 | (Bb3:1 (C4:.5 D4:2.5 | (G4:1.5 (D4:.5 Bb3:2 | A3:4");
    solo.at(12).v(0.36).w("(A3:2 C4:2 | (C4:2 E4:2 | (A3:2 D4:2 | (A3:3 C4:1 | (D4:2 F4:2 | (F4:2 C4:2 | (Bb3:2 D4:2 | (D4:2 E4:1.5 r:.5");
    let mut flute = Pen::new(B);
    flute.at(12).v(0.54).w("(A4:1 (C5:.5 F5:2.5 | (E5:1 (D5:.5 G4:2.5 | (F4:1 (A4:.5 D5:2.5 | (C5:1 (B4:.4 A4:2.1 r:.5 |").v(0.62);
    flute.w("(Bb4:1 (D5:.5 F5:2.5 | (C5:1 (F5:.5 A5:2.5 | (G5:1 (F5:.5 (D5:1.5 Bb4:1 | A4:3 r:1");
    flute.at(28).v(0.56).w("(D5:3 C5:1 | (D5:2 F5:2 | (Bb4:2 D5:2 | (A4:1 E5:2 r:1 |").v(0.62).w("(F5:2 D5:2 | (F5:2 D5:2 | (D5:2 F5:2 | (D5:2 E5:1 r:1");
    // The chorale, and the only place where the whole consort has the tune.
    let mut top = Pen::new(B);
    top.at(20).v(0.52).w("(D4:2 F4:2 | (E4:2 G4:2 | (A4:3 G4:1 | (B4:2 G4:2 |").v(0.62).w("(C5:2 A4:2 | (D5:3 C5:1 | (Bb4:2 G4:2 | A4:3.5 r:.5");

    let flute = flute.done();
    let solo = solo.done();
    let top = top.done();
    let vv = Voiced::around(&harmony, B, 3, 50.0, 64.0, &[&flute, &solo, &top]);
    let env = [(4.0, 0.5), (12.0, 0.75), (17.0, 0.95), (20.0, 0.8), (25.0, 1.15), (28.0, 0.8), (33.0, 1.05), (36.0, 0.7), (42.0, 0.45)];
    let line = |i: usize| swell(vv.inner(8, 42, i, 0.55, 8.0), B, &env);
    let (tenor, alto) = (line(0), line(1));
    let floor = swell(vv.floor(0, 43, 36.0, 0.5), B, &[(0.0, 0.7), (4.0, 0.8), (17.0, 1.0), (25.0, 1.2), (28.0, 0.85), (33.0, 1.1), (38.0, 0.7), (43.0, 0.5)]);
    let cv = Voiced::new(&harmony, B, 4, 46.0, 66.0);
    let choir = swell(
        join(vec![Pen::new(B).at(1).v(0.40).w("D3+A3:11 r:1").done(), cv.hold(16, 20, 0.40, 4.0), cv.hold(20, 28, 0.62, 2.0), cv.hold(28, 41, 0.44, 4.0)]),
        B,
        &[(0.0, 0.8), (20.0, 0.75), (25.0, 1.15), (28.0, 0.8), (33.0, 1.0), (36.0, 0.8), (41.0, 0.5)],
    );
    let hv = Voiced::new(&harmony, B, 4, 53.0, 72.0);
    let harp = swell(
        join(vec![
            hv.arp(4, 12, "b...1.2. | b...2.1.", 0.5, 38.0, 0.40),
            hv.arp(12, 20, "b.0.1.2. | b.1.3.2.", 0.5, 38.0, 0.42),
            hv.arp(28, 36, "b.012.31 | b.123.21", 0.5, 38.0, 0.44),
            hv.arp(36, 39, "b...1.2.", 0.5, 38.0, 0.36),
            Pen::new(B).at(39).v(0.46).w("D4:1 G4:.5 A4:2.5 | C5:1.5 B4:2.5 | r:4").v(0.36).w("D2:.5 A2:.5 D3:.5 A3:.5 D4+A4:2").done(),
        ]),
        B,
        &[(4.0, 0.85), (19.0, 1.05), (28.0, 0.9), (34.0, 1.1), (36.0, 0.9), (42.0, 0.7)],
    );
    let mut lute = Pen::new(B);
    lute.at(20).v(0.42).w("D3:.5 A3:.5 D4:1 Bb2:.5 F3:.5 D4:1 | C3:.5 G3:.5 C4:1 E3:.5 G3:.5 C4:1 | F3:.5 C4:.5 F4:1.5 r:1.5 | D3:.5 G3:.5 B3:1 B2:.5 G3:.5 D4:1");
    lute.w("A2:.5 E3:.5 C4:1 F2:.5 C3:.5 A3:1 | Bb2:.5 F3:.5 D4:1.5 r:1.5 | G2:.5 D3:.5 Bb3:1 Bb2:.5 G3:.5 D4:1 | A2:.5 E3:.5 D4:1 A3:.5 E4:1.5");

    // Lights: single high notes, each somewhere new.
    let mut quartz = Pen::new(B);
    quartz.v(0.36).w("r:4 | r:1.75 A5:1 E6:1.25 | r:3.25 D6:.75 | r:.75 A5:1.5 E6:1.75 | r:4 | r:3.5 F6:.5 | r:4 | r:2.75 E6:.5 A5:.75 | r:4 | r:3.25 A5:.75 | r:4 | r:2.5 D6:.75 E6:.75");
    quartz.at(20).v(0.32).w("r:3.5 D6:.5 | r:1.75 G5:2.25 | r:2.5 F6:.5 C6:1 | r:3.25 D6:.75 | r:1.5 C6:2.5 | r:2.75 F6:1.25 | r:1.25 D6:2.75 | r:2.5 A5:.5 E6:1");
    quartz.at(36).v(0.36).w("r:3.25 D6:.75 | r:2.75 F6:1.25 | r:3.5 D6:.5 | r:3.25 E6:.75 | r:3.5 D6:.5 | r:.75 E6:1 A5:.75 D6:1.5 | r:3 A6:1");
    let mut glass = Pen::new(B);
    glass.v(0.46).w("r:2 A5:6 | E6:7 r:1").at(4).v(0.40).w("D6:4 | F5:4 | Bb5:4 | E6:4 | F5:4 | A5:4 | F5:4 | E5:4").at(20).w("F5:4 | G5:4 | C6:4 | D6:4 | A5:4 | F6:4 | D6:4 | E6:4").at(36).w("A5:4 | F5:4 | D6:4 | A5:4 | D6:4 | E6:4 | A5:4");

    let mut heart = Pen::new(B);
    heart.v(0.34).hits(0.5, &"D,D...... ".repeat(12)).v(0.36).hits(0.5, &"D,D...k.. D,D..k..k ".repeat(4)).v(0.44).hits(0.5, &"D,D...... ".repeat(8)).v(0.42).hits(0.5, &"D,D...k.. D,D..k..k ".repeat(4)).v(0.32).hits(0.5, "D,D...... D,D...... D,D...... D,D...... D,D...... D....... D.......");
    let mut big = Pen::new(B);
    big.at(20).v(0.34).hits(1.0, "B... B... B... B... B... B... B... B.,B.").at(28).v(0.30).hits(1.0, "B... .... B... .... B... .... B... ....");
    // Three crickets that keep nearly the same time.
    let mut shaker = Pen::new(B);
    shaker.v(0.40).hits(0.125, &format!("{}{}", "ooo.....ooo.....", "ooo.....ooo.....").repeat(43));
    let shaker = swell(shaker.done(), B, &[(0.0, 0.4), (3.0, 1.0), (18.0, 0.8), (20.0, 0.0), (28.0, 0.0), (30.0, 0.8), (38.0, 1.0), (42.0, 0.4)]);
    let shaker: Line = shaker.into_iter().filter(|n| n.v > 0.05).collect();
    let mut rustle = Pen::new(B);
    rustle.at(3).v(0.32).hits(1.0, "..w.").at(11).hits(1.0, "..w.").at(19).hits(1.0, "...w").at(27).hits(1.0, "..w.").at(35).hits(1.0, "..w.").at(41).hits(1.0, ".w..");

    let parts = vec![
        part("viol solo", Viols(1, 1.5), solo, -20.0).pan(-0.15).send(0.75),
        part("flute", Flute, flute, -20.5).send(0.75),
        part("viol top", Viols(3, 1.8), top, -21.0).pan(-0.25),
        part("viol alto", Viols(2, 1.5), alto, -27.0).pan(0.3),
        part("viol tenor", Viols(2, 1.3), tenor, -26.5).pan(-0.35),
        part("viol low", Viols(2, 1.0), floor, -25.5).pan(0.1),
        part("choir", Choir(&[(0.0, 0.0), (19.0, 0.1), (25.0, 1.1), (28.0, 0.3), (41.0, 0.0)]), choir, -25.5),
        part("harp", Harp, harp, -24.0),
        part("lute", Lute, lute.done(), -27.0),
        part("quartz", Quartz, quartz.done(), -30.0),
        part("glass", Glass, glass.done(), -32.0),
        part("heart", Drums, heart.done(), -27.5),
        part("big", Drums, big.done(), -29.0),
        part("crickets", Drums, shaker, -40.0).pan(0.3).send(0.6),
        part("rustle", Drums, rustle.done(), -36.0).send(0.8),
    ];
    Piece {
        key: "mus_dusk",
        title: "Lanterns in the Bracken",
        mood: "peace",
        tonic: "D minor",
        bpm: 54.0,
        looped: false,
        bar: B,
        bars: 43,
        tempo: Tempo::new(B, 43, &[(0.0, 51.0), (4.0, 53.0), (12.0, 55.0), (19.0, 54.0), (20.5, 52.0), (25.0, 56.0), (27.8, 50.0), (29.0, 54.0), (34.0, 55.0), (36.0, 51.0), (40.0, 47.0), (43.0, 40.0)], 4.0, 0.055),
        harmony,
        open: &[50.0, 57.0, 62.0, 64.0, 65.0, 69.0],
        space: &HOLLOW,
        parts,
        level: -18.5,
    }
}

/// The Mandible and the Drum. D minor, 4/4, the quarter at 144, a loop of
/// eighty bars. The cell runs underneath in eighths, 3+3+2: D D G, A D C, B D.
///
///   bars  0-7    drums, and the cell low down
///   bars  8-23   low viols lay the theme over it in long notes
///   bars 24-31   shells and logs
///   bars 32-47   the theme on high, B flat, C, D
///   bars 48-55   both sides wait
///   bars 56-71   everyone
///   bars 72-79   the dust settles into bar 0
fn war() -> Piece {
    const B: f64 = 4.0;
    let song = "Dm | Dm | Bbadd9 | C | F | C | Gm | A5 | Dm | F | C | F | Bb | C/E | Dm | D5";
    let harmony = chords(
        B,
        0,
        &format!(
            "D5 | D5 | D5 | D5 | D5 | D5 | D5 | D5 |
             Dm | Dm | C | G | F | F | C | G | Am | Am | G | G | F | G | Am | A5 |
             D5 | D5 | D5 | D5 | D5 | D5 | Bb | A5 | {song} |
             Dm | Dm | Bb | Bb | Gm | Gm | A5 | A5 | {song} |
             Dm | Dm | Bb | C | Dm | Dm | D5 | D5"
        ),
    );
    // The running cell on whatever root the bar has; `flat` picks B flat over B.
    let run = |a: usize, b: usize, v: f64, flat: bool| -> Line {
        let mut out = vec![];
        for c in harmony.iter().filter(|c| c.t >= a as f64 * B - 0.01 && c.t < b as f64 * B - 0.01) {
            let root = c.low(33.0);
            let steps: [f64; 8] = match c.bass {
                2 => [0.0, 0.0, 5.0, 7.0, 0.0, 10.0, if flat { 8.0 } else { 9.0 }, 0.0],
                7 | 9 => [0.0, 0.0, 5.0, 7.0, 0.0, 10.0, if c.bass == 9 { 8.0 } else { 7.0 }, 0.0],
                0 => [0.0, 0.0, 7.0, 9.0, 0.0, 12.0, if flat { 10.0 } else { 11.0 }, 0.0],
                4 => [0.0, 0.0, 3.0, 5.0, 0.0, 10.0, 8.0, 0.0],
                _ => [0.0, 0.0, 7.0, 9.0, 0.0, 12.0, 11.0, 0.0],
            };
            for (i, s) in steps.iter().enumerate() {
                let w = if [0, 3, 6].contains(&i) { 1.0 } else { 0.74 };
                out.push(Note { t: c.t + i as f64 * 0.5, d: 0.5, p: root + s, v: v * w, fl: STAC });
            }
        }
        out
    };
    let env = [(0.0, 0.84), (8.0, 0.92), (23.0, 1.0), (32.0, 1.0), (46.0, 1.08), (48.0, 0.6), (55.0, 0.8), (56.0, 1.06), (70.0, 1.1), (72.0, 0.94), (79.9, 0.84)];
    let grind = swell(join(vec![run(0, 24, 0.66, false), run(30, 48, 0.66, true), run(56, 80, 0.66, true)]), B, &env);
    let mut bass = grind.clone();
    bass.iter_mut().for_each(|n| n.fl = 0);
    let mut muted = swell(shift(&run(48, 56, 0.62, true), 0.0, 12.0), B, &[(48.0, 0.8), (55.0, 1.2)]);
    muted.extend(shift(&run(24, 30, 0.46, false), 0.0, 12.0));

    let theme = "D4:3 G4:1 | A4:4 | C5:3 Bb4:1 | G4:4 | A4:3 C5:1 | E5:4 | D5:2 Bb4:1 G4:1 | A4:4 |
                 D4:3 G4:1 | A4:2 C5:2 | E5:3 G5:1 | A5:4 | F5:3 D5:1 | E5:3 C5:1 | D5:4 | D5:3 r:1";
    let tied = theme.split_whitespace().map(|t| if t.contains(':') && !t.starts_with('r') { format!("({t}") } else { t.into() }).collect::<Vec<_>>().join(" ");
    let struck = theme.split_whitespace().map(|t| if t.contains(':') && !t.starts_with('r') { format!("~{t}") } else { t.into() }).collect::<Vec<_>>().join(" ");
    let mut low = Pen::new(B);
    low.at(8).v(0.62).w("(D3:3 G3:1 | A3:4 | (C4:3 B3:1 | G3:4 | (A3:3 C4:1 | A3:4 | (G3:2 E3:2 | D3:4 |").v(0.72);
    low.w("(E4:3 D4:1 | C4:4 | (D4:3 B3:1 | G3:4 | (A3:3 C4:1 | (B3:2 D4:2 | E4:4 | E4:3 r:1");
    let mut top = Pen::new(B);
    top.at(28).v(0.36).w("(A4:8 | (D5:4 | (E5:3 r:1");
    top.at(32).v(0.70).w(&tied).at(52).v(0.38).w("(D5:4 | (Bb4:4 | (A4:4 | E5:3 r:1").at(56).v(0.80).w(&tied);
    let mut flute = Pen::new(B);
    flute.at(40).v(0.60).w("(D5:3 G5:1 | (A5:2 C6:2 | (G5:3 E5:1 | C6:4 | (Bb5:3 F5:1 | (G5:3 E5:1 | F5:4 | A5:3 r:1");
    flute.at(56).v(0.78).w("r:4 | (F5:3 E5:1 | D5:4 | E5:4 | (F5:3 A5:1 | G5:4 | (Bb5:2 (G5:1 D5:1 | E5:4 | A5:4 | (F5:2 A5:2 | C6:4 | C6:4 | (D6:3 Bb5:1 | (C6:3 G5:1 | A5:4 | A5:3 r:1");
    let mut wires = Pen::new(B);
    wires.at(32).v(0.46).w(&struck).at(56).v(0.60).w(&struck);
    wires.at(72).v(0.44).w("D4:3 G4:1 | A4:4 | r:4 | r:4").v(0.36).w("D4:3 G4:1 | A4:4 | r:4 | r:4");
    let wires = shift(&wires.done(), 0.0, 12.0);
    let mut lute = Pen::new(B);
    lute.at(56).v(0.62).w(&struck);
    let lute = join(vec![lute.done(), muted]);

    let flute = flute.done();
    let low = low.done();
    let top = top.done();
    let vv = Voiced::around(&harmony, B, 3, 50.0, 66.0, &[&flute, &low, &top]);
    let body = [(8.0, 0.6), (22.0, 1.0), (24.0, 0.5), (31.0, 1.0), (32.0, 0.85), (46.0, 1.05), (48.0, 0.55), (55.0, 0.95), (56.0, 1.05), (70.0, 1.12), (72.0, 0.8), (78.0, 0.3)];
    let line = |i: usize| swell(join(vec![vv.inner(16, 24, i, 0.6, 4.0), vv.inner(32, 78, i, 0.6, 4.0)]), B, &body);
    let (tenor, alto) = (line(0), line(1));
    let cv = Voiced::new(&harmony, B, 4, 48.0, 67.0);
    let mut choir = swell(join(vec![cv.hold(40, 48, 0.62, 4.0), cv.hold(48, 56, 0.42, 8.0), cv.hold(56, 74, 0.74, 4.0)]), B, &[(40.0, 0.7), (47.0, 1.1), (48.0, 0.9), (55.0, 1.2), (56.0, 1.0), (70.0, 1.15), (73.0, 0.6)]);
    choir.extend(Pen::new(B).at(24).v(0.36).w("D3+A3:16 | D3+A3:8").done());
    let mut glass = Pen::new(B);
    glass.at(24).v(0.44).w("A5:8 | E6:8 | D6:8").at(48).w("A5:8 | D6:8 | D6:8 | E6:8");

    let hv = Voiced::new(&harmony, B, 3, 57.0, 73.0);
    let husk = swell(
        join(vec![hv.arp(16, 24, "0.21.20.", 0.5, 43.0, 0.46), hv.arp(32, 48, "0.21.20.", 0.5, 43.0, 0.50), hv.arp(56, 72, "0121021201210212", 0.25, 43.0, 0.50), hv.arp(72, 76, "0.21.20.", 0.5, 43.0, 0.44)]),
        B,
        &[(16.0, 0.7), (23.0, 1.1), (32.0, 0.9), (47.0, 1.1), (56.0, 1.0), (71.0, 1.1), (72.0, 0.8), (76.0, 0.5)],
    );

    // 3+3+2 all the way down.
    let mut frame = Pen::new(B);
    let (a, b, f) = ("!D.kkk.!D.kkk.!S.kk ", "!D.kkk.!D.kkk.!Skkk ", "!D.kk!S.kk!S.S.!S,kSS ");
    let eight = format!("{a}{b}{a}{b}{a}{b}{a}{f}");
    frame.v(0.52).hits(0.25, &eight).v(0.54).hits(0.25, &eight).v(0.57).hits(0.25, &eight);
    frame.at(32).v(0.56).hits(0.25, &eight).v(0.62).hits(0.25, &eight);
    frame.at(48).v(0.34).hits(0.5, &"D,D...... ".repeat(6)).hits(0.25, "D.k.k.k.D.k.k.k. ").v(0.52).hits(0.25, ",k,k,k,kkkkktktkSkSS");
    frame.at(56).v(0.66).hits(0.25, &eight).hits(0.25, &eight).v(0.54).hits(0.25, &eight);
    let mut big = Pen::new(B);
    big.v(0.62).hits(0.5, &"B..B..B. ".repeat(7)).hits(0.5, "B..B..BB ").v(0.60).hits(0.5, &"B..B..B. B..B.... ".repeat(8));
    big.at(24).v(0.62).hits(0.5, "B....... ........ B....... ....B.B. B....... ........ B..B..B. B.B.BBBB");
    big.at(32).v(0.68).hits(0.5, &"B..B..B. B..B.... B..B..B. B..B..BB ".repeat(4));
    big.at(48).v(0.40).hits(0.5, "B....... ........ B....... ........ B....... ........ B...B...").v(0.60).hits(0.5, "B.B.BBBB");
    big.at(56).v(0.78).hits(0.5, &"B..B..B. B..B..B. B..B..B. B..B.BBB ".repeat(4)).v(0.60).hits(0.5, &"B..B..B. ".repeat(8));
    let mut logs = Pen::new(B);
    logs.at(4).v(0.42).hits(0.5, "L..M..H. L..M..HH L..M..H. LL.MM.HH").v(0.40).hits(0.5, &"L..M..H. ".repeat(16));
    logs.at(24).v(0.58).hits(0.25, "L..LM..MH.H.M.H. L..LM..MH.HHM.H. L..LM..MH.H.M.H. L.LLM.MMH.HHMMHH L..LM..MH.H.M.H. L..LM..MH.HHM.H. L.LLM.MMH.HHM.MM LLMMLLMMHHMMHHHH");
    logs.at(32).v(0.44).hits(0.5, &"L..M..H. L..M..HH ".repeat(8)).at(56).v(0.54).hits(0.5, &"L..M..H. L.HM.MHH ".repeat(8)).v(0.40).hits(0.5, &"L..M..H. ".repeat(8));
    let mut shells = Pen::new(B);
    shells.at(24).v(0.46).hits(0.5, "c.C..c.C ..c.C.cc c.C..c.C .ccC.cCc c.C..c.C ..c.C.cc cCcCcCcC c.c.cccc");
    shells.at(32).v(0.34).hits(0.5, &"..c...C. ..c..cC. ".repeat(8)).at(48).v(0.36).hits(0.5, "......c. ........ ....c.C. ........ ......c. ...c.... c...c.C. ccccCCCC").at(56).v(0.40).hits(0.5, &"..c..cC. .cc..cCC ".repeat(8)).at(72).v(0.28).hits(0.5, &"......C. ".repeat(8));
    // Calls across the line: long scrapes, high and low.
    let mut calls = Pen::new(B);
    calls.at(25).v(0.44).w("r:4");
    let mut scrape = |bar: usize, beat: f64, d: f64, v: f64| calls.line.push(Note { t: bar as f64 * B + beat, d, p: '=' as u32 as f64, v, fl: 0 });
    for (bar, beat, v) in [(3, 2.0, 0.34), (7, 2.0, 0.4), (25, 2.0, 0.5), (27, 2.0, 0.55), (29, 2.0, 0.6), (31, 0.0, 0.6), (31, 2.0, 0.7), (49, 1.0, 0.36), (51, 1.0, 0.42), (53, 1.0, 0.46), (55, 0.0, 0.5), (55, 2.0, 0.6), (63, 2.0, 0.55), (71, 2.0, 0.6), (75, 2.0, 0.4)] {
        scrape(bar, beat, 1.8, v);
    }
    let mut shaker = Pen::new(B);
    shaker.v(0.42).hits(0.25, &"xoooxoooxoooxooo ".repeat(24)).at(28).hits(0.25, &"xoxoxoxoxoxoxoxo ".repeat(4)).at(32).hits(0.25, &"xooxooxoxooxooxo ".repeat(16)).at(56).v(0.52).hits(0.25, &"xooxooxoxooxooxo ".repeat(16)).hits(0.25, &"xoooxoooxoooxooo ".repeat(8));

    let parts = vec![
        part("bass", Bass, bass, -20.5),
        part("grind", Viols(2, 1.0), grind, -21.0).pan(0.1).send(0.35),
        part("viol low", Viols(3, 1.25), low, -19.0).pan(-0.2),
        part("viol top", Viols(4, 1.9), top, -18.5).pan(-0.2),
        part("viol alto", Viols(2, 1.5), alto, -25.0).pan(0.35),
        part("viol tenor", Viols(2, 1.3), tenor, -25.0).pan(-0.4),
        part("flute", Flute, flute, -21.5),
        part("kantele", Kantele, wires, -24.5),
        part("lute", Lute, lute, -23.0),
        part("choir", Choir(&[(24.0, 0.0), (40.0, 0.8), (47.0, 1.8), (49.0, 0.1), (55.0, 0.8), (56.0, 1.95), (71.0, 1.9), (74.0, 0.8)]), choir, -22.5),
        part("glass", Glass, glass.done(), -31.0),
        part("husk", Husk, husk, -25.5),
        part("frame", Drums, frame.done(), -20.5).pan(-0.1),
        part("big", Drums, big.done(), -18.5),
        part("logs", Drums, logs.done(), -22.5),
        part("shells", Drums, shells.done(), -28.0),
        part("calls", Drums, calls.done(), -27.0).send(0.6),
        part("shaker", Drums, shaker.done(), -34.0),
    ];
    Piece {
        key: "mus_war",
        title: "The Mandible and the Drum",
        mood: "war",
        tonic: "D minor",
        bpm: 144.0,
        looped: true,
        bar: B,
        bars: 80,
        tempo: Tempo::new(B, 80, &[(0.0, 144.0)], 8.0, 0.0),
        harmony,
        open: &[],
        space: &PIT,
        parts,
        level: -17.0,
    }
}

/// The end of the melody, home at last and in the major.
pub fn victory() -> Piece {
    const B: f64 = 6.0;
    let harmony = chords(B, 0, "D5 | Gsus4:2 G:4 | Em7:3 Asus4:2 A:1 | D | D");
    let tune = "(D4:2 (G4:1 >A4:3 | (C5:2 (B4:1 >D5:3 | (E5:2 (G5:1 >A5:2.7 r:.3 | A5:8";
    let plain = tune.replace('(', "");
    let vv = Voiced::new(&harmony, B, 4, 50.0, 69.0);
    let mut flute = Pen::new(B);
    flute.at(1).v(0.72).w("(G5:2 (F#5:1 G5:3 | (B5:3 (D6:2 C#6:1 | D6:8");
    let mut top = Pen::new(B);
    top.v(0.80).w(tune);
    let mut wires = Pen::new(B);
    wires.v(0.56).up(12.0).w(&plain.replace("A5:8", "r:.12 D5:.12 F#5:.12 A5:7"));
    let mut lute = Pen::new(B);
    lute.v(0.72).w(&plain.replace("A5:8", "D3+A3+D4+F#4+A4:8"));
    let mut frame = Pen::new(B);
    frame.v(0.66).hits(0.5, "!D..kt.D.k.tk !D.k.t.D.tkS. !D.kkt.S.S!SSS !D...........");
    let mut big = Pen::new(B);
    big.v(0.78).hits(1.0, "!B..B.. !B..B.B !B..BBB !B.....");
    let mut shaker = Pen::new(B);
    shaker.v(0.5).hits(0.5, "x.o.o.x.o.oo x.ooo.x.o.oo xooooxooxxxx x...........");
    let harp = vv.arp(0, 3, "b01232123210", 0.5, 38.0, 0.56);
    let harp = join(vec![harp, Pen::new(B).at(3).v(0.62).w("D2:.25 A2:.25 D3:.25 F#3:.25 A3:.25 D4:.25 F#4:.25 A4:.25 D5:6").done()]);
    let parts = vec![
        part("viol top", Viols(4, 1.9), top.done(), -19.0).pan(-0.2),
        part("flute", Flute, flute.done(), -22.0),
        part("kantele", Kantele, wires.done(), -25.0),
        part("lute", Lute, lute.done(), -21.5),
        part("harp", Harp, harp, -24.0),
        part("viol mid", Viols(3, 1.4), vv.inner(0, 5, 1, 0.7, 3.0), -24.0).pan(0.3),
        part("viol tenor", Viols(3, 1.25), vv.inner(0, 5, 0, 0.7, 3.0), -24.0).pan(-0.3),
        part("viol low", Viols(2, 1.0), vv.floor(0, 5, 38.0, 0.7), -23.5),
        part("bass", Bass, vv.floor(0, 4, 38.0, 0.7), -23.0),
        part("choir", Choir(&[(0.0, 0.8), (3.0, 1.95)]), swell(vv.hold(0, 5, 0.75, 3.0), B, &[(0.0, 0.7), (3.0, 1.1)]), -22.0),
        part("frame", Drums, frame.done(), -22.5),
        part("big", Drums, big.done(), -19.5),
        part("shaker", Drums, shaker.done(), -34.0),
    ];
    sting("victory", harmony, Tempo::new(B, 5, &[(0.0, 158.0), (2.0, 158.0), (2.9, 136.0), (4.0, 150.0)], 8.0, 0.0), 4, parts)
}
/// The cell upside down, and no answer.
pub fn defeat() -> Piece {
    const B: f64 = 6.0;
    let harmony = chords(B, 0, "Dm | Bb | Gm:3 A5:3 | D5 | D5");
    let vv = Voiced::new(&harmony, B, 3, 50.0, 65.0);
    let mut solo = Pen::new(B);
    solo.v(0.66).w("(A4:2 (E4:1 D4:3 | (Bb3:2 (C4:1 D4:3 | (G4:2 (D4:1 A3:2.6 r:.4 |").v(0.5).w("D4:6");
    let mut heart = Pen::new(B);
    heart.v(0.52).hits(1.0, "D,D.... D,D.... D,D....").v(0.34).hits(1.0, "D,D....");
    let mut big = Pen::new(B);
    big.v(0.5).hits(1.0, "B..... B..... B..... B.....");
    let mut glass = Pen::new(B);
    glass.v(0.5).w("A5:6 | F5:6 | D6:3 E6:3 | A5:5");
    let mut harp = Pen::new(B);
    harp.v(0.46).w("D3:1 A3:1 r:4 | Bb2:1 F3:1 r:4 | G2:1 D3:1 r:1 A2:1 E3:1 r:1 | <D2:1 <A2:1 <D3:4");
    let parts = vec![
        part("viol solo", Viols(2, 1.5), solo.done(), -19.0).pan(-0.1).send(0.75),
        part("viol mid", Viols(2, 1.4), swell(vv.inner(0, 4, 1, 0.55, 6.0), B, &[(0.0, 0.8), (2.0, 1.1), (4.0, 0.6)]), -26.0).pan(0.3),
        part("viol low", Viols(2, 1.0), swell(vv.floor(0, 4, 38.0, 0.55), B, &[(0.0, 0.8), (2.0, 1.1), (4.0, 0.5)]), -24.0),
        part("choir", Choir(&[(0.0, 0.1), (2.0, 0.7), (3.0, 0.0)]), swell(vv.hold(0, 4, 0.6, 6.0), B, &[(0.0, 0.8), (2.0, 1.1), (4.0, 0.6)]), -23.5),
        part("heart", Drums, heart.done(), -26.0),
        part("big", Drums, big.done(), -27.0),
        part("glass", Glass, glass.done(), -31.0),
        part("harp", Harp, harp.done(), -26.0),
    ];
    sting("defeat", harmony, Tempo::new(B, 5, &[(0.0, 132.0), (1.0, 138.0), (2.0, 128.0), (3.0, 96.0), (4.0, 90.0)], 8.0, 0.0), 4, parts)
}
fn sting(key: &'static str, harmony: Vec<Chord>, tempo: Tempo, bars: usize, parts: Vec<crate::music::Part>) -> Piece {
    Piece { key, title: "", mood: "", tonic: "D", bpm: 0.0, looped: false, bar: 6.0, bars, tempo, harmony, open: &[50.0, 57.0, 62.0], space: &HOLLOW, parts, level: -16.0 }
}
