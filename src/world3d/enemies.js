// World 3D: enemies (see docs/WORLD3D.md). The seven oldest figures and the machinery for all of them; the others are in
// foe_figures.js and boss_figures.js, loaded before this file. Every figure is one instanced mesh plus one instanced ink hull. They move
// in the vertex shader: every vertex names its joint, a uniform table holds the joints (pivot, swing, parent, poses), and
// every instance carries its walk phase and pose weights, so the body, the hull and the shadow pass move alike. Ground
// decals, puffs, shield bubbles, ice and stun stars are one mesh each. What a tower, a tree or the keep covers shows through
// it as a tinted silhouette (see "seen through cover"). Figures face +x with the feet at the origin
// (+z is their right hand).
//
// Published per enemy for other modules (drawing only, the rules never read them):
//   e.w3ox, e.w3oy   where the figure stands relative to e.x, e.y, in tiles (its lane on the road, rounded corners)
//   e.w3h            height of its top above the ground in world units, with its size variation
//   e.w3lift         how high above the ground its feet are (flyers), 0 for the rest
'use strict';

(() => {
  let T, W, K;

  // ---------- shape helpers (build time) ----------
  // skin marks a special surface: CRACK veined with light, WATER rolling water, JELLY see-through slime, NIGHT cloth full of stars.
  const CRACK = 0,
    WATER = 0.25,
    JELLY = 0.5,
    NIGHT = 0.75;
  const M = (c, rough = 0.62, metal = 0, glow = 0, skin = 1) => W.mat(c, rough, metal, glow, skin);
  const steel = (c, rough = 0.34) => M(c, rough, 0.55);
  // Every figure is built twice from the same description: near, for a close camera and the portraits, and far, for the whole
  // map, where a corner more would be smaller than a pixel. coarse is on while the far one is built; it stands in for T with
  // round shapes of fewer sides, so the descriptions (also those in foe_figures.js and boss_figures.js) need not know.
  let coarse = false,
    fewT = null;
  const few = (n, least) => (coarse && n > least ? Math.max(least, Math.round(n * 0.56)) : n);
  function fewer(T0) {
    const cut = (name, at) =>
      class extends T0[name] {
        constructor(...a) {
          for (const [i, least] of at)
            if (a[i] !== undefined) a[i] = Math.max(Math.min(a[i], least), Math.round(a[i] * 0.56));
          super(...a);
        }
      };
    return {
      ...T0,
      SphereGeometry: cut('SphereGeometry', [
        [1, 7],
        [2, 5],
      ]),
      TorusGeometry: cut('TorusGeometry', [
        [2, 5],
        [3, 14],
      ]),
      LatheGeometry: cut('LatheGeometry', [[1, 8]]),
      CylinderGeometry: cut('CylinderGeometry', [[3, 8]]),
      ConeGeometry: cut('ConeGeometry', [
        [2, 6],
        [3, 1],
      ]),
    };
  }
  function add(p, geo, m, x = 0, y = 0, z = 0, o = {}) {
    const q = new T.Mesh(geo, m);
    q.position.set(x, y, z);
    if (o.rot) q.rotation.set(...o.rot);
    if (o.s) q.scale.set(...o.s);
    q.userData.ink = o.ink === undefined ? 1 : o.ink; // ink line width factor, 0 for none
    p.add(q);
    return q;
  }
  // Every shape takes as many corners as its size can show: 80 of these bodies stand on the road at once.
  const ball = (p, r, m, x, y, z, o = {}) =>
    add(
      p,
      new T.SphereGeometry(
        r,
        o.seg || (r > 7 ? 32 : r > 4 ? 26 : r > 1.5 ? 18 : 10),
        o.seg2 || (r > 7 ? 22 : r > 4 ? 18 : r > 1.5 ? 12 : 7),
      ),
      m,
      x,
      y,
      z,
      o,
    );
  // Box with bevelled, smoothly shaded edges. bow bends it backwards along z, like a tower shield.
  function rbox(p, w, h, d, r, m, x, y, z, o = {}) {
    const B = (Math.max(w, h, d) > 9 ? 3 : 2) - (coarse ? 1 : 0),
      s = 2 * B + (o.bow ? 8 : 1),
      g = new T.BoxGeometry(w, h, d, s, s, s),
      a = g.attributes.position,
      n = g.attributes.normal,
      H = [w / 2, h / 2, d / 2];
    const rr = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01),
      c = [0, 0, 0],
      v = new T.Vector3();
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < 3; k++) {
        const u = Math.round(((a.getComponent(i, k) / H[k] + 1) / 2) * s),
          hi = H[k] - rr;
        c[k] = u <= B ? -hi : u >= s - B ? hi : -hi + (2 * hi * (u - B)) / (s - 2 * B);
        v.setComponent(
          k,
          u < B
            ? -Math.tan((((B - u) / B) * Math.PI) / 4)
            : u > s - B
              ? Math.tan((((u - s + B) / B) * Math.PI) / 4)
              : 0,
        );
      }
      v.normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      a.setXYZ(i, c[0] + v.x * rr, c[1] + v.y * rr, c[2] + v.z * rr);
      if (o.bow) {
        const zz = a.getZ(i);
        a.setX(i, a.getX(i) - o.bow * zz * zz);
      }
    }
    if (o.bow) g.computeVertexNormals();
    return add(p, g, m, x, y, z, o);
  }
  // Turned shape from [radius, y] pairs, bottom to top.
  function lathe(p, pts, m, x, y, z, o = {}) {
    let v = pts.map((q) => new T.Vector2(q[0], q[1]));
    if (!o.hard)
      v = new T.CatmullRomCurve3(
        v.map((q) => new T.Vector3(q.x, q.y, 0)),
        false,
        'centripetal',
      ).getPoints(pts.length * (coarse ? 2 : 3));
    const g = new T.LatheGeometry(
      v.map((q) => new T.Vector2(Math.max(q.x, 0.001), q.y)),
      o.seg || (Math.max(...pts.map((q) => q[0])) > 7 ? 32 : 22),
    );
    return add(p, g, m, x, y, z, o);
  }
  // Tapered limb from the origin down to -len.
  function limbGeo(r0, r1, len, seg = 18) {
    const pts = [];
    for (let i = 0; i <= 4; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 8;
      pts.push([r1 * Math.cos(a), -len + r1 * Math.sin(a)]);
    }
    for (let i = 0; i <= 4; i++) {
      const a = (i * Math.PI) / 8;
      pts.push([r0 * Math.cos(a), r0 * Math.sin(a)]);
    }
    return new T.LatheGeometry(
      pts.map((q) => new T.Vector2(Math.max(q[0], 0.001), q[1])),
      seg,
    );
  }
  const limb = (p, r0, r1, len, m, x = 0, y = 0, z = 0, o = {}) =>
    add(p, limbGeo(r0, r1, len, o.seg || (Math.max(r0, r1) > 2.5 ? 18 : 11)), m, x, y, z, o);
  // Tapered curved tube through points: horns, ears, tails, spider legs. radii are spread along the curve.
  function tube(p, pts, radii, m, o = {}) {
    const n = few((o.n || 10) * 2, 8),
      rad = few(o.rad || (Math.max(...radii) > 2 ? 13 : 9), 6),
      cv = new T.CatmullRomCurve3(pts.map((q) => new T.Vector3(...q))),
      g = new T.TubeGeometry(cv, n, 1, rad),
      a = g.attributes.position,
      c = new T.Vector3();
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * (radii.length - 1),
        k = Math.min(radii.length - 2, Math.floor(u)),
        r = radii[k] + (radii[k + 1] - radii[k]) * (u - k);
      cv.getPointAt(i / n, c);
      for (let j = 0; j <= rad; j++) {
        const q = i * (rad + 1) + j;
        a.setXYZ(q, c.x + (a.getX(q) - c.x) * r, c.y + (a.getY(q) - c.y) * r, c.z + (a.getZ(q) - c.z) * r);
      }
    }
    return add(p, g, m, 0, 0, 0, o);
  }
  const ringG = (p, r, t, m, x, y, z, o = {}) =>
    add(p, new T.TorusGeometry(r, t, t > 1.3 ? 10 : 7, r > 7 ? 40 : 26), m, x, y, z, o);
  const spike = (p, r, h, m, x, y, z, o = {}) => add(p, new T.ConeGeometry(r, h, r > 1.6 ? 14 : 8, 2), m, x, y, z, o);
  // A moving part: a group whose origin is the pivot. swing = [x, y, z] angles, off = phase offset, lift raises it on the
  // forward swing (legs), idle > 0 moves it with time at that rate instead of with the steps, soft makes far ends swing
  // more and later. o: { look: share of the look-around turn; roar, cheer, strike: [x, y, z] angles added in those poses
  // (bosses use cheer for the wind-up of a spell and strike for its release); by: [a, b, c, d] size of the part in a boss's
  // first, second and third phase and once it has fallen; champ: only champions wear it }.
  function joint(p, x, y, z, swing, off = 0, lift = 0, idle = 0, soft = 0, o = {}) {
    const g = new T.Group();
    g.position.set(x, y, z);
    g.userData.rig = {
      swing,
      off,
      lift,
      idle,
      soft,
      look: o.look || 0,
      roar: o.roar || [0, 0, 0],
      cheer: o.cheer || [0, 0, 0],
      strike: o.strike || [0, 0, 0],
      by: o.by || [1, 1, 1, 1],
      champ: o.champ ? 1 : 0,
    };
    p.add(g);
    if (o.size) g.scale.setScalar(o.size); // exaggerated heads and weapons read at the default zoom
    return g;
  }
  const PI = Math.PI,
    INK = 0x1a0f16;
  // Big cartoon eyes with pupils and an angry brow, on the front (+x) of a head.
  function eyes(p, x, y, z, r, white, pupil, brow, o = {}) {
    for (const s of [-1, 1]) {
      ball(p, r, M(white, 0.25, 0, o.glow === undefined ? 1.15 : o.glow), x, y, s * z, { s: [0.62, 1, 1], ink: 0.7 });
      if (pupil !== null)
        ball(p, r * 0.5, M(pupil, 0.2), x + r * 0.5, y - r * 0.08, s * z * 0.88, {
          s: [0.5, 1.15, 0.9],
          ink: 0,
          seg: 14,
          seg2: 10,
        });
      if (brow !== null)
        rbox(p, r * 0.9, r * 0.6, r * 2.3, r * 0.28, M(brow), x + r * 0.2, y + r * 0.85, s * z * 1.02, {
          rot: [s * -0.38, 0, 0],
          ink: 0.45,
        });
    }
  }

  // ---------- the seven figures ----------
  const FAR = {},
    BUILD = {
      // Red goblin: huge ears, spiked club held high, round shield.
      grunt(g) {
        const skin = M(0xe23a22),
          dark = M(0x9c1f16),
          vest = M(0x7a4526, 0.8),
          boot = M(0x5c3420, 0.8),
          gold = steel(0xf2b83a),
          ivory = M(0xfff2d2, 0.4),
          wood = M(0xa8652c, 0.8),
          iron = steel(0xc4ccd8);
        for (const s of [-1, 1]) {
          const leg = joint(g, 0, 9, s * 3.6, [0, 0, 0.75], s > 0 ? 0 : PI, 2.4);
          limb(leg, 2.9, 2.4, 6, M(0x7d5a34, 0.85));
          for (const z of [-1.6, 0, 1.6]) spike(leg, 0.8, 2.4, ivory, 5.6, -8, z, { rot: [0, 0, -PI / 2], ink: 0.4 });
          rbox(leg, 7.2, 3.8, 5, 1.5, boot, 1.3, -7.1, 0);
        }
        const b = joint(g, 0, 9, 0, [0, -0.16, 0]);
        lathe(
          b,
          [
            [0, -2.5],
            [4.6, -2],
            [6.6, 1],
            [6.7, 4],
            [5.4, 8],
            [3, 10.5],
            [0, 11],
          ],
          vest,
          0,
          0,
          0,
          { s: [0.95, 1, 1.05] },
        );
        ball(b, 4.6, skin, 2.7, 3.6, 0, { s: [0.95, 1.1, 0.95] });
        ringG(b, 6.4, 1.05, M(0x33190f, 0.7), 0, 0.6, 0, { rot: [PI / 2, 0, 0], s: [1, 1.05, 1] });
        rbox(b, 1.6, 3, 3.4, 0.6, gold, 6.6, 0.6, 0, { ink: 0.6 });
        const h = joint(g, 0, 18.4, 0, [0.05, 0, 0.05], 0.6, 0, 0, 0, { look: 1, cheer: [0, 0, 0.22], size: 1.18 });
        ball(h, 8.3, skin, 0.6, 5, 0, { s: [0.98, 0.88, 1.12] });
        ball(h, 5.4, skin, 3.6, 1.6, 0, { s: [0.9, 0.62, 1.2] });
        rbox(h, 1.4, 1.5, 7, 0.5, M(0x4a0d0c), 8, 1.1, 0, { ink: 0 });
        for (const s of [-1, 1]) {
          spike(h, 1.15, 3.6, ivory, 8.3, 2.5, s * 2.9, { ink: 0.6 });
          const ear = joint(h, 0, 5.6, s * 7.2, [0.16, 0, 0.1], 1.1 + s * 0.4, 0, 0, 0.1);
          ball(h, 0.6, dark, 11.2, 3.6, s * 0.9, { ink: 0 });
          tube(
            ear,
            [
              [0, 0, 0],
              [-1, 1.8, s * 4.5],
              [-2.6, 5, s * 9.6],
            ],
            [2.9, 2.6, 0.15],
            skin,
            { s: [0.62, 1, 1] },
          );
          tube(
            ear,
            [
              [0.9, 0.2, s * 0.8],
              [0.1, 1.9, s * 4.4],
              [-1.2, 4, s * 7.6],
            ],
            [1.6, 1.4, 0.1],
            dark,
            { s: [0.62, 1, 1], ink: 0 },
          );
        }
        ball(h, 2.4, M(0xf2583a), 9, 4, 0, { s: [1.05, 0.9, 1], ink: 0.7 });
        eyes(h, 7, 6.9, 3.5, 2.95, 0xffd93a, 0x1a0a08, 0x7a1510);
        for (const [x, y, a] of [
          [1, 12.4, -0.1],
          [-2, 12.6, 0.35],
          [-5, 11, 0.8],
        ])
          spike(h, 1.9, 6, M(0x2a1626), x, y + 1, 0, { rot: [0, 0, a] });
        ringG(joint(h, 0, 5.6, 7.2, [0.16, 0, 0.1], 1.5, 0, 0, 0.1), 1.5, 0.5, gold, -0.8, -0.6, 5.2, { ink: 0.5 });
        for (const [x, y, z] of [
          [4, 11, 3],
          [1, 11.6, -4],
          [7.4, 2.6, 5.6],
        ])
          ball(h, 0.8, dark, x, y, z, { ink: 0 });
        add(b, new T.TorusGeometry(7, 0.95, 10, 40), M(0x33190f, 0.7), 0, 4.6, 0, {
          rot: [0.75, 0, 0],
          s: [0.93, 1, 1],
          ink: 0.6,
        });
        const fl = joint(g, 5, 8.6, 0, [0, 0, 0.3], 1, 0, 0, 0.06);
        rbox(fl, 1.3, 6.4, 5.4, 0.6, M(0xc99a4a, 0.9), 0.6, -2.4, 0, { ink: 0.7 });
        rbox(b, 3.6, 3.6, 3, 0.9, M(0x9c6a3a, 0.8), 0, -0.4, 6.8, { ink: 0.6 });
        K.crown(h, 0, 11.6, 5.4);
        K.cloak(g, -5, 19, 15, 16);
        const c = joint(g, 0.5, 17, 7, [0, 0, 0.42], PI, 0, 0, 0, { cheer: [0, 0, 1.25] });
        limb(c, 2.3, 2, 6, skin, 0, 0, 0, { rot: [-0.5, 0, 0.9] });
        ball(c, 2.6, skin, 4.7, -3.2, 4);
        limb(c, 2.75, 2.65, 1.4, vest, 3.2, -2.3, 1.7, { rot: [-0.5, 0, 0.9], ink: 0.6 });
        const cl = new T.Group();
        cl.position.set(4.6, -3, 4.4);
        cl.rotation.set(0.5, 0, 0.62);
        cl.scale.setScalar(1.28);
        c.add(cl);
        lathe(
          cl,
          [
            [0, -3.4],
            [1.3, -3],
            [1.3, 3],
            [3.4, 11],
            [3.6, 14],
            [2.4, 16.4],
            [0, 17],
          ],
          wood,
          0,
          0,
          0,
        );
        ringG(cl, 2.55, 0.65, iron, 0, 8, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
        for (let i = 0; i < 5; i++) {
          const a = i * 2.5;
          spike(cl, 1, 2.8, iron, Math.cos(a) * 4, 11 + (i % 3) * 1.6, Math.sin(a) * 4, {
            rot: [(Math.sin(a) * PI) / 2, 0, (-Math.cos(a) * PI) / 2],
            ink: 0.5,
          });
        }
        const a = joint(g, 0.5, 17, -7, [0, 0, 0.32], 0, 0, 0, 0, { cheer: [0, 0, 1.1] });
        limb(a, 2.3, 2, 6, skin, 0, 0, 0, { rot: [0.5, 0, 0.8] });
        const sh = new T.Group();
        sh.position.set(6.4, -4.4, -4);
        sh.rotation.set(0, 0.45, 0);
        a.add(sh);
        add(sh, new T.CylinderGeometry(6.6, 6.6, 1.6, 40), M(0xc07a34, 0.75), 0, 0, 0, { rot: [0, 0, PI / 2] });
        rbox(sh, 1.8, 12.4, 1.5, 0.3, M(0x8a4f22, 0.8), 0.1, 0, 0, { ink: 0 });
        for (let i = 0; i < 8; i++)
          ball(sh, 0.75, gold, 0.9, Math.sin((i * PI) / 4 + 0.39) * 6.7, Math.cos((i * PI) / 4 + 0.39) * 6.7, {
            ink: 0,
          });
        for (const z of [-3.4, 3.4]) rbox(sh, 1.7, 11, 0.4, 0.15, dark, 0.1, 0, z, { ink: 0 });
        ringG(sh, 6.7, 1, iron, 0, 0, 0, { rot: [0, PI / 2, 0] });
        ball(sh, 2.5, gold, 0.9, 0, 0, { ink: 0.7 });
      },

      // Yellow raptor-hound: long low body, bounding gait, striped back and a whip of a tail.
      runner(g) {
        const skin = M(0xffc01e),
          belly = M(0xfff0b0),
          stripe = M(0x8a3d12),
          claw = M(0x3a1c10),
          fin = M(0xff6a1e);
        for (const x of [-7, 7])
          for (const s of [-1, 1]) {
            const back = x < 0,
              leg = joint(g, x, 10.5, s * 4, [0, 0, 0.95], (back ? 0.9 : 0) - (s > 0 ? 0 : 0.3), 2);
            ball(leg, back ? 4 : 3.2, skin, 0, 0, 0, { s: [1.05, 1.2, 0.75] });
            tube(
              leg,
              back
                ? [
                    [0, 0, 0],
                    [2.2, -3.4, 0],
                    [-1.6, -6, 0],
                    [0.2, -9, 0],
                  ]
                : [
                    [0, 0, 0],
                    [-1.2, -4, 0],
                    [0.4, -9, 0],
                  ],
              back ? [2.8, 2.2, 1.5, 1.4] : [2.3, 1.7, 1.4],
              skin,
            );
            rbox(leg, 4.6, 2.2, 3.6, 0.9, skin, 1.3, -9.3, 0);
            for (const z of [-1.2, 0, 1.2])
              spike(leg, 0.75, 2.6, claw, 4.4, -9.6, z, { rot: [0, 0, -PI / 2 - 0.2], ink: 0.4 });
          }
        const b = joint(g, 0, 11, 0, [0, 0, 0.09], 1.2);
        add(b, new T.SphereGeometry(6, 36, 24), skin, -0.5, 1.8, 0, { s: [1.95, 0.9, 0.86] });
        add(b, new T.SphereGeometry(5.4, 30, 20), belly, 0.8, 0.1, 0, { s: [1.8, 0.8, 0.78], ink: 0 });
        for (const [x, r] of [
          [-7.4, 4.4],
          [-3.6, 5.3],
          [0.4, 5.55],
          [4.4, 5.2],
        ])
          ringG(b, r, 0.95, stripe, x, 1.9, 0, { rot: [0, PI / 2, 0], s: [0.9, 0.95, 1], ink: 0 });
        for (const [x, y, k] of [
          [-8, 6, 0.8],
          [-4, 7.6, 1.1],
          [0, 8.2, 1.25],
          [4, 8, 1],
        ])
          spike(b, 1.8 * k, 5 * k, fin, x, y, 0, { rot: [0, 0, 0.5], s: [1, 1, 0.55], ink: 0.8 });
        const t = joint(g, -10, 13, 0, [0, 0.15, 0.08], 2.4, 0, 0, 0.055);
        for (const [x, y, r] of [
          [-3, 0.6, 3.1],
          [-6.5, 1.9, 2.4],
          [-9.6, 4.2, 1.7],
        ])
          ringG(t, r, 0.6, stripe, x, y, 0, { rot: [0, PI / 2, 0.45], ink: 0 });
        tube(
          t,
          [
            [2, 0, 0],
            [-5, 1, 0],
            [-10, 4.5, 0],
            [-14, 9.5, 0],
          ],
          [4, 2.6, 1.5, 0.2],
          skin,
          { n: 14 },
        );
        spike(t, 2.2, 6, fin, -13.6, 9.4, 0, { rot: [0, 0, 0.8], s: [1, 1, 0.45] });
        const h = joint(g, 9.5, 14.6, 0, [0, 0, 0.12], 2, 0, 0, 0, { look: 0.7, cheer: [0, 0, 0.35], size: 1.16 });
        K.crown(h, 3.4, 10.4, 4.4);
        const red = M(0xd8262e, 0.7);
        ringG(h, 4.1, 1.15, red, 2.4, 1.4, 0, { rot: [0, PI / 2, -0.7], ink: 0.8 });
        const tl = joint(h, -0.4, 4, 0, [0, 0.2, 0.16], 1, 0, 0, 0.12);
        for (const s of [-1, 1])
          tube(
            tl,
            [
              [0, 0, 0],
              [-4, 0.6, s * 1.8],
              [-8, -0.6, s * 3],
            ],
            [1.5, 1.7, 0.2],
            red,
            { s: [1, 0.7, 1], ink: 0.7 },
          );
        const tg = joint(h, 13, 1.6, 0, [0, 0.12, 0.14], 1, 0, 0, 0.1);
        rbox(tg, 4.6, 0.8, 2.6, 0.35, M(0xff6f8a, 0.4), 1.4, -0.4, 0.8, { rot: [0, 0, -0.35], ink: 0.5 });
        limb(h, 3.6, 4.2, 6, skin, 2.4, 2.6, 0, { rot: [0, 0, -0.9] });
        ball(h, 6.4, skin, 4.6, 5, 0, { s: [1.05, 0.9, 0.98] });
        rbox(h, 9, 4.2, 7, 1.7, skin, 10.4, 3.6, 0);
        rbox(h, 7.6, 1.9, 6, 0.8, belly, 10, 0.9, 0, { rot: [0, 0, -0.14] });
        for (const s of [-1, 1]) {
          ball(h, 0.8, claw, 14.7, 4.7, s * 1.9, { ink: 0, seg: 14, seg2: 10 });
          for (const x of [9.6, 12.6])
            spike(h, 0.75, 2, M(0xffffff, 0.4), x, 1.5, s * 3.2, { rot: [PI, 0, 0], ink: 0 });
          tube(
            joint(h, 2, 8, s * 3.4, [0.12, 0, 0.12], 1.4, 0, 0, 0.1),
            [
              [0, 0, 0],
              [-4, 3, s * 1.6],
              [-8.5, 4.4, s * 2.6],
            ],
            [2.4, 1.9, 0.1],
            fin,
            { s: [1, 1, 1] },
          );
          ball(h, 2.9, M(0xffffff, 0.2, 0, 0.8), 7.4, 7.2, s * 4.4, { s: [1, 1, 0.7], ink: 0.7 });
          ball(h, 1.5, M(0x1a0a08, 0.2), 8.6, 7.1, s * 5.9, { s: [1, 1.2, 0.6], ink: 0, seg: 14, seg2: 10 });
          rbox(h, 5.4, 1.5, 2.6, 0.6, stripe, 7.6, 9.2, s * 4.6, { rot: [s * 0.2, 0, -0.35], ink: 0.5 });
        }
      },

      // Purple brute: a gorilla wall of shoulders, iron plates and gauntlets that almost drag on the ground.
      tank(g) {
        const skin = M(0x9a3fe0),
          dark = M(0x5e2396),
          iron = steel(0x8d93a6),
          rim = steel(0xf0b440),
          ivory = M(0xfff2d2, 0.4),
          cloth = M(0x35204e, 0.85);
        for (const s of [-1, 1]) {
          const leg = joint(g, -2, 11, s * 6, [0, 0, 0.55], s > 0 ? 0 : PI, 2);
          limb(leg, 5, 4.2, 7, cloth);
          rbox(leg, 10, 4.6, 8, 1.9, iron, 1.4, -8.7, 0);
        }
        const b = joint(g, 0, 12, 0, [0.05, -0.1, 0], 0);
        ball(b, 10, cloth, -1.5, 1.5, 0, { s: [0.95, 0.75, 1.08] });
        ball(b, 13.4, skin, 0, 13.4, 0, { s: [0.92, 0.86, 1.22], seg: 44, seg2: 30 });
        ball(b, 9, M(0xb968f2), 5.4, 9.4, 0, { s: [0.72, 0.95, 1.05] });
        ringG(b, 10, 1.7, M(0x2a1638, 0.7), -1.2, 3, 0, { rot: [PI / 2, 0, 0], s: [0.96, 1.08, 1] });
        ball(b, 3.8, rim, 8.6, 3, 0, { s: [0.5, 1, 1] });
        // Back plates with spikes, the read from behind.
        for (const [y, z, r] of [
          [19.4, 0, 8.6],
          [11.4, 0, 8],
        ]) {
          ball(b, r, iron, -7.6, y, z, { s: [0.62, 0.7, 1.15] });
          ringG(b, r * 0.93, 0.8, rim, -8.4, y, z, { rot: [0, PI / 2, 0], s: [1.13, 0.68, 1], ink: 0.5 });
          spike(b, 2, 7, ivory, -14, y + 1.6, z, { rot: [0, 0, 1.15] });
        }
        for (const s of [-1, 1]) {
          const arm = joint(g, 0, 28.5, s * 15.5, [0, 0, 0.42], s > 0 ? PI : 0, 0, 0, 0, {
            cheer: [s * -0.35, 0, 2.75],
          });
          limb(arm, 6, 4.6, 10, skin, 0, 0, 0, { rot: [s * -0.16, 0, 0.14] });
          lathe(
            arm,
            [
              [0, -18.6],
              [4.6, -18.4],
              [6.2, -14],
              [5.6, -9],
              [0, -8.6],
            ],
            iron,
            1.4,
            0,
            s * 1.6,
          );
          ringG(arm, 5.6, 1.1, rim, 1.4, -9.4, s * 1.6, { rot: [PI / 2, 0, 0] });
          rbox(arm, 9.4, 7.4, 9, 2.6, dark, 2.4, -20.2, s * 1.6);
          for (const z of [-2.8, 0, 2.8])
            spike(arm, 1.1, 2.8, ivory, 7.6, -19, s * 1.6 + z, { rot: [0, 0, -PI / 2], ink: 0.5 });
          ball(arm, 7, iron, -0.6, 1.6, s * 1.4, { s: [1, 0.74, 1] });
          for (let q = 0; q < 7; q++) {
            const an = (q * PI * 2) / 7;
            ball(arm, 0.75, rim, -0.6 + Math.cos(an) * 6.1, 3.2, s * 1.4 + Math.sin(an) * 6.1, { ink: 0 });
          }
          ringG(arm, 6.6, 1.1, rim, -0.6, -0.2, s * 1.4, { rot: [PI / 2, 0, 0] });
          spike(arm, 2, 6.4, ivory, -0.6, 8.6, s * 3.8, { rot: [s * 0.45, 0, 0] });
        }
        const h = joint(g, 9.5, 29.4, 0, [0.06, 0.05, 0.05], 0.8, 0, 0, 0, {
          look: 0.8,
          cheer: [0, 0, 0.3],
          size: 1.2,
        });
        ball(h, 8.8, skin, 3, 4, 0, { s: [1, 1, 1.06] });
        rbox(h, 9.6, 5.6, 13, 2.3, skin, 6, -1.8, 0);
        rbox(h, 1.4, 1.5, 9, 0.5, M(0x2c0d44), 10.6, 0.2, 0, { ink: 0 });
        for (const s of [-1, 1]) spike(h, 1.8, 6, ivory, 10.4, 1.8, s * 4.6, { rot: [s * 0.15, 0, -0.08], ink: 0.8 });
        add(h, new T.SphereGeometry(9.3, 36, 14, 0, PI * 2, 0, PI * 0.42), iron, 2.2, 7.4, 0);
        ringG(h, 8.9, 1.1, rim, 2.2, 9.6, 0, { rot: [PI / 2, 0, 0], s: [1, 1.03, 1] });
        for (let q = 0; q < 8; q++) {
          const an = (q * PI) / 4 + 0.39;
          ball(h, 0.7, iron, 2.2 + Math.cos(an) * 10, 9.6, Math.sin(an) * 10, { ink: 0 });
        }
        spike(h, 2.6, 7.4, rim, 1.8, 19, 0);
        eyes(h, 10.4, 5.4, 3.7, 2.6, 0xfff36b, 0x1a0a20, 0x4a1a78, { glow: 1.4 });
        ball(h, 2, M(0xb968f2), 12, 2.8, 0, { s: [0.9, 0.8, 1.3], ink: 0.6 });
        for (const s of [-1, 1])
          tube(
            h,
            [
              [2, 5, s * 8.6],
              [0, 7, s * 11.4],
              [-2.4, 8, s * 14],
            ],
            [2.4, 1.9, 0.2],
            skin,
            { s: [0.7, 1, 1] },
          );
        K.crown(h, 2.2, 14.4, 6.8);
        K.cloak(g, -11, 33, 26, 27);
        // War belt cloth, crossed back straps and a chain.
        const lc = joint(g, 9, 13, 0, [0, 0, 0.2], 1, 0, 0, 0.04);
        rbox(lc, 1.6, 10, 9, 0.7, M(0x8a1f3c, 0.9), 0.4, -4.4, 0, { rot: [0, 0, 0.1] });
        rbox(lc, 1.8, 1.8, 9.4, 0.7, rim, 0.9, -8.6, 0, { ink: 0.6 });
        for (const s of [-1, 1])
          add(b, new T.TorusGeometry(13, 1, 10, 48), M(0x4a2a1a, 0.8), 0, 13.6, 0, {
            rot: [s * 0.62, 0, 0],
            s: [0.93, 1, 0.9],
            ink: 0.6,
          });
        for (let q = -3; q <= 3; q++)
          ringG(b, 1.5, 0.55, rim, 9.6 - q * q * 0.35, 0.2 - (9 - q * q) * 0.28, q * 2.7, {
            rot: [q % 2 ? 0.9 : 0, PI / 2, 0],
            ink: 0.4,
          });
      },

      // Steel knight: great helm with a cyan slit, blue plume and cape, and a tower shield out in front.
      shield(g) {
        const plate = steel(0xb9c6d8),
          dark = steel(0x5f6f88),
          gold = steel(0xf5bd3e),
          blue = M(0x1f62e0, 0.7),
          cyan = M(0x4fe9ff, 0.4, 0, 2),
          mail = M(0x4a5468, 0.6, 0.3);
        for (const s of [-1, 1]) {
          const leg = joint(g, 0, 11, s * 4.4, [0, 0, 0.62], s > 0 ? 0 : PI, 2.2);
          limb(leg, 3.6, 3, 7.4, dark);
          ball(leg, 3, plate, 1, -4, 0, { s: [0.9, 1, 1] });
          rbox(leg, 8.4, 4, 5.8, 1.5, plate, 1.4, -9, 0);
        }
        const b = joint(g, 0, 11, 0, [0, -0.09, 0]);
        lathe(
          b,
          [
            [0, -2.5],
            [7, -2],
            [6.6, 2],
            [7.8, 8],
            [7, 12.4],
            [4, 14.4],
            [0, 14.6],
          ],
          plate,
          0,
          0,
          0,
          { s: [0.88, 1, 1.08] },
        );
        lathe(
          b,
          [
            [0, -4.4],
            [8.2, -4],
            [7, 1],
            [0, 1.4],
          ],
          blue,
          0,
          0,
          0,
          { s: [0.88, 1, 1.05] },
        );
        ringG(b, 6.9, 1.1, gold, 0, 1.6, 0, { rot: [PI / 2, 0, 0], s: [0.9, 1.08, 1] });
        const tab = joint(g, 5.6, 12.5, 0, [0, 0, 0.16], 1, 0, 0, 0.05);
        rbox(tab, 1.3, 9.4, 6.4, 0.6, blue, 0.6, -4.4, 0, { rot: [0, 0, 0.08], ink: 0.7 });
        rbox(tab, 1.5, 1.5, 6.8, 0.6, gold, 1, -8.4, 0, { ink: 0.5 });
        rbox(b, 4, 4.4, 3.2, 1, M(0x7a4a28, 0.8), 1, 0, 8, { ink: 0.7 });
        const cape = joint(g, -5.5, 25, 0, [0, 0, 0.13], 0.8, 0, 0, 0.05);
        rbox(cape, 1.8, 20, 15, 0.8, blue, -2.4, -9.4, 0, { rot: [0, 0, -0.18], bow: -0.03 });
        rbox(cape, 2, 2.2, 15.6, 0.8, gold, -4.4, -18.4, 0, { rot: [0, 0, -0.18], bow: -0.03, ink: 0.6 });
        const h = joint(g, 0, 25.6, 0, [0.04, 0.06, 0.03], 0.5, 0, 0, 0, { look: 0.9, cheer: [0, 0, 0.2], size: 1.12 });
        lathe(
          h,
          [
            [0, -1.4],
            [6.4, -1],
            [7.4, 1.6],
            [7.6, 9],
            [6.4, 12.6],
            [3.4, 14.8],
            [0, 15.4],
          ],
          plate,
          0.6,
          0,
          0,
          { s: [1.02, 1, 1] },
        );
        ringG(h, 7.5, 1, gold, 0.6, 9.4, 0, { rot: [PI / 2, 0, 0], s: [1.02, 1, 1] });
        rbox(h, 8, 4, 14.4, 1.4, M(0x141b2c, 0.5), 4.6, 6, 0, { ink: 0.5 });
        for (const s of [-1, 1]) rbox(h, 5, 2.2, 5, 0.9, cyan, 6.4, 6, s * 4.1, { ink: 0 });
        rbox(h, 1.8, 11, 2.2, 0.7, gold, 8.7, 4.6, 0, { ink: 0.6 });
        for (const s of [-1, 1]) {
          for (const [y, z] of [
            [2.6, 2.6],
            [0.8, 2.6],
            [2.6, 4.4],
            [0.8, 4.4],
          ])
            ball(h, 0.6, M(0x141b2c), 8.3 - z * 0.27, y, s * z, { ink: 0 });
          ball(h, 1.5, gold, 0.6, 6, s * 7.6, { s: [1, 1, 0.5], ink: 0.5 });
        }
        K.crown(h, 0.6, 12.6, 6.6);
        const pl = joint(h, -0.5, 14.5, 0, [0, 0, 0.12], 1.6, 0, 0, 0.07);
        tube(
          pl,
          [
            [1, -0.6, 0],
            [0.4, 5, 0],
            [-4, 7.6, 0],
            [-9, 4.6, 0],
            [-10.6, -1, 0],
          ],
          [1.4, 3, 3.6, 2.6, 0.2],
          blue,
          { n: 14, s: [1, 1, 0.8] },
        );
        for (const s of [-1, 1]) {
          const p = joint(g, 0, 22.6, s * 8.6, [0, 0, 0.12], s > 0 ? PI : 0);
          ball(p, 5, plate, 0, 1, 0, { s: [1.02, 0.86, 0.95] });
          ringG(p, 4.7, 0.9, gold, 0, -0.6, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
        }
        const a = joint(g, 0.5, 21.5, -8.6, [0, 0, 0.1], 0);
        limb(a, 2.9, 2.6, 8, mail, 0, 0, 0, { rot: [-0.5, 0, 1] });
        const sh = new T.Group();
        sh.position.set(11, -6, 4);
        sh.rotation.set(0, -0.12, 0.03);
        a.add(sh);
        rbox(sh, 2.6, 25, 17.6, 1.2, gold, -0.4, 0, 0, { bow: 0.028 });
        rbox(sh, 2.8, 22, 14.6, 1, blue, 0.5, 0, 0, { bow: 0.028, ink: 0 });
        for (const y of [-11.2, 0, 11.2])
          for (const z of [-7.9, 7.9]) ball(sh, 0.8, steel(0xffe39a), -0.7, y, z, { ink: 0 });
        rbox(sh, 1.6, 15, 2.6, 0.6, cyan, 1.7, 0.6, 0, { ink: 0 });
        rbox(sh, 1.6, 2.6, 9, 0.6, cyan, 1.4, 3, 0, { ink: 0 });
        const w = joint(g, 0.5, 21.5, 9, [0, 0, 0.32], PI, 0, 0, 0, { cheer: [0, 0, 1.2] });
        limb(w, 2.9, 2.6, 8, mail, 0, 0, 0, { rot: [-0.25, 0, 0.7] });
        ball(w, 3.1, dark, 5.6, -6.4, 1.8);
        const sw = new T.Group();
        sw.position.set(5.8, -6.2, 2.2);
        sw.rotation.set(0.2, 0, -0.5);
        sw.scale.set(1.25, 1.3, 1.45);
        w.add(sw);
        rbox(sw, 1.6, 2, 7.6, 0.6, gold, 0, 3, 0, { ink: 0.7 });
        rbox(sw, 1.5, 15, 3.2, 0.7, steel(0xf2f7ff, 0.2), 0, 11.6, 0);
        spike(sw, 1.9, 3.6, steel(0xf2f7ff, 0.2), 0, 20.6, 0, { s: [0.5, 1, 1] });
      },

      // Green spiderling: all eyes and elbows.
      swarm(g) {
        const body = M(0x62d622),
          light = M(0xd8ff5a),
          dark = M(0x23701c),
          eye = M(0xff2418, 0.15, 0, 2);
        for (let i = 0; i < 4; i++)
          for (const s of [-1, 1]) {
            const x = [3.6, 1.4, -1, -3.4][i],
              fan = [0.75, 0.25, -0.3, -0.85][i],
              leg = joint(g, x, 6, s * 2.6, [0, 0.42, 0], ((i + (s > 0 ? 0 : 1)) % 2) * PI, 2.6);
            const c = Math.cos(fan),
              q = Math.sin(fan);
            tube(
              leg,
              [
                [0, 0, 0],
                [q * 5, 6, s * c * 5],
                [q * 9, 1, s * c * 9],
                [q * 11, -5.6, s * c * 11],
              ],
              [1.5, 1.35, 1.1, 0.35],
              dark,
              { n: 9, rad: 16 },
            );
            ball(leg, 1.45, light, q * 8.6, 1.6, s * c * 8.6, { ink: 0 });
            ball(leg, 1.7, light, q * 5, 6, s * c * 5, { ink: 0, seg: 14, seg2: 10 });
          }
        const a = joint(g, -3.4, 7.4, 0, [0, 0.12, 0.08], 1);
        ball(a, 6.8, body, -3.6, 2.6, 0, { s: [1.12, 0.96, 1.05] });
        for (const [x, y, k] of [
          [-0.4, 8.1, 1.4],
          [-4, 9, 1.9],
          [-8, 7.4, 1.6],
        ])
          ball(a, k, light, x, y, 0, { s: [1.3, 0.6, 1.5], ink: 0, seg: 10 });
        for (let i = 0; i < 14; i++) {
          const an = i * 2.4,
            u = 0.35 + (i % 5) * 0.14;
          spike(
            a,
            0.5,
            2.6,
            dark,
            -3.6 + Math.cos(an) * 7 * u,
            2.6 + 6.6 * Math.sqrt(1 - u * u),
            Math.sin(an) * 6.8 * u,
            { rot: [Math.sin(an) * u, 0, -Math.cos(an) * u], ink: 0 },
          );
        }
        for (const x of [-7.6, -5])
          ringG(a, x < -6 ? 5.5 : 6.5, 0.5, dark, x, 2.5, 0, { rot: [0, PI / 2, 0], s: [1.03, 0.95, 1], ink: 0 });
        spike(a, 1.3, 4, dark, -11.6, 2.4, 0, { rot: [0, 0, PI / 2 + 0.2] });
        const h = joint(g, 2.6, 7.4, 0, [0, 0.1, 0.1], 0, 0, 0, 0, { look: 0.6, cheer: [0, 0, 0.4], size: 1.2 });
        K.crown(h, 0.6, 5.2, 3.7);
        ball(h, 5, body, 1.8, 0.8, 0, { s: [1, 0.92, 1.12] });
        for (const s of [-1, 1]) {
          ball(h, 2.7, eye, 5, 2.7, s * 2.6, { ink: 0.8 });
          ball(h, 0.8, M(0xffffff, 0.2, 0, 0.9), 7, 4, s * 2.2, { ink: 0, seg: 6, seg2: 5 });
          ball(h, 1.1, eye, 3.4, 5, s * 1.5, { ink: 0.5, seg: 14, seg2: 10 });
          tube(
            h,
            [
              [5, -1.6, s * 1.8],
              [8, -2.4, s * 2.6],
              [9, -4.8, s * 1.2],
            ],
            [1.3, 1, 0.1],
            M(0xfff2d2, 0.4),
            { n: 6, rad: 10, ink: 0.7 },
          );
        }
      },

      // Hooded mage: a bell of green robe, glowing eyes in a dark cowl, an orb staff.
      healer(g) {
        const robe = M(0x1fae57, 0.8),
          deep = M(0x0f6a3c, 0.85),
          gold = steel(0xffc840),
          skin = M(0xf2c79a),
          wood = M(0x7a4a26, 0.85),
          orb = M(0x7dff6a, 0.2, 0, 2.1);
        for (const s of [-1, 1]) {
          const f = joint(g, 0, 7, s * 3.4, [0, 0, 0.6], s > 0 ? 0 : PI, 1.6);
          rbox(f, 7, 3.4, 4.6, 1.4, M(0x5a3420, 0.8), 3, -5.4, 0);
        }
        const b = joint(g, 0, 14, 0, [0.09, 0.05, 0.05], 0.3);
        lathe(
          b,
          [
            [0, -12.4],
            [9.6, -12.2],
            [10, -10.6],
            [7.8, -4],
            [6, 3],
            [5, 7.6],
            [0, 9],
          ],
          robe,
          0,
          0,
          0,
        );
        ringG(b, 9.7, 1.05, gold, 0, -11.2, 0, { rot: [PI / 2, 0, 0] });
        rbox(b, 1.6, 17, 4, 0.6, deep, 7, -4, 0, { rot: [0, 0, 0.27], ink: 0 });
        rbox(b, 1.6, 4.6, 4.6, 0.7, gold, 6.6, 2, 0, { ink: 0.6 });
        lathe(
          b,
          [
            [0, 1],
            [8.4, 1.6],
            [7.2, 5.4],
            [4, 8.6],
            [0, 9],
          ],
          deep,
          0,
          0,
          0,
        );
        ringG(b, 8.3, 0.8, gold, 0, 2, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
        const lite = M(0x9dff7a, 0.4, 0, 1.3);
        for (let i = 0; i < 11; i++) {
          const an = (i * PI * 2) / 11 + 0.28;
          rbox(b, 0.7, 2.6, 1.1, 0.3, lite, Math.cos(an) * 9.5, -8.4, Math.sin(an) * 9.5, {
            rot: [0, -an, 0.35],
            ink: 0,
          });
        }
        for (let i = 0; i < 9; i++) {
          const an = (i * PI * 2) / 9;
          rbox(b, 0.9, 8.6, 1.3, 0.4, deep, Math.cos(an) * 7.7, -4.6, Math.sin(an) * 7.7, {
            rot: [0, -an, 0.32],
            ink: 0,
          });
        }
        rbox(b, 3.4, 4.8, 4, 0.7, M(0x8a3a26, 0.8), 1.6, -2, 7.6, { rot: [0.25, 0, 0], ink: 0.7 });
        rbox(b, 3.6, 0.9, 4.3, 0.3, gold, 1.6, -2, 7.7, { rot: [0.25, 0, 0], ink: 0 });
        for (const z of [-6.4, -4.4]) {
          ball(b, 1.5, M(z < -5 ? 0xff5fa0 : 0x5fd8ff, 0.15, 0, 0.7), 4.8, -1.6, z, { ink: 0.6 });
          rbox(b, 1, 1.6, 1, 0.3, gold, 4.8, 0.2, z, { ink: 0 });
        }
        const h = joint(g, 0, 21.6, 0, [0.06, 0.06, 0.05], 0.9, 0, 0, 0, { look: 0.9, cheer: [0, 0, 0.2], size: 1.12 });
        K.crown(h, -0.2, 11, 5.8);
        ball(h, 8, robe, -0.4, 5, 0, { s: [1, 0.98, 1.04] });
        tube(
          joint(h, -1, 9, 0, [0.09, 0, 0.1], 1.4, 0, 0, 0.08),
          [
            [0, 0, 0],
            [-3, 5.4, 0],
            [-8, 7, 0],
            [-12, 3.6, 0],
          ],
          [6.4, 3.6, 1.9, 0.2],
          robe,
          { n: 12, rad: 22 },
        );
        add(h, new T.TorusGeometry(5.7, 1.7, 14, 40), gold, 4.8, 4.4, 0, { rot: [0, PI / 2, 0], s: [1, 1.02, 1] });
        ball(h, 5.6, M(0x0c2419, 0.9), 4, 4.4, 0, { s: [0.72, 1, 1], ink: 0 });
        for (const s of [-1, 1])
          ball(h, 1.95, M(0xc8ff7a, 0.3, 0, 2.6), 8, 4.8, s * 2.5, { s: [0.5, 1.25, 1], ink: 0, seg: 14, seg2: 10 });
        const a = joint(g, 1, 20, -6.6, [0, 0, 0.35], 0, 0, 0, 0, { cheer: [0, 0, 1] });
        lathe(
          a,
          [
            [0, -9.4],
            [3.7, -9],
            [2.2, 0],
            [0, 1.6],
          ],
          robe,
          0,
          0,
          0,
          { rot: [0.5, 0, 0.8] },
        );
        ball(a, 2.2, skin, 6.4, -7, -3.8);
        const s = joint(g, 2, 20, 7, [0.05, 0, 0.1], PI, 0, 0, 0, { cheer: [0, 0, 0.42] });
        lathe(
          s,
          [
            [0, -9.4],
            [3.7, -9],
            [2.2, 0],
            [0, 1.6],
          ],
          robe,
          0,
          0,
          0,
          { rot: [-0.4, 0, 1] },
        );
        ball(s, 2.4, skin, 7.4, -5.2, 3);
        limb(s, 1.15, 1.15, 37, wood, 7.8, 17, 3.4);
        for (const k of [0, 1, 2]) {
          const an = (k * PI * 2) / 3 + 0.5,
            c = Math.cos(an),
            q = Math.sin(an);
          tube(
            s,
            [
              [7.8, 15, 3.4],
              [7.8 + c * 4.8, 17.6, 3.4 + q * 4.8],
              [7.8 + c * 3.8, 24, 3.4 + q * 3.8],
            ],
            [1.1, 1.1, 0.2],
            gold,
            { n: 7, rad: 10, ink: 0.7 },
          );
        }
        const rb = joint(s, 7.8, 15, 3.4, [0.1, 0, 0.25], 0.6, 0, 0, 0.12);
        for (const q of [-1, 1])
          tube(
            rb,
            [
              [0, 0, 0],
              [-1.6, -3.6, q * 1.4],
              [-1.2, -8, q * 2.2],
            ],
            [0.5, 1.3, 0.8],
            gold,
            { s: [0.5, 1, 1], ink: 0.6 },
          );
        const o = joint(s, 7.8, 21.6, 3.4, [0, 0.5, 0], 0, 0.8, 1);
        ball(o, 5, orb, 0, 0, 0, { ink: 0 });
        for (let q = 0; q < 4; q++) {
          const an = (q * PI) / 2;
          add(
            o,
            new T.OctahedronGeometry(1.3),
            lite,
            Math.cos(an) * 7.6,
            Math.sin(an * 2 + 1) * 1.4,
            Math.sin(an) * 7.6,
            { s: [0.7, 1.5, 0.7], ink: 0.5 },
          );
        }
      },

      // Demon lord: sweeping horns, bat wings, a furnace in the chest and magma veins in the skin.
      boss(g) {
        const face = M(0xd0241a, 0.55),
          skin = M(0x9c1210, 0.6, 0, 0, CRACK),
          dark = M(0x34080e, 0.7, 0, 0, CRACK),
          horn = M(0xffe9bd, 0.4, 0, 0.12),
          hornD = M(0x3a2020, 0.5),
          iron = steel(0x2c2733),
          gold = steel(0xf0a030),
          ember = M(0xff7a1a, 0.4, 0, 2.6),
          ivory = M(0xfff0cc, 0.4);
        for (const s of [-1, 1]) {
          const leg = joint(g, -1, 19, s * 7, [0, 0, 0.5], s > 0 ? 0 : PI, 3);
          ball(leg, 6.4, dark, 0, -1, 0, { s: [1.05, 1.15, 0.95] });
          tube(
            leg,
            [
              [0, 0, 0],
              [2.4, -7, 0],
              [-1.4, -11.4, 0],
              [0, -16, 0],
            ],
            [6, 4.8, 3.4, 3.6],
            dark,
          );
          rbox(leg, 11, 4.4, 8.4, 1.9, hornD, 1.6, -16.6, 0);
          for (const z of [-2.6, 0, 2.6]) spike(leg, 1.3, 4, ivory, 8, -17.2, z, { rot: [0, 0, -PI / 2], ink: 0.6 });
        }
        const b = joint(g, 0, 20, 0, [0.04, 0.07, 0], 0);
        ball(b, 9, dark, -0.5, 1, 0, { s: [0.95, 0.85, 1.12] });
        ball(b, 13.6, skin, 0, 14, 0, { s: [0.86, 0.92, 1.22], seg: 44, seg2: 30 });
        for (const s of [-1, 1]) ball(b, 6.6, skin, 6.4, 16, s * 6, { s: [0.72, 0.9, 1.05] });
        ball(b, 4.4, ember, 9.6, 11, 0, { s: [0.62, 1.15, 1], ink: 0.8 });
        ringG(b, 4.9, 1.4, iron, 10, 11, 0, { rot: [0, PI / 2, 0], s: [1, 1.15, 1] });
        ringG(b, 9.4, 1.8, iron, -0.4, 3.6, 0, { rot: [PI / 2, 0, 0], s: [0.95, 1.12, 1] });
        ball(b, 4, gold, 8.6, 3.4, 0, { s: [0.5, 1, 1] });
        rbox(b, 2, 13, 9.4, 0.9, M(0x2a1020, 0.9), 8.4, -4.4, 0, { rot: [0, 0, 0.08] });
        for (let k = 0; k < 4; k++) {
          const x = -11.4 + Math.abs(k - 1.5) * 1.4,
            y = 6 + k * 5.4;
          spike(b, 2.8 - k * 0.2, 9, hornD, x - 1, y + 0.4, 0, { rot: [0, 0, 1.25 - k * 0.16] });
          ball(b, 2.6, ember, x + 1.6, y - 0.6, 0, { s: [0.8, 0.5, 1.5], ink: 0 });
        }
        const chain = steel(0x9a92a0);
        for (let q = -4; q <= 4; q++)
          ringG(b, 1.8, 0.65, chain, 11.4 - q * q * 0.36, 19.4 - (16 - q * q) * 0.12, q * 3, {
            rot: [q % 2 ? 1.1 : 0.2, PI / 2, 0],
            ink: 0.5,
          });
        for (const s of [-1, 1]) {
          ball(b, 2.7, ivory, 6.4, 3.4, s * 7, { ink: 0.7 });
          rbox(b, 1.8, 1.8, 2.8, 0.6, ivory, 7, 1.4, s * 7.2, { ink: 0.5 });
          for (const z of [-0.95, 0.95]) ball(b, 0.8, M(0x2a0808), 8.8, 3.6, s * 7 + z, { ink: 0 });
        }
        const t = joint(g, -8, 20, 0, [0, 0.2, 0.07], 1.4, 0, 0, 0.04);
        tube(
          t,
          [
            [2, 0, 0],
            [-7, -5, 0],
            [-15, -5, 0],
            [-21, 2, 0],
          ],
          [4.4, 3, 1.9, 1.2],
          skin,
          { n: 14 },
        );
        spike(t, 3.4, 8, hornD, -22.4, 5, 0, { rot: [0, 0, 0.45], s: [1, 1, 0.5] });
        for (const s of [-1, 1]) {
          // Bat wing: five fingers from the shoulder, a scalloped skin that glows hotter towards its torn edge.
          const wing = joint(g, -9, 37, s * 5, [s * -0.17, s * 0.13, 0], 0.5, 0, 0.85, 0.008, {
              roar: [s * -0.36, s * 0.1, 0],
            }),
            O = [0, 0, 0];
          const F = [
              [-3, 33, 21],
              [-4, 27, 42],
              [-4, 9, 52],
              [-3, -8, 41],
              [-2, -16, 20],
              [0, -10, 3],
            ],
            pos = [],
            cl = [],
            q = 8,
            at = (i, u, v) => {
              const a = F[i],
                c = F[i + 1],
                sag = 1 - 0.27 * Math.sin(PI * v) * u,
                w = Math.sin(PI * v) * u;
              return [
                (a[0] + (c[0] - a[0]) * v) * u * sag - w * 3.4,
                (a[1] + (c[1] - a[1]) * v) * u * sag,
                s * (a[2] + (c[2] - a[2]) * v) * u * sag,
                0.4 + 0.75 * u * u - 0.25 * Math.abs(Math.sin(PI * v * 3)) * u,
              ];
            };
          for (let i = 0; i < F.length - 1; i++)
            for (let a = 0; a < q; a++)
              for (let c = 0; c < q; c++) {
                const v = [
                  at(i, a / q, c / q),
                  at(i, (a + 1) / q, c / q),
                  at(i, (a + 1) / q, (c + 1) / q),
                  at(i, a / q, (c + 1) / q),
                ];
                for (const [o, dx] of [
                  [[0, 1, 2, 0, 2, 3], 0],
                  [[0, 2, 1, 0, 3, 2], -0.7],
                ])
                  for (const e of o) {
                    pos.push(v[e][0] + dx, v[e][1], v[e][2]);
                    cl.push(v[e][3], v[e][3] * v[e][3], v[e][3]);
                  }
              }
          const wg = new T.BufferGeometry();
          wg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
          wg.setAttribute('color', new T.Float32BufferAttribute(cl, 3));
          wg.computeVertexNormals();
          add(wing, wg, M(0xe0281a, 0.7, 0, 0.42), 0, 0, 0, { ink: 0.8 });
          for (const e of [0, 1, 2, 3]) {
            tube(
              wing,
              [O, [F[e][0] * 0.55 + 1.4, F[e][1] * 0.55 + 2, s * F[e][2] * 0.55], [F[e][0], F[e][1], s * F[e][2]]],
              [2.4, 1.7, 0.7],
              hornD,
              { n: 10, rad: 10, ink: 0.7 },
            );
            spike(wing, 1.3, 5.4, ivory, F[e][0], F[e][1] + 1.4, s * F[e][2], {
              rot: [s * (0.3 + e * 0.5), 0, 0],
              ink: 0.7,
            });
          }
          const arm = joint(g, 0, 37.5, s * 16, [0, 0, 0.42], s > 0 ? PI : 0, 0, 0, 0, { roar: [s * -1.25, 0, 0.45] });
          ball(arm, 7.4, iron, 0, 1.6, s * 0.6, { s: [1.02, 0.8, 1] });
          ringG(arm, 7, 1.2, gold, 0, -0.4, s * 0.6, { rot: [PI / 2, 0, 0], ink: 0.7 });
          for (const [z, k] of [
            [1, 1],
            [5, 0.8],
          ])
            spike(arm, 2.2 * k, 8 * k, horn, 0, 9.4 - z * 0.5, s * z, { rot: [s * 0.18 * z, 0, 0] });
          limb(arm, 5.4, 4.2, 9, skin, 0, 0, 0, { rot: [s * -0.2, 0, 0.18] });
          lathe(
            arm,
            [
              [0, -19.4],
              [4, -19],
              [5.8, -15],
              [5, -9],
              [0, -8],
            ],
            iron,
            2.4,
            0,
            s * 2,
            { rot: [0, 0, 0.12] },
          );
          ball(arm, 5.4, skin, 4.8, -20.4, s * 2, { s: [1.05, 0.95, 1] });
          for (const z of [-3, 0, 3])
            spike(arm, 1.6, 6.4, ivory, 8.6, -23.4, s * 2 + z, { rot: [0, 0, -2.3], ink: 0.6 });
          for (const y of [-11, -14.4])
            for (let c = 0; c < 6; c++)
              ball(arm, 0.8, ember, 2.4 + Math.cos((c * PI) / 3) * 5.6, y, s * 2 + Math.sin((c * PI) / 3) * 5.6, {
                ink: 0,
              });
          // A broken shackle: the torn chain swings from the wrist.
          ringG(arm, 5.7, 1.1, gold, 3.4, -18, s * 2, { rot: [PI / 2, 0, 0], ink: 0.6 });
          const ch = joint(arm, 3, -18.5, s * 7.6, [0.24, 0, 0.3], 0.9, 0, 0, 0.03);
          for (let c = 0; c < 5; c++)
            ringG(ch, 1.9, 0.72, chain, 0, -1.8 - c * 2.9, s * c * 0.4, {
              rot: [0, c % 2 ? PI / 2 : 0, 0],
              s: [0.72, 1.1, 0.9],
              ink: 0.6,
            });
        }
        const h = joint(g, 4, 42.4, 0, [0.05, 0.06, 0.05], 0.8, 0, 0, 0, { look: 0.7, roar: [0, 0, 0.42], size: 1.14 }),
          jaw = joint(h, 1, 0, 0, [0, 0, 0.03], 0, 0, 0, 0, { roar: [0, 0, -0.62] });
        ball(h, 9.4, face, 2, 4, 0, { s: [1, 0.92, 1.05] });
        rbox(h, 8, 4.6, 11, 1.9, face, 6.6, 0.6, 0);
        ball(h, 5, ember, 5.4, -1.6, 0, { s: [1, 0.62, 0.95], ink: 0 });
        rbox(jaw, 11.4, 5, 13, 2.2, face, 5.2, -3, 0);
        rbox(jaw, 1.6, 1.4, 10, 0.6, ember, 10.4, -0.4, 0, { ink: 0 });
        ringG(h, 1.9, 0.55, gold, 13.4, 1.6, 0, { rot: [0, PI / 2, 0], ink: 0.5 });
        for (const z of [-2.7, 0, 2.7]) spike(jaw, 1.1, 3, ivory, 11, 0.4, z, { ink: 0 });
        for (const z of [-3.9, -1.4, 1.4, 3.9]) spike(h, 1.1, 3, ivory, 12.5, 1.6, z, { rot: [PI, 0, 0], ink: 0 });
        for (const s of [-1, 1]) {
          spike(jaw, 1.8, 6.4, ivory, 10.4, 1.6, s * 5.4, { ink: 0.7 });
          ball(h, 2.9, M(0xffcf30, 0.3, 0, 3), 9.6, 5.9, s * 4.1, { s: [0.65, 0.85, 1.2], ink: 0 });
          ball(h, 0.9, M(0x3a0808), 12.8, 3.2, s * 1.5, { ink: 0 });
          spike(jaw, 1.6, 6, hornD, 5.4, -5.6, s * 5, { rot: [PI, 0, 0], ink: 0.7 });
          tube(
            h,
            [
              [0, 3, s * 9],
              [-3, 5, s * 13],
              [-6, 9, s * 16],
            ],
            [2.6, 2.1, 0.1],
            face,
            { s: [0.7, 1, 1] },
          );
          rbox(h, 3.6, 2.2, 7.2, 0.9, M(0x4a0e12, 0.7), 9.8, 8.6, s * 4.2, { rot: [s * -0.4, 0, 0], ink: 0.7 });
          tube(
            h,
            [
              [1, 8, s * 5.6],
              [0, 12, s * 13.6],
              [3, 20, s * 17],
              [8.4, 26.6, s * 12.6],
            ],
            [4, 3.7, 2.5, 0.1],
            horn,
            { n: 16, rad: 16 },
          );
          tube(
            h,
            [
              [1, 8, s * 5.2],
              [0.4, 10, s * 9.6],
              [0, 12, s * 12.6],
            ],
            [4.7, 4.3, 3.8],
            hornD,
            { n: 6, rad: 16 },
          );
          ringG(h, 3.75, 0.8, gold, 0.6, 13.6, s * 14.2, { rot: [PI / 2 - s * 0.5, 0, 0], ink: 0.6 });
        }
      },
    };

  // h: world height; turn: phase per world unit walked; body: [bob, side sway, hip height, pitch]; ink: line width;
  // gait: [snap of the forward swing, thud at each footfall, share of torso lean]; hop: [height, phase, pitch] of a bounding
  // run; lane: how far from the middle of the road it may walk (tiles); dust: puffs per footfall; core: a light inside
  // the figure that tints it ([x, y, z, radius], colour); tint: its silhouette behind cover; die: ms of its death;
  // stride: [reach of the foot before and behind the hip, share of the time it stands on the ground, lift, height of the ankle],
  // longer: how much longer the legs get than the figure was drawn (its height stays);
  // lengths as shares of the leg; with legs, turn follows from it (bakeOne).
  // girth: [height share, radius, forward] of the band a stout one wears; scrap: colours of what breaks off.
  // Special foes: fly and alt (height of its flight), ghost, digs, goo (height of a slime's hops), burst (it splashes when it
  // dies), reach (ring of the standard), glide (no steps), fx(e, s, c) for extras each frame. Bosses: see boss_figures.js.
  const SPEC = {
    grunt: {
      tint: 0xff4a26,
      stride: [0.7, 0.52, 0.36, 0.42],
      longer: 3.6,
      h: 36.5,
      turn: 0.19,
      body: [1.9, 0.09, 10, 0],
      gait: [0.45, 0.9, 0.05],
      ink: 0.9,
      foot: 11,
      lane: 0.25,
      dust: 2,
      die: 620,
      girth: [0.33, 7.6, 0],
      scrap: [0xc07a34, 0xe23a22, 0xc4ccd8],
    },
    runner: {
      tint: 0xffb01c,
      stride: [0.85, 0.4, 0.3, 0.2],
      longer: 1.5,
      h: 28,
      turn: 0.12,
      body: [1.4, 0.02, 10, 0.07],
      gait: [0.3, 0, 0.02],
      hop: [6.5, 2.2, 0.13],
      ink: 0.85,
      foot: 14,
      lane: 0.25,
      dust: 2,
      die: 620,
      scrap: [0xffc01e, 0xff6a1e],
    },
    tank: {
      tint: 0xa850ff,
      stride: [0.6, 0.64, 0.24, 0.42],
      longer: 4.5,
      h: 50,
      turn: 0.18,
      body: [2.6, 0.1, 12, 0],
      gait: [0.6, 3, 0.1],
      ink: 1.1,
      foot: 20,
      lane: 0.13,
      dust: 5,
      die: 900,
      heavy: true,
      girth: [0.33, 14.6, -1],
    },
    shield: {
      tint: 0x3f8cff,
      stride: [0.62, 0.58, 0.28, 0.36],
      longer: 3.4,
      h: 45.5,
      turn: 0.155,
      body: [1.5, 0.05, 11, 0],
      gait: [0.45, 1, 0.03],
      ink: 0.95,
      foot: 13,
      lane: 0.2,
      dust: 2,
      die: 700,
      girth: [0.31, 8.8, 0],
      scrap: [0xb9c6d8, 0x1f62e0, 0xf5bd3e],
    },
    swarm: {
      tint: 0x7fe02a,
      stride: [0.6, 0.55, 0.3, 0.4],
      h: 16.5,
      turn: 0.36,
      body: [1.1, 0.04, 6, 0.04],
      gait: [0.4, 0, 0],
      ink: 0.75,
      foot: 11,
      lane: 0.3,
      dust: 1,
      die: 480,
      scrap: [0x62d622, 0x23701c],
    },
    healer: {
      tint: 0x25e08c,
      stride: [0.62, 0.56, 0.24, 0.45],
      longer: 3.6,
      h: 44,
      turn: 0.195,
      body: [1.4, 0.06, 9, 0],
      gait: [0.35, 0.4, 0.04],
      ink: 0.9,
      foot: 12,
      lane: 0.2,
      dust: 1,
      die: 700,
      core: [9.8, 41, 10.4, 17, 0x4dff5a],
      girth: [0.26, 10, 0],
      scrap: [0x1fae57, 0xffc840],
    },
    boss: {
      tint: 0xff3410,
      stride: [0.6, 0.62, 0.26, 0.3],
      h: 92,
      turn: 0.108,
      body: [3, 0.06, 25, 0],
      gait: [0.55, 4.2, 0.08],
      ink: 1.5,
      foot: 34,
      lane: 0,
      dust: 9,
      die: 3400,
      boss: true,
      print: true,
      ember: 1,
      core: [13, 31, 0, 13, 0xff4a0a],
    },
  };
  const JN = 28,
    JV = 7; // joints per figure, vec4 per joint

  // ---------- shaders ----------
  // iA: walk phase, seed, flash, dissolve. iB: flash colour, frost. iC: burn, hurt, roar, cheer. iD: limp, lean, look, crouch.
  // iE: poison (+ 2 for a volatile foe), veil + 2 x how much of the silhouette shows (0..63) + 128 x how crowded it stands (0..15)
  // + 2048 for a foe worth aiming at, strike pose, phase of a boss 0..3 (on others: 1 for a champion).
  // uJ per joint: pivot + phase offset | swing + lift | idle rate, soft, parent, look | roar pose + leg side | cheer pose, champion's
  // own | strike pose | size by phase.
  const RIG_PARS = `
    attribute float aJoint; attribute vec4 iA, iB, iC, iD, iE;
    uniform vec4 uBody, uJ[${JN * JV}]; uniform vec3 uGait; uniform vec4 uStep; uniform float uToe; varying vec3 vRest; varying vec4 vA, vB, vC, vE; varying vec2 vPack; float rigS = 1.;
    float by4(vec4 v, float p) { return p < 1. ? mix(v.x, v.y, p) : p < 2. ? mix(v.y, v.z, p - 1.) : mix(v.z, v.w, p - 2.); }
    mat3 rot3(vec3 a) { vec3 c = cos(a), q = sin(a);
      return mat3(c.z, q.z, 0., -q.z, c.z, 0., 0., 0., 1.) * mat3(1., 0., 0., 0., c.x, q.x, 0., -q.x, c.x) * mat3(c.y, 0., -q.y, 0., 1., 0., q.y, 0., c.y); }
    // Where a leg is in its step. x: 1 just landed .. 0 about to lift, or below 0 in the air (-1 .. 0 on the way forward).
    float stepOf(float ph) { float c = fract((ph - 1.5708) / 6.28318); return c < uStep.y ? 1. - c / uStep.y : (c - uStep.y) / (1. - uStep.y) - 1.; }
    // A walking leg: the foot stands still on the ground while the body passes over it, rolls off its toe, swings forward and lands
    // on its heel. The rest of the leg bends to reach it, knee first. hip: the joint; q: the vertex; lame: 0..1.
    void legAt(inout vec3 q, inout vec3 n, vec3 hip, float ph, float lame) {
      float k = stepOf(ph), t, pitch, x, y;
      if (k >= 0.) { t = 1. - k; x = uStep.x * (1. - 2. * t); pitch = .4 * (1. - smoothstep(0., .18, t)) - .8 * smoothstep(.6, 1., t); y = 0.; }
      else { t = k + 1.; x = uStep.x * (2. * t * t * (3. - 2. * t) - 1.); pitch = mix(-.8, .4, smoothstep(.05, .85, t)); y = uStep.z * sin(3.14159 * pow(t, .8)) * (1. - .75 * lame); }
      y += uToe * (max(-sin(pitch), 0.) + .45 * max(sin(pitch), 0.));
      float len = hip.y - uStep.w, v = clamp((hip.y - q.y) / len, 0., 1.), foot = smoothstep(.7, 1., v), d = length(vec2(x, len - y));
      float knee = .5 * sqrt(max(1.25 * len * len - d * d, 0.)), a = pitch * foot, c = cos(a), z = sin(a);
      vec2 e = q.xy - vec2(hip.x, uStep.w); e = mix(q.xy, vec2(hip.x, uStep.w) + vec2(c * e.x - z * e.y, z * e.x + c * e.y), foot);
      q.xy = e + vec2(x * v + knee * 4. * v * (1. - v), y * v);
      a = mix(atan(x, len - y) * step(.001, v), pitch, foot); c = cos(a); z = sin(a); n.xy = vec2(c * n.x - z * n.y, z * n.x + c * n.y);
    }
    void rigAt(inout vec3 p, inout vec3 n, float walk) {
      int j = int(aJoint + .5) - 1; vec3 rest = p; rigS = 1.;
      for (int k = 0; k < 4; k++) {
        if (j < 0) break;
        vec4 a0 = uJ[j * ${JV}], a1 = uJ[j * ${JV} + 1], a2 = uJ[j * ${JV} + 2], a3 = uJ[j * ${JV} + 3], a4 = uJ[j * ${JV} + 4], a5 = uJ[j * ${JV} + 5];
        float far = length(rest - a0.xyz) * a2.y, ph = walk + a0.w - far * 1.5, idle = step(.01, a2.x), leg = a3.w;
        if (leg != 0. && a1.y == 0.) { legAt(p, n, a0.xyz, ph, iD.x * step(.5, leg)); j = int(a2.z + .5) - 1; continue; }
        float at = stepOf(ph), air = step(at, 0.) * (at + 1.); // legs that reach round instead (spiders): the same step, as a turn at the hip
        ph += uGait.x * sin(ph); // arms whip forward and come back slowly
        float it = uTime * 2.6 * a2.x + a0.w - far * 1.5 + iA.y * 6., amp = mix(1. - iD.x * .62 * step(.5, leg), 1. + iC.z * .8, idle);
        float s = mix(leg != 0. ? (at >= 0. ? 2. * at - 1. : 2. * air * air * (3. - 2. * air) - 1.) : sin(ph), sin(it + .35 * sin(it)), idle) * amp;
        vec3 a = a1.xyz * s * (1. + far * 1.4) + a1.xyz * far * (sin(uTime * 3.4 + a0.w * 2. + walk * .5 - far * 3. + iA.y * 9.) * .3 + uWind * .5);
        a += a3.xyz * iC.z * (1. + .06 * sin(uTime * 31.)) + a4.xyz * iC.w * (.84 + .16 * sin(uTime * 11. + iA.y * 20. + a0.w));
        a += vec3(0., iD.z, -.2 * iD.x) * a2.w + a5.xyz * iE.z;
        float g = a4.w > .5 ? iE.w : by4(uJ[j * ${JV} + 6], iE.w); rigS *= g;
        mat3 m = rot3(a); p = m * ((p - a0.xyz) * g) + a0.xyz; n = m * n;
        p.y += a1.w * mix((leg != 0. ? sin(3.14159 * air) : max(cos(ph), 0.)) * amp, sin(uTime * 2. + iA.y * 6.), idle);
        j = int(a2.z + .5) - 1;
      }
      float w = clamp(p.y / uBody.z, 0., 1.), up = max(p.y - uBody.z * .7, 0.), s = sin(walk), c = cos(walk), u = fract((walk - 1.45) / 3.14159);
      p.y += w * (uBody.x * c * c + uBody.w * p.x * sin(walk + 1.2) - uGait.y * smoothstep(0., .13, u) * exp(-4.5 * u)); // rise, then the weight lands
      p.y -= w * (iD.x * uBody.z * .2 * max(s, 0.) + iD.w * uBody.z * .75);
      p.x += up * (iD.y + uGait.z * (c * c - .4)); p.z -= w * p.y * uBody.y * cos(walk - .25) * (1. + iD.x); // the weight goes over the foot that stands
    }
    void rig(inout vec3 p, inout vec3 n) { rigAt(p, n, iA.x); }`;
  const RIG_VAR =
    'vRest = position; vA = iA; vB = iB; vC = iC; vE = vec4(iE.x, mod(iE.y, 2.), iE.zw); { float q = floor(iE.y / 128.); vPack = vec2(mod(q, 16.) / 15., floor(q / 16.)); }';
  // Death: burned away by noise, with a hot edge.
  const DISSOLVE = `
    varying vec3 vRest; varying vec4 vA, vB, vC, vE; varying vec2 vPack; // vPack: how crowded it stands, and 1 for a foe worth aiming at
    float grid() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 120.), 64.), vec2(.06711056, .00583715)))); } // see-through things leave out pixels; the temporal pass blends them
    float rn(vec3 p) { return w3noise(p.xy + p.z * .73) * .5 + w3noise(p.zy * 1.1 + p.x * .61 + 7.) * .5; }
    float gone() { return rn(vRest * .34 + vA.y * 9.) * .62 + rn(vRest * .9) * .3 - vA.w * 1.05 + .04; }
    float by4(vec4 v, float p) { return p < 1. ? mix(v.x, v.y, p) : p < 2. ? mix(v.y, v.z, p - 1.) : mix(v.z, v.w, p - 2.); }`;

  const rigUniforms = (spec) => ({
    uBody: spec.uBody,
    uGait: spec.uGait,
    uStep: spec.uStep,
    uToe: spec.uToe,
    uJ: spec.uJ,
  });
  const EDGE = {
    phys: 0xffa63a,
    fire: 0xff6a1a,
    ice: 0x9fe3ff,
    lightning: 0xfff28a,
    nature: 0x9cf06a,
    light: 0xffe7a8,
  }; // the colour a death burns away in
  function bodyMat(spec) {
    const m = new T.MeshStandardMaterial({ vertexColors: true });
    W.patch(m, {
      surf: true,
      key: 'enemy4',
      uniforms: {
        uVein: spec.uVein,
        uVeinCol: spec.uVeinCol,
        uCoreBy: spec.uCoreBy,
        ...rigUniforms(spec),
        uMark: W.fig.mark,
        uBig: { value: spec.boss ? 1 : 0 },
        uH: { value: spec.h },
        uEmber: { value: spec.ember || 0 },
        uSun: { value: W.sunDir },
        uCore: spec.uCore,
        uCoreCol: spec.uCoreCol,
      },
      vertPars: RIG_PARS,
      vertNormal: 'vec3 rp = position; rig(rp, objectNormal);',
      vert: `transformed = rp; ${RIG_VAR}`,
      fragPars: `${DISSOLVE} uniform float uH, uEmber, uBig; uniform vec3 uSun, uCoreCol, uVeinCol; uniform vec4 uCore, uCoreBy, uVein; const vec3 V = vec3(.6124, .5, .6124); float eg = 1., veins = 0., ice = 0., grain = 0., sick = 0., vola = 0., veinK = 0.; vec3 glint = vec3(0.);`,
      frag: `
        { float w = vSurf.w, nv = clamp(dot(normalize(vW3N), V), 0., 1.), o = 1. - vE.y * (.9 - .55 * pow(1. - nv, 1.6)); if (abs(w - .5) < .1) o *= mix(1., .62, smoothstep(.1, .75, nv)); if (o < .995 && grid() > o) discard; }
        eg = vA.w > 0. ? gone() : 1.; if (eg < 0.) discard; if (vA.w > 0.) diffuseColor.rgb *= mix(.12, 1., smoothstep(.05, .4, eg));
        float hy = vRest.y / uH, cloth = step(.78, vSurf.x) * step(vSurf.y, .01), skin = step(vSurf.y, .01) * (1. - cloth);
        // In a pack each foe is dark at the feet and light at the head, so the one in front stands out from the one behind it, and
        // what burns, freezes or sickens it stays low (own: 1 where the body keeps its own look).
        float own = mix(vPack.x * smoothstep(.16, .5, hy), smoothstep(.06, .26, hy), uBig); // a boss always keeps his, all but the feet
        diffuseColor.rgb *= mix(vec3(.5, .43, .66) * (1. - .5 * vPack.x), vec3(1.1 + .12 * vPack.x), smoothstep(-.05, .55 + .2 * vPack.x, hy)); // darker and cooler towards the ground
        diffuseColor.rgb *= 1. + (vA.y - .5) * vec3(.34, .26, -.14);
        diffuseColor.rgb *= 1. + (vA.y - .5) * .9 * vPack.x; // neighbours in a pack are lighter and darker, so they can be told apart
        diffuseColor.rgb *= 1. + step(uH, 20.) * vPack.x * (fract(vA.y * 7.3) - .5) * vec3(.9, .1, 1.1); // and among the small ones some are yellower, some bluer
        // Surfaces: woven cloth with worn folds, mottled skin, brushed and nicked metal.
        vec3 q = vRest * (36. / uH + .35);
        grain = w3noise(vec2(q.y * 3.2, (q.x + q.z) * .5)) * .5 + w3noise(vec2(q.y * .5, (q.x - q.z) * 3.2)) * .5;
        diffuseColor.rgb *= 1. + cloth * ((grain - .5) * .42 - .22 * smoothstep(.45, .8, rn(q * .24)));
        float mot = rn(q * .5 + 3.); diffuseColor.rgb *= 1. + skin * (mot - .5) * vec3(.2, .34, .3);
        diffuseColor.rgb *= 1. + step(.01, vSurf.y) * ((w3noise(vec2(q.y * 4.5, (q.x + q.z) * .35)) - .5) * .2 - .3 * smoothstep(.68, .76, rn(q * .8 + 11.)));
        if (vSurf.w > .15 && vSurf.w < .35) { // rolling water: deep below, foam on the crest and in torn lines that run up the face
          float f1 = rn(vec3(vRest.x * .22, vRest.y * .3 - uTime * 1.5, vRest.z * .22)), f2 = rn(vec3(vRest.x * .5 + 9., vRest.y * .55 - uTime * 2.6, vRest.z * .5)), l = abs(f1 - .5), up = smoothstep(.1, 1., hy * 2.2);
          float foam = max(smoothstep(.05, .012, l) * smoothstep(.35, .6, f2) * .8, smoothstep(.75, .95, up + (f2 - .5) * .7));
          diffuseColor.rgb = mix(diffuseColor.rgb * mix(.45, 1.5, up), vec3(.86, .97, 1.), foam); glint = vec3(.02, .16, .2) * (1. - foam) * (.5 + up) + vec3(.25, .3, .32) * foam; }
        else if (vSurf.w > .4 && vSurf.w < .6) { // slime: dark in the middle, lit amber where it is thin, slow bubbles
          float nv = clamp(dot(normalize(vW3N), V), 0., 1.), b = rn(vec3(vRest.x * .4, vRest.y * .4 - uTime * .5, vRest.z * .4)); glint = diffuseColor.rgb * vec3(3.2, 1.5, 1.9) * (pow(1. - nv, 1.8) * 1.2 + smoothstep(.62, .7, b) * .5); }
        else if (vSurf.w > .65 && vSurf.w < .85) { // night: a sky on cloth, stars that come and go
          vec2 sp = vec2(atan(vRest.z, vRest.x + 40.) * 60., vRest.y) * .42, id = floor(sp); float h = w3hash(id + 3.), st = step(.86, h) * smoothstep(.34, .0, length(fract(sp) - .5 - (vec2(w3hash(id + 9.), w3hash(id + 21.)) - .5) * .5)) * (.35 + .65 * pow(.5 + .5 * sin(uTime * 1.4 + h * 90.), 2.));
          float neb = rn(vRest * .06 + vec3(0., uTime * .03, 0.)); diffuseColor.rgb *= .7 + .9 * neb; glint = vec3(.09, .06, .3) * smoothstep(.45, .75, neb) + vec3(.9, 1.05, 1.6) * st * (.6 + h); }
        vola = step(1.5, vE.x); float pz = vE.x - 2. * vola;
        if (pz > .01) { // poison: the skin sickens and green veins crawl over it
          float g = dot(diffuseColor.rgb, vec3(.3, .59, .11)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .75, .16) * (g * 1.2 + .06), pz * .42 * (1. - vSurf.y) * (1. - .75 * own));
          sick = pz * smoothstep(.034, .004, abs(rn(q * .3 + vec3(0., -uTime * .12, 9.)) - .5)) * smoothstep(.36, .6, rn(q * .16 + 21.)) * (1. - .8 * own); }
        if (vola > .5) { float n = abs(rn(q * .26 + 40.) - .5); veinK = smoothstep(.045, .006, n) * smoothstep(.3, .5, rn(q * .12 + 5.)); diffuseColor.rgb *= 1. - .62 * smoothstep(.12, .03, n); }
        if (uEmber > 0.) { float raw = vC.y, n = rn(vRest * .15), k = abs(n - .5), k2 = abs(rn(vRest * .34 + 5.) - .5), sk = step(vSurf.w, .1) * by4(uVein, vE.w);
          float on = smoothstep(.5 - .36 * raw, .66 - .3 * raw, rn(vRest * .07 + 3.) + .06);
          veins = sk * (smoothstep(.03 + .035 * raw, .003, k) + (.35 + .65 * raw) * smoothstep(.02 + .025 * raw, .0, k2)) * on;
          diffuseColor.rgb *= 1. - sk * (.5 * smoothstep(.09, .02, k) + .3 * raw); }
        // Frost: rime climbs from the feet and a thin crust sits on ledges; the body keeps its own colour.
        float fn = rn(vRest * .5 + vA.y * 5.);
        ice = vB.w * max(smoothstep(.3, .1, hy + (fn - .5) * .34) * .85, smoothstep(.62, .74, fn * .72 + vW3N.y * .26) * .5); ice = min(vB.w, 1.) > 0. ? max(ice / max(vB.w, 1.), clamp(vB.w - 1., 0., 1.) * (.6 + .34 * fn)) : 0.; ice *= (1. - .72 * own * smoothstep(.95, .4, vW3N.y)) * (1. - .6 * own * uBig); // above 1: frozen through
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.12, .38, .74), vec3(.5, .76, .95), fn), ice);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(1.), vB.rgb, .7), vA.z * .05);`,
      emissive: `
        { vec3 NW = normalize(vW3N); float nv = clamp(dot(NW, V), 0., 1.), fr = pow(1. - nv, 2.6), nl = dot(NW, uSun);
          totalEmissiveRadiance += diffuseColor.rgb * (.13 + fr * .5) * (1. + .6 * vPack.x) + vec3(1., .84, .62) * fr * (.08 + .22 * max(NW.y, 0.) + .2 * max(-nl, 0.)); // fill and rim keep the figure clear of the ground
          // Light bleeding through skin and cloth: a warm band where the sun turns to shadow, and velvet edges on cloth.
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.35, .5, .28) * smoothstep(-.6, .05, nl) * smoothstep(.55, .05, nl) * .6 * (1. - vSurf.y);
          totalEmissiveRadiance += diffuseColor.rgb * cloth * pow(1. - nv, 1.6) * .35;
          // Polished metal mirrors a painted sky: dark horizon, bright band, warm sun streak.
          if (vSurf.y > .01) { vec3 R = reflect(-V, NW); float h = R.y; totalEmissiveRadiance += diffuseColor.rgb * (1. - ice) * (vec3(.55, .75, 1.2) * smoothstep(.0, .75, h) * .5 + vec3(1.5, 1.1, .7) * smoothstep(.1, .0, abs(h - .16)) * .45 + vec3(2.4, 1.8, 1.1) * pow(max(dot(R, uSun), 0.), 26.)); }
          totalEmissiveRadiance += glint * (1. - ice) * (1. - .85 * vA.w) + vec3(.3, 1.5, .08) * sick * (.6 + .4 * sin(uTime * 3. + vRest.y * .4)) + vec3(2.8, .62, .05) * veinK * (.45 + .55 * pow(.5 + .5 * sin(uTime * 5. + vA.y * 20.), 2.));
          totalEmissiveRadiance += by4(uCoreBy, vE.w) * uCoreCol * exp(-dot(vRest - uCore.xyz, vRest - uCore.xyz) / (uCore.w * uCore.w)) * (.5 + .15 * sin(uTime * 3. + vA.y * 9.) + vC.z * .15) * (.25 + .75 * nv);
          totalEmissiveRadiance += vec3(.06, .32, .95) * min(vB.w, 1.3) * fr * .5 * (1. - .75 * uBig) + vec3(.02, .07, .14) * ice;
          float em = rn(vec3(vRest.x * .3, vRest.y * .24 - uTime * 2.6, vRest.z * .3));
          totalEmissiveRadiance += vec3(1.5, .27, .02) * vC.x * (1. - max(.85 * vPack.x * smoothstep(.12, .42, vRest.y / uH), .95 * uBig * smoothstep(.04, .24, vRest.y / uH))) * (smoothstep(.56, .74, em + .16 * smoothstep(.7, .1, vRest.y / uH)) * .75 + fr * .3) * (.85 + .15 * sin(uTime * 9. + vA.y * 20.));
          totalEmissiveRadiance += uEmber * (uVeinCol * veins * (.7 + .3 * sin(uTime * 2.4 + vRest.y * .1) + .5 * vC.z + .25 * vC.y) + uVeinCol * vec3(.58, .3, .6) * fr * (.34 + .15 * vC.z) * by4(uVein, vE.w));
          totalEmissiveRadiance += diffuseColor.rgb * mix(vec3(1.), vB.rgb, .8) * vA.z * (.25 + fr * .8) * (1. - .6 * uBig); // a hit lights the body in its own colour
          if (vA.w > 0.) totalEmissiveRadiance += (vB.rgb * vB.rgb * 3. + .1 * vB.rgb) * (smoothstep(.055, .0, eg) + .1 * smoothstep(.2, .03, eg)); }`,
    });
    const patch = m.onBeforeCompile; // the mark in alpha, see W.fig
    m.onBeforeCompile = (sh) => {
      patch(sh);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uMark;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a += uMark;');
    };
    return m;
  }
  function depthMat(spec) {
    const m = new T.MeshDepthMaterial();
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, W.uniforms, rigUniforms(spec));
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${W.GLSL}\n${RIG_PARS}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\nvec3 rn0 = vec3(0.); rig(transformed, rn0); ${RIG_VAR}`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${W.GLSL}\n${DISSOLVE}`)
        .replace(
          'void main() {',
          'void main() {\n if (vA.w > 0. && gone() < 0. || vE.y > .02 && grid() < vE.y * .85) discard;',
        );
    };
    m.customProgramCacheKey = () => 'w3enemydepth3';
    return m;
  }
  function inkMat(spec) {
    return new T.ShaderMaterial({
      side: T.BackSide,
      uniforms: {
        ...W.uniforms,
        ...rigUniforms(spec),
        uInk: { value: spec.ink },
        uTint: { value: new T.Color(spec.tint) },
        uMark: W.fig.mark,
        uBig: { value: spec.boss ? 1 : 0 },
        uThick: W.fig.thick,
        uEmber: { value: spec.ember && !spec.veinCol ? 1 : 0 },
      },
      vertexShader: `${W.GLSL}\n${RIG_PARS}\nattribute vec4 aInk; uniform float uInk, uBig, uThick; varying vec3 vInk;
        void main() { vec3 p = position, n = normal; rig(p, n); ${RIG_VAR} vInk = aInk.rgb;
          vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.);
          w.xyz += normalize(mat3(instanceMatrix) * n) * (uInk + max(vPack.x * (.6 + .4 * vPack.y), .7 * uBig * uThick)) * aInk.a * min(1., rigS * 3.);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `${W.GLSL}\n${DISSOLVE}\nvarying vec3 vInk; uniform float uEmber, uMark, uBig; uniform vec3 uTint;
        void main() { if (vA.w > 0. && gone() < 0. || vE.y > .02 && grid() < vE.y * .8) discard;
          vec3 c = vInk * .05 + vec3(.012, .006, .012); c = mix(c, vec3(.012, .035, .085), min(vB.w, 1.) * .7 * (1. - uBig)) + vec3(.5, .05, .0) * uEmber * vC.z * .3;
          c = mix(c, uTint * 1.1 + .06, vPack.x * vPack.y); // in a pack, foes worth aiming at wear a bright line in their own colour
          gl_FragColor = vec4(mix(c, vB.rgb, vA.z * .06), 1. + uMark); }`,
    });
  }

  // ---------- seen through cover ----------
  // Every type is drawn once more into a picture of its own (colour, and the depth of the nearest figure), so
  // limbs and neighbours never add up. One quad then lays that picture over the scene wherever the scene is nearer. It is
  // drawn when only the covers are in the depth buffer (they go first, see cover()): grass, ground, the gate and the
  // enemies themselves come later and so can neither cause a silhouette nor be painted over by one. The scene's depth and
  // alpha stay as they are, for the post passes.
  const SIL = { scene: null, rt: null, quad: null, on: false };
  const COVER = -0.5,
    TALL = 24; // render order of the covers; the least height of a model that counts as one
  function silMat(spec) {
    return new T.ShaderMaterial({
      glslVersion: T.GLSL3,
      blending: T.NoBlending,
      uniforms: {
        ...W.uniforms,
        ...rigUniforms(spec),
        uTint: { value: new T.Color(spec.tint) },
        uH: { value: spec.h },
        uBig: { value: spec.boss ? 1 : 0 },
        uSun: { value: W.sunDir },
      },
      vertexShader: `${W.GLSL}\n${RIG_PARS}\nattribute vec4 aSurf; attribute vec3 color; attribute vec4 iV; varying vec3 vN, vC0; varying vec2 vS, vV;
        void main() { vec3 p = position, n = normal; rig(p, n); ${RIG_VAR} vN = mat3(instanceMatrix) * n; vC0 = color; float iS = mod(floor(iE.y * .5), 64.) / 63.; vS = vec2(iS, aSurf.z);
          vec3 p0 = position, n0 = normal; rigAt(p0, n0, iA.x - iV.w); vV = (projectionMatrix * viewMatrix * vec4((instanceMatrix * vec4(p - p0, 0.)).xyz + iV.xyz, 0.)).xy * .5; // where this point was a frame ago
          gl_Position = iS < .01 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * instanceMatrix * vec4(p, 1.); }`,
      fragmentShader: `layout(location = 0) out vec4 oLook; layout(location = 1) out vec4 oMove; varying vec3 vRest, vN, vC0; varying vec4 vA, vB, vC, vE; varying vec2 vS, vV, vPack; uniform vec3 uTint, uSun; uniform float uH, uTime, uBig;
        void main() { if (vE.y > .02 && fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 120.), 64.), vec2(.06711056, .00583715)))) < vE.y * .8) discard; vec3 n = normalize(vN); float lamp = step(.95, vS.y);
          vec3 c = mix(uTint, vec3(.25, .7, 1.), min(vB.w, 1.) * (.12 + .85 * smoothstep(.62, .2, vRest.y / uH)) * (1. - .5 * vPack.x)); // frost climbs from the feet, as on the body
          c = mix(c, vec3(1., .36, .05), vC.x * .5 * (1. - .6 * vPack.x)); c = mix(c, mix(vec3(1.), vB.rgb, .5), vA.z * .15);
          c *= .66 + .22 * n.y + .3 * pow(1. - clamp(dot(n, vec3(.6124, .5, .6124)), 0., 1.), 2.); // a hint of the form
          c = mix(c, vC0 * (.5 + .75 * max(dot(n, uSun), 0.) + .2 * n.y + .35 * pow(1. - clamp(dot(n, vec3(.6124, .5, .6124)), 0., 1.), 2.)), uBig); // a boss keeps his own paint behind a tower
          c = mix(c, vC0 / max(max(vC0.r, vC0.g), max(vC0.b, .01)), lamp);                         // eyes, orbs and runes stay lit
          oLook = vec4(sqrt(clamp(c, 0., 1.)), vS.x * .49 + lamp * .5); oMove = vec4(vV, 0., 1.); }`,
    });
  }
  function buildSil() {
    SIL.scene = new T.Scene();
    SIL.scene.matrixWorldAutoUpdate = false;
    const rt = (SIL.rt = new T.WebGLRenderTarget(4, 4, {
      count: 2,
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
    }));
    Object.assign(rt.textures[1], { type: T.HalfFloatType, format: T.RGFormat });
    rt.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType);
    const m = new T.ShaderMaterial({
      // in the opaque list, so that its render order puts it among the solid things
      ...PREMUL(),
      transparent: false,
      depthFunc: T.GreaterDepth,
      uniforms: {
        tC: { value: rt.texture },
        tD: { value: rt.depthTexture },
        uR: { value: 2 },
        uRange: { value: 3000 },
        uLv: { value: 1 },
        uBoss: { value: 0 },
        uCell: { value: new T.Vector2() },
      },
      vertexShader:
        'attribute vec3 aRun; uniform vec2 uCell; void main() { gl_Position = vec4((vec2(mix(aRun.x, aRun.y, position.x), aRun.z + position.y)) * uCell - 1., 0., 1.); }',
      fragmentShader: `uniform sampler2D tC, tD; uniform float uR, uRange, uLv, uBoss;
        void main() { ivec2 at = ivec2(gl_FragCoord.xy), hi = textureSize(tC, 0) - 1; vec4 c = texelFetch(tC, at, 0); float d = texelFetch(tD, at, 0).r, in0 = step(.03, c.a), miss = 0., near = 0.; vec4 nc = vec4(0.); float nd = 1.;
          for (int i = 0; i < 12; i++) { float a = float(i) * .5236; ivec2 q = clamp(at + ivec2(round(vec2(cos(a), sin(a)) * uR)), ivec2(0), hi); float qa = texelFetch(tC, q, 0).a, qd = texelFetch(tD, q, 0).r;
            if (qa < .03) miss += 1.; else { near += 1.; miss += .75 * smoothstep(9., 16., (qd - d) * uRange) * in0; if (qd < nd) { nd = qd; nc = texelFetch(tC, q, 0); } } }
          if (in0 + near < .5) discard;
          if (in0 < .5) { c = nc; d = nd; }
          float lamp = step(.5, c.a), fade = min(1., (c.a - .5 * lamp) / .49); vec3 k = c.rgb * c.rgb; float top = max(k.r, max(k.g, k.b));
          vec3 hue = k / max(top, .01); float rim = smoothstep(.04, .36, miss / 12.);
          vec3 fill = mix(k * mix(.72, 1., uBoss), hue * 1.05, lamp), edge = mix(hue, vec3(1.), .16) * 1.15;
          vec4 o = vec4(mix(fill, edge, rim), mix(mix(mix(.74, .94, uBoss), .9, lamp), .95, rim));
          if (in0 < .5) o = vec4(hue * .035, .72 * smoothstep(0., .45, near / 12.)); // the ink line, as on the visible body
          o.a *= fade; gl_FragColor = vec4(o.rgb * uLv * o.a, o.a); gl_FragDepth = d - 2. / uRange; }`,
    });
    // The quad is cut into pieces: runs of cells (CELL pixels a side) that a figure may reach, so the rest of the screen costs nothing.
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = 0;
    const F = W.fig,
      q = (SIL.quad = new T.Mesh(g, m));
    q.frustumCulled = false;
    q.visible = false;
    q.renderOrder = COVER + 0.1;
    W.scene.add(q);
    runs(W.camera, CELL, CELL, 0);
    // Drawn at the start of the scene's own render, so the camera has this frame's sub-pixel offset. Reflections do without.
    W.scene.onBeforeRender = (R, scene, cam, target) => {
      if (!SIL.on || cam !== W.camera || !target || W.part > 1) return;
      cover();
      if (rt.width !== target.width || rt.height !== target.height) rt.setSize(target.width, target.height);
      const a = R.getClearAlpha(),
        u = m.uniforms,
        l = W.uniforms.uSunLit.value;
      R.getClearColor(SIL.clear);
      R.setClearColor(0x000000, 0);
      R.setRenderTarget(rt);
      const mask = cam.layers.mask;
      cam.layers.mask = 1;
      R.render(SIL.scene, cam);
      cam.layers.mask = mask;
      R.setRenderTarget(target);
      R.setClearColor(SIL.clear, a);
      runs(cam, target.width, target.height, Math.max(1.5, W.pxPerUnit * W.pr * 0.95) + 2);
      u.uRange.value = cam.far - cam.near;
      u.uR.value = Math.max(1.5, W.pxPerUnit * W.pr * 0.95);
      u.uBoss.value = SIL.boss ? 1 : 0; // while he is here, whatever stands behind a tower is nearly solid
      u.uLv.value = 0.5 + 0.5 * clamp01((l.r + l.g + l.b) / 7);
      q.visible = true;
      F.tex.value = rt.texture;
      F.vel.value = rt.textures[1];
      F.on.value = 1;
      F.mark.value = 2;
    };
    W.scene.onAfterRender = () => {
      q.visible = false;
      if (!W.part || W.part === 3) F.on.value = F.mark.value = 0; // the later parts of the scene still need the marks
    };
    SIL.clear = new T.Color();
  }
  const CELL = 64,
    NOBODY = [];
  let cells = new Uint8Array(0),
    runData = null;
  // Marks the cells round every figure and joins neighbours in a row. Each figure counts as a ball that holds every pose.
  function runs(cam, w, h, rim) {
    const nx = Math.ceil(w / CELL),
      ny = Math.ceil(h / CELL),
      v = SIL.v || (SIL.v = new T.Vector3()),
      k = w / (cam.right - cam.left),
      g = SIL.quad.geometry;
    if (cells.length !== nx * ny) {
      cells = new Uint8Array(nx * ny);
      runData = null;
    } else cells.fill(0);
    const mark = (r) => {
      const x = ((v.x + 1) / 2) * w,
        y = ((v.y + 1) / 2) * h,
        x1 = Math.min(nx - 1, Math.floor((x + r) / CELL)),
        y1 = Math.min(ny - 1, Math.floor((y + r) / CELL));
      for (let b = Math.max(0, Math.floor((y - r) / CELL)); b <= y1; b++)
        for (let a = Math.max(0, Math.floor((x - r) / CELL)); a <= x1; a++) cells[b * nx + a] = 1;
    };
    for (const f of W.figs || NOBODY) {
      if (!f.sil.visible) continue;
      v.copy(f.ball.center).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
      mark(f.ball.radius * k + rim);
    }
    for (const t in kinds) {
      const q = kinds[t],
        M = q.sil.instanceMatrix.array;
      if (!q.n) continue;
      if (!q.ball) {
        q.geo.near.body.computeBoundingSphere();
        q.ball = q.geo.near.body.boundingSphere.clone();
      }
      for (let i = 0; i < q.n; i++) {
        const o = i * 16,
          s = Math.max(
            Math.hypot(M[o], M[o + 1], M[o + 2]),
            Math.hypot(M[o + 4], M[o + 5], M[o + 6]),
            Math.hypot(M[o + 8], M[o + 9], M[o + 10]),
          ),
          c = q.ball.center;
        v.set(
          M[o] * c.x + M[o + 4] * c.y + M[o + 8] * c.z + M[o + 12],
          M[o + 1] * c.x + M[o + 5] * c.y + M[o + 9] * c.z + M[o + 13],
          M[o + 2] * c.x + M[o + 6] * c.y + M[o + 10] * c.z + M[o + 14],
        )
          .applyMatrix4(cam.matrixWorldInverse)
          .applyMatrix4(cam.projectionMatrix);
        mark(q.ball.radius * s * 1.5 * k + rim);
      }
    }
    if (!runData) {
      runData = new T.InstancedBufferAttribute(new Float32Array(ny * Math.ceil(nx / 2) * 3), 3);
      runData.setUsage(T.DynamicDrawUsage);
      if (g.attributes.aRun) g.dispose();
      g.setAttribute('aRun', runData);
    }
    let n = 0;
    const A = runData.array;
    for (let b = 0; b < ny; b++)
      for (let a = 0; a < nx; a++)
        if (cells[b * nx + a]) {
          const from = a;
          while (a < nx && cells[b * nx + a]) a++;
          A[n * 3] = from;
          A[n * 3 + 1] = a;
          A[n * 3 + 2] = b;
          n++;
        }
    g.instanceCount = n;
    runData.needsUpdate = true;
    SIL.quad.material.uniforms.uCell.value.set((CELL / w) * 2, (CELL / h) * 2);
  }
  // Towers, trees and the keep go into the depth buffer first. Their modules build new meshes at any time, so look each frame.
  function cover() {
    const lm = W.modules.find((m) => m.name === 'landmarks');
    for (const [g, all] of [
      [W.scene.getObjectByName('towers'), true],
      [W.scene.getObjectByName('trees')],
      [lm && lm.S && lm.S.keep],
    ]) {
      if (g)
        for (const o of g.children)
          if (o.isMesh && o.renderOrder === 0 && !o.material.transparent && (all ? o.castShadow : tall(o.geometry)))
            o.renderOrder = COVER;
    }
  }
  function tall(g) {
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox.max.y > TALL;
  }

  // ---------- geometry baking ----------
  // Numbers things in the order they first come: the same key and group, the same number. For up to n keys.
  function numberer(n) {
    let size = 16;
    while (size < n * 2) size *= 2;
    const keys = new Float64Array(size),
      of = new Int32Array(size),
      ids = new Int32Array(size).fill(-1);
    const num = (key, group = 0) => {
      const hi = Math.floor(key / 4294967296),
        lo = key - hi * 4294967296;
      let h = Math.imul(lo ^ Math.imul(hi, 2654435761) ^ Math.imul(group, 668265263), 2246822519);
      h ^= h >>> 15;
      for (let at = h & (size - 1); ; at = (at + 1) & (size - 1)) {
        if (ids[at] < 0) {
          keys[at] = key;
          of[at] = group;
          return (ids[at] = num.size++);
        }
        if (keys[at] === key && of[at] === group) return ids[at];
      }
    };
    num.size = 0;
    return num;
  }
  // Joins equal vertices of one part again (W.merge writes triangles), which cuts the vertex shader work about fourfold.
  function* weld(count, key, src, sizes) {
    const num = numberer(count),
      index = new Uint32Array(count),
      keep = new Uint32Array(count);
    let m = 0;
    yield* W.chunks(count, (i, end) => {
      for (; i < end; i++) {
        const k = key(i);
        if (k === null) continue;
        const known = num.size,
          id = num(k);
        if (id === known) keep[id] = i; // a new one
        index[m++] = id;
      }
    });
    const out = src.map((a, n) => {
      const s = sizes[n],
        o = new Float32Array(num.size * s);
      for (let i = 0; i < num.size; i++) for (let c = 0; c < s; c++) o[i * s + c] = a[keep[i] * s + c];
      return o;
    });
    yield;
    return { index: num.size > 65535 ? index.slice(0, m) : new Uint16Array(index.subarray(0, m)), out };
  }
  // Contact shade between parts, baked into the vertex colours: every part counts as an ellipsoid that darkens the
  // surfaces close to it that face it (under the chin, behind the belt, inside the elbows).
  function* shade(P, N, C, S, part, parts) {
    const l = new T.Vector3();
    const big = parts.filter((o) => o.r > 1.3 && !o.glow).map((o) => Object.assign(o, { far: (o.R + 6) ** 2 * 1.001 }));
    let of = -1,
      near = big; // the parts that can reach this one at all
    for (let i = 0; i < part.length; i++) {
      if (i % 1500 === 1499) yield;
      if (S[i * 4 + 2] > 0.3) continue;
      if (part[i] !== of) {
        of = part[i];
        const a = parts[of];
        near = big.filter((o) => o.id !== of && o.c.distanceTo(a.c) < o.R + 6.1 + a.R * 1.5);
      }
      let k = 1;
      for (const o of near) {
        const dx = o.c.x - P[i * 3],
          dy = o.c.y - P[i * 3 + 1],
          dz = o.c.z - P[i * 3 + 2];
        if (dx * dx + dy * dy + dz * dz > o.far) continue; // the cheap test first
        const D = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (D > o.R + 6) continue;
        const face = (dx * N[i * 3] + dy * N[i * 3 + 1] + dz * N[i * 3 + 2]) / (D || 1);
        if (face < 0.05) continue;
        l.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])
          .applyMatrix4(o.inv)
          .sub(o.lc)
          .divide(o.half);
        const gap = Math.max(0, (l.length() - 1) * o.r),
          reach = Math.min(5, o.r * 0.9);
        if (gap < reach) k *= 1 - 0.62 * (1 - gap / reach) * W.smooth(0.05, 0.6, face);
      }
      k = Math.max(0.34, k);
      C[i * 3] *= k;
      C[i * 3 + 1] *= k * (0.92 + 0.08 * k);
      C[i * 3 + 2] *= k;
    }
  }
  // Both models of a type: { near, far }, each { body, hull }. The joints and their table are the same for both.
  // The far one is made after the first picture, one type at a time (see lighten), so the page does not load longer for it.
  const whole = (g) => {
    let r;
    do r = g.next();
    while (!r.done);
    return r.value;
  };
  // What a model tells its materials. The materials are made (and compiled) before the model is, so they hold these places.
  const TOLD = ['uJ', 'uStep', 'uToe', 'uCore', 'uCoreCol', 'uCoreBy', 'uVein', 'uVeinCol'];
  // Stands in for a model that is not made yet; it is never drawn.
  function blank() {
    const g = new T.BufferGeometry();
    for (const nm of ['position', 'normal', 'color']) g.setAttribute(nm, new T.BufferAttribute(new Float32Array(9), 3));
    return g;
  }
  const wear = (k, { body, hull }) => {
    for (const nm of INST) {
      body.setAttribute(nm, k[nm]);
      hull.setAttribute(nm, k[nm]);
    }
    body.setAttribute('iV', k.iV);
  };
  function* first(type) {
    const k = kinds[type],
      spec = SPEC[type],
      held = TOLD.map((n) => spec[n]),
      near = yield* bakeOne(type, BUILD[type], spec);
    TOLD.forEach((n, i) => {
      held[i].value = spec[n].value;
      spec[n] = held[i];
    });
    wear(k, near);
    k.geo = { near, far: near };
    k.lod = 'near';
    k.mesh.geometry = k.sil.geometry = near.body;
    k.hull.geometry = near.hull;
    k.mesh.userData.unmade = k.hull.userData.unmade = false;
    k.made = true;
  }
  // The first models are made while the title shows, a little each frame. One that is needed sooner is finished at once.
  let firsts = null; // { type, g }
  function makeNow(type) {
    const g = firsts && firsts.type === type ? firsts.g : first(type);
    if (firsts && firsts.type === type) firsts = null;
    whole(g);
  }
  function makeNext() {
    if (!firsts) {
      const type = Object.keys(kinds).find((t) => !kinds[t].made);
      if (!type) return false;
      firsts = { type, g: first(type) };
    }
    const end = performance.now() + 2;
    W.making = true;
    do
      if (firsts.g.next().done) {
        firsts = null;
        break;
      }
    while (performance.now() < end);
    return true;
  }
  let restUntil = 0,
    making = null; // making: { k, g }, the far model in the works
  function lighten() {
    if (making) {
      // a boss takes 50 ms: two of them a frame
      const end = performance.now() + 2,
        { k, g } = making;
      let r;
      do r = g.next();
      while (!r.done && performance.now() < end);
      W.making = true; // nothing else is built in this picture
      if (!r.done) return;
      const far = (k.geo.far = r.value);
      making = null;
      wear(k, far);
      if (k.lod === 'far') k.lod = '';
      return;
    }
    if (makeNext() || restUntil-- > 0) return;
    restUntil = 10;
    for (const type in kinds) {
      const k = kinds[type];
      if (k.light) continue;
      k.light = true;
      // Its numbers go into a copy: the materials hold the uniforms of the first model.
      making = {
        k,
        g: bakeOne(
          type,
          (fig) => {
            const real = T,
              live = { ...SPEC[type] };
            coarse = true;
            T = fewT;
            try {
              (FAR[type] || BUILD[type])(fig);
            } finally {
              T = real;
              coarse = false;
              Object.assign(SPEC[type], live);
            }
          },
          { ...SPEC[type] },
        ),
      };
      return;
    }
  }
  // A generator: it rests between its steps.
  function* bakeOne(type, build, spec) {
    const root = new T.Group(),
      fig = new T.Group();
    root.add(fig);
    build(fig);
    // Longer legs than the figure was drawn with: everything but the legs moves up here, and the legs are stretched at the end.
    const isLeg = (o) => o.userData.rig && o.userData.rig.lift && !o.userData.rig.idle && !o.userData.rig.swing[1],
      longer = spec.longer || 0;
    if (longer) for (const o of fig.children) if (!isLeg(o)) o.position.y += longer;
    root.updateMatrixWorld(true);
    yield;
    const box = new T.Box3().setFromObject(fig, true),
      k = spec.h / box.max.y,
      v = new T.Vector3();
    fig.scale.setScalar(k);
    root.updateMatrixWorld(true);
    // Joint table.
    const joints = [],
      table = new Float32Array(JN * JV * 4);
    root.traverse((o) => {
      if (o.userData.rig) joints.push(o);
    });
    if (joints.length > JN) throw new Error(type + ' has too many joints: ' + joints.length);
    const up = (o) => {
      for (let q = o; q; q = q.parent) if (q.userData.rig) return joints.indexOf(q) + 1;
      return 0;
    };
    let hip = null;
    joints.forEach((o, i) => {
      const r = o.userData.rig,
        at = i * JV * 4;
      v.setFromMatrixPosition(o.matrixWorld);
      const leg = r.lift && !r.idle ? (v.z > 0 ? 1 : -1) : 0;
      if (isLeg(o)) v.y += longer * k;
      if (leg && !hip) hip = { y: v.y, toe: new T.Box3().setFromObject(o, true).max.x - v.x, turns: !!r.swing[1] };
      table.set(
        [
          v.x,
          v.y,
          v.z,
          r.off,
          ...r.swing,
          r.lift * k,
          r.idle,
          r.soft / k,
          up(o.parent),
          r.look,
          ...r.roar,
          leg,
          ...r.cheer,
          r.champ,
          ...r.strike,
          0,
          ...r.by,
        ],
        at,
      );
    });
    spec.uJ = { value: table };
    // The step: how far the foot reaches, the share of the time it stands, how high it lifts, the height of its ankle. A foot that
    // stands must go back as fast as the body goes forward, so the length of the step sets how fast the legs move (turn).
    const [reach, stand, high, ankle] = spec.stride || [0.62, 0.55, 0.3, 0.4],
      y = hip ? hip.y : 1;
    spec.uStep = { value: new T.Vector4(reach * y, stand, high * y, ankle * y) };
    spec.uToe = { value: hip ? hip.toe * 0.8 : 0 };
    if (hip && !hip.turns) spec.turn = (PI * stand) / (reach * y);
    const c = spec.core;
    spec.uCore = {
      value: c ? new T.Vector4(c[0] * k, (c[1] + longer) * k, c[2] * k, c[3] * k) : new T.Vector4(0, -999, 0, 1),
    };
    spec.uCoreCol = { value: new T.Color(c ? c[4] : 0) };
    spec.uCoreBy = { value: new T.Vector4(...(spec.coreBy || [1, 1, 1, 1])) };
    spec.uVein = { value: new T.Vector4(...(spec.vein || [1, 1, 1, 1])) };
    spec.uVeinCol = { value: new T.Vector3(...(spec.veinCol || [2.6, 0.42, 0.03])) };
    // Of every corner: its joint, its part, and how thick its ink line is. Numbers in one block, grown by doubling: as lists they
    // left 70 MB behind in the first fight.
    let joint = new Uint8Array(32768),
      part = new Uint16Array(32768),
      ink = new Float32Array(32768),
      filled = 0;
    const parts = [];
    const roomier = (a, n) => {
      const b = new a.constructor(Math.max(n, a.length * 2));
      b.set(a);
      return b;
    };
    let id = 0;
    yield;
    const geo = yield* W.mergeWork(root, {
      flat: false,
      tag: (o, n) => {
        const to = filled + n;
        if (to > joint.length) {
          joint = roomier(joint, to);
          part = roomier(part, to);
          ink = roomier(ink, to);
        }
        joint.fill(up(o), filled, to);
        part.fill(id, filled, to);
        ink.fill(o.userData.ink, filled, to);
        filled = to;
        o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox,
          half = b.getSize(new T.Vector3()).multiplyScalar(0.5),
          sc = new T.Vector3().setFromMatrixScale(o.matrixWorld),
          lc = b.getCenter(new T.Vector3()),
          w = half.clone().multiply(sc);
        half.clampScalar(0.05, 1e9);
        parts.push({
          id,
          lc,
          half,
          inv: o.matrixWorld.clone().invert(),
          c: lc.clone().applyMatrix4(o.matrixWorld),
          r: Math.min(w.x, w.y, w.z),
          R: Math.max(w.x, w.y, w.z) * 1.2,
          glow: o.material.userData.surf[2] > 0.3,
        });
        id++;
      },
    });
    joint = joint.subarray(0, filled);
    part = part.subarray(0, filled);
    ink = ink.subarray(0, filled);
    yield;
    const A = geo.attributes,
      P = A.position.array,
      N = A.normal.array,
      C = A.color.array,
      S = A.aSurf.array,
      n = part.length,
      q = (x) => Math.round(x * 200);
    const mk = (r, names) => {
      const g = new T.BufferGeometry();
      names.forEach(([nm, sz], i) => {
        if (nm) g.setAttribute(nm, new T.BufferAttribute(r.out[i], sz));
      });
      g.setIndex(new T.BufferAttribute(r.index, 1));
      return g;
    };
    // Corner number per vertex: same part, same place. Numbers as keys (16 bits per axis) are far quicker than text.
    const corner = new Int32Array(n),
      num = numberer(n);
    yield* W.chunks(n, (i, end) => {
      for (; i < end; i++)
        corner[i] = num(
          ((q(P[i * 3]) + 32768) * 65536 + q(P[i * 3 + 1]) + 32768) * 65536 + q(P[i * 3 + 2]) + 32768,
          part[i],
        );
    });
    const corners = num.size;
    yield;
    const wb = yield* weld(
      n,
      (i) => ((corner[i] * 512 + q(N[i * 3]) + 200) * 512 + q(N[i * 3 + 1]) + 200) * 512 + q(N[i * 3 + 2]) + 200,
      [P, N, C, S, joint, part],
      [3, 3, 3, 4, 1, 1],
    );
    yield;
    yield* shade(wb.out[0], wb.out[1], wb.out[2], wb.out[3], wb.out[5], parts);
    const body = mk(wb, [
      ['position', 3],
      ['normal', 3],
      ['color', 3],
      ['aSurf', 4],
      ['aJoint', 1],
      [null, 1],
    ]);
    yield;
    // The hull pushes along normals averaged per corner, so it never splits at hard edges.
    const sum = new Float64Array(corners * 3),
      SN = new Float32Array(n * 3),
      IC = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) for (let c2 = 0; c2 < 3; c2++) sum[corner[i] * 3 + c2] += N[i * 3 + c2];
    yield* W.chunks(n, (i, end) => {
      for (; i < end; i++) {
        const a = corner[i] * 3,
          l = Math.sqrt(sum[a] * sum[a] + sum[a + 1] * sum[a + 1] + sum[a + 2] * sum[a + 2]) || 1;
        for (let c2 = 0; c2 < 3; c2++) {
          SN[i * 3 + c2] = sum[a + c2] / l;
          IC[i * 4 + c2] = C[i * 3 + c2];
        }
        IC[i * 4 + 3] = ink[i];
      }
    });
    const hull = mk(yield* weld(n, (i) => (ink[i] ? corner[i] : null), [P, SN, IC, joint], [3, 3, 4, 1]), [
      ['position', 3],
      ['normal', 3],
      ['aInk', 4],
      ['aJoint', 1],
    ]);
    geo.dispose();
    if (longer)
      for (const g of [body, hull]) {
        const at = g.attributes.position,
          of = g.attributes.aJoint,
          low = spec.uStep.value.w;
        for (let i = 0; i < at.count; i++) {
          const o = joints[of.getX(i) - 1];
          if (o && isLeg(o)) at.setY(i, at.getY(i) + longer * k * clamp01((at.getY(i) - low) / (y - longer * k - low)));
        }
      }
    return { body, hull };
  }

  // ---------- instance buffers ----------
  const dyn = (n, sz) => {
    const a = new T.InstancedBufferAttribute(new Float32Array(n * sz), sz);
    a.setUsage(T.DynamicDrawUsage);
    return a;
  };
  const kinds = {},
    INST = ['iA', 'iB', 'iC', 'iD', 'iE'];
  function grow(k, cap) {
    if (k.mesh) {
      W.scene.remove(k.mesh, k.hull);
      k.mesh.dispose();
      k.hull.dispose();
    }
    k.cap = cap;
    for (const nm of INST) {
      k[nm] = dyn(cap, 4);
      for (const g of [k.geo.near, k.geo.far]) {
        g.body.setAttribute(nm, k[nm]);
        g.hull.setAttribute(nm, k[nm]);
      }
    }
    k.iV = dyn(cap, 4);
    k.geo.near.body.setAttribute('iV', k.iV);
    k.geo.far.body.setAttribute('iV', k.iV); // move in the world and in the walk since the last frame, for the temporal smoothing
    const G = k.geo[k.lod || 'near'];
    k.mesh = new T.InstancedMesh(G.body, k.mat, cap);
    k.hull = new T.InstancedMesh(G.hull, k.ink, cap);
    k.hull.instanceMatrix = k.mesh.instanceMatrix;
    k.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    k.mesh.customDepthMaterial = k.depth;
    k.mesh.receiveShadow = true;
    k.mesh.castShadow = !k.noShadow;
    k.mesh.frustumCulled = k.hull.frustumCulled = false;
    k.mesh.userData.unmade = k.hull.userData.unmade = !k.made; // see warmStep in core.js
    k.mesh.userData.foe = k.hull.userData.foe = true; // drawn in the last part of the scene, see inParts in core.js
    W.scene.add(k.mesh, k.hull);
    if (k.sil) {
      SIL.scene.remove(k.sil);
      k.sil.dispose();
    }
    k.sil = new T.InstancedMesh(G.body, k.see, cap);
    k.sil.instanceMatrix = k.mesh.instanceMatrix;
    k.sil.frustumCulled = false;
    SIL.scene.add(k.sil);
  }
  // Small extra layers: { mesh, n }, filled through put().
  function layer(geo, mat, attrs, cap, order) {
    const l = { n: 0, cap, at: {} };
    for (const [nm, sz] of attrs) geo.setAttribute(nm, (l.at[nm] = dyn(cap, sz)));
    l.mesh = new T.InstancedMesh(geo, mat, cap);
    l.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    l.mesh.frustumCulled = false;
    l.mesh.renderOrder = order;
    W.scene.add(l.mesh);
    return l;
  }
  let decals, bubbles, stars, puffs, ices, halos, streaks, chunks, vines, mounds, bands, glow, d, uDust;
  const PREMUL = () => ({
    transparent: true,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
  });
  // Dust, embers and shield bubbles turn thin over bodies while many hits land together (see W.fig in core.js).
  const OWN =
    'uniform sampler2D uFig; uniform float uFigOn, uThick; float own() { return uFigOn * uThick > .01 && texelFetch(uFig, ivec2(gl_FragCoord.xy), 0).a > 0. ? 1. - .75 * uThick : 1.; }';
  function buildLayers() {
    const own = { uFig: W.fig.tex, uFigOn: W.fig.on, uThick: W.fig.thick };
    // Ground decals, premultiplied, dA = kind, strength, age or phase, yaw. Kinds: 0 contact shadow, 1 healing ring,
    // 2 ember menace, 3 burning footprint, 4 shock ring, 5 ice sheet,
    // 6 scorched ground, 7 splash of tar, 8 standard-bearer's ring, 9 turned earth, 10 foam left by a wave, 11 warm lantern light, 12 cracked frost.
    const g = new T.PlaneGeometry(2, 2);
    g.rotateX(-Math.PI / 2);
    decals = layer(
      g,
      new T.ShaderMaterial({
        uniforms: W.uniforms,
        ...PREMUL(),
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -14000,
        vertexShader:
          'attribute vec4 dA; varying vec2 vP; varying vec4 vD; void main() { float c = cos(dA.w), s = sin(dA.w); vP = vec2(position.x * c - position.z * s, position.x * s + position.z * c); vD = dA; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} varying vec2 vP; varying vec4 vD;
        void main() { float r = length(vP); if (r > 1.) discard; vec4 c;
          if (vD.x < .5) c = vec4(vec3(.012, .006, .03), 1.) * smoothstep(1., .15, r) * vD.y;
          else if (vD.x < 1.5) { float p = fract(vD.z), e = r - p * .95; float ring = smoothstep(.12, 0., abs(e)) * (1. - p) * 1.1; c = vec4(vec3(.16, 1., .3) * (ring + .3 * pow(1. - r, 1.6)) * smoothstep(1., .85, r) * vD.y, 0.); }
          else if (vD.x < 2.5) { float a = atan(vP.y, vP.x), n = w3noise(vec2(a * 2.4, r * 3. - uTime * .9)) * .6 + w3noise(vP * 5. + uTime * .3) * .4; c = vec4(vec3(1.5, .3, .04) * pow(1. - r, 1.5) * (.35 + n * 1.1) * vD.y, 0.); }
          else if (vD.x < 3.5) { // three clawed toes and a heel, burning out to char
            float u = vD.z, f = length((vP - vec2(-.2, 0.)) * vec2(1.5, 2.1)); for (int i = -1; i < 2; i++) { vec2 q = vP - vec2(.34 - .1 * abs(float(i)), float(i) * .34); f = min(f, length(q * vec2(2.2, 5.6))); }
            float n = w3noise(vP * 6. + vD.w * 7.), k = smoothstep(1., .7, f + (n - .5) * .3), fl = w3noise(vP * 7. - vec2(uTime * 1.6, 0.)), hot = k * smoothstep(u * 1.3 - .35, u * 1.3, 1.1 - f * .45 - .3 * n);
            c = vec4(vec3(.02, .008, .01), 1.) * k * .85 * (1. - u * u * u) + vec4(mix(vec3(1.3, .11, .01), vec3(3., .95, .1), smoothstep(.35, .9, fl)) * hot * (1. - u * u), 0.) + vec4(vec3(1., .2, .02) * exp(-r * r * 5.) * .55 * (1. - u) * (1. - u) * smoothstep(1., .7, r), 0.); c *= vD.y; }
          else if (vD.x < 4.5) { float u = vD.z, a = atan(vP.y, vP.x), n = w3noise(vP * 6. + vD.w), e = r - .92 * (1. - (1. - u) * (1. - u)); float ring = smoothstep(.015, 0., e) * smoothstep(-.17, 0., e) * smoothstep(.12, .6, n + .25 * (1. - u));
            c = vec4(mix(vec3(.9, .1, .01), vec3(2.6, .9, .14), pow(ring, 3.)) * ring * (1. - u) * (1. - u), ring * .45 * (1. - u)) * vD.y; }
          else if (vD.x > 6.5 && vD.x < 7.5) { float a = atan(vP.y, vP.x), n = w3noise(vec2(a * 2.2 + 9., vD.w * 5.)) * .6 + w3noise(vP * 3. + vD.w) * .4, e = r / (.42 + .55 * n), k = smoothstep(1., .9, e) * smoothstep(0., .05, vD.z) * (1. - smoothstep(.55, 1., vD.z)); // tar
            float sh = smoothstep(.12, .0, abs(e - .72)) * smoothstep(-.2, .9, -vP.y - vP.x); c = vec4(vec3(.022, .008, .035) + vec3(.6, .45, .8) * sh * .5, 1.) * k * .92 * vD.y; }
          else if (vD.x > 7.5 && vD.x < 8.5) { float a = atan(vP.y, vP.x) / 6.28318, tk = abs(fract(a * 24. + uTime * .05) - .5), sw = fract(vD.z), e = abs(r - .9), f = abs(r - sw); // the standard's reach
            c = vec4(vec3(1.5, .62, .16) * (smoothstep(.022, .0, e) * .9 + smoothstep(.05, .03, abs(r - .815)) * smoothstep(.3, .2, tk) * .55 + smoothstep(.1, .0, f) * .22 * (1. - sw) + .035) * vD.y, 0.); }
          else if (vD.x > 8.5 && vD.x < 9.5) { float n = w3fbm(vP * 3. + vD.w * 3.), k = smoothstep(.95, .45, r + (n - .45) * .8) * (1. - smoothstep(.5, 1., vD.z)); c = vec4(mix(vec3(.05, .022, .01), vec3(.2, .1, .05), smoothstep(.4, .7, n)), 1.) * k * .85 * vD.y; }
          else if (vD.x > 9.5 && vD.x < 10.5) { float n = w3noise(vP * 4. + vD.w * 5. + vec2(uTime * .5, 0.)), l = smoothstep(.09, .0, abs(n - .5)), k = smoothstep(1., .55, r) * (1. - vD.z) * smoothstep(0., .06, vD.z); c = vec4(vec3(.03, .12, .17) * .5 + vec3(.75, .92, 1.) * l * .8, .42 + .45 * l) * k * vD.y; }
          else if (vD.x > 10.5 && vD.x < 11.5) { float f = pow(1. - r, 1.7); c = vec4(vec3(2., 1.15, .42) * f * (.85 + .15 * w3noise(vP * 4. + uTime)) * vD.y, 0.); }
          else if (vD.x > 11.5) { float a = atan(vP.y, vP.x), cr = abs(w3noise(vec2(a * 4. + vD.w, r * 1.5)) - .5), k = smoothstep(1., .4, r + (w3noise(vP * 5. + vD.w) - .5) * .5) * (1. - smoothstep(.6, 1., vD.z)); c = vec4(mix(vec3(.28, .55, .8), vec3(1., 1.1, 1.2), smoothstep(.07, .0, cr)), 1.) * k * .7 * vD.y; }
          else if (vD.x > 5.5) { float u = vD.z, n = w3fbm(vP * 3.4 + 3.), k = smoothstep(.95, .35, r + (n - .45) * .9) * smoothstep(0., .04, u) * (1. - smoothstep(.6, 1., u)), cr = abs(w3noise(vP * 6. + 9.) - .5); // where the demon fell
            c = vec4(vec3(.02, .01, .012), 1.) * k * .8 + vec4(mix(vec3(1.4, .14, .01), vec3(3., 1., .12), w3noise(vP * 9. + uTime * .7)) * smoothstep(.07, .0, cr) * k * (1. - smoothstep(.1, .8, u)), 0.); }
          else { float a = atan(vP.y, vP.x), n = w3noise(vec2(a * 3. + vD.w, r * 2.)), k = smoothstep(.95, .7, r + (n - .5) * .5), cr = abs(w3noise(vP * 3.2 + vD.w * 5.) - .5);
            c = vec4(mix(vec3(.2, .5, .78), vec3(.85, 1., 1.1), smoothstep(.06, .0, cr) * .8 + .35 * n), 1.) * k * vD.y * .72; }
          gl_FragColor = c; }`,
      }),
      [['dA', 4]],
      600,
      1,
    );
    // Shield: only the rim shows, so the knight stays clear; a hit sends a patch of hexagons across it.
    bubbles = layer(
      new T.SphereGeometry(1, 48, 32),
      new T.ShaderMaterial({
        uniforms: { ...W.uniforms, ...own },
        ...PREMUL(),
        vertexShader:
          'attribute vec4 dA; varying vec3 vN, vQ; varying vec4 vD; void main() { vQ = position; vD = dA; mat3 m = mat3(instanceMatrix); vN = normalize(m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])))); gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} ${OWN} varying vec3 vN, vQ; varying vec4 vD;
        vec3 hx(vec2 p) { vec2 s = vec2(1.732, 1.), h = s * .5, a = mod(p, s) - h, b = mod(p - h, s) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b, id = p - g; g = abs(g); return vec3(id, .5 - max(g.y, g.x * .866 + g.y * .5)); }
        void main() { float nv = clamp(dot(normalize(vN), vec3(.6124, .5, .6124)), 0., 1.), f = 1. - nv, rim = pow(f, 3.6);
          vec3 h = hx(vec2(atan(vQ.z, vQ.x) * 3.86, vQ.y * 4.2)); float id = w3hash(h.xy * 3.1 + 7.), edge = smoothstep(.07, .02, h.z);
          float a = vD.w * 6.283, t = 1. - vD.y; vec3 at = normalize(vec3(.75 + .3 * cos(a), .25 + .5 * sin(a * 1.7), .75 - .3 * cos(a))); float away = distance(vQ, at);
          float wave = smoothstep(.4, .0, abs(away - t * 1.5)) * vD.y, cell = wave * (edge * 1.5 + step(.55, id) * .5);
          float tw = pow(max(0., sin(uTime * 1.3 + id * 40.)), 30.) * smoothstep(.35, .8, f);
          vec3 c = vec3(.08, .42, 1.15) * rim * (1.15 + .5 * vD.y) + vec3(.3, .72, 1.4) * (cell + tw * .35 + edge * rim * .5) + vec3(.7, .9, 1.) * pow(max(dot(normalize(vN), normalize(vec3(-.1, .8, .6))), 0.), 90.) * .7;
          gl_FragColor = vec4(c * (.5 + .5 * vD.x), rim * .4) * vD.z * own(); }`,
      }),
      [['dA', 4]],
      64,
      3,
    );
    // Billboards: dA = kind, age 0..1, seed, strength. Kinds: 0 smoke, 1 ember, 2 dust, 3 breath mist,
    // 4 poison bubble, 5 healing glint, 6 golden mote, 7 water, 8 hex spark, 9 shred of night.
    uDust = { value: new T.Color(0xb89a70) };
    puffs = layer(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms: { ...W.uniforms, uDust, ...own },
        ...PREMUL(),
        vertexShader:
          'attribute vec4 dA; varying vec2 vP; varying vec4 vD; void main() { vP = position.xy; vD = dA; vec4 c = viewMatrix * instanceMatrix * vec4(0., 0., 0., 1.); float s = length(instanceMatrix[0].xyz); c.xy += position.xy * s; if (dA.x > 1.5) c.z += s * 1.8; /* clear of the ground */ gl_Position = projectionMatrix * c; }',
        fragmentShader: `${W.GLSL} varying vec2 vP; varying vec4 vD; uniform vec3 uDust; ${OWN}
        void main() { float r = length(vP); if (r > 1.) discard; float u = vD.y;
          if (vD.x > .5 && vD.x < 1.5) { gl_FragColor = vec4(mix(vec3(4., 2.2, .7), vec3(2., .3, .05), u) * pow(1. - r, 1.6) * (1. - u) * vD.w * own(), 0.); return; }
          if (vD.x > 3.5 && vD.x < 4.5) { float k = smoothstep(.2, .02, abs(r - .74)) + smoothstep(.3, .0, length(vP - vec2(-.3, .34))) * 1.4 + .18; k *= smoothstep(0., .15, u) * (1. - smoothstep(.82, .9, u)) * vD.w * own(); gl_FragColor = vec4(vec3(.42, 1.35, .12) * k, k * .35); return; }
          if (vD.x > 4.5 && vD.x < 8.5) { float g = vD.x < 5.5 ? max(0., 1. - r - abs(vP.x * vP.y) * 26.) + .55 * exp(-r * r * 26.) : pow(1. - r, 1.6), a = g * smoothstep(0., .12, u) * (1. - u) * vD.w * own();
            if (vD.x > 6.5 && vD.x < 7.5) { a = smoothstep(.85, .35, r) * (1. - u * u) * vD.w * own(); gl_FragColor = vec4(mix(vec3(.3, .68, .9), vec3(1.2, 1.3, 1.35), smoothstep(-.3, .7, vP.y - vP.x * .5)) * a, a * .9); return; }
            gl_FragColor = vec4((vD.x < 5.5 ? vec3(.5, 2.6, .8) : vD.x < 6.5 ? mix(vec3(4., 2.5, 1.), vec3(2.2, .95, .25), u) : mix(vec3(2.4, .7, 3.8), vec3(.7, .1, 1.6), u)) * a, 0.); return; }
          float n = w3fbm(vP * 1.7 + vD.z * 17. + vec2(0., -u * 1.6)), a = smoothstep(1., .15, r + (n - .45) * 1.1) * smoothstep(0., .18, u) * (1. - u) * vD.w * own(), lit = smoothstep(-.5, .8, vP.y - vP.x * .5);
          vec3 c = vD.x < .5 ? mix(vec3(.75, .2, .05), vec3(.05, .035, .05), smoothstep(.0, .3, u)) + vec3(.09, .07, .08) * lit * n : vD.x < 2.5 ? uDust * (.45 + .6 * lit) : vD.x > 8.5 ? mix(vec3(.02, .014, .06), vec3(.16, .1, .5), lit * n * 1.4) : vec3(.62, .78, .95) * (.7 + .4 * lit);
          gl_FragColor = vec4(c * a, a); }`,
      }),
      [['dA', 4]],
      1800,
      4,
    );
    stars = layer(
      new T.OctahedronGeometry(1),
      new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.7, 0.35) }),
      [],
      96,
      0,
    );
    // Ice that grips the feet of the frozen: a ring of leaning shards.
    const ig = new T.Group();
    for (let i = 0; i < 9; i++) {
      const a = i * 2.399,
        r = 0.55 + 0.3 * W.hash2(i, 4),
        h = 0.45 + 0.75 * W.hash2(i, 9),
        m = new T.Mesh(
          new T.ConeGeometry(0.2 + 0.1 * W.hash2(i, 2), h, 5, 1),
          W.mat(i % 3 ? 0x8fd0ff : 0xe2f6ff, 0.12, 0, i % 3 ? 0.22 : 0.4, 0),
        );
      m.position.set(Math.cos(a) * r, h * 0.36, Math.sin(a) * r);
      m.rotation.set(Math.sin(a) * 0.5, i, -Math.cos(a) * 0.5);
      ig.add(m);
    }
    ices = layer(W.merge(ig), W.mergedMat({ snow: 0.3 }), [], 160, 0);
    ices.mesh.castShadow = true;
    buildMore();
    // A boss lights the road and his neighbours. The light always exists, so no shader is ever rebuilt for it.
    glow = new T.PointLight(0xff6a20, 0, 210, 1.5);
    W.scene.add(glow);
  }
  // Rings in the air, streaks of wind, flying pieces, vines, molehills and iron bands.
  function buildMore() {
    // dA = kind, strength, phase, yaw. Kinds: 0 ward runes, 1 hush, 2 a spell gathering.
    const g = new T.PlaneGeometry(2, 2);
    g.rotateX(-Math.PI / 2);
    halos = layer(
      g,
      new T.ShaderMaterial({
        uniforms: W.uniforms,
        ...PREMUL(),
        side: T.DoubleSide,
        vertexShader:
          'attribute vec4 dA; varying vec2 vP; varying vec4 vD; void main() { float c = cos(dA.w), s = sin(dA.w); vP = vec2(position.x * c - position.z * s, position.x * s + position.z * c); vD = dA; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} varying vec2 vP; varying vec4 vD;
        void main() { float r = length(vP); if (r > 1.) discard; float a = atan(vP.y, vP.x) / 6.28318; vec4 c;
          if (vD.x < .5) { float cell = fract(a * 12.), id = floor(a * 12.), v = (r - .72) / .2, h = w3hash(vec2(id, 3.)); vec2 q = vec2((cell - .5) * 2.2, v * 2. - 1.); // twelve runes between two lines
            float ink = v > 0. && v < 1. ? max(smoothstep(.16, .06, abs(q.x + (h - .5) * .5)), max(smoothstep(.16, .06, abs(q.y - q.x * (h > .5 ? .9 : -.9) - .2)), smoothstep(.16, .06, abs(q.y + q.x * (h > .3 ? .7 : -1.2) + .3)))) * step(abs(q.x), .62) * step(abs(q.y), .8) : 0.;
            float ln = smoothstep(.028, .008, abs(r - .7)) + smoothstep(.035, .01, abs(r - .95)); c = vec4(vec3(.55, .75, 2.4) * (ink * 1.25 + ln * .9) + vec3(.06, .1, .4) * step(.7, r), .30 * step(.7, r) * step(r, .96)) * vD.y; }
          else if (vD.x < 1.5) { float n = w3noise(vec2(a * 12.566, uTime * 1.3 + vD.z)); c = vec4(vec3(.5, .1, .85) * smoothstep(.3, .0, abs(r - .74 - (n - .5) * .16)) * vD.y, .12 * vD.y); }
          else { float p = 1. - fract(vD.z), n = w3noise(vec2(a * 18.85, r * 3. - uTime * 2.)); c = vec4(vec3(2., 1.25, .5) * (smoothstep(.07, .0, abs(r - p)) * (1. - p) * 1.4 + smoothstep(.55, .9, n) * .4 * smoothstep(1., .3, r)) * vD.y, 0.); }
          gl_FragColor = c; }`,
      }),
      [['dA', 4]],
      160,
      3,
    );
    // A streak runs from its place along (dA.x, dA.y, dA.z) and is dW wide: air torn by something quick. dA.w: strength, below 0 violet.
    streaks = layer(
      new T.PlaneGeometry(1, 1),
      new T.ShaderMaterial({
        uniforms: W.uniforms,
        ...PREMUL(),
        side: T.DoubleSide,
        vertexShader: `attribute vec4 dA; varying vec2 vP; varying float vK; void main() { vP = uv; vK = dA.w; vec4 a = viewMatrix * instanceMatrix * vec4(0., 0., 0., 1.), b = viewMatrix * vec4(instanceMatrix[3].xyz + dA.xyz, 1.);
        vec2 t = normalize(b.xy - a.xy + 1e-4); vec4 p = mix(a, b, uv.x); p.xy += vec2(-t.y, t.x) * (uv.y - .5) * length(instanceMatrix[0].xyz); gl_Position = projectionMatrix * p; }`,
        fragmentShader: `varying vec2 vP; varying float vK; void main() { float a = smoothstep(.5, .05, abs(vP.y - .5)) * (1. - vP.x) * smoothstep(0., .06, vP.x) * abs(vK); gl_FragColor = vec4((vK > 0. ? vec3(1.05, 1.12, 1.1) : vec3(.5, .25, 1.1)) * a, a * .55); }`,
      }),
      [['dA', 4]],
      420,
      4,
    );
    // Flying pieces: one knobbly stone, stretched into shards, plates, splinters and clods. dA = colour, glow.
    const cg = new T.IcosahedronGeometry(1, 0),
      cp = cg.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const k = 0.78 + 0.4 * W.hash2(Math.round(cp.getX(i) * 9), Math.round(cp.getY(i) * 7 + cp.getZ(i) * 13));
      cp.setXYZ(i, cp.getX(i) * k, cp.getY(i) * k, cp.getZ(i) * k);
    }
    cg.computeVertexNormals();
    chunks = layer(
      cg,
      W.patch(new T.MeshStandardMaterial({ roughness: 0.5, metalness: 0.05 }), {
        key: 'foechunk',
        vertPars: 'attribute vec4 dA; varying vec4 vD;',
        vert: 'vD = dA;',
        fragPars: 'varying vec4 vD;',
        frag: 'diffuseColor.rgb = vD.rgb;',
        emissive: 'totalEmissiveRadiance += vD.rgb * (.12 + max(vD.a, 0.));',
      }),
      [['dA', 4]],
      420,
      0,
    );
    chunks.mesh.castShadow = true;
    // Briars that hold a foe: coiling stems with thorns, leaves and a flower or two.
    const vg = new T.Group(),
      stem = M(0x3f8a2c, 0.75),
      dark = M(0x24591f, 0.8),
      leaf = M(0x86d84a, 0.6, 0, 0.12),
      rose = M(0xff6fa8, 0.5, 0, 0.35),
      thorn = M(0xf0e2b0, 0.5);
    for (let i = 0; i < 5; i++) {
      const a0 = i * PI * 0.4,
        pts = [],
        hi = 0.62 + 0.3 * W.hash2(i, 3),
        at = (u) => {
          const a = a0 + u * 3.3,
            w = 1.12 - 0.5 * u;
          return [Math.cos(a) * w, -0.08 + hi * u + 0.12 * Math.sin(u * 9 + i), Math.sin(a) * w];
        };
      for (let q = 0; q <= 6; q++) pts.push(at(q / 6));
      tube(vg, pts, [0.13, 0.12, 0.09, 0.02], i & 1 ? dark : stem, { n: 11, rad: 7 });
      for (let q = 1; q < 6; q++) {
        const p = at(q / 6 + 0.05),
          a = a0 + q * 0.55;
        if (q % 2)
          spike(vg, 0.045, 0.2, thorn, p[0] * 1.08, p[1] + 0.06, p[2] * 1.08, {
            rot: [Math.sin(a) * 1.2, 0, -Math.cos(a) * 1.2],
          });
        else
          ball(vg, 0.13, leaf, p[0] * 1.1, p[1] + 0.08, p[2] * 1.1, {
            s: [1.3, 0.3, 0.8],
            rot: [0.4, -a, 0.5],
            seg: 8,
            seg2: 5,
          });
      }
      if (i % 2) {
        const p = at(0.85);
        ball(vg, 0.12, rose, p[0], p[1] + 0.05, p[2], { seg: 9, seg2: 6 });
        ball(vg, 0.06, M(0xffd86a, 0.5, 0, 0.6), p[0] * 1.1, p[1] + 0.12, p[2] * 1.1, { seg: 6, seg2: 5 });
      }
    }
    vines = layer(W.merge(vg, { flat: false }), W.mergedMat({ snow: 0.3 }), [], 160, 0);
    vines.mesh.castShadow = true;
    // The burrower's molehill: heaped clods round a cracked crown.
    const mg = new T.Group(),
      soil = [M(0x6e4526, 0.95), M(0x57341c, 0.95), M(0x8a5a34, 0.95)];
    ball(mg, 1, soil[1], 0, -0.42, 0, { s: [1, 0.92, 0.86], seg: 18, seg2: 10 });
    for (let i = 0; i < 30; i++) {
      const a = i * 2.399,
        w = 0.16 + 0.88 * Math.sqrt(i / 30),
        k = 0.13 + 0.13 * W.hash2(i, 5),
        m = new T.Mesh(new T.DodecahedronGeometry(k), soil[i % 3]);
      m.position.set(Math.cos(a) * w, Math.sqrt(Math.max(0, 1 - w * w)) * 0.5 + 0.02, Math.sin(a) * w * 0.88);
      m.rotation.set(i, i * 2, 0);
      mg.add(m);
    }
    mounds = layer(W.merge(mg), W.mergedMat({ snow: 0.3 }), [], 64, 0);
    mounds.mesh.castShadow = true;
    // Stout foes wear a riveted iron band.
    const bg = new T.Group(),
      iron = steel(0x59606e),
      brass = steel(0xf2b23a);
    lathe(
      bg,
      [
        [0.98, -0.2],
        [1.06, -0.17],
        [1.08, 0.17],
        [0.98, 0.2],
        [0.9, 0],
        [0.98, -0.2],
      ],
      iron,
      0,
      0,
      0,
      { hard: 1, seg: 36 },
    );
    for (const y of [-0.2, 0.2]) ringG(bg, 1.03, 0.05, brass, 0, y, 0, { rot: [PI / 2, 0, 0] });
    for (let i = 0; i < 10; i++) {
      const a = (i * PI) / 5;
      ball(bg, 0.085, brass, Math.cos(a) * 1.08, 0, Math.sin(a) * 1.08, { seg: 8, seg2: 6 });
    }
    bands = layer(W.merge(bg, { flat: false }), W.mergedMat({ snow: 0.3 }), [], 96, 0);
    bands.mesh.castShadow = true;
  }
  function put(l, x, y, z, sx, sy, sz, a, b, c, e, yaw = 0) {
    if (l.n >= l.cap) return;
    d.position.set(x, y, z);
    d.rotation.set(0, yaw, 0);
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    d.matrix.toArray(l.mesh.instanceMatrix.array, l.n * 16);
    if (l.at.dA) {
      const q = l.at.dA.array,
        i = l.n * 4;
      q[i] = a;
      q[i + 1] = b;
      q[i + 2] = c;
      q[i + 3] = e;
    }
    l.n++;
  }
  function flush(l) {
    l.mesh.count = l.n;
    l.mesh.visible = l.n > 0;
    if (l.n) {
      l.mesh.instanceMatrix.needsUpdate = true;
      for (const k in l.at) l.at[k].needsUpdate = true;
    }
    l.n = 0;
  }

  // ---------- things that outlive a step: dust, embers, breath, ground marks (ring buffers, no allocation) ----------
  const SMOKE = 0,
    EMBER = 1,
    DUST = 2,
    MIST = 3,
    BUBBLE = 4,
    GLINT = 5,
    GOLD = 6,
    WATERDROP = 7,
    HEX = 8,
    SHRED = 9; // bits
  const PRINT = 3,
    SHOCK = 4,
    SCORCH = 6,
    SPLAT = 7,
    REACH = 8,
    EARTH = 9,
    FOAM = 10,
    LAMP = 11,
    FROST = 12; // ground marks
  const RISE = [0, 9, 0, 0, 11, 9, 12, 0, 7, 4],
    FALL = [0, 0, 0, 0, 0, 0, 0, 190, 0, 0],
    FLOATY = [0, 1, 0, 0, 0.7, 1, 1.4, 0, 1, 1.6];
  const ring = (n, f) => ({ i: 0, list: Array.from({ length: n }, f) });
  const bits = ring(1300, () => ({
    at: -1,
    ms: 1,
    k: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    r0: 1,
    r1: 1,
    a: 1,
    sd: 0,
  }));
  const pieces = ring(380, () => ({
    at: -1,
    ms: 1,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    wx: 0,
    wy: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    c: null,
    glow: 0,
  }));
  const marks = ring(120, () => ({ at: -1, ms: 1, k: 0, x: 0, y: 0, z: 0, r: 1, a: 1, yaw: 0 }));
  let now = 0,
    held = 0,
    seen = null,
    quiet = false; // now: game clock that runs on after the last blow; quiet: a stand-in figure for the HUD is drawn
  function bit(k, x, y, z, vx, vy, vz, ms, r0, r1, a, wait = 0) {
    if (quiet) return;
    const b = bits.list[(bits.i = (bits.i + 1) % bits.list.length)];
    b.at = now + wait;
    b.ms = ms;
    b.k = k;
    b.x = x;
    b.y = y;
    b.z = z;
    b.vx = vx;
    b.vy = vy;
    b.vz = vz;
    b.r0 = r0;
    b.r1 = r1;
    b.a = a;
    b.sd = Math.random();
  }
  function mark(k, x, y, z, r, a, ms, yaw = 0, wait = 0) {
    if (quiet) return;
    const m = marks.list[(marks.i = (marks.i + 1) % marks.list.length)];
    m.at = now + wait;
    m.ms = ms;
    m.k = k;
    m.x = x;
    m.y = y;
    m.z = z;
    m.r = r;
    m.a = a;
    m.yaw = yaw;
  }
  // A piece that flies, bounces and sinks. Sizes in world units.
  function chunk(x, y, z, vx, vy, vz, sx, sy, sz, color, glowK = 0, ms = 1500, wait = 0) {
    if (quiet) return;
    const b = pieces.list[(pieces.i = (pieces.i + 1) % pieces.list.length)];
    b.at = now + wait;
    b.ms = ms;
    b.x = x;
    b.y = y;
    b.z = z;
    b.vx = vx;
    b.vy = vy;
    b.vz = vz;
    b.sx = sx;
    b.sy = sy;
    b.sz = sz;
    b.glow = glowK;
    b.c = col[color] || (col[color] = new T.Color(color));
    b.rx = Math.random() * 6;
    b.ry = Math.random() * 6;
    b.wx = (Math.random() - 0.5) * 16;
    b.wy = (Math.random() - 0.5) * 12;
  }
  function drawPieces(dt) {
    for (const b of pieces.list) {
      if (b.at < 0) continue;
      const u = (now - b.at) / b.ms;
      if (u >= 1 || now < b.at - 5000) {
        b.at = -1;
        continue;
      }
      if (u < 0 || chunks.n >= chunks.cap) continue;
      b.vy -= 210 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.rx += b.wx * dt;
      b.ry += b.wy * dt;
      const low = W.heightAt(b.x / W.U, b.z / W.U) + Math.min(b.sx, b.sy, b.sz) * 0.6;
      if (b.y < low && b.vy < 0) {
        b.y = low;
        b.vy = b.vy < -30 ? b.vy * -0.36 : 0;
        b.vx *= 0.55;
        b.vz *= 0.55;
        b.wx *= 0.4;
        b.wy *= 0.4;
      }
      const k = 1 - W.smooth(0.72, 1, u),
        i = chunks.n++,
        q = chunks.at.dA.array;
      d.position.set(b.x, b.y - (1 - k) * b.sy, b.z);
      d.rotation.set(b.rx, b.ry, 0);
      d.scale.set(b.sx * k, b.sy * k, b.sz * k);
      d.updateMatrix();
      d.matrix.toArray(chunks.mesh.instanceMatrix.array, i * 16);
      q[i * 4] = b.c.r;
      q[i * 4 + 1] = b.c.g;
      q[i * 4 + 2] = b.c.b;
      q[i * 4 + 3] = b.glow * (1 - u);
    }
  }
  function drawBits() {
    for (const b of bits.list) {
      if (b.at < 0) continue;
      const u = (now - b.at) / b.ms;
      if (u >= 1 || now < b.at - 5000) {
        b.at = -1;
        continue;
      }
      if (u < 0) continue;
      const t = (u * b.ms) / 1000,
        e = (1 - Math.exp(-2.4 * t)) / 2.4,
        r = b.r0 + (b.r1 - b.r0) * (1 - (1 - u) * (1 - u)),
        sway = FLOATY[b.k] ? Math.sin(t * 5 + b.sd * 40) * 2.4 * u * FLOATY[b.k] : 0;
      put(
        puffs,
        b.x + b.vx * e + sway,
        b.y + (FALL[b.k] ? b.vy * t - FALL[b.k] * t * t * 0.5 : b.vy * e) + RISE[b.k] * t,
        b.z + b.vz * e - sway,
        r,
        1,
        1,
        b.k,
        u,
        b.sd,
        b.a,
      );
    }
    for (const m of marks.list) {
      if (m.at < 0) continue;
      const u = (now - m.at) / m.ms;
      if (u >= 1 || now < m.at - 5000) {
        m.at = -1;
        continue;
      }
      if (u >= 0) put(decals, m.x, m.y, m.z, m.r, 1, m.r, m.k, m.a, u, m.yaw);
    }
  }

  // ---------- the road ----------
  const dir = { x: 1, y: 0 },
    spot = { x: 0, y: 0 };
  const road = (game, e) => (game.laneOf ? game.laneOf(e) : game.path); // the road this foe walks: its lane, or a flyer's line through the air. The title screen has one road.
  function along(path, dist, out) {
    const L = path.lens,
      P = path.points,
      q = Math.min(path.total - 0.001, Math.max(0, dist));
    let i = 0;
    while (i < P.length - 2 && L[i + 1] < q) i++;
    const l = L[i + 1] - L[i] || 1,
      t = (q - L[i]) / l;
    out.x = P[i].x + (P[i + 1].x - P[i].x) * t;
    out.y = P[i].y + (P[i + 1].y - P[i].y) * t;
    out.dx = (P[i + 1].x - P[i].x) / l;
    out.dy = (P[i + 1].y - P[i].y) / l;
    out.turn = Math.min(i > 0 ? q - L[i] : 9, i < P.length - 2 ? L[i + 1] - q : 9); // distance to the nearest corner
    return out;
  }
  // Walking direction at a distance along the path, blended ahead and behind so corners are rounded.
  const probe = {};
  function heading(path, dist) {
    dir.x = dir.y = 0;
    for (let s = -2; s <= 3; s++) {
      along(path, dist + s * 0.12, probe);
      dir.x += probe.dx;
      dir.y += probe.dy;
    }
    return Math.atan2(-dir.y, dir.x);
  }
  // Where the figure walks, relative to the enemy's own point: its lane, its place in the file, and a rounded corner.
  const WIDE = 0.37,
    BEND = 0.45,
    TURN = 0.6;
  function lane(e, s, path) {
    const total = path.total,
      ends = W3.smooth(0.05, 0.9, e.travel) * W3.smooth(0.15, 1.3, total - e.travel),
      dist = e.travel + s.along * ends;
    along(path, e.travel, probe);
    const rx = probe.x,
      ry = probe.y;
    let x = 0,
      y = 0,
      dx = 0,
      dy = 0;
    for (let k = -2; k <= 2; k++) {
      along(path, dist + k * 0.13 * ends, probe);
      x += probe.x / 5;
      y += probe.y / 5;
    }
    // Across the road: taken from the line between two points of it, which turns evenly in a bend, so nobody jumps there.
    along(path, dist - TURN * ends, probe);
    dx -= probe.x;
    dy -= probe.y;
    along(path, dist + TURN * ends, probe);
    dx += probe.x;
    dy += probe.y;
    along(path, dist, probe);
    const l = Math.hypot(dx, dy) || 1,
      fan = s.fan || 0, // a pack uses more of the road's width, up to WIDE from the middle, and keeps more of it in bends
      wide = Math.max(-WIDE, Math.min(WIDE, s.lane * (1 + 0.45 * fan))),
      bend = BEND + 0.12 * fan,
      k = wide * ends * (bend + (1 - bend) * W3.smooth(0.05, 0.75, probe.turn));
    spot.x = x - rx - (dy / l) * k;
    spot.y = y - ry + (dx / l) * k;
    return spot;
  }

  // ---------- per frame ----------
  const col = {},
    prev = [],
    leavers = [];
  const ease = (a, b, k) => a + (b - a) * k,
    clamp01 = (v) => Math.min(1, Math.max(0, v)),
    bump = (a, b, c, e, v) => W.smooth(a, b, v) * (1 - W.smooth(c, e, v));
  // Biters and slimelets run in three files, the next one always in another file, so that those of one file are far enough
  // apart to be seen one by one. HEAP: where those stand along the road who are born on one spot.
  const FILES = [0.25, -0.25, 0.02],
    HEAP = [0, 0.2, -0.22, 0.42, -0.42, 0.6, -0.6];
  let packAt = -1,
    packN = 0,
    packTo = 0,
    count = 0;
  // Which figure an enemy wears: bosses by e.boss.id, all others by type. Whatever has no figure of its own walks as a grunt.
  const figOf = (e) =>
    e.type === 'boss'
      ? e.boss && SPEC[e.boss.id] && SPEC[e.boss.id].boss
        ? e.boss.id
        : 'boss'
      : SPEC[e.type]
        ? e.type
        : 'grunt';
  // How closely each foe is packed, as it looks on the screen: e.w3crowd, 0 for one or two together, 1 from about four on one spot
  // of the road. Bodies, effects and health bars all go by it. e.w3prime: whoever changes the fight stays easiest to spot.
  function crowdStep(list, dt) {
    let most = 0;
    SIL.boss = false;
    for (const e of list) {
      if (e.boss && e.hp > 0) SIL.boss = true;
      let n = 0;
      if (!e.under && !(e.veiled > 0.5))
        for (const o of list) {
          if (o === e || o.under || o.veiled > 0.5 || o.hp <= 0) continue;
          const x = e.x + (e.w3ox || 0) - o.x - (o.w3ox || 0),
            y = e.y + (e.w3oy || 0) - o.y - (o.w3oy || 0),
            a = (x - y) * 0.71,
            b = (x + y) * 0.46, // 24 px and 12 px a tile, against a reach of 34 and 26 px
            d = a * a + b * b;
          if (d < 1) n += 1 - Math.sqrt(d);
        }
      const to = W3.smooth(0.8, 2.4, n);
      e.w3crowd = e.w3crowd === undefined ? to : ease(e.w3crowd, to, 1 - Math.exp(-dt * 4));
      if (e.w3crowd < 0.01 && !to) e.w3crowd = 0;
      const F = e.def || {};
      e.w3prime = e.type === 'boss' || !!(e.elite || e.affix || F.heal || F.banner || F.hex);
      if (e.w3crowd > most) most = e.w3crowd;
    }
    W3.fig.pack = most;
  }
  function begin(e, game, f, spec) {
    const look = enemyLook(e),
      big = !!spec.boss;
    const s = (e.w3 = {
      yaw: heading(road(game, e), e.travel),
      sc: 1 + (look.sc - 1) * (big ? 0 : 1.1),
      seed: ((e.phase || 0) * 0.6180339) % 1,
      frost: 0,
      burn: 0,
      ice: 0,
      sh: e.shield > 0 ? 1 : 0,
      shHit: 0,
      last: e.shield,
      lane: 0,
      along: 0,
      fan: 0,
      x: 0,
      y: 0,
      cheer: 0,
      limp: 0,
      look: 0,
      hurt: 0,
      roarAt: -1e9,
      cast: 0,
      healAt: e.healAt,
      step: null,
      breath: 0,
      born: now,
      poison: 0,
      root: 0,
      veil: e.veiled || 0,
      hush: 0,
      ph: e.phaseNo || 0,
      phTo: e.phaseNo || 0,
      phAt: -1e9,
      wind: 0,
      fl: 0,
      flAt: e.hitAt,
      flF: 0,
      flS: 0,
      dig: e.under && !e.up ? 1 : 0,
      digUp: 0,
      mound: 0,
      trail: 0,
      bank: 0,
      haste: 0,
      swift: 0,
      champ: e.elite && !big ? 1 : 0, // on a thief or a hauler: how much of its load is there (spec.loads)
      blast: 0,
      next: 0,
      px: e.x,
      py: e.y,
    });
    if (s.champ && !spec.loads) s.sc *= 1.22;
    if (e.affix === 'stout') s.sc *= 1.06;
    if (e.boss && e.boss.lesser) s.sc *= 0.8;
    if (quiet) return s;
    if (f === 'swarm' || f === 'slimelet') {
      const heap = packAt === now && Math.abs(e.travel - packTo) < 0.1;
      if (now - packAt > 900) packN = 0;
      packAt = now;
      packTo = e.travel;
      const i = packN++;
      s.along = (heap ? HEAP[i % HEAP.length] : 0) + (s.seed - 0.5) * 0.1;
      s.lane = FILES[i % FILES.length] + (s.seed - 0.5) * 0.06;
    } else {
      s.lane = (((count++ * 0.618) % 1) * 2 - 1) * spec.lane;
      s.along = (s.seed - 0.5) * 0.2 * (spec.lane > 0 ? 1 : 0);
    }
    if (e.deathMs === undefined && !game.isW3Menu) e.deathMs = spec.die;
    if (big && !game.isW3Menu) {
      s.roarAt = now + 1900;
      s.roars = 1;
    }
    return s;
  }
  function footfall(e, s, spec, side, x, y, z, sc) {
    const fx = Math.cos(s.yaw),
      fz = -Math.sin(s.yaw),
      w = spec.foot * 0.36 * side * sc,
      a = (spec.uStep && !spec.goo ? spec.uStep.value.x : spec.foot * 0.25) * sc; // where the foot comes down
    const px = x + fx * a - fz * w,
      pz = z + fz * a + fx * w,
      big = spec.boss ? 2 : spec.heavy ? 1 : 0,
      dry = 1 - 0.7 * W.uniforms.uWet.value;
    for (let q = 0; q < spec.dust; q++) {
      const an = q * 2.4 + s.seed * 9,
        v = 9 + 9 * big;
      bit(
        DUST,
        px + Math.cos(an) * 2,
        y + 1.5,
        pz + Math.sin(an) * 2,
        Math.cos(an) * v - fx * 12,
        9 + 6 * big + Math.random() * 6,
        Math.sin(an) * v - fz * 12,
        560 + 220 * big,
        2.4 + big,
        7 + 3.6 * big,
        (0.8 + 0.05 * big) * dry,
      );
    }
    if (spec.print) {
      mark(PRINT, px, y + 0.7, pz, 18 * sc, 1, 9000, s.yaw);
      for (let q = 0; q < 7; q++) {
        const an = q * 0.9;
        bit(
          EMBER,
          px + Math.cos(an) * 6,
          y + 2,
          pz + Math.sin(an) * 6,
          Math.cos(an) * 26,
          24 + Math.random() * 30,
          Math.sin(an) * 26,
          700 + Math.random() * 500,
          1.7,
          0.6,
          1.3,
        );
      }
    }
    if (spec.step) spec.step(px, y, pz, s, sc);
  }
  function roar(s, spec, x, y, z, sc) {
    const h = spec.h * sc;
    for (const [r, wait] of [
      [95, 120],
      [130, 330],
      [160, 620],
    ])
      mark(SHOCK, x, y + 1.2, z, r, 0.9, 900, 0, wait);
    for (let q = 0; q < 70; q++) {
      const an = q * 2.4,
        v = 30 + Math.random() * 70;
      bit(
        EMBER,
        x + Math.cos(an) * 14,
        y + h * (0.3 + 0.5 * Math.random()),
        z + Math.sin(an) * 14,
        Math.cos(an) * v,
        20 + Math.random() * 60,
        Math.sin(an) * v,
        900 + Math.random() * 900,
        2.3,
        0.8,
        1.5,
        Math.random() * 500,
      );
    }
    for (let q = 0; q < 14; q++) {
      const an = q * 0.45;
      bit(
        DUST,
        x + Math.cos(an) * 20,
        y + 2,
        z + Math.sin(an) * 20,
        Math.cos(an) * 70,
        6,
        Math.sin(an) * 70,
        900,
        4,
        13,
        0.4,
        150,
      );
    }
    if (!quiet) W.flash(x, y + 10, z, 0xff6a20, 0.35, 600);
  }
  // Pieces thrown from a point: n of a colour, along a direction in the world.
  function shatter(x, y, z, n, colors, size, dx, dz, force, glowK = 0, ms = 1500, wait = 0) {
    for (let q = 0; q < n; q++) {
      const an = q * 2.4,
        r = Math.random(),
        k = size * (0.5 + 0.8 * Math.random());
      chunk(
        x + Math.cos(an) * size * 2 * r,
        y + (Math.random() - 0.3) * size * 5,
        z + Math.sin(an) * size * 2 * r,
        (Math.cos(an) * (0.4 + r) + dx * 0.9) * force,
        (0.7 + 0.9 * Math.random()) * force,
        (Math.sin(an) * (0.4 + r) + dz * 0.9) * force,
        k * 0.55,
        k * (0.8 + r),
        k * 0.7,
        colors[q % colors.length],
        glowK,
        ms * (0.8 + 0.4 * Math.random()),
        wait,
      );
    }
  }

  // What a boss needs to know this frame (one object, filled again each time). See boss_figures.js.
  const C = {};
  // How an ordinary foe goes, by what killed it. Writes into P; u runs 0..1.
  const P = {
    lean: 0,
    crouch: 0,
    fall: 0,
    side: 0,
    slide: 0,
    slip: 0,
    hop: 0,
    flat: 0,
    gone: 0,
    roar: 0,
    hurt: 0,
    sink: 0,
    flash: 0,
    frost: -1,
    burn: -1,
    vines: 0,
    swell: 0,
    y: 0,
  };
  function dieAs(e, s, f, spec, u, kf, ks) {
    const o = 1 - (1 - u) * (1 - u),
      kind = e.killType,
      h = spec.h;
    if (spec.burst) {
      P.swell = 0.3 * bump(0, 0.14, 0.14, 0.24, u);
      P.flat = 0.86 * W.smooth(0.14, 0.34, u);
      P.gone = W.smooth(0.2, 0.62, u);
      return;
    }
    if (spec.fly) {
      P.y = -s.alt * Math.min(1, u * u * 2.6);
      P.side = (s.seed > 0.5 ? 1 : -1) * 5.5 * u;
      P.fall = -0.9 * W.smooth(0, 0.5, u);
      P.slide = 26 * u;
      P.gone = W.smooth(0.5, 1, u);
      if (kind === 'ice') P.frost = 2;
      if (kind === 'fire') P.burn = 1;
      return;
    }
    if (spec.ghost) {
      P.hop = h * 0.5 * o;
      P.roar = o;
      P.lean = -0.25 * o;
      P.gone = W.smooth(0.1, 0.95, u);
      return;
    }
    if (kind === 'ice') {
      P.frost = 2;
      P.gone = W.smooth(0.26, 0.42, u);
      P.lean = 0.02 * kf;
      return;
    } // stands frozen a moment, then falls to pieces
    if (kind === 'lightning') {
      const j = u < 0.4 ? Math.sin(now * 0.11) : 0;
      P.side = j * 0.09;
      P.flash = u < 0.42 && Math.sin(now * 0.06) > 0 ? 1 : 0;
      P.roar = 0.4 * bump(0, 0.05, 0.3, 0.42, u);
      P.fall = 1.45 * W.smooth(0.4, 0.72, u);
      P.hop = h * 0.07 * bump(0, 0.08, 0.3, 0.42, u);
      P.gone = W.smooth(0.55, 1, u);
      return;
    }
    if (kind === 'fire') {
      P.burn = 1.4;
      P.crouch = 0.85 * W.smooth(0.05, 0.5, u);
      P.fall = -0.5 * W.smooth(0.35, 0.8, u);
      P.side = Math.sin(now * 0.03) * 0.06 * (1 - u);
      P.gone = W.smooth(0.24, 0.95, u);
      return;
    }
    if (kind === 'nature') {
      P.vines = W.smooth(0, 0.22, u) * (1 - W.smooth(0.86, 1, u));
      P.crouch = 0.35 * W.smooth(0.05, 0.3, u);
      P.sink = h * 1.05 * W.smooth(0.22, 0.9, u);
      P.side = 0.25 * ks * o;
      P.gone = W.smooth(0.7, 1, u);
      return;
    } // pulled under by the briars
    if (kind === 'light') {
      P.hop = h * 0.55 * o;
      P.lean = -0.2 * o;
      P.gone = W.smooth(0.08, 0.9, u);
      return;
    } // lets go and rises
    if (f === 'tank') {
      P.crouch = 0.8 * W.smooth(0, 0.3, u);
      P.fall = -1.35 * W.smooth(0.28, 0.66, u) + 0.09 * bump(0.66, 0.74, 0.74, 0.84, u);
      P.slide = 8 * W.smooth(0.28, 0.66, u);
      P.gone = W.smooth(0.5, 1, u);
      return;
    }
    if (f === 'runner') {
      P.hop = Math.sin(PI * Math.min(1, u * 1.5)) * h * 0.5;
      P.fall = -2.7 * o;
      P.side = (s.seed - 0.5) * 0.8 * o;
      P.slide = 16 * o;
      P.gone = W.smooth(0.3, 1, u);
      return;
    }
    if (f === 'swarm') {
      P.hop = Math.sin(PI * Math.min(1, u * 1.4)) * h * 0.8;
      P.side = PI * W.smooth(0, 0.6, u) * (s.seed > 0.5 ? 1 : -1);
      P.slide = 14 * kf * o;
      P.slip = 14 * ks * o;
      P.gone = W.smooth(0.4, 1, u);
      return;
    }
    // Thrown the way the blow went, and down.
    const w = W.smooth(0, 0.62, u);
    P.hop = Math.sin(PI * Math.min(1, u * 1.5)) * h * 0.26;
    P.fall = -1.5 * w * (Math.abs(kf) > 0.25 ? Math.sign(kf) * Math.max(0.55, Math.abs(kf)) : -0.35);
    P.side = 1.35 * w * ks + (s.seed - 0.5) * 0.4 * o;
    P.slide = 15 * kf * o;
    P.slip = 15 * ks * o;
    P.gone = W.smooth(0.34, 1, u);
  }
  // What flies when it goes. Called once per foe.
  function fallFx(e, s, f, spec, x, y, z, h, r, dx, dz) {
    const ms = e.deathMs || DEATH_MS,
      kind = e.killType,
      small = h < 24,
      ice = kind === 'ice',
      gold = kind === 'light',
      bits0 = small ? 7 : 16;
    if (spec.burst) {
      const n = small ? 7 : 20;
      shatter(
        x,
        y + h * 0.4,
        z,
        n,
        [0x2b1638, 0x43215a, 0x1c0e26],
        r * 0.17,
        dx,
        dz,
        small ? 46 : 74,
        0.05,
        1300,
        ms * 0.14,
      );
      mark(SPLAT, x, y + 0.75, z, r * (small ? 1.5 : 2.1), 1, small ? 3200 : 7000, s.seed * 6, ms * 0.16);
      for (let q = 0; q < n; q++) {
        const an = q * 2.4;
        bit(
          HEX,
          x + Math.cos(an) * r * 0.6,
          y + 4,
          z + Math.sin(an) * r * 0.6,
          Math.cos(an) * 20,
          16,
          Math.sin(an) * 20,
          700,
          2.6,
          1,
          0.8,
          ms * 0.2 + q * 14,
        );
      }
    } else if (ice) {
      const at = ms * 0.26;
      shatter(
        x,
        y + h * 0.45,
        z,
        small ? 8 : 20,
        [0xbfe6ff, 0x7cc4f4, 0xeefaff, 0x9fd8ff],
        r * 0.24,
        dx,
        dz,
        62,
        0.25,
        1500,
        at,
      );
      mark(FROST, x, y + 0.8, z, r * 1.7, 0.9, 2600, s.seed * 6, at);
      for (let q = 0; q < 8; q++) {
        const an = q * 0.785;
        bit(
          MIST,
          x + Math.cos(an) * r * 0.4,
          y + h * 0.4,
          z + Math.sin(an) * r * 0.4,
          Math.cos(an) * 26,
          8,
          Math.sin(an) * 26,
          800,
          r * 0.3,
          r * 0.9,
          0.5,
          at,
        );
      }
    } else if (spec.ghost)
      for (let q = 0; q < 22; q++) {
        const an = q * 2.4,
          sd = Math.random();
        bit(
          q % 3 ? SHRED : GOLD,
          x + Math.cos(an) * r * 0.6 * sd,
          y + h * (0.2 + 0.6 * sd),
          z + Math.sin(an) * r * 0.6 * sd,
          Math.cos(an) * 16,
          18 + 22 * sd,
          Math.sin(an) * 16,
          900 + 500 * sd,
          q % 3 ? 3 : 1.6,
          q % 3 ? 8 : 0.8,
          q % 3 ? 0.55 : 1,
          ms * 0.5 * sd,
        );
      }
    else {
      const hot = gold ? GOLD : kind === 'nature' ? GLINT : EMBER,
        em0 = kind === 'fire' || gold ? 26 : bits0;
      for (let q = 0; q < (small ? 7 : em0); q++) {
        const an = q * 2.4 + s.seed * 9,
          sd = Math.random(),
          w = r * (0.2 + 0.6 * sd),
          em = gold || q % 3 > 0;
        bit(
          em ? hot : SMOKE,
          x + Math.cos(an) * w,
          y + h * (0.1 + 0.5 * sd),
          z + Math.sin(an) * w,
          Math.cos(an) * 14,
          em ? 26 + 30 * sd : 12,
          Math.sin(an) * 14,
          650 + 300 * sd,
          em ? 1.9 : r * 0.4,
          em ? 0.8 : r * 0.9,
          em ? 1.4 : 0.4,
          ms * (0.25 + 0.5 * sd),
        );
      }
      if (kind === 'phys')
        shatter(
          x,
          y + h * 0.5,
          z,
          small ? 3 : 6,
          spec.scrap || [0x7a4a2a, 0x8d93a6, 0xf0b440],
          r * 0.13,
          dx,
          dz,
          58,
          0,
          1300,
        );
      if (kind === 'nature')
        for (let q = 0; q < 9; q++) {
          const an = q * 0.7;
          chunk(
            x + Math.cos(an) * r * 0.7,
            y + 6,
            z + Math.sin(an) * r * 0.7,
            Math.cos(an) * 22,
            46 + 20 * Math.random(),
            Math.sin(an) * 22,
            2.2,
            0.35,
            1.3,
            q % 3 ? 0x7ed04a : 0xff7ab0,
            0.15,
            1500,
            ms * 0.3,
          );
        }
    }
    if (f === 'tank' && kind !== 'ice')
      for (let q = 0; q < 9; q++) {
        const an = q * 0.7;
        bit(
          DUST,
          x + Math.cos(s.yaw) * 14 + Math.cos(an) * 12,
          y + 2,
          z - Math.sin(s.yaw) * 14 + Math.sin(an) * 12,
          Math.cos(an) * 34,
          8,
          Math.sin(an) * 34,
          700,
          3,
          9,
          0.42,
          ms * 0.6,
        );
      }
    if (spec.fly)
      for (let q = 0; q < 10; q++) {
        const an = q * 0.63;
        bit(
          DUST,
          x + dx * 10 + Math.cos(an) * 5,
          y + 2,
          z + dz * 10 + Math.sin(an) * 5,
          Math.cos(an) * 30,
          8,
          Math.sin(an) * 30,
          620,
          2.4,
          7,
          0.45,
          ms * 0.6,
        );
      }
    if (e.affix === 'volatile') {
      for (const [rr, wait] of [
        [52, 0],
        [66, 120],
      ])
        mark(SHOCK, x, y + 1.2, z, rr, 1, 700, 0, wait);
      for (let q = 0; q < 34; q++) {
        const an = q * 2.4,
          v = 40 + Math.random() * 70;
        bit(
          EMBER,
          x,
          y + h * 0.4,
          z,
          Math.cos(an) * v,
          20 + Math.random() * 60,
          Math.sin(an) * v,
          700 + Math.random() * 500,
          2.4,
          0.7,
          1.5,
        );
      }
      shatter(x, y + h * 0.4, z, 9, [0x3a1a10, 0xff7a2a], r * 0.16, 0, 0, 84, 0.8, 1300);
      W.flash(x, y + 12, z, 0xff7a28, 0.3, 480);
    }
    if (s.champ && !spec.loads) {
      shatter(x, y + h, z, 7, [0xffd24a, 0xf0a020], 2.1, dx, dz, 66, 0.35, 2200);
      for (let q = 0; q < 16; q++) {
        const an = q * 0.39;
        bit(GOLD, x, y + h * 0.7, z, Math.cos(an) * 40, 30, Math.sin(an) * 40, 900, 2, 0.7, 1.2);
      }
    }
  }
  // Direction of a blow (a screen angle) as forward and right-hand shares of a figure.
  const blow = { f: 0, r: 0, x: 0, z: 0 };
  // The same for an angle on the map (tiles).
  function blowDir2(a, yaw) {
    const x = Math.cos(a),
      z = Math.sin(a),
      fx = Math.cos(yaw),
      fz = -Math.sin(yaw);
    blow.f = x * fx + z * fz;
    blow.r = z * fx - x * fz;
  }
  function blowDir(a, yaw) {
    const c = Math.cos(a),
      q = Math.sin(a) * 2;
    let x = c + q,
      z = q - c;
    const l = Math.hypot(x, z) || 1;
    x /= l;
    z /= l;
    const fx = Math.cos(yaw),
      fz = -Math.sin(yaw);
    blow.x = x;
    blow.z = z;
    blow.f = x * fx + z * fz;
    blow.r = -x * fz + z * fx;
  }

  function drawOne(e, game, dt, time, leave = -1) {
    const f = figOf(e),
      k = kinds[f],
      spec = SPEC[f];
    if (!k || k.n >= k.cap) return;
    const demon = f === 'boss',
      big = !!spec.boss,
      act = spec.act,
      dead = e.deadAt !== undefined,
      menu = !!game.isW3Menu,
      s = e.w3 && e.w3.roarAt !== undefined ? e.w3 : begin(e, game, f, spec),
      path = quiet ? game.path : road(game, e),
      fly = !!spec.fly;
    const stun = !dead && now < e.stunUntil,
      step = 1 - Math.exp(-dt * 9),
      frac = clamp01(e.hp / (e.maxHp || 1)),
      rem = quiet || menu ? 9 : path.total - e.travel,
      held = !stun && now < e.holdUntil;
    if (!dead && leave < 0) {
      let t = heading(path, e.travel + s.along) + (e.back ? PI : 0); // surprises.js: some walk back to the gate
      if (fly && !quiet) {
        const mx = e.x - s.px,
          my = e.y - s.py;
        if (mx * mx + my * my > 1e-9 && mx * mx + my * my < 1) s.goal = Math.atan2(-my, mx);
        if (s.goal !== undefined) t = s.goal;
        t += Math.cos(now * 0.0011 + s.seed * 20) * 0.28;
      }
      if (e.lifting && !quiet) t = Math.atan2(-(e.lifting.y - e.y), e.lifting.x - e.x); // a hauler faces the tower it lifts
      if (e.hexing && !quiet) t = Math.atan2(-(e.hexing.y - e.y - s.y), e.hexing.x - e.x - s.x); // looks at the tower it means to hex
      s.px = e.x;
      s.py = e.y;
      let da = (t - s.yaw) % (PI * 2);
      if (da > PI) da -= PI * 2;
      if (da < -PI) da += PI * 2;
      const turn = da * (1 - Math.exp(-dt * (fly ? 4 : 11)));
      s.yaw += turn;
      if (fly)
        s.bank = ease(
          s.bank,
          dt > 0 ? Math.max(-0.75, Math.min(0.75, (turn / dt) * -0.75)) : s.bank,
          1 - Math.exp(-dt * 6),
        );
      if (quiet) spot.x = spot.y = 0;
      else if (fly) {
        const w = W.smooth(0.2, 1.6, e.travel) * W.smooth(0.5, 1.8, rem),
          b = Math.sin(now * 0.0011 + s.seed * 20) * 0.26 + s.lane,
          c = Math.cos(t),
          q = -Math.sin(t);
        spot.x = -q * b * w;
        spot.y = c * b * w;
      } else {
        // sideways steps are slow, so that no foot is seen to slide
        const to = big ? 0 : e.w3crowd || 0;
        s.fan = ease(s.fan, to, 1 - Math.exp(-dt * (to > s.fan ? 1.6 : 0.5)));
        lane(e, s, path);
      }
      s.x = spot.x;
      s.y = spot.y;
    }
    e.w3ox = s.x;
    e.w3oy = s.y;
    const solid = stun && !(e.staggerUntil > now) && !(e.auras && !(e.auras.ice > now) && !(e.slowUntil > now)); // held by ice, not by a shock
    s.frost = ease(s.frost, !dead && (solid || e.slowUntil > now) ? (solid ? 1.75 : 1) : 0, step);
    s.burn = ease(s.burn, e.burn && now < e.burn.until ? 1 : 0, step);
    s.ice = ease(s.ice, dead ? 0 : solid ? 1 : e.slowUntil > now ? 0.5 : 0, step);
    const px = e.poison,
      sick =
        !dead &&
        (e.w3poison > now ||
          (px && (typeof px === 'number' ? px > 0 : px.until === undefined ? !(px.stacks === 0) : px.until > now)));
    s.poison = ease(s.poison, sick ? 1 : 0, step * 0.6);
    s.root = ease(s.root, !dead && !e.under && (e.rootUntil > now || e.w3root > now) ? 1 : 0, step);
    s.hush = ease(s.hush, !dead && e.silencedUntil > now ? 1 : 0, step);
    s.veil = dead ? s.veil * Math.exp(-dt * 6) : quiet ? 0 : e.veiled || 0;
    s.haste = ease(s.haste, !dead && (e.hasteUntil > now || e.bannerUntil > now) ? 1 : 0, step * 0.5);
    if (!dead) {
      s.limp = ease(s.limp, big || fly || spec.glide ? 0 : W.smooth(0.36, 0.28, frac), step * 0.4);
      s.hurt = ease(s.hurt, Math.max(e.crack || 0, W.smooth(0.62, 0.12, frac)), step * 0.4);
    }
    if (e.healAt !== s.healAt) {
      s.healAt = e.healAt;
      s.cast = 1;
    }
    s.cast = Math.max(0, s.cast - dt * 1.4);
    const dread = !dead && !big && e.dreadUntil > now; // a meteor is falling on him: arms up (src/scene/feel.js)
    s.cheer = ease(
      s.cheer,
      dread || (!dead && leave < 0 && rem < 3.4 && rem > 1.45) ? 1 : 0,
      dread ? step * 1.6 : step * 0.8,
    ); // the dance is over before the gate, where raised arms would hit the arch
    const pack = quiet || dead ? 0 : e.w3crowd || 0,
      thin = 1 - 0.5 * pack; // what clings to each foe of a pack gets smaller, as its neighbours burn and freeze too
    const age = e.flashAt === undefined ? 1e9 : now - e.flashAt;
    let flash = Math.min(1, Math.max(0, 1 - age / 110));
    const sq = age < 190 ? Math.sin(PI * Math.min(1, age / 190)) * (big ? 0.035 : 0.14) : 0;
    // A blow pushes the body the way it flew: heavy ones rock it, light ones only nudge.
    if (e.hitAt !== s.flAt) {
      s.flAt = e.hitAt;
      if (e.hitDir !== undefined && !dead && e.hitW > 0.32) {
        blowDir(e.hitDir, s.yaw);
        const w = Math.min(1, e.hitW) * (big ? 0.1 : spec.heavy ? 0.4 : 1);
        s.fl = Math.max(s.fl, w);
        s.flF = blow.f;
        s.flS = blow.r;
      }
    }
    s.fl *= Math.exp(-dt * 8);
    const grow0 = quiet ? 1 : Math.min(1, 0.5 + e.travel * 0.9),
      out = leave >= 0 ? 0.55 * (1 - leave * leave) : 0.55 + 0.45 * W.smooth(0.15, 1.1, rem),
      size = quiet ? 1 : TDSettings.get('foeSize'), // a figure in a panel or in the codex keeps its size
      sc =
        size * s.sc * Math.max(0, grow0) * out * (quiet && big ? 66 / spec.h : quiet && spec.h > 52 ? 52 / spec.h : 1);
    s.alt = fly
      ? spec.alt * (quiet ? 0.18 : 0.35 + 0.65 * W.smooth(0.1, 1.8, e.travel)) * (1 - (0.45 * (1 - out)) / 0.45)
      : 0;
    // Heads turn to look about now and then, each in its own time.
    const lt = time * 0.55 + s.seed * 37,
      li = Math.floor(lt),
      want = stun || dead ? 0 : (W.hash2(li, s.seed * 53) - 0.5) * (W.hash2(li, 7) > 0.45 ? 1.5 : 0.2);
    s.look = ease(s.look, want * (1 - s.cheer), 1 - Math.exp(-dt * 5));
    const raw = ((e.back ? 2 * e.walkedTo - e.travel : e.travel) * W.U * spec.turn) / (size * s.sc) + (e.phase || 0),
      phase = raw % (PI * 2),
      h = spec.h * sc;
    for (const q in P) P[q] = 0;
    P.frost = P.burn = -1;
    P.hurt = s.hurt;
    let strike = 0,
      wind = 0,
      cheer = 0,
      xz = 1,
      yy = 1;
    // Spells and throws: td:bossCast and td:hexCast start the wind-up, the release follows on its heels.
    const cs = e.w3cast;
    let spell = '';
    if (cs && !dead) {
      if (cs.hex && !e.hexing && now < cs.at - 30)
        e.w3cast = null; // broken off
      else {
        const q = (now - cs.from) / Math.max(1, cs.at - cs.from),
          a = (now - cs.at) / 1000;
        spell = cs.spell;
        wind = W.smooth(0, 0.42, q) * (1 - W.smooth(0, 0.14, a));
        strike = bump(0.0, 0.12, 0.34, 0.8, a);
        if (a > 1.2) e.w3cast = null;
      }
    }
    if (big) {
      const to = dead ? s.phTo : e.phaseNo !== undefined ? e.phaseNo : s.phTo;
      if (to !== s.phTo) {
        s.phTo = to;
        s.phAt = now;
        s.fired = false;
        if (act && act.phase && !quiet) s.shed = true;
      }
      if (!dead) s.ph = ease(s.ph, s.phTo, 1 - Math.exp(-dt * 2.6));
    }
    if (demon) {
      if (!dead && s.roars === 1 && frac < 0.5) {
        s.roars = 2;
        s.roarAt = now;
        s.fired = false;
      }
      const u = (now - s.roarAt) / 1900;
      if (quiet) P.roar = Math.pow(clamp01(Math.sin(time * 1.15) * 1.25), 2);
      else if (u >= 0 && u < 1) {
        P.crouch = 0.2 * bump(0, 0.1, 0.12, 0.24, u);
        P.roar = bump(0.12, 0.26, 0.76, 1, u);
        P.lean = 0.2 * bump(0, 0.1, 0.12, 0.24, u) - 0.13 * P.roar;
        if (u > 0.14 && !s.fired) {
          s.fired = true;
          roar(s, spec, (e.x + s.x) * W.U, W.heightAt(e.x, e.y), (e.y + s.y) * W.U, sc);
        }
      }
      if (!dead) P.roar = Math.max(P.roar, s.cheer, wind);
    }
    const wx = e.x + s.x,
      wy = e.y + s.y,
      y = W.heightAt(wx, wy),
      fx = Math.cos(s.yaw),
      fz = -Math.sin(s.yaw);
    if (act) {
      const ru = (now - s.roarAt) / 1900,
        pu = (now - s.phAt) / 1700;
      Object.assign(C, {
        e,
        s,
        spec,
        P,
        now,
        time,
        dt,
        x: wx * W.U,
        y,
        z: wy * W.U,
        fx,
        fz,
        h,
        sc,
        ph: s.ph,
        wind,
        strike,
        spell,
        stun,
        dead,
        quiet,
        live: out,
        grow: grow0,
        held,
        walk: phase,
        u: dead ? clamp01((now - e.deadAt) / (e.deathMs || DEATH_MS)) : 0,
        greet: quiet
          ? Math.pow(clamp01(Math.sin(time * 1.15) * 1.25), 2)
          : dead
            ? 0
            : Math.max(bump(0.1, 0.26, 0.76, 1, ru), bump(0.04, 0.2, 0.7, 1, pu), s.cheer),
      });
      if (s.shed) {
        s.shed = false;
        act.phase(C, s.phTo);
      }
      if (dead) act.fall(C);
      else {
        P.roar = C.greet;
        if (act.pose) act.pose(C);
      }
      cheer = dead ? wind : wind - 0.55 * (C.droop || 0) * (1 - wind);
      if (dead) s.ph = C.ph;
    } else if (dead) {
      const u = clamp01((now - e.deadAt) / (e.deathMs || DEATH_MS));
      if (demon) {
        // Struck upright, a last roar while the fire breaks out of him, down on his knees, and forward into ash.
        P.lean = -0.2 * bump(0, 0.06, 0.1, 0.2, u) + 0.1 * W.smooth(0.4, 0.6, u);
        P.roar = 1.15 * bump(0.1, 0.18, 0.36, 0.5, u);
        P.hurt = Math.max(P.hurt, W.smooth(0, 0.3, u)) + 0.8 * bump(0.1, 0.3, 0.6, 0.9, u);
        P.crouch = 0.9 * W.smooth(0.4, 0.52, u);
        P.fall = -1.15 * W.smooth(0.62, 0.8, u) + 0.06 * bump(0.8, 0.84, 0.84, 0.9, u);
        P.slide = 10 * W.smooth(0.62, 0.8, u);
        P.gone = W.smooth(0.62, 1, u);
        P.side = Math.sin(now * 0.04) * 0.02 * bump(0.08, 0.2, 0.4, 0.5, u);
        P.flat = 0.15 * u * u;
      } else {
        blowDir(e.killDir || 0, s.yaw);
        dieAs(e, s, f, spec, u, blow.f, blow.r);
        if (!spec.burst) P.flat += 0.3 * u * u;
      }
    } else {
      if (!stun) {
        if (spec.hop) {
          const c = Math.max(0, Math.sin(phase + spec.hop[1]));
          P.hop = spec.hop[0] * c * Math.sqrt(c) * (1 - 0.6 * s.limp);
          P.fall = Math.cos(phase + spec.hop[1]) * spec.hop[2];
        }
        if (spec.goo) {
          const g = held || (quiet && !e.def) ? 0 : 1,
            c = Math.sin(phase),
            up = Math.max(0, c),
            dn = Math.max(0, -c);
          P.hop = spec.goo * up * g;
          yy = 1 + (0.2 * up - 0.24 * dn * dn) * g + 0.03 * Math.sin(now * 0.006 + s.seed * 9);
          xz = 1 / Math.sqrt(yy);
          P.lean += 0.1 * Math.cos(phase) * g;
        }
        if (!demon && !fly)
          P.hop += Math.abs(Math.sin(now * 0.0085 + s.seed * 9)) * spec.h * (spec.heavy ? 0.09 : 0.24) * s.cheer;
        P.lean += 0.09 * s.limp;
      }
      if (spec.ghost) {
        P.y = Math.sin(now * 0.0022 + s.seed * 9) * 2.4 + 2.5;
        P.roar = 0.12 + 0.5 * bump(0.2, 0.5, 0.5, 0.8, s.veil);
      }
      cheer = Math.max(
        s.cheer * (e.def && e.def.fly ? 0 : 1),
        Math.sin(PI * s.cast) * (e.def && e.def.heal ? 1 : 0),
        wind,
      );
      if (e.affix === 'swift' || s.haste > 0.02) P.lean += 0.1 * Math.max(s.haste, e.affix === 'swift' ? 1 : 0);
    }
    if (spec.loads) {
      const has = quiet ? (f === 'thief' ? 1 : 0) : (f === 'hauler' ? e.carry : e.back) ? 1 : 0;
      if (!dead) s.champ = ease(s.champ, has, 1 - Math.exp(-dt * 7));
      P.roar = Math.max(P.roar, s.champ);
      if (e.lifting) P.crouch = 0.42 * W.smooth(0.25, 0.9, 1 - (e.liftAt - now) / SURPRISE.hauler.lift);
      if (e.sneak) P.lean += 0.16; // bent low, on tiptoe
      if (e.def === ENEMIES.thief && e.back && held) P.hop += h * 0.16 * Math.abs(Math.sin(now * 0.012)); // it hops with joy over the sack
    }
    if (e.affix === 'stout') {
      xz *= 1.2;
    }
    // The burrower: head first into the ground, and out again in a shower of earth. digWind (rules) is the moment it goes under.
    let below = 0;
    if (spec.digs && !dead) {
      const inside = !!e.under && !e.up; // a hauler that has come up still counts as under in the rules
      const w = e.digWind ? clamp01(1 - (e.digWind - now) / 520) : 0;
      if (inside !== !!s.was) {
        s.was = inside;
        if (!inside) {
          s.upAt = now;
          if (!quiet) burst(e, s, wx * W.U, y, wy * W.U);
        }
      }
      const up = s.upAt === undefined ? 1 : clamp01((now - s.upAt) / 420);
      s.mound = ease(s.mound, inside ? 1 : w > 0.15 ? 0.75 : 0, step * (inside ? 1 : 0.7));
      if (inside) below = 1;
      else if (w > 0) {
        P.hop = h * 0.42 * Math.sin(PI * Math.min(1, w * 1.5));
        P.fall = -2.0 * W.smooth(0.12, 0.62, w);
        P.sink = h * 1.55 * W.smooth(0.5, 1, w);
        strike = Math.max(strike, bump(0, 0.15, 0.6, 0.9, w));
      } else if (up < 1) {
        P.fall = 1.15 * (1 - W.smooth(0.25, 1, up));
        P.sink = h * 0.9 * (1 - W.smooth(0, 0.4, up));
        P.hop += h * 0.7 * Math.sin(PI * W.smooth(0.05, 1, up));
        strike = Math.max(strike, 1 - W.smooth(0.5, 1, up));
      }
      if (s.mound > 0.03 && !quiet) molehill(e, s, spec, wx * W.U, y, wy * W.U, fx, fz, time);
    }
    if (s.fl > 0.01) {
      P.fall -= 0.34 * s.fl * s.flF;
      P.side += 0.34 * s.fl * s.flS;
      P.slide += 3.4 * s.fl * s.flF;
      P.slip += 3.4 * s.fl * s.flS;
    }
    // A vent burst under him (island_events.js): up and away from it, turning over a little, and down again on his own place.
    const bw = e.w3blow;
    if (bw && !dead) {
      const u = (now - bw.at) / (380 + 160 * bw.k);
      if (u >= 1) e.w3blow = null;
      else if (u > 0) {
        const a = Math.sin(PI * u) * bw.k;
        blowDir2(bw.a, s.yaw);
        P.hop += 17 * a;
        P.fall -= 0.75 * a * blow.f;
        P.side += 0.75 * a * blow.r;
        P.slide += 9 * a * blow.f;
        P.slip += 9 * a * blow.r;
        P.hurt = Math.max(P.hurt, 0.6 * a);
      }
    }
    if (fly && !dead) {
      P.side += s.bank;
      P.y += Math.sin(now * 0.0024 + s.seed * 12) * 3;
      P.fall -= 0.06;
    }
    e.w3h = below ? 13 : h + s.alt + (e.carry ? W3.LOAD * s.champ : 0); // with the tower on its shoulders
    e.w3lift = s.alt;
    if (P.flash) flash = P.flash;
    const wob = stun && !solid ? Math.sin(now * 0.011) * 0.07 : 0,
      i = below ? -1 : k.n++,
      gone = P.gone,
      hop = P.hop,
      cap0 = Math.max(0, leave) * 14;
    const x = wx * W.U + fx * (P.slide + cap0) - fz * P.slip,
      z = wy * W.U + fz * (P.slide + cap0) + fx * P.slip,
      lift = dead && f === 'swarm' ? Math.abs(Math.sin(P.side * 0.5)) * spec.h * 0.6 * sc : 0;
    const top = y + s.alt + P.y;
    if (i >= 0) {
      d.position.set(x, top + 0.2 + hop * sc + lift - P.sink, z);
      d.rotation.set(P.side + wob, s.yaw, P.fall, 'YZX');
      const sw = 1 + P.swell;
      d.scale.set(
        sc * xz * sw * (1 + sq + P.flat * 0.6),
        sc * yy * sw * (1 - sq * 1.15 - P.flat),
        sc * xz * sw * (1 + sq + P.flat * 0.6),
      );
      d.updateMatrix();
      d.matrix.toArray(k.mesh.instanceMatrix.array, i * 16);
      d.rotation.order = 'XYZ';
      const A = k.iA.array,
        B = k.iB.array,
        Q = k.iC.array,
        D = k.iD.array,
        E = k.iE.array,
        j = i * 4;
      A[j] = phase;
      A[j + 1] = s.seed;
      A[j + 2] = flash;
      A[j + 3] = gone;
      const tint = dead ? EDGE[e.killType] || EDGE.phys : e.flashTint === undefined ? 0xffffff : e.flashTint,
        c = col[tint] || (col[tint] = new T.Color(tint));
      B[j] = c.r;
      B[j + 1] = c.g;
      B[j + 2] = c.b;
      B[j + 3] = P.frost >= 0 ? P.frost : s.frost;
      Q[j] = P.burn >= 0 ? P.burn : s.burn;
      Q[j + 1] = P.hurt;
      Q[j + 2] = P.roar;
      Q[j + 3] = demon ? 0 : cheer;
      const show =
        dead || leave >= 0 || quiet
          ? 0
          : Math.max(0.04, W.smooth(0.7, 1.3, e.travel) * W.smooth(1.9, 2.7, rem) * (1 - W.smooth(0.2, 0.7, s.veil))); // not in the gate, the keep or death; 0.04 stays unseen but keeps it in W.fig
      D[j] = dead ? 0 : s.limp;
      D[j + 1] = P.lean;
      D[j + 2] = s.look;
      D[j + 3] = P.crouch;
      E[j] = s.poison * 0.95 + (e.affix === 'volatile' ? 2 : 0);
      E[j + 1] =
        Math.min(1, s.veil) +
        2 * Math.ceil(show * 63) +
        128 * Math.round(pack * 15) +
        (pack > 0 && e.w3prime ? 2048 : 0);
      E[j + 2] = strike;
      E[j + 3] = big ? s.ph : s.champ;
      if (!quiet) {
        // the HUD may run this twice in a frame, so the last frame's place goes by the time
        const m = s.at || (s.at = { t: time, x, y: d.position.y, z, w: raw, px: x, py: d.position.y, pz: z, pw: raw }),
          p = d.position,
          V = k.iV.array;
        if (m.t !== time) {
          m.t = time;
          m.px = m.x;
          m.py = m.y;
          m.pz = m.z;
          m.pw = m.w;
        }
        m.x = p.x;
        m.y = p.y;
        m.z = p.z;
        m.w = raw;
        const far = Math.abs(m.x - m.px) + Math.abs(m.z - m.pz) > 40;
        V[j] = far ? 0 : m.x - m.px;
        V[j + 1] = far ? 0 : m.y - m.py;
        V[j + 2] = far ? 0 : m.z - m.pz;
        V[j + 3] = far ? 0 : m.w - m.pw;
      }
    }
    if (below) return;
    // Footfalls: each leg lands half a turn after the other.
    const fs = Math.floor((raw - 1.45) / PI);
    if (!dead && !quiet && !fly && s.step !== null && fs !== s.step && Math.abs(fs - s.step) < 3 && hop < 5)
      footfall(e, s, spec, fs & 1 ? -1 : 1, x, y, z, sc);
    s.step = fs;
    // Ground: contact shadow, healing pulse, the standard's reach.
    const r = spec.foot * sc,
      live = (1 - gone) * out,
      seen0 = 1 - 0.75 * s.veil;
    put(
      decals,
      x,
      y + 0.5,
      z,
      r * (fly ? 1.25 : 1) * xz,
      1,
      r * xz,
      0,
      (fly ? 0.55 : 0.62) *
        live *
        seen0 *
        (1 - Math.min(0.8, hop / spec.h)) *
        (P.sink ? 1 - Math.min(1, P.sink / h) : 1),
      0,
      fly ? 0 : 0,
    );
    if (e.def && e.def.heal)
      put(decals, x, y + 0.9, z, 34 * grow0, 1, 34 * grow0, 1, (0.6 + 0.9 * s.cast) * live, time * 0.55 + s.seed, 0);
    if (spec.reach && !quiet) {
      const rr = (e.def.banner ? e.def.banner.r : 2.2) * W.U * grow0;
      put(decals, x, y + 0.9, z, rr, 1, rr, REACH, 0.34 * live, time * 0.4 + s.seed, 0);
    }
    if (dead && !s.fell && !quiet) {
      s.fell = true;
      if (act) act.fell(C);
      else if (demon) demonFell(e, s, x, y, z, h, sc, fx, fz);
      else {
        blowDir(e.killDir || 0, s.yaw);
        fallFx(e, s, f, spec, x, top, z, h, r, blow.x, blow.z);
      }
    }
    if (act) {
      C.x = x;
      C.z = z;
      C.gone = gone;
      act.fx(C);
    }
    if (demon) demonFx(e, s, spec, x, y, z, h, sc, fx, fz, time, grow0, live, dead, gone);
    if (big && !demon && !quiet && spec.light) {
      const g = by(spec.lightBy, s.ph) * (0.9 + 0.1 * Math.sin(time * 7.3));
      glow.color.setHex(spec.light[0]);
      glow.position.set(x + fx * 26, y + spec.light[2], z + fz * 26);
      glow.intensity = spec.light[1] * g * live * grow0 * (1 + 0.5 * P.roar + wind);
    }
    if (s.burn > 0.3 && !dead)
      for (let q = 0; q < (big ? 8 : 6); q++) {
        const a = (time * 1.5 + q * 0.618 + s.seed) % 1,
          sd = W.hash2(q, 11),
          an = q * 2.4 + s.seed * 6,
          w = spec.foot * (big ? 0.95 : 0.5) * sc * (1 - a * (big ? 0.1 : 0.4));
        put(
          puffs,
          x + Math.cos(an) * w,
          top + h * (big ? 0.02 + 0.06 * sd + 0.16 * a : 0.15 + 0.4 * sd + 0.5 * a), // on a boss it burns round the feet
          z + Math.sin(an) * w,
          (2.4 + spec.h * 0.045) * (1.1 - a * 0.6) * thin,
          1,
          1,
          EMBER,
          0.25 + a * 0.75,
          sd,
          0.85 * s.burn,
        );
      }
    if (dead || quiet) {
      if (P.vines > 0.02) {
        const w = r * 1.05;
        put(vines, x, y, z, w, h * 0.9 * P.vines, w, 0, 0, 0, 0, s.seed * 6 + P.vines);
      }
      if (!dead) bubble(e, s, spec, x, top, z, fx, fz, sc, hop, dt, out, dead);
      return;
    }
    // Poison: bubbles rise from the skin.
    if (s.poison > 0.2)
      for (let q = 0; q < (big ? 5 : 4); q++) {
        const a = (time * 0.8 + q * 0.618 + s.seed) % 1,
          sd = W.hash2(q, 17),
          an = q * 2.4 + Math.floor(time * 0.8 + q * 0.618 + s.seed) * 1.7,
          w = spec.foot * (big ? 0.95 : 0.55) * sc;
        put(
          puffs,
          x + Math.cos(an) * w,
          top + h * (big ? 0.03 + 0.05 * sd + 0.18 * a : 0.25 + 0.4 * sd + 0.45 * a),
          z + Math.sin(an) * w,
          (1.1 + spec.h * 0.022) * (0.6 + 0.7 * sd) * (0.5 + 0.5 * thin),
          1,
          1,
          BUBBLE,
          a,
          sd,
          1.15 * s.poison,
        );
      }
    if (s.root > 0.03) {
      const w = spec.foot * (big ? 0.95 : 0.88) * sc;
      put(
        vines,
        x,
        y - 1,
        z,
        w,
        Math.min(h * (big ? 0.2 : 0.62), spec.foot * 1.9 * sc) * s.root * (1 + 0.04 * Math.sin(now * 0.009)),
        w,
        0,
        0,
        0,
        0,
        s.seed * 6,
      );
    }
    // Cold: breath hangs in the air, shards grip the feet, a sheet of ice when it cannot move at all.
    if (s.frost > 0.5 && now > s.breath) {
      s.breath = now + 620 + 300 * s.seed;
      for (let q = 0; q < 3; q++)
        bit(
          MIST,
          x + fx * spec.foot * 0.8,
          top + spec.h * 0.66 * sc,
          z + fz * spec.foot * 0.8,
          fx * 16 + (q - 1) * 4,
          3,
          fz * 16 + (q - 1) * 4,
          800,
          1.5 + spec.h * 0.025,
          3 + spec.h * 0.08,
          0.42 * thin,
          q * 70,
        );
    }
    if (s.ice > 0.04 && !fly) {
      const w = spec.foot * 0.78 * sc,
        g = Math.min(1, s.ice);
      put(
        ices,
        x,
        y - 1.5 * (1 - g),
        z,
        w,
        spec.foot * (big ? 0.5 : 1.15) * g * g * sc * (0.5 + 0.5 * thin),
        w,
        0,
        0,
        0,
        0,
        s.seed * 6,
      );
      put(decals, x, y + 0.7, z, r * 1.45 * g, 1, r * 1.45 * g, 5, g, 0, s.seed * 6);
    }
    bubble(e, s, spec, x, top, z, fx, fz, sc, hop, dt, out, dead);
    if ((stun && !solid) || s.hush > 0.5)
      for (let q = 0; q < 4; q++) {
        const a = now * 0.005 + (q * PI) / 2,
          w = spec.foot * 0.7 * sc;
        put(
          stars,
          x + Math.cos(a) * w,
          top + h + 5 + Math.sin(a * 2) * 1.4,
          z + Math.sin(a) * w,
          2.3,
          3.3,
          2.3,
          0,
          0,
          0,
          0,
          a,
        );
      }
    if (stun && !solid)
      for (let q = 0; q < 3; q++) {
        const t = Math.floor(now / 70) + q * 5,
          a = W.hash2(t, q) * 6.3,
          w = spec.foot * 0.6 * sc,
          up = h * (0.15 + 0.7 * W.hash2(t, q + 9));
        put(
          puffs,
          x + Math.cos(a) * w,
          top + up,
          z + Math.sin(a) * w,
          1.5 + 1.6 * W.hash2(t, q + 3),
          1,
          1,
          GOLD,
          0.2,
          0,
          1,
        );
      }
    if (s.hush > 0.03)
      put(halos, x, top + h * 0.72, z, spec.foot * 1.1 * sc, 1, spec.foot * 1.1 * sc, 1, s.hush, s.seed * 9, 0);
    // Affixes: one clear sign each.
    if (e.affix && seen0 > 0.5) {
      const w = spec.foot * sc,
        y0 = top + hop * sc;
      if (e.affix === 'swift') {
        if (!stun && !held)
          for (let q = 0; q < 5; q++) {
            const a = (time * 2.1 + q * 0.618 + s.seed) % 1,
              side = (((q * 0.37 + s.seed) % 1) - 0.5) * 1.5 * w,
              up = h * (0.14 + 0.72 * ((q * 0.618) % 1));
            streak(
              x - fx * w * (0.1 + a) - fz * side,
              y0 + up,
              z - fz * w * (0.1 + a) + fx * side,
              -fx * w * (1.6 + a),
              0,
              -fz * w * (1.6 + a),
              1.5 + h * 0.02,
              0.95 * Math.sin(PI * a),
            );
          }
      } else if (e.affix === 'stout') {
        if (spec.girth)
          put(
            bands,
            x + fx * (spec.girth[2] || 0) * sc,
            y0 + spec.girth[0] * h,
            z + fz * (spec.girth[2] || 0) * sc,
            spec.girth[1] * sc * xz,
            spec.girth[1] * sc * 0.95,
            spec.girth[1] * sc * xz,
            0,
            0,
            0,
            0,
            s.yaw,
          );
      } else if (e.affix === 'warded')
        put(halos, x, y0 + h * 0.5, z, w * 1.75, 1, w * 1.75, 0, 0.9, 0, time * 0.7 + s.seed * 6);
      else if (e.affix === 'mending')
        for (let q = 0; q < 6; q++) {
          const a = (time * 0.55 + q * 0.618 + s.seed) % 1,
            an = q * 2.4 + time * 0.9,
            ww = w * (0.85 - 0.2 * a);
          put(
            puffs,
            x + Math.cos(an) * ww,
            y0 + h * (0.08 + 1.0 * a),
            z + Math.sin(an) * ww,
            3.1,
            1,
            1,
            GLINT,
            a,
            0,
            1.5,
          );
        }
      else if (e.affix === 'volatile')
        for (let q = 0; q < 5; q++) {
          const a = (time * 1.1 + q * 0.618 + s.seed) % 1,
            sd = W.hash2(q, 4),
            an = q * 2.4 + s.seed * 6;
          put(
            puffs,
            x + Math.cos(an) * w * 0.6,
            y0 + h * (0.3 + 0.5 * sd) + 16 * a,
            z + Math.sin(an) * w * 0.6,
            1.8,
            1,
            1,
            EMBER,
            a,
            sd,
            1.2,
          );
        }
    }
    if (s.haste > 0.3 && e.affix !== 'swift' && !stun)
      for (let q = 0; q < 2; q++) {
        const a = (time * 1.7 + q * 0.5 + s.seed) % 1,
          side = (q - 0.5) * spec.foot * 0.9 * sc;
        streak(
          x - fx * r * 0.6 - fz * side,
          top + h * (0.3 + 0.3 * q),
          z - fz * r * 0.6 + fx * side,
          -fx * r * 1.5,
          0,
          -fz * r * 1.5,
          1.5,
          0.5 * s.haste * Math.sin(PI * a),
        );
      }
    if (spec.fx) spec.fx(e, s, { x, y: top, z, h, sc, fx, fz, time, wind, strike, live, now, hop, r });
  }
  const by = (v, p) => {
    const i = Math.min(2, Math.max(0, Math.floor(p)));
    return v ? v[i] + (v[i + 1] - v[i]) * Math.min(1, p - i) : 1;
  };
  function streak(x, y, z, dx, dy, dz, w, a) {
    if (streaks.n >= streaks.cap) return;
    put(streaks, x, y, z, w, w, w, dx, dy, dz, a);
  }
  // Shield bubble: hugs its bearer, glints when struck, swells and fades as it breaks.
  function bubble(e, s, spec, x, y, z, fx, fz, sc, hop, dt, out, dead) {
    if (!(e.shieldMax > 0)) return;
    if (e.shield < s.last - 0.01) {
      if (s.shHit < 0.5) s.hitSeed = Math.random();
      s.shHit = 1;
    }
    s.last = e.shield;
    s.shHit = Math.max(0, s.shHit - dt * 2.6);
    s.sh = ease(s.sh, e.shield > 0 && !dead ? 1 : 0, 1 - Math.exp(-dt * 8));
    if (s.sh > 0.02) {
      const br = spec.h * sc * (e.shield > 0 ? 1 : 1.4 - s.sh * 0.4),
        w = Math.max(br * 0.44, spec.foot * sc * 0.95);
      put(
        bubbles,
        x + fx * 3,
        y + spec.h * 0.46 * sc + hop,
        z + fz * 3,
        w,
        br * 0.52,
        w,
        e.shield / e.shieldMax,
        s.shHit,
        s.sh * out * (1 - 0.35 * (e.w3crowd || 0)),
        s.hitSeed || 0.3,
      );
    }
  }
  // The ground over a burrower: a rolling molehill that throws clods and leaves turned earth behind.
  function molehill(e, s, spec, x, y, z, fx, fz, time) {
    const m = s.mound,
      j = 1 + 0.06 * Math.sin(now * 0.021 + s.seed * 9),
      w = 12.5 * m * j * s.sc;
    put(
      mounds,
      x,
      y - 2.4 * (1 - m),
      z,
      w * 1.12,
      15 * m * (1 + 0.1 * Math.sin(now * 0.027)) * s.sc,
      w,
      0,
      0,
      0,
      0,
      s.yaw + 0.12 * Math.sin(now * 0.016),
    );
    if (now > s.next) {
      s.next = now + 55;
      const an = Math.random() * 6.3,
        side = Math.random() - 0.5;
      chunk(
        x + Math.cos(an) * 6,
        y + 8,
        z + Math.sin(an) * 6,
        -fx * 26 + Math.cos(an) * 26,
        62 + 40 * Math.random(),
        -fz * 26 + Math.sin(an) * 26,
        1.7,
        1.4,
        1.6,
        Math.random() > 0.5 ? 0x6e4526 : 0x4c2d18,
        0,
        900,
      );
      bit(
        DUST,
        x - fx * 9 - fz * side * 12,
        y + 3,
        z - fz * 9 + fx * side * 12,
        -fx * 14,
        12,
        -fz * 14,
        700,
        3,
        9,
        0.55,
      );
    }
    if (e.under && !e.up && Math.abs(e.travel - s.trail) > 0.2) {
      s.trail = e.travel;
      mark(EARTH, x, y + 0.55, z, 14 * s.sc, 1, 4200, Math.random() * 6);
    }
  }
  function burst(e, s, x, y, z) {
    for (let q = 0; q < 22; q++) {
      const an = q * 2.4,
        v = 26 + 40 * Math.random();
      chunk(
        x + Math.cos(an) * 6,
        y + 4,
        z + Math.sin(an) * 6,
        Math.cos(an) * v,
        80 + 60 * Math.random(),
        Math.sin(an) * v,
        1.4 + 1.6 * Math.random(),
        1.3,
        1.6 + Math.random(),
        q % 3 ? 0x6e4526 : 0x8a5a34,
        0,
        1200,
      );
    }
    for (let q = 0; q < 12; q++) {
      const an = q * 0.52;
      bit(
        DUST,
        x + Math.cos(an) * 6,
        y + 3,
        z + Math.sin(an) * 6,
        Math.cos(an) * 46,
        20,
        Math.sin(an) * 46,
        800,
        4,
        13,
        0.6,
      );
    }
    mark(EARTH, x, y + 0.6, z, 21, 1, 6000, s.seed * 6);
  }
  function demonFell(e, s, x, y, z, h, sc, fx, fz) {
    const ms = e.deathMs || DEATH_MS,
      at = (u) => u * ms;
    for (let q = 0; q < 260; q++) {
      const an = q * 2.4,
        sd = Math.random(),
        u = Math.random(),
        w = 8 + 24 * sd;
      bit(
        EMBER,
        x + Math.cos(an) * w,
        y + h * (0.1 + 0.6 * Math.random()) * (1 - 0.6 * u),
        z + Math.sin(an) * w,
        Math.cos(an) * 22,
        34 + 70 * Math.random(),
        Math.sin(an) * 22,
        1100 + 1300 * sd,
        2.6,
        0.8,
        1.5,
        at(0.1 + 0.85 * u),
      );
    }
    for (let q = 0; q < 34; q++) {
      const an = q * 2.4,
        sd = Math.random();
      bit(
        SMOKE,
        x + Math.cos(an) * 20 * sd,
        y + 8 + 26 * sd,
        z + Math.sin(an) * 20 * sd,
        Math.cos(an) * 16,
        22 + 20 * sd,
        Math.sin(an) * 16,
        1900,
        8,
        24,
        0.5,
        at(0.45 + 0.5 * sd),
      );
    }
    mark(SCORCH, x + fx * 20, y + 0.8, z + fz * 20, 62 * sc, 1, 12000, s.seed * 6, at(0.74));
    for (const [u, rr] of [
      [0.02, 90],
      [0.14, 150],
      [0.24, 130],
      [0.76, 190],
      [0.8, 150],
    ])
      mark(SHOCK, x, y + 1.2, z, rr, 1, 1000, 0, at(u));
    for (let q = 0; q < 26; q++) {
      const an = q * 0.2417,
        w = 26;
      bit(
        DUST,
        x + Math.cos(an) * w,
        y + 3,
        z + Math.sin(an) * w,
        Math.cos(an) * 80,
        10,
        Math.sin(an) * 80,
        1200,
        5,
        17,
        0.5,
        at(0.76),
      );
    }
  }
  function demonFx(e, s, spec, x, y, z, h, sc, fx, fz, time, grow0, live, dead, gone) {
    const roarK = P.roar,
      u = dead ? clamp01((now - e.deadAt) / (e.deathMs || DEATH_MS)) : 0,
      fl = 0.85 + 0.1 * Math.sin(time * 9.1) + 0.05 * Math.sin(time * 23);
    put(
      decals,
      x,
      y + 0.9,
      z,
      74 * grow0 * (1 + 0.35 * roarK),
      1,
      74 * grow0 * (1 + 0.35 * roarK),
      2,
      (0.42 + 0.3 * roarK) * fl * live,
      0,
      0,
    );
    if (!quiet) {
      glow.color.setHex(0xff6a20);
      glow.position.set(x + fx * 30, y + 16, z + fz * 30);
      glow.intensity = 1300 * fl * live * (1 + 0.4 * roarK + 0.7 * bump(0.1, 0.3, 0.6, 0.95, u)) * grow0;
    }
    if (dead && !quiet) {
      for (const [n, u0, p] of [
        [1, 0.02, 0.25],
        [2, 0.16, 0.35],
        [3, 0.77, 0.6],
      ])
        if (u > u0 && s.blast < n) {
          s.blast = n;
          W.flash(x, y + 12, z, 0xff7a28, p, 700);
        }
    }
    if (!dead) {
      // Embers stream off horns, spine and knuckles; smoke trails low behind him and never covers him.
      for (let q = 0; q < 40; q++) {
        const a = (time * (0.42 + 0.3 * W.hash2(q, 5)) + q * 0.618) % 1,
          sd = W.hash2(q, 3),
          an = q * 2.4,
          w = (12 + sd * 20) * sc,
          top = q % 3 === 0 ? 0.68 : q % 3 === 1 ? 0.45 : 0.24,
          drip = q % 3 === 2;
        put(
          puffs,
          x + Math.cos(an) * w - fx * a * 20 + Math.sin(time * 3 + q) * 2,
          y + h * top + (drip ? -a * a * h * 0.22 : a * 34),
          z + Math.sin(an) * w - fz * a * 20,
          drip ? 1.8 : 1.9 + sd,
          1,
          1,
          EMBER,
          a,
          sd,
          1.2 + 0.6 * roarK,
        );
      }
      for (let q = 0; q < 9; q++) {
        const a = (time * 0.3 + q / 9) % 1,
          sd = W.hash2(q, 8);
        put(
          puffs,
          x - fx * (20 + a * 26) + (sd - 0.5) * 26,
          y + 6 + a * 22,
          z - fz * (20 + a * 26) - (sd - 0.5) * 26,
          7 + a * 11,
          1,
          1,
          SMOKE,
          a,
          sd,
          0.4,
        );
      }
    }
    if (roarK > 0.3)
      for (let q = 0; q < 16; q++) {
        const a = (time * 2.2 + q * 0.618) % 1,
          sd = W.hash2(q, 6) - 0.5;
        put(
          puffs,
          x + fx * (16 + a * 40) - fz * sd * 22 * a,
          y + h * (0.55 + 0.1 * a) + sd * 12 * a,
          z + fz * (16 + a * 40) + fx * sd * 22 * a,
          3 + 7 * a,
          1,
          1,
          EMBER,
          a,
          sd,
          0.75 * roarK * (1 - gone),
        );
      }
  }

  // The rules tell what a body cannot see. Everything else is read from the enemy itself.
  function hear(game) {
    if (typeof game.listen !== 'function') return;
    game.listen('td:bossCast', (o) => {
      if (o.e) o.e.w3cast = { spell: o.spell || '', from: now, at: now + (o.ms || 1000) };
    });
    game.listen('td:bossSpell', (o) => {
      if (o.e) {
        const c = o.e.w3cast;
        o.e.w3cast = {
          spell: o.spell || '',
          from: c ? c.from : now - 1000,
          at: Math.min(now, c ? Math.max(c.at, now - 60) : now),
        };
        if (o.fizzled) o.e.w3cast = null;
      }
    });
    game.listen('td:hexCast', (o) => {
      if (o.e) o.e.w3cast = { spell: 'hex', hex: true, from: now, at: now + (o.ms || 900) };
    });
    game.listen('td:silence', (o) => {
      if (o.e && SPEC[o.e.type] === SPEC.sapper && !(o.e.w3cast && now - o.e.w3cast.from < 3000))
        o.e.w3cast = { spell: 'hex', from: now - 1000, at: now };
    });
    game.listen('td:bossPhase', (o) => {
      const e = o.e;
      if (e && e.w3 && e.phaseNo === undefined) {
        const n = typeof o.phase === 'number' ? o.phase - 1 : o.phase === 'enrage' ? 2 : 1;
        e.w3.phTo = Math.max(0, Math.min(2, n));
        e.w3.phAt = now;
        e.w3.shed = !!(SPEC[figOf(e)].act || {}).phase;
      }
    });
    game.listen('td:root', (o) => {
      if (o.e) o.e.w3root = now + (o.ms || 1000);
    });
    game.listen('td:poison', (o) => {
      if (o.e) o.e.w3poison = now + (o.ms || 2600);
    });
  }

  const DUSTS = [0xf4f8ff, 0xdcc8a0, 0xf0dcb2, 0xe2c096];
  W3.register('enemies', {
    crowdStep,
    lane, // where a foe is drawn, relative to its own point
    figOf, // which figure an enemy is drawn with, also for the HUD's pictures
    init(w) {
      W = w;
      T = W.T;
      d = new T.Object3D();
      const kit = (K = {
        T,
        W,
        M,
        steel,
        add,
        ball,
        rbox,
        lathe,
        limb,
        tube,
        ringG,
        spike,
        joint,
        eyes,
        PI,
        CRACK,
        WATER,
        JELLY,
        NIGHT,
        clamp01,
        bump,
        ease,
        by,
        bit,
        mark,
        chunk,
        shatter,
        streak,
        puff: (...a) => put(puffs, ...a),
        decal: (...a) => put(decals, ...a),
        halo: (...a) => put(halos, ...a),
        light: (...a) => {
          if (!quiet) W.light(...a);
        },
        flash: (...a) => {
          if (!quiet) W.flash(...a);
        },
        SMOKE,
        EMBER,
        DUST,
        MIST,
        BUBBLE,
        GLINT,
        GOLD,
        WATERDROP,
        HEX,
        SHRED,
        PRINT,
        SHOCK,
        SCORCH,
        SPLAT,
        REACH,
        EARTH,
        FOAM,
        LAMP,
        FROST,
      });
      fewT = fewer(T);
      const rough = { ...kit, T: fewT, rough: true }; // a figure may leave out its smallest parts
      for (const make of globalThis.FOE_FIGURES || []) {
        const set = make(kit);
        Object.assign(SPEC, set.SPEC);
        Object.assign(BUILD, set.BUILD);
        Object.assign(FAR, make(rough).BUILD);
      } // foe_figures.js, boss_figures.js
      buildSil();
      for (const type of Object.keys(SPEC)) {
        const spec = SPEC[type];
        spec.uBody = { value: new T.Vector4(...spec.body) };
        spec.uGait = { value: new T.Vector3(...spec.gait) };
        for (const n of TOLD) spec[n] = { value: null };
        const none = { body: blank(), hull: blank() },
          k = (kinds[type] = { n: 0, geo: { near: none, far: none } });
        k.mat = bodyMat(spec);
        k.ink = inkMat(spec);
        k.depth = depthMat(spec);
        k.see = silMat(spec);
        k.noShadow = !!spec.fly; // a flyer has its own soft shadow, straight below
        grow(k, spec.boss ? 4 : 64);
      }
      buildLayers();
    },
    frame(w, game, time, realDt) {
      const enemies = game.enemies || [],
        dying = game.dying || [],
        keep = now;
      quiet = game !== W.game; // the HUD borrows this module to paint a figure of its own (ui3d.js)
      if (!quiet && seen !== game) {
        seen = game;
        held = 0;
        now = game.gameTime || 0;
        for (const l of [bits, marks, pieces]) for (const b of l.list) b.at = -1;
        prev.length = leavers.length = 0;
        if (!game.w3hears) {
          game.w3hears = true;
          hear(game);
          game.events &&
            game.events.once &&
            game.events.once('shutdown', () => {
              game.w3hears = false;
              if (seen === game) seen = null;
            });
        }
      }
      if (game.over && !quiet) held += realDt * 1000; // the clock stops with the last blow; the fall is still shown to its end
      now = quiet ? now : (game.gameTime || 0) + held;
      const dt = quiet ? 0 : Math.min(0.1, Math.max(0, (now - keep) / 1000));
      if (!quiet) {
        glow.intensity = 0;
        uDust.value.set(DUSTS[W.season & 3]);
      }
      for (const t in kinds) kinds[t].want = 0;
      for (const e of enemies) kinds[figOf(e)].want++;
      for (const e of dying) kinds[figOf(e)].want++;
      for (const e of leavers) kinds[figOf(e.e)].want++;
      for (const t in kinds) {
        const k = kinds[t];
        k.n = 0;
        if (k.want && !k.made) makeNow(t);
        if (k.want > k.cap) grow(k, Math.max(k.want, k.cap * 2));
      }
      if (!quiet) crowdStep(enemies, dt);
      if (game.path) {
        for (const e of enemies) if (e.deadAt === undefined) drawOne(e, game, dt, time);
        for (const e of dying) if (now - e.deadAt < (e.deathMs || DEATH_MS)) drawOne(e, game, dt, time);
        if (!quiet) {
          // Whoever got through slips on into the gate.
          for (const e of prev)
            if (e.leaked && e.w3 && !e.w3.left) {
              e.w3.left = true;
              leavers.push({ e, at: now });
            }
          prev.length = 0;
          for (const e of enemies) prev.push(e);
          for (let i = leavers.length - 1; i >= 0; i--) {
            const u = (now - leavers[i].at) / 380;
            if (u >= 1 || u < 0) leavers.splice(i, 1);
            else drawOne(leavers[i].e, game, dt, time, u);
          }
        }
      }
      if (!quiet && W.shown && !W.again && !W.making) lighten();
      SIL.on = false;
      const lod = quiet || W.view.k * W.outPr > 4 ? 'near' : 'far'; // portraits are always drawn from the fine model
      for (const t in kinds) {
        const k = kinds[t];
        if (k.lod !== lod) {
          k.lod = lod;
          k.mesh.geometry = k.sil.geometry = k.geo[lod].body;
          k.hull.geometry = k.geo[lod].hull;
        }
        k.sil.count = k.n;
        k.sil.visible = k.n > 0;
        if (k.n) {
          SIL.on = true;
          k.iV.needsUpdate = true;
        }
        k.mesh.count = k.hull.count = k.n;
        k.mesh.visible = k.hull.visible = k.n > 0;
        if (k.n) {
          k.mesh.instanceMatrix.needsUpdate = true;
          for (const nm of INST) k[nm].needsUpdate = true;
        }
      }
      // Figures of other files that want to be seen through cover too (W.figs: { sil, ball }, see hero3d.js).
      for (const f of W.figs || NOBODY) {
        if (f.sil.parent !== SIL.scene) SIL.scene.add(f.sil);
        if (f.sil.visible && f.moves) SIL.on = true;
      }
      if (!quiet) {
        drawBits();
        drawPieces(dt);
      }
      for (const l of [decals, bubbles, puffs, stars, ices, halos, streaks, chunks, vines, mounds, bands]) flush(l);
    },
  });
})();
