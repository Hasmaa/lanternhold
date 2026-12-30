// World 3D: the five bosses, drawn by e.boss.id: warden, tidemother, kiln, briar, king. Same kit as foe_figures.js.
//
// Extra SPEC fields of a boss: boss: true; vein and coreBy: strength of the light in its cracks and of its core in the first,
// second and third phase and once fallen; veinCol; light: [colour, strength, height] of the lamp it carries, lightBy by phase;
// step(x, y, z, s, sc) at each footfall; act: what it does.
//   act.pose(c)      every frame while it lives: adds to c.P (lean, crouch, fall, side, hop, y, roar ...)
//   act.phase(c, n)  once, when phase n (1 or 2) begins: what breaks off
//   act.fell(c)      once, when it dies: everything that flies, timed ahead
//   act.fall(c)      every frame of the death, c.u runs 0..1
//   act.fx(c)        every frame: mist, embers, lamplight
// c also holds wind (0..1, winding up a spell), strike (its release), spell, ph (0..3), greet (the show pose), x y z, fx fz.
'use strict';

(globalThis.FOE_FIGURES || (globalThis.FOE_FIGURES = [])).push((K) => {
  const {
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
    PI,
    CRACK,
    WATER,
    NIGHT,
    clamp01,
    bump,
    bit,
    mark,
    chunk,
    shatter,
    puff,
    decal,
    halo,
    light,
    flash,
  } = K;
  const { SMOKE, EMBER, DUST, MIST, GLINT, GOLD, WATERDROP, HEX, SHRED, SHOCK, SCORCH, EARTH, FOAM, LAMP } = K;
  const sheet = K.sheet,
    sin = Math.sin,
    cos = Math.cos,
    rnd = Math.random,
    sm = (a, b, v) => W.smooth(a, b, v);
  const only = (a, b, c, d = c) => ({ by: [a, b, c, d] });
  const dustRing = (c, n, r, v, wait) => {
    for (let q = 0; q < n; q++) {
      const a = (q / n) * 6.283;
      bit(DUST, c.x + cos(a) * r, c.y + 3, c.z + sin(a) * r, cos(a) * v, 10, sin(a) * v, 1200, 5, 17, 0.5, wait);
    }
  };

  const BUILD = {
    // ---------- the Warden: a gatehouse that walks. His shield is the castle door, his weapon its key. ----------
    warden(g) {
      const plate = steel(0x7886a6),
        dark = steel(0x3a435c),
        brass = steel(0xe9a93a),
        teal = M(0x149a94, 0.8),
        tealD = M(0x0b5a60, 0.85),
        wood = M(0x8a5230, 0.8),
        woodD = M(0x5c3420, 0.85),
        iron = steel(0x2c3142),
        amber = M(0xffb02e, 0.3, 0, 2.3),
        hole = M(0x0a0c16, 0.9),
        slate = M(0x2f5fa8, 0.6);
      for (const s of [-1, 1]) {
        const leg = joint(g, -1, 25, s * 9, [0, 0, 0.42], s > 0 ? 0 : PI, 2.6);
        limb(leg, 8, 6.4, 13, dark);
        lathe(
          leg,
          [
            [0, -20],
            [7.6, -19.6],
            [8.6, -15],
            [6.6, -9],
            [0, -8.6],
          ],
          plate,
          0,
          0,
          0,
          { seg: 26 },
        );
        ball(leg, 5.4, brass, 4.6, -8.4, 0, { s: [0.7, 1, 1] });
        rbox(leg, 18, 6.6, 13, 2.4, plate, 2.6, -21.6, 0);
        rbox(leg, 5, 4.2, 13.6, 1.6, brass, 10.4, -21.8, 0, { ink: 0.6 });
      }
      const b = joint(g, 0, 26, 0, [0.03, 0.06, 0], 0);
      lathe(
        b,
        [
          [0, -7],
          [16.4, -6.4],
          [14.8, 1],
          [12.6, 5],
          [0, 6],
        ],
        dark,
        0,
        0,
        0,
        { s: [0.88, 1, 1.12] },
      );
      for (let i = 0; i < 7; i++) {
        const a = -1.5 + i * 0.5;
        rbox(b, 2.2, 10.6, 8.4, 0.9, i % 2 ? plate : teal, cos(a) * 14.4, -3, sin(a) * 17, {
          rot: [0, -a, 0.14],
          ink: 0.7,
        });
      }
      ball(b, 18, plate, -0.6, 18, 0, { s: [0.84, 0.9, 1.2], seg: 48, seg2: 32 });
      ringG(b, 13.2, 1.9, brass, 0, 4, 0, { rot: [PI / 2, 0, 0], s: [0.92, 1.14, 1] });
      // The gate in his chest: light behind a portcullis.
      rbox(b, 5, 19, 19, 2, brass, 12.4, 18, 0);
      rbox(b, 4, 16, 16, 1.4, hole, 13.6, 18, 0, { ink: 0 });
      rbox(b, 1.4, 13.6, 13.6, 1, amber, 14.9, 18, 0, { ink: 0 });
      for (const z of [-5.4, -1.8, 1.8, 5.4]) {
        limb(b, 0.95, 0.95, 14.6, iron, 16.4, 25.4, z, { ink: 0.4, seg: 10 });
        spike(b, 1.2, 3.2, iron, 16.4, 9.8, z, { rot: [PI, 0, 0], ink: 0.3 });
      }
      for (const y of [13.6, 18.2, 22.8]) rbox(b, 1.4, 1.5, 15.4, 0.5, iron, 16.4, y, 0, { ink: 0.3 });
      const ky = joint(b, 10, 2, 13, [0.22, 0, 0.26], 0.8, 0, 0, 0.03);
      ringG(ky, 4, 0.8, brass, 0, -3.4, 0, { ink: 0.6 });
      for (const [r, l] of [
        [-0.5, 9],
        [0, 11],
        [0.5, 8],
      ]) {
        limb(ky, 0.7, 0.7, l, steel(0xc8d0de), sin(r) * 3, -6, 0, { rot: [0, 0, r], ink: 0.5 });
        rbox(ky, 2.6, 2, 0.9, 0.3, steel(0xc8d0de), sin(r) * (3 + l) + 1, -6 - cos(r) * (l - 1), 0, {
          rot: [0, 0, r],
          ink: 0.4,
        });
      }
      const cape = joint(g, -12.5, 51, 0, [0, 0, 0.1], 0.9, 0, 0, 0.028);
      sheet(
        cape,
        14,
        12,
        (u, v) => {
          const z = (u - 0.5) * (31 + 11 * v),
            hem = v > 0.88;
          return [
            -3 - 11 * v - 2.2 * sin(u * PI * 5) * v + 7 * (u - 0.5) * (u - 0.5) * 4,
            -43 * v - 1.4 * Math.abs(sin(u * PI * 6)) * (v > 0.9 ? 1 : 0),
            z,
            hem ? 5 : 0.7 + 0.5 * (1 - v),
            hem ? 1.15 : 0.7 + 0.5 * (1 - v),
            hem ? 0.35 : 0.75 + 0.4 * (1 - v),
          ];
        },
        teal,
        { off: [0.8, 0, 0], ink: 1.1 },
      );
      for (const s of [-1, 1]) {
        const arm = joint(
          g,
          0,
          50,
          s * 20.5,
          [0, 0, s > 0 ? 0.3 : 0.1],
          s > 0 ? PI : 0,
          0,
          0,
          0,
          s > 0
            ? { roar: [-0.5, 0, 1.5], cheer: [-0.25, 0, 2.5], strike: [0.1, 0, 0.35] }
            : { roar: [0.3, 0, 0.2], cheer: [0.1, 0, 0.5], strike: [0, 0, 0.3] },
        );
        lathe(
          arm,
          [
            [0, -5],
            [9.4, -4.6],
            [10.6, -1],
            [10.2, 6],
            [11.2, 7],
            [11.2, 8.6],
            [0, 8.8],
          ],
          plate,
          0,
          0,
          s * 1.4,
          { hard: 1, seg: 28 },
        );
        ringG(arm, 10.6, 1.1, brass, 0, -2.6, s * 1.4, { rot: [PI / 2, 0, 0], ink: 0.6 });
        for (let i = 0; i < 6; i++) {
          const a = (i * PI) / 3 + 0.5;
          rbox(arm, 4.2, 5, 5.4, 0.9, plate, cos(a) * 9, 10.4, s * 1.4 + sin(a) * 9, { rot: [0, -a, 0] });
        } // battlements
        limb(arm, 6.6, 5.2, 12, dark, 0, -2, s * 0.6, { rot: [0, 0, 0.24] });
        lathe(
          arm,
          [
            [0, -13],
            [5.2, -12.6],
            [7.6, -9],
            [6.6, 0],
            [0, 0.6],
          ],
          plate,
          3.4,
          -12,
          s * 0.6,
          { rot: [0, 0, 0.42] },
        );
        ball(arm, 5.8, dark, 9, -25, s * 0.6);
      }
      // Left arm: the door. When it breaks, a splintered half of it stays on his arm.
      const L = g.children.filter((o) => o.userData.rig && o.position.z < -20)[0],
        R = g.children.filter((o) => o.userData.rig && o.position.z > 20)[0];
      const planks = (p, n, h0, jag) => {
        for (let i = 0; i < n; i++) {
          const z = (i - (n - 1) / 2) * 6.1,
            h = jag ? h0 * (0.55 + 0.5 * W.hash2(i, 5)) : h0 - Math.abs(i - (n - 1) / 2) ** 2 * 1.1;
          rbox(p, 4, h, 6, 0.9, i % 2 ? wood : M(0x9c6238, 0.8), 0, (h - h0) / 2, z, { ink: 0.8 });
          if (jag)
            for (const o of [-1.6, 1.4])
              spike(p, 1.4, 7, M(0xd8a060, 0.8), 0, h - h0 / 2 + 1.4, z + o, { rot: [o * 0.12, 0, 0], ink: 0.5 });
        }
      };
      const door = joint(L, 17, -21, 5, [0.02, 0, 0.03], 0.5, 0, 0, 0, only(1, 0, 0)),
        D = new T.Group();
      D.rotation.set(0, -0.16, 0.04);
      door.add(D);
      D.scale.setScalar(0.9);
      planks(D, 6, 52);
      for (const y of [-18, 0, 16]) {
        rbox(D, 5.6, 4.4, 38, 1, iron, 0, y, 0);
        for (let i = 0; i < 6; i++) ball(D, 1.25, brass, 3.1, y, (i - 2.5) * 6.6, { ink: 0.3 });
      }
      ball(D, 5, brass, 3, 8.6, 0, { s: [0.6, 1, 1] });
      ringG(D, 5, 1.2, brass, 4.8, 3.6, 0, { rot: [0, PI / 2, 0] });
      rbox(D, 1, 9, 3.2, 0.4, hole, 2.4, -9.6, 0, { ink: 0 });
      rbox(D, 0.8, 7, 1.7, 0.4, amber, 2.9, -9.6, 0, { ink: 0 });
      const half = joint(L, 17, -17, 7, [0.02, 0, 0.03], 0.5, 0, 0, 0, only(0, 1, 1)),
        H = new T.Group();
      H.rotation.set(0, -0.16, 0.16);
      half.add(H);
      planks(H, 5, 30, true);
      rbox(H, 5.6, 4.4, 31, 1, iron, 0, -8, 0);
      for (let i = 0; i < 5; i++) ball(H, 1.25, brass, 3.1, -8, (i - 2) * 6.6, { ink: 0.3 });
      // Right arm: the key.
      const S = new T.Group();
      S.position.set(9.4, -25, 1);
      S.rotation.set(0, 0, 0.1);
      R.add(S);
      limb(S, 2.1, 2.1, 62, brass, 0, 42, 0);
      for (const y of [30, 33.4, -4, 6]) ringG(S, 2.6, 0.9, dark, 0, y, 0, { rot: [PI / 2, 0, 0], ink: 0.4 });
      for (const [x, y] of [
        [0, -25],
        [-5.6, -20],
        [5.6, -20],
      ])
        ringG(S, 4.4, 1.6, brass, x, y, 0);
      rbox(S, 18, 5.4, 4.4, 1.1, brass, 10, 39, 0);
      rbox(S, 5, 9, 4.4, 1, brass, 17, 34.6, 0);
      rbox(S, 4.6, 7, 4.4, 1, brass, 8.6, 34.6, 0);
      rbox(S, 13, 5, 4.4, 1.1, brass, 8, 28.4, 0);
      rbox(S, 4.6, 6, 4.4, 1, brass, 12.6, 25, 0);
      ball(S, 3.4, brass, 0, 43, 0);
      // Head: the gate tower, with a roof at first and a watch fire after.
      const h = joint(g, 3, 53, 0, [0.03, 0.05, 0.03], 0.7, 0, 0, 0, {
        look: 0.8,
        roar: [0, 0, 0.3],
        cheer: [0, 0, 0.22],
        size: 1.12,
      });
      lathe(
        h,
        [
          [0, -2],
          [9.4, -1.6],
          [10.4, 1.4],
          [9.8, 3],
          [9.6, 14],
          [11.2, 15.6],
          [11.2, 18],
          [0, 18.2],
        ],
        plate,
        0,
        0,
        0,
        { hard: 1, seg: 30 },
      );
      ringG(h, 10, 1, brass, 0, 2.4, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
      ringG(h, 10.4, 0.9, brass, 0, 14.6, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
      for (let i = 0; i < 7; i++) {
        const a = (i * PI * 2) / 7;
        rbox(h, 3.6, 4.8, 4.8, 0.8, plate, cos(a) * 9.4, 19.6, sin(a) * 9.4, { rot: [0, -a, 0] });
      }
      rbox(h, 6, 8, 15, 1.6, hole, 6.4, 7.8, 0, { ink: 0.5 });
      for (const s of [-1, 1])
        rbox(h, 1.4, 3.6, 4.4, 1, M(0xffc23a, 0.3, 0, 2.8), 9.4, 8.6, s * 3.7, { rot: [s * -0.25, 0, 0], ink: 0 });
      for (const z of [-6, 0, 6]) limb(h, 0.8, 0.8, 9, iron, 10, 12.4, z, { ink: 0.3, seg: 8 });
      rbox(h, 2.4, 3, 17, 1, brass, 9.4, 13, 0, { ink: 0.7 });
      const roof = joint(h, 0, 19, 0, [0, 0, 0], 0, 0, 0, 0, only(1, 0, 0));
      lathe(
        roof,
        [
          [11.6, 0],
          [10.4, 0.6],
          [6.4, 8],
          [2.6, 17],
          [0.4, 24],
          [0, 25],
        ],
        slate,
        0,
        0,
        0,
        { seg: 24 },
      );
      ringG(roof, 11, 1, brass, 0, 0.6, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
      limb(roof, 0.7, 0.7, 11, brass, 0, 33, 0, { ink: 0.6 });
      const pen = joint(roof, 0, 32, 0, [0, 0.35, 0.08], 0, 0, 1.4, 0.06);
      sheet(pen, 7, 3, (u, v) => [-15 * u, (v - 0.5) * 7 * (1 - u), 1.2 * sin(u * 6)], teal, {
        off: [0, 0, 0.5],
        ink: 0.7,
      });
      const fire = joint(h, 0, 18, 0, [0.1, 0, 0.1], 0, 0, 2.2, 0.05, only(0, 1, 1));
      for (let i = 0; i < 9; i++) {
        const a = i * 0.7,
          r = i ? 4.6 : 0;
        lathe(
          fire,
          [
            [0, 0],
            [3.4, 1.4],
            [2.6, 5],
            [0.6, 10 + 5 * W.hash2(i, 4)],
            [0, 14 + 7 * W.hash2(i, 4)],
          ],
          i % 3 ? M(0xff8a1e, 0.4, 0, 2.2) : M(0xffd85a, 0.4, 0, 2.6),
          cos(a) * r,
          -1,
          sin(a) * r,
          { ink: 0, seg: 10 },
        );
      }
    },

    // ---------- the Tidemother: a drowned lady on a wave that never breaks. ----------
    tidemother(g) {
      const sea = M(0x1580a4, 0.12, 0, 0.04, WATER),
        skin = M(0x9fe8d8, 0.4),
        gown = M(0x0f4f74, 0.5),
        scale = M(0x2aa6a6, 0.35, 0.2),
        kelp = M(0x1f7a4e, 0.6),
        kelpD = M(0x0f4a3c, 0.7),
        coral = M(0xff6a5c, 0.5, 0, 0.18),
        pearl = M(0xfff4ec, 0.15, 0, 0.5),
        eye = M(0xd6fff4, 0.2, 0, 2.6),
        brass = steel(0xc98f3a),
        lamp = M(0x7dffd8, 0.2, 0, 2.3),
        foam = M(0xe9fbff, 0.6, 0, 0.25);
      const w = joint(g, 0, 0, 0, [0.05, 0, 0.045], 0, 0, 0.55, 0.004, only(1, 1.12, 1.2, 1));
      const prof = [
          [-38, 0],
          [-32, 7],
          [-21, 16],
          [-6, 25],
          [9, 32],
          [22, 33.5],
          [32, 29],
          [36, 21],
          [32, 15.5],
          [26, 18],
          [20, 17],
          [17, 10],
          [21, 3],
          [26, 0],
        ].map((q) => new T.Vector3(q[0], q[1], 0)),
        cv = new T.CatmullRomCurve3(prof),
        q3 = new T.Vector3();
      sheet(
        w,
        22,
        34,
        (u, v) => {
          cv.getPointAt(v, q3);
          const k = (u - 0.5) * 2,
            t = Math.pow(1 - k * k, 0.55),
            back = 1 - 0.34 * k * k;
          return [
            q3.x * (0.45 + 0.55 * t) * back - 9 * k * k,
            q3.y * (0.16 + 0.84 * t) * (1 + 0.05 * sin(u * 20)),
            k * 35,
            v > 0.42 && v < 0.6 ? 1.5 : 0.95,
          ];
        },
        sea,
        { one: true, ink: 1 },
      );
      for (let i = 0; i < 15; i++) {
        const k = (i / 14 - 0.5) * 1.8,
          t = Math.pow(1 - k * k * 0.9, 0.55);
        ball(
          w,
          3.1 + 1.6 * W.hash2(i, 2),
          foam,
          33 * (0.45 + 0.55 * t) * (1 - 0.34 * k * k) - 9 * k * k + 1,
          30 * (0.16 + 0.84 * t) - 1,
          k * 35,
          { s: [1.1, 0.9, 1.1], ink: 0.6 },
        );
      }
      for (let i = 0; i < 18; i++) {
        const a = (i * PI * 2) / 18;
        ball(w, 4.4 + 2.4 * W.hash2(i, 6), foam, -4 + cos(a) * 32, 0.6, sin(a) * 33, { s: [1.2, 0.5, 1.2], ink: 0.4 });
      }
      // The wave rears up behind her and curls over: her throne and her silhouette.
      const back = joint(w, -24, 2, -3, [0.03, 0, 0.05], 0.7, 0, 0.55, 0.008, only(1, 1.12, 1.24, 0.7)),
        rear = new T.CatmullRomCurve3(
          [
            [-9, 0],
            [-15, 0.3],
            [-15, 0.62],
            [-9, 0.88],
            [0, 1],
            [8, 0.97],
            [13, 0.86],
            [14, 0.74],
            [10, 0.79],
            [4, 0.81],
            [-1, 0.72],
            [-5, 0.5],
            [-5, 0.22],
            [-1, 0],
          ].map((q) => new T.Vector3(q[0], q[1] * 60, 0)),
        );
      const lip = (u, v) => {
        const k = (u - 0.44) * 2,
          t = Math.max(0.02, 1 - Math.pow(Math.abs(k), 2.4) * (k > 0 ? 0.71 : 1.42)),
          q = rear.getPointAt(v),
          c = clamp01((q.y - 20) / 34);
        return [
          q.x > -9 && c > 0
            ? -9 + (q.x + 9) * (1 - c + c * (0.3 + 0.7 * t))
            : -9 + (q.x + 9) * Math.min(1, 0.1 + t * 2),
          q.y * Math.pow(t, 0.8),
          (u - 0.5) * 66 * (1 - (0.1 * q.y) / 60),
          v > 0.62 ? 0.62 : 0.78,
        ];
      };
      sheet(back, 20, 36, lip, sea, { one: true, ink: 1 });
      for (let i = 0; i < 12; i++) {
        const u = 0.09 + i * 0.073,
          q = lip(u, 0.555);
        lathe(
          back,
          [
            [0, 0],
            [2.7, 0.6],
            [2.2, 4],
            [0, 8.6],
          ],
          foam,
          q[0] - 0.8,
          q[1] + 1,
          q[2],
          { rot: [PI, 0, 0.5], seg: 10, ink: 0.6 },
        );
        ball(back, 2.9 + 1.2 * W.hash2(i, 9), foam, q[0] - 1.6, q[1] + 2.4, q[2], { ink: 0.5, seg: 10, seg2: 7 });
      }
      for (const s of [-1, 1]) {
        // side crests rise when the rain comes
        const c = joint(w, -8, 4, s * 25, [s * 0.12, 0, 0.08], s, 0, 0.8, 0.01, only(0, 1, 1.3, 0.4));
        sheet(
          c,
          8,
          14,
          (u, v) => {
            const a = v * 2.7,
              r = 17 * (1 - 0.35 * v),
              k = 1 - Math.abs(u - 0.5) * 1.5;
            return [
              (u - 0.5) * 30,
              4 + sin(a * 0.75) * 30 * k,
              s * (6 - cos(a) * r * 0.55 * k + 3),
              v > 0.75 ? 1.9 : 1,
            ];
          },
          sea,
          { off: [0, s * -0.6, 1.5], ink: 1 },
        );
        for (let i = 0; i < 5; i++)
          ball(c, 2.6 + W.hash2(i, 7), foam, (i - 2) * 5, 27 - 3.4 * Math.abs(i - 2), s * 12, { ink: 0.6 });
      }
      const b = joint(g, 0, 28, 0, [0.04, 0.09, 0.05], 0.4, 0, 0.55, 0, {});
      lathe(
        b,
        [
          [19, -5],
          [17.6, -2],
          [11, 3],
          [7.4, 9],
          [6.4, 15],
          [7.6, 21],
          [6.4, 25],
          [3, 27.4],
          [0, 28],
        ],
        gown,
        0,
        0,
        0,
        { seg: 36, s: [0.95, 1, 1.05] },
      );
      for (let k = 0; k < 4; k++)
        for (let i = 0; i < 12 - k; i++) {
          const n = 12 - k,
            a = ((i + (k % 2) / 2) * 2 * PI) / n,
            r = [14.6, 10.6, 8.2, 7.1][k],
            y = [-0.2, 4.6, 8.6, 12.4][k];
          ball(b, 2.7 - k * 0.35, scale, cos(a) * r, y, sin(a) * r * 1.05, {
            s: [0.7, 1.15, 1],
            ink: 0.35,
            seg: 10,
            seg2: 7,
          });
        }
      ringG(b, 6.9, 1.1, pearl, 0, 14.4, 0, { rot: [PI / 2, 0, 0], ink: 0.5 });
      for (const s of [-1, 1]) {
        ball(b, 3.8, scale, 4.6, 20.4, s * 3.4, { s: [0.9, 1, 1], ink: 0.6 });
        lathe(
          b,
          [
            [0, 0],
            [4.6, 0.6],
            [5.6, 3],
            [3.4, 5.6],
            [0, 6],
          ],
          coral,
          0,
          22,
          s * 8,
          { rot: [s * 0.5, 0, 0], seg: 12 },
        );
      }
      limb(b, 2.6, 2.5, 6, skin, 0, 31, 0);
      for (let i = 0; i < 9; i++) {
        const a = -1.4 + i * 0.35;
        ball(b, 0.95, pearl, cos(a) * 5.6, 25.6 - cos(a) * 2, sin(a) * 6, { ink: 0.4, seg: 8, seg2: 6 });
      }
      const h = joint(g, 1, 58, 0, [0.05, 0.08, 0.05], 0.9, 0, 0.6, 0, {
        look: 0.9,
        roar: [0, 0, 0.35],
        cheer: [0, 0, 0.3],
        strike: [0, 0, -0.35],
        size: 1.18,
      });
      ball(h, 7.4, skin, 0, 6, 0, { s: [0.95, 1.06, 0.95] });
      ball(h, 1.1, skin, 7.2, 4.6, 0, { ink: 0 });
      tube(
        h,
        [
          [6.2, 2, -1.7],
          [6.9, 1.7, 0],
          [6.2, 2, 1.7],
        ],
        [0.3, 0.65, 0.3],
        M(0x2a6a78, 0.4),
        { n: 4, rad: 6, ink: 0 },
      );
      for (const s of [-1, 1]) {
        ball(h, 2.5, M(0x0c3a48, 0.4), 5.4, 6.4, s * 3, { s: [0.62, 0.95, 1.08], ink: 0 });
        ball(h, 1.35, eye, 6.9, 6.4, s * 3, { s: [0.5, 0.95, 1.05], ink: 0 });
        rbox(h, 0.8, 0.8, 3.6, 0.3, kelpD, 6.6, 8.5, s * 3, { rot: [s * 0.3, 0, 0], ink: 0 });
        tube(
          h,
          [
            [-1, 6, s * 6.4],
            [-2.4, 7.6, s * 10],
            [-5, 9.4, s * 13],
          ],
          [2, 1.8, 0.1],
          scale,
          { n: 6, rad: 9, ink: 0.7, s: [0.6, 1, 1] },
        );
      }
      // Hair: kelp that floats as if she were still under water.
      ball(h, 8.4, kelpD, -2.2, 7.6, 0, { s: [0.95, 0.95, 1.02] });
      for (let i = 0; i < 8; i++) {
        const a = (i / 7 - 0.5) * 2.7,
          up = 0.5 + 0.5 * cos(a * 1.2),
          j = joint(
            h,
            -3 - 3 * cos(a),
            8 + 3 * up,
            sin(a) * 6.4,
            [0.16, 0.1, 0.16],
            i * 1.3,
            0,
            0.7,
            0.03,
            only(1, 1.15, 1.35, 1),
          ),
          L = 24 + 9 * W.hash2(i, 3);
        tube(
          j,
          [
            [0, 0, 0],
            [-L * 0.3, 3 + 5 * up, sin(a) * 6],
            [-L * 0.62, -2 + 6 * up, sin(a) * 12],
            [-L, -9 + 13 * up, sin(a) * 17],
          ],
          [3.8, 3.3, 2, 0.2],
          i % 2 ? kelp : kelpD,
          { n: 11, rad: 9, s: [1, 1, 1] },
        );
        for (const q of [0.45, 0.72])
          ball(j, 1.9, i % 3 ? kelp : pearl, -L * q, 2 + 6 * up * (1 - q * 0.4), sin(a) * 17 * q + 2, {
            s: i % 3 ? [1.6, 0.4, 0.9] : [0.6, 0.6, 0.6],
            ink: 0.4,
            seg: 8,
            seg2: 6,
          });
      }
      ringG(h, 7.2, 1.1, pearl, -0.8, 11.4, 0, { rot: [PI / 2, 0, -0.12], ink: 0.6 });
      for (let i = 0; i < 5; i++) {
        const a = -1.36 + i * 0.68,
          H = i % 2 ? 11 : i === 2 ? 18 : 14,
          x = -0.8 + cos(a) * 6.8,
          z = sin(a) * 7.2,
          ox = cos(a) * 3,
          oz = sin(a) * 7;
        tube(
          h,
          [
            [x, 11, z],
            [x + ox * 0.6, 11.4 + H * 0.5, z + oz * 0.5],
            [x + ox * 0.7, 11.4 + H, z + oz],
          ],
          [1.25, 0.95, 0.2],
          coral,
          { n: 6, rad: 8, ink: 0.8 },
        );
        for (const q of [-1, 1])
          tube(
            h,
            [
              [x + ox * 0.5, 11.4 + H * 0.4, z + oz * 0.4],
              [x + ox, 11.4 + H * 0.6, z + oz * 0.6 + q * 2.4],
              [x + ox, 11.4 + H * 0.84, z + oz * 0.8 + q * 2.8],
            ],
            [0.8, 0.6, 0.2],
            coral,
            { n: 4, rad: 7, ink: 0.6 },
          );
        ball(h, 1.6, pearl, x + 0.6, 12, z, { ink: 0.4 });
      }
      const lantern = (p, x, y, z, k) => {
        const j = joint(p, x, y, z, [0.2, 0, 0.22], x + z, 0, 0.7, 0.02),
          n = new T.Group();
        n.scale.setScalar(k);
        j.add(n);
        limb(n, 0.5, 0.5, 5, brass, 0, 0, 0, { ink: 0.4 });
        lathe(
          n,
          [
            [0, 0],
            [1.4, -0.4],
            [5.4, -4],
            [5.2, -4.8],
            [0, -4.8],
          ],
          brass,
          0,
          -4,
          0,
          { hard: 1, seg: 8 },
        );
        ball(n, 4, lamp, 0, -13, 0, { s: [0.95, 1.1, 0.95], ink: 0 });
        for (let i = 0; i < 6; i++) {
          const a = (i * PI) / 3;
          limb(n, 0.5, 0.5, 8, brass, cos(a) * 4.6, -8.6, sin(a) * 4.6, { ink: 0.4, seg: 7 });
        }
        lathe(
          n,
          [
            [0, 0],
            [5.4, 0],
            [5.4, -1.4],
            [3, -3],
            [0, -3.4],
          ],
          brass,
          0,
          -16.8,
          0,
          { hard: 1, seg: 8 },
        );
      };
      const arm = (s, o) => {
        const a = joint(g, 0.6, 51, s * 8.2, [0.05, 0, 0.12], s, 0, 0.6, 0, o);
        tube(
          a,
          [
            [0, 0, 0],
            [3, -5, s * 5],
            [9, -7, s * 7.4],
            [15, -3, s * 7],
          ],
          [2.6, 2.1, 1.7, 1.3],
          skin,
          { n: 10, rad: 11 },
        );
        lathe(
          a,
          [
            [0, 0],
            [3.4, -0.4],
            [2.8, -5],
            [2.4, -6],
            [0, -6],
          ],
          gown,
          0,
          1.6,
          0,
          { rot: [s * -0.7, 0, 0.4], seg: 14 },
        );
        for (let i = -1; i <= 1; i++)
          tube(
            a,
            [
              [14.6, -3, s * 7 + i],
              [17.4, -1.6, s * 7 + i * 2],
              [19.6, -2.6, s * 7 + i * 2.6],
            ],
            [0.8, 0.65, 0.2],
            skin,
            { n: 5, rad: 7, ink: 0.6 },
          );
        sheet(
          joint(a, 9, -7.6, s * 7.4, [0.2, 0, 0.16], 1, 0, 0.7, 0.03),
          3,
          7,
          (u, v) => [(u - 0.5) * 7 * (1 - 0.7 * v), -19 * v, 1.4 * sin(v * 6), 1.2 - 0.5 * v],
          scale,
          { off: [0, 0, -0.5], ink: 0.7 },
        );
        return a;
      };
      const la = arm(-1, { roar: [0.5, 0, 0.7], cheer: [0.35, 0, 2.1], strike: [0, 0, 0.5] });
      arm(1, { roar: [-0.5, 0, 0.7], cheer: [-0.35, 0, 2.1], strike: [0, 0, 0.5] });
      lantern(la, 15.6, -4, -7, 0.95);
      for (const [x, z] of [
        [-16, 21],
        [-19, -19],
      ]) {
        const st = joint(w, x, 10, z, [0.12, 0, 0.12], x, 0, 0.5, 0.012);
        tube(
          st,
          [
            [0, 0, 0],
            [-2, 12, z * 0.1],
            [2, 24, z * 0.14],
            [9, 27, z * 0.12],
          ],
          [1.9, 1.6, 1.2, 0.8],
          kelp,
          { n: 10, rad: 9 },
        );
        for (let i = 0; i < 4; i++)
          ball(st, 2.3, i % 2 ? kelp : kelpD, i % 2 ? 2.4 : -3, 7 + i * 5, z * 0.1, {
            s: [1.3, 0.35, 0.8],
            rot: [0, i, 0.5],
            ink: 0.5,
            seg: 9,
            seg2: 6,
          });
        lantern(st, 9, 27, z * 0.12, 0.8);
      }
    },

    // ---------- the Kiln Giant: a furnace that got up and walked. ----------
    kiln(g) {
      const clay = M(0xb8522a, 0.85, 0, 0, CRACK),
        clayD = M(0x7a3420, 0.9, 0, 0, CRACK),
        brick = M(0xd2703c, 0.9),
        brickD = M(0x9a452a, 0.9),
        iron = steel(0x39363f),
        ironL = steel(0x6d6a78),
        ember = M(0xff8a22, 0.3, 0, 2.7),
        hot = M(0xffd35a, 0.3, 0, 3),
        soot = M(0x1c1416, 0.95),
        brass = steel(0xd98f34);
      const bricks = (p, x, y, z, w, d, rows, h) => {
        for (let k = 0; k < rows; k++)
          for (let i = 0; i < 2; i++)
            for (let j = 0; j < 2; j++) {
              const o = k % 2 ? 0.16 : -0.16;
              rbox(
                p,
                w / 2 - 0.5,
                h - 0.6,
                d / 2 - 0.5,
                1,
                (i + j + k) % 3 ? brick : brickD,
                x + ((i - 0.5 + o) * w) / 2,
                y + k * h,
                z + ((j - 0.5 - o) * d) / 2,
                { ink: 0.7 },
              );
            }
      };
      for (const s of [-1, 1]) {
        const leg = joint(g, -1, 24, s * 13, [0, 0, 0.36], s > 0 ? 0 : PI, 3.2);
        rbox(leg, 12, 18, 12, 3, clayD, 0, -8, 0);
        bricks(leg, 0, -15.4, 0, 18, 18, 2, 6.6);
        rbox(leg, 24, 7, 20, 2.4, iron, 2.4, -20.4, 0);
        for (const z of [-6, 0, 6]) rbox(leg, 5, 4.6, 4.6, 1.4, ironL, 14.4, -21.4, z, { ink: 0.7 });
      }
      const b = joint(g, 0, 24, 0, [0.035, 0.06, 0], 0);
      lathe(
        b,
        [
          [0, -4],
          [17, -3.6],
          [22, 1],
          [24.4, 10],
          [24, 20],
          [20.4, 31],
          [14, 39],
          [9, 43],
          [0, 44],
        ],
        clay,
        0,
        0,
        0,
        { seg: 48, s: [0.94, 1, 1.06] },
      );
      for (const [y, r] of [
        [4, 23.4],
        [25, 23],
      ]) {
        ringG(b, r, 1.9, iron, 0, y, 0, { rot: [PI / 2, 0, 0], s: [0.94, 1.06, 1] });
        for (let i = 0; i < 12; i++) {
          const a = (i * PI) / 6;
          ball(b, 1.2, ironL, cos(a) * (r + 1.4) * 0.94, y, sin(a) * (r + 1.4) * 1.06, { ink: 0 });
        }
      }
      for (let i = 0; i < 16; i++) {
        const a = 1 + i * 0.3,
          y = 9.4 + (i % 4) * 4.4;
        rbox(b, 2.4, 3.6, 7, 0.9, i % 3 ? brick : brickD, cos(a) * 22.6, y, sin(a) * 25, { rot: [0, -a, 0], ink: 0.5 });
      }
      // The furnace mouth, and its door hanging open.
      ball(b, 10.4, soot, 17, 13.4, 0, { s: [0.62, 1.05, 1.04], ink: 0 });
      ball(b, 8, ember, 19.4, 12, 0, { s: [0.5, 0.86, 1], ink: 0 });
      ball(b, 4.6, hot, 22, 10.4, 0, { s: [0.45, 0.8, 1.1], ink: 0 });
      add(b, new T.TorusGeometry(10.8, 2.2, 10, 40), iron, 21.4, 13.4, 0, { rot: [0, PI / 2, 0], s: [1, 1.06, 1] });
      for (const z of [-5.4, 0, 5.4]) limb(b, 1, 1, 17.4, iron, 24.6, 22, z, { ink: 0.5, seg: 9 });
      for (let i = 0; i < 6; i++) {
        const a = -2.6 + i * 0.42;
        ball(b, 2, i % 2 ? soot : ember, 24, 13.4 + sin(a) * 8, cos(a) * 7.6, { ink: 0.4, seg: 8, seg2: 6 });
      }
      const dr = joint(b, 21.6, 13, 12, [0, 0.12, 0], 0.7, 0, 0, 0, { cheer: [0, 0.7, 0] }),
        dg = new T.Group();
      dg.rotation.y = -0.5;
      dr.add(dg);
      rbox(dg, 2.4, 20, 11, 1, iron, 1, 0, 6);
      for (const y of [-6, 6]) rbox(dg, 3.2, 2.4, 11.6, 0.8, brass, 1.1, y, 6, { ink: 0.6 });
      // Chimneys: one to begin with, two more when he rages.
      const stack = (x, z, H, r, o, lean) => {
        const c = joint(b, x, 36, z, [0.02, 0, 0.03], z, 0, 0, 0, o),
          n = new T.Group();
        n.rotation.set(z * 0.012, 0, lean);
        c.add(n);
        lathe(
          n,
          [
            [0, -6],
            [r * 1.25, -6],
            [r, 2],
            [r * 0.86, H - 5],
            [r * 1.18, H - 4],
            [r * 1.18, H],
            [r * 0.8, H],
            [r * 0.74, H - 5],
            [0, H - 5],
          ],
          brickD,
          0,
          0,
          0,
          { hard: 1, seg: 20 },
        );
        for (const y of [4, H * 0.55]) ringG(n, r * 1.02, 1, iron, 0, y, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
        ball(n, r * 0.72, ember, 0, H - 4, 0, { s: [1, 0.35, 1], ink: 0 });
      };
      stack(-13, 0, 34, 7, {}, 0.26);
      stack(-9, 14, 25, 5, only(0, 1, 1), 0.2);
      stack(-9, -14, 21, 5, only(0, 0.6, 1.1), 0.2);
      const h = joint(g, 14.6, 60, 0, [0.03, 0.05, 0.03], 0.8, 0, 0, 0, {
          look: 0.7,
          roar: [0, 0, 0.35],
          cheer: [0, 0, 0.35],
          strike: [0, 0, -0.3],
          size: 1.12,
        }),
        jaw = joint(h, 1, -1, 0, [0, 0, 0.03], 0, 0, 0, 0, { roar: [0, 0, -0.5], strike: [0, 0, -0.4] });
      rbox(h, 15, 13, 17, 4, clay, 2, 5, 0);
      rbox(jaw, 14, 6, 15.4, 2.4, iron, 3.6, -3.4, 0);
      ball(h, 5, ember, 5.6, -0.8, 0, { s: [1, 0.55, 1.2], ink: 0 });
      for (const z of [-5, -1.7, 1.7, 5]) rbox(jaw, 2.4, 3.6, 2.4, 0.6, brick, 10, 0, z, { ink: 0.5 });
      for (const s of [-1, 1]) {
        rbox(h, 2, 3.4, 4.8, 0.9, hot, 9.2, 5.6, s * 4.4, { rot: [s * -0.2, 0, 0], ink: 0 });
        rbox(h, 4.4, 2.8, 8, 1.1, iron, 9, 9, s * 4.4, { rot: [s * -0.34, 0, 0], ink: 0.7 });
      }
      const lid = joint(h, 0, 11, 0, [0, 0, 0], 0, 0, 0, 0, only(1, 1, 0, 0));
      lathe(
        lid,
        [
          [11, 0],
          [11.4, 1.6],
          [8.6, 6],
          [4, 8.4],
          [0, 9],
        ],
        iron,
        1.6,
        0,
        0,
        { seg: 22 },
      );
      ringG(lid, 11, 1.1, brass, 1.6, 0.6, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
      const mane = joint(h, 0, 10, 0, [0.12, 0, 0.12], 0, 0, 2, 0.05, only(0, 0, 1, 0));
      for (let i = 0; i < 10; i++) {
        const a = i * 0.63,
          r = i % 2 ? 6 : 3;
        lathe(
          mane,
          [
            [0, -2],
            [3.6, 0],
            [2.4, 6],
            [0, 12 + 7 * W.hash2(i, 5)],
          ],
          i % 2 ? ember : hot,
          cos(a) * r,
          0,
          sin(a) * r * 1.2,
          { ink: 0, seg: 9 },
        );
      }
      for (const s of [-1, 1]) {
        const arm = joint(g, 2, 57, s * 26, [0, 0, 0.3], s > 0 ? PI : 0, 0, 0, 0, {
          roar: [s * -0.7, 0, 0.5],
          cheer: [s * -1.15, 0, 1.9],
          strike: [s * 0.1, 0, 0.9],
        });
        ball(arm, 9.6, clayD, 0, 0, 0);
        limb(arm, 7.4, 6, 17, clay, 0, -2, s * 1.6, { rot: [s * -0.1, 0, 0.1] });
        rbox(arm, 17, 17, 17, 3.2, clayD, 4, -29, s * 3);
        bricks(arm, 4, -34, s * 3, 19, 19, 2, 8);
        ringG(arm, 10.4, 2, iron, 3.2, -21, s * 2.6, { rot: [PI / 2, 0, 0] });
        for (let i = 0; i < 4; i++)
          rbox(arm, 5, 5, 4.4, 1.2, ironL, 13.6, -33.4, s * 3 + (i - 1.5) * 4.7, { ink: 0.7 });
        // Armour that falls away as the fire grows.
        const pl = joint(arm, 0, 3, 0, [0, 0, 0], 0, 0, 0, 0, only(1, 0, 0));
        lathe(
          pl,
          [
            [13.6, -5],
            [14, -3],
            [11.4, 5],
            [6, 9],
            [0, 10],
          ],
          iron,
          0,
          0,
          s * 1.4,
          { seg: 24 },
        );
        ringG(pl, 13.4, 1.4, brass, 0, -4, s * 1.4, { rot: [PI / 2, 0, 0], ink: 0.7 });
        for (let i = 0; i < 3; i++)
          spike(pl, 2.4, 9, ironL, (i - 1) * 6, 11 - Math.abs(i - 1) * 2, s * 5, { rot: [s * 0.5, 0, (1 - i) * 0.3] });
        const cr = joint(arm, 0, 3, 0, [0, 0, 0], 0, 0, 0, 0, only(0, 1, 1.15));
        for (let i = 0; i < 6; i++) {
          const a = i * 1.05;
          lathe(
            cr,
            [
              [0, 0],
              [3, 1],
              [1.6, 8],
              [0, 11],
            ],
            i % 2 ? clayD : M(0xff7a22, 0.4, 0, 1.6),
            cos(a) * 6,
            1,
            sin(a) * 6,
            { rot: [sin(a) * 0.6, 0, -cos(a) * 0.6], hard: 1, seg: 5, ink: 0.7 },
          );
        }
      }
      const chest = joint(b, 14, 33, 0, [0, 0, 0], 0, 0, 0, 0, only(1, 1, 0, 0));
      for (const s of [-1, 1]) rbox(chest, 6, 12, 15, 2.2, iron, 3, 0, s * 8, { rot: [0, s * -0.42, 0.5] });
      for (const s of [-1, 1]) ball(chest, 1.6, brass, 7.4, 0.6, s * 9, { ink: 0.4 });
    },

    // ---------- the Briar Queen: a thicket that crowned itself. ----------
    briar(g) {
      const bark = M(0x6b4a34, 0.9),
        barkD = M(0x3f2a24, 0.9),
        leafD = M(0x1d6a44, 0.75),
        leaf = M(0x46a83e, 0.7),
        leafL = M(0xa6de4a, 0.65, 0, 0.1),
        rose = M(0xff2f86, 0.55, 0, 0.25),
        roseD = M(0xb3124f, 0.6),
        thorn = M(0xfff0c4, 0.4),
        face = M(0xd9e8a8, 0.6),
        eye = M(0xffe14a, 0.2, 0, 2.7),
        pollen = M(0xffd34a, 0.4, 0, 1.3);
      const bloom = (p, x, y, z, k, rot = [0, 0, 0]) => {
        const n = new T.Group();
        n.position.set(x, y, z);
        n.rotation.set(...rot);
        n.scale.setScalar(k);
        p.add(n);
        ball(n, 1.7, roseD, 0, 1.2, 0, { ink: 0.5, seg: 10, seg2: 7 });
        for (let i = 0; i < 5; i++) {
          const a = i * 1.257;
          ball(n, 2, i % 2 ? rose : M(0xff5fa4, 0.55, 0, 0.25), cos(a) * 1.9, 0.4, sin(a) * 1.9, {
            s: [1, 0.55, 1],
            rot: [sin(a) * -0.5, 0, cos(a) * 0.5],
            ink: 0.55,
            seg: 9,
            seg2: 6,
          });
        }
      };
      for (let i = 0; i < 6; i++) {
        // root legs, walking in two sets of three
        const a = ((i + 0.5) * PI) / 3,
          c = cos(a),
          q = sin(a),
          leg = joint(g, c * 9, 24, q * 9, [0, 0.26, 0.08], (i % 2) * PI + 0.3 * (i > 2), 6);
        tube(
          leg,
          [
            [0, 0, 0],
            [c * 11, 7, q * 11],
            [c * 21, -5, q * 21],
            [c * 25, -23.4, q * 25],
          ],
          [6, 5, 3.6, 1.5],
          bark,
          { n: 13, rad: 11 },
        );
        tube(
          leg,
          [
            [c * 21, -7, q * 21],
            [c * 29, -14, q * 29 + 3],
            [c * 33, -23.6, q * 33 + 4],
          ],
          [2.4, 1.8, 0.5],
          barkD,
          { n: 7, rad: 8 },
        );
        tube(
          leg,
          [
            [c * 3, 1, q * 3],
            [c * 13, 9.4, q * 13 + 1.6],
            [c * 23, -5, q * 23 - 1.6],
          ],
          [1.6, 1.5, 0.4],
          leafD,
          { n: 8, rad: 7, ink: 0.6 },
        );
        for (const u of [0.35, 0.6, 0.85])
          spike(leg, 1.3, 5.6, thorn, c * 23 * u, 8.6 - 12 * u * u, q * 23 * u, {
            rot: [q * 0.9 * u, 0, -c * 0.9 * u],
            ink: 0.6,
          });
      }
      const b = joint(g, 0, 24, 0, [0.04, 0.09, 0.03], 0);
      lathe(
        b,
        [
          [0, -6],
          [17, -5],
          [23, 0],
          [21, 8],
          [14, 17],
          [8, 23],
          [0, 24],
        ],
        leafD,
        0,
        0,
        0,
        { seg: 34 },
      );
      for (let i = 0; i < 46; i++) {
        const a = i * 2.399,
          v = i / 46,
          r = [23.6, 24.6, 22.6, 18.6, 14, 10][Math.floor(v * 5.99)],
          y = -4 + 24 * v;
        ball(b, 5.4 - v * 2, [leaf, leafD, leafL, leaf][i % 4], cos(a) * r, y, sin(a) * r, {
          s: [0.5, 1.2, 0.95],
          rot: [0, -a, 0.5],
          ink: 0.6,
          seg: 10,
          seg2: 7,
        });
      }
      for (let i = 0; i < 8; i++) {
        const a = (i * PI) / 4 + 0.2;
        tube(
          b,
          [
            [cos(a) * 21, -2, sin(a) * 21],
            [cos(a + 0.3) * 25, 6, sin(a + 0.3) * 25],
            [cos(a + 0.6) * 18, 13, sin(a + 0.6) * 18],
            [cos(a + 0.9) * 11, 19, sin(a + 0.9) * 11],
          ],
          [1.9, 1.7, 1.3, 0.7],
          bark,
          { n: 9, rad: 8, ink: 0.7 },
        );
        spike(b, 1.2, 5, thorn, cos(a + 0.3) * 27, 7, sin(a + 0.3) * 27, {
          rot: [sin(a + 0.3) * 1.2, 0, -cos(a + 0.3) * 1.2],
          ink: 0.5,
        });
      }
      for (let i = 0; i < 11; i++) {
        const a = i * 2.05 + 0.4,
          v = (i % 4) / 4,
          r = 23.6 * (1 - v * 0.55);
        bloom(b, cos(a) * r, 1 + 17 * v, sin(a) * r, 1.45 - 0.4 * v, [sin(a) * 1, 0, -cos(a) * 1]);
      }
      // Second phase: a crown of petals opens behind her, and the thicket grows spines.
      const fan = joint(b, -7, 27, 0, [0, 0, 0.05], 0, 0, 0.6, 0, only(0, 1, 1, 0.6));
      for (let i = 0; i < 9; i++) {
        const a = (i - 4) * 0.36,
          k = i % 2 ? 0.84 : 1.04;
        sheet(
          fan,
          8,
          14,
          (u, v) => {
            const w =
                (1.6 + 9.4 * Math.pow(Math.max(0, sin(PI * Math.pow(v, 1.3))), 0.6)) *
                Math.sqrt(1.02 - v * v) *
                (u - 0.5) *
                2,
              l = 44 * v * k;
            return [
              -4 - 9 * v + 0.6 * Math.abs(w) * v + (i % 2 ? -1.8 : 0) + 7 * v * v,
              l * cos(a) - w * sin(a),
              l * sin(a) + w * cos(a),
              0.55 + 0.75 * v,
              0.55 + 0.9 * v,
              0.6 + 0.65 * v,
            ];
          },
          i % 2 ? roseD : rose,
          { off: [-0.7, 0, 0], ink: 1 },
        );
      }
      const quill = joint(b, 0, 4, 0, [0, 0, 0], 0, 0, 0, 0, only(0, 1, 1, 0));
      for (let i = 0; i < 16; i++) {
        const a = i * 0.393,
          y = (i % 3) * 5.4 - 2,
          r = 21.6 - y * 0.62;
        spike(quill, 1.7, 12, thorn, cos(a) * (r + 4), y, sin(a) * (r + 4), {
          rot: [sin(a) * 1.35, 0, -cos(a) * 1.35],
          ink: 0.7,
        });
      }
      const t = joint(g, 0, 46, 0, [0.04, 0.08, 0.05], 0.6, 0, 0.6, 0);
      lathe(
        t,
        [
          [7, -2],
          [4.8, 3],
          [5.6, 9],
          [6.6, 13.6],
          [4, 17.6],
          [0, 18],
        ],
        bark,
        0,
        0,
        0,
        { seg: 20 },
      );
      for (const s of [-1, 1]) {
        ball(t, 3.7, leaf, 4, 11.4, s * 3.2, { s: [0.9, 1.05, 1], ink: 0.6 });
        ball(t, 4.4, leafD, 0, 15.6, s * 7, { s: [1.1, 0.7, 1.1] });
        for (let i = 0; i < 3; i++)
          spike(t, 1.1, 6, thorn, (i - 1) * 2.8, 19, s * 8.4, { rot: [s * 0.6, 0, (1 - i) * 0.4], ink: 0.5 });
      }
      tube(
        t,
        [
          [6, 0, 0],
          [5.4, 6, 4],
          [6.6, 12, 0],
          [3, 17, -5],
        ],
        [0.9, 1, 1, 0.5],
        leafL,
        { n: 8, rad: 7, ink: 0.4 },
      );
      const h = joint(g, 1.6, 65, 0, [0.05, 0.08, 0.05], 0.9, 0, 0.7, 0, {
        look: 1,
        roar: [0, 0, 0.35],
        cheer: [0, 0, 0.3],
        strike: [0, 0, -0.4],
        size: 1.16,
      });
      limb(h, 2.4, 2.4, 5, bark, -0.6, 1, 0);
      ball(h, 7, face, 0.6, 5.4, 0, { s: [0.92, 1.08, 0.94] });
      for (const s of [-1, 1]) {
        ball(h, 2.6, barkD, 5.2, 6, s * 3, { s: [0.62, 0.92, 1.1], rot: [s * -0.25, 0, 0], ink: 0 });
        ball(h, 1.4, eye, 6.8, 6, s * 3, { s: [0.5, 0.95, 1.1], ink: 0 });
        rbox(h, 1, 1, 4, 0.4, bark, 6.6, 8.4, s * 3, { rot: [s * -0.45, 0, 0], ink: 0.3 });
        ball(h, 1.4, rose, 5.6, 3.4, s * 4.2, { s: [0.4, 0.6, 1], ink: 0 });
      }
      tube(
        h,
        [
          [6.3, 1.4, -2],
          [6.9, 0.9, 0],
          [6.3, 1.4, 2],
        ],
        [0.3, 0.7, 0.3],
        roseD,
        { n: 4, rad: 6, ink: 0 },
      );
      for (let i = 0; i < 7; i++) {
        const a = (i / 6 - 0.5) * 3,
          j = joint(h, -2 - 3.6 * cos(a), 9, sin(a) * 6.6, [0.1, 0, 0.12], i, 0, 0.6, 0.03);
        tube(
          j,
          [
            [0, 0, 0],
            [-5 * cos(a) - 2, 1, sin(a) * 4],
            [-8 * cos(a) - 2, -9, sin(a) * 7],
            [-7 * cos(a) - 3, -21, sin(a) * 8],
          ],
          [3.4, 2.8, 2, 0.4],
          i % 2 ? leafD : leaf,
          { n: 10, rad: 9 },
        );
      }
      // The crown: thorn boughs like antlers, a great rose in the middle.
      ringG(h, 7, 1.4, barkD, -0.4, 10.4, 0, { rot: [PI / 2, 0, -0.1], ink: 0.8 });
      for (let i = 0; i < 7; i++) {
        const a = -1.9 + i * 0.633,
          H = 11 + 8 * Math.abs(cos(a * 1.5)),
          x = -0.4 + cos(a) * 5.6,
          z = sin(a) * 7.6;
        tube(
          h,
          [
            [x, 10.6, z],
            [x + 3 * cos(a), 11 + H * 0.5, z * 1.55],
            [x + 2 * cos(a), 11 + H, z * 1.75],
          ],
          [1.7, 1.25, 0.12],
          barkD,
          { n: 8, rad: 9 },
        );
        spike(h, 0.9, 4.8, thorn, x + 2.6 * cos(a), 11 + H * 0.62, z * 1.6 + (z > 0 ? 1.6 : -1.6), {
          rot: [z > 0 ? 1 : -1, 0, 0],
          ink: 0.5,
        });
      }
      bloom(h, 6, 12.4, 0, 1.7, [0, 0, -0.9]);
      ball(h, 1.4, pollen, 8.2, 13.6, 0, { ink: 0 });
      for (const s of [-1, 1]) {
        const a = joint(g, 0.8, 60, s * 8.4, [0.05, 0, 0.16], s, 0, 0.7, 0, {
          roar: [s * -0.9, 0, 0.6],
          cheer: [s * -0.45, 0, 2.3],
          strike: [0, 0, 0.15],
        });
        tube(
          a,
          [
            [0, 0, 0],
            [2.4, -7, s * 5.6],
            [8, -13, s * 7.6],
            [15, -14, s * 6.4],
          ],
          [2.9, 2.2, 1.9, 1.7],
          bark,
          { n: 11, rad: 10 },
        );
        tube(
          a,
          [
            [0.6, 0, s * 2.4],
            [4.4, -7.4, s * 7.8],
            [9, -15, s * 6],
          ],
          [0.9, 1, 0.5],
          leafL,
          { n: 7, rad: 7, ink: 0.4 },
        );
        for (let i = -1; i <= 1; i++)
          tube(
            a,
            [
              [14.6, -14, s * 6.4 + i * 1.2],
              [19, -13, s * 6.4 + i * 3.4],
              [23, -17, s * 6.4 + i * 4],
            ],
            [1.2, 0.95, 0.1],
            thorn,
            { n: 6, rad: 7, ink: 0.7 },
          );
        for (const [x, y, z] of [
          [3, -6, 7.4],
          [8, -10.6, 8.6],
        ])
          spike(a, 0.9, 4.4, thorn, x, y, s * z, { rot: [s * 1.1, 0, 0.3], ink: 0.5 });
        bloom(a, 0.6, 2, s * 2, 1.05, [s * 0.4, 0, 0]);
      }
    },

    // ---------- the Hollow King: the first keeper, a cloak of night round a lantern he let go out. ----------
    king(g) {
      const night = M(0x1c1650, 0.8, 0, 0.05, NIGHT),
        nightD = M(0x15103a, 0.85, 0, 0.03, NIGHT),
        stone = M(0x8f8bb0, 0.5, 0.05, 0, CRACK),
        pale = M(0xb4b6d8, 0.55),
        hair = M(0xdfe4fa, 0.8),
        dark = M(0x0a0818, 0.9),
        iron = steel(0x2a2a3a),
        gold = steel(0xd9a23a),
        goldD = steel(0x7a5a34),
        glass = M(0x2c3050, 0.08, 0.1),
        fur = M(0x5b5a86, 0.95),
        cold = M(0x9fc8ff, 0.2, 0, 2.6),
        warm = M(0xffc24a, 0.2, 0, 3.2),
        wood = M(0x3c2f4a, 0.8);
      const b = joint(g, 0, 40, 0, [0.03, 0.05, 0.03], 0, 0, 0.5, 0);
      lathe(
        b,
        [
          [12, -39],
          [9, -20],
          [6.4, 0],
          [7.4, 12],
          [10, 24],
          [9, 31],
          [5, 36],
          [0, 37],
        ],
        dark,
        0,
        0,
        0,
        { s: [0.9, 1, 1.1], ink: 0 },
      );
      for (const s of [-1, 1]) {
        lathe(
          b,
          [
            [0, -2],
            [5, -1.4],
            [6.4, 4],
            [4, 10],
            [0, 11],
          ],
          stone,
          3.4,
          26,
          s * 6.4,
          { s: [0.9, 1, 1], seg: 20 },
        );
        for (let i = 0; i < 4; i++)
          tube(
            b,
            [
              [1, 21 - i * 4.4, s * 9.4],
              [8.4, 20.4 - i * 4.4, s * 7.8],
              [11, 19.4 - i * 4.4, s * 4.8],
            ],
            [1.3, 1.2, 0.5],
            stone,
            { n: 6, rad: 8, ink: 0.6 },
          );
      }
      lathe(
        b,
        [
          [0, 0],
          [8, 0],
          [8.6, 3],
          [6.6, 6],
          [0, 6.4],
        ],
        stone,
        0.6,
        -6,
        0,
        { seg: 24 },
      );
      ringG(b, 8.2, 1.2, goldD, 0.6, -1.4, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
      sheet(
        joint(b, 7.4, -3, 0, [0, 0, 0.1], 1, 0, 0.6, 0.02),
        5,
        8,
        (u, v) => [2 + 4.4 * v, -31 * v, (u - 0.5) * (9 + 6 * v), v > 0.92 ? 3 : 0.9],
        M(0x4a2a72, 0.85),
        { off: [-0.6, 0, 0], ink: 0.8 },
      );
      // The lantern where a heart should be. Its flame has a size for every phase.
      const la = joint(b, 9, 14, 0, [0.02, 0, 0.03], 1, 0, 0.6, 0, {});
      rbox(la, 8.6, 12, 8.6, 1.2, glass, 0, 0, 0, { ink: 0 });
      for (const x of [-4.6, 4.6])
        for (const z of [-4.6, 4.6]) limb(la, 0.9, 0.9, 12.6, gold, x, 6.3, z, { ink: 0.5, seg: 8 });
      for (const y of [-6.6, 6.6]) rbox(la, 11, 1.8, 11, 0.7, gold, 0, y, 0, { ink: 0.7 });
      lathe(
        la,
        [
          [7, 0],
          [4.4, 3],
          [1.4, 5.4],
          [0, 6],
        ],
        gold,
        0,
        7.2,
        0,
        { hard: 1, seg: 4, rot: [0, PI / 4, 0] },
      );
      ringG(la, 2.2, 0.6, gold, 0, 14, 0, { ink: 0.5 });
      const fl = joint(la, 0, -3.4, 0, [0.08, 0, 0.08], 0, 0, 2, 0.06, only(0.02, 0.45, 0.85, 1.35));
      lathe(
        fl,
        [
          [0, -1],
          [3.4, 1],
          [3.6, 3.4],
          [1.6, 7],
          [0, 10],
        ],
        warm,
        0.6,
        0,
        0,
        { ink: 0, seg: 14 },
      );
      const box2 = joint(la, 0, 0, 0, [0, 0, 0], 0, 0, 0, 0, only(0, 0, 0.98, 1.02));
      rbox(box2, 9, 12.2, 9, 1.2, M(0xffb03a, 0.3, 0, 1.5), 0, 0, 0, { ink: 0 });
      // The cloak: whole at first; by the third phase only strips are left and the light shows through.
      const shell = (j, n, r0, r1, y0, len, from, to, m, tear, off) =>
        sheet(
          j,
          n,
          16,
          (u, v) => {
            const a = from + (to - from) * u,
              r = r0 + (r1 - r0) * Math.pow(v, 0.85) + 1.5 * sin(a * 9) * v,
              rag = v > 0.88 ? 4.4 * Math.abs(sin(u * (tear ? 9.4 : 41))) : 0;
            return [
              cos(a) * r * 0.94 - 5 * v * v,
              y0 - len * v - rag,
              sin(a) * r,
              1.15 - 0.3 * v,
              1.1 - 0.35 * v,
              1.2 - 0.2 * v,
            ];
          },
          m,
          { off, ink: 1.1 },
        );
      const whole = joint(g, 0, 74, 0, [0.015, 0.03, 0.02], 0.4, 0, 0.5, 0.008, only(1, 1, 0, 0));
      shell(whole, 44, 9.6, 26, 2, 73, 0.62, 2 * PI - 0.62, night, false, [0, -0.6, 0]);
      for (let i = 0; i < 6; i++) {
        const a = 0.95 + i * 0.88,
          j = joint(g, 0, 74, 0, [sin(a) * 0.09, 0, cos(a) * -0.09], i * 1.4, 0, 0.8, 0.01, only(0, 0, 1, 1));
        shell(
          j,
          7,
          9.6,
          27,
          2,
          58 + 14 * W.hash2(i, 2),
          a - 0.33,
          a + 0.33,
          i % 2 ? night : nightD,
          true,
          [0, -0.6, 0],
        );
      }
      const train = joint(g, -14, 22, 0, [0, 0.07, 0.03], 0.6, 0, 0.5, 0.02);
      sheet(
        train,
        12,
        9,
        (u, v) => {
          const z = (u - 0.5) * (30 + 16 * v);
          return [
            -7 - 31 * v,
            -21 * Math.min(1, v * 2.4) + 1.2 * sin(v * 7 + u * 5) * v + 0.6,
            z * (1 - 0.3 * v * v),
            0.95,
            0.85,
            1.05,
          ];
        },
        nightD,
        { off: [0, -0.7, 0], ink: 0.9 },
      );
      // Second phase: torn wings of night spread behind him.
      for (const s of [-1, 1])
        for (let k = 0; k < 2; k++) {
          const j = joint(g, -9, 70 - k * 9, s * 9, [s * 0.1, 0, 0.05], k + s, 0, 0.7, 0.006, {
            by: [0, 1, 0.9, 0],
            roar: [s * -0.25, 0, 0],
          });
          sheet(
            j,
            9,
            6,
            (u, v) => {
              const L = 44 - k * 12;
              return [
                -5 - 9 * u + 4 * v,
                17 * u - 16 * u * u * k - v * (22 - 13 * u) * (1 + 0.24 * sin(u * 17)),
                s * L * u,
                1.2 - 0.6 * v,
                1 - 0.5 * v,
                1.3 - 0.4 * v,
              ];
            },
            k ? night : nightD,
            { off: [-0.7, 0, 0], ink: 1 },
          );
        }
      for (let i = 0; i < 15; i++) {
        const a = (i * PI * 2) / 15;
        ball(b, 4.8 + 0.9 * W.hash2(i, 3), fur, cos(a) * 9.4, 34.4 - 1.4 * cos(a), sin(a) * 11.6, {
          s: [1, 0.82, 1],
          ink: 0.8,
          seg: 11,
          seg2: 8,
        });
      }
      rbox(b, 2.6, 5, 7, 1, gold, 13.4, 31.6, 0, { rot: [0, 0, 0.3], ink: 0.6 });
      const h = joint(g, 2, 78, 0, [0.03, 0.05, 0.04], 0.8, 0, 0.5, 0, {
        look: 0.8,
        roar: [0, 0, 0.42],
        cheer: [0, 0, 0.25],
        strike: [0, 0, -0.3],
        size: 1.16,
      });
      ball(h, 7.2, pale, 0.4, 6, 0, { s: [0.95, 1.2, 0.9] });
      ball(h, 1.4, pale, 7.2, 5, 0, { s: [1, 1.7, 0.8], ink: 0.4 });
      for (const s of [-1, 1]) {
        ball(h, 3, dark, 4.9, 7.2, s * 3, { s: [0.68, 1.12, 0.96], ink: 0 });
        ball(h, 2.2, M(0x7f82ae, 0.6), 4.9, 2.6, s * 3.6, { s: [0.5, 1.2, 0.7], ink: 0 });
        rbox(h, 1.6, 1.5, 4.6, 0.5, hair, 6.5, 10.2, s * 3, { rot: [s * 0.32, 0, 0], ink: 0.4 });
        ball(h, 2.6, hair, -1, 6, s * 6, { s: [1.2, 2, 0.7], ink: 0.6 });
      }
      const e1 = joint(h, 6.8, 7.2, 0, [0, 0, 0], 0, 0, 0, 0, only(1, 1, 0, 0)),
        e2 = joint(h, 6.8, 7.2, 0, [0, 0, 0], 0, 0, 0, 0, only(0, 0, 1, 1));
      for (const s of [-1, 1]) {
        ball(e1, 1, cold, 0, 0, s * 2.8, { ink: 0 });
        ball(e2, 1.35, warm, 0, 0, s * 2.8, { ink: 0 });
      }
      const bd = joint(h, 4.6, 1.4, 0, [0.04, 0, 0.08], 0.5, 0, 0.6, 0.03);
      lathe(
        bd,
        [
          [0, -21],
          [0.9, -18],
          [2.6, -9],
          [3.9, -2],
          [3, 1.6],
          [0, 2.6],
        ],
        hair,
        0.4,
        0,
        0,
        { s: [0.7, 1, 1], rot: [0, 0, 0.12], seg: 16 },
      );
      for (const s of [-1, 1])
        tube(
          bd,
          [
            [2.6, 1.8, s * 1],
            [3.6, 0, s * 3.4],
            [2.8, -5, s * 4.6],
          ],
          [1.2, 1.3, 0.2],
          hair,
          { n: 6, rad: 8, ink: 0.5 },
        );
      for (let i = -2; i <= 2; i++)
        tube(
          h,
          [
            [-3, 10, i * 2.6],
            [-8, 3, i * 3.6],
            [-9.6, -10, i * 3.8],
          ],
          [3, 2.4, 0.4],
          hair,
          { n: 8, rad: 8, ink: 0.7 },
        );
      lathe(
        h,
        [
          [7.4, 0],
          [8, 0.6],
          [7.8, 4],
          [8.4, 5],
          [7, 5],
          [7.2, 0],
        ],
        iron,
        0,
        11,
        0,
        { hard: 1, seg: 28 },
      );
      for (let i = 0; i < 9; i++) {
        const a = (i * PI * 2) / 9,
          H = i % 3 === 0 ? 25 : i % 3 === 1 ? 15 : 19;
        lathe(
          h,
          [
            [0, -1],
            [2.1, 0],
            [1.6, H * 0.4],
            [2.2, H * 0.52],
            [1, H * 0.72],
            [0, H],
          ],
          iron,
          cos(a) * 7.8,
          15,
          sin(a) * 7.8,
          { hard: 1, seg: 4, rot: [sin(a) * 0.13, 0, -cos(a) * 0.13] },
        );
        if (i % 3 === 0) ball(h, 1.4, M(0x7f9cff, 0.15, 0, 1.2), cos(a) * 9.2, 13.6, sin(a) * 9.2, { ink: 0.4 });
      }
      const halo0 = joint(h, 0, 17, 0, [0, 0, 0], 0, 0, 0, 0, only(0, 0, 1, 1.2));
      ringG(halo0, 6.6, 0.8, warm, 0, 0, 0, { rot: [PI / 2, 0, 0], ink: 0 });
      for (const s of [-1, 1]) {
        const a = joint(
          g,
          1,
          72,
          s * 13,
          [0.03, 0, 0.09],
          s,
          0,
          0.6,
          0,
          s > 0
            ? { roar: [-0.35, 0, 0.5], cheer: [0.65, 0, 0.95], strike: [0, 0, 0.35] }
            : { roar: [0.6, 0, 0.7], cheer: [1.7, 0, 0.3], strike: [-0.1, 0, 1.1] },
        );
        ball(a, 5.6, stone, 0, 0.6, 0, { s: [1, 0.8, 1] });
        lathe(
          a,
          [
            [0, -23],
            [8.8, -22.6],
            [6.4, -14],
            [3.8, -4],
            [3.4, 1],
            [0, 2],
          ],
          night,
          0,
          0,
          0,
          { rot: [s * -0.12, 0, 0.62] },
        );
        ringG(a, 8.4, 0.8, goldD, 13.2, -18.4, s * 2.6, { rot: [PI / 2 + s * -0.12, 0.62, 0], ink: 0.4 });
        limb(a, 2.2, 1.8, 7, stone, 12, -17, s * 2.5, { rot: [0, 0, 0.9] });
        ball(a, 2.6, pale, 18, -21, s * 2.6, { s: [1.1, 0.9, 1], ink: 0.8 });
        for (let i = -1; i <= 1; i++)
          tube(
            a,
            [
              [18.6, -21, s * 2.6 + i * 1.3],
              [23, -20, s * 2.6 + i * 2.4],
              [26, -23, s * 2.6 + i * 2.8],
            ],
            [0.95, 0.8, 0.2],
            pale,
            { n: 6, rad: 7, ink: 0.6 },
          );
        if (s > 0) {
          // the keeper's crook, its lamp out
          const st = new T.Group();
          st.position.set(19, -21, 3.4);
          st.rotation.set(0, 0, -0.04);
          a.add(st);
          limb(st, 1.6, 1.4, 78, wood, 0, 34, 0);
          tube(
            st,
            [
              [0, 32, 0],
              [0, 45, 0],
              [6, 51, 0],
              [13, 48, 0],
              [13, 43, 0],
            ],
            [1.6, 1.6, 1.5, 1.2, 0.6],
            wood,
            { n: 14, rad: 10 },
          );
          for (const y of [30, 26, -2]) ringG(st, 2, 0.6, goldD, 0, y, 0, { rot: [PI / 2, 0, 0], ink: 0.4 });
          const dl = joint(st, 13, 43.6, 0, [0.16, 0, 0.2], 1, 0, 0.6, 0.02);
          limb(dl, 0.4, 0.4, 3, iron, 0, 0, 0, { ink: 0.4 });
          lathe(
            dl,
            [
              [0, 0],
              [5, -3],
              [4.8, -3.8],
              [0, -3.8],
            ],
            iron,
            0,
            -2.4,
            0,
            { hard: 1, seg: 6 },
          );
          rbox(dl, 5.4, 7.6, 5.4, 1, glass, 0, -9.8, 0, { ink: 0.4 });
          for (let i = 0; i < 4; i++) {
            const q = (i * PI) / 2 + PI / 4;
            limb(dl, 0.5, 0.5, 7.6, iron, cos(q) * 4, -6.2, sin(q) * 4, { ink: 0.5, seg: 6 });
          }
          lathe(
            dl,
            [
              [0, 0],
              [5, 0],
              [4.6, -1.8],
              [0, -2.4],
            ],
            iron,
            0,
            -13.4,
            0,
            { hard: 1, seg: 6 },
          );
          const df = joint(dl, 0, -10, 0, [0, 0, 0], 0, 0, 0, 0, only(0, 0, 0, 1));
          ball(df, 3, warm, 0, 0, 0, { ink: 0 });
        }
      }
    },
  };

  // ---------- what they do ----------
  // Shared: a boss held by a stun sags, a spell pulls him together and lets him go.
  const sway = (c, back, fwd, dip) => {
    const P = c.P;
    if (c.stun) {
      P.crouch += 0.12;
      P.lean += 0.1;
    }
    P.lean += -back * c.wind + fwd * c.strike - 0.09 * c.greet;
    P.crouch += dip * c.strike + 0.08 * c.wind;
  };
  // His spell was broken: folded over to one side and swaying, arms hanging, head down (c.droop, enemies.js). Nothing else he
  // does looks like it: he walks upright and winds up tall, with his arms out.
  const reel = (c) => {
    c.droop = 0;
    const P = c.P,
      u = c.e && c.e.staggerUntil ? c.e.staggerUntil - c.now : 0;
    if (u > 0 && !c.quiet) {
      const k = Math.min(1, (STAGGER.ms - u) / 260) * Math.min(1, u / 420);
      P.crouch += 0.3 * k;
      P.lean += 0.42 * k + 0.05 * k * sin(c.now * 0.004);
      P.side += (0.24 + 0.09 * sin(c.now * 0.0052)) * k;
      c.droop = k;
    }
  };
  const gather = (c, r, k, kind) => {
    if (c.quiet || c.wind < 0.04) return;
    halo(c.x, c.y + 3, c.z, r, 1, r, 2, 0.9 * c.wind, c.time * 0.9, 0);
    for (let q = 0; q < 16; q++) {
      const a = (c.time * 1.3 + q * 0.0625) % 1,
        an = q * 2.4,
        w = r * (1.05 - a);
      puff(
        c.x + cos(an) * w,
        c.y + 4 + c.h * 0.65 * a,
        c.z + sin(an) * w,
        2.4,
        1,
        1,
        kind,
        0.12 + 0.5 * (1 - a),
        0,
        k * c.wind,
      );
    }
  };

  const ACT = {
    warden: {
      pose(c) {
        sway(c, 0.1, 0.16, 0.22);
      },
      phase(c) {
        // the door bursts, the roof goes, the watch fire is lit
        const s = c.sc,
          x = c.x + c.fx * 26 * s + c.fz * 13 * s,
          z = c.z + c.fz * 26 * s - c.fx * 13 * s;
        shatter(
          x,
          c.y + 34 * s,
          z,
          30,
          [0x8a5230, 0x9c6238, 0x5c3420, 0x2c3142],
          4.6,
          c.fx * 0.5,
          c.fz * 0.5,
          82,
          0,
          2600,
        );
        shatter(c.x, c.y + c.h * 0.9, c.z, 14, [0x2f5fa8, 0x24487f, 0xe9a93a], 4, -c.fx, -c.fz, 78, 0, 2600);
        for (const [r, w] of [
          [80, 0],
          [120, 160],
        ])
          mark(SHOCK, c.x, c.y + 1.2, c.z, r, 0.9, 900, 0, w);
        for (let q = 0; q < 50; q++) {
          const a = q * 2.4;
          bit(
            EMBER,
            c.x + cos(a) * 8,
            c.y + c.h * 0.8,
            c.z + sin(a) * 8,
            cos(a) * 44,
            30 + 60 * rnd(),
            sin(a) * 44,
            1000 + 700 * rnd(),
            2.4,
            0.8,
            1.5,
            rnd() * 300,
          );
        }
        dustRing(c, 14, 20, 70, 60);
        flash(c.x, c.y + 30, c.z, 0xffa030, 0.35, 700);
      },
      fell(c) {
        const ms = c.e.deathMs || 3600,
          at = (u) => u * ms,
          s = c.sc;
        shatter(c.x, c.y + 60 * s, c.z, 16, [0x7886a6, 0xe9a93a, 0x3a435c], 4, 0, 0, 60, 0, 3000, at(0.1));
        shatter(
          c.x + c.fx * 14,
          c.y + 40 * s,
          c.z + c.fz * 14,
          26,
          [0x7886a6, 0x3a435c, 0xe9a93a, 0x149a94],
          5,
          c.fx * 0.6,
          c.fz * 0.6,
          74,
          0,
          3200,
          at(0.6),
        );
        shatter(
          c.x + c.fx * 30,
          c.y + 14,
          c.z + c.fz * 30,
          26,
          [0x7886a6, 0x8a5230, 0x2c3142],
          4.6,
          c.fx * 0.4,
          c.fz * 0.4,
          84,
          0,
          3000,
          at(0.72),
        );
        for (const [u, r] of [
          [0.3, 90],
          [0.7, 170],
          [0.75, 130],
        ])
          mark(SHOCK, c.x + c.fx * 14, c.y + 1.2, c.z + c.fz * 14, r, 0.8, 1000, 0, at(u));
        dustRing(c, 12, 18, 56, at(0.3));
        dustRing(c, 26, 26, 84, at(0.7));
        mark(EARTH, c.x + c.fx * 26, c.y + 0.7, c.z + c.fz * 26, 54 * s, 1, 9000, 1, at(0.7));
        for (let q = 0; q < 70; q++) {
          const a = q * 2.4,
            u = 0.12 + 0.55 * rnd();
          bit(
            GOLD,
            c.x + cos(a) * 14,
            c.y + c.h * (0.4 + 0.5 * rnd()) * (1 - 0.3 * u),
            c.z + sin(a) * 14,
            cos(a) * 16,
            30 + 40 * rnd(),
            sin(a) * 16,
            1500,
            2.2,
            0.7,
            1.2,
            at(u),
          );
        } // the light behind the portcullis goes free
      },
      fall(c) {
        const P = c.P,
          u = c.u;
        P.roar = 0.9 * bump(0, 0.08, 0.16, 0.26, u);
        P.lean = -0.12 * bump(0, 0.08, 0.14, 0.24, u) + 0.14 * sm(0.22, 0.32, u);
        P.crouch = 0.72 * sm(0.2, 0.32, u) + 0.12 * sm(0.4, 0.5, u);
        P.fall = -1.32 * sm(0.54, 0.7, u) * sm(0.5, 0.7, u) + 0.05 * bump(0.7, 0.73, 0.73, 0.78, u);
        P.slide = 12 * sm(0.54, 0.7, u);
        P.side = 0.02 * sin(c.now * 0.03) * bump(0.36, 0.42, 0.5, 0.56, u);
        P.gone = sm(0.76, 1, u);
      },
      fx(c) {
        if (c.quiet) return;
        gather(c, 74, 1.1, GOLD);
        const fire = clamp01(c.ph) * (1 - clamp01(c.u * 5));
        if (fire > 0.05)
          for (let q = 0; q < 14; q++) {
            const a = (c.time * 0.9 + q * 0.618) % 1,
              an = q * 2.4;
            puff(
              c.x + c.fx * 4 + cos(an) * 7 - c.fx * a * 16,
              c.y + c.h * 0.86 + 34 * a,
              c.z + c.fz * 4 + sin(an) * 7 - c.fz * a * 16,
              3.2 * (1.2 - a),
              1,
              1,
              EMBER,
              a,
              0,
              1.3 * fire,
            );
          }
        if (c.strike > 0.5 && c.s.hitAt !== c.e.w3cast) {
          c.s.hitAt = c.e.w3cast;
          mark(SHOCK, c.x, c.y + 1.2, c.z, 110, 0.9, 800);
          dustRing(c, 14, 20, 66, 0);
        }
      },
    },
    tidemother: {
      pose(c) {
        const P = c.P;
        sway(c, 0.12, 0.2, 0);
        P.crouch = (c.stun ? 0.08 : 0) - 0.3 * c.wind * c.wind; // the water rears up under her
        P.y = 2 + 2.2 * sin(c.now * 0.0017) + 12 * c.wind * c.wind;
        P.fall = 0.025 * sin(c.now * 0.0013) - 0.06 * c.strike + 0.05 * c.wind;
        P.side = 0.03 * sin(c.now * 0.0011);
      },
      phase(c, n) {
        for (let q = 0; q < 90; q++) {
          const a = q * 2.4,
            v = 40 + 60 * rnd();
          bit(
            WATERDROP,
            c.x + cos(a) * 24,
            c.y + 12,
            c.z + sin(a) * 24,
            cos(a) * v,
            90 + 80 * rnd(),
            sin(a) * v,
            1000 + 300 * rnd(),
            2.6,
            1.4,
            0.9,
            rnd() * 260,
          );
        }
        for (let q = 0; q < 3; q++) mark(FOAM, c.x, c.y + 0.8, c.z, 60 + q * 34, 0.9, 2600, q * 2, q * 130);
        flash(c.x, c.y + 30, c.z, 0x6fe8ff, 0.25, 700);
      },
      fell(c) {
        const ms = c.e.deathMs || 3800,
          at = (u) => u * ms;
        for (let q = 0; q < 220; q++) {
          const a = q * 2.4,
            u = 0.3 + 0.35 * rnd(),
            v = 30 + 90 * rnd();
          bit(
            WATERDROP,
            c.x + cos(a) * 26 * rnd(),
            c.y + 10 + 24 * rnd(),
            c.z + sin(a) * 26 * rnd(),
            cos(a) * v,
            70 + 110 * rnd(),
            sin(a) * v,
            1100 + 400 * rnd(),
            2.8,
            1.3,
            0.9,
            at(u),
          );
        }
        for (const [u, r] of [
          [0.32, 60],
          [0.42, 96],
          [0.52, 128],
          [0.6, 150],
        ])
          mark(FOAM, c.x, c.y + 0.8 + u, c.z, r, 1, 4200, u * 9, at(u));
        for (let q = 0; q < 46; q++) {
          const a = q * 2.4,
            u = 0.45 + 0.5 * rnd();
          bit(
            q % 3 ? MIST : GLINT,
            c.x + cos(a) * 24 * rnd(),
            c.y + 10 + 20 * rnd(),
            c.z + sin(a) * 24 * rnd(),
            cos(a) * 8,
            18 + 26 * rnd(),
            sin(a) * 8,
            1700,
            q % 3 ? 5 : 2.4,
            q % 3 ? 14 : 1,
            q % 3 ? 0.35 : 1.2,
            at(u),
          );
        }
        for (let q = 0; q < 16; q++) {
          const a = q * 0.9;
          chunk(
            c.x + cos(a) * 16,
            c.y + 30,
            c.z + sin(a) * 16,
            cos(a) * 40,
            80,
            sin(a) * 40,
            1.6,
            1.6,
            1.6,
            q % 2 ? 0xfff4ec : 0xff6a5c,
            0.2,
            3400,
            at(0.4),
          );
        }
        flash(c.x, c.y + 20, c.z, 0x7dffe0, 0.3, 1200);
      },
      fall(c) {
        const P = c.P,
          u = c.u;
        P.roar = 1.1 * bump(0, 0.1, 0.3, 0.42, u);
        P.lean = -0.16 * bump(0, 0.1, 0.28, 0.4, u);
        P.y = 2 + 7 * bump(0.02, 0.22, 0.26, 0.4, u);
        P.sink = c.h * 0.8 * sm(0.36, 0.86, u);
        P.flat = 0.34 * sm(0.36, 0.6, u);
        P.side = 0.05 * sin(c.now * 0.004);
        P.gone = sm(0.6, 1, u);
      }, // the wave takes her back
      fx(c) {
        if (c.quiet) return;
        gather(c, 78, 1, WATERDROP);
        const k = c.live * (1 - c.gone),
          t = c.time;
        for (let q = 0; q < 22; q++) {
          const a = (t * 0.9 + q * 0.618) % 1,
            sd = W.hash2(q, 5),
            z = (sd - 0.5) * 60 * c.sc,
            x = (26 - 12 * Math.abs(sd - 0.5) * 2) * c.sc + 14 * a;
          puff(
            c.x + c.fx * x - c.fz * z,
            c.y + (27 - 20 * a * a) * c.sc + 5 * sin(a * PI),
            c.z + c.fz * x + c.fx * z,
            1.6 + 1.6 * W.hash2(q, 8),
            1,
            1,
            WATERDROP,
            a,
            0,
            0.85 * k,
          );
        }
        for (let q = 0; q < 6; q++) {
          const a = (t * 0.4 + q / 6) % 1,
            an = q * 2.4;
          puff(c.x + cos(an) * 34, c.y + 5 + 8 * a, c.z + sin(an) * 34, 7 + 9 * a, 1, 1, MIST, a, q * 0.13, 0.28 * k);
        }
        if (c.now > c.s.next && !c.dead) {
          c.s.next = c.now + 260;
          mark(FOAM, c.x - c.fx * 10, c.y + 0.6, c.z - c.fz * 10, 38 * c.sc, 0.75, 2600, rnd() * 6);
        }
        for (const [dx, dz, y] of [
          [24, -13, 50],
          [-7, 23, 34],
          [-10, -21, 34],
        ])
          light(
            c.x + (c.fx * dx - c.fz * dz) * c.sc,
            c.y + y * c.sc,
            c.z + (c.fz * dx + c.fx * dz) * c.sc,
            0x7dffd8,
            0.014 * k,
            80,
          );
      },
    },
    kiln: {
      pose(c) {
        const P = c.P,
          stoke = c.spell === 'stoke';
        if (stoke) {
          P.lean += -0.2 * c.wind + 0.12 * c.strike;
          P.crouch += 0.1 * c.wind;
          P.roar = Math.max(P.roar, c.strike);
        } else {
          sway(c, 0.16, 0.3, 0.45);
          P.hop = 5 * c.wind * c.wind;
        }
        P.hurt = Math.max(P.hurt, 0.25 * c.ph + 0.5 * c.wind + 0.4 * c.strike);
        P.side = c.wind > 0.5 ? 0.012 * sin(c.now * 0.045) : 0;
      },
      phase(c, n) {
        for (const s of [-1, 1])
          shatter(
            c.x - c.fz * 26 * s * c.sc,
            c.y + 62 * c.sc,
            c.z + c.fx * 26 * s * c.sc,
            13,
            n > 1 ? [0x39363f, 0xd2703c, 0x9a452a] : [0x39363f, 0xd98f34, 0x6d6a78],
            5,
            -c.fz * s * 0.6,
            c.fx * s * 0.6,
            84,
            0.05,
            2800,
          );
        for (let q = 0; q < 90; q++) {
          const a = q * 2.4;
          bit(
            EMBER,
            c.x + cos(a) * 20,
            c.y + c.h * (0.2 + 0.6 * rnd()),
            c.z + sin(a) * 20,
            cos(a) * 50,
            30 + 80 * rnd(),
            sin(a) * 50,
            1000 + 900 * rnd(),
            2.6,
            0.8,
            1.5,
            400 * rnd(),
          );
        }
        for (let q = 0; q < 16; q++)
          bit(
            SMOKE,
            c.x - c.fx * 10,
            c.y + c.h,
            c.z - c.fz * 10,
            (rnd() - 0.5) * 50,
            50 + 40 * rnd(),
            (rnd() - 0.5) * 50,
            1700,
            8,
            26,
            0.6,
            q * 40,
          );
        for (const [r, w] of [
          [90, 0],
          [140, 180],
        ])
          mark(SHOCK, c.x, c.y + 1.2, c.z, r, 1, 950, 0, w);
        flash(c.x, c.y + 26, c.z, 0xff7a28, 0.45, 800);
      },
      fell(c) {
        const ms = c.e.deathMs || 4000,
          at = (u) => u * ms,
          cols = [0xd2703c, 0x9a452a, 0x7a3420, 0x39363f];
        for (let q = 0; q < 170; q++) {
          const a = q * 2.4,
            u = 0.02 + 0.4 * rnd();
          bit(
            EMBER,
            c.x + cos(a) * 22,
            c.y + c.h * (0.1 + 0.7 * rnd()),
            c.z + sin(a) * 22,
            cos(a) * 40,
            40 + 90 * rnd(),
            sin(a) * 40,
            1000 + 800 * rnd(),
            2.8,
            0.8,
            1.6,
            at(u),
          );
        }
        for (const [u, n, y] of [
          [0.42, 18, 74],
          [0.54, 24, 56],
          [0.62, 30, 40],
          [0.7, 34, 24],
        ])
          shatter(c.x, c.y + y * c.sc, c.z, n, cols, 5.4, c.fx * 0.2, c.fz * 0.2, 66, 0.02, 4200, at(u)); // he comes down course by course
        for (let q = 0; q < 34; q++)
          bit(
            SMOKE,
            c.x + (rnd() - 0.5) * 40,
            c.y + 14 + 40 * rnd(),
            c.z + (rnd() - 0.5) * 40,
            (rnd() - 0.5) * 24,
            26 + 30 * rnd(),
            (rnd() - 0.5) * 24,
            2300,
            9,
            30,
            0.55,
            at(0.36 + 0.5 * rnd()),
          );
        for (const [u, r] of [
          [0.02, 110],
          [0.18, 160],
          [0.62, 130],
          [0.72, 170],
        ])
          mark(SHOCK, c.x, c.y + 1.2, c.z, r, 0.9, 1000, 0, at(u));
        dustRing(c, 24, 22, 70, at(0.56));
        dustRing(c, 26, 30, 84, at(0.72));
        mark(SCORCH, c.x, c.y + 0.8, c.z, 74 * c.sc, 1, 12000, 2, at(0.6));
        flash(c.x, c.y + 24, c.z, 0xff8a30, 0.5, 900);
      },
      fall(c) {
        const P = c.P,
          u = c.u;
        P.hurt = 0.4 + 1.2 * bump(0, 0.2, 0.34, 0.46, u);
        P.roar = bump(0, 0.08, 0.26, 0.38, u);
        P.lean = -0.16 * bump(0, 0.1, 0.26, 0.38, u) + 0.16 * sm(0.4, 0.6, u);
        P.side = 0.018 * sin(c.now * 0.05) * bump(0.04, 0.14, 0.3, 0.42, u);
        c.ph = Math.max(c.ph, c.ph + (3 - c.ph) * sm(0.34, 0.5, u));
        P.crouch = 0.55 * sm(0.42, 0.7, u);
        P.sink = c.h * 0.62 * sm(0.5, 0.82, u);
        P.flat = 0.25 * sm(0.5, 0.82, u);
        P.gone = 0.92 * sm(0.52, 0.94, u);
      }, // flares, goes cold, and falls to bricks
      fx(c) {
        if (c.quiet) return;
        if (c.spell !== 'stoke') gather(c, 80, 1.1, EMBER);
        const t = c.time,
          on = c.dead ? 1 - sm(0.3, 0.5, c.u) : 1,
          k = c.live * on;
        for (let q = 0; q < 9; q++) {
          const a = (t * 0.42 + q / 9) % 1;
          puff(
            c.x - c.fx * (22 + 16 * a) * c.sc + sin(t + q) * 4 * a,
            c.y + (92 + 42 * a) * c.sc,
            c.z - c.fz * (22 + 16 * a) * c.sc,
            5 + 11 * a,
            1,
            1,
            SMOKE,
            a,
            q * 0.17,
            0.5 * c.live * (1 - c.gone),
          );
        }
        for (let q = 0; q < 20; q++) {
          const a = (t * 0.7 + q * 0.618) % 1,
            sd = W.hash2(q, 3) - 0.5,
            m = q % 2;
          puff(
            c.x + c.fx * (m ? 26 : -14) * c.sc - c.fz * sd * 26,
            c.y + (m ? 30 + 30 * a : 92 + 34 * a) * c.sc,
            c.z + c.fz * (m ? 26 : -14) * c.sc + c.fx * sd * 26,
            2.2,
            1,
            1,
            EMBER,
            a,
            0,
            1.3 * k,
          );
        }
        if (c.wind > 0.05 || c.strike > 0.05)
          for (let q = 0; q < 14; q++) {
            const a = (t * 1.8 + q * 0.0714) % 1,
              sd = W.hash2(q, 6) - 0.5;
            puff(
              c.x + c.fx * (24 + 26 * a) * c.sc - c.fz * sd * 24 * a,
              c.y + (36 + 10 * a) * c.sc,
              c.z + c.fz * (24 + 26 * a) * c.sc + c.fx * sd * 24 * a,
              4 + 6 * a,
              1,
              1,
              EMBER,
              a,
              0,
              0.9 * Math.max(c.wind, c.strike) * k,
            );
          }
        decal(
          c.x + c.fx * 20,
          c.y + 0.9,
          c.z + c.fz * 20,
          62 * c.grow,
          1,
          62 * c.grow,
          2,
          (0.34 + 0.1 * c.ph + 0.3 * c.wind) * k,
          0,
          0,
        );
        if (c.strike > 0.5 && c.s.hitAt !== c.e.w3cast && !c.dead) {
          c.s.hitAt = c.e.w3cast;
          mark(SHOCK, c.x + c.fx * 24, c.y + 1.2, c.z + c.fz * 24, 120, 1, 850);
          dustRing(c, 18, 24, 80, 0);
          shatter(c.x + c.fx * 28, c.y + 5, c.z + c.fz * 28, 12, cols2, 2.4, 0, 0, 70, 0.4, 1400);
        }
      },
    },
    briar: {
      pose(c) {
        const P = c.P;
        sway(c, 0.1, 0.24, 0.3);
        P.y = 1.2 * sin(c.now * 0.002);
      },
      phase(c) {
        petals(c, 60, 60, 0);
        for (const [r, w] of [
          [70, 0],
          [110, 160],
        ])
          mark(SHOCK, c.x, c.y + 1.2, c.z, r, 0.5, 900, 0, w);
        for (let q = 0; q < 40; q++) {
          const a = q * 2.4;
          bit(
            GOLD,
            c.x - c.fx * 8,
            c.y + c.h * 0.7,
            c.z - c.fz * 8,
            cos(a) * 46,
            20 + 50 * rnd(),
            sin(a) * 46,
            1500,
            2,
            0.7,
            1,
            300 * rnd(),
          );
        }
        flash(c.x, c.y + 40, c.z, 0xff6fb0, 0.25, 800);
      },
      fell(c) {
        const ms = c.e.deathMs || 3800,
          at = (u) => u * ms;
        petals(c, 60, 60, at(0.06));
        petals(c, 90, 40, at(0.4));
        petals(c, 70, 74, at(0.62));
        shatter(c.x, c.y + 24, c.z, 24, [0x6b4a34, 0x3f2a24, 0xfff0c4], 3.6, 0, 0, 56, 0, 2800, at(0.55));
        for (let q = 0; q < 60; q++) {
          const a = q * 2.4,
            r = 40 * Math.sqrt(q / 60);
          bit(
            GLINT,
            c.x + cos(a) * r,
            c.y + 3,
            c.z + sin(a) * r,
            0,
            14 + 20 * rnd(),
            0,
            1600,
            2.6,
            0.8,
            1.3,
            at(0.6 + 0.38 * rnd()),
          );
        }
        mark(EARTH, c.x, c.y + 0.7, c.z, 56 * c.sc, 1, 9000, 2, at(0.5));
        dustRing(c, 18, 20, 50, at(0.55));
      },
      fall(c) {
        const P = c.P,
          u = c.u;
        P.roar = 1.1 * bump(0, 0.1, 0.3, 0.44, u);
        P.lean = -0.18 * bump(0, 0.1, 0.28, 0.42, u) + 0.3 * sm(0.42, 0.7, u);
        c.ph = Math.max(c.ph, c.ph + (3 - c.ph) * sm(0.4, 0.66, u));
        P.crouch = 0.5 * sm(0.4, 0.62, u);
        P.sink = c.h * 0.72 * sm(0.5, 0.95, u);
        P.side = 0.12 * sm(0.4, 0.9, u);
        P.hurt = u;
        P.gone = sm(0.66, 1, u);
      }, // wilts, and leaves flowers
      fx(c) {
        if (c.quiet) return;
        gather(c, 72, 1.1, GLINT);
        const k = c.live * (1 - c.gone);
        for (let q = 0; q < 10; q++) {
          const a = (c.time * 0.28 + q * 0.1) % 1,
            an = q * 2.4 + c.time * 0.5,
            r = (20 + 16 * W.hash2(q, 3)) * c.sc;
          puff(c.x + cos(an) * r, c.y + c.h * (0.25 + 0.6 * a), c.z + sin(an) * r, 1.5, 1, 1, GOLD, a, 0, 0.9 * k);
        }
        if (c.now > c.s.next && !c.dead) {
          c.s.next = c.now + 420 - 180 * clamp01(c.ph);
          petals(c, 1, 14, 0);
        }
        if (c.strike > 0.5 && c.s.hitAt !== c.e.w3cast && !c.dead) {
          c.s.hitAt = c.e.w3cast;
          mark(EARTH, c.x + c.fx * 26, c.y + 0.7, c.z + c.fz * 26, 26, 1, 3000, 1);
          dustRing(c, 12, 22, 56, 0);
        }
      },
    },
    king: {
      pose(c) {
        const P = c.P;
        sway(c, 0.1, 0.16, 0.1);
        P.y = 1.5 + 1.8 * sin(c.now * 0.0013) + 9 * c.wind * c.wind; // he rises off the ground, his crook across him and the free hand high
        P.roar = Math.max(P.roar, c.spell === 'snuff' ? c.wind : 0);
        if (c.spell === 'snuff') P.lean -= 0.08 * c.wind;
      },
      phase(c, n) {
        for (let q = 0; q < 60; q++) {
          const a = q * 2.4,
            v = 30 + 50 * rnd();
          bit(
            SHRED,
            c.x + cos(a) * 14,
            c.y + c.h * (0.1 + 0.7 * rnd()),
            c.z + sin(a) * 14,
            cos(a) * v,
            16 + 40 * rnd(),
            sin(a) * v,
            1500 + 700 * rnd(),
            5,
            15,
            0.7,
            300 * rnd(),
          );
        }
        if (n > 1) {
          for (let q = 0; q < 90; q++) {
            const a = q * 2.4;
            bit(
              GOLD,
              c.x + c.fx * 8,
              c.y + c.h * 0.5,
              c.z + c.fz * 8,
              cos(a) * 60,
              10 + 70 * rnd(),
              sin(a) * 60,
              1300 + 800 * rnd(),
              2.6,
              0.8,
              1.4,
              300 * rnd(),
            );
          }
          flash(c.x, c.y + 50, c.z, 0xffc05a, 0.45, 1100);
          mark(LAMP, c.x, c.y + 0.9, c.z, 110, 0.5, 2200);
        } else mark(SHOCK, c.x, c.y + 1.2, c.z, 120, 0.4, 900);
      },
      fell(c) {
        const ms = c.e.deathMs || 6000,
          at = (u) => u * ms;
        for (let q = 0; q < 70; q++) {
          const a = q * 2.4;
          bit(
            SHRED,
            c.x + cos(a) * 18,
            c.y + c.h * (0.05 + 0.6 * rnd()),
            c.z + sin(a) * 18,
            cos(a) * 34,
            14 + 30 * rnd(),
            sin(a) * 34,
            1800,
            6,
            18,
            0.65,
            at(0.04 + 0.5 * rnd()),
          );
        }
        for (let q = 0; q < 240; q++) {
          const a = q * 2.4,
            u = 0.36 + 0.6 * rnd(),
            r = 26 * Math.sqrt(rnd());
          bit(
            GOLD,
            c.x + cos(a) * r,
            c.y + c.h * (0.05 + 0.6 * rnd()),
            c.z + sin(a) * r,
            cos(a) * 10,
            26 + 44 * rnd(),
            sin(a) * 10,
            1700 + 900 * rnd(),
            2.6,
            0.8,
            1.35,
            at(u),
          );
        }
        mark(LAMP, c.x, c.y + 0.9, c.z, 150, 0.45, 9000, 0, at(0.4));
        mark(LAMP, c.x, c.y + 1, c.z, 70, 0.55, 13000, 0, at(0.46));
        flash(c.x, c.y + 44, c.z, 0xffc870, 0.5, 2600);
      },
      fall(c) {
        const P = c.P,
          u = c.u;
        c.ph = 1.2 + 1.8 * sm(0.24, 0.52, u);
        P.crouch = 0.78 * sm(0.1, 0.28, u);
        P.lean = 0.2 * sm(0.08, 0.28, u) - 0.24 * sm(0.44, 0.62, u);
        P.roar = 0.4 * bump(0, 0.05, 0.08, 0.16, u) + 0.6 * sm(0.46, 0.64, u);
        P.hop = 9 * sm(0.62, 1, u);
        P.gone = sm(0.66, 1, u);
        if (u > 0.4 && c.s.blast < 1 && !c.quiet) {
          c.s.blast = 1;
          flash(c.x, c.y + 40, c.z, 0xffc870, 0.6, 1800);
        }
      }, // he kneels, the lantern lights, and he looks up
      fx(c) {
        const t = c.time,
          k = c.live * (1 - c.gone),
          lit = c.dead ? clamp01(c.ph - 1.2) * 1.4 : Math.max(0, c.ph - 0.6) * 0.55,
          dark = c.dead ? 1 - sm(0.2, 0.5, c.u) : 1;
        if (c.quiet) return;
        gather(c, 84, 1, HEX);
        for (let q = 0; q < 16; q++) {
          const a = (t * 0.32 + q * 0.0625) % 1,
            an = q * 2.4 + t * 0.35,
            r = (22 + 18 * a) * c.sc;
          puff(
            c.x + cos(an) * r - c.fx * 10,
            c.y + 3 + 16 * a,
            c.z + sin(an) * r - c.fz * 10,
            7 + 8 * a,
            1,
            1,
            SHRED,
            a,
            q * 0.11,
            0.55 * k * dark,
          );
        }
        if (c.wind > 0.05)
          for (let q = 0; q < 14; q++) {
            const a = (t * 1.1 + q * 0.0714) % 1,
              an = q * 2.4 + t * 2,
              r = (60 * (1 - a) + 6) * c.sc;
            puff(
              c.x + cos(an) * r,
              c.y + c.h * (0.45 + 0.35 * sin(an * 1.7) * (1 - a)),
              c.z + sin(an) * r,
              5 + 6 * (1 - a),
              1,
              1,
              SHRED,
              0.2 + 0.4 * a,
              0,
              0.8 * c.wind * k,
            );
          } // the dark is pulled in
        if (lit > 0.05) {
          const lx = c.x + c.fx * 14 * c.sc,
            lz = c.z + c.fz * 14 * c.sc,
            ly = c.y + c.h * 0.42;
          light(lx, ly, lz, 0xffb850, 0.05 * lit * k, 170);
          for (let q = 0; q < 16; q++) {
            const a = (t * 0.6 + q * 0.0625) % 1,
              an = q * 2.4;
            puff(
              lx + cos(an) * 12 * a,
              ly + 30 * a + sin(an) * 6,
              lz + sin(an) * 12 * a,
              2,
              1,
              1,
              GOLD,
              a,
              0,
              1.2 * Math.min(1, lit) * k,
            );
          }
        }
      },
    },
  };
  const cols2 = [0xff8a30, 0x9a452a, 0xffc04a];
  function petals(c, n, force, wait) {
    for (let q = 0; q < n; q++) {
      const a = rnd() * 6.283,
        r = (10 + 16 * rnd()) * c.sc;
      chunk(
        c.x + cos(a) * r,
        c.y + c.h * (0.25 + 0.6 * rnd()),
        c.z + sin(a) * r,
        cos(a) * force,
        force * (0.4 + 1.2 * rnd()),
        sin(a) * force,
        2.5,
        0.35,
        1.8,
        [0xff2f86, 0xff5fa4, 0xb3124f, 0x46a83e][q % 4],
        0.25,
        2400 + 900 * rnd(),
        wait + rnd() * 300,
      );
    }
  }

  // Heavy feet leave cracks in the road; the queen's roots turn the earth.
  const SPEC = {
    warden: {
      boss: true,
      act: ACT.warden,
      tint: 0x7fa0ff,
      stride: [0.6, 0.62, 0.24, 0.32],
      h: 112,
      turn: 0.1,
      body: [3, 0.05, 26, 0],
      gait: [0.55, 4.4, 0.07],
      ink: 1.5,
      foot: 34,
      lane: 0,
      dust: 9,
      die: 3900,
      core: [14, 44, 0, 14, 0xffa030],
      coreBy: [0.7, 1.4, 1.4, 1],
      light: [0xffa84a, 900, 26],
      lightBy: [0.5, 1, 1, 1],
    },
    tidemother: {
      boss: true,
      act: ACT.tidemother,
      tint: 0x35d6d0,
      h: 96,
      turn: 0.05,
      body: [0, 0.015, 30, 0],
      gait: [0, 0, 0],
      glide: true,
      ink: 1.4,
      foot: 42,
      lane: 0,
      dust: 0,
      die: 4000,
      core: [18, 48, -10, 13, 0x5dffd0],
      coreBy: [0.7, 0.9, 1.3, 0.6],
      light: [0x6fffe0, 900, 40],
      lightBy: [0.7, 0.9, 1.1, 0.7],
    },
    kiln: {
      boss: true,
      act: ACT.kiln,
      tint: 0xff7a2a,
      stride: [0.55, 0.66, 0.24, 0.35],
      h: 104,
      turn: 0.095,
      body: [2.6, 0.06, 25, 0],
      gait: [0.6, 5, 0.06],
      ink: 1.6,
      foot: 40,
      lane: 0,
      dust: 10,
      die: 4300,
      ember: 1,
      vein: [0.45, 0.8, 1, 0],
      coreBy: [0.9, 1.2, 1.7, 0],
      core: [22, 37, 0, 16, 0xff6a14],
      light: [0xff7a28, 1500, 24],
      lightBy: [0.8, 1.1, 1.4, 0],
      step(x, y, z) {
        mark(K.PRINT, x, y + 0.7, z, 17, 0.6, 5000, 0);
      },
    },
    briar: {
      boss: true,
      act: ACT.briar,
      tint: 0xff4f9c,
      h: 104,
      turn: 0.17,
      body: [1.6, 0.03, 24, 0],
      gait: [0.5, 1.4, 0.03],
      ink: 1.4,
      foot: 36,
      lane: 0,
      dust: 5,
      die: 4000,
      core: [7, 78, 0, 10, 0xffc040],
      coreBy: [0.4, 0.8, 0.8, 0],
      light: [0xff8ac0, 600, 34],
      lightBy: [0.4, 1, 1, 0.6],
      step(x, y, z) {
        mark(EARTH, x + (rnd() - 0.5) * 40, y + 0.6, z + (rnd() - 0.5) * 40, 9, 0.8, 3000, rnd() * 6);
      },
    },
    king: {
      boss: true,
      act: ACT.king,
      tint: 0x8f86ff,
      h: 128,
      turn: 0.05,
      body: [0, 0.012, 42, 0],
      gait: [0, 0, 0],
      glide: true,
      ink: 1.5,
      foot: 38,
      lane: 0,
      dust: 0,
      die: 6400,
      ember: 1,
      vein: [0, 0.35, 1, 1.3],
      veinCol: [2.7, 1.35, 0.3],
      core: [10, 56, 0, 17, 0xffb040],
      coreBy: [0, 0.35, 1.1, 2.4],
      light: [0xffbe62, 1500, 46],
      lightBy: [0, 0.3, 1, 2.2],
    },
  };
  for (const k in ACT) {
    const pose = ACT[k].pose;
    ACT[k].pose = (c) => {
      pose(c);
      reel(c);
    };
  }
  return { SPEC, BUILD };
});
