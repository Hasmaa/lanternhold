// Boon UI: the choice of a gift at the turn of a season, and the row of medals for the gifts already held.
// The rules (boons.js) emit td:boonOffer { boons } and hold the game still (game.choosing) until game.takeBoon(id).
// this.boonUI = true tells them that the player chooses here. A page that plays itself picks a card after a moment.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const BOON_LOOK = {
  common: { name: 'Gift', rim: 0xb98a4a, enamel: 0x5a3a20, ribbon: 0x8a5a2a },
  rare: { name: 'Rare gift', rim: 0x4f9fe0, enamel: 0x1f4a7a, ribbon: 0x2f6fb0 },
  fabled: { name: 'Fabled gift', rim: 0xb07cf5, enamel: 0x4a2a86, ribbon: 0x7a42c8 },
};
const CARD_WINDOW = 122; // of an upright card: the height of that window
const CARD_SIDE = 128; // of a wide card: the window behind the medal
const DIGIT_KEYS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'];

// A gift held, in words: its name, what it does and what it has done so far.
function boonSays(g, b, gap) {
  const did = g.giftTally ? g.giftTally(b.id) : '';
  return `${b.name || UIK.capital(b.id)}${gap}${b.text || ''}${did ? `${gap === '\n' ? '\nSo far: ' : ' So far: '}${did}` : ''}`;
}

