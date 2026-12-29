// Ambience: the island's own sound under the music. Owner: ws/music-ambience.
// Beds (looped, baked once): wind in two wandering bands that follows the game's gusts (W3.wind when the 3D world
// is on), the leaves it stirs, the sea around the island, rain made of drops over a soft bed, a muffled fog and
// snow hush, the river near the camera, and summer crickets. One-shots (baked, played with jitter): slow swells
// that break into foam, distant thunder after lightning, single drops, rustles, a fish in the river, a far bell.
// Birds sing in phrases with a grammar of their own, from a perch: a place left or right, near or far. A bird
// stays on its perch for a few phrases, and sometimes a second one answers from further away. Spring has wood
// pigeons, a cuckoo and a thrush, summer frogs and a hoopoe, autumn a dove, winter an owl.
// Each island has its own air (setBiome): the saltmarsh laps and has a curlew, a bittern and its frogs; cinderpeak
// murmurs and bubbles under an ash wind, with embers ticking; the thornwood is deep leaves, creaking boughs and a far
// woodpecker; the throne is wind through an empty hall and a bell that nobody rings.
// Everything is low and soft: no pure tone above 2 kHz, nothing under 45 Hz.
// Legacy API kept: start(), stop(), setState(season, kind), apply(instant), layers, volume.
// New: setBiome(id), setScene(name) (levels for title, chart, story, codex, finale, game), update(scene) (wind and water from the game), thunder(dist), setPaused(depth), setHidden(h), title(),
// bakeJobs(), renderTest(ctx, dest, season, kind, secs) (used by ?audiotest), state().
(function () {
  'use strict';
  const G = typeof globalThis !== 'undefined' ? globalThis : window;
  const DSP = G.MusicDSP,
    CORE = G.MusicCore;
  const SR = DSP ? DSP.SR : 24000,
    TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ---------- baking ----------
  function peakNorm(x, p) {
    const k = DSP.peakOf(x);
    if (k > 0) for (let i = 0; i < x.length; i++) x[i] *= p / k;
    return x;
  }
  function rmsNorm(x, r) {
    let s = 0;
    for (let i = 0; i < x.length; i++) s += x[i] * x[i];
    const g = Math.min(r / (Math.sqrt(s / x.length) || 1), 0.94 / (DSP.peakOf(x) || 1));
    for (let i = 0; i < x.length; i++) x[i] *= g;
    return x;
  }
  // Smoothed random control signal (about `hz` changes per second), 0..1.
  function slowNoise(n, hz, R, sr) {
    const out = new Float32Array(n),
      step = Math.max(1, Math.round(sr / hz));
    let a = R(),
      b = R();
    for (let i = 0; i < n; i++) {
      const k = i % step;
      if (k === 0 && i) {
        a = b;
        b = R();
      }
      const u = k / step,
        s = u * u * (3 - 2 * u);
      out[i] = a + (b - a) * s;
    }
    return out;
  }
  // Each sound is baked at the lowest rate its band allows (a 300 Hz rumble needs no 24 kHz), which keeps
  // every bake job to a few milliseconds.

  // Beds share one loudness: quiet enough that no noise peak passes 0.95.
  const BED = 0.18;
  // Wind: pink noise, shaped live by two moving bandpass filters (200-900 Hz).
  function* bakeWind(R) {
    const sr = 12000,
      x = DSP.pinkFill(new Float32Array(7 * sr), R);
    yield;
    DSP.biquad(x, 'highpass', 70, 0.7, sr);
    DSP.biquad(x, 'lowpass', 1400, 0.7, sr);
    return { data: rmsNorm(DSP.seamless(x, 1.2, sr), BED), sr };
  }
  // Grains: tiny windowed specks of noise at random times, `rate` a second (leaves, foam, far drops).
  function specks(x, rate, R, sr, lo, hi, amp, env) {
    const n = x.length,
      count = Math.round((rate * n) / sr);
    for (let k = 0; k < count; k++) {
      const at = Math.floor(R() * (n - hi - 1)),
        len = lo + Math.floor(R() * (hi - lo)),
        a = amp * R() * R() * (env ? env(at / n) : 1);
      for (let i = 0; i < len; i++) {
        const u = Math.sin((Math.PI * i) / len);
        x[at + i] += a * u * u * (R() * 2 - 1);
      }
    }
    return x;
  }
  // Rain, one channel: a soft pink bed under hundreds of small drops a second, each a short damped ring at its own
  // pitch (a leaf, a stone, wet earth), a few of them near.
  function* bakeRainChannel(R) {
    const sr = 12000,
      n = 7 * sr,
      x = DSP.pinkFill(new Float32Array(n), R, 0.55);
    DSP.biquad(x, 'lowpass', 1500, 0.6, sr);
    yield;
    for (let k = 0; k < 7 * 260; k++) {
      const at = Math.floor(R() * (n - 220)),
        f = 380 * Math.pow(4.6, R()),
        tau = 0.0016 + 0.003 * R(),
        near = R() < 0.03 ? 2.4 : 1;
      const a = near * (0.05 + 0.2 * R() * R()),
        c2 = 2 * Math.cos((TAU * f) / sr),
        kd = DSP.decay(tau, sr),
        len = Math.min(200, Math.floor(tau * 6 * sr));
      let s1 = 0,
        s2 = -Math.sin((TAU * f) / sr),
        e = a;
      for (let i = 0; i < len; i++) {
        x[at + i] += e * s1 * (i < 14 ? i / 14 : 1) + 0.25 * e * (R() - 0.5);
        const s0 = c2 * s1 - s2;
        s2 = s1;
        s1 = s0;
        e *= kd;
      }
      if (k % 600 === 599) yield;
    }
    DSP.biquad(x, 'highpass', 240, 0.6, sr);
    DSP.biquad(x, 'lowpass', 2300, 0.6, sr);
    yield;
    return { data: rmsNorm(DSP.seamless(x, 1, sr), BED), sr };
  }
  // Leaves in the trees: fine dry specks over a breath of noise. The live gain follows the gusts.
  function* bakeCanopy(R) {
    const sr = 12000,
      n = 6 * sr,
      x = DSP.pinkFill(new Float32Array(n), R, 0.35);
    yield;
    specks(x, 900, R, sr, 10, 46, 1);
    yield;
    DSP.biquad(x, 'highpass', 520, 0.6, sr);
    DSP.biquad(x, 'lowpass', 2100, 0.6, sr);
    return { data: rmsNorm(DSP.seamless(x, 1, sr), BED), sr };
  }
  // The open sea, one channel: a deep, slow wash.
  function* bakeSeaChannel(R) {
    const sr = 6000,
      n = 9 * sr,
      x = DSP.pinkFill(new Float32Array(n), R),
      sw = slowNoise(n, 0.45, R, sr);
    yield;
    for (let i = 0; i < n; i++) x[i] *= 0.45 + 0.55 * sw[i];
    DSP.biquad(x, 'lowpass', 420, 0.5, sr);
    DSP.biquad(x, 'highpass', 105, 0.7, sr);
    return { data: rmsNorm(DSP.seamless(x, 2, sr), BED), sr };
  }
  // One swell on the shore: it gathers, breaks, and drains back through the stones, its foam fizzing out.
  function* bakeSurf(R) {
    const sr = 12000,
      len = 6.4 + 1.2 * R(),
      n = Math.ceil(len * sr),
      body = DSP.pinkFill(new Float32Array(n), R),
      foam = DSP.pinkFill(new Float32Array(n), R, 0.3),
      pk = 0.36 + 0.06 * R();
    yield;
    const rise = (u) => (u < pk ? Math.pow(u / pk, 2.2) : Math.exp(-(u - pk) * 5.5)),
      fizz = (u) =>
        u < pk - 0.05
          ? 0.15 * Math.pow(u / pk, 3)
          : u < pk + 0.05
            ? 0.15 + (u - pk + 0.05) * 8.5
            : Math.exp(-(u - pk - 0.05) * 4.2);
    specks(foam, 1400, R, sr, 6, 30, 1.3);
    yield;
    DSP.biquad(body, 'lowpass', 520, 0.6, sr);
    DSP.biquad(foam, 'highpass', 700, 0.6, sr);
    DSP.biquad(foam, 'lowpass', 2100, 0.6, sr);
    yield;
    const x = body;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      x[i] = body[i] * rise(u) + 0.6 * foam[i] * fizz(u);
    }
    yield;
    DSP.biquad(x, 'highpass', 95, 0.7, sr);
    DSP.fadeIn(x, 0.4, sr);
    DSP.fadeOut(x, 1.5, sr);
    return { data: peakNorm(x, 0.8), sr };
  }
  // The brook, one channel: a soft low wash with bubbles (short rising blips under 1.5 kHz).
  function* bakeBrookChannel(R) {
    const sr = 12000,
      n = 6 * sr,
      x = DSP.pinkFill(new Float32Array(n), R, 0.5),
      kA = DSP.decay(0.002, sr);
    DSP.biquad(x, 'lowpass', 700, 0.6, sr);
    yield;
    for (let k = 0; k < 6 * 26; k++) {
      // each bubble rings as it closes
      const at = Math.floor(R() * (n - 1000)),
        f0 = 300 * Math.pow(3.6, R()),
        len = Math.floor((0.012 + 0.035 * R()) * sr);
      const a = 0.05 + 0.18 * R() * R(),
        kd = DSP.decay(len / sr / 3, sr),
        rise = 0.25 + 0.3 * R(),
        w0 = (TAU * f0) / sr;
      let ph = 0,
        att = 1,
        e = a;
      for (let i = 0; i < len; i++) {
        ph += w0 * (1 + rise * (i / len));
        x[at + i] += (1 - att) * e * Math.sin(ph);
        att *= kA;
        e *= kd;
      }
    }
    DSP.biquad(x, 'highpass', 110, 0.7, sr);
    yield;
    DSP.biquad(x, 'lowpass', 2400, 0.7, sr);
    return { data: rmsNorm(DSP.seamless(x, 1.2, sr), BED), sr };
  }
  // Crickets: narrow noise around fc (not a tone), in soft chirps of two or three pulses.
  function* bakeCrickets(fc, R) {
    const sr = 8000,
      n = 11 * sr,
      x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = R() * 2 - 1;
    yield;
    DSP.biquad(x, 'bandpass', fc, 11, sr);
    yield;
    DSP.biquad(x, 'bandpass', fc, 11, sr);
    const env = new Float32Array(n),
      pulse = Math.round(sr / 26),
      pw = Math.round(pulse * 0.62);
    let t = Math.floor(R() * 0.3 * sr);
    while (t < n) {
      const count = R() < 0.25 ? 2 : 3,
        a = 0.55 + 0.45 * R();
      if (R() < 0.72) {
        for (let k = 0; k < count; k++) {
          for (let i = 0; i < pw && t + k * pulse + i < n; i++) {
            const s = Math.sin((Math.PI * i) / pw);
            env[t + k * pulse + i] = a * s * s;
          }
        }
      }
      t += Math.round((R() < 0.14 ? 1.6 + 1.4 * R() : 0.55 + 0.3 * R()) * sr); // now and then it stops to listen
    }
    for (let i = 0; i < n; i++) x[i] *= env[i];
    return { data: rmsNorm(DSP.seamless(x, 0.6, sr), 0.12), sr };
  }
  // Distant thunder: a dark rolling rumble (lowpass 300 Hz, highpass 45 Hz), peak 0.9.
  function* bakeThunder(R) {
    const sr = 6000,
      n = 8 * sr,
      x = new Float32Array(n);
    let br = 0;
    for (let i = 0; i < n; i++) {
      br = 0.94 * br + 0.3 * (R() * 2 - 1);
      x[i] = br;
    }
    const roll = slowNoise(n, 5, R, sr),
      env = new Float32Array(n),
      kAtt = DSP.decay(0.18, sr);
    yield;
    const bursts = [[0, 1]];
    for (let k = 0, t = 0.4 + 0.6 * R(); k < 5 && t < 5.2; k++, t += 0.5 + 1.1 * R())
      bursts.push([t, (0.4 + 0.5 * R()) * (1 - t / 8)]);
    for (const [b, a] of bursts) {
      // each roll: a soft 0.18 s rise, then a long fall
      const kDec = DSP.decay(1.1 + a, sr);
      let att = 1,
        dec = a;
      for (let i = Math.floor(b * sr); i < n; i++) {
        env[i] += (1 - att) * dec;
        att *= kAtt;
        dec *= kDec;
      }
      yield;
    }
    for (let i = 0; i < n; i++) x[i] *= env[i] * (0.45 + 0.55 * roll[i]);
    yield;
    DSP.biquad(x, 'lowpass', 300, 0.7, sr);
    DSP.biquad(x, 'lowpass', 300, 0.6, sr);
    yield;
    DSP.biquad(x, 'highpass', 45, 0.7, sr);
    DSP.biquad(x, 'highpass', 45, 0.7, sr);
    DSP.fadeIn(x, 0.02, sr);
    DSP.fadeOut(x, 2, sr);
    return { data: peakNorm(x, 0.9), sr };
  }
  // A voiced call: syllables of a soft harmonic tone with a pitch contour and breath.
  // syl: [start s, length s, pitch ratio, slide (how far the pitch moves over the syllable)]; f0 Hz; harm: amplitudes of harmonics 1..n.
  function* bakeCall(len, f0, syl, harm, R, o = {}) {
    const sr = 8000,
      n = Math.ceil(len * sr),
      x = new Float32Array(n);
    const vib = o.vib || 0,
      vw = (TAU * (o.vibRate || 5.5)) / sr,
      glide = o.glide === undefined ? 0.06 : o.glide,
      br = o.breath || 0.04;
    for (const [st, dur, ratio, slide = -0.03] of syl) {
      const i0 = Math.floor(st * sr),
        m = Math.floor(dur * sr),
        att = Math.floor((o.att || 0.04) * sr),
        rel = Math.floor((o.rel || 0.09) * sr);
      const w0 = (TAU * f0 * ratio) / sr;
      let ph = 0;
      for (let i = 0; i < m && i0 + i < n; i++) {
        const u = i / m;
        const fr =
          (1 - glide + glide * Math.sin(Math.PI * Math.min(1, u * 1.6)) + slide * u) * (1 + vib * Math.sin(vw * i));
        ph += w0 * fr;
        let e =
          i < att ? Math.sin((0.5 * Math.PI * i) / att) : i > m - rel ? Math.sin((0.5 * Math.PI * (m - i)) / rel) : 1;
        e *= e;
        let v = 0;
        for (let h = 0; h < harm.length; h++)
          if (f0 * ratio * fr * (h + 1) < 2000) v += harm[h] * Math.sin(ph * (h + 1));
        x[i0 + i] += e * (v + br * (R() * 2 - 1));
      }
      yield;
    }
    DSP.biquad(x, 'lowpass', o.lp || 1800, 0.7, sr);
    DSP.biquad(x, 'highpass', 90, 0.7, sr);
    yield;
    DSP.schroeder(x, o.verb || 0.3, o.size || 1, sr);
    DSP.fadeOut(x, 0.3, sr);
    return { data: peakNorm(x, 0.8), sr };
  }
  function bakePigeon(R, v) {
    const f0 = 330 + 60 * R(),
      A = [
        [0, 0.26, 1],
        [0.34, 0.46, 1.08],
        [0.86, 0.26, 0.97],
        [1.32, 0.22, 1],
        [1.62, 0.3, 0.95],
      ];
    const syl = v === 2 ? A.slice(0, 3) : A;
    return bakeCall(2.6, f0, syl, [1, 0.22, 0.06], R, { glide: 0.07, breath: 0.035, lp: 1600, verb: 0.28 });
  }
  // A cuckoo: a falling third, two to four times (the fifth and the third of spring's key).
  function bakeCuckoo(R, v) {
    const syl = [],
      per = 1.32 + 0.1 * R();
    for (let k = 0; k < 2 + v; k++) syl.push([k * per, 0.2, 1, -0.01], [k * per + 0.33, 0.34, 0.841, -0.015]);
    return bakeCall((syl.length * per) / 2 + 1.4, 587.3, syl, [1, 0.07], R, {
      glide: 0.03,
      breath: 0.03,
      lp: 1300,
      verb: 0.42,
      size: 1.3,
      att: 0.05,
      rel: 0.12,
    });
  }
  // A far thrush: it says each small figure two or three times before it thinks of the next one.
  function bakeThrush(R) {
    const syl = [];
    let t = 0;
    for (let g = 0; g < 3; g++) {
      const fig = Array.from({ length: 2 + Math.floor(R() * 2) }, () => [
          0.07 + 0.1 * R(),
          0.82 + 0.6 * R(),
          (R() - 0.5) * 0.22,
        ]),
        times = 2 + (R() < 0.4 ? 1 : 0);
      for (let k = 0; k < times; k++) {
        for (const [d, r, sl] of fig) {
          syl.push([t, d, r, sl]);
          t += d + 0.045;
        }
        t += 0.14;
      }
      t += 0.45 + 0.4 * R();
    }
    return bakeCall(t + 1.2, 960, syl, [1], R, {
      glide: 0.02,
      breath: 0.02,
      lp: 1500,
      verb: 0.5,
      size: 1.4,
      att: 0.025,
      rel: 0.05,
    });
  }
  // A hoopoe: soft low "oop oop oop", said twice or three times.
  function bakeHoopoe(R, v) {
    const syl = [];
    for (let k = 0; k < 2 + v; k++)
      for (let i = 0; i < 3; i++) syl.push([k * 1.7 + i * 0.21, 0.13, 1 - 0.012 * i, -0.02]);
    return bakeCall((2 + v) * 1.7 + 0.8, 494 + 20 * R(), syl, [1, 0.05], R, {
      glide: 0.05,
      breath: 0.05,
      lp: 1100,
      verb: 0.4,
      size: 1.3,
      att: 0.03,
      rel: 0.06,
    });
  }
  // A dove in autumn: low, long, low, in threes.
  function bakeDove(R, v) {
    const syl = [];
    for (let k = 0; k < 2 + v; k++)
      syl.push([k * 1.6, 0.2, 1], [k * 1.6 + 0.27, 0.5, 1.12], [k * 1.6 + 0.85, 0.2, 0.96]);
    return bakeCall((2 + v) * 1.6 + 0.9, 400 + 30 * R(), syl, [1, 0.16, 0.03], R, {
      glide: 0.05,
      breath: 0.05,
      lp: 1300,
      verb: 0.34,
      att: 0.05,
    });
  }
  // A fish turns in the river: two or three round bubbles.
  function bakePlop(R) {
    const sr = 8000,
      n = Math.ceil(0.9 * sr),
      x = new Float32Array(n);
    let t = 0.01;
    for (let k = 0; k < 2 + Math.floor(R() * 2); k++) {
      const f = (240 + 260 * R()) * (1 + 0.25 * k),
        i0 = Math.floor(t * sr),
        a = 1 / (1 + 0.9 * k),
        kd = DSP.decay(0.035, sr);
      for (let i = 0, ph = 0, e = a; i < 0.2 * sr && i0 + i < n; i++) {
        ph += (TAU * f * (1 + (0.9 * (i / sr)) / 0.1)) / sr;
        x[i0 + i] += e * Math.min(1, i / 40) * Math.sin(ph);
        e *= kd;
      }
      t += 0.05 + 0.09 * R();
    }
    DSP.biquad(x, 'lowpass', 1200, 0.7, sr);
    DSP.schroeder(x, 0.25, 0.9, sr);
    DSP.fadeOut(x, 0.3, sr);
    return { data: peakNorm(x, 0.8), sr };
  }
  function bakeOwl(R, v) {
    const f0 = 360 + 40 * R();
    const syl =
      v === 0
        ? [
            [0, 0.62, 1],
            [1.05, 0.16, 0.96],
            [1.26, 0.16, 0.98],
            [1.5, 0.95, 1.02],
          ]
        : [
            [0, 0.7, 1],
            [1.2, 1.0, 0.97],
          ];
    return bakeCall(3.6, f0, syl, [1, 0.1], R, {
      glide: 0.05,
      vib: 0.012,
      vibRate: 6,
      breath: 0.05,
      lp: 1200,
      verb: 0.42,
      size: 1.2,
      att: 0.07,
      rel: 0.2,
    });
  }
  // A frog: a few short croaks, each a train of damped resonances (low and woody).
  function bakeFrog(R) {
    const sr = 8000,
      n = Math.ceil(1.7 * sr),
      x = new Float32Array(n);
    const F1 = 380 + 160 * R(),
      F2 = 900 + 300 * R(),
      rate = 24 + 14 * R(),
      k1 = DSP.decay(0.006, sr),
      k2 = DSP.decay(0.0035, sr);
    const w1 = (TAU * F1) / sr,
      w2 = (TAU * F2) / sr,
      attN = Math.round(0.002 * sr),
      ring = Math.round(0.03 * sr);
    let t = 0.05;
    const croaks = 2 + Math.floor(R() * 3);
    for (let c = 0; c < croaks && t < 1.4; c++) {
      const dur = 0.12 + 0.12 * R(),
        amp = 0.7 + 0.3 * R();
      for (let pt = 0; pt < dur; pt += 1 / rate) {
        const i0 = Math.floor((t + pt) * sr),
          env = Math.sin((Math.PI * pt) / dur) * amp;
        let e1 = env,
          e2 = 0.35 * env;
        for (let i = 0; i < ring && i0 + i < n; i++) {
          const a = i < attN ? i / attN : 1; // 2 ms attack
          x[i0 + i] += a * (e1 * Math.sin(w1 * i) + e2 * Math.sin(w2 * i));
          e1 *= k1;
          e2 *= k2;
        }
      }
      t += dur + 0.1 + 0.22 * R();
    }
    DSP.biquad(x, 'lowpass', 1800, 0.7, sr);
    DSP.biquad(x, 'highpass', 100, 0.7, sr);
    DSP.schroeder(x, 0.18, 0.8, sr);
    return { data: peakNorm(x, 0.8), sr };
  }
  // Leaves: a swell of fine dry crackle (mid band, never hissy).
  function* bakeRustle(R) {
    const sr = 12000,
      n = Math.ceil(1.8 * sr),
      x = DSP.pinkFill(new Float32Array(n), R, 0.25),
      env = new Float32Array(n),
      kd = DSP.decay(0.45, sr);
    yield;
    let e = 1;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      env[i] = t < 0.5 ? Math.sin(Math.PI * t) : (e *= kd);
    }
    for (let i = 0; i < n; i++) x[i] *= env[i];
    for (let k = 0; k < 220; k++) {
      const at = Math.floor(R() * (n - 60)),
        len = 10 + Math.floor(R() * 40),
        a = (0.2 + 0.8 * R()) * env[at];
      for (let i = 0; i < len; i++) x[at + i] += a * (R() * 2 - 1) * (1 - i / len);
    }
    DSP.biquad(x, 'highpass', 600, 0.7, sr);
    DSP.biquad(x, 'lowpass', 3200, 0.7, sr);
    DSP.fadeIn(x, 0.05, sr);
    DSP.fadeOut(x, 0.3, sr);
    return { data: peakNorm(x, 0.7), sr };
  }
  // A far bell (G3 or A3 strike), inharmonic partials under 600 Hz and a long room.
  function* bakeBell(R, v) {
    const sr = 8000,
      f = v === 0 ? 196 : 220,
      n = Math.ceil(6 * sr),
      x = new Float32Array(n);
    const P = [
      [0.5, 0.35, 5.5],
      [1, 1, 3.6],
      [1.19, 0.5, 2.4],
      [1.5, 0.25, 1.8],
      [2, 0.32, 1.5],
      [2.52, 0.1, 0.9],
    ];
    const ka = DSP.decay(0.003, sr);
    for (const [r, a, tau] of P) {
      const w = (TAU * f * r * (1 + 0.002 * (R() - 0.5))) / sr,
        k = DSP.decay(tau, sr),
        c2 = 2 * Math.cos(w);
      let e = a,
        att = 1,
        s1 = 0,
        s2 = -Math.sin(w); // sine by recurrence: s[i] = 2 cos(w) s[i-1] - s[i-2]
      for (let i = 0; i < n; i++) {
        const s0 = c2 * s1 - s2;
        s2 = s1;
        s1 = s0;
        x[i] += (1 - att) * e * s2;
        e *= k;
        att *= ka;
      }
      yield;
    }
    DSP.biquad(x, 'lowpass', 1500, 0.7, sr);
    DSP.schroeder(x, 0.4, 1.3, sr);
    DSP.fadeOut(x, 1, sr);
    return { data: peakNorm(x, 0.8), sr, midi: v === 0 ? 55 : 57 };
  }
  // A single near drop: on water (a round, rising plink) or on a leaf (a soft tap).
  function bakeDrop(R, leaf) {
    const sr = 12000,
      n = Math.ceil(0.14 * sr),
      x = new Float32Array(n),
      f0 = leaf ? 260 + 260 * R() : 480 + 620 * R(),
      kd = DSP.decay(leaf ? 0.011 : 0.022, sr);
    let ph = 0,
      e = 1,
      lp = 0;
    for (let i = 0; i < n; i++) {
      ph += (TAU * f0 * (1 + (leaf ? -0.2 : 0.5) * (i / n))) / sr;
      lp += 0.3 * (R() * 2 - 1 - lp);
      x[i] = e * Math.min(1, i / 40) * (Math.sin(ph) * (leaf ? 0.7 : 1) + (leaf ? 0.9 : 0.12) * lp);
      e *= kd;
    }
    DSP.biquad(x, 'lowpass', 1900, 0.7, sr);
    DSP.fadeOut(x, 0.03, sr);
    return { data: peakNorm(x, 0.8), sr };
  }

  // ---------- the islands' own sounds ----------
  // Water lapping in the reeds, one channel: slow small slaps, each a dark wash with a few round bubbles in it.
  function* bakeLapChannel(R) {
    const sr = 8000,
      n = 11 * sr,
      x = DSP.pinkFill(new Float32Array(n), R, 0.8),
      env = new Float32Array(n),
      kA = DSP.decay(0.09, sr);
    yield;
    for (let t = 0; t < n; t += Math.floor((0.7 + 1.1 * R()) * sr)) {
      const a = 0.4 + 0.6 * R(),
        kd = DSP.decay(0.22 + 0.3 * R(), sr);
      for (let i = 0, up = 1, e = a; i < 1.6 * sr && t + i < n; i++) {
        env[t + i] += (1 - up) * e;
        up *= kA;
        e *= kd;
      }
      for (let b = 0; b < 3; b++) {
        const at = t + Math.floor((0.05 + 0.5 * R()) * sr),
          w = (TAU * (230 + 330 * R())) / sr,
          k = DSP.decay(0.025, sr);
        for (let i = 0, ph = 0, e = 0.5 * a * R(); i < 900 && at + i < n; i++) {
          ph += w * (1 + i / 1500);
          x[at + i] += (e * Math.min(1, i / 30) * Math.sin(ph)) / (0.3 + env[at + i]);
          e *= k;
        }
      }
    }
    yield;
    for (let i = 0; i < n; i++) x[i] *= 0.12 + env[i];
    DSP.biquad(x, 'lowpass', 900, 0.6, sr);
    DSP.biquad(x, 'highpass', 130, 0.7, sr);
    return { data: rmsNorm(DSP.seamless(x, 1.5, sr), BED), sr };
  }
  // The lava's murmur, one channel: dark noise that heaves, and fat slow bubbles.
  function* bakeLavaChannel(R) {
    const sr = 6000,
      n = 12 * sr,
      x = DSP.pinkFill(new Float32Array(n), R),
      sw = slowNoise(n, 0.7, R, sr);
    DSP.biquad(x, 'lowpass', 260, 0.7, sr);
    yield;
    for (let i = 0; i < n; i++) x[i] *= 0.3 + 0.7 * sw[i] * sw[i];
    for (let k = 0; k < 30; k++) {
      const at = Math.floor(R() * (n - 2400)),
        w = (TAU * (95 + 90 * R())) / sr,
        kd = DSP.decay(0.05 + 0.05 * R(), sr),
        a = 0.12 + 0.2 * R();
      for (let i = 0, ph = 0, e = a; i < 2000; i++) {
        ph += w * (1 + 0.8 * (i / 2000));
        x[at + i] += e * Math.min(1, i / 120) * Math.sin(ph);
        e *= kd;
      }
    }
    yield;
    DSP.biquad(x, 'highpass', 75, 0.7, sr);
    DSP.biquad(x, 'highpass', 65, 0.7, sr);
    return { data: rmsNorm(DSP.seamless(x, 2, sr), BED), sr };
  }
  // Wind through an empty hall, one channel: noise ringing softly in the room's own notes (a fifth and an octave), never
  // at the same strength twice.
  function* bakeHallChannel(R) {
    const sr = 6000,
      n = 14 * sr,
      out = new Float32Array(n);
    for (const [f, a, q] of [
      [147, 1, 9],
      [220, 0.8, 11],
      [294, 0.45, 12],
      [440, 0.2, 12],
    ]) {
      const x = new Float32Array(n),
        sw = slowNoise(n, 0.28, R, sr);
      for (let i = 0; i < n; i++) x[i] = R() * 2 - 1;
      DSP.biquad(x, 'bandpass', f * (0.99 + 0.02 * R()), q, sr);
      DSP.biquad(x, 'bandpass', f, q * 0.5, sr);
      yield;
      rmsNorm(x, 0.2);
      for (let i = 0; i < n; i++) out[i] += a * x[i] * (0.15 + 0.85 * sw[i] * sw[i]);
      yield;
    }
    DSP.biquad(out, 'highpass', 95, 0.7, sr);
    return { data: rmsNorm(DSP.seamless(out, 2.5, sr), BED), sr };
  }
  // A curlew far over the flats: slow rising notes that run together into a bubbling fall.
  function bakeCurlew(R, v) {
    const syl = [];
    let t = 0;
    for (let k = 0; k < 2 + (v % 2); k++) {
      syl.push([t, 0.55, 0.86 + 0.02 * k, 0.26]);
      t += 0.85 + 0.2 * R();
    }
    for (let k = 0; k < 7; k++) {
      syl.push([t, 0.13, 1.14 - 0.035 * k, 0.1]);
      t += 0.17 + 0.012 * k;
    }
    return bakeCall(t + 1.4, 690 + 40 * R(), syl, [1, 0.08], R, {
      glide: 0.03,
      breath: 0.025,
      lp: 1250,
      verb: 0.5,
      size: 1.4,
      att: 0.05,
      rel: 0.05,
    });
  }
  // A bittern: breath across the mouth of a bottle, two or three times.
  function bakeBittern(R, v) {
    const syl = [];
    for (let k = 0; k < 2 + v; k++) syl.push([k * 1.9, 0.16, 0.94, 0.02], [k * 1.9 + 0.24, 0.8, 1, -0.02]);
    return bakeCall((2 + v) * 1.9 + 0.8, 168 + 8 * R(), syl, [1, 0.16, 0.05], R, {
      glide: 0.08,
      breath: 0.12,
      lp: 520,
      verb: 0.35,
      size: 1.2,
      att: 0.09,
      rel: 0.25,
    });
  }
  // A nightjar would be a drill; this is the soft double note of a scops owl, one every few seconds.
  function bakeScops(R) {
    const syl = [0, 2.7, 5.4].map((t) => [t + 0.2 * R(), 0.22, 1, -0.02]);
    return bakeCall(7, 640 + 30 * R(), syl, [1, 0.05], R, {
      glide: 0.05,
      breath: 0.03,
      lp: 1100,
      verb: 0.55,
      size: 1.4,
      att: 0.05,
      rel: 0.1,
    });
  }
  // Boughs leaning on each other: a slow stick-slip groan through a wooden body.
  function* bakeCreak(R) {
    const sr = 8000,
      len = 1.3 + 0.9 * R(),
      n = Math.ceil((len + 0.8) * sr),
      x = new Float32Array(n),
      f = [210 + 60 * R(), 380 + 90 * R(), 720 + 120 * R()];
    for (let t = 0.05, r0 = 15 + 8 * R(), up = R() < 0.5 ? 1 : -1; t < len;) {
      const u = t / len,
        a = Math.pow(Math.sin(Math.PI * u), 1.5) * (0.6 + 0.4 * R()),
        i0 = Math.floor(t * sr);
      for (let k = 0; k < 24 && i0 + k < n; k++)
        x[i0 + k] += a * Math.sin((Math.PI * k) / 24) * (0.7 + 0.3 * (R() * 2 - 1));
      t += (1 + 0.18 * (R() - 0.5)) / (r0 * (1 + 0.9 * up * (u - 0.5) + Math.sin(Math.PI * u)));
    }
    yield;
    const y = new Float32Array(n);
    f.forEach((fr, i) => {
      const z = x.slice();
      DSP.biquad(z, 'bandpass', fr, 7, sr);
      for (let k = 0; k < n; k++) y[k] += z[k] * [1, 0.7, 0.25][i];
    });
    DSP.biquad(y, 'lowpass', 1100, 0.7, sr);
    DSP.biquad(y, 'highpass', 120, 0.7, sr);
    yield;
    DSP.schroeder(y, 0.3, 1.2, sr);
    DSP.fadeOut(y, 0.4, sr);
    return { data: peakNorm(y, 0.7), sr };
  }
  // A woodpecker a long way off: a short roll on a hollow trunk that runs away and fades.
  function bakePecker(R) {
    const sr = 8000,
      n = Math.ceil(2.2 * sr),
      x = new Float32Array(n),
      f = 520 + 160 * R(),
      hits = 9 + Math.floor(5 * R()),
      k1 = DSP.decay(0.012, sr);
    for (let h = 0, t = 0.05; h < hits; h++, t += 0.066 - 0.0022 * h) {
      const i0 = Math.floor(t * sr),
        a = Math.sin((Math.PI * (h + 1.5)) / (hits + 2));
      for (let i = 0, e = a; i < 500; i++) {
        x[i0 + i] +=
          e * Math.min(1, i / 20) * (Math.sin((TAU * f * i) / sr) + 0.4 * Math.sin((TAU * f * 1.62 * i) / sr));
        e *= k1;
      }
    }
    DSP.biquad(x, 'lowpass', 1200, 0.7, sr);
    DSP.schroeder(x, 0.55, 1.4, sr);
    DSP.fadeOut(x, 0.4, sr);
    return { data: peakNorm(x, 0.7), sr };
  }
  // One thick bubble of lava, opening and closing.
  function bakeBlob(R) {
    const sr = 6000,
      n = Math.ceil(0.9 * sr),
      x = new Float32Array(n),
      f = 105 + 60 * R(),
      kd = DSP.decay(0.09, sr);
    for (let i = 0, ph = 0, e = 1, lp = 0; i < n; i++) {
      ph += (TAU * f * (0.8 + 1.1 * (i / n))) / sr;
      lp += 0.12 * (R() * 2 - 1 - lp);
      x[i] = e * Math.min(1, i / 180) * (Math.sin(ph) + 0.8 * lp);
      e *= kd;
    }
    DSP.biquad(x, 'lowpass', 520, 0.7, sr);
    DSP.biquad(x, 'highpass', 75, 0.7, sr);
    DSP.schroeder(x, 0.25, 1, sr);
    DSP.fadeOut(x, 0.2, sr);
    return { data: peakNorm(x, 0.8), sr };
  }
  // Embers cooling: a handful of soft ticks.
  function bakeEmber(R) {
    const sr = 12000,
      n = Math.ceil(1.1 * sr),
      x = new Float32Array(n);
    for (let k = 0, t = 0.02; k < 4 + 5 * R(); k++, t += 0.04 + 0.2 * R() * R()) {
      const i0 = Math.floor(t * sr),
        w = (TAU * (500 + 900 * R())) / sr,
        kd = DSP.decay(0.005 + 0.006 * R(), sr),
        a = 0.3 + 0.7 * R();
      for (let i = 0, e = a; i < 400 && i0 + i < n; i++) {
        x[i0 + i] += e * Math.min(1, i / 26) * (Math.sin(w * i) + 0.5 * (R() * 2 - 1));
        e *= kd;
      }
    }
    DSP.biquad(x, 'lowpass', 1800, 0.7, sr);
    DSP.schroeder(x, 0.2, 0.8, sr);
    DSP.fadeOut(x, 0.2, sr);
    return { data: peakNorm(x, 0.7), sr };
  }

  // The islands. Multipliers on the shared beds; bed: the island's own loop and its level; singers as in SINGERS (null:
  // the season's); shots: [name, shortest and longest gap (s), only when it is windy].
  const BIOMES = {
    hearthrock: { wind: 1, canopy: 1, sea: 1, water: 1, crickets: 1, singers: null, shots: [] },
    saltmarsh: {
      wind: 0.95,
      canopy: 0.55,
      sea: 0.8,
      water: 0.9,
      crickets: 0.8,
      bed: 'lap',
      level: 0.062,
      shots: [['rustle', 14, 30, 0.5]],
      singers: [
        [['curlew', 20, 42, 0.2, 0.5, 1]],
        [
          ['curlew', 18, 38, 0.3, 0.4, 1],
          ['frog', 13, 28, 0.3, 0, 0.3],
          ['bittern', 34, 70, 0, 0.3, 0.8],
        ],
        [
          ['frog', 9, 20, 0.4, 0, 0.3],
          ['bittern', 30, 60, 0, 0.3, 0.8],
          ['curlew', 34, 70, 0, 0.6, 1],
        ],
        [
          ['curlew', 18, 40, 0.3, 0.4, 1],
          ['dove', 34, 70, 0, 0.6, 1],
        ],
      ],
    },
    cinderpeak: {
      wind: 1.1,
      canopy: 0.15,
      sea: 0.55,
      water: 0.35,
      crickets: 0,
      bed: 'lava',
      level: 0.056,
      shots: [
        ['blob', 4, 12],
        ['ember', 6, 17],
      ],
      singers: [[], [['dove', 46, 90, 0, 0.7, 1]], [], [['owl', 50, 100, 0, 0.7, 1]]],
    },
    thornwood: {
      wind: 0.75,
      canopy: 1.9,
      sea: 0.3,
      water: 0.85,
      crickets: 0.9,
      shots: [
        ['creak', 13, 32, 0.3],
        ['pecker', 24, 60],
      ],
      singers: [
        [['owl', 18, 36, 0.35, 0.3, 0.9]],
        [
          ['pigeon', 16, 34, 0.2, 0.2, 0.8],
          ['cuckoo', 30, 60, 0.2, 0.7, 1],
          ['thrush', 14, 32, 0.3, 0.4, 1],
        ],
        [
          ['scops', 18, 40, 0.3, 0.4, 1],
          ['pigeon', 28, 56, 0, 0.3, 0.9],
        ],
        [
          ['owl', 18, 38, 0.35, 0.3, 0.9],
          ['dove', 30, 60, 0, 0.5, 1],
        ],
      ],
    },
    throne: {
      wind: 0.85,
      canopy: 0.12,
      sea: 0.6,
      water: 0.5,
      crickets: 0,
      bed: 'hall',
      level: 0.052,
      shots: [
        ['bell', 34, 70],
        ['creak', 40, 90, 0.4],
      ],
      singers: [[], [], [], []],
    },
  };
  // Scenes: the level of the whole ambience, and on the sea chart the open water comes forward.
  const SCENE_AIR = { title: 0.6, chart: 0.8, story: 0.6, codex: 0.45, finale: 0.6, game: 1 };

  const BANK = {},
    EXTRA = {}; // EXTRA: 1 while an island's own sounds bake, 2 when they are there
  let baked = false,
    baking = false;
  // Bake jobs: iterators whose stages take a few ms each; stereo beds are baked one channel after the other.
  function bakeJobs() {
    const jobs = [],
      keep = (name, s) => {
        (BANK[name] || (BANK[name] = [])).push(s);
      };
    const put = function* (name, v) {
        keep(name, v && v.next ? yield* v : v);
      },
      both = function* (name, f, a, b) {
        const l = yield* f(DSP.rng(a)),
          r = yield* f(DSP.rng(b));
        keep(name, stereo(l, r));
      };
    const stereo = (a, b) => {
      const m = Math.min(a.data.length, b.data.length);
      return { data: a.data.subarray(0, m), data2: b.data.subarray(0, m), sr: a.sr };
    };
    jobs.push(() => put('wind', bakeWind(DSP.rng(11))));
    jobs.push(() => both('rain', bakeRainChannel, 21, 22));
    jobs.push(() => both('brook', bakeBrookChannel, 31, 32));
    jobs.push(() => put('crickets', bakeCrickets(1640, DSP.rng(41))));
    jobs.push(() => put('crickets', bakeCrickets(1880, DSP.rng(42))));
    for (let i = 0; i < 3; i++) jobs.push(() => put('thunder', bakeThunder(DSP.rng(51 + i))));
    for (let i = 0; i < 3; i++) jobs.push(() => put('pigeon', bakePigeon(DSP.rng(61 + i), i)));
    for (let i = 0; i < 2; i++) jobs.push(() => put('owl', bakeOwl(DSP.rng(71 + i), i)));
    for (let i = 0; i < 3; i++) jobs.push(() => put('frog', bakeFrog(DSP.rng(81 + i))));
    for (let i = 0; i < 3; i++) jobs.push(() => put('rustle', bakeRustle(DSP.rng(91 + i))));
    for (let i = 0; i < 2; i++) jobs.push(() => put('bell', bakeBell(DSP.rng(101 + i), i)));
    jobs.push(() => {
      for (let i = 0; i < 8; i++) keep('drop', bakeDrop(DSP.rng(111 + i), i % 2));
    });
    jobs.push(() => both('sea', bakeSeaChannel, 121, 122));
    jobs.push(() => put('canopy', bakeCanopy(DSP.rng(131))));
    for (let i = 0; i < 4; i++) jobs.push(() => put('surf', bakeSurf(DSP.rng(141 + i))));
    for (let i = 0; i < 3; i++) jobs.push(() => put('cuckoo', bakeCuckoo(DSP.rng(151 + i), i)));
    for (let i = 0; i < 4; i++) jobs.push(() => put('thrush', bakeThrush(DSP.rng(161 + i))));
    for (let i = 0; i < 2; i++) jobs.push(() => put('hoopoe', bakeHoopoe(DSP.rng(171 + i), i)));
    for (let i = 0; i < 2; i++) jobs.push(() => put('dove', bakeDove(DSP.rng(181 + i), i)));
    for (let i = 0; i < 3; i++) jobs.push(() => put('plop', bakePlop(DSP.rng(191 + i))));
    return jobs;
  }
  const EXTRAS = {
    saltmarsh: () => [
      ['lap', (R) => bakeLapChannel(R), 2, true],
      ['curlew', bakeCurlew, 3],
      ['bittern', bakeBittern, 2],
    ],
    cinderpeak: () => [
      ['lava', (R) => bakeLavaChannel(R), 2, true],
      ['blob', bakeBlob, 4],
      ['ember', bakeEmber, 4],
    ],
    thornwood: () => [
      ['creak', bakeCreak, 4],
      ['pecker', bakePecker, 3],
      ['scops', bakeScops, 2],
    ],
    throne: () => [
      ['hall', (R) => bakeHallChannel(R), 2, true],
      ['creak', bakeCreak, 4],
    ],
  };
  // An island's own sounds, baked once when it is first visited.
  function bakeExtra(biome, sync, done) {
    if (!DSP || !EXTRAS[biome] || EXTRA[biome] === 2) {
      if (done) done();
      return;
    }
    if (EXTRA[biome] === 1 && !sync) return;
    EXTRA[biome] = 1;
    const jobs = [];
    EXTRAS[biome]().forEach(([name, make, count, bed], k) => {
      if (BANK[name] && !bed && BANK[name].length >= count) return;
      const got = [];
      for (let i = 0; i < count; i++)
        jobs.push(function* () {
          const v = make(DSP.rng(300 + 40 * Object.keys(EXTRAS).indexOf(biome) + 7 * k + i), i);
          got.push(v && v.next ? yield* v : v);
        });
      jobs.push(() => {
        if (bed) {
          const [a, b] = got,
            m = Math.min(a.data.length, b.data.length);
          BANK[name] = [{ data: a.data.subarray(0, m), data2: b.data.subarray(0, m), sr: a.sr }];
        } else BANK[name] = got;
      });
    });
    const end = () => {
      EXTRA[biome] = 2;
      if (done) done();
    };
    if (sync) {
      for (const j of jobs) DSP.runAll(j());
      end();
    } else DSP.slicer(jobs, 5, end);
  }
  function bake(sync, done) {
    if (baked) {
      if (done) done();
      return;
    }
    if (!DSP) return;
    if (sync) {
      for (const k in BANK) delete BANK[k];
      for (const k in EXTRA) delete EXTRA[k];
      for (const j of bakeJobs()) DSP.runAll(j());
      baked = true;
      baking = false;
      if (done) done();
      return;
    }
    if (baking) return;
    baking = true;
    DSP.slicer(bakeJobs(), 5, () => {
      baked = true;
      baking = false;
      if (done) done();
    });
  }

  // ---------- weather, season and wildlife ----------
  // Bed levels per weather (0..1, before the bed gains): wind, rain, hush (the muffled low air of fog and snow).
  const WX = {
    clear: { wind: 0.3, rain: 0, hush: 0 },
    rain: { wind: 0.4, rain: 0.7, hush: 0 },
    storm: { wind: 0.75, rain: 1, hush: 0 },
    fog: { wind: 0.18, rain: 0, hush: 0.55 },
    wind: { wind: 0.95, rain: 0, hush: 0 },
    snow: { wind: 0.3, rain: 0, hush: 0.4 },
    heat: { wind: 0.12, rain: 0, hush: 0 },
  };
  const SEASON_WIND = [1.15, 0.9, 0.8, 1.1]; // winter, spring, summer, autumn
  // Linear gains of each bed at level 1 (beds sit near -30 LUFS; one-shots a little above, never loud).
  const GAIN = { wind: 0.122, canopy: 0.075, sea: 0.056, rain: 0.105, hush: 0.09, water: 0.062, crickets: 0.03 };
  const SHOT = {
    thunder: 0.1,
    surf: 0.09,
    pigeon: 0.05,
    cuckoo: 0.034,
    thrush: 0.02,
    hoopoe: 0.036,
    dove: 0.042,
    owl: 0.042,
    frog: 0.045,
    plop: 0.03,
    rustle: 0.05,
    bell: 0.026,
    drop: 0.024,
    curlew: 0.03,
    bittern: 0.05,
    scops: 0.03,
    creak: 0.034,
    pecker: 0.032,
    blob: 0.05,
    ember: 0.018,
  };
  const SEASON_LEAF = [0.12, 0.75, 1, 1.15]; // how much the trees have to say
  // Who sings when: [name, shortest and longest gap (s), chance of an answer, distance range].
  const SINGERS = [
    [['owl', 18, 34, 0.3, 0.3, 0.9]],
    [
      ['pigeon', 15, 32, 0, 0.1, 0.6],
      ['cuckoo', 20, 44, 0.25, 0.5, 1],
      ['thrush', 16, 38, 0.15, 0.5, 1],
    ],
    [
      ['frog', 11, 24, 0.3, 0, 0.3],
      ['hoopoe', 22, 48, 0.2, 0.4, 0.9],
    ],
    [['dove', 22, 46, 0.2, 0.3, 0.8]],
  ];
  const PAN_MAX = 0.65;
  const mixed = () => !!(CORE && CORE.mixInput && CORE.mixInput('ambience')); // the mix has its own ambience fader

  const NONE = [];

  // One ambience graph on a context: the live game's, or an offline render's.
  function Scape(c, out) {
    this.c = c;
    this.R = DSP.rng(4242);
    const g = (v) => {
      const n = c.createGain();
      n.gain.value = v;
      return n;
    };
    const f = (type, fr, q) => {
      const n = c.createBiquadFilter();
      n.type = type;
      n.frequency.value = fr;
      n.Q.value = q;
      return n;
    };
    const pan = (v) => {
      if (!c.createStereoPanner) return g(1);
      const p = c.createStereoPanner();
      p.pan.value = v;
      return p;
    };
    this.pan = pan;
    this.bus = g(0);
    this.hp = f('highpass', 60, 0.7); // wind and hush without rumble
    this.bus.connect(this.hp);
    this.out = null;
    this.connectOut(out);
    const loop = (name, i, rate, dest) => {
      const s = c.createBufferSource();
      s.buffer = DSP.bufferFor(c, BANK[name][i % BANK[name].length]);
      s.loop = true;
      s.playbackRate.value = rate;
      s.connect(dest);
      s.start(c.currentTime + 0.02, this.R() * s.buffer.duration * 0.9);
      return s;
    };
    // wind: two decorrelated reads of the wind noise through moving bandpasses, spread left and right
    this.wind = g(0);
    const wlp = f('lowpass', 900, 0.6);
    this.wind.connect(wlp);
    wlp.connect(this.bus);
    this.wbp = [f('bandpass', 320, 0.8), f('bandpass', 560, 0.9)];
    const wp = [pan(-0.45), pan(0.45)];
    this.wbp.forEach((bp, i) => {
      bp.connect(wp[i]);
      wp[i].connect(this.wind);
    });
    loop('wind', 0, 1, this.wbp[0]);
    loop('wind', 0, 0.91, this.wbp[1]);
    // the leaves the wind stirs, and the sea all around
    this.canopy = g(0);
    this.canopy.connect(this.bus);
    const cp = pan(0.2);
    cp.connect(this.canopy);
    loop('canopy', 0, 1, cp);
    this.sea = g(0);
    this.sea.connect(this.bus);
    loop('sea', 0, 1, this.sea);
    // rain (stereo) and the hush (wind noise slowed and darkened)
    this.rain = g(0);
    this.rain.connect(this.bus);
    loop('rain', 0, 1, this.rain);
    this.hush = g(0);
    const hlp = f('lowpass', 320, 0.6);
    hlp.connect(this.hush);
    this.hush.connect(this.bus);
    loop('wind', 0, 0.55, hlp);
    // water: the brook, panned toward the river, darker under winter ice
    this.water = g(0);
    this.wlp = f('lowpass', 2500, 0.6);
    this.wpan = pan(0);
    this.wlp.connect(this.wpan);
    this.wpan.connect(this.water);
    this.water.connect(this.bus);
    loop('brook', 0, 1, this.wlp);
    // crickets: two singers, left and right
    this.crickets = g(0);
    this.crickets.connect(this.bus);
    [-0.4, 0.45].forEach((p, i) => {
      const pn = pan(p);
      pn.connect(this.crickets);
      loop('crickets', i, 1, pn);
    });
    this.own = null; // the island's own bed: { name, g, src }
    this.loop = loop;
    this.levels = {
      own: -1,
      wind: -1,
      canopy: -1,
      sea: -1,
      rain: -1,
      hush: -1,
      water: -1,
      crickets: -1,
      wf1: -1,
      wpan: -9,
      wlp: -1,
      bus: -1,
    };
  }
  Scape.prototype = {
    connectOut(out) {
      if (!out || out === this.out) return;
      try {
        if (this.out) this.hp.disconnect();
      } catch (e) {
        /* not connected */
      }
      this.hp.connect(out);
      this.out = out;
    },
    // Moves a parameter toward v (time constant tc) when it changed enough, so 10 Hz updates stay cheap.
    to(name, param, v, tc, eps = 0.002) {
      if (Math.abs(this.levels[name] - v) <= eps) return;
      this.levels[name] = v;
      param.setTargetAtTime(v, this.c.currentTime, tc);
    },
    // Crossfades to the island's own bed (name null: none).
    setOwn(name) {
      if ((this.own ? this.own.name : null) === name) return;
      const c = this.c,
        t = c.currentTime,
        old = this.own;
      if (old) {
        old.g.gain.cancelScheduledValues(t);
        old.g.gain.setTargetAtTime(0, t, 0.7);
        old.src.onended = () => {
          try {
            old.g.disconnect();
          } catch (e) {
            /* gone */
          }
        };
        old.src.stop(t + 5);
      }
      this.own = null;
      this.levels.own = -1;
      this.levels.tune = -1;
      if (!name || !BANK[name]) return;
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(this.bus);
      this.own = { name, g, src: this.loop(name, 0, 1, g) };
    },
    // A baked one-shot: gain, pan, rate (and an optional lowpass), at time t. Every node frees itself.
    shot(name, t, gain, pan, rate = 1, lp = 0) {
      const set = BANK[name];
      if (!set || !set.length) return null;
      const c = this.c,
        k = Math.floor(this.R() * set.length),
        pick = set[k === this.lastPick?.[name] && set.length > 1 ? (k + 1) % set.length : k];
      (this.lastPick || (this.lastPick = {}))[name] = set.indexOf(pick);
      const s = c.createBufferSource();
      s.buffer = DSP.bufferFor(c, pick);
      s.playbackRate.value = rate;
      const gn = c.createGain();
      gn.gain.value = gain;
      let head = gn;
      if (lp) {
        const fl = c.createBiquadFilter();
        fl.type = 'lowpass';
        fl.frequency.value = lp;
        fl.Q.value = 0.6;
        fl.connect(gn);
        head = fl;
      }
      const pn = this.pan(clamp(pan, -PAN_MAX, PAN_MAX));
      s.connect(head);
      gn.connect(pn);
      pn.connect(this.bus);
      s.onended = () => {
        try {
          s.disconnect();
          gn.disconnect();
          pn.disconnect();
          if (head !== gn) head.disconnect();
        } catch (e) {
          /* already gone */
        }
      };
      s.start(Math.max(t, c.currentTime));
      return { src: s, sample: pick };
    },
  };

  let volFallback = 0.7;

  const Ambience = {
    sc: null,
    c: null,
    timer: null,
    season: 0,
    kind: 'clear',
    running: false,
    biome: 'hearthrock',
    scene: 'game',
    // Per-layer switches (Settings panel): rain, drops, thunder, wind, hush, crickets, birds (all wildlife
    // calls), leaves (rustles), bells; water is the river bed; land is the
    // island's own bed (lapping reeds, lava, the empty hall).
    layers: {
      rain: true,
      drops: true,
      thunder: true,
      wind: true,
      hush: true,
      crickets: true,
      birds: true,
      leaves: true,
      bells: true,
      water: true,
      land: true,
    },
    paused: 0,
    hidden: false,
    titleMode: false,
    windIn: { s: 0.4, gust: 0, at: -1e9 },
    windNow: { s: 0.4, gust: 0 },
    gustModel: { next: 0, start: -1e9, amp: 0, len: 3 },
    waterLvl: 0,
    waterPan: 0,
    waterAt: -1e9,
    nextAt: {},
    lastCall: -1e9,
    lastBolt: -1e9,
    lastRustle: -1e9,
    prevGust: 0,
    perch: {},
    get volume() {
      return G.TDSettings && G.TDSettings.get('ambienceVolume') !== undefined
        ? G.TDSettings.get('ambienceVolume')
        : volFallback;
    },
    set volume(v) {
      v = clamp(Number(v) || 0, 0, 1);
      if (G.TDSettings) G.TDSettings.set('ambienceVolume', v);
      else volFallback = v;
    },

    // Starts on the music's shared context; the beds come in once their bake has finished.
    start() {
      if (!DSP || !G.Music || !G.Music.ensure || !G.Music.ensure()) return;
      const c = G.Music.c;
      if (this.c && this.c !== c) {
        // another context has another clock: times from the old one mean nothing here
        this.sc = null;
        this.nextAt = {};
        this.perch = {};
        this.waterAt = -1e9;
        this.windIn.at = -1e9;
        this.lastCall = this.lastBolt = this.lastRustle = this.lastThunder = -1e9;
        Object.assign(this.gustModel, { next: 0, start: -1e9 });
      }
      this.c = c;
      this.running = true;
      const out = (CORE && CORE.mixInput('ambience')) || (G.Sfx && G.Sfx.bus) || c.destination;
      if (this.sc) this.sc.connectOut(out);
      bake(false, () => {
        if (!this.sc && this.c === c) {
          this.sc = new Scape(c, out);
          this.apply(true);
        }
        this.settle();
      });
      if (!this.timer && !this.manual) this.timer = setInterval(() => this.tick(), 100);
      this.apply(true);
    },
    // Which island this is: hearthrock, saltmarsh, cinderpeak, thornwood or throne (anything else is hearthrock).
    setBiome(id) {
      id = Object.prototype.hasOwnProperty.call(BIOMES, id) ? id : 'hearthrock';
      if (id !== this.biome) {
        this.biome = id;
        this.perch = {};
        for (const k in this.nextAt) if (k !== 'surf') delete this.nextAt[k];
      }
      this.settle();
      this.apply(false);
    },
    settle() {
      const id = this.biome;
      if (!this.sc) return;
      const own = () => {
        if (this.sc && this.biome === id) {
          this.sc.setOwn(BIOMES[id].bed || null);
          this.apply(false);
        }
      };
      if (!BIOMES[id].bed) own();
      bakeExtra(id, !!this.manual, own);
    },
    // Where the player is: 'title', 'chart', 'story', 'codex', 'finale' or 'game'.
    setScene(name) {
      if (SCENE_AIR[name]) {
        this.scene = name;
        this.apply(false);
      }
    },
    stop() {
      this.running = false;
      if (this.sc) this.sc.to('bus', this.sc.bus.gain, 0, 0.5, 0);
    },
    setState(season, kind) {
      this.season = ((season % 4) + 4) % 4;
      this.kind = WX[kind] ? kind : 'clear';
      this.titleMode = false;
      this.apply(false);
      const wf = this.kind === 'snow' ? 3000 : this.kind === 'fog' ? 4500 : 6000;
      if (wf !== this.worldFilter) {
        this.worldFilter = wf;
        try {
          G.AudioMix?.setWorldFilter?.(wf);
        } catch (e) {
          /* optional */
        }
      }
    },
    // The title screen: a clear spring morning by the water, a little quieter.
    title() {
      this.start();
      this.setState(1, 'clear');
      this.titleMode = true;
      this.waterLvl = 0.3;
      this.waterPan = 0.25;
      this.waterAt = Infinity;
      this.apply(false);
    },
    setPaused(depth) {
      depth = typeof depth === 'boolean' ? (depth ? 1 : 0) : clamp(depth || 0, 0, 1);
      if (depth !== this.paused) {
        this.paused = depth;
        this.apply(false);
      }
    },
    setHidden(h) {
      this.hidden = !!h;
      this.apply(true);
    },
    setWind(s, gust) {
      this.windIn.gusty = 0;
      this.windIn.s = clamp(s, 0, 1.5);
      this.windIn.gust = clamp(gust || 0, 0, 1.5);
      this.windIn.at = this.now();
    },
    setWater(level, pan) {
      this.waterLvl = clamp(level, 0, 1);
      this.waterPan = clamp(pan || 0, -PAN_MAX, PAN_MAX);
      this.waterAt = this.now();
    },
    now() {
      return this.c ? this.c.currentTime : 0;
    },

    // From the game (the director calls this about 10 times a second): the wind, and the river near the camera.
    update(scene) {
      if (!scene) return;
      const w = scene.wind,
        W = G.W3;
      if (W && W.on && typeof W.wind === 'number') {
        // the 3D world's wind, 0..0.6: the same air that bends the grass
        this.setWind(0.16 + 1.25 * clamp(W.wind, 0, 0.8), 0);
        this.windIn.gusty = 0.35 + 1.6 * W.wind;
      } else if (w && typeof w === 'object') {
        const s = typeof w.s === 'number' ? w.s : typeof w.strength === 'number' ? w.strength : null;
        if (s !== null) this.setWind(s, typeof w.gust === 'number' ? w.gust : 0);
      }
      const t = this.now();
      if (t - this.waterAt >= 0.5 || this.waterAt === Infinity) this.scanWater(scene);
    },
    // How much river is in view, and where (2 Hz). Closer zoom means less ground in view, so more water.
    scanWater(scene) {
      const list = scene.waterAnim;
      this.waterAt = this.now();
      if (!list || !list.length || typeof projX !== 'function') {
        this.waterLvl = 0;
        return;
      }
      const v = scene.cameras && scene.cameras.main && scene.cameras.main.worldView;
      const cx = v && v.width ? v.x + v.width / 2 : projX(list[0].c, list[0].r),
        cy = v && v.height ? v.y + v.height / 2 : projY(list[0].c, list[0].r);
      const hx = v && v.width ? Math.max(160, v.width / 2) : 700,
        hy = v && v.height ? Math.max(120, v.height / 2) : 450;
      let sum = 0,
        px = 0;
      for (let i = 0; i < list.length; i++) {
        const wt = list[i],
          x = projX(wt.c + 0.5, wt.r + 0.5),
          y = projY(wt.c + 0.5, wt.r + 0.5);
        const dx = (x - cx) / hx,
          dy = (y - cy) / hy,
          k = 1 / (1 + 2.2 * (dx * dx + dy * dy));
        sum += k;
        px += k * clamp(dx, -1, 1);
      }
      this.waterLvl = 1 - Math.exp(-sum / 5);
      this.waterPan = sum > 0 ? clamp((px / sum) * 0.8, -PAN_MAX, PAN_MAX) : 0;
    },

    // The wind right now: from the game when it reports one, else a slow model with gusts every 7-16 s.
    windAt(t) {
      const wi = this.windIn,
        out = this.windNow;
      const live = t - wi.at < 1.5;
      if (live && !wi.gusty) {
        out.s = wi.s;
        out.gust = wi.gust;
        return out;
      }
      const gm = this.gustModel,
        R = this.sc ? this.sc.R : Math.random;
      if (t >= gm.next) {
        gm.start = t;
        gm.amp = 0.3 + 0.35 * R();
        gm.len = 2.5 + 2 * R();
        gm.next = t + 7 + 9 * R();
      }
      const u = t - gm.start,
        env = u < 0 ? 0 : u < 1.2 ? Math.sin((0.5 * Math.PI * u) / 1.2) : Math.exp(-(u - 1.2) / (gm.len * 0.5));
      const sway = 0.08 * Math.sin(0.21 * t) + 0.05 * Math.sin(0.53 * t + 1.3);
      out.s = live ? wi.s * (1 + sway) : 0.4 + sway;
      out.gust = gm.amp * env * (live ? wi.gusty : 1);
      return out;
    },

    // Moves the beds toward the season, the weather, the wind and the water.
    apply(instant) {
      const sc = this.sc;
      if (!sc) return;
      const L = this.layers,
        wx = WX[this.kind] || WX.clear,
        s = this.season,
        tc = instant ? 0.05 : 1.6,
        B = BIOMES[this.biome],
        chart = this.scene === 'chart';
      const muted = G.Sfx && G.Sfx.muted;
      const busV =
        !this.running || this.hidden || muted
          ? 0
          : (mixed() ? 0.76 : 0.9 * this.volume) *
            (this.titleMode ? 0.6 : SCENE_AIR[this.scene] || 1) *
            (this.paused >= 1 ? 0.6 : this.paused > 0 ? 0.8 : 1);
      sc.to('bus', sc.bus.gain, busV, this.hidden ? 0.07 : instant ? 0.05 : 0.5);
      const wet = this.kind === 'rain' || this.kind === 'storm';
      sc.to('rain', sc.rain.gain, L.rain ? wx.rain * GAIN.rain : 0, tc);
      sc.to('hush', sc.hush.gain, L.hush ? wx.hush * GAIN.hush : 0, tc);
      // summer crickets, not in the rain; they come and go slowly
      const cr = s === 2 && !wet && this.kind !== 'wind' ? 0.7 + 0.3 * Math.sin(this.now() * 0.05) : 0;
      sc.to('crickets', sc.crickets.gain, L.crickets && !chart ? cr * B.crickets * GAIN.crickets : 0, tc, 0.0005);
      // water: louder with more river in view; under winter ice only a dark murmur
      const ice = s === 0;
      sc.to(
        'water',
        sc.water.gain,
        L.water && !chart
          ? this.waterLvl *
              GAIN.water *
              B.water *
              (ice ? 0.3 : 1) *
              (1 + 0.18 * Math.sin(this.now() * 0.37) + 0.12 * Math.sin(this.now() * 0.91 + 2))
          : 0,
        instant ? 0.05 : 0.8,
      );
      // the sea lies low under everything; wind raises it
      sc.to(
        'sea',
        sc.sea.gain,
        L.water ? this.seaLevel() * (chart ? 1.6 : B.sea) * GAIN.sea : 0,
        instant ? 0.05 : 2.5,
        0.001,
      );
      sc.to('wpan', sc.wpan.pan || sc.wpan.gain, sc.wpan.pan ? this.waterPan : 1, 0.8, 0.02);
      sc.to('wlp', sc.wlp.frequency, ice ? 800 : 2500, tc, 10);
      if (sc.own)
        sc.to(
          'own',
          sc.own.g.gain,
          L.land !== false && !chart
            ? B.level *
                (1 + 0.16 * Math.sin(this.now() * 0.23) + 0.1 * Math.sin(this.now() * 0.61 + 1)) *
                (wet ? 0.7 : 1)
            : 0,
          instant ? 0.05 : 2,
          0.001,
        );
      if (sc.own && sc.own.name === 'hall')
        sc.to('tune', sc.own.src.playbackRate, this.hallRate(), instant ? 0.05 : 1.5, 0.001); // the hall rings in the music's key
      this.applyWind(instant);
    },
    applyWind(instant) {
      const sc = this.sc;
      if (!sc) return;
      const w = this.windAt(this.now()),
        wx = WX[this.kind] || WX.clear;
      const lvl = this.layers.wind
        ? wx.wind *
          SEASON_WIND[this.season] *
          clamp(0.2 + 0.95 * w.s, 0.2, 1.4) *
          (1 + 1.3 * w.gust) *
          (1 + 0.22 * Math.sin(this.now() * 0.31) + 0.14 * Math.sin(this.now() * 0.83 + 1)) *
          GAIN.wind *
          BIOMES[this.biome].wind
        : 0;
      sc.to('wind', sc.wind.gain, lvl, instant ? 0.05 : 0.45, 0.001);
      const leaf = (L) =>
        L.leaves && this.scene !== 'chart'
          ? BIOMES[this.biome].canopy *
            SEASON_LEAF[this.season] *
            clamp(0.1 + 0.55 * w.s + 1.1 * w.gust, 0, 1.4) *
            GAIN.canopy
          : 0;
      sc.to('canopy', sc.canopy.gain, leaf(this.layers), instant ? 0.05 : 0.7, 0.001);
      const wander = 1 + 0.1 * Math.sin(this.now() * 0.17) + 0.06 * Math.sin(this.now() * 0.41 + 2);
      const f1 = clamp((230 + 210 * w.s + 110 * w.gust) * wander, 200, 545);
      if (Math.abs(f1 - sc.levels.wf1) > 8) {
        sc.levels.wf1 = f1;
        const t = this.now();
        sc.wbp[0].frequency.setTargetAtTime(f1, t, 0.5);
        sc.wbp[1].frequency.setTargetAtTime(f1 * (1.52 + 0.13 * Math.sin(t * 0.23)), t, 0.6);
      }
    },

    // How present the sea is, 0..1.3: the 3D world is an island, the old map only hints at one.
    seaLevel() {
      const W = G.W3;
      return (
        ((W && W.on) || this.titleMode ? 1 : 0.45) *
        clamp(0.62 + 0.6 * this.windNow.s, 0.6, 1.3) *
        (this.season === 0 ? 0.8 : 1)
      );
    },

    // Thunder after a lightning flash: dist 0 (near) .. 1 (far). It arrives 0.3-2.0 s later, far ones darker and softer.
    thunder(dist) {
      const sc = this.sc;
      dist = clamp(typeof dist === 'number' ? dist : 0.5, 0, 1);
      const t = this.now();
      this.lastBolt = t;
      if (!sc || !this.layers.thunder || !this.running || t - (this.lastThunder || -9) < 2.5) return null;
      this.lastThunder = t;
      const delay = 0.3 + 1.7 * dist;
      return sc.shot(
        'thunder',
        t + delay,
        SHOT.thunder * (1 - 0.55 * dist),
        (sc.R() - 0.5) * 0.8,
        0.92 + 0.12 * sc.R(),
        300 - 150 * dist,
      );
    },

    // The 100 ms tick: wind, drops, wildlife, fallback thunder in storms.
    tick() {
      const sc = this.sc;
      if (!sc) return;
      if (this.c && this.c.state !== 'running') return;
      const t = this.now();
      this.applyWind(false);
      if (Math.floor(t * 2) !== this.halfSec) {
        this.halfSec = Math.floor(t * 2);
        this.apply(false);
      }
      if (!this.running || this.hidden) return;
      const L = this.layers,
        k = this.kind,
        s = this.season,
        wet = k === 'rain' || k === 'storm',
        R = sc.R;
      const due = (name, lo, hi) => {
        const n = this.nextAt[name];
        if (n === undefined) {
          this.nextAt[name] = t + lo + R() * (hi - lo);
          return false;
        }
        if (t < n) return false;
        this.nextAt[name] = t + lo + R() * (hi - lo);
        return true;
      };
      const soon = () => t + 0.1 * R(),
        B = BIOMES[this.biome],
        quiet = this.scene === 'chart' || this.scene === 'codex';
      if (L.drops && wet && due('drop', k === 'storm' ? 0.05 : 0.08, k === 'storm' ? 0.28 : 0.42)) {
        const far = R();
        sc.shot('drop', soon(), SHOT.drop * (1 - 0.75 * far), (R() - 0.5) * 1.3, 0.8 + 0.4 * R(), 1900 - 900 * far);
      }
      if (k === 'storm' && t - this.lastBolt > 28 && due('fallbackThunder', 12, 25)) this.thunder(0.5 + 0.5 * R());
      // swells reach the shore every 6-12 s, now left, now right; a stormy sea is quicker
      if (L.water && due('surf', k === 'storm' ? 4.5 : 6.5, k === 'storm' ? 8 : 12)) {
        this.surfSide = -(this.surfSide || 1);
        sc.shot(
          'surf',
          t,
          SHOT.surf * this.seaLevel() * (this.scene === 'chart' ? 1.2 : B.sea) * (0.55 + 0.45 * R()),
          this.surfSide * (0.15 + 0.4 * R()),
          0.88 + 0.2 * R(),
        );
      }
      // wildlife: at most one call every 8 s
      const call = (name, gain, pan, rate, lp) => {
        if (t - this.lastCall < 8) return false;
        this.lastCall = t;
        sc.shot(name, soon(), gain, pan, rate, lp);
        return true;
      };
      if (L.birds && !quiet) {
        for (const [name, lo, hi, reply, d0, d1] of (B.singers || SINGERS)[s] || NONE) {
          if (!BANK[name] || (wet && name !== 'owl' && name !== 'bittern')) continue;
          if (name === 'owl' && (k === 'storm' || this.titleMode)) continue;
          if (name === 'frog' && this.waterLvl <= 0.15) continue;
          if (!due(name, lo, hi)) continue;
          if (t - this.lastCall < 8) {
            this.nextAt[name] = this.lastCall + 8 + 4 * R();
            continue;
          } // someone is singing: wait for a gap
          // its perch: kept for a few phrases, then it flies somewhere else
          let p = this.perch[name];
          if (!p || --p.stay < 0)
            p = this.perch[name] = {
              pan: (R() - 0.5) * 1.2,
              dist: d0 + (d1 - d0) * R(),
              stay: 1 + Math.floor(R() * 3),
              rate: 0.97 + 0.06 * R(),
            };
          const answer = p.answer;
          p.answer = false;
          const dist = answer ? Math.min(1, p.dist + 0.3) : p.dist,
            pan =
              name === 'frog' ? this.waterPan + (R() - 0.5) * 0.2 : answer ? clamp(-p.pan, -PAN_MAX, PAN_MAX) : p.pan;
          const near = name === 'frog' ? 0.5 + 0.5 * this.waterLvl : 1 - 0.55 * dist;
          if (
            call(
              name,
              SHOT[name] * near * (0.8 + 0.2 * R()),
              pan,
              (answer ? 0.985 : 1) * (name === 'cuckoo' ? 1 : p.rate),
              1900 - 900 * dist,
            ) &&
            !answer &&
            R() < reply
          ) {
            p.answer = true;
            this.nextAt[name] = t + 8.5 + 2.5 * R();
          }
        }
        if (s !== 0 && this.waterLvl > 0.15 && due('plop', 24, 60))
          call('plop', SHOT.plop * (0.5 + 0.5 * this.waterLvl), this.waterPan, 0.85 + 0.3 * R(), 0);
      }
      // the island's own small noises, from anywhere around
      if (!quiet)
        for (const [name, lo, hi, windy] of B.shots) {
          if (
            !BANK[name] ||
            (name === 'bell'
              ? !L.bells
              : name === 'rustle' || name === 'creak'
                ? !L.leaves
                : name === 'pecker'
                  ? !L.birds || wet
                  : L.land === false)
          )
            continue;
          if (!due('own-' + name, lo, hi)) continue;
          if (windy && this.windNow.s + this.windNow.gust < windy) continue;
          const far = R();
          if (name === 'bell') {
            call('bell', SHOT.bell * 0.9, (R() - 0.5) * 0.8, this.bellRate(), 0);
            continue;
          }
          sc.shot(name, soon(), SHOT[name] * (1 - 0.6 * far), (R() - 0.5) * 1.2, 0.9 + 0.2 * R(), 1800 - 900 * far);
        }
      if (L.bells && s === 0 && this.biome !== 'throne' && !wet && k !== 'fog' && due('bell', 30, 50))
        call('bell', SHOT.bell, (R() - 0.5) * 0.8, this.bellRate(), 0);
      if (L.leaves && s === 3) {
        const g = this.windNow.gust,
          onset = g > 0.3 && this.prevGust <= 0.3;
        if ((onset && t - this.lastRustle > 4) || due('rustle', 8, 18)) {
          this.lastRustle = t;
          sc.shot('rustle', t, SHOT.rustle * (0.5 + 0.5 * R()), (R() - 0.5) * 1.2, 0.9 + 0.2 * R());
        }
      }
      this.prevGust = this.windNow.gust;
    },
    // The empty hall rings on D and A: moved to the tonic and fifth of the song (at most a tritone).
    hallRate() {
      const M = G.Music,
        k = M && M.currentKey ? M.currentKey() : null;
      if (!k || !Number.isFinite(k.tonic)) return 1;
      let d = (((k.tonic - 2) % 12) + 12) % 12;
      if (d > 6) d -= 12;
      return Math.pow(2, d / 12);
    },
    // The far bell is tuned to the music's tonic or fifth.
    bellRate() {
      const pcs = G.Music && G.Music.scalePcs ? G.Music.scalePcs() : [7];
      const target = pcs[(this.sc.R() < 0.5 ? 0 : 4) % pcs.length],
        from = 55; // the baked strike is G3
      let d = (((target - from) % 12) + 12) % 12;
      if (d > 6) d -= 12;
      return Math.pow(2, d / 12);
    },

    bakeJobs,
    bakeExtra,
    bake,
    // ?audiotest: one weather scene rendered offline (wind with gusts, water, the season's wildlife, thunder in storms).
    renderTest(oc, dest, season, kind, secs) {
      bake(true);
      const save = {
        sc: this.sc,
        c: this.c,
        running: this.running,
        season: this.season,
        kind: this.kind,
        waterLvl: this.waterLvl,
        waterPan: this.waterPan,
        hidden: this.hidden,
        paused: this.paused,
        titleMode: this.titleMode,
      };
      const sc = new Scape(oc, dest);
      this.sc = sc;
      this.c = oc;
      this.running = true;
      this.hidden = false;
      this.paused = 0;
      this.titleMode = false;
      this.season = season;
      this.kind = kind;
      this.waterLvl = 0.6;
      this.waterPan = -0.3;
      this.apply(true);
      sc.bus.gain.value = 0.9; // full volume
      // gusts drawn on the timeline
      const wx = WX[kind] || WX.clear;
      for (let t = 0; t < secs; t += 0.1) {
        const g = Math.max(0, Math.sin((t - 2) * 0.7)) * 0.5;
        sc.wind.gain.setValueAtTime(wx.wind * SEASON_WIND[season] * 0.81 * (1 + 0.6 * g) * GAIN.wind, t);
      }
      if (kind === 'storm') {
        this.lastThunder = -9;
        sc.shot('thunder', 1.0, SHOT.thunder, -0.2, 1, 300);
        sc.shot('thunder', 6.5, SHOT.thunder * 0.45, 0.3, 0.95, 160);
      }
      if (this.layers.water)
        for (let t = 1; t < secs; t += 7) sc.shot('surf', t, SHOT.surf * 0.7, t % 2 ? 0.3 : -0.3, 1);
      const calls = {
        0: ['owl', SHOT.owl],
        1: ['cuckoo', SHOT.cuckoo],
        2: ['frog', SHOT.frog],
        3: ['rustle', SHOT.rustle],
      }[season];
      sc.shot(calls[0], 3, calls[1], 0.3, 1);
      sc.shot(calls[0], 9, calls[1] * 0.7, -0.4, 1.03);
      if (season === 0) sc.shot('bell', 5, SHOT.bell, 0.2, 1);
      if (kind === 'rain' || kind === 'storm')
        for (let t = 0.2; t < secs; t += 0.35) sc.shot('drop', t, SHOT.drop * 0.7, Math.sin(t * 7) * 0.6, 1);
      Object.assign(this, save);
    },
    state() {
      const sc = this.sc;
      return {
        biome: this.biome,
        scene: this.scene,
        running: this.running,
        baked,
        season: this.season,
        kind: this.kind,
        water: +this.waterLvl.toFixed(2),
        waterPan: +this.waterPan.toFixed(2),
        wind: +this.windNow.s.toFixed(2),
        gust: +this.windNow.gust.toFixed(2),
        levels: sc ? Object.assign({}, sc.levels) : null,
      };
    },
    // Tests: build the graph on a given (fake) context without timers.
    useContext(c, out) {
      bake(true);
      this.manual = true;
      this.c = c;
      this.running = true;
      this.sc = new Scape(c, out || c.destination);
      this.settle();
      this.apply(true);
      return this.sc;
    },
  };

  G.Ambience = Ambience;
  G.AmbienceCore = {
    BIOMES,
    SCENE_AIR,
    WX,
    GAIN,
    SHOT,
    SEASON_WIND,
    BANK,
    Scape,
    bakeWind,
    bakeRainChannel,
    bakeBrookChannel,
    bakeCrickets,
    bakeThunder,
    bakePigeon,
    bakeOwl,
    bakeFrog,
    bakeRustle,
    bakeBell,
    bakeDrop,
    bakeSurf,
    bakeSeaChannel,
    bakeCanopy,
    bakeCuckoo,
    bakeThrush,
    bakeHoopoe,
    bakeDove,
    bakePlop,
    bakeLapChannel,
    bakeLavaChannel,
    bakeHallChannel,
    bakeCurlew,
    bakeBittern,
    bakeScops,
    bakeCreak,
    bakePecker,
    bakeBlob,
    bakeEmber,
    SINGERS,
  };
})();
