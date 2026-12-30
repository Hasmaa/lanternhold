// Time director: short slow motion for the few moments that deserve it, never for an ordinary kill, and never with the
// camera. create() starts it through initFx; update() multiplies game time by tScale() (1 = normal).
//
//   slowmo(preset, at)   starts a preset; at (optional) = { x, y } in tiles. A stronger one replaces a weaker one.
//   td:slowmo { preset, scale, ms, x, y }   is sent when one starts, so sound, music and pictures can lean into it.
//
// At speed x2 and x3 a boss's wind-up would be over before anyone can answer it. While the player has something in hand that
// breaks it (canAnswer in bosses.js), the game eases down to about x1, and picks its speed up again afterwards.
//
// Its clock is real time (Phaser's preupdate), so speed x2 does not shorten it and a pause holds it. The setting
// "Reduce motion" turns it off. Part of the IsoGame scene: methods go on IsoGame.prototype.
'use strict';

// scale: how slow at the bottom. inMs, holdMs, outMs: the way down, the stay, the way back up (real time).
globalThis.SLOWMO = {
  METEOR: { rank: 1, scale: 0.5, inMs: 40, holdMs: 110, outMs: 240 },
  BOSS_DEATH: { rank: 2, scale: 0.35, inMs: 60, holdMs: 420, outMs: 620 },
  DEFEAT: { rank: 3, scale: 0.3, inMs: 120, holdMs: 500, outMs: 800 },
  FINAL_KILL: { rank: 4, scale: 0.22, inMs: 50, holdMs: 620, outMs: 900 },
};

const TELL_SPEED = 1.1, // how fast the game runs while a boss can be answered
  TELL_MS = 200; // the way down and back up

Object.assign(IsoGame.prototype, {
  initTimeDirector() {
    this.slow = { p: null, t: 0, live: false };
    this.tell = 0; // 0: the chosen speed, 1: held at TELL_SPEED
    this.listen('preupdate', (time, delta) => {
      const s = this.slow;
      s.live = true;
      const to = this.speed > TELL_SPEED && !this.over && this.enemies.some((e) => e.cast && this.canAnswer(e)) ? 1 : 0,
        by = (delta || 0) / TELL_MS;
      this.tell = to > this.tell ? Math.min(to, this.tell + by) : Math.max(to, this.tell - by);
      if (!s.p || this.paused || this.choosing) return;
      s.t += Math.min(100, delta || 0);
      if (s.t >= s.p.inMs + s.p.holdMs + s.p.outMs) s.p = null;
    });
    this.listen('td:kill', ({ e }) => {
      if (this.isLastKill(e)) this.slowmo('FINAL_KILL', e);
    });
    this.listen('td:bossDeath', ({ e }) => this.slowmo('BOSS_DEATH', e));
    this.listen('td:end', ({ won }) => {
      if (!won) this.slowmo('DEFEAT');
    });
    // The meteor only holds time when it really hits a crowd.
    this.listen('td:ability', ({ kind, phase, x, y, radius }) => {
      if (kind !== 'meteor' || phase !== 'impact') return;
      let n = 0;
      for (const e of this.enemies) if (Math.hypot(e.x - x, e.y - y) <= (radius || 1.6)) n++;
      if (n >= 5) this.slowmo('METEOR', { x, y });
    });
  },

  // The last foe of the last wave: nobody waits at the gate and nobody else is on the road. An endless run has none.
  isLastKill(e) {
    if (!(this.wave >= TOTAL_WAVES) || !this.waveActive || this.over || (this.queue && this.queue.length)) return false;
    for (const o of this.enemies) if (o !== e && o.hp > 0 && !o.leaked) return false;
    return !(e && (e.type === 'splitter' || (e.def && e.def.splits))); // it still falls apart into others
  },

  slowmo(name, at) {
    const p = SLOWMO[name],
      s = this.slow;
    if (!p || !s || !s.live || (typeof Anim !== 'undefined' && Anim.reduced())) return false; // without a running clock it would never end
    if (s.p && s.p.rank >= p.rank) return false;
    s.p = p;
    s.t = 0;
    this.events.emit('td:slowmo', {
      preset: name,
      scale: p.scale,
      ms: p.inMs + p.holdMs + p.outMs,
      x: at ? at.x : undefined,
      y: at ? at.y : undefined,
    });
    return true;
  },

  // How fast the game will run during this boss's wind-up, for the sound that swells with it.
  castSpeed(e) {
    return this.slow && this.slow.live && this.speed > TELL_SPEED && e.cast && this.canAnswer(e)
      ? TELL_SPEED
      : this.speed;
  },

  tScale() {
    const s = this.slow,
      p = s && s.p,
      tell = this.tell > 0 && this.speed > TELL_SPEED ? 1 + (TELL_SPEED / this.speed - 1) * this.tell : 1;
    if (!p) return tell;
    const k = s.t < p.inMs ? s.t / p.inMs : s.t < p.inMs + p.holdMs ? 1 : 1 - (s.t - p.inMs - p.holdMs) / p.outMs,
      e = k * k * (3 - 2 * k);
    return Math.min(tell, 1 + (p.scale - 1) * Math.max(0, Math.min(1, e)));
  },
});
