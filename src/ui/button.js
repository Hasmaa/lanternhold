// The one button of the HUD: skin, icon, label and key cap, hover and press.
'use strict';

// Title screen: the live island, the name in carved 3D letters (UI3), one big button and four short hints. Play clears
// the title and the figures away and hands the same island, in the same season, to the game, so there is no cut.
// Button with explicit states: normal, hover (lighter, slightly larger), pressed (0.97 and darker), disabled (dimmed,
// with a tip explaining why), selected (gold outline) and, for toggles, on or off (a small lamp).
// opts: w, h, size (font), tone ('normal' | 'primary' | 'toggle'), icon, iconSize, key (key cap), hint (hover label),
// align, parent (a Container that takes the parts), room (how far the place for a finger may reach over it: fingerBox).
class UIButton {
  constructor(scene, x, y, w, label, cb, depth, opts = {}) {
    this.scene = scene;
    this.cb = cb;
    this.x = x;
    this.y = y;
    this.w = w;
    this.h = opts.h || 40;
    this.tone = opts.tone || 'normal';
    this.dy = 0; // how far the whole button stands from its place while it slides in, see slideTo
    this.lift = 0;
    this.lit = false; // lift: raises the label (room for a meter); lit: keeps bright ink while disabled
    this.enabled = true;
    this.selected = false;
    this.hovered = false;
    this.pressed = false;
    this.on = true;
    this.shown = true;
    this.tip = '';
    this.sub = '';
    this.subColor = UI.sub;
    this.hint = opts.hint || '';
    this.k = 1;
    this.skin = '';
    const cx = x + w / 2,
      cy = y + this.h / 2,
      size = opts.size || 14;
    this.gfx = scene.add
      .image(cx, cy, '')
      .setScale(1 / PX)
      .setDepth(depth);
    this.text = scene.add
      .text(0, 0, label, { fontFamily: FONT, fontSize: size + 'px', color: UI.ink, fontStyle: '600' })
      .setOrigin(0.5)
      .setDepth(depth + 1);
    this.subText = scene.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '12px', color: UI.sub })
      .setOrigin(0.5)
      .setDepth(depth + 1);
    this.iconSize = opts.iconSize || 20;
    this.iconName = opts.icon || '';
    this.icon = scene.add
      .image(0, 0, '')
      .setScale(0.5 / PX)
      .setDepth(depth + 1)
      .setVisible(!!opts.icon);
    this.cap = opts.key ? UIK.key(scene, 0, 0, opts.key, depth + 1, this.tone === 'primary' ? 'gold' : 'dark') : null;
    const at = fingerBox(x, y, w, this.h, opts.room);
    this.zone = scene.add
      .zone(at.x, at.y, at.w, at.h)
      .setOrigin(0)
      .setDepth(depth + 2)
      .setInteractive({ useHandCursor: true });
    this.zone.on('pointerover', () => {
      this.hovered = true;
      if (!this.enabled && this.tip && scene.setTip) scene.setTip(this.tip);
      if (this.hint && scene.showHint)
        scene.showHint(this.hint, cx + (this.home ? this.home.x : 0), this.y + (this.home ? this.home.y : 0), this.h);
      this.draw();
    });
    this.zone.on('pointerout', () => {
      this.hovered = false;
      this.pressed = false;
      if (!this.enabled && this.tip && scene.setTip) scene.setTip(null);
      if (this.hint && scene.showHint) scene.showHint(null);
      this.draw();
    });
    this.zone.on('pointerdown', () => {
      if (!this.enabled) {
        if (this.tip) scene.showMsg(this.tip);
        return;
      }
      this.pressed = true;
      this.draw();
      this.cb();
    });
    this.zone.on('pointerup', () => {
      this.pressed = false;
      this.draw();
    });
    this.home = opts.parent || null; // a moved container moves the hint with it
    if (opts.parent)
      opts.parent.add([
        this.gfx,
        this.text,
        this.subText,
        this.icon,
        ...(this.cap ? [this.cap.img, this.cap.text] : []),
        this.zone,
      ]);
    this.layoutText();
    this.draw();
  }
  slideTo(dy) {
    this.dy = dy;
    this.gfx.y = this.y + this.h / 2 + dy;
    this.layoutText();
  }
  // Icon, label and key cap sit side by side, centred as one group.
  layoutText() {
    const cx = this.x + this.w / 2,
      cy = this.y + this.h / 2 + this.dy,
      label = this.text.text;
    const tw = label ? Number(this.text.width) || 0 : 0,
      iw = this.iconName ? this.iconSize : 0,
      kw = this.cap ? this.cap.w : 0;
    const gap = 7,
      parts = [iw, tw, kw].filter((v) => v > 0),
      total = parts.reduce((a, v) => a + v, 0) + gap * Math.max(0, parts.length - 1);
    const lamp = this.tone === 'toggle' ? 8 : 0;
    let x = cx - total / 2 + lamp;
    if (iw) {
      this.icon.setPosition(Math.round(x + iw / 2), cy);
      x += iw + gap;
    }
    UIK.snap(this.text, x + tw / 2, this.sub ? cy - 8 : cy - this.lift);
    if (tw) x += tw + gap;
    if (this.cap) this.cap.moveTo(Math.round(x + kw / 2), cy);
    UIK.snap(this.subText, cx, cy + 8);
  }
  // Swaps the baked skin when the state changed; the size eases, so nothing is redrawn.
  draw() {
    const press = this.pressed && this.enabled,
      hover = this.hovered && this.enabled,
      primary = this.tone === 'primary';
    const state = !this.enabled ? 'off' : press ? 'press' : hover ? 'hover' : 'rest';
    const lamp = this.tone === 'toggle' ? (this.on ? '+' : '-') : '';
    const skin = [this.w, this.h, primary ? 'primary' : 'normal', state, this.selected ? 'sel' : '', lamp].join('_');
    if (skin + this.lit === this.skin) return;
    this.skin = skin + this.lit;
    this.gfx.setTexture(
      UIK.button(this.scene, this.w, this.h, primary ? 'primary' : 'normal', state, this.selected, lamp),
    );
    const ink = !this.enabled ? (this.lit ? UI.ink : UI.dim) : primary ? '#3a1f06' : lamp === '-' ? UI.dim : UI.ink;
    if (ink !== this.ink) {
      this.ink = ink;
      this.text.setColor(ink);
      if (this.iconName) this.icon.setTexture(UIK.iconKey(this.scene, this.iconName, this.iconSize, ink));
    }
    const k = press ? 0.97 : hover ? 1.03 : 1;
    if (k !== this.k) {
      this.k = k;
      if (this.scene.tweens) {
        this.scene.tweens.add({ targets: this.gfx, scale: k / PX, duration: press ? 60 : 110, ease: 'Cubic.easeOut' });
        this.scene.tweens.add({
          targets: this.icon,
          scale: (0.5 * k) / PX,
          duration: press ? 60 : 110,
          ease: 'Cubic.easeOut',
        });
        this.scene.tweens.add({
          targets: [this.text, this.subText],
          scale: k,
          duration: press ? 60 : 110,
          ease: 'Cubic.easeOut',
        });
      }
    }
  }
  setText(label) {
    if (this.label !== label) {
      this.label = label;
      this.text.setText(label);
      this.layoutText();
    }
    return this;
  }
  setIcon(name) {
    if (this.iconName === name) return this;
    this.iconName = name;
    this.icon.setTexture(UIK.iconKey(this.scene, name, this.iconSize, this.ink));
    return this;
  }
  setSub(text, color = UI.sub) {
    if (this.sub === text && this.subColor === color) return this;
    this.sub = text;
    this.subColor = color;
    this.subText.setText(text).setColor(color);
    this.layoutText();
    return this;
  }
  setEnabled(on, tip = '') {
    if (this.enabled === on && this.tip === tip) return this;
    this.enabled = on;
    this.tip = tip;
    if (this.zone.input) this.zone.input.cursor = on ? 'pointer' : 'default';
    this.draw();
    return this;
  }
  setSelected(on) {
    if (this.selected !== on) {
      this.selected = on;
      this.draw();
    }
    return this;
  }
  setOn(on) {
    if (this.on !== on) {
      this.on = on;
      this.draw();
    }
    return this;
  }
  setTone(tone) {
    if (this.tone !== tone) {
      this.tone = tone;
      this.draw();
    }
    return this;
  }
  parts() {
    return [this.gfx, this.text, this.subText, this.icon, ...(this.cap ? [this.cap.img, this.cap.text] : [])];
  }
  setAlpha(a) {
    this.parts().forEach((o) => o.setAlpha(a));
    return this;
  }
  setVisible(on) {
    if (this.shown === on) return this;
    this.shown = on;
    this.parts().forEach((o) => o.setVisible(on));
    if (!this.iconName) this.icon.setVisible(false);
    if (on) this.zone.setInteractive({ useHandCursor: true });
    else {
      this.zone.disableInteractive();
      this.hovered = false;
      this.pressed = false;
      this.draw();
    }
    return this;
  }
}
