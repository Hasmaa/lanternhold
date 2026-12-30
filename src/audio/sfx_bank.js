// Sound bank: every game sound is synthesised once, at load, into 2 to 6 variants ("tabletop foley").
// Owner: ws/audio-sfx-mix. A global on globalThis (SfxBank), so it works in the browser and in the Node tests.
//
// How it works. The DSP runs in plain JavaScript into Float32Arrays at 32 kHz (all content sits under 6 kHz,
// so 32 kHz is plenty, and it costs a third less than 48 kHz). Rendering is deterministic (seeded per sound and
// variant), so the Node tests measure the very samples the browser plays. In the browser the bake runs in a Web
// Worker built from this module's own source (none of it on the main thread), most-used sounds first; without a Worker it falls back to idle-callback slices of a few ms. Sfx wraps each finished
// variant in an AudioBuffer on first use.
//
// What makes it sound like objects rather than beeps:
// - strike: a contact of a given softness (tc, 2 ms wood to 9 ms felt) excites the measured partials of a material
//   (plank, marimba, glass, bronze, bell, skin, stone...). A longer contact cannot excite high partials, high
//   partials die first, where it is struck weighs them, and pairs a few cents apart beat slowly;
// - debris: many small particles with a few big ones among them, thinning out over time, each its own place;
// - noise is pink and fluttered (turbulence), never a flat hiss; skins relax in pitch after the hit;
// - vox: a buzzing source through moving mouth shapes, for murmured voices and creatures; bubbles: water, where each
//   bubble rings at a pitch set by its size and rises as it nears the surface; creak: wood, rope and thorn slipping
//   and catching, each catch a tap on the thing that creaks;
// - layers: contact, body, tail and air, each a few ms apart, and different in every variant (force, position);
// - stereo is mid plus side: the mid is the whole sound, the side is a decorrelated tail, so mono loses nothing.
//
// Recipes: the everyday ones are below; everything the overhaul added (new towers, branches, fusions, foes, bosses,
// menus, voices) lives in src/audio/sfx_recipes.js, a pack this module takes in, here and in the worker. A recipe marked
// `lazy` is not baked at the start but when somebody asks for it: SfxBank.want(id), or the first attempt to play it.
//
// The rules from DESIGN_BIBLE "Sound" are enforced here, not left to taste:
// - every variant ends in a 4th-order highpass at >= 45 Hz and a 4th-order lowpass at <= 6 kHz;
// - every envelope has an attack of at least 2 ms, and each variant fades in over 3 ms;
// - no pure tone above 2 kHz: a sine partial that would rise above it is dropped, and modal "ring"
//   above it is made of narrow filtered noise instead of a sine;
// - each variant is loudness-normalised (K-weighted RMS of its loudest 100 ms), so the mix sets levels in dB.
'use strict';

