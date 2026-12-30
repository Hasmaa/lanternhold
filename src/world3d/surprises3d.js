// World 3D: what happens round the two surprises (rules in src/rules/surprises.js, bodies in surprise_figures.js).
//   W.carried(t, game, p, q)   where a tower is drawn that a hauler has: it moves p and turns q, and returns its size.
//                              towers.js asks it for every tower. A tower that is free again flies home from there.
//   the night wave             light and air of a night (W.moodOf), and one light and one ring for everything that shines: none for foes
//   the effects                coins that drop from the thief's sack, a ring where a missing tower belongs, and the moments
//                              when the gold or the tower comes back
'use strict';

W3.fxParts = W3.fxParts || [];
(() => {
  W3.LOAD = 44; // how much taller a hauler is with a tower (enemies.js)
  const SMALL = 0.78, // size of a tower on the shoulders
    UP = 520; // ms until it is up there
  const ease = (u) => u * u * (3 - 2 * u),
    clamp01 = (v) => Math.min(1, Math.max(0, v));
  const homing = new Map(), // tower -> { x, y, z, at, ms }: on its way back
    last = new Map(); // tower -> where it was drawn last
  let W = null,
    axis = null;

  function carried(t, game, p, q) {
    const e = t.carried,
      now = game.gameTime;
    if (!e) {
      const h = homing.get(t);
      if (!h) return 1;
      const u = (now - h.at) / h.ms;
      if (u >= 1 || u < 0) {
        homing.delete(t);
        return 1;
      }
      const k = ease(u);
      p.set(h.x + (p.x - h.x) * k, h.y + (p.y - h.y) * k + 70 * Math.sin(Math.PI * u), h.z + (p.z - h.z) * k);
      return SMALL + (0.999 - SMALL) * k;
    }
    const u = ease(clamp01((now - t.hauledAt) / UP)),
      x = e.x + (e.w3ox || 0),
      y = e.y + (e.w3oy || 0),
      step = Math.sin((e.walkedTo - e.travel) * 6.2),
      sx = x * W.U,
      sy = W.heightAt(x, y) + 59 * (e.w3 ? e.w3.sc : 1) * TDSettings.get('foeSize') + 1.6 * Math.abs(step),
      sz = y * W.U;
    p.set(p.x + (sx - p.x) * u, p.y + (sy - p.y) * u + 26 * Math.sin(Math.PI * u), p.z + (sz - p.z) * u);
    if (axis) q.setFromAxisAngle(axis, 0.05 * step * u);
    let l = last.get(t);
    if (!l) last.set(t, (l = {}));
    l.x = p.x;
    l.y = p.y;
    l.z = p.z;
    return 0.999 + (SMALL - 0.999) * u;
  }
  // How dark it is: 1 in a night wave, some of it already while the player builds for one.
  const nightOf = (game) => {
    if (!game || !game.darkNow || game.isW3Menu || game.over) return 0;
    if (game.waveActive) return game.darkNow() ? 1 : 0;
    const s = game.surpriseFor(game.wave + 1);
    return s && s.type === 'dark' ? 0.4 : 0;
  };
  // Moonlight over a season's own light. The core moves from one to the other by itself.
  const NIGHT = { sun: 0x8fa8ff, sunI: 0.95, sky: 0x5068e0, gnd: 0x283068, fill: 0.31, haze: 0x1c2650, expo: 0.62 },
    nights = {};
  function moonlit(m, key, k) {
    const mix = (a, b) => {
      const c = new W.T.Color(a);
      return c.lerp(new W.T.Color(b), k).getHex();
    };
    return (nights[key] = {
      ...m,
      sun: mix(m.sun, NIGHT.sun),
      sky: mix(m.sky, NIGHT.sky),
      gnd: mix(m.gnd, NIGHT.gnd),
      haze: mix(m.haze, NIGHT.haze),
      sunI: m.sunI + (NIGHT.sunI - m.sunI) * k,
      fill: m.fill + (NIGHT.fill - m.fill) * k,
      expo: m.expo + (NIGHT.expo - m.expo) * k,
    });
  }
  const LAMP = {
    keep: [0xffc878, 56, 0.34],
    fire: [0xffa050, 38, 0.24],
    beacon: [0xffd890, 50, 0.28],
    wren: [0xffd890, 28, 0.24],
  };
  W3.register('surprises3d', {
    init(w) {
      W = w;
      const day = W.moodOf;
      W.moodOf = (base, s) => {
        const m = day(base, s),
          k = nightOf(W.game);
        if (!k) return m;
        const key = W.biome + s + k;
        return nights[key] || moonlit(m, key, k);
      };
      axis = new W.T.Vector3(1, 0, 1).normalize();
      W.carried = carried;
    },
    frame(w, game) {
      W.night = nightOf(game);
      if (!W.night || game !== W.game) return;
      for (const l of game.darkLights()) {
        const [hex, up, power] = LAMP[l.kind];
        W.light(l.x * W.U, W.heightAt(l.x, l.y) + up, l.y * W.U, hex, power * W.night * W.night, l.r * W.U * 1.7);
      }
    },
  });

  let K = null,
    next = 0;
  const at = { x: 0, y: 0 };
  W3.fxParts.push({
    init(k) {
      K = k;
    },
    clear() {
      next = 0;
      homing.clear();
      last.clear();
    },
    frame(game) {
      if (!K || !game.enemies) return;
      const now = K.now();
      if (W && W.night) {
        for (const l of game.darkLights()) {
          const p = proj(l.x, l.y),
            r = l.r * 34;
          K.put(K.ground, K.RING, p.sx, p.sy, r, r, 0, 0.12, 0.1, 0xffc878, 1.3, 0.5 * W.night + 0.12, 0.5);
        }
      }
      for (const e of game.enemies) {
        if (e.hp <= 0 || !e.back) continue;
        const p = K.foeAt(e, at),
          hex = e.type === 'thief' ? 0xffc040 : 0x5fd0f0;
        K.put(K.ground, K.RING, p.x, p.y, 21, 21, 0, 0.3, 0.2, hex, 1.6, 0.9, 0.5);
        if (e.type === 'thief' && now > next) {
          next = now + 170;
          K.twinkles(p.x, p.y, 8, 26, 1, 0xffd45a, 700, 2.6); // the way it took can be seen for a moment
        }
      }
      // The tower a hauler is after: a ring that beats, and while it lifts, one that closes in as the time runs out.
      for (const e of game.enemies) {
        const t = e.hp > 0 && !e.back && e.aim;
        if (!t) continue;
        const p = proj(t.x, t.y),
          left = e.lifting ? clamp01((e.liftAt - game.gameTime) / SURPRISE.hauler.lift) : 1,
          beat = 0.5 + 0.5 * Math.sin(now / (e.lifting ? 90 : 240)),
          ring = (r, a) => K.put(K.ground, K.RING, p.sx, p.sy, r, r, 0, 0.3, 0.2, 0x5fd0f0, 1.8, a, 0.5);
        ring(31 + 3 * beat, 0.6 + 0.4 * beat);
        if (e.lifting) ring(31 + 34 * left, 0.95);
      }
      // Where a missing tower belongs.
      for (const t of game.towers || []) {
        if (!t.carried) continue;
        const p = proj(t.x, t.y),
          beat = 0.5 + 0.5 * Math.sin(now / 240);
        K.put(
          K.ground,
          K.RING,
          p.sx,
          p.sy,
          24 + 3 * beat,
          24 + 3 * beat,
          0,
          0.3,
          0.2,
          0x5fd0f0,
          1.4,
          0.55 + 0.35 * beat,
          0.5,
        );
      }
    },
    on: {
      'td:steal': ({ e }) => {
        if (!K || !e) return;
        const p = K.foeAt(e, at);
        K.coins(p.x, p.y, 14, 8, 60);
        K.ring(p.x, p.y, 44, 0xffc040, 1.5, 520, 0.6);
      },
      'td:stealBack': ({ e }) => {
        if (!K || !e) return;
        const p = K.foeAt(e, at);
        K.coins(p.x, p.y, 26, 30, 130);
        K.ring(p.x, p.y, 64, 0xffc040, 1.7, 700, 0.7);
        K.twinkles(p.x, p.y, 26, 70, 26, 0xffd45a, 1200, 2.4);
      },
      'td:haul': ({ t }) => {
        if (!K || !t) return;
        const p = proj(t.x, t.y);
        K.dustRing(p.sx, p.sy, 34, 16, 0xb59a78, 0.45);
      },
      'td:haulBack': ({ t, ms }) => {
        const l = t && last.get(t);
        if (!K || !t) return;
        if (l) homing.set(t, { x: l.x, y: l.y, z: l.z, at: K.scene().gameTime, ms });
        last.delete(t);
        const p = proj(t.x, t.y);
        K.after(ms, () => {
          K.dustRing(p.sx, p.sy, 40, 18, 0xb59a78, 0.5);
          K.ring(p.sx, p.sy, 60, 0xffd890, 1.6, 640, 0.8);
          K.twinkles(p.sx, p.sy, 26, 64, 18, 0xffd45a, 1000, 2.2);
        });
      },
      'td:haulGone': ({ t }) => {
        last.delete(t);
      },
    },
  });
})();
