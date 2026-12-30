// World 3D: the special ground of an island (rules in src/rules/grounds.js), low models a tower can stand on.
//   sandbank   pale sand with shells and posts; at high tide water stands over it
//   hot vent   a cracked basalt crust with embers under it, brighter in a wave of eruption
//   deep soil  dark furrows with sprouts; the sprouts grow with the tower that stands there
//   plinth     a black stone step with a violet inlay, bright while its tower stands alone
// One draw for each body and one for what changes. What happens round them (eruption, tide, the forest's answer, the King's
// darkness) is in island_events.js; here are only the thin smoke of a vent and the ring round a new tower.
'use strict';

(() => {
  let W,
    T,
    U,
    root,
    still,
    seenKey = '',
    n = 0;
  const TAU = Math.PI * 2,
    stand = [], // { o, g, part, k }
    cache = new Map();
  const rnd = () => W.hash2(++n * 1.73, 3.1),
    jit = (a) => (rnd() - 0.5) * a,
    pick = (l) => l[Math.floor(rnd() * l.length) % l.length];
  function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  }
  // A low mound with a ragged rim: height h in the middle, 0 at radius r.
  function mound(r, h, ragged = 0.12, k = 28) {
    const g = new T.CylinderGeometry(r * 0.8, r, h, k, 1),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)),
        f = 1 + ragged * (Math.sin(a * 3 + r) * 0.6 + Math.sin(a * 7 + 1.3) * 0.4);
      p.setX(i, p.getX(i) * f);
      p.setZ(i, p.getZ(i) * f);
    }
    g.computeVertexNormals();
    return g;
  }
  const MODEL = {
    tide(g) {
      const sand = W.mat(0xf2dca4, 1, 0, 0.03, 0.35),
        wet = W.mat(0xc8a878, 0.7, 0, 0, 0.3),
        wood = W.mat(0x7a5a40, 0.95),
        shell = [0xf8e8dc, 0xf0b8a0, 0xe8d0f0].map((c) => W.mat(c, 0.5, 0, 0.05, 0.4)),
        star = W.mat(0xf07848, 0.8, 0, 0.08, 0.4);
      add(g, mound(19, 1, 0.05), wet, 0, 0.2, 0);
      add(g, mound(17, 1.9, 0.07), sand, 0, 0.6, 0);
      for (let i = 0; i < 4; i++)
        add(g, new T.TorusGeometry(12.6 - i * 2.4, 0.22, 3, 30), wet, 0, 1.52, 0, Math.PI / 2);
      for (const [x, z, h] of [
        [-14.4, -14, 13],
        [14.6, -14, 10],
        [-14, 14.6, 8.4],
      ]) {
        add(g, new T.CylinderGeometry(1.1, 1.5, h, 7), wood, x, h / 2, z, jit(0.2), 0, jit(0.2));
        add(g, new T.TorusGeometry(1.4, 0.45, 4, 9), shell[0], x, h * 0.72, z, Math.PI / 2);
      }
      for (let i = 0; i < 7; i++) {
        const a = 0.2 + rnd() * 1.6,
          r = 12.6 + rnd() * 2.6;
        add(
          g,
          new T.ConeGeometry(1.2 + rnd() * 0.9, 2.2, 7),
          pick(shell),
          Math.cos(a) * r,
          1.5,
          Math.sin(a) * r,
          1.2 + jit(0.6),
          rnd() * 6,
          0,
        );
      }
      for (let i = 0; i < 5; i++)
        add(
          g,
          new T.ConeGeometry(0.62, 2.5, 4),
          star,
          13.4 + Math.cos((i / 5) * TAU) * 1.1,
          1.5,
          4.4 + Math.sin((i / 5) * TAU) * 1.1,
          Math.PI / 2,
          0,
          -(i / 5) * TAU + Math.PI / 2,
        );
    },
    vent(g, part) {
      const crust = [0x3a3034, 0x453a3c, 0x2f282c].map((c) => W.mat(c, 0.95, 0, 0, 0.1)),
        lava = W.mat(0xff6a1c, 0.8, 0, 2.6, 0);
      add(g, mound(18.6, 0.9, 0.06), crust[2], 0, 0.2, 0);
      for (let i = 0; i < 11; i++) {
        // plates of crust with the glow between them
        const a = (i / 11) * TAU + jit(0.12),
          r = 15 + jit(1.2),
          h = Math.sin(a - 0.8) < 0 ? 5 + rnd() * 5 : 1.6 + rnd() * 1.5; // tall behind, low in front
        add(
          g,
          new T.CylinderGeometry(2.7 + rnd() * 0.7, 3.3 + rnd() * 0.6, h, 5),
          pick(crust),
          Math.cos(a) * r,
          h * 0.45,
          Math.sin(a) * r,
          jit(0.16),
          rnd() * 6,
          jit(0.16),
        );
      }
      add(part, new T.CylinderGeometry(16.6, 17, 0.5, 26), lava, 0, 0.75, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        add(g, new T.CylinderGeometry(2.8, 3.4, 1.3, 5), pick(crust), Math.cos(a) * 6, 0.9, Math.sin(a) * 6, 0, a, 0);
      }
      add(g, new T.CylinderGeometry(2.6, 3, 1.3, 6), crust[1], 0, 0.9, 0);
    },
    soil(g, part) {
      const earth = [0x4a2f1e, 0x5a3a24, 0x3e2718].map((c) => W.mat(c, 1, 0, 0, 0.5)),
        leaf = [0x7cc850, 0x98dc60, 0x5cac40].map((c) => W.mat(c, 0.8, 0, 0.1, 0.4)),
        cap = W.mat(0xe06a50, 0.7, 0, 0.08, 0.4),
        stem = W.mat(0xf4e6cc, 0.9);
      add(g, mound(19, 1.2, 0.06), earth[2], 0, 0.2, 0);
      for (let i = 0; i < 4; i++) {
        const r = 16 - i * 3.4;
        add(g, new T.TorusGeometry(r, 1.15, 4, 26), earth[i % 2], 0, 0.5, 0, Math.PI / 2);
      }
      for (let i = 0; i < 3; i++) {
        const a = 2.6 + i * 1.9,
          x = Math.cos(a) * 17,
          z = Math.sin(a) * 17;
        add(g, new T.CylinderGeometry(0.8, 1, 4, 6), stem, x, 2.4, z);
        add(g, new T.SphereGeometry(2.7, 9, 5, 0, TAU, 0, Math.PI / 2), cap, x, 4, z);
      }
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU + jit(0.2),
          r = i % 2 ? 16.6 : 13.8,
          h = 5.4 + rnd() * 3.4;
        for (const s of [-1, 1])
          add(
            part,
            new T.ConeGeometry(1.35, h, 4),
            leaf[i % 3],
            Math.cos(a) * r + s,
            h * 0.42,
            Math.sin(a) * r,
            0,
            a,
            -s * 0.5,
          );
      }
    },
    plinth(g, part) {
      const st = [0x2c2838, 0x383246, 0x242030].map((c) => W.mat(c, 0.45, 0.15, 0, 0.5)),
        glow = W.mat(0xa27cff, 0.4, 0, 2, 0),
        gold = W.mat(0xd8b060, 0.35, 0.9, 0.08, 0.3);
      add(g, new T.CylinderGeometry(18.4, 19.2, 1.4, 8), st[0], 0, 0.4, 0, 0, Math.PI / 8);
      add(g, new T.CylinderGeometry(16, 16.8, 1.6, 8), st[1], 0, 1.4, 0, 0, Math.PI / 8);
      add(g, new T.TorusGeometry(16.8, 0.45, 4, 8), gold, 0, 1.4, 0, Math.PI / 2, 0, Math.PI / 8);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        add(g, new T.CylinderGeometry(1.3, 2.5, 10, 4), st[2], Math.cos(a) * 19, 5, Math.sin(a) * 19, 0, a, 0);
        add(part, new T.OctahedronGeometry(2), glow, Math.cos(a) * 19, 12, Math.sin(a) * 19);
      }
      add(part, new T.TorusGeometry(13.6, 0.8, 4, 40), glow, 0, 2.3, 0, Math.PI / 2);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        add(part, new T.BoxGeometry(3, 0.5, 1), glow, Math.cos(a) * 10.6, 2.1, Math.sin(a) * 10.6, 0, -a, 0);
      }
    },
  };
  function modelOf(kind) {
    if (!cache.has(kind)) {
      n = kind.length * 50;
      const g = new T.Group(),
        p = new T.Group();
      MODEL[kind](g, p);
      const geo = (q) => {
        if (!q.children.length) return null;
        const out = W.merge(q);
        out.userData.keep = true;
        return out;
      };
      cache.set(kind, { body: geo(g), part: geo(p) });
    }
    return cache.get(kind);
  }
  function mesh(geo, mat, parent, cast) {
    const m = new T.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    m.frustumCulled = false;
    parent.add(m);
    return m;
  }
  // A slow ring of light round every place nobody has built on: the same sign on every island.
  let halo = null;
  function makeHalo() {
    const m = new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
    m.blending = T.AdditiveBlending;
    halo = { geo: new T.RingGeometry(19.6, 22.4, 48).rotateX(-Math.PI / 2), mat: m };
    halo.geo.userData.keep = true;
  }
  function* place(game) {
    W.clear(root);
    stand.length = 0;
    for (const o of game.grounds || []) {
      const g = new T.Group(),
        m = modelOf(o.kind),
        q = { o, g, part: null, k: 1, next: 0 };
      W.pos(o.x, o.y, -0.3, g.position);
      root.add(g);
      mesh(m.body, still, g, true);
      if (m.part) q.part = mesh(m.part, still, g, false);
      q.halo = mesh(halo.geo, halo.mat, g, false);
      q.halo.position.y = 2.2;
      halo.mat.color.set(o.def.color);
      stand.push(q);
      yield;
    }
  }

  W3.register('grounds', {
    init(w) {
      W = w;
      T = w.T;
      U = w.U;
      root = new T.Group();
      W.scene.add(root);
      still = W.mergedMat({ snow: 1 });
      makeHalo();
    },
    *rebuild(w, game, what) {
      if (!what.map) return;
      const key = W.turn ? W.turn.key(game) : '';
      if (key === seenKey && stand.length === (game.grounds || []).length) {
        stand.forEach((q, i) => (q.o = game.grounds[i]));
        return;
      }
      seenKey = key;
      yield* place(game);
    },
    frame(w, game, time, dt) {
      if (!stand.length) return;
      halo.mat.opacity = 0.5 + 0.25 * Math.sin(time * 2.2);
      const ev = W.event;
      stand.forEach((q, i) => {
        const o = q.o,
          t = game.towerAt(o.c, o.r),
          ease = 1 - Math.exp(-dt * 2.6),
          p = q.g.position;
        if (q.halo.visible !== !t) q.halo.visible = !t;
        if (o.kind === 'soil') {
          const lit = ev.grow(i), // the light of the roots has reached it: the sprouts shoot up and shine
            to = (t ? 0.75 + 0.08 * Math.min(10, t.grown || 0) : 0.6) + 0.9 * lit;
          if (lit > 0) W.light(p.x, p.y + 12, p.z, 0x8cf060, 0.07 * lit, 120);
          if (Math.abs(to - q.k) > 0.002) {
            q.k += (to - q.k) * ease;
            q.part.scale.set(1, q.k, 1);
          }
        } else if (o.kind === 'vent') {
          q.k += (1 + 1.4 * ev.heat - q.k) * ease;
          q.part.position.y = 0.5 * (q.k - 1); // the lava rises between the plates
          W.light(
            p.x,
            p.y + 7,
            p.z,
            0xff6a20,
            0.05 * q.k * (0.8 + 0.2 * Math.sin(time * 3.1 + o.c * 2)),
            80 + 30 * (q.k - 1),
          );
        } else if (o.kind === 'plinth') {
          const lit = t && game.loneAt(o.c, o.r) ? 1 : 0;
          q.k += (lit - q.k) * ease;
          q.part.position.y = -0.5 + 0.5 * q.k; // the inlay sinks when a neighbour takes its strength
          W.light(p.x, p.y + 8, p.z, 0x9a70ff, 0.02 + 0.05 * q.k, 80);
        }
      });
    },
    stand,
  });

  // ---------- smoke, splashes, growth ----------
  W3.fxParts = W3.fxParts || [];
  const part = {
    init(k) {
      this.K = k;
    },
    clear() {
      for (const q of stand) q.next = 0;
    },
    frame() {
      const K = part.K;
      if (!K) return;
      const now = K.now();
      for (const q of stand) {
        if (q.o.kind !== 'vent' || now < q.next) continue;
        q.next = now + K.rnd(420, 760);
        const a = K.rnd(6.28),
          s = proj(q.o.x + Math.cos(a) * 0.36, q.o.y + Math.sin(a) * 0.36),
          d = K.spawn(K.PUFF, s.sx, s.sy, 3, 0x9a8a88, K.rnd(1100, 1800));
        d.vz = K.rnd(12, 20);
        d.vx = K.rnd(2, 7);
        d.size = 2;
        d.end = K.rnd(6, 9);
        d.alpha = 0.22;
      }
    },
    on: {
      'td:build': ({ t }) => {
        const K = part.K,
          o = K && t && stand.find((q) => q.o.c === t.c && q.o.r === t.r);
        if (!o) return;
        const p = proj(t.x, t.y);
        K.ring(p.sx, p.sy, 40, o.o.def.color, 1.4, 700, 0.5, 160);
        K.twinkles(p.sx, p.sy, 22, 52, 14, o.o.def.color, 1100, 2);
      },
    },
  };
  W3.fxParts.push(part);
})();
