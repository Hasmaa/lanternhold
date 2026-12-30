// What an upright phone cannot show: marks at the edge of the free screen for a boss that is out of sight, and for the keep
// while a foe is close to it. A press on one goes there. And a button that brings the normal view back after the player has
// moved it. Wider screens show the whole road, so nothing of this exists there.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js).
'use strict';

const NEAR_KEEP = 4; // tiles of road left when a foe counts as a threat to the keep

Object.assign(IsoGame.prototype, {
  // Called once a frame by drawPlacementPreview.
  stepEdgeMarks() {
    if (!UPRIGHT || !this.dock || !this.camBox || this.rehearsal) return;
    const M = this.edgeMarks || (this.edgeMarks = {}),
      quiet = this.over || this.uiBusy(),
      boss = quiet ? null : this.bossUI && this.bossUI.on && this.bossUI.e;
    let keep = null,
      left = NEAR_KEEP;
    if (!quiet)
      for (const e of this.enemies) {
        const lane = this.laneOf ? this.laneOf(e) : this.path;
        if (e.hp > 0 && !e.leaked && !e.back && e.travel > 0 && lane.total - e.travel < left) {
          left = lane.total - e.travel;
          keep = lane.points[lane.points.length - 1];
        }
      }
    this.edgeMark(M, 'boss', 'skull', 0xd8683a, boss, 30);
    this.edgeMark(M, 'keep', 'heart', 0xd84a3a, keep, 50);
    this.stepHomeButton(quiet);
  },
  edgeMark(M, id, icon, color, at, up) {
    let m = M[id],
      on = false;
    const s = this.edgeAt || (this.edgeAt = { x: 0, y: 0, k: 1 }),
      top = HUD_H + (this.bossUI && this.bossUI.on ? 100 : 26),
      low = LH - this.viewPad().b - 26;
    if (at) {
      const p = proj(at.x, at.y);
      this.uiPoint(p.sx, p.sy - up, s);
      on = s.x < 8 || s.x > LW - 8 || s.y < top - 20 || s.y > low + 20;
    }
    if (!on) {
      if (m && m.box.active) m.box.setVisible(false);
      return;
    }
    if (!m || !m.box.active) m = M[id] = this.makeEdgeMark(icon, color);
    m.at = at;
    const x = Phaser.Math.Clamp(s.x, 36, LW - 36),
      y = Phaser.Math.Clamp(s.y, top, x > LW - 84 ? Math.min(low, this.dock.y - 82) : low), // clear of the home button
      beat = this.reduced() ? 1 : 1 + 0.06 * Math.sin(this.time.now / 160);
    m.box.setVisible(true).setPosition(x, y);
    m.disc.setScale(beat / PX);
    m.arrow.setRotation(Math.atan2(s.y - y, s.x - x));
  },
  makeEdgeMark(icon, color) {
    const box = this.late(this.add.container(0, 0).setDepth(678)),
      disc = this.add.image(
        0,
        0,
        UIK.bake(this, 'uiedge' + icon, 60, 60, (c) => {
          c.translate(30, 30);
          c.shadowColor = 'rgba(12,6,2,0.6)';
          c.shadowBlur = 8 * PX;
          c.fillStyle = UIK.rad(c, 0, -4, 24, [
            [0, UIK.rgba(shade(color, -0.35))],
            [1, UIK.rgba(shade(color, -0.75))],
          ]);
          c.beginPath();
          c.arc(0, 0, 19, 0, 7);
          c.fill();
          c.shadowBlur = 0;
          c.lineWidth = 2;
          c.strokeStyle = UIK.rgba(shade(color, 0.45));
          c.stroke();
        }),
      ),
      arrow = this.add.image(
        0,
        0,
        UIK.bake(this, 'uiarrow' + icon, 64, 64, (c) => {
          c.translate(32, 32);
          c.fillStyle = UIK.rgba(shade(color, 0.45));
          c.beginPath();
          c.moveTo(30, 0);
          c.lineTo(21.5, -7);
          c.lineTo(21.5, 7);
          c.fill();
        }),
      ),
      m = { box, disc, arrow, at: null },
      zone = this.add.zone(0, 0, 50, 50).setInteractive({ useHandCursor: true });
    arrow.setScale(1 / PX);
    box.add([arrow, disc, UIK.icon(this, icon, 0, 0, 20, 0), zone]);
    zone.on('pointerdown', () => {
      if (m.at && !this.uiBusy()) this.camFlyTo(m.at.x, m.at.y, 0, 420);
    });
    return m;
  },

  // Shown when the view has been moved or zoomed away from the normal one.
  stepHomeButton(quiet) {
    let b = this.homeBtn;
    const cam = this.cameras.main,
      h = this.homeView(),
      z = cam.zoom / PX,
      dx = (cam.scrollX + cam.width / 2 - h.x) * z,
      dy = (cam.scrollY + cam.height / 2 - h.y) * z,
      on =
        !quiet &&
        !(this.tp && this.tp.tower) &&
        !this.camTrip &&
        (Math.abs(z / h.z - 1) > 0.08 || Math.hypot(dx, dy) > 60);
    if (!on && !(b && b.gfx.active)) return;
    if (!b || !b.gfx.active) {
      const box = this.late(this.add.container(0, 0).setDepth(676));
      b = this.homeBtn = this.makeButton(LW - 54, this.dock.y - 54, '', () => this.resetView(true), 0, {
        w: 46,
        h: 46,
        icon: 'frame',
        iconSize: 22,
        parent: box,
      });
    }
    b.setVisible(on);
  },
});
