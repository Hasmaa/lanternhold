// Wave UI: the forecast of the next wave, the cards that introduce a new foe, the boss bar with its phases and spells, and
// the small label of the foe under the mouse. The call-early button is btnWave in hud.js.
// Reads waveDef / waveSpec (waves.js) and, when they exist, ENEMY_NAMES, ENEMY_TRAITS, ENEMY_ANSWERS, AFFIXES, BOSSES and
// BOSS_SPELLS (enemy_defs.js, bosses.js). Everything has a fallback, so an unknown foe still gets a card.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const FOE_NAMES = {
  grunt: 'Goblin',
  runner: 'Runner',
  tank: 'Brute',
  shield: 'Shieldbearer',
  swarm: 'Biter',
  healer: 'Mender',
  boss: 'Boss',
};
const FOE_ANSWERS = {
  grunt: ['archer', 'cannon'],
  runner: ['frost', 'archer'],
  tank: ['fire', 'lightning'],
  shield: ['fire', 'lightning', 'frost'],
  swarm: ['cannon', 'lightning'],
  healer: ['archer', 'lightning'],
  boss: ['fire', 'archer'],
};
const ELEMENT_WORD = {
  phys: 'arrows and shot',
  ice: 'frost',
  fire: 'fire',
  lightning: 'lightning',
  nature: 'thorns',
  light: 'light',
};
const SEASON_WORD = ['Winter', 'Spring', 'Summer', 'Autumn'],
  SEASON_INK = [0x9fd8ff, 0xffb3d1, 0xb6e07a, 0xffa860];
const LANE_INK = [0xffb24a, 0x7fc8ff, 0xb6e07a];

UIK.foeName = (type, n = 1) => {
  const s = (globalThis.ENEMY_NAMES && ENEMY_NAMES[type]) || FOE_NAMES[type] || UIK.capital(type);
  return n > 1 ? s + 's' : s;
};
// Roads are named by where their gate stands on the screen: two give Left road and Right road.
UIK.roadNames = (path) => {
  const L = path.lanes || [path],
    xs = L.map((l) => proj(l.points[0].x, l.points[0].y).sx),
    order = [...xs].sort((a, b) => a - b),
    W = L.length === 2 ? ['Left road', 'Right road'] : ['Left road', 'Middle road', 'Right road'];
  return L.length > 3 || new Set(xs).size < L.length
    ? L.map((_, i) => `Road ${i + 1}`)
    : xs.map((x) => W[order.indexOf(x)]);
};
// What a phase change says in the boss bar. e: the boss, for his or her own words.
UIK.phaseWord = (kind, e) => {
  const she = e && e.boss && /^(tidemother|briar)$/.test(e.boss.id);
  return {
    summon: she ? 'She calls for help' : 'He calls for help',
    enrage: she ? 'She is enraged' : 'He is enraged',
    rain: 'The sky opens',
  }[kind];
};
UIK.foeText = (type) => (globalThis.ENEMY_TRAITS && ENEMY_TRAITS[type]) || '';
UIK.foeAnswers = (type) =>
  ((globalThis.ENEMY_ANSWERS && ENEMY_ANSWERS[type]) || FOE_ANSWERS[type] || []).filter((t) => TOWERS[t]);
// The road numbers from left to right on the screen, the order in which they are listed.
UIK.roadOrder = (path) =>
  (path.lanes || [path])
    .map((l, i) => [proj(l.points[0].x, l.points[0].y).sx, i])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map((o) => o[1]);
// The foes of a spawn queue as a list per road: [[{ type, n, affix, elite, boss }, ...], ...], big ones last.
UIK.waveRoads = (queue, roads = 1) => {
  const out = Array.from({ length: Math.max(1, roads) }, () => []);
  for (const u of queue || []) {
    const L = out[(u.lane | 0) % out.length],
      q = L.find((o) => o.type === u.type && !o.boss === !u.boss && !o.elite === !u.elite);
    if (q) {
      q.n += u.n || 1;
      q.affix = q.affix || u.affix || '';
    } else L.push({ type: u.type, n: u.n || 1, affix: u.affix || '', elite: u.elite || null, boss: u.boss || null });
  }
  for (const L of out) L.sort((a, b) => (a.boss ? 2 : a.elite ? 1 : 0) - (b.boss ? 2 : b.elite ? 1 : 0));
  return out;
};
// What a foe shrugs off and what hurts it: { weak: [words], strong: [words] }.
UIK.foeResists = (def) => {
  const weak = [],
    strong = [];
  if (def.armor > 0.04) strong.push(`${Math.round(def.armor * 100)}% of arrows and shot`);
  for (const k in def.resist || {}) {
    const v = def.resist[k];
    if (v > 1.01) weak.push(ELEMENT_WORD[k] || k);
    else if (v < 0.99) strong.push(ELEMENT_WORD[k] || k);
  }
  if (def.slowResist > 0) strong.push('slows');
  return { weak, strong };
};

