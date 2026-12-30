// The HUD of a run: the status bar, the wave and speed buttons, the build dock with its tower cards, the four ability
// dials, the hint line, and the frame's last step (flushUI) that writes only what changed.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// What the dock's hover card says about a tower. A tower the table does not know falls back to its own def.
const TOWER_CARD = {
  archer: {
    role: 'Sharpshooter',
    line: 'Quick arrows, one foe at a time.',
    good: 'Runners, menders and anything with wings',
    bad: 'Shields and armour stop part of each arrow',
  },
  cannon: {
    role: 'Splash',
    line: 'Heavy shells that burst over a crowd.',
    good: 'Packs and slow columns',
    bad: 'Cannot hit foes that fly',
  },
  frost: {
    role: 'Control',
    line: 'Slows foes, so your other towers get more shots.',
    good: 'Fast foes. Sets up reactions',
    bad: 'Little damage of its own',
  },
  fire: {
    role: 'Burning',
    line: 'Sets foes on fire. More fire towers, more burns.',
    good: 'Shields and armour',
    bad: 'Weaker in the rain',
  },
  lightning: {
    role: 'Chains',
    line: 'A bolt that jumps from foe to foe.',
    good: 'Packs, and shields',
    bad: 'Weak against a single foe',
  },
  thorn: {
    role: 'Poison and roots',
    line: 'Thorns that poison foes and sometimes hold them.',
    good: 'Big, slow foes and bosses',
    bad: 'Weak on packs. Cannot hit foes that fly',
  },
  beacon: {
    role: 'Support',
    line: 'A small lantern that makes the towers beside it better.',
    good: 'A cluster of strong towers. Shows hidden foes',
    bad: 'Hardly any damage. Cannot fuse',
  },
};
// The keeper's abilities, in dock order. The rules own what they do; the HUD needs a name, a key and a colour.
const ABILITY_UI = [
  {
    id: 'meteor',
    key: 'Q',
    name: 'Meteor',
    text: 'Heavy damage in a small area, and foes burn.',
    aim: 'Click where the meteor falls',
    color: 0xff8a3a,
    r: 1.6,
  },
  {
    id: 'nova',
    key: 'E',
    name: 'Frost Nova',
    text: 'Slows everyone in a wide circle.',
    aim: 'Click where the nova bursts',
    color: 0x8fdcff,
    r: 2.2,
  },
  {
    id: 'bloom',
    key: 'R',
    name: 'Verdant Snare',
    text: 'Holds every walking foe in the circle.',
    aim: 'Click where the briars rise',
    color: 0x8fd06a,
    r: 1.9,
  },
  {
    id: 'dawn',
    key: 'T',
    name: 'Dawnlight',
    text: 'All towers fire at once, then fire 50% faster for a few seconds.',
    aim: '',
    color: 0xffd97a,
    r: 0,
  },
];
const SPEEDS = [1, 2, 3];
const EARLY_CALL_MS = 5000; // how long the rules pay for calling the next wave early (combat.js startWave)

