// World 3D: leaves out what cannot be seen. The camera never turns, so a model that stands still always shows it the same
// side: of the keep's triangles about a fifth can ever be seen. W.trim(mesh) finds those once, on the processor, a millisecond
// or two a frame, and sorts the mesh's index: first what only the sun's shadow map needs, then what both need, then what only
// the view needs, then the rest. Each pass draws its own stretch of that list, so the picture stays the same at every zoom.
// Other cameras (the sea's mirror, portraits) still draw everything.
'use strict';

(() => {
  const W = globalThis.W3;
  if (!W) return;
  const CAM = [Math.SQRT1_2 * Math.sqrt(0.75), 0.5, Math.SQRT1_2 * Math.sqrt(0.75)]; // towards the camera, see CAM_DIR in core.js
  const SUNS = []; // the corners of the sun's way, a little wider than stepSun in core.js
  for (const e of [18, 40])
    for (const a of [-9, 0, 9]) {
      const el = (e * Math.PI) / 180,
        az = Math.atan2(0.58, -0.62) + (a * Math.PI) / 180;
      SUNS.push([Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)]);
    }

  // Sorts triangles. P: corner positions, I: index, m: the mesh's rotation and scale, three columns. o: { both: drawn from both
  // sides; soft: how far (world units) a shader may move a corner; at: [x, y, z] of the mesh; under: [{ P, I, m, at }] other
  // still things in front; ghost: hides nothing itself; most: pixels of the depth picture }.
  // Returns { index, sun: [start, count], eye: [start, count] }. A generator: it yields every few thousand triangles.
  function* sort(P, I, m, o = {}) {
    const n = I.length / 3,
      soft = o.soft || 0,
      all = !!(o.both || soft),
      H = Math.SQRT1_2;
    const project = (Q, k, t) => {
      // x to the right, y up, z towards the camera
      const S = new Float32Array(Q.length);
      for (let i = 0; i < Q.length; i += 3) {
        const x = Q[i],
          y = Q[i + 1],
          z = Q[i + 2],
          X = k[0] * x + k[3] * y + k[6] * z + t[0],
          Y = k[1] * x + k[4] * y + k[7] * z + t[1],
          Z = k[2] * x + k[5] * y + k[8] * z + t[2];
        S[i] = (X - Z) * H;
        S[i + 1] = Y * Math.sqrt(0.75) - (X + Z) * H * 0.5;
        S[i + 2] = X * CAM[0] + Y * CAM[1] + Z * CAM[2];
      }
      return S;
    };
    const S = project(P, m, o.at || [0, 0, 0]);
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    for (let i = 0; i < I.length; i++) {
      const q = I[i] * 3;
      x0 = Math.min(x0, S[q]);
      x1 = Math.max(x1, S[q]);
      y0 = Math.min(y0, S[q + 1]);
      y1 = Math.max(y1, S[q + 1]);
    }
    const k = Math.min(4, Math.sqrt((o.most || 3e6) / Math.max(1, (x1 - x0) * (y1 - y0)))),
      w = Math.ceil((x1 - x0) * k) + 5,
      h = Math.ceil((y1 - y0) * k) + 5,
      D = new Float32Array(w * h).fill(-1e9);
    yield;
    // Calls fn(pixel, depth) for every pixel centre inside the triangle a, b, c (places in S) until fn returns true.
    const cover = (S, a, b, c, fn) => {
      const ax = (S[a] - x0) * k + 2,
        ay = (S[a + 1] - y0) * k + 2,
        bx = (S[b] - x0) * k + 2,
        by = (S[b + 1] - y0) * k + 2,
        cx = (S[c] - x0) * k + 2,
        cy = (S[c + 1] - y0) * k + 2,
        A = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(A) < 1e-9) return false;
      const l = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
        r = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)),
        e = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)); y <= e; y++)
        for (let x = l; x <= r; x++) {
          const px = x + 0.5,
            py = y + 0.5,
            u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / A,
            v = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / A,
            t = 1 - u - v;
          if (u >= 0 && v >= 0 && t >= 0 && fn(y * w + x, u * S[a + 2] + v * S[b + 2] + t * S[c + 2])) return true;
        }
      return false;
    };
    const flip =
      m[0] * (m[4] * m[8] - m[5] * m[7]) - m[3] * (m[1] * m[8] - m[2] * m[7]) + m[6] * (m[1] * m[5] - m[2] * m[4]) < 0
        ? -1
        : 1; // a mirrored mesh turns its corners the other way round
    const area = (S, a, b, c) => (S[b] - S[a]) * (S[c + 1] - S[a + 1]) - (S[c] - S[a]) * (S[b + 1] - S[a + 1]);
    const near = (p, z) => {
      if (z > D[p]) D[p] = z;
      return false;
    };
    for (const u of o.under || []) {
      const Q = project(u.P, u.m, u.at);
      for (let i = 0; i < u.I.length; i += 3) {
        if (i % 6000 === 0) yield;
        const a = u.I[i] * 3,
          b = u.I[i + 1] * 3,
          c = u.I[i + 2] * 3;
        if (area(Q, a, b, c) > 0) cover(Q, a, b, c, near);
      }
    }
    if (!o.ghost)
      for (let i = 0; i < n; i++) {
        if (i % 2000 === 0) yield;
        const a = I[i * 3] * 3,
          b = I[i * 3 + 1] * 3,
          c = I[i * 3 + 2] * 3;
        if (all || area(S, a, b, c) * flip > 0) cover(S, a, b, c, near);
      }
    // Seen: a pixel inside the triangle is free, or a corner stands in front of the farthest pixel round it. The second test
    // keeps what is smaller than a pixel here but shows from close by.
    const eps = 0.6 + soft,
      known = new Uint8Array(P.length / 3); // 0 not looked at, 1 seen, 2 hidden
    const corner = (q) => {
      if (known[q / 3]) return known[q / 3] === 1;
      const x = Math.floor((S[q] - x0) * k + 2),
        y = Math.floor((S[q + 1] - y0) * k + 2);
      let far = 1e9;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++)
          far = Math.min(far, D[Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))]);
      const seen = S[q + 2] >= far - eps;
      known[q / 3] = seen ? 1 : 2;
      return seen;
    };
    const lists = [[], [], [], []],
      free = (p, z) => z >= D[p] - eps;
    for (let i = 0; i < n; i++) {
      if (i % 2000 === 0) yield;
      const ia = I[i * 3],
        ib = I[i * 3 + 1],
        ic = I[i * 3 + 2],
        a = ia * 3,
        b = ib * 3,
        c = ic * 3;
      const eye =
        (all || area(S, a, b, c) * flip > 0) && (corner(a) || corner(b) || corner(c) || cover(S, a, b, c, free));
      let sun = all;
      if (!sun) {
        // the shadow map is drawn from the sides that face away from the sun
        const ux = P[b] - P[a],
          uy = P[b + 1] - P[a + 1],
          uz = P[b + 2] - P[a + 2],
          vx = P[c] - P[a],
          vy = P[c + 1] - P[a + 1],
          vz = P[c + 2] - P[a + 2];
        const Ux = m[0] * ux + m[3] * uy + m[6] * uz,
          Uy = m[1] * ux + m[4] * uy + m[7] * uz,
          Uz = m[2] * ux + m[5] * uy + m[8] * uz,
          Vx = m[0] * vx + m[3] * vy + m[6] * vz,
          Vy = m[1] * vx + m[4] * vy + m[7] * vz,
          Vz = m[2] * vx + m[5] * vy + m[8] * vz;
        const nx = (Uy * Vz - Uz * Vy) * flip,
          ny = (Uz * Vx - Ux * Vz) * flip,
          nz = (Ux * Vy - Uy * Vx) * flip,
          l = Math.hypot(nx, ny, nz) * 0.03;
        for (const s of SUNS)
          if (nx * s[0] + ny * s[1] + nz * s[2] <= l) {
            sun = true;
            break;
          }
      }
      lists[sun ? (eye ? 1 : 0) : eye ? 2 : 3].push(ia, ib, ic);
    }
    const index = new I.constructor(I.length),
      start = [];
    let z = 0;
    for (const l of lists) {
      start.push(z);
      index.set(l, z);
      z += l.length;
    }
    return { index, sun: [0, start[2]], eye: [start[1], start[3] - start[1]] };
  }

  // W.trim(mesh, o): o as above, plus o.when: false means draw everything just now (a tower that is being built, a keep that
  // falls); o.under: meshes; o.points(geometry): where the corners stand, when a shader builds them. Two meshes that stand at different angles must not share a geometry; see W.twin.
  const line = [],
    known = new Map(),
    done = new WeakMap();
  let job = null,
    look = 0; // done: geometry -> its last result
  const COLS = [0, 1, 2, 4, 5, 6, 8, 9, 10],
    ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const turnOf = (mesh) => {
    if (mesh.isInstancedMesh) return ONE;
    const e = mesh.matrixWorld.elements,
      k = Math.hypot(e[0], e[1], e[2]) || 1;
    return COLS.map((i) => e[i] / k);
  }; // instances: upright and unturned
  const alike = (a, b) => {
    for (let i = 0; i < 9; i++) if (Math.abs(a[i] - b[i]) > 0.01) return false;
    return true;
  };
  const placeOf = (mesh) => {
    const e = mesh.matrixWorld.elements;
    return mesh.isInstancedMesh ? { m: ONE, at: [0, 0, 0] } : { m: COLS.map((i) => e[i]), at: [e[12], e[13], e[14]] };
  };
  const resultOf = (mesh) => {
    const r = done.get(mesh.geometry);
    return r && mesh.geometry.index === r.at && alike(r.turn, turnOf(mesh)) ? r : null;
  };
  const count = () => {
    let k = 0;
    for (const mesh of known.keys()) {
      const r = done.get(mesh.geometry);
      if (r) k += ((r.at.count - r.eye[1]) / 3) * (mesh.isInstancedMesh ? mesh.count : 1);
    }
    return k;
  };
  W.trim = (mesh, o = {}) => {
    known.set(mesh, o);
    if (!resultOf(mesh)) line.push(mesh);
    const draw = (part) => {
        const r = !W.noTrim && (!o.when || o.when()) && resultOf(mesh);
        if (r) mesh.geometry.setDrawRange(r[part][0], r[part][1]);
      },
      full = () => mesh.geometry.setDrawRange(0, Infinity);
    mesh.onBeforeRender = (R, scene, cam) => {
      if (cam === W.camera) draw('eye');
    };
    mesh.onBeforeShadow = () => draw('sun');
    mesh.onAfterRender = mesh.onAfterShadow = full;
  };
  W.untrim = (mesh) => {
    known.delete(mesh);
  };
  // The same model as its own geometry: the corners are shared, the order of the triangles is not.
  W.twin = (geo) => {
    const g = new W.T.BufferGeometry();
    for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    if (geo.index) g.setIndex(geo.index);
    Object.assign(g.userData, geo.userData);
    return g;
  };
  const pointsOf = (g) => {
    const a = g.attributes.position;
    if (!a.isInterleavedBufferAttribute && a.itemSize === 3 && !a.normalized) return a.array;
    const p = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      p[i * 3] = a.getX(i);
      p[i * 3 + 1] = a.getY(i);
      p[i * 3 + 2] = a.getZ(i);
    }
    return p;
  };
  function* work(mesh, o) {
    const g = mesh.geometry;
    W.pack(g);
    yield;
    const at = g.index;
    if (!at) return;
    const turn = turnOf(mesh),
      under = (o.under || [])
        .filter((u) => u.geometry.index)
        .map((u) => ({
          P: pointsOf(u.geometry),
          I:
            u.geometry.drawRange.count === Infinity
              ? u.geometry.index.array
              : u.geometry.index.array.slice(0, u.geometry.drawRange.count),
          ...placeOf(u),
        }));
    const r = yield* sort((o.points || pointsOf)(g), at.array, placeOf(mesh).m, {
      ...o,
      at: placeOf(mesh).at,
      both: o.both || mesh.material.side === W.T.DoubleSide,
      under,
    });
    if (mesh.geometry !== g || g.index !== at) return; // it changed meanwhile: the next look finds it again
    const ix = new W.T.BufferAttribute(r.index, 1);
    g.setIndex(ix);
    done.set(g, { at: ix, turn, eye: r.eye, sun: r.sun });
  }
  // A little of the work, once a frame. What was turned or got another shape goes back in line.
  W.trimStep = (ms) => {
    const end = performance.now() + ms;
    if (!job && !line.length && (look = (look + 1) % 40) === 0) {
      for (const mesh of known.keys())
        if (!mesh.parent) known.delete(mesh);
        else if (!resultOf(mesh) && !(mesh.isInstancedMesh && !mesh.count)) line.push(mesh);
      W.stats.trimmed = Math.round(count());
    }
    do {
      if (!job) {
        const mesh = line.shift();
        if (!mesh) return;
        if (!known.has(mesh) || !mesh.parent || resultOf(mesh)) continue;
        job = work(mesh, known.get(mesh));
      }
      if (job.next().done) job = null;
    } while (performance.now() < end);
  };
  W.trimSort = sort;
})();
