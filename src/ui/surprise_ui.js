// The words of the surprises (src/rules/surprises.js): the line on the forecast card and what is said when something happens.
// The drawing of them is in src/world3d/surprises3d.js.
// Part of the IsoGame scene: methods go on IsoGame.prototype.
'use strict';

Object.assign(IsoGame.prototype, {
  surpriseText(s) {
    if (s.type === 'dark') return 'Unlit foes take half damage. Send Wren with the lantern.';
    return s.type === 'thief'
      ? `It steals ${SURPRISE.thief.gold(s.w)} gold and runs. Kill it and you get that back.`
      : 'It digs to a tower and takes it. Kill it on its way back.';
  },
  // Draws the line into the card at (X, y), W wide, and returns its height. 0 when wave w brings no surprise.
  surpriseRow(box, w, X, y, W) {
    const s = this.surpriseFor(w);
    if (!s) return 0;
    const put = (o) => {
        box.add(o);
        return o;
      },
      text = put(UIK.text(this, X + 58, y + 22, this.surpriseText(s), 12, { color: UI.sub, wrap: W - 76, leading: 1 })),
      H = Math.ceil(28 + (Number(text.height) || 45)),
      back = put(
        this.add
          .image(
            X + 8,
            y,
            UIK.bake(this, `uisurprise${W}x${H}`, W - 16, H, (c, w0, h) => {
              UIK.rr(c, 1, 1, w0 - 2, h - 2, 9);
              c.fillStyle = 'rgba(232,96,52,0.2)';
              c.fill();
              c.lineWidth = 1.4;
              c.strokeStyle = '#f08a50';
              c.stroke();
            }),
          )
          .setOrigin(0)
          .setScale(1 / PX),
      );
    box.sendToBack?.(back);
    this.fitText(
      put(
        UIK.text(
          this,
          X + 58,
          y + 6,
          s.type === 'dark' ? 'This wave comes at night' : `A ${UIK.foeName(s.type)} comes too`,
          13,
          { bold: true, color: '#ffc08a' },
        ),
      ),
      W - 76,
    );
    if (s.type === 'dark')
      put(this.add.image(X + 33, y + H / 2, UIK.medal(this, 'dawn', 34, 0x2c3a78)).setScale(1 / (PX * 1.5)));
    else this.foeFace(box, s.type, X + 33, y + H / 2, 38);
    const z = put(
      this.add
        .zone(X + 8, y, W - 16, H)
        .setOrigin(0)
        .setInteractive(),
    );
    z.on('pointerover', () =>
      s.type === 'dark'
        ? this.showHint(
            'A night wave\nThe keep, Fire towers, Beacons and Wren give light. Foes outside it take half damage. Dawnlight and burning show them too.',
            X,
            y,
            H,
            true,
          )
        : this.showHint(this.foeHint({ type: s.type }), X, y, H, true),
    );
    z.on('pointerout', () => this.showHint(null));
    return H + 8;
  },

  initSurpriseUi() {
    const name = (t) => (t.fused ? t.fused.name : t.def.name + ' tower'),
      say = (text, ms = 2600) => this.showMsg(text, ms);
    this.listen('td:waveStart', () => {
      if (!this.darkNow()) return;
      say('It is night. Foes outside the light take half damage. Send Wren where light is missing', 3400);
    });
    this.listen('td:steal', ({ gold }) =>
      say(
        gold > 0
          ? `The Thief took ${gold} gold! Kill it before it reaches the gate`
          : 'The Thief found no gold. Kill it for what is in its sack',
      ),
    );
    this.listen('td:stealBack', ({ gold, reward }) =>
      say(gold > 0 ? `You have your ${gold} gold back, and ${reward} more` : `The Thief had ${reward} gold on it`),
    );
    this.listen('td:stealGone', ({ gold }) =>
      say(gold > 0 ? `The Thief got away with ${gold} gold` : 'The Thief got away'),
    );
    this.listen('td:haulAim', ({ t }) => say(`A Hauler is digging towards your ${name(t)}. Send Wren there`, 3000));
    this.listen('td:haulStart', ({ t }) =>
      say(`The Hauler is lifting your ${name(t)}! Wren or a spell beside it stops that`, 2400),
    );
    this.listen('td:haulMiss', ({ t }) =>
      say(t ? `The Hauler runs off without your ${name(t)}` : 'The Hauler runs off with nothing'),
    );
    this.listen('td:haul', ({ t }) => say(`The Hauler has your ${name(t)}! Kill it before it reaches the gate`));
    this.listen('td:haulBack', ({ t }) => say(`Your ${name(t)} is back in its place`));
    this.listen('td:haulGone', ({ t, gold }) =>
      say(`The Hauler got away with your ${name(t)}. You get ${gold} gold for it`, 3400),
    );
  },
});
