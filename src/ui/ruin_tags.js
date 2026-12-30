// The price tags over ruins the player can pay for: shown between waves while nothing else is in hand, so nobody has to
// find out by chance that the broken buildings can be repaired. A press on the tag is a press on the ruin (useRuin).
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js).
'use strict';

Object.assign(IsoGame.prototype, {
  // Called once a frame by drawPlacementPreview.
  stepRuinTags() {
    if (this.settling > 0) return;
    const tags = this.ruinTags || (this.ruinTags = new Map()),
      quiet =
        this.over ||
        this.waveActive ||
        this.building ||
        this.selTower ||
        this.banner || // the big letters are read first
        this.uiBusy() ||
        this.aimingAt();
    const early = this.wave < 2 && !!this.coach && !this.coach.done.repair; // a newcomer learns to build first
    for (const o of this.ruins || []) {
      const cost = this.ruinCost(o),
        on = !quiet && !early && !o.level && this.gold >= cost;
      let t = tags.get(o);
      if (t && (!t.box.active || t.cost !== cost)) {
        if (t.box.active) t.box.destroy();
        tags.delete(o);
        t = null;
      }
      if (!on) {
        if (t) t.box.setVisible(false);
        continue;
      }
      if (!t) tags.set(o, (t = this.makeRuinTag(o, cost)));
      const at = t.at,
        p = proj(o.x, o.y),
        bob = this.reduced() ? 0 : Math.sin(this.time.now / 620 + o.c) * 2;
      this.uiPoint(p.sx, p.sy - 34, at);
      // Over the ruin; under it where a part of the interface is in the way; not at all where both are taken.
      const y = [at.y, at.y + 34 * at.k + 22].find((v) => this.tagFits(at.x, v, t.w));
      t.box.setVisible(y !== undefined).setPosition(at.x, (y ?? at.y) + bob);
    }
  },
  // A tag w wide around (x, y) lies on the map and touches nothing of the interface.
  tagFits(x, y, w) {
    if (x < 40 || x > LW - 40 || y < HUD_H + 20 || y > this.dock.y - 24) return false;
    const a = w / 2 + 5,
      b = 20;
    for (const n in this.uiRects) {
      const q = this.uiRects[n];
      if (!q.off && x + a > q.x && x - a < q.x + q.w && y + b > q.y && y - b < q.y + q.h) return false;
    }
    return true;
  },
  makeRuinTag(o, cost) {
    const box = this.late(this.add.container(0, 0).setDepth(676)),
      label = UIK.text(this, 0, 0, String(cost), 13, { bold: true, color: UI.accent, origin: [0, 0.5] }),
      w = Math.ceil(((Number(label.width) || 24) + 58) / 4) * 4;
    label.setPosition(-w / 2 + 46, 0);
    const back = UIK.wood(this, -w / 2, -13, w, 26, 13, { rivets: false }, 0),
      z = fingerBox(-w / 2, -13, w, 26, [0, 16, 0, 16]),
      zone = this.add.zone(z.x, z.y, z.w, z.h).setOrigin(0).setInteractive({ useHandCursor: true });
    box.add([
      back,
      UIK.icon(this, 'ruin', -w / 2 + 16, 0, 17, 0),
      UIK.icon(this, 'coin', -w / 2 + 36, 0, 13, 0),
      label,
      zone,
    ]);
    zone.on('pointerover', () => {
      this.showHint(`${o.def.name}\n${o.def.text(o.def.v[0])}`, box.x, box.y - 14, 28);
    });
    zone.on('pointerout', () => this.showHint(null));
    zone.on('pointerdown', () => {
      if (this.uiBusy()) return;
      this.useRuin(o);
      if (o.level) this.showHint(null);
    });
    return { box, cost, w, at: { x: 0, y: 0, k: 1 } };
  },
});
