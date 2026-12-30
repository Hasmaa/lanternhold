// The extra foes on the forecast card (rules in src/rules/dares.js): one line with a box to tick. Nothing opens, nothing waits.
// Part of the IsoGame scene: methods go on IsoGame.prototype.
'use strict';

Object.assign(IsoGame.prototype, {
  // Draws the line into the card at (X, y), W wide, and returns its height.
  dareRow(box, d, X, y, W) {
    const on = this.dareOn === d.w,
      H = 46,
      put = (o) => {
        box.add(o);
        return o;
      },
      back = (hot) =>
        UIK.bake(this, `uidare${W}${on ? 1 : 0}${hot ? 1 : 0}`, W - 16, H - 6, (c, w, h) => {
          UIK.rr(c, 1, 1, w - 2, h - 2, 9);
          c.fillStyle = on ? 'rgba(255,196,64,0.24)' : hot ? 'rgba(255,220,150,0.16)' : 'rgba(255,220,150,0.08)';
          c.fill();
          c.lineWidth = 1.4;
          c.strokeStyle = on || hot ? '#ffc94a' : 'rgba(255,211,120,0.45)';
          c.stroke();
          UIK.rr(c, 10, h / 2 - 9, 18, 18, 5);
          c.fillStyle = on ? '#ffc94a' : 'rgba(20,10,4,0.55)';
          c.fill();
          c.strokeStyle = '#d9a441';
          c.stroke();
          if (!on) return;
          c.strokeStyle = '#3a1f06';
          c.lineWidth = 2.8;
          c.lineCap = c.lineJoin = 'round';
          c.beginPath();
          c.moveTo(14.5, h / 2);
          c.lineTo(18, h / 2 + 4);
          c.lineTo(24, h / 2 - 4.5);
          c.stroke();
        });
    const im = put(
      this.add
        .image(X + 8, y, back(false))
        .setOrigin(0)
        .setScale(1 / PX),
    );
    this.fitText(
      put(UIK.text(this, X + 46, y + 5, `${d.n} extra ${UIK.foeName(d.type, d.n)}`, 13, { bold: true })),
      W - 100,
    );
    put(UIK.icon(this, 'coin', X + 53, y + 29, 14, 0));
    put(UIK.text(this, X + 64, y + 29, `+${d.gold} gold if you kill them`, 12, { color: UI.accent, origin: [0, 0.5] }));
    this.foeFace(box, d.type, X + W - 30, y + H / 2 - 3, 30);
    const at = fingerBox(X + 8, y, W - 16, H - 6, [0, 6, 0, 10]);
    const z = put(this.add.zone(at.x, at.y, at.w, at.h).setOrigin(0).setInteractive({ cursor: 'pointer' }));
    z.on('pointerover', () => im.setTexture(back(true)));
    z.on('pointerout', () => im.setTexture(back(false)));
    z.on('pointerdown', () => {
      if (!this.uiBusy()) this.toggleDare();
    });
    this.uiRect('dare', X + 8, y, W - 16, H - 6);
    return H;
  },
});

// Foes that carry gold: a coin turns over their heads, and it bursts when they fall. A part of fx.js (toolkit K).
W3.fxParts = W3.fxParts || [];
W3.fxParts.push(
  (() => {
    let K = null,
      next = 0;
    const at = { x: 0, y: 0 };
    return {
      init(k) {
        K = k;
      },
      clear() {
        next = 0;
      },
      frame(game) {
        if (!K || !(game.purses > 0)) return;
        const now = K.now(),
          spark = now > next;
        if (spark) next = now + 260;
        for (const e of game.enemies) {
          if (!e.purse || e.hp <= 0 || e.travel < 0.4) continue;
          const p = K.foeAt(e, at),
            z = K.chest(e) * 2 + 15 + 2 * Math.sin(now / 260 + e.id),
            turn = Math.abs(Math.cos(now / 330 + e.id));
          K.put(K.ground, K.RING, p.x, p.y, 17, 17, 0, 0.3, 0.2, 0xffc040, 1.5, 0.85, 0.5);
          K.at(p.y, 6);
          K.put(K.air, K.COIN, p.x, p.y - z, Math.max(1, 8 * turn), 8, 0, 0, 0, 0xffc02c, 1.3, 1, 0);
          K.at();
          if (spark) K.twinkles(p.x, p.y, 12, 30, 1, 0xffd45a, 620, 2.4);
        }
      },
      on: {
        'td:purse': ({ e }) => {
          if (!K || !e) return;
          const p = K.foeAt(e, at);
          K.coins(p.x, p.y, 12, 12, 70);
          K.ring(p.x, p.y, 36, 0xffc040, 1.5, 480, 0.5);
          K.twinkles(p.x, p.y, 20, 46, 10, 0xffd45a, 800, 2.2);
        },
      },
    };
  })(),
);
