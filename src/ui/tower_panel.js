// The upgrade panel: a walnut card that opens beside the selected tower. It shows the tower alive in 3D, its rank and
// record, its numbers (before and after the upgrade under the mouse), the tree of three branches with their masteries,
// aim and sale. It never covers the tower, and the keep only where the screen has no other place. Partners for a fusion carry a label on the map.
// The tree is read from the data (TREES, NODE_PARENT, NODE_TIER, availableNodes), so a branch that does not exist is not shown.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// On an upright phone the panel is a sheet across the bottom, over the dock (see placeTowerPanel).
const TP = {
  get W() {
    return UPRIGHT ? LW - 12 : 338;
  },
  BRANCH: ['A', 'B', 'C'],
  KEYS: { A: 'Z', B: 'X', C: 'C' },
  NODE_H: 42,
  GAP: 7,
};
// Where a fusion tag may move when its own place is taken: [outwards, down], the shortest way first.
const TAG_STEPS = [];
for (let x = -260; x <= 260; x += 20) for (let y = -210; y <= 210; y += 14) TAG_STEPS.push([x, y]);
TAG_STEPS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
const BRANCH_INK = { R: 0xe0a94a, A: 0x7fb6e8, B: 0xf0954a, C: 0x86c97c };

// Finds the best place for a w x h card. area: where it may stand. hard: rectangles it must not touch. soft: rectangles it
// would rather not touch, each with a weight k. near: it stays close to this point. Returns { x, y, clear }.
UIK.placeCard = ({ w, h, area, hard = [], soft = [], near, step = 12 }) => {
  const over = (x, y, q) =>
    Math.max(0, Math.min(x + w, q.x + q.w) - Math.max(x, q.x)) *
    Math.max(0, Math.min(y + h, q.y + q.h) - Math.max(y, q.y));
  let best = null,
    score = Infinity;
  const X1 = Math.max(area.x, area.x + area.w - w),
    Y1 = Math.max(area.y, area.y + area.h - h);
  for (let yi = area.y; ; yi += step) {
    const y = Math.min(yi, Y1);
    for (let xi = area.x; ; xi += step) {
      const x = Math.min(xi, X1);
      let block = 0,
        s = 0;
      for (const q of hard) block += over(x, y, q) * (q.k || 1);
      for (const q of soft) s += over(x, y, q) * (q.k || 1);
      s += block * 1000 + Math.hypot(x + w / 2 - near.x, (y + h / 2 - near.y) * 0.6) * 3;
      if (s < score) {
        score = s;
        best = { x: Math.round(x), y: Math.round(y), clear: !block };
      }
      if (x >= X1) break;
    }
    if (y >= Y1) break;
  }
  return best;
};

// What the number strip can show: [label, value(stats) or 0 when it says nothing, format, what the tower lives by: shown before the plain ones].
const one = (v) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toString(),
  pct = (v) => Math.round(v * 100) + '%';
const TOWER_NUMBERS = [
  ['Damage', (s) => s.damage * (s.multishot > 1 ? (1 + (s.multishot - 1) * s.multiDmg) / s.multishot : 1), one], // of one arrow, on average
  ['Range', (s) => s.range, one],
  ['Shots/s', (s) => 1000 / s.cooldown, one],
  ['Arrows', (s) => (s.multishot > 1 ? s.multishot : 0), one],
  ['Burn/s', (s) => s.burnDps, one],
  ['Poison/s', (s) => s.poisonDps, one],
  ['Mine', (s) => (s.mine ? s.damage * s.mine.mul : 0), one, 1],
  ['Rain/s', (s) => (s.rain ? s.damage * s.rain.mul : 0), one, 1],
  ['Sky bolt', (s) => (s.sky ? s.damage * s.sky.mul : 0), one, 1],
  ['Wire/s', (s) => (s.wire ? (s.wire.dps * s.damage) / 18 : 0), one, 1],
  ['Beam/s', (s) => (s.beam ? (s.beam.dps * s.damage) / 5 : 0), one, 1],
  ['Storm/s', (s) => (s.whiteout ? s.damage * s.whiteout.mul : 0), one, 1],
  ['Steam/s', (s) => (s.steam ? s.steam.dps : 0), one, 1],
  ['Pool/s', (s) => (s.pool ? s.pool.dps : 0), one, 1],
  ['Kills at', (s) => s.exec, pct, 1],
  ['Marked', (s) => (s.mark ? s.mark.mul - 1 : 0), (v) => '+' + pct(v), 1],
  ['Heat', (s) => (s.stoke ? s.stoke.per * s.stoke.max : 0), (v) => '+' + pct(v), 1],
  ['Sprouts', (s) => (s.sprout ? s.sprout.max : 0), one, 1],
  ['Avalanche', (s) => (s.avalanche ? s.damage * s.avalanche.mul : 0), one, 1],
  ['Repeats', (s) => s.liftEcho, (v) => '1 in ' + v, 1],
  ['Kill gold', (s) => s.toll, (v) => '+' + pct(v), 1],
  ['Wave gold', (s) => s.market, one, 1],
  ['Interest', (s) => (s.interest ? s.interest.pct : 0), pct, 1],
  ['Blast', (s) => s.splash, one],
  ['Chains', (s) => s.chain, one],
  ['Slow', (s) => s.slow, pct],
  ['Armour −', (s) => s.crack, pct],
  ['Bounces', (s) => s.bounce, one],
  ['Doses', (s) => (s.poison > 1 ? s.poison : 0), one],
  ['Ice slow', (s) => (s.ice ? s.ice.slow : 0), pct],
  ['Crit', (s) => (s.crit ? s.crit.chance : 0), pct],
  ['Stun', (s) => (s.stun ? s.stun.chance : 0), pct],
  ['Gives dmg', (s) => s.lift, pct],
  ['Gives rate', (s) => s.liftRate, pct],
  ['Freeze', (s) => (s.freezeEvery ? s.freezeMs / 1000 : 0), (v) => one(v) + 's'],
  ['Root', (s) => (s.rootEvery ? s.rootMs / 1000 : 0), (v) => one(v) + 's'],
];
// Up to n rows { label, now, next, better } for the strip. What an upgrade changes comes first. b may be null.
UIK.numberRows = (a, b, n = 4) => {
  const rows = [];
  TOWER_NUMBERS.forEach(([label, get, f, lead], i) => {
    const x = Number(get(a)) || 0,
      y = b ? Number(get(b)) || 0 : x;
    if (!(x > 0) && !(y > 0)) return;
    const now = f(x),
      next = f(y);
    rows.push({
      label,
      now,
      next: b && now !== next ? next : '',
      better: y >= x,
      i,
      k: (b && now !== next ? 0 : lead ? 50 : 100) + i,
    });
  });
  return rows
    .sort((p, q) => p.k - q.k)
    .slice(0, n)
    .sort((p, q) => p.i - q.i);
};

