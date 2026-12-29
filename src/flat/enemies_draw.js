// Enemy drawing: baked 3D figures, sprite keys and per-frame enemy rendering.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

Object.assign(IsoGame.prototype, {
  // ---------- simulation ----------
  loadEnemySprites() {
    if (typeof this.textures.addBase64 !== 'function') return;
    if (typeof ENEMY_SPRITE_DATA !== 'undefined') {
      for (const k of Object.keys(ENEMY_SPRITE_DATA)) {
        if (!this.textures.exists('en_' + k)) this.textures.addBase64('en_' + k, ENEMY_SPRITE_DATA[k]);
      }
    }
    if (typeof TOWER_SPRITE_DATA !== 'undefined') {
      for (const k of Object.keys(TOWER_SPRITE_DATA)) {
        if (!this.textures.exists('tw_' + k)) this.textures.addBase64('tw_' + k, TOWER_SPRITE_DATA[k]);
      }
    }
  },

  // The texture key for an enemy's sprite, or null while the art is not ready (the drawn blob is used instead).
  enemySpriteKey(e, frame = 0) {
    // The baked 3D figure (enemy_render.js) when it is ready; frame 0 or 1 is the walk pose; otherwise the PixelLab sprite.
    if (typeof EnemyRender !== 'undefined' && this.textures && typeof this.textures.addCanvas === 'function') {
      const f = frame & 1;
      const key = 'en3d_' + e.type + '_' + f;
      const cv = EnemyRender.readyFrame ? EnemyRender.readyFrame(e.type, f) : EnemyRender.ready(e.type);
      if (cv && !this.textures.exists(key)) this.textures.addCanvas(key, cv);
      if (cv && this.textures.exists(key)) return key;
    }
    const k = e.type === 'tank' ? 'grunt' : e.type;
    const key = 'en_' + k;
    return this.textures && typeof this.textures.exists === 'function' && this.textures.exists(key) ? key : null;
  },

  drawEnemy(e, time) {
    if (e.deadAt !== undefined) {
      // death: rise, flatten and fade out
      const dk = Math.min(1, (this.gameTime - e.deadAt) / DEATH_MS);
      e.gfx.setAlpha(1 - dk).setY(-dk * 14);
      e.kick = Math.max(e.kick || 0, 0.6);
    } else {
      e.gfx.setAlpha(1).setY(0);
    }
    const g = e.gfx.clear();
    const p = proj(e.x, e.y);
    const look = enemyLook(e);
    const r = e.def.r * look.sc;
    e.gfx.setDepth(e.x + e.y + 0.5);
    const stunned = this.gameTime < e.stunUntil;
    const phase = time * 9 * e.def.speed + e.phase;
    const step = stunned ? 0 : Math.sin(phase);
    const bob = stunned ? 0 : Math.abs(step) * 2.5;
    const cy = p.sy - r - bob;
    const kk = e.kick || 0;
    e.kick = kk * 0.82;
    const contact = stunned ? 0 : 1 - Math.abs(step); // 1 when a foot lands
    const sqX = 1 + kk * 0.3 + 0.09 * contact,
      sqY = 1 - kk * 0.25 - 0.09 * contact;
    const isBoss = e.type === 'boss';
    if (isBoss) g.fillStyle(0xff3b2e, 0.12 + 0.06 * Math.sin(time * 3)).fillCircle(p.sx, cy, r * 2.1);
    // Shadow, squashed a little on each step.
    this.shadowBlob(g, p.sx + r * 0.6, p.sy + 1, r * 1.25 * (1 - bob * 0.02), r * 0.45, 0.3 - bob * 0.03);
    const sk = this.enemySpriteKey(e, Math.sin(phase) >= 0 ? 0 : 1); // walk pose swaps with each leg swing
    if (sk) {
      // The PixelLab sprite replaces the blob: it bobs with the step, faces the walking direction and fades with the death.
      if (!e.spr) e.spr = this.add.image(0, 0, sk).setOrigin(0.5, 1);
      const spr = e.spr;
      if (spr.texture.key !== sk) spr.setTexture(sk);
      const dk2 = e.deadAt !== undefined ? Math.min(1, (this.gameTime - e.deadAt) / DEATH_MS) : 0;
      spr.setTint(e.type === 'tank' && sk === 'en_grunt' ? 0x9a6ac0 : 0xffffff); // the 3D tank is baked purple already
      // Most PixelLab art faces right; the red goblin (grunt and tank art) is drawn facing left, so it mirrors.
      const goblin = e.type === 'grunt' || e.type === 'tank';
      spr.setFlipX(goblin ? e.face > 0 : e.face < 0);
      spr.setScale((ENEMY_SPRITE_H[e.type === 'tank' ? 'tank' : e.type] * look.sc) / spr.height);
      spr
        .setPosition(p.sx, p.sy + 3 - bob * 0.8 - dk2 * 14)
        .setAlpha(1 - dk2)
        .setDepth(e.x + e.y + 0.51);
    }
    if (!sk) {
      // Legs swing in opposite directions, with a dark outline.
      const base = look.base;
      const leg = shade(base, -0.55);
      // A limping enemy drags its left leg: a shorter swing and a lift.
      const stepL = look.limp ? step * 0.35 : step,
        dragL = look.limp ? 1.2 : 0;
      g.fillStyle(0x000000, 0.35).fillEllipse(p.sx - r * 0.45, p.sy - 1 + stepL * 1.5 + dragL, r * 0.66, r * 0.4);
      g.fillEllipse(p.sx + r * 0.45, p.sy - 1 - step * 1.5, r * 0.66, r * 0.4);
      g.fillStyle(leg, 1).fillEllipse(p.sx - r * 0.45, p.sy - 1 + stepL * 1.5 + dragL, r * 0.6, r * 0.35);
      g.fillEllipse(p.sx + r * 0.45, p.sy - 1 - step * 1.5, r * 0.6, r * 0.35);
      // Body: outline, dark base, lit top-left, belly shade and a specular highlight.
      g.fillStyle(0x000000, 0.4).fillCircle(p.sx, cy + 1, r + 1.4);
      g.fillStyle(shadeFace(base), 1).fillEllipse(p.sx, cy, r * 2 * sqX, r * 2 * sqY);
      g.fillStyle(litFace(base), 1).fillEllipse(p.sx - r * 0.12, cy - r * 0.12, r * 1.64 * sqX, r * 1.64 * sqY);
      g.fillStyle(shade(base, -0.4), 0.6).fillEllipse(p.sx, cy + r * 0.55, r * 1.5, r * 0.6);
      g.fillStyle(shade(base, 0.45), 0.7).fillEllipse(p.sx - r * 0.35, cy - r * 0.4, r * 0.4, r * 0.25);
      if (e.def.armored) {
        g.lineStyle(2, 0xb9b0c8, 0.9).strokeCircle(p.sx, cy, r - 1);
        g.lineStyle(1.2, 0xe4dcf0, 0.7).strokeEllipse(p.sx, cy - r * 0.2, r * 1.2, r * 0.5);
      }
      if (e.def.horned && look.variant !== 1) {
        // the crown variant has no horns
        g.fillStyle(0x000000, 0.4).fillTriangle(
          p.sx - r * 0.7,
          cy - r * 0.6,
          p.sx - r * 0.9,
          cy - r * 1.5,
          p.sx - r * 0.2,
          cy - r * 0.9,
        );
        g.fillTriangle(p.sx + r * 0.7, cy - r * 0.6, p.sx + r * 0.9, cy - r * 1.5, p.sx + r * 0.2, cy - r * 0.9);
        g.fillStyle(0xf2ecd8, 1).fillTriangle(
          p.sx - r * 0.7,
          cy - r * 0.6,
          p.sx - r * 0.9,
          cy - r * 1.5,
          p.sx - r * 0.2,
          cy - r * 0.9,
        );
        g.fillTriangle(p.sx + r * 0.7, cy - r * 0.6, p.sx + r * 0.9, cy - r * 1.5, p.sx + r * 0.2, cy - r * 0.9);
      }
      drawEnemyTrim(g, e, look, p.sx, cy, r, time);
    }
    // Hit flash: a short overlay tinted with the tower that hit it. Burn ticks do not flash.
    const flashK = e.flashAt !== undefined ? 1 - (this.gameTime - e.flashAt) / 110 : 0;
    if (flashK > 0) g.fillStyle(e.flashTint || 0xffffff, 0.75 * flashK).fillCircle(p.sx, cy, r + 0.5);
    if (!sk) {
      // Eyes follow the walking direction and have a shine.
      const ex = e.face * r * 0.3;
      g.fillStyle(0xffffff, 1)
        .fillCircle(p.sx - r * 0.3 + ex * 0.3, cy - r * 0.15, r * 0.24)
        .fillCircle(p.sx + r * 0.3 + ex * 0.3, cy - r * 0.15, r * 0.24);
      g.fillStyle(0x111111, 1)
        .fillCircle(p.sx - r * 0.3 + ex, cy - r * 0.15, r * 0.12)
        .fillCircle(p.sx + r * 0.3 + ex, cy - r * 0.15, r * 0.12);
      g.fillStyle(0xffffff, 0.9)
        .fillCircle(p.sx - r * 0.3 + ex + 0.8, cy - r * 0.3, 0.7)
        .fillCircle(p.sx + r * 0.3 + ex + 0.8, cy - r * 0.3, 0.7);
    }
    if (e.shield > 0) {
      // a blue shield arc over the head, shrinking as the shield breaks
      g.lineStyle(2.5, 0x4da6ff, 0.95).beginPath();
      g.arc(p.sx, cy, r + 3, Math.PI, Math.PI + Math.PI * (e.shield / e.shieldMax), false);
      g.strokePath();
    }
    if (e.def.heal) {
      // a green pulse ring while the healer waits for its next mend
      const hp1 = 0.5 + 0.5 * Math.sin(time * 5 + e.phase);
      g.lineStyle(1.5, 0x5be37a, 0.2 + 0.4 * hp1).strokeCircle(p.sx, cy, r + 3 + hp1 * 4);
    }
    if (e.slowUntil > this.gameTime) {
      // frost: a cold ring that breathes while the slow lasts
      const pl = 0.5 + 0.5 * Math.sin(time * 7 + e.phase);
      g.lineStyle(2, 0x9fe3ff, 0.55 + 0.35 * pl).strokeCircle(p.sx, cy, r + 2);
      g.lineStyle(1, 0xdff6ff, 0.25 * pl).strokeCircle(p.sx, cy, r + 5 + pl);
    }
    if (e.burn && this.gameTime < e.burn.until) {
      for (let i = 0; i < 3; i++) {
        const fx = p.sx + (i - 1) * r * 0.6,
          fy = cy - r - 4 - Math.abs(Math.sin(time * 14 + i)) * 4;
        g.fillStyle(0xff7a3d, 0.9).fillCircle(fx, fy, 2.2);
        g.fillStyle(0xffe27a, 0.9).fillCircle(fx, fy + 0.6, 1);
      }
    }
    if (stunned) for (let i = 0; i < 2; i++) g.fillStyle(0xfff06b, 1).fillCircle(p.sx + (i ? r : -r), cy - r - 6, 2);
    // Health bar.
    const w = Math.max(24, r * 2),
      frac = Math.max(0, e.hp / e.maxHp);
    g.fillStyle(0x000000, 0.6).fillRect(p.sx - w / 2 - 1, cy - r - 11, w + 2, 6);
    g.fillStyle(frac > 0.5 ? 0x4cd964 : frac > 0.25 ? 0xf5c451 : 0xe5533d, 1).fillRect(
      p.sx - w / 2,
      cy - r - 10,
      w * frac,
      4,
    );
    g.fillStyle(0xffffff, 0.35).fillRect(p.sx - w / 2, cy - r - 10, w * frac, 1);
  },

  // Frees an enemy's display objects when it leaves play (it got out, or its death animation ended).
  releaseEnemy(e) {
    if (e.gfx) e.gfx.destroy();
    if (e.spr) e.spr.destroy();
  },
});
