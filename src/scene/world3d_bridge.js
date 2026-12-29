// Bridge between the scene and the live three.js world (src/world3d): what Phaser stops drawing while W3 is on,
// and the thin 2D overlay it still draws on top (health bars, status marks, placement hints, flying coins).
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

Object.assign(IsoGame.prototype, {
  // Hides the 2D world layers and starts the 3D world. If three.js cannot load, the 2D world is drawn after all.
  enterWorld3D() {
    const layers = [
      this.waterGfx,
      this.moteGfx,
      this.weatherGfx,
      this.cloudGfx,
      this.sunGfx,
      this.warmGfx,
      this.gradeGfx,
      this.vignetteGfx,
      this.glowGfx,
      this.fxGfx,
      this.flashGfx,
    ];
    layers.forEach((o) => o && o.setVisible(false));
    if (this.cameras.main.resetPostPipeline) this.cameras.main.resetPostPipeline(); // the 3D world has its own lens
    W3.attach(this, () => {
      if (this.sys && this.sys.isActive()) this.scene.restart(); // W3.on is false now: the restart draws in 2D
    });
  },

  drawWorld3DOverlay(time) {
    for (const t of this.towers) {
      if (towerLook !== '3d') {
        this.drawTower(t, time);
        continue;
      } // the flat looks still work, on top of the 3D ground
      t.gfx.clear();
      if (t.img) t.img.setVisible(false);
      if (t.pimg) t.pimg.setVisible(false);
    }
    this.markN = 0;
    for (const e of this.enemies) this.drawEnemyMarks(e, time);
    for (const e of this.dying) e.gfx.clear();
    this.drawCoins();
    this.drawPlacementPreview();
  },

  // Health bar and shield bar above a 3D enemy, shown once it or its shield is hurt, or if it has an elite trait (a coloured
  // stud at the left end). Up to three small lights under the bar: burning, chilled, poisoned, held. Hidden foes show nothing.
  drawEnemyMarks(e) {
    const g = e.gfx.clear(),
      p = proj(e.x + (e.w3ox || 0), e.y + (e.w3oy || 0)),
      r = e.def.r;
    let top = p.sy - (e.w3h ? e.w3h * 0.866 : (ENEMY_SPRITE_H[e.type] || 42) * 0.92) - 7;
    g.setDepth(620);
    if (e.under || e.veiled > 0.5 || e === (this.bossUI && this.bossUI.e)) {
      e.marked = false;
      return;
    } // the boss has his own bar
    const trait = e.affix && globalThis.AFFIXES && AFFIXES[e.affix];
    const frac = Math.max(0, e.hp / e.maxHp),
      sh = e.shieldMax ? Math.max(0, e.shield / e.shieldMax) : 0;
    if (
      (frac >= 1 && (!sh || sh >= 0.99) && !trait) ||
      (this.laneOf ? this.laneOf(e) : this.path).total - e.travel < 0.7
    ) {
      e.marked = false;
      return;
    } // unhurt, or already inside the keep
    const w = Math.max(18, r * 1.7),
      x = p.sx - w / 2;
    // In a crowd, a bar that would cover an earlier one climbs above it, gliding there so it never jumps.
    const M = this.marks || (this.marks = []);
    const h = sh > 0 ? 11 : 8; // a bar with its frame
    let y = top;
    for (let i = 0, pass = 0; i < this.markN && pass < 3; i++) {
      const m = M[i];
      if (Math.abs(m.x - p.sx) < (m.w + w) / 2 && y < m.y + m.h && m.y < y + h) {
        y = m.y - h;
        i = -1;
        pass++;
      }
    }
    // No ladders: in a dense crowd a bar climbs two or three steps when its foe is nearly down, and one that is still fresh
    // gives its place up at the first. So what is left to read is who is about to fall.
    if (top - y > (frac > 0.6 && !trait ? (e.marked ? 13 : 7) : 24) && e.type !== 'boss') {
      e.marked = false;
      return;
    }
    const slot = M[this.markN] || (M[this.markN] = { x: 0, y: 0, w: 0, h: 0 });
    slot.x = p.sx;
    slot.y = y;
    slot.w = w;
    slot.h = h;
    this.markN++;
    e.markLift = e.marked ? e.markLift + (y - top - e.markLift) * 0.25 : y - top; // the first time it is simply there
    e.marked = true;
    top += e.markLift;
    g.fillStyle(0x17140e, 0.78).fillRoundedRect(x - 1.5, top - 1.5, w + 3, sh > 0 ? 9.5 : 6.5, 3);
    g.fillStyle(frac > 0.5 ? 0x8fdc5a : frac > 0.25 ? 0xffc94d : 0xff6a4a, 1).fillRoundedRect(
      x,
      top,
      Math.max(2, w * frac),
      3.5,
      1.7,
    );
    if (sh > 0) g.fillStyle(0x6fb7ff, 1).fillRoundedRect(x, top + 4.6, Math.max(2, w * sh), 2.4, 1.2);
    if (trait)
      g.fillStyle(0x17140e, 0.9)
        .fillCircle(x - 3, top + 1.8, 4.2)
        .fillStyle(trait.color, 1)
        .fillCircle(x - 3, top + 1.8, 2.9);
    const now = this.gameTime,
      y0 = top + (sh > 0 ? 11 : 8);
    let k = 0;
    if (e.burn || (e.burns && e.burns.length)) g.fillStyle(0xff8a3a, 1).fillCircle(x + 2.5 + 6 * k++, y0, 2);
    if (e.slowUntil > now) g.fillStyle(0x9fe3ff, 1).fillCircle(x + 2.5 + 6 * k++, y0, 2);
    if (e.poison && e.poison.stacks) g.fillStyle(0x9ddc4a, 1).fillCircle(x + 2.5 + 6 * k++, y0, 2);
    if (k < 3 && (e.rootUntil > now || e.stunUntil > now))
      g.fillStyle(0xffe27a, 1).fillCircle(x + 2.5 + 6 * k++, y0, 2);
  },
});
