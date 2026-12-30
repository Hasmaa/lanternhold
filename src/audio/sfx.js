// Sound effects: the Sfx facade. Owner: ws/audio-sfx-mix.
// Sounds come from SfxBank (synthesised variants, src/audio/sfx_bank.js) and play through AudioMix (buses, voice pool,
// limiter, src/audio/audio_mix.js). Loaded before src/scene/iso.js, because the saved settings are applied to Sfx when
// iso.js loads.
//
//   Sfx.cue(id, opts)        plays a bank sound: { sx, sy } world-screen position (pan, distance), db, midi
//                            (exact pitch), vel (0..1: how hard, so brighter and louder), when (context time),
//                            wet, cat, mix (an offline graph)
//   Sfx.notes(id, degrees)   an in-key figure: scale degrees of the music's pentatonic, e.g. coin [0, 2, 4]
//   Sfx.arp(id, n)           n rising notes of the chord sounding now
//   Sfx.cadence(opts)        dominant to tonic in the music's key (a cleared wave when the music is off)
//   Sfx.killNote(opts)       a kill: quick kills climb the scale, and kills in one frame are strummed, not stacked
//                            More options: semis (shift), lp (lowpass, Hz), and hit (seconds from now at which the
//                            sound's own climax lands, for recipes with a `peak`: a boss's wind-up)
//   Sfx.resolve(id)          the sound that can play for id right now: itself, or its nearest relative. Every id
//                            gives something, so an unknown name is never silent and never throws
//   Sfx.ui(name)             click, confirm, deny, open, close, hover (hover only with the 'hoverSfx' setting), and
//                            the pages: see UI_CUES below
//   Sfx.voice(speaker, text) a wordless voice speaks the line. Returns { ms, times, stop() }: how long it lasts and
//                            when each syllable falls (ms from now), so text can be revealed along with it
//   Sfx.play(name)           the legacy facade. With Sfx.v2 (set by the audio hooks), the names the hooks now
//                            voice from td:* events are muted here, so the old call sites need no change.
//   Sfx.preview(name)        plays one sound for the sound test, ignoring the gate and the group switches.
'use strict';

