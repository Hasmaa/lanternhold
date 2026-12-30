// Placement and selection overlays: the hover tile and range preview, the selected tower's rings, the rejected-click flash.
// Also the build tool itself (armBuild), what a tile would do (tileInfo), its label, and the tile cursor of the keyboard.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const BLOCK_WORDS = [
  [/water|pond|lake|river/, 'Water'],
  [/rock|stone|boulder|cliff/, 'Rocks'],
  [/forest|tree|pine/, 'Trees'],
];
UIK.lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
UIK.blockWord = (b) => {
  const k = String((b && (b.kind || b.type)) || b || '').toLowerCase();
  for (const [re, w] of BLOCK_WORDS) if (re.test(k)) return w + ' in the way';
  return 'Nothing can stand here';
};
// Length of road (in tiles) within r of (x, y), over all lanes: exact, segment by segment.
UIK.roadCover = (lanes, x, y, r) => {
  let sum = 0;
  for (const L of lanes)
    for (let i = 0; i < L.points.length - 1; i++) {
      const a = L.points[i],
        b = L.points[i + 1],
        dx = b.x - a.x,
        dy = b.y - a.y,
        A = dx * dx + dy * dy;
      if (!A) continue;
      const fx = a.x - x,
        fy = a.y - y,
        B = fx * dx + fy * dy,
        D = B * B - A * (fx * fx + fy * fy - r * r);
      if (D <= 0) continue;
      const q = Math.sqrt(D),
        t0 = Math.max(0, (-B - q) / A),
        t1 = Math.min(1, (-B + q) / A);
      if (t1 > t0) sum += (t1 - t0) * Math.sqrt(A);
    }
  return sum;
};