Object.assign(IsoGame.prototype, {
  // A foe's face on a small dark round, d across: the real 3D foe, photographed once, or a medal in its colour.
  foeFace(parent, type, x, y, d, boss) {
    const def = ENEMIES[type] || { color: 0x8a5a3a },
      back = this.add
        .image(
          x,
          y,
          UIK.bake(
            this,
            'uiface' + d + (def.color || 0).toString(16),
            d + 6,
            d + 6,
            (c) => {
              c.translate(d / 2 + 3, d / 2 + 3);
              c.fillStyle = UIK.rad(c, 0, -d * 0.1, d * 0.6, [
                [0, UIK.rgba(shade(mixHex(def.color, 0xd8b070, 0.45), 0.05))],
                [1, UIK.rgba(shade(def.color, -0.72))],
              ]);
              c.beginPath();
              c.arc(0, 0, d / 2, 0, 7);
              c.fill();
              c.lineWidth = 1.4;
              c.strokeStyle = '#c8933f';
              c.stroke();
            },
            PX * 1.5,
          ),
        )
        .setScale(1 / (1.5 * PX));
    const skull = UIK.icon(this, 'skull', x, y, d * 0.55, 0),
      name = 'foe_' + type;
    parent.add([back, skull]);
    if (this.live && !UI3.dead && UI3.cells[name] && !UI3.cells[name].bad) {
      const cell = UI3.cells[name],
        id = (boss && boss.id) || undefined;
      if (cell.boss !== id) {
        cell.boss = id;
        cell.ready = false;
        cell.sent = false;
      }
      cell.on = true;
      const im = this.add
        .image(x, y - d * 0.06, 'ui3d', name)
        .setScale((d * 1.24) / cell.w / UI3.res)
        .setAlpha(cell.ready ? 1 : 0);
      parent.add(im);
      skull.setVisible(false);
      UI3.when(name, () => {
        if (im.active) im.setAlpha(1);
      });
      this.time.delayedCall(4000, () => {
        if (skull.active && !cell.ready) skull.setVisible(true);
      });
    }
    return back;
  },
  towerFace(parent, type, x, y, d) {
    const im = UIK.medal(
      this,
      {
        archer: 'arrow',
        cannon: 'bomb',
        frost: 'frost',
        fire: 'flame',
        lightning: 'bolt',
        thorn: 'thorn',
        beacon: 'dawn',
      }[type] || 'tower',
      d,
      TOWERS[type].color ? shade(TOWERS[type].color, -0.5) : 0x4a2f1c,
    );
    const o = this.add.image(x, y, im).setScale(1 / (1.5 * PX));
    parent.add(o);
    return o;
  },

  buildWaveUI() {
    this.fcBox = null;
    this.fcKey = '';
    this.bossUI = null;
    this.foeCard = null;
    this.foeTip = null;
    this.tipFoe = null;
    this.foeQueue = this.foeQueue || [];
  },
  initWaveUI() {
    this.foeQueue = [];
    this.metFoes = new Set();
    this.fcKey = '';
    this.listen('td:waveStart', (p) => {
      for (const type of this.newFoes(p.wave)) this.foeQueue.push(type);
    });
    this.listen('td:bossCast', (p) => {
      this.bossCast = { e: p.e, spell: p.spell, ms: p.ms || 1200, at: this.gameTime };
    });
    this.listen('td:bossSpell', (p) => {
      if (this.bossCast && this.bossCast.e === p.e) this.bossCast = null;
      if (p.fizzled && this.bossUI && this.bossUI.e === p.e) this.bossNote('Spell broken');
    });
    this.listen('td:bossPhase', (p) => {
      if (this.bossUI && this.bossUI.e === p.e) {
        this.bossUI.flash = 1;
        this.bossNote(UIK.phaseWord(p.kind, p.e) || `Phase ${p.phase}`);
      }
    });
    this.listen('td:weather', (p) => {
      if (p.weather) this.showMsg(`The weather turns: ${p.weather.name}`, 1600);
    });
  },
  // The foes of wave w that this run has not met.
  newFoes(w) {
    const def = this.waveDef(w),
      out = [];
    for (const t of (def && def.newTypes) || [])
      if (t !== 'boss' && !this.metFoes.has(t)) {
        this.metFoes.add(t);
        out.push(t);
      }
    return out;
  },

  // ---------- forecast ----------
  // Under the status bar: the next wave's name, season, weather and foes; while a wave runs, one slim line about it.
  refreshForecast() {
    const running = this.waveActive,
      w = running ? this.wave : this.wave + 1,
      roads = (this.path.lanes || [0]).length;
    let threat = '';
    if (running && roads > 1) {
      const n = this.laneCount || (this.laneCount = []);
      for (let i = 0; i < roads; i++) n[i] = 0;
      for (const e of this.enemies) if (e.hp > 0) n[((e.lane | 0) % 100) % roads]++;
      for (const q of this.queue) n[(q.lane | 0) % roads] += q.n || 1;
      threat = n.join();
    }
    const key = this.over || w > TOTAL_WAVES ? 'none' : [running, w, threat, this.weather.name, roads].join('|');
    if (key === this.fcKey) return;
    const fresh = (this.fcKey || '').split('|').slice(0, 2).join() !== key.split('|').slice(0, 2).join();
    this.fcKey = key;
    if (this.fcBox) {
      this.drop(this.fcBox);
      this.fcBox = null;
      this.showHint(null);
    }
    this.uiRect('forecast', 0, 0, 0, 0);
    const def = key === 'none' ? null : this.waveDef(w);
    if (!def) return;
    const box = (this.fcBox = this.late(this.add.container(0, 0).setDepth(655))),
      W = 250,
      X = 12,
      Y = HUD_H,
      put = (o) => {
        box.add(o);
        return o;
      },
      txt = (x, y, s, size, o) => put(UIK.text(this, x, y, s, size, o));
    // While a wave runs the sky itself counts: a boss can turn it.
    const wx = (running && this.weather) || def.weather || WEATHER.clear,
      wk = Object.keys(WEATHER).find((k) => WEATHER[k] === wx) || 'clear',
      season = def.season === undefined ? seasonFor(w, this.seasonBase) : def.season;
    const weather = (x, y) => {
      put(UIK.icon(this, UIK.ICONS[wk] ? wk : 'clear', x, y, 19, 0));
      const z = put(
        this.add
          .zone(x - 13, y - 13, 26, 26)
          .setOrigin(0)
          .setInteractive(),
      );
      z.on('pointerover', () =>
        this.showHint(`${SEASON_WORD[season]}, ${wx.name}\n${WEATHER_SHORT[wx.name] || wx.desc || ''}`, x, y - 13, 26),
      );
      z.on('pointerout', () => this.showHint(null));
    };
    if (running) {
      const H = 30 + (threat ? 18 : 0);
      put(UIK.wood(this, X, Y, W, H, 11, { rivets: false }, 0));
      const t = txt(X + 12, Y + 15, def.name, 13, { bold: true, origin: [0, 0.5] });
      this.fitText(t, W - 54);
      weather(X + W - 20, Y + 15);
      if (threat)
        UIK.roadOrder(this.path).forEach((i, at) => {
          const n = threat.split(',')[i],
            x = X + 14 + at * 116;
          put(this.add.circle(x, Y + 36, 4, LANE_INK[i % 3]));
          txt(x + 9, Y + 36, `${UIK.roadNames(this.path)[i]}: ${n}`, 12, { color: UI.sub, origin: [0, 0.5] });
        });
      this.uiRect('forecast', X, Y, W, H);
      if (fresh) this.enter(box, -6, 200);
      return;
    }
    const all = UIK.waveRoads(waveSpec(w), roads),
      lists = (roads > 1 ? UIK.roadOrder(this.path) : [0]).filter((i) => all[i].length || roads === 1),
      d = 34,
      pitch = 44,
      per = Math.floor((W - 16) / pitch);
    txt(X + 12, Y + 8, `Next: wave ${w}`, 12, { color: UI.accent, bold: true });
    const name = txt(X + 12, Y + 23, def.name, 16, { bold: true });
    this.fitText(name, W - 74);
    const chip = txt(X + W - 36, Y + 21, SEASON_WORD[season], 11, {
      bold: true,
      color: '#' + SEASON_INK[season].toString(16),
      origin: [1, 0.5],
    });
    chip.setPosition(X + W - 12, Y + 14);
    weather(X + W - 23, Y + 33);
    let y = Y + 50;
    lists.forEach((i) => {
      const list = all[i];
      if (roads > 1) {
        put(this.add.circle(X + 17, y + 6, 4, LANE_INK[i % 3]));
        txt(X + 26, y + 6, UIK.roadNames(this.path)[i], 11, { color: UI.sub, origin: [0, 0.5] });
        y += 21;
      }
      list.forEach((f, i) => {
        const cx = X + 28 + (i % per) * pitch,
          cy = y + 19 + Math.floor(i / per) * 52;
        this.foeFace(box, f.type, cx, cy, d, f.boss);
        const tag = f.boss ? 'BOSS' : f.elite ? 'CHIEF' : this.isNew(def, f.type) ? 'NEW' : '';
        if (tag) {
          const t = UIK.text(this, cx, cy - 17, tag, 9, {
              bold: true,
              color: tag === 'NEW' ? '#2f4a12' : '#fff0dc',
              origin: 0.5,
            }),
            tw = (Number(t.width) || 20) + 8;
          put(
            this.add
              .image(
                cx,
                cy - 17,
                UIK.bake(this, 'uitag' + tag, tw + 4, 15, (c) => {
                  UIK.rr(c, 2, 1, tw, 13, 6);
                  c.fillStyle = tag === 'NEW' ? '#b6e07a' : '#b8402a';
                  c.fill();
                }),
              )
              .setScale(1 / PX),
          );
          put(t);
        }
        if (f.affix)
          put(
            this.add
              .circle(
                cx + 14,
                cy - 10,
                4.5,
                (globalThis.AFFIXES && AFFIXES[f.affix] && AFFIXES[f.affix].color) || 0xffe27a,
              )
              .setStrokeStyle(1.2, 0x3a220c),
          );
        txt(cx, cy + 25, f.boss || f.elite ? '1' : 'x' + f.n, 12, { bold: true, origin: 0.5 });
        const z = put(
          this.add
            .zone(cx - 21, cy - 20, 42, 52)
            .setOrigin(0)
            .setInteractive(),
        );
        z.on('pointerover', () => this.showHint(this.foeHint(f), X, cy - 20, 54, true));
        z.on('pointerout', () => this.showHint(null));
      });
      y += Math.ceil(list.length / per) * 52 + 2;
    });
    const line = txt(X + 12, y + 3, def.line || '', 12, { color: UI.sub, wrap: W - 24, leading: 1 });
    let H = y - Y + (def.line ? (Number(line.height) || 30) + 12 : 6);
    const best = this.inHand((def.answers || []).map((a) => a.tower).filter((t) => TOWERS[t])).slice(0, 3);
    if (best.length) {
      txt(X + 12, Y + H + 7, 'Good here', 12, { bold: true, color: UI.accent, origin: [0, 0.5] });
      best.forEach((k, i) => {
        const x = X + 90 + i * 30;
        this.towerFace(box, k, x, Y + H + 7, 24);
        const z = put(
          this.add
            .zone(x - 13, Y + H - 6, 26, 26)
            .setOrigin(0)
            .setInteractive(),
        );
        z.on('pointerover', () => this.showHint(TOWERS[k].name, x, Y + H - 6, 26));
        z.on('pointerout', () => this.showHint(null));
      });
      H += 26;
    }
    box.addAt(UIK.wood(this, X, Y, W, Math.ceil(H), 12, { rivets: false }, 0), 0);
    this.uiRect('forecast', X, Y, W, H);
    if (fresh) this.enter(box, -8, 260);
  },
  // Advice names only towers this run can build.
  inHand(list) {
    const own = this.dockTypes ? this.dockTypes() : TOWER_ORDER;
    return list.filter((t) => own.includes(t));
  },
  isNew(def, type) {
    return !!(def.newTypes && def.newTypes.includes(type) && type !== 'boss');
  },
  // Shrinks a one-line text until it fits, never below 10 px.
  fitText(t, w) {
    let s = parseFloat(t.style && t.style.fontSize) || 14;
    while ((Number(t.width) || 0) > w && s > 10) t.setFontSize(--s);
    return t;
  },
  foeHint(f) {
    const who = (f.boss && f.boss.name) || (f.elite && f.elite.name) || UIK.foeName(f.type),
      B = f.boss && globalThis.BOSSES && BOSSES[f.boss.id],
      a = this.inHand(B && B.towers ? B.towers.filter((t) => TOWERS[t]) : UIK.foeAnswers(f.type));
    return [
      who,
      (B && B.answer) || UIK.foeText(f.type),
      a.length ? `Good against it: ${a.map((t) => TOWERS[t].name).join(', ')}` : '',
      f.affix && globalThis.AFFIXES && AFFIXES[f.affix]
        ? `Some are ${AFFIXES[f.affix].name.toLowerCase()}: ${AFFIXES[f.affix].text}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  },

  // ---------- a new foe ----------
  // A paper card at the right edge the first time a foe walks in. It waits its turn, leaves by itself, and a click sends it off.
  showFoeCard(type) {
    const P = UIK.PAPER,
      W = 288,
      box = this.late(this.add.container(0, 0).setDepth(728)),
      put = (o) => {
        box.add(o);
        return o;
      },
      txt = (x, y, s, size, o) => put(UIK.text(this, x, y, s, size, o));
    txt(84, 12, 'New foe', 12, { bold: true, color: P.accent });
    this.fitText(txt(84, 26, UIK.foeName(type), 18, { bold: true, color: P.ink }), W - 96);
    const t = txt(84, 50, UIK.foeText(type), 12, { color: P.ink, wrap: W - 98, leading: 1 }),
      y = Math.max(92, 58 + (Number(t.height) || 30)),
      a = this.inHand(UIK.foeAnswers(type)).slice(0, 3);
    if (a.length) txt(14, y + 13, 'Beaten by', 12, { bold: true, color: P.sub, origin: [0, 0.5] });
    let x = 82;
    for (const k of a) {
      this.towerFace(box, k, x + 10, y + 13, 20);
      const n = txt(x + 23, y + 13, TOWERS[k].name, 11, { bold: true, color: P.ink, origin: [0, 0.5] });
      x += 28 + (Number(n.width) || 30);
    }
    const H = y + (a.length ? 32 : 8),
      px = LW - W - 12,
      py = this.foeCardY(px);
    box.addAt(UIK.paper(this, 0, 0, W, H, 12, {}), 0);
    this.foeFace(box, type, 44, 48, 58);
    const z = put(this.add.zone(0, 0, W, H).setOrigin(0).setInteractive({ useHandCursor: true }));
    z.on('pointerdown', () => this.hideFoeCard());
    box.setPosition(px, py);
    this.uiRect('foe', px, py, W, H);
    this.foeCard = { box, px, W, H, py, until: this.time.now + 8000 };
    if (this.tweens && !this.reduced()) {
      box.setX(px + 60).setAlpha(0);
      this.tweens.add({ targets: box, x: px, alpha: 1, duration: 320, ease: 'Cubic.easeOut' });
    }
  },
  // The card stands under the boss bar when the two would meet.
  foeCardY(px) {
    const b = this.bossUI;
    return HUD_H + 6 + (b && b.on && b.X + b.W + 8 > px ? b.h + 32 : 0);
  },
  placeFoeCard() {
    const c = this.foeCard;
    if (!c) return;
    if (c.box.visible === !!this.boonOpen) c.box.setVisible(!this.boonOpen); // out of sight while gifts are on the table
    const y = this.foeCardY(c.px);
    if (y === c.py) return;
    c.py = y;
    this.uiRect('foe', c.px, y, c.W, c.H);
    if (this.tweens && !this.reduced()) this.tweens.add({ targets: c.box, y, duration: 240, ease: 'Cubic.easeOut' });
    else c.box.setY(y);
  },
  hideFoeCard() {
    const c = this.foeCard;
    if (!c) return;
    this.foeCard = null;
    this.uiRect('foe', 0, 0, 0, 0);
    this.drop(c.box, 200, -8);
  },

  // ---------- boss bar ----------
  // Name, health with a notch for every phase, and the spell he is winding up with the time left to answer it.
  buildBossBar(e) {
    const W = Math.round(Math.min(470, Math.max(290, LW - 2 * 276))),
      X = Math.round((LW - W) / 2),
      Y = HUD_H + 2,
      H = 46,
      B = globalThis.BOSSES && e.boss && BOSSES[e.boss.id];
    const box = this.late(this.add.container(0, 0).setDepth(716)),
      put = (o) => {
        box.add(o);
        return o;
      };
    put(UIK.wood(this, X, Y, W, H, 13, { rivets: false, rim: e.boss ? 0xd8683a : 0xc8933f }, 0));
    this.foeFace(box, e.type, X + 25, Y + H / 2, 36, e.boss);
    const name = put(
      UIK.text(this, X + 52, Y + 14, e.title || (B && B.name) || UIK.foeName(e.type), 14, {
        bold: true,
        color: '#ffd9b0',
        origin: [0, 0.5],
      }),
    );
    this.fitText(name, W - 190);
    const hp = put(UIK.text(this, X + W - 14, Y + 14, '', 12, { bold: true, color: UI.sub, origin: [1, 0.5] }));
    const g = put(this.add.graphics()),
      cast = put(UIK.text(this, X + 14, Y + H + 13, '', 13, { bold: true, color: '#ffe0c0', origin: [0, 0.5] })),
      castBack = UIK.wood(this, X, Y + H + 1, W, 27, 9, { rivets: false, rim: 0xd8683a }, 0).setVisible(false),
      cg = put(this.add.graphics());
    box.addAt(castBack, 0);
    box.bringToTop && box.bringToTop(cast);
    let ticks = B ? B.phases.slice(1).map((p) => p.at) : [];
    if (!B && e.boss) ticks = [e.boss.summon && e.boss.summon.at, e.boss.enrage && e.boss.enrage.at].filter(Boolean);
    if (e.boss && e.boss.lesser) ticks = [];
    this.bossUI = { on: true, e, box, g, cg, cast, castBack, hp, ticks, X, Y, W, h: H, key: '', shown: 1, flash: 0 };
    this.uiRect('boss', X, Y, W, H);
    this.enter(box, -14, 300);
    this.layoutToasts();
  },
  // A short word in place of the percentage: a phase begins, a spell is broken.
  bossNote(s) {
    const b = this.bossUI;
    b.note = s;
    b.noteTill = this.gameTime + 2200;
    b.key = '';
  },
  stepBossBar(dt) {
    let b = this.bossUI,
      e = null;
    for (const q of this.enemies)
      if ((q.boss || q.elite) && q.hp > 0 && !q.leaked && q.travel >= 0 && (!e || (q.boss && !e.boss))) e = q;
    if (b && (b.e !== e || this.over)) {
      this.drop(b.box, 260, -10);
      this.bossUI = b = null;
      this.uiRect('boss', 0, 0, 0, 0);
      this.layoutToasts();
    }
    if (!e || this.over) return;
    if (!b) {
      this.buildBossBar(e);
      b = this.bossUI;
    }
    const k = Math.max(0, e.hp / e.maxHp),
      sh = e.shieldMax ? Math.max(0, e.shield / e.shieldMax) : 0,
      x = b.X + 52,
      w = b.W - 66,
      y = b.Y + 25;
    b.shown = Math.max(k, b.shown - (dt / 1000) * 0.22);
    b.flash = Math.max(0, b.flash - dt / 700);
    if (b.note && this.gameTime > b.noteTill) {
      b.note = '';
      b.key = '';
    }
    const key = [Math.round(w * k), Math.round(w * b.shown), Math.round(w * sh), Math.ceil(b.flash * 8)].join();
    if (key !== b.key) {
      b.key = key;
      const g = b.g.clear();
      g.fillStyle(0x0c0704, 0.85).fillRoundedRect(x, y, w, 11, 5);
      if (b.shown > k) g.fillStyle(0xffe0a0, 0.75).fillRoundedRect(x, y, Math.max(8, w * b.shown), 11, 5);
      if (k > 0)
        g.fillStyle(0xb5301f, 1)
          .fillRoundedRect(x, y, Math.max(8, w * k), 11, 5)
          .fillStyle(0xff8a5a, 0.75)
          .fillRoundedRect(x + 2, y + 1.5, Math.max(4, w * k - 4), 3, 1.5);
      if (sh > 0) g.fillStyle(0x7fc0ff, 0.95).fillRoundedRect(x, y + 8, Math.max(4, w * sh), 3, 1.5);
      if (b.flash > 0) g.fillStyle(0xffffff, b.flash * 0.6).fillRoundedRect(x, y, w, 11, 5);
      for (const t of b.ticks)
        g.fillStyle(0x1a0d05, 1)
          .fillRect(x + w * t - 1.5, y - 2, 3, 15)
          .fillStyle(k <= t ? 0x9c8e70 : 0xffd36a, 1)
          .fillRect(x + w * t - 0.75, y - 2, 1.5, 15);
      const s = b.note || Math.ceil(k * 100) + '%';
      if (b.pc !== s) {
        b.pc = s;
        b.hp.setText(s);
      }
    }
    // The spell bar: from td:bossCast, or from the foe's own cast record.
    const c = this.bossCast && this.bossCast.e === e ? this.bossCast : null,
      left = c ? 1 - (this.gameTime - c.at) / c.ms : 0,
      on = left > 0;
    if (on !== b.casting || (on && b.spell !== c.spell)) {
      b.casting = on;
      b.spell = on ? c.spell : '';
      b.castBack.setVisible(on);
      b.cast.setVisible(on);
      if (!on) b.cg.clear();
      this.layoutToasts();
      if (on) {
        const S = globalThis.BOSS_SPELLS && BOSS_SPELLS[c.spell];
        b.cast.setFontSize(13).setText(`${(S && S.name) || UIK.capital(c.spell)}${S && S.text ? ': ' + S.text : ''}`);
        this.fitText(b.cast, b.W - 28);
        if ((Number(b.cast.width) || 0) > b.W - 28)
          b.cast.setFontSize(13).setText((S && S.name) || UIK.capital(c.spell));
      }
    }
    if (on) {
      const cw = Math.round((b.W - 20) * (1 - left));
      if (b.cw !== cw) {
        b.cw = cw;
        b.cg
          .clear()
          .fillStyle(0x0c0704, 0.7)
          .fillRoundedRect(b.X + 10, b.Y + b.h + 24, b.W - 20, 2.5, 1.2)
          .fillStyle(0xff9a4a, 1)
          .fillRoundedRect(b.X + 10, b.Y + b.h + 24, Math.max(3, cw), 2.5, 1.2);
      }
    }
  },

  // ---------- the foe under the mouse ----------
  foeUnder(w) {
    let best = null,
      bd = 1;
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.leaked || e.travel < 0 || e.under || e.veiled > 0.5) continue;
      const x = projX(e.x + (e.w3ox || 0), e.y + (e.w3oy || 0)),
        h = e.w3h ? e.w3h * 0.866 : 40,
        y = projY(e.x + (e.w3ox || 0), e.y + (e.w3oy || 0)) - (h + (e.w3lift || 0) * 0.866) / 2,
        d = Math.max(Math.abs(w.x - x) / Math.max(11, e.def.r * 1.1), Math.abs(w.y - y) / (h / 2 + 5));
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  },
  foeState(e) {
    const n = this.gameTime,
      s = [];
    if (e.stunUntil > n) s.push('stunned');
    if (e.rootUntil > n) s.push('rooted');
    if (e.slowUntil > n) s.push('chilled');
    if (e.burn || (e.burns && e.burns.length)) s.push('burning');
    const p = e.poison && (e.poison.n || e.poison.stacks || e.poison.length || 0);
    if (p) s.push(`poison ${p}`);
    if (e.markUntil > n) s.push('marked');
    if (e.bannerUntil > n) s.push('under a banner');
    if (e.hasteUntil > n) s.push('hasted');
    return s.join(', ');
  },
  stepFoeTip() {
    const w = this.cursorW,
      free =
        w &&
        !(this.time.now < this.tipQuiet) &&
        !this.panState &&
        !this.uiBusy() &&
        !this.building &&
        !this.aimingAt() &&
        !this.overUi;
    this.tipTick = ((this.tipTick || 0) + 1) % 5;
    if (this.tipTick === 0 || (this.tipFoe && !free)) this.tipFoe = free ? this.foeUnder(w) : null;
    const e = this.tipFoe && this.tipFoe.hp > 0 && !this.tipFoe.leaked ? this.tipFoe : null,
      T = this.foeTip;
    if (!e) {
      if (T) {
        this.drop(T.box);
        this.foeTip = null;
      }
      return;
    }
    const state = this.foeState(e),
      hp = `${UIK.short(Math.max(1, e.hp))} / ${UIK.short(e.maxHp)}${e.shield > 0 ? `  +${UIK.short(e.shield)} shield` : ''}`;
    if (!T || T.e !== e || T.state !== state) {
      if (T) this.drop(T.box);
      const P = UIK.PAPER,
        box = this.late(this.add.container(0, 0).setDepth(684)),
        txt = (y, s, size, o) => {
          const t = UIK.text(this, 11, y, s, size, o);
          box.add(t);
          return t;
        };
      const A = e.affix && globalThis.AFFIXES && AFFIXES[e.affix],
        R = UIK.foeResists(e.def),
        rows = [
          txt(
            7,
            `${A ? A.name + ' ' : e.affix ? UIK.capital(e.affix) + ' ' : ''}${e.title || UIK.foeName(e.type)}`,
            13,
            { bold: true, color: P.ink },
          ),
        ],
        life = txt(24, e.shieldMax > 0 || e.shield > 0 ? '888.8k / 888.8k  +88.8k shield' : '888.8k / 888.8k', 12, {
          color: P.sub,
          bold: true,
        });
      let y = 40;
      rows.push(life);
      const add = (s, c) => {
        if (s) {
          const t = txt(y, s, 12, { color: c, wrap: 210 });
          rows.push(t);
          y += (Number(t.height) || 15) + 1;
        }
      };
      add(A && A.text, P.accent);
      add(R.weak.length && 'Weak to ' + R.weak.join(', '), P.good);
      add(R.strong.length && 'Resists ' + R.strong.join(', '), P.bad);
      add(state && UIK.capital(state), P.sub);
      const miss = this.canHit
        ? Object.keys(TOWERS).filter(
            (k) =>
              k !== 'beacon' &&
              !this.canHit({ key: k, def: TOWERS[k], nodes: [], eff: computeStats(TOWERS[k], []) }, e),
          )
        : [];
      add(miss.length && `Out of reach: ${miss.map((k) => TOWERS[k].name).join(', ')}`, P.bad);
      const bw = Math.ceil((Math.max(...rows.map((t) => Number(t.width) || 40)) + 22) / 8) * 8,
        bh = Math.ceil((y + 6) / 4) * 4;
      box.addAt(UIK.paper(this, 0, 0, bw, bh, 9, { frame: false }), 0);
      this.foeTip = { e, box, life, state, w: bw, h: bh, hp: '' };
    }
    const t = this.foeTip,
      at = this.tipAt || (this.tipAt = { x: 0, y: 0, k: 1 });
    if (t.hp !== hp && (this.tipTick === 0 || !t.hp)) {
      t.hp = hp;
      t.life.setText(hp);
    }
    this.uiPoint(projX(e.x + (e.w3ox || 0), e.y + (e.w3oy || 0)), projY(e.x + (e.w3ox || 0), e.y + (e.w3oy || 0)), at);
    let x = at.x + 24 * at.k,
      y = at.y - t.h - 10;
    if (x + t.w > LW - 8) x = at.x - 24 * at.k - t.w;
    y = Phaser.Math.Clamp(y, HUD_H + 6, this.dock.y - t.h - 8);
    t.box.setPosition(Math.round(x * PX) / PX, Math.round(y * PX) / PX);
  },

  stepWaveUI(dt) {
    if (this.settling > 0) this.settling--;
    if (!(this.settling > 3)) this.refreshForecast();
    if (this.fcBox) {
      // the upgrade panel may lie over the forecast: then it steps aside
      const f = this.uiRects.forecast,
        t = this.tp && this.tp.tower ? this.uiRects.tower : null,
        show = !this.boonOpen && !(t && f && t.x < f.x + f.w && t.y < f.y + f.h);
      if (this.fcBox.visible !== show) this.fcBox.setVisible(show);
      if (f) f.off = !show; // and its corner of the map takes clicks again
    }
    this.stepBossBar(dt);
    this.placeFoeCard();
    this.stepFoeTip();
    if (this.foeCard && (this.time.now > this.foeCard.until || this.over)) this.hideFoeCard();
    if (
      !this.foeCard &&
      this.foeQueue &&
      this.foeQueue.length &&
      !this.uiBusy() &&
      !(this.tp && this.tp.tower && LW < 1000)
    )
      this.showFoeCard(this.foeQueue.shift());
  },
});
