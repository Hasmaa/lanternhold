// World 3D towers, third part: the crest of a fused tower. Each of the fifteen pairs has one large thing of its own that
// changes the outline of the tower and shows what the fusion does (MERGE_DEFS in tower_defs.js); it is the same whichever of the
// two was there first. The small pieces at the four corners, by element, are fusion() in towers.js.
// towers.js calls W3.fusedTowers(K) once and gets { build, pose, peak }:
//   build[special](q)     fills the kits q.a and q.b (solid) and q.ice (cut ice), once per model. q.r and q.y: radius and height of
//                         the tower's upper edge, q.h where its weapon turns, q.top the top of its head; q.cloud and q.nest: the
//                         height of a thundercloud's lower side and of the hawk's perch, 0 on a tower without
//   pose[special](f, q)   writes them every frame: f.a, f.b, f.ice are the finished parts
// +x is where the tower aims; screen left and right are side(-1) and side(1). S.count is the number of the last shot.
'use strict';

W3.fusedTowers = (K) => {
  const { W, M, P, C, S, TAU, D, lerp, ss, clamp01, easeOut, put, stand, link, flame, spark, halo, arc, tipOf } = K,
    { cos, sin, PI } = Math,
    H = W.hash2;
  const NONE = { x: 0, z: 0 };
  const side = (e, r, out = NONE) => {
    out.x = e * D * r;
    out.z = -e * D * r;
    return out;
  };
  const A = { x: 0, z: 0 };
  // A crest keeps its own colours: it does not take the tint of the fusion.
  const part = (p, x = 0, y = 0, z = 0, ry = 0, rz = 0, s = 1, heat = 0, sy = s, rx = 0, sz = s) =>
    p && put(p, x, y, z, ry, rz, s, 1, S.off ? -S.off : heat, 0, sy, rx, sz);
  const ice = (p, x, y, z, ry, rz, s, k = 1, sy = s, rx = 0, sz = s) =>
    p && put(p, x, y, z, ry, rz, s, k, 0, 1, sy, rx, sz);
  const shot = (ms) => clamp01(S.since / ms); // 0 at the shot, 1 when ms have passed
  const tick = (hz) => Math.floor(S.time * hz);
  // n points on a circle round the tower.
  const round = (n, fn, ph = 0) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + ph) / n) * TAU;
      fn(cos(a), sin(a), a, i);
    }
  };

  // How high the pylons of the Storm Conduit stand: over the head of the tower, or just under its cloud.
  const pylon = (top, y, cloud) => (cloud ? cloud - y : Math.max(30, top - y + 10));

  const build = {
    // Siege Bow: one bow as wide as the tower, with a bolt like a ram.
    pierce({ a, b }) {
      for (const e of [-1, 1]) {
        a.tube(
          [
            [3, 0, e * 3],
            [8, 0.6, e * 12],
            [4, 1, e * 22],
            [-4, 1.4, e * 29],
            [-3, 2, e * 32],
          ],
          1.9,
          M.bronze,
          26,
          8,
        );
        a.tube(
          [
            [5, 1.4, e * 4],
            [9.6, 2, e * 12],
            [6, 2.4, e * 21],
          ],
          1,
          M.wood[2],
          18,
          6,
        );
        for (const [x, z] of [
          [7.6, 9],
          [6.6, 17],
          [1, 25],
        ])
          a.torus(2.5, 0.8, M.gold, x, 0.8, e * z, { rx: 0, seg: 8 });
      }
      a.box(16, 4, 7, M.ironD, 0, -2, 0);
      a.box(10, 2, 9, M.gold, 2, -0.6, 0);
      b.beam([-20, 2.6, 0], [22, 2.6, 0], 2.6, M.wood[0], 2.6);
      b.turn(
        [
          [3.6, 0],
          [4.4, 1.6],
          [2.8, 7],
          [0, 15],
        ],
        6,
        M.steel,
        21,
        2.6,
        0,
        { rz: -PI / 2 },
      );
      b.torus(3.6, 0.9, M.gold, 21, 2.6, 0, { rx: 0, ry: PI / 2, seg: 8 });
      for (const e of [-1, 0, 1]) b.box(8, e ? 0.8 : 5.4, e ? 5.4 : 0.8, M.red[0], -16, e ? 2.2 : 3, e * 3.4);
    },
    // Frost Bow: three arrows of ice stand over the tower like a fan.
    splinter({ ice: q, a }) {
      q.spike([6, 0, 0], [27, 0, 0], 3.4, M.ice, 6);
      q.spike([6, 0, 0], [-12, 0, 0], 1.7, M.ice, 6);
      for (const e of [-1, 1]) {
        q.spike([-9, 0, 0], [-19, e * 5, 0], 1.5, M.ice, 5);
        q.spike([-9, 0, 0], [-19, 0, e * 5], 1.5, M.ice, 5);
      }
      a.torus(5, 0.9, M.silver, 0, 0, 0, { seg: 12 });
      a.torus(3, 0.7, M.silver, 0, 1.4, 0, { seg: 12 });
    },
    // Fire Arrow: every shot flies through a burning hoop.
    kindled({ a }) {
      a.torus(11, 1.5, M.ironD, 0, 0, 0, { rx: 0, ry: PI / 2, seg: 26 });
      a.torus(11, 0.8, M.lava, 0.9, 0, 0, { rx: 0, ry: PI / 2, seg: 26 });
      for (let i = 0; i < 8; i++) {
        const w = ((i + 0.5) / 8) * TAU;
        a.spike([0, cos(w) * 11.6, sin(w) * 11.6], [1.5, cos(w) * 16.5, sin(w) * 16.5], 1.5, M.bronze, 4);
      }
      for (const e of [-1, 1]) a.beam([0, -8, e * 8], [-17, -13, e * 5], 1.7, M.ironD);
    },
    // Spark Bow: five rods, one lights up with every shot; when all five burn, the bolt falls.
    static({ a, y, top }) {
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * 9.5,
          h = top - y + [4, 13, 22, 13, 4][i];
        a.turn(
          [
            [1.7, -6],
            [1.4, 0],
            [0.9, h],
            [0, h],
          ],
          8,
          M.copper,
          0,
          0,
          x,
          { smooth: true },
        );
        for (let j = 0; j < 4; j++)
          a.torus(2.3, 0.7, j % 2 ? M.arcane : M.gold, 0, h - 5 - j * 2.6, x, { seg: 8, ts: 3 });
      }
      a.tube(
        [
          [0, 1, -21],
          [-3, 3, -10],
          [-4, 4, 0],
          [-3, 3, 10],
          [0, 1, 21],
        ],
        1.3,
        M.gold,
        20,
        6,
      );
    },
    // Briar Bow: two living horns bend round the archer; three blossoms count the shots, the third one holds.
    pin({ a, y, top }) {
      const h = Math.max(26, top - y + 8);
      for (const e of [-1, 1]) {
        K.briar(
          a,
          [
            [0, -8, e * 13],
            [2, h * 0.2, e * 23],
            [0, h * 0.6, e * 25],
            [0, h * 0.92, e * 16],
            [0, h, e * 9],
          ],
          2.9,
          1,
          M.briar[1],
          { thorns: 13, leaves: 12, id: 3 + e, size: 1.4 },
        );
        K.briar(
          a,
          [
            [0, -4, e * 14],
            [-5, h * 0.3, e * 17],
            [2, h * 0.62, e * 27],
          ],
          1.8,
          0.7,
          M.briar[0],
          { thorns: 6, leaves: 6, id: 7 + e },
        );
      }
    },
    // Shatter Shell: a cannonball with ice grown all round it hangs in a silver claw.
    frostbomb({ a, ice: q }) {
      a.ball(7.4, M.ironD, 0, 0, 0);
      a.torus(7.7, 0.9, M.silver, 0, 0, 0, { seg: 26 });
      for (let i = 0; i < 15; i++) {
        const v = 1 - ((i + 0.5) / 15) * 2,
          w = i * 2.4,
          s = Math.sqrt(1 - v * v),
          l = i % 3 ? 14 : 18;
        q.spike([cos(w) * s * 6, v * 6, sin(w) * s * 6], [cos(w) * s * l, v * l, sin(w) * s * l], 2.9, M.ice, 5);
      }
    },
    // Firebomb: a yoke with two cauldrons of burning oil, that swing with every shot.
    pool({ a, b, h, y }) {
      const u = Math.max(14, h - y + 20);
      for (const e of [-1, 1])
        a.tube(
          [
            [0, -5, e * 13],
            [0, u * 0.6, e * 17],
            [0, u, e * 21],
            [0, u + 1, e * 26],
          ],
          1.7,
          M.ironD,
          18,
          7,
        );
      a.tube(
        [
          [0, u * 0.86, -19],
          [-3, u + 5, -8],
          [-3, u + 5, 8],
          [0, u * 0.86, 19],
        ],
        1.4,
        M.bronze,
        18,
        7,
      );
      for (let i = 0; i < 4; i++)
        b.torus(1.5, 0.5, M.iron, 0, -1.4 - i * 2.2, 0, { rx: 0, ry: i % 2 ? PI / 2 : 0, seg: 4, ts: 2 });
      b.turn(
        [
          [0, -22],
          [4.6, -21],
          [7.2, -17],
          [7, -13],
          [5.8, -11.4],
          [6.8, -10.4],
          [5.4, -10.4],
          [5, -12.5],
        ],
        16,
        M.ironD,
        0,
        0,
        0,
        { smooth: true },
      );
      b.torus(7.3, 0.7, M.gold, 0, -15.4, 0, { seg: 16 });
      b.turn(
        [
          [5.3, -12.4],
          [3, -11.6],
          [0, -11],
        ],
        14,
        M.lava,
        0,
        0,
        0,
      );
      for (const w of [0.3, 1.9, 3.6, 5])
        b.spike([cos(w) * 6.4, -11.4, sin(w) * 6.4], [cos(w) * 7.4, -20, sin(w) * 7.4], 1.1, M.lava, 5);
    },
    // Thunder Mortar: a copper ring round the gun; three charged balls ride on it and leap out with each blast.
    sparks({ a, b }) {
      a.torus(24, 3, M.copper, 0, 0, 0, { seg: 40, ts: 9 });
      a.torus(24, 1.2, M.gold, 0, 3, 0, { seg: 40 });
      round(12, (x, z, w) => a.box(2.2, 8, 3, M.ironD, x * 24, -4, z * 24, { ry: -w }));
      round(3, (x, z) => a.beam([x * 13, -7, z * 13], [x * 22, -1, z * 22], 1.8, M.ironD));
      b.ball(4.4, M.arcane, 0, 0, 0);
      b.torus(4.9, 0.9, M.gold, 0, 0, 0, { seg: 14 });
      b.torus(4.9, 0.9, M.gold, 0, 0, 0, { rx: 0, seg: 14 });
    },
    // Seed Mortar: a seed pod as big as the gun; its husks spring open with the shot.
    seeds({ a, b }) {
      K.briar(
        a,
        [
          [0, -26, 0],
          [-3, -14, 2],
          [0, -2, 0],
        ],
        3.4,
        2.4,
        M.briar[2],
        { thorns: 6, leaves: 8, id: 5, size: 1.3 },
      );
      a.ball(6.4, M.barkD, 0, 8, 0, { s: [1, 1.35, 1] });
      for (let i = 0; i < 26; i++) {
        const v = 1 - ((i + 0.5) / 26) * 1.6,
          w = i * 2.4,
          q = Math.sqrt(1 - v * v);
        a.ball(1.5, i % 3 ? M.cream : M.venom, cos(w) * q * 6.2, 8 + v * 8.4, sin(w) * q * 6.2, { s: [1, 1.3, 1] });
      }
      const husk = [];
      for (let i = 0; i <= 8; i++) {
        const u = i / 8;
        husk.push([sin(u * PI * 0.92) * 8.5 + 0.6, u * 27, 0]);
      }
      for (const z of [-1, 0, 1])
        b.tube(
          husk.map(([x, h], i) => [x - Math.abs(z) * 0.8, h, z * 4.4 * sin((i / 8) * PI)]),
          z ? 2 : 2.7,
          z ? M.leaf[2] : M.leaf[1],
          16,
          6,
        );
      b.spike([1.6, 25, 0], [-1, 33, 0], 1.6, M.barkD, 5);
    },
    // Steam Vent: two copper horns on boiler pipes blow the steam forward.
    steam({ a, y, h }) {
      const u = Math.max(8, h - y + 12);
      for (const e of [-1, 1]) {
        a.tube(
          [
            [-6, -20, e * 17],
            [-7, u * 0.4, e * 19],
            [-5, u, e * 19],
            [4, u + 5, e * 18],
            [12, u + 3, e * 16],
          ],
          3,
          M.copper,
          26,
          10,
        );
        a.turn(
          [
            [3, 0],
            [3.4, 3],
            [5.4, 7],
            [9.6, 11],
            [10.2, 12],
            [8.6, 11.4],
            [4.4, 7],
            [0, 5],
          ],
          20,
          M.copper,
          11,
          u + 3.4,
          e * 16.4,
          { rz: -PI / 2 - 0.16, ry: 0.12 * e, smooth: true },
        );
        a.torus(9.9, 0.9, M.gold, 22.8, u + 1.6, e * 14.9, { rx: 0, ry: PI / 2 + 0.12 * e, seg: 20 });
        for (const v of [-14, -6, 2]) a.torus(3.5, 0.9, M.gold, -6.6, v, e * 18, { seg: 10 });
        a.torus(4, 0.8, M.red[0], -6, u * 0.55, e * 23.4, { rx: 0, seg: 12 });
      }
    },
    // Storm Conduit: two pylons of ice carry a bridge of lightning over the tower.
    conduct({ a, ice: q, top, y, cloud }) {
      const h = pylon(top, y, cloud);
      q.spike([0, -10, 0], [0, h - 9, 0], 4.4, M.ice, 6, 0);
      for (let i = 0; i < 4; i++) {
        const w = (i / 4) * TAU + 0.4;
        q.spike([cos(w) * 3, -8, sin(w) * 3], [cos(w) * 7, 4 + 6 * (i % 2), sin(w) * 7], 2.4, M.ice, 5);
      }
      for (const v of [0.25, 0.5]) a.torus(5.4 - v * 4, 1, M.gold, 0, v * h - 3, 0, { seg: 10 });
      for (const w of [0, TAU / 3, (2 * TAU) / 3])
        a.tube(
          [
            [cos(w) * 2, h - 18, sin(w) * 2],
            [cos(w) * 6, h - 10, sin(w) * 6],
            [cos(w) * 4, h - 3, sin(w) * 4],
          ],
          0.8,
          M.gold,
          12,
          6,
        );
      a.ball(3.8, M.arcane, 0, h - 5, 0);
    },
    // Winterbloom: a lotus of ice opens round the tower's head.
    numb({ ice: q }) {
      q.spike([0, 0, 0], [5.5, 13, 0], 4.6, M.ice, 6, 5);
      q.spike([5.5, 13, 0], [4, 29, 0], 5, M.ice, 6);
    },
    // Plasma Coil: hoops of copper wire spin round the head and hold a ring of pink fire.
    plasma({ a }) {
      a.torus(1, 0.075, M.copper, 0, 0, 0, { rx: 0, seg: 46, ts: 5 });
      a.torus(1, 0.035, M.arcane, 0, 0, 0.075, { rx: 0, seg: 46, ts: 3 });
      a.torus(1, 0.035, M.arcane, 0, 0, -0.075, { rx: 0, seg: 46, ts: 3 });
      for (let i = 0; i < 12; i++) {
        const w = (i / 12) * TAU;
        a.box(0.09, 0.19, 0.2, i % 3 ? M.bronzeD : M.gold, cos(w), sin(w) - 0.095, 0, { b: 0.02 });
      }
    },
    // Ember Briar: three crooked briars, a seed pod of embers hangs from each.
    scatter({ a, b, y, top }) {
      const h = Math.max(24, top - y + 4);
      round(
        3,
        (x, z, w, i) => {
          const q = h * [1, 0.72, 0.86][i];
          K.briar(
            a,
            [
              [x * 14, -12, z * 14],
              [x * 20, q * 0.35, z * 20],
              [x * 17, q * 0.8, z * 17],
              [x * 21, q, z * 21],
              [x * 27, q * 0.86, z * 27],
            ],
            2.7,
            0.9,
            M.briar[i],
            { thorns: 14, leaves: 5, id: i + 2, size: 1.5 },
          );
        },
        0.25,
      );
      b.turn(
        [
          [0, -11],
          [2.6, -9.6],
          [4.4, -5.6],
          [3.4, -1.8],
          [0.7, 0],
          [0, 0],
        ],
        8,
        M.lava,
        0,
        0,
        0,
      );
      round(5, (x, z) =>
        b.tube(
          [
            [x * 0.6, 0.4, z * 0.6],
            [x * 4.4, -2.6, z * 4.4],
            [x * 5, -6.4, z * 5],
            [x * 1.6, -11.8, z * 1.6],
          ],
          0.8,
          M.barkD,
          10,
          5,
        ),
      );
    },
    // Thunder Vine: one tendril winds up round the tower and beyond, and light climbs from bulb to bulb.
    quicken({ a, b, r, y, top }) {
      const pts = [],
        E = top + 20;
      for (let i = 0; i <= 30; i++) pts.push(coil(i / 30, r, E));
      K.taper(a, pts, 2.7, 0.8, M.briar[2], 110, 7);
      for (let i = 0; i < 34; i++) {
        const p = coil((i + 0.5) / 34, r + 2, E);
        a.add(new W.T.OctahedronGeometry(1, 0), M.leaf[i % 3], p[0], p[1] + 1.6, p[2], {
          ry: i * 2.4,
          rx: 0.5,
          s: [3, 0.6, 1.7],
        });
      }
      b.ball(2.7, M.volt, 0, 0, 0, { s: [1, 1.25, 1] });
      b.turn(
        [
          [2.4, 1.2],
          [1.4, 3],
          [0, 3.6],
        ],
        6,
        M.leaf[0],
        0,
        0,
        0,
      );
    },
  };
  // The way of the Thunder Vine: 2.6 turns, wide at the foot, drawn together above the head.
  function coil(u, r, E) {
    const w = u * TAU * 2.6 + 0.4,
      q = lerp(r + 5, 5, ss(0.45, 1, u) * 0.9 + 0.1 * u);
    return [cos(w) * q, 2 + u * E, sin(w) * q];
  }

  const pose = {
    pierce(f, q) {
      const back = 5 * S.kick;
      stand(0, q.nest ? q.nest - 11 : q.h + 1, 0, S.yaw, 0.92); // round the rim of a nest, where nothing hides it
      part(f.a, 11 - back * 0.5, 0, 0);
      const pull = 13 * S.draw * (1 - 0.4 * S.idle);
      for (const e of [-1, 1]) link(P.rod, 8 - back * 0.5, 2, e * 31.4, 8 - pull, 2.6, 0, 0.42, 0.9, 0.82, 0.6);
      const on = ss(0.25, 0.5, S.draw); // the next bolt slides in
      if (on > 0.02) part(f.b, 15 - pull - 8 * (1 - on), 0, 0, 0, 0, on, 0.3 * S.ant);
    },
    splinter(f, q) {
      const y = q.top + 7 + 1.2 * sin(S.time * 1.3 + S.seed),
        go = shot(170),
        grow = S.since < 170 ? 1 - go : ss(0.2, 0.75, S.draw);
      stand(0, y, 0, S.yaw);
      part(f.a, 0, -4, 0, S.time * 0.6);
      for (let i = -1; i <= 1; i++) {
        const w = i * 0.62;
        if (grow > 0.03)
          ice(
            f.ice,
            cos(w) * (4 + 26 * go * (S.since < 170)),
            0,
            sin(w) * (4 + 26 * go * (S.since < 170)),
            -w,
            0.16,
            0.86 * grow,
            1 + 0.5 * S.ant,
          );
      }
      halo(0, 0, 0, 24, C.pure.frost, 0.08 + 0.2 * S.flash);
    },
    kindled(f, q) {
      const wide = 1 + 0.16 * S.flash;
      stand(0, q.h + 3, 0, S.yaw);
      part(f.a, 23, 0, 0, 0, 0, wide, 0.4 + S.flash);
      for (let i = 0; i < 9; i++) {
        const w = (i / 9) * TAU + 0.35,
          r = 11.5 * wide;
        flame(23, cos(w) * r - 1, sin(w) * r, 5.4, (9 + 2 * sin(S.time * 7 + i * 2)) * (1 + 0.5 * S.flash), i);
      }
      halo(23, 0, 0, 22, C.fire, 0.1 + 0.3 * S.flash);
    },
    static(f, q) {
      stand(0, q.y, 0, PI / 4);
      part(f.a, -11, 0, 0);
      const n = S.count % 5,
        full = S.count && !n && S.since < 420; // the fifth: all of them at once, and the bolt
      for (let i = 0; i < 5; i++) {
        const y = q.top - q.y + [4, 13, 22, 13, 4][i] + 2,
          z = (i - 2) * 9.5,
          on = full || i < n;
        put(P.orb, -11, y, z, S.time, 0, on ? 3.9 + (full ? 1.5 : 0) : 2.6, on ? 1.15 : 0.16, 0, 0);
        if (on) halo(-11, y, z, full ? 14 : 9, C.lightning, full ? 0.34 : 0.22);
        if (full && i)
          arc(-11, y, z, -11, q.top - q.y + [4, 13, 22, 13, 4][i - 1] + 2, z - 9.5, 4, 2, 0.45, tick(18) + i, 1, false);
      }
    },
    pin(f, q) {
      stand(0, q.y, 0, PI / 4);
      const bend = 0.05 * S.kick;
      part(f.a, 0, 0, 0, 0, 0, 1, 0, 1 - bend, 0, 1 + bend);
      const h = Math.max(26, q.top - q.y + 8),
        n = S.count % 3,
        all = S.count && !n && S.since < 700;
      for (let i = 0; i < 3; i++) {
        const mid = i === 2,
          open = all ? 1 : i < n ? 0.8 : 0.22;
        stand(0, q.y, 0, PI / 4);
        K.shift(mid ? 1 : 1, mid ? h + 2 : h * 0.6, mid ? 0 : i ? 25 : -25);
        for (let j = 0; j < 7; j++)
          part(P.petal[1], 0, 0, 0, (j / 7) * TAU, -1.15 * open, mid ? 1.05 : 0.8, 0.1 + 0.5 * all);
        for (let j = 0; j < 5; j++)
          part(P.petal[2], 0, 0.6, 0, ((j + 0.5) / 5) * TAU, -0.8 * open, mid ? 0.6 : 0.46, 0.2);
      }
    },
    frostbomb(f, q) {
      const hit = shot(260),
        out = S.since < 260 ? 1 + 0.45 * sin(hit * PI) : 1,
        y = q.top + 15 + 1.4 * sin(S.time * 1.1 + S.seed);
      stand(0, y, 0, S.time * 0.35);
      part(f.a, 0, 0, 0, 0, 0.3, 0.95);
      ice(f.ice, 0, 0, 0, 0, 0.3, 0.95 * out, 1 + 0.5 * S.ant + S.flash);
      halo(0, 0, 0, 30, C.pure.frost, 0.08 + 0.3 * S.flash);
    },
    pool(f, q) {
      const u = Math.max(14, q.h - q.y + 20);
      stand(0, q.y, 0, PI / 4);
      part(f.a);
      for (const e of [-1, 1]) {
        const swing = 0.09 * sin(S.time * 1.7 + e) + 0.5 * S.kick;
        stand(0, q.y, 0, PI / 4);
        K.shift(0, u, e * 26);
        part(f.b, 0, 0, 0, 0, swing, 1, 0.3 + 0.5 * S.flash);
        const x = sin(swing) * 12,
          y = -12 * cos(swing);
        flame(x, y, 0, 9, 13 * (1 + 0.5 * S.flash), e);
        const v = (S.time * 0.8 + e * 0.23 + 1) % 1; // a burning drop
        put(P.core, x * 1.6, y - 9 - 26 * v * v, 5 * e, 0, 0, 1.5 * (1 - 0.5 * v), 1, 1, 1, 2.6);
      }
    },
    sparks(f, q) {
      const y = q.y + 4 + 1.2 * S.kick;
      stand(0, y, 0, S.time * 0.25);
      part(f.a, 0, 0, 0);
      const go = S.since < 380 ? sin(shot(380) * PI) : 0;
      for (let i = 0; i < 3; i++) {
        const w = (i / 3) * TAU + S.time * 1.1 + 1.6 * easeOut(shot(800)),
          r = 24 + 17 * go,
          x = cos(w) * r,
          z = sin(w) * r,
          h = 7.5 + 7 * go;
        part(f.b, x, h, z, -w, S.time * 2, 1 + 0.25 * go, 0.4 + 0.6 * S.flash);
        halo(x, h, z, 10 + 9 * go, C.violet, 0.3 + 0.4 * go);
        if (go || H(tick(9), i) > 0.55)
          arc(x, h, z, cos(w - 0.5) * 24, 2, sin(w - 0.5) * 24, 4, 2.2, 0.36, tick(15) + i * 5, 1, false);
      }
    },
    seeds(f, q) {
      const open = Math.max(S.since < 700 ? 1 - ss(0.3, 1, shot(700)) : 0, 0.16 + 0.04 * sin(S.time * 1.6));
      stand(-9, q.top + 2, -9, S.time * 0.1);
      part(f.a, 0, 0, 0, 0, 0, 1, 0.1 + 0.5 * S.flash);
      round(5, (x, z, w) => part(f.b, x * 1.6, 0, z * 1.6, -w, -0.95 * open, 0.98));
      if (S.since < 500)
        round(6, (x, z, w, i) => {
          const u = shot(500);
          spark(x * 22 * u, 14 + 20 * sin(u * PI) + (i % 2) * 5, z * 22 * u, 1.7 * (1 - u), 1.1, 1.8, 0.3, w);
        });
    },
    steam(f, q) {
      const u = Math.max(8, q.h - q.y + 12),
        puff = 1 + 0.07 * sin(S.time * 9) * (1 - S.idle) + 0.12 * S.flash;
      stand(0, q.y, 0, S.yaw);
      part(f.a, -2 * S.kick, 0, 0, 0, 0, 1, 0.25 * S.flash, puff > 1 ? 1 + (puff - 1) * 0.4 : 1);
      const n = S.idle > 0.6 ? 2 : 4;
      for (const e of [-1, 1])
        for (let i = 0; i < n; i++) {
          const v = (S.time * (S.idle > 0.6 ? 0.5 : 1.5) + i / n + (e > 0 ? 0.3 : 0)) % 1;
          put(P.smoke, 23 + 20 * v, u + 1.4 + 3 * v, e * (15 + 2 * v), 0, 0, 4 + 8 * v, 0.5 * (1 - v), 2);
        }
    },
    conduct(f, q) {
      const h = pylon(q.top, q.y, q.cloud);
      for (const e of [-1, 1]) {
        side(e, 21, A);
        stand(A.x, q.y, A.z, e > 0 ? 0.4 : 2);
        part(f.a, 0, 0, 0, 0, 0, 1, S.flash);
        ice(f.ice, 0, 0, 0, 0, 0, 1, 1 + 0.4 * S.ant + S.flash);
        halo(0, h - 5, 0, 13, C.violet, 0.3 + 0.4 * S.flash);
      }
      stand(0, q.y, 0, PI / 4);
      const c = tick(14),
        up = h + 7 + 3 * sin(S.time * 1.2);
      if (q.cloud) {
        // the pylons end under the cloud and feed it
        for (const e of [-1, 1])
          for (let i = 0; i < 2; i++)
            arc(0, h - 5, e * 21, 0, h + 9, e * 9, 4, 2.2, 0.6 + 0.4 * S.flash, c + i * 31 + e * 7, 1, i === 0);
        return;
      }
      for (let i = 0; i < 2; i++) {
        arc(0, h - 5, -21, 0, up, 0, 5, 2.2, 0.55 + 0.4 * S.flash, c + i * 31, 1, i === 0);
        arc(0, up, 0, 0, h - 5, 21, 5, 2.2, 0.55 + 0.4 * S.flash, c + i * 31 + 7, 1, i === 0);
      }
    },
    numb(f, q) {
      const wide = clamp01(
          0.42 +
            0.1 * sin(S.time * 0.9 + S.seed) +
            0.5 * (S.since < 900 ? 1 - ss(0.35, 1, shot(900)) : 0) -
            0.3 * S.ant,
        ),
        r = Math.max(13, q.r - 1);
      stand(0, q.y - 3, 0, S.time * 0.08);
      for (const [n, ph, s, o, r0] of [
        [7, 0, 0.84, 0.75, r - 2],
        [6, 0.5, 0.7, 0.5, r - 5],
      ])
        round(n, (x, z, w) => ice(f.ice, x * r0, 0, z * r0, -w, -o * wide - 0.08, s, 0.95 + 0.4 * S.flash), ph);
      // A collar of rosy petals under the ice: two of these side by side stay two flowers.
      round(
        9,
        (x, z, w) => part(P.petal[1], x * (r - 4), 2, z * (r - 4), -w, -1 - 0.4 * wide, 1.35, 0.3 * S.flash),
        0.5,
      );
      halo(0, 10, 0, 40, C.pure.frost, 0.07 + 0.16 * S.flash);
    },
    plasma(f, q) {
      const y = Math.max(q.h, (q.h + q.top) / 2),
        w = S.time * 1.2 + 2.4 * easeOut(shot(600)),
        r = 24 * (1 + 0.1 * S.flash);
      stand(0, y, 0, 0);
      part(f.a, 0, 0, 0, w, 0, r, 0.3 + S.flash, r, 0.35);
      part(f.a, 0, 0, 0, -w * 0.8 + 1.2, 0, r * 0.84, 0.3 + S.flash, r * 0.84, -0.5);
      for (let i = 0; i < 3; i++) {
        const a = w * 1.6 + (i / 3) * TAU,
          b = a + 1.9;
        arc(
          cos(a) * r * 0.86,
          sin(a * 1.3) * 12,
          sin(a) * r * 0.86,
          cos(b) * r * 0.86,
          sin(b * 1.3) * 12,
          sin(b) * r * 0.86,
          5,
          3,
          0.42,
          tick(15) + i * 9,
          1,
          false,
        );
      }
      halo(0, 0, 0, 36, C.hell, 0.1 + 0.25 * S.flash);
    },
    scatter(f, q) {
      const h = Math.max(24, q.top - q.y + 4);
      stand(0, q.y, 0, 0);
      part(f.a);
      round(
        3,
        (x, z, w, i) => {
          const y = h * [1, 0.72, 0.86][i] * 0.86,
            swing = 0.12 * sin(S.time * 1.5 + i * 2) + 0.35 * S.kick;
          part(f.b, x * 27, y, z * 27, -w, swing, 1.15, 0.3 + 0.7 * S.flash);
          flame(x * 27, y - 10, z * 27, 6, 13 * (1 + 0.6 * S.flash), i);
          for (let j = 0; j < 3; j++) {
            const u = (S.time * 0.4 + j / 3 + i * 0.21) % 1; // embers and spores drift off
            spark(
              x * (27 + 14 * u),
              y - 8 + 18 * u,
              z * (27 + 14 * u) + 4 * sin(u * 6 + j),
              1.3 * sin(u * PI),
              j === 1 ? 0.7 : 2.2,
              j === 1 ? 1.9 : 0.8,
              0.12,
              u * 6,
            );
          }
        },
        0.25,
      );
    },
    quicken(f, q) {
      stand(0, 0, 0, 0);
      part(f.a);
      const run = S.since < 420 ? shot(420) : (S.time * 0.45) % 1.3,
        E = q.top + 20;
      for (let i = 0; i < 9; i++) {
        const u = (i + 1) / 9.4,
          p = coil(u, q.r, E),
          k = Math.max(0, 1 - Math.abs(run - u) * 6);
        part(f.b, p[0] * 1.06, p[1] - 1.5, p[2] * 1.06, 0, PI, 0.9 + 0.5 * k, k, 0.9 + 0.5 * k);
        if (k > 0.05) halo(p[0] * 1.06, p[1], p[2] * 1.06, 12, C.lightning, 0.5 * k);
      }
      const p = coil(1, q.r, E);
      put(P.orb, p[0], p[1] + 3, p[2], S.time, 0, 3.6 + 2 * S.flash, 1, 0, 0);
      if (S.since < 160) arc(p[0], p[1] + 3, p[2], cos(S.yaw) * 14, q.h, sin(S.yaw) * 14, 6, 3, 0.5, tick(20), 1);
    },
  };
  // How high a crest reaches over the middle of the tower. What floats there (The Champion's crown) keeps above it; the pairs
  // that are left out have nothing in the middle.
  const peak = {
    splinter: (q) => q.top + 24,
    static: (q) => q.top + 32,
    pin: (q) => q.y + Math.max(26, q.top - q.y + 8) + 16,
    frostbomb: (q) => q.top + 36,
    pool: (q) => q.y + Math.max(14, q.h - q.y + 20) + 12,
    seeds: (q) => q.top + 42,
    conduct: (q) => (q.cloud ? 0 : q.y + pylon(q.top, q.y, 0) + 18),
    plasma: (q) => Math.max(q.h, (q.h + q.top) / 2) + 30,
    quicken: (q) => q.top + 28,
  };
  return { build, pose, peak };
};
