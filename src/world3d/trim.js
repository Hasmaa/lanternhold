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

  // The depth picture of a sort, up to 12 MB: kept for the next one, so that forty models do not leave half a gigabyte behind.
  let idle = null;
  const paper = (n) => {
    const a = idle && idle.length >= n ? idle : new Float32Array(n);
    idle = null; // two sorts at once never share it
    return a.fill(-1e9, 0, n);
  };
  // Sorts triangles. P: corner positions, I: index, m: the mesh's rotation and scale, three columns. o: { both: drawn from both
  // sides; soft: how far (world units) a shader may move a corner; at: [x, y, z] of the mesh; under: [{ P, I, m, at }] other
  // still things in front; ghost: hides nothing itself; most: pixels of the depth picture }.
  // Returns { index, sun: [start, count], eye: [start, count] }. A generator: it yields every few thousand triangles.
  function* sort(P, I, m, o = {}) {
    const n = I.length / 3,
      soft = o.soft || 0,
      all = !!(o.both || soft),
      H = Math.SQRT1_2;
    const project = function* (Q, k, t) {
      // x to the right, y up, z towards the camera
      const S = new Float32Array(Q.length);
      for (let i = 0; i < Q.length; i += 3) {
        if (i % 60000 === 59997) yield;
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
    const S = yield* project(P, m, o.at || [0, 0, 0]);
    yield;
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    for (let i = 0; i < I.length; i++) {
      if (i % 60000 === 59999) yield;
      const q = I[i] * 3;
      x0 = Math.min(x0, S[q]);
      x1 = Math.max(x1, S[q]);
      y0 = Math.min(y0, S[q + 1]);
      y1 = Math.max(y1, S[q + 1]);
    }
    const k = Math.min(4, Math.sqrt((o.most || 3e6) / Math.max(1, (x1 - x0) * (y1 - y0)))),
      w = Math.ceil((x1 - x0) * k) + 5,
      h = Math.ceil((y1 - y0) * k) + 5,
      D = paper(w * h);
    yield;
    let done = 0; // pixels looked at since the last rest: a few large triangles take as long as thousands of small ones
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
      done += Math.max(0, r - l + 1) * Math.max(0, e - Math.ceil(Math.min(ay, by, cy)) + 1);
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
      const Q = yield* project(u.P, u.m, u.at);
      for (let i = 0; i < u.I.length; i += 3) {
        if (i % 6000 === 0 || done > 50000) {
          done = 0;
          yield;
        }
        const a = u.I[i] * 3,
          b = u.I[i + 1] * 3,
          c = u.I[i + 2] * 3;
        if (area(Q, a, b, c) > 0) cover(Q, a, b, c, near);
      }
    }
    if (!o.ghost)
      for (let i = 0; i < n; i++) {
        if (i % 2000 === 0 || done > 50000) {
          done = 0;
          yield;
        }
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
    const kind = new Uint8Array(n), // of each triangle: 0 sun only, 1 both, 2 eye only, 3 neither
      many = [0, 0, 0, 0],
      free = (p, z) => z >= D[p] - eps;
    for (let i = 0; i < n; i++) {
      if (i % 2000 === 0 || done > 50000) {
        done = 0;
        yield;
      }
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
      many[(kind[i] = sun ? (eye ? 1 : 0) : eye ? 2 : 3)] += 3;
    }
    if (!idle || idle.length < D.length) idle = D;
    const index = new I.constructor(I.length),
      start = [0, many[0], many[0] + many[1], many[0] + many[1] + many[2]],
      to = start.slice();
    for (let i = 0; i < n; i++) {
      const q = kind[i];
      index[to[q]++] = I[i * 3];
      index[to[q]++] = I[i * 3 + 1];
      index[to[q]++] = I[i * 3 + 2];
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
    yield* W.packWork(g);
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
  // A rough copy of a packed model for the water's mirror image, where a corner more is no larger than a pixel and waves
  // bend and blur it all: corners that share a cell of ROUGH units, look the same way and belong to the same part become one,
  // and triangles that lost their area go. What glows stays whole: small lights are what one sees in water. Only the list of triangles is new; the corners themselves are shared.
  const ROUGH = 1.2;
  function* roughen(g, size = ROUGH) {
    const A = g.attributes,
      P = A.position,
      N = A.normal,
      C = A.color,
      S = A.aSurf,
      J = A.aJoint,
      Q = A.aPiece,
      I = g.index.array,
      n = P.count,
      ids = new Map(), // cell -> its first corner; the others follow in `next`
      next = new Int32Array(n).fill(-1),
      look = new Float64Array(n), // which way a corner looks, its colour and its part, as one number
      cell = new Float64Array(n), // the cell of a corner
      as = new Uint32Array(n), // the corner that stands for it
      out = n > 65535 ? new Uint32Array(I.length) : new Uint16Array(I.length);
    let m = 0;
    for (let i = 0; i < n; i++) {
      if (i % 3000 === 2999) yield;
      if (S && S.getZ(i) > 0.2) {
        cell[i] = -1 - i;
        as[i] = i;
        continue;
      }
      const x = Math.round(P.getX(i) / size) + 4096,
        y = Math.round(P.getY(i) / size) + 4096,
        z = Math.round(P.getZ(i) / size) + 4096;
      cell[i] = (x * 8192 + y) * 8192 + z;
      let k = J ? J.getX(i) : 0;
      if (N) {
        const a = N.getX(i),
          b = N.getY(i),
          c = N.getZ(i),
          u = Math.abs(a),
          v = Math.abs(b),
          w = Math.abs(c);
        k = k * 6 + (u > v && u > w ? (a > 0 ? 0 : 1) : v > w ? (b > 0 ? 2 : 3) : c > 0 ? 4 : 5);
      }
      if (C) k = ((k * 4 + Math.round(C.getX(i) * 3)) * 4 + Math.round(C.getY(i) * 3)) * 4 + Math.round(C.getZ(i) * 3);
      if (Q)
        k =
          k * 512 +
          ((Math.round(Q.getX(i) * 3) * 7 + Math.round(Q.getY(i) * 3) * 31 + Math.round(Q.getZ(i) * 3) * 3) & 511);
      look[i] = k;
      let q = ids.get(cell[i]);
      if (q === undefined) {
        ids.set(cell[i], i);
        q = i;
      } else {
        while (look[q] !== k && next[q] >= 0) q = next[q];
        if (look[q] !== k) q = next[q] = i;
      }
      as[i] = q;
    }
    for (let i = 0; i < I.length; i += 3) {
      if (i % 9000 === 8997) yield;
      const a = I[i],
        b = I[i + 1],
        c = I[i + 2];
      if (cell[a] !== cell[b] && cell[b] !== cell[c] && cell[a] !== cell[c]) {
        out[m++] = as[a];
        out[m++] = as[b];
        out[m++] = as[c];
      }
    }
    return out.slice(0, m);
  }
  W.roughen = roughen;
  const rough = new WeakMap(), // model -> { of: its index then, geo }
    wants = [];
  let rub = null;
  // The rough copy, or null while there is none yet: it is made a little at a time (trimStep).
  W.roughOf = (g) => {
    const ix = g.index;
    if (!ix || ix.count < 1500 || ix.usage !== W.T.StaticDrawUsage) return null;
    let r = rough.get(g);
    const at = g.attributes.position;
    if (!r || r.of !== ix.array.length || r.at !== at || r.version !== at.version) {
      rough.set(g, (r = { of: ix.array.length, at, version: at.version, geo: null }));
      wants.push(g);
    }
    if (r.geo)
      for (const k in g.attributes) if (r.geo.attributes[k] !== g.attributes[k]) r.geo.setAttribute(k, g.attributes[k]);
    return r.geo;
  };
  function* rubDown(g) {
    const r = rough.get(g),
      ix = yield* roughen(g);
    if (r !== rough.get(g) || ix.length > r.of * 0.8) return;
    r.geo = W.twin(g);
    r.geo.setIndex(new W.T.BufferAttribute(ix, 1));
    g.addEventListener('dispose', () => r.geo.dispose());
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
        if (!mesh) {
          if (!rub && wants.length) rub = rubDown(wants.pop());
          if (!rub) return;
          if (rub.next().done) rub = null;
          continue;
        }
        if (!known.has(mesh) || !mesh.parent || resultOf(mesh)) continue;
        job = work(mesh, known.get(mesh));
      }
      if (job.next().done) job = null;
    } while (performance.now() < end);
  };
  W.trimSort = sort;

  // What water mirrors. The mirror image (drawMirror in terrain.js) is seen only through the sea, the ponds and, while it is
  // wet, the road: a tower in the middle of the lawn stands in it for nobody. All places are those of that image, in world
  // units: sx to the right, sy up. A grid says where its pixels are looked up; whatever does not come near one is left out.
  const CELL = 16,
    H = Math.SQRT1_2,
    UP = Math.sqrt(0.75),
    DOWN = H * 0.5,
    WIDE = 36, // how far waves and blur bend the lookup, sideways and upright
    TALL = 56,
    seenAs = (x, y, z, o) => {
      const Y = 2 * W.SEA - y;
      o[0] = (x - z) * H;
      o[1] = Y * UP - (x + z) * DOWN;
      return o;
    };
  // wet(x, z, y): is there water of the height y at this place (world units)? levels: the heights to ask for.
  // The board is lx by lz; everything outside the grid counts as water.
  W.mirrorGrid = (lx, lz, levels, wet) => {
    const x0 = -lz * H - 200,
      y0 = Math.min(...levels.map((y) => seenAs(lx, y, lz, [])[1])) - 100,
      w = Math.ceil((lx * H + 200 - x0) / CELL),
      h = Math.ceil((Math.max(...levels.map((y) => seenAs(0, y, 0, [])[1])) + 100 - y0) / CELL),
      sum = new Int32Array((w + 1) * (h + 1)); // how many wet cells lie to the lower left
    for (let j = 0; j < h; j++) {
      let row = 0;
      for (let i = 0; i < w; i++) {
        const a = (x0 + (i + 0.5) * CELL) / H; // x - z
        for (const y of levels) {
          const b = ((2 * W.SEA - y) * UP - (y0 + (j + 0.5) * CELL)) / DOWN; // x + z
          if (wet((a + b) / 2, (b - a) / 2, y)) {
            row++;
            break;
          }
        }
        sum[(j + 1) * (w + 1) + i + 1] = sum[j * (w + 1) + i + 1] + row;
      }
    }
    // Is there water in this part of the image?
    return (l, b, r, t) => {
      const i0 = Math.floor((l - x0) / CELL),
        j0 = Math.floor((b - y0) / CELL),
        i1 = Math.floor((r - x0) / CELL) + 1,
        j1 = Math.floor((t - y0) / CELL) + 1;
      if (i0 < 0 || j0 < 0 || i1 > w || j1 > h) return true;
      return sum[j1 * (w + 1) + i1] - sum[j0 * (w + 1) + i1] - sum[j1 * (w + 1) + i0] + sum[j0 * (w + 1) + i0] > 0;
    };
  };
  // Whether any copy of an instanced model shows in the image. eye: [left, bottom, right, top] of the picture there.
  const at = [0, 0];
  W.mirrorShows = (mesh, grid, eye) => {
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const { min, max } = g.boundingBox,
      M = mesh.instanceMatrix.array,
      cx = (min.x + max.x) / 2,
      cy = (min.y + max.y) / 2,
      cz = (min.z + max.z) / 2,
      hx = (max.x - min.x) / 2,
      hy = (max.y - min.y) / 2,
      hz = (max.z - min.z) / 2;
    for (let o = 0; o < mesh.count * 16; o += 16) {
      seenAs(
        M[o] * cx + M[o + 4] * cy + M[o + 8] * cz + M[o + 12],
        M[o + 1] * cx + M[o + 5] * cy + M[o + 9] * cz + M[o + 13],
        M[o + 2] * cx + M[o + 6] * cy + M[o + 10] * cz + M[o + 14],
        at,
      );
      let rx = WIDE,
        ry = TALL;
      for (let c = 0; c < 3; c++) {
        const q = o + c * 4,
          k = c ? (c > 1 ? hz : hy) : hx;
        rx += Math.abs(M[q] - M[q + 2]) * H * k;
        ry += (Math.abs(M[q + 1]) * UP + Math.abs(M[q] + M[q + 2]) * DOWN) * k;
      }
      const l = Math.max(at[0] - rx, eye[0] - WIDE),
        r = Math.min(at[0] + rx, eye[2] + WIDE),
        b = Math.max(at[1] - ry, eye[1] - TALL),
        t = Math.min(at[1] + ry, eye[3] + TALL);
      if (l < r && b < t && grid(l, b, r, t)) return true;
    }
    return false;
  };
  // The part of these places that a camera C shows with the frame M ({ left, right, bottom, top }).
  W.mirrorEye = (C, M, o) => {
    const p = C.position,
      x = (p.x - p.z) * H,
      y = p.y * UP - (p.x + p.z) * DOWN;
    o[0] = x + M.left;
    o[1] = y + M.bottom;
    o[2] = x + M.right;
    o[3] = y + M.top;
    return o;
  };
})();
