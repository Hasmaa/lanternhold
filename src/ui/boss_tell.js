// What the player can do about a boss's attack, shown where he looks: over the boss, while he winds up, a medal for every
// thing that breaks the attack, a ring that runs out, and a pip for every tower that still has to hit him. The ability
// buttons that would break it light up. Towers in the Briar Queen's roots carry a button that cuts them free.
// Broken, he is staggered: the medal bursts, and a gold ring shows how long he takes more damage. The rules are in bosses.js.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js).
'use strict';

UIK.ICONS.cut = (x, ink) => {
  x.strokeStyle = x.fillStyle = ink;
  x.lineWidth = 2.6;
  x.lineCap = 'round';
  for (const s of [-1, 1]) {
    x.beginPath();
    x.moveTo(-1.6 * s, 2);
    x.lineTo(5.2 * s, -10);
    x.stroke();
    x.beginPath();
    x.arc(-4.6 * s, 6.4, 3.4, 0, 7);
    x.stroke();
  }
};
const TELL_TONE = {
  flame: 0xc2461c,
  frost: 0x2f7fb8,
  bolt: 0xa8841c,
  cut: 0x4f8a2c,
  dawn: 0xb8801c,
  meteor: 0xb8401c,
  lantern: 0xa8701c,
};
const TELL = { one: 42, many: 34, held: 36 }; // sizes of the medals
const medalPic = (scene, icon, d) => UIK.medal(scene, icon, d, TELL_TONE[icon] || 0x4a2f1c);

