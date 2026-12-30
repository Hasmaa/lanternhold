// Boot: creates the Phaser game once every script (including the src/game modules) has loaded.
document.addEventListener('contextmenu', (e) => e.preventDefault());

// Canvas pixels per logical px, so the HUD is drawn at the screen's own resolution: crisp text at every window size.
function screenScale() {
  if (typeof window === 'undefined' || !window.innerWidth) return 1;
  return Math.min(
    3,
    Math.max(1, Math.min(window.innerWidth / LW, window.innerHeight / LH) * (window.devicePixelRatio || 1)),
  );
}

// The window changed size: a new logical width and scale. The title starts over at the new size; a run in progress
// keeps its state and only its interface is built again (relayout in ui.js).
function relayoutGame(game) {
  const was = { LW, LH, PX, OX, fits: fitsRoad() };
  computeLayout();
  PX = screenScale();
  Shell.fit();
  if (LW === was.LW && LH === was.LH && PX === was.PX) return;
  game.scale.setGameSize(Math.round(LW * PX), Math.round(LH * PX));
  const run = game.scene.getScene('IsoGame'),
    menu = game.scene.getScene('IsoMenu');
  Shell.resizing = true; // open windows are on the page and stay
  try {
    if (run && run.sys.isActive()) {
      OX = was.OX;
      run.relayout(was.PX, fitsRoad() !== was.fits);
    } // the map keeps its origin; the camera follows
    else if (menu && menu.sys.isActive()) menu.resized();
  } finally {
    Shell.resizing = false;
  }
}

// The names of the keys appear in the interface of a run in progress.
function namesOfKeys() {
  Shell.fit();
  const g = Shell.game;
  if (!g || !g.sys.isActive()) return;
  Shell.resizing = true;
  try {
    g.relayout(PX, false);
  } finally {
    Shell.resizing = false;
  }
}

// Over the 3D world the interface is flat pictures without masks. Phaser would still ask for a depth and stencil buffer as large as
// the screen (15 MB on an iPad), so it gets a canvas that has none.
function flatCanvas() {
  if (!W3.on || !Phaser.WEBGL) return {};
  const canvas = document.createElement('canvas'),
    context = canvas.getContext('webgl', { alpha: true, depth: false, stencil: false, antialias: false });
  return context ? { type: Phaser.WEBGL, canvas, context } : {};
}

function bootGame() {
  Trouble.guard(Phaser.Game && Phaser.Game.prototype, 'step');
  if (!W3.on && !/[?&]w3=0/.test(location.search)) return Trouble.no3D(); // the flat drawing has no island any more
  computeLayout();
  PX = screenScale();
  Shell.fit();
  const TextProto = Phaser.GameObjects && Phaser.GameObjects.Text && Phaser.GameObjects.Text.prototype;
  if (TextProto) {
    const updateText = TextProto.updateText;
    TextProto.updateText = function () {
      this.style.resolution = PX;
      return updateText.call(this);
    };
  }
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    ...flatCanvas(),
    width: Math.round(LW * PX),
    height: Math.round(LH * PX),
    backgroundColor: '#1c3a22',
    parent: 'game',
    transparent: W3.on, // the live three.js world shows through from below
    antialiasGL: false, // the HUD is images and text, already smooth; smoothing the whole layer again cost 1 to 2 ms a picture
    // Phaser would set aside dozens of large pictures for effects on images. Only the 2D stand-in (post.js) uses any. On an iPad
    // they came to 2 GB, and Safari closes a page long before that.
    disablePreFX: true,
    disablePostFX: W3.on,
    input: { activePointers: 3 }, // the mouse and two fingers: they zoom
    audio: { noAudio: true }, // all sound runs on one AudioContext, owned by Sfx and AudioMix
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    // ?autoplay (test hook) boots straight into the game.
    scene: /autoplay/.test(location.search) ? [IsoGame] : [IsoMenu, IsoGame, HudRehearsal],
  });
  // The same goes for the screen-sized pictures it keeps for effects and masks, which nothing here uses either.
  if (W3.on)
    game.events.once('ready', () => {
      const R = game.renderer,
        all = R && R.pipelines,
        idle = R ? [R.maskTarget, R.maskSource, R.renderTarget] : [];
      for (const name of ['UtilityPipeline', 'BitmapMaskPipeline'])
        idle.push(...((all && all.has(name) && all.get(name).renderTargets) || []));
      for (const t of idle)
        if (t) {
          t.autoResize = true;
          t.scale = 1;
          t.resize(1, 1);
          if (t === R.renderTarget)
            R.off('resize', t.resize, t); // this one grows by itself for a drawn tower card (hud.js)
          else t.autoResize = false;
        }
    });
  if (typeof window !== 'undefined' && window.addEventListener) {
    let timer = 0;
    // Looking away: the run waits. It goes on when the window is in front again, unless it was paused before.
    addEventListener('blur', () => {
      const g = Shell.game;
      if (g && !g.over && g.holdPause && !/autoplay/.test(location.search) && TDSettings.get('pauseOnBlur') !== false)
        g.holdPause('away', true);
    });
    addEventListener('focus', () => {
      const g = Shell.game;
      if (g && g.held && g.held.open.has('away')) g.holdPause('away', false);
    });
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => relayoutGame(game), 120);
    });
  }
  return game;
}
if (typeof document !== 'undefined' && document.fonts && document.fonts.load) {
  document.fonts.load('600 16px Fredoka').then(bootGame, bootGame);
} else {
  bootGame();
}
