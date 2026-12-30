// Music: a warm, acoustic and adaptive soundtrack. The composing is done in music_score.js; this file plays it.
//
// Nothing is downloaded. The instruments are synthesized in plain JS into small buffers, a few ms at a time, and
// only the ones the current song needs:
//   plucked    nylon guitar, lute, upright bass, muted string: Karplus-Strong with an ideal pluck shape, a pluck
//              position and two slightly detuned polarisations, through body resonances
//   struck     felt piano, kalimba, warm mallets (modal); brushes made of bristle grains, frame drum, clay pots
//   sung       flute, reed, squeezebox and viol: additive, with breath or bow noise, a baked onset, a late and slow
//              vibrato that also moves the tone colour, and a seamless loop, so a note lasts as long as it is held
//   held       bowed strings, harmonium and soft choir (PADsynth: each partial is a narrow band, so one looped note
//              already sounds like a small section)
//
// A song is played by stems: base (pad, bass), drift (the calm figure and the answering motifs), rhythm (plucked
// groove, brushes, clay), melody, counter (a second line), tension (muted ostinato, low strings), drums (frame drum)
// and shadow (the Hollow King's motif, when the keep is in danger). More pressure means more voices, not more level.
// The director (src/audio/music_director.js) sets a phase, an intensity, danger and hush; stem changes land on the
// next bar line and fade over 2 bars. A season change passes through a one-bar pivot chord that both keys share.
// A boss brings a song of its own, on the same tonic, with three phases. Stingers play in key on the next beat,
// never more than 250 ms away.
//
// Scenes: Music.setScene('title' | 'chart' | 'story' | 'game' | 'codex' | 'finale'). Music.motif(name) plays a cast
// member's calling card (wren bram isolde cinder tamsin moss lumen king lantern).
//
// Everything runs on the shared AudioContext (Sfx.ensure, or AudioMix when it is present) with a look-ahead
// scheduler on the audio clock, so game speed and frame rate never touch the timing.
// Classic script, after music_score.js. Globals: Music (the player), MusicCore (pure helpers, for tests and the
// director), MusicDSP (synthesis helpers, shared with ambience.js).
'use strict';

