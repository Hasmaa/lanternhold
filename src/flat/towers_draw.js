// Tower drawing: baked 3D bodies, pixel sprites, the 2D art and animated overlays.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

Object.assign(IsoGame.prototype, {
  // Registers the baked canvases as textures. Towers switch to them from the next frame.
  enableBakedTowers() {
    for (const type of TowerRender.TYPES) {
      for (const tier of TowerRender.TIERS) {
        const cv = TowerRender.ready(type, tier);
        const key = 'tower_' + type + '_' + tier;
        if (cv && !this.textures.exists(key)) this.textures.addCanvas(key, cv);
      }
    }
    this.bakedOn = true;
    TowerRender.useBaked = towerLook !== '2d';
  },

  // The baked body sits under the tower's Graphics overlay and follows the same grow, squash and recoil transform.
  pixelTowerKey(t) {
    const key = 'tw_' + t.key + '_' + (t.nodes.length ? 't1' : 't0');
    return this.textures && typeof this.textures.exists === 'function' && this.textures.exists(key) ? key : null;
  },

  placeBaked(t, p, sx, sy) {
    const pk = towerLook === 'pixel' && this.bakedOn ? this.pixelTowerKey(t) : null;
    if (pk) {
      // Pixel look: the sprite stands on the slab, grows and squashes about its base, and hides the baked body.
      if (t.img) t.img.setVisible(false);
      if (!t.pimg) t.pimg = this.add.image(0, 0, pk).setOrigin(0.5, 1);
      if (t.pimg.texture.key !== pk) t.pimg.setTexture(pk);
      const k = TOWER_PIX_H / t.pimg.height;
      t.pimg
        .setPosition(p.sx, p.sy + 8)
        .setScale(sx * k, sy * k)
        .setDepth(t.x + t.y + 0.4)
        .setVisible(true);
      return;
    }
    if (t.pimg) t.pimg.setVisible(false);
    if (!this.bakedOn || towerLook === '2d' || typeof TowerRender === 'undefined') {
      if (t.img) t.img.setVisible(false);
      return;
    }
    const tier = TowerRender.keyOf(['R', 'A2', 'A3', 'B2', 'B3'].filter((id) => t.nodes.includes(id)));
    if (!TowerRender.ready(t.key, tier)) {
      if (t.img) t.img.setVisible(false);
      return;
    }
    if (!t.img) t.img = this.add.image(0, 0, '').setOrigin(0, 0);
    const key = 'tower_' + t.key + '_' + tier;
    if (t.img.texture.key !== key) t.img.setTexture(key);
    const ox = TowerRender.SPRITE.ox,
      oy = TowerRender.SPRITE.oy;
    // Sprite top-left in the tower's local space, then the same transform as t.gfx.
    t.img.setPosition(p.sx * (1 - sx) + (p.sx - ox) * sx, p.sy * (1 - sy) + (p.sy - oy) * sy);
    t.img.setScale(sx / TowerRender.SPRITE.scale, sy / TowerRender.SPRITE.scale);
    t.img.setDepth(t.x + t.y + 0.4).setVisible(true);
  },

  drawTower(t, time) {
    const g = t.gfx.clear();
    const p = proj(t.x, t.y);
    g.setDepth(t.x + t.y + 0.5);
    const age = Math.max(0, this.gameTime - (t.born || 0));
    const k = Math.min(1, age / 220);
    // Ease-out-back: the tower overshoots slightly as it pops up, then settles.
    const c1 = 1.70158,
      c3 = c1 + 1;
    const grow = 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
    // Anticipation: in the last part of the cooldown the tower crouches and charges up.
    const cd = t.eff ? t.eff.cooldown : 1;
    const ant = t.cool > 0 ? Math.max(0, Math.min(1, (1 - t.cool / cd - 0.75) / 0.25)) : 0;
    if (ant > 0) g.fillStyle(t.def.color, 0.35 * ant).fillCircle(p.sx, p.sy - 30, 16 + 8 * ant);
    const sx = grow * (1 + 0.07 * t.recoil + 0.05 * ant),
      sy = grow * (1 - 0.1 * t.recoil - 0.06 * ant);
    t.gfx.setScale(sx, sy);
    t.gfx.setPosition(p.sx * (1 - sx), p.sy * (1 - sy));
    this.placeBaked(t, p, sx, sy);
    this.drawTowerArt(g, p.sx, p.sy, t, time);
    if (t.merge) {
      // A merged tower wears its secondary element as a pulsing ring on the plinth.
      const mc = TOWERS[t.merge.key].color,
        pulse = 0.5 + 0.5 * Math.sin(time * 0.004 + t.x * 3);
      g.fillStyle(mc, 0.12 + 0.06 * pulse).fillEllipse(p.sx, p.sy, TW * 0.9, TH * 0.9);
      g.lineStyle(2, mc, 0.55 + 0.35 * pulse).strokeEllipse(p.sx, p.sy, TW * 0.9, TH * 0.9);
    }
  },

  // One drawing routine for the map and the side-panel preview. Each upgrade adds a visible part,
  // so the tower looks like the path it was upgraded along.
  // Tower art (plinth, element, glow, upgrade pips, winter string lights) lives in src/flat/towers_art.js.
  drawTowerArt(g, sx, sy, t, time) {
    TowerArt.draw(g, sx, sy, t, time, null, this.season === 0);
  },

  // A block standing on the ground at (X, yBase): w wide, d deep, h tall. Lit from the top-left, with a warm
  // rim along the top-left edge. Returns the y of the block's top face.
  block(g, X, yBase, w, d, h, lit, dark, top) {
    const yt = yBase - h,
      q = d / 4,
      hw = w / 2;
    lit = litFace(lit);
    dark = shadeFace(dark);
    top = litFace(top);
    g.fillStyle(lit, 1).fillPoints(
      [
        { x: X - hw, y: yt },
        { x: X, y: yt + q },
        { x: X, y: yBase + q },
        { x: X - hw, y: yBase },
      ],
      true,
    );
    g.fillStyle(dark, 1).fillPoints(
      [
        { x: X, y: yt + q },
        { x: X + hw, y: yt },
        { x: X + hw, y: yBase },
        { x: X, y: yBase + q },
      ],
      true,
    );
    g.fillStyle(top, 1).fillPoints(
      [
        { x: X - hw, y: yt },
        { x: X, y: yt - q },
        { x: X + hw, y: yt },
        { x: X, y: yt + q },
      ],
      true,
    );
    g.lineStyle(1, 0x000000, 0.18).strokePoints(
      [
        { x: X - hw, y: yt },
        { x: X, y: yt - q },
        { x: X + hw, y: yt },
        { x: X + hw, y: yBase },
        { x: X, y: yBase + q },
        { x: X - hw, y: yBase },
      ],
      true,
    );
    g.lineStyle(1, 0xffe2b0, 0.5).lineBetween(X - hw, yt, X, yt - q);
    return yt;
  },

  // A pyramid roof on a block whose top face is at yt.
  roof(g, X, yt, w, d, h, lit, dark) {
    const q = d / 4,
      hw = w / 2 + 2,
      apex = yt - h;
    lit = litFace(lit);
    dark = shadeFace(dark);
    g.fillStyle(lit, 1).fillPoints(
      [
        { x: X - hw, y: yt },
        { x: X, y: yt + q + 1 },
        { x: X, y: apex },
      ],
      true,
    );
    g.fillStyle(dark, 1).fillPoints(
      [
        { x: X, y: yt + q + 1 },
        { x: X + hw, y: yt },
        { x: X, y: apex },
      ],
      true,
    );
    g.lineStyle(1, 0xffe2b0, 0.45).lineBetween(X - hw, yt, X, apex);
    return apex;
  },

  // Every tower stands on a flat stone slab. Its shadow is part of drawTowerArt's contact shadows.
  plinth(g, X, Y) {
    this.block(g, X, Y + 1, 42, 30, 3, 0xb9ae9c, 0x6f6578, 0xd8cdb8);
  },

  // Winter only (Christmas): a few warm lights strung over the tower, each twinkling out of phase.
  stringLights(g, X, Y, time, seed) {
    const cols = [0xff5a4a, 0x7fe08a, 0xffd34d, 0x9fd8ff];
    for (let i = 0; i < 4; i++) {
      const x = X + (i - 1.5) * 9,
        y = Y - 30 + 2.2 * (i - 1.5) * (i - 1.5);
      const tw = 0.45 + 0.55 * Math.sin(time * 5 + i * 2.1 + seed);
      g.fillStyle(cols[i], 0.35 * tw).fillCircle(x, y, 3.2);
      g.fillStyle(cols[i], 0.5 + 0.5 * tw).fillCircle(x, y, 1.5);
    }
  },

  artArcher(g, X, Y, t, time, has) {
    const kick = t.recoil * 2;
    const yA = this.block(g, X, Y + 1, 34, 26, 7, 0x9aa0a8, 0x626a73, 0xb9bfc7);
    const yB = this.block(g, X, yA + 1, 24, 20, 7, 0x9aa0a8, 0x626a73, 0xb9bfc7);
    const yC = this.block(g, X, yB + 1, 18, 15, 26, 0xc49256, 0x835630, 0xd9a76c);
    g.lineStyle(1, 0x835630, 0.5);
    for (const dx of [-6, -3]) g.lineBetween(X + dx, yC + 4, X + dx, yB - 2);
    g.fillStyle(0x1f2b22, 1).fillRect(X - 4, yC - 12, 3, 8);
    if (has('R')) {
      // Reinforced: iron bands round the timber
      g.fillStyle(0x4f545c, 1)
        .fillRect(X - 9, yC - 4, 18, 2)
        .fillRect(X - 9, yC - 17, 18, 2);
    }
    // Bow on the right, the string pulls back when the archer fires.
    const bx = X + 12,
      by = yC - 6;
    g.lineStyle(2, 0x6b4a25, 1).beginPath();
    g.arc(bx, by, 8, -1.25, 1.25, false);
    g.strokePath();
    g.lineStyle(1, 0xf2f2e6, 0.8)
      .lineBetween(bx + Math.cos(-1.25) * 8, by + Math.sin(-1.25) * 8, bx - 2 - kick * 2, by)
      .lineBetween(bx - 2 - kick * 2, by, bx + Math.cos(1.25) * 8, by + Math.sin(1.25) * 8);
    if (has('A2')) {
      // Marksman: sight rail with a glint
      const glint = 0.5 + 0.5 * Math.sin(time * 4 + t.x);
      g.fillStyle(0xbfd7ff, 1).fillRect(X - 17, yC - 22, 9, 2.5);
      g.fillStyle(0xffffff, 0.4 + 0.6 * glint).fillCircle(X - 15, yC - 23, 2 + glint);
    }
    if (has('B2')) {
      // Volley: a quiver of arrows on the back
      g.lineStyle(2, 0x6b4a25, 1)
        .lineBetween(X - 7, yC - 8, X - 14, yC - 24)
        .lineBetween(X - 4, yC - 10, X - 9, yC - 27);
      g.fillStyle(0xf2f2e6, 1)
        .fillCircle(X - 14, yC - 25, 1.8)
        .fillCircle(X - 9, yC - 28, 1.8);
    }
    const apex = this.roof(g, X, yC, 18, 15, 18, has('A3') ? 0xb8414f : 0x58a84f, has('A3') ? 0x8f2430 : 0x3b7a36);
    if (has('B3')) {
      // Storm: wind swirls round the roof
      const sw = (time * 2) % (Math.PI * 2);
      g.lineStyle(1.5, 0xcfe9ff, 0.7);
      g.beginPath();
      g.arc(X, apex + 6, 19, sw, sw + 1.2, false);
      g.strokePath();
      g.beginPath();
      g.arc(X, apex + 6, 25, sw + 2.5, sw + 3.6, false);
      g.strokePath();
    }
    // Flag on a pole, fluttering.
    g.lineStyle(1.5, 0x3d3d3d, 1).lineBetween(X, apex, X, apex - 14);
    const wave = Math.sin(time * 6 + t.x) * 2;
    g.fillStyle(0xe8553b, 1).fillTriangle(X, apex - 14, X + 9 + wave, apex - 11, X, apex - 8);
    if (has('A3')) {
      // Deadeye: a crosshair round the flag
      g.lineStyle(1.5, 0xff5a5a, 0.85).strokeCircle(X, apex - 12, 9);
      g.lineBetween(X - 12, apex - 12, X + 12, apex - 12);
    }
  },

  artCannon(g, X, Y, t, time, has) {
    const kick = t.recoil * 3;
    const yD = this.block(g, X, Y + 1, 30, 18, 5, 0x7a5a3a, 0x52391f, 0x9b7650); // wooden deck
    const spin = time * 3;
    for (const wx of [X - 12, X + 12]) {
      // wheels with turning spokes
      g.fillStyle(0x2a2420, 1).fillEllipse(wx, Y - 1, 12, 9);
      g.lineStyle(1, 0x9b7650, 0.9);
      for (let k = 0; k < 4; k++) {
        const a = spin + (k * Math.PI) / 2;
        g.lineBetween(wx, Y - 1, wx + Math.cos(a) * 4.5, Y - 1 + Math.sin(a) * 3.5);
      }
    }
    if (has('A3'))
      g.lineStyle(1.5, 0xd9a83c, 1)
        .strokeEllipse(X - 12, Y - 1, 14, 11)
        .strokeEllipse(X + 12, Y - 1, 14, 11);
    const yG = this.block(g, X, yD, 22, 16, 12, 0x8a919c, 0x4f5660, 0x9ea5b0); // breech
    if (has('R')) {
      // Reinforced: rivets
      g.fillStyle(0xc9ced6, 1);
      for (const rx of [-7, 0, 7]) g.fillCircle(X + rx, yG + 4, 1);
    }
    if (has('A3')) g.fillStyle(0xd9a83c, 1).fillRect(X - 11, yG - 3, 22, 2);
    if (has('B3')) {
      // Carpet: shells stacked on the deck
      for (const k of [0, 1, 2]) {
        g.fillStyle(0xd9a83c, 1).fillEllipse(X + 19, yD - 2 - k * 3, 7, 5);
        g.fillStyle(0xffe9a0, 1).fillCircle(X + 19, yD - 4 - k * 3, 1.2);
      }
    }
    const aims = has('B2') ? [-0.22, 0, 0.22] : [0];
    const len = 24 - kick;
    const bx = X,
      by = yG - 6;
    for (const da of aims) {
      const a = t.aim + da;
      const ex = bx + Math.cos(a) * len * 0.8,
        ey = by + Math.sin(a) * len * 0.5;
      const w = has('A2') ? 10 : 7;
      g.lineStyle(w + 1.5, 0x1d2024, 1).lineBetween(bx, by, ex, ey);
      g.lineStyle(w - 3, 0x9ea5b0, 1).lineBetween(bx, by, ex, ey);
      g.lineStyle(1, 0xffffff, 0.35).lineBetween(bx, by - 1, ex, ey - 1.5);
      if (has('A2')) g.fillStyle(0xb87333, 1).fillCircle(ex, ey, 3.2);
    }
    g.fillStyle(0x2b2f35, 1).fillCircle(bx, by, 6);
    g.fillStyle(0x6b717c, 1).fillCircle(bx - 1, by - 1, 3);
  },

  artFrost(g, X, Y, t, time, has) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 3 + t.x);
    g.fillStyle(0x9fe3ff, 0.12 + 0.12 * pulse).fillCircle(X, Y - 26, 26 + 3 * pulse);
    const yP = this.block(g, X, Y + 1, 26, 22, 8, 0x8fb7c9, 0x5d7f91, 0xc4e4f0);
    const yQ = this.block(g, X, yP + 1, 18, 14, 6, 0x6fa0b6, 0x4a7388, 0x9fd0e2);
    if (has('B3')) {
      // Permafrost: icicles hanging off the plinth
      g.fillStyle(0xd9f4ff, 0.85);
      for (let i = -2; i <= 2; i++) g.fillTriangle(X + i * 5 - 2, yP, X + i * 5 + 2, yP, X + i * 5, yP + 5);
    }
    const H = has('B3') ? 50 : 44,
      W = 13;
    const tipY = yQ - H;
    // Faceted crystal: lit left facet, dark right facet, and a small facet for depth.
    g.fillStyle(0xbfeaff, 1).fillPoints(
      [
        { x: X - W / 2, y: yQ },
        { x: X, y: tipY },
        { x: X, y: yQ + 2 },
      ],
      true,
    );
    g.fillStyle(0x5fa9c9, 1).fillPoints(
      [
        { x: X, y: tipY },
        { x: X + W / 2, y: yQ },
        { x: X, y: yQ + 2 },
      ],
      true,
    );
    g.fillStyle(0x8fd3ee, 1).fillPoints(
      [
        { x: X - W / 2, y: yQ },
        { x: X - W / 4, y: yQ - H * 0.55 },
        { x: X, y: yQ - H * 0.45 },
      ],
      true,
    );
    // A glint sweeps up the crystal.
    const sweep = (time * 0.7 + t.x * 0.1) % 1;
    const gy = yQ - H * sweep;
    g.lineStyle(2, 0xffffff, 0.55 * (1 - Math.abs(sweep - 0.5) * 2)).lineBetween(X - 3, gy + 3, X + 1, gy - 3);
    if (has('R')) {
      // Chill: small shards round the base
      g.fillStyle(0xbff0ff, 0.95);
      g.fillTriangle(X - 12, yQ + 1, X - 8, yQ - 9, X - 4, yQ + 1);
      g.fillTriangle(X + 5, yQ + 1, X + 9, yQ - 11, X + 13, yQ + 1);
    }
    if (has('A2')) {
      // Deep Freeze: a frost crown of spikes
      g.fillStyle(0xd9f4ff, 0.95);
      g.fillTriangle(X - 10, yQ - H * 0.45, X - 6, yQ - H * 0.45, X - 8, yQ - H * 0.45 - 9);
      g.fillTriangle(X + 6, yQ - H * 0.45, X + 10, yQ - H * 0.45, X + 8, yQ - H * 0.45 - 9);
    }
    if (has('A3')) {
      // Shatter: a cracked ice shell round the crystal
      const s = 0.9 + 0.1 * pulse,
        cy = yQ - H * 0.5;
      const shell = [
        { x: X, y: cy - 24 * s },
        { x: X + 16 * s, y: cy },
        { x: X, y: cy + 24 * s },
        { x: X - 16 * s, y: cy },
      ];
      g.fillStyle(0xcff6ff, 0.16).fillPoints(shell, true);
      g.lineStyle(1.5, 0xcff6ff, 0.7).strokePoints(shell, true);
      g.lineStyle(1, 0xffffff, 0.7)
        .lineBetween(X - 5, cy - 14, X + 1, cy)
        .lineBetween(X + 1, cy, X + 6, cy + 8);
    }
    if (has('B2')) {
      // Blizzard: snowflakes orbiting
      g.fillStyle(0xffffff, 0.9);
      for (let i = 0; i < 4; i++) {
        const a = time * 1.6 + (i * Math.PI) / 2;
        g.fillCircle(X + Math.cos(a) * 22, yQ - H * 0.5 + Math.sin(a) * 7, 1.8);
      }
    }
  },

  artFire(g, X, Y, t, time, has) {
    const glow = 0.5 + 0.5 * Math.sin(time * 7 + t.x * 3);
    const hot = has('A3') ? 0xc0231b : has('A2') ? 0xff4a1c : 0xff7a3d;
    const yP = this.block(g, X, Y + 1, 20, 16, 14, 0x7b7266, 0x4f4740, 0x968c80);
    if (has('B3')) {
      // Brand: a rune pillar behind the brazier
      const yR = this.block(g, X - 14, Y + 1, 8, 8, 34, 0x4a4038, 0x30291f, 0x5e5247);
      g.fillStyle(0xff7a3d, 0.5 + 0.5 * glow);
      g.fillRect(X - 15, yR + 8, 2, 4)
        .fillRect(X - 15, yR + 16, 2, 4)
        .fillRect(X - 15, yR + 24, 2, 4);
    }
    g.fillStyle(hot, 0.1 + 0.12 * glow).fillCircle(X, yP - 10, 22 + 3 * glow);
    const bowl = this.block(g, X, yP, 26, 12, 6, 0x6b6258, 0x3f3830, 0x2a2622);
    if (has('R')) g.lineStyle(2, 0x8a8f96, 1).strokeEllipse(X, bowl, 27, 10); // Kindle: iron rim
    if (has('A3')) {
      // Hellfire: horns on the bowl
      g.fillStyle(0x2a2622, 1)
        .fillTriangle(X - 12, bowl, X - 16, bowl - 11, X - 8, bowl - 1)
        .fillTriangle(X + 12, bowl, X + 16, bowl - 11, X + 8, bowl - 1);
    }
    // Flame tongues: each flickers out of phase, with a bright core.
    const n = has('A2') ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 6;
      const fl = 0.8 + 0.2 * Math.sin(time * 13 + i * 2.1 + t.x);
      const h = (15 + 5 * Math.sin(time * 9 + i * 1.7 + t.x) + (has('A3') ? 6 : 0)) * fl;
      const sway = Math.sin(time * 6 + i) * 1.5;
      g.fillStyle(hot, 0.95).fillPoints(
        [
          { x: X + off - 4.5, y: bowl },
          { x: X + off + sway * 0.5, y: bowl - h },
          { x: X + off + 4.5, y: bowl },
        ],
        true,
      );
      g.fillStyle(has('A3') ? 0x3a0a08 : 0xffe27a, 1).fillPoints(
        [
          { x: X + off - 2, y: bowl },
          { x: X + off + sway * 0.4, y: bowl - h * 0.55 },
          { x: X + off + 2, y: bowl },
        ],
        true,
      );
    }
    if (has('B2')) {
      // Ember: sparks rising
      g.fillStyle(0xffd27a, 1);
      for (let i = 0; i < 5; i++) {
        const ph = (time * 0.8 + i * 0.2) % 1;
        g.fillCircle(X + Math.sin(i * 3.1) * 10, bowl - 10 - ph * 30, 1.4 * (1 - ph));
      }
    }
  },

  artLightning(g, X, Y, t, time, has) {
    const flick = 0.6 + 0.4 * Math.sin(time * 19 + t.x * 7) * Math.sin(time * 5 + t.y);
    const yB = this.block(g, X, Y + 1, 18, 14, 8, 0x5b5470, 0x3c3550, 0x736b8c);
    const tipY = yB - 58;
    // Tapered pylon: lit left, dark right.
    g.fillStyle(0x6a6284, 1).fillPoints(
      [
        { x: X - 6, y: yB },
        { x: X, y: tipY },
        { x: X, y: yB + 1 },
      ],
      true,
    );
    g.fillStyle(0x433b5c, 1).fillPoints(
      [
        { x: X, y: tipY },
        { x: X + 6, y: yB },
        { x: X, y: yB + 1 },
      ],
      true,
    );
    if (has('R')) {
      // Charge: copper coils round the pylon
      g.fillStyle(0xd08a4a, 1);
      for (const cy of [yB - 16, yB - 28, yB - 40]) g.fillRect(X - 5, cy, 10, 2);
    }
    if (has('B2')) {
      // Conductor: copper wire wound up the pylon
      g.lineStyle(1, 0xe0a060, 0.9);
      for (let i = 0; i < 5; i++) g.lineBetween(X - 4, yB - 6 - i * 9, X + 4, yB - 11 - i * 9);
    }
    if (has('A2')) {
      // Storm: a second, smaller rod
      g.fillStyle(0x5b5470, 1).fillRect(X + 10, yB - 30, 4, 22);
      g.fillStyle(0xfff06b, 0.6 * flick).fillCircle(X + 12, yB - 32, 4);
    }
    // Orb at the tip, with a pulsing halo and orbiting sparks.
    const oy = tipY - 4;
    g.fillStyle(0xfff06b, 0.22 * flick).fillCircle(X, oy, 17);
    g.fillStyle(0xfff06b, flick).fillCircle(X, oy, 6);
    g.fillStyle(0xffffff, 0.9).fillCircle(X - 1, oy - 1, 2);
    for (let i = 0; i < 3; i++) {
      const a = time * 4 + (i * Math.PI * 2) / 3;
      g.fillStyle(0xfff06b, 0.9).fillCircle(X + Math.cos(a) * 10, oy + Math.sin(a) * 5, 1.4);
    }
    if (has('B3')) g.lineStyle(2, 0xffd34d, 0.5 + 0.5 * flick).strokeCircle(X, oy, 11); // Thunderlord: gold ring
    // Crackling arcs to the side rods, re-drawn with fresh jitter every frame.
    const jag = (x1, y1, x2, y2, seed) => {
      const pts = [{ x: x1, y: y1 }];
      for (let k = 1; k < 4; k++) {
        const f = k / 4;
        pts.push({
          x: x1 + (x2 - x1) * f + (hash(seed, k, 7) - 0.5) * 6,
          y: y1 + (y2 - y1) * f + (hash(seed, k, 8) - 0.5) * 6,
        });
      }
      pts.push({ x: x2, y: y2 });
      return pts;
    };
    const frame = Math.floor(time * 12);
    const arcs = has('A3') ? 3 : 1;
    for (let i = 0; i < arcs; i++) {
      const tx = X + (i % 2 ? 12 : -12),
        ty = yB - 22 - i * 8;
      g.lineStyle(1.2, 0xfff06b, 0.5 + 0.5 * flick).strokePoints(jag(X, oy, tx, ty, frame + i), false);
    }
  },

  // Frees a tower's display objects when it is sold or merged away.
  releaseTower(t) {
    if (t.gfx) t.gfx.destroy();
    if (t.img) t.img.destroy();
    if (t.pimg) t.pimg.destroy();
  },
});