(function () {
  function bankModule(G, inWorker, packs) {
    const Math = globalThis.Math; // a local: looking a global up in the inner loops is slow in some hosts
    const AUD = (G.STYLE && G.STYLE.audio) || {};
    const RATE = 32000;
    const NYQ = RATE / 2;
    const TONE_MAX = AUD.maxPureToneHz || 2000;
    const LP_MAX = AUD.lowpassHz || 6000;
    const HP_MIN = AUD.minHz || 45;
    const ATTACK_MIN = (AUD.minAttackMs || 2) / 1000;
    const FADE_IN = 0.003;
    const LN1000 = 6.907755; // ln(1000): an exponential decay reaches -60 dB after "d" seconds
    const TAU = Math.PI * 2;
    const MAX_SEC = 3;
    const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

    // ---------- seeded randomness ----------
    // One shared class (not a closure per sound), so the JIT warms up once for the whole bake.
    class Rng {
      constructor(seed) {
        this.a = seed >>> 0;
      }
      next() {
        this.a = (this.a + 0x6d2b79f5) >>> 0;
        let t = this.a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      }
      j(x) {
        return (this.next() * 2 - 1) * x;
      } // uniform in [-x, x]
      range(lo, hi) {
        return lo + (hi - lo) * this.next();
      }
    }
    // The form recipes see: r() in [0, 1), r.j(x) in [-x, x], r.range(lo, hi).
    function recipeRng(R) {
      const r = () => R.next();
      r.j = (x) => R.j(x);
      r.range = (lo, hi) => R.range(lo, hi);
      return r;
    }
    function hashStr(s) {
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
      return h >>> 0;
    }

    // ---------- filters (RBJ cookbook biquads, transposed direct form II) ----------
    const CO = new Float64Array(5);
    function coefs(type, f, q, gainDb) {
      f = Math.min(Math.max(f, 10), NYQ * 0.94);
      const w = (TAU * f) / RATE,
        cs = Math.cos(w),
        sn = Math.sin(w),
        al = sn / (2 * q);
      let b0, b1, b2, a0, a1, a2;
      if (type === 'lp') {
        b0 = (1 - cs) / 2;
        b1 = 1 - cs;
        b2 = b0;
        a0 = 1 + al;
        a1 = -2 * cs;
        a2 = 1 - al;
      } else if (type === 'hp') {
        b0 = (1 + cs) / 2;
        b1 = -(1 + cs);
        b2 = b0;
        a0 = 1 + al;
        a1 = -2 * cs;
        a2 = 1 - al;
      } else if (type === 'bp') {
        b0 = al;
        b1 = 0;
        b2 = -al;
        a0 = 1 + al;
        a1 = -2 * cs;
        a2 = 1 - al;
      } // 0 dB peak
      else {
        // 'hs' high shelf (K-weighting)
        const A = Math.pow(10, (gainDb || 0) / 40),
          s2 = 2 * Math.sqrt(A) * al;
        b0 = A * (A + 1 + (A - 1) * cs + s2);
        b1 = -2 * A * (A - 1 + (A + 1) * cs);
        b2 = A * (A + 1 + (A - 1) * cs - s2);
        a0 = A + 1 - (A - 1) * cs + s2;
        a1 = 2 * (A - 1 - (A + 1) * cs);
        a2 = A + 1 - (A - 1) * cs - s2;
      }
      CO[0] = b0 / a0;
      CO[1] = b1 / a0;
      CO[2] = b2 / a0;
      CO[3] = a1 / a0;
      CO[4] = a2 / a0;
    }
    // Filters buf[i0..i1) in place. With f1, the cutoff glides exponentially from f0 to f1 over `glide` seconds
    // (default: the whole span); the coefficients are refreshed every 16 samples.
    function filt(buf, i0, i1, type, f0, f1, q, glide, gainDb) {
      const sweep = !!f1 && f1 !== f0;
      const ng = sweep ? Math.max(1, Math.round((glide || (i1 - i0) / RATE) * RATE)) : 1;
      coefs(type, f0, q || 0.707, gainDb);
      let b0 = CO[0],
        b1 = CO[1],
        b2 = CO[2],
        a1 = CO[3],
        a2 = CO[4],
        z1 = 0,
        z2 = 0;
      for (let i = i0, k = 0; i < i1; i++, k++) {
        if (sweep && (k & 15) === 0 && k <= ng + 16) {
          coefs(type, f0 * Math.pow(f1 / f0, Math.min(1, k / ng)), q || 0.707, gainDb);
          b0 = CO[0];
          b1 = CO[1];
          b2 = CO[2];
          a1 = CO[3];
          a2 = CO[4];
        }
        const x = buf[i],
          y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        buf[i] = y;
      }
    }
    // 4th-order Butterworth as two biquads (Q 0.541 and 1.307).
    function filt4(buf, i0, i1, type, f) {
      filt(buf, i0, i1, type, f, 0, 0.5412);
      filt(buf, i0, i1, type, f, 0, 1.3066);
    }

    // ---------- envelopes ----------
    // Multiplies buf[i0..i1) by an envelope: attack a (raised cosine, never under 2 ms), hold, then an exponential
    // decay that reaches -60 dB after d seconds. With swell, it rises as (t/peak)^pow up to `peak` seconds instead.
    // Plain number arguments (not an options object), so the loop stays monomorphic for every sound.
    function envelope(buf, i0, i1, a, hold, d, swell, peak, pow) {
      a = Math.max(ATTACK_MIN, a || ATTACK_MIN);
      const na = Math.max(1, Math.round((swell ? peak || 0.3 : a) * RATE));
      const nh = Math.round((hold || 0) * RATE);
      const k = Math.exp(-LN1000 / (Math.max(0.005, d || 0.2) * RATE));
      const pw = pow || 2.2;
      let e = 1;
      for (let i = i0, n = 0; i < i1; i++, n++) {
        let g;
        if (n < na) {
          const t = n / na;
          g = swell ? Math.pow(t, pw) : 0.5 - 0.5 * Math.cos(Math.PI * t);
        } else if (n < na + nh) g = 1;
        else {
          e *= k;
          g = e;
        }
        buf[i] *= g;
      }
    }

    // ---------- the synthesis kit ----------
    // Each primitive renders into a shared scratch buffer and adds the result into `out`. stats records the
    // highest pure-tone frequency and every filter cutoff, so the tests can check the spectrum rules.
    const SCR = new Float32Array(RATE * MAX_SEC);
    const SCR2 = new Float32Array(RATE * MAX_SEC);
    const ACC = new Float32Array(RATE * MAX_SEC);
    const VIB = new Float32Array(RATE * MAX_SEC);
    // Sine by table lookup with linear interpolation (phase in cycles, 0..1): about -100 dB of error, several
    // times cheaper than Math.sin in the inner loops.
    const SIN_N = 4096;
    const SIN = new Float32Array(SIN_N + 1);
    for (let i = 0; i <= SIN_N; i++) SIN[i] = Math.sin((TAU * i) / SIN_N);
    const sinC = (ph) => {
      const x = ph * SIN_N,
        i = x | 0;
      return SIN[i] + (SIN[i + 1] - SIN[i]) * (x - i);
    };

    // A job's state is J = { out, n, rng (Rng), stats }. The primitives are module-level functions shared by
    // every job, so they are compiled once. Recipes write free-form option literals, and V8 gives each literal its
    // own hidden class: fed straight into the shared loops, every new sound deoptimised them and rendered seconds
    // of audio in the interpreter (15-24 ms stalls). So each primitive's options are first normalised into one
    // fixed shape (a class that sets every field, in order), and the sub-lists into small classes of their own.
    const num = (x, dflt) => (typeof x === 'number' && x === x ? x : dflt);
    class Filt {
      constructor(f) {
        this.type = f[0];
        this.f0 = num(f[1], 1000);
        this.f1 = num(f[2], 0);
        this.q = num(f[3], 0.707);
        this.glide = num(f[4], 0);
      }
    }
    const filtList = (fs) => {
      const out = [];
      if (fs) for (let i = 0; i < fs.length; i++) out.push(new Filt(fs[i]));
      return out;
    };
    class Partial {
      constructor(p) {
        this.r = num(p[0], 1);
        this.amp = num(p[1], 1);
        this.dm = num(p[2], 1) || 1;
        this.ph = num(p[3], -1);
      }
    }
    class Mode {
      constructor(m) {
        this.f = num(m[0], 440);
        this.d = num(m[1], 0.2);
        this.amp = num(m[2], 1);
      }
    }
    // Shared envelope fields: a, hold, d (0 = the primitive's default), swell, peak, pow.
    function envFields(t, o) {
      t.a = num(o.a, 0);
      t.hold = num(o.hold, 0);
      t.d = num(o.d, 0);
      t.swell = o.shape === 'swell';
      t.peak = num(o.peak, 0);
      t.pow = num(o.pow, 0);
    }
    class ToneOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.dur = num(o.dur, 0.2);
        this.amp = num(o.amp, 1);
        this.f = num(o.f, 440);
        this.f1 = num(o.f1, 0) || this.f;
        this.glide = num(o.glide, 0) || this.dur;
        envFields(this, o);
        this.saw = o.wave === 'saw';
        const ps = o.partials || [[1, 1, 1]];
        this.partials = [];
        for (let i = 0; i < ps.length; i++) this.partials.push(new Partial(ps[i]));
        this.vibRate = o.vib ? num(o.vib.rate, 5) : 0;
        this.vibDepth = o.vib ? num(o.vib.depth, 0) : 0;
        this.amRate = o.am ? num(o.am.rate, 20) : 0;
        this.amDepth = o.am ? num(o.am.depth, 0) : 0;
        this.filters = filtList(o.filters);
      }
    }
    const COLORS = { white: 0, pink: 1, brown: 2 };
    class NoiseOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.dur = num(o.dur, 0.2);
        this.amp = num(o.amp, 1);
        envFields(this, o);
        this.color = COLORS[o.color] || 0;
        this.gate = !!o.gate;
        this.gMin = o.gate ? num(o.gate.min, 0.002) : 0;
        this.gMax = o.gate ? num(o.gate.max, 0.007) : 0;
        this.gRate = o.gate ? num(o.gate.rate, 60) : 0;
        this.flRate = o.flut ? num(o.flut.rate, 20) : 0;
        this.flDepth = o.flut ? num(o.flut.depth, 0.5) : 0;
        this.filters = filtList(o.filters);
      }
    }
    class ModalOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.amp = num(o.amp, 1);
        this.shift = num(o.shift, 1) || 1;
        this.a = num(o.a, 0);
        this.modes = [];
        for (let i = 0; i < o.modes.length; i++) this.modes.push(new Mode(o.modes[i]));
        this.click = !!o.click;
        this.cAmp = o.click ? num(o.click.amp, 0.3) : 0;
        this.cLp = o.click ? num(o.click.lp, 3000) : 0;
        this.cD = o.click ? num(o.click.d, 0.008) : 0;
      }
    }
    class StrikeOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.f = num(o.f, 300);
        this.d = num(o.d, 0.2);
        this.amp = num(o.amp, 0.5);
        this.mat = MATERIALS[o.mat] || MATERIALS.plank;
        this.tc = num(o.tc, 0.004);
        this.pos = num(o.pos, 0.35);
        this.bend = num(o.bend, 0);
        this.bendT = num(o.bendT, 0.04) || 0.04;
        this.cents = num(o.cents, 0);
        this.noise = num(o.noise, 0.1);
        this.wide = num(o.wide, 0);
      }
    }
    class DebrisOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.spread = num(o.spread, 0.3);
        this.n = num(o.n, 8);
        this.f = num(o.f, 900);
        this.fj = num(o.fj, 0.6);
        this.len = num(o.len, 0.015);
        this.amp = num(o.amp, 0.2);
        this.noisy = num(o.noisy, 0.3);
        this.wide = num(o.wide, 0);
        this.shape = SHAPES[o.shape] || 0;
      }
    }
    class VoxOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.dur = num(o.dur, 0.2);
        this.amp = num(o.amp, 0.5);
        this.f = num(o.f, 150);
        this.f1 = num(o.f1, 0) || this.f;
        this.f2 = num(o.f2, 0) || this.f1;
        this.mid = num(o.mid, 0.4) || 0.4;
        envFields(this, o);
        this.breath = num(o.breath, 0.1);
        this.jit = num(o.jit, 0.01);
        this.soft = num(o.soft, 4) || 4;
        this.vibRate = o.vib ? num(o.vib.rate, 5) : 0;
        this.vibDepth = o.vib ? num(o.vib.depth, 0) : 0;
        this.amRate = o.am ? num(o.am.rate, 20) : 0;
        this.amDepth = o.am ? num(o.am.depth, 0) : 0;
        this.form = []; // mouth shapes: [from Hz, to Hz, Q, gain]
        const fs = o.form || [[500, 500, 3, 1]];
        for (let i = 0; i < fs.length; i++)
          this.form.push(new Filt(['bp', fs[i][0], fs[i][1], fs[i][2] || 4, fs[i][3] === undefined ? 1 : fs[i][3]]));
      }
    }
    class BubbleOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.spread = num(o.spread, 0.3);
        this.n = num(o.n, 6);
        this.f = num(o.f, 420);
        this.fj = num(o.fj, 0.7);
        this.rise = num(o.rise, 0.35);
        this.d = num(o.d, 0.07);
        this.amp = num(o.amp, 0.3);
        this.shape = SHAPES[o.shape] || 0;
        this.wide = num(o.wide, 0);
      }
    }
    class CreakOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.dur = num(o.dur, 0.3);
        this.amp = num(o.amp, 0.4);
        this.f = num(o.f, 320);
        this.r0 = num(o.rate, 40) || 40;
        this.r1 = num(o.rate1, 0) || this.r0;
        this.jit = num(o.jit, 0.25);
        this.mat = MATERIALS[o.mat] || MATERIALS.plank;
        this.q = num(o.q, 9) || 9;
        this.pulse = num(o.pulse, 0.0016) || 0.0016;
        envFields(this, o);
      }
    }
    class PluckOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.f = num(o.f, 220);
        this.d = num(o.d, 0.5);
        this.dur = num(o.dur, 0) || this.d * 1.1;
        this.amp = num(o.amp, 1);
        this.bright = num(o.bright, 0.5);
        this.pick = num(o.pick, 0.13) || 0.13;
        this.a = num(o.a, 0.002);
        this.filters = filtList(o.filters);
      }
    }
    class GrainOpts {
      constructor(o) {
        this.t = num(o.t, 0);
        this.spread = num(o.spread, 0.05);
        this.n = num(o.n, 6) || 6;
        this.len = num(o.len, 0.006) || 0.006;
        this.f = num(o.f, 1000);
        this.q = num(o.q, 2) || 2;
        this.fj = num(o.fj, 0.15);
        this.amp = num(o.amp, 0.2) || 0.2;
        this.fall = num(o.fall, 0);
        this.even = !!o.even;
      }
    }

    // When scattered particles fall: most at once and then fewer, evenly, in a hump, or gathering toward the end.
    const SHAPES = { early: 0, even: 1, hump: 2, late: 3 };
    const spreadAt = (u, shape) =>
      shape === 0
        ? Math.pow(u, 1.5)
        : shape === 1
          ? u
          : shape === 2
            ? 0.5 + 0.5 * Math.sign(u - 0.5) * Math.pow(Math.abs(2 * u - 1), 1.6)
            : Math.pow(u, 0.6);
    const spreadAmp = (x, shape) =>
      shape === 0
        ? Math.pow(1 - x, 1.3)
        : shape === 1
          ? 1
          : shape === 2
            ? Math.sin(Math.PI * Math.min(1, Math.max(0, x)))
            : 0.25 + 0.75 * x * x;

    // Partials of struck things: [frequency ratio, gain, decay multiplier]. al: how much faster high partials die.
    const MATERIALS = {
      plank: {
        al: 0.75,
        m: [
          [1, 1, 1],
          [1.47, 0.55, 0.8],
          [2.09, 0.5, 0.9],
          [2.76, 0.4, 0.8],
          [3.55, 0.28, 0.8],
          [4.7, 0.2, 0.8],
        ],
      }, // a block of soft wood
      bar: {
        al: 1,
        m: [
          [1, 1, 1],
          [2.756, 0.5, 1],
          [5.404, 0.3, 1],
          [8.933, 0.15, 1],
        ],
      }, // a free wooden bar
      marimba: {
        al: 1.15,
        m: [
          [1, 1, 1],
          [3.93, 0.3, 1],
          [9.24, 0.12, 1],
        ],
      }, // a bar carved so its overtone is in tune
      kalimba: {
        al: 0.9,
        m: [
          [1, 1, 1],
          [2.01, 0.07, 0.8],
          [5.42, 0.16, 0.6],
        ],
      }, // a steel tine on a box
      skin: {
        al: 0.8,
        m: [
          [1, 1, 1],
          [1.593, 0.62, 0.8],
          [2.135, 0.45, 0.8],
          [2.295, 0.35, 0.7],
          [2.653, 0.3, 0.7],
          [2.917, 0.24, 0.7],
          [3.6, 0.2, 0.6],
        ],
      },
      glass: {
        al: 0.7,
        m: [
          [1, 1, 1],
          [2.32, 0.34, 0.9],
          [4.25, 0.16, 0.8],
        ],
      }, // a wine glass
      bronze: {
        al: 0.6,
        m: [
          [1, 1, 1],
          [1.52, 0.35, 0.8],
          [2.01, 0.5, 0.9],
          [2.74, 0.3, 0.7],
          [3.76, 0.22, 0.7],
        ],
      }, // a small cast bowl
      bell: {
        al: 0.65,
        m: [
          [0.5, 0.45, 1.2],
          [1, 1, 1],
          [1.183, 0.3, 0.8],
          [1.506, 0.3, 0.7],
          [2, 0.55, 0.8],
          [2.66, 0.2, 0.6],
          [3.01, 0.16, 0.6],
        ],
      }, // hum, prime, tierce, quint, nominal
      iron: {
        al: 0.6,
        m: [
          [1, 1, 1],
          [1.41, 0.7, 0.9],
          [1.95, 0.6, 0.8],
          [2.37, 0.5, 0.8],
          [3.03, 0.4, 0.7],
          [3.87, 0.25, 0.7],
        ],
      }, // a dented plate
      clay: {
        al: 0.85,
        m: [
          [1, 1, 1],
          [1.58, 0.62, 0.8],
          [2.24, 0.5, 0.8],
          [2.92, 0.34, 0.7],
          [3.7, 0.24, 0.6],
        ],
      }, // a fired pot, not quite cracked
      plate: {
        al: 0.5,
        m: [
          [1, 0.8, 1.1],
          [1.73, 1, 1],
          [2.33, 0.7, 0.9],
          [3.91, 0.5, 0.8],
          [4.11, 0.42, 0.8],
          [6.3, 0.22, 0.6],
        ],
      }, // a hanging iron sheet (Chladni's ratios)
      log: {
        al: 0.9,
        m: [
          [1, 1, 1],
          [1.88, 0.42, 0.7],
          [2.76, 0.4, 0.7],
          [4.1, 0.2, 0.6],
        ],
      }, // a hollow trunk
      gourd: {
        al: 1,
        m: [
          [1, 1, 1],
          [1.7, 0.36, 0.7],
          [2.6, 0.22, 0.6],
        ],
      }, // a dry seed pod
      stone: {
        al: 0.7,
        m: [
          [1, 1, 1],
          [1.62, 0.7, 0.8],
          [2.41, 0.55, 0.7],
          [3.3, 0.4, 0.7],
          [4.7, 0.3, 0.6],
        ],
      },
    };

    const spanI0 = (J, t) => Math.max(0, Math.min(J.n, Math.round(t * RATE)));
    const spanI1 = (J, i0, dur) => Math.max(i0, Math.min(J.n, i0 + Math.round(dur * RATE)));
    function mixIn(J, i0, i1, amp) {
      const out = J.out;
      for (let i = i0; i < i1; i++) out[i] += SCR[i] * amp;
    }

    // Noise source into SCR[i0..i1): color 0 white, 1 pink (Kellet), 2 brown; optionally gated into random bursts.
    function noiseFill(J, i0, i1, color, gate, gMin, gMax, gRate) {
      const R = J.rng;
      let b0 = 0,
        b1 = 0,
        b2 = 0,
        br = 0;
      let on = true,
        left = 0,
        lvl = 1,
        sm = 0;
      for (let i = i0; i < i1; i++) {
        const w = R.next() * 2 - 1;
        let v;
        if (color === 1) {
          b0 = 0.99765 * b0 + w * 0.099046;
          b1 = 0.963 * b1 + w * 0.2965164;
          b2 = 0.57 * b2 + w * 1.0526913;
          v = (b0 + b1 + b2 + w * 0.1848) * 0.22;
        } else if (color === 2) {
          br = (br + 0.02 * w) / 1.02;
          v = br * 3.5;
        } else v = w;
        if (gate) {
          if (left <= 0) {
            on = !on;
            left = on
              ? Math.round(R.range(gMin, gMax) * RATE)
              : Math.round((-Math.log(1 - R.next() * 0.999) / gRate) * RATE);
            lvl = 0.35 + 0.65 * R.next();
          }
          left--;
          sm += ((on ? lvl : 0) - sm) * 0.05; // about 0.6 ms: a soft edge, so a crackle never clicks
          v *= sm;
        }
        SCR[i] = v;
      }
    }
    function applyFilters(J, buf, i0, i1, filters) {
      for (let n = 0; n < filters.length; n++) {
        const f = filters[n];
        J.stats.filters.push([f.type, Math.max(f.f0, f.f1)]);
        filt(buf, i0, i1, f.type, f.f0, f.f1, f.q, f.glide);
      }
    }

    // Additive tone: partials [ratio, amp, decayMul, phase (cycles)]; glide from f to f1 over `glide` s; vibrato.
    // wave 'saw' uses one band-limited (polyBLEP) sawtooth instead: cheap and buzzy, for growls and hums.
    function pTone(J, o) {
      const i0 = spanI0(J, o.t),
        i1 = spanI1(J, i0, o.dur);
      const st = J.stats,
        R = J.rng;
      const f0 = o.f,
        f1 = o.f1;
      const ng = Math.max(1, Math.round(o.glide * RATE));
      const mul = Math.pow(f1 / f0, 1 / ng);
      for (let i = i0; i < i1; i++) ACC[i] = 0;
      // Vibrato as a per-sample frequency factor, computed once for all partials.
      const dep = o.vibDepth;
      if (dep > 0) {
        let vp = 0;
        const dv = o.vibRate / RATE;
        for (let i = i0; i < i1; i++) {
          VIB[i] = 1 + dep * sinC(vp);
          vp += dv;
          if (vp >= 1) vp -= 1;
        }
      } else for (let i = i0; i < i1; i++) VIB[i] = 1;
      if (o.saw) {
        st.maxTone = Math.max(st.maxTone, Math.min(f0, f1)); // a saw is not a pure tone; record its fundamental
        let f = f0 / RATE,
          ph = R.next();
        for (let i = i0, k = 0; i < i1; i++, k++) {
          if (k < ng) f *= mul;
          const dt = f * VIB[i];
          ph += dt;
          if (ph >= 1) ph -= 1;
          let v = 2 * ph - 1;
          if (ph < dt) {
            const x = ph / dt;
            v -= x + x - x * x - 1;
          } else if (ph > 1 - dt) {
            const x = (ph - 1) / dt;
            v -= x * x + x + x + 1;
          }
          ACC[i] = v * 0.6;
        }
        envelope(ACC, i0, i1, o.a, o.hold, o.d, o.swell, o.peak, o.pow);
      } else {
        const parts = o.partials;
        const dBase = o.d || o.dur;
        for (let pi = 0; pi < parts.length; pi++) {
          const p = parts[pi];
          const fmax = Math.max(f0, f1) * p.r * (1 + dep);
          if (fmax > TONE_MAX) continue; // no pure tone above 2 kHz
          st.maxTone = Math.max(st.maxTone, fmax);
          let f = (f0 * p.r) / RATE,
            ph = p.ph >= 0 ? p.ph : R.next();
          for (let i = i0, k = 0; i < i1; i++, k++) {
            if (k < ng) f *= mul;
            ph += f * VIB[i];
            if (ph >= 1) ph -= 1;
            SCR[i] = sinC(ph);
          }
          envelope(SCR, i0, i1, o.a, o.hold, dBase * p.dm, o.swell, o.peak, o.pow);
          const pa = p.amp;
          for (let i = i0; i < i1; i++) ACC[i] += SCR[i] * pa;
        }
      }
      if (o.amDepth > 0) {
        // amplitude flutter (buzz, growl)
        let ap = R.next();
        const da = o.amRate / RATE,
          ad = o.amDepth;
        for (let i = i0; i < i1; i++) {
          ACC[i] *= 1 - ad * (0.5 + 0.5 * sinC(ap));
          ap += da;
          if (ap >= 1) ap -= 1;
        }
      }
      applyFilters(J, ACC, i0, i1, o.filters);
      const out = J.out,
        amp = o.amp;
      for (let i = i0; i < i1; i++) out[i] += ACC[i] * amp;
    }

    // Filtered noise with an envelope.
    function pNoise(J, o) {
      const i0 = spanI0(J, o.t),
        i1 = spanI1(J, i0, o.dur);
      noiseFill(J, i0, i1, o.color, o.gate, o.gMin, o.gMax, o.gRate);
      applyFilters(J, SCR, i0, i1, o.filters);
      if (o.flDepth > 0) flutter(J, SCR, i0, i1, o.flRate, o.flDepth);
      envelope(SCR, i0, i1, o.a, o.hold, o.d, o.swell, o.peak, o.pow);
      mixIn(J, i0, i1, o.amp);
    }
    // Turbulence: a smooth random gain, a new target about `rate` times a second.
    function flutter(J, buf, i0, i1, rate, depth) {
      const R = J.rng;
      let a = 1 - depth * R.next(),
        b = 1 - depth * R.next(),
        left = 0,
        len = 1;
      for (let i = i0; i < i1; i++) {
        if (left <= 0) {
          a = b;
          b = 1 - depth * R.next();
          len = left = Math.max(16, Math.round((RATE / rate) * R.range(0.6, 1.5)));
        }
        const u = 1 - left / len;
        buf[i] *= a + (b - a) * u * u * (3 - 2 * u);
        left--;
      }
    }

    // How much of a partial a contact excites, x = frequency x contact time: all of a slow partial, little of one
    // that swings several times while the mallet is still touching (the envelope of a soft push's spectrum).
    const contactGain = (x) => 1 / (1 + (x * x) / 25);
    // A struck object: a material's partials, excited by a contact of tc seconds at position pos (0..1).
    function pStrike(J, o) {
      const i0 = spanI0(J, o.t),
        R = J.rng,
        st = J.stats,
        out = J.out,
        side = J.side;
      const na = Math.max(1, Math.round(Math.max(ATTACK_MIN, o.tc * 0.6) * RATE));
      const ms = o.mat.m,
        kb = Math.exp(-1 / (o.bendT * RATE));
      for (let mi = 0; mi < ms.length; mi++) {
        const r = ms[mi][0],
          f = o.f * r;
        if (f > 4500) continue;
        const posW = 0.3 + 0.7 * Math.abs(Math.sin(Math.PI * (mi + 1) * (0.12 + 0.38 * o.pos)));
        const g = o.amp * ms[mi][1] * posW * (0.85 + 0.3 * R.next()) * contactGain(f * o.tc);
        if (g < o.amp * 0.004) continue;
        const d = Math.max(0.012, o.d * ms[mi][2] * Math.pow(Math.max(1, r), -o.mat.al));
        const i1 = spanI1(J, i0, Math.min(MAX_SEC - o.t, d * 1.15 + 0.01));
        const k = Math.exp(-LN1000 / (d * RATE));
        const sg = o.wide * R.j(0.8);
        const top = f * (1 + o.bend) * (1 + o.cents / 2400);
        if (top <= TONE_MAX) {
          st.maxTone = Math.max(st.maxTone, top);
          const pair = o.cents > 0 ? 2 : 1;
          for (let b = 0; b < pair; b++) {
            const dp = (f * (pair === 1 ? 1 : 1 + ((b ? 1 : -1) * o.cents * (0.7 + 0.6 * R.next())) / 3463)) / RATE;
            const ga = pair === 1 ? g : b ? g * 0.38 : g * 0.72,
              gs = b ? -ga * o.wide * 0.8 + ga * sg : ga * sg;
            let ph = 0,
              e = 1,
              bd = o.bend;
            for (let i = i0, n = 0; i < i1; i++, n++) {
              ph += dp * (1 + bd);
              bd *= kb;
              if (ph >= 1) ph -= 1;
              let y = sinC(ph) * e;
              e *= k;
              if (n < na) y *= 0.5 - 0.5 * Math.cos((Math.PI * n) / na);
              out[i] += y * ga;
              side[i] += y * gs;
            }
          }
        } else {
          // above 2 kHz nothing rings as a pure tone: a narrow band of noise instead
          noiseFill(J, i0, i1, 0, false, 0, 0, 0);
          st.filters.push(['bp', f]);
          filt(SCR, i0, i1, 'bp', f, 0, 10, 0);
          filt(SCR, i0, i1, 'bp', f, 0, 10, 0);
          envelope(SCR, i0, i1, o.tc * 0.6, 0, d, false, 0, 0);
          for (let i = i0; i < i1; i++) {
            const y = SCR[i] * 9 * g;
            out[i] += y;
            side[i] += y * sg;
          }
        }
      }
      if (o.noise > 0) {
        // the contact itself: a scuff as long and as dull as the mallet is soft
        const i1 = spanI1(J, i0, o.tc * 7),
          fc = Math.min(4200, Math.max(600, 12 / o.tc));
        noiseFill(J, i0, i1, 1, false, 0, 0, 0);
        st.filters.push(['lp', fc]);
        filt(SCR, i0, i1, 'lp', fc, 0, 0.6, 0);
        envelope(SCR, i0, i1, o.tc * 0.6, 0, o.tc * 6, false, 0, 0);
        mixIn(J, i0, i1, o.amp * o.noise * 9);
      }
    }
    // Tumbling particles: pebbles, ice crumbs, embers. Sizes follow a power law (many small, a few big and lower),
    // most fall early, and each has its own pitch, length and place. noisy: 0 stony, 1 pure crackle.
    function pDebris(J, o) {
      const R = J.rng,
        st = J.stats,
        out = J.out,
        side = J.side;
      for (let g = 0; g < o.n; g++) {
        const u = R.next(),
          size = Math.pow(R.next(), 2.6),
          late = spreadAt(u, o.shape);
        const i0 = spanI0(J, o.t + late * o.spread);
        const f = Math.min(2600, o.f * Math.pow(2, R.j(o.fj)) * (1.2 - 0.45 * size));
        const d = o.len * (0.7 + 1.1 * size) * 3,
          i1 = spanI1(J, i0, d);
        const amp = o.amp * (0.18 + 0.82 * size) * (0.1 + 0.9 * spreadAmp(late, o.shape)),
          sg = o.wide * R.j(1);
        noiseFill(J, i0, i1, 0, false, 0, 0, 0);
        st.filters.push(['bp', f]);
        filt(SCR, i0, i1, 'bp', f, 0, 1.6 + 5 * (1 - o.noisy), 0);
        const k = Math.exp(-LN1000 / (d * RATE)),
          tone = f <= TONE_MAX ? 1 - o.noisy : 0,
          nz = 0.9 + 1.4 * o.noisy;
        if (tone > 0) st.maxTone = Math.max(st.maxTone, f);
        const na = Math.round(ATTACK_MIN * RATE),
          dp = f / RATE;
        let e = 1,
          ph = 0,
          ph2 = 0;
        const tone2 = f * 1.71 <= TONE_MAX ? tone * 0.45 : 0;
        for (let i = i0, n = 0; i < i1; i++, n++) {
          ph += dp;
          if (ph >= 1) ph -= 1;
          ph2 += dp * 1.71;
          if (ph2 >= 1) ph2 -= 1;
          let y = (SCR[i] * nz + sinC(ph) * tone * 0.7 + sinC(ph2) * tone2 * 0.7) * e;
          e *= k;
          if (n < na) y *= 0.5 - 0.5 * Math.cos((Math.PI * n) / na);
          y *= amp;
          out[i] += y;
          side[i] += y * sg;
        }
      }
    }

    // Scales ACC[i0..i1) so its peak is `amp`, and mixes it in: sources whose own level depends on their filters.
    function mixPeak(J, i0, i1, amp) {
      let pk = 0;
      for (let i = i0; i < i1; i++) {
        const a = Math.abs(ACC[i]);
        if (a > pk) pk = a;
      }
      if (!pk) return;
      const g = amp / pk,
        out = J.out;
      for (let i = i0; i < i1; i++) out[i] += ACC[i] * g;
    }
    // A murmur: a soft buzz (a sawtooth with its top rounded off at soft x pitch) and some breath, through parallel
    // resonances that glide from one mouth shape to the next. Pitch runs f -> f1 (at `mid` of the length) -> f2, and
    // wanders a little, because no throat and no bow is steady.
    function pVox(J, o) {
      const i0 = spanI0(J, o.t),
        i1 = spanI1(J, i0, o.dur),
        n = i1 - i0;
      if (n <= 0) return;
      const R = J.rng,
        nm = Math.max(1, Math.round(n * o.mid));
      J.stats.maxTone = Math.max(J.stats.maxTone, Math.min(o.f, o.f1));
      noiseFill(J, i0, i1, 1, false, 0, 0, 0);
      let ph = R.next(),
        vp = R.next(),
        ap = R.next(),
        wa = 0,
        wb = R.j(o.jit),
        left = 0,
        len = 1,
        lp = 0,
        lp2 = 0;
      for (let i = i0, k = 0; i < i1; i++, k++) {
        if (left <= 0) {
          wa = wb;
          wb = R.j(o.jit);
          len = left = Math.round(RATE * R.range(0.03, 0.07));
        }
        const u = 1 - left / len,
          wander = wa + (wb - wa) * u * u * (3 - 2 * u);
        left--;
        let x = k < nm ? k / nm : (k - nm) / Math.max(1, n - nm);
        x = x * x * (3 - 2 * x);
        const f = (k < nm ? o.f + (o.f1 - o.f) * x : o.f1 + (o.f2 - o.f1) * x) * (1 + wander + o.vibDepth * sinC(vp));
        vp += o.vibRate / RATE;
        if (vp >= 1) vp -= 1;
        const dt = f / RATE;
        ph += dt;
        if (ph >= 1) ph -= 1;
        let v = 2 * ph - 1;
        if (ph < dt) {
          const y = ph / dt;
          v -= y + y - y * y - 1;
        } else if (ph > 1 - dt) {
          const y = (ph - 1) / dt;
          v -= y * y + y + y + 1;
        }
        const c = Math.min(0.9, (TAU * f * o.soft) / RATE);
        lp += c * (v - lp);
        lp2 += c * (lp - lp2);
        let s = lp2 * (1 - o.breath) + SCR[i] * 2.4 * o.breath;
        if (o.amDepth > 0) {
          s *= 1 - o.amDepth * (0.5 + 0.5 * sinC(ap));
          ap += o.amRate / RATE;
          if (ap >= 1) ap -= 1;
        }
        SCR2[k] = s;
      }
      for (let i = i0; i < i1; i++) ACC[i] = 0;
      for (let q = 0; q < o.form.length; q++) {
        const m = o.form[q];
        for (let i = i0; i < i1; i++) SCR[i] = SCR2[i - i0];
        J.stats.filters.push(['bp', Math.max(m.f0, m.f1)]);
        filt(SCR, i0, i1, 'bp', m.f0, m.f1, m.q, 0);
        for (let i = i0; i < i1; i++) ACC[i] += SCR[i] * m.glide; // the fourth number of a shape is its gain
      }
      envelope(ACC, i0, i1, o.a, o.hold, o.d, o.swell, o.peak, o.pow);
      mixPeak(J, i0, i1, o.amp);
    }
    // Water and slime. A bubble is a small spring of air: it rings at a pitch set by its size, rising as it nears the
    // surface, and big ones ring longer.
    function pBubbles(J, o) {
      const R = J.rng,
        out = J.out,
        side = J.side;
      for (let g = 0; g < o.n; g++) {
        const late = spreadAt(R.next(), o.shape),
          i0 = spanI0(J, o.t + late * o.spread);
        const f = Math.min(TONE_MAX / (1 + o.rise), o.f * Math.pow(2, R.j(o.fj))),
          d = o.d * Math.sqrt(o.f / f) * (0.7 + 0.6 * R.next());
        const i1 = spanI1(J, i0, d * 1.2),
          rise = o.rise * (0.5 + 0.8 * R.next()),
          top = Math.min(TONE_MAX, f * (1 + rise * 1.2));
        const amp = o.amp * (0.3 + 0.7 * R.next()) * Math.sqrt(o.f / f) * (0.25 + 0.75 * spreadAmp(late, o.shape)),
          sg = o.wide * R.j(1);
        J.stats.maxTone = Math.max(J.stats.maxTone, Math.min(TONE_MAX, top));
        const k = Math.exp(-LN1000 / (d * RATE)),
          na = Math.round(Math.max(ATTACK_MIN, 1.2 / f) * RATE),
          nd = d * RATE;
        let ph = 0,
          e = 1;
        for (let i = i0, n = 0; i < i1; i++, n++) {
          ph += Math.min(top, f * (1 + (rise * n) / nd)) / RATE;
          if (ph >= 1) ph -= 1;
          let y = sinC(ph) * e;
          e *= k;
          if (n < na) y *= 0.5 - 0.5 * Math.cos((Math.PI * n) / na);
          y *= amp;
          out[i] += y;
          side[i] += y * sg;
        }
      }
    }
    // Stick and slip: a fibre catches and lets go, unevenly, `rate` (gliding to rate1) times a second, and each slip
    // taps the resonances of the thing it belongs to. Slow it is a creaking door, fast a groan or a soft spark.
    function pCreak(J, o) {
      const i0 = spanI0(J, o.t),
        i1 = spanI1(J, i0, o.dur),
        n = i1 - i0,
        R = J.rng;
      if (n <= 0) return;
      for (let i = i0; i < i1; i++) {
        SCR2[i - i0] = 0;
        ACC[i] = 0;
      }
      const w = Math.max(8, Math.round(o.pulse * RATE));
      for (let k = 0; k < n;) {
        const a = (0.35 + 0.65 * R.next()) * (R.next() < 0.5 ? -1 : 1);
        for (let q = 0; q < w && k + q < n; q++)
          SCR2[k + q] += a * (0.5 - 0.5 * Math.cos((TAU * q) / w)) * (q < w * 0.5 ? 1 : -0.6);
        const rate = o.r0 * Math.pow(o.r1 / o.r0, k / n);
        k += Math.max(w >> 1, Math.round((RATE / rate) * (1 + R.j(o.jit)) * (R.next() < o.jit * 0.3 ? 2 : 1)));
      }
      const ms = o.mat.m;
      for (let m = 0; m < ms.length; m++) {
        const f = o.f * ms[m][0];
        if (f > 3400) break;
        for (let i = i0; i < i1; i++) SCR[i] = SCR2[i - i0];
        J.stats.filters.push(['bp', f]);
        filt(SCR, i0, i1, 'bp', f, 0, o.q);
        for (let i = i0; i < i1; i++) ACC[i] += SCR[i] * ms[m][1];
      }
      envelope(ACC, i0, i1, o.a, o.hold, o.d, o.swell, o.peak, o.pow);
      mixPeak(J, i0, i1, o.amp);
    }

    // A struck object: exponentially decaying modes [freq, decay, amp]. Modes up to 2 kHz are sines; higher
    // ones are narrow-band noise, so nothing rings as a pure high tone. `click` adds the strike transient.
    function pModal(J, o) {
      const t = o.t,
        amp = o.amp,
        sh = o.shift,
        st = J.stats;
      for (let mi = 0; mi < o.modes.length; mi++) {
        const m = o.modes[mi];
        const f = m.f * sh,
          d = m.d;
        const i0 = spanI0(J, t),
          i1 = spanI1(J, i0, Math.min(MAX_SEC - t, d * 1.15 + 0.01));
        if (f <= TONE_MAX) {
          st.maxTone = Math.max(st.maxTone, f);
          let ph = J.rng.next();
          const dp = f / RATE;
          for (let i = i0; i < i1; i++) {
            SCR[i] = sinC(ph);
            ph += dp;
            if (ph >= 1) ph -= 1;
          }
        } else {
          noiseFill(J, i0, i1, 0, false, 0, 0, 0);
          st.filters.push(['bp', f]);
          filt(SCR, i0, i1, 'bp', f, 0, 14, 0);
          filt(SCR, i0, i1, 'bp', f, 0, 14, 0);
          for (let i = i0; i < i1; i++) SCR[i] *= 9;
        }
        envelope(SCR, i0, i1, o.a, 0, d, false, 0, 0);
        mixIn(J, i0, i1, amp * m.amp);
      }
      if (o.click) {
        const i0 = spanI0(J, t),
          i1 = spanI1(J, i0, 0.03);
        noiseFill(J, i0, i1, 0, false, 0, 0, 0);
        st.filters.push(['lp', o.cLp]);
        filt(SCR, i0, i1, 'lp', o.cLp, 0, 0.7, 0);
        envelope(SCR, i0, i1, 0.002, 0, o.cD, false, 0, 0);
        mixIn(J, i0, i1, amp * o.cAmp);
      }
    }

    // Plucked string (Karplus-Strong) with a fractional-delay allpass, so the pitch is exact enough to sit in key.
    // d: time to -60 dB; bright: 0..1 brightness of the pluck; pick: 0..1 pluck position (comb on the excitation).
    function pPluck(J, o) {
      const i0 = spanI0(J, o.t),
        i1 = spanI1(J, i0, o.dur);
      const f = o.f,
        R = J.rng;
      J.stats.maxTone = Math.max(J.stats.maxTone, f); // the fundamental; harmonics fall under the final lowpass
      const per = RATE / f - 0.5;
      let N = Math.floor(per),
        fr = per - N;
      if (fr < 0.15) {
        N -= 1;
        fr += 1;
      }
      const C = (1 - fr) / (1 + fr);
      const line = SCR2;
      // Excitation: noise through a one-pole lowpass (brightness), with a pick-position comb.
      const lpk = 0.15 + 0.8 * o.bright;
      let lp = 0;
      for (let i = 0; i < N; i++) {
        lp += lpk * (R.next() * 2 - 1 - lp);
        line[i] = lp;
      }
      const pk = Math.max(1, Math.round(N * o.pick));
      for (let i = N - 1; i >= pk; i--) line[i] -= line[i - pk] * 0.9;
      let mean = 0;
      for (let i = 0; i < N; i++) mean += line[i];
      mean /= N;
      for (let i = 0; i < N; i++) line[i] -= mean;
      const g = Math.exp(-LN1000 / (Math.max(0.05, o.d) * f)); // per-period loss, so the note decays in d seconds
      let idx = 0,
        prev = 0,
        apIn = 0,
        apOut = 0;
      for (let i = i0; i < i1; i++) {
        const cur = line[idx];
        const avg = g * 0.5 * (cur + prev);
        prev = cur;
        const ap = C * avg + apIn - C * apOut;
        apIn = avg;
        apOut = ap;
        line[idx] = ap;
        SCR[i] = cur;
        idx = idx + 1 === N ? 0 : idx + 1;
      }
      envelope(SCR, i0, i1, o.a, 0, 60, false, 0, 0); // the string itself decays; this only shapes the attack
      applyFilters(J, SCR, i0, i1, o.filters);
      mixIn(J, i0, i1, o.amp * 2.2);
    }

    // Short windowed noise grains scattered over `spread` seconds: debris, crackle, pebbles, ice.
    function pGrains(J, o) {
      const count = o.n,
        R = J.rng;
      for (let g = 0; g < count; g++) {
        const t = o.t + (o.even ? (g / count) * o.spread : R.next() * o.spread);
        const i0 = spanI0(J, t),
          i1 = spanI1(J, i0, o.len);
        if (i1 <= i0) continue;
        noiseFill(J, i0, i1, 0, false, 0, 0, 0);
        const f = o.f * (1 + R.j(o.fj));
        J.stats.filters.push(['bp', f]);
        filt(SCR, i0, i1, 'bp', f, 0, o.q, 0);
        const m = i1 - i0;
        for (let i = i0, k = 0; i < i1; i++, k++) SCR[i] *= sinC((0.5 * k) / m);
        const fall = o.fall ? Math.pow(1 - g / count, o.fall) : 1;
        mixIn(J, i0, i1, o.amp * fall * (0.5 + 0.5 * R.next()) * 2.5);
      }
    }
    // name -> [primitive, options normaliser]
    const PRIMS = {
      tone: [pTone, ToneOpts],
      noise: [pNoise, NoiseOpts],
      modal: [pModal, ModalOpts],
      pluck: [pPluck, PluckOpts],
      grains: [pGrains, GrainOpts],
      strike: [pStrike, StrikeOpts],
      debris: [pDebris, DebrisOpts],
      vox: [pVox, VoxOpts],
      bubbles: [pBubbles, BubbleOpts],
      creak: [pCreak, CreakOpts],
    };
    const PRIM_NAMES = Object.keys(PRIMS);

    // ---------- recipes ----------
    // cat: voice category (mix priority, bus and loudness target). n: variants. roots: MIDI root per variant for
    // pitched sounds (Sfx snaps them into the music's key; snap 'chord' means the chord sounding now). lp/hp: the
    // final strip. drive: soft saturation. width: stereo tail (0 mono). wet: reverb send. trim: dB
    // offset on the target.
    // build(k, r, v): k is the kit, r the variant's rng, v { i, root, f0, force, pos }: how hard and where this
    // variant is struck. Harder is brighter (a shorter contact, more of the high layers) as well as louder.
    const RECIPES = {
      // ===== tower shots =====
      // Archer: a gut string let go, a breath of feathers, a soft knock on the bow's wood.
      archer_shot: {
        cat: 'shot',
        n: 6,
        dur: 0.46,
        lp: 3600,
        hp: 80,
        pri: 1,
        width: 0.22,
        drive: 1.1,
        build(k, r, v) {
          const p = 1 + r.j(0.05),
            h = v.force;
          k.pluck({
            t: 0.002,
            f: 146 * p,
            d: 0.22 + 0.06 * h,
            dur: 0.32,
            amp: 0.4,
            bright: 0.14 + 0.16 * h,
            pick: 0.16 + 0.2 * v.pos,
            filters: [['lp', 1500, 600, 0.6, 0.2]],
          }); // the string
          k.pluck({
            t: 0.004,
            f: 146.9 * p,
            d: 0.19,
            dur: 0.26,
            amp: 0.22,
            bright: 0.14,
            pick: 0.31,
            filters: [['lp', 1100, 0, 0.6]],
          }); // its second strand, beating
          k.strike({
            t: 0.003 + 0.002 * r(),
            mat: 'plank',
            f: 318 * p,
            d: 0.085,
            tc: 0.0034 - 0.0014 * h,
            pos: v.pos,
            amp: 0.42,
            noise: 0.12,
          }); // hand and bow wood
          k.noise({
            t: 0.01,
            dur: 0.24,
            amp: 0.2 + 0.1 * h,
            color: 'pink',
            a: 0.016,
            d: 0.2,
            flut: { rate: 46 + r.j(8), depth: 0.6 },
            filters: [['bp', 1350 * p, 620, 0.8, 0.18]],
          }); // feathers
        },
      },
      // Cannon: a felt-wrapped drum, not a boom. The skin's pitch relaxes, the carriage knocks, grit tumbles after.
      cannon_shot: {
        cat: 'shot',
        n: 6,
        dur: 0.85,
        lp: 3200,
        hp: 80,
        pri: 1,
        trim: 0,
        drive: 1.9,
        width: 0.3,
        build(k, r, v) {
          const p = 1 + r.j(0.06),
            h = v.force;
          k.strike({
            t: 0.002,
            mat: 'skin',
            f: 124 * p,
            d: 0.36,
            tc: 0.0072 - 0.003 * h,
            pos: 0.2 + 0.25 * v.pos,
            bend: 0.32,
            bendT: 0.035,
            amp: 0.62,
            noise: 0.25,
          });
          k.strike({
            t: 0.009 + 0.003 * r(),
            mat: 'plank',
            f: 252 * p,
            d: 0.13,
            tc: 0.004,
            pos: v.pos,
            amp: 0.5,
            wide: 0.3,
          }); // the carriage
          k.noise({
            dur: 0.42,
            amp: 0.95,
            color: 'pink',
            a: 0.006,
            d: 0.3,
            filters: [
              ['lp', 1900 + 900 * h, 260, 0.6, 0.17],
              ['hp', 150, 0, 0.6],
            ],
          }); // the puff
          k.debris({ t: 0.07 + r() * 0.02, spread: 0.42, n: 9, f: 620, fj: 0.7, len: 0.022, amp: 0.13, wide: 0.6 });
        },
      },
      // Frost: a wet finger on a glass rim (a slow bloom, two rims beating), with ice crumbling off it.
      frost_shot: {
        wet: 0.16,
        cat: 'shot',
        n: 6,
        roots: [64, 67, 69, 71, 74, 76],
        snap: 'chord',
        dur: 0.95,
        lp: 3400,
        hp: 150,
        pri: 2,
        trim: -1,
        width: 0.4,
        build(k, r, v) {
          const f = v.f0,
            h = v.force;
          k.tone({
            f,
            dur: 0.92,
            a: 0.028,
            d: 0.8,
            amp: 0.4,
            partials: [
              [1, 1],
              [1.0035, 0.55, 0.9],
              [2.0, 0.1, 0.5],
            ],
            vib: { rate: 5.2 + r.j(0.6), depth: 0.0025 },
          });
          k.strike({
            t: 0.002,
            mat: 'glass',
            f,
            d: 0.42,
            tc: 0.0034 - 0.0012 * h,
            pos: v.pos,
            cents: 5,
            amp: 0.24,
            noise: 0.05,
            wide: 0.4,
          });
          k.noise({
            dur: 0.34,
            amp: 0.13,
            color: 'pink',
            a: 0.02,
            d: 0.28,
            filters: [['bp', 1250 + r.j(150), 700, 0.9, 0.25]],
          }); // cold breath
          k.debris({ t: 0.012, spread: 0.2, n: 9, f: 1250, fj: 0.45, len: 0.014, amp: 0.12 + 0.05 * h, wide: 0.7 }); // ice crumbs
        },
      },
      // Fire: a bellows' whoomph that opens and closes, with ember crackle riding it.
      fire_shot: {
        cat: 'shot',
        n: 6,
        dur: 0.62,
        lp: 3000,
        hp: 90,
        pri: 2,
        drive: 1.3,
        width: 0.35,
        build(k, r, v) {
          const p = 1 + r.j(0.08),
            h = v.force;
          k.noise({
            dur: 0.3,
            amp: 0.85,
            color: 'pink',
            shape: 'swell',
            peak: 0.055 + 0.02 * r(),
            pow: 1.5,
            d: 0.26,
            flut: { rate: 24, depth: 0.35 },
            filters: [['bp', 300 * p, (720 + 260 * h) * p, 0.8, 0.09]],
          });
          k.noise({
            t: 0.05,
            dur: 0.55,
            amp: 0.6,
            color: 'pink',
            a: 0.04,
            d: 0.48,
            flut: { rate: 17, depth: 0.6 },
            filters: [['bp', 640 * p, 260, 0.7, 0.4]],
          });
          k.tone({
            f: 158 * p,
            f1: 112 * p,
            glide: 0.2,
            dur: 0.34,
            a: 0.03,
            d: 0.3,
            amp: 0.2,
            partials: [
              [1, 1],
              [2, 0.45, 0.7],
              [3, 0.2, 0.5],
            ],
          });
          k.debris({ t: 0.05, spread: 0.46, n: 9, f: 1150, fj: 0.6, len: 0.006, amp: 0.2, noisy: 0.8, wide: 0.6 });
        },
      },
      // Lightning: a small charge lets go. Unsteady slips on something hollow (a soft "drrt", low in the throat), the
      // coil's hum sagging after it, and the wooden post it stands on.
      lightning_shot: {
        cat: 'shot',
        n: 6,
        dur: 0.46,
        lp: 2700,
        hp: 100,
        pri: 2,
        trim: -1,
        width: 0.3,
        drive: 1.2,
        build(k, r, v) {
          const p = 1 + r.j(0.06),
            h = v.force;
          k.creak({
            dur: 0.2,
            rate: 128 * p,
            rate1: 74,
            jit: 0.45,
            mat: 'gourd',
            f: 400 * p,
            q: 3.5,
            a: 0.004,
            d: 0.17,
            amp: 0.55,
          });
          k.creak({
            t: 0.05 + 0.02 * r(),
            dur: 0.18,
            rate: 96,
            rate1: 52,
            jit: 0.6,
            mat: 'gourd',
            f: 560 * p,
            q: 4,
            a: 0.006,
            d: 0.15,
            amp: 0.24 + 0.14 * h,
          });
          k.tone({
            f: 196 * p,
            f1: 139 * p,
            glide: 0.24,
            dur: 0.42,
            a: 0.008,
            d: 0.36,
            amp: 0.26,
            partials: [
              [1, 1],
              [1.013, 0.6],
              [2, 0.42, 0.7],
              [3, 0.16, 0.5],
            ],
            am: { rate: 30 + r.j(4), depth: 0.5 },
          });
          k.strike({
            t: 0.002,
            mat: 'plank',
            f: 268 * p,
            d: 0.08,
            tc: 0.004 - 0.0014 * h,
            pos: v.pos,
            amp: 0.34,
            noise: 0.2,
          });
          k.noise({
            t: 0.004,
            dur: 0.24,
            amp: 0.3,
            color: 'pink',
            a: 0.01,
            d: 0.2,
            flut: { rate: 60, depth: 0.8 },
            filters: [['bp', 1150 * p, 640, 0.9, 0.2]],
          });
        },
      },

      // ===== impacts (one per element, plus armour and shield materials) =====
      // An arrow home: the shaft knocks and shivers, straw gives. (What it hit adds its own voice: hit_* in sfx_recipes.js.)
      impact_arrow: {
        cat: 'impact',
        n: 6,
        dur: 0.26,
        lp: 2600,
        hp: 90,
        pri: 1,
        drive: 1.2,
        room: 0.25,
        build(k, r, v) {
          const p = 1 + r.j(0.08),
            h = v.force;
          k.strike({
            t: 0.002,
            mat: 'plank',
            f: 262 * p,
            d: 0.075,
            tc: 0.004 - 0.0014 * h,
            pos: v.pos,
            amp: 0.55,
            noise: 0.2,
          });
          k.strike({
            t: 0.004,
            mat: 'bar',
            f: 184 * p,
            d: 0.12,
            tc: 0.004,
            pos: 0.15,
            bend: 0.06,
            bendT: 0.03,
            amp: 0.3,
          });
          k.creak({
            t: 0.008,
            dur: 0.1,
            rate: 62 * p,
            rate1: 44,
            jit: 0.1,
            mat: 'plank',
            f: 330 * p,
            q: 5,
            a: 0.004,
            d: 0.09,
            amp: 0.1 + 0.08 * h,
          }); // the shaft shivers
          k.noise({ dur: 0.1, amp: 0.4, color: 'pink', a: 0.003, d: 0.06, filters: [['bp', 640 * p, 420, 0.6, 0.05]] });
        },
      },
      impact_cannon: {
        cat: 'impact',
        n: 6,
        dur: 1.0,
        lp: 3200,
        hp: 80,
        pri: 1,
        trim: 0,
        drive: 1.7,
        width: 0.4,
        build(k, r, v) {
          const p = 1 + r.j(0.07),
            h = v.force;
          k.strike({
            t: 0.002,
            mat: 'stone',
            f: 172 * p,
            d: 0.16,
            tc: 0.0055 - 0.002 * h,
            pos: v.pos,
            bend: 0.12,
            bendT: 0.03,
            amp: 0.7,
            noise: 0.3,
          });
          k.noise({
            dur: 0.5,
            amp: 1,
            color: 'pink',
            a: 0.004,
            d: 0.34,
            filters: [
              ['lp', 1800 + 900 * h, 280, 0.6, 0.2],
              ['hp', 160, 0, 0.6],
            ],
          }); // earth
          k.debris({ t: 0.04, spread: 0.6, n: 20, f: 760, fj: 0.8, len: 0.02, amp: 0.2, wide: 0.8 });
        },
      },
      impact_frost: {
        cat: 'impact',
        n: 6,
        dur: 0.4,
        lp: 3200,
        hp: 130,
        pri: 2,
        width: 0.25,
        build(k, r, v) {
          const p = 1 + r.j(0.08),
            h = v.force;
          k.debris({ t: 0.001, spread: 0.2, n: 14, f: 980, fj: 0.5, len: 0.014, amp: 0.34, wide: 0.7 });
          k.strike({
            t: 0.002,
            mat: 'glass',
            f: 610 * p,
            d: 0.14,
            tc: 0.0036 - 0.001 * h,
            pos: v.pos,
            cents: 9,
            amp: 0.26,
            noise: 0.1,
          });
          k.noise({ dur: 0.12, amp: 0.3, color: 'pink', a: 0.003, d: 0.08, filters: [['bp', 560 * p, 0, 0.7]] }); // packed snow
        },
      },
      impact_fire: {
        cat: 'impact',
        n: 6,
        dur: 0.5,
        lp: 2800,
        hp: 100,
        pri: 2,
        width: 0.3,
        drive: 1.2,
        build(k, r, v) {
          const p = 1 + r.j(0.1);
          k.noise({
            dur: 0.42,
            amp: 0.7,
            color: 'pink',
            a: 0.01,
            d: 0.3,
            flut: { rate: 26, depth: 0.45 },
            filters: [['bp', (680 + 200 * v.force) * p, 330, 0.7, 0.25]],
          }); // poof
          k.tone({
            f: 190 * p,
            f1: 125 * p,
            glide: 0.08,
            dur: 0.14,
            a: 0.004,
            d: 0.11,
            amp: 0.26,
            partials: [
              [1, 1],
              [2, 0.3],
            ],
          });
          k.debris({ t: 0.02, spread: 0.36, n: 8, f: 1200, fj: 0.6, len: 0.006, amp: 0.2, noisy: 0.8, wide: 0.6 });
        },
      },
      impact_lightning: {
        cat: 'impact',
        n: 6,
        dur: 0.34,
        lp: 2500,
        hp: 100,
        pri: 2,
        trim: -1,
        width: 0.2,
        build(k, r, v) {
          const p = 1 + r.j(0.07),
            h = v.force;
          k.strike({
            t: 0.002,
            mat: 'skin',
            f: 176 * p,
            d: 0.16,
            tc: 0.0045 - 0.0015 * h,
            pos: v.pos,
            bend: 0.25,
            bendT: 0.02,
            amp: 0.46,
            noise: 0.2,
          });
          k.creak({
            t: 0.002,
            dur: 0.16,
            rate: 140,
            rate1: 60,
            jit: 0.6,
            mat: 'gourd',
            f: 470 * p,
            q: 3.5,
            a: 0.003,
            d: 0.12,
            amp: 0.34,
          });
          k.debris({
            t: 0.03,
            spread: 0.18,
            n: 5,
            f: 900,
            fj: 0.5,
            len: 0.007,
            amp: 0.12 + 0.06 * h,
            noisy: 0.8,
            wide: 0.7,
          }); // it earths itself in the gravel
        },
      },
      // Plate over leather: an iron sheet's own ratios, damped by the body behind it.
      impact_armor: {
        cat: 'impact',
        n: 6,
        dur: 0.4,
        lp: 2900,
        hp: 105,
        pri: 2,
        width: 0.15,
        room: 0.25,
        build(k, r, v) {
          const p = 1 + r.j(0.06);
          k.strike({
            t: 0.002,
            mat: 'plate',
            f: 247 * p,
            d: 0.26,
            tc: 0.0028 - 0.001 * v.force,
            pos: v.pos,
            cents: 14,
            amp: 0.42,
            noise: 0.16,
            wide: 0.3,
          });
          k.strike({ t: 0.003, mat: 'plank', f: 218 * p, d: 0.07, tc: 0.004, pos: 0.3, amp: 0.36 });
          k.noise({ dur: 0.09, amp: 0.26, color: 'pink', a: 0.003, d: 0.06, filters: [['bp', 520 * p, 0, 0.7]] });
        },
      },
      // A bronze-faced shield on an arm: the boss rings, the boards behind it answer, the strap gives.
      impact_shield: {
        cat: 'impact',
        n: 6,
        dur: 0.62,
        lp: 2900,
        hp: 105,
        pri: 3,
        width: 0.3,
        build(k, r, v) {
          const p = 1 + r.j(0.045),
            h = v.force;
          k.strike({
            t: 0.002,
            mat: 'bronze',
            f: 277 * p,
            d: 0.46,
            tc: 0.003 - 0.001 * h,
            pos: v.pos,
            cents: 7,
            amp: 0.4,
            noise: 0.1,
            wide: 0.5,
          });
          k.strike({ t: 0.003, mat: 'log', f: 208 * p, d: 0.12, tc: 0.0045, pos: 0.4, amp: 0.4, noise: 0.14 });
          k.noise({ t: 0.03, dur: 0.12, amp: 0.16, color: 'pink', a: 0.012, d: 0.09, filters: [['bp', 480, 0, 0.8]] });
        },
      },
      // The bolt jumps on: a thinner, quicker cousin of the shot.
      arc: {
        cat: 'impact',
        n: 6,
        dur: 0.22,
        lp: 2500,
        hp: 130,
        pri: 3,
        trim: -3,
        width: 0.25,
        drive: 1.8,
        build(k, r, v) {
          const p = 1 + r.j(0.09);
          k.creak({
            dur: 0.13,
            rate: 170 * p,
            rate1: 90,
            jit: 0.5,
            mat: 'gourd',
            f: 540 * p,
            q: 3.5,
            a: 0.004,
            d: 0.11,
            amp: 0.5,
          });
          k.tone({
            f: 294 * p,
            f1: 220 * p,
            glide: 0.1,
            dur: 0.17,
            a: 0.004,
            d: 0.14,
            amp: 0.2,
            partials: [
              [1, 1],
              [2, 0.4],
              [3, 0.16],
            ],
            am: { rate: 44, depth: 0.6 },
          });
          k.strike({ t: 0.004, mat: 'plank', f: 330 * p, d: 0.04, tc: 0.004, pos: v.pos, amp: 0.2 });
        },
      },

      // ===== kills =====
      // The foe turns into a puff: a warm marimba-and-nylon note on the combo ladder, and dust.
      kill: {
        wet: 0.14,
        cat: 'kill',
        n: 6,
        roots: [57, 60, 62, 64, 67, 72],
        dur: 0.62,
        lp: 3200,
        hp: 90,
        pri: 1,
        width: 0.25,
        build(k, r, v) {
          const h = v.force;
          k.strike({
            t: 0.002,
            mat: 'marimba',
            f: v.f0,
            d: 0.5 + r.j(0.05),
            tc: 0.0044 - 0.0014 * h,
            pos: v.pos,
            cents: 3,
            amp: 0.36,
            noise: 0.1,
          });
          k.pluck({
            t: 0.003,
            f: v.f0,
            d: 0.5,
            dur: 0.58,
            amp: 0.22,
            bright: 0.12 + 0.1 * h,
            pick: 0.2 + 0.1 * v.pos,
            filters: [['lp', 1700, 0, 0.6]],
          });
          k.noise({ dur: 0.3, amp: 0.34, color: 'pink', a: 0.008, d: 0.2, filters: [['bp', 760, 300, 0.7, 0.2]] });
          k.debris({ t: 0.03, spread: 0.2, n: 4, f: 800, fj: 0.5, len: 0.012, amp: 0.07, wide: 0.8 });
        },
      },
      kill_big: {
        cat: 'kill',
        n: 5,
        roots: [45, 48, 50, 52, 55],
        dur: 1.15,
        lp: 2600,
        hp: 75,
        pri: 3,
        drive: 1.4,
        width: 0.35,
        build(k, r, v) {
          const p = 1 + r.j(0.05);
          k.strike({
            t: 0.002,
            mat: 'iron',
            f: 262 * p,
            d: 0.22,
            tc: 0.005,
            pos: v.pos,
            cents: 12,
            amp: 0.26,
            noise: 0.2,
            wide: 0.4,
          }); // armour gives
          k.strike({
            t: 0.05 + 0.01 * r(),
            mat: 'skin',
            f: 118 * p,
            d: 0.3,
            tc: 0.007,
            pos: 0.3,
            bend: 0.3,
            bendT: 0.04,
            amp: 0.5,
          }); // the body lands
          k.pluck({
            t: 0.004,
            f: v.f0 * 2,
            d: 0.9,
            dur: 1.05,
            amp: 0.28,
            bright: 0.16,
            filters: [['lp', 1400, 0, 0.6]],
          });
          k.strike({ t: 0.004, mat: 'marimba', f: v.f0 * 2, d: 0.8, tc: 0.005, pos: v.pos, cents: 4, amp: 0.3 });
          k.noise({
            t: 0.045,
            dur: 0.4,
            amp: 0.5,
            color: 'pink',
            a: 0.008,
            d: 0.3,
            filters: [
              ['lp', 900, 260, 0.6, 0.25],
              ['hp', 150, 0, 0.6],
            ],
          });
          k.debris({ t: 0.09, spread: 0.5, n: 11, f: 700, fj: 0.7, len: 0.02, amp: 0.13, wide: 0.8 });
        },
      },

      // ===== coins and mallets (pitched notes; Sfx plays them in key, as figures) =====
      // A coin is a kalimba tine on a small wooden box, with a breath of brass.
      coin: {
        wet: 0.08,
        cat: 'action',
        n: 6,
        roots: [67, 69, 72, 74, 76, 79],
        dur: 0.5,
        lp: 3400,
        hp: 150,
        pri: 2,
        trim: -4,
        width: 0.2,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'kalimba',
            f: v.f0,
            d: 0.42 + r.j(0.05),
            tc: 0.0015,
            pos: v.pos,
            cents: 4,
            amp: 0.45,
            noise: 0.06,
          });
          k.strike({ t: 0.002, mat: 'plank', f: 290 * (1 + r.j(0.04)), d: 0.05, tc: 0.004, pos: 0.4, amp: 0.14 });
          k.strike({
            t: 0.006 + 0.004 * r(),
            mat: 'bronze',
            f: 830 * (1 + r.j(0.05)),
            d: 0.07,
            tc: 0.0015,
            pos: v.pos,
            amp: 0.13,
            wide: 0.6,
          });
        },
      },
      mallet: {
        wet: 0.12,
        cat: 'ui',
        n: 5,
        roots: [60, 64, 67, 71, 74],
        dur: 0.8,
        lp: 3200,
        hp: 100,
        pri: 1,
        width: 0.2,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'marimba',
            f: v.f0,
            d: 0.72 + r.j(0.06),
            tc: 0.0034 - 0.001 * v.force,
            pos: v.pos,
            cents: 3,
            amp: 0.5,
            noise: 0.1,
            wide: 0.25,
          });
        },
      },
      mallet_low: {
        cat: 'ui',
        n: 4,
        roots: [52, 55, 57, 60],
        dur: 0.3,
        lp: 2000,
        hp: 90,
        pri: 2,
        build(k, r, v) {
          k.strike({ t: 0.002, mat: 'marimba', f: v.f0 * 2, d: 0.16, tc: 0.0055, pos: v.pos, amp: 0.38 }); // its octave, for small speakers
          k.strike({ t: 0.002, mat: 'marimba', f: v.f0, d: 0.24, tc: 0.0055, pos: v.pos, amp: 0.5, noise: 0.12 }); // a muted bar
          k.strike({ t: 0.002, mat: 'plank', f: v.f0 * 2.02, d: 0.05, tc: 0.004, pos: 0.4, amp: 0.12 });
        },
      },

      // ===== interface =====
      ui_click: {
        cat: 'ui',
        n: 6,
        dur: 0.1,
        lp: 3000,
        hp: 150,
        pri: 0,
        trim: 3,
        build(k, r, v) {
          const p = 1 + r.j(0.05);
          k.strike({
            t: 0.002,
            mat: 'plank',
            f: 430 * p,
            d: 0.05,
            tc: 0.0032 - 0.0008 * v.force,
            pos: v.pos,
            amp: 0.5,
            noise: 0.1,
          });
          k.strike({ t: 0.002, mat: 'bar', f: 760 * p, d: 0.028, tc: 0.003, pos: v.pos, amp: 0.2 });
        },
      },
      ui_hover: {
        cat: 'ui',
        n: 4,
        dur: 0.05,
        lp: 2200,
        hp: 200,
        pri: 4,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'plank',
            f: 560 * (1 + r.j(0.05)),
            d: 0.026,
            tc: 0.004,
            pos: v.pos,
            amp: 0.4,
            noise: 0.06,
          });
        },
      },
      // A sheet lifted off the table: dozens of tiny buckles, a breath of air, and the edge tapping down.
      ui_open: {
        cat: 'ui',
        n: 4,
        dur: 0.36,
        lp: 2700,
        hp: 140,
        pri: 2,
        width: 0.3,
        room: 0.25,
        build(k, r, v) {
          k.debris({
            spread: 0.19,
            n: 22,
            f: 960 + 120 * v.force,
            fj: 0.5,
            len: 0.005,
            amp: 0.3,
            noisy: 1,
            wide: 0.7,
            shape: 'hump',
          });
          k.noise({
            dur: 0.24,
            amp: 0.34,
            color: 'pink',
            shape: 'swell',
            peak: 0.1,
            pow: 1.3,
            d: 0.12,
            flut: { rate: 46, depth: 0.6 },
            filters: [['bp', 460, 980 + r.j(90), 0.9, 0.14]],
          });
          k.strike({
            t: 0.17 + r.j(0.012),
            mat: 'plank',
            f: 372 * (1 + r.j(0.05)),
            d: 0.06,
            tc: 0.004,
            pos: v.pos,
            amp: 0.26,
            noise: 0.2,
          });
        },
      },
      ui_close: {
        cat: 'ui',
        n: 4,
        dur: 0.32,
        lp: 2500,
        hp: 120,
        pri: 2,
        width: 0.3,
        room: 0.3,
        build(k, r, v) {
          k.debris({
            spread: 0.09,
            n: 11,
            f: 840 + 100 * v.force,
            fj: 0.5,
            len: 0.005,
            amp: 0.22,
            noisy: 1,
            wide: 0.7,
            shape: 'even',
          });
          k.noise({
            dur: 0.16,
            amp: 0.32,
            color: 'pink',
            a: 0.02,
            d: 0.11,
            filters: [['bp', 860 + r.j(80), 420, 0.9, 0.1]],
          });
          k.strike({
            t: 0.085 + r.j(0.008),
            mat: 'plank',
            f: 292 * (1 + r.j(0.04)),
            d: 0.07,
            tc: 0.0048,
            pos: v.pos,
            amp: 0.42,
            noise: 0.24,
          });
          k.noise({
            t: 0.085,
            dur: 0.1,
            amp: 0.3,
            color: 'pink',
            a: 0.005,
            d: 0.08,
            filters: [['bp', 420, 280, 0.8, 0.07]],
          }); // it lies flat
        },
      },

      // ===== tower actions =====
      // Build: one satisfying "thock" of wood onto stone, then the weight settling into gravel.
      build: {
        wet: 0.07,
        cat: 'action',
        n: 5,
        dur: 0.6,
        lp: 3000,
        hp: 80,
        pri: 1,
        drive: 1.5,
        width: 0.25,
        build(k, r, v) {
          const p = 1 + r.j(0.05),
            t2 = 0.098 + r.j(0.012);
          k.strike({
            t: 0.002,
            mat: 'stone',
            f: 196 * p,
            d: 0.13,
            tc: 0.0045,
            pos: v.pos,
            bend: 0.06,
            bendT: 0.02,
            amp: 0.55,
            noise: 0.2,
          });
          k.strike({ t: 0.004, mat: 'plank', f: 345 * p, d: 0.11, tc: 0.0028, pos: v.pos, amp: 0.55, noise: 0.08 });
          k.strike({
            t: 0.002,
            mat: 'skin',
            f: 122 * p,
            d: 0.18,
            tc: 0.008,
            pos: 0.3,
            bend: 0.2,
            bendT: 0.03,
            amp: 0.3,
          });
          k.strike({ t: t2, mat: 'plank', f: 292 * p, d: 0.09, tc: 0.004, pos: v.pos, amp: 0.2, wide: 0.4 });
          k.noise({
            t: 0.012,
            dur: 0.24,
            amp: 0.2,
            color: 'pink',
            a: 0.012,
            d: 0.18,
            filters: [['bp', 700, 380, 0.7, 0.15]],
          });
          k.debris({ t: 0.05, spread: 0.34, n: 10, f: 820, fj: 0.6, len: 0.015, amp: 0.12, wide: 0.8 });
        },
      },
      // Upgrade: a small hammer on warm brass and a breath of lift; the hook adds a rising arpeggio in key.
      upgrade: {
        wet: 0.12,
        cat: 'action',
        n: 4,
        roots: [60, 62, 64, 67],
        snap: 'chord',
        dur: 1.1,
        lp: 3200,
        hp: 90,
        pri: 2,
        trim: -1,
        width: 0.45,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'bronze',
            f: v.f0,
            d: 0.8,
            tc: 0.0036,
            pos: v.pos,
            cents: 5,
            amp: 0.24,
            noise: 0.08,
            wide: 0.6,
          });
          k.strike({
            t: 0.002,
            mat: 'plank',
            f: 300 * (1 + r.j(0.04)),
            d: 0.09,
            tc: 0.0036,
            pos: v.pos,
            amp: 0.6,
            noise: 0.1,
          });
          k.noise({
            t: 0.02,
            dur: 0.6,
            amp: 0.26,
            color: 'pink',
            shape: 'swell',
            peak: 0.24,
            pow: 1.4,
            d: 0.4,
            filters: [['bp', 380, 1150, 0.8, 0.35]],
          });
          k.tone({
            t: 0.01,
            f: v.f0,
            dur: 0.9,
            a: 0.09,
            d: 0.8,
            amp: 0.13,
            partials: [
              [1, 1],
              [1.003, 0.6],
              [2, 0.35],
              [3, 0.12],
            ],
          });
        },
      },
      // Sell: a purse of old brass tipped onto a table.
      sell: {
        cat: 'action',
        n: 4,
        dur: 0.6,
        lp: 3200,
        hp: 120,
        pri: 2,
        width: 0.3,
        build(k, r, v) {
          let t = 0.004;
          for (let i = 0; i < 6; i++) {
            const s = 1 + r.j(0.16);
            k.strike({
              t,
              mat: 'bronze',
              f: 640 * s,
              d: 0.13 + 0.05 * r(),
              tc: 0.0026,
              pos: r(),
              cents: 10,
              amp: 0.26 * (1 - i * 0.11),
              noise: 0.05,
              wide: 0.7,
            });
            k.strike({
              t,
              mat: 'plank',
              f: 270 * (1 + r.j(0.08)),
              d: 0.05,
              tc: 0.004,
              pos: 0.4,
              amp: 0.2 * (1 - i * 0.12),
            });
            t += 0.034 + 0.034 * r();
          }
          k.noise({ dur: 0.2, amp: 0.26, color: 'pink', a: 0.012, d: 0.15, filters: [['bp', 620, 400, 0.7]] }); // the cloth
          void v;
        },
      },
      // Merge: breath drawn in, then a fused bloom (root, fifth, octave) with glass on top.
      merge: {
        wet: 0.18,
        cat: 'action',
        n: 3,
        roots: [57, 57, 57],
        dur: 1.9,
        lp: 3200,
        hp: 75,
        pri: 3,
        width: 0.55,
        build(k, r, v) {
          const f = v.f0,
            T = 0.15;
          k.noise({
            dur: 0.36,
            amp: 0.5,
            color: 'pink',
            shape: 'swell',
            peak: T,
            pow: 2.4,
            d: 0.12,
            filters: [['bp', 280, 1000, 0.9, T]],
          });
          k.tone({
            dur: 1.8,
            f,
            shape: 'swell',
            peak: T + 0.04,
            pow: 2,
            d: 1.5,
            amp: 0.3,
            partials: [
              [1, 1],
              [1.002, 0.6],
              [1.5, 0.6],
              [1.503, 0.4],
              [2, 0.3],
            ],
          });
          k.strike({
            t: T,
            mat: 'bronze',
            f: f * 2,
            d: 1.3,
            tc: 0.0045,
            pos: 0.3,
            cents: 6,
            amp: 0.26,
            noise: 0.1,
            wide: 0.6,
          });
          k.strike({
            t: T + 0.012,
            mat: 'glass',
            f: f * 3,
            d: 0.9,
            tc: 0.004,
            pos: 0.35,
            cents: 5,
            amp: 0.13,
            wide: 0.7,
          });
          k.strike({ t: T, mat: 'skin', f: 124, d: 0.3, tc: 0.008, pos: 0.3, bend: 0.25, bendT: 0.04, amp: 0.36 });
          k.debris({ t: T + 0.02, spread: 0.7, n: 10, f: 1000, fj: 0.5, len: 0.02, amp: 0.06, wide: 0.9 });
          void r;
        },
      },
      // A ruin repaired: stones set down one after the other, each a little higher, and two taps of a mallet to finish.
      repair: {
        cat: 'action',
        n: 4,
        dur: 1.75,
        lp: 3000,
        hp: 80,
        pri: 1,
        wet: 0.1,
        drive: 1.3,
        width: 0.35,
        build(k, r, v) {
          const p = 1 + r.j(0.04);
          k.noise({ dur: 0.3, amp: 0.35, color: 'pink', a: 0.03, d: 0.22, filters: [['bp', 620, 340, 0.7, 0.18]] }); // rubble pushed aside
          for (let i = 0; i < 6; i++) {
            const t = 0.1 + i * 0.19 + r.j(0.025);
            k.strike({
              t,
              mat: 'stone',
              f: (168 + i * 17) * p * (1 + r.j(0.03)),
              d: 0.12,
              tc: 0.0052,
              pos: v.pos,
              amp: 0.44 - i * 0.02,
              noise: 0.2,
              wide: 0.3,
            });
            if (i % 2) k.debris({ t: t + 0.01, spread: 0.16, n: 5, f: 640, fj: 0.6, len: 0.013, amp: 0.09, wide: 0.8 });
          }
          k.strike({ t: 1.31, mat: 'plank', f: 330 * p, d: 0.1, tc: 0.0034, pos: v.pos, amp: 0.42 });
          k.strike({ t: 1.47, mat: 'plank', f: 392 * p, d: 0.13, tc: 0.0034, pos: v.pos, amp: 0.46 });
        },
      },
      // A cleared wave when the music has its own cadence: the evening lets go. A low bowl, warm air, one late tine.
      wave_clear: {
        wet: 0.24,
        cat: 'action',
        n: 2,
        roots: [60, 60],
        snap: 'tonic',
        dur: 2.1,
        lp: 2500,
        hp: 90,
        pri: 3,
        trim: -4,
        width: 0.6,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'bronze',
            f: v.f0 * 0.75,
            d: 1.9,
            tc: 0.0075,
            pos: 0.3,
            cents: 5,
            amp: 0.32,
            noise: 0.08,
            wide: 0.6,
          });
          k.strike({ t: 0.004, mat: 'log', f: 196, d: 0.14, tc: 0.006, pos: 0.4, amp: 0.13 });
          k.vox({
            t: 0.05,
            dur: 1.7,
            f: v.f0 / 2,
            breath: 0.35,
            soft: 2.5,
            jit: 0.004,
            a: 0.35,
            d: 1.4,
            form: [
              [330, 420, 3, 1],
              [760, 860, 4, 0.3],
            ],
            amp: 0.2,
          });
          k.strike({
            t: 0.42 + r.j(0.02),
            mat: 'kalimba',
            f: v.f0 * 3,
            d: 0.9,
            tc: 0.0045,
            pos: 0.4,
            cents: 5,
            amp: 0.27,
            wide: 0.7,
          });
          k.noise({
            dur: 1.4,
            amp: 0.2,
            color: 'pink',
            a: 0.3,
            d: 1.1,
            flut: { rate: 5, depth: 0.5 },
            filters: [['bp', 460, 900, 0.7, 0.8]],
          });
        },
      },

      // ===== waves, alerts, enemies =====
      // Wave start: three soft hand-drum strokes and a wooden rim, like someone tapping the table edge.
      wave_start: {
        wet: 0.14,
        cat: 'action',
        n: 3,
        dur: 1.15,
        lp: 2000,
        hp: 75,
        pri: 2,
        drive: 1.5,
        width: 0.3,
        build(k, r) {
          const hit = (t, amp, f, tc) => {
            const p = 1 + r.j(0.02);
            k.strike({
              t,
              mat: 'skin',
              f: f * p,
              d: 0.42,
              tc,
              pos: 0.22 + 0.15 * r(),
              bend: 0.16,
              bendT: 0.05,
              amp,
              noise: 0.3,
              wide: 0.25,
            });
          };
          hit(0.002, 0.7, 147, 0.0062);
          hit(0.19 + r.j(0.006), 0.4, 185, 0.0055);
          hit(0.38 + r.j(0.006), 0.62, 139, 0.0066);
          k.strike({
            t: 0.285 + r.j(0.006),
            mat: 'plank',
            f: 372,
            d: 0.06,
            tc: 0.0036,
            pos: 0.3,
            amp: 0.12,
            wide: 0.6,
          });
          k.noise({
            t: 0.38,
            dur: 0.6,
            amp: 0.12,
            color: 'pink',
            a: 0.02,
            d: 0.5,
            filters: [['bp', 420, 260, 0.7, 0.4]],
          });
        },
      },
      // A life lost: a muted bronze bell with slow beats, and over it two tines falling a fifth onto the key note. The
      // tines carry it on a phone, whose speaker has nothing of the bell.
      leak: {
        wet: 0.18,
        cat: 'action',
        n: 3,
        roots: [55, 55, 55],
        snap: 'tonic',
        dur: 1.7,
        lp: 2200,
        hp: 75,
        pri: 2,
        width: 0.35,
        build(k, r, v) {
          const f = v.f0;
          k.strike({
            t: 0.002,
            mat: 'bell',
            f,
            d: 1.5,
            tc: 0.0065,
            pos: v.pos,
            cents: 5,
            amp: 0.28,
            noise: 0.12,
            wide: 0.45,
          });
          k.strike({ t: 0.002, mat: 'kalimba', f: f * 3, d: 0.42, tc: 0.0045, pos: 0.4, cents: 3, amp: 0.36 });
          k.strike({ t: 0.17, mat: 'kalimba', f: f * 2, d: 0.9, tc: 0.0045, pos: 0.4, cents: 4, amp: 0.42, wide: 0.3 });
          k.strike({
            t: 0.004,
            mat: 'skin',
            f: 124 * (1 + r.j(0.03)),
            d: 0.2,
            tc: 0.0085,
            pos: 0.3,
            bend: 0.3,
            bendT: 0.05,
            amp: 0.2,
          });
          k.noise({ dur: 0.36, amp: 0.2, color: 'pink', a: 0.012, d: 0.28, filters: [['bp', 560, 260, 0.7, 0.25]] });
        },
      },
      // The last lives: three slow notes going down to the key note over two soft beats of a drum. Heard once, when the
      // keep comes into danger, after the bell of the life that did it.
      lives_low: {
        wet: 0.2,
        cat: 'action',
        n: 2,
        roots: [55, 55],
        snap: 'tonic',
        dur: 2.1,
        lp: 2400,
        hp: 80,
        pri: 2,
        width: 0.35,
        build(k, r, v) {
          const f = v.f0;
          [
            [0.002, 4, 0.34, 0.6],
            [0.3, 3, 0.36, 0.6],
            [0.62, 2, 0.44, 1.2],
          ].forEach(([t, h, amp, d]) => {
            k.strike({ t, mat: 'kalimba', f: f * h, d, tc: 0.0048, pos: 0.4, cents: 4, amp, wide: 0.3 });
            k.strike({
              t: t + 0.003,
              mat: 'marimba',
              f: (f * h) / 2,
              d: d * 0.8,
              tc: 0.007,
              pos: v.pos,
              amp: amp * 0.5,
            });
          });
          for (const t of [0.004, 0.622])
            k.strike({
              t,
              mat: 'skin',
              f: 118 * (1 + r.j(0.02)),
              d: 0.24,
              tc: 0.0085,
              pos: 0.3,
              bend: 0.2,
              bendT: 0.05,
              amp: 0.24,
            });
        },
      },
      // Mending: two soft wooden notes, a fifth apart, under a warm breath.
      heal: {
        cat: 'reaction',
        n: 4,
        roots: [62, 64, 67, 69],
        snap: 'chord',
        dur: 0.85,
        lp: 2400,
        hp: 130,
        pri: 3,
        trim: -6,
        width: 0.5,
        wet: 0.18,
        build(k, r, v) {
          k.vox({
            dur: 0.7,
            f: v.f0 * 0.98,
            f1: v.f0,
            f2: v.f0,
            breath: 0.45,
            soft: 2.5,
            jit: 0.004,
            a: 0.09,
            d: 0.55,
            form: [
              [420, 560, 3, 1],
              [900, 1050, 4, 0.3],
            ],
            amp: 0.3,
          });
          k.strike({ t: 0.02, mat: 'marimba', f: v.f0, d: 0.6, tc: 0.0055, pos: v.pos, cents: 4, amp: 0.3, wide: 0.4 });
          k.strike({
            t: 0.14 + r.j(0.012),
            mat: 'marimba',
            f: v.f0 * 1.5,
            d: 0.6,
            tc: 0.0055,
            pos: 0.4,
            cents: 4,
            amp: 0.2,
            wide: 0.6,
          });
        },
      },
      shield_break: {
        wet: 0.16,
        cat: 'reaction',
        n: 4,
        dur: 0.9,
        lp: 3000,
        hp: 100,
        pri: 3,
        width: 0.45,
        build(k, r, v) {
          const p = 1 + r.j(0.04);
          k.strike({
            t: 0.002,
            mat: 'bronze',
            f: 330 * p,
            d: 0.6,
            tc: 0.003,
            pos: v.pos,
            cents: 16,
            amp: 0.34,
            noise: 0.25,
            wide: 0.6,
          });
          k.strike({ t: 0.004, mat: 'stone', f: 210 * p, d: 0.1, tc: 0.0035, pos: 0.3, amp: 0.4 }); // the crack
          k.debris({ t: 0.02, spread: 0.5, n: 20, f: 1020, fj: 0.55, len: 0.026, amp: 0.2, wide: 0.9 }); // shards on the table
        },
      },
      // A heavy foot in gravel: heel, sole, and the harness settling.
      brute_step: {
        cat: 'step',
        n: 6,
        dur: 0.36,
        lp: 1500,
        hp: 80,
        pri: 3,
        drive: 1.5,
        trim: 1,
        build(k, r, v) {
          const p = 1 + r.j(0.07),
            t2 = 0.05 + 0.014 * r();
          k.strike({
            t: 0.002,
            mat: 'skin',
            f: 134 * p,
            d: 0.13,
            tc: 0.0075 - 0.002 * v.force,
            pos: 0.3,
            bend: 0.25,
            bendT: 0.03,
            amp: 0.55,
            noise: 0.2,
          });
          k.debris({
            t: 0.004,
            spread: 0.07,
            n: 9,
            f: 480,
            fj: 0.6,
            len: 0.01,
            amp: 0.26,
            noisy: 0.7,
            wide: 0.4,
            shape: 'even',
          });
          k.noise({
            t: t2,
            dur: 0.14,
            amp: 0.4,
            color: 'pink',
            a: 0.012,
            d: 0.1,
            flut: { rate: 60, depth: 0.7 },
            filters: [['bp', 520 * p, 330, 0.8, 0.1]],
          });
          k.strike({ t: t2 + 0.03, mat: 'iron', f: 350 * p, d: 0.06, tc: 0.005, pos: r(), amp: 0.09 });
        },
      },
      // A boss nobody has introduced: a big animal's breath through a chest, more air and gravel than voice. Never a horn.
      boss_roar: {
        cat: 'boss',
        n: 3,
        dur: 2.4,
        lp: 1700,
        hp: 75,
        pri: 3,
        drive: 1.4,
        width: 0.45,
        wet: 0.2,
        build(k, r) {
          const p = 1 + r.j(0.05);
          k.strike({
            t: 0.03,
            mat: 'skin',
            f: 118 * p,
            d: 0.4,
            tc: 0.008,
            pos: 0.25,
            bend: 0.3,
            bendT: 0.05,
            amp: 0.6,
            noise: 0.3,
          }); // it sets a foot down first
          k.vox({
            t: 0.24,
            dur: 2,
            f: 82 * p,
            f1: 98 * p,
            f2: 66 * p,
            mid: 0.25,
            breath: 0.45,
            soft: 5,
            jit: 0.03,
            am: { rate: 21 + r.j(3), depth: 0.55 },
            a: 0.22,
            hold: 0.3,
            d: 1.3,
            form: [
              [300, 460, 3.5, 1],
              [640, 860, 4, 0.55],
              [1200, 1000, 5, 0.18],
            ],
            amp: 0.8,
          });
          k.noise({
            t: 0.2,
            dur: 2,
            amp: 0.55,
            color: 'pink',
            shape: 'swell',
            peak: 0.36,
            pow: 1.5,
            d: 1.6,
            flut: { rate: 23, depth: 0.65 },
            filters: [['bp', 420, 640, 0.9, 0.5]],
          });
          k.debris({ t: 0.05, spread: 1.4, n: 18, f: 440, fj: 0.6, len: 0.02, amp: 0.12, wide: 0.9 });
        },
      },
      boss_death: {
        wet: 0.18,
        cat: 'boss',
        n: 2,
        roots: [50, 50],
        snap: 'tonic',
        dur: 3,
        lp: 1900,
        hp: 75,
        pri: 3,
        drive: 1.5,
        width: 0.5,
        build(k, r, v) {
          k.noise({
            dur: 1.1,
            amp: 0.6,
            color: 'pink',
            a: 0.08,
            d: 1,
            flut: { rate: 19, depth: 0.7 },
            filters: [['bp', 560, 240, 1, 0.9]],
          }); // the last breath
          k.tone({
            wave: 'saw',
            f: 98,
            f1: 66,
            glide: 0.8,
            dur: 1,
            a: 0.06,
            d: 0.9,
            amp: 0.4,
            am: { rate: 18 + r.j(2), depth: 0.7 },
            filters: [['lp', 700, 260, 0.7, 0.8]],
          });
          k.strike({
            t: 0.42,
            mat: 'skin',
            f: 118,
            d: 0.55,
            tc: 0.009,
            pos: 0.25,
            bend: 0.4,
            bendT: 0.06,
            amp: 0.8,
            noise: 0.4,
          }); // the fall
          k.strike({ t: 0.43, mat: 'stone', f: 168, d: 0.2, tc: 0.006, pos: 0.4, amp: 0.45 });
          k.noise({
            t: 0.42,
            dur: 1.1,
            amp: 0.8,
            color: 'pink',
            a: 0.006,
            d: 0.8,
            filters: [
              ['lp', 1100, 220, 0.6, 0.5],
              ['hp', 140, 0, 0.6],
            ],
          });
          k.debris({ t: 0.5, spread: 1.4, n: 30, f: 640, fj: 0.8, len: 0.022, amp: 0.2, wide: 0.9 });
          k.strike({ t: 0.95, mat: 'bell', f: v.f0 * 2, d: 1.9, tc: 0.007, pos: 0.3, cents: 4, amp: 0.2, wide: 0.6 }); // rest
        },
      },

      // ===== abilities =====
      meteor_arm: {
        cat: 'ability',
        n: 3,
        dur: 0.95,
        lp: 1800,
        hp: 80,
        pri: 3,
        trim: -8,
        width: 0.4,
        build(k, r) {
          k.noise({
            dur: 0.9,
            amp: 0.7,
            color: 'pink',
            shape: 'swell',
            peak: 0.3,
            pow: 1.6,
            d: 0.6,
            flut: { rate: 15, depth: 0.6 },
            filters: [['bp', 320, 620, 0.8, 0.4]],
          });
          k.tone({
            f: 165,
            dur: 0.9,
            shape: 'swell',
            peak: 0.28,
            d: 0.6,
            amp: 0.12,
            partials: [
              [1, 1],
              [1.5, 0.6],
              [2, 0.4],
              [3, 0.2],
            ],
          });
          k.debris({ t: 0.12, spread: 0.6, n: 9, f: 1050, fj: 0.6, len: 0.006, amp: 0.13, noisy: 0.8, wide: 0.8 });
          void r;
        },
      },
      nova_arm: {
        wet: 0.24,
        cat: 'ability',
        n: 3,
        roots: [64, 67, 69],
        snap: 'chord',
        dur: 1.1,
        lp: 2400,
        hp: 140,
        pri: 3,
        trim: -9,
        width: 0.6,
        build(k, r, v) {
          k.tone({
            f: v.f0,
            dur: 1.05,
            shape: 'swell',
            peak: 0.34,
            pow: 1.6,
            d: 0.75,
            amp: 0.3,
            partials: [
              [1, 1],
              [1.004, 0.7],
              [1.5, 0.35],
              [2, 0.16],
            ],
          });
          k.noise({
            dur: 0.9,
            amp: 0.3,
            color: 'pink',
            shape: 'swell',
            peak: 0.36,
            pow: 1.8,
            d: 0.5,
            filters: [['bp', 520, 1100, 0.9, 0.36]],
          });
          k.debris({ t: 0.2, spread: 0.6, n: 8, f: 1100, fj: 0.45, len: 0.015, amp: 0.07, wide: 0.9 });
          void r;
        },
      },
      // The meteor's fall is a reversed swell: 550 ms of gathering air that is sucked away as it lands.
      meteor_fall: {
        cat: 'ability',
        n: 3,
        dur: 0.85,
        lp: 2800,
        hp: 80,
        pri: 3,
        trim: -4,
        width: 0.5,
        drive: 1.2,
        build(k, r) {
          const P = 0.545;
          k.noise({
            dur: 0.75,
            amp: 0.85,
            color: 'pink',
            shape: 'swell',
            peak: P,
            pow: 2.3,
            d: 0.16,
            flut: { rate: 21, depth: 0.45 },
            filters: [['bp', 280, 980, 0.9, P]],
          });
          k.noise({
            t: 0.1,
            dur: 0.62,
            amp: 0.22,
            color: 'pink',
            shape: 'swell',
            peak: P - 0.1,
            pow: 3,
            d: 0.12,
            filters: [['bp', 900, 1700, 0.9, P - 0.1]],
          });
          k.tone({
            f: 294,
            f1: 185,
            glide: P,
            dur: 0.72,
            shape: 'swell',
            peak: P,
            pow: 2,
            d: 0.16,
            amp: 0.11,
            partials: [
              [1, 1],
              [1.008, 0.7],
              [2, 0.4],
              [3, 0.2],
            ],
          });
          k.debris({ t: 0.2, spread: 0.34, n: 9, f: 1000, fj: 0.6, len: 0.006, amp: 0.1, noisy: 0.8, wide: 0.8 });
          void r;
        },
      },
      // The impact, in layers: crack, drum body, earth, a second bloom of flame, big stones, then pebbles and embers.
      meteor_impact: {
        wet: 0.18,
        cat: 'ability',
        n: 3,
        dur: 2.8,
        lp: 3300,
        hp: 75,
        pri: 3,
        drive: 2,
        width: 0.55,
        build(k, r, v) {
          const p = 1 + r.j(0.04);
          k.strike({
            t: 0.002,
            mat: 'stone',
            f: 186 * p,
            d: 0.2,
            tc: 0.004,
            pos: v.pos,
            bend: 0.1,
            bendT: 0.03,
            amp: 0.6,
            noise: 0.4,
          });
          k.strike({
            t: 0.003,
            mat: 'skin',
            f: 112 * p,
            d: 0.75,
            tc: 0.0075,
            pos: 0.26,
            bend: 0.55,
            bendT: 0.06,
            amp: 0.75,
          });
          k.noise({
            dur: 0.95,
            amp: 1.1,
            color: 'pink',
            a: 0.004,
            d: 0.6,
            filters: [
              ['lp', 2700, 250, 0.6, 0.28],
              ['hp', 130, 0, 0.6],
            ],
          });
          k.noise({
            t: 0.07,
            dur: 1.5,
            amp: 0.62,
            color: 'pink',
            a: 0.12,
            d: 1.2,
            flut: { rate: 13, depth: 0.65 },
            filters: [['bp', 640, 240, 0.7, 1]],
          }); // flame rolls outward
          k.debris({ t: 0.1, spread: 0.8, n: 14, f: 380, fj: 0.6, len: 0.04, amp: 0.34, wide: 0.8 }); // stones
          k.debris({ t: 0.22, spread: 1.7, n: 34, f: 900, fj: 0.7, len: 0.015, amp: 0.17, wide: 1 }); // pebbles
          k.debris({ t: 0.4, spread: 2.1, n: 18, f: 1200, fj: 0.5, len: 0.005, amp: 0.1, noisy: 0.9, wide: 1 }); // embers
        },
      },
      // Frost nova: ice cracks, a cold bloom of glass (root, fifth, octave), then frost settling for two seconds.
      nova: {
        wet: 0.24,
        cat: 'ability',
        n: 3,
        roots: [62, 62, 62],
        snap: 'tonic',
        dur: 2.9,
        lp: 3200,
        hp: 85,
        pri: 3,
        trim: 0,
        width: 0.65,
        build(k, r, v) {
          const f = v.f0;
          k.strike({ t: 0.002, mat: 'stone', f: 230, d: 0.12, tc: 0.003, pos: v.pos, amp: 0.42, noise: 0.35 });
          k.strike({ t: 0.004, mat: 'skin', f: 132, d: 0.4, tc: 0.0075, pos: 0.3, bend: 0.4, bendT: 0.05, amp: 0.55 });
          k.debris({ t: 0.004, spread: 0.32, n: 22, f: 980, fj: 0.5, len: 0.014, amp: 0.3, wide: 0.8 });
          k.noise({
            dur: 1.6,
            amp: 0.5,
            color: 'pink',
            a: 0.03,
            d: 1.2,
            flut: { rate: 9, depth: 0.4 },
            filters: [['bp', 1050, 380, 0.7, 0.9]],
          }); // the cold rolls out
          const notes = [
            [1, 0.3, 0.012],
            [1.5, 0.2, 0.05],
            [2, 0.18, 0.095],
            [3, 0.09, 0.15],
          ];
          for (const [m, a, t] of notes) {
            k.strike({
              t: t + 0.004 * r(),
              mat: 'glass',
              f: f * m,
              d: 2.1 / Math.sqrt(m),
              tc: 0.004,
              pos: 0.3 + 0.2 * r(),
              cents: 6,
              amp: a,
              wide: 0.7,
            });
            k.tone({
              t,
              f: f * m,
              dur: 2,
              a: 0.14,
              d: 1.7 / Math.sqrt(m),
              amp: a * 0.6,
              partials: [
                [1, 1],
                [1.0038, 0.8],
              ],
            });
          }
          k.debris({ t: 0.35, spread: 2.1, n: 30, f: 1150, fj: 0.45, len: 0.022, amp: 0.085, wide: 1 });
        },
      },
      ability_cancel: {
        cat: 'ui',
        n: 3,
        dur: 0.2,
        lp: 2400,
        hp: 120,
        pri: 4,
        build(k, r, v) {
          k.noise({ dur: 0.18, amp: 0.34, color: 'pink', a: 0.014, d: 0.14, filters: [['bp', 900, 400, 0.9, 0.13]] });
          k.strike({ t: 0.03, mat: 'plank', f: 262 * (1 + r.j(0.04)), d: 0.05, tc: 0.005, pos: v.pos, amp: 0.18 });
        },
      },

      // ===== elemental reactions (td:reaction, from ws/combat-depth) =====
      // Fire on frost: the ice cracks, sighs into steam, and drips.
      react_melt: {
        cat: 'reaction',
        n: 4,
        dur: 0.85,
        lp: 2700,
        hp: 100,
        pri: 3,
        width: 0.45,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'glass',
            f: 494 * (1 + r.j(0.06)),
            d: 0.12,
            tc: 0.0034,
            pos: v.pos,
            cents: 14,
            amp: 0.24,
            noise: 0.2,
          });
          k.noise({
            dur: 0.7,
            amp: 0.7,
            color: 'pink',
            a: 0.022,
            d: 0.52,
            flut: { rate: 30, depth: 0.5 },
            filters: [['bp', 1200, 520, 0.8, 0.45]],
          });
          k.bubbles({ t: 0.06, spread: 0.55, n: 11, f: 560, fj: 0.6, rise: 0.45, d: 0.07, amp: 0.26, wide: 0.8 });
          k.strike({ t: 0.004, mat: 'skin', f: 150, d: 0.12, tc: 0.006, pos: 0.3, bend: 0.2, bendT: 0.03, amp: 0.26 });
        },
      },
      // Frost meets lightning: the cold metal hums, then lets go all at once.
      react_superconduct: {
        cat: 'reaction',
        n: 4,
        roots: [59, 62, 64, 67],
        snap: 'chord',
        dur: 0.85,
        lp: 2700,
        hp: 110,
        pri: 3,
        width: 0.45,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'glass',
            f: v.f0,
            d: 0.62,
            tc: 0.0036,
            pos: v.pos,
            cents: 9,
            amp: 0.34,
            wide: 0.6,
          });
          k.tone({
            f: v.f0 / 2,
            dur: 0.6,
            shape: 'swell',
            peak: 0.09,
            d: 0.46,
            amp: 0.24,
            partials: [
              [1, 1],
              [1.014, 0.8],
              [2, 0.3],
            ],
            am: { rate: 26, depth: 0.5 },
          });
          k.creak({
            t: 0.05,
            dur: 0.2,
            rate: 60,
            rate1: 150,
            jit: 0.5,
            mat: 'gourd',
            f: 470,
            q: 4,
            a: 0.02,
            d: 0.17,
            amp: 0.24,
          });
          k.strike({
            t: 0.075,
            mat: 'iron',
            f: 262 * (1 + r.j(0.05)),
            d: 0.2,
            tc: 0.004,
            pos: 0.3,
            amp: 0.22,
            noise: 0.2,
            wide: 0.4,
          });
        },
      },
      // Fire meets lightning: a push of air more than a bang, with the charge running off through the grass.
      react_overload: {
        cat: 'reaction',
        n: 4,
        dur: 0.85,
        lp: 2500,
        hp: 80,
        pri: 3,
        drive: 1.6,
        width: 0.45,
        build(k, r, v) {
          k.noise({
            dur: 0.1,
            amp: 0.4,
            color: 'pink',
            shape: 'swell',
            peak: 0.035,
            pow: 2,
            d: 0.05,
            filters: [['bp', 420, 900, 0.9, 0.035]],
          });
          k.strike({
            t: 0.034,
            mat: 'skin',
            f: 130 * (1 + r.j(0.06)),
            d: 0.36,
            tc: 0.006,
            pos: v.pos,
            bend: 0.35,
            bendT: 0.04,
            amp: 0.62,
            noise: 0.25,
          });
          k.noise({
            t: 0.034,
            dur: 0.6,
            amp: 0.8,
            color: 'pink',
            a: 0.006,
            d: 0.42,
            filters: [
              ['lp', 1500, 260, 0.6, 0.26],
              ['hp', 150, 0, 0.6],
            ],
          });
          k.creak({
            t: 0.06,
            dur: 0.4,
            rate: 130,
            rate1: 38,
            jit: 0.65,
            mat: 'gourd',
            f: 430,
            q: 3.5,
            a: 0.01,
            d: 0.36,
            amp: 0.24,
          });
          k.debris({ t: 0.07, spread: 0.5, n: 9, f: 700, fj: 0.6, len: 0.016, amp: 0.14, wide: 0.9 });
        },
      },
      react_shatter: {
        cat: 'reaction',
        n: 4,
        dur: 0.65,
        lp: 3200,
        hp: 130,
        pri: 4,
        width: 0.45,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'glass',
            f: 520 * (1 + r.j(0.06)),
            d: 0.18,
            tc: 0.0026,
            pos: v.pos,
            cents: 15,
            amp: 0.34,
            noise: 0.2,
            wide: 0.5,
          });
          k.debris({ t: 0.004, spread: 0.45, n: 26, f: 1080, fj: 0.55, len: 0.018, amp: 0.3, wide: 0.9 });
        },
      },

      // ===== tower voices on selection (td:select, from ws/ux-controls-hud) =====
      sel_archer: {
        cat: 'ui',
        n: 3,
        dur: 0.4,
        lp: 2400,
        hp: 110,
        pri: 4,
        build(k, r, v) {
          k.noise({
            dur: 0.2,
            amp: 0.35,
            color: 'pink',
            a: 0.03,
            d: 0.18,
            gate: { rate: 60, min: 0.004, max: 0.012 },
            filters: [['bp', 640 + r.j(60), 820, 1.8, 0.18]],
          }); // the bow bends
          k.pluck({
            t: 0.15,
            f: 196 * (1 + r.j(0.03)),
            d: 0.24,
            dur: 0.24,
            amp: 0.3,
            bright: 0.15,
            pick: 0.2 + 0.2 * v.pos,
            filters: [['lp', 1300, 0, 0.6]],
          });
        },
      },
      sel_cannon: {
        cat: 'ui',
        n: 3,
        dur: 0.32,
        lp: 2400,
        hp: 110,
        pri: 4,
        build(k, r, v) {
          k.strike({
            t: 0.002,
            mat: 'iron',
            f: 330 * (1 + r.j(0.03)),
            d: 0.13,
            tc: 0.0036,
            pos: v.pos,
            cents: 12,
            amp: 0.3,
          });
          k.strike({ t: 0.075, mat: 'plank', f: 236, d: 0.09, tc: 0.0045, pos: v.pos, amp: 0.45, noise: 0.15 });
        },
      },
      sel_frost: {
        cat: 'ui',
        n: 3,
        roots: [62, 67, 69],
        snap: 'chord',
        dur: 0.75,
        lp: 2600,
        hp: 130,
        pri: 4,
        width: 0.35,
        build(k, r, v) {
          k.strike({ t: 0.002, mat: 'glass', f: v.f0, d: 0.6, tc: 0.0042, pos: v.pos, cents: 6, amp: 0.4, wide: 0.5 });
          k.creak({
            t: 0.01,
            dur: 0.16,
            rate: 40,
            rate1: 90,
            jit: 0.5,
            mat: 'stone',
            f: 460,
            q: 6,
            a: 0.02,
            d: 0.14,
            amp: 0.12,
          }); // ice settling
          k.strike({ t: 0.002, mat: 'plank', f: 290 * (1 + r.j(0.04)), d: 0.05, tc: 0.0045, pos: 0.4, amp: 0.16 });
        },
      },
      sel_fire: {
        cat: 'ui',
        n: 3,
        dur: 0.5,
        lp: 2300,
        hp: 100,
        pri: 4,
        width: 0.3,
        build(k, r) {
          k.noise({
            dur: 0.44,
            amp: 0.6,
            color: 'pink',
            shape: 'swell',
            peak: 0.09,
            pow: 1.4,
            d: 0.32,
            flut: { rate: 19, depth: 0.6 },
            filters: [['bp', 330 + r.j(40), 640, 0.8, 0.14]],
          });
          k.tone({
            f: 131,
            f1: 156,
            glide: 0.12,
            dur: 0.36,
            a: 0.05,
            d: 0.28,
            amp: 0.2,
            partials: [
              [1, 1],
              [2, 0.5, 0.7],
              [3, 0.2, 0.5],
            ],
          });
          k.debris({ t: 0.06, spread: 0.3, n: 8, f: 1000, fj: 0.6, len: 0.007, amp: 0.2, noisy: 0.7, wide: 0.6 });
          k.strike({ t: 0.004, mat: 'clay', f: 262, d: 0.08, tc: 0.005, pos: 0.4, amp: 0.2 }); // the brazier's bowl
        },
      },
      sel_lightning: {
        cat: 'ui',
        n: 3,
        dur: 0.5,
        lp: 2000,
        hp: 130,
        pri: 4,
        width: 0.25,
        build(k, r) {
          const p = 1 + r.j(0.04);
          k.tone({
            f: 147 * p,
            f1: 165 * p,
            glide: 0.2,
            dur: 0.46,
            shape: 'swell',
            peak: 0.12,
            d: 0.33,
            amp: 0.4,
            partials: [
              [1, 1],
              [1.013, 0.7],
              [2, 0.5],
              [3, 0.2],
            ],
            am: { rate: 27, depth: 0.6 },
          });
          k.creak({
            t: 0.09,
            dur: 0.14,
            rate: 70,
            rate1: 140,
            jit: 0.5,
            mat: 'gourd',
            f: 420 * p,
            q: 4,
            a: 0.02,
            d: 0.12,
            amp: 0.2,
          });
          k.strike({
            t: 0.002,
            mat: 'bronze',
            f: 294 * p,
            d: 0.2,
            tc: 0.005,
            pos: 0.4,
            cents: 7,
            amp: 0.16,
            wide: 0.4,
          });
        },
      },

      // ===== world =====
      // The season turns: a long breath of wind, and a few wooden chimes far off.
      season_turn: {
        wet: 0.3,
        cat: 'action',
        n: 2,
        roots: [62, 62],
        snap: 'tonic',
        dur: 3,
        lp: 2400,
        hp: 110,
        pri: 5,
        trim: -7,
        width: 0.7,
        build(k, r, v) {
          k.noise({
            dur: 2.9,
            amp: 0.7,
            color: 'pink',
            shape: 'swell',
            peak: 1,
            pow: 1.4,
            d: 2.2,
            flut: { rate: 3, depth: 0.5 },
            filters: [['bp', 360, 760, 0.7, 1.1]],
          });
          const ds = [1, 1.5, 2, 1.5];
          let t = 0.45;
          for (let i = 0; i < 4; i++) {
            k.strike({
              t,
              mat: 'marimba',
              f: v.f0 * ds[i],
              d: 0.7,
              tc: 0.0045,
              pos: r(),
              cents: 5,
              amp: 0.13,
              wide: 0.9,
            });
            t += 0.24 + 0.2 * r();
          }
        },
      },

      // ===== fallback stingers (only when the music has none of its own) =====
      swell: {
        wet: 0.24,
        cat: 'action',
        n: 2,
        roots: [48, 48],
        snap: 'tonic',
        dur: 2.8,
        lp: 1700,
        hp: 65,
        pri: 5,
        trim: -4,
        width: 0.55,
        build(k, r, v) {
          // a held bowed chord and one soft drum, not an organ
          for (const [m, a, t] of [
            [1, 0.4, 0],
            [1.5, 0.24, 0.05],
            [2, 0.3, 0.1],
          ])
            k.vox({
              t,
              dur: 2.6 - t,
              f: v.f0 * m,
              breath: 0.16,
              soft: 4,
              jit: 0.005,
              vib: { rate: 4.6 + 0.4 * m, depth: 0.004 },
              a: 0.45,
              hold: 0.4,
              d: 1.6,
              form: [
                [360 + 90 * m, 420 + 90 * m, 2.4, 1],
                [900, 1000, 3, 0.3],
              ],
              amp: a,
            });
          k.strike({
            t: 0.004,
            mat: 'skin',
            f: 122,
            d: 0.5,
            tc: 0.0085,
            pos: 0.25,
            bend: 0.2,
            bendT: 0.05,
            amp: 0.2,
            noise: 0.2,
          });
          void r;
        },
      },
    };

    // The packs (src/audio/sfx_recipes.js): a pack is a function given a small toolbox; it returns more recipes. One that
    // throws is left out, and the rest of the bank still plays.
    for (const pack of packs || []) {
      try {
        Object.assign(RECIPES, pack({ midiHz }));
      } catch (err) {
        if (G.console) G.console.warn('sfx pack: ' + (err && err.message));
      }
    }

    // Variant roots for pitched sounds, and the rng seed for each variant.
    const FORCE = [0.55, 0.8, 0.35, 0.95, 0.65, 0.45];
    const rootOf = (rec, i) => (rec.roots ? rec.roots[i % rec.roots.length] : null);

    // ---------- strip and measurement ----------
    // K-weighted loudness (BS.1770 pre-filter: +4 dB shelf above ~1.7 kHz and a 38 Hz highpass) of the loudest
    // 100 ms window, in dB re full scale. Short sounds are judged by their loudest moment, which is what the ear does.
    const KBUF = new Float32Array(RATE * MAX_SEC);
    function loudnessDb(pcm, len) {
      const n = Math.min(len || pcm.length, KBUF.length);
      for (let i = 0; i < n; i++) KBUF[i] = pcm[i];
      filt(KBUF, 0, n, 'hs', 1681, 0, 0.707, 0, 4);
      filt(KBUF, 0, n, 'hp', 38, 0, 0.5);
      const W = Math.min(n, Math.round(0.1 * RATE));
      let s = 0,
        best = 0;
      for (let i = 0; i < n; i++) {
        s += KBUF[i] * KBUF[i];
        if (i >= W) s -= KBUF[i - W] * KBUF[i - W];
        if (i >= W - 1 && s > best) best = s;
      }
      if (W > 0 && best === 0) best = s;
      return 10 * Math.log10(Math.max(1e-12, best / Math.max(1, W)));
    }

    // Seconds until a variant has sunk 30 dB below its loudest moment (a voice holds its place in the pool that long).
    function bodySec(x) {
      const W = 320,
        en = [];
      let pk = 0;
      for (let i = 0; i + W <= x.length; i += W) {
        let s = 0;
        for (let k = i; k < i + W; k++) s += x[k] * x[k];
        en.push(s);
        if (s > pk) pk = s;
      }
      let k = en.length - 1;
      while (k > 0 && en[k] < pk * 1e-3) k--;
      return Math.min(x.length / RATE, ((k + 1) * W) / RATE);
    }

    // The final strip, in two steps so a long sound can be sliced: the filters, then fades, trim and measurement.
    const stripHp = (rec) => Math.max(HP_MIN, rec.hp || HP_MIN);
    const stripLp = (rec) => Math.min(LP_MAX, rec.lp || LP_MAX);
    function stripFilters(out, hp, lp) {
      const n = out.length;
      filt4(out, 0, n, 'hp', hp);
      filt4(out, 0, n, 'lp', lp);
    }
    // Soft saturation: rounds the peaks and gives low bodies overtones, so they read on small speakers too.
    function saturate(out, drive) {
      let peak = 0;
      for (let i = 0; i < out.length; i++) {
        const a = Math.abs(out[i]);
        if (a > peak) peak = a;
      }
      if (!peak) return;
      const g = drive / peak,
        back = peak / Math.tanh(drive);
      for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * g) * back;
    }
    // Adds a decorrelated copy of the sound (three allpass diffusers) to its side channel. It fades in over 40 ms,
    // so the contact stays a point in the middle and only the tail spreads.
    function widen(out, side, width) {
      const n = out.length,
        A = SCR;
      for (let i = 0; i < n; i++) A[i] = out[i];
      for (const [ms, g] of [
        [5.3, 0.6],
        [8.9, -0.6],
        [13.7, 0.55],
      ]) {
        const D = Math.round((ms * RATE) / 1000);
        SCR2.fill(0, 0, D);
        for (let i = 0, w = 0; i < n; i++) {
          const z = SCR2[w],
            x = A[i] - g * z;
          A[i] = z + g * x;
          SCR2[w] = x;
          if (++w === D) w = 0;
        }
      }
      const n0 = 0.006 * RATE,
        n1 = 0.04 * RATE;
      for (let i = Math.round(n0); i < n; i++) side[i] += A[i] * width * Math.min(1, (i - n0) / n1);
    }
    // The small wooden room every tabletop sound happens in: four early reflections, dull and to the sides.
    function smallRoom(out, side, amount) {
      const n = out.length,
        c = 1 - Math.exp((-TAU * 1700) / RATE);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        lp += c * (out[i] - lp);
        SCR[i] = lp;
      }
      for (const [ms, g, pan] of [
        [6.7, 0.5, 0.8],
        [11.9, -0.42, -0.9],
        [18.1, 0.33, 0.5],
        [27.3, -0.24, -0.6],
      ]) {
        const D = Math.round((ms * RATE) / 1000),
          a = g * amount;
        for (let i = D; i < n; i++) {
          const y = SCR[i - D] * a;
          out[i] += y;
          side[i] += y * pan;
        }
      }
    }
    function strip(out, side, hp, lp) {
      const n = out.length;
      // Fade in over 3 ms (on top of each primitive's own >= 2 ms attack).
      const nf = Math.round(FADE_IN * RATE);
      for (let i = 0; i < nf && i < n; i++) {
        const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / nf);
        out[i] *= g;
        side[i] *= g;
      }
      // Trim the tail below -66 dB of the peak, with a fade that suits its length.
      let peak = 0;
      for (let i = 0; i < n; i++) {
        const a = Math.abs(out[i]);
        if (a > peak) peak = a;
      }
      const floor = peak * 0.0005;
      let end = n;
      while (end > nf && Math.abs(out[end - 1]) < floor) end--;
      end = Math.min(n, end + Math.round(0.005 * RATE));
      const nfo = Math.min(end >> 1, Math.round((end > RATE ? 0.12 : end > RATE * 0.3 ? 0.05 : 0.015) * RATE));
      for (let i = 0; i < nfo; i++) {
        const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / nfo);
        out[end - 1 - i] *= g;
        side[end - 1 - i] *= g;
      }
      return { pcm: end < n ? out.slice(0, end) : out, side: end < n ? side.slice(0, end) : side, peak, hp, lp };
    }

    // A render job for one variant. The recipe runs first and only records its primitives; the job then runs
    // them one at a time, so the baker can stop between any two (no single step takes more than a few ms).
    // job.result is { id, i, pcm, side, vel, norm, peak, loud, root, dur, maxTone, filters } once job.done.
    function makeJob(id, i) {
      const rec = RECIPES[id];
      const root = rootOf(rec, i);
      const out = new Float32Array(Math.round(Math.min(MAX_SEC, rec.dur) * RATE));
      const side = new Float32Array(out.length);
      const stats = { maxTone: 0, filters: [] };
      const R = new Rng(hashStr(id) ^ Math.imul(i + 1, 0x9e3779b1));
      const J = { out, side, n: out.length, rng: R, stats };
      // The recipe only records its steps here, as [primitive, options] pairs; runJob plays them.
      const ops = [];
      const kit = {};
      for (const name of PRIM_NAMES) {
        const fn = PRIMS[name][0],
          Opts = PRIMS[name][1];
        kit[name] = (o) => {
          ops.push([fn, new Opts(o)]);
        };
      }
      const force = FORCE[i % FORCE.length];
      rec.build(kit, recipeRng(R), { i, root, f0: root !== null ? midiHz(root) : 0, force, pos: R.next() });
      const job = { id, i, ops, k: 0, done: false, result: null };
      const hp = stripHp(rec),
        lp = stripLp(rec);
      if (rec.drive) ops.push([() => saturate(out, rec.drive), null]);
      if (rec.room) ops.push([() => smallRoom(out, side, rec.room), null]);
      ops.push([() => stripFilters(out, hp, lp), null]);
      if (rec.width) ops.push([() => widen(out, side, rec.width), null]);
      if (rec.width) ops.push([() => stripFilters(side, Math.max(hp, 160), lp), null]); // no width in the lows
      ops.push([
        () => {
          const s = strip(out, side, hp, lp);
          const pcm = s.pcm,
            sd = rec.width ? s.side : null;
          // Peak-normalise the stored samples to 0.9, then measure loudness; norm brings it to 0 dB loudness.
          const g = s.peak > 0 ? 0.9 / s.peak : 1;
          for (let j = 0; j < pcm.length; j++) pcm[j] *= g;
          if (sd) {
            // the side stays at least 9 dB under the mid: width, never phasiness
            let em = 0,
              es = 0;
            for (let j = 0; j < sd.length; j++) {
              em += pcm[j] * pcm[j];
              es += sd[j] * sd[j];
            }
            const gs = g * Math.min(1, Math.sqrt((0.126 * em) / (g * g * es || 1)));
            for (let j = 0; j < sd.length; j++) sd[j] *= gs;
          }
          const loud = loudnessDb(pcm);
          stats.filters.push(['hp', s.hp], ['lp', s.lp]);
          job.result = {
            id,
            i,
            pcm,
            side: sd,
            vel: force,
            root,
            loud,
            body: bodySec(pcm),
            norm: Math.pow(10, -loud / 20),
            peak: 0.9,
            dur: pcm.length / RATE,
            maxTone: stats.maxTone,
            filters: stats.filters,
          };
          job.done = true;
        },
        null,
      ]);
      job.J = J;
      return job;
    }
    // Runs a job's steps until the deadline (performance.now() ms); returns true when it has finished.
    function runJob(job, deadline) {
      while (!job.done) {
        const op = job.ops[job.k++];
        op[0](job.J, op[1]);
        if (now() >= deadline) break;
      }
      return job.done;
    }
    // Renders one variant at once.
    function render(id, i) {
      const job = makeJob(id, i);
      runJob(job, Infinity);
      return job.result;
    }

    // JIT warm-up for the main-thread bake: runs every branch of every primitive on 30 ms snippets first, in
    // small steps, so the long loops of the real sounds run optimised code from the start.
    function warmJob() {
      const out = new Float32Array(Math.round(0.06 * RATE));
      const side = new Float32Array(out.length);
      const J = { out, side, n: out.length, rng: new Rng(7), stats: { maxTone: 0, filters: [] } };
      const sweep = [
        ['lp', 3000, 900, 0.8],
        ['hp', 80, 0, 0.7],
        ['bp', 600.5, 1200, 2, 0.02],
      ];
      const T = (o) => [pTone, new ToneOpts(o)],
        Nz = (o) => [pNoise, new NoiseOpts(o)],
        M = (o) => [pModal, new ModalOpts(o)];
      const P = (o) => [pPluck, new PluckOpts(o)],
        G = (o) => [pGrains, new GrainOpts(o)];
      const K = (o) => [pStrike, new StrikeOpts(o)],
        D = (o) => [pDebris, new DebrisOpts(o)];
      const ops = [];
      for (let rep = 0; rep < 3; rep++) {
        ops.push(
          T({ f: 220, dur: 0.03, a: 0.003, d: 0.02, amp: 0.3 }),
          T({
            f: 220.5,
            f1: 180,
            glide: 0.01,
            dur: 0.03,
            a: 0.004,
            hold: 0.005,
            d: 0.02,
            partials: [
              [1, 1, 1],
              [2, 0.3, 0.6, 0.25],
              [3.01, 0.1],
            ],
            vib: { rate: 5, depth: 0.004 },
            am: { rate: 30, depth: 0.3 },
            filters: sweep,
          }),
          T({
            t: 0.01,
            f: 300,
            dur: 0.03,
            shape: 'swell',
            peak: 0.02,
            pow: 2,
            d: 0.02,
            partials: [
              [1, 1],
              [1.5, 0.5],
            ],
          }),
          T({
            f: 110.2,
            f1: 90,
            dur: 0.03,
            wave: 'saw',
            d: 0.03,
            vib: { rate: 6, depth: 0.01 },
            am: { rate: 22, depth: 0.4 },
            filters: sweep,
          }),
          T({ f: 110, dur: 0.03, wave: 'saw', shape: 'swell', peak: 0.02, d: 0.03, amp: 1 }),
          Nz({ dur: 0.03, a: 0.002, d: 0.02, filters: sweep }),
          Nz({ dur: 0.03, color: 'pink', shape: 'swell', peak: 0.02, d: 0.02, filters: [['lp', 1200]] }),
          Nz({
            t: 0.005,
            dur: 0.03,
            color: 'brown',
            a: 0.003,
            hold: 0.004,
            d: 0.02,
            amp: 2,
            gate: { rate: 80, min: 0.002, max: 0.005 },
          }),
          M({
            modes: [
              [400, 0.02, 1],
              [2600.5, 0.015, 0.3],
            ],
            a: 0.002,
            shift: 1.02,
            click: { amp: 0.3, lp: 2500, d: 0.006 },
          }),
          M({ t: 0.01, modes: [[300.5, 0.02, 1]], amp: 2 }),
          P({ f: 330, d: 0.03, dur: 0.03, bright: 0.6, pick: 0.2, filters: [['lp', 2000]] }),
          P({ t: 0.005, f: 196.7, d: 0.02, amp: 1 }),
          G({ spread: 0.03, n: 4, len: 0.004, f: 1500, q: 3, amp: 0.2, fall: 1.5 }),
          G({ spread: 0.03, n: 3, f: 900.5, fj: 0.1, even: true }),
          K({ mat: 'plank', f: 300, d: 0.03, noise: 0.2, tc: 0.003 }),
          K({ t: 0.004, mat: 'bronze', f: 620.5, d: 0.03, cents: 6, wide: 0.5, bend: 0.2, tc: 0.0025 }),
          D({ n: 5, spread: 0.03, f: 900, len: 0.006, wide: 0.7 }),
          Nz({ dur: 0.03, color: 'pink', d: 0.02, flut: { rate: 90, depth: 0.5 } }),
          [
            pVox,
            new VoxOpts({
              dur: 0.03,
              d: 0.03,
              f: 200,
              f1: 240,
              form: [
                [500, 700, 4, 1],
                [1200, 1000, 5, 0.4],
              ],
            }),
          ],
          [pBubbles, new BubbleOpts({ n: 4, spread: 0.02, d: 0.02 })],
          [pCreak, new CreakOpts({ dur: 0.03, d: 0.03, rate: 200 })],
          [
            () => {
              smallRoom(out, side, 0.3);
            },
            null,
          ],
          [
            () => {
              saturate(out, 1.4);
              widen(out, side, 0.3);
            },
            null,
          ],
          [
            () => {
              stripFilters(out, 60, 4000);
              stripFilters(out, 45.5, 5999.5);
            },
            null,
          ],
          [
            () => {
              strip(out, side, 60, 4000);
              loudnessDb(out);
              out.fill(0);
              side.fill(0);
            },
            null,
          ],
        );
      }
      const job = { id: null, i: 0, ops, k: 0, done: false, result: null, J };
      ops.push([
        () => {
          job.done = true;
        },
        null,
      ]);
      return job;
    }

    // ---------- baking ----------
    // In the browser the bank bakes in a Web Worker (this very module, stringified into a blob), so the main thread
    // never spends a millisecond on DSP. Where there is no Worker (Node tests, or if it fails to start), it bakes
    // on the main thread in idle-callback slices of a few ms instead.
    const data = {}; // id -> [entry per variant]
    let queue = null,
      qi = 0,
      cur = null,
      started = false,
      bakeMs = 0,
      doneAt = 0,
      maxSliceMs = 0,
      received = 0;
    let mode = 'idle'; // 'idle' (main-thread slices) or 'worker'
    let worker = null,
      ticking = false,
      coreAt = 0,
      startedAt = 0;
    const now = () => (G.performance && G.performance.now ? G.performance.now() : Date.now());
    function buildQueue() {
      const ids = Object.keys(RECIPES)
        .filter((id) => !RECIPES[id].lazy)
        .sort((a, b) => (RECIPES[a].pri || 0) - (RECIPES[b].pri || 0));
      const q = [];
      // First pass: one variant of everything (so every sound exists early), then the remaining variants.
      for (const id of ids) q.push([id, 0]);
      for (const id of ids) for (let i = 1; i < RECIPES[id].n; i++) q.push([id, i]);
      return q;
    }
    const wanted = new Set(); // lazy recipes somebody has asked for
    // Asks for sounds soon (an id or a list): the ones not baked yet go to the front of the queue.
    function want(ids) {
      const fresh = [];
      for (const id of typeof ids === 'string' ? [ids] : ids || []) {
        if (!RECIPES[id] || wanted.has(id) || (!RECIPES[id].lazy && doneAt)) continue;
        wanted.add(id);
        fresh.push(id);
      }
      if (!fresh.length) return;
      if (worker) worker.postMessage({ want: fresh });
      else {
        const more = [];
        for (const id of fresh) for (let i = 0; i < RECIPES[id].n; i++) if (!have(id, i)) more.push([id, i]);
        if (!queue) queue = buildQueue();
        queue.splice(qi, 0, ...more);
        if (started && mode === 'idle' && !ticking) startIdle();
      }
    }
    const have = (id, i) => !!(data[id] && data[id][i]);
    function store(e) {
      if (have(e.id, e.i)) return;
      (data[e.id] || (data[e.id] = []))[e.i] = e;
      received++;
    }
    // Renders queued work until budgetMs has passed (stopping between two steps). Returns true when the bank is ready.
    function bakeStep(budgetMs) {
      if (!queue) {
        queue = buildQueue();
        qi = 0;
        cur = warmJob();
      }
      const t0 = now(),
        deadline = t0 + budgetMs;
      while (now() < deadline) {
        if (!cur) {
          while (qi < queue.length && have(queue[qi][0], queue[qi][1])) qi++; // already baked (by the worker)
          if (qi >= queue.length) break;
          const q = queue[qi++];
          cur = makeJob(q[0], q[1]);
        }
        if (runJob(cur, deadline)) {
          if (cur.id) store(cur.result);
          cur = null;
        }
      }
      const spent = now() - t0;
      bakeMs += spent;
      maxSliceMs = Math.max(maxSliceMs, spent);
      const done = qi >= queue.length && !cur;
      if (done && !doneAt) doneAt = now();
      return done;
    }
    function startIdle() {
      mode = 'idle';
      ticking = true;
      const ric = G.requestIdleCallback;
      const tick = (dl) => {
        const room = dl && dl.timeRemaining ? Math.min(6, Math.max(2, dl.timeRemaining() - 1)) : 4;
        if (!bakeStep(room)) schedule();
        else ticking = false;
      };
      const schedule = () => (typeof ric === 'function' ? ric(tick, { timeout: 150 }) : setTimeout(tick, 16));
      schedule();
    }
    function startWorker() {
      if (typeof G.Worker !== 'function' || typeof G.Blob !== 'function' || !G.URL || !G.URL.createObjectURL)
        return false;
      let w = null,
        url = '';
      try {
        const src =
          "'use strict';\nself.STYLE = { audio: " +
          JSON.stringify(AUD) +
          ' };\n(' +
          bankModule.toString() +
          ')(self, true, [' +
          (packs || []).map((p) => '(' + p.toString() + ')').join(',') +
          ']);\n';
        url = G.URL.createObjectURL(new G.Blob([src], { type: 'text/javascript' }));
        w = new G.Worker(url);
      } catch (err) {
        return false;
      }
      mode = 'worker';
      worker = w;
      const fail = (ev) => {
        if (ev && ev.preventDefault) ev.preventDefault();
        try {
          w.terminate();
        } catch (err) {
          /* already gone */
        }
        if (worker !== w) return;
        worker = null;
        queue = buildQueue();
        qi = 0; // carry on where the worker stopped (what is baked is skipped)
        for (const id of wanted) for (let i = 0; i < RECIPES[id].n; i++) queue.push([id, i]);
        startIdle();
      };
      w.onerror = fail;
      w.onmessageerror = fail;
      w.onmessage = (ev) => {
        const m = ev.data || {};
        if (m.t === 'v') {
          m.e.filters = null;
          store(m.e);
        } else if (m.t === 'core')
          coreAt = now(); // everything a first wave needs is ready
        else if (m.t === 'done') {
          // the worker stays, asleep, for the lazy sounds
          bakeMs = m.ms;
          doneAt = now();
          qi = (queue || (queue = buildQueue())).length;
          maxSliceMs = 0;
          try {
            G.URL.revokeObjectURL(url);
          } catch (err) {
            /* ignore */
          }
        }
      };
      return true;
    }
    // Starts the background bake (worker first, idle slices as the fallback).
    function start() {
      if (started) return;
      started = true;
      startedAt = now();
      if (!startWorker()) startIdle();
    }
    // Worker side: bakes in queue order and posts each variant as it finishes (16-bit samples, transferred: half the
    // memory, and 96 dB is far more than a sound at -24 dB needs). Between two variants it lets messages in, so a
    // wanted sound jumps the queue. Once the sounds of a first wave are done it rests as long as it works, to leave
    // the cores to the world being built.
    function workerMain(self) {
      const q = buildQueue(),
        core = q.filter((x) => (RECIPES[x[0]].pri || 0) <= 2).length;
      const hot = [],
        sent = {};
      let k = 0,
        ms = 0,
        told = false,
        awake = false;
      const i16 = (x) => {
        const y = new Int16Array(x.length);
        for (let i = 0; i < x.length; i++) y[i] = Math.max(-32767, Math.min(32767, Math.round(x[i] * 32767)));
        return y;
      };
      const one = () => {
        const job = hot.length ? hot.shift() : k < q.length ? q[k++] : null;
        if (!job) {
          awake = false;
          if (!told) {
            told = true;
            self.postMessage({ t: 'done', ms });
          }
          return;
        }
        let took = 0;
        const key = job[0] + ' ' + job[1];
        if (!sent[key]) {
          sent[key] = 1;
          const t0 = now(),
            e = render(job[0], job[1]),
            pcm = i16(e.pcm),
            side = e.side ? i16(e.side) : null;
          took = now() - t0;
          ms += took;
          const msg = {
            id: e.id,
            i: e.i,
            pcm,
            side,
            vel: e.vel,
            root: e.root,
            loud: e.loud,
            norm: e.norm,
            peak: e.peak,
            dur: e.dur,
            body: e.body,
            maxTone: e.maxTone,
          };
          self.postMessage({ t: 'v', e: msg }, side ? [pcm.buffer, side.buffer] : [pcm.buffer]);
        }
        if (k === core && !hot.length) self.postMessage({ t: 'core' });
        self.setTimeout(one, k > core && !hot.length ? Math.min(30, took) : 0);
      };
      self.onmessage = (ev) => {
        for (const id of (ev.data && ev.data.want) || [])
          if (RECIPES[id]) for (let i = 0; i < RECIPES[id].n; i++) hot.push([id, i]);
        if (!awake) {
          awake = true;
          one();
        }
      };
      awake = true;
      one();
    }

    // AudioBuffers are made per AudioContext on first use (the realtime context, or an OfflineAudioContext in tests).
    const bufCache = typeof WeakMap === 'function' ? new WeakMap() : null;
    function buffer(ctx, entry) {
      let m = bufCache && bufCache.get(ctx);
      if (!m) {
        m = new Map();
        if (bufCache) bufCache.set(ctx, m);
      }
      let b = m.get(entry);
      if (!b) {
        const wide = (x) => {
          if (!(x instanceof Int16Array)) return x;
          const y = new Float32Array(x.length);
          for (let i = 0; i < x.length; i++) y[i] = x[i] / 32767;
          return y;
        };
        const M = wide(entry.pcm),
          S = entry.side && wide(entry.side),
          put = (d, ch) => {
            if (b.copyToChannel) b.copyToChannel(d, ch);
            else b.getChannelData(ch).set(d);
          };
        b = ctx.createBuffer(S ? 2 : 1, M.length, RATE);
        if (S) {
          // left = mid + side, right = mid - side
          const L = new Float32Array(M.length),
            Rt = new Float32Array(M.length);
          for (let i = 0; i < M.length; i++) {
            L[i] = M[i] + S[i];
            Rt[i] = M[i] - S[i];
          }
          put(L, 0);
          put(Rt, 1);
        } else put(M, 0);
        b.sfxId = entry.id;
        m.set(entry, b);
      }
      return b;
    }

    // ---------- analysis (tests and the ?audiotest page) ----------
    function fft(re, im) {
      const n = re.length;
      for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
          let t = re[i];
          re[i] = re[j];
          re[j] = t;
          t = im[i];
          im[i] = im[j];
          im[j] = t;
        }
      }
      for (let len = 2; len <= n; len <<= 1) {
        const ang = -TAU / len,
          wr = Math.cos(ang),
          wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
          let cr = 1,
            ci = 0;
          for (let k = 0; k < len / 2; k++) {
            const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci,
              ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
            re[i + k + len / 2] = re[i + k] - ar;
            im[i + k + len / 2] = im[i + k] - ai;
            re[i + k] += ar;
            im[i + k] += ai;
            const t = cr * wr - ci * wi;
            ci = cr * wi + ci * wr;
            cr = t;
          }
        }
      }
    }
    // Average power spectrum (4096-point Hann frames, hop 2048). Returns { centroid, above6k, above8k, below45, attackMs, peak }.
    function analyze(pcm, rate = RATE) {
      const N = 4096,
        half = N / 2,
        pow = new Float64Array(half);
      const re = new Float64Array(N),
        im = new Float64Array(N);
      let frames = 0;
      for (let s = 0; s + N <= Math.max(N, pcm.length); s += half) {
        for (let i = 0; i < N; i++) {
          const x = pcm[s + i] || 0;
          re[i] = x * (0.5 - 0.5 * Math.cos((TAU * i) / N));
          im[i] = 0;
        }
        fft(re, im);
        for (let k = 0; k < half; k++) pow[k] += re[k] * re[k] + im[k] * im[k];
        frames++;
      }
      let tot = 0,
        wsum = 0,
        a6 = 0,
        a8 = 0,
        b45 = 0;
      for (let k = 1; k < half; k++) {
        const f = (k * rate) / N;
        tot += pow[k];
        wsum += pow[k] * f;
        if (f > 6000) a6 += pow[k];
        if (f > 8000) a8 += pow[k];
        if (f < 40) b45 += pow[k];
      }
      const db = (x) => 10 * Math.log10(Math.max(1e-15, x / Math.max(1e-15, tot)));
      // Attack: time for the 1 ms peak envelope to first reach 90% of its maximum.
      const W = Math.max(1, Math.round(rate / 1000));
      let pk = 0;
      const env = [];
      for (let s = 0; s < pcm.length; s += W) {
        let m = 0;
        for (let i = s; i < s + W && i < pcm.length; i++) m = Math.max(m, Math.abs(pcm[i]));
        env.push(m);
        pk = Math.max(pk, m);
      }
      let att = 0;
      for (let i = 0; i < env.length; i++)
        if (env[i] >= 0.9 * pk) {
          att = (((i + 1) * W) / rate) * 1000;
          break;
        }
      return {
        centroid: tot ? wsum / tot : 0,
        above6k: db(a6),
        above8k: db(a8),
        below45: db(b45),
        attackMs: att,
        peak: pk,
        frames,
      };
    }
    // Fundamental estimate by autocorrelation between lo and hi Hz (pitched-sound tests).
    function pitchOf(pcm, lo, hi, rate = RATE) {
      const s0 = Math.round(0.02 * rate),
        n = Math.min(pcm.length - s0, Math.round(0.08 * rate));
      let best = 0,
        bestLag = 0;
      const l0 = Math.floor(rate / hi),
        l1 = Math.ceil(rate / lo);
      const corr = (lag) => {
        let c = 0;
        for (let i = 0; i < n - lag; i++) c += pcm[s0 + i] * pcm[s0 + i + lag];
        return c;
      };
      for (let lag = l0; lag <= l1; lag++) {
        const c = corr(lag);
        if (c > best) {
          best = c;
          bestLag = lag;
        }
      }
      if (!bestLag) return 0;
      const a = corr(bestLag - 1),
        b = best,
        c = corr(bestLag + 1);
      const off = (a - c) / (2 * (a - 2 * b + c) || 1);
      return rate / (bestLag + off);
    }

    G.SfxBank = {
      RATE,
      RECIPES,
      data,
      midiHz,
      render,
      makeJob,
      runJob,
      bakeStep,
      warmJob,
      start,
      want,
      // Renders everything now (tests, and the ?audiotest page).
      bakeAll() {
        for (const id of Object.keys(RECIPES))
          for (let i = 0; i < RECIPES[id].n; i++) if (!have(id, i)) store(render(id, i));
        while (!bakeStep(1e9));
        return this;
      },
      // The baked variants of a sound (may be partial while the bake runs).
      variants(id) {
        return data[id] || null;
      },
      ready(id) {
        const d = data[id];
        return !!(d && d.length);
      },
      has(id) {
        return !!RECIPES[id];
      },
      buffer,
      progress() {
        const q = queue || buildQueue();
        return {
          done: received,
          total: q.length,
          ms: Math.round(bakeMs),
          maxSliceMs: Math.round(maxSliceMs * 10) / 10,
          ready: !!doneAt,
          mode,
          coreMs: coreAt ? Math.round(coreAt - startedAt) : 0,
          allMs: doneAt ? Math.round(doneAt - startedAt) : 0,
        };
      },
      analyze,
      pitchOf,
      loudnessDb,
    };

    if (inWorker) {
      workerMain(G);
      return;
    }
    // In the browser, bake in the background from load, so the sounds are ready by the time the player clicks.
    if (typeof G.requestIdleCallback === 'function' || typeof G.requestAnimationFrame === 'function') start();
  }
  bankModule(globalThis, false, globalThis.SfxRecipePacks || []);
})();
