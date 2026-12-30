// The title screen: the live island, the 3D letters (IsoMenu, a Phaser scene). Its menu is on the page: title_ui.js.
// Split out of src/scene/iso.js; loaded right after it. Classic script: these names are shared globals.
'use strict';

class IsoMenu extends Phaser.Scene {
  constructor() {
    super('IsoMenu');
  }

  // still: the window was resized, so the title comes back at its new size without its entrance.
  create({ still, to, sail, pick, thaw, mode } = {}) {
    if (this.sys) this.sys.settings.data = {}; // Phaser keeps restart data; the next visit gets its entrance again
    OX = Math.round(LW / 2 - 72);
    UIK.fresh(this);
    this.biome = SagaLink.run().biome;
    // Its song. Waking the sound takes the page a quarter of a second, so on the first visit it waits for a quiet moment, or for
    // the first click or key press: nothing may sound before that anyway.
    const sing = () => {
      if (sung || TitleUI.scene !== this) return;
      sung = true;
      Music.playTitle?.();
    };
    let sung = false;
    if (typeof Music !== 'undefined') {
      if (Music.eng || !W3.on || W3.shown) Music.playTitle?.();
      else {
        for (const ev of ['pointerdown', 'pointerup', 'keydown'])
          document.addEventListener(ev, sing, { capture: true, once: true });
        this.time.delayedCall(4500, sing);
      }
    }
    this.cameras.main.setZoom(PX).setOrigin(0, 0);
    this.sky = null;
    this.leaving = false;
    this.letters2D = [];
    if (W3.on && W3.game && !W3.game.isW3Menu && !/[?&]seed=/.test(location.search)) keepSeed = W3.game.mapSeed; // coming back from a game
    this.live = UI3.begin(this, 'menu');
    if (W3.on) {
      W3.attachMenu?.(this);
      const m = /[?&]season=(\d)/.exec(location.search);
      W3.game.setSeason?.(m ? Number(m[1]) : 0); // a run opens in winter, and so does the title
    }
    const cx = LW / 2,
      soft = this.reduced() || still;
    this.scrim = UIK.scrim(this, 'menu').setDepth(1).setAlpha(0);
    // The letters land first, then the page's own menu (TitleUI below) rises in under them.
    this.reveal = (wait) => {
      if (this.revealed) return;
      this.revealed = true;
      this.tweens.add({ targets: this.scrim, alpha: 1, duration: 700, ease: 'Sine.easeOut' });
      this.time.delayedCall(wait, () => {
        if (!this.leaving) TitleUI.show();
      });
      this.time.delayedCall(wait + 700, () => {
        if (!this.leaving && HudRehearsal.doneFor !== PX) this.scene.launch('HudRehearsal');
      });
    };
    this.revealed = false;
    if (this.live) {
      const low = LH < 500;
      const name = UI3.image(this, 'title', cx, low ? 54 : midY(106)).setDepth(3);
      if (low) name.setScale(name.scaleX * 0.72);
      Object.assign(UI3.cells.title, { text: 'LANTERNHOLD', still: still || !!to });
      if (!to) UI3.when('title', () => this.reveal(still ? 0 : 150));
      this.time.delayedCall(6000, () => {
        if (!ChartUI.on && !VoyageUI.on) this.reveal(0);
      }); // a very slow start must not hide the menu
    }
    TitleUI.scene = this;
    this.time.delayedCall(2600, () => {
      if (W3.on && globalThis.Chart3D) Chart3D.warm();
    }); // the chart then opens without a stop
    this.events.once('shutdown', () => {
      this.scene.stop('HudRehearsal');
      if (TitleUI.scene === this) TitleUI.scene = null;
    });
    if (to === 'chart') {
      ChartUI.open({ sail, pick, thaw, mode, arrive: true });
      Shell.arrive(900);
    } else if (to === 'voyage') {
      VoyageUI.open();
      Shell.arrive(900);
    }
  }

  reduced() {
    return !!(typeof TDSettings !== 'undefined' && TDSettings.get('reduceMotion'));
  }