Object.assign(IsoGame.prototype, {
  // Outline of a tile, pulled in by inset (tiles) with rounded corners.
  tilePath(c, r, inset = 0.05, round = 0.16) {
    const a = inset,
      b = 1 - inset,
      q = round,
      out = [];
    const corner = (x, y, x0, y0, x1, y1) => {
      // a quadratic curve from (x0, y0) to (x1, y1) around the corner (x, y)
      for (let i = 0; i <= 4; i++) {
        const t = i / 4,
          u = 1 - t,
          p = proj(c + u * u * x0 + 2 * u * t * x + t * t * x1, r + u * u * y0 + 2 * u * t * y + t * t * y1);
        out.push({ x: p.sx, y: p.sy });
      }
    };
    corner(a, a, a, a + q, a + q, a);
    corner(b, a, b - q, a, b, a + q);
    corner(b, b, b, b - q, b - q, b);
    corner(a, b, a + q, b, a, b - q);
    return out;
  },

  // Soft highlight on a tile: fill, glow and rim, plus a mark that reads without colour (check, cross or plus).
  drawTileMark(g, c, r, color, mark, k = 1) {
    if (this.place3D) {
      if (k < 1) this.place3D.bad = { c, r, k };
      else this.place3D.tile = { c, r, color, mark };
      return;
    }
    const edge = this.tilePath(c, r),
      p = proj(c + 0.5, r + 0.5);
    g.fillStyle(color, 0.24 * k).fillPoints(edge, true);
    g.lineStyle(5, color, 0.16 * k).strokePoints(edge, true, true);
    g.lineStyle(1.75, mixHex(color, 0xffffff, 0.45), 0.95 * k).strokePoints(edge, true, true);
    if (!mark) return;
    const strokes = {
      check: [
        [-6, 0, -1.8, 3.4],
        [-1.8, 3.4, 6.4, -3.6],
      ],
      cross: [
        [-5, -3.4, 5, 3.4],
        [5, -3.4, -5, 3.4],
      ],
      plus: [
        [-6, 0, 6, 0],
        [0, -4.4, 0, 4.4],
      ],
    }[mark];
    for (const [w, col, a] of [
      [4.6, 0x1a120a, 0.5],
      [2.4, 0xfffaf0, 1],
    ]) {
      g.lineStyle(w, col, a * k);
      for (const [x0, y0, x1, y1] of strokes) g.lineBetween(p.sx + x0, p.sy + y0, p.sx + x1, p.sy + y1);
    }
  },

  // Range ring: a faint disc, a thin glow and dashes that drift slowly round. A circle of radius R tiles on the
  // ground is an ellipse R * 34 px wide each way (24 * sqrt 2) and half as high.
  drawRangeRing(g, x, y, range, color) {
    if (this.place3D) {
      this.place3D[this.place3D.ring ? 'ring2' : 'ring'] = { x, y, r: range, color };
      return;
    }
    const p = proj(x, y),
      a = range * TW * Math.SQRT1_2,
      b = a / 2,
      pale = mixHex(color, 0xffffff, 0.55);
    g.fillStyle(color, 0.07).fillEllipse(p.sx, p.sy, a * 2, b * 2, 48);
    g.lineStyle(4, 0x2a1a10, 0.16).strokeEllipse(p.sx, p.sy + 1, a * 2, b * 2, 48); // keeps the ring readable on snow
    g.lineStyle(6, color, 0.14).strokeEllipse(p.sx, p.sy, a * 2, b * 2, 48);
    g.lineStyle(1.25, pale, 0.4).strokeEllipse(p.sx, p.sy, a * 2, b * 2, 48);
    const n = Math.max(12, Math.round(a / 5)),
      step = (Math.PI * 2) / n;
    const turn = this.reduced() || !this.time ? 0 : (this.time.now / 9000) % step;
    g.lineStyle(2.2, pale, 0.95);
    for (let i = 0; i < n; i++) {
      const t0 = i * step + turn,
        t1 = t0 + step * 0.5,
        tm = (t0 + t1) / 2;
      const mx = p.sx + Math.cos(tm) * a,
        my = p.sy + Math.sin(tm) * b;
      g.lineBetween(p.sx + Math.cos(t0) * a, p.sy + Math.sin(t0) * b, mx, my).lineBetween(
        mx,
        my,
        p.sx + Math.cos(t1) * a,
        p.sy + Math.sin(t1) * b,
      );
    }
  },

  // ---------- the build tool ----------
  // Takes a tower in hand; the same one again puts it back. A click builds and lets go, Shift keeps it in hand.
  armBuild(type) {
    if (!TOWERS[type] || this.over) return;
    if (globalThis.Run && Array.isArray(Run.towers) && Run.towers.length && !Run.towers.includes(type)) {
      this.showMsg(`${TOWERS[type].name} is not unlocked yet`, 1000, 'error');
      return;
    }
    if (this.building && this.selected === type) {
      this.disarmBuild();
      return;
    }
    this.cancelAim();
    this.selected = type;
    this.building = true;
    this.selTower = null;
    this.tileKey = '';
    this.refreshHud();
    this.refreshPanel();
  },
  disarmBuild() {
    this.placeAt = null;
    if (!this.building) return;
    this.building = false;
    this.tileKey = '';
    this.refreshHud();
    this.refreshPanel();
  },
  // Esc lets go of one thing at a time.
  escapeKey() {
    if (this.uiBusy()) return;
    if (this.cancelAim()) {
      this.refreshHud();
      return;
    }
    if (this.heroSel) {
      this.heroPick(false);
      return;
    }
    if (this.keyTile) {
      this.keyTile = null;
      this.hover = null;
      if (!this.building) return;
    }
    if (this.building) {
      this.disarmBuild();
      return;
    }
    this.selTower = null;
    this.refreshPanel();
  },

  // What stands on a tile and what a click would do: { act, ok, text, more }.
  // act: 'build' | 'tower' | 'ruin' | 'ground' (special ground, nothing in hand) | 'none'.
  tileInfo(c, r) {
    const key = c + ',' + r,
      tower = this.towerAt(c, r);
    if (tower)
      return {
        act: 'tower',
        ok: true,
        text: tower.fused ? tower.fused.name : tower.def.name,
        more: 'Click to see its upgrades',
        tower,
      };
    const ruin = this.ruinAt(c, r);
    if (ruin) {
      const { def, level } = ruin,
        cost = this.ruinCost(ruin),
        lack = cost - this.gold,
        has = level ? def.text(def.v[level - 1]) : '',
        sure = this.ruinOffer && this.ruinOffer.o === ruin && this.time.now < this.ruinOffer.until,
        price = lack > 0 ? `${cost} gold, ${lack} more needed` : `${cost} gold`;
      return {
        act: 'ruin',
        ok: lack <= 0,
        ruin,
        text: level ? def.name : `Ruined ${def.name.toLowerCase().replace(/^old /, '')}`,
        more: !level
          ? `${def.text(def.v[0])}\n${sure ? 'Click again to repair for' : 'Repair:'} ${price}`
          : level === 1
            ? `${has}\n${sure ? 'Click again to improve for' : 'Improve:'} ${price}\nThen: ${def.text(def.v[1])}`
            : has,
      };
    }
    const lanes = this.path.lanes || [this.path],
      road = this.path.cells.has(key);
    if (this.wallAt(c, r)) return this.wallInfo(c, r); // src/ui/road_ui.js
    if (road) return { act: 'none', ok: false, text: 'Foes walk here', more: 'Build beside the road' };
    if (!this.canPlace(c, r)) return { act: 'none', ok: false, text: 'Blocked', more: UIK.blockWord(BLOCKS[key]) };
    const ground = this.groundAt(c, r);
    if (!this.building)
      return ground
        ? { act: 'ground', ok: true, text: ground.def.name, more: this.groundText(ground) }
        : { act: 'none', ok: true, text: '', more: '' };
    const def = TOWERS[this.selected],
      lack = def.cost - this.gold,
      reach = this.reachAt(c, r),
      cover = UIK.roadCover(lanes, c + 0.5, r + 0.5, reach),
      links = this.beaconLinks(c + 0.5, r + 0.5, this.selected, reach),
      mates = this.partnersAt({ key: this.selected, def }, c + 0.5, r + 0.5, reach);
    const near = this.towers
      .filter((t) => Math.abs(t.c - c) + Math.abs(t.r - r) === 1 && !t.fused && t.key !== this.selected)
      .map((t) => typeof mergeDef === 'function' && mergeDef(this.selected, t.key))
      .filter(Boolean);
    return {
      act: 'build',
      ok: lack <= 0,
      reach,
      cover,
      links: links.concat(this.partnerLinks(mates, c + 0.5, r + 0.5)),
      text:
        lack > 0
          ? `${lack} more gold needed`
          : this.selected === 'beacon'
            ? links.length
              ? `Helps ${links.length} tower${links.length > 1 ? 's' : ''}`
              : 'No tower in reach yet'
            : cover < 0.1
              ? 'No road in reach'
              : `Covers ${cover.toFixed(1)} tiles of road`,
      mates,
      more: [
        [
          links.length && this.selected !== 'beacon'
            ? links.length > 1
              ? `Helped by ${links.length} Beacons`
              : 'Helped by a Beacon'
            : '',
          near.length ? `Could fuse into ${near[0].name}` : '',
        ]
          .filter(Boolean)
          .join('  ·  '),
        ground ? `${ground.def.name}: ${UIK.lower(this.groundText(ground, this.selected))}` : '',
        ...this.giftsHere(this.selected, c, r),
        ...this.partnerText(mates),
      ]
        .filter(Boolean)
        .join('\n'),
    };
  },
  // How far the tower in hand would reach from this tile, with the boons and what the beacons there would lend it.
  reachAt(c, r) {
    const key = this.selected,
      x = c + 0.5,
      y = r + 0.5;
    let range = 0;
    if (key !== 'beacon')
      for (const b of this.towers)
        if (b.key === 'beacon' && b.eff.liftRange > range && Math.hypot(b.x - x, b.y - y) <= b.eff.reach)
          range = b.eff.liftRange;
    const s = effectiveStats(
      { def: TOWERS[key], key, nodes: [], c, r, x, y, buffs: range ? { dmg: 0, rate: 0, range } : null },
      this.weather,
      this,
    );
    return key === 'beacon' ? s.reach : s.range;
  },
  // Lines between a beacon and the towers it helps, for a tower of this type at (x, y).
  beaconLinks(x, y, type, reach) {
    const out = [];
    for (const t of this.towers) {
      if ((type === 'beacon') === (t.key === 'beacon')) continue;
      const R = type === 'beacon' ? reach : t.eff.reach || t.eff.range;
      if ((t.x !== x || t.y !== y) && Math.hypot(t.x - x, t.y - y) <= R) out.push({ x0: x, y0: y, x1: t.x, y1: t.y });
    }
    return out;
  },
  // tileInfo of the hovered tile, worked out again only when something it depends on has changed.
  hoverTile() {
    const h = this.hover,
      key = [
        h.c,
        h.r,
        this.building ? this.selected : '',
        Math.floor(this.gold),
        this.towers.length,
        this.ruins.map((o) => o.level).join(''),
        this.ruinOffer && this.time.now < this.ruinOffer.until ? 'sure' : '',
        this.weather.name,
        this.wave,
        this.waveActive,
        this.roadKey(),
        this.boons ? this.boons.length : 0,
      ].join();
    if (key !== this.tileKey) {
      this.tileKey = key;
      this.tileNow = this.tileInfo(h.c, h.r);
    }
    return this.tileNow;
  },

  // The label under the hovered tile: what a click would do, or why it does nothing.
  showTileLabel(i) {
    const L = this.tileLabel,
      on = !!(i && i.text),
      more = !on
        ? ''
        : this.placeAt && i.act === 'build' && i.ok
          ? [i.more, 'Tap again to build'].filter(Boolean).join('\n')
          : handWords(i.more),
      key = on ? i.text + '|' + more + '|' + i.ok : '';
    if (!on) {
      if (L && L.box.visible) L.box.setVisible(false);
      return;
    }
    if (!L || !L.box.active) {
      const box = this.late(this.add.container(0, 0).setDepth(683)),
        back = this.add
          .image(0, 0, '')
          .setOrigin(0)
          .setScale(1 / PX),
        a = UIK.text(this, 0, 0, '', 13, { bold: true }),
        b = UIK.text(this, 0, 0, '', 12, { color: UI.sub });
      box.add([back, a, b]);
      this.tileLabel = { box, back, a, b, key: '', w: 0, h: 0 };
    }
    const T = this.tileLabel;
    if (T.key !== key) {
      T.key = key;
      T.a.setText(i.text).setColor(i.ok ? UI.ink : UI.bad);
      T.b.setText(more).setVisible(!!more);
      T.w = Math.ceil((Math.max(Number(T.a.width) || 0, more ? Number(T.b.width) || 0 : 0) + 22) / 16) * 16;
      T.h = more ? 42 + 16 * (more.split('\n').length - 1) : 26;
      T.back.setTexture(UIK.woodKey(this, T.w, T.h, 9, { rivets: false })).setPosition(-UIK.PAD, -UIK.PAD);
      T.a.setPosition(11, 5);
      T.b.setPosition(11, 22);
    }
    const at = this.labelAt || (this.labelAt = { x: 0, y: 0, k: 1 }),
      h = this.hover,
      p = proj(h.c + 0.5, h.r + 0.5);
    this.uiPoint(p.sx, p.sy + TH / 2, at);
    const x = Phaser.Math.Clamp(at.x - T.w / 2, 8, LW - T.w - 8);
    let y = at.y + 8;
    if (y + T.h > this.dock.y - 6) y = at.y - (TH + 84) * at.k - T.h;
    T.box.setVisible(true).setPosition(Math.round(x * PX) / PX, Math.round(y * PX) / PX);
  },

  // ---------- the tile cursor ----------
  // Enter shows it, the arrows move it, Enter acts like a click, Esc puts it away. Any mouse move does too.
  bindTileCursor() {
    const kb = this.input.keyboard;
    const start = () => {
      // where the cursor begins: the selected tower, the tile under the mouse, or the middle
      const t = this.selTower,
        h = this.hover;
      this.keyTile = t
        ? { c: t.c, r: t.r }
        : h
          ? { c: h.c, r: h.r }
          : { c: Math.floor(MAP_C / 2), r: Math.floor(MAP_R / 2) };
      this.hover = { c: this.keyTile.c, r: this.keyTile.r };
    };
    const go = (dc, dr) => () => {
      if (this.uiBusy()) return;
      if (!this.keyTile) {
        if (!this.building && !this.aimingAt()) return;
        start();
      } // with something in hand the arrows aim it at once
      const k = this.keyTile;
      k.c = Phaser.Math.Clamp(k.c + dc, 0, MAP_C - 1);
      k.r = Phaser.Math.Clamp(k.r + dr, 0, MAP_R - 1);
      this.hover = { c: k.c, r: k.r };
      const at = { x: 0, y: 0 },
        p = proj(k.c + 0.5, k.r + 0.5);
      if (this.uiPoint(p.sx, p.sy, at) && (at.x < 60 || at.x > LW - 60 || at.y < HUD_H + 40 || at.y > this.dock.y - 30))
        this.camFlyTo(k.c + 0.5, k.r + 0.5, 0, 300);
    };
    kb.on('keydown-LEFT', go(-1, 0));
    kb.on('keydown-RIGHT', go(1, 0));
    kb.on('keydown-UP', go(0, -1));
    kb.on('keydown-DOWN', go(0, 1));
    kb.on('keydown-ENTER', (ev) => {
      if (this.uiBusy()) return;
      if (this.keyTile) {
        this.useTile(this.keyTile.c, this.keyTile.r, !!(ev && ev.shiftKey));
        return;
      }
      start();
      this.showMsg('Arrows move, Enter acts, Esc leaves', 1600);
    });
  },

  // The roads whose flyers are still to come, in the next wave or in this one: ui3d.js draws their lines in the sky.
  airRoutes() {
    if (this.over || this.posing) return null; // posing: photo mode
    if (!this.waveActive) return this.nextWaveDef()?.air;
    return this.queue.some((q) => ENEMIES[q.type]?.fly) ? this.waveDef(this.wave)?.air : null;
  },

  // Draws the map overlays into uiGfx each frame. With the live 3D world the same calls only note what to show in
  // this.place3D, and ui3d.js lays it on the real ground: rings, tile frames and a hologram of the tower to be built.
  drawPlacementPreview() {
    this.stepRuinTags();
    this.stepEdgeMarks?.();
    if (this.placeAt && !this.building) this.placeAt = this.hover = null;
    const ug = this.uiGfx.clear();
    const OK = STYLE.ui.valid,
      BAD = STYLE.ui.invalid,
      sel = this.selTower && this.towers.includes(this.selTower) ? this.selTower : null;
    this.place3D = W3.on && typeof UI3 !== 'undefined' && UI3.marks ? {} : null;
    if (sel && this.place3D) {
      this.place3D.ring2 = { x: sel.x, y: sel.y, r: sel.eff.range, color: sel.def.color };
      this.place3D.select = { x: sel.x, y: sel.y };
    } else if (sel) {
      this.drawRangeRing(ug, sel.x, sel.y, sel.eff.range, sel.def.color);
      const q = proj(sel.x, sel.y),
        k = this.reduced() || !this.time ? 0 : Math.sin(this.time.now / 420) * 1.5;
      ug.lineStyle(6, UI.gold, 0.2).strokeEllipse(q.sx, q.sy, 48 + k, 24 + k / 2, 32);
      ug.lineStyle(2.25, UI.gold, 1).strokeEllipse(q.sx, q.sy, 48 + k, 24 + k / 2, 32);
    }
    this.roadMarks?.(); // barricades and the boulder (src/ui/road_ui.js)
    const wren = this.heroMarks?.(ug); // where Wren stands and would go (src/ui/hero_ui.js)
    let info = null,
      road = wren || (sel ? { x: sel.x, y: sel.y, r: sel.eff.range, color: sel.def.color } : null),
      links = sel
        ? this.beaconLinks(sel.x, sel.y, sel.key, sel.eff.reach || sel.eff.range).concat(this.matesOf(sel).links)
        : null;
    if (
      this.hover &&
      !this.over &&
      !this.roadView?.rock && // the way of the boulder is shown
      !this.uiBusy() &&
      this.hover.c >= 0 &&
      this.hover.c < MAP_C &&
      this.hover.r >= 0 &&
      this.hover.r < MAP_R
    ) {
      const { c, r } = this.hover,
        tower = this.towerAt(c, r),
        aim = this.aimingAt();
      if (aim === 'wall') info = this.wallPreview(this.hover);
      else if (aim) {
        // the area an armed ability will hit (the 3D world draws its own mark for the first two)
        const a = ABILITY_UI.find((q) => q.id === aim);
        if (a.r && (!W3.on || (aim !== 'meteor' && aim !== 'nova'))) {
          this.drawRangeRing(ug, c + 0.5, r + 0.5, a.r, a.color);
          this.drawTileMark(ug, c, r, a.color, '');
        }
      } else if (tower) {
        if (tower !== sel) {
          this.drawRangeRing(ug, tower.x, tower.y, tower.eff.range, tower.def.color);
          this.drawTileMark(ug, c, r, UI.gold, '');
          if (this.building) info = { text: 'A tower stands here', more: '', ok: false };
        }
      } else {
        info = this.hoverTile();
        const def = TOWERS[this.selected];
        if (info.act === 'build') {
          this.drawRangeRing(ug, c + 0.5, r + 0.5, info.reach, info.ok ? def.color : BAD);
          road = { x: c + 0.5, y: r + 0.5, r: info.reach, color: info.ok ? def.color : BAD };
          links = info.links;
          if (this.place3D && towerLook === '3d')
            this.place3D.ghost = { type: this.selected, x: c + 0.5, y: r + 0.5, ok: info.ok };
          this.drawTileMark(ug, c, r, info.ok ? OK : BAD, this.place3D ? '' : info.ok ? 'check' : 'cross');
        } else if (info.act === 'ruin') {
          const o = info.ruin;
          if (o.def.r) {
            this.drawRangeRing(ug, o.x, o.y, o.def.r, o.def.color);
            links = this.towers.filter((t) => this.nearRuin(o, t)).map((t) => ({ x0: o.x, y0: o.y, x1: t.x, y1: t.y }));
          }
          this.drawTileMark(ug, c, r, info.ok ? UI.gold : BAD, '');
        } else if (info.act === 'ground') this.drawTileMark(ug, c, r, this.groundAt(c, r).def.color, '');
        else if (info.act === 'wall' && !this.building) this.drawTileMark(ug, c, r, UI.gold, '');
        else if ((this.building || this.keyTile) && info.act !== 'ruin')
          this.drawTileMark(ug, c, r, info.ok ? UI.gold : BAD, info.ok ? '' : 'cross');
        else if (info.act !== 'ruin') info = null; // nothing in hand: the ground stays quiet
      }
    }
    if (this.place3D) {
      this.place3D.road = road;
      this.place3D.air = this.airRoutes();
      this.place3D.links = links;
    } else if (links)
      for (const l of links) {
        const a = proj(l.x0, l.y0),
          b = proj(l.x1, l.y1);
        ug.lineStyle(4, l.color || 0xffd97a, 0.3)
          .lineBetween(a.sx, a.sy - 8, b.sx, b.sy - 8)
          .lineStyle(1.6, 0xfff0c0, 0.95)
          .lineBetween(a.sx, a.sy - 8, b.sx, b.sy - 8);
      }
    this.showTileLabel(info);
    // Rejected click: a red tile that fades out over about 400 ms.
    if (this.badTile && this.time) {
      const age = this.time.now - this.badTile.at;
      if (age >= 0 && age < 400)
        this.drawTileMark(ug, this.badTile.c, this.badTile.r, 0xff3b2e, 'cross', 1 - age / 400);
    }
  },
});
