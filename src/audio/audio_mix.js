// Audio mix: buses, compressor and limiter, voice limits and density gain for every sound.
// Owner: ws/audio-sfx-mix. A global on globalThis (AudioMix), loaded before music.js, ambience.js and game/sfx.js.
//
// The graph (one per AudioContext; AudioMix.live is the one the game hears):
//
//   music ── musicIn ── tape warmth ── width ── vol ── duck ── ride ── pause trim ─────────┐
//     (Sfx.bus, the legacy input: x0.4, 8 kHz lowpass, into musicIn; Sfx.verb: a send to the valley)
//   ambience ── ambIn ── world lp ── vol ── duck ──┐                                       │
//   combat ── combatIn ── vol, duck ── ride ┐       ├── pause (800 Hz lowpass, -6 dB) ──────┤
//   ability ── abilityIn ── vol ── duck ┼── world lp ── presence tamer ── sfx vol, duck ──┘│
//   tabletop reverb (Sfx sends) ────────┘                                                  │
//   valley reverb (music, ambience, ability, a little of the Sfx sends) ── pause           │
//   ui ── uiIn ── vol ── duck ── sfx vol (mirror; ui skips the pause filter) ──────────────┤
//                                                                                     master vol
//   ── warmth ── 40 Hz hp ── glue compressor (-21 dB, 2:1, 30/300 ms) ── makeup undo
//   ── limiter (-3 dB, 20:1) ── makeup undo ── soft clipper (ceiling -1 dBFS) ── mute ── destination
//
// The space: two impulse responses from a feedback delay network (see spaceJob), computed in short slices after
// the context exists and played by two convolvers. "table" is a small wooden room for effects; "valley" is the
// long soft outdoors that music and abilities share. Season, weather and zoom set how much of each is heard.
//
// Level-following without scripts: envelope followers built from nodes (rectifier, slow lowpass, curve) drive
// AudioParams. Dense combat eases itself, the music and the reverbs down by a few decibels over about a second, and
// closes a broad dip around 3 kHz only while that band is loud.
//
// Priority: a boss, ability or alert voice opens a window, dipping combat, ambience and music a few dB with a
// smooth attack and a slow release. Windows and duck() calls overlap by the deepest, never by adding up.
//
// Volumes are faders (gain = v^2, unity at 1); music.js and ambience.js already apply their own volume once
// (linear), so those two faders apply v, and the total is v^2 for every slider. Every sound starts through a
// voice (src -> gain -> lowpass -> panner -> bus, plus a reverb send), admitted by the VoicePool: at most 16
// voices, priorities, rate limits per category, and a density gain so a crowd of the same sound does not add up.
// Levels come from the bible's loudness targets (STYLE.audio.loudness), applied to each variant's measured
// loudness (SfxBank).
'use strict';

