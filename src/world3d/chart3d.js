// The sea chart in live 3D: five small islands on a hand-drawn, moving sea, fog over the ones nobody has reached, a lantern
// on each that burns once it is relit, and a boat that sails between them. While Chart3D.active the world's renderer draws
// this scene instead of the island (W3.takeover in core.js). The mist that closes and opens between two places is drawn here
// too, over the world or over the chart (W3.overlay), so every change of place is one motion.
//   Chart3D.open({ islands: [{ id, open, lit }], sel, at, inset: { right, bottom } })   inset: page px that a card covers
//   Chart3D.select(i)  sail(i) -> Promise  reveal(i)  dive(i) -> Promise  close()  screen(i) -> { x, y, r } page px
//   Chart3D.open({ route: { seed, stops, links: [[a, b]], open: [ids], path: [ids] }, sel, at, inset })   the chart of a voyage instead (route3d.js):
//             i is then the number of a stop, and at -1 the harbour. Chart3D.way({ open, path }) after the ship has moved on
//   Chart3D.mist(k, ms) -> Promise   0 clear, 1 closed. The page draws labels and the card (src/ui/chart_ui.js).
'use strict';

globalThis.Chart3D = (() => {
  const W = W3,
    TAU = Math.PI * 2,
    clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)),
    ss = (a, b, x) => {
      const t = clamp((x - a) / (b - a));
      return t * t * (3 - 2 * t);
    };
  const lerp = (a, b, t) => a + (b - a) * t,
    damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
  const IDS = ['hearthrock', 'saltmarsh', 'cinderpeak', 'thornwood', 'throne'],
    N = 5;
  // Where the islands stand: a wide sea and a tall one. x to the right, z towards the viewer.
  const WIDE = [
      [-88, 46],
      [-58, -28],
      [6, 28],
      [42, -44],
      [89, 0], // its long name ends before the card
    ],
    TALL = [
      [-34, 98],
      [34, 54],
      [-32, 6],
      [50, -40],
      [-36, -92], // its name is long: far enough to the left to leave the fourth island free
    ];
  const SIZE = [25, 27, 26, 27, 27];
  const C = { active: false, ready: false, ids: IDS, time: 0, boatAt: 0 };
  let T = null,
    R = null,
    S = null,
    cam,
    sun,
    sea,
    fogMesh,
    halos,
    isles = [],
    boat,
    sail,
    gulls,
    dots,
    rt,
    blooms = [],
    shadow = null,
    P = {},
    quad,
    qcam,
    last = 0,
    pos = WIDE,
    st = null,
    warmed = false,
    way = null, // the islands of a voyage: { key, wide, mesh, tex, pts }
    sea2,
    lines;
  const v3 = (x, y, z) => new T.Vector3(x, y, z);

  // ---------- building ----------
  const M = (c, r = 0.85, m = 0, g = 0) => W.mat(c, r, m, g, 0),
    N2 = (x, y) => W.noise(x, y),
    H = (i, k = 0) => W.hash2(i * 3.71 + 0.3, k * 7.13 + 2.9);
  class Kit {
    constructor() {
      this.g = new T.Group();
    }
    put(geo, m, at = [0, 0, 0], rot = [0, 0, 0], sc = 1) {
      const o = new T.Mesh(geo, m);
      o.position.set(...at);
      o.rotation.set(...rot);
      if (Array.isArray(sc)) o.scale.set(...sc);
      else o.scale.setScalar(sc);
      this.g.add(o);
      return o;
    }
    cyl(r0, r1, h, m, at, rot, n = 14) {
      const g = new T.CylinderGeometry(r1, r0, h, n);
      g.translate(0, h / 2, 0);
      return this.put(g, m, at, rot);
    }
    ball(r, m, at, sc = 1, n = 12) {
      return this.put(new T.SphereGeometry(r, n, Math.round(n * 0.75)), m, at, [0, 0, 0], sc);
    }
    box(w, h, d, m, at, rot) {
      const g = new T.BoxGeometry(w, h, d);
      g.translate(0, h / 2, 0);
      return this.put(g, m, at, rot);
    }
    rock(r, m, at, seed) {
      const g = new T.IcosahedronGeometry(1, 2),
        p = g.attributes.position,
        v = v3(0, 0, 0);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const k = 0.72 + 0.6 * N2(v.x * 1.7 + seed * 3.3 + v.z, v.y * 1.7 + seed);
        p.setXYZ(i, v.x * k, v.y * k, v.z * k);
      }
      g.computeVertexNormals();
      return this.put(g, m, at, [H(seed) * 3, H(seed, 1) * 6, 0], r);
    }
    // me: { value: (x, z, size, lit) } for an island, which lies under snow until its lantern burns
    mesh(side, me) {
      const geo = W.merge(this.g, { flat: false });
      W.packSoon(geo);
      const o = new T.Mesh(
        geo,
        W.mergedMat(
          me
            ? { snow: 0, key: 'chartisle', uniforms: { uMe: me }, fragPars: 'uniform vec4 uMe;', frag: COLD }
            : side
              ? { snow: 0, side: 'double', key: 'chart2' }
              : { snow: 0, key: 'chart', frag: 'diffuseColor.rgb *= .86 + .28 * w3noise(vW3P.xz * 1.3 + vW3P.y);' },
        ),
      );
      o.castShadow = o.receiveShadow = true;
      return o;
    }
  }
  // Snow and cold light. The thaw starts in the middle of the island and runs out to the shore as lit goes from 0 to 1.
  const COLD = `diffuseColor.rgb *= .86 + .28 * w3noise(vW3P.xz * 1.3 + vW3P.y);
    float cold = 1. - smoothstep(0., .2, uMe.w * 2.2 - .3 - length(vW3P.xz - uMe.xy) / uMe.z + (w3noise(vW3P.xz * .4) - .5) * .4);
    diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.3, .55, .15)) * vec3(.74, .88, 1.12), cold * .6);
    w3sn = cold * smoothstep(.34, .66, vW3N.y + (w3noise(vW3P.xz * .55) - .5) * .5);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .91, 1.), w3sn * .94);`;
  const COAST = 128,
    LINKS = 40, // of a voyage, with the ways out of the harbour
    DOTS = 11;
  // Radius of the shore of island i at angle a.
  function shore(i, a) {
    const x = Math.cos(a),
      z = Math.sin(a),
      s = i * 17.3;
    return (
      SIZE[i] *
      (0.86 +
        0.34 * (N2(x * 1.4 + s + 5, z * 1.4 + s + 9) - 0.5) +
        0.2 * (N2(x * 3.6 + s + 25, z * 3.6 + s + 3) - 0.5) +
        (i === 4 ? 0.16 * (N2(x * 8 + 50, z * 8 + 50) - 0.5) : 0))
    );
  }
  // The ground: hill(x, z, u) gives the height above the beach, u = 0 at the shore to 1 far inland; paint gives a colour.
  function ground(K, i, hill, paint) {
    const rings = 60,
      seg = 150,
      P = [],
      C2 = [],
      I = [],
      c = new T.Color(),
      hs = [];
    for (let r = 0; r <= rings; r++)
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * TAU,
          Rc = shore(i, a),
          q = (r / rings) * 1.22,
          x = Math.cos(a) * Rc * q,
          z = Math.sin(a) * Rc * q,
          u = 1 - q,
          d = u * Rc;
        let y =
          d < 0
            ? d * 1.1 - 0.4
            : 0.35 + Math.min(d * 0.22, 0.7) + ss(1.2, 3.4, d) * 1.5 + hill(x, z, clamp(u), d) * ss(1, 9, d);
        hs.push([x, y, z, d]);
        P.push(x, y, z);
      }
    for (let r = 0; r < rings; r++)
      for (let s = 0; s < seg; s++) {
        const a = r * (seg + 1) + s,
          b = a + seg + 1;
        I.push(a, a + 1, b, a + 1, b + 1, b);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    const nn = g.attributes.normal;
    hs.forEach(([x, y, z, d], k) => {
      c.set(paint(x, y, z, d, nn.getY(k)));
      C2.push(c.r, c.g, c.b);
    });
    g.setAttribute('color', new T.Float32BufferAttribute(C2, 3));
    K.put(g, M(0xffffff, 0.92));
    return (x, z) => {
      const a = Math.atan2(z, x),
        Rc = shore(i, a),
        u = 1 - Math.hypot(x, z) / Rc,
        d = u * Rc;
      return (
        0.35 + Math.min(Math.max(d, 0) * 0.22, 0.7) + ss(1.2, 3.4, d) * 1.5 + hill(x, z, clamp(u), d) * ss(1, 9, d)
      );
    };
  }
  const mix = (a, b, t) => mixHex(a, b, clamp(t));
  function tree(K, x, y, z, s, kind, i) {
    if (kind === 'pine') {
      K.cyl(0.24 * s, 0.18 * s, 1.1 * s, M(0x5a3a22), [x, y - 0.2, z], undefined, 7);
      for (let k = 0; k < 3; k++)
        K.cyl(
          (1.5 - k * 0.36) * s,
          0.02,
          1.7 * s,
          M([0x24523c, 0x2d6546, 0x1d4634][(i + k) % 3], 0.95),
          [x, y + (0.6 + k * 0.95) * s, z],
          undefined,
          9,
        );
      return;
    }
    if (kind === 'bare') {
      for (let k = 0; k < 5; k++)
        K.cyl(
          0.2 * s,
          0.03,
          (1.6 + H(i, k)) * s,
          M(0x3a3244, 0.95),
          [x, y + (k ? 1.1 : 0) * s, z],
          k ? [Math.sin(k * 2.2 + i) * 0.9, 0, Math.cos(k * 2.2 + i) * 0.9] : [0, 0, 0],
          6,
        );
      return;
    }
    const g = kind === 'reed' ? [0xb9a85a, 0xa7b45e] : [0x6aa444, 0x86b84c, 0x4f8c3a, 0xc8923a];
    if (kind === 'reed') {
      for (let k = 0; k < 5; k++)
        K.cyl(
          0.1 * s,
          0.03,
          (1.4 + H(i, k)) * s,
          M(g[k % 2], 0.95),
          [x + (H(i, k + 5) - 0.5) * 1.2 * s, y - 0.1, z + (H(i, k + 9) - 0.5) * 1.2 * s],
          [(H(i, k) - 0.5) * 0.4, 0, (H(i, k + 3) - 0.5) * 0.4],
          5,
        );
      return;
    }
    K.cyl(0.26 * s, 0.2 * s, 1.3 * s, M(0x6a4426), [x, y - 0.2, z], undefined, 7);
    for (let k = 0; k < 4; k++)
      K.ball(
        (0.95 + 0.35 * H(i, k)) * s,
        M(g[(i + (k >> 1)) % 4], 0.95),
        [
          x + Math.sin(k * 2.1 + i) * 0.55 * s * (k ? 1 : 0),
          y + (1.75 + (k === 0 ? 0.6 : 0.1 * k)) * s,
          z + Math.cos(k * 2.1 + i) * 0.55 * s * (k ? 1 : 0),
        ],
        [1, 0.9, 1],
        10,
      );
  }
  function house(K, x, y, z, s, yaw, roof, wall = 0xe8d6b0) {
    const g = new T.Group();
    const q = new Kit();
    q.box(2, 1.3, 1.5, M(wall), [0, 0, 0]);
    const r = new T.CylinderGeometry(1.25, 1.25, 2.4, 3, 1);
    r.rotateZ(Math.PI / 2);
    r.rotateX(-Math.PI / 6 + Math.PI / 6);
    r.scale(1, 0.72, 0.95);
    q.put(r, M(roof, 0.8), [0, 1.62, 0]);
    q.box(0.4, 0.7, 0.1, M(0x5a3820), [0.2, 0, 0.76]);
    q.box(0.34, 0.34, 0.1, M(0xffc860, 0.4, 0, 1.6), [-0.5, 0.55, 0.76]);
    q.g.position.set(x, y, z);
    q.g.rotation.y = yaw;
    q.g.scale.setScalar(s);
    K.g.add(q.g);
    return g;
  }
  // Every keep holds a lantern: a stone shaft, a gallery and a glass room with the light in it.
  function lantern(K, x, y, z, s, stone, roof, broken) {
    const st = M(stone, 0.9),
      dk = M(shade(stone, -0.25), 0.9);
    K.cyl(2.5 * s, 1.75 * s, 8 * s, st, [x, y - 0.6, z], undefined, 18);
    K.cyl(2.9 * s, 2.7 * s, 1 * s, dk, [x, y - 0.6, z], undefined, 18);
    for (let k = 0; k < 3; k++)
      K.box(0.55 * s, 0.9 * s, 0.3 * s, M(0x3a2618, 0.6, 0, 0), [
        x + 0.3 * s,
        y + (1.2 + k * 2.2) * s,
        z + (2.3 - k * 0.24) * s,
      ]);
    K.cyl(2.5 * s, 2.7 * s, 0.7 * s, dk, [x, y + 7.2 * s, z], undefined, 18);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TAU;
      K.box(
        0.5 * s,
        0.7 * s,
        0.5 * s,
        st,
        [x + Math.sin(a) * 2.4 * s, y + 7.8 * s, z + Math.cos(a) * 2.4 * s],
        [0, a, 0],
      );
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      K.cyl(
        0.14 * s,
        0.14 * s,
        2.7 * s,
        M(0x4a3420, 0.5, 0.4),
        [x + Math.sin(a) * 1.3 * s, y + 7.8 * s, z + Math.cos(a) * 1.3 * s],
        undefined,
        6,
      );
    }
    if (!broken) {
      K.cyl(2.2 * s, 0.05, 2.5 * s, M(roof, 0.7), [x, y + 10.4 * s, z], undefined, 18);
      K.ball(0.3 * s, M(0xffd34d, 0.25, 0.7), [x, y + 13.1 * s, z]);
    }
    return v3(x, y + 9.2 * s, z);
  }
  // Scatters n things inland where the height lets them stand; skip(x, z, y) refuses a place.
  function strew(i, n, y, fn, skip) {
    for (let k = 0, q = 0; q < n && k < n * 8; k++) {
      const a = H(k, i + 2) * TAU,
        r = Math.sqrt(H(k, i + 7)) * 0.84,
        Rc = shore(i, a),
        x = Math.cos(a) * Rc * r,
        z = Math.sin(a) * Rc * r,
        h = y(x, z);
      if (skip && skip(x, z, h)) continue;
      fn(x, h, z, q++);
    }
  }

  const LAND = [
    function hearth(K) {
      const road = (x, z) => Math.abs(z - 4.6 * Math.sin(x * 0.2) - 3),
        y = ground(
          K,
          0,
          (x, z, u, d) =>
            1.6 * ss(0, 1, u) * 2 +
            5.4 * Math.exp(-((x + 3) ** 2 + (z + 7) ** 2) / 60) +
            (N2(x * 0.14 + 3, z * 0.14 + 7) - 0.4) * 2.2,
          (x, h, z, d, n) =>
            d < 1.5
              ? 0xf0dcae
              : n < 0.72
                ? mix(0xb09a7c, 0x8f7c66, N2(x, h * 2))
                : road(x, z) < 1.1
                  ? 0xe6c890
                  : mix(0x86b850, 0x5f9a3e, N2(x * 0.3 + 9, z * 0.3)),
        );
      const L = lantern(K, -3, y(-3, -7), -7, 1.05, 0xd8c6a4, 0xb84838);
      K.box(7, 1.7, 0.9, M(0xcab894), [-3, y(-3, -3.6) - 0.5, -3.4]);
      for (const s of [-1, 1]) {
        K.cyl(1, 1, 3, M(0xd8c6a4), [-3 + s * 4, y(-3 + s * 4, -3.4) - 0.6, -3.4]);
        K.cyl(1.3, 0.04, 1.6, M(0xb84838), [-3 + s * 4, y(-3 + s * 4, -3.4) + 2.4, -3.4]);
      }
      house(K, 7, y(7, -1), -1, 1.05, 0.4, 0xc05a3c);
      house(K, 10.4, y(10.4, 3.4) - 0.1, 3.4, 0.95, -0.5, 0x9c4a34);
      house(K, 4.4, y(4.4, 9.4), 9.4, 1, 0.2, 0xb8683c);
      house(K, -10, y(-10, 6.6), 6.6, 0.95, -0.3, 0xc05a3c);
      strew(
        0,
        34,
        y,
        (x, h, z, k) => tree(K, x, h, z, 1.05 + H(k, 31) * 0.6, 'round', k),
        (x, z, h) => road(x, z) < 2.4 || Math.hypot(x + 3, z + 6) < 6 || Math.hypot(x - 7, z - 1) < 5 || h < 2,
      );
      return L;
    },
    function salt(K) {
      const lag = (x, z) =>
          Math.min(
            Math.hypot((x - 6) * 0.8, z - 4) - 5.4,
            Math.hypot(x + 9, (z - 6) * 1.2) - 4.2,
            Math.hypot(x + 1, (z + 9) * 1.4) - 3.8,
          ),
        y = ground(
          K,
          1,
          (x, z, u) =>
            (lag(x, z) < 0 ? -3.4 * ss(0, 1.6, -lag(x, z)) : 0.9 * N2(x * 0.2, z * 0.2 + 5)) +
            3 * Math.exp(-((x + 10) ** 2 + (z + 6) ** 2) / 30),
          (x, h, z, d, n) =>
            d < 2
              ? 0xe8dcb4
              : lag(x, z) < 0.6
                ? 0xc8b684
                : n < 0.7
                  ? 0xa4977a
                  : mix(0x9fae58, 0x7f9c56, N2(x * 0.35 + 3, z * 0.35)),
        );
      const L = lantern(K, -10, y(-10, -6), -6, 1, 0xd8d8cc, 0x3f6a8c),
        wood = M(0x7a5638, 0.95);
      for (const [x, z, a] of [
        [3, -2.6, 0.2],
        [10.6, -3.4, -0.4],
        [13, 6, 0.7],
      ]) {
        const h = 2.7;
        for (const [p, q] of [
          [-0.9, -0.7],
          [0.9, -0.7],
          [-0.9, 0.7],
          [0.9, 0.7],
        ])
          K.cyl(0.14, 0.14, 4, wood, [x + p, h - 3, z + q], undefined, 6);
        K.box(2.9, 0.25, 2.4, wood, [x, h, z], [0, a, 0]);
        house(K, x, h + 0.2, z, 0.95, a, 0x4d7f8c, 0xd8c8a4);
      }
      for (let k = 0; k < 9; k++)
        K.box(0.9, 0.18, 1.5, wood, [4 + k * 0.98, 2.35, 0.6 - Math.sin(k * 0.5) * 0.5], [0, 0.1, (H(k) - 0.5) * 0.12]);
      strew(
        1,
        46,
        y,
        (x, h, z, k) => tree(K, x, h, z, 1 + H(k, 31) * 0.7, k % 6 ? 'reed' : 'round', k),
        (x, z, h) => lag(x, z) < 0.4 || Math.hypot(x + 10, z + 6) < 4.4 || h < 1.4,
      );
      return L;
    },
    function cinder(K) {
      const cone = (x, z) => Math.hypot(x - 4, z + 5),
        river = (x, z) => {
          const r = cone(x, z),
            a = Math.atan2(z + 5, x - 4);
          return Math.min(
            ...[0.9, 2.3, 4.6].map(
              (b) =>
                Math.abs(
                  Math.atan2(Math.sin(a - b - 0.16 * Math.sin(r * 0.5)), Math.cos(a - b - 0.16 * Math.sin(r * 0.5))),
                ) * r,
            ),
          );
        };
      const y = ground(
        K,
        2,
        (x, z, u) => {
          const r = cone(x, z);
          return (
            15.5 * Math.exp((-r * r) / 74) -
            5.8 * ss(3.3, 1.2, r) +
            1.6 * N2(x * 0.3, z * 0.3) +
            1.6 * N2(x * 0.8 + 4, z * 0.8) * ss(16, 5, r)
          );
        },
        (x, h, z, d, n) => {
          const r = cone(x, z);
          return d < 1.6
            ? 0x6a5a54
            : river(x, z) < 0.75 && r > 3 && r < 15
              ? 0xff7a1c
              : r < 3
                ? 0xffa030
                : mix(
                    mix(0x5a4a48, 0x3e3438, N2(x * 0.5, z * 0.5)),
                    0xa06a44,
                    (r > 11 ? 0.6 : 0.12) * N2(x * 0.2 + 8, z * 0.2),
                  );
        },
      );
      // lava: glowing beads run down the grooves, and the crater is full of it
      const lv = M(0xff6a14, 0.5, 0, 2.6),
        l2 = M(0xffb03a, 0.5, 0, 3.4);
      K.cyl(3.1, 3.1, 0.3, l2, [4, y(4, -5) + 1.7, -5], undefined, 24);
      for (const b of [0.9, 2.3, 4.6])
        for (let r = 3.4; r < 15; r += 0.42) {
          const a = b + 0.16 * Math.sin(r * 0.5),
            x = 4 + Math.cos(a) * r,
            z = -5 + Math.sin(a) * r,
            h = y(x, z);
          if (h < 0.9) break;
          K.ball(0.62 + 0.18 * Math.sin(r * 3), r < 7 ? l2 : lv, [x, h - 0.12, z], [1, 0.34, 1], 8);
        }
      const L = lantern(K, -11, y(-11, 7), 7, 1, 0x8a7a78, 0x9c3c24);
      house(K, -4.4, y(-4.4, 11), 11, 0.95, 0.2, 0x7a3a28, 0xb09a88);
      for (let k = 0; k < 16; k++) {
        const a = H(k, 1) * TAU,
          r = 0.6 + H(k, 2) * 0.3,
          x = Math.cos(a) * SIZE[2] * r,
          z = Math.sin(a) * SIZE[2] * r;
        K.rock(0.9 + H(k, 3) * 1.3, M(0x3a3236, 0.8), [x, y(x, z) + 0.2, z], k + 3);
      }
      strew(
        2,
        14,
        y,
        (x, h, z, k) => tree(K, x, h, z, 0.9 + H(k, 31) * 0.4, 'bare', k),
        (x, z, h) => cone(x, z) < 11 || river(x, z) < 1.6 || Math.hypot(x + 11, z - 7) < 4,
      );
      return L;
    },
    function thorn(K) {
      const r1 = (x, z) =>
          Math.min(
            Math.abs(z - 6 - 3 * Math.sin(x * 0.2)) + (x > 1 ? 9 : 0),
            Math.abs(z + 5 - 3 * Math.sin(x * 0.22 + 1)) + (x > 1 ? 9 : 0),
            Math.abs(z - 1.6 * Math.sin(x * 0.2)) + (x < 0 ? 9 : 0),
          ),
        y = ground(
          K,
          3,
          (x, z, u) => 3.4 * ss(0, 1, u) + (N2(x * 0.16 + 13, z * 0.16) - 0.3) * 4,
          (x, h, z, d, n) =>
            d < 1.3
              ? 0xc8ba8c
              : n < 0.7
                ? 0x6f6a58
                : r1(x, z) < 1
                  ? 0xb89a68
                  : mix(0x3f6a3a, 0x2f5434, N2(x * 0.4 + 9, z * 0.4)),
        );
      const L = lantern(K, 12, y(12, -5), -5, 1.05, 0xa8a890, 0x4f7a3c),
        br = M(0x4a3426, 0.95);
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU,
          x = -3 + Math.cos(a) * 16,
          z = Math.sin(a) * 14,
          h = Math.max(0.4, y(x, z)),
          g = new T.TorusGeometry(2.2 + H(k) * 1.3, 0.34, 7, 18, Math.PI * 1.05);
        K.put(g, br, [x, h - 0.4, z], [0, a + H(k, 2) * 2, 0]);
        for (let q = 0; q < 7; q++) {
          const b = (q / 6) * Math.PI,
            rr = 2.2 + H(k) * 1.3;
          K.cyl(
            0.2,
            0.01,
            0.95,
            M(0xa87a5a),
            [
              x + Math.cos(b) * rr * Math.cos(a + H(k, 2) * 2),
              h - 0.4 + Math.sin(b) * rr,
              z - Math.cos(b) * rr * Math.sin(a + H(k, 2) * 2),
            ],
            [0, q, (q % 2 ? 1 : -1) * 0.8],
            5,
          );
        }
      }
      strew(
        3,
        105,
        y,
        (x, h, z, k) => tree(K, x, h, z, 1.1 + H(k, 31) * 0.85, 'pine', k),
        (x, z, h) => r1(x, z) < 1.7 || Math.hypot(x - 12, z + 5) < 4 || h < 1.7,
      );
      return L;
    },
    function throne(K) {
      const y = ground(
        K,
        4,
        (x, z, u) => 2.4 * ss(0, 1, u) + 7 * Math.exp(-(x * x + (z + 5) ** 2) / 46) + 2.4 * N2(x * 0.4, z * 0.4),
        (x, h, z, d, n) =>
          d < 1
            ? 0x6a6480
            : n < 0.72
              ? 0x3c3650
              : Math.abs(x) < 1.3 && z > -3
                ? 0x8c84a4
                : mix(0x5a5272, 0x453e5c, N2(x * 0.4 + 9, z * 0.4)),
      );
      const st = M(0x6e6788, 0.85),
        dk = M(0x484060, 0.9),
        vi = M(0xa07aff, 0.4, 0, 2.2),
        L = lantern(K, 0, y(0, -5), -5, 1.4, 0x6a6484, 0x2a2440, true);
      for (let k = 0; k < 13; k++) {
        const a = -0.4 + (k / 12) * (Math.PI + 0.8) + Math.PI,
          r = 9 + H(k) * 5,
          x = Math.cos(a) * r,
          z = -5 + Math.sin(a) * r * 0.8,
          h = 6 + H(k, 2) * 11;
        K.put(
          new T.ConeGeometry(1.3 + H(k, 3), h, 5),
          k % 3 ? dk : st,
          [x, Math.max(0, y(x, z)) + h * 0.36, z],
          [(H(k, 4) - 0.5) * 0.4, H(k, 5) * 3, -Math.cos(a) * 0.24],
        );
      }
      for (const s of [-1, 1])
        for (let k = 0; k < 3; k++) {
          const z = 1 + k * 4.4,
            x = s * 3.4,
            h = [5, 3.2, 4.2][k] * (s > 0 ? 0.8 : 1);
          K.cyl(0.85, 0.75, h, st, [x, y(x, z) - 0.3, z], undefined, 10);
          K.box(2, 0.5, 2, dk, [x, y(x, z) - 0.3 + h, z], [0, 0.1 * k, 0]);
          K.ball(0.34, vi, [x, y(x, z) + h + 0.7, z]);
        }
      for (let k = 0; k < 9; k++) {
        const a = H(k, 7) * TAU,
          x = Math.cos(a) * 15,
          z = Math.sin(a) * 14;
        K.rock(1 + H(k, 8), dk, [x, Math.max(0.4, y(x, z)), z], k + 40);
      }
      strew(
        4,
        12,
        y,
        (x, h, z, k) => tree(K, x, h, z, 1 + H(k, 31) * 0.6, 'bare', k),
        (x, z) => Math.abs(x) < 5 || Math.hypot(x, z + 5) < 9,
      );
      return L;
    },
  ];

  // ---------- shaders ----------
  // route: the sea of a voyage. Its shores come from one field of distances instead of five coast lines.
  const SEA_FS = (route) => `${W.GLSL}
    varying vec3 vP; uniform vec4 uIs[${N}]; uniform vec4 uSt[${N}]; uniform sampler2D uCoast; uniform vec4 uBoat; uniform float uWake, uSelK; uniform vec3 uSunD; uniform vec2 uRose;
    ${route ? `uniform sampler2D uField; uniform vec4 uPick; uniform vec4 uCan[3]; float fd(vec2 p) { return texture2D(uField, p / vec2(${Route3D.FIELD.x * 2}., ${Route3D.FIELD.z * 2}.) + .5).r; }` : ''}
    float cd(int i, vec2 p) { vec2 q = p - uIs[i].xy; float a = atan(q.y, q.x) / 6.28318; return length(q) - texture2D(uCoast, vec2(a, (float(i) + .5) / ${N}.)).r * 40.; }
    float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)); }
    // One pen stroke of a wave: a shallow double arc in a cell of the chart.
    float strokes(vec2 p, float t) {
      vec2 g = p / vec2(17., 11.); g.x += mod(floor(g.y), 2.) * .5; vec2 id = floor(g), f = (fract(g) - .5) * vec2(17., 11.); float h = w3hash(id + 3.7); if (h < .42) return 0.;
      f.x -= (h - .7) * 9.; f.y -= sin(t * 1.1 + h * 40.) * .7; float s = 2.5 + 1.8 * w3hash(id + 9.), y = abs(sin(f.x / s * 1.5708 * .9)) * 1.25 - .6; float in_ = smoothstep(s * 2., s * 1.4, abs(f.x)); float w = .15 + .16 * abs(sin(f.x * .7 + h * 9.));
      float fade = .35 + .65 * smoothstep(-.4, .8, sin(t * .5 + h * 31.)); return smoothstep(w + fwidth(p.x) * 1.1, w - fwidth(p.x) * .6, abs(f.y + y)) * in_ * fade; }
    // Small flat sparks that come and go, one to a cell.
    float glint(vec2 p, float t) { vec2 g = p / vec2(3.6, 2.3), id = floor(g), f = fract(g) - .5; float h = w3hash(id + 1.3); f -= (vec2(w3hash(id + 5.1), w3hash(id + 8.7)) - .5) * .5; return smoothstep(.2, .03, length(f * vec2(1., 3.2))) * pow(max(sin(t * (.5 + h) + h * 60.), 0.), 14.); }
    void main() {
      vec2 p = vP.xz; float d = 1e3, di = 0.; vec3 pool = vec3(0.); float shade = 1., sel = 0.;
      ${
        route
          ? `d = fd(p); shade = 1. - .34 * smoothstep(3.5, -2., fd(p - vec2(3.4, 1.5)));
        vec2 v = p - uPick.xy; float near = smoothstep(uPick.z * 1.9, uPick.z * 1.5, length(v)) * uPick.w; sel = near * (exp(-pow((d - 2.9 - .35 * sin(uTime * 2.2)) * 1.9, 2.)) + .3 * exp(-pow((d - 3.) * .5, 2.)));
        for (int i = 0; i < 3; i++) { vec2 o = p - uCan[i].xy; float r = length(o); sel += uCan[i].w * .42 * smoothstep(uCan[i].z * 1.9, uCan[i].z * 1.5, r) * exp(-pow((d - 1.6 - 3.4 * fract(uTime * .45)) * 1.8, 2.)) * (1. - fract(uTime * .45)); pool += uCan[i].w * vec3(1., .56, .2) * .3 * exp(-r * r / 420.); }`
          : `for (int i = 0; i < ${N}; i++) { float q = cd(i, p); if (q < d) { d = q; di = float(i); }
        float so = cd(i, p - vec2(5.5, 2.4)); shade *= 1. - .34 * smoothstep(5., -3., so) * uSt[i].x; 
        vec2 v = p - uIs[i].xy; float r = length(v), lit = uSt[i].y;
        pool += lit * vec3(1., .56, .2) * (.5 * exp(-r * r / 1500.) + .9 * pow(max(cos(atan(v.y, v.x) - uTime * .32 - float(i) * 1.7), 0.), 90.) * exp(-r * .013) * smoothstep(12., 34., r));
        sel += uSt[i].z * (exp(-pow((q - 5.4 - .5 * sin(uTime * 2.2)) * 1.5, 2.)) + .25 * exp(-pow((q - 5.4) * .35, 2.))); }`
      }
      float n = w3noise(p * .05 + uTime * .03), n2 = w3noise(p * .16 - uTime * .05), n3 = w3noise(p * .55 + vec2(uTime * .3, -uTime * .16));
      vec3 deep = vec3(.012, .075, .125), mid = vec3(.03, .2, .25), near_ = vec3(.14, .5, .47);
      vec3 c = mix(deep, mid, smoothstep(.2, .8, n * .7 + n2 * .3)); c = mix(c, mid * 1.3, smoothstep(26., 6., d)); c = mix(c, near_, smoothstep(7.5, .4, d + (n2 - .5) * 3.));
      // evening light lies on the far left of the sea
      float ev = smoothstep(30., -150., p.y + p.x * .55); c = mix(c, vec3(.62, .3, .2), ev * .5); c += vec3(1., .5, .22) * ev * .32 * smoothstep(.52, .8, w3noise(p * vec2(.07, .4) + vec2(uTime * .08, uTime * .3)));
      c *= shade;
      // ink: rings round every shore, wave strokes, the lines of the compass
      float w = fwidth(d), k = d + (n3 - .5) * .7, ring = 0.; for (int j = 0; j < 4; j++) { float fj = float(j), at = 1.6 + fj * 2.1 + fj * fj * .35 + .45 * sin(uTime * .8 - fj * 1.1); ring += smoothstep(.17 + w, .1, abs(k - at)) * (1. - fj * .22) * (.55 + .45 * step(.3, w3noise(p * .3 + fj * 7.))); }
      vec3 ink = vec3(1., .93, .78); c = mix(c, ink * .85, clamp(ring, 0., 1.) * .5);
      c = mix(c, ink * .7, strokes(p, uTime) * .3 * smoothstep(12., 20., d));
      vec2 q = p - uRose; float rr = length(q), an = atan(q.y, q.x), rays = abs(sin(an * 8.)) * rr / 8.; float rl = smoothstep(.2 + fwidth(rays), .06, rays) * smoothstep(15., 24., rr) * smoothstep(230., 60., rr); c = mix(c, vec3(1., .75, .36), rl * .13);
      // the rose itself, drawn in gold
      if (rr < 17.) { float aa = fwidth(rr) + .04, g = smoothstep(.26 + aa, .14, abs(rr - 14.2)) + smoothstep(.16 + aa, .08, abs(rr - 12.9)); g += step(.5, fract(an / 6.28318 * 36.)) * step(12.9, rr) * step(rr, 14.2) * .7;
        for (int j = 0; j < 2; j++) { float o = float(j) * .7854, a = mod(an + o + .7854, 1.5708) - .7854, len = j == 0 ? 12.4 : 8.; vec2 s = vec2(cos(a), abs(sin(a))) * rr; float e = s.y - (len - s.x) * .2; float in_ = smoothstep(.12, -.12, e) * step(s.x, len); float half_ = step(0., sin(mod(an + o + .7854, 1.5708) - .7854)); g = max(g, in_ * (.35 + .65 * half_) * (j == 0 ? 1. : .6)); }
        c = mix(c, vec3(1., .7, .3), clamp(g, 0., 1.) * .55); }
      // glints, the light of the lanterns, the boat's wake
      c += vec3(1., .78, .5) * glint(p, uTime) * (.35 + .5 * n + 1.1 * ev) * smoothstep(1., 5., d); c += pool * (.55 + .6 * n3); c += vec3(1., .72, .25) * sel * .9;
      vec2 b = p - uBoat.xy, bd = uBoat.zw; float bk = -dot(b, bd), bl = abs(dot(b, vec2(-bd.y, bd.x))); if (bk > -2.) { float v = exp(-pow((bl - .5 - max(bk, 0.) * .24) * (2.4 / (1. + bk * .08)), 2.)) * exp(-max(bk, 0.) * .07) * smoothstep(-2., 1., bk); v += exp(-bl * bl * 2.) * exp(-max(bk, 0.) * .16) * smoothstep(0., 2., bk) * .6 * n3; c += vec3(.8, .92, .9) * v * uWake * (.55 + .7 * n3); }
      gl_FragColor = vec4(c, 1.);
    }`;
  const FOG_VS = `attribute vec4 aP; attribute vec4 aQ; uniform float uFog[${N}]; uniform vec4 uIs[${N}]; uniform float uTime; varying vec2 vU; varying vec4 vF;
    void main(){ int i = int(aQ.x + .5); float k = uFog[i], h = aQ.z, out_ = (1. - k); vec3 c = vec3(uIs[i].x, 0., uIs[i].y) + aP.xyz * (1. + out_ * 1.5); c.y += out_ * 10. + sin(uTime * .3 + h * 20.) * .8; c.x += sin(uTime * .12 + h * 40.) * 2.6 + out_ * 14.; c.z += cos(uTime * .1 + h * 30.) * 1.6;
      vec4 v = viewMatrix * vec4(c, 1.); float a = h * 6.28 + uTime * .03 * (h - .5); vec2 q = position.xy; vU = uv; q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q; v.xy += q * aP.w * (1. + out_ * .6); vF = vec4(smoothstep(0., .9, k), h, q.y, aQ.w); gl_Position = projectionMatrix * v; vec4 near_ = projectionMatrix * vec4(v.xy, v.z + 24., 1.); gl_Position.z = near_.z / near_.w * gl_Position.w; }`; // held in front of the sea, which would cut it
  const FOG_FS =
    () => `${W.GLSL} varying vec2 vU; varying vec4 vF; void main(){ vec2 q = vU * 2. - 1.; float r = dot(q, q); float n = w3fbm(vU * 3.4 + vF.y * 31. + uTime * .03); float a = smoothstep(1., .1, r + (n - .5) * 1.5) * vF.x; if (a < .004) discard;
      float l = clamp(.52 + vF.z * .5 + (n - .5) * .9 + vF.w * .3, 0., 1.); vec3 c = mix(vec3(.2, .19, .36), vec3(.98, .74, .62), l); c = mix(c, vec3(1.1, .95, .84), smoothstep(.8, 1., l)); gl_FragColor = vec4(c * .82, a * .62); }`;
  const MIST = `float mist(vec2 u, float k){ vec2 a = (u - .5) * vec2(uAsp, 1.); vec2 s = uDir * uTime * .05; float n = w3fbm(a * 2.6 + s + vec2(uTime * .06, 0.)) * .65 + w3fbm(a * 6.2 - s * 2. + 9.) * .35; float r = length(a) / (.5 * length(vec2(uAsp, 1.))); return smoothstep(0., .42, k * 1.75 - .42 - (1. - r) * .55 + (n - .5) * .95 * (1. - k * .4)); }`;

  function init() {
    T = W.T;
    R = W.renderer;
    S = new T.Scene();
    S.background = new T.Color(0x0a2a3c);
    S.environment = W.scene.environment;
    S.environmentIntensity = 0.55;
    cam = new T.PerspectiveCamera(26, 1.6, 20, 2000);
    C.cam = cam;
    // The same kinds of light as the world, so its shader programs fit.
    W.scene.traverse((o) => {
      if (!o.isLight) return;
      let l;
      if (o.isHemisphereLight) l = new T.HemisphereLight(0xb8b6f2, 0x5a5074, 0.95);
      else if (o.isDirectionalLight) {
        l = new T.DirectionalLight(o.castShadow ? 0xffc48a : 0x9fb8ff, o.castShadow ? 3.9 : 0.8);
        if (o.castShadow) {
          sun = l;
          l.castShadow = true;
          l.shadow.mapSize.set(3072, 3072);
          l.shadow.bias = -0.0008;
          l.shadow.normalBias = 0.35;
          l.shadow.radius = 1.5;
          Object.assign(l.shadow.camera, { left: -190, right: 190, top: 150, bottom: -150, near: 50, far: 900 });
          W.leanShadow((shadow = l.shadow));
        } else l.position.set(300, 260, -500);
      } else l = new T.PointLight(0xffffff, 0, 100);
      S.add(l);
      if (l.target) S.add(l.target);
    });
    if (sun) sun.position.set(-260, 210, 150);
    const U = (P.u = {
      ...W.uniforms,
      uIs: { value: IDS.map((_, i) => new T.Vector4(WIDE[i][0], WIDE[i][1], SIZE[i], i)) },
      uSt: { value: IDS.map(() => new T.Vector4(1, 0, 0, 0)) },
      uCoast: { value: null },
      uBoat: { value: new T.Vector4(0, 0, 1, 0) },
      uWake: { value: 0 },
      uRose: { value: new T.Vector2(-20, -70) },
      uFog: { value: IDS.map(() => 0) },
      uSunD: { value: v3(-0.7, 0.55, 0.4).normalize() },
    });
    const cd = new Float32Array(COAST * N * 4);
    for (let i = 0; i < N; i++)
      for (let k = 0; k < COAST; k++) cd[(i * COAST + k) * 4] = shore(i, (k / COAST) * TAU) / 40;
    U.uCoast.value = new T.DataTexture(cd, COAST, N, T.RGBAFormat, T.FloatType);
    U.uCoast.value.wrapS = T.RepeatWrapping;
    U.uCoast.value.needsUpdate = true;
    sea = new T.Mesh(
      new T.PlaneGeometry(1400, 1100).rotateX(-Math.PI / 2),
      new T.ShaderMaterial({
        uniforms: U,
        vertexShader:
          'varying vec3 vP; void main(){ vP = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }',
        fragmentShader: SEA_FS(),
      }),
    );
    sea.frustumCulled = false;
    S.add(sea);
    Object.assign(U, {
      uField: { value: null },
      uPick: { value: new T.Vector4(0, 0, 1, 0) },
      uCan: { value: [0, 1, 2].map(() => new T.Vector4(0, 0, 1, 0)) },
    });
    sea2 = new T.Mesh(sea.geometry, sea.material.clone());
    sea2.material.uniforms = U;
    sea2.material.fragmentShader = SEA_FS(true);
    sea2.frustumCulled = sea2.visible = false;
    S.add(sea2);
    isles = LAND.map((fn, i) => {
      const K = new Kit(),
        L = fn(K),
        g = new T.Group(),
        me = { value: new T.Vector4(0, 0, SIZE[i], 0) };
      g.add(K.mesh(false, me));
      g.userData = { lamp: L, k: 1, lit: 0, me: me.value };
      const f = new Kit();
      f.ball(1, M(0xffb84a, 0.3, 0, 3.2), [0, 0, 0], [1.1, 1.5, 1.1], 16);
      const m = f.mesh();
      m.castShadow = false;
      m.position.copy(L);
      g.add(m);
      g.userData.flame = m;
      S.add(g);
      return g;
    });
    // fog: soft discs that always face the viewer, sorted once from back to front
    {
      const n = 34,
        q = [];
      for (let i = 0; i < N; i++)
        for (let k = 0; k < n; k++) {
          const a = H(k, i + 50) * TAU,
            r = Math.sqrt(H(k, i + 60)) * SIZE[i] * 1.02,
            y = 1 + H(k, i + 70) * 13 * (1 - r / SIZE[i] / 1.4);
          q.push([Math.cos(a) * r, y, Math.sin(a) * r, 10 + H(k, i + 80) * 8, i, 0, H(k, i + 90), y / 14]);
        }
      q.sort((a, b) => a[2] - b[2]);
      const g = new T.InstancedBufferGeometry(),
        b = new T.PlaneGeometry(2, 2);
      g.index = b.index;
      g.setAttribute('position', b.attributes.position);
      g.setAttribute('uv', b.attributes.uv);
      g.setAttribute('aP', new T.InstancedBufferAttribute(new Float32Array(q.flatMap((o) => o.slice(0, 4))), 4));
      g.setAttribute('aQ', new T.InstancedBufferAttribute(new Float32Array(q.flatMap((o) => o.slice(4))), 4));
      g.instanceCount = q.length;
      fogMesh = new T.Mesh(
        g,
        new T.ShaderMaterial({
          uniforms: U,
          transparent: true,
          depthWrite: false,
          vertexShader: FOG_VS,
          fragmentShader: FOG_FS(),
        }),
      );
      fogMesh.frustumCulled = false;
      fogMesh.renderOrder = 5;
      S.add(fogMesh);
    }
    halos = isles.map((g, i) => {
      const m = new T.Mesh(
        new T.PlaneGeometry(2, 2),
        new T.ShaderMaterial({
          uniforms: { uA: { value: 0 }, uC: { value: new T.Color(1, 0.5, 0.16) }, uTime: W.uniforms.uTime },
          transparent: true,
          depthWrite: false,
          depthTest: false,
          blending: T.AdditiveBlending,
          vertexShader:
            'varying vec2 vU; void main(){ vU = position.xy; vec4 v = modelViewMatrix * vec4(0., 0., 0., 1.); v.xy += position.xy * 15.; gl_Position = projectionMatrix * v; }',
          fragmentShader:
            'varying vec2 vU; uniform float uA, uTime; uniform vec3 uC; void main(){ float r = length(vU), a = atan(vU.y, vU.x); float g = exp(-r * r * 26.) * 1.4 + exp(-r * 5.) * .55 * (.85 + .15 * sin(a * 6. + uTime * .5)); gl_FragColor = vec4(uC * g * smoothstep(1., .6, r) * uA, 1.); }',
        }),
      );
      m.renderOrder = 8;
      m.position.copy(g.userData.lamp);
      g.add(m);
      return m;
    });
    // the boat
    {
      const K = new Kit(),
        wd = M(0x8a5630, 0.7),
        rim = M(0xd8a868, 0.6),
        h = new T.SphereGeometry(1, 28, 18),
        p = h.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i);
        const u = x;
        if (y > 0) y = 0;
        const nar = 1 - 0.5 * Math.pow(Math.abs(u), 3);
        p.setXYZ(i, x * 4.4, y * 1.9 + Math.pow(Math.abs(u), 2.4) * 1.1 + 1, z * 1.7 * nar);
      }
      h.computeVertexNormals();
      K.put(h, wd);
      for (const s of [-1, 1])
        for (let k = 0; k < 9; k++) {
          const a = -0.95 + (k / 8) * 1.9;
          K.box(
            1.05,
            0.28,
            0.24,
            rim,
            [
              a * 4.15,
              1 + Math.pow(Math.abs(a), 2.4) * 1.1,
              s * 1.68 * Math.sqrt(Math.max(0, 1 - a * a)) * (1 - 0.5 * Math.pow(Math.abs(a), 3)),
            ],
            [0, s * a * 0.35, a * 0.4],
          );
        }
      K.cyl(0.2, 0.12, 9.6, M(0x6a4428), [0.5, 0.6, 0], undefined, 8);
      K.box(0.2, 0.2, 0.2, rim, [0.5, 10, 0]);
      K.cyl(0.1, 0.1, 5.4, M(0x6a4428), [0.4, 2.4, 0], [0, 0, 1.45], 6);
      K.ball(0.42, M(0xffc04a, 0.3, 0, 3.4), [4.6, 2.9, 0]);
      K.cyl(0.08, 0.08, 1.4, M(0x4a3420), [4.4, 1.5, 0], undefined, 6);
      const s1 = new T.PlaneGeometry(1, 1, 14, 14),
        q = s1.attributes.position,
        col = [];
      for (let i = 0; i < q.count; i++) {
        const u = q.getX(i) + 0.5,
          v = q.getY(i) + 0.5,
          w = 5 * (1 - v * 0.96),
          x = 0.4 - u * w,
          y = 2.6 + v * 6.9 + u * 0.5 * (1 - v);
        q.setXYZ(i, x, y, Math.sin(u * Math.PI) * Math.sin(v * Math.PI * 0.9 + 0.2) * 1.5);
        const e = Math.hypot((x + 1.7) * 0.9, y - 4.9);
        const g = e < 0.95 ? [1, 0.55, 0.12] : u > 0.9 || v < 0.06 ? [0.75, 0.3, 0.18] : [1, 0.93, 0.8];
        col.push(...g);
      }
      s1.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      s1.computeVertexNormals();
      const F = new Kit();
      F.put(s1, M(0xffffff, 0.9, 0, 0.12));
      const jib = new T.BufferGeometry();
      jib.setAttribute('position', new T.Float32BufferAttribute([0.7, 9, 0, 4.7, 2.4, 0, 0.8, 2.8, 0.8], 3));
      jib.computeVertexNormals();
      F.put(jib, M(0xf4e4c4, 0.9, 0, 0.12));
      F.put(new T.PlaneGeometry(1.7, 0.5), M(0xe8542c, 0.8, 0, 0.2), [-0.4, 10, 0]);
      boat = new T.Group();
      boat.add(K.mesh());
      sail = F.mesh(true);
      boat.add(sail);
      boat.scale.setScalar(1.18);
      S.add(boat);
    }
    // the route: dots of gold between the islands
    {
      const g = new T.CircleGeometry(0.72, 14).rotateX(-Math.PI / 2),
        n = 16 * (N - 1);
      dots = new T.InstancedMesh(g, new T.MeshBasicMaterial({ transparent: true, depthWrite: false }), n);
      dots.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      dots.frustumCulled = false;
      dots.renderOrder = 1;
      S.add(dots);
      lines = new T.InstancedMesh(new T.CircleGeometry(0.85, 12).rotateX(-Math.PI / 2), dots.material, LINKS * DOTS);
      lines.instanceColor = new T.InstancedBufferAttribute(new Float32Array(LINKS * DOTS * 3), 3);
      lines.frustumCulled = lines.visible = false;
      lines.renderOrder = 1;
      S.add(lines);
    }
    {
      const g = new T.BufferGeometry(),
        v = [],
        f = [];
      for (let i = 0; i < 9; i++)
        for (const s of [-1, 1]) {
          v.push(0, 0, 0.5, 0, 0, -0.5, s * 2.1, 0, -0.5);
          f.push(i, 0, i, 0, i, s);
        }
      g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
      g.setAttribute('aF', new T.Float32BufferAttribute(f, 2));
      gulls = new T.Mesh(
        g,
        new T.ShaderMaterial({
          side: T.DoubleSide,
          uniforms: { uTime: W.uniforms.uTime },
          vertexShader:
            'attribute vec2 aF; uniform float uTime; varying float vS; void main(){ float i = aF.x, a = uTime * (.16 + .02 * i) + i * 2.1, r = 26. + 9. * sin(i * 5.); vec3 c = vec3(cos(a) * r + (i < 5. ? -50. : 58.), 30. + 5. * sin(i * 3. + uTime * .4), sin(a) * r * .8 + (i < 5. ? 6. : -30.)); float fl = sin(uTime * (5. + i * .4) + i) * smoothstep(-.3, .5, sin(uTime * .7 + i * 2.)); vec3 q = position; q.y += abs(aF.y) * fl * 1.1; float h = -a; q.xz = mat2(cos(h), sin(h), -sin(h), cos(h)) * q.xz; vS = .75 + .25 * fl; gl_Position = projectionMatrix * viewMatrix * vec4(c + q, 1.); }',
          fragmentShader: 'varying float vS; void main(){ gl_FragColor = vec4(vec3(1.05, .96, .88) * vS, 1.); }',
        }),
      );
      gulls.frustumCulled = false;
      S.add(gulls);
    }
    // picture: glow, film curve, grade; and the mist
    quad = new T.Mesh(new T.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    qcam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const pass = (fs, u, o = {}) =>
        new T.ShaderMaterial({
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
          fragmentShader: fs,
          uniforms: u,
          depthTest: false,
          depthWrite: false,
          ...o,
        }),
      v2 = () => ({ value: new T.Vector2() }),
      tx = () => ({ value: null });
    P.down = pass(
      'varying vec2 vUv; uniform sampler2D tS; uniform vec2 uPx; uniform float uFirst; void main(){ vec3 c = vec3(0.); for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { float w = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); vec3 s = min(texture2D(tS, vUv + vec2(x, y) * uPx * 1.2).rgb, 12.); if (uFirst > .5) { float l = max(s.r, max(s.g, s.b)); s *= smoothstep(.8, 1.8, l) / (1. + .1 * l); } c += s * w; } gl_FragColor = vec4(c / 16., 1.); }',
      { tS: tx(), uPx: v2(), uFirst: { value: 0 } },
    );
    P.up = pass(
      'varying vec2 vUv; uniform sampler2D tS; uniform vec2 uPx; void main(){ vec3 c = vec3(0.); for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) c += texture2D(tS, vUv + vec2(x, y) * uPx * 1.4).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(c / 16. * .85, 1.); }',
      { tS: tx(), uPx: v2() },
      { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true },
    );
    const mu = { ...W.uniforms, uK: { value: 0 }, uAsp: { value: 1.6 }, uDir: { value: new T.Vector2(1, 0.4) } };
    P.mu = mu;
    P.out = pass(
      `varying vec2 vUv; uniform sampler2D tS, tB; uniform float uAsp, uFade; ${W.GLSL}
      vec3 tone(vec3 x){ return pow(clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.), vec3(1. / 2.2)); }
      void main(){ vec3 c = texture2D(tS, vUv).rgb + texture2D(tB, vUv).rgb * .2; vec2 a = (vUv - .5) * vec2(uAsp, 1.); c = tone(c * 1.02); float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, 1.12); c = mix(c, c * vec3(1.05, .99, .92), l); float vg = smoothstep(.45, 1.15, length(a) / (.5 * length(vec2(uAsp, 1.))) ); c *= 1. - .42 * vg; float gr = w3noise(vUv * vec2(uAsp, 1.) * 420.) - .5; c += gr * .022; gl_FragColor = vec4(c * uFade, 1.); }`,
      { ...W.uniforms, tS: tx(), tB: tx(), uAsp: mu.uAsp, uFade: { value: 1 } },
    );
    P.mist = pass(
      `varying vec2 vUv; uniform float uK, uAsp; uniform vec2 uDir; ${W.GLSL} ${MIST} void main(){ float m = mist(vUv, uK); vec2 a = (vUv - .5) * vec2(uAsp, 1.); float n = w3fbm(a * 3.1 + uDir * uTime * .07 + 3.), l = clamp(.5 + (vUv.y - .5) * .5 - a.x * .16 + (n - .5) * 1.1, 0., 1.); vec3 c = mix(vec3(.56, .52, .69), vec3(.99, .87, .78), l); gl_FragColor = vec4(c, m); }`,
      mu,
      { transparent: true },
    );
    C.ready = true;
  }
  // The chart's own pictures take 250 MB on an iPad, so they go as soon as the chart is closed.
  function release() {
    for (const r of [rt, ...blooms]) if (r) r.dispose();
    rt = null;
    blooms = [];
  }
  function targets(w, h) {
    if (rt && rt.width === w && rt.height === h) return;
    release();
    rt = new T.WebGLRenderTarget(w, h, {
      // no transparency is read back from it, so 32 bits of light a point do
      type: T.UnsignedInt101111Type,
      format: T.RGBFormat,
      samples: 4,
      resolveDepthBuffer: false,
    });
    blooms = [2, 4, 8, 16, 32].map(
      (k) =>
        new T.WebGLRenderTarget(Math.max(2, (w / k) | 0), Math.max(2, (h / k) | 0), {
          type: T.HalfFloatType,
          depthBuffer: false,
        }),
    );
  }
  const draw = (m, to) => {
    quad.material = m;
    R.setRenderTarget(to);
    R.render(quad, qcam);
  };

  // ---------- state ----------
  const spot = (i) => (st.way ? (i < 0 ? Route3D.home(st.wide) : way.pts[i]) : [pos[i][0], pos[i][1], SIZE[i]]),
    berth = ([x, z, r]) => v3(x + r * 0.45, 0, z + r * 1.05);
  const dock = (i) =>
      st.way ? berth(spot(i)) : v3(pos[i][0] + (i === 4 ? -1 : 1) * SIZE[i] * 0.55, 0, pos[i][1] + SIZE[i] * 1.12),
    curveOf = (a, b) => {
      const A = dock(a),
        B = dock(b),
        d = B.clone().sub(A),
        n = v3(-d.z, 0, d.x).normalize(),
        k = d.length() * 0.2 * (st.way ? 0.6 : b > a ? 1 : -1);
      return new T.CubicBezierCurve3(
        A,
        A.clone()
          .addScaledVector(d, 0.25)
          .addScaledVector(n, k)
          .add(v3(0, 0, st.way ? 3 : 8)),
        A.clone()
          .addScaledVector(d, 0.72)
          .addScaledVector(n, -k * 0.4)
          .add(v3(0, 0, st.way ? 4 : 10)),
        B,
      );
    };
  // The islands of a voyage. Built behind the mist when the chart opens, and again when a tablet is turned.
  function chartWay(wide) {
    const o = st.way,
      key = [o.seed, o.level, wide].join();
    if (!way || way.key !== key) {
      if (way) {
        S.remove(way.mesh);
        way.mesh.geometry.dispose();
        way.tex.dispose();
      }
      const of = {};
      for (const q of o.stops) of[q.step] = (of[q.step] || 0) + 1;
      const pts = o.stops.map((q) => [...Route3D.place(q, of[q.step], o.seed, wide), q.id]),
        mesh = Route3D.mesh({ T, Kit, M, H, tree, house, mix }, o.stops, pts);
      way = { key, pts, mesh, tex: Route3D.field(T, pts) };
      S.add(mesh);
    }
    P.u.uField.value = way.tex;
    const m = new T.Object3D(),
      all = (st.links = [...o.stops.filter((q) => !q.step).map((q) => [-1, q.id]), ...o.links]);
    let n = 0;
    for (const [a, b] of all) {
      // from shore to shore
      const A = spot(a),
        B = spot(b),
        len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1,
        ux = (B[0] - A[0]) / len,
        uz = (B[1] - A[1]) / len,
        from = a < 0 ? 2 : A[2] + 2.2,
        to = len - B[2] - 2.2;
      for (let k = 0; k < DOTS; k++) {
        const u = k / (DOTS - 1),
          d = from + (to - from) * u,
          w = Math.sin(u * Math.PI) * (((a * 7 + b * 3) % 5) - 2) * 0.7;
        m.position.set(A[0] + ux * d - uz * w, 0.3, A[1] + uz * d + ux * w);
        m.updateMatrix();
        lines.setMatrixAt(n++, m.matrix);
      }
    }
    lines.count = n;
    lines.instanceMatrix.needsUpdate = true;
  }
  function layout() {
    const wide = innerWidth / innerHeight > 1.12,
      was = pos,
      route = !!st.way,
      turned = st.wide !== undefined && st.wide !== wide;
    for (const o of [sea, dots, fogMesh, ...isles]) o.visible = !route;
    for (const o of [sea2, lines]) o.visible = route;
    if (way) way.mesh.visible = route;
    boat.scale.setScalar(route ? 0.86 : 1.18);
    pos = wide ? WIDE : TALL;
    st.wide = wide;
    isles.forEach((g, i) => {
      g.position.set(pos[i][0], 0, pos[i][1]);
      g.rotation.y = 0;
      P.u.uIs.value[i].set(pos[i][0], pos[i][1], SIZE[i], i);
    });
    if (route) {
      chartWay(wide);
      P.u.uRose.value.set(...(wide ? [104, -84] : [78, 104]));
      if (turned || !st.boat) {
        st.boat = dock(C.boatAt);
        st.dir = wide ? v3(1, 0, 0) : v3(0, 0, -1);
      }
      if (st.sail) st.sail.c = curveOf(st.sail.from, st.sail.to);
      return;
    }
    P.u.uRose.value.set(...(wide ? [-14, -72] : [30, 8]));
    if (!wide) P.u.uRose.value.set(90, 118); // clear of the second island's name
    const o = new T.Object3D();
    let n = 0;
    for (let i = 0; i < N - 1; i++) {
      const c = curveOf(i, i + 1);
      for (let k = 0; k < 16; k++) {
        c.getPointAt((k + 1) / 17, o.position);
        o.position.y = 0.3;
        o.updateMatrix();
        dots.setMatrixAt(n++, o.matrix);
      }
    }
    dots.instanceMatrix.needsUpdate = true;
    if (was !== pos || !st.boat) {
      st.boat = dock(C.boatAt);
      st.dir = v3(1, 0, 0);
    }
    if (st.sail) st.sail.c = curveOf(st.sail.from, st.sail.to);
  }
  C.open = (o) => {
    st = {
      is: o.islands || [],
      way: o.route || null,
      sel: o.sel || 0,
      inset: o.inset || { right: 0, bottom: 0 },
      t: 0,
      dive: null,
      cam: null,
      boat: null,
      px: 0,
      py: 0,
      sail: null,
    };
    C.boatAt = o.at === undefined ? st.sel : o.at;
    C.active = true;
    globalThis.UI3?.rest?.();
    last = 0;
    if (C.ready) {
      layout();
      st.is.forEach((q, i) => {
        P.u.uFog.value[i] = q.open ? 0 : 1;
        isles[i].userData.lit = q.lit ? 1 : 0;
      });
    }
  };
  C.close = () => {
    C.active = false;
    st = null;
  };
  C.update = (list) => {
    if (st) st.is = list;
  };
  C.way = (o) => {
    if (st && st.way) Object.assign(st.way, o);
  };
  C.inset = (i) => {
    if (st) st.inset = i;
  };
  C.select = (i) => {
    if (st) st.sel = i;
  };
  C.point = (x, y) => {
    if (st) {
      st.px = x;
      st.py = y;
    }
  };
  C.reveal = (i) => {
    if (st && st.is[i]) st.is[i].open = true;
  };
  C.sail = (i) =>
    new Promise((ok) => {
      if (!st || !C.ready || (i === C.boatAt && !st.sail)) {
        ok();
        return;
      }
      if (st.sail) st.sail.ok();
      const from = C.boatAt;
      C.boatAt = i;
      const c = curveOf(from, i),
        A = c.v0;
      if (st.boat && st.boat.distanceTo(A) > 1) {
        c.v0 = st.boat.clone();
        c.v1 = st.boat.clone().addScaledVector(st.dir, 16);
      }
      const ms = clamp(c.getLength() * 15, 900, 2300);
      st.sail = { c, t: 0, ms, from, to: i, ok };
      setTimeout(ok, ms + 80);
    });
  C.dive = (i, ms = 1150) =>
    new Promise((ok) => {
      if (!st || !C.ready) {
        ok();
        return;
      }
      st.dive = { i, t: 0, ms };
      setTimeout(() => C.mist(1, ms * 0.5), ms * 0.42);
      setTimeout(ok, ms);
    });
  // Page position of island i: middle of its shore, and its radius in px.
  C.screen = (i) => {
    if (!st || !C.ready || !st.cam) return null;
    const w = innerWidth,
      h = innerHeight,
      [x, z, r] = spot(i),
      p = v3(x, 1, z + r * 0.9).project(cam),
      q = v3(x + r, 1, z).project(cam),
      c = v3(x, 1, z).project(cam);
    return {
      x: ((p.x + 1) / 2) * w,
      y: ((1 - p.y) / 2) * h,
      cx: ((c.x + 1) / 2) * w,
      cy: ((1 - c.y) / 2) * h,
      r: (Math.abs(q.x - c.x) / 2) * w,
    };
  };
  // Mist: k 0..1 in ms. It runs on the clock of the frames, but the promise keeps real time, so nothing waits for a slow start.
  const mst = { k: 0, from: 0, to: 0, t: 0, ms: 1 };
  C.mist = (k, ms = 600) => {
    Object.assign(mst, { from: mst.k, to: k, t: 0, ms: Math.max(1, ms) });
    return new Promise((ok) => setTimeout(ok, ms));
  };
  C.mistNow = (k) => {
    mst.k = mst.from = mst.to = k;
  };
  function overlay(dt) {
    if (mst.k !== mst.to) {
      mst.t += Math.min(dt, 0.05) * 1000;
      const u = clamp(mst.t / mst.ms);
      mst.k = u >= 1 ? mst.to : lerp(mst.from, mst.to, u * u * (3 - 2 * u));
    }
    if (mst.k <= 0.001 || !C.ready) return;
    P.mu.uK.value = mst.k;
    P.mu.uAsp.value = innerWidth / innerHeight;
    const a = R.autoClear;
    R.autoClear = false;
    draw(P.mist, null);
    R.autoClear = a;
  }
  W.overlay = overlay;

  // The lines of a voyage: gold where the ship has been, running light where it can go now, faint where it could go later, almost
  // gone where it can never get to again.
  function stepWay(dt, col) {
    const o = st.way,
      at = o.path.length ? o.path[o.path.length - 1] : -1,
      been = new Set([-1, ...o.path]),
      later = new Set(o.open);
    for (const [a, b] of st.links) if (later.has(a)) later.add(b); // links are in the order of the steps
    let n = 0;
    for (const [a, b] of st.links) {
      const gone = been.has(a) && been.has(b) && (a < 0 || o.path[o.path.indexOf(a) + 1] === b),
        now = a === at && o.open.includes(b),
        far = later.has(a);
      for (let k = 0; k < DOTS; k++) {
        const p = gone
          ? 0.85
          : now
            ? 0.6 + 0.75 * Math.pow(Math.max(0, Math.sin(st.t * 2.4 - k * 0.5)), 5)
            : far
              ? 0.55
              : 0.14;
        col.setRGB(1 * p, (gone || now ? 0.72 : 0.86) * p, (gone || now ? 0.32 : 0.74) * p);
        lines.instanceColor.setXYZ(n++, col.r, col.g, col.b);
      }
    }
    lines.instanceColor.needsUpdate = true;
    const u = P.u,
      s = st.sel >= 0 ? spot(st.sel) : [0, 0, 1];
    st.lit = damp(st.lit || 0, st.sel >= 0 && !st.dive ? 1 : 0, 7, dt);
    u.uPick.value.set(s[0], s[1], s[2], st.lit);
    for (let i = 0; i < 3; i++) {
      const p = o.open[i] === undefined ? null : spot(o.open[i]);
      u.uCan.value[i].set(p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : 1, p && !st.dive ? 1 : 0);
    }
  }
  function step(dt) {
    st.t += dt;
    const u = P.u,
      w = innerWidth,
      h = innerHeight,
      asp = w / h;
    if (asp > 1.12 !== st.wide) layout();
    st.is.forEach((q, i) => {
      const g = isles[i],
        fog = u.uFog.value,
        d = g.userData;
      fog[i] = damp(fog[i], q.open ? 0 : 1, 1.1, dt);
      if (fog[i] < 0.002) fog[i] = 0;
      d.lit = damp(d.lit, q.lit ? 1 : 0, 1.6, dt);
      d.sel = damp(d.sel || 0, i === st.sel && !st.dive ? 1 : 0, 7, dt);
      u.uSt.value[i].set(1, d.lit, d.sel, 0);
      d.me.set(pos[i][0], pos[i][1], SIZE[i], d.lit);
      const fl = 0.9 + 0.1 * Math.sin(st.t * 9 + i) * Math.sin(st.t * 5.3 + i * 2);
      d.flame.scale.setScalar(Math.max(0.001, d.lit * fl));
      halos[i].material.uniforms.uA.value = d.lit * fl * 1.3 + (i === 4 ? (1 - fog[i]) * (1 - d.lit) * 0.45 : 0);
      if (i === 4)
        halos[i].material.uniforms.uC.value.setRGB(lerp(0.5, 1, d.lit), lerp(0.28, 0.5, d.lit), lerp(1, 0.16, d.lit));
      g.visible = fog[i] < 0.995 || i === st.sel || true;
    });
    let n = 0;
    const col = P.c || (P.c = new T.Color());
    if (st.way) stepWay(dt, col);
    for (let i = 0; i < N - 1 && !st.way; i++)
      for (let k = 0; k < 16; k++) {
        const on = st.is[i + 1] && st.is[i + 1].open;
        const p = on ? 0.55 + 0.6 * Math.pow(Math.max(0, Math.sin(st.t * 1.6 - k * 0.42)), 6) : 0.16;
        col.setRGB(1 * p, 0.72 * p, 0.32 * p);
        dots.instanceColor.setXYZ(n++, col.r, col.g, col.b);
      }
    if (!st.way) dots.instanceColor.needsUpdate = true;
    // boat
    const s = st.sail;
    let speed = 0;
    if (s) {
      s.t += dt * 1000;
      const q = clamp(s.t / s.ms),
        e = q * q * (3 - 2 * q);
      s.c.getPoint(e, st.boat);
      const d = s.c.getTangent(Math.min(0.999, e));
      speed = Math.sin(q * Math.PI);
      st.dir.lerp(d.setY(0).normalize(), 1 - Math.exp(-dt * 7)).normalize();
      if (q >= 1) {
        st.sail = null;
        s.ok();
      }
    }
    st.wake = damp(st.wake || 0, speed, 4, dt);
    boat.position.copy(st.boat);
    boat.position.y = -0.35 + 0.35 * Math.sin(st.t * 1.4);
    boat.rotation.set(
      0.05 * Math.sin(st.t * 1.1) + 0.12 * st.wake,
      Math.atan2(-st.dir.z, st.dir.x),
      0.05 * Math.sin(st.t * 1.7),
      'YXZ',
    );
    sail.scale.z = 0.75 + 0.5 * st.wake + 0.06 * Math.sin(st.t * 2.3);
    u.uBoat.value.set(st.boat.x, st.boat.z, st.dir.x, st.dir.z);
    u.uWake.value = st.wake;
    // camera: the whole chart in the part of the window the card leaves free
    const ins = st.inset,
      ux = 1 - ins.right / w,
      top = ins.top || 0, // the bar over an upright chart
      uy = 1 - (ins.bottom + top) / h,
      tan = Math.tan((cam.fov * Math.PI) / 360),
      ex = st.way ? (st.wide ? 123 : 82) : st.wide ? 128 : 74,
      ez = st.way ? (st.wide ? 88 : 122) : st.wide ? 86 : 128,
      pit = st.wide ? 0.86 : 0.98;
    let dist = Math.max(ex / (tan * asp * ux), (ez * Math.sin(pit)) / (tan * uy * 0.92)),
      az = 0,
      p = pit,
      tx = 3,
      tz = st.wide ? 2 : 2,
      ty = 0;
    const sel = spot(st.sel);
    tx += (sel[0] - tx) * 0.05;
    tz += (sel[1] - tz) * 0.05;
    const open = 1 - Math.pow(1 - clamp(st.t / 1.6), 3);
    dist *= lerp(1.35, 1, open);
    let off = 1;
    if (st.dive) {
      const d = st.dive;
      d.t += dt * 1000;
      const q = clamp(d.t / d.ms),
        e = q * q * q * (q * (6 * q - 15) + 10),
        I = spot(d.i);
      tx = lerp(tx, I[0], ss(0, 0.6, q));
      tz = lerp(tz, I[1], ss(0, 0.6, q));
      ty = 4 * e;
      dist = lerp(dist, st.way ? 48 : 90, e);
      p = lerp(p, 0.55, e);
      az = lerp(0, Math.PI / 4, e * 0.8);
      off = 1 - e;
    }
    const c = st.cam || (st.cam = { yaw: 0, pit: 0 });
    c.yaw = damp(c.yaw, st.px * 0.05, 3, dt);
    c.pit = damp(c.pit, st.py * 0.03, 3, dt);
    az += c.yaw + 0.012 * Math.sin(st.t * 0.21);
    p += c.pit + 0.008 * Math.sin(st.t * 0.17);
    cam.aspect = asp;
    cam.position.set(
      tx + Math.sin(az) * Math.cos(p) * dist,
      ty + Math.sin(p) * dist,
      tz + Math.cos(az) * Math.cos(p) * dist,
    );
    cam.lookAt(tx, ty, tz);
    cam.near = Math.max(5, dist * 0.2);
    cam.far = dist * 4;
    cam.setViewOffset(w, h, (ins.right / 2) * off, ((ins.bottom - top) / 2) * off, w, h);
    cam.updateMatrixWorld();
  }
  function render() {
    const now = performance.now(),
      dt = Math.min(0.05, (now - (last || now)) / 1000),
      U = W.uniforms,
      keep = ['uSnow', 'uCloud', 'uWet', 'uTurn'].map((k) => U[k].value),
      s2 = U.uTurnSnow.value,
      sx = s2.x,
      sy = s2.y;
    last = now;
    U.uTime.value += dt;
    // Pictures in the page (busts3d.js) and nothing else of the interface.
    const ui = W.modules.find((m) => m.name === 'ui3d');
    if (ui && !ui.dead && W.shown && Object.values(UI3.cells).some((c) => c.on && c.page))
      ui.frame(W, W.game, U.uTime.value, dt);
    U.uSnow.value = 0;
    U.uCloud.value = 0;
    U.uWet.value = 0;
    U.uTurn.value = 9;
    s2.set(0, 0);
    try {
      step(dt);
      const w = R.domElement.width,
        h = R.domElement.height;
      targets(w, h);
      R.setRenderTarget(rt);
      R.render(S, cam);
      let src = rt;
      for (const [i, b] of blooms.entries()) {
        P.down.uniforms.tS.value = src.texture;
        P.down.uniforms.uPx.value.set(1 / src.width, 1 / src.height);
        P.down.uniforms.uFirst.value = i ? 0 : 1;
        draw(P.down, b);
        src = b;
      }
      const a = R.autoClear;
      R.autoClear = false;
      for (let i = blooms.length - 1; i > 0; i--) {
        P.up.uniforms.tS.value = blooms[i].texture;
        P.up.uniforms.uPx.value.set(1 / blooms[i].width, 1 / blooms[i].height);
        draw(P.up, blooms[i - 1]);
      }
      R.autoClear = a;
      P.out.uniforms.tS.value = rt.texture;
      P.out.uniforms.tB.value = blooms[0].texture;
      P.mu.uAsp.value = innerWidth / innerHeight;
      draw(P.out, null);
    } finally {
      ['uSnow', 'uCloud', 'uWet', 'uTurn'].forEach((k, i) => {
        U[k].value = keep[i];
      });
      s2.set(sx, sy);
    }
    C.time = U.uTime.value;
    overlay(dt);
  }
  // Compiles the shaders while the title is on screen, so opening the chart does not stop the picture.
  C.warm = () => {
    if (!C.ready || warmed || C.active) return;
    warmed = true;
    st = { is: IDS.map(() => ({ open: true, lit: true })), sel: 0, inset: { right: 0, bottom: 0 }, t: 9, px: 0, py: 0 };
    layout();
    step(0);
    st = null;
    try {
      const o = R.compileAsync ? R.compileAsync(S, cam) : null;
      if (o && o.catch) o.catch(() => {});
    } catch (e) {
      /* the first frame compiles it */
    }
  };
  W.takeover = () => {
    if (C.freeze) {
      C.freeze();
      return true;
    }
    if (!C.active || !C.ready || !W.shown) return false;
    try {
      render();
    } catch (e) {
      console.error('Chart3D', e);
      C.active = false;
      C.dead = true;
    }
    return true;
  };
  W.register('chart3d', {
    init() {
      try {
        init();
      } catch (e) {
        console.error('Chart3D: off', e);
        C.dead = true;
      }
    },
    restore() {
      if (shadow) W.leanShadow(shadow);
      if (S) S.environment = W.scene.environment;
    },
    frame() {
      if (rt && !C.active) release(); // the world is back on the screen
    },
  });
  return C;
})();
