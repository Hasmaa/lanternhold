// World 3D: the bodies of the two surprises (src/rules/surprises.js): the Thief and the Hauler. Built like those of
// foe_figures.js. `loads` in the SPEC: joints marked `champ` hold what it has taken and grow when it takes it, and the
// `roar` pose is how it stands with its load.
'use strict';

(globalThis.FOE_FIGURES || (globalThis.FOE_FIGURES = [])).push((K) => {
  const { M, ball, rbox, lathe, limb, tube, ringG, spike, joint, eyes, PI, rough } = K; // rough: the model for the whole map
  const BUILD = {
    // Thief: a thin goblin on tiptoe, striped jersey, black hood and mask, long nose; later a sack bigger than itself.
    thief(g) {
      const skin = M(0x8fce3a),
        cloth = M(0xf6efe0, 0.85),
        black = M(0x232036, 0.8),
        red = M(0xe0343c, 0.75),
        tan = M(0xc99a5a, 0.95),
        rope = M(0x7a4a24, 0.9),
        gold = M(0xffc52e, 0.24, 0.55, 0.5);
      for (const s of [-1, 1]) {
        const leg = joint(g, 0, 12.5, s * 2.9, [0, 0, 0.8], s > 0 ? 0 : PI, 2.6);
        limb(leg, 2.1, 1.5, 9, black);
        rbox(leg, 6.4, 2.4, 3.4, 1.1, black, 1.5, -11, 0);
        tube(
          leg,
          [
            [4, -11, 0],
            [6.4, -10.4, 0],
            [6.8, -8.4, 0],
          ],
          [1.3, 0.9, 0.3],
          black,
          { n: 6, rad: 8 },
        );
      }
      const b = joint(g, 0, 12, 0, [0.04, 0.12, 0.05]);
      lathe(
        b,
        [
          [0, -2],
          [4.6, -1.6],
          [5.2, 2],
          [4.7, 6.4],
          [3.4, 10],
          [0, 11],
        ],
        cloth,
        0,
        0,
        0,
        { s: [0.9, 1, 1] },
      );
      for (const [y, r] of [
        [0.6, 5.0],
        [3.6, 5.05],
        [6.6, 4.55],
      ])
        ringG(b, r, 0.85, black, 0, y, 0, { rot: [PI / 2, 0, 0], s: [0.92, 1.02, 1], ink: 0 });
      ringG(b, 4.8, 0.9, rope, 0, -1.6, 0, { rot: [PI / 2, 0, 0], s: [0.92, 1.02, 1], ink: 0.6 });
      const h = joint(g, 1.6, 24.6, 0, [0.05, 0.1, 0.07], 0.8, 0, 0, 0, { look: 1.3, cheer: [0, 0, 0.3], size: 1.2 });
      ball(h, 5.4, skin, 0.6, 2.6, 0, { s: [1, 0.95, 1] });
      ball(h, 6, black, -0.7, 3.8, 0, { s: [0.96, 0.94, 1.02] }); // the hood
      tube(
        joint(h, -4.4, 6.6, 0, [0.1, 0, 0.16], 1.2, 0, 0, 0.08),
        [
          [0, 0, 0],
          [-4, 1.4, 0],
          [-7.4, -1.4, 0],
        ],
        [3, 1.8, 0.2],
        black,
      );
      rbox(h, 2.4, 3.6, 10.2, 1.1, black, 4.4, 3.4, 0, { ink: 0.5 }); // the mask
      eyes(h, 5.6, 3.5, 2.3, 1.7, 0xfff6c8, 0x1a0a08, null, { glow: 1.3 });
      tube(
        h,
        [
          [5, 1.4, 0],
          [8.6, 1.2, 0],
          [11.4, -0.4, 0],
        ],
        [1.7, 1.5, 0.7],
        skin,
      );
      rbox(h, 0.9, 0.7, 4.4, 0.3, M(0x3a1420), 5.2, -1.4, 0.5, { rot: [0.16, 0, 0], ink: 0 });
      for (const s of [-1, 1])
        tube(
          joint(h, -0.4, 3, s * 5, [0.14, 0, 0.1], s, 0, 0, 0.07),
          [
            [0, 0, 0],
            [-1.6, 1.6, s * 4],
            [-3.4, 3.8, s * 7.6],
          ],
          [2.1, 1.7, 0.1],
          skin,
          { s: [0.55, 1, 1] },
        );
      const sc = joint(g, -1, 22.4, 0, [0, 0.1, 0.14], 1, 0, 0, 0.1);
      ringG(sc, 3.9, 1.4, red, 0.8, 0, 0, { rot: [PI / 2, 0, 0], ink: 0.8 });
      for (const s of [-1, 1])
        tube(
          sc,
          [
            [-2.6, 0, s],
            [-7, -1.4, s * 2],
            [-11, -4.6, s * 2.8],
          ],
          [1.3, 1.6, 0.2],
          red,
          { s: [1, 0.7, 1], ink: 0.7 },
        );
      // Creeping, both hands are held up in front of the chest; with the sack one goes over the shoulder.
      for (const s of [-1, 1]) {
        const a = joint(g, 0.6, 21.4, s * 4.6, [0, s * 0.1, 0.3], s > 0 ? PI : 0, 0, 0, 0, {
          roar: s < 0 ? [-0.5, 0, 1.7] : [0, 0, 0.2],
          cheer: [0, 0, 0.8],
        });
        limb(a, 1.6, 1.3, 5.4, black, 0, 0, 0, { rot: [s * -0.2, 0, 0.5] });
        limb(a, 1.3, 1.1, 4.8, cloth, 2.7, -5, s * 1, { rot: [0, 0, 2.1] });
        ball(a, 1.7, skin, 7, -2.6, s * 1);
      }
      const sack = joint(g, -7.4, 24, -1.2, [0.06, 0.04, 0.07], 0.6, 0, 0, 0.03, { champ: true });
      lathe(
        sack,
        [
          [0, -12.4],
          [6.6, -11.6],
          [10, -6],
          [9.2, 0.6],
          [4.6, 6],
          [2.6, 7.6],
          [4.4, 10],
          [0, 10.2],
        ],
        tan,
        0,
        0,
        0,
        {},
      );
      ringG(sack, 3, 0.9, rope, 0, 7.4, 0, { rot: [PI / 2, 0, 0], ink: 0.6 });
      rbox(sack, 1, 6, 5.4, 0.5, M(0x9a6a34, 0.95), 7.2, -5.4, -4.6, { rot: [0, 0.6, 0.12], ink: 0.4 });
      for (const [x, y, z] of [
        [0, 10.6, 1.4],
        [1.8, 10.2, -1.2],
        [-1.8, 10.4, -0.8],
        [0.2, 11.8, -0.2],
      ])
        ball(sack, 1.7, gold, x, y, z, { s: [1, 0.45, 1], ink: 0.5 });
      ringG(sack, 3.4, 0.75, gold, -9.6, -4, 0, { rot: [0, PI / 2, 0.1], ink: 0.4 }); // a coin is painted on it
      ball(sack, 1.7, gold, -9.8, -4, 0, { s: [0.35, 1, 1], ink: 0 });
    },

    // Hauler: a troll as wide as it is tall, with a padded yoke on its shoulders. It holds what it carries with both hands.
    hauler(g) {
      const skin = M(0x3fa6c4),
        belly = M(0xb4e4e4),
        dark = M(0x1d5f7c),
        wood = M(0x9a5f2c, 0.85),
        hide = M(0x6a3d1e, 0.9),
        pad = M(0xe8b24a, 0.9),
        cloth = M(0xd8502a, 0.8),
        ivory = M(0xfff2d4, 0.5);
      for (const s of [-1, 1]) {
        const leg = joint(g, 0, 13.5, s * 6.6, [0, 0, 0.55], s > 0 ? 0 : PI, 2.2);
        limb(leg, 5.4, 4.6, 8.4, cloth);
        ball(leg, 4.7, skin, 0.4, -7.4, 0, { s: [1, 0.9, 1] });
        rbox(leg, 11.4, 4.6, 8.4, 2, skin, 2, -11, 0);
        for (const z of rough ? [] : [-2.6, 0, 2.6])
          ball(leg, 1.3, ivory, 7.6, -11.4, z, { s: [0.8, 0.8, 1], ink: 0.4 });
      }
      const b = joint(g, 0, 14, 0, [0.05, 0.08, 0.03]);
      ball(b, 14, skin, -0.6, 11, 0, { s: [0.92, 1, 1.12] });
      ball(b, 11.6, belly, 3.2, 8.6, 0, { s: [0.86, 0.94, 1.02], ink: 0 });
      ringG(b, 12, 1.7, hide, 0, 1.2, 0, { rot: [PI / 2, 0, 0], s: [0.94, 1.12, 1], ink: rough ? 0 : 0.8 });
      rbox(b, 2.4, 4.6, 5, 0.8, M(0xffc52e, 0.3, 0.5), 11.6, 1.2, 0, { ink: rough ? 0 : 0.7 });
      const flap = joint(g, 9.6, 14.6, 0, [0, 0, 0.2], 1, 0, 0, 0.05);
      rbox(flap, 1.4, 8.4, 8, 0.6, cloth, 0.6, -4.4, 0, { ink: rough ? 0 : 0.8 });
      // The yoke: two pads, a beam behind the neck, straps down the chest.
      for (const s of [-1, 1]) {
        rbox(b, 11.4, 4.6, 7.6, 2, pad, -0.8, 23.6, s * 8.6, { rot: [s * 0.22, 0, 0] });
        tube(
          b,
          [
            [3.4, 23.4, s * 7.6],
            [11, 17.6, s * 7],
            [11.4, 8, s * 5.8],
            [10.4, 2, s * 5],
          ],
          [1.5, 1.6, 1.6, 1.4],
          hide,
          { s: [0.8, 1, 1], ink: rough ? 0 : 0.7 },
        );
      }
      rbox(b, 5, 4, 30, 1.4, wood, -6.4, 24, 0);
      for (const s of rough ? [] : [-1, 1]) ringG(b, 2.8, 0.8, hide, -6.4, 24, s * 11.6, { rot: [0, 0, 0], ink: 0.5 });
      const h = joint(g, 9.4, 32, 0, [0.05, 0.06, 0.05], 0.7, 0, 0, 0, {
        look: 0.7,
        cheer: [0, 0, 0.25],
        roar: [0, 0, -0.22],
        size: 1.12,
      });
      ball(h, 7.4, skin, 1.6, 0.6, 0, { s: [1, 0.92, 1.12] });
      rbox(h, 8, 5, 12, 2.2, skin, 4.4, -3.2, 0);
      rbox(h, 1.2, 1.2, 9, 0.4, M(0x0c2a3a), 8.5, -1.6, 0, { ink: 0 });
      for (const s of [-1, 1]) {
        spike(h, 1.5, 4.6, ivory, 8.2, 0, s * 3.4, { rot: [s * 0.12, 0, -0.05], ink: 0.6 });
        tube(
          h,
          [
            [0, 2, s * 6.8],
            [-1.4, 3.6, s * 10],
            [-3, 3.2, s * 12.6],
          ],
          [2.4, 2, 0.4],
          skin,
          { s: [0.7, 1, 1] },
        );
        if (!rough) ball(h, 1.9, dark, -2 + s, 7.2, s * 1.8, { ink: 0.4 }); // tufts of hair
      }
      spike(h, 2.6, 6.4, dark, -1, 9.2, 0, { rot: [0, 0, 0.5] });
      eyes(h, 7.2, 2.6, 3, 1.9, 0xfff3b0, 0x0c1a20, 0x1d5f7c, { glow: 1.2 });
      ball(h, 2.6, M(0x74cfe0), 9.4, 0.8, 0, { s: [0.9, 0.85, 1.2], ink: 0.7 });
      for (const s of [-1, 1]) {
        const a = joint(g, -0.6, 34.4, s * 14.4, [0, 0, 0.42], s > 0 ? PI : 0, 0, 0, 0.012, {
          roar: [s * -0.1, 0, 2.95],
          cheer: [0, 0, 1.4],
        });
        ball(a, 5.8, skin, 0, 0, 0);
        limb(a, 4.8, 5.8, 17, skin, 0, 0, 0, { rot: [s * -0.12, 0, 0] });
        ringG(a, 5.7, 1.2, hide, 0, -12.4, s * 1.5, { rot: [PI / 2, 0, 0], ink: rough ? 0 : 0.6 });
        rbox(a, 9.4, 7.4, 9.6, 3, skin, 0.8, -19.6, s * 2.2);
        for (const z of rough ? [] : [-2.8, 0, 2.8]) rbox(a, 5, 3, 2.6, 1.1, skin, 5, -21.4, s * 2.2 + z, { ink: 0.5 });
      }
    },
  };
  const SPEC = {
    thief: {
      tint: 0xffd24a,
      stride: [0.8, 0.46, 0.42, 0.34],
      longer: 3.4,
      h: 38,
      turn: 0.17,
      body: [2.2, 0.06, 9, 0.05],
      gait: [0.35, 0.4, 0.05],
      ink: 0.9,
      foot: 11,
      lane: 0.16,
      dust: 1,
      die: 700,
      loads: true,
      girth: [0.42, 6, 0],
      scrap: [0xc99a5a, 0xffc52e, 0xe0343c],
    },
    hauler: {
      tint: 0x3fc4e8,
      stride: [0.6, 0.62, 0.26, 0.42],
      longer: 3.4,
      h: 54,
      turn: 0.17,
      body: [2.4, 0.1, 13, 0],
      gait: [0.6, 2.6, 0.08],
      ink: 1.1,
      foot: 21,
      lane: 0.05,
      dust: 5,
      die: 1000,
      heavy: true,
      digs: true,
      loads: true,
      girth: [0.36, 15, 0],
      scrap: [0x9a5f2c, 0xe8b24a, 0xd8502a],
    },
  };
  return { SPEC, BUILD };
});
