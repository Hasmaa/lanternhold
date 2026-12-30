// Audio hooks: initAudioHooks() subscribes sounds to td:* events (Sfx.v2).
// Owner: ws/audio-sfx-mix. See docs/CONTRACT.md for the events and their payloads.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
//
// What it does:
// - every combat moment gets its sound from the event that marks it (td:shot, td:impact, td:kill, ...);
// - a kill sounds together with the impact that caused it: while a projectile is in flight toward the enemy (or
//   from the tower that killed it), the kill waits for that td:impact (both when damage lands at fire time, as
//   today, and when it lands at impact time);
// - what is hit answers in its own material and weight (MATTER), and a body falls under the note of its kill;
// - up to three foes nearest the middle of the view are heard moving, quietly (PRESENCE): boots, wings, slime, drums;
// - a tower's shot follows its branch and mastery, and a fused tower adds its second element now and then;
// - every boss has one material of its own for its entrance, wind-ups, blows, turns and end (boss_<id>_*);
// - an open page, a menu or a choice of boons softens the world (AudioMix.setModal);
// - abilities duck combat by 4 dB for 600 ms; pause darkens the world; snow and fog close the air a little;
// - pitched sounds follow the music: an upgrade climbs the chord of the moment, kills climb the scale;
// - the big musical moments (wave cleared, run over) belong to the music when it is playing, so here they get only
//   a soft glow under it; with the music off, Sfx plays its own cadence;
// - td:spawn (but for elites) and td:settings are silent on purpose (one is constant, the other has the button's tap), td:hit only
//   voices lightning's chain jumps (the rest have their td:impact), and td:lightning is the ambience's thunder;
// - UI: a soft wood tap on buttons, a two-note "no" on disabled ones, an optional hover tick ('hoverSfx').
// Test hooks: ?audiodebug shows a voice and level overlay; ?audiotest renders a dense offline mix and logs its
// peak (must stay at or below -1 dBFS) and the master's gain at low level (must be unity).
'use strict';

