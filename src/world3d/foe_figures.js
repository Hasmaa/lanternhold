// World 3D: the bodies of the special foes: Gloomwing, Burrower, Tar Slime and slimelet, Standard-bearer, Sapper, Hollow
// Shade. enemies.js holds the machinery (joints, poses, shaders, layers) and hands it over as a kit; each entry of
// FOE_FIGURES returns { SPEC, BUILD }. Figures face +x with the feet at the origin; +z is their right hand. What the SPEC
// fields mean is written next to the SPEC table in enemies.js.
'use strict';

(globalThis.FOE_FIGURES || (globalThis.FOE_FIGURES = [])).push((K) => {
  const { T, W, M, steel, add, ball, rbox, lathe, limb, tube, ringG, spike, joint, eyes, PI, JELLY } = K;
  const sin = Math.sin,
    cos = Math.cos;

  // A bent cloth or skin with two sides. at(u, v) gives [x, y, z, shade or r, g, b]; off separates the two sides. o.one: only
  // the side that faces dU x dV, for closed shapes.
  function sheet(p, nu, nv, at, m, o = {}) {
    const pos = [],
      cl = [],
      ix = [],
      off = o.off || [-0.5, 0, 0],
      row = nu + 1,
      side = row * (nv + 1),
      two = o.one ? 1 : 2;
    for (let k = 0; k < two; k++)
      for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
          const q = at(i / nu, j / nv),
            c = q[3] === undefined ? 1 : q[3];
          pos.push(q[0] + off[0] * k, q[1] + off[1] * k, q[2] + off[2] * k);
          cl.push(c, q[4] === undefined ? c : q[4], q[5] === undefined ? c : q[5]);
        }
    for (let k = 0; k < two; k++)
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++) {
          const a = k * side + j * row + i,
            b = a + 1,
            c = a + row,
            d = c + 1;
          if (k || o.one) ix.push(a, b, c, b, d, c);
          else ix.push(a, c, b, b, c, d);
        }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(cl, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    return add(p, g, m, o.x || 0, o.y || 0, o.z || 0, o);
  }
  // The crown and cloak only champions wear.
  function crown(h, x, y, r) {
    const c = joint(h, x, y, 0, [0, 0, 0], 0, 0, 0, 0, { champ: true }),
      gold = M(0xffc52e, 0.24, 0.55, 0.22),
      gem = M(0xff3b5c, 0.15, 0, 1.3);
    lathe(
      c,
      [
        [r * 0.94, -r * 0.2],
        [r * 1.06, -r * 0.16],
        [r * 1.02, r * 0.2],
        [r * 1.1, r * 0.34],
        [r * 0.9, r * 0.3],
        [r * 0.94, -r * 0.2],
      ],
      gold,
      0,
      0,
      0,
      { hard: 1, seg: 24 },
    );
    for (let i = 0; i < 6; i++) {
      const a = (i * PI) / 3 + 0.5,
        k = 1;
      spike(c, r * 0.27, r * 1.05 * k, gold, cos(a) * r * 1.02, r * 0.75, sin(a) * r * 1.02, {
        rot: [sin(a) * 0.16, 0, -cos(a) * 0.16],
      });
      ball(c, r * 0.13, gold, cos(a) * r * 1.13, r * 1.34, sin(a) * r * 1.13, { ink: 0, seg: 8, seg2: 6 });
    }
    ball(c, r * 0.2, gem, r * 1.08, r * 0.08, 0, { ink: 0.4, seg: 10, seg2: 8 });
  }
  function cloak(g, x, y, w, len) {
    const c = joint(g, x, y, 0, [0, 0, 0.12], 0.8, 0, 0, 0.05, { champ: true });
    sheet(
      c,
      8,
      8,
      (u, v) => {
        const z = (u - 0.5) * w * (0.72 + 0.5 * v),
          e = v > 0.9 ? 0.55 : 1;
        return [
          -1.5 - len * 0.34 * v - 1.6 * sin(u * PI * 3) * v + 2.2 * Math.abs(u - 0.5),
          -len * v,
          z,
          v > 0.86 ? 2.2 : 0.75 + 0.4 * (1 - v),
          v > 0.86 ? 2.4 : e * 0.7,
          v > 0.86 ? 0.9 : 0.8,
        ];
      },
      M(0xc01f3c, 0.85),
      { ink: 0.9, off: [-0.7, 0, 0] },
    );
  }
  K.sheet = sheet;
  K.crown = crown;
  K.cloak = cloak;

  const BUILD = {
    // Gloomwing: a moth-bat, all wings and eyes. Violet night fur, wings that burn pink at the rim, a pale moon on each.
    flyer(g) {
      const fur = M(0x4a3aa8, 0.8),
        light = M(0xb9a4ff, 0.8),
        dark = M(0x2a1f66, 0.8),
        pink = M(0xff4fa6, 0.6, 0, 0.35),
        claw = M(0xfff2d2, 0.4),
        eye = M(0xfff07a, 0.2, 0, 1.9);
      const b = joint(g, 0, 9, 0, [0, 0, 0.08], 0, 1.6, 1.7);
      ball(b, 7.2, fur, 0, 0, 0, { s: [1.25, 0.95, 0.95] });
      ball(b, 5.6, light, 2.6, -2, 0, { s: [1.05, 0.8, 0.86], ink: 0 });
      for (let i = 0; i < 9; i++) {
        const a = i * 0.7;
        spike(b, 1.8, 5.2, light, 5.2 - 0.6 * (i % 2), 0.4 + 5.2 * sin(a) * 0.8, cos(a) * 5.6, {
          rot: [cos(a) * 1.3, 0, -0.9],
          ink: 0.4,
        });
      } // ruff
      const t = joint(g, -7.5, 9, 0, [0, 0.22, 0.12], 1.4, 0, 1.4, 0.05);
      for (const s of [-1, 0, 1])
        tube(
          t,
          [
            [0, 0, 0],
            [-5, -0.6, s * 2.4],
            [-10, 1.6, s * 5],
          ],
          [2.6, 1.5, 0.15],
          s ? fur : dark,
          { s: [1, 0.7, 1] },
        );
      const h = joint(g, 7.6, 11.4, 0, [0.04, 0, 0.09], 0.9, 0, 1.7, 0, { look: 0.8, roar: [0, 0, 0.3], size: 1.15 });
      ball(h, 5.9, fur, 1.4, 1.2, 0, { s: [0.95, 0.92, 1.08] });
      ball(h, 2.7, light, 6, -0.7, 0, { s: [0.9, 0.8, 1.1], ink: 0.6 });
      ball(h, 0.95, M(0x1a0f30, 0.3), 8.4, 0, 0, { ink: 0 });
      for (const s of [-1, 1]) {
        ball(h, 2.7, eye, 4.8, 2.9, s * 3.3, { s: [0.7, 1, 1], ink: 0.8 });
        ball(h, 1.1, M(0x1a0f30, 0.2), 6.5, 2.8, s * 3.5, { s: [0.5, 1.3, 0.8], ink: 0 });
        spike(h, 0.6, 2.2, claw, 7.4, -2.4, s * 1.2, { rot: [PI, 0, 0], ink: 0 });
        const ear = joint(h, 0, 5, s * 3.6, [0.12, 0, 0.12], 1 + s * 0.3, 0, 1.5, 0.04);
        tube(
          ear,
          [
            [0, 0, 0],
            [-1, 5, s * 2.6],
            [-3.6, 10.5, s * 4.4],
          ],
          [3, 2.8, 0.1],
          fur,
          { s: [0.55, 1, 1] },
        );
        tube(
          ear,
          [
            [0.9, 0.6, s * 0.3],
            [0.2, 4.6, s * 2.5],
            [-2.4, 8.8, s * 4],
          ],
          [1.6, 1.5, 0.1],
          pink,
          { s: [0.55, 1, 1], ink: 0 },
        );
        // The wing: an inner panel and a tip that follows it a beat later. Fingers fan out, the rim is scalloped.
        const rate = 3.1,
          wing = joint(g, 0.6, 11.4, s * 4.4, [s * -0.62, 0, s * 0], 0, 0, rate, 0, { roar: [s * -0.3, 0, 0] }),
          tip = joint(wing, 0, 0.8, s * 13, [s * -0.55, 0, 0], -0.95, 0, rate, 0);
        const paint = (u, v, x0, x1, y, z) => {
          const k = Math.abs(sin(PI * v * 3)),
            edge = Math.max(u > 0 ? 0 : 0, Math.abs(v - 0.5) * 2);
          return [x0 + (x1 - x0) * v, y - 1.6 * k * 0.6, z, 0.45 + 0.65 * edge, 0.42 + 0.35 * edge, 0.75 + 0.45 * edge];
        };
        const wm = M(0xe25bd0, 0.7, 0, 0.16);
        sheet(
          wing,
          6,
          12,
          (u, v) => {
            const z = 13 * u,
              lead = 6.5 + 4 * u,
              tail = -8 - 4 * u;
            return paint(u, v, lead, tail + 2.6 * Math.abs(sin(PI * v * 2)) * (v > 0.8 ? 1 : 0), 0.8 * u, s * z);
          },
          wm,
          { off: [0, -0.6, 0], ink: 0.9 },
        );
        sheet(
          tip,
          8,
          12,
          (u, v) => {
            const z = 17 * u,
              lead = 10.5 - 1 * u * u * 3,
              tail = -12 + 15 * u * u,
              sc = 1.6 * Math.abs(sin(PI * (u * 2.5))) * (v > 0.75 ? (v - 0.75) * 4 : 0),
              q = paint(u, v, lead, tail + sc * 1.6, 0, s * z),
              rim = Math.max(u * u, v > 0.8 ? 0.6 : 0);
            q[3] += 0.75 * rim;
            q[4] *= 1 - 0.3 * rim;
            return q;
          },
          wm,
          { off: [0, -0.6, 0], ink: 0.9 },
        );
        tube(
          wing,
          [
            [4, 0.4, 0],
            [8, 1.2, s * 6],
            [10.4, 1, s * 13],
          ],
          [1.7, 1.3, 1.1],
          dark,
          { n: 8, rad: 9, ink: 0.7 },
        );
        for (const x of [-11.5, -1])
          tube(
            tip,
            [
              [10, 0.5, 0],
              [x * 0.3 + 5, 0.8, s * 6],
              [x + 5, 0.4, s * 12.5],
            ],
            [1, 0.8, 0.2],
            dark,
            { n: 7, rad: 7, ink: 0.4 },
          );
        tube(
          tip,
          [
            [10.4, 0.5, 0],
            [10, 0.9, s * 9],
            [7.6, 0.2, s * 17.4],
          ],
          [1.2, 0.9, 0.15],
          dark,
          { n: 8, rad: 8, ink: 0.6 },
        );
        spike(tip, 0.9, 3.4, claw, 12, 1.2, s * 0.2, { rot: [0, 0, -1.1], ink: 0.5 });
        for (const [r, m2, dy] of [
          [3.5, pink, 0.75],
          [2.3, M(0xfff0c8, 0.5, 0, 0.8), 0.95],
          [1, dark, 1.1],
        ])
          for (const up of [1, -1])
            add(tip, new T.CylinderGeometry(r, r, 0.3, 20), m2, -0.6, up > 0 ? dy : -dy - 0.4, s * 5.4, { ink: 0 });
        const leg = joint(g, -1, 4.4, s * 2.6, [0, 0, 0.3], s, 0, 1.6);
        limb(leg, 1.3, 1, 3.6, dark);
        for (const z of [-1, 1]) spike(leg, 0.5, 2.6, claw, 0.9, -5, z, { rot: [PI, 0, 0.5], ink: 0.4 });
      }
      crown(h, 0.4, 6.4, 3.8);
    },

    // Burrower: a barrel of a mole with shovel hands, brass goggles, a miner's lamp and a star for a nose.
    digger(g) {
      const fur = M(0x6a3a1e, 0.85),
        light = M(0xa8683a, 0.85),
        pink = M(0xff8f9c, 0.45),
        claw = M(0xfff0cc, 0.35),
        brass = steel(0xf2b23a),
        leather = M(0x3a2216, 0.8),
        scarf = M(0xff7a1e, 0.8),
        lamp = M(0xffe08a, 0.2, 0, 2.2);
      for (const s of [-1, 1]) {
        const leg = joint(g, -3, 7, s * 5, [0, 0, 0.75], s > 0 ? 0 : PI, 2);
        limb(leg, 3.4, 2.6, 4.2, fur);
        rbox(leg, 7.6, 2.6, 5, 1.1, pink, 1.8, -5.6, 0);
        for (const z of [-1.5, 0, 1.5]) spike(leg, 0.6, 2, claw, 6, -5.8, z, { rot: [0, 0, -PI / 2], ink: 0.3 });
      }
      const b = joint(g, -1, 9, 0, [0.03, -0.12, 0], 0);
      ball(b, 10.6, fur, -1, 5.4, 0, { s: [1.08, 0.98, 1.02], seg: 40, seg2: 26 });
      ball(b, 8, light, 3.8, 3.4, 0, { s: [0.85, 0.95, 0.96], ink: 0 });
      for (const s of [-1, 1])
        add(b, new T.TorusGeometry(10.4, 0.95, 9, 40), leather, -1, 5.4, 0, {
          rot: [s * 0.7, 0, 0],
          s: [1.08, 0.98, 1],
          ink: 0.5,
        });
      rbox(b, 6, 7, 9.4, 1.6, leather, -10.6, 7.4, 0, { ink: 0.8 });
      ringG(b, 2, 0.6, brass, -14, 7.4, 0, { rot: [0, PI / 2, 0], ink: 0.4 });
      limb(b, 0.9, 0.9, 13, M(0xb0783f, 0.8), -9.6, 17, -4, { rot: [0.5, 0, 0], ink: 0.6 });
      rbox(b, 1.6, 6.4, 4.8, 0.7, steel(0xaeb8c8), -9.6, 18, -4.6, { rot: [0.5, 0, 0], ink: 0.7 });
      const t = joint(g, -11, 8, 0, [0, 0.35, 0.1], 1, 0, 0, 0.05);
      tube(
        t,
        [
          [0, 0, 0],
          [-5, 0, 0],
          [-9, 3, 0],
        ],
        [1.8, 1.3, 0.4],
        pink,
        { n: 8, rad: 10 },
      );
      const h = joint(g, 6, 17.6, 0, [0.05, 0, 0.07], 0.8, 0, 0, 0, {
        look: 0.8,
        cheer: [0, 0, 0.25],
        strike: [0, 0, -0.3],
        size: 1.12,
      });
      ball(h, 7.4, fur, 0.6, 1.4, 0, { s: [1.02, 0.92, 1.05] });
      ringG(h, 6.6, 1.7, scarf, -0.8, -3, 0, { rot: [PI / 2, 0.35, 0], ink: 0.8 });
      limb(h, 5, 2.7, 6.4, light, 3.6, 0.4, 0, { rot: [0, 0, 1.42] });
      ball(h, 1.6, pink, 11.6, -0.6, 0, { ink: 0.6 });
      for (let i = 0; i < 9; i++) {
        const a = (i * PI * 2) / 9;
        tube(
          h,
          [
            [11.4, -0.6, 0],
            [12.8, -0.6 + sin(a) * 2, cos(a) * 2],
            [13.2, -0.6 + sin(a) * 4, cos(a) * 4],
          ],
          [0.9, 0.95, 0.35],
          pink,
          { n: 4, rad: 7, ink: 0.35 },
        );
      }
      ringG(h, 7.3, 0.9, leather, 0.6, 3.2, 0, { rot: [PI / 2, 0, 0], ink: 0.4 });
      for (const s of [-1, 1]) {
        lathe(
          h,
          [
            [0, -0.8],
            [2.8, -0.8],
            [3, 1],
            [2.4, 1.6],
            [0, 1.6],
          ],
          brass,
          5.6,
          3.3,
          s * 3.2,
          { rot: [0, 0, -PI / 2], hard: 1, seg: 20, ink: 0.7 },
        );
        ball(h, 2.1, M(0x4fe0c8, 0.1, 0, 0.9), 6.6, 3.3, s * 3.2, { s: [0.5, 1, 1], ink: 0 });
        ball(h, 0.6, M(0xffffff, 0.1, 0, 1), 7.7, 4.2, s * 3 + 0.6, { ink: 0, seg: 6, seg2: 5 });
        rbox(h, 1, 3.4, 1.9, 0.3, claw, 9.4, -4, s * 1.05, { ink: 0.4 });
      }
      lathe(
        h,
        [
          [7.4, 0],
          [7.7, 1.2],
          [6.8, 3.8],
          [3.6, 5.6],
          [0, 6],
        ],
        M(0xd08a2a, 0.5, 0.3),
        0.2,
        4.6,
        0,
        { seg: 26 },
      );
      lathe(
        h,
        [
          [0, 0],
          [2.4, 0],
          [2.8, 2.2],
          [0, 2.2],
        ],
        brass,
        6,
        8.4,
        0,
        { rot: [0, 0, -1.3], hard: 1, seg: 16, ink: 0.6 },
      );
      ball(h, 1.9, lamp, 8.2, 8.9, 0, { s: [0.5, 1, 1], ink: 0 });
      for (const s of [-1, 1]) {
        // shovels
        const a = joint(g, 2.6, 15, s * 9.4, [0, s * 0.12, 0.6], s > 0 ? PI : 0, 0, 0, 0, {
          cheer: [0, 0, 1.5],
          strike: [s * 0.25, 0, 2.5],
        });
        limb(a, 4, 3.2, 6, fur, 0, 0, 0, { rot: [s * -0.35, 0, 0.55] });
        rbox(a, 4.4, 9, 10.4, 1.7, pink, 5.6, -6.6, s * 3.2, { rot: [0, s * -0.25, 0.35] });
        for (let i = -2; i <= 2; i++)
          tube(
            a,
            [
              [7, -9.4, s * 3.2 + i * 2.1],
              [9.4, -13, s * 3.2 + i * 2.7],
              [12.6, -14.6, s * 3.2 + i * 2.9],
            ],
            [1.35, 1.15, 0.1],
            claw,
            { n: 6, rad: 9, ink: 0.7 },
          );
      }
      crown(h, 0, 10.4, 5);
    },

    // Tar Slime: a wobbling heap you can see into. Whatever it rolled over is still in there.
    splitter(g) {
      const goo = M(0x2c1a48, 0.08, 0, 0.05, JELLY),
        deep = M(0x170a26, 0.1, 0, 0, JELLY),
        bone = M(0xfff2d2, 0.5, 0, 0.35),
        rust = steel(0xc8d0dc),
        wood = M(0xc98a4a, 0.8, 0, 0.12),
        eye = M(0xffc21a, 0.15, 0, 2.1),
        dark = M(0x160822, 0.3);
      const b = joint(g, 0, 0, 0, [0.05, 0, 0.06], 0, 0, 0, 0.02);
      lathe(
        b,
        [
          [0, 0],
          [17.6, 0],
          [18.6, 1.6],
          [16.4, 5],
          [15.6, 11],
          [14.4, 18],
          [11, 25],
          [6, 30],
          [0, 31.6],
        ],
        goo,
        0,
        0,
        0,
        { seg: 44 },
      );
      for (let i = 0; i < 9; i++) {
        const a = i * 0.698 + 0.2,
          k = 0.7 + 0.5 * W.hash2(i, 3);
        ball(b, 4.4 * k, goo, cos(a) * 16.4, 1.6, sin(a) * 16.4, { s: [1.2, 0.6, 1.2] });
        if (i % 2)
          lathe(
            b,
            [
              [0, -5 * k],
              [1.7, -4 * k],
              [1.2, 0],
              [0.4, 4],
            ],
            deep,
            cos(a) * 14.4,
            12 + 5 * W.hash2(i, 8),
            sin(a) * 14.4,
            { ink: 0.5, seg: 10 },
          );
      }
      // Inside: a skull and bones, a lost helmet, a sword, an arrow, a wagon wheel, a boot.
      const in1 = joint(b, 0, 14, 0, [0.12, 0.3, 0.1], 0.6, 1, 0.5);
      ball(in1, 4.4, bone, 6.4, 3, 6, { s: [1, 0.95, 0.9], ink: 0.6 });
      rbox(in1, 3.4, 2.6, 4, 0.8, bone, 8.4, -1, 6.6, { ink: 0.5 });
      for (const z of [4.6, 7.8]) ball(in1, 1.2, dark, 9.8, 3.4, z, { ink: 0 });
      ringG(in1, 6, 1, wood, -3, -3, 7.4, { rot: [0.5, 0.3, 0] });
      for (let i = 0; i < 3; i++)
        limb(in1, 0.6, 0.6, 11, wood, -3 + 5.5 * cos(i * 1.05 + 0.3) * 0, -3, 7.4, {
          rot: [0.5, 0.3, i * 1.05],
          y: 0,
          ink: 0.3,
        });
      rbox(in1, 1, 15, 2.6, 0.4, rust, 1.6, 8, -4, { rot: [0.5, 0, -0.5], ink: 0.5 });
      rbox(in1, 1.6, 1.6, 7, 0.5, M(0xffc040, 0.3, 0.4, 0.2), -1.4, 2.6, -7, { rot: [0.5, 0, -0.5], ink: 0.5 });
      lathe(
        in1,
        [
          [0, 5],
          [3.6, 4],
          [5, 0],
          [5.6, -1],
          [4.6, -1],
        ],
        rust,
        6,
        -7,
        -6,
        { rot: [0.7, 0, 0.6], ink: 0.6 },
      );
      const fl = joint(g, 0, 27, 0, [0.07, 0, 0.09], 0.9, 0, 0, 0.05);
      limb(fl, 0.75, 0.75, 17, wood, -5, 9, 3, { rot: [0.35, 0, 0.35], ink: 0.6 });
      for (const r of [0, PI / 2])
        rbox(fl, 0.4, 5, 3.4, 0.2, M(0xffffff, 0.7), -5.6, 8.4, 2.6, { rot: [0.35, r, 0.35], ink: 0.4 }); // an arrow that did not help
      ball(fl, 3, goo, -2, 3.4, 0, { s: [1.2, 1, 1.2] });
      ball(fl, 1.7, goo, 1.6, 6.6, -1.6, { ink: 0.7 });
      const f = joint(b, 12, 17, 0, [0.03, 0.05, 0.04], 1, 0, 0, 0, { look: 0.5, cheer: [0, 0, 0.2] });
      for (const s of [-1, 1]) {
        ball(f, 3.9, eye, 1.4, 4, s * 5.2, { s: [0.7, 1, 1] });
        ball(f, 1.7, dark, 3.7, 3.7, s * 5, { s: [0.5, 1.25, 0.9], ink: 0 });
        ball(f, 0.7, M(0xffffff, 0.1, 0, 1.2), 4.3, 5.4, s * 5 + 0.8, { ink: 0, seg: 6, seg2: 5 });
        tube(
          f,
          [
            [0.6, 9.6, s * 8.6],
            [2.4, 8.6, s * 5.6],
            [2.6, 6.8, s * 2.2],
          ],
          [1.6, 2, 1],
          deep,
          { n: 6, rad: 10, ink: 0.5 },
        );
      }
      tube(
        f,
        [
          [1.6, -2.6, -6.4],
          [4, -4.6, -2.6],
          [4, -4.6, 2.6],
          [1.6, -2.6, 6.4],
        ],
        [0.8, 1.9, 1.9, 0.8],
        dark,
        { n: 9, rad: 10, ink: 0 },
      );
      for (const z of [-3.6, -0.8, 2.2])
        spike(f, 0.95, 2.6, bone, 4.8 - Math.abs(z) * 0.12, -4, z, { rot: [PI, 0, 0.1], ink: 0.3 });
      crown(g, 0, 29, 7);
    },

    slimelet(g) {
      const goo = M(0x38205c, 0.08, 0, 0.06, JELLY),
        eye = M(0xffc21a, 0.15, 0, 2),
        dark = M(0x160822, 0.3),
        bone = M(0xfff2d2, 0.5, 0, 0.35);
      const b = joint(g, 0, 0, 0, [0.08, 0, 0.08], 0, 0, 0, 0.03);
      lathe(
        b,
        [
          [0, 0],
          [8.4, 0],
          [9, 1],
          [7.8, 4],
          [7, 8],
          [4.4, 12],
          [1.4, 15],
          [0, 16],
        ],
        goo,
        0,
        0,
        0,
        { seg: 28 },
      );
      ball(b, 1.5, goo, -1.4, 16.4, 0.4, { ink: 0.8 });
      limb(b, 0.9, 0.9, 6, bone, -1.4, 8, 2.6, { rot: [0.9, 0, 0.5], ink: 0.4 });
      for (const s of [-1, 1]) {
        ball(b, 2.5, eye, 5.6, 8, s * 3, { s: [0.75, 1, 1], ink: 0.8 });
        ball(b, 1.1, dark, 7.2, 7.8, s * 2.9, { s: [0.5, 1.2, 0.9], ink: 0 });
      }
      tube(
        b,
        [
          [6.6, 4.4, -2],
          [7.8, 3.6, 0],
          [6.6, 4.4, 2],
        ],
        [0.4, 0.9, 0.4],
        dark,
        { n: 5, rad: 8, ink: 0 },
      );
      crown(g, 0, 14, 4);
    },

    // Standard-bearer: a shaggy ram in a cream tabard under a banner twice his size.
    herald(g) {
      const wool = M(0xf4e6cc, 0.9),
        hide = M(0x7a4630, 0.75),
        horn = M(0xd9a05a, 0.45),
        hornD = M(0x8a5a30, 0.5),
        red = M(0xd8281e, 0.8),
        gold = steel(0xffc23c),
        hoof = M(0x2c1a16, 0.5),
        wood = M(0x8a5026, 0.8),
        iron = steel(0x9aa4b6);
      for (const s of [-1, 1]) {
        const leg = joint(g, -0.6, 11, s * 4, [0, 0, 0.62], s > 0 ? 0 : PI, 2.2);
        limb(leg, 4, 2.6, 6.4, wool);
        limb(leg, 2.4, 2, 3, hide, 0.4, -6, 0);
        rbox(leg, 5.8, 3, 4.6, 1, hoof, 1.2, -9.6, 0);
      }
      const b = joint(g, 0, 11, 0, [0, -0.1, 0]);
      for (const [x, y, z, r] of [
        [0, 4, 0, 8.6],
        [-3, 9, 3.6, 5.4],
        [-3, 9, -3.6, 5.4],
        [2, 10, 0, 6.4],
        [-5, 3, 0, 6],
        [0, 11.4, 5, 4.4],
        [0, 11.4, -5, 4.4],
      ])
        ball(b, r, wool, x, y, z, { s: [0.95, 0.95, 1] });
      const tab = joint(g, 7, 22, 0, [0, 0, 0.14], 1, 0, 0, 0.045);
      rbox(tab, 1.4, 14, 8.6, 0.6, red, 0.8, -6.6, 0, { rot: [0, 0, 0.05], ink: 0.8 });
      rbox(tab, 1.6, 1.6, 9, 0.6, gold, 1.4, -13, 0, { ink: 0.5 });
      ringG(tab, 2.4, 0.7, gold, 1.7, -5.4, 0, { rot: [0, PI / 2, 0], ink: 0.4 });
      ball(tab, 1.1, gold, 1.8, -5.4, 0, { s: [0.5, 1, 1], ink: 0 });
      ringG(b, 8.6, 1.1, hoof, 0, 2.2, 0, { rot: [PI / 2, 0, 0], s: [0.98, 1.04, 1], ink: 0.7 });
      const h = joint(g, 4.6, 25.6, 0, [0.05, 0.05, 0.06], 0.6, 0, 0, 0, { look: 0.9, cheer: [0, 0, 0.3], size: 1.16 });
      ball(h, 6, wool, -0.6, 3.4, 0);
      limb(h, 4.4, 2.9, 6.4, hide, 1.6, 2.6, 0, { rot: [0, 0, 1.05] });
      for (const s of [-1, 1]) ball(h, 0.6, hoof, 9.4, -0.6, s * 1.3, { ink: 0 });
      rbox(h, 0.8, 0.9, 3.6, 0.3, hoof, 8.8, -2.4, 0, { ink: 0 });
      eyes(h, 4.6, 4.2, 3.1, 1.7, 0xffffff, 0x2a120c, 0x4a2416);
      for (const s of [-1, 1]) {
        const pts = [],
          rr = [];
        for (let i = 0; i <= 9; i++) {
          const a = 1.2 + i * 0.62,
            q = 6.6 - i * 0.42;
          pts.push([-0.6 - cos(a) * q * 0.9, 4.4 + sin(a) * q, s * (4.6 + i * 0.62)]);
          rr.push(2.8 - i * 0.27);
        }
        tube(h, pts, rr, horn, { n: 14, rad: 12 });
        for (const i of [2, 4, 6])
          ringG(h, rr[i] * 1.02, 0.42, hornD, ...pts[i], { rot: [0.2, 0, 1.2 + i * 0.62], ink: 0 });
        tube(
          joint(h, 0, 2, s * 5, [0.16, 0, 0.1], 1, 0, 0, 0.1),
          [
            [0, 0, 0],
            [-0.6, -1, s * 3.4],
            [-1.4, -2.8, s * 5.6],
          ],
          [1.5, 1.6, 0.2],
          hide,
          { n: 6, rad: 9, ink: 0.7 },
        );
      }
      const off = joint(g, 0.5, 23, -8, [0, 0, 0.42], 0, 0, 0, 0, { cheer: [0, 0, 1.6] });
      limb(off, 3, 2.4, 8, wool, 0, 0, 0, { rot: [0.35, 0, 0.35] });
      ball(off, 2.7, hide, 2.8, -8.4, -3);
      // The standard rides on his right hip; the cloth streams behind him and is lifted in the cheer.
      const pole = joint(g, 2, 20, 9, [0.05, 0, 0.07], PI, 0, 0, 0, { cheer: [0, 0, -0.2] });
      limb(pole, 3, 2.4, 7, wool, -1.4, 3, -1, { rot: [-0.3, 0, 0.9] });
      ball(pole, 2.8, hide, 4, 0, 1);
      limb(pole, 1.25, 1.1, 60, wood, 4, 45, 1);
      for (const y of [0, 14, 45]) ringG(pole, 1.5, 0.5, gold, 4, y, 1, { rot: [PI / 2, 0, 0], ink: 0.4 });
      limb(pole, 1, 1, 27, wood, 6, 43, 1, { rot: [0, 0, -PI / 2] });
      ball(pole, 1.6, gold, 6.6, 43, 1);
      ball(pole, 1.6, gold, -21.6, 43, 1);
      lathe(
        pole,
        [
          [0, 0],
          [2.4, 1.4],
          [1.2, 3],
          [2.8, 5],
          [2.4, 8],
          [0, 12],
        ],
        gold,
        4,
        44.4,
        1,
        { hard: 1, seg: 6, ink: 0.9 },
      );
      const cl = joint(pole, -8, 43, 1, [0.13, 0, 0.05], 0.8, 0, 0.9, 0.035),
        cloth = M(0xff6a14, 0.85, 0, 0.12),
        pale = M(0xfff3d6, 0.8, 0, 0.25);
      const at = (u, v) => [
        13 - 25 * u,
        -28 * v - (v > 0.7 ? (v - 0.7) * 26 * Math.abs(cos(u * PI * 1.5)) : 0),
        1.5 * sin(v * 5 + u * 2) * (0.3 + v),
      ];
      sheet(
        cl,
        12,
        14,
        (u, v) => {
          const q = at(u, v),
            e = Math.min(u, 1 - u) < 0.07 || v < 0.05;
          q.push(e ? 0.6 : 1.05 - 0.2 * v, e ? 0.16 : 1 - 0.25 * v, e ? 0.3 : 0.9);
          return q;
        },
        cloth,
        { off: [0, 0, -0.7], ink: 1 },
      );
      // Emblem on both faces: a lantern with its flame put out, over a crescent.
      for (const f of [0.55, -1.35]) {
        const [x, , z] = at(0.5, 0.4),
          y = -12;
        rbox(cl, 7, 9, 0.6, 0.25, pale, x, y, z + f + 0.4 * Math.sign(f), { ink: 0 });
        rbox(cl, 4.4, 6, 0.8, 0.25, M(0x5a1408, 0.8), x, y, z + f + 0.5 * Math.sign(f), { ink: 0 });
        rbox(cl, 9, 1.6, 0.7, 0.25, pale, x, y + 5.2, z + f + 0.5 * Math.sign(f), { ink: 0 });
        rbox(cl, 9, 1.6, 0.7, 0.25, pale, x, y - 5.2, z + f + 0.5 * Math.sign(f), { ink: 0 });
        ringG(cl, 1.9, 0.6, pale, x, y + 7.6, z + f + 0.4 * Math.sign(f), { ink: 0 });
      }
      for (const x of [7.6, 7.6 - 27.6]) {
        const ts = joint(pole, x - 0.4, 42, 1, [0.2, 0, 0.2], 1.4, 0, 1, 0.06);
        limb(ts, 0.35, 0.35, 5, gold, 0, 0, 0, { ink: 0.4 });
        lathe(
          ts,
          [
            [0, 0],
            [1.5, -1],
            [1.1, -5],
            [0, -5],
          ],
          red,
          0,
          -5,
          0,
          { hard: 1, seg: 10, ink: 0.5 },
        );
      }
      crown(h, -0.6, 8.6, 4.6);
    },

    // Sapper: a hunched hexer in a deep teal hood; the lantern on his crook burns violet.
    sapper(g) {
      const cloth = M(0x16858c, 0.85),
        deep = M(0x0a4650, 0.9),
        wrap = M(0xcbb48a, 0.85),
        skin = M(0x9fb7a4, 0.7),
        wood = M(0x6a4428, 0.85),
        iron = steel(0x4c5468),
        hex = M(0xc45cff, 0.2, 0, 2.6),
        brass = steel(0xe8a83a),
        dark = M(0x081c24, 0.9);
      for (const s of [-1, 1]) {
        const leg = joint(g, 0, 8.6, s * 3.6, [0, 0, 0.8], s > 0 ? 0 : PI, 2.2);
        limb(leg, 2.6, 2, 5, wrap);
        rbox(leg, 6.6, 3.2, 4.4, 1.3, M(0x4a2a1c, 0.8), 1.3, -6.9, 0);
        for (const y of [-2.4, -4.4]) ringG(leg, 2.3, 0.45, deep, 0, y, 0, { rot: [PI / 2, 0, 0], ink: 0 });
      }
      const b = joint(g, 0, 8.6, 0, [0, -0.13, 0.03], 0);
      lathe(
        b,
        [
          [0, -1.4],
          [7, -1],
          [7.6, 1],
          [6.8, 6],
          [5, 12],
          [0, 14],
        ],
        deep,
        0,
        0,
        0,
        { rot: [0, 0, -0.18] },
      );
      const ck = joint(g, -1, 21, 0, [0, 0.05, 0.1], 0.7, 0, 0, 0.035);
      sheet(
        ck,
        16,
        7,
        (u, v) => {
          const a = 0.75 + u * (2 * PI - 1.5),
            rag = v > 0.9 ? 2.6 * Math.abs(sin(u * 23)) : 0,
            r = 4 + 6.6 * Math.pow(v, 0.8);
          return [-1.5 * v + cos(a) * r * 0.95, 2 - 15 * v - rag, sin(a) * r, 0.7 + 0.5 * v];
        },
        cloth,
        { off: [0, -0.1, 0], ink: 1 },
      );
      for (const [x, y, z, m] of [
        [4.6, 3.2, 7, 0xc45cff],
        [6.2, 2.6, 3.4, 0x6affd0],
      ]) {
        ball(b, 2, M(m, 0.12, 0, 1.1), x, y, z, { ink: 0.7 });
        rbox(b, 1.2, 1.8, 1.2, 0.3, brass, x, y + 2.2, z, { ink: 0.3 });
      }
      rbox(b, 1.6, 2.4, 16, 0.6, M(0x4a2a1c, 0.8), 2.4, 6, 0, { rot: [0.75, 0, -0.1], ink: 0.5 });
      rbox(b, 4, 6, 6, 1.2, M(0x7a4a28, 0.85), -1, 2, -8, { ink: 0.8 });
      const h = joint(g, 3.4, 21.6, 0, [0.05, 0.07, 0.07], 0.8, 0, 0, 0, {
        look: 0.9,
        cheer: [0, 0, 0.2],
        strike: [0, 0, -0.35],
        size: 1.18,
      });
      ball(h, 6.9, cloth, 0, 3.4, 0, { s: [1.02, 1, 1.04] });
      add(h, new T.TorusGeometry(5, 1.5, 12, 34), wrap, 3.8, 2.6, 0, { rot: [0, PI / 2, 0], s: [1, 1.05, 1] });
      ball(h, 4.9, dark, 3.2, 2.6, 0, { s: [0.75, 1, 1], ink: 0 });
      tube(
        joint(h, -2, 7.6, 0, [0.12, 0, 0.13], 1.4, 0, 0, 0.09),
        [
          [0, 0, 0],
          [-3.4, 4, 0],
          [-8, 4, 0],
          [-11, -0.6, 0],
        ],
        [5.2, 3.4, 1.9, 0.2],
        cloth,
        { n: 11, rad: 18 },
      );
      for (const s of [-1, 1]) ball(h, 1.35, hex, 6.6, 3.6, s * 2.1, { s: [0.5, 0.75, 1.25], ink: 0 });
      tube(
        h,
        [
          [4.4, 0, 0],
          [7.6, -0.6, 0],
          [9.6, -2.8, 0],
        ],
        [1.9, 1.5, 0.3],
        skin,
        { n: 6, rad: 10, ink: 0.7 },
      );
      // Left arm: the crook with the lantern, always swinging. Right arm: the throw.
      const l = joint(g, 0.6, 19, -6.4, [0, 0, 0.22], 0, 0, 0, 0, { cheer: [0, 0, 0.7], strike: [0, 0, -0.2] });
      lathe(
        l,
        [
          [0, -8.4],
          [3.4, -8],
          [2.1, 0],
          [0, 1.4],
        ],
        cloth,
        0,
        0,
        0,
        { rot: [0.35, 0, 0.9] },
      );
      ball(l, 2.1, skin, 6.6, -5.4, -2.8);
      limb(l, 1.05, 1.15, 34, wood, 7, 13, -3, { rot: [0, 0, -0.1] });
      tube(
        l,
        [
          [6.8, 11, -3],
          [6.9, 20, -3],
          [10, 24, -3],
          [14.4, 22.6, -3],
          [14.6, 20, -3],
        ],
        [1.05, 1.1, 1.1, 0.9, 0.5],
        wood,
        { n: 12, rad: 10 },
      );
      const lan = joint(l, 14.6, 20.4, -3, [0.3, 0, 0.42], 0.9, 0, 0.8, 0.03);
      limb(lan, 0.4, 0.4, 3.2, iron, 0, 0, 0, { ink: 0.4 });
      lathe(
        lan,
        [
          [0, 0],
          [1.2, -0.2],
          [4.6, -3],
          [4.4, -3.6],
          [0, -3.6],
        ],
        iron,
        0,
        -2.4,
        0,
        { hard: 1, seg: 6 },
      );
      ball(lan, 3.1, hex, 0, -9.4, 0, { s: [0.9, 1.15, 0.9], ink: 0 });
      for (let i = 0; i < 6; i++) {
        const a = (i * PI) / 3;
        limb(lan, 0.45, 0.45, 6.6, iron, cos(a) * 3.8, -6, sin(a) * 3.8, { ink: 0.5, seg: 8 });
      }
      lathe(
        lan,
        [
          [0, 0],
          [4.6, 0],
          [4.8, -1],
          [2.6, -2.4],
          [0, -3],
        ],
        iron,
        0,
        -12.6,
        0,
        { hard: 1, seg: 6 },
      );
      const r = joint(g, 0.6, 19, 6.6, [0, 0, 0.5], PI, 0, 0, 0, { cheer: [0.3, 0, -1.9], strike: [0, 0, 2.1] });
      lathe(
        r,
        [
          [0, -8.4],
          [3.4, -8],
          [2.1, 0],
          [0, 1.4],
        ],
        cloth,
        0,
        0,
        0,
        { rot: [-0.3, 0, 0.5] },
      );
      ball(r, 2.3, skin, 4, -7.6, 2.4);
      const orb = joint(r, 5, -9.4, 2.8, [0, 1, 0], 0, 0, 1.2);
      add(orb, new T.IcosahedronGeometry(2.7, 1), hex, 0, 0, 0, { ink: 0.7 });
      ringG(orb, 3.3, 0.45, brass, 0, 0, 0, { rot: [0.6, 0, 0], ink: 0.3 });
      crown(h, -0.6, 8.6, 5);
    },

    // Hollow Shade: an empty cloak that remembers being somebody.
    wraith(g) {
      const pale = M(0xa9bdf6, 0.85, 0, 0.16),
        deep = M(0x39408f, 0.9, 0, 0.05),
        dark = M(0x0d0f2e, 0.9),
        eye = M(0xd8f4ff, 0.2, 0, 2.8),
        bone = M(0xeef4ff, 0.5, 0, 0.45),
        iron = steel(0x7f8ab0);
      const b = joint(g, 0, 26, 0, [0.05, 0.1, 0.05], 0, 1, 0.7);
      lathe(
        b,
        [
          [0, -8],
          [6, -7],
          [5.6, -1],
          [6.4, 4],
          [4.4, 8],
          [0, 9],
        ],
        deep,
        0,
        0,
        0,
        {},
      );
      const torn = (n, r0, r1, y0, len, m, off, rate, soft) => {
        for (let i = 0; i < n; i++) {
          const a = (i * 2 * PI) / n + off,
            w = (PI / n) * 1.45,
            j = joint(g, cos(a) * r0 * 0.6, y0, sin(a) * r0 * 0.6, [sin(a) * 0.16, 0, 0.16], i * 1.7, 0, rate, soft, {
              roar: [sin(a) * -0.3, 0, cos(a) * 0.3 - 0.2],
            }),
            L = len * (0.72 + 0.5 * W.hash2(i, n));
          sheet(
            j,
            4,
            8,
            (u, v) => {
              const q = a + (u - 0.5) * w * (1 - 0.72 * v * v),
                r = r0 + (r1 - r0) * v;
              return [
                cos(q) * r - cos(a) * r0 * 0.6 - 5 * v * v,
                -L * v,
                sin(q) * r - sin(a) * r0 * 0.6,
                1.15 - 0.75 * v,
                1.1 - 0.75 * v,
                1.1 - 0.4 * v,
              ];
            },
            m,
            { off: [cos(a) * -0.6, 0, sin(a) * -0.6], ink: 0.9 },
          );
        }
      };
      torn(6, 6, 10.4, 28, 25, pale, 0.3, 0.75, 0.035);
      torn(5, 4.6, 6.6, 25, 25, deep, 0.9, 0.6, 0.03);
      lathe(
        b,
        [
          [7.8, -0.4],
          [8.2, 0.6],
          [6.4, 5],
          [3.4, 8.2],
          [0, 9],
        ],
        pale,
        0,
        1.6,
        0,
        {},
      );
      ringG(b, 7.8, 0.75, iron, 0, 1.8, 0, { rot: [PI / 2, 0, 0], ink: 0.5 });
      ball(b, 1.7, eye, 7.4, 2.6, 0, { s: [0.6, 1, 1], ink: 0.6 });
      const h = joint(g, 1.4, 36, 0, [0.07, 0.08, 0.07], 0.9, 0, 0.6, 0, { look: 1, roar: [0, 0, 0.4], size: 1.12 });
      ball(h, 6.8, pale, -0.4, 3.4, 0, { s: [1, 1.04, 1.02] });
      add(h, new T.TorusGeometry(4.8, 1.3, 12, 34), pale, 3.6, 2.6, 0, { rot: [0, PI / 2, 0], s: [0.95, 1.2, 1] });
      ball(h, 4.8, dark, 2.8, 2.6, 0, { s: [0.75, 1.15, 0.95], ink: 0 });
      tube(
        joint(h, -2, 8, 0, [0.12, 0, 0.12], 1.4, 0, 0.8, 0.08),
        [
          [0, 0, 0],
          [-3.6, 4.4, 0],
          [-9, 5.4, 0],
          [-14, 2, 0],
        ],
        [4.8, 3, 1.6, 0.1],
        pale,
        { n: 11, rad: 16 },
      );
      for (const s of [-1, 1]) {
        ball(h, 1.35, eye, 6.2, 3.8, s * 2, { s: [0.5, 1.5, 0.9], ink: 0 });
      }
      ball(h, 1.1, eye, 6.2, -0.4, 0, { s: [0.4, 1.4, 0.8], ink: 0 });
      for (const s of [-1, 1]) {
        const a = joint(g, 1, 32, s * 6.4, [0.1, 0, 0.16], s, 0, 0.7, 0, {
          roar: [s * -0.7, 0, 0.9],
          cheer: [0, 0, 0.8],
        });
        lathe(
          a,
          [
            [0, -11],
            [4.6, -10.6],
            [2.6, -3],
            [1.8, 1],
            [0, 2],
          ],
          pale,
          0,
          0,
          0,
          { rot: [s * -0.2, 0, 1.05] },
        );
        const cu = joint(a, 7.6, -5.4, s * 2.2, [0.15, 0, 0.2], 1, 0, 0.8, 0.05);
        sheet(
          cu,
          3,
          5,
          (u, v) => [
            (u - 0.5) * 7 * (1 - 0.8 * v),
            -13 * v,
            0.6 * sin(v * 6),
            1.1 - 0.7 * v,
            1.1 - 0.7 * v,
            1.1 - 0.4 * v,
          ],
          pale,
          { off: [0, 0, -0.5], ink: 0.7 },
        );
        for (let i = -1; i <= 1; i++)
          tube(
            a,
            [
              [8.8, -5.2, s * 2.2 + i * 1.1],
              [12, -5, s * 2.2 + i * 2],
              [14.6, -8, s * 2.2 + i * 2.3],
            ],
            [0.8, 0.65, 0.12],
            bone,
            { n: 6, rad: 7, ink: 0.5 },
          );
      }
      crown(h, -0.6, 9.4, 4.8);
    },
  };

  const { puff, light, HEX, SHRED, GOLD } = K;
  const SPEC = {
    flyer: {
      tint: 0xff5fc0,
      h: 27,
      turn: 0.1,
      body: [0, 0, 9, 0],
      gait: [0, 0, 0],
      ink: 0.9,
      foot: 13,
      lane: 0.42,
      dust: 0,
      die: 900,
      fly: true,
      alt: 46,
      scrap: [0x4a3aa8, 0xff4fa6],
    },
    digger: {
      tint: 0xff9a3a,
      stride: [0.7, 0.55, 0.3, 0.32],
      longer: 3,
      h: 34,
      turn: 0.2,
      body: [1.6, 0.1, 8, 0.02],
      gait: [0.45, 0.8, 0.04],
      ink: 0.95,
      foot: 13,
      lane: 0.2,
      dust: 2,
      die: 660,
      digs: true,
      girth: [0.42, 12, -1],
      scrap: [0x6a3a1e, 0xf2b23a, 0xfff0cc],
    },
    splitter: {
      tint: 0xa45cff,
      h: 40,
      turn: 0.13,
      body: [0, 0.05, 8, 0],
      gait: [0, 0, 0],
      goo: 7,
      ink: 1,
      foot: 19,
      lane: 0.13,
      dust: 1,
      die: 560,
      burst: true,
      girth: [0.42, 16, 0],
    },
    slimelet: {
      tint: 0xa45cff,
      h: 17,
      turn: 0.2,
      body: [0, 0.05, 5, 0],
      gait: [0, 0, 0],
      goo: 5,
      ink: 0.75,
      foot: 9,
      lane: 0.3,
      dust: 0,
      die: 460,
      burst: true,
    },
    herald: {
      tint: 0xff7a22,
      stride: [0.62, 0.56, 0.32, 0.26],
      longer: 2.4,
      h: 74,
      turn: 0.175,
      body: [1.7, 0.05, 11, 0],
      gait: [0.45, 1.1, 0.03],
      ink: 0.95,
      foot: 13,
      lane: 0.1,
      dust: 2,
      die: 820,
      reach: true,
      girth: [0.2, 9.4, 0],
      scrap: [0xff6a14, 0xf4e6cc, 0x8a5026],
    },
    sapper: {
      tint: 0x2fd0d8,
      stride: [0.72, 0.52, 0.34, 0.38],
      longer: 3.4,
      h: 41,
      turn: 0.2,
      body: [1.5, 0.09, 9, 0.02],
      gait: [0.45, 0.6, 0.06],
      ink: 0.9,
      foot: 12,
      lane: 0.2,
      dust: 1,
      die: 680,
      core: [15, 29, -10, 12, 0xb04cff],
      girth: [0.33, 8.6, 0],
      scrap: [0x16858c, 0xe8a83a, 0x6a4428],
      // The lantern lights the ground violet and sheds sparks; before a throw they gather in his raised hand.
      fx(e, s, c) {
        const lx = c.x + c.fx * 14 * c.sc + c.fz * 10 * c.sc,
          lz = c.z + c.fz * 14 * c.sc - c.fx * 10 * c.sc,
          ly = c.y + c.h * 0.7;
        light(lx, ly, lz, 0xb45cff, 0.012 + 0.03 * c.wind, 70);
        for (let q = 0; q < 3; q++) {
          const a = (c.time * 0.9 + q * 0.33 + s.seed) % 1;
          puff(lx + sin(a * 9 + q) * 3, ly - 6 + 16 * a, lz + cos(a * 7 + q) * 3, 1.5, 1, 1, HEX, a, 0, 1);
        }
        if (c.wind > 0.05) {
          const hx = c.x + c.fx * -4 - c.fz * 8 * c.sc,
            hz = c.z + c.fz * -4 + c.fx * 8 * c.sc,
            hy = c.y + c.h * 0.95;
          for (let q = 0; q < 10; q++) {
            const a = (c.time * 1.6 + q * 0.1) % 1,
              an = q * 2.4 + c.time * 4,
              w = 15 * (1 - a);
            puff(
              hx + cos(an) * w,
              hy + sin(an * 1.3) * w,
              hz + sin(an) * w,
              1.2 + 1.6 * a,
              1,
              1,
              HEX,
              0.15 + 0.4 * (1 - a),
              0,
              1.5 * c.wind,
            );
          }
          puff(hx, hy, hz, 7 * c.wind, 1, 1, HEX, 0.3, 0, 1.2 * c.wind);
        }
      },
    },
    wraith: {
      tint: 0xa9c4ff,
      h: 49,
      turn: 0.12,
      body: [0, 0, 20, 0],
      gait: [0, 0, 0],
      ink: 0.8,
      foot: 12,
      lane: 0.22,
      dust: 0,
      die: 900,
      ghost: true,
      glide: true,
      core: [4, 30, 0, 14, 0x3a58ff],
      fx(e, s, c) {
        for (let q = 0; q < 4; q++) {
          const a = (c.time * 0.5 + q * 0.25 + s.seed) % 1,
            sd = W.hash2(q, 5) - 0.5;
          puff(
            c.x - c.fx * (8 + 18 * a) - c.fz * sd * 16,
            c.y + 4 + 10 * a,
            c.z - c.fz * (8 + 18 * a) + c.fx * sd * 16,
            4 + 5 * a,
            1,
            1,
            SHRED,
            a,
            sd,
            0.5 - 0.3 * s.veil,
          );
        }
        if (s.veil < 0.5)
          for (let q = 0; q < 2; q++) {
            const a = (c.time * 0.6 + q * 0.5 + s.seed) % 1;
            puff(
              c.x + cos(q * 3 + c.time) * 9,
              c.y + c.h * a,
              c.z + sin(q * 3 + c.time) * 9,
              1.3,
              1,
              1,
              GOLD,
              a,
              0,
              0.7,
            );
          }
      },
    },
  };
  return { SPEC, BUILD };
});
