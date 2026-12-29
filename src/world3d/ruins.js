// World 3D: the three old buildings of an island (rules in src/rules/ruins.js). Each has three models: fallen in, repaired
// and improved. A repair takes the stones from the ground up: every piece drops into its place, the lowest first.
//   W3.RUIN_POSTS, W3.RUIN_POST_H   the corner stones of the plot (tile units, height), where birds sit
// Models are centred on the tile; the camera sees their +x, +z and top sides. What moves is a mesh of its own (PARTS).
// Smoke, sparks and the dust of a repair are a part of fx.js (toolkit K).
'use strict';

W3.RUIN_POSTS = [
  [0.05, 0.05],
  [0.95, 0.05],
  [0.05, 0.95],
  [0.95, 0.95],
];
W3.RUIN_POST_H = 8.6;

(() => {
  let W, T, U;
  const TAU = Math.PI * 2,
    SIZE = 1.14, // the models are built a little small for their tile
    GROW_S = 1.7; // seconds a repair takes
  const uGrow = { uGrow: { value: 9 } };

  // ---------- building kit ----------
  let n = 0,
    M = null;
  const rnd = () => W.hash2(++n * 1.37, 7.7),
    jit = (a) => (rnd() - 0.5) * a,
    pick = (l) => l[Math.floor(rnd() * l.length) % l.length];
  // Stone, slate and cloth of each island.
  const LOOK = {
    hearthrock: { st: [0xcdbb98, 0xc2ae8c, 0xd8c8a6, 0xb8a588], roof: [0x40598a, 0x4d6a9a, 0x384f7c], cloth: 0xc84a3a },
    saltmarsh: { st: [0xd8d2c0, 0xc8c4b4, 0xe4dcc8, 0xbab8aa], roof: [0x2c8c88, 0x3a9c96, 0x24787a], cloth: 0xe0a040 },
    cinderpeak: { st: [0x8c7a74, 0x7c6c6a, 0x9a8880, 0x70605e], roof: [0x9c2c20, 0xac3c2a, 0x86241c], cloth: 0xe8963a },
    thornwood: { st: [0xa8ac90, 0x989c84, 0xb8bca0, 0x8a9078], roof: [0x3c7838, 0x4a8842, 0x32682f], cloth: 0x9a4aa0 },
    throne: { st: [0xc0bad0, 0xb0aac4, 0xd0cae0, 0xa29cb8], roof: [0x54409c, 0x644eac, 0x483686], cloth: 0x4a78d0 },
  };
  function mats() {
    const L = LOOK[W.biome] || LOOK.hearthrock,
      m = (c, ...a) => W.mat(c, ...a),
      dark = (c) => new T.Color(c).multiplyScalar(0.55).getHex();
    return {
      st: L.st.map((c) => m(c, 0.92)),
      core: m(dark(L.st[1]), 1),
      moss: m(0x66803e, 1),
      trim: m(new T.Color(L.st[2]).lerp(new T.Color(0xffffff), 0.35).getHex(), 0.85),
      roof: L.roof.map((c) => m(c, 0.55)),
      cloth: m(L.cloth, 0.9, 0, 0, 0.3),
      white: m(0xf0e6d2, 0.9, 0, 0.04, 0.3),
      wood: [0x7a4c2a, 0x8f5c34, 0x6b4226].map((c) => m(c, 0.88)),
      old: [0x5c4a3c, 0x6a5646].map((c) => m(c, 1)),
      gold: m(0xf0b840, 0.28, 1, 0.12, 0.3),
      iron: m(0x3a3a44, 0.45, 0.75, 0, 0.4),
      brass: m(0xc88c3c, 0.35, 0.9, 0.05, 0.3),
      warm: m(0xffa040, 0.6, 0, 2.3, 0),
      fire: m(0xff6a18, 0.8, 0, 3, 0),
      magic: m(0x9a5cff, 0.25, 0, 1.7, 0),
      black: m(0x2a2022, 1, 0, 0, 0),
      rock: [0x6c6472, 0x7a7080, 0x5e5664].map((c) => m(c, 0.95)),
      green: m(0x4c7a34, 0.95),
      bloom: m(0xe05a6a, 0.8),
      sack: m(0xd8c49a, 1),
    };
  }
  function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  }
  const box = (w, h, d) => new T.BoxGeometry(w, h, d),
    cyl = (a, b, h, k = 10) => new T.CylinderGeometry(a, b, h, k),
    ball = (r, d = 1) => new T.IcosahedronGeometry(r, d);
  // A stone with its edges broken: a box whose top is a little smaller.
  function block(w, h, d) {
    const b = Math.min(0.45, h * 0.2, w * 0.2, d * 0.2),
      g = new T.BoxGeometry(w, h, d, 1, 3, 1),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (Math.abs(y) > h * 0.4) {
        p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * b);
        p.setZ(i, p.getZ(i) - Math.sign(p.getZ(i)) * b);
      } else p.setY(i, Math.sign(y) * (h / 2 - b));
    }
    g.computeVertexNormals();
    return g;
  }
  const beam = (g, a, b, w, mat) => {
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      m = add(g, box(w, d.length(), w), mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return m;
  };
  const fallen = (g, k, r0, r1) => {
    for (let i = 0; i < k; i++) {
      const a = rnd() * TAU,
        r = r0 + rnd() * (r1 - r0),
        s = 1.6 + rnd() * 2.2;
      add(
        g,
        block(s * 1.4, s, s),
        pick(M.st),
        Math.cos(a) * r,
        s * 0.32,
        Math.sin(a) * r,
        jit(0.7),
        rnd() * 6,
        jit(0.7),
      );
    }
  };
  const tufts = (g, k, r0, r1) => {
    for (let i = 0; i < k; i++) {
      const a = rnd() * TAU,
        r = r0 + rnd() * (r1 - r0);
      add(
        g,
        new T.ConeGeometry(0.9 + rnd(), 2.4 + rnd() * 2.4, 5),
        M.green,
        Math.cos(a) * r,
        1,
        Math.sin(a) * r,
        jit(0.5),
        0,
        jit(0.5),
      );
    }
  };
  // The plot: flagstones with grass between them and four corner stones.
  function plot(g, lvl) {
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        if (Math.abs(i) + Math.abs(j) === 4 || (!lvl && rnd() < 0.3)) continue;
        add(
          g,
          block(5.4 + jit(0.6), 1.5, 5.4 + jit(0.6)),
          pick(M.st),
          i * 5.9,
          0.1 + jit(lvl ? 0.2 : 0.8),
          j * 5.9,
          lvl ? 0 : jit(0.12),
          jit(0.12),
          lvl ? 0 : jit(0.12),
        );
      }
    for (const [x, y] of W3.RUIN_POSTS) {
      const a = ((x - 0.5) * U) / SIZE,
        b = ((y - 0.5) * U) / SIZE;
      add(g, block(3, 6.8, 3), pick(M.st), a, 3, b, lvl ? 0 : jit(0.12), jit(0.5), lvl ? 0 : jit(0.12));
      add(g, block(3.9, 1.3, 3.9), lvl > 1 ? M.gold : M.trim, a, 6.9, b);
    }
    if (!lvl) tufts(g, 9, 5, 15);
  }
  // Four walls of coursed stone. top(face, u) is the height there (u -1..1 along the face); intact walls leave out what the
  // camera cannot see and have a core that closes the gaps. holes: [face, u0, u1, y0, y1] in units along the face.
  function walls(g, x, z, w, d, y0, top, { open = false, holes = [] } = {}) {
    const H = 3.2;
    for (let f = 0; f < 4; f++) {
      if (!open && f > 1) continue;
      const len = f % 2 ? w : d,
        k = Math.max(2, Math.round(len / 4.4)),
        bl = len / k;
      for (let row = 0; ; row++) {
        const y = y0 + row * H;
        let any = false;
        for (let i = 0; i <= k; i++) {
          const half = row % 2 && (i === 0 || i === k),
            u =
              row % 2
                ? i === 0
                  ? -len / 2 + bl / 4
                  : i === k
                    ? len / 2 - bl / 4
                    : -len / 2 + i * bl
                : -len / 2 + (i + 0.5) * bl;
          if (!(row % 2) && i === k) continue;
          if (y + H * 0.6 > top(f, (u / len) * 2)) continue;
          any = true;
          if (holes.some((h) => h[0] === f && u > h[1] && u < h[2] && y + H / 2 > h[3] && y + H / 2 < h[4])) continue;
          const s = f < 2 ? 1 : -1,
            L = (half ? bl / 2 : bl) - 0.25;
          const t = 2.2 + jit(0.5);
          if (f % 2) add(g, block(L, H - 0.2, t), pick(M.st), x + u, y + H / 2, z + s * (d / 2 - 0.9));
          else add(g, block(t, H - 0.2, L), pick(M.st), x + s * (w / 2 - 0.9), y + H / 2, z + u);
        }
        if (!any) break;
      }
    }
    if (!open) {
      const h = top(0, 0) - y0;
      add(g, box(w - 1.5, h, d - 1.5), M.core, x, y0 + h / 2, z);
    }
  }
  // A round wall of stones, tapering from r0 to r1.
  function round(g, x, z, r0, r1, y0, h, top = null) {
    const H = 3.2,
      rows = Math.round(h / H),
      k = Math.round((TAU * r0) / 4.4);
    for (let i = 0; i < rows; i++) {
      const r = r0 + ((r1 - r0) * i) / rows;
      for (let j = 0; j < k; j++) {
        const a = ((j + (i % 2) * 0.5) / k) * TAU;
        if (top ? (i + 0.7) * H > top(a) : Math.cos(a - Math.PI / 4) < -0.6) continue;
        add(
          g,
          block(2, h / rows - 0.2, (TAU * r) / k - 0.25),
          pick(M.st),
          x + Math.cos(a) * (r - 0.8),
          y0 + (i + 0.5) * (h / rows),
          z + Math.sin(a) * (r - 0.8),
          0,
          -a,
        );
      }
    }
    if (!top) add(g, cyl(r1 - 0.9, r0 - 0.9, h, 16), M.core, x, y0 + h / 2, z);
  }
  // A pitched roof with its ridge along x (or z), laid in rows of slates.
  function gable(g, x, z, w, d, y, h, alongZ = false) {
    const q = new T.Group();
    q.position.set(x, y, z);
    if (alongZ) q.rotation.y = -Math.PI / 2;
    g.add(q);
    const L = (alongZ ? d : w) + 2.4,
      half = (alongZ ? w : d) / 2 + 1.5,
      slope = Math.hypot(half, h),
      a = Math.atan2(h, half),
      rows = Math.max(3, Math.round(slope / 2.6)),
      k = Math.round(L / 3);
    for (const s of [-1, 1])
      for (let i = 0; i < rows; i++)
        for (let j = 0; j < k; j++) {
          const t = (i + 0.5) / rows;
          add(
            q,
            box(L / k - 0.12, 0.7, slope / rows + 0.9),
            pick(M.roof),
            -L / 2 + ((j + 0.5) * L) / k,
            h * t + 0.45,
            s * half * (1 - t),
            s * (a + 0.09),
          );
        }
    // the triangular ends
    const sh = new T.Shape([new T.Vector2(-half + 1.4, 0), new T.Vector2(half - 1.4, 0), new T.Vector2(0, h - 0.6)]),
      end = new T.ExtrudeGeometry(sh, { depth: L - 3, bevelEnabled: false });
    add(q, end, M.st[1], -(L - 3) / 2, 0, 0, 0, Math.PI / 2);
    add(q, box(L + 0.6, 1.2, 1.4), M.trim, 0, h + 0.7, 0);
  }
  // A pointed round roof in overlapping rings.
  function cone(g, x, z, r, y, h, k = 12, set = M.roof) {
    const rows = Math.max(3, Math.round(h / 2.8)),
      at = (t) => r * Math.pow(1 - t, 1.15);
    for (let i = 0; i < rows; i++)
      add(
        g,
        cyl(at((i + 1) / rows) + 0.1, at(i / rows) + 0.5, h / rows + 0.3, k),
        set[i % set.length],
        x,
        y + ((i + 0.5) * h) / rows,
        z,
        0,
        k > 4 ? i * 0.26 : Math.PI / 4,
      );
    add(g, ball(1.1), M.gold, x, y + h + 0.8, z);
  }
  // A lit window or a door on face 0 (+x) or 1 (+z).
  function opening(g, f, a, u, y, w, h, door = false) {
    const q = new T.Group();
    q.position.set(f ? u : a, y, f ? a : u);
    if (f) q.rotation.y = -Math.PI / 2;
    g.add(q);
    add(q, box(0.7, h, w), door ? M.wood[2] : M.warm, 0, h / 2, 0);
    for (const s of [-1, 1]) add(q, block(1.5, h + 0.6, 1.1), M.trim, 0.1, h / 2, s * (w / 2 + 0.4));
    add(q, block(1.7, 1.2, w + 2.4), M.trim, 0.2, h + 0.5, 0);
    if (door) {
      for (const k of [0.25, 0.7]) add(q, box(0.4, 0.5, w), M.iron, 0.4, h * k, 0);
      add(q, block(2.6, 1, w + 2), M.trim, 1.2, 0.2, 0);
    } else {
      add(q, box(0.4, h, 0.35), M.black, 0.35, h / 2, 0);
      add(q, box(0.4, 0.35, w), M.black, 0.35, h / 2, 0);
      add(q, block(1.9, 0.8, w + 1.8), M.trim, 0.3, -0.3, 0);
    }
  }
  const banner = (g, x, y, z, ry) => {
    add(g, box(0.4, 0.5, 5), M.wood[0], x, y, z, 0, ry);
    add(g, box(0.25, 8, 4), M.cloth, x, y - 4.2, z, 0, ry);
    add(g, box(0.35, 1, 4.1), M.gold, x, y - 7.2, z, 0, ry);
  };
  const lamp = (g, x, z, h = 9) => {
    add(g, cyl(0.35, 0.5, h, 6), M.iron, x, h / 2, z);
    add(g, ball(1.25), M.warm, x, h + 0.8, z);
    add(g, cyl(0.2, 1.4, 1, 6), M.iron, x, h + 2, z);
  };
  const flowers = (g, x, z, w, d) => {
    add(g, block(w, 1.6, d), M.wood[1], x, 1.3, z);
    for (let i = 0; i < 9; i++)
      add(g, ball(0.75 + rnd() * 0.4, 0), i % 3 ? M.bloom : M.green, x + jit(w - 1), 2.5 + rnd(), z + jit(d - 1));
  };
  const barrel = (g, x, z) => {
    add(g, cyl(1.6, 1.6, 4, 9), M.wood[1], x, 2.6, z);
    for (const y of [1.6, 3.6]) add(g, cyl(1.72, 1.72, 0.4, 9), M.iron, x, y, z);
  };

  // ---------- the buildings: MODEL[kind](g, level) ----------
  const MODEL = {
    mill(g, L) {
      if (!L) {
        round(g, 0, 0, 10, 9, 0.6, 24, (a) => 8 + 7 * Math.sin(a * 1 + 3.6) + 3 * Math.sin(a * 5));
        const s = add(g, cyl(5, 5, 2.2, 14), M.st[3], 7, 1.6, 9, 0.35);
        s.rotation.z = 0.2;
        add(g, cyl(1, 1, 2.4, 8), M.black, 7.1, 1.8, 9.2, 0.35, 0, 0.2);
        beam(g, [-6, 3, 13], [13, 1.6, 11.5], 0.9, M.old[0]);
        for (let i = 0; i < 6; i++) beam(g, [0.5 + i * 2.1, 2.4, 10], [0.9 + i * 2.1, 2.1, 14.6], 0.45, M.old[1]);
        beam(g, [-3, 0, -2], [3, 17, 2], 1.2, M.old[0]);
        fallen(g, 9, 9, 14);
        return;
      }
      round(g, 0, 0, 10, 7.4, 0.6, 33);
      add(g, cyl(8.6, 8, 1.6, 16), M.trim, 0, 34, 0);
      cone(g, 0, 0, 8.6, 34.8, 13);
      opening(g, 1, 9.2, 0, 0.8, 4.6, 7.6, true);
      opening(g, 0, 8.5, 0.5, 11, 2.6, 4);
      opening(g, 1, 7.9, 0, 20, 2.2, 3.4);
      for (const [x, z] of [
        [9.5, 9.5],
        [11.4, 7],
      ])
        add(g, ball(1.9), M.sack, x, 2.2, z).scale.y = 1.25;
      if (L > 1) {
        // a gallery round the tower, more sacks, a lamp
        add(g, cyl(12.4, 11.4, 1.1, 18), M.wood[1], 0, 15.4, 0);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU;
          add(g, box(0.5, 3.4, 0.5), M.wood[0], Math.cos(a) * 11.8, 17.4, Math.sin(a) * 11.8);
          if (i % 2)
            beam(
              g,
              [Math.cos(a) * 8.6, 9.6, Math.sin(a) * 8.6],
              [Math.cos(a) * 11.4, 15, Math.sin(a) * 11.4],
              0.7,
              M.wood[2],
            );
        }
        add(g, new T.TorusGeometry(11.8, 0.35, 5, 28), M.gold, 0, 19.1, 0, Math.PI / 2);
        add(g, ball(1.9), M.sack, 10.6, 5, 8.6);
        lamp(g, -9.5, 12.5);
        flowers(g, 12.8, -3, 3, 8);
      }
    },
    mine(g, L) {
      // a crag with a timbered mouth toward +z; the cart runs on its rails (PARTS)
      for (const [x, y, z, r] of [
        [-4, 7, -5, 11],
        [6, 5, -6, 9],
        [-9, 3, 2, 6],
        [9, 3, 2, 5.4],
        [1, 13, -7, 7],
      ]) {
        const geo = ball(r, 1),
          p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const k =
            0.8 +
            0.36 * W.hash2(Math.round(p.getX(i) * 9) + r, Math.round(p.getY(i) * 9) + Math.round(p.getZ(i) * 9) * 3);
          p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
        }
        geo.computeVertexNormals();
        add(g, geo, pick(M.rock), x, y, z);
      }
      const seam = (k) => {
        for (let i = 0; i < k; i++) {
          const a = 0.1 + rnd() * 1.7;
          add(
            g,
            ball(0.7 + rnd() * 0.7, 0),
            M.gold,
            -1 + Math.cos(a) * (9 + rnd() * 4),
            4 + rnd() * 11,
            -4 + Math.sin(a) * (5 + rnd() * 3),
          );
        }
      };
      add(g, box(8, 9.4, 3), M.black, 0, 5, 3.4);
      if (!L) {
        beam(g, [-4.6, 0, 6], [-5.4, 10, 6], 1.5, M.old[0]);
        beam(g, [4.8, 0, 6], [3.6, 6, 7], 1.5, M.old[1]);
        beam(g, [-6, 10, 6], [6.6, 4, 8], 1.5, M.old[0]);
        beam(g, [-3, 0, 9], [2.6, 7.6, 5], 1, M.old[1]);
        for (let i = 0; i < 8; i++)
          add(g, ball(1.6 + rnd() * 1.6, 0), pick(M.rock), jit(9), 1.4 + rnd() * 2, 6 + jit(5));
        const c = add(g, box(6, 4, 4.4), M.old[1], 8.4, 2.4, 10.6, 0, 0.5, 1.2);
        add(c, cyl(1.4, 1.4, 0.7, 8), M.iron, -2, -2.4, 2.2, Math.PI / 2);
        seam(4);
        return;
      }
      for (const s of [-1, 1]) add(g, block(1.9, 11, 1.9), M.wood[0], s * 5, 5.6, 6);
      add(g, block(14, 2, 2.4), M.wood[1], 0, 11.8, 6);
      add(g, block(4, 2.6, 0.8), M.gold, 0, 12, 7.4);
      for (const s of [-1, 1]) add(g, box(0.5, 0.6, 12), M.iron, s * 2, 1.3, 10);
      for (let i = 0; i < 5; i++) add(g, box(6, 0.6, 1.1), M.wood[2], 0, 0.95, 5.6 + i * 2.4);
      lamp(g, 7.6, 9, 7);
      seam(9);
      barrel(g, -8, 10.5);
      if (L > 1) {
        // a headframe over the shaft, and a heap of ore
        for (const [x, z] of [
          [-5, -11],
          [6, -11],
          [-5, 0],
          [6, 0],
        ])
          beam(g, [x, 6, z], [x * 0.35 + 0.4, 31, -5.5 + (z + 5.5) * 0.3], 1.4, M.wood[0]);
        for (const y of [17, 24]) {
          const k = 1 - (y - 6) / 38;
          for (const s of [-1, 1]) {
            add(g, box(11 * k, 0.9, 0.9), M.wood[1], 0.5, y, -5.5 + s * 5.5 * k);
            add(g, box(0.9, 0.9, 11 * k), M.wood[1], 0.5 + s * 5.5 * k, y, -5.5);
          }
        }
        add(g, block(8, 1.4, 7), M.roof[0], 0.5, 37.4, -5.5);
        for (let i = 0; i < 16; i++)
          add(g, ball(1 + rnd() * 0.8, 0), M.gold, 10 + jit(5), 1.4 + rnd() * 2.4, 11 + jit(4));
      }
    },
    forge(g, L) {
      const chimney = (h, w) => {
        walls(g, -7, -7, w, w, 0.6, () => h);
        add(g, block(w + 1.6, 1.6, w + 1.6), M.trim, -7, h + 0.4, -7);
        add(g, box(w - 2.4, 0.6, w - 2.4), M.fire, -7, h + 1.2, -7);
      };
      const anvil = (x, y, z, tip) => {
        const q = new T.Group();
        q.position.set(x, y, z);
        q.rotation.z = tip;
        g.add(q);
        add(q, block(3, 2.2, 2.4), M.iron, 0, 1, 0);
        add(q, block(5.6, 1.8, 2.6), M.iron, 0, 3, 0);
        add(q, new T.ConeGeometry(1.1, 3, 7), M.iron, 4, 3.1, 0, 0, 0, -Math.PI / 2);
      };
      if (!L) {
        walls(
          g,
          -1,
          -1,
          24,
          22,
          0.6,
          (f, u) =>
            [5 + 3 * Math.sin(u * 5), 3.6 + 3 * Math.cos(u * 4), 9 + 5 * Math.sin(u * 3 + 1), 12 + 4 * Math.sin(u * 4)][
              f
            ],
          { open: true },
        );
        walls(g, -7, -7, 8, 8, 0.6, (f, u) => 17 + 4 * Math.sin(u * 3 + f), { open: true });
        anvil(4, 1, 5, 0.9);
        beam(g, [-9, 11, 3], [9, 2, 6], 1.3, M.old[0]);
        beam(g, [-2, 13, -9], [6, 1, 3], 1.3, M.old[1]);
        fallen(g, 8, 6, 13);
        return;
      }
      walls(g, -4, -8.4, 19, 9, 0.6, () => 15); // the back room; in front of it an open hall on posts
      for (const [x, z] of [
        [9.4, 9.6],
        [-11.4, 9.6],
        [9.4, -8],
      ])
        add(g, block(1.9, 15, 1.9), M.wood[0], x, 8, z);
      add(g, block(24, 1.8, 1.8), M.wood[1], -1, 15.6, 9.6);
      add(g, block(1.8, 1.8, 20), M.wood[1], 9.4, 15.6, 0);
      // the roof stays short in front, so the fire can be seen
      gable(g, -1, -4.4, 21, 14, 16, 9);
      chimney(L > 1 ? 36 : 30, L > 1 ? 9 : 7.6);
      add(g, block(8, 5, 5), M.st[3], -4, 3, 0);
      add(g, box(6, 1.2, 3.4), M.fire, -4, 5.8, 0.2);
      add(g, block(2, 6, 1), M.fire, -4, 5, -3.6);
      anvil(4.4, 2.6, 7.4, 0);
      add(g, cyl(2.2, 2.6, 2.6, 9), M.wood[2], 4.4, 1.6, 7.4);
      barrel(g, -10, 12.6);
      if (L > 1) {
        banner(g, 10.6, 14.4, 2.4, 0);
        // finished swords in a rack, a gilded sign, a second fire
        add(g, block(1, 1, 8), M.wood[1], 12.4, 6, -7);
        for (let i = 0; i < 4; i++) {
          add(g, box(0.4, 8, 0.9), M.trim, 12.4, 5.6, -10 + i * 2);
          add(g, box(0.6, 0.5, 2), M.gold, 12.4, 8, -10 + i * 2);
        }
        add(g, cyl(2.8, 2.8, 0.7, 14), M.gold, -1, 13, 11.2, Math.PI / 2);
        add(g, block(5, 4, 4), M.st[2], -10.4, 2.6, 5);
        add(g, box(3.6, 1, 2.8), M.fire, -10.4, 5, 5);
      }
    },
    watch(g, L) {
      if (!L) {
        walls(g, 0, 0, 17, 17, 0.6, (f, u) => [9 - 6 * u, 10 + 7 * Math.sin(u * 2.4), 19 + 5 * u, 22 - 7 * u][f], {
          open: true,
        });
        beam(g, [-6, 20, -6], [7, 3, 8], 1.3, M.old[0]);
        beam(g, [6, 12, -7], [-2, 1, 6], 1.2, M.old[1]);
        for (let i = 0; i < 5; i++)
          add(
            g,
            block(4.6, 1, 2.4),
            M.old[i % 2],
            3 + i * 1.4,
            1.2 + i * 0.3,
            11.4 + jit(2),
            jit(0.4),
            rnd() * 2,
            jit(0.4),
          );
        fallen(g, 9, 10, 14);
        return;
      }
      const h = L > 1 ? 42 : 38;
      walls(g, 0, 0, 15, 15, 0.6, () => 7);
      add(g, block(16.4, 1.4, 16.4), M.trim, 0, 7.4, 0);
      walls(g, 0, 0, 12.4, 12.4, 8, () => h);
      opening(g, 1, 7.6, 0, 0.8, 4, 6, true);
      opening(g, 0, 6.3, 0, 14, 2.2, 4.4);
      opening(g, 1, 6.3, 0, 23, 2.2, 4.4);
      opening(g, 0, 6.3, 0, 29, 2.2, 4.4);
      // the lookout: a deck on brackets with a rail and a roof on four posts
      for (const [x, z] of [
        [1, 0],
        [0, 1],
      ])
        for (const u of [-4.4, 4.4])
          beam(g, [x * 6 + z * u, h - 6, z * 6 + x * u], [x * 10 + z * u, h, z * 10 + x * u], 1.1, M.wood[2]);
      add(g, block(21, 1.6, 21), M.wood[1], 0, h + 0.8, 0);
      for (const s of [-1, 1]) {
        add(g, box(20, 0.8, 0.8), M.wood[0], 0, h + 5, s * 9.6);
        add(g, box(0.8, 0.8, 20), M.wood[0], s * 9.6, h + 5, 0);
        for (const t of [-1, 1]) add(g, block(1.4, 12, 1.4), M.wood[0], s * 9, h + 7, t * 9);
        for (const u of [-5, 0, 5]) {
          add(g, box(0.6, 4, 0.6), M.wood[0], u, h + 3, s * 9.6);
          add(g, box(0.6, 4, 0.6), M.wood[0], s * 9.6, h + 3, u);
        }
      }
      cone(g, 0, 0, 14.5, h + 13, 11, 4);
      if (L > 1) {
        banner(g, 6.9, h - 9, 0, 0);
        banner(g, 0, h - 14, 6.9, Math.PI / 2);
        lamp(g, 12, 12, 9);
        flowers(g, -8, 12.8, 9, 3);
        add(g, cyl(1.2, 1.4, 4, 8), M.iron, 0, h + 3.4, 0);
      }
    },
    shrine(g, L) {
      const pillar = (x, z, h, broken) => {
        add(g, block(4.4, 1.6, 4.4), M.trim, x, 3, z);
        for (let i = 0; i * 3.4 < h; i++)
          add(
            g,
            cyl(1.45, 1.55, 3.2, 10),
            pick(M.st),
            x + (broken ? jit(0.4) : 0),
            5.4 + i * 3.4,
            z + (broken ? jit(0.4) : 0),
          );
        if (!broken) add(g, block(4.4, 1.5, 4.4), M.trim, x, 5 + h, z);
      };
      for (let i = 0; i < 2; i++)
        add(g, cyl(14.4 - i * 1.8, 14.8 - i * 1.8, 1.3, 20), M.st[(i + 1) % 4], 0, 0.8 + i * 1.2, 0);
      const spots = Array.from({ length: 6 }, (_, i) => [
        Math.cos((i / 6) * TAU + 0.26) * 10.4,
        Math.sin((i / 6) * TAU + 0.26) * 10.4,
      ]);
      if (!L) {
        spots.forEach(([x, z], i) => i !== 1 && pillar(x, z, [3.4, 0, 10, 20, 17, 7][i], true));
        for (let i = 0; i < 4; i++)
          add(g, cyl(1.5, 1.5, 3.2, 10), pick(M.st), 2 + i * 3.4, 3.6 - i * 0.5, 7 + i * 1.6, Math.PI / 2, 0, 0.9);
        add(g, cyl(2.6, 3.6, 5, 8), M.st[3], 0, 4, 0, 0.12);
        for (let i = 0; i < 6; i++)
          add(
            g,
            new T.OctahedronGeometry(1.1 + rnd() * 0.8),
            W.mat(0x5a4a78, 0.5, 0, 0.12, 0.4),
            jit(9),
            3,
            jit(9),
            jit(2),
            jit(2),
            jit(2),
          );
        fallen(g, 6, 9, 14);
        return;
      }
      spots.forEach(([x, z]) => pillar(x, z, 20, false));
      add(g, new T.TorusGeometry(10.4, 1.5, 4, 24), M.trim, 0, 27.4, 0, Math.PI / 2);
      add(g, new T.TorusGeometry(10.4, 0.5, 5, 24), M.gold, 0, 29, 0, Math.PI / 2);
      add(g, cyl(2.4, 3.6, 5, 8), M.st[2], 0, 4.6, 0);
      add(g, cyl(3, 2.4, 1, 8), M.gold, 0, 7.4, 0);
      add(g, new T.TorusGeometry(6, 0.3, 4, 28), M.magic, 0, 2.7, 0, Math.PI / 2);
      if (L > 1) {
        for (let i = 0; i < 6; i++) {
          // ribs that meet over the crystal
          const a = (i / 6) * TAU + 0.26;
          for (let k = 0; k < 6; k++) {
            const t0 = (k / 6) * 1.5,
              t1 = ((k + 1) / 6) * 1.5,
              at = (t) => [Math.cos(a) * 10.4 * Math.cos(t), 28.6 + 11 * Math.sin(t), Math.sin(a) * 10.4 * Math.cos(t)];
            beam(g, at(t0), at(t1), 0.8, M.gold);
          }
          add(g, new T.OctahedronGeometry(1.2), M.magic, Math.cos(a) * 10.4, 31, Math.sin(a) * 10.4);
        }
        add(g, ball(1.6), M.gold, 0, 40.4, 0);
        add(g, new T.TorusGeometry(8.4, 0.3, 4, 30), M.magic, 0, 2.7, 0, Math.PI / 2);
      }
    },
    chapel(g, L) {
      if (!L) {
        walls(
          g,
          1,
          2,
          23,
          15,
          0.6,
          (f, u) =>
            [6 + 9 * (1 - Math.abs(u)), 7 + 3 * Math.sin(u * 7), 14 - 6 * Math.abs(u), 12 + 4 * Math.sin(u * 5)][f],
          {
            open: true,
            holes: [
              [1, -6, -2, 2, 9],
              [1, 3, 7, 2, 9],
            ],
          },
        );
        walls(g, -7, -8, 10, 10, 0.6, (f, u) => 22 + 5 * Math.sin(u * 3 + f * 2), { open: true });
        beam(g, [-8, 13, 0], [9, 2, 5], 1.2, M.old[0]);
        beam(g, [0, 11, -4], [7, 2, 8], 1.2, M.old[1]);
        const b = add(g, new T.CylinderGeometry(1.4, 3.2, 4.4, 12, 1), M.brass, 9.6, 2.2, 12.4, 1.2, 0, 0.5);
        b.scale.setScalar(0.9);
        fallen(g, 9, 9, 14);
        return;
      }
      walls(g, 2, 2.6, 23, 15, 0.6, () => 13);
      gable(g, 2, 2.6, 23, 15, 13.4, 11);
      for (const u of [-3.6, 2.4, 8.4]) opening(g, 1, 10, u, 4, 2.4, 6);
      opening(g, 0, 13.6, 2.6, 0.8, 4.6, 8, true);
      add(g, cyl(2.5, 2.5, 1, 14), M.trim, 14, 16.6, 2.6, 0, 0, Math.PI / 2);
      add(g, cyl(1.9, 1.9, 1.3, 14), M.warm, 14.1, 16.6, 2.6, 0, 0, Math.PI / 2);
      // the bell tower stands behind, its top open on four sides; the bell is in PARTS
      const h = L > 1 ? 36 : 33;
      walls(g, -7.6, -8, 10, 10, 0.6, () => h);
      add(g, block(11.6, 1.4, 11.6), M.trim, -7.6, h + 0.4, -8);
      for (const s of [-1, 1])
        for (const t of [-1, 1]) add(g, block(2, 9, 2), M.st[2], -7.6 + s * 4, h + 5.4, -8 + t * 4);
      add(g, block(11.6, 1.6, 11.6), M.trim, -7.6, h + 10.4, -8);
      cone(g, -7.6, -8, 8, h + 11.2, 16, 4);
      if (L > 1) {
        flowers(g, 2, 13.6, 14, 3);
        lamp(g, 14.2, 11.6, 8);
        lamp(g, 14.2, -6.4, 8);
        add(g, box(25.6, 0.5, 0.8), M.gold, 2, 25.8, 2.6);
        for (const s of [-1, 1])
          for (const t of [-1, 1])
            add(g, new T.ConeGeometry(1.1, 4.4, 6), M.gold, -7.6 + s * 4.8, h + 13, -8 + t * 4.8);
      }
    },
    ballista(g, L) {
      const dais = (h) => {
        round(g, 0, 0, 12.6, 12, 0.6, h);
        add(g, cyl(12.8, 12.4, 1.2, 20), M.trim, 0, h + 1, 0);
      };
      if (!L) {
        round(g, 0, 0, 12.6, 12, 0.6, 10, (a) => 6 + 4 * Math.sin(a * 2 + 2) + 2 * Math.sin(a * 5));
        add(g, cyl(10.6, 11, 2.4, 16), M.core, 0, 1.4, 0);
        beam(g, [-9, 4, 2], [8, 9, -3], 2.2, M.old[0]);
        beam(g, [-1, 3, -11], [-5, 5, 10], 1.6, M.old[1]);
        beam(g, [5, 3, 5], [12, 2, 13], 1.4, M.old[0]);
        add(g, new T.TorusGeometry(4, 0.8, 5, 14), M.old[1], 9, 3.4, 9, 1.2, 0.3);
        fallen(g, 8, 8, 14);
        return;
      }
      dais(L > 1 ? 10 : 7);
      const y = L > 1 ? 11.6 : 8.6;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + 0.2;
        add(g, block(3, 3, 3), pick(M.st), Math.cos(a) * 11, y + 1.4, Math.sin(a) * 11, 0, -a);
      }
      opening(g, 1, 12.2, 0, 0.6, 4, 5.4, true);
      if (L > 1) {
        for (const a of [0.1, 1.47]) banner(g, Math.cos(a) * 13, 10.4, Math.sin(a) * 13, -a);
        lamp(g, 13, 13, 8);
      }
      for (let i = 0; i < 4; i++) add(g, cyl(0.35, 0.35, 11, 5), M.wood[1], -12.6, 5, 9 + i * 0.9, 0.2, 0, 0.12);
    },
  };

  // ---------- what moves: { at: [x, y, z], build(g, level), step(mesh, time, dt, o) } ----------
  const HEAD = Math.PI / 4; // the mill faces the camera
  const PARTS = {
    mill: {
      at: () => [7, 34, 7],
      build(g, L) {
        // four sails about local x
        add(g, cyl(1.2, 1.5, 6, 8), M.wood[2], -1.6, 0, 0, 0, 0, Math.PI / 2);
        add(g, ball(1.7), M.gold, 1.6, 0, 0);
        for (let k = 0; k < 4; k++) {
          const q = new T.Group();
          q.rotation.x = (k * Math.PI) / 2;
          g.add(q);
          add(q, box(0.8, 19, 0.9), M.wood[0], 0.6, 9.8, 0);
          add(q, box(0.35, 13.6, 4.6), L > 1 && k % 2 ? M.cloth : M.white, 0.5, 11.8, 2.6, 0, 0.16);
          for (let i = 0; i < 6; i++) add(q, box(0.5, 0.4, 5), M.wood[1], 0.9, 5.4 + i * 2.56, 2.6, 0, 0.16);
          add(q, box(0.5, 14, 0.4), M.wood[1], 0.9, 11.8, 4.9);
        }
      },
      step(m, s, dt, o) {
        const wind = W.uniforms.uWind ? W.uniforms.uWind.value : 0.2;
        s.a = (s.a || 0) + dt * (0.55 + Math.min(1.6, wind * 1.4)) * (o.level > 1 ? 1.3 : 1);
        m.rotation.set(s.a, -HEAD, 0, 'YXZ');
      },
    },
    mine: {
      at: () => [0, 1.8, 9],
      build(g) {
        add(g, block(5.4, 3.6, 5.6), M.wood[1], 0, 3, 0);
        for (const y of [2, 4.4]) add(g, box(5.8, 0.6, 6), M.iron, 0, y, 0);
        for (const x of [-2, 2])
          for (const z of [-1.8, 1.8]) add(g, cyl(1.1, 1.1, 0.6, 9), M.iron, x, 0.8, z, 0, 0, Math.PI / 2);
        for (let i = 0; i < 9; i++)
          add(g, ball(1 + rnd() * 0.6, 0), i % 4 ? M.gold : M.rock[1], jit(3.6), 5 + rnd(), jit(3.8));
      },
      step(m, s, dt) {
        // in and out of the hill, with a rest at both ends
        s.t = ((s.t || 0) + dt / 9) % 1;
        const k = Math.min(1, Math.max(0, Math.abs(s.t * 2 - 1) * 1.5 - 0.25)),
          e = k * k * (3 - 2 * k);
        m.position.z = s.home.z - 7.5 + 10 * e;
      },
    },
    forge: {
      at: () => [-1.6, 9.4, 7.4],
      build(g) {
        // a trip hammer: the beam turns about its far end
        add(g, box(9, 1.1, 1.1), M.wood[1], 1.4, 0, 0);
        add(g, block(2.6, 3.4, 2.4), M.iron, 6, -0.4, 0);
        add(g, cyl(0.8, 0.8, 3, 8), M.iron, -2.6, 0, 0, Math.PI / 2);
      },
      step(m, s, dt) {
        s.t = (s.t || 0) + dt / 1.5;
        const u = s.t % 1,
          up = u < 0.72 ? Math.sin((u / 0.72) * Math.PI * 0.5) : Math.max(0, 1 - ((u - 0.72) / 0.12) ** 2);
        m.rotation.z = -0.3 + 0.62 * up;
        const k = Math.floor(s.t - 0.84);
        s.hit = k !== s.k && s.k !== undefined;
        s.k = k;
      },
    },
    watch: {
      at: (L) => (L > 1 ? [0, 49, 0] : [0, 62.4, 0]),
      build(g, L) {
        if (L > 1) {
          // a brass telescope that looks round the island
          add(g, cyl(1.5, 2.1, 10, 12), M.brass, 3, 0.6, 0, 0, 0, Math.PI / 2 - 0.12);
          add(g, cyl(2.3, 2.3, 1.2, 12), M.gold, -2.2, 0, 0, 0, 0, Math.PI / 2 - 0.12);
          add(g, cyl(1.7, 1.7, 0.4, 12), M.warm, 8.2, 1.2, 0, 0, 0, Math.PI / 2 - 0.12);
          return;
        }
        add(g, cyl(0.3, 0.4, 9, 6), M.wood[0], 0, 4, 0);
        for (let i = 0; i < 4; i++)
          add(g, box(2.2, 4 - i * 0.7, 0.3), i % 2 ? M.white : M.cloth, 1.4 + i * 2.1, 6.4, i * 0.1);
      },
      step(m, s, dt, o) {
        s.t = (s.t || 0) + dt;
        m.rotation.y =
          o.level > 1
            ? -HEAD + Math.sin(s.t * 0.35) * 1.5
            : -0.5 + Math.sin(s.t * 1.7) * 0.22 + Math.sin(s.t * 2.9) * 0.1;
      },
    },
    shrine: {
      at: () => [0, 17, 0],
      build(g, L) {
        const c = new T.OctahedronGeometry(L > 1 ? 5 : 4.2);
        c.scale(0.72, 1.5, 0.72);
        add(g, c, M.magic, 0, 0, 0);
        for (let i = 0; i < (L > 1 ? 5 : 3); i++) {
          const a = (i / (L > 1 ? 5 : 3)) * TAU,
            q = new T.OctahedronGeometry(1.3);
          q.scale(0.8, 1.5, 0.8);
          add(g, q, i % 2 ? M.gold : M.magic, Math.cos(a) * 6, Math.sin(a * 2) * 1.6, Math.sin(a) * 6);
        }
      },
      step(m, s, dt) {
        s.t = (s.t || 0) + dt;
        m.rotation.y = s.t * 0.6;
        m.position.y = s.home.y + Math.sin(s.t * 1.3) * 1.2;
      },
    },
    chapel: {
      at: (L) => [-7.6, L > 1 ? 45.6 : 42.6, -8],
      build(g) {
        const pts = [
          [0.3, 0],
          [1.5, -0.4],
          [1.9, -2.6],
          [2.3, -4.2],
          [3.2, -5.2],
        ].map(([x, y]) => new T.Vector2(x, y));
        add(g, new T.LatheGeometry(pts.reverse(), 14), M.gold, 0, 0, 0);
        add(g, ball(0.8), M.iron, 0, -5.2, 0);
      },
      step(m, s, dt) {
        // it rings when a wave is over
        s.swing = Math.max(0, (s.swing || 0) - dt * 0.28);
        s.t = (s.t || 0) + dt;
        m.rotation.x = Math.sin(s.t * 5.2) * 0.75 * s.swing * s.swing + Math.sin(s.t * 1.1) * 0.03;
      },
    },
    ballista: {
      at: (L) => [0, L > 1 ? 17.4 : 14.4, 0],
      build(g, L) {
        // it shoots along local x
        const k = L > 1 ? 1.12 : 1,
          steel = L > 1 ? M.gold : M.iron;
        add(g, cyl(3, 4, 4, 10), M.wood[2], 0, -3, 0);
        add(g, block(24 * k, 2.2, 2.6), M.wood[0], 0, 0.4, 0);
        add(g, block(6, 3.4, 4.6), M.wood[1], 7, 0.4, 0);
        for (const s of [-1, 1]) {
          add(g, cyl(1.3, 1.3, 5.6, 8), steel, 8, 0.8, s * 3);
          beam(g, [8, 1, s * 3], [5.4, 1.4, s * 9 * k], 1.4, M.wood[1]);
          beam(g, [5.4, 1.4, s * 9 * k], [1.6, 1.6, s * 13 * k], 1.1, M.wood[1]);
          add(g, ball(0.9), steel, 1.6, 1.6, s * 13 * k);
          beam(g, [1.6, 1.6, s * 13 * k], [-7, 1.8, 0], 0.35, M.white);
          add(g, cyl(1.9, 1.9, 0.7, 10), steel, -10 * k, 0.4, s * 1.8, Math.PI / 2);
        }
        add(g, cyl(0.55, 0.55, 20, 7), M.old[1], 4, 2, 0, 0, 0, Math.PI / 2);
        add(g, new T.ConeGeometry(1.3, 3.6, 6), steel, 15.4, 2, 0, 0, 0, -Math.PI / 2);
      },
      step(m, s, dt, o, game) {
        s.kick = Math.max(0, (s.kick || 0) - dt * 2.2);
        const e = s.e;
        if (e && e.hp > 0 && !e.leaked) s.to = Math.atan2(-(e.y - o.y), e.x - o.x);
        if (s.to === undefined) s.to = -HEAD;
        if (s.yaw === undefined) s.yaw = s.to;
        let d = (s.to - s.yaw) % TAU;
        if (d > Math.PI) d -= TAU;
        if (d < -Math.PI) d += TAU;
        s.yaw += d * (1 - Math.exp(-(s.kick > 0.95 ? 60 : 5) * dt));
        // between two bolts it follows the toughest foe
        if (!(s.kick > 0.4) && game.enemies.length) {
          let best = null;
          for (const q of game.enemies) if (!q.under && !q.leaked && q.hp > 0 && (!best || q.hp > best.hp)) best = q;
          s.e = best;
        }
        m.rotation.y = s.yaw;
        const k = s.kick * s.kick * 3;
        m.position.set(s.home.x - Math.cos(s.yaw) * k, s.home.y, s.home.z + Math.sin(s.yaw) * k);
      },
    },
  };

  // ---------- on the map ----------
  const cache = new Map(), // biome|kind|level -> { body, part }
    stand = []; // { o, g, seat: [{ body, part, s }], shown, grow }
  let root,
    still,
    growing,
    growShadow,
    seenKey = '';
  const SEAT = `{ float k = clamp((uGrow - aSeat.w) / .3, 0., 1.), e = 1. - pow(1. - k, 3.); transformed = mix(aSeat.xyz, transformed, smoothstep(0., .5, k)); transformed.y += (1. - e) * 30.; }`,
    PARS = 'attribute vec4 aSeat; uniform float uGrow;';
  function bake(g, seats) {
    const A = [],
      c = new T.Vector3();
    const geo = W.merge(g, {
      tag(o, k) {
        o.getWorldPosition(c);
        const w = Math.min(1, Math.max(0, c.y / 60)) * 0.8 + rnd() * 0.2;
        for (let i = 0; i < k; i++) A.push(c.x, c.y, c.z, w);
      },
    });
    if (seats) geo.setAttribute('aSeat', new T.Float32BufferAttribute(A, 4));
    geo.userData.keep = true;
    return geo;
  }
  function modelOf(kind, level) {
    const key = W.biome + '|' + kind + '|' + level;
    if (!cache.has(key)) {
      M = mats();
      n = kind.length * 100 + level * 7;
      const g = new T.Group();
      plot(g, level);
      MODEL[kind](g, level);
      const out = { body: bake(g, level > 0), part: null };
      if (level && PARTS[kind]) {
        const p = new T.Group();
        PARTS[kind].build(p, level);
        out.part = bake(p, false);
      }
      cache.set(key, out);
    }
    return cache.get(key);
  }
  function mesh(geo, parent) {
    const m = new T.Mesh(geo, still);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    parent.add(m);
    return m;
  }
  function show(q, level) {
    q.seat.forEach((s, i) => {
      if (s.body.material !== still) {
        s.body.material = still;
        s.body.customDepthMaterial = undefined;
      }
      s.body.visible = i === level;
      if (s.part) s.part.visible = i === level;
    });
    q.shown = level;
    q.grow = -1;
  }
  function* place(game) {
    W.clear(root);
    stand.length = 0;
    for (const o of game.ruins || []) {
      const g = new T.Group(),
        q = { o, g, seat: [], shown: 0, grow: -1 };
      W.pos(o.x, o.y, -0.4, g.position);
      g.scale.setScalar(SIZE);
      root.add(g);
      for (let L = 0; L < 3; L++) {
        const { body, part } = modelOf(o.kind, L),
          s = { body: mesh(body, g), part: null, s: null };
        if (part) {
          s.part = mesh(part, g);
          s.part.position.set(...PARTS[o.kind].at(L));
          s.s = { home: s.part.position.clone() };
        }
        q.seat.push(s);
        yield;
      }
      show(q, o.level);
      stand.push(q);
    }
  }

  W3.register('ruins', {
    init(w) {
      W = w;
      T = w.T;
      U = w.U;
      root = new T.Group();
      W.scene.add(root);
      still = W.mergedMat({ snow: 1 });
      growing = W.patch(new T.MeshStandardMaterial({ vertexColors: true }), {
        key: 'ruin-grow',
        surf: true,
        snow: 1,
        uniforms: uGrow,
        vertPars: PARS,
        vert: SEAT,
      });
      growShadow = new T.MeshDepthMaterial();
      growShadow.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uGrow);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\n${PARS}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SEAT}`);
      };
      growShadow.customProgramCacheKey = () => 'ruin-grow-depth';
      // One tiny piece keeps both programs ready, so the first repair does not stop the picture.
      const geo = W.merge(new T.Group().add(new T.Mesh(new T.BoxGeometry(0.01, 0.01, 0.01), W.mat(0xffffff))), {
        tag() {},
      });
      geo.setAttribute('aSeat', new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 4), 4));
      const m = new T.Mesh(geo, growing);
      m.customDepthMaterial = growShadow;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.position.y = -60;
      W.scene.add(m);
    },
    *rebuild(w, game, what) {
      if (!what.map) return;
      const key = W.turn ? W.turn.key(game) : '';
      if (key === seenKey && stand.length === (game.ruins || []).length) {
        // the same island in a new game: the buildings stand, only their state is new
        stand.forEach((q, i) => {
          q.o = game.ruins[i];
          show(q, q.o.level);
        });
        return;
      }
      seenKey = key;
      yield* place(game);
    },
    frame(w, game, time, dt) {
      for (const q of stand) {
        const o = q.o;
        if (o.level !== q.shown && q.grow < 0) {
          if (o.level < q.shown || game.gameTime - o.at > 1000) show(q, o.level);
          else {
            for (const p of stand) if (p.grow >= 0) show(p, p.o.level); // one at a time: they share the clock
            q.grow = 0;
            const b = q.seat[o.level].body;
            b.material = growing;
            b.customDepthMaterial = growShadow;
            b.visible = true;
          }
        }
        if (q.grow >= 0) {
          q.grow += dt / GROW_S;
          uGrow.uGrow.value = q.grow * 1.32;
          if (q.grow > 0.22) {
            q.seat[q.shown].body.visible = false;
            if (q.seat[q.shown].part) q.seat[q.shown].part.visible = false;
          }
          if (q.grow >= 1) show(q, o.level);
        }
        const s = q.seat[q.shown];
        if (s.part && s.part.visible && dt > 0) PARTS[o.kind].step(s.part, s.s, dt, o, game);
        if (q.shown && q.grow < 0) lights(q, time);
      }
    },
    stand,
  });
  const GLOWS = {
    forge: [-3, 9, 5, 0xff7a2a, 0.09],
    shrine: [0, 15, 0, 0xa070ff, 0.08],
    chapel: [6, 9, 13, 0xffb060, 0.05],
    mill: [11, 13, 4, 0xffb060, 0.03],
    mine: [7, 9, 10, 0xffb060, 0.05],
    watch: [8, 14, 4, 0xffb060, 0.03],
  };
  function lights(q, time) {
    const G = GLOWS[q.o.kind];
    if (!G) return;
    const flick = q.o.kind === 'forge' ? 0.85 + 0.15 * Math.sin(time * 9) * Math.sin(time * 5.3) : 1,
      p = q.g.position;
    W.light(p.x + G[0] * SIZE, p.y + G[1] * SIZE, p.z + G[2] * SIZE, G[3], G[4] * flick * (q.shown > 1 ? 1.35 : 1), 90);
  }

  // ---------- smoke, sparks, dust and the ballista's bolt ----------
  W3.fxParts = W3.fxParts || [];
  W3.fxParts.push({
    init(k) {
      this.K = k;
      this.next = 0;
    },
    clear() {
      this.next = 0;
    },
    frame(game, dt) {
      const K = this.K;
      if (!K) return;
      const now = K.now(),
        puff = now > this.next;
      if (puff) this.next = now + 260;
      for (const q of stand) {
        const o = q.o,
          p = proj(o.x, o.y),
          at = (x, y, z) => {
            const s = proj(o.x + (x * SIZE) / W.U, o.y + (z * SIZE) / W.U);
            return [s.sx, s.sy, y * SIZE * 0.866];
          };
        if (q.grow >= 0) {
          if (Math.random() < dt * 26) {
            const a = K.rnd(6.28),
              d = K.spawn(
                K.PUFF,
                p.sx + Math.cos(a) * 15,
                p.sy + Math.sin(a) * 8,
                2 + q.grow * 30 * Math.random(),
                W.season === 0 ? 0xe4eaf4 : 0xd8c8a4,
                K.rnd(500, 900),
              );
            d.vx = Math.cos(a) * 26;
            d.vy = Math.sin(a) * 13;
            d.vz = K.rnd(4, 16);
            d.drag = 2.5;
            d.size = 3;
            d.end = K.rnd(8, 13);
            d.alpha = 0.4;
          }
          continue;
        }
        if (!q.shown) continue;
        if (o.kind === 'forge') {
          const s = q.seat[q.shown].s;
          if (s.hit) {
            const [x, y, z] = at(4.4, 7, 7.4);
            K.sparks(x, y, z, q.shown > 1 ? 9 : 6, 70, 0xffa040, 2.6);
          }
          if (puff) {
            const [x, y, z] = at(-7, q.shown > 1 ? 38 : 32, -7),
              d = K.spawn(K.PUFF, x, y, z, 0x8a8490, K.rnd(1700, 2500));
            d.vz = K.rnd(12, 18);
            d.vx = K.rnd(4, 10);
            d.size = 3;
            d.end = K.rnd(9, 13);
            d.alpha = 0.26;
          }
        } else if (o.kind === 'shrine' && puff && Math.random() < 0.5)
          K.twinkles(p.sx, p.sy, 20, 34, 1, 0xb890ff, 1300, 1.8);
      }
    },
    on: {
      'td:repair': ({ o }) => {
        const K = fxK();
        if (!K || !o) return;
        const p = proj(o.x, o.y);
        K.dustRing(p.sx, p.sy, 34, 14, W.season === 0 ? 0xe4eaf4 : 0xc8b890, 0.5);
        K.shatter(p.sx, p.sy, 4, 9, 90, 2.4, 0xb8a888, 0, 1000, 1.3);
        K.after(GROW_S * 1000, () => {
          K.ring(p.sx, p.sy, 44, o.def.color, 1.4, 620, 0.45);
          K.twinkles(p.sx, p.sy, 24, 62, 18, o.def.color, 1100, 2.1);
          K.dustRing(p.sx, p.sy, 26, 8, 0xd8c8a4, 0.3);
        });
      },
      'td:waveClear': () => {
        const K = fxK();
        for (const q of stand) {
          if (!q.shown || !K) continue;
          const p = proj(q.o.x, q.o.y);
          if (q.o.kind === 'chapel') q.seat[q.shown].s.swing = 1;
          if (q.o.kind === 'mill' || q.o.kind === 'chapel') {
            K.ring(p.sx, p.sy, 34, q.o.def.color, 1.2, 520, 0.4);
            K.twinkles(p.sx, p.sy, 18, 60, 10, q.o.def.color, 1000, 2);
          }
        }
      },
      'td:ruinShot': ({ o, e, ms }) => {
        const K = fxK(),
          q = stand.find((s) => s.o === o);
        if (!K || !q || !q.shown) return;
        const s = q.seat[q.shown].s,
          p = proj(o.x, o.y);
        s.e = e;
        s.to = Math.atan2(-(e.y - o.y), e.x - o.x);
        s.yaw = s.to;
        s.kick = 1;
        const f = proj(o.x + Math.cos(s.yaw) * 0.45, o.y - Math.sin(s.yaw) * 0.45);
        K.bolt3(f.sx, f.sy, s.home.y * SIZE * 0.866, e, ms, q.shown > 1);
        K.dustRing(p.sx, p.sy, 18, 6, 0xd8c8a4, 0.25);
      },
      'td:ruinHit': ({ e }) => {
        const K = fxK();
        if (!K || !e) return;
        const p = K.foeAt(e, { x: 0, y: 0 });
        K.ring(p.x, p.y, 34, 0xffd0a0, 1.4, 360, 0.5);
        K.sparks(p.x, p.y, 12, 10, 150, 0xffc070);
        K.chips(p.x, p.y, 10, 7, 90, 0x8f5c34, 1.2);
      },
    },
  });
  const fxK = () => W3.fxParts.find((p) => p.on && p.on['td:ruinShot']).K;
})();
