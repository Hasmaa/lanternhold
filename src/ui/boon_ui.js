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
const DIGIT_KEYS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'];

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
        if (p && p.boons && p.boons.length) this.openBoons(p.boons);
      });
    }
    DIGIT_KEYS.forEach((k, i) =>
      this.input.keyboard.on('keydown-' + k, () => {
        if (this.boonOpen) this.pickBoon(i);
      }),
    );
  },

  // The ceremony: the light dims, a title, and the cards turn over one after another. now: without the motion (a new window size).
  openBoons(boons, now = false) {
    if (this.boonOpen) this.closeBoons(-1, true);
    this.showHint(null);
    this.hideBanner?.(true);
    this.cancelAim();
    this.disarmBuild();
    if (this.selTower) {
      this.selTower = null;
      this.refreshPanel();
    }
    const n = boons.length,
      gap = 18,
      w = Math.round(Math.min(226, (LW - 40 - gap * (n - 1)) / n)),
      h = 304,
      X = Math.round((LW - w * n - gap * (n - 1)) / 2),
      Y = Math.round(LH / 2 - h / 2 + 34);
    const shade = this.late(UIK.scrim(this, 'modal').setDepth(780).setInteractive()),
      head = this.late(this.add.container(0, 0).setDepth(781));
    shade.on('pointerdown', (p, lx, ly, ev) => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    });
    const title = UIK.text(this, LW / 2, Y - 74, 'Choose a gift', 34, {
      bold: true,
      color: UI.accent,
      origin: 0.5,
    }).setShadow(0, 3, 'rgba(30,12,0,0.9)', 8 * PX);
    head.add([
      title,
      UIK.text(
        this,
        LW / 2,
        Y - 38,
        'A new season has started. Pick one gift. It lasts until the end of the run.',
        15,
        { origin: 0.5 },
      ).setShadow(0, 2, 'rgba(20,8,0,0.9)', 5 * PX),
    ]);
    const still = now || this.reduced() || !this.tweens,
      cards = boons.map((b, i) => this.boonCard(b, i, X + i * (w + gap) + w / 2, Y + h / 2, w, h));
    // A perk may let the player draw again.
    if (this.boonRerolls > 0 && this.rerollBoons)
      this.makeButton(
        LW / 2 - 84,
        Y + h + 14,
        `Draw again (${this.boonRerolls})`,
        () => {
          if (this.boonOpen && !this.boonOpen.done) this.rerollBoons();
        },
        0,
        { w: 168, h: 36, size: 14, icon: 'auto', iconSize: 16, parent: head },
      );
    this.boonOpen = { boons, shade, head, cards, at: this.time.now, done: false };
    this.uiRect('modal', 0, 0, LW, LH);
    if (!still) {
      shade.setAlpha(0);
      this.tweens.add({ targets: shade, alpha: 1, duration: 320 });
      this.enter(head, -14, 420);
      cards.forEach((c, i) => {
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
      });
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

  boonCard(b, i, x, y, w, h) {
    const L = BOON_LOOK[b.rarity] || BOON_LOOK.common,
      P = UIK.PAPER,
      box = this.late(this.add.container(x, y).setDepth(782)),
      l = -w / 2,
      t = -h / 2,
      card = { box, x, y, b, hover: false };
    const key = (hot) =>
      UIK.bake(this, ['uiboon', w, h, b.rarity || 'common', hot ? 1 : 0].join('_'), w + 48, h + 48, (c) => {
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
        const cx = o + w / 2,
          cy = o + 82;
        c.save();
        UIK.rr(c, o + 11, o + 11, w - 22, 142, 10);
        c.clip();
        c.fillStyle = UIK.rad(c, cx, cy, w * 0.62, [
          [0, UIK.rgba(shade(L.rim, 0.5), 0.95)],
          [0.6, UIK.rgba(L.rim, 0.55)],
          [1, UIK.rgba(shade(L.rim, -0.35), 0.75)],
        ]);
        c.fillRect(o, o, w, 160);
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
        c.moveTo(o + 12, o + 153);
        c.lineTo(o + w - 12, o + 153);
        c.stroke();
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
    const back = this.add.image(0, 0, key(false)).setScale(1 / PX),
      medal = this.add.image(0, t + 78, UIK.medal(this, UIK.boonIcon(b), 86, L.enamel)).setScale(1 / (1.5 * PX));
    const name = UIK.text(this, 0, t + 184, b.name || UIK.capital(b.id), 19, { bold: true, color: P.ink, origin: 0.5 });
    this.fitText(name, w - 34);
    const text = UIK.text(this, 0, t + 202, b.text || '', 14, {
      color: '#5a3c1e',
      origin: [0.5, 0],
      wrap: w - 42,
      align: 'center',
      leading: 2,
    });
    for (let s = 13; (Number(text.height) || 0) > 66 && s >= 11; s--) text.setFontSize(s);
    const cap = UIK.key(this, 0, h / 2 - 32, String(i + 1), 0),
      zone = this.add.zone(l, t, w, h).setOrigin(0).setInteractive({ useHandCursor: true });
    box.add([
      back,
      medal,
      UIK.text(this, 0, t + 153, L.name, 12, { bold: true, origin: 0.5 }),
      name,
      text,
      cap.img,
      cap.text,
      zone,
    ]);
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

  pickBoon(i) {
    const o = this.boonOpen;
    if (!o || o.done || !o.boons[i] || this.time.now - o.at < 450) return; // the key that closed something else does not choose
    o.done = true;
    this.busyAt = this.time.now; // the same key press must not also pick a tower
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
        this.showHint(`${b.name || UIK.capital(b.id)}\n${b.text || ''}`, 12, y - 16, 32, true);
      });
      z.on('pointerout', () => {
        im.setScale(1 / (1.5 * PX));
        this.showHint(null);
      });
      box.add([im, z]);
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
          `${rest.length} more\n${rest.map((b) => `${b.name || UIK.capital(b.id)}: ${b.text || ''}`).join('\n')}`,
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
  },
});
