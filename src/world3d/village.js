// World 3D: the home village on its own islet in the sea. It shows what stands in
// src/journey/village.js and is the same beside every island. Everything is ONE mesh and one draw: each corner carries the step it
// belongs to, and the shader shows, hides or raises that step. The people are drawn by villagers.js (W3.home.folk).
//   module 'village': at, home [dx, sy, size] (screen measure of landmarks.js), folk, raise(ids, now) lets things grow, show(ids, sites)
'use strict';

(() => {
  let W, T, U, mesh, cx, cz, C;
  // Where it lies: [dx, sy, size]. It has to be seen on the title and in a run, on every screen, so it keeps clear of all buttons and
  // cards: at the right behind the island, as far out as the window shows, or in an upright window in the sea above the island.
  const spotOf = () => {
    if (LH > LW) return [UPRIGHT ? 62 : 4, -12, 1];
    const dx = Math.min(560, LW - 486, LW / 2 - 10);
    return [dx, 225 + (dx - 435) * 0.24, 0.78];
  };
  const TOP = 9, // the ground above the sea
    TAU = Math.PI * 2,
    N = 20, // room for steps in the shader; 0 is what always stands
    KIND = { SMOKE: 1, SAIL: 2, BOAT: 3, FIRE: 4, GRASS: 5, LEAF: 6, FLAG: 8, SITE: 9, CROP: 10, FRUIT: 11 };
  const step = (id) => 1 + Village.STEPS.findIndex((s) => s.id === id);
  const rnd = (i, k = 0) => W3.noise(i * 7.31 + 3.7, k * 3.17 + i * 1.93 + 11.1);

  // ---------- a builder of plain toy shapes ----------
  // x to the right on the screen, y up, z towards the player. at() moves and turns what is built inside it.
  const WIDE = { position: 3, normal: 3, color: 3, aSurf: 4, aV: 4, aHub: 3 };
  class Kit {
    constructor() {
      this.d = {};
      this.n = 0; // corners so far
      for (const [k, w] of Object.entries(WIDE)) this.d[k] = new Float32Array(48000 * w);
      this.m = [1, 0, 0, 0, 0]; // cos, sin, x, y, z
      this.v = [0, 0, 0, 0];
      this.hub = [0, 0, 0];
      this.surf = [0.9, 0, 0, 1];
    }
    at(x, y, z, yaw, fn) {
      const was = this.m,
        [c, s] = was,
        p = this.pt([x, y, z]),
        a = Math.cos(yaw),
        b = Math.sin(yaw);
      this.m = [c * a - s * b, s * a + c * b, ...p];
      fn();
      this.m = was;
    }
    pt([x, y, z]) {
      const [c, s, X, Y, Z] = this.m;
      return [X + c * x + s * z, Y + y, Z - s * x + c * z];
    }
    // What follows belongs to this step. order: 0 comes up first, 1 last.
    part(order, kind = 0, extra = 0, hub = null) {
      this.v = [this.v[0], order, kind, extra];
      this.hub = this.pt(hub || [0, 0, 0]);
      return this;
    }
    tri(a, b, c, hex) {
      const [e, f, X, Y, Z] = this.m,
        d = this.d;
      if (hex !== this.hex) {
        const col = C.set((this.hex = hex));
        this.rgb = [col.r, col.g, col.b];
      }
      if ((this.n + 3) * 4 > d.aV.length)
        for (const k in d) {
          const more = new Float32Array(d[k].length * 2);
          more.set(d[k]);
          d[k] = more;
        }
      const o = this.n * 3,
        P = d.position;
      for (let i = 0; i < 3; i++) {
        const [x, y, z] = i ? (i > 1 ? c : b) : a;
        P[o + i * 3] = X + e * x + f * z;
        P[o + i * 3 + 1] = Y + y;
        P[o + i * 3 + 2] = Z - f * x + e * z;
      }
      const ux = P[o + 3] - P[o],
        uy = P[o + 4] - P[o + 1],
        uz = P[o + 5] - P[o + 2],
        vx = P[o + 6] - P[o],
        vy = P[o + 7] - P[o + 1],
        vz = P[o + 8] - P[o + 2],
        nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx,
        l = Math.hypot(nx, ny, nz) || 1;
      for (let i = this.n; i < this.n + 3; i++) {
        d.normal[i * 3] = nx / l;
        d.normal[i * 3 + 1] = ny / l;
        d.normal[i * 3 + 2] = nz / l;
        for (let q = 0; q < 3; q++) {
          d.color[i * 3 + q] = this.rgb[q];
          d.aHub[i * 3 + q] = this.hub[q];
        }
        for (let q = 0; q < 4; q++) {
          d.aSurf[i * 4 + q] = this.surf[q];
          d.aV[i * 4 + q] = this.v[q];
        }
      }
      this.n += 3;
    }
    quad(a, b, c, d, hex) {
      this.tri(a, b, c, hex);
      this.tri(a, c, d, hex);
    }
    // Rings of points from below upwards; the first and last may be a point.
    skin(rings, hex, cap = true) {
      const n = rings[0].length;
      for (let i = 1; i < rings.length; i++)
        for (let k = 0; k < n; k++) {
          const e = (k + 1) % n,
            col = typeof hex === 'function' ? hex(i - 1, k) : hex;
          this.quad(rings[i - 1][k], rings[i - 1][e], rings[i][e], rings[i][k], col);
        }
      const t = rings[rings.length - 1];
      if (cap)
        for (let k = 1; k < n - 1; k++)
          this.tri(t[0], t[k], t[k + 1], typeof hex === 'function' ? hex(rings.length - 2, k) : hex);
    }
    // A box standing on y, narrower towards the top by `in`, with a cut upper edge.
    box(x, y, z, w, h, d, hex, inn = 0) {
      const r = (k, yy) =>
          [
            [-1, 1],
            [1, 1],
            [1, -1],
            [-1, -1],
          ].map(([a, b]) => [x + a * (w / 2 - k), yy, z + b * (d / 2 - k)]),
        e = Math.min(0.35, w * 0.2, h * 0.3, d * 0.2);
      this.skin([r(0, y), r(inn, y + h - e), r(inn + e, y + h)], hex);
    }
    cyl(x, y, z, r0, r1, h, n, hex, cap = true) {
      const r = (q, yy) =>
        Array.from({ length: n }, (_, k) => [
          x + q * Math.cos((-k * TAU) / n + 0.3),
          yy,
          z + q * Math.sin((-k * TAU) / n + 0.3),
        ]);
      this.skin([r(r0, y), r(r1, y + h)], hex, cap && r1 > 0.05);
    }
    ball(x, y, z, r, hex, sy = 1, n = 7, m = 4) {
      const ring = (i) =>
        Array.from({ length: n }, (_, k) => {
          const a = -Math.PI / 2 + (i / m) * Math.PI,
            b = (-k * TAU) / n + i * 0.4;
          return [x + r * Math.cos(a) * Math.cos(b), y + r * sy * Math.sin(a), z + r * Math.cos(a) * Math.sin(b)];
        });
      this.skin(
        Array.from({ length: m + 1 }, (_, i) => ring(i)),
        hex,
        false,
      );
    }
    // A roof over w by d, its ridge from left to right.
    gable(y, w, h, d, hex, wall) {
      const x = w / 2,
        z = d / 2,
        t = 0.9,
        slope = (s, c) => {
          const a = [-x, y, s * z],
            b = [x, y, s * z],
            e = [x, y + h, 0],
            f = [-x, y + h, 0],
            up = (p) => [p[0], p[1] + t, p[2]];
          if (s > 0) {
            this.quad(up(a), up(b), up(e), up(f), c);
            this.quad(a, b, up(b), up(a), c);
            this.quad(b, e, up(e), up(b), c);
          } else {
            this.quad(up(b), up(a), up(f), up(e), c);
            this.quad(e, b, up(b), up(e), c);
          }
        };
      slope(1, hex);
      slope(-1, hex);
      const q = x - 1.1;
      this.tri([q, y, z - 1], [q, y, 1 - z], [q, y + h - 0.8, 0], wall);
      for (let i = 1; i < 3; i++) {
        // rows of shingles
        const k = i / 3,
          yy = y + h * k + t,
          zz = z * (1 - k);
        this.box(0, yy - 0.15, zz + 0.1, w + 0.1, 0.45, 0.9, W3.homeDark(hex));
      }
    }
    done() {
      const g = new T.BufferGeometry();
      for (const k in WIDE) g.setAttribute(k, new T.BufferAttribute(this.d[k].slice(0, this.n * WIDE[k]), WIDE[k]));
      g.userData.keep = true;
      return g;
    }
  }
  W3.homeDark = (hex) => {
    const f = (s) => Math.round(((hex >> s) & 255) * 0.8);
    return (f(16) << 16) | (f(8) << 8) | f(0);
  };

  // ---------- where things stand, and who works there ----------
  // [x, z, yaw, half width of its ground]
  const SPOT = {
    tower: [6, -78, 0.1, 11],
    orchard: [-38, -66, 0, 20],
    inn: [42, -58, -0.2, 16],
    mill: [-74, -34, 0.15, 13],
    bakery: [-42, -14, 0.25, 12],
    statue: [0, -16, 0, 9],
    smithy: [50, -6, -0.25, 13],
    cottage: [-56, 34, 0.3, 11],
    market: [26, 32, -0.12, 10],
    garden: [-20, 62, 0.08, 14],
    kiln: [70, 32, -0.3, 11],
    pier: [36, 88, 0, 0],
    fishers: [58, 66, -0.25, 11],
    lamps: [0, 0, 0, 0],
    charts: [5, 73, 0.1, 9],
    light: [85, -6, -0.2, 8],
  };
  // The path from the pier over the square to the tower, and what branches off.
  const PATHS = [
    [
      [34, 88],
      [26, 62],
      [6, 40],
      [0, 6],
      [16, -36],
      [6, -66],
    ],
    [
      [-46, 44],
      [-22, 34],
      [2, 22],
    ],
    [
      [-38, -2],
      [-16, 6],
      [2, 8],
      [30, 12],
      [58, 24],
    ],
    [
      [-66, -20],
      [-52, -2],
      [-34, 4],
    ],
    [
      [38, -42],
      [18, -34],
    ],
    [
      [52, 76],
      [30, 70],
    ],
  ];
  const LAMPS = [
    [22, 78],
    [-6, 46],
    [16, 6],
    [-20, -2],
    [4, -44],
    [48, 24],
  ];
  // Who lives there, from which step on: [step, x, z, facing (0: the player), what, tool, second place to walk to]
  const FOLK = [
    ['', 14, 24, -2.2, 'warm', ''],
    ['', -4, 12, 0.9, 'warm', ''],
    ['cottage', -44, 46, 0.4, 'sweep', 'BROOM'],
    ['lamps', -8, 34, 0, 'look', ''],
    ['bakery', -36, 0, 0.2, 'carry', 'BASKET', [16, 40]],
    ['smithy', 45, 11, 0.9, 'hammer', 'HAMMER'],
    ['market', 27, 23, 0.1, 'talk', ''],
    ['pier', 40, 104, 0.4, 'fish', 'ROD'],
    ['garden', -27, 74, 2.6, 'draw', 'BUCKET'],
    ['fishers', 45, 78, 0.5, 'gather', 'BASKET'],
    ['charts', 15, 82, 0.5, 'look', ''],
    ['light', 74, 5, 0.3, 'sweep', 'BROOM'],
    ['inn', 30, -40, 0.1, 'talk', ''],
    ['mill', -62, -18, 0.4, 'carry', 'SHEAF', [-30, 4]],
    ['orchard', -26, -50, 0.5, 'reap', 'SICKLE'],
    ['tower', 18, -62, 0.3, 'admire', ''],
  ];

  // ---------- the models ----------
  // In steps: the caller goes on with it when there is time.
  function* build() {
    const k = new Kit(),
      wood = 0x8a5f3c,
      dark = 0x5e3f2a,
      stone = 0xa39c98,
      plaster = 0xf0e2c4,
      lit = 0xffb454;
    const glow = (g, fn) => {
      const was = k.surf;
      k.surf = [0.5, 0, g, 0];
      fn();
      k.surf = was;
    };
    const window = (x, y, z, side = 0) => {
      const w = 2.6,
        h = 3;
      if (side) {
        k.box(x, y - 0.3, z, 0.5, h + 0.6, w + 0.7, dark);
        glow(1.5, () => k.box(x + 0.15, y, z, 0.5, h, w, lit));
      } else {
        k.box(x, y - 0.3, z, w + 0.7, h + 0.6, 0.5, dark);
        glow(1.5, () => k.box(x, y, z + 0.15, w, h, 0.5, lit));
      }
    };
    const smoke = (x, y, z) => {
      const was = [k.v, k.hub, k.surf];
      k.surf = [1, 0, 0.12, 0];
      for (let i = 0; i < 4; i++) {
        k.part(1, KIND.SMOKE, i / 4, [x, y, z]);
        k.ball(x, y, z, 2.6, 0xe8e2e4, 0.9, 6, 4);
      }
      [k.v, k.hub, k.surf] = was;
    };
    // A house with its door to the player: walls, beams, roof, chimney, windows.
    const house = (w, h, d, wall, roof, o = {}) => {
      k.part(0);
      k.box(0, 0, 0, w + 1.4, 1.2, d + 1.4, stone);
      k.part(0.2);
      k.box(0, 1, 0, w, h, d, wall);
      for (const x of [-1, 1])
        for (const z of [-1, 1]) k.box(x * (w / 2 - 0.3), 1, z * (d / 2 - 0.3), 1.2, h, 1.2, wood);
      k.box(0, h * 0.94, d / 2, w, 0.9, 0.7, wood);
      k.box(w / 2, h * 0.94, 0, 0.7, 0.9, d, wood);
      if (o.chimney) {
        k.box(-w * 0.28, h, -d * 0.12, 3.2, o.rise + 4, 3.2, stone);
        k.box(-w * 0.28, h + o.rise + 3.6, -d * 0.12, 4, 1, 4, W3.homeDark(stone));
      }
      k.part(0.55);
      k.gable(h + 0.8, w + 3.4, o.rise, d + 3.4, roof, wall);
      k.part(0.85);
      const x = o.door ?? 0;
      k.box(x, 1, d / 2 + 0.1, 4.4, 7, 0.7, dark);
      k.box(x, 1, d / 2 + 0.3, 3.4, 6.3, 0.7, o.paint || 0x4f8a8c);
      k.box(x, 0, d / 2 + 1.4, 5, 0.9, 2.4, stone);
      for (const q of o.win || []) window(q, 3.8, d / 2 + 0.1);
      if (w > 12) window(w / 2 + 0.1, 3.8, 0, 1);
      if (o.chimney) smoke(-w * 0.28, h + o.rise + 6, -d * 0.12);
    };
    const barrel = (x, z, s = 1) => {
      k.cyl(x, 0, z, 1.5 * s, 1.8 * s, 1.8 * s, 7, wood);
      k.cyl(x, 1.8 * s, z, 1.8 * s, 1.4 * s, 1.6 * s, 7, 0x9c6d44);
    };
    const tree = (x, z, h, fruit) => {
      k.cyl(x, 0, z, h * 0.09, h * 0.06, h * 0.5, 5, 0x6a4a36);
      const [, o] = k.v;
      k.part(o, KIND.LEAF, 0, [x, 0, z]);
      k.ball(x, h * 0.66, z, h * 0.34, 0xffffff, 0.9, 7, 4);
      k.ball(x + h * 0.17, h * 0.52, z + h * 0.12, h * 0.23, 0xd8d8d8, 0.9, 6, 4);
      k.part(o, 0, 0, [x, 0, z]);
      if (fruit)
        for (let i = 0; i < 5; i++) {
          const a = 0.2 + i * 0.62;
          const c = [x + Math.cos(a) * h * 0.33, h * (0.52 + 0.24 * rnd(i, x)), z + Math.sin(a) * h * 0.33];
          k.part(o, KIND.FRUIT, 0, c);
          k.ball(...c, 1, 0xf08a30, 1, 5, 3);
        }
    };
    const lamp = (x, z) => {
      k.cyl(x, 0, z, 0.9, 0.7, 1, 6, stone);
      k.cyl(x, 0.8, z, 0.4, 0.35, 11, 5, 0x3f4250);
      k.box(x, 11.6, z, 2.6, 0.5, 2.6, 0x3f4250);
      glow(2.4, () => k.box(x, 12, z, 1.8, 2.6, 1.8, 0xffc870));
      k.cyl(x, 14.6, z, 2, 0.1, 1.6, 4, 0x3f4250);
    };
    const boat = (x, z, yaw, hull, sail) =>
      k.at(x, -TOP + 0.6, z, yaw, () => {
        const o = k.v[1];
        k.part(o, KIND.BOAT, rnd(x, 2), [0, 0, 0]);
        const r = (q, y, l) => [
          [-6 * l, y, 2.6 * q],
          [4 * l, y, 2.6 * q],
          [8 * l, y + 0.8, 0],
          [4 * l, y, -2.6 * q],
          [-6 * l, y, -2.6 * q],
        ];
        k.skin([r(0.6, -1.4, 0.85), r(1, 1.6, 1)], hull);
        k.skin([r(0.8, 1.7, 0.9), r(0.8, 1.9, 0.9)], 0xc49a68);
        if (sail) {
          k.cyl(0, 1, 0, 0.35, 0.25, 15, 5, wood);
          k.tri([0.5, 3.5, 0], [7, 4, 1.4], [0.5, 15, 0], sail);
          k.tri([7, 4, 1.4], [0.5, 3.5, 0], [0.5, 15, 0], sail);
        }
      });

    // The islet: a ragged rim of rock, a top of grass, stones round it.
    const RIM = 30,
      rim = (q, y) =>
        Array.from({ length: RIM }, (_, i) => {
          const a = (-i * TAU) / RIM,
            f = 0.9 + 0.22 * W3.noise(Math.cos(a) * 2.2 + 31, Math.sin(a) * 2.2 + 17);
          return [Math.cos(a) * 92 * f * q, y, Math.sin(a) * 98 * f * q];
        });
    k.surf = [0.95, 0, 0, 0.3];
    const rock = (q, y, n) =>
      rim(q, y).map(([x, h, z], i) => [
        x * (1 + 0.05 * (rnd(i, n) - 0.5)),
        h + 1.2 * (rnd(i, n + 1) - 0.5),
        z * (1 + 0.05 * (rnd(i, n) - 0.5)),
      ]);
    k.skin(
      [rim(1.04, -TOP - 4), rock(1.035, -TOP + 1.8, 50), rock(0.99, -4.8, 52), rock(1.012, -3.6, 54), rim(0.975, -0.9)],
      (i, n) =>
        i < 1
          ? 0x5e5a66
          : i === 1
            ? [0x8a8088, 0x7a7280, 0x968a8c][n % 3]
            : [0xa09288, 0x8e8486, 0xaa9c90][(n * 2 + i) % 3],
      false,
    );
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU + rnd(i, 4),
        f = 0.9 + 0.22 * W3.noise(Math.cos(a) * 2.2 + 31, Math.sin(a) * 2.2 + 17),
        s = 2 + 3.4 * rnd(i, 5);
      if (Math.abs(a - 1.15) < 0.25) continue; // the pier
      k.ball(
        Math.cos(a) * 95 * f,
        -TOP + s * 0.2,
        Math.sin(a) * 101 * f,
        s,
        [0x85808e, 0x716c7c, 0x9a9094][i % 3],
        0.7,
        6,
        3,
      );
    }
    k.surf = [0.95, 0, 0, 0.92];
    k.part(0, KIND.GRASS);
    k.skin([rim(0.98, -1.1), rim(0.93, 0)], 0xe6e6e6, false);
    // the top in patches, so the green is not one flat colour
    const inner = [rim(0.93, 0), rim(0.62, 0.3), rim(0.3, 0.3)];
    k.skin(inner, (i, n) => [0xffffff, 0xf2f2f2, 0xe9e9e9][Math.floor(rnd(n, i + 6) * 2.99)]);
    k.v = [0, 0, 0, 0];
    k.hub = [0, 0, 0];
    k.surf = [0.95, 0, 0, 0.3];
    yield;
    // paths of flat stones
    let n = 0;
    for (const p of PATHS)
      for (let i = 1; i < p.length; i++) {
        const [a, b] = [p[i - 1], p[i]],
          L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = 0; s < L; s += 3.6) {
          n++;
          const u = s / L,
            off = (rnd(n, 1) - 0.5) * 6;
          k.cyl(
            a[0] + (b[0] - a[0]) * u + off,
            0.3,
            a[1] + (b[1] - a[1]) * u + (rnd(n, 2) - 0.5) * 4,
            2.9 + rnd(n, 3),
            2.5,
            0.45,
            6,
            [0xd8c49c, 0xcab48c, 0xe2d2ae][n % 3],
          );
        }
      }
    yield;
    // What always stands: a fire with two logs, a tent, a few firs and bushes.
    k.at(5, 0.2, 22, 0, () => {
      for (let i = 0; i < 7; i++)
        k.ball(Math.cos((i / 7) * TAU) * 3.2, 0.5, Math.sin((i / 7) * TAU) * 3.2, 1.1, stone, 0.8, 5, 3);
      k.at(0, 0.4, 0, 0.6, () => k.box(0, 0, 0, 5, 1.1, 1.2, dark));
      k.at(0, 0.4, 0, 2.2, () => k.box(0, 0.4, 0, 5, 1.1, 1.2, wood));
      glow(2.6, () => {
        k.part(0, KIND.FIRE, 0.2, [0, 1, 0]);
        k.cyl(0, 1, 0, 1.9, 0.05, 6, 5, 0xff8a2c);
        k.part(0, KIND.FIRE, 0.7, [0, 1, 0]);
        k.cyl(0.5, 1, 0.8, 1.1, 0.05, 4, 5, 0xffd060);
      });
      k.part(0);
    });
    k.at(-22, 0.2, 14, -1.15, () => {
      const c = (i) => (i % 2 ? 0xf0e2c4 : 0x5f90b8);
      for (let i = 0; i < 4; i++) {
        const x = -6 + i * 3;
        k.quad([x, 0, 5], [x + 3, 0, 5], [x + 3, 8, 0], [x, 8, 0], c(i));
        k.quad([x + 3, 0, -5], [x, 0, -5], [x, 8, 0], [x + 3, 8, 0], c(i));
      }
      k.tri([6, 0, 5], [6, 0, -5], [6, 8, 0], 0xd8c8a4);
      k.tri([6.05, 0, 2], [6.05, 0, -2], [6.05, 6, 0], dark);
    });
    for (const [x, z, h] of [
      [-84, 4, 19],
      [-78, 14, 15],
      [78, -30, 20],
      [70, -42, 15],
      [-58, -58, 17],
      [30, -84, 17],
      [-14, -90, 14],
      [-66, 62, 14],
    ]) {
      k.part(0);
      k.cyl(x, 0, z, 1.2, 0.9, 4, 5, 0x6a4a36);
      for (let i = 0; i < 3; i++)
        k.cyl(x, 3 + h * 0.2 * i, z, h * (0.3 - 0.07 * i), h * 0.03, h * 0.4, 7, [0x4f7d58, 0x588a60, 0x649a68][i]);
    }
    for (let i = 0; i < 22; i++) {
      const a = rnd(i, 21) * TAU * 1.7,
        r = 62 + 22 * rnd(i, 22),
        [bx, bz] = [Math.cos(a) * r, Math.sin(a) * r];
      if (Object.values(SPOT).some(([x, z, , w]) => Math.abs(bx - x) < w + 5 && Math.abs(bz - z) < w + 5)) continue;
      k.part(0, KIND.LEAF);
      k.ball(bx, 0.8, bz, 1.6 + 1.6 * rnd(i, 23), i % 2 ? 0xffffff : 0xdcdcdc, 0.7, 6, 3);
    }
    k.surf = [0.88, 0, 0, 1];

    const put = (id, fn) => {
      const [x, z, yaw] = SPOT[id];
      k.v = [step(id), 0, 0, 0];
      k.at(x, 0.3, z, yaw, fn);
    };
    yield;
    put('cottage', () => {
      house(17, 9, 14, plaster, 0xb8683c, { rise: 8.5, chimney: true, door: -3.5, win: [3.6] });
      k.box(3.6, 2.4, 8.2, 4, 1.2, 1.4, wood);
      for (const x of [2.4, 3.6, 4.8]) k.ball(x, 4, 8.3, 0.8, 0xf4b8c8, 1, 5, 3);
      barrel(9.4, 8.6);
    });
    yield;
    put('bakery', () => {
      house(19, 10, 15, 0xf6e0b4, 0x6f8fb0, { rise: 9, chimney: true, door: -5, win: [3.4], paint: 0xc88a34 });
      // an awning, a table of bread, the oven's round back
      for (let i = 0; i < 5; i++) {
        const x = -0.6 + i * 1.8;
        k.quad([x, 7, 12], [x + 1.8, 7, 12], [x + 1.8, 9.6, 7.6], [x, 9.6, 7.6], i % 2 ? 0xf8f0dc : 0xe0a040);
      }
      k.box(4, 0, 10.6, 9, 3, 3, wood);
      for (const x of [1.4, 4, 6.6]) k.ball(x, 3.5, 10.6, 1.2, 0xd89a4c, 0.7, 6, 3);
      k.ball(10.5, 0, -2, 5.4, 0xc0a894, 1, 8, 5);
    });
    yield;
    put('smithy', () => {
      // open to the player: posts, a roof, the forge glowing at the back
      k.part(0);
      k.box(0, 0, 0, 22, 1, 17, stone);
      k.part(0.2);
      k.box(0, 1, -7.4, 21, 10, 1.6, 0x9a9094);
      k.box(-9.6, 1, -2, 1.6, 10, 11, 0x9a9094);
      for (const x of [-9.6, 9.6]) k.box(x, 1, 7, 1.5, 10, 1.5, wood);
      k.box(4, 1, -4.4, 8, 5, 5, stone);
      k.box(4, 6, -5, 4.4, 14, 3.6, W3.homeDark(stone));
      glow(2.4, () => k.box(4, 3, -1.7, 4.6, 2.2, 0.5, 0xff7a2c));
      k.part(0.55);
      k.gable(11, 25, 6.5, 20, 0x5c6a80, 0x9a9094);
      k.part(0.85);
      k.box(-2, 1, 5, 2.4, 2.4, 1.8, dark);
      k.box(-2, 3.4, 5, 4.8, 1.4, 2, 0x5c6470);
      barrel(8, 10);
      smoke(4, 22, -5);
    });
    yield;
    put('market', () => {
      for (const [x, z, a, b] of [
        [-6, 0, 0x4f9aa0, 0],
        [7, -4, 0xe0a040, 0.4],
      ]) {
        k.part(b);
        for (const q of [-4.6, 4.6]) for (const e of [-3, 3]) k.box(x + q, 0, z + e, 0.8, e > 0 ? 8 : 10, 0.8, wood);
        k.box(x, 0, z + 1.4, 9.6, 3.6, 3.4, 0x9c6d44);
        k.part(b + 0.3);
        for (let i = 0; i < 6; i++) {
          const l = x - 5.7 + i * 1.9;
          k.quad(
            [l, 7.6, z + 5],
            [l + 1.9, 7.6, z + 5],
            [l + 1.9, 10.8, z - 3.8],
            [l, 10.8, z - 3.8],
            i % 2 ? 0xf8f0dc : a,
          );
          k.quad(
            [l, 6.6, z + 5.05],
            [l + 1.9, 6.6, z + 5.05],
            [l + 1.9, 7.6, z + 5],
            [l, 7.6, z + 5],
            i % 2 ? 0xf8f0dc : a,
          );
        }
        k.part(b + 0.6);
        for (let i = 0; i < 6; i++)
          k.ball(x - 3.8 + i * 1.5, 4.1, z + 1.6 + (i % 2), 0.9, [0xf08a30, 0x8ab04c, 0xf4c84a][i % 3], 1, 5, 3);
      }
    });
    // One statue for each boss, in pale stone; the shader shows the one that was beaten first (aV.w).
    yield;
    put('statue', () => {
      const st = 0xb8b2ac,
        gold = 0xe8b84a;
      k.cyl(0, 0, 0, 7.4, 7, 1.6, 8, stone);
      k.part(0.3);
      k.cyl(0, 1.6, 0, 5, 4.4, 5, 8, 0xc8beb0);
      k.cyl(0, 6.4, 0, 5.2, 5, 1.1, 8, stone);
      k.box(0, 3, 4.6, 5, 2, 0.6, gold);
      const S = { warden: 1, tidemother: 2, kiln: 3, briar: 4, king: 5 };
      const one = (id, fn) => {
        k.part(0.7, 20 + S[id], 0, [0, 7, 0]);
        k.at(0, 7.4, 0, 0, fn);
      };
      one('warden', () => {
        k.box(-1.7, 0, 0, 2.4, 4, 2.6, st);
        k.box(1.7, 0, 0, 2.4, 4, 2.6, st);
        k.box(0, 3.8, 0, 7.4, 6, 4, st, -0.7);
        k.cyl(0, 10, 0, 2.2, 1.8, 3.6, 7, st);
        for (const x of [-1, 1]) k.cyl(x * 2.4, 12, 0, 0.9, 0.1, 3.4, 4, gold);
        k.box(-4.4, 1.6, 2, 5, 7.4, 1, 0x9a948e);
        k.box(5.2, 0, 1, 0.9, 13, 0.9, 0x9a948e);
      });
      one('tidemother', () => {
        k.cyl(0, 0, 0, 5, 2, 8, 8, st);
        k.ball(0, 9, 0, 2.7, st);
        for (let i = 0; i < 6; i++)
          k.cyl(Math.cos(i * 1.05) * 4.4, 0, Math.sin(i * 1.05) * 3.6, 1.2, 0.3, 5 + (i % 2) * 3, 5, 0xa8b4b8);
        for (const x of [-1.8, 0, 1.8]) k.cyl(x, 11, 0, 0.6, 0.1, 3, 4, gold);
      });
      one('kiln', () => {
        k.box(-2.4, 0, 0, 3.2, 3.4, 3.4, st);
        k.box(2.4, 0, 0, 3.2, 3.4, 3.4, st);
        k.ball(0, 7, 0, 5.2, st, 0.95, 8, 5);
        k.cyl(0, 11, -0.6, 2.2, 1.6, 4, 7, 0x9a948e);
        k.box(0, 5.6, 4.6, 3.6, 2.6, 0.9, gold);
        for (const x of [-1, 1]) k.box(x * 5.8, 2.6, 0.6, 2.4, 6.4, 2.6, 0x9a948e);
      });
      one('briar', () => {
        k.cyl(0, 0, 0, 5.4, 1.3, 9, 9, st);
        k.ball(0, 10.4, 0, 2.2, st);
        for (let i = 0; i < 7; i++)
          k.cyl(Math.cos(i * 0.9) * 1.9, 11.6, Math.sin(i * 0.9) * 1.9, 0.6, 0.05, 3, 4, gold);
        for (const x of [-1, 1]) k.cyl(x * 4, 4, 1, 0.5, 0.9, 6, 5, 0x9a948e);
      });
      one('king', () => {
        k.cyl(0, 0, 0, 4.8, 2.2, 9.6, 8, st);
        k.ball(0, 11, 0, 2.3, st);
        k.cyl(0, 12.4, 0, 2.1, 2.5, 1.4, 7, gold);
        for (let i = 0; i < 5; i++)
          k.cyl(Math.cos(i * 1.256) * 2.2, 13.6, Math.sin(i * 1.256) * 2.2, 0.5, 0.05, 1.8, 4, gold);
        k.box(4.4, 0, 1.6, 0.9, 12, 0.9, 0x9a948e);
      });
    });
    k.v = [step('lamps'), 0, 0, 0];
    LAMPS.forEach(([x, z], i) => {
      k.part(i / LAMPS.length, 0, 0, [x, 0, z]);
      lamp(x, z);
    });
    yield;
    put('garden', () => {
      k.part(0);
      k.box(0, 0, 0, 27, 0.7, 18, 0x7a5638);
      for (let r = 0; r < 3; r++) {
        k.part(0.2 + r * 0.2);
        k.box(0, 0.5, -6 + r * 6, 25, 0.8, 3, 0x8c6644);
        for (let i = 0; i < 7; i++) {
          k.part(0.35 + r * 0.2, KIND.CROP, 0, [-10.5 + i * 3.5, 1, -6 + r * 6]);
          if (r === 1) k.ball(-10.5 + i * 3.5, 2, 0, 1.5, 0xf08a30, 0.8, 6, 3);
          else k.ball(-10.5 + i * 3.5, 1.9, -6 + r * 6, 1.6, r ? 0x9cc85c : 0x7ab050, 0.9, 6, 3);
        }
      }
      k.part(0.9);
      for (const x of [-14, -7, 0, 7, 14]) k.box(x, 0, -10, 0.8, 4, 0.8, wood);
      k.box(0, 2.6, -10, 28, 0.7, 0.5, 0xa87a50);
    });
    yield;
    put('inn', () => {
      house(24, 15, 17, plaster, 0xa8543c, { rise: 10, chimney: true, door: 0, win: [-7.4, 7.4], paint: 0x3f70ae });
      for (const x of [-7.4, 0, 7.4]) window(x, 10.6, 8.6);
      window(12.1, 10.6, 0, 1);
      k.box(0, 9, 8.8, 24, 0.8, 0.9, wood);
      k.box(14.2, 8, 7.5, 5, 0.6, 0.6, wood);
      k.box(15, 4.6, 7.5, 3.6, 3.2, 0.6, 0xe8b84a);
      k.box(-8, 0, 12.4, 7, 2.4, 2, 0x9c6d44);
      barrel(8, 12);
      barrel(11.6, 11.4, 0.9);
    });
    yield;
    put('mill', () => {
      k.part(0);
      k.cyl(0, 0, 0, 8.4, 8, 3, 9, stone);
      k.part(0.2);
      k.cyl(0, 3, 0, 7.2, 5.2, 19, 9, plaster);
      k.part(0.5);
      k.cyl(0, 21.6, 0, 6.6, 0.3, 8, 9, 0x4f8a8c);
      k.part(0.7);
      k.box(0, 3, 7, 4, 7, 1.4, dark);
      window(0, 14, 5.9);
      k.part(0.85, KIND.SAIL, 0, [0, 22, 7.6]);
      k.box(0, 21.2, 7.6, 1.8, 1.8, 2, dark);
      for (let i = 0; i < 4; i++) {
        const c = [1, 0, -1, 0][i],
          s = [0, 1, 0, -1][i],
          q = (l, w) => [c * l - s * w, 22 + s * l + c * w, 8.5];
        k.quad(q(1, -0.4), q(15, -0.4), q(15, 0.4), q(1, 0.4), wood);
        k.quad(q(4, 0.4), q(15, 0.4), q(15, 4.2), q(4, 3.6), 0xf4ead0);
        k.quad(q(4, 1.8), q(15, 1.8), q(15, 2.2), q(4, 2.2), 0xb08a5c);
      }
    });
    yield;
    put('pier', () => {
      for (let i = 0; i < 9; i++) {
        k.part(i / 9);
        k.box(0, -2.6, i * 3.6, 9, 1, 3.2, i % 2 ? 0xb08a60 : 0xa27c54);
        if (i % 3 === 2) for (const x of [-4.8, 4.8]) k.cyl(x, -13, i * 3.6, 0.9, 0.8, 14, 6, dark);
      }
      k.part(0.9);
      boat(-15, 16, 0.5, 0x4f86b0, 0xf6ead0);
      k.part(0.95);
      boat(17, 26, -0.4, 0xc88a44, 0);
    });
    yield;
    put('fishers', () => {
      k.part(0);
      for (const x of [-7, 7]) for (const z of [-5, 5]) k.cyl(x, -1, z, 0.9, 0.9, 6, 6, dark);
      k.box(0, 4, 0.8, 20, 1, 17, 0xa27c54);
      k.at(0, 4, -1, 0, () => {
        k.part(0.2);
        k.box(0, 1, 0, 14, 8.5, 11, 0x9cc0b8);
        k.part(0.55);
        k.gable(9.6, 17, 7.5, 14, 0xd0a860, 0x9cc0b8);
        k.part(0.85);
        k.box(-3, 1, 5.6, 3.6, 6.4, 0.7, dark);
        window(3, 3.6, 5.6);
        window(7.1, 3.6, 0, 1);
      });
      for (let i = 0; i < 4; i++) k.box(0, 0.4 + i, 12.6 - i * 1.1, 5, 0.8, 1.6, 0xb08a60);
      // fish on a line
      for (const x of [11, 19]) k.box(x, 0, 6, 0.7, 8, 0.7, wood);
      k.box(15, 7.4, 6, 9, 0.4, 0.4, wood);
      for (const x of [13, 15, 17]) k.ball(x, 5.8, 6, 0.9, 0xa8c0cc, 1.7, 5, 4);
    });
    yield;
    put('kiln', () => {
      k.part(0);
      k.cyl(0, 0, 0, 8.4, 8, 1.6, 9, stone);
      k.part(0.25);
      k.ball(0, 2, 0, 7.4, 0xc4835c, 1.25, 9, 6);
      k.part(0.5);
      k.cyl(0, 10, 0, 2.8, 2.2, 7, 7, 0xa86a48);
      glow(2.2, () => k.box(0, 1.6, 6.6, 3.8, 3.6, 1.4, 0xff8a3c));
      k.part(0.8);
      k.box(-11, 0, 6, 8, 2.6, 3, wood);
      for (const [x, h, c] of [
        [-13.4, 2.6, 0x4f9aa0],
        [-11, 3.4, 0xd8895c],
        [-8.6, 2.4, 0xf0e2c4],
      ]) {
        k.cyl(x, 2.6, 6, 0.8, 1.3, h * 0.6, 7, c, false);
        k.cyl(x, 2.6 + h * 0.6, 6, 1.3, 0.7, h * 0.4, 7, c);
      }
      smoke(0, 18, 0);
    });
    yield;
    // A round room with a green dome, a telescope through it, and a chart on a table outside.
    put('charts', () => {
      k.part(0);
      k.cyl(0, 0, 0, 8.2, 8, 1.2, 9, stone);
      k.part(0.2);
      k.cyl(0, 1.2, 0, 7, 6.8, 8, 9, plaster);
      k.cyl(0, 8.6, 0, 7.6, 7.6, 0.9, 9, wood);
      k.part(0.5);
      k.ball(0, 9.2, 0, 6.9, 0x3f8f86, 0.85, 9, 6);
      k.part(0.75);
      k.box(-1.6, 1.2, 6.5, 3.6, 6.2, 0.9, dark);
      window(3.4, 4, 5.9);
      const n = 7,
        ring = (t, r) =>
          Array.from({ length: n }, (_, i) => {
            const a = (-i * TAU) / n;
            return [2 + t * 7.4 + Math.cos(a) * r * 0.7, 12.4 + t * 7.4 - Math.cos(a) * r * 0.7, 1.4 + Math.sin(a) * r];
          });
      k.skin([ring(0, 1.7), ring(0.72, 1.4)], 0xe8b84a);
      k.skin([ring(0.72, 1.8), ring(1, 1.8)], 0x4a4f60);
      k.part(0.9);
      k.box(11, 0, 4.6, 6.4, 2.6, 4, wood);
      k.box(11, 2.7, 4.6, 5.4, 0.3, 3.2, 0xf4e6bc);
      k.box(10.2, 2.9, 4.4, 1.6, 0.2, 1.2, 0x5fa8b0);
      k.box(12.2, 2.9, 5.1, 1, 0.2, 0.9, 0xc85a44);
    });
    put('light', () => {
      k.part(0);
      k.cyl(0, -TOP - 3, 0, 11, 8.6, TOP + 3.4, 8, 0x8a8290);
      k.part(0.1);
      k.cyl(0, 0.2, 0, 6.6, 6.2, 2.2, 10, stone);
      for (let i = 0; i < 5; i++) {
        k.part(0.15 + i * 0.1);
        k.cyl(0, 2.4 + i * 5.2, 0, 5 - i * 0.42, 4.58 - i * 0.42, 5.2, 10, i % 2 ? 0xc84a38 : 0xf4ecdc);
      }
      k.part(0.7);
      k.cyl(0, 28.4, 0, 4.6, 4.8, 1, 10, 0x4a4f60);
      glow(2.6, () => k.cyl(0, 29.4, 0, 2, 2, 4.6, 8, 0xffd070));
      for (let i = 0; i < 5; i++)
        k.cyl(3 * Math.cos(i * 1.257), 29.4, 3 * Math.sin(i * 1.257), 0.3, 0.3, 4.6, 4, 0x4a4f60);
      k.part(0.85);
      k.cyl(0, 34, 0, 4.4, 0.4, 4, 10, 0xc84a38);
      k.ball(0, 38.4, 0, 0.8, 0xe8b84a, 1, 6, 4);
      k.box(0, 2.2, 4.8, 3, 5.4, 0.9, dark);
      window(0, 14.6, 3.9);
    });
    put('orchard', () => {
      let i = 0;
      for (const [x, z] of [
        [-13, -8],
        [1, -11],
        [14, -7],
        [-7, 5],
        [8, 6],
      ]) {
        k.part(i++ * 0.2, 0, 0, [x, 0, z]);
        tree(x, z, 15 + 2 * rnd(i, 40), true);
      }
      k.part(0.9);
      k.box(-0.5, 0, 9, 4, 2.4, 3, wood);
      for (const x of [-1.4, 0.4]) k.ball(x, 2.7, 9, 1, 0xf08a30, 1, 5, 3);
    });
    yield;
    put('tower', () => {
      k.part(0);
      k.box(0, 0, 0, 16, 2, 16, stone);
      k.part(0.15);
      k.box(0, 2, 0, 12.4, 24, 12.4, 0xd8ccb8, 0.7);
      k.part(0.35);
      k.box(0, 26, 0, 14, 1.4, 14, stone);
      for (const x of [-5, 5]) for (const z of [-5, 5]) k.box(x, 27, z, 1.8, 9, 1.8, 0xd8ccb8);
      k.part(0.55);
      glow(1.6, () => k.box(0, 27.6, 0, 1.6, 1, 1.6, 0xffc870));
      k.cyl(0, 29, 0, 3, 1.4, 4.6, 8, 0xe8b84a);
      k.box(0, 34.4, 0, 11, 1, 1, wood);
      k.part(0.75);
      k.box(0, 36, 0, 14, 1, 14, stone);
      k.cyl(0, 37, 0, 9.4, 0.2, 13, 4, 0x3f6fa0);
      k.part(0.9);
      k.box(0, 2, 6.2, 4.6, 8, 0.8, dark);
      window(0, 15, 6);
      k.cyl(0, 49, 0, 0.35, 0.3, 7, 4, dark);
      k.part(0.95, KIND.FLAG, 0, [0.4, 54, 0]);
      for (let i = 0; i < 3; i++) {
        const x = 0.4 + i * 2.4;
        k.quad([x, 52, 0], [x + 2.4, 52, 0], [x + 2.4, 55.6, 0], [x, 55.6, 0], 0xf2c04a);
        k.quad([x + 2.4, 52, 0], [x, 52, 0], [x, 55.6, 0], [x + 2.4, 55.6, 0], 0xf2c04a);
      }
    });
    // Poles and planks where something new waits to be looked at.
    for (const id in SPOT) {
      const [x, z, yaw, r] = SPOT[id];
      if (!r) continue;
      k.v = [step(id), 0, 0, 0];
      k.at(x, 0.3, z, yaw, () => {
        k.part(0, KIND.SITE);
        const w = r * 0.8;
        for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(a * w, 0, b * w * 0.8, 1.1, 15, 1.1, 0xb08a60);
        for (const y of [5.4, 11.4]) {
          k.box(0, y, w * 0.8, w * 2.3, 0.9, 1.6, 0xc8a070);
          k.box(w, y, 0, 1.6, 0.9, w * 1.8, 0xc8a070);
        }
        k.box(-w * 0.2, 0, 0, w * 1.1, 3, w * 0.7, 0xa39c98);
        k.box(-w * 0.1, 3, 0, w * 0.6, 2.4, w * 0.5, 0xb8b0aa);
      });
    }
    return k.done();
  }

  // ---------- the shader ----------
  const PARS = `attribute vec4 aV; attribute vec3 aHub; uniform vec2 uStep[${N}]; uniform vec3 uLawn, uLeafs; uniform float uCrop, uFruit, uHero;
    vec3 vgTurn(vec3 p) { if (aV.z > 1.5 && aV.z < 2.5) { float a = uTime * .55, c = cos(a), s = sin(a); p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c); } return p; }`;
  const VERT = `{ float kd = aV.z; vec2 st = aV.x < .5 ? vec2(1., 0.) : uStep[int(aV.x + .5)];
      float g = kd > 8.5 && kd < 9.5 ? st.y : st.x, k = clamp(g * 1.6 - aV.y * .6, 0., 1.);
      if (k < 1.) { float u = k - 1.; k = 1. + 2.7 * u * u * u + 1.7 * u * u; }
      vec3 q = transformed - aHub;
      if (kd > 20.5) k *= step(abs(kd - 20. - uHero), .5);
      else if (kd > 9.5 && kd < 10.5) q *= uCrop; else if (kd > 10.5 && kd < 11.5) q *= uFruit;
      else if (kd > .5 && kd < 1.5) { float t = fract(uTime * .11 + aV.w); q = q * (.45 + 1.1 * t) * smoothstep(0., .12, t) * smoothstep(1., .72, t) + vec3(9. * t * t + sin(uTime * .7 + t * 5.) * t, 24. * t, 0.); }
      else if (kd > 2.5 && kd < 3.5) q.y += .7 * sin(uTime * 1.3 + aV.w * 20.) + q.x * .04 * sin(uTime * .9 + aV.w * 9.);
      else if (kd > 3.5 && kd < 4.5) q *= vec3(1., 1. + .22 * sin(uTime * 9. + aV.w * 20.) + .1 * sin(uTime * 23.), 1.);
      else if (kd > 7.5 && kd < 8.5) q.z += sin(uTime * 3.4 - q.x * .7) * q.x * .16;
      q = vgTurn(q);
      if (kd > 4.5 && kd < 5.5) vColor.rgb = color.rgb * uLawn; else if (kd > 5.5 && kd < 6.5) vColor.rgb = color.rgb * uLeafs;
      transformed = aHub + q * k; }`;
  // lawn and leaves by season
  const LAWN = [0x86a05c, 0x86b84e, 0x9cbc4c, 0xb0a04c],
    LEAF = [0x7d8a5c, 0xf0b4c4, 0x6ca04c, 0xe09a3c];
  const uni = {};
  let steps = null, // [{ at, to }] growth of every step; to: 1 stands, 0 not there
    folk = [],
    tone = null,
    clock = 0,
    party = 0;
  let home = [0, 0, 1];
  const place = (x, z) => {
    const k = home[2] * Math.SQRT1_2;
    return [(cx + (x + z) * k) / U, (cz + (z - x) * k) / U];
  };
  // Puts the islet where this window can see it, with the foam round it, the gap in the clouds and the sharp place of the lens.
  function settle() {
    const q = spotOf();
    if (q.every((n, i) => n === home[i])) return;
    const a = q[0] / 24,
      b = (q[1] + W.SEA * 0.866 - OY) / 12;
    cx = ((a + b) / 2) * U;
    cz = ((b - a) / 2) * U;
    if (!W3.placeRing?.(cx, cz, 138 * q[2]) && W3.placeRing) return; // the sea is not there yet
    home = q;
    mesh.position.set(cx, W.SEA + TOP * q[2], cz);
    mesh.scale.setScalar(q[2]);
    W.inFocus.value.set(cx, cz, 2.9 * U * q[2]);
    W.homeClear?.set(q[0], 328 - q[1]);
    folk = [];
    M.refresh = true;
  }
  const FACE = -Math.PI / 4;

  function people() {
    const small = !!(W.gfx && !W.gfx.grass),
      was = new Map(folk.map((p) => [p.key, p]));
    let i = 0;
    folk = FOLK.filter(([id]) => !id || steps[step(id)].to)
      .slice(small ? -3 : 0)
      .map((f) => {
        const [id, x, z, a, act, tool, to] = f,
          key = id + f[1],
          n = FOLK.indexOf(f),
          p = was.get(key) || { key, guest: true, x: 0, y: 0, yaw: FACE + a, t: n * 1.7 };
        const [px, py] = place(x, z);
        if (!was.has(key)) Object.assign(p, { x: px, y: py });
        const away = place(x + Math.sin(a) * 9, z + Math.cos(a) * 9);
        return Object.assign(p, {
          i: i++,
          n,
          k: home[2],
          h: W.SEA + (TOP + (id === 'pier' ? -1.4 : 0.6)) * home[2],
          a: [px, py],
          b: to ? place(...to) : null,
          face: FACE + a,
          job: { act, tool, x: px, y: py, look: away, mid: [px, py], rx: 0.2, ry: 0.2, w: 1, by: [] },
        });
      });
    return folk;
  }

  const M = {
    get home() {
      return home;
    },
    get folk() {
      return folk;
    },
    get party() {
      return party;
    },
    // The middle of the islet on the 2D map plane, for a camera.
    get at() {
      return { sx: OX + home[0], sy: home[1], k: home[2] };
    },
    spot(id) {
      const s = SPOT[id];
      return s ? [s[0], s[1]] : [0, 0];
    },
    // What stands: ids at once, sites as poles and planks.
    show(ids, sites = []) {
      if (!steps) return;
      Village.STEPS.forEach((s, i) => {
        const q = steps[i + 1];
        q.to = ids.includes(s.id) && !sites.includes(s.id) ? 1 : 0;
        q.g = q.to;
        q.wait = 0;
        q.site = sites.includes(s.id) ? 1 : 0;
      });
      M.refresh = true;
    },
    // These grow now, one after another. Returns how long it takes, in s.
    raise(ids, gap = 0.9) {
      if (!steps) return 0;
      ids.forEach((id, i) => {
        const q = steps[step(id)];
        q.to = 1;
        q.g = 0;
        q.wait = 0.4 + i * gap;
        q.cue = true;
      });
      M.refresh = true;
      return 0.4 + ids.length * gap + 1.4;
    },
    init(w) {
      W = w;
      T = w.T;
      U = w.U;
      C = new T.Color();
      W.inFocus.value = new T.Vector3(0, 0, 0);
      steps = Array.from({ length: N }, () => ({ g: 0, to: 0, wait: 0, site: 0 }));
      Object.assign(uni, {
        uStep: { value: steps.map(() => new T.Vector2()) },
        uLawn: { value: new T.Color(LAWN[0]) },
        uLeafs: { value: new T.Color(LEAF[0]) },
        uCrop: { value: 1 },
        uFruit: { value: 1 },
        uHero: { value: 1 },
      });
    },
    *make() {
      const shape = yield* build();
      mesh = new T.Mesh(
        shape,
        W.mergedMat({
          key: 'village',
          snow: 0.95,
          uniforms: uni,
          vertPars: PARS,
          vertNormal: 'objectNormal = vgTurn(objectNormal);',
          vert: VERT,
          normal: 'diffuseColor.rgb *= .86 + .2 * w3noise(vW3P.xz * .09);',
          frag: `diffuseColor.rgb = mix(diffuseColor.rgb * .8, diffuseColor.rgb * vec3(.42, .52, .62), smoothstep(${W.SEA + 5}., ${W.SEA}., vW3P.y)); diffuseColor.rgb *= .93 + .12 * w3noise(vW3P.xz * .35);`,
        }),
      );
      mesh.rotation.y = Math.PI / 4;
      const depth = new T.MeshDepthMaterial();
      depth.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uni, { uTime: W.uniforms.uTime });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\nattribute vec3 color; uniform float uTime;\n${PARS}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\nvec4 vColor = vec4(1.);\n${VERT}`);
      };
      depth.customProgramCacheKey = () => 'village-depth';
      mesh.customDepthMaterial = depth;
      mesh.receiveShadow = true;
      mesh.userData.noMirror = true;
      mesh.name = 'village';
      W.scene.add(mesh);
      M.mesh = mesh;
      const fresh = Village.fresh();
      // One or two new things wait as a building site; an old profile that has earned many simply has them.
      if (!M.held) M.show(Village.built(), fresh.length < 3 ? fresh : []);
    },
    *rebuild(w, g, what) {
      if (!mesh) yield* M.make();
      else if (what.map && steps && mesh && !M.held) {
        const fresh = Village.fresh();
        M.show(Village.built(), fresh.length < 3 ? fresh : []);
      }
    },
    frame(w, g, time, dt) {
      if (g !== W.game) return;
      if (!mesh) return;
      settle();
      dt = Math.min(0.1, dt);
      clock += dt;
      party = Math.max(0, party - dt);
      if (M.refresh || M.fine !== !!W.gfx.grass) {
        M.refresh = false;
        M.fine = !!W.gfx.grass;
        people();
        mesh.castShadow = M.fine; // not on Fast
      }
      const s = W.season,
        e = tone === null ? 1 : 1 - Math.exp(-dt * 1.6);
      tone = s;
      uni.uLawn.value.lerp(C.set(LAWN[s]), e);
      uni.uLeafs.value.lerp(C.set(LEAF[s]), e);
      uni.uCrop.value += ((s ? 1 : 0.45) - uni.uCrop.value) * e;
      uni.uFruit.value += ((s > 1 ? 1 : 0) - uni.uFruit.value) * e; // summer and autumn
      uni.uHero.value = Math.max(1, Object.keys(Village.BOSS).indexOf(Profile.get().village.boss) + 1);
      steps.forEach((q, i) => {
        if (q.wait > 0) q.wait -= dt;
        else if (q.g < q.to) {
          if (q.cue) {
            q.cue = false;
            party = 2.6;
            M.onRise?.(Village.STEPS[i - 1]);
          }
          q.g = Math.min(1, q.g + dt / 1.1);
          if (q.g > 0.25) q.site = 0;
        }
        uni.uStep.value[i].set(q.g, q.site);
      });
      // light on the ground from lamps, fire and forge
      const l = (x, z, h, c, p, r) => {
        const [a, b] = place(x, z);
        W.light(a * U, W.SEA + (TOP + h) * home[2], b * U, c, p, r * home[2]);
      };
      l(5, 22, 6, 0xff9a40, 0.012 * (1 + 0.2 * Math.sin(clock * 9)), 60);
    },
  };
  W3.home = M;
  W3.register('village', M);
})();
