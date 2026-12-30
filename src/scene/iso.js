// The game scene: what a run is made of and its core loop. Its other methods are added by the files that own them
// (Object.assign(IsoGame.prototype, ...)): see docs/ARCHITECTURE.md.
'use strict';

class IsoGame extends Phaser.Scene {
  constructor(key = 'IsoGame') {
    super(key);
  }

  // Subscribes fn (called with this = the scene) to a scene event for the current run only. Listeners added
  // this way are removed when the scene shuts down (restart, back to the menu), so a new run never hears
  // an event twice. Use it for td:* events and for 'update' / 'postupdate'.
  listen(name, fn) {
    if (!this.runListeners) {
      const list = (this.runListeners = []);
      this.events.once('shutdown', () => {
        for (const [n, f] of list) this.events.off(n, f, this);
        if (this.runListeners === list) this.runListeners = null;
      });
    }
    this.events.on(name, fn, this);
    this.runListeners.push([name, fn]);
  }

  create() {
    OX = Math.round(LW / 2 - 72); // the window may have changed since the last run
    this.mapSeed = pickSeed();
    setupRun(this.mapSeed); // [foes-rules] waves.js: TOTAL_WAVES, the island's waves, the difficulty and twists from Run
    const layout = genMap(makeRng(this.mapSeed));
    this.path = layout.path;
    BLOCKS = layout.blocks;
    RUINS = layout.ruins;
    GROUNDS = layout.grounds || new Map();
    this.owned = new Set();
    for (let r = OFF_R; r < OFF_R + 10; r++) for (let c = OFF_C; c < OFF_C + 14; c++) this.owned.add(c + ',' + r);
    this.cleared = 0; // wild tiles cleared for towers since the start
    this.gold = 150;
    this.lives = 20;
    this.wave = 0;
    this.waveActive = false;
    this.waveElapsed = 0;
    this.queue = [];
    this.waveHpScale = 1;
    this.gameTime = 0;
    this.enemies = [];
    this.dying = [];
    this.towers = [];
    this.fx = [];
    this.particles = [];
    this.deferred = [];
    this.selected = 'archer';
    this.weather = WEATHER.clear;
    this.selTower = null;
    this.over = false;
    this.won = false;
    this.hover = null;
    this.occupied = [];
    for (let r = 0; r < MAP_R; r++) this.occupied.push(Array(MAP_C).fill(false));

    const autoplayPage = typeof location !== 'undefined' && /autoplay/.test(location.search);
    this.loadEnemySprites();
    this.seasonBase = autoplayPage ? Math.floor(Math.random() * 4) : 0;
    this.setSeason(this.wave || globalThis.Run?.resume?.wave || 0); // a run that goes on opens in its own season
    this.drawBackdrop();
    this.mapObjs = [];
    this.redrawMap();
    this.waterGfx = this.add.graphics().setDepth(-90);
    this.particleGfx = this.add.graphics().setDepth(900);
    this.glowGfx = this.add.graphics().setDepth(901);
    if (Phaser.BlendModes) this.glowGfx.setBlendMode(Phaser.BlendModes.ADD); // additive: sparks and flares brighten where they overlap
    this.moteGfx = this.add.graphics().setDepth(880);
    this.weatherGfx = this.add.graphics().setDepth(300);
    this.cloudGfx = this.add.graphics().setDepth(280);
    this.flashGfx = this.add.graphics().setDepth(855);
    this.drawVignette();
    // Season light: a sun wash, and a base grade multiplied over the map (weather adds its own tint in drawGrade).
    this.sunGfx = this.add.graphics().setDepth(290);
    this.warmGfx = this.add.graphics().setDepth(288).setBlendMode('MULTIPLY');
    this.paintSeasonTint();
    // Weather colour grade (multiply over the map, under the sun wash) and an additive light layer for glows.
    this.gradeGfx = this.add.graphics().setDepth(289).setBlendMode('MULTIPLY');
    this.glowGfx = this.add.graphics().setDepth(305).setBlendMode('ADD');
    this.uiGfx = this.add.graphics().setDepth(500);
    this.fxGfx = this.add.graphics().setDepth(600);
    this.buildInterface();
    this.settling = 6; // the forecast and the ruins' price tags come some pictures later, so the first one is not late
    // 3D towers: bake once (cached by TowerRender), then each tower's static body is drawn as a texture.
    if (!W3.on && typeof TowerRender !== 'undefined') {
      this.time.delayedCall(300, () =>
        TowerRender.init().then((ok) => {
          if (ok) this.enableBakedTowers();
        }),
      );
    }
    if (!W3.on && typeof EnemyRender !== 'undefined') this.time.delayedCall(300, () => EnemyRender.init()); // 3D enemy figures
    // [3D PROPS] Bake the trees and boulders (prop_render.js), then rebuild the map's trees and rocks in 3D.
    if (!W3.on && typeof PropRender !== 'undefined') {
      this.time.delayedCall(300, () =>
        PropRender.init(SEASON_PAL, TREE_SPECIES).then((ok) => {
          if (ok) this.refreshProps3D();
        }),
      );
    }
    this.setupDepthOfField();
    if (W3.on) this.enterWorld3D(); // the live three.js world (src/world3d) replaces the 2D map drawing
    if (!W3.on && typeof WorldFX !== 'undefined') WorldFX.attach(this); // three.js light, weather and particle overlay (world_fx.js)
    this.runStats = { built: 0, earned: 0 };
    this.lastBuild = null;
    this.speed = 1;
    this.paused = false;
    if (this.cameras && this.cameras.main) this.setupCamera();

    this.toasts = [];

    // Module hooks. Each module sets itself up here and subscribes to td:* events with this.listen().
    // One line per module and owner; when merging branches keep every line (docs/CONTRACT.md).
    this.initTerrain?.(); // [ws/terrain-diorama] map.js, terrain_render.js
    this.initLens?.(); // [ws/light-lens] post.js, world_fx.js
    this.initUnits?.(); // [ws/units-alive] enemies_draw.js, enemy_render.js
    this.initTowers?.(); // [ws/towers-and-landmarks] towers_draw.js, tower_render.js
    this.initLandmarks?.(); // [ws/towers-and-landmarks] landmarks.js, landmark_render.js
    this.initFoes?.(); // [foes-rules] foes.js: difficulty, start gold and lives, foe state
    this.initRules?.(); // [ws/combat-depth] combat.js, rules.js, waves.js
    globalThis.Saga?.attach?.(this); // [saga] saga.js: perks, records, the story
    this.initFx?.(); // [ws/fx-juice] fx.js, abilities.js, time_director.js
    this.initAudioHooks?.(); // [ws/audio-sfx-mix] audio_hooks.js
    this.initMusicDirector?.(); // [ws/music-ambience] music_director.js
    this.initUI?.(); // [ws/ux-controls-hud] ui.js, placement.js, ui_kit.js
    this.initShell?.(); // [ws/ux-shell-onboarding] shell.js
    this.initWaveUI?.(); // [ws/ux-shell-onboarding] wave_ui.js
    this.initCoach?.(); // [ws/ux-shell-onboarding] coach.js
    this.initFeel?.(); // src/scene/feel.js: small answers to what just happened
    if (typeof TDSettings !== 'undefined') {
      // settings changes reach the scene as td:settings
      const off = TDSettings.onChange((key, value) => this.events.emit('td:settings', { key, value }));
      this.events.once('shutdown', off);
    }

    this.input.on('pointerdown', (p, over) => this.onPointerDown(p, over)); // over: the controls under the pointer
    this.steadyPointer();
    this.input.on('pointermove', (p, over) => this.onPointerMove(p, over));
    TOWER_ORDER.forEach((type, i) => {
      this.input.keyboard.on('keydown-' + ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN'][i], () => {
        if (!this.uiBusy()) this.selectTower(type);
      });
    });
    this.input.keyboard.on('keydown-SPACE', () => {
      if (!this.uiBusy() && !(performance.now() < this.talkedTill)) (this.askWave || this.startWave).call(this);
    }); // a press too many in a story does not call the wave
    this.input.keyboard.on('keydown-R', () => {
      if (this.over) this.scene.restart();
    });
    this.input.keyboard.on('keydown-Z', (ev) => {
      if (ev && (ev.ctrlKey || ev.metaKey)) this.undoBuild();
    });
    this.input.keyboard.on('keydown-G', () => {
      if (this.wave === 0 && this.towers.length === 0) this.scene.restart();
      else this.showMsg('A new map is only possible before you build', 1200, 'error');
    });
    this.input.keyboard.on('keydown-ESC', () => this.escapeKey());
    this.input.keyboard.on('keydown-M', () => {
      // a run in progress is only left on a second press
      if (this.over || (this.wave === 0 && !this.towers.length) || this.time.now < (this.leaveUntil || 0)) {
        this.scene.start('IsoMenu');
        return;
      }
      this.leaveUntil = this.time.now + 2500;
      this.showMsg('Press M again to leave this game', 1500);
    });
    this.input.keyboard.on('keydown-N', () => {
      Sfx.muted = !Sfx.muted;
      saveSettings();
      this.showMsg(Sfx.muted ? 'Sound off' : 'Sound on', 900);
    });

