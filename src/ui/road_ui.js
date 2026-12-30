// The barricade and the boulder on the screen: the round button beside Wren's, what a place on the road is worth, the tags over the
// road, the health bar, and the pointer. The rules are in src/rules/road.js, the 3D in src/world3d/road3d.js.
//   Barricade: press its button (or J), then a road tile. A standing one: press it to mend it, or with a barricade in hand to take it down.
//   Boulder: the mouse shows its way, a click lets it go. A finger, or the key O: once to see the way, once more to let it go.
//   wallArmed   true while a barricade is in hand: aimingAt() says 'wall' (hud.js), so useTile calls wallAim(c, r)
//   roadView    what road3d.js draws: { wall: { c, r, ok } or null, rock: the span or null, foes: who would be hit }
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// Three sharpened stakes tied to a beam.
UIK.ICONS.wall = (x) => {
  x.lineJoin = 'round';
  for (const [a, dx] of [
    [-0.34, -6],
    [0.34, 6],
    [0, 0],
  ]) {
    x.save();
    x.translate(dx, 1);
    x.rotate(a);
    x.beginPath();
    x.moveTo(-2.5, 9.5);
    x.lineTo(-2.5, -6.5);
    x.lineTo(0, -11);
    x.lineTo(2.5, -6.5);
    x.lineTo(2.5, 9.5);
    x.closePath();
    x.fillStyle = dx ? '#b57a42' : '#d39a5c';
    x.fill();
    x.lineWidth = 1.5;
    x.strokeStyle = '#2a180a';
    x.stroke();
    x.beginPath();
    x.moveTo(-2, -6.9);
    x.lineTo(0, -10.4);
    x.lineTo(2, -6.9);
    x.closePath();
    x.fillStyle = '#f6e2b8';
    x.fill();
    x.restore();
  }
  x.fillStyle = '#8a5528';
  x.strokeStyle = '#2a180a';
  x.lineWidth = 1.5;
  x.beginPath();
  x.rect(-11.5, 1, 23, 4.6);
  x.fill();
  x.stroke();
  x.strokeStyle = '#f0d89a';
  x.lineWidth = 1.6;
  for (const a of [-6.4, 0, 6.4]) {
    x.beginPath();
    x.moveTo(a - 1.6, 0.6);
    x.lineTo(a + 1.6, 6);
    x.stroke();
  }
};
UIK.ICONS.rock = (x) => {
  x.beginPath();
  for (const [a, b] of [
    [-9.5, 3],
    [-8, -5],
    [-1.5, -9.5],
    [6, -7.5],
    [9.8, 0],
    [7, 7.6],
    [-1, 9.6],
    [-7, 8],
  ])
    x.lineTo(a, b);
  x.closePath();
  x.fillStyle = '#9aa0a8';
  x.fill();
  x.lineWidth = 1.6;
  x.strokeStyle = '#20242c';
  x.stroke();
  x.fillStyle = '#c9ced4';
  x.beginPath();
  for (const [a, b] of [
    [-6.8, -4.4],
    [-1.2, -8.3],
    [4, -6.8],
    [0, -2.4],
  ])
    x.lineTo(a, b);
  x.closePath();
  x.fill();
  x.strokeStyle = '#5c636d';
  x.lineWidth = 1.2;
  x.beginPath();
  x.moveTo(0, -2.4);
  x.lineTo(2.4, 3);
  x.lineTo(-1, 9);
  x.moveTo(2.4, 3);
  x.lineTo(9, 1);
  x.stroke();
};

const WALL_UI = {
  id: 'wall',
  key: 'J',
  name: WALL.name,
  color: 0xc98a4a,
  text: `Stands on the road. Foes on foot stop at it until they break it. ${WALL.most} at a time, built between waves.`,
  aim: 'Click a road tile for the barricade',
  facts: () => `${WALL.cost} gold, ${WALL.hp} health. Bosses smash it at once, flyers pass over it`,
};