Object.assign(IsoGame.prototype, {
  // ---------- what this run has ----------
  dockTypes() {
    const own = globalThis.Run && Array.isArray(Run.towers) && Run.towers.length ? Run.towers : null,
      list = TOWER_ORDER.filter((t) => TOWERS[t] && (!own || own.includes(t)));
    return list.length ? list : TOWER_ORDER.slice();
  },
  abilityArmFn(id) {
    return this['arm' + id[0].toUpperCase() + id.slice(1)];
  },
  abilityIds() {
    const own = globalThis.Run && Array.isArray(Run.abilities) && Run.abilities.length ? Run.abilities : null;
    return ABILITY_UI.filter((a) => (this.armAbility || this.abilityArmFn(a.id)) && (!own || own.includes(a.id))).map(
      (a) => a.id,
    );
  },
  // { cd, armed } of an ability: from the rules' own reader when there is one, else from its fields (meteorCd, meteorArmed).
  abilityState(id) {
    const s = this.abilitySeen || (this.abilitySeen = { cd: 0, armed: false });
    s.cd = this[id + 'Cd'] || 0;
    s.armed = !!this[id + 'Armed'];
    return s;
  },
  pressAbility(id) {
    if (this.uiBusy() || !this.abilityIds().includes(id)) return;
    this.disarmBuild();
    const fn = this.abilityArmFn(id);
    if (fn) fn.call(this);
    else this.armAbility(id);
    this.flushUI();
  },
  // The ability waiting for a click on the map, or ''.
  aimingAt() {
    for (const a of ABILITY_UI) if (this[a.id + 'Armed']) return a.id;
    return this.wallArmed ? 'wall' : ''; // road_ui.js
  },
  cancelAim() {
    const id = this.aimingAt();
    if (!id) return false;
    if (id === 'wall') {
      this.wallPick(false);
      return true;
    }
    this[id + 'Armed'] = false;
    this.events.emit('td:ability', { kind: id, phase: 'cancel' });
    return true;
  },

  // Where the docked parts sit: tower cards and ability dials are one group in the middle. In narrow windows a card stacks
  // its picture, name and price.
  dockLayout() {
    const types = this.dockTypes(),
      dials = this.abilityIds(),
      n = types.length;
    if (UPRIGHT) {
      // Two rows: the wave button and the dials, and under them the towers across the whole width. y is the top of both.
      const tray = dials.length ? dials.length * 58 + 10 : 0,
        card = Math.min(92, Math.floor((LW - 16 - 12 - (n - 1) * 4) / n)),
        w = card * n + (n - 1) * 4 + 12;
      return {
        types,
        dials,
        x: Math.round((LW - w) / 2),
        y: LH - 154,
        w,
        h: 62,
        cardY: LH - 86,
        cardH: 80,
        card,
        gap: 4,
        stack: true,
        pitch: 58,
        trayX: LW - 8 - tray,
        trayW: tray,
      };
    }
    const narrow = LW < 1010,
      pitch = narrow ? Math.max(53, Math.min(58, Math.ceil(fingerPx()))) : 58,
      side = narrow ? 8 : 12,
      gap = 4;
    const tray = dials.length ? dials.length * pitch + 10 : 0,
      room = LW - side * 2 - (tray ? tray + 8 : 0) - 12 - (n - 1) * gap,
      card = Math.min(124, Math.floor(room / n));
    const stack = card < 100,
      h = stack ? 74 : 60,
      w = card * n + (n - 1) * gap + 12,
      x = Math.round((LW - w - (tray ? tray + 8 : 0)) / 2);
    return {
      types,
      dials,
      x,
      y: LH - h - 6,
      cardY: LH - h - 6,
      cardH: h,
      w,
      h,
      card,
      gap,
      stack,
      pitch,
      trayX: x + w + 8,
      trayW: tray,
    };
  },

  // The middle of the part of the screen that the upgrade panel leaves free, for banners.
  freeCx() {
    const q = this.uiRects && this.uiRects.tower;
    if (!q || UPRIGHT) return LW / 2;
    const left = q.x,
      right = LW - q.x - q.w;
    return Math.round(
      Phaser.Math.Clamp(
        left > right ? left / 2 : q.x + q.w + right / 2,
        Math.min(LW / 2, 250),
        Math.max(LW / 2, LW - 250),
      ),
    );
  },

  // Builds every HUD part and remembers what belongs to it, so a new window size can build it again.
  buildInterface() {
    UIK.fresh(this);
    this.uiRects = {};
    this.lateUI = [];
    this.settingsBtn = null;
    this.boonOpen = null;
    this.deal = []; // work for the next frames, one piece each
    this.prep = []; // pictures painted ahead of time, see flushUI
    this.numFont = undefined;
    this.numbers = null;
    const kb = this.input.keyboard,
      on = kb.on,
      had = new Set(this.children && this.children.list),
      keys = (this.hudKeys = []);
    kb.on = function (ev, fn, ctx) {
      keys.push([ev, fn, ctx]);
      return on.call(kb, ev, fn, ctx);
    };
    try {
      this.buildHud();
      this.buildPanel();
      this.buildTowerPanel();
      this.buildWaveUI?.();
      this.buildBoonRow?.();
      this.buildHeroPanel?.();
      this.buildRoadPanel?.();
      this.buildOverlay();
      this.buildHelp();
      this.buildSettings();
      this.buildSpeedControls();
      this.bindTileCursor();
    } finally {
      kb.on = on;
    }
    this.hudObjs = this.children && this.children.list ? this.children.list.filter((o) => !had.has(o)) : [];
    if (this.live) this.prep.push(...this.boonPictures(), ...this.bossPictures());
  },

  // The window changed size (boot.js): same run, new layout. px was the old screen scale.
  relayout(px, turned) {
    const cam = this.cameras.main,
      mid = cam.midPoint,
      cx = mid.x,
      cy = mid.y,
      W = LW * PX,
      H = LH * PX,
      offer = this.boonOpen && this.boonOpen.boons;
    if (this.helpOpen) this.toggleHelp();
    if (this.settingsOpen) this.toggleSettings(false);
    this.showHint(null);
    this.tipLine = null;
    while (this.toasts.length) this.dismissToast(this.toasts[0]);
    if (this.live) this.hideBanner(true);
    for (const [ev, fn, ctx] of this.hudKeys) this.input.keyboard.off(ev, fn, ctx);
    for (const o of [...this.hudObjs, ...(this.lateUI || []), this.word3D, this.foe3D, this.waveBar])
      if (o && o.active) {
        this.tweens.killTweensOf(o);
        o.destroy();
      }
    this.word3D = this.foe3D = this.waveBar = null;
    this.barKey = '';
    this.camGoal = this.camGlide = this.camTrip = null;
    this.tileLabel = null;
    cam.setSize(W, H).setZoom((cam.zoom * PX) / px);
    this.setCamLimits();
    cam.centerOn(cx, cy);
    if (this.uiCam) this.uiCam.setSize(W, H).setZoom(PX);
    this.buildInterface();
    this.panelKey = '';
    this.refreshHud();
    this.refreshPanel();
    this.camBack = null;
    if (turned) this.resetView(); // the phone was turned: the other layout has its own view
    if (this.over && this.endArgs) this.showEndScreen(this.endArgs, true);
    if (offer && this.openBoons) this.openBoons(offer, true);
    this.events.emit('td:resize', { width: LW, height: LH, scale: PX });
  },

  // ---------- top bar ----------
  buildHud() {
    const s = hudSlots(this.abilityIds().length),
      dx = UPRIGHT ? -6 : 0; // the board stands closer to the edge there
    this.live = !this.rehearsal && W3.on && typeof UI3 !== 'undefined' && UI3.begin(this, 'game');
    this.hudSeen = {}; // a new run writes every counter again
    // Status (left): gold, lives and wave on one board. The flying coins land near x 64 (coinTarget in fx.js).
    UIK.wood(this, 12 + dx, 7, 250, 42, 14, { rivets: false }, 650);
    this.uiRect('status', 12 + dx, 7, 250, 42);
    const stat = (icon, x, color) => {
      this.hudIcons[icon] = UIK.icon(this, icon, x, 28, 22, 660);
      return UIK.text(this, x + 17, 28, '', 19, { bold: true, color, origin: [0, 0.5], depth: 660 });
    };
    this.hudIcons = {};
    this.hudVals = {
      gold: stat('coin', 33 + dx, UI.accent),
      lives: stat('heart', 131 + dx, UI.ink),
      wave: stat('flag', 195 + dx, UI.ink),
    };
    this.hud3D = {
      coin: this.live3D('coin', 33 + dx, 28, [this.hudIcons.coin]),
      heart: this.live3D('heart', 131 + dx, 28, [this.hudIcons.heart]),
      flag: this.live3D('flag', 195 + dx, 28, [this.hudIcons.flag]),
    };
    for (const x of [113, 177]) this.add.rectangle(x + dx, 28, 1, 20, 0xe8c078, 0.3).setDepth(655);
    this.helpBtn = this.makeButton(s.help.x, s.y || 8, '', () => this.toggleHelp(), 660, {
      w: s.help.w,
      h: s.h,
      room: s.room,
      icon: 'help',
      hint: 'Help  [H]',
    });
    // Actions (right): start wave is primary; speed, auto-start, pause and settings follow.
    this.btnWave = this.makeButton(
      s.start.x,
      s.start.y || 8,
      'Start wave',
      () => {
        if (!this.uiBusy()) this.askWave();
      },
      660,
      { w: s.start.w, h: s.start.h, tone: 'primary', key: noKeys() ? '' : 'Space', room: [4, 8, 4, UPRIGHT ? 0 : 10] },
    );
    if (UPRIGHT) {
      this.uiRect('actions', s.help.x, 0, LW - s.help.x, HUD_H - 6);
      this.uiRect('start', s.start.x, s.start.y, s.start.w, s.start.h);
    } else {
      this.uiRect('help', s.help.x, 8, s.help.w, 40);
      this.uiRect('actions', s.start.x, 8, LW - s.start.x, 40);
    }
    this.hint = null;
  },

  // ---------- dock ----------
  buildPanel() {
    const D = (this.dock = this.dockLayout());
    this.panelGfx = UIK.wood(this, D.x, D.cardY, D.w, D.cardH, 16, { rivets: false }, 690);
    this.uiRect('dock', D.x, D.cardY, D.w, D.cardH);
    if (D.trayW) {
      UIK.wood(this, D.trayX, D.y, D.trayW, D.h, 16, { rivets: false }, 690);
      this.uiRect('dials', D.trayX, D.y, D.trayW, D.h);
    }
    this.towerButtons = {};
    this.towerCards = {};
    this.pictured = 0;
    D.types.forEach((type, i) => {
      this.towerButtons[type] = this.makeTowerCard(
        type,
        D.x + 6 + i * (D.card + D.gap),
        D.cardY + 5,
        D.card,
        D.cardH - 10,
        D.stack,
      );
    });
    // Hint line above the dock: what to do now (bright) and more about it (dimmer). It hides when it has nothing to say.
    this.panelBack = this.add
      .image(0, 0, '')
      .setOrigin(0)
      .setScale(1 / PX)
      .setDepth(688)
      .setVisible(false);
    this.panelText = UIK.text(this, 0, 0, '', 14, { bold: true, origin: [0.5, 0], depth: 689 });
    this.panelSub = UIK.text(this, 0, 0, '', 12, { color: UI.sub, origin: [0.5, 0], depth: 689, align: 'center' });
    this.panelKey = '';
  },

  // A build card: the tower itself, its name, its price and its hot key. Lives in a Container, so a lift moves one object.
  makeTowerCard(type, x, y, w, h, stack) {
    const def = TOWERS[type],
      box = this.add.container(0, 0).setDepth(694),
      num = TOWER_ORDER.indexOf(type) + 1;
    const tight = w < 112,
      px = stack ? x + w / 2 : x + (tight ? 20 : 23),
      tx = x + (tight ? 39 : 45); // picture centre and text edge
    const skin = (state, sel) => UIK.button(this, w, h, 'normal', state, sel, '');
    const back = this.add.image(x + w / 2, y + h / 2, skin('rest', false)).setScale(1 / PX);
    const light = UIK.glow(this, px, y + (stack ? 20 : 27), 60, 56, def.color).setAlpha(0.3);
    const art = this.towerMini(type, px, y + (stack ? 34 : h - 9), stack ? 0.5 : 0.62);
    const name = UIK.text(this, stack ? px : tx, stack ? y + (UPRIGHT ? 45 : 40) : y + 16, def.name, stack ? 11 : 12, {
      bold: true,
      origin: stack ? 0.5 : [0, 0.5],
    });
    const cy = stack ? y + (UPRIGHT ? 59 : 54) : y + 34,
      cost = UIK.text(this, 0, cy, String(def.cost), 13, { bold: true, color: UI.accent, origin: [0, 0.5] });
    if (UPRIGHT) this.fitText?.(name, w - 3);
    const cw = Number(cost.width) || 20,
      cx0 = stack ? px - (cw + 16) / 2 : tx;
    const coin = UIK.icon(this, 'coin', cx0 + 6, cy, 12, 0);
    cost.setX(cx0 + 15);
    const cap = UIK.key(this, stack ? x + 11 : x + w - 12, stack ? y + 11 : y + 36, String(num), 0);
    if (noKeys()) for (const o of [cap.img, cap.text]) o.setVisible(false); // no keyboard there
    // For a finger the card reaches down to the edge of the screen.
    const z = fingerBox(x, y, w, h, [2, 5, 2, LH - y - h]),
      zone = this.add.zone(z.x, z.y, z.w, z.h).setOrigin(0).setInteractive({ useHandCursor: true });
    box.add([back, light, art, name, coin, cost, cap.img, cap.text, zone]);
    if (stack) for (const o of [cap.img, cap.text]) o.setScale(o.scaleX * 0.88);
    // Unlocked and never built: it says so until the first one stands.
    if (globalThis.Profile && Run.mode === 'campaign' && num > 4 && !Profile.seen.towers[type]) {
      const tag = [
        this.add.rectangle(x + w - 17, y + 1, 34, 15, 0xb6e07a).setStrokeStyle(1.5, 0x4a6a22),
        UIK.text(this, x + w - 17, y + 1, 'NEW', 10, { bold: true, color: '#2f4a12', origin: [0.5, 0.5] }),
      ];
      box.add(tag);
      this.listen('td:build', ({ t }) => {
        if (t.key === type) for (const o of tag) o.setVisible(false);
      });
    }
    const st = { selected: false, afford: true, hover: false, press: false, key: '', lift: 0 };
    const cell = this.live3D('card_' + type, px, stack ? y + 12 : y + h - 38, [art, light], box, 0, 3);
    if (cell) cell.img.setScale(cell.img.scaleX * (stack ? 0.74 : tight ? 0.86 : 0.93));
    // Towers that sail along in a voyage: how many are left to place for nothing.
    const free = () => {
      const n = Voyage.spare(type);
      if (n === (st.free || 0)) return;
      st.free = n;
      coin.setVisible(!n);
      cost
        .setText(n ? `${n} free` : String(def.cost))
        .setX(n ? (stack ? px - (Number(cost.width) || 34) / 2 : tx) : cx0 + 15);
      st.key = '';
      draw();
    };
    const draw = () => {
      const state = st.press ? 'press' : st.hover || st.selected ? 'hover' : 'rest',
        key = state + st.selected + st.afford;
      if (key !== st.key) {
        st.key = key;
        back.setTexture(skin(state, st.selected));
        const a = st.afford ? 1 : 0.5;
        art.setAlpha(a);
        if (cell) {
          cell.alpha = a;
          if (cell.ready) cell.img.setAlpha(a);
        }
        name.setAlpha(st.afford ? 1 : 0.65);
        coin.setAlpha(a);
        light.setAlpha(st.selected ? 0.6 : st.afford ? 0.3 : 0.08);
        cost.setColor(st.free ? '#b6e07a' : st.afford ? UI.accent : UI.bad);
      }
      if (cell) {
        cell.hover = st.hover;
        cell.selected = st.selected;
      }
      const lift = st.press ? 0 : st.selected ? -5 : st.hover ? -2 : 0;
      if (lift !== st.lift) {
        st.lift = lift;
        if (this.tweens && !st.arriving)
          this.tweens.add({ targets: box, y: lift, duration: 110, ease: 'Cubic.easeOut' });
      }
    };
    zone.on('pointerover', () => {
      st.hover = true;
      draw();
      this.showTowerCard(type, x + w / 2);
    });
    zone.on('pointermove', (p, lx, ly) => {
      if (cell) {
        cell.px = (lx / w) * 2 - 1;
        cell.py = (ly / h) * 2 - 1;
      }
    });
    zone.on('pointerout', () => {
      st.hover = st.press = false;
      draw();
      this.showTowerCard(null);
    });
    zone.on('pointerdown', () => {
      if (this.uiBusy()) return;
      st.press = true;
      draw();
      this.selectTower(type);
    });
    zone.on('pointerup', () => {
      st.press = false;
      draw();
    });
    return {
      box,
      zone,
      st,
      setSelected(on) {
        if (st.selected !== on) {
          st.selected = on;
          draw();
        }
        return this;
      },
      setPicture(shot) {
        // the 3D model, fitted to the card and standing a little proud of its top edge
        const k = Math.min((tight ? 37 : 42) / shot.w, (stack ? 38 : 52) / shot.h);
        art
          .setTexture(shot.key)
          .setOrigin(0.5, 1)
          .setPosition(px, stack ? y + 34 : y + h - 4)
          .setScale(k / (2 * PX));
      },
      setAffordable(on) {
        free();
        if (st.afford !== on) {
          st.afford = on;
          draw();
        }
        return this;
      },
    };
  },

  // The card above the dock: the tower large and alive, what it is for, and what it cannot do. Made once per tower.
  showTowerCard(type, cx) {
    if (this.newcomer?.() && !this.towers.length) type = null; // Lumen is teaching how to build; the numbers come with the second tower
    const C = this.towerCards,
      was = this.cardOf;
    this.cardOf = type || '';
    if (was && was !== type && C[was]) C[was].box.setVisible(false);
    const live = this.live && !UI3.dead ? UI3.cells.show : null;
    if (!type) {
      if (live) live.on = false;
      if (this.showImg && this.showImg.active) this.showImg.setVisible(false);
      return;
    }
    const def = TOWERS[type],
      w = 318,
      D = this.dock;
    let c = C[type];
    if (!c) {
      const info = TOWER_CARD[type] || { role: def.role || 'Tower', line: def.text || '', good: '', bad: '' },
        P = UIK.PAPER,
        tx = 112,
        b = def.base;
      const box = this.late(this.add.container(0, 0).setDepth(742)),
        put = (o) => {
          box.add(o);
          return o;
        },
        txt = (x, y, s, size, o) => put(UIK.text(this, x, y, s, size, o));
      const line = txt(tx, 44, def.line || info.line, 12, { color: P.ink, wrap: w - tx - 14, leading: 1 }),
        h0 = 50 + (Number(line.height) || 28);
      const shots = 1000 / b.cooldown,
        rows = [
          ['Damage', b.damage, 34, (v) => String(Math.round(v))],
          ['Range', b.range, 3.6, (v) => v.toFixed(1)],
          ['Shots/s', shots, 1.8, (v) => v.toFixed(1)],
        ].filter((r) => r[1] > 0 && (b.damage > 0 || r[0] === 'Range'));
      const bars = put(this.add.graphics());
      rows.forEach(([label, v, top, f], i) => {
        const y = h0 + 6 + i * 16;
        txt(tx, y, label, 12, { color: P.sub, origin: [0, 0.5] });
        txt(tx + 56, y, f(v), 12, { bold: true, color: P.ink, origin: [0, 0.5] });
        for (let k = 0; k < 8; k++)
          bars
            .fillStyle(
              k < Math.max(1, Math.round((v / top) * 8)) ? 0xc27c22 : 0x8a6236,
              k < Math.max(1, Math.round((v / top) * 8)) ? 1 : 0.22,
            )
            .fillRoundedRect(tx + 92 + k * 12, y - 4, 9, 8, 2);
      });
      let y = Math.max(118, h0 + 6 + rows.length * 16 + 2);
      for (const [icon, str, col] of [
        ['check', def.good || info.good, P.good],
        ['ban', def.bad || info.bad, P.bad],
      ]) {
        if (!str) continue;
        put(UIK.icon(this, icon, 24, y + 8, 14, 0, col));
        const t = txt(36, y, str, 12, { color: P.ink, wrap: w - 50 });
        y += (Number(t.height) || 15) + 4;
      }
      const h = Math.ceil(y + 8);
      box.addAt(UIK.paper(this, 0, 0, w, h, 14), 0);
      box.addAt(
        this.add
          .image(
            58,
            62,
            UIK.bake(this, 'uiwell' + type, 96, 100, (x) => {
              UIK.rr(x, 2, 2, 92, 96, 10);
              x.fillStyle = UIK.rad(x, 48, 54, 62, [
                [0, UIK.rgba(shade(def.color, -0.35))],
                [1, '#2a1a10'],
              ]);
              x.fill();
              x.lineWidth = 1.5;
              x.strokeStyle = '#a8762f';
              x.stroke();
            }),
          )
          .setScale(1 / PX),
        1,
      );
      txt(tx, 9, def.name, 18, { bold: true, color: P.ink });
      txt(tx, 29, def.role || info.role, 12, { bold: true, color: P.accent });
      const money = txt(w - 14, 12, '', 15, { bold: true, color: P.accent, origin: [1, 0] }),
        coin = put(UIK.icon(this, 'coin', w - 50, 21, 16, 0)),
        cap = UIK.key(this, 25, 27, String(TOWER_ORDER.indexOf(type) + 1), 0);
      box.add([cap.img, cap.text]);
      if (noKeys()) for (const o of [cap.img, cap.text]) o.setVisible(false);
      const art = this.towerMini(type, 58, 104, 0.95);
      box.add(art);
      c = C[type] = { box, w, h, art, money, coin, short: null };
    }
    const lack = Math.max(0, def.cost - this.gold);
    if (c.short !== lack) {
      c.short = lack;
      c.money
        .setText(lack ? `${def.cost}  (${lack} short)` : String(def.cost))
        .setColor(lack ? UIK.PAPER.bad : UIK.PAPER.accent);
      c.coin.setX(c.w - 24 - (Number(c.money.width) || 24));
    }
    const x = Math.round(Phaser.Math.Clamp(cx - c.w / 2, 10, LW - 10 - c.w)),
      y = D.y - c.h - 12;
    c.box.setVisible(true);
    c.box.homeY = y;
    c.box.setPosition(x, y);
    if (!was) this.enter(c.box, 8, 140);
    else if (this.tweens) {
      this.tweens.killTweensOf(c.box);
      c.box.setAlpha(1);
    }
    if (live) {
      if (!this.showImg || !this.showImg.active) {
        this.showImg = this.late(UI3.image(this, 'show', 0, 0).setDepth(743));
      }
      live.on = true;
      live.want = { key: type, nodes: [], preview: false, merge: null };
      this.showImg
        .setPosition(x + 58, y + 56)
        .setScale(0.62 / UI3.res)
        .setVisible(true)
        .setAlpha(live.ready ? 1 : 0);
      c.art.setVisible(false);
      live.manual = false;
    } else if (this.showImg && this.showImg.active) this.showImg.setVisible(false);
  },

  // A small picture of a tower, painted once into a texture. (x, y) is the middle of its base.
  towerMini(type, x, y, scale) {
    const k = 'uim_' + type + scale,
      W = 100,
      H = 130,
      S = 2 * PX * scale;
    if (!this.textures.exists(k)) {
      try {
        const g = this.make.graphics({ add: false }),
          def = TOWERS[type],
          eff = computeStats(def, []);
        TowerArt.draw(
          g,
          0,
          0,
          {
            key: type,
            def,
            nodes: [],
            eff,
            stats: eff,
            c: 1,
            r: 1,
            x: 1.5,
            y: 1.5,
            aim: 0.5,
            recoil: 0,
            cool: 0,
            born: -1e6,
            merge: null,
          },
          1.2,
          null,
          false,
        );
        g.setScale(S);
        const rt = this.make.renderTexture({ width: Math.ceil(W * S), height: Math.ceil(H * S) }, false);
        rt.draw(g, (W / 2) * S, (H - 24) * S);
        rt.saveTexture(k);
        g.destroy();
      } catch (e) {
        UIK.bake(
          this,
          k,
          W,
          H,
          (c) => {
            c.translate(W / 2, H - 50);
            c.scale(3, 3);
            UIK.ICONS.tower(c, UIK.rgba(TOWERS[type].color));
          },
          S,
        );
      } // no flat drawing for this tower
    }
    return this.add
      .image(x, y, k)
      .setOrigin(0.5, (H - 24) / H)
      .setScale(1 / (2 * PX));
  },

  // Swaps the drawn card pictures for renders of the real 3D towers once three.js is up: one a frame.
  stepPictures() {
    const types = this.dock.types;
    if (this.live && !UI3.dead) return; // the cards show live models
    if (this.pictured === types.length || typeof W3 === 'undefined' || !W3.on || !W3.ready || !W3.shown) return;
    const type = types[this.pictured],
      shot = UIK.tower3D(this, type, []);
    if (shot) this.towerButtons[type].setPicture(shot);
    this.pictured++;
  },

  // ---------- small labels ----------
  // Line in the hint chip, shown while a disabled control is hovered.
  setTip(text) {
    this.tipLine = text || null;
    this.refreshPanel();
  },

  // Small paper label next to a hovered control: under it in the top bar, above it at the bottom. left aligns it to x.
  // A text of several lines has its first line as a title.
  showHint(text, x, y, h, left) {
    if (this.hint) {
      this.hint.destroy();
      this.hint = null;
    }
    if (!text) return;
    if (noKeys()) text = text.replace(/ +\[\w+\]/, ''); // no keys to name
    const cut = text.indexOf('\n'),
      P = UIK.PAPER,
      head = cut < 0 ? text : text.slice(0, cut),
      t = UIK.text(this, 0, 0, head, 13, { bold: true, color: P.ink });
    const b = cut < 0 ? null : UIK.text(this, 0, 0, text.slice(cut + 1), 12, { leading: 2, wrap: 260, color: P.sub });
    const tw = Math.max(Number(t.width) || 0, b ? Number(b.width) || 0 : 0),
      th = Number(t.height) || 16;
    const w = Math.ceil((tw + 24) / 8) * 8,
      hh = Math.ceil(th + (b ? (Number(b.height) || 15) + 2 : 0) + 14);
    const bx = Phaser.Math.Clamp(Math.round(left ? x : x - w / 2), 10, Math.max(10, LW - 10 - w)),
      by = Math.round(y < LH / 2 ? y + h + 8 : y - hh - 8);
    t.setPosition(bx + 12, by + 7);
    if (b) b.setPosition(bx + 12, by + 8 + th);
    this.hint = this.add
      .container(0, 0)
      .setDepth(745)
      .add([UIK.paper(this, bx, by, w, hh, 9, { frame: false }), t, ...(b ? [b] : [])]);
    this.enter(this.hint, y < LH / 2 ? -4 : 4, 120);
  },

  // ---------- speed, pause, abilities ----------
  buildSpeedControls() {
    const s = hudSlots(this.dock.dials.length),
      D = this.dock,
      y = s.y || 8,
      kb = this.input.keyboard;
    this.speedBtn = this.makeButton(s.speed.x, s.speed.y || y, 'x1', () => this.toggleSpeed(), 660, {
      w: s.speed.w,
      h: s.h,
      room: s.room,
      size: 17,
      hint: 'Game speed: x1, x2, x3  [V]',
    });
    this.autoBtn = this.makeButton(s.auto.x, s.auto.y || y, '', () => this.toggleAuto(), 660, {
      w: s.auto.w,
      h: s.h,
      room: s.room,
      icon: 'auto',
      iconSize: 21,
      hint: 'Start waves automatically  [A]',
    });
    this.pauseBtn = this.makeButton(s.pause.x, y, '', () => this.togglePause(), 660, {
      w: s.pause.w,
      h: s.h,
      room: s.room,
      icon: 'pause',
      hint: 'Pause  [P]',
    });
    if (!this.settingsBtn)
      this.settingsBtn = this.makeButton(s.settings.x, y, '', () => this.toggleSettings(!this.settingsOpen), 660, {
        w: s.settings.w,
        h: s.h,
        room: s.room,
        icon: 'gear',
        hint: 'Settings  [S]',
      });
    kb.on('keydown-V', () => this.toggleSpeed());
    kb.on('keydown-P', () => this.togglePause());
    for (const f of ['meteorCd', 'novaCd', 'bloomCd', 'dawnCd']) if (this[f] === undefined) this[f] = 0;
    for (const f of ['meteorArmed', 'novaArmed']) if (this[f] === undefined) this[f] = false;
    this.dials = {};
    D.dials.forEach((id, i) => {
      const a = ABILITY_UI.find((q) => q.id === id);
      this.dials[id] = this.makeDial(D.trayX + 5 + D.pitch * (i + 0.5), D.y + D.h / 2 - (UPRIGHT ? 0 : 3), a, () =>
        this.pressAbility(id),
      );
      kb.on('keydown-' + a.key, (ev) => {
        if (!(ev && (ev.ctrlKey || ev.metaKey)) && !this.over) this.pressAbility(id);
      });
    });
    this.meteorHud = this.dials.meteor;
    this.novaHud = this.dials.nova;
  },

  // A round ability button. set(cd, armed, call) shows the cooldown as a closing pie and the seconds left. call: it would break
  // the spell a boss is winding up, so it asks to be pressed.
  makeDial(x, y, a, cb) {
    const { id: icon, color, key } = a,
      R = 25,
      box = this.add.container(x, y).setDepth(692);
    const back = this.add
      .image(
        0,
        0,
        UIK.bake(this, 'uid_' + icon, 90, 90, (c) => {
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
          disc(R);
          c.fill();
          c.restore();
          c.fillStyle = UIK.lin(c, -R, R, [
            [0, '#8b713f'],
            [1, '#4a3a1e'],
          ]);
          disc(R);
          c.fill();
          c.fillStyle = UIK.rad(c, 0, -5, R + 4, [
            [0, UIK.rgba(shade(color, -0.45))],
            [1, UIK.rgba(shade(color, -0.82))],
          ]);
          disc(R - 2.5);
          c.fill();
          c.strokeStyle = 'rgba(255,240,205,0.3)';
          c.lineWidth = 1;
          c.beginPath();
          c.arc(0, 0, R - 0.5, Math.PI * 1.1, Math.PI * 1.9);
          c.stroke();
        }),
      )
      .setScale(1 / PX);
    const ring = this.add
      .image(
        0,
        0,
        UIK.bake(this, 'uir', 90, 90, (c) => {
          c.translate(45, 45);
          c.shadowColor = 'rgba(255,200,70,0.95)';
          c.shadowBlur = 10 * PX;
          c.strokeStyle = '#ffd34d';
          c.lineWidth = 2.4;
          c.beginPath();
          c.arc(0, 0, R - 0.5, 0, 7);
          c.stroke();
        }),
      )
      .setScale(1 / PX);
    const pic = UIK.icon(this, icon, 0, -1, 32, 0),
      pie = this.add.graphics();
    const sec = UIK.text(this, 0, 0, '', 17, { bold: true, origin: 0.5 }).setShadow(0, 1, '#1a0f06', 4 * PX);
    const cap = UIK.key(this, 0, 23, key, 0);
    if (noKeys()) for (const o of [cap.img, cap.text]) o.setVisible(false);
    const F = Math.max(54, fingerPx()),
      zone = this.add.zone(0, 0, Math.min(F, this.dock.pitch), F).setInteractive({ useHandCursor: true });
    box.add([back, pic, pie, ring, sec, cap.img, cap.text, zone]);
    const cell = icon === 'fan' || icon === 'wall' ? null : this.live3D(icon, 0, 0, [pic, ring, pie], box, 0, 1); // these have no live model
    const st = { step: -1, s: '', max: 1, last: 0, armed: null };
    const size = (k, ms) => {
      if (this.tweens) this.tweens.add({ targets: box, scale: k, duration: ms, ease: 'Cubic.easeOut' });
    };
    zone.on('pointerover', () => {
      if (cell) cell.hover = true;
      size(1.06, 110);
      this.showHint(
        `${a.name}  [${key}]\n${a.text}\n${a.facts ? a.facts() : this.abilityFacts(a.id)}`,
        x,
        a.id === 'fan' || a.id === 'wall' ? y - 27 : this.dock.y - 2,
        60,
      );
    });
    zone.on('pointerout', () => {
      if (cell) cell.hover = false;
      size(1, 110);
      this.showHint(null);
    });
    zone.on('pointerdown', () => {
      size(0.95, 60);
      cb();
    });
    zone.on('pointerup', () => size(1.06, 90));
    return {
      box,
      set: (cd, armed, call) => {
        if (cd > st.last + 500) st.max = cd; // a new cooldown started
        const ready = cd <= 0,
          step = Math.ceil((cd / st.max) * 120),
          s = ready ? '' : String(Math.ceil(cd / 1000));
        if (cell) {
          cell.fill = ready ? 1 : 1 - cd / st.max;
          cell.armed = armed || (call && ready);
        }
        if (step !== st.step) {
          if (ready && st.step > 0 && !this.reduced()) {
            box.setScale(1.16);
            size(1, 260);
          }
          st.step = step;
          pie.clear();
          if (!ready && pie.visible) {
            // Triangles, because Phaser works out the shape of a slice again in every frame.
            pie.fillStyle(0x0c0704, 0.68);
            const n = Math.max(1, Math.ceil((step / 120) * 36)),
              from = (1.5 - step / 60) * Math.PI,
              at = (i) => from + ((1.5 * Math.PI - from) * i) / n,
              r = R - 2.5;
            for (let i = 0; i < n; i++)
              pie.fillTriangle(
                0,
                0,
                Math.cos(at(i)) * r,
                Math.sin(at(i)) * r,
                Math.cos(at(i + 1)) * r,
                Math.sin(at(i + 1)) * r,
              );
          }
          pic.setAlpha(ready ? 1 : 0.55);
        }
        if (s !== st.s) {
          st.s = s;
          sec.setText(s);
          UIK.snap(sec, 0, 0);
        }
        const look = armed ? 2 : ready ? (call ? 3 : 1) : 0;
        if (look !== st.armed) {
          if (st.armed === 3) {
            if (this.tweens) this.tweens.killTweensOf(box);
            size(1, 120);
          }
          st.armed = look;
          if (this.tweens) this.tweens.killTweensOf(ring);
          ring.setScale(1 / PX).setAlpha([0, 0.55, 1, 1][look]);
          if (look === 3 && this.tweens && !this.reduced())
            this.tweens.add({
              targets: box,
              scale: 1.16,
              duration: 260,
              yoyo: true,
              repeat: -1,
              ease: 'Sine.easeInOut',
            });
          if (look === 2 && this.tweens)
            this.tweens.add({
              targets: ring,
              scale: 1.12 / PX,
              duration: 420,
              yoyo: true,
              repeat: -1,
              ease: 'Sine.easeInOut',
            });
        }
        st.last = cd;
      },
    };
  },

  // x1, x2, x3 and round again.
  toggleSpeed() {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
    this.events.emit('td:speed', { speed: this.speed });
    this.refreshHud();
  },
  toggleAuto() {
    autoWave = !autoWave;
    saveSettings();
    // Switched on between two waves: the countdown starts now. Switched off: it stops, or goes back to the Restless twist's own.
    if (!autoWave)
      this.autoStartAt =
        this.foeMods.restless && !this.waveActive && !this.ending && !this.over && this.lastClearAt !== undefined
          ? this.lastClearAt + this.foeMods.restless
          : undefined;
    else if (!this.waveActive && this.wave > 0 && this.wave < TOTAL_WAVES && !this.over)
      this.autoStartAt = this.gameTime + 3000;
    this.showMsg(autoWave ? 'Waves start automatically' : 'You start each wave', 1000);
    this.refreshHud();
  },

  // ---------- hint line ----------

  refreshPanel() {
    if (!this.panelText) return;
    if (this.selTower && !this.towers.includes(this.selTower)) this.selTower = null;
    let primary = this.tipLine || '',
      secondary = '';
    const aim = this.aimingAt(),
      tip = this.coach && this.coach.cur,
      taught = this.newcomer?.() || (!!tip && (tip.id === 'start' || (UPRIGHT && !this.building))); // Lumen says the same, or stands in the hint's place
    if (this.paused && !this.over)
      primary = noKeys() ? 'Paused. Press the play button to go on' : 'Paused. Press P to go on';
    else if (primary) {
      /* a control explains itself */
    } else if (aim) {
      primary = handWords((ABILITY_UI.find((a) => a.id === aim) || WALL_UI).aim);
      secondary = byFinger() ? 'Tap its button again to cancel' : 'Right-click or Esc cancels';
    } else if (this.heroSel) {
      primary = handWords('Click where Wren should go');
      secondary = byFinger() ? 'Tap Wren again to cancel' : 'Right-click sends Wren at any time';
    } else if (taught) {
      /* one voice at a time */
    } else if (this.building && !this.over) {
      primary = handWords(
        `Placing ${TOWERS[this.selected].name}: click a tile beside ${this.selected === 'beacon' ? 'your towers' : 'the road'}`,
      );
      secondary = byFinger() ? 'Tap its card again to cancel' : 'Hold Shift to build several. Right-click or Esc stops';
    } else if (!this.over && !this.waveActive && this.wave === 0 && !this.selTower) {
      primary = this.towers.length
        ? 'Ready? Start the first wave, or build some more'
        : handWords('Pick a tower, then click a tile beside the road');
    }
    if (this.uiBusy() || this.cardOf || (this.newcomer?.() && !this.towers.length)) primary = ''; // nothing to say behind a window
    this.layoutContext(primary, secondary, UPRIGHT ? LW / 2 : this.dock.x + (this.dock.w + 8 + this.dock.trayW) / 2);
    this.refreshTowerPanel();
  },

  // Fits the hint chip to its text. Runs its layout only when the text or the place changed.
  layoutContext(primary, secondary, cx) {
    const key = primary + '|' + secondary + '|' + cx;
    if (key === this.panelKey) return;
    this.panelKey = key;
    const on = !!primary;
    this.panelBack.setVisible(on);
    this.panelText.setVisible(on);
    this.panelSub.setVisible(on && !!secondary);
    if (!on) return;
    this.panelText.setText(primary);
    this.panelSub.setText(secondary);
    const tw = Number(this.panelText.width) || 0,
      sw = Number(this.panelSub.width) || 0;
    const w = Math.ceil((Math.max(tw, secondary ? sw : 0) + 36) / 16) * 16;
    const h = secondary ? 48 : 32,
      y = this.dock.y - 8 - h,
      x = Math.round(Phaser.Math.Clamp(cx - w / 2, 12, Math.max(12, LW - 12 - w)));
    this.panelBack.setTexture(UIK.woodKey(this, w, h, 14, { rivets: false })).setPosition(x - UIK.PAD, y - UIK.PAD);
    this.panelText.setPosition(Math.round(x + (w - tw) / 2) + tw / 2, y + 7);
    this.panelSub.setPosition(Math.round(x + (w - sw) / 2) + sw / 2, y + 26);
  },

  // ---------- counters ----------
  hudPunch(name) {
    const c3 = this.live && !UI3.dead && this.hud3D && this.hud3D[{ gold: 'coin', lives: 'heart', wave: 'flag' }[name]];
    if (c3) {
      if (name === 'gold') {
        c3.hop = 1;
        c3.spin = 15;
      } else if (name === 'lives') c3.hit = 1;
      else c3.wave = 1;
      const t = this.hudVals[name];
      if (this.tweens && !this.reduced()) {
        if (t.pop) t.pop.stop();
        t.setScale(1.16);
        t.pop = this.tweens.add({ targets: t, scale: 1, duration: 240, ease: 'Cubic.easeOut' });
      }
      return;
    }
    const v = this.hudVals && this.hudVals[name],
      ic = this.hudIcons && this.hudIcons[{ gold: 'coin', lives: 'heart', wave: 'flag' }[name]];
    if (!v || !ic || !this.tweens || this.reduced()) return;
    this.tweens.killTweensOf(ic);
    ic.setScale(0.62 / PX);
    this.tweens.add({ targets: ic, scale: 0.5 / PX, duration: 200, ease: 'Cubic.easeOut' });
  },

  // What calling the next wave right now pays, and how much of that time is left (0..1).
  earlyCall() {
    const E = this.earlyInfo || (this.earlyInfo = { gold: 0, k: 0 });
    E.gold = E.k = 0;
    if (
      this.waveActive ||
      this.autoStartAt !== undefined ||
      (this.lastClearAt === undefined && !this.stragglers) ||
      this.wave < 1 ||
      this.wave >= TOTAL_WAVES
    )
      return E;
    if (this.earlyBonus) {
      // the rules say what it pays now; it shrinks as time passes
      E.gold = this.earlyBonus();
      if (E.wave !== this.wave) {
        E.wave = this.wave;
        E.top = E.gold;
      }
      E.top = Math.max(E.top, E.gold);
      E.k = E.top > 0 ? E.gold / E.top : 0;
      return E;
    }
    const left = 1 - (this.gameTime - this.lastClearAt) / EARLY_CALL_MS;
    if (left > 0) {
      E.k = left;
      E.gold = 10 + 2 * (this.wave + 1);
    }
    return E;
  },

  refreshHud() {
    if (!this.hudVals || !this.speedBtn) return;
    const seen = this.hudSeen || (this.hudSeen = {}),
      wave = Number.isFinite(TOTAL_WAVES) ? `${this.wave}/${TOTAL_WAVES}` : String(this.wave),
      gold = this.purse ? this.purse(Math.floor(this.gold)) : Math.floor(this.gold),
      real = Math.floor(this.gold),
      tool = this.building ? this.selected : '';
    if (seen.gold !== gold) {
      if (real > (seen.real ?? real)) this.hudPunch('gold');
      seen.real = real;
      seen.gold = gold;
      this.hudVals.gold.setFontSize(gold > 99999 ? 13 : gold > 9999 ? 16 : 19).setText(String(gold));
    }
    if (seen.lives !== this.lives) {
      if (this.lives < seen.lives) this.hudPunch('lives');
      seen.lives = this.lives;
      if (this.hud3D && this.hud3D.heart) this.hud3D.heart.low = this.lives <= 5;
      this.hudVals.lives.setText(String(this.lives)).setColor(this.lives <= 5 ? UI.bad : UI.ink);
    }
    if (seen.wave !== wave) {
      if (seen.wave) this.hudPunch('wave');
      seen.wave = wave;
      this.hudVals.wave.setFontSize(wave.length > 4 ? 15 : 19).setText(wave);
    }
    if (seen.tool !== tool) {
      const first = seen.tool === undefined;
      seen.tool = tool;
      if (!first && tool) this.events.emit('td:tool', { tool });
    }
    for (const type of this.dock.types)
      this.towerButtons[type].setSelected(tool === type).setAffordable(this.gold >= TOWERS[type].cost);
    let label = `Start wave ${this.wave + 1}`,
      on = true,
      tip = '',
      left = 0;
    const early = this.earlyCall();
    if (this.over) {
      label = this.wave ? `Wave ${this.wave}` : 'Run over';
      on = false;
      tip = 'This run is over.';
    } else if (this.waveActive) {
      left = this.enemies.length;
      for (const q of this.queue) left += q.n || 1;
      if (this.canCall()) label = `Call wave ${this.wave + 1}  +${this.earlyBonus()}`;
      else {
        label = `Wave ${this.wave}  ·  ${left} left`;
        on = false;
        tip = this.queue.length
          ? this.wave % 3 &&
            !(this.wave <= 3 && this.firstRun) &&
            this.wave < TOTAL_WAVES &&
            ![...this.queue, ...this.enemies].some((q) => q.boss)
            ? 'You can call the next wave once all foes of this one have come out.'
            : 'The next wave can start when all foes are gone.'
          : this.wave >= TOTAL_WAVES
            ? 'This is the last wave.'
            : 'The next wave can start when all foes are gone.';
      }
    } else if (this.newcomer?.() && !this.towers.length) {
      on = false;
      tip = 'Build a tower first.';
    } else if (this.wave >= TOTAL_WAVES) {
      label = 'All waves done';
      on = false;
      tip = 'Every wave is done.';
    } else if (this.autoStartAt !== undefined && this.autoStartAt > this.gameTime)
      label = `Next wave in ${Math.ceil((this.autoStartAt - this.gameTime) / 1000)}`;
    else if (early.k > 0) label = `Call early  +${early.gold}`;
    const B = this.btnWave;
    if (B.cap && B.capOn !== on) {
      // the key cap only shows while Space does something
      B.capOn = on;
      B.capFull = B.capFull || B.cap.w;
      B.cap.w = on ? B.capFull : 0;
      B.cap.img.setVisible(on);
      B.cap.text.setVisible(on);
      B.label = '';
    }
    const inert = this.waveActive && !on; // it then shows how much of the wave is down
    if (B.lit !== inert) {
      Object.assign(B, { lit: inert, lift: inert ? 5 : 0, label: '' });
      B.draw();
    }
    B.setText(label).setEnabled(on, tip);
    this.drawWaveBar(left, early.k);
    this.speedBtn.setText('x' + this.speed).setSelected(this.speed > 1);
    if (this.autoBtn) this.autoBtn.setSelected(autoWave);
    if (UPRIGHT) for (const b of [this.speedBtn, this.autoBtn]) b?.setVisible(!this.over); // the stars of the end board stand here
    this.pauseBtn
      .setIcon(this.paused ? 'play' : 'pause')
      .setTone(this.paused ? 'primary' : 'normal')
      .setEnabled(!this.over, this.over ? 'This run is over.' : '');
  },

  // The wave button or Space. Somebody who has never built anything is told to do that first.
  askWave() {
    if (this.newcomer?.() && !this.towers.length) {
      this.showMsg('Build a tower first', 1200, 'error');
      this.coachNudge();
    } else this.startWave();
  },

  // The thin meter in the wave button: how much of the wave is down, or how long the early-call bonus still lasts.
  drawWaveBar(left, early) {
    if (!this.waveBar) {
      this.waveMeter = UIK.meter(this);
      this.waveBar = this.waveMeter.box.setDepth(663);
      this.barKey = '';
    }
    const g = this.waveMeter,
      b = this.btnWave,
      mode = this.waveActive ? (this.canCall() ? 0 : 1) : early > 0 ? 2 : 0;
    if (!mode) {
      if (this.barMode) {
        this.barMode = 0;
        this.barKey = '';
        g.clear();
      }
      return;
    }
    if (this.waveFor !== this.wave) {
      this.waveFor = this.wave;
      this.waveOf = 0;
      this.waveK = 0;
    }
    let k = early;
    if (mode === 1) {
      this.waveOf = Math.max(this.waveOf || 0, left, 1);
      this.waveK += (1 - left / this.waveOf - this.waveK) * (this.reduced() ? 1 : 0.14);
      k = this.waveK;
    }
    this.barMode = mode;
    const x = b.x + 16,
      w = b.w - 32,
      y = b.y + b.h - (mode === 1 ? 13 : 7.5) + b.dy,
      px = Math.round(w * k * 2) / 2,
      key = mode + '|' + px + '|' + y;
    if (key === this.barKey) return;
    this.barKey = key;
    g.clear();
    if (mode === 2) {
      g.pill(x, y, w, 3, 0x5a340a, 0.3);
      if (px > 2) g.pill(x, y, px, 3, 0x7a3f08, 0.95);
      return;
    }
    g.pill(x, y, w, 6, 0x0b0704, 0.65);
    if (k > 0.01)
      g.pill(x, y, Math.max(6, px), 6, 0xf2a52c).pill(x + 1.5, y + 1, Math.max(3, px - 3), 1.8, 0xffe08a, 0.9);
  },

  // Pushes this frame's state to the HUD. Runs last in update(), in real time.
  flushUI() {
    if (!this.dials) return;
    const now = this.game && this.game.loop ? Number(this.game.loop.delta) || 16 : 16,
      dt = Math.min(100, now);
    for (const id in this.dials) {
      const s = this.abilityState(id);
      this.dials[id].set(s.cd, s.armed, !!this.tellCalls && this.tellCalls(id));
    }
    this.refreshHud();
    this.refreshPanel();
    this.stepTowerPanel(dt);
    this.stepWaveUI?.(dt);
    this.stepBoonUI?.(dt);
    this.stepHeroUi?.();
    this.stepRoadUi?.();
    this.stepGoals?.();
    this.stepPictures();
    // Painting one large picture takes several ms. So a new window is dealt out over frames, and what is sure to come (gift
    // cards, the boss bar) is painted in a calm moment.
    if (this.deal.length) this.deal.shift()();
    else if (this.prep.length && this.game.loop.frame % 8 === 0 && !this.waveActive && W3.shown) this.prep.shift()();
    // Banner letters are traced ahead of time, one every few frames, so no banner costs a hitch.
    if (this.warmth && UI3.live && this.game.loop.frame % 4 === 0 && UI3.warm(...this.warmth[0])) {
      this.warmth.shift();
      if (!this.warmth.length) this.warmth = null;
    }
  },

  layoutToasts() {
    // under the boss bar and the line for his spell; upright under the forecast too, which is as wide as half the screen
    const f = UPRIGHT && this.uiRects.forecast,
      top =
        (f && !f.off ? Math.max(HUD_H, f.y + f.h) : HUD_H) +
        8 +
        (this.bossUI && this.bossUI.on && this.toasts.some((t) => (LW + t.w) / 2 > this.bossUI.X - 8)
          ? this.bossUI.h + (this.bossUI.casting ? 34 : 6)
          : 0),
      c = UPRIGHT && this.foeCard,
      at = c && c.box.visible ? Math.max(top, c.py + c.H + 8) : top; // and not over the words about a new foe
    // On a phone on its side the panel of a tower fills the height: beside it, where there is room.
    const p = !UPRIGHT && LH < 600 && this.tp && this.tp.tower && this.uiRects.tower,
      [lo, hi] = !p ? [0, LW] : p.x > LW - p.x - p.w ? [0, p.x] : [p.x + p.w, LW];
    let down = at;
    this.toasts.forEach((t, i) => {
      const r = t.w / 2 + 8,
        x = hi - lo < 2 * r ? LW / 2 : Phaser.Math.Clamp(LW / 2, lo + r, hi - r);
      if (t.x0 === undefined) t.x0 = t.gfx.x;
      t.gfx.setX(t.x0 + Math.round(x - LW / 2));
      const was = t.y;
      t.y = down;
      down += t.h + 8;
      const moved = i || (was !== undefined && was !== t.y);
      if (moved && this.tweens) this.tweens.killTweensOf([t.label, t.gfx]); // a notice still sliding in is moved on at once
      if (moved) {
        t.label.setAlpha(1);
        t.gfx.setAlpha(1);
      }
      t.gfx.setY(t.y - UIK.PAD);
      UIK.snap(t.label, Math.round(x - LW / 2) + LW / 2, t.y + t.h / 2);
    });
  },

  // Marks this moment as already heard, so the plain click of the pressed control stays silent.
  voice() {
    this.voicedAt = this.game.loop.frame;
  },

  initUI() {
    this.camPass = 0;
    this.camNew = [];
    this.listen('addedtoscene', (o) => {
      this.camNew.push(o);
    });
    this.goalSaid = this.bossFell = this.stagger = null;
    this.goalAt = 0;
    this.banner = this.word3D = this.foe3D = this.waveBar = this.held = this.endArgs = null;
    this.building = false;
    this.cardOf = '';
    this.keyTile = null;
    this.waveFor = 0;
    this.warmth = this.live
      ? [
          ['Wave 1234567890', 'gold'],
          ['SpringSummerAutumnWinter', 'gold'],
          ['Flawless!Wave cleared', 'gold'],
          ['Choose a gift', 'gold'],
          ['High tide!Eruption!', 'gold'],
          ['Final wave', 'iron'],
          ['Victory!', 'gold'],
          ['Defeat', 'ash'],
        ]
      : null;
    this.waveUI = !!this.live;
    if (this.live) {
      const EFFECT = (w) => (w && w.kind && w.name !== 'Clear' ? `${w.name}: ${w.desc}` : '');
      let turned = null;
      this.listen('td:seasonTurn', (p) => {
        if (!this.restoring) turned = p.season; // a run that goes on finds its season, it does not begin it
      });
      this.listen('td:waveStart', (p) => {
        const s = turned,
          // The island's own event is bigger news than the weather, which stands on the wave's card as well.
          event = highTide(p.wave)
            ? ['High tide!', 'Towers on the sandbanks cannot shoot']
            : erupts(p.wave)
              ? ['Eruption!', 'Hot vents burn the foes near them']
              : null,
          fx = event ? event[1] : p.wave === 1 && this.firstRun ? '' : EFFECT(p.weather),
          name = p.def && p.def.name ? p.def.name : '';
        turned = null;
        const sub = [name, fx].filter(Boolean).join('  ·  ');
        if (p.final)
          this.showCard('Final wave', name || 'The boss is coming', { look: 'iron', hold: 2400, color: '#ffd0a8' });
        else if (s !== null)
          this.showCard(['Winter', 'Spring', 'Summer', 'Autumn'][s], `Wave ${p.wave}${sub ? '  ·  ' + sub : ''}`, {
            emblem: s,
            hold: 2500,
          });
        else if (event) this.showCard(event[0], `Wave ${p.wave}  ·  ${sub}`, { hold: 2500 });
        else this.showCard(`Wave ${p.wave}`, sub, { hold: 1700 });
      });
      this.listen('td:waveClear', (p) => {
        if (p.final || p.called) return;
        const fell = this.bossFell && this.time.now - this.bossFell.at < 2300; // the last foe was the boss: one card for both
        const word = fell ? 'Boss beaten!' : p.flawless ? 'Flawless!' : 'Wave cleared',
          sub = [
            fell && this.bossWords(),
            `+${p.bonus + p.extra} gold`,
            p.leaks > 0 && `${p.leaks} ${p.leaks > 1 ? 'foes' : 'foe'} got through`,
            !fell && p.flawless && p.streak > 1 && `${p.streak} in a row`,
            autoWave && 'next wave in 3 s',
          ]
            .filter(Boolean)
            .join('  ·  ');
        if (this.boonOpen)
          this.tellPay(`${word}  ·  ${sub}`.replace('!  ·', '!')); // the gifts are already on the screen
        else this.showCard(word, sub, { hold: 1800, k: 0.74, color: UI.accent });
      });
    }
    // Numbers over foes: criticals, the keeper's own spells, and every hit of the selected tower. More would be noise.
    this.listen('td:hit', (p) => {
      if (
        p.tick ||
        !(p.dealt > 0) ||
        !p.e ||
        !(
          p.crit ||
          (this.selTower && p.src === this.selTower) ||
          (!p.src && p.dealt >= 10 && (!this.heroStrikes || this.heroSel))
        )
      )
        return;
      const e = p.e,
        x = e.x + (e.w3ox || 0),
        y = e.y + (e.w3oy || 0);
      const high = e.w3h ? e.w3h * 0.866 : 40;
      if (e.boss)
        this.popNumber(projX(x, y) + e.def.r * 1.6 + 12, projY(x, y) - high * 0.6, p.dealt, p.crit ? 'crit' : 'hit'); // beside a boss, not over his face
      else this.popNumber(projX(x, y), projY(x, y) - high, p.dealt, p.crit ? 'crit' : 'hit');
    });
    this.tipQuiet = 0; // after a cast the mouse rests on the crowd: the foe's card waits, so that the blow can be seen
    this.listen('td:ability', (p) => {
      if (p.phase === 'cast' || p.phase === 'impact') this.tipQuiet = this.time.now + 1600;
    });
    // One press, one sound: when the press already caused its own (a window, a tool, a wave), the generic click is skipped.
    for (const ev of [
      'td:tool',
      'td:select',
      'td:modal',
      'td:speed',
      'td:pause',
      'td:ability',
      'td:waveStart',
      'td:upgrade',
      'td:sell',
      'td:merge',
      'td:boon',
    ])
      this.listen(ev, (p) => {
        if (ev !== 'td:select' || p.t) this.voice();
      });
    const pointer = IsoGame.prototype.audPointer;
    this.voicedAt = -1;
    this.audPointer = (obj, down) => {
      if (down && (this.voicedAt === this.game.loop.frame || !(obj && obj.input && obj.input.cursor))) return;
      if (pointer) pointer.call(this, obj, down);
    };
    delete this.selectTower;
    this.selectTower = (type) => this.armBuild(type); // over combat.js, which plays its own click
    if (this.live && !this.reduced()) this.slideIn();
  },

  // The HUD arrives from the edges when a run opens: the top bar from above, the dock and dials from below.
  // Everything waits outside until pictures come evenly: while the island is being built, a slide would jump.
  slideIn() {
    const go = [];
    const from = (o, dy, delay) => {
      const y = o.y;
      o.y = y + dy;
      go.push(() => {
        if (o.active && o.y === y + dy) this.tweens.add({ targets: o, y, duration: 420, delay, ease: 'Cubic.easeOut' });
      });
    };
    const cards = this.dock.types.map((t) => this.towerButtons[t].box);
    // A button moves as a whole: its label is laid out again whenever its text changes, also on the way in.
    const buttons = [this.helpBtn, this.btnWave, this.speedBtn, this.autoBtn, this.pauseBtn, this.settingsBtn].filter(
        Boolean,
      ),
      parts = new Set();
    for (const b of buttons) {
      for (const o of [b.gfx, b.text, b.subText, b.icon, ...(b.cap ? [b.cap.img, b.cap.text] : [])]) parts.add(o);
      const at = { dy: b.y > LH / 2 ? 160 : -64 };
      b.slideTo(at.dy);
      go.push(() =>
        this.tweens.add({
          targets: at,
          dy: 0,
          duration: 420,
          delay: 60,
          ease: 'Cubic.easeOut',
          onUpdate: () => b.slideTo(at.dy),
          onComplete: () => b.slideTo(0),
        }),
      );
    }
    for (const o of this.children.list) {
      if (
        typeof o.depth !== 'number' ||
        o.depth < 640 ||
        o.depth >= 800 ||
        !o.visible ||
        cards.includes(o) ||
        o === this.panelBack ||
        o === this.panelText ||
        o === this.panelSub ||
        o === this.particleGfx
      )
        continue;
      if (o.type === 'Zone' || parts.has(o) || o.stays) continue;
      if (o.y < 60 && o.y >= -40 && o.type !== 'Container') from(o, -64, 60);
      else if (o.y > (UPRIGHT ? this.dock.y - 20 : lowY(520)))
        from(o, UPRIGHT ? 170 : 104, 120 + ((o.x || 0) / LW) * 60);
    }
    cards.forEach((o, i) => {
      const st = this.towerButtons[this.dock.types[i]].st;
      o.y = 104;
      st.arriving = true;
      go.push(() =>
        this.tweens.add({
          targets: o,
          y: 0,
          duration: 460,
          delay: 160 + i * 40,
          ease: 'Back.easeOut',
          easeParams: [1.1],
          onComplete: () => {
            st.arriving = false;
            o.y = st.lift;
          },
        }),
      );
    });
    let last = 0,
      even = 0,
      since = 0,
      done = false;
    this.listen('postupdate', () => {
      if (done) return;
      const now = performance.now(),
        gap = now - last;
      last = now;
      if (!W3.shown || W3.busy()) {
        even = 0;
        return;
      }
      since = since || now;
      even = gap < 34 ? even + 1 : 0;
      if (even < 8 && now - since < 1500) return;
      done = true;
      for (const f of go) f();
    });
  },
});