(function () {
  const G = globalThis,
    Score = G.MusicScore;
  const {
    KEYS,
    TITLE_KEY,
    VOICE,
    SEASONS,
    CALM,
    GROOVE,
    HOT,
    COOL,
    rng,
    mod12,
    runAll,
    keyPcs,
    degMidi,
    triadPcs,
    near,
    snapDeg,
    chordAt,
    voiceLead,
    songFor,
    pivotChord,
    sceneKeys,
    bossKey,
    parseTune,
    motifCells,
    TUNES,
    MOTIFS,
  } = Score;
  const TAU = Math.PI * 2;
  const SR = 24000; // bake rate: every instrument is lowpassed well under 6 kHz
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const perfNow = () => (G.performance && G.performance.now ? G.performance.now() : Date.now());

  // ---------- DSP helpers (offline, pure JS) ----------

  // RBJ biquad applied in place. type: lowpass, highpass or bandpass (0 dB peak).
  function biquad(x, type, f, q, sr = SR) {
    const w = (TAU * Math.min(f, sr * 0.45)) / sr,
      cs = Math.cos(w),
      al = Math.sin(w) / (2 * q);
    let b0, b1, b2;
    if (type === 'lowpass') {
      b0 = (1 - cs) / 2;
      b1 = 1 - cs;
      b2 = b0;
    } else if (type === 'highpass') {
      b0 = (1 + cs) / 2;
      b1 = -(1 + cs);
      b2 = b0;
    } else {
      b0 = al;
      b1 = 0;
      b2 = -al;
    }
    const a0 = 1 + al,
      a1 = (-2 * cs) / a0,
      a2 = (1 - al) / a0;
    b0 /= a0;
    b1 /= a0;
    b2 /= a0;
    let z1 = 0,
      z2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i],
        y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      x[i] = y;
    }
    return x;
  }

  // Per-sample multiplier of an exponential decay with time constant tau (s): e *= decay(tau) each sample.
  function decay(tau, sr = SR) {
    return Math.exp(-1 / (tau * sr));
  }

  function fadeIn(x, sec, sr = SR) {
    const m = Math.min(x.length, Math.max(1, Math.round(sec * sr)));
    for (let i = 0; i < m; i++) {
      const s = Math.sin((0.5 * Math.PI * i) / m);
      x[i] *= s * s;
    }
    return x;
  }
  function fadeOut(x, sec, sr = SR) {
    const m = Math.min(x.length, Math.max(1, Math.round(sec * sr))),
      n = x.length;
    for (let i = 0; i < m; i++) {
      const s = Math.sin((0.5 * Math.PI * i) / m);
      x[n - 1 - i] *= s * s;
    }
    return x;
  }
  function peakOf(x) {
    let p = 0;
    for (let i = 0; i < x.length; i++) {
      const a = Math.abs(x[i]);
      if (a > p) p = a;
    }
    return p;
  }
  // Scales x so its RMS over the first `win` seconds is `target`, never letting the peak pass `ceil`.
  function normalize(x, target = 0.2, win = 0.3, ceil = 0.95, sr = SR) {
    const m = Math.min(x.length, Math.max(1, Math.round(win * sr)));
    let s = 0;
    for (let i = 0; i < m; i++) s += x[i] * x[i];
    let g = target / (Math.sqrt(s / m) || 1);
    const pk = peakOf(x) * g;
    if (pk > ceil) g *= ceil / pk;
    for (let i = 0; i < x.length; i++) x[i] *= g;
    return x;
  }

  // Karplus-Strong string: an integer delay, a tuning allpass and a one-pole lowpass in the loop (lower loopA is
  // a darker, softer string). The excitation is an ideal pluck, the two-level bridge force of a string pulled at
  // `pick` (0..0.5) of its length, rounded by the fingertip (exciteA) with a little noise for the skin.
  // Returns { data, root } where root is the exact pitch of the loop, so playback can be tuned to the cent.
  // o: f0, dur (s), t60 (s, of the fundamental), loopA, exciteA, pick, noise (0..1), seed.
  function ksString(o) {
    const sr = SR,
      n = Math.ceil(o.dur * sr),
      a = o.loopA,
      b = 1 - a,
      w0 = (TAU * o.f0) / sr;
    const tauLp = (w) => Math.atan2(b * Math.sin(w), 1 - b * Math.cos(w)) / w; // phase delay of the loop lowpass
    const rest = sr / o.f0 - 0.5 - tauLp(w0),
      N = Math.max(2, Math.floor(rest - 0.2)),
      c = (1 - (rest - N)) / (1 + (rest - N));
    const tauAp = (w) => 1 - (2 / w) * Math.atan2(c * Math.sin(w), 1 + c * Math.cos(w));
    let w = w0;
    for (let k = 0; k < 8; k++) w = TAU / (N + 0.5 + tauLp(w) + tauAp(w)); // one turn of phase around the loop
    const root = (w * sr) / TAU;
    const mag = Math.cos(w / 2) * (a / Math.sqrt(1 - 2 * b * Math.cos(w) + b * b));
    const rho = Math.min(0.99995, Math.pow(10, -3 / (o.t60 * root)) / mag);
    const R = rng(o.seed || 1),
      nz = o.noise === undefined ? 0.12 : o.noise;
    const ex = new Float32Array(N),
      pk = Math.max(1, Math.round(o.pick * N));
    for (let i = 0; i < N; i++) ex[i] = (i < pk ? 1 - pk / N : -pk / N) * (1 - nz) + nz * (R() * 2 - 1);
    for (let pass = 0, lp = 0; pass < 2; pass++)
      for (let i = 0; i < N; i++) {
        lp += o.exciteA * (ex[i] - lp);
        if (pass) ex[i] = lp;
      }
    let mean = 0;
    for (let i = 0; i < N; i++) mean += ex[i];
    mean /= N;
    for (let i = 0; i < N; i++) ex[i] -= mean;
    const y = new Float32Array(n);
    let s = 0,
      s1 = 0,
      ap = 0;
    for (let i = 0; i < n; i++) {
      const d1 = i >= N ? y[i - N] : 0,
        d2 = i > N ? y[i - N - 1] : 0;
      s += a * (0.5 * (d1 + d2) - s);
      ap = c * s + s1 - c * ap;
      s1 = s;
      y[i] = (i < N ? ex[i] : 0) + rho * ap;
    }
    return { data: y, root };
  }
  // The string in its two polarisations: one couples to the bridge and fades first, the other, a hair sharp,
  // rings on. Their slow beat is the bloom of a real string.
  function* twoStrings(o, cents = 1.3, share = 0.42, longer = 1.9) {
    const v = ksString(o);
    yield;
    const h = ksString(
      Object.assign({}, o, {
        f0: v.root * Math.pow(2, cents / 1200),
        t60: o.t60 * longer,
        loopA: o.loopA * 0.92,
        seed: (o.seed || 1) + 5,
      }),
    );
    yield;
    const x = v.data,
      y = h.data;
    for (let i = 0; i < x.length; i++) x[i] = (1 - share) * x[i] + share * y[i];
    return { data: x, root: v.root };
  }
  // Pitch by normalized autocorrelation around an expected frequency (used by the tests to check tuning).
  function measurePitch(x, sr, approx, from = 0.08) {
    const P = sr / approx,
      lo = Math.max(2, Math.floor(P * 0.85)),
      hi = Math.ceil(P * 1.15);
    const start = Math.floor(from * sr),
      W = Math.min(Math.floor(0.3 * sr), x.length - start - hi - 2);
    if (W < 2 * hi) return approx;
    const r = new Float64Array(hi + 2);
    let e0 = 0;
    for (let i = start; i < start + W; i++) e0 += x[i] * x[i];
    for (let L = lo - 1; L <= hi + 1; L++) {
      let s = 0,
        e1 = 0;
      for (let i = start; i < start + W; i++) {
        s += x[i] * x[i + L];
        e1 += x[i + L] * x[i + L];
      }
      r[L] = s / Math.sqrt(e0 * e1 || 1);
    }
    let best = lo;
    for (let L = lo; L <= hi; L++) if (r[L] > r[best]) best = L;
    const A = r[best - 1],
      B = r[best],
      C = r[best + 1],
      den = A - 2 * B + C;
    return sr / (best + (den ? (0.5 * (A - C)) / den : 0));
  }

  // A light Schroeder room (4 combs, 2 allpasses) mixed into x in place: a cheap baked tail for distant calls.
  function schroeder(x, mix = 0.3, size = 1, sr = SR) {
    const combs = [1116, 1188, 1277, 1356].map((d) => Math.round((d * size * sr) / 44100));
    const aps = [556, 441].map((d) => Math.round((d * sr) / 44100));
    const out = new Float32Array(x.length);
    for (const d of combs) {
      const buf = new Float32Array(d);
      let k = 0,
        f = 0;
      for (let i = 0; i < x.length; i++) {
        const y = buf[k];
        f = y * 0.6 + f * 0.4; // damped feedback
        buf[k] = x[i] + f * 0.82;
        out[i] += y * 0.25;
        if (++k >= d) k = 0;
      }
    }
    for (const d of aps) {
      const buf = new Float32Array(d);
      let k = 0;
      for (let i = 0; i < out.length; i++) {
        const b = buf[k],
          v = out[i];
        buf[k] = v + b * 0.5;
        out[i] = b - v * 0.5;
        if (++k >= d) k = 0;
      }
    }
    for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 - mix * 0.5) + out[i] * mix;
    return x;
  }

  // Fills x with pink noise (Paul Kellet's filter) times gain; state in locals, so it runs fast.
  function pinkFill(x, R, gain = 1) {
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    const k = 0.11 * gain;
    for (let i = 0; i < x.length; i++) {
      const w = R() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      x[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * k;
      b6 = w * 0.115926;
    }
    return x;
  }
  // Pink noise generator (Paul Kellet's filter), one sample per call.
  function pinkGen(R) {
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    return function () {
      const w = R() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
      return v * 0.11;
    };
  }

  // Makes a loop seamless: the last `fade` seconds are crossfaded into the start, and the result is that much shorter.
  function seamless(x, fade, sr = SR) {
    const m = Math.min(Math.floor(x.length / 3), Math.round(fade * sr)),
      n = x.length - m;
    const y = x.slice(0, n);
    for (let i = 0; i < m; i++) {
      const a = i / m;
      y[i] = x[i] * Math.sqrt(a) + x[n + i] * Math.sqrt(1 - a);
    }
    return y;
  }

  // One shared bake queue for music and ambience: at most `budget` ms of work per animation frame (plus the stage
  // that was running), so the bake never stacks two slices into one frame.
  const bakeQ = [];
  let bakeBusy = false;
  function slicer(jobs, budget, done) {
    bakeQ.push({ jobs, i: 0, budget, done });
    if (bakeBusy) return;
    bakeBusy = true;
    const raf =
      typeof G.requestAnimationFrame === 'function' && G.document && G.document.visibilityState !== 'hidden'
        ? (f) => G.requestAnimationFrame(f)
        : (f) => setTimeout(f, 0);
    let before = 0;
    const step = () => {
      const t0 = perfNow(),
        more = before ? clamp((t0 - before) * 0.12, 0, 14) : 0; // on a slow page a slice may be a little longer
      before = t0;
      while (bakeQ.length) {
        const q = bakeQ[0];
        if (perfNow() - t0 >= Math.max(q.budget, more)) break;
        if (q.it) {
          if (q.it.next().done) q.it = null;
          continue;
        }
        if (q.i < q.jobs.length) {
          const r = q.jobs[q.i++]();
          q.it = r && typeof r.next === 'function' ? r : null;
          continue;
        }
        bakeQ.shift();
        if (q.done) q.done();
      }
      if (bakeQ.length) raf(step);
      else bakeBusy = false;
    };
    raf(step);
  }

  // An AudioBuffer for a baked mono or stereo sample, made once per context.
  const bufCache = new WeakMap();
  function bufferFor(c, s) {
    let m = bufCache.get(s);
    if (!m) {
      m = new WeakMap();
      bufCache.set(s, m);
    }
    let b = m.get(c);
    if (!b) {
      const chans = s.data2 ? [s.data, s.data2] : [s.data];
      b = c.createBuffer(chans.length, s.data.length, s.sr || SR);
      chans.forEach((d, ch) => {
        if (b.copyToChannel) b.copyToChannel(d, ch);
        else b.getChannelData(ch).set(d);
      });
      m.set(c, b);
    }
    return b;
  }

  // ---------- instruments (baked) ----------
  // The makers are generators: they yield between stages, so a long bake can stop in the middle of a note.

  // Turns a sample upside down. Plucks start with a push; if every string pushed the same way at once, the peaks
  // of a tutti would stack, so the low strings pull while the guitar pushes.
  function flip(x) {
    for (let i = 0; i < x.length; i++) x[i] = -x[i];
    return x;
  }

  // A body: parallel resonances ([Hz, Q, level]) added to the string.
  function* bodyOf(x, modes, dry = 1) {
    const sum = new Float32Array(x.length);
    for (const [f, q, g] of modes) {
      const m = biquad(x.slice(), 'bandpass', f, q);
      mixInto(sum, m, 1, g);
      yield;
    }
    return mixInto(x, sum, dry, 1);
  }
  function mixInto(x, y, a, b) {
    for (let i = 0; i < x.length; i++) x[i] = a * x[i] + b * y[i];
    return x;
  }

  // Nylon guitar: the flesh of the finger, a cedar body (air near 100 Hz, plate modes above), rolled off above 4 kHz.
  function* guitarNote(midi, layer, seed) {
    const f0 = hz(midi),
      up = clamp((f0 - 110) / 600, 0, 1); // short strings go round the loop more often: let them keep their highs
    const s = yield* twoStrings({
      f0,
      dur: 2.8,
      t60: 2.7 * Math.pow(110 / f0, 0.32),
      loopA: (layer ? 0.78 : 0.68) + 0.18 * up,
      exciteA: (layer ? 0.5 : 0.34) + 0.2 * up,
      pick: layer ? 0.17 : 0.23,
      noise: 0.1,
      seed,
    });
    const x = s.data,
      R = rng(seed + 3);
    for (let i = 0, lp = 0, e = 0.16; i < 0.06 * SR; i++) {
      lp += 0.08 * (R() * 2 - 1 - lp);
      x[i] += e * lp;
      e *= 0.9965;
    } // the finger leaves the string
    yield* bodyOf(
      x,
      [
        [101, 5, 0.55],
        [198, 7, 0.45],
        [276, 9, 0.28],
        [404, 8, 0.24],
        [560, 7, 0.12],
      ],
      0.85,
    );
    biquad(x, 'lowpass', layer ? 5000 : 4000, 0.6);
    biquad(x, 'highpass', 60, 0.7);
    fadeIn(x, 0.011);
    fadeOut(x, 0.25);
    normalize(x, 0.16, 0.3, 0.58); // the short top strings are all attack: hold their peak down
    return { data: x, root: s.root };
  }

  // Adds a sine that decays with time constant tau, by recurrence (no Math.sin per sample).
  function ringing(x, f, amp, tau, ph) {
    const w = (TAU * f) / SR,
      c2 = 2 * Math.cos(w),
      k = decay(tau);
    let s1 = Math.sin(ph),
      s2 = Math.sin(ph - w),
      e = amp;
    for (let i = 0; i < x.length && e > 2e-5; i++) {
      x[i] += e * s1;
      const s0 = c2 * s1 - s2;
      s2 = s1;
      s1 = s0;
      e *= k;
    }
  }

  // Felt piano: stretched partials struck by a soft hammer an eighth of the way along, two strings to a note, a
  // fast and a slow decay, and the felt's thump under the attack.
  function* feltNote(midi, seed) {
    const f0 = hz(midi),
      n = Math.ceil(3 * SR),
      x = new Float32Array(n),
      R = rng(seed),
      B = 0.00035 * Math.pow(2, (midi - 60) / 14);
    const T = 2.1 * Math.pow(220 / f0, 0.45),
      root = f0;
    for (let h = 1; h <= 9; h++) {
      const f = f0 * h * Math.sqrt((1 + B * h * h) / (1 + B));
      if (f > 3000) break;
      const amp =
        Math.exp(-(0.62 + 0.75 * clamp((f0 - 300) / 450, 0, 1)) * (h - 1)) *
        (0.25 + Math.abs(Math.sin((Math.PI * h) / 8))) *
        (0.9 + 0.2 * R());
      for (const [cents, share, k] of [
        [-0.35, 0.72, 0.42],
        [0.55, 0.28, 1.5],
      ])
        ringing(x, f * Math.pow(2, cents / 1200), amp * share, (T * k) / (1 + 0.35 * (h - 1)), R() * 0.94);
      yield;
    }
    for (let i = 0, lp = 0, l2 = 0, e = 0.9, k = decay(0.022); i < 0.15 * SR; i++) {
      lp += 0.06 * (R() * 2 - 1 - lp);
      l2 += 0.06 * (lp - l2);
      x[i] += e * l2;
      e *= k;
    }
    biquad(x, 'lowpass', 3400, 0.6);
    biquad(x, 'highpass', 60, 0.7);
    fadeIn(x, 0.009);
    fadeOut(x, 0.4);
    normalize(x, 0.17);
    return { data: x, root };
  }

  // Kalimba: a modal tine (fundamental, a faint octave and twelfth, and the short beam mode near 5.9x) on a small
  // wooden box, plucked by the thumb's flesh.
  function* kalimbaNote(midi, seed) {
    const f0 = hz(midi),
      n = Math.ceil(2.6 * SR),
      x = new Float32Array(n),
      R = rng(seed);
    const T = 1.5 * Math.pow(523 / f0, 0.5);
    const parts = [
      [1, 0.8, T],
      [1.0008, 0.2, T * 1.7],
      [2.01, 0.04, T * 0.2],
      [3.02, 0.01, T * 0.12],
      [5.93, f0 < 340 ? 0.08 : 0.04, 0.035],
    ];
    for (const [ratio, amp, dec] of parts) {
      const f = f0 * ratio;
      if (f > 3400) continue;
      ringing(x, f, amp, dec, R() * 0.3);
      yield;
    }
    const m = Math.round(0.05 * SR),
      box = new Float32Array(m);
    for (let i = 0, lp = 0; i < m; i++) {
      lp += 0.12 * (R() * 2 - 1 - lp);
      box[i] = lp * Math.exp(-i / (0.009 * SR));
    }
    biquad(box, 'bandpass', 310, 2.2);
    for (let i = 0; i < m; i++) x[i] += 1.1 * box[i];
    biquad(x, 'lowpass', 3000, 0.7);
    fadeIn(x, 0.006);
    fadeOut(x, 0.3);
    normalize(x, 0.18);
    return { data: x, root: f0 };
  }

  // Upright bass: a dark plucked string in two polarisations with a sine body at the root and the finger's thump.
  function* bassNote(midi, seed) {
    const f0 = hz(midi);
    const s = yield* twoStrings(
      { f0, dur: 2.4, t60: 1.7 * Math.pow(55 / f0, 0.2), loopA: 0.34, exciteA: 0.13, pick: 0.3, noise: 0.06, seed },
      1.1,
      0.4,
      1.6,
    );
    const x = normalize(s.data, 0.13),
      r = s.root,
      R = rng(seed + 7),
      w = (TAU * r) / SR;
    yield* bodyOf(
      x,
      [
        [92, 3, 0.35],
        [168, 4, 0.3],
        [240, 5, 0.16],
      ],
      0.9,
    );
    const kA = decay(0.009),
      kS = decay(0.75),
      kN = decay(0.016);
    let ph = 0,
      lp = 0,
      att = 1,
      eS = 0.11,
      eN = 0.4;
    for (let i = 0; i < x.length; i++) {
      ph += w;
      lp += 0.045 * (R() * 2 - 1 - lp);
      x[i] += (1 - att) * eS * Math.sin(ph) + eN * lp;
      att *= kA;
      eS *= kS;
      eN *= kN;
    }
    biquad(x, 'highpass', 46, 0.7);
    biquad(x, 'lowpass', 1500, 0.7);
    fadeIn(x, 0.011);
    fadeOut(x, 0.3);
    normalize(flip(x), 0.2);
    return { data: x, root: r };
  }

  // Palm-muted string for the tension ostinato: short, dark, round.
  function* muteNote(midi, seed) {
    const f0 = hz(midi);
    const s = ksString({ f0, dur: 0.7, t60: 0.3, loopA: 0.42, exciteA: 0.2, pick: 0.14, noise: 0.15, seed });
    const x = yield* bodyOf(
      s.data,
      [
        [104, 4, 0.4],
        [205, 5, 0.4],
      ],
      0.9,
    );
    biquad(x, 'lowpass', 1700, 0.7);
    biquad(x, 'highpass', 55, 0.7);
    fadeIn(x, 0.007);
    fadeOut(x, 0.15);
    normalize(flip(x), 0.2, 0.15);
    return { data: x, root: s.root };
  }

  // Brushes are bundles of wire: every sound is a cloud of tiny bristle grains whose density follows a curve.
  function bristles(n, density, R) {
    // density(t): grains per second
    const x = new Float32Array(n);
    for (let t = 0; t < n / SR;) {
      const d = density(t);
      if (d < 1) {
        t += 0.004;
        continue;
      }
      t += -Math.log(1 - 0.999 * R()) / d;
      const at = Math.floor(t * SR),
        len = 8 + Math.floor(R() * 26),
        a = 0.25 + 0.75 * R() * R();
      for (let i = 0; i < len && at + i < n; i++) {
        const u = Math.sin((Math.PI * i) / len);
        x[at + i] += a * u * u * (R() * 2 - 1);
      }
    }
    return x;
  }
  function brushTap(seed) {
    const n = Math.ceil(0.3 * SR),
      R = rng(seed),
      k = 0.8 + 0.4 * R();
    const x = bristles(n, (t) => 9000 * Math.exp(-t / (0.02 * k)) + 1500 * Math.exp(-t / 0.07), R);
    biquad(x, 'bandpass', 1500 + 300 * R(), 0.55);
    for (let i = 0, w = (TAU * 182) / SR, e = 0.1, kd = decay(0.045); i < n; i++) {
      x[i] += e * Math.sin(w * i);
      e *= kd;
    } // the drum head under them
    biquad(x, 'lowpass', 2600, 0.7);
    biquad(x, 'highpass', 110, 0.7);
    fadeIn(x, 0.004);
    fadeOut(x, 0.08);
    return normalize(x, 0.3, 0.06, 0.8);
  }
  // A sweep: the circle a brush draws on the head. `lift` peaks late, to lead into a bar line.
  function brushSwish(seed, lift) {
    const len = lift ? 1.1 : 0.75,
      n = Math.ceil(len * SR),
      R = rng(seed),
      pk = lift ? 0.86 : 0.16 + 0.06 * R();
    const env = (t) => {
      const u = t / len;
      return u < pk
        ? Math.pow(Math.sin((0.5 * Math.PI * u) / pk), 2)
        : Math.pow(Math.cos((0.5 * Math.PI * (u - pk)) / (1 - pk)), 2);
    };
    const x = bristles(n, (t) => 7500 * env(t), R);
    biquad(x, 'bandpass', 1150 + 300 * R(), 0.45);
    biquad(x, 'lowpass', 2500, 0.7);
    biquad(x, 'highpass', 300, 0.7);
    fadeIn(x, 0.02);
    fadeOut(x, 0.1);
    return normalize(x, 0.22, len, 0.6);
  }

  // Frame drum under the fingers: the first modes of a round membrane, a small pitch drop, a little skin. >= 55 Hz.
  function frameDrum(f0, seed) {
    const n = Math.ceil(0.8 * SR),
      x = new Float32Array(n),
      R = rng(seed);
    for (const [ratio, amp, tau] of [
      [1, 1, 0.2],
      [1.59, 0.4, 0.11],
      [2.14, 0.2, 0.07],
      [2.65, 0.1, 0.05],
    ]) {
      const k = decay(tau),
        kP = decay(0.03),
        w0 = (TAU * f0 * ratio * (0.995 + 0.01 * R())) / SR;
      let ph = 0,
        bend = 0.18,
        e = amp;
      for (let i = 0; i < n; i++) {
        ph += w0 * (1 + bend);
        bend *= kP;
        x[i] += e * Math.sin(ph);
        e *= k;
      }
    }
    for (let i = 0, lp = 0, e = 0.5, k = decay(0.018); i < 0.12 * SR; i++) {
      lp += 0.12 * (R() * 2 - 1 - lp);
      x[i] += e * lp;
      e *= k;
    }
    biquad(x, 'highpass', 48, 0.7);
    biquad(x, 'lowpass', 1600, 0.7);
    fadeIn(x, 0.006);
    fadeOut(x, 0.2);
    return normalize(x, 0.32, 0.15, 0.85);
  }

  // In-place radix-2 inverse FFT (unscaled).
  const twiddle = new Map();
  function* ifft(re, im) {
    const n = re.length;
    let tw = twiddle.get(n);
    if (!tw) {
      tw = { c: new Float32Array(n / 2), s: new Float32Array(n / 2) };
      for (let i = 0; i < n / 2; i++) {
        tw.c[i] = Math.cos((TAU * i) / n);
        tw.s[i] = Math.sin((TAU * i) / n);
      }
      twiddle.set(n, tw);
    }
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        const a = re[i];
        re[i] = re[j];
        re[j] = a;
        const b = im[i];
        im[i] = im[j];
        im[j] = b;
      }
    }
    for (let len = 2, k = 0; len <= n; len <<= 1) {
      butterflies(re, im, tw, len);
      if (++k % 4 === 0) yield;
    }
  }
  function butterflies(re, im, tw, len) {
    const n = re.length,
      half = len >> 1,
      st = n / len,
      C = tw.c,
      S = tw.s;
    for (let i = 0; i < n; i += len) {
      for (let k = 0, t = 0; k < half; k++, t += st) {
        const a = i + k,
          q = a + half,
          cr = C[t],
          ci = S[t],
          xr = re[q] * cr - im[q] * ci,
          xi = re[q] * ci + im[q] * cr;
        re[q] = re[a] - xr;
        im[q] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  // PADsynth: every partial is a bell of random-phase bins some cents wide, so one inverse FFT gives a seamless
  // stereo loop that sounds like several players. o: amp(n, f), cents, breath (noise floor around the tone), seed.
  const PAD_SR = 12000,
    PAD_N = 32768;
  function* padLoop(midi, o) {
    const n = PAD_N,
      re = new Float32Array(n),
      im = new Float32Array(n),
      R = rng(o.seed),
      df = PAD_SR / n,
      f0 = hz(midi);
    const put = (k, a) => {
      const p1 = R() * TAU,
        p2 = p1 + (R() - 0.5) * 2.6,
        lr = a * Math.cos(p1),
        li = a * Math.sin(p1),
        rr = a * Math.cos(p2),
        ri = a * Math.sin(p2);
      re[k] += lr - ri;
      im[k] += li + rr;
      re[n - k] += lr + ri;
      im[n - k] += rr - li; // left in the real part, right in the imaginary
    };
    for (let h = 1; f0 * h < 3200; h++) {
      const f = f0 * h,
        a = o.amp(h, f);
      if (a < 1e-4) continue;
      const sg = Math.max(0.55, ((Math.pow(2, o.cents / 1200) - 1) * f) / df),
        c = f / df,
        r = Math.ceil(sg * 2.6);
      let e = 0;
      for (let k = Math.ceil(c - r); k <= c + r; k++) e += Math.exp((-2 * (k - c) * (k - c)) / (sg * sg));
      for (let k = Math.max(1, Math.ceil(c - r)); k <= c + r; k++)
        put(k, a * Math.sqrt(Math.exp((-2 * (k - c) * (k - c)) / (sg * sg)) / e));
    }
    if (o.breath)
      for (let k = Math.floor(180 / df); k < 1900 / df; k++) {
        const u = (k * df - f0 * 1.5) / 600;
        put(k, o.breath * 0.02 * Math.exp(-u * u));
      }
    yield;
    yield* ifft(re, im);
    let s = 0;
    for (let i = 0; i < n; i++) s += re[i] * re[i] + im[i] * im[i];
    const g = 0.2 / Math.sqrt(s / (2 * n));
    for (let i = 0; i < n; i++) {
      re[i] *= g;
      im[i] *= g;
    }
    return { data: re, data2: im, sr: PAD_SR, root: f0, loop: true };
  }
  const bump = (f, c, w) => Math.exp(-Math.pow((f - c) / w, 2));
  const bowNote = (midi, seed) =>
    padLoop(midi, {
      seed,
      cents: 13,
      amp: (h, f) =>
        Math.pow(h, -1.15) *
        (0.55 + 0.6 * bump(f, 270, 120) + 0.5 * bump(f, 480, 160) + 0.35 * bump(f, 1000, 300)) *
        Math.exp(-f / 1700),
    });

  // Harmonium: two reeds a hair apart, steady and close.
  const harmNote = (midi, seed) =>
    padLoop(midi, {
      seed,
      cents: 5,
      amp: (h, f) =>
        Math.pow(h, -1.05) * (0.5 + 0.5 * bump(f, 420, 220) + 0.25 * bump(f, 900, 260)) * Math.exp(-f / 1300),
    });
  // A small choir on a closed "oo" that opens a little: two low formants and only a trace of the third.
  const choirNote = (midi, seed) =>
    padLoop(midi, {
      seed,
      cents: 21,
      breath: 0.6,
      amp: (h, f) =>
        Math.pow(h, -0.75) *
        (0.3 * Math.exp(-f / 500) + bump(f, 370, 140) + 0.42 * bump(f, 780, 170) + 0.05 * bump(f, 2400, 260)),
    });

  // Voices that sing: an onset, then a loop of SING_L seconds. Everything in the loop turns a whole number of times
  // (the pitch is rounded to fit, and playback is tuned to the exact root), so it repeats without a seam.
  // o: amp(h, f), att (s), vib (cents), rate (vibrato turns to a loop), late (s before the vibrato), am (loudness that
  // moves with it), tint (how far each partial moves), scoop (cents under the note at the start), beat (turns a loop
  // of a second reed), noise, band ([Hz per f0, Q]), chiff.
  const SING_SR = 16000,
    SING_ON = 0.6,
    SING_L = 2.4;
  function* singNote(midi, o, seed) {
    const sr = SING_SR,
      on = Math.round(SING_ON * sr),
      nL = Math.round(SING_L * sr),
      n = on + nL,
      R = rng(seed);
    const f0 = Math.round(hz(midi) * SING_L) / SING_L,
      x = new Float32Array(n),
      H = Math.min(18, Math.floor(3800 / f0));
    const A = [],
      M = [],
      W = (TAU * o.rate) / SING_L;
    for (let h = 1; h <= H; h++) {
      A.push(o.amp(h, f0 * h));
      M.push((h === 1 ? 0.3 : 1) * o.tint * (R() * 2 - 1));
    }
    const reeds = o.beat
      ? [
          [0, 0.62],
          [o.beat, 0.38],
        ]
      : [[0, 1]];
    for (const [turns, share] of reeds) {
      const w0 = TAU * (f0 + turns / SING_L),
        dev = (Math.pow(2, o.vib / 1200) - 1) * TAU * f0,
        ph0 = R() * TAU,
        sc = (Math.pow(2, -(o.scoop || 0) / 1200) - 1) * TAU * f0;
      for (let i = 0; i < n; i++) {
        if (i % 2500 === 2499) yield;
        const t = i / sr,
          u = clamp((t - o.late) / (SING_ON - o.late), 0, 1),
          v = u * u * (3 - 2 * u),
          sv = Math.sin(W * t);
        const p = ph0 + w0 * t - v * (dev / W) * Math.cos(W * t) - sc * 0.05 * Math.exp(-t / 0.05),
          c2 = 2 * Math.cos(p);
        let s2 = 0,
          s1 = Math.sin(p),
          y = 0;
        for (let h = 0; h < H; h++) {
          // sin(h p) by recurrence
          const a = o.att * (1 + 0.09 * h),
            e = t < a ? Math.sin((0.5 * Math.PI * t) / a) : 1;
          y += A[h] * e * e * (1 + v * M[h] * sv) * s1;
          const s0 = c2 * s1 - s2;
          s2 = s1;
          s1 = s0;
        }
        x[i] += share * y * (1 + v * o.am * sv);
      }
      yield;
    }
    let k = 0;
    for (let i = on; i < n; i++) k += x[i] * x[i];
    k = 0.17 / Math.sqrt(k / nL || 1);
    yield;
    for (let i = 0; i < n; i++) x[i] *= k;
    if (o.noise) {
      // breath or bow hair: noise around the tone, with a little more of it as the note starts
      const b = pinkFill(new Float32Array(n), R, 1);
      biquad(b, 'bandpass', Math.min(2600, f0 * o.band[0]), o.band[1], sr);
      yield;
      yield;
      const m = Math.round(0.3 * sr);
      for (let i = 0; i < m; i++) {
        const a = i / m;
        b[n - m + i] = b[n - m + i] * Math.sqrt(1 - a) + b[on - m + i] * Math.sqrt(a);
      }
      let e = 0;
      for (let i = 0; i < n; i++) e += b[i] * b[i];
      yield;
      const g = (0.17 * o.noise) / Math.sqrt(e / n || 1);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        x[i] += g * b[i] * Math.min(1, t / 0.03) * (1 + (o.chiff || 0) * Math.exp(-t / 0.05));
      }
    }
    fadeIn(x, 0.012, sr);
    return { data: x, sr, root: f0, sung: true, from: SING_ON, to: SING_ON + SING_L };
  }
  // Tone colours. The flute is a wooden one, the reed a low clarinet, the squeezebox a concertina with soft reeds, the
  // viol a small one bowed near the fingerboard.
  const fluteNote = (m, s) =>
    singNote(
      m,
      {
        amp: (h, f) => [0, 1, 0.34, 0.16, 0.05, 0.025, 0.01][h] * (h > 1 ? clamp(1.5 - f / 2400, 0.1, 1) : 1) || 0,
        att: 0.085,
        vib: 8,
        rate: 11,
        late: 0.28,
        am: 0.09,
        tint: 0.3,
        scoop: 9,
        noise: 0.13,
        band: [1.6, 1.1],
        chiff: 1.4,
      },
      s,
    );
  const reedNote = (m, s) =>
    singNote(
      m,
      {
        amp: (h, f) =>
          ([0, 1, 0.07, 0.52, 0.06, 0.3, 0.06, 0.15, 0.04, 0.08, 0.03, 0.05][h] || 0) * Math.exp(-f / 1900),
        att: 0.07,
        vib: 3,
        rate: 10,
        late: 0.35,
        am: 0.06,
        tint: 0.16,
        scoop: 6,
        noise: 0.045,
        band: [2, 0.8],
        chiff: 1,
      },
      s,
    );
  const squeezeNote = (m, s) =>
    singNote(
      m,
      {
        amp: (h, f) =>
          Math.pow(h, -1) * (0.45 + 0.6 * bump(f, 520, 260) + 0.4 * bump(f, 1250, 420)) * Math.exp(-f / 1700),
        att: 0.06,
        vib: 1.5,
        rate: 2,
        late: 0.2,
        am: 0.06,
        tint: 0.08,
        beat: 3,
        noise: 0.03,
        band: [2.5, 0.7],
      },
      s,
    );
  const violNote = (m, s) =>
    singNote(
      m,
      {
        amp: (h, f) =>
          Math.pow(h, -0.95) *
          (0.4 + 0.7 * bump(f, 290, 110) + 0.55 * bump(f, 470, 150) + 0.4 * bump(f, 1050, 300)) *
          Math.exp(-f / 1700),
        att: 0.13,
        vib: 10,
        rate: 11,
        late: 0.25,
        am: 0.07,
        tint: 0.34,
        scoop: 14,
        noise: 0.05,
        band: [3.2, 0.8],
        chiff: 0.8,
      },
      s,
    );

  // Warm mallets: a rosewood bar (its second mode tuned two octaves up) under a yarn head, over a tube.
  function* malletNote(midi, seed) {
    const f0 = hz(midi),
      n = Math.ceil(1.9 * SR),
      x = new Float32Array(n),
      R = rng(seed),
      T = 0.62 * Math.pow(262 / f0, 0.6);
    for (const [ratio, amp, dec] of [
      [1, 0.85, T],
      [1.0015, 0.15, T * 1.7],
      [3.98, 0.13, 0.06],
      [9.3, 0.02, 0.018],
    ]) {
      if (f0 * ratio < 3200) ringing(x, f0 * ratio, amp, dec, R() * 0.4);
      yield;
    }
    for (let i = 0, lp = 0, e = 0.55, k = decay(0.012); i < 0.08 * SR; i++) {
      lp += 0.09 * (R() * 2 - 1 - lp);
      x[i] += e * lp;
      e *= k;
    }
    biquad(x, 'lowpass', 2600, 0.6);
    biquad(x, 'highpass', 70, 0.7);
    fadeIn(x, 0.006);
    fadeOut(x, 0.3);
    normalize(x, 0.18, 0.25, 0.8);
    return { data: x, root: f0 };
  }
  // Lute: double courses, the second string a few cents and a few ms behind the first, on a small round back.
  function* luteNote(midi, seed) {
    const f0 = hz(midi),
      up = clamp((f0 - 110) / 600, 0, 1),
      base = {
        f0,
        dur: 2.3,
        t60: 2 * Math.pow(147 / f0, 0.32),
        loopA: 0.76 + 0.16 * up,
        exciteA: 0.5 + 0.12 * up,
        pick: 0.13,
        noise: 0.1,
        seed,
      };
    const a = yield* twoStrings(base),
      b = ksString(Object.assign({}, base, { f0: f0 * Math.pow(2, 4.5 / 1200), seed: seed + 9 })),
      x = a.data,
      lag = Math.round(0.007 * SR);
    yield;
    for (let i = x.length - 1; i >= lag; i--) x[i] = 0.64 * x[i] + 0.36 * b.data[i - lag];
    yield* bodyOf(
      x,
      [
        [142, 5, 0.5],
        [262, 7, 0.4],
        [420, 8, 0.3],
        [690, 7, 0.16],
      ],
      0.85,
    );
    biquad(x, 'lowpass', 3900, 0.6);
    biquad(x, 'highpass', 75, 0.7);
    fadeIn(x, 0.009);
    fadeOut(x, 0.25);
    normalize(x, 0.16, 0.3, 0.6);
    return { data: x, root: a.root };
  }
  // Clay pots under the palm: the air in the pot swells up in pitch, a fingertip taps the side. Nothing under 70 Hz.
  function clayPot(f0, seed, low) {
    const n = Math.ceil((low ? 0.6 : 0.35) * SR),
      x = new Float32Array(n),
      R = rng(seed);
    const k = decay(low ? 0.13 : 0.06),
      k2 = decay(0.03);
    for (let i = 0, ph = 0, p2 = 0, e = 1, e2 = 0.3; i < n; i++) {
      const t = i / SR;
      ph += (TAU * f0 * (low ? 0.86 + 0.22 * (1 - Math.exp(-t / 0.07)) : 1.03 - 0.03 * Math.min(1, t / 0.05))) / SR;
      p2 += (TAU * f0 * 2.76) / SR;
      x[i] = e * Math.sin(ph) + e2 * Math.sin(p2);
      e *= k;
      e2 *= k2;
    }
    for (let i = 0, lp = 0, e = 0.4, kd = decay(0.008); i < 0.05 * SR; i++) {
      lp += 0.2 * (R() * 2 - 1 - lp);
      x[i] += e * lp;
      e *= kd;
    }
    biquad(x, 'highpass', 60, 0.7);
    biquad(x, 'lowpass', 1500, 0.7);
    fadeIn(x, 0.007);
    fadeOut(x, 0.12);
    return normalize(x, 0.3, 0.12, 0.8);
  }

  // ---------- the sample bank ----------
  // Multi-sampled instruments (a root every 5-6 semitones, so no note is shifted more than 3 semitones) and
  // round-robin hits. A song names the ones it needs; they are baked in time slices, once.
  const every = (lo, hi, st) => {
    const out = [];
    for (let m = lo; m <= hi; m += st) out.push(m);
    return out;
  };
  const BANK_DEFS = {
    bow: { roots: every(38, 73, 5), make: (m, l, s) => bowNote(m, s) },
    harm: { roots: every(55, 70, 5), make: (m, l, s) => harmNote(m, s) },
    choir: { roots: every(55, 73, 6), make: (m, l, s) => choirNote(m, s) },
    bass: { roots: every(33, 53, 5), make: (m, l, s) => bassNote(m, s) },
    felt: { roots: every(43, 79, 6), make: (m, l, s) => feltNote(m, s) },
    kalimba: { roots: every(54, 84, 6), make: (m, l, s) => kalimbaNote(m, s) },
    mallet: { roots: every(46, 76, 6), make: (m, l, s) => malletNote(m, s) },
    guitar: { roots: every(40, 75, 5), layers: 2, make: (m, l, s) => guitarNote(m, l, s) },
    lute: { roots: every(44, 79, 5), make: (m, l, s) => luteNote(m, s) },
    flute: { roots: every(62, 82, 5), make: (m, l, s) => fluteNote(m, s) },
    reed: { roots: every(50, 75, 5), make: (m, l, s) => reedNote(m, s) },
    squeeze: { roots: every(55, 80, 5), make: (m, l, s) => squeezeNote(m, s) },
    viol: { roots: every(46, 76, 5), make: (m, l, s) => violNote(m, s) },
    tap: { variants: 4, make: (i, s) => ({ data: brushTap(s) }) },
    swish: { variants: 3, make: (i, s) => ({ data: brushSwish(s) }) },
    lift: { variants: 2, make: (i, s) => ({ data: brushSwish(s, true) }) },
    mute: { roots: every(43, 58, 5), make: (m, l, s) => muteNote(m, s) },
    drumLo: { variants: 3, make: (i, s) => ({ data: frameDrum(82 + 2 * i, s) }) },
    drumHi: { variants: 3, make: (i, s) => ({ data: frameDrum(124 + 4 * i, s) }) },
    clayLo: { variants: 3, make: (i, s) => ({ data: clayPot(88 + 3 * i, s, true) }) },
    clayHi: { variants: 3, make: (i, s) => ({ data: clayPot(196 + 11 * i, s, false) }) },
  };
  // How loud each bank plays at the same velocity, so that one player can take over from another.
  const TRIM = {
    harm: 0.9,
    choir: 1.1,
    mallet: 0.9,
    lute: 1.06,
    kalimba: 0.72,
    flute: 0.5,
    reed: 0.56,
    squeeze: 0.48,
    viol: 0.6,
  };
  function* stages(v) {
    return v && typeof v.next === 'function' ? yield* v : v;
  }
  const Bank = {
    sets: {},
    state: {}, // state per bank: 1 queued, 2 baked
    has(names) {
      return names.every((n) => this.state[n] === 2);
    },
    jobsOf(name) {
      const d = BANK_DEFS[name],
        di = Object.keys(BANK_DEFS).indexOf(name),
        set = (this.sets[name] = []),
        jobs = [];
      if (d.roots) {
        for (let l = 0; l < (d.layers || 1); l++) {
          d.roots.forEach((m, k) =>
            jobs.push(function* () {
              const r = yield* stages(d.make(m, l, 1000 + di * 97 + k * 13 + l * 7));
              set.push(Object.assign(r, { midi: m, layer: l, dur: r.data.length / (r.sr || SR) }));
            }),
          );
        }
      } else
        for (let i = 0; i < d.variants; i++)
          jobs.push(() => {
            const r = d.make(i, 2000 + di * 31 + i * 17);
            set.push({ data: r.data, dur: r.data.length / SR });
          });
      jobs.push(() => {
        this.state[name] = 2;
      });
      return jobs;
    },
    // Bakes what is missing of these banks. sync: now (the audio test and Node tests); otherwise 5 ms slices.
    need(names, sync) {
      const jobs = [];
      for (const n of names)
        if (BANK_DEFS[n] && (!this.state[n] || (sync && this.state[n] === 1))) {
          this.state[n] = 1;
          jobs.push(...this.jobsOf(n));
        }
      if (!jobs.length) return;
      if (sync) for (const j of jobs) runAll(j());
      else slicer(jobs, 5);
    },
    // Everything a song needs, its scores included.
    prepare(song, sync) {
      this.need(song.banks, sync);
      if (sync || song.asked) return;
      song.asked = true;
      slicer(
        Array.from({ length: song.nvar }, (_, v) => () => song.make(v)),
        5,
      );
    },
    start(sync) {
      this.need(Object.keys(BANK_DEFS), sync);
    },
    get done() {
      return Object.keys(BANK_DEFS).every((n) => !this.state[n] || this.state[n] === 2);
    },
    // The sample nearest to midi (and the bright layer for strong notes, when there is one).
    pick(name, midi, vel) {
      const set = this.sets[name];
      if (!set || !set.length) return null;
      const layer = vel > 0.6 ? 1 : 0;
      let best = null,
        bd = 1e9;
      for (const s of set) {
        const d = Math.abs(s.midi - midi) + (s.layer === layer ? 0 : 0.5);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      return best;
    },
    // A round-robin variant with no immediate repeat.
    variant(name, R) {
      const set = this.sets[name];
      if (!set || !set.length) return null;
      let i = Math.floor(R() * set.length);
      if (set.length > 1 && i === set.lastI) i = (i + 1) % set.length;
      set.lastI = i;
      return set[i];
    },
  };

  // ---------- stingers (pure scores) ----------
  // Each returns { ev: [{ b (beats), dt (s), role, midi | hit, vel, len (beats) }], len, main, bank }.
  // Roles: sK the island's bright voice (bank: kalimba, lute, mallet...), sF felt piano, sG guitar, sV low viol, sB bass,
  // sPad pad, sDrone low strings, sBrush / sDrum hits.
  // A chord rolled by the thumb: the strings follow each other a little slower and a little louder toward the top.
  function strum(chordPcs, rootPc, b, vel, len, gap = 0.024, top = 69) {
    const notes = [near(rootPc, 40)];
    for (let m = notes[0] + 1; notes.length < 5 && m <= top + 1; m++)
      if (chordPcs.includes(m % 12) && m - notes[notes.length - 1] >= 3) notes.push(m);
    let dt = 0;
    return notes.map((midi, i) => {
      const e = { b, dt, role: 'sG', midi, vel: vel * (0.82 + 0.18 * (i / notes.length)), len };
      dt += gap * (0.8 + 0.18 * i);
      return e;
    });
  }
  function lowRoot(pc) {
    return near(pc, 33);
  }
  function stingerScore(kind, key) {
    const reg = Object.assign({}, key, { tonic: key.tonic > 65 ? key.tonic - 12 : key.tonic }); // the felt's and guitar's register
    const deg = (d) => degMidi(key, d),
      low = (d) => degMidi(reg, d),
      ev = [];
    const T = key.tonic % 12,
      tri = (d) => triadPcs(key, d),
      nine = (d) => tri(d).concat(mod12(degMidi(key, d + 1)));
    const voice = VOICE[key.sting && key.sting !== 'f' ? key.sting : 'k'],
      top = Math.min(80, voice.hi);
    const kreg = (m) => {
      while (m > top) m -= 12;
      while (m < top - 20) m += 12;
      return m;
    }; // (a NaN falls straight through)
    const vreg = (m) => {
      while (m > 64) m -= 12;
      while (m < 46) m += 12;
      return m;
    };
    const phrase = (role, notes, b0, vel, reg2 = kreg) => {
      const o = reg2(deg(notes[Math.floor(notes.length / 2)][0])) - deg(notes[Math.floor(notes.length / 2)][0]);
      notes.forEach(([d, b, len], i) =>
        ev.push({ b: b0 + b, dt: 0.004 * i, role, midi: deg(d) + o, vel: vel + 0.03 * Math.min(i, 3), len }),
      );
    };
    const pent = key.mode === 'minor' || key.mode === 'dorian' ? [0, 2, 3, 4, 6] : [0, 1, 2, 4, 5];
    if (kind === 'waveStart') {
      // the lantern motif's rise: so, do re mi
      phrase(
        'sK',
        [
          [-3, 0, 1],
          [0, 0.5, 1],
          [1, 1, 1],
          [2, 1.5, 2.5],
        ],
        0,
        0.44,
      );
      [
        [-3, 0],
        [0, 0.5],
        [2, 1.5],
      ].forEach(([d, b]) => ev.push({ b, dt: 0.01, role: 'sG', midi: low(d), vel: 0.38, len: 2 }));
      ev.push({ b: 1.5, dt: 0.006, role: 'sB', midi: lowRoot(T), vel: 0.55, len: 3 });
      ev.push({ b: 0.5, role: 'sPad', chord: tri(0), vel: 0.45, len: 3, att: 0.5 });
      ev.push({ b: 0, role: 'sBrush', hit: 'swish', vel: 0.42 }, { b: 1.5, role: 'sBrush', hit: 'tap', vel: 0.28 });
      return { ev, len: 4, main: 2, bank: voice.bank };
    }
    if (kind === 'boonOffer') {
      // the lantern glows: la leans on so, twice, the second time from further away
      ev.push({ b: 0, role: 'sPad', chord: nine(0), vel: 0.42, len: 5, att: 0.8 });
      ev.push({ b: 0, role: 'sB', midi: lowRoot(T), vel: 0.4, len: 4 });
      const six = key.mode === 'minor' ? 6 : 5; // in minor the sigh falls from the seventh: the flat sixth would ache
      phrase(
        'sK',
        [
          [2, 0, 1],
          [six, 0.5, 1.5],
          [4, 1.5, 3],
        ],
        0,
        0.36,
      );
      phrase(
        'sF',
        [
          [2, 0, 1],
          [six, 0.5, 1.5],
          [4, 1.5, 3],
        ],
        3,
        0.28,
        (m) => m - 12 * Math.round((m - 62) / 12),
      );
      return { ev, len: 6, main: 3, bank: voice.bank };
    }
    if (kind === 'boon') {
      // the whole motif, quick and light, and home
      phrase(
        'sK',
        [
          [-3, 0, 1],
          [0, 0.375, 1],
          [1, 0.75, 1],
          [2, 1.125, 1],
          [key.mode === 'minor' ? 6 : 5, 1.5, 1],
          [4, 2.25, 3],
        ],
        0,
        0.38,
      );
      ev.push(...strum(tri(0), T, 0, 0.4, 3, 0.03));
      ev.push(
        { b: 0, role: 'sB', midi: lowRoot(T), vel: 0.46, len: 3 },
        { b: 0, role: 'sPad', chord: nine(0), vel: 0.45, len: 3.5, att: 0.4 },
      );
      return { ev, len: 5, main: 2.5, bank: voice.bank };
    }
    if (kind === 'bossPhase') {
      // the King's falling half, low: mi re do so
      phrase(
        'sV',
        [
          [2, 0, 0.8],
          [1, 0.75, 0.6],
          [0, 1.25, 0.4],
          [-3, 1.5, 2.6],
        ],
        0,
        0.56,
        vreg,
      );
      ev.push({ b: 0, role: 'sB', midi: lowRoot(T), vel: 0.55, len: 3 });
      [0, 0.75, 1.5].forEach((b, i) =>
        ev.push({ b, role: 'sDrum', hit: i === 1 ? 'drumHi' : 'drumLo', vel: 0.34 + 0.08 * i }),
      );
      return { ev, len: 4, main: 2, bank: voice.bank };
    }
    if (kind.startsWith('motif:') && MOTIFS[kind.slice(6)]) {
      // a cast member's calling card, over a held home chord
      const M = MOTIFS[kind.slice(6)],
        V = VOICE[M.inst],
        K = M.mode ? Object.assign({}, key, { mode: M.mode }) : key,
        cells = motifCells(kind.slice(6));
      const o = Score.fitOctave(
          cells.map((n) => degMidi(K, n.d)),
          V,
        ),
        end = (cells[cells.length - 1].s + cells[cells.length - 1].len) / 4;
      cells.forEach((n) =>
        ev.push({
          b: n.s / 4,
          role: M.inst === 'v' ? 'sV' : 'sM',
          midi: degMidi(K, n.d) + o,
          vel: 0.5 + 0.02 * n.d,
          len: (n.len / 4) * 1.05,
        }),
      );
      ev.push({ b: 0, role: 'sPad', chord: triadPcs(K, 0), vel: 0.34, len: end + 1, att: 0.6 });
      return { ev, len: end + 1.5, main: end, bank: V.bank, mbank: V.bank };
    }
    if (kind === 'waveClear' || kind === 'flawless') {
      const X = { major: 4, dorian: 3, lydian: 1, minor: 6, mixo: 6 }[key.mode] ?? 4,
        xb = mod12(degMidi(key, X));
      ev.push(...strum(tri(X), xb, 0, 0.44, 1));
      ev.push({ b: 0, role: 'sB', midi: lowRoot(xb), vel: 0.48, len: 1 });
      ev.push(...strum(tri(0), T, 1, 0.52, 3.6, 0.03));
      ev.push({ b: 1, role: 'sB', midi: lowRoot(T), vel: 0.56, len: 3.4 });
      ev.push(
        { b: 0, role: 'sPad', chord: tri(X), vel: 0.4, len: 1, att: 0.2 },
        { b: 1, role: 'sPad', chord: nine(0), vel: 0.5, len: 3.5, att: 0.2 },
      );
      ev.push(
        { b: 1, dt: 0.05, role: 'sF', midi: low(4), vel: 0.5, len: 3 },
        { b: 1.5, role: 'sK', midi: kreg(deg(4)), vel: 0.4, len: 2 },
        { b: 2, role: 'sK', midi: kreg(deg(7)), vel: 0.44, len: 2.5 },
      );
      if (kind === 'flawless') {
        // a light run up the pentatonic
        [2, 4, 5, 6, 7, 9]
          .map((i) => pent[i % 5] + 7 * Math.floor(i / 5))
          .forEach((d, i) =>
            ev.push({
              b: 2.5 + i * 0.25,
              dt: i * 0.004,
              role: 'sK',
              midi: kreg(deg(d - 2 > 7 ? d - 7 : d)),
              vel: 0.28 + 0.12 * Math.sin((Math.PI * (i + 1)) / 7),
              len: 1.5,
            }),
          );
      }
      return { ev, len: kind === 'flawless' ? 6 : 5, main: 2, bank: voice.bank };
    }
    if (kind === 'bossSpawn') {
      // low strings open like a door; fingers roll softly on the frame drum
      const L = lowRoot(T),
        sixth = L + ((degMidi(key, 5) - degMidi(key, 0) + 12) % 12),
        D = near(T, 43);
      ev.push({ b: 0, role: 'sDrone', chord: [D, D + 7], vel: 0.7, len: 4.5, att: 2, sweep: [260, 850] });
      ev.push(
        { b: 0, role: 'sB', midi: L, vel: 0.6, len: 2 },
        { b: 2, role: 'sB', midi: sixth, vel: 0.52, len: 1.5 },
        { b: 3.5, role: 'sB', midi: L, vel: 0.56, len: 2 },
      );
      for (let i = 0; i < 8; i++)
        ev.push({
          b: i * 0.25,
          dt: (i % 2) * 0.008,
          role: 'sDrum',
          hit: i % 2 ? 'drumHi' : 'drumLo',
          vel: 0.14 + i * 0.045,
        });
      ev.push({ b: 2, role: 'sDrum', hit: 'drumLo', vel: 0.6 });
      phrase(
        'sV',
        [
          [4, 0.5, 1],
          [5, 1.5, 1],
          [2, 2.5, 0.5],
          [1, 3, 0.5],
          [0, 3.5, 0.25],
          [-3, 3.75, 2.5],
        ],
        0,
        0.5,
        vreg,
      ); // the King's motif: every boss is his
      return { ev, len: 6, main: 3.5, bank: voice.bank };
    }
    if (kind === 'bossDeath') {
      // a warm major bloom, even in a minor key
      const maj = [T, (T + 4) % 12, (T + 7) % 12],
        up = near(T, 60);
      ev.push(...strum(maj, T, 0, 0.54, 4.5, 0.036, 72));
      const dn = up + 7 > top ? 12 : 0; // the lantern motif, in full light
      [
        [-5, 0.5],
        [0, 1],
        [2, 1.5],
        [4, 2],
        [9, 2.5],
        [7, 3.25],
      ].forEach(([s, b], i) =>
        ev.push({
          b,
          dt: i * 0.006,
          role: 'sK',
          midi: up + s - dn,
          vel: 0.44 + (i < 4 ? 0.02 * i : 0),
          len: i > 3 ? 2.6 : 1.4,
        }),
      );
      [0, 7].forEach((s) => ev.push({ b: 0, dt: 0.03, role: 'sF', midi: near(T, 48) + s, vel: 0.5, len: 5 }));
      ev.push({ b: 0, role: 'sPad', chord: maj.concat((T + 2) % 12), vel: 0.62, len: 4.5, att: 0.7 });
      ev.push({ b: 0, role: 'sB', midi: lowRoot(T), vel: 0.56, len: 4.5 });
      ev.push({ b: 0, role: 'sBrush', hit: 'swish', vel: 0.35 });
      return { ev, len: 6, main: 3.5, bank: voice.bank };
    }
    if (kind === 'victory') {
      // the theme's head and close in the parallel major, I | ii V | I
      const M = { tonic: key.tonic, mode: 'major' },
        d = (x) => degMidi(M, x),
        t3 = (x) => triadPcs(M, x),
        dn = key.tonic > 65 ? 12 : 0;
      let b = 0;
      const sing = (x, len, vel) => {
        ev.push(
          { b, role: 'sK', midi: kreg(d(x)), vel, len },
          { b, dt: 0.01, role: 'sF', midi: d(x) - dn, vel: vel * 0.9, len: len * 1.2 },
        );
        b += len;
      };
      const theme = parseTune(TUNES.K44).notes; // the first bar and the last two
      theme.filter((n) => n.s < 16).forEach((n, i) => sing(n.d, n.len / 4, 0.48 + 0.03 * i));
      theme.filter((n) => n.s >= 96 && n.s < 112).forEach((n, i) => sing(n.d, n.len / 4, 0.58 - 0.02 * i));
      sing(0, 4, 0.56);
      [
        [0, 0, 2],
        [0, 2, 2],
        [1, 4, 2],
        [4, 6, 2],
      ].forEach(([x, bb, len], i) => {
        ev.push(...strum(t3(x), d(x) % 12, bb, 0.42 + 0.02 * i, len));
        ev.push({ b: bb, role: 'sB', midi: lowRoot(d(x) % 12), vel: 0.52, len });
        if (i !== 1) ev.push({ b: bb, role: 'sPad', chord: t3(x), vel: 0.42 + 0.04 * i, len: i ? 2 : 4, att: 0.5 });
      });
      ev.push(...strum(t3(0), T, 8, 0.54, 5.5, 0.042));
      ev.push(
        { b: 8, role: 'sB', midi: lowRoot(T), vel: 0.56, len: 5 },
        { b: 8, role: 'sPad', chord: t3(0).concat(d(1) % 12), vel: 0.6, len: 6, att: 0.5 },
      );
      [0, 1, 2, 4, 5, 7].forEach((x, i) =>
        ev.push({ b: 9 + i * 0.25 + i * i * 0.012, role: 'sK', midi: kreg(d(x)), vel: 0.3 + 0.025 * i, len: 2 }),
      );
      [0, 4, 8].forEach((bb) => ev.push({ b: bb, role: 'sBrush', hit: 'swish', vel: 0.35 }));
      return { ev, len: 14, main: 10, bank: voice.bank };
    }
    if (kind === 'defeat') {
      // the falling half of the King's motif, VI to i, low and slow: the light goes out
      const m = { tonic: reg.tonic, mode: 'minor' },
        d = (x) => degMidi(m, x),
        t3 = (x) => triadPcs(m, x);
      ev.push(...strum(t3(5), d(5) % 12, 0, 0.36, 2, 0.048));
      ev.push(
        { b: 0, role: 'sB', midi: lowRoot(d(5) % 12), vel: 0.46, len: 2 },
        { b: 0, role: 'sPad', chord: t3(5), vel: 0.45, len: 2.2, att: 0.5 },
      );
      ev.push(...strum(t3(0), T, 2, 0.34, 5, 0.056));
      ev.push(
        { b: 2, role: 'sB', midi: lowRoot(T), vel: 0.46, len: 5 },
        { b: 2, role: 'sPad', chord: t3(0), vel: 0.48, len: 5.5, att: 0.6 },
      );
      [
        [2, 0, 1],
        [1, 1.02, 0.5],
        [0, 1.54, 0.6],
        [-3, 2.1, 4],
      ].forEach(([x, bb, len], i) =>
        ev.push({ b: bb, role: 'sF', midi: d(x) + (d(-3) < 50 ? 12 : 0), vel: 0.5 - 0.03 * i, len }),
      );
      return { ev, len: 8, main: 6, bank: voice.bank };
    }
    return { ev, len: 0, main: 0 };
  }
  const STINGER_PRIO = {
    waveStart: 1,
    waveClear: 2,
    flawless: 2,
    boonOffer: 2,
    boon: 2,
    bossPhase: 3,
    bossSpawn: 3,
    bossDeath: 4,
    victory: 5,
    defeat: 5,
  };

  // ---------- timing (pure) ----------
  // The first bar line at or after `now + lead` on a grid that starts at t0.
  function nextBarTime(t0, barDur, now, lead = 0.005) {
    return t0 + Math.max(0, Math.ceil((now + lead - t0) / barDur - 1e-9)) * barDur;
  }
  // A stinger lands on the next beat; if that is more than maxWait away, on the next eighth, then sixteenth.
  function quantizeStinger(now, t0, beat, maxWait = 0.25, lead = 0.025) {
    for (let div = 1; div <= 4; div *= 2) {
      const d = beat / div,
        t = t0 + Math.max(0, Math.ceil((now + lead - t0) / d - 1e-9)) * d;
      if (t - now <= maxWait) return t;
    }
    return now + lead;
  }

  // ---------- the engine: players, stems and voices on one AudioContext ----------
  const STEMS = ['base', 'drift', 'rhythm', 'melody', 'counter', 'tension', 'drums', 'shadow'];
  // Phases and their stem levels. A wave has four steps of pressure (wave, waveMid, waveHi, wavePeak), a boss three.
  // The older stems step back as new ones enter, so the battle gets fuller, not much louder.
  const PHASES = {
    title: { base: 1, drift: 0.8, melody: 0.95, counter: 0.6 },
    chart: { base: 1, drift: 0.9, melody: 0.9, counter: 0.55 },
    story: { base: 0.85, drift: 0.7, melody: 0.8 },
    codex: { base: 0.8, drift: 0.9, melody: 0.8, counter: 0.35 },
    finale: { base: 1, drift: 0.9, melody: 1, counter: 0.7 },
    build: { base: 1, drift: 1, melody: 0.8 },
    wave: { base: 1, rhythm: 1, melody: 0.9 },
    waveMid: { base: 0.92, rhythm: 1, melody: 0.9, counter: 0.8 },
    waveHi: { base: 0.8, rhythm: 0.95, melody: 0.94, counter: 0.85, tension: 1 },
    wavePeak: { base: 0.74, rhythm: 0.95, melody: 1, counter: 0.9, tension: 1, drums: 0.8 },
    boss: { base: 0.84, rhythm: 0.85, melody: 0.9, tension: 0.55, drums: 0.6 },
    boss2: { base: 0.78, rhythm: 0.9, melody: 0.9, counter: 0.8, tension: 0.85, drums: 0.8 },
    boss3: { base: 0.76, rhythm: 0.92, melody: 0.9, counter: 0.6, tension: 1, drums: 0.95, shadow: 0.8 },
    victory: { base: 0.8, drift: 0.7, melody: 0.5 },
    defeat: { base: 0.6, drift: 0.5 },
    full: { base: 1, drift: 1, rhythm: 1, melody: 1, counter: 1, tension: 1, drums: 1, shadow: 1 }, // the audio test's worst case
  };
  for (const k in PHASES) for (const st of STEMS) PHASES[k][st] = PHASES[k][st] || 0;
  // Per-role mix: stem, pan, reverb send, echo send, optional lowpass, and level.
  const ROLES = {
    pad: { stem: 'base', pan: 0, send: 0.4, lp: 2100, gain: 0.105 },
    bass: { stem: 'base', pan: 0, send: 0.05, gain: 0.52 },
    calm: { stem: 'drift', pan: -0.22, send: 0.42, echo: 0.1, gain: 0.76 },
    ans: { stem: 'drift', pan: 0.32, send: 0.5, echo: 0.35, gain: 0.6 },
    pluck: { stem: 'rhythm', pan: -0.24, send: 0.2, gain: 0.6 },
    brush: { stem: 'rhythm', pan: 0.2, send: 0.14, gain: 0.23 },
    clay: { stem: 'rhythm', pan: 0.12, send: 0.2, gain: 0.34 },
    melK: { stem: 'melody', pan: 0.18, send: 0.32, echo: 0.16, gain: 0.8 },
    melG: { stem: 'melody', pan: -0.1, send: 0.26, echo: 0.08, gain: 0.8 },
    melF: { stem: 'melody', pan: 0.08, send: 0.3, echo: 0.1, gain: 0.56 },
    melM: { stem: 'melody', pan: 0.14, send: 0.3, echo: 0.1, gain: 0.8 },
    melU: { stem: 'melody', pan: -0.12, send: 0.28, echo: 0.1, gain: 0.8 },
    melL: { stem: 'melody', pan: 0.1, send: 0.42, echo: 0.06, gain: 0.8 },
    melR: { stem: 'melody', pan: -0.08, send: 0.36, echo: 0.05, gain: 0.8 },
    melC: { stem: 'melody', pan: 0.12, send: 0.34, echo: 0.05, gain: 0.8 },
    melV: { stem: 'melody', pan: -0.14, send: 0.4, echo: 0.04, gain: 0.8 },
    cntV: { stem: 'counter', pan: 0.3, send: 0.42, lp: 2200, gain: 0.66 },
    cntR: { stem: 'counter', pan: 0.28, send: 0.42, lp: 2200, gain: 0.62 },
    cntL: { stem: 'counter', pan: 0.28, send: 0.46, lp: 2600, gain: 0.56 },
    mute: { stem: 'tension', pan: -0.12, send: 0.1, gain: 0.34 },
    drone: { stem: 'tension', pan: 0, send: 0.2, lp: 420, gain: 0.1 },
    cello: { stem: 'tension', pan: 0.22, send: 0.35, lp: 900, gain: 0.12 },
    drum: { stem: 'drums', pan: 0.06, send: 0.18, gain: 0.38 },
    shade: { stem: 'shadow', pan: -0.26, send: 0.5, lp: 1300, gain: 0.64 },
  };
  const STING_ROLES = {
    sK: { pan: 0.15, send: 0.38, gain: 0.84 },
    sM: { pan: 0.05, send: 0.42, gain: 0.8 },
    sF: { pan: -0.05, send: 0.36, gain: 0.72 },
    sG: { pan: -0.18, send: 0.28, gain: 0.66 },
    sV: { pan: -0.1, send: 0.45, lp: 1700, gain: 0.66 },
    sB: { pan: 0, send: 0.08, gain: 0.58 },
    sPad: { pan: 0, send: 0.45, lp: 2100, gain: 0.12 },
    sDrone: { pan: 0, send: 0.25, gain: 0.2 },
    sBrush: { pan: 0.15, send: 0.15, gain: 0.26 },
    sDrum: { pan: 0, send: 0.18, gain: 0.46 },
  };
  // Touch: a note's lowpass follows its velocity (Hz at 0, added at 1), so a softer note is also a darker one.
  const TOUCH = {
    guitar: [1300, 5200],
    felt: [800, 4200],
    kalimba: [1600, 3400],
    bass: [600, 1800],
    mute: [600, 1900],
    mallet: [900, 2800],
    lute: [1300, 4200],
  };
  // How a sung note lets go (s).
  const LETGO = { flute: 0.14, reed: 0.13, squeeze: 0.1, viol: 0.24 };
  const RING = { guitar: 0.22, lute: 0.2, bass: 0.16, mute: 0.08 };
  // The level envelope of a held voice: attack and release (s).
  const BOW = { pad: [1.1, 1.9], drone: [1.4, 1.8], cello: [0.7, 1.2] };
  // Gains that fade (stems, a player's mix, the loop bus) keep their automation as a piecewise-linear curve,
  // holder.pts = [t0, v0, t1, v1, ...], so any later change can start exactly from where the gain really is.
  function curveAt(holder, t) {
    const P = holder.pts;
    if (t <= P[0]) return P[1];
    for (let i = 2; i < P.length; i += 2) {
      if (t <= P[i]) {
        const t0 = P[i - 2],
          v0 = P[i - 1];
        return P[i] > t0 ? v0 + ((P[i + 1] - v0) * (t - t0)) / (P[i] - t0) : P[i + 1];
      }
    }
    return P[P.length - 1];
  }
  // Replaces the automation of params from `now` on with a ramp from the current value through pts (time, value, ...).
  function setCurve(params, holder, now, pts) {
    const vNow = curveAt(holder, now),
      P = [now, vNow];
    for (let i = 0; i < pts.length; i += 2) P.push(Math.max(now, pts[i]), pts[i + 1]);
    for (const a of params) {
      a.cancelScheduledValues(now);
      a.setValueAtTime(vNow, now);
      for (let i = 2; i < P.length; i += 2) a.linearRampToValueAtTime(P[i + 1], P[i]);
    }
    holder.pts = P;
  }
  const stemValue = curveAt;

  // A small wooden hall: pre-delay, a few early reflections, then a tail whose highs die first.
  function hallIR(c, secs = 2.6) {
    const sr = c.sampleRate,
      n = Math.floor(secs * sr),
      b = c.createBuffer(2, n, sr),
      pre = Math.floor(0.022 * sr);
    const early = [
      [0.019, 0.5],
      [0.027, 0.42],
      [0.036, 0.34],
      [0.047, 0.3],
      [0.061, 0.22],
      [0.079, 0.18],
    ];
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch),
        R = rng(91 + ch * 17);
      let lp = 0,
        l2 = 0;
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / sr,
          a = 0.34 * Math.exp(-t / 0.5) + 0.05;
        lp += a * (R() * 2 - 1 - lp);
        l2 += (a + 0.2) * (lp - l2);
        d[i] = l2 * Math.exp((-t * 6.9) / secs) * (1 - Math.exp(-t / 0.03)) * (1 + 0.5 * a) * 1.4;
      }
      for (const [t, g] of early) {
        // each reflection is a soft 1 ms bump, a little apart in the two ears
        const at = Math.floor((t + ch * 0.0017 * (1 + 9 * t)) * sr),
          w = Math.floor(0.0012 * sr);
        for (let i = 0; i < w && at + i < n; i++) d[at + i] += 0.12 * g * Math.sin((Math.PI * i) / w);
      }
      for (let i = 0; i < 0.3 * sr; i++) d[n - 1 - i] *= i / (0.3 * sr);
    }
    return b;
  }

  function Engine(c, out) {
    this.c = c;
    this.players = [];
    this.R = rng(777);
    const g = (v) => {
      const n = c.createGain();
      n.gain.value = v;
      return n;
    };
    const f = (type, freq, q) => {
      const n = c.createBiquadFilter();
      n.type = type;
      n.frequency.value = freq;
      n.Q.value = q;
      return n;
    };
    this.loopBus = g(1); // all players (ducked under stingers)
    this.loopCurve = { pts: [0, 1] };
    this.bandBus = g(1); // the band as a whole: silent while a recording plays (recordings.js)
    this.bandHall = g(1);
    this.tapeBus = g(1); // the recording; it steps back under stingers like the band does
    this.resting = Infinity; // from this moment the silent band plays no notes
    this.stingBus = g(1);
    this.busIn = g(1);
    this.hp = f('highpass', 45, 0.7); // nothing under 45 Hz
    this.warm = f('peaking', 250, 0.7);
    this.warm.gain.value = -2; // a little room in the low middle
    this.air = f('highshelf', 950, 0.7);
    this.air.gain.value = 4; // wood and fingers
    this.top = f('lowpass', 3600, 0.5); // opens with intensity, at most 6 kHz
    this.pauseLp = f('lowpass', 16000, 0.6); // closes to 900 Hz while paused
    this.pauseGain = g(1);
    this.master = g(0);
    this.verbIn = f('highpass', 170, 0.6); // the hall does not answer the bass
    this.verb = c.createConvolver();
    try {
      this.verb.buffer = hallIR(c);
    } catch (e) {
      /* a context without convolver support: dry only */
    }
    this.verbRet = g(0.62);
    this.loopBus.connect(this.bandBus);
    this.bandBus.connect(this.busIn);
    this.bandHall.connect(this.verbIn);
    this.tapeBus.connect(this.pauseLp); // past the band's tone controls: a recording has its own
    this.stingBus.connect(this.busIn);
    this.verbIn.connect(this.verb);
    this.verb.connect(this.verbRet);
    this.verbRet.connect(this.busIn);
    this.busIn.connect(this.hp);
    this.hp.connect(this.warm);
    this.warm.connect(this.air);
    this.air.connect(this.top);
    this.top.connect(this.pauseLp);
    this.pauseLp.connect(this.pauseGain);
    this.pauseGain.connect(this.master);
    this.out = null;
    this.connectOut(out);
    this.sting = this.makeRoles(STING_ROLES, this.stingBus, null);
    // tape drift: two slow, unrelated oscillators that lean on the pitch of the held voices (cents)
    this.tape = null;
    try {
      this.tape = g(1);
      for (const [hzv, cents] of [
        [0.11, 2.6],
        [0.37, 1.1],
      ]) {
        const o = c.createOscillator(),
          k = g(cents);
        o.frequency.value = hzv;
        o.connect(k);
        k.connect(this.tape);
        o.start(0);
      }
    } catch (e) {
      this.tape = null;
    }
  }
  Engine.prototype = {
    // 0 (building) .. 1 (the thick of a fight): less low middle, more of what sings.
    lift(x, now) {
      this.warm.gain.setTargetAtTime(-2 - 4.5 * x, now, 1.2);
      this.air.gain.setTargetAtTime(4 + 0.8 * x, now, 1.2);
      this.busIn.gain.setTargetAtTime(1 + 0.2 * x, now, 1.2); // what the low middle gave up in level
    },
    connectOut(out) {
      if (!out || out === this.out) return;
      try {
        if (this.out) this.master.disconnect();
      } catch (e) {
        /* not connected */
      }
      this.master.connect(out);
      this.out = out;
    },
    // Builds role channels: input (optional lowpass) -> pan -> level gain -> dest, plus reverb and echo sends after the level.
    makeRoles(defs, dest, levelOf, echo, hall = this.verbIn) {
      const c = this.c,
        roles = {};
      for (const name in defs) {
        const d = defs[name];
        let inp;
        if (d.lp) {
          inp = c.createBiquadFilter();
          inp.type = 'lowpass';
          inp.frequency.value = d.lp;
          inp.Q.value = 0.5;
        } else inp = c.createGain();
        let tail = inp;
        if (d.pan && c.createStereoPanner) {
          const p = c.createStereoPanner();
          p.pan.value = d.pan;
          tail.connect(p);
          tail = p;
        }
        const lv = c.createGain();
        lv.gain.value = levelOf ? levelOf(name) : 1;
        tail.connect(lv);
        lv.connect(dest);
        if (d.send) {
          const s = c.createGain();
          s.gain.value = d.send;
          lv.connect(s);
          s.connect(hall);
        }
        if (d.echo && echo) {
          const s = c.createGain();
          s.gain.value = d.echo;
          lv.connect(s);
          s.connect(echo);
        }
        roles[name] = { in: inp, g: lv, def: d, name };
      }
      return roles;
    },
    // A player plays one song from time t, its stems at the given levels (faded in over `fade` seconds if set).
    // from: the key of the song before; the player then opens with a one-bar pivot chord that both keys share.
    addPlayer(song, t, levels, fade, from) {
      const c = this.c,
        stepDur = 60 / song.bpm / song.beat;
      const p = {
        song,
        t0: t,
        step: 0,
        stepDur,
        spb: song.spb,
        stopAt: Infinity,
        endAt: Infinity,
        stems: {},
        stemRoles: {},
        R: rng(song.key.seed + 3 + (song.plays || 0) * 101),
        v0: (song.plays || 0) % song.nvar,
        intro: 0,
        pivot: null,
        live: [],
        lag: {},
      };
      song.plays = (song.plays || 0) + 1;
      p.mix = c.createGain();
      p.mix.gain.value = fade ? 0 : 1;
      p.hall = c.createGain(); // the player's way into the hall fades with its mix, so an old key leaves no wash
      p.hall.gain.value = p.mix.gain.value;
      p.hall.connect(this.bandHall);
      p.mixCurve = { pts: [t, fade ? 0 : 1] };
      if (fade) setCurve([p.mix.gain, p.hall.gain], p.mixCurve, t, [t + fade, 1]);
      p.mix.connect(this.loopBus);
      for (const s of STEMS) {
        const v = levels[s] || 0;
        p.stems[s] = { pts: [0, v, 0, v, 0, v], target: v, from: -Infinity };
        p.stemRoles[s] = [];
      }
      // a dotted-quarter echo in the song's tempo: dark, so repeats sink into the distance
      let echo = null;
      if (c.createDelay) {
        echo = c.createDelay(2);
        echo.delayTime.value = Math.min(1.1, stepDur * 6);
        const lp = c.createBiquadFilter(),
          fb = c.createGain();
        lp.type = 'lowpass';
        lp.frequency.value = 1300;
        lp.Q.value = 0.5;
        fb.gain.value = 0.42;
        echo.connect(lp);
        lp.connect(fb);
        fb.connect(echo);
        lp.connect(p.mix);
        const s = c.createGain();
        s.gain.value = 0.4;
        lp.connect(s);
        s.connect(p.hall);
        p.echo = fb;
      }
      const defs = {};
      for (const r of song.roles) defs[r] = ROLES[r];
      p.roles = this.makeRoles(defs, p.mix, (r) => levels[ROLES[r].stem] || 0, echo, p.hall);
      for (const r in p.roles) {
        p.roles[r].stem = ROLES[r].stem;
        p.stemRoles[ROLES[r].stem].push(p.roles[r]);
      }
      // a slow drift on the pad's filter, so the bed breathes
      try {
        const lfo = c.createOscillator(),
          lg = c.createGain();
        lfo.frequency.value = 0.07;
        lg.gain.value = 280;
        lfo.connect(lg);
        lg.connect(p.roles.pad.in.frequency);
        lfo.start(t);
        p.lfo = lfo;
      } catch (e) {
        /* no LFO */
      }
      if (from && from.id !== song.key.id && from.tonic % 12 !== song.key.tonic % 12) {
        p.intro = 1;
        p.pivot = pivotChord(from, song.key);
        this.playPivot(p, t);
      }
      this.players.push(p);
      return p;
    },
    // The bridge bar of a season change: the shared chord, rolled and held, with the new theme's pick-up at its end.
    playPivot(p, t) {
      const S = this.sting,
        key = p.song.key,
        pc = p.pivot.pcs,
        d = p.stepDur,
        down = key.tonic > 65 ? -12 : 0,
        n = p.spb;
      for (const m of voiceLead(pc, null)) this.padNote(S.sPad, m, t, (n - 1) * d, 0.62, 0.5, 1.6, p.song.key.pad);
      this.note(S.sB, 'bass', lowRoot(pc[0]), t, 0.55, (n - 2) * d, 0.4);
      strum(pc, pc[0], 0, 0.42, 1, 0.034).forEach((e) =>
        this.note(S.sG, 'guitar', e.midi, t + e.dt, e.vel, (n - 2) * d, 0.4),
      );
      const ch = { pcs: pc };
      [
        [n - 8, snapDeg(key, 1, ch)],
        [n - 4, snapDeg(key, 2, ch)],
        [n - 2, 3],
      ].forEach(([s, x], i) =>
        this.note(S.sF, 'felt', degMidi(key, x) + down, t + s * d + 0.012, 0.42 + 0.03 * i, (i ? 2 : 4) * d, 0.3),
      );
      this.hit(S.sBrush, 'swish', t, 0.4);
      this.hit(S.sBrush, 'lift', t + n * d - 0.95, 0.42);
    },
    // Stops a player at t: its mix fades over `fade` and it is removed once its tails have rung out.
    stopPlayer(p, t, fade, now = t) {
      if (p.stopAt <= t) return;
      p.stopAt = t;
      p.endAt = t + fade + 3;
      setCurve([p.mix.gain, p.hall.gain], p.mixCurve, now, [t, curveAt(p.mixCurve, t), t + fade, 0]);
    },
    // Moves a player's mix (crossfades, the breath before a key change).
    mixTo(p, now, pts) {
      setCurve([p.mix.gain, p.hall.gain], p.mixCurve, now, pts);
    },
    // The loop bus: stingers and loud one-shots dip it, then it comes back.
    loopTo(now, pts) {
      setCurve([this.loopBus.gain, this.tapeBus.gain], this.loopCurve, now, pts);
    },
    // Brings the band in (1) or lets it fade away (0), with time constant tc. Silent, it keeps its place in the score.
    band(on, now, tc) {
      for (const b of [this.bandBus, this.bandHall]) b.gain.setTargetAtTime(on, now, tc);
      this.resting = on ? Infinity : now + tc * 7;
    },
    release(p) {
      try {
        p.mix.disconnect();
        p.hall.disconnect();
      } catch (e) {
        /* gone */
      }
      try {
        if (p.echo) p.echo.disconnect();
      } catch (e) {
        /* gone */
      }
      try {
        if (p.lfo) p.lfo.stop();
      } catch (e) {
        /* stopped */
      }
    },
    stemOn(p, name, t) {
      const s = p.stems[name];
      if (s.target > 0.001 && t >= s.from - 1e-6) return true;
      return stemValue(s, t) > 0.002;
    },
    // Moves a stem to `target`: the change starts on the next bar line (or at `at`) and fades over `bars` bars.
    // Returns the start time, or null when the stem is already there.
    setStem(p, name, target, now, at, bars = 2) {
      const s = p.stems[name];
      if (Math.abs(s.target - target) < 1e-4) return null;
      const barDur = p.stepDur * p.spb;
      const tBar = at !== undefined && at !== null ? Math.max(now, at) : nextBarTime(p.t0, barDur, now);
      const tEnd = tBar + bars * barDur,
        was = this.stemOn(p, name, tBar);
      setCurve(
        p.stemRoles[name].map((r) => r.g.gain),
        s,
        now,
        [tBar, curveAt(s, tBar), tEnd, target],
      );
      s.target = target;
      s.from = tBar;
      // the look-ahead may already have scheduled the start of that bar: add the stem's notes there
      if (target > 0.001 && !was) {
        for (let st = Math.max(0, Math.round((tBar - p.t0) / p.stepDur)); st < p.step; st++)
          this.scheduleStep(p, st, p.t0 + st * p.stepDur, name);
      }
      return tBar;
    },
    // A lift into the bar line at tBar where the rhythm comes in: a sweep that peaks on the line and two picked notes.
    fill(p, now, tBar) {
      const d = p.stepDur,
        st = Math.round((tBar - p.t0) / d),
        room = tBar - now;
      if (room < 5 * d || st < p.spb) return;
      const S = this.sting,
        c = this.where(p, st),
        v = c && chordAt(c.bar, 0);
      if (room > 1) this.hit(S.sBrush, 'lift', tBar - 0.95, 0.5);
      if (!v) return;
      const top = near(v.pcs[1], 55),
        under = near(v.pcs[2], 48);
      this.note(S.sG, 'guitar', under, tBar - 4 * d + 0.006, 0.36, 4 * d, 0.2);
      this.note(
        S.sG,
        'guitar',
        keyPcs(p.song.key).includes(mod12(top - 2)) ? top - 2 : top - 1,
        tBar - 2 * d + 0.01,
        0.4,
        2.2 * d,
        0.1,
      );
    },
    // Where a step of a player falls in its song, or null during the pivot bar. Variants differ in length.
    where(p, step) {
      const song = p.song,
        spb = p.spb;
      let s = step - p.intro * spb,
        v = p.v0;
      if (s < 0) return null;
      s %= song.nbars * spb;
      while (s >= song.len[v] * spb) {
        s -= song.len[v] * spb;
        v = (v + 1) % song.nvar;
      }
      const a = song.variant(v);
      return { a, i: s, bar: a.bars[Math.floor(s / spb)], pos: s % spb };
    },
    // Schedules every player's steps up to `horizon` (audio time). Never schedules in the past: after a stall
    // (a busy frame, a throttled background tab) whole steps are skipped, so the bar grid holds. A bar line inside
    // the skipped stretch still counts, so a waiting song change is not put off by another bar.
    pump(now, horizon, onBar) {
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[i];
        const late = now - (p.t0 + p.step * p.stepDur);
        if (late > 0.03) {
          const from = p.step,
            line = Math.floor((from + Math.ceil(late / p.stepDur) - 1) / p.spb) * p.spb,
            t = p.t0 + line * p.stepDur;
          p.step += Math.ceil(late / p.stepDur);
          if (line >= from && t < p.stopAt && onBar) onBar(p, t);
        }
        for (;;) {
          const t = p.t0 + p.step * p.stepDur;
          if (t >= horizon || t >= p.stopAt) break;
          if (p.step % p.spb === 0 && onBar && onBar(p, t) === false) break; // the facade may hand over to a new song here
          this.scheduleStep(p, p.step, t, null);
          p.step++;
        }
      }
      for (let i = this.players.length - 1; i >= 0; i--) {
        const p = this.players[i];
        if (now > p.endAt) {
          this.release(p);
          this.players.splice(i, 1);
        }
      }
    },
    // One sixteenth of one player. only: schedule just that stem's roles (filling in a bar after a stem change).
    scheduleStep(p, step, t, only) {
      if (t > this.resting) return;
      const w = this.where(p, step);
      if (!w) return;
      const d = p.stepDur,
        R = p.R,
        on = {};
      for (const s of STEMS) on[s] = this.stemOn(p, s, t);
      // held voices: on each eighth, whichever note should be sounding is picked up if it is not (after a stem
      // comes in, at the top of a variant, or after a stall)
      if (w.i % 2 === 0) {
        w.a.holds.forEach((h, k) => {
          const role = p.roles[h.r];
          if (only && role.stem !== only) return;
          if (!on[role.stem]) {
            p.live[k] = null;
            return;
          }
          const H = h.grid[w.i >> 1];
          if (H === p.live[k]) return;
          const env = BOW[h.r],
            len = (H.s1 - w.i) * d;
          p.live[k] = this.padNote(
            role,
            H.m,
            t + w.a.warp[w.i],
            len,
            H.v * w.a.arch[w.i] * (0.94 + 0.12 * R()),
            Math.min(env[0], len * 0.6),
            env[1],
            h.r === 'pad' ? p.song.key.pad : 'bow',
          )
            ? H
            : null;
        });
      }
      for (const e of w.a.ev[w.i]) {
        const role = p.roles[e.r];
        if ((only && role.stem !== only) || !on[role.stem]) continue;
        if (
          e.w &&
          ((e.w & CALM && on.rhythm) ||
            (e.w & GROOVE && !on.rhythm) ||
            (e.w & HOT && !on.tension) ||
            (e.w & COOL && on.tension))
        )
          continue;
        // each player's own slow push and pull (a few ms, correlated from note to note), and a small change of touch
        const lag = (p.lag[e.r] = 0.86 * (p.lag[e.r] || 0) + 0.0028 * (R() - 0.5)),
          at = Math.max(t, t + e.off + lag),
          v = e.v * (0.95 + 0.1 * R());
        if (!e.m) this.hit(role, e.b, at, v, R);
        else this.note(role, e.b, e.m, at, v, e.len * d, RING[e.b] || 0.5);
      }
    },
    // A baked note, pitched by playback rate from the nearest sample. dur: held length (s); rel: damping time.
    note(role, bank, midi, t, vel, dur, rel = 0.12) {
      const f = hz(midi);
      if (f > 2000 || f < 50) return null; // the bible's range: no fundamental above 2 kHz, nothing under 45 Hz
      const s = Bank.pick(bank, midi, vel);
      if (!s) return null;
      if (s.sung) return this.sing(role, bank, s, f, t, vel, dur || 1);
      const c = this.c,
        rate = f / s.root,
        src = c.createBufferSource(),
        g = c.createGain(),
        touch = TOUCH[bank];
      src.buffer = bufferFor(c, s);
      src.playbackRate.value = rate;
      const lvl = role.def.gain * (TRIM[bank] || 1) * Math.pow(vel, 1.5);
      g.gain.setValueAtTime(lvl, t);
      let end = t + s.dur / rate;
      if (dur && t + dur + rel < end) {
        g.gain.setValueAtTime(lvl, t + dur);
        g.gain.setTargetAtTime(0, t + dur, rel / 5);
        end = t + dur + rel * 1.4;
      }
      let head = g;
      if (touch) {
        head = c.createBiquadFilter();
        head.type = 'lowpass';
        head.frequency.value = touch[0] + touch[1] * vel;
        head.Q.value = 0.5;
        head.connect(g);
      }
      src.connect(head);
      g.connect(role.in);
      src.start(t);
      src.stop(end + 0.02);
      return src;
    },
    // A sung note: the baked onset, then the loop for as long as it is held. Long notes swell a little and give way.
    sing(role, bank, s, f, t, vel, dur) {
      const c = this.c,
        src = c.createBufferSource(),
        g = c.createGain(),
        lvl = role.def.gain * (TRIM[bank] || 1) * Math.pow(vel, 1.35),
        rel = LETGO[bank] || 0.15;
      src.buffer = bufferFor(c, s);
      src.loop = true;
      src.loopStart = s.from;
      src.loopEnd = s.to;
      src.playbackRate.value = f / s.root;
      const hold = t + Math.max(0.09, dur);
      if (dur > 0.7) {
        g.gain.setValueAtTime(lvl * 0.84, t);
        g.gain.linearRampToValueAtTime(lvl * 1.04, t + dur * 0.45);
        g.gain.linearRampToValueAtTime(lvl * 0.86, hold);
      } else {
        g.gain.setValueAtTime(lvl * 0.95, t);
        g.gain.setValueAtTime(lvl * 0.95, hold);
      }
      g.gain.setTargetAtTime(0, hold, rel / 3);
      src.connect(g);
      g.connect(role.in);
      src.start(t);
      src.stop(hold + rel * 2.4);
      return src;
    },
    // A round-robin hit (brush, drum).
    hit(role, name, t, vel, R) {
      const s = Bank.variant(name, R || this.R);
      if (!s) return null;
      const c = this.c,
        src = c.createBufferSource(),
        g = c.createGain();
      src.buffer = bufferFor(c, s);
      src.playbackRate.value = 0.97 + 0.06 * (R || this.R)();
      g.gain.value = role.def.gain * Math.pow(vel, 1.4);
      src.connect(g);
      g.connect(role.in);
      src.start(t);
      src.stop(t + s.dur + 0.02);
      return src;
    },
    // A held voice from a looped pad sample: it enters at a random point of the loop, a hair off pitch, leans on
    // the tape drift, and its level moves slowly and on its own, so no two voices breathe together.
    padNote(role, midi, t, dur, vel, att, rel, bank = 'bow') {
      const f = hz(midi);
      if (f > 2000 || f < 50) return null;
      const s = Bank.pick(bank, midi, 0);
      if (!s) return null;
      const c = this.c,
        R = this.R,
        src = c.createBufferSource(),
        g = c.createGain(),
        lvl = role.def.gain * (TRIM[bank] || 1) * vel;
      src.buffer = bufferFor(c, s);
      src.loop = true;
      src.playbackRate.value = (f / s.root) * Math.pow(2, ((R() - 0.5) * 5) / 1200);
      if (this.tape && src.detune) this.tape.connect(src.detune);
      const hold = t + Math.max(att, dur),
        end = hold + rel * 1.3;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(lvl * 0.55, t + att * 0.5);
      g.gain.linearRampToValueAtTime(lvl, t + att);
      let last = lvl;
      for (let x = t + att + 1.2 + 1.6 * R(); x < hold - 0.5; x += 1.4 + 2.2 * R()) {
        last = lvl * (0.68 + 0.36 * R());
        g.gain.linearRampToValueAtTime(last, x);
      }
      g.gain.linearRampToValueAtTime(last * 0.96, hold);
      g.gain.setTargetAtTime(0, hold, rel / 4.5);
      src.connect(g);
      g.connect(role.in);
      src.onended = () => {
        try {
          if (this.tape && src.detune) this.tape.disconnect(src.detune);
        } catch (e) {
          /* already gone */
        }
      };
      src.start(t, R() * s.dur * 0.98);
      src.stop(end);
      return src;
    },
    // Plays a stinger score from t0 (beat: seconds per beat).
    playScore(sc, t0, beat) {
      const S = this.sting;
      for (const e of sc.ev) {
        const t = t0 + e.b * beat + (e.dt || 0),
          len = (e.len || 1) * beat;
        if (e.role === 'sK') this.note(S.sK, sc.bank || 'kalimba', e.midi, t, e.vel, len, 0.6);
        else if (e.role === 'sM') this.note(S.sM, sc.mbank, e.midi, t, e.vel, len, 0.5);
        else if (e.role === 'sV') this.note(S.sV, 'viol', e.midi, t, e.vel, len, 0.3);
        else if (e.role === 'sF') this.note(S.sF, 'felt', e.midi, t, e.vel, len, 0.6);
        else if (e.role === 'sG') this.note(S.sG, 'guitar', e.midi, t, e.vel, len, 0.3);
        else if (e.role === 'sB') this.note(S.sB, 'bass', e.midi, t, e.vel, len, 0.3);
        else if (e.role === 'sBrush' || e.role === 'sDrum') this.hit(S[e.role], e.hit, t, e.vel);
        else if (e.role === 'sPad') {
          for (const m of voiceLead(e.chord, null)) this.padNote(S.sPad, m, t, len, e.vel, e.att || 0.15, 1.8);
        } else if (e.role === 'sDrone') {
          const f = this.c.createBiquadFilter();
          f.type = 'lowpass';
          f.Q.value = 0.7;
          f.frequency.setValueAtTime(e.sweep[0], t);
          f.frequency.exponentialRampToValueAtTime(e.sweep[1], t + (e.att || 1) * beat);
          f.frequency.exponentialRampToValueAtTime(e.sweep[0], t + len + 1.5);
          f.connect(S.sDrone.in);
          const role = { in: f, def: S.sDrone.def };
          for (const m of e.chord) this.padNote(role, m, t, len, e.vel, (e.att || 1) * beat, 1.6);
        }
      }
    },
  };
  // The AudioNode an AudioMix group takes input on, when audio-sfx-mix's mixer is present.
  function mixInput(name) {
    const M = G.AudioMix;
    if (!M) return null;
    try {
      const n =
        (typeof M.input === 'function' && M.input(name)) ||
        (M.groups && M.groups[name] && (M.groups[name].input || M.groups[name]));
      return n && typeof n.connect === 'function' ? n : null;
    } catch (e) {
      return null;
    }
  }
  function sharedContext() {
    const M = G.AudioMix;
    try {
      const c = M && typeof M.ensure === 'function' ? M.ensure() : null;
      if (c && typeof c.createGain === 'function') return c;
    } catch (e) {
      /* fall back to Sfx */
    }
    return typeof G.Sfx !== 'undefined' && G.Sfx.ensure ? G.Sfx.ensure() : null;
  }

  // Settings: music and ambience volumes. The mixer registers them (and applies them as faders); without it, here.
  if (G.TDSettings && !G.TDSettings.has('musicVolume'))
    G.TDSettings.register('musicVolume', {
      def: 0.8,
      label: 'Music',
      group: 'audio',
      kind: 'slider',
      min: 0,
      max: 1,
      step: 0.05,
      tip: 'Volume of the soundtrack',
    });
  if (G.TDSettings && !G.TDSettings.has('ambienceVolume'))
    G.TDSettings.register('ambienceVolume', {
      def: 0.7,
      label: 'Ambience',
      group: 'audio',
      kind: 'slider',
      min: 0,
      max: 1,
      step: 0.05,
      tip: 'Wind, rain, water and wildlife',
    });
  let volFallback = 0.8;

  // ---------- the facade ----------
  const LOOKAHEAD = 0.2;
  const Music = {
    eng: null,
    c: null,
    cur: null,
    timer: null,
    season: 0,
    island: 'hearthrock',
    phase: 'idle',
    I: 0,
    press: 0,
    boss: null,
    bossStage: 1,
    hush: false,
    danger: false,
    pauseDepth: 0,
    hidden: false,
    unlocked: false,
    attract: false,
    pending: null,
    pendingFrom: 0,
    busyUntil: 0,
    busySoft: 0,
    busyPrio: 0,
    song: { name: '' },
    recent: [],
    get volume() {
      const v = G.TDSettings && G.TDSettings.get('musicVolume');
      return typeof v === 'number' ? v : volFallback;
    },
    set volume(v) {
      v = clamp(Number(v) || 0, 0, 1);
      if (G.TDSettings) G.TDSettings.set('musicVolume', v);
      else volFallback = v;
    },

    // The shared context, the engine on it and the bake. Returns false when there is no audio (Node, old browsers).
    ensure() {
      if (!this.eng) {
        const c = sharedContext();
        if (!c) return false;
        this.attach(c, mixInput('music') || (G.Sfx && G.Sfx.bus) || c.destination);
        this.hookPage();
      } else {
        this.eng.connectOut(mixInput('music') || (G.Sfx && G.Sfx.bus) || this.c.destination);
      }
      return true;
    },
    // Builds the engine on a given context (the tests pass a fake one). manual: no timer, the caller pumps.
    attach(c, out, manual) {
      this.c = c;
      this.eng = new Engine(c, out);
      this.cur = null;
      this.manual = !!manual;
      if (!manual && !this.timer) this.timer = setInterval(() => this.pump(), 25);
      return this.eng;
    },
    // Unlock on the first gesture, and fade and suspend while the tab is hidden.
    hookPage() {
      if (this.hooked || typeof document === 'undefined' || !document.addEventListener) return;
      this.hooked = true;
      const unlock = () => {
        this.unlocked = true;
        if (!this.hidden) this.wake();
      };
      // Safari counts the end of a touch as a gesture, not its start.
      for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'])
        document.addEventListener(ev, unlock, { capture: true, passive: true });
      document.addEventListener('visibilitychange', () => this.setHidden(!!document.hidden));
      if (typeof window === 'undefined' || !window.addEventListener) return;
      // Back from the page cache, or from another app that never hid the page (split view, a call banner).
      window.addEventListener('pageshow', () => this.setHidden(!!document.hidden));
      window.addEventListener('focus', () => !this.hidden && this.unlocked && this.wake());
    },
    // Gets the context running again, whatever stopped it: 'suspended' everywhere, 'interrupted' on iOS (a call, the
    // lock screen, another app). Some iPads also come back 'running' with a clock that stands still; that one is
    // suspended and resumed, which starts it.
    wake() {
      const c = this.c;
      if (!c || !c.resume || c.state === 'closed') return;
      const go = () => {
        try {
          c.resume()?.catch?.(() => {});
        } catch (e) {
          /* the next touch tries again */
        }
      };
      if (c.state !== 'running') return go();
      if (this.checking || !c.suspend || this.manual) return;
      const t = c.currentTime;
      this.checking = setTimeout(() => {
        this.checking = 0;
        if (this.hidden || c.state !== 'running' || c.currentTime !== t) return;
        c.suspend().then(go, go);
      }, 400);
    },
    setHidden(hidden) {
      const c = this.c;
      if (!c || hidden === this.hidden) return;
      this.hidden = hidden;
      clearTimeout(this.suspendTimer);
      if (G.Ambience && G.Ambience.setHidden) G.Ambience.setHidden(hidden);
      if (G.AudioMix && G.AudioMix.setHidden) G.AudioMix.setHidden(hidden);
      if (hidden) {
        this.eng.master.gain.setTargetAtTime(0, c.currentTime, 0.07);
        this.suspendTimer = setTimeout(() => {
          if (this.hidden && c.state === 'running' && c.suspend) c.suspend().catch(() => {});
        }, 320);
      } else {
        this.wake();
        this.levels(true);
      }
    },
    // Master level, the pause filter and the intensity filter follow the settings and the game.
    levels(force) {
      const e = this.eng,
        c = this.c;
      if (!e) return;
      const muted = G.Sfx && G.Sfx.muted;
      const want = this.hidden || muted ? 0 : mixInput('music') ? 0.72 : 0.9 * this.volume; // the mix has its own music fader
      if (force || Math.abs(want - (this.lastWant ?? -1)) > 1e-3) {
        e.master.gain.setTargetAtTime(want, c.currentTime, 0.08);
        this.lastWant = want;
      }
    },
    pump() {
      const e = this.eng,
        c = this.c;
      if (!e) return;
      this.levels(false);
      const w = this.waiting;
      if (w && Bank.has(w.song.core[w.song.plays % w.song.nvar])) this.play(w.song, w.fade);
      // a song waits for its instruments, so its opening is never played by half a band (the later singers may still be tuning)
      if (!this.manual)
        for (const p of e.players)
          if (p.step === 0 && !Bank.has(p.song.core[p.v0]) && c.currentTime + 0.1 > p.t0) {
            p.t0 = c.currentTime + 0.1;
            e.mixTo(p, c.currentTime, [p.t0, 1]);
          }
      e.pump(c.currentTime, c.currentTime + LOOKAHEAD, (p, t) => this.onBar(p, t));
      if (G.Recordings) G.Recordings.tick(this);
      if (!e.players.length && this.timer && this.phase === 'off') {
        clearInterval(this.timer);
        this.timer = null;
      }
    },
    // At each bar line of the current song: hand over to a pending season's song.
    onBar(p, t) {
      if (
        p !== this.cur ||
        !this.pending ||
        t < this.pendingFrom ||
        (!this.manual && !Bank.has(this.pending.core[this.pending.plays % this.pending.nvar]))
      )
        return true;
      const song = this.pending;
      this.pending = null;
      Bank.prepare(song, this.manual);
      const q = this.eng.addPlayer(song, t, this.stemTargets(), 0, p.song.key);
      this.eng.stopPlayer(p, t, 1.2, this.c.currentTime);
      this.cur = q;
      this.song = song;
      return false;
    },
    // The stem levels wanted now: the phase, then what danger and hush make of it.
    stemTargets() {
      let lv = PHASES[this.phaseName()] || PHASES.build;
      if (this.mode !== 'game') return lv;
      const fight = this.phase === 'wave' || this.phase === 'boss';
      if (this.hush)
        lv = Object.assign({}, lv, {
          base: 0.85,
          drift: 0.75,
          rhythm: 0,
          melody: 0.35,
          counter: 0,
          tension: 0,
          drums: 0,
          shadow: 0,
        });
      else if (this.danger && (fight || this.phase === 'build'))
        lv = Object.assign({}, lv, {
          melody: lv.melody * 0.8,
          counter: 0,
          rhythm: lv.rhythm * 0.8,
          drums: lv.drums * 0.7,
          shadow: fight ? 1 : 0.6,
        });
      return lv;
    },
    phaseName() {
      if (this.phase === 'wave') return ['wave', 'waveMid', 'waveHi', 'wavePeak'][this.press];
      if (this.phase === 'boss') return ['boss', 'boss2', 'boss3'][this.bossStage - 1];
      return this.phase;
    },
    keyFor(season, island = this.island) {
      return Score.keyFor(island, season);
    },
    currentKey() {
      return (
        (G.Recordings && G.Recordings.key) ||
        (this.pending && this.pending.key) ||
        (this.cur && this.cur.song.key) ||
        sceneKeys[this.mode] ||
        this.keyFor(this.season)
      );
    },

    // Starts a song, or hands over to it: the old one fades over `fade` seconds from its next beat, the new one opens
    // as it goes.
    play(song, fade) {
      this.song = song;
      if (!this.ensure()) return null;
      Bank.prepare(song, this.manual);
      const e = this.eng,
        now = this.c.currentTime,
        old = this.cur;
      if (!this.timer && !this.manual) this.timer = setInterval(() => this.pump(), 25);
      this.pending = null;
      this.waiting = null;
      if (old && old.song === song && old.stopAt === Infinity) return old;
      if (old && !this.manual && !Bank.has(song.core[song.plays % song.nvar])) {
        this.waiting = { song, fade };
        return null;
      } // the old song plays on until the new one's band is in tune
      let t = now + 0.05;
      if (old) t = quantizeStinger(now + 0.1, old.t0, old.stepDur * old.song.beat, 1.4);
      const p = e.addPlayer(song, old ? t + fade * 0.35 : t, this.stemTargets(), old ? fade * 0.4 : 0.8);
      if (old) e.stopPlayer(old, t, fade * 0.7, now);
      e.loopTo(now, [Math.max(t, now + 0.05), 1]);
      this.cur = p;
      this.levels(true);
      return p;
    },
    // Where we are: 'title', 'chart' (the sea chart), 'story' (dialogue), 'codex', 'finale' (the King's light comes
    // back), or 'game' (back to the island's song and the phase it was in). Unknown names are left alone.
    setScene(name) {
      if (name === 'game') {
        if (this.mode !== 'game') this.enterGame({ season: this.season, phase: this.gamePhase || 'build' });
        return true;
      }
      const key = sceneKeys[name];
      if (!key) return false;
      if (this.mode === name && this.cur && this.cur.stopAt === Infinity) return true;
      if (this.mode === 'game') this.gamePhase = this.phase === 'wave' || this.phase === 'boss' ? 'wave' : 'build';
      this.mode = name;
      this.phase = name;
      this.boss = null;
      this.hush = false;
      this.play(songFor(key), 1.5);
      if (name === 'story' && this.eng)
        Bank.need(
          Object.values(MOTIFS).map((m) => VOICE[m.inst].bank),
          this.manual,
        );
      if (G.Ambience && G.Ambience.setScene) G.Ambience.setScene(name);
      return true;
    },
    // Title and attract mode: the Keeper's theme in full (it starts sounding on the first gesture).
    playTitle() {
      this.setScene('title');
    },
    // A run begins: the season's song for the island, handed over from the title, or kept playing across a restart.
    // opts: season, phase, island (default Run.biome, then Run.island, then hearthrock).
    enterGame(opts = {}) {
      this.mode = 'game';
      if (G.Ambience && G.Ambience.setScene) G.Ambience.setScene('game');
      if (opts.season !== undefined) this.season = opts.season;
      this.island = Score.biomeOf(opts.island || (G.Run && (G.Run.biome || G.Run.island)));
      this.phase = opts.phase || 'build';
      this.press = 0;
      this.boss = null;
      this.bossStage = 1;
      this.hush = false;
      this.danger = false;
      this.busyUntil = 0;
      this.busyPrio = 0;
      this.busySoft = 0;
      const song = songFor(this.keyFor(this.season)),
        cur = this.cur;
      if (cur && cur.stopAt === Infinity && cur.song !== song && !cur.song.key.scene && this.eng) {
        this.queueSong(song);
        this.applyStems();
      } else if (cur && cur.song === song && cur.stopAt === Infinity) {
        this.pending = null;
        if (this.eng) {
          const now = this.c.currentTime;
          this.eng.loopTo(now, [now + 0.6, 1]);
          this.eng.mixTo(cur, now, [now + 0.6, 1]);
        }
        this.applyStems();
      } else this.play(song, 1.5);
      this.song = song;
      if (this.eng && !this.manual) {
        // the instruments of the next season and of this island's boss, while there is time
        Bank.prepare(songFor(this.keyFor(this.season + 1)));
        const boss =
          { saltmarsh: 'tidemother', cinderpeak: 'kiln', thornwood: 'briar', throne: 'king' }[this.island] || 'warden';
        Bank.need(songFor(bossKey(boss, song.key)).banks);
      }
      return song;
    },
    // Legacy entry points.
    start() {
      return this.enterGame({ season: this.season });
    },
    setLevel() {
      /* the director drives phases and intensity now */
    },
    stop() {
      this.phase = 'off';
      this.pending = null;
      if (!this.eng) return;
      const now = this.c.currentTime;
      for (const p of this.eng.players) this.eng.stopPlayer(p, now + 0.02, 1.2);
      this.cur = null;
    },
    // Season turn: the new key starts on the next bar line; the old song recedes until then.
    setSeason(season) {
      this.season = season;
      if (this.mode !== 'game') return;
      const song = songFor(this.keyFor(season));
      if (this.boss) return; // the boss's song goes on; endBoss brings the new season in
      this.song = song;
      if (!this.eng || !this.cur) return;
      Bank.prepare(song, this.manual);
      if (!this.manual) Bank.prepare(songFor(this.keyFor(season + 1)));
      if (this.cur.song === song) {
        this.unqueue();
        return;
      }
      this.queueSong(song);
    },
    // A boss walks in: its own song takes over on the next bar line, on the same tonic. id: warden, tidemother, kiln,
    // briar, king; without one, the island's.
    setBoss(id) {
      if (this.mode !== 'game') return;
      const key = bossKey(
        id ||
          { saltmarsh: 'tidemother', cinderpeak: 'kiln', thornwood: 'briar', throne: 'king' }[this.island] ||
          'warden',
        this.keyFor(this.season),
      );
      this.boss = key.boss;
      this.bossStage = 1;
      this.phase = 'boss';
      const song = songFor(key);
      this.song = song;
      if (!this.eng || !this.cur) return;
      Bank.prepare(song, this.manual);
      if (this.cur.song !== song) this.queueSong(song);
      else this.unqueue();
      this.applyStems();
    },
    // The boss changes phase: 1, 2 or 3. More of the band joins on the next bar line; in the third the shadow does.
    setBossStage(n) {
      if (this.phase !== 'boss') return;
      n = clamp(Math.round(n) || 1, 1, 3);
      if (n === this.bossStage) return;
      this.bossStage = n;
      this.applyStems(null, 1);
    },
    // The boss is gone: back to the island's song on the next bar line.
    endBoss(phase = 'wave') {
      if (!this.boss && this.phase !== 'boss') return;
      this.boss = null;
      this.bossStage = 1;
      this.phase = phase;
      const song = songFor(this.keyFor(this.season));
      this.song = song;
      if (!this.eng || !this.cur) return;
      Bank.prepare(song, this.manual);
      if (this.cur.song !== song) this.queueSong(song);
      else this.unqueue();
      this.applyStems();
    },
    // The keep is nearly lost: the band thins and the King's motif walks underneath.
    setDanger(on) {
      on = !!on;
      if (on !== this.danger) {
        this.danger = on;
        if (this.mode === 'game') this.applyStems();
      }
    },
    // A choice is open (boons): the groove leaves within a bar and the calm figure and a held breath remain.
    setHush(on) {
      on = !!on;
      if (on === this.hush || this.mode !== 'game') return;
      this.hush = on;
      if (!this.eng || !this.cur) return;
      const p = this.cur,
        now = this.c.currentTime,
        beat = p.stepDur * p.song.beat;
      this.applyStems(p.t0 + Math.ceil((now + 0.02 - p.t0) / beat) * beat, on ? 0.5 : 1);
    },
    // A cast member's calling card (wren, bram, isolde, cinder, tamsin, moss, lumen, king, lantern), in the key of
    // whatever is playing. Returns its start time, or null.
    motif(name) {
      return this.stinger('motif:' + name, { dip: 0.7 });
    },
    // The song that was about to be replaced stays after all: it comes back up.
    unqueue() {
      if (!this.pending) return;
      const now = this.c.currentTime;
      this.pending = null;
      this.eng.mixTo(this.cur, now, [now + 0.6, 1]);
    },
    queueSong(song) {
      const p = this.cur,
        now = this.c.currentTime;
      this.pending = song;
      this.waiting = null;
      this.pendingFrom = now;
      const tBar = p.t0 + Math.ceil(p.step / p.spb) * p.spb * p.stepDur; // the next bar line not yet scheduled
      // breathe out under the change, so the old key does not clash with a stinger in the new one
      if (tBar - now > 0.4) this.eng.mixTo(p, now, [tBar, 0.45]);
    },
    // 'build', 'wave', 'boss' (or use setBoss), 'victory', 'defeat'.
    setPhase(phase) {
      if (phase === this.phase || this.mode !== 'game') return;
      if (phase === 'boss') return this.setBoss();
      if (this.boss) {
        this.endBoss(phase);
        return;
      }
      const p = this.cur,
        calm = this.phase === 'build';
      this.phase = phase;
      if (this.eng && p && calm && phase === 'wave' && !this.pending && !(G.Recordings && G.Recordings.now)) {
        const now = this.c.currentTime;
        this.eng.fill(p, now, nextBarTime(p.t0, p.stepDur * p.spb, now));
      }
      if (phase === 'build') this.press = 0;
      this.applyStems();
    },
    // Intensity 0..1 (smoothed by the director). In a wave it brings in the counter-melody, then the tension stem, then
    // the frame drum, each with hysteresis, and it opens the top lowpass from 3.6 kHz toward 4.6 kHz (more only sharpens the plucks).
    setIntensity(I) {
      this.I = clamp(I, 0, 1);
      const on = [0.15, 0.35, 0.62],
        off = [0.09, 0.27, 0.52];
      let n = this.press;
      while (n < 3 && this.I >= on[n]) n++;
      while (n > 0 && this.I < off[n - 1]) n--;
      if (n !== this.press) {
        this.press = n;
        if (this.phase === 'wave') this.applyStems();
      }
      if (this.eng) {
        const fight = this.phase === 'wave' || this.phase === 'boss';
        const want = fight ? (this.danger ? 3400 : 3600) + 1000 * this.I : 3600;
        if (Math.abs(want - (this.topWant || 0)) > 120) {
          this.topWant = want;
          this.eng.top.frequency.setTargetAtTime(want, this.c.currentTime, 0.6);
        }
        // The low strings and drums of a fight would make it duller than the quiet before it. So the low middle makes
        // room and the tune comes forward: at once a little, and more the thicker the fight.
        const lift = !fight ? 0 : this.phase === 'boss' ? 0.6 + 0.2 * (this.bossStage - 1) : 0.4 + 0.6 * this.I;
        if (Math.abs(lift - (this.liftWant || 0)) > 0.04) {
          this.liftWant = lift;
          this.eng.lift(lift, this.c.currentTime);
        }
      }
    },
    applyStems(at, bars) {
      if (!this.eng || !this.cur || !PHASES[this.phaseName()]) return;
      const now = this.c.currentTime,
        lv = this.stemTargets();
      for (const s of STEMS) this.eng.setStem(this.cur, s, lv[s], now, at, bars);
    },
    // Pause depth: 1 paused (-8 dB, lowpass 900 Hz), 0.5 a menu over the game (-3 dB, 2.5 kHz), 0 playing.
    setPaused(depth) {
      depth = typeof depth === 'boolean' ? (depth ? 1 : 0) : clamp(depth || 0, 0, 1);
      if (depth === this.pauseDepth) return;
      this.pauseDepth = depth;
      if (!this.eng) return;
      const now = this.c.currentTime;
      const tc = depth ? 0.08 : 0.3; // it closes at once and opens like a door, not a jump
      const f = depth >= 1 ? 900 : depth > 0 ? 2500 : 16000,
        g = depth >= 1 ? Math.pow(10, -8 / 20) : depth > 0 ? Math.pow(10, -3 / 20) : 1;
      this.eng.pauseLp.frequency.setTargetAtTime(f, now, tc);
      this.eng.pauseGain.gain.setTargetAtTime(g, now, tc);
    },
    // Legacy: a short dip under a loud one-shot.
    duck(ms) {
      if (!this.eng) return;
      const now = this.c.currentTime,
        end = now + (ms || 600) / 1000;
      if (now < this.busySoft) return; // a stinger is already holding the loop down
      this.eng.loopTo(now, [now + 0.08, 0.6, end, 0.6, end + 0.6, 1]);
    },
    // A stinger, in key, on the next beat (at most 250 ms away). A lower-priority stinger never talks over a
    // higher one; a higher one waits for the end of the current one's main phrase. Returns its start time.
    stinger(kind, opts = {}) {
      this.recent.push(kind);
      if (this.recent.length > 8) this.recent.shift();
      const cast = kind.startsWith('motif:');
      if (!this.eng || !this.cur || this.attract || this.mode === 'title' || (this.mode !== 'game' && !cast))
        return null;
      const prio = STINGER_PRIO[kind] || 1,
        now = this.c.currentTime,
        p = this.cur;
      if (now < this.busySoft && prio < this.busyPrio) return null;
      const key = this.currentKey(),
        beat = p.stepDur * 4,
        grid = p.song.beat === 6 ? p.stepDur * 2 : beat; // in 6/8 it may enter on any eighth
      let t = quantizeStinger(now, p.t0, grid);
      if (now < this.busySoft && prio >= this.busyPrio && prio > 1)
        t = quantizeStinger(this.busySoft - 0.03, p.t0, grid);
      const sc = stingerScore(kind, key);
      if (cast) Bank.need([sc.mbank], this.manual);
      this.eng.playScore(sc, t, beat);
      // the loop steps back while the stinger speaks (-4 dB), then returns over two beats
      const dip = opts.dip !== undefined ? opts.dip : 0.63,
        tm = t + sc.main * beat;
      this.eng.loopTo(now, [t + 0.05, dip, tm, dip, tm + beat * 2, 1]);
      this.busySoft = tm;
      this.busyUntil = t + sc.len * beat;
      this.busyPrio = prio;
      return t;
    },
    // The end of a run: the loop steps aside for the victory or defeat stinger, then resolves softly under the end screen.
    endRun(won) {
      if (this.mode !== 'game') return;
      if (this.boss) this.endBoss(won ? 'victory' : 'defeat');
      this.phase = won ? 'victory' : 'defeat';
      this.press = 0;
      this.hush = false;
      this.danger = false;
      const t = this.stinger(won ? 'victory' : 'defeat', { dip: 0.08 });
      // the groove leaves under the stinger; the soft resolve bed is there when the loop comes back
      if (t === null || !this.cur) this.applyStems();
      else this.applyStems(t, 1);
    },
    handlesStingers() {
      return !!(this.eng && this.cur && this.mode === 'game');
    },
    // Pitch classes of the current key, and of the chord sounding now (for in-key sound effects).
    scalePcs() {
      return keyPcs(this.currentKey());
    },
    chordPcs() {
      const p = this.cur;
      if (!p || !this.c || (G.Recordings && G.Recordings.key)) return triadPcsCached(this.currentKey());
      const w = this.eng.where(p, Math.max(0, Math.floor((this.c.currentTime - p.t0) / p.stepDur)));
      return w ? chordAt(w.bar, w.pos).pcs : p.pivot.pcs;
    },
    state() {
      const p = this.cur,
        stems = {};
      if (p) for (const s of STEMS) stems[s] = p.stems[s].target;
      return {
        mode: this.mode,
        island: this.island,
        boss: this.boss,
        danger: this.danger,
        hush: this.hush,
        phase: this.phaseName(),
        I: this.I,
        key: this.currentKey().id,
        song: this.song && this.song.name,
        stems,
        players: this.eng ? this.eng.players.length : 0,
        baked: this.cur ? Bank.has(this.cur.song.banks) : Bank.done,
      };
    },
  };
  const tonicTriads = new Map();
  function triadPcsCached(key) {
    let t = tonicTriads.get(key.id);
    if (!t) {
      t = Object.freeze(triadPcs(key, 0));
      tonicTriads.set(key.id, t);
    }
    return t;
  }

  // ---------- ?audiotest: offline renders of the music bus, peak and loudness logged to the console ----------
  // ?audiotest=1 logs; ?audiotest=wav also writes each render as a base64 WAV into <pre id="audiotest-..."> (for --dump-dom).
  function wavBase64(buf) {
    const ch = buf.numberOfChannels,
      n = buf.length,
      sr = buf.sampleRate,
      bytes = new Uint8Array(44 + n * ch * 2),
      v = new DataView(bytes.buffer);
    const str = (o, s) => {
      for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
    };
    str(0, 'RIFF');
    v.setUint32(4, 36 + n * ch * 2, true);
    str(8, 'WAVEfmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, ch, true);
    v.setUint32(24, sr, true);
    v.setUint32(28, sr * ch * 2, true);
    v.setUint16(32, ch * 2, true);
    v.setUint16(34, 16, true);
    str(36, 'data');
    v.setUint32(40, n * ch * 2, true);
    const data = [];
    for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++)
      for (let c = 0; c < ch; c++) {
        v.setInt16(o, clamp(data[c][i], -1, 1) * 32767, true);
        o += 2;
      }
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function measure(buf) {
    let pk = 0,
      sum = 0,
      n = 0,
      maxMom = 0;
    const win = Math.floor(buf.sampleRate * 0.4),
      chans = [];
    for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
    let acc = 0,
      cnt = 0;
    for (let i = 0; i < buf.length; i++) {
      let e = 0;
      for (const d of chans) {
        const v = d[i];
        if (Math.abs(v) > pk) pk = Math.abs(v);
        e += v * v;
      }
      e /= chans.length;
      sum += e;
      n++;
      acc += e;
      cnt++;
      if (cnt === win) {
        maxMom = Math.max(maxMom, acc / win);
        acc = 0;
        cnt = 0;
      }
    }
    const db = (x) => (x > 0 ? (20 * Math.log10(x)).toFixed(1) : '-inf');
    return { peak: db(pk), rms: db(Math.sqrt(sum / n)), momentary: db(Math.sqrt(maxMom)), peakLin: pk };
  }
  async function audioTest(mode) {
    const OAC = G.OfflineAudioContext || G.webkitOfflineAudioContext;
    if (!OAC) {
      console.log('[audiotest] no OfflineAudioContext');
      return;
    }
    Bank.start(true);
    const sr = 48000,
      results = [];
    const dump = (name, buf) => {
      if (mode !== 'wav' || typeof document === 'undefined') return;
      const pre = document.createElement('pre');
      pre.id = 'audiotest-' + name;
      pre.style.display = 'none';
      pre.textContent = wavBase64(buf);
      document.body.appendChild(pre);
    };
    const render = async (name, secs, setup) => {
      const oc = new OAC(2, Math.floor(sr * secs), sr);
      const e = new Engine(oc, oc.destination);
      e.master.gain.value = 0.9; // the music bus at full volume, before the master compressor and limiter
      setup(e, oc);
      const buf = await oc.startRendering();
      const m = measure(buf);
      results.push([name, m]);
      console.log(`[audiotest] ${name} peak ${m.peak} dBFS, rms ${m.rms} dBFS, loudest 400 ms ${m.momentary} dBFS`);
      dump(name, buf);
      return m;
    };
    const playPhase = (e, key, phase, secs, stingers) => {
      const song = songFor(key),
        p = e.addPlayer(song, 0.05, PHASES[phase], 0);
      e.top.frequency.value = phase === 'build' || key.scene ? 3600 : 4600;
      e.pump(0, secs, null);
      for (const [kind, at] of stingers || []) {
        // with the loop stepping back under each one, as Music.stinger does
        const beat = p.stepDur * 4,
          sc = stingerScore(kind, key),
          tm = at + sc.main * beat;
        e.playScore(sc, at, beat);
        e.loopTo(at - 0.1, [at + 0.05, 0.63, tm, 0.63, tm + beat * 2, 1]);
      }
    };
    let worst = 0;
    for (const key of [].concat(...Object.values(Score.islandKeys))) {
      const m = await render(`music-${key.id}-full`, 16, (e) =>
        playPhase(e, key, 'full', 16, [
          ['waveStart', 2],
          ['bossSpawn', 6],
          ['flawless', 10],
          ['bossDeath', 13],
        ]),
      );
      worst = Math.max(worst, m.peakLin);
      await render(`music-${key.id}-build`, 12, (e) => playPhase(e, key, 'build', 12));
      await render(`music-${key.id}-wave`, 12, (e) => playPhase(e, key, 'waveHi', 12));
    }
    for (const id in sceneKeys) await render('music-' + id, 16, (e) => playPhase(e, sceneKeys[id], id, 16));
    for (const id in Score.BOSSES)
      await render('boss-' + id, 16, (e) => playPhase(e, bossKey(id, KEYS[1]), 'boss3', 16));
    for (const kind of [
      'waveStart',
      'waveClear',
      'flawless',
      'boonOffer',
      'boon',
      'bossSpawn',
      'bossPhase',
      'bossDeath',
      'victory',
      'defeat',
    ]) {
      await render(`stinger-${kind}`, kind === 'victory' ? 14 : 8, (e) =>
        e.playScore(stingerScore(kind, KEYS[0]), 0.1, 60 / KEYS[0].bpm),
      );
    }
    if (G.Ambience && G.Ambience.renderTest) {
      for (const [name, season, kind] of [
        ['storm', 1, 'storm'],
        ['summer', 2, 'clear'],
        ['winter', 0, 'snow'],
        ['spring-rain', 1, 'rain'],
        ['autumn-wind', 3, 'wind'],
      ]) {
        await render('ambience-' + name, 14, (e, oc) => G.Ambience.renderTest(oc, oc.destination, season, kind, 14));
      }
    }
    const db = 20 * Math.log10(worst || 1e-9);
    console.log(`[audiotest] music bus worst peak ${db.toFixed(1)} dBFS (limit -6): ${db <= -6 ? 'PASS' : 'FAIL'}`);
    if (typeof document !== 'undefined') document.title = 'audiotest done';
    return results;
  }
  Music.audioTest = audioTest;
  if (typeof location !== 'undefined' && /[?&]audiotest/.test(location.search || '') && typeof window !== 'undefined') {
    const mode = /audiotest=wav/.test(location.search) ? 'wav' : 'log';
    window.addEventListener('load', () =>
      setTimeout(() => audioTest(mode).catch((e) => console.log('[audiotest] error ' + e)), 300),
    );
  }

  G.Music = Music;
  G.MusicDSP = {
    SR,
    TAU,
    rng,
    biquad,
    decay,
    fadeIn,
    fadeOut,
    normalize,
    ksString,
    measurePitch,
    schroeder,
    pinkGen,
    pinkFill,
    seamless,
    slicer,
    runAll,
    peakOf,
    hz,
    bufferFor,
  };
  G.MusicCore = {
    MODES: Score.MODES,
    KEYS,
    TITLE_KEY,
    HARM: Score.HARM,
    PHASES,
    STEMS,
    ROLES,
    TRIM,
    STINGER_PRIO,
    Bank,
    Engine,
    keyPcs,
    degMidi,
    triadPcs,
    compose: Score.compose,
    songFor,
    chordAt,
    pivotChord,
    leadVoices: Score.leadVoices,
    stingerScore,
    nextBarTime,
    quantizeStinger,
    stemValue,
    curveAt,
    setCurve,
    voiceLead,
    mixInput,
    sharedContext,
    runAll,
    singNote,
    guitarNote,
    luteNote,
    kalimbaNote,
    malletNote,
    feltNote,
    fluteNote,
    reedNote,
    squeezeNote,
    violNote,
    bowNote,
    harmNote,
    choirNote,
    bassNote,
    muteNote,
    brushTap,
    brushSwish,
    frameDrum,
    clayPot,
  };
})();
