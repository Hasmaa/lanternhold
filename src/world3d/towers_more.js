// World 3D towers, second part: the third branches, the masteries (A4, B4, C4), the Thorn and the Beacon.
// towers.js calls W3.moreTowers(K) once and hands over its modelling kit, materials and pose helpers. It returns
//   parts()              shared small parts (hawk, petals, coins ...), added to P after the materials exist
//   grow(type, d, has)   adds a third branch or a mastery to the model d that towers.js made for the lower tiers
//   make.thorn / .beacon the two newer towers, in the same form as the builders in towers.js
//   pose[type](m)        extra animation; returns true when it replaces the usual pose of that tower
// Extra fields of a model: top (height above h), lamp [colour, power] (the light it throws on its surroundings).
// The conventions are those of towers.js: models face +x, stand on y = 0, 1 unit = 1 logical px, S is the tower being posed.
'use strict';

W3.moreTowers = (K) => {
  const {
    W,
    M,
    P,
    C,
    S,
    TAU,
    D,
    lerp,
    ss,
    clamp01,
    easeOut,
    kit,
    one,
    put,
    solid,
    link,
    stand,
    aimAt,
    flame,
    spark,
    halo,
    ringlight,
    arc,
    crew,
    bowman,
    tipOf,
    gem,
    turned,
    geoFrom,
    billow,
    drift,
    icicle,
    slab,
    pick,
    steam,
  } = K;
  const cos = Math.cos,
    sin = Math.sin,
    H = (i, j) => W.hash2(i, j);
  const round = (n, fn, ph = 0) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + ph) / n) * TAU;
      fn(cos(a), sin(a), a, i);
    }
  };
  // Cut like a gem but without the shading data that only the ice material reads.
  const cut = (...a) => {
    const g = gem(...a);
    g.deleteAttribute('color');
    return g;
  };
  // A shot in one curve: 1 at once, back to 0 after ms.
  const after = (ms) => (S.since < 1e5 ? Math.exp(-S.since / ms) : 0);

  // ---------- modelling helpers ----------
  // A tube along pts that tapers from r0 to r1.
  function taper(k, pts, r0, r1, m, n = 18, s = 7) {
    const T = W.T,
      curve = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))),
      g = new T.TubeGeometry(curve, n, 1, s, false),
      p = g.attributes.position,
      c = new T.Vector3();
    for (let i = 0; i <= n; i++) {
      curve.getPointAt(i / n, c);
      const r = lerp(r0, r1, i / n) * (1 + 0.1 * sin(i * 2.3));
      for (let j = 0; j <= s; j++) {
        const q = i * (s + 1) + j;
        p.setXYZ(q, c.x + (p.getX(q) - c.x) * r, c.y + (p.getY(q) - c.y) * r, c.z + (p.getZ(q) - c.z) * r);
      }
    }
    k.add(g, m);
    return curve;
  }
  // A briar: a tapering stem with thorns and, on the last part, leaves.
  function briar(k, pts, r0, r1, m, { thorns = 8, leaves = 0, id = 1, size = 1 } = {}) {
    const T = W.T,
      curve = taper(k, pts, r0, r1, m),
      c = new T.Vector3(),
      t = new T.Vector3(),
      d = new T.Vector3();
    const side = (u, a) => {
      curve.getPointAt(u, c);
      curve.getTangentAt(u, t);
      d.set(cos(a), 0.35, sin(a)).cross(t);
      if (d.lengthSq() < 0.01) d.set(0, 1, 0);
      d.normalize();
      return lerp(r0, r1, u);
    };
    for (let i = 0; i < thorns; i++) {
      const r = side((i + 0.5) / thorns, i * 2.4 + id),
        l = (1.5 + r * 0.75) * size;
      k.spike(
        [c.x + d.x * r * 0.7, c.y + d.y * r * 0.7, c.z + d.z * r * 0.7],
        [c.x + d.x * (r + l) + t.x * 0.7, c.y + d.y * (r + l) + t.y * 0.7, c.z + d.z * (r + l) + t.z * 0.7],
        0.42 + r * 0.24,
        M.thorn,
        4,
      );
    }
    for (let i = 0; i < leaves; i++) {
      const r = side(0.25 + (0.75 * (i + 0.5)) / leaves, i * 2.1 + id * 3) + 0.9,
        q = (1.2 + 0.9 * H(i, id)) * size;
      k.add(new T.OctahedronGeometry(1, 0), pick(M.leafy, i, id), c.x + d.x * r, c.y + d.y * r, c.z + d.z * r, {
        ry: i * 2.4 + id,
        rx: H(i, id + 2) * 1.6 - 0.8,
        s: [1.5 * q, 0.3 * q, 0.85 * q],
      });
    }
    return curve;
  }
  // A mound of leaves: a dark heart with leaf blades all over it.
  function bush(k, x, y, z, rx, ry, rz, n, id, mats = M.leafy) {
    const T = W.T;
    k.add(new T.SphereGeometry(1, 12, 8), M.leafD, x, y, z, { s: [rx * 0.9, ry * 0.9, rz * 0.9] });
    for (let i = 0; i < n; i++) {
      const v = 1 - ((i + 0.5) / n) * 1.7,
        a = i * 2.4 + id,
        q = Math.sqrt(Math.max(0, 1 - v * v)),
        s = 1.5 + 1.1 * H(i, id);
      k.add(new T.OctahedronGeometry(1, 0), pick(mats, i, id), x + cos(a) * q * rx, y + v * ry, z + sin(a) * q * rz, {
        ry: -a + H(i, 4),
        rz: 0.4 - v,
        s: [s, 0.42 * s, s * 0.75],
      });
    }
  }
  // One flower petal, standing on its root, curling towards +x. Its colour is darker at the root.
  function petal(len, wid, curl, dark = 0.35) {
    const pos = [],
      col = [],
      nu = 7,
      nv = 4,
      at = (i, j) => {
        const u = i / nu,
          v = (j / nv) * 2 - 1,
          w = wid * Math.pow(sin(Math.PI * Math.min(1, u * 0.86 + 0.1)), 0.8);
        return [
          curl * len * (u * u * 0.55 - 0.05) - v * v * wid * 0.32 * (1 - u),
          len * u * (1 - 0.18 * curl * u),
          v * w,
        ];
      };
    const tone = (i) => {
      const u = i / nu,
        k = dark + (1 - dark) * u;
      return [k, k * (0.8 + 0.2 * u), k];
    };
    const tri = (a, b, c) => {
      for (const [i, j] of [a, b, c]) {
        pos.push(...at(i, j));
        col.push(...tone(i));
      }
      for (const [i, j] of [a, c, b]) {
        const p = at(i, j);
        pos.push(p[0] + 0.14, p[1], p[2]);
        col.push(...tone(i));
      }
    };
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        tri([i, j], [i + 1, j], [i + 1, j + 1]);
        tri([i, j], [i + 1, j + 1], [i, j + 1]);
      }
    const g = geoFrom(pos);
    g.setAttribute('color', new W.T.Float32BufferAttribute(col, 3));
    return g;
  }
  // Lifts a finished model onto a plinth, so that a mastery stands taller than the tier below it.
  function raise(d, dy, build) {
    const wrap = (o) => {
      const k = kit();
      k.g.add(o.g);
      o.g.position.y = dy;
      return k;
    };
    d.body = wrap(d.body);
    build(d.body);
    if (d.snow) d.snow = wrap(d.snow);
    if (d.extra) d.extra = wrap(d.extra);
    for (const n of ['h', 'hG', 'yT', 'yS', 'yB', 'yD']) if (d[n] !== undefined) d[n] += dy;
    d.dy = (d.dy || 0) + dy;
    d.rim = [d.rim[0], d.rim[1] + dy];
    if (d.src[1]) d.src = [d.src[0] + dy, d.src[1]];
    for (const p of d.posts || []) p[1] += dy;
    for (const f of d.flags || []) f[1] += dy;
    for (const f of d.hang || []) f[2] += dy;
    for (const t of d.tips || []) t[1] += dy;
    return d;
  }
  // A stepped plinth of n sides with a lit band.
  const plinth = (k, dy, seg, lo, hi, trim, lamp, r = 18.4) => {
    k.turn(
      [
        [r, -5],
        [r, dy * 0.42],
        [r - 1, dy * 0.42 + 1],
        [r - 1.3, dy],
        [r - 2, dy + 1.2],
        [0, dy + 1.2],
      ],
      seg,
      lo,
      0,
      0,
      0,
    );
    k.turn(
      [
        [r - 0.8, dy * 0.42 + 0.6],
        [r + 0.5, dy * 0.42 + 1],
        [r + 0.5, dy * 0.42 + 2.2],
        [r - 0.8, dy * 0.42 + 2.6],
      ],
      seg,
      trim,
      0,
      0,
      0,
    );
    round(seg, (x, z, a, i) => {
      k.box(1, dy * 0.32, 4, lamp, x * (r - 0.9) * cos(Math.PI / seg), 0.6, z * (r - 0.9) * cos(Math.PI / seg), {
        ry: -a,
        b: 0.2,
      });
      k.box(
        2.6,
        dy * 0.42 + 1.8,
        2.6,
        pick(hi, i, 3),
        cos(a + Math.PI / seg) * (r - 0.4),
        -0.4,
        sin(a + Math.PI / seg) * (r - 0.4),
        { ry: -a - Math.PI / seg },
      );
    });
  };
  const lantern = (k, x, y, z, s = 1, glass = M.lamp) => {
    k.turn(
      [
        [0.5, 5.6],
        [0.3, 7],
        [0, 7],
      ],
      6,
      M.gold,
      x,
      y,
      z,
      { s },
    );
    k.turn(
      [
        [1, 0],
        [2.1, 0.5],
        [2.1, 1],
        [1.7, 1.2],
      ],
      8,
      M.gold,
      x,
      y,
      z,
      { s },
    );
    k.turn(
      [
        [1.6, 1],
        [1.9, 2.6],
        [1.5, 4.4],
        [0, 4.4],
      ],
      8,
      glass,
      x,
      y,
      z,
      { s },
    );
    k.turn(
      [
        [2.5, 4.2],
        [1.2, 5.4],
        [0.4, 6],
        [0, 6],
      ],
      8,
      M.gold,
      x,
      y,
      z,
      { s },
    );
  };

  // ---------- shared parts ----------
  function parts() {
    const { MATS } = K,
      T = W.T,
      flat = { cast: false, receive: false },
      L = (c) => W.mat(c, 0.8);
    Object.assign(M, {
      ochre: K.set('tile', [0xd08a2c, 0xb87222, 0xe6a640, 0x9c5f1e], 0.7),
      cAmber: K.m('cloth', 0xc77a1e, 0.85),
      briar: K.set('wood', [0x6f7a3c, 0x7d6a40, 0x5c7034], 0.8),
      bark: K.set('wood', [0x8a5f3a, 0x775030, 0x9c7046], 0.9),
      barkD: K.m('wood', 0x4d3322, 0.95),
      thorn: K.m('plaster', 0xf0dca4, 0.5),
      leafy: K.set('leaf', [0x5f9a3c, 0x78b048, 0x4a8232, 0x8cc254], 0.75),
      leafD: K.m('leaf', 0x48742f, 0.95),
      soil: K.m('stone', 0x5a4028, 1),
      venom: K.m('glow', 0x8dff2c, 0.4, 0, 1.05, 0),
      petalV: K.m('petal', 0x9a3ee0, 0.55, 0, 0.12, 0.12),
      petalP: K.m('petal', 0xff5f9e, 0.55, 0, 0.1, 0.15),
      petalW: K.m('petal', 0xffe9f2, 0.55, 0, 0.08, 0.2),
      lamp: K.m('glow', 0xffb648, 0.4, 0, 1.25, 0),
      marble: K.set('stone', [0xe9dcc0, 0xd6c7a8, 0xf4ead2], 0.7),
      marbleD: K.m('stone', 0x8d7a62, 0.85),
      night: K.set('tile', [0x2f4a86, 0x263c72, 0x3f5fa2], 0.5),
      plume: K.m('cloth', 0x8a5a30, 0.9),
      plumeD: K.m('cloth', 0x5a3820, 0.9),
      breast: K.m('cloth', 0xf0dcb0, 0.9),
      black: K.set('plain', [0x1a2740, 0x22365a, 0x121c30], 0.12, 0.2),
      peak: K.set('stone', [0x5c86bc, 0x4a72ac, 0x78a2d2], 0.62),
      flame: [0xff7a1c, 0xff9a28, 0xffb83a].map((c) => K.m('petal', c, 0.4, 0, 0.75, 0)),
      firn: K.m('firn', 0xeef5ff, 0.7, 0, 0.04, 0),
      white: K.m('glow', 0xfff0c8, 0.4, 0, 1.5, 0),
      roofGold: K.set('tile', [0xe0a030, 0xc88a24, 0xf0b848], 0.45),
    });
    // A hunting bird, head towards +x, and its two wings (they grow along +z and -z from the shoulder).
    const bird = (c, d, belly) =>
      one((k) => {
        k.ball(1, c, 0, 0, 0, { s: [5, 2.5, 2.3], rz: 0.25 });
        k.ball(1, belly, 1.1, -0.6, 0, { s: [3.6, 2.1, 1.9], rz: 0.3 });
        k.ball(1.9, c, 5, 2.2, 0);
        k.ball(1.3, belly, 5.5, 1.7, 0);
        k.spike([6.4, 2.3, 0], [8.8, 1.3, 0], 0.8, M.gold, 5);
        for (const e of [-1, 1]) {
          k.ball(0.42, M.dark, 6.2, 2.8, e * 1.05);
          k.box(1.6, 0.35, 0.5, d, 5.9, 3.1, e * 1, { rz: -0.25, b: 0 });
          k.beam([0.4, -1.6, e * 0.9], [0.8, -3.6, e * 1], 0.6, M.gold, 0.6, 0);
          k.box(1.8, 0.5, 1.2, M.gold, 1.2, -4, e, { b: 0.1 });
        }
        for (let i = -2; i < 3; i++)
          k.box(6, 0.4, 1.5, i % 2 ? d : c, -6.6, -1.7, i * 1.1, { ry: -i * 0.14, rz: 0.2, b: 0.15 });
      }, MATS.solid);
    const wing = (e, c, d) =>
      one((k) => {
        for (let i = 0; i < 8; i++) {
          const z = 1.4 + i * 1.75,
            l = 6.2 - i * 0.18;
          k.box(l, 0.45, 2, i % 2 ? d : c, -l * 0.28 - i * 0.12, 0.1 - i * 0.05, e * z, {
            ry: -e * i * 0.075,
            b: 0.15,
          });
          k.box(l * 0.46, 0.7, 2, i > 5 ? d : c, 0.7 - i * 0.1, 0.35, e * z, { b: 0.2 });
        }
      }, MATS.solid);
    P.hawk = bird(M.plume, M.plumeD, M.breast);
    P.wings = [wing(-1, M.plume, M.plumeD), wing(1, M.plume, M.plumeD)];
    P.eagle = bird(M.gold, M.bronze, M.cream);
    P.eagleW = [wing(-1, M.gold, M.bronze), wing(1, M.gold, M.bronze)];
    P.bowmen.amber = one(
      (k) => K.person(k, { coat: M.cAmber, legs: M.leather, hood: 'hood', plume: M.cGreen, cape: M.cAmber }),
      MATS.solid,
    );
    P.ring3 = one((k) => {
      k.torus(1, 0.075, M.gold, 0, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 34 });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        k.box(0.24, 0.16, 0.16, i % 3 ? M.gold : M.volt, 0, sin(a) * 1.06 - 0.08, cos(a) * 1.06, { rx: -a, b: 0.03 });
      }
    }, MATS.solid);
    P.keg = one((k) => {
      k.turn(
        [
          [0, 0],
          [2.4, 0],
          [3, 2],
          [3.1, 3.6],
          [3, 5.2],
          [2.4, 7.2],
          [0, 7.2],
        ],
        14,
        M.red[1],
        0,
        0,
        0,
        { smooth: true },
      );
      for (const y of [1, 5.4])
        k.turn(
          [
            [2.7, 0],
            [3.2, 0.2],
            [3.2, 1],
            [2.7, 1.2],
          ],
          14,
          M.ironD,
          0,
          y,
          0,
        );
      k.box(0.6, 2.4, 2.4, M.cream, 2.8, 2.4, 0, { b: 0.2 });
      k.beam([0, 7, 0], [0.8, 9, 0], 0.5, M.rope, 0.5, 0);
    }, MATS.solid);
    P.cart = one((k) => {
      k.box(8.4, 3.4, 6, M.wood[0], 0, 1.8, 0, { b: 0.6 });
      k.box(9, 1, 6.6, M.iron, 0, 4.6, 0, { b: 0.3 });
      for (const x of [-2.6, 2.6])
        for (const e of [-1, 1])
          k.turn(
            [
              [0, 0],
              [1.6, 0],
              [1.6, 0.8],
              [0, 0.8],
            ],
            10,
            M.ironD,
            x,
            1.4,
            e * 3,
            { rx: (e * Math.PI) / 2 },
          );
    }, MATS.solid);
    P.petal = [M.petalV, M.petalP, M.petalW].map((m) => one((k) => k.add(petal(10, 3.7, 0.9), m), MATS.solid));
    P.sepal = one((k) => k.add(petal(10, 2.6, 0.6, 0.5), M.leafy[0]), MATS.solid);
    P.sprout = one((k) => {
      taper(
        k,
        [
          [0, 0, 0],
          [0.8, 3, 0.3],
          [0, 6, 0],
        ],
        0.8,
        0.4,
        M.briar[0],
        8,
        6,
      );
      for (let i = 0; i < 4; i++)
        k.add(new T.OctahedronGeometry(1, 0), M.leafy[i], cos(i * 1.6) * 2, 5.4 + i * 0.5, sin(i * 1.6) * 2, {
          ry: -i * 1.6,
          rz: 0.5,
          s: [2.2, 0.35, 1.1],
        });
      k.ball(1.1, M.venom, 0, 7, 0);
    }, MATS.solid);
    P.coin = one((k) => {
      k.turn(
        [
          [0, -0.3],
          [2, -0.3],
          [2.2, 0],
          [2, 0.3],
          [0, 0.3],
        ],
        14,
        M.gold,
        0,
        0,
        0,
        { rx: Math.PI / 2 },
      );
      k.box(0.7, 2, 0.9, M.bronzeD, 0, -1, 0, { b: 0.1 });
    }, MATS.solid);
    P.lamp = one((k) => lantern(k, 0, -5.6, 0, 1), MATS.solid);
    P.sky = one((k) => {
      k.turn(
        [
          [1.5, 0],
          [2.6, 1.4],
          [2.9, 3.6],
          [2.2, 5.4],
          [0, 6],
        ],
        10,
        M.lamp,
        0,
        0,
        0,
        { smooth: true },
      );
      k.turn(
        [
          [1.6, -0.3],
          [1.8, 0],
          [1.6, 0.5],
        ],
        10,
        M.gold,
        0,
        0,
        0,
      );
    }, MATS.solid);
    P.sword = one((k) => {
      k.add(
        cut(
          [
            [0, 0],
            [0.105, 0.08],
            [0.085, 0.8],
            [0, 1],
          ],
          4,
        ),
        M.white,
        0,
        0.26,
        0,
        { s: [1, 0.74, 0.45] },
      );
      k.box(0.44, 0.05, 0.09, M.gold, 0, 0.22, 0, { b: 0.02 });
      k.turn(
        [
          [0.035, 0],
          [0.035, 0.2],
        ],
        8,
        M.cRed,
        0,
        0.03,
        0,
      );
      k.ball(0.055, M.gold, 0, 0.02, 0);
    }, MATS.solid);
    P.rune = one(
      (k) => {
        k.torus(1, 0.09, M.glow, 0, 0, 0, { rx: 0, seg: 1, ts: 1 });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU,
            b = ((i + 2) / 6) * TAU;
          k.beam([cos(a) * 0.8, sin(a) * 0.8, 0], [cos(b) * 0.8, sin(b) * 0.8, 0], 0.09, M.glow, 0.09, 0);
        }
      },
      MATS.glow,
      flat,
    );
    P.chain = one((k) => {
      const n = 26;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        k.torus(0.085, 0.027, i % 2 ? M.arcane : M.violetD, cos(a), 0, sin(a), {
          seg: 1,
          ts: 1,
          ry: -a + Math.PI / 2,
          rx: i % 2 ? 0 : Math.PI / 2,
          s: [1.55, 1, 1],
        });
      }
    }, MATS.solid);
    // Veteran marks: a medal on a small shield, a gold band round the foot, a pennant pole.
    P.medal = one((k) => {
      k.add(
        cut(
          [
            [0, -3.4],
            [2.5, -0.6],
            [2.7, 1.6],
            [2, 2.4],
            [0, 2.4],
          ],
          8,
        ),
        M.cRed,
        0,
        0,
        0,
        { s: [0.32, 1, 1] },
      );
      k.turn(
        [
          [0, 0],
          [1.6, 0],
          [1.7, 0.4],
          [0, 0.7],
        ],
        14,
        M.gold,
        0.7,
        0,
        0,
        { rz: -Math.PI / 2 },
      );
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + Math.PI / 2;
        k.spike([1.1, 0, 0], [1.3, sin(a) * 1.5, cos(a) * 1.5], 0.5, M.white, 4);
      }
    }, MATS.solid);
    P.band = one((k) => {
      k.turn(
        [
          [0.98, 0],
          [1.03, 0.02],
          [1.03, 0.09],
          [0.98, 0.11],
        ],
        40,
        M.gold,
        0,
        0,
        0,
      );
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        k.rock(0.045, M.gold, cos(a) * 1.03, 0.055, sin(a) * 1.03);
      }
    }, MATS.solid);
    // The Champion (a gift): a gold crown over the tower with the most kills.
    P.crown = one((k) => {
      k.turn(
        [
          [0.9, -0.24],
          [1.06, -0.2],
          [1.02, 0.18],
          [1.12, 0.32],
          [0.9, 0.3],
          [0.9, -0.24],
        ],
        24,
        M.crown,
        0,
        0,
        0,
      );
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU,
          x = cos(a),
          z = sin(a);
        k.spike([x, 0.2, z], [x * 1.14, 1.2, z * 1.14], 0.3, M.crown, 5);
        k.ball(0.14, M.crown, x * 1.16, 1.26, z * 1.16);
        k.ball(0.15, M.cRed, x * 1.06, 0.02, z * 1.06);
      }
    }, MATS.solid);
    P.pole = one((k) => {
      k.turn(
        [
          [0.6, 0],
          [0.45, 15],
          [0, 15],
        ],
        7,
        M.beam,
        0,
        0,
        0,
      );
      k.ball(1, M.gold, 0, 15.4, 0);
    }, MATS.solid);
    P.stem = one(
      (k) =>
        k.turn(
          [
            [1, 0],
            [0.92, 1],
          ],
          9,
          M.briar[0],
          0,
          0,
          0,
          { smooth: true },
        ),
      MATS.solid,
    );
    P.snowball = one((k) => {
      k.add(billow(1), M.firn);
      for (let i = 0; i < 5; i++)
        k.box(0.34, 0.16, 0.24, M.cool[1], cos(i * 2.4) * 0.8, sin(i * 1.7) * 0.6, sin(i * 2.4) * 0.8, {
          ry: i,
          rx: i,
          b: 0.05,
        });
    }, MATS.solid);
    P.halfring = K.makePart(new T.TorusGeometry(1, 0.05, 10, 60).rotateX(Math.PI / 2), MATS.aura, {
      ...flat,
      order: 6,
    });
    P.shaft = K.makePart(
      turned(
        [
          [1, 0],
          [1, 1],
        ],
        28,
        true,
      ),
      MATS.shaft,
      { ...flat, order: 6 },
    );
    P.cone = K.makePart(
      turned(
        [
          [0.16, 0],
          [1, 1],
        ],
        28,
        true,
      ),
      MATS.shaft,
      { ...flat, order: 6 },
    );
  }

  // ---------- pose helpers ----------
  function hawk(x, y, z, yaw, s, flap, fold, great = false, bank = 0) {
    stand(x, y, z, yaw, s, 0.12 * (1 - fold), bank);
    solid(great ? P.eagle : P.hawk);
    for (const e of [0, 1]) {
      const q = e ? 1 : -1;
      put(
        (great ? P.eagleW : P.wings)[e],
        0.6,
        1.1,
        q * 1.4,
        -q * 1.25 * fold,
        0,
        1,
        1,
        S.off ? -S.off : 0,
        0,
        1,
        -q * lerp(flap, -0.75, fold),
        1 - 0.35 * fold,
      );
    }
  }
  // A bird that circles the tower; one wing beat now and then.
  const circling = (r, y, w, ph, s, great) => {
    const a = S.time * w + ph,
      beat = ss(0.2, 0.8, sin(S.time * 0.7 + ph));
    hawk(
      cos(a) * r,
      y + 2.5 * sin(S.time * 0.9 + ph),
      sin(a) * r,
      a + (Math.PI / 2) * Math.sign(w),
      s,
      0.18 + 0.5 * beat * sin(S.time * 9 + ph),
      0,
      great,
      0.35 * Math.sign(w),
    );
  };
  // A flower: n petals round an axis. open 0 closed, 1 wide.
  function flower(kind, n, s, open, ph = 0, glow = 0) {
    for (let i = 0; i < n; i++) solid(kind, 0, 0, 0, ((i + ph) / n) * TAU, -lerp(0.02, 1.25, open), s, glow, s);
  }
  const motes = (n, r, y0, y1, c, size, speed = 0.25) => {
    for (let i = 0; i < n; i++) {
      const u = (S.time * (speed + 0.03 * (i % 3)) + i * 0.381 + S.seed) % 1,
        a = i * 2.4 + S.seed + u * 2.2;
      spark(
        cos(a) * r * (0.6 + 0.5 * H(i, 3)),
        lerp(y0, y1, u),
        sin(a) * r * (0.6 + 0.5 * H(i, 3)),
        size * sin(u * Math.PI),
        c[0],
        c[1],
        c[2],
        u * 7,
      );
    }
  };
  const beam = (x, y, z, ry, rz, r, l, c, k) =>
    put(P.cone, x, y, z, ry, rz - Math.PI / 2, r, c.r * k, c.g * k, c.b * k, l);
  const shaft = (x, y, z, r, l, c, k) => put(P.shaft, x, y, z, 0, 0, r, c.r * k, c.g * k, c.b * k, l);
  const lying = (x, w, h, r, g, b, y = 0, up = 0) => put(P.flame, x, y, 0, 0, -Math.PI / 2 + up, w, r, g, b, h); // a flame that points along +x
  const VENOM = [0.55, 1.5, 0.12],
    GOLD = [2, 1.25, 0.35];

  // ---------- third branches and masteries of the first five towers ----------
  const GROW = {
    archer(d, has) {
      const b = d.body,
        w = d.snow,
        y = d.yD,
        dw = d.rim[0] - 1.4;
      if (has('A4')) {
        // Last Word: a crown of gilded fins round the arbalest
        b.sides((s) => {
          s.spike([dw - 0.4, y - 7, dw - 0.4], [dw + 5.4, y + 21, dw + 5.4], 2.6, M.gold, 4);
          s.spike([dw + 0.4, y - 8, dw - 5], [dw + 3.8, y + 10, dw - 2.6], 1.7, M.red[0], 4);
          s.spike([dw - 5, y - 8, dw + 0.4], [dw - 2.6, y + 10, dw + 3.8], 1.7, M.red[0], 4);
          s.ball(1.7, M.volt, dw + 0.8, y + 0.5, dw + 0.8);
          s.box(1.2, 9, 5.4, M.window, 8.6, 27, 0, { b: 0 });
          s.torus(3.4, 0.7, M.gold, 9.6, 41, 0, { rx: 0, ry: Math.PI / 2 });
          s.ball(2, M.volt, 9.4, 41, 0, { s: [0.4, 1, 1] });
        });
        d.top = 34;
        d.lamp = [0xffd070, 0.03];
      }
      if (has('B4')) {
        // Black Sky: a wheel of crossbows turns above the upper storey
        const q = kit(),
          yU = y + 13;
        d.posts = d.posts.slice(0, 2);
        b.turn(
          [
            [3.4, 0],
            [2.4, 3],
            [1.7, 15],
            [2.8, 16],
            [0, 16],
          ],
          10,
          M.beam,
          -3.4,
          yU + 1,
          -3.4,
          { smooth: true },
        );
        for (let j = 0; j < 4; j++) b.torus(2.5, 0.6, M.gold, -3.4, yU + 4 + j * 3.2, -3.4, { seg: 6 });
        q.turn(
          [
            [4.6, -2],
            [5.4, 0],
            [4.6, 2.4],
            [2.4, 4.6],
            [1.2, 9],
            [0, 13],
          ],
          14,
          M.gold,
          0,
          0,
          0,
          { smooth: true },
        );
        q.torus(14, 1, M.wood[2], 0, 0, 0, { seg: 40 });
        q.torus(14, 0.5, M.gold, 0, 1, 0, { seg: 40 });
        round(8, (x, z, a) => {
          q.beam([x * 4, 0, z * 4], [x * 14, 0, z * 14], 1.3, M.wood[0]);
          const o = [x * 14, z * 14],
            t = [-z, x];
          q.tube(
            [
              [o[0] - x * 2 + t[0] * 5, 0.8, o[1] - z * 2 + t[1] * 5],
              [o[0] + x * 2 + t[0] * 3, 0.8, o[1] + z * 2 + t[1] * 3],
              [o[0] + x * 3, 0.8, o[1] + z * 3],
              [o[0] + x * 2 - t[0] * 3, 0.8, o[1] + z * 2 - t[1] * 3],
              [o[0] - x * 2 - t[0] * 5, 0.8, o[1] - z * 2 - t[1] * 5],
            ],
            0.7,
            M.gold,
            12,
            6,
          );
          q.beam([x * 9, 1.2, z * 9], [x * 19, 1.2, z * 19], 0.7, M.pale, 0.7, 0);
          q.spike([x * 19, 1.2, z * 19], [x * 22, 1.2, z * 22], 1.1, M.steel, 4);
        });
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU;
          q.box(0.9, 5.6, 4.2, pick(M.teal, i, 3), cos(a) * 14.2, -5.6, sin(a) * 14.2, { ry: -a, rz: 0.12, b: 0.3 });
        }
        d.xa = q;
        d.ya = yU + 18;
        d.top = 44;
        d.lamp = [0x9fe0ff, 0.02];
      }
      if (has('C2')) {
        // The falconer's perch, and a spyglass on the other corner of the deck.
        b.beam([dw - 3, y + 1, -dw + 3], [dw - 3, y + 14, -dw + 3], 1.5, M.beam);
        b.beam([dw - 7.5, y + 14, -dw + 3], [dw + 1.5, y + 14, -dw + 3], 1.5, M.wood[2]);
        for (let j = 0; j < 3; j++) b.torus(1.1, 0.4, M.rope, dw - 3, y + 11 + j * 0.8, -dw + 3, { seg: 4 });
        for (const e of [-1, 0, 1])
          b.beam([-dw + 4, y + 8, dw - 4], [-dw + 4 + e * 2.6, y + 1.6, dw - 4 + (e ? 2 : -2.6)], 0.8, M.beam, 0.8, 0);
        b.turn(
          [
            [1.2, -5],
            [1.4, 0],
            [1.9, 0.4],
            [2.1, 6],
            [1.8, 6.4],
          ],
          12,
          M.gold,
          -dw + 4,
          y + 8.6,
          dw - 4,
          { rz: -Math.PI / 2 + 0.2, ry: -0.8, smooth: true },
        );
        d.perch = [dw - 3, y + 18.6, -dw + 3];
        if (has('C3')) {
          // a tiled cap on tall posts, open on all sides
          const yR = y + 25,
            n = has('C4') ? 0 : 5;
          b.sides((s) => {
            s.box(1.8, yR - y, 1.8, M.beam, dw - 1.4, y, dw - 1.4);
            s.beam([dw - 1.4, yR - 6, dw - 1.4], [dw - 1.4, yR - 0.6, dw - 7], 1.1, M.beam);
            s.beam([dw - 1.4, yR - 6, dw - 1.4], [dw - 7, yR - 0.6, dw - 1.4], 1.1, M.beam);
            s.box(2, 1.6, dw * 2, M.wood[2], dw - 1.4, yR - 0.8, 0);
          });
          for (let r = 0; r < n; r++) {
            const q = dw + 2.6 - r * 2.9,
              m = 18 - r * 3;
            for (let i = 0; i < m; i++) {
              const a = ((i + r * 0.5) / m) * TAU;
              b.box(1.1, 4.8, ((TAU * q) / m) * 0.94, pick(M.ochre, i, r), cos(a) * q, yR + r * 3.1, sin(a) * q, {
                ry: -a,
                rz: 0.78,
                b: 0.3,
              });
            }
          }
          if (n) {
            b.turn(
              [
                [2.4, 0],
                [1.2, 2.6],
                [1.6, 3.6],
                [0, 8],
              ],
              10,
              M.gold,
              0,
              yR + 15,
              0,
              { smooth: true },
            );
            drift(w, 3, yR + 13, 3, 12, 12, 2.4);
            b.turn(
              [
                [11, 0],
                [3, 12],
              ],
              12,
              M.barkD,
              0,
              yR,
              0,
            );
          }
          for (const [x, z] of [
            [dw, -2],
            [-2, dw],
          ])
            lantern(b, x - 1.4, yR - 9, z, 0.8, M.window);
          d.top = 34;
        }
        if (has('C4')) {
          // The Hunt: a great nest where the roof was, and the golden hawk who owns it
          const yN = y + 24;
          b.sides((s) =>
            s.tube(
              [
                [dw - 1.4, yN - 2, dw - 1.4],
                [dw + 3.4, yN + 1, dw + 3.4],
                [dw + 2, yN + 9, dw + 2],
              ],
              1.2,
              M.gold,
              12,
              7,
            ),
          );
          b.turn(
            [
              [0, 0],
              [8, 0],
              [14, 3],
              [16, 7],
              [14.6, 8.6],
              [12, 6],
              [0, 4],
            ],
            18,
            M.barkD,
            0,
            yN,
            0,
            { smooth: true },
          );
          for (let i = 0; i < 78; i++) {
            const a = i * 2.4,
              r = 11 + 5.4 * H(i, 2),
              h = yN + 1 + (7.6 * H(i, 7) * (r - 9)) / 7,
              q = 0.32 + 0.35 * H(i, 4);
            b.beam(
              [cos(a - q) * r, h, sin(a - q) * r],
              [cos(a + q) * (r + 1.6), h + 2.4 * H(i, 8), sin(a + q) * (r + 1.6)],
              0.8 + 0.4 * H(i, 1),
              pick([...M.wood, ...M.bark], i, 5),
              0.8,
              0,
            );
          }
          for (let i = 0; i < 3; i++)
            b.add(new W.T.SphereGeometry(1, 12, 10), i ? M.cream : M.volt, 8 - i * 3, yN + 7, 5 + i * 2.8, {
              s: [1.7, 2.3, 1.7],
              rz: 0.3 * i,
            });
          drift(w, -8, yN + 8, 8, 9, 9, 1.8);
          drift(w, 9, yN + 8.4, -7, 8, 8, 1.8);
          d.nest = yN + 13;
          d.top = 46;
          d.lamp = [0xffc860, 0.03];
          for (const h of d.hang) h[5] = 1.3; // long banners under the nest
        }
      }
    },
    cannon(d, has) {
      if (has('A4')) {
        // Earthshaker: the beast stands on a foundry
        raise(d, 8, (k) => {
          plinth(k, 8, 12, M.stone[1], M.stone, M.gold, M.lava, 19);
        });
        const b = d.body,
          y = d.yT,
          g = kit();
        round(
          4,
          (x, z) => {
            b.turn(
              [
                [3.4, 0],
                [2.6, 2],
                [2.2, 14],
                [3, 15],
                [3, 17],
                [2, 17],
              ],
              10,
              M.ironD,
              x * 17,
              8,
              z * 17,
              { smooth: true },
            );
            b.turn(
              [
                [2, 17],
                [1.6, 14],
                [0, 14],
              ],
              10,
              M.lava,
              x * 17,
              8,
              z * 17,
            );
            for (const q of [4, 10]) b.torus(2.9 - q * 0.05, 0.6, M.gold, x * 17, 8 + q, z * 17, { seg: 6 });
            d.stacks = (d.stacks || []).concat([[x * 17, 26, z * 17]]);
          },
          0,
        );
        g.turn(
          [
            [15.4, 0],
            [18, 0.4],
            [18, 2.6],
            [15.4, 3],
          ],
          30,
          M.bronze,
        );
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * TAU;
          g.box(3, 2.6, 2.6, i % 5 ? M.bronze : M.gold, cos(a) * 18.8, 0.2, sin(a) * 18.8, { ry: -a, b: 0.5 });
        }
        d.xa = g;
        d.ya = y - 1;
        const L = d.load,
          s = d.S;
        for (const [x, r] of [
          [-3.8, 6.35],
          [3.2, 5.6],
          [10.6, 5],
        ])
          L.turn(
            [
              [r - 0.6, 0],
              [r, 0.2],
              [r, 0.9],
              [r - 0.6, 1.1],
            ],
            30,
            M.lava,
            x * s,
            0,
            0,
            { rz: -Math.PI / 2, s },
          );
        d.lamp = [0xff8a3a, 0.045];
        d.top = 26;
      }
      if (has('B4')) {
        // Skipping Shell: a carousel of six rockets that moves on by one with every volley
        raise(d, 8, (k) => plinth(k, 8, 12, M.stone[1], M.stone, M.gold, M.lamp, 19));
        const g = kit();
        g.torus(17, 1.2, M.ironD, 0, 0, 0, { seg: 40 });
        g.torus(17, 0.7, M.gold, 0, 1.3, 0, { seg: 40 });
        round(6, (x, z, a, i) => {
          const q = kit(),
            s = 1;
          q.box(6.6, 2.6, 6.6, M.ironD, 0, -1, 0, { b: 0.8 });
          q.turn(
            [
              [1.8, 0],
              [2.6, 2.4],
              [2, 3.4],
              [3.2, 5],
              [3.4, 13],
              [3.2, 16],
            ],
            14,
            i % 2 ? M.cream : M.red[2],
            0,
            1.4,
            0,
            { smooth: true },
          );
          q.turn(
            [
              [3.2, 0],
              [2.9, 3],
              [1.7, 7],
              [0, 10],
            ],
            14,
            i % 2 ? M.red[0] : M.gold,
            0,
            17.2,
            0,
            { smooth: true },
          );
          for (const y of [7, 15])
            q.turn(
              [
                [3.5, 0],
                [3.7, 0.4],
                [3.7, 1.4],
                [3.5, 1.8],
              ],
              14,
              M.gold,
              0,
              y,
              0,
            );
          for (let j = 0; j < 4; j++) {
            const e = (j / 4) * TAU + 0.8;
            q.beam([cos(e) * 3, 10, sin(e) * 3], [cos(e) * 5.6, 2, sin(e) * 5.6], 1, M.red[1], 2.2, 0.3);
          }
          q.g.position.set(x * 17, 0, z * 17);
          q.g.rotation.set(0, -a, -0.2 * s, 'YXZ');
          g.g.add(q.g);
        });
        d.xa = g;
        d.ya = d.yT + 1;
        d.top = 26;
        d.lamp = [0xffb050, 0.03];
      }
      if (has('C2')) {
        // Powder Keg: a throwing arm in place of the gun, a crane and a store of kegs
        const C3 = has('C3'),
          C4 = has('C4'),
          keep = d.body,
          s = C4 ? 1.35 : C3 ? 1.12 : 1;
        d.hang.length = d.flags.length = 0;
        if (C3)
          raise(d, C4 ? 12 : 6, (k) =>
            plinth(k, C4 ? 12 : 6, 12, M.stone[1], M.stone, M.bronze, M.window, C4 ? 17 : 18.4),
          );
        const b = d.body,
          y = d.yT,
          t = kit(),
          g = kit(),
          gear = kit(),
          kegs = (x, yy, z, q = 1) => {
            const k = kit();
            k.turn(
              [
                [0, 0],
                [2.4, 0],
                [3, 2],
                [3.1, 3.6],
                [3, 5.2],
                [2.4, 7.2],
                [0, 7.2],
              ],
              12,
              pick(M.red, x, z),
              0,
              0,
              0,
              { smooth: true },
            );
            for (const e of [1, 5.2])
              k.turn(
                [
                  [2.7, 0],
                  [3.2, 0.2],
                  [3.2, 1],
                  [2.7, 1.2],
                ],
                12,
                M.ironD,
                0,
                e,
                0,
              );
            k.g.position.set(x, yy, z);
            k.g.scale.setScalar(q);
            b.g.add(k.g);
          };
        t.turn(
          [
            [10, 0],
            [10, 1.8],
            [9.2, 2.4],
            [0, 2.4],
          ],
          18,
          M.wood[1],
        );
        t.torus(9.6, 0.7, M.iron, 0, 2.2, 0);
        for (const e of [-1, 1]) {
          t.beam([-6 * s, 2, e * 4.4 * s], [0, 11 * s, e * 4 * s], 2, M.wood[0]);
          t.beam([6 * s, 2, e * 4.4 * s], [0, 11 * s, e * 4 * s], 2, M.wood[2]);
          t.box(15 * s, 2, 2.4, M.beam, 0, 2, e * 4.4 * s);
          t.turn(
            [
              [0, 0],
              [2.4, 0],
              [2.4, 1.2],
              [0, 1.4],
            ],
            12,
            M.bronze,
            0,
            11 * s,
            e * 4.8 * s,
            { rx: (e * Math.PI) / 2 },
          );
          t.box(5, 1.4, 1.6, M.leather, 2.6 * s, 13 * s, e * 3, { rz: -0.5 });
        }
        t.turn(
          [
            [1.7, -4 * s],
            [1.7, 4 * s],
          ],
          10,
          M.rope,
          0,
          11 * s,
          0,
          { rx: Math.PI / 2 },
        );
        g.beam([-6 * s, 0, 0], [15 * s, 0, 0], 2.2 * s, M.wood[2], 2.2 * s);
        g.box(5 * s, 5 * s, 5 * s, M.ironD, -8 * s, -2.6 * s, 0, { b: 1 });
        for (const x of [2, 8]) g.box(1.2, 2.8 * s, 2.8 * s, M.bronze, x * s, -1.4 * s, 0);
        g.turn(
          [
            [1.4, 0],
            [4, 1.6],
            [4.4, 3],
            [3.6, 2.8],
            [1.4, 1.6],
          ],
          14,
          M.bronze,
          15 * s,
          0.6,
          0,
          { smooth: true },
        );
        // the crane that hoists kegs up the wall
        const cx = -11.4,
          cz = 11.4,
          r = C4 ? 1.25 : 1;
        b.beam([cx, y, cz], [cx, y + 23 * r, cz], 2.2, M.beam);
        b.beam([cx - 3, y + 21 * r, cz - 3], [cx + 9 * r, y + 25 * r, cz + 9 * r], 1.8, M.wood[2]);
        b.beam([cx, y + 14 * r, cz], [cx + 5 * r, y + 23 * r, cz + 5 * r], 1.2, M.beam);
        b.beam([cx + 8 * r, y + 24.4 * r, cz + 8 * r], [cx + 8 * r, y - 3, cz + 8 * r], 0.4, M.rope, 0.4, 0);
        kegs(cx + 8 * r, y - 11, cz + 8 * r, 0.95);
        kegs(-10.6, y + 3, -8, 0.8);
        kegs(-6, y + 3, -11.6, 0.8);
        if (!C4)
          for (const [x, z] of [
            [17.4, 5.6],
            [18, -1],
            [15.6, 12],
          ])
            kegs(x, 0.6, z, 0.72);
        if (C3) {
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * TAU;
            gear.box(2.4, 2.2, 2, i % 3 ? M.bronze : M.gold, cos(a) * 8, sin(a) * 8 - 1.1, 0, { rz: a, b: 0.4 });
          }
          gear.torus(6.9, 1.2, M.bronze, 0, 0, 0, { rx: 0 });
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * TAU;
            gear.beam([0, 0, 0], [cos(a) * 6.8, sin(a) * 6.8, 0], 1.3, M.bronzeD);
          }
          gear.ball(2, M.gold, 0, 0, 0.6);
          d.xb = gear;
          b.beam([0, y - 13, 12], [0, y - 13, 18], 2.4, M.ironD);
          lantern(b, 13, y + 9, 13, 0.9, M.window);
          b.beam([13, y + 2, 13], [13, y + 10, 13], 1.2, M.beam);
        }
        if (C4) {
          // Chain Fuse: kegs ride round the tower on a rail
          const R = 21,
            yR = 17;
          for (const e of [-1.9, 1.9]) b.torus(R + e, 0.55, M.steel, 0, yR, 0, { seg: 60 });
          for (let i = 0; i < 36; i++) {
            const a = (i / 36) * TAU;
            b.box(6.6, 0.9, 1.4, M.wood[i % 4], cos(a) * R, yR - 1.4, sin(a) * R, { ry: -a, b: 0.2 });
          }
          round(
            8,
            (x, z, a, i) => {
              b.beam([x * (R + 1.4), -3, z * (R + 1.4)], [x * R, yR - 1.2, z * R], 1.7, M.beam);
              b.beam([x * 15, yR - 9, z * 15], [x * R, yR - 1.6, z * R], 1.3, M.wood[i % 4]);
            },
            0.5,
          );
          d.rail = [R, yR];
          d.lamp = [0xffb050, 0.035];
          b.beam([-13, y, -13], [-13, y + 34, -13], 1.6, M.beam);
          b.ball(2, M.gold, -13, y + 34.6, -13);
          d.flags.push([-13, y + 33.4, -13, 1.7, C.flagRed]);
        }
        d.gun = t;
        d.load = g;
        d.arm = s;
        d.yA = y + 3.2;
        d.h = y + 3 + 26 * s;
        d.reach = 6;
        d.rim = [16, y + 2];
        d.top = 12;
        d.keep = keep;
      }
    },
    frost(d, has) {
      if (has('A4')) {
        // Heart of Winter: the broken blade before a great turning snowflake
        raise(d, 7, (k) => plinth(k, 7, 8, M.cool[1], M.cool, M.gold, M.rune));
        const f = kit();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU,
            p = (r, o = 0) => [cos(a) * r - sin(a) * o, sin(a) * r + cos(a) * o, 0];
          f.spike(p(9), p(27), 1.7, M.ice, 4);
          f.spike(p(11), p(8.4), 1.7, M.ice, 4);
          for (const [r, l] of [
            [14, 6.6],
            [19, 5],
          ])
            for (const e of [-1, 1]) f.spike(p(r), p(r + l * 0.62, e * l), 1.15, M.ice, 4);
          const b = a + Math.PI / 6;
          f.spike([cos(b) * 9.4, sin(b) * 9.4, 0], [cos(b) * 16, sin(b) * 16, 0], 1.5, M.ice, 4);
        }
        f.torus(9.6, 0.9, M.ice, 0, 0, 0, { rx: 0, seg: 22 });
        d.xi = f;
        d.top = 32;
        d.lamp = [0x74c8ff, 0.05];
      }
      if (has('B4')) {
        raise(d, 6, (k) => plinth(k, 6, 8, M.cool[1], M.cool, M.gold, M.rune));
        d.top = 48;
        d.lamp = [0x9fdcff, 0.05];
      } // Whiteout: the blades climb into a whirlwind (see POSE)
      if (has('C2')) {
        // Black Ice: a dark mirror stone in a silver yoke
        const C3 = has('C3'),
          C4 = has('C4');
        d.ice = null;
        if (C4) {
          // Avalanche: a mountain with snow on its shoulders and one great snowball at the lip
          const b = kit(),
            i0 = kit(),
            w = kit();
          slab(b, 8, M.cool[1], M.cool[2], 18);
          const cone = (x, z, r, h, id, seg = 7) => {
            const pr = [],
              n = 6;
            for (let i = 0; i <= n; i++)
              pr.push([r * Math.pow(1 - i / n, 1.25) * (1 + 0.16 * (H(i, id) - 0.5)), 3 + (h * i) / n]);
            b.turn(pr, seg, pick(M.peak, id, 1), x, 0, z, { phase: id });
            return pr;
          };
          cone(-2, -2, 16, 66, 1);
          cone(9.4, -8, 9, 40, 2, 6);
          cone(-8, 9.4, 9.4, 46, 3, 6);
          cone(9, 7, 8.4, 24, 4, 6);
          cone(-12, -11, 7, 30, 5, 5);
          const cap = (x, z, r, y0, h, id) => {
            b.turn(
              [
                [r * 1.12, 0],
                [r * 1.02, 1.6],
                [r * 0.5, h * 0.55],
                [0, h],
              ],
              7,
              M.firn,
              x,
              y0,
              z,
              { phase: id },
            );
            round(7, (cx, cz, a, i) =>
              b.spike(
                [x + cx * r * 0.9, y0 + 1.4, z + cz * r * 0.9],
                [x + cx * r * 1.25, y0 - 3 - 5 * H(i, id), z + cz * r * 1.25],
                2.2,
                M.firn,
                5,
              ),
            );
          };
          cap(-2, -2, 7.4, 39, 32, 1);
          cap(9.4, -8, 4.8, 24, 20, 2);
          cap(-8, 9.4, 5, 27, 23, 3);
          cap(9, 7, 4.6, 13, 15, 4);
          round(
            9,
            (x, z, a, i) => i0.spike([x * 13, 2, z * 13], [x * 18, 10 + 9 * H(i, 2), z * 18], 2.6, M.ice, 6),
            0.3,
          );
          for (const [x, y, z, x1, y1, z1] of [
            [6, 26, -2, 13, 44, -3],
            [-3, 30, 6, -4, 50, 13],
            [3, 34, 3, 9, 52, 8],
          ])
            i0.spike([x, y, z], [x1, y1, z1], 3, M.ice, 6);
          round(8, (x, z, a, i) => {
            b.box(1, 1.3, 4, M.rune, x * 16.4, 4.2, z * 16.4, { ry: -a, b: 0 });
            drift(w, x * 14, 5, z * 14, 8, 8, 2);
          });
          b.torus(6.4, 1.1, M.gold, 7.4, 36, 7.4, { rx: 0, ry: Math.PI / 4, seg: 24 });
          Object.assign(d, {
            body: b,
            extra: i0,
            snow: w,
            h: 46,
            yS: 24,
            rim: [15, 22],
            src: [34, 1],
            ball: [5.4, 45, 5.4],
            top: 28,
            lamp: [0xa8d8ff, 0.05],
          });
          return;
        }
        if (C3) raise(d, 6, (k) => plinth(k, 6, 8, M.cool[1], M.cool, M.silver, M.rune));
        const g = kit(),
          s = C3 ? 1.3 : 1,
          p = kit();
        g.turn(
          [
            [2.4, 0],
            [1.6, 3],
            [2.8, 4.4],
            [0, 4.4],
          ],
          10,
          M.silver,
          0,
          -15 * s,
          0,
          { smooth: true },
        );
        for (const e of [-1, 1]) {
          g.tube(
            [
              [0, -11 * s, 0],
              [0, -9 * s, e * 9 * s],
              [0, 0, e * 11.4 * s],
              [0, 6 * s, e * 10 * s],
            ],
            1.3 * s,
            M.silver,
            16,
            8,
          );
          g.spike([0, 6 * s, e * 10 * s], [0, 14 * s, e * 7 * s], 1.5 * s, C3 ? M.gold : M.silver, 6);
          g.ball(2 * s, M.gold, 0, 0, e * 11.4 * s);
        }
        if (C3)
          for (const [x, r] of [
            [11, 8],
            [17, 6],
          ]) {
            g.torus(r, 0.8, M.silver, x, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 24 });
            g.beam([0, -11 * s, 0], [x, -r, 0], 1.1, M.silver);
          }
        p.add(
          cut(
            [
              [0, -1.05],
              [0.4, -0.7],
              [0.56, 0.28],
              [0.3, 0.8],
              [0, 1.15],
            ],
            6,
          ),
          M.black[1],
        );
        const sh = kit(); // a dark crystal with lit seams, clear ice grown round it
        round(6, (x, z, a, i) => {
          p.beam([x * 0.43, -0.68, z * 0.43], [x * 0.59, 0.28, z * 0.59], 0.055, M.rune, 0.055, 0);
          p.beam([x * 0.59, 0.28, z * 0.59], [x * 0.32, 0.8, z * 0.32], 0.045, M.rune, 0.045, 0);
          const h = 0.5 + 0.5 * H(i, 7);
          sh.spike([x * 0.42, -0.95 + 0.2 * (i % 2), z * 0.42], [x * 0.86, -0.2 + h * 0.7, z * 0.86], 0.17, M.ice, 5);
        });
        d.xi = sh;
        d.gun = g;
        d.xb = p;
        d.mir = 12.5 * s;
        d.h = d.yS + (C3 ? 25 : 21);
        d.reach = C3 ? 18 : 8;
        d.top = 18 * s;
      }
    },
    fire(d, has) {
      if (has('A4')) {
        // Undying Flame: a fire that wears a crown
        raise(d, 8, (k) => {
          plinth(k, 8, 8, M.basalt[1], M.basalt, M.gold, M.lava, 19);
          round(
            4,
            (x, z) => {
              k.turn(
                [
                  [3.2, 0],
                  [2.4, 14],
                  [3, 15],
                  [0, 20],
                ],
                5,
                M.basalt[0],
                x * 18,
                0,
                z * 18,
              );
              k.box(3.4, 2, 3.4, M.gold, x * 18, 9, z * 18);
            },
            0.5,
          );
        });
        const g = kit();
        round(6, (x, z, a, i) => {
          g.add(
            cut(
              [
                [0, -8],
                [3, -3],
                [2.6, 5],
                [0, 11],
              ],
              4,
            ),
            M.basalt[i % 3],
            x * 23,
            0,
            z * 23,
            { ry: -a },
          );
          g.box(0.8, 7, 1.2, M.lava, x * 25.3, -3, z * 25.3, { ry: -a, b: 0 });
          g.box(0.8, 1.2, 3.6, M.lava, x * 25.3, 0.4, z * 25.3, { ry: -a, b: 0 });
          g.torus(2.6, 0.6, M.gold, x * 23, 4.4, z * 23, { seg: 4, ts: 2 });
        });
        const f = kit();
        round(10, (x, z, a, i) => {
          f.spike([x * 17, 0, z * 17], [x * (i % 2 ? 19 : 21), i % 2 ? 7 : 13, z * (i % 2 ? 19 : 21)], 2, M.gold, 5);
          f.ball(i % 2 ? 0.9 : 1.4, i % 2 ? M.gold : M.lava, x * 18, 1.4, z * 18);
        });
        f.torus(17, 1.4, M.gold, 0, 0, 0, { seg: 40 });
        for (const [x, z] of [
          [10, 0],
          [0, 10],
        ])
          d.body.tube(
            [
              [x * 1.06, d.yB + 6, z * 1.06],
              [x * 1.3, d.yB - 1, z * 1.3],
              [x * 1.05, d.yB - 14, z * 1.05],
              [x * 1.25, 12, z * 1.25],
              [x * 1.6, 8, z * 1.6],
            ],
            1.5,
            M.lava,
            18,
            7,
          );
        d.xa = g;
        d.xb = f;
        d.top = 40;
        d.lamp = [0xff7a2a, 0.07];
      }
      if (has('B4')) {
        // Dragon Breath: a dragon of black iron before the sun
        raise(d, 5, (k) => plinth(k, 5, 8, M.basalt[1], M.basalt, M.gold, M.lava));
        const n = kit(),
          j = kit(),
          b = d.body,
          y = d.yB;
        d.hoop = null;
        // head and neck, looking along +x; the jaw hangs at (3, -3)
        n.box(12, 7.4, 9, M.ironD, 2, -2.6, 0, { b: 2 });
        n.box(11, 4.2, 6.6, M.ironD, 11.6, -1.4, 0, { b: 1.4 });
        n.box(8, 1.6, 3, M.gold, 10, 2.4, 0, { b: 0.6 });
        n.box(2.6, 2.4, 5.4, M.ironD, 16.6, 1.2, 0, { b: 0.8 });
        for (const e of [-1, 1]) {
          n.ball(1.35, M.lava, 6.6, 2.7, e * 3.7);
          n.beam([3.4, 4.6, e * 4.2], [9.4, 3.7, e * 3.6], 1.6, M.gold);
          n.tube(
            [
              [-1, 3.4, e * 3.4],
              [-7, 6.6, e * 5.6],
              [-12, 11, e * 6],
              [-15, 17, e * 4.6],
            ],
            1.2,
            M.bone,
            14,
            7,
          );
          n.spike([-14.6, 16, e * 4.7], [-15, 23, e * 3], 1.25, M.bone, 7);
          n.spike([-2, -1, e * 4.4], [-10, -2, e * 9], 1.7, M.gold, 4);
          n.spike([-2, -2, e * 4], [-8, -6.4, e * 7.4], 1.4, M.red[1], 4);
          n.ball(0.7, M.lava, 17.6, 2.8, e * 1.6);
          for (let i = 0; i < 5; i++)
            n.spike([15.6 - i * 2.4, -1, e * 2.9], [15.8 - i * 2.4, -3.6, e * 2.7], 0.7, M.bone, 5);
        }
        for (let i = 0; i < 4; i++)
          n.spike([3 - i * 3.4, 4.2 - i * 0.3, 0], [0 - i * 3.6, 9 - i * 0.6, 0], 1.5, M.gold, 4);
        n.box(9, 1, 4.6, M.lava, 9, -2, 0, { b: 0.3 });
        for (let i = 0; i < 7; i++) {
          const u = i / 6,
            x = lerp(-5, -1.4, u) - 4.6 * sin(u * Math.PI),
            yy = lerp(-1.6, -20, u);
          n.torus(4 + u * 1.8, 2, i % 2 ? M.ironD : M.basalt[0], x, yy, 0, {
            rx: Math.PI / 2,
            ry: 0,
            rz: lerp(1.1, 0, u),
            seg: 12,
            ts: 4,
          });
          n.spike([x - 5, yy + 1, 0], [x - 9.5, yy + 3.4, 0], 1.5, M.gold, 4);
        }
        j.box(12.6, 2.4, 5.8, M.ironD, 6, -2.4, 0, { b: 0.9 });
        for (const e of [-1, 1])
          for (let i = 0; i < 4; i++)
            j.spike([11 - i * 2.6, -0.4, e * 2.2], [11.2 - i * 2.6, 2, e * 2.1], 0.6, M.bone, 5);
        j.spike([4, -2, 0], [1, -7, 0], 1.2, M.gold, 4);
        for (const e of [-1, 1]) {
          // iron wings, left and right on screen
          const at = (o, h, f = 0) => [o * e * D + f * D, y + h, -o * e * D + f * D],
            tips = [at(27, 24, -5), at(31, 12, -4), at(27, 0, -3), at(19, -8, -2)],
            root = at(8, 2, -5),
            mid = at(17, 19, -7);
          b.beam(root, mid, 2.4, M.ironD);
          for (const t of tips) {
            b.beam(mid, t, 1.3, M.ironD);
            b.spike(t, [t[0] * 1.08, t[1] - 3, t[2] * 1.08], 0.9, M.gold, 5);
          }
          b.spike(mid, [mid[0], mid[1] + 7, mid[2]], 1.4, M.gold, 5);
          const pos = [],
            tri = (p, q, r) => pos.push(...p, ...q, ...r, ...p, ...r, ...q);
          const inner = at(9, -5, -4);
          [...tips, inner].reduce((p, q) => {
            const m = p.map((v, i) => ((v + q[i]) / 2) * 0.86 + mid[i] * 0.14);
            tri(mid, p, m);
            tri(mid, m, q);
            return q;
          });
          tri(mid, inner, root);
          b.add(geoFrom(pos), M.cRed);
        }
        d.gun = n;
        d.xb = j;
        d.h = y + 22;
        d.reach = 18;
        d.top = 24;
        d.lamp = [0xff8a30, 0.055];
      }
      if (has('C2')) {
        // Stoke: a forge with bellows. White Heat: a glowing crucible. Phoenix: what lives in it
        const b = kit(),
          w = kit(),
          C3 = has('C3'),
          C4 = has('C4'),
          y = C4 ? 40 : C3 ? 34 : 27,
          r = 1;
        slab(b, 8, M.basalt[1], M.basalt[2], C4 ? 18 : 16.6);
        b.turn(
          [
            [13, 4.4],
            [12.4, 9],
            [9.4, y - 9],
            [9, y - 4],
            [10.6, y - 2],
          ],
          8,
          M.basaltD,
        );
        for (let q = 5, i = 0; q < y - 5; q += 5.2, i++)
          b.ring(lerp(13.6, 10.4, clamp01((q - 5) / (y - 12))), q, 4.8, 8, 3.2, M.basalt, i % 2 ? 0 : 0.5, 0.9);
        b.sides((s, i) => {
          s.box(2.4, 9, 8, M.basaltD, 12, 4.8, 0, { b: 0.5 });
          s.box(1, 7, 5.6, C3 ? M.white : M.lava, 13, 5.4, 0, { b: 0 });
          for (const e of [-1, 1]) {
            s.box(2, 8, 1.6, M.copper, 13.1, 4.6, e * 3.6);
            s.beam([13.1, 12.2, e * 3.8], [13.1, 15.4, 0], 1.8, M.copper);
            s.box(1.2, 7, 0.8, M.ironD, 13.6, 5, e, { b: 0 });
          }
          if (C3)
            s.tube(
              [
                [9, y - 2, 6],
                [14, y - 5, 8],
                [14.6, 14, 8.6],
                [13, 6, 8.6],
              ],
              1.4,
              M.copper,
              14,
              8,
            );
          drift(
            w,
            ...[
              [11, 6.8, 11],
              [-11, 6.8, 11],
              [-11, 6.8, -11],
              [11, 6.8, -11],
            ][i],
            6,
            6,
            1.4,
          );
          s.box(4, 3, 4, M.copper, 11, 3.6, 11);
        });
        b.turn(
          [
            [9.4, y - 5],
            [13.6, y - 2],
            [14.2, y],
            [14.2, y + 2.6],
            [12.6, y + 3],
            [11.4, y + 1],
            [0, y],
          ],
          16,
          M.ironD,
          0,
          0,
          0,
          { smooth: true },
        );
        b.turn(
          [
            [13.8, 0],
            [15, 0.4],
            [15, 2],
            [13.8, 2.4],
          ],
          16,
          C3 ? M.gold : M.copper,
          0,
          y + 0.8,
          0,
        );
        b.turn(
          [
            [11.8, 0],
            [0, 1.4],
          ],
          16,
          C3 ? M.white : M.lava,
          0,
          y + 1,
          0,
        );
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4,
            q = 3 + (i % 3) * 3;
          b.rock(2.4, i % 3 ? M.lava : M.basaltD, cos(a) * q, y + 1.8, sin(a) * q, { ry: a });
        }
        const bel = kit();
        bel.turn(
          [
            [0, 0],
            [5.4, 0],
            [6, 0.12],
            [4.6, 0.2],
            [6, 0.3],
            [4.6, 0.4],
            [6, 0.5],
            [4.6, 0.6],
            [6, 0.7],
            [4.6, 0.8],
            [6, 0.9],
            [5.4, 1],
            [0, 1],
          ],
          12,
          M.leather,
        );
        bel.box(8, 0.09, 13, M.wood[2], 0, 0.99, 0, { b: 0.02 });
        bel.box(1.6, 0.12, 5, M.gold, 0, 1.05, 0, { b: 0.02 });
        // bellows stand left and right on screen; pipes carry the wind in
        d.bell = (C3 ? [-1, 1] : [1]).map((e) => {
          const x = 15.6 * e * D,
            z = -15.6 * e * D;
          b.box(9, 6, 9, M.wood[1], x, 2, z, { ry: Math.PI / 4 });
          b.turn(
            [
              [1.5, 0],
              [1.5, 8],
            ],
            10,
            M.copper,
            x * 0.95,
            6,
            z * 0.95,
            { rz: e * 0.9 },
          );
          return [x, 8, z];
        });
        if (!C4) {
          const e = -1;
          b.turn(
            [
              [3.6, 0],
              [2.8, 22],
              [3.8, 23],
              [3.8, 26],
              [2.6, 26],
            ],
            8,
            M.basalt[1],
            11 * e,
            y - 6,
            11 * e,
          );
          b.torus(3.4, 0.6, M.copper, 11 * e, y + 6, 11 * e, { seg: 8 });
          d.flue = [-11, y + 20, -11];
        }
        if (C4) {
          const n = kit();
          round(8, (x, z, a, i) => {
            b.spike([x * 14.4, y, z * 14.4], [x * 18.6, y + (i % 2 ? 9 : 15), z * 18.6], 2.2, M.gold, 5);
            b.ball(1.1, M.white, x * 15.4, y + 1.8, z * 15.4);
          });
          n.ball(1, M.gold, 0, 0, 0, { s: [6.4, 4, 3.4], rz: 0.75 });
          n.ball(1, M.white, 1.8, -0.6, 0, { s: [4, 3, 2.6], rz: 0.75 });
          taper(
            n,
            [
              [3.4, 3.6, 0],
              [6, 7.4, 0],
              [5.6, 11, 0],
              [7.6, 13.4, 0],
            ],
            2.4,
            1.3,
            M.gold,
            14,
            9,
          );
          n.ball(2.1, M.gold, 7.8, 13.6, 0);
          n.spike([9.4, 13.6, 0], [13, 12.4, 0], 0.95, M.white, 5);
          for (const e of [-1, 1]) n.ball(0.5, M.white, 9, 14.4, e * 1.4);
          for (let i = -1; i < 2; i++) n.spike([6.8, 15, i * 0.6], [2.6, 21, i * 3], 0.7, M.lava, 4);
          const wing = (e) => {
            const k = kit(),
              F = M.flame;
            for (let i = 0; i < 11; i++) {
              const u = i / 10,
                y0 = 5.5 * sin(u * 2),
                z = e * (1.6 + i * 1.95),
                l = 8 + 8 * sin(u * 2.3); // long flight feathers, a shorter row over them
              k.add(petal(l, 1.9, 0.25, 0.75), F[0], -0.6 - u * 1.6, y0, z, { rx: Math.PI - e * 0.5 * u, ry: 0 });
              k.add(petal(l * 0.62, 1.8, 0.25, 0.85), F[1], 0.3 - u * 1.4, y0 + 0.6, z, { rx: Math.PI - e * 0.4 * u });
              k.add(petal(l * 0.34, 1.7, 0.2, 0.95), F[2], 0.9 - u * 1.2, y0 + 1, z, { rx: Math.PI - e * 0.3 * u });
            }
            for (let i = 0; i < 9; i++)
              k.beam(
                [0.4, 1 + 5.5 * sin((i / 8) * 2), e * (0.8 + i * 2.35)],
                [0.4 - i * 0.12, 1 + 5.5 * sin(Math.min(1, i / 8 + 0.12) * 2), e * (3.2 + i * 2.35)],
                1.9,
                M.gold,
              );
            return k;
          };
          d.sigil = n;
          d.xa = wing(-1);
          d.xb = wing(1);
        }
        d.xc = bel;
        Object.assign(d, {
          body: b,
          wheel: null,
          hoop: null,
          snow: w,
          yB: y - 4,
          h: y + (C4 ? 24 : 12),
          rim: [15, y],
          src: [y + 9, 2],
          top: C4 ? 26 : C3 ? 24 : 20,
        });
        if (C3) d.lamp = [C4 ? 0xffa040 : 0xffc070, C4 ? 0.07 : 0.035];
      }
    },
    lightning(d, has) {
      if (has('A4')) {
        raise(d, 7, (k) => plinth(k, 7, 8, M.violet[1], M.violet, M.gold, M.arcane));
        d.cloud = null;
        const v = kit();
        for (let i = 0; i < 15; i++) {
          const a = (i / 15) * TAU,
            q = 5.4 + 2.6 * H(i, 3);
          v.add(billow(q), M.cloud, cos(a) * 16, 2.4 * (H(i, 5) - 0.5), sin(a) * 16, { s: [1, 0.72, 1], ry: i });
          if (i % 3 === 0)
            v.add(billow(q * 0.66), M.cloud, cos(a + 0.2) * 23, -1, sin(a + 0.2) * 23, { s: [1, 0.7, 1] });
        }
        d.xa = v;
        d.top = 44;
        d.lamp = [0xb890ff, 0.05];
      } // Endless Arc: the cloud turns round an open eye
      if (has('B4')) {
        raise(d, 7, (k) => {
          plinth(k, 7, 8, M.violet[1], M.violet, M.gold, M.arcane);
        });
        const r = kit();
        round(16, (x, z, a, i) => {
          r.spike(
            [x * 24, z * 24, 0],
            [x * (i % 2 ? 29 : 34), z * (i % 2 ? 29 : 34), 0],
            i % 2 ? 1.1 : 1.8,
            i % 4 ? M.gold : M.volt,
            4,
          );
        });
        r.torus(24, 1.1, M.gold, 0, 0, 0, { rx: 0, seg: 50 });
        r.torus(21.6, 0.5, M.volt, 0, 0, 0, { rx: 0, seg: 50 });
        d.xa = r;
        d.top = 38;
        d.lamp = [0xffe08a, 0.06];
      } // Skybreaker: a sunburst behind the bolt
      if (has('C2')) {
        // Live Wire: cross-arms with insulators. Storm Grid: a thundercloud in a golden cage
        const C3 = has('C3'),
          C4 = has('C4');
        if (C3)
          raise(d, C4 ? 7 : 5, (k) =>
            plinth(k, C4 ? 7 : 5, 8, M.violet[1], M.violet, C4 ? M.gold : M.bronze, M.arcane),
          );
        const b = d.body,
          y = d.yT;
        d.ends = [];
        const armAt = (yy, l, a) => {
          const x = cos(a),
            z = sin(a);
          b.beam([-x * l, yy, -z * l], [x * l, yy, z * l], 1.9, M.bronze);
          for (const e of [-1, 1]) {
            b.beam([x * e * 3, yy - 6, z * e * 3], [x * e * l * 0.72, yy, z * e * l * 0.72], 1.1, M.bronzeD);
            const px = x * e * l,
              pz = z * e * l;
            for (let j = 0; j < 4; j++)
              b.turn(
                [
                  [0.8, 0],
                  [2.3 - j * 0.14, 0.5],
                  [0.8, 1.3],
                ],
                12,
                M.cream,
                px,
                yy - 2.6 - j * 1.5,
                pz,
                { smooth: true },
              );
            b.ball(1.7, M.volt, px, yy - 9, pz);
            b.spike([px, yy + 0.6, pz], [px, yy + 5, pz], 1, M.gold, 6);
            d.ends.push([px, yy - 9, pz]);
          }
        };
        const q = -Math.PI / 4;
        armAt(y + 1, C4 ? 23 : 20, q);
        if (C3) armAt(y - 11, C4 ? 25 : 23, C4 ? q + Math.PI / 2 : q);
        if (!C4)
          for (const e of [-1, 1])
            b.tube(
              [
                [cos(q) * 20 * e, y + 6, sin(q) * 20 * e],
                [cos(q) * 10 * e, y + 3, sin(q) * 10 * e],
                [cos(q) * 4 * e, y + 5, sin(q) * 4 * e],
              ],
              0.45,
              M.copper,
              12,
              5,
            );
        if (C4) {
          const c = kit(),
            cy = y + 22;
          for (const [x, yy, z, r] of [
            [0, 0, 0, 8.6],
            [6, -1, -6, 6],
            [-6, -0.6, 6, 6.2],
            [5, 1, 5, 5.6],
            [-5, 1.4, -5, 5.8],
            [0, 5, 0, 6],
          ])
            c.add(billow(r), M.cloud, x, yy, z, { s: [1, 0.82, 1], ry: x });
          d.cloud = c;
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU,
              x = cos(a),
              z = sin(a);
            b.tube(
              [
                [x * 5, y + 5, z * 5],
                [x * 15, y + 12, z * 15],
                [x * 17, cy, z * 17],
                [x * 12, cy + 13, z * 12],
                [x * 1.6, cy + 18, z * 1.6],
              ],
              0.85,
              M.gold,
              22,
              7,
            );
            b.ball(1.3, M.volt, x * 17, cy, z * 17);
          }
          b.torus(16.8, 0.8, M.gold, 0, cy - 1, 0, { seg: 44 });
          b.torus(12.6, 0.7, M.gold, 0, cy + 12, 0, { seg: 36 });
          b.turn(
            [
              [3.4, 0],
              [2, 2.4],
              [2.8, 4],
              [0.9, 7],
              [0, 13],
            ],
            12,
            M.gold,
            0,
            cy + 17,
            0,
            { smooth: true },
          );
          b.ball(2, M.volt, 0, cy + 22, 0);
          d.cage = cy;
          d.h = cy;
          d.top = 36;
          d.lamp = [0xb890ff, 0.055];
          d.src = [y + 9, 3];
        } else d.top = 14;
      }
    },
  };

  const wrapPose = {
    archer(m) {
      if (m.has('A4')) {
        // three rings line up on the target as the bolt is drawn, and spin apart with the shot
        const lock = ss(0.3, 0.95, S.draw) * (1 - S.idle * 0.7),
          kick = after(260);
        aimAt(m.h, S.yaw);
        for (let i = 0; i < 3; i++) {
          const r = lerp(11 + i * 1.2, 8.4 - i * 1.9, lock) + 5 * kick,
            x = 15 + i * 7.5 + kick * 6;
          put(
            P.ring3,
            x,
            2 + (1 - lock) * sin(S.time * 1.1 + i * 2) * 1.6,
            0,
            (1 - lock) * 0.5 * sin(S.time * 0.8 + i * 2.1),
            0,
            r,
            1,
            0.2 + S.flash,
            S.fuse,
            r,
            S.time * (i % 2 ? -0.8 : 0.8) * (1 + 2 * lock),
          );
        }
        halo(27, 2, 0, 12 + 10 * S.flash, C.cannon, 0.12 + 0.35 * lock * S.ant + 0.6 * S.flash);
        lying(6, 5, 26 * lock, 0.35 * lock, 0.42 * lock, 0.6 * lock, 2);
        motes(12, 17, m.yD, m.yD + 34, GOLD, 0.6);
      }
      if (m.xa) {
        // Black Sky: the wheel, and a cloud of arrows that drifts round it
        const w = S.time * 0.5 + 1.6 * easeOut(clamp01(S.since / 700));
        stand(-3.4, m.ya + sin(S.time * 1.1) * 0.6, -3.4);
        solid(m.xa, 0, 0, 0, -w);
        for (let i = 0; i < 18; i++) {
          const a = i * 2.4 + S.time * (0.8 + 0.1 * (i % 3)) + 2 * easeOut(clamp01(S.since / 900)),
            u = (i % 6) / 5,
            r = 12 + 8 * u,
            y = 9 + u * 13 + 2 * sin(S.time * 1.4 + i);
          put(
            P.arrow,
            cos(a) * r,
            y,
            sin(a) * r,
            -a - Math.PI / 2,
            -0.2 - 0.3 * u,
            0.62,
            1,
            S.off ? -S.off : 0.1,
            S.fuse,
          );
          if (i % 3 === 0) halo(cos(a) * r, y, sin(a) * r, 5, C.pure.frost, 0.16);
        }
        halo(0, 14, 0, 26, C.pure.frost, 0.07 + 0.2 * S.flash);
      }
      if (m.perch) {
        // the falcon waits, looks about, and dives where the arrow went
        const [x, y, z] = m.perch,
          u = clamp01(S.since / 950),
          out = S.since < 950 ? sin(u * Math.PI) : 0,
          a = S.yaw + 0.5 * sin(u * TAU);
        if (out > 0)
          hawk(
            lerp(x, cos(a) * 44, out),
            y + 5 * sin(u * TAU) - 16 * out,
            lerp(z, sin(a) * 44, out),
            S.yaw + (u > 0.5 ? Math.PI : 0),
            0.72,
            0.2 + 0.7 * sin(S.time * 22),
            0.25 * (1 - out),
          );
        else hawk(x, y, z, S.yaw + 0.8 * sin(S.time * 0.37) * S.idle, 0.72, 0, 1);
        if (m.has('C3')) circling(25, m.yD + (m.nest ? 52 : 38), 0.6, S.seed, 0.8);
        if (m.nest) {
          circling(29, m.yD + 40, -0.5, S.seed + 2, 0.8); // the golden hawk spreads its wings when it marks
          const w = Math.max(after(420), 0.75 * S.ant, 0.6 * ss(0.86, 1, sin(S.time * 0.45 + S.seed)));
          hawk(
            0,
            m.nest + 1.6 * w,
            0,
            S.yaw + 0.3 * S.idle * sin(S.time * 0.4),
            1.75,
            0.75 * w + 0.15 * w * sin(S.time * 10),
            1 - w,
            true,
          );
          stand(0, m.nest, 0);
          halo(0, 4, 0, 30, C.cannon, 0.08 + 0.22 * w);
          motes(10, 15, -4, 22, GOLD, 0.6);
        }
      }
    },
    cannon(m) {
      if (m.arm) {
        // the arm lies back with a keg in its cup, then swings up and over
        const s = m.arm,
          sw = S.since < 110 ? S.since / 110 : 1 - ss(260, 900, S.since),
          ang = 2.72 - 1.5 * sw,
          load = ss(0.45, 0.62, S.draw),
          y = m.yA;
        aimAt(y, S.yaw);
        solid(m.gun);
        aimAt(y, S.yaw, 0);
        solid(m.load, 0, 11 * s, 0, 0, ang, 1, 0);
        const tx = cos(ang) * 15 * s - sin(ang) * 3,
          ty = 11 * s + sin(ang) * 15 * s + cos(ang) * 3;
        if (load > 0.02 && sw < 0.4) {
          solid(P.keg, tx, ty + (1 - load) * 9, 0, 0, 0, 0.9 * s * load);
          if (S.ant > 0.02) {
            spark(tx + 1, ty + 9 * s, 0, 0.9, 2, 1, 0.3, S.time * 9);
            halo(tx + 1, ty + 9 * s, 0, 7, C.cannon, 0.5);
          }
          if (S.el) tipOf(tx, ty + 10 * s, 0, 2.2);
        }
        stand(0, y, 0, S.yaw);
        K.shift(-8.6, 2.2, -8.4, 0.5);
        const pull = 1 - sw;
        crew(P.gunner, 0, 0, 0, 0, 0.12 * sw);
        K.arm(0.4, 10, -2.6, 4.6, 6 + 4 * pull, -1.4, -0.8, [0.04, 0.09, 0.26]);
        K.arm(0.4, 10, 2.6, 4.6, 6 + 4 * pull, 1.4, 0.8, [0.04, 0.09, 0.26]);
        stand(0, 0, 0);
        if (m.xb) solid(m.xb, 0, m.yT - 13, 18.6, 0, S.time * 0.5 + 1.2 * easeOut(clamp01(S.since / 700)));
        if (m.rail)
          for (let i = 0; i < 6; i++) {
            const [R, yR] = m.rail,
              a = (i / 6) * TAU + S.time * 0.35 + 0.5 * easeOut(clamp01(S.since / 900)),
              x = cos(a) * R,
              z = sin(a) * R,
              y0 = yR + 0.4 + 0.12 * sin(S.time * 14 + i);
            solid(P.cart, x, y0, z, -a - Math.PI / 2, 0, 0.82);
            solid(P.keg, x, y0 + 3, z, -a, 0, 0.92);
            const f = H(Math.floor(S.time * 18), i);
            spark(x, y0 + 12, z, 0.6 + 0.5 * f, 2.2, 1.1, 0.3, S.time * 8);
            halo(x, y0 + 12, z, 7, C.cannon, 0.3 + 0.3 * f);
          }
        return true;
      }
      if (m.stacks) {
        solid(m.xa, 0, m.ya, 0, -S.yaw * 2 - S.time * 0.12, 0, 1 + 0.05 * Math.max(0, S.kick));
        m.stacks.forEach(([x, y, z], i) => {
          flame(x, y - 3, z, 6, (11 + 12 * S.flash) * (0.9 + 0.2 * sin(S.time * 5 + i)), i);
          for (let j = 0; j < 2; j++) {
            const u = (S.time * 0.35 + i * 0.27 + j / 2) % 1;
            put(P.smoke, x + u * 8, y + 7 + u * 20, z, 0, 0, 3 + 6 * u, 0.26 * (1 - u), 0.2);
          }
        });
        if (S.since < 800) {
          const u = S.since / 800;
          round(14, (x, z) =>
            put(
              P.smoke,
              x * (16 + 22 * easeOut(u)),
              3 + 5 * u,
              z * (16 + 22 * easeOut(u)),
              0,
              0,
              5 + 6 * u,
              0.4 * (1 - u),
              1,
            ),
          );
        }
      } else if (m.xa) {
        const w = (Math.floor(S.shots) * TAU) / 6 + (easeOut(clamp01(S.since / 420)) * TAU) / 6;
        solid(m.xa, 0, m.ya, 0, -w + 0.2);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + w - 0.2,
            x = cos(a) * 17,
            z = sin(a) * 17;
          if ((i + Math.floor(S.time)) % 3 === 0) {
            spark(x, m.ya + 3, z, 0.7, 2, 1, 0.3, S.time * 9);
            halo(x, m.ya + 3, z, 7, C.cannon, 0.35 * H(Math.floor(S.time * 15), i));
          }
        }
        motes(8, 16, m.ya, m.ya + 28, GOLD, 0.6);
      }
    },
    frost(m) {
      if (m.has('A4')) {
        const y = m.h + 6,
          q = 1 + 0.1 * S.flash + 0.05 * S.ant;
        stand(-7, y, -7, -Math.PI / 4);
        put(
          m.xi,
          0,
          0,
          0,
          0,
          S.time * 0.16 + 0.5 * easeOut(clamp01(S.since / 900)),
          q,
          1.15 + 0.5 * S.ant + S.flash,
          S.fuse,
          1,
        );
        stand(0, 0, 0);
        halo(-7, y, -7, 40, C.pure.frost, 0.16 + 0.12 * S.ant + 0.2 * S.flash);
        motes(22, 20, 8, y + 26, [0.8, 1.05, 1.3], 0.7, 0.14);
      }
      if (m.has('B4')) {
        const w = S.time * 1.3 + easeOut(clamp01(S.since / 700)) * 2;
        for (let i = 0; i < 3; i++)
          put(
            m.blades,
            2.4 * sin(S.time + i),
            m.yS + 40 + i * 11,
            2.4 * cos(S.time * 0.9 + i),
            0,
            w * (1.15 - 0.15 * i) * (i % 2 ? -1 : 1),
            0.12 * sin(S.time * 0.8 + i),
            0.72 + i * 0.27,
            1 + 0.4 * S.flash,
            S.fuse,
            1,
          );
        for (let i = 0; i < 40; i++) {
          const u = (S.time * 0.34 + i * 0.0618 * 5) % 1,
            a = i * 2.4 + S.time * 3 + u * 5,
            r = 6 + 20 * u * u + 6 * u;
          spark(cos(a) * r, m.yS + 20 + u * 48, sin(a) * r, 0.75 * sin(u * Math.PI), 0.85, 1.05, 1.25, a);
        }
        for (let i = 0; i < 9; i++) {
          const u = (S.time * 0.3 + i / 9) % 1,
            a = i * 2.4 + S.time * 2.2 + u * 4,
            r = 7 + 20 * u;
          put(P.smoke, cos(a) * r, m.yS + 18 + u * 46, sin(a) * r, 0, 0, 6 + 9 * u, 0.2 * sin(u * Math.PI), 2);
        }
        halo(0, m.yS + 46, 0, 34, C.pure.frost, 0.12 + 0.2 * S.flash);
      }
      if (m.ball) {
        // the snowball gathers, tips over the lip and rolls away; snow pours down the slopes
        const [x, y, z] = m.ball,
          k = S.since < 420 ? 0 : ss(420, 1000, S.since),
          u = clamp01(S.since / 420);
        put(m.extra, 0, 0, 0, 0, 0, 1, 1 + 0.5 * S.flash, S.fuse, S.grow);
        if (k > 0) solid(P.snowball, x, y + 1.2 * S.ant, z, S.time * 0.4, S.time * 0.25, 6.6 * k);
        else
          solid(
            P.snowball,
            x + cos(S.yaw) * 26 * u,
            y + 8 * sin(u * 2.4) - 16 * u * u,
            z + sin(S.yaw) * 26 * u,
            0,
            -u * 7,
            6.6,
          );
        for (let i = 0; i < 14; i++) {
          const v = (S.time * 0.26 + i * 0.0719) % 1,
            a = Math.PI / 4 + (H(i, 2) - 0.5) * 2.6,
            r = 6 + 12 * v;
          put(
            P.smoke,
            cos(a) * r,
            50 - 44 * v,
            sin(a) * r,
            0,
            0,
            4 + 6 * v,
            (0.2 + 0.4 * after(500)) * sin(v * Math.PI),
            2,
          );
        }
        motes(18, 19, 10, 76, [0.9, 1.05, 1.2], 0.7, 0.12);
        halo(x, y, z, 26, C.pure.frost, 0.12 + 0.12 * S.ant + 0.25 * S.flash);
        if (S.el) tipOf(x, y + 8, z, 3);
        return true;
      }
      if (m.mir) {
        const y = m.h + sin(S.time * 1.3 + S.seed) * 0.5;
        put(m.extra, 0, 0, 0, 0, 0, 1, 1 + 0.4 * S.flash, S.fuse, S.grow);
        aimAt(y, S.yaw);
        solid(m.gun, -1.4 * S.kick);
        solid(m.xb, -1.8 * S.kick, 0, 0, S.time * 0.3 * S.idle, 0.05 * sin(S.time), m.mir, 0.3 + 0.5 * S.ant + S.flash);
        put(
          m.xi,
          -1.8 * S.kick,
          0,
          0,
          S.time * 0.3 * S.idle,
          0.05 * sin(S.time),
          m.mir * (1 + 0.05 * S.flash),
          1.1 + 0.4 * S.ant + 0.6 * S.flash,
          S.fuse,
          1,
        );
        halo(4, 0, 0, m.mir * 1.6, C.pure.frost, 0.14 + 0.3 * S.ant + 0.5 * S.flash);
        if (m.has('C3'))
          for (const [x, r] of [
            [11, 8],
            [17, 6],
          ])
            halo(x, 0, 0, r * 1.2, C.pure.frost, 0.08 + 0.35 * S.ant + 0.4 * S.flash);
        if (S.ant > 0.02) beam(4, 0, 0, 0, 0, 5, 24 * S.ant, C.pure.frost, 0.3 * S.ant);
        if (S.el) tipOf(m.reach, 0, 0, 2.4);
        stand(0, 0, 0);
        for (let i = 0; i < 5; i++) {
          const u = (S.time * 0.17 + i / 5 + S.seed) % 1,
            a = i * 2.1 + S.seed;
          put(
            P.smoke,
            cos(a) * (11 + 8 * u),
            m.yS + 6 - u * m.yS,
            sin(a) * (11 + 8 * u),
            0,
            0,
            4 + 5 * u,
            0.24 * sin(u * Math.PI),
            2,
          );
        }
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU - S.time * 0.7;
          put(
            P.shard,
            cos(a) * 15,
            y - 6 + 2 * sin(S.time * 1.6 + i),
            sin(a) * 15,
            -a,
            -0.3,
            2.6,
            0.7 + S.ant,
            S.fuse,
            1,
            5.4,
          );
        }
        return true;
      }
    },
    fire(m) {
      if (m.has('A4')) {
        const y = m.yB + 22,
          w = S.time * 0.35 + easeOut(clamp01(S.since / 800));
        solid(m.xa, 0, m.yB + 6 + sin(S.time * 0.9) * 1.6, 0, -w, 0, 1, 0.3 + S.flash);
        solid(m.xb, 0, y + 20 + 2.4 * S.ant + sin(S.time * 1.3), 0, w * 1.4, 0.05 * sin(S.time), 0.86, 0.5 * S.flash);
        put(P.core, 0, m.yB + 6, 0, 1, 0, 15, 1.1, 1.1, 1.2, 34 * (1 + 0.2 * S.flash));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + w;
          flame(cos(a) * 23, m.yB + 15, sin(a) * 23, 4.6, 9, a, 1, 0.6, 0.4);
        }
        motes(20, 24, 6, y + 40, [2.3, 0.7, 0.08], 0.9, 0.2);
        halo(0, y + 8, 0, 44, C.fire, 0.12 + 0.2 * S.flash);
      }
      if (m.has('B4')) {
        // the dragon breathes in, opens its jaws and lets go
        const y = m.h + sin(S.time * 1.2 + S.seed) * 0.8,
          fl = after(320),
          open = 0.12 + 0.3 * S.ant + 0.62 * fl,
          sun = 11 + 0.4 * sin(S.time * 5) + 2 * S.ant,
          bx = -13;
        aimAt(y, S.yaw, 0.04 * S.ant + 0.1 * S.kick);
        solid(m.gun, -2.6 * S.kick - 1.4 * S.ant, 0, 0, 0, 0, 1, 0.4 * S.ant + S.flash);
        solid(m.xb, 3 - 2.6 * S.kick - 1.4 * S.ant, -2.6, 0, 0, -open, 1, 0.4 * S.ant + S.flash);
        const cold = S.el === 'frost',
          c = cold ? [0.3, 0.55, 2] : [1, 1, 1];
        lying(8, 4 + 3 * S.ant, 9 + 5 * S.ant, ...c, -1.4);
        if (fl > 0.06)
          for (let i = 0; i < 4; i++)
            lying(
              13 + i * 7 * (1 - fl * 0.3),
              (9 + i * 4) * fl,
              30 * fl,
              ...c,
              -1.6,
              (H(i, Math.floor(S.time * 20)) - 0.5) * 0.3,
            );
        halo(15, -1, 0, 12 + 16 * fl, C.fire, 0.2 + 0.3 * S.ant + 0.6 * fl);
        for (const e of [-1, 1]) {
          halo(7, 2.8, e * 4.2, 3.4, C.fire, 0.8);
          const u = (S.time * 0.5 + (e + 1) * 0.2) % 1;
          put(P.smoke, 18 + 5 * u, 3 + 8 * u, e * 1.6, 0, 0, 1.6 + 3.4 * u, 0.4 * (1 - u), cold ? 2 : 0.1);
        }
        stand(0, 0, 0);
        const yy = m.yB + 27;
        put(P.orb, bx, yy, bx, S.time * 0.3, 0, sun, 0.95 + 0.3 * S.ant + 0.4 * fl, 4, 0);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU + S.time * 0.4;
          flame(
            bx + cos(a) * sun * 0.6,
            yy + 2 + (i % 3) * 2,
            bx + sin(a) * sun * 0.6,
            8,
            15 * (0.8 + 0.3 * sin(S.time * 3 + i * 2)),
            a,
            0.95,
            0.62,
            0.5,
          );
        }
        ringlight(bx, yy, bx, 40, C.fire, 0.14 + 0.2 * fl);
        for (let i = 0; i < 4; i++) {
          const a = ((i + 0.5) / 4) * TAU;
          flame(cos(a) * 18.4, 30.4 + m.dy, sin(a) * 18.4, 5.4, 10, a, ...c);
        }
        motes(16, 20, m.yB, m.yB + 52, [2.3, 0.7, 0.08], 0.8, 0.3);
        return true;
      }
      if (m.bell) {
        // bellows breathe; every breath feeds the fire
        const C3 = m.has('C3'),
          C4 = m.has('C4'),
          y = m.yB + 5,
          rate = 2 + 2 * (1 - S.idle),
          hot = clamp01(0.25 + S.heat),
          cold = S.el === 'frost',
          tint = cold ? [0.3, 0.55, 2] : C3 ? [1.15, 1.15, 1.25] : [1, 1, 1],
          h = (C3 ? 22 : 19) * (0.85 + 0.3 * hot + 0.4 * S.flash + 0.1 * sin(S.time * rate));
        m.bell.forEach(([x, by, z], i) => {
          const q = 0.5 + 0.5 * sin(S.time * rate + i * Math.PI);
          solid(m.xc, x, by, z, Math.PI / 4, 0, 0.82, 0, 7 + 6 * q);
          if (q > 0.9) put(P.smoke, x * 0.8, by + 15, z * 0.8, 0, 0, 3, 0.2, 2);
        });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + 0.6;
          flame(cos(a) * 7.4, y, sin(a) * 7.4, h * 0.36, h * (0.6 + 0.18 * sin(i * 2.7)), a, ...tint);
        }
        flame(0, y, 0, h * 0.6, h * 1.1, S.seed, ...tint);
        put(
          P.core,
          0,
          y + 0.4,
          0,
          S.seed,
          0,
          h * (C3 ? 0.55 : 0.4),
          1.1,
          1.1,
          cold ? 2 : C3 ? 1.4 : 1,
          h * (C3 ? 0.9 : 0.62),
        );
        ringlight(0, y + 9, 0, C3 ? 36 : 28, C3 ? C.cannon : C.fire, 0.1 + 0.1 * S.ant + 0.25 * S.flash);
        if (m.flue)
          for (let i = 0; i < 4; i++) {
            const [x, fy, z] = m.flue,
              u = (S.time * 0.24 + i / 4) % 1;
            put(
              P.smoke,
              x + u * 13,
              fy + u * 28,
              z,
              0,
              0,
              4 + 8 * u,
              0.32 * sin(Math.min(1, u * 1.3) * Math.PI),
              cold ? 2 : 0,
            );
          }
        motes(C3 ? 22 : 14, 11, y + 6, y + 40, [2.3, C3 ? 1.1 : 0.75, C3 ? 0.35 : 0.08], 0.85, 0.42);
        if (cold) steam(m.yB + 8, 5);
        if (C4) {
          // the firebird
          const beat = sin(S.time * (2.4 + 2 * after(500))),
            up = 0.35 + 0.5 * beat + 0.4 * S.flash,
            by = m.h + 1.6 * sin(S.time * 2.4 - 1) + 2 * S.flash,
            yaw =
              Math.PI / 4 + 0.35 * sin(S.time * 0.3) * S.idle + (S.idle > 0.5 ? 0 : 0.35 * sin(S.yaw - Math.PI / 4));
          stand(0, by, 0, yaw, 1.12);
          solid(m.sigil, 0, 0, 0, 0, 0, 1, 0.3 + S.flash);
          solid(m.xa, 0, 2, -1.4, 0.25, 0, 1, 0.35 + S.flash, 1, up);
          solid(m.xb, 0, 2, 1.4, -0.25, 0, 1, 0.35 + S.flash, 1, -up);
          for (const e of [-1, 1])
            for (let i = 0; i < 6; i++) {
              const r = 5 + i * 3.4,
                yy = 2 + r * sin(up) + 4 * sin((i / 5) * 2);
              put(
                P.flame,
                -2,
                yy - 3,
                e * r * cos(up),
                0,
                0,
                5.6 - 0.3 * i,
                ...tint,
                11 + 3 * sin(i + S.time * 5) + 6 * S.flash,
                e * 0.5,
              );
            }
          for (let i = 0; i < 5; i++)
            put(P.flame, -5 - i * 1.6, -5 - i * 3, (i - 2) * 1.6, 0, 1.9 + 0.12 * sin(S.time * 3 + i), 6, ...tint, 17);
          halo(2, 3, 0, 30, C.fire, 0.18 + 0.25 * S.flash);
        }
        if (S.el === 'lightning') {
          const c = Math.floor(S.time * 13);
          stand(0, 0, 0);
          for (let i = 0; i < 3; i++)
            if (H(c, i) > 0.4) {
              const a = H(c, i + 5) * TAU;
              arc(0, y + 12, 0, cos(a) * 14, y + 4, sin(a) * 14, 5, 3, 0.32, c + i, 1);
            }
        }
        return true;
      }
    },
    lightning(m) {
      const c = Math.floor(S.time * 13);
      if (m.has('A4')) {
        const cy = m.yT + 36 + sin(S.time * 0.8),
          glow = Math.max(S.flash, 0.3 + 0.3 * H(c, 3), 0.7 * S.ant);
        solid(
          m.xa,
          0,
          cy,
          0,
          -S.time * 0.3 - 0.8 * easeOut(clamp01(S.since / 800)),
          0.05 * sin(S.time * 0.7),
          1.02,
          glow,
        );
        shaft(0, m.h, 0, 5 + 2 * S.flash, cy - m.h + 30, C.violet, 0.35 + 0.4 * S.ant + S.flash);
        halo(0, cy, 0, 38, C.violet, 0.2 * glow + 0.08);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU + S.time * 0.5,
            b = a + TAU / 8,
            y1 = cy - 11 + 1.6 * sin(S.time * 1.4 + i),
            y2 = cy - 11 + 1.6 * sin(S.time * 1.4 + ((i + 1) % 8)),
            r = 19;
          put(P.orb, cos(a) * r, y1, sin(a) * r, S.time, 0, 2.3 + 0.5 * S.flash, 1, 0, 0);
          if (H(Math.floor(c / 2) + i * 3, 1) > 0.25)
            arc(cos(a) * r, y1, sin(a) * r, cos(b) * r, y2, sin(b) * r, 4, 1.7, 0.36, c + i * 11, 1, false);
        }
        arc(0, m.h + 4, 0, 2, cy + 6, 0, 6, 3, 0.6, c, 1);
      }
      if (m.has('B4')) {
        stand(-6, m.h, -6, -Math.PI / 4);
        solid(
          m.xa,
          0,
          0,
          0,
          0,
          S.time * 0.22 + 0.6 * easeOut(clamp01(S.since / 700)),
          1 + 0.06 * S.flash + 0.03 * S.ant,
          0.2 + 0.6 * S.ant + S.flash,
        );
        stand(0, 0, 0);
        for (let i = 0; i < 2; i++) {
          const a = i * Math.PI + S.time * 0.9,
            y = m.h + 4 * sin(S.time * 1.3 + i * 3);
          solid(m.sigil, cos(a) * 25, y, sin(a) * 25, Math.PI / 4 + S.time * 1.6, 0, 0.46, 0.4 + S.flash);
          if (H(Math.floor(c / 2), i) > 0.45) arc(0, m.h, 0, cos(a) * 25, y, sin(a) * 25, 6, 3, 0.36, c + i, 1);
        }
        shaft(0, m.h + 12, 0, 3.4 + 3 * S.flash, 60, C.lightning, 0.1 + 0.3 * S.ant + 1.2 * S.flash);
        halo(0, m.h, 0, 44, C.lightning, 0.07 + 0.12 * S.ant + 0.3 * S.flash);
      }
      if (m.ends) {
        // sparks run along the arms to the insulators
        m.ends.forEach(([x, y, z], i) => {
          halo(x, y, z, 7 + 5 * S.flash, C.lightning, 0.22 + 0.3 * S.ant + 0.4 * S.flash);
          if (H(Math.floor(c / 3) + i * 5, S.seed) > 0.62 - 0.3 * S.ant)
            arc(x, y, z, x * 0.24, y - 5, z * 0.24, 6, 2.4, 0.3, c + i * 7, 0.9);
        });
        if (m.cage) {
          const cy = m.cage + 0.8 * sin(S.time * 1.1),
            st = H(Math.floor(S.time * 1.6 + S.seed), 4) > 0.5 && (S.time * 1.6 + S.seed) % 1 < 0.35 ? 1 : 0,
            glow = Math.max(S.flash, 0.3 + 0.5 * st * H(c, 3), 0.85 * S.ant);
          solid(m.cloud, 0, cy, 0, 0.12 * S.time, 0, 1 + 0.03 * sin(S.time * 2) + 0.07 * S.ant, glow);
          halo(0, cy, 0, 34, C.violet, 0.16 + 0.35 * glow);
          put(P.orb, 0, m.yT + 6, 0, S.time, 0, 3.6 + S.ant, 1, S.fuse > 3 ? 0 : S.fuse, 0);
          for (let i = 0; i < 4; i++)
            if (H(Math.floor(c / 2) + i * 3, S.seed) > 0.4) {
              const a = (Math.floor(H(Math.floor(c / 2), i) * 8) / 8) * TAU;
              arc(cos(a) * 6, cy, sin(a) * 6, cos(a) * 17, m.cage, sin(a) * 17, 4, 2.4, 0.4, c + i * 9, 1);
            }
          arc(0, cy - 5, 0, 0, m.yT + 6, 0, 5, 2.4, 0.5, c, 0.8 + S.flash);
          for (let i = 0; i < 10; i++) {
            const u = (S.time * 1.5 + i * 0.317) % 1,
              a = i * 2.4,
              r = 3 + (i % 4) * 2.4;
            link(
              P.rod,
              cos(a) * r,
              cy - 6 - u * 14,
              sin(a) * r,
              cos(a) * r - 0.4,
              cy - 9 - u * 14,
              sin(a) * r,
              0.13,
              0.35,
              0.45,
              0.8,
            );
          }
          if (S.el === 'fire')
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * TAU + S.time;
              flame(cos(a) * 8, cy + 2, sin(a) * 8, 7, 15, a);
            }
          if (S.el === 'frost')
            round(6, (x, z, a, i) =>
              put(P.shard, x * 11, cy + 2 * sin(S.time * 2 + i), z * 11, -a, -0.3, 3, 1, 1, 1, 7.5),
            );
          return true;
        }
      }
    },
  };

  // ---------- the Thorn ----------
  // Living briars. A: venom blossoms up to one colossal nightshade. B: roots that grip, up to a fortress of hedge.
  // C: a nursery of seedlings, up to an ancient tree with a face. The head (petals and stem) is posed, the rest stands.
  function thorn(has) {
    const b = kit(),
      w = kit(),
      A = has('A2'),
      B = has('B2'),
      Cc = has('C2'),
      A3 = has('A3'),
      B3 = has('B3'),
      C3 = has('C3'),
      A4 = has('A4'),
      B4 = has('B4'),
      C4 = has('C4'),
      R = has('R');
    const y = A4 ? 52 : A3 ? 36 : A ? 32 : B4 ? 46 : B3 ? 32 : B ? 30 : C4 ? 60 : C3 ? 34 : Cc ? 28 : R ? 27 : 19,
      d = { body: b, snow: w, flags: [], hang: [], reach: 6 };
    // a raised bed: fieldstones, dark soil, then roots that crawl out over the rim
    b.turn(
      [
        [16.4, -5],
        [15.6, 2.4],
        [13, 5],
        [6, 6.6],
        [0, 7],
      ],
      14,
      M.soil,
      0,
      0,
      0,
    );
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * TAU,
        q = 3 + 1.1 * H(i, 2);
      b.rock(q, pick(M.stone, i, 8), cos(a) * 16, 1.6, sin(a) * 16, { ry: i * 1.7, rx: i, s: [1, 0.8, 1.1] });
      if (i % 2) drift(w, cos(a) * 16, 4, sin(a) * 16, 5, 5, 1.4);
    }
    if (R) {
      b.ring(17.4, 0, 3.6, 16, 3, M.stone, 0.5, 0.92);
      round(
        4,
        (x, z, a, i) => {
          b.turn(
            [
              [2.6, 0],
              [2.2, 6],
              [3, 7],
              [0, 9],
            ],
            6,
            M.stone[2],
            x * 16.4,
            0,
            z * 16.4,
          );
          b.ball(1.1, M.venom, x * 16.4, 9.4, z * 16.4);
          drift(w, x * 16.4, 8, z * 16.4, 5, 5, 1.6);
        },
        0.5,
      );
    }
    round(
      R ? 8 : 6,
      (x, z, a, i) => {
        const s = a + 0.5 * (H(i, 3) - 0.5),
          r = 17 + 3 * H(i, 4);
        briar(
          b,
          [
            [x * 5, 8, z * 5],
            [x * 10, 8.4, z * 10],
            [cos(s) * 14, 5, sin(s) * 14],
            [cos(s) * r, 0, sin(s) * r],
          ],
          1.8,
          0.7,
          pick(M.briar, i, 2),
          { thorns: 4, leaves: 2, id: i },
        );
      },
      0.2,
    );
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4,
        r = 6 + 8 * H(i, 6);
      b.add(new W.T.OctahedronGeometry(1, 0), pick(M.leafy, i, 2), cos(a) * r, 7.4 - r * 0.16, sin(a) * r, {
        ry: a,
        rz: 0.4,
        s: [2.4, 0.4, 1.2],
      });
    }
    // the trunk: stems wound round each other
    const n = R ? 4 : 3,
      fat = B4 || C4 ? 0 : A3 || B3 || C3 ? 1.35 : R ? 1.1 : 0.9;
    if (fat)
      for (let i = 0; i < n; i++) {
        const pts = [];
        for (let j = 0; j < 7; j++) {
          const u = j / 6,
            a = (i / n) * TAU + u * 3.6,
            r = lerp(7.6, 1.5, Math.pow(u, 0.65)) * (0.8 + 0.2 * fat);
          pts.push([cos(a) * r, lerp(4, y, u), sin(a) * r]);
        }
        briar(b, pts, 2.7 * fat, 1.3, M.briar[i % 3], { thorns: 9, leaves: R ? 6 : 4, id: i + 5 });
      }
    if (R)
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + 0.5,
          x = cos(a),
          z = sin(a);
        briar(
          b,
          [
            [x * 5, y * 0.45, z * 5],
            [x * 11, y * 0.62, z * 11],
            [x * 13, y * 0.85, z * 13],
            [x * 10, y * 0.98, z * 10],
          ],
          1.3,
          0.5,
          M.briar[i],
          { thorns: 6, leaves: 4, id: i + 12 },
        );
      }
    drift(w, 2, 7.6, 11, 9, 7, 1.6);
    drift(w, 11, 7.4, 1, 7, 9, 1.6);
    d.buds = [];
    if (A) {
      // side blossoms on their own stems
      const m = A4 ? 6 : A3 ? 4 : 2;
      for (let i = 0; i < m; i++) {
        const a = ((i + (A3 ? 0.5 : 0.25)) / m) * TAU - (A3 ? 0 : 0.78 + Math.PI / 4),
          x = cos(a),
          z = sin(a),
          h = y * (A4 ? 0.62 : 0.66) + (i % 2) * 5,
          r = A4 ? 18 : 15;
        briar(
          b,
          [
            [x * 5, 7, z * 5],
            [x * 9, h * 0.6, z * 9],
            [x * r * 0.86, h + 1, z * r * 0.86],
            [x * r, h, z * r],
          ],
          1.6,
          0.8,
          M.briar[i % 3],
          { thorns: 5, leaves: 5, id: i + 20 },
        );
        d.buds.push([x * r, h, z * r, a, A4 ? 0.62 : A3 ? 0.6 : 0.52]);
      }
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9;
        b.ball(0.9 + 0.5 * H(i, 1), M.venom, cos(a) * 9.6, 7 + (i % 3), sin(a) * 9.6);
      }
    }
    if (A4) {
      round(5, (x, z, a, i) => {
        b.add(petal(22, 7.4, 1.25, 0.5), M.leafy[i % 4], x * 4, y - 4, z * 4, { ry: -a, rz: -0.65 });
      });
      b.turn(
        [
          [3, 0],
          [6, 3],
          [7.4, 6],
          [6, 7.4],
          [0, 7.4],
        ],
        14,
        M.leafy[2],
        0,
        y - 6,
        0,
        { smooth: true },
      );
    }
    if (B) {
      // root fists; each is posed on its own
      const f = kit(),
        s = B4 ? 1.35 : B3 ? 1.15 : 1;
      taper(
        f,
        [
          [0, -3, 0],
          [2, 7, 0],
          [6, 14, 0],
          [12, 15, 0],
        ],
        3.6,
        2.6,
        M.bark[0],
        18,
        9,
      );
      for (const e of [-1, 0, 1]) {
        briar(
          f,
          [
            [11, 15, e * 1.6],
            [16, 16.4, e * 4],
            [19.4, 12.6, e * 4.6],
            [18.6, 8.6, e * 3.4],
          ],
          1.7,
          0.6,
          M.bark[1],
          { thorns: 3, id: e + 2 },
        );
      }
      briar(
        f,
        [
          [0, 0, 0],
          [-1, 6, 2.6],
          [4, 13, 2.4],
          [9, 15.6, -2],
        ],
        1,
        0.6,
        M.briar[0],
        { thorns: 6, leaves: 5, id: 8 },
      );
      f.torus(4.4, 1.5, M.soil, 0, -0.4, 0, { seg: 10 });
      d.xa = f;
      d.fist = s;
      d.fists = (B4 ? [-0.785, 0.785, 2.356] : B3 ? [-0.785, 2.356, 0.785] : [-0.785, 2.356]).map((a) => [
        cos(a) * 15,
        sin(a) * 15,
        a,
      ]);
      if (B3 && !B4) {
        b.turn(
          [
            [9, 6],
            [10.6, 11],
            [9, 17],
            [4, 21],
            [0, 22],
          ],
          9,
          M.leafD,
          0,
          0,
          0,
        );
        bush(b, 0, 12, 0, 11, 9.6, 11, 90, 4);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU,
            x = cos(a),
            z = sin(a);
          briar(
            b,
            [
              [x * 10, 5, z * 10],
              [x * 14, 14, z * 14],
              [x * 11, 22, z * 11],
              [x * 5, 25, z * 5],
            ],
            1.4,
            0.7,
            M.briar[i % 3],
            { thorns: 7, leaves: 2, id: i + 30, size: 1.25 },
          );
        }
        round(6, (x, z, a, i) => d.buds.push([x * 11.4, 15 + (i % 2) * 5, z * 11.4, a, 0.3, 1]), 0.3);
      }
    }
    if (B4) {
      // Old Hedge: four towers of clipped hedge, arches between them, a rose window over the gate
      b.box(26, 24, 26, M.leafD, 0, 4, 0, { b: 2 });
      b.sides((s, i) => {
        for (let j = 0; j < 72; j++) {
          const zz = -12 + 24 * H(j, i),
            yy = 6 + 21 * H(j, i + 4),
            q = 1.7 + H(j, 3);
          if (Math.abs(zz) < 5 && yy < 20) continue;
          s.add(new W.T.OctahedronGeometry(1, 0), pick(M.leafy, j, i), 13.4, yy, zz, {
            rx: H(j, 6) * 3,
            rz: H(j, 7),
            s: [0.7 * q, q, q * 0.8],
          });
        }
        s.box(1, 13, 8, M.dark, 12.9, 5, 0, { b: 0.2 });
        s.tube(
          [
            [14, 4, 5.4],
            [14.4, 13, 5.2],
            [14.4, 20, 0],
            [14.4, 13, -5.2],
            [14, 4, -5.4],
          ],
          1.2,
          M.briar[1],
          20,
          7,
        );
        for (const e of [-3, -1, 1, 3])
          s.beam([13.8, 4.6, e * 1.1], [13.8, 17 - Math.abs(e) * 1.4, e * 1.1], 0.7, M.thorn, 0.7, 0);
        s.ball(1.2, M.venom, 14.6, 21, 0);
        s.turn(
          [
            [5.2, 2],
            [5, 27],
            [5.8, 29],
            [5.8, 31],
            [0, 31],
          ],
          8,
          M.leafD,
          13,
          0,
          13,
        );
        for (let j = 0; j < 46; j++) {
          const a = j * 2.4,
            u = j / 46,
            q = 1.6 + H(j, 9);
          s.add(
            new W.T.OctahedronGeometry(1, 0),
            pick(M.leafy, j, i + 7),
            13 + cos(a) * 5.6,
            4 + 27 * u,
            13 + sin(a) * 5.6,
            { ry: -a, rx: H(j, 6), s: [0.6 * q, q, q * 0.8] },
          );
        }
        s.turn(
          [
            [6, 0],
            [3.4, 6],
            [1.2, 14],
            [0, 18],
          ],
          8,
          M.leafy[2],
          13,
          30,
          13,
        );
        s.turn(
          [
            [6.6, 0],
            [6.6, 1.4],
            [5.6, 2],
          ],
          8,
          M.briar[1],
          13,
          29,
          13,
        );
        s.ball(1.4, M.gold, 13, 48.4, 13);
      });
      for (const [x, z] of [
        [13, 13],
        [-13, 13],
        [13, -13],
      ])
        drift(w, x, 36, z, 7, 7, 6);
      round(8, (x, z, a, i) => {
        briar(
          b,
          [
            [x * 9, 26, z * 9],
            [x * 9.6, 34, z * 9.6],
            [x * 5, 42, z * 5],
            [x * 1, y + 1, z * 1],
          ],
          1.5,
          1,
          M.briar[i % 3],
          { thorns: 7, leaves: 4, id: i + 40 },
        );
      });
      round(4, (x, z, a, i) => {
        d.buds.push([x * 15.4, 24, z * 15.4, a, 0.5, 1]);
      });
    }
    if (Cc) {
      // seedlings in the bed, pods on the stems
      d.sprouts = [];
      const m = C4 ? 9 : C3 ? 8 : 5;
      for (let i = 0; i < m; i++) {
        const a = (i / m) * TAU + 0.5,
          r = 13.6 + 2.4 * (i % 2);
        d.sprouts.push([cos(a) * r, 4.4, sin(a) * r, 0.75 + 0.45 * H(i, 2) + (C3 ? 0.2 : 0)]);
      }
      if (!C4) {
        for (let i = 0; i < 5; i++) {
          const a = i * 1.3 + 0.4,
            r = 6.4 - i * 0.5,
            h = 11 + (i * (y - 13)) / 5;
          b.ball(1, M.leafy[i % 4], cos(a) * r, h, sin(a) * r, { s: [2.2, 2.8, 2.2] });
          b.ball(1.1, M.venom, cos(a) * (r + 1.6), h - 0.2, sin(a) * (r + 1.6));
        }
      }
      if (C3 && !C4) {
        b.turn(
          [
            [10, 5],
            [8, 9],
            [6.6, 16],
            [7.4, 21],
            [6.6, 21.6],
            [0, 20],
          ],
          9,
          M.bark[0],
          0,
          0,
          0,
        );
        round(9, (x, z, a, i) => b.beam([x * 9.4, 5, z * 9.4], [x * 7, 20, z * 7], 1.6, M.bark[i % 3]));
        round(3, (x, z, a, i) => bush(b, x * 11, 19 + i * 4, z * 11, 6, 4.4, 6, 30, i + 3));
        round(
          3,
          (x, z, a, i) => {
            b.turn(
              [
                [0, 0],
                [4.6, 0.4],
                [4, 1.6],
                [0, 3.4],
              ],
              12,
              i % 2 ? M.red[2] : M.ochre[2],
              x * 9,
              10 + i * 2,
              z * 9,
              { smooth: true },
            );
          },
          0.5,
        );
      }
    }
    if (C4) {
      // Old Grove: the oldest tree on the island has opened its eyes
      b.turn(
        [
          [16, 2],
          [11.4, 7],
          [8.6, 15],
          [8, 28],
          [9.4, 37],
          [8, 42],
          [0, 43],
        ],
        10,
        M.bark[0],
        0,
        0,
        0,
        { smooth: true },
      );
      round(14, (x, z, a, i) => {
        b.beam([x * 12.4, 5, z * 12.4], [x * 8.4, 17, z * 8.4], 2.4, M.bark[i % 3]);
        b.beam([x * 8.4, 16, z * 8.4], [x * 9.2, 38, z * 9.2], 2, M.bark[(i + 1) % 3]);
      });
      const f = kit();
      f.beam([9.8, 33, -1], [8.6, 36, -7.4], 3, M.bark[2]);
      f.beam([9.8, 33, 1], [8.6, 36, 7.4], 3, M.bark[2]);
      for (const e of [-1, 1]) {
        f.ball(2.1, M.dark, 9, 30.4, e * 3.8, { s: [0.6, 1, 1.2] });
        f.ball(1.35, M.venom, 10, 30.4, e * 3.7);
      }
      f.spike([9, 31, 0], [14, 25.6, 0], 2.2, M.bark[1], 6, 0.8);
      f.box(2, 3, 9.4, M.dark, 9, 18.6, 0, { b: 0.9 });
      f.box(1, 1.6, 7, M.venom, 9.4, 19, 0, { b: 0.4 });
      for (let i = 0; i < 9; i++)
        taper(
          f,
          [
            [9.6, 23.6, (i - 4) * 1.5],
            [12, 17, (i - 4) * 1.6],
            [11.6, 9 + Math.abs(i - 4) * 1.7, (i - 4) * 1.2],
          ],
          1.3,
          0.3,
          M.leafy[i % 4],
          10,
          5,
        );
      f.g.rotation.y = -Math.PI / 4;
      b.g.add(f.g);
      for (const e of [-1, 1]) {
        const at = (o, h, q = 0) => [o * e * D + q * D, h, -o * e * D + q * D];
        taper(b, [at(7, 33), at(15, 36, 2), at(21, 31, 6), at(23, 23, 11)], 3.4, 1.9, M.bark[1], 18, 8);
        for (const q of [-1, 0, 1])
          taper(b, [at(23, 23, 11), at(24 + q * 2, 18, 13 + q), at(23 + q * 2, 14, 13 + q)], 1.3, 0.4, M.bark[2], 8, 5);
        taper(b, [at(5, 40), at(11, 50, -3), at(18, 55, -4)], 3, 1.2, M.bark[0], 14, 8);
        bush(b, ...at(16, 57, -4), 11, 8, 11, 70, 5 + e);
        b.beam(at(13, 48, -1), at(13, 43, -1), 0.4, M.rope, 0.4, 0);
        lantern(b, ...at(13, 36.6, -1), 1, M.venom);
        drift(w, ...at(16, 64, -4), 15, 15, 3);
      }
      taper(
        b,
        [
          [0, 40, 0],
          [-2, 52, -2],
          [-3, 60, -3],
        ],
        5,
        2,
        M.bark[1],
        14,
        9,
      );
      bush(b, -4, 66, -4, 14, 9.6, 14, 110, 9);
      bush(b, 6, 57, 6, 8.6, 5.6, 8.6, 46, 12);
      drift(w, -4, 74.4, -4, 20, 20, 3.4);
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4,
          r = 14 + 6 * H(i, 2);
        b.add(petal(3, 1.4, 0.8, 0.8), M.petalP, cos(a) * r * 0.9 - 3, 60 + 9 * H(i, 4), sin(a) * r * 0.9 - 3, {
          ry: -a,
          rz: -0.6,
          s: 1.2,
        });
      }
    }
    Object.assign(d, {
      h: C4 ? 34 : A4 ? y + 10 : y + 7,
      y,
      rim: [B4 ? 17 : 15, B4 ? 26 : C4 ? 30 : Math.min(24, y - 4)],
      src: [y * 0.9, 5],
      top: C4 ? 46 : A4 ? 32 : A3 ? 20 : B4 ? 24 : 15,
      reach: C4 ? 12 : 8,
    });
    if (C4) d.reach = 0;
    if (A4 || B4 || C4) d.lamp = [A4 ? 0xc06aff : 0x9cff5a, 0.045];
    return d;
  }
  function poseThorn(m) {
    const A = m.has('A2'),
      A3 = m.has('A3'),
      A4 = m.has('A4'),
      B4 = m.has('B4'),
      C4 = m.has('C4'),
      lash = after(150),
      rear = S.ant * (1 - S.idle),
      hue = A ? 0 : 1,
      sway = sin(S.time * 1.1 + S.seed);
    // side blossoms nod and breathe
    m.buds.forEach(([x, y, z, a, s, kind], i) => {
      stand(x, y + 0.6 * sin(S.time * 1.3 + i), z, a, 1, -0.7 + 0.1 * sin(S.time * 0.9 + i * 2));
      const op = (kind ? 0.72 : 0.35 + 0.35 * (0.5 + 0.5 * sin(S.time * 0.7 + i * 1.9))) + 0.25 * lash;
      flower(P.petal[kind ? 1 : 0], 6, s, op, 0, 0.1 + 0.3 * S.flash);
      solid(P.sepal, 0, -1, 0, 0.4, -0.8, s * 0.8);
      if (!kind) {
        halo(0, 3 * s, 0, 6 * s, C.venom, 0.4);
        spark(0, 3.4 * s, 0, 1.1 * s * 1.6, ...VENOM, S.time);
        const u = (S.time * 0.45 + i * 0.37) % 1;
        stand(x, y, z);
        spark(cos(a) * 3, -3 - u * (y - 6), sin(a) * 3, 0.7 * (1 - u * 0.4), ...VENOM, 0, 1.2);
      }
    });
    stand(0, 0, 0);
    const y = m.y;
    if (m.fists)
      m.fists.forEach(([x, z, a], i) => {
        // the fists rear up while the thorn draws breath and slam with the shot
        const hit = S.since < 90 ? S.since / 90 : 1 - ss(260, 900, S.since),
          up = Math.max(0.12 * (1 + sin(S.time * 1.2 + i * 2)), 0.8 * rear),
          q = 0.5 * up - 0.55 * hit * (S.since < 900 ? 1 : 0);
        stand(x, 2, z, a, 0.72 * m.fist, q);
        solid(m.xa, 0, 0, 0, 0, 0, 1, 0.2 * S.flash, 1 + 0.12 * up);
        if (S.since < 500) {
          const u = S.since / 500;
          stand(0, 0, 0);
          put(P.smoke, x * 1.7, 2 + 6 * u, z * 1.7, 0, 0, 5 + 7 * u, 0.45 * (1 - u), 1);
        }
      });
    stand(0, 0, 0);
    if (m.sprouts)
      m.sprouts.forEach(([x, py, z, s], i) => {
        const g = 0.8 + 0.2 * sin(S.time * 0.8 + i * 1.7) + 0.35 * after(500) * (i % 2);
        solid(P.sprout, x, py, z, i * 2 + 0.3 * sin(S.time + i), 0.14 * sin(S.time * 1.7 + i), s * g, 0.4 * S.flash);
        halo(x, py + 7 * s * g, z, 5, C.venom, 0.25);
      });
    if (C4) {
      halo(9 * D * 1.2, 30, 9 * D * 1.2, 16 + 8 * S.flash, C.venom, 0.14 + 0.3 * S.ant + 0.6 * S.flash);
      motes(22, 25, 6, 72, VENOM, 0.8, 0.12);
      for (let i = 0; i < 10; i++) {
        const u = (S.time * 0.1 + i / 10) % 1,
          a = i * 2.4 + u * 3;
        solid(P.petal[1], cos(a) * (14 + 8 * u), 58 - 54 * u, sin(a) * (14 + 8 * u), S.time + i, S.time * 0.8 + i, 0.2);
      }
      for (let i = 0; i < 3; i++) {
        const a = S.time * 0.5 + i * 2.1;
        spark(cos(a) * 24, 44 + 7 * sin(S.time * 0.8 + i * 2), sin(a) * 24, 1, ...GOLD, S.time);
      }
      if (S.el) tipOf(10, 38, 10, 3);
      return;
    }
    // the head: a stem that coils back while it reloads and whips forward
    const reach = 5 * lash - 4.6 * rear + 0.8 * sway * S.idle,
      s = A4 ? 2.6 : A3 ? 1.4 : A ? 1.15 : B4 ? 1.25 : m.has('A3') ? 1.3 : m.L ? 0.95 : 0.78,
      open = A
        ? 0.45 + 0.28 * (0.5 + 0.5 * sin(S.time * 0.8)) + 0.4 * lash - 0.25 * rear
        : 0.2 + 0.1 * sin(S.time * 0.9) + 0.75 * lash;
    aimAt(y, S.yaw);
    const hx = 3 + reach,
      hy = 6 + 1.6 * rear - 2 * lash + 0.5 * sway;
    if (!A4) {
      link(P.stem, 0, -1.5, 0, hx * 0.3, hy * 0.6, 0.6 * sway, 1.5 * s, 1, S.off ? -S.off : 0, S.fuse);
      link(P.stem, hx * 0.3, hy * 0.6, 0.6 * sway, hx, hy, 0, 1.25 * s, 1, S.off ? -S.off : 0, S.fuse);
    }
    const tilt = A4 ? -0.38 - 0.25 * lash + 0.2 * rear : -1.0 - 0.45 * lash + 0.5 * rear;
    stand(A4 ? 0 : cos(S.yaw) * hx, y + (A4 ? 0 : hy), A4 ? 0 : sin(S.yaw) * hx, S.yaw, 1, tilt);
    const inside = A ? P.petal[0] : P.petal[1];
    const lit = A4 ? 0.15 : 0.6; // the great flower is large enough without shining
    flower(inside, A4 ? 9 : 7, s, open, 0, 0.12 + lit * S.flash);
    flower(
      A4 ? P.petal[1] : inside,
      A4 ? 9 : 5,
      s * (A4 ? 0.78 : 0.7),
      open * 0.62,
      0.5,
      (A4 ? 0.06 : 0.2) + lit * S.flash,
    );
    flower(P.sepal, 5, s * 0.8, Math.min(1.1, open + 0.35), 0.3);
    if (A4) flower(P.petal[2], 7, s * 0.5, open * 0.35, 0.2, 0.05);
    halo(
      0,
      5 * s,
      0,
      9 * s,
      hue ? C.venom : C.nightshade,
      A4 ? 0.12 + 0.15 * S.ant + 0.2 * S.flash : 0.3 + 0.4 * S.ant + 0.6 * S.flash,
    );
    for (let i = 0; i < (A4 ? 7 : 3); i++) {
      const a = i * 2.4;
      spark(cos(a) * s * 1.3, (4.6 + 0.8 * sin(S.time * 2 + i)) * s, sin(a) * s * 1.3, 0.62 * s, ...VENOM, S.time + i);
    }
    if (S.el) tipOf(0, 9 * s, 0, 1.8 * s);
    stand(0, 0, 0);
    if (A) {
      motes(A4 ? 30 : 10, A4 ? 24 : 15, y - 6, y + (A4 ? 34 : 20), [0.95, 0.35, 1.7], 0.7, 0.16);
      if (A4)
        for (let i = 0; i < 6; i++) {
          const u = (S.time * 0.13 + i / 6) % 1,
            a = i * 2.4 + u;
          put(
            P.smoke,
            cos(a) * (8 + 18 * u),
            y + 12 - 30 * u * u,
            sin(a) * (8 + 18 * u),
            0,
            0,
            8 + 10 * u,
            0.42 * sin(u * Math.PI),
            0.3,
            3,
          );
        }
    } else motes(6, 14, 8, y + 12, VENOM, 0.5, 0.14);
    if (B4) {
      ringlight(0, y + 6, 0, 30, C.venom, 0.14 + 0.2 * S.flash);
      motes(14, 20, 6, 60, [1.8, 0.7, 1.1], 0.7, 0.12);
    }
  }

  // ---------- the Beacon ----------
  // A lantern on a white tower. A: a quicker flame, then a great bell. B: a market of lamps, then a golden pagoda.
  // C: a lighthouse whose light turns, then a caged sun that throws a lance.
  function beacon(has) {
    const b = kit(),
      w = kit(),
      t = kit(),
      A = has('A2'),
      B = has('B2'),
      Cc = has('C2'),
      A3 = has('A3'),
      B3 = has('B3'),
      C3 = has('C3'),
      A4 = has('A4'),
      B4 = has('B4'),
      C4 = has('C4'),
      R = has('R');
    const y = A4 ? 34 : A3 ? 38 : A ? 35 : B4 ? 50 : B3 ? 38 : B ? 34 : C4 ? 56 : C3 ? 52 : Cc ? 44 : R ? 32 : 24,
      trim = A || B || Cc ? M.gold : M.bronze,
      d = { body: b, snow: w, flags: [], hang: [], reach: 0, lamps: [] };
    const roof = B ? M.red : Cc ? M.night : A ? M.red : M.night,
      r0 = R ? 9 : 8,
      r1 = Cc ? 6 : 5.6;
    slab(b, 8, M.marbleD, M.marble[1]);
    b.turn(
      [
        [13, 4.4],
        [13, 6.6],
        [11.6, 7.8],
        [0, 7.8],
      ],
      8,
      M.marble[0],
    );
    if (R) {
      b.ring(13.8, 4.4, 3, 16, 2.4, M.marble, 0.5, 0.9);
      round(
        4,
        (x, z) => {
          b.turn(
            [
              [2.2, 0],
              [1.7, 5],
              [2.4, 6],
              [0, 8],
            ],
            8,
            M.marble[2],
            x * 14,
            4.4,
            z * 14,
          );
          lantern(b, x * 14, 11.4, z * 14, 0.72);
          d.lamps.push([x * 14, 14, z * 14]);
        },
        0.5,
      );
    }
    // the shaft, course by course; the lighthouse wears blue bands
    const step = 5,
      courses = Math.max(2, Math.floor((y - 10) / step));
    b.turn(
      [
        [r0 - 1.4, 7],
        [r1 - 1.2, y - 2],
      ],
      8,
      M.marbleD,
    );
    for (let i = 0; i < courses; i++) {
      const u = i / courses;
      b.ring(
        lerp(r0, r1, u),
        7.8 + (i * (y - 9.6)) / courses,
        (y - 9.6) / courses - 0.3,
        8,
        2.6,
        Cc && i % 2 ? M.night : M.marble,
        i % 2 ? 0 : 0.5,
        0.95,
      );
    }
    b.sides((s, i) => {
      const u = 0.5,
        x = lerp(r0, r1, u) + 0.3;
      if (i < 2 || R) {
        s.box(1.4, 5.6, 3.2, M.lamp, x - 0.4, lerp(8, y, u) - 2, 0, { b: 0 });
        for (const e of [-1, 1]) s.box(1.8, 6.2, 0.9, trim, x, lerp(8, y, u) - 2.3, e * 2);
        s.box(2, 1.2, 5.2, trim, x, lerp(8, y, u) + 3.8, 0, { b: 0.3 });
      }
      if (i === 0) {
        s.box(1.6, 7.6, 5, M.wood[1], r0 + 0.2, 7.4, 0, { b: 0.4 });
        s.box(2.4, 1.4, 6.6, trim, r0 + 0.3, 14.8, 0);
        s.ball(0.5, M.gold, r0 + 1.3, 11, 1.4);
      }
      drift(
        w,
        ...[
          [12, 0],
          [0, 12],
          [-12, 0],
          [0, -12],
        ][i].flatMap((v, k) => (k ? [7.8, v] : [v])),
        6,
        6,
        1.4,
      );
    });
    // gallery with a railing
    const g = B4 ? 9 : 11.4;
    if (!A4 && !B4) {
      b.turn(
        [
          [r1 - 0.4, y - 5],
          [g - 1.4, y - 1.4],
          [g, y - 0.4],
          [g, y + 1],
          [0, y + 1],
        ],
        8,
        M.marble[1],
      );
      b.turn(
        [
          [g - 0.4, y - 0.8],
          [g + 0.7, y - 0.4],
          [g + 0.7, y + 0.8],
          [g - 0.4, y + 1.2],
        ],
        8,
        trim,
      );
      round(16, (x, z, a, i) =>
        b.turn(
          [
            [0.55, 0],
            [0.4, 4],
            [i % 2 ? 0 : 0.8, 4.6],
          ],
          6,
          trim,
          x * (g - 0.8),
          y + 1,
          z * (g - 0.8),
        ),
      );
      b.torus(g - 0.9, 0.42, trim, 0, y + 4.8, 0, { seg: 26 });
      round(8, (x, z, a, i) => {
        if (i % 2) icicle(w, x * g, y - 0.6, z * g, 3 + 2 * H(i, 1));
        drift(w, x * (g - 0.6), y + 1, z * (g - 0.6), 3.6, 3.6, 1);
      });
    }
    let lampY = y + 7,
      top = 24;
    const house = (hh, r, rows, cap = true) => {
      // four posts, a glass core and a pointed roof
      round(6, (x, z) =>
        b.turn(
          [
            [0.9, 0],
            [0.7, hh],
            [1, hh + 0.6],
          ],
          6,
          trim,
          x * r,
          y + 1,
          z * r,
        ),
      );
      b.turn(
        [
          [3.4, 0],
          [4.4, 1],
          [4.4, 2],
          [2.6, 2.8],
          [0, 2.8],
        ],
        12,
        trim,
        0,
        y + 1,
        0,
        { smooth: true },
      );
      b.turn(
        [
          [r + 0.6, 0],
          [r + 1.4, 0.6],
          [r + 1.4, 1.8],
          [0, 2.4],
        ],
        8,
        trim,
        0,
        y + hh + 1,
        0,
      );
      if (!cap) return;
      for (let q = 0; q < rows; q++) {
        const rr = r + 2.6 - (q * (r + 1.6)) / rows,
          n = Math.max(6, 14 - q * 2);
        for (let i = 0; i < n; i++) {
          const a = ((i + q * 0.5) / n) * TAU;
          b.box(1, 4.2, ((TAU * rr) / n) * 0.95, pick(roof, i, q), cos(a) * rr, y + hh + 2 + q * 2.9, sin(a) * rr, {
            ry: -a,
            rz: 0.72,
            b: 0.25,
          });
        }
      }
      b.turn(
        [
          [r + 1, 0],
          [1.2, rows * 3 + 1],
        ],
        10,
        M.marbleD,
        0,
        y + hh + 2,
        0,
      );
      b.turn(
        [
          [1.9, 0],
          [0.8, 2.2],
          [1.5, 3.4],
          [0, 8],
        ],
        10,
        M.gold,
        0,
        y + hh + rows * 3 + 2,
        0,
        { smooth: true },
      );
      drift(w, 2, y + hh + rows * 2.6, 2, r * 1.5, r * 1.5, 2);
    };
    if (!A && !B && !Cc) house(R ? 12 : 10, R ? 7 : 6.2, R ? 4 : 3);
    if (A && !A4) {
      // Quick Flame: an open crown of gold that holds a tall fire
      b.turn(
        [
          [3, 0],
          [7, 2],
          [9.6, 5.6],
          [10, 7.4],
          [8.8, 7.8],
          [7.4, 6],
          [0, 5],
        ],
        14,
        M.bronze,
        0,
        y + 1,
        0,
        { smooth: true },
      );
      b.turn(
        [
          [9.6, 0],
          [10.8, 0.4],
          [10.8, 1.8],
          [9.6, 2.2],
        ],
        14,
        M.gold,
        0,
        y + 7,
        0,
      );
      round(8, (x, z, a, i) => {
        const h = i % 2 ? 7 : A3 ? 14 : 11;
        b.spike([x * 9.8, y + 8, z * 9.8], [x * 12.6, y + 8 + h, z * 12.6], 1.5, M.gold, 5);
      });
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4;
        b.rock(2.2, M.lamp, cos(a) * (2 + i * 0.7), y + 7, sin(a) * (2 + i * 0.7), { ry: a });
      }
      lampY = y + 15;
      top = 24;
      d.hang.push(['red', r1 + 5.6, y - 1, 0, Math.PI / 2, 0.9], ['red', 0, y - 1, r1 + 5.6, 0, 0.9]);
      if (A3) {
        round(
          4,
          (x, z, a, i) => {
            b.beam([x * 9, y - 2, z * 9], [x * 17, y + 6, z * 17], 1.6, trim);
            b.beam([x * 17, y + 5, z * 17], [x * 17, y + 1, z * 17], 0.4, M.rope, 0.4, 0);
            lantern(b, x * 17, y - 5.6, z * 17, 1);
            d.lamps.push([x * 17, y - 3, z * 17]);
            b.spike([x * 17, y + 6, z * 17], [x * 18, y + 13, z * 18], 1.3, M.gold, 5);
          },
          0.5,
        );
        const q = kit();
        q.torus(17, 0.9, M.gold, 0, 0, 0, { seg: 44 });
        round(12, (x, z, a, i) =>
          q.spike(
            [x * 17, 0, z * 17],
            [x * (i % 3 ? 20 : 23), 0, z * (i % 3 ? 20 : 23)],
            1.2,
            i % 3 ? M.gold : M.lamp,
            4,
          ),
        );
        d.xa = q;
      }
    }
    if (A4) {
      // Answering Bell: one great golden bell between four pillars
      const yy = y + 36;
      b.turn(
        [
          [r1, y - 3],
          [13, y],
          [14, y + 1],
          [14, y + 3],
          [0, y + 3],
        ],
        8,
        M.marble[1],
      );
      b.turn(
        [
          [13.4, 0],
          [14.8, 0.4],
          [14.8, 1.8],
          [13.4, 2.2],
        ],
        8,
        M.gold,
        0,
        y + 0.8,
        0,
      );
      b.sides((s) => {
        s.turn(
          [
            [2.6, 0],
            [2, 2],
            [1.8, 28],
            [2.8, 30],
            [2.8, 32],
            [0, 32],
          ],
          10,
          M.marble[2],
          11.4,
          y + 3,
          11.4,
          { smooth: true },
        );
        for (const q of [2, 15, 27]) s.torus(2.2, 0.5, M.gold, 11.4, y + 3 + q, 11.4, { seg: 6 });
        s.tube(
          [
            [11.4, y + 30, 10],
            [12, y + 34.6, 5],
            [12, y + 36, 0],
            [12, y + 34.6, -5],
            [11.4, y + 30, -10],
          ],
          1.3,
          M.gold,
          18,
          7,
        );
        s.box(3, 2.4, 26, M.marble[1], 12.4, yy, 0);
        s.spike([12.4, yy + 2, 12.4], [14.6, yy + 13, 14.6], 1.9, M.gold, 6);
      });
      for (let q = 0; q < 5; q++) {
        const rr = 14 - q * 2.8;
        b.sides((s, i) => {
          for (let j = 0; j < 7 - q; j++)
            s.box(
              1.1,
              5,
              ((rr * 2) / (7 - q)) * 0.94,
              pick(M.red, j + q * 7, i),
              rr,
              yy + 1.6 + q * 3,
              ((j - (6 - q) / 2) * rr * 2) / (7 - q),
              { rz: 0.74, b: 0.3 },
            );
        });
      }
      b.turn(
        [
          [12, 0],
          [1.4, 15],
        ],
        4,
        M.marbleD,
        0,
        yy + 2,
        0,
      );
      b.turn(
        [
          [2.2, 0],
          [1, 3],
          [1.8, 4.6],
          [0, 12],
        ],
        10,
        M.gold,
        0,
        yy + 16,
        0,
        { smooth: true },
      );
      drift(w, 4, yy + 10, 4, 12, 12, 2.4);
      t.turn(
        [
          [0, 1],
          [2, 0.6],
          [4.4, -1],
          [5.8, -5],
          [6.6, -11],
          [8.6, -15.6],
          [9.4, -17.4],
          [8.6, -18],
          [7, -16.6],
        ],
        30,
        M.gold,
        0,
        0,
        0,
        { smooth: true },
      );
      for (const q of [-3.4, -11.4, -14.4])
        t.torus(q > -5 ? 5.4 : q > -12 ? 6.8 : 8, 0.5, M.bronze, 0, q, 0, { seg: 26 });
      round(8, (x, z, a) => t.ball(0.9, M.lamp, x * 6.4, -8, z * 6.4));
      t.turn(
        [
          [1.2, 0],
          [1.2, 3],
        ],
        8,
        M.gold,
        0,
        0.6,
        0,
      );
      t.beam([0, -8, 0], [0, -19, 0], 0.9, M.ironD);
      t.ball(2.2, M.ironD, 0, -20, 0);
      d.xb = t;
      d.bellY = y + 34;
      lampY = y + 14;
      top = 44;
      d.lamp = [0xffd080, 0.055];
      d.hang.push(['red', 15.4, y, 0, Math.PI / 2, 1.3], ['red', 0, y, 15.4, 0, 1.3]);
    }
    if (B) {
      // Toll Lamp: awnings and chests at the foot. Night Market: strings of lanterns. Golden Hour: a pagoda
      const aw = (yy, r, n, mm) => {
        for (let i = 0; i < n; i++) {
          const a = ((i + 0.5) / n) * TAU,
            m = mm[i % 2];
          b.box(8, 0.6, ((TAU * r) / n) * 0.99, m, cos(a) * (r - 3), yy, sin(a) * (r - 3), {
            ry: -a,
            rz: -0.42,
            b: 0.1,
          });
          b.box(0.5, 2, ((TAU * (r + 1)) / n) * 0.9, m, cos(a) * (r + 0.8), yy - 3.5, sin(a) * (r + 0.8), {
            ry: -a,
            b: 0.1,
          });
        }
        b.torus(r + 0.8, 0.35, M.gold, 0, yy - 1.4, 0, { seg: 40 });
      };
      if (!B4) {
        aw(19, 15, 16, [M.cRed, M.cream]);
        round(4, (x, z) => b.beam([x * 15.4, 4, z * 15.4], [x * 15.4, 17.4, z * 15.4], 0.9, M.beam, 0.9, 0));
        for (const [x, z, a] of [
          [14, 3, 0],
          [3, 14, 1.57],
        ]) {
          b.box(5, 3, 7.4, M.wood[2], x, 4.6, z, { ry: -a });
          b.box(4, 1.2, 6.2, M.gold, x, 7.4, z, { ry: -a, b: 0.5 });
          for (let i = 0; i < 5; i++) b.rock(1, M.gold, x + (H(i, 1) - 0.5) * 3, 8.8, z + (H(i, 2) - 0.5) * 4);
        }
        house(12, 6.8, B3 ? 3 : 4);
        top = B3 ? 30 : 28;
      }
      if (B3 && !B4) {
        aw(y - 5, 12.6, 14, [M.cAmber, M.cream]);
        const q = kit();
        q.torus(17, 0.7, M.gold, 0, 0, 0, { seg: 40 });
        q.torus(17, 0.35, M.rope, 0, 1, 0, { seg: 40 });
        round(4, (x, z) => q.beam([x * 7, 3.4, z * 7], [x * 17, 0, z * 17], 0.9, M.gold));
        d.xa = q;
        d.ya = y + 14;
      }
      if (B4) {
        const tier = (yy, r, h) => {
          b.turn(
            [
              [r - 3.4, 0],
              [r - 3.8, h],
            ],
            8,
            M.marble[2],
            0,
            yy,
            0,
          );
          round(
            8,
            (x, z, a) => {
              b.box(0.8, h - 3, 3, M.lamp, x * (r - 3.5), yy + 1.4, z * (r - 3.5), { ry: -a, b: 0 });
            },
            0.5,
          );
          round(8, (x, z) =>
            b.turn(
              [
                [1, 0],
                [0.8, h],
              ],
              7,
              M.red[0],
              x * (r - 2.8),
              yy,
              z * (r - 2.8),
            ),
          );
          for (let q = 0; q < 3; q++) {
            const rr = r + 3.4 - q * 2.4,
              n = 18 - q * 2;
            for (let i = 0; i < n; i++) {
              const a = ((i + q * 0.5) / n) * TAU;
              b.box(
                0.9,
                4,
                ((TAU * rr) / n) * 0.96,
                pick(M.roofGold, i, q),
                cos(a) * rr,
                yy + h - 1 + q * 1.7,
                sin(a) * rr,
                { ry: -a, rz: 0.98, b: 0.25 },
              );
            }
          }
          round(8, (x, z, a, i) => {
            const e = r + 5;
            b.spike(
              [x * (e - 2), yy + h - 0.6, z * (e - 2)],
              [x * (e + 2.4), yy + h + 3.4, z * (e + 2.4)],
              1,
              M.gold,
              5,
            );
            if (i % 2) {
              b.beam([x * e, yy + h, z * e], [x * e, yy + h - 3, z * e], 0.35, M.rope, 0.35, 0);
              lantern(b, x * e, yy + h - 9, z * e, 0.8);
            }
          });
          round(4, (x, z, a, i) => {
            if (i < 2) drift(w, x * r, yy + h + 2.4, z * r, 9, 9, 1.8);
          });
        };
        tier(8, 14.6, 13);
        tier(24, 12.4, 12);
        tier(39, 10.4, 11);
        b.turn(
          [
            [5, 0],
            [3, 3],
            [2, 4.6],
            [3.4, 7],
            [2.4, 9],
            [1.4, 11],
            [0, 24],
          ],
          14,
          M.gold,
          0,
          54,
          0,
          { smooth: true },
        );
        lampY = 62;
        top = 30;
        d.lamp = [0xffc050, 0.06];
        d.lamps.length = 0;
      }
    }
    if (Cc) {
      // Lighthouse, Glare, Sunlance
      const big = C4 ? 0 : C3 ? 1.25 : 1;
      if (big) {
        house(13 * big, 7.6, C3 ? 4 : 3);
        for (const e of [-1, 1]) {
          t.torus(4.6 * big, 0.9, M.gold, e * 2.4, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 24 });
          t.torus(3 * big, 0.6, M.lens, e * 3, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 20 });
          t.ball(2.2 * big, M.white, e * 2.6, 0, 0, { s: [0.5, 1, 1] });
        }
        t.turn(
          [
            [1.6, -6],
            [2.4, -5],
            [1.4, -4],
          ],
          10,
          M.gold,
          0,
          0,
          0,
        );
        lampY = y + 9 * big;
        top = 30;
        d.xb = t;
        d.ways = 2;
      }
      if (C3 && !C4)
        round(
          4,
          (x, z, a) => {
            b.tube(
              [
                [x * 7, y - 12, z * 7],
                [x * 14, y - 7, z * 14],
                [x * 14.6, y + 2, z * 14.6],
              ],
              1.1,
              M.gold,
              14,
              7,
            );
            b.ball(2.2, M.lamp, x * 14.6, y + 4, z * 14.6);
            d.lamps.push([x * 14.6, y + 4, z * 14.6]);
          },
          0.5,
        );
      if (C4) {
        lampY = y + 21;
        top = 28;
        round(
          4,
          (x, z) => {
            b.tube(
              [
                [x * 8, y, z * 8],
                [x * 17, y + 4, z * 17],
                [x * 21, y + 15, z * 21],
                [x * 18, y + 27, z * 18],
              ],
              1.7,
              M.gold,
              18,
              8,
            );
            b.spike([x * 18.2, y + 26, z * 18.2], [x * 11, y + 38, z * 11], 1.8, M.gold, 6);
          },
          0.5,
        );
        b.turn(
          [
            [6, 0],
            [8, 2],
            [6, 5],
            [3, 6],
            [0, 6],
          ],
          12,
          M.gold,
          0,
          y + 0.6,
          0,
          { smooth: true },
        );
        t.torus(1, 0.055, M.gold, 0, 0, 0, { rx: 0, seg: 40 });
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU;
          t.box(0.1, 0.17, 0.14, i % 4 ? M.gold : M.lamp, cos(a) * 1.02, sin(a) * 1.02 - 0.08, 0, { rz: a, b: 0.02 });
        }
        d.xb = t;
        const l = kit();
        l.torus(6, 0.9, M.gold, 16, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 26 });
        l.torus(4.2, 0.9, M.gold, 22, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 22 });
        round(3, (x, z) => l.beam([11, x * 8, z * 8], [23, x * 4.2, z * 4.2], 1, M.gold));
        d.xa = l;
        d.lamp = [0xffe0a0, 0.075];
      }
    }
    Object.assign(d, { h: lampY, y, rim: [13, 12], src: [y - 2, 4], top });
    if (!d.lamp) d.lamp = [0xffd890, 0.026 + (R ? 0.006 : 0)];
    return d;
  }
  function poseBeacon(m) {
    const A = m.has('A2'),
      A3 = m.has('A3'),
      A4 = m.has('A4'),
      B = m.has('B2'),
      B3 = m.has('B3'),
      B4 = m.has('B4'),
      Cc = m.has('C2'),
      C4 = m.has('C4'),
      y = m.h,
      br = 1 + 0.07 * sin(S.time * 1.6 + S.seed) + 0.3 * S.flash,
      G = C.beacon;
    m.lamps.forEach(([x, ly, z], i) => halo(x, ly, z, 9, C.cannon, 0.26 + 0.07 * sin(S.time * 2.3 + i * 2)));
    if (A4) {
      // the bell swings a little by itself and rings out with every answer
      const ring = S.since < 2600 ? Math.exp(-S.since / 800) * sin(S.since / 150) : 0,
        sw = 0.07 * sin(S.time * 1.5) + 0.42 * ring;
      stand(0, m.bellY, 0, -Math.PI / 4, 1, sw);
      solid(m.xb, 0, 0, 0, 0, 0, 1.12, 0.25 * S.flash);
      stand(0, 0, 0);
      halo(0, m.bellY - 11, 0, 26, C.cannon, 0.1 + 0.3 * Math.abs(ring));
      for (let i = 0; i < 3; i++) {
        const u = (S.time * 0.28 + i / 3) % 1,
          q = S.since < 1800 ? 2 : 1;
        put(
          P.halfring,
          0,
          m.bellY - 14,
          0,
          0,
          0,
          12 + 26 * u,
          0.55 * (1 - u) * u * 2 * q,
          0.36 * (1 - u) * u * 2 * q,
          0.1 * (1 - u) * u * 2 * q,
        );
      }
      round(
        4,
        (x, z, a, i) => {
          flame(x * 14.6, 22, z * 14.6, 4, 8 * br, i, 1, 0.9, 0.9);
          halo(x * 14.6, 25, z * 14.6, 9, C.cannon, 0.2);
        },
        0.5,
      );
      motes(18, 18, 20, m.bellY + 26, GOLD, 0.8, 0.14);
      return;
    }
    if (A) {
      const q = S.time * 1.1,
        h = (A3 ? 27 : 22) * br;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + q;
        flame(cos(a) * 4.6, y - 9, sin(a) * 4.6, h * 0.36, h * 0.66, a, 1, 1, 1);
      }
      flame(0, y - 9, 0, h * 0.55, h, 0, 1, 1.05, 1.1);
      put(P.core, 0, y - 8.6, 0, 1, 0, h * 0.36, 1.15, 1.2, 1.5, h * 0.6);
      if (m.xa) solid(m.xa, 0, y + 6 + sin(S.time), 0, q * 0.4, 0.09 * sin(S.time * 0.8), 1, 0.2 + S.flash);
      motes(14, 9, y, y + 30, GOLD, 0.8, 0.5);
    } else if (B4) {
      // sky lanterns rise from the pagoda, coins turn round its spire
      for (let i = 0; i < 9; i++) {
        const u = (S.time * 0.07 + i / 9 + S.seed) % 1,
          a = i * 2.4 + u * 1.6,
          r = 12 + 14 * u,
          k = Math.min(1, u * 6, (1 - u) * 5);
        if (k > 0.02) {
          const px = cos(a) * r,
            py = 34 + 62 * u,
            pz = sin(a) * r;
          solid(P.sky, px, py, pz, a, 0, 0.9 * k);
          halo(px, py + 2.6, pz, 9 * k, C.cannon, 0.3);
        }
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + S.time * 0.8;
        solid(P.coin, cos(a) * 11, 66 + 1.6 * sin(S.time * 1.7 + i), sin(a) * 11, S.time * 2.4 + i, 0, 0.95, 0.2);
      }
      halo(0, 64, 0, 28, C.cannon, 0.2 + 0.06 * sin(S.time * 1.4));
      round(
        4,
        (x, z) => {
          for (const q of [15, 31, 45])
            halo(x * (q > 40 ? 15 : q > 20 ? 17 : 19), q - 1, z * (q > 40 ? 15 : q > 20 ? 17 : 19), 8, C.cannon, 0.22);
        },
        0.375,
      );
      motes(20, 20, 10, 80, GOLD, 0.8, 0.1);
      return;
    } else if (!C4) {
      put(P.core, 0, y - 4, 0, S.time * 0.3, 0, 8 * br, 1.1, 1.1, 1.35, 11 * br);
      flame(0, y - 4, 0, 7, 13 * br, 1, 1, 1, 1);
    }
    if (B) {
      for (let i = 0; i < (B3 ? 3 : 2); i++) {
        const a = S.time * 1.1 + (i * TAU) / 3;
        solid(P.coin, cos(a) * 12.4, y + 15 + 1.4 * sin(S.time * 2 + i), sin(a) * 12.4, S.time * 2.6 + i, 0, 0.8, 0.15);
      }
      if (m.xa) {
        const w = S.time * 0.3;
        solid(m.xa, 0, m.ya, 0, -w);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU + w,
            x = cos(a) * 17,
            z = sin(a) * 17,
            sw = 0.12 * sin(S.time * 1.6 + i);
          solid(P.lamp, x, m.ya - 1.4, z, -a, sw, 0.95);
          halo(x, m.ya - 5, z, 9, C.cannon, 0.32);
        }
      }
      motes(8, 12, 10, y + 20, GOLD, 0.65, 0.12);
    }
    if (Cc) {
      // the turning light; while it fires, the lens follows the foe
      const free = S.time * 0.55,
        a = S.idle > 0.5 ? free : S.yaw,
        hot = 0.5 * S.ant + S.flash;
      if (C4) {
        const q = 10.5 * br + 1.5 * S.ant;
        put(P.orb, 0, y, 0, S.time * 0.3, 0, q, 1.05 + 0.4 * hot, 4, 0);
        put(P.core, 0, y - q * 0.7, 0, 0, 0, q * 1.3, 1.2, 1.2, 1.6, q * 1.7);
        solid(m.xb, 0, y, 0, S.time * 0.5, 0.4, 17.5, 0.2 + hot, 17.5, 0, 17.5);
        solid(m.xb, 0, y, 0, -S.time * 0.7, 1.2, 15.4, 0.2, 15.4, 0.6, 15.4);
        solid(m.xb, 0, y, 0, S.time * 0.4, 0.2, 13.4, 0.2, 13.4, 1.5, 13.4);
        aimAt(y, a);
        solid(m.xa, -3 * S.kick, 0, 0, 0, 0, 1, 0.3 + hot);
        beam(12, 0, 0, 0, -0.16, 9, 64, G, 0.34 + 0.8 * hot);
        halo(22, 0, 0, 16, G, 0.35 + 0.6 * hot);
        stand(0, 0, 0);
        halo(0, y, 0, 52, C.cannon, 0.2 + 0.2 * hot);
        shaft(0, y + 12, 0, 6, 46, G, 0.12 + 0.25 * hot);
        motes(22, 22, y - 26, y + 30, GOLD, 0.9, 0.16);
        return;
      }
      stand(0, y, 0, a);
      solid(m.xb, 0, 0, 0, 0, 0, 1, 0.3 + hot);
      for (const e of [0, 1])
        beam(0, 0, 0, e * Math.PI, -0.14, m.has('C3') ? 13 : 10, m.has('C3') ? 62 : 50, G, (e ? 0.2 : 0.3) + 0.5 * hot);
      for (const e of [-1, 1]) halo(e * 5, 0, 0, 14, G, 0.35 + 0.4 * hot);
      stand(0, 0, 0);
    }
    halo(0, y, 0, 21 * br, C.cannon, 0.2 + 0.05 * sin(S.time * 2.1));
    halo(0, y, 0, 9, G, 0.35);
    if (!A && !B && !Cc) motes(m.L ? 7 : 4, 9, y - 4, y + 18, GOLD, 0.6, 0.2);
  }

  return {
    parts,
    grow: (type, d, has) => {
      if (GROW[type]) GROW[type](d, has);
      return d;
    },
    make: { thorn, beacon },
    pose: {
      ...wrapPose,
      thorn(m) {
        poseThorn(m);
        return true;
      },
      beacon(m) {
        poseBeacon(m);
        return true;
      },
    },
    briar,
    petal,
    taper,
  };
};
