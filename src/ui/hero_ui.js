// Wren on the screen: picking and sending them, the marks on the ground, the health bar, and the two round buttons at the left
// above the dock (their portrait, and Arrow Fan). The rules are in src/rules/hero.js.
//   Click Wren (or the portrait, or press Y), then click a place: Wren goes there and is let go of again.
//   In one movement: drag from Wren to the place. With a mouse: right-click a place, with nothing else in hand.
//   heroSel   true while the next click on the map says where Wren goes. Picking a tower, a card or an ability ends it.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// Three arrows side by side, spread like a fan.
UIK.ICONS.fan = (x) => {
  for (const a of [-0.62, 0.62, 0]) {
    x.save();
    x.translate(0, 7.5);
    x.scale(0.86, 0.86);
    x.rotate(a);
    x.lineCap = 'round';
    x.strokeStyle = '#20140a';
    x.lineWidth = 4;
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(0, -14);
    x.stroke();
    x.strokeStyle = '#e2b878';
    x.lineWidth = 2;
    x.stroke();
    x.fillStyle = '#f4f7ea';
    x.strokeStyle = '#20140a';
    x.lineWidth = 1.2;
    x.beginPath();
    x.moveTo(0, -20);
    x.lineTo(3.4, -13);
    x.lineTo(0, -14.4);
    x.lineTo(-3.4, -13);
    x.closePath();
    x.stroke();
    x.fill();
    x.fillStyle = a ? '#d8f0b0' : '#f08a68';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(0, -2);
      x.lineTo(s * 2.8, 0.4);
      x.lineTo(s * 2.8, 3.4);
      x.lineTo(0, 1.4);
      x.fill();
    }
    x.restore();
  }
};
// Wren's face, for when there is no live portrait.
UIK.ICONS.wren = (x) => {
  const blob = (c, a, b, r, s = r) => {
    x.fillStyle = c;
    x.beginPath();
    x.ellipse(a, b, r, s, 0, 0, 7);
    x.fill();
  };
  blob('#35492a', 0, 9, 9.5, 5);
  blob('#5a2a18', 0, -2, 8.6, 8.8);
  blob('#d99a6c', 0, 0.6, 6.6, 7);
  x.fillStyle = '#6e3520';
  x.beginPath();
  x.moveTo(-7.4, -1);
  x.quadraticCurveTo(-5, -9, 2, -8.6);
  x.quadraticCurveTo(-1, -3, -7.4, -1);
  x.fill();
  blob('#1c120c', -2.5, 1.2, 0.9, 1.3);
  blob('#1c120c', 2.5, 1.2, 0.9, 1.3);
  blob('#7a3c20', 7, 5, 1.8, 4);
};
const HERO_FACE = document.createElement ? document.createElement('canvas') : { done: false };
if (typeof UI3 !== 'undefined')
  UI3.more.push((kind, add) => {
    if (kind !== 'menu')
      add('wren', 'bust', 96, 96, 1, { on: false, page: true, who: 'wren', mood: 'glad', small: true });
  });

