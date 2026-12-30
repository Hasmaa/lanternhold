// Visual effects: particles, rings, impacts, flashes, float text, coins, weather, water animation, clouds, motes and plant sway.
// The effects react to td:* events (initFx). Owner: ws/fx-juice, except the weather/clouds/motes (ws/light-lens)
// and water/sway/cursorNudge (ws/terrain-diorama) methods; see docs/CONTRACT.md.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

Object.assign(IsoGame.prototype, {
  // A rejected click: the tile flashes red for a moment (drawn in drawAll with the hover tint).
  flashBad(c, r) {
    this.badTile = { c, r, at: this.time ? this.time.now : 0 };
  },

  // A quick coloured flash over the whole screen, fading out.
  flashScreen(color, alpha) {
    if (!this.flashGfx) return;
    this.flashGfx
      .clear()
      .fillStyle(color, 1)
      .fillRect(-1200, -1200, LW + 2400, 640 + 2400);
    alpha = Math.min(alpha, 0.08); // the limit of docs/DESIGN_BIBLE.md for anything that covers the screen
    this.flashGfx.setAlpha(alpha);
    if (this.tweens) this.tweens.add({ targets: this.flashGfx, alpha: 0, duration: 320, ease: 'Quad.easeOut' });
  },

  // Expanding shockwave ring in screen space.
  addShock(sx, sy, color, size, ms) {
    if (W3.on) return;
    this.fx.push({ kind: 'shock', sx, sy, color, size, life: ms, max: ms });
  },

  leakEffect(e) {
    const end = this.path.points[this.path.points.length - 1];
    const p = proj(end.x, end.y);
    this.addShock(p.sx, p.sy - 6, 0xff5a4a, 46, 380);
    this.burst(p.sx, p.sy - 6, 0xb8a27a, 16, 2.6);
    this.flashScreen(0xff3b2e, 0.22);
  },

  bossDeathEffect(sx, sy) {
    this.addShock(sx, sy, 0xffe9a0, 80, 520);
    this.addShock(sx, sy, 0xff7a3d, 48, 360);
    this.burst(sx, sy, 0xffd34d, 46, 4.4);
    this.burst(sx, sy, 0x8a8f96, 30, 2.8, 'smoke');
    this.burst(sx, sy, 0xffffff, 6, 1.2, 'glow');
    this.flashScreen(0xffffff, 0.16);
  },

  boltPts(x1, y1, x2, y2) {
    const out = [{ x: x1, y: y1 }];
    for (let i = 1; i < 5; i++) {
      const k = i / 5;
      out.push({
        x: x1 + (x2 - x1) * k + (Math.random() - 0.5) * 10,
        y: y1 + (y2 - y1) * k + (Math.random() - 0.5) * 10,
      });
    }
    out.push({ x: x2, y: y2 });
    return out;
  },

  // A short side branch off a lightning arc, so the bolt reads as forked rather than a single line.
  forkPts(pts) {
    const b = pts[2];
    return this.boltPts(b.x, b.y, b.x + (Math.random() - 0.5) * 22, b.y + 10 + Math.random() * 12);
  },

  // The game's visual reactions to its events. Each run subscribes once (this.listen drops them on shutdown).
  // In the live 3D world (W3.on) the pictures come from src/world3d/fx*.js; here only texts and coins are left to do.
  initFx() {
    this.initTimeDirector?.();
    this.listen('td:reaction', ({ e, kind, sx, sy }) => {
      if (REACTIONS[kind] && e && e.def) this.reactionTell?.(e, kind, { sx, sy });
    }); // the name of a reaction, a few a second
    this.listen('td:bossPhase', ({ e, phase, kind }) => {
      const k = kind || phase;
      if (e && !this.bossUI && (k === 'summon' || k === 'enrage')) {
        const p = proj(e.x, e.y);
        this.floatText(p.sx, p.sy - 70, k === 'summon' ? 'CALLS FOR HELP' : 'ENRAGED', '#ff8a6b');
      }
    });
    this.listen('td:shot', ({ t, targets }) => this.shotFx(t, targets));
    this.listen('td:impact', (ev) => this.landFx(ev));
    this.listen('td:kill', ({ e }) => this.killFx(e));
    this.listen('td:heal', ({ e, target }) => this.healFx(e, target));
    this.listen('td:build', ({ t }) => {
      const p = proj(t.x, t.y);
      this.burst(p.sx, p.sy, 0xd9c59a, 10, 1.5);
    });
    this.listen('td:sell', ({ t }) => {
      const p = proj(t.x, t.y);
      this.burst(p.sx, p.sy - 20, 0xffd34d, 8, 2);
    });
    this.listen('td:upgrade', ({ t }) => {
      const p = proj(t.x, t.y);
      this.burst(p.sx, p.sy - 30, 0xffd34d, 12, 2.2);
    });
    this.listen('td:merge', ({ b }) => {
      const p = proj(b.x, b.y);
      this.burst(p.sx, p.sy - 16, 0xe8d8ff, 14, 2.4, 'glow');
      this.burst(p.sx, p.sy - 16, b.def.color, 16, 2.6, 'spark');
      this.addShock(p.sx, p.sy - 16, b.def.color, 40, 320);
    });
    this.listen('td:waveStart', () => {
      // a pale ring at the spawn point: the wave is coming
      if (!this.path || !this.path.points.length) return;
      for (const { points } of this.path.lanes || [this.path]) {
        const p = proj(points[0].x, points[0].y);
        this.addShock(p.sx, p.sy - 4, 0xfff0b0, 56, 480);
      }
    });
    this.listen('td:waveClear', (ev) => ev.called || this.waveClearFx(ev));
  },

  // Each tower's muzzle effect and its projectiles (td:shot). Lightning draws its arcs in chain() via zapFx.
  shotFx(t, targets = []) {
    if (W3.on) return;
    const p = proj(t.x, t.y);
    if (t.key === 'archer') {
      this.burst(p.sx, p.sy - 30, 0xf2e6c9, 2, 0.8, 'glow');
      this.burst(p.sx, p.sy - 30, 0xf2e6c9, 6, 1.6, 'dot');
    } else if (t.key === 'cannon') {
      this.burst(p.sx, p.sy - 26, 0xffe0a0, 2, 0.6, 'glow');
      this.burst(p.sx, p.sy - 26, 0x9a9590, 12, 1.6, 'smoke');
      this.burst(p.sx, p.sy - 26, 0xffb347, 10, 2.8, 'spark');
    } else if (t.key === 'frost') {
      this.burst(p.sx, p.sy - 30, 0xbfe9ff, 2, 0.6, 'glow');
      this.burst(p.sx, p.sy - 30, 0xbfe9ff, 12, 2.0, 'shard');
    } else if (t.key === 'fire') {
      this.burst(p.sx, p.sy - 30, 0xff8a3d, 3, 0.8, 'glow');
      this.burst(p.sx, p.sy - 30, 0xff8a3d, 14, 2.2, 'ember');
    } else if (t.key === 'lightning') {
      this.burst(p.sx, p.sy - 40, 0xc9b6ff, 3, 0.8, 'glow');
      this.burst(p.sx, p.sy - 40, 0xc9b6ff, 16, 3.4, 'spark');
    }
    if (t.key === 'cannon') this.addShock(p.sx, p.sy - 34, 0xffe2a8, 16, 240);
    if (t.def.type !== 'lightning') {
      const kind =
        t.def.type === 'phys' && t.key === 'cannon'
          ? 'shell'
          : t.def.type === 'ice'
            ? 'frost'
            : t.def.type === 'fire'
              ? 'flame'
              : 'arrow';
      for (const target of targets) {
        const a2 = proj(target.x, target.y);
        this.fx.push({
          kind,
          x1: p.sx,
          y1: p.sy - 30,
          x2: a2.sx,
          y2: a2.sy - 10,
          color: t.def.color,
          life: 160,
          max: 160,
        });
      }
    }
    // Muzzle flash and a small puff of smoke at the tower top.
    const mx = p.sx + Math.cos(t.aim) * 14,
      my = p.sy - (t.key === 'archer' ? 44 : 36);
    this.fx.push({ kind: 'flash', x: mx, y: my, color: t.def.color, life: 120, max: 120 });
    this.burst(mx, my, 0xd9d9d9, 3, 0.8);
  },

  // A shot lands (td:impact): the element's mark, a splash ring, and a CRIT tag on critical hits.
  landFx({ t, target, sx, sy, crit, splash }) {
    if (!W3.on) this.impactFx(t, sx, sy);
    if (splash > 0 && !W3.on) {
      this.fx.push({ kind: 'ring', x: target.x, y: target.y, r: splash, life: 380, max: 380 });
      this.burst(sx, sy - 8, 0xffa040, 10, 2.5);
    }
    if (crit && !this.popNumber) this.floatText(sx, sy - 30, 'CRIT', '#ffe066');
  },

  // A kill (td:kill): a burst in the enemy's colour, coins flying to the gold counter and the reward floating up.
  killFx(e) {
    const p = proj(e.x, e.y),
      y = p.sy - e.def.r;
    this.burst(p.sx, y, e.def.color, 22, 3.6, 'spark');
    this.burst(p.sx, y, shade(e.def.color, 0.35), 10, 1.8, 'dot');
    this.burst(p.sx, y, 0xfff2c4, 3, 0.8, 'glow'); // a paler puff in the enemy's colour
    if (e.type !== 'boss') this.addShock(p.sx, y, e.def.color, e.def.r * 3, 260);
    this.spawnCoins(p.sx, y, e.def.reward);
    if (e.type === 'boss') this.bossDeathEffect(p.sx, y);
    this.rewardText(p.sx, p.sy - e.def.r * 2 - 10, e.def.reward);
  },

  // A healer's pulse (td:heal): a green ring on the healer and a smaller one on the enemy it mended.
  healFx(e, target) {
    const a = proj(e.x, e.y);
    this.addShock(a.sx, a.sy - e.def.r, 0x5be37a, e.def.r * 3, 300);
    if (target) {
      const b = proj(target.x, target.y);
      this.addShock(b.sx, b.sy - target.def.r, 0x5be37a, target.def.r * 2.5, 300);
    }
  },

  // A cleared wave (td:waveClear): sparks at the exit for a flawless wave, and a gold ring there unless it was the last.
  waveClearFx({ flawless, final }) {
    const end = this.path.points[this.path.points.length - 1],
      p = proj(end.x, end.y);
    if (flawless) {
      this.burst(p.sx, p.sy - 10, 0xffd34d, 18, 2.6, 'spark');
      this.burst(p.sx, p.sy - 10, 0xfff2c4, 4, 0.8, 'glow');
    }
    if (!final) this.addShock(p.sx, p.sy - 6, 0xffd34d, 60, 500);
  },

  // A lightning arc between two screen points. A chain jump also gets a small ring where it lands.
  zapFx(color, x1, y1, x2, y2, jump) {
    if (W3.on) return;
    const pts = this.boltPts(x1, y1, x2, y2);
    this.fx.push({ kind: 'bolt', pts, forks: [this.forkPts(pts)], color, life: 180, max: 180 });
    if (jump) this.fx.push({ kind: 'pop', x: x2, y: y2, color, r0: 2, r1: 11, life: 200, max: 200 });
  },

  // Advances effects, particles and coins by delta ms of game time. While paused (delta 0) everything holds still.
  stepFx(delta) {
    if (delta <= 0) return;
    if (!this.over && !W3.on) {
      for (const e of this.enemies) {
        // embers drift up from burning enemies
        if (!e.burn || this.gameTime >= e.burn.until || Math.random() >= 0.05) continue;
        const bp = proj(e.x, e.y);
        this.burst(bp.sx + (Math.random() - 0.5) * e.def.r, bp.sy - e.def.r, 0xff9a4a, 1, 0.6, 'ember');
      }
    }
    if (this.fx.length) {
      this.fx = this.fx.filter((f) => {
        f.life -= delta;
        return f.life > 0;
      });
      this.capRings();
    }
    if (this.particles.length)
      this.particles = this.particles.filter((p) => {
        p.life -= delta;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.g;
        p.vx *= p.drag;
        p.vy *= p.drag;
        p.rot += p.spin;
        p.size += p.grow;
        return p.life > 0;
      });
    if (this.coins && this.coins.length) {
      const target = this.coinTarget(); // the gold counter in the top bar
      this.coins = this.coins.filter((c) => {
        c.t += delta;
        if (c.t >= c.dur && !c.done) {
          c.done = true;
          this.coinHome?.();
          this.burst(target.x, target.y, 0xffd34d, 3, 1.2);
        }
        return c.t < c.dur;
      });
    }
  },

  burst(sx, sy, color, n, speed, kind = 'dot') {
    if (W3.on) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        s = speed * (0.4 + Math.random());
      const life = kind === 'smoke' ? 800 : kind === 'ember' ? 900 : kind === 'glow' ? 260 : 500;
      this.particles.push({
        ...PARTICLE[kind],
        kind,
        x: sx,
        y: sy,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 1,
        life,
        max: life,
        color,
        rot: Math.random() * 6.28,
        size:
          kind === 'smoke'
            ? 4 + Math.random() * 4
            : kind === 'glow'
              ? 5 + Math.random() * 4
              : 2.2 + Math.random() * 2.8,
      });
    }
    if (this.particles.length > PARTICLE_CAP) this.particles.splice(0, this.particles.length - PARTICLE_CAP);
  },

  // Keeps at most RING_CAP ring-type effects alive; the oldest go first.
  capRings() {
    let n = 0;
    for (const f of this.fx) if (RING_KINDS[f.kind]) n++;
    if (n <= RING_CAP) return;
    let drop = n - RING_CAP;
    this.fx = this.fx.filter((f) => {
      if (drop > 0 && RING_KINDS[f.kind]) {
        drop--;
        return false;
      }
      return true;
    });
  },

  // A hit flash on the enemy, tinted with the tower's colour (drawn in drawEnemy).
  flashHit(e, color) {
    e.flashAt = this.gameTime;
    e.flashTint = color;
  },

  // What lands when a shot reaches its target: a small ring, plus a per-element mark on the ground.
  impactFx(t, sx, sy) {
    const y = sy - 10;
    if (t.key === 'archer') {
      this.fx.push({ kind: 'pop', x: sx, y, color: 0xf2f2e6, r0: 2, r1: 10, life: 220, max: 220 });
      this.burst(sx, y, 0xf2e6c9, 6, 2.0, 'dot');
      this.burst(sx, y, 0xfff2c4, 2, 0.6, 'glow');
    } else if (t.key === 'cannon') {
      this.burst(sx, sy - 4, 0xb8b0a4, 9, 1.4, 'smoke'); // dust from the shell's landing
      this.burst(sx, sy - 4, 0xffcf7a, 3, 0.6, 'glow');
      this.burst(sx, sy - 4, 0xffa040, 10, 3.0, 'spark');
    } else if (t.key === 'frost') {
      const ang = [0, 1, 2, 3, 4].map(() => Math.random() * Math.PI * 2);
      this.fx.push({ kind: 'crack', x: sx, y: sy - 2, ang, life: 450, max: 450 });
      this.fx.push({ kind: 'pop', x: sx, y, color: 0xdff6ff, r0: 3, r1: 9, life: 260, max: 260 });
    } else if (t.key === 'fire') {
      this.fx.push({ kind: 'scorch', x: sx, y: sy - 2, life: 500, max: 500 });
      this.burst(sx, y, 0xff8a3d, 10, 2.2, 'ember');
      this.burst(sx, y, 0xffb060, 3, 0.6, 'glow');
    }
  },

  // Gold for kills: kills close together in time and place share one growing number, and separate numbers keep apart.
  rewardText(x, y, gold) {
    const now = this.time ? Number(this.time.now) || 0 : 0;
    const live = (this.rewards = (this.rewards || []).filter((q) => q.t.active !== false && now - q.at < 800));
    const near = live.find((q) => now - q.at < 420 && Math.abs(q.x - x) < 64 && Math.abs(q.y - y) < 48);
    const rise = (q) => {
      if (!this.tweens) return;
      if (q.tw) q.tw.stop();
      q.t
        .setAlpha(1)
        .setY(q.y)
        .setScale(q.n > 1 ? 1.3 : 0.6);
      this.tweens.add({ targets: q.t, scale: 1, duration: 160, ease: 'Back.easeOut' });
      q.tw = this.tweens.add({
        targets: q.t,
        y: q.y - 26,
        alpha: { from: 1, to: 0, ease: 'Cubic.easeIn' },
        duration: 850,
        ease: 'Cubic.easeOut',
        onComplete: () => q.t.destroy(),
      });
    };
    if (near) {
      near.gold += gold;
      near.n++;
      near.at = now;
      near.t.setText('+' + near.gold);
      near.t.setFontSize(Math.min(20, 15 + near.n) + 'px');
      rise(near);
      return;
    }
    let px = x,
      py = y;
    for (let i = 1; i <= 6 && live.some((q) => Math.abs(q.x - px) < 38 && Math.abs(q.y - py) < 22); i++) {
      px = x + (i % 2 ? 1 : -1) * 22 * Math.ceil(i / 2);
      py = y - 9 * i;
    } // fan out
    const t = this.add
      .text(px, py, '+' + gold, {
        fontFamily: FONT,
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffe066',
        stroke: '#2a1405',
        strokeThickness: 3.5,
      })
      .setOrigin(0.5)
      .setDepth(950);
    t.worldText = true;
    const q = { t, x: px, y: py, gold, n: 1, at: now };
    live.push(q);
    rise(q);
  },

  // The name of a reaction. The first three of each kind in a run are lessons: large and slow. After that the words are a
  // murmur under the fight: a repeat near one that still shows only makes that one swell, no more than three show at once
  // (two in a crowd), a new one waits a moment for the last, and in a crowd they are smaller and gone in half the time.
  // All of it on the wall clock, so triple speed does not bring triple the words.
  reactionWord(x, y, text, color, kind) {
    if (this.banner && this.banner.foe) return; // a boss is being introduced: nothing is written over his picture
    const now = this.time ? Number(this.time.now) || 0 : 0,
      told = this.wordsTold || (this.wordsTold = {}),
      n = told[kind] || 0;
    const live = (this.words = (this.words || []).filter((q) => q.t.active !== false && now < q.until)),
      first = n < 3,
      crowd = this.enemies.length > 14;
    const near = live.find((q) => q.kind === kind && Math.abs(q.x - x) < 150 && Math.abs(q.y - y) < 90);
    if (near) {
      if (this.tweens && now - near.beat > 200) {
        near.beat = now;
        this.tweens.add({ targets: near.t, scale: { from: 1.15, to: 1 }, duration: 180, ease: 'Cubic.easeOut' });
      }
      return;
    }
    if (live.length >= (first ? 4 : crowd ? 2 : 3) || (!first && now - (this.wordAt ?? -1e9) < (crowd ? 450 : 200)))
      return;
    for (let i = 0; i < 3 && live.some((q) => Math.abs(q.x - x) < 100 && Math.abs(q.y - y) < 18); i++) y -= 18; // never on top of another
    told[kind] = n + 1;
    this.wordAt = now;
    const ms = first ? 1300 : crowd ? 450 : 750,
      t = this.add
        .text(x, y, text, {
          fontFamily: FONT,
          fontSize: first ? '16px' : crowd ? '11px' : '13px',
          fontStyle: 'bold',
          color,
          stroke: '#1a0f06',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(950)
        .setAlpha(first ? 1 : 0.85);
    t.worldText = true;
    live.push({ t, x, y, kind, until: now + ms, beat: now });
    if (this.tweens) {
      this.tweens.add({ targets: t, y: y - (first ? 26 : 16), duration: ms, ease: 'Cubic.easeOut' });
      this.tweens.add({
        targets: t,
        alpha: 0,
        delay: ms * 0.6,
        duration: ms * 0.4,
        ease: 'Cubic.easeIn',
        onComplete: () => t.destroy(),
      });
    }
  },

  floatText(x, y, text, color) {
    const t = this.add
      .text(x, y, text, {
        fontFamily: FONT,
        fontSize: '14px',
        fontStyle: 'bold',
        color,
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(950);
    t.worldText = true;
    if (this.tweens) {
      this.tweens.add({ targets: t, y: y - 28, alpha: 0, duration: 800, onComplete: () => t.destroy() });
    }
  },

  // ---------- per-frame drawing ----------
  drawMotes(time) {
    const g = this.moteGfx.clear();
    for (let i = 0; i < 26; i++) {
      const x = (hash(i, 1, 5) * LW + time * (8 + hash(i, 2, 5) * 10)) % LW;
      const y = 60 + hash(i, 3, 5) * 540 + Math.sin(time * 0.8 + i) * 12;
      g.fillStyle(0xf4ffd6, 0.18 + 0.12 * Math.sin(time * 2 + i)).fillCircle(x, y, 1 + hash(i, 4, 5) * 1.5);
    }
  },

  // Hover nudge: a plant leans away from the cursor within radius px, up to max. Eased per object, so it springs back.
  cursorNudge(obj, x, y, radius, max) {
    const c = this.cursorW;
    let target = 0;
    if (c) {
      const f = Math.max(0, 1 - Math.hypot(x - c.x, y - c.y) / radius);
      target = f * f * (x >= c.x ? 1 : -1) * max;
    }
    obj.hov = (obj.hov || 0) + (target - (obj.hov || 0)) * 0.18;
    return obj.hov;
  },

  // Trees lean with the gusts: crowns move, the base stays on the ground. Calm weather keeps a slight idle sway.
  swayForests(time) {
    const k = this.weather ? this.weather.kind : null;
    const amp = k === 'storm' ? 0.24 : k === 'wind' ? 0.14 : 0.03;
    const gust = 0.6 + 0.4 * Math.sin(time * 0.35); // slow gusts over the faster sway
    for (const o of this.mapObjs) {
      if (!o.forestTrees) continue;
      if (!o.forestImgs) o.clear(); // [3D PROPS] baked tree images are not redrawn, only leaned
      for (const t of o.forestTrees) {
        t.sway =
          amp * gust * Math.sin(time * 2.2 + t.ph) +
          this.cursorNudge(t, o.forestP.sx + t.dx, o.forestP.sy + t.dy, 120, 0.28);
        // [3D PROPS] A baked tree leans from its base: the image rotates about its origin, by the same sway as the 2D tree's top.
        if (t.img) t.img.setRotation(t.sway * 0.8);
        else this.drawTree(o, t, o.forestP.sx + t.dx, o.forestP.sy + t.dy);
      }
    }
  },

  drawWeather(time) {
    const g = this.weatherGfx.clear();
    const k = this.weather.kind;
    if (this.season === 0 && k !== 'snow') {
      // winter: a light fall of snow under any weather
      g.fillStyle(0xffffff, 0.75);
      for (let i = 0; i < 24; i++)
        g.fillCircle(
          hash(i, 4, 12) * LW + Math.sin(time * 0.9 + i) * 10,
          ((hash(i, 5, 12) * 700 + time * 38) % 700) + 40,
          1.3 + hash(i, 6, 12),
        );
    }
    if (!k) return;
    if (k === 'rain' || k === 'storm') {
      for (let i = 0; i < 70; i++) {
        const y = ((hash(i, 2, 9) * 700 + time * 720) % 700) + 40;
        const x = ((hash(i, 3, 9) * 1000 + time * 110) % 1000) - 20;
        g.lineStyle(1, 0xbfd9ff, 0.35).lineBetween(x, y, x - 6, y + 14);
      }
    }
    if (k === 'storm') {
      const t = time % 4.5;
      if (t < 0.14) g.fillStyle(0xffffff, 0.22 * (1 - t / 0.14)).fillRect(0, HUD_H, LW, LH - HUD_H);
    }
    if (k === 'snow') {
      for (let i = 0; i < 55; i++) {
        const y = ((hash(i, 4, 9) * 700 + time * 46) % 700) + 40;
        const x = hash(i, 5, 9) * LW + Math.sin(time * 1.3 + i) * 14;
        g.fillStyle(0xffffff, 0.8).fillCircle(x, y, 1.5 + hash(i, 6, 9) * 1.5);
      }
    }
    if (k === 'wind') {
      for (let i = 0; i < 32; i++) {
        const x = ((hash(i, 7, 9) * 1100 + time * 420) % 1100) - 60;
        const y = 60 + hash(i, 8, 9) * 560;
        g.lineStyle(1.5, 0xf4ffd6, 0.25).lineBetween(x, y, x + 34, y - 3);
      }
    }
    if (k === 'fog') {
      g.fillStyle(0xcfd8dc, 0.2).fillRect(0, HUD_H, LW, LH - HUD_H);
      for (let i = 0; i < 6; i++) {
        const x = ((hash(i, 9, 9) * 1200 + time * 14) % 1200) - 120;
        const y = 120 + hash(i, 10, 9) * 420;
        g.fillStyle(0xffffff, 0.08).fillEllipse(x, y, 380, 110);
      }
    }
    if (k === 'heat') {
      g.fillStyle(0xff8a3d, 0.07 + 0.03 * Math.sin(time * 2)).fillRect(0, HUD_H, LW, LH - HUD_H);
      for (let i = 0; i < 6; i++) {
        const y = 120 + i * 80 + Math.sin(time * 2 + i) * 6;
        g.lineStyle(1, 0xffd39a, 0.18).lineBetween(0, y, LW, y + 3);
      }
    }
  },

  // Per frame, water only animates: foam pulses along each shore, ripples and glints drift over the
  // precomputed tile lists (no allocations, no per-tile base fills).
  drawWater(t) {
    const g = this.waterGfx.clear();
    const pal = this.pal;
    for (const e of this.shoreEdges) {
      const f = 0.5 + 0.5 * Math.sin(t * 2.2 + e.ph);
      g.lineStyle(4, pal.foam, 0.12 + 0.12 * f).lineBetween(e.ax, e.ay, e.bx, e.by);
      g.lineStyle(1.6, 0xffffff, 0.3 + 0.4 * f).lineBetween(e.ax, e.ay, e.bx, e.by);
    }
    for (const w of this.waterAnim) {
      for (let k = 0; k < 3; k++) {
        // moving ripples
        const u = w.c + 0.2 + 0.6 * ((k + 0.5) / 3);
        const v = w.r + 0.5 + 0.25 * Math.sin(t * 2 + k * 2 + w.c);
        g.lineStyle(1.5, 0xcfe9ff, 0.3 + 0.25 * Math.sin(t * 3 + k)).lineBetween(
          projX(u - 0.12, v),
          projY(u - 0.12, v),
          projX(u + 0.12, v),
          projY(u + 0.12, v),
        );
      }
      // A sun glint that drifts across the surface; on winter ice it is a larger, colder shine.
      const gu = w.c + 0.5 + 0.3 * Math.sin(t * 0.7 + w.c),
        gv = w.r + 0.5 + 0.25 * Math.cos(t * 0.9 + w.r);
      g.fillStyle(pal.glint, 0.35 + 0.35 * Math.sin(t * 4 + w.c + w.r)).fillCircle(
        projX(gu, gv),
        projY(gu, gv),
        this.season === 0 ? 2.4 : 1.5,
      );
    }
  },

  drawClouds(time) {
    const g = this.cloudGfx.clear();
    for (let i = 0; i < 6; i++) {
      const x = ((hash(i, 11, 3) * (LW + 500) + time * (14 + hash(i, 12, 3) * 10)) % (LW + 500)) - 250;
      const y = 90 + hash(i, 13, 3) * 480;
      const sc = 0.8 + hash(i, 14, 3) * 0.6;
      g.fillStyle(0x000000, 0.045).fillEllipse(x, y, 320 * sc, 120 * sc);
      g.fillStyle(0x000000, 0.035).fillEllipse(x + 110 * sc, y + 20, 200 * sc, 90 * sc);
    }
  },

  // World position of the gold counter (a fixed screen point, converted through the main camera).
  coinTarget() {
    const cam = this.cameras && this.cameras.main;
    if (!cam) return { x: 64, y: 28 };
    const c = this.hudIcons && this.hudIcons.coin; // the coin on the board, where the HUD put it
    return c ? cam.getWorldPoint(c.x * PX, c.y * PX) : cam.getWorldPoint(64, 28);
  },

  // Gold coins that pop out of a dead enemy, arc to the gold counter and add a small sparkle on arrival.
  spawnCoins(sx, sy, reward, up = 1) {
    if (!this.coins) this.coins = [];
    const n = Math.max(3, Math.min(7, Math.round(reward / 3)));
    for (let i = 0; i < n; i++) {
      this.coins.push({
        x0: sx + (Math.random() - 0.5) * 12,
        y0: sy + (Math.random() - 0.5) * 6,
        t: -(i * 45 + Math.random() * 60),
        dur: 460 + Math.random() * 160,
        arc: up * (22 + Math.random() * 22),
        spin: Math.random() * 6.28,
        done: false,
      });
    }
  },

  // Draws shots, rings and ground marks (fxGfx), particles (particleGfx, glowGfx) and the flying coins.
  drawFx(time) {
    const fg = this.fxGfx.clear();
    for (const f of this.fx) {
      const a = f.life / f.max;
      const k = 1 - a; // 0 at launch, 1 at impact
      const arc = (u, h) => ({ x: f.x1 + (f.x2 - f.x1) * u, y: f.y1 + (f.y2 - f.y1) * u - Math.sin(u * Math.PI) * h });
      if (f.kind === 'arrow') {
        const head = arc(k, 16),
          tail = arc(Math.max(0, k - 0.2), 16);
        fg.lineStyle(2, 0xf2f2e6, 0.9).lineBetween(tail.x, tail.y, head.x, head.y);
        fg.fillStyle(0xffffff, 1).fillCircle(head.x, head.y, 2);
        if (k > 0.96) fg.fillStyle(0xf2f2e6, a).fillCircle(f.x2, f.y2, 3); // impact flick
      } else if (f.kind === 'shell') {
        const head = arc(k, 26);
        for (let i = 1; i <= 4; i++) {
          const tp = arc(Math.max(0, k - i * 0.07), 26);
          fg.fillStyle(0xcfcfcf, 0.35 * (1 - i / 5)).fillCircle(tp.x, tp.y + i * 0.5, 2 + i * 0.7); // smoke trail
        }
        fg.fillStyle(0x222222, 1).fillCircle(head.x, head.y, 3.5);
      } else if (f.kind === 'frost') {
        const head = arc(k, 10);
        for (let i = 0; i < 5; i++) {
          const tp = arc(Math.max(0, k - i * 0.05), 10);
          const jx = (hash(i, Math.floor(k * 12), 3) - 0.5) * 4;
          fg.fillStyle(0xbfeaff, 0.9 * (1 - i / 5)).fillCircle(tp.x + jx, tp.y, 2 - i * 0.3);
        }
        fg.fillStyle(0xffffff, 1).fillCircle(head.x, head.y, 2.2);
        if (k > 0.96) fg.lineStyle(1, 0xffffff, a).strokeCircle(f.x2, f.y2, 6 * (1 - a) + 2);
      } else if (f.kind === 'flame') {
        for (let i = 0; i < 5; i++) {
          const tp = arc(Math.max(0, k - i * 0.06), 4);
          const wob = Math.sin(k * 14 + i) * 2;
          fg.fillStyle(i ? 0xff7a3d : 0xffe27a, 0.9 * (1 - i / 6)).fillCircle(tp.x + wob, tp.y, 3.5 * (1 - i / 6));
        }
      } else if (f.kind === 'bolt') {
        fg.lineStyle(3, 0xffffff, a).strokePoints(f.pts, false);
        fg.lineStyle(1.5, f.color, a).strokePoints(f.pts, false);
        if (f.forks) for (const fk of f.forks) fg.lineStyle(1, f.color, a * 0.8).strokePoints(fk, false);
      } else if (f.kind === 'pop') {
        // small impact ring, in screen space
        const rr = f.r0 + (f.r1 - f.r0) * k;
        fg.lineStyle(1 + 1.5 * a, f.color, a).strokeEllipse(f.x, f.y, rr * 2, rr * 1.1);
        fg.fillStyle(f.color, 0.25 * a).fillCircle(f.x, f.y, 2 * a + 1);
      } else if (f.kind === 'scorch') {
        // a dark mark on the ground that fades, with a few embers left
        fg.fillStyle(0x140a04, 0.3 * a).fillEllipse(f.x, f.y, 24, 10);
        for (let i = 0; i < 3; i++)
          fg.fillStyle(0xff8a3d, a * 0.8).fillCircle(f.x + (i - 1) * 6, f.y - 2 - k * 6 * (i + 1) * 0.5, 1.2);
      } else if (f.kind === 'crack') {
        // ice cracks radiating across the ground
        const L = 3 + 9 * Math.min(1, k * 3);
        for (const an of f.ang)
          fg.lineStyle(1, 0xe8f8ff, 0.85 * a).lineBetween(
            f.x,
            f.y,
            f.x + Math.cos(an) * L,
            f.y + Math.sin(an) * L * 0.5,
          );
      } else if (f.kind === 'flash') {
        fg.fillStyle(0xfff3b0, 0.9 * a).fillCircle(f.x, f.y, 4 + 6 * (1 - a));
      } else if (f.kind === 'shock') {
        const k = 1 - a;
        const rx = f.size * (0.2 + 0.8 * k);
        fg.fillStyle(f.color, 0.12 * a).fillEllipse(f.sx, f.sy, rx * 2, rx * 0.9);
        fg.lineStyle(1 + 3 * a, f.color, a).strokeEllipse(f.sx, f.sy, rx * 2, rx * 0.9);
      } else if (f.kind === 'ring') {
        const p = proj(f.x, f.y);
        const rr = f.r * (1 - a * 0.6);
        fg.lineStyle(2, 0xffa040, a).strokeEllipse(p.sx, p.sy, rr * TW, rr * TH);
        fg.fillStyle(0xff8c00, 0.15 * a).fillEllipse(p.sx, p.sy, f.r * TW, f.r * TH);
      }
    }
    const pg = this.particleGfx.clear();
    const gg = this.glowGfx.clear();
    for (const q of this.particles) {
      const a = q.life / q.max;
      if (q.kind === 'glow') {
        gg.fillStyle(q.color, 0.16 * a).fillCircle(q.x, q.y, q.size * 2.2);
        gg.fillStyle(q.color, 0.5 * a).fillCircle(q.x, q.y, q.size * 0.9);
      } else if (q.kind === 'smoke') {
        pg.fillStyle(q.color, 0.2 * a).fillCircle(q.x, q.y, q.size * 1.25);
        pg.fillStyle(q.color, 0.16 * a).fillCircle(q.x - q.size * 0.2, q.y - q.size * 0.15, q.size * 0.7);
      } else if (q.kind === 'spark') {
        // A bright streak with a faint halo, so sparks read as hot.
        gg.lineStyle(4, q.color, 0.22 * a).lineBetween(q.x, q.y, q.x - q.vx * 2.6, q.y - q.vy * 2.6);
        gg.lineStyle(1.8, 0xfff2c4, a).lineBetween(q.x, q.y, q.x - q.vx * 2.2, q.y - q.vy * 2.2);
      } else if (q.kind === 'shard') {
        const c = Math.cos(q.rot),
          sn = Math.sin(q.rot),
          r = q.size * 1.8;
        pg.fillStyle(q.color, a).fillPoints(
          [
            { x: q.x + c * r, y: q.y + sn * r },
            { x: q.x - sn * r * 0.6, y: q.y + c * r * 0.6 },
            { x: q.x - c * r, y: q.y - sn * r },
            { x: q.x + sn * r * 0.6, y: q.y - c * r * 0.6 },
          ],
          true,
        );
      } else if (q.kind === 'ember') {
        const flick = a * (0.65 + 0.35 * Math.sin(q.life * 0.05));
        gg.fillStyle(q.color, 0.2 * flick).fillCircle(q.x, q.y, q.size * 2);
        gg.fillStyle(0xffd9a0, 0.8 * flick).fillCircle(q.x, q.y, q.size * 0.6);
      } else pg.fillStyle(q.color, a).fillCircle(q.x, q.y, q.size);
    }
    this.drawCoins(pg);
  },

  // The coins flying to the gold counter. g is the particle layer, already cleared by drawFx; in the 3D world it is cleared here.
  drawCoins(g) {
    const pg = g || this.particleGfx.clear();
    if (this.coins && this.coins.length) {
      const target = this.coinTarget();
      for (const c of this.coins) {
        if (c.t < 0) continue;
        const k = Math.min(1, c.t / c.dur),
          e = k * k; // accelerate into the counter
        const x = c.x0 + (target.x - c.x0) * e;
        const y = c.y0 + (target.y - c.y0) * e - Math.sin(Math.PI * k) * c.arc;
        const squash = Math.max(0.25, Math.abs(Math.cos(c.spin + k * 9)));
        const a = k > 0.85 ? (1 - k) / 0.15 : 1;
        const r = 5 * (1 - 0.35 * k);
        pg.fillStyle(0x8a5a00, a).fillEllipse(x, y, r * 2 * squash, r * 2);
        pg.fillStyle(0xffd34d, a).fillEllipse(x, y, Math.max(1, r * 2 * squash - 2), r * 2 - 2);
        pg.fillStyle(0xfff3b0, 0.9 * a).fillCircle(x - squash, y - 2, 1.2);
      }
    }
  },
});
