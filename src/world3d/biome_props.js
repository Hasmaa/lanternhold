// World 3D: the things that stand on only one of the islands (see biomes.js): their trees, rocks, bridges, set
// pieces and birds. nature.js calls W3.biomeShapes once with its builder and places what comes back, so everything here
// is drawn with its materials, in the same calls as Hearthrock's own things.
// Sizes: a tile is 34 units. The camera sees the +x and +z sides. aSurf is [roughness, metal, glow, snow].
'use strict';

W3.biomeShapes = ({
  W,
  T,
  Build,
  col,
  mix,
  mix3,
  mul3,
  rand,
  h3,
  ball,
  box,
  cyl,
  lit,
  billet,
  crown,
  bark,
  lump,
  leafAt,
  leafSurf,
  stone,
  lantern,
  conifer,
  BARE_ROUGH,
  WOOD,
  PLAIN,
  NOSNOW,
}) => {
  const GEO = {},
    STEM = [BARE_ROUGH, 0, 0, 1],
    ON = 6.28318;
  const glow = (k) => [0.6, 0, k, 0],
    round = (n, fn) => {
      for (let i = 0; i < n; i++) fn((i / n) * ON, i);
    };

  // ---------- trees ----------
  {
    // a drowned tree, silver from the salt
    const b = new Build(),
      k = bark(0xb0a498, 20, 0.7);
    b.limb([0, -2, 0], [1.4, 12, 0.6], 2.1, 1.5, k, STEM, 7);
    b.limb([1.4, 12, 0.6], [-0.6, 25, -0.4], 1.5, 0.7, k, STEM, 6);
    b.limb([-0.6, 25, -0.4], [1.4, 32, 0.8], 0.7, 0.15, k, STEM, 5);
    for (const [y, a, l, r] of [
      [11, 0.5, 9, 0.9],
      [15, 2.6, 8, 0.8],
      [19, 4.6, 7, 0.6],
      [23, 1.4, 5.5, 0.5],
      [8, 3.8, 5, 0.7],
    ]) {
      const x = 1 - y * 0.03,
        e = [x + Math.cos(a) * l, y + l * 0.45, Math.sin(a) * l];
      b.limb([x, y, 0.2], e, r, r * 0.45, k, STEM, 5);
      for (const s of [-0.6, 0.7])
        b.limb(
          e,
          [e[0] + Math.cos(a + s) * l * 0.5, e[1] + l * 0.35 * (s > 0 ? 1 : 0.2), e[2] + Math.sin(a + s) * l * 0.5],
          r * 0.45,
          0.08,
          k,
          STEM,
          4,
        );
    }
    round(5, (a) => b.limb([Math.cos(a) * 5, -1, Math.sin(a) * 5], [0.2, 3.4, 0], 0.35, 1.0, k, STEM, 5));
    GEO.snag = b.done();
  }
  // Curtains of narrow leaves that hang from a round crown.
  function weeping({ seed, H, r, wood, fall, strands, slim = 0.34, lean = 1 }) {
    const b = new Build(),
      R = rand(seed),
      k = bark(wood, 14, 0.7),
      sh = crown(H * 0.2, H * 1.05, seed);
    b.limb([0, -1.5, 0], [lean, H * 0.4, 0.4], 2.2, 1.4, k, WOOD, 7);
    b.limb([lean, H * 0.4, 0.4], [0, H * 0.78, 0], 1.4, 0.8, k, WOOD, 6);
    round(4, (a) => b.limb([Math.cos(a) * 4.4, -1, Math.sin(a) * 4.4], [0.1, 3, 0], 0.35, 1.2, k, WOOD, 5));
    round(6, (a, i) =>
      b.limb(
        [0.4, H * (0.5 + 0.04 * i), 0],
        [Math.cos(a + 0.4) * r * 0.72, H * 0.86, Math.sin(a + 0.4) * r * 0.72],
        0.7,
        0.25,
        k,
        WOOD,
        5,
      ),
    );
    lump(b, R, [0, H * 0.84, 0], r * 0.72, 0.66, seed, sh, 260, { size: 1.05, slim: 0.5 });
    for (let i = 0; i < strands; i++) {
      const a = i * 2.39996,
        q = r * (0.45 + 0.6 * Math.sqrt((i + 0.5) / strands)),
        x = Math.cos(a) * q,
        z = Math.sin(a) * q,
        top = H * (1.0 - 0.32 * (q / r) ** 2),
        L = fall * (0.62 + 0.6 * R()) * (0.5 + (0.6 * q) / r),
        n = [Math.cos(a) * 0.8, 0.45, Math.sin(a) * 0.8],
        m = Math.ceil(L / 1.7);
      for (let j = 0; j < m; j++) {
        const t = j / m,
          w = 0.95 * (1 - 0.45 * t),
          y = top - L * t,
          o = 1 + 0.12 * Math.sin(t * 2.6),
          px = x * o + (R() - 0.5) * 0.5,
          pz = z * o + (R() - 0.5) * 0.5,
          s = R() < 0.5 ? 1 : -1,
          c = sh(px, y, pz, 0.4).map((v, e) => v * (0.86 + 0.3 * R()) * (e === 0 ? 1.03 : 1)),
          cr = [-Math.sin(a) * w * slim * 1.6, 0, Math.cos(a) * w * slim * 1.6];
        b.tri(
          [px - cr[0], y, pz - cr[2]],
          [px + cr[0], y + 0.2, pz + cr[2]],
          [px + s * cr[0] * 0.6, y - 2.5, pz + s * cr[2] * 0.6],
          c,
          leafSurf(R(), 0.6),
          n,
        );
      }
    }
    return b.done();
  }
  GEO.willow = weeping({ seed: 201, H: 27, r: 11, wood: 0x7a6650, fall: 18, strands: 210 });
  GEO.pale = weeping({ seed: 207, H: 33, r: 8.6, wood: 0x9a94a8, fall: 17, strands: 150, slim: 0.42, lean: 2 });
  {
    // burnt out, with fire still in its cracks
    const b = new Build(),
      R = rand(211),
      k = bark(0x2c262a, 18, 0.7),
      grow = (p, a, up, len, r, d) => {
        const e = [p[0] + Math.cos(a) * len * (1 - up), p[1] + len * up, p[2] + Math.sin(a) * len * (1 - up)];
        b.limb(p, e, r, r * 0.6, k, STEM, 5);
        if (d)
          for (let i = 0; i < 2; i++)
            grow(e, a + (i - 0.5) * 2 + (R() - 0.5), 0.45 + 0.3 * R(), len * 0.66, r * 0.58, d - 1);
      };
    b.limb([0, -1.5, 0], [0.6, 7, 0.2], 2.5, 1.8, k, STEM, 7);
    b.limb([0.6, 7, 0.2], [0, 15, -0.3], 1.8, 1.3, k, STEM, 7);
    round(3, (a) => grow([0.2, 13 + a, 0], a + 0.5, 0.66, 8, 1, 2));
    for (let i = 0; i < 9; i++) {
      const a = 0.785 + (R() - 0.5) * 2.4,
        y = 1 + i * 1.5,
        q = 2.25 - y * 0.055;
      b.tri(
        [Math.cos(a) * q, y, Math.sin(a) * q],
        [Math.cos(a + 0.16) * q * 1.02, y + 1.5 + R(), Math.sin(a + 0.16) * q * 1.02],
        [Math.cos(a + 0.12) * q * 1.03, y - 0.3, Math.sin(a + 0.12) * q * 1.03],
        col(0xff6a18),
        [BARE_ROUGH, 0, 1.6, 0],
      );
    }
    GEO.char = b.done();
  }
  // The elder: a thick twisted stem on arching roots under a low, wide, dark crown.
  function elder(leafy) {
    const b = new Build(),
      R = rand(221),
      k0 = bark(0x54402e, 14, 0.6),
      ms = col(0x5c8a34),
      k = (x, y, z, ny) => {
        const c = k0(x, y, z, ny),
          m = W.smooth(0.42, 0.7, W.noise(x * 0.4 + 3, y * 0.24 + z * 0.4) + 0.25 * ny) * 0.8;
        return mix3(c, mul3(ms, 0.6 + 0.5 * Math.max(0, ny)), m);
      };
    const knots = [
        [0, -1, 0],
        [1.6, 6, 0.8],
        [-0.8, 12, 1.4],
        [0.8, 18, -0.4],
      ],
      rr = [3.4, 2.5, 2.2, 1.6];
    for (let i = 0; i < 3; i++) b.limb(knots[i], knots[i + 1], rr[i], rr[i + 1] * 1.04, k, WOOD, 9);
    round(6, (a, i) => {
      const q = 7.5 + 2.5 * R(),
        m = [Math.cos(a) * q * 0.55, 3.2 + R() * 1.4, Math.sin(a) * q * 0.55];
      b.limb([Math.cos(a + 0.2) * q, -1.4, Math.sin(a + 0.2) * q], m, 0.45, 0.85, k, WOOD, 5);
      b.limb(m, [Math.cos(a) * 1.2, 5.4, Math.sin(a) * 1.2], 0.85, 1.3, k, WOOD, 6);
    });
    const L = [
        [0, 24, 0, 8.6, 0.62],
        [10, 20.5, 2, 6.6, 0.56],
        [-9.6, 21.6, 2.6, 6.8, 0.56],
        [2.4, 19.6, 10, 6.4, 0.56],
        [-2, 22, -9.4, 6.2, 0.56],
        [6, 27.6, -3.4, 5.6, 0.64],
        [-5, 28, -1, 5.6, 0.64],
        [-6.6, 18.4, 8, 4.4, 0.56],
        [8.4, 17.6, 8.6, 4.2, 0.56],
      ],
      sh = crown(14, 31, 5);
    L.forEach((l, i) => {
      if (i) b.limb(knots[(i % 2) + 2], [l[0] * 0.82, l[1] - l[3] * 0.25, l[2] * 0.82], 1.05, 0.4, k, WOOD, 6);
      if (leafy)
        lump(b, R, l, l[3], l[4], 230 + i * 7, sh, Math.round(150 * (l[3] / 7) ** 2), {
          size: 1.7,
          others: L,
          mid: [0, 12, 0],
        });
      else
        for (let j = 0; j < 4; j++) {
          const a = j * 1.57 + i,
            p = [l[0] * 0.82, l[1] - l[3] * 0.25, l[2] * 0.82];
          b.limb(
            p,
            [p[0] + Math.cos(a) * l[3] * 0.7, p[1] + 3 + 2 * R(), p[2] + Math.sin(a) * l[3] * 0.7],
            0.4,
            0.1,
            k,
            WOOD,
            4,
          );
        }
    });
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4,
        y = 3 + i * 1.5,
        q = 2.6;
      b.add(
        new T.SphereGeometry(1.2 - i * 0.07, 7, 3, 0, ON, 0, 1.6),
        lit(0xe8b070, y - 1, y + 1, 0.7, 1.1),
        [BARE_ROUGH, 0, 0, 0.6],
        (p) => [p[0] + Math.cos(a) * q, p[1] * 0.45 + y, p[2] + Math.sin(a) * q],
      );
    }
    if (leafy)
      for (let i = 0; i < 9; i++) {
        const l = L[1 + (i % 8)],
          a = i * 1.9,
          x = l[0] + Math.cos(a) * l[3] * 0.6,
          z = l[2] + Math.sin(a) * l[3] * 0.6,
          y = l[1] - 1;
        for (let j = 0; j < 6; j++)
          b.tri(
            [x - 0.35, y - j * 1.3, z + 0.35],
            [x + 0.35, y - j * 1.3, z - 0.35],
            [x + 0.2, y - j * 1.3 - 1.9, z],
            mul3([0.75, 0.9, 0.7], 0.8 + 0.07 * j),
            leafSurf(R(), 0.3),
            [0.5, 0.6, 0.5],
          );
      } // moss that hangs from the boughs
    return b.done();
  }
  GEO.elder = elder(true);
  GEO.elderBare = elder(false);

  {
    // mushrooms that light the shade; the instance tint colours the caps
    const b = new Build();
    for (const [x, z, h, r] of [
      [0, 0, 5.4, 2.4],
      [3.2, 1.6, 3.4, 1.7],
      [-2, 2.8, 2.6, 1.4],
      [1.4, -2.8, 2, 1],
    ]) {
      b.limb([x, -0.5, z], [x * 1.06, h, z], r * 0.26, r * 0.2, col(0xe4f0ec), [BARE_ROUGH, 0, 0.1, 0], 6);
      b.add(
        new T.SphereGeometry(r, 9, 4, 0, ON, 0, 1.6),
        (px, py) => mul3([1, 1, 1], mix(1.1, 0.6, Math.max(0, (py - h) / r))),
        [0.5, 0, 0.75, 0.2],
        (p) => [p[0] + x, p[1] * 0.8 + h - 0.3, p[2] + z],
      );
    }
    GEO.lampcap = b.done();
  }

  // ---------- rocks: three shapes each, one tile ----------
  const six = (b, x, z, r, h, tone, k, R, broken = 0) => {
    // a basalt column with a pale worn top
    const a0 = 0.3,
      P = (i, y) => [x + Math.cos(a0 + (i / 6) * ON) * r, y, z + Math.sin(a0 + (i / 6) * ON) * r],
      top = (i) => h + broken * Math.cos(a0 + (i / 6) * ON + broken),
      body = (xx, y) =>
        mul3(tone, k * mix(0.5, 1.08, Math.min(1, y / 16)) * (Math.floor(y / 4.2 + k * 9) % 2 ? 0.94 : 1.04));
    for (let i = 0; i < 6; i++) {
      const A = P(i, -1),
        B = P(i + 1, -1),
        C = P(i + 1, top(i + 1) - 0.5),
        D = P(i, top(i) - 0.5),
        q = 0.9,
        E = [mix(x, D[0], q), top(i), mix(z, D[2], q)],
        F = [mix(x, C[0], q), top(i + 1), mix(z, C[2], q)];
      b.tri(A, D, C, body, PLAIN);
      b.tri(A, C, B, body, PLAIN);
      b.tri(D, E, F, mul3(tone, k * 1.35), PLAIN);
      b.tri(D, F, C, mul3(tone, k * 1.35), PLAIN);
      b.tri([x, h, z], F, E, mul3(tone, k * 1.22), PLAIN);
    }
  };
  const basalt = (seed, peak, cx, cz) => {
    const b = new Build(),
      R = rand(seed),
      t = col(0x6e6672),
      s = 3.15;
    for (let i = -5; i <= 5; i++)
      for (let j = -5; j <= 5; j++) {
        const x = (i + (j & 1) * 0.5) * s * 1.76,
          z = j * s * 1.52,
          d = Math.hypot(x, z),
          e = Math.hypot(x - cx, z - cz);
        if (d > 14.4 + R() * 2.4) continue;
        const h = Math.max(1.2, peak * Math.exp((-e * e) / 90) * (0.72 + 0.5 * R()) + 2.4 * R());
        six(b, x, z, s * 1.0, h, t, 0.82 + 0.36 * R(), R, R() < 0.3 ? 0.7 : 0);
      }
    return b.done();
  };
  GEO.rocks_basalt = [basalt(301, 27, -4, -4), basalt(303, 19, 3, -5), basalt(307, 23, -5, 3)];
  const pileOf = (seed, list, tones, moss) => {
    const b = new Build(),
      R = rand(seed);
    list.forEach((l, i) =>
      stone(
        b,
        R,
        [l[0], l[2] * l[3] * 0.42, l[1]],
        l[2],
        l[3],
        col(tones[i % tones.length]),
        l[2] > 3 && moss ? col(moss) : null,
        undefined,
        l[2] > 5 ? 5 : 3,
      ),
    );
    return b;
  };
  GEO.rocks_moss = [
    [
      [-3.5, -3.5, 12.4, 1.3],
      [7, 2, 8.6, 0.95],
      [-5, 8.4, 6.6, 0.8],
      [5, 10, 3.8, 0.8],
    ],
    [
      [0, -4, 10.4, 1.7],
      [-7.4, 3, 7.8, 1.1],
      [7, 5, 7.8, 0.85],
      [-1, 10, 4.8, 0.8],
    ],
    [
      [4, -4, 11, 1.1],
      [-6.4, -1, 9, 1.3],
      [1, 8, 7.4, 0.75],
      [-9, 9, 3.8, 0.8],
    ],
  ].map((l, i) => {
    const b = pileOf(311 + i, l, [0x8c9080, 0x7c8478], 0x5c9830),
      R = rand(i + 5);
    for (let j = 0; j < 9; j++) {
      const a = R() * 6.28,
        d = 11 + 3 * R(),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        h = 1.4 + 1.6 * R();
      b.limb([x, 0, z], [x, h, z], 0.3, 0.25, col(0xe8f4f0), [BARE_ROUGH, 0, 0.5, 0], 5);
      ball(b, [x, h + 0.2, z], [0.95, 0.6, 0.95], col(0x6cf0dc), [BARE_ROUGH, 0, 0.95, 0], 1);
    }
    return b.done();
  });
  GEO.rocks_pale = [
    [
      [-4, -3, 11, 0.8],
      [6.4, 1, 8.8, 0.68],
      [-4, 8, 6.4, 0.62],
      [5, 9.6, 3.8, 0.7],
    ],
    [
      [1, -4, 11, 0.95],
      [-7, 3.4, 7.4, 0.7],
      [7.4, 5, 7, 0.62],
      [-1, 10, 4, 0.7],
    ],
    [
      [4, -3, 10.6, 0.74],
      [-6.4, -1.4, 9, 0.9],
      [1, 8, 7, 0.6],
      [-9.6, 8.4, 3.4, 0.7],
    ],
  ].map((l, i) => {
    const b = pileOf(321 + i, l, [0xd6ccba, 0xc6bcac], 0x8c9858),
      R = rand(i + 9);
    for (let j = 0; j < 40; j++) {
      const a = R() * 6.28,
        d = 8 + 6 * R();
      ball(
        b,
        [Math.cos(a) * d, 0.5 + R() * 1.4, Math.sin(a) * d],
        [0.7, 0.42, 0.55],
        mul3(col(0x4c5468), 0.8 + 0.5 * R()),
        [0.35, 0.1, 0, 0.3],
        0,
      );
    }
    return b.done();
  });
  // A drum of a fluted column between two points.
  const FLUTE = 14;
  function drum(b, a, e, r, tone = 0x9c94b4, r1 = r) {
    const c = col(tone),
      g = new T.CylinderGeometry(r1, r, 1, FLUTE * 2, 1, false),
      d = [e[0] - a[0], e[1] - a[1], e[2] - a[2]],
      L = Math.hypot(...d),
      q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(...d).normalize()),
      v = new T.Vector3();
    b.add(
      g,
      (x, y, z, ny) =>
        mul3(
          c,
          (0.8 + 0.3 * W.noise(x * 0.3 + 5, y * 0.3 + z * 0.3)) *
            (ny > 0.8 ? 1.16 : 1) *
            mix(0.8, 1.05, Math.min(1, Math.max(0, y / 14))),
        ),
      [0.5, 0, 0, 1],
      (p) => {
        const l = Math.hypot(p[0], p[2]),
          an = Math.round((Math.atan2(p[2], p[0]) / ON) * FLUTE * 2),
          k = l > 0.01 && an & 1 ? 0.9 : 1;
        v.set(p[0] * k, (p[1] + 0.5) * L, p[2] * k).applyQuaternion(q);
        return [v.x + a[0], v.y + a[1], v.z + a[2]];
      },
    );
  }
  const GOLD = [0.34, 0.45, 0.06, 0.3],
    MARB = [0.5, 0, 0, 1],
    slab = (b, c, s, tone, yaw = 0, roll = 0) =>
      box(
        b,
        c,
        s,
        (x, y, z, ny) =>
          mul3(col(tone), (0.82 + 0.28 * W.noise(x * 0.25 + 3, z * 0.25 + y * 0.2)) * (ny > 0.8 ? 1.15 : 0.95)),
        MARB,
        yaw,
        roll,
      );
  // A piece of broken wall: courses of cut stone, fewer the higher, the upper ones shaken loose.
  const broken = (b, R, [x, z], n, rows, yaw) => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      low = R() < 0.5 ? 1 : -1;
    for (let i = 0; i < rows; i++)
      for (let k = 0; k < n; k++)
        for (const d of [-1, 1]) {
          const u = (k + 0.5 - n / 2 + (i % 2) * 0.35) * 4.4,
            fall = ((k + 0.5) / n) * low + (low < 0 ? 1 : 0);
          if (i > rows * (0.35 + 0.75 * fall) + (R() - 0.5) * 1.2) continue;
          const loose = i > rows * (0.1 + 0.75 * fall) ? 1 : 0.25;
          slab(
            b,
            [x + u * c + d * 1.9 * s, i * 3.3 + 1.2 + 0.3 * R(), z - u * s + d * 1.9 * c],
            [4.1, 3.1, 3.6],
            [0x8c84a6, 0x7c7496, 0x9a92b2, 0x746c90][Math.floor(R() * 4)],
            yaw + (R() - 0.5) * 0.3 * loose,
            (R() - 0.5) * 0.16 * loose,
          );
        }
  };
  const chips = (b, R, n) => {
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28,
        d = 10 + 4.5 * R(),
        q = 1.4 + 2.4 * R();
      slab(b, [Math.cos(a) * d, q * 0.3, Math.sin(a) * d], [q * 1.4, q, q], 0x8a82a4, R() * 3, (R() - 0.5) * 0.7);
    }
  };
  GEO.rocks_marble = [
    (b, R) => {
      broken(b, R, [-3, -6], 5, 5, 0.1);
      drum(b, [-10, 2.6, 8], [4, 3.2, 10], 3, 0xaaa2c2);
      drum(b, [8, 0, 4], [8.2, 7, 4], 2.9, 0xa29aba);
      slab(b, [8, 0.6, 4], [7.6, 2, 7.6], 0x847c9e);
      chips(b, R, 9);
    },
    (b, R) => {
      slab(b, [-4, 0.8, -5], [12, 2.6, 12], 0x847c9e);
      drum(b, [-4, 2, -5], [-4, 10, -5], 4, 0xa098b8);
      drum(b, [-4, 10.1, -5], [-3.8, 17, -5.2], 3.9, 0xaca4c4);
      broken(b, R, [6, 6], 3, 3, 0.7);
      drum(b, [-11, 2.4, 9], [-3, 2.6, 12], 2.7, 0xa29aba);
      chips(b, R, 9);
    },
    (b, R) => {
      broken(b, R, [2, -7], 4, 6, -0.15);
      broken(b, R, [-9, 3], 3, 3, 1.4);
      drum(b, [0, 2.8, 11], [10, 2.8, 6], 2.9, 0xaaa2c2);
      chips(b, R, 10);
    },
  ].map((f, i) => {
    const b = new Build();
    f(b, rand(340 + i));
    return b.done();
  });

  // ---------- bridges: the road runs along x over a creek along z; the deck lies level with the road ----------
  const arch = (b, z, tone, wide = 34, opening = 9) => {
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI,
        x = -Math.cos(a) * (opening + 1.8),
        y = Math.sin(a) * 7 - 8;
      slab(b, [x, y, z], [3.6, 3.2, 2.4], tone, 0, a - Math.PI / 2);
    }
    slab(b, [-(wide / 4 + opening / 2), -4.4, z - Math.sign(z) * 0.4], [wide / 2 - opening, 8, 2], tone);
    slab(b, [wide / 4 + opening / 2, -4.4, z - Math.sign(z) * 0.4], [wide / 2 - opening, 8, 2], tone);
    box(b, [0, -5.2, z - Math.sign(z) * 1.4], [opening * 2, 9, 0.4], [0.012, 0.012, 0.02], NOSNOW);
  };
  const bridge = (k, fn) => {
    const b = new Build();
    fn(b, rand(400));
    GEO['bridge_' + k] = b.done();
  };
  bridge('drift', (b, R) => {
    for (let i = 0; i < 13; i++) {
      const s = (R() - 0.5) * 1.6;
      box(
        b,
        [-18 + i * 3, 0.55 + 0.16 * R(), s],
        [2.7, 0.9, 28],
        mul3(col(0xd2c0a0), 0.76 + 0.3 * R()),
        PLAIN,
        (R() - 0.5) * 0.05,
      );
    }
    for (const z of [-13.4, 13.4]) {
      for (const x of [-17, 0, 17]) {
        b.limb([x, -9, z], [x + 0.4, 8.6, z], 1.05, 0.8, lit(0xb8a88c, -6, 8), PLAIN, 6);
        cyl(b, [x + 0.3, 5.4, z], 1.15, 1.15, 1.3, col(0xe4d0a0), NOSNOW, 7);
      }
      for (const x of [-17, 0])
        for (let j = 0; j < 6; j++) {
          const y = (q) => 6.2 - 2.4 * Math.sin((q / 6) * Math.PI);
          b.limb([x + j * 2.83, y(j), z], [x + (j + 1) * 2.83, y(j + 1), z], 0.3, 0.3, col(0xdcc898), NOSNOW, 5);
        }
      box(b, [0, -1, z], [38, 1.4, 1.4], lit(0xa8967a, -2, 0));
    }
    lantern(b, 17.4, 11.5, 13.4, 0.9);
    b.limb([17.4, 8, 13.4], [17.4, 11.8, 13.4], 0.5, 0.4, col(0xb8a88c), PLAIN, 5);
  });
  const parapet = (b, tone, posts, dress) => {
    for (const z of [-14.6, 14.6]) {
      arch(b, z, tone);
      for (let i = 0; i < 6; i++) slab(b, [-16 + i * 6.4, 2.4 + 0.5 * (i % 2), z], [6.1, 4.6, 2.6], tone);
      for (const x of [-18.6, 18.6]) {
        slab(b, [x, 3.6, z], [4, 9, 4], posts);
        slab(b, [x, 8.6, z], [4.8, 1.2, 4.8], tone);
        if (dress) dress(b, x, z);
      }
    }
  };
  bridge('iron', (b) =>
    parapet(b, 0x5c5460, 0x4a4450, (c, x, z) => {
      cyl(c, [x, 9.2, z], 1.7, 2.1, 1.4, col(0x34303a), [0.4, 0.7, 0, 0.4], 8);
      ball(c, [x, 11, z], [1.5, 1.3, 1.5], col(0xff7420), glow(2.6), 1);
    }),
  );
  bridge('root', (b, R) => {
    parapet(b, 0x8a907c, 0x7c8470, null);
    for (let i = 0; i < 26; i++) {
      const z = R() < 0.35 ? -14.6 : 14.6,
        x = -17 + 34 * R();
      ball(b, [x, 4.6 + R(), z], [2.2 + R(), 0.8, 1.7], mul3(col(0x5c9830), 0.7 + 0.5 * R()), PLAIN, 1);
      if (z > 0)
        for (let j = 0; j < 4; j++)
          b.tri(
            [x - 0.6, 4 - j * 2, 16.2],
            [x + 0.6, 4 - j * 2, 16.2],
            [x, 1.2 - j * 2, 16.4],
            mul3(col(0x5c9030), 0.7 + 0.12 * j),
            PLAIN,
            [0.2, 0.6, 0.7],
          );
    }
  });
  bridge('marble', (b) =>
    parapet(b, 0x8c84a4, 0xa49cb8, (c, x, z) => ball(c, [x, 10.6, z], [1.7, 1.7, 1.7], col(0xc89c50), GOLD, 2)),
  );

  // ---------- set pieces ----------
  const S = {};
  // Saltmarsh
  S.stilts = () => {
    // a fisher's hut above the tide
    const b = new Build(),
      R = rand(501),
      wood = lit(0xb4a288, 4, 24, 0.68, 1.08),
      th = (x, y, z, ny) =>
        mul3(
          col(0xd0b070),
          (0.7 + 0.28 * Math.max(0, ny)) * (0.84 + 0.3 * W.hash2(Math.round((x - z) * 2), Math.round(y))),
        );
    for (const x of [-10, 0, 9])
      for (const z of [-10, 7]) b.limb([x * 1.1, -2, z * 1.1], [x, 11, z], 0.8, 0.6, lit(0x9a886e, 0, 11), PLAIN, 6);
    for (let i = 0; i < 9; i++)
      box(b, [-0.5, 8.4, -11 + i * 2.6], [25, 0.8, 2.4], mul3(col(0xc4b090), 0.8 + 0.26 * R()));
    for (let i = 0; i < 8; i++) {
      box(
        b,
        [-8.4 + i * 1.9, 13.6, 2.4],
        [1.75, 9.6, 0.6],
        i === 5 || i === 4 ? col(0x3a4a58) : mul3(col([0xb8d0c8, 0xa4c4c0][i % 2]), 0.86 + 0.18 * R()),
      );
      if (i < 7)
        box(b, [6, 13.6, -10 + i * 1.8], [0.6, 9.6, 1.65], mul3(col([0xb8d0c8, 0xa4c4c0][i % 2]), 0.8 + 0.18 * R()));
    }
    box(b, [6.4, 14.4, -5], [0.4, 3.6, 3.6], col(0xffc070), glow(1.7));
    box(b, [6.6, 14.4, -5], [0.4, 3.8, 0.35], col(0xe8e0d0));
    box(b, [6.6, 14.4, -5], [0.4, 0.35, 3.8], col(0xe8e0d0));
    for (const s of [-1, 1])
      for (let q = 0; q < 5; q++)
        b.add(new T.BoxGeometry(18.6, 0.9, 2.5, 9, 1, 1), th, PLAIN, (p) => {
          const u = (q + 0.5) / 5 + p[2] / 9.2;
          return [p[0] - 1.4 + 0.25 * Math.sin(p[0] * 5 + q), 25.4 - u * 9 + p[1] * 0.9 - q * 0.1, -4 + s * u * 9.4];
        });
    b.limb([-11, 25.6, -4], [8.4, 25.6, -4], 0.7, 0.7, lit(0xb89858, 24, 27), PLAIN, 6);
    for (let i = 0; i < 5; i++)
      b.limb([10, i * 1.9 + 0.6, 10.8 - i * 0.7], [14, i * 1.9 + 0.6, 10.8 - i * 0.7], 0.3, 0.3, wood, PLAIN, 4);
    for (const x of [10, 14]) b.limb([x, -0.5, 11.4], [x, 9.4, 7.4], 0.36, 0.36, wood, PLAIN, 4);
    lantern(b, 10.6, 14.6, 6.6, 0.95);
    b.limb([10.4, 8.6, 6.6], [10.6, 15, 6.6], 0.35, 0.3, wood, PLAIN, 4);
    return b.done();
  };
  S.nets = () => {
    // nets out to dry, a basket and buoys
    const b = new Build(),
      R = rand(502),
      rope = col(0xc8d0c0);
    for (const x of [-13, 0, 13]) {
      b.limb([x, -1, -6], [x + 0.6, 14, -6.4], 0.7, 0.5, lit(0xb8a68a, 0, 14), PLAIN, 6);
    }
    b.limb([-14, 13.4, -6.4], [14.6, 13.6, -6.4], 0.4, 0.4, col(0xb8a68a), PLAIN, 5);
    const at = (u, v) => [
      -12.4 + u * 25,
      13 - v * 10.6 - 1.6 * Math.sin(u * ON) ** 2 * (1 - v),
      -6.2 + v * 3.6 + 0.8 * Math.sin(u * 9 + v * 3),
    ];
    for (let i = 0; i <= 14; i++)
      for (let j = 0; j < 6; j++)
        for (const s of [-1, 1]) {
          const u1 = (i + s) / 14;
          if (u1 < 0 || u1 > 1) continue;
          b.limb(at(i / 14, j / 6), at(u1, (j + 1) / 6), 0.13, 0.13, rope, NOSNOW, 3);
        }
    for (let i = 0; i < 8; i++)
      ball(b, at(i / 7, 0.02), [0.85, 0.85, 0.85], col([0xe87848, 0xf4ecd8][i % 2]), NOSNOW, 1);
    cyl(
      b,
      [6, 0, 6],
      3,
      3.8,
      4.4,
      (x, y, z) =>
        mul3(col(0xc89c60), (Math.floor(y * 1.6) + Math.floor(Math.atan2(z - 6, x - 6) * 4)) & 1 ? 1.1 : 0.75),
      PLAIN,
      12,
    );
    for (let i = 0; i < 7; i++) {
      const a = R() * 6.28;
      ball(
        b,
        [6 + Math.cos(a) * 1.8, 4.6 + R(), 6 + Math.sin(a) * 1.8],
        [1.7, 0.55, 0.6],
        col(0xb8c8d8),
        [0.25, 0.5, 0, 0],
        1,
      );
    }
    for (const [x, z, c] of [
      [-6, 7, 0xe87040],
      [-9, 4.4, 0xf4ecd8],
      [-3.6, 9.6, 0x4c98a8],
    ]) {
      ball(b, [x, 1.7, z], [2, 2, 2], lit(c, 0, 3.6), [0.5, 0, 0, 1], 2);
      cyl(b, [x, 3.4, z], 0.4, 0.35, 0.9, col(0x6a6054), PLAIN, 6);
    }
    return b.done();
  };
  S.driftwood = () => {
    const b = new Build(),
      c = lit(0xccc0b0, 0, 10, 0.68, 1.1);
    b.limb([-14, 2, 5], [2, 3.4, -2], 2.6, 2, c, PLAIN, 8);
    b.limb([2, 3.4, -2], [13, 6.6, -6], 2, 0.8, c, PLAIN, 7);
    b.limb([3, 4, -2.4], [7, 13, 1], 1.1, 0.35, c, PLAIN, 5);
    b.limb([7, 13, 1], [11, 15, 0], 0.35, 0.1, c, PLAIN, 4);
    b.limb([-4, 3.6, 0.6], [-6, 9.6, -5], 0.9, 0.2, c, PLAIN, 5);
    round(7, (a, i) =>
      b.limb(
        [-14, 2 + Math.sin(a) * 1.4, 5 + Math.cos(a) * 1.4],
        [-17 - (i % 3), 2 + Math.sin(a) * (4 + (i % 3)), 5 + Math.cos(a) * (4 + (i % 2))],
        0.7,
        0.12,
        c,
        PLAIN,
        5,
      ),
    );
    b.add(
      new T.SphereGeometry(3, 11, 6, 0, ON, 0, 1.6),
      (x, y, z) => mul3(col(0xe88868), 0.8 + 0.2 * Math.sin(Math.atan2(z - 8, x - 7) * 9)),
      [0.6, 0, 0, 1],
      (p) => [p[0] + 7, p[1] * 0.42 + 0.2, p[2] * 0.86 + 8],
    );
    for (const [x, z] of [
      [-3, 9],
      [1, 11.4],
      [12, 3],
    ])
      round(5, (a) =>
        b.limb([x, 0.5, z], [x + Math.cos(a) * 2, 0.4, z + Math.sin(a) * 2], 0.6, 0.12, col(0xf0a058), NOSNOW, 4),
      );
    return b.done();
  };
  S.boardwalk = () => {
    const b = new Build(),
      R = rand(504);
    for (let i = 0; i < 11; i++)
      box(
        b,
        [-16 + i * 3.2, 2.6 + 0.2 * R(), -3 + 2.4 * Math.sin(i * 0.5)],
        [2.8, 0.7, 9],
        mul3(col(0xccb898), 0.76 + 0.3 * R()),
        PLAIN,
        0.12 * Math.cos(i * 0.5),
      );
    for (let i = 0; i < 4; i++)
      for (const s of [-1, 1]) {
        const x = -16 + i * 10.6,
          z = -3 + 2.4 * Math.sin(i * 1.65) + s * 4.8;
        b.limb([x, -2, z], [x + 0.2, s > 0 ? 6 : 8.6, z], 0.7, 0.55, lit(0xa89878, -1, 8), PLAIN, 6);
      }
    ball(b, [16.2, 9.2, 1.2], [0.01, 0.01, 0.01], [1, 1, 1], NOSNOW, 0);
    for (let i = 0; i < 46; i++) {
      const a = R() * 6.28,
        d = 9 + 5 * R(),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d * 0.7 + (Math.sin(a) > 0 ? 4 : -5),
        h = 6 + 7 * R();
      b.tri(
        [x - 0.45, -0.5, z + 0.45],
        [x + 0.45, -0.5, z - 0.45],
        [x + (R() - 0.5) * 3, h, z + (R() - 0.5) * 3],
        mul3(col(0xb8b45c), 0.7 + 0.5 * R()),
        [0.9, 0, 0, 0.4],
        [0, 1, 0],
      );
      if (i % 5 === 0) b.limb([x, h * 0.55, z], [x, h * 0.9, z], 0.5, 0.45, col(0x7a4c2c), NOSNOW, 5);
    }
    return b.done();
  };
  // Cinderpeak
  S.vent = () => {
    const b = new Build(),
      R = rand(511),
      t = (x, y, z, ny) =>
        mix3(
          mul3(col(0x5a525c), (0.6 + 0.05 * y) * (0.85 + 0.3 * W.hash2(Math.round(x * 2), Math.round(z * 2)))),
          mix3(col(0xd8b050), col(0xe8e0c0), W.noise(x * 0.5, z * 0.5)),
          W.smooth(5, 9, y) * 0.8,
        );
    b.add(new T.CylinderGeometry(4.4, 14, 9, 18, 6, true), t, PLAIN, (p) => {
      const a = Math.atan2(p[2], p[0]),
        k = 0.88 + 0.26 * W.noise(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + p[1] * 0.25 + 5),
        y = p[1] + 4.5;
      return [p[0] * k, y * (0.92 + 0.2 * W.noise(a * 2 + 9, 3)) - 0.8, p[2] * k];
    });
    b.add(new T.CircleGeometry(4.6, 14), col(0xff6a18), glow(2.4), (p) => [p[0], 6.2, -p[1]]);
    round(9, (a, i) =>
      stone(
        b,
        R,
        [Math.cos(a) * (12.5 + R() * 2), 0.8, Math.sin(a) * (12.5 + R() * 2)],
        1.4 + 1.6 * R(),
        0.8,
        col(0x4c444e),
        null,
        undefined,
        2,
      ),
    );
    return b.done();
  };
  S.forge = () => {
    // an anvil, a hearth of basalt, tools
    const b = new Build(),
      t = col(0x625a66),
      R = rand(512);
    for (const [x, z, h] of [
      [-9, -9, 15],
      [-4, -11, 21],
      [1.6, -10, 13],
      [-12, -4, 9],
    ])
      six(b, x, z, 3.1, h, t, 0.9 + 0.2 * R(), R, 0.5);
    cyl(b, [-4, 0, -4], 5.4, 4.6, 5.4, lit(0x5a525c, 0, 6), PLAIN, 9);
    cyl(b, [-4, 5.2, -4], 3.7, 3.7, 0.5, col(0xff7a20), glow(2.9), 9);
    round(7, (a) => ball(b, [-4 + Math.cos(a) * 2, 6, -4 + Math.sin(a) * 2], [1, 0.8, 1], col(0x30242a), NOSNOW, 0));
    const iron = lit(0x5c6474, 3, 9, 0.7, 1.2),
      I = [0.32, 0.85, 0, 0.7];
    cyl(b, [7, 0, 5], 2.4, 2.1, 4.2, lit(0x5c4434, 0, 4), PLAIN, 9);
    box(b, [7, 5, 5], [3, 1.8, 2.4], iron, I, 0.5);
    box(b, [7, 6.8, 5], [7, 1.9, 3], iron, I, 0.5);
    b.add(new T.ConeGeometry(1.3, 4, 7), iron, I, (p) => {
      const c = Math.cos(0.5),
        s = Math.sin(0.5),
        x = p[1] + 5;
      return [7 + x * c + p[2] * s, 7 + p[0] * 0.7, 5 - x * s + p[2] * c];
    });
    box(b, [6, 8.2, 5.4], [4.6, 0.4, 1], col(0xff8a30), glow(2.2), 0.8);
    b.limb([8.4, 8.4, 4.4], [12, 9.6, 8], 0.3, 0.3, col(0x8a6240), NOSNOW, 5);
    box(b, [8.2, 8.5, 4.2], [2.4, 1.6, 1.5], iron, I, 0.8);
    for (let i = 0; i < 4; i++)
      b.limb(
        [11.6 + i * 0.5, 0, -6 + i * 2],
        [10.2, 11, -8 + i * 2],
        0.24,
        0.2,
        col([0x8a929c, 0x9a7a52][i % 2]),
        PLAIN,
        4,
      );
    return b.done();
  };
  S.columns = () => {
    const b = new Build(),
      R = rand(513),
      t = col(0x6a626e);
    for (let i = 0; i < 19; i++) {
      const a = i * 2.4,
        d = 2.9 * Math.sqrt(i),
        x = Math.cos(a) * d - 2,
        z = Math.sin(a) * d - 2;
      six(b, x, z, 2.6, Math.max(1.5, 24 - d * 1.9 + 5 * (R() - 0.5)), t, 0.82 + 0.34 * R(), R, R() < 0.4 ? 0.6 : 0);
    }
    round(5, (a, i) => {
      const x = 9 + 4 * Math.cos(a),
        z = 8 + 4 * Math.sin(a);
      b.limb([x, 1.6, z], [x + 4 * R(), 1.8, z + 4 * R()], 1.8, 1.8, lit(0x5e5662, 0, 3), PLAIN, 6, true);
    });
    return b.done();
  };
  // Thornwood
  const mossy = (x, y, z, ny) =>
    mix3(
      mul3(col(0x9a9c8a), 0.66 + 0.4 * W.noise(x * 0.35 + 4, y * 0.35 + z * 0.35)),
      mul3(col(0x629834), 0.7 + 0.5 * Math.max(0, ny)),
      Math.min(1, W.smooth(0.5, 0.72, W.noise(x * 0.2 + 7, z * 0.2 + y * 0.12) + 0.35 * Math.max(0, ny))),
    );
  S.ruin = () => {
    const b = new Build(),
      R = rand(521),
      blk = (c, s, yaw = 0, roll = 0) => box(b, c, s, mossy, PLAIN, yaw, roll);
    for (const z of [-9, 5]) {
      let y = 0;
      for (let i = 0; i < 6; i++) {
        blk([-5 + (R() - 0.5) * 0.6, y + 1.8, z + (R() - 0.5) * 0.6], [6 - i * 0.12, 3.5, 5.4], (R() - 0.5) * 0.1);
        y += 3.6;
      }
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI;
      if (i === 6) continue;
      blk([-5, 21.6 + Math.sin(a) * 7, -2 - Math.cos(a) * 7], [5.6, 3.4, 3], 0, 0);
    }
    for (let i = 0; i < 4; i++) blk([-5, 1.8 + i * 3.6, 11 + (i % 2)], [4.6, 3.4, 6.4 - i * 1.5], 0.02);
    blk([6, 1.6, 9], [6, 3.4, 4.4], 0.5, 0.1);
    blk([9.4, 1.4, 2], [4.4, 3, 5], -0.4, -0.12);
    blk([2, 1, -13], [5, 2.6, 4], 0.9);
    for (const [x, z] of [
      [1, 12.6],
      [12, 9],
    ])
      for (let i = 0; i < 3; i++) {
        const h = 1.6 + i;
        b.limb([x + i * 1.6, 0, z + (i % 2)], [x + i * 1.6, h, z + (i % 2)], 0.3, 0.24, col(0xe8f4f0), NOSNOW, 5);
        ball(b, [x + i * 1.6, h + 0.3, z + (i % 2)], [1.1, 0.7, 1.1], col(0x58ecd8), glow(1.1), 1);
      }
    for (let i = 0; i < 12; i++) {
      const z = -9 + 14 * R(),
        y = 26 - (6 * Math.abs(z + 2)) / 7;
      for (let j = 0; j < 5; j++)
        b.tri(
          [-2, y - j * 1.7, z - 0.6],
          [-2, y - j * 1.7, z + 0.6],
          [-1.6, y - j * 1.7 - 2.6, z],
          mul3(col(0x4c8428), 0.8 + 0.1 * j),
          PLAIN,
          [0.8, 0.5, 0.3],
        );
    }
    return b.done();
  };
  S.stump = () => {
    // a stump as wide as a house, with a door and a lit window
    const b = new Build(),
      R = rand(522),
      k = lit(0x745640, 0, 20, 0.55, 1.1);
    b.add(
      new T.CylinderGeometry(8.4, 11, 15, 26, 7, true),
      (x, y, z, ny) =>
        mix3(k(x, y, z, ny), mul3(col(0x629834), 0.9), W.smooth(0.52, 0.7, W.noise(x * 0.3 + 3, y * 0.2 + z * 0.3))),
      PLAIN,
      (p) => {
        const a = Math.atan2(p[2], p[0]),
          t = (p[1] + 7.5) / 15,
          f = 1 + 0.09 * Math.sin(a * 7 + t * 2) + 0.32 * Math.pow(1 - t, 4) * (0.6 + 0.6 * Math.sin(a * 5));
        return [p[0] * f - 2, p[1] + 7 + (t > 0.99 ? 2.6 * W.noise(a * 2 + 9, 4) : 0), p[2] * f - 2];
      },
    );
    for (const [r, c, o] of [
      [8.2, 0xcfa670, 0],
      [6.4, 0xa87c4c, 0.1],
      [5.6, 0xd4aa74, 0.2],
      [3.6, 0xa87c4c, 0.3],
      [2.8, 0xd8b07c, 0.4],
    ])
      b.add(new T.CircleGeometry(r, 20), col(c), PLAIN, (p) => [p[0] - 2, 14.8 + o, -p[1] - 2]);
    const face = (u, y, d) => [-2 + Math.cos(0.9 + u) * d, y, -2 + Math.sin(0.9 + u) * d];
    box(b, face(0, 4, 10.4), [1, 7.4, 4.6], lit(0x8a4a30, 0, 8), PLAIN, -0.9);
    box(b, face(0, 8, 10.6), [1.4, 1, 6], lit(0xb89060, 6, 9), PLAIN, -0.9);
    ball(b, face(0.13, 4, 11.2), [0.35, 0.35, 0.35], col(0xe8b040), GOLD, 0);
    ball(b, face(-0.62, 9, 9.3), [1.5, 1.7, 1.5], col(0xffc060), glow(2.3), 1);
    ball(b, face(0.66, 10, 9.2), [1.2, 1.4, 1.2], col(0xffc060), glow(2.1), 1);
    const cap = (x, y, z, r) => {
      b.limb([x, y - r, z], [x, y, z], r * 0.3, r * 0.24, col(0xf0e8d8), NOSNOW, 6);
      b.add(new T.SphereGeometry(r, 11, 5, 0, ON, 0, 1.6), lit(0xd8583c, y - 1, y + r, 0.75, 1.15), PLAIN, (p) => [
        p[0] + x,
        p[1] * 0.66 + y - 0.3,
        p[2] + z,
      ]);
      round(6, (a) =>
        ball(
          b,
          [x + Math.cos(a) * r * 0.62, y + r * 0.42, z + Math.sin(a) * r * 0.62],
          [r * 0.12, r * 0.1, r * 0.12],
          [1, 0.96, 0.9],
          NOSNOW,
          0,
        ),
      );
    };
    cap(-5, 19.4, -4, 4.2);
    cap(1.6, 17.6, -5.6, 2.8);
    cap(10.6, 3.6, 5, 2.6);
    cap(5, 2.6, 12, 1.9);
    b.limb([2.4, 14, 1], [2.4, 20, 1], 1, 0.9, lit(0x8a8880, 14, 20), PLAIN, 7);
    return b.done();
  };
  // The throne
  S.deadlamp = () => {
    // a great lantern on a post that went out long ago
    const b = new Build(),
      iron = lit(0x3c3650, 0, 30, 0.8, 1.2),
      I = [0.42, 0.7, 0, 0.8];
    slab(b, [0, 1, 0], [9, 3, 9], 0x847c9c, 0.1);
    slab(b, [0, 3.4, 0], [6, 2.4, 6], 0x948cac, 0.1);
    b.limb([0, 4, 0], [0.8, 26, 0.6], 1, 0.7, iron, I, 7);
    b.limb([0.8, 26, 0.6], [5, 29, 4], 0.6, 0.45, iron, I, 5);
    b.limb([5, 29, 4], [7, 27, 6], 0.45, 0.35, iron, I, 5);
    const x = 7,
      y = 18,
      z = 6;
    cyl(b, [x, y + 6.4, z], 3.2, 0.5, 2.6, iron, I, 6);
    cyl(b, [x, y - 0.8, z], 2.2, 2.9, 1, iron, I, 6);
    round(6, (a) =>
      b.limb(
        [x + Math.cos(a) * 2.4, y, z + Math.sin(a) * 2.4],
        [x + Math.cos(a) * 2.7, y + 6.6, z + Math.sin(a) * 2.7],
        0.24,
        0.24,
        iron,
        I,
        4,
      ),
    );
    cyl(b, [x, y + 0.2, z], 1.9, 2.2, 6, col(0x54507a), [0.12, 0.2, 0.06, 0], 6);
    ball(b, [x, y + 2, z], [0.4, 0.6, 0.4], col(0xb89cff), glow(1.2), 1);
    slab(b, [-7, 1, 8], [5, 2.4, 4], 0x7c7494, 0.5, 0.15);
    return b.done();
  };
  S.columns2 = () => {
    const b = new Build();
    for (const [x, z, h] of [
      [-9, -9, 25],
      [3, -9, 16],
      [-9, 5, 10],
    ]) {
      slab(b, [x, 0.9, z], [7.6, 2.4, 7.6], 0x847c9e);
      let y = 2;
      while (y < h) {
        const n = Math.min(h, y + 6.4);
        drum(b, [x, y, z], [x + 0.2, n - 0.15, z], 2.75, y % 2 > 1 ? 0xa098b8 : 0x948cae, 2.65);
        y = n;
      }
      if (h > 20) {
        slab(b, [x, h + 1, z], [7.4, 2.2, 7.4], 0xaaa2c0);
        box(b, [x, h + 2.4, z], [6.6, 0.6, 6.6], col(0xc89c50), GOLD);
      }
    }
    drum(b, [2, 2.6, 6], [13, 2.6, 2], 2.7);
    drum(b, [6, 2.5, 13], [11, 2.5, 10.6], 2.7);
    slab(b, [-3, 0.8, 12], [6, 1.8, 6], 0x8a82a2, 0.6, 0.1);
    return b.done();
  };
  S.statue = () => {
    // a kneeling guard who still waits
    const b = new Build(),
      R = rand(533),
      st = (x, y, z, ny) =>
        mul3(
          col(0x948cac),
          (0.6 + 0.022 * y) * (0.86 + 0.26 * W.noise(x * 0.4 + 2, y * 0.4 + z * 0.4)) * (1 + 0.14 * Math.max(0, ny)),
        );
    slab(b, [-1, 1.8, -1], [17, 4.6, 17], 0x7c7494);
    slab(b, [-1, 4.8, -1], [14.6, 1.6, 14.6], 0x8c84a4);
    box(b, [-1, 4.8, -1], [14.9, 0.5, 14.9], col(0xc89c50), GOLD);
    b.add(new T.CylinderGeometry(2.6, 6.4, 11, 14, 4), st, MARB, (p) => {
      const a = Math.atan2(p[2], p[0]),
        f = 1 + 0.08 * Math.sin(a * 7) * (0.5 - p[1] / 11);
      return [p[0] * f - 3 - p[1] * 0.06, p[1] + 11, p[2] * f - 3];
    });
    ball(b, [-2.6, 18, -2.6], [3.6, 3.8, 3.6], st, MARB, 2);
    ball(b, [-1.4, 23, -1.4], [2.1, 2.5, 2.1], st, MARB, 2);
    b.add(new T.ConeGeometry(2.6, 3.4, 8), st, MARB, (p) => [p[0] - 1.7, p[1] + 25, p[2] - 1.7]);
    b.limb([0, 19, -5], [4.4, 14, 1.6], 1.2, 0.9, st, MARB, 6);
    b.limb([-5, 19, 0], [1.6, 14, 4.4], 1.2, 0.9, st, MARB, 6);
    ball(b, [3, 9, 0], [3, 2, 2], st, MARB, 1);
    b.limb([3, 5.6, 3], [3, 23, 3], 0.55, 0.55, lit(0x9c94b0, 5, 24), [0.35, 0.6, 0, 0.5], 5);
    box(b, [3, 15.4, 3], [5.6, 0.9, 0.9], col(0xc89c50), GOLD, 0.785);
    for (let i = 0; i < 7; i++)
      b.limb(
        [4 + i * 0.6, 5.6, -5 + i],
        [4 + i * 0.6, 7 + R() * 2, -5 + i],
        0.4,
        0.34,
        col(0xf4ecd8),
        i % 3 ? NOSNOW : glow(0.4),
        6,
      );
    return b.done();
  };
  S.float = () => {
    // blocks that never came down; nature.js lets the light under them breathe
    const b = new Build(),
      R = rand(534);
    slab(b, [0, 0.4, 0], [13, 1.6, 13], 0x7c7494, 0.3);
    for (const [x, y, z, s, a] of [
      [-3, 13, -4, 9, 0.3],
      [5, 19, 1, 6, -0.4],
      [-5, 24, 3, 5, 0.9],
      [3, 28.6, -4, 3.6, 0.2],
      [7, 9.4, 7, 3.4, 0.7],
      [-9, 8, 7, 2.8, 1.2],
    ]) {
      slab(b, [x, y, z], [s, s * 0.62, s * 0.9], 0x9c94b4, a, 0.12 * (R() - 0.5) * 4);
      b.add(new T.ConeGeometry(s * 0.56, s * 0.8, 6), lit(0x5c5476, y - s, y), MARB, (p) => [
        p[0] + x,
        -p[1] + y - s * 0.66,
        p[2] + z,
      ]);
      ball(b, [x, y - s * 1.0, z], [0.5, 0.9, 0.5], col(0xa87cff), glow(1.7), 1);
    }
    return b.done();
  };
  for (const k in S) GEO['s_' + k] = S[k]();

  // ---------- a wading bird: grey, slow, one leg always about to move. Bones as in nature.js (BONES) ----------
  {
    const b = new Build();
    b.B = [];
    const g = [1, 1, 1],
      COAT = [0.8, 0, 0, 0],
      K = [BARE_ROUGH, 0, 0, 0],
      dk = [0.12, 0.14, 0.2];
    ball(b, [-0.4, 10, 0], [3.4, 2, 1.8], (x, y, z, ny) => mul3(g, 0.78 + 0.3 * Math.max(0, ny)), COAT, 2);
    b.limb([-3, 10, 0], [-6, 8.8, 0], 1.1, 0.2, [0.6, 0.62, 0.7], COAT, 5);
    for (const s of [-1, 1]) ball(b, [-1.4, 10.3, s * 1.5], [3, 1.4, 0.5], [0.66, 0.7, 0.8], COAT, 1);
    b.bone = [2, 11, 2, 0];
    b.limb([2, 10.6, 0], [4.4, 13.6, 0], 0.9, 0.6, g, COAT, 6);
    b.limb([4.4, 13.6, 0], [3.2, 17, 0], 0.6, 0.5, g, COAT, 6);
    b.limb([3.2, 17, 0], [4.4, 18.6, 0], 0.5, 0.6, g, COAT, 6);
    ball(b, [4.7, 18.8, 0], [1.1, 0.8, 0.75], g, COAT, 1);
    b.limb([5.4, 18.7, 0], [9.6, 18, 0], 0.4, 0.05, [0.92, 0.55, 0.12], K, 5);
    b.limb([4.6, 19.2, 0], [1, 19.6, 0], 0.3, 0.05, dk, K, 4);
    for (const s of [-1, 1]) ball(b, [5.1, 19, s * 0.6], [0.18, 0.2, 0.12], [0.9, 0.7, 0.1], K, 0);
    for (const s of [-1, 1]) {
      b.bone = [-0.2, 8.6, 1, s > 0 ? 0 : 3.14];
      b.limb([-0.2, 8.6, s * 0.7], [-0.5, 4.4, s * 0.7], 0.3, 0.22, [0.5, 0.42, 0.24], K, 4);
      b.limb([-0.5, 4.4, s * 0.7], [0, -1, s * 0.7], 0.24, 0.18, [0.5, 0.42, 0.24], K, 4);
    }
    GEO.heron = b.done();
  }
  return GEO;
};