(function () {
  const IMPACT_ID = {
    archer: 'impact_arrow',
    cannon: 'impact_cannon',
    frost: 'impact_frost',
    fire: 'impact_fire',
    lightning: 'impact_lightning',
    thorn: 'impact_thorn',
    beacon: 'impact_light',
  };
  const SEL_ID = {
    archer: 'sel_archer',
    cannon: 'sel_cannon',
    frost: 'sel_frost',
    fire: 'sel_fire',
    lightning: 'sel_lightning',
    thorn: 'sel_thorn',
    beacon: 'sel_beacon',
  };
  const REACT_ID = {
    melt: 'react_melt',
    vaporize: 'react_melt',
    thaw: 'react_melt',
    superconduct: 'react_superconduct',
    freeze: 'react_superconduct',
    overload: 'react_overload',
    burst: 'react_overload',
    shatter: 'react_shatter',
    wildfire: 'react_wildfire',
    photosynth: 'react_photosynth',
    prism: 'react_prism',
  };
  // What each foe is made of. A boss is its own material.
  const MATTER = {
    grunt: 'cloth',
    runner: 'cloth',
    healer: 'cloth',
    herald: 'cloth',
    sapper: 'cloth',
    tank: 'plate',
    shield: 'cloth',
    swarm: 'wood',
    flyer: 'feather',
    digger: 'stone',
    splitter: 'slime',
    slimelet: 'slime',
    wraith: 'shade',
    thief: 'cloth',
    hauler: 'cloth',
  };
  const BOSS_MATTER = { warden: 'plate', tidemother: 'water', kiln: 'clay', briar: 'wood', king: 'shade' };
  const MATTER_HZ = { cloth: 2600, slime: 1800, water: 1800, shade: 2000, feather: 2600, clay: 2800, stone: 3000 }; // how much of an element's hit it swallows
  const FALL = {
    cloth: 'fall_cloth',
    plate: 'fall_plate',
    wood: 'fall_wood',
    stone: 'fall_stone',
    clay: 'fall_stone',
    feather: 'fall_feather',
    slime: 'fall_slime',
    water: 'fall_slime',
    shade: 'fall_shade',
  };
  // Foes heard on the move: [sound, ms between two, dB, semitones].
  const PRESENCE = {
    tank: ['brute_step', 650, 0, 0],
    hauler: ['brute_step', 720, -1, 1],
    flyer: ['wing_beat', 560, -1, 0],
    splitter: ['slime_step', 640, -2, -2],
    herald: ['herald_drum', 1500, -1, 0],
    wraith: ['shade_breath', 3000, -4, 0],
    digger: ['burrow_roll', 480, 0, 0],
    warden: ['brute_step', 900, 2, -2],
    kiln: ['brute_step', 1050, 2, -4],
    tidemother: ['slime_step', 800, 1, -5],
    king: ['shade_breath', 2600, 0, -3],
    briar: ['fall_wood', 1200, -8, -3],
  };
  // The flavour laid over a boss's own blow, by spell.
  const SPELL_LAYER = {
    shieldwall: 'hit_shield_big',
    rally: 'herald_drum',
    raincall: 'season_turn',
    spawnlings: 'split',
    stoke: 'react_wildfire',
    entangle: 'root',
    brood: 'split',
    bramble: 'root',
    darken: 'silence',
    snuff: 'silence',
    court: 'shade_breath',
    shroud: 'shade_breath',
  };
  // What the ground does (td:field): 'kind.phase' -> [sound, dB].
  const FIELD = {
    'mine.start': ['burrow_roll', -5],
    'mine.burst': ['impact_cannon', 0],
    'ice.start': ['impact_frost', -5],
    'briar.start': ['root', -3],
    'hedge.start': ['root', 0],
    'hedge.end': ['fall_wood', -3],
    'sprout.start': ['poison', -2],
    'rain.start': ['archer_b4', -1],
    'avalanche.start': ['frost_c4', 3],
    'phoenix.start': ['fire_c4', 3],
    'sky.burst': ['lightning_b4', 2],
    'nightshade.burst': ['fall_slime', 0],
    'tinder.burst': ['react_overload', -7],
    'iceburst.burst': ['react_shatter', 0],
  };
  const bossId = (e) => {
    const b = e && e.boss,
      id = b && (b.id || (b.def && b.def.id));
    if (id) return id;
    const m = /warden|tide|kiln|briar|king/i.exec((b && b.name) || (e && e.name) || '');
    return m ? { tide: 'tidemother' }[m[0].toLowerCase()] || m[0].toLowerCase() : 'stranger';
  };
  // A boss's sound for a moment of its life; one we have not met gets the old roar and the old fall.
  const bossCue = (e, k) => {
    const id = 'boss_' + bossId(e) + '_' + k;
    return SfxBank.has(id) ? id : k === 'death' ? 'boss_death' : k === 'arrive' || k === 'phase' ? 'boss_roar' : id;
  };
  const isBoss = (e) => e.type === 'boss' || !!(e.def && e.def.horned && e.def.hp >= 1000);
  const matterOf = (e) => (!e ? 'cloth' : isBoss(e) ? BOSS_MATTER[bossId(e)] || 'plate' : MATTER[e.type] || 'cloth');
  const weightOf = (e) => (e && e.def && e.def.r) || 9; // the drawn radius is a fair measure of heft: 6 biter .. 18 boss
  // A tower's node ids of the next step, for baking ahead.
  const nextShots = (t) => {
    const own = Sfx.shotId(t);
    return /_[abc]$/.test(own)
      ? [own, own + '4']
      : /_[abc]4$/.test(own)
        ? [own]
        : ['a', 'b', 'c'].map((b) => t.key + '_' + b);
  };
  const sigId = (t) => {
    const w = t && t.fused && (t.fused.with || t.fused.key);
    return w ? 'sig_' + [t.key, w].sort().join('_') : null;
  };
  const WORLD_HZ = { snow: 3000, fog: 4500 };
  const KILL_WAIT_MAX = 400; // ms of game time a kill may wait for its impact
  const STEP_SCAN_MS = 100;
  const NO = {};

  const impactMs = () => (typeof IMPACT_MS === 'number' ? IMPACT_MS : 160);
  // True when the music will voice this moment itself, and can be heard doing it.
  const musicStingers = () => {
    const M = globalThis.Music;
    if (!M || (typeof M.volume === 'number' && M.volume < 0.02)) return false;
    try {
      return typeof M.handlesStingers === 'function' ? !!M.handlesStingers() : !!M.handlesStingers;
    } catch (e) {
      return false;
    }
  };
  const COIN_FLIGHT = 520,
    COIN_GAP = 230; // ms: a coin reaches the counter this long after the kill; ticks at most this often (real time)
  const P = { sx: 0, sy: 0 };
  // Tile position to world-screen position, without allocating.
  function at(x, y) {
    if (typeof proj === 'function' && typeof x === 'number' && typeof y === 'number') {
      const q = proj(x, y);
      P.sx = q.sx;
      P.sy = q.sy;
    } else {
      P.sx = NaN;
      P.sy = NaN;
    }
    return P;
  }
  // Cue options for a sound at tile (x, y), with an optional dB offset.
  function posOpts(x, y, db, extra) {
    const p = at(x, y);
    const o = extra || {};
    if (p.sx === p.sx) {
      o.sx = p.sx;
      o.sy = p.sy;
    }
    if (db) o.db = (o.db || 0) + db;
    return o;
  }

  Object.assign(IsoGame.prototype, {
    initAudioHooks() {
      const S = globalThis.Sfx,
        A = globalThis.AudioMix;
      if (!S || !A || !globalThis.SfxBank) return;
      S.v2 = true;
      S.scene = this;
      const st = (this.audioState = {
        killQ: [], // kills waiting for their impact: { e, src, due, big, x, y }
        eDue: new WeakMap(), // enemy -> game time its pending impact lands
        tDue: new WeakMap(), // tower -> game time its latest projectile lands
        volley: new WeakMap(), // tower -> targets of its latest volley (to tell chain arcs from the main hit)
        stepAt: new WeakMap(), // brute -> game time of its next footstep
        near: [null, null, null],
        nearD: [0, 0, 0],
        mergeOffer: null,
        sellOffer: null,
        card: false,
        nextScan: 0,
        healAt: -1e9,
        arcAt: -1e9,
        leakAt: -1e9,
        startLives: this.lives || 20,
        low: false,
        coinQ: [],
        coinAt: -1e9,
        riders: [], // long sounds that move with a foe: { v, e }
        hush: [], // when silenced towers wake: { t, at }
        silenceAt: -1e9,
        eliteAt: -1e9,
        rankAt: -1e9,
        mastered: null,
        masteredAt: -1,
        toastAt: 0,
        glowAt: 2500,
        quietedBy: null,
        castAt: {},
        choosing: false,
      });
      S.resetCombo?.();
      this.listen('td:shot', this.audShot);
      this.listen('td:impact', this.audImpact);
      this.listen('td:hit', this.audHit);
      this.listen('td:kill', this.audKill);
      this.listen('td:shieldBreak', (p) => {
        if (p && p.e) S.cue('shield_break', posOpts(p.e.x, p.e.y));
      });
      this.listen('td:heal', this.audHeal);
      this.listen('td:leak', () => {
        // The life that brings the keep into danger is followed by a warning, once; it can come again after a recovery.
        const low = this.lives > 0 && !!globalThis.musicDanger?.(this.lives, this.maxLives || st.startLives, st.low);
        if (low && !st.low) S.cue('lives_low', { when: this.audSoon(0.75) });
        st.low = low;
        // one bell for a group that gets out together
        const now = this.gameTime || 0;
        if (now - st.leakAt < 350) return;
        st.leakAt = now;
        S.cue('leak');
        A.duck('music', -3, 900);
      });
      this.listen('td:waveStart', this.audWaveStart);
      this.listen('td:waveClear', (p) => {
        if (p && p.final) return; // td:end resolves the last wave
        if (p && p.called) {
          // The next wave was called while foes still walk: after its drums a quick call, and the coins it paid.
          S.cue('wave_call', { when: this.audSoon(0.5) });
          S.arp('coin', 3, { base: 62, gap: 0.075, db: -1, pan: -0.35, when: this.audSoon(0.8) });
          return;
        }
        S.cue('wave_clear');
        // The bonus lands in the purse: coins up the chord, one more for each flawless wave in a row (3 to 5).
        const run = p && p.flawless ? Math.min(2, Math.max(0, (p.streak || 1) - 1)) : 0;
        S.arp('coin', 3 + run, { base: 62, gap: 0.075, db: -1, pan: -0.35, when: this.audSoon(0.3) });
        if (!musicStingers()) S.cadence({ flawless: !!(p && p.flawless) });
      });
      this.listen('td:build', (p) => {
        if (p && p.t) {
          S.cue('build', posOpts(p.t.x, p.t.y));
          S.prefetch(nextShots(p.t));
        }
      });
      this.listen('td:upgrade', (p) => {
        if (!p || !p.t) return;
        S.prefetch(nextShots(p.t));
        if (/4$/.test(p.id || '')) {
          this.audMastery(p.t);
          return;
        }
        S.cue('upgrade', posOpts(p.t.x, p.t.y));
        S.arp(
          'mallet',
          3 + Math.min(2, ((p.t.nodes && p.t.nodes.length) || 1) >> 1),
          posOpts(p.t.x, p.t.y, -6, { cat: 'action', base: 62, gap: 0.085 }),
        ); // higher tiers climb further
      });
      this.listen('td:sell', (p) => {
        if (p && p.t) S.cue('sell', posOpts(p.t.x, p.t.y));
      });
      this.listen('td:merge', (p) => {
        const t = p && (p.result || p.a || p.b);
        if (!t) return;
        S.cue('merge', posOpts(t.x, t.y, 0, { when: this.audSoon(0.35) })); // it strikes when the second tower lands
        st.mergeAt = this.gameTime || 0;
        const sig = sigId(t); // then the new weapon says its name
        if (sig) S.cue(sig, posOpts(t.x, t.y, 4, { cat: 'reaction', when: this.audSoon(0.75) }));
      });
      this.listen('td:repair', (p) => {
        S.cue('repair', p && p.o ? posOpts(p.o.x, p.o.y) : NO);
      });
      // The islands' own moments, in step with src/world3d/island_events.js, which calls audVent as the ground begins to split.
      const EVENT = {
          tide: ['tide_in', 'tide_out'],
          vent: ['erupt_wake', 'vent_open', 'vent_burst'],
          soil: ['roots_run'],
          plinth: ['dark_sweep'],
        },
        ground = this.grounds && this.grounds[0] && this.grounds[0].kind;
      if (EVENT[ground]) S.prefetch(EVENT[ground]);
      this.listen('td:tide', ({ high }) =>
        S.cue(high ? 'tide_in' : 'tide_out', { pan: high ? 0.5 : -0.4, panTo: high ? -0.4 : 0.5, db: -1 }),
      );
      this.listen('td:erupt', ({ on }) => {
        if (on) S.cue('erupt_wake', { pan: -0.35, db: 0 });
      });
      this.audVent = (o) => S.cue('vent_open', posOpts(o.x, o.y, -7));
      this.listen('td:vent', ({ o }) => S.cue('vent_burst', posOpts(o.x, o.y, 3, { vel: 0.8 })));
      this.listen('td:waveClear', (p) => {
        if (ground !== 'soil' || !this.grounds.some((o) => this.towerAt(o.c, o.r))) return;
        S.cue('roots_run', { db: p && p.wave % 3 === 2 ? -4 : -8, when: this.audSoon(0.35) });
      });
      this.listen('td:waveStart', ({ wave }) => {
        if (ground === 'plinth' && wave > 3 && wave % 3 === 2) S.cue('dark_sweep', { pan: -0.4, panTo: 0.4, db: -2 });
      });
      this.listen('td:dare', ({ on }) => S.cue(on ? 'rank' : 'sell', { db: -8 }));
      this.listen('td:purse', ({ e }) => S.cue('sell', posOpts(e.x, e.y, -3)));
      this.listen('td:grow', ({ t }) => S.cue('rank', posOpts(t.x, t.y, -10, { when: this.audSoon(1.2) }))); // when the light gets there
      this.listen('td:ruinShot', ({ o, e, ms }) => {
        S.cue('cannon_shot', posOpts(o.x, o.y, -5));
        st.eDue.set(e, (this.gameTime || 0) + ms);
      });
      this.listen('td:ruinHit', ({ e }) => S.cue('impact_arrow', posOpts(e.x, e.y, 2, { vel: 1 })));
      // The thief and the hauler (surprises.js).
      this.listen('td:steal', ({ e }) => {
        S.cue('sell', posOpts(e.x, e.y, 0));
        S.cue('elite_arrive', posOpts(e.x, e.y, -8, { when: this.audSoon(0.25) }));
      });
      this.listen('td:stealBack', ({ e }) => {
        S.cue('sell', posOpts(e.x, e.y, 0));
        S.cue('rank', posOpts(e.x, e.y, -5, { when: this.audSoon(0.2) }));
      });
      this.listen('td:haulStart', ({ e }) => S.cue('elite_arrive', posOpts(e.x, e.y, -6)));
      this.listen('td:haul', ({ t }) => S.cue('repair', posOpts(t.x, t.y, -4)));
      this.listen('td:haulBack', ({ t, ms }) =>
        S.cue('build', posOpts(t.x, t.y, 0, { when: this.audSoon(ms / 1000) })),
      );
      // Barricades and the boulder (road.js).
      this.listen('td:wallBuild', ({ w }) => S.cue('build', posOpts(w.x, w.y, -3)));
      this.listen('td:wallMend', ({ w }) => S.cue('repair', posOpts(w.x, w.y, -6)));
      this.listen('td:wallDrop', ({ w }) => S.cue('sell', posOpts(w.x, w.y, -4)));
      this.listen('td:wallHit', ({ w }) => S.cue('impact_arrow', posOpts(w.x, w.y, -6)));
      this.listen('td:wallBreak', ({ w }) => S.cue('shield_break', posOpts(w.x, w.y, -2)));
      this.listen('td:rockRoll', ({ rock }) => S.cue('vent_open', posOpts(rock.x, rock.y, -2)));
      this.listen('td:rockHit', ({ x, y }) => S.cue('impact_armor', posOpts(x, y, -4)));
      this.listen('td:rockEnd', ({ x, y }) => S.cue('vent_burst', posOpts(x, y, -5, { vel: 0.6 })));
      // Wren (hero.js): the archers' own sounds, a little further back.
      this.listen('td:heroShot', ({ h, melee, i }) => {
        if (!melee && i < 3) S.cue('archer_shot', posOpts(h.x, h.y, -6, { when: this.audSoon(i * 0.05) }));
      });
      this.listen('td:heroHit', ({ e, melee }) =>
        S.cue(melee ? 'impact_armor' : 'impact_arrow', posOpts(e.x, e.y, -8)),
      );
      this.listen('td:heroGo', () => S.cue('ui_click', { db: -7 }));
      this.listen('td:heroLevel', ({ h }) => S.cue('rank', posOpts(h.x, h.y, -5)));
      this.listen('td:heroDown', ({ h }) => S.cue('shield_break', posOpts(h.x, h.y, -5)));
      this.listen('td:heroUp', ({ h }) => S.cue('heal', posOpts(h.x, h.y, -5)));
      this.listen('td:ability', this.audAbility);
      this.listen('td:bossSpawn', (p) => {
        const e = p && p.e;
        S.prefetch(['cast', 'spell', 'phase', 'death'].map((k) => bossCue(e, k)));
        this.audRide(S.cue(bossCue(e, 'arrive'), e ? posOpts(e.x, e.y, 0, { follow: true }) : NO), e);
        if (!musicStingers()) A.duck('music', -3, 1500); // the score already steps back under its own stinger
      });
      this.listen('td:bossCast', (p) => {
        // the wind-up swells for exactly as long as the player has to answer it
        if (!p || !p.e) return;
        const v = S.cue(
          bossCue(p.e, 'cast'),
          posOpts(p.e.x, p.e.y, 0, {
            follow: true,
            hit: (p.ms || 1200) / 1000 / Math.max(1, (this.castSpeed ? this.castSpeed(p.e) : this.speed) || 1),
          }),
        );
        st.windUp = { e: p.e, v };
        this.audRide(v, p.e);
      });
      this.listen('td:bossSpell', (p) => {
        if (!p || !p.e) return;
        const x = typeof p.x === 'number' ? p.x : p.e.x,
          y = typeof p.y === 'number' ? p.y : p.e.y;
        if (p.fizzled) {
          if (!p.broken) S.cue('silence_end', posOpts(x, y, -2));
          return;
        }
        S.cue(bossCue(p.e, 'spell'), posOpts(x, y));
        const layer = SPELL_LAYER[p.spell];
        if (layer && !(st.quietedBy === p.e && (this.gameTime || 0) - st.silenceAt < 300))
          S.cue(layer, posOpts(x, y, -3, { cat: 'reaction', when: this.audSoon(0.09) }));
      });
      // The player answers his spell: a tick for every tower that counts, then the break.
      this.listen('td:bossAnswer', ({ t, n }) =>
        S.cue('boss_tick', posOpts(t.x, t.y, 0, { semis: [0, 2, 4, 7, 9, 12, 14][Math.min(6, n - 1)] })),
      );
      this.listen('td:cut', ({ t }) => S.cue('root_snip', posOpts(t.x, t.y, 0)));
      this.listen('td:bossBreak', ({ e }) => {
        if (st.windUp && st.windUp.e === e) st.windUp.v?.stop?.(); // the swell towards a blow that will not come
        S.cue('boss_break', posOpts(e.x, e.y));
      });
      this.listen('td:bossPhase', (p) => {
        if (p && p.e) {
          this.audRide(S.cue(bossCue(p.e, 'phase'), posOpts(p.e.x, p.e.y, 0, { follow: true })), p.e);
          A.duck('combat', -4, 900);
        }
      });
      this.listen('td:bossDeath', (p) => {
        S.cue(bossCue(p && p.e, 'death'), p && p.e ? posOpts(p.e.x, p.e.y) : NO);
        if (!musicStingers()) A.duck('music', -4, 2000);
        A.duck('combat', -4, 1200);
      });
      // Foes with tricks.
      this.listen('td:spawn', (p) => {
        const e = p && p.e,
          now = this.gameTime || 0;
        if (!e || isBoss(e) || !(e.elite || e.affix) || now - st.eliteAt < 1500) return;
        st.eliteAt = now;
        S.cue('elite_arrive', posOpts(e.x, e.y, e.elite ? 0 : -5));
      });
      const foe = (ev, id, db) =>
        this.listen(ev, (p) => {
          if (p && p.e) S.cue(id, posOpts(p.e.x, p.e.y, db || 0));
        });
      foe('td:reveal', 'reveal');
      foe('td:split', 'split');
      foe('td:hexCast', 'hex_throw');
      foe('td:volatile', 'react_overload');
      foe('td:root', 'root', -1);
      this.listen('td:burrow', (p) => {
        if (p && p.e) S.cue(p.under ? 'burrow_in' : 'burrow_out', posOpts(p.e.x, p.e.y));
      });
      this.listen('td:poison', (p) => {
        if (p && p.e && (p.stacks === 1 || Math.random() < 0.3))
          S.cue('poison', posOpts(p.e.x, p.e.y, p.stacks > 1 ? -4 : -1));
      });
      this.listen('td:silence', (p) => {
        const now = this.gameTime || 0,
          tw = p && p.t;
        if (!tw) return;
        st.hush.push({ t: tw, at: now + (p.ms || 3000) });
        if (now - st.silenceAt < 300) return; // a whole corner goes quiet at once
        st.silenceAt = now;
        st.quietedBy = p.e || null;
        // A boss's spell silences towers just before td:bossSpell: this is then the layer under his blow.
        S.cue(p.kind === 'root' ? 'root' : 'silence', posOpts(tw.x, tw.y, p.e && isBoss(p.e) ? -4 : 0));
      });
      this.listen('td:field', (p) => {
        const f = p && FIELD[p.kind + '.' + p.phase];
        if (f)
          S.cue(
            f[0],
            typeof p.x === 'number' ? posOpts(p.x, p.y, f[1], { cat: 'status' }) : { cat: 'status', db: f[1] },
          );
      });
      // Growth and rewards.
      this.listen('td:rank', (p) => {
        const now = this.gameTime || 0;
        if (p && p.t && now - st.rankAt > 250) {
          st.rankAt = now;
          S.cue('rank', posOpts(p.t.x, p.t.y, p.rank > 1 ? 0 : -3));
        }
      });
      this.listen('td:mastery', (p) => {
        if (p && p.t) this.audMastery(p.t);
      });
      this.listen('td:boonOffer', () => {
        st.choosing = true;
        A.setModal(true);
        S.cue('boon_offer');
      });
      this.listen('td:boon', (p) => {
        const r = p && p.boon && p.boon.rarity;
        if (st.choosing) A.setModal(false);
        st.choosing = false;
        S.cue(r && r !== 'common' && r !== 'rare' ? 'boon_fabled' : 'boon_pick', r === 'rare' ? { db: 1.5 } : NO);
      });
      this.listen('td:achievement', () => {
        this.audToast('achievement');
      });
      this.listen('td:unlock', () => {
        this.audToast('unlock');
      });
      // A word on the edge of the screen. (Scenes are spoken line by line by the screen that shows them.)
      this.listen('td:story', (p) => {
        const s = p && (p.entry || p),
          l = s && s.lines && s.lines[0];
        if (l && s.kind !== 'scene') S.voice(l.who || l[0], l.text || l[1]);
      });
      this.listen('td:end', (p) => {
        st.killQ.length = st.coinQ.length = 0;
        if (!musicStingers()) S.stinger(p && p.won ? 'win' : 'lose');
        A.duck('combat', -6, 2500);
      });
      this.listen('td:pause', (p) => {
        const on = !!(p && p.paused);
        A.setPause(on);
        S.ui(on ? 'close' : 'open', { db: -3 });
      });
      this.listen('td:seasonTurn', () => {
        if (this.over) return; // the fanfare has this moment
        S.cue('season_turn', { pan: -0.55, panTo: 0.55, db: 3 });
      }); // it crosses the island from the left, as the picture does
      this.listen('td:speed', (p) => {
        const v = (p && p.speed) || 1;
        A.setSpeed(v);
        S.notes('mallet_low', [Math.round(v) - 1], { db: -3 });
      });
      // Reserved events (emitted once their owners land them): reactions, selection, tools, modals.
      this.listen('td:reaction', (p) => {
        const id = p && p.kind && (REACT_ID[p.kind] || 'react_' + p.kind);
        if (id) S.cue(id, p.e ? posOpts(p.e.x, p.e.y) : NO);
      });
      this.listen('td:select', (p) => {
        const id = p && p.t && SEL_ID[p.t.key];
        if (id) {
          if (!((this.gameTime || 0) - st.mergeAt < 250)) S.cue(id);
          /* after a fusion the new weapon has just said its name */ S.prefetch(nextShots(p.t));
        }
      });
      this.listen('td:tool', () => {
        S.ui('click');
      });
      this.listen('td:weather', (p) => {
        const w = p && p.weather;
        A.setWorldFilter(WORLD_HZ[typeof w === 'string' ? w : w && w.kind] || 6000);
      }); // it can turn in the middle of a wave
      this.listen('td:modal', (p) => {
        const on = !!(p && (p.open || p.opened)),
          what = String((p && (p.name || p.id || p.kind)) || '');
        A.setModal((on && what !== 'soundtest') || st.choosing); // the sound test is there to be heard
        S.ui(
          (/codex|almanac|book|bestiary/i.test(what) ? 'book_' : /chart|map/i.test(what) ? 'chart_' : '') +
            (on ? 'open' : 'close'),
        );
      });
      this.listen('postupdate', this.audTick);

      // UI: Phaser's input reports every interactive object pressed or hovered (buttons are zones).
      const inp = this.input;
      const down = (pointer, obj) => this.audPointer(obj, true);
      const over = (pointer, obj) => this.audPointer(obj, false);
      if (inp && typeof inp.on === 'function') {
        inp.on('gameobjectdown', down);
        inp.on('gameobjectover', over);
      }
      this.events.once('shutdown', () => {
        if (inp && typeof inp.off === 'function') {
          inp.off('gameobjectdown', down);
          inp.off('gameobjectover', over);
        }
        if (S.scene === this) S.scene = null;
        st.killQ.length = st.coinQ.length = 0;
        S.resetCombo?.();
        A.setPause(false);
        A.setModal(false);
        A.setSpeed(1);
        this.audioState = null;
      });

      // A fresh run starts clear: no pause filter, normal speed, the current weather's air.
      A.setPause(!!this.paused);
      A.setModal(false);
      A.setSpeed(this.speed || 1);
      const w = this.weather,
        kind = typeof w === 'string' ? w : w && w.kind;
      A.setWorldFilter(WORLD_HZ[kind] || 6000);
      if (typeof location !== 'undefined' && /audiodebug/.test(location.search || '')) this.audDebugOverlay();
    },

    // ---------- combat ----------
    audShot(p) {
      const t = p && p.t,
        st = this.audioState;
      if (!t || !st) return;
      // A better tower fires a fuller, brighter shot.
      const lvl = (t.nodes && t.nodes.length) || 0;
      Sfx.cue(Sfx.shotId(t), posOpts(t.x, t.y, -2, { vel: 0.3 + 0.08 * Math.min(5, lvl) + Math.random() * 0.35 }));
      const sig = Math.random() < 0.6 && sigId(t);
      if (sig) Sfx.cue(sig, posOpts(t.x, t.y, -4));
      const list = p.targets || null;
      if (list) st.volley.set(t, list);
      if (t.key === 'lightning' || t.key === 'beacon') return; // these land at once: nothing to wait for
      const due = (this.gameTime || 0) + impactMs();
      st.tDue.set(t, due);
      if (list) {
        for (const e of list) if (e) st.eDue.set(e, due);
      } else if (p.target) st.eDue.set(p.target, due);
    },
    audImpact(p) {
      const st = this.audioState,
        e = p && p.target,
        t = p && p.t;
      if (!st || !p) return;
      const o = { db: p.crit ? 1.5 : 0, vel: p.crit ? 0.95 : 0.25 + Math.random() * 0.5 };
      if (typeof p.sx === 'number') {
        o.sx = p.sx;
        o.sy = p.sy;
      } else if (e) posOpts(e.x, e.y, 0, o);
      if (p.hop > 0) {
        // the bolt jumps on
        const now = this.gameTime || 0;
        if (now - st.arcAt >= 60) {
          st.arcAt = now;
          Sfx.cue('arc', o);
        }
      } else this.audStrike(t ? t.key : 'archer', e, o);
      // Kills waiting on this impact sound now, together with it.
      const q = st.killQ;
      let w = 0;
      for (let i = 0; i < q.length; i++) {
        const k = q[i];
        if (k.e === e || (t && k.src === t)) this.audKillNow(k);
        else q[w++] = k;
      }
      q.length = w;
    },
    // One hit: what struck, on what. An arrow is mostly the thing it hits; an element keeps its own voice, damped by the
    // material; a shell, or anything on something big, adds the body under it.
    audStrike(key, e, o) {
      const m = e && e.shield > 0 ? 'shield' : matterOf(e),
        r = weightOf(e),
        big = r >= 12;
      const tune = r >= 16 ? -3 : big ? -1.5 : r <= 7 ? 2 : 0;
      if (key === 'archer' || key === 'thorn') {
        // On cloth the shaft itself is the sound half of the time, so a row of archers stays varied.
        const own = key === 'thorn' ? 'impact_thorn' : 'impact_arrow';
        if ((key === 'thorn' && m !== 'shield' && m !== 'plate') || (m === 'cloth' && Math.random() < 0.5))
          Sfx.cue(own, Object.assign(o, { semis: tune }));
        else Sfx.cue('hit_' + m + (big ? '_big' : ''), Object.assign(o, { semis: big ? 0 : tune }));
        return;
      }
      const body = key === 'cannon' ? (m === 'cloth' ? 0 : -4) : big && Math.random() < 0.5 ? -7 : 0;
      Sfx.cue(
        IMPACT_ID[key] || 'impact_arrow',
        Object.assign({}, o, {
          semis: tune,
          lp: key === 'cannon' || m === 'plate' || m === 'shield' ? 0 : MATTER_HZ[m] || 0,
        }),
      );
      if (body)
        Sfx.cue('hit_' + m + (big ? '_big' : ''), Object.assign({}, o, { db: o.db + body, when: this.audSoon(0.018) }));
    },
    audHit(p) {
      const st = this.audioState;
      if (!st || !p || !p.e || p.type !== 'lightning' || !p.src) return;
      // A chain arc: a lightning hit on an enemy that was not one of the tower's own targets.
      const vol = st.volley.get(p.src);
      if (vol && vol.indexOf(p.e) >= 0) return;
      const now = this.gameTime || 0;
      if (now - st.arcAt < (p.tick ? 700 : 60)) return; // a live wire burns five times a second: it only spits now and then
      st.arcAt = now;
      Sfx.cue('arc', posOpts(p.e.x, p.e.y, p.tick ? -4 : 0));
    },
    audKill(p) {
      const st = this.audioState,
        e = p && p.e;
      if (!st || !e) return;
      if (isBoss(e)) return; // td:bossDeath voices it
      const now = this.gameTime || 0;
      const src = p.src || null;
      const due = Math.max(st.eDue.get(e) || 0, src ? st.tDue.get(src) || 0 : 0);
      const k = {
        e,
        src,
        due: Math.min(due, now + KILL_WAIT_MAX),
        big: e.type === 'tank' || !!e.elite,
        x: e.x,
        y: e.y,
      };
      if (due > now + 1) st.killQ.push(k);
      else this.audKillNow(k);
    },
    audKillNow(k) {
      if (!Sfx.killNote(posOpts(k.x, k.y, 0, { big: k.big }))) return;
      const id = FALL[matterOf(k.e)],
        r = weightOf(k.e);
      if (id && r > 6)
        Sfx.cue(
          id,
          posOpts(k.x, k.y, r >= 12 ? 0 : -3, { semis: r >= 12 ? -2 : r <= 7 ? 2 : 0, when: this.audSoon(0.05) }),
        );
      const st = this.audioState;
      if (st && st.coinQ.length < 4) st.coinQ.push((this.gameTime || 0) + COIN_FLIGHT);
    },
    audHeal(p) {
      const st = this.audioState,
        now = this.gameTime || 0;
      const boss = p && p.e && isBoss(p.e); // the Tidemother mends once a second: every third time, faintly
      if (!st || !p || now - st.healAt < (boss ? 2800 : 350)) return;
      st.healAt = now;
      const e = p.target || p.e;
      Sfx.cue('heal', e ? posOpts(e.x, e.y, boss ? -5 : 0) : NO);
    },
    audWaveStart(p) {
      const w = p && p.weather,
        kind = typeof w === 'string' ? w : w && w.kind;
      AudioMix.setWorldFilter(WORLD_HZ[kind] || 6000);
      Sfx.cue('wave_start');
      const boss = p && p.def && p.def.boss; // he is still seconds away: time to bake his sounds
      if (boss) Sfx.prefetch(['arrive', 'cast', 'spell', 'phase', 'death'].map((k) => bossCue({ boss }, k)));
      if (p && p.final && !musicStingers()) Sfx.stinger('final');
    },
    audAbility(p) {
      if (!p) return;
      const pos = typeof p.x === 'number' ? posOpts(p.x, p.y) : {};
      const kind = p.kind || 'nova',
        now = this.gameTime || 0;
      if (p.phase === 'cancel') {
        Sfx.cue('ability_cancel');
        return;
      }
      if (p.phase === 'arm') {
        Sfx.cue(kind + '_arm');
        return;
      }
      const falls = kind === 'meteor' || kind === 'bloom',
        st = this.audioState;
      if (p.phase === 'cast' && falls) {
        Sfx.cue(kind + '_fall', pos);
        AudioMix.duck('combat', -4, 600);
        AudioMix.duck('music', -2, 700);
        return;
      }
      if (p.phase !== 'cast' && p.phase !== 'impact') return;
      // Those that land where they are cast may send one event or both.
      if (!falls && now - (st.castAt[kind] || -1e9) < 1500) return;
      st.castAt[kind] = now;
      Sfx.cue(kind === 'meteor' ? 'meteor_impact' : kind, pos);
      AudioMix.duck('combat', -4, 600);
      AudioMix.duck('music', -2, 1100);
    },
    audMastery(t) {
      // sent as td:mastery and as td:upgrade: one sound
      const st = this.audioState,
        now = this.gameTime || 0;
      if (!st || (st.mastered === t && now - st.masteredAt < 500)) return;
      st.mastered = t;
      st.masteredAt = now;
      Sfx.prefetch(Sfx.shotId(t));
      Sfx.cue('mastery', posOpts(t.x, t.y));
      // The tower lands after 0.7 s (towers.js): the notes climb from there, and then the new weapon says its name.
      Sfx.arp('mallet', 5, posOpts(t.x, t.y, -6, { cat: 'action', base: 62, gap: 0.08, when: this.audSoon(0.72) }));
      Sfx.cue(Sfx.shotId(t), posOpts(t.x, t.y, 2, { when: this.audSoon(1.15) }));
    },
    // Rewards wait their turn: three at once are heard one after the other (and a fourth is left to the eye).
    audToast(id) {
      const st = this.audioState,
        c = Sfx.ensure();
      if (!st || !c) return;
      const at = Math.max(c.currentTime, st.toastAt);
      if (at - c.currentTime > 2.2) return;
      st.toastAt = at + 0.9;
      Sfx.cue(id, { when: at });
    },
    audRide(v, e) {
      const st = this.audioState;
      if (v && e && st) st.riders.push({ v, e });
    },

    // Per frame (postupdate): kills whose impact never came, and the brutes' footsteps.
    audTick() {
      const st = this.audioState;
      if (!st) return;
      const now = this.gameTime || 0;
      const q = st.killQ;
      if (q.length) {
        let w = 0;
        for (let i = 0; i < q.length; i++) {
          const k = q[i];
          if (k.due <= now) this.audKillNow(k);
          else q[w++] = k;
        }
        q.length = w;
      }
      // A second click will merge or sell: a small rising question for a merge, a falling one for a sale.
      if ((this.mergeOffer || null) !== st.mergeOffer) {
        st.mergeOffer = this.mergeOffer || null;
        if (st.mergeOffer) Sfx.notes('mallet', [0, 1], { gap: 0.11, db: -5, when: this.audSoon(0.1) });
      }
      if ((this.sellOffer || null) !== st.sellOffer) {
        st.sellOffer = this.sellOffer || null;
        if (st.sellOffer) Sfx.notes('coin', [1, 0], { gap: 0.11, db: -4 });
      }
      if (this.over && !st.card && this.endBox && this.endBox.visible === true) {
        st.card = true;
        this.audEndCard();
      }
      // The coins of those kills landing in the purse, as single ticks.
      const cq = st.coinQ;
      while (cq.length && cq[0] <= now) {
        cq.shift();
        if (now - st.coinAt >= COIN_GAP * Math.max(1, this.speed || 1)) {
          st.coinAt = now;
          Sfx.coinTick({ pan: -0.35 });
        }
      }
      if (now < st.nextScan) return;
      st.nextScan = now + STEP_SCAN_MS;
      // Long sounds stay with their foe, whether it walks or the camera moves.
      for (let i = st.riders.length - 1; i >= 0; i--) {
        const r = st.riders[i];
        if (r.v.dead || !r.v.move) st.riders.splice(i, 1);
        else {
          const q = at(r.e.x, r.e.y);
          if (q.sx === q.sx) r.v.move(q.sx, q.sy);
        }
      }
      // Silenced towers wake; those that wake together make one sound.
      let woke = null;
      for (let i = st.hush.length - 1; i >= 0; i--)
        if (st.hush[i].at <= now) {
          woke = st.hush[i].t;
          st.hush.splice(i, 1);
        }
      if (woke) Sfx.cue('silence_end', posOpts(woke.x, woke.y, -2));
      if (now >= st.glowAt && this.towers) {
        // every few seconds one beacon is heard breathing
        st.glowAt = now + 5000 + Math.random() * 3000;
        const b = this.towers.filter((t) => t.key === 'beacon');
        if (b.length) {
          const t = b[Math.floor(Math.random() * b.length)];
          Sfx.cue('beacon_pulse', posOpts(t.x, t.y, -4));
        }
      }
      if (this.enemies && this.enemies.length) this.audPresence(now, st);
    },
    audSoon(s) {
      const c = Sfx.ensure();
      return c ? c.currentTime + s : undefined;
    },
    // The end card arrives (seconds after td:end when a boss falls first): paper, then a quiet note per star. Tonic
    // and fifth only, so they fit the victory phrase in any key.
    audEndCard() {
      const won = !!this.won,
        n = won ? (this.endArgs && this.endArgs.stars) || 1 : 0;
      Sfx.cue(won ? 'ui_open' : 'ui_close', { db: won ? 0 : -2 });
      const t = Sfx.scale()[0],
        b = 60 + ((t + 6) % 12) - 6;
      for (let i = 0; i < n; i++)
        Sfx.cue('star', { midi: b + [0, 7, 12][i], when: this.audSoon(0.45 + 0.24 * i), db: -4 + i });
    },
    // The three foes nearest the middle of the view that have something to be heard by (PRESENCE): a brute steps every
    // ~0.65 s, slower when slowed, not when stunned; a digger only below ground, a wraith most when it is hidden.
    audPresence(now, st) {
      const cam = this.cameras && this.cameras.main,
        wv = cam && cam.worldView;
      let cx = 0,
        cy = 0;
      if (wv && typeof wv.centerX === 'number') {
        cx = wv.centerX;
        cy = wv.centerY;
      } else if (typeof MAP_C === 'number' && typeof proj === 'function') {
        const m = proj(MAP_C / 2, MAP_R / 2);
        cx = m.sx;
        cy = m.sy;
      }
      const near = st.near,
        nd = st.nearD;
      near[0] = near[1] = near[2] = null;
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.leaked || !(e.type in PRESENCE || isBoss(e)) || (e.type === 'digger' && !e.under)) continue;
        const p = at(e.x, e.y);
        const d = (p.sx - cx) * (p.sx - cx) + (p.sy - cy) * (p.sy - cy);
        for (let k = 0; k < 3; k++) {
          if (!near[k] || d < nd[k]) {
            for (let j = 2; j > k; j--) {
              near[j] = near[j - 1];
              nd[j] = nd[j - 1];
            }
            near[k] = e;
            nd[k] = d;
            break;
          }
        }
      }
      for (let k = 0; k < 3; k++) {
        const e = near[k];
        if (!e) break;
        if (e.stunUntil > now || e.holdUntil > now) continue;
        const [id, every, db, semis] = PRESENCE[isBoss(e) ? bossId(e) : e.type] || PRESENCE.tank;
        let next = st.stepAt.get(e);
        if (next === undefined) {
          next = now + Math.random() * every;
          st.stepAt.set(e, next);
        }
        if (now < next) continue;
        const slow = e.slowUntil > now ? 1.6 : 1;
        st.stepAt.set(e, now + every * slow * Math.max(1, (this.speed || 1) * 0.85) * (0.95 + Math.random() * 0.1));
        Sfx.cue(id, posOpts(e.x, e.y, db - k * 2, { cat: 'step', semis }));
      }
    },

    // ---------- UI ----------
    audPointer(obj, down) {
      const inp = obj && obj.input;
      if (!inp) return;
      const cur = inp.cursor;
      if (down) {
        Sfx.ui(cur === 'default' ? 'deny' : 'click');
        return;
      }
      if (cur === 'pointer' || cur === true) Sfx.ui('hover');
    },

    // ---------- ?audiodebug ----------
    audDebugOverlay() {
      if (typeof document === 'undefined' || !document.createElement || !document.body) return;
      let el = document.getElementById('audiodebug');
      if (!el) {
        el = document.createElement('pre');
        el.id = 'audiodebug';
        el.style.cssText =
          'position:fixed;right:8px;top:8px;z-index:99;margin:0;padding:8px 10px;font:11px/1.35 ui-monospace,Menlo,monospace;color:#f4e6c8;background:rgba(20,16,10,.78);border:1px solid rgba(244,230,200,.25);border-radius:6px;pointer-events:none;white-space:pre';
        document.body.appendChild(el);
      }
      const draw = () => {
        if (!this.audioState) return;
        const d = AudioMix.debug(),
          b = SfxBank.progress(),
          c = Sfx.ctx;
        const by = d.by
          ? Object.keys(d.by)
              .map((k) => k + ' ' + d.by[k])
              .join('  ')
          : '';
        const s = d.stats || {};
        el.textContent =
          'audio ' +
          (c ? c.state : 'no context') +
          '   bank ' +
          b.done +
          '/' +
          b.total +
          (b.ready ? ' ready' : '') +
          ' (' +
          b.mode +
          ')\n' +
          'voices ' +
          d.voices +
          '/16   ' +
          by +
          '\n' +
          'started ' +
          (s.started || 0) +
          '  stolen ' +
          (s.stolen || 0) +
          '  limited ' +
          (s.limited || 0) +
          '  dropped ' +
          (s.dropped || 0) +
          '  max ' +
          (s.maxActive || 0) +
          '\n' +
          'glue ' +
          (typeof d.glue === 'number' ? d.glue.toFixed(1) : '-') +
          ' dB   limiter ' +
          (typeof d.limiter === 'number' ? d.limiter.toFixed(1) : '-') +
          ' dB\n' +
          'paused ' +
          AudioMix.state.paused +
          '  air ' +
          AudioMix.state.worldHz +
          ' Hz  speed trim ' +
          AudioMix.state.speedTrimDb +
          ' dB';
      };
      draw();
      const id = setInterval(draw, 250);
      this.events.once('shutdown', () => {
        clearInterval(id);
        if (el.parentNode) el.parentNode.removeChild(el);
      });
    },
  });

  // ---------- ?audiotest ----------
  // Renders a dense battle offline (30 towers for 8 s, impacts, kills, a meteor, a nova, a boss) through a copy of
  // the full mix, and checks: the peak stays at or below the -1 dBFS ceiling, and a quiet tone passes the master
  // at unity (the compressors' automatic makeup gain is undone). Prints to <pre id="audiotest-out"> and the console.
  const AudioTest = {
    async run() {
      const out = [];
      const log = (s) => {
        out.push(s);
        console.log('[audiotest] ' + s);
      };
      const OAC = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
      if (!OAC) {
        log('no OfflineAudioContext');
        return this.show(out);
      }
      const t0 = performance.now();
      SfxBank.bakeAll();
      log(
        'bank baked: ' +
          SfxBank.progress().total +
          ' variants (' +
          Math.round(performance.now() - t0) +
          ' ms on top of the background bake)',
      );
      const vols = AudioMix.volumes,
        keep = Object.assign({}, vols);
      for (const k of Object.keys(vols)) vols[k] = 1; // test at unity faders
      try {
        // 1) Unity: a -30 dBFS 440 Hz tone into the UI bus (no reverb, no pause filter).
        const sr = 48000;
        const u = new OAC(2, sr, sr);
        const um = AudioMix.create(u);
        const osc = u.createOscillator();
        osc.frequency.value = 440;
        const og = u.createGain();
        og.gain.value = Math.pow(10, -30 / 20);
        osc.connect(og);
        og.connect(um.input('ui'));
        osc.start(0);
        const ub = await u.startRendering();
        const rms = (ch, a, b) => {
          let s = 0;
          for (let i = a; i < b; i++) s += ch[i] * ch[i];
          return Math.sqrt(s / (b - a));
        };
        const ur = rms(ub.getChannelData(0), sr / 2, sr),
          ref = Math.pow(10, -30 / 20) / Math.SQRT2;
        const unity = 20 * Math.log10(ur / ref);
        log(
          'unity: a -30 dBFS tone leaves the master at ' +
            (unity >= 0 ? '+' : '') +
            unity.toFixed(2) +
            ' dB (makeup undone: glue ' +
            (20 * Math.log10(um.makeup.glue)).toFixed(2) +
            ' dB, limiter ' +
            (20 * Math.log10(um.makeup.limiter)).toFixed(2) +
            ' dB) ' +
            (Math.abs(unity) <= 0.5 ? 'PASS' : 'FAIL'),
        );

        // 2) Dense battle.
        const secs = 8,
          ctx = new OAC(2, sr * secs, sr);
        const m = AudioMix.create(ctx);
        const res = this.battle(m, secs);
        const buf = await ctx.startRendering();
        let peak = 0,
          sum = 0;
        for (let ch = 0; ch < 2; ch++) {
          const d = buf.getChannelData(ch);
          for (let i = 0; i < d.length; i++) {
            const a = Math.abs(d[i]);
            if (a > peak) peak = a;
            sum += d[i] * d[i];
          }
        }
        const peakDb = 20 * Math.log10(peak || 1e-9),
          rmsDb = 10 * Math.log10(sum / (buf.length * 2) || 1e-12);
        log(
          'dense mix: ' +
            res.cues +
            ' cues asked, ' +
            m.pool.stats.started +
            ' voices started, ' +
            m.pool.stats.limited +
            ' rate-limited, ' +
            m.pool.stats.stolen +
            ' stolen, max ' +
            m.pool.stats.maxActive +
            ' at once',
        );
        log('dense mix: max shots in any 200 ms = ' + res.maxShots200 + ' (limit 6)');
        log(
          'dense mix peak ' +
            peakDb.toFixed(2) +
            ' dBFS (ceiling -1.00) ' +
            (peakDb <= -1 + 1e-3 ? 'PASS' : 'FAIL') +
            ', rms ' +
            rmsDb.toFixed(1) +
            ' dBFS',
        );
        const sp = SfxBank.analyze(buf.getChannelData(0), sr);
        log(
          'dense mix spectrum: centroid ' +
            Math.round(sp.centroid) +
            ' Hz, energy above 6 kHz ' +
            sp.above6k.toFixed(1) +
            ' dB, below 40 Hz ' +
            sp.below45.toFixed(1) +
            ' dB',
        );
        this.result = {
          unity,
          peakDb,
          rmsDb,
          maxShots200: res.maxShots200,
          voices: m.pool.stats.maxActive,
          spectrum: sp,
        };
      } catch (err) {
        log('error: ' + (err && err.message));
      } finally {
        Object.assign(vols, keep);
      }
      return this.show(out);
    },
    // Schedules a dense battle on graph m: 30 towers firing on their cooldowns, each shot's impact 160 ms later
    // (lightning at once), a kill every ~180 ms, a meteor at 3 s, a nova at 5 s, a boss roar at 6 s.
    battle(m, secs) {
      const keys = ['archer', 'cannon', 'frost', 'fire', 'lightning', 'thorn', 'beacon'];
      const cd = { archer: 500, cannon: 1300, frost: 700, fire: 600, lightning: 900, thorn: 900, beacon: 1100 };
      const ev = [];
      for (let i = 0; i < 30; i++) {
        const k = keys[i % 7],
          pan = (((i % 7) - 3) / 3) * 0.65;
        for (let t = Math.random() * cd[k]; t < secs * 1000 - 400; t += cd[k] * (0.9 + Math.random() * 0.2)) {
          ev.push([t, Sfx.shotId(k), pan, -2]);
          ev.push([t + (k === 'lightning' ? 0 : 160), IMPACT_ID[k], pan, 0]);
        }
      }
      for (let t = 400; t < secs * 1000 - 400; t += 120 + Math.random() * 120)
        ev.push([t, 'kill', Math.random() - 0.5, 0]);
      ev.push(
        [2600, 'meteor_fall', 0.2, 0],
        [3150, 'meteor_impact', 0.2, 0],
        [5000, 'nova', -0.3, 0],
        [6000, 'boss_kiln_arrive', 0, 0],
      );
      ev.sort((a, b) => a[0] - b[0]);
      const shots = [];
      let maxShots200 = 0;
      for (const [t, id, pan, db] of ev) {
        const v = Sfx.cue(id, {
          mix: m,
          when: t / 1000 + 0.05,
          pan,
          db,
          midi: id === 'kill' ? Sfx.degreeMidi(60, Math.floor(Math.random() * 4)) : undefined,
        });
        if (v && v.cat === 'shot') {
          shots.push(t);
          while (shots.length && shots[0] <= t - 200) shots.shift();
          maxShots200 = Math.max(maxShots200, shots.length);
        }
      }
      return { cues: ev.length, maxShots200 };
    },
    show(lines) {
      if (typeof document === 'undefined' || !document.createElement || !document.body) return lines;
      let el = document.getElementById('audiotest-out');
      if (!el) {
        el = document.createElement('pre');
        el.id = 'audiotest-out';
        el.style.cssText =
          'position:fixed;left:16px;bottom:16px;z-index:99;margin:0;padding:10px 12px;font:12px/1.45 ui-monospace,Menlo,monospace;color:#f4e6c8;background:rgba(20,16,10,.85);border:1px solid rgba(244,230,200,.3);border-radius:6px;white-space:pre-wrap;max-width:calc(100vw - 32px)';
        document.body.appendChild(el);
      }
      el.textContent = 'audiotest\n' + lines.join('\n');
      return lines;
    },
  };
  globalThis.AudioTest = AudioTest;
  if (
    typeof location !== 'undefined' &&
    /audiotest/.test(location.search || '') &&
    typeof addEventListener === 'function'
  ) {
    addEventListener('load', () => setTimeout(() => AudioTest.run(), 100));
  }
})();