    if (/settings/.test(location.search)) this.time.delayedCall(50, () => this.toggleSettings(true));
    if (/autoplay/.test(location.search)) {
      this.gold = 600;
      this.initDemo?.(); // src/scene/demo.js plays the run
      // ?select=<tower>: test hook that upgrades every tower along a different path and opens one in the side panel.
      const pick = /select=(\w+)/.exec(location.search);
      if (pick) {
        const plan = {
          archer: ['R', 'A2', 'A3'],
          frost: ['R', 'B2', 'B3'],
          fire: ['R', 'B2', 'B3'],
          lightning: ['R', 'A2', 'A3'],
        };
        this.gold = 5000;
        for (const t of this.towers) {
          this.selTower = t;
          for (const id of plan[t.key]) this.purchaseId(id);
        }
        this.selTower = this.towers.find((t) => t.key === pick[1]) || this.towers[0] || null;
      }
      this.startWave();
    }
    this.refreshHud();
    this.refreshPanel();
  }

  // One frame, in stages. Each stage is a method owned by one module (docs/CONTRACT.md):
  // tickAbilities (abilities.js), stepSim (combat.js), stepFx (fx.js), drawAll (below) and flushUI (ui.js).
  // delta becomes game time: 0 while paused, scaled by the speed button and by the time director (tScale).
  update(time, delta) {
    this.keyPan(delta);
    const scale = this.tScale ? this.tScale() : 1; // [ws/fx-juice] time_director.js: slow-motion presets
    delta = this.paused || this.choosing ? 0 : delta * this.speed * scale;
    if (!this.over) {
      this.gameTime += delta;
      this.tickAbilities(delta);
      this.stepSim(delta);
    }
    this.stepFx(delta);
    this.drawAll(this.gameTime / 1000);
    this.flushUI();
    if (this.uiCam) this.syncCameras(); // last: what the HUD has just made would be drawn by both cameras for one frame
  }

  // Keeps text and the HUD on the sharp camera and everything else on the map's. An object is looked at when it joins the
  // scene (this.camNew, filled by initUI); a slow full pass catches anything that changed its layer since.
  syncCameras() {
    const all = (this.camPass = (this.camPass || 0) + 1) % 120 === 1,
      fresh = this.camNew || [];
    if (!all && !fresh.length) return;
    const main = this.cameras.main.id,
      ui = this.uiCam.id;
    for (const o of all ? this.children.list : fresh) {
      if (o.parentContainer || o.active === false) continue; // a container's parts show wherever it does
      const uiText = o.type === 'Text' && !o.worldText;
      const uiGfx = o.type !== 'Text' && typeof o.depth === 'number' && o.depth >= 640 && o !== this.particleGfx;
      const sharp = uiText || uiGfx || o === this.vignetteGfx;
      o.cameraFilter = (o.cameraFilter & ~(main | ui)) | (sharp ? main : ui);
    }
    fresh.length = 0;
  }

  // Draws one frame. Every call is a method owned by one module; change the bodies, keep the order.
  drawAll(time) {
    if (!W3.on && typeof WorldFX !== 'undefined') WorldFX.frame(this);
    if (W3.on) {
      this.drawWorld3DOverlay(time);
      return;
    }
    this.drawMotes(time);
    this.drawWater(time);
    this.drawWeather(time);
    this.swayForests(time);
    this.drawGrassSway(time);
    this.drawAirLife(time);
    this.drawClouds(time);
    for (const t of this.towers) this.drawTower(t, time);
    this.drawLandmarks?.(time); // [ws/towers-and-landmarks] landmarks.js
    for (const e of this.enemies) this.drawEnemy(e, time);
    for (const e of this.dying) this.drawEnemy(e, time);
    this.drawGrade();
    this.drawGlow(time);
    this.drawFx(time);
    this.drawPlacementPreview();
  }
}