(function () {
  const AUD = (globalThis.STYLE && globalThis.STYLE.audio) || {};
  const LOUD = AUD.loudness || { shot: -24, impact: -26, kill: -24, ui: -28, hover: -34, stinger: -18, bed: -30 };
  const MAX_VOICES = AUD.maxVoices || 16;
  const SHOTS_PER_200 = AUD.shotsPer200ms || 6;
  const PAN_MAX = AUD.panMax || 0.65;
  const CEILING_DB = typeof AUD.limiterDb === 'number' ? AUD.limiterDb : -1;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const dbToGain = (db) => Math.pow(10, db / 20);
  const gainToDb = (g) => 20 * Math.log10(Math.max(1e-9, g));
  const fader = (v) => {
    const x = clamp(+v || 0, 0, 1);
    return x * x;
  };

  // ---------- categories ----------
  // pri: voice priority (boss > ability > alert/action > reaction > kill > impact > step > shot > ui).
  // bus: which sub-bus the voice feeds. loud: the bible loudness target it is normalised to.
  const CATS = {
    boss: { pri: 100, bus: 'ability', loud: 'stinger', db: -2 },
    ability: { pri: 90, bus: 'ability', loud: 'stinger', db: -2 },
    alert: { pri: 88, bus: 'ability', loud: 'stinger', db: -2 },
    action: { pri: 85, bus: 'ui', loud: 'ui', db: 4 },
    reaction: { pri: 80, bus: 'combat', loud: 'kill', db: -2 },
    spell: { pri: 92, bus: 'ability', loud: 'stinger', db: -5 }, // a boss's wind-up and blow, an elite's entrance
    kill: { pri: 70, bus: 'combat', loud: 'kill', db: 0 },
    voice: { pri: 60, bus: 'ui', loud: 'ui', db: 3 }, // a speaker's syllables (Sfx.voice)
    fall: { pri: 58, bus: 'combat', loud: 'kill', db: -4 }, // what a body does under the note of its kill
    impact: { pri: 50, bus: 'combat', loud: 'impact', db: 0 },
    status: { pri: 48, bus: 'combat', loud: 'impact', db: 0 }, // poison, roots, burrowing, splitting, hexes
    step: { pri: 45, bus: 'combat', loud: 'bed', db: 0 },
    sig: { pri: 42, bus: 'combat', loud: 'shot', db: 0 }, // the second element in a fused tower's shot
    shot: { pri: 40, bus: 'combat', loud: 'shot', db: 0 },
    ui: { pri: 30, bus: 'ui', loud: 'ui', db: 0 },
    page: { pri: 32, bus: 'ui', loud: 'ui', db: 1 }, // paper: codex, almanac, sea chart
    hover: { pri: 20, bus: 'ui', loud: 'hover', db: 0 },
  };
  // Sounds whose category in the mix differs from their recipe's (alerts are 'action' recipes, hover is 'ui').
  const ID_CAT = { wave_start: 'alert', leak: 'alert', lives_low: 'alert', swell: 'alert', ui_hover: 'hover' };
  const catOf = (id, recCat) => ID_CAT[id] || (CATS[recCat] ? recCat : 'ui');
  const targetDb = (cat) => {
    const c = CATS[cat] || CATS.ui;
    return (LOUD[c.loud] !== undefined ? LOUD[c.loud] : -28) + c.db;
  };

  // ---------- voice pool (pure logic: no audio objects, so the tests drive it directly) ----------
  class VoicePool {
    constructor(o) {
      o = o || {};
      this.max = o.max || MAX_VOICES;
      this.uiReserve = o.uiReserve === undefined ? 2 : o.uiReserve; // UI always has this many slots
      this.voices = [];
      // Rate limits: [starts, per ms]. Shots come from AUDIO.shotsPer200ms.
      this.rate = {
        shot: [SHOTS_PER_200, 200],
        impact: [6, 200],
        kill: [5, 250],
        step: [3, 300],
        reaction: [4, 300],
        ui: [4, 120],
        hover: [3, 150],
        sig: [3, 300],
        fall: [3, 250],
        status: [3, 250],
        page: [4, 200],
        voice: [4, 200],
      };
      // At most this many of a category sound at once (the oldest of the same category gives way).
      this.catMax = {
        shot: 7,
        impact: 6,
        kill: 4,
        step: 3,
        reaction: 3,
        boss: 2,
        ability: 4,
        alert: 2,
        action: 8,
        ui: 3,
        hover: 1,
        sig: 2,
        fall: 3,
        status: 3,
        spell: 3,
        page: 3,
        voice: 4,
      };
      // Texture: many towers make one bed of small sounds. A new one never cuts off another of its kind (it is
      // left out instead: nobody misses it, but everybody hears a cut), and the same sound keeps this many ms
      // between two starts, give or take a quarter, so a row of archers is never a machine gun.
      this.gap = { shot: 125, impact: 115, step: 190, sig: 260, status: 170, fall: 90, reaction: 210 };
      // Faster game, same number of sounds: at x3 three times as much happens, but the ear is no quicker. The gaps
      // and the windows of the texture sounds widen with the speed (setSpeed), so a fight stays a texture.
      this.pace = 1;
      this.nextOk = new Map();
      this.rand = Math.random;
      this.densityMs = 150;
      this.dedupeMs = 45; // the same sound twice within this is one sound
      this.hist = new Map(); // key -> start times (ms), oldest first
      this.stats = { started: 0, stolen: 0, dropped: 0, limited: 0, maxActive: 0 };
    }
    prune(now) {
      const v = this.voices;
      let w = 0;
      for (let r = 0; r < v.length; r++) if (v[r].end > now && !v[r].dead) v[w++] = v[r];
      v.length = w;
    }
    // Starts of `key` within the last `win` ms (old entries are dropped as a side effect). Notes scheduled ahead
    // (a flourish of four) do not count yet, so they cannot silence a click that happens now.
    count(key, now, win) {
      const h = this.hist.get(key);
      if (!h) return 0;
      while (h.length && h[0] <= now - win) h.shift();
      let n = 0;
      for (let i = 0; i < h.length; i++) if (h[i] > now - win && h[i] <= now + 1) n++;
      return n;
    }
    record(key, now) {
      let h = this.hist.get(key);
      if (!h) {
        h = [];
        this.hist.set(key, h);
      }
      h.push(now);
      if (h.length > 160) h.shift();
    }
    // Density gain for a new start of `id`: 1 / sqrt(1 + 0.6 n), n = starts of the same sound in the last 150 ms.
    density(id, now) {
      return 1 / Math.sqrt(1 + 0.6 * this.count('id:' + id, now, this.densityMs));
    }
    // How long the fight has been thick, 0..1: shots and hits started in the last 4 s.
    busy(now) {
      return clamp((this.count('busy', now, 4000) - 20) / 50, 0, 1);
    }
    active(cat) {
      let n = 0;
      for (const v of this.voices) if (!cat || v.cat === cat) n++;
      return n;
    }
    // Lowest priority first, then the oldest, among voices passing `filter`.
    victim(filter) {
      let best = null;
      for (const v of this.voices) {
        if (!filter(v)) continue;
        if (!best || v.pri < best.pri || (v.pri === best.pri && v.start < best.start)) best = v;
      }
      return best;
    }
    // Decides whether a sound may start now. Returns null (dropped) or { gain, steal: [voices to fade out] }.
    admit(id, cat, pri, now) {
      this.prune(now);
      const c = cat,
        gap = (this.gap[c] || 0) * this.pace; // set for the texture of a fight only
      const lim = this.rate[c];
      if (lim && this.count('cat:' + c, now, lim[1] * (gap ? this.pace : 1)) >= lim[0]) {
        this.stats.limited++;
        return null;
      }
      if (
        this.count('id:' + id, now, this.dedupeMs) > 0 &&
        (c === 'ui' || c === 'hover' || c === 'action' || c === 'alert' || c === 'boss')
      ) {
        this.stats.dropped++;
        return null;
      }
      const next = gap ? this.nextOk.get(id) : undefined;
      if (next > now && next < now + 2 * gap) {
        this.stats.limited++;
        return null;
      }
      const steal = [],
        yields = (v) => !v || v.pri > pri || (gap && (v.pri === pri || v.end - now > 0.4 * (v.end - v.start))); // and it never cuts anything short that is still saying something
      // Category cap: the oldest of the same category gives way.
      const cm = this.catMax[c];
      if (cm && this.active(c) >= cm) {
        const v = this.victim((x) => x.cat === c && steal.indexOf(x) < 0);
        if (yields(v)) {
          this.stats.dropped++;
          return null;
        }
        steal.push(v);
      }
      // Global cap: UI may use every slot; everything else leaves uiReserve free for UI.
      const ui = (x) => x === 'ui' || x === 'hover' || x === 'page' || x === 'voice',
        isUi = ui(c);
      const cap = isUi ? this.max : this.max - this.uiReserve;
      const inScope = (x) => isUi || !ui(x.cat);
      let n = 0,
        total = 0;
      for (const v of this.voices)
        if (steal.indexOf(v) < 0) {
          total++;
          if (inScope(v)) n++;
        }
      while (n >= cap || total >= this.max) {
        const v = this.victim((x) => inScope(x) && steal.indexOf(x) < 0);
        if (yields(v)) {
          this.stats.dropped++;
          return null;
        }
        steal.push(v);
        n--;
        total--;
      }
      const gain = this.density(id, now);
      this.record('id:' + id, now);
      this.record('cat:' + c, now);
      if (gap) {
        this.nextOk.set(id, now + gap * (0.75 + 0.5 * this.rand()));
        if (c === 'shot' || c === 'impact') this.record('busy', now);
      }
      return { gain, steal };
    }
    // Adds an admitted voice: { id, cat, pri, start, end, stop(now) }.
    add(v, now) {
      this.voices.push(v);
      this.stats.started++;
      this.stats.maxActive = Math.max(this.stats.maxActive, this.voices.length);
      if (this.onAdd) this.onAdd(v, now);
    }
    kill(v, now) {
      if (v.dead) return;
      v.dead = true;
      this.stats.stolen++;
      if (v.stop) v.stop(now);
    }
    reset() {
      this.voices.length = 0;
      this.hist.clear();
      this.nextOk.clear();
    }
  }

  // ---------- spatial ----------
  // Screen position to pan, level, air and room: pan = clamp((sx - viewCX) / (viewW / 2)) * 0.65. Away from the
  // middle of the view a sound is a little quieter (-2 dB at the edge, easing on to -6 dB past it), duller and
  // wetter; higher on screen (further away in the diorama) is darker, 5 kHz at the bottom to 3.5 kHz at the top.
  // Zoomed out below the default gives up to -2 dB; zoomed in, what is near the middle of the view comes up to
  // 1.5 dB closer and clearer. view = { x, y, w, h } in world (screen-space) units.
  // `wet` is a suggested reverb send, 0.09 (close) to 0.24 (far). Writes into `out` (no allocation per call).
  function spatialize(sx, sy, view, zoomRel, out) {
    out = out || {};
    const w = view && view.w > 0 ? view.w : 1440,
      h = view && view.h > 0 ? view.h : 900;
    const x0 = view ? view.x : 0,
      y0 = view ? view.y : 0;
    const dx = (sx - x0 - w / 2) / (w / 2),
      dy = (sy - y0 - h / 2) / (h / 2);
    out.pan = clamp(dx, -1, 1) * PAN_MAX;
    const m = 24; // a sound just past the edge is still "on screen"
    out.onScreen = sx >= x0 - m && sx <= x0 + w + m && sy >= y0 - m && sy <= y0 + h + m;
    const d = Math.sqrt(dx * dx + dy * dy),
      near = Math.min(1, d);
    const past = clamp((Math.max(Math.abs(dx), Math.abs(dy)) - 1) / 0.35, 0, 1); // 0 at the edge, 1 a third of a view beyond
    const z = typeof zoomRel === 'number' && zoomRel > 0 ? zoomRel : 1;
    const far = clamp((1 - z) / 0.3, 0, 1);
    const close = clamp((z - 1) / 1.2, 0, 1) * (1 - near * near);
    out.gainDb = -2 * near * near - 4 * past - 2 * far + 1.5 * close;
    const v = clamp((sy - y0) / h, 0, 1); // 0 top .. 1 bottom
    out.lpHz =
      3500 *
      Math.pow(5000 / 3500, v) *
      (1 - 0.15 * near * near) *
      (1 - 0.3 * past) *
      (1 - 0.1 * far) *
      (1 + 0.15 * close);
    out.wet = 0.09 + 0.06 * near * near + 0.05 * past + 0.04 * far;
    return out;
  }

  // ---------- master processing helpers ----------
  // The automatic makeup gain every Web Audio DynamicsCompressorNode applies (Chromium/WebKit/Gecko share the
  // kernel): (1 / Saturate(1, k)) ^ 0.6. The mix undoes it with a gain after each compressor, so the glue and the
  // limiter only ever reduce peaks; a quiet sound leaves the master at unity.
  function compressorMakeup(thresholdDb, kneeDb, ratio) {
    const lin = (db) => Math.pow(10, db / 20),
      dB = (x) => 20 * Math.log10(x);
    const lt = lin(thresholdDb),
      slope = 1 / ratio;
    const kneeCurve = (x, k) => (x < lt ? x : lt + (1 - Math.exp(-k * (x - lt))) / k);
    const slopeAt = (x, k) => {
      if (x < lt) return 1;
      const x2 = x * 1.001;
      return (dB(kneeCurve(x2, k)) - dB(kneeCurve(x, k))) / (dB(x2) - dB(x));
    };
    const xk = lin(thresholdDb + kneeDb);
    let minK = 0.1,
      maxK = 10000,
      k = 5;
    for (let i = 0; i < 15; i++) {
      if (slopeAt(xk, k) < slope) maxK = k;
      else minK = k;
      k = Math.sqrt(minK * maxK);
    }
    const ktDb = thresholdDb + kneeDb,
      kt = lin(ktDb);
    const yKneeDb = dB(kneeCurve(kt, k));
    const sat1 = 1 < kt ? kneeCurve(1, k) : lin(yKneeDb + slope * (0 - ktDb));
    return Math.pow(1 / sat1, 0.6);
  }
  // Soft clipper curve: linear up to `knee`, then a tanh approach to the ceiling. Inputs past +-1 hold the end
  // value, so nothing leaves the master above the ceiling.
  function clipCurve(ceiling, knee, n) {
    n = n || 4097;
    const c = new Float32Array(n),
      room = ceiling - knee;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1,
        a = Math.abs(x);
      const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
      c[i] = x < 0 ? -y : y;
    }
    return c;
  }
  // Gentle warmth: unity slope for quiet sound, a tanh that rounds the peaks, and a trace of asymmetry (second
  // harmonic, like tape). The curve covers inputs of +-`span`; at -12 dBFS the harmonics stay under -45 dB.
  const WARM_SPAN = 2;
  function warmCurve(drive, asym, n) {
    n = n || 4097;
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * WARM_SPAN;
      const y = Math.tanh(drive * x) / drive;
      c[i] = (y + (asym * y * y) / (1 + y * y)) / WARM_SPAN;
    }
    return c;
  }
  // The transfer curve of an envelope follower: a mean absolute level (already multiplied by `scale`) in dB, from
  // loDb (no effect) to hiDb (the full `amount`), eased at both ends so it never switches.
  function followCurve(loDb, hiDb, amount, scale, n) {
    n = n || 4097;
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = Math.max(0, (i / (n - 1)) * 2 - 1) / scale;
      const u = clamp((gainToDb(x) - loDb) / (hiDb - loDb), 0, 1);
      c[i] = amount * u * u * (3 - 2 * u);
    }
    return c;
  }
  // What a group's duck gain does from `now` on, given its open windows [{ db, from, until }]: steps
  // [{ t, db }], each the deepest window open at that time. Overlaps never add up.
  function duckPlan(list, now) {
    const ts = [now];
    for (const w of list) {
      if (w.from > now) ts.push(w.from);
      if (w.until > now) ts.push(w.until);
    }
    ts.sort((a, b) => a - b);
    const out = [];
    for (const t of ts) {
      let db = 0;
      for (const w of list) if (w.from <= t && w.until > t && w.db < db) db = w.db;
      if (!out.length || out[out.length - 1].db !== db) out.push({ t, db });
    }
    return out;
  }

  // ---------- the space ----------
  // Two rooms, as impulse responses. rt: seconds to decay 60 dB below about 1 kHz; rtHi: the same at 4 kHz.
  // diff: diffuser stage lengths (ms); lines: the feedback delays (ms, nudged to prime sample counts);
  // early: reflections [ms, gain, pan]; earlyMix: their share of the energy.
  const SPACES = {
    table: {
      seconds: 1.0,
      rt: 0.62,
      rtHi: 0.34,
      predelay: 0.015,
      diff: [5, 9, 17, 29],
      lowCut: 240,
      highCut: 5200,
      earlyMix: 0.3,
      modMs: 0.12,
      seed: 0x51f15e,
      lines: [11.3, 12.9, 14.1, 15.7, 17.3, 18.7, 20.3, 21.9, 23.1, 24.7, 26.3, 27.9, 29.3, 31.1, 32.9, 34.7],
      early: [
        [0, 0.9, -0.5],
        [2.9, 0.8, 0.6],
        [6.1, -0.62, 0.15],
        [8.7, 0.55, -0.8],
        [12.7, -0.45, 0.75],
        [17.3, 0.36, -0.2],
      ],
    },
    valley: {
      seconds: 2.2,
      rt: 2.2,
      rtHi: 1.05,
      predelay: 0.027,
      diff: [7, 17, 31, 53],
      lowCut: 210,
      highCut: 4300,
      earlyMix: 0.07,
      modMs: 0.35,
      seed: 0x7a11ce,
      lines: [31.3, 34.1, 37.3, 40.7, 43.9, 47.1, 50.3, 53.9, 57.1, 60.7, 63.7, 67.3, 71.1, 74.9, 78.7, 83.3],
      early: [
        [0, 0.7, 0.7],
        [7.3, 0.6, -0.65],
        [16.9, -0.5, 0.3],
        [29.3, 0.42, -0.35],
      ],
    },
  };
  function primeAtLeast(n) {
    for (n = Math.max(2, Math.round(n)); ; n++) {
      let p = true;
      for (let k = 2; k * k <= n; k++)
        if (n % k === 0) {
          p = false;
          break;
        }
      if (p) return n;
    }
  }
  // Orthonormal 16-point Hadamard transform, in place.
  function hadamard16(x) {
    for (let len = 1; len < 16; len <<= 1) {
      for (let i = 0; i < 16; i += len << 1) {
        for (let j = i; j < i + len; j++) {
          const a = x[j],
            b = x[j + len];
          x[j] = a + b;
          x[j + len] = a - b;
        }
      }
    }
    for (let i = 0; i < 16; i++) x[i] *= 0.25;
  }
  // Computes an impulse response in slices: job.step(ms) returns true when done, then job.left and job.right hold it.
  // An impulse goes through four diffuser stages (16 channels: spread delays, random signs, Hadamard mix) into a
  // network of 16 delay lines with a Householder matrix. Each line has a one-pole absorber set so the whole decays
  // in rt at low and rtHi at high frequencies, and its length drifts very slowly, which breaks up any ringing.
  // Even lines feed the left, odd lines the right, so the two sides are decorrelated. Energy is 1 on each side.
  function spaceJob(spec, sr) {
    const N = 16,
      TAU = Math.PI * 2;
    let s = spec.seed >>> 0;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const pre = Math.round(spec.predelay * sr),
      n = Math.round(spec.seconds * sr),
      body = n - pre;
    const L = new Float32Array(n),
      R = new Float32Array(n);
    // Diffuser.
    const stages = spec.diff.map((ms) => {
      const st = { buf: [], len: [], sg: [], k: new Int32Array(N) };
      const total = (ms / 1000) * sr;
      const order = Array.from({ length: N }, (_, i) => i); // which channel gets which slot of the spread
      for (let i = N - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1)),
          t = order[i];
        order[i] = order[j];
        order[j] = t;
      }
      for (let c = 0; c < N; c++) {
        const d = Math.max(1, Math.round((total * (order[c] + rnd())) / N));
        st.len.push(d);
        st.buf.push(new Float32Array(d));
        st.sg.push(rnd() < 0.5 ? -1 : 1);
      }
      return st;
    });
    const diffEnd = Math.ceil((spec.diff.reduce((a, b) => a + b, 0) / 1000) * sr) + 8;
    // Network.
    const lines = [],
      w = (TAU * 4000) / sr,
      cw = Math.cos(w);
    for (let c = 0; c < N; c++) {
      const d = primeAtLeast((spec.lines[c] / 1000) * sr);
      const g = Math.pow(10, (-3 * d) / (spec.rt * sr)),
        gh = Math.pow(10, (-3 * d) / (spec.rtHi * sr));
      const r2 = (gh / g) * (gh / g),
        A = 1 - r2,
        Bq = 1 - r2 * cw;
      const b = r2 < 1 ? (Bq - Math.sqrt(Math.max(0, Bq * Bq - A * A))) / A : 0; // |k(1-b)/(1-b z^-1)| = gh at 4 kHz
      const size = d + Math.ceil((spec.modMs / 1000) * sr) + 4;
      lines.push({
        d,
        g: g * (1 - b),
        b,
        lp: 0,
        buf: new Float32Array(size),
        size,
        dep: (spec.modMs / 1000) * sr * 0.5,
        w: 0,
        ph: rnd() * TAU,
        dph: (TAU * (0.35 + 0.5 * rnd()) * 32) / sr,
        from: 0,
        inc: 0,
        out: c & 1,
        sg: rnd() < 0.5 ? -1 : 1,
      });
    }
    const x = new Float64Array(N),
      y = new Float64Array(N);
    let i = 0;
    const run = (end) => {
      for (; i < end; i++) {
        const diffusing = i < diffEnd;
        if (diffusing) {
          const v = i === 0 ? 0.25 : 0;
          for (let c = 0; c < N; c++) x[c] = v;
          for (const st of stages) {
            for (let c = 0; c < N; c++) {
              const bf = st.buf[c],
                k = st.k[c],
                o = bf[k];
              bf[k] = x[c];
              st.k[c] = k + 1 >= st.len[c] ? 0 : k + 1;
              x[c] = o * st.sg[c];
            }
            hadamard16(x);
          }
        }
        let sum = 0,
          l = 0,
          r = 0;
        for (let c = 0; c < N; c++) {
          const ln = lines[c];
          if ((i & 31) === 0) {
            // the drift, updated every 32 samples and ramped between
            const next = ln.d + ln.dep * (1 + Math.sin((ln.ph += ln.dph)));
            if (i === 0) ln.from = next;
            ln.inc = (next - ln.from) / 32;
          }
          ln.from += ln.inc;
          let p = ln.w - ln.from;
          if (p < 0) p += ln.size;
          const q = p | 0,
            a = ln.buf[q],
            e = ln.buf[q + 1 >= ln.size ? 0 : q + 1],
            v = a + (e - a) * (p - q);
          ln.lp = v * ln.g + ln.b * ln.lp;
          y[c] = ln.lp;
          sum += ln.lp;
          if (ln.out) r += ln.lp * ln.sg;
          else l += ln.lp * ln.sg;
          if (diffusing) {
            if (ln.out) r += x[c] * 0.7;
            else l += x[c] * 0.7;
          }
        }
        sum *= 2 / N;
        for (let c = 0; c < N; c++) {
          const ln = lines[c];
          ln.buf[ln.w] = y[c] - sum + (diffusing ? x[c] : 0);
          if (++ln.w >= ln.size) ln.w = 0;
        }
        L[pre + i] = l;
        R[pre + i] = r;
      }
    };
    const biquad = (d, type, f) => {
      const ww = (TAU * f) / sr,
        cs = Math.cos(ww),
        al = Math.sin(ww) / Math.SQRT2,
        hp = type === 'highpass',
        a0 = 1 + al;
      const b1 = (hp ? -(1 + cs) : 1 - cs) / a0,
        b0 = Math.abs(b1) / 2,
        a1 = (-2 * cs) / a0,
        a2 = (1 - al) / a0;
      let z1 = 0,
        z2 = 0;
      for (let k = 0; k < d.length; k++) {
        const v = d[k],
          o = b0 * v + z1;
        z1 = b1 * v - a1 * o + z2;
        z2 = b0 * v - a2 * o;
        d[k] = o;
      }
    };
    const energy = (d) => {
      let e = 0;
      for (let k = 0; k < d.length; k++) e += d[k] * d[k];
      return e;
    };
    const scale = (d, k) => {
      for (let q = 0; q < d.length; q++) d[q] *= k;
    };
    const finish = () => {
      // The room's own energy, then the early reflections at their share of it, each a small soft pulse.
      for (const d of [L, R]) scale(d, Math.sqrt((1 - spec.earlyMix) / (energy(d) || 1)));
      const eL = new Float32Array(n),
        eR = new Float32Array(n),
        a = 1 - Math.exp((-TAU * 3500) / sr);
      for (const [ms, g, pan] of spec.early) {
        const at = pre + Math.round((ms / 1000) * sr),
          itd = Math.round(Math.abs(pan) * 0.0006 * sr);
        let v = g;
        for (let k = 0; k < 96 && at + k + itd < n; k++) {
          eL[at + k + (pan > 0 ? itd : 0)] += v * Math.sqrt((1 - pan) / 2);
          eR[at + k + (pan < 0 ? itd : 0)] += v * Math.sqrt((1 + pan) / 2);
          v *= 1 - a;
        }
      }
      for (const [d, e] of [
        [L, eL],
        [R, eR],
      ]) {
        const k = Math.sqrt(spec.earlyMix / (energy(e) || 1));
        for (let q = 0; q < n; q++) d[q] += e[q] * k;
        biquad(d, 'highpass', spec.lowCut);
        biquad(d, 'lowpass', spec.highCut);
        const fade = Math.round(n * 0.15);
        for (let q = 0; q < fade; q++) d[n - fade + q] *= 0.5 + 0.5 * Math.cos((Math.PI * (q + 1)) / fade);
        for (let q = 0; q < pre; q++) d[q] = 0;
        scale(d, 1 / Math.sqrt(energy(d) || 1));
      }
    };
    return {
      done: false,
      left: L,
      right: R,
      rate: sr,
      step(ms) {
        if (this.done) return true;
        const t0 = Date.now();
        while (i < body) {
          run(Math.min(body, i + 512));
          if (Date.now() - t0 >= ms && i < body) return false;
        }
        finish();
        this.done = true;
        return true;
      },
    };
  }
  const spaces = new Map(); // 'table@48000' -> job
  function spaceFor(name, rate) {
    const key = name + '@' + rate;
    let j = spaces.get(key);
    if (!j) {
      j = spaceJob(SPACES[name], rate);
      spaces.set(key, j);
    }
    return j;
  }
  // The whole response now (offline renders and tests).
  function space(name, rate) {
    const j = spaceFor(name, rate);
    j.step(1e9);
    return j;
  }
  // The response as an AudioBuffer for ctx.
  function spaceBuffer(ctx, name) {
    const j = space(name, ctx.sampleRate),
      b = ctx.createBuffer(2, j.left.length, ctx.sampleRate);
    b.getChannelData(0).set(j.left);
    b.getChannelData(1).set(j.right);
    return b;
  }
  // Older name: a room of about `seconds`.
  function makeIR(ctx, seconds) {
    return spaceBuffer(ctx, seconds < 1.2 ? 'table' : 'valley');
  }

  // How much of each room is heard. Snow swallows the room and stands close; fog is dark; rain fills the distance.
  const AIR = {
    clear: { table: 1, valley: 1, hz: 4300 },
    snow: { table: 0.7, valley: 0.55, hz: 2400 },
    fog: { table: 0.9, valley: 1.05, hz: 1700 },
    rain: { table: 0.95, valley: 0.8, hz: 3400 },
    storm: { table: 0.95, valley: 0.95, hz: 3000 },
    wind: { table: 0.9, valley: 1.1, hz: 3800 },
  };
  const SEASON_AIR = [0.9, 1, 0.95, 1.1]; // valley level in winter, spring, summer, autumn

  // Windows opened by important voices: dB per group (the voice itself plays on the ability bus, untouched).
  const WINDOWS = {
    boss: { combat: -4, ambience: -3, music: -2.5 },
    ability: { combat: -3, ambience: -2, music: -1.5 },
    alert: { combat: -4, ambience: -2.5, music: -1.5 },
    spell: { combat: -4, ambience: -1.5, music: -1 },
    act: { combat: -3, ambience: -1.5 },
  };
  // What the player just did or won is heard over the fight too (these play on the interface bus). Not its small
  // notes: a coin or a mallet never moves the mix.
  const ACTS =
    /^(build|upgrade|sell|merge|mastery|repair|wave_clear|wave_call|achievement|unlock|boon_(offer|pick|fabled))$/;

  // ---------- the graph ----------
  const GROUPS = ['master', 'music', 'ambience', 'sfx', 'combat', 'ability', 'ui'];
  // Fader positions shared by every graph (the live one and offline test renders).
  const volumes = { master: 1, music: 1, ambience: 1, sfx: 1, combat: 1, ability: 1, ui: 1 };
  const state = {
    paused: false,
    modal: false,
    worldHz: 6000,
    muted: false,
    hidden: false,
    speedTrimDb: 0,
    pace: 1,
    season: 1,
    kind: 'clear',
    zoom: 1,
  };
  // Fader gain per group: music.js and ambience.js apply their volume once themselves, the fader once more.
  const groupGain = (k) =>
    k === 'music' || k === 'ambience' ? clamp(volumes[k], 0, 1) * TRIM[k] : fader(volumes[k]) * (TRIM[k] || 1);
  const TRIM = { music: 1.2, ambience: 1.7, combat: 0.75 }; // static balance between the buses
  // The rooms carry unit energy, all of it below about 5 kHz, so in that band they are some 8 dB louder than their
  // send. These levels bring them back to discreet: about 12 dB under the dry sound for a small hit.
  const TABLE_LEVEL = 0.55,
    VALLEY_LEVEL = 0.5;
  // How far the world steps back: behind the pause, and (gentler) behind an open page or a choice of boons.
  const world = () =>
    state.paused
      ? { hz: 800, gain: 0.5, music: 0.8 }
      : state.modal
        ? { hz: 1500, gain: 0.63, music: 0.82 }
        : { hz: 20000, gain: 1, music: 1 };
  const isOffline = (c) => !!(globalThis.OfflineAudioContext && c instanceof globalThis.OfflineAudioContext);

  class MixGraph {
    constructor(ctx) {
      this.ctx = ctx;
      this.pool = new VoicePool();
      this.pool.pace = state.pace;
      const c = ctx;
      const gain = (v) => {
        const g = c.createGain();
        g.gain.value = v === undefined ? 1 : v;
        return g;
      };
      const filter = (type, f, q) => {
        const b = c.createBiquadFilter();
        b.type = type;
        b.frequency.value = f;
        b.Q.value = q || 0.707;
        return b;
      };
      this.makeup = { glue: compressorMakeup(-21, 12, 2), limiter: compressorMakeup(-3, 0, 20) };

      // Master chain.
      this.out = gain(state.muted || state.hidden ? 0 : 1);
      this.out.connect(c.destination);
      this.clip = c.createWaveShaper();
      this.clip.curve = clipCurve(dbToGain(CEILING_DB), 0.6);
      this.clip.oversample = 'none'; // oversampling filters can overshoot the curve's ceiling
      this.clip.connect(this.out);
      this.limTrim = gain(1 / this.makeup.limiter);
      this.limTrim.connect(this.clip);
      this.limiter = c.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.001;
      this.limiter.release.value = 0.08;
      this.limiter.connect(this.limTrim);
      this.glueTrim = gain(1 / this.makeup.glue);
      this.glueTrim.connect(this.limiter);
      this.glue = c.createDynamicsCompressor();
      this.glue.threshold.value = -21;
      this.glue.knee.value = 12;
      this.glue.ratio.value = 2;
      this.glue.attack.value = 0.03;
      this.glue.release.value = 0.3;
      this.glue.connect(this.glueTrim);
      this.hp = filter('highpass', 40, 0.707);
      this.hp.connect(this.glue);
      this.warm = this.shaper(warmCurve(0.55, 0.03), '2x');
      this.warm.out.connect(this.hp); // the high-pass also takes away the asymmetry's DC
      this.master = gain(fader(volumes.master));
      this.master.connect(this.warm.in);

      // Pause filter for the world (not UI, and not the music, which closes its own filter).
      this.pauseGain = gain(world().gain);
      this.pauseGain.connect(this.master);
      this.pauseLp = filter('lowpass', world().hz, 0.6);
      this.pauseLp.connect(this.pauseGain);

      // Groups: { in, vol, duck, wins }.
      const group = (dest, pre) => {
        const g = { in: gain(1), vol: gain(1), duck: gain(1), wins: [] };
        if (pre) {
          g.in.connect(pre);
          pre.connect(g.vol);
        } else g.in.connect(g.vol);
        g.vol.connect(g.duck);
        g.duck.connect(dest);
        return g;
      };
      this.g = {};
      // Music: warmth, width, fader, duck, then the slow ride under dense combat.
      this.musicPause = gain(world().music);
      this.musicPause.connect(this.master);
      this.musicRide = gain(1);
      this.musicRide.connect(this.musicPause);
      this.g.music = { in: gain(1), vol: gain(1), duck: gain(1), wins: [] };
      this.musicWarm = this.shaper(warmCurve(0.8, 0.05), '2x');
      this.g.music.in.connect(this.musicWarm.in);
      this.widen(this.musicWarm.out, this.g.music.vol);
      this.g.music.vol.connect(this.g.music.duck);
      this.g.music.duck.connect(this.musicRide);
      this.ambLp = filter('lowpass', state.worldHz, 0.6);
      this.ambZoom = gain(1); // close to the board there is less weather
      this.ambZoom.connect(this.pauseLp);
      this.g.ambience = group(this.ambZoom, this.ambLp);
      // World sfx: combat and ability sum through the world filter and the presence tamer, then the sfx fader and duck.
      this.worldLp = filter('lowpass', state.worldHz, 0.6);
      this.presence = filter('peaking', 3200, 0.6);
      this.presence.gain.value = 0;
      try {
        this.presence.gain.automationRate = 'k-rate';
      } catch (err) {
        /* stays a-rate */
      }
      this.worldLp.connect(this.presence);
      this.g.sfx = { in: this.worldLp, vol: gain(1), duck: gain(1), wins: [] };
      this.presence.connect(this.g.sfx.vol);
      this.g.sfx.vol.connect(this.g.sfx.duck);
      this.g.sfx.duck.connect(this.pauseLp);
      this.combatRide = gain(1);
      this.combatRide.connect(this.worldLp);
      this.g.combat = group(this.combatRide);
      this.g.ability = group(this.worldLp);
      // UI: its own fader, then a mirror of the sfx fader, straight to the master (no pause filter).
      this.uiSfx = gain(1);
      this.uiSfx.connect(this.master);
      this.g.ui = group(this.uiSfx);

      // The two rooms. Each return passes a level (season, weather, zoom) and a ride (dense combat dries it a little).
      const room = (dest) => {
        const r = { conv: c.createConvolver(), lp: filter('lowpass', 4300, 0.5), level: gain(0), ride: gain(1) };
        r.conv.normalize = false;
        r.conv.connect(r.lp);
        r.lp.connect(r.level);
        r.level.connect(r.ride);
        r.ride.connect(dest);
        return r;
      };
      this.table = room(this.worldLp);
      this.valley = room(this.pauseLp);
      this.sfxVerbIn = gain(1);
      this.sfxVerbIn.connect(this.table.conv);
      // Everything sent to the valley is taken after its faders, so a volume at 0 leaves no ghost of the room.
      this.valleySfx = gain(1); // mirrors the sfx fader
      this.valleySfx.connect(this.valley.conv);
      const send = (from, v, to) => {
        const g = gain(v);
        from.connect(g);
        g.connect(to);
        return g;
      };
      send(this.sfxVerbIn, 0.3, this.valleySfx);
      send(this.g.ability.duck, 0.09, this.valleySfx);
      send(this.g.music.duck, 0.18, this.valley.conv);
      send(this.g.ambience.duck, 0.06, this.valley.conv);
      this.valleyIn = gain(1);
      this.valleyIn.connect(this.valleySfx);
      this.loadSpaces();

      // Followers. The combat tap is taken before the reverb returns, so there is no feedback path.
      this.combatTap = gain(1); // mirrors the sfx fader
      this.g.combat.duck.connect(this.combatTap);
      const dense = this.follow(this.combatTap, 0.55, 8);
      this.drive(dense, followCurve(-34, -21, -0.2, 8), this.musicRide.gain); // up to -1.9 dB
      this.drive(dense, followCurve(-31, -17, -0.2, 8), this.combatRide.gain); // a crowd levels itself, up to -1.9 dB
      const dry = this.drive(dense, followCurve(-34, -21, -0.25, 8), this.table.ride.gain); // up to -2.5 dB
      dry.connect(this.valley.ride.gain);
      const band = filter('bandpass', 3200, 0.7);
      this.worldLp.connect(band);
      this.drive(this.follow(band, 5, 16), followCurve(-48, -32, -5, 16), this.presence.gain); // up to -5 dB

      // Legacy input (Sfx.bus): music and ambience still connect here until they use input('music'/'ambience').
      // The old chain was bus x0.4 -> 8 kHz lowpass; the level is kept so the music balance does not move.
      this.legacyIn = gain(0.4);
      // The legacy settings slider writes Sfx.bus.gain (0.5 x volume) directly; those writes land on a detached
      // param, so the sfx volume (now a fader here) cannot change the music level by accident.
      try {
        Object.defineProperty(this.legacyIn, 'gain', { value: gain(0.4).gain, configurable: true });
      } catch (err) {
        /* keep native */
      }
      const legacyLp = filter('lowpass', 8000, 0.5);
      this.legacyIn.connect(legacyLp);
      legacyLp.connect(this.g.music.in);
      // The legacy music reverb send (Sfx.verb) goes to the valley.
      this.musicVerbIn = gain(0.4);
      this.musicVerbIn.connect(this.valley.conv);

      this.pool.onAdd = (v) => this.openWindow(v);
      this.applyAir(0);
      for (const k of GROUPS) this.applyVolume(k, 0);
    }
    // A soft waveshaper over +-WARM_SPAN: { in, out }.
    shaper(curve, oversample) {
      const c = this.ctx,
        a = c.createGain(),
        w = c.createWaveShaper(),
        b = c.createGain();
      a.gain.value = 1 / WARM_SPAN;
      b.gain.value = WARM_SPAN;
      w.curve = curve;
      w.oversample = oversample;
      a.connect(w);
      w.connect(b);
      return { in: a, out: b };
    }
    // A slow, subtle width: the mid above 350 Hz, delayed by 9 and 17 ms and drifting, is added to the left and
    // taken from the right. The two taps drift in opposite directions, so no single note wanders far. In mono the two cancel, so nothing is lost on a phone speaker.
    widen(from, to) {
      const c = this.ctx;
      if (!c.createChannelMerger || !c.createDelay || !c.createOscillator) {
        from.connect(to);
        return;
      }
      const mono = c.createGain(),
        hp = c.createBiquadFilter(),
        side = c.createGain(),
        inv = c.createGain(),
        mg = c.createChannelMerger(2);
      from.connect(to);
      mono.channelCount = 1;
      mono.channelCountMode = 'explicit';
      hp.type = 'highpass';
      hp.frequency.value = 350;
      hp.Q.value = 0.5;
      side.gain.value = 0.13;
      inv.gain.value = -1;
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.07;
      from.connect(mono);
      mono.connect(hp);
      for (const [t, dt] of [
        [0.0091, 0.0013],
        [0.0173, -0.0019],
      ]) {
        const d = c.createDelay(0.05),
          dep = c.createGain();
        d.delayTime.value = t;
        dep.gain.value = dt;
        lfo.connect(dep);
        dep.connect(d.delayTime);
        hp.connect(d);
        d.connect(side);
      }
      lfo.start();
      side.connect(mg, 0, 0);
      side.connect(inv);
      inv.connect(mg, 0, 1);
      mg.connect(to);
    }
    // A smoothed mean absolute level of `from`, times `scale`: rectifier, then two lowpasses at `hz`.
    follow(from, hz, scale) {
      const c = this.ctx,
        mono = c.createGain(),
        abs = c.createWaveShaper(),
        a = c.createBiquadFilter(),
        b = c.createBiquadFilter();
      mono.channelCount = 1;
      mono.channelCountMode = 'explicit';
      mono.gain.value = 1;
      abs.curve = new Float32Array([1, 0, 1]);
      a.type = b.type = 'lowpass';
      a.frequency.value = b.frequency.value = hz;
      a.Q.value = b.Q.value = -6; // dB: no overshoot
      const g = c.createGain();
      g.gain.value = scale;
      from.connect(mono);
      mono.connect(abs);
      abs.connect(a);
      a.connect(b);
      b.connect(g);
      return g;
    }
    // Drives an AudioParam from a follower through a transfer curve.
    drive(level, curve, param) {
      const w = this.ctx.createWaveShaper();
      w.curve = curve;
      level.connect(w);
      w.connect(param);
      return w;
    }
    // Puts the rooms into the convolvers: at once in an offline render, else computed in 3 ms slices.
    loadSpaces() {
      const c = this.ctx,
        set = (name) => {
          this[name].conv.buffer = spaceBuffer(c, name);
        };
      if (isOffline(c) || typeof setTimeout !== 'function') {
        set('table');
        set('valley');
        return;
      }
      const todo = ['table', 'valley'];
      const next = () => {
        if (!todo.length || c.state === 'closed') return;
        if (spaceFor(todo[0], c.sampleRate).step(3)) set(todo.shift());
        setTimeout(next, 4);
      };
      setTimeout(next, 0);
    }
    now() {
      return this.ctx.currentTime;
    }
    input(name) {
      if (name === 'legacy') return this.legacyIn;
      if (name === 'sfx') return this.g.combat.in;
      const g = this.g[name];
      return g ? g.in : this.g.combat.in;
    }
    // Reverb sends: 'sfx' the tabletop room (with a little valley), 'valley' the long one for effects, 'music'.
    verb(name) {
      return name === 'music' ? this.musicVerbIn : name === 'valley' ? this.valleyIn : this.sfxVerbIn;
    }
    param(p, v, tc) {
      const t = this.ctx.currentTime;
      if (tc && p.setTargetAtTime) {
        if (p.cancelScheduledValues) p.cancelScheduledValues(t);
        p.setTargetAtTime(v, t, tc);
      } else p.value = v;
    }
    applyVolume(group, tc) {
      const v = groupGain(group);
      if (group === 'master') this.param(this.master.gain, v, tc);
      else if (group === 'sfx') {
        this.param(this.g.sfx.vol.gain, v, tc);
        this.param(this.uiSfx.gain, v, tc);
        this.param(this.valleySfx.gain, v, tc);
        this.param(this.combatTap.gain, v, tc);
      } else if (this.g[group]) this.param(this.g[group].vol.gain, v, tc);
    }
    // Dips a group by dB for ms, with a smooth attack (about 100 ms) and a slow release (most of a second). Music
    // moves at half that speed, so a busy wave never pumps it.
    // Overlapping dips take the deepest at each moment. at: context time it starts, default now.
    duck(group, db, ms, at) {
      const g = this.g[group];
      if (!g || !(ms > 0) || !(db < 0)) return;
      const t = this.ctx.currentTime,
        from = Math.max(t, at || 0);
      g.wins = g.wins.filter((w) => w.until > t);
      if (g.wins.length > 24) g.wins.shift();
      g.wins.push({ db: Math.max(-12, db), from, until: from + ms / 1000 });
      const p = g.duck.gain,
        plan = duckPlan(g.wins, t);
      if (!p.setTargetAtTime) {
        p.value = dbToGain(plan[0].db);
        return;
      }
      if (p.cancelScheduledValues) p.cancelScheduledValues(t);
      let prev = 0;
      for (const s of plan) {
        p.setTargetAtTime(
          dbToGain(s.db),
          s.t,
          s.db < prev ? (group === 'music' ? 0.09 : 0.035) : group === 'music' ? 0.6 : 0.28,
        );
        prev = s.db;
      }
    }
    // An important voice makes room for itself while its main part sounds.
    openWindow(v) {
      const w = WINDOWS[v.cat] || (ACTS.test(v.id) && WINDOWS.act);
      if (!w) return;
      const ms = clamp((v.full || v.end - v.start) * 0.55, 200, 1300);
      for (const k in w) this.duck(k, w[k], ms, v.start / 1000);
    }
    applyAir(tc) {
      const a = AIR[state.kind] || AIR.clear,
        z = state.zoom;
      // zoomed out: more room; zoomed in: drier and closer
      const zoomDb = z < 1 ? 2 * clamp((1 - z) / 0.3, 0, 1) : -2.5 * clamp((z - 1) / 1.2, 0, 1);
      const k = dbToGain(zoomDb);
      this.param(this.table.level.gain, TABLE_LEVEL * a.table * k, tc);
      this.param(this.valley.level.gain, VALLEY_LEVEL * a.valley * (SEASON_AIR[state.season] || 1) * k, tc);
      this.param(
        this.ambZoom.gain,
        dbToGain(z < 1 ? 0.8 * clamp((1 - z) / 0.3, 0, 1) : -2 * clamp((z - 1) / 1.2, 0, 1)),
        tc,
      );
      this.param(this.table.lp.frequency, a.hz * 1.15, tc);
      this.param(this.valley.lp.frequency, a.hz, tc);
    }
    applyPause(tc) {
      const w = world();
      this.param(this.pauseLp.frequency, w.hz, tc);
      this.param(this.pauseGain.gain, w.gain, tc);
      this.param(this.musicPause.gain, w.music, tc);
    }
    applyWorld(tc) {
      this.param(this.worldLp.frequency, state.worldHz, tc);
      this.param(this.ambLp.frequency, state.worldHz, tc);
    }
    applyMute(tc) {
      this.param(this.out.gain, state.muted || state.hidden ? 0 : 1, tc);
    }
  }

  // ---------- public API ----------
  // The keys ux-shell's settings screen lists (group 'audio'). Changes go straight to the faders.
  const VOL_KEYS = {
    masterVolume: 'master',
    musicVolume: 'music',
    sfxVolume: 'sfx',
    uiVolume: 'ui',
    ambienceVolume: 'ambience',
  };
  const graphs = typeof WeakMap === 'function' ? new WeakMap() : null;
  const AudioMix = {
    live: null,
    volumes,
    state,
    CATS,
    ID_CAT,
    VoicePool,
    MixGraph,
    compressorMakeup,
    clipCurve,
    warmCurve,
    followCurve,
    duckPlan,
    makeIR,
    SPACES,
    AIR,
    WINDOWS,
    spaceJob,
    space,
    spaceBuffer,
    // The pure mapping, and a note of the zoom so the rooms can follow it.
    spatialize(sx, sy, view, zoomRel, out) {
      if (typeof zoomRel === 'number' && zoomRel > 0 && Math.abs(zoomRel - state.zoom) > 0.03) {
        state.zoom = zoomRel;
        if (this.live) this.live.applyAir(0.4);
      }
      return spatialize(sx, sy, view, zoomRel, out);
    },
    dbToGain,
    gainToDb,
    fader,
    catOf,
    targetDb,
    // Builds (once per context) and returns the graph for ctx. The first realtime context becomes AudioMix.live.
    init(ctx) {
      if (!ctx) return null;
      let m = graphs && graphs.get(ctx);
      if (!m) {
        this.syncVolumes();
        m = new MixGraph(ctx);
        if (graphs) graphs.set(ctx, m);
      }
      if (!this.live && !isOffline(ctx)) this.live = m;
      return m;
    },
    // Reads the faders from the settings. Done when the graph is built, because music.js and ambience.js register
    // their own defaults after this file has loaded.
    syncVolumes() {
      const S = globalThis.TDSettings;
      if (S && S.get)
        for (const k of Object.keys(VOL_KEYS)) {
          const v = S.get(k);
          if (typeof v === 'number') volumes[VOL_KEYS[k]] = clamp(v, 0, 1);
        }
    },
    // A graph for an offline render (tests, ?audiotest): same faders and state, its own voice pool.
    create(ctx) {
      const m = new MixGraph(ctx);
      if (graphs) graphs.set(ctx, m);
      return m;
    },
    graphFor(ctx) {
      return (graphs && graphs.get(ctx)) || null;
    },
    input(name) {
      return this.live ? this.live.input(name) : null;
    },
    verb(name) {
      return this.live ? this.live.verb(name) : null;
    },
    setVolume(group, v) {
      if (!(group in volumes)) return;
      volumes[group] = clamp(+v || 0, 0, 1);
      if (this.live) this.live.applyVolume(group, 0.03);
    },
    getVolume(group) {
      return volumes[group];
    },
    duck(group, db, ms) {
      if (this.live) this.live.duck(group, db, ms);
    },
    setPause(on) {
      state.paused = !!on;
      if (this.live) this.live.applyPause(on ? 0.08 : 0.3);
    },
    // A page, a menu or a choice lies over the board: the world is heard through it, softer and darker. The interface
    // and the voices are not touched. Pause goes further than this and wins.
    setModal(on) {
      if (state.modal === !!on) return;
      state.modal = !!on;
      if (this.live) this.live.applyPause(on ? 0.12 : 0.3);
    },
    setWorldFilter(hz) {
      state.worldHz = clamp(+hz || 6000, 500, 6000);
      if (this.live) this.live.applyWorld(0.6);
      // The weather is changing: read it once every listener has seen the event.
      clearTimeout(this._airTimer);
      this._airTimer = setTimeout(() => {
        const a = globalThis.Ambience;
        if (a) this.setAir({ season: a.season, kind: a.kind });
      }, 60);
      if (this._airTimer && this._airTimer.unref) this._airTimer.unref();
    },
    // The season (0 winter .. 3 autumn) and the weather, which shape the two rooms.
    setAir(o) {
      if (o && typeof o.season === 'number') state.season = ((o.season % 4) + 4) % 4;
      if (o && AIR[o.kind]) state.kind = o.kind;
      if (this.live) this.live.applyAir(1.2);
    },
    setMuted(on) {
      state.muted = !!on;
      if (this.live) this.live.applyMute(0.02);
    },
    // The tab went away or came back: everything fades (music.js then suspends the context), so no sound is frozen
    // in the middle and heard as a click on return.
    setHidden(on) {
      state.hidden = !!on;
      if (this.live) this.live.applyMute(on ? 0.06 : 0.25);
    },
    setSpeed(speed) {
      state.speedTrimDb = speed > 1.5 ? -1.5 : 0;
      state.pace = 1 + 0.7 * clamp(speed - 1, 0, 2);
      if (this.live) this.live.pool.pace = state.pace;
    },
    // A snapshot for the ?audiodebug overlay and the tests.
    debug() {
      const m = this.live;
      if (!m) return { voices: 0 };
      m.pool.prune(m.ctx.currentTime * 1000);
      const by = {};
      for (const v of m.pool.voices) by[v.cat] = (by[v.cat] || 0) + 1;
      return {
        voices: m.pool.voices.length,
        by,
        stats: m.pool.stats,
        volumes,
        state,
        glue: m.glue.reduction,
        limiter: m.limiter.reduction,
      };
    },
  };
  globalThis.AudioMix = AudioMix;

  // ---------- settings ----------
  AudioMix.VOL_KEYS = VOL_KEYS;
  const S = globalThis.TDSettings;
  if (S && S.register) {
    const slider = { kind: 'slider', min: 0, max: 1, step: 0.05, group: 'audio' };
    S.register('masterVolume', Object.assign({ def: 1, label: 'Master volume' }, slider));
    S.register('musicVolume', Object.assign({ def: 1, label: 'Music' }, slider));
    S.register('sfxVolume', Object.assign({ def: 1, label: 'Sound effects', tip: 'Towers, hits, abilities' }, slider));
    S.register(
      'uiVolume',
      Object.assign({ def: 1, label: 'Interface sounds', tip: 'Clicks, building, coins' }, slider),
    );
    S.register('ambienceVolume', Object.assign({ def: 1, label: 'Ambience', tip: 'Weather and wildlife' }, slider));
    S.register('hoverSfx', {
      def: false,
      label: 'Hover sounds',
      group: 'audio',
      tip: 'A soft tick when the pointer passes over a button',
    });
    for (const k of Object.keys(VOL_KEYS)) {
      const v = S.get(k);
      if (typeof v === 'number') volumes[VOL_KEYS[k]] = clamp(v, 0, 1);
    }
    if (S.onChange)
      S.onChange((key, value) => {
        if (VOL_KEYS[key] && typeof value === 'number') AudioMix.setVolume(VOL_KEYS[key], value);
      });
  }
})();
