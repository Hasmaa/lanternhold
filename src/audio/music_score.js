// The score of LANTERNHOLD: themes, harmony, forms and the arranger. Pure data and pure functions, no audio.
// music.js plays what this file writes.
//
// The whole score grows out of one motif of six notes, the lantern being lit:
//     so, do re mi | la so        a rise that opens, then the glow: la leaning back onto so
// It heads the Keeper's theme (tune K). The Hollow King was the first Keeper, so his motif is the same six notes
// walked backwards, the light going out:
//     so la | mi re do so,        it always ends on the open fifth and never comes home
// Slowed to half speed the King's motif fits under the Keeper's theme note for note, over the same chords. Each
// island hears it as a shadow when the keep is in danger; in the finale the two are sung together at last, and
// his line changes its last two notes so that it ends at home.
//
// Every island has its own metre, tune (T), bridge (B) and band, and plays the Keeper's theme (K) in its own
// accent. Every season has its own key, mode, tempo and singers. A song is four variants, each a small form of
// 28 to 36 bars: vamp, tune, bridge, theme, chorale, with a different singer and treatment each time.
//
// Notation. A tune is bars split by |, notes are degree, octave marks (' up, , down) and length in sixteenths:
// "5,6 12 24 34" is a low 5 for six, 1 for two, 2 for four, 3 for four; "-4" is a rest. Chords are bars of
// degree, quality (s suspended, m and M a borrowed third) and bass degree: "4 1/3" is IV, then I over its third.
'use strict';

