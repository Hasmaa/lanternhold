// World 3D towers: archer, cannon, frost, fire and lightning up to the third step of their first two branches, fusions, crews
// and the live animation of all towers. Third branches, masteries, the Thorn and the Beacon are built in towers_more.js. Each (type, tier) is built once as a few merged parts. A part is one InstancedMesh for the whole
// map: every frame the towers in game.towers write their matrices again, so a sold tower disappears by itself.
// Models face +x (heading 0), stand on y = 0 and use 1 unit = 1 logical px. A tile is W3.U wide.
//
// Solid parts (materials "body" and "gun") read their instance colour as data, not as a tint:
//   r  assembly: 1 is built, 0..1 pieces are flying in, 1..2 pieces are flying off
//   g  heat, 0..1 (glowing muzzles, light thrown by a shot); below 0 the tower is silenced and its light is out
//   b  fusion element: 0 none, 1 frost, 2 fire, 3 lightning, 4 cannon, 5 archer, 6 thorn
// Every vertex also carries its piece (centre and order, for the assembly), its material kind with the grain axis,
// how much of a worn edge it is, and the height of the tower's own light, so one shader draws all materials.
'use strict';

(() => {
  const W = W3,
    NODES = ['R', 'A2', 'A3', 'A4', 'B2', 'B3', 'B4', 'C2', 'C3', 'C4'],
    TAU = Math.PI * 2,
    D = Math.SQRT1_2;
  const lerp = (a, b, k) => a + (b - a) * k,
    clamp01 = (v) => Math.min(1, Math.max(0, v)),
    ss = (a, b, v) => {
      const t = clamp01((v - a) / (b - a));
      return t * t * (3 - 2 * t);
    };
  const easeOut = (k) => 1 - (1 - k) ** 3,
    backOut = (k) => {
      const q = k - 1;
      return 1 + 2.70158 * q * q * q + 1.70158 * q * q;
    };
  const FUSE = { frost: 1, fire: 2, lightning: 3, cannon: 4, archer: 5, thorn: 6 };
  const BUILD = 0.66,
    RAISE = 0.8; // seconds: a new tower goes up, an upgrade rebuilds it
  const M = {},
    P = {},
    C = {};
  let T = null,
    root = null,
    MATS = null,
    MORE = null;

  // ---------- palette ----------
  // Material kinds: what the shader draws on the surface.
  const KIND = {
    plain: 0,
    stone: 1,
    wood: 2,
    iron: 3,
    brass: 4,
    cloth: 5,
    tile: 6,
    window: 7,
    leaf: 8,
    glow: 9,
    plaster: 10,
    snow: 11,
    glass: 12,
    cloud: 13,
    petal: 14,
    firn: 15,
  };
  const m = (kind, ...a) => {
    const q = W.mat(...a).clone();
    q.userData = { surf: W.mat(...a).userData.surf, kind: KIND[kind] };
    return q;
  };
  const set = (kind, hex, rough, metal = 0) => hex.map((h, i) => m(kind, h, rough + (i % 3) * 0.03, metal));
  function palette() {
    Object.assign(M, {
      stone: set('stone', [0xc9b590, 0xb39f7c, 0xdac9a4, 0x9f8e72, 0xc4a983], 0.86),
      slab: m('stone', 0xd9cbaa, 0.82),
      mortar: m('stone', 0x5f5446, 1),
      wood: set('wood', [0xb07238, 0x965c30, 0xc48847, 0x845026], 0.72),
      beam: m('wood', 0x6b4026, 0.75),
      dark: m('plain', 0x2a1c16, 0.95, 0, 0, 0),
      pale: m('wood', 0xdcaa68, 0.68),
      iron: m('iron', 0x565b68, 0.46, 0.7),
      ironD: m('iron', 0x30343f, 0.5, 0.65),
      steel: m('iron', 0xb4bccb, 0.28, 0.8),
      gold: m('brass', 0xffb932, 0.24, 0.75, 0, 0.5),
      crown: m('plain', 0xffc52e, 0.3, 0.35, 0.22, 0), // bright from every side: it is a sign, not a part
      bronze: m('brass', 0xcd7f36, 0.32, 0.72, 0, 0.45),
      bronzeD: m('brass', 0x8f5226, 0.4, 0.7),
      copper: m('brass', 0xe2733a, 0.27, 0.75, 0, 0.3),
      green: set('tile', [0x5e9a45, 0x4c853b, 0x71ad50, 0x3f7434], 0.74),
      red: set('tile', [0xc53b38, 0xa82d33, 0xdb5546, 0x8f252e], 0.68),
      teal: set('tile', [0x2f8aa6, 0x237190, 0x4aa6bd, 0x1c5b7c], 0.66),
      violetT: set('tile', [0x5a4a9a, 0x483b84, 0x6f5eb2], 0.6),
      cool: set('stone', [0xa9bbd2, 0x93a7c2, 0xc3d2e4], 0.76),
      coolD: m('stone', 0x5f749a, 0.8),
      silver: m('iron', 0xe2ecf8, 0.2, 0.8),
      basalt: set('stone', [0x655a58, 0x514848, 0x7a6a64], 0.84),
      basaltD: m('stone', 0x2f2324, 0.92),
      bone: m('plaster', 0xf3dfb8, 0.42),
      violet: set('stone', [0x8379ad, 0x6d6298, 0x988ebf], 0.7),
      violetD: m('stone', 0x3b3264, 0.5),
      cream: m('plaster', 0xfff1d6, 0.3),
      window: m('window', 0xffa53c, 0.5, 0, 1.15, 0),
      lava: m('glow', 0xff5a14, 0.7, 0, 1.7, 0),
      rune: m('glow', 0x35b4ff, 0.5, 0, 1.15, 0),
      lens: m('glass', 0x1f7fd0, 0.12, 0, 0.9, 0),
      volt: m('glow', 0xffb728, 0.4, 0, 1.35, 0),
      arcane: m('glow', 0x8a52ff, 0.4, 0, 1.3, 0),
      rope: m('cloth', 0xd2ac6a, 0.95),
      leaf: set('leaf', [0x5f9440, 0x74a94c, 0x4c7d36], 0.8),
      white: m('plain', 0xffffff, 0.6, 0, 0, 0),
      glow: m('plain', 0xffffff, 0.5, 0, 1, 0),
      ice: m('plain', 0xffffff, 0.1, 0, 0, 0),
      snow: m('snow', 0xeef5ff, 0.6, 0, 0.05, 0),
      skin: m('plain', 0xe8a878, 0.7, 0, 0, 0),
      skinD: m('plain', 0xb9764a, 0.7, 0, 0, 0),
      hair: m('cloth', 0x4a2a1a, 0.9),
      linen: m('cloth', 0xe8d9b4, 0.9),
      leather: m('wood', 0x6d4328, 0.7),
      powder: m('cloth', 0x8a7a5a, 0.95),
      cGreen: m('cloth', 0x4f8f3a, 0.9),
      cRed: m('cloth', 0xbf2f35, 0.85),
      cTeal: m('cloth', 0x2488a8, 0.85),
      cBlue: m('cloth', 0x34508f, 0.9),
      cloud: m('cloud', 0x6f68a4, 0.95, 0, 0, 0),
      charge: m('cloth', 0xc8302c, 0.6),
    });
  }

  // ---------- geometry helpers ----------
  const facet = (g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.computeVertexNormals();
    return n;
  };
  function geoFrom(P, N, edge) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    if (N) g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
    else g.computeVertexNormals();
    g.userData.edge = edge || null; // 1 where the vertex belongs to a bevel or a narrow lip: that is where paint and stone wear
    return g;
  }
  // Box with chamfered edges, centred on the origin.
  // Towers repeat the same boxes many times, on four sides; the shapes are shared while one model is built.
  const boxes = new Map();
  function chamfer(w, h, d, b) {
    const key = w + ' ' + h + ' ' + d + ' ' + b;
    let g = boxes.get(key);
    if (!g) boxes.set(key, (g = cutBox(w, h, d, b)));
    return g;
  }
  function cutBox(w, h, d, b) {
    const H = [w / 2, h / 2, d / 2],
      P = [],
      S = [-1, 1],
      E = [];
    b = Math.min(b, w * 0.45, h * 0.45, d * 0.45);
    const v = (ax, s) => [0, 1, 2].map((i) => s[i] * (i === ax ? H[i] : H[i] - b));
    const tri = (p, q, r) => {
      const n = [
        (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]),
        (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]),
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]),
      ];
      if (n[0] * (p[0] + q[0] + r[0]) + n[1] * (p[1] + q[1] + r[1]) + n[2] * (p[2] + q[2] + r[2]) < 0) [q, r] = [r, q];
      P.push(...p, ...q, ...r);
    };
    const quad = (p, q, r, s) => {
      tri(p, q, r);
      tri(p, r, s);
    };
    const at = (i, a, j, e, k, f) => {
      const s = [0, 0, 0];
      s[i] = a;
      s[j] = e;
      s[k] = f;
      return s;
    };
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3,
        k = (i + 2) % 3;
      for (const a of S) {
        quad(
          v(i, at(i, a, j, -1, k, -1)),
          v(i, at(i, a, j, 1, k, -1)),
          v(i, at(i, a, j, 1, k, 1)),
          v(i, at(i, a, j, -1, k, 1)),
        );
        E.push(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
        for (const e of S)
          quad(
            v(i, at(i, a, j, e, k, -1)),
            v(i, at(i, a, j, e, k, 1)),
            v(j, at(i, a, j, e, k, 1)),
            v(j, at(i, a, j, e, k, -1)),
          );
      }
    }
    for (const x of S) for (const y of S) for (const z of S) tri(v(0, [x, y, z]), v(1, [x, y, z]), v(2, [x, y, z]));
    while (E.length < P.length / 3) E.push(1);
    return geoFrom(P, null, E);
  }
  // Turned solid: prof = [[radius, y], ...] from bottom to top. Edges between profile steps stay crisp; smooth rounds the sides.
  function turned(prof, seg, smooth, phase = Math.PI / seg) {
    const P = [],
      N = [],
      E = [];
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, y0] = prof[i],
        [r1, y1] = prof[i + 1],
        l = Math.hypot(r1 - r0, y1 - y0) || 1,
        nr = (y1 - y0) / l,
        ny = -(r1 - r0) / l,
        lip = r0 > 0 && r1 > 0 && l < 1.5 ? 1 : 0;
      for (let s = 0; s < seg; s++) {
        const a = phase + (s / seg) * TAU,
          b = phase + ((s + 1) / seg) * TAU,
          m = (a + b) / 2;
        const p = (r, y, t) => {
          P.push(r * Math.cos(t), y, r * Math.sin(t));
          const u = smooth ? t : m;
          N.push(nr * Math.cos(u), ny, nr * Math.sin(u));
          E.push(lip);
        };
        if (r0 > 0) {
          p(r0, y0, a);
          p(r1, y1, a);
          p(r0, y0, b);
        }
        if (r1 > 0) {
          p(r1, y1, a);
          p(r1, y1, b);
          p(r0, y0, b);
        }
      }
    }
    return geoFrom(P, N, E);
  }
  // Cut ice: like turned(), but each facet is a fan round its middle and vertex colour r is 1 on facet edges, 0 inside.
  // g is always 1 and b is a random tone per facet; the ice shader reads all three.
  function gem(prof, seg, phase = 0, twist = 0) {
    const P = [],
      K = [],
      at = (i, s) => {
        const a = phase + ((s + twist * i) / seg) * TAU;
        return [prof[i][0] * Math.cos(a), prof[i][1], prof[i][0] * Math.sin(a)];
      };
    for (let i = 0; i < prof.length - 1; i++)
      for (let s = 0; s < seg; s++) {
        const ring = [at(i, s), at(i + 1, s), at(i + 1, s + 1), at(i, s + 1)].filter(
          (v, j) => !(j === 3 && prof[i][0] === 0) && !(j === 2 && prof[i + 1][0] === 0),
        );
        const c = [0, 1, 2].map((q) => ring.reduce((a, v) => a + v[q], 0) / ring.length),
          tone = W.hash2(i * 4.7 + 1, s * 2.9 + seg);
        ring.forEach((v, j) => {
          P.push(...c, ...v, ...ring[(j + 1) % ring.length]);
          K.push(0, 1, tone, 1, 1, tone, 1, 1, tone);
        });
      }
    const g = geoFrom(P);
    g.setAttribute('color', new T.Float32BufferAttribute(K, 3));
    return g;
  }
  const Y = () => new T.Vector3(0, 1, 0);
  // A small modelling kit: every call adds one mesh to the group g. Boxes and turned solids stand on y.
  function kit() {
    const g = new T.Group();
    const add = (geo, m, x = 0, y = 0, z = 0, o = {}) => {
      const me = new T.Mesh(geo, m);
      me.position.set(x, y, z);
      me.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ');
      if (o.s) {
        if (Array.isArray(o.s)) me.scale.set(...o.s);
        else me.scale.setScalar(o.s);
      }
      g.add(me);
      return me;
    };
    const k = {
      g,
      add,
      box: (w, h, d, m, x, y, z, o = {}) =>
        add(o.b === 0 ? new T.BoxGeometry(w, h, d) : chamfer(w, h, d, o.b || 0.6), m, x, y + h / 2, z, o),
      turn: (prof, seg, m, x, y, z, o = {}) => add(turned(prof, seg, !!o.smooth, o.phase), m, x, y, z, o),
      ball: (r, m, x, y, z, o = {}) => add(new T.SphereGeometry(r, 20, 14), m, x, y, z, o),
      rock: (r, m, x, y, z, o = {}) => add(facet(new T.IcosahedronGeometry(r, 0)), m, x, y, z, o),
      torus: (r, t, m, x, y, z, o = {}) =>
        add(
          new T.TorusGeometry(r, t, (o.ts || 7) + 4, (o.seg || 22) + 14),
          m,
          x,
          y,
          z,
          Object.assign({ rx: Math.PI / 2 }, o),
        ),
      // Square beam from p to q.
      beam: (p, q, w, m, d = w, b = 0.45) => {
        const a = new T.Vector3(...p),
          v = new T.Vector3(...q).sub(a),
          l = v.length(),
          me = new T.Mesh(b ? chamfer(w, l, d, b) : new T.BoxGeometry(w, l, d), m);
        me.quaternion.setFromUnitVectors(Y(), v.divideScalar(l));
        me.position.copy(a).addScaledVector(v, l / 2);
        g.add(me);
        return me;
      },
      // Tapered spike from p to q (n sides).
      spike: (p, q, r, m, n = 5, r1 = 0) => {
        const a = new T.Vector3(...p),
          v = new T.Vector3(...q).sub(a),
          l = v.length(),
          me = new T.Mesh(
            m === M.ice
              ? gem(
                  [
                    [r * 0.8, 0],
                    [r, l * 0.3],
                    [0, l],
                  ],
                  n,
                )
              : turned([[0, 0], [r, 0], [r1, l], ...(r1 ? [[0, l]] : [])], n, false),
            m,
          );
        me.quaternion.setFromUnitVectors(Y(), v.divideScalar(l));
        me.position.copy(a);
        g.add(me);
        return me;
      },
      tube: (pts, r, m, n = 16, s = 6) =>
        add(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))), n, r, s, false), m),
      // A ring of n bevelled blocks: outer radius r, height h, depth d.
      ring: (r, y, h, n, d, mats, ph = 0, gap = 0.93) => {
        for (let i = 0; i < n; i++) {
          const a = ((i + ph) / n) * TAU,
            q = r - d / 2 + (W.hash2(i * 3.1 + y, n) - 0.5) * 0.5;
          k.box(
            d,
            h,
            ((TAU * r) / n) * gap,
            mats[Math.floor(W.hash2(i * 7.7, y * 1.3 + 2) * mats.length)],
            Math.cos(a) * q,
            y,
            Math.sin(a) * q,
            { ry: -a, b: 0.7 },
          );
        }
      },
      // The same thing on all four sides: fn(i) gets a group turned towards +x, +z, -x, -z.
      sides: (fn) => {
        const keep = k.g;
        for (let i = 0; i < 4; i++) {
          const s = kit();
          fn(s, i);
          s.g.rotation.y = (-i * Math.PI) / 2;
          keep.add(s.g);
        }
      },
    };
    return k;
  }
  // Ivy creeping up a round wall: leaves from height y0 up to y1 round the angle a.
  const ivy = (k, r, a, y0, y1, n, id) => {
    for (let i = 0; i < n; i++) {
      const u = i / n,
        h = W.hash2(i * 3.3, id),
        b = a + (h - 0.5) * (1.1 - u * 0.8),
        y = lerp(y0, y1, u) + h * 1.5,
        q = 1.1 + 0.8 * W.hash2(i, id + 3);
      k.add(new T.OctahedronGeometry(1, 0), pick(M.leaf, i, id), Math.cos(b) * r, y, Math.sin(b) * r, {
        ry: -b,
        rx: h * 3,
        s: [0.45, q, q * 0.8],
      });
    }
  };
  const pick = (a, i, j = 0) => a[Math.floor(W.hash2(i * 5.3 + 1.7, j * 3.9 + 0.6) * a.length)];

  // ---------- parts: one instanced mesh each ----------
  const LIVE = [];
  // W.merge plus the per-vertex data the solid shader needs (see the top of the file). src = [height, element] of the tower's light.
  const bakeGeo = (group, src) => W.drain(bakeWork(group, src));
  function* bakeWork(group, src = [0, 0]) {
    const tags = [],
      box = new T.Box3(),
      all = new T.Box3().setFromObject(group),
      c = new T.Vector3(),
      sz = new T.Vector3(),
      H = Math.max(1, all.max.y - all.min.y);
    yield;
    const geo = yield* W.mergeWork(group, {
      flat: false,
      tag(o, n) {
        box.setFromObject(o);
        box.getCenter(c);
        box.getSize(sz);
        const ax = sz.y >= sz.x && sz.y >= sz.z ? 1 : sz.x >= sz.z ? 0 : 2,
          i = tags.length;
        tags.push([
          n,
          c.x,
          c.y,
          c.z,
          clamp01((box.min.y - all.min.y) / H) * 0.82 + 0.18 * W.hash2(i * 1.7, n),
          (o.material.userData.kind || 0) * 4 + ax,
          o.geometry.userData.edge,
        ]);
      },
    });
    yield;
    const N = geo.attributes.position.count,
      A = new Float32Array(N * 4),
      B = new Float32Array(N * 4);
    let v = 0;
    for (const [n, x, y, z, ord, kind, edge] of tags)
      for (let i = 0; i < n; i++, v++) {
        A[v * 4] = x;
        A[v * 4 + 1] = y;
        A[v * 4 + 2] = z;
        A[v * 4 + 3] = ord;
        B[v * 4] = kind;
        B[v * 4 + 1] = edge ? edge[i] : 0;
        B[v * 4 + 2] = src[0];
        B[v * 4 + 3] = src[1];
      }
    geo.setAttribute('aPiece', new T.BufferAttribute(A, 4));
    geo.setAttribute('aKind', new T.BufferAttribute(B, 4));
    return geo;
  }
  function makePart(geo, mat, o = {}) {
    geo.userData.keep = true;
    const p = {
      geo,
      mat,
      cast: o.cast !== false,
      receive: o.receive !== false,
      order: o.order || 0,
      n: 0,
      mesh: null,
      cap: 0,
      shine:
        mat === MATS.orb || mat === MATS.ice || mat === MATS.glow
          ? 1
          : [MATS.flame, MATS.halo, MATS.aureole, MATS.aura, MATS.shaft, MATS.spark].includes(mat)
            ? 2
            : 0,
    };
    LIVE.push(p);
    return p;
  }
  function meshFor(p, cap) {
    const im = new T.InstancedMesh(p.geo, p.mat, cap);
    im.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    im.castShadow = p.cast;
    im.receiveShadow = p.receive;
    im.frustumCulled = false;
    im.renderOrder = p.order;
    if (p.mat === MATS.solid && p.cast) im.customDepthMaterial = MATS.depth; // shadows follow the pieces
    im.instanceMatrix.setUsage(T.DynamicDrawUsage);
    im.instanceColor.setUsage(T.DynamicDrawUsage);
    return im;
  }
  function reserve(p) {
    if (p.n < p.cap) return;
    const old = p.mesh,
      im = meshFor(p, Math.max(8, p.cap * 2));
    if (old) {
      im.instanceMatrix.array.set(old.instanceMatrix.array);
      im.instanceColor.array.set(old.instanceColor.array);
      root.remove(old);
      old.dispose();
    }
    p.mesh = im;
    p.cap = im.instanceMatrix.count;
    root.add(im);
    if (p.still && W.trim) {
      if (old) W.untrim(old);
      W.trim(im, { when: () => !p.odd });
    }
  }
  // Pose helpers. base is the frame that put() and link() work in.
  let base, X;
  // A silenced tower (S.off up to 1) loses what shines: p.shine 2 is pure light and goes, 1 is a glowing solid and dims.
  function write(p, m, r, g, b) {
    if (S.off > 0 && p.shine) {
      const k = 1 - S.off;
      if (p.shine === 1) r *= 1 - 0.88 * S.off;
      else if (k < 0.04) return;
      else {
        r *= k;
        if (p.mat !== MATS.flame) {
          g *= k;
          b *= k;
        } else for (let i = 0; i < 11; i++) m.elements[i] *= k;
      }
    }
    reserve(p);
    const i = p.n++;
    m.toArray(p.mesh.instanceMatrix.array, i * 16);
    const c = p.mesh.instanceColor.array;
    c[i * 3] = r;
    c[i * 3 + 1] = g;
    c[i * 3 + 2] = b;
  }
  function put(p, x = 0, y = 0, z = 0, ry = 0, rz = 0, s = 1, r = 1, g = 1, b = 1, sy = s, rx = 0, sz = s) {
    X.e.set(rx, ry, rz, 'YXZ');
    X.q.setFromEuler(X.e);
    X.m.compose(X.p.set(x, y, z), X.q, X.s.set(s, sy, sz)).premultiply(base);
    write(p, X.m, r, g, b);
  }
  // A solid part: carries the assembly state, the heat and the fusion of the tower being posed.
  const solid = (p, x = 0, y = 0, z = 0, ry = 0, rz = 0, s = 1, heat = 0, sy = s, rx = 0, sz = s) => {
    if (p) put(p, x, y, z, ry, rz, s, 1, S.off ? -S.off : heat, S.fuse, sy, rx, sz);
  };
  // Stretches a unit part (height 1 along y) from a to b.
  function link(p, ax, ay, az, bx, by, bz, w, r, g, b) {
    X.a.set(ax, ay, az);
    X.b.set(bx, by, bz).sub(X.a);
    const l = X.b.length() || 0.001;
    X.q.setFromUnitVectors(X.y, X.b.divideScalar(l));
    X.m.compose(X.a, X.q, X.s.set(w, l, w)).premultiply(base);
    write(p, X.m, r, g, b);
  }
  // Moves base to a point of the tower, turned to a heading.
  const stand = (x, y, z, yaw = 0, s = 1, rz = 0, rx = 0, sy = s) => {
    X.e.set(rx, -yaw, rz, 'YXZ');
    X.q.setFromEuler(X.e);
    X.m2.compose(X.p.set(x, y, z), X.q, X.s.set(s, sy, s));
    base.copy(foot).multiply(X.m2);
  };
  // Moves base on by a step in its own frame and turns it by ry.
  const shift = (x, y, z, ry = 0) => {
    X.m2.makeRotationY(ry).setPosition(x, y, z);
    base.multiply(X.m2);
  };

  // ---------- materials ----------
  const local = { uDark: { value: 0 }, uSeason: { value: 0 }, uLeafA: { value: null }, uLeafB: { value: null } };
  const LEAF = [
    [0.8, 0.86, 0.9],
    [1.12, 1.12, 0.9],
    [1, 1, 1],
    [2.5, 0.92, 0.4],
  ]; // foliage by season, as a factor on summer green
  function materials() {
    // Pieces fly in from above and turn into place (r below 1) or are thrown off (r above 1).
    const build = `float go = instanceColor.r; vFly = 0.;
      if (abs(go - 1.) > .0005 && aKind.x >= 0.) { bool up = go < 1.; float q = up ? clamp((go * 1.42 - aPiece.w) / .42, 0., 1.) : 1. - clamp(((go - 1.) * 1.35 - aPiece.w) / .35, 0., 1.);
        float e = up ? 1. - pow(1. - q, 3.) : q * q, h1 = fract(sin(dot(aPiece.xyz, vec3(12.99, 78.2, 37.7))) * 43758.5), t = (1. - e) * (h1 * 5. - 2.5);
        vec3 d = (transformed - aPiece.xyz) * smoothstep(0., .35, e); d.xz = mat2(cos(t), sin(t), -sin(t), cos(t)) * d.xz; d.xy = mat2(cos(t * .7), sin(t * .7), -sin(t * .7), cos(t * .7)) * d.xy;
        float land = up ? sin(clamp((q - .8) * 5., 0., 1.) * 3.14159) * .9 : 0.;
        transformed = aPiece.xyz + d + vec3(aPiece.x, 0., aPiece.z) * (1. - e) * (up ? .5 : 1.5) + vec3(0., (up ? (1. - e) * (22. + 26. * h1) - land : (1. - e) * (10. + 16. * h1)), 0.); vFly = (1. - e); }`;
    // The lumps of snow on a tower (material kind 11) shrink and grow one by one as the front of a new season passes them.
    // Under 2 the front is on its way; snow that lies in both seasons keeps its size.
    const settle = `if (uTurn < 2. && int(aKind.x * .25 + .01) == ${KIND.snow} && min(uTurnSnow.x, uTurnSnow.y) < .05) {
        float h = fract(sin(dot(aPiece.xyz, vec3(12.99, 78.2, 37.7))) * 43758.5), k = w3turn((modelMatrix * instanceMatrix * vec4(aPiece.xyz, 1.)).xz), a = mix(uTurnSnow.x, uTurnSnow.y, smoothstep(.2 + .2 * h, .55 + .25 * h, k)) / max(max(uTurnSnow.x, uTurnSnow.y), .001);
        transformed = aPiece.xyz + vec3(0., a - 1., 0.) + (transformed - aPiece.xyz) * a; }`;
    const vary = 'varying vec4 vK; varying vec3 vL, vLN, vI, vPc; varying float vFly;';
    const helpers = `uniform float uDark, uSeason; uniform vec3 uLeafA, uLeafB;
      // Tilts the normal by a height field, in world units.
      vec3 w3bump(vec3 n, vec3 p, float h) { vec3 a = dFdx(p), b = dFdy(p); vec3 r1 = cross(b, n), r2 = cross(n, a); float det = dot(a, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); return normalize(abs(det) * n - g); }
      float w3line(float v, float w) { return 1. - smoothstep(0., w, abs(v)); }`;
    const paint = `int kd = int(vK.x * .25 + .01), ax = int(mod(vK.x + .01, 4.)); float ed = smoothstep(.25, .8, vK.y), hgt = 0., tone = fract(sin(dot(floor(vPc * 7.), vec3(12.99, 78.2, 37.7))) * 43758.5);
      vec3 an = abs(vLN); vec2 uv = an.y > .7 ? vL.xz : an.x > an.z ? vL.zy : vL.xy; float n1 = w3noise(uv * .42 + tone * 9.), n2 = w3noise(uv * 1.7 + tone * 31.), n3 = w3noise(uv * 4.6), fuseM = 0., wear = ed * smoothstep(.25, .62, n2 * .65 + n3 * .35);
      vec3 col = diffuseColor.rgb; float ht = max(vI.y, 0.), off = clamp(-vI.y, 0., 1.);
      if (kd == 1) { // stone: every block its own tone, stains, pits, hairline cracks, chipped edges, moss near the ground
        col *= (.74 + .42 * tone) * (.78 + .44 * n1) * (.95 + .1 * n3); col = mix(col, col * vec3(1.1, .97, .84), smoothstep(.4, .8, n1) * .7);
        float pit = smoothstep(.76, .92, w3noise(uv * 2.4 + tone * 5.)), crack = w3line(w3noise(uv * .5 + tone * 17.) - .5, .02) * step(.55, tone);
        col *= 1. - .3 * pit - .5 * crack; col = mix(col, col * 1.45 + .03, wear * .8); hgt = n2 * .34 - pit * .3 - crack * .5 + n1 * .3 + n3 * .05;
        float moss = smoothstep(.5, .75, n1 * .7 + n2 * .3 + (4. - vL.y) * .03 + vW3N.y * .16) * step(diffuseColor.b, diffuseColor.r); col = mix(col, vec3(.1, .17, .035) * (.6 + .8 * n3), moss * .75);
      } else if (kd == 2) { // wood: grain along the plank, dark knots, pale worn edges
        float al = ax == 0 ? vL.x : ax == 1 ? vL.y : vL.z; vec2 ac = ax == 0 ? vL.yz : ax == 1 ? vL.xz : vL.xy; float g = ac.x + ac.y * 1.3 + tone * 40.;
        float gr = w3noise(vec2(g * 3.4, al * .22 + tone * 9.)), fine = w3noise(vec2(g * 9., al * .5)), knot = smoothstep(.8, .93, w3noise(vec2(g * .8, al * .34 + tone * 50.)));
        col *= (.72 + .46 * tone) * (.62 + .62 * gr) * (.86 + .28 * fine); col *= 1. - .5 * knot; col = mix(col, col * 1.5 + vec3(.05, .035, .02), wear * .75); hgt = gr * .5 + fine * .18 - knot * .3;
      } else if (kd == 3) { // iron: hammered, rust in the hollows, bright edges
        col *= .72 + .5 * n1; float rust = smoothstep(.56, .8, n1 * .6 + n2 * .4) * step(diffuseColor.b, .2) * (1. - ed); col = mix(col, vec3(.24, .085, .03) * (.6 + n3), rust * .7); col = mix(col, col * 1.9 + .06, wear); hgt = w3noise(uv * 1.05) * .34; fuseM = rust;
      } else if (kd == 4) { // brass: brushed, tarnished hollows, polished edges
        col *= .8 + .3 * w3noise(vec2(uv.x * 7., uv.y * .8)); col = mix(col, col * vec3(.5, .52, .42), smoothstep(.6, .9, n1) * .4 * (1. - ed)); col = mix(col, col * 1.35 + vec3(.06, .045, .01), wear); hgt = n2 * .07 + n1 * .14;
      } else if (kd == 5) { float fold = w3noise(vec2(uv.x * .9, uv.y * .22) + tone * 9.); col *= (.72 + .5 * fold) * (.97 + .05 * sin(uv.x * 12.) * sin(uv.y * 12.)); hgt = fold * .9; // cloth
      } else if (kd == 6) { col *= (.62 + .66 * tone) * (.8 + .36 * n2); col = mix(col, col * 1.6 + .03, wear * .7); hgt = n1 * .3 + n3 * .14; // glazed roof tiles
      } else if (kd == 10) { float cr = w3line(w3noise(uv * .7) - .5, .025); col *= (.84 + .22 * n1) * (1. - .3 * cr); hgt = -cr * .4 + n2 * .1; }
      else if (kd == 8) col *= (.82 + .36 * tone) * mix(uLeafA, uLeafB, w3sK); else if (kd == 14) col *= .8 + .3 * tone; else if (kd == 11 || kd == 15) { col *= .94 + .1 * n2; hgt = n1 * .5 + n2 * .2; }
      else if (kd == 13) { float bl = w3noise(uv * .3 + uTime * .12) * .6 + w3noise(uv * .8 - uTime * .1) * .4, up = smoothstep(-7., 8., vL.y); col = mix(vec3(.035, .03, .1), vec3(.42, .4, .66), up * .75 + bl * .35 - .1); hgt = bl * 2.6; }
      if (kd != 7 && kd != 9 && kd < 12) col *= mix(vec3(.62, .58, .72), vec3(1.05, 1.03, 1.), smoothstep(-2., 13., vL.y));
      // Fusion: the second element grows through the material of the first.
      float ele = vI.z, fv = 0., fe = 0.;
      if (ele > .5 && kd != 7 && kd != 9 && kd != 12) {
        float patchy = w3noise(uv * .23 + 3.) * .65 + w3noise(uv * .8) * .35, vein = w3noise(uv * .42 + 11.) * .7 + w3noise(uv * 1.3) * .3;
        if (ele < 1.5) { float fq = w3noise(uv * .15 + 3.) * .8 + w3noise(uv * .7) * .2 + max(vW3N.y, 0.) * .16 + smoothstep(13., 0., vL.y) * .2; fv = smoothstep(.62, .72, fq) * (kd == 3 || kd == 4 ? .4 : 1.) * smoothstep(.004, .02, dot(col, vec3(.33))); col = mix(col, mix(vec3(.05, .24, .5), vec3(.5, .78, .94), smoothstep(.3, .9, n2 + ed * .4)), fv * .82); fe = w3line(fq - .64, .02) * .6; }
        else if (ele < 2.5) { fv = smoothstep(.34, .55, patchy); col = mix(col, col * vec3(.3, .22, .2), fv * .85); fe = w3line(vein - .5, .045) * smoothstep(.3, .5, patchy); }
        else if (ele < 3.5) { fv = smoothstep(.38, .6, patchy); col = mix(col, mix(vec3(.13, .085, .3), vec3(.4, .3, .62), n2), fv * .72); fe = w3line(vein - .5 - .12 * sin(uTime * 1.7 + tone * 6.), .03) * step(.35, fract(uTime * 1.3 + tone * 3. + w3noise(vec2(uTime * 9., tone * 7.)) * .4)); }
        else if (ele < 4.5) { fv = step(.5, fract(vL.y * .085 + .1)) * step(kd == 1 || kd == 2 || kd == 6 ? 0. : 1., .5); col = mix(col, vec3(.13, .135, .16) * (.7 + .6 * n1), fv * .85); fuseM = max(fuseM, 0.); }
        else if (ele > 5.5) { fv = w3line(vein - .5, .1) * smoothstep(-2., 6., vL.y); col = mix(col, mix(vec3(.05, .09, .018), vec3(.2, .3, .06), n3), fv * .92); fe = w3line(vein - .5, .016) * smoothstep(.35, .6, patchy); hgt += fv * .7; }
        else { fv = smoothstep(.5, .62, patchy) * step(vL.y, 26.); col = mix(col, vec3(.09, .2, .045) * (.5 + n3), fv * .8); }
      }
      col = mix(col, vec3(dot(col, vec3(.3, .5, .2))) * vec3(.6, .54, .86), off * .62);
      diffuseColor.rgb = col;`;
    const lit = `{ float ndv = max(dot(normal, normalize(vViewPosition)), 0.); vec3 wn = normalize(vW3N);
      float run = w3noise(vec2((uv.x + uv.y * .06) * 1.5, vL.y * .16 + uTime * 1.1)), drip = smoothstep(.5, .8, run) * (1. - abs(wn.y)); hgt += drip * .5 * uWet;
      if (kd == 1 || kd == 2) roughnessFactor *= .82 + .3 * n2; if (kd == 3) { roughnessFactor = mix(roughnessFactor, .85, fuseM); metalnessFactor *= 1. - fuseM * .8; } roughnessFactor = mix(roughnessFactor, roughnessFactor * .7, ed);
      if (ele > .5 && ele < 1.5) { roughnessFactor = mix(roughnessFactor, .16, fv); hgt += fv * .5; } if (ele > 3.5 && ele < 4.5) { roughnessFactor = mix(roughnessFactor, .42, fv); metalnessFactor = mix(metalnessFactor, .7, fv); hgt += fv * .6; }
      normal = w3bump(normal, -vViewPosition, hgt * (1. - w3sn * .7)); wn = normalize(inverseTransformDirection(normal, viewMatrix));
      roughnessFactor = mix(roughnessFactor, .14, uWet * (max(drip, smoothstep(.45, .7, wn.y + n1 * .3)) * .85)); totalEmissiveRadiance += vec3(.16, .2, .3) * pow(1. - ndv, 3.) * uWet * .7;
      if (metalnessFactor > .3) { vec3 mr = reflect(-vec3(.612, .5, .612), wn); float hz = smoothstep(-.15, .12, mr.y) * (1. - smoothstep(.12, .7, mr.y)), sn = pow(max(dot(mr, normalize(vec3(-.45, .7, .55))), 0.), 14.);
        totalEmissiveRadiance += (diffuseColor.rgb * (vec3(1., .72, .42) * hz * .34 + vec3(1., .86, .62) * sn * 1.1) + vec3(.05, .07, .13) * smoothstep(.3, 1., mr.y)) * metalnessFactor * w3cloud(vW3P.xz) * (1. - w3sn); }
      // The tower's own light falls on its own stones.
      if (vK.w > .5) { vec3 to = vec3(0., vK.z, 0.) - vL; float dd = dot(to, to), nl = max(dot(normalize(vLN), to / sqrt(dd)) * .8 + .2, 0.); vec3 lc = vK.w < 1.5 ? vec3(.12, .5, 1.) : vK.w < 2.5 ? vec3(1., .34, .06) : vK.w < 3.5 ? vec3(.72, .42, .8) : vK.w < 4.5 ? vec3(1., .66, .26) : vec3(.4, .8, .2);
        float fl = vK.w > 1.5 && vK.w < 2.5 ? .85 + .25 * w3noise(vec2(uTime * 7., vPc.x)) : vK.w > 2.5 && vK.w < 3.5 ? .6 + .7 * w3noise(vec2(uTime * 14., 3.)) : 1.; totalEmissiveRadiance += (diffuseColor.rgb + .02) * lc * nl * fl * (1. + 1.4 * uDark + 2. * ht) * 170. / (dd + 190.); }
      if (kd == 7) { float fk = .9 + .16 * sin(uTime * 7. + tone * 40.) * sin(uTime * 3.1 + tone * 90.); totalEmissiveRadiance *= (.72 + 1.15 * uDark) * fk * (.75 + .5 * smoothstep(0., 1., n1)); }
      if (kd == 9) totalEmissiveRadiance *= mix(vec3(.75, .32, .3), vec3(1.05, 1.12, 1.25), smoothstep(.35, 1., ndv)) * (.78 + .24 * sin(uTime * 2.4 + tone * 9.) + .5 * uDark) * (.8 + .4 * n2) * (1. + ht);
      if (kd == 12) totalEmissiveRadiance *= .25 + .5 * smoothstep(.2, .9, n1) + step(.72, fract((vW3P.x - vW3P.z + vW3P.y) * .22)) * .5; if (kd == 11 || kd == 15) totalEmissiveRadiance += vec3(.7, .85, 1.) * step(.985, w3hash(floor(vW3P.xy * 1.4 + vW3P.z))) * pow(.5 + .5 * sin(uTime * 2. + vW3P.x), 10.);
      if (kd == 13) totalEmissiveRadiance += vec3(.16, .12, .34) * pow(1. - ndv, 2.) + mix(vec3(.4, .16, 1.05), vec3(1., .75, .9), smoothstep(.6, .9, ht)) * ht * .6 * smoothstep(.3, .8, w3noise(vW3P.xy * .13 + floor(uTime * 8.)));
      if (ele > .5 && ele < 1.5) totalEmissiveRadiance += vec3(.03, .34, .75) * (fe * .8 + fv * .1 + pow(1. - ndv, 3.) * fv * .5); else if (ele > 1.5 && ele < 2.5) totalEmissiveRadiance += vec3(1.7, .36, .03) * fe * (.6 + .5 * sin(uTime * 2. + n1 * 9.)); else if (ele > 2.5 && ele < 3.5) totalEmissiveRadiance += mix(vec3(.6, .2, 1.5), vec3(1.5, 1., .2), step(.5, tone)) * fe; else if (ele > 5.5) totalEmissiveRadiance += vec3(.5, 1.25, .1) * fe * (.6 + .4 * sin(uTime * 1.6 + n1 * 9.));
      if (kd == 14) totalEmissiveRadiance += diffuseColor.rgb * (.16 + .5 * pow(1. - ndv, 2.) + 1.6 * ht + .25 * uDark);
      totalEmissiveRadiance *= 1. - .95 * off;
      totalEmissiveRadiance += vec3(1.5, .34, .03) * smoothstep(.2, 1., ht) * smoothstep(9., 24., vL.x) * step(3.5, float(kd)) * step(float(kd), 4.5) * ht * step(vK.w, .5);
      totalEmissiveRadiance += vec3(1.3, .6, .1) * vFly * .3; }`;
    local.uLeafA.value = new T.Vector3(1, 1, 1);
    local.uLeafB.value = new T.Vector3(1, 1, 1);
    const uni = { ...local };
    const add = { transparent: true, depthWrite: false, blending: T.AdditiveBlending };
    const spriteFS =
      'varying vec2 q; varying vec3 vC; void main(){ float r = length(q); if (r > 1.) discard; float a = pow(1. - r, 2.4); gl_FragColor = vec4(vC * a, 1.); }';
    const patched = (opt, p = {}) =>
      W.patch(
        Object.assign(new T.MeshStandardMaterial({ vertexColors: true }), p),
        Object.assign({ surf: true, snow: 1 }, opt),
      );
    MATS = {
      solid: patched({
        key: 'tw-solid',
        uniforms: uni,
        vertPars: `attribute vec4 aPiece, aKind; ${vary}`,
        vert: `vColor.rgb = color; vK = aKind; vL = position; vLN = normal; vI = instanceColor; vPc = aPiece.xyz; ${build} ${settle}`,
        fragPars: vary + helpers,
        frag: paint,
        emissive: lit,
      }),
      depth: (() => {
        const m = new T.MeshDepthMaterial();
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, W.uniforms);
          sh.vertexShader = sh.vertexShader
            .replace(
              '#include <common>',
              `#include <common>\n${W.GLSL}\nattribute vec4 aPiece, aKind; varying float vFly;`,
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>\n#ifdef USE_INSTANCING_COLOR\n${build} ${settle}\n#endif`,
            );
        };
        m.customProgramCacheKey = () => 'tw-depth';
        return m;
      })(),
      // Small shared parts that are tinted by their instance colour.
      tint: patched({ key: 'tw-tint' }),
      glow: patched({ snow: 0, key: 'tw-glow' }),
      // Ice: opaque so it sorts and casts. Deep blue inside, cyan where light gathers, white only in pinprick glints.
      // Instance colour: r = charge, g = fusion element, b = growth 0..1.
      ice: patched(
        {
          snow: 0,
          key: 'tw-ice',
          uniforms: uni,
          vertPars: 'attribute vec4 aPiece; varying vec3 vI, vG;',
          vert: 'vG = color; vColor.rgb = color; vI = instanceColor; { float g = clamp((vI.b * 1.5 - aPiece.w) / .5, 0., 1.); transformed = mix(vec3(aPiece.x, min(aPiece.y, position.y), aPiece.z), transformed, g); }',
          fragPars: 'varying vec3 vI, vG; uniform float uDark, uSeason;',
          frag: `float ek = vG.r, tone = vG.b; diffuseColor.rgb = mix(vec3(.003, .03, .19), vec3(.02, .25, .62), tone * tone); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .78, .95), smoothstep(.88, 1., ek) * .55);
          if (vI.g > 5.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.02, .16, .03), .5); else if (vI.g > 2.5 && vI.g < 3.5) diffuseColor.rgb = mix(vec3(.03, .008, .16), vec3(.14, .04, .5), tone * tone); else if (vI.g > 1.5 && vI.g < 2.5) diffuseColor.rgb = mix(vec3(.16, .02, .004), vec3(.01, .06, .24), smoothstep(.75, 1., ek)); `,
          emissive: `{ vec3 wn = normalize(vW3N), vd = -vec3(.612, .5, .612), rf = refract(vd, wn, .72); float fr = 1. - max(dot(wn, -vd), 0.);
          // Look into the stone along the bent ray: a near layer of cracks and a far layer of slow light.
          vec3 q1 = vW3P * .16 + rf * 1.1, q2 = vW3P * .1 + rf * 3.4; float t0 = uTime * .12;
          float crack = 1. - smoothstep(.0, .07, abs(w3noise(q1.xy * 2.2 + q1.z * 1.7) - .5)), deep = smoothstep(.45, .85, w3noise(q2.xz * 1.6 + vec2(q2.y, t0)));
          vec2 sc = floor(vW3P.xy * 1.1 + vW3P.z * .7); float sp = step(.975, w3hash(sc)) * pow(.5 + .5 * sin(uTime * 2.6 + w3hash(sc + 7.) * 40.), 12.);
          vec3 a = vec3(.002, .035, .2), b = vec3(.01, .3, .62), e = vec3(.09, .5, .8);
          if (vI.g > 1.5 && vI.g < 2.5) { float heart = pow(1. - fr, 2.5); a = mix(vec3(.002, .02, .16), vec3(.8, .12, .004), heart); b = mix(vec3(0.), vec3(1.1, .4, .02), heart); e = mix(vec3(.02, .3, .75), vec3(1.2, .42, .02), heart); } else if (vI.g > 2.5 && vI.g < 3.5) { a = vec3(.05, .012, .26); b = vec3(.75, .4, .06) * (.3 + step(.5, w3noise(vec2(uTime * 11., q2.x)))); e = vec3(.2, .09, .8); }
          totalEmissiveRadiance += vI.r * (1. + .5 * uDark) * (a * (.35 + tone) + b * deep * (.3 + .5 * tone) + e * (crack * .2 + pow(ek, 12.) * .32 + pow(fr, 3.) * .34)) + vec3(1.1, 1.5, 1.7) * sp; }`,
        },
        { roughness: 0.1 },
      ),
      cloth: W.mergedMat({
        snow: 0,
        side: 'double',
        vert: 'float fp = instanceMatrix[3].x * .37 + instanceMatrix[3].z * .21; transformed.z += sin(uTime * 6.5 - position.x * .62 + fp) * position.x * (.1 + uWind * .25); transformed.y -= position.x * position.x * .012 * (1. - uWind); transformed.y += sin(uTime * 5. - position.x * .5 + fp) * position.x * .05; vFold = cos(uTime * 6.5 - position.x * .62 + fp) * min(position.x * .3, 1.);',
        vertPars: 'varying float vFold;',
        fragPars: 'varying float vFold;',
        frag: 'diffuseColor.rgb *= .62 + .3 * vFold + .1 * w3noise(vW3P.xy * 2.);',
      }),
      // Long banners that hang down a wall: pinned at the top, lifted by the wind further down.
      hang: W.mergedMat({
        snow: 0,
        side: 'double',
        vert: 'float fp = instanceMatrix[3].x * .37 + instanceMatrix[3].z * .21, dn = -position.y; transformed.z += dn * (.03 + uWind * .3) * (.55 + .45 * sin(uTime * 2.3 + fp)) + sin(uTime * 4.6 - dn * .5 + fp) * dn * (.02 + uWind * .1); transformed.x += sin(uTime * 3.1 - dn * .35 + fp) * dn * .025;',
      }),
      // Ball lightning: a violet shell round a gold heart with plasma crawling over it. Instance colour: r = charge, g = fusion.
      orb: new T.ShaderMaterial({
        uniforms: { ...W.uniforms },
        vertexShader:
          'varying vec3 vC, vNv, vL; void main(){ vC = instanceColor; vL = position; mat4 m = modelMatrix * instanceMatrix; vNv = normalize(mat3(viewMatrix) * mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} varying vec3 vC, vNv, vL; void main(){ float f = clamp(normalize(vNv).z, 0., 1.); vec2 u = vL.xy * 2.6 + vL.z * 1.7;
          float n = abs(w3noise(u + uTime * 1.3) - w3noise(u * 1.3 - uTime * 1.7 + 9.)), v = smoothstep(.12, .0, n), g = smoothstep(.35, .95, f + (w3noise(u * .7 + uTime) - .5) * .5);
          vec3 rim = vec3(.3, .04, 1.), mid = vec3(1.1, .46, .02), vein = vec3(1.3, .95, .25); if (vC.g > .5 && vC.g < 1.5) { rim = vec3(.02, .16, .9); mid = vec3(.05, .7, 1.05); vein = vec3(1.2, 1.1, .5); } else if (vC.g > 3.5) { rim = vec3(.8, .05, .004); mid = vec3(1.15, .27, .012); vein = vec3(1.3, .75, .15); } else if (vC.g > 1.5 && vC.g < 2.5) { rim = vec3(1., .06, .5); mid = vec3(1.4, .4, .02); vein = vec3(1.3, .5, 1.4); }
          gl_FragColor = vec4((mix(rim, mid, g) + vein * v * .55) * min(vC.r, 1.5), 1.); }`,
      }),
      spark: new T.MeshBasicMaterial({ color: 0xffffff }),
      aura: new T.ShaderMaterial({
        ...add,
        vertexShader:
          'varying vec3 vC, vN; void main(){ vC = instanceColor; mat4 m = modelMatrix * instanceMatrix; vN = normalize(mat3(viewMatrix) * mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.); }',
        fragmentShader:
          'varying vec3 vC, vN; void main(){ gl_FragColor = vec4(vC * pow(clamp(normalize(vN).z, 0., 1.), 3.), 1.); }',
      }),
      // Smoke. Instance colour: r = opacity, g = 0 soot, 1 dust, 2 steam.
      smoke: new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...W.uniforms },
        vertexShader: `varying vec2 q; varying vec3 vC; varying float s; void main(){ q = position.xy; vC = instanceColor; mat4 m = modelMatrix * instanceMatrix; s = m[3].x * .13 + m[3].y * .02; vec4 v = viewMatrix * m[3]; v.xy += position.xy * length(m[0].xyz); v.z += 8.; gl_Position = projectionMatrix * v; }`,
        fragmentShader: `${W.GLSL} varying vec2 q; varying vec3 vC; varying float s; void main(){ float d = length(q) + (w3fbm(q * 1.8 + s + uTime * .2) - .5) * .9, a = (1. - smoothstep(.25, .8, d)) * vC.r * step(length(q), 1.), l = clamp(.4 + q.y * .4 - q.x * .5, 0., 1.); vec3 c = mix(vec3(.12, .09, .11), vec3(.75, .55, .42), l); c = mix(c, mix(vec3(.42, .33, .27), vec3(.95, .78, .58), l), clamp(vC.g, 0., 1.)); c = mix(c, mix(vec3(.5, .58, .72), vec3(1., .96, .9), l), clamp(vC.g - 1., 0., 1.)); if (vC.b > 2.) c = mix(vec3(.16, .06, .34), vec3(.72, .4, 1.), l); gl_FragColor = vec4(c, a); }`,
      }),
      // A shaft of light: a tube or cone that fades along its length (y 0 to 1) and towards its edges.
      shaft: new T.ShaderMaterial({
        ...add,
        uniforms: { ...W.uniforms },
        vertexShader:
          'varying vec3 vC, vN; varying vec2 vY; void main(){ vC = instanceColor; vY = vec2(position.y, atan(position.z, position.x)); mat4 m = modelMatrix * instanceMatrix; vN = normalize(mat3(viewMatrix) * mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} varying vec3 vC, vN; varying vec2 vY; void main(){ float f = clamp(normalize(vN).z, 0., 1.), a = pow(f, 2.2) * pow(1. - vY.x, 1.5) * smoothstep(0., .05, vY.x) * (.75 + .45 * w3noise(vec2(vY.y * 3., vY.x * 5. - uTime * .5))); gl_FragColor = vec4(vC * a, 1.); }`,
      }),
      halo: new T.ShaderMaterial({
        ...add,
        vertexShader: `varying vec2 q; varying vec3 vC; void main(){ q = position.xy; vC = instanceColor; mat4 m = modelMatrix * instanceMatrix; vec4 v = viewMatrix * m[3]; v.xy += position.xy * length(m[0].xyz); v.z += 14.; gl_Position = projectionMatrix * v; }`,
        fragmentShader: spriteFS,
      }),
      // The same with a dark middle: light round a thing that must keep its own colour.
      aureole: new T.ShaderMaterial({
        ...add,
        vertexShader: `varying vec2 q; varying vec3 vC; void main(){ q = position.xy; vC = instanceColor; mat4 m = modelMatrix * instanceMatrix; vec4 v = viewMatrix * m[3]; v.xy += position.xy * length(m[0].xyz); v.z += 14.; gl_Position = projectionMatrix * v; }`,
        fragmentShader: spriteFS.replace('2.4);', '2.) * smoothstep(.05, .42, r) * 1.5;'),
      }),
      // What a tower does to the ground it stands on. It is pulled towards the camera, which moves nothing on screen but
      // lets it lie on the grass. Instance colour: r = strength, g = element (FUSE), b = seed.
      ground: new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        uniforms: { ...W.uniforms },
        vertexShader: `varying vec2 q; varying vec3 vC; void main(){ q = position.xy; vC = instanceColor; mat4 m = modelMatrix * instanceMatrix; vec4 v = m[3]; v.xz += position.xy * vec2(1., -1.) * length(m[0].xyz); v = viewMatrix * v; v.z += 7.; gl_Position = projectionMatrix * v; }`,
        fragmentShader: `${W.GLSL} varying vec2 q; varying vec3 vC; void main(){ float r = length(q); if (r > 1.) discard; float an = atan(q.y, q.x), e = vC.g, s = vC.b * 7.; vec4 o = vec4(0.); float n = w3fbm(q * 3.2 + s), n2 = w3noise(q * 11. + s);
          float in0 = smoothstep(.46, .62, r);
          if (e < 1.5) { float fern = abs(fract(an * 2.546 + .06 * sin(r * 26.) + (n - .5) * .5) - .5) * 2., edge = .62 + .3 * n + .12 * fern, m = (1. - smoothstep(edge - .22, edge, r)) * in0; float li = pow(fern, 5.) * .6 + pow(abs(sin(r * 34. + fern * 5.)), 8.) * .25 + n2 * .3; vec3 c = mix(vec3(.14, .4, .7), vec3(.75, .92, 1.), li); float g = step(.9, w3hash(floor(q * 30.))) * pow(.5 + .5 * sin(uTime * 2. + w3hash(floor(q * 30.) + 3.) * 40.), 8.); float a = m * (.42 + .5 * li) * vC.r; o = vec4(c * a * .8 + vec3(.4, .8, 1.) * g * m * vC.r * .8, a); }
          else if (e < 2.5) { float m = (1. - smoothstep(.45 + .3 * n, .72 + .3 * n, r)) * in0, v = 1. - smoothstep(0., .05, abs(w3noise(q * 5.5 + s) - .5)); float a = m * .78; o = vec4(vec3(.028, .018, .016) * a, a); o.rgb += vec3(1.3, .28, .03) * v * m * (.45 + .4 * sin(uTime * 2.2 + n * 14.)) * (1. - smoothstep(.45, .8, r)) * vC.r; o.rgb += vec3(.6, .16, .02) * pow(1. - r, 2.) * in0 * (.85 + .2 * sin(uTime * 9. + s)) * vC.r * .8; }
          else if (e > 7.5) { float b = smoothstep(.1, .0, abs(r - .86)), t = .6 + .4 * sin(an * 12. + uTime * .8); o = vec4(vec3(1., .62, .2) * b * b * t * vC.r, 0.); }
          else if (e > 6.5) { float b = smoothstep(.05, .0, abs(r - .8)) + .6 * smoothstep(.03, .0, abs(r - .7)), ray = smoothstep(.75, 1., abs(fract(an * 2.546) - .5) * 2.) * smoothstep(.7, .78, r) * (1. - smoothstep(.86, .98, r)); o = vec4(vec3(1., .66, .26) * (pow(1. - r, 1.6) * .5 * in0 + (b * .3 + ray * .5) * (.85 + .15 * sin(uTime * 1.3 + s))) * vC.r, 0.); }
          else if (e > 5.5) { float w = abs(fract(an * .955 + .13 * sin(r * 9. + s) + (n - .5) * .5) - .5) * r, root = 1. - smoothstep(.012, .06, w), m = (1. - smoothstep(.5 + .3 * n, .82 + .16 * n, r)) * in0, a = m * (.45 + .5 * root) * min(vC.r, 1.); vec3 c = mix(vec3(.03, .06, .012), vec3(.13, .1, .035) * (.6 + n2), root); float g = step(.94, w3hash(floor(q * 26.) + 5.)) * pow(.5 + .5 * sin(uTime * 1.4 + w3hash(floor(q * 26.)) * 40.), 6.); o = vec4(c * a + vec3(.45, 1.1, .1) * g * m * .7, a); }
          else { float t = floor(uTime * 9.), v = 1. - smoothstep(0., .03, abs(w3noise(q * 4. + s + t * 3.7) - .5)), on = step(.45, w3hash(vec2(t, floor(an * 1.6) + s))); float m = (1. - smoothstep(.4, .95, r)) * in0, a = m * .45 * n; o = vec4(vec3(.03, .02, .07) * a, a); o.rgb += (vec3(.45, .2, 1.1) * .22 + mix(vec3(.6, .3, 1.5), vec3(1.4, .9, .2), step(.6, w3hash(vec2(t, 5.)))) * v * on * 1.1) * m * vC.r; }
          gl_FragColor = o; }`,
      }),
      flame: new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        uniforms: { ...W.uniforms },
        vertexShader: `${W.GLSL} varying vec3 vC, vNv; varying vec2 vF; void main(){ vC = instanceColor; mat4 m = modelMatrix * instanceMatrix; vec3 p = position; float ph = m[3].x * 1.7 + m[3].z * 2.3, y = p.y;
          p.xz *= .88 + .3 * w3noise(vec2(ph + atan(p.z, p.x) * 1.3, y * 3.2 - uTime * 3.6));
          p.x += (sin(uTime * 6.3 + ph - y * 4.5) * .16 + sin(uTime * 11. + ph * 2. - y * 7.) * .06) * y * y; p.z += cos(uTime * 5.1 + ph * 1.3 - y * 4.) * .15 * y * y; p.y *= .9 + .16 * sin(uTime * 8.7 + ph) * sin(uTime * 3.1 + ph);
          vF = vec2(ph, y); vNv = normalize(mat3(viewMatrix) * mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * m * vec4(p, 1.); }`,
        fragmentShader: `${W.GLSL} varying vec3 vC, vNv; varying vec2 vF; void main(){ float f = clamp(normalize(vNv).z, 0., 1.), y = vF.y;
          float n = w3noise(vec2(vF.x + vNv.x * 2.2, y * 4.5 - uTime * 4.2));
          float heat = f * 1.05 - y * .95 + (n - .5) * .6;
          vec3 c = mix(vec3(.85, .07, .015), vec3(1.7, .36, .03), smoothstep(-.3, .2, heat)); c = mix(c, vec3(1.75, .78, .08), smoothstep(.24, .62, heat)); c = mix(c, vec3(1.7, 1.2, .3), smoothstep(.72, 1.08, heat)); if (vC.b > 1.5) c = c.bgr * vec3(.7, .62, .62) + vec3(0., .1, .05) * heat; vec3 tn = vec3(vC.rg, min(vC.b, 1.));
          float a = smoothstep(.02, .4, f + (n - .5) * .35) * (1. - smoothstep(.62, 1.02, y + (n - .5) * .5)) * smoothstep(-.02, .1, y);
          gl_FragColor = vec4(c * tn * a, a * .94); }`,
      }),
    };
  }

  // ---------- shared small parts ----------
  const one = (fn, mat, o) => {
    const k = kit();
    fn(k);
    return makePart(mat === MATS.solid || mat === MATS.ice ? bakeGeo(k.g) : W.merge(k.g, { flat: false }), mat, o);
  };
  // A person, 15 high, looking along +x. dress: { coat, legs, hood: 'hood' | 'hat', cape, plume }.
  function person(k, d) {
    for (const e of [-1, 1]) {
      k.box(3, 1.5, 1.9, M.leather, 0.4, 0, e * 1.5, { b: 0.5 });
      k.turn(
        [
          [1.2, 0],
          [1.25, 3.4],
        ],
        8,
        d.legs,
        0,
        1.2,
        e * 1.4,
        { smooth: true },
      );
    }
    k.turn(
      [
        [3.7, 0],
        [3.3, 1.2],
        [2.35, 4.2],
        [2.9, 6],
        [2.5, 7],
        [1.2, 7.7],
        [0, 7.7],
      ],
      14,
      d.coat,
      0,
      3.4,
      0,
      { smooth: true },
    );
    k.torus(2.55, 0.45, M.leather, 0, 7.3, 0, { seg: 8, ts: 3 });
    k.box(0.7, 1.3, 1.5, M.gold, 2.6, 6.7, 0, { b: 0.2 });
    k.ball(2.75, d.skin || M.skin, 0.75, 13.2, 0);
    k.ball(0.55, d.skin || M.skin, 3.5, 12.8, 0);
    for (const e of [-1, 1]) {
      k.ball(0.4, M.dark, 3.2, 13.7, e * 1.05);
      k.ball(0.14, M.white, 3.52, 13.9, e * 1.05 - 0.1);
    }
    if (d.hood === 'hood') {
      k.turn(
        [
          [2.9, 0],
          [3.3, 0.8],
          [2.6, 2],
        ],
        14,
        d.coat,
        -0.2,
        9.9,
        0,
        { smooth: true },
      );
      k.ball(3.15, d.coat, -0.55, 13.6, 0);
      k.spike([-1.8, 14.8, 0], [-6, 14.2, 0], 2.1, d.coat, 8);
      k.beam([-2.6, 7, 1.7], [-4.6, 13.4, 2.6], 2.3, M.leather);
      for (let i = 0; i < 4; i++)
        k.beam(
          [-4.4 - (i % 2) * 0.6, 13, 2.2 + (i >> 1) * 0.8],
          [-5 - (i % 2) * 0.8, 16.6, 2.4 + (i >> 1) * 1],
          0.75,
          i % 2 ? M.cream : d.plume,
          0.75,
          0,
        );
      if (d.plume) k.beam([-1.6, 15.8, 1.6], [-4.6, 19.4, 2.2], 1, d.plume, 0.4, 0);
    } else {
      k.turn(
        [
          [4.7, 0],
          [4.7, 0.5],
          [3, 1.1],
          [2.7, 2.6],
          [1.4, 3.8],
          [0, 4.1],
        ],
        14,
        d.hat || M.iron,
        0.4,
        14.5,
        0,
        { smooth: true },
      );
      k.turn(
        [
          [3, 1],
          [3.15, 1.2],
          [3.1, 1.9],
        ],
        14,
        M.gold,
        0.4,
        14.5,
        0,
      );
      for (const e of [-1, 1]) k.spike([3.3, 12, 0], [2.7, 11.4, e * 2.4], 0.75, M.hair, 5);
      k.box(1, 6, 4, M.leather, 2.7, 3.4, 0, { b: 0.4 }); // apron
    }
    if (d.cape)
      k.add(
        turned(
          [
            [4.6, 0],
            [2.4, 7.4],
          ],
          10,
          true,
          Math.PI * 0.62,
        ),
        d.cape,
        -1.1,
        2.6,
        0,
        { s: [0.75, 1, 1] },
      );
  }
  function sharedParts() {
    const quad = new T.PlaneGeometry(2, 2),
      flat = { cast: false, receive: false };
    Object.assign(P, {
      halo: makePart(quad, MATS.halo, { ...flat, order: 6 }),
      aureole: makePart(quad, MATS.aureole, { ...flat, order: 6 }),
      ground: makePart(quad, MATS.ground, { ...flat, order: 2 }),
      flame: makePart(
        turned(
          [
            [0, 0],
            [0.3, 0.02],
            [0.44, 0.12],
            [0.47, 0.24],
            [0.42, 0.38],
            [0.33, 0.52],
            [0.23, 0.66],
            [0.14, 0.8],
            [0.06, 0.92],
            [0, 1],
          ],
          24,
          true,
        ),
        MATS.flame,
        { ...flat, order: 5 },
      ),
      core: makePart(
        turned(
          [
            [0, 0],
            [0.3, 0.05],
            [0.4, 0.18],
            [0.36, 0.34],
            [0.26, 0.52],
            [0.14, 0.74],
            [0, 1],
          ],
          16,
          true,
        ),
        MATS.flame,
        { ...flat, order: 5.5 },
      ),
      smoke: makePart(quad, MATS.smoke, { ...flat, order: 4 }),
      aura: makePart(
        turned(
          [
            [1, 0],
            [1, 1],
          ],
          10,
          true,
        ),
        MATS.aura,
        { ...flat, order: 6 },
      ),
      spark: makePart(facet(new T.OctahedronGeometry(1, 0)), MATS.spark, flat),
      bolt: makePart(
        turned(
          [
            [1, 0],
            [1, 1],
          ],
          5,
          false,
        ),
        MATS.spark,
        flat,
      ),
      orb: makePart(new T.SphereGeometry(1, 28, 20), MATS.orb, flat),
      rod: one(
        (k) =>
          k.turn(
            [
              [1, 0],
              [1, 1],
            ],
            7,
            M.white,
          ),
        MATS.tint,
      ),
      hand: one((k) => k.ball(1, M.white, 0, 0, 0), MATS.tint),
      flag: one(
        (k) => {
          const p = [],
            q = (a, b, c) => p.push(...a, ...b, ...c),
            n = 9;
          const top = (i) => {
              const u = i / n;
              return [u * 13, 0.1 - u * 1.3, 0];
            },
            bot = (i) => {
              const u = i / n;
              return [u * 13, -7.6 + u * 1.5, 0];
            };
          for (let i = 0; i < n; i++) {
            if (i === n - 1) {
              q(top(i), bot(i), [11, -3.8, 0]);
              q(top(i), [11, -3.8, 0], top(n));
              q(bot(i), bot(n), [11, -3.8, 0]);
            } else {
              q(top(i), bot(i), bot(i + 1));
              q(top(i), bot(i + 1), top(i + 1));
            }
          }
          k.add(geoFrom(p), M.white);
        },
        MATS.cloth,
        { receive: false },
      ),
      // Falling snowflakes and gusts for the blizzard, thin splinters, the reticle of the Deadeye.
      flake: one(
        (k) => {
          for (let i = 0; i < 3; i++) {
            k.box(0.8, 6.4, 0.6, M.glow, 0, -3.2, 0, { rz: (i * Math.PI) / 3, b: 0 });
            for (const e of [-1, 1]) {
              const a = (i * Math.PI) / 3 + (e > 0 ? Math.PI : 0);
              k.box(2, 0.7, 0.6, M.glow, -Math.sin(a) * 2.2, Math.cos(a) * 2.2 - 0.35, 0, { rz: a, b: 0 });
            }
          }
        },
        MATS.glow,
        { cast: false },
      ),
      shard: one(
        (k) =>
          k.add(
            gem(
              [
                [0, -1],
                [0.55, -0.15],
                [0.5, 0.2],
                [0, 1],
              ],
              5,
            ),
            M.ice,
          ),
        MATS.ice,
      ),
      reticle: one(
        (k) => {
          k.torus(1, 0.055, M.glow, 0, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 30 });
          k.torus(0.62, 0.035, M.glow, 0, 0, 0, { rx: 0, ry: Math.PI / 2, seg: 24 });
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * TAU;
            k.beam(
              [0, Math.sin(a) * 0.72, Math.cos(a) * 0.72],
              [0, Math.sin(a) * 1.35, Math.cos(a) * 1.35],
              0.1,
              M.glow,
              0.1,
              0,
            );
          }
        },
        MATS.glow,
        flat,
      ),
      // Crew and their tools.
      bowmen: {
        green: one((k) => person(k, { coat: M.cGreen, legs: M.linen, hood: 'hood', plume: M.cRed }), MATS.solid),
        red: one(
          (k) => person(k, { coat: M.cRed, legs: M.leather, hood: 'hood', plume: M.gold, cape: M.cRed, skin: M.skinD }),
          MATS.solid,
        ),
        teal: one((k) => person(k, { coat: M.cTeal, legs: M.linen, hood: 'hood', plume: M.cream }), MATS.solid),
      },
      gunner: one((k) => person(k, { coat: M.cBlue, legs: M.linen, hat: M.iron }), MATS.solid),
      gunner2: one((k) => person(k, { coat: M.cRed, legs: M.linen, hat: M.gold, skin: M.skinD }), MATS.solid),
      bow: one((k) => {
        k.tube(
          [
            [-2.4, 7.8, 0],
            [-0.6, 6.8, 0],
            [0.9, 3.6, 0],
            [0.4, 0, 0],
            [0.9, -3.6, 0],
            [-0.6, -6.8, 0],
            [-2.4, -7.8, 0],
          ],
          0.6,
          M.beam,
          26,
          7,
        );
        k.turn(
          [
            [0.85, -1.3],
            [0.85, 1.3],
          ],
          8,
          M.leather,
          0.45,
          0,
          0,
        );
        for (const e of [-1, 1]) k.ball(0.75, M.gold, -2.4, e * 7.8, 0);
      }, MATS.solid),
      arrow: one((k) => {
        k.beam([0, 0, 0], [12, 0, 0], 0.7, M.pale, 0.7, 0);
        k.spike([11.6, 0, 0], [15, 0, 0], 1.3, M.steel, 4);
        for (const r of [0, 1]) k.box(3.4, 0.3, 2.6, M.cream, 1.6, -0.15, 0, { rx: (r * Math.PI) / 2, b: 0 });
      }, MATS.solid),
      shell: one((k) => {
        const o = { rz: -Math.PI / 2, smooth: true };
        k.turn(
          [
            [0, 0],
            [2, 0],
            [2, 5],
          ],
          14,
          M.cream,
          0,
          0,
          0,
          o,
        );
        k.turn(
          [
            [2.15, 0],
            [2.15, 1.2],
          ],
          14,
          M.gold,
          4,
          0,
          0,
          o,
        );
        k.turn(
          [
            [2, 0],
            [1.7, 2.4],
            [0.8, 4.6],
            [0, 5.2],
          ],
          14,
          M.red[0],
          5,
          0,
          0,
          o,
        );
      }, MATS.solid),
      shot: one((k) => k.ball(1, M.ironD, 0, 0, 0), MATS.solid),
      torch: one((k) => {
        k.beam([0, 0, 0], [8, 0, 0], 0.7, M.beam, 0.7, 0);
        k.turn(
          [
            [0.9, 0],
            [1.2, 1.4],
            [0, 1.4],
          ],
          6,
          M.lava,
          7.6,
          -0.6,
          0,
        );
      }, MATS.solid),
      // Seasons at the foot of a tower, and the builders' scaffold.
      leaves: one(
        (k) => {
          const c = [0xe08a26, 0xc8431f, 0xf0b030, 0xa8321c].map((h) => W.mat(h, 0.8, 0, 0, 0));
          for (let i = 0; i < 74; i++) {
            const a = i * 2.4,
              pile = i < 26,
              r = pile ? 16.5 + W.hash2(i, 3) * 3.4 : 13.6 + W.hash2(i, 5) * 8,
              b = pile ? 0.9 + (i % 5) * 0.12 + (i % 2) * 2.2 : a;
            k.add(
              new T.OctahedronGeometry(1, 0),
              c[i % 4],
              Math.cos(b) * r,
              r > 16.4 ? 0.8 + (pile ? W.hash2(i, 9) * 1.8 : 0) : 5,
              Math.sin(b) * r,
              { ry: a * 3, rx: W.hash2(i, 7) - 0.5, rz: W.hash2(i, 8) - 0.5, s: [1.5, 0.16, 0.95] },
            );
          }
        },
        MATS.tint,
        { cast: false },
      ),
      blooms: one(
        (k) => {
          const c = [0xff8fb8, 0xfff0f4, 0xffd45a, 0xb98af0].map((h) => W.mat(h, 0.7, 0, 0.06, 0));
          for (let i = 0; i < 30; i++) {
            const a = i * 2.4,
              r = 16.8 + W.hash2(i, 5) * 3,
              x = Math.cos(a) * r,
              z = Math.sin(a) * r,
              h = 2.4 + 2.6 * W.hash2(i, 2);
            k.beam([x, 0, z], [x + 0.4, h, z], 0.35, M.leaf[0], 0.35, 0);
            k.add(new T.OctahedronGeometry(1, 0), M.leaf[i % 3], x + 0.8, h * 0.4, z, { s: [1.3, 0.3, 0.6], ry: a });
            for (let j = 0; j < 5; j++) {
              const b = (j / 5) * TAU;
              k.add(
                new T.OctahedronGeometry(0.8, 0),
                c[i % 4],
                x + 0.4 + Math.cos(b) * 0.85,
                h + 0.2,
                z + Math.sin(b) * 0.85,
                { s: [1, 0.4, 0.75], ry: -b },
              );
            }
            k.ball(0.45, W.mat(0xffc83a, 0.7, 0, 0, 0), x + 0.4, h + 0.5, z);
          }
        },
        MATS.tint,
        { cast: false },
      ),
      // The gold star of a last upgrade: five points, thick in the middle, one unit from the middle to a point.
      star: one((k) => {
        const g = [];
        for (let i = 0; i < 10; i++) {
          const at = (j) => {
            const a = Math.PI / 2 + (j / 10) * TAU,
              r = j % 2 ? 0.5 : 1;
            return [Math.cos(a) * r, Math.sin(a) * r, 0];
          };
          g.push(...at(i), ...at(i + 1), 0, 0, 0.36, ...at(i + 1), ...at(i), 0, 0, -0.36);
        }
        k.add(geoFrom(g), m('plain', 0xffbe1e, 0.4, 0, 0.6, 0));
      }, MATS.solid),
      scaffold: one((k) => {
        for (const x of [-1, 1])
          for (const z of [-1, 1]) k.beam([x * 17, 0, z * 17], [x * 16, 40, z * 16], 1.3, M.pale);
        k.sides((s) => {
          for (const y of [12, 26]) {
            s.beam([17, y, -17.4], [17, y, 17.4], 1.1, M.pale);
            for (let j = 0; j < 4; j++) s.box(3, 0.7, 7.6, M.wood[j], 15.2, y + 0.5, -12.6 + j * 8.4, { b: 0.2 });
          }
          s.beam([17, 12, -16], [16.6, 26, 16], 0.9, M.wood[1]);
        });
      }, MATS.solid),
    });
    // Long banners in the colours of the branches, with a gold hem and device.
    P.hang = {};
    for (const [n, m] of [
      ['red', M.cRed],
      ['teal', M.cTeal],
      ['blue', M.cBlue],
      ['green', M.cGreen],
      ['violet', W.mat(0x6a45c8, 0.8)],
      ['amber', W.mat(0xc77a1e, 0.85)],
    ])
      P.hang[n] = one(
        (k) => {
          const w = 2.9,
            rows = 12,
            len = 17,
            half = (i) => w * (i > rows - 3 ? (rows - i) / 3 + 0.02 : 1),
            quadAt = (i, x0, x1, mm, dz) => {
              const y0 = (-i / rows) * len,
                y1 = (-(i + 1) / rows) * len,
                a = half(i),
                b = half(i + 1);
              k.add(
                geoFrom([
                  x0 * a,
                  y0,
                  dz,
                  x0 * b,
                  y1,
                  dz,
                  x1 * b,
                  y1,
                  dz,
                  x0 * a,
                  y0,
                  dz,
                  x1 * b,
                  y1,
                  dz,
                  x1 * a,
                  y0,
                  dz,
                ]),
                mm,
              );
            };
          for (let i = 0; i < rows; i++) {
            quadAt(i, -1, -0.8, M.gold, 0);
            quadAt(i, -0.8, 0.8, m, 0);
            quadAt(i, 0.8, 1, M.gold, 0);
          }
          const d = 1.9;
          for (const dz of [0.12, -0.12])
            k.add(geoFrom([0, -4, dz, -d, -7, dz, d, -7, dz, d, -7, dz, -d, -7, dz, 0, -10, dz]), M.gold);
        },
        MATS.hang,
        { receive: false },
      );
  }
  const ringlight = (x, y, z, s, c, k) => put(P.aureole, x, y, z, 0, 0, s, c.r * k, c.g * k, c.b * k);
  const halo = (x, y, z, s, c, k) => put(P.halo, x, y, z, 0, 0, s, c.r * k, c.g * k, c.b * k);

  // ---------- models ----------
  // Footing shared by the round towers: a bevelled slab sunk into the lawn with a lighter lip.
  const slab = (k, seg, lo, hi, r = 16.6) => {
    k.turn(
      [
        [r, -5],
        [r, 1.6],
        [r - 0.9, 2.6],
        [r - 1.2, 2.6],
      ],
      seg,
      lo,
      0,
      0,
      0,
    );
    k.turn(
      [
        [r - 1.2, 2.4],
        [r - 1.2, 3.8],
        [r - 2, 4.6],
        [0, 4.6],
      ],
      seg,
      hi,
      0,
      0,
      0,
    );
  };
  // Snow that lies on the tops in winter: a soft lump w by d.
  const drift = (s, x, y, z, w, d, h = 1.6, ry = 0) =>
    s.add(new T.SphereGeometry(1, 14, 8, 0, TAU, 0, Math.PI * 0.55), M.snow, x, y - 0.3, z, {
      s: [w / 2, h, d / 2],
      ry,
    });
  const icicle = (s, x, y, z, l) => s.spike([x, y, z], [x, y - l, z], 0.6, M.snow, 5);

  // Archers. A line: a slim red spire for one marksman, then a golden arbalest. B line: a broad teal deck with one more archer per step.
  function archer(has, L) {
    const b = kit(),
      t = kit(),
      w = kit(),
      A = has('A2'),
      B = has('B2'),
      A3 = has('A3'),
      B3 = has('B3'),
      R = has('R'),
      Cc = has('C2'),
      C3 = has('C3'),
      A4 = has('A4');
    const yD = A4 ? 59 : Cc ? (has('C4') ? 50 : C3 ? 46 : 40) : A3 ? 52 : A ? 45 : B3 ? 36 : B ? 34 : R ? 34 : 27,
      bw = A ? 7.4 : B ? 10 : 8.6,
      dw = Cc ? 13 : A3 ? 12.6 : A ? 10.8 : B ? 14.6 : 11.8,
      y0 = R ? 10 : 4,
      H = yD - 6.5 - y0;
    const tiles = A ? M.red : B ? M.teal : Cc ? M.ochre : M.green,
      tip = A || B || Cc ? M.gold : M.iron,
      flags = [],
      hang = [];
    b.box(31, 7.5, 31, M.stone[1], 0, -5, 0, { b: 1.2 });
    if (!R) {
      // a raw timber watchtower on four splayed legs
      for (let i = 0; i < 14; i++)
        b.box(4.5, 1.6, 5.4, pick(M.stone, i, 2), -10.5 + (i % 4) * 7, 2.1, -10.5 + (i >> 2) * 7, {
          b: 0.7,
          ry: W.hash2(i, 5) * 0.3,
        });
      b.sides((s, i) => {
        s.box(5.4, 4, 5.4, M.stone[2], 11, 2, 11, { b: 0.9 });
        s.beam([11, 5, 11], [7.6, yD, 7.6], 3.2, M.beam);
        for (let j = 0; j < 4; j++) s.torus(2.5, 0.42, M.rope, 8.8, 18.4 + j * 0.8, 8.8, { seg: 6 });
        s.beam([10.6, 7, -10], [8.2, 23, 8], 1.7, M.wood[1]);
        s.beam([10.6, 7, 10], [8.2, 23, -8], 1.7, M.wood[2]);
        s.beam([9.6, 15, -10.4], [9.6, 15, 10.4], 2, M.wood[0]);
        s.beam([8.4, 24, -9.4], [8.4, 24, 9.4], 2.2, M.beam);
        if (i === 0) {
          for (const e of [-1, 1]) s.beam([14.6, 2, e * 2.4], [11.6, yD + 5, e * 2.4], 1.1, M.pale);
          for (let j = 0; j < 9; j++)
            s.beam([14.3 - j * 0.33, 5 + j * 3, -3], [14.3 - j * 0.33, 5 + j * 3, 3], 0.9, M.wood[2]);
        }
      });
      b.turn(
        [
          [2.6, 0],
          [3.2, 3],
          [2.6, 6],
          [0, 6],
        ],
        10,
        M.wood[0],
        5.5,
        3.4,
        5.5,
        { smooth: true },
      );
      b.box(5, 4.4, 5, M.wood[2], -1, 3.4, 5.6, { ry: 0.3 });
      // lived in: a round shield on the rail, a practice butt with arrows in it, a lantern on a crook
      const disc = (r, h, m, x, y, z, o = {}) =>
        b.turn(
          [
            [0, 0],
            [r, 0],
            [r, h],
            [0, h * 1.25],
          ],
          18,
          m,
          x,
          y,
          z,
          { rx: Math.PI / 2, ...o },
        );
      disc(4.3, 0.8, M.gold, -4.6, yD + 4.4, dw + 0.9);
      disc(3.7, 1.2, M.green[2], -4.6, yD + 4.4, dw + 0.9);
      disc(1.3, 2, M.gold, -4.6, yD + 4.4, dw + 0.9);
      disc(4.6, 1.6, M.linen, 4, 8, 13.6, { rx: Math.PI / 2 - 0.25 });
      disc(3.1, 1.9, M.red[2], 4, 8, 13.6, { rx: Math.PI / 2 - 0.25 });
      disc(1.5, 2.2, M.cream, 4, 8, 13.6, { rx: Math.PI / 2 - 0.25 });
      for (const [x, y] of [
        [3.4, 8.4],
        [5.4, 7.2],
        [4.4, 10],
      ]) {
        b.beam([x, y, 15], [x + 1, y + 1.4, 20.4], 0.5, M.pale);
        b.box(1.4, 1.4, 1.6, M.cGreen, x + 0.9, y + 0.7, 20, { b: 0.2 });
      }
      b.tube(
        [
          [dw, yD + 3, 4.5],
          [dw + 4, yD + 5.4, 4.5],
          [dw + 6, yD + 3.4, 4.5],
        ],
        0.5,
        M.ironD,
        10,
        5,
      );
      b.turn(
        [
          [1.1, 0],
          [1.5, 2.6],
          [0, 2.6],
        ],
        6,
        M.window,
        dw + 6,
        yD - 1.6,
        4.5,
      );
      b.turn(
        [
          [2, 0],
          [0.5, 1.6],
          [0, 2.6],
        ],
        6,
        M.ironD,
        dw + 6,
        yD + 0.8,
        4.5,
      );
      b.box(2.6, 0.7, 2.6, M.ironD, dw + 6, yD - 2.2, 4.5);
    } else {
      b.box(26, 7, 26, M.mortar, 0, 2, 0);
      b.sides((s, i) => {
        for (let j = 0; j < 4; j++) s.box(3, 4, 6.4, pick(M.stone, j, i), 12.6, 2.4, -10.2 + j * 6.8 + 0.2, { b: 0.8 });
        for (let j = 0; j < 3; j++) s.box(2.6, 3.4, 8, pick(M.stone, j + 5, i), 11.7, 6.6, -8.5 + j * 8.5, { b: 0.8 });
        s.box(3.4, 1.6, 3.4, M.stone[2], 13, 6.2, 13);
        drift(
          w,
          ...[
            [12.6, 0],
            [0, 12.6],
            [-12.6, 0],
            [0, -12.6],
          ][i].flatMap((v, q) => (q ? [10.2, v] : [v])),
          i % 2 ? 22 : 3.4,
          i % 2 ? 3.4 : 22,
          1.3,
        );
        const stoneTop = A ? Math.floor((H * 0.5) / 4.4) : 0,
          pw = (bw * 2) / 6,
          yW = y0 + stoneTop * 4.4;
        for (let r = 0; r < stoneTop; r++)
          for (let j = 0; j < 3; j++)
            s.box(
              2.4,
              4.2,
              bw * 0.68,
              pick(M.stone, j + r * 4, i),
              bw + 0.6,
              y0 + r * 4.4,
              (j - 1) * bw * 0.7 + (r % 2 ? 1 : -1),
              { b: 0.7 },
            );
        for (let j = 0; j < 6; j++)
          s.box(1.4, yD - 6 - yW, pw * 0.94, pick(M.wood, j, i + 3), bw, yW, (j - 2.5) * pw, { b: 0.35 });
        s.box(3.4, H + 1, 3.4, A ? M.stone[2] : M.beam, bw, y0 - 0.4, bw);
        if (stoneTop) s.box(3, 1.5, bw * 2 + 3, M.slab, bw + 0.6, yW - 0.6, 0, { b: 0.4 });
        const wy = y0 + H * (A ? 0.62 : 0.36);
        for (const z of B ? [-4.6, 4.6] : [0]) {
          s.box(1, 6.4, 4.4, M.window, bw + 0.6, wy, z, { b: 0 });
          s.box(1.8, 1.3, 7, M.pale, bw + 1.2, wy - 1.2, z, { b: 0.3 });
          s.box(1.8, 1.3, 7, M.pale, bw + 1.2, wy + 6.2, z, { b: 0.3 });
          s.box(1.4, 6.6, 0.8, M.beam, bw + 1.1, wy, z, { b: 0 });
          s.box(1.4, 0.8, 4.4, M.beam, bw + 1.1, wy + 3, z, { b: 0 });
          for (const e of [-1, 1]) s.box(1.4, 6.6, 1.2, M.pale, bw + 1.1, wy, z + e * 2.7, { b: 0 });
        }
        for (const f of A ? [0.5] : [0.1, 0.92]) {
          s.box(1, 1.9, bw * 2 + 4.4, M.iron, bw + 1.7, y0 + H * f, 0, { b: 0.3 });
          for (const e of [-0.8, 0.8]) s.box(0.9, 1.2, 1.2, M.steel, bw + 2.3, y0 + H * f + 0.35, e * bw, { b: 0.3 });
        }
        s.box(4.4, 5, 4.4, M.iron, bw + 0.4, y0 - 0.8, bw + 0.4);
        // Shingled skirt roof under the deck, flared further on the wide tower.
        const rows = B ? 4 : 3,
          eave = B ? 18 : A ? 14 : 14.6,
          yE = yD - 9.2;
        for (let r = 0; r < rows; r++) {
          const n = 7 - r,
            span = (eave - r * 2.2) * 2 + 2.6,
            q = span / n;
          for (let j = 0; j < n; j++)
            s.box(
              1.1,
              5,
              q * 0.93,
              pick(tiles, j + r * 7, i + r),
              eave - r * 2.2,
              yE + r * 2.4,
              (j - (n - 1) / 2) * q,
              { rz: 0.86, b: 0.3 },
            );
          drift(
            w,
            ...(i === 0
              ? [eave - 3, yE + 3.4, 0, 6, eave * 1.8]
              : i === 1
                ? [0, yE + 3.4, eave - 3, eave * 1.8, 6]
                : [0, -40, 0, 1, 1]),
            1.5,
          );
        }
        s.beam([eave + 1.2, yE - 0.4, eave + 1.2], [bw, yE + 7.6, bw], 2, tip);
        s.spike([eave + 0.6, yE + 0.3, eave + 0.6], [eave + 3.4, yE + 3.4, eave + 3.4], 1.3, tip, 6);
        for (const e of [-1, 0, 1])
          s.beam([bw + 1, yE - 5, e * bw * 0.8], [eave - 1.4, yE + 0.6, e * bw * 0.8], 1.2, M.beam);
        for (let j = 0; j < 7; j++)
          if (i < 2) {
            const u = ((j - 3) / 3) * eave,
              l = 2 + 3 * W.hash2(j, i);
            icicle(w, i ? u : eave + 1.4, yE - 0.8, i ? eave + 1.4 : u, l);
          }
        if (i < 2) {
          const z = B ? 0 : bw * 0.74,
            y = y0 + H * 0.72;
          s.beam([bw + 1, y, z], [bw + 4.6, y + 0.6, z], 0.8, M.ironD, 0.8, 0);
          s.turn(
            [
              [0.3, 0],
              [1.7, 0.5],
              [1.7, 0.9],
            ],
            6,
            M.ironD,
            bw + 4.4,
            y - 5.2,
            z,
          );
          s.turn(
            [
              [1.1, 0],
              [1.4, 2.2],
              [0, 2.2],
            ],
            6,
            M.window,
            bw + 4.4,
            y - 4.3,
            z,
          );
          s.turn(
            [
              [1.9, 0],
              [0.4, 1.5],
              [0, 2.4],
            ],
            6,
            M.ironD,
            bw + 4.4,
            y - 2.1,
            z,
          );
        }
      });
    }
    // Deck with a palisade; its posts end in gold on the branches.
    b.box(dw * 2 - 1, 1.6, dw * 2 - 1, M.wood[1], 0, yD + 0.6, 0);
    b.sides((s, i) => {
      s.box(3, 2.4, dw * 2 + 2, M.beam, dw - 0.4, yD, 0);
      const n = B ? 6 : 5,
        q = (dw * 2 - 3) / n;
      for (let j = 0; j < n; j++) {
        const z = (j - (n - 1) / 2) * q,
          hi = B || A3 ? 3.8 : 5;
        s.box(1.5, hi, q * 0.84, pick(A3 ? M.red : B ? M.teal : Cc ? M.ochre : M.wood, j + 9, i), dw, yD + 2, z, {
          b: 0.5,
        });
        s.spike([dw, yD + hi + 1.7, z], [dw, yD + hi + 4, z], q * 0.42, pick(M.wood, j + 9, i), 4);
      }
      s.box(2.3, 1.1, dw * 1.7, A || B || Cc ? M.gold : M.pale, dw + 0.1, yD + 4.6, 0, { b: 0.35 });
      s.box(3.2, 8.4, 3.2, M.beam, dw - 0.2, yD + 1, dw - 0.2);
      s.box(3.8, 1.2, 3.8, tip, dw - 0.2, yD + 9, dw - 0.2);
      if (tip === M.gold)
        s.turn(
          [
            [1.5, 0],
            [0.6, 1.6],
            [1.1, 2.6],
            [0, A3 ? 8 : 4.6],
          ],
          8,
          M.gold,
          dw - 0.2,
          yD + 10,
          dw - 0.2,
          { smooth: true },
        );
      for (let j = 0; j < 4; j++) s.torus(2.45, 0.42, M.rope, dw - 0.2, yD + 4 + j * 0.8, dw - 0.2, { seg: 6 });
      s.tube(
        [
          [dw + 1.2, yD + 6, dw - 1.6],
          [dw + 1.7, yD + 3.4, dw / 2],
          [dw + 1.7, yD + 2.6, 0],
          [dw + 1.7, yD + 3.4, -dw / 2],
          [dw + 1.2, yD + 6, 1.6 - dw],
        ],
        0.42,
        M.rope,
        16,
        6,
      );
    });
    for (const [x, z] of [
      [dw, dw],
      [-dw, dw],
      [dw, -dw],
    ])
      drift(w, x - 0.2, yD + 10, z - 0.2, 4, 4, 1.4);
    b.box(0.1, 0.1, 0.1, M.beam, 0, yD + 1, 0);
    const y1 = yD + 2.2;
    let posts = [[0, y1, 0, 1]];
    if (B && !B3)
      posts = [
        [4.8, y1, -5.6, 0.95],
        [-5.6, y1, 4.8, 0.95],
      ];
    if (B3) {
      // Storm: a second storey with its own little roof carries the third archer
      const yU = yD + 13;
      b.box(12.4, 12, 12.4, M.beam, -3.4, yD + 1, -3.4);
      b.box(16, 1.6, 16, M.wood[2], -3.4, yU, -3.4);
      b.sides((s, i) => {
        const o = [
            [-3.4, -3.4],
            [-3.4, 3.4],
            [3.4, 3.4],
            [3.4, -3.4],
          ][i],
          f = (x, y, z) => [x + o[0], y, z + o[1]];
        for (let j = 0; j < 4; j++)
          s.box(1.2, 9, 2.7, pick(M.wood, j, i), ...f(6.4, yD + 2.4, -4.2 + j * 2.8), { b: 0.3 });
        s.box(1, 4, 4, M.window, ...f(7, yD + 4.4, 0), { b: 0 });
        for (let j = 0; j < 5; j++)
          s.box(1, 4, 3.6, pick(M.teal, j, i), ...f(8.8, yU - 3, (j - 2) * 3.7), { rz: 0.9, b: 0.3 });
        for (let j = 0; j < 4; j++)
          s.box(1.2, 3.4, 3.4, pick(M.teal, j + 3, i), ...f(7.6, yU + 1.6, -5.4 + j * 3.6), { b: 0.4 });
        s.box(1.8, 1, 16, M.gold, ...f(7.7, yU + 4.6, 0), { b: 0.3 });
        s.box(2.4, 6.4, 2.4, M.beam, ...f(7.4, yU + 1, 7.4));
        s.spike(f(7.4, yU + 7.4, 7.4), f(7.4, yU + 11, 7.4), 1.6, M.gold, 6);
      });
      posts = [
        [9.6, y1, -6.4, 0.92],
        [-6.4, y1, 9.6, 0.92],
        [-3.4, yU + 1.6, -3.4, 0.95],
      ];
      for (const [x, z] of [
        [dw, -dw],
        [-dw, dw],
      ]) {
        b.beam([x, yD, z], [x, yD + 27, z], 1.3, M.beam);
        b.ball(1.5, M.gold, x, yD + 27.6, z);
        flags.push([x, yD + 26.4, z, 1.15, C.flagTeal]);
      }
      b.beam([-11, yU, -11], [-11, yU + 27, -11], 1.4, M.beam);
      b.ball(2, M.gold, -11, yU + 27.6, -11);
      flags.push([-11, yU + 26.6, -11, 1.6, C.flagTeal]);
      hang.push(['teal', dw + 2.2, yD + 0.6, 0, Math.PI / 2, 0.85], ['teal', 0, yD + 0.6, dw + 2.2, 0, 0.85]);
    } else if (!C3) {
      const my = yD + (A3 ? 36 : A ? 30 : B ? 25 : 21),
        q = 1 - dw;
      b.turn(
        [
          [1, 0],
          [0.7, my - yD],
          [0, my - yD],
        ],
        7,
        M.beam,
        q,
        yD,
        q,
      );
      b.ball(1.7, M.gold, q, my + 0.6, q);
      flags.push([
        q,
        my - 0.6,
        q,
        A3 ? 1.75 : A ? 1.45 : 1.25,
        A ? C.flagRed : B ? C.flagTeal : Cc ? C.flagGold : C.flag,
      ]);
    }
    if (Cc) hang.push(['amber', bw + 3, yD - 1.5, 0, Math.PI / 2, 1], ['amber', 0, yD - 1.5, bw + 3, 0, 1]);
    if (B)
      b.sides((s, i) => {
        if (i > 1) return;
        const z = i ? -9 : 9;
        s.turn(
          [
            [1.9, 0],
            [2.4, 6],
            [0, 6],
          ],
          8,
          M.beam,
          dw - 3,
          yD + 2,
          z,
          { smooth: true },
        );
        for (let j = 0; j < 5; j++) {
          s.beam(
            [dw - 3 + (j - 2) * 0.6, yD + 6, z + (j % 2)],
            [dw - 3 + (j - 2) * 1, yD + 12.6, z + (j - 2) * 0.7],
            0.55,
            M.pale,
            0.55,
            0,
          );
          s.box(1.2, 2.2, 1.2, j % 2 ? M.cTeal : M.cream, dw - 3 + (j - 2) * 1, yD + 11.6, z + (j - 2) * 0.7, {
            b: 0.3,
          });
        }
      });
    if (A) {
      hang.push(
        ['red', bw + 3, yD - 1.5, 0, Math.PI / 2, A3 ? 1.25 : 1],
        ['red', 0, yD - 1.5, bw + 3, 0, A3 ? 1.25 : 1],
      );
    }
    let h = y1 + 9.7,
      reach = 14;
    if (A && !A3)
      b.sides((s, i) => {
        if (i) return;
        s.beam([dw - 1, yD + 2, -7], [dw - 1, yD + 9.6, -7], 1, M.iron);
        s.turn(
          [
            [1.3, 0],
            [1.3, 5],
            [1.8, 5.4],
            [2, 10],
            [1.7, 10],
          ],
          12,
          M.gold,
          dw - 6,
          yD + 10.6,
          -7,
          { rz: -Math.PI / 2 + 0.12, smooth: true },
        );
        s.ball(1.6, M.lens, dw + 4, yD + 11.2, -7, { s: [0.4, 1, 1] });
      });
    if (A3) {
      // Deadeye: a golden arbalest wider than the tower
      h = y1 + 12;
      reach = 19;
      posts = [];
      t.turn(
        [
          [5.4, -12],
          [5.4, -10],
          [2.6, -7],
          [2.2, -2],
          [3.8, -1],
          [0, -1],
        ],
        12,
        M.iron,
        0,
        0,
        0,
        { smooth: true },
      );
      t.box(31, 3.2, 4.2, M.wood[2], 2, -1.6, 0, { b: 0.8 });
      t.box(28, 0.8, 1.6, M.dark, 3, 1.4, 0, { b: 0 });
      for (const x of [-9, -1, 8]) t.box(1.6, 3.8, 5, M.gold, x, -1.9, 0, { b: 0.4 });
      t.box(4.6, 5, 7, M.gold, 13, -2.4, 0, { b: 1 });
      t.spike([15, 0, 0], [21, 0, 0], 2.6, M.gold, 4);
      for (const e of [-1, 1]) {
        t.tube(
          [
            [13, 0.4, e * 2.5],
            [14.6, 1, e * 8],
            [11, 1.4, e * 14],
            [4.4, 1.2, e * 18.6],
          ],
          1.9,
          M.gold,
          16,
          8,
        );
        t.tube(
          [
            [11, 0.2, e * 2.5],
            [12, 0.8, e * 8],
            [8.6, 1.2, e * 13.4],
            [4.4, 1.2, e * 18],
          ],
          1.1,
          M.red[0],
          14,
          7,
        );
        t.ball(2.1, M.gold, 4.2, 1.2, e * 18.8);
        t.spike([4.2, 1.2, e * 19], [-1, 1.6, e * 23], 1.5, M.gold, 5);
        for (let j = 0; j < 3; j++)
          t.beam(
            [-9, 0.4 + j * 1.2, e * 2],
            [-15 - j * 1.6, 3 + j * 3, e * (5 + j * 1.8)],
            2 - j * 0.3,
            j % 2 ? M.red[2] : M.gold,
            0.7,
            0.2,
          );
        t.turn(
          [
            [0, 0],
            [2.4, 0],
            [2.4, 1],
            [0.8, 1.2],
            [0.8, 2.4],
            [0, 2.4],
          ],
          10,
          M.steel,
          -8,
          -0.4,
          e * 2.2,
          { rx: (e * Math.PI) / 2 },
        );
      }
      t.box(2, 4, 2, M.iron, -2, 1, 0);
      const o = { rz: -Math.PI / 2, smooth: true };
      t.turn(
        [
          [0, 0],
          [1.7, 0],
          [1.7, 7],
          [2.2, 7],
          [2.2, 8.4],
          [2.7, 15],
          [2.3, 15],
        ],
        14,
        M.gold,
        -9,
        6.8,
        0,
        o,
      );
      t.ball(2.2, M.lens, 5.8, 6.8, 0, { s: [0.35, 1, 1] });
    }
    return {
      body: b,
      gun: A3 ? t : null,
      snow: w,
      h,
      reach,
      posts,
      team: A ? 'red' : B ? 'teal' : Cc ? 'amber' : 'green',
      flags,
      hang,
      yD,
      rim: [dw + 1.4, yD + 2],
      src: [0, 0],
    };
  }

  // Cannons. A line: one gun that grows into a golden siege piece on a bastion. B line: mortar tubes, then a rocket battery.
  function cannon(has, L) {
    const b = kit(),
      t = kit(),
      g = kit(),
      w = kit(),
      A = has('A2'),
      B = has('B2'),
      A3 = has('A3'),
      B3 = has('B3'),
      R = has('R'),
      n = A3 || B3 ? 5 : R ? 4 : 3,
      h = 5.6,
      yT = 4.4 + n * h,
      hang = [],
      flags = [];
    const cap = A3 || B3 ? M.gold : A || B ? M.bronze : M.slab,
      rT = A3 ? 14.6 : 13.4;
    slab(b, 12, M.stone[1], M.slab, 17);
    b.turn(
      [
        [13.4, 4],
        [12.4, yT],
      ],
      12,
      M.mortar,
    );
    for (let i = 0; i < n; i++) b.ring(14.9 - ((i * 1.1) / n) * 1.4, 4.4 + i * h, h - 0.3, 11, 3.2, M.stone, i * 0.5);
    b.turn(
      [
        [12.6, 0],
        [15.4, 1.4],
        [15.8, 2],
        [15.8, 3.4],
        [15.2, 4],
        [0, 4],
      ],
      16,
      M.slab,
      0,
      yT - 0.6,
      0,
    );
    const low = B || !R ? 0.7 : 1;
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU,
        o = { ry: -a, b: 0.8 },
        x = Math.cos(a),
        z = Math.sin(a);
      b.box(4, 5.4 * low, 6.4, pick(M.stone, i, 7), x * rT, yT + 3, z * rT, o);
      if (R) b.box(5, 1.6, 7.4, cap, x * rT, yT + 2.6 + 5.4 * low, z * rT, o);
      drift(w, x * rT, yT + (R ? 4 : 3) + 5.4 * low, z * rT, 5, 7.4, 1.7, -a);
      if (i % 2)
        for (let j = 0; j < 3; j++)
          icicle(
            w,
            Math.cos(a + (j - 1) * 0.16) * 15.8,
            yT + 0.6,
            Math.sin(a + (j - 1) * 0.16) * 15.8,
            2 + 2.6 * W.hash2(i, j),
          );
    }
    b.sides((s, i) => {
      // gun ports: iron shutters with fire light behind them
      s.box(2, 6.4, 6, M.dark, 13.3, 8, 0, { b: 0.3 });
      s.box(1, 4.6, 4.2, M.window, 14.1, 8.6, 0, { b: 0 });
      s.box(2.4, 1.8, 8.4, M.beam, 14, 14, 0);
      for (const e of [-1, 1]) s.box(2.2, 6.6, 1.6, M.beam, 14, 7.6, e * 3.4);
      s.box(1.4, 5, 0.9, M.ironD, 14.5, 8.4, 0, { b: 0 });
      s.box(1.4, 0.9, 4.4, M.ironD, 14.5, 10.4, 0, { b: 0 });
      if (A) {
        // buttresses climb the corners of the bastion
        const q = 11.6;
        s.beam([q + 0.8, 0, q + 0.8], [q - 1.4, yT + 2, q - 1.4], 4.6, M.stone[i]);
        s.box(5.6, 2, 5.6, M.slab, q - 1.2, yT + 1, q - 1.2, { ry: Math.PI / 4 });
        if (A3) {
          s.turn(
            [
              [2.9, 0],
              [2.6, 7],
              [3.4, 7.8],
              [3.4, 9.4],
              [0, 9.4],
            ],
            8,
            M.stone[2],
            q - 0.6,
            yT + 2,
            q - 0.6,
          );
          s.turn(
            [
              [3.9, 0],
              [2.2, 3.4],
              [1, 7],
              [0, 10],
            ],
            8,
            pick(M.red, i, 1),
            q - 0.6,
            yT + 11.2,
            q - 0.6,
          );
          s.ball(1.1, M.gold, q - 0.6, yT + 21.4, q - 0.6);
          drift(
            w,
            ...[
              [1, 1],
              [-1, 1],
              [-1, -1],
              [1, -1],
            ][i].flatMap((v, k) => (k ? [yT + 13.6, v * (q - 0.6)] : [v * (q - 0.6)])),
            5.6,
            5.6,
            2.6,
          );
        }
      }
      if (B) {
        for (const e of [-1, 1]) {
          s.turn(
            [
              [1.9, 0],
              [1.9, 4.6],
              [1.3, 6.2],
              [0, 8],
            ],
            8,
            M.red[e > 0 ? 0 : 2],
            15.6,
            yT - 6,
            e * 5,
            { smooth: true },
          );
          s.turn(
            [
              [2.15, 0],
              [2.15, 1.3],
              [0, 1.3],
            ],
            8,
            M.gold,
            15.6,
            yT - 6.4,
            e * 5,
            { smooth: true },
          );
        }
        s.box(1.2, 1.5, 15, M.ironD, 15.8, yT - 3.6, 0, { b: 0.3 });
      }
    });
    if (R)
      for (const y of [4.4 + h * 0.98, 4.4 + h * (n - 1)]) {
        const r = 15.6 - ((y - 4) / (n * h)) * 1.5;
        b.turn(
          [
            [r - 1, 0],
            [r, 0.3],
            [r, 2],
            [r - 1, 2.3],
          ],
          18,
          M.iron,
          0,
          y - 1.2,
          0,
        );
        for (let i = 0; i < 12; i++) {
          const a = ((i + 0.5) / 12) * TAU;
          b.box(1, 1.3, 1.3, M.steel, Math.cos(a) * r, y - 0.7, Math.sin(a) * r, { ry: -a, b: 0.35 });
        }
      }
    if (!R) {
      ivy(b, 15.3, 0.72, 3, 15, 30, 5);
      ivy(b, 15.3, -0.35, 3, 9, 16, 9);
    }
    ivy(b, 15.3, 2, 3, 11, 20, 12);
    ivy(b, 15.4, -0.5, 3, 8, 12, 4);
    if (A3) hang.push(['red', 15.8, yT + 1.4, 0, Math.PI / 2, 0.95], ['red', 0, yT + 1.4, 15.8, 0, 0.95]);
    // Turntable and carriage.
    const S = has('A4') ? 1.72 : A3 ? 1.5 : A ? 1.22 : 1,
      yP = B ? 9 : 9.4 + (A ? 1.6 : 0) + (A3 ? 1 : 0),
      pitch = B3 ? 0.62 : B ? 0.72 : A3 ? 0.13 : 0.19,
      half = B3 ? 9 : B ? 7.6 : 6.2 * S,
      tubes = [];
    t.turn(
      [
        [11, -yP],
        [11, 1.6 - yP],
        [10.2, 2.2 - yP],
        [0, 2.2 - yP],
      ],
      18,
      M.wood[1],
    );
    t.torus(10.6, 0.7, M.iron, 0, 2.1 - yP, 0);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      t.box(1.2, 1.2, 1.8, B ? M.bronze : M.ironD, Math.cos(a) * 11.2, 0.2 - yP, Math.sin(a) * 11.2, {
        ry: -a,
        b: 0.2,
      });
    }
    for (const e of [-1, 1]) {
      if (B) {
        t.beam([-6, 2 - yP, e * half], [0, 1, e * half], 2.6, M.wood[0]);
        t.beam([6, 2 - yP, e * half], [0, 1, e * half], 2.6, M.wood[2]);
        t.box(15, 2.4, 2.8, M.beam, 0, 1.8 - yP, e * half);
        t.add(
          turned(
            [
              [0, 0],
              [4.4, 0],
              [4.4, 1.3],
              [0, 1.3],
            ],
            14,
            false,
          ),
          M.bronze,
          0,
          0,
          e * (half + 0.8),
          { rx: (e * Math.PI) / 2 },
        );
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          t.box(1.4, 1.4, 1.2, M.bronze, Math.cos(a) * 4.8, Math.sin(a) * 4.8 - 0.7, e * (half + 1.5), {
            rz: a,
            b: 0.2,
          });
        }
      } else {
        t.box(15 + S * 2, 5.6, 2.4, M.wood[0], -1, 2 - yP, e * half);
        t.box(8.4 * S, 4.6, 2.5, M.wood[2], 0.6, 6.6 - yP, e * half);
        t.box(9.4 * S, 1.2, 3, A ? M.gold : M.iron, 0.6, 10.6 - yP, e * half, { b: 0.35 });
        for (const x of [-6.4, 5.4])
          t.turn(
            [
              [0, 0],
              [3, 0],
              [3, 1.4],
              [1.2, 1.5],
              [1.2, 2.2],
              [0, 2.2],
            ],
            14,
            M.iron,
            x,
            4.4 - yP,
            e * (half + 1.2),
            { rx: (e * Math.PI) / 2 },
          );
      }
    }
    t.box(3, 3, half * 2, M.beam, -6.5, 3 - yP, 0);
    if (B) {
      // tubes in a cradle
      const cols = B3 ? 3 : 2,
        rows = B3 ? 3 : 2,
        r = B3 ? 2.9 : 3.4,
        q = r * 2.12;
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const y = (j - (rows - 1) / 2) * q,
            z = (i - (cols - 1) / 2) * q,
            o = { rz: -Math.PI / 2, smooth: true };
          g.turn(
            [
              [0, -9],
              [r * 0.9, -9],
              [r, -8],
              [r, 12.6],
              [r + 0.5, 13],
              [r + 0.5, 15],
              [r - 0.5, 15],
            ],
            18,
            B3 ? M.gold : M.bronze,
            0,
            y,
            z,
            o,
          );
          g.turn(
            [
              [r + 0.1, 0],
              [r + 0.9, 0.4],
              [r + 0.9, 1.8],
              [r - 0.4, 2.2],
            ],
            18,
            M.gold,
            13.6,
            y,
            z,
            o,
          );
          g.turn(
            [
              [r - 0.5, 15],
              [r - 0.7, 6],
              [0, 6],
            ],
            16,
            M.dark,
            0,
            y,
            z,
            o,
          );
          tubes.push([y, z]);
        }
      for (const x of [-6, 3, 10])
        g.box(1.8, rows * q + 1.6, cols * q + 1.6, x === 3 ? M.red[1] : M.ironD, x, -(rows * q + 1.6) / 2, 0, {
          b: 0.6,
        });
      if (B3)
        for (const e of [-1, 1]) {
          g.box(16, 1.2, 1.2, M.gold, 1, (rows * q) / 2 + 0.6, (e * cols * q) / 2, { b: 0.3 });
          g.spike([-9, 0, e * 8], [-16, 6, e * 13], 2.4, M.red[0], 4);
        }
    } else {
      const o = { rz: -Math.PI / 2, smooth: true, s: S },
        hoop = A ? M.gold : R ? M.steel : M.bronzeD;
      g.turn(
        [
          [0, -14.4],
          [1.4, -14],
          [1.9, -12.8],
          [1.2, -11.6],
          [1.4, -11],
          [4.6, -10],
          [5.9, -8],
          [6, -4],
          [5.4, 0],
          [4.7, 9],
          [4.5, 13],
          [5.4, 14.4],
          [6.3, 16],
          [6.3, 18.4],
          [5.6, 19.4],
          [4, 19.4],
        ],
        36,
        A3 ? M.ironD : M.bronze,
        0,
        0,
        0,
        o,
      );
      g.turn(
        [
          [4, 19.4],
          [3.6, 15],
          [0, 15],
        ],
        28,
        M.dark,
        0,
        0,
        0,
        o,
      );
      for (const [r, x, q] of [
        [6.5, -7.4, 1.8],
        [6.1, -0.6, 1.5],
        [5.4, 7.4, 1.3],
      ])
        g.turn(
          [
            [r - 0.8, 0],
            [r, 0.3],
            [r, q],
            [r - 0.8, q + 0.3],
          ],
          36,
          hoop,
          x * S,
          0,
          0,
          o,
        );
      if (A)
        g.turn(
          [
            [5.6, 0],
            [7.2, 1],
            [7.4, 2.8],
            [6.2, 4],
          ],
          28,
          M.gold,
          15.6 * S,
          0,
          0,
          o,
        );
      if (A3) {
        // Siege: the muzzle is a golden beast's jaw with ember eyes
        for (const e of [-1, 1]) {
          g.tube(
            [
              [9 * S, 6.4, e * 4.6],
              [5 * S, 9.4, e * 9],
              [-1 * S, 10.6, e * 12],
              [-5 * S, 14, e * 12.6],
            ],
            1.7,
            M.bone,
            16,
            8,
          );
          g.spike([-4.9 * S, 13.8, e * 12.6], [-4 * S, 20.6, e * 12], 1.75, M.bone, 8);
          g.torus(2, 0.6, M.gold, 5 * S, 9.4, e * 9, { rx: 0.3, ry: 1.1, seg: 6 });
          g.ball(1.5, M.lava, 14 * S, 7.4, e * 3.8);
          g.box(7, 2, 3.4, M.gold, 13 * S, 8, e * 4, { rz: -0.35, b: 0.6 });
        }
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU,
            r = 9;
          g.spike(
            [18.6 * S, Math.sin(a) * r, Math.cos(a) * r],
            [22.4 * S, Math.sin(a) * (r - 1.6), Math.cos(a) * (r - 1.6)],
            1.5,
            M.bone,
            5,
          );
        }
        for (let i = 0; i < 5; i++)
          g.spike([(4 - i * 3.6) * S, 7.6 + (i > 2 ? 0.6 : 0), 0], [(2 - i * 3.6) * S, 12.6, 0], 1.7, M.gold, 4);
      }
      g.box(1.6 * S, 1.8 * S, 1.6 * S, M.ironD, -6.2 * S, 5.6 * S, 0, { b: 0.3 });
    }
    g.turn(
      [
        [1.8, -half - 1.4],
        [1.8, half + 1.4],
      ],
      8,
      M.iron,
      0,
      0,
      0,
      { rx: Math.PI / 2, smooth: true },
    );
    const hG = yT + 3.4 + yP,
      len = B ? 15 : 20 * S;
    if (!B)
      for (let i = 0; i < 6; i++)
        t.ball(1.7, M.ironD, -8.6 + (i % 3) * 0.3, 3.8 - yP + (i > 4 ? 2.6 : i > 2 ? 1.4 : 0), ((i % 3) - 1) * 3.2);
    if (A) {
      const x = -11.4,
        z = -11.4;
      b.beam([x, yT, z], [x, yT + 34, z], 1.4, M.beam);
      b.ball(1.8, M.gold, x, yT + 34.6, z);
      flags.push([x, yT + 33.4, z, A3 ? 1.7 : 1.35, C.flagRed]);
    }
    if (B) {
      const x = -11.4,
        z = -11.4;
      b.beam([x, yT, z], [x, yT + 30, z], 1.3, M.beam);
      b.ball(1.6, M.gold, x, yT + 30.4, z);
      flags.push([x, yT + 29.4, z, B3 ? 1.7 : 1.35, C.flagGold]);
    }
    if (B3 && !has('B4'))
      for (const e of [-1, 1]) {
        // Carpet: two great rockets stand ready in their clamps, left and right on screen
        const x = 11 * e,
          z = -11 * e,
          y = yT + 3;
        b.box(7, 3, 7, M.ironD, x, y, z, { ry: Math.PI / 4, b: 0.8 });
        b.turn(
          [
            [1.8, 0],
            [2.6, 2.4],
            [2, 3.4],
            [3.3, 5],
            [3.5, 15],
            [3.3, 18],
          ],
          16,
          M.cream,
          x,
          y + 2.4,
          z,
          { smooth: true },
        );
        b.turn(
          [
            [3.3, 0],
            [3, 3],
            [1.8, 7],
            [0, 10.4],
          ],
          16,
          M.red[0],
          x,
          y + 20.2,
          z,
          { smooth: true },
        );
        for (const q of [6, 17])
          b.turn(
            [
              [3.6, 0],
              [3.8, 0.4],
              [3.8, 1.6],
              [3.6, 2],
            ],
            16,
            M.gold,
            x,
            y + 2.4 + q,
            z,
          );
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU;
          b.beam(
            [x + Math.cos(a) * 3.2, y + 11, z + Math.sin(a) * 3.2],
            [x + Math.cos(a) * 6, y + 2.6, z + Math.sin(a) * 6],
            1.2,
            M.red[1],
            2.4,
            0.3,
          );
        }
        b.beam([x * 0.8, y, z * 0.8], [x * 0.72, y + 17, z * 0.72], 1.6, M.iron);
        b.beam([x * 0.72, y + 14, z * 0.72], [x, y + 14, z], 1.4, M.iron);
        drift(w, x, y + 27, z, 4, 4, 3.6);
      }
    return {
      body: b,
      gun: t,
      load: g,
      snow: w,
      yT,
      h: hG + Math.sin(pitch) * len,
      hG,
      reach: Math.cos(pitch) * len,
      len,
      S,
      pitch,
      yP,
      tubes,
      tubeR: B3 ? 1 : 1.25,
      hang,
      flags,
      rim: [16, yT + 2],
      src: [0, 0],
      crew: A3 ? 2 : 1,
    };
  }

  // Frost. A line: one tall blade of ice that ends up broken into floating slabs. B line: a storm of blades, then a whole glacier.
  function frost(has, L) {
    const b = kit(),
      c = kit(),
      i0 = kit(),
      w = kit(),
      ring = kit(),
      A = has('A2'),
      B = has('B2'),
      A3 = has('A3'),
      B3 = has('B3'),
      R = has('R');
    const yS = A3 ? 21 : A ? 19 : B3 ? 15 : B ? 18 : R ? 17 : 12,
      trim = A || B ? M.gold : M.silver,
      size = has('A4') ? 36 : A3 ? 31 : A ? 27 : B3 ? 25 : B ? 18 : R ? 20 : 16;
    slab(b, 8, M.cool[1], M.cool[2]);
    b.turn(
      [
        [12.6, 0],
        [12.6, 2.4],
        [11.6, 3.4],
        [0, 3.4],
      ],
      8,
      M.cool[0],
      0,
      4.4,
      0,
    );
    b.ring(13.4, 4.4, 2.6, 16, 2.4, M.cool, 0.5, 0.9);
    for (let i = 0; i < 8; i++) {
      // buttresses with frosted caps, fluted stem, studs under the rim
      const a = (i / 8) * TAU,
        x = Math.cos(a),
        z = Math.sin(a),
        o = { ry: -a, b: 0.5 };
      b.beam([x * 12, 6, z * 12], [x * 6, yS * 0.72 + 1, z * 6], 2.2, pick(M.cool, i, 4), 2.2, 0.5);
      b.box(3.4, 1.6, 3, trim, x * 11.6, 6.6, z * 11.6, o);
      b.box(1.2, Math.max(2, yS - 11), 1.5, M.cool[2], x * 6.3, 9.6, z * 6.3, o);
      b.rock(0.8, trim, x * 11.6, yS + 4.4, z * 11.6);
      drift(w, x * 13.6, 6.8, z * 13.6, 5, 7, 1.4, -a);
    }
    b.turn(
      [
        [9.6, 7.6],
        [7.4, 9.6],
        [6, 11],
        [6, yS - 3],
        [7.2, yS - 1],
        [7.2, yS],
      ],
      8,
      M.cool[1],
    );
    b.turn(
      [
        [6.6, yS - 3.6],
        [7.6, yS - 3],
        [7.6, yS - 1.8],
        [6.6, yS - 1.2],
      ],
      8,
      trim,
    );
    b.turn(
      [
        [7, yS],
        [11, yS + 3.4],
        [13.4, yS + 7.6],
        [13.8, yS + 9],
        [12.6, yS + 9.6],
        [11.4, yS + 8.6],
        [8, yS + 5.6],
      ],
      8,
      M.cool[0],
    );
    b.turn(
      [
        [13.2, yS + 7.2],
        [14.4, yS + 7.8],
        [14.4, yS + 9.4],
        [13.2, yS + 10],
      ],
      8,
      trim,
    );
    i0.add(
      gem(
        [
          [11.8, yS + 7.3],
          [5, yS + 7.8],
          [0, yS + 7.9],
        ],
        8,
        Math.PI / 8,
      ),
      M.ice,
    );
    if (!B3)
      for (let i = 0; i < 8; i++) {
        // carved petals round the bowl, sharper and gilded on the marks of the A line
        const a = ((i + 0.5) / 8) * TAU,
          x = Math.cos(a),
          z = Math.sin(a),
          y1 = yS + (i % 2 ? 14 : 17) + (A ? (i % 2 ? 1 : 7) : 0);
        if (!R && i % 2) continue;
        b.spike([x * 11.8, yS + 6.4, z * 11.8], [x * 16, y1, z * 16], 3.2, pick(M.cool, i, 2), 4, 0.5);
        b.spike([x * 14.9, lerp(yS + 6.4, y1, 0.72), z * 14.9], [x * 16.4, y1 + 2, z * 16.4], 1.5, trim, 5);
        if (i % 2 === 0) drift(w, x * 15, y1 - 1.6, z * 15, 3, 3, 2);
      }
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU,
        x = Math.cos(a),
        z = Math.sin(a);
      if (i % 2 === 0) b.box(1, Math.min(5, yS - 9), 1.4, M.rune, x * 5.95, 10.4, z * 5.95, { ry: -a, b: 0 });
      b.box(1, 1.3, 4, M.rune, x * 11.9, 5.4, z * 11.9, { ry: -a, b: 0 });
      for (let j = 0; j < 2; j++)
        icicle(w, Math.cos(a + j * 0.3) * 14.2, yS + 7.6, Math.sin(a + j * 0.3) * 14.2, 2 + 3 * W.hash2(i, j));
    }
    const spike = (x, y, z, x1, y1, z1, r) => i0.spike([x, y, z], [x1, y1, z1], r, M.ice, 6);
    if (R)
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) / 4) * TAU,
          x = Math.cos(a),
          z = Math.sin(a),
          q = B3 ? 1.5 : 1;
        spike(x * 14, 2, z * 14, x * 16, 2 + 13 * q, z * 16, 2.6);
        spike(x * 13 - z * 3.4, 2, z * 13 + x * 3.4, x * 15 - z * 5.4, 2 + 8.5 * q, z * 15 + x * 5.4, 2);
        if (B3) spike(x * 13 + z * 4, 2, z * 13 - x * 4, x * 14.6 + z * 7, 2 + 11, z * 14.6 - x * 7, 2.2);
      }
    if (B3) {
      // Permafrost: the glacier has swallowed the bowl
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + 0.2,
          x = Math.cos(a),
          z = Math.sin(a),
          hi = i % 3 === 0 ? 34 : i % 3 === 1 ? 24 : 17;
        spike(
          x * 6.4,
          yS + 3,
          z * 6.4,
          x * (12 + (i % 3) * 3),
          yS + 6 + hi,
          z * (12 + (i % 3) * 3),
          i % 3 === 0 ? 4.6 : 3.6,
        );
      }
      for (let i = 0; i < 16; i++) {
        const a = ((i + 0.2) / 16) * TAU,
          x = Math.cos(a),
          z = Math.sin(a),
          l = 4 + 9 * W.hash2(i, 4);
        spike(x * 13.6, yS + 9, z * 13.6, x * 14, yS + 9 - l, z * 14, 1.8);
      }
    }
    const cr = (g, s) =>
      g.add(
        gem(
          [
            [0, -0.86],
            [0.3, -0.34],
            [0.44, 0.06],
            [0.36, 0.38],
            [0, 1],
          ],
          7,
          0,
          0.5,
        ),
        M.ice,
        0,
        0,
        0,
        { s },
      );
    if (A3)
      c.add(
        gem(
          [
            [0, -0.62],
            [0.2, -0.2],
            [0.24, 0.1],
            [0, 0.7],
          ],
          6,
          0,
          0.4,
        ),
        M.ice,
      ); // the bright heart; the slabs float round it (see POSE)
    else if (A)
      c.add(
        gem(
          [
            [0, -0.86],
            [0.24, -0.4],
            [0.35, -0.02],
            [0.3, 0.42],
            [0, 1],
          ],
          6,
          0,
          0.35,
        ),
        M.ice,
      );
    else cr(c, 1);
    if (B) {
      // Blizzard: a wheel of ice blades with a gilt hub ring
      const n = B3 ? 9 : 8;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU,
          x = Math.cos(a),
          z = Math.sin(a);
        ring.add(
          gem(
            [
              [0, -1],
              [0.42, -0.2],
              [0.3, 0.35],
              [0, 1.2],
            ],
            4,
          ),
          M.ice,
          x * 17,
          0,
          z * 17,
          { ry: -a + 0.5, rx: 1.15, s: B3 ? [2.8, 7.4, 1.9] : [4.6, 10.6, 2.9] },
        );
      }
      if (!B3) ring.torus(14.6, 0.55, M.ice, 0, 0, 0, { seg: 40 });
    }
    return {
      body: b,
      ice: c,
      extra: i0,
      blades: B ? ring : null,
      snow: w,
      h: yS + 8.6 + size * 0.86,
      size,
      yS,
      reach: 0,
      rim: [14, yS + 7],
      src: [yS + 10, 1],
    };
  }

  // Fire. A line: a furnace that grows horns and a face. B line: firepots on a turning wheel, then a caged sun.
  function fire(has, L) {
    const b = kit(),
      t = kit(),
      w = kit(),
      A = has('A2'),
      B = has('B2'),
      A3 = has('A3'),
      B3 = has('B3'),
      R = has('R');
    const yB = A3 ? 36 : A ? 33 : B3 ? 30 : B ? 29 : R ? 26 : 19,
      big = A3 ? 1.2 : A ? 1.14 : B ? 0.72 : R ? 1 : 0.92,
      iron = M.ironD,
      hang = [],
      flags = [];
    slab(b, 8, M.basalt[1], M.basalt[2]);
    if (!R) {
      // a brazier on three heavy legs over a ring of stones
      b.ring(10.6, 4.4, 4, 9, 4, M.basalt, 0.3, 0.86);
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4,
          r = 2 + (i % 4) * 1.7;
        b.rock(2.4, i % 3 ? M.basaltD : M.lava, Math.cos(a) * r, 5.4, Math.sin(a) * r, { ry: a });
      }
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) / 4) * TAU,
          x = Math.cos(a),
          z = Math.sin(a);
        b.tube(
          [
            [x * 14, 4, z * 14],
            [x * 10.4, 9, z * 10.4],
            [x * 8, yB - 5, z * 8],
            [x * 12.2, yB + 4, z * 12.2],
          ],
          1.6,
          iron,
          12,
          7,
        );
        b.ball(1.9, M.bronze, x * 14, 4.8, z * 14);
        b.torus(1.9, 0.5, M.bronze, x * 9, 12, z * 9, { seg: 4 });
      }
      b.torus(8.8, 0.8, iron, 0, 12.4, 0);
    } else {
      const top = B3 ? 8.6 : 9.4;
      b.turn(
        [
          [13, 4.4],
          [12.6, 6.4],
          [10.6, 8],
          [8, yB - 5],
          [8.6, yB - 2],
          [8.6, yB],
        ],
        8,
        M.basaltD,
      );
      for (let y = 5, i = 0; y < yB - 5; y += 5.4, i++)
        b.ring(lerp(13, top, clamp01((y - 5) / (yB - 9))), y, 5, 8, 3, M.basalt, i % 2 ? 0 : 0.5, 0.9);
      b.sides((s, i) => {
        // furnace mouth: a glowing arch with a copper frame; corner ribs climb to the bowl
        s.box(2.4, 8, 7, M.basaltD, 11.6, 4.8, 0, { b: 0.5 });
        s.box(1, 6, 4.6, M.lava, 12.7, 5.4, 0, { b: 0 });
        s.box(1, 2.2, 3, M.lava, 12.5, 11, 0, { b: 0 });
        for (const e of [-1, 1]) {
          s.box(2, 7.4, 1.6, M.bronze, 12.8, 4.6, e * 3.1);
          s.beam([12.8, 11.4, e * 3.2], [12.8, 14.6, 0], 1.8, M.bronze);
          s.box(1.2, 6, 0.8, iron, 13.2, 5, e * 0.9, { b: 0 });
        }
        if (!(A3 && i === 0)) s.beam([10.4, 3.4, 10.4], [6.2, yB - 1, 6.2], 2.6, M.basalt[2]);
        s.box(4.4, 3, 4.4, M.bronze, 10.4, 3.6, 10.4);
        if (!(A3 && i === 0)) s.box(3.4, 1.6, 3.4, M.bronze, 8.2, yB * 0.56, 8.2);
        drift(
          w,
          ...[
            [10.4, 10.4],
            [-10.4, 10.4],
            [-10.4, -10.4],
            [10.4, -10.4],
          ][i].flatMap((v, k) => (k ? [6.6, v] : [v])),
          6,
          6,
          1.4,
        );
        if (A && !(A3 && i === 0)) {
          for (let j = 0; j < 3; j++) {
            const u = j / 3,
              r = lerp(11, 9.7, u);
            s.box(1.2, 4.6, 1.5, M.lava, r + 0.3, 17 + j * 5.4, j % 2 ? -2.6 : 2.6, { b: 0.2 });
            s.box(1.2, 4.6, 1.5, M.lava, r + 0.3, 17 + j * 5.4, j % 2 ? 2.6 : -2.6, { b: 0.2 });
          }
          s.tube(
            [
              [13, 6, 8.4],
              [14.4, 14, 7.6],
              [12.4, yB - 8, 6.6],
              [10, yB - 3, 6],
            ],
            1.2,
            M.ironD,
            14,
            7,
          );
          for (const [px, py, pz] of [
            [14.2, 12, 7.8],
            [12.6, yB - 9, 6.7],
          ])
            s.torus(1.5, 0.5, M.bronze, px, py, pz, { seg: 4, ts: 2 });
        }
      });
    }
    const q = 12 * big,
      cm = A || B ? M.gold : M.bronze;
    if (!B3) {
      if (R)
        b.sides((s) => {
          s.tube(
            [
              [8, yB - 4, 0],
              [q + 1, yB, 0],
              [q + 3, yB + 5, 0],
              [q + 2, yB + 10, 0],
            ],
            1.4,
            cm,
            9,
            6,
          );
          s.spike([q + 2.1, yB + 9.4, 0], [q - 0.6, yB + 14, 0], 1.4, cm, 6);
        });
      b.turn(
        [
          [6, 0],
          [10.6, 2.6],
          [13, 6.4],
          [13.4, 8.4],
          [12.4, 9],
          [11.4, 8],
          [7, 6.4],
        ].map(([r, y]) => [r * big, y]),
        18,
        M.iron,
        0,
        yB - 1,
        0,
        { smooth: true },
      );
      b.turn(
        [
          [12.6, 6.6],
          [14.2, 7],
          [14.2, 8.8],
          [12.6, 9.2],
        ].map(([r, y]) => [r * big, y]),
        18,
        R ? cm : iron,
        0,
        yB - 1,
        0,
      );
      if (R && !B)
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2,
            e = a + Math.PI / 2,
            r = 13.6 * big;
          for (let j = 1; j < 9; j++) {
            const u = j / 9,
              x = lerp(Math.cos(a), Math.cos(e), u) * r,
              z = lerp(Math.sin(a), Math.sin(e), u) * r,
              v = 1 + 0.22 * Math.sin(u * Math.PI);
            b.torus(0.95, 0.3, M.iron, x * v, yB + 1.5 - Math.sin(u * Math.PI) * 4.6, z * v, {
              seg: 1,
              ts: 1,
              ry: -(a + e) / 2 + Math.PI / 2,
              rx: j % 2 ? 0 : Math.PI / 2,
            });
          }
        }
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4,
          r = Math.sqrt(i / 11) * 10 * big;
        b.rock(2.7, i % 3 ? M.lava : M.basaltD, Math.cos(a) * r, yB + 6, Math.sin(a) * r, { ry: a, rx: a * 2 });
      }
      if (R)
        for (let i = 0; i < 8; i++) {
          const a = ((i + 0.5) / 8) * TAU,
            r = 14.2 * big;
          b.box(1.6, 2, 2, M.gold, Math.cos(a) * r, yB + 6, Math.sin(a) * r, { ry: -a, b: 0.6 });
        }
    }
    if (A)
      for (const e of [-1, 1]) {
        // horns, left and right on screen: stubs on Inferno, a great pair on Hellfire
        const k = A3 ? 1 : 0.55,
          at = (o, y, f = 0) => [o * e * D + f * D, yB + y, -o * e * D + f * D];
        b.tube(
          [at(12, 5), at(12 + 7 * k, 5), at(12 + 12.4 * k, 9 * k + 4), at(12 + 13 * k, 18 * k + 4)],
          3 * k + 0.4,
          M.bone,
          14,
          9,
        );
        b.spike(at(12 + 13 * k, 17.6 * k + 4), at(12 + 8.6 * k, 29 * k + 4), 3 * k + 0.4, M.bone, 9);
        for (const u of [4, 7.6])
          b.add(
            turned(
              [
                [3, 0],
                [3.9, 0.4],
                [3.9, 1.8],
                [3, 2.2],
              ].map(([r, y]) => [r * (k * 0.8 + 0.2), y]),
              12,
              true,
            ),
            M.gold,
            ...at(12 + u * k, 5),
            { ry: e > 0 ? Math.PI / 4 : -Math.PI * 0.75, rz: -Math.PI / 2 },
          );
      }
    if (A3) {
      // the furnace has a face, turned to the viewer
      const f = kit(),
        y = yB - 21;
      f.box(5, 16, 18, M.basalt[1], 9.4, y, 0, { b: 2.4 });
      f.box(3, 3.4, 5, M.basalt[2], 12, y + 7.4, 0, { b: 1 });
      f.box(1.2, 5, 11.6, M.lava, 11.7, y + 1.6, 0, { b: 0.4 });
      for (const e of [-1, 1]) {
        f.beam([13, y + 12.4, e * 1.2], [11.6, y + 16.6, e * 8.6], 3, M.basalt[2]);
        f.ball(2.7, M.lava, 11.4, y + 10.6, e * 4.6, { s: [0.6, 0.72, 1.15] });
        f.beam([12.4, y + 7, e * 7], [12.2, y - 0.6, e * 7.4], 2.4, M.basalt[0]);
        f.torus(1.5, 0.45, M.gold, 12.2, y + 3.4, e * 8.6, { rx: 0, ry: Math.PI / 2, seg: 6 });
      }
      for (let i = 0; i < 5; i++)
        f.spike([12.4, y + 7, (i - 2) * 2.4], [12.9, y + (i % 4 ? 3.8 : 1.8), (i - 2) * 2.4], 1.25, M.bone, 5);
      for (let i = 0; i < 4; i++)
        f.spike([12.4, y + 1.2, (i - 1.5) * 2.6], [12.9, y + (i % 3 ? 3.6 : 5), (i - 1.5) * 2.6], 1.1, M.bone, 5);
      f.box(3.4, 2.2, 14, M.basalt[2], 11, y - 0.6, 0, { b: 0.8 });
      f.g.rotation.y = -Math.PI / 4;
      b.g.add(f.g);
    }
    if (B && !B3) {
      // Ember: a wheel of three firepots turns round the shaft
      t.torus(11, 1, M.gold, 0, 0, 0, { seg: 30 });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU,
          x = Math.cos(a),
          z = Math.sin(a);
        t.beam([x * 7, 0, z * 7], [x * 17, 1.6, z * 17], 1.7, iron);
        t.beam([x * 17, 1.8, z * 17], [x * 17, -3.4, z * 17], 0.7, M.gold, 0.7, 0);
        t.turn(
          [
            [1.4, 0],
            [4, 2.6],
            [4.4, 4.6],
            [3.4, 4.6],
            [2, 3.4],
          ],
          12,
          M.bronze,
          x * 17,
          -8,
          z * 17,
          { smooth: true },
        );
        t.turn(
          [
            [3.9, 4],
            [4.7, 4.3],
            [4.7, 5.2],
            [3.9, 5.4],
          ],
          12,
          M.gold,
          x * 17,
          -8,
          z * 17,
        );
        t.rock(2.8, M.lava, x * 17, -4, z * 17);
      }
    }
    if (B3) {
      // Brand: a sun in golden rings over four burning rune stones
      b.turn(
        [
          [8.6, yB - 2],
          [11, yB],
          [11.4, yB + 1.6],
          [10, yB + 2.4],
          [5, yB + 2.4],
          [3.4, yB + 5],
          [0, yB + 5],
        ],
        16,
        M.gold,
        0,
        0,
        0,
        { smooth: true },
      );
      for (let i = 0; i < 3; i++) {
        const a = ((i + 0.125) / 3) * TAU,
          x = Math.cos(a),
          z = Math.sin(a);
        b.tube(
          [
            [x * 8, yB + 1, z * 8],
            [x * 14.4, yB + 7, z * 14.4],
            [x * 14.4, yB + 16, z * 14.4],
            [x * 12, yB + 21, z * 12],
          ],
          1.2,
          M.gold,
          12,
          7,
        );
      }
      b.sides((s) => {
        s.turn(
          [
            [3.6, 0],
            [2.8, 23],
            [0, 28],
          ],
          4,
          M.basalt[0],
          13,
          3,
          13,
        );
        s.turn(
          [
            [3.8, 0],
            [3.8, 1.6],
            [3, 2.4],
          ],
          4,
          M.gold,
          13,
          22,
          13,
        );
        for (let j = 0; j < 3; j++) {
          const x = 15.3 - j * 0.22;
          s.box(0.8, 3.4, 1, M.lava, x, 7 + j * 5, 13, { b: 0 });
          s.box(1, 3.4, 0.8, M.lava, 13, 7 + j * 5, x, { b: 0 });
          s.box(0.8, 0.9, 2.6, M.lava, x, 8.2 + j * 5, 13, { b: 0 });
          s.box(2.6, 0.9, 0.8, M.lava, 13, 8.2 + j * 5, x, { b: 0 });
        }
      });
      t.torus(1, 0.062, M.gold, 0, 0, 0, { rx: 0, seg: 34 });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        t.box(0.12, 0.2, 0.2, i % 3 ? M.gold : M.lava, Math.cos(a), Math.sin(a) - 0.1, 0, { rz: a, b: 0.03 });
      }
    }
    const h = B3 ? yB + 19 : yB + 13;
    return {
      body: b,
      wheel: B && !B3 ? t : null,
      hoop: B3 ? t : null,
      snow: w,
      h,
      yB,
      big,
      hang,
      flags,
      reach: 0,
      rim: [B3 ? 15 : 14.4 * big, yB + 4],
      src: [h, 2],
    };
  }

  // A lump of cloud: a sphere swollen by noise, with smooth normals.
  function billow(r) {
    const g = new T.SphereGeometry(1, 36, 24),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        n =
          Math.abs(W.noise(x * 2.6 + z * 1.9 + r, y * 2.6 - z * 1.3 + 7) - 0.5) +
          0.5 * Math.abs(W.noise(x * 5.5 - z * 4 + r, y * 5.5 + z * 3) - 0.5),
        k = r * (1.12 - 0.62 * n) * (Math.abs(y) > 0.999 ? 0.96 : 1);
      p.setXYZ(i, x * k, y * k, z * k);
    }
    g.computeVertexNormals();
    return g;
  }
  // Lightning. A line: tall rods under a thundercloud. B line: a silver ring, then a golden bolt in turning hoops.
  function lightning(has, L) {
    const b = kit(),
      ring = kit(),
      sig = kit(),
      cloud = kit(),
      w = kit(),
      A = has('A2'),
      B = has('B2'),
      A3 = has('A3'),
      B3 = has('B3'),
      R = has('R');
    const yT = A3 ? 49 : A ? 47 : B3 ? 42 : B ? 45 : R ? 41 : 33,
      brass = A || B ? M.gold : M.bronze;
    slab(b, 8, M.violet[1], M.violet[2]);
    b.turn(
      [
        [13, 0],
        [13, 3],
        [12, 4],
        [0, 4],
      ],
      8,
      M.violet[0],
      0,
      4.4,
      0,
    );
    b.turn(
      [
        [12.4, 7],
        [13.6, 7.4],
        [13.6, 8.8],
        [12.4, 9.2],
      ],
      8,
      brass,
    );
    b.turn(
      [
        [10, 8],
        [9, 10.4],
        [6.6, 13],
        [3, yT - 2],
        [5, yT],
      ],
      12,
      B3 ? M.violet[2] : M.violetD,
      0,
      0,
      0,
      { smooth: true },
    );
    const n = R ? 6 : 4; // copper coils between cream insulators
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1),
        y = lerp(14, yT - 5, u),
        r = lerp(8.6, 4.4, u) + (R ? 0.7 : 0);
      b.torus(r, R ? 1.5 : 1.35, i % 2 && (A || B) ? M.gold : M.copper, 0, y, 0, { ts: 8 });
      if (R && i < n - 1) b.torus(r - 1.1, 0.75, M.arcane, 0, y + 2.4, 0, { ts: 5 });
      if (i < n - 1) {
        const ym = y + ((yT - 19) / (n - 1)) * 0.62;
        b.turn(
          [
            [r - 2.8, -0.9],
            [r - 1, -0.3],
            [r - 1, 0.4],
            [r - 2.8, 1],
          ],
          14,
          R ? M.violetD : M.cream,
          0,
          ym,
          0,
          { smooth: true },
        );
      }
    }
    b.turn(
      [
        [3, 0],
        [7, 1.6],
        [7.4, 2.6],
        [6, 3.4],
        [2.4, 3.4],
        [2, 6],
        [0, 6],
      ],
      14,
      brass,
      0,
      yT - 1,
      0,
      { smooth: true },
    );
    if (!B3)
      for (let i = 0; i < 3; i++) {
        const a = ((i + 0.875) / 3) * TAU,
          x = Math.cos(a),
          z = Math.sin(a);
        b.tube(
          [
            [x * 5.6, yT + 1.4, z * 5.6],
            [x * 8.8, yT + 6, z * 8.8],
            [x * 8.2, yT + 12, z * 8.2],
            [x * 6.4, yT + 15, z * 6.4],
          ],
          0.95,
          brass,
          8,
          5,
        );
      }
    const tips = []; // [x, y, z, tall] of everything the orb can strike
    for (let i = 0; i < 4; i++) {
      const a = ((i + 0.5) / 4) * TAU,
        x = Math.cos(a) * 14.6,
        z = Math.sin(a) * 14.6,
        tall = A && (A3 || i % 2 === 1),
        h = tall ? (A3 ? yT - 6 : yT - 14) : B3 ? 20 : 11;
      b.turn(
        [
          [2.6, 0],
          [2.6, 1.6],
          [1.5, 2.4],
          [1.1, h],
          [0, h],
        ],
        8,
        brass,
        x,
        3.6,
        z,
        { smooth: true },
      );
      b.turn(
        [
          [2.3, 0],
          [2.3, 1.4],
          [0, 1.4],
        ],
        8,
        M.cream,
        x,
        8,
        z,
        { smooth: true },
      );
      drift(w, x, 4.6, z, 7, 7, 1.5);
      if (tall) {
        for (let j = 0; j < (A3 ? 7 : 4); j++) b.torus(2.5, 0.8, M.copper, x, 12 + j * 3.4, z, { seg: 12, ts: 6 });
        for (const e of [0, 1, 2])
          b.turn(
            [
              [1.4, 0],
              [3, 0.6],
              [1.4, 1.2],
            ],
            10,
            M.cream,
            x,
            h - 6 + e * 2,
            z,
            { smooth: true },
          );
        b.beam([x * 0.94, h - 3, z * 0.94], [x * 0.32, yT - 7, z * 0.32], 1.1, brass);
      }
      if (B3) {
        b.turn(
          [
            [3.4, 0],
            [2.7, 16],
            [3.4, 17.4],
            [0, 21],
          ],
          6,
          M.violet[i % 3],
          x,
          4,
          z,
        );
        b.box(1.2, 7, 1.2, M.arcane, x * 1.17, 9, z * 1.17, { ry: -a, b: 0.2 });
      }
      b.ball(tall ? 3 : 2.1, tall || B3 ? M.volt : brass, x, h + 5, z);
      tips.push([x, h + 5, z, tall ? 1 : 0]);
    }
    b.sides((s, i) => {
      s.box(1, 3, 4.4, M.arcane, 11.9, 4.9, 0, { b: 0 });
      if (R) {
        s.box(1.2, 4, 1, brass, 12.2, 4.4, 0, { b: 0 });
        s.box(3, 8, 3, M.violetD, 9.4, 8.6, 0);
        s.box(1, 5, 1.2, M.arcane, 10.8, 10, 0, { b: 0 });
      }
      drift(
        w,
        ...[
          [11.6, 0],
          [0, 11.6],
          [-11.6, 0],
          [0, -11.6],
        ][i].flatMap((v, k) => (k ? [8.6, v] : [v])),
        5,
        5,
        1.3,
      );
    });
    for (let i = 0; i < 24; i++) {
      const a = ((i + 0.5) / 24) * TAU;
      b.rock(0.55, M.gold, Math.cos(a) * 13.4, 12.5, Math.sin(a) * 13.4);
    }
    if (R && !A && !B && !has('C2')) {
      // the first upgrade closes the coil: a copper crown with four horns that throw sparks
      b.torus(10.6, 1.2, M.copper, 0, yT - 5, 0, { seg: 32, ts: 8 });
      b.torus(10.6, 0.7, M.gold, 0, yT - 3.6, 0, { seg: 32, ts: 6 });
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) / 4) * TAU,
          x = Math.cos(a),
          z = Math.sin(a);
        b.beam([x * 4, yT - 9, z * 4], [x * 10.4, yT - 5, z * 10.4], 1.2, brass);
        b.spike([x * 10.8, yT - 4.6, z * 10.8], [x * 13.4, yT + 4.4, z * 13.4], 1.5, brass, 6);
        b.ball(1.5, M.volt, x * 13.5, yT + 5, z * 13.5);
        tips.push([x * 13.5, yT + 5, z * 13.5, 1]);
      }
    }
    if (A3) {
      // Tempest: a thundercloud, darker below, that the tower feeds
      const lump = [
        [0, 0, 0, 9],
        [9, -1, -8, 7.4],
        [-9, -0.6, 8, 7.8],
        [15, -2.4, -14.4, 4.6],
        [-14.6, -2.2, 14.8, 5],
        [5, 1.4, 6, 6.6],
        [-6, 2, -5, 7],
        [4, 5, -4, 6.4],
        [-4.6, 4.4, 4, 6],
      ];
      for (const [x, y, z, r] of lump) cloud.add(billow(r), M.cloud, x * 0.86, y, z * 0.86, { s: [1, 0.74, 1], ry: x });
    }
    if (B && !B3) {
      ring.torus(13, 2.3, M.silver, 0, 0, 0, { seg: 40, ts: 10 });
      ring.torus(13, 2.55, M.copper, 0, 0, 0, { seg: 3, ts: 8, s: [1, 1, 0.12] });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        ring.torus(2.6, 0.55, i % 3 ? M.copper : M.gold, Math.cos(a) * 13, 0, Math.sin(a) * 13, {
          rx: 0,
          ry: -a,
          seg: 6,
        });
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU;
        ring.ball(2, M.volt, Math.cos(a) * 16.4, 0, Math.sin(a) * 16.4);
      }
    }
    if (B3) {
      // Thunderlord: the bolt itself, cast in gold
      const Z = [
          [3, 15],
          [-6.4, 1.6],
          [-1, 1.6],
          [-4.6, -13],
          [6.8, 3.8],
          [1.2, 3.8],
          [8, 15],
        ],
        pos = [],
        face = T.ShapeUtils.triangulateShape(
          Z.map(([x, y]) => new T.Vector2(x, y)),
          [],
        );
      const pt = (i, z, s = 1) => [Z[i][0] * s, Z[i][1] * s, z];
      for (const [i, j, k] of face) {
        pos.push(
          ...pt(i, 1.7, 0.9),
          ...pt(j, 1.7, 0.9),
          ...pt(k, 1.7, 0.9),
          ...pt(i, -1.7, 0.9),
          ...pt(k, -1.7, 0.9),
          ...pt(j, -1.7, 0.9),
        );
      }
      sig.add(geoFrom(pos), M.volt);
      const rimP = [];
      for (let i = 0; i < Z.length; i++) {
        const j = (i + 1) % Z.length;
        for (const [z0, s0, z1, s1] of [
          [1.7, 0.9, 0, 1.12],
          [0, 1.12, -1.7, 0.9],
        ])
          rimP.push(
            ...pt(i, z0, s0),
            ...pt(i, z1, s1),
            ...pt(j, z1, s1),
            ...pt(i, z0, s0),
            ...pt(j, z1, s1),
            ...pt(j, z0, s0),
          );
      }
      const g = geoFrom(rimP);
      sig.add(g, M.gold);
      ring.torus(1, 0.062, M.gold, 0, 0, 0, { rx: 0, seg: 40 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        ring.spike(
          [Math.cos(a) * 1, Math.sin(a) * 1, 0],
          [Math.cos(a) * (i % 2 ? 1.16 : 1.3), Math.sin(a) * (i % 2 ? 1.16 : 1.3), 0],
          0.1,
          M.gold,
          4,
        );
      }
    }
    return {
      body: b,
      disc: B && !B3 ? ring : null,
      hoop: B3 ? ring : null,
      sigil: B3 ? sig : null,
      cloud: A3 ? cloud : null,
      snow: w,
      h: B3 ? yT + 20 : yT + 11,
      tips,
      yT,
      reach: 0,
      rim: [14.4, 14],
      src: [yT + 9, 3],
    };
  }

  // Fusion: what the second element builds onto a tower. rim = [radius, height] of the tower's upper edge.
  function fusion(m, el) {
    const k = kit(),
      ice = kit(),
      [r, y] = m.rim,
      at = [];
    for (let i = 0; i < 4; i++) {
      const a = ((i + 0.5) / 4) * TAU,
        x = Math.cos(a),
        z = Math.sin(a),
        q = m.type === 'archer' ? r * 1.3 : r + 1;
      if (el === 'frost') {
        for (const [o, h, w] of [
          [0, 17, 3],
          [0.24, 10, 2.2],
          [-0.26, 12, 2.4],
        ])
          ice.spike(
            [Math.cos(a + o) * 15, 1, Math.sin(a + o) * 15],
            [Math.cos(a + o * 1.3) * 18, h, Math.sin(a + o * 1.3) * 18],
            w,
            M.ice,
            6,
          );
        for (let j = 0; j < 4; j++) {
          const b = a + (j - 1.5) * 0.3,
            q2 = q - Math.abs(j - 1.5) * (m.type === 'archer' ? 2.2 : 0);
          ice.spike(
            [Math.cos(b) * q2, y, Math.sin(b) * q2],
            [Math.cos(b) * (q2 + 2.6), y + (j % 2 ? 6 : 10), Math.sin(b) * (q2 + 2.6)],
            1.9,
            M.ice,
            5,
          );
          ice.spike(
            [Math.cos(b) * q2, y, Math.sin(b) * q2],
            [Math.cos(b) * q2, y - (j % 2 ? 7 : 4), Math.sin(b) * q2],
            1.4,
            M.ice,
            5,
          );
        }
      } else if (el === 'fire') {
        k.beam([x * (q - 5), y - 7, z * (q - 5)], [x * (q + 1.6), y - 2, z * (q + 1.6)], 1.7, M.ironD);
        k.turn(
          [
            [1.4, 0],
            [3.6, 2.4],
            [4, 4.2],
            [3, 4.2],
            [1.8, 3],
          ],
          12,
          M.bronze,
          x * (q + 1.6),
          y - 2.4,
          z * (q + 1.6),
          { smooth: true },
        );
        k.rock(2.3, M.lava, x * (q + 1.6), y + 1.2, z * (q + 1.6));
        at.push([x * (q + 1.6), y + 1, z * (q + 1.6)]);
        for (const o of [-0.3, 0.3])
          k.rock(2.4, W.hash2(i, o) > 0.5 ? M.lava : M.basaltD, Math.cos(a + o) * 16, 2.2, Math.sin(a + o) * 16, {
            ry: i,
          });
      } else if (el === 'lightning') {
        const h = Math.max(20, y + 6),
          R0 = Math.max(15, q);
        k.turn(
          [
            [2.4, 0],
            [2.4, 2],
            [1.2, 3],
            [0.9, h],
            [0, h],
          ],
          8,
          M.gold,
          x * R0,
          1,
          z * R0,
          { smooth: true },
        );
        for (let j = 0; j < h / 4 - 2; j++)
          k.torus(2, 0.7, j % 3 ? M.copper : M.arcane, x * R0, 6 + j * 3.6, z * R0, { seg: 8, ts: 4 });
        k.ball(2.5, M.volt, x * R0, h + 2.6, z * R0);
        at.push([x * R0, h + 2.6, z * R0]);
      } else if (el === 'cannon') {
        const o = { ry: -a, rz: -Math.PI / 2 + 0.14, smooth: true };
        k.box(6, 3, 4.4, M.ironD, x * (q - 1), y - 5.6, z * (q - 1), { ry: -a });
        k.turn(
          [
            [0, -5],
            [2.2, -4],
            [2.6, -1],
            [2, 4],
            [2.8, 5],
            [2.8, 6.4],
            [1.6, 6.4],
          ],
          18,
          M.bronze,
          x * q,
          y - 1.4,
          z * q,
          o,
        );
        k.turn(
          [
            [1.6, 6.4],
            [1.4, 4],
            [0, 4],
          ],
          12,
          M.dark,
          x * q,
          y - 1.4,
          z * q,
          o,
        );
        for (let j = 0; j < 4; j++)
          k.ball(
            1.6,
            M.ironD,
            Math.cos(a) * 16.6 + ((j % 3) - 1) * 2.4 * -z,
            2.2 + (j === 3 ? 2.2 : 0),
            Math.sin(a) * 16.6 + ((j % 3) - 1) * 2.4 * x,
          );
        at.push([x * (q + 6), y - 0.6, z * (q + 6)]);
      } else if (el === 'thorn') {
        // a briar climbs every corner and opens a flower at the rim
        const R0 = Math.max(15.5, q),
          top = Math.max(16, y + 3);
        for (const e of [-1, 1]) {
          const f = (r, h, o) => [Math.cos(a + o * e) * r, h, Math.sin(a + o * e) * r];
          MORE.briar(
            k,
            [
              f(19, 0, 0.5),
              f(R0 + 1.4, top * 0.25, 0.2),
              f(R0 + 1.6, top * 0.5, -0.22),
              f(R0 + 1, top * 0.78, 0.16),
              f(q + 1, top, 0),
            ],
            1.8,
            0.8,
            M.briar[i % 3],
            { thorns: 8, leaves: 7, id: i * 2 + e },
          );
        }
        at.push([x * (q + 2), top + 1, z * (q + 2), a]);
      } else {
        k.box(3, 5, 3, M.beam, x * q, y - 4, z * q, { ry: -a });
        k.beam([x * (q - 4), y + 2, z * (q - 4)], [x * (q + 6), y + 2.6, z * (q + 6)], 1.7, M.wood[2]);
        k.tube(
          [
            [x * (q + 1) - z * 6.4, y + 2.4, z * (q + 1) + x * 6.4],
            [x * (q + 4.6) - z * 3.4, y + 2.6, z * (q + 4.6) + x * 3.4],
            [x * (q + 5), y + 2.6, z * (q + 5)],
            [x * (q + 4.6) + z * 3.4, y + 2.6, z * (q + 4.6) - x * 3.4],
            [x * (q + 1) + z * 6.4, y + 2.4, z * (q + 1) - x * 6.4],
          ],
          0.8,
          M.pale,
          18,
          6,
        );
        for (let j = 0; j < 5; j++) {
          const b = a + (j - 2) * 0.16;
          k.spike(
            [Math.cos(b) * 16, 1, Math.sin(b) * 16],
            [Math.cos(b) * 19, 9 + (j % 2) * 3, Math.sin(b) * 19],
            1.3,
            M.wood[j % 4],
            5,
          );
        }
        at.push([x * (q + 7), y + 2.6, z * (q + 7)]);
      }
    }
    if (el === 'cannon')
      k.turn(
        [
          [r - 1, 0],
          [r + 0.8, 0.4],
          [r + 0.8, 3],
          [r - 1, 3.4],
        ],
        24,
        M.iron,
        0,
        y - 9,
        0,
      );
    const out = { solid: k, ice, at },
      sp = specialOf(m.type, el);
    if (sp && CREST.build[sp]) {
      out.special = sp;
      out.size = crestSize(m);
      CREST.build[sp]({ a: (out.a = kit()), b: (out.b = kit()), ice: (out.c = kit()), ...out.size });
    }
    return out;
  }

  // The free height over a tower: above its head, and above its crest when it is fused with el.
  const crownY = (m, el) => {
    const f = el && CREST.peak[specialOf(m.type, el)];
    return Math.max(headTop(m), f ? f(crestSize(m)) : 0);
  };
  const specialOf = (a, b) => {
    const d = mergeDef(a, b);
    return d && d.special;
  };
  // What a crest has to go round: see towers_fused.js.
  const crestSize = (m) => ({
    r: Math.max(13, Math.min(19, m.rim[0])),
    y: m.rim[1],
    h: m.h,
    top: Math.min(96, headTop(m)),
    cloud: m.type === 'lightning' && (m.cloud || m.has('A4')) ? m.yT + 22 : 0, // where a thundercloud over the tower begins
    nest: (m.type === 'archer' && m.nest) || 0, // the height of the hawk's perch
  });
  const MODEL = { archer, cannon, frost, fire, lightning },
    cache = new Map(),
    fused = new Map();
  // The model to show for a tower key: its own, or the nearest one for a key this file does not know.
  const typeOf = (key) =>
    Object.hasOwn(MODEL, key)
      ? key
      : { ice: 'frost', fire: 'fire', lightning: 'lightning', nature: 'thorn', light: 'beacon' }[
          TOWERS[key] && TOWERS[key].type
        ] || 'archer';
  const keyOf = (key, nodes) => typeOf(key) + '|' + NODES.filter((id) => nodes.includes(id)).join('+');
  const ICE = ['ice', 'extra', 'blades', 'xi'],
    SOLID = ['body', 'gun', 'load', 'wheel', 'hoop', 'sigil', 'disc', 'cloud', 'snow', 'xa', 'xb', 'xc'];
  // The parts of a tower type with a set of upgrades, built on first use.
  function modelOf(type, nodes) {
    type = typeOf(type);
    const ids = NODES.filter((id) => nodes.includes(id)),
      key = type + '|' + ids.join('+');
    if (cache.has(key)) {
      const m = cache.get(key);
      m.seen = clock;
      return m;
    }
    return W.drain(ahead && ahead.key === key ? ahead.work : modelWork(key, type, ids));
  }
  let ahead = null; // { key, work }: the model that is being made ahead of time, see warm
  function* modelWork(key, type, ids) {
    const has = (id) => ids.includes(id),
      raw = MODEL[type](has, ids.length);
    yield;
    const d = MORE.grow(type, raw, has),
      out = { ...d, type, has, L: ids.length },
      geo = {};
    yield;
    for (const n of [...SOLID, ...ICE]) {
      out[n] = null;
      if (d[n] && d[n].g.children.length) geo[n] = yield* bakeWork(d[n].g, n === 'body' ? d.src : undefined);
    }
    boxes.clear();
    // The parts join the ones that are drawn all together, when nothing can go wrong any more.
    for (const n in geo) out[n] = makePart(geo[n], ICE.includes(n) ? MATS.ice : MATS.solid);
    if (out.body) out.body.still = true; // it never turns or moves, see trim.js
    out.seen = clock;
    out.own = [...SOLID, ...ICE].map((n) => out[n]).filter(Boolean);
    if (W.packSoon) for (const p of out.own) W.packSoon(p.geo);
    cache.set(key, out);
    return out;
  }
  const fuseKey = (m, el) => keyOf(m.type, NODES.filter(m.has)) + '|' + el;
  function* fusionWork(key, m, el) {
    const d = fusion(m, el),
      geo = {};
    yield;
    for (const n of ['solid', 'ice', 'a', 'b', 'c'])
      geo[n] = d[n] && d[n].g.children.length ? yield* bakeWork(d[n].g) : null;
    if (W.packSoon) for (const n in geo) if (geo[n]) W.packSoon(geo[n]);
    fused.set(key, {
      solid: geo.solid && makePart(geo.solid, MATS.solid),
      ice: geo.ice && makePart(geo.ice, MATS.ice),
      crest: d.special && {
        special: d.special,
        size: d.size,
        a: geo.a && makePart(geo.a, MATS.solid),
        b: geo.b && makePart(geo.b, MATS.solid),
        ice: geo.c && makePart(geo.c, MATS.ice),
      },
      at: d.at,
      seen: clock,
    });
  }
  function fusionOf(m, el) {
    const key = fuseKey(m, el);
    if (!fused.has(key)) W.drain(ahead && ahead.key === key ? ahead.work : fusionWork(key, m, el));
    const f = fused.get(key);
    f.seen = clock || 1e-6;
    return f;
  }
  // A long run tries many upgrade sets, and each model weighs up to some megabytes here and on the graphics card. What no
  // tower has shown and nobody has asked for in KEEP seconds of play goes, one model at a time; it is built again when it is needed.
  // Kept: what stands, what it may become next, and the plain towers. Materials are shared and stay. Disposing of a geometry
  // is safe even if a preview still shows it: three.js then loads it again.
  const KEEP = 60;
  let clock = 0,
    clockAt = 0;
  function release(parts) {
    for (const p of parts) {
      if (!p) continue;
      const i = LIVE.indexOf(p);
      if (i >= 0) LIVE.splice(i, 1);
      if (p.mesh) {
        root.remove(p.mesh);
        p.mesh.dispose();
        p.mesh = null;
        p.cap = 0;
      }
      p.geo.dispose();
    }
  }
  function sweep(game) {
    for (const t of game.towers) {
      const now = cache.get(keyOf(t.key, t.nodes));
      if (now) now.seen = clock;
      for (const id of availableNodes(t)) {
        const m = cache.get(keyOf(t.key, t.nodes.concat([id])));
        if (m) m.seen = clock;
      }
    }
    for (const [k, f] of fused)
      if (clock - f.seen > KEEP) {
        fused.delete(k);
        release([f.solid, f.ice, ...(f.crest ? [f.crest.a, f.crest.b, f.crest.ice] : [])]);
        return;
      }
    for (const [k, m] of cache)
      if (m.L && clock - m.seen > KEEP) {
        cache.delete(k);
        m.gone = true;
        release(m.own);
        return;
      }
  }
  W.towerCache = () => ({ models: cache.size, fusions: fused.size, parts: LIVE.length });

  // ---------- animation ----------
  // S describes the tower being posed: time and seed for idle motion, yaw, since (ms after the shot), kick (recoil spring),
  // flash (1 at the shot, then fading), draw (reload 0..1), ant (the last quarter of the reload), idle (1 when nobody is
  // near), fuse and el (fusion). foot is the tower's frame, base the frame that put() and link() write in.
  let foot;
  const kick = (ms) => (ms < 40 ? ms / 40 : Math.exp(-(ms - 40) / 150) * Math.cos((ms - 40) / 105)); // hits hard, overshoots, settles
  const aimAt = (y, yaw, rz = 0) => stand(0, y, 0, yaw, 1, rz);
  const flame = (x, y, z, w, h, ry, r = 1, g = 1, b = 1) => put(P.flame, x, y, z, ry, 0, w, r, g, b, h);
  const spark = (x, y, z, s, r, g, b, a = 0, sy = s) => put(P.spark, x, y, z, a, 0, s, r, g, b, sy);
  // The second element at the tip of a weapon.
  function tipOf(x, y, z, s) {
    if (S.el === 'fire') {
      flame(x, y - s * 0.4, z, s * 1.5, s * 2.4, S.time);
      halo(x, y, z, s * 2.6, C.fire, 0.2);
    } else if (S.el === 'frost') {
      put(P.shard, x, y, z, S.time * 2, -Math.PI / 2, s * 0.8, 1.2, 1, 1, s * 1.5);
      halo(x, y, z, s * 2.4, C.pure.frost, 0.3);
    } else if (S.el === 'thorn') {
      halo(x, y, z, s * 2.6, C.venom, 0.5);
      for (let i = 0; i < 3; i++) {
        const u = (S.time * 0.9 + i / 3) % 1;
        spark(x, y - u * s * 5, z, s * 0.3 * (1 - u * 0.5), 0.55, 1.5, 0.12, S.time, s * 0.5 * (1 - u * 0.5));
      }
    } else if (S.el === 'lightning') {
      const c = Math.floor(S.time * 16);
      for (let i = 0; i < 2; i++)
        arc(
          x,
          y,
          z,
          x + (W.hash2(c, i) - 0.5) * s * 4,
          y + (W.hash2(c, i + 4) - 0.5) * s * 4,
          z + (W.hash2(c, i + 8) - 0.5) * s * 4,
          3,
          1,
          0.2,
          c + i,
          0.9,
          false,
        );
      halo(x, y, z, s * 2.4, C.violet, 0.5);
    }
  }
  const CALM = { up: 0, sq: 0, cheer: 0, duck: 0 };
  // Somebody who cheers turns to the camera and jumps; i keeps two of them out of step.
  const toUs = (yaw) => {
    const d = (Math.PI / 4 - yaw) % TAU;
    return (d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d) * S.cheer;
  };
  const jump = (i) => S.cheer * 4.2 * Math.abs(Math.sin(S.time * 8.4 + i * 1.3));
  const crew = (p, x = 0, y = 0, z = 0, ry = 0, rz = 0) => put(p, x, y, z, ry, rz, 1, 1, 0, 0); // people do not freeze or burn
  const SLEEVE = {
    green: [0.1, 0.25, 0.05],
    red: [0.5, 0.05, 0.05],
    teal: [0.03, 0.22, 0.35],
    amber: [0.45, 0.16, 0.02],
  };
  function arm(ax, ay, az, hx, hy, hz, out, c) {
    const ex = (ax + hx) / 2 - 0.5,
      ey = (ay + hy) / 2 - 1.3,
      ez = (az + hz) / 2 + out;
    link(P.rod, ax, ay, az, ex, ey, ez, 1.05, ...c);
    link(P.rod, ex, ey, ez, hx, hy, hz, 0.8, ...c);
    put(P.hand, ax, ay, az, 0, 0, 1.15, ...c);
    put(P.hand, hx, hy, hz, 0, 0, 0.95, 0.8, 0.4, 0.2);
  }
  // An archer: takes an arrow from the quiver, nocks it, draws, looses. With no foe near the bow hangs low and they look about.
  function bowman(team, x, y, z, s, i) {
    const look = S.idle * 0.7 * Math.sin(S.time * 0.5 + i * 2.1),
      d = clamp01(S.draw * 1.06 - i * 0.05),
      low = S.idle * 0.85,
      hit = Math.exp(-S.since / 110) * (S.since < 900 ? 1 : 0),
      br = Math.sin(S.time * 1.9 + i) * 0.12;
    s *= 1.12;
    const ch = S.cheer,
      dk = S.duck,
      turn = S.yaw + look;
    stand(
      x,
      y + jump(i),
      z,
      turn + toUs(turn),
      s,
      0.07 * hit - 0.05 * ss(0.5, 0.9, d) * (1 - low) - 0.2 * dk,
      0,
      s * (1 + 0.012 * br - 0.34 * dk),
    );
    crew(P.bowmen[team]);
    const pull = ss(0.5, 0.9, d) * (1 - low * 0.8),
      gx = lerp(6.6 - low * 2.2 + hit * 0.8, 3.4, ch), // the bow goes up for a cheer
      gy = lerp(10.2 - low * 3.6 + br, 18.4, ch),
      gz = -0.5,
      tilt = 0.06 * hit - low * 0.5;
    X.e.set(0.12, 0, tilt, 'YXZ');
    put(P.bow, gx, gy, gz, 0, tilt, 1, 1, 0, S.fuse, 1 - 0.09 * pull, 0.12);
    const rest = gx - 2.3,
      nock = lerp(rest, gx - 9.4, pull),
      qk = ss(0.06, 0.2, d) * (1 - ss(0.26, 0.42, d)); // qk: the hand is at the quiver
    let hx = lerp(d < 0.45 && S.idle < 0.5 ? lerp(gx - 9, rest, ss(0.24, 0.45, d)) : nock, -3.4, qk),
      hy = lerp(gy, 14.6, qk),
      hz = lerp(gz + 0.2, 2.6, qk);
    hx = lerp(hx, 1.4 + Math.sin(S.time * 11 + i) * 1.6, ch);
    hy = lerp(hy, 17.4, ch);
    hz = lerp(hz, 5, ch);
    const held = d > 0.45 || S.idle > 0.5,
      wob = held ? 0 : hit * Math.sin(S.since / 9) * 1.2,
      tx = -2.4 * (1 + 0.42 * pull),
      ty = 7.8 * (1 - 0.09 * pull),
      ct = Math.cos(tilt),
      st = Math.sin(tilt);
    for (const e of [-1, 1])
      link(
        P.rod,
        gx + tx * ct - e * ty * st,
        gy + tx * st + e * ty * ct,
        gz + e * 0.9,
        held && ch < 0.1 ? hx : rest + (gx - 6.6) * ch + wob,
        held && ch < 0.1 ? hy : gy,
        held && ch < 0.1 ? hz : gz,
        0.2,
        0.9,
        0.85,
        0.7,
      );
    if (d > 0.2 && ch < 0.1) {
      const free = !held;
      solid(
        P.arrow,
        free ? hx : hx - 0.2,
        free ? hy : hy,
        hz,
        0,
        free ? lerp(1.35, 0, ss(0.24, 0.45, d)) : Math.atan2(gy - hy, 9) + tilt * 0.5,
      );
      if (held && S.el) tipOf(hx + 14, gy + 0.2, gz, 1.7);
    }
    arm(0.8, 10, -2.4, gx, gy, gz, -0.9, SLEEVE[team]);
    arm(0, 10.2, 2.5, hx, hy, hz, 1.8, SLEEVE[team]);
    if (S.ant > 0 && S.idle < 0.5) halo(gx + 6, gy, gz, 5 * S.ant, C.archer, 0.3 * S.ant);
  }
  const POSE = {
    archer(m) {
      m.posts.forEach(([x, y, z, s], i) => bowman(m.team, x, y, z, s, i));
      if (!m.gun) return;
      // Deadeye: the arbalest winds back, its reticle closes on the target, the shot throws the whole carriage.
      const wind = ss(0.18, 0.85, S.draw),
        tw = Math.exp(-S.since / 120) * Math.sin(S.since / 8) * 1.6;
      aimAt(m.h, S.yaw + 0.25 * S.idle * Math.sin(S.time * 0.5), 0.03 + 0.05 * S.kick);
      solid(m.gun, -3.2 * S.kick);
      const nx = lerp(4, -8, wind) + tw - 3.2 * S.kick;
      for (const e of [-1, 1]) link(P.rod, 4 - 3.2 * S.kick, 1.2, e * 18.2, nx, 1.6, 0, 0.42, 1, 0.9, 0.7);
      if (wind > 0.15) {
        put(P.arrow, nx, 1.9, 0, 0, 0, 1.75, 1, 0, S.fuse);
        if (S.el) tipOf(nx + 26, 1.9, 0, 2.6);
      }
      const lock = ss(0.55, 0.98, S.draw) * (1 - S.idle * 0.6);
      if (lock > 0.02)
        put(
          P.reticle,
          27,
          2,
          0,
          0,
          0,
          lerp(9, 4.6, lock),
          1.25 * lock,
          0.3 * lock,
          0.04 * lock,
          lerp(9, 4.6, lock),
          S.time * 1.2 + lock * 2,
        );
      stand(0, m.yD + 2.2, 0, S.yaw, 0.95);
      base.multiply(X.m2.makeTranslation(-9.4, 0, 3.6));
      crew(P.bowmen.red, 0, 0, 0, -0.1, -0.12 * S.kick);
      const c = S.draw * 22;
      arm(0.8, 10, -2.4, 4.6, 10.6, -3.4, -0.6, SLEEVE.red);
      arm(0, 10.2, 2.4, 3 + Math.cos(c) * 1.4 * (1 - lock), 8 + Math.sin(c) * 1.4 * (1 - lock), 1.6, 1.4, SLEEVE.red);
    },
    cannon(m) {
      const k = S.kick,
        y0 = m.hG,
        up = m.pitch + (m.tubes.length ? 0.05 : 0.09) * k,
        hot = Math.max(S.flash, S.el === 'fire' ? 0.75 : 0),
        deck = 2.2 - m.yP;
      aimAt(y0, S.yaw);
      solid(m.gun, -1.3 * k);
      // Crew: the loader brings a ball to the breech, rams it home, then lights the fuse and braces for the shot.
      const d = S.draw,
        ch = S.cheer,
        brace = Math.max(ss(0.86, 0.97, d) * (1 - S.idle) * (1 - ch), Math.exp(-S.since / 190), S.duck),
        carry = ss(0.16, 0.34, d) * (1 - ss(0.5, 0.56, d)),
        light = ss(0.62, 0.78, d) * (1 - S.idle);
      for (let i = 0; i < m.crew; i++) {
        const e = i ? -1 : 1,
          z = e * (m.tubes.length ? 4 : 6.4 * m.S + 1.6),
          x0 = m.tubes.length ? -11 : -5.4 * m.S - 3,
          x = x0 - 1.6 * brace,
          face = m.tubes.length ? 0 : -e * 1.1,
          bend = carry * 0.12 + 0.1 * Math.sin(S.time * 1.4 + i) * S.idle;
        stand(0, y0, 0, S.yaw);
        base.multiply(X.m2.makeTranslation(x, deck + jump(i * 1.2), z));
        const to = e > 0 ? 0.9 : -0.9;
        X.m2.makeRotationY(to - toUs(S.yaw - to));
        base.multiply(X.m2);
        X.m2.makeScale(0.8, 0.8 * (1 - 0.13 * brace - 0.2 * S.duck), 0.8);
        base.multiply(X.m2);
        crew(i ? P.gunner2 : P.gunner, 0, 0, 0, 0, -bend);
        const sl = i ? [0.5, 0.05, 0.05] : [0.04, 0.09, 0.26];
        if (ch > 0.1) {
          const u = 6 + 11.4 * ch,
            w = Math.sin(S.time * 11 + i * 2) * 1.2 * ch;
          arm(0.4, 10, -2.6, 1.2 + w, u, -4.6, -1.2, sl);
          arm(0.4, 10, 2.6, 1.2 - w, u, 4.6, 1.2, sl);
        } else if (brace > 0.25) {
          arm(0.4, 10, -2.6, 1.4, 13.4, -3, -1.4, sl);
          arm(0.4, 10, 2.6, 1.4, 13.4, 3, 1.4, sl);
        } // hands over the ears
        else if (light > 0.3 && !i) {
          arm(0.4, 10, -2.6, 4.4, 9.6 + light, -2, -0.8, sl);
          arm(0.4, 10, 2.6, 1.6, 6.6, 3.2, 1.2, sl);
          solid(P.torch, 4.4, 9.6 + light, -2, 0, -0.35 + 0.5 * (1 - light));
          flame(11.4, 7.6 + light, -2, 2.6, 5, 0);
        } else {
          const h = 4.4 + 5.6 * carry;
          arm(0.4, 10, -2.6, 4.2, h, -1.5, -0.8, sl);
          arm(0.4, 10, 2.6, 4.2, h, 1.5, 0.8, sl);
          if (carry > 0.05 && !i) {
            if (m.tubes.length) solid(P.shell, 2.4, h, 0, Math.PI / 2, 0, 1);
            else solid(P.shot, 5, h + 1, 0, 0, 0, 2.3 * Math.min(1.25, m.S));
          }
        }
      }
      aimAt(y0, S.yaw, up);
      solid(m.load, -7.5 * m.S * k, 0, 0, 0, 0, 1, S.flash * 0.9 + (S.el === 'fire' ? 0.45 : 0));
      if (m.tubes.length)
        m.tubes.forEach(([y, z], i) => {
          const u = ss(0, 1, (d - 0.12 - (i / m.tubes.length) * 0.62) / 0.16);
          if (u > 0.02) solid(P.shell, lerp(2, 9.4, u) * (m.tubeR < 1.1 ? 1 : 0.96) - 7.5 * k, y, z, 0, 0, m.tubeR);
        });
      else if (light > 0.6 && S.since > 200) {
        const x = -6.2 * m.S,
          y = 6.8 * m.S,
          q = 0.6 + 0.5 * W.hash2(Math.floor(S.time * 24), 1);
        spark(x, y, 0, q, 2, 1, 0.3, S.time * 9);
        halo(x, y, 0, 6, C.cannon, 0.4 * q);
        for (let i = 0; i < 4; i++) {
          const u = (S.time * 3 + i / 4) % 1;
          spark(
            x + (W.hash2(i, 3) - 0.5) * 7 * u,
            y + u * 6 - u * u * 5,
            (W.hash2(i, 5) - 0.5) * 7 * u,
            0.35 * (1 - u),
            2,
            1,
            0.2,
          );
        }
      }
      const mx = m.len + 1 - 7 * k;
      if (S.since < 1100)
        for (let i = 0; i < 4; i++) {
          const u = clamp01(S.since / 1100 - i * 0.1);
          if (u > 0) put(P.smoke, mx + 2 * u, 2 + u * 17, (i - 1.5) * 1.6, 0, 0, 3 + 7 * u, 0.42 * (1 - u), 0.6);
        }
      if (S.flash > 0.03) halo(mx, 0, 0, 9 + 9 * S.flash, C.cannon, 0.55 * S.flash);
      if (S.el && S.el !== 'archer') tipOf(mx + 1, 0, 0, 2.6);
      if (S.el === 'frost')
        for (let i = 0; i < 3; i++) {
          const u = (S.time * 0.4 + i / 3) % 1;
          put(P.smoke, mx + u * 5, -u * 9, i - 1, 0, 0, 2.5 + 4 * u, 0.25 * Math.sin(u * Math.PI), 2);
        }
    },
    frost(m) {
      const bob = Math.sin(S.time * 1.5 + S.seed) * 1.4,
        sp = S.time * 0.55 + S.seed,
        k = 1 + 0.35 * S.ant + 0.5 * S.flash,
        y = m.h + bob,
        A3 = m.has('A3'),
        B = m.has('B2'),
        B3 = m.has('B3'),
        z = m.size * (0.94 + 0.06 * ss(0.1, 0.9, S.draw) + 0.07 * S.flash);
      put(m.extra, 0, 0, 0, 0, 0, 1, 1 + 0.4 * S.flash, S.fuse, S.grow);
      if (!B3) put(m.ice, 0, y, 0, sp, 0, z, k * (A3 ? 1.35 : 1), S.fuse, 1);
      else put(m.ice, 0, m.yS + 24 + bob, 0, sp * 0.6, 0, z * 0.86, k, S.fuse, 1);
      if (A3) {
        // Shatter: slabs of one great blade, thrown apart by the shot, drawn together again while it reloads
        const e =
          0.16 +
          0.06 * Math.sin(S.time * 1.1 + S.seed) +
          0.9 * Math.exp(-S.since / 260) +
          0.25 * (1 - ss(0.1, 0.8, S.draw));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + sp * 0.7,
            r = 5 + 11 * e;
          put(
            P.shard,
            Math.cos(a) * r,
            y + (i % 2 ? 5 : -5) + e * (i % 2 ? 9 : -2),
            Math.sin(a) * r,
            -a,
            0.08 - 0.5 * e,
            8.4,
            k,
            S.fuse,
            1,
            15 - (i % 3) * 1.6,
          );
        }
        put(P.shard, 0, y + m.size * 0.62 + e * 13, 0, sp * 1.3, 0, 7.6, k, S.fuse, 1, 13);
        put(P.shard, 0, y - m.size * 0.6 - e * 3, 0, -sp, 0, 5.4, k, S.fuse, 1, 8);
      }
      const n = m.has('A2') && !A3 ? 6 : B || A3 ? 0 : m.L ? 4 : 3,
        r = n > 4 ? 13.5 : 11.5; // splinters that circle the crystal and stand upright as it charges
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU - S.time * 0.8 + S.seed,
          q = n > 4 ? 3.4 : 2.3;
        put(
          P.shard,
          Math.cos(a) * r,
          y - 3 + Math.sin(S.time * 1.8 + i * 2.1) * 1.4 + 3 * S.ant,
          Math.sin(a) * r,
          -a,
          lerp(-0.35, 0, S.ant),
          q,
          k,
          S.fuse,
          1,
          q * (n > 4 ? 2.6 : 1.7),
        );
      }
      if (B) {
        const w = S.time * (B3 ? 0.9 : 1.3) + easeOut(clamp01(S.since / 700)) * 1.6,
          yR = B3 ? m.yS + 16 : y + 1,
          tilt = (B3 ? 0.2 : 0.3) * Math.sin(S.time * 0.6 + S.seed);
        put(m.blades, 0, yR, 0, w, tilt, 1 + 0.12 * S.flash, k, S.fuse, 1);
        put(m.blades, 0, yR + (B3 ? 17 : 11), 0, -w * 1.3, -tilt, B3 ? 0.66 : 0.56, k, S.fuse, 1);
        for (let i = 0; i < 26; i++) {
          const u = (S.time * 0.3 + i * 0.137) % 1,
            a = i * 2.4 + S.time * 2.6 + u * 3,
            q = 10 + 9 * Math.sin(u * 2.6);
          spark(
            Math.cos(a) * q,
            m.yS + 4 + u * (B3 ? 44 : 34),
            Math.sin(a) * q,
            0.55 * Math.sin(u * Math.PI),
            0.75,
            0.95,
            1.1,
            a,
          );
        }
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + S.time * 1.5,
            u = 0.5 + 0.5 * Math.sin(i * 2 + S.time * 0.7);
          put(
            P.flake,
            Math.cos(a) * 18,
            yR + 8 - 14 * u,
            Math.sin(a) * 18,
            Math.PI / 4,
            S.time * 1.4 + i,
            0.8,
            0.3,
            0.55,
            0.75,
          );
        }
        for (let i = 0; i < 5; i++) {
          const u = (S.time * 0.22 + i / 5) % 1,
            a = i * 1.26 + S.time * 1.2;
          put(
            P.smoke,
            Math.cos(a) * 15,
            yR - 8 + u * 22,
            Math.sin(a) * 15,
            0,
            0,
            6 + 5 * u,
            0.2 * Math.sin(u * Math.PI),
            2,
          );
        }
      }
      for (let i = 0; i < 3; i++) {
        const u = (S.time * 0.17 + i / 3 + S.seed) % 1,
          a = i * 2.1 + S.seed;
        put(
          P.smoke,
          Math.cos(a) * (12 + 6 * u),
          m.yS + 7 - u * (m.yS + 2),
          Math.sin(a) * (12 + 6 * u),
          0,
          0,
          4 + 4 * u,
          0.2 * Math.sin(u * Math.PI),
          2,
        );
      } // cold air pours over the rim
      ringlight(
        0,
        y,
        0,
        m.size * 1.5,
        S.el === 'fire' ? C.fire : S.el === 'lightning' ? C.violet : C.pure.frost,
        (S.el === 'fire' || S.el === 'lightning' ? 0.45 : 1) *
          (0.1 + 0.05 * Math.sin(S.time * 2 + S.seed) + 0.14 * S.ant + 0.22 * S.flash),
      );
      if (S.el === 'lightning') {
        const c = Math.floor(S.time * 12);
        for (let i = 0; i < 3; i++)
          if (W.hash2(c, i) > 0.4) {
            const a = W.hash2(c, i + 5) * TAU;
            arc(0, y + m.size * 0.6, 0, Math.cos(a) * 13, y - 9, Math.sin(a) * 13, 5, 2.6, 0.28, c + i, 0.9, false);
          }
      }
      if (S.el === 'fire') {
        for (let i = 0; i < 3; i++) flame(Math.cos(i * 2.1) * 7, m.yS + 8, Math.sin(i * 2.1) * 7, 8, 15 + 3 * i, i);
        steam(m.yS + 22, 2);
      }
    },
    fire(m) {
      const A = m.has('A2'),
        A3 = m.has('A3'),
        B = m.has('B2'),
        B3 = m.has('B3'),
        y = m.yB + 5,
        breath = 1 - 0.2 * Math.exp(-S.since / 260) * (S.since > 90 ? 1 : 0) + 0.12 * S.ant + 0.4 * S.flash,
        cold = S.el === 'frost';
      const h = (A3 ? 35 : A ? 32 : B ? 15 : m.L ? 25 : 19) * breath,
        r = A3 ? 0.92 : 1,
        g = A3 ? 0.5 : 1,
        b = A3 ? 0.3 : 1,
        tint = (i) => (cold && i % 2 ? [0.25, 0.5, 2] : [r, g, b]);
      if (B3) {
        // Brand: the sun
        const yy = m.h + Math.sin(S.time * 1.2 + S.seed) * 1.2,
          q = 9.2 * (1 + 0.07 * S.ant + 0.16 * S.flash) + 0.25 * Math.sin(S.time * 7),
          rr = 16.4 + 1.4 * S.flash,
          w = S.time * 0.8 + easeOut(clamp01(S.since / 600)) * 1.6;
        put(P.orb, 0, yy, 0, S.time * 0.3, 0, q, 0.95 + 0.25 * S.ant + 0.3 * S.flash, 4, 0);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + S.time * 0.5,
            l = 0.8 + 0.35 * Math.sin(S.time * 3 + i * 2.3);
          flame(
            Math.cos(a) * q * 0.62,
            yy + 2.4 + (i % 3) * 1.4,
            Math.sin(a) * q * 0.62,
            7,
            13 * l * breath,
            a,
            ...(cold && i % 2 ? tint(i) : [0.95, 0.62, 0.5]),
          );
        }
        flame(0, yy + 5, 0, 11, 17 * breath, 0, 0.95, 0.6, 0.45);
        solid(m.hoop, 0, yy, 0, w, 0.35, rr, 0.3, rr, 0, rr);
        solid(m.hoop, 0, yy, 0, -w * 0.7, 1.35, rr * 0.86, 0.3, rr * 0.86, 0.5, rr * 0.86);
        for (let i = 0; i < 4; i++) {
          const a = ((i + 0.5) / 4) * TAU;
          flame(Math.cos(a) * 18.4, 30.4 + (m.dy || 0), Math.sin(a) * 18.4, 5.4, 10 * breath, a, ...tint(i));
        }
        ringlight(0, yy, 0, 32, C.fire, 0.09 + 0.1 * S.ant + 0.2 * S.flash);
      } else {
        const n = A ? 7 : 5;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + 0.6 + S.seed,
            d = 8.2 * m.big,
            f = 0.62 + 0.2 * Math.sin(i * 2.7 + S.seed);
          flame(Math.cos(a) * d, y, Math.sin(a) * d, h * 0.36 * (A ? 1 : 1.05), h * f, a, ...tint(i));
        }
        flame(0, y, 0, h * (A ? 0.52 : 0.6), h * 1.12, S.seed, r, g, b);
        if (!cold) put(P.core, 0, y + 0.5, 0, S.seed + 2, 0, h * 0.4, 1, 1, 1, h * 0.62);
        else put(P.core, 0, y + 0.5, 0, S.seed + 2, 0, h * 0.4, 0.06, 0.32, 2, h * 0.7);
        for (let i = 0; i < 3; i++) {
          const u = (S.time * 0.75 + i / 3) % 1,
            a = i * 2.1 + Math.floor(S.time * 0.75 + i / 3) * 1.9,
            v = Math.sin(u * Math.PI);
          flame(Math.cos(a) * 3 + u * 3, y + h * (0.75 + u * 0.75), Math.sin(a) * 3, 6.5 * v, 9 * v, a, ...tint(i));
        } // licks that tear off the top
        if (B) {
          const w = S.time * 0.9 + (easeOut(clamp01(S.since / 500)) * TAU) / 3,
            yy = m.yB - 3 + Math.sin(S.time * 1.7) * 0.5;
          solid(m.wheel, 0, yy, 0, -w, 0, 1, 0.3);
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * TAU + w,
              x = Math.cos(a) * 17,
              z = Math.sin(a) * 17;
            flame(x, yy - 4, z, 9.5, 17 * breath, a, ...tint(i));
            put(P.core, x, yy - 3.6, z, a, 0, 6, 1, 1, cold ? 2 : 1, 9);
            halo(x, yy + 1, z, 11, C.fire, 0.13);
          }
        }
        ringlight(0, y + 11, 0, A ? 36 : 28, A3 ? C.hell : C.fire, 0.1 + 0.1 * S.ant + 0.2 * S.flash);
      }
      const yS = B3 ? m.h + 8 : y;
      for (let i = 0; i < 4; i++) {
        const u = (S.time * 0.2 + i / 4 + S.seed) % 1;
        put(
          P.smoke,
          u * 15 + Math.sin(i * 2 + S.time) * 2,
          yS + (B3 ? 12 : h * 0.9) + u * 30,
          u * 5,
          0,
          0,
          5 + 9 * u,
          0.26 * Math.sin(Math.min(1, u * 1.15) * Math.PI),
          cold ? 2 : 0,
        );
      }
      const em = B ? 22 : A ? 20 : 11;
      for (let i = 0; i < em; i++) {
        const u = (S.time * (0.42 + 0.05 * (i % 3)) + i * 0.381 + S.seed) % 1,
          a = i * 2.4 + S.seed + u * 2,
          d = 7 + 5 * u;
        spark(
          Math.cos(a) * d + u * 5,
          yS + 8 + u * 32,
          Math.sin(a) * d,
          (0.8 * (1 - u) + 0.1) * (0.7 + 0.5 * (i % 2)),
          2.2,
          0.7 * (A3 ? 0.5 : 1),
          0.08,
          u * 9,
        );
      }
      if (cold) steam(m.yB + 8, 6);
      if (S.el === 'lightning') {
        const c = Math.floor(S.time * 13),
          yy = B3 ? m.h : y + h * 0.5;
        for (let i = 0; i < 4; i++)
          if (W.hash2(c, i) > 0.35) {
            const a = W.hash2(c, i + 5) * TAU;
            arc(
              0,
              yy,
              0,
              Math.cos(a) * 14,
              yy + (W.hash2(c, i + 9) - 0.6) * 18,
              Math.sin(a) * 14,
              5,
              3,
              0.32,
              c + i,
              1,
            );
          }
        ringlight(0, yy, 0, 26, C.violet, 0.12);
      }
    },
    lightning(m) {
      const y = m.h,
        fl = 0.86 + 0.14 * Math.sin(S.time * 19 + S.seed * 7) * Math.sin(S.time * 5 + S.seed),
        k = fl * (0.92 + 0.3 * S.ant + 0.4 * S.flash),
        A3 = m.has('A3'),
        B3 = m.has('B3'),
        c = Math.floor(S.time * 13),
        oy = B3 ? m.yT + 5 : y;
      if (B3) {
        // Thunderlord: the bolt stands in its hoops and spins once with every strike
        const yy = y + Math.sin(S.time * 1.3 + S.seed) * 1.3,
          sp = Math.PI / 4 + 0.36 * Math.sin(S.time * 0.9 + S.seed) + easeOut(clamp01(S.since / 440)) * TAU,
          q = 1 + 0.05 * S.ant + 0.12 * S.flash;
        solid(m.sigil, 0, yy, 0, sp, 0, q, 0.3 * S.ant + S.flash);
        solid(m.hoop, 0, yy, 0, S.time * 0.7, 0.3, 17);
        solid(m.hoop, 0, yy, 0, -S.time * 0.9, 1.25, 14, 0, 14, 0.4, 14);
        put(P.orb, 0, oy, 0, S.time, 0, 3.6 + 0.6 * S.ant, k, S.fuse > 3 ? 0 : S.fuse, 0);
        ringlight(0, yy, 0, 27, C.lightning, 0.07 + 0.12 * S.ant + 0.22 * S.flash);
      } else
        put(P.orb, 0, y, 0, S.time, 0, 5.4 + m.L * 0.35 + 0.7 * S.ant + 1 * S.flash, k, S.fuse > 3 ? 0 : S.fuse, 0);
      if (m.disc) {
        const t2 = 0.22 * Math.sin(S.time * 1.1 + S.seed),
          up = y + 0.5 + 2 * S.ant - 3 * S.kick;
        solid(m.disc, 0, up, 0, S.time * 0.8, t2, 1);
        for (let i = 0; i < 4; i++) {
          if (W.hash2(c + i * 3, 2.2) < 0.4) continue;
          const a = (i / 4) * TAU - S.time * 0.8;
          arc(0, y, 0, Math.cos(a) * 16, up, Math.sin(a) * 16, 5, 2.4, 0.34, c * 3 + i, k);
        }
      }
      if (m.cloud) {
        // Tempest: rods feed the cloud, the cloud strikes back down
        const cy = m.yT + 35 + Math.sin(S.time * 0.8 + S.seed),
          st = W.hash2(Math.floor(S.time * 1.4 + S.seed), 4) > 0.55 && (S.time * 1.4 + S.seed) % 1 < 0.35 ? 1 : 0,
          glow = Math.max(S.flash, 0.22 + 0.5 * st * W.hash2(c, 3), 0.7 * S.ant);
        solid(
          m.cloud,
          0,
          cy,
          0,
          0.08 * Math.sin(S.time * 0.3),
          0,
          1 + 0.03 * Math.sin(S.time * 1.7),
          glow,
          1 + 0.06 * S.flash,
        );
        halo(0, cy - 3, 0, 30, C.violet, 0.25 * glow);
        if (st || S.flash > 0.25)
          for (let i = 0; i < 2; i++)
            arc((i - 0.5) * 9, cy - 5, (0.5 - i) * 9, 0, y + 4, 0, 6, 3, 0.55, c + i * 17, 1.2);
        for (let i = 0; i < 4; i++) {
          if (W.hash2(Math.floor(c / 2) + i * 3, S.seed) < 0.62) continue;
          const t = m.tips[i];
          arc(t[0], t[1], t[2], t[0] * 0.8, cy - 4, t[2] * 0.8, 6, 3, 0.36, c + i * 9, 1);
        }
        for (let i = 0; i < 14; i++) {
          const u = (S.time * 1.5 + i * 0.317) % 1,
            a = i * 2.4,
            q = 5 + (i % 4) * 3.4,
            x = Math.cos(a) * q,
            z = Math.sin(a) * q,
            yy = cy - 6 - u * 26;
          link(P.rod, x, yy, z, x - 0.6, yy - 3.4, z, 0.13, 0.35, 0.45, 0.8);
        }
      }
      const arcs = m.has('A2') ? 4 : B3 ? 4 : 2; // the orb licks at its rods
      for (let i = 0; i < arcs; i++) {
        if (W.hash2(Math.floor(c / 4) * 1.3 + S.seed, i + 0.5) < 0.42) continue;
        const t = m.tips[Math.floor(W.hash2(Math.floor(c / 3) + i * 13.7 + S.seed, 3.3) * m.tips.length)],
          tall = m.has('A2') && !A3 ? m.tips[i % 2 ? 1 : 3] : t;
        arc(0, oy, 0, tall[0], tall[1], tall[2], 6, 4.2, 0.34 + 0.04 * m.L, c + i * 5 + S.seed * 31, k);
      }
      for (let i = 0; i < 4; i++) {
        const a = W.hash2(c + i, S.seed) * TAU,
          z = 9 + 4 * S.ant;
        arc(
          0,
          oy,
          0,
          Math.cos(a) * z,
          oy + (W.hash2(c, i + 9) - 0.4) * 13,
          Math.sin(a) * z,
          4,
          2.6,
          0.28,
          c * 3 + i,
          k,
          false,
        );
      }
      ringlight(0, oy, 0, 22, C.violet, (0.1 + 0.25 * S.ant + 0.35 * S.flash) * fl);
      if (S.el === 'fire')
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + S.time;
          flame(Math.cos(a) * 5, oy - 2, Math.sin(a) * 5, 7, 15, a);
        }
      if (S.el === 'frost')
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + S.time * 0.8;
          put(
            P.shard,
            Math.cos(a) * 9.5,
            oy + Math.sin(S.time * 2 + i) * 1.5,
            Math.sin(a) * 9.5,
            -a,
            -0.3,
            3,
            1,
            1,
            1,
            7.5,
          );
        }
    },
  };
  // Water meets fire: white steam boils off.
  const steam = (y, n) => {
    for (let i = 0; i < n; i++) {
      const u = (S.time * 0.35 + i / n + S.seed) % 1,
        a = i * 2.4 + S.seed;
      put(
        P.smoke,
        Math.cos(a) * (9 + 4 * u) + u * 6,
        y + u * 30,
        Math.sin(a) * (9 + 4 * u),
        0,
        0,
        5 + 8 * u,
        0.34 * Math.sin(u * Math.PI),
        2,
      );
    }
  };
  function arc(x0, y0, z0, x1, y1, z1, n, wob, w, seed, k, fork = true) {
    let px = x0,
      py = y0,
      pz = z0;
    for (let i = 1; i <= n; i++) {
      const f = i / n,
        a = i < n ? wob : 0,
        x = lerp(x0, x1, f) + (W.hash2(seed, i) - 0.5) * a * 2,
        y = lerp(y0, y1, f) + (W.hash2(seed, i + 20) - 0.5) * a,
        z = lerp(z0, z1, f) + (W.hash2(seed, i + 40) - 0.5) * a * 2;
      link(P.bolt, px, py, pz, x, y, z, w, 1.7 * k, 1.05 * k, 0.42 * k);
      link(P.aura, px, py, pz, x, y, z, w * 4.6, 0.3 * k, 0.1 * k, 0.75 * k);
      if (fork && i > 1 && i < n && W.hash2(seed + i, 61) > 0.5)
        arc(
          x,
          y,
          z,
          x + (W.hash2(seed, i + 70) - 0.5) * 15,
          y - 3 - W.hash2(seed, i + 80) * 8,
          z + (W.hash2(seed, i + 90) - 0.5) * 15,
          3,
          2.4,
          w * 0.6,
          seed + i * 7,
          k * 0.8,
          false,
        );
      px = x;
      py = y;
      pz = z;
    }
  }
  // What the fused element does around the tower.
  function fusionPose(m, el, go) {
    const f = fusionOf(m, el),
      c = Math.floor(S.time * 12);
    base.copy(foot);
    if (f.solid) put(f.solid, 0, 0, 0, 0, 0, 1, go, S.off ? -S.off : el === 'fire' ? 0.4 : S.flash * 0.6, 0);
    if (f.ice) put(f.ice, 0, 0, 0, 0, 0, 1, 1 + 0.4 * S.flash, 0, go);
    if (f.crest && go > 0.15) {
      X.keep2.copy(foot); // it grows out of the tower's top
      const s = backOut(clamp01((go - 0.15) / 0.85));
      if (s !== 1) {
        X.m2.makeScale(s, s, s);
        X.m2.setPosition(0, m.h * (1 - s), 0);
        foot.multiply(X.m2);
      }
      base.copy(foot);
      CREST.pose[f.crest.special](f.crest, f.crest.size);
      foot.copy(X.keep2);
      base.copy(foot);
    }
    if (go < 1) return;
    if (el === 'frost')
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + S.time * 0.7;
        put(
          P.shard,
          Math.cos(a) * 19,
          m.rim[1] + 8 + Math.sin(S.time * 1.6 + i) * 2,
          Math.sin(a) * 19,
          -a,
          -0.3,
          2.3,
          1,
          0,
          1,
          5,
        );
      }
    if (el === 'fire')
      f.at.forEach(([x, y, z], i) => {
        flame(x, y, z, 7.4, 14 * (1 + 0.3 * S.flash), i);
        put(P.core, x, y, z, i, 0, 4.6, 1, 1, 1, 7);
      });
    if (el === 'lightning')
      f.at.forEach((p, i) => {
        const q = f.at[(i + 1) % 4];
        put(P.orb, p[0], p[1], p[2], S.time, 0, 2.9, 0.95, 0, 0);
        if (W.hash2(Math.floor(c / 2) + i * 5, S.seed) > 0.42) arc(...p, ...q, 7, 2.6, 0.32, c + i * 11, 1);
      });
    if (el === 'thorn')
      f.at.forEach(([x, y, z, a], i) => {
        const op = 0.55 + 0.15 * Math.sin(S.time * 0.9 + i * 2) + 0.4 * S.flash;
        stand(x, y, z, a, 1, -0.75);
        for (let j = 0; j < 6; j++) solid(P.petal[i % 2], 0, 0, 0, (j / 6) * TAU, -1.2 * op, 0.42, 0.1 + S.flash);
        halo(0, 1.6, 0, 6, C.venom, 0.35);
        base.copy(foot);
      });
    if (el === 'cannon' && S.since < 700)
      f.at.forEach(([x, y, z], i) => {
        const u = S.since / 700;
        put(P.smoke, x * (1 + 0.2 * u), y + u * 9, z * (1 + 0.2 * u), 0, 0, 2.6 + 5 * u, 0.4 * (1 - u), 0.6);
        if (u < 0.2) halo(x, y, z, 9, C.cannon, 0.6 * (1 - u * 5));
      });
  }

  const state = new WeakMap(),
    NONE = [];
  const IDLE = {
    time: 0,
    yaw: 0.7,
    since: 1e6,
    kick: 0,
    flash: 0,
    draw: 1,
    ant: 0,
    idle: 0,
    seed: 0,
    fuse: 0,
    el: null,
    grow: 1,
    off: 0,
    shots: 0,
    count: 0,
    heat: 0.5,
    cheer: 0,
    duck: 0,
  };
  const S = { ...IDLE };
  const KIT = {
    W,
    M,
    P,
    C,
    S,
    TAU,
    D,
    lerp,
    ss,
    clamp01,
    easeOut,
    kit,
    one,
    makePart,
    person,
    put,
    solid,
    link,
    stand,
    shift,
    aimAt,
    flame,
    spark,
    halo,
    ringlight,
    arc,
    arm,
    crew,
    bowman,
    tipOf,
    gem,
    turned,
    geoFrom,
    billow,
    drift,
    icicle,
    slab,
    pick,
    steam,
    m,
    set,
    get MATS() {
      return MATS;
    },
  };
  MORE = W.moreTowers(KIT);
  const CREST = W.fusedTowers({ ...KIT, briar: MORE.briar, taper: MORE.taper });
  Object.assign(MODEL, MORE.make);
  function pose(m) {
    if (MORE.pose[m.type] && MORE.pose[m.type](m)) return;
    base.copy(foot);
    if (POSE[m.type]) POSE[m.type](m);
  }
  // A model that fails to build is replaced by the plain watchtower, once and for good, so a bad node never stops the game.
  function safeModel(type, nodes) {
    try {
      return modelOf(type, nodes);
    } catch (e) {
      console.warn('W3 towers: no model for ' + type + ' ' + nodes, e);
      const o = modelOf('archer', []);
      cache.set(keyOf(type, nodes), o);
      return o;
    }
  }

  // ---------- states every tower can be in ----------
  // Silenced: two chains of hex light turn round a dark tower and a seal hangs over it. k 0..1.
  function hexed(m, k, time) {
    const off = S.off,
      top = m.h + (m.top || 14) * 0.6;
    S.off = 0;
    base.copy(foot);
    put(P.chain, 0, m.h * 0.34, 0, time * 0.45, 0.16, 21 + 16 * (1 - k), 1, 0.35 * k, 0, 21 + 16 * (1 - k));
    put(P.chain, 0, m.h * 0.66, 0, -time * 0.6, -0.2, 18.5 + 18 * (1 - k), 1, 0.35 * k, 0, 18.5 + 18 * (1 - k));
    const q = 7.5 * (0.6 + 0.4 * k) * (1 + 0.04 * Math.sin(time * 3));
    put(P.rune, 0, top + 9, 0, Math.PI / 4, time * 0.5, q, 0.75 * k, 0.24 * k, 1.7 * k, q, -Math.PI / 6);
    halo(0, top + 9, 0, 20, C.violet, 0.35 * k);
    halo(0, m.h * 0.5, 0, 34, C.violet, 0.12 * k);
    for (let i = 0; i < 6; i++) {
      const u = (time * 0.16 + i / 6) % 1,
        a = i * 2.4 + time * 0.3,
        w = 2.6 * k * Math.sin(u * Math.PI);
      put(
        P.rune,
        Math.cos(a) * 22,
        6 + u * m.h,
        Math.sin(a) * 22,
        Math.PI / 4,
        i + time,
        w,
        0.6,
        0.2,
        1.4,
        w,
        -Math.PI / 6,
      );
    }
    S.off = off;
  }
  // Helped by a beacon: a thin gold ring on the ground and a thread of light from the beacon, with a few sparks on it.
  function blessed(t, m, k, time) {
    base.copy(foot);
    put(P.ground, 0, 1.2, 0, 0, 0, 25, 0.7 * k, 8, 0);
    const list = Array.isArray(t.buffs) ? t.buffs : (t.buffs && t.buffs.from) || NONE;
    for (let n = 0; n < list.length && n < 3; n++) {
      const o = list[n] && list[n].x === undefined ? list[n].from || list[n].t : list[n];
      if (!o || o.x === undefined || o === t) continue;
      const so = state.get(o),
        x1 = (o.x - t.x) * W.U,
        z1 = (o.y - t.y) * W.U,
        y1 = so && so.model ? so.model.h : 40,
        y0 = m.h * 0.55,
        at = (u, q) => {
          q[0] = x1 * (1 - u);
          q[1] = lerp(y1, y0, u) + 13 * Math.sin(u * Math.PI);
          q[2] = z1 * (1 - u);
          return q;
        };
      let a = at(0, TH[0]),
        b = TH[1];
      for (let i = 1; i <= 9; i++) {
        at(i / 9, b);
        const f = 0.34 * k * (0.35 + 0.65 * Math.sin(((i - 0.5) / 9) * Math.PI));
        link(P.aura, a[0], a[1], a[2], b[0], b[1], b[2], 1.3, f, f * 0.62, f * 0.18);
        const c = a;
        a = b;
        b = c;
      }
      for (let i = 0; i < 3; i++) {
        const u = (time * 0.3 + i / 3 + n * 0.2) % 1;
        at(u, b);
        spark(b[0], b[1], b[2], 1.3 * k * Math.sin(u * Math.PI), 2.4, 1.6, 0.6, time * 3);
      }
    }
  }
  const TH = [
    [0, 0, 0],
    [0, 0, 0],
  ];
  // Veterans: a medal for every rank at the front, pennants from rank 2, a gold band on the ground at rank 3.
  function ranked(m, n, k) {
    base.copy(foot);
    const heat = S.off ? -S.off : 0;
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 4 + (i - (n - 1) / 2) * 0.36,
        r = 22,
        x = Math.cos(a) * r,
        z = Math.sin(a) * r,
        q = i === n - 1 ? k : 1;
      link(P.rod, x, -1, z, x, 5, z, 0.5, 0.25, 0.13, 0.06);
      put(P.medal, x, 6.4, z, -a, 0, 0.95 * q, 1, heat, 0);
    }
    if (n > 1)
      for (const e of [-1, 1]) {
        const x = e * D * 24,
          z = -e * D * 24;
        put(P.pole, x, 0, z, 0, 0, 1.05, 1, heat, 0);
        put(P.flag, x, 15, z, -0.42, 0, 0.72, ...(n > 2 ? C.flagGold : C.flagRed));
      }
    if (n > 2) put(P.band, 0, 0.2, 0, 0, 0, 24, 1, heat, 0, 14);
  }
  // Buying a last upgrade. The old tower flies apart (until DROP), the new one falls from the sky in one piece and lands after
  // W.feel.CROWNED seconds; then a gold star jumps out of its top, turns twice and is gone. All in CROWN seconds.
  const DROP = 0.3,
    CROWN = 1.45,
    FALL = 120;
  function crown(m, u) {
    const y = m.h + (m.top || 14),
      up = easeOut(clamp01(u * 2.2)),
      s = backOut(clamp01(u * 4)) * (1 - ss(0.8, 1, u));
    base.copy(foot);
    if (s > 0.01) put(P.star, 0, y + 2 + 15 * up, 0, Math.PI / 4 + (1 - easeOut(u)) * 11, 0, 9.5 * s, 1, 0.25, 0);
    for (let i = 0; i < 2; i++) {
      const q = clamp01(u * 1.7 - i * 0.2),
        f = q > 0 ? 1.3 * (1 - q) : 0;
      if (f > 0.01) put(P.halfring, 0, 2.5, 0, 0, 0, 16 + 40 * easeOut(q), f, f * 0.66, f * 0.24);
    }
  }

  W.register('towers', {
    init() {
      T = W.T;
      root = new T.Group();
      root.name = 'towers';
      W.scene.add(root);
      base = new T.Matrix4();
      foot = new T.Matrix4();
      X = {
        m: new T.Matrix4(),
        m2: new T.Matrix4(),
        q: new T.Quaternion(),
        e: new T.Euler(),
        p: new T.Vector3(),
        s: new T.Vector3(),
        a: new T.Vector3(),
        b: new T.Vector3(),
        y: new T.Vector3(0, 1, 0),
        keep: new T.Matrix4(),
        keep2: new T.Matrix4(),
      };
      const lin = (h) => new T.Color(h),
        arr = (h) => lin(h).toArray();
      Object.assign(C, {
        hell: lin(0xff3a16),
        violet: lin(0x7a35ff),
        flag: arr(0x6fae45),
        flagRed: arr(0xe0302c),
        flagTeal: arr(0x35b4d8),
        flagGold: arr(0xf0a020),
      });
      Object.assign(C, {
        beacon: lin(0xffe2a0),
        thorn: lin(0x8fd06a),
        venom: lin(0x6adf1c),
        nightshade: lin(0xb044ff),
      });
      C.pure = {}; // full-strength element colours
      for (const k in TOWERS) {
        C[k] = lin(TOWERS[k].color);
        const h = C[k].getHSL({});
        C.pure[k] = new T.Color().setHSL(h.h, 1, 0.45);
      }
      palette();
      materials();
      sharedParts();
      MORE.parts();
      // A part gets its mesh at first use. One per material exists from the start, so that the warm-up finds every shader:
      // the banner of the first path A upgrade used to stop the game for a quarter of a second.
      const met = new Set();
      for (const p of LIVE)
        if (!met.has(p.mat)) {
          met.add(p.mat);
          reserve(p);
        }
    },
    frame(_, game, time, dt) {
      for (const p of LIVE) {
        p.n = 0;
        p.odd = false;
      }
      if (game === W.game) {
        clock += Math.min(1, Math.max(0, (game.gameTime - clockAt) / 1000)) || 0;
        clockAt = game.gameTime;
      }
      const dark = { storm: 1, rain: 0.6, fog: 0.5, snow: 0.35 }[W.weather] || 0;
      local.uDark.value += (dark - local.uDark.value) * (1 - Math.exp(-dt * 1.6));
      const gdt = this.last === undefined || this.game !== game ? dt * 1000 : Math.max(0, game.gameTime - this.last);
      local.uLeafA.value.fromArray(LEAF[W.turn.from] || LEAF[2]);
      local.uLeafB.value.fromArray(LEAF[W.turn.to] || LEAF[2]);
      if (towerLook === '3d') for (const t of game.towers) this.tower(t, game, time, dt, gdt);
      if (towerLook === '3d' && game === W.game && W.feel) for (const q of W.feel.leaps) this.leap(q);
      if (game === W.game) {
        this.game = game;
        this.last = game.gameTime;
      }
      for (const p of LIVE) {
        if (!p.mesh) continue;
        p.mesh.visible = p.n > 0;
        p.mesh.count = p.n;
        if (p.n) {
          p.mesh.instanceMatrix.needsUpdate = true;
          p.mesh.instanceColor.needsUpdate = true;
        }
      }
      this.warm(game);
    },
    // Builds the models the player may buy next ahead of time, a little with every picture, so an upgrade never hitches.
    warm(game) {
      if (game !== W.game || W.again) return;
      this.tick = (this.tick || 0) + 1;
      if (W.making) return; // a foe is being built just now
      if (ahead) {
        const end = performance.now() + 1.2;
        W.making = true; // packing waits for the next picture
        try {
          do if (ahead.work.next().done) ahead = null;
          while (ahead && performance.now() < end);
        } catch (e) {
          const { plan } = ahead;
          ahead = null;
          if (plan[2]) fused.set(fuseKey(plan[0], plan[2]), { solid: null, ice: null, at: [], seen: clock });
          else safeModel(...plan);
        }
        return;
      }
      if (this.tick % 60 === 0) sweep(game);
      if (this.tick % 10 === 0) this.next(game);
    },
    // What to build next: first for the tower whose panel is open, then for the others.
    next(game) {
      const want = (key, nodes) => {
        const k = keyOf(key, nodes);
        if (cache.has(k)) return false;
        const type = typeOf(key);
        ahead = {
          key: k,
          plan: [key, nodes],
          work: modelWork(
            k,
            type,
            NODES.filter((id) => nodes.includes(id)),
          ),
        };
        return true;
      };
      const a = game.selTower;
      if (a && game.towers.includes(a)) {
        for (const id of availableNodes(a)) if (want(a.key, a.nodes.concat([id]))) return;
        const m = cache.get(keyOf(a.key, a.nodes));
        if (m && m.has('R') && game.canMerge)
          for (const b of game.towers) {
            if (!game.canMerge(a, b)) continue;
            const k = fuseKey(m, b.key);
            if (fused.has(k)) fused.get(k).seen = clock;
            else {
              ahead = { key: k, plan: [m, null, b.key], work: fusionWork(k, m, b.key) };
              return;
            }
          }
      }
      for (const t of game.towers) for (const id of availableNodes(t)) if (want(t.key, t.nodes.concat([id]))) return;
      for (const k of TOWER_ORDER) if (want(k, NONE)) return;
    },
    // Everything of one model except its body; rise grows it out of the tower's top.
    top(m, rise) {
      if (rise <= 0.02) return;
      X.keep.copy(foot);
      if (rise !== 1) {
        X.m2.makeScale(rise, rise, rise);
        X.m2.setPosition(0, m.h * 0.75 * (1 - rise), 0);
        foot.multiply(X.m2);
      }
      base.copy(foot);
      pose(m);
      base.copy(foot);
      for (const [x, y, z, s, c] of m.flags || []) put(P.flag, x, y, z, -0.42, 0, s, ...c);
      for (const [c, x, y, z, ry, s] of m.hang || []) put(P.hang[c], x, y, z, ry, 0, s);
      foot.copy(X.keep);
      base.copy(foot);
    },
    tower(t, game, time, dt, gdt) {
      let st = state.get(t);
      if (!st)
        state.set(
          t,
          (st = {
            yaw: t.aim,
            idle: 0,
            n: -1,
            model: null,
            old: null,
            up: 9,
            age: game.gameTime - (t.born || 0) > 1500 ? 9 : 0,
            fz: t.merge ? 1 : 0,
            met: 0,
            since: 1e6,
            last: 0,
            seed: W.hash2(t.x * 7.1, t.y * 3.7) * TAU,
            t: time,
            off: 0,
            shots: 0,
            buff: t.buffs ? 1 : 0,
            rank: t.rank || 0,
            rk: 9,
            grand: 9,
          }),
        );
      if (st.n !== t.nodes.length) {
        if (st.n >= 0) {
          st.old = st.model;
          st.up = 0;
          if (t.nodes.length > st.n && String(t.nodes[t.nodes.length - 1])[1] === '4') {
            st.grand = 0;
          }
        }
        st.n = t.nodes.length;
        st.model = safeModel(t.key, t.nodes);
      }
      if (st.model.gone) st.model = safeModel(t.key, t.nodes);
      if (st.old && st.old.gone) st.old = null; // released while this tower was away
      const m = st.model,
        mute = !t.carried && !(t.homeUntil > game.gameTime) && (t.flooded || t.silencedUntil > game.gameTime) ? 1 : 0;
      st.off += (mute - st.off) * (1 - Math.exp(-dt * (mute ? 6 : 4)));
      if (st.off < 0.01) st.off = 0;
      else if (st.off > 0.99) st.off = 1;
      st.t += dt * (1 - st.off);
      let d = (t.aim - st.yaw) % TAU;
      if (d > Math.PI) d -= TAU;
      else if (d < -Math.PI) d += TAU;
      st.yaw += d * (1 - Math.exp(-dt * 13));
      st.idle += ((t.cool > 0 ? 0 : 1) - st.idle) * (1 - Math.exp(-dt * (t.cool > 0 ? 14 : 1.3))); // up in a moment, slow to relax
      if (t.recoil > st.last + 0.05) {
        st.since = 0;
        st.shots++;
      } else st.since += gdt;
      st.last = t.recoil || 0;
      st.age += dt;
      st.up += dt;
      if (t.merge) {
        st.met += dt; // the second tower has to arrive first (feel.leaps)
        if (st.met > 0.5) st.fz = Math.min(1, st.fz + dt / 0.45);
      }
      const load = t.cool > 0 && t.eff ? clamp01(1 - t.cool / t.eff.cooldown) : 1,
        stiff = st.since < 1200 ? kick(st.since) : 0;
      S.off = st.off;
      S.shots = st.shots - 1;
      S.count = t.shotCount || 0;
      S.heat = clamp01((t.heat || 0) / ((t.eff && t.eff.stoke && t.eff.stoke.max) || 1));
      S.time = st.t + st.seed;
      S.seed = st.seed;
      S.since = st.since;
      S.kick = stiff;
      S.flash = Math.exp(-st.since / 110);
      S.draw = load;
      S.ant = t.cool > 0 ? clamp01((load - 0.72) / 0.28) : 0;
      S.idle = st.idle;
      S.yaw = st.yaw + Math.sin(st.t * 0.45 + st.seed) * 0.22 * st.idle;
      S.el = t.merge ? t.merge.key : null;
      S.fuse = t.merge && st.fz > 0.4 ? FUSE[t.merge.key] : 0;
      if (st.grand < 9) st.grand += dt;
      const big = st.grand < CROWN,
        land = W.feel ? W.feel.CROWNED : 0.7,
        q0 = big ? clamp01((st.grand - DROP) / (land - DROP)) : 1,
        lift = FALL * (1 - q0 * q0),
        b = clamp01(st.age / BUILD),
        u = big ? (st.grand < DROP ? 0 : 1) : clamp01(st.up / RAISE);
      S.grow = Math.min(b, u);
      W.pos(t.x, t.y, 0, X.p); // a heavy shot squeezes the tower a little
      const q = t.key === 'cannon' ? 0.022 : 0.008;
      const F = game === W.game && W.feel ? W.feel.read(t) : CALM, // a landing, a neighbour's landing, a cheer (feel.js)
        size = game === W.game ? TDSettings.get('towerSize') : 1, // in the bar and in panels it stays as it is
        wide = size * (1 + q * stiff + 0.5 * F.sq);
      S.cheer = F.cheer;
      S.duck = F.duck;
      X.p.y += F.up;
      const H = game === W.game && W.carried ? W.carried(t, game, X.p, X.q.identity()) : 1; // on a hauler's shoulders (surprises3d.js)
      foot.compose(X.p, X.q, X.s.set(wide * H, size * H * (1 - q * 1.3 * stiff - F.sq), wide * H));
      base.copy(foot);
      // Ground first, then the body, which is assembled piece by piece when built or upgraded.
      const own = { frost: 1, fire: 2, lightning: 3, thorn: 6, beacon: 7 }[m.type],
        gr = 25 + 1.6 * m.L,
        on = H < 1 ? 0 : ss(0.4, 1, b);
      if (own)
        put(
          P.ground,
          0,
          0.8,
          0,
          0,
          0,
          gr,
          (0.7 + 0.1 * m.L) * on * (1 + 0.6 * S.flash) * (1 - 0.85 * S.off),
          own,
          st.seed / TAU,
        );
      if (t.merge && (FUSE[t.merge.key] < 4 || FUSE[t.merge.key] === 6))
        put(P.ground, 0, 1, 0, 0, 0, gr + 1, 0.95 * st.fz, FUSE[t.merge.key], st.seed / TAU);
      if (Math.min(b, u) < 1 || lift) m.body.odd = true; // its pieces are still flying in
      foot.elements[13] += lift;
      base.copy(foot);
      if (u > 0 || !big)
        put(
          m.body,
          0,
          0,
          0,
          0,
          0,
          1,
          Math.min(b, u),
          S.off ? -S.off : S.flash * ({ fire: 0.6, lightning: 0.6, beacon: 0.4, thorn: 0.3 }[m.type] || 0),
          S.fuse,
        );
      // Snow on the tops, leaves or flowers round the foot: both follow the front of a new season.
      const tn = W.turn,
        sv = tn.uni.uTurnSnow.value,
        moving = tn.stage !== 'still',
        both = moving && Math.min(sv.x, sv.y) < 0.05,
        snow = (both ? Math.max(sv.x, sv.y) : moving ? tn.snow(t.x, t.y) : sv.y) * on;
      if (snow > 0.05 && m.snow && u >= 1) put(m.snow, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0.25 + 0.75 * snow); // while it melts or settles, the shader sizes each lump
      foot.elements[13] -= lift;
      base.copy(foot);
      if (on > 0)
        for (let i = moving && tn.from !== tn.to ? 0 : 1; i < 2; i++) {
          const s = i ? tn.to : tn.from,
            part = s === 3 ? P.leaves : s === 1 ? P.blooms : null,
            k = !part ? 0 : !moving || tn.from === tn.to ? 1 : tn.swap(t.x, t.y, i);
          if (k > 0.01) put(part, 0, -1.4 * (1 - Math.min(1, k)), 0, st.seed, 0, on, 1, 1, 1, on * k);
        }
      if (st.old) {
        const o = big ? st.grand / DROP : u / 0.6;
        if (o < 1) ((st.old.body.odd = true), put(st.old.body, 0, 0, 0, 0, 0, 1, 1 + o, 0, S.fuse));
        if (o < 0.5) this.top(st.old, 1 - o * 2);
        if (o >= 1 && u >= 1) st.old = null;
      }
      foot.elements[13] += lift;
      this.top(
        m,
        u < 1 ? (u < 0.45 ? 0 : backOut((u - 0.45) / 0.55)) : b < 1 ? (b < 0.5 ? 0 : backOut((b - 0.5) / 0.5)) : 1,
      );
      if (t.merge && FUSE[t.merge.key] && u > 0) fusionPose(m, t.merge.key, st.fz);
      foot.elements[13] -= lift;
      base.copy(foot);
      if (b < 1) {
        const g = b < 0.62 ? Math.min(0.999, b * 2.6) : 1.0006 + (b - 0.62) / 0.38;
        put(P.scaffold, 0, 0, 0, 0, 0, 1, Math.min(2, g), 0, 0, m.h / 52);
      }
      if (st.age < 1.15) this.dust(st.age / 1.15, 21);
      if (big) {
        if (st.grand > land) this.dust((st.grand - land) / 0.7, 26);
      } else if (st.up < 1.1) {
        this.dust(st.up / 1.1, 19);
        this.rise(st.up / 0.95, m);
      }
      if (t.merge && st.fz < 1) this.rise(st.fz, m);
      // States: silence, a beacon's help, rank, and the moment of a mastery.
      const help = t.buffs && (!Array.isArray(t.buffs) || t.buffs.length) ? 1 : 0;
      st.buff += (help - st.buff) * (1 - Math.exp(-dt * 3));
      if (st.buff > 0.02) blessed(t, m, st.buff * (1 - S.off) * on, time);
      const rank = Math.min(3, t.rank | 0);
      if (rank !== st.rank) {
        st.rk = rank > st.rank ? 0 : 9;
        st.rank = rank;
      }
      st.rk += dt;
      if (rank > 0 && on > 0.9) {
        ranked(m, rank, st.rk < 0.5 ? backOut(st.rk / 0.5) : 1);
        if (st.rk < 1.2) this.rise(st.rk / 1.2, m);
      }
      if (big && st.grand > land) crown(m, clamp01((st.grand - land) / (CROWN - land)));
      // The Champion wears a gold crown, except while the seal of a silenced tower hangs there.
      if (game.champion === t && on > 0.9 && !(st.off > 0.1)) {
        base.copy(foot);
        put(
          P.crown,
          0,
          crownY(m, t.merge && FUSE[t.merge.key] ? t.merge.key : '') + 5 + 1.5 * Math.sin(time * 2),
          0,
          time * 0.8,
          0,
          8,
          1,
          0.1,
          0,
        );
      }
      if (st.off > 0) hexed(m, st.off, time);
      if (m.lamp && game === W.game)
        W.light(t.x * W.U, m.h * size, t.y * W.U, m.lamp[0], m.lamp[1] * on * (1 - S.off) * (1 + 0.8 * S.flash), 150);
      S.off = S.cheer = S.duck = 0;
    },
    // The second tower of a fusion jumps into the first: an arc, two turns, smaller and smaller.
    leap({ a, b, u }) {
      const st = state.get(b),
        m = st && st.model,
        to = state.get(a);
      if (!m || m.gone || !to || !to.model) return;
      Object.assign(S, IDLE);
      S.grow = 1;
      const k = u * u * (3 - 2 * u),
        s = TDSettings.get('towerSize') * (1 - 0.8 * k * k);
      W.pos(lerp(b.x, a.x, k), lerp(b.y, a.y, k), 0, X.p);
      X.p.y += 62 * Math.sin(u * Math.PI) + to.model.h * 0.55 * k;
      foot.compose(X.p, X.q.setFromEuler(X.e.set(0, k * TAU, 0)), X.s.set(s, s * (1 + 0.2 * Math.sin(u * Math.PI)), s));
      base.copy(foot);
      m.body.odd = true;
      put(m.body, 0, 0, 0, 0, 0, 1, 1, 0, 0);
      this.top(m, 1);
    },
    dust(u, r) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU + W.hash2(i, 2),
          v = clamp01(u * 1.25 - W.hash2(i, 6) * 0.25);
        if (v > 0 && v < 1)
          put(
            P.smoke,
            Math.cos(a) * r * (0.7 + 0.5 * easeOut(v)),
            3 + 9 * v,
            Math.sin(a) * r * (0.7 + 0.5 * easeOut(v)),
            0,
            0,
            5 + 8 * v,
            0.62 * (1 - v),
            1,
          );
      }
    },
    // A spiral of gold sparks that climbs with the new masonry.
    rise(u, m) {
      if (u >= 1) return;
      const top = m.h + 14;
      for (let i = 0; i < 26; i++) {
        const v = u * 1.3 - i * 0.012;
        if (v < 0 || v > 1) continue;
        const a = i * 2.4 + u * 7,
          r = 19 - 5 * v;
        spark(
          Math.cos(a) * r,
          v * top + (i % 5),
          Math.sin(a) * r,
          0.9 * Math.sin(v * Math.PI) + 0.1,
          2,
          1.1,
          0.25,
          a,
          1.8 * Math.sin(v * Math.PI) + 0.1,
        );
      }
      halo(0, u * top, 0, 30, C.cannon, 0.12 * Math.sin(u * Math.PI));
    },
  });

  // Screen point (logical px) where a tower's shot leaves it.
  W.muzzle = (t) => {
    const st = state.get(t),
      m = st && st.model,
      yaw = st ? st.yaw : t.aim,
      size = TDSettings.get('towerSize'),
      reach = size * (m ? m.reach || 0 : t.key === 'archer' ? 14 : t.key === 'cannon' ? 19 : 0);
    const p = proj(t.x + (Math.cos(yaw) * reach) / W.U, t.y + (Math.sin(yaw) * reach) / W.U);
    return { sx: p.sx, sy: p.sy - 0.866 * ((m ? m.h : 42) * size + W.heightAt(t.x, t.y)) };
  };
  // Height of the top of a tower's silhouette, for framing previews.
  W.crownHeight = (type, nodes = [], el = '') => crownY(safeModel(type, nodes), el);
  W.towerHeight = (type, nodes = []) => headTop(safeModel(type, nodes));
  function headTop(m) {
    return (
      m.h +
      (m.top !== undefined
        ? m.top
        : {
            archer: m.gun ? 24 : m.has('B3') ? 26 : 14,
            cannon: m.has('A2') ? 16 : 8,
            frost: m.has('B3') ? 22 : m.size + 2,
            fire: m.has('A2') ? 26 : 18,
            lightning: m.cloud ? 32 : m.hoop ? 18 : 8,
          }[m.type] || 14)
    );
  }
  // A still model of a tower as its own group (previews). It shares geometry with the map.
  W.towerModel = (type, nodes = []) => {
    const m = safeModel(type, nodes),
      mark = LIVE.map((p) => p.n),
      g = new T.Group();
    foot.identity();
    base.identity();
    Object.assign(S, IDLE);
    put(m.body, 0, 0, 0, 0, 0, 1, 1, 0, 0);
    pose(m);
    base.identity();
    for (const [x, y, z, s, c] of m.flags || []) put(P.flag, x, y, z, -0.42, 0, s, ...c);
    for (const [c, x, y, z, ry, s] of m.hang || []) put(P.hang[c], x, y, z, ry, 0, s);
    LIVE.forEach((p, i) => {
      const a = mark[i] || 0,
        n = p.n - a;
      if (n <= 0) return;
      const im = meshFor(p, n);
      im.instanceMatrix.array.set(p.mesh.instanceMatrix.array.subarray(a * 16, p.n * 16));
      im.instanceColor.array.set(p.mesh.instanceColor.array.subarray(a * 3, p.n * 3));
      g.add(im);
      p.n = a;
    });
    return g;
  };
})();
