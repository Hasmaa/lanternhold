// Music director: moves the score and the ambience with the game. Owner: ws/music-ambience.
// The score has phases (build, wave, boss, victory, defeat) whose stems change at bar lines, an intensity
// (0..1, smoothed over 3 s) that brings in the tension stem and opens the top of the mix, and stingers in key
// for the run's moments. The island (Run.biome) picks the songs and the ambience; a boss brings its own song and its
// phases build it up; when the keep is nearly lost the band thins and the King's motif walks underneath; while a boon
// is being chosen the groove steps aside. After the throne is won the finale plays.
// The ambience follows the island, the season, the weather, the wind and the river near the camera.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class).
'use strict';

// Pure: is the keep nearly lost? In at a quarter of the starting lives (never under 3), out again two lives higher.
function musicDanger(lives, start, was) {
  if (!(lives > 0)) return false;
  const line = Math.max(3, Math.floor((start || 20) / 4));
  return lives <= line + (was ? 1 : 0) && lives < (start || 20);
}
globalThis.musicDanger = musicDanger;
// Pure: a boss phase from td:bossPhase as a stage 1..3 (a number, or the older 'summon' and 'enrage').
function musicBossStage(phase, now) {
  const n = typeof phase === 'number' ? phase : { summon: 2, enrage: 3 }[phase] || (now || 1) + 1;
  return n < 1 ? 1 : n > 3 ? 3 : Math.round(n) || 1;
}
globalThis.musicBossStage = musicBossStage;
// Where the run is: the biome id, or hearthrock.
function musicIsland() {
  const r = globalThis.Run;
  return (r && (r.biome || r.island)) || 'hearthrock';
}

// Pure: how intense the field is, 0..1. Monotonic in the number of enemies and in how far they have walked.
//   half from enemies alive (20 is full), 0.35 from the leader's progress (smoothstep from 25% to 100% of the
//   path), +0.3 while the boss is alive, +0.1 per life lost in the last 10 s (at most 0.3).
// pathTotal: the road's length, or a function of the enemy (two roads differ).
function musicIntensity(enemies, pathTotal, recentLeaks) {
  let n = 0,
    far = 0,
    boss = false;
  for (let i = 0; i < (enemies ? enemies.length : 0); i++) {
    const e = enemies[i];
    if (!e || e.hp <= 0 || e.leaked) continue;
    n++;
    const total = typeof pathTotal === 'function' ? pathTotal(e) : pathTotal;
    if (total > 0 && e.travel > 0) {
      const f = e.travel / total;
      if (f > far) far = f;
    }
    if (e.type === 'boss' || e.boss) boss = true;
  }
  const u = far <= 0.25 ? 0 : far >= 1 ? 1 : (far - 0.25) / 0.75,
    s = u * u * (3 - 2 * u);
  const I = 0.5 * Math.min(1, n / 20) + 0.35 * s + (boss ? 0.3 : 0) + Math.min(0.3, 0.1 * (recentLeaks || 0));
  return I < 0 ? 0 : I > 1 ? 1 : I;
}
globalThis.musicIntensity = musicIntensity;

const MUSIC_TICK_MS = 100; // the director's rate (10 Hz)
const MUSIC_SMOOTH_S = 3; // intensity smoothing time constant