(function () {
  const G = globalThis;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mod12 = (m) => ((m % 12) + 12) % 12;
  // Seeded PRNG (mulberry32): floats in [0, 1).
  function rng(seed) {
    let a = seed >>> 0 || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- metres and modes ----------
  // spb: sixteenths to a bar; beat: sixteenths to a beat; split: where two or three chords in a bar begin.
  const METRES = {
    '4/4': { id: '4/4', spb: 16, beat: 4, split: { 1: [0], 2: [0, 8], 3: [0, 8, 12] } },
    '6/8': { id: '6/8', spb: 12, beat: 6, split: { 1: [0], 2: [0, 6], 3: [0, 6, 10] } },
    '3/4': { id: '3/4', spb: 12, beat: 4, split: { 1: [0], 2: [0, 8], 3: [0, 4, 8] } },
    '5/4': { id: '5/4', spb: 20, beat: 4, split: { 1: [0], 2: [0, 12], 3: [0, 12, 16] } },
  };
  const MODES = {
    major: [0, 2, 4, 5, 7, 9, 11],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    lydian: [0, 2, 4, 6, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10],
    mixo: [0, 2, 4, 5, 7, 9, 10],
  };

  // ---------- the tunes ----------
  const TUNES = {
    // The Keeper's theme in four accents.
    K44: "5,6 12 24 34 | 68 58 | 46 32 24 14 | 212 -4 | 5,6 12 24 34 | 1'6 72 64 54 | 46 32 24 7,4 | 112 -4",
    K68: "5,4 12 24 32 | 66 56 | 44 32 24 12 | 210 -2 | 5,4 12 24 32 | 1'4 72 64 52 | 44 32 24 7,2 | 110 -2",
    K54: "5,6 12 24 38 | 612 58 | 46 32 24 18 | 216 -4 | 5,6 12 24 38 | 1'8 74 64 54 | 46 32 24 7,8 | 116 -4",
    K34: "5,6 12 24 | 312 | 68 54 | 58 -4 | 46 32 24 | 18 34 | 212 | 28 -4 | 5,6 12 24 | 38 54 | 1'8 74 | 68 54 | 46 32 24 | 7,8 24 | 112 | 18 -4",
    // Its bridge: the road at dusk. A falling sequence that turns and climbs back.
    B44: "3'6 2'2 1'8 | 2'6 1'2 78 | 1'6 72 64 54 | 512 -4 | 66 52 48 | 56 42 38 | 44 54 64 74 | 2'12 -4",
    // The King's lament: his motif, the motif a step lower, a climb, and no rest at the end of it.
    L44: '58 68 | 34 24 12 5,6 | 48 58 | 24 14 7,2 4,6 | 36 42 58 | 66 52 34 24 | 36 22 14 7,4 | 112 -4',
    L68: '56 66 | 32 24 12 5,4 | 46 56 | 22 14 7,2 4,4 | 34 42 56 | 64 52 34 22 | 34 22 14 7,2 | 110 -2',
    L54: '512 68 | 38 24 12 5,6 | 412 58 | 28 14 7,2 4,6 | 38 44 58 | 68 54 34 24 | 38 24 14 7,4 | 116 -4',
    L34: '512 | 612 | 38 24 | 14 5,8 | 412 | 512 | 28 14 | 7,4 4,8 | 38 44 | 512 | 68 54 | 38 24 | 38 24 | 18 7,4 | 112 | 18 -4',
    // Hearthrock: a fireside song for guitar.
    H44: "14 32 52 64 54 | 36 22 18 | 24 42 62 54 44 | 312 -4 | 14 32 52 1'4 64 | 56 32 28 | 46 62 54 7,4 | 112 -4",
    // Saltmarsh: a boat song that rocks, and a bridge on longer swells.
    S68: "54 62 54 32 | 44 32 26 | 34 42 54 1'2 | 69 -3 | 54 62 54 32 | 44 22 36 | 24 32 44 7,2 | 110 -2",
    SB68: '610 52 | 46 64 52 | 510 42 | 36 -6 | 410 32 | 26 44 32 | 26 66 | 510 -2',
    // Cinderpeak: a potter's dance in five, and a broad bridge.
    E54: "14 32 42 54 38 | 44 32 12 24 18 | 14 32 42 54 78 | 64 52 42 512 | 1'6 72 54 68 | 56 42 34 18 | 44 32 12 24 7,8 | 116 -4",
    EB54: "312 48 | 516 -4 | 612 58 | 416 -4 | 512 1'8 | 712 68 | 56 42 34 48 | 216 -4",
    // Thornwood: a slow waltz among the hedges.
    W34: "14 54 44 | 38 24 | 34 54 64 | 512 | 44 64 54 | 38 14 | 24 34 7,4 | 28 -4 | 14 54 44 | 38 54 | 64 1'4 74 | 68 54 | 46 52 34 | 28 7,4 | 112 | 18 -4",
    WB34: "58 64 | 54 44 34 | 48 54 | 412 | 38 44 | 34 24 14 | 28 34 | 28 -4 | 1'8 2'4 | 1'4 74 64 | 78 1'4 | 74 64 54 | 68 54 | 44 34 44 | 512 | 58 -4",
    // The Hollow Throne: what the hall remembers.
    LB44: '312 24 | 18 7,8 | 6,12 14 | 7,12 -4 | 112 34 | 58 48 | 36 42 24 14 | 212 -4',
    // The bosses.
    GW44: '14 14 52 42 34 | 48 28 | 14 14 52 62 74 | 512 -4 | 64 62 52 44 64 | 54 32 42 58 | 44 34 24 7,4 | 112 -4',
    GT68: '16 36 | 24 12 7,6 | 16 56 | 410 -2 | 66 54 42 | 34 42 56 | 44 32 26 | 110 -2',
    GK54: '16 22 34 18 | 46 32 14 28 | 16 22 34 58 | 416 -4 | 66 52 44 68 | 56 42 34 58 | 46 32 24 7,8 | 116 -4',
    GB34: "14 24 34 | 68 54 | 44 34 24 | 38 14 | 14 24 34 | 78 64 | 54 44 34 | 28 -4 | 34 44 54 | 1'8 74 | 64 54 44 | 58 34 | 44 34 24 | 14 7,4 24 | 112 | 18 -4",
  };

  // ---------- the harmony, per tune and mode ----------
  const HARM = {
    K: {
      // for 4/4, 6/8 and 5/4 alike
      major: '1 | 4 1/3 | 2 | 5s 5 | 1 | 6 4 | 2 5 | 1',
      mixo: '1 | 4 1/3 | 2 | 5s 5 | 1 | 6 4 | 4 7 | 1',
      lydian: '1 | 2/1 1/3 | 2 | 5s 5 | 1 | 6 2/4 | 2 5 | 1',
      dorian: '1 | 4 1/3 | 2 | 5s 5 | 1 | 1/7 4/6 | 7 | 1',
      minor: '1 | 4 1/3 | 7/2 | 5s 5M | 1 | 6 4 | 4 7 | 1',
    },
    K34: {
      major: '1 | 1 | 4 | 1/3 | 2 | 6 | 5s | 5 | 1 | 1/3 | 6 | 4 | 2 | 5 | 1 | 1',
      dorian: '1 | 1 | 4 | 1/3 | 2 | 4/6 | 5s | 5 | 1 | 1/3 | 1/7 | 4/6 | 2 | 7 | 1 | 1',
      minor: '1 | 1 | 4 | 1/3 | 7/2 | 1 | 5s | 5M | 1 | 1/3 | 6 | 4 | 4 | 7 | 1 | 1',
    },
    B: {
      major: '6 | 5/7 | 1 4 | 1/3 | 2 | 1/3 | 4 2 | 5s 5',
      mixo: '6 | 5/7 | 1 4 | 1/3 | 2 | 1/3 | 4 2 | 5s 5',
      lydian: '6 | 5/7 | 1 6 | 1/3 | 2 | 1/3 | 2 2/4 | 5',
      dorian: '1 | 7 | 1 4 | 3 | 2 | 3 | 4 4/6 | 5s 5',
      minor: '6 | 7 | 1 6 | 3 | 4 | 1/3 | 4 6 | 5s 5M',
    },
    L: {
      major: '1 4/1 | 6 1 | 4 5 | 5/7 | 6 3 | 4 1/3 | 1/5 5s 5 | 1',
      dorian: '1 4/1 | 1 | 4 5 | 7 | 1/3 3 | 4 3 | 1/5 5s 5 | 1',
      minor: '1 4/1 | 1/3 1 | 4 5 | 7 | 6 3 | 4 6 | 1/5 5s 5 | 1',
    },
    L34: {
      dorian: '1 | 4/1 | 1/3 | 1 | 4 | 5 | 7/2 | 7 | 3 | 5 | 4 | 3 | 1/5 | 5s 5 | 1 | 1',
      minor: '1 | 4/1 | 1/3 | 1 | 4 | 5 | 7/2 | 7 | 6 | 3 | 4 | 6 | 1/5 | 5s 5 | 1 | 1',
    },
    H: {
      major: '1 | 6 | 2 5 | 1 | 1 4 | 1/3 2 | 4 5 | 1',
      mixo: '1 | 6 | 2 5 | 1 | 1 4 | 1/3 2 | 4 5 | 1',
      lydian: '1 | 6 | 2 5 | 1/3 | 1 6 | 1/3 2 | 2/4 5/7 | 1',
      dorian: '1 | 1/7 | 7 5 | 3 | 1 4 | 3 7 | 4 5 | 1',
      minor: '1 | 6 | 7 5 | 6 | 1 4 | 3 7 | 4 5 | 1',
    },
    S: {
      major: '1 | 4 5 | 6 1/3 | 4 | 1 | 2 6 | 5/7 4 | 1',
      mixo: '1 | 4 7 | 6 1/3 | 4 | 1 | 2 1/3 | 7 4 | 1',
      dorian: '1 | 4 7 | 1/3 3 | 4 | 1 | 2 3 | 7 4/6 | 1',
      minor: '1 | 4 7 | 6 3 | 4 | 1 | 4 6 | 7/2 4 | 1',
    },
    SB: {
      major: '4 | 2 | 1/3 | 6 | 4 | 2 | 2 4 | 5s 5',
      mixo: '4 | 2 | 1/3 | 6 | 4 | 2 | 2 4 | 5s 5',
      dorian: '4 | 2 | 3 | 1/3 | 4 | 2 | 7 4 | 5s 5',
      minor: '6 | 4 | 3 | 1/3 | 4 | 7 | 7 6 | 5s 5',
    },
    E: {
      mixo: '1 | 4 | 1 7 | 4 1/3 | 1 4 | 1/3 6 | 4 7 | 1',
      dorian: '1 | 4 | 1 7 | 4 5 | 1 4 | 1/3 4/6 | 2 7 | 1',
      minor: '1 | 4 | 1 3 | 4 5 | 1 4 | 1/3 6 | 4 7 | 1',
    },
    EB: {
      mixo: '1/3 4 | 1 | 4 1/3 | 7 | 1 4 | 7 4/6 | 1/3 4 | 5s 5',
      dorian: '3 4 | 1 | 4 3 | 7 | 1 4 | 7 4/6 | 3 4 | 5s 5',
      minor: '6 7 | 3 | 4 1/3 | 7/2 | 1 6 | 3 4 | 1/3 4 | 5s 5M',
    },
    W: {
      major: '1 | 1/3 | 6 | 3 | 4 | 6 | 2 | 5 | 1 | 1/3 | 4 | 2 | 4 | 5 | 1 | 1',
      dorian: '1 | 3 | 1/3 | 5 | 4 | 3 | 7 | 5 | 1 | 1/3 | 4 | 4/6 | 2 | 7 | 1 | 1',
      minor: '1 | 1/3 | 6 | 3 | 4 | 6 | 7 | 5M | 1 | 1/3 | 4 | 6 | 4 | 7 | 1 | 1',
    },
    WB: {
      major: '1 | 1/3 | 2 | 4 | 6 | 1/3 | 2 | 5 | 6 | 4 | 5/7 | 5 | 4 | 2 | 5s | 5',
      dorian: '1 | 3 | 7 | 4 | 3 | 1/3 | 2 | 7 | 1 | 4 | 7 | 5 | 4 | 2 | 5s | 5',
      minor: '1 | 3 | 7/2 | 4 | 6 | 1/3 | 5 | 5 | 6 | 4 | 3 | 7 | 4 | 4/6 | 5s | 5M',
    },
    LB: { dorian: '3 | 4 7 | 4/6 | 7 | 1 | 3 7 | 1 7 | 5s 5', minor: '6 | 4 7 | 4 | 7 | 1 | 3 7 | 6 7 | 5s 5M' },
    GW: { dorian: '1 | 4 7 | 1 3 | 5 | 4 | 3 1 | 4 7 | 1' },
    GT: { minor: '1 | 7 | 1 1/3 | 4 | 6 3 | 6 1/3 | 4 7 | 1' },
    GK: { dorian: '1 | 4 7 | 1 3 | 4 | 4 4/6 | 3 1/3 | 2 7 | 1' },
    GB: { minor: '1 | 4 | 7/2 | 1/3 | 1 | 3 | 1/3 | 5M | 6 | 1 | 4 | 1/3 | 4 | 6 7 | 1 | 1' },
    // The chorale (a breath: its melody is written over the chords) and the vamp that opens a verse.
    C: {
      major: '6 | 4 | 1/3 | 5s | 6 | 4 | 2 | 5s 5',
      mixo: '4 | 1/3 | 2 | 7 | 4 | 6 | 2 | 7',
      lydian: '6 | 3 | 2/4 | 1/3 | 6 | 3 | 2 | 5',
      dorian: '3 | 7/2 | 4/6 | 1 | 3 | 7 | 2 | 5',
      minor: '6 | 3 | 4 | 1/3 | 6 | 7/2 | 4 | 5s 5M',
    },
    I: {
      major: '1 | 4/1 | 1/3 | 5s',
      mixo: '1 | 7 | 4 | 5s',
      lydian: '1 | 2/1 | 1/3 | 5',
      dorian: '1 | 4/1 | 3 | 7',
      minor: '1 | 6 | 4 | 7',
    },
  };

  // ---------- the small motifs ----------
  // [degree, length in sixteenths], the cast's calling cards: each a turn of the lantern motif in its own gait.
  // inst: who plays it in a story scene.
  const MOTIFS = {
    lantern: { t: '5,3 11 22 32 64 54', inst: 'f' },
    king: { t: '54 64 32 22 12 5,6', inst: 'v', mode: 'minor' },
    wren: { t: '52 -2 52 62 32 58', inst: 'u' }, // dry and watchful: she says it twice
    bram: { t: '12 32 54 62 52 38', inst: 'g' }, // a cheerful amble
    isolde: { t: '52 72 62 42 58', inst: 'k' }, // even, exact, a little cold
    cinder: { t: "11 21 32 52 1'4 62 58", inst: 'm' }, // runs ahead of herself
    tamsin: { t: '53 61 54 33 41 28', inst: 'l' }, // talking to the weather
    moss: { t: '16 22 34 5,8', inst: 'r' }, // slow and kind
    lumen: { t: '5,2 12 22 32 64 58', inst: 'l' }, // the lantern motif itself, light on its feet
  };

  const parsed = new Map();
  // "5,6 12" -> { bars, notes: [{ s, d, len }], steps }. d counts scale steps from the tonic (0), 7 to an octave.
  function parseTune(str) {
    let p = parsed.get(str);
    if (p) return p;
    const notes = [],
      sums = [];
    let s = 0;
    for (const bar of str.split('|')) {
      const s0 = s;
      for (const tok of bar.trim().split(/\s+/)) {
        if (!tok) continue;
        const m = /^([1-7-])([',]*)(\d+)$/.exec(tok);
        if (!m) throw new Error('bad note ' + tok);
        const len = +m[3];
        if (m[1] !== '-')
          notes.push({ s, d: +m[1] - 1 + 7 * [...m[2]].reduce((a, c) => a + (c === "'" ? 1 : -1), 0), len });
        s += len;
      }
      sums.push(s - s0);
    }
    p = { notes, sums, steps: s };
    parsed.set(str, p);
    return p;
  }

  // ---------- the band ----------
  // Where each instrument sounds well (midi), and the middle of its voice.
  const VOICE = {
    f: { bank: 'felt', lo: 50, hi: 81, c: 67 },
    g: { bank: 'guitar', lo: 47, hi: 77, c: 63 },
    k: { bank: 'kalimba', lo: 58, hi: 84, c: 73 },
    m: { bank: 'mallet', lo: 48, hi: 79, c: 64 },
    u: { bank: 'lute', lo: 50, hi: 79, c: 66 },
    l: { bank: 'flute', lo: 60, hi: 83, c: 72 },
    r: { bank: 'reed', lo: 50, hi: 76, c: 63 },
    c: { bank: 'squeeze', lo: 53, hi: 79, c: 67 },
    v: { bank: 'viol', lo: 45, hi: 74, c: 60 },
  };
  // Plucked accompaniments: the range of the three upper voices, and the lowest note the thumb takes.
  const PLUCK = {
    guitar: { lo: 52, hi: 68, c: 60, bass: 40 },
    lute: { lo: 55, hi: 71, c: 63, bass: 43 },
    mallet: { lo: 53, hi: 69, c: 61, bass: 45 },
    kalimba: { lo: 62, hi: 78, c: 69, bass: 55 },
    felt: { lo: 52, hi: 69, c: 61, bass: 41 },
  };
  // One character to a sixteenth: 0 the bass string, b its fifth, 1 2 3 the voices above, P a pinch (bass and
  // top), c the three voices together, s a slow strum. Three bars in turn, and a thinner one for the cadence.
  const PICK = {
    hearthrock: [
      ['0.1.2.3.b.2.1.3.', '0.1.2.3.b.3.2.1.', '0.1.3.2.b.1.2.3.', '0.1.2.3.2.......'],
      ['P.1.b.2.0.3.b.1.', 'P.2.b.3.0.1.b.2.', 'P.1.b.3.0.2.b.1.', 'P.1.b.2.c.......'],
      ['0.c...c.b..c..c.', '0..c..c.b.c...c.', '0.c...c.b..c....', '0.c...c.b.......'],
      ['0.1.2.0.1.2.b.3.', '0.2.3.0.2.3.b.1.', '0.1.3.0.1.3.b.2.', '0.1.2.0.3.......'],
    ],
    saltmarsh: [
      ['0.1.2.3.2.1.', '0.2.1.3.1.2.', '0.1.3.2.3.1.', '0.1.2.c.....'],
      ['0.1.2.b.3.2.', '0.2.3.b.2.1.', '0.1.3.b.1.2.', '0.1.2.3.....'],
      ['0...c.b...c.', '0.1.c.b...c.', '0...c.b.2.c.', '0...c.......'],
      ['0.1.2.b.1.3.', '0...2.b.3.1.', '0.1.2.b.3.2.', '0.1.2.3.....'],
    ],
    cinderpeak: [
      ['0.2.3.1.2.3.b.3.2.1.', '0.3.2.1.3.2.b.1.2.3.', '0.2.1.3.2.1.b.2.3.2.', '0.2.3.1.2...3.......'],
      ['0.2.b.3.0.2.b.1.3.2.', '0.3.b.2.0.3.b.2.1.3.', '0.1.b.3.0.2.b.3.2.1.', '0.2.b.3.0...c.......'],
      ['0..2..3.b.2.0..3..2.', '0..3..1.b.3.0..2..3.', '0..1..2.b.3.0..3..1.', '0..2..3.b...c.......'],
      ['0.1.2.3.2.1.b.2.3.2.', '0.2.3.2.1.3.b.1.2.1.', '0.1.3.2.1.2.b.3.2.3.', '0.1.2.3.2...1.......'],
    ],
    thornwood: [
      ['0...2.3.1.2.', '0...3.1.2.3.', '0...1.3.2.1.', '0...2...3...'],
      ['0.2.3.1.2.3.', '0.1.3.2.3.1.', '0.3.2.1.3.2.', '0.2.3.1.....'],
      ['0...c...c.1.', '0...c.2.c...', '0...c...2.3.', '0...c.......'],
      ['0.1.2.3.b.2.', '0.2.1.3.b.1.', '0.1.3.2.b.3.', '0.1.2.3.....'],
    ],
    throne: [
      ['0.......2...3...', '0.......1...2...', '0.......3...1...', '0...............'],
      ['0...2...3...1...', '0...1...3...2...', '0...3...2...1...', '0...2...........'],
      ['0...2.......3...', '0...1.......2...', '0...3.......1...', '0...............'],
      ['0.......3...2...', '0.......2...1...', '0.......1...3...', '0...............'],
    ],
    calm44: [
      ['0...2...3.......', '0...1...3.......', '0.......2...3...', '0...............'],
      ['0...1...2...3...', '0...3...........', '0...2...1.......', 's...............'],
    ],
    calm68: [
      ['0...2.3.....', '0...1.3.....', '0...3.2.....', '0...........'],
      ['0.....2...3.', '0.....3.....', '0.....1...2.', 's...........'],
    ],
    calm54: [
      ['0...2...3...1.......', '0...3...2...1.......', '0...1...3...2.......', '0...........2.......'],
      ['0.......2...3.......', '0.......3...1.......', '0...2.......3.......', 's...................'],
    ],
    calm34: [
      ['0...2...3...', '0...3.......', '0...1...2...', '0...........'],
      ['0.......2...', '0...2...1...', '0.......3...', 's...........'],
    ],
    warden: [['0.1.2...b.1.2...', '0.2.3...b.2.1...', '0.1.3...b.1.2.3.', '0.1.2...3.......']],
    tide: [['0.1.2.3.2.1.', '0.1.3.2.1.2.', '0.2.3.b.3.2.', '0.1.2.3.....']],
    kiln: [['0..2..3.0.2.b..3..2.', '0..3..2.0.1.b..2..3.', '0..2..1.0.3.b..1..2.', '0..2..3.0...c.......']],
    briar: [['0.1.3...2...', '0...2.3.1...', '0.3.1...2...', '0...2.......']],
  };
  // Bass: r the chord's bass note, f its fifth, o the octave, t the third, a a step toward the next chord, n the
  // next bass note early.
  const BASS = {
    '4/4': {
      calm: ['r.........f.....', 'r...............', 'r.......f.......', 'r...............'],
      groove: [
        ['r.....f.r.....a.', 'r.......f...a...', 'r.....f.r.....a.', 'r.......f.......'],
        ['r.......f.....a.', 'r.......f...a...', 'r.......f.....f.', 'r.......f...a...'],
        ['r.....f.f.....n.', 'r.....f.f.....a.', 'r.....f.f.....n.', 'r.....f.f.......'],
        ['r.....r...f...a.', 'r.....r.....f...', 'r.....f...r...a.', 'r.....r.........'],
      ],
      walk: ['r...f...o...a...', 'r...t...f...a...', 'r...f...t...a...', 'r...o...f...a...'],
    },
    '6/8': {
      calm: ['r...........', 'r.....f.....', 'r...........', 'r...........'],
      groove: [
        ['r.....f.....', 'r.....f...a.', 'r.....f.....', 'r...........'],
        ['r...r.f...a.', 'r.....f.....', 'r...r.f...a.', 'r.....f.....'],
      ],
      walk: ['r...f.o...a.', 'r...t.f...a.', 'r...f.t...a.', 'r.....f...a.'],
    },
    '3/4': {
      calm: ['r...........', 'r...........', 'r.......f...', 'r...........'],
      groove: [
        ['r.......f...', 'r.......a...', 'r...........', 'r...........'],
        ['r.....f.f...', 'r.......a...', 'r.....f.....', 'r...........'],
      ],
      walk: ['r...f...a...', 'r...t...a...', 'r...o...f...', 'r...f...a...'],
    },
    '5/4': {
      calm: ['r...........f.......', 'r...................', 'r...........f.......', 'r...................'],
      groove: [
        ['r.....r.....f.......', 'r.....f.....r...a...', 'r.....r.....f.......', 'r...........f.......'],
        ['r.......f...r.....a.', 'r.......f...r.......', 'r.......f...r.....a.', 'r...........r.......'],
      ],
      walk: ['r...f...o...f...a...', 'r...t...f...r...a...', 'r...f...t...f...a...', 'r...o...f...r...a...'],
    },
  };
  // Brushes: s a sweep, t a tap, g a ghost tap. hot: extra ghosts once the tension stem is in.
  const BRUSH = {
    '4/4': {
      set: [
        ['s.......s...t...', 's.......s...t.g.'],
        ['s...t..gs...t.g.', 's...t...s..gt...'],
        ['s..g..t.s.g...t.', 's..g..t.s...t...'],
        ['s.....t.s...t.g.', 's.....t.s..gt...'],
      ],
      thin: 's.......s.......',
      fill: '........s.gtg.tg',
      hot: '..g...g...g...g.',
    },
    '6/8': {
      set: [
        ['s.....t.....', 's.....t...g.'],
        ['s...g.t...g.', 's...g.t.....'],
        ['s...g.t.g...', 's.....t...g.'],
        ['s.....t...g.', 's...g.t.....'],
      ],
      thin: 's...........',
      fill: 's.....g.t.g.',
      hot: '..g.....g...',
    },
    '3/4': {
      set: [
        ['s...........', 's.......t...'],
        ['s...t...t...', 's...t...g...'],
        ['s...t...t.g.', 's...t...t...'],
        ['s.......t...', 's...g...t...'],
      ],
      thin: 's...........',
      fill: 's...g.t.g...',
      hot: '..g...g...g.',
    },
    '5/4': {
      set: [
        ['s.......t...s...t...', 's.......t...s.......'],
        ['s...t..gs...t...g...', 's...t...s...t.......'],
        ['s..g..t.s...t.g.t...', 's..g..t.s...t.......'],
        ['s.......t...s...g...', 's.......t...s...t...'],
      ],
      thin: 's...........s.......',
      fill: 's.......t...s.g.t.g.',
      hot: '..g...g...g...g...g.',
    },
  };
  // Clay pots, soft, under Cinderpeak's groove; the frame drum of the drums stem; the muted ostinato (r root,
  // f fifth, o octave, t third). Capitals are the stronger strokes.
  const CLAY = { '5/4': ['L.....h.....L...h...', 'L.....h...h.L.......'] };
  const DRUM = {
    '4/4': ['L..l..H.L...h...', 'L..l..H...l.H.h.', 'L..l..H.L...h.l.', 'L..l..H...h.h.H.'],
    '6/8': ['L...h.H...l.', 'L.....H.h...', 'L...h.H...l.', 'L.l...H.h.h.'],
    '3/4': ['L...h...H...', 'L...h.l.H...', 'L...h...H...', 'L.l.h...H.h.'],
    '5/4': ['L.....l.h...H...h...', 'L.....l.h...H...l...', 'L.....l.h...H...h...', 'L.....l.h...H.h.h...'],
  };
  const OST = {
    '4/4': ['r.r.f.r.o.r.f.r.', 'r.f.r.o.r.f.t.f.', 'r..f..r.o..f..r.', 'r.r.f.r.r.f.o.f.'],
    '6/8': ['r.f.o.r.f.o.', 'r.f.r.o.f.r.', 'r...f.o...f.', 'r.r.f.r.r.o.'],
    '3/4': ['r.f.r.o.r.f.', 'r.r.f.r.o.f.', 'r...f.r.f...', 'r.f.o.f.r.f.'],
    '5/4': ['r.r.f.r.f.r.o.r.f.r.', 'r.f.r.o.f.r.r.f.o.f.', 'r..f..r.f.r.o..f..r.', 'r.r.f.r.o.f.r.r.f.r.'],
  };

  // The four variants of a song. 'I' is a vamp: the lead rests and the band breathes. [section, singer (index into the season's three), treatment].
  const FORMS = [
    [['I'], ['T', 0, 'plain'], ['B', 1, 'plain'], ['I'], ['K', 0, 'plain'], ['T', 2, 'ornament']],
    [['C', 2, 'choral'], ['K', 1, 'echo'], ['I'], ['T', 1, 'ornament'], ['B', 0, 'duet']],
    [['I'], ['K', 2, 'sparse'], ['T', 0, 'duet'], ['I'], ['B', 2, 'plain'], ['K', 1, 'ornament']],
    [['C', 0, 'choral'], ['T', 2, 'echo'], ['I'], ['B', 1, 'ornament'], ['K', 0, 'duet']],
  ];
  const FORMS_TITLE = [
    [['I'], ['K', 0, 'plain'], ['B', 1, 'plain'], ['K', 2, 'ornament'], ['C', 1, 'choral']],
    [['I'], ['T', 2, 'plain'], ['K', 1, 'echo'], ['B', 0, 'duet'], ['K', 0, 'duet']],
  ];
  const FORMS_STORY = [
    [['I'], ['K', 0, 'sparse'], ['C', 1, 'choral'], ['L', 2, 'plain']],
    [['C', 0, 'choral'], ['K', 1, 'sparse'], ['I'], ['B', 0, 'sparse']],
  ];
  const FORMS_BOSS = [
    [['I'], ['T', 0, 'plain'], ['L', 1, 'plain'], ['T', 2, 'duet']],
    [['L', 1, 'plain'], ['T', 0, 'ornament'], ['I'], ['K', 2, 'echo']],
  ];
  const FORMS_KING = [
    [
      ['T', 0, 'plain'],
      ['B', 1, 'plain'],
      ['K', 2, 'join'],
    ],
    [['I'], ['T', 0, 'duet'], ['K', 1, 'join'], ['B', 0, 'duet']],
  ];
  const FORMS_FINALE = [
    [
      ['K', 0, 'join'],
      ['B', 1, 'duet'],
      ['L', 2, 'plain'],
      ['K', 1, 'join'],
      ['C', 0, 'choral'],
    ],
  ];

  const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
  // keys: [tonic midi, mode, beats a minute, swing, name] for winter, spring, summer, autumn. leads: three singers
  // a season. cnt: who may sing the second line. pick/calm: the plucked parts. pad: what holds the chords.
  // sting: who speaks for the stingers. guest: whose motif answers in the quiet.
  const ISLANDS = {
    hearthrock: {
      metre: '4/4',
      tunes: { T: 'H44', K: 'K44', B: 'B44', L: 'L44' },
      harm: { T: 'H', K: 'K', B: 'B', L: 'L' },
      keys: [
        [62, 'dorian', 72, 0, 'Lanterns in the Snow'],
        [67, 'major', 88, 0.1, 'Meadow Thaw'],
        [60, 'lydian', 96, 0.04, 'Long Light'],
        [69, 'minor', 80, 0.06, 'Ember Leaves'],
      ],
      leads: ['flk', 'lgk', 'glf', 'gvf'],
      cnt: ['v', 'v', 'r', 'r'],
      pluck: 'guitar',
      calm: ['felt', 'guitar', 'guitar', 'felt'],
      pad: 'bow',
      sting: 'k',
      guest: 'bram',
      seed: 1201,
    },
    saltmarsh: {
      metre: '6/8',
      tunes: { T: 'S68', K: 'K68', B: 'SB68', L: 'L68' },
      harm: { T: 'S', K: 'K', B: 'SB', L: 'L' },
      keys: [
        [64, 'dorian', 46, 0, 'Ice on the Reeds'],
        [62, 'major', 54, 0, 'The Tide Comes In'],
        [67, 'mixo', 56, 0, 'Nets and Swallows'],
        [59, 'minor', 50, 0, 'Low Water'],
      ],
      leads: ['cfl', 'clu', 'ucl', 'vcu'],
      cnt: ['v', 'v', 'v', 'l'],
      pluck: 'lute',
      calm: ['felt', 'lute', 'lute', 'felt'],
      pad: 'harm',
      sting: 'u',
      guest: 'tamsin',
      seed: 1709,
    },
    cinderpeak: {
      metre: '5/4',
      tunes: { T: 'E54', K: 'K54', B: 'EB54', L: 'L54' },
      harm: { T: 'E', K: 'K', B: 'EB', L: 'L' },
      keys: [
        [60, 'minor', 84, 0, 'Coals Under Ash'],
        [67, 'dorian', 88, 0, 'The Kiln Wakes'],
        [65, 'mixo', 92, 0, 'Glass Weather'],
        [62, 'minor', 84, 0, 'Slow Embers'],
      ],
      leads: ['rgm', 'lmg', 'grl', 'rgv'],
      cnt: ['v', 'r', 'v', 'l'],
      pluck: 'mallet',
      calm: ['mallet', 'mallet', 'mallet', 'mallet'],
      pad: 'bow',
      clay: true,
      sting: 'm',
      guest: 'cinder',
      seed: 2411,
    },
    thornwood: {
      metre: '3/4',
      tunes: { T: 'W34', K: 'K34', B: 'WB34', L: 'L34' },
      harm: { T: 'W', K: 'K34', B: 'WB', L: 'L34' },
      keys: [
        [66, 'minor', 84, 0, 'The Sleeping Hedge'],
        [64, 'dorian', 92, 0, 'Sap'],
        [57, 'dorian', 96, 0, 'Green Dark'],
        [59, 'minor', 88, 0, 'Acorns'],
      ],
      leads: ['rfk', 'klr', 'lrk', 'rvf'],
      cnt: ['v', 'v', 'v', 'l'],
      pluck: 'kalimba',
      calm: ['kalimba', 'kalimba', 'guitar', 'guitar'],
      pad: 'bow',
      sting: 'k',
      guest: 'moss',
      seed: 3109,
    },
    throne: {
      metre: '4/4',
      tunes: { T: 'L44', K: 'K44', B: 'LB44', L: 'L44' },
      harm: { T: 'L', K: 'K', B: 'LB', L: 'L' },
      keys: [
        [65, 'minor', 56, 0, 'The First Winter'],
        [60, 'minor', 60, 0, 'A Crack in the Ice'],
        [67, 'dorian', 63, 0, 'The Long Hall'],
        [62, 'minor', 58, 0, 'What He Kept'],
      ],
      leads: ['vfr', 'fvl', 'vlf', 'rvf'],
      cnt: ['r', 'r', 'r', 'l'],
      pluck: 'felt',
      calm: ['felt', 'felt', 'felt', 'felt'],
      pad: 'choir',
      sting: 'f',
      guest: 'king',
      seed: 4001,
    },
  };
  // Songs that belong to a place in the shell rather than to an island.
  const SCENES = {
    title: {
      island: 'hearthrock',
      name: "The Keeper's Lantern",
      metre: '4/4',
      tonic: 65,
      mode: 'major',
      bpm: 70,
      leads: 'flg',
      cnt: 'v',
      pluck: 'guitar',
      calm: 'guitar',
      pad: 'bow',
      pick: 1,
      forms: FORMS_TITLE,
      seed: 5501,
    },
    chart: {
      island: 'saltmarsh',
      name: 'The Ember Sea',
      metre: '6/8',
      tonic: 58,
      mode: 'major',
      bpm: 48,
      leads: 'clu',
      cnt: 'v',
      pluck: 'lute',
      calm: 'lute',
      pad: 'harm',
      pick: 0,
      forms: FORMS,
      seed: 5701,
    },
    story: {
      island: 'hearthrock',
      name: 'By Firelight',
      metre: '4/4',
      tonic: 63,
      mode: 'major',
      bpm: 58,
      leads: 'fvl',
      cnt: 'v',
      pluck: 'felt',
      calm: 'felt',
      pad: 'bow',
      pick: 0,
      forms: FORMS_STORY,
      seed: 5903,
    },
    codex: {
      island: 'thornwood',
      name: 'The Almanac',
      metre: '3/4',
      tonic: 67,
      mode: 'major',
      bpm: 80,
      leads: 'kfl',
      cnt: 'v',
      pluck: 'guitar',
      calm: 'guitar',
      pad: 'bow',
      pick: 0,
      forms: FORMS,
      seed: 6101,
    },
    finale: {
      island: 'hearthrock',
      name: 'Two Lanterns',
      metre: '4/4',
      tonic: 65,
      mode: 'major',
      bpm: 64,
      leads: 'lfv',
      cnt: 'r',
      pluck: 'guitar',
      calm: 'felt',
      pad: 'choir',
      pick: 0,
      forms: FORMS_FINALE,
      seed: 6301,
    },
  };
  const BOSSES = {
    warden: {
      name: "The Warden's Round",
      metre: '4/4',
      mode: 'dorian',
      bpm: 84,
      tunes: { T: 'GW44', K: 'K44', B: 'B44', L: 'L44' },
      harm: { T: 'GW', K: 'K', B: 'B', L: 'L' },
      leads: 'rvg',
      cnt: 'v',
      pluck: 'guitar',
      calm: 'guitar',
      pad: 'bow',
      pick: 'warden',
      forms: FORMS_BOSS,
      seed: 7001,
    },
    tidemother: {
      name: 'The Tidemother',
      metre: '6/8',
      mode: 'minor',
      bpm: 54,
      tunes: { T: 'GT68', K: 'K68', B: 'SB68', L: 'L68' },
      harm: { T: 'GT', K: 'K', B: 'SB', L: 'L' },
      leads: 'cvu',
      cnt: 'v',
      pluck: 'lute',
      calm: 'lute',
      pad: 'choir',
      pick: 'tide',
      forms: FORMS_BOSS,
      seed: 7103,
    },
    kiln: {
      name: 'The Kiln Giant',
      metre: '5/4',
      mode: 'dorian',
      bpm: 92,
      tunes: { T: 'GK54', K: 'K54', B: 'EB54', L: 'L54' },
      harm: { T: 'GK', K: 'K', B: 'EB', L: 'L' },
      leads: 'mvr',
      cnt: 'v',
      pluck: 'mallet',
      calm: 'mallet',
      pad: 'bow',
      clay: true,
      pick: 'kiln',
      forms: FORMS_BOSS,
      seed: 7207,
    },
    briar: {
      name: 'The Briar Queen',
      metre: '3/4',
      mode: 'minor',
      bpm: 100,
      tunes: { T: 'GB34', K: 'K34', B: 'WB34', L: 'L34' },
      harm: { T: 'GB', K: 'K34', B: 'WB', L: 'L34' },
      leads: 'rvk',
      cnt: 'l',
      pluck: 'guitar',
      calm: 'guitar',
      pad: 'bow',
      pick: 'briar',
      forms: FORMS_BOSS,
      seed: 7309,
    },
    king: {
      name: 'The Hollow King',
      metre: '4/4',
      mode: 'minor',
      bpm: 63,
      tunes: { T: 'L44', K: 'K44', B: 'LB44', L: 'L44' },
      harm: { T: 'L', K: 'K', B: 'LB', L: 'L' },
      leads: 'vrf',
      cnt: 'l',
      pluck: 'felt',
      calm: 'felt',
      pad: 'choir',
      pick: 'throne',
      forms: FORMS_KING,
      seed: 7411,
    },
  };

  // ---------- keys: everything the arranger needs to know about one song ----------
  function makeKey(o) {
    const m = METRES[o.metre];
    return Object.assign(
      { swing: 0, clay: false, spb: m.spb, beat: m.beat, split: m.split, season: 0, forms: FORMS },
      o,
    );
  }
  const islandKeys = {};
  for (const id in ISLANDS) {
    const I = ISLANDS[id];
    islandKeys[id] = I.keys.map(([tonic, mode, bpm, swing, name], s) =>
      makeKey({
        id: id === 'hearthrock' ? SEASONS[s] : id + '-' + SEASONS[s],
        name,
        island: id,
        season: s,
        metre: I.metre,
        tonic,
        mode,
        bpm,
        swing,
        seed: I.seed + s * 1009,
        tunes: I.tunes,
        harm: I.harm,
        leads: I.leads[s],
        cnt: I.cnt[s],
        pluck: I.pluck,
        calm: I.calm[s],
        pad: I.pad,
        clay: !!I.clay,
        sting: I.sting,
        guest: I.guest,
        picks: PICK[id][s],
        bassSet: s,
        brushSet: s,
        ostSet: s,
      }),
    );
  }
  const KEYS = islandKeys.hearthrock;
  const sceneKeys = {};
  for (const id in SCENES) {
    const S = SCENES[id],
      I = ISLANDS[S.island];
    sceneKeys[id] = makeKey(
      Object.assign(
        {
          id,
          scene: true,
          title: id === 'title',
          tunes: I.tunes,
          harm: I.harm,
          sting: 'k',
          guest: 'lumen',
          picks: PICK[S.island][S.pick],
          bassSet: 0,
          brushSet: 0,
          ostSet: 0,
        },
        S,
        { island: S.island, pick: undefined },
      ),
    );
  }
  const TITLE_KEY = sceneKeys.title;
  const biomeOf = (id) => (ISLANDS[id] ? id : 'hearthrock');
  function keyFor(island, season) {
    return islandKeys[biomeOf(island)][((season % 4) + 4) % 4];
  }
  // A boss's song sits on the tonic of the season it interrupts, so the change needs no bridge.
  const bossKeys = new Map();
  function bossKey(id, from) {
    const B = BOSSES[id] || BOSSES.warden,
      bid = BOSSES[id] ? id : 'warden',
      tag = `boss-${bid}-${from.tonic % 12}`;
    let k = bossKeys.get(tag);
    if (!k) {
      const s = from.season || 0;
      k = makeKey(
        Object.assign({}, B, {
          id: tag,
          boss: bid,
          island: from.island,
          season: s,
          tonic: from.tonic > 67 ? from.tonic - 12 : from.tonic,
          sting: from.sting || 'f',
          guest: 'king',
          picks: bid === 'king' ? PICK.throne[1] : PICK[B.pick][0],
          bassSet: 0,
          brushSet: 0,
          ostSet: { warden: 0, tidemother: 1, kiln: 0, briar: 1, king: 0 }[bid],
        }),
      );
      bossKeys.set(tag, k);
    }
    return k;
  }

  // ---------- theory ----------
  const pcsCache = new Map();
  function keyPcs(key) {
    const id = (key.tonic % 12) + key.mode;
    let p = pcsCache.get(id);
    if (!p) {
      p = Object.freeze(MODES[key.mode].map((s) => (key.tonic + s) % 12));
      pcsCache.set(id, p);
    }
    return p;
  }
  // Scale degree d (0 = tonic, 7 = the octave, negative below) as a midi note.
  function degMidi(key, d) {
    const sc = MODES[key.mode],
      o = Math.floor(d / 7),
      i = ((d % 7) + 7) % 7;
    return key.tonic + 12 * o + sc[i];
  }
  function triadPcs(key, d) {
    return [degMidi(key, d) % 12, degMidi(key, d + 2) % 12, degMidi(key, d + 4) % 12];
  }
  // The lowest midi note at or above lo with pitch class pc.
  function near(pc, lo) {
    return lo + ((((pc - lo) % 12) + 12) % 12);
  }
  // The note with pitch class pc nearest to midi m, inside lo..hi.
  function nearest(pc, m, lo, hi) {
    let best = near(pc, lo);
    for (let n = best; n <= hi; n += 12) if (Math.abs(n - m) < Math.abs(best - m)) best = n;
    return best;
  }
  // One chord: { at, deg, pcs (three tones), col (colour tones that fit it), rub, bass, up }.
  // No colour ever lies a semitone from a chord tone: major chords take the ninth (and the sixth at home), minor
  // ones the seventh. A major seventh is allowed on the chords that long for it (IV, and VI in minor), and then the
  // upper parts leave the root to the bass: up is the set they may use.
  function parseChord(key, tok, at) {
    const m = /^([1-7])([smM]?)(?:\/([1-7]))?$/.exec(tok);
    if (!m) throw new Error('bad chord ' + tok);
    const d = +m[1] - 1,
      q = m[2],
      root = degMidi(key, d),
      rel = (k) => degMidi(key, d + k) - root;
    let third = rel(2);
    if (q === 's') third = 5;
    else if (q === 'm') third = 3;
    else if (q === 'M') third = 4;
    const pcs = Object.freeze([mod12(root), mod12(root + third), mod12(root + 7)]),
      col = [];
    const sev = rel(6),
      tonicMaj = d === 0 && third === 4;
    const all = [];
    if (rel(8) === 14) all.push(mod12(root + 14));
    if (sev === 11 || sev === 10) all.push(mod12(root + sev));
    if (tonicMaj) all.push(mod12(root + 9));
    if (rel(8) === 14 && third === 4) col.push(mod12(root + 14)); // add9
    if (tonicMaj) col.push(mod12(root + 9)); // 6/9 on the home chord
    if (sev === 10 && (third === 3 || q === 's') && q !== 'm') col.push(mod12(root + 10)); // m7, 7sus4
    return {
      at,
      deg: d,
      pcs,
      col,
      all,
      rub: [],
      up: pcs,
      seven: sev === 11 && third === 4 && !q && (d === 3 || (d === 5 && key.mode === 'minor')) ? mod12(root + 11) : -1,
      bass: m[3] !== undefined ? mod12(degMidi(key, +m[3] - 1)) : mod12(root),
    };
  }
  const KIN = {
    mixo: ['major', 'lydian', 'dorian'],
    lydian: ['major', 'mixo'],
    major: ['mixo', 'lydian'],
    dorian: ['minor', 'mixo'],
    minor: ['dorian'],
  };
  function harmonyOf(key, name) {
    const H = HARM[name];
    for (const m of [key.mode].concat(KIN[key.mode])) if (H[m]) return H[m];
    return H[Object.keys(H)[0]];
  }
  // The bars of a section, each a list of chords. stretch: every written bar lasts this many bars (the vamp and the
  // chorale in 3/4, whose bars are short).
  function chordsOf(key, str, stretch = 1) {
    const out = [];
    for (const bar of str.split('|')) {
      const t = bar.trim().split(/\s+/);
      if (stretch === 1) out.push(t.map((tok, i) => parseChord(key, tok, key.split[t.length][i])));
      else
        for (let k = 0; k < stretch; k++)
          out.push([parseChord(key, t[Math.min(t.length - 1, Math.floor((k * t.length) / stretch))], 0)]);
    }
    return out;
  }
  function chordAt(bar, pos) {
    const cs = bar.chords;
    let c = cs[0];
    for (let i = 1; i < cs.length; i++) if (pos >= cs[i].at) c = cs[i];
    return c;
  }

  // ---------- voice leading ----------
  // All n-note voicings of a chord in lo..hi with a cost of their own (missing third, mud, clusters), best first.
  function voicingsOf(ch, n, lo, hi, centre, keep) {
    const pcs = (ch.up || ch.pcs).concat(ch.col),
      rub = ch.rub || [],
      notes = [],
      out = [];
    for (let m = lo; m <= hi; m++) if (pcs.includes(m % 12)) notes.push(m);
    const v = new Array(n);
    const rec = (from, k) => {
      if (k < n) {
        for (let i = from; i <= notes.length - (n - k); i++) {
          v[k] = notes[i];
          rec(i + 1, k + 1);
        }
        return;
      }
      const has = v.map((m) => m % 12);
      let c = 0,
        sum = 0,
        cols = 0;
      if (!has.includes(ch.pcs[1])) c += rub.includes(ch.pcs[1]) ? 1 : 10;
      for (const x of rub) if (has.includes(x)) c += 6;
      if (!has.includes(ch.pcs[2])) c += 0.7;
      if (!has.includes((ch.up || ch.pcs)[0])) c += 0.5;
      for (const x of ch.col) if (has.includes(x)) cols++;
      if (!cols && ch.col.length) c += 2.2;
      if (cols > 2) c += 2.5;
      for (let i = 0; i < n; i++) {
        sum += v[i];
        for (let j = i + 1; j < n; j++) {
          const d = v[j] - v[i];
          if (d === 13) c += 7;
          if (d === 12) c += has[i] === ch.pcs[1] ? 3 : 1;
          if (j === i + 1) {
            if (d === 1) c += v[i] < 60 ? 9 : 5;
            else if (d === 2 && v[i] < 57) c += 3;
            else if (d < 5 && v[i] < 52) c += 2.5;
            else if (d > 8) c += (d - 8) * 1.2;
          }
        }
      }
      out.push({ v: v.slice(), c: c + 0.3 * Math.abs(sum / n - centre) });
    };
    rec(0, 0);
    out.sort((a, b) => a.c - b.c);
    return out.slice(0, keep);
  }
  function moveCost(a, b) {
    let c = 0,
      up = 0,
      down = 0;
    for (let i = 0; i < a.length; i++) {
      const d = Math.abs(a[i] - b[i]);
      c += d === 0 ? 0 : d === 1 ? 0.7 : d === 2 ? 1.1 : d < 5 ? d * 0.95 : 4 + d;
      if (b[i] > a[i]) up++;
      else if (b[i] < a[i]) down++;
    }
    return c + (up === a.length || down === a.length ? 2.5 : 0); // not all in one direction
  }
  // The smoothest path of voicings through a list of chords (Viterbi). Returns one array of midi notes per chord.
  function leadVoices(chords, n, lo, hi, centre, keep = 26) {
    const memo = new Map(),
      lay = chords.map((ch) => {
        const id = [ch.up || ch.pcs, ch.pcs[1], ch.col, ch.rub].join('|');
        if (!memo.has(id)) memo.set(id, voicingsOf(ch, n, lo, hi, centre, keep));
        return memo.get(id).map((x) => ({ v: x.v, own: x.c, sum: 0, from: -1 }));
      });
    lay.forEach((L, k) =>
      L.forEach((x) => {
        if (!k) {
          x.sum = x.own;
          return;
        }
        let best = 1e9;
        lay[k - 1].forEach((p, i) => {
          const c = p.sum + moveCost(p.v, x.v);
          if (c < best) {
            best = c;
            x.from = i;
          }
        });
        x.sum = best + x.own;
      }),
    );
    const out = new Array(chords.length);
    let L = lay[lay.length - 1],
      i = 0;
    L.forEach((x, j) => {
      if (x.sum < L[i].sum) i = j;
    });
    for (let k = chords.length - 1; k >= 0; k--) {
      out[k] = lay[k][i].v;
      i = lay[k][i].from;
    }
    return out;
  }
  // Voices one chord (its pitch classes) as four notes around C4, near `prev` when given.
  function voiceLead(pcs, prev) {
    const ch = { pcs: pcs.slice(0, 3), col: pcs.slice(3) },
      list = voicingsOf(ch, 4, 53, 74, 62, 60);
    let best = list[0],
      bd = 1e9;
    for (const x of list) {
      const c = x.c + (prev ? moveCost(prev, x.v) : 0);
      if (c < bd) {
        bd = c;
        best = x;
      }
    }
    return best.v;
  }

  // ---------- the arranger: from the tune and the chords to every player's part ----------
  // How late each player sits, in seconds: the brushes lead, the bass leans back, the singer takes its time.
  const FEEL = {
    brush: 0.004,
    clay: 0.005,
    pluck: 0.007,
    calm: 0.014,
    bass: 0.011,
    mel: 0.013,
    cnt: 0.017,
    ans: 0.018,
    shade: 0.02,
    mute: 0.006,
    drum: 0.005,
  };
  const WARP = 0.028; // the most a section slows at its end (s)
  const CALM = 1,
    GROOVE = 2,
    HOT = 4,
    COOL = 8; // w: only with the rhythm stem out / in, the tension stem in / out
  const LIFT = { T: 0, K: 0.03, B: 0.05, L: 0, C: -0.07, I: -0.1 };
  const isTone = (key, d, ch) => ch.pcs.includes(mod12(degMidi(key, d)));
  function snapDeg(key, d, ch) {
    for (let k = 0; k <= 3; k++) for (const s of k ? [d - k, d + k] : [d]) if (isTone(key, s, ch)) return s;
    return d;
  }
  // The octave (in semitones) that puts a line into an instrument's voice.
  function fitOctave(midis, V) {
    const mean = midis.reduce((a, b) => a + b, 0) / (midis.length || 1),
      lo = Math.min(...midis),
      hi = Math.max(...midis);
    let best = 0,
      bc = 1e9;
    for (const o of [-24, -12, 0, 12, 24]) {
      const c = Math.abs(mean + o - V.c) + 4 * Math.max(0, V.lo - lo - o) + 5 * Math.max(0, hi + o - V.hi);
      if (c < bc) {
        bc = c;
        best = o;
      }
    }
    return best;
  }

  // A chorale tune: one long chord tone to a bar, moving by step along an arch.
  function choraleOf(key, bars, R) {
    const n = bars.length,
      spb = key.spb,
      notes = [];
    let lay = [];
    for (let b = 0; b < n; b++) {
      const next = [],
        want = 2 + 2.6 * Math.sin((Math.PI * b) / (n - 1));
      for (let d = -1; d <= 7; d++) {
        if (!isTone(key, d, bars[b].chords[0])) continue;
        let best = { sum: 0, path: [] },
          bc = b ? 1e9 : 0;
        for (const p of lay) {
          const m = Math.abs(p.d - d),
            c = p.sum + (m === 1 ? 0 : m === 0 ? 1.4 : m === 2 ? 0.7 : 1 + m);
          if (c < bc) {
            bc = c;
            best = p;
          }
        }
        next.push({ d, sum: bc + 0.5 * Math.abs(d - want) + 0.2 * R(), path: best.path.concat(d) });
      }
      lay = next;
    }
    const path = lay.reduce((a, b) => (b.sum < a.sum ? b : a)).path,
      b1 = spb - key.beat;
    path.forEach((d, b) => {
      const nx = path[b + 1],
        ph = b % 4;
      if (ph === 3) notes.push({ s: b * spb, d, len: b1 });
      else if (ph === 1 && nx !== undefined && Math.abs(nx - d) === 2 && isTone(key, d, chordAt(bars[b], b1)))
        notes.push({ s: b * spb, d, len: b1 }, { s: b * spb + b1, d: (nx + d) / 2, len: key.beat });
      else notes.push({ s: b * spb, d, len: spb - 1 });
    });
    return notes;
  }

  // The tune of one section as [{ s, d, len }], with its treatment. bars: the section's chords.
  function tuneOf(key, sec, how, bars, R) {
    if (sec === 'I') return [];
    if (sec === 'C') return choraleOf(key, bars, R);
    const spb = key.spb,
      beat = key.beat;
    let notes = parseTune(TUNES[key.tunes[sec]]).notes.map((n) => ({ s: n.s, d: n.d, len: n.len }));
    if (how === 'sparse') {
      // only the bones: what falls on a beat and lasts
      const keep = notes.filter((n) => n.len >= 4 || n.s % spb === 0);
      notes = keep.map((n, i) => ({
        s: n.s,
        d: n.d,
        len: Math.min((keep[i + 1] ? keep[i + 1].s : n.s + n.len) - n.s, n.len + 2),
      }));
    }
    if (how === 'echo') {
      // straighten the dotted pairs in every second bar
      for (let i = 0; i + 1 < notes.length; i++) {
        const a = notes[i],
          b = notes[i + 1];
        if (a.len === 6 && b.len === 2 && b.s === a.s + 6 && Math.floor(a.s / spb) % 2 === 0 && beat === 4) {
          a.len = 4;
          b.s -= 2;
          b.len = 4;
        }
      }
    }
    if (how === 'ornament') {
      // passing notes across thirds, turns on long notes, graces before peaks, pick-ups over a rest
      const out = [];
      notes.forEach((n, i) => {
        const nx = notes[i + 1],
          join = nx && nx.s === n.s + n.len,
          gap = nx ? nx.d - n.d : 0,
          u = R(),
          e = n.s + n.len;
        if (join && n.len >= 6 && Math.abs(gap) === 2 && u < 0.8)
          out.push({ s: n.s, d: n.d, len: n.len - 2 }, { s: e - 2, d: n.d + gap / 2, len: 2 });
        else if (join && n.len >= 8 && u < 0.7)
          out.push(
            { s: n.s, d: n.d, len: n.len - 4 },
            { s: e - 4, d: n.d + (gap > 0 ? -1 : 1), len: 2 },
            { s: e - 2, d: n.d, len: 2 },
          );
        else if (join && n.len === 4 && gap === -1 && n.s % spb >= spb / 2 && u < 0.45)
          out.push({ s: n.s, d: n.d, len: 2 }, { s: n.s + 2, d: n.d + 1, len: 2 }); // an escape note
        else {
          if (n.len >= 6 && n.s % (2 * spb) === 0 && i && u < 0.5)
            out.push({ s: n.s, d: n.d + 1, len: 1, grace: true });
          out.push(n);
          if (nx && !join && nx.s - e >= 4) {
            const k = gap < 0 ? 1 : -1;
            out.push({ s: nx.s - 4, d: nx.d + 2 * k, len: 2 }, { s: nx.s - 2, d: nx.d + k, len: 2 });
          }
        }
      });
      notes = out;
    }
    return notes;
  }

  // The King's motif at half speed under one phrase: 5 | 6 3 | 2 | 1 5, over four written bars (K and its cousins).
  // coming home: the second phrase ends 5, 1 instead.
  function kingUnder(key, bars, R, home) {
    const n = bars.length,
      k = n / 8,
      spb = key.spb,
      half = key.split[2][1],
      out = [];
    const put = (bar, at, len, d) => {
      const s = bar * spb + at,
        c = chordAt(bars[Math.min(n - 1, bar)], at);
      out.push({ s, d: snapDeg(key, d, c), len, want: d });
    };
    const cut = k === 1 ? half : spb,
      w = k * spb;
    const phrase = (b0, tail) => {
      put(b0, 0, w - 1, 4);
      if (k === 1) {
        put(b0 + 1, 0, cut, 5);
        put(b0 + 1, cut, w - cut, 2);
      } else {
        put(b0 + 2, 0, cut, 5);
        put(b0 + 3, 0, cut, 2);
      }
      if (!tail) {
        put(b0 + 2 * k, 0, w, 1);
        if (k === 1) {
          put(b0 + 3, 0, cut, 0);
          put(b0 + 3, cut, w - cut - 1, -3);
        } else {
          put(b0 + 6, 0, cut, 0);
          put(b0 + 7, 0, cut - 1, -3);
        }
      } else {
        if (k === 1) {
          put(b0 + 2, 0, cut, 1);
          put(b0 + 2, cut, w - cut, home ? -3 : -3);
        } else {
          put(b0 + 4, 0, cut, 1);
          put(b0 + 5, 0, cut, -3);
        }
        put(b0 + 3 * k, 0, w - 2, home ? 0 : -3);
      }
    };
    phrase(0, false);
    phrase(4 * k, true);
    return out;
  }

  // A second line under (or over) the tune: a chord tone at every chord and half bar, chosen for contrary motion,
  // thirds and sixths and small steps; thirds are then filled with a passing note. It waits out the first bar.
  function counterOf(key, bars, tune, V, R) {
    const spb = key.spb,
      total = bars.length * spb,
      slots = [],
      lead = new Array(total).fill(0);
    for (const n of tune) for (let s = n.s; s < Math.min(total, n.s + n.len); s++) lead[s] = n.m;
    bars.forEach((bar, b) => {
      const at = new Set(bar.chords.map((c) => c.at));
      if (b % 2 === 1 || key.spb > 12) at.add(key.split[2][1]);
      for (const p of [...at].sort((x, y) => x - y)) if (b || p) slots.push({ s: b * spb + p, c: chordAt(bar, p) });
    });
    const scale = keyPcs(key);
    let lay = null;
    for (let i = 0; i < slots.length; i++) {
      const { s, c } = slots[i],
        end = slots[i + 1] ? slots[i + 1].s : total,
        next = [];
      const lm = lead[s] || lead[Math.min(total - 1, s + 2)],
        lp = i ? lead[slots[i - 1].s] : 0;
      for (let m = V.lo; m <= V.hi; m++) {
        const pc = m % 12;
        if (!c.pcs.includes(pc) || (c.up !== c.pcs && pc === c.pcs[0])) continue;
        let own = 0.05 * Math.abs(m - V.c) + 0.25 * R();
        for (let t = s; t < end; t++) {
          // nothing may grind against the tune while this note sounds
          const x = lead[t] ? Math.abs(lead[t] - m) : -1,
            ic = x < 0 ? -1 : x % 12;
          if (ic === 1 || ic === 11) own += 1.6;
          else if (ic === 2 || ic === 10) own += 0.3;
          else if (x === 0) own += 1;
        }
        if (lm) {
          const ic = Math.abs(lm - m) % 12;
          own +=
            ic === 3 || ic === 4 || ic === 8 || ic === 9 ? 0 : ic === 7 ? 0.7 : ic === 5 ? 0.8 : ic === 0 ? 1.6 : 1;
          if (Math.abs(lm - m) < 3) own += 2.5;
        }
        let best = null,
          bc = 1e9;
        for (const p of lay || [{ m, sum: 0, path: [] }]) {
          const d = Math.abs(p.m - m);
          let k = p.sum + (d === 0 ? 0.9 : d <= 2 ? 0 : d <= 4 ? 0.35 : d === 5 ? 1.1 : d === 7 ? 1.8 : 1.5 + 0.7 * d);
          if (lp && lm && lm !== lp && p.m !== m) {
            if (Math.sign(lm - lp) !== Math.sign(m - p.m)) k -= 0.5;
            const i0 = Math.abs(lp - p.m) % 12,
              i1 = Math.abs(lm - m) % 12;
            if (i0 === i1 && (i1 === 0 || i1 === 7)) k += 5; // no parallel fifths or octaves
          }
          if (k < bc) {
            bc = k;
            best = p;
          }
        }
        next.push({ m, sum: bc + own, path: best.path.concat(m) });
      }
      lay = next;
    }
    const path = lay.reduce((a, b) => (b.sum < a.sum ? b : a)).path,
      out = [];
    path.forEach((m, i) => {
      const s = slots[i].s,
        end = slots[i + 1] ? slots[i + 1].s : total - key.beat,
        nx = path[i + 1],
        len = end - s;
      if (len <= 0) return;
      const gap = nx === undefined ? 0 : nx - m;
      if ((Math.abs(gap) === 3 || Math.abs(gap) === 4) && len >= 8) {
        const pass = [m + Math.sign(gap), m + 2 * Math.sign(gap)].find((x) => scale.includes(mod12(x)) && x !== nx),
          at = end - (len >= 12 ? 4 : 2);
        const rub = lead[at] ? Math.abs(lead[at] - pass) % 12 : 0;
        if (pass && rub !== 1 && rub !== 11) {
          out.push({ s, m, len: at - s }, { s: at, m: pass, len: end - at });
          return;
        }
      }
      const last = out[out.length - 1];
      if (last && last.m === m && last.s + last.len === s && last.len + len <= spb) last.len += len;
      else out.push({ s, m, len });
    });
    return out;
  }

  // Where a motif fits best inside a stretch of bars: every scale transposition, at each of the steps in `at`, is
  // weighed against the chords and the tune. Returns [{ s, d, len }] in absolute steps of the section, or null when nothing is consonant enough.
  function fitMotif(key, cells, bars, at, lead, limit = 0.34) {
    let best = null,
      bc = limit;
    for (let i = 0; i < 9 * (Array.isArray(at) ? at.length : 1); i++) {
      const k = (i % 9) - 4,
        from = Array.isArray(at) ? at[Math.floor(i / 9)] : at;
      let cost = 0.02 * Math.abs(k) + 0.01 * Math.floor(i / 9),
        out = false;
      for (const n of cells) {
        const s = from + n.s;
        if (s + n.len > bars.length * key.spb) {
          out = true;
          break;
        }
        const pc = mod12(degMidi(key, n.d + k)),
          c = chordAt(bars[Math.floor(s / key.spb)], s % key.spb),
          e = Math.min(bars.length * key.spb - 1, s + n.len - 1),
          c2 = chordAt(bars[Math.floor(e / key.spb)], e % key.spb);
        const weight = n.len >= 4 ? n.len : n.len * 0.35;
        for (const x of [c, c2])
          cost +=
            (0.5 *
              weight *
              (x.up.includes(pc)
                ? 0
                : x.up.concat(x.col).some((q) => mod12(q - pc) === 11 || mod12(q - pc) === 1)
                  ? n.len >= 4
                    ? 2.6
                    : 1.2
                  : x.pcs.includes(pc) || x.all.includes(pc)
                    ? 0.25
                    : 0.8)) /
            16;
        if (lead)
          for (let t = s; t < s + n.len; t++)
            if (lead[t]) {
              const ic = mod12(lead[t] - pc);
              if (ic === 1 || ic === 11) cost += 0.12;
            }
      }
      if (!out && cost < bc) {
        bc = cost;
        best = cells.map((n) => ({ s: from + n.s, d: n.d + k, len: n.len }));
      }
    }
    return best;
  }
  function motifCells(name) {
    return parseTune(MOTIFS[name].t).notes;
  }

  // The bars of each section of a variant: [{ sec, who, how, b0, n }], without arranging it.
  function planOf(key, vi) {
    let b0 = 0;
    const wide = key.metre === '3/4' ? 2 : 1;
    return key.forms[vi].map(([sec, who = 0, how = 'plain']) => {
      const n = sec === 'I' ? 4 * wide : 8 * wide,
        x = { sec, who, how, b0, n, wide };
      b0 += n;
      return x;
    });
  }
  function barsIn(key, vi) {
    const p = planOf(key, vi),
      l = p[p.length - 1];
    return l.b0 + l.n;
  }

  // One variant: { bars: [{ chords, section }], ev: per step a list of notes, holds: per held voice a grid of two
  // sixteenths, warp and arch per step, tune, spb }.
  // A note is { r role, b bank, m midi, v velocity, len (steps), off (s after its step), w (when to play) }.
  function* arrange(key, vi) {
    const R = rng(key.seed * 31 + vi * 7919),
      spb = key.spb,
      beat = key.beat,
      d16 = 60 / key.bpm / beat;
    const plan = planOf(key, vi),
      NB = barsIn(key, vi),
      N = NB * spb,
      half = key.split[2][1];
    const bars = [],
      ev = Array.from({ length: N }, () => []),
      tune = [],
      king = [];
    const secOf = new Uint8Array(N),
      warp = new Float32Array(N),
      arch = new Float32Array(N);
    plan.forEach((P, si) => {
      const len = P.n * spb;
      for (let i = 0; i < len; i++) {
        const u = i / len,
          w = (i % (2 * spb)) / (2 * spb),
          left = len - i;
        secOf[P.b0 * spb + i] = si;
        // the last half bar of a section broadens and the next one eases back into time
        warp[P.b0 * spb + i] =
          left <= 8 ? WARP * Math.pow((9 - left) / 9, 2) : i < 12 && si ? WARP * Math.pow(1 - i / 12, 2) : 0;
        // the phrase: an arch with its peak late, small arches inside, a taper over the last bar
        arch[P.b0 * spb + i] =
          0.8 +
          0.26 * Math.sin(Math.PI * Math.pow(u, 1.25)) +
          0.06 * Math.sin(Math.PI * w) -
          (left <= 12 ? 0.08 * ((13 - left) / 13) : 0) +
          LIFT[P.sec];
      }
    });

    const singers = plan.map((P) => key.leads[P.who] || key.leads[0]);
    plan.forEach((P, si) => {
      const name = P.sec === 'C' || P.sec === 'I' ? P.sec : key.harm[P.sec];
      const chords = chordsOf(key, harmonyOf(key, name), P.sec === 'C' || P.sec === 'I' ? P.wide : 1);
      const sec = chords.map((c) => ({ chords: c, section: P.sec })),
        V = VOICE[singers[si]];
      const notes = tuneOf(key, P.sec, P.how, sec, R),
        oct = notes.length
          ? fitOctave(
              notes.map((n) => degMidi(key, n.d)),
              V,
            )
          : 0;
      const join = P.how === 'join' ? kingUnder(key, sec, R, key.id === 'finale') : [];
      // tones a semitone from a held melody note would rub: colours are left out, chord tones avoided in the voicing
      for (const n of notes.concat(join)) {
        if (n.len < 4) continue;
        const pc = mod12(degMidi(key, n.d));
        sec.forEach((bar, b) =>
          bar.chords.forEach((c, i) => {
            const s0 = b * spb + c.at,
              s1 = b * spb + (bar.chords[i + 1] ? bar.chords[i + 1].at : spb);
            if (n.s < s1 && n.s + n.len > s0) {
              c.col = c.col.filter((x) => {
                const k = mod12(x - pc);
                return k !== 1 && k !== 11;
              });
              c.pcs.forEach((x) => {
                const k = mod12(x - pc);
                if ((k === 1 || k === 11) && !c.rub.includes(x)) c.rub.push(x);
              });
            }
          }),
        );
      }
      // a major seventh where the singers leave the root alone
      sec.forEach((bar, b) =>
        bar.chords.forEach((c, i) => {
          if (c.seven < 0) return;
          const s0 = b * spb + c.at,
            s1 = b * spb + (bar.chords[i + 1] ? bar.chords[i + 1].at : spb);
          const near7 = notes
            .concat(join)
            .some(
              (n) =>
                n.s < s1 &&
                n.s + n.len > s0 &&
                n.len >= 2 &&
                [0, 1].includes(mod12(mod12(degMidi(key, n.d)) - c.seven)),
            );
          if (!near7) c.up = [c.seven, c.pcs[1], c.pcs[2]];
        }),
      );
      const s0 = P.b0 * spb;
      notes.forEach((n, i) => {
        n.m = degMidi(key, n.d) + oct;
        tune.push(
          Object.assign(n, {
            rel: n.s,
            s: n.s + s0,
            inst: singers[si],
            si,
            how: P.how,
            sec: P.sec,
            last: !notes[i + 1] || notes[i + 1].s > n.s + n.len,
          }),
        );
      });
      if (join.length) {
        const o2 = fitOctave(
          join.map((n) => degMidi(key, n.d)),
          { lo: 45, hi: 69, c: 54 },
        );
        join.forEach((n) => king.push({ s: n.s + s0, m: degMidi(key, n.d) + o2, len: n.len }));
      }
      P.bars = sec;
      bars.push(...sec);
    });

    const add = (step, r, b, m, v, len, o = {}) => {
      if (step < 0 || step >= N) return null;
      const sw = spb === 16 && step % 4 === 2 ? key.swing * 2 * d16 : 0;
      const e = {
        r,
        b,
        m,
        v: clamp(v, 0.08, 1),
        len,
        off: (FEEL[o.feel || r] || FEEL.mel) + warp[step] + sw + (o.off || 0),
        w: o.w || 0,
      };
      ev[step].push(e);
      return e;
    };
    const bank = (i) => VOICE[i].bank,
      mel = (i) => 'mel' + i.toUpperCase();
    const strong = (s) => {
      const p = s % spb;
      return p === 0 ? 0.05 : p === half ? 0.03 : p % beat === 0 ? 0 : -0.05;
    };

    // the melody
    const busy = new Uint8Array(N),
      sing = new Int16Array(N),
      graces = new Set(tune.filter((n) => n.grace).map((n) => n.s));
    for (const n of tune) {
      const v = (0.6 + strong(n.s) + 0.012 * (n.d - 3)) * arch[n.s] - (n.last ? 0.05 : 0),
        w = n.sec === 'B' && !key.scene && !key.boss ? GROOVE : 0;
      if (n.grace) {
        add(n.s, mel(n.inst), bank(n.inst), n.m, v * 0.5, 1, { w });
        continue;
      }
      add(n.s, mel(n.inst), bank(n.inst), n.m, v, n.len * 1.03, { w, off: graces.has(n.s) ? 0.07 : 0 });
      busy[n.s] = 1;
      for (let s = n.s; s < Math.min(N, n.s + n.len); s++) sing[s] = n.m;
      const c = chordAt(bars[Math.floor(n.s / spb)], n.s % spb);
      if (n.how === 'duet' && n.len >= 4) {
        // a second voice under it: the chord tone a third to a sixth below
        const o = key.leads[(key.leads.indexOf(n.inst) + 1) % 3],
          V = VOICE[o];
        for (let k = 3; k <= 9; k++)
          if (c.pcs.includes(mod12(n.m - k))) {
            let m = n.m - k;
            while (m > V.hi) m -= 12;
            while (m < V.lo) m += 12;
            add(n.s, mel(o), bank(o), m, v * 0.62, n.len, { w: key.scene ? 0 : GROOVE, off: 0.012 });
            break;
          }
      }
    }
    for (const n of king) {
      add(n.s, 'melV', 'viol', n.m, 0.62 * arch[n.s], n.len * 1.02);
    }
    yield;

    // the counter-melody: a stem of its own, for when the pressure rises
    plan.forEach((P, si) => {
      if (P.sec === 'I' || P.how === 'join') return;
      const inst = key.cnt === singers[si] ? (key.cnt === 'v' ? 'r' : 'v') : key.cnt,
        s0 = P.b0 * spb,
        local = tune.filter((n) => n.si === si && !n.grace).map((n) => ({ s: n.rel, m: n.m, len: n.len }));
      const V =
        inst === 'l' ? { lo: 62, hi: 79, c: 70 } : inst === 'r' ? { lo: 50, hi: 69, c: 58 } : { lo: 48, hi: 67, c: 57 };
      for (const n of counterOf(key, P.bars, local, V, R))
        add(
          s0 + n.s,
          'cnt' + inst.toUpperCase(),
          bank(inst),
          n.m,
          (0.5 + strong(n.s) * 0.5) * arch[s0 + n.s],
          n.len * 1.02,
          { feel: 'cnt' },
        );
    });
    yield;

    // the answers: where nobody sings, the lantern motif and the island's guest speak, by turns
    plan.forEach((P, si) => {
      const s0 = P.b0 * spb,
        quiet = P.sec === 'I' ? 0 : P.sec === 'B' && !key.scene && !key.boss ? CALM : -1;
      const say = (name, at, v, w) => {
        const inst = singers[si] === key.sting ? 'f' : key.sting === 'g' ? 'k' : key.sting,
          cells = motifCells(name),
          lead = w === CALM ? null : sing.subarray(s0, s0 + P.n * spb);
        const fit = fitMotif(key, cells, P.bars, at, lead);
        if (!fit) return;
        const o = fitOctave(
          fit.map((n) => degMidi(key, n.d)),
          VOICE[inst],
        );
        for (const n of fit) {
          add(s0 + n.s, 'ans', bank(inst), degMidi(key, n.d) + o, v * (0.9 + strong(n.s)) * arch[s0 + n.s], n.len + 3, {
            feel: 'ans',
            w,
          });
          busy[s0 + n.s] = 1;
        }
      };
      if (quiet < 0) return;
      const step = P.sec === 'I' ? P.n : P.n / 2;
      for (let b = 0, k = si + vi; b < P.n; b += step, k++)
        say(
          k % 2 ? key.guest : 'lantern',
          [1, 0.5, 1.5, 0, 2].map((x) => Math.round(((b + x * P.wide) * spb) / 2) * 2),
          0.46,
          quiet,
        );
    });

    // chords in a row, with their steps
    const seq = [];
    bars.forEach((bar, b) =>
      bar.chords.forEach((c, i) =>
        seq.push({ c, s0: b * spb + c.at, s1: b * spb + (bar.chords[i + 1] ? bar.chords[i + 1].at : spb) }),
      ),
    );
    const chs = seq.map((x) => x.c);

    // held voices: a grid of two sixteenths, each pointing to the note that sounds there. Common tones are held over.
    const holds = [];
    const holdLine = (r, notes, v, max) => {
      const grid = new Array(N / 2).fill(null);
      let cur = null;
      notes.forEach((m, k) => {
        const { s0, s1 } = seq[k];
        if (cur && cur.m === m && s1 - cur.s0 <= max) cur.s1 = s1;
        else cur = { m, s0, s1, v: v * (0.92 + 0.16 * R()) };
        for (let s = s0; s < s1; s += 2) grid[s >> 1] = cur;
      });
      holds.push({ r, grid });
    };
    const pads = leadVoices(chs, 4, 53, 71, 61);
    for (let i = 0; i < 4; i++)
      holdLine(
        'pad',
        pads.map((v) => v[i]),
        [0.95, 0.85, 0.8, 0.7][i],
        4 * spb,
      );
    yield;
    // the low strings of the tension stem: the chord's bass, and a singing line of thirds and sevenths above it
    holdLine(
      'drone',
      chs.map((c) => near(c.bass, 38)),
      0.9,
      4 * spb,
    );
    {
      const tones = (c) => {
        const out = [];
        for (let m = 50; m <= 63; m++) {
          const k = c.up.concat(c.col).indexOf(m % 12);
          if (k >= 0)
            out.push({ m, own: (k === 1 ? 0 : k > 2 ? 0.8 : k === 2 ? 1.2 : 1.6) + (c.rub.includes(m % 12) ? 5 : 0) });
        }
        return out;
      };
      let lay = tones(chs[0]).map((t) => ({ m: t.m, sum: t.own + Math.abs(t.m - 56) * 0.2, path: [t.m] }));
      for (let k = 1; k < chs.length; k++) {
        lay = tones(chs[k]).map((t) => {
          let b = null,
            bc = 1e9;
          for (const p of lay) {
            const m = Math.abs(p.m - t.m),
              c = p.sum + (m === 0 ? 0.9 : m <= 2 ? 0 : m <= 4 ? 1.2 : m);
            if (c < bc) {
              bc = c;
              b = p;
            }
          }
          return { m: t.m, sum: bc + t.own + Math.abs(t.m - 56) * 0.08, path: b.path.concat(t.m) };
        });
      }
      holdLine('cello', lay.reduce((a, b) => (b.sum < a.sum ? b : a)).path, 0.9, 2 * spb);
    }
    yield;

    // plucked parts: three led voices over a bass string; every string rings until it is needed again
    const pluckPart = function* (role, bk, setOf, w, vel) {
      const P = PLUCK[bk],
        gv = leadVoices(chs, 3, P.lo, P.hi, P.c),
        open = {};
      yield;
      let ci = 0;
      const ring = (slot, s, m, v, o) => {
        if (sing[s] && (Math.abs(sing[s] - m) === 1 || Math.abs(sing[s] - m) === 13)) return; // never a semitone against the singer
        if (open[slot]) open[slot].e.len = s - open[slot].s;
        const e = add(s, role, bk, m, v, 16, { w, off: o, feel: role });
        open[slot] = { e, s };
      };
      for (let s = 0; s < N; s++) {
        while (ci + 1 < seq.length && seq[ci + 1].s0 <= s) ci++;
        const { c, s0 } = seq[ci],
          pos = s % spb,
          sp = plan[secOf[s]],
          b = Math.floor(s / spb) - sp.b0,
          v = gv[ci];
        if (s === s0 && s)
          for (const k in open) {
            open[k].e.len = Math.min(open[k].e.len, s - open[k].s + 0.5);
            delete open[k];
          }
        const set = setOf(sp.sec, secOf[s]),
          ph = b === sp.n - 1 ? 3 : (b + (role === 'calm' ? secOf[s] + vi : 0)) % 3; // no two vamps start on the same bar
        let ch = set[ph][pos];
        if (s === s0 && pos && '.123bc'.includes(ch)) ch = '0';
        if (ch === '.') continue;
        let low = near(c.bass, P.bass);
        if (c.up !== c.pcs && low >= 50 && mod12(low) === c.pcs[0]) low = near(c.pcs[P.bass > 50 ? 1 : 2], P.bass); // the seventh sings above: leave the root to the bass
        const fifth = nearest(c.pcs[2], low, P.bass, P.bass + 11),
          k = arch[s] * vel,
          acc = pos === 0 ? 1.08 : pos % beat === 0 ? 1 : 0.92;
        if (ch === '0' || ch === 'P') ring('0', s, low, 0.52 * k * acc, 0);
        if (ch === 'b') ring('b', s, fifth === low ? near(c.pcs[0], P.bass) : fifth, 0.44 * k * acc, 0);
        if (ch === 'P') ring('3', s, v[2], 0.4 * k, 0.004);
        if ('123'.includes(ch)) ring(ch, s, v[+ch - 1], 0.42 * k * acc, 0.002);
        if (ch === 'c')
          for (let i = 0; i < 3; i++) ring(String(i + 1), s, v[i], (0.31 + 0.02 * i) * k * acc, i * 0.008);
        if (ch === 's')
          [low]
            .concat(v)
            .forEach((m, i) => ring(i ? String(i) : '0', s, m, (0.42 + 0.02 * i) * k, [0, 0.022, 0.046, 0.074][i]));
      }
    };
    const calmSets = PICK['calm' + key.metre.replace('/', '')];
    yield* pluckPart('pluck', key.pluck, (sec) => (sec === 'C' ? calmSets[0] : key.picks), 0, 1);
    yield* pluckPart(
      'calm',
      key.calm,
      (sec, si) => calmSets[sec === 'C' ? 1 : sec === 'I' ? (vi + si + 1) % 2 : (vi + (sec === 'K' ? 1 : 0)) % 2],
      0,
      0.92,
    );

    // bass: calm long notes, a season's groove, or a walk when it gets hot
    const bassLine = (pats, w, vel) => {
      let prev = 40,
        i2 = 0,
        last = null;
      for (let s = 0; s < N; s++) {
        while (i2 + 1 < seq.length && seq[i2 + 1].s0 <= s) i2++;
        const { c, s0, s1 } = seq[i2],
          b = Math.floor(s / spb),
          pos = s % spb,
          sp = plan[secOf[s]],
          nx = seq[(i2 + 1) % seq.length].c;
        let ch = pats[b === sp.b0 + sp.n - 1 ? 3 : (b - sp.b0) % 3][pos];
        if (s === s0) ch = 'r';
        if (ch === '.') continue;
        const root = nearest(c.bass, prev, 33, 48),
          next = nearest(nx.bass, prev, 33, 48);
        let m = root;
        if (ch === 'f') m = nearest(c.pcs[2] === c.bass ? c.pcs[0] : c.pcs[2], root + 3, 33, 50);
        else if (ch === 't') m = nearest(c.pcs[1], root + 3, 33, 50);
        else if (ch === 'o') m = root + 12 <= 50 ? root + 12 : root;
        else if (ch === 'n') m = s1 - s <= 4 ? next : root;
        else if (ch === 'a') {
          if (s1 - s > 4 || next === root) m = nearest(c.pcs[2] === c.bass ? c.pcs[0] : c.pcs[2], root, 33, 50);
          else {
            // a scale step into the next bass note, from the side we are on
            const side = root > next ? 1 : -1,
              scale = keyPcs(key),
              ok = (x) => x >= 33 && x !== root && scale.includes(mod12(x));
            m = [next + side, next + 2 * side, next - side, next - 2 * side].find(ok) || root;
          }
        }
        if (last) last.e.len = Math.min(last.e.len, s - last.s - 0.3);
        const e = add(s, 'bass', 'bass', m, vel * arch[s] * (pos === 0 ? 1.06 : s === s0 ? 1 : 0.84), 14, { w });
        last = { e, s };
        if (ch !== 'a') prev = m;
      }
    };
    const B = BASS[key.metre];
    bassLine(B.calm, CALM, 0.6);
    if (!key.scene) {
      bassLine(B.groove[key.bassSet % B.groove.length], GROOVE | COOL, 0.66);
      bassLine(B.walk, GROOVE | HOT, 0.66);
    }
    yield;

    // brushes, clay, muted strings, the frame drum
    if (!key.scene) {
      const BR = BRUSH[key.metre],
        br0 = BR.set[key.brushSet % 4],
        ost = OST[key.metre][key.ostSet % 4],
        dr0 = DRUM[key.metre],
        cl = CLAY[key.metre];
      let ci = 0;
      for (let s = 0; s < N; s++) {
        while (ci + 1 < seq.length && seq[ci + 1].s0 <= s) ci++;
        const c = seq[ci].c,
          sp = plan[secOf[s]],
          b = Math.floor(s / spb) - sp.b0,
          pos = s % spb,
          k = arch[s],
          thin = sp.sec === 'C' || sp.sec === 'I';
        const br = b === sp.n - 1 ? BR.fill[pos] : thin ? BR.thin[pos] : br0[b % 2][pos];
        if (br === 's') add(s, 'brush', 'swish', 0, (pos ? 0.44 : 0.5) * k, 0);
        else if (br === 't') add(s, 'brush', 'tap', 0, 0.5 * k, 0);
        else if (br === 'g') add(s, 'brush', 'tap', 0, 0.22 * k, 0);
        else if (BR.hot[pos] === 'g') add(s, 'brush', 'tap', 0, 0.2 * k, 0, { w: HOT });
        if (key.clay && cl && !thin) {
          const x = cl[b % 2][pos];
          if (x !== '.') add(s, 'clay', x === 'L' ? 'clayLo' : 'clayHi', 0, (x === 'L' ? 0.5 : 0.34) * k, 0);
        }
        const o = ost[pos];
        if (o !== '.') {
          const r = nearest(c.bass, 46, 43, 54),
            m = o === 'f' ? near(c.pcs[2], r) : o === 'o' ? near(c.pcs[0], 52) : o === 't' ? near(c.pcs[1], r) : r;
          add(s, 'mute', 'mute', m, (pos === 0 ? 0.62 : o === 'r' ? 0.4 : 0.52) * k, 1.8);
        }
        const dr = dr0[b % 4][pos];
        if (dr !== '.')
          add(
            s,
            'drum',
            dr === 'L' || dr === 'l' ? 'drumLo' : 'drumHi',
            0,
            { L: 0.6, l: 0.3, H: 0.46, h: 0.24 }[dr] * k,
            0,
          );
      }
    }
    yield;

    // the shadow: the King's motif in the low viol, for a keep in danger and for the last phase of a boss
    if (!key.scene) {
      const V = { lo: 45, hi: 65, c: 53 };
      plan.forEach((P) => {
        if (P.how === 'join' || P.sec === 'L' || (P.sec === 'T' && key.tunes.T.startsWith('L'))) return; // he is singing already
        const s0 = P.b0 * spb,
          lead = sing.subarray(s0, s0 + P.n * spb);
        const line = P.sec === 'K' ? kingUnder(key, P.bars, R, false) : [];
        if (P.sec !== 'K')
          for (let b = 0; b + 3 * P.wide <= P.n; b += 4 * P.wide) {
            const slow = motifCells('king').map((n) => ({
                s: Math.round((n.s * spb) / 10),
                d: n.d,
                len: Math.round((n.len * spb) / 10),
              })),
              f = fitMotif(
                key,
                slow,
                P.bars,
                [0, 0.5, 1].map((x) => Math.round(((b + x * P.wide) * spb) / 2) * 2),
                lead,
                0.9,
              );
            if (f) line.push(...f);
          }
        if (!line.length) return;
        const o = fitOctave(
          line.map((n) => degMidi(key, n.d)),
          V,
        );
        for (const n of line)
          add(s0 + n.s, 'shade', 'viol', degMidi(key, n.d) + o, 0.6 * arch[Math.min(N - 1, s0 + n.s)], n.len, {
            feel: 'shade',
          });
      });
    }
    return { bars, ev, holds, warp, arch, tune, king, plan, spb, steps: N };
  }

  function runAll(v) {
    while (v && typeof v.next === 'function') {
      const r = v.next();
      if (r.done) return r.value;
    }
    return v;
  }
  // The banks a song needs, and the roles it plays on.
  function banksOf(key) {
    const s = new Set([
      'bass',
      key.pad,
      key.calm,
      key.pluck,
      VOICE[key.leads[0]].bank,
      'felt',
      'guitar',
      'viol',
      'tap',
      'swish',
      'lift',
    ]);
    for (const i of key.leads + key.cnt + (key.sting || '')) s.add(VOICE[i].bank);
    if (key.cnt === 'v' && key.leads.includes('v')) s.add('reed');
    if (!key.scene) for (const b of ['bow', 'mute', 'drumLo', 'drumHi']) s.add(b);
    if (key.clay) {
      s.add('clayLo');
      s.add('clayHi');
    }
    return [...s];
  }
  // The banks the first bars of variant v can not do without.
  function coreOf(key, v) {
    const P = planOf(key, v)[0],
      s = new Set(['bass', key.pad, key.calm, 'felt']);
    if (P.sec !== 'I') s.add(VOICE[key.leads[P.who]].bank);
    return [...s];
  }
  function rolesOf(key) {
    const s = new Set(['pad', 'bass', 'calm', 'ans', 'pluck', 'melV']);
    for (const i of key.leads) s.add('mel' + i.toUpperCase());
    s.add('cnt' + key.cnt.toUpperCase());
    if (key.leads.includes(key.cnt)) s.add(key.cnt === 'v' ? 'cntR' : 'cntV');
    if (!key.scene) for (const r of ['brush', 'mute', 'drone', 'cello', 'drum', 'shade']) s.add(r);
    if (key.clay) s.add('clay');
    return [...s];
  }
  function compose(key) {
    const nvar = key.forms.length,
      len = Array.from({ length: nvar }, (_, i) => barsIn(key, i));
    const fit = (a, roles) => {
        a.holds = a.holds.filter((h) => roles.includes(h.r));
        return a;
      },
      roles = rolesOf(key); // a scene has no low strings
    return {
      key,
      name: key.name,
      bpm: key.bpm,
      spb: key.spb,
      beat: key.beat,
      nvar,
      len,
      pcs: keyPcs(key),
      made: [],
      plays: 0,
      banks: banksOf(key),
      core: Array.from({ length: nvar }, (_, i) => coreOf(key, i)),
      roles,
      nbars: len.reduce((a, b) => a + b, 0),
      variant(i) {
        return this.made[i] || (this.made[i] = fit(runAll(arrange(key, i)), roles));
      },
      *make(i) {
        if (!this.made[i]) this.made[i] = fit(yield* arrange(key, i), roles);
      },
      get variants() {
        return Array.from({ length: nvar }, (_, i) => this.variant(i));
      },
    };
  }
  const songCache = new Map();
  function songFor(key) {
    let s = songCache.get(key.id);
    if (!s) {
      s = compose(key);
      songCache.set(key.id, s);
    }
    return s;
  }
  // The chord both keys share that leads home in the new one: the bridge of a season change.
  function pivotChord(from, to) {
    const old = keyPcs(from);
    for (const d of [4, 3, 1, 5, 6, 2]) {
      const p = triadPcs(to, d);
      if (p.every((x) => old.includes(x)) && mod12(p[2] - p[0]) === 7) return { deg: d, pcs: Object.freeze(p) };
    }
    return { deg: 0, pcs: Object.freeze(triadPcs(to, 0)) };
  }

  G.MusicScore = {
    METRES,
    MODES,
    TUNES,
    HARM,
    MOTIFS,
    VOICE,
    PLUCK,
    PICK,
    FORMS,
    ISLANDS,
    SCENES,
    BOSSES,
    SEASONS,
    KEYS,
    TITLE_KEY,
    islandKeys,
    sceneKeys,
    CALM,
    GROOVE,
    HOT,
    COOL,
    rng,
    mod12,
    runAll,
    parseTune,
    parseChord,
    chordsOf,
    harmonyOf,
    chordAt,
    keyFor,
    bossKey,
    biomeOf,
    keyPcs,
    degMidi,
    triadPcs,
    near,
    nearest,
    snapDeg,
    fitOctave,
    voicingsOf,
    moveCost,
    leadVoices,
    voiceLead,
    planOf,
    barsIn,
    arrange,
    compose,
    songFor,
    pivotChord,
    motifCells,
    fitMotif,
    kingUnder,
  };
})();