  // The window changed size (boot.js): the same island, laid out again. The page's own screens follow by themselves.
  resized() {
    if (this.leaving) return;
    if (ChartUI.on || VoyageUI.on) {
      this.stale = true;
      return;
    } // laid out again when the chart closes
    if (W3.on && W3.game && W3.game.isW3Menu) keepSeed = W3.game.mapSeed;
    this.scene.restart({ still: true });
  }

  // The letters fly off, the towers sink, the walkers burn away, and the game opens on the same view.
  leave() {
    if (this.leaving) return;
    this.leaving = true;
    Sfx.unlock();
    Shell.closeAll();
    const g = W3.on && W3.ready && W3.game && W3.game.isW3Menu ? W3.game : null;
    if (!g || this.reduced()) {
      this.scene.start('IsoGame');
      return;
    }
    if (UI3.cells.title) UI3.cells.title.out = 0;
    this.scene.launch('HudRehearsal', { dock: true }); // paints the dock of this run while the letters fly
    keepSeed = g.mapSeed;
    this.tweens.add({ targets: [this.scrim, ...this.letters2D], alpha: 0, duration: 520, ease: 'Sine.easeIn' });
    const sink = { k: 1 };
    this.tweens.add({
      targets: sink,
      k: 0,
      duration: 380,
      delay: 60,
      ease: 'Cubic.easeIn',
      onUpdate: () =>
        g.towers.forEach((t) => {
          t.born = g.gameTime - 240 * sink.k;
        }),
      onComplete: () => {
        g.towers = [];
      },
    });
    g.enemies.forEach((e) => {
      e.deadAt = g.gameTime;
      e.deathMs = 480;
    });
    g.dying = g.enemies;
    g.enemies = [];
    this.time.delayedCall(640, () => {
      IsoGame.opening = true;
      this.scene.start('IsoGame');
    });
  }

  // Through the mist instead: another island, or the same one from the chart.
  cross() {
    if (this.leaving) return;
    this.leaving = true;
    Sfx.unlock();
    keepSeed = null;
    Shell.closeAll();
    this.scene.start('IsoGame');
  }

  update() {
    const c = this.live && UI3.cells.title,
      p = this.input.activePointer;
    if (c && p) {
      c.ptx = Phaser.Math.Clamp((p.x / PX / LW) * 2 - 1, -1, 1);
      c.pty = Phaser.Math.Clamp((p.y / PX / LH) * 2 - 1, -1, 1);
    }
    // Without the live 3D island (switched off, or it failed to load) a sunset gradient and painted letters stand in.
    if (!this.sky && !W3.on) this.sky = UIK.scrim(this, 'sky').setDepth(0);
    if (!this.letters2D.length && (!this.live || UI3.dead || !W3.on) && !this.leaving) {
      this.buildTitle('LANTERNHOLD', LW / 2, midY(112), 94, this.reduced());
      if (!ChartUI.on && !VoyageUI.on) this.reveal(420);
    }
  }

  // Each letter drops in on its own. Two layers, so no letter's dark edge covers the face of the one before it.
  buildTitle(word, cx, cy, size, soft) {
    const L = UIK.titleLetters(this, word, size, LW * 0.9);
    let x = Math.round(cx - L.width / 2);
    L.letters.forEach((l, i) => {
      if (!l.key) {
        x += l.adv;
        return;
      }
      ['back', 'face'].forEach((layer, k) => {
        const im = this.add
          .image(x + l.adv / 2, cy, l.key + layer)
          .setScale(1 / PX)
          .setDepth(2 + k);
        this.letters2D.push(im);
        if (soft) return;
        im.setAlpha(0).setY(cy - 22);
        this.tweens.add({ targets: im, y: cy, duration: 420, delay: 80 + i * 32, ease: 'Back.easeOut' });
        this.tweens.add({ targets: im, alpha: 1, duration: 180, delay: 80 + i * 32 });
      });
      x += l.adv;
    });
  }
}