Object.assign(IsoGame.prototype, {
  initBossTell() {
    this.tellUI = null;
    this.cutMarks = new Map();
    this.listen('td:waveStart', ({ def }) => {
      if (!def || !def.boss) return;
      // Its pictures are painted now, one at a time, long before he comes.
      const id = def.boss.id,
        todo = [];
      for (const k of [id, ...BOSSES[id].phases.flatMap((p) => Object.keys(p.spells))])
        if (BREAKS[k])
          for (const i of BREAKS[k].icons) todo.push([i, BREAKS[k].icons.length > 1 ? TELL.many : TELL.one]);
      if (BREAKS[id].hands) todo.push(['cut', TELL.held]);
      todo.forEach((q, i) => this.time.delayedCall(700 + 130 * i, () => !this.over && medalPic(this, ...q)));
      if (this.warmth || this.live)
        this.warmth = (this.warmth || []).concat([
          [def.boss.name, 'iron'],
          ['Boss beaten!', 'gold'],
        ]);
    });
    this.listen('td:bossSpawn', ({ e }) => {
      const id = e.boss && e.boss.id,
        card = this.foeCard;
      if (card) {
        // a card that has hardly been read comes back when he is gone
        if (card.until - this.time.now > 4000) this.foeQueue.unshift(card.type);
        this.hideFoeCard();
      }
      if (!BREAKS[id] || !this.live) return;
      this.showCard(e.boss.name, handWords(BREAKS[id].intro), { look: 'iron', foe: id, hold: 3000, color: '#ffd0a8' });
    });
    this.listen('td:bossCast', (p) => {
      if (p.answer) this.openTell(p);
    });
    this.listen('td:bossAnswer', ({ e, n }) => {
      const T = this.tellUI;
      if (!T || T.e !== e) return;
      T.key = '';
      T.beat = 1;
      T.lit = n;
    });
    this.listen('td:cut', ({ e }) => {
      const T = this.tellUI;
      if (!T || !e || T.e !== e) return;
      T.key = '';
      T.beat = 1;
      T.lit++;
    });
    this.listen('td:bossSpell', (p) => {
      const T = this.tellUI;
      if (T && T.e === p.e && !p.broken) this.closeTell();
    });
    this.listen('td:bossBreak', ({ e, ms }) => {
      this.closeTell(true);
      this.stagger = { e, at: this.gameTime, ms };
      if (this.bossUI && this.bossUI.e === e) this.bossUI.flash = 1;
    });
    this.listen('td:bossDeath', ({ e }) => {
      this.closeTell();
      const lost = e.broken || 0;
      this.bossFell = {
        at: this.time.now,
        name: e.title,
        text: lost ? `${lost} ${lost > 1 ? 'attacks' : 'attack'} broken` : '',
      };
      if (this.live) this.showCard('Boss beaten!', this.bossWords(), { hold: 2300, k: 0.8, color: UI.accent });
    });
  },
  bossWords() {
    const f = this.bossFell;
    return [f.name, f.text].filter(Boolean).join('  ·  ');
  },

  openTell({ e, ms, answer, need, targets }) {
    this.closeTell();
    // Over the Briar Queen only the pips: the medals to press are on the towers.
    const box = this.late(this.add.container(0, 0).setDepth(687)),
      icons = answer.hands ? [] : answer.icons,
      d = answer.hands ? 14 : icons.length > 1 ? TELL.many : TELL.one,
      wide = answer.hands ? (targets.length - 1) * 13 : (icons.length - 1) * (d + 4),
      g = this.add.graphics();
    box.add(g);
    icons.forEach((k, i) =>
      box.add(this.add.image(i * (d + 4) - wide / 2, 0, medalPic(this, k, d)).setScale(1 / (1.5 * PX))),
    );
    this.tellUI = {
      e,
      box,
      g,
      d,
      wide,
      ms,
      at: this.gameTime,
      pips: answer.hands ? targets.length : need,
      lit: 0,
      key: '',
      beat: 1,
      p: { x: 0, y: 0, k: 1 },
      casts: answer.casts,
      inside: !!answer.hands,
    };
  },
  // broken: the medal bursts upwards; otherwise it sinks away.
  closeTell(broken) {
    const T = this.tellUI;
    this.tellUI = null;
    if (!T || !T.box.active) return;
    if (!broken || !this.tweens || this.reduced()) {
      this.drop(T.box, 160, broken ? -12 : 14);
      return;
    }
    T.g.clear();
    this.tweens.add({
      targets: T.box,
      scale: 1.7,
      alpha: 0,
      duration: 300,
      ease: 'Cubic.easeOut',
      onComplete: () => T.box.destroy(),
    });
  },

  // The ability buttons that would break the spell he is winding up now.
  tellCalls(kind) {
    const T = this.tellUI;
    return !!T && T.casts.includes(kind);
  },

  // Once a frame, after the boss bar.
  stepBossTell(dt) {
    let T = this.tellUI;
    if (T && !T.box.active && T.e.cast) {
      // The window changed size in the middle of it: the same again in the new layout.
      const { at, ms, lit } = T;
      this.openTell({ e: T.e, ...T.e.cast, ms });
      T = Object.assign(this.tellUI, { at, lit });
    }
    if (T && (T.e.hp <= 0 || T.e.leaked || !T.e.cast || this.over)) this.closeTell();
    else if (T) {
      const e = T.e,
        x = e.x + (e.w3ox || 0),
        y = e.y + (e.w3oy || 0),
        b = this.bossUI,
        half = T.wide / 2 + T.d / 2 + 14,
        tall = e.w3h ? e.w3h * 0.866 : 60,
        foot = T.d / 2 + (T.inside ? 0 : 21); // the pips hang under the plate
      this.uiPoint(projX(x, y), projY(x, y) - tall, T.p);
      const top = HUD_H + (b && b.on && T.p.x + half > b.X && T.p.x - half < b.X + b.W ? 112 : 40);
      T.beat = Math.max(0, T.beat - dt / 220);
      const hurry = Math.max(0, (this.gameTime - T.at) / T.ms - 0.6),
        beat = this.reduced()
          ? 1
          : 1 + 0.2 * T.beat + 0.05 * Math.sin(this.time.now / (90 - 40 * hurry)) * (0.4 + hurry * 2);
      // Over his head; under the boss bar there is no room for that, so there it stands beside him.
      let tx = T.p.x,
        ty = T.p.y - foot - 17; // crowns and horns reach over e.w3h
      if (ty < top) {
        const out = tall * 0.5 * T.p.k + half,
          side = tx + out + half < LW ? 1 : -1;
        T.side = T.side || side;
        tx += T.side * out;
        ty = T.p.y + tall * 0.45 * T.p.k;
      } else T.side = 0;
      T.box
        .setPosition(
          Phaser.Math.Clamp(tx, half, LW - half),
          Phaser.Math.Clamp(ty, top, Math.max(top, this.dock.y - 60)),
        )
        .setScale(beat);
      const left = Phaser.Math.Clamp(1 - (this.gameTime - T.at) / T.ms, 0, 1),
        key = Math.round(left * 90) + '|' + T.lit;
      if (key !== T.key) {
        T.key = key;
        this.drawTell(T, left);
      }
    }
    this.stepCutMarks();
  },
  // A dark plate, the time left as a line that runs round it, and the pips below.
  drawTell(T, left) {
    const g = T.g.clear(),
      r = T.d / 2 + 6,
      w = T.wide,
      long = 2 * w + 2 * Math.PI * r;
    g.fillStyle(0x140a05, 0.78).fillRoundedRect(-w / 2 - r, -r, w + 2 * r, 2 * r, r);
    // the way round, from the top middle: right, half circle, bottom, half circle, back
    const at = (s) => {
      const arc = Math.PI * r;
      if (s < w / 2) return [s, -r];
      s -= w / 2;
      if (s < arc) return [w / 2 + r * Math.sin(s / r), -r * Math.cos(s / r)];
      s -= arc;
      if (s < w) return [w / 2 - s, r];
      s -= w;
      if (s < arc) return [-w / 2 - r * Math.sin(s / r), r * Math.cos(s / r)];
      return [-w / 2 + s - arc, -r];
    };
    g.lineStyle(4, left > 0.35 ? 0xffd36a : 0xff6a3a, 1).beginPath();
    const n = Math.max(2, Math.ceil(56 * left));
    for (let i = 0; i <= n; i++) {
      const [x, y] = at(long * left * (i / n));
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.strokePath();
    for (let i = 0; i < T.pips; i++) {
      const x = (i - (T.pips - 1) / 2) * 13,
        on = i < T.lit,
        y = T.inside ? 0 : r + 9;
      g.fillStyle(0x140a05, 0.9).fillCircle(x, y, 6);
      g.fillStyle(on ? 0xffd34d : 0x6a5038, 1).fillCircle(x, y, on ? 4.6 : 3.4);
    }
  },

  // A button on every tower that roots hold, or will hold: a press cuts them (cutRoots).
  stepCutMarks() {
    const marks = this.cutMarks,
      now = this.gameTime,
      c = this.tellUI && this.tellUI.e.cast,
      held = c && c.answer && c.answer.hands ? c : null;
    if (!held && !marks.size && !this.towers.some((t) => t.quiet === 'root' && t.silencedUntil > now)) return;
    for (const t of this.towers) {
      const on =
        !this.over &&
        ((t.quiet === 'root' && t.silencedUntil > now) || (held && held.targets.includes(t) && !held.cut.includes(t)));
      let m = marks.get(t);
      if (!on) {
        if (m) this.dropCutMark(t, m);
        continue;
      }
      if (!m || !m.box.active) marks.set(t, (m = this.makeCutMark(t))); // a new window size takes the old one away
      const p = proj(t.x, t.y),
        up = W3.on && W3.towerHeight ? W3.towerHeight(t.key, t.nodes) * 0.5 * TDSettings.get('towerSize') : 24;
      this.uiPoint(p.sx, p.sy - up, m.at);
      m.box.setVisible(!this.uiBusy()).setScale(this.reduced() ? 1 : 1 + 0.08 * Math.sin(this.time.now / 110 + t.c));
    }
    for (const [t, m] of marks) if (!this.towers.includes(t)) this.dropCutMark(t, m);
    this.spreadCutMarks();
  },
  // Towers stand close together, and she stands among them: the buttons move apart until each can be pressed by itself and
  // none covers her. One that had to move keeps a line to its tower.
  spreadCutMarks() {
    const all = [...this.cutMarks.values()],
      gap = TELL.held * (UPRIGHT ? 0.78 : 1) + 7,
      q = this.enemies.find((e) => e.boss && e.hp > 0 && e.boss.id === 'briar');
    for (const m of all) {
      m.x = m.at.x;
      m.y = m.at.y;
    }
    const push = (m, x, y, min, k, i) => {
      let dx = m.x - x,
        dy = m.y - y,
        d = Math.hypot(dx, dy);
      if (d >= min) return 0;
      if (d < 1) [dx, dy, d] = [Math.cos(i * 2.4), Math.sin(i * 2.4), 1];
      const s = ((min - d) / d) * k;
      m.x += dx * s;
      m.y += dy * s;
      return s;
    };
    if (q) this.uiPoint(projX(q.x, q.y), projY(q.x, q.y) - (q.w3h || 60) * 0.45, (this.cutHer = this.cutHer || {}));
    for (let n = 0; n < 12; n++)
      all.forEach((m, i) => {
        if (q) push(m, this.cutHer.x, this.cutHer.y, (q.w3h || 60) * 0.42 * (this.cutHer.k || 1) + gap / 2, 0.6, i);
        for (let j = 0; j < i; j++) {
          const o = all[j],
            x = m.x,
            y = m.y;
          if (push(m, o.x, o.y, gap, 0.5, i)) push(o, x, y, gap, 0.5, i + 1.3);
        }
      });
    for (const m of all) {
      const k = m.dx === undefined ? 1 : 0.2; // they glide, so a small change never makes one jump
      m.dx = (m.dx || 0) + (m.x - m.at.x - (m.dx || 0)) * k;
      m.dy = (m.dy || 0) + (m.y - m.at.y - (m.dy || 0)) * k;
      m.box.setPosition(m.at.x + m.dx, m.at.y + m.dy);
      const l = m.line.clear();
      if (Math.hypot(m.dx, m.dy) > gap * 0.6)
        for (const [w, c] of [
          [5, 0x140a05],
          [2, 0xbfe08a],
        ])
          l.lineStyle(w, c, 0.9).lineBetween(0, 0, -m.dx, -m.dy);
    }
  },
  makeCutMark(t) {
    const box = this.late(this.add.container(0, 0).setDepth(686)),
      zone = this.add.zone(0, 0, 54, 54).setInteractive({ useHandCursor: true });
    const line = this.add.graphics();
    box.add([
      line,
      this.add.image(0, 0, medalPic(this, 'cut', TELL.held)).setScale((UPRIGHT ? 0.78 : 1) / (1.5 * PX)),
      zone,
    ]);
    zone.on('pointerdown', (p) => {
      if (!this.uiBusy()) this.cutRoots(this.cutMarkAt(p.x / PX, p.y / PX) || t);
    });
    return { box, line, at: { x: 0, y: 0, k: 1 } };
  },
  // The places that take a press are larger than the pictures and overlap: the nearest button is the one that was meant.
  cutMarkAt(x, y) {
    let best = null,
      top = Infinity;
    for (const [t, m] of this.cutMarks) {
      const d = Math.hypot(m.box.x - x, m.box.y - y);
      if (d < top) [top, best] = [d, t];
    }
    return best;
  },
  dropCutMark(t, m) {
    this.cutMarks.delete(t);
    if (m.box.active) this.drop(m.box, 160, -10);
  },
});