(function () {
  const clamp01 = (v) => Math.max(0, Math.min(1, +v || 0));
  const Bank = () => globalThis.SfxBank;
  const Mix = () => globalThis.AudioMix;

  // Legacy names -> what they play now. The v2 gate mutes the ones marked hooked (the hooks voice them).
  const SHOT_ID = {
    archer: 'archer_shot',
    cannon: 'cannon_shot',
    frost: 'frost_shot',
    fire: 'fire_shot',
    lightning: 'lightning_shot',
    thorn: 'thorn_shot',
    beacon: 'beacon_shot',
  };
  const LEGACY = {
    shot: { id: 'archer_shot', hooked: true },
    shell: { id: 'cannon_shot', hooked: true },
    frost: { id: 'frost_shot', hooked: true },
    fire: { id: 'fire_shot', hooked: true },
    zap: { id: 'lightning_shot', hooked: true },
    hit: { id: 'impact_arrow', hooked: true },
    kill: { fn: (s, o) => s.killNote(o), hooked: true },
    leak: { id: 'leak', hooked: true },
    build: { id: 'build', hooked: true },
    sell: { id: 'sell', hooked: true },
    upgrade: { id: 'upgrade', hooked: true },
    wave: { id: 'wave_start', hooked: true },
    win: { fn: (s, o) => s.stinger('win', o), hooked: true },
    lose: { fn: (s, o) => s.stinger('lose', o), hooked: true },
    click: { fn: (s, o) => s.ui('click', o) },
    confirm: { fn: (s, o) => s.ui('confirm', o) },
    deny: { fn: (s, o) => s.ui('deny', o) },
    open: { fn: (s, o) => s.ui('open', o) },
    close: { fn: (s, o) => s.ui('close', o) },
    hover: { fn: (s, o) => s.ui('hover', o) },
    coin: { fn: (s, o) => s.coin(o) },
  };
  // Legacy per-group switches (Settings, "hunt a harsh sound"): which bank sounds each one silences.
  function offGroup(id, cat) {
    const tower = cat === 'shot' && /^(archer|cannon|frost|fire|lightning)_/.exec(id);
    if (tower) return tower[1] === 'lightning' ? 'zap' : tower[1];
    if (id === 'arc') return 'zap';
    if (cat === 'alert' || cat === 'boss' || cat === 'spell') return 'horns';
    if (cat === 'ui' || cat === 'hover' || cat === 'action' || cat === 'page' || cat === 'voice') return 'ui';
    return 'combat';
  }

  // ----- the family tree of sounds -----
  // The next best sound for an id that is not baked (yet) or not known: the first rule that matches, then again from
  // there, down to a tap on wood. Known families first, then single words.
  const KIN = [
    [/^(\w+_[abc])4$/, '$1'],
    [/^(archer|cannon|frost|fire|lightning|thorn|beacon)(_\w+)$/, '$1_shot'],
    [/^sig_\w+$/, 'merge'],
    [/^(hit|fall)_(\w+)_big$/, '$1_$2'],
    [/^hit_\w+$/, 'impact_arrow'],
    [/^fall_\w+$/, 'hit_cloth'],
    [/^boss_\w+_(arrive|phase)$/, 'boss_roar'],
    [/^boss_\w+_death$/, 'boss_death'],
    [/^boss_\w+_cast$/, 'season_turn'],
    [/^boss_\w+$/, 'react_overload'],
    [/^react_\w*(frost|ice|prism|light)\w*$/, 'react_shatter'],
    [/^react_\w+$/, 'react_melt'],
    [/^impact_\w+$/, 'impact_arrow'],
    [/^sel_\w+$/, 'ui_click'],
    [/^voice_\w+$/, 'voice_wren'],
    [/^(bloom|dawn|nova)_arm$/, 'nova_arm'],
    [/^(bloom|dawn)(_\w+)?$/, 'nova'],
    [/^chart_locked$/, 'mallet_low'],
    // words, for ids nobody has told us about
    [/arrow|bow/, 'archer_shot'],
    [/bomb|shell|explo|blast|mine|quake/, 'impact_cannon'],
    [/ice|frost|snow|freez|avalanche/, 'impact_frost'],
    [/fire|burn|flame|phoenix|ember/, 'impact_fire'],
    [/zap|bolt|shock|storm|spark|wire/, 'impact_lightning'],
    [/thorn|root|vine|briar|hedge|sprout|leaf|bramble/, 'root'],
    [/poison|venom|slime|tar/, 'poison'],
    [/light|beam|glow|sun|lantern/, 'beacon_pulse'],
    [/boss|roar|giant/, 'boss_roar'],
    [/kill|dead|death|die/, 'kill'],
    [/heal|mend|regen/, 'heal'],
    [/shield|armou?r|plate|ward/, 'impact_shield'],
    [/wing|fly/, 'wing_beat'],
    [/step|walk|foot/, 'brute_step'],
    [/gold|coin|money|pay|bounty/, 'coin'],
    [/win|star|reward|trophy|record/, 'mallet'],
    [/err|den|lock|cannot|fail/, 'mallet_low'],
    [/page|book|paper|scroll|codex|almanac|story/, 'ui_open'],
    [/open|show|enter/, 'ui_open'],
    [/close|hide|exit|back/, 'ui_close'],
    [/hover|over|focus/, 'ui_hover'],
    [/shot|shoot/, 'archer_shot'],
    [/hit|impact|strike/, 'impact_arrow'],
    [/cast|spell|magic|ability/, 'nova_arm'],
    [/build|place|craft|buy/, 'build'],
    [/./, 'ui_click'],
  ];
  // What Sfx.ui() knows besides click, confirm, deny, open, close and hover: name -> [sound, options].
  const UI_CUES = {
    page: ['page_turn'],
    page_turn: ['page_turn'],
    flick: ['page_flick'],
    book_open: ['book_open'],
    book_close: ['book_close'],
    quill: ['quill'],
    chart_open: ['chart_open'],
    chart_close: ['book_close', { db: -2 }],
    chart_hover: ['chart_hover'],
    chart_select: ['chart_select'],
    chart_locked: ['chart_locked'],
    sail: ['chart_sail'],
    chart_sail: ['chart_sail'],
    card: ['page_flick'],
    card_hover: ['boon_hover'],
    card_pick: ['boon_pick'],
    tab: ['tab'],
    toggle: ['toggle'],
    slider: ['slider'],
    buy: ['stamp'],
    stamp: ['stamp'],
    star: ['star'],
    ember: ['ember'],
    unlock: ['unlock'],
    gift: ['gift_open'],
    thaw: ['isle_thaw'],
    lantern: ['lantern_lit'],
    achievement: ['achievement'],
  };

  // ----- voices -----
  // gap: seconds from one syllable to the next; swing: how many scale steps the melody of a sentence covers; lilt: how
  // uneven the rhythm is; db. The sound of each is in sfx_recipes.js (voice_<id>).
  const SPEAKERS = {
    wren: { gap: 0.118, swing: 3, lilt: 0.12, db: 0 },
    bram: { gap: 0.158, swing: 4, lilt: 0.3, db: 0 },
    isolde: { gap: 0.146, swing: 2, lilt: 0.04, db: -0.5 },
    cinder: { gap: 0.096, swing: 5, lilt: 0.35, db: -0.5 },
    tamsin: { gap: 0.17, swing: 4, lilt: 0.4, db: 0 },
    moss: { gap: 0.235, swing: 2, lilt: 0.2, db: 0 },
    lumen: { gap: 0.2, swing: 3, lilt: 0.1, db: -1 },
    king: { gap: 0.27, swing: 1, lilt: 0.08, db: 0.5 },
  };
  const VOICE_MAX_S = 2.6; // a long line trails off: the reader is ahead of it by then
  // A line as syllables: [{ at (s), step (scale steps from the speaker's middle), strong }]. The same line by the same
  // speaker is always said the same way. Pure, so the tests can read it.
  function phrase(speaker, text) {
    const sp = SPEAKERS[speaker] || SPEAKERS.wren,
      out = [];
    let h = 2166136261;
    const s = String(text === undefined || text === null ? '' : text);
    for (const ch of speaker + s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const rnd = () => {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return h / 4294967296;
    };
    let t = 0;
    for (const sentence of s.match(/[^.!?\u2026]+[.!?\u2026]*/g) || []) {
      const ask = /\?/.test(sentence),
        call = /!/.test(sentence),
        words = sentence.match(/[\p{L}\p{N}'\u2019]+[,;:\u2014-]?/gu) || [];
      const syl = [];
      for (const w of words) {
        const n = Math.max(
          1,
          Math.min(
            4,
            (
              w
                .toLowerCase()
                .replace(/e$/, '')
                .match(/[aeiouy\u00e0-\u00ff]+/g) || [1]
            ).length,
          ),
        );
        for (let k = 0; k < n; k++)
          syl.push({ strong: k === 0 && w.length > 3, pause: k === n - 1 && /[,;:\u2014-]$/.test(w) });
      }
      const n = syl.length;
      syl.forEach((q, i) => {
        // A sentence rises early and sinks to its end; a question turns up at the last; a call starts higher.
        const u = n > 1 ? i / (n - 1) : 1;
        let c = sp.swing * (0.55 * Math.sin(Math.PI * Math.min(1, u * 1.5)) - 0.65 * u);
        if (ask && u > 0.72) c += (sp.swing * 1.1 * (u - 0.72)) / 0.28;
        if (call) c += sp.swing * 0.35 * (1 - u);
        out.push({ at: t, step: Math.round(c + (rnd() - 0.5) * (1 + sp.swing * 0.35)), strong: q.strong || i === 0 });
        t +=
          sp.gap * (1 + (rnd() - 0.5) * 2 * sp.lilt) * (q.strong ? 1.1 : 1) * (call ? 0.94 : 1) + (q.pause ? 0.15 : 0);
      });
      t += 0.26;
    }
    // Only the first seconds are spoken. If that cuts a sentence, its last syllable sinks, so it sounds like an ending.
    const said = out.filter((q) => q.at <= VOICE_MAX_S);
    if (said.length < out.length && said.length) said[said.length - 1].step = -Math.ceil(sp.swing * 0.6);
    return said;
  }

  // Pentatonic subsets: major-ish scales take 0 2 4 7 9, minor-ish (a minor third) take 0 3 5 7 10.
  const PENTA_MAJ = [0, 2, 4, 7, 9],
    PENTA_MIN = [0, 3, 5, 7, 10];
  const SP = { pan: 0, gainDb: 0, lpHz: 0, onScreen: true };
  const VIEW = { x: 0, y: 0, w: 1440, h: 900 };
  const NO_OPTS = {};
  const LADDER_TOP = 4; // the highest step of the kill ladder (chord tones, so about an octave and a third)
  const LADDER_MAX = 77; // and its highest note
  const STRUM_S = 0.055; // kills in the same moment follow each other by this much
  // Seconds until a variant has sunk 30 dB below its loudest moment (measured when it was baked). A voice holds its
  // place in the pool that long; the faint rest rings on for free, so nothing has to be cut off for the next sound.
  const bodyOf = (e) => e.body || e.dur;
  const mod12 = (m) => ((m % 12) + 12) % 12;

  const Sfx = {
    ctx: null,
    bus: null,
    verb: null,
    rt: false, // true when Tone.js shares this AudioContext (music.js builds its Tone instruments then)
    v2: false, // set by initAudioHooks: sounds come from td:* events
    off: {}, // legacy group switches
    scene: null, // the running scene, for camera-relative panning (set by the audio hooks)
    lastVar: {}, // id -> last variant index (no immediate repeats)
    combo: { n: 0, at: -1e9, last: 0 },
    get muted() {
      const M = Mix();
      return !!(M && M.state.muted);
    },
    set muted(v) {
      const M = Mix();
      if (M) M.setMuted(!!v);
    },
    // The legacy 0..1 "sound effects" volume, now the 'sfxVolume' setting (the sfx fader).
    get volume() {
      const M = Mix();
      return M ? M.volumes.sfx : 1;
    },
    set volume(v) {
      const x = clamp01(v),
        S = globalThis.TDSettings;
      if (S && S.set) S.set('sfxVolume', x);
      else if (Mix()) Mix().setVolume('sfx', x);
    },

    // The shared AudioContext: made once, wired into the mix.
    ensure() {
      if (this.ctx) return this.ctx;
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC || !Mix()) return null;
      try {
        const c = new AC({ latencyHint: 'interactive' });
        this.ctx = c;
        // Tone.js must share this context before any Tone node is created, so its nodes can feed the mix.
        if (typeof Tone !== 'undefined') {
          try {
            Tone.setContext(c);
            this.rt = true;
          } catch (e) {
            this.rt = false;
          }
        }
        const m = Mix().init(c);
        this.bus = m.legacyIn; // music.js and ambience.js connect here (until they use AudioMix.input)
        this.verb = m.musicVerbIn;
        if (Bank() && Bank().start) Bank().start();
      } catch (e) {
        this.ctx = null;
      }
      return this.ctx;
    },
    // Browsers only allow sound after a user gesture, so call this from input handlers.
    unlock() {
      const c = this.ensure();
      // iOS has a state of its own, 'interrupted', after a call or a long time in the background.
      if (c && c.resume && c.state !== 'running' && c.state !== 'closed') c.resume()?.catch?.(() => {});
    },
    mix() {
      return this.ctx ? Mix().graphFor(this.ctx) : null;
    },

    // ----- key -----
    // The music's scale as pitch classes, tonic first: Music.scalePcs() when the music provides it, else the
    // current song's mode, else C major pentatonic.
    scale() {
      const M = globalThis.Music;
      try {
        const s = M && M.scalePcs && M.scalePcs();
        if (s && s.length) return s;
      } catch (e) {
        /* fall back */
      }
      const song = M && M.song;
      if (song && typeof MUSIC_SCALES !== 'undefined' && MUSIC_SCALES[song.mode]) {
        if (this._scaleFor !== song) {
          this._scaleFor = song;
          this._scale = MUSIC_SCALES[song.mode].map((x) => (song.tonic + x) % 12);
        }
        return this._scale;
      }
      return PENTA_MAJ;
    },
    // The pentatonic subset of the scale (always consonant against the chords), tonic first.
    penta() {
      const s = this.scale();
      if (s === this._pentaOf) return this._penta;
      const t = s[0],
        has = (iv) => s.indexOf((t + iv) % 12) >= 0;
      const set = has(3) && !has(4) ? PENTA_MIN : PENTA_MAJ;
      let p = set.filter((iv) => has(iv)).map((iv) => (t + iv) % 12);
      if (p.length < 4) p = s.slice();
      this._pentaOf = s;
      this._penta = p;
      return p;
    },
    chord() {
      const M = globalThis.Music;
      try {
        const c = M && M.chordPcs && M.chordPcs();
        if (c && c.length) return c;
      } catch (e) {
        /* fall back */
      }
      const song = M && M.song;
      if (song && song.sections) {
        const step = M.step || 0,
          sec = song.sections[(step >> 7) & 1],
          ch = sec && sec.chords[(step >> 4) & 7];
        if (ch && ch.tones) return ch.tones.map((n) => n % 12);
      }
      return null;
    },
    // The MIDI note `degree` pentatonic steps above the scale tone nearest `base` (negative goes down).
    degreeMidi(base, degree) {
      const p = this.penta();
      let m = Math.round(base),
        guard = 0;
      while (p.indexOf(((m % 12) + 12) % 12) < 0 && guard++ < 12) m--; // the scale tone at or below base
      let d = degree | 0;
      while (d > 0 && guard++ < 64) {
        m++;
        if (p.indexOf(((m % 12) + 12) % 12) >= 0) d--;
      }
      while (d < 0 && guard++ < 64) {
        m--;
        if (p.indexOf(((m % 12) + 12) % 12) >= 0) d++;
      }
      return m;
    },
    // The chord tone `step` steps above the first one at or above `base`; without a chord, the same in the pentatonic.
    chordMidi(base, step) {
      const ch = this.chord();
      if (!ch || ch.length < 3) return this.degreeMidi(base, step);
      let m = base - 1;
      for (let k = 0; k <= step; k++)
        do m++;
        while (ch.indexOf(mod12(m)) < 0);
      return m > LADDER_MAX ? m - 12 : m;
    },
    // The nearest MIDI note to m that is in key (ties go up). mode 'chord' keeps to the chord sounding now (for
    // sounds that ring on over the music), 'tonic' to the key note; otherwise the pentatonic.
    snapMidi(m, mode) {
      const p = this.penta(),
        ch = mode === 'chord' ? this.chord() : null;
      const fits =
        mode === 'tonic' ? (x) => x === p[0] : ch && ch.length ? (x) => ch.indexOf(x) >= 0 : (x) => p.indexOf(x) >= 0;
      for (let k = 0; k <= 6; k++) {
        if (fits(mod12(m + k))) return m + k;
        if (fits(mod12(m - k))) return m - k;
      }
      return m;
    },

    // ----- spatial -----
    // Pan, level and air for a world-screen position, from the scene's main camera.
    spatial(sx, sy) {
      const sc = this.scene,
        cam = sc && sc.cameras && sc.cameras.main;
      const wv = cam && cam.worldView;
      let zoomRel = 1;
      if (wv && typeof wv.width === 'number' && wv.width > 0) {
        VIEW.x = wv.x;
        VIEW.y = wv.y;
        VIEW.w = wv.width;
        VIEW.h = wv.height;
      } else {
        VIEW.x = 0;
        VIEW.y = 0;
        VIEW.w = 1440;
        VIEW.h = 900;
      }
      if (cam && typeof cam.zoom === 'number') zoomRel = cam.zoom / (typeof PX === 'number' && PX > 0 ? PX : 1);
      return Mix().spatialize(sx, sy, VIEW, zoomRel, SP);
    },

    // ----- playing -----
    // The sound to play for `id` now. One that is waiting to be baked is asked for, and its nearest relative stands in.
    resolve(id) {
      const B = Bank();
      if (!B) return null;
      let k = String(id);
      for (let guard = 0; guard < 8; guard++) {
        const v = B.variants(k);
        if (v && v.some(Boolean)) return k;
        if (B.has(k)) {
          if (B.RECIPES[k].lazy) B.want?.(k);
          else return null; // the first moments after loading: it is on its way
        }
        const rule = KIN.find(([re, to]) => re.test(k) && k.replace(re, to) !== k && to !== k);
        if (!rule) break;
        k = rule[0].source === '.' || rule[1].indexOf('$') < 0 ? rule[1] : k.replace(rule[0], rule[1]);
      }
      return B.ready && B.ready('ui_click') ? 'ui_click' : null;
    },
    // Has these sounds baked soon (a tower was upgraded, a boss is on the way).
    prefetch(ids) {
      const B = Bank();
      if (B && B.want) B.want(ids);
    },
    // Plays one bank sound through the mix. Returns the voice, or null when it did not start (not baked yet,
    // muted, group off, or the voice pool said no).
    cue(id, o) {
      if (this.hushed) return null; // a saved run is being put back: its towers and gifts are not news (saga.js)
      o = o || NO_OPTS;
      const B = Bank(),
        A = Mix();
      if (!B || !A) return null;
      const M = o.mix || (this.ensure() && this.mix());
      if (!M) return null;
      const c = M.ctx;
      if (!o.mix && (A.state.muted || (c.state && c.state !== 'running' && !o.force))) return null;
      id = this.resolve(id);
      const rec = id && B.RECIPES[id],
        vars = rec && B.variants(id);
      if (!vars || !vars.length) return null; // nothing at all is baked yet
      const cat = o.cat || A.catOf(id, rec.cat);
      if (!o.force && this.off[offGroup(id, cat)]) return null;
      const C = A.CATS[cat];
      const pri = o.pri || C.pri;
      let when = o.when !== undefined ? o.when : c.currentTime;
      let skip = 0; // seconds of the start left out, so that a long wind-up still lands on time
      if (o.hit > 0 && rec.peak) {
        const lead = o.hit - rec.peak;
        if (lead >= 0) when += lead;
        else skip = Math.min(-lead, rec.peak - 0.2);
      }
      const nowMs = when * 1000;
      const adm = M.pool.admit(id, cat, pri, nowMs);
      if (!adm) return null;

      // Variant and pitch. Never the same variant twice running; among the rest, the one nearest the wanted force.
      let vi = 0,
        semis = 0;
      const n = vars.length,
        last = this.lastVar[id];
      const vel = o.vel !== undefined ? clamp01(o.vel) : Math.random();
      const pitched = !!rec.roots && vars[0] && typeof vars[0].root === 'number';
      let best = 1e9;
      for (let j = 0; j < n; j++) {
        const e = vars[j];
        if (!e) continue;
        let s = 0,
          cost =
            (j === last ? 50 : 0) + Math.random() * 0.35 + Math.abs(vel - (typeof e.vel === 'number' ? e.vel : 0.5));
        if (pitched) {
          // The variant is shifted onto the note, so a near root matters most (less so when any chord tone will do).
          s = (o.midi !== undefined ? o.midi : this.snapMidi(e.root, rec.snap)) - e.root;
          cost += Math.abs(s) * (o.midi !== undefined ? 3 : 0.4);
          if (j === last) cost += o.midi !== undefined ? -44 : 0; // on a given note, a repeat beats a shift of over two semitones
        }
        if (cost < best) {
          best = cost;
          vi = j;
          semis = s;
        }
      }
      if (!pitched)
        semis =
          12 *
          Math.log2(1 + (Math.random() * 2 - 1) * (globalThis.STYLE && STYLE.audio ? STYLE.audio.pitchJitter : 0.03));
      const e = vars[vi];
      if (!e) return null;
      this.lastVar[id] = vi;
      const rate = Math.pow(2, (semis + (o.semis || 0)) / 12);

      // Level: the variant's loudness normalisation, the category's target, the recipe trim, the caller's dB,
      // the position, the game speed, and the density gain from the pool.
      let db = A.targetDb(cat) + (rec.trim || 0) + (o.db || 0);
      let pan = 0,
        lpHz = 0,
        far = 1;
      if (typeof o.sx === 'number' && typeof o.sy === 'number' && !o.mix) {
        const sp = this.spatial(o.sx, o.sy);
        db += sp.gainDb;
        pan = sp.pan;
        lpHz = sp.lpHz;
        far = Math.max(1, (sp.wet || 0.09) / 0.09);
      } else if (typeof o.pan === 'number') pan = o.pan;
      // A long thick fight sinks back a little (up to -1.2 dB; a big fight should still feel big), so kills, abilities and music stay clear.
      if (cat === 'shot' || cat === 'impact') db += A.state.speedTrimDb - 1.2 * M.pool.busy(nowMs);
      // Force is level as well as brightness.
      if (typeof e.vel === 'number' && !pitched) db += (e.vel - 0.6) * 4;
      // A crowd of towers melts into a texture: each further shot in the same moment is darker, not only quieter.
      let late = 0;
      if (cat === 'shot' || cat === 'impact') {
        const crowd = Math.max(0, M.pool.count('cat:' + cat, nowMs, 200) - 1);
        if (crowd > 1) lpHz = Math.min(lpHz || 6000, 4600 * Math.pow(0.87, crowd - 1));
        late = Math.random() * (0.004 + 0.004 * crowd); // and no two start on the same sample
      }
      if (o.lp > 0) lpHz = Math.min(lpHz || 20000, o.lp);
      const gain = e.norm * A.dbToGain(db) * adm.gain;

      for (const v of adm.steal) M.pool.kill(v, nowMs);

      // Nodes: source -> gain -> (lowpass) -> (panner) -> bus, plus a reverb send.
      const src = c.createBufferSource();
      src.buffer = B.buffer(c, e);
      src.playbackRate.value = rate;
      const g = c.createGain();
      g.gain.value = gain;
      src.connect(g);
      let tail = g,
        lp = null,
        pn = null,
        send = null;
      if (lpHz > 0) {
        lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = lpHz;
        lp.Q.value = 0.5;
        tail.connect(lp);
        tail = lp;
      }
      if ((pan || (o.follow && typeof o.sx === 'number')) && c.createStereoPanner) {
        pn = c.createStereoPanner();
        pn.pan.value = pan;
        if (o.panTo !== undefined && pn.pan.linearRampToValueAtTime) {
          pn.pan.setValueAtTime(pan, when);
          pn.pan.linearRampToValueAtTime(o.panTo, when + e.dur * 0.9);
        }
        tail.connect(pn);
        tail = pn;
      }
      tail.connect(M.input(C.bus));
      let wet = o.wet !== undefined ? o.wet : rec.wet !== undefined ? rec.wet : C.bus === 'ui' ? 0.04 : 0.12;
      wet = Math.max(wet, Math.min(0.3, wet * far)); // a distant sound carries more of the room
      if (wet > 0) {
        send = c.createGain();
        send.gain.value = wet;
        tail.connect(send);
        send.connect(M.verb('sfx'));
      }
      if (skip > 0) {
        g.gain.setValueAtTime?.(0, when);
        g.gain.linearRampToValueAtTime?.(gain, when + 0.06);
        src.start(when, skip);
      } else src.start(when + late);
      const dur = (e.dur - skip) / rate;
      const voice = {
        id,
        cat,
        pri,
        start: nowMs,
        end: nowMs + (Math.max(0.05, bodyOf(e) - skip) / rate + late) * 1000 + 20,
        full: dur * 1000,
        gain,
        rate,
        pan,
        dead: false,
        pn,
        // Follows something that moves (or a camera that does): the new screen position of a long sound.
        move: (sx, sy) => {
          if (pn && !voice.dead) pn.pan.setTargetAtTime?.(this.spatial(sx, sy).pan, c.currentTime, 0.12);
        },
        stop(atMs) {
          const t = Math.max(c.currentTime, (atMs || 0) / 1000);
          try {
            g.gain.setTargetAtTime(0, t, 0.02);
            src.stop(t + 0.14);
          } catch (err) {
            /* already stopped */
          }
        },
      };
      src.onended = () => {
        voice.dead = true;
        try {
          src.disconnect();
          g.disconnect();
          if (lp) lp.disconnect();
          if (pn) pn.disconnect();
          if (send) send.disconnect();
        } catch (err) {
          /* gone */
        }
      };
      M.pool.add(voice, nowMs);
      return voice;
    },
    // An in-key figure: each degree is a pentatonic step from the recipe's middle root, `gap` seconds apart.
    notes(id, degrees, o) {
      o = o || NO_OPTS;
      const B = Bank(),
        rec = B && B.RECIPES[id];
      if (!rec || !rec.roots) return null;
      const M = o.mix || (this.ensure() && this.mix());
      if (!M) return null;
      const roots = rec.roots.slice().sort((a, b) => a - b);
      const base = o.base !== undefined ? o.base : roots[roots.length >> 1];
      const t0 = o.when !== undefined ? o.when : M.ctx.currentTime;
      const gap = o.gap || 0.09;
      let first = null;
      for (let k = 0; k < degrees.length; k++) {
        const v = this.cue(
          id,
          Object.assign({}, o, {
            midi: this.degreeMidi(base, degrees[k]),
            when: t0 + k * gap,
            db: (o.db || 0) - k * 0.8,
          }),
        );
        if (!first) first = v;
      }
      return first;
    },
    // `count` rising notes of the chord sounding now, from the first one at or above `base`.
    arp(id, count, o) {
      o = o || NO_OPTS;
      const M = o.mix || (this.ensure() && this.mix());
      if (!M) return null;
      const ch = this.chord() || this.penta().filter((x, i) => i !== 1 && i !== 3);
      const t0 = o.when !== undefined ? o.when : M.ctx.currentTime,
        gap = o.gap || 0.08;
      let m = (o.base !== undefined ? o.base : 60) - 1,
        first = null;
      for (let k = 0; k < count; k++) {
        do m++;
        while (ch.indexOf(mod12(m)) < 0 && m < 96);
        const v = this.cue(
          id,
          Object.assign({}, o, { midi: m, when: t0 + k * gap, db: (o.db || 0) - (count - 1 - k) * 0.7 }),
        );
        if (!first) first = v;
      }
      return first;
    },
    // Dominant to tonic in the music's key, on mallets: two notes that ask, then the chord that answers.
    cadence(o) {
      o = o || NO_OPTS;
      const M = o.mix || (this.ensure() && this.mix());
      if (!M) return null;
      const s = this.scale(),
        t = s[0],
        b = 60 + ((t + 5) % 12) - 5,
        third = s.indexOf((t + 4) % 12) >= 0 ? 4 : 3;
      const t0 = o.when !== undefined ? o.when : M.ctx.currentTime;
      const line = [
        [-5, 0],
        [2, 0.15],
        [0, 0.34],
        [third, 0.4],
        [7, 0.46],
        [12, 0.54],
      ];
      if (o.flawless) line.push([12 + third, 0.66]);
      let first = null;
      for (const [iv, at] of line) {
        const v = this.cue(
          'mallet',
          Object.assign({}, o, { cat: 'action', midi: b + iv, when: t0 + at, db: (o.db || 0) - 6 }),
        );
        if (!first) first = v;
      }
      return first;
    },
    // Kills climb the chord that is sounding when they come quickly (a combo ladder): each kill within 1.2 s of the
    // last goes one chord tone up; at the top the last three steps go round, a little softer. A pause starts again
    // from the bottom. Kills in the same moment (a meteor) are strummed 55 ms apart; past a quarter second they are let go.
    killNote(o) {
      o = o || NO_OPTS;
      const c = this.combo,
        M = o.mix || (this.ensure() && this.mix());
      if (!M) return null;
      const t = o.when !== undefined ? o.when : M.ctx.currentTime;
      if (c.at < t + 1 && c.at + STRUM_S - t > 0.25) return null;
      const when = c.at < t + 1 ? Math.max(t, c.at + STRUM_S) : t;
      if (when - c.at > 1.2 || c.at > t + 1) c.n = 0;
      else c.n++;
      const step = c.n <= LADDER_TOP ? c.n : LADDER_TOP - 2 + ((c.n - LADDER_TOP - 1) % 3);
      c.at = when;
      c.last = step;
      const midi = o.big ? this.snapMidi(47, 'chord') : this.chordMidi(60, step);
      return this.cue(
        o.big ? 'kill_big' : 'kill',
        Object.assign({}, o, { midi, when, db: (o.db || 0) - (o.big ? 0 : 0.5 * step) }),
      );
    },
    resetCombo() {
      this.combo.n = 0;
      this.combo.at = -1e9;
      this.combo.last = 0;
    },
    // One coin landing in the purse: a single quiet tick on the ladder's current note, an octave of the kill.
    coinTick(o) {
      return this.cue('coin', Object.assign({ db: -5 }, o || NO_OPTS, { midi: this.chordMidi(67, this.combo.last) }));
    },
    coin(o) {
      return this.notes('coin', [0, 1, 2], Object.assign({ gap: 0.075 }, o || NO_OPTS));
    },
    ui(name, o) {
      const w = (x) => (o ? Object.assign(x, o) : x);
      switch (name) {
        case 'confirm':
          return this.notes('mallet', [0, 2], w({ gap: 0.07, db: -3 }));
        case 'deny':
          return this.notes('mallet_low', [1, 0], w({ gap: 0.09, db: -2 }));
        case 'open':
          return this.cue('ui_open', o);
        case 'close':
          return this.cue('ui_close', o);
        case 'hover': {
          const S = globalThis.TDSettings;
          return (o && o.force) || (S && S.get && S.get('hoverSfx')) ? this.cue('ui_hover', o) : null;
        }
        case undefined:
        case null:
        case 'click':
          return this.cue('ui_click', o);
        default: {
          const u = UI_CUES[name];
          return u ? this.cue(u[0], u[1] || o ? Object.assign({}, u[1], o) : o) : this.cue(name, o);
        }
      }
    },
    // ----- voices -----
    SPEAKERS,
    phrase,
    // Speaks a line. A new line takes over from the last one. opts: db, pan, mix, when, max (syllables).
    voice(speaker, text, o) {
      o = o || NO_OPTS;
      const sp = SPEAKERS[speaker] ? speaker : 'wren',
        S = SPEAKERS[sp],
        id = 'voice_' + sp;
      const syl = phrase(sp, text).slice(0, o.max || 99),
        times = syl.map((q) => Math.round(q.at * 1000));
      const ms = syl.length ? Math.round((syl[syl.length - 1].at + S.gap * 1.6) * 1000) : 0;
      // The same line asked for twice in one breath (by the event and by the screen that shows it) is spoken once.
      const now = Date.now(),
        last = this.line;
      if (!o.mix && last) {
        if (last.speaker === sp && last.text === text && now - last.asked < 500) return last;
        last.stop();
      }
      const line = {
        speaker: sp,
        text,
        asked: now,
        ms,
        times,
        voices: [],
        timer: 0,
        stop() {
          clearTimeout(this.timer);
          this.timer = 0;
          for (const v of this.voices)
            if (!v.dead) {
              v.stop();
              v.dead = true;
            }
          this.voices.length = 0;
        },
      };
      const M = syl.length ? o.mix || (this.ensure() && this.mix()) : null,
        B = Bank(),
        rec = B && B.RECIPES[id];
      if (!M || !rec) return line;
      const t0 = (o.when !== undefined ? o.when : M.ctx.currentTime) + 0.03,
        roots = rec.roots.slice().sort((a, b) => a - b),
        mid = roots[roots.length >> 1];
      const say = (k) => {
        const q = syl[k],
          midi = Math.max(roots[0] - 1, Math.min(roots[roots.length - 1] + 1, this.degreeMidi(mid, q.step)));
        const v = this.cue(id, {
          mix: o.mix,
          force: o.force,
          pan: o.pan,
          midi,
          when: t0 + q.at,
          vel: q.strong ? 0.8 : 0.4,
          db: (o.db || 0) + S.db + (q.strong ? 0 : -1.8) - 0.6 * Math.max(0, q.at - 1.2),
        });
        if (v) line.voices.push(v);
      };
      if (o.mix) {
        syl.forEach((q, k) => say(k));
        return line;
      }
      // Live, only the next few syllables are scheduled ahead, so a line can be broken off and the pool stays free.
      let k = 0;
      const ahead = () => {
        line.timer = 0;
        if (M.ctx.currentTime > t0 + ms / 1000 + 0.5) return; // the tab slept through it
        while (k < syl.length && t0 + syl[k].at < M.ctx.currentTime + 0.18) say(k++);
        line.voices = line.voices.filter((v) => !v.dead);
        if (k < syl.length && typeof setTimeout === 'function') line.timer = setTimeout(ahead, 60);
      };
      ahead();
      if (line.voices.length) {
        M.duck('music', -2, ms);
        M.duck('ambience', -2, ms);
        M.duck('combat', -2.5, ms);
      }
      this.line = line;
      return line;
    },
    // Fallback stingers, only for when the music does not play its own (Music.handlesStingers).
    stinger(kind, o) {
      const w = (x) => Object.assign(x, o || NO_OPTS);
      if (kind === 'win') {
        this.cadence(w({ db: 3, flawless: true }));
        return this.cue('swell', w({ db: -2 }));
      }
      if (kind === 'lose') {
        this.notes('mallet_low', [4, 2, 0], w({ gap: 0.22, db: 1 }));
        return this.cue('swell', w({ db: -4, semis: -5 }));
      }
      if (kind === 'final') return this.cue('swell', w({ db: -1 }));
      if (kind === 'wave') return this.cue('wave_start', o);
      return null;
    },
    // Legacy horn (combat.js plays one on the final wave): the hooks voice that moment under v2.
    horn() {
      if (!this.v2) this.stinger('final');
    },
    // The shot of a tower: its key, or the tower itself, whose branch and mastery then colour the sound.
    shotId(t) {
      const key = t && t.key ? t.key : t,
        base = SHOT_ID[key] || 'archer_shot',
        nodes = t && t.nodes;
      if (!nodes || !nodes.length || !SHOT_ID[key]) return base;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const m = /^([ABC])(\d)/.exec(nodes[i]);
        if (m) return key + '_' + m[1].toLowerCase() + (m[2] === '4' ? '4' : '');
      }
      return base;
    },

    // The legacy facade. Old names map onto the bank; under v2 the hooked ones are silent here.
    play(name, o) {
      const L = LEGACY[name];
      if (L) {
        if (L.hooked && this.v2 && !this._preview) return null;
        return L.fn ? L.fn(this, o) : this.cue(L.id, o);
      }
      const B = Bank();
      return B && name ? this.cue(name, o) : null;
    },
    // Plays one sound for auditioning: ignores the v2 gate and the group switches.
    preview(name) {
      this.ensure();
      this.unlock();
      this._preview = true;
      try {
        const L = LEGACY[name];
        if (L) return L.fn ? L.fn(this, { force: true }) : this.cue(L.id, { force: true });
        const who = /^voice_(\w+)$/.exec(name);
        if (who) return this.voice(who[1], 'Well now, keeper. Shall we light the lamps?', { force: true });
        return this.cue(name, { force: true });
      } finally {
        this._preview = false;
      }
    },
    // Every sound in the bank, for a sound-test screen: [{ key, label, cat }].
    previewList() {
      const B = Bank();
      if (!B) return [];
      return Object.keys(B.RECIPES).map((k) => ({ key: k, label: k.replace(/_/g, ' '), cat: B.RECIPES[k].cat }));
    },
  };
  globalThis.Sfx = Sfx;
})();