Object.assign(IsoGame.prototype, {
  initMusicDirector() {
    const d = (this.musicDir = {
      I: 0,
      raw: 0,
      nextAt: 0,
      lastAt: -1,
      leaks: new Float64Array(16),
      leakN: 0,
      depth: -1,
      overlay: null,
      overlayText: '',
      overlayAt: 0,
      startLives: this.lives || 20,
      danger: false,
      hush: false,
      motifAt: -1e9,
    });
    const hasMusic = typeof Music !== 'undefined',
      hasAmb = typeof Ambience !== 'undefined';
    const attract = !!this.attract,
      island = musicIsland();
    if (hasMusic) {
      Music.attract = attract;
      if (attract) Music.playTitle?.();
      else if (Music.enterGame) Music.enterGame({ season: this.season, phase: 'build', island });
      else {
        Music.setSeason?.(this.season);
        Music.start?.();
      }
      Music.setIntensity?.(0);
      Music.setPaused?.(0);
    }
    if (hasAmb) {
      Ambience.start();
      Ambience.setBiome?.(attract ? 'hearthrock' : island);
      Ambience.setState(this.season, this.weatherKey());
      Ambience.setPaused?.(0);
    }
    if (hasMusic && !attract && Music.song && Music.song.name) {
      this.time.delayedCall(700, () => {
        if (!this.over && !this.scenes && !this.coach?.cur) this.showMsg('Now playing: ' + Music.song.name, 2200);
      });
    }

    this.listen('td:waveStart', () => {
      if (hasAmb) Ambience.setState(this.season, this.weatherKey());
      if (!hasMusic) return;
      Music.setPhase?.('wave');
      Music.stinger?.('waveStart');
    });
    this.listen('td:waveClear', ({ flawless, final, called }) => {
      if (!hasMusic || final || called) return; // the last wave ends the run: td:end resolves it
      Music.stinger?.(flawless ? 'flawless' : 'waveClear');
      Music.setPhase?.('build');
    });
    this.listen('td:bossSpawn', (ev) => {
      if (!hasMusic) return;
      const b = ev && ev.e && ev.e.boss,
        id = b && (typeof b === 'string' ? b : b.id);
      if (Music.setBoss) Music.setBoss(id);
      else Music.setPhase?.('boss');
      Music.stinger?.('bossSpawn');
    });
    this.listen('td:bossPhase', (ev) => {
      if (!hasMusic || !Music.setBossStage) return;
      Music.setBossStage(musicBossStage(ev && ev.phase, Music.bossStage));
      Music.stinger?.('bossPhase');
    });
    this.listen('td:bossDeath', (ev) => {
      if (!hasMusic) return;
      Music.stinger?.('bossDeath');
      if (
        this.enemies &&
        this.enemies.some((e) => e && e !== (ev && ev.e) && e.hp > 0 && (e.boss || e.type === 'boss'))
      )
        return; // his brother is still coming
      Music.setPhase?.('wave');
    });
    // a boon is offered: a hush and a glow; taken: the lantern motif, and the groove comes back
    this.listen('td:boonOffer', () => {
      if (hasMusic) {
        d.hush = true;
        Music.setHush?.(true);
        Music.stinger?.('boonOffer');
      }
    });
    this.listen('td:boon', () => {
      if (hasMusic) {
        d.hush = false;
        Music.setHush?.(false);
        Music.stinger?.('boon');
      }
    });
    // someone steps up to speak in a scene: their calling card, softly, not more than once in 20 s
    this.listen('td:story', (ev) => {
      if (!hasMusic || !ev || ev.kind !== 'scene' || !ev.lines || !ev.lines[0] || this.time.now - d.motifAt < 20000)
        return;
      const l = ev.lines[0];
      if (Music.motif?.(l.who || l[0])) d.motifAt = this.time.now;
    });
    this.listen('td:end', ({ won }) => {
      if (hasMusic) {
        if (Music.endRun) Music.endRun(!!won);
        else Music.stop?.();
      }
      const run = globalThis.Run; // the throne is won: once the fanfare has rung out, the two lanterns' song
      if (hasMusic && won && musicIsland() === 'throne' && (!run || !run.mode || run.mode === 'campaign'))
        this.time.delayedCall(9500, () => {
          if (this.over && Music.mode === 'game') Music.setScene?.('finale');
        });
    });
    this.listen('td:seasonTurn', ({ season }) => {
      if (hasMusic && !this.over) Music.setSeason?.(season);
      if (hasAmb) Ambience.setState(season, this.weatherKey());
    });
    this.listen('td:lightning', (ev) => {
      if (hasAmb) Ambience.thunder?.(ev && typeof ev.dist === 'number' ? ev.dist : 0.5);
    });
    this.listen('td:leak', () => {
      d.leaks[d.leakN++ % d.leaks.length] = this.time.now;
    });
    this.listen('td:pause', () => this.musicPauseDepth());
    this.listen('postupdate', () => this.musicTick());

    if (typeof location !== 'undefined' && /[?&]audiodebug/.test(location.search)) {
      d.overlay = this.add
        .text(8, 64, '', {
          fontFamily: 'monospace',
          fontSize: '12px',
          color: '#fff8e0',
          backgroundColor: '#00000088',
          padding: { x: 6, y: 4 },
        })
        .setScrollFactor(0)
        .setDepth(9990);
    }
  },

  // The intensity input: enemies on the field, the leader's progress, the boss, and lives lost in the last 10 s.
  computeIntensity() {
    const d = this.musicDir,
      now = this.time ? this.time.now : 0;
    let leaks = 0;
    if (d) for (let i = 0; i < Math.min(d.leakN, d.leaks.length); i++) if (now - d.leaks[i] <= 10000) leaks++;
    const path = this.path;
    return musicIntensity(
      this.enemies,
      path && path.lanes && this.laneOf ? (e) => this.laneOf(e).total : path ? path.total : 0,
      leaks,
    );
  },

  // Pause depth for the music and ambience: 1 paused, 0.5 a panel over the game, 0 playing.
  musicPauseDepth() {
    const d = this.musicDir;
    if (!d) return 0;
    const depth = this.paused ? 1 : this.settingsOpen || this.modalOpen ? 0.5 : 0;
    if (depth !== d.depth) {
      d.depth = depth;
      if (typeof Music !== 'undefined') Music.setPaused?.(depth);
      if (typeof Ambience !== 'undefined') Ambience.setPaused?.(depth);
    }
    return depth;
  },

  // 10 Hz: intensity (smoothed over 3 s of real time, frozen while paused), a phase safety net, the ambience's
  // view of the wind and the river, and the ?audiodebug overlay.
  musicTick() {
    const d = this.musicDir,
      now = this.time.now;
    if (!d || now < d.nextAt) return;
    d.nextAt = now + MUSIC_TICK_MS;
    const dt = d.lastAt < 0 ? 0 : Math.min(1, (now - d.lastAt) / 1000);
    d.lastAt = now;
    const depth = this.musicPauseDepth();
    const hasMusic = typeof Music !== 'undefined';
    if (depth < 1 && !this.over) {
      d.raw = this.computeIntensity();
      d.I += (d.raw - d.I) * (1 - Math.exp(-dt / MUSIC_SMOOTH_S));
      if (hasMusic) {
        Music.setIntensity?.(d.I);
        // safety net: the phase follows the field even if an event was missed
        const danger = musicDanger(this.lives, d.startLives, d.danger);
        if (danger !== d.danger) {
          d.danger = danger;
          Music.setDanger?.(danger);
        }
        if (d.hush && this.choosing === false) {
          d.hush = false;
          Music.setHush?.(false);
        } // the choice closed without a word
        const ph = Music.phase;
        if (this.waveActive && ph === 'build') Music.setPhase?.('wave');
        else if (!this.waveActive && (ph === 'wave' || ph === 'boss') && !this.enemies.length)
          Music.setPhase?.('build');
      }
    }
    if (typeof Ambience !== 'undefined') {
      const kind = this.weatherKey(); // the weather can clear or turn between waves: the air follows at once
      if (kind !== Ambience.kind && !Ambience.titleMode) Ambience.setState(this.season, kind);
      Ambience.update?.(this);
    }
    if (d.overlay && now - d.overlayAt > 250) {
      d.overlayAt = now;
      const st = hasMusic && Music.state ? Music.state() : null,
        am = typeof Ambience !== 'undefined' && Ambience.state ? Ambience.state() : null;
      let text = 'music: off';
      if (st) {
        const stems = Object.keys(st.stems)
          .map((k) => k[0] + (st.stems[k] > 0 ? Math.round(st.stems[k] * 9) : '-'))
          .join(' ');
        text = `${st.song} [${st.key}]  ${st.phase}  I ${d.I.toFixed(2)} (raw ${d.raw.toFixed(2)})\nstems ${stems}  players ${st.players}  baked ${st.baked ? 'yes' : 'no'}`;
      }
      if (am)
        text += `\nambience ${am.kind} s${am.season}  wind ${am.wind}+${am.gust}  water ${am.water} @${am.waterPan}`;
      if (text !== d.overlayText) {
        d.overlayText = text;
        d.overlay.setText(text);
      }
    }
  },
});