Object.assign(IsoGame.prototype, {
  initRoadUi() {
    this.wallArmed = false;
    this.wallSpot = null; // upright phone: the tile that waits for its second tap
    this.rockSure = 0; // until when a second press lets the boulder go
    this.roadView = { wall: null, rock: null, foes: [] };
    this.roadGfx = this.add.graphics().setDepth(618);
    const kb = this.input?.keyboard;
    kb?.on('keydown-J', () => {
      if (!this.uiBusy()) this.wallPick(!this.wallArmed);
    });
    kb?.on('keydown-O', () => {
      if (!this.uiBusy()) this.rockPressed(true);
    });
    this.listen('td:waveStart', () => this.wallPick(false));
    this.listen('td:end', () => this.wallPick(false));
    this.listen('td:wallBreak', ({ e }) =>
      this.showMsg(
        e && (e.type === 'boss' || e.boss) ? 'The boss smashed a barricade' : 'A barricade is broken',
        1300,
        'error',
      ),
    );
    this.listen('td:rockEnd', ({ n, wall }) =>
      this.showMsg(
        n
          ? `The boulder hit ${n} foe${n > 1 ? 's' : ''}${wall ? ' and stopped at the barricade' : ''}`
          : 'The boulder hit nobody',
        1500,
      ),
    );
  },

  // ---------- the barricade ----------
  wallPick(on) {
    if (on === this.wallArmed) return;
    if (on) {
      if (this.over || !this.roadOpen()) return;
      if (!this.roadQuiet()) {
        this.showMsg('Barricades are built between waves', 1200, 'error');
        return;
      }
      this.cancelAim();
      if (this.building) this.disarmBuild();
      if (this.heroSel) this.heroPick(false);
      this.selTower = null;
      Sfx.cue?.('ui_open', { db: -6 });
    }
    this.wallArmed = on;
    if (!on && byFinger()) this.hover = null; // no label is left behind
    this.wallSpot = null;
    this.tileKey = '';
    this.refreshHud();
    this.refreshPanel();
  },
  // The road tile that is meant: the one pressed, or for a finger the nearest one beside it.
  wallTile(c, r) {
    if (this.path.cells.has(c + ',' + r) || !byFinger()) return { c, r };
    let best = { c, r },
      top = 9;
    for (let dc = -1; dc < 2; dc++)
      for (let dr = -1; dr < 2; dr++) {
        const d = Math.abs(dc) + Math.abs(dr);
        if (d < top && this.path.cells.has(c + dc + ',' + (r + dr))) {
          top = d;
          best = { c: c + dc, r: r + dr };
        }
      }
    return best;
  },
  // A press on a tile with a barricade in hand.
  wallAim(c0, r0) {
    const { c, r } = this.wallTile(c0, r0),
      w = this.wallAt(c, r),
      was = this.wallSpot;
    if (w) {
      const gold = Math.floor((WALL.cost * w.hp) / w.max);
      if (this.dropWall(w))
        this.showMsg(gold ? `Barricade taken down: ${gold} gold back` : 'Pieces cleared away', 1200);
      return;
    }
    const why =
      this.wallWhy(c, r) || (this.gold < WALL.cost ? `${WALL.cost - Math.floor(this.gold)} more gold needed` : '');
    if (why) {
      this.flashBad(c, r);
      this.showMsg(why, 1100, 'error');
      return;
    }
    if (UPRIGHT && byFinger() && !(was && was.c === c && was.r === r)) {
      this.wallSpot = { c, r };
      this.hover = { c, r }; // the ghost and the label stand there
      return;
    }
    if (this.buildWall(c, r)) this.wallPick(false);
  },
  // A press on a barricade with nothing in hand.
  useWall(w) {
    const cost = this.wallCost(w);
    if (!cost || !this.roadQuiet()) {
      this.showMsg(`Barricade: ${Math.ceil(w.hp)} of ${w.max} health`, 1300);
      return;
    }
    if (this.gold < cost) {
      this.flashBad(w.c, w.r);
      this.showMsg(`${Math.ceil(cost - this.gold)} more gold needed`, 1000, 'error');
      return;
    }
    const broken = !w.hp;
    if (this.mendWall(w)) this.showMsg(`Barricade ${broken ? 'built again' : 'mended'} for ${cost} gold`, 1200);
    this.tileKey = '';
    this.refreshHud();
  },
  // The label under a tile that has a barricade, or could have one: as tileInfo (placement.js).
  wallInfo(c, r) {
    const w = this.wallAt(c, r);
    if (w) {
      const cost = this.wallCost(w),
        gold = Math.floor((WALL.cost * w.hp) / w.max),
        does = this.wallArmed
          ? `Click to take it down${gold ? `, ${gold} gold back` : ''}`
          : cost && this.roadQuiet()
            ? `Click to ${w.hp ? 'mend it' : 'build it again'} for ${cost} gold`
            : '';
      return {
        act: 'wall',
        ok: true,
        text: w.hp ? `Barricade: ${Math.ceil(w.hp)} of ${w.max} health` : 'Broken barricade',
        more: [does, w.hp && this.thornsAt(w) ? 'Thorn tower in reach: poisons foes who strike it' : '']
          .filter(Boolean)
          .join('\n'),
      };
    }
    const why = this.wallWhy(c, r),
      lack = WALL.cost - Math.floor(this.gold);
    if (why || lack > 0) return { act: 'wall', ok: false, text: why || `${lack} more gold needed`, more: '' };
    const spots = this.roadSpots(c, r).map((s) => this.posAt(s.d - WALL.stop, s.lane)),
      n = this.towers.filter(
        (t) => t.key !== 'beacon' && spots.some((p) => Math.hypot(t.x - p.x, t.y - p.y) <= t.eff.range),
      ).length,
      s = this.rock && this.rockSpan(),
      crush =
        s && this.roadSpots(c, r).some((q) => q.lane === s.lane && q.d - WALL.stop > s.from && q.d - WALL.stop <= s.to),
      thorn = this.thornsAt({ x: c + 0.5, y: r + 0.5 });
    return {
      act: 'wall',
      ok: true,
      text: n ? `${n} tower${n > 1 ? 's reach' : ' reaches'} the foes who stop here` : 'No tower reaches this place',
      more: [
        UPRIGHT && byFinger() ? 'Tap again to build' : '',
        crush ? 'The boulder stops here and hits those who wait twice' : '',
        thorn ? 'Thorn tower in reach: poisons foes who strike it' : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  },

  // ---------- the boulder ----------
  rockUnder(w) {
    const o = this.rock;
    if (!w || !o || !this.rockReady()) return false;
    const q = proj(o.x, o.y),
      m = byFinger() ? 10 : 0;
    return Math.abs(w.x - q.sx) < 13 + m && w.y < q.sy + 7 + m && w.y > q.sy - 20 - m;
  },
  // The left button or a finger went down with nothing in hand (input.js). True: this press was the boulder's.
  rockPress(p, w) {
    if (!this.rockUnder(w)) return false;
    if (this.heroSel) this.heroPick(false);
    this.rockPressed(!!p.wasTouch);
    return true;
  },
  // twice: the first press only shows the way.
  rockPressed(twice) {
    if (!this.rock || this.over || !this.roadOpen()) return;
    const now = this.time.now;
    if (this.rock.roll) return;
    if (!this.rock.ready) {
      this.showMsg('The next boulder comes with the next wave', 1300);
      return;
    }
    if (twice && now > this.rockSure) {
      this.rockSure = now + 4000;
      if (!this.waveActive) this.showMsg('In a wave you can roll this boulder down the road once', 2200);
      return;
    }
    if (!this.waveActive) {
      this.rockSure = now + 2500;
      this.showMsg('In a wave you can roll this boulder down the road once', 2200);
      return;
    }
    this.rockSure = 0;
    this.rollRock();
  },

  // ---------- on the ground ----------
  // Called with the other marks of the ground, once a picture (placement.js).
  roadMarks() {
    const V = this.roadView,
      over =
        !byFinger() &&
        !this.overUi &&
        !this.building &&
        !this.aimingAt() &&
        !this.uiBusy() &&
        this.rockUnder(this.cursorW),
      see = this.rockReady() && !this.building && !this.aimingAt() && (over || this.time.now < this.rockSure);
    V.wall = null;
    V.rock = see ? this.rockSpan() : null;
    V.foes = see ? this.rockFoes(V.rock) : [];
    this.rockTag(over);
    this.wallBars();
  },
  // What the tile cursor or the mouse shows with a barricade in hand. Gives the label.
  wallPreview(h) {
    const t = this.wallSpot || this.wallTile(h.c, h.r),
      key = [t.c, t.r, Math.floor(this.gold), this.towers.length, this.roadKey(), !!this.wallSpot].join();
    if (key !== this.wallSeen) {
      this.wallSeen = key;
      this.wallNow = this.wallInfo(t.c, t.r);
    }
    const i = this.wallNow;
    if (this.wallAt(t.c, t.r) || this.path.cells.has(t.c + ',' + t.r)) {
      if (!this.wallAt(t.c, t.r)) this.roadView.wall = { c: t.c, r: t.r, ok: i.ok };
      this.drawTileMark(this.uiGfx, t.c, t.r, i.ok ? STYLE.ui.valid : STYLE.ui.invalid, '');
    }
    this.hover.c = t.c;
    this.hover.r = t.r;
    return i;
  },
  // Changes whenever a barricade does: the label under the mouse is worked out again then.
  roadKey() {
    let s = this.wallArmed ? 'w' : '';
    for (const w of this.walls || []) s += w.c + ':' + w.r + ':' + Math.ceil(w.hp) + ' ';
    return s;
  },
  wallBars() {
    const key = this.roadKey();
    if (key === this.barsKey) return;
    this.barsKey = key;
    const g = this.roadGfx.clear();
    for (const w of this.walls) {
      if (!w.hp || w.hp >= w.max) continue;
      const q = proj(w.x, w.y),
        x = q.sx - 17,
        y = q.sy + 10,
        k = w.hp / w.max;
      g.fillStyle(0x17100a, 0.85).fillRect(x - 1.5, y - 1.5, 37, 7);
      g.fillStyle(k < 0.35 ? 0xf0603c : 0xe8b45a, 1).fillRect(x, y, Math.max(2, 34 * k), 4);
    }
  },

  // ---------- the tags ----------
  // Over the boulder while a wave runs, over hurt barricades between waves. A press on the tag is a press on the thing.
  rockTag(over) {
    const free =
        !this.over && !this.uiBusy() && !this.banner && !this.building && !this.aimingAt() && !(this.settling > 0),
      sure = this.time.now < this.rockSure,
      n = this.roadView.foes.length,
      foes = `${n} foe${n === 1 ? '' : 's'}`,
      say = over ? `Click: hits ${foes}` : sure ? `${noKeys() ? 'Tap' : 'Press'} again: hits ${foes}` : 'Roll';
    this.roadTag('rock', free && this.waveActive && this.rockReady() ? this.rock : null, 30, 'rock', say, () =>
      this.rockPressed(byFinger()),
    );
    for (let i = 0; i < WALL.most; i++) {
      const w = this.walls[i],
        cost = w ? this.wallCost(w) : 0,
        on = free && w && cost && this.roadQuiet() && !this.selTower && this.gold >= cost;
      this.roadTag(
        'wall' + i,
        on ? w : null,
        30,
        'wall',
        String(cost),
        () => this.walls[i] && this.useWall(this.walls[i]),
      );
    }
  },
  roadTag(id, o, up, icon, say, act) {
    const tags = this.roadTags || (this.roadTags = {});
    let t = tags[id];
    if (t && !t.box.active) t = tags[id] = null;
    if (!o) {
      if (t) t.box.setVisible(false);
      return;
    }
    if (!t || t.say !== say) {
      if (t) t.box.destroy();
      const box = this.late(this.add.container(0, 0).setDepth(676)),
        coin = icon === 'wall',
        x0 = coin ? 46 : 32,
        label = UIK.text(this, 0, 0, say, 13, { bold: true, color: UI.accent, origin: [0, 0.5] }),
        w = Math.ceil(((Number(label.width) || 24) + x0 + 12) / 4) * 4,
        z = fingerBox(-w / 2, -13, w, 26, [0, 16, 0, 16]),
        zone = this.add.zone(z.x, z.y, z.w, z.h).setOrigin(0).setInteractive({ useHandCursor: true });
      label.setPosition(-w / 2 + x0, 0);
      box.add([
        UIK.wood(this, -w / 2, -13, w, 26, 13, { rivets: false }, 0),
        UIK.icon(this, icon, -w / 2 + 17, 0, 18, 0),
        ...(coin ? [UIK.icon(this, 'coin', -w / 2 + 36, 0, 13, 0)] : []),
        label,
        zone,
      ]);
      zone.on('pointerdown', () => {
        if (!this.uiBusy()) act();
      });
      t = tags[id] = { box, say, w, at: { x: 0, y: 0, k: 1 } };
    }
    const p = proj(o.x, o.y),
      at = t.at;
    this.uiPoint(p.sx, p.sy - up, at);
    at.x = Phaser.Math.Clamp(at.x, Math.max(41, t.w / 2 + 8), LW - Math.max(41, t.w / 2 + 8)); // it stays on the screen
    const y = [at.y, at.y + (up + 8) * at.k + 22].find((v) => this.tagFits(at.x, v, t.w));
    t.box.setVisible(y !== undefined).setPosition(Math.round(at.x), Math.round(y ?? at.y));
  },

  // ---------- the button ----------
  buildRoadPanel() {
    const P = this.heroPanel;
    if (!P) return;
    const x = P.x + 62 + 58,
      y = P.y + 2,
      dial = this.makeDial(x, y, WALL_UI, () => {
        if (!this.uiBusy()) this.wallPick(!this.wallArmed);
      }),
      left = UIK.text(this, 20, -20, '', 12, { bold: true, origin: 0.5, color: UI.accent }),
      tag = this.add
        .image(
          20,
          -20,
          UIK.bake(this, 'uiherotag', 24, 24, () => {}),
        )
        .setScale(1 / PX); // as Wren's level (hero_ui.js)
    dial.box.add([tag, left]);
    this.roadPanel = { dial, left, x, y, key: '' };
  },
  stepRoadUi() {
    const P = this.roadPanel;
    if (!P) return;
    if (this.wallArmed && (this.building || this.selTower || this.over || this.heroSel || !this.roadQuiet()))
      this.wallPick(false);
    const on = !this.over && this.roadOpen(),
      quiet = this.roadQuiet(),
      n = WALL.most - this.walls.filter((w) => w.hp > 0).length,
      key = [on, quiet, n, this.wallArmed].join();
    if (key === P.key) return;
    P.key = key;
    P.dial.box.setVisible(on).setAlpha(quiet ? 1 : 0.5);
    P.dial.set(0, this.wallArmed, false);
    P.left.setText(on ? String(n) : '');
    this.uiRect('road', P.x - 29, P.y - 30, on ? 58 : 0, on ? 62 : 0);
  },
});
