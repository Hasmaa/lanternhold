// Recorded music. Where a recorded song fits the moment (see choose), it plays in place of the band that music.js plays
// live; everywhere else, or when a file is missing, the band plays as before.
// music.js calls tick() from its timer. The band keeps its place in the score while it is silent, so it can come back at
// any bar, and the short fanfares still sound over a recording, in the recording's key.
//
// The files are in src/audio/tracks (not in the repository). A song plays from its start, then goes round between `loop`,
// two moments on the same beat of the bar whose seam is already blended in the file.
'use strict';

(function () {
  const G = globalThis;
  const DIR = 'src/audio/tracks/';
  const LEVEL = 0.44; // set so that a recording is as loud as the band it replaces
  // in, out: seconds. A battle comes in quickly; the calm after it takes its time.
  // up: the battles open softly, so they play a little louder than the calm.
  const SONGS = {
    title: { file: 'title.mp3', in: 0.6, out: 1.8 },
    calm: { file: 'winter-calm.mp3', loop: [14.66, 119.796], in: 3, out: 1.6, mode: 'major' },
    battle: { file: 'winter-battle.mp3', loop: [40.22, 126.205], in: 1.2, out: 3, mode: 'minor', up: 1.25 },
    spring: { file: 'spring-calm.mp3', loop: [13.38, 115.606], in: 3, out: 1.6, tonic: 67, mode: 'major' },
    springBattle: {
      file: 'spring-battle.mp3',
      loop: [46.28, 128.686],
      in: 1.2,
      out: 3,
      tonic: 67,
      mode: 'minor',
      up: 1.25,
    },
    summer: { file: 'summer-calm.mp3', loop: [8.22, 85.018], in: 3, out: 1.6, mode: 'major' },
    summerBattle: { file: 'summer-battle.mp3', loop: [24.58, 124.37], in: 1.2, out: 3, mode: 'minor', up: 1.25 },
  };
  // The calm and the battle of winter, spring, summer and autumn. Autumn borrows winter's until it has its own.
  const SEASONS = [
    ['calm', 'battle'],
    ['spring', 'springBattle'],
    ['summer', 'summerBattle'],
    ['calm', 'battle'],
  ];
  // Pure: which recording fits this song of the band and this phase of the game, or null for the band itself. Borrowed
  // for now: bosses fight to the brass of summer (in summer, to winter's song), and a run ends on a calm song. The
  // Hollow King and the finale keep the band, which plays his motif.
  function choose(key, phase) {
    if (!key) return null;
    if (key.scene) return key.id === 'title' ? 'title' : null;
    if (phase === 'victory') return 'summer';
    if (phase === 'defeat') return 'calm';
    // The band changes songs at its next bar line, so a boss's key can outlast the boss by a few seconds.
    if (key.boss && phase === 'boss') return key.boss === 'king' ? null : key.season === 2 ? 'battle' : 'summerBattle';
    return SEASONS[key.season][['build', 'wave'].indexOf(phase)] || null;
  }
  // Pure: the song to have ready next: the battle during the calm and during a boss, the calm during a battle.
  function after(key, phase) {
    if (!key || key.scene) return null;
    return { build: SEASONS[key.season][1], boss: SEASONS[key.season][1], wave: SEASONS[key.season][0] }[phase] || null;
  }

  const Recordings = {
    SONGS,
    choose,
    now: null, // the song that sounds
    songs: {}, // name -> { state: 'loading' | 'ready' | 'missing', buf }
    places: {}, // name -> where it stopped, in seconds
    voices: [],
    keys: {},
    // The key the recording is in, for the fanfares and for effects that follow the music. Null while the band plays.
    get key() {
      return (this.now && this.keys[this.now]) || null;
    },
    load(name) {
      const c = this.eng.c;
      if (this.songs[name]) return;
      const s = (this.songs[name] = { state: 'loading', buf: null });
      if (typeof fetch !== 'function' || !c.decodeAudioData) {
        s.state = 'missing';
        return;
      }
      // Two minutes of sound take 46 MB at 48 kHz. A phone or a tablet gets them at 32 kHz, which the files fill anyway.
      const OAC = G.OfflineAudioContext || G.webkitOfflineAudioContext,
        touch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1,
        d = touch && OAC ? new OAC(2, 1, 32000) : c;
      fetch(DIR + SONGS[name].file)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => new Promise((ok, no) => d.decodeAudioData(b, ok, no)))
        .then((buf) => {
          s.buf = buf;
          s.state = 'ready';
        })
        .catch(() => (s.state = 'missing')); // the band plays on
    },
    // Lets go of songs that are neither playing nor about to.
    drop(keep) {
      for (const n in this.songs)
        if (this.songs[n].state === 'ready' && !keep.includes(n) && !this.voices.some((v) => v.name === n))
          delete this.songs[n];
    },
    start(name, now) {
      const S = SONGS[name],
        s = this.songs[name],
        c = this.eng.c,
        src = c.createBufferSource(),
        g = c.createGain(),
        from = this.places[name] || 0;
      src.buffer = s.buf;
      src.loop = true;
      if (S.loop) [src.loopStart, src.loopEnd] = S.loop;
      src.connect(g);
      g.connect(this.eng.tapeBus);
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(LEVEL * (S.up || 1), now + (from || name !== 'title' ? S.in : 0.05));
      src.start(now, from);
      this.voices.push({ name, src, g, from, t0: now, end: Infinity });
    },
    // Fades a voice out and remembers where it was, so the song goes on from there next time.
    stop(v, now) {
      const S = SONGS[v.name],
        [a, b] = S.loop || [0, v.src.buffer.duration];
      let at = v.from + now - v.t0;
      if (at > b) at = a + ((at - a) % (b - a));
      this.places[v.name] = v.name === 'title' ? 0 : at;
      const held = v.g.gain.value;
      v.g.gain.cancelScheduledValues(now);
      v.g.gain.setValueAtTime(held, now);
      v.g.gain.linearRampToValueAtTime(0, now + S.out);
      v.src.stop(now + S.out + 0.05);
      v.end = now + S.out + 0.1;
    },
    // Called by music.js 40 times a second.
    tick(M) {
      const e = (this.eng = M.eng),
        c = e.c,
        now = c.currentTime;
      if (this.off || !e.tapeBus) return;
      const key = M.cur && M.cur.song.key,
        want = M.phase === 'off' ? null : choose(key, M.phase),
        next = want && after(key, M.phase);
      if (want && !this.songs[want]) this.load(want);
      if (next && this.songs[want].state !== 'loading') this.load(next);
      for (let i = this.voices.length - 1; i >= 0; i--)
        if (now > this.voices[i].end) {
          this.voices[i].g.disconnect();
          this.voices.splice(i, 1);
        }
      const got = want && this.songs[want].state === 'ready' && c.state === 'running' ? want : null;
      if (got !== this.now) {
        // while the next song still loads, the one that sounds goes on
        if (want && this.now && this.songs[want].state === 'loading') return;
        const old = this.voices.find((v) => v.name === this.now && v.end === Infinity);
        if (old) this.stop(old, now);
        if (got) {
          this.start(got, now);
          if (SONGS[got].mode && !this.keys[got])
            this.keys[got] = Object.assign({}, key, {
              id: 'rec-' + got,
              tonic: SONGS[got].tonic || 62,
              mode: SONGS[got].mode,
            });
        }
        const was = this.now;
        this.now = got;
        // the band leaves as the recording comes in, and the other way round
        if (!was !== !got) e.band(got ? 0 : 1, now, got ? 0.5 : 0.8);
      }
      this.drop([want, next, this.now]);
    },
  };
  G.Recordings = Recordings;
})();
