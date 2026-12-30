// Sound recipes of the overhaul: new towers and their branches, fusion signatures, what gets hit and how hard, the new
// foes, the five bosses, boons, abilities, menus and the wordless voices. Owner: ov/sound. Loaded before sfx_bank.js.
//
// This file only describes sounds. A pack is one self-contained function (it is also sent, as text, to the worker that
// bakes the bank), and returns id -> recipe; the fields and the kit `k` are explained in src/audio/sfx_bank.js. Every recipe
// is tested against the design bible: nothing pierces, nothing booms, no two variants alike.
//
// How ids are put together, so the hooks can ask for something precise and fall back step by step (Sfx.resolve):
//   archer_shot            the plain tower       archer_a / _b / _c   its branches      archer_a4   a mastery
//   sig_archer_frost       a fusion's signature: it rides on the fused tower's shots, and announces the fusion
//   hit_slime, hit_slime_big   a blow landing on that material, light or heavy     fall_slime   what is left of it
//   boss_kiln_arrive / _cast / _spell / _phase / _death          voice_wren   one speaker's syllables
'use strict';

globalThis.SfxRecipePacks = globalThis.SfxRecipePacks || [];
globalThis.SfxRecipePacks.push(function overhaulPack() {
  const OUT = {};
  const add = (id, spec, build) => {
    OUT[id] = Object.assign({ n: 3, dur: 0.6, lp: 3000, hp: 90, pri: 3 }, spec, { build });
  };

  // ---------- layers ----------
  // Small physical gestures shared by many sounds: (k, r, t: start, a: level, ...).
  const wood = (k, r, t, a, f, h = 0.5) =>
    k.strike({
      t,
      mat: 'plank',
      f: f * (1 + r.j(0.05)),
      d: 0.07 + 6 / f,
      tc: 0.0045 - 0.0018 * h,
      pos: r(),
      amp: a,
      noise: 0.14,
      wide: 0.2,
    });
  const log = (k, r, t, a, f, d = 0.2) =>
    k.strike({ t, mat: 'log', f: f * (1 + r.j(0.04)), d, tc: 0.0055, pos: r(), amp: a, noise: 0.16, wide: 0.25 });
  const thump = (k, r, t, a, f = 126, d = 0.24) =>
    k.strike({
      t,
      mat: 'skin',
      f: f * (1 + r.j(0.05)),
      d,
      tc: 0.0068,
      pos: 0.2 + 0.2 * r(),
      bend: 0.28,
      bendT: 0.035,
      amp: a,
      noise: 0.2,
    });
  const cloth = (k, r, t, a, f = 620, d = 0.07) =>
    k.noise({
      t,
      dur: d * 1.6,
      amp: a,
      color: 'pink',
      a: 0.004,
      d,
      filters: [['bp', f * (1 + r.j(0.12)), f * 0.6, 0.7, d]],
    });
  const dust = (k, r, t, a, f = 1300, d = 0.3) =>
    k.noise({
      t,
      dur: d * 1.3,
      amp: a,
      color: 'pink',
      a: 0.006,
      d,
      filters: [
        ['lp', f * (1 + r.j(0.1)), 260, 0.6, d * 0.7],
        ['hp', 160, 0, 0.6],
      ],
    });
  const whoosh = (k, r, t, a, f0, f1, peak, dur) =>
    k.noise({
      t,
      dur,
      amp: a,
      color: 'pink',
      shape: 'swell',
      peak,
      pow: 1.7,
      d: Math.max(0.05, dur - peak),
      flut: { rate: 26, depth: 0.35 },
      filters: [['bp', f0 * (1 + r.j(0.08)), f1, 0.9, dur]],
    });
  const leaves = (k, r, t, a, spread = 0.3, n = 16, shape = 'hump') => {
    k.debris({ t, spread, n, f: 1050, fj: 0.55, len: 0.008, amp: a, noisy: 0.95, wide: 0.8, shape });
    k.noise({
      t,
      dur: spread * 1.2,
      amp: a * 0.8,
      color: 'pink',
      a: spread * 0.25,
      d: spread,
      flut: { rate: 38, depth: 0.8 },
      filters: [['bp', 900 * (1 + r.j(0.1)), 700, 0.8, spread]],
    });
  };
  const crackle = (k, r, t, a, spread = 0.4, n = 8) =>
    k.debris({ t, spread, n, f: 1120, fj: 0.6, len: 0.006, amp: a, noisy: 0.8, wide: 0.7 });
  const flame = (k, r, t, a, d = 0.4, f = 620) =>
    k.noise({
      t,
      dur: d * 1.3,
      amp: a,
      color: 'pink',
      a: 0.035,
      d,
      flut: { rate: 18, depth: 0.6 },
      filters: [['bp', f * (1 + r.j(0.1)), f * 0.42, 0.7, d * 0.8]],
    });
  const crumbs = (k, r, t, a, spread = 0.25, n = 12) =>
    k.debris({ t, spread, n, f: 1120, fj: 0.5, len: 0.014, amp: a, wide: 0.8 });
  const pebbles = (k, r, t, a, spread = 0.35, n = 10, f = 720) =>
    k.debris({ t, spread, n, f, fj: 0.7, len: 0.018, amp: a, wide: 0.8 });
  const spark = (k, r, t, a, d = 0.16, f = 430) => {
    // a soft spark: unsteady slips on something hollow, never a hiss
    k.creak({
      t,
      dur: d * 1.3,
      rate: 150 + r.j(20),
      rate1: 85,
      jit: 0.55,
      mat: 'gourd',
      f: f * (1 + r.j(0.08)),
      q: 3.5,
      a: 0.004,
      d,
      amp: a,
    });
    k.noise({
      t,
      dur: d,
      amp: a * 0.5,
      color: 'pink',
      a: 0.005,
      d: d * 0.8,
      gate: { rate: 130, min: 0.003, max: 0.007 },
      filters: [['bp', 1150 + r.j(120), 800, 0.8, d]],
    });
  };
  const steam = (k, r, t, a, d = 0.5) =>
    k.noise({
      t,
      dur: d * 1.3,
      amp: a,
      color: 'pink',
      a: 0.03,
      d,
      flut: { rate: 32, depth: 0.45 },
      filters: [['bp', 860 + r.j(120), 440, 0.8, d]],
    });
  const drops = (k, r, t, a, spread = 0.3, n = 6, f = 620) =>
    k.bubbles({ t, spread, n, f, fj: 0.6, rise: 0.4, d: 0.07, amp: a, wide: 0.7 });
  const slime = (k, r, t, a, p = 1) => {
    // a wet mouthful: the skin gives, sucks, and a few bubbles come up
    k.noise({
      t,
      dur: 0.16,
      amp: a * 0.9,
      color: 'pink',
      a: 0.005,
      d: 0.11,
      flut: { rate: 70, depth: 0.7 },
      filters: [
        ['bp', 420 * p, 880 * p, 1.6, 0.07],
        ['lp', 1500, 0, 0.6],
      ],
    });
    k.bubbles({ t: t + 0.012, spread: 0.13, n: 5, f: 300 * p, fj: 0.6, rise: 0.8, d: 0.075, amp: a * 0.8, wide: 0.5 });
  };
  const creakWood = (k, r, t, a, d = 0.3, f = 300, rate = 34, rate1 = 60) =>
    k.creak({ t, dur: d * 1.1, rate, rate1, jit: 0.35, mat: 'log', f: f * (1 + r.j(0.06)), q: 8, a: 0.02, d, amp: a });
  const iron = (k, r, t, a, f, d = 0.4, tc = 0.004) =>
    k.strike({ t, mat: 'plate', f: f * (1 + r.j(0.03)), d, tc, pos: r(), cents: 12, amp: a, noise: 0.16, wide: 0.5 });
  const clay = (k, r, t, a, f, d = 0.12) =>
    k.strike({ t, mat: 'clay', f: f * (1 + r.j(0.05)), d, tc: 0.0036, pos: r(), amp: a, noise: 0.2, wide: 0.35 });
  const hum = (k, t, a, f, dur, peak, partials) =>
    k.tone({
      t,
      f,
      dur,
      shape: 'swell',
      peak,
      pow: 1.5,
      d: dur - peak,
      amp: a,
      partials: partials || [
        [1, 1],
        [1.004, 0.7],
        [2, 0.25],
      ],
    });

  // ---------- towers: the two new ones ----------
  // Thorn: a green vine draws back (a short creak), whips, and its leaves settle.
  const thornShot = (k, r, v, o) => {
    const h = v.force,
      p = 1 + r.j(0.07);
    creakWood(k, r, 0.001, 0.26, 0.09, 350 * p, 70, 120);
    whoosh(k, r, 0.012, 0.55 + 0.2 * h, 420 * p, 980 * p, 0.05, 0.17);
    k.pluck({
      t: 0.045,
      f: 128 * p,
      d: 0.16,
      dur: 0.24,
      amp: 0.34,
      bright: 0.12,
      pick: 0.2 + 0.2 * v.pos,
      filters: [['lp', 900, 0, 0.6]],
    });
    leaves(k, r, 0.05, 0.13 + 0.06 * h, 0.2, 10, 'early');
    if (o === 'a') {
      log(k, r, 0.05, 0.4, 178 * p, 0.18);
      creakWood(k, r, 0.07, 0.2, 0.24, 250, 42, 26);
    }
    if (o === 'b') {
      k.strike({ t: 0.045, mat: 'gourd', f: 330 * p, d: 0.09, tc: 0.004, pos: v.pos, amp: 0.34, noise: 0.1 });
      drops(k, r, 0.08, 0.2, 0.2, 5, 380);
    }
    if (o === 'c') {
      leaves(k, r, 0.03, 0.24, 0.3, 20);
      wood(k, r, 0.055, 0.24, 420 * p, h);
      wood(k, r, 0.1, 0.16, 520 * p, h);
    }
  };
  add('thorn_shot', { cat: 'shot', n: 6, dur: 0.5, lp: 3000, pri: 1, width: 0.3 }, (k, r, v) => thornShot(k, r, v, ''));
  add('impact_thorn', { cat: 'impact', n: 6, dur: 0.34, lp: 2700, pri: 2, width: 0.2 }, (k, r, v) => {
    // a dozen small points going in, and sap
    const p = 1 + r.j(0.08);
    k.debris({ t: 0.001, spread: 0.07, n: 8, f: 700 * p, fj: 0.45, len: 0.01, amp: 0.3, noisy: 0.35, wide: 0.5 });
    wood(k, r, 0.002, 0.36, 300 * p, v.force);
    cloth(k, r, 0.003, 0.4, 520);
    drops(k, r, 0.05, 0.14, 0.14, 3, 420);
  });
  // Beacon: a lamp breathing out. A warm wooden tine, the shade's glow, no bell.
  const beaconShot = (k, r, v, o) => {
    const f = v.f0;
    k.strike({
      t: 0.002,
      mat: 'kalimba',
      f,
      d: 0.6,
      tc: 0.004,
      pos: v.pos,
      cents: 5,
      amp: 0.34,
      noise: 0.05,
      wide: 0.4,
    });
    hum(k, 0, 0.22, f / 2, 0.7, 0.07, [
      [1, 1],
      [1.004, 0.7],
      [2, 0.3],
      [3, 0.1],
    ]);
    whoosh(k, r, 0, 0.18, 420, 820, 0.08, 0.36);
    if (o === 'a') {
      hum(k, 0.02, 0.2, f * 0.75, 0.75, 0.12);
      flame(k, r, 0.01, 0.24, 0.35, 480);
    }
    if (o === 'b') {
      k.strike({ t: 0.03, mat: 'glass', f: f * 1.5, d: 0.5, tc: 0.004, pos: 0.3, cents: 6, amp: 0.18, wide: 0.6 });
    }
    if (o === 'c') {
      k.strike({
        t: 0.05,
        mat: 'bronze',
        f: 760 * (1 + r.j(0.04)),
        d: 0.09,
        tc: 0.003,
        pos: v.pos,
        amp: 0.16,
        wide: 0.6,
      });
      wood(k, r, 0.05, 0.12, 300);
    }
  };
  const BEACON = {
    cat: 'shot',
    roots: [60, 62, 64, 67, 69],
    snap: 'chord',
    dur: 0.8,
    lp: 2700,
    hp: 110,
    width: 0.45,
    wet: 0.2,
  };
  add('beacon_shot', Object.assign({}, BEACON, { n: 5, pri: 2, trim: -3 }), (k, r, v) => beaconShot(k, r, v, ''));
  add('impact_light', { cat: 'impact', n: 5, dur: 0.4, lp: 2600, pri: 3, width: 0.35, trim: -2 }, (k, r, v) => {
    whoosh(k, r, 0, 0.4, 380, 760, 0.03, 0.24);
    crumbs(k, r, 0.02, 0.08, 0.2, 6);
    k.strike({
      t: 0.002,
      mat: 'kalimba',
      f: 440 * (1 + r.j(0.06)),
      d: 0.22,
      tc: 0.004,
      pos: v.pos,
      amp: 0.3,
      noise: 0.1,
    });
  });
  add(
    'beacon_pulse',
    {
      cat: 'step',
      n: 3,
      roots: [57, 60, 64],
      snap: 'chord',
      dur: 1.3,
      lp: 1900,
      hp: 110,
      width: 0.6,
      wet: 0.24,
      trim: -3,
    },
    (k, r, v) => {
      hum(k, 0, 0.4, v.f0, 1.25, 0.4, [
        [1, 1],
        [1.003, 0.7],
        [1.5, 0.25],
        [2, 0.2],
      ]);
      whoosh(k, r, 0, 0.14, 360, 700, 0.4, 0.9);
    },
  );

  // ---------- towers: branches and masteries ----------
  // o is the branch letter, m whether it is the mastery: the same gesture grown bigger, with a longer body.
  const BODY = {
    archer(k, r, v, o, m) {
      const p = (o === 'a' ? 0.86 : o === 'c' ? 1.14 : 1) * (1 + r.j(0.05)),
        h = v.force;
      const string = (t, a, q) => {
        k.pluck({
          t,
          f: 146 * p * q,
          d: 0.24 + 0.1 * m,
          dur: 0.36,
          amp: a,
          bright: 0.14 + 0.14 * h,
          pick: 0.16 + 0.2 * r(),
          filters: [['lp', 1400, 600, 0.6, 0.2]],
        });
        wood(k, r, t + 0.002, a * 0.9, 318 * p * q, h);
      };
      if (o === 'b') {
        string(0.002, 0.34, 1);
        string(0.034 + r() * 0.01, 0.28, 1.09);
        string(0.07 + r() * 0.012, 0.24, 0.94);
        if (m) {
          string(0.104, 0.2, 1.17);
          string(0.136, 0.17, 1.03);
        }
        leaves(k, r, 0.02, 0.07, 0.3, 8);
      } else if (o === 'c') {
        string(0.002, 0.36, 1);
        k.strike({ t: 0.004, mat: 'gourd', f: 300 * p, d: 0.1, tc: 0.003, pos: v.pos, amp: 0.3 });
        whoosh(k, r, 0.01, 0.4, 700, 1200, 0.03, 0.2);
        if (m) k.strike({ t: 0.03, mat: 'bar', f: 392 * p, d: 0.3, tc: 0.004, amp: 0.2, wide: 0.5 });
      } else {
        string(0.002, 0.44, 1);
        k.creak({ t: 0, dur: 0.05, rate: 130, mat: 'log', f: 420 * p, d: 0.05, amp: 0.1 });
        whoosh(k, r, 0.012, 0.5, 1150, 480, 0.022, 0.3);
        if (m) {
          thump(k, r, 0.004, 0.36, 132, 0.2);
          k.pluck({ t: 0.003, f: 97 * p, d: 0.5, dur: 0.55, amp: 0.34, bright: 0.12, filters: [['lp', 800, 0, 0.6]] });
        }
      }
    },
    cannon(k, r, v, o, m) {
      const p = 1 + r.j(0.05),
        h = v.force;
      if (o === 'b') {
        const c = m ? 4 : 3;
        for (let i = 0; i < c; i++) {
          const t = 0.002 + i * (0.05 + r() * 0.014);
          thump(k, r, t, 0.5 - i * 0.07, 142 + 12 * i, 0.18);
          dust(k, r, t, 0.5 - i * 0.07, 1700, 0.18);
          wood(k, r, t + 0.004, 0.2, 262, h);
        }
        pebbles(k, r, 0.1, 0.13, 0.45, 12);
      } else if (o === 'c') {
        thump(k, r, 0.002, 0.5, 136, 0.26);
        k.strike({
          t: 0.003,
          mat: 'plate',
          f: 156 * p,
          d: 0.4 + 0.2 * m,
          tc: 0.0055,
          pos: v.pos,
          cents: 10,
          amp: 0.36,
          wide: 0.4,
        });
        dust(k, r, 0.004, 0.7, 1500, 0.26);
        if (m) crackle(k, r, 0.05, 0.16, 0.4, 9);
      } else {
        k.strike({
          t: 0.002,
          mat: 'skin',
          f: 112 * p,
          d: 0.46 + 0.14 * m,
          tc: 0.0074 - 0.002 * h,
          pos: 0.22,
          bend: 0.36,
          bendT: 0.045,
          amp: 0.66,
          noise: 0.25,
        });
        log(k, r, 0.008, 0.46, 204 * p, 0.2);
        dust(k, r, 0.002, 1, 2100, 0.42);
        pebbles(k, r, 0.09, 0.14, 0.5, 10, 560);
        if (m) {
          log(k, r, 0.1, 0.24, 168, 0.24);
          dust(k, r, 0.09, 0.4, 700, 0.6);
        }
      }
    },
    frost(k, r, v, o, m) {
      const f = v.f0,
        h = v.force;
      if (o === 'b') {
        whoosh(k, r, 0, 0.6, 520, 1150, 0.12, 0.7);
        k.noise({
          t: 0.05,
          dur: 0.7,
          amp: 0.3,
          color: 'pink',
          a: 0.08,
          d: 0.6,
          flut: { rate: 11, depth: 0.7 },
          filters: [['bp', 900, 500, 1.4, 0.5]],
        });
        hum(k, 0, 0.3, f, 0.8, 0.09);
        crumbs(k, r, 0.04, 0.12, 0.4, 12 + 8 * m);
        if (m) hum(k, 0.05, 0.22, f * 1.5, 0.9, 0.2);
      } else if (o === 'c') {
        k.strike({
          t: 0.002,
          mat: 'glass',
          f,
          d: 0.4,
          tc: 0.0028,
          pos: v.pos,
          cents: 7,
          amp: 0.4,
          noise: 0.12,
          wide: 0.4,
        });
        whoosh(k, r, 0.004, 0.44, 1100, 620, 0.02, 0.22);
        wood(k, r, 0.003, 0.22, 380, h);
        if (m) {
          k.strike({ t: 0.05, mat: 'glass', f: f * 1.5, d: 0.5, tc: 0.003, pos: 0.4, cents: 6, amp: 0.26, wide: 0.7 });
          crumbs(k, r, 0.05, 0.16, 0.3, 14);
        }
      } else {
        k.tone({
          f,
          dur: 0.95,
          a: 0.03,
          d: 0.85,
          amp: 0.36,
          partials: [
            [1, 1],
            [1.004, 0.6],
            [0.5, 0.4],
            [2, 0.1, 0.5],
          ],
          vib: { rate: 4.6, depth: 0.003 },
        });
        k.strike({ t: 0.002, mat: 'stone', f: 330, d: 0.07, tc: 0.003, pos: v.pos, amp: 0.24, noise: 0.2 });
        k.creak({
          t: 0.03,
          dur: 0.24,
          rate: 46,
          rate1: 90,
          jit: 0.5,
          mat: 'stone',
          f: 520,
          q: 6,
          a: 0.02,
          d: 0.2,
          amp: 0.13,
        });
        crumbs(k, r, 0.02, 0.2, 0.3, 12);
        if (m)
          k.strike({ t: 0.004, mat: 'glass', f: f * 0.5, d: 1, tc: 0.006, pos: 0.4, cents: 5, amp: 0.34, wide: 0.6 });
      }
    },
    fire(k, r, v, o, m) {
      const p = 1 + r.j(0.07),
        h = v.force;
      if (o === 'b') {
        const c = m ? 3 : 2;
        for (let i = 0; i < c; i++) {
          const t = i * (0.062 + r() * 0.014);
          whoosh(k, r, t, 0.75 - 0.14 * i, 380 * p, (900 + 200 * h) * p, 0.032, 0.2);
          k.tone({
            t,
            f: 196 * p,
            f1: 140 * p,
            glide: 0.08,
            dur: 0.16,
            a: 0.006,
            d: 0.13,
            amp: 0.22,
            partials: [
              [1, 1],
              [2, 0.4],
            ],
          });
        }
        crackle(k, r, 0.04, 0.22, 0.3, 8);
      } else if (o === 'c') {
        flame(k, r, 0, 0.7, 0.42, 520 * p);
        k.bubbles({ t: 0.02, spread: 0.3, n: 7, f: 210, fj: 0.45, rise: 0.5, d: 0.1, amp: 0.26, wide: 0.5 });
        crackle(k, r, 0.06, 0.15, 0.4, 7);
        if (m) {
          thump(k, r, 0.01, 0.4, 128, 0.26);
          flame(k, r, 0.12, 0.4, 0.5, 400);
        }
      } else {
        k.noise({
          dur: 0.42,
          amp: 0.85,
          color: 'pink',
          shape: 'swell',
          peak: 0.1,
          pow: 1.4,
          d: 0.36,
          flut: { rate: 21, depth: 0.4 },
          filters: [['bp', 260 * p, 760 * p, 0.8, 0.13]],
        });
        flame(k, r, 0.09, 0.75, 0.5 + 0.12 * m, 600 * p);
        k.tone({
          f: 147 * p,
          f1: 98 * p,
          glide: 0.3,
          dur: 0.5,
          a: 0.05,
          d: 0.42,
          amp: 0.22,
          partials: [
            [1, 1],
            [2, 0.5, 0.7],
            [3, 0.2, 0.5],
          ],
        });
        crackle(k, r, 0.08, 0.2, 0.5, 10);
        if (m) {
          k.vox({
            t: 0.03,
            dur: 0.5,
            f: 98,
            f1: 116,
            f2: 82,
            breath: 0.6,
            a: 0.06,
            d: 0.42,
            form: [
              [300, 480, 3, 1],
              [820, 640, 4, 0.4],
            ],
            amp: 0.24,
          });
        }
      }
    },
    lightning(k, r, v, o, m) {
      const p = 1 + r.j(0.05),
        h = v.force;
      if (o === 'b') {
        thump(k, r, 0.002, 0.6, 134 * p, 0.3);
        spark(k, r, 0.002, 0.36, 0.14, 390 * p);
        dust(k, r, 0.004, 0.4, 900, 0.3);
        if (m) {
          thump(k, r, 0.075, 0.36, 118, 0.36);
          dust(k, r, 0.07, 0.4, 700, 0.55);
        }
      } else if (o === 'c') {
        k.tone({
          f: 220 * p,
          dur: 0.4,
          shape: 'swell',
          peak: 0.05,
          d: 0.34,
          amp: 0.3,
          partials: [
            [1, 1],
            [1.012, 0.8],
            [2, 0.4],
            [3, 0.16],
          ],
          am: { rate: 27, depth: 0.5 },
        });
        spark(k, r, 0.03, 0.3, 0.18, 500 * p);
        if (m) hum(k, 0, 0.26, 165 * p, 0.6, 0.08);
      } else {
        const c = m ? 4 : 3;
        for (let i = 0; i < c; i++)
          spark(k, r, 0.002 + i * (0.042 + 0.02 * r()), 0.5 - 0.09 * i, 0.11 + 0.03 * i, (400 + 70 * i) * p);
        wood(k, r, 0.002, 0.3, 270 * p, h);
        k.tone({
          f: 196 * p,
          f1: 131 * p,
          glide: 0.2,
          dur: 0.4,
          a: 0.01,
          d: 0.34,
          amp: 0.2,
          partials: [
            [1, 1],
            [2, 0.4],
            [3, 0.15],
          ],
          am: { rate: 38, depth: 0.6 },
        });
      }
    },
    thorn(k, r, v, o, m) {
      thornShot(k, r, v, o);
      if (m) {
        creakWood(k, r, 0.03, 0.3, 0.36, 210, 26, 48);
        thump(k, r, 0.05, 0.3, 130, 0.2);
        leaves(k, r, 0.08, 0.16, 0.4, 16, 'early');
      }
    },
    beacon(k, r, v, o, m) {
      beaconShot(k, r, v, o);
      if (m) {
        hum(k, 0.03, 0.2, v.f0 * 0.75, 0.95, 0.2);
        k.strike({ t: 0.07, mat: 'kalimba', f: v.f0 * 1.5, d: 0.6, tc: 0.004, cents: 5, amp: 0.18, wide: 0.6 });
      }
    },
  };
  const SHOT_SPEC = {
    archer: { dur: 0.6, lp: 3300, hp: 80, width: 0.25, drive: 1.1 },
    cannon: { dur: 0.95, lp: 3000, hp: 80, width: 0.32, drive: 1.8 },
    frost: { dur: 1, lp: 3200, hp: 130, width: 0.45, wet: 0.16, roots: [64, 67, 69, 71], snap: 'chord', trim: -1 },
    fire: { dur: 0.8, lp: 2900, hp: 90, width: 0.35, drive: 1.3 },
    lightning: { dur: 0.7, lp: 2700, hp: 90, width: 0.32, drive: 1.2 },
    thorn: { dur: 0.62, lp: 2900, hp: 80, width: 0.32, drive: 1.1 },
    beacon: Object.assign({}, BEACON, { dur: 1, roots: [60, 62, 64, 67], trim: -3 }),
  };
  for (const key in BODY)
    for (const o of ['a', 'b', 'c'])
      for (const m of [0, 1]) {
        add(
          key + '_' + o + (m ? '4' : ''),
          Object.assign(
            { cat: 'shot', n: 6, lazy: true },
            SHOT_SPEC[key],
            m ? { dur: SHOT_SPEC[key].dur + 0.15, trim: (SHOT_SPEC[key].trim || 0) + 1.5 } : null,
          ),
          (k, r, v) => BODY[key](k, r, v, o, m),
        );
      }

  // ---------- fusion signatures ----------
  // One small idea each, both parents in it. They ride quietly on the fused tower's shots.
  const SIG = {
    archer_cannon(k, r, p) {
      k.pluck({ t: 0.002, f: 87 * p, d: 0.5, dur: 0.6, amp: 0.5, bright: 0.2, filters: [['lp', 1000, 400, 0.6, 0.3]] });
      log(k, r, 0.003, 0.5, 190 * p, 0.2);
      creakWood(k, r, 0.03, 0.2, 0.2, 300, 60, 30);
    }, // a rope as thick as an arm
    archer_frost(k, r, p, f) {
      k.pluck({
        t: 0.002,
        f: f / 2,
        d: 0.6,
        dur: 0.7,
        amp: 0.5,
        bright: 0.18,
        pick: 0.5,
        filters: [['lp', 1500, 0, 0.6]],
      });
      k.strike({ t: 0.004, mat: 'glass', f: f * 1.5, d: 0.5, tc: 0.004, cents: 6, amp: 0.22, wide: 0.5 });
      crumbs(k, r, 0.03, 0.1);
    }, // a string of ice
    archer_fire(k, r, p) {
      k.pluck({ t: 0.002, f: 131 * p, d: 0.24, dur: 0.3, amp: 0.36, bright: 0.15, filters: [['lp', 1200, 0, 0.6]] });
      k.noise({
        t: 0.01,
        dur: 0.5,
        amp: 0.7,
        color: 'pink',
        a: 0.03,
        d: 0.42,
        flut: { rate: 34, depth: 0.85 },
        filters: [['bp', 480 * p, 760, 1, 0.3]],
      });
      crackle(k, r, 0.05, 0.2);
    }, // a rag on fire, flapping
    archer_lightning(k, r, p) {
      k.pluck({ t: 0.002, f: 165 * p, d: 0.3, dur: 0.36, amp: 0.36, bright: 0.3, filters: [['lp', 1600, 0, 0.6]] });
      spark(k, r, 0.02, 0.4, 0.22, 360);
    }, // the string sizzles
    archer_thorn(k, r, p) {
      k.pluck({ t: 0.002, f: 110 * p, d: 0.2, dur: 0.26, amp: 0.4, bright: 0.12, filters: [['lp', 900, 0, 0.6]] });
      creakWood(k, r, 0.012, 0.3, 0.16, 380 * p, 90, 50);
      leaves(k, r, 0.02, 0.2, 0.26, 14);
    }, // a green bow
    cannon_frost(k, r, p) {
      thump(k, r, 0.002, 0.5, 138 * p, 0.2);
      k.strike({ t: 0.03, mat: 'glass', f: 480 * p, d: 0.16, tc: 0.003, cents: 14, amp: 0.3, noise: 0.2, wide: 0.5 });
      crumbs(k, r, 0.03, 0.34, 0.45, 24);
    }, // a snowball full of ice
    cannon_fire(k, r, p) {
      thump(k, r, 0.002, 0.46, 130 * p, 0.24);
      flame(k, r, 0.03, 0.9, 0.55, 520);
      k.bubbles({ t: 0.08, spread: 0.45, n: 8, f: 190, fj: 0.4, rise: 0.5, d: 0.1, amp: 0.2, wide: 0.6 });
      crackle(k, r, 0.1, 0.16, 0.5, 9);
    }, // pitch, burning
    cannon_lightning(k, r, p) {
      for (let i = 0; i < 4; i++) thump(k, r, 0.002 + i * 0.062 + r() * 0.016, 0.5 - 0.1 * i, (142 - 6 * i) * p, 0.3);
      dust(k, r, 0.01, 0.5, 620, 0.7);
      spark(k, r, 0.004, 0.2, 0.12, 360);
    }, // thunder two valleys away
    cannon_thorn(k, r, p) {
      k.strike({
        t: 0.002,
        mat: 'gourd',
        f: 236 * p,
        d: 0.16,
        tc: 0.004,
        bend: 0.2,
        bendT: 0.02,
        amp: 0.6,
        noise: 0.2,
      });
      k.debris({ t: 0.03, spread: 0.45, n: 26, f: 620, fj: 0.4, len: 0.008, amp: 0.3, noisy: 0.3, wide: 0.9 });
    }, // a pod bursts, its seeds rattle
    fire_frost(k, r, p) {
      steam(k, r, 0.002, 0.9, 0.6);
      drops(k, r, 0.03, 0.2, 0.4, 8, 520 * p);
      k.strike({ t: 0.002, mat: 'iron', f: 330 * p, d: 0.1, tc: 0.004, amp: 0.16 });
    }, // a lid lifts off a kettle
    frost_lightning(k, r, p, f) {
      k.tone({
        f,
        dur: 0.7,
        a: 0.02,
        d: 0.6,
        amp: 0.36,
        partials: [
          [1, 1],
          [1.011, 0.9],
          [1.5, 0.3],
        ],
        am: { rate: 22, depth: 0.6 },
      });
      k.strike({ t: 0.002, mat: 'glass', f, d: 0.4, tc: 0.0036, cents: 9, amp: 0.2, wide: 0.5 });
      spark(k, r, 0.02, 0.2, 0.2, 480);
    }, // a rim that purrs
    frost_thorn(k, r, p, f) {
      leaves(k, r, 0.001, 0.26, 0.24, 18);
      crumbs(k, r, 0.01, 0.24, 0.3, 16);
      k.strike({ t: 0.003, mat: 'glass', f, d: 0.3, tc: 0.004, cents: 7, amp: 0.2, wide: 0.5 });
      creakWood(k, r, 0.02, 0.14, 0.2, 400, 40, 80);
    }, // frozen leaves
    fire_lightning(k, r, p) {
      k.tone({
        f: 165 * p,
        f1: 220 * p,
        glide: 0.3,
        dur: 0.6,
        shape: 'swell',
        peak: 0.12,
        d: 0.45,
        amp: 0.4,
        partials: [
          [1, 1],
          [1.013, 0.9],
          [2, 0.5],
          [2.03, 0.4],
          [3, 0.16],
        ],
        am: { rate: 31, depth: 0.55 },
      });
      flame(k, r, 0.01, 0.4, 0.4, 560);
      spark(k, r, 0.06, 0.18, 0.2, 420);
    }, // a coil warming up
    fire_thorn(k, r, p) {
      k.debris({
        t: 0.002,
        spread: 0.5,
        n: 24,
        f: 880 * p,
        fj: 0.7,
        len: 0.007,
        amp: 0.4,
        noisy: 0.6,
        wide: 0.9,
        shape: 'even',
      });
      flame(k, r, 0, 0.5, 0.5, 520);
      for (let i = 0; i < 3; i++) wood(k, r, 0.05 + 0.13 * i + 0.05 * r(), 0.3 - 0.06 * i, 380 + 80 * r(), 0.8);
    }, // brushwood catching
    lightning_thorn(k, r, p) {
      k.vox({
        t: 0.002,
        dur: 0.5,
        f: 131 * p,
        f1: 147 * p,
        f2: 123 * p,
        breath: 0.15,
        jit: 0.03,
        am: { rate: 29, depth: 0.7 },
        a: 0.03,
        d: 0.44,
        form: [
          [340, 420, 5, 1],
          [900, 760, 6, 0.4],
        ],
        amp: 0.5,
      });
      leaves(k, r, 0.02, 0.16, 0.3, 12);
      wood(k, r, 0.002, 0.2, 320);
    }, // a hive in a hollow tree
  };
  for (const id in SIG)
    add(
      'sig_' + id,
      {
        cat: 'sig',
        n: 4,
        dur: 0.95,
        lp: 2900,
        hp: 80,
        pri: 4,
        lazy: true,
        width: 0.42,
        wet: 0.16,
        drive: 1.1,
        roots: /frost/.test(id) && !/cannon|fire/.test(id) ? [62, 64, 67, 69] : undefined,
        snap: 'chord',
      },
      (k, r, v) => SIG[id](k, r, 1 + r.j(0.05), v.f0),
    );

  // ---------- blows, by what they land on ----------
  // Light (an arrow, a thorn) and heavy (a mastery, a critical hit, a cannonball).
  const HIT = {
    cloth(k, r, v, b) {
      cloth(k, r, 0.002, 0.7, b ? 430 : 600, b ? 0.12 : 0.07);
      k.tone({
        f: b ? 185 : 210,
        f1: b ? 131 : 142,
        glide: 0.04,
        dur: 0.14,
        a: 0.002,
        d: b ? 0.12 : 0.08,
        amp: b ? 0.28 : 0.36,
        partials: [
          [1, 1],
          [2, 0.35, 0.7],
          [3, 0.12, 0.5],
        ],
      });
      wood(k, r, 0.002, b ? 0.3 : 0.22, b ? 210 : 270, v.force);
      if (b) leaves(k, r, 0.02, 0.05, 0.16, 5);
    },
    plate(k, r, v, b) {
      k.strike({
        t: 0.002,
        mat: 'plate',
        f: (b ? 176 : 262) * (1 + r.j(0.05)),
        d: b ? 0.42 : 0.24,
        tc: 0.0034 - 0.001 * v.force,
        pos: v.pos,
        cents: 14,
        amp: 0.4,
        noise: 0.18,
        wide: 0.35,
      });
      wood(k, r, 0.003, 0.34, b ? 170 : 225, 0.2);
      if (b) {
        thump(k, r, 0.004, 0.34, 130, 0.16);
        k.creak({ t: 0.05, dur: 0.12, rate: 60, jit: 0.5, mat: 'iron', f: 420, d: 0.1, amp: 0.06 });
      }
    },
    shield(k, r, v, b) {
      k.strike({
        t: 0.002,
        mat: 'bronze',
        f: (b ? 247 : 294) * (1 + r.j(0.04)),
        d: b ? 0.6 : 0.42,
        tc: 0.0032 - 0.001 * v.force,
        pos: v.pos,
        cents: 7,
        amp: 0.42,
        noise: 0.12,
        wide: 0.5,
      });
      log(k, r, 0.003, 0.3, b ? 170 : 230, 0.1);
    },
    slime(k, r, v, b) {
      slime(k, r, 0.002, 0.6, (b ? 0.72 : 1) * (1 + r.j(0.1)));
      k.tone({
        f: b ? 147 : 175,
        f1: b ? 215 : 260,
        glide: 0.09,
        dur: 0.12,
        a: 0.004,
        d: 0.1,
        amp: b ? 0.2 : 0.3,
        partials: [
          [1, 1],
          [2, 0.4],
        ],
      });
      if (b) drops(k, r, 0.09, 0.18, 0.24, 6, 340);
    },
    wood(k, r, v, b) {
      log(k, r, 0.002, 0.6, (b ? 172 : 262) * (1 + r.j(0.05)), b ? 0.2 : 0.11);
      wood(k, r, 0.003, 0.34, b ? 330 : 440, v.force);
      k.debris({
        t: 0.008,
        spread: b ? 0.22 : 0.1,
        n: b ? 9 : 4,
        f: 900,
        fj: 0.4,
        len: 0.007,
        amp: 0.13,
        noisy: 0.6,
        wide: 0.6,
      });
    },
    stone(k, r, v, b) {
      k.strike({
        t: 0.002,
        mat: 'stone',
        f: (b ? 178 : 270) * (1 + r.j(0.06)),
        d: b ? 0.14 : 0.08,
        tc: 0.0034 - 0.001 * v.force,
        pos: v.pos,
        amp: 0.6,
        noise: 0.24,
      });
      pebbles(k, r, 0.015, 0.15, b ? 0.3 : 0.14, b ? 11 : 5, 760);
      if (b) thump(k, r, 0.004, 0.3, 128, 0.14);
    },
    clay(k, r, v, b) {
      clay(k, r, 0.002, 0.56, b ? 196 : 294, b ? 0.18 : 0.11);
      if (b) thump(k, r, 0.004, 0.3, 124, 0.16);
      k.debris({
        t: 0.012,
        spread: b ? 0.26 : 0.12,
        n: b ? 9 : 4,
        f: 560,
        fj: 0.5,
        len: 0.02,
        amp: 0.16,
        noisy: 0.15,
        wide: 0.7,
      });
    },
    feather(k, r, v, b) {
      cloth(k, r, 0.002, 0.6, 760, 0.09);
      k.noise({
        t: 0.03,
        dur: 0.24,
        amp: 0.4,
        color: 'pink',
        a: 0.02,
        d: 0.2,
        flut: { rate: 34, depth: 0.95 },
        filters: [['bp', 560 * (1 + r.j(0.1)), 380, 1, 0.2]],
      });
      wood(k, r, 0.002, b ? 0.3 : 0.16, 250, v.force);
    },
    water(k, r, v, b) {
      k.noise({
        dur: 0.22,
        amp: 0.6,
        color: 'pink',
        a: 0.005,
        d: b ? 0.2 : 0.12,
        filters: [['bp', 900 * (1 + r.j(0.1)), 380, 0.7, 0.12]],
      });
      k.bubbles({
        t: 0.008,
        spread: b ? 0.24 : 0.12,
        n: b ? 9 : 5,
        f: b ? 300 : 430,
        fj: 0.6,
        rise: 0.6,
        d: 0.09,
        amp: 0.4,
        wide: 0.6,
      });
    },
    shade(k, r, v, b) {
      k.vox({
        t: 0,
        dur: 0.3,
        f: b ? 110 : 139,
        f1: b ? 98 : 117,
        breath: 0.8,
        a: 0.012,
        d: 0.24,
        form: [
          [520 * (1 + r.j(0.1)), 330, 2.4, 1],
          [1150, 800, 4, 0.3],
        ],
        amp: 0.5,
      });
      cloth(k, r, 0.002, 0.34, 420, 0.08);
    },
  };
  const HIT_SPEC = {
    cloth: { drive: 1.2 },
    plate: { width: 0.15, lp: 2800, room: 0.3 },
    shield: { width: 0.3, lp: 2900 },
    slime: { lp: 2300, width: 0.2 },
    wood: { drive: 1.1, room: 0.3 },
    stone: { drive: 1.2 },
    clay: { room: 0.3, lp: 2700 },
    feather: { width: 0.2 },
    water: { width: 0.3 },
    shade: { width: 0.4, lp: 2000, wet: 0.24 },
  };
  for (const m in HIT)
    for (const b of [0, 1])
      add(
        'hit_' + m + (b ? '_big' : ''),
        Object.assign(
          { cat: 'impact', n: 6, dur: b ? 0.65 : 0.42, lp: 2700, hp: 90, pri: m === 'cloth' || m === 'plate' ? 1 : 3 },
          HIT_SPEC[m],
        ),
        (k, r, v) => HIT[m](k, r, v, b),
      );

  // What is left of a foe: a quiet layer under its kill note.
  const FALL = {
    plate(k, r) {
      iron(k, r, 0.02, 0.4, 208, 0.34);
      iron(k, r, 0.1 + 0.03 * r(), 0.2, 262, 0.22);
      thump(k, r, 0.05, 0.4, 126, 0.2);
      pebbles(k, r, 0.09, 0.1, 0.35, 8, 600);
    },
    slime(k, r) {
      slime(k, r, 0.002, 0.6, 0.8);
      drops(k, r, 0.08, 0.3, 0.45, 11, 360);
    },
    wood(k, r) {
      k.creak({ t: 0, dur: 0.1, rate: 160, jit: 0.6, mat: 'log', f: 340, d: 0.08, amp: 0.3 });
      log(k, r, 0.05, 0.4, 210, 0.14);
      wood(k, r, 0.11, 0.24, 330);
      wood(k, r, 0.17, 0.15, 410);
      leaves(k, r, 0.08, 0.12, 0.4, 14, 'early');
    },
    stone(k, r) {
      k.strike({ t: 0.004, mat: 'stone', f: 190, d: 0.12, tc: 0.005, amp: 0.45, noise: 0.2 });
      k.debris({ t: 0.03, spread: 0.55, n: 22, f: 560, fj: 0.8, len: 0.02, amp: 0.3, noisy: 0.4, wide: 0.9 });
      dust(k, r, 0.02, 0.4, 900, 0.4);
    },
    feather(k, r) {
      k.noise({
        dur: 0.6,
        amp: 0.7,
        color: 'pink',
        a: 0.02,
        d: 0.55,
        flut: { rate: 19, depth: 0.95 },
        filters: [['bp', 640, 330, 1, 0.5]],
      });
      cloth(k, r, 0.42, 0.3, 360, 0.1);
    },
    shade(k, r) {
      k.vox({
        t: 0,
        dur: 0.95,
        f: 147,
        f1: 131,
        f2: 98,
        breath: 0.85,
        a: 0.06,
        d: 0.85,
        form: [
          [620, 300, 2.2, 1],
          [1200, 700, 4, 0.3],
        ],
        amp: 0.6,
      });
      void r;
    },
    cloth(k, r) {
      cloth(k, r, 0.002, 0.6, 520, 0.12);
      k.tone({
        t: 0.05,
        f: 175,
        f1: 131,
        glide: 0.06,
        dur: 0.14,
        a: 0.004,
        d: 0.12,
        amp: 0.26,
        partials: [
          [1, 1],
          [2, 0.4],
        ],
      });
      dust(k, r, 0.05, 0.4, 800, 0.24);
    },
  };
  for (const m in FALL)
    add(
      'fall_' + m,
      { cat: 'fall', n: 4, dur: m === 'shade' ? 1 : 0.8, lp: 2500, hp: 85, pri: 3, width: 0.4 },
      (k, r) => FALL[m](k, r),
    );

  // ---------- reactions and afflictions ----------
  add('react_wildfire', { cat: 'reaction', n: 4, dur: 0.95, lp: 2700, hp: 90, width: 0.5, drive: 1.3 }, (k, r) => {
    // poison gas takes light: a soft whump, then it runs through the leaves
    k.noise({
      dur: 0.3,
      amp: 0.8,
      color: 'pink',
      shape: 'swell',
      peak: 0.05,
      pow: 1.6,
      d: 0.24,
      filters: [['bp', 260, 900, 0.8, 0.07]],
    });
    thump(k, r, 0.03, 0.34, 132, 0.2);
    flame(k, r, 0.05, 0.7, 0.65, 640);
    k.debris({
      t: 0.05,
      spread: 0.6,
      n: 24,
      f: 980,
      fj: 0.6,
      len: 0.007,
      amp: 0.26,
      noisy: 0.8,
      wide: 0.9,
      shape: 'even',
    });
    drops(k, r, 0.01, 0.16, 0.2, 5, 330);
  });
  add(
    'react_prism',
    {
      cat: 'reaction',
      n: 4,
      roots: [59, 62, 64, 67],
      snap: 'chord',
      dur: 0.9,
      lp: 2700,
      hp: 110,
      pri: 3,
      width: 0.55,
      trim: -1,
      wet: 0.2,
    },
    (k, r, v) => {
      // light goes into ice and comes out as three
      k.strike({ t: 0.002, mat: 'glass', f: v.f0, d: 0.5, tc: 0.0042, pos: v.pos, cents: 7, amp: 0.34, wide: 0.4 });
      for (let i = 0; i < 3; i++) tine(k, 0.06 + 0.05 * i, v.f0 * [1, 1.25, 1.5][i], 0.2 - 0.03 * i, 0.45);
      whoosh(k, r, 0, 0.3, 420, 980, 0.07, 0.3);
    },
  );
  add(
    'react_photosynth',
    {
      cat: 'reaction',
      n: 4,
      roots: [62, 64, 67, 69],
      snap: 'chord',
      dur: 1.1,
      lp: 2500,
      hp: 110,
      width: 0.55,
      wet: 0.2,
    },
    (k, r, v) => {
      // light on roots: something opens
      hum(k, 0, 0.34, v.f0, 1, 0.16, [
        [1, 1],
        [1.004, 0.7],
        [1.5, 0.35],
        [2, 0.2],
      ]);
      leaves(k, r, 0.03, 0.16, 0.5, 18);
      creakWood(k, r, 0, 0.14, 0.3, 380, 30, 70);
      k.strike({ t: 0.12, mat: 'kalimba', f: v.f0 * 1.5, d: 0.6, tc: 0.004, amp: 0.2, wide: 0.6 });
    },
  );
  add('poison', { cat: 'status', n: 5, dur: 0.5, lp: 2000, hp: 110, width: 0.4 }, (k, r) => {
    k.bubbles({ t: 0.002, spread: 0.3, n: 8, f: 340, fj: 0.55, rise: 0.7, d: 0.08, amp: 0.4, wide: 0.7 });
    k.noise({
      dur: 0.36,
      amp: 0.2,
      color: 'pink',
      a: 0.03,
      d: 0.3,
      flut: { rate: 40, depth: 0.7 },
      filters: [['bp', 700, 420, 1, 0.3]],
    });
  });
  add('root', { drive: 1.6, cat: 'status', n: 5, dur: 0.6, lp: 2500, hp: 85, width: 0.35, room: 0.2 }, (k, r) => {
    creakWood(k, r, 0.001, 0.46, 0.24, 260, 36, 95);
    k.debris({
      t: 0.06,
      spread: 0.2,
      n: 9,
      f: 520,
      fj: 0.6,
      len: 0.014,
      amp: 0.2,
      noisy: 0.6,
      wide: 0.6,
      shape: 'hump',
    });
    log(k, r, 0.2, 0.42, 196, 0.13);
  });
  add('silence', { cat: 'spell', n: 3, dur: 1, lp: 1700, hp: 80, width: 0.4, trim: -3, wet: 0.2 }, (k, r) => {
    // a hand closes over the tower: air drawn in, then wool
    k.noise({
      dur: 0.5,
      amp: 0.6,
      color: 'pink',
      shape: 'swell',
      peak: 0.24,
      pow: 2.2,
      d: 0.05,
      filters: [['bp', 900, 320, 1, 0.24]],
    });
    thump(k, r, 0.25, 0.6, 118, 0.2);
    cloth(k, r, 0.25, 0.6, 340, 0.2);
    k.vox({
      t: 0.24,
      dur: 0.7,
      f: 117,
      f1: 110,
      f2: 92,
      breath: 0.4,
      a: 0.03,
      d: 0.6,
      form: [[320, 260, 4, 1]],
      amp: 0.26,
    });
  });
  add('silence_end', { cat: 'status', n: 3, dur: 0.6, lp: 2400, hp: 100, width: 0.4 }, (k, r) => {
    whoosh(k, r, 0, 0.5, 320, 900, 0.12, 0.4);
    wood(k, r, 0.13, 0.34, 330);
    crackle(k, r, 0.12, 0.12, 0.3, 6);
  });
  add('hex_throw', { cat: 'status', n: 4, dur: 0.6, lp: 2100, hp: 90, width: 0.4 }, (k, r) => {
    whoosh(k, r, 0, 0.6, 300, 780, 0.16, 0.45);
    k.vox({
      t: 0,
      dur: 0.45,
      f: 131,
      f1: 165,
      f2: 123,
      breath: 0.5,
      vib: { rate: 9, depth: 0.03 },
      a: 0.08,
      d: 0.34,
      form: [
        [380, 620, 4, 1],
        [1000, 860, 5, 0.3],
      ],
      amp: 0.3,
    });
  });

  // ---------- foes ----------
  add('wing_beat', { cat: 'step', n: 6, dur: 0.3, lp: 1700, hp: 90, width: 0.25, trim: 1 }, (k, r) => {
    // leather sails: down (full), up (thin)
    k.noise({
      dur: 0.16,
      amp: 0.9,
      color: 'pink',
      shape: 'swell',
      peak: 0.045,
      pow: 1.5,
      d: 0.1,
      filters: [['bp', 300 * (1 + r.j(0.1)), 560, 0.9, 0.06]],
    });
    k.noise({
      t: 0.13,
      dur: 0.14,
      amp: 0.36,
      color: 'pink',
      shape: 'swell',
      peak: 0.04,
      pow: 1.4,
      d: 0.08,
      filters: [['bp', 620, 420, 1, 0.08]],
    });
    k.creak({ t: 0.03, dur: 0.05, rate: 120, mat: 'gourd', f: 330, d: 0.05, amp: 0.06 });
  });
  add('burrow_in', { cat: 'status', n: 4, dur: 0.85, lp: 2200, hp: 80, width: 0.45, trim: 2 }, (k, r) => {
    k.debris({
      t: 0,
      spread: 0.6,
      n: 34,
      f: 520,
      fj: 0.7,
      len: 0.016,
      amp: 0.34,
      noisy: 0.6,
      wide: 0.8,
      shape: 'hump',
    });
    k.noise({
      dur: 0.75,
      amp: 0.7,
      color: 'pink',
      a: 0.06,
      d: 0.6,
      flut: { rate: 22, depth: 0.7 },
      filters: [['bp', 640, 240, 0.8, 0.6]],
    });
    thump(k, r, 0.5, 0.24, 120, 0.2);
  });
  add('burrow_out', { cat: 'status', n: 4, dur: 0.8, lp: 2400, hp: 80, width: 0.45, trim: 2 }, (k, r) => {
    k.noise({
      dur: 0.4,
      amp: 0.5,
      color: 'pink',
      shape: 'swell',
      peak: 0.16,
      pow: 2,
      d: 0.2,
      flut: { rate: 26, depth: 0.6 },
      filters: [['bp', 240, 620, 0.8, 0.18]],
    });
    thump(k, r, 0.15, 0.5, 128, 0.18);
    k.strike({ t: 0.155, mat: 'stone', f: 230, d: 0.08, tc: 0.005, amp: 0.3 });
    k.debris({ t: 0.16, spread: 0.55, n: 26, f: 620, fj: 0.8, len: 0.016, amp: 0.34, noisy: 0.5, wide: 0.9 });
  });
  add('burrow_roll', { cat: 'step', n: 5, dur: 0.55, lp: 900, hp: 80, width: 0.3 }, (k, r) => {
    k.noise({
      dur: 0.5,
      amp: 0.8,
      color: 'brown',
      a: 0.12,
      d: 0.36,
      flut: { rate: 15, depth: 0.8 },
      filters: [['bp', 230 * (1 + r.j(0.1)), 180, 0.8, 0.4]],
    });
    k.debris({
      t: 0.04,
      spread: 0.4,
      n: 10,
      f: 400,
      fj: 0.5,
      len: 0.012,
      amp: 0.16,
      noisy: 0.7,
      wide: 0.7,
      shape: 'even',
    });
  });
  add('split', { cat: 'status', n: 4, dur: 0.8, lp: 2300, hp: 90, width: 0.5, trim: 3 }, (k, r) => {
    k.creak({
      t: 0,
      dur: 0.14,
      rate: 60,
      rate1: 190,
      jit: 0.4,
      mat: 'gourd',
      f: 280,
      q: 4,
      a: 0.02,
      d: 0.13,
      amp: 0.3,
    });
    slime(k, r, 0.1, 0.7, 0.9);
    slime(k, r, 0.2 + 0.03 * r(), 0.5, 1.25);
    slime(k, r, 0.29 + 0.04 * r(), 0.36, 1.5);
    drops(k, r, 0.16, 0.2, 0.5, 9, 420);
  });
  add('slime_step', { cat: 'step', n: 6, dur: 0.24, lp: 1600, hp: 90, width: 0.2 }, (k, r) =>
    slime(k, r, 0.002, 0.6, 0.85 + 0.4 * r()),
  );
  add('herald_drum', { cat: 'step', n: 5, dur: 0.7, lp: 1500, hp: 80, width: 0.2, trim: 2 }, (k, r) => {
    // a hand drum on a belt and a banner in the wind
    const hit = (t, a, f) =>
      k.strike({
        t,
        mat: 'skin',
        f: f * (1 + r.j(0.02)),
        d: 0.2,
        tc: 0.0062,
        pos: 0.25,
        bend: 0.15,
        bendT: 0.03,
        amp: a,
        noise: 0.25,
      });
    hit(0.002, 0.6, 165);
    hit(0.19 + r.j(0.008), 0.3, 208);
    hit(0.28 + r.j(0.008), 0.42, 165);
    k.noise({
      t: 0.1,
      dur: 0.5,
      amp: 0.22,
      color: 'pink',
      a: 0.08,
      d: 0.4,
      flut: { rate: 13, depth: 0.9 },
      filters: [['bp', 520, 0, 0.9]],
    });
  });
  add('shade_breath', { cat: 'step', n: 5, dur: 1.3, lp: 1500, hp: 90, width: 0.6, wet: 0.3 }, (k, r) => {
    const f = 117 * (1 + r.j(0.08));
    k.vox({
      dur: 1.25,
      f,
      f1: f * 1.06,
      f2: f * 0.86,
      breath: 0.9,
      a: 0.35,
      d: 0.85,
      form: [
        [300, 560, 3, 1],
        [900, 1100, 5, 0.3],
      ],
      amp: 0.5,
    });
  });
  add(
    'reveal',
    {
      cat: 'status',
      n: 3,
      roots: [57, 60, 62],
      snap: 'chord',
      dur: 1,
      lp: 2400,
      hp: 100,
      width: 0.5,
      wet: 0.2,
      trim: 2,
    },
    (k, r, v) => {
      k.vox({ dur: 0.7, f: 156, f1: 131, f2: 98, breath: 0.85, a: 0.02, d: 0.6, form: [[800, 340, 2.4, 1]], amp: 0.4 });
      cloth(k, r, 0.01, 0.4, 700, 0.16);
      k.strike({ t: 0.1, mat: 'kalimba', f: v.f0 * 2, d: 0.7, tc: 0.004, cents: 6, amp: 0.3, wide: 0.5 });
      hum(k, 0.06, 0.2, v.f0, 0.85, 0.2);
    },
  );
  add('elite_arrive', { cat: 'spell', n: 3, dur: 1, lp: 1900, hp: 80, width: 0.35, trim: -4, wet: 0.16 }, (k, r) => {
    thump(k, r, 0.002, 0.6, 132, 0.34);
    thump(k, r, 0.2, 0.5, 124, 0.4);
    iron(k, r, 0.21, 0.2, 262, 0.5, 0.006);
    dust(k, r, 0.2, 0.4, 700, 0.5);
  });

  // ---------- bosses ----------
  // Each is made of one thing. Arrival and death are ceremonies; `cast` gathers for a second and is timed to end as
  // the blow lands (`peak` says when it is fullest); `spell` is that blow.
  const BOSS = {
    warden: {
      // iron: a gate that walks
      arrive(k, r) {
        iron(k, r, 0.05, 0.5, 131, 1.2, 0.006);
        thump(k, r, 0.05, 0.5, 116, 0.4);
        iron(k, r, 0.72, 0.6, 117, 1.4, 0.006);
        thump(k, r, 0.72, 0.6, 112, 0.5);
        k.creak({
          t: 0.18,
          dur: 0.5,
          rate: 24,
          rate1: 40,
          jit: 0.4,
          mat: 'iron',
          f: 290,
          q: 12,
          a: 0.08,
          d: 0.4,
          amp: 0.2,
        });
        k.debris({ t: 0.76, spread: 0.7, n: 12, f: 640, fj: 0.4, len: 0.03, amp: 0.1, noisy: 0.1, wide: 0.9 });
        k.vox({
          t: 0.85,
          dur: 1.2,
          f: 82,
          f1: 92,
          f2: 73,
          breath: 0.5,
          am: { rate: 19, depth: 0.4 },
          a: 0.2,
          d: 0.9,
          form: [
            [310, 420, 4, 1],
            [700, 560, 4, 0.4],
          ],
          amp: 0.34,
        });
      },
      cast(k, r) {
        k.creak({
          t: 0,
          dur: 1.05,
          rate: 18,
          rate1: 74,
          jit: 0.3,
          mat: 'plate',
          f: 175,
          q: 10,
          shape: 'swell',
          peak: 0.95,
          pow: 1.4,
          d: 0.16,
          amp: 0.55,
        });
        whoosh(k, r, 0.2, 0.4, 260, 620, 0.75, 0.95);
        iron(k, r, 0.02, 0.24, 233, 0.4, 0.005);
        iron(k, r, 0.5, 0.2, 262, 0.4, 0.005);
      },
      spell(k, r) {
        for (let i = 0; i < 3; i++) {
          const t = 0.002 + i * 0.085 + 0.01 * r();
          iron(k, r, t, 0.55 - 0.12 * i, 147 + 22 * i, 0.8, 0.004);
          log(k, r, t, 0.4 - 0.08 * i, 170 + 12 * i, 0.16);
        }
        thump(k, r, 0.002, 0.5, 118, 0.3);
        dust(k, r, 0.02, 0.5, 900, 0.5);
      },
      phase(k, r) {
        k.strike({ t: 0.002, mat: 'plate', f: 208, d: 0.6, tc: 0.0028, amp: 0.5, noise: 0.4, cents: 18, wide: 0.5 });
        k.creak({ t: 0.03, dur: 0.3, rate: 90, rate1: 40, jit: 0.6, mat: 'iron', f: 360, d: 0.26, amp: 0.2 });
        iron(k, r, 0.34, 0.4, 165, 0.7, 0.005);
        iron(k, r, 0.5, 0.26, 196, 0.5, 0.004);
        iron(k, r, 0.6, 0.18, 233, 0.4, 0.004);
        k.vox({
          t: 0.5,
          dur: 1,
          f: 87,
          f1: 104,
          f2: 78,
          breath: 0.45,
          am: { rate: 22, depth: 0.5 },
          a: 0.14,
          d: 0.8,
          form: [
            [360, 480, 4, 1],
            [780, 600, 4, 0.4],
          ],
          amp: 0.36,
        });
      },
      death(k, r) {
        const at = [0.1, 0.42, 0.66, 0.86, 1.04, 1.18, 1.5];
        at.forEach((t, i) => {
          iron(k, r, t, 0.5 - 0.05 * i, [147, 131, 175, 156, 196, 208, 110][i], i === 6 ? 1.5 : 0.7, 0.0055);
        });
        thump(k, r, 0.42, 0.5, 118, 0.3);
        thump(k, r, 1.5, 0.7, 110, 0.5);
        dust(k, r, 1.5, 0.8, 900, 1);
        k.vox({
          t: 0,
          dur: 1.1,
          f: 92,
          f1: 82,
          f2: 62,
          breath: 0.6,
          a: 0.06,
          d: 1,
          form: [[420, 280, 4, 1]],
          amp: 0.34,
        });
        k.debris({ t: 1.52, spread: 1.1, n: 16, f: 600, fj: 0.5, len: 0.028, amp: 0.12, noisy: 0.1, wide: 0.9 });
      },
    },
    tidemother: {
      // water: a swell with somebody in it
      arrive(k, r) {
        k.noise({
          dur: 2.4,
          amp: 0.8,
          color: 'pink',
          shape: 'swell',
          peak: 0.9,
          pow: 1.4,
          d: 1.7,
          flut: { rate: 6, depth: 0.45 },
          filters: [['bp', 300, 760, 0.6, 0.9]],
        });
        k.vox({
          t: 0.35,
          dur: 1.9,
          f: 104,
          f1: 156,
          f2: 98,
          mid: 0.45,
          breath: 0.12,
          soft: 2.5,
          vib: { rate: 4.2, depth: 0.02 },
          a: 0.4,
          d: 1.5,
          form: [
            [290, 460, 5, 1],
            [640, 780, 6, 0.3],
          ],
          amp: 0.5,
        });
        k.bubbles({
          t: 0.5,
          spread: 1.7,
          n: 26,
          f: 330,
          fj: 0.8,
          rise: 0.5,
          d: 0.1,
          amp: 0.2,
          wide: 0.9,
          shape: 'hump',
        });
      },
      cast(k, r) {
        k.noise({
          dur: 1.1,
          amp: 0.34,
          color: 'pink',
          shape: 'swell',
          peak: 0.95,
          pow: 1.5,
          d: 0.14,
          flut: { rate: 9, depth: 0.4 },
          filters: [['bp', 900, 330, 0.8, 0.95]],
        });
        k.bubbles({
          t: 0.06,
          spread: 0.88,
          n: 26,
          f: 300,
          fj: 0.7,
          rise: 0.9,
          d: 0.11,
          amp: 0.5,
          wide: 0.8,
          shape: 'late',
        });
        k.vox({
          t: 0,
          dur: 1.05,
          f: 98,
          f1: 110,
          f2: 147,
          breath: 0.1,
          soft: 2.5,
          shape: 'swell',
          peak: 0.9,
          d: 0.14,
          form: [
            [280, 440, 5, 1],
            [700, 900, 6, 0.3],
          ],
          amp: 0.4,
        });
        void r;
      },
      spell(k, r) {
        k.noise({
          dur: 1.6,
          amp: 1,
          color: 'pink',
          a: 0.02,
          d: 1.2,
          flut: { rate: 12, depth: 0.45 },
          filters: [
            ['lp', 2100, 380, 0.6, 0.9],
            ['hp', 150, 0, 0.6],
          ],
        });
        thump(k, r, 0.01, 0.5, 116, 0.36);
        k.bubbles({ t: 0.08, spread: 1.2, n: 34, f: 420, fj: 0.9, rise: 0.5, d: 0.08, amp: 0.22, wide: 0.9 });
      },
      phase(k, r) {
        k.bubbles({ t: 0, spread: 0.3, n: 5, f: 170, fj: 0.3, rise: 1.2, d: 0.2, amp: 0.6 });
        k.vox({
          t: 0.16,
          dur: 1.4,
          f: 139,
          f1: 185,
          f2: 110,
          breath: 0.15,
          soft: 2.8,
          vib: { rate: 5, depth: 0.03 },
          a: 0.14,
          d: 1.1,
          form: [
            [380, 560, 5, 1],
            [820, 700, 6, 0.35],
          ],
          amp: 0.5,
        });
        k.noise({
          t: 0.1,
          dur: 1.4,
          amp: 0.6,
          color: 'pink',
          a: 0.12,
          d: 1.1,
          flut: { rate: 8, depth: 0.5 },
          filters: [['bp', 700, 330, 0.7, 1]],
        });
        void r;
      },
      death(k, r) {
        k.noise({
          dur: 2.9,
          amp: 0.8,
          color: 'pink',
          a: 0.1,
          d: 2.5,
          flut: { rate: 4, depth: 0.6 },
          filters: [['bp', 760, 260, 0.6, 2.2]],
        });
        k.vox({
          t: 0.05,
          dur: 2.1,
          f: 165,
          f1: 131,
          f2: 73,
          mid: 0.3,
          breath: 0.14,
          soft: 2.5,
          vib: { rate: 3.6, depth: 0.03 },
          a: 0.12,
          d: 1.9,
          form: [
            [460, 280, 5, 1],
            [760, 520, 6, 0.3],
          ],
          amp: 0.5,
        });
        k.bubbles({ t: 0.4, spread: 2.3, n: 40, f: 380, fj: 0.9, rise: 0.5, d: 0.09, amp: 0.24, wide: 1 });
        void r;
      },
    },
    kiln: {
      // clay with a fire inside
      arrive(k, r) {
        for (const [t, a] of [
          [0.03, 0.55],
          [0.62, 0.7],
        ]) {
          clay(k, r, t, a * 1.2, 165, 0.3);
          thump(k, r, t, a * 0.7, 122, 0.34);
          clay(k, r, t + 0.05, a * 0.4, 262, 0.14);
        }
        flame(k, r, 0.7, 0.8, 1.3, 460);
        k.noise({
          t: 0.66,
          dur: 1.5,
          amp: 0.5,
          color: 'brown',
          a: 0.2,
          d: 1.2,
          flut: { rate: 14, depth: 0.6 },
          filters: [['bp', 240, 0, 0.8]],
        });
        crackle(k, r, 0.8, 0.16, 1.2, 16);
        k.debris({ t: 0.66, spread: 0.6, n: 12, f: 470, fj: 0.5, len: 0.024, amp: 0.16, noisy: 0.1, wide: 0.9 });
      },
      cast(k, r) {
        k.noise({
          dur: 1.1,
          amp: 0.55,
          color: 'pink',
          shape: 'swell',
          peak: 0.95,
          pow: 1.6,
          d: 0.14,
          flut: { rate: 17, depth: 0.75 },
          filters: [['bp', 300, 820, 0.8, 0.95]],
        });
        for (let i = 0; i < 6; i++) clay(k, r, 0.04 + 0.92 * Math.pow(i / 6, 0.75), 0.2 + 0.06 * i, 196 + 26 * i, 0.12);
        k.debris({
          t: 0.05,
          spread: 0.9,
          n: 22,
          f: 420,
          fj: 0.4,
          len: 0.022,
          amp: 0.34,
          noisy: 0.1,
          wide: 0.7,
          shape: 'late',
        });
        k.debris({
          t: 0.2,
          spread: 0.8,
          n: 14,
          f: 1100,
          fj: 0.5,
          len: 0.006,
          amp: 0.14,
          noisy: 0.85,
          wide: 0.8,
          shape: 'late',
        });
        void r;
      },
      spell(k, r) {
        clay(k, r, 0.002, 0.5, 156, 0.26);
        thump(k, r, 0.003, 0.6, 118, 0.36);
        flame(k, r, 0.01, 1.1, 0.9, 760);
        dust(k, r, 0.004, 0.6, 1500, 0.5);
        k.debris({ t: 0.05, spread: 0.7, n: 14, f: 440, fj: 0.6, len: 0.024, amp: 0.2, noisy: 0.1, wide: 0.9 });
        crackle(k, r, 0.1, 0.18, 1, 16);
      },
      phase(k, r) {
        k.creak({
          t: 0,
          dur: 0.4,
          rate: 24,
          rate1: 130,
          jit: 0.6,
          mat: 'clay',
          f: 330,
          q: 6,
          a: 0.04,
          d: 0.36,
          amp: 0.36,
        });
        clay(k, r, 0.38, 0.6, 175, 0.2);
        k.strike({ t: 0.38, mat: 'clay', f: 247, d: 0.16, tc: 0.0026, amp: 0.4, noise: 0.4 });
        k.debris({ t: 0.4, spread: 0.7, n: 20, f: 500, fj: 0.6, len: 0.026, amp: 0.3, noisy: 0.1, wide: 0.9 });
        flame(k, r, 0.42, 0.8, 0.9, 700);
      },
      death(k, r) {
        k.creak({
          t: 0,
          dur: 0.6,
          rate: 16,
          rate1: 110,
          jit: 0.6,
          mat: 'clay',
          f: 290,
          q: 6,
          a: 0.05,
          d: 0.55,
          amp: 0.3,
        });
        clay(k, r, 0.56, 0.7, 139, 0.3);
        thump(k, r, 0.56, 0.6, 112, 0.4);
        clay(k, r, 0.66, 0.5, 185, 0.22);
        clay(k, r, 0.8, 0.36, 233, 0.18);
        k.debris({ t: 0.58, spread: 1.3, n: 40, f: 480, fj: 0.7, len: 0.028, amp: 0.34, noisy: 0.12, wide: 1 });
        dust(k, r, 0.58, 0.7, 1300, 0.8);
        flame(k, r, 0.7, 0.6, 1.4, 520);
        crackle(k, r, 1.1, 0.16, 1.7, 16);
      },
    },
    briar: {
      // wood: a wood that has decided to move
      arrive(k, r) {
        creakWood(k, r, 0, 0.5, 0.9, 210, 13, 34);
        creakWood(k, r, 0.5, 0.4, 0.8, 290, 20, 46);
        leaves(k, r, 0.2, 0.26, 1.5, 50);
        log(k, r, 1.05, 0.55, 131, 0.3);
        thump(k, r, 1.05, 0.4, 116, 0.3);
        k.vox({
          t: 0.6,
          dur: 1.3,
          f: 110,
          f1: 131,
          f2: 104,
          breath: 0.5,
          vib: { rate: 5.5, depth: 0.02 },
          a: 0.3,
          d: 1,
          form: [
            [420, 600, 4, 1],
            [1000, 860, 5, 0.3],
          ],
          amp: 0.24,
        });
      },
      cast(k, r) {
        k.creak({
          t: 0,
          dur: 1.05,
          rate: 12,
          rate1: 95,
          jit: 0.4,
          mat: 'log',
          f: 235,
          q: 8,
          shape: 'swell',
          peak: 0.95,
          pow: 1.3,
          d: 0.14,
          amp: 0.6,
        });
        k.debris({
          t: 0.1,
          spread: 0.85,
          n: 30,
          f: 900,
          fj: 0.6,
          len: 0.008,
          amp: 0.24,
          noisy: 0.9,
          wide: 0.8,
          shape: 'late',
        });
        k.noise({
          dur: 1.05,
          amp: 0.3,
          color: 'pink',
          shape: 'swell',
          peak: 0.95,
          pow: 1.8,
          d: 0.1,
          filters: [['bp', 300, 640, 0.9, 0.9]],
        });
        void r;
      },
      spell(k, r) {
        k.creak({ t: 0, dur: 0.09, rate: 190, jit: 0.6, mat: 'log', f: 300, d: 0.08, amp: 0.5 });
        log(k, r, 0.03, 0.7, 156, 0.26);
        whoosh(k, r, 0.02, 0.6, 500, 980, 0.07, 0.36);
        for (let i = 0; i < 3; i++) wood(k, r, 0.1 + 0.07 * i + 0.02 * r(), 0.3 - 0.07 * i, 260 + 60 * i);
        leaves(k, r, 0.06, 0.26, 0.9, 36, 'early');
      },
      phase(k, r) {
        k.creak({
          t: 0,
          dur: 0.5,
          rate: 20,
          rate1: 160,
          jit: 0.5,
          mat: 'log',
          f: 240,
          q: 7,
          a: 0.05,
          d: 0.45,
          amp: 0.45,
        });
        log(k, r, 0.46, 0.7, 147, 0.3);
        wood(k, r, 0.47, 0.5, 300, 1);
        leaves(k, r, 0.48, 0.3, 1, 44, 'early');
        k.vox({
          t: 0.5,
          dur: 1.1,
          f: 147,
          f1: 175,
          f2: 117,
          breath: 0.5,
          vib: { rate: 6, depth: 0.03 },
          a: 0.1,
          d: 0.9,
          form: [
            [520, 680, 4, 1],
            [1100, 900, 5, 0.3],
          ],
          amp: 0.3,
        });
      },
      death(k, r) {
        k.creak({
          t: 0,
          dur: 1.4,
          rate: 9,
          rate1: 110,
          jit: 0.45,
          mat: 'log',
          f: 190,
          q: 8,
          a: 0.05,
          hold: 0.9,
          d: 0.5,
          amp: 0.5,
        });
        whoosh(k, r, 0.7, 0.7, 260, 820, 0.62, 0.8);
        log(k, r, 1.36, 0.8, 117, 0.4);
        thump(k, r, 1.36, 0.7, 110, 0.44);
        wood(k, r, 1.42, 0.4, 220);
        wood(k, r, 1.5, 0.3, 290);
        dust(k, r, 1.36, 0.6, 1000, 0.7);
        leaves(k, r, 1.38, 0.34, 1.5, 70, 'early');
      },
    },
    king: {
      // night air: a hollow breath, a lamp guttering; no glass, no metal
      arrive(k, r) {
        k.noise({
          dur: 2.8,
          amp: 0.7,
          color: 'pink',
          shape: 'swell',
          peak: 1.1,
          pow: 1.6,
          d: 1.7,
          flut: { rate: 3.4, depth: 0.55 },
          filters: [['bp', 260, 560, 0.9, 1.4]],
        });
        hum(k, 0.1, 0.3, 116.5, 2.6, 1, [
          [1, 0.7],
          [1.004, 0.5],
          [1.498, 0.7],
          [1.504, 0.5],
          [2, 0.7],
          [3, 0.6],
          [4, 0.3],
        ]);
        k.vox({
          t: 0.7,
          dur: 1.9,
          f: 98,
          f1: 104,
          f2: 82,
          breath: 0.7,
          a: 0.4,
          d: 1.5,
          form: [
            [280, 420, 4, 1],
            [620, 520, 5, 0.4],
          ],
          amp: 0.4,
        });
        void r;
      },
      cast(k, r) {
        k.noise({
          dur: 1.1,
          amp: 0.8,
          color: 'pink',
          shape: 'swell',
          peak: 0.95,
          pow: 1.9,
          d: 0.1,
          flut: { rate: 14, depth: 0.7 },
          filters: [['bp', 720, 260, 0.9, 0.95]],
        });
        hum(k, 0, 0.3, 131, 1.1, 0.92, [
          [1, 0.7],
          [1.06, 0.5],
          [2, 0.6],
          [2.12, 0.5],
          [3, 0.4],
        ]);
        k.creak({
          t: 0.1,
          dur: 0.95,
          rate: 11,
          rate1: 30,
          jit: 0.6,
          mat: 'gourd',
          f: 360,
          q: 4,
          shape: 'swell',
          peak: 0.85,
          d: 0.1,
          amp: 0.2,
        });
        void r;
      }, // the flame gutters
      spell(k, r) {
        thump(k, r, 0.002, 0.6, 114, 0.3);
        cloth(k, r, 0.002, 0.7, 380, 0.2);
        k.vox({
          t: 0.03,
          dur: 1.5,
          f: 117,
          f1: 98,
          f2: 73,
          breath: 0.8,
          a: 0.03,
          d: 1.3,
          form: [
            [680, 270, 2.4, 1],
            [1100, 600, 4, 0.25],
          ],
          amp: 0.6,
        });
        hum(k, 0.02, 0.24, 73.4 * 2, 1.4, 0.1);
      },
      phase(k, r) {
        k.noise({
          dur: 2,
          amp: 0.8,
          color: 'pink',
          shape: 'swell',
          peak: 0.6,
          pow: 1.5,
          d: 1.3,
          flut: { rate: 6, depth: 0.6 },
          filters: [['bp', 300, 700, 1, 0.7]],
        });
        k.tone({
          f: 117,
          f1: 139,
          glide: 1,
          dur: 1.9,
          shape: 'swell',
          peak: 0.5,
          d: 1.3,
          amp: 0.3,
          partials: [
            [1, 0.7],
            [1.004, 0.5],
            [1.5, 0.6],
            [2, 0.6],
            [3, 0.5],
            [4, 0.2],
          ],
        });
        thump(k, r, 0.55, 0.3, 131, 0.4);
        k.strike({
          t: 0.55,
          mat: 'bronze',
          f: 196 * (1 + r.j(0.03)),
          d: 1.1,
          tc: 0.006,
          pos: r(),
          cents: 16,
          amp: 0.4,
          wide: 0.6,
        });
        k.creak({
          t: 0.05,
          dur: 0.5,
          rate: 14,
          rate1: 60,
          jit: 0.5,
          mat: 'iron',
          f: 330,
          q: 6,
          a: 0.05,
          d: 0.45,
          amp: 0.3,
        });
        k.vox({
          t: 0.5,
          dur: 1.4,
          f: 87,
          f1: 117,
          f2: 78,
          breath: 0.65,
          a: 0.12,
          d: 1.2,
          form: [
            [330, 520, 4, 1],
            [720, 560, 5, 0.4],
          ],
          amp: 0.5,
        });
      },
      death(k, r) {
        // the breath he has been holding; then, very quietly, his own lantern takes
        k.vox({
          dur: 1.8,
          f: 110,
          f1: 98,
          f2: 73,
          breath: 0.8,
          a: 0.1,
          d: 1.6,
          form: [
            [560, 260, 2.6, 1],
            [900, 520, 4, 0.3],
          ],
          amp: 0.6,
        });
        k.noise({
          dur: 2,
          amp: 0.4,
          color: 'pink',
          a: 0.2,
          d: 1.7,
          flut: { rate: 4, depth: 0.6 },
          filters: [['bp', 560, 260, 0.8, 1.6]],
        });
        hum(k, 0.9, 0.44, 146.8, 2.1, 0.9, [
          [1, 1],
          [1.003, 0.7],
          [1.5, 0.5],
          [2, 0.4],
          [2.52, 0.2],
          [3, 0.14],
        ]);
        [
          [1.25, 2],
          [1.55, 3],
          [1.9, 4],
        ].forEach(([t, m], i) =>
          k.strike({ t, mat: 'kalimba', f: 146.8 * m, d: 1.2, tc: 0.0045, cents: 5, amp: 0.26 - 0.04 * i, wide: 0.6 }),
        );
        flame(k, r, 1.2, 0.2, 0.9, 480);
      },
    },
  };
  const BOSS_PART = {
    arrive: { cat: 'boss', dur: 2.9, wet: 0.2 },
    cast: { cat: 'spell', dur: 1.15, peak: 0.95, wet: 0.14, trim: -2 },
    spell: { cat: 'spell', dur: 1.7, wet: 0.16 },
    phase: { cat: 'boss', dur: 2.1, wet: 0.18, trim: -1 },
    death: { cat: 'boss', dur: 3, wet: 0.22 },
  };
  for (const b in BOSS)
    for (const part in BOSS_PART)
      add(
        'boss_' + b + '_' + part,
        Object.assign(
          {
            n: part === 'cast' || part === 'spell' ? 3 : 2,
            lp: b === 'king' ? 1700 : 2300,
            hp: 75,
            lazy: true,
            width: 0.5,
            drive: 1.35,
          },
          BOSS_PART[part],
        ),
        (k, r) => BOSS[b][part](k, r),
      );

  // ---------- boons, ranks, progress ----------
  const bar = (k, t, f, a, d = 0.8) =>
    k.strike({ t, mat: 'marimba', f, d, tc: 0.004, pos: 0.35, cents: 4, amp: a, noise: 0.08, wide: 0.4 });
  const tine = (k, t, f, a, d = 0.9) =>
    k.strike({ t, mat: 'kalimba', f, d, tc: 0.0036, pos: 0.4, cents: 4, amp: a, noise: 0.05, wide: 0.5 });
  const card = (k, r, t, a) => {
    k.noise({
      t,
      dur: 0.14,
      amp: a,
      color: 'pink',
      a: 0.02,
      d: 0.09,
      flut: { rate: 60, depth: 0.5 },
      filters: [['bp', 700, 1050, 0.9, 0.08]],
    });
    wood(k, r, t + 0.07, a * 0.6, 360, 0.3);
  };
  add(
    'boon_offer',
    { cat: 'action', n: 2, roots: [57, 57], snap: 'tonic', dur: 2.2, lp: 2600, hp: 90, width: 0.6, wet: 0.24, trim: 1 },
    (k, r, v) => {
      // the lantern turns, and three cards are laid down
      hum(k, 0, 0.3, v.f0, 2.1, 0.6, [
        [1, 1],
        [1.003, 0.7],
        [1.5, 0.45],
        [2, 0.3],
      ]);
      creakWood(k, r, 0.02, 0.16, 0.45, 330, 16, 30);
      for (let i = 0; i < 3; i++) {
        card(k, r, 0.5 + 0.17 * i, 0.42);
        tine(k, 0.56 + 0.17 * i, v.f0 * [2, 3, 4][i], 0.15, 0.8);
      }
    },
  );
  add('boon_hover', { cat: 'ui', n: 4, dur: 0.22, lp: 2200, hp: 130, trim: -4 }, (k, r) => card(k, r, 0.001, 0.5));
  add(
    'boon_pick',
    { cat: 'action', n: 2, roots: [57, 57], snap: 'tonic', dur: 1.7, lp: 2800, hp: 90, width: 0.55, wet: 0.2, trim: 2 },
    (k, r, v) => {
      card(k, r, 0, 0.5);
      thump(k, r, 0.075, 0.3, 130, 0.16);
      [
        [0.08, 1],
        [0.16, 1.5],
        [0.25, 2],
      ].forEach(([t, m]) => bar(k, t, v.f0 * m, 0.3));
      flame(k, r, 0.06, 0.4, 0.5, 520);
      hum(k, 0.05, 0.2, v.f0, 1.5, 0.3);
    },
  );
  add(
    'boon_fabled',
    {
      cat: 'action',
      n: 2,
      roots: [57, 57],
      snap: 'tonic',
      dur: 2.6,
      lp: 2800,
      hp: 85,
      width: 0.65,
      wet: 0.26,
      trim: 3,
      pri: 4,
    },
    (k, r, v) => {
      card(k, r, 0, 0.5);
      thump(k, r, 0.08, 0.36, 124, 0.24);
      whoosh(k, r, 0, 0.5, 300, 900, 0.5, 1);
      hum(k, 0.05, 0.32, v.f0, 2.4, 0.6, [
        [1, 1],
        [1.003, 0.7],
        [1.5, 0.5],
        [2, 0.4],
        [3, 0.12],
      ]);
      [1, 1.5, 2, 3, 4].forEach((m, i) => {
        bar(k, 0.1 + 0.11 * i, v.f0 * m, 0.28 - 0.03 * i, 1.1);
        if (i > 1) tine(k, 0.12 + 0.11 * i, v.f0 * m, 0.12, 1.2);
      });
    },
  );
  add(
    'rank',
    { cat: 'action', n: 3, roots: [60, 64, 67], snap: 'chord', dur: 0.8, lp: 2600, hp: 100, width: 0.3, trim: -3 },
    (k, r, v) => {
      wood(k, r, 0.002, 0.44, 300);
      k.strike({ t: 0.004, mat: 'bronze', f: v.f0, d: 0.6, tc: 0.0045, cents: 6, amp: 0.26, wide: 0.5 });
      bar(k, 0.07, v.f0 * 1.5, 0.24, 0.5);
    },
  );
  add(
    'mastery',
    {
      cat: 'action',
      n: 2,
      roots: [50, 50],
      snap: 'tonic',
      dur: 2.8,
      lp: 2700,
      hp: 80,
      width: 0.6,
      wet: 0.24,
      trim: 4,
      drive: 1.2,
    },
    (k, r, v) => {
      // the old tower flies apart, the new one falls out of the sky, strikes at 0.7 s, and rings
      creakWood(k, r, 0, 0.24, 0.42, 230, 20, 60);
      crumbs(k, r, 0.02, 0.26, 0.3, 14);
      whoosh(k, r, 0.2, 0.7, 980, 240, 0.48, 0.54);
      log(k, r, 0.7, 0.66, 150, 0.24);
      thump(k, r, 0.7, 0.62, 112, 0.34);
      k.strike({ t: 0.704, mat: 'stone', f: 196 * (1 + r.j(0.04)), d: 0.14, tc: 0.0035, pos: 0.3, amp: 0.4 });
      wood(k, r, 0.77, 0.3, 300);
      hum(k, 0.66, 0.32, v.f0 * 2, 2.4, 0.4, [
        [1, 1],
        [1.003, 0.7],
        [1.5, 0.5],
        [2, 0.3],
      ]);
      [2, 3, 4, 6].forEach((m, i) => bar(k, 0.74 + 0.08 * i, v.f0 * m, 0.3 - 0.04 * i, 1.2));
      pebbles(k, r, 0.74, 0.1, 0.5, 12);
    },
  );
  // A boss's attack is broken: the guard cracks, something heavy drops, and three notes climb out of it.
  add(
    'boss_break',
    { cat: 'ability', n: 2, roots: [60, 60], snap: 'tonic', dur: 1.7, lp: 3000, hp: 90, pri: 95, width: 0.6, wet: 0.2 },
    (k, r, v) => {
      iron(k, r, 0.002, 0.34, 330, 0.5, 0.003);
      k.strike({ t: 0.004, mat: 'stone', f: 214 * (1 + r.j(0.04)), d: 0.12, tc: 0.0035, pos: 0.3, amp: 0.42 });
      crumbs(k, r, 0.03, 0.2, 0.45, 18);
      thump(k, r, 0.15, 0.4, 122, 0.3);
      [1, 1.5, 2].forEach((m, i) => {
        bar(k, 0.12 + 0.085 * i, v.f0 * m, 0.34 - 0.03 * i, 0.9);
        tine(k, 0.124 + 0.085 * i, v.f0 * m, 0.22, 1);
      });
    },
  );
  // One more hit that counts against his attack: a dry tap with a note in it.
  add(
    'boss_tick',
    { cat: 'action', n: 3, roots: [67, 67, 67], snap: 'chord', dur: 0.4, lp: 3000, hp: 120, width: 0.3, trim: -5 },
    (k, r, v) => {
      wood(k, r, 0.002, 0.34, 420);
      tine(k, 0.003, v.f0, 0.34, 0.32);
    },
  );
  // Shears through a root: the blades close, the root snaps, the cut end drops into the leaves.
  add('root_snip', { cat: 'action', n: 4, dur: 0.5, lp: 3000, hp: 110, width: 0.35, trim: -1 }, (k, r) => {
    iron(k, r, 0.002, 0.16, 620, 0.1, 0.002);
    iron(k, r, 0.055, 0.24, 760, 0.09, 0.002);
    wood(k, r, 0.066, 0.5, 520, 0.9);
    wood(k, r, 0.1, 0.26, 340);
    leaves(k, r, 0.12, 0.13, 0.22, 9);
  });
  add(
    'star',
    { cat: 'action', n: 3, roots: [60, 64, 67], dur: 1.1, lp: 2800, hp: 100, width: 0.5, wet: 0.2 },
    (k, r, v) => {
      wood(k, r, 0.002, 0.3, 330);
      tine(k, 0.004, v.f0, 0.4, 1);
      bar(k, 0.004, v.f0, 0.3, 0.8);
      hum(k, 0.01, 0.14, v.f0, 1, 0.1);
    },
  );
  add(
    'ember',
    {
      cat: 'action',
      n: 5,
      roots: [55, 60, 62, 64, 67],
      snap: 'chord',
      dur: 0.7,
      lp: 2500,
      hp: 100,
      width: 0.35,
      trim: -2,
    },
    (k, r, v) => {
      flame(k, r, 0, 0.44, 0.26, 560);
      crackle(k, r, 0.02, 0.26, 0.24, 6);
      k.strike({ t: 0.01, mat: 'marimba', f: v.f0, d: 0.5, tc: 0.005, amp: 0.36, wide: 0.3 });
    },
  );
  add(
    'unlock',
    {
      cat: 'action',
      n: 2,
      roots: [55, 55],
      snap: 'tonic',
      dur: 1.8,
      lp: 2700,
      hp: 90,
      width: 0.5,
      wet: 0.2,
      trim: 2,
      room: 0.3,
    },
    (k, r, v) => {
      // a small lock gives, a lid lifts, light inside
      k.strike({ t: 0.002, mat: 'iron', f: 440, d: 0.08, tc: 0.003, amp: 0.34 });
      k.strike({ t: 0.11, mat: 'iron', f: 350, d: 0.12, tc: 0.003, amp: 0.4 });
      wood(k, r, 0.115, 0.44, 250);
      creakWood(k, r, 0.24, 0.24, 0.3, 400, 24, 44);
      hum(k, 0.35, 0.3, v.f0, 1.4, 0.35, [
        [1, 1],
        [1.004, 0.7],
        [1.5, 0.4],
        [2, 0.3],
      ]);
      [2, 2.5, 3].forEach((m, i) => tine(k, 0.5 + 0.1 * i, v.f0 * m, 0.2, 0.9));
    },
  );
  add(
    'gift_open',
    { cat: 'action', n: 2, roots: [60, 60], snap: 'tonic', dur: 1.7, lp: 2800, hp: 90, width: 0.55, wet: 0.2, trim: 2 },
    (k, r, v) => {
      // the lid pops off like a cork, paper rustles, and four notes jump out of the box
      k.strike({
        t: 0.002,
        mat: 'gourd',
        f: 300 * (1 + r.j(0.04)),
        d: 0.13,
        tc: 0.0045,
        bend: -0.35,
        bendT: 0.05,
        amp: 0.5,
      });
      thump(k, r, 0.004, 0.34, 142, 0.14);
      leaves(k, r, 0.03, 0.2, 0.32, 18, 'early');
      whoosh(k, r, 0.01, 0.3, 380, 1000, 0.09, 0.32);
      [
        [0.09, 1, 0.26],
        [0.17, 1.25, 0.26],
        [0.25, 1.5, 0.28],
        [0.36, 2, 0.34],
      ].forEach(([t, m, a]) => {
        bar(k, t, v.f0 * m, a, 0.7);
        tine(k, t, v.f0 * m, a * 0.7, 0.9);
      });
      wood(k, r, 0.62 + r.j(0.03), 0.2, 330); // the lid comes down
    },
  );
  add(
    'isle_thaw',
    { cat: 'action', n: 2, roots: [55, 55], snap: 'tonic', dur: 2.3, lp: 2600, hp: 90, width: 0.7, wet: 0.24 },
    (k, r, v) => {
      // the ice gives in small cracks, the snow slides off, water drips, and it turns warm underneath
      crumbs(k, r, 0.001, 0.34, 0.6, 20);
      creakWood(k, r, 0.02, 0.16, 0.4, 420, 14, 34);
      whoosh(k, r, 0.1, 0.34, 320, 720, 0.5, 1.2);
      drops(k, r, 0.4, 0.26, 1.2, 12, 640);
      hum(k, 0.15, 0.3, v.f0, 2, 0.9, [
        [1, 1],
        [1.003, 0.7],
        [1.5, 0.4],
        [2, 0.3],
      ]);
    },
  );
  add(
    'lantern_lit',
    { cat: 'action', n: 2, roots: [60, 60], snap: 'tonic', dur: 1.8, lp: 2700, hp: 90, width: 0.5, wet: 0.22 },
    (k, r, v) => {
      // the wick takes the flame with a soft breath, and the light rings: the fifth, then the key note above it
      flame(k, r, 0.001, 0.5, 0.45, 600);
      crackle(k, r, 0.03, 0.16, 0.3, 6);
      [
        [0.12, 1.5, 0.3],
        [0.27, 2, 0.38],
      ].forEach(([t, m, a]) => {
        tine(k, t, v.f0 * m, a, 1.2);
        bar(k, t, v.f0 * m, a * 0.7, 0.8);
      });
      hum(k, 0.1, 0.2, v.f0, 1.5, 0.35);
    },
  );
  add(
    'wave_call',
    { cat: 'action', n: 2, roots: [60, 60], snap: 'tonic', dur: 1, lp: 2700, hp: 100, width: 0.4, wet: 0.16 },
    (k, r, v) => {
      // two knocks on the table and a quick rising call: bring on the next
      [
        [0.002, 1, 0.3],
        [0.11, 1.5, 0.34],
        [0.22, 2, 0.4],
      ].forEach(([t, m, a], i) => {
        if (i < 2) wood(k, r, t, 0.3, 300 + 70 * i);
        bar(k, t, v.f0 * m, a, 0.5);
        tine(k, t, v.f0 * m, a * 0.6, 0.6);
      });
    },
  );
  add(
    'achievement',
    {
      cat: 'action',
      n: 2,
      roots: [60, 60],
      snap: 'tonic',
      dur: 2.1,
      lp: 2700,
      hp: 90,
      width: 0.55,
      wet: 0.24,
      trim: 2,
    },
    (k, r, v) => {
      // a wax seal pressed on paper, and a small tune
      k.noise({
        dur: 0.2,
        amp: 0.3,
        color: 'pink',
        a: 0.03,
        d: 0.14,
        flut: { rate: 60, depth: 0.6 },
        filters: [['bp', 900, 600, 0.9, 0.15]],
      });
      thump(k, r, 0.15, 0.44, 136, 0.16);
      wood(k, r, 0.152, 0.34, 270);
      [
        [0.26, 1],
        [0.38, 1.5],
        [0.5, 1.25],
        [0.66, 2],
      ].forEach(([t, m]) => {
        bar(k, t, v.f0 * m, 0.3, 0.9);
      });
      hum(k, 0.6, 0.2, v.f0, 1.4, 0.25);
    },
  );

  // ---------- keeper abilities ----------
  add('bloom_arm', { drive: 1.8, cat: 'ability', n: 3, dur: 1, lp: 2000, hp: 85, width: 0.4, trim: -8 }, (k, r) => {
    creakWood(k, r, 0, 0.4, 0.7, 330, 16, 34);
    leaves(k, r, 0.1, 0.24, 0.8, 26);
    hum(k, 0, 0.12, 196, 0.95, 0.35);
  });
  add('bloom_fall', { cat: 'ability', n: 2, dur: 0.8, lp: 2300, hp: 80, width: 0.5, trim: -4 }, (k, r) => {
    k.noise({
      dur: 0.7,
      amp: 0.7,
      color: 'pink',
      shape: 'swell',
      peak: 0.5,
      pow: 2,
      d: 0.16,
      flut: { rate: 20, depth: 0.5 },
      filters: [['bp', 260, 700, 0.9, 0.5]],
    });
    k.debris({
      t: 0.05,
      spread: 0.6,
      n: 26,
      f: 560,
      fj: 0.7,
      len: 0.012,
      amp: 0.3,
      noisy: 0.7,
      wide: 0.7,
      shape: 'late',
    });
    void r;
  });
  add(
    'bloom',
    {
      cat: 'ability',
      n: 3,
      roots: [55, 55, 55],
      snap: 'tonic',
      dur: 2.6,
      lp: 2800,
      hp: 80,
      width: 0.6,
      wet: 0.2,
      drive: 1.3,
    },
    (k, r, v) => {
      // the ground opens, roots come up all round, and then flowers
      thump(k, r, 0.002, 0.6, 122, 0.36);
      dust(k, r, 0.004, 0.6, 1200, 0.5);
      for (let i = 0; i < 4; i++) creakWood(k, r, 0.02 + 0.11 * i, 0.4 - 0.06 * i, 0.26, 200 + 60 * i, 40, 110);
      log(k, r, 0.3, 0.4, 175, 0.2);
      log(k, r, 0.42, 0.3, 220, 0.16);
      leaves(k, r, 0.2, 0.34, 1.6, 70);
      hum(k, 0.35, 0.34, v.f0, 2.1, 0.5, [
        [1, 1],
        [1.003, 0.7],
        [1.5, 0.5],
        [2, 0.3],
      ]);
      [2, 2.5, 3, 4].forEach((m, i) => tine(k, 0.6 + 0.16 * i, v.f0 * m, 0.15, 1));
    },
  );
  add(
    'dawn_arm',
    {
      cat: 'ability',
      n: 2,
      roots: [60, 64],
      snap: 'chord',
      dur: 1.1,
      lp: 2200,
      hp: 100,
      width: 0.55,
      trim: -8,
      wet: 0.22,
    },
    (k, r, v) => {
      hum(k, 0, 0.4, v.f0, 1.05, 0.4, [
        [1, 1],
        [1.004, 0.7],
        [1.5, 0.4],
        [2, 0.2],
      ]);
      flame(k, r, 0.05, 0.3, 0.6, 500);
    },
  );
  add(
    'dawn',
    { cat: 'ability', n: 2, roots: [50, 50], snap: 'tonic', dur: 3, lp: 2600, hp: 80, width: 0.65, wet: 0.28 },
    (k, r, v) => {
      // the lantern opens: a slow warm chord rises off a breath
      k.noise({
        dur: 2.6,
        amp: 0.5,
        color: 'pink',
        shape: 'swell',
        peak: 0.5,
        pow: 1.4,
        d: 1.9,
        flut: { rate: 5, depth: 0.4 },
        filters: [['bp', 320, 980, 0.7, 0.8]],
      });
      thump(k, r, 0.002, 0.3, 124, 0.3);
      [1, 1.5, 2, 2.52, 3, 4].forEach((m, i) =>
        hum(k, 0.05 * i, 0.3 - 0.035 * i, v.f0 * 2 * m, 2.7 - 0.06 * i, 0.4 + 0.07 * i, [
          [1, 1],
          [1.003, 0.8],
          [2, 0.12],
        ]),
      );
      [2, 3, 4, 6].forEach((m, i) => tine(k, 0.2 + 0.14 * i, v.f0 * m, 0.17, 1.4));
    },
  );

  // ---------- pages, charts and other table things ----------
  // Paper is many small buckles: a rush of tiny dry snaps that swells as the sheet bends and stops when it lies down.
  const paper = (k, r, t, a, d, f = 980) => {
    k.debris({
      t,
      spread: d,
      n: Math.round(70 * d + 8),
      f,
      fj: 0.5,
      len: 0.005,
      amp: a,
      noisy: 1,
      wide: 0.7,
      shape: 'hump',
    });
    k.noise({
      t,
      dur: d * 1.15,
      amp: a * 1.1,
      color: 'pink',
      shape: 'swell',
      peak: d * 0.5,
      pow: 1.2,
      d: d * 0.5,
      flut: { rate: 45, depth: 0.7 },
      filters: [['bp', f * 0.55, f * 0.95, 0.9, d]],
    });
  };
  add('page_turn', { cat: 'page', n: 6, dur: 0.6, lp: 2700, hp: 120, width: 0.4, room: 0.25, pri: 2 }, (k, r, v) => {
    const d = 0.26 + 0.1 * r();
    paper(k, r, 0, 0.36, d, 900 + 160 * v.force);
    cloth(k, r, d * 0.95, 0.5, 460, 0.08);
  });
  add('page_flick', { cat: 'page', n: 5, dur: 0.24, lp: 2600, hp: 130, width: 0.3, room: 0.2 }, (k, r) => {
    paper(k, r, 0, 0.36, 0.11, 960);
    cloth(k, r, 0.1, 0.3, 560, 0.05);
  });
  add('book_open', { cat: 'page', n: 3, dur: 0.95, lp: 2500, hp: 90, width: 0.4, room: 0.3, trim: 2 }, (k, r) => {
    creakWood(k, r, 0, 0.2, 0.2, 420, 30, 60);
    log(k, r, 0.2, 0.44, 196, 0.12);
    cloth(k, r, 0.2, 0.5, 380, 0.12);
    paper(k, r, 0.3, 0.3, 0.4, 900);
  });
  add('book_close', { cat: 'page', n: 3, dur: 0.6, lp: 2200, hp: 85, width: 0.35, room: 0.35, trim: 2 }, (k, r) => {
    paper(k, r, 0, 0.2, 0.16, 820);
    log(k, r, 0.16, 0.6, 165, 0.14);
    cloth(k, r, 0.16, 0.7, 340, 0.14);
  });
  add(
    'chart_open',
    { cat: 'page', n: 2, dur: 1.5, lp: 2500, hp: 85, width: 0.55, room: 0.25, trim: 3, wet: 0.14 },
    (k, r) => {
      // a big chart unrolls; two weights go on its corners; the sea is near
      paper(k, r, 0, 0.36, 0.7, 760);
      wood(k, r, 0.76, 0.5, 236, 0.4);
      wood(k, r, 0.95, 0.4, 262, 0.4);
      k.noise({
        t: 0.3,
        dur: 1.2,
        amp: 0.22,
        color: 'pink',
        a: 0.4,
        d: 0.8,
        flut: { rate: 4, depth: 0.5 },
        filters: [['bp', 420, 700, 0.7, 0.8]],
      });
    },
  );
  add('chart_hover', { cat: 'hover', n: 4, dur: 0.24, lp: 1900, hp: 120, trim: 2 }, (k, r) => {
    k.bubbles({ t: 0.002, spread: 0.08, n: 2, f: 420, fj: 0.3, rise: 0.3, d: 0.09, amp: 0.4 });
    cloth(k, r, 0, 0.12, 500, 0.08);
  });
  add(
    'chart_select',
    { cat: 'action', n: 4, dur: 0.55, lp: 2500, hp: 90, width: 0.35, room: 0.35, trim: -2 },
    (k, r) => {
      wood(k, r, 0.002, 0.6, 290, 0.6);
      log(k, r, 0.004, 0.34, 185, 0.12);
      k.bubbles({ t: 0.06, spread: 0.22, n: 4, f: 380, fj: 0.4, rise: 0.4, d: 0.1, amp: 0.2, wide: 0.6 });
    },
  ); // a wooden marker set down
  add('chart_locked', { cat: 'ui', n: 3, dur: 0.35, lp: 1700, hp: 100, room: 0.2 }, (k, r) => {
    wood(k, r, 0.002, 0.4, 210, 0);
    cloth(k, r, 0.002, 0.44, 360, 0.09);
    wood(k, r, 0.1, 0.24, 187, 0);
  });
  add('chart_sail', { cat: 'action', n: 2, dur: 2.6, lp: 2300, hp: 80, width: 0.6, wet: 0.2, trim: 3 }, (k, r) => {
    // cast off: a rope runs, canvas fills, the hull finds the water
    k.creak({ t: 0, dur: 0.6, rate: 26, rate1: 60, jit: 0.4, mat: 'log', f: 330, q: 7, a: 0.05, d: 0.5, amp: 0.3 });
    k.noise({
      t: 0.42,
      dur: 0.6,
      amp: 0.8,
      color: 'pink',
      shape: 'swell',
      peak: 0.16,
      pow: 1.6,
      d: 0.4,
      flut: { rate: 15, depth: 0.7 },
      filters: [['bp', 300, 640, 0.9, 0.2]],
    });
    thump(k, r, 0.56, 0.36, 128, 0.2);
    k.noise({
      t: 0.6,
      dur: 1.9,
      amp: 0.6,
      color: 'pink',
      a: 0.4,
      d: 1.4,
      flut: { rate: 4.5, depth: 0.7 },
      filters: [['bp', 640, 360, 0.6, 1.4]],
    });
    k.bubbles({ t: 0.8, spread: 1.4, n: 16, f: 380, fj: 0.7, rise: 0.4, d: 0.1, amp: 0.2, wide: 0.9, shape: 'even' });
  });
  add('tab', { cat: 'ui', n: 4, dur: 0.18, lp: 2300, hp: 120, room: 0.25 }, (k, r) => {
    paper(k, r, 0, 0.16, 0.06, 900);
    wood(k, r, 0.04, 0.44, 320, 0.4);
  });
  add('toggle', { cat: 'ui', n: 4, dur: 0.24, lp: 2400, hp: 120, room: 0.2 }, (k, r) => {
    wood(k, r, 0.002, 0.3, 420, 0.6);
    wood(k, r, 0.032, 0.5, 300, 0.5);
  });
  add('slider', { cat: 'ui', n: 5, dur: 0.07, lp: 2100, hp: 150, trim: -5 }, (k, r, v) =>
    wood(k, r, 0.002, 0.5, 360 + 44 * v.i, v.pos),
  );
  add('stamp', { cat: 'action', n: 3, dur: 0.5, drive: 1.6, lp: 2200, hp: 85, room: 0.35, width: 0.25 }, (k, r) => {
    thump(k, r, 0.002, 0.4, 142, 0.14);
    wood(k, r, 0.003, 0.5, 236, 0.3);
    paper(k, r, 0.12, 0.13, 0.12, 860);
  }); // the seal on a bought perk
  add('quill', { drive: 1.6, cat: 'page', n: 5, dur: 0.4, lp: 2500, hp: 200, trim: -4, width: 0.2 }, (k, r) => {
    for (let i = 0; i < 2; i++)
      k.creak({
        t: i * (0.15 + 0.03 * r()),
        dur: 0.12,
        rate: 210,
        rate1: 150,
        jit: 0.7,
        mat: 'gourd',
        f: 760 + 160 * r(),
        q: 3,
        a: 0.02,
        d: 0.1,
        amp: 0.4,
      });
  });

  // ---------- wordless voices ----------
  // Eight syllables per speaker (the scale tone each is shaped for, then the mouth). Low, soft, a little muffled: heard
  // through a wooden wall. Sfx.voice() picks, tunes and times them.
  const OO = [
      [330, 380],
      [760, 700],
    ],
    OH = [
      [420, 380],
      [820, 760],
    ],
    AH = [
      [560, 480],
      [980, 900],
    ],
    EH = [
      [460, 520],
      [1180, 1080],
    ],
    MM = [
      [260, 280],
      [620, 600],
    ];
  const MOUTHS = [OH, AH, OO, EH, MM, OH, EH, OO];
  const say = (k, v, o) => {
    // two resonances from the mouth, and one for the chest
    const m = MOUTHS[v.i % 8],
      s = o.size || 1,
      d = o.d * (0.8 + 0.4 * v.pos);
    k.vox({
      t: o.t || 0,
      dur: d * 1.25,
      f: v.f0 * (o.oct || 1) * (1 - o.bend * (v.i % 3 === 1 ? -1 : 1)),
      f1: v.f0 * (o.oct || 1),
      f2: v.f0 * (o.oct || 1) * (1 - o.bend * 0.7),
      mid: 0.35,
      breath: o.breath,
      soft: o.soft || 3,
      jit: o.jit || 0.008,
      vib: o.vib,
      am: o.am,
      a: o.a || 0.025,
      hold: d * 0.3,
      d: d * 0.75,
      amp: o.amp || 0.5,
      form: [
        [m[0][0] * s, m[0][1] * s, o.q || 4.5, 1],
        [m[1][0] * s, m[1][1] * s, (o.q || 4.5) * 1.3, o.top || 0.3],
        [v.f0 * 1.02, v.f0, 2.5, o.chest || 0.4],
      ],
    });
  };
  const VOICES = {
    wren: {
      roots: [50, 52, 53, 55, 57, 55, 53, 52],
      d: 0.12,
      s: { lp: 1900, hp: 95 },
      b(k, r, v) {
        say(k, v, { d: 0.12, bend: 0.03, breath: 0.12, size: 1, a: 0.014 });
        k.pluck({ t: 0.002, f: v.f0, d: 0.12, dur: 0.16, amp: 0.2, bright: 0.1, filters: [['lp', 900, 0, 0.6]] });
        void r;
      },
    }, // a dry low string
    bram: {
      roots: [41, 43, 45, 46, 48, 45, 43, 41],
      d: 0.17,
      s: { lp: 1600, hp: 100, drive: 1.3 },
      b(k, r, v) {
        say(k, v, { d: 0.17, bend: 0.09, breath: 0.08, size: 0.9, a: 0.02, soft: 6, chest: 0.12, top: 0.5 });
        k.strike({ t: 0.004, mat: 'gourd', f: v.f0 * 2, d: 0.08, tc: 0.006, amp: 0.16 });
        void r;
      },
    }, // a barrel that laughs
    isolde: {
      roots: [55, 57, 59, 60, 62, 60, 59, 57],
      d: 0.15,
      s: { lp: 1900, hp: 130, wet: 0.14 },
      b(k, r, v) {
        say(k, v, { d: 0.15, bend: 0.012, breath: 0.1, size: 1.08, jit: 0.003, a: 0.02 });
        k.tone({
          f: v.f0,
          dur: 0.24,
          a: 0.02,
          d: 0.2,
          amp: 0.16,
          partials: [
            [1, 1],
            [1.004, 0.6],
          ],
        });
        void r;
      },
    }, // even, and faintly a rim of a cup
    cinder: {
      roots: [55, 57, 58, 60, 62, 64, 60, 57],
      d: 0.09,
      s: { lp: 2000, hp: 120 },
      b(k, r, v) {
        say(k, v, { d: 0.095, bend: 0.07, breath: 0.32, size: 1.1, a: 0.012 });
        crackle(k, r, 0.01, 0.05, 0.1, 2);
      },
    }, // quick, breathy, a spark in it
    tamsin: {
      roots: [53, 55, 57, 60, 62, 58, 57, 55],
      d: 0.18,
      s: { lp: 1900, hp: 110, wet: 0.16, width: 0.2 },
      b(k, r, v) {
        say(k, v, { d: 0.18, bend: 0.1, breath: 0.46, size: 1.04, a: 0.045 });
        k.noise({ dur: 0.26, amp: 0.1, color: 'pink', a: 0.05, d: 0.2, filters: [['bp', 700, 960, 1.6, 0.2]] });
        void r;
      },
    }, // half of it is wind
    moss: {
      roots: [38, 40, 41, 43, 45, 43, 41, 38],
      d: 0.28,
      s: { lp: 1400, hp: 95, drive: 1.2 },
      b(k, r, v) {
        say(k, v, {
          d: 0.27,
          bend: 0.05,
          breath: 0.16,
          size: 0.84,
          a: 0.05,
          soft: 7,
          jit: 0.02,
          chest: 0.1,
          top: 0.45,
        });
        k.creak({
          t: 0.01,
          dur: 0.26,
          rate: 30,
          rate1: 22,
          jit: 0.4,
          mat: 'log',
          f: 260,
          q: 7,
          a: 0.05,
          d: 0.2,
          amp: 0.09,
        });
        void r;
      },
    }, // an old door, kindly
    lumen: {
      roots: [57, 60, 62, 64, 67, 64, 62, 60],
      d: 0.24,
      s: { lp: 1700, hp: 120, wet: 0.22, width: 0.35, trim: -1 },
      b(k, r, v) {
        say(k, v, {
          d: 0.22,
          bend: 0.02,
          breath: 0.2,
          size: 0.92,
          a: 0.045,
          soft: 2.2,
          vib: { rate: 5, depth: 0.006 },
          top: 0.16,
        });
        k.strike({ t: 0.012, mat: 'kalimba', f: v.f0, d: 0.32, tc: 0.006, cents: 4, amp: 0.15, wide: 0.5 });
        void r;
      },
    }, // a hum with a small light in it
    king: {
      roots: [38, 40, 41, 43, 45, 43, 41, 38],
      d: 0.34,
      s: { lp: 1300, hp: 75, wet: 0.3, width: 0.4 },
      b(k, r, v) {
        say(k, v, { d: 0.33, bend: 0.03, breath: 0.5, size: 0.84, a: 0.07 });
        say(k, v, { d: 0.33, bend: 0.03, breath: 0.6, size: 0.84, a: 0.09, oct: 1.498, amp: 0.2 });
        void r;
      },
    }, // two of him, a fifth apart, both far away
  };
  for (const id in VOICES) {
    const w = VOICES[id];
    add('voice_' + id, Object.assign({ cat: 'voice', n: 8, roots: w.roots, dur: w.d * 1.9 + 0.12, pri: 5 }, w.s), w.b);
  }

  // ---------- the great moments of the islands (rules/grounds.js, world3d/island_events.js) ----------
  // Cinderpeak wakes: far drums under the ground, the mountain breathes out, stones roll down its side.
  add(
    'erupt_wake',
    { cat: 'action', n: 2, dur: 3, lp: 1500, hp: 75, pri: 5, wet: 0.3, width: 0.6, lazy: true },
    (k, r) => {
      for (const [t, a] of [
        [0.02, 0.5],
        [0.34, 0.36],
        [0.6, 0.62],
      ])
        thump(k, r, t, a, 118, 0.6);
      k.noise({
        t: 0.1,
        dur: 2.8,
        amp: 0.9,
        color: 'pink',
        shape: 'swell',
        peak: 0.65,
        pow: 1.5,
        d: 2,
        flut: { rate: 9, depth: 0.6 },
        filters: [['bp', 210, 420, 0.7, 1.1]],
      });
      flame(k, r, 0.62, 0.5, 1.4, 480);
      pebbles(k, r, 0.8, 0.2, 1.5, 22, 520);
    },
  );
  // The ground over a vent splits: dry stones, quicker and quicker, and a breath of heat behind them.
  add(
    'vent_open',
    { cat: 'action', n: 3, dur: 1, lp: 2000, hp: 90, pri: 3, wet: 0.12, width: 0.4, lazy: true },
    (k, r) => {
      [0.02, 0.24, 0.42, 0.56, 0.66, 0.74].forEach((t, i) =>
        clay(k, r, t + r.j(0.015), 0.2 + 0.05 * i, 190 + 24 * i, 0.12),
      );
      crumbs(k, r, 0.05, 0.16, 0.7, 14);
      k.noise({
        dur: 0.95,
        amp: 0.6,
        color: 'pink',
        shape: 'swell',
        peak: 0.75,
        pow: 2,
        d: 0.18,
        flut: { rate: 20, depth: 0.5 },
        filters: [['bp', 300, 640, 0.8, 0.8]],
      });
    },
  );
  // Lava leaves the ground: a soft deep push, a tongue of fire, and heavy drops that land one by one.
  add(
    'vent_burst',
    { cat: 'impact', n: 5, dur: 1.7, lp: 2200, hp: 80, pri: 4, wet: 0.16, width: 0.5, lazy: true },
    (k, r) => {
      const p = 1 + r.j(0.06);
      thump(k, r, 0.004, 0.6, 124 * p, 0.42);
      k.noise({
        dur: 1,
        amp: 0.9,
        color: 'pink',
        a: 0.02,
        d: 0.6,
        flut: { rate: 15, depth: 0.55 },
        filters: [
          ['lp', 1700, 320, 0.6, 0.5],
          ['hp', 120, 0, 0.6],
        ],
      });
      k.bubbles({ t: 0.05, spread: 0.45, n: 9, f: 210 * p, fj: 0.5, rise: 0.7, d: 0.11, amp: 0.3, wide: 0.6 });
      for (let i = 0; i < 5; i++) clay(k, r, 0.62 + 0.13 * i + r.j(0.05), 0.2 - 0.02 * i, 180 + 40 * r(), 0.11);
      crackle(k, r, 0.5, 0.16, 1, 14);
    },
  );
  // The sea comes over the land: one long wave from right to left, and small water after it.
  add(
    'tide_in',
    { cat: 'action', n: 2, dur: 3, lp: 2200, hp: 95, pri: 5, wet: 0.24, width: 0.7, lazy: true },
    (k, r) => {
      k.noise({
        dur: 3,
        amp: 1,
        color: 'pink',
        shape: 'swell',
        peak: 1.05,
        pow: 1.6,
        d: 1.8,
        flut: { rate: 7, depth: 0.4 },
        filters: [['bp', 300, 760, 0.6, 1.2]],
      });
      k.noise({
        t: 0.95,
        dur: 1.9,
        amp: 0.45,
        color: 'pink',
        a: 0.2,
        d: 1.5,
        flut: { rate: 24, depth: 0.6 },
        filters: [['bp', 1100, 520, 0.7, 1.4]],
      });
      k.bubbles({ t: 0.7, spread: 2, n: 36, f: 430, fj: 0.8, rise: 0.5, d: 0.08, amp: 0.2, wide: 0.9 });
    },
  );
  // And goes again: it draws back with a long breath, and the sand trickles.
  add(
    'tide_out',
    { cat: 'action', n: 2, dur: 2.8, lp: 2000, hp: 95, pri: 4, wet: 0.22, width: 0.7, lazy: true },
    (k, r) => {
      k.noise({
        dur: 2.6,
        amp: 0.9,
        color: 'pink',
        a: 0.35,
        d: 2,
        flut: { rate: 5, depth: 0.5 },
        filters: [['bp', 720, 260, 0.6, 2]],
      });
      k.bubbles({ t: 0.3, spread: 2.1, n: 30, f: 520, fj: 0.7, rise: 0.4, d: 0.06, amp: 0.22, wide: 0.9 });
    },
  );
  // Thornwood answers: old wood stretches, and light climbs through it on wooden bars.
  add(
    'roots_run',
    {
      cat: 'action',
      n: 2,
      roots: [62, 62],
      snap: 'tonic',
      dur: 2.4,
      lp: 2300,
      hp: 95,
      pri: 4,
      wet: 0.28,
      width: 0.6,
      lazy: true,
    },
    (k, r, v) => {
      creakWood(k, r, 0.02, 0.3, 0.9, 210, 16, 44);
      creakWood(k, r, 0.3, 0.2, 0.7, 290, 20, 52);
      leaves(k, r, 0.2, 0.16, 1.2, 26);
      [1, 1.5, 2, 2.25, 3].forEach((m, i) =>
        k.strike({
          t: 0.18 + 0.17 * i,
          mat: 'marimba',
          f: v.f0 * m,
          d: 0.9,
          tc: 0.0048,
          pos: r(),
          cents: 5,
          amp: 0.2 - 0.018 * i,
          wide: 0.7,
        }),
      );
      hum(k, 0.7, 0.16, v.f0, 1.6, 0.5);
    },
  );
  // The King's dark: the air is drawn in, a hollow choir passes, and three black stones keep ringing.
  add(
    'dark_sweep',
    { cat: 'action', n: 2, dur: 3, lp: 1600, hp: 80, pri: 5, wet: 0.32, width: 0.7, lazy: true },
    (k, r) => {
      k.noise({
        dur: 2.9,
        amp: 0.6,
        color: 'pink',
        shape: 'swell',
        peak: 1,
        pow: 1.8,
        d: 1.8,
        flut: { rate: 4, depth: 0.5 },
        filters: [['bp', 520, 230, 0.8, 1.4]],
      });
      for (const [f, a] of [
        [110, 0.42],
        [164.8, 0.3],
      ])
        k.vox({
          t: 0.1,
          dur: 2.7,
          f,
          f1: f * 1.02,
          f2: f * 0.94,
          breath: 0.6,
          soft: 2.6,
          vib: { rate: 3.4, depth: 0.012 },
          a: 0.7,
          d: 1.8,
          form: [
            [340, 460, 4, 1],
            [760, 620, 5, 0.35],
          ],
          amp: a,
        });
      [1, 1.2, 1.4].forEach((t, i) =>
        k.strike({
          t,
          mat: 'bronze',
          f: [220, 261.6, 329.6][i] * (1 + r.j(0.004)),
          d: 1.5,
          tc: 0.007,
          pos: 0.4,
          cents: 9,
          amp: 0.17,
          wide: 0.7,
        }),
      );
    },
  );

  // Selecting the new towers.
  add('sel_thorn', { drive: 2.2, cat: 'ui', n: 3, dur: 0.45, lp: 2300, hp: 100, pri: 4, room: 0.2 }, (k, r) => {
    creakWood(k, r, 0, 0.4, 0.2, 380, 40, 70);
    leaves(k, r, 0.05, 0.26, 0.26, 14);
  });
  add(
    'sel_beacon',
    { cat: 'ui', n: 3, roots: [60, 64, 67], snap: 'chord', dur: 0.8, lp: 2300, hp: 110, pri: 4, width: 0.4 },
    (k, r, v) => {
      flame(k, r, 0, 0.3, 0.2, 520);
      hum(k, 0, 0.3, v.f0, 0.75, 0.12);
      tine(k, 0.06, v.f0, 0.22, 0.6);
    },
  );
  return OUT;
});