Object.assign(IsoGame.prototype, {
  initHeroUi() {
    this.heroSel = false;
    this.heroPull = null; // the pointer that went down on Wren: { p, x0, y0, was, on }
    this.heroGoal = null;
    this.heroGfx = this.add.graphics().setDepth(619);
    const kb = this.input?.keyboard;
    kb?.on('keydown-Y', () => {
      if (!this.uiBusy()) this.heroPick(!this.heroSel);
    });
    kb?.on('keydown-U', () => {
      if (!this.uiBusy()) this.heroCast();
    });
    this.listen('td:heroDown', ({ ms }) =>
      this.showMsg(`Wren is down and comes back at the keep in ${Math.round(ms / 1000)} seconds`, 2200),
    );
    this.listen('td:heroLevel', ({ level }) => this.showMsg(`Wren is level ${level}: more damage and health`, 1600));
    this.listen('td:end', () => this.heroPick(false));
  },

  heroPick(on) {
    if (on && (!this.hero || !this.hero.here || this.over)) return;
    if (on && !this.heroUp()) {
      this.showMsg(`Wren is back in ${Math.ceil((this.hero.downUntil - this.gameTime) / 1000)} seconds`, 1200);
      return;
    }
    if (on === this.heroSel) return;
    if (on) {
      this.cancelAim();
      if (this.building) this.disarmBuild();
      this.selTower = null;
      this.keyTile = null;
      Sfx.cue?.('ui_open', { db: -6 });
    }
    this.heroSel = on;
    this.heroGoal = null;
    if (on) this.heroLook();
    this.refreshPanel();
  },
  // Picked by key or portrait while out of sight: the view glides to them. It keeps its zoom, and stays there.
  heroLook() {
    const cam = this.cameras.main;
    if (!cam.worldView || !this.camLimits) return;
    const p = proj(this.hero.x, this.hero.y),
      pad = this.viewPad(),
      z = cam.zoom / PX,
      x = LW / 2 + (p.sx - cam.scrollX - cam.width / 2) * z,
      y = LH / 2 + (p.sy - cam.scrollY - cam.height / 2) * z,
      low = LH - pad.b;
    if (x > 24 && x < LW - 24 && y > pad.t + 40 * z && y < low - 16) return;
    this.camBack = null;
    this.camGlideTo(this.keepView(p.sx, p.sy - ((pad.t + low) / 2 - LH / 2) / z, z), 420);
  },
  heroOrder(x, y) {
    if (!this.heroUp()) return false;
    const ok = this.heroGo(x, y);
    this.heroPick(false);
    return ok;
  },
  heroCast() {
    const h = this.hero;
    if (!h || !h.here || this.over || this.paused) return;
    if (this.heroFan()) return;
    if (h.downUntil)
      this.heroPick(true); // says when Wren is back
    else if (h.fanCd > 0) this.showMsg(`${HERO.fan.name} is ready in ${Math.ceil(h.fanCd / 1000)} seconds`, 900);
    else this.showMsg("No foe in Wren's reach", 1000);
  },

  // ---------- pointer (called from src/scene/input.js) ----------
  heroUnder(w) {
    if (!w || !this.heroUp()) return false;
    const h = this.hero,
      q = proj(h.x, h.y),
      m = byFinger() ? 9 : 0;
    if (Math.abs(w.x - q.sx) > 13 + m || w.y > q.sy + 8 + m || w.y < q.sy - 34 - m) return false;
    const t = this.towerUnder(w);
    return !t || t.x + t.y < h.x + h.y;
  },
  // The left button or a finger went down with no tower or ability in hand. True: this press is Wren's.
  heroPress(p, w, g) {
    this.heroPull = null;
    if (this.heroUnder(w)) {
      this.heroPull = { p, x0: p.x, y0: p.y, was: this.heroSel, on: false };
      this.heroPick(true);
      return true;
    }
    if (!this.heroSel) return false;
    const c = Math.floor(g.x),
      r = Math.floor(g.y);
    if (this.towerAt(c, r) || this.ruinAt(c, r)) {
      this.heroPick(false);
      return false;
    }
    // Acts as the button comes up in the same place, so that the ground can still be dragged.
    this.panState = {
      x: p.x,
      y: p.y,
      x0: p.x,
      y0: p.y,
      moved: false,
      then: () => this.heroOrder(g.x, g.y),
      vx: 0,
      vy: 0,
      at: this.time.now,
      p,
    };
    return true;
  },
  heroDrag(p) {
    const s = this.heroPull;
    if (!s.on && Math.hypot(p.x - s.x0, p.y - s.y0) < 14 * PX) return;
    s.on = true;
    this.cursorW = this.worldPoint(p);
    this.hover = null;
  },
  heroRelease(p, over) {
    const s = this.heroPull;
    if (!s || s.p !== p) return false;
    this.heroPull = null;
    if (!s.on) {
      if (s.was) this.heroPick(false);
      return true;
    }
    const w = this.worldPoint(p),
      g = unproj(w.x, w.y);
    if ((over && over.length) || this.uiAt(p.x / PX, p.y / PX)) this.heroPick(false);
    else this.heroOrder(g.x, g.y);
    return true;
  },

  // ---------- on the ground ----------
  // Called with the other marks of the ground, once a picture. Gives the road that lies in reach, or null.
  heroMarks(ug) {
    this.heroBar();
    const h = this.hero;
    if (!this.heroUp() || this.over) return null;
    const pull = this.heroPull && this.heroPull.on,
      mouse = !byFinger() && !this.overUi,
      over = mouse && !this.building && !this.aimingAt() && !this.uiBusy() && this.heroUnder(this.cursorW);
    if (!this.heroSel) {
      if (over && this.place3D) this.place3D.select = { x: h.x, y: h.y };
      return null;
    }
    const w = (pull || (mouse && !over)) && this.cursorW;
    let to = null;
    if (w) {
      const g = unproj(w.x, w.y),
        key = [g.x, g.y, h.x, h.y].map((v) => Math.round(v * 5)).join();
      if (!this.heroGoal || this.heroGoal.key !== key) {
        const way = this.heroWay(g.x, g.y);
        this.heroGoal = { key, at: way[way.length - 1] || null };
      }
      to = this.heroGoal.at;
    }
    const at = to || h,
      R = this.heroRange(),
      color = 0xd8f0b0;
    if (this.place3D) {
      this.place3D.select = { x: h.x, y: h.y };
      this.place3D.ring = { x: at.x, y: at.y, r: R, color };
      if (to) this.place3D.tile = { c: to.x - 0.5, r: to.y - 0.5, color: 0xffd060, mark: '' };
    } else {
      this.drawRangeRing(ug, at.x, at.y, R, color);
      const q = proj(h.x, h.y);
      ug.lineStyle(2.25, UI.gold, 1).strokeEllipse(q.sx, q.sy, 40, 20, 32);
    }
    return { x: at.x, y: at.y, r: R, color };
  },
  // Wren's health while it is not full: at their feet, as the bars of the foes are over the heads.
  heroBar() {
    const h = this.hero,
      g = this.heroGfx,
      on = this.heroUp() && h.hp < h.maxHp;
    if (!g || (!on && !this.heroBarOn)) return;
    this.heroBarOn = on;
    g.clear();
    if (!on) return;
    const q = proj(h.x, h.y),
      w = 30,
      x = q.sx - w / 2,
      y = q.sy + 9;
    // softBox (world3d_bridge.js), as for the foes: Phaser's own round corners cost megabytes a second.
    softBox(g.fillStyle(0x17100a, 0.85), x - 1.5, y - 1.5, w + 3, 7, 3);
    softBox(g.fillStyle(h.hp < h.maxHp * 0.35 ? 0xf0603c : 0x8fdc5a, 1), x, y, Math.max(3, (w * h.hp) / h.maxHp), 4, 2);
  },

  // ---------- the buttons ----------
  buildHeroPanel() {
    const R = 27,
      x = 40,
      y = this.dock.y - 24 - 17 - 12 - R,
      box = this.add.container(x, y).setDepth(692),
      back = this.add
        .image(
          0,
          0,
          UIK.bake(this, 'uihero', 90, 90, (c) => {
            c.translate(45, 45);
            const disc = (r) => {
              c.beginPath();
              c.arc(0, 0, r, 0, 7);
            };
            c.save();
            c.shadowColor = 'rgba(12,6,2,0.6)';
            c.shadowBlur = 12 * PX;
            c.shadowOffsetY = 4 * PX;
            c.fillStyle = '#17120b';
            disc(R + 4);
            c.fill();
            c.restore();
            c.fillStyle = UIK.rad(c, 0, -5, R + 4, [
              [0, '#8fa866'],
              [1, '#35492a'],
            ]);
            disc(R - 1);
            c.fill();
            for (const [r, w, col] of [
              [R + 1, 4, '#17120b'],
              [R + 4, 1.2, '#c8933f'],
            ]) {
              c.lineWidth = w;
              c.strokeStyle = col;
              disc(r);
              c.stroke();
            }
          }),
        )
        .setScale(1 / PX),
      pic = UIK.icon(this, 'wren', 0, 0, 46, 0),
      arc = this.add.graphics(),
      sec = UIK.text(this, 0, 0, '', 18, { bold: true, origin: 0.5 }).setShadow(0, 1, '#1a0f06', 4 * PX),
      tag = this.add
        .image(
          20,
          -20,
          UIK.bake(this, 'uiherotag', 24, 24, (c) => {
            c.beginPath();
            c.arc(12, 12, 9.5, 0, 7);
            c.fillStyle = '#3a2412';
            c.fill();
            c.lineWidth = 1.5;
            c.strokeStyle = '#e0b050';
            c.stroke();
          }),
        )
        .setScale(1 / PX),
      lvl = UIK.text(this, 20, -20, '1', 12, { bold: true, origin: 0.5, color: UI.accent }),
      cap = UIK.key(this, 0, R + 1, 'Y', 0),
      F = Math.max(60, fingerPx()),
      zone = this.add.zone(0, 0, F, F).setInteractive({ useHandCursor: true });
    if (noKeys()) for (const o of [cap.img, cap.text]) o.setVisible(false);
    box.add([back, pic, arc, sec, tag, lvl, cap.img, cap.text, zone]);
    this.heroFace(pic);
    zone.on('pointerover', () => {
      box.setScale(1.05);
      this.showHint(this.heroSays(), 12, y - R - 4, R * 2, true);
    });
    zone.on('pointerout', () => {
      box.setScale(1);
      this.showHint(null);
    });
    zone.on('pointerdown', () => {
      if (!this.uiBusy()) this.heroPick(!this.heroSel);
    });
    const fan = this.makeDial(
      x + 62,
      y + 2,
      {
        id: 'fan',
        key: 'U',
        color: 0xb6d880,
        name: HERO.fan.name,
        text: `Wren shoots at every foe in reach at once, up to ${HERO.fan.most}.`,
        facts: () => `${Math.round(this.heroDamage() * HERO.fan.mul)} damage each, every ${HERO.fan.cd / 1000} s`,
      },
      () => {
        if (!this.uiBusy()) this.heroCast();
      },
    );
    this.heroPanel = { box, fan, arc, sec, lvl, x, y, R, key: '', shown: null };
  },
  // The live portrait of ui3d.js is a square. It is drawn a few times, until its programs are ready, and kept as a round picture.
  heroFace(pic) {
    const show = () => {
      if (!pic.active) return;
      const key = UIK.bake(this, 'uiheroface', 60, 60, (c) => {
        c.beginPath();
        c.arc(30, 30, 26, 0, 7);
        c.clip();
        c.drawImage(HERO_FACE, 0, 1, 60, 60);
      });
      pic.setTexture(key).setScale(1 / PX);
    };
    if (HERO_FACE.done) show();
    else if (this.live && UI3.page && UI3.cells.wren) {
      const cell = UI3.page('wren', HERO_FACE),
        tap = cell.tap;
      let n = 0;
      cell.tap = (bytes, q) => {
        tap(bytes, q);
        if (++n < 3) return;
        UI3.page('wren', null);
        HERO_FACE.done = true;
        show();
      };
    }
  },
  heroSays() {
    const h = this.hero,
      left = HERO.helped - (h.helped % HERO.helped);
    return [
      `Wren, level ${h.level}  [Y]`,
      `${Math.round(this.heroDamage())} damage, ${Math.ceil(h.hp)} of ${h.maxHp} health`,
      h.level < HERO.levels ? `Next level after helping to kill ${left} more foes` : 'Highest level',
      handWords('Click, then click where Wren should go'),
    ].join('\n');
  },
  stepHeroUi() {
    const h = this.hero,
      P = this.heroPanel;
    if (!h || !P) return;
    if (this.heroSel && (this.building || this.selTower || this.over || !this.heroUp() || this.aimingAt()))
      this.heroPick(false);
    const on = h.here && !this.over;
    if (on !== P.shown) {
      P.shown = on;
      P.box.setVisible(on);
      P.fan.box.setVisible(on);
      this.uiRect('hero', P.x - 32, P.y - 32, on ? 122 : 0, on ? 66 : 0);
    }
    if (!on) return;
    P.fan.set(h.downUntil ? Math.max(h.fanCd, 1) : h.fanCd, false, false);
    const full = h.downUntil ? 1 - (h.downUntil - this.gameTime) / HERO.away : h.hp / h.maxHp,
      wait = h.downUntil ? Math.max(1, Math.ceil((h.downUntil - this.gameTime) / 1000)) : 0,
      key = [
        Math.round(full * 60),
        wait,
        h.level,
        this.heroSel,
        Math.floor(((h.helped % HERO.helped) / HERO.helped) * 12),
      ].join();
    if (key === P.key) return;
    P.key = key;
    const top = -Math.PI / 2;
    P.arc.clear();
    if (wait) softDot(P.arc, 0x0c0704, 0.62, 0, 0, P.R - 1);
    // Phaser draws a circle as a hundred lines, again in every frame. So the still rings are in the picture behind, and this one
    // has as many lines as it needs.
    const ring = (r, share) => {
      const n = Math.max(1, Math.ceil(share * 40)),
        list = [];
      for (let i = 0; i <= n; i++) {
        const a = top + (Math.PI * 2 * share * i) / n;
        list.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
      P.arc.strokePoints(list);
    };
    P.arc.lineStyle(4, wait ? 0xb0a080 : full < 0.35 ? 0xf0603c : 0x8fdc5a, 1);
    ring(P.R + 1, Math.max(0.01, full));
    if (this.heroSel) {
      P.arc.lineStyle(2.6, 0xffe08a, 1);
      ring(P.R + 4, 1);
    }
    P.sec.setText(wait ? String(wait) : '');
    P.lvl.setText(String(h.level));
  },
});
