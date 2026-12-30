// World 3D: how towers and their people take part. A tower lands with weight when its last piece sits, and those beside it
// jump; a perfect wave is cheered, from the keep outwards; a boss makes everybody duck. Drawing only, the rules never read it.
//
//   W3.feel.read(t)            -> { up, sq, cheer, duck }, for towers.js: how high the tower hops (world units), how much it is
//                              squeezed (0.1 = a tenth lower), and what its people do (0..1). The same object every time.
//   W3.feel.kick(t, wait, power, up)   a tower takes a push after `wait` seconds; up = how high it hops
//   W3.feel.after(wait, fn)    calls fn `wait` seconds from now, as long as this run is on the screen
//   W3.feel.leaps              towers on their way into another one: [{ a, b, u }], u runs 0..1 (towers.js draws them)
//   W3.feel.keep               0..1, the people at the keep dance (landmarks.js)
// Everything runs on real time, so it is as short at triple speed as at single speed. Nothing here waits for anything.
'use strict';

(() => {
  const BUILT = 0.66,
    REBUILT = 0.8, // as in towers.js
    CROWNED = 0.7, // a last upgrade: the new tower falls from the sky and lands after this long
    FUSED = 0.5, // the second tower of a fusion lands in the first
    CHEER = 2.1,
    DUCK = 0.95,
    OUT = { up: 0, sq: 0, cheer: 0, duck: 0 };
  const list = new WeakMap(); // tower -> { kicks: [{ at, power, up }], cheerAt, duckAt }
  let clock = 0,
    scene = null,
    keepAt = -9;
  const ruffles = [], // the ground answers a landing: { at, x, y, power }
    due = []; // { at, fn }, see after
  const of = (t) => {
    let q = list.get(t);
    if (!q) list.set(t, (q = { kicks: [], cheerAt: -9, duckAt: -9 }));
    return q;
  };
  // Down fast, a little too high, still again after half a second.
  const spring = (u) => (u <= 0 || u > 0.7 ? 0 : 1.45 * Math.exp(-7 * u) * Math.sin(17 * u));
  const swell = (u, len, rise, fall) => (u <= 0 || u >= len ? 0 : Math.min(1, u / rise, (len - u) / fall));

  const feel = (W3.feel = {
    keep: 0,
    CROWNED,
    leaps: [],
    after(wait, fn) {
      due.push({ at: clock + wait, fn });
    },
    kick(t, wait, power, up = 0) {
      const k = of(t).kicks;
      if (k.length > 3) k.shift();
      k.push({ at: clock + wait, power, up });
    },
    read(t) {
      OUT.up = OUT.sq = OUT.cheer = OUT.duck = 0;
      const q = list.get(t);
      if (!q) return OUT;
      for (let i = q.kicks.length - 1; i >= 0; i--) {
        const k = q.kicks[i],
          u = clock - k.at;
        if (u > 1) {
          q.kicks.splice(i, 1);
          continue;
        }
        if (k.up && u > 0 && u < 0.26) OUT.up += k.up * Math.sin((u / 0.26) * Math.PI);
        OUT.sq += k.power * spring(k.up ? u - 0.22 : u);
      }
      if (scene && !scene.waveActive) OUT.cheer = swell(clock - q.cheerAt, CHEER, 0.12, 0.3); // a fast player's next wave ends the party
      OUT.duck = swell(clock - q.duckAt, DUCK, 0.09, 0.35);
      return OUT;
    },
  });

  // The tower t comes down with this much weight, `wait` seconds from now: it gives, its neighbours hop, the grass bends.
  function land(t, wait, power) {
    feel.kick(t, wait, power);
    ruffles.push({ at: clock + wait, x: t.x, y: t.y, power });
    for (const o of scene.towers) {
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      if (o !== t && d < 1.8) feel.kick(o, wait + 0.03 + d * 0.04, power * 0.4, 13 * power * (1.9 - d));
    }
  }
  const ends = () => {
    const p = scene.path.points;
    return p[p.length - 1];
  };
  const duck = (e) => {
    for (const t of scene.towers) of(t).duckAt = clock + 0.03 * Math.hypot(t.x - e.x, t.y - e.y);
  };
  const HANDLERS = {
    'td:build': ({ t }) => land(t, BUILT, 0.16),
    'td:upgrade': ({ t, id }) => {
      feel.kick(t, 0, 0.09); // it takes a breath at once, long before the new parts land
      if (/4$/.test(id || '')) land(t, CROWNED, 0.26);
      else land(t, REBUILT, 0.15);
    },
    'td:merge': ({ a, b }) => {
      feel.kick(a, 0, 0.09);
      if (b) feel.leaps.push({ a, b, u: 0 });
      land(a, FUSED, 0.24);
    },
    'td:waveClear': ({ flawless, final, called }) => {
      if (called || (!flawless && !final)) return;
      const p = ends();
      keepAt = clock;
      for (const t of scene.towers) {
        const wait = 0.1 + 0.055 * Math.hypot(t.x - p.x, t.y - p.y);
        of(t).cheerAt = clock + wait;
        for (let i = 0; i < 2; i++) feel.kick(t, wait + i * 0.42, 0.06, 5);
      }
    },
    'td:bossBreak': ({ e }) => {
      for (const t of scene.towers) {
        const d = Math.hypot(t.x - e.x, t.y - e.y);
        if (d < 4.5) feel.kick(t, 0.05 + 0.05 * d, 0.07, 6);
      }
    },
    'td:bossDeath': ({ e }) => {
      keepAt = clock;
      for (const t of scene.towers) {
        const wait = 0.25 + 0.05 * Math.hypot(t.x - e.x, t.y - e.y);
        for (let i = 0; i < 3; i++) feel.kick(t, wait + i * 0.42, 0.06, 6);
      }
    },
    'td:bossSpawn': ({ e }) => duck(e),
    'td:bossPhase': ({ e }) => duck(e),
  };
  const leave = () => {
    if (scene) for (const n in HANDLERS) scene.events.off(n, HANDLERS[n]);
    scene = null;
    ruffles.length = due.length = feel.leaps.length = 0;
    keepAt = -9;
  };
  W3.register('feel', {
    init() {},
    rebuild() {},
    frame(W, game, time, dt) {
      if (game !== W.game) return; // a picture of one tower, not the island
      clock += Math.min(0.1, dt);
      if (scene !== game) {
        leave();
        if (game.events && game.events.on && !game.isW3Menu) {
          scene = game;
          for (const n in HANDLERS) game.events.on(n, HANDLERS[n]);
          game.events.once('shutdown', leave);
        }
      }
      feel.keep = swell(clock - keepAt, CHEER, 0.2, 0.4);
      for (let i = ruffles.length - 1; i >= 0; i--)
        if (clock >= ruffles[i].at) {
          const q = ruffles.splice(i, 1)[0];
          if (W.rustle) W.rustle(q.x, q.y, 1.8 * q.power);
        }
      for (let i = 0; i < due.length; i++) if (clock >= due[i].at) due.splice(i--, 1)[0].fn();
      for (let i = feel.leaps.length - 1; i >= 0; i--) {
        const q = feel.leaps[i];
        q.u += Math.min(0.1, dt) / FUSED;
        if (q.u >= 1) feel.leaps.splice(i, 1);
      }
    },
  });
})();