Object.assign(IsoGame.prototype, {
  buildBoonRow() {
    this.boonRow = null;
    this.boonRowKey = '';
    this.boonOpen = null;
    if (!this.boonHooked) {
      // once per run; listen() lets go of it at the end
      this.boonHooked = true;
      this.boonUI = typeof document !== 'undefined' && !!document.body; // no page (tests): the rules pick
      this.events.once('shutdown', () => {
        this.boonHooked = false;
        this.boonOpen = null;
      });
      this.listen('td:boon', (p) => {
        const o = this.boonOpen;
        if (o && !o.done && p && p.boon) this.closeBoons(o.boons.findIndex((b) => b.id === p.boon.id));
      }); // taken by someone else (the demo)
      this.listen('td:boonOffer', (p) => {
        if (!p || !p.boons || !p.boons.length) return;
        const fell = this.bossFell && this.time.now - this.bossFell.at < 1500;
        if (!fell) return this.openBoons(p.boons);
        // A boss has just fallen: his end is seen first.
        this.time.delayedCall(1500, () => {
          if (this.choosing === p.boons && !this.boonOpen && !this.over) this.openBoons(p.boons);
        });
      });
    }
    DIGIT_KEYS.forEach((k, i) =>
      this.input.keyboard.on('keydown-' + k, () => {
        if (this.boonOpen) this.pickBoon(i);
      }),
    );
  },

  // Upright the cards lie one under another, each with its medal at the left.
  boonSize(n) {
    const gap = UPRIGHT ? 12 : 18;
    return {
      gap,
      w: UPRIGHT ? LW - 28 : Math.round(Math.min(226, (LW - 40 - gap * (n - 1)) / n)),
      h: UPRIGHT ? Math.min(164, Math.floor((LH - 260 - gap * (n - 1)) / n)) : 304,
    };
  },
  // The empty cards, painted before the first gift is offered.
  boonPictures() {
    const { w, h } = this.boonSize(3);
    return Object.keys(BOON_LOOK).map((r) => () => this.boonSkin(w, h, r, false));
  },

  // The ceremony: the light dims, a title, and the cards turn over one after another. now: without the motion (a new window size).
  openBoons(boons, now = false) {
    if (this.boonOpen) this.closeBoons(-1, true);
    this.showHint(null);
    this.hideBanner?.(true);
    this.cancelAim();
    this.disarmBuild();
    if (this.bossGone && this.bossGone.active) {
      // the bar of a boss or chief who has just fallen does not fade under the gifts
      this.tweens.killTweensOf(this.bossGone);
      this.drop(this.bossGone);
    }
    this.bossGone = null;
    if (this.selTower) {
      this.selTower = null;
      this.refreshPanel();
    }
    const n = boons.length,
      { w, h, gap } = this.boonSize(n),
      all = UPRIGHT ? h * n + gap * (n - 1) : h,
      X = UPRIGHT ? 14 : Math.round((LW - w * n - gap * (n - 1)) / 2),
      low = LH - all - (this.boonRerolls > 0 ? 64 : 10), // the lowest place that leaves room for the button under the cards
      Y = Math.max(UPRIGHT ? Math.min(208, low) : 0, Math.round(LH / 2 - all / 2 + 34)); // upright the title stays under the bar
    const shade = this.late(UIK.scrim(this, 'modal').setDepth(780).setInteractive()),
      head = this.late(this.add.container(0, 0).setDepth(781));
    shade.on('pointerdown', (p, lx, ly, ev) => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    });
    const title = UIK.text(this, LW / 2, Y - (UPRIGHT ? 86 : LH < 600 ? 66 : 74), 'Choose a gift', 34, {
      bold: true,
      color: UI.accent,
      origin: 0.5,
    }).setShadow(0, 3, 'rgba(30,12,0,0.9)', 8 * PX);
    head.add([
      title,
      UIK.text(
        this,
        LW / 2,
        Y - (LH < 600 ? 35 : 38),
        `This season is over. Pick one gift.${UPRIGHT ? '\n' : ' '}It lasts until the end of the run.`,
        15,
        { origin: 0.5, align: 'center' },
      ).setShadow(0, 2, 'rgba(20,8,0,0.9)', 5 * PX),
    ]);
    const still = now || this.reduced() || !this.tweens,
      cards = [],
      lay = (b, i) =>
        (cards[i] = UPRIGHT
          ? this.boonCard(b, i, LW / 2, Y + i * (h + gap) + h / 2, w, h)
          : this.boonCard(b, i, X + i * (w + gap) + w / 2, Y + h / 2, w, h));
    if (still) boons.forEach(lay);
    // A perk may let the player draw again.
    if (this.boonRerolls > 0 && this.rerollBoons)
      this.makeButton(
        LW / 2 - 84,
        Y + all + 14,
        `Draw again (${this.boonRerolls})`,
        () => {
          if (this.boonOpen && !this.boonOpen.done) this.rerollBoons();
        },
        0,
        { w: 168, h: UPRIGHT ? 46 : 36, size: 14, icon: 'auto', iconSize: 16, parent: head },
      );
    this.boonOpen = { boons, shade, head, cards, at: this.time.now, done: false };
    if (now && this.boonPay) this.tellPay(this.boonPay);
    else this.boonPay = null;
    this.uiRect('modal', 0, 0, LW, LH);
    if (!still) {
      shade.setAlpha(0);
      this.tweens.add({ targets: shade, alpha: 1, duration: 320 });
      this.enter(head, -14, 420);
      const open = this.boonOpen,
        turn = (b, i) => {
          if (this.boonOpen !== open || open.done) return;
          const c = lay(b, i);
          c.box.setAlpha(0).setScale(0.02, 0.94);
          c.box.y += 26;
          this.tweens.add({
            targets: c.box,
            alpha: 1,
            scaleX: 1,
            scaleY: 1,
            y: c.y,
            duration: 420,
            delay: 240 + i * 150,
            ease: 'Back.easeOut',
            easeParams: [1.15],
          });
        };
      // One piece a frame: a medal, a card, the next medal. The cards turn over later than that anyway.
      boons.forEach((b, i) =>
        this.deal.push(
          () => this.boonMedal(b),
          () => turn(b, i),
        ),
      );
    }
    const D = this.demo; // the page plays itself: it takes the first card
    if (
      !this.demoPick &&
      ((D && D.on) ||
        (typeof location !== 'undefined' && /autoplay/.test(location.search) && !/boonwait/.test(location.search)))
    )
      this.time.delayedCall(2600, () => {
        if (this.boonOpen && this.boonOpen.boons === boons) this.pickBoon(0);
      });
  },

  // What the wave paid stands over the title: the big letters would lie under the cards. On a phone on its side the buttons are up
  // there, so it stands below.
  tellPay(text) {
    const o = this.boonOpen,
      title = o.head.list[0];
    this.boonPay = text;
    o.head.add(
      UIK.text(this, LW / 2, title.y + (LH < 600 ? 49 : -38), text, 16, { bold: true, origin: 0.5 }).setShadow(
        0,
        2,
        'rgba(20,8,0,0.9)',
        5 * PX,
      ),
    );
  },

  boonMedal(b) {
    return UIK.medal(this, UIK.boonIcon(b), 86, (BOON_LOOK[b.rarity] || BOON_LOOK.common).enamel);
  },
  boonSkin(w, h, rarity, hot) {
    const L = BOON_LOOK[rarity] || BOON_LOOK.common,
      wide = w > h,
      side = CARD_SIDE;
    return UIK.bake(this, ['uiboon', w, h, rarity || 'common', hot ? 1 : 0].join('_'), w + 48, h + 48, (c) => {
      const o = 24;
      if (hot) {
        c.save();
        c.shadowColor = UIK.rgba(shade(L.rim, 0.3), 1);
        c.shadowBlur = 20 * PX;
        c.fillStyle = '#20140b';
        UIK.rr(c, o, o, w, h, 16);
        c.fill();
        c.restore();
      }
      UIK.woodPaint(c, o, o, w, h, 16, { alpha: 1, rim: L.rim });
      UIK.paperPaint(c, o + 11, o + 11, w - 22, h - 22, 10, { shadow: false });
      // The window behind the medal, with rays.
      const cx = wide ? o + 11 + side / 2 : o + w / 2,
        cy = wide ? o + h / 2 - 8 : o + 11 + CARD_WINDOW / 2 - 4;
      c.save();
      UIK.rr(c, o + 11, o + 11, wide ? side : w - 22, wide ? h - 22 : CARD_WINDOW, 10);
      c.clip();
      c.fillStyle = UIK.rad(c, cx, cy, wide ? h * 0.7 : w * 0.62, [
        [0, UIK.rgba(shade(L.rim, 0.5), 0.95)],
        [0.6, UIK.rgba(L.rim, 0.55)],
        [1, UIK.rgba(shade(L.rim, -0.35), 0.75)],
      ]);
      c.fillRect(o, o, w, wide ? h : 160);
      c.translate(cx, cy);
      for (let k = 0; k < 16; k++) {
        c.rotate(Math.PI / 8);
        c.fillStyle = 'rgba(255,246,214,0.17)';
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(-13, -190);
        c.lineTo(13, -190);
        c.fill();
      }
      c.restore();
      c.strokeStyle = 'rgba(90,52,18,0.6)';
      c.lineWidth = 1.4;
      c.beginPath();
      if (wide) {
        c.moveTo(o + 11 + side, o + 12);
        c.lineTo(o + 11 + side, o + h - 12);
      } else {
        c.moveTo(o + 12, o + 11 + CARD_WINDOW);
        c.lineTo(o + w - 12, o + 11 + CARD_WINDOW);
      }
      c.stroke();
      c.translate(0, wide ? h - 180 : CARD_WINDOW - 142); // the ribbon lies at the foot of the window
      // Ribbon with the rarity.
      c.fillStyle = UIK.lin(c, o + 142, o + 164, [
        [0, UIK.rgba(shade(L.ribbon, 0.2))],
        [1, UIK.rgba(shade(L.ribbon, -0.25))],
      ]);
      c.beginPath();
      c.moveTo(cx - 58, o + 142);
      c.lineTo(cx + 58, o + 142);
      c.lineTo(cx + 50, o + 153);
      c.lineTo(cx + 58, o + 164);
      c.lineTo(cx - 58, o + 164);
      c.lineTo(cx - 50, o + 153);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(255,240,205,0.45)';
      c.lineWidth = 1;
      c.stroke();
    });
  },
  boonCard(b, i, x, y, w, h) {
    const L = BOON_LOOK[b.rarity] || BOON_LOOK.common,
      P = UIK.PAPER,
      box = this.late(this.add.container(x, y).setDepth(782)),
      l = -w / 2,
      t = -h / 2,
      wide = w > h,
      side = CARD_SIDE,
      card = { box, x, y, b, hover: false };
    const key = (hot) => this.boonSkin(w, h, b.rarity, hot);
    const back = this.add.image(0, 0, key(false)).setScale(1 / PX),
      medal = this.add
        .image(wide ? l + 11 + side / 2 : 0, wide ? -9 : t + 6 + CARD_WINDOW / 2, this.boonMedal(b))
        .setScale(1 / (1.5 * PX));
    const name = UIK.text(this, 0, t + CARD_WINDOW + 40, b.name || UIK.capital(b.id), 19, {
      bold: true,
      color: P.ink,
      origin: 0.5,
    });
    if (wide) name.setOrigin(0, 0.5).setPosition(l + side + 26, t + 30);
    this.fitText(name, wide ? w - side - 44 : w - 34);
    const text = UIK.text(this, 0, t + CARD_WINDOW + 56, b.text || '', 14, {
      color: '#5a3c1e',
      origin: [0.5, 0],
      wrap: wide ? w - side - 44 : w - 42,
      align: wide ? 'left' : 'center',
      leading: 2,
    }).setPadding(0, 0, 0, 4); // room for the tails of the last line
    if (wide) text.setOrigin(0, 0).setPosition(l + side + 26, t + 45);
    for (let s = 13; (Number(text.height) || 0) > (wide ? 54 : 58) && s >= 11; s--) text.setFontSize(s);
    const cap = UIK.key(this, wide ? 0 : l + 30, wide ? h / 2 - 32 : t + 30, String(i + 1), 0),
      zone = this.add.zone(l, t, w, h).setOrigin(0).setInteractive({ useHandCursor: true });
    if (noKeys()) for (const o of [cap.img, cap.text]) o.setVisible(false);
    box.add([
      back,
      medal,
      UIK.text(this, wide ? l + 11 + side / 2 : 0, wide ? h / 2 - 27 : t + 11 + CARD_WINDOW, L.name, 12, {
        bold: true,
        origin: 0.5,
      }),
      name,
      text,
      cap.img,
      cap.text,
    ]);
    this.boonFoot(box, b, wide ? l + side + 26 : null, wide ? h / 2 - 50 : h / 2 - 54, wide ? w - side - 44 : w - 34);
    box.add(zone);
    const hot = (on) => {
      if (card.hover === on || !this.boonOpen || this.boonOpen.done) return; // a card on its way out no longer answers
      card.hover = on;
      back.setTexture(key(on));
      if (this.tweens && !this.reduced() && this.time.now - this.boonOpen.at > 900)
        this.tweens.add({
          targets: box,
          y: y - (on ? 9 : 0),
          scale: on ? 1.03 : 1,
          duration: 140,
          ease: 'Cubic.easeOut',
        });
    };
    zone.on('pointerover', () => hot(true));
    zone.on('pointerout', () => hot(false));
    zone.on('pointerdown', (p, lx, ly, ev) => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      this.pickBoon(i);
    });
    return card;
  },

  // The foot of a card: the player's towers it works on now, and what they have that goes well with it. x: the left edge, or
  // null to stand in the middle of the card.
  boonFoot(box, b, x, y, w) {
    const n = {},
      D = 24;
    for (const t of this.boonTouches(b)) n[t.key] = (n[t.key] || 0) + 1;
    const keys = TOWER_ORDER.filter((k) => n[k]),
      parts = [];
    let at = 0;
    const word = UIK.text(this, 0, y, 'For your', 12, { color: UIK.PAPER.sub, origin: [0, 0.5] });
    if (keys.length) {
      parts.push([word, 0]);
      at = (Number(word.width) || 18) + 6;
    } else word.destroy();
    for (const k of keys) {
      parts.push([this.towerFace(box, k, 0, y, D), at + D / 2]);
      at += D + 1;
      if (n[k] > 1) {
        const c = UIK.text(this, 0, y, 'x' + n[k], 12, { bold: true, color: UIK.PAPER.ink, origin: [0, 0.5] });
        parts.push([c, at + 1]);
        at += (Number(c.width) || 8) + 3;
      }
      at += 3;
    }
    if (keys.length && at > w) {
      // many kinds of towers: the pictures say it without the words
      const start = parts[1][1];
      parts.shift();
      word.destroy();
      for (const o of parts) o[1] -= start - D / 2;
      at -= start - D / 2;
    }
    const x0 = x === null ? -at / 2 : x,
      k = Math.min(1, w / Math.max(1, at));
    for (const [o, dx] of parts) {
      o.x = x0 + dx * k;
      if (o !== word) box.add(o);
    }
    if (parts.length && parts[0][0] === word) box.add(word);
    const mate = this.boonPartner(b);
    if (!mate) return;
    const line = UIK.text(this, x === null ? 0 : x, y + 23, `Works with your ${mate}`, 12, {
      bold: true,
      color: '#2f7a2a',
      origin: x === null ? 0.5 : [0, 0.5],
    });
    this.fitText(line, w);
    box.add(line);
  },

  pickBoon(i) {
    const o = this.boonOpen;
    if (!o || o.done || !o.boons[i] || this.time.now - o.at < 450) return; // the key that closed something else does not choose
    o.done = true;
    this.busyAt = this.giftAt = this.time.now; // the same key press must not also pick a tower
    const id = o.boons[i].id;
    this.closeBoons(i);
    this.takeBoon?.(id);
    this.refreshHud();
    this.refreshPanel();
  },
  // The chosen card shrinks into the row of medals, the others sink away.
  closeBoons(pick, now = false) {
    const o = this.boonOpen;
    if (!o) return;
    this.boonOpen = null;
    this.uiRect('modal', 0, 0, 0, 0);
    const ms = now || this.reduced() ? 0 : 1;
    this.drop(o.shade, 300 * ms);
    this.drop(o.head, 200 * ms, -10);
    o.cards.forEach((c, i) => {
      if (i !== pick || !ms || !this.tweens) {
        this.drop(c.box, 240 * ms, 40);
        return;
      }
      const n = (this.boons && this.boons.length) || 0,
        x = 28 + Math.min(n, 5) * 32;
      this.tweens.killTweensOf(c.box);
      this.giftFlies = this.time.now + 700; // a bubble or a lesson waits until it has landed (story_ui.js, coach.js)
      this.tweens.add({ targets: c.box, scale: 1.07, duration: 150, ease: 'Cubic.easeOut' });
      this.tweens.add({
        targets: c.box,
        x,
        y: this.dock.y - 24,
        scale: 0.08,
        alpha: 0.4,
        delay: 230,
        duration: 420,
        ease: 'Cubic.easeIn',
        onComplete: () => this.drop(c.box),
      });
    });
  },

  // Medals of the gifts held, above the dock at the left. A new one pops.
  refreshBoonRow() {
    const L = this.boons || [],
      key = L.length ? L.map((b) => b.id).join() : '';
    if (key === this.boonRowKey) return;
    const grew = key.length > this.boonRowKey.length && this.boonRowKey !== undefined;
    this.boonRowKey = key;
    if (this.boonRow) {
      this.drop(this.boonRow);
      this.boonRow = null;
    }
    this.uiRect('boons', 0, 0, 0, 0);
    if (!L.length) return;
    this.boonPins = {};
    const box = (this.boonRow = this.late(this.add.container(0, 0).setDepth(686))),
      y = this.dock.y - 24,
      max = 6,
      show = L.length > max ? L.slice(0, max - 1) : L;
    show.forEach((b, i) => {
      const x = 28 + i * 32,
        look = BOON_LOOK[b.rarity] || BOON_LOOK.common,
        im = this.add.image(x, y, UIK.medal(this, UIK.boonIcon(b), 28, look.enamel)).setScale(1 / (1.5 * PX)),
        z = this.add
          .zone(x - 16, y - 16, 32, 32)
          .setOrigin(0)
          .setInteractive();
      z.on('pointerover', () => {
        im.setScale(1.14 / (1.5 * PX));
        this.showHint(boonSays(this, b, '\n'), 12, y - 16, 32, true);
      });
      z.on('pointerout', () => {
        im.setScale(1 / (1.5 * PX));
        this.showHint(null);
      });
      box.add([im, z]);
      this.boonPins[b.id] = { im, x, y, seen: this.giftSeen && this.giftSeen[b.id], at: -1e9 };
      if (grew && i === L.length - 1 && this.tweens && !this.reduced()) {
        im.setScale(0.2 / PX);
        this.tweens.add({ targets: im, scale: 1 / (1.5 * PX), delay: 560, duration: 380, ease: 'Back.easeOut' });
      }
    });
    if (show.length < L.length) {
      const x = 28 + show.length * 32,
        z = this.add
          .zone(x - 16, y - 16, 32, 32)
          .setOrigin(0)
          .setInteractive(),
        rest = L.slice(show.length);
      z.on('pointerover', () =>
        this.showHint(
          `${rest.length} more\n${rest.map((b) => boonSays(this, b, ': ')).join('\n')}`,
          12,
          y - 16,
          32,
          true,
        ),
      );
      z.on('pointerout', () => this.showHint(null));
      box.add([
        this.add.image(x, y, UIK.medal(this, '', 28, 0x4a2f1c)).setScale(1 / (1.5 * PX)),
        UIK.text(this, x, y, '+' + rest.length, 12, { bold: true, origin: 0.5 }),
        z,
      ]);
    }
    this.uiRect('boons', 10, y - 17, 36 + (L.length > max ? max - 1 : show.length - 1) * 32, 34);
  },
  stepBoonUI() {
    this.refreshBoonRow();
    this.stepBoonPins();
  },
  // A gift that has just done something lights up for a moment: a soft ring runs off its medal. At most once in two seconds
  // each, so that what works all the time does not blink all the time.
  stepBoonPins() {
    const P = this.boonPins,
      S = this.giftSeen;
    if (!P || !S || !this.boonRow || !this.tweens || this.reduced()) return;
    const now = this.time.now;
    for (const id in P) {
      const p = P[id];
      if (S[id] === p.seen || now - p.at < 2000) continue;
      p.seen = S[id];
      p.at = now;
      if (!p.ring) {
        p.ring = this.add
          .image(p.x, p.y, UIK.medalRing(this, 28))
          .setScale(1 / (1.5 * PX))
          .setAlpha(0);
        this.boonRow.add(p.ring);
      }
      const k = 1 / (1.5 * PX);
      p.ring.setScale(k).setAlpha(1);
      this.tweens.add({
        targets: p.ring,
        scale: { value: k * 1.45, ease: 'Cubic.easeOut' },
        alpha: { value: 0, ease: 'Quad.easeIn' }, // it stays bright while it runs off
        duration: 700,
      });
    }
  },
});