Object.assign(IsoGame.prototype, {
  buildTowerPanel() {
    const W = TP.W,
      box = (this.tpBox = this.add.container(0, 0).setDepth(700).setVisible(false)),
      P = 12;
    const put = (o) => {
        box.add(o);
        return o;
      },
      txt = (x, y, s, size, o) => put(UIK.text(this, x, y, s, size, o));
    const cols = TP.BRANCH.filter((b) => NODE_IDS.some((id) => id[0] === b)),
      tiers = Math.max(...NODE_IDS.map((id) => NODE_TIER[id]));
    // On a phone on its side the plaques are higher, a finger's place each, and the head and the note give up the room for it.
    const F = fingerPx(),
      far = !UPRIGHT && F > TP.NODE_H + TP.GAP,
      pitch = far ? F : TP.NODE_H + TP.GAP,
      nodeH = Math.floor(pitch - TP.GAP);
    const Y = far ? { strip: 91, root: 135, tree: 182 } : { strip: 96, root: 142, tree: 142 + 40 + TP.GAP + 3 };
    const treeEnd = Y.tree + (tiers - 1) * pitch,
      BH = UPRIGHT ? 44 : 34, // the two buttons at the foot
      H = far ? 427 : treeEnd + 40 + 14 + BH;
    this.tp = { W, H, cols, tiers, Y, key: '', nodes: {}, x: 0, y: 0, tower: null, hover: null, sure: 0 };
    this.tpBack = put(
      this.add
        .image(-UIK.PAD, -UIK.PAD, UIK.woodKey(this, W, H, 16))
        .setOrigin(0)
        .setScale(1 / PX),
    );
    // The glow behind the picture takes the colour of the tower. One board serves all of them: each would weigh 5 MB.
    this.tpGlow = put(
      this.add
        .image(
          0,
          0,
          UIK.bake(this, 'uitpglow', 140, 138, (x) => {
            UIK.rr(x, 2, 2, W - 4, H - 4, 14);
            x.clip();
            x.fillStyle = UIK.rad(x, 54, 52, 84, [
              [0, UIK.rgba(0xffffff, 0.4)],
              [0.5, UIK.rgba(0xffffff, 0.14)],
              [1, UIK.rgba(0xffffff, 0)],
            ]);
            x.fillRect(0, 0, 140, 138);
          }),
        )
        .setOrigin(0)
        .setScale(1 / PX),
    );
    const guard = put(this.add.zone(0, 0, W, H).setOrigin(0).setInteractive()); // the card swallows clicks
    guard.on('pointerover', () => {
      this.hover = null;
    });
    this.tpArt = null;
    this.side3D = this.live3D('side', 54, 52, [], box);
    if (this.side3D) {
      this.side3D.img.setScale(0.6 / UI3.res);
      this.side3D.on = false;
    }
    this.tpName = txt(106, 12, '', 18, { bold: true });
    this.tpRank = put(this.add.image(116, 47, UIK.iconKey(this, 'rank', 17)).setScale(0.5 / PX));
    this.tpLine = txt(106, 39, '', 12, { color: UI.accent, bold: true });
    this.tpFacts = txt(106, 57, '', 12, { color: UI.sub, leading: 2 });
    this.tpClose = this.makeButton(
      W - (UPRIGHT ? 48 : 38),
      UPRIGHT ? 8 : 10,
      '',
      () => {
        this.selTower = null;
        this.refreshPanel();
      },
      0,
      UPRIGHT
        ? { w: 40, h: 40, icon: 'close', iconSize: 16, parent: box, room: [8, 8, 8, 8] }
        : { w: 28, h: 28, icon: 'close', iconSize: 13, parent: box, room: [18, 10, 10, 18] },
    );
    // Numbers, four cells side by side.
    put(UIK.panel(this, P, Y.strip, W - P * 2, 39, 'slot', 0, 8));
    const cw = (W - P * 2) / 4;
    this.tpCells = [0, 1, 2, 3].map((i) => ({
      x: P + cw * (i + 0.5),
      label: txt(P + cw * (i + 0.5), Y.strip + 11, '', 11, { color: UI.sub, origin: 0.5 }),
      value: txt(P + cw * (i + 0.5), Y.strip + 27, '', 14, { bold: true, origin: 0.5 }),
    }));
    this.tpLinks = put(this.add.graphics());
    const nw = (W - P * 2 - TP.GAP * (cols.length - 1)) / cols.length;
    for (const id of NODE_IDS) {
      const i = cols.indexOf(id[0]);
      if (id === 'R') this.tp.nodes.R = this.makeNode(id, P, Y.root, W - P * 2, 40);
      else if (i >= 0)
        this.tp.nodes[id] = this.makeNode(id, P + i * (nw + TP.GAP), Y.tree + (NODE_TIER[id] - 2) * pitch, nw, nodeH);
    }
    // One line of explanation under the tree, then the two actions.
    // On the smallest phones there is no room for it there: it takes the place of the tower's record while it has something to say.
    const tight = (this.tp.tight = treeEnd + 30 > H - BH - 12);
    this.tpNote = tight
      ? txt(106, 36, '', 12, { color: UI.ink, wrap: W - 106 - 12, leading: 0 })
      : txt(P + 4, treeEnd, '', 12, { color: UI.ink, wrap: W - P * 2 - 8, leading: 1 });
    const half = (W - P * 2 - 8) / 2;
    this.tpAim = this.makeButton(
      P,
      H - BH - 12,
      'Aim',
      () => {
        this.cycleTarget();
        this.tp.key = '';
        this.refreshPanel();
      },
      0,
      {
        w: half,
        h: BH,
        size: 13,
        icon: 'aim',
        iconSize: 16,
        parent: box,
        room: [4, 10, 4, 12],
        hint: 'Which foe it fires at first',
      },
    );
    this.tpSell = this.makeButton(P + half + 8, H - BH - 12, 'Sell', () => this.askSell(), 0, {
      w: half,
      h: BH,
      size: 13,
      icon: 'bag',
      iconSize: 16,
      parent: box,
      room: [4, 10, 4, 12],
      hint: 'Sell this tower  [Del]',
    });
    this.fuseTags = [];
    const kb = this.input.keyboard;
    for (const b of cols)
      kb.on('keydown-' + TP.KEYS[b], (ev) => {
        if (!(ev && (ev.ctrlKey || ev.metaKey))) this.buyBranch(b);
      });
    for (const k of ['DELETE', 'BACKSPACE'])
      kb.on('keydown-' + k, () => {
        if (this.selTower && !this.uiBusy()) this.askSell();
      });
    kb.on('keydown-TAB', (ev) => {
      if (ev && ev.preventDefault) ev.preventDefault();
      this.nextTower(ev && ev.shiftKey ? -1 : 1);
    });
  },

  // A plaque of the tree: a name, a price or a mark, all in one zone.
  makeNode(id, x, y, w, h) {
    const wide = id === 'R',
      box = this.tpBox,
      n = { id, x, y, w, h, look: '', hover: false };
    n.back = this.add.image(x + w / 2, y + h / 2, '').setScale(1 / PX);
    n.name = UIK.text(this, wide ? x + 12 : x + w / 2, wide ? y + 12 : y + 13, '', 12, {
      bold: true,
      origin: wide ? [0, 0.5] : 0.5,
    });
    n.desc = wide ? UIK.text(this, x + 12, y + 28, '', 12, { color: UI.sub, origin: [0, 0.5] }) : null;
    n.cost = UIK.text(this, 0, 0, '', 12, { bold: true, color: UI.accent, origin: [0, 0.5] });
    n.icon = this.add.image(0, 0, UIK.iconKey(this, 'coin', 12)).setScale(0.5 / PX);
    const g = TP.GAP / 2, // the zones meet, so the way from one plaque to the next never crosses a gap
      z = fingerBox(x - g, y - g, w + TP.GAP, h + TP.GAP, [0, wide ? 12 : 0, 0, 0]);
    n.zone = this.add.zone(z.x, z.y, z.w, z.h).setOrigin(0).setInteractive({ useHandCursor: true });
    box.add([n.back, n.name, ...(n.desc ? [n.desc] : []), n.cost, n.icon, n.zone]);
    n.zone.on('pointerover', () => {
      if (byFinger()) return; // a finger does not hover: see pressNode
      this.tp.hover = id;
      this.tp.key = '';
    });
    n.zone.on('pointerout', () => {
      if (!byFinger() && this.tp.hover === id) {
        this.tp.hover = null;
        this.tp.key = '';
      }
    });
    n.zone.on('pointerdown', () => this.pressNode(id));
    return n;
  },

  // Skin of a plaque. look: own, buy, poor (cannot pay yet), later (needs the one before) or shut (the other branch was taken).
  nodeKey(w, h, id, look, hover) {
    const tone = BRANCH_FILL[id[0]] || 0x6a5a44,
      master = NODE_TIER[id] === 4,
      alpha = { own: 1, buy: 1, poor: 0.75, later: 0.45, shut: 0.28 }[look];
    return UIK.bake(
      this,
      ['uinode', Math.round(w), h, tone.toString(16), look, hover ? 1 : 0, master ? 1 : 0].join('_'),
      w + 16,
      h + 16,
      (x) => {
        const s = (i = 0) => UIK.rr(x, 8 + i, 8 + i, w - i * 2, h - i * 2, 9 - i);
        if (hover || (master && look !== 'shut')) {
          x.save();
          x.shadowColor = master ? `rgba(255,206,92,${hover ? 0.95 : 0.55 * alpha})` : 'rgba(255,230,170,0.6)';
          x.shadowBlur = 8 * PX;
          x.fillStyle = '#20150d';
          s();
          x.fill();
          x.restore();
        }
        x.fillStyle = '#1b110a';
        s();
        x.fill();
        const top = look === 'own' ? 0xe9b24a : tone,
          lift = hover ? 0.16 : 0;
        x.fillStyle = UIK.lin(x, 8, 8 + h, [
          [0, UIK.rgba(shade(top, 0.14 + lift), alpha)],
          [1, UIK.rgba(shade(top, -0.34 + lift), alpha)],
        ]);
        s(1);
        x.fill();
        x.fillStyle = UIK.lin(x, 9, 9 + h * 0.5, [
          [0, `rgba(255,255,255,${0.2 * alpha})`],
          [1, 'rgba(255,255,255,0)'],
        ]);
        s(1);
        x.fill();
        x.lineWidth = master ? 1.8 : 1.2;
        x.strokeStyle = master
          ? `rgba(255,214,110,${0.35 + 0.65 * alpha})`
          : look === 'own'
            ? '#fff0c0'
            : UIK.rgba(shade(tone, 0.45), 0.25 + 0.6 * alpha);
        s(0.8);
        x.stroke();
        if (master)
          for (const cx of [8, 8 + w]) {
            x.save();
            x.translate(cx, 8 + h / 2);
            x.rotate(Math.PI / 4);
            x.fillStyle = look === 'shut' ? '#4b3a22' : '#ffd36a';
            x.fillRect(-3.4, -3.4, 6.8, 6.8);
            x.lineWidth = 1;
            x.strokeStyle = '#5a3712';
            x.strokeRect(-3.4, -3.4, 6.8, 6.8);
            x.restore();
          }
      },
    );
  },

  nodeLook(t, id, open) {
    if (t.nodes.includes(id)) return 'own';
    if (open.includes(id)) return this.gold >= this.upgradeCost(t, id) ? 'buy' : 'poor';
    const other = t.nodes.find((n) => n !== 'R');
    return other && other[0] !== id[0] ? 'shut' : 'later';
  },

  pressNode(id, key = false) {
    const t = this.selTower;
    if (!t || this.uiBusy()) return;
    // With a finger the first tap shows what the upgrade changes, the second buys it. A key buys at once.
    if (!key && byFinger() && this.tp && this.tp.hover !== id) {
      this.tp.hover = id;
      this.tp.key = '';
      return;
    }
    const look = this.nodeLook(t, id, availableNodes(t)),
      short = this.upgradeCost(t, id) - this.gold;
    if (look === 'buy') {
      this.purchaseId(id);
      if (byFinger() && this.tp) this.tp.hover = null;
      if (this.side3D) {
        this.side3D.kick = 14;
        this.side3D.flash = 1;
      }
    } else if (look === 'poor') this.showMsg(`${short} more gold needed`, 900, 'error');
    else if (look === 'later') this.showMsg(`Buy ${TREES[t.key][NODE_PARENT[id]].name} first`, 900, 'error');
    else if (look === 'shut') this.showMsg('This tower is on another path', 900, 'error');
    if (this.tp) this.tp.key = '';
  },
  // Z, X and C: the next upgrade of the left, middle or right branch (or the first one, which all branches share).
  buyBranch(b) {
    const t = this.selTower;
    if (!t || this.uiBusy()) return;
    const open = availableNodes(t),
      id = open.includes('R') ? 'R' : open.find((n) => n[0] === b);
    if (id) this.pressNode(id, true);
    else if (t.nodes.length) this.pressNode(NODE_IDS.find((n) => n[0] === b && !t.nodes.includes(n)) || 'R', true);
  },
  nextTower(step) {
    if (this.uiBusy() || !this.towers.length) return;
    const L = [...this.towers].sort((a, b) => a.x - a.y - (b.x - b.y)),
      i = L.indexOf(this.selTower);
    this.disarmBuild?.();
    this.selTower = L[(i + step + L.length) % L.length] || L[0];
    this.refreshPanel();
  },
  saleValue(t) {
    return this.sellValue ? this.sellValue(t) : Math.round(t.spent * 0.5);
  },
  askSell() {
    const t = this.selTower;
    if (!t) return;
    if (this.tp.sure > this.time.now) {
      this.tp.sure = 0;
      this.sellSelected();
      return;
    }
    this.tp.sure = this.time.now + 2600;
    this.tp.key = '';
    this.refreshPanel();
  },

  // Shows, fills or hides the panel. Runs every frame, writes only when something it shows has changed.
  refreshTowerPanel() {
    const p = this.tp;
    if (!p) return;
    const t = this.over ? null : this.selTower;
    if (t !== p.tower) {
      const was = p.tower;
      p.tower = t;
      p.hover = null;
      p.sure = 0;
      p.key = '';
      // Writing all ten plaques takes a slow tablet 50 ms, so another tower's plaques are filled in turn, a few a frame.
      p.wait = t && this.live ? Object.keys(p.nodes) : [];
      for (const n of p.wait) {
        const q = p.nodes[n];
        q.key = '';
        for (const o of [q.name, q.desc, q.cost, q.icon]) if (o) o.setAlpha(0);
      }
      this.events.emit('td:select', { t });
      if (UPRIGHT && this.camBox) this.showAbovePanel(t);
      if (!t) {
        this.uiRect('tower', 0, 0, 0, 0);
        if (this.side3D) this.side3D.on = false;
        if (this.tpArt) {
          this.tpArt.destroy();
          this.tpArt = null;
        }
        this.tpBox.setVisible(false);
        this.dockAside(false);
        this.camReturn();
        this.setFuseTags(null);
        return;
      }
      this.placeTowerPanel(true);
      this.tpBox.setVisible(true);
      this.dockAside(true);
      if (this.side3D) this.side3D.on = true;
      else {
        if (this.tpArt) this.tpArt.destroy();
        this.tpArt = this.towerMini(t.key, 54, 88, 0.8);
        this.tpBox.add(this.tpArt);
      }
      if (!was && this.tweens) {
        this.tweens.killTweensOf(this.tpBox);
        this.tpBox.setAlpha(0).setScale(this.reduced() ? 1 : 0.96);
        this.tweens.add({ targets: this.tpBox, alpha: 1, scale: 1, duration: 160, ease: 'Cubic.easeOut' });
      }
    }
    if (!t) return;
    const now = this.gameTime,
      still = Math.max(0, (t.silencedUntil || 0) - now),
      sure = p.sure > this.time.now,
      slow = Math.floor(this.time.now / 500);
    const open = availableNodes(t),
      purse = open.map((id) => (this.gold >= this.upgradeCost(t, id) ? 1 : 0)).join('');
    const key = [
      t.nodes.join(),
      t.fused ? t.fused.with : '',
      p.hover,
      purse,
      sure,
      t.rank,
      Math.ceil(still / 1000),
      slow === p.slow ? 0 : Math.round((t.dmgTotal || 0) / 10) + '|' + t.kills,
      t.target,
      this.weather.name,
      t.eff.damage,
      t.eff.cooldown,
      t.eff.range,
    ].join('/');
    if (key === p.key && !(p.wait && p.wait.length)) return;
    p.key = key;
    p.slow = slow;
    this.fillTowerPanel(t, open, still, sure);
  },

  fillTowerPanel(t, open, still, sure) {
    const p = this.tp,
      W = p.W,
      set = (o, s, c) => {
        if (o.said !== s) {
          o.said = s;
          o.setText(s);
        }
        if (c && o.ink !== c) {
          o.ink = c;
          o.setColor(c);
        }
        return o;
      };
    this.tpGlow.setTint(t.def.color);
    const name = t.fused ? t.fused.name : t.def.name,
      tree = TREES[t.key];
    set(this.tpName, name);
    const R = typeof RANKS !== 'undefined' ? RANKS : null,
      rank = R && R[t.rank || 0] ? R[t.rank || 0].name : t.rank ? `Rank ${t.rank}` : '',
      next = R && R[(t.rank || 0) + 1];
    this.tpRank.setVisible(!!t.rank && !still);
    this.tpLine.setX(t.rank && !still ? 128 : 106);
    set(
      this.tpLine,
      still
        ? `Silenced for ${Math.ceil(still / 1000)} s`
        : [
            rank || (TOWER_CARD[t.key] || {}).role || '',
            t.fused ? `with ${TOWERS[t.fused.with] ? TOWERS[t.fused.with].name : t.fused.with}` : '',
          ]
            .filter(Boolean)
            .join('  ·  '),
      still ? UI.bad : UI.accent,
    );
    const lent =
      t.buffs && t.buffs.dmg
        ? `  ·  Beacon +${Math.round(t.buffs.dmg * 100)}%`
        : next && t.xp !== undefined
          ? `  ·  ${Math.ceil(Math.max(1, next.xp - t.xp))} more to ${next.name}`
          : '';
    set(
      this.tpFacts,
      `${UIK.short(t.dmgTotal || 0)} damage dealt\n${t.kills || 0} foe${t.kills === 1 ? '' : 's'} killed${lent}`,
    );
    // Numbers: now, or before and after the plaque under the mouse.
    const id = p.hover,
      node = id && tree[id],
      fresh = node && !t.nodes.includes(id);
    let after = null;
    if (fresh) {
      const nodes = t.nodes.slice();
      for (let q = id, add = []; q; q = NODE_PARENT[q]) {
        if (!nodes.includes(q)) add.unshift(q);
        if (!NODE_PARENT[q] || nodes.includes(NODE_PARENT[q])) {
          nodes.push(...add);
          break;
        }
      }
      after = effectiveStats(Object.assign({}, t, { nodes }), this.weather, this);
    }
    const rows = UIK.numberRows(t.eff, after);
    this.tpCells.forEach((c, i) => {
      const r = rows[i];
      set(c.label, r ? r.label : '');
      set(
        c.value,
        r ? (r.next ? `${r.now} → ${r.next}` : r.now) : '',
        r && r.next ? (r.better ? UI.good || '#a8e87a' : UI.bad) : UI.ink,
      );
      UIK.snap(c.label, c.x, p.Y.strip + 11);
      UIK.snap(c.value, c.x, p.Y.strip + 27);
    });
    // The tree.
    const g = this.tpLinks.clear(),
      looks = {},
      wait = p.wait || [];
    wait.splice(0, 4);
    for (const n in p.nodes) looks[n] = this.nodeLook(t, n, open);
    for (const n in p.nodes) {
      const par = p.nodes[NODE_PARENT[n]],
        q = p.nodes[n],
        on = looks[n] === 'own',
        live = looks[n] === 'buy' || looks[n] === 'poor';
      if (par) {
        const x = q.x + q.w / 2;
        g.lineStyle(on ? 4 : 2.5, on ? 0xffd36a : BRANCH_INK[n[0]], on ? 1 : live ? 0.8 : 0.22).lineBetween(
          x,
          par.y + par.h - 1,
          x,
          q.y + 1,
        );
      }
      if (!wait.includes(n)) this.fillNode(q, tree[n], looks[n], t, this.tp.hover === n);
    }
    // One line of help.
    let note = '',
      ink = UI.sub;
    if (node) {
      const lead =
        looks[id] === 'shut'
          ? 'Locked. This tower is on another path. '
          : looks[id] === 'later'
            ? `After ${tree[NODE_PARENT[id]].name}. `
            : '';
      const act =
        byFinger() && looks[id] === 'buy'
          ? 'Tap again to buy.'
          : byFinger() && looks[id] === 'poor'
            ? `${this.upgradeCost(t, id) - this.gold} more gold needed.`
            : lead.trim();
      note = `${node.name}: ${node.text}${act ? '\n' + act : ''}`;
      ink = UI.ink;
    } else if (this.fuseTags.some((f) => f.on)) note = 'A neighbour can fuse with this tower: press its violet tag.';
    else if (t.fused) {
      const d = typeof mergeDef === 'function' && mergeDef(t.key, t.fused.with);
      note = d && d.text ? `${d.name}: ${d.text}` : "Its hits also have the other tower's effect.";
    } else if (this.groundAt(t.c, t.r) && t.nodes.length) {
      const o = this.groundAt(t.c, t.r);
      note = `${o.def.name}: ${UIK.lower(this.groundText(o, t.key, t)).replace('\n', '. ')}`;
    } else if (t.nodes.length && this.matesOf(t).length) note = this.partnerText(this.matesOf(t)).join('\n');
    else if (!open.length) note = 'Fully upgraded.';
    else
      note = t.nodes.length
        ? byFinger()
          ? 'Tap an upgrade to see what it changes.'
          : 'Point at an upgrade to see what it changes.'
        : 'Buy the first upgrade, then choose one of three paths.';
    if (p.tight) {
      for (const o of [this.tpLine, this.tpFacts]) o.setVisible(!node);
      if (node) this.tpRank.setVisible(false);
      else note = '';
    }
    set(this.tpNote, note, ink);
    this.tpAim.setText('Aim: ' + (TARGET_LABEL[t.target || 'first'] || TARGET_LABEL.first));
    this.tpSell
      .setText(sure ? `Sure? +${this.saleValue(t)}` : `Sell  +${this.saleValue(t)}`)
      .setTone(sure ? 'primary' : 'normal');
    if (this.side3D)
      this.side3D.want = {
        key: t.key,
        nodes: fresh && (looks[id] === 'buy' || looks[id] === 'poor') ? t.nodes.concat(id) : t.nodes,
        preview: !!fresh,
        merge: t.merge || null,
        fused: t.fused || null,
        rank: t.rank || 0,
      };
    this.setFuseTags(t);
  },

  fillNode(q, node, look, t, hover) {
    const cost = this.upgradeCost(t, q.id),
      wide = q.id === 'R',
      key = [look, hover, cost, t.key].join();
    if (q.key === key) return;
    q.key = key;
    q.back.setTexture(this.nodeKey(q.w, q.h, q.id, look, hover && look !== 'shut'));
    const own = look === 'own',
      dim = look === 'shut' ? 0.42 : look === 'later' ? 0.7 : 1,
      ink = own ? '#3a1f06' : UI.ink;
    if (q.said !== node.name) {
      q.said = node.name;
      q.name.setFontSize(12).setText(node.name);
      const over = (Number(q.name.width) || 0) / (q.w - (wide ? 90 : 10));
      if (over > 1) q.name.setFontSize(Math.max(10, 12 / over));
    }
    q.name.setColor(ink).setAlpha(dim);
    if (q.desc)
      q.desc
        .setText(node.text)
        .setColor(own ? '#5a3712' : UI.sub)
        .setAlpha(dim);
    const mark = own ? 'check' : look === 'later' || look === 'shut' ? (look === 'shut' ? '' : 'lock') : 'coin',
      text = own ? 'Owned' : look === 'shut' ? 'Closed' : String(cost);
    q.cost
      .setText(text)
      .setColor(own ? '#5a3712' : look === 'poor' ? UI.bad : look === 'buy' ? UI.accent : UI.sub)
      .setAlpha(dim);
    const cw = Number(q.cost.width) || 20,
      iw = mark ? 16 : 0,
      cy = wide ? q.y + q.h / 2 : q.y + Math.round(q.h * 0.71);
    const x = wide ? q.x + q.w - 12 - cw - iw : q.x + q.w / 2 - (cw + iw) / 2;
    q.icon.setVisible(!!mark);
    if (mark)
      q.icon
        .setTexture(UIK.iconKey(this, UIK.ICONS[mark] ? mark : 'coin', 12, own ? '#5a3712' : UI.sub))
        .setPosition(x + 6, cy)
        .setAlpha(dim);
    q.cost.setPosition(Math.round((x + iw) * PX) / PX, cy);
    if (!wide) UIK.snap(q.name, q.x + q.w / 2, q.y + Math.round(q.h * 0.31));
    if (q.zone.input) q.zone.input.cursor = look === 'buy' ? 'pointer' : 'default';
  },

  // On a phone on its side the panel takes the whole height, so the row of tower cards steps aside instead of lying half under it.
  dockAside(on) {
    if (UPRIGHT || LH >= 600 || !this.towerButtons) return;
    this.panelGfx?.setVisible?.(!on);
    for (const k in this.towerButtons) this.towerButtons[k].box?.setVisible(!on);
  },

  // Finds the panel's place: beside the tower, off the keep, and off the road and other towers where it can.
  placeTowerPanel(jump) {
    const t = this.tp.tower,
      p = this.tp,
      a = { x: 0, y: 0, k: 1 };
    if (UPRIGHT) {
      p.view = this.viewKey();
      this.tpBox.setPosition((p.x = 6), (p.y = LH - p.H - 6));
      this.uiRect('tower', p.x, p.y, p.W, p.H);
      return;
    }
    if (!t || !this.uiPoint(proj(t.x, t.y).sx, proj(t.x, t.y).sy, a)) {
      this.tpBox.setPosition((p.x = LW - p.W - 12), (p.y = HUD_H + 8));
      return;
    }
    const k = a.k,
      dx = jump && !fitsRoad() ? this.roomBeside(a.x, k) : 0, // the view is about to move by this much
      near = { x: a.x + dx, y: a.y },
      body = (o, up = 78, r = 30) => {
        const s = proj(o.x, o.y);
        this.uiPoint(s.sx, s.sy, a);
        return { x: a.x + dx - r * k, y: a.y - up * k, w: 2 * r * k, h: (up + 18) * k };
      };
    const L = this.path.lanes || [this.path],
      hard = [Object.assign(body(t), { k: 50 })], // the keep gives way before the tower does
      soft = [];
    for (const lane of L) {
      const end = lane.points[lane.points.length - 1];
      hard.push(body(end, 104, 52));
      soft.push(Object.assign(body(lane.points[0], 110, 40), { k: 2 })); // the gate: where they come from
      for (const q of lane.points) soft.push(Object.assign(body(q, 20, 24), { k: 0.9 }));
    }
    for (const o of this.towers) if (o !== t) soft.push(Object.assign(body(o), { k: 0.35 }));
    p.hard = hard;
    if (LH < 600 && this.uiRects.dials) soft.push(Object.assign({}, this.uiRects.dials, { k: 60 }));
    for (const n of ['boons', 'boss', 'foe', 'hero'])
      if (this.uiRects[n])
        soft.push(
          Object.assign(
            { k: 60 },
            this.uiRects[n],
            n === 'boss' ? { h: this.uiRects[n].h && this.uiRects[n].h + 28 } : null,
          ),
        ); // under the boss bar there is room for his spell
    const top = HUD_H + 4,
      at = UIK.placeCard({
        w: p.W,
        h: p.H,
        area: { x: 10, y: Math.min(top, LH - p.H - 2), w: LW - 20, h: Math.max(p.H, this.dock.y - 8 - top) },
        hard,
        soft,
        near,
      });
    p.x = at.x;
    p.y = at.y;
    p.view = this.viewKey();
    this.uiRect('tower', p.x, p.y, p.W, p.H);
    if (jump || !this.tweens || this.reduced()) {
      if (this.tweens) this.tweens.killTweensOf(this.tpBox);
      this.tpBox.setScale(1).setAlpha(1).setPosition(p.x, p.y);
    } else this.tweens.add({ targets: this.tpBox, x: p.x, y: p.y, duration: 260, ease: 'Cubic.easeInOut' });
  },
  viewKey() {
    const v = this.cameras.main.worldView;
    return Math.round(v.x / 3) * 1e6 + Math.round(v.y / 3) * 1e3 + Math.round(v.width / 3);
  },

  // Each frame: the labels of possible fusions follow their towers, and a panel the view slid under looks for a new place.
  stepTowerPanel() {
    const p = this.tp;
    if (!p || !p.tower) return;
    const at = this.tagAt || (this.tagAt = { x: 0, y: 0 });
    this.stepFuseTags(p.tower);
    const view = this.viewKey();
    if (view === p.view || this.panState) return;
    if (view !== p.seenView) {
      p.seenView = view;
      p.calm = 0;
      return;
    } // still moving
    if ((p.calm = (p.calm || 0) + 1) < 8) return;
    p.view = view;
    const t = proj(p.tower.x, p.tower.y);
    this.uiPoint(t.sx, t.sy, at);
    this.placeTowerPanel(false);
  },

  // Every tag stands outside its neighbour, seen from the selected tower: the four neighbours lie in four corners, so the tags go
  // to four sides. Where something is in the way a tag takes the nearest free place. A line leads from it to its tower.
  stepFuseTags(t) {
    const on = this.fuseTags.filter((f) => f.on);
    if (!on.length) return;
    const a = this.tagAt,
      s0 = proj(t.x, t.y),
      placed = [];
    const taken = (x, y, f) => {
      const w = f.w / 2 + 3,
        h = f.h / 2 + 1;
      if (x - w < 6 || x + w > LW - 6 || y - h < HUD_H || y + h > (UPRIGHT ? this.tp.y : this.dock.y) - 2) return true;
      const hits = (q) => x + w > q.x && x - w < q.x + q.w && y + h > q.y && y - h < q.y + q.h;
      for (const n in this.uiRects) {
        if (n === 'foe' && !this.foeCard?.box.visible) continue; // the open panel hides that card
        if (!this.uiRects[n].off && hits(this.uiRects[n])) return true;
      }
      return placed.some(hits);
    };
    for (const f of on) {
      const s = proj(f.t.x, f.t.y),
        side = Math.sign(s.sx - s0.sx) || 1,
        low = s.sy > s0.sy;
      this.uiPoint(s.sx, s.sy - (low ? 14 : 34), a);
      f.mx = a.x;
      f.my = a.y;
      this.uiPoint(s.sx, s.sy - (low ? -6 : 62), a);
      const x0 = a.x + side * (f.w / 2 - 14),
        y0 = low ? a.y + f.h / 2 : Math.min(a.y, f.my - 34), // the dot stays in sight
        go = TAG_STEPS.find(([dx, dy]) => !taken(x0 + dx * side, y0 + dy, f)) || [0, 0],
        x = x0 + go[0] * side,
        y = y0 + go[1];
      placed.push({ x: x - f.w / 2, y: y - f.h / 2, w: f.w, h: f.h });
      const k = f.x === undefined || this.reduced() ? 1 : 0.3; // it glides to a new place
      f.x = k === 1 ? x : f.x + (x - f.x) * k;
      f.y = k === 1 ? y : f.y + (y - f.y) * k;
      f.box.setPosition(Math.round(f.x * PX) / PX, Math.round(f.y * PX) / PX);
      // From the edge of the tag to a dot on the tower.
      const mx = f.mx - f.box.x,
        my = f.my - f.box.y,
        ex = Phaser.Math.Clamp(mx, 16 - f.w / 2, f.w / 2 - 16),
        ey = Phaser.Math.Clamp(my, -12, 12),
        l = f.line.clear();
      for (const [w, c] of [
        [6, 0x1a0d26],
        [3, 0xb995ff],
      ])
        l.lineStyle(w, c, 1)
          .lineBetween(ex, ey, mx, my)
          .fillStyle(c, 1)
          .fillCircle(mx, my, w === 6 ? 7.5 : 5.5);
    }
  },

  // The violet tags of neighbours that can fuse with t: the result's name and its price. Two presses fuse.
  setFuseTags(t) {
    const list =
        t && !t.fused && this.mergeInfo ? this.towers.filter((o) => o !== t && this.canMerge(t, o)).slice(0, 4) : [],
      P = this.fuseTags;
    list.forEach((o, i) => {
      const info = this.mergeInfo(t, o),
        key = [info.name, info.cost, info.ok, o.c, o.r, t.c, t.r].join();
      let f = P[i];
      if (f && f.key === key && f.on) return;
      if (f) this.drop(f.box);
      const label = UIK.text(this, 0, 0, info.name, 13, { bold: true, origin: [0, 0.5] }),
        cost = UIK.text(this, 0, 0, String(info.cost), 12, {
          bold: true,
          color: info.ok ? UI.accent : UI.bad,
          origin: [0, 0.5],
        });
      const lw = Number(label.width) || 60,
        cw = Number(cost.width) || 18,
        w = Math.ceil((lw + cw + 62) / 4) * 4,
        box = this.late(this.add.container(0, 0).setDepth(696));
      label.setPosition(-w / 2 + 28, 0);
      cost.setPosition(-w / 2 + 28 + lw + 22, 0);
      const back = UIK.wood(
        this,
        -w / 2,
        -14,
        w,
        28,
        14,
        { rim: 0xa47bff, accent: 0x8b5cf0, ar: 60, ax: 20, ay: 14, rivets: false },
        0,
      );
      const z = fingerBox(-w / 2, -14, w, 28, [0, 20, 0, 20]),
        line = this.add.graphics();
      const zone = this.add.zone(z.x, z.y, z.w, z.h).setOrigin(0).setInteractive({ useHandCursor: true });
      box.add([
        line,
        back,
        UIK.icon(this, 'gem', -w / 2 + 16, 0, 16, 0),
        label,
        UIK.icon(this, 'coin', -w / 2 + 28 + lw + 13, 0, 13, 0),
        cost,
        zone,
      ]);
      f = P[i] = { box, w, h: z.h, line, key, t: o, on: true, sure: 0, label };
      zone.on('pointerover', () => {
        this.hover = null;
        this.showHint(
          `${info.name}\n${info.desc || ''}${info.reason ? `\n${info.reason}` : ''}`,
          box.x,
          box.y - 14,
          28,
        );
      });
      zone.on('pointerout', () => this.showHint(null));
      zone.on('pointerdown', () => {
        // the ground behind the tag does not hear it: see onPointerDown
        if (this.uiBusy()) return;
        if (!info.ok) {
          this.showMsg(info.reason, 1100, 'error');
          return;
        }
        if (f.sure < this.time.now) {
          f.sure = this.time.now + 2500;
          label.setText('Fuse?');
          if (o.nodes.length > 1) this.showMsg(this.fusionLoss(o), 1600);
          this.time.delayedCall(2500, () => {
            if (label.active) label.setText(info.name);
          });
          return;
        }
        this.showHint(null);
        this.mergeTowers(t, o);
        this.refreshPanel();
      });
      this.enter(box, 0, 180);
    });
    for (let i = list.length; i < P.length; i++)
      if (P[i].on) {
        this.showHint(null);
        this.drop(P[i].box);
        P[i].on = false;
        P[i].key = '';
      }
  },
});
