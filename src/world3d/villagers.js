// World 3D: the people of the keep. Between two waves they come out of the great gate, walk to things that already stand on the
// island (well, woodpile, camp, ponds, repaired ruins, new towers) and work there. A called wave sends them home, the gate
// comes down, and they watch from the wall. Drawing only: the rules never read any of it, and nothing here reads or moves the
// game's random numbers.
//
//   crew        everybody: { x, y (tiles), lift, yaw, st, job, ... }. st: 'in' (inside), 'watch' (on the wall), 'walk', 'act', 'home'
//   spots       what can be done on this island now: { act, x, y, look: [x, y], w: weight, tool, near }
//   ACTS        how each work looks: a function that sets the pose P for the time t
//   W3.places() the set pieces of nature.js ({ kind, c, r, x, y, yaw }); without it there are fewer things to do
// Two draws: the people (one shape with every hat and tool in it, the shader leaves out what a person does not have), and the
// gate with the snowman.
'use strict';

(() => {
  const W3 = globalThis.W3;
  if (!W3) return;
  const TAU = Math.PI * 2,
    FACE = -Math.PI / 4, // looking at the camera
    TALL = 14.4, // a grown person, world units (the shape itself is 12.4 high)
    G = 4, // cells of the walking grid in a tile
    WALK = 0.95, // tiles a second
    HOME_S = 3.6; // whoever is out when a wave is called is home after about this many seconds of the game
  let W = null,
    T = null,
    U = 34;

  // Our own random numbers.
  let seed = 20261230;
  const rnd = (a = 1, b) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const u = seed / 4294967296;
    return b === undefined ? u * a : a + u * (b - a);
  };
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const turnTo = (a, b) => {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  };
  const yawTo = (x, y) => Math.atan2(-y, x); // of a direction on the map

  // ---------- the shape ----------
  // What a person may wear or hold, one bit each. BODY is the person itself.
  const BIT = {};
  [
    'BODY',
    'STRAW',
    'WOOL',
    'FELT',
    'SCARF',
    'FUR',
    'BEARD',
    'BUN',
    'APRON',
    'HAMMER',
    'AXE',
    'BUCKET',
    'ROD',
    'SICKLE',
    'BROOM',
    'BASKET',
    'SHEAF',
    'BALL',
    'SEAT',
  ].forEach((k, i) => (BIT[k] = 2 ** i));
  const PROP = { GATE: 1, SNOW1: 2, SNOW2: 4, SNOW3: 8 };
  // Joints: 0 still, 1 and 2 the legs, 3 and 4 the arms, 5 the head, 6 what lies on the ground before the person.
  const HIP = 2.9,
    SHOULDER = 6.7,
    NECK = 7.5;
  class Shape {
    constructor() {
      this.P = [];
      this.N = [];
      this.C = [];
      this.S = [];
      this.B = [];
      this.on(0, 1, 0);
    }
    // What follows belongs to this joint and shows with this bit. paint: 1 the coat's colour, 2 that of scarf and hat, 3 hair.
    on(joint, bit, paint = 0) {
      this.bit = [joint, bit, paint];
      return this;
    }
    put(p, n, c, rough, glow) {
      this.P.push(p[0], p[1], p[2]);
      this.N.push(n[0], n[1], n[2]);
      this.C.push(c.r, c.g, c.b);
      this.S.push(rough, 0, glow, 0);
      this.B.push(...this.bit);
    }
    tri(a, b, c, na, nb, nc, col, rough = 0.9, glow = 0) {
      this.put(a, na, col, rough, glow);
      this.put(b, nb, col, rough, glow);
      this.put(c, nc, col, rough, glow);
    }
    // From a to b, as thick as ra and rb. caps: 1 closes the end b, 2 both.
    limb(a, b, ra, rb, hex, n = 6, caps = 1, rough = 0.9) {
      const c = new T.Color(hex),
        d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        L = Math.hypot(...d) || 1,
        k = d.map((v) => v / L),
        s = Math.abs(k[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0],
        cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]],
        u0 = cross(k, s),
        l = Math.hypot(...u0),
        u = u0.map((v) => v / l),
        v = cross(k, u),
        slope = (ra - rb) / L;
      const at = (i) => {
        const t = (i / n) * TAU,
          e = [0, 1, 2].map((j) => u[j] * Math.cos(t) + v[j] * Math.sin(t));
        return {
          a: e.map((q, j) => a[j] + q * ra),
          b: e.map((q, j) => b[j] + q * rb),
          n: e.map((q, j) => (q + k[j] * slope) / Math.hypot(1, slope)),
        };
      };
      const back = k.map((q) => -q);
      for (let i = 0; i < n; i++) {
        const p = at(i),
          q = at(i + 1);
        if (ra > 0) this.tri(p.a, q.a, p.b, p.n, q.n, p.n, c, rough);
        if (rb > 0) this.tri(q.a, q.b, p.b, q.n, q.n, p.n, c, rough);
        if (caps && rb > 0) this.tri(p.b, q.b, b, k, k, k, c, rough);
        if (caps > 1 && ra > 0) this.tri(q.a, p.a, a, back, back, back, c, rough);
      }
      return this;
    }
    ball(o, r, hex, n = 8, m = 5, rough = 0.85, from = 0, to = 1) {
      const c = new T.Color(hex),
        at = (i, j) => {
          const t = (i / n) * TAU,
            f = (from + ((to - from) * j) / m) * Math.PI,
            e = [Math.sin(f) * Math.cos(t), Math.cos(f), Math.sin(f) * Math.sin(t)],
            l = Math.hypot(e[0] / r[0], e[1] / r[1], e[2] / r[2]) || 1;
          return [e.map((q, k) => o[k] + q * r[k]), e.map((q, k) => q / r[k] / l)];
        };
      for (let j = 0; j < m; j++)
        for (let i = 0; i < n; i++) {
          const a = at(i, j),
            b = at(i + 1, j),
            d = at(i, j + 1),
            e = at(i + 1, j + 1);
          if (from > 0 || j > 0) this.tri(a[0], b[0], d[0], a[1], b[1], d[1], c, rough);
          if (to < 1 || j < m - 1) this.tri(b[0], e[0], d[0], b[1], e[1], d[1], c, rough);
        }
      return this;
    }
    box(o, s, hex, rough = 0.9) {
      const c = new T.Color(hex);
      for (let k = 0; k < 3; k++)
        for (const g of [-1, 1]) {
          const i = (k + 1) % 3,
            j = (k + 2) % 3,
            n = [0, 0, 0],
            at = (a, b) => {
              const p = [0, 0, 0];
              p[k] = o[k] + (g * s[k]) / 2;
              p[i] = o[i] + (a * s[i]) / 2;
              p[j] = o[j] + (b * s[j]) / 2;
              return p;
            };
          n[k] = g;
          const q = g > 0 ? [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)] : [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)];
          this.tri(q[0], q[1], q[2], n, n, n, c, rough);
          this.tri(q[0], q[2], q[3], n, n, n, c, rough);
        }
      return this;
    }
    done() {
      const g = new T.BufferGeometry();
      for (const [k, a, n] of [
        ['position', this.P, 3],
        ['normal', this.N, 3],
        ['color', this.C, 3],
        ['aSurf', this.S, 4],
        ['aBit', this.B, 3],
      ])
        g.setAttribute(k, new T.Float32BufferAttribute(a, n));
      g.userData.loose = true; // its numbers mean something to the shader: not to be packed
      g.userData.keep = true;
      return g;
    }
  }
  // Facing +x, feet at 0, about 12 units tall with a large head, like the other toys of this world.
  function personShape() {
    const s = new Shape(),
      SKIN = 0xf2bf98,
      BOOT = 0x5a3c2a,
      WOOD = 0xa87848,
      IRON = 0xaab4c2,
      DARK = 0x2a1c18;
    for (const z of [-1, 1]) {
      s.on(z < 0 ? 1 : 2, BIT.BODY).limb([0, HIP + 0.3, z], [0.05, 0.9, z], 0.85, 0.75, 0x6a5444, 5, 0);
      s.box([0.35, 0.5, z], [2.1, 1, 1.35], BOOT);
    }
    s.on(0, BIT.BODY, 1);
    s.limb([0, 2.3, 0], [0, 5, 0], 2.35, 1.95, 0xffffff, 9, 0);
    s.limb([0, 5, 0], [0, 7.6, 0], 1.95, 1.15, 0xffffff, 9, 1);
    s.on(0, BIT.BODY).limb([0, 4.5, 0], [0, 5.1, 0], 2.12, 2.04, 0x6b442a, 9, 0); // belt
    for (const z of [-1, 1]) {
      s.on(z < 0 ? 3 : 4, BIT.BODY, 1).limb([0, SHOULDER, z * 1.45], [0, 4, z * 2], 0.85, 0.72, 0xffffff, 5, 0);
      s.on(z < 0 ? 3 : 4, BIT.BODY).ball([0, 3.6, z * 2.05], [0.8, 0.8, 0.8], SKIN, 5, 3);
    }
    s.on(5, BIT.BODY).ball([0.1, 9.6, 0], [2.35, 2.3, 2.35], SKIN, 10, 6, 0.75);
    for (const z of [-1, 1]) {
      s.box([2.28, 9.7, z * 0.82], [0.3, 0.85, 0.5], DARK, 0.4);
      s.box([2.1, 8.85, z * 1.45], [0.3, 0.45, 0.6], 0xf09a80);
    }
    s.ball([2.5, 9.15, 0], [0.45, 0.4, 0.42], 0xeaa582, 5, 2);
    s.on(5, BIT.BODY, 3).ball([-0.3, 9.95, 0], [2.42, 2.4, 2.55], 0xffffff, 8, 3, 0.95, 0, 0.5); // hair
    s.on(5, BIT.BUN, 3).ball([-2.2, 10.6, 0], [1.2, 1.2, 1.2], 0xffffff, 6, 4);
    s.on(5, BIT.BEARD, 3).limb([1.35, 9, 0], [1.9, 6.2, 0], 1.55, 0.3, 0xffffff, 6, 0);
    // hats
    s.on(5, BIT.STRAW).limb([0, 10.9, 0], [0, 11.3, 0], 3.9, 3.6, 0xe8c878, 10, 2);
    s.limb([0, 11.2, 0], [0, 13, 0], 2.1, 1.7, 0xf0d48c, 8, 1);
    s.on(5, BIT.STRAW, 2).limb([0, 11.25, 0], [0, 11.95, 0], 2.25, 2.1, 0xffffff, 8, 0);
    s.on(5, BIT.WOOL, 2).ball([-0.1, 10.3, 0], [2.65, 2.9, 2.65], 0xffffff, 8, 3, 0.95, 0, 0.5);
    s.on(5, BIT.WOOL).limb([-0.1, 10, 0], [-0.1, 10.9, 0], 2.8, 2.75, 0xf6eee0, 8, 0);
    s.ball([-0.2, 13.5, 0], [0.95, 0.95, 0.95], 0xf6eee0, 5, 3);
    s.on(5, BIT.FELT, 2).limb([0, 10.8, 0], [-0.9, 14.4, 0], 2.5, 0.25, 0xffffff, 8, 1);
    s.limb([0, 10.6, 0], [0, 11, 0], 3.05, 2.7, 0xffffff, 8, 2);
    s.on(0, BIT.SCARF, 2).limb([0, 6.9, 0], [0.1, 7.9, 0], 1.75, 1.6, 0xffffff, 7, 1);
    s.limb([1.5, 7.2, 0.7], [1.85, 4.9, 1.1], 0.5, 0.6, 0xffffff, 4, 1);
    s.on(0, BIT.FUR).limb([0, 2.1, 0], [0, 3, 0], 2.65, 2.5, 0xf4ece0, 9, 0);
    s.on(0, BIT.APRON).limb([0.42, 2.5, 0], [0.36, 6.4, 0], 2.08, 1.35, 0xf4ead6, 7, 0);
    // tools, in the right hand
    s.on(4, BIT.HAMMER).limb([-1.2, 3.5, 2.1], [3.4, 3.5, 2.1], 0.32, 0.32, WOOD, 4, 2);
    s.box([3.3, 3.5, 2.1], [1.3, 2.9, 1.3], IRON, 0.4);
    s.on(4, BIT.AXE).limb([-1.4, 3.5, 2.1], [5, 3.5, 2.1], 0.32, 0.3, WOOD, 4, 2);
    s.box([4.4, 2.7, 2.1], [1.7, 2.3, 0.5], IRON, 0.4);
    s.on(4, BIT.BUCKET).limb([0, 0.7, 2.3], [0, 2.7, 2.3], 0.95, 1.25, WOOD, 7, 0);
    s.limb([0, 2.2, 2.3], [0, 2.25, 2.3], 1.1, 1.1, 0x7cc4ea, 7, 1, 0.2);
    s.box([0, 3.2, 2.3], [0.2, 1.1, 0.2], IRON, 0.4);
    s.on(4, BIT.ROD).limb([-1.2, 3.4, 2.1], [10.5, 5.4, 2.1], 0.26, 0.1, WOOD, 4, 0);
    s.on(4, BIT.SICKLE);
    for (let i = 0; i < 4; i++) {
      const p = (k) => [2.2 + 1.9 * Math.sin(k * 0.75), 3.5 - 1.7 + 1.7 * Math.cos(k * 0.75), 2.1];
      s.limb(p(i), p(i + 1), 0.42 - i * 0.07, 0.35 - i * 0.07, IRON, 4, 0, 0.35);
    }
    s.limb([-0.8, 3.5, 2.1], [2.2, 3.5, 2.1], 0.34, 0.34, WOOD, 4, 1);
    s.on(4, BIT.BROOM).limb([-3.4, 3.9, 1.6], [6.2, 3, 1.6], 0.28, 0.28, WOOD, 4, 1);
    s.limb([5.6, 3.05, 1.6], [8.4, 2.8, 1.6], 0.5, 1.3, 0xd8b058, 5, 1);
    s.on(0, BIT.BASKET).limb([2.9, 3.4, 0], [2.9, 5.3, 0], 1.35, 1.9, 0xc08a4c, 7, 1);
    for (const [x, z, c] of [
      [2.3, -0.7, 0xf08a30],
      [3.5, 0.1, 0xf4c84a],
      [2.6, 0.9, 0xf08a30],
    ])
      s.ball([x, 5.5, z], [0.85, 0.75, 0.85], c, 5, 3);
    s.on(0, BIT.SHEAF).limb([2.7, 2.6, 0], [2.7, 5, 0], 1.5, 0.75, 0xe0b850, 6, 0);
    s.limb([2.7, 5, 0], [2.7, 8, 0], 0.75, 1.9, 0xf0cc68, 6, 1);
    s.on(0, BIT.SEAT).limb([-0.6, 1.1, -2.4], [-0.6, 1.1, 2.4], 1.25, 1.25, 0x8a6040, 6, 2);
    s.on(6, BIT.BALL).ball([0, 1, 0], [1, 1, 1], 0xf4f8ff, 9, 6, 0.8);
    return s.done();
  }
  // The gate of the keep in its own measure (it hangs from the top of the arch: y 0 down to -24), and a snowman 13 units tall.
  function propShape() {
    const s = new Shape(),
      wood = [0x8a5a34, 0x7a4e2c, 0x946238];
    s.on(0, PROP.GATE);
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 2.75,
        top = -24 + 14.5 + Math.sqrt(Math.max(4, 90 - x * x));
      s.box([x, (top - 24) / 2, 0], [2.6, top + 24, 1.1], wood[i % 3]);
    }
    for (const y of [-19.5, -11.5]) s.box([0, y, 0.55], [19.4, 1.2, 0.7], 0x5c6470, 0.5);
    for (const x of [-5.5, 0, 5.5]) for (const y of [-19.5, -11.5]) s.box([x, y, 1], [0.8, 0.8, 0.5], 0xe8b84a, 0.4);
    const SNOW = 0xf2f6ff;
    s.on(0, PROP.SNOW1).ball([0, 2.6, 0], [3.4, 3, 3.4], SNOW, 10, 6);
    s.on(0, PROP.SNOW2).ball([0, 7, 0], [2.4, 2.3, 2.4], SNOW, 9, 6);
    s.on(0, PROP.SNOW3).ball([0, 10.4, 0], [1.8, 1.7, 1.8], SNOW, 9, 6);
    s.limb([1.5, 10.3, 0], [4, 10.1, 0], 0.42, 0.05, 0xf08a30, 5, 0);
    for (const z of [-0.6, 0.6]) s.box([1.62, 10.9, z], [0.3, 0.45, 0.35], 0x20181c);
    s.limb([0, 8.9, 0], [0, 9.6, 0], 1.75, 1.7, 0x3f7fc0, 8, 1);
    s.limb([0, 11.6, 0], [0, 13.6, 0], 1.75, 1.3, 0x6a4a34, 8, 1);
    for (const z of [-1, 1]) s.limb([0, 7.6, z * 2], [0.8, 9.4, z * 5], 0.22, 0.1, 0x5a4030, 4, 0);
    return s.done();
  }

  // ---------- the shader ----------
  // iPose: left leg forward, left arm, right arm, leaning forward. iHead: turned, nodding, arms outwards, legs forward (sitting).
  // iA: the coat's colour and the bits; iB: the colour of hat and scarf, and the size of what lies in front; iC: the hair.
  const PARS = `attribute vec3 aBit, iC; attribute vec4 iPose, iHead, iA, iB;
    vec2 vlSpin(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
    vec3 vlBend(vec3 p, float at) { // at 1: a place, 0: a direction
      float j = aBit.x;
      if (j > 5.5) { p = p * mix(1., iB.w, at) + vec3(at * (2.6 + iB.w), 0., 0.); return p; }
      if (j > .5 && j < 2.5) { p.y -= ${HIP} * at; p.xy = vlSpin(p.xy, (j < 1.5 ? iPose.x : -iPose.x) + iHead.w); p.y += ${HIP} * at; return p; }
      if (j > 4.5) { p.y -= ${NECK} * at; p.xy = vlSpin(p.xy, iHead.y); p.xz = vlSpin(p.xz, -iHead.x); p.y += ${NECK} * at; }
      else if (j > 2.5) { float side = j < 3.5 ? -1. : 1.; p.y -= ${SHOULDER} * at; p.xy = vlSpin(p.xy, j < 3.5 ? iPose.y : iPose.z); p.z += side * iHead.z * abs(p.y) * at; p.y += ${SHOULDER} * at; }
      p.y -= ${HIP} * at; p.xy = vlSpin(p.xy, -iPose.w); p.y += ${HIP} * at; return p; }`;
  const BEND =
    'transformed = mod(floor(iA.w / aBit.y + .0001), 2.) < .5 ? vec3(0., -.5, 0.) : vlBend(transformed, 1.);';
  const PAINT = 'if (aBit.z > .5) vColor.rgb = color.rgb * (aBit.z < 1.5 ? iA.rgb : (aBit.z < 2.5 ? iB.rgb : iC));';

  // ---------- what the people look like ----------
  // coat and trim (hat, scarf) by season: winter, spring, summer, autumn. Foes are red, violet and green with a black outline,
  // so nobody here is.
  const LOOKS = [
    { coat: [0x3f6fb4, 0x4a86c8, 0x3f7fcc, 0x3f70ae], trim: [0xf2c04a, 0xf6e6c0, 0x3f70ae, 0xf0b040], hair: 0x5a3a24 },
    {
      coat: [0xc88a34, 0xe0a040, 0xd87a4c, 0xe0b060],
      trim: [0x4f88c0, 0x6fa8d8, 0xe89a50, 0x3f70ae],
      hair: 0xa8622c,
      wear: BIT.BUN | BIT.APRON,
    },
    {
      coat: [0x2f8088, 0x3a989c, 0x2f9aa0, 0x2f8088],
      trim: [0xeca03c, 0xf0d080, 0xf4c04a, 0xf4d070],
      hair: 0x2c2224,
      kid: true,
    },
    {
      coat: [0xc8687c, 0xe07c90, 0xe87890, 0x3a8a94],
      trim: [0x9c84d4, 0xfff0dc, 0x6fa8d8, 0xf6e2b0],
      hair: 0xe0b060,
      kid: true,
      wear: BIT.BUN,
    },
    {
      coat: [0x6a5a50, 0x86684c, 0x7a5a44, 0x5c6a80],
      trim: [0x4aa0a4, 0xc8a060, 0xe0c080, 0xe8a848],
      hair: 0xe8e4e0,
      wear: BIT.BEARD,
    },
    {
      coat: [0x4c78a0, 0x4a78b0, 0x4068a8, 0x4a7cb0],
      trim: [0xe88aa0, 0xe890a0, 0xe88aa0, 0xf4e0c0],
      hair: 0x6a3a20,
      wear: BIT.BUN | BIT.APRON,
    },
    { coat: [0xd8b470, 0x5f90b8, 0x3f8ab0, 0x4f88a8], trim: [0x3f6fb4, 0x4a78a8, 0xd8a040, 0x3f5f8a], hair: 0x3a2a20 },
  ];
  const HATS = [BIT.WOOL | BIT.SCARF | BIT.FUR, BIT.FELT, BIT.STRAW, BIT.FELT | BIT.SCARF];
  const wears = (p, s) => {
    const L = p.look;
    let m = BIT.BODY | (L.wear || 0) | HATS[s];
    if (L.wear & BIT.BUN && s === 1) m &= ~BIT.FELT; // hair in the spring sun
    if (s === 0 && L.wear & BIT.APRON) m &= ~BIT.APRON;
    return m;
  };

  // ---------- the walking grid ----------
  let game = null,
    cols = 0,
    rows = 0,
    cost = null, // of a cell; 0: nobody walks there
    gate = null, // { in, out, mid: [x, y] tiles, yaw, y } of the great gate
    wall = [], // places on the wall: { x, y, lift }
    spots = [],
    blocks = null; // the set pieces that stand
  const cellOf = (x, y) => clamp(Math.floor(y * G), 0, rows - 1) * cols + clamp(Math.floor(x * G), 0, cols - 1),
    at = (i) => [((i % cols) + 0.5) / G, (Math.floor(i / cols) + 0.5) / G];
  const free = (x, y) => x > 0 && y > 0 && x < cols / G && y < rows / G && cost[cellOf(x, y)] > 0;
  function makeGrid() {
    cols = W.COLS * G;
    rows = W.ROWS * G;
    if (!cost || cost.length !== cols * rows) cost = new Float32Array(cols * rows);
    const taken = new Set(game.towers.map((t) => t.c + ',' + t.r));
    blocks = (W3.places ? W3.places() : []).filter((q) => !taken.has(q.c + ',' + q.r));
    const solid = (c, r) => BLOCKS[c + ',' + r] || RUINS.has(c + ',' + r) || taken.has(c + ',' + r);
    for (let r = 0; r < W.ROWS; r++)
      for (let c = 0; c < W.COLS; c++) {
        const wallTile = solid(c, r),
          road = game.path.cells.has(c + ',' + r),
          tight = !wallTile && !road && [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => solid(c + i, r + j)));
        for (let j = 0; j < G; j++)
          for (let i = 0; i < G; i++) {
            const x = c + (i + 0.5) / G,
              y = r + (j + 0.5) / G;
            let k = wallTile ? 0 : road ? 0.75 : 1;
            if (k && !road && W.islandSD(x, y) > -0.5) k = 0;
            if (k && tight) {
              // trees and rocks reach a little over the edge of their tile
              const near = (a, b) => (a || b) && solid(c + a, r + b),
                a = i === 0 ? -1 : i === G - 1 ? 1 : 0,
                b = j === 0 ? -1 : j === G - 1 ? 1 : 0;
              if (near(a, 0) || near(0, b)) k = 2.4;
            }
            cost[(r * G + j) * cols + c * G + i] = k;
          }
      }
    for (const q of blocks) stamp(q.x, q.y, q.kind === 'thicket' || q.kind === 'copse' ? 0.44 : 0.36);
    if (gate) stamp(gate.at[0], gate.at[1], 0.6);
  }
  function stamp(x, y, r) {
    for (let j = Math.floor((y - r) * G); j <= (y + r) * G; j++)
      for (let i = Math.floor((x - r) * G); i <= (x + r) * G; i++)
        if (i >= 0 && j >= 0 && i < cols && j < rows && Math.hypot((i + 0.5) / G - x, (j + 0.5) / G - y) < r)
          cost[j * cols + i] = 0;
  }
  // The free cell nearest to a place, at most `far` tiles away.
  function nearest(x, y, far = 1.5) {
    let best = -1,
      d = far;
    const r = Math.ceil(far * G),
      ci = Math.floor(x * G),
      cj = Math.floor(y * G);
    for (let j = Math.max(0, cj - r); j <= Math.min(rows - 1, cj + r); j++)
      for (let i = Math.max(0, ci - r); i <= Math.min(cols - 1, ci + r); i++) {
        if (!(cost[j * cols + i] > 0)) continue;
        const e = Math.hypot((i + 0.5) / G - x, (j + 0.5) / G - y);
        if (e < d) {
          d = e;
          best = j * cols + i;
        }
      }
    return best;
  }
  const sight = (a, b) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * G * 1.6);
    for (let i = 0; i <= n; i++) {
      const k = cost[cellOf(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)];
      if (!(k > 0 && k < 2)) return false;
    }
    return true;
  };
  // The way from one place to another: [[x, y], ...] in tiles, or null. About a millisecond, so only one in a picture.
  let G_ = null,
    from = null,
    heap = [];
  function route(x0, y0, x1, y1) {
    const a = nearest(x0, y0),
      b = nearest(x1, y1, 0.8);
    if (a < 0 || b < 0) return null;
    if (!G_ || G_.length !== cost.length) {
      G_ = new Float32Array(cost.length);
      from = new Int32Array(cost.length);
    }
    G_.fill(1e9);
    const bx = b % cols,
      by = Math.floor(b / cols),
      guess = (i) => 0.75 * Math.hypot((i % cols) - bx, Math.floor(i / cols) - by);
    heap.length = 0;
    const push = (i, f) => {
      let n = heap.length;
      heap.push([f, i]);
      while (n > 0) {
        const u = (n - 1) >> 1;
        if (heap[u][0] <= heap[n][0]) break;
        [heap[u], heap[n]] = [heap[n], heap[u]];
        n = u;
      }
    };
    const pop = () => {
      const top = heap[0],
        last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let n = 0; ;) {
          let k = n * 2 + 1;
          if (k >= heap.length) break;
          if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++;
          if (heap[n][0] <= heap[k][0]) break;
          [heap[k], heap[n]] = [heap[n], heap[k]];
          n = k;
        }
      }
      return top;
    };
    G_[a] = 0;
    from[a] = -1;
    push(a, guess(a));
    let found = false;
    while (heap.length) {
      const [f, i] = pop();
      if (i === b) {
        found = true;
        break;
      }
      if (f > G_[i] + guess(i) + 1e-3) continue;
      const cx = i % cols,
        cy = Math.floor(i / cols);
      for (let dy = -1; dy < 2; dy++)
        for (let dx = -1; dx < 2; dx++) {
          const x = cx + dx,
            y = cy + dy,
            j = y * cols + x;
          if ((!dx && !dy) || x < 0 || y < 0 || x >= cols || y >= rows || !(cost[j] > 0)) continue;
          if (dx && dy && !(cost[cy * cols + x] > 0 && cost[y * cols + cx] > 0)) continue;
          const g = G_[i] + (dx && dy ? 1.414 : 1) * cost[j];
          if (g < G_[j] - 1e-4) {
            G_[j] = g;
            from[j] = i;
            push(j, g + guess(j));
          }
        }
    }
    if (!found) return null;
    const way = [];
    for (let i = b; i >= 0; i = from[i]) way.push(at(i));
    way.reverse();
    // Straight wherever nothing is in between.
    const out = [];
    for (let i = 0; i < way.length - 1;) {
      let k = Math.min(way.length - 1, i + 14);
      while (k > i + 1 && !sight(way[i], way[k])) k--;
      out.push(way[k]);
      i = k;
    }
    if (!out.length) out.push(way[0]);
    return out;
  }

  // ---------- the gate and the wall ----------
  function findGate() {
    const p = game.path.points,
      z = p[p.length - 1],
      lm = W.modules.find((m) => m.name === 'landmarks'),
      keep = lm && lm.S && lm.S.keep;
    if (!keep || !keep.matrixWorld || !z) return false;
    keep.updateMatrixWorld && keep.updateMatrixWorld(true);
    const v = new T.Vector3(),
      to = (x, y, q) => {
        v.set(x, y, q).applyMatrix4(keep.matrixWorld);
        return [v.x / U, v.z / U, v.y];
      };
    const o = to(-1, 0, 10.2),
      out = to(-1, 0, 23),
      dx = out[0] - o[0],
      dy = out[1] - o[1];
    gate = { at: [z.x, z.y], in: to(-1, 0, 1), mid: o, out, top: to(-1, 24, 10.2)[2], yaw: Math.atan2(dx, dy) };
    wall = [
      [-9.2, 9.6],
      [5, 9.6],
      [-2, 9.6],
      [1.5, 9.6],
      [-5.6, 9.6],
      [11.4, 2.6],
      [11.4, -2.4],
    ].map(([x, q]) => {
      const w = to(x, 35.4, q);
      return { x: w[0], y: w[1], h: w[2] };
    });
    return true;
  }

  // ---------- things to do ----------
  const SC = 1.2; // the set pieces' size in nature.js
  const beside = (q, dx, dz) => {
    const c = Math.cos(q.yaw || 0),
      s = Math.sin(q.yaw || 0);
    return [q.x + (SC * (dx * c + dz * s)) / U, q.y + (SC * (dz * c - dx * s)) / U];
  };
  // At each set piece: [act, where to stand, what to look at, weight by season (winter, spring, summer, autumn), tool].
  const WORK = {
    camp: [
      ['warm', [17, 13], [9, 8], [5, 3, 2, 4]],
      ['warm', [8, 18], [9, 8], [5, 3, 2, 4]],
      ['warm', [19, 4], [9, 8], [2, 1, 1, 2]],
    ],
    woodpile: [['chop', [15.5, 11], [9.5, 8.5], [5, 3, 3, 5], 'AXE']],
    well: [['draw', [8, 12], [0, 0], [2, 4, 5, 3], 'BUCKET']],
    scarecrow: [
      ['reap', [13, 16], [2, 4], [0, 0, 1, 7], 'SICKLE'],
      ['carry', [-6, 17], [0, 0], [0, 0, 1, 6], 'SHEAF'],
      ['sow', [13, 16], [2, 4], [0, 6, 0, 0], 'BASKET'],
      ['water', [13, 16], [2, 4], [0, 1, 6, 0], 'BUCKET'],
    ],
    hives: [['look', [14, 10], [0, 0], [0, 3, 3, 2]]],
    haycart: [['carry', [12, 14], [0, 0], [1, 1, 3, 6], 'SHEAF']],
    trunk: [['sit', [6, 13], [16, 24], [1, 3, 3, 3]]],
    signpost: [['look', [9, 11], [0, 0], [2, 2, 2, 2]]],
    stones: [['look', [16, 14], [0, 0], [1, 2, 2, 2]]],
    ruin: [['look', [17, 15], [0, 0], [2, 2, 2, 2]]],
    stump: [
      ['sweep', [15, 12], [4, 4], [3, 3, 3, 4], 'BROOM'],
      ['sit', [4, 17], [14, 30], [1, 2, 2, 2]],
    ],
    statue: [['sweep', [14, 13], [0, 0], [3, 3, 3, 3], 'BROOM']],
    deadlamp: [['look', [12, 13], [4, 4], [2, 2, 2, 2]]],
    float: [['look', [15, 14], [0, 0], [2, 2, 2, 2]]],
    columns2: [['look', [15, 14], [0, 0], [1, 1, 1, 1]]],
    vent: [
      ['warm', [15, 13], [0, 0], [4, 2, 1, 2]],
      ['warm', [-3, 18], [0, 0], [3, 1, 1, 2]],
    ],
    forge: [['hammer', [8, 11], [0, 0], [5, 5, 5, 5], 'HAMMER']],
    stilts: [['sweep', [14, 14], [0, 0], [2, 3, 3, 3], 'BROOM']],
    nets: [['mend', [11, 13], [0, 0], [3, 4, 4, 4]]],
    driftwood: [['gather', [13, 12], [0, 0], [3, 3, 3, 3], 'BASKET']],
    boardwalk: [['look', [13, 13], [20, 22], [1, 2, 2, 2]]],
  };
  // One spot of nature.js has a picture for each season.
  const SPOT = [
    [['snowman', [16, 4], [0, 0], [9, 0, 0, 0]]],
    [
      ['eat', [13, 6], [0, 0], [0, 5, 0, 0]],
      ['eat', [2, 14], [0, 0], [0, 4, 0, 0]],
    ],
    [
      ['eat', [13, 6], [0, 0], [0, 0, 6, 0]],
      ['eat', [2, 14], [0, 0], [0, 0, 5, 0]],
    ],
    [
      ['sweep', [13, 12], [0, 0], [0, 0, 0, 5], 'BROOM'],
      ['jump', [-3, 13], [0, 0], [0, 0, 0, 5]],
    ],
  ];
  // What somebody does at a building that was repaired.
  const CRAFT = {
    forge: ['hammer', 'HAMMER'],
    mine: ['gather', 'BASKET'],
    mill: ['carry', 'SHEAF'],
    watch: ['look', ''],
    shrine: ['bow', ''],
    chapel: ['bow', ''],
    ballista: ['mend', 'HAMMER'],
  };
  function findSpots() {
    spots = [];
    const s = W.season,
      add = (act, x, y, look, w, tool, more) => {
        const i = nearest(x, y, 0.5);
        if (i < 0 || !(w > 0)) return;
        const p = cost[cellOf(x, y)] > 0 ? [x, y] : at(i);
        spots.push({ act, x: p[0], y: p[1], look, w, tool: tool || '', by: null, dead: false, ...more });
      };
    for (const q of blocks)
      for (const [act, a, b, w, tool] of (q.kind === 'spot' ? SPOT[s] : WORK[q.kind]) || []) {
        const [x, y] = beside(q, ...a);
        add(act, x, y, beside(q, ...b), w[s], tool);
      }
    for (const o of game.ruins || []) {
      const c = o.level && CRAFT[o.kind];
      if (!c) continue;
      const p = [
        [0.72, 0.2],
        [0.2, 0.72],
        [0.6, 0.6],
        [-0.72, 0.2],
        [0.2, -0.72],
      ].find(([dx, dy]) => free(o.x + dx, o.y + dy));
      if (p) add(c[0], o.x + p[0], o.y + p[1], [o.x, o.y], 7, c[1]);
    }
    // Ponds: a fisher on the bank; ice carries.
    const hot = (W.look && W.look(W.biome).kind && W.look(W.biome).kind[0]) > 0;
    let fish = 0,
      ice = 0;
    if (!hot)
      for (const k in BLOCKS) {
        if (BLOCKS[k] !== 'water') continue;
        const [c, r] = k.split(',').map(Number);
        if (!s && ice < 2 && W.maskAt('water', c + 0.5, r + 0.5) > 0.9) {
          const wide =
            BLOCKS[c + 1 + ',' + r] === 'water' ? [0.5, 0] : BLOCKS[c + ',' + (r + 1)] === 'water' ? [0, 0.5] : null;
          const shore = wide && nearest(c + 0.5 + wide[0], r + 0.5 + wide[1], 1.7);
          if (wide && shore >= 0) {
            const p = at(shore);
            ice++;
            add('skate', p[0], p[1], [c + 0.5 + wide[0], r + 0.5 + wide[1]], 8, '', {
              mid: [c + 0.5 + wide[0], r + 0.5 + wide[1]],
              rx: 0.3 + wide[0],
              ry: 0.3 + wide[1],
            });
          }
        }
        if (s && fish < 4)
          for (const [dx, dy] of [
            [-1, 0],
            [0, -1],
            [1, 0],
            [0, 1],
          ]) {
            const x = c + 0.5 + dx * 0.68,
              y = r + 0.5 + dy * 0.68;
            if (!free(x, y) || game.path.cells.has(Math.floor(x) + ',' + Math.floor(y))) continue;
            fish++;
            add('fish', x, y, [c + 0.5, r + 0.5], 3, 'ROD');
            break;
          }
      }
    // The road is swept, and two talk near the gate: every island has that.
    const pts = game.path.points,
      n = pts.length;
    for (const f of [0.93, 0.78, 0.6]) {
      const p = pts[Math.floor((n - 1) * f)];
      if (p) add('sweep', p.x + 0.12, p.y + 0.12, [p.x + 1, p.y + 1], 1.5, 'BROOM');
    }
    if (gate) {
      const [x, y] = gate.out,
        dx = gate.out[0] - gate.mid[0],
        dy = gate.out[1] - gate.mid[1],
        l = Math.hypot(dx, dy) || 1,
        e = [dx / l, dy / l],
        a = [x + e[0] * 0.5 - e[1] * 0.75, y + e[1] * 0.5 + e[0] * 0.75],
        b = [a[0] + e[0] * 0.42, a[1] + e[1] * 0.42];
      if (free(...a) && free(...b)) {
        add('talk', a[0], a[1], b, 3);
        add('talk', b[0], b[1], a, 3);
      }
    }
    // Children play where there is room.
    for (let i = 0, k = 0; i < 60 && k < 3; i++) {
      const x = rnd(1, W.COLS - 1),
        y = rnd(1, W.ROWS - 1);
      let ok = !gate || Math.hypot(x - gate.out[0], y - gate.out[1]) < 9;
      for (let j = 0; ok && j < 8; j++)
        ok = free(x + 0.62 * Math.cos((j * TAU) / 8), y + 0.62 * Math.sin((j * TAU) / 8)) && !onRoad(x, y);
      if (!ok) continue;
      k++;
      add('tag', x, y, [x, y], 6, '', { mid: [x, y], kids: true, room: 2 });
    }
  }
  const onRoad = (x, y) => game.path.cells.has(Math.floor(x) + ',' + Math.floor(y));

  // The island of the title; isTitle while its camera visits the home village (village_ui.js).
  const menu = (g = game) => !!(g.isW3Menu || g.isTitle);

  // ---------- poses ----------
  // P: what the joints should do; it is followed softly, except hop, spin and what is set in `fast`.
  const P = {};
  const rest = () => {
    P.leg = P.lean = P.turn = P.nod = P.sit = P.hop = P.sq = P.ball = 0;
    P.l = P.r = 0.06;
    P.out = 0.18;
    P.fast = 0;
    P.tool = undefined;
  };
  const cyc = (t, s) => (((t / s) % 1) + 1) % 1;
  // A blow: up slowly, down at once. 0 raised .. 1 struck.
  const blow = (u) => (u < 0.55 ? 1 - W.smooth(0, 0.5, u) : u < 0.68 ? (u - 0.55) / 0.13 : 1);
  const strike = (p, t, s, hit) => {
    const u = cyc(t, s),
      k = blow(u);
    if (u >= 0.68 && !p.struck) {
      p.struck = true;
      hit && hit();
    } else if (u < 0.6) p.struck = false;
    return k;
  };
  const ACTS = {
    chop(p, t) {
      const k = strike(p, t, 1.5, () => dust(p, 0.42, 3, 5, 0xe0b476));
      P.l = P.r = 2.7 - 1.9 * k;
      P.lean = -0.12 + 0.5 * k;
      P.out = -0.25;
      P.fast = 1;
    },
    hammer(p, t) {
      const k = strike(p, t, 0.62, () => {
        if (p.job.site) sound(p.x, p.y, 'fall_wood', -15, 5);
        dust(p, 0.4, 2, 6, p.job.site ? 0xe8d8b0 : 0xffb050);
      });
      P.r = 2.3 - 1.4 * k;
      P.l = 0.7;
      P.lean = 0.1 + 0.18 * k;
      P.nod = -0.15;
      P.fast = 1;
    },
    mend(p, t) {
      P.lean = 0.45;
      P.l = 1.1 + 0.2 * Math.sin(t * 5);
      P.r = 1.1 - 0.25 * Math.sin(t * 5);
      P.nod = -0.2;
    },
    draw(p, t) {
      const u = cyc(t, 5);
      if (u < 0.6) {
        P.tool = '';
        P.r = 1.2 + 0.6 * Math.sin(t * 5);
        P.l = 1.2 + 0.6 * Math.cos(t * 5);
        P.lean = 0.12 + 0.08 * Math.sin(t * 5);
      } else {
        P.r = 0.5;
        P.lean = -0.1;
        P.turn = 0.4;
      }
    },
    reap(p, t) {
      if (cyc(t, 6) > 0.8) wipe(t);
      else {
        P.lean = 0.75;
        P.r = 1.15 + 0.6 * Math.sin(t * 4.4);
        P.l = 0.9;
        P.turn = 0.25 * Math.sin(t * 4.4);
      }
    },
    sow(p, t) {
      P.r = 0.9 + 0.8 * Math.sin(t * 2.6);
      P.out = 0.2 + 0.4 * Math.max(0, Math.sin(t * 2.6));
      P.l = 0.9;
      P.nod = -0.25;
    },
    water(p, t) {
      P.lean = 0.35;
      P.r = 1.25 + 0.14 * Math.sin(t * 3);
      P.l = 0.8;
      P.nod = -0.2;
      p.drip = (p.drip || 0) + 1;
      if (p.drip % 9 === 0) dust(p, 0.36, 1, 3, 0x9adcf4);
    },
    carry(p, t) {
      if (cyc(t, 4.4) < 0.4) {
        P.lean = 0.85;
        P.l = P.r = 0.9;
      } else {
        P.l = P.r = 1.15;
        P.lean = -0.14;
        P.sq = 0.03 * Math.sin(t * 6);
      }
    },
    gather(p, t) {
      if (cyc(t, 3.4) < 0.5) {
        P.lean = 0.9;
        P.r = 1 + 0.4 * Math.sin(t * 7);
        P.l = 0.7;
      } else {
        P.l = P.r = 1.05;
        P.nod = -0.1;
      }
    },
    sweep(p, t) {
      const s = Math.sin(t * 3.4);
      P.l = 0.95 + 0.25 * s;
      P.r = 0.62 + 0.25 * s;
      P.out = -0.1;
      P.lean = 0.18;
      P.sway = 0.35 * s;
      if (s > 0.97 && !p.struck) {
        p.struck = true;
        dust(p, 0.45, 2, 2, W.season ? 0xd8c8a0 : 0xf0f4ff);
      } else if (s < 0) p.struck = false;
    },
    warm(p, t) {
      P.sit = 1;
      P.l = 1.25 + 0.07 * Math.sin(t * 9) * (Math.sin(t * 0.9) > 0 ? 1 : 0);
      P.r = 1.25 - 0.07 * Math.sin(t * 9) * (Math.sin(t * 0.9) > 0 ? 1 : 0);
      P.out = -0.12;
      P.turn = 0.45 * Math.sin(t * 0.5 + p.i * 2);
      P.nod = 0.06 * Math.sin(t * 1.1);
    },
    sit(p, t) {
      P.sit = 1;
      P.l = P.r = 0.55;
      P.turn = 0.6 * Math.sin(t * 0.6 + p.i);
      P.leg = 0.25 * Math.sin(t * 3);
      P.nod = 0.08;
    },
    eat(p, t) {
      P.sit = 1;
      const u = cyc(t + p.i, 3);
      P.r = u < 0.4 ? 2.3 : 0.9;
      P.l = 0.7;
      P.turn = u > 0.5 ? 0.5 * Math.sin(t) : 0;
      if (u < 0.4) P.nod = 0.06 * Math.sin(t * 14);
    },
    fish(p, t) {
      P.sit = 1;
      const u = cyc(t, 7.5);
      P.r = 1.2 + 0.03 * Math.sin(t * 2);
      P.l = 1;
      P.nod = -0.1;
      if (u > 0.82) {
        // a bite
        P.r = 1.7 + 0.18 * Math.sin(t * 22);
        P.lean = -0.25;
        P.fast = 0.5;
        if (!p.struck) dust(p, 0.62, 5, 6, 0xc8ecfa);
        p.struck = true;
      } else p.struck = false;
    },
    look(p, t) {
      if (cyc(t + p.i, 5) < 0.6) {
        P.r = 2.35;
        P.out = -0.2;
        P.turn = 0.5 * Math.sin(t * 1.1);
      } else {
        P.l = P.r = 0.35;
        P.out = 0.55;
        P.nod = 0.16;
      }
    },
    bow(p, t) {
      P.lean = 0.42 + 0.2 * Math.sin(t * 0.9);
      P.l = P.r = 1.1;
      P.out = -0.4;
      P.nod = -0.25;
    },
    admire(p, t) {
      P.nod = 0.3;
      P.l = P.r = 0.3;
      P.out = 0.6;
      if (t > 0.9) {
        P.nod = 0.15 + 0.14 * Math.sin(t * 8);
      }
    },
    talk(p, t) {
      const mine = Math.sin(t * 0.9 + (p.job.w2 ? Math.PI : 0)) > 0;
      if (mine) {
        P.r = 1.1 + 0.5 * Math.sin(t * 5);
        P.l = 0.8 + 0.4 * Math.sin(t * 4.1 + 1);
        P.nod = 0.06 * Math.sin(t * 8);
      } else {
        P.nod = 0.1 * Math.sin(t * 3);
        P.l = P.r = 0.35;
      }
      P.out = 0.3;
    },
    jump(p, t) {
      const u = cyc(t, 0.85);
      P.hop = Math.sin(Math.min(1, u / 0.7) * Math.PI) * 5;
      P.l = P.r = 2.5;
      P.out = 0.4;
      P.fast = 1;
      if (u > 0.7 && !p.struck) {
        p.struck = true;
        P.sq = 0.2;
        dust(p, 0.05, 5, 7, [0xffffff, 0xf4b8c8, 0xf0d060, 0xe8803a][W.season]);
      } else if (u < 0.6) p.struck = false;
    },
    // Round and round: the second child runs after the first.
    tag(p, t) {
      const a = t * 2.5 - (p.job.w2 ? 0.9 : 0) + Math.sin(t * 0.7) * 0.8,
        [mx, my] = p.job.mid;
      circle(p, mx, my, 0.5, 0.5, a, 0.14);
      stride(p, 11 * t, 0.8);
      P.l = P.r = p.job.w2 ? 1.5 : 2.6 + 0.3 * Math.sin(t * 13);
      P.lean = 0.2;
    },
    skate(p, t) {
      const u = Math.min(1, t / 1.6),
        a = t * 1.15 + (p.job.w2 ? Math.PI : 0),
        [mx, my] = p.job.mid;
      circle(p, mx, my, p.job.rx * u, p.job.ry * u, a, u);
      P.leg = 0.55 * Math.sin(t * 2.6);
      P.l = 0.3 + 0.3 * Math.sin(t * 1.3);
      P.r = 0.3 - 0.3 * Math.sin(t * 1.3);
      P.out = 1.1;
      P.lean = 0.22;
      p.ice = u;
      if (cyc(t, 6) > 0.84) P.spin = cyc(t, 6) * TAU * 6.25; // a turn on one leg
    },
    // A ball is rolled until it is large enough, three times; then the snowman stands and is looked at.
    snowman(p, t) {
      const S = snow;
      if (!S.at) {
        // where there is room to roll, away from the cliff
        const room = (x, y) => {
          let n = 0;
          for (let i = 0; i < 8; i++)
            if (free(x + 0.8 * Math.cos((i * TAU) / 8), y + 0.8 * Math.sin((i * TAU) / 8))) n++;
          return free(x, y) ? n : -1;
        };
        let best = -1;
        for (let i = 0; i < 8; i++) {
          const x = p.job.x + 0.55 * Math.cos((i * TAU) / 8),
            y = p.job.y + 0.55 * Math.sin((i * TAU) / 8),
            n = room(x, y);
          if (n > best) {
            best = n;
            S.at = [x, y];
          }
        }
        S.at = S.at || [p.job.x, p.job.y];
        S.k = 0;
      }
      const step = Math.min(2, Math.floor(S.k)),
        done = S.k >= 3;
      if (done) {
        ACTS.cheer(p, t);
        return;
      }
      S.k += p.dt / 4.2;
      const u = S.k - step,
        a = 1.9 * u * TAU * 0.6 + step * 2,
        r = 0.55 * (1 - W.smooth(0.55, 0.92, u)) + 0.2;
      if (Math.floor(S.k) > step) {
        p.struck = false;
        dust(p, 0.3, 6, 6, 0xffffff);
        return;
      }
      const x = S.at[0] + Math.cos(a) * r,
        y = S.at[1] + Math.sin(a) * r;
      circle(p, x, y, 0, 0, a, 0.2);
      stride(p, t * 7, 0.45);
      P.lean = 0.55;
      P.l = P.r = 1.3;
      P.out = -0.1;
      P.ball = [3, 2.3, 1.7][step] * (0.35 + 0.65 * W.smooth(0, 0.75, u));
      P.tool = 'BALL';
    },
    cheer(p, t) {
      P.l = 2.7 + 0.25 * Math.sin(t * 12);
      P.r = 2.7 - 0.25 * Math.sin(t * 12);
      P.out = 0.35;
      P.hop = Math.abs(Math.sin(t * 6.2 + p.i)) * 3.4;
      P.fast = 1;
    },
    watch(p, t) {
      P.turn = 0.5 * Math.sin(t * 0.5 + p.i * 1.7);
      P.l = P.r = 0.9;
      P.nod = -0.12;
    },
    worry(p, t) {
      P.l = P.r = 2.35;
      P.out = -0.12;
      P.turn = 0.3 * Math.sin(t * 5) * (Math.sin(t * 0.8 + p.i) > 0 ? 1 : 0);
      P.lean = 0.12;
      P.nod = -0.2;
    },
    duck(p, t) {
      P.sit = 0.7;
      P.l = P.r = 2.5;
      P.out = -0.15;
      P.nod = -0.4;
      P.lean = 0.3 + 0.02 * Math.sin(t * 40);
    },
    fright(p, t) {
      P.hop = Math.sin(clamp(t / 0.3) * Math.PI) * 4;
      P.l = P.r = 2.6;
      P.out = 0.5;
      P.fast = 1;
    },
  };
  function wipe(t) {
    P.r = 2.3 + 0.12 * Math.sin(t * 7);
    P.l = 0.4;
    P.out = -0.1;
    P.nod = 0.1;
  }
  function stride(p, ph, k) {
    P.leg = Math.sin(ph) * k;
    P.hop = Math.abs(Math.cos(ph)) * k * 1.1;
    P.fast = Math.max(P.fast, 0.7);
  }
  // Along an ellipse, looking where it goes. k: how firmly the person holds to it (1 at once).
  function circle(p, mx, my, rx, ry, a, k) {
    const x = mx + Math.cos(a) * rx,
      y = my + Math.sin(a) * ry,
      dx = x - p.x,
      dy = y - p.y,
      e = k >= 1 ? 1 : 1 - Math.pow(1 - k, p.dt * 60);
    p.x += dx * e;
    p.y += dy * e;
    p.want = yawTo(-Math.sin(a) * (rx || 1), Math.cos(a) * (ry || 1));
  }

  // ---------- small effects and sounds ----------
  let K = null; // the toolkit of fx.js
  W3.fxParts = W3.fxParts || [];
  W3.fxParts.push({
    init(k) {
      K = k;
    },
    clear() {},
    frame() {},
    on: {},
  });
  // n bits fly up `far` tiles in front of a person, z units over the ground.
  function dust(p, far, n, z, hex) {
    if (!K || !K.chips || tiny || p.guest) return; // the islet of the home village has another height
    const q = proj(p.x + Math.cos(p.yaw) * far, p.y - Math.sin(p.yaw) * far);
    K.chips(q.sx, q.sy, z, n, 26, hex, 0.55);
  }
  function sound(x, y, id, db, semis) {
    if (!globalThis.Sfx || !Sfx.cue || !game.live) return;
    const q = proj(x, y);
    Sfx.cue(id, { sx: q.sx, sy: q.sy, db, semis: semis + rnd(-1, 1), cat: 'ui' });
  }

  // ---------- the crew ----------
  const crew = [],
    snow = { at: null, k: 0, melt: 1 };
  let tiny = false, // the level Fast
    mood = 1, // share of the lives that are left
    doorK = 0, // the gate: 0 up, 1 down
    party = 0, // seconds of cheering left
    scare = 0, // seconds of ducking left
    clock = 0,
    routed = false, // one way a picture
    stale = false; // the grid no longer fits the island
  const PEOPLE = 7,
    FEW = 3,
    GUESTS = 16; // of the home village
  function muster() {
    crew.length = 0;
    LOOKS.forEach((look, i) => {
      crew.push({
        i,
        look,
        kid: !!look.kid,
        size: (look.kid ? 0.72 : [1, 0.96, 1, 1, 0.94, 0.95, 1.05][i]) * TALL,
        x: 0,
        y: 0,
        h: 0,
        yaw: FACE,
        want: FACE,
        st: 'in',
        t: 0,
        wait: 0.4 + i * 0.55,
        job: null,
        way: null,
        ph: rnd(TAU),
        show: 0,
        season: W.season,
        dt: 0,
        ice: 0,
        spin: 0,
        tap: null,
        taps: 0,
        s: { leg: 0, l: 0, r: 0, lean: 0, turn: 0, nod: 0, out: 0.2, sit: 0, hop: 0, sq: 0 },
      });
    });
  }
  const drop = (p) => {
    if (p.job && p.job.by) p.job.by = p.job.by.filter((q) => q !== p);
    p.job = null;
  };
  // Peace: they may be out, and long enough to be worth the walk.
  const peace = () =>
    !game.waveActive &&
    !game.over &&
    !menu() &&
    !(game.autoStartAt !== undefined && game.autoStartAt - game.gameTime < 9000);
  const quota = () => {
    const n = tiny ? FEW : PEOPLE;
    return mood > 0.6 ? n : mood > 0.3 ? Math.ceil(n * 0.6) : Math.min(n, 2);
  };
  // The next thing to do for somebody: what lies near and fits the season comes first.
  function choose(p) {
    let sum = 0;
    const list = [];
    for (const s of spots) {
      const by = s.by || (s.by = []);
      if (s.dead || by.length >= (s.room || 1) || s === p.last) continue;
      if (s.kids && !p.kid) continue;
      let w = s.w;
      if (p.kid)
        w *=
          { chop: 0, hammer: 0, reap: 0, sweep: 0.2, bow: 0.3, snowman: 3, skate: 3, jump: 4, tag: 1, draw: 0.3 }[
            s.act
          ] ?? 0.6;
      else if (s.act === 'jump') w = 0;
      if (s.act === 'snowman' && snow.k >= 3) w = 0;
      if (s.kids && mood < 0.5) w = 0;
      const d = Math.hypot(s.x - p.x, s.y - p.y),
        far = Math.hypot(s.x - gate.out[0], s.y - gate.out[1]);
      w /= 1 + (d / (mood < 0.5 ? 2.5 : 7)) ** 2;
      if (far > 13) w *= 0.3;
      w *= 0.4 + (s.x + s.y) / 32; // small things show best in the front
      if (by.length) w *= 4; // come and play
      if (s.act === 'talk') {
        const other = spots.find((q) => q !== s && q.act === 'talk');
        if (other && other.by && other.by.length) w *= 6;
      }
      if (w > 0) list.push([s, (sum += w)]);
    }
    const u = rnd(sum),
      q = list.find((e) => e[1] >= u);
    return q ? q[0] : null;
  }
  function send(p, job, run = 0) {
    const way = route(p.x, p.y, job.x, job.y);
    routed = true;
    if (!way) {
      job.dead = true;
      return false;
    }
    drop(p);
    way[way.length - 1] = [job.x, job.y];
    if (p.st === 'in') way.unshift(gate.out.slice(0, 2));
    p.job = p.last = job;
    (job.by = job.by || []).push(p);
    p.second = job.by.length > 1;
    p.way = way;
    p.st = 'walk';
    p.run = run;
    p.t = 0;
    return true;
  }
  function goHome(p) {
    const way = route(p.x, p.y, gate.out[0], gate.out[1]) || [gate.out];
    routed = true;
    drop(p);
    way.push(gate.out.slice(0, 2), gate.in.slice(0, 2));
    let L = 0,
      a = [p.x, p.y];
    for (const q of way) {
      L += Math.hypot(q[0] - a[0], q[1] - a[1]);
      a = q;
    }
    p.way = way;
    p.st = 'home';
    p.pace = clamp(L / HOME_S, 2.4, 6.5);
    p.t = 0;
  }
  // Along the way; true at its end.
  function go(p, v, dt) {
    let left = v * dt;
    while (p.way.length && left > 0) {
      const q = p.way[0],
        dx = q[0] - p.x,
        dy = q[1] - p.y,
        d = Math.hypot(dx, dy);
      if (d <= left) {
        p.x = q[0];
        p.y = q[1];
        left -= d;
        p.way.shift();
      } else {
        p.x += (dx / d) * left;
        p.y += (dy / d) * left;
        p.want = yawTo(dx, dy);
        left = 0;
      }
    }
    p.ph += dt * (4.5 + v * 3.6) * (p.kid ? 1.35 : 1);
    return !p.way.length;
  }
  const foeNear = (p, r) => {
    for (const e of game.enemies)
      if (e.hp > 0 && e.travel > 0 && !e.leaked && Math.abs(e.x - p.x) < r && Math.abs(e.y - p.y) < r) return true;
    return false;
  };
  function step(p, dt, calm) {
    p.dt = dt;
    p.t += dt;
    p.ice = 0;
    P.spin = P.sway = 0;
    rest();
    let show = 1;
    if (p.st === 'in') {
      show = 0;
      if (calm && p.i < quota() && p.t > p.wait) {
        if (!routed) {
          p.x = gate.in[0];
          p.y = gate.in[1];
          const job = choose(p);
          if (!job || !send(p, job)) p.wait = p.t + 1;
          else {
            p.show = 0.3;
            p.yaw = p.want = gate.yaw - Math.PI / 2;
          }
        }
      } else if (!calm && p.t > 1.1 + p.i * 0.25 && !game.over) {
        p.st = 'watch';
        p.t = 0;
        p.show = 0;
      } else if (calm && p.i >= quota() && p.t > 1.5) {
        p.st = 'watch';
        p.t = 0;
      }
    } else if (p.st === 'watch') {
      const w = wall[p.i % wall.length];
      p.x = w.x;
      p.y = w.y;
      p.want = menu() ? FACE : FACE + 0.35 * Math.sin(clock * 0.3 + p.i * 2.2);
      if (party > 0) ACTS.cheer(p, clock);
      else if (scare > 0) ACTS.duck(p, clock);
      else if (mood < 0.35 && !menu()) ACTS.worry(p, clock);
      else ACTS.watch(p, clock);
      if (calm && party <= 0 && p.i < quota()) {
        if (p.leave === undefined) p.leave = p.t + 0.1 + p.i * 0.35;
        if (p.t > p.leave) show = 0;
        if (p.show < 0.02 && p.t > p.leave) {
          p.st = 'in';
          p.t = 0;
          p.wait = 0.5;
          p.leave = undefined;
        }
      } else p.leave = undefined;
      if (game.over && !(party > 0)) show = mood > 0 ? 1 : 0;
    } else if (!calm && p.st !== 'home') {
      // a wave is called: a jump, whatever was in the hands falls, and home
      if (!p.fled) {
        p.fled = 0.12 + rnd(0.3);
        p.t = 0;
      }
      if (p.t < p.fled + 0.25 || routed) {
        if (p.t > p.fled) ACTS.fright(p, p.t - p.fled);
        P.tool = '';
      } else goHome(p);
    } else if (p.st === 'home') {
      const fast = Math.max(1, Math.min(3, game.speed || 1));
      stride(p, p.ph, 0.95);
      P.l = 2.5 + 0.4 * Math.sin(p.ph * 2);
      P.r = 2.5 - 0.4 * Math.sin(p.ph * 2);
      P.out = 0.4;
      P.lean = 0.22;
      if (go(p, p.pace * (calm ? 1 : fast), dt)) {
        p.st = 'in';
        p.t = 0;
        p.wait = 0.8 + p.i * 0.3;
        p.fled = 0;
        show = 0;
      } else if (foeNear(p, 0.9)) {
        // never between the player's towers and a foe: a dive into the grass, and inside by the back door
        show = 0;
        if (p.show < 0.05) {
          p.st = 'in';
          p.t = 0;
          p.wait = 1;
          p.fled = 0;
        }
      }
    } else if (p.st === 'walk') {
      const v = (p.run || (mood < 0.35 ? 0.7 : 1) * WALK * (p.kid ? 1.5 : 1)) * (p.i === 4 ? 0.85 : 1);
      stride(p, p.ph, p.run ? 0.9 : p.kid ? 0.75 : 0.55);
      P.l = -P.leg * 0.9;
      P.r = P.leg * 0.9;
      if (mood < 0.35) {
        P.nod = -0.35;
        P.lean = 0.1;
      }
      const tool = p.job.tool;
      if (tool === 'BASKET' || tool === 'SHEAF') P.l = P.r = 1.05;
      if (tool === 'ROD' || tool === 'BROOM' || tool === 'AXE') P.r = 2 + 0.05 * Math.sin(p.ph);
      if (go(p, v, dt)) {
        p.st = 'act';
        p.t = 0;
        p.struck = false;
        p.len = p.job.len || rnd(9, 17) * (p.job.act === 'snowman' ? 1.6 : 1);
      }
    } else if (p.st === 'act') {
      const j = p.job;
      if (j.look) p.want = yawTo(j.look[0] - p.x, j.look[1] - p.y);
      if (Math.abs(j.look[0] - p.x) + Math.abs(j.look[1] - p.y) < 0.02) p.want = FACE;
      j.w2 = p.second;
      ACTS[j.act](p, p.t);
      if (p.t > p.len && !routed) {
        if (j.site && j.act === 'hammer') {
          j.act = 'admire';
          j.tool = '';
          p.t = 0;
          p.len = 2.4;
        } else {
          const next = p.i < quota() ? choose(p) : null;
          if (!next || !send(p, next)) {
            if (p.i >= quota()) goHome(p);
            else p.len = p.t + 2;
          }
        }
      }
    }
    if (calm) p.fled = p.st === 'home' ? p.fled : 0;
    // A tap: a jump and a wave, whatever else goes on.
    if (p.tap) {
      const q = p.tap;
      q.t += dt;
      const u = q.t;
      if (u > q.len) p.tap = null;
      else {
        const sit = P.sit;
        P.leg = P.lean = 0;
        P.sit = u < 0.1 || q.kind === 'nod' ? sit : 0;
        P.tool = p.st === 'act' || p.st === 'walk' ? undefined : '';
        P.hop = u < 0.42 ? Math.sin((u / 0.42) * Math.PI) * 6 : 0;
        P.sq = u > 0.42 && u < 0.6 ? 0.16 * Math.sin(((u - 0.42) / 0.18) * Math.PI) : 0;
        P.fast = 1;
        P.out = 0.35;
        P.l = 0.3;
        P.r = 2.75 + 0.35 * Math.sin(u * 16);
        P.nod = 0.12;
        if (q.kind === 'spin') {
          P.spin = W.smooth(0, 0.5, u) * TAU;
          P.l = P.r = u < 0.5 ? 1.6 : 2.7 + 0.3 * Math.sin(u * 16);
          P.out = 0.8;
        } else if (q.kind === 'bow') {
          P.hop *= 0.4;
          P.lean = 0.75 * W.smooth(0.4, 0.6, u) * (1 - W.smooth(1.1, 1.3, u));
          P.r = u > 0.4 ? 1.2 : 0.4;
        }
        p.want = FACE;
      }
    }
    // The gate is at a height of its own.
    follow(p, dt);
    p.show += (show - p.show) * (1 - Math.exp(-dt * (show ? 14 : 18)));
    if (p.season !== W.season && (!W.turn || !W.turn.at || !(W.turn.at(p.x, p.y) < 0.4) || p.st === 'in'))
      p.season = W.season;
  }

  // Somebody of the home village (village.js): works in one place, or carries things between two.
  function guest(p, dt) {
    if (!p.s) {
      const n = (p.n * 3 + 1) % LOOKS.length;
      p.look = LOOKS[n];
      p.kid = !!p.look.kid;
      p.size = (p.kid ? 0.72 : 1) * TALL * 0.62 * p.k;
      p.st = 'act';
      p.show = 1;
      p.taps = 0;
      p.s = { leg: 0, l: 0, r: 0, lean: 0, turn: 0, nod: 0, out: 0, sit: 0, hop: 0, sq: 0 };
    }
    p.dt = dt;
    p.t += dt;
    p.season = W.season;
    p.want = p.face;
    P.spin = P.sway = 0;
    rest();
    if (p.tap) {
      p.tap.t += dt;
      ACTS.cheer(p, clock);
      p.want = FACE;
      if (p.tap.t > p.tap.len) p.tap = null;
    } else if (W3.home.party > 0) {
      ACTS.cheer(p, clock);
      p.want = FACE;
    } else if (p.b) {
      // there, a rest, back, a rest
      const far = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) || 1,
        walk = far / 0.7,
        u = cyc(p.t, 2 * walk + 9),
        at = u * (2 * walk + 9),
        there = clamp(at / walk) - clamp((at - walk - 4.5) / walk),
        goes = at < walk ? 1 : at > walk + 4.5 && at < 2 * walk + 4.5 ? -1 : 0;
      p.x = p.a[0] + (p.b[0] - p.a[0]) * there;
      p.y = p.a[1] + (p.b[1] - p.a[1]) * there;
      if (goes) {
        p.want = yawTo((p.b[0] - p.a[0]) * goes, (p.b[1] - p.a[1]) * goes);
        stride(p, p.t * 9, 0.6);
        P.l = P.r = 1.15;
      } else ACTS[p.job.act](p, p.t);
    } else {
      const x = p.x,
        y = p.y;
      ACTS[p.job.act](p, p.t);
      p.x = x;
      p.y = y;
      p.want = p.face;
    }
    follow(p, dt);
  }
  function follow(p, dt) {
    const e = (l) => 1 - Math.exp(-dt * l),
      s = p.s,
      f = P.fast;
    for (const k of ['leg', 'l', 'r', 'lean', 'turn', 'nod', 'out', 'sit', 'hop', 'sq'])
      s[k] += (P[k] - s[k]) * e(k === 'hop' || k === 'leg' ? 40 : 10 + 30 * f);
    p.yaw += turnTo(p.yaw, p.want) * e(p.st === 'act' && !p.tap ? 7 : 12);
  }

  // ---------- drawing ----------
  let people = null,
    props = null,
    D = null;
  const COL = {};
  const rgb = (hex) => COL[hex] || (COL[hex] = new T.Color(hex));
  function write(p, n) {
    const s = p.s,
      L = p.look,
      a = people.geometry.attributes,
      wallH = p.st === 'watch',
      season = p.season,
      tool = P.tool === undefined ? (p.job && (p.st === 'walk' || p.st === 'act') ? p.job.tool : '') : P.tool;
    let y = wallH
      ? wall[p.i % wall.length].h - (1 - p.show) * 11 - (mood < 0.35 && !party ? 1.6 : 0)
      : p.guest
        ? p.h
        : W.heightAt(p.x, p.y) + (onRoad(p.x, p.y) ? 0.2 : 1.1);
    if (p.ice > 0) y = Math.max(y, -3.2);
    const k = (p.size / 12.4) * (wallH ? 0.82 : p.show);
    D.position.set(p.x * U, y + (s.hop - s.sit * 0.5) * k, p.y * U);
    D.rotation.set(0, p.yaw + (P.spin || 0) + (P.sway || 0), 0);
    D.scale.set(k * (1 + s.sq * 0.6), k * (1 - s.sq), k * (1 + s.sq * 0.6));
    D.updateMatrix();
    people.setMatrixAt(n, D.matrix);
    a.iPose.setXYZW(n, s.leg, s.l, s.r, s.lean);
    a.iHead.setXYZW(n, s.turn, s.nod, s.out, s.sit * 1.45);
    let c = rgb(L.coat[season]);
    a.iA.setXYZW(
      n,
      c.r,
      c.g,
      c.b,
      wears(p, season) + (tool ? BIT[tool] : 0) + (p.st === 'act' && s.sit > 0.6 ? BIT.SEAT : 0),
    );
    c = rgb(L.trim[season]);
    a.iB.setXYZW(n, c.r, c.g, c.b, P.ball || 1);
    c = rgb(L.hair);
    a.iC.setXYZ(n, c.r, c.g, c.b);
  }
  function drawProps(dt) {
    const a = props.geometry.attributes;
    let n = 0;
    const put = (bits) => {
      D.updateMatrix();
      props.setMatrixAt(n, D.matrix);
      a.iPose.setXYZW(n, 0, 0, 0, 0);
      a.iHead.setXYZW(n, 0, 0, 0, 0);
      a.iA.setXYZW(n, 1, 1, 1, bits);
      a.iB.setXYZW(n, 1, 1, 1, 1);
      a.iC.setXYZ(n, 1, 1, 1);
      n++;
    };
    // The gate comes down behind the last one, and is thrown up by a foe that gets through.
    let shut = !menu() && !peace() && crew.every((p) => p.st === 'in' || p.st === 'watch') ? 1 : 0;
    if (game.over) shut = 0;
    const last = game.path.points[game.path.points.length - 1];
    if (shut)
      for (const e of game.enemies)
        if (e.hp > 0 && Math.abs(e.x - last.x) < 1.35 && Math.abs(e.y - last.y) < 1.35) shut = 0;
    const was = doorK;
    doorK += clamp(shut - doorK, -dt * 3.4, dt * 2.2);
    if (was < 1 && doorK >= 1) sound(gate.at[0], gate.at[1], 'fall_wood', -13, -8);
    if (doorK > 0.02) {
      const k = shut ? W.smooth(0, 1, doorK) : doorK;
      D.position.set(gate.mid[0] * U, gate.top, gate.mid[1] * U);
      D.rotation.set(0, gate.yaw, 0);
      D.scale.set(1.08, 1.36 * k, 1.08);
      put(PROP.GATE);
    }
    if (snow.at && (W.season !== 0 || !free(...snow.at))) {
      snow.melt -= dt / 2.5;
      if (snow.melt <= 0) {
        snow.at = null;
        snow.k = 0;
      }
    } else snow.melt = 1;
    if (snow.at && snow.k >= 1) {
      W.pos(snow.at[0], snow.at[1], 0, D.position);
      D.rotation.set(0, FACE + 0.3, 0);
      const pop = snow.k % 1 < 0.12 && snow.k < 3 ? 0.12 * Math.sin((snow.k % 1) * 26) : 0;
      D.scale.set((1 + pop) * (1.6 - 0.6 * snow.melt), (1 - pop) * snow.melt, (1 + pop) * (1.6 - 0.6 * snow.melt));
      put(PROP.SNOW1 | (snow.k >= 2 ? PROP.SNOW2 : 0) | (snow.k >= 3 ? PROP.SNOW3 : 0));
    }
    flush(props, n);
  }
  // Only the hats and tools that somebody has now are drawn: the triangles of the others are left out of the index.
  let had = -1;
  function fit(n) {
    const g = people.geometry,
      a = g.attributes.iA.array;
    let bits = 0;
    for (let i = 0; i < n; i++) bits |= a[i * 4 + 3];
    if (bits === had || !g.index) return;
    had = bits;
    const own = g.attributes.aBit.array,
      ix = g.index.array;
    let k = 0;
    for (let v = 0; v < own.length / 3; v += 3)
      if (bits & own[v * 3 + 1]) {
        ix[k++] = v;
        ix[k++] = v + 1;
        ix[k++] = v + 2;
      }
    g.index.needsUpdate = true;
    g.setDrawRange(0, k);
  }
  function flush(m, n) {
    m.count = n;
    m.visible = n > 0;
    if (!n) return;
    m.instanceMatrix.needsUpdate = true;
    for (const k of ['iPose', 'iHead', 'iA', 'iB', 'iC']) m.geometry.attributes[k].needsUpdate = true;
  }

  // ---------- events ----------
  const HANDLERS = {
    'td:waveClear': ({ flawless, final, called }) => {
      if (!called) party = flawless || final ? 2.6 : 0.01;
    },
    'td:bossDeath': () => {
      party = 3.2;
      scare = 0;
    },
    'td:bossSpawn': () => (scare = 1.6),
    'td:bossPhase': () => (scare = 1.2),
    'td:leak': () => (scare = 0.9),
    'td:build': ({ t }) => {
      stale = true;
      if (!peace()) return;
      // Somebody who is out already runs over and hammers a little.
      let best = null,
        d = 9;
      for (const p of crew) {
        if (p.kid || (p.st !== 'act' && p.st !== 'walk') || (p.job && p.job.site)) continue;
        const e = Math.hypot(p.x - t.x, p.y - t.y);
        if (e < d) {
          d = e;
          best = p;
        }
      }
      if (best) sites.push({ p: best, t });
    },
    'td:sell': () => (stale = true),
    'td:merge': () => (stale = true),
    'td:repair': () => (stale = true),
    'td:end': ({ won }) => {
      party = won ? 1e9 : 0;
    },
  };
  const sites = [];
  function toSite({ p, t }) {
    if (p.st !== 'act' && p.st !== 'walk') return;
    // on the side the camera sees, unless foes walk or trees stand there
    const spot = [
      [0.62, 0.3],
      [0.3, 0.62],
      [-0.3, 0.66],
      [0.66, -0.3],
      [-0.66, 0.2],
      [0.2, -0.66],
    ]
      .map(([dx, dy]) => [t.x + dx, t.y + dy])
      .find(([x, y]) => free(x, y));
    if (spot)
      send(
        p,
        { act: 'hammer', x: spot[0], y: spot[1], look: [t.x, t.y], w: 0, tool: 'HAMMER', site: true, len: 2.3 },
        2.6,
      );
  }
  const unhear = () => {
    if (game && game.events) for (const k in HANDLERS) game.events.off(k, HANDLERS[k]);
    game = null;
  };
  function hear(g) {
    if (game === g) return;
    unhear();
    game = g;
    party = scare = doorK = 0;
    sites.length = 0;
    snow.at = null;
    snow.k = 0;
    if (g.events && g.events.on && !menu(g)) {
      for (const k in HANDLERS) g.events.on(k, HANDLERS[k]);
      g.events.once('shutdown', unhear);
    }
    gate = null;
    muster();
  }

  // A click at a map point (world px): the person there looks up, jumps and waves. True when somebody was hit.
  const guests = () => W3.home?.folk || [];
  function touch(sx, sy) {
    if (!game) return false;
    let best = null,
      near = 15;
    for (const p of [...crew, ...guests()]) {
      if (p.st === 'in' || p.show < 0.5) continue;
      const q = proj(p.x, p.y),
        h = p.st === 'watch' ? wall[p.i % wall.length].h : p.guest ? p.h : W.heightAt(p.x, p.y),
        dx = q.sx - sx,
        dy = q.sy - 0.866 * (h + p.size * 0.5) - sy,
        d = Math.hypot(dx, dy * 0.8);
      if (d < near) {
        near = d;
        best = p;
      }
    }
    if (!best) return false;
    if (!best.tap || best.tap.t > 0.5) {
      best.taps++;
      best.tap = {
        t: 0,
        len: 1.5,
        kind: best.kid
          ? best.taps % 2
            ? 'spin'
            : 'wave'
          : best.taps % 3 === 0
            ? 'spin'
            : best.i === 4
              ? 'bow'
              : 'wave',
      };
    }
    return true;
  }
  const ground = W3.poke;
  W3.poke = (sx, sy) => (touch(sx, sy) ? 'folk' : ground ? ground(sx, sy) : '');

  function mesh(geo, n, mat, depth) {
    const inst = (k, size) => {
      const a = new T.InstancedBufferAttribute(new Float32Array(n * size), size);
      a.usage = T.DynamicDrawUsage;
      geo.setAttribute(k, a);
    };
    for (const k of ['iPose', 'iHead', 'iA', 'iB']) inst(k, 4);
    inst('iC', 3);
    const m = new T.InstancedMesh(geo, mat, n);
    m.customDepthMaterial = depth;
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
    m.userData.noMirror = true;
    return m;
  }
  W3.register('villagers', {
    init(w) {
      W = w;
      T = w.T;
      U = w.U;
      D = new T.Object3D();
      const mat = W.patch(new T.MeshStandardMaterial({ vertexColors: true }), {
        key: 'villagers',
        surf: true,
        vertPars: PARS,
        vertNormal: 'objectNormal = vlBend(objectNormal, 0.);',
        vert: BEND + PAINT,
      });
      const depth = new T.MeshDepthMaterial();
      depth.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\n${PARS}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}`);
      };
      depth.customProgramCacheKey = () => 'villagers-depth';
      people = mesh(personShape(), PEOPLE + GUESTS, mat, depth);
      if (people.geometry.setIndex)
        people.geometry.setIndex(new T.BufferAttribute(new Uint16Array(people.geometry.attributes.position.count), 1));
      props = mesh(propShape(), 2, mat, depth);
      const root = new T.Group();
      root.name = 'villagers';
      root.add(people, props);
      W.scene.add(root);
      this.people = people;
      this.props = props;
    },
    rebuild(w, g, what) {
      if (what.map || what.towers || what.season || what.owned) stale = true;
      if (what.map) gate = null;
    },
    frame(w, g, time, dt) {
      if (g !== W.game) return; // a picture of one tower, not the island
      hear(g);
      if (!gate) {
        if (!findGate()) return;
        stale = true;
      }
      const small = !!(W.gfx && !W.gfx.grass);
      if (small !== tiny) tiny = small;
      if (stale) {
        stale = false;
        const jobs = new Map(crew.map((p) => [p, p.job]));
        makeGrid();
        findSpots();
        // whoever is at work keeps his place if it is still there
        for (const [p, j] of jobs)
          if (j) {
            const s = spots.find((q) => q.act === j.act && Math.hypot(q.x - j.x, q.y - j.y) < 0.3);
            if (s && !j.site) {
              (s.by = s.by || []).push(p);
              p.job = s;
              if (p.last === j) p.last = s;
            } else if (!j.site && p.st === 'act') p.len = Math.min(p.len, p.t + 0.3);
          }
        for (const p of crew)
          if (p.st === 'walk' && p.way) {
            // something new may stand in the way
            const end = p.job;
            if (!p.way.every((q, i) => sight(i ? p.way[i - 1] : [p.x, p.y], q))) {
              const way = route(p.x, p.y, end.x, end.y);
              if (way) p.way = way;
            }
          }
      }
      dt = g.paused || g.choosing ? 0 : Math.min(0.1, dt);
      clock += dt;
      party = Math.max(0, party - dt);
      scare = Math.max(0, scare - dt);
      mood = menu(g) ? 1 : clamp((g.lives ?? 20) / (g.maxLives || 20));
      routed = false;
      if (sites.length) toSite(sites.shift());
      const calm = peace();
      let n = 0;
      const many = tiny ? FEW : PEOPLE;
      for (const p of crew) {
        if (p.i >= many && p.st === 'in') continue;
        step(p, dt, calm && p.i < many);
        if (p.show > 0.03 && p.st !== 'in') write(p, n++);
      }
      const own = n;
      for (const p of guests()) {
        if (n - own >= GUESTS) break;
        guest(p, dt);
        if (p.s) write(p, n++);
      }
      fit(n);
      flush(people, n);
      drawProps(dt);
    },
    crew,
    snow,
    get spots() {
      return spots;
    },
    get gate() {
      return gate && { ...gate, shut: doorK };
    },
    walk: { free: (x, y) => free(x, y), route },
  });
})();
