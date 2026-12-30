// World 3D: nature (see docs/WORLD3D.md). Grass, flowers, leaves, trees and hero trees, rocks, small set pieces
// (camp, woodpile, hives, ...), and animals.
//
// Every shape is built once; a rebuild only places instances. Placement comes from hash() and noise, so a map always
// looks the same. What changes in play is done in the shaders:
//   uTidy     one texel per tile, 0 wild .. 1 owned, animated. Grass blends by it, wild plants and props leave by it.
//   uTurn     the turn of a season (W.turn, terrain.js): a front crosses the island. Two sets of plants stand there
//             while it does; uSide says which one a material draws. The old one sinks as the new one rises in its place.
//   uShock    blast waves of explosions that push grass and crowns; uDump: pines that just dropped their snow.
(() => {
  let T, W, U, root, sun;
  const groups = {}; // one group per kind of rebuild
  const GEO = {},
    MATS = {};
  let SETS, STAYS; // materials by side of the season front, see plantMaterials
  const BARE_ROUGH = 0.91; // surfaces with this roughness ignore the instance tint (trunks, stems)
  const WATER_Y = -3.7;

  // ---------- geometry builder: triangles with a colour per vertex, in the layout of W.merge ----------
  const col = (hex) => {
    const c = new T.Color(hex);
    return [c.r, c.g, c.b];
  };
  const mix = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const rand = (seed) => {
    let s = (seed * 7919 + 13) >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  };

  class Build {
    constructor() {
      this.P = [];
      this.N = [];
      this.C = [];
      this.S = [];
      this.B = null;
      this.bone = [0, 0, 0, 0];
      this.F = null;
      this.solo = false;
    }
    // Plants have a second, lighter shape for the whole map in view, where a leaf is a few pixels long (userData.far, see fit):
    // the same leaves in the same places, each of one triangle instead of two. twin() starts it with everything built so far;
    // from then on both grow together, and what differs is given as split(near, far).
    twin() {
      if (!this.F) {
        const f = (this.F = new Build());
        for (const k of 'PNCS') for (const v of this[k]) f[k].push(v);
      }
      return this.F;
    }
    split(near, far) {
      const f = this.twin();
      this.solo = true;
      near(this);
      this.solo = false;
      far(f);
    }
    // One triangle. color is [r, g, b] or a function (x, y, z, ny) => [r, g, b]; n replaces the facet normal.
    // lift leans the facet normal upward (softer light, more snow).
    tri(a, b, c, color, surf, n, lift = 0) {
      if (this.F && !this.solo) this.F.tri(a, b, c, color, surf, n, lift);
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = c[0] - a[0],
        vy = c[1] - a[1],
        vz = c[2] - a[2];
      let nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-6) return;
      nx /= l;
      ny /= l;
      nz /= l;
      if (lift) {
        ny += lift;
        const q = Math.hypot(nx, ny, nz);
        nx /= q;
        ny /= q;
        nz /= q;
      }
      for (const p of [a, b, c]) {
        this.P.push(p[0], p[1], p[2]);
        if (n) this.N.push(n[0], n[1], n[2]);
        else this.N.push(nx, ny, nz);
        const k = typeof color === 'function' ? color(p[0], p[1], p[2], ny) : color,
          s = typeof surf === 'function' ? surf(p[0], p[1], p[2], ny) : surf;
        this.C.push(k[0], k[1], k[2]);
        this.S.push(s[0], s[1], s[2], s[3]);
        if (this.B) this.B.push(...this.bone);
      }
    }
    // A three.js geometry, moved by fn(point) => point.
    add(geo, color, surf, fn) {
      const g = geo.index ? geo.toNonIndexed() : geo,
        p = g.attributes.position,
        v = [];
      for (let i = 0; i < p.count; i++) {
        const q = [p.getX(i), p.getY(i), p.getZ(i)];
        v.push(fn ? fn(q) : q);
      }
      for (let i = 0; i < v.length; i += 3) this.tri(v[i], v[i + 1], v[i + 2], color, surf);
      geo.dispose();
      return this;
    }
    // Tapered limb from a to b.
    limb(a, b, r0, r1, color, surf, sides = 6, cap = false) {
      const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
        L = d.length(),
        q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()),
        v = new T.Vector3();
      return this.add(new T.CylinderGeometry(r1, r0, L, sides, 1, !cap), color, surf, (p) => {
        v.set(p[0], p[1] + L / 2, p[2]).applyQuaternion(q);
        return [v.x + a[0], v.y + a[1], v.z + a[2]];
      });
    }
    done() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.P, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(this.N, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(this.C, 3));
      g.setAttribute('aSurf', new T.Float32BufferAttribute(this.S, 4));
      if (this.B) g.setAttribute('aBone', new T.Float32BufferAttribute(this.B, 4));
      g.computeBoundingSphere();
      g.userData.keep = true;
      if (this.F) {
        const f = (g.userData.far = this.F.done());
        f.userData.near = g;
      }
      return g;
    }
  }
  const nearOf = (geo) => geo.userData.near || geo;
  const h3 = (p, s) =>
    W.hash2(Math.round(p[0] * 40) + s * 13.7, Math.round(p[1] * 40) * 1.7 + Math.round(p[2] * 40) * 57.3);
  // Small helpers for models made of simple solids.
  const PLAIN = [0.9, 0, 0, 1],
    NOSNOW = [0.9, 0, 0, 0];
  const ball = (b, c, r, color, surf = PLAIN, detail = 1) =>
    b.add(new T.IcosahedronGeometry(1, detail), color, surf, (p) => [
      c[0] + p[0] * r[0],
      c[1] + p[1] * r[1],
      c[2] + p[2] * r[2],
    ]);
  const box = (b, c, s, color, surf = PLAIN, yaw = 0, roll = 0) => {
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cr = Math.cos(roll),
      sr = Math.sin(roll);
    return b.add(new T.BoxGeometry(s[0], s[1], s[2]), color, surf, (p) => {
      const x = p[0] * cr - p[1] * sr,
        y = p[0] * sr + p[1] * cr;
      return [c[0] + x * cy + p[2] * sy, c[1] + y, c[2] - x * sy + p[2] * cy];
    });
  };
  const cyl = (b, c, r0, r1, h, color, surf = PLAIN, sides = 10) =>
    b.add(new T.CylinderGeometry(r1, r0, h, sides, 1), color, surf, (p) => [
      c[0] + p[0],
      c[1] + p[1] + h / 2,
      c[2] + p[2],
    ]);
  const lit = (hex, y0, y1, k0 = 0.62, k1 = 1.12) => {
    const c = col(hex);
    return (x, y, z, ny) =>
      mul3(c, mix(k0, k1, Math.min(1, Math.max(0, (y - y0) / (y1 - y0)))) * (0.94 + 0.12 * Math.max(0, ny || 0)));
  };
  // A length of cut timber from a to e: bark, and rings on both ends.
  function billet(b, a, e, r, moss = 0, sides = 9) {
    const d = [e[0] - a[0], e[1] - a[1], e[2] - a[2]],
      l = Math.hypot(...d),
      at = (o) => [a.map((v, i) => v - (d[i] / l) * o), e.map((v, i) => v + (d[i] / l) * o)],
      bk = col(0x7a5534),
      ms = col(0x7d9c45);
    b.limb(
      a,
      e,
      r,
      r * 0.95,
      (x, y, z, ny) =>
        moss && ny > 0.55 && W.noise(x * 0.35 + 3, z * 0.5) > 1 - moss
          ? mul3(ms, 0.8 + 0.4 * W.hash2(x, z))
          : mul3(bk, 0.6 + 0.5 * Math.max(0, ny) + 0.12 * W.hash2(Math.round(ny * 9), r)),
      [0.95, 0, 0, 1],
      sides,
    );
    for (const [k, o, c] of [
      [0.88, 0.08, 0xe0b476],
      [0.6, 0.14, 0xb07f47],
      [0.48, 0.2, 0xe0b476],
      [0.16, 0.26, 0xa9763f],
    ]) {
      const [p, q] = at(o);
      b.limb(p, q, r * k, r * k * 0.95, col(c), [0.85, 0, 0, 0.1], sides, true);
    }
  }

  // ---------- trees: base at the origin, foliage in neutral tones that the instance tint colours ----------
  // Foliage has roughness .78 to .82; the exact value is the leaf's own phase, so every leaf flutters by itself.
  const WOOD = [BARE_ROUGH, 0, 0, 0.7],
    leafSurf = (h, snow = 1) => [0.785 + 0.03 * h, 0, 0, snow];
  // Crown shading: cool and dark low inside, warm and bright on top, with a small step per facet.
  function crown(y0, y1, seed) {
    return (x, y, z, ny) => {
      const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0))),
        f = 0.93 + 0.14 * W.hash2(Math.round(ny * 90) + seed, seed * 3.1);
      const l = mix(0.5, 1.12, Math.pow(t, 0.8)) * f;
      return [l * mix(0.84, 1.1, t), l * mix(0.95, 1.02, t), l * mix(1.18, 0.82, t)];
    };
  }
  function bark(hex, y1, dark = 0.8) {
    const c = col(hex);
    return (x, y, z, ny) =>
      mul3(
        c,
        mix(dark, 1.2, Math.min(1, Math.max(0, y / y1 + 0.35))) *
          (0.86 + 0.28 * W.hash2(Math.round((x + z) * 3), Math.round(y * 0.8))),
      );
  }
  // One leaf: a folded diamond lying roughly on the crown, lit by the crown's normal n.
  const v1 = [0, 0, 0],
    v2 = [0, 0, 0];
  function leafAt(b, R, p, n, w, k, snow, slim = 0.55) {
    const h = R(),
      th = R() * 6.283,
      tip = 0.35 + 0.5 * R(),
      ax = n[1] > 0.9 ? [1, 0, 0] : [0, 1, 0];
    v1[0] = n[1] * ax[2] - n[2] * ax[1];
    v1[1] = n[2] * ax[0] - n[0] * ax[2];
    v1[2] = n[0] * ax[1] - n[1] * ax[0];
    const l = Math.hypot(v1[0], v1[1], v1[2]);
    v1[0] /= l;
    v1[1] /= l;
    v1[2] /= l;
    v2[0] = n[1] * v1[2] - n[2] * v1[1];
    v2[1] = n[2] * v1[0] - n[0] * v1[2];
    v2[2] = n[0] * v1[1] - n[1] * v1[0];
    const ct = Math.cos(th),
      st = Math.sin(th),
      at = (u, q, o) =>
        [0, 1, 2].map((j) => p[j] + ((v1[j] * ct + v2[j] * st) * u + (v2[j] * ct - v1[j] * st) * q + n[j] * o) * w);
    const s = leafSurf(h, snow),
      A = at(-1, 0, 0),
      B = at(0.05, -slim, 0.24),
      C = at(1.05, 0, tip),
      D = at(0.05, slim, 0.24);
    b.split(
      (q) => {
        q.tri(A, B, C, k, s, n);
        q.tri(A, C, D, mul3(k, 0.9), s, n);
      },
      (q) => q.tri(at(-0.62, -slim * 1.1, 0.1), at(1.2, 0, tip), at(-0.62, slim * 1.1, 0.1), mul3(k, 0.95), s, n),
    ); // the same area, centre and direction
  }
  // One lump of foliage: a dark core, and a shell of loose leaves. others: lumps whose inside needs no leaves.
  function lump(b, R, c, r, sq, seed, shade, count, { size = 1.25, mid = null, others = [], snow = 1, slim } = {}) {
    const core = (detail) => (q) =>
      q.add(
        new T.IcosahedronGeometry(1, detail),
        (x, y, z, ny) => mul3(shade(x, y, z, ny), 0.72),
        leafSurf(0.5, snow),
        (p) => {
          const k = r * (0.84 + 0.2 * h3(p, seed)),
            y = p[1] < -0.2 ? p[1] * 0.72 : p[1];
          return [c[0] + p[0] * k, c[1] + y * k * sq, c[2] + p[2] * k];
        },
      );
    b.split(core(2), core(1));
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996 + R() * 0.7,
        v = Math.max(-0.75, 1 - 1.75 * ((i + R()) / count)),
        s = Math.sqrt(Math.max(0, 1 - v * v)),
        q = 0.9 + 0.24 * R() * R(),
        n = [Math.cos(a) * s, v, Math.sin(a) * s];
      const p = [c[0] + n[0] * r * q, c[1] + (v < -0.2 ? v * 0.72 : v) * r * sq * q, c[2] + n[2] * r * q];
      if (
        others.some(
          (o) => o[0] !== c[0] && Math.hypot(p[0] - o[0], (p[1] - o[1]) / (o[4] || 0.82), p[2] - o[2]) < o[3] * 0.86,
        )
      )
        continue;
      let N = n;
      if (mid) {
        const m = [p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]],
          l = Math.hypot(...m) || 1;
        N = [n[0] * 0.62 + (m[0] / l) * 0.5, n[1] * 0.62 + (m[1] / l) * 0.5 + 0.12, n[2] * 0.62 + (m[2] / l) * 0.5];
      }
      N = N.map((x) => x + (R() - 0.5) * 0.5);
      const l = Math.hypot(...N);
      N = N.map((x) => x / l);
      const g = 0.86 + 0.34 * R() * R() + 0.1 * (q - 0.9) * 5,
        warm = R();
      leafAt(
        b,
        R,
        p,
        N,
        size * (0.75 + 0.55 * R()),
        shade(p[0], p[1], p[2], n[1]).map(
          (x, j) => x * g * (j === 0 ? 0.96 + 0.1 * warm : j === 2 ? 1.05 - 0.14 * warm : 1),
        ),
        snow,
        slim,
      );
    }
  }
  function broad({ trunk, y, lumps, wood = 0x6b4526, seed, dens = 1, size = 1.2, bend = 0.6, slim }) {
    const b = new Build(),
      R = rand(seed),
      top = Math.max(...lumps.map((l) => l[1] + l[3])),
      low = Math.min(...lumps.map((l) => l[1] - l[3] * 0.8)),
      sh = crown(low, top, seed),
      k = bark(wood, y),
      mid = [0, (top + low) / 2 - 2, 0];
    b.limb([0, -1.5, 0], [0.1, 1.6, 0], trunk * 1.75, trunk * 1.08, k, WOOD, 7);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + seed;
      b.limb(
        [Math.cos(a) * trunk * 2.6, -0.8, Math.sin(a) * trunk * 2.6],
        [0, 2.6, 0],
        trunk * 0.3,
        trunk * 0.7,
        k,
        WOOD,
        5,
      );
    }
    b.limb([0.1, 1.5, 0], [bend, y * 0.62, bend * 0.4], trunk * 1.1, trunk * 0.85, k, WOOD, 7);
    b.limb([bend, y * 0.6, bend * 0.4], [0, y + 2, 0], trunk * 0.86, trunk * 0.6, k, WOOD, 6);
    lumps.forEach((l, i) => {
      if (i && l[1] < y + 8)
        b.limb(
          [bend * 0.6, y * 0.72, bend * 0.3],
          [l[0] * 0.75, l[1] - l[3] * 0.3, l[2] * 0.75],
          trunk * 0.5,
          trunk * 0.25,
          k,
          WOOD,
          5,
        );
      lump(b, R, [l[0], l[1], l[2]], l[3], l[4] || 0.82, seed + i * 7, sh, Math.round(dens * 300 * (l[3] / 7) ** 2), {
        size,
        mid,
        others: lumps,
        slim,
      });
    });
    return b.done();
  }
  // Conifers: whorls of drooping boughs, each a spine with a fringe of needles. The pads of snow on the boughs are a
  // second geometry, so that they can slide off (see uDump).
  function conifer({ H, r, seed, y0 = 5, rows = 11, trunk = 1.7, droop = 0.36, full = 1 }) {
    const b = new Build(),
      pads = new Build(),
      R = rand(seed),
      k = bark(0x5d3d26, 10),
      wide = (t) => r * Math.pow(1 - t, 0.82) * (0.88 + 0.12 * Math.cos(t * 40));
    b.limb([0, -1.5, 0], [0, H * 0.94, 0], trunk, 0.25, k, WOOD, 7);
    b.add(
      new T.ConeGeometry(1, 1, 11, 7),
      (x, y, z) => mul3([0.34, 0.42, 0.44], 0.8 + (0.5 * y) / H),
      leafSurf(0.5, 0.1),
      (p) => {
        const t = p[1] + 0.5,
          a = r * 0.62 * (0.9 + 0.2 * h3(p, seed));
        return [p[0] * a, y0 + 0.5 + t * (H - y0 - 2), p[2] * a];
      },
    );
    for (let i = 0; i < rows; i++) {
      const t = Math.pow(i / (rows - 0.4), 0.92),
        y = mix(y0, H * 0.95, t),
        L = wide(t) + 1.2,
        n = Math.max(4, Math.round((5 + L * 0.62) * full)),
        off = R() * 6;
      for (let j = 0; j < n; j++) {
        const a = off + ((j + 0.35 * (R() - 0.5)) / n) * 6.283,
          len = L * (0.82 + 0.32 * R()),
          ca = Math.cos(a),
          sa = Math.sin(a),
          fall = droop * (0.8 + 0.5 * R()) * mix(1, 0.35, t),
          rise = mix(0.02, 0.5, t),
          seg = Math.max(3, Math.round(len / 1.5)),
          tone = 0.86 + 0.28 * R(),
          wd = Math.min(3, 0.9 + len * 0.24);
        const at = (u, s, o = 0) => {
          const d = len * u;
          return [
            ca * d - sa * s,
            y + d * rise - fall * len * u * u + 0.55 * len * 0.12 * Math.sin(u * 5) - Math.abs(s) * 0.3 + o,
            sa * d + ca * s,
          ];
        };
        for (let q = 0; q < seg; q++) {
          const u = (q + 0.25) / seg,
            u1 = Math.min(1.04, u + 1.25 / seg),
            w = wd * Math.sin(Math.min(1, (1 - u) * 1.1 + 0.18) * 2.2) * (0.85 + 0.3 * R()),
            l = mix(0.5, 1.22, u * u) * mix(0.82, 1.06, t) * tone,
            c = [l * mix(0.86, 1.1, u), l, l * mix(1.12, 0.86, u)],
            cd = mul3(c, 0.78);
          const A = at(u, 0),
            B = at(u1, 0),
            [C0, C1] = [-1, 1].map((s) => at(u1 + 0.05, s * w, -0.2)),
            s0 = leafSurf(R(), 0.2),
            s1 = leafSurf(R(), 0.2),
            side = (s) => [ca * 0.42 - sa * s * 0.25, 0.86, sa * 0.42 + ca * s * 0.25];
          b.split(
            (g) => {
              g.tri(A, B, C0, cd, s0, side(-1));
              g.tri(A, B, C1, c, s1, side(1));
            },
            (g) => {
              let i = 0;
              g.tri(A, C1, C0, () => [mul3(c, 0.89), c, cd][i++], s0, side(0));
            },
          );
        }
        if (R() < 0.62 && len > 2.4) {
          // a pad of snow along the outer half of the bough
          const u0 = 0.3 + 0.2 * R(),
            m = 4,
            W2 = wd * 0.5,
            ring = (q) => {
              const u = u0 + ((0.9 - u0) * q) / m,
                f = Math.sin(Math.min(1, (q + 0.35) / (m + 0.35)) * Math.PI) ** 0.6;
              return [
                at(u, -W2 * f, 0.15),
                at(u, -W2 * 0.55 * f, 0.4 + 0.9 * f),
                at(u, W2 * 0.55 * f, 0.4 + 0.9 * f),
                at(u, W2 * f, 0.15),
              ];
            };
          let P = ring(0);
          const s = [0.785, 0, 0, 0],
            shade = (x, yy, z, ny) => mix3([0.62, 0.7, 0.92], [0.93, 0.96, 1], W.smooth(0.1, 0.8, ny));
          for (let q = 1; q <= m; q++) {
            const Q = ring(q);
            for (let e = 0; e < 3; e++) {
              pads.tri(P[e], P[e + 1], Q[e + 1], shade, s, null, 0.15);
              pads.tri(P[e], Q[e + 1], Q[e], shade, s, null, 0.15);
            }
            P = Q;
          }
        }
      }
    }
    for (let j = 0; j < 5; j++) {
      const a = j * 1.257,
        c = [1.1, 1.08, 0.86];
      b.tri(
        [Math.cos(a) * 0.8, H * 0.9, Math.sin(a) * 0.8],
        [Math.cos(a + 1.3) * 0.8, H * 0.9, Math.sin(a + 1.3) * 0.8],
        [0, H * 1.04, 0],
        c,
        leafSurf(0.4, 0.8),
      );
    }
    for (let i = 0; i < pads.N.length; i += 3) if (pads.N[i + 1] < 0) for (let j = 0; j < 3; j++) pads.N[i + j] *= -1; // pads always face up
    return [b.done(), pads.done()];
  }
  function bareTree(seed, H = 12) {
    const b = new Build(),
      R = rand(seed),
      k = bark(0x6a5140, 16, 0.6),
      S = [BARE_ROUGH, 0, 0, 1];
    const grow = (p, a, up, len, r, d) => {
      const e = [p[0] + Math.cos(a) * len * (1 - up), p[1] + len * up, p[2] + Math.sin(a) * len * (1 - up)];
      b.limb(p, e, r, r * 0.62, k, S, d > 1 ? 5 : 4);
      if (d > 0) {
        const n = d > 2 ? 3 : 2;
        for (let i = 0; i < n; i++)
          grow(
            e,
            a + (i - (n - 1) / 2) * 2.1 + (R() - 0.5) * 0.9,
            0.5 + 0.3 * R(),
            len * (0.6 + 0.16 * R()),
            r * 0.6,
            d - 1,
          );
      }
    };
    b.limb([0, -1.5, 0], [0, 2, 0], 2.4, 1.5, k, S, 7);
    grow([0, 1.6, 0], R() * 6, 0.93, H, 1.5, 5);
    return b.done();
  }
  function birch() {
    const b = new Build(),
      R = rand(31),
      k = bark(0xefe8da, 14, 0.72),
      sh = crown(11, 37, 5);
    const stem = (x, z, H, r) => {
      b.limb([x * 0.4, -1.5, z * 0.4], [x, H, z], r * 1.2, r * 0.6, k, WOOD, 7);
      for (let i = 0; i < 7; i++) {
        const t = (2 + (i * H) / 8) / H,
          a = i * 2.3,
          q = r * mix(1.16, 0.7, t);
        b.add(new T.BoxGeometry(0.9, 0.5, 0.25), [0.05, 0.04, 0.04], [BARE_ROUGH, 0, 0, 0], (p) => [
          x * mix(0.4, 1, t) + Math.cos(a) * q + p[0] * Math.sin(a) + p[2] * Math.cos(a),
          t * H + p[1],
          z * mix(0.4, 1, t) + Math.sin(a) * q - p[0] * Math.cos(a) + p[2] * Math.sin(a),
        ]);
      }
    };
    stem(0.8, 0, 26, 1.15);
    stem(-3.4, 2.2, 18, 0.85);
    const lumps = [
      [0.8, 17, 0, 6.2, 0.9],
      [1.5, 25, 0.4, 5.4, 1.05],
      [0.6, 33, 0, 3.7, 1.3],
      [-4.4, 18, 2.6, 4.4, 1],
      [4.4, 20, -2.4, 3.6, 0.9],
      [-1.6, 27, -2.6, 3.2, 1],
    ];
    lumps.forEach((l, i) =>
      lump(b, R, l, l[3], l[4], 40 + i, sh, Math.round(260 * (l[3] / 6) ** 2), {
        size: 1,
        others: lumps,
        mid: [0, 22, 0],
      }),
    );
    return b.done();
  }
  function bush(seed, berries) {
    const b = new Build(),
      R = rand(seed),
      sh = crown(-1, 9, seed),
      lumps = [
        [0, 2.8, 0, 4.4, 0.85],
        [3.6, 2, 1.2, 3.1, 0.85],
        [-3.2, 2.2, 1.6, 3.3, 0.85],
        [0.4, 2, -3.2, 3, 0.85],
      ];
    lumps.forEach((l, i) =>
      lump(b, R, l, l[3], 0.85, seed + i, sh, Math.round(120 * (l[3] / 4) ** 2), { size: 0.95, others: lumps }),
    );
    if (berries)
      for (let i = 0; i < 26; i++) {
        const a = R() * 6.28,
          y = 1.6 + R() * 4.6;
        ball(
          b,
          [Math.cos(a) * (6 - y * 0.42), y, Math.sin(a) * (5.8 - y * 0.42)],
          [0.55, 0.55, 0.55],
          col(0xe0393a),
          [BARE_ROUGH, 0, 0.35, 0.15],
          0,
        );
      }
    return b.done();
  }

  // ---------- the hero trees ----------
  // One skeleton for every season; with leafy, each branch end carries a cloud of leaves.
  function hero({ seed, H, spread, trunk, wood, leafy, dens = 1, size = 1.3, puff = 1, flat = 0.72, slim }) {
    const b = new Build(),
      R = rand(seed),
      R2 = rand(seed + 1),
      k = bark(wood, H * 0.4, 0.62),
      S = [BARE_ROUGH, 0, 0, 0.85],
      tips = [],
      twigs = [];
    const knots = [
        [0, -2, 0],
        [trunk * 0.2, H * 0.12, trunk * 0.1],
        [-trunk * 0.35, H * 0.25, trunk * 0.3],
        [trunk * 0.15, H * 0.38, 0],
      ],
      rr = [1.5, 1, 0.86, 0.8];
    for (let i = 0; i < 3; i++) b.limb(knots[i], knots[i + 1], trunk * rr[i], trunk * rr[i + 1] * 1.02, k, S, 11);
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + 0.3 * R(),
        q = trunk * (2.1 + 0.9 * R());
      b.limb(
        [Math.cos(a) * q, -1.2, Math.sin(a) * q],
        [Math.cos(a) * trunk * 0.5, H * 0.09, Math.sin(a) * trunk * 0.5],
        trunk * 0.18,
        trunk * 0.55,
        k,
        S,
        6,
      );
    }
    const grow = (p, a, up, len, r, d) => {
      const m = [
          p[0] + Math.cos(a) * len * 0.55 * (1 - up * 0.7),
          p[1] + len * 0.5 * up,
          p[2] + Math.sin(a) * len * 0.55 * (1 - up * 0.7),
        ],
        a2 = a + (R() - 0.5) * 0.9,
        e = [
          m[0] + Math.cos(a2) * len * 0.5 * (1 - up * 0.5),
          m[1] + len * 0.5 * up * 0.75,
          m[2] + Math.sin(a2) * len * 0.5 * (1 - up * 0.5),
        ];
      b.limb(p, m, r, r * 0.8, k, S, d > 1 ? 8 : 5);
      b.limb(m, e, r * 0.8, r * 0.55, k, S, d > 1 ? 7 : 5);
      if (d > 0) {
        const n = d > 1 ? 3 : 2;
        for (let i = 0; i < n; i++)
          grow(
            e,
            a2 + (i - (n - 1) / 2) * 0.95 + (R() - 0.5) * 0.4,
            0.3 + 0.45 * R(),
            len * (0.58 + 0.14 * R()),
            r * 0.55,
            d - 1,
          );
      }
      if (d <= 1)
        tips.push(
          d === 0 ? [e[0], e[1] + 1, e[2], (6.6 + 2.6 * R()) * puff] : [e[0], e[1] + 3, e[2], (7.6 + 2 * R()) * puff],
        );
      if (d === 0 && !leafy)
        for (let i = 0; i < 3; i++) grow2(e, a2 + (i - 1) * 0.8, 0.4 + 0.4 * R2(), len * 0.55, r * 0.42);
    };
    const grow2 = (p, a, up, len, r) => {
      const e = [p[0] + Math.cos(a) * len * (1 - up * 0.5), p[1] + len * up, p[2] + Math.sin(a) * len * (1 - up * 0.5)];
      b.limb(p, e, r, r * 0.5, k, S, 4);
      twigs.push(e);
      for (const s of [-0.7, 0.6])
        b.limb(
          e,
          [e[0] + Math.cos(a + s) * len * 0.45, e[1] + len * 0.3, e[2] + Math.sin(a + s) * len * 0.45],
          r * 0.5,
          r * 0.25,
          k,
          S,
          3,
        );
    };
    for (let i = 0; i < 6; i++)
      grow(
        [knots[3][0], H * (0.3 + 0.014 * i), 0],
        i * 1.047 + 0.4 * R(),
        0.42 + 0.12 * (i % 2),
        spread * (0.52 + 0.1 * R()),
        trunk * 0.52,
        1,
      );
    for (let i = 0; i < 3; i++) grow([0, H * 0.4, 0], i * 2.1 + 0.6, 0.86, H * 0.32, trunk * 0.5, 1);
    if (leafy) {
      const lumps = tips.map((t) => [t[0], t[1], t[2], t[3], flat]),
        top = Math.max(...lumps.map((l) => l[1] + l[3] * flat)),
        low = Math.min(...lumps.map((l) => l[1] - l[3] * 0.6)),
        sh = crown(low, top, seed);
      lumps.forEach((l, i) =>
        lump(b, R, l, l[3], flat, seed + i * 7, sh, Math.round(dens * 330 * (l[3] / 7) ** 2), {
          size,
          mid: [0, H * 0.5, 0],
          others: lumps,
          slim,
        }),
      );
    }
    const g = b.done();
    g.userData.tips = tips;
    return g;
  }
  // A lantern hanging from the origin, about 6 units long. The glass blooms.
  function lantern(b, x = 0, y = 0, z = 0, s = 1) {
    const iron = col(0x3a3440),
      S = [0.5, 0.6, 0, 0.6];
    cyl(b, [x, y - 2.2 * s, z], 0.09, 0.09, 2.4 * s, iron, S, 3);
    cyl(b, [x, y - 3 * s, z], 1.3 * s, 0.25 * s, 0.9 * s, iron, S, 6);
    cyl(b, [x, y - 5 * s, z], 0.8 * s, 0.95 * s, 2 * s, col(0xffb45a), [0.4, 0, 3.4, 0], 6);
    cyl(b, [x, y - 5.5 * s, z], 1.05 * s, 1.05 * s, 0.5 * s, iron, S, 6);
    for (let i = 0; i < 6; i += 2) {
      const a = (i / 6) * 6.283;
      b.limb(
        [x + Math.cos(a) * 0.95 * s, y - 5.2 * s, z + Math.sin(a) * 0.95 * s],
        [x + Math.cos(a) * s, y - 2.9 * s, z + Math.sin(a) * s],
        0.1 * s,
        0.1 * s,
        iron,
        S,
        3,
      );
    }
  }
  // The swing hangs from the origin: two ropes and a board.
  function swing(L) {
    const b = new Build(),
      rope = col(0xcaa877),
      wood = lit(0xb07a44, -L - 1, -L + 1, 0.8, 1.15);
    for (const s of [-1, 1]) {
      b.limb([0, 0, s * 2.8], [0, -L, s * 2.6], 0.17, 0.17, rope, NOSNOW, 4);
      ball(b, [0, -L, s * 2.6], [0.4, 0.4, 0.4], rope, NOSNOW, 0);
    }
    box(b, [0, -L, 0], [2.6, 0.55, 7], wood);
    lantern(b, 0.2, -L * 0.3, -2.8, 0.7);
    return b.done();
  }
  // Winter: the giant fir wears lights. They sit on a spiral round the crown.
  function firLights(H, r) {
    const b = new Build(),
      cs = [0xffb04a, 0xff5a44, 0xffc862, 0x5cb8ff, 0xffb04a, 0x6de08a];
    for (let i = 0; i < 118; i++) {
      const t = Math.pow(i / 118, 0.8),
        a = i * 0.62,
        q = r * Math.pow(1 - t, 0.82) * 1.0 + 0.9,
        y = mix(7, H * 0.93, t) - q * 0.24;
      ball(
        b,
        [Math.cos(a) * q, y, Math.sin(a) * q],
        [0.8, 0.95, 0.8],
        col(cs[(i * 5) % 6]),
        [0.4, 0, 2.7 + 0.1 * (i % 10), 0],
        0,
      );
    }
    for (let i = 0; i < 26; i++) {
      const t = Math.pow(i / 26, 0.85),
        a = i * 2.4 + 1,
        q = r * Math.pow(1 - t, 0.82) * 0.96 + 0.6,
        y = mix(8, H * 0.86, t) - q * 0.3;
      ball(
        b,
        [Math.cos(a) * q, y - 1, Math.sin(a) * q],
        [1.25, 1.25, 1.25],
        col([0xe03a34, 0xf0b030, 0x3a7ad0][i % 3]),
        [0.2, 0.55, 0.08, 0.15],
        1,
      );
    }
    const gold = col(0xffd060),
      st = [0.3, 0.2, 2.6, 0]; // the star
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.283 + 1.571,
        a1 = a + 0.628,
        a0 = a - 0.628,
        P = (q, an, d) => [
          Math.cos(an) * q * 0.707 + d * 0.707,
          H * 1.04 + 3 + Math.sin(an) * q,
          -Math.cos(an) * q * 0.707 + d * 0.707,
        ];
      for (const d of [-0.9, 0.9]) {
        b.tri(P(0, 0, d), P(1.7, a0, 0), P(4.2, a, 0), gold, st);
        b.tri(P(0, 0, d), P(4.2, a, 0), P(1.7, a1, 0), mul3(gold, 0.8), st);
      }
    }
    return b.done();
  }

  // ---------- rocks: a ball cut by random planes, so every stone has broad chiselled faces ----------
  function stone(b, R, c, r, sy, tone, moss, surf = [0.92, 0, 0, 1], detail = 4) {
    const cuts = [],
      yaw = R() * 6.28;
    for (let i = 0; i < 13; i++) {
      const v = -0.35 + 1.3 * ((i + R() * 0.8) / 13),
        a = i * 2.4 + R(),
        s = Math.sqrt(Math.max(0, 1 - v * v));
      cuts.push([Math.cos(a) * s, v, Math.sin(a) * s, 0.6 + 0.26 * R()]);
    }
    const cy = Math.cos(yaw),
      sn = Math.sin(yaw),
      sx = 0.86 + 0.34 * R();
    const cut = (d) => (q) =>
      q.add(
        new T.IcosahedronGeometry(1, d),
        (x, y, z, ny) => {
          const t = Math.min(1, Math.max(0, (y - c[1] + r * sy) / (2 * r * sy))),
            g = 0.9 + 0.2 * W.hash2(Math.round(ny * 25), r);
          const m = moss ? W.smooth(0.55, 0.85, ny) * W.smooth(0.42, 0.55, W.noise(x * 0.32 + r * 3, z * 0.32 + 7)) : 0;
          const rock = mul3(tone, mix(0.55, 1.12, t) * g);
          return m > 0 ? mix3(rock, mul3(moss, 0.85 + 0.3 * g * t), m) : rock;
        },
        surf,
        (p) => {
          let [x, y, z] = p;
          for (const q of cuts) {
            const d = x * q[0] + y * q[1] + z * q[2];
            if (d > q[3]) {
              x -= q[0] * (d - q[3]);
              y -= q[1] * (d - q[3]);
              z -= q[2] * (d - q[3]);
            }
          }
          x *= sx;
          return [c[0] + (x * cy + z * sn) * r, c[1] + y * r * sy, c[2] + (z * cy - x * sn) * r];
        },
      );
    if (detail > 1) b.split(cut(detail), cut(detail > 3 ? 3 : detail > 2 ? 2 : r > 2 ? 1 : 0));
    else cut(detail)(b);
  }
  function boulders(seed, list) {
    const b = new Build(),
      R = rand(seed),
      tone = col(0xb8ab9e),
      tone2 = col(0xa39d9f),
      moss = col(0x6f9440);
    list.forEach((l, i) =>
      stone(
        b,
        R,
        [l[0], l[3] * (l[4] || 1) * 0.42, l[1]],
        l[2 + 1],
        l[4] || 1,
        i % 2 ? tone2 : tone,
        l[3] > 3 ? moss : null,
        undefined,
        l[3] > 5 ? 5 : 3,
      ),
    );
    return b.done();
  }
  // ---------- small things ----------
  function tuft(blades, h, spread, w, seed, wild, far) {
    // Position, and in uv: x = height 0..1, y = shade of this blade (plus 2 for the tall wild kind, which carries seed heads). Normals point up, so grass is lit like the ground.
    const R = rand(seed),
      P = [],
      N = [],
      V = [],
      put = (p, t, s) => {
        P.push(...p);
        N.push(0, 1, 0);
        V.push(t, s);
      };
    for (let i = 0; i < blades; i++) {
      const a = i * 2.4 + R(),
        d = spread * Math.sqrt((i + 0.4) / blades),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        H = h * (0.62 + 0.5 * R()) * (1 - (0.25 * d) / spread),
        f = R() * 6.28,
        cx = Math.cos(f) * w,
        cz = Math.sin(f) * w,
        lx = Math.cos(a) * H * 0.4,
        lz = Math.sin(a) * H * 0.4,
        s = R() + (wild ? 2 : 0);
      const E = [x + lx, H, z + lz];
      if (far) {
        put([x - cx * 1.35, 0, z - cz * 1.35], 0, s);
        put([x + cx * 1.35, 0, z + cz * 1.35], 0, s);
        put(E, 1, s);
      } else {
        const A = [x - cx, 0, z - cz],
          B = [x + cx, 0, z + cz],
          C = [x - cx * 0.72 + lx * 0.3, H * 0.55, z - cz * 0.72 + lz * 0.3],
          D = [x + cx * 0.72 + lx * 0.3, H * 0.55, z + cz * 0.72 + lz * 0.3];
        put(A, 0, s);
        put(B, 0, s);
        put(D, 0.55, s);
        put(A, 0, s);
        put(D, 0.55, s);
        put(C, 0.55, s);
        put(C, 0.55, s);
        put(D, 0.55, s);
        put(E, 1, s);
      }
      if (wild && i % 3 === 0)
        for (const [ox, oz] of far
          ? [[0.24, 0.24]]
          : [
              [0.3, 0],
              [0, 0.3],
            ]) {
          const m = [x + lx * 0.94, H * 0.97, z + lz * 0.94];
          put([m[0] - ox, m[1] + 0.4, m[2] - oz], 1.5, s);
          put([m[0] + ox, m[1] + 0.4, m[2] + oz], 1.5, s);
          put([m[0] + lx * 0.18, m[1] + 3, m[2] + lz * 0.18], 1.5, s);
          if (far) continue;
          put([m[0] - ox, m[1] + 0.4, m[2] - oz], 1.5, s);
          put([m[0], m[1] - 1.2, m[2]], 1.5, s);
          put([m[0] + ox, m[1] + 0.4, m[2] + oz], 1.5, s);
        }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(V, 2));
    g.userData.keep = true;
    return g;
  }
  const STEM = [BARE_ROUGH, 0, 0, 0],
    PETAL = [0.7, 0, 0.06, 0.4];
  function stemTo(b, x, z, h) {
    const c = col(0x5c8f3a);
    b.tri(
      [x * 0.6 - 0.22, -0.4, z * 0.6 + 0.22],
      [x * 0.6 + 0.22, -0.4, z * 0.6 - 0.22],
      [x, h, z],
      c,
      STEM,
      [0.3, 0.8, 0.3],
    );
  }
  function daisies() {
    const b = new Build(),
      R = rand(3);
    for (const [x, z, h, r] of [
      [0, 0, 5.4, 2],
      [2.6, 1.6, 4.2, 1.7],
      [-2, 2.2, 3.6, 1.6],
    ]) {
      stemTo(b, x, z, h);
      const tx = (R() - 0.5) * 0.7 + 0.3,
        tz = (R() - 0.5) * 0.7 + 0.3,
        up = (dx, dz) => h - dx * tx - dz * tz;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.283,
          q = 0.36,
          p = (rr, aa, l) => {
            const dx = Math.cos(aa) * rr,
              dz = Math.sin(aa) * rr;
            return [x + dx, up(dx, dz) + l, z + dz];
          },
          k = i % 2 ? [1, 1, 1] : [0.88, 0.88, 0.92];
        b.split(
          (g) => {
            g.tri(p(0.2, a, 0.1), p(r, a + q, 0.35), p(r * 0.72, a - q, 0.2), k, PETAL, [0, 1, 0]);
            g.tri(p(0.2, a, 0.1), p(r * 0.72, a + q * 1.4, 0.2), p(r, a - q * 0.2, 0.35), k, PETAL, [0, 1, 0]);
          },
          (g) =>
            g.tri(p(0.2, a, 0.1), p(r * 0.94, a + q * 1.15, 0.3), p(r * 0.94, a - q * 0.75, 0.3), k, PETAL, [0, 1, 0]),
        );
      }
      const eye = (geo) => (g) =>
        g.add(geo, col(0xffc531), [BARE_ROUGH, 0, 0.15, 0], (p) => [p[0] + x, p[1] * 0.7 + h + 0.4, p[2] + z]);
      b.split(eye(new T.OctahedronGeometry(0.66, 0)), eye(new T.ConeGeometry(0.72, 1.1, 3, 1, true)));
    }
    return b.done();
  }
  function tulips() {
    const b = new Build();
    for (const [x, z, h] of [
      [0, 0, 6],
      [2.4, -1.2, 4.8],
      [-1.8, 1.8, 4.4],
      [1.2, 2.4, 3.8],
    ]) {
      stemTo(b, x, z, h);
      const cup = (n) => (g) => {
        g.add(
          new T.CylinderGeometry(1.25, 0.5, 2.1, n, 1, true),
          (px, py) => mul3([1, 1, 1], mix(0.6, 1.1, (py - h) / 2.4)),
          PETAL,
          (p) => [p[0] + x, p[1] + h + 0.9, p[2] + z],
        );
        g.add(new T.ConeGeometry(1.1, 0.9, n, 1, true), [0.75, 0.7, 0.7], PETAL, (p) => [
          p[0] + x,
          0.3 - p[1] + h + 1.4,
          p[2] + z,
        ]);
      };
      b.split(cup(5), cup(3));
      b.tri(
        [x * 0.6, 0, z * 0.6],
        [x + 1.6, h * 0.62, z + 0.6],
        [x * 0.6 + 0.7, 0, z * 0.6 - 0.5],
        col(0x6da347),
        STEM,
        [0, 1, 0],
      );
    }
    return b.done();
  }
  function spikes() {
    const b = new Build(),
      R = rand(8);
    for (const [x, z, h] of [
      [0, 0, 8],
      [2, 1, 6.6],
      [-1.8, 1.2, 6],
      [0.4, -2, 6.8],
      [-0.6, 2.8, 5],
    ]) {
      stemTo(b, x, z, h * 0.5);
      for (let i = 0; i < 4; i++) {
        const y = h * (0.42 + i * 0.16),
          r = 0.85 - i * 0.16,
          k = 0.8 + 0.1 * i,
          w = R() * 3,
          bell = (tall) => (g) =>
            g.add(new T.TetrahedronGeometry(r * 1.25, 0), [k, k, k], PETAL, (p) => [
              x + p[0] * Math.cos(w) - p[2] * Math.sin(w),
              y + (tall - 1.2) * r * 0.5 + p[1] * tall,
              z + p[0] * Math.sin(w) + p[2] * Math.cos(w),
            ]);
        b.split(bell(1.2), i % 2 ? () => {} : bell(2));
      }
    }
    return b.done();
  }
  function leaf() {
    const b = new Build(),
      k = [1, 1, 1],
      d = [0.74, 0.7, 0.7],
      s = [0.75, 0, 0.03, 0.6],
      n = [0, 1, 0];
    b.tri([-1.3, 0.2, 0], [0.1, 0.5, 0.75], [1.3, 0.25, 0], k, s, n);
    b.tri([-1.3, 0.2, 0], [1.3, 0.25, 0], [0.1, 0.55, -0.75], d, s, n);
    return b.done();
  }
  function mushrooms() {
    const b = new Build(),
      stem = col(0xf1e6cf);
    for (const [x, z, h, r] of [
      [0, 0, 4, 2.7],
      [3, 1.4, 2.6, 1.8],
      [-1.8, 2.6, 2, 1.4],
    ]) {
      b.limb([x, -0.5, z], [x, h, z], r * 0.32, r * 0.24, stem, [BARE_ROUGH, 0, 0, 0], 6);
      b.add(
        new T.SphereGeometry(r, 9, 4, 0, 6.2832, 0, 1.6),
        (px, py) => mul3([1, 1, 1], mix(0.7, 1.1, (py - h) / r)),
        [0.55, 0, 0, 1],
        (p) => [p[0] + x, p[1] * 0.78 + h - 0.3, p[2] + z],
      );
      for (let i = 0; i < 5; i++) {
        const a = i * 1.35 + x,
          v = 0.45 + 0.4 * (i % 2);
        b.add(new T.OctahedronGeometry(r * 0.14, 0), [1, 0.96, 0.88], [BARE_ROUGH, 0, 0.05, 0], (p) => [
          p[0] + x + Math.cos(a) * r * Math.sin(v),
          p[1] * 0.6 + h - 0.3 + Math.cos(v) * r * 0.8,
          p[2] + z + Math.sin(a) * r * Math.sin(v),
        ]);
      }
    }
    return b.done();
  }
  function reeds() {
    const b = new Build(),
      R = rand(17),
      s = [0.8, 0, 0, 0.3];
    for (let i = 0; i < 24; i++) {
      const a = i * 2.4,
        d = 0.75 * Math.sqrt(i),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        h = 9 + 7 * R(),
        lx = Math.cos(a) * h * 0.22,
        lz = Math.sin(a) * h * 0.22,
        c = (px, y) => mul3([0.86, 1, 0.7], mix(0.55, 1.15, y / h)),
        n = [0.2, 0.9, 0.2],
        w = 0.62;
      for (const [ux, uz] of [
        [w, 0],
        [0, w],
      ]) {
        const A = [x - ux, -2, z - uz],
          B = [x + ux, -2, z + uz],
          C = [x + lx, h, z + lz];
        b.tri(A, B, C, c, s, n);
      }
    }
    for (const [x, z, h] of [
      [0.6, 0.4, 15],
      [-1.8, 1, 12.5],
      [1.6, -1.6, 11],
    ]) {
      b.limb([x * 0.5, -2, z * 0.5], [x, h, z], 0.22, 0.18, col(0x8a9a4a), STEM, 3);
      b.limb([x, h - 3.4, z], [x, h - 0.4, z], 0.5, 0.44, col(0x8a5530), [BARE_ROUGH, 0, 0, 0.6], 6);
    }
    return b.done();
  }
  function lilies() {
    const b = new Build(),
      pad = (x, z, r, a0, k) => {
        const n = 11,
          c = [k * 0.86, k, k * 0.8];
        for (let i = 0; i < n; i++) {
          const a = a0 + 0.35 + (i / n) * 5.6,
            a2 = a0 + 0.35 + ((i + 1) / n) * 5.6;
          b.tri(
            [x, 0.25, z],
            [x + Math.cos(a2) * r, 0.42, z + Math.sin(a2) * r],
            [x + Math.cos(a) * r, 0.42, z + Math.sin(a) * r],
            i % 2 ? c : mul3(c, 0.88),
            [0.45, 0, 0, 1],
            [0, 1, 0],
          );
        }
      };
    pad(0, 0, 3.6, 0.4, 1);
    pad(5.4, 2.6, 2.7, 2, 0.88);
    pad(-2, 5, 2.4, 4, 1.1);
    pad(4, -3.8, 1.8, 5, 1);
    for (let k = 0; k < 2; k++)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * 6.283 + k * 0.5,
          q = 0.42,
          r = 1.9 - k * 0.6,
          y = 0.9 + k * 0.7,
          c = (x, yy) => mix3(col(0xf59ac0), [1, 0.93, 0.95], Math.min(1, (yy - 0.4) / 1.8));
        b.tri(
          [0, 0.5, 0],
          [Math.cos(a + q) * r * 0.7, y, Math.sin(a + q) * r * 0.7],
          [Math.cos(a) * r, y + 0.7, Math.sin(a) * r],
          c,
          [BARE_ROUGH, 0, 0.1, 0],
          [0, 1, 0],
        );
        b.tri(
          [0, 0.5, 0],
          [Math.cos(a) * r, y + 0.7, Math.sin(a) * r],
          [Math.cos(a - q) * r * 0.7, y, Math.sin(a - q) * r * 0.7],
          c,
          [BARE_ROUGH, 0, 0.1, 0],
          [0, 1, 0],
        );
      }
    b.add(new T.IcosahedronGeometry(0.6, 0), col(0xffcf4a), [BARE_ROUGH, 0, 0.2, 0], (p) => [p[0], p[1] + 1.4, p[2]]);
    return b.done();
  }
  function fern() {
    const b = new Build(),
      R = rand(71),
      s = [0.8, 0, 0, 0.45];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + R() * 0.4,
        L = 7.5 + 2.5 * R(),
        up = 5.5 + 2.5 * R() - i * 0.25,
        ca = Math.cos(a),
        sa = Math.sin(a);
      const at = (t, side) => {
        const d = L * t,
          y = up * Math.sin(t * 2.3) * 0.95;
        return [ca * d - sa * side, y - Math.abs(side) * 0.22, sa * d + ca * side];
      };
      for (let j = 1; j < 9; j++) {
        const t = j / 9,
          w = 2.1 * Math.sin(Math.min(1, t * 1.25 + 0.12) * 2.9) + 0.25,
          k = mix(0.5, 1.12, t),
          c = [k * 0.95, k, k * 0.8],
          A = at(t - 0.07, 0),
          B = at(t + 0.06, 0),
          C = at(t + 0.1, -w),
          D = at(t + 0.1, w),
          n = [ca * 0.3, 0.9, sa * 0.3];
        b.split(
          (g) => {
            g.tri(A, B, C, c, s, n);
            g.tri(A, B, D, c, s, n);
          },
          (g) => g.tri(A, D, C, c, s, n),
        );
      }
    }
    return b.done();
  }
  function pebbles() {
    const b = new Build(),
      R = rand(44),
      t = col(0xd2c8ba);
    for (const [x, z, r] of [
      [0, 0, 2.3],
      [3.4, 1.4, 1.5],
      [-1.4, 3, 1.2],
      [2, -2.6, 0.9],
    ])
      stone(b, R, [x, r * 0.3, z], r, 0.7, t, null, undefined, 2);
    return b.done();
  }
  // ---------- set pieces: one tile each, centred on the origin; the camera sees the +x and +z sides ----------
  const SCENES = {
    woodpile() {
      const b = new Build(),
        R = rand(301);
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 5 - row; i++) {
          const z = -5 + (i - (4 - row) / 2) * 3.7,
            y = 1.7 + row * 3.2,
            o = (R() - 0.5) * 1.6;
          billet(b, [-12 + o, y, z], [2.5 + o, y, z], 1.65 + 0.25 * R(), row === 2 ? 0.5 : 0.25);
        }
      for (const z of [-14.6, 4.6])
        for (const x of [-10, 0.6])
          b.limb([x, -1, z], [x, 9.4, z + (z < 0 ? -0.6 : 0.6)], 0.55, 0.45, col(0x7a5a3a), PLAIN, 5);
      // The chopping block, an axe in it, and what it just split.
      b.add(new T.CylinderGeometry(3.4, 4.4, 5.4, 11, 2, true), lit(0x74502f, 0, 6), [0.95, 0, 0, 1], (p) => {
        const a = Math.atan2(p[2], p[0]),
          f = p[1] < -2 ? 1 + 0.2 * Math.sin(a * 5) : 1;
        return [p[0] * f + 9.5, p[1] + 2.2, p[2] * f + 8.5];
      });
      for (const [r, c, o] of [
        [3.4, 0xe0b476, 0],
        [2.4, 0xb07f47, 0.05],
        [1.95, 0xe0b476, 0.1],
        [1, 0xb07f47, 0.15],
        [0.6, 0xe0b476, 0.2],
      ])
        b.add(new T.CircleGeometry(r, 11), col(c), [0.85, 0, 0, 0.7], (p) => [p[0] + 9.5, 4.9 + o, -p[1] + 8.5]);
      b.limb([9.7, 5.4, 8.5], [5.2, 12.4, 11], 0.34, 0.42, col(0xc99a5e), NOSNOW, 6);
      box(b, [9.9, 6, 8.3], [1, 2.6, 2.4], col(0x9aa4b4), [0.35, 0.8, 0, 0.3], 0.5, 0.5);
      for (const [x, z, a] of [
        [3, 13, 0.4],
        [14.5, 2.6, 1.9],
        [4.4, 7, 2.6],
        [12.5, 13.6, 1.1],
      ]) {
        const c = Math.cos(a) * 2.6,
          s = Math.sin(a) * 2.6;
        billet(b, [x - c, 0.9, z - s], [x + c, 1.2, z + s], 1.15, 0, 5);
      }
      for (let i = 0; i < 16; i++) {
        const a = R() * 6.3,
          d = 4.6 + 4 * R();
        box(b, [9.5 + Math.cos(a) * d, 0.25, 8.5 + Math.sin(a) * d], [1.1, 0.25, 0.5], col(0xe8c48c), PLAIN, R() * 6);
      }
      return b.done();
    },
    trunk() {
      // an old giant that came down long ago
      const b = new Build(),
        R = rand(302),
        bk = lit(0x6d4c30, -1, 7);
      billet(b, [-14, 3, -5], [13, 3.4, 6], 3.7, 0.72, 12);
      for (let i = 0; i < 13; i++) {
        const a = i * 2.4,
          l = 4 + 5 * R(),
          y = Math.sin(a) * l + 4,
          z = Math.cos(a) * l;
        b.limb(
          [-14, 3 + Math.sin(a) * 2, -5 + Math.cos(a) * 2],
          [-17.4 - 2 * R(), Math.max(-0.6, y), -6.4 + z],
          0.95,
          0.25,
          bk,
          PLAIN,
          5,
        );
      }
      ball(b, [-14.4, 3.2, -5.1], [1.6, 4.4, 4.4], col(0x5d4430), PLAIN, 1);
      b.limb([1, 6, 0.8], [3.4, 12.6, -1.6], 1.1, 0.5, bk, PLAIN, 6);
      b.limb([2.4, 10, -0.6], [6, 13, 0.6], 0.5, 0.2, bk, PLAIN, 4);
      b.limb([-6, 5.6, -2], [-7.4, 9.4, 1], 0.9, 0.5, bk, PLAIN, 6);
      for (let i = 0; i < 7; i++) {
        const u = 0.2 + 0.7 * R(),
          x = mix(-14, 13, u),
          z = mix(-5, 6, u);
        b.add(
          new T.SphereGeometry(1.1 + 0.7 * R(), 7, 3, 0, 6.2832, 0, 1.6),
          lit(0xe0a868, 2, 6, 0.8, 1.2),
          PLAIN,
          (p) => [p[0] + x - 1.3, p[1] * 0.45 + 3 + 2.2 * W.hash2(i, 3), p[2] + z + 3.6],
        );
      } // bracket fungus
      return b.done();
    },
    stones() {
      // a ring older than the road; its runes still breathe
      const b = new Build(),
        R = rand(303),
        tone = col(0xaaa4ac),
        moss = col(0x78a044);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.283 + 0.3,
          x = Math.cos(a) * 12.5,
          z = Math.sin(a) * 12.5,
          h = i === 4 ? 4 : 11 + 5 * R(),
          w = 3.5 + 0.6 * R();
        stone(b, R, [x, h * 0.42, z], w, (h / w) * 0.62, tone, moss, undefined, 3);
        if (i !== 4)
          for (let q = 0; q < 3; q++) {
            const f = a > 0.4 && a < 3.6 ? 1 : -1,
              nx = 0.7,
              nz = 0.7;
            box(
              b,
              [x + nx * w * 0.82, h * (0.34 + 0.17 * q), z + nz * w * 0.82],
              [q % 2 ? 1.5 : 0.35, q % 2 ? 0.35 : 1.6, 0.5],
              col(0x5ff0e0),
              [0.5, 0, 2.2, 0],
              0.785,
              f * 0.4 * (q - 1),
            );
          }
      }
      stone(b, R, [0, 0.6, 0], 5, 0.36, tone, moss, undefined, 4);
      ball(b, [0, 3.6, 0], [0.9, 1.5, 0.9], col(0x7ffaf0), [0.3, 0, 1.9, 0], 0);
      return b.done();
    },
    camp() {
      const b = new Build(),
        cream = col(0xf0e0c0),
        red = col(0xc8483c),
        n = 8,
        x0 = -15,
        x1 = 1,
        zc = -6.5,
        hh = 13,
        w = 8.4;
      const side = (s) => (x, y) => {
        const t = y / hh;
        return [x, y, zc + s * (w * (1 - t) + 0.9 * Math.sin(t * 3.14) * -1)];
      };
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1])
          for (let q = 0; q < 3; q++) {
            const f = side(s),
              a = mix(x0, x1, i / n),
              e = mix(x0, x1, (i + 1) / n),
              y0 = (hh * q) / 3,
              y1 = (hh * (q + 1)) / 3,
              c = (x, y) => mul3(i % 2 ? red : cream, mix(0.78, 1.08, y / hh)),
              S = [0.9, 0, 0, 0.8],
              A = f(a, y0),
              B = f(e, y0),
              C = f(e, y1),
              D = f(a, y1);
            if (s > 0) {
              b.tri(A, B, C, c, S);
              b.tri(A, C, D, c, S);
            } else {
              b.tri(B, A, D, c, S);
              b.tri(B, D, C, c, S);
            }
          }
      b.tri(
        [x1 - 0.8, 0, zc - w * 0.94],
        [x1 - 0.8, hh * 0.95, zc],
        [x1 - 0.8, 0, zc + w * 0.94],
        col(0x3a2620),
        NOSNOW,
        [1, 0, 0],
      ); // the dark inside, and its flaps
      b.tri([x1 + 0.1, 0, zc + w * 0.95], [x1 + 0.2, hh * 0.93, zc], [x1 + 3, 0, zc + 3.4], cream, NOSNOW);
      b.tri([x1 + 0.1, 0, zc - w * 0.95], [x1 + 0.2, hh * 0.93, zc], [x1 + 3, 0, zc - 3.6], cream, NOSNOW);
      ball(b, [x1 - 0.6, 3.6, zc + 0.6], [0.4, 0.9, 0.9], col(0xffb050), [0.5, 0, 2.6, 0], 1);
      for (const x of [x0, x1]) b.limb([x, 0, zc], [x, hh + 2.4, zc], 0.3, 0.24, col(0x8a6238), PLAIN, 5);
      for (const s of [-1, 1])
        for (const x of [x0 + 1, x1 - 1])
          b.limb([x, 0, zc + s * 11], [x, hh * 0.7, zc + s * 3], 0.09, 0.09, cream, NOSNOW, 3);
      // Fire, a kettle over it, and logs to sit on.
      const fx = 9,
        fz = 8;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * 6.283;
        ball(
          b,
          [fx + Math.cos(a) * 3.6, 0.5, fz + Math.sin(a) * 3.6],
          [1.1, 0.9, 1],
          mul3(col(0x9a929a), 0.8 + 0.3 * (i % 2)),
          PLAIN,
          1,
        );
      }
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257;
        b.limb(
          [fx + Math.cos(a) * 2.5, 0.2, fz + Math.sin(a) * 2.5],
          [fx - Math.cos(a) * 0.4, 2.8, fz - Math.sin(a) * 0.4],
          0.5,
          0.36,
          col(0x4a3226),
          NOSNOW,
          5,
        );
      }
      ball(b, [fx, 0.7, fz], [1.9, 0.7, 1.9], col(0xff6a20), [0.9, 0, 3, 0], 1);
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + 0.5;
        b.limb([fx + Math.cos(a) * 4.4, 0, fz + Math.sin(a) * 4.4], [fx, 10.4, fz], 0.24, 0.2, col(0x7a5a3c), PLAIN, 4);
      }
      b.limb([fx, 10, fz], [fx, 7, fz], 0.08, 0.08, col(0x333038), NOSNOW, 3);
      ball(b, [fx, 5.9, fz], [1.5, 1.3, 1.5], col(0x3c3a44), [0.4, 0.7, 0, 0.6], 1);
      billet(b, [1.2, 1.3, 14.4], [9.4, 1.3, 16.2], 1.35, 0.3);
      billet(b, [16, 1.2, 1.4], [16.4, 1.2, 8.6], 1.25, 0.3);
      ball(b, [4.2, 1.5, 0.6], [1.7, 1.6, 1.4], lit(0x7a8a4a, 0, 3), PLAIN, 1);
      ball(b, [4.6, 3.1, 0.6], [1, 0.55, 1.5], lit(0xb06a40, 2, 4), PLAIN, 1); // a pack with its blanket
      return b.done();
    },
    hives() {
      const b = new Build(),
        cs = [0xf4d48a, 0x9cc8d8, 0xe8a88c];
      box(b, [0, 2.4, 0], [6, 0.7, 26], lit(0x8f6a42, 1, 3));
      for (const z of [-11.4, 0, 11.4]) for (const x of [-2.2, 2.2]) box(b, [x, 1, z], [0.7, 2.6, 0.7], col(0x7a5836));
      cs.forEach((c, i) => {
        const z = -8.6 + i * 8.6,
          hgt = i === 1 ? 3 : 2;
        for (let q = 0; q < hgt; q++) {
          box(b, [0, 4.4 + q * 3, z], [5.2 - q * 0.1, 2.8, 5.2 - q * 0.1], lit(c, 3, 12, 0.85, 1.1), [0.75, 0, 0, 0.4]);
          box(b, [2.66, 4.6 + q * 3, z], [0.16, 0.5, 1.6], col(0x6a5a48), NOSNOW);
        }
        const y = 2.8 + hgt * 3;
        box(b, [0, y + 0.4, z], [6.2, 0.6, 6.2], col(0xe8e4dc), [0.4, 0.4, 0, 1]);
        box(b, [2.8, 3.3, z], [1, 0.2, 3], col(0x9a7a52), NOSNOW);
        box(b, [2.68, 3.7, z], [0.12, 0.4, 2], [0.03, 0.02, 0.02], NOSNOW);
      });
      ball(b, [8, 1.3, 9.6], [1.5, 1.4, 1.5], lit(0xb08a5a, 0, 3), PLAIN, 1);
      cyl(b, [8, 2.3, 9.6], 1, 1.2, 0.5, col(0xe8a020), [0.3, 0, 0.35, 0.2], 8); // a pot of honey
      return b.done();
    },
    scarecrow() {
      const b = new Build(),
        R = rand(306),
        soil = lit(0x6a4a34, -1, 1.6, 0.7, 1.1),
        straw = col(0xe8c468),
        stick = col(0x8a6238);
      for (let i = 0; i < 4; i++)
        b.add(new T.SphereGeometry(1, 14, 6, 0, 6.2832, 0, 1.6), soil, PLAIN, (p) => [
          p[0] * 14.4 * (0.95 + 0.05 * Math.sin(p[2] * 9)),
          p[1] * 1.5 - 0.3,
          p[2] * 2.3 - 10.8 + i * 7.2,
        ]);
      b.limb([0, -1, 0.2], [0, 18, 0.2], 0.5, 0.4, stick, PLAIN, 5);
      b.limb([-5.4, 12.6, 5.6], [5.4, 13.2, -5.2], 0.42, 0.36, stick, PLAIN, 5);
      const plaid = (x, y, z) =>
        mul3(Math.floor(y * 0.7) % 2 ? col(0xb04a3c) : col(0x8a3440), Math.floor((x - z) * 0.5) & 1 ? 1.15 : 0.9);
      b.add(new T.CylinderGeometry(2.1, 2.7, 6.8, 9, 6), plaid, [0.95, 0, 0, 0.6], (p) => [
        p[0] * 1.1,
        p[1] + 10.6,
        p[2] * 0.95 + 0.2,
      ]);
      b.limb([-4.4, 12.8, 4.6], [-1, 13, 1.2], 1.2, 1.5, plaid, [0.95, 0, 0, 0.8], 7);
      b.limb([4.4, 13.1, -4.2], [1, 13.1, -0.8], 1.2, 1.5, plaid, [0.95, 0, 0, 0.8], 7);
      for (const [x, y, z] of [
        [-4.8, 12.8, 5],
        [4.8, 13, -4.6],
        [0, 7, 0.2],
      ])
        for (let i = 0; i < 9; i++) {
          const a = R() * 6.28;
          b.limb(
            [x, y, z],
            [
              x * (x ? 1.32 : 1) + Math.cos(a) * 1.4,
              y - (x ? 1 : 2.4) * R() - 0.3,
              z * (x ? 1.32 : 1) + Math.sin(a) * 1.4,
            ],
            0.12,
            0.05,
            straw,
            NOSNOW,
            3,
          );
        }
      ball(b, [0.1, 16.6, 0.3], [1.9, 2.1, 1.9], lit(0xe4c898, 14, 19, 0.8, 1.1), NOSNOW, 2);
      for (const [x, z] of [
        [1.75, 0.5],
        [0.7, 1.75],
      ])
        ball(b, [x, 17, z], [0.34, 0.34, 0.34], [0.03, 0.02, 0.03], [0.3, 0, 0, 0], 0);
      cyl(b, [0.1, 18, 0.3], 3.6, 3.3, 0.4, straw, PLAIN, 12);
      b.add(new T.ConeGeometry(1.9, 3.6, 9), lit(0xd8b058, 18, 22), PLAIN, (p) => [
        p[0] + 0.1 - (p[1] + 1.8) * 0.18,
        p[1] + 20,
        p[2] + 0.3,
      ]);
      cyl(b, [0.1, 18.4, 0.3], 1.95, 1.8, 0.6, col(0xa83a34), NOSNOW, 9);
      const crow = col(0x24242e),
        S = [0.45, 0.1, 0, 0];
      ball(b, [5, 14.8, -4.9], [1.4, 1, 0.9], crow, S, 1);
      ball(b, [6.2, 15.8, -4.7], [0.75, 0.75, 0.7], crow, S, 1);
      b.limb([6.7, 15.8, -4.6], [7.8, 15.5, -4.4], 0.28, 0.05, col(0xe0a030), S, 4);
      b.limb([4, 14.8, -5.1], [2, 14, -5.6], 0.6, 0.3, crow, S, 4);
      return b.done();
    },
    signpost() {
      const b = new Build(),
        wood = lit(0xa87848, 0, 18, 0.75, 1.1);
      b.limb([0, -1.5, 0], [0.4, 19, 0], 0.95, 0.75, wood, PLAIN, 6);
      for (const [y, yaw, l, c] of [
        [16, 0.55, 11, 0xc89a62],
        [12.4, -0.95, 10, 0xb88a56],
        [9, 1.3, 8, 0xc89a62],
      ]) {
        const cy = Math.cos(yaw),
          sy = Math.sin(yaw),
          k = lit(c, y - 1.5, y + 1.5, 0.85, 1.1),
          at = (u, v, d) => [u * cy + d * sy, y + v, -u * sy + d * cy];
        const O = [
          [-3, -1.3],
          [l - 2, -1.3],
          [l, 0],
          [l - 2, 1.3],
          [-3, 1.3],
        ];
        for (const d of [1.35, 0.8])
          for (let i = 1; i < 4; i++) {
            const t = [at(...O[0], d), at(...O[i], d), at(...O[i + 1], d)];
            if (d > 1) b.tri(t[0], t[1], t[2], k, PLAIN);
            else b.tri(t[0], t[2], t[1], k, PLAIN);
          }
        for (let i = 0; i < 5; i++) {
          const p = O[i],
            q = O[(i + 1) % 5];
          b.tri(at(...p, 0.8), at(...q, 0.8), at(...q, 1.35), k, PLAIN);
          b.tri(at(...p, 0.8), at(...q, 1.35), at(...p, 1.35), k, PLAIN);
        }
        for (let i = 0; i < 4; i++) {
          const u = i * l * 0.18;
          b.limb(
            at(u, -0.5, 1.4),
            at(u + 0.9, 0.5 * (i % 2 ? 1 : -1) + 0.2, 1.4),
            0.12,
            0.12,
            col(0x4a3222),
            NOSNOW,
            3,
          );
        }
      }
      b.limb([0.3, 18.2, 0], [4, 19.4, 3.4], 0.35, 0.26, wood, PLAIN, 5);
      lantern(b, 3.9, 19.2, 3.3, 0.95);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05;
        ball(
          b,
          [Math.cos(a) * 1.9, 0.3, Math.sin(a) * 1.9],
          [1, 0.8, 1],
          mul3(col(0xb0a69c), 0.85 + 0.25 * (i % 2)),
          PLAIN,
          1,
        );
      }
      return b.done();
    },
    haycart() {
      const b = new Build(),
        R = rand(308),
        wood = lit(0x9a6c40, 1, 9, 0.7, 1.1),
        hay = (x, y, z, ny) =>
          mul3(
            col(0xe4bc58),
            mix(0.62, 1.12, Math.min(1, Math.max(0, (y - 3) / 9))) *
              (0.86 + 0.28 * W.hash2(Math.round(ny * 40), Math.round(x * 3))),
          );
      box(b, [-3, 5, -2], [16, 0.8, 9], wood);
      for (const s of [-1, 1])
        for (let i = 0; i < 2; i++) box(b, [-3, 6.4 + i * 1.6, -2 + s * 4.6], [16.4, 0.9, 0.5], wood);
      for (const x of [-11, 5]) box(b, [x, 7, -2], [0.6, 3, 9], wood);
      for (const z of [-7.6, 3.6]) {
        const n = 14;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * 6.283,
            a2 = ((i + 1) / n) * 6.283;
          b.limb(
            [-3 + Math.cos(a) * 4.4, 4.4 + Math.sin(a) * 4.4, z],
            [-3 + Math.cos(a2) * 4.4, 4.4 + Math.sin(a2) * 4.4, z],
            0.5,
            0.5,
            wood,
            PLAIN,
            5,
          );
          if (i % 2 === 0)
            b.limb([-3, 4.4, z], [-3 + Math.cos(a) * 4.2, 4.4 + Math.sin(a) * 4.2, z], 0.26, 0.26, wood, NOSNOW, 4);
        }
        b.limb([-3, 4.4, z - 0.9], [-3, 4.4, z + 0.9], 0.8, 0.8, col(0x6a4a30), NOSNOW, 7);
      }
      for (const s of [-1, 1]) b.limb([4.8, 5, -2 + s * 3], [16.5, 0.8, -2 + s * 2.2], 0.45, 0.35, wood, PLAIN, 5);
      const heap = (c, r, q) => {
        b.add(new T.IcosahedronGeometry(1, 3), hay, PLAIN, (p) => {
          const k = 0.88 + 0.24 * h3(p, q);
          return [c[0] + p[0] * r[0] * k, c[1] + p[1] * r[1] * k, c[2] + p[2] * r[2] * k];
        });
        for (let i = 0; i < 60; i++) {
          const a = R() * 6.28,
            v = R() * 1.1 - 0.1,
            s = Math.sqrt(Math.max(0, 1 - v * v)),
            p = [c[0] + Math.cos(a) * s * r[0], c[1] + v * r[1], c[2] + Math.sin(a) * s * r[2]],
            e = [
              p[0] + (R() - 0.5) * 2.6 + Math.cos(a),
              p[1] + (R() - 0.3) * 1.6,
              p[2] + (R() - 0.5) * 2.6 + Math.sin(a),
            ];
          b.limb(p, e, 0.13, 0.05, mul3(col(0xf0cc6c), 0.75 + 0.45 * R()), NOSNOW, 3);
        }
      };
      heap([-3, 7.6, -2], [7.8, 5.4, 4.6], 5);
      heap([10, 1.4, 11], [4.4, 3.6, 4.4], 8);
      b.limb([10.5, 3, 10], [14, 12, 6], 0.24, 0.2, col(0x9a7a50), NOSNOW, 5);
      for (let i = -1; i < 2; i++)
        b.limb(
          [10.5 + i * 0.5, 3.4, 10 + i * 0.5],
          [9.8 + i * 0.7, 0.8, 11 + i * 0.7],
          0.12,
          0.08,
          col(0x8a929c),
          [0.4, 0.7, 0, 0],
          3,
        );
      return b.done();
    },
    well() {
      const b = new Build(),
        wood = lit(0x8a6240, 3, 18, 0.8, 1.1);
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 12; i++) {
          const a = ((i + row * 0.5) / 12) * 6.283;
          box(
            b,
            [Math.cos(a) * 5.6, 0.9 + row * 1.9, Math.sin(a) * 5.6],
            [2, 1.75, 2.75],
            mul3(col(0xb4aaa4), 0.76 + 0.4 * W.hash2(i, row)),
            PLAIN,
            -a,
          );
        }
      b.add(new T.CircleGeometry(4.8, 14), col(0x0c2030), [0.1, 0, 0, 0], (p) => [p[0], 3.4, -p[1]]);
      for (const s of [-1, 1]) b.limb([s * 4.6, 5, -s * 4.2], [s * 4.6, 15.4, -s * 4.2], 0.6, 0.5, wood, PLAIN, 5);
      b.limb([-5.6, 11.4, 5], [5.6, 11.4, -5], 0.5, 0.5, wood, NOSNOW, 7);
      b.limb([0, 11.4, 0], [0, 8, 0], 0.13, 0.13, col(0xcaa877), NOSNOW, 3);
      b.add(new T.CylinderGeometry(1.5, 1.2, 2.2, 9), lit(0xa87a4a, 5, 8), PLAIN, (p) => [p[0], p[1] + 7, p[2]]);
      const ux = 0.74,
        uz = -0.67,
        at = (u, v, y) => [ux * u + 0.67 * v, y, uz * u + 0.74 * v];
      for (const s of [-1, 1])
        for (let i = 0; i < 6; i++)
          for (let q = 0; q < 3; q++) {
            const u0 = -8.6 + i * 2.87,
              v0 = s * (0.2 + q * 2.4),
              v1 = s * (2.9 + q * 2.4),
              y0 = 19.6 - q * 2,
              y1 = 17.4 - q * 2,
              c = mul3(col(0xa84a3c), 0.78 + 0.4 * W.hash2(i + q * 7, s + 2)),
              P = [at(u0, v0, y0), at(u0 + 2.8, v0, y0), at(u0 + 2.8, v1, y1), at(u0, v1, y1)];
            if (s > 0) {
              b.tri(P[0], P[2], P[1], c, PLAIN);
              b.tri(P[0], P[3], P[2], c, PLAIN);
            } else {
              b.tri(P[0], P[1], P[2], c, PLAIN);
              b.tri(P[0], P[2], P[3], c, PLAIN);
            }
          }
      return b.done();
    },
    pier() {
      // at a pond: the tile's -x half is land, the water is towards +x
      const b = new Build(),
        R = rand(309);
      for (let i = 0; i < 11; i++) {
        const x = -12 + i * 2.5;
        box(
          b,
          [x, 1.5 + 0.12 * (R() - 0.5), 0],
          [2.2, 0.55, 8.4 + R() * 0.8],
          mul3(col(0xb08a5c), 0.8 + 0.35 * R()),
          PLAIN,
          (R() - 0.5) * 0.06,
        );
      }
      for (const x of [-4, 5, 13])
        for (const z of [-4, 4]) {
          cyl(b, [x, -11, z], 0.75, 0.7, x > 10 ? 17 : 14, lit(0x7a5a3a, -5, 5), PLAIN, 7);
        }
      b.limb([13, 5.4, 4], [13, 5.4, 4.1], 1, 1, col(0xd8c090), PLAIN, 7);
      lantern(b, 13, 11.4, -4, 0.95);
      b.limb([13, 5, -4], [13, 11.8, -4], 0.35, 0.3, col(0x6a4a30), PLAIN, 5);
      b.limb([9, 1.8, 3.4], [21, 10, 9], 0.2, 0.08, col(0x8a6a44), NOSNOW, 4);
      b.limb([21, 10, 9], [23, -5, 9.6], 0.05, 0.05, col(0xe8e8f0), NOSNOW, 3);
      ball(b, [23, -3.4, 9.6], [0.5, 0.5, 0.5], col(0xe84a3a), NOSNOW, 1); // a rod left in the water
      cyl(b, [4, 1.7, -2.4], 1.1, 1.3, 1.9, lit(0x8a98a8, 1, 4), [0.4, 0.6, 0, 0.5], 9);
      return b.done();
    },
  };
  // One spot, four pictures: snowman and sledge, picnic, picnic, a heap of leaves with a rake.
  const SPOTS = [
    () => {
      const b = new Build(),
        sn = (x, y, z, ny) => mix3([0.66, 0.73, 0.93], [0.95, 0.97, 1], W.smooth(-0.3, 0.7, ny)),
        S = [0.8, 0, 0, 0];
      ball(b, [-5, 3.2, -4], [4.4, 4, 4.4], sn, S, 2);
      ball(b, [-5, 8.8, -4], [3.1, 3, 3.1], sn, S, 2);
      ball(b, [-5, 13, -4], [2.3, 2.2, 2.3], sn, S, 2);
      for (const [x, y, z] of [
        [-3.2, 13.7, -3.2],
        [-4.2, 13.7, -2.1],
        [-2.7, 9.6, -2.2],
        [-2.6, 8.4, -1.9],
      ])
        ball(b, [x, y, z], [0.36, 0.36, 0.36], [0.03, 0.03, 0.04], S, 1);
      b.limb([-3.6, 13, -2.6], [-1.2, 12.8, -0.2], 0.42, 0.06, col(0xf08028), S, 6);
      const red = (x, y, z) => mul3(col(0xd8404a), Math.floor((x + z) * 0.8) & 1 ? 1.1 : 0.8);
      b.add(new T.TorusGeometry(2, 0.65, 6, 14), red, S, (p) => [p[0] - 5, p[2] + 11, p[1] - 4]);
      box(b, [-2.7, 9.2, -3.4], [0.6, 3.4, 1.4], red, S, 0.5);
      cyl(b, [-5, 14.6, -4], 2.7, 2.7, 0.4, col(0x2a2632), PLAIN, 12);
      cyl(b, [-5, 15, -4], 1.7, 1.8, 2.8, col(0x2a2632), PLAIN, 12);
      cyl(b, [-5, 15.1, -4], 1.84, 1.84, 0.7, col(0xd8404a), S, 12);
      b.limb([-2.4, 9.8, -5.4], [2, 12.6, -9], 0.24, 0.12, col(0x5a4030), S, 4);
      b.limb([-7.4, 9.8, -2], [-10.4, 11.4, 2], 0.24, 0.12, col(0x5a4030), S, 4);
      b.limb([0.6, 11.7, -7.9], [2.6, 11.2, -7], 0.14, 0.06, col(0x5a4030), S, 3);
      for (const z of [6, 11]) {
        b.limb([-1, 0.5, z], [12, 0.5, z], 0.35, 0.35, col(0xb03a34), S, 5);
        b.limb([12, 0.5, z], [14.6, 3.4, z], 0.35, 0.3, col(0xb03a34), S, 5);
        for (const x of [1, 10]) b.limb([x, 0.4, z], [x, 2.6, z], 0.3, 0.3, col(0xb03a34), S, 4);
      } // the sledge
      for (let i = 0; i < 4; i++)
        box(b, [5.6, 2.8, 6 + i * 1.65], [13, 0.4, 1.4], mul3(col(0xc89458), 0.9 + 0.1 * (i % 2)), PLAIN);
      for (const [x, y, z, s, c, r] of [
        [2.6, 5, 8.4, 4.2, 0xc83c44, 0xf4d070],
        [7.4, 4.5, 7.4, 3.2, 0x3c7ac8, 0xf0f0f8],
        [7, 4.3, 10.6, 2.8, 0x4aa05a, 0xe84a4a],
      ]) {
        box(b, [x, y, z], [s, s, s], lit(c, y - s, y + s / 2, 0.8, 1.1), [0.6, 0, 0, 0.35]);
        box(b, [x, y, z], [s * 1.02, s * 1.02, s * 0.2], col(r), [0.4, 0.1, 0.1, 0.1]);
        box(b, [x, y, z], [s * 0.2, s * 1.02, s * 1.02], col(r), [0.4, 0.1, 0.1, 0.1]);
        for (const q of [-1, 1]) ball(b, [x + q * 0.6, y + s * 0.6, z], [0.7, 0.45, 0.4], col(r), S, 1);
      }
      return b.done();
    },
    () => {
      const b = new Build(),
        n = 8,
        red = col(0xe05a50),
        cream = col(0xfaf0dc);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const at = (u, v) => [-10 + u * 2.4, 0.6 + 0.25 * Math.sin(u * 2 + v * 1.4), -8 + v * 2.2],
            c = (i + j) % 2 ? cream : red,
            P = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
          b.tri(P[0], P[2], P[1], c, NOSNOW, [0, 1, 0]);
          b.tri(P[0], P[3], P[2], c, NOSNOW, [0, 1, 0]);
        }
      const wick = (x, y, z) => mul3(col(0xc8925a), (Math.floor(y * 2.2) + Math.floor((x + z) * 1.4)) & 1 ? 1.1 : 0.8);
      cyl(b, [-5, 0.8, -4], 2.5, 3, 3.2, wick, NOSNOW, 10);
      b.add(new T.TorusGeometry(2.6, 0.24, 5, 12, 3.1416), col(0xa87444), NOSNOW, (p) => [
        p[0] - 5,
        p[1] + 3.8,
        p[2] - 4,
      ]);
      for (const [x, z, c] of [
        [-4.4, -3.2, 0xe04a3a],
        [-5.6, -3.4, 0xe8a83a],
        [-5, -5, 0xe04a3a],
      ])
        ball(b, [x, 4.3, z], [0.95, 0.9, 0.95], lit(c, 3.4, 5), NOSNOW, 1);
      ball(b, [3.4, 1.8, -1], [1.9, 1.5, 1.9], lit(0x4c9a48, 0.6, 3.4), NOSNOW, 2);
      b.add(
        new T.CylinderGeometry(2.1, 2.1, 0.8, 9, 1, false, 0, 3.1416),
        (x, y, z, ny) => col(0xf05a58),
        NOSNOW,
        (p) => [p[0] * 0.95 + 1, p[2] + 1, p[1] + 5],
      );
      for (const [x, z] of [
        [5.4, 4.4],
        [-2, 4.6],
      ]) {
        cyl(b, [x, 0.9, z], 1.5, 1.8, 0.24, [0.95, 0.95, 1], [0.3, 0, 0, 0], 11);
        cyl(b, [x, 1.1, z], 0.7, 0.6, 0.5, col(0xf0c070), NOSNOW, 7);
      }
      cyl(b, [0.6, 0.8, 1.4], 0.7, 0.7, 2.6, col(0x7a3040), [0.15, 0, 0.1, 0], 8);
      cyl(b, [0.6, 3.4, 1.4], 0.3, 0.25, 1.2, col(0x7a3040), [0.15, 0, 0.1, 0], 7);
      return b.done();
    },
    null,
    () => {
      const b = new Build(),
        R = rand(322),
        cs = [0xe8602a, 0xf5a02c, 0xd8402c, 0xf7c840, 0xb8502c].map(col);
      b.add(
        new T.IcosahedronGeometry(1, 3),
        (x, y, z, ny) => mul3(cs[Math.floor(W.hash2(Math.round(x * 2), Math.round(z * 2)) * 5)], 0.75 + 0.3 * ny),
        NOSNOW,
        (p) => {
          const k = 0.9 + 0.2 * h3(p, 2);
          return [p[0] * 9 * k - 3, Math.max(-0.4, p[1]) * 6 * k + 0.6, p[2] * 8 * k - 3];
        },
      );
      for (let i = 0; i < 330; i++) {
        const a = R() * 6.28,
          d = Math.sqrt(R()),
          v = i < 220 ? Math.sqrt(1 - d * d * 0.98) : 0,
          q = i < 220 ? d : 0.9 + 0.75 * R(),
          n = [Math.cos(a) * d * 0.7, 0.8, Math.sin(a) * d * 0.7];
        leafAt(
          b,
          R,
          [Math.cos(a) * q * 9 - 3, v * 6 + 0.9, Math.sin(a) * q * 8 - 3],
          n,
          1.1 + 0.5 * R(),
          mul3(cs[i % 5], 0.85 + 0.4 * R()),
          0,
        );
      }
      b.limb([6, 0.4, 10], [3, 15, -2], 0.34, 0.3, col(0xb08450), NOSNOW, 5);
      for (let i = -3; i < 4; i++)
        b.limb(
          [6 + i * 0.9, 0.9, 10 + i * 0.2],
          [6.4 + i * 1.25, -0.2, 12 + i * 0.3],
          0.16,
          0.1,
          col(0x7a828c),
          NOSNOW,
          3,
        );
      b.limb([3, 0.9, 9.4], [9, 0.9, 10.6], 0.24, 0.24, col(0x7a828c), NOSNOW, 4);
      for (const [x, z, s] of [
        [11.6, -3, 3],
        [13.6, 2.6, 2.2],
        [9.4, -8, 2.3],
      ])
        PUMPKIN(b, x, z, s);
      return b.done();
    },
  ];
  function PUMPKIN(b, x, z, s) {
    const c = col(0xf08024);
    b.add(
      new T.SphereGeometry(1, 20, 9),
      (px, py, pz, ny) =>
        mul3(c, (0.72 + 0.36 * Math.max(0, ny)) * (0.84 + 0.2 * Math.abs(Math.cos(Math.atan2(pz - z, px - x) * 5)))),
      [0.55, 0, 0.03, 0.6],
      (p) => {
        const k = 0.9 + 0.12 * Math.abs(Math.cos(Math.atan2(p[2], p[0]) * 5));
        return [x + p[0] * s * k, s * 0.72 + p[1] * s * 0.78 - 0.3, z + p[2] * s * k];
      },
    );
    b.limb([x, s * 1.4, z], [x + 0.4, s * 1.95, z + 0.3], (0.3 * s) / 2, 0.16, col(0x5f7a34), NOSNOW, 5);
  }
  // What grows in the scarecrow's four beds, by season.
  const CROPS = [
    () => {
      const b = new Build();
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 7; j++)
          if ((i * 3 + j) % 4)
            b.limb(
              [-12 + j * 4, 0.8, -10.8 + i * 7.2],
              [-11.6 + j * 4, 3.2 + ((i + j) % 3) * 0.6, -10.5 + i * 7.2],
              0.16,
              0.08,
              col(0xb09a6a),
              PLAIN,
              4,
            );
      return b.done();
    },
    () => {
      const b = new Build(),
        R = rand(331);
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 7; j++) {
          const x = -12 + j * 4,
            z = -10.8 + i * 7.2,
            c = i % 2 ? col(0x9ad060) : col(0x6cb850);
          for (let q = 0; q < 9; q++) {
            const a = q * 2.4,
              l = 0.8 + 0.12 * q;
            leafAt(
              b,
              R,
              [x + Math.cos(a) * l, 2.2 - 0.08 * q, z + Math.sin(a) * l],
              [Math.cos(a) * 0.4, 0.9, Math.sin(a) * 0.4],
              1.25,
              mul3(c, 1.25 - 0.06 * q),
              0,
              0.8,
            );
          }
        }
      return b.done();
    },
    () => {
      const b = new Build(),
        R = rand(332);
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 8; j++) {
          if (i > 0 && i < 3 && j > 2 && j < 5) continue;
          const x = -12 + j * 3.6 + R() * 0.8,
            z = -10.8 + i * 7.2 + R(),
            h = 9 + 4 * R();
          b.limb([x, 0, z], [x + 0.4, h, z + 0.4], 0.28, 0.2, col(0x5f9a3c), NOSNOW, 4);
          for (let q = 0; q < 3; q++)
            leafAt(
              b,
              R,
              [x + (q % 2 ? 1.2 : -1.2), h * (0.35 + q * 0.17), z + (q % 2 ? -0.6 : 0.8)],
              [0.3, 0.85, 0.3],
              1.6,
              mul3(col(0x6cb044), 0.9 + 0.1 * q),
              0,
              0.7,
            );
          const n = new T.Vector3(0.45, 0.62, 0.55).normalize(),
            t1 = new T.Vector3(1, 0, -0.8).normalize(),
            t2 = n.clone().cross(t1),
            at = (u, v, o) => [
              x + 0.4 + t1.x * u + t2.x * v + n.x * o,
              h + t1.y * u + t2.y * v + n.y * o,
              z + 0.4 + t1.z * u + t2.z * v + n.z * o,
            ];
          for (let q = 0; q < 12; q++) {
            const a = (q / 12) * 6.283,
              a1 = a + 0.3,
              a0 = a - 0.3;
            b.tri(
              at(Math.cos(a0) * 0.9, Math.sin(a0) * 0.9, 0.5),
              at(Math.cos(a1) * 0.9, Math.sin(a1) * 0.9, 0.5),
              at(Math.cos(a) * 2.5, Math.sin(a) * 2.5, 0.7),
              mul3(col(0xffc420), q % 2 ? 1 : 0.86),
              [0.7, 0, 0.12, 0],
              [n.x, n.y, n.z],
            );
          }
          for (let q = 0; q < 8; q++) {
            const a = (q / 8) * 6.283,
              a1 = a + 0.785;
            b.tri(
              at(0, 0, 0.95),
              at(Math.cos(a) * 1.15, Math.sin(a) * 1.15, 0.7),
              at(Math.cos(a1) * 1.15, Math.sin(a1) * 1.15, 0.7),
              col(0x5a3418),
              NOSNOW,
              [n.x, n.y, n.z],
            );
          }
        }
      return b.done();
    },
    () => {
      const b = new Build(),
        R = rand(333);
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 5; j++) {
          const x = -11 + j * 5.4 + R() * 1.4,
            z = -10.8 + i * 7.2;
          if (R() < 0.82) PUMPKIN(b, x, z, 1.5 + 1.1 * R());
          for (let q = 0; q < 3; q++)
            leafAt(
              b,
              R,
              [x + (R() - 0.5) * 5, 1.5 + R(), z + (R() - 0.5) * 3.4],
              [0.2, 0.9, 0.2],
              1.5,
              mul3(col(0x7a9a3c), 0.8 + 0.4 * R()),
              0,
              0.9,
            );
        }
      return b.done();
    },
  ];
  function rowboat() {
    const b = new Build(),
      n = 10,
      sec = (i) => {
        const u = (i / n) * 2 - 1,
          w = 3 * Math.pow(1 - Math.abs(u) ** 2.6, 0.7) + 0.12,
          x = u * 8,
          up = 0.9 * u * u;
        return [
          [x, 2.2 + up, -w],
          [x * 0.96, 0.4 + up * 0.7, -w * 0.72],
          [x * 0.92, -0.5 + up * 0.5, 0],
          [x * 0.96, 0.4 + up * 0.7, w * 0.72],
          [x, 2.2 + up, w],
        ];
      };
    for (let i = 0; i < n; i++) {
      const P = sec(i),
        Q = sec(i + 1);
      for (let e = 0; e < 4; e++) {
        const c = (x, y) => mul3(y > 1.8 ? col(0xf4ead4) : col(0x3f8a9a), 0.9 + 0.1 * (e % 2)),
          in2 = col(0xa87a4c),
          f = (p) => [p[0] * 0.95, p[1] + 0.12, p[2] * 0.9];
        b.tri(P[e], Q[e + 1], P[e + 1], c, NOSNOW);
        b.tri(P[e], Q[e], Q[e + 1], c, NOSNOW);
        b.tri(f(P[e]), f(P[e + 1]), f(Q[e + 1]), in2, [0.9, 0, 0, 0.8], null, 0.4);
        b.tri(f(P[e]), f(Q[e + 1]), f(Q[e]), in2, [0.9, 0, 0, 0.8], null, 0.4);
      }
    }
    for (const x of [-3.4, 2.4]) box(b, [x, 1.7, 0], [1.4, 0.35, 4.8], col(0xc89a62));
    for (const s of [-1, 1]) {
      b.limb([-1, 2.2, s * 2.4], [5.4, 2.7, s * 0.9], 0.18, 0.18, col(0xd8b078), NOSNOW, 4);
      box(b, [6, 2.75, s * 0.8], [2, 0.2, 1], col(0xd8b078), NOSNOW, s * 0.2);
    }
    return b.done();
  }
  // ---------- animals: they face +x; aBone = pivot x, pivot y, kind (1 leg, 2 head, 3 tail or ear, 4 wing), phase ----------
  const COAT = [0.86, 0, 0, 0];
  const beast = () => {
    const b = new Build();
    b.B = [];
    return b;
  };
  function deer(antlers) {
    const b = beast(),
      coat = (x, y, z, ny) => mul3([1, 1, 1], mix(1.18, 0.72, W.smooth(-0.2, -0.9, ny)) * 0.95),
      pale = [1.25, 1.22, 1.15],
      hoof = [0.3, 0.26, 0.24];
    ball(b, [0, 8.6, 0], [4.6, 2.35, 1.9], coat, COAT, 2);
    ball(b, [2.8, 8.9, 0], [2.3, 2.5, 1.75], coat, COAT, 2);
    ball(b, [-3, 8.8, 0], [2.3, 2.35, 1.85], coat, COAT, 2);
    ball(b, [-5, 9.2, 0], [0.7, 1.3, 1], pale, COAT, 1);
    for (const [x, ph] of [
      [2.9, 0],
      [-3.2, 3.14],
    ])
      for (const s of [-1, 1]) {
        b.bone = [x, 8, 1, ph + (s > 0 ? 3.14 : 0) * 0.85];
        b.limb([x, 7.8, s * 1.1], [x + (x < 0 ? -0.6 : 0.1), 4, s * 1.05], 0.85, 0.42, coat, COAT, 6);
        b.limb([x + (x < 0 ? -0.6 : 0.1), 4.1, s * 1.05], [x, 0.4, s * 1.05], 0.4, 0.3, mul3([1, 1, 1], 0.72), COAT, 5);
        b.limb([x, 0.6, s * 1.05], [x + 0.2, -0.2, s * 1.05], 0.38, 0.45, hoof, [BARE_ROUGH, 0, 0, 0], 5);
      }
    b.bone = [3.6, 9.6, 2, 0];
    b.limb([2.8, 8.8, 0], [5.6, 13.2, 0], 1.95, 0.95, coat, COAT, 7);
    ball(b, [6.3, 14, 0], [1.65, 1.1, 0.95], coat, COAT, 2);
    b.limb([7, 14, 0], [8.6, 13.4, 0], 0.72, 0.46, pale, COAT, 6);
    ball(b, [8.7, 13.5, 0], [0.35, 0.35, 0.4], [0.08, 0.06, 0.06], [BARE_ROUGH, 0, 0, 0], 1);
    for (const s of [-1, 1]) {
      b.limb([5.6, 14.8, s * 0.6], [4.8, 15.8, s * 2], 0.5, 0.12, pale, COAT, 4);
      ball(b, [6.9, 14.6, s * 0.82], [0.22, 0.24, 0.16], [0.04, 0.03, 0.03], [BARE_ROUGH, 0, 0, 0], 1);
    }
    if (antlers)
      for (const s of [-1, 1]) {
        const A = [BARE_ROUGH, 0, 1, 0],
          c = [0.85, 0.72, 0.5];
        const P = [
          [5.7, 15, s * 0.5],
          [4.6, 17.4, s * 1.9],
          [4.7, 19.8, s * 2.9],
          [5.9, 22, s * 3.1],
        ];
        for (let i = 0; i < 3; i++) b.limb(P[i], P[i + 1], 0.34 - i * 0.07, 0.27 - i * 0.07, c, A, 5);
        b.limb(P[1], [6.4, 18.8, s * 2.2], 0.22, 0.08, c, A, 4);
        b.limb(P[2], [6.6, 20.9, s * 3.4], 0.19, 0.07, c, A, 4);
        b.limb(P[2], [3.6, 21.6, s * 3.6], 0.19, 0.07, c, A, 4);
      }
    b.bone = [-5, 9.8, 3, 0];
    ball(b, [-5.5, 9.5, 0], [0.6, 1.1, 0.6], pale, COAT, 1);
    return b.done();
  }
  function fox() {
    const b = beast(),
      coat = (x, y, z, ny) => mul3([1, 1, 1], ny < -0.35 ? 1.5 : 1),
      white = [1.7, 2.6, 4],
      dark = [0.1, 0.08, 0.09],
      K = [BARE_ROUGH, 0, 0, 0],
      W1 = [0.95, 0.92, 0.88];
    ball(b, [0, 4, 0], [3.5, 1.45, 1.25], coat, COAT, 2);
    ball(b, [2.2, 4.1, 0], [1.6, 1.55, 1.25], coat, COAT, 2);
    ball(b, [2.9, 3.5, 0], [0.9, 1.1, 0.95], W1, K, 1);
    for (const [x, ph] of [
      [2.2, 0],
      [-2.4, 3.14],
    ])
      for (const s of [-1, 1]) {
        b.bone = [x, 3.8, 1, ph + (s > 0 ? 2.8 : 0)];
        b.limb([x, 3.8, s * 0.8], [x, 1.6, s * 0.75], 0.55, 0.34, coat, COAT, 5);
        b.limb([x, 1.7, s * 0.75], [x + 0.15, 0, s * 0.75], 0.32, 0.3, dark, K, 5);
      }
    b.bone = [2.8, 4.8, 2, 0];
    ball(b, [4, 5.6, 0], [1.35, 1.15, 1.2], coat, COAT, 2);
    b.limb(
      [4.7, 5.3, 0],
      [6.6, 4.9, 0],
      0.75,
      0.2,
      (x, y, z, ny) => (ny < 0.1 ? [1, 0.95, 0.9] : [0.95, 0.42, 0.14]),
      K,
      6,
    );
    ball(b, [6.6, 5, 0], [0.26, 0.26, 0.26], dark, K, 1);
    for (const s of [-1, 1]) {
      b.limb([3.7, 6.3, s * 0.7], [3.5, 8.1, s * 1], 0.6, 0.05, (x, y) => (y > 7.4 ? dark : [0.95, 0.42, 0.14]), K, 4);
      ball(b, [4.95, 5.85, s * 0.72], [0.18, 0.2, 0.14], dark, K, 0);
    }
    b.bone = [-3, 4.4, 3, 0];
    b.limb([-3, 4.4, 0], [-5.4, 4.6, 0], 0.5, 1.15, coat, COAT, 7);
    b.limb([-5.4, 4.6, 0], [-7.6, 5.4, 0], 1.15, 0.7, coat, COAT, 7);
    ball(b, [-8, 5.6, 0], [1.1, 0.75, 0.75], W1, K, 1);
    return b.done();
  }
  function hare() {
    const b = beast(),
      coat = (x, y, z, ny) => mul3([1, 1, 1], mix(1.12, 0.75, W.smooth(0, -0.9, ny))),
      K = [BARE_ROUGH, 0, 0, 0];
    ball(b, [-0.4, 2.3, 0], [2.3, 1.75, 1.4], coat, COAT, 2);
    ball(b, [-1.5, 2.2, 0], [1.5, 1.7, 1.5], coat, COAT, 1);
    ball(b, [-2.9, 2.6, 0], [0.7, 0.7, 0.7], [0.98, 0.98, 1], K, 1);
    b.bone = [-1.2, 1.8, 1, 3.14];
    for (const s of [-1, 1]) {
      ball(b, [-0.9, 1.1, s * 1.1], [1.3, 1, 0.5], coat, COAT, 1);
      b.limb([-0.8, 0.35, s * 1.1], [0.9, 0.25, s * 1.1], 0.36, 0.3, coat, COAT, 5);
    }
    b.bone = [1.2, 1.8, 1, 0];
    for (const s of [-1, 1]) b.limb([1.2, 1.9, s * 0.6], [1.5, 0.1, s * 0.6], 0.42, 0.28, coat, COAT, 5);
    b.bone = [1.2, 3, 2, 0];
    ball(b, [2, 3.7, 0], [1.2, 1.05, 0.95], coat, COAT, 2);
    ball(b, [3.1, 3.55, 0], [0.3, 0.25, 0.3], [0.4, 0.22, 0.22], K, 0);
    for (const s of [-1, 1]) ball(b, [2.5, 4, s * 0.75], [0.2, 0.24, 0.16], [0.04, 0.03, 0.03], K, 1);
    for (const s of [-1, 1]) {
      b.bone = [1.5, 4.4, 3, s];
      ball(b, [1, 6.2, s * 0.6], [0.42, 1.9, 0.34], coat, COAT, 1);
    }
    return b.done();
  }
  function squirrel() {
    const b = beast(),
      coat = (x, y, z, ny) => mul3([1, 1, 1], mix(1.1, 0.75, W.smooth(0, -0.9, ny))),
      K = [BARE_ROUGH, 0, 0, 0];
    ball(b, [0, 1.9, 0], [1.6, 1.25, 0.95], coat, COAT, 1);
    ball(b, [0.7, 1.6, 0], [0.8, 0.95, 0.7], [0.98, 0.92, 0.84], K, 1);
    b.bone = [-0.6, 1.2, 1, 3.14];
    for (const s of [-1, 1]) ball(b, [-0.5, 0.7, s * 0.8], [0.9, 0.7, 0.4], coat, COAT, 1);
    b.bone = [0.9, 1.4, 1, 0];
    for (const s of [-1, 1]) b.limb([0.9, 1.5, s * 0.5], [1.5, 0.1, s * 0.5], 0.28, 0.2, coat, COAT, 4);
    b.bone = [1, 2.6, 2, 0];
    ball(b, [1.7, 3.1, 0], [0.95, 0.85, 0.78], coat, COAT, 1);
    for (const s of [-1, 1]) {
      b.limb([1.4, 3.7, s * 0.4], [1.2, 4.7, s * 0.55], 0.3, 0.05, coat, COAT, 4);
      ball(b, [2.2, 3.3, s * 0.6], [0.17, 0.19, 0.12], [0.03, 0.02, 0.02], K, 0);
    }
    b.bone = [-1.3, 1.8, 3, 0];
    const P = [
        [-1.3, 1.6, 0],
        [-2.6, 2.6, 0],
        [-2.9, 4.3, 0],
        [-2.2, 5.7, 0],
        [-3, 6.4, 0],
      ],
      q = [0.5, 1, 1.2, 0.95, 0.2];
    for (let i = 0; i < 4; i++) b.limb(P[i], P[i + 1], q[i], q[i + 1], coat, COAT, 7);
    return b.done();
  }
  function duck(drake) {
    const b = beast(),
      K = [BARE_ROUGH, 0, 0, 0],
      body = drake ? [0.86, 0.84, 0.82] : [0.62, 0.44, 0.28],
      head = drake ? [0.05, 0.32, 0.18] : [0.55, 0.38, 0.24];
    ball(b, [0, 1.1, 0], [2.6, 1.35, 1.5], (x, y, z, ny) => mul3(body, 0.8 + 0.25 * Math.max(0, ny)), K, 2);
    ball(b, [1.5, 1.2, 0], [1.3, 1.15, 1.2], drake ? [0.42, 0.2, 0.12] : body, K, 1);
    b.limb([-2, 1.4, 0], [-3.6, 2.3, 0], 0.9, 0.12, drake ? [0.12, 0.12, 0.14] : body, K, 5);
    b.bone = [1.6, 1.6, 2, 0];
    b.limb([1.7, 1.4, 0], [2.2, 3.2, 0], 0.72, 0.55, head, K, 6);
    if (drake) b.limb([1.9, 2, 0], [2, 2.35, 0], 0.72, 0.7, [0.95, 0.95, 0.95], K, 6);
    ball(b, [2.4, 3.6, 0], [0.98, 0.86, 0.8], head, drake ? [BARE_ROUGH, 0.2, 0, 0] : K, 1);
    b.limb([3.1, 3.5, 0], [4.4, 3.25, 0], 0.42, 0.3, [0.95, 0.62, 0.12], K, 5);
    for (const s of [-1, 1]) ball(b, [2.8, 3.85, s * 0.6], [0.15, 0.17, 0.1], [0.02, 0.02, 0.02], K, 0);
    for (const s of [-1, 1]) {
      b.bone = [s * 1.2, 1.7, 4, s];
      ball(b, [-0.4, 1.7, s * 1.45], [1.9, 0.8, 0.35], mul3(body, 0.78), K, 1);
    }
    return b.done();
  }
  function bird() {
    // a robin, or a sparrow by its tint
    const b = beast(),
      K = [BARE_ROUGH, 0, 0, 0];
    ball(b, [0, 1.35, 0], [1.35, 1.05, 0.95], (x, y, z, ny) => mul3([1, 1, 1], 0.8 + 0.3 * Math.max(0, ny)), COAT, 1);
    ball(b, [0.55, 1.35, 0], [0.95, 0.95, 0.86], [0.92, 0.26, 0.09], K, 1);
    b.limb([-1, 1.4, 0], [-2.5, 1.7, 0], 0.42, 0.2, [0.75, 0.75, 0.75], COAT, 4);
    b.bone = [0.6, 1.9, 2, 0];
    ball(b, [0.95, 2.35, 0], [0.78, 0.72, 0.68], [1, 1, 1], COAT, 1);
    ball(b, [1.3, 2.2, 0], [0.5, 0.5, 0.5], [0.92, 0.26, 0.09], K, 1);
    b.limb([1.6, 2.35, 0], [2.2, 2.25, 0], 0.18, 0.03, [0.25, 0.2, 0.18], K, 4);
    for (const s of [-1, 1]) ball(b, [1.35, 2.55, s * 0.5], [0.13, 0.14, 0.1], [0.02, 0.02, 0.02], K, 0);
    b.bone = [0, 0, 0, 0];
    for (const s of [-1, 1]) b.limb([0.1, 0.5, s * 0.35], [0.2, -0.1, s * 0.35], 0.09, 0.09, [0.4, 0.28, 0.2], K, 3);
    for (const s of [-1, 1]) {
      b.bone = [s * 0.7, 1.7, 4, s];
      ball(b, [-0.35, 1.5, s * 0.9], [1.15, 0.65, 0.22], [0.82, 0.82, 0.82], COAT, 1);
    }
    return b.done();
  }

  // ---------- shared shader code ----------
  const TW = 28,
    TH = 22; // tiles with the mask margin, as in core.js
  const tidy = new Uint8Array(TW * TH * 4),
    tidyNow = new Float32Array(TW * TH),
    tidyTo = new Float32Array(TW * TH);
  const UNI = {},
    GRASS = ['uGA', 'uGB', 'uGTip', 'uGTip2', 'uGSeed'];
  function makeUniforms() {
    const v4 = (n) => Array.from({ length: n }, () => new T.Vector4(0, 0, 99, 0));
    UNI.uTidy = { value: new T.DataTexture(tidy, TW, TH, T.RGBAFormat) };
    UNI.uTidy.value.minFilter = UNI.uTidy.value.magFilter = T.LinearFilter;
    UNI.uDump = { value: v4(8) };
    UNI.uShock = { value: v4(4) };
    UNI.uSide = { value: 2 };
    UNI.uTurn = W.turn.uni.uTurn;
    UNI.uTurnSnow = W.turn.uni.uTurnSnow;
    UNI.uFrostT = { value: new T.Vector2() };
    UNI.uNatSun = { value: new T.Color(3, 2.6, 2) };
    UNI.uNatDir = { value: W.sunDir };
    UNI.uFrost = { value: 0 };
    for (const k of GRASS) for (const i of '01') UNI[k + '_' + i] = { value: new T.Color() }; // before and behind the front
    UNI.uGAmtT = { value: new T.Vector2(1, 1) };
    UNI.uGLenT = { value: new T.Vector2(1, 1) };
  }
  const NAT = () => `
    uniform sampler2D uMask, uTidy; uniform vec4 uDump[8], uShock[4]; uniform float uFrost, uSide; uniform vec2 uFrostT;
    vec2 natUv(vec2 w) { return (w / ${U.toFixed(4)} + ${W.M}.) / vec2(${TW}., ${TH}.); }
    vec4 natMask(vec2 w) { return texture2D(uMask, natUv(w)); }
    // Owned land, 0 to 1 over about a tile, with an uneven border.
    float natOwn(vec2 w) { vec2 t = w / ${U.toFixed(4)}; return smoothstep(.12, .88, texture2D(uTidy, natUv(w + (vec2(w3noise(t * 1.7), w3noise(t * 1.7 + 40.)) - .5) * 16.)).r); }
    float natTile(vec2 w) { return texelFetch(uTidy, ivec2(floor(w / ${U.toFixed(4)})) + ${W.M}, 0).r; }
    // Gusts: long fronts that roll over the island with the wind. 0 between them, 1 on the crest.
    float natGust(vec2 w) { vec2 a = vec2(dot(w, vec2(.912, .41)), dot(w, vec2(-.41, .912)));
      float n = w3noise(vec2(a.x * .0085 - uTime * .46, a.y * .0045 + uTime * .02) + (w3noise(w * .012 + 9.) - .5) * .9); return smoothstep(.5, .86, n); }
    // Extra bend of plants (world units per unit of height): gusts, and the blast of explosions.
    vec2 natBend(vec2 w, out float gust) { gust = natGust(w); vec2 b = vec2(.91, .41) * gust * (.05 + uWind * .5);
      for (int i = 0; i < 4; i++) { vec4 s = uShock[i]; if (s.z > 1.6) continue; vec2 d = w - s.xy; float l = length(d) + 1e-3, r = s.z * 210.; b += d / l * s.w * exp(-s.z * 2.6) * (exp(-pow((l - r) / 30., 2.)) * .55 + .2 * sin(s.z * 16. - l * .06) * exp(-l * .012) * step(l, r)); }
      return b; }
    // Size of a plant while a season turns; uSide: its set, see w3swap (terrain.js).
    float natSweep(vec2 w) { return w3swap(w, uSide); }
    float natSnow(vec2 w) { return mix(uTurnSnow.x, uTurnSnow.y, w3turnG(w)) * (1. - w3thaw(w)); }
    float natFrost(vec2 w) { return mix(uFrostT.x, uFrostT.y, w3turnG(w)); }
    // Seconds since this pine dropped its snow (99 = not lately).
    float natDump(vec2 w) { for (int i = 0; i < 8; i++) if (distance(uDump[i].xy, w) < 3.) return uDump[i].z; return 99.; }
    #define NBEND(k) { float gu; vec2 w = natBend(instanceMatrix[3].xz, gu) * (k) * max(transformed.y, 0.); transformed += transpose(mat3(instanceMatrix)) * vec3(w.x, -.25 * length(w), w.y) / max(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), 1e-4); }
    #define NSWEEP transformed *= natSweep(instanceMatrix[3].xz);
    // Wild things leave a tile that is bought: a small stretch, then they sink away.
    #define NLEAVE { float q = clamp(natTile(instanceMatrix[3].xz) * 1.7 - .7 * w3hash(instanceMatrix[3].xz), 0., 1.); transformed *= (1. + .35 * sin(min(q * 2., 1.) * 3.14)) * (1. - smoothstep(.3, 1., q)); }
    #define NDUMP { float t = natDump(instanceMatrix[3].xz); if (t < 4.) { float a = sin(t * 13.) * exp(-t * 1.7) * .07 * transformed.y; transformed.x += a; transformed.z -= a * .6; } }
`;
  // Two-sided material for merged geometry. Both sides of a leaf use the same normal.
  function surfMat(key, opt, uni = UNI) {
    const m = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide });
    W.patch(m, {
      surf: true,
      snow: 1,
      ownSnow: true,
      key: 'nature-' + key,
      uniforms: uni,
      ...opt,
      frag: 'float uSnow = natSnow(vW3P.xz); ' + (opt.frag || ''),
      vertPars: NAT() + (opt.vertPars || ''),
      fragPars: NAT() + 'uniform vec3 uNatSun, uNatDir;' + (opt.fragPars || ''),
    });
    return oneNormal(m, opt.taps);
  }
  // taps: a leaf or a blade is smaller than the soft edge of a shadow, so a few samples do (0 = the core's full filter).
  function oneNormal(m, taps = 0) {
    const patched = m.onBeforeCompile,
      full = T.ShaderChunk.shadowmap_pars_fragment,
      a = full.indexOf('float sum = 0., cnt = 0.;'),
      z = 'return mix(1., s / 14., shadowIntensity);',
      e = full.indexOf(z),
      quick =
        taps && a > 0 && e > a
          ? full.slice(0, a) +
            `float s = 0.; vec2 e = vec2(cos(phi), sin(phi)); for (int i = 0; i < ${taps}; i++) { vec2 o = e * (sqrt((float(i) + .5) / ${taps}.) * 1.3); e = w3turn1 * e; s += step(c.z + dot(g, o) - .00012, texture2D(shadowMap, c.xy + o * toUv).r); } return mix(1., s / ${taps}., shadowIntensity);` +
            full.slice(e + z.length)
          : null;
    m.onBeforeCompile = (sh) => {
      patched(sh);
      if (quick) sh.fragmentShader = sh.fragmentShader.replace('#include <shadowmap_pars_fragment>', quick);
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
      );
    };
    return m;
  }
  // Grass has 1.8 million corners. What each hands on to its pixels is the biggest part of its cost, so it is only what they
  // need: three vectors instead of seven. The shadow of the clouds is far wider than a blade and is looked up at the corners.
  function packed(m) {
    const before = m.onBeforeCompile,
      C = T.ShaderChunk,
      vary = 'varying vec4 vA, vB, vC4;\nvec3 vNormal;',
      swap = (s, pairs) =>
        pairs.reduce((t, [a, b]) => {
          if (!t.includes(a)) throw new Error(a);
          return t.replace(a, b);
        }, s),
      plain = [
        ['varying vec3 vW3P, vW3N;', 'vec3 vW3P, vW3N;'],
        ['varying vec3 vG; varying float vGt, vGs;', 'vec3 vG; float vGt, vGs;'],
        ['varying vec3 vViewPosition;', 'vec3 vViewPosition;'],
      ],
      local = ['varying vec4 vDirectionalShadowCoord', 'vec4 vDirectionalShadowCoord'];
    m.onBeforeCompile = (sh) => {
      before(sh);
      try {
        const v = swap(sh.vertexShader, [
          ...plain,
          ['#include <normal_pars_vertex>', vary],
          ['#include <shadowmap_pars_vertex>', C.shadowmap_pars_vertex],
          local,
        ]).replace(
          /}\s*$/,
          'vA = vec4(vG, vGt); vB = vec4(vNormal, w3cloud(vW3P.xz)); vC4 = vec4(vDirectionalShadowCoord[0].xyz, vGs); }',
        );
        const f = swap(sh.fragmentShader.replace('#include <shadowmap_pars_fragment>', C.shadowmap_pars_fragment), [
          ...plain,
          ['#include <normal_pars_fragment>', vary],
          local,
          [
            'void main() {',
            'void main() { vG = vA.rgb; vGt = vA.a; vNormal = vB.xyz; vGs = vC4.w; vViewPosition = vec3(0., 0., 1.); vDirectionalShadowCoord[0] = vec4(vC4.xyz, 1.);',
          ],
          ['w3cloud(vW3P.xz)', 'vB.w'],
        ]);
        sh.vertexShader = v;
        sh.fragmentShader = f;
      } catch (e) {
        console.error('W3: three.js shaders changed, the grass is drawn the slow way (' + e.message + ')');
      }
    };
    return m;
  }
  // The shadow of a moving thing needs the same movement.
  function depthMat(key, vert, wind = 0, pars = '', uni = UNI) {
    const m = new T.MeshDepthMaterial({ side: T.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, W.uniforms, uni);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${W.GLSL}\n${NAT()}\n${pars}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        ${vert}
        { mat4 m = modelMatrix * instanceMatrix; vec2 w = w3wind(m[3].xz) * ${wind.toFixed(2)} * max(transformed.y, 0.); transformed += transpose(mat3(m)) * vec3(w.x, 0., w.y) / max(dot(m[0].xyz, m[0].xyz), 1e-4); }`,
        );
    };
    m.customProgramCacheKey = () => 'nature-depth-' + key;
    return m;
  }
  const KEEP = `
    #ifdef USE_INSTANCING_COLOR
      if (abs(aSurf.x - ${BARE_ROUGH}) < .004) vColor.rgb = color.rgb;
    #endif
`;
  const FLUTTER = `if (aSurf.x > .78 && aSurf.x < .82) { float ph = (aSurf.x - .785) * 210., g = natGust((instanceMatrix * vec4(position, 1.)).xz); transformed += objectNormal * (sin(uTime * (3.1 + ph * .4) + ph * 9.) * (.1 + uWind * .7 + g * .5) + g * .25); }`;
  // Sunlight through leaves: those between us and the sun glow in a warmer version of their own colour.
  const GLOW = `if (vSurf.x > .78 && vSurf.x < .82) { float back = clamp(.42 - dot(vW3N, uNatDir), 0., 1.2), rim = pow(clamp(dot(vW3N, normalize(uNatDir * vec3(1., .4, .2) + vec3(0., .5, 0.))), 0., 1.), 3.);
      totalEmissiveRadiance += diffuseColor.rgb * mix(vec3(1.), vec3(1.3, 1.12, .5), .8) * uNatSun * (back * .13 + rim * .07) * w3cloud(vW3P.xz) * (1. - w3sn) * (1. - .6 * uWet); }`;
  // Land that is not bought yet has the same colours, only a little deeper.
  const WILD = 'diffuseColor.rgb *= mix(vec3(.93, .96, .95), vec3(1.), natOwn(vW3P.xz));';
  const SMALL = 'transformed *= 1. - smoothstep(.2, .5, natMask(instanceMatrix[3].xz).a);'; // small things vanish where a tower stands
  const BONES = `attribute vec4 aBone, aAnim; void natBones(inout vec3 p) {
      if (aBone.z < .5) return; vec2 q = p.xy - aBone.xy; float a = 0.;
      if (aBone.z < 1.5) a = sin(aAnim.x + aBone.w) * aAnim.y; else if (aBone.z < 2.5) a = aAnim.z; else if (aBone.z < 3.5) a = (sin(uTime * 2.3 + aBone.w + instanceMatrix[3].x) * .12 + max(0., sin(uTime * .9 + instanceMatrix[3].z)) * .1) + aAnim.w * .8;
      else { float w = aAnim.w * sin(uTime * 34. + instanceMatrix[3].x) * 1.3 + aAnim.w * .5; vec2 r = p.zy - vec2(aBone.x, aBone.y); w *= aBone.w; p.zy = vec2(aBone.x, aBone.y) + vec2(r.x * cos(w) - r.y * sin(w), r.x * sin(w) + r.y * cos(w)) + vec2(aBone.w * aAnim.w * .8, 0.); return; }
      p.xy = aBone.xy + vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a)); }`;
  // The materials of everything that changes with the season, once for each side of the front (same shaders, other uSide).
  function plantMaterials(side) {
    const uni = { ...UNI, uSide: { value: side } },
      M = { side: uni.uSide },
      base = { frag: WILD };
    const make = (k, opt, vert, wind) => {
      M[k] = surfMat(k, { ...opt, wind }, uni);
      if (vert !== null) M[k].userData.depth = depthMat(k, vert, wind, '', uni);
    };
    make(
      'tree',
      { ...base, emissive: GLOW, taps: 6, vert: `${KEEP}${FLUTTER} NDUMP NBEND(.55) NSWEEP` },
      'NDUMP NBEND(.55) NSWEEP',
      0.3,
    );
    make(
      'treeW',
      { ...base, emissive: GLOW, taps: 6, vert: `${KEEP}${FLUTTER} NBEND(1.2) NSWEEP NLEAVE` },
      'NBEND(1.2) NSWEEP NLEAVE',
      0.5,
    );
    // Snow on the boughs: slides down and outward when a pine shakes it off, then slowly gathers again.
    const slide = `{ float t = natDump(instanceMatrix[3].xz), l = w3hash(floor(position.xz * .35) + floor(position.y * .2)) * .7, q = max(t - l, 0.); if (t < 98.) { float back = smoothstep(9., 26., t); transformed.y -= min(q * q * 34., position.y) * (1. - back); transformed.xz *= 1. + min(q, .5) * .35 * (1. - back); transformed = mix(transformed, position, back); if (q * q * 34. > position.y && back <= 0.) transformed *= 0.; } } `;
    make(
      'pads',
      {
        snow: 0,
        vert: `${slide} NDUMP NBEND(.55) NSWEEP`,
        frag: 'diffuseColor.rgb += vec3(.9, .85, .75) * step(.982, w3hash(floor(vW3P.xz * 1.7) + floor(vW3P.y * 1.7))) * pow(max(sin(uTime * 1.3 + w3hash(floor(vW3P.xz * 1.7)) * 40.), 0.), 6.);',
      },
      `${slide} NDUMP NBEND(.55) NSWEEP`,
      0.3,
    );
    make('propS', { ...base, vert: `${KEEP} NSWEEP NLEAVE` }, 'NSWEEP NLEAVE', 0);
    M.lights = surfMat(
      'lights',
      {
        snow: 0,
        vert: KEEP + 'NSWEEP',
        emissive:
          'totalEmissiveRadiance *= .45 + .75 * smoothstep(-.4, .7, sin(uTime * (.9 + fract(vColor.r * 7.) * .7) + dot(floor(vW3P * .3), vec3(1.7, 2.3, 3.1))));',
      },
      uni,
    );
    make('small', { ...base, taps: 4, vert: `${KEEP} ${SMALL} NBEND(2.6) NSWEEP` }, null, 0.9);
    make('smallW', { ...base, taps: 4, vert: `${KEEP} ${SMALL} NBEND(2.6) NSWEEP NLEAVE` }, null, 0.9);
    // Petals and leaves that sail down from the crowns, lie on the ground for a while and fade. The instance holds the start.
    M.fall = surfMat(
      'fall',
      {
        ...base,
        snow: 0,
        vert: `{ float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.5), f = fract(uTime * (.05 + .035 * ph) + ph * 7.), p = min(f / .6, 1.), s = smoothstep(0., .05, f) * smoothstep(1., .9, f), a = (1. - p) * (14. + 20. * ph), sw = 1. - p * p;
      vec3 q = transformed * s; float tw = a * .6 + ph * 6.; q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz; q.xz = mat2(cos(tw), sin(tw), -sin(tw), cos(tw)) * q.xz;
      vec2 end = (instanceMatrix[3].xz + p * (vec2(10., 4.) + vec2(90., 40.) * uWind)); float fl = natMask(end).g > .6 ? ${WATER_Y.toFixed(1)} : -.3;
      transformed = q + vec3(sin(a * .55) * 5. * sw, mix(0., fl + .8 - instanceMatrix[3].y, p), cos(a * .4) * 4. * sw) + vec3(p * (10. + uWind * 90.), 0., p * (4. + uWind * 40.)); transformed = mix(vec3(end.x - instanceMatrix[3].x, transformed.y, end.y - instanceMatrix[3].z), transformed, natSweep(instanceMatrix[3].xz)); }`,
      },
      uni,
    );
    // The ones that lie on the ponds turn and drift; they fade near the bank.
    M.float = surfMat(
      'float',
      {
        snow: 0,
        vert: `{ float ph = w3hash(instanceMatrix[3].xz), a = uTime * (.08 + .1 * ph) * (ph > .5 ? 1. : -1.) + ph * 40.; vec2 o = vec2(sin(uTime * .05 + ph * 50.) * 15. + sin(uTime * .13 + ph * 90.) * 5., cos(uTime * .043 + ph * 70.) * 15. + cos(uTime * .11 + ph * 30.) * 5.) + vec2(.91, .41) * natGust(instanceMatrix[3].xz) * 7.;
      transformed.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * transformed.xz; transformed *= smoothstep(.75, .97, natMask(instanceMatrix[3].xz + o).g) * natSweep(instanceMatrix[3].xz); transformed.xz += o; transformed.y += sin(uTime * 1.3 + ph * 20.) * .12; }`,
      },
      uni,
    );
    return M;
  }
  function makeMaterials() {
    const base = { frag: WILD };
    SETS = [0, 1].map(plantMaterials);
    STAYS = plantMaterials(2);
    MATS.solid = surfMat('solid', { ...base, vert: KEEP });
    MATS.prop = surfMat('prop', {
      ...base,
      vert: `${KEEP} NLEAVE`,
      emissive:
        'if (vSurf.z > .3) totalEmissiveRadiance *= .82 + .18 * sin(uTime * 2.3 + vW3P.x * .4) * sin(uTime * 1.3 + vW3P.z * .3);',
    });
    MATS.prop.userData.depth = depthMat('prop', 'NLEAVE');
    MATS.hang = surfMat('hang', {
      ...base,
      vert: `${KEEP} { float a = (sin(uTime * 1.35 + instanceMatrix[3].x) * (.1 + uWind * .5)) + natGust(instanceMatrix[3].xz) * uWind * 1.2, d = -position.y; transformed.x += sin(a) * d; transformed.y += (1. - cos(a)) * d; }`,
    });
    MATS.beast = surfMat('beast', {
      snow: 0,
      vertPars: BONES,
      vert: `${KEEP} natBones(transformed);`,
      emissive: 'totalEmissiveRadiance *= uFrost * (1.6 + .5 * sin(uTime * 1.7));',
    });
    MATS.beast.userData.depth = depthMat('beast', 'natBones(transformed);', 0, BONES);
    MATS.bits = surfMat('bits', { snow: 0 });
    // Grass. aN holds what never changes for a tuft: tone of the ground, tone of the tips, height of the field, lift.
    const g = (MATS.grass = new T.MeshStandardMaterial({ roughness: 0.95, side: T.DoubleSide }));
    W.patch(g, {
      key: 'nature-grass',
      snow: 0,
      wind: 1.7,
      uniforms: UNI,
      vertPars: `${NAT()} attribute vec4 aN; attribute float aR; uniform vec3 ${GRASS.flatMap((k) => [k + '_0', k + '_1']).join(', ')}; uniform vec2 uGAmtT, uGLenT; varying vec3 vG; varying float vGt, vGs;`,
      vert: `{ vec2 o = instanceMatrix[3].xz; float sk = w3turnG(o), uGAmt = mix(uGAmtT.x, uGAmtT.y, sk), uGLen = mix(uGLenT.x, uGLenT.y, sk), uFrost = mix(uFrostT.x, uFrostT.y, sk); vec3 ${GRASS.map((k) => `${k} = mix(${k}_0, ${k}_1, sk)`).join(', ')};
        vec4 mk = natMask(o); float rr = aR;
        float own = smoothstep(.1, .9, texture2D(uTidy, natUv(o + (fract(vec2(rr * 7.3, rr * 13.7)) - .5) * 15.)).r);          // every tuft decides for itself: a feathered border
        bool wild = uv.y > 1.5; float shade = fract(uv.y), field = aN.z, keep = step(rr, uGAmt) * (1. - smoothstep(.12, .5, mk.a));
        float len = uGLen * mix(.98 + .5 * field, .8, own) * (1. - .55 * smoothstep(.0, .3, mk.r)) * (wild ? mix(1., .5, own) : 1.);
        transformed *= keep; transformed.y = transformed.y * len + aN.w * (1. - mk.b) * keep;
        vec3 ground = mix(uGA, uGB, aN.x), tip = mix(uGTip, uGTip2, smoothstep(.35, .75, aN.y + shade * .4)); float hgt = min(uv.x, 1.);
        vG = mix(ground * .8, tip, hgt * hgt * (.55 + .45 * shade)) * (.9 + .2 * rr); if (uv.x > 1.2) vG = mix(uGSeed * (.8 + .4 * shade), vG, own);
        vec3 deep = vG * mix(vec3(.72, .86, .74), vec3(.86, .92, .70), field); deep = mix(deep, vG * vec3(.90, .96, 1.02), uFrost);                       // wild land: the same green, deeper and warmer
        vG = mix(deep, vG * (1. + .035 * smoothstep(-.25, .25, sin(o.x * ${(6.2832 / U).toFixed(5)})) * hgt), own);           // a lawn with faint stripes of the mower
        float gust = 0.; vec2 w = natBend(o, gust) * 3.6 * keep * max(transformed.y, 0.); transformed += transpose(mat3(instanceMatrix)) * vec3(w.x, -.25 * length(w), w.y) / max(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), 1e-4);
        vG = mix(vG, mix(vG, uGTip2, .75) * 1.18, gust * hgt * mix(.62, .34, own) * (.4 + min(uWind * 2.4, .6)));   // the pale back of the blades runs with the gust
        vGt = hgt; vGs = mix(uTurnSnow.x, uTurnSnow.y, sk); if (vGs > .01) { float th = w3thaw(o); vG = mix(vG, mix(vec3(.11, .27, .05), vec3(.42, .64, .14), hgt) * (.85 + .3 * rr), th * vGs); vGs *= 1. - th; } if (uHearth.w > .01) vG += vec3(.10, .75, .32) * w3root(o) * (1. - .75 * own) * (.3 + hgt); if (uTurn < 2.) { float q = w3turn(o); vG *= 1. + .5 * hgt * smoothstep(0., .3, q) * smoothstep(.8, .3, q); } }`, // lit along the front
      fragPars: 'varying vec3 vG; varying float vGt, vGs;',
      frag: 'diffuseColor.rgb = mix(vG, vec3(.84, .9, 1.), vGs * smoothstep(.25, .95, vGt) * .8);',
    });
    packed(oneNormal(g, 4));

    // Soft light and air. aK.x: 0 halo, 1 flame, 2 smoke, 3 bee, 4 light on the ground. aK.y size, aK.z phase, aK.w strength.
    MATS.air = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: { ...W.uniforms, ...UNI },
      vertexShader: `${W.GLSL} ${NAT()} attribute vec3 aAt, aC; attribute vec4 aK; varying vec2 vQ; varying vec4 vK; varying vec3 vC; varying vec3 vP;
        void main() { vQ = position.xy; vK = aK; vC = aC; float gone = 1. - smoothstep(0., .7, natTile(aAt.xz)); vec3 at = aAt; vec2 s = vec2(aK.y); vP = at; vK.w *= gone;
          if (aK.x > .5 && aK.x < 1.5) { s *= vec2(.62, 1.25); at.y += aK.y * .9; }
          if (aK.x > 1.5 && aK.x < 2.5) { float f = fract(uTime * .13 + aK.z); at += vec3(f * f * (14. + uWind * 90.) + sin(uTime + f * 9.) * 1.5 * f, f * 46., f * f * (6. + uWind * 40.)); s *= .35 + 1.5 * f; vK.w *= smoothstep(0., .12, f) * smoothstep(1., .35, f); }
          if (aK.x > 2.5 && aK.x < 3.5) { float t = uTime * (1.2 + aK.z) + aK.z * 60.; at += vec3(sin(t) * 9. + sin(t * 2.3) * 4., 2. + sin(t * 1.7) * 4., cos(t * .9) * 9. + cos(t * 2.9) * 3.); vK.w *= 1. - uFrost; }
          vec4 p = viewMatrix * vec4(at, 1.);
          if (aK.x > 3.5) p = viewMatrix * vec4(at + vec3(position.x, 0., position.y) * s.x, 1.);
          else { p.xy += position.xy * s; p.z += aK.x < .5 ? 6. : 3.; }
          if (vK.w < .004) p = vec4(9., 9., 9., 1.);
          gl_Position = projectionMatrix * p; }`,
      fragmentShader: `${W.GLSL} varying vec2 vQ; varying vec4 vK; varying vec3 vC; varying vec3 vP;
        void main() { float r = length(vQ), a = 0.; vec3 c = vC;
          if (vK.x < .5) { float s = max(0., 1. - r); c *= s * s * s * vK.w * (.86 + .14 * sin(uTime * 7. + vK.z * 40.) * sin(uTime * 3.1 + vK.z * 9.)); }
          else if (vK.x < 1.5) { vec2 q = vQ; float y = q.y * .5 + .5; q.x += (w3noise(vec2(q.x * 1.5 + vK.z * 9., y * 2.4 - uTime * 2.6)) - .5) * 1.3 * y; float n = w3noise(vec2(q.x * 3. + vK.z * 30., y * 3. - uTime * 3.4)), w = (1. - y) * .62 * smoothstep(0., .16, y) + .04, d = smoothstep(w, w * .2, abs(q.x) + n * .22 * y) * smoothstep(1., .45, y + n * .4); if (d < .02) discard;
            c = mix(vec3(1.6, .28, .03), vec3(4.2, 2.2, .6), smoothstep(.25, .95, d * (1.25 - y))) * d; a = d * .6; c *= vK.w; }
          else if (vK.x < 2.5) { float n = w3noise(vQ * 1.6 + vK.z * 20. + uTime * .2); a = smoothstep(1., .1, r + n * .5) * vK.w; c *= a; }
          else if (vK.x < 3.5) { a = smoothstep(1., .5, r) * vK.w; c *= a; }
          else { float s = max(0., 1. - r); c *= s * s * vK.w * (.9 + .1 * sin(uTime * 7. + vK.z * 40.)); }
          gl_FragColor = vec4(c, a); }`,
    });
    // What hangs in the air, by season (uMoteK): diamond dust and blown snow, pollen, seeds in the sun, golden dust.
    MATS.motes = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: {
        ...W.uniforms,
        ...UNI,
        uMoteC: (UNI.uMoteC = { value: new T.Color() }),
        uEmber: (UNI.uEmber = { value: 0 }),
      },
      vertexShader: `${W.GLSL} ${NAT()} attribute vec3 aS; uniform float uEmber; varying vec2 vQ; varying float vK;
        void main() { vQ = position.xy; float low = step(aS.y, .45) * uFrost * step(uEmber, .5); vec2 span = vec2(${(24 * U).toFixed(1)}, ${(18 * U).toFixed(1)}), dr = vec2(1., .45) * uTime * (3. + 5. * aS.y + uWind * 50. + low * 44.);
          vec2 w = mod(vec2(fract(aS.x * 7.13), fract(aS.z * 3.71)) * span + dr + vec2(sin(uTime * .31 + aS.x * 40.), cos(uTime * .27 + aS.z * 40.)) * 14., span) - ${U.toFixed(1)};
          float g = natGust(w), y = mix(4. + 44. * fract(aS.y * 5.3) + 5. * sin(uTime * .5 + aS.x * 30.), 1. + 7. * g * fract(aS.x * 11.), low), up = fract(aS.y * 5.3 + uTime * (.045 + .05 * aS.x)); if (uEmber > .5) y = 2. + 74. * up; float tw = pow(max(sin(uTime * (1.3 + 1.6 * aS.x) + aS.z * 60.), 0.), mix(5., 16., uFrost)); if (uEmber > .5) tw = (.45 + .55 * sin(uTime * (5. + 6. * aS.x) + aS.z * 60.)) * smoothstep(1., .5, up) * smoothstep(0., .06, up) * step(aS.y, .7);
          vK = mix(tw, g * .22 * (.4 + uWind * 2.), low) * step(w3island(w / ${U.toFixed(4)}), -.2) * (1. - .7 * uWet);
          vec4 p = viewMatrix * vec4(w.x, y, w.y, 1.); vec2 s = mix(vec2(.55 + .9 * tw), vec2(5.5, .5), low) * mix(1.25, 1., uFrost); vec2 q = position.xy * s; if (low > .5) q = mat2(.9, -.42, .42, .9) * q; p.xy += q; gl_Position = vK < .01 ? vec4(9.) : projectionMatrix * p; }`,
      fragmentShader: `uniform vec3 uMoteC; varying vec2 vQ; varying float vK; void main() { float s = max(0., 1. - length(vQ)); gl_FragColor = vec4(uMoteC * s * s * vK, 1.); }`,
    });
    // Footprints in the snow, and rings and wakes on the ponds. aM: age, kind (0 print, 1 ring, 2 wake), strength, -.
    MATS.marks = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: { ...W.uniforms, ...UNI },
      vertexShader:
        'attribute vec4 aM; varying vec4 vM; varying vec2 vQ; void main() { vM = aM; vQ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float uSnow; varying vec4 vM; varying vec2 vQ; void main() { float r = length(vQ);
        if (vM.y < .5) { float a = smoothstep(1., .5, r) * vM.z * uSnow; gl_FragColor = vec4(vec3(.2, .26, .5), a * .75); }
        else if (vM.y < 1.5) { float q = clamp(vM.x, 0., 1.), k = smoothstep(.16, .0, abs(r - q * .9)) * (1. - q) * vM.z; gl_FragColor = vec4(vec3(.8, .95, 1.), k * .7); }
        else { float v = abs(abs(vQ.y) - (.62 - vQ.x * .38) * .8), k = smoothstep(.2, .0, v) * smoothstep(-1., .4, vQ.x) * smoothstep(1., .8, vQ.x) * vM.z; gl_FragColor = vec4(vec3(.85, .97, 1.), k * .6); } }`,
    });
  }

  function makeShapes() {
    [GEO.pine, GEO.pinePads] = conifer({ H: 44, r: 11, seed: 5, rows: 12 });
    [GEO.spruce, GEO.sprucePads] = conifer({ H: 56, r: 9.6, seed: 9, rows: 16, y0: 6, droop: 0.5 });
    [GEO.sapling, GEO.saplingPads] = conifer({ H: 24, r: 7.6, seed: 14, rows: 8, y0: 3, trunk: 1.1 });
    [GEO.fir, GEO.firPads] = conifer({ H: 84, r: 25, seed: 77, rows: 19, y0: 8, trunk: 3.4, droop: 0.42, full: 0.95 });
    GEO.firLights = firLights(84, 25);
    GEO.bare = bareTree(12);
    GEO.bare2 = bareTree(19, 15);
    GEO.oak = broad({
      trunk: 2.1,
      y: 11,
      seed: 21,
      lumps: [
        [0, 20, 0, 9.2],
        [7.6, 16.4, 2, 6.4],
        [-7.4, 17, 1.4, 6.6],
        [1.4, 16, 7.4, 6.2],
        [-1.6, 17, -7, 6.2],
        [3, 26.6, -1.4, 6],
        [-3.6, 25, 1.6, 5.4],
      ],
    });
    GEO.round = broad({
      trunk: 1.6,
      y: 12,
      seed: 27,
      lumps: [
        [0, 21.5, 0, 9.2, 0.98],
        [3.4, 28, 2, 5.8, 0.9],
        [-4, 25, 1, 5.6, 0.9],
        [4.6, 18, 4.4, 5, 0.85],
        [-4, 17.4, 4.6, 4.8, 0.85],
        [2, 18, -6, 5],
      ],
    });
    GEO.spread = broad({
      trunk: 1.8,
      y: 13,
      seed: 33,
      bend: 1.8,
      wood: 0x5b3a30,
      size: 1.1,
      slim: 0.72,
      dens: 1.15,
      lumps: [
        [0, 23, 0, 7.4, 0.68],
        [9.4, 19.6, 2.4, 5.6, 0.62],
        [-9, 21, 0.6, 5.8, 0.62],
        [2, 19, 9.2, 5.4, 0.62],
        [-2.4, 21, -8.6, 5.4, 0.62],
        [4.2, 27.4, -2.4, 5.2, 0.7],
        [-3.8, 28, 2.6, 5, 0.7],
        [7, 24, -6, 4, 0.7],
      ],
    });
    GEO.maple = broad({
      trunk: 1.8,
      y: 11,
      seed: 39,
      wood: 0x5a3b2c,
      dens: 1.1,
      slim: 0.7,
      lumps: [
        [0, 19, 0, 8.6, 0.8],
        [6.8, 16.6, 3, 5.6, 0.78],
        [-7, 17.4, 2, 5.6, 0.78],
        [0, 17, -6.8, 5.4],
        [1, 16.2, 7.4, 5, 0.75],
        [0.8, 26.4, 0.6, 6.4, 0.9],
        [-0.6, 33.4, -0.2, 4, 1.1],
      ],
    });
    GEO.poplar = broad({
      trunk: 1.3,
      y: 8,
      seed: 45,
      bend: 0.2,
      size: 1,
      lumps: [
        [0, 14, 0, 5, 1.1],
        [0.8, 21.6, 0.6, 5.3, 1.2],
        [-0.6, 30, -0.4, 4.6, 1.3],
        [0.2, 38.6, 0.1, 3, 1.6],
      ],
    });
    GEO.birch = birch();
    GEO.bush = bush(51, false);
    GEO.berry = bush(57, true);
    const OAK = { seed: 91, H: 74, spread: 34, trunk: 5.2, wood: 0x6a4a34 },
      FLOWER = { seed: 97, H: 62, spread: 37, trunk: 4.4, wood: 0x4e322c };
    GEO.heroOak = hero({ ...OAK, leafy: true, dens: 0.8, size: 1.5, puff: 1.08, flat: 0.74 });
    GEO.heroOakBare = hero({ ...OAK, leafy: false });
    GEO.heroBloom = hero({ ...FLOWER, leafy: true, dens: 0.95, size: 1.35, puff: 1.12, flat: 0.62, slim: 0.74 });
    GEO.swing = swing(17);
    {
      const b = new Build();
      lantern(b, 0, 0, 0, 1.15);
      GEO.lamp = b.done();
    }
    GEO.rocks = [
      boulders(61, [
        [-3.5, -3.5, 0, 12, 1.25],
        [7, 1, 0, 8.6, 0.95],
        [-5, 8, 0, 6.6, 0.8],
        [4, 9.4, 0, 3.8, 0.8],
        [11.4, 9.6, 0, 2.4, 0.8],
        [-11.4, 4, 0, 3, 0.8],
      ]),
      boulders(67, [
        [0, -4, 0, 9.6, 1.75],
        [-7.4, 2.4, 0, 7.4, 1.15],
        [7, 4.4, 0, 7.8, 0.85],
        [-1, 9.4, 0, 4.8, 0.8],
        [10.4, -5, 0, 3.6, 0.9],
        [-10.6, 10, 0, 2.2, 0.8],
      ]),
      boulders(73, [
        [4, -4, 0, 10.4, 1.05],
        [-6.4, -1.4, 0, 8.8, 1.3],
        [1, 7.4, 0, 7.2, 0.7],
        [-9, 8.4, 0, 3.8, 0.8],
        [10.6, 6.6, 0, 3.4, 0.8],
      ]),
    ];
    Object.assign(
      GEO,
      W3.biomeShapes({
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
      }),
    );
    const T3 = [
        [8, 5.6, 2.3, 0.3, 2],
        [6, 7, 1.8, 0.26, 6],
        [9, 4.2, 2.7, 0.36, 9],
      ],
      TALL = [7, 11.5, 2.4, 0.3, 4]; // near: bent blades; far: one triangle a blade
    GEO.tuft = [...T3.map((a) => tuft(...a, false, false)), tuft(...TALL, true, false)];
    GEO.tuftFar = [...T3.map((a) => tuft(...a, false, true)), tuft(...TALL, true, true)];
    GEO.fern = fern();
    GEO.daisy = daisies();
    GEO.tulip = tulips();
    GEO.spike = spikes();
    GEO.leaf = leaf();
    GEO.mushroom = mushrooms();
    GEO.reeds = reeds();
    GEO.lily = lilies();
    GEO.pebbles = pebbles();
    for (const k in SCENES) GEO['s_' + k] = SCENES[k]();
    GEO.spots = SPOTS.map((f) => f && f());
    GEO.spots[2] = GEO.spots[1];
    GEO.crops = CROPS.map((f) => f());
    GEO.boat = rowboat();
    GEO.deer = deer(false);
    GEO.stag = deer(true);
    GEO.fox = fox();
    GEO.hare = hare();
    GEO.squirrel = squirrel();
    GEO.duck = duck(false);
    GEO.drake = duck(true);
    GEO.bird = bird();
    {
      const b = new Build();
      b.add(new T.IcosahedronGeometry(1, 0), [1, 1, 1], [0.8, 0, 0, 0], (p) => [p[0], p[1] * 0.7, p[2] * 0.8]);
      GEO.bit = b.done();
    }
    {
      const g = new T.BufferGeometry();
      g.setAttribute(
        'position',
        new T.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0, -1], 3),
      );
      g.userData.keep = true;
      GEO.mark = g;
    }
  }

  // ---------- placement ----------
  const isWater = (c, r) => BLOCKS[c + ',' + r] === 'water';
  const isPath = (game, c, r) => game.path.cells.has(c + ',' + r);
  const inMap = (c, r) => c >= 0 && r >= 0 && c < W.COLS && r < W.ROWS;
  // Where gates and the keep stand: the start of every road, and the end they share.
  const endsOf = (game) => {
    const p = game.path.points;
    return [...(game.path.lanes || [game.path]).map((l) => l.points[0]), p[p.length - 1]];
  };
  const hot = () => W.look(W.biome).kind?.[0] > 0; // water is fire here: nothing floats, drinks or grows at its edge
  const pick = (a, h) => a[Math.min(a.length - 1, Math.floor(h * a.length))];
  const NB8 = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
  ];
  const tintOf = (hex, h) => {
    const c = new T.Color(hex),
      q = {};
    c.getHSL(q);
    return c.setHSL((q.h + (h - 0.5) * 0.035 + 1) % 1, q.s, Math.min(0.95, q.l * (0.9 + 0.2 * ((h * 7) % 1)))).getHex();
  };
  function put(group, geo, mat, list, opt) {
    if (!list.length) return null;
    const im = W.instances(geo, mat, list, opt);
    if (mat.userData.depth) im.customDepthMaterial = mat.userData.depth;
    group.add(im);
    return im;
  }
  function put2(group, geo, mat, list, fn, opt = {}) {
    // like W.instances, with free placement
    if (!list.length) return null;
    const im = new T.InstancedMesh(geo, mat, list.length),
      d = new T.Object3D();
    list.forEach((o, i) => {
      d.scale.set(1, 1, 1);
      d.rotation.set(0, 0, 0, 'YXZ');
      fn(d, o);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    });
    im.castShadow = opt.cast !== false;
    im.receiveShadow = true;
    im.frustumCulled = false;
    im.userData.still = !!opt.still;
    group.add(im);
    return im;
  }
  const tints = (im, list) => {
    const c = new T.Color();
    if (im) list.forEach((o, i) => im.setColorAt(i, c.set(o.tint)));
  };
  // Distance (tiles) from a point to the nearest road tile, up to about 1.
  function roadDist(game, x, y) {
    const c = Math.floor(x),
      r = Math.floor(y);
    let d = 9;
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        if (isPath(game, c + i, r + j))
          d = Math.min(d, Math.hypot(Math.max(c + i - x, 0, x - c - i - 1), Math.max(r + j - y, 0, y - r - j - 1)));
    return d;
  }
  const land = (x, y, sd = -0.5) =>
    W.islandSD(x, y) < sd && W.maskAt('path', x, y) < 0.05 && W.maskAt('water', x, y) < 0.05;

  // Everything that is fixed for a map: where the hero trees and the set pieces stand.
  let cur = null,
    next = null,
    pines = []; // the plants that stand, those of the coming season, and the conifers of cur
  let plan = { scenes: [], heroes: [], lights: [] };
  // It depends on the land the game started with, not on what was bought since (owned keeps the order of buying).
  function makePlan(game) {
    const home = new Set([...game.owned].slice(0, Math.max(1, game.owned.size - (game.cleared || 0))));
    const P = (plan = { scenes: [], heroes: [], lights: [], spots: [], taken: new Set() }),
      seed = (game.mapSeed || 0) % 977,
      rnd = (c, r, k) => hash(c + seed, r, 2000 + k),
      pts = endsOf(game);
    const ends = (x, y) => Math.min(...pts.map((p) => Math.hypot(p.x - x, p.y - y)));
    // Hero trees take over a forest tile each: far from the gate and the keep, and with no road or home behind them.
    const woods = Object.keys(BLOCKS)
      .filter((k) => BLOCKS[k] === 'forest')
      .map((k) => {
        const [c, r] = k.split(',').map(Number);
        let s = rnd(c, r, 1) * 2 + (ends(c + 0.5, r + 0.5) < 4 ? -8 : 0) - 0.05 * (c + r);
        for (let i = 0; i < 3; i++)
          for (let j = -1; j < 2; j++) {
            const cc = c - i + Math.max(0, j),
              rr = r - i - Math.min(0, j);
            if (isPath(game, cc, rr)) s -= 5;
            else if (home.has(cc + ',' + rr)) s -= 1;
          }
        return { c, r, k, s: s + (home.has(k) ? -3 : 0) };
      })
      .sort((a, b) => b.s - a.s);
    for (const w of woods)
      if (P.heroes.length < 2 && P.heroes.every((h) => Math.hypot(h.c - w.c, h.r - w.r) > 4.5)) P.heroes.push(w);
    P.hero = new Map(P.heroes.map((h, i) => [h.k, i]));
    // A pier with a boat at a pond out in the wild.
    let best = null;
    for (const k in BLOCKS)
      if (BLOCKS[k] === 'water') {
        const [c, r] = k.split(',').map(Number);
        if (home.has(k)) continue;
        EDGE_NB.forEach(([dx, dy]) => {
          const lc = c - dx,
            lr = r - dy,
            far = isWater(c + dx, r + dy);
          if (!inMap(lc, lr) || BLOCKS[lc + ',' + lr] || home.has(lc + ',' + lr) || isPath(game, lc, lr)) return;
          const s = rnd(c, r, 2) + (far ? 2 : 0) + (dx + dy > 0 ? 0.6 : 0);
          if (!best || s > best.s) best = { s, c, r, dx, dy, lc, lr, far };
        });
      }
    for (const k of GROUNDS.keys()) P.taken.add(k); // special ground stays bare (grounds.js)
    if (best && !hot()) {
      const x = best.c + 0.5 - best.dx * 0.42,
        y = best.r + 0.5 - best.dy * 0.42;
      P.scenes.push({ kind: 'pier', x, y, c: best.lc, r: best.lr, yaw: Math.atan2(-best.dy, best.dx), flat: true });
      P.taken.add(best.lc + ',' + best.lr);
      P.boat = {
        x: best.c + 0.5 + best.dx * (best.far ? 0.5 : 0.1) - best.dy * 0.34,
        y: best.r + 0.5 + best.dy * (best.far ? 0.5 : 0.1) + best.dx * 0.34,
        yaw: Math.atan2(-best.dy, best.dx) + 0.5,
      };
      if (W.maskAt('water', P.boat.x, P.boat.y) < 0.9) P.boat = { x: best.c + 0.5, y: best.r + 0.5, yaw: 0.7 };
    }
    // Set pieces: each looks for the free tile that suits it best, well apart from the others.
    const near = (c, r, type) => NB8.reduce((n, [dx, dy]) => n + (BLOCKS[c + dx + ',' + (r + dy)] === type ? 1 : 0), 0),
      free = [];
    for (let r = 0; r < W.ROWS; r++)
      for (let c = 0; c < W.COLS; c++) {
        const k = c + ',' + r;
        if (
          !BLOCKS[k] &&
          !RUINS.has(k) &&
          !home.has(k) &&
          !P.taken.has(k) &&
          roadDist(game, c + 0.5, r + 0.5) > 1 &&
          ends(c + 0.5, r + 0.5) > 2.3 &&
          [
            [-0.55, 0],
            [0.55, 0],
            [0, 0.55],
            [0, -0.55],
          ].every(([a, b]) => W.islandSD(c + 0.5 + a, r + 0.5 + b) < -0.55)
        )
          free.push([c, r]);
      }
    const front = (c, r) => (c + r) / 38; // toward the camera, where small things show best
    const LIKE = {
      stilts: (c, r) => near(c, r, 'water') * 0.5 + front(c, r),
      boardwalk: (c, r) => near(c, r, 'water') * 0.5,
      nets: (c, r) => near(c, r, 'water') * 0.3 + front(c, r),
      vent: (c, r) => near(c, r, 'water') * 0.2 + front(c, r),
      ruin: (c, r) => near(c, r, 'forest') * 0.2 + front(c, r) * 0.6,
      stump: (c, r) => near(c, r, 'forest') * 0.4 + front(c, r) * 0.6,
      columns2: (c, r) => near(c, r, 'rock') * 0.2 + front(c, r) * 0.6,
      statue: (c, r) => front(c, r) * 1.6,
      deadlamp: (c, r) => (EDGE_NB.some(([dx, dy]) => home.has(c + dx + ',' + (r + dy))) ? 0.8 : 0) + front(c, r) * 0.4,
    };
    let want = [
      ['camp', (c, r) => near(c, r, 'forest') * 0.3 + front(c, r)],
      ['woodpile', (c, r) => near(c, r, 'forest') * 0.7],
      ['hives', (c, r) => W.noise((c + 0.5) * 0.3 + 60, (r + 0.5) * 0.3 + 5) * 2],
      ['scarecrow', (c, r) => 1 - near(c, r, 'forest') * 0.4 + front(c, r) * 0.5],
      ['spot', (c, r) => front(c, r) * 2],
      ['stones', (c, r) => near(c, r, 'rock') * 0.3 - front(c, r)],
      ['trunk', (c, r) => near(c, r, 'forest') * 0.5],
      ['well', () => 0],
      ['haycart', (c, r) => front(c, r)],
      ['thicket', (c, r) => near(c, r, 'forest') * 0.4],
      ['spot', () => 0],
      ['signpost', (c, r) => (EDGE_NB.some(([dx, dy]) => home.has(c + dx + ',' + (r + dy))) ? 2 : 0)],
      ['thicket', (c, r) => near(c, r, 'rock') * 0.5],
      ['copse', (c, r) => 1 - front(c, r)],
      ['copse', () => 0],
      ['copse', () => 0],
      ['thicket', () => 0],
    ];
    {
      const own = W.look(W.biome).want;
      if (own) want = own.map((k) => [k, LIKE[k] || want.find((w) => w[0] === k)?.[1] || (() => 0)]);
    }
    want.forEach(([kind, like], i) => {
      let top = null;
      for (const [c, r] of free) {
        const d = Math.min(
          9,
          ...P.scenes.map((s) => Math.hypot(s.c - c, s.r - r)),
          ...P.heroes.map((h) => Math.hypot(h.c - c, h.r - r) + 0.8),
        );
        if (d < 2.2) continue;
        const s = like(c, r) + rnd(c, r, 10 + i) * 1.1 + Math.min(d, 4) * 0.2;
        if (!top || s > top.s) top = { s, c, r };
      }
      if (top) {
        let x = top.c + 0.5,
          y = top.r + 0.5;
        for (const [dx, dy] of EDGE_NB)
          if (home.has(top.c + dx + ',' + (top.r + dy))) {
            x -= dx * 0.14;
            y -= dy * 0.14;
          } // clear of the start
        P.scenes.push({ kind, c: top.c, r: top.r, x, y, yaw: (rnd(top.c, top.r, 40) - 0.5) * 0.5 });
        P.taken.add(top.c + ',' + top.r);
      }
    });
  }
  const SC = 1.2; // set pieces a little larger than life, to read from afar
  const sceneAt = (s, dx, dz) => {
    dx *= SC;
    dz *= SC;
    const ca = Math.cos(s.yaw),
      sa = Math.sin(s.yaw);
    return [s.x + (dx * ca + dz * sa) / U, s.y + (dz * ca - dx * sa) / U];
  };

  // Set pieces, their lights, and what hangs from the hero oak. Once per map.
  let lamps = []; // real light on the finished image: [x, y, z, colour, power, radius]
  function buildScenes() {
    const g = groups.scenes,
      L = (plan.lights = []);
    W.clear(g);
    lamps = [];
    const light = (s, dx, dz, h, kind, size, w, color, ph = 0) => {
      const [x, y] = sceneAt(s, dx, dz),
        q = new T.Color(color);
      L.push([x * U, (s.flat ? 0 : W.heightAt(x, y)) + h * SC, y * U, kind, size, ph, w, q.r, q.g, q.b]);
    };
    for (const s of plan.scenes) {
      if (GEO['s_' + s.kind]) {
        const im = put2(g, GEO['s_' + s.kind], MATS.prop, [s], (d, o) => {
          if (o.flat) d.position.set(o.x * U, 0, o.y * U);
          else W.pos(o.x, o.y, -0.4, d.position);
          d.rotation.y = o.yaw;
          d.scale.setScalar(SC);
        });
        im.customDepthMaterial = MATS.prop.userData.depth;
        im.userData.still = !!s.flat;
      }
      const warm = 0xffa048;
      if (s.kind === 'camp') {
        light(s, 9, 8, 1.2, 1, 4.6, 1, 0xffffff, 0.3);
        light(s, 9.8, 8.6, 1, 1, 3.4, 0.9, 0xffffff, 0.7);
        light(s, 9, 8, 6, 0, 26, 0.4, 0xff8a30, 0.2);
        light(s, 9, 8, 0.7, 4, 38, 0.45, 0xff7a28, 0.2);
        light(s, 0, -6, 4, 0, 13, 0.4, warm);
        for (let i = 0; i < 6; i++) light(s, 9, 8, 9, 2, 5, 0.2, 0xb8b0b8, i / 6);
      }
      if (s.kind === 'stilts') {
        light(s, 10.6, 6.6, 9.4, 0, 20, 0.5, warm, 0.2);
        light(s, 7, -5, 14, 0, 16, 0.4, warm, 0.5);
        light(s, 11, 9, 0.7, 4, 30, 0.3, warm, 0.2);
      }
      if (s.kind === 'vent') {
        light(s, 0, 0, 7, 0, 22, 0.5, 0xff7020, 0.3);
        light(s, 0, 0, 0.9, 4, 46, 0.3, 0xff5a18, 0.3);
        for (let i = 0; i < 9; i++) light(s, (i % 3) - 1, (i % 2) - 0.5, 8, 2, 11, 0.32, 0xc8bcc0, i / 9);
      }
      if (s.kind === 'forge') {
        light(s, -4, -4, 6, 1, 4.6, 1, 0xffffff, 0.4);
        light(s, -4, -4, 8, 0, 24, 0.45, 0xff7a28, 0.2);
        light(s, 0, 0, 0.8, 4, 44, 0.4, 0xff6a20, 0.2);
        for (let i = 0; i < 4; i++) light(s, -4, -4, 14, 2, 5, 0.18, 0x908890, i / 4);
      }
      if (s.kind === 'stump') {
        light(s, 7, 4, 9, 0, 20, 0.4, warm, 0.3);
        light(s, 9, 9, 0.7, 4, 34, 0.3, warm, 0.3);
      }
      if (s.kind === 'ruin') {
        light(s, 3, 13, 2, 0, 15, 0.3, 0x40e8d0, 0.2);
        light(s, 13, 9, 2, 0, 15, 0.3, 0x40e8d0, 0.6);
        light(s, 5, 11, 0.7, 4, 34, 0.2, 0x38d8c8, 0.4);
      }
      if (s.kind === 'deadlamp') light(s, 7, 6, 20, 0, 13, 0.3, 0x9070ff, 0.4);
      if (s.kind === 'statue') {
        light(s, 5.5, -2, 8.6, 0, 12, 0.45, warm, 0.4);
        light(s, 8, 2, 0.7, 4, 26, 0.25, warm, 0.4);
      }
      if (s.kind === 'float') {
        light(s, 0, 0, 9, 0, 28, 0.2, 0x8a60ff, 0.4);
        light(s, 0, 0, 1.6, 4, 34, 0.35, 0x7c50ff, 0.4);
      }
      if (s.kind === 'signpost') {
        light(s, 3.9, 3.3, 14.6, 0, 20, 0.5, warm, 0.1);
        light(s, 4, 3.4, 0.7, 4, 26, 0.3, warm, 0.1);
      }
      if (s.kind === 'pier') {
        light(s, 13, -4, 7, 0, 20, 0.5, warm, 0.6);
        light(s, 13, -4, -3.2, 4, 24, 0.3, warm, 0.6);
      }
      if (s.kind === 'stones') {
        light(s, 0, 0, 4, 0, 24, 0.2, 0x40e0d0, 0.4);
        light(s, 0, 0, 0.7, 4, 34, 0.22, 0x38d0d8, 0.4);
      }
      if (s.kind === 'hives')
        for (let i = 0; i < 16; i++) light(s, 4, 0, 6, 3, 0.42 + 0.12 * (i % 3), 0.9, 0x9a6410, i / 16);
    }
    plan.heroes.forEach((h, i) => {
      if (i !== 0) return;
      // Lanterns on the oak, and a swing under its lowest bough on the near side.
      const tips = GEO.heroOak.userData.tips.filter((t) => t[1] > 21),
        near = tips.filter((t) => t[0] + t[2] > 4).sort((a, b) => a[1] - b[1]),
        o = near[0] || tips[0],
        y0 = W.heightAt(h.c + 0.5, h.r + 0.5),
        at = (t, dy) => [(h.c + 0.5) * U + t[0], y0 + t[1] + dy, (h.r + 0.5) * U + t[2]],
        hung = tips
          .filter((t) => t !== o)
          .sort((a, b) => b[0] + b[2] - (a[0] + a[2]))
          .filter((t, j) => j % 2 === 0)
          .slice(0, 6)
          .map((t) => at([t[0], Math.min(t[1], 40), t[2]], -3));
      h.x = h.c + 0.5;
      h.y = h.r + 0.5;
      put2(g, GEO.lamp, MATS.hang, hung, (d, p) => {
        d.position.set(...p);
      }).userData.at = [h.x, h.y];
      put2(g, GEO.swing, MATS.hang, [at(o, 0)], (d, p) => {
        const s = Math.min(1.5, Math.max(0.8, (o[1] - 5) / 17));
        d.position.set(...p);
        d.rotation.y = 0.6;
        d.scale.set(1, s, 1);
      }).userData.at = [h.x, h.y];
      const c = new T.Color(0xffa048);
      hung.forEach((p, j) => {
        L.push([p[0], p[1] - 5, p[2], 0, 19, j * 0.17, 0.5, c.r, c.g, c.b]);
      });
      L.push([(h.c + 0.5) * U + 8, y0 + 0.8, (h.r + 0.5) * U + 8, 4, 52, 0.5, 0.16, c.r, c.g, c.b]);
    });
    if (L.length) {
      const P = [],
        A = [],
        K = [],
        C = [];
      for (const q of L)
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          P.push(x, y, 0);
          A.push(q[0], q[1], q[2]);
          K.push(q[3], q[4], q[5], q[6]);
          C.push(q[7], q[8], q[9]);
        }
      const geo = new T.BufferGeometry();
      for (const [n, a, s] of [
        ['position', P, 3],
        ['aAt', A, 3],
        ['aK', K, 4],
        ['aC', C, 3],
      ])
        geo.setAttribute(n, new T.Float32BufferAttribute(a, s));
      const m = new T.Mesh(geo, MATS.air);
      m.frustumCulled = false;
      m.renderOrder = 6;
      g.add(m);
    }
    const glowAt = (kind, dx, dz, h, color, power, r) => {
      for (const q of plan.scenes)
        if (q.kind === kind) {
          const [x, y] = sceneAt(q, dx, dz);
          lamps.push([x * U, h, y * U, color, power, r, (Math.floor(q.y) + W.M) * TW + Math.floor(q.x) + W.M]);
        }
    };
    glowAt('camp', 9, 8, 7, 0xff8a38, 0.03, 120);
    glowAt('signpost', 4, 4, 14, 0xffa850, 0.014, 80);
    glowAt('pier', 14, -4, 8, 0xffa850, 0.014, 80);
    glowAt('stones', 0, 0, 6, 0x48e0d8, 0.012, 80);
    glowAt('stilts', 11, 8, 12, 0xffa850, 0.016, 90);
    glowAt('forge', 0, 0, 9, 0xff7a30, 0.034, 120);
    glowAt('stump', 9, 8, 9, 0xffa850, 0.016, 90);
    glowAt('ruin', 6, 12, 6, 0x40e8d0, 0.012, 80);
    glowAt('float', 4, 4, 10, 0x8858ff, 0.014, 90);
    if (hot()) {
      const at = Object.keys(BLOCKS)
          .filter((k) => BLOCKS[k] === 'water')
          .map((k) => k.split(',').map((v) => +v + 0.5)),
        done = [];
      for (const q of at)
        if (done.length < 9 && done.every((d) => Math.hypot(d[0] - q[0], d[1] - q[1]) > 2.8)) {
          done.push(q);
          lamps.push([q[0] * U, 9, q[1] * U, 0xff6420, 0.022, 120, -1]);
        }
    }
    // Bridges: where the road crosses a creek (path.spans).
    const spans = W.game.path.spans || [];
    if (spans.length) {
      const im = put2(g, GEO['bridge_' + W.look(W.biome).fence] || GEO.bridge_drift, MATS.solid, spans, (d, o) => {
        d.position.set((o.c + 0.5) * U, 0, (o.r + 0.5) * U);
        d.rotation.y = o.dx ? 0 : -Math.PI / 2;
      });
      im.userData.still = true;
    }
    plan.heroes.forEach((h, i) =>
      lamps.push(
        i
          ? [(h.c + 0.5) * U + 26, 26, (h.r + 0.5) * U + 26, 0xffb060, 0.02, 130]
          : [(h.c + 0.5) * U + 26, 20, (h.r + 0.5) * U + 26, 0xffa850, 0.009, 120],
      ),
    );
    if (plan.boat)
      ((plan.boatMesh = put2(g, GEO.boat, MATS.solid, [plan.boat], (d, o) =>
        d.position.set(o.x * U, WATER_Y, o.y * U),
      )),
        (plan.boatMesh.userData.still = true));
  }

  // Trees per season: [shape, colours, share of the mix]. Colours are the crown's lit tone.
  const WOODS = [
    [
      ['pine', [0x3d8068, 0x35745c, 0x4a8a6c], 4],
      ['spruce', [0x2f6c5a, 0x3a7868], 4],
      ['sapling', [0x4a8f74, 0x3f8068], 2],
      ['bare', [0xffffff], 0.6],
      ['bare2', [0xffffff], 0.5],
    ],
    [
      ['spread', [0xf7a8c8, 0xf28fb8, 0xffc6da], 5],
      ['round', [0xfff0f2, 0xffdce8], 2],
      ['birch', [0xa8d65a, 0x98cc50], 2],
      ['oak', [0x7cc04a, 0x8ccc52], 2],
    ],
    [
      ['oak', [0x5c9c38, 0x6aaa3c, 0x4f8f38], 4],
      ['round', [0x78b440, 0x66a63c], 3],
      ['poplar', [0x4a8c3c, 0x5a9a3e], 2],
      ['pine', [0x34784a, 0x2f6e48], 1],
      ['birch', [0x90c04a], 1],
    ],
    [
      ['maple', [0xe8502a, 0xf07a26, 0xd83a2c, 0xf59a2c], 5],
      ['oak', [0xe0862a, 0xc9682a], 2],
      ['birch', [0xf7c23a, 0xf2b030], 3],
      ['spruce', [0x4a7a48], 1],
    ],
  ];
  const UNDER = [['sapling'], ['round', 'birch', 'oak'], ['oak', 'round', 'birch'], ['maple', 'birch', 'maple']]; // young trees at the edge of a wood
  const HEROES = [
    [
      ['heroOakBare', 0xffffff],
      ['fir', 0x2f7058],
    ],
    [
      ['heroOak', 0x86c84e],
      ['heroBloom', 0xf9a6c8],
    ],
    [
      ['heroOak', 0x5f9f38],
      ['heroBloom', 0x86b83e],
    ],
    [
      ['heroOak', 0xe8942c],
      ['heroBloom', 0xe04a2a],
    ],
  ];
  const DROPS = [null, [0xffc4da, 0xffe2ec, 0xf9a4c6], [0x9acc50, 0xb8dc6a], [0xe8602a, 0xf5a02c, 0xd8402c, 0xf7c840]];
  const BUSH = [0x5a8a70, 0x86c44e, 0x68a840, 0xd8963a];

  // Trees and litter are built as a set for one season: { season, M (its materials), trees, litter (groups), pines (conifers
  // that can drop their snow: [x, z, radius, height]), tops (crowns, for what flies off them) }. The builders are
  // generators: they pause often, so a new season can be built over several frames.
  function* buildTrees(game, set) {
    const g = set.trees,
      M = set.M,
      s = set.season,
      pines = set.pines,
      by = {},
      wild = {},
      falls = [],
      bushes = [],
      berries = [],
      bushW = [],
      berryW = [],
      ferns = [],
      fernW = [];
    const addFern = (list, x, y, a, b, k = 1) => {
      if (land(x, y, -0.4) && (s || a < 0.45))
        list.push({
          x,
          y,
          lift: -0.3,
          yaw: a * 6.283,
          scale: (0.55 + 0.45 * b) * k,
          tint: tintOf((look.fern || [0x7a9a78, 0x7ccc4c, 0x5fa844, 0xc88a3a])[s], a),
        });
    };
    const look = W.look(W.biome),
      heroes = look.heroes || HEROES[s],
      UND = look.under || UNDER,
      BSH = look.bush || BUSH,
      DRP = look.drops || DROPS,
      mixList = (look.woods || WOODS)[s],
      total = mixList.reduce((a, m) => a + m[2], 0),
      kindOf = (h) => {
        let q = h * total;
        for (const e of mixList) {
          if (q < e[2]) return e;
          q -= e[2];
        }
        return mixList[0];
      };
    const tree = (to, m, x, y, k, h) => {
      set.tops.push([x, y, 26 * k]);
      (to[m[0]] = to[m[0]] || []).push({
        x,
        y,
        yaw: h(5) * 6.283,
        tilt: (h(6) - 0.5) * 0.09,
        scale: [k * (0.92 + 0.16 * h(9)), k * (0.9 + 0.26 * h(7)), k * (0.92 + 0.16 * h(9))],
        tint: tintOf(pick(m[1], h(8)), h(10)),
      });
    };
    const drop = (x, y, n, h, spread, low, high) => {
      if (DRP[s])
        for (let j = 0; j < n; j++)
          falls.push({
            x: x + (h(100 + j * 5) - 0.5) * spread,
            y: y + (h(101 + j * 5) - 0.5) * spread,
            lift: mix(low, high, h(102 + j * 5)),
            yaw: 0,
            scale: (s === 2 ? 0.6 : 0.8) + 0.4 * h(103 + j * 5),
            tint: pick(DRP[s], h(104 + j * 5)),
          });
    };
    for (const key in BLOCKS) {
      if (BLOCKS[key] !== 'forest') continue;
      yield;
      const [c, r] = key.split(',').map(Number),
        a0 = hash(c, r, 502) * 6.283,
        is = plan.hero.get(key),
        deep = NB8.reduce((n, [dx, dy]) => n + (BLOCKS[c + dx + ',' + (r + dy)] === 'forest' ? 1 : 0), 0);
      if (is !== undefined) {
        const [kind, tint0] = heroes[is],
          tint = look.heroTint ? look.heroTint[s][is] : tint0,
          at = [{ x: c + 0.5, y: r + 0.5, tint }];
        put(g, GEO[kind], M.tree, at);
        if (kind === 'fir') {
          put(
            g,
            GEO.firPads,
            M.pads,
            at.map((o) => ({ x: o.x, y: o.y })),
          );
          put(
            g,
            GEO.firLights,
            M.lights,
            at.map((o) => ({ x: o.x, y: o.y })),
            { cast: false },
          );
          pines.push([(c + 0.5) * U, (r + 0.5) * U, 24, 80]);
        }
        if (kind !== 'heroOakBare') drop(c + 0.5, r + 0.5, s === 2 ? 8 : 70, (k) => hash(c, r, 5000 + k), 2, 30, 58);
      } else {
        // One tree leads the tile, the others gather round it, smaller and of every age.
        const n = 2 + Math.floor(hash(c, r, 501) * 2.99);
        for (let i = 0; i < n; i++) {
          const h = (k) => hash(c, r, 510 + i * 20 + k),
            a = a0 + (i / n) * 6.283 + (h(1) - 0.5) * 0.8,
            d = i === 0 ? 0.16 + 0.08 * h(2) : 0.29 + 0.08 * h(2),
            x = c + 0.5 + Math.cos(a) * d,
            y = r + 0.5 + Math.sin(a) * d,
            m = kindOf(h(3));
          const k = i === 0 ? 1.0 + 0.2 * h(4) + 0.03 * Math.min(deep, 5) : 0.52 + 0.42 * h(4);
          tree(by, m, x, y, k, h);
          if (GEO[m[0] + 'Pads'])
            pines.push([x * U, y * U, 9 * k, (m[0] === 'spruce' ? 54 : m[0] === 'pine' ? 42 : 22) * k]);
          else if (s === 3 || (s === 1 && (m[0] === 'spread' || m[0] === 'round')) || (s === 2 && i === 0))
            drop(x, y, s === 2 ? 1 : i === 0 ? 7 : 3, (q) => hash(c, r, 1600 + i * 60 + q), 0.45, 16, 28);
        }
      }
      const e = a0 + 3.14,
        b = {
          x: c + 0.5 + Math.cos(e) * 0.38,
          y: r + 0.5 + Math.sin(e) * 0.38,
          yaw: a0,
          scale: 0.5 + 0.4 * hash(c, r, 503),
          tint: tintOf(BSH[s], hash(c, r, 504)),
        };
      if (hash(c, r, 505) < 0.8) (hash(c, r, 506) < 0.35 ? berries : bushes).push(b);
      for (let i = 0; i < 7; i++) {
        const f = i * 0.9 + hash(c, r, 900 + i),
          d = 0.3 + 0.2 * hash(c, r, 910 + i);
        addFern(ferns, c + 0.5 + Math.cos(f) * d, r + 0.5 + Math.sin(f) * d, hash(c, r, 920 + i), hash(c, r, 930 + i));
      }
      // The wood frays out over its wild neighbours: saplings, bushes and ferns close to its edge.
      for (let i = 0; i < 4; i++) {
        const [dx, dy] = EDGE_NB[i],
          nc = c + dx,
          nr = r + dy,
          nk = nc + ',' + nr,
          h = (k) => hash(c * 4 + i, r, 1500 + k);
        if (!inMap(nc, nr) || BLOCKS[nk] || RUINS.has(nk) || isPath(game, nc, nr) || plan.taken.has(nk)) continue;
        const v = (h(1) - 0.5) * 0.8,
          x = c + 0.5 + dx * (0.6 + 0.14 * h(2)) + dy * v,
          y = r + 0.5 + dy * (0.6 + 0.14 * h(2)) + dx * v;
        if (land(x, y) && h(3) < 0.6)
          tree(
            wild,
            [
              pick(UND[s], h(13)),
              pick(mixList, h(12))[1][0] === 0xffffff
                ? mixList[0][1]
                : mixList.find((m) => m[0] === pick(UND[s], h(13)))?.[1] || mixList[0][1],
            ],
            x,
            y,
            s ? 0.36 + 0.22 * h(4) : 0.5 + 0.35 * h(4),
            h,
          );
        const v2 = -v * 0.9,
          bx = c + 0.5 + dx * (0.62 + 0.1 * h(14)) + dy * v2,
          by2 = r + 0.5 + dy * (0.62 + 0.1 * h(14)) + dx * v2;
        if (h(15) < 0.6 && land(bx, by2))
          (h(16) < 0.3 ? berryW : bushW).push({
            x: bx,
            y: by2,
            yaw: h(17) * 6,
            scale: 0.4 + 0.35 * h(18),
            tint: tintOf(BSH[s], h(19)),
          });
        for (let j = 0; j < 3; j++)
          addFern(fernW, x + (h(20 + j) - 0.5) * 0.5, y + (h(24 + j) - 0.5) * 0.5, h(28 + j), h(32 + j), 0.85);
      }
    }
    // Along the coast, outside the map, nothing can be built: windswept trees in loose groups, low ones on the near side.
    const rim = [],
      ends = endsOf(game);
    for (let x = 0; x < W.COLS; x += 0.62) rim.push([x, -0.12, 0], [x, W.ROWS + 0.12, 1]);
    for (let y = 0; y < W.ROWS; y += 0.62) rim.push([-0.12, y, 0], [W.COLS + 0.12, y, 1]);
    yield;
    rim.forEach(([x0, y0, frontSide], i) => {
      const h = (k) => hash(i, 7, 1700 + k),
        out = 0.45 * h(1),
        x = x0 + (x0 < 0 ? -out : x0 > W.COLS ? out : (h(2) - 0.5) * 0.5),
        y = y0 + (y0 < 0 ? -out : y0 > W.ROWS ? out : (h(2) - 0.5) * 0.5);
      if (W.islandSD(x, y) > -0.42 || ends.some((p) => Math.hypot(p.x - x, p.y - y) < 2.4) || !land(x, y, -0.42))
        return;
      const dens = W.noise(x * 0.45 + 13, y * 0.45 + 77);
      if (h(3) > (dens - 0.42) * 3) return;
      if (frontSide ? h(4) < 0.35 : h(4) < 0.75)
        tree(by, kindOf(h(11)), x, y, (frontSide ? 0.4 : 0.55) + 0.35 * h(12), h);
      else bushes.push({ x, y, yaw: h(5) * 6, scale: 0.5 + 0.4 * h(6), tint: tintOf(BSH[s], h(7)) });
    });
    for (const key in BLOCKS)
      if (BLOCKS[key] === 'rock') {
        const [c, r] = key.split(',').map(Number);
        for (let i = 0; i < 4; i++) {
          const f = i * 1.57 + hash(c, r, 940 + i),
            d = 0.44 + 0.06 * hash(c, r, 950 + i);
          addFern(
            ferns,
            c + 0.5 + Math.cos(f) * d,
            r + 0.5 + Math.sin(f) * d,
            hash(c, r, 960 + i),
            hash(c, r, 970 + i),
          );
        }
      }
    // Green company for the set pieces.
    for (const q of plan.scenes) {
      const h = (k) => hash(q.c, q.r, 1800 + k),
        at = (dx, dz) => {
          const [x, y] = sceneAt(q, dx, dz);
          return { x, y };
        };
      if (q.kind === 'trunk')
        for (let i = 0; i < 9; i++) {
          const u = -13 + i * 3.2,
            p = at(u, (i % 2 ? 7.4 : -5) + u * 0.4 + 3 * h(i));
          addFern(fernW, p.x, p.y, h(10 + i), h(20 + i), 1.05);
        }
      if (q.kind === 'stones' || q.kind === 'well')
        for (let i = 0; i < 6; i++) {
          const a = i * 1.05 + 0.5,
            d = q.kind === 'well' ? 8.6 : 15,
            p = at(Math.cos(a) * d, Math.sin(a) * d);
          addFern(fernW, p.x, p.y, h(10 + i), h(20 + i), 0.8);
        }
      if (q.kind === 'woodpile')
        for (let i = 0; i < 3; i++) {
          const p = at(-14 + i * 7, -13 - i);
          addFern(fernW, p.x, p.y, h(10 + i), h(20 + i));
        }
      if (q.kind === 'thicket')
        for (let i = 0; i < 6; i++) {
          const a = i * 1.2 + h(1) * 6,
            d = i ? 6 + 4.5 * h(i) : 0,
            p = at(Math.cos(a) * d, Math.sin(a) * d);
          (i % 3 === 1 ? bushW : berryW).push({
            ...p,
            yaw: h(30 + i) * 6,
            scale: (i ? 0.65 : 1.15) + 0.4 * h(40 + i),
            tint: tintOf(BSH[s], h(50 + i)),
          });
          if (i > 2) {
            const f = at(Math.cos(a + 0.5) * 13.5, Math.sin(a + 0.5) * 13.5);
            addFern(fernW, f.x, f.y, h(60 + i), h(70 + i));
          }
        }
      if (q.kind === 'copse')
        for (let i = 0; i < 3; i++) {
          const a = i * 2.1 + h(1) * 6,
            dd = 6 + 4 * h(2 + i),
            p = at(Math.cos(a) * dd, Math.sin(a) * dd),
            kind = pick(UND[s], h(5)),
            k = (i ? 0.45 : 0.72) + 0.15 * h(8 + i);
          (wild[kind] = wild[kind] || []).push({
            ...p,
            yaw: h(10 + i) * 6,
            tilt: (h(13 + i) - 0.5) * 0.12,
            scale: k,
            tint: tintOf(pick((mixList.find((m) => m[0] === kind) || mixList[0])[1], h(16 + i)), h(19 + i)),
          });
          bushW.push({
            ...at(Math.cos(a + 1) * 10, Math.sin(a + 1) * 10),
            yaw: a,
            scale: 0.35 + 0.3 * h(22 + i),
            tint: tintOf(BSH[s], h(25 + i)),
          });
          addFern(fernW, p.x + 0.12, p.y + 0.1, h(28 + i), h(31 + i));
        }
      const extra = {
        woodpile: [[-11, 11, 0.6]],
        camp: [
          [-13, 6, 0.75],
          [14, -13, 0.6],
        ],
        well: [[11, -9, 0.6]],
        signpost: [[-5, 5, 0.5]],
        haycart: [[-13, 9, 0.5]],
      }[q.kind];
      if (extra)
        for (const [dx, dz, k] of extra)
          bushW.push({ ...at(dx, dz), yaw: h(80) * 6, scale: k, tint: tintOf(BSH[s], h(81)) });
    }
    {
      const lm = W.modules.find((q) => q.name === 'landmarks'),
        S = lm && lm.S;
      if (look.shrooms && S && S.marks)
        (by[s ? 'elder' : 'elderBare'] = by[s ? 'elder' : 'elderBare'] || []).push({
          x: S.markAt[0] / U,
          y: S.markAt[1] / U,
          lift: W.SEA + 6 - W.heightAt(S.markAt[0] / U, S.markAt[1] / U),
          yaw: 0.4,
          scale: S.marks.thornwood.tree,
          tint: tintOf(mixList[0][1][0], 0.5),
        });
    } // the oldest tree, on its islet
    yield;
    put(g, GEO.fern, M.tree, ferns);
    yield;
    put(g, GEO.fern, M.treeW, fernW);
    for (const k in by) {
      yield;
      put(g, GEO[k], M.tree, by[k]);
      if (GEO[k + 'Pads'] && !s) {
        yield;
        put(
          g,
          GEO[k + 'Pads'],
          M.pads,
          by[k].map((o) => ({ ...o, tint: undefined })),
        );
      }
    }
    for (const k in wild) {
      yield;
      put(g, GEO[k], M.treeW, wild[k]);
    }
    yield;
    put(g, GEO.bush, M.tree, bushes);
    put(g, GEO.berry, M.tree, berries);
    yield;
    put(g, GEO.bush, M.treeW, bushW);
    put(g, GEO.berry, M.treeW, berryW);
    yield;
    put(g, GEO.leaf, M.fall, falls, { cast: false });
  }

  function buildRocks(game) {
    const g = groups.rocks,
      by = [[], [], []],
      stones = [],
      wild = [];
    W.clear(g);
    for (const key in BLOCKS) {
      if (BLOCKS[key] !== 'rock') continue;
      const [c, r] = key.split(',').map(Number),
        h = (k) => hash(c, r, 600 + k);
      by[Math.floor(h(1) * 2.999)].push({
        x: c + 0.5,
        y: r + 0.5,
        lift: -0.8,
        yaw:
          W.look(W.biome).rocks === 'marble' ? (h(3) - 0.5) * 0.7 : Math.floor(h(2) * 4) * 1.571 + (h(3) - 0.5) * 0.5,
        scale: [1.0 + 0.12 * h(4), 0.85 + 0.35 * h(5), 1.0 + 0.12 * h(4)],
        tint: pick([0xffffff, 0xf4ece4, 0xe6e8f0], h(6)),
      });
    }
    for (let r = 0; r < W.ROWS; r++)
      for (let c = 0; c < W.COLS; c++) {
        // loose stones: a few beside the road, more at the foot of the rocks
        const key = c + ',' + r;
        if (BLOCKS[key] || RUINS.has(key) || GROUNDS.has(key) || isPath(game, c, r)) continue;
        const by2 = NB8.some(
            ([dx, dy]) => BLOCKS[c + dx + ',' + (r + dy)] === 'rock' || RUINS.has(c + dx + ',' + (r + dy)),
          ),
          side = EDGE_NB.some(([dx, dy]) => isPath(game, c + dx, r + dy));
        for (let i = 0; i < 4; i++) {
          const x = c + hash(c, r, 660 + i),
            y = r + hash(c, r, 670 + i);
          const q = hash(c, r, 680 + i),
            stay = side && q < 0.12;
          if (!(stay || q < (by2 ? 0.55 : 0.05)) || !land(x, y, -0.45)) continue;
          (stay ? stones : wild).push({
            x,
            y,
            lift: -0.2,
            yaw: hash(c, r, 690 + i) * 6.28,
            scale: 0.3 + 0.45 * hash(c, r, 695 + i),
          });
        }
      }
    put(g, GEO.pebbles, STAYS.small, stones);
    put(g, GEO.pebbles, STAYS.smallW, wild);
    (GEO['rocks_' + W.look(W.biome).rocks] || GEO.rocks).forEach((geo, i) => put(g, geo, MATS.solid, by[i]));
  }

  // Grass once per map: a jittered grid thinned by noise, in chunks that are skipped when off screen. Everything that
  // changes in play is in the shader. Each chunk has bent blades for close views and plain ones for the whole map.
  const CHUNK = 4;
  let chunks = [];
  const attach = (geo, attrs) => {
    const n = new T.BufferGeometry();
    for (const k in geo.attributes) n.setAttribute(k, geo.attributes[k]);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  // w3hash (core.js) of the ninths of a world unit a tuft stands in, worked out as the graphics chip does: in single floats.
  const F32 = Math.fround,
    fract = (v) => F32(v - Math.floor(v));
  function tuftHash(x, y) {
    const a = fract(F32(Math.floor(F32(F32(x) * 9)) * F32(0.1031))),
      b = fract(F32(Math.floor(F32(F32(y) * 9)) * F32(0.1031))),
      d = F32(F32(F32(a * F32(b + F32(33.33))) + F32(b * F32(a + F32(33.33)))) + F32(a * F32(a + F32(33.33))));
    return fract(F32(F32(F32(a + d) + F32(b + d)) * F32(a + d)));
  }
  function* buildGrass() {
    const g = groups.grass,
      step = 0.06,
      cells = new Map(),
      d = new T.Object3D(),
      well = plan.scenes.find((s) => s.kind === 'well');
    let total = 0;
    W.clear(g);
    chunks = [];
    for (let j = 0, y = -0.9; y < W.ROWS + 0.9; y += step, j++)
      for (let i = 0, x = -0.9; x < W.COLS + 0.9; x += step, i++) {
        if (!i && !(j & 15)) yield;
        const a = W.hash2(i + 0.5, j * 1.31),
          b = W.hash2(i * 1.7 + 90, j + 0.5),
          px = x + a * step,
          py = y + b * step;
        const sd = W.islandSD(px, py);
        if (sd > -0.2 || (sd > -0.7 && W.heightAt(px, py) < -1.2 - a)) continue;
        const wet = W.maskAt('water', px, py);
        if (wet > 0.16 || W.maskAt('path', px, py) > 0.12) continue;
        if (well && Math.hypot(px - well.x, py - well.y) < 0.2) continue;
        const n = W.noise(px * 0.9 + 40, py * 0.9 + 11) * 0.65 + W.noise(px * 2.6, py * 2.6 + 70) * 0.35,
          k = W.smooth(0.2, 0.72, n);
        if (W.hash2(i + 300, j + 7) > 0.46 + 0.54 * k) continue;
        // Tall seeding grass in patches, and lush along the cliff edge and the banks.
        const edge = Math.max(W.smooth(-1.3, -0.5, sd), W.smooth(0.0, 0.1, wet)),
          p = W.smooth(0.55, 0.8, W.noise(px * 0.7 + 5, py * 0.7 + 90)),
          cx = Math.floor((px + 1) / CHUNK),
          cy = Math.floor((py + 1) / CHUNK);
        const tall = W.hash2(i + 11, j * 3.1) < 0.008 + 0.2 * p + 0.1 * edge,
          id = (cy * 16 + cx) * 4 + (tall ? 3 : (cx + cy * 2 + (a > 0.5 ? 1 : 0)) % 3);
        let l = cells.get(id);
        if (!l) cells.set(id, (l = { cx, cy, kind: id % 4, M: [], N: [], R: [] }));
        const lift = (W.noise(px * 0.8 + 3, py * 0.8 + 9) - 0.5) * 1.6,
          s = 0.72 + 0.3 * k + 0.22 * b; // the shader adds the lift on wild land
        d.position.set(px * U, W.heightAt(px, py) - lift * (1 - W.maskAt('owned', px, py)) - 0.35, py * U);
        d.rotation.set((a - 0.5) * 0.35, b * 40, 0, 'YXZ');
        d.scale.set(s * 1.08, s * (0.72 + 0.5 * k), s * 1.08);
        d.updateMatrix();
        l.M.push(...d.matrix.elements);
        l.R.push(tuftHash(px * U, py * U));
        let f = 0,
          amp = 0.5,
          qx = px * 0.7 + 4,
          qy = py * 0.7 + 4;
        for (let o = 0; o < 4; o++) {
          f += amp * W.noise(qx, qy);
          qx = qx * 2.03 + 17.1;
          qy = qy * 2.03 + 17.1;
          amp *= 0.5;
        }
        l.N.push(
          W.smooth(0.3, 0.7, f),
          W.noise(px * 1.3 + 20, py * 1.3 + 20) * 0.7,
          W.smooth(0.3, 0.75, W.noise(px * 0.55 + 31, py * 0.55 + 31)),
          lift / (s * (0.72 + 0.5 * k)),
        );
      }
    // Seen whole, the lawn is four meshes, one for each kind of tuft: every mesh is a job of its own for the processor, whatever it
    // holds. Close by, the squares outside the picture can be left out.
    const lawns = [0, 1, 2, 3].map((kind) => ({ kind, far: true, M: [], N: [], R: [] }));
    for (const l of cells.values()) for (const k of ['M', 'N', 'R']) for (const v of l[k]) lawns[l.kind][k].push(v);
    yield;
    for (const l of [...lawns, ...cells.values()]) {
      if (!l.R.length) continue;
      if (l.far) yield;
      // aR: how early in the thinning of a season a tuft goes. They lie in that order, in 64 steps; upTo[i]: how many tufts
      // the first i steps hold. See thinGrass.
      const n = l.R.length,
        upTo = new Uint32Array(66),
        to = new Uint32Array(n);
      for (const r of l.R) upTo[((r * 64) | 0) + 2]++;
      for (let i = 2; i < 66; i++) upTo[i] += upTo[i - 1];
      for (let i = 0; i < n; i++) to[i] = upTo[((l.R[i] * 64) | 0) + 1]++;
      const sorted = (a, k) => {
          const o = new Float32Array(n * k);
          for (let i = 0; i < n; i++) for (let c = 0, q = to[i] * k; c < k; c++) o[q + c] = a[i * k + c];
          return new T.InstancedBufferAttribute(o, k);
        },
        m = sorted(l.M, 16),
        aN = sorted(l.N, 4),
        aR = sorted(l.R, 1);
      if (l.far) total += n;
      const im = new T.InstancedMesh(attach((l.far ? GEO.tuftFar : GEO.tuft)[l.kind], { aN, aR }), MATS.grass, n);
      im.instanceMatrix = m;
      if (l.far) im.frustumCulled = false;
      else
        im.boundingSphere = new T.Sphere(
          new T.Vector3((l.cx * CHUNK - 1 + CHUNK / 2) * U, 0, (l.cy * CHUNK - 1 + CHUNK / 2) * U),
          CHUNK * U * 0.72 + 16,
        );
      im.receiveShadow = true;
      g.add(im);
      chunks.push({ im, upTo, far: !!l.far });
    }
    W.stats.grass = total;
  }
  // A season with less grass (winter keeps 4 of 10 tufts) draws only what stands, not the rest at size zero.
  function thinGrass() {
    const a = UNI.uGAmtT.value,
      f = UNI.uTurn.value,
      most = f > 2 ? a.y : f < -0.5 ? a.x : Math.max(a.x, a.y),
      steps = Math.min(64, Math.floor(most * 64) + 1);
    for (const c of chunks)
      if (c.steps !== steps) {
        c.steps = steps;
        c.im.count = c.upTo[steps];
      }
  }
  // The grass of a season, before (0) or behind (1) the front.
  function tintGrass(i, s, biome = W.biome) {
    const look = W.look(biome),
      gr = look.grass,
      gnd = look.ground;
    if (gr) {
      const set = { uGA: gnd.uGrassA, uGB: gnd.uGrassB, uGTip: gr.tip, uGTip2: gr.tip2, uGSeed: gr.seed };
      for (const k in set) UNI[k + '_' + i].value.set(set[k][s]);
      UNI.uGAmtT.value.setComponent(i, gr.amt[s]);
      UNI.uGLenT.value.setComponent(i, gr.len[s]);
      UNI.uFrostT.value.setComponent(i, s ? 0 : 1);
      return;
    }
    const p = SEASON_PAL[s],
      set = {
        uGA: s === 3 ? 0x94ae5c : p.grassA,
        uGB: s === 3 ? 0x7e9c50 : p.grassB, // as in terrain.js
        uGTip: [0xdcecec, 0xb6e86a, 0xa8da5e, 0xb4cc64][s],
        uGTip2: [0xc8d6d4, 0xd6f084, 0xcce070, 0xdcc468][s],
        uGSeed: [0xd8c8a8, 0xd0dc90, 0xd6cc84, 0xc8a468][s],
      };
    for (const k in set) UNI[k + '_' + i].value.set(set[k]);
    UNI.uGAmtT.value.setComponent(i, [0.42, 1, 1, 0.88][s]);
    UNI.uGLenT.value.setComponent(i, [0.72, 0.95, 1.08, 1][s]);
    UNI.uFrostT.value.setComponent(i, s ? 0 : 1);
  }
  const moteGoal = () =>
    goal
      .set((W.look(W.biome).motes || [0xd8ecff, 0xffe6b0, 0xffdc90, 0xffb860])[W.season])
      .multiplyScalar(
        (W.look(W.biome).embers
          ? [1.5, 1.4, 1.5, 1.6]
          : W.look(W.biome).fireflies
            ? [1.6, 1.5, 1.7, 1.4]
            : [1.7, 0.55, 0.6, 0.6])[W.season],
      );
  let goal;

  // Flowers, leaf litter, mushrooms, reeds, lily pads, crops: per map and season.
  function* buildLitter(game, set) {
    const g = set.litter,
      M = set.M,
      s = set.season,
      fl = { daisy: [], tulip: [], spike: [] },
      flW = { daisy: [], tulip: [], spike: [] },
      leaves = [],
      leavesW = [],
      reed = [],
      reedW = [],
      lily = [],
      mush = [],
      mushW = [],
      floats = [],
      glowW = [];
    const look = W.look(W.biome),
      beds = look.reeds || 0,
      drops = look.drops || DROPS;
    const home =
        s === 1
          ? [
              ['tulip', [0xf0506a, 0xffb02e, 0xf48ac0]],
              ['daisy', [0xffffff, 0xfff0a0]],
              ['spike', [0xa884f0, 0x7e9cf4]],
              ['daisy', [0xffb4d4, 0xffffff]],
            ]
          : s === 2
            ? [
                ['daisy', [0xffffff, 0xffffff]],
                ['tulip', [0xf0432c, 0xff7a38, 0xffb43c, 0xfff0e0]],
                ['spike', [0x8a6ce8, 0xb07cf0]],
                ['daisy', [0xffd23e, 0xffffff]],
              ]
            : s === 3
              ? [
                  ['spike', [0xb06ad8, 0x8f5fd0, 0xd67ab8]],
                  ['daisy', [0xffc83a, 0xffe07a]],
                  ['spike', [0xffb52e, 0xf6d24a]],
                  ['daisy', [0xe07ab4, 0xf4b8d8]],
                ]
              : null,
      kinds = look.flowers ? look.flowers[s] : home; // autumn: heather, goldenrod, asters
    const flower = (to, k, x, y, h, i, size) =>
      to[k[0]].push({
        x,
        y,
        lift: -0.2,
        yaw: h(1120 + i) * 6.28,
        scale: size * (0.72 + 0.4 * h(1160 + i)),
        tint: pick(k[1], h(1200 + i)),
      });
    for (let r = 0; r < W.ROWS; r++)
      for (let c = 0; c < W.COLS; c++) {
        if (c % 4 === 0) yield;
        const h = (k) => hash(c, r, 700 + k),
          key = c + ',' + r,
          block = BLOCKS[key];
        if (block === 'water') {
          for (let i = 0; i < 4; i++) {
            // reeds on the banks, in thick beds here and none there
            const [dx, dy] = EDGE_NB[i],
              nc = c + dx,
              nr = r + dy;
            if (
              beds < 0 ||
              isWater(nc, nr) ||
              isPath(game, nc, nr) ||
              !inMap(nc, nr) ||
              h(10 + i) > 0.7 + 0.25 * beds ||
              plan.scenes.some((q) => q.kind === 'pier' && q.c === nc && q.r === nr)
            )
              continue;
            for (let j = 0, n = 3 + Math.floor(h(14 + i) * 4) + 4 * beds; j < n; j++) {
              const v = (h(20 + i * 8 + j) - 0.5) * 0.85,
                d = 0.4 + 0.06 * h(60 + i * 8 + j);
              (j < 2 && h(10 + i) < 0.5 ? reed : reedW).push({
                x: c + 0.5 + dx * d + dy * v,
                y: r + 0.5 + dy * d + dx * v,
                yaw: h(100 + i * 8 + j) * 6.28,
                scale: 0.62 + 0.55 * h(140 + i * 8 + j),
                tint: tintOf(
                  (beds ? [0xd8c89c, 0xb8c868, 0xd0c068, 0xd89858] : [0xc8b88c, 0x8cc050, 0x7cb048, 0xd0a648])[s],
                  h(180 + i * 8 + j),
                ),
              });
            }
          }
          if (beds < 0) continue;
          if (s && !beds && h(1) < 0.55)
            lily.push({
              x: c + 0.36 + 0.28 * h(2),
              y: r + 0.36 + 0.28 * h(3),
              yaw: h(4) * 6.28,
              scale: 0.75 + 0.3 * h(5),
              tint: [0, 0x6cb84a, 0x5aa844, 0xa89a3c][s],
            });
          if (s)
            for (let i = 0; i < (beds ? [0, 4, 2, 6] : [0, 26, 5, 22])[s]; i++)
              floats.push({
                x: c + h(220 + i),
                y: r + h(250 + i),
                yaw: 0,
                scale: 0.75 + 0.5 * h(280 + i),
                tint: pick(drops[s], h(310 + i)),
              });
          continue;
        }
        if (beds > 0 && !block && !RUINS.has(key) && !isPath(game, c, r) && !plan.taken.has(key)) {
          // reed beds in the wild flats
          const b = W.noise(c * 0.37 + 21, r * 0.37 + 64);
          if (b > 0.52)
            for (let j = 0; j < 11; j++) {
              const x = c + h(1400 + j),
                y = r + h(1420 + j);
              if (W.noise(x * 0.9 + 5, y * 0.9 + 33) > 0.46 && land(x, y) && roadDist(game, x, y) > 0.3)
                reedW.push({
                  x,
                  y,
                  yaw: h(1440 + j) * 6.28,
                  scale: 0.5 + 0.55 * h(1460 + j),
                  tint: tintOf([0xd8c89c, 0xb8c868, 0xd0c068, 0xd89858][s], h(1480 + j)),
                });
            }
        }
        const free = !block && !RUINS.has(key) && !isPath(game, c, r) && !plan.taken.has(key);
        // Flower meadows and clearings: one slow field decides where the meadows are, a finer one draws the drifts, a third the colour.
        if (kinds && free)
          for (let i = 0; i < 46; i++) {
            const x = c + h(1000 + i),
              y = r + h(1050 + i),
              meadow = W.noise(x * 0.3 + 87, y * 0.3 + 14),
              n = W.noise(x * 0.62 + 7, y * 0.62 + 31) * 0.6 + meadow * 0.55;
            if (n < 0.6 || !land(x, y) || roadDist(game, x, y) < 0.55) continue;
            const kind = kinds[Math.min(3, Math.floor(W.noise(x * 0.22 + 60, y * 0.22 + 5) * 5.4) % 4)];
            if (n > 0.72 && h(1300 + i) < 0.12)
              flower(fl, kind, x, y, h, i, 0.62); // the few that stay on a lawn
            else if (h(1080 + i) < (n - 0.57) * 4.6) flower(flW, kind, x, y, h, i, 1);
          }
        if (s === 1 || s === 3) {
          // leaves and petals gather round the woods, never on the road
          let near = block === 'forest' ? 1 : 0;
          for (const [dx, dy] of NB8)
            if (BLOCKS[c + dx + ',' + (r + dy)] === 'forest')
              near = Math.max(near, plan.hero.has(c + dx + ',' + (r + dy)) ? 0.9 : 0.5);
          const n = isPath(game, c, r) ? 0 : Math.round((s === 3 ? 2 : 0) + near * (s === 3 ? 34 : 30));
          for (let i = 0; i < n; i++) {
            const x = c + h(300 + i),
              y = r + h(330 + i);
            if (land(x, y, -0.45))
              (block || i % 3 === 0 ? leaves : leavesW).push({
                x,
                y,
                lift: 0.3 + 1.2 * h(360 + i),
                yaw: h(390 + i) * 6.28,
                tilt: (h(420 + i) - 0.5) * 0.5,
                scale: 0.7 + 0.5 * h(450 + i),
                tint: pick(drops[s], h(480 + i)),
              });
          }
        }
        if (look.shrooms && block === 'forest')
          for (let i = 0; i < look.shrooms; i++)
            if (h(1500 + i) < 0.75) {
              const a = h(1510 + i) * 6.28,
                x = c + 0.5 + Math.cos(a) * 0.52,
                y = r + 0.5 + Math.sin(a) * 0.52;
              if (land(x, y))
                glowW.push({
                  x,
                  y,
                  yaw: h(1520 + i) * 6.28,
                  scale: 0.6 + 0.6 * h(1530 + i),
                  tint: pick([0x70f0dc, 0x90d8ff, 0xc8a0ff], h(1540 + i)),
                });
            }
        if (s >= 2 && beds >= 0 && block === 'forest' && h(52) < 0.7)
          mush.push({
            x: c + 0.12 + 0.1 * h(51),
            y: r + 0.9,
            yaw: h(53) * 6.28,
            scale: 0.75 + 0.35 * h(54),
            tint: pick([0xe04a34, 0xd88a4a, 0xe04a34], h(55)),
          });
      }
    for (const q of plan.scenes) {
      const h = (k) => hash(q.c, q.r, 1900 + k);
      if (q.kind === 'trunk' && s)
        for (let i = 0; i < 6; i++) {
          const u = -11 + i * 4.4,
            [x, y] = sceneAt(q, u, 8.4 + u * 0.36 + 2 * h(i));
          mushW.push({
            x,
            y,
            yaw: h(10 + i) * 6,
            scale: 0.6 + 0.5 * h(20 + i),
            tint: pick([0xe04a34, 0xd88a4a, 0xf0d8b0], h(30 + i)),
          });
        }
      if (kinds && !look.want && (q.kind === 'hives' || q.kind === 'stones' || q.kind === 'well'))
        for (let i = 0; i < 26; i++) {
          const a = h(40 + i) * 6.28,
            d = q.kind === 'hives' ? 7 + 9 * h(70 + i) : 8 + 9 * h(70 + i),
            [x, y] = sceneAt(q, Math.cos(a) * d, Math.sin(a) * d);
          if (land(x, y)) flower(flW, kinds[(q.c + (i % 3 ? 0 : 1)) % 4], x, y, h, i, 0.9);
        }
      if (q.kind === 'scarecrow')
        put(g, GEO.crops[s], M.propS, [{ x: q.x, y: q.y, yaw: q.yaw, lift: -0.4, scale: SC }]);
      if (q.kind === 'spot') put(g, GEO.spots[s], M.propS, [{ x: q.x, y: q.y, yaw: q.yaw, lift: -0.4, scale: SC }]);
    }
    for (const k in fl) {
      yield;
      put(g, GEO[k], M.small, fl[k], { cast: false });
      yield;
      put(g, GEO[k], M.smallW, flW[k], { cast: false });
    }
    yield;
    put(g, GEO.leaf, M.small, leaves, { cast: false });
    put(g, GEO.leaf, M.smallW, leavesW, { cast: false });
    yield;
    put(g, GEO.mushroom, M.tree, mush);
    put(g, GEO.mushroom, M.propS, mushW);
    put(g, GEO.lampcap, M.treeW, glowW);
    put(g, GEO.reeds, M.tree, reed);
    put(g, GEO.reeds, M.treeW, reedW);
    const onWater = (lift) => (d, o) => {
      d.position.set(o.x * U, WATER_Y + lift, o.y * U);
      d.rotation.y = o.yaw;
      d.scale.setScalar(o.scale);
    };
    tints(put2(g, GEO.lily, M.tree, lily, onWater(0), { cast: false, still: true }), lily);
    tints(put2(g, GEO.leaf, M.float, floats, onWater(0.2), { cast: false, still: true }), floats);
  }

  // Birds sit on the corner stones round the old buildings: [x, y] in tiles.
  let perches = [];
  const findPerches = () => {
    perches = [...RUINS.keys()].flatMap((k) => {
      const [c, r] = k.split(',').map(Number);
      return W3.RUIN_POSTS.map(([x, y]) => [c + x, r + y]);
    });
  };

  // ---------- loose bits (clods of snow, torn grass, petals), footprints and rings ----------
  const BITS = 420,
    MARKS = 300,
    bits = [],
    marks = [];
  let bitMesh,
    markMesh,
    bitNext = 0,
    markNext = 0,
    dummy;
  function makePools() {
    dummy = new T.Object3D();
    dummy.rotation.order = 'YXZ';
    bitMesh = new T.InstancedMesh(GEO.bit, MATS.bits, BITS);
    const c = new T.Color(1, 1, 1),
      zero = new T.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < BITS; i++) {
      bits.push({ life: 0 });
      bitMesh.setMatrixAt(i, zero);
      bitMesh.setColorAt(i, c);
    }
    bitMesh.castShadow = false;
    bitMesh.receiveShadow = true;
    const g = new T.BufferGeometry();
    g.setAttribute('position', GEO.mark.attributes.position);
    g.setAttribute('aM', new T.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4));
    markMesh = new T.InstancedMesh(g, MATS.marks, MARKS);
    for (let i = 0; i < MARKS; i++) {
      marks.push({ age: 99, life: 1, kind: 0 });
      markMesh.setMatrixAt(i, zero);
    }
    markMesh.renderOrder = -1;
    for (const m of [bitMesh, markMesh]) {
      m.frustumCulled = false;
      root.add(m);
    }
    const S = [],
      P = [];
    for (let i = 0; i < 900; i++)
      for (const [x, y] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        P.push(x, y, 0);
        S.push(W.hash2(i, 1.5), W.hash2(i, 7.5), W.hash2(i, 3.5));
      }
    const mg = new T.BufferGeometry();
    mg.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    mg.setAttribute('aS', new T.Float32BufferAttribute(S, 3));
    const mo = new T.Mesh(mg, MATS.motes);
    mo.frustumCulled = false;
    mo.renderOrder = 7;
    root.add(mo);
  }
  const RND = (a, b) => a + (b - a) * Math.random();
  function bit(x, y, z, vx, vy, vz, color, size, life, grav = 60, drag = 1) {
    const i = (bitNext = (bitNext + 1) % BITS),
      q = bits[i];
    Object.assign(q, { x, y, z, vx, vy, vz, size, life, full: life, grav, drag, spin: RND(-6, 6), a: RND(0, 6) });
    bitMesh.setColorAt(i, bit.c.set(color));
    bitMesh.instanceColor.needsUpdate = true;
  }
  function mark(kind, x, z, y, yaw, sx, sz, power, life) {
    const i = (markNext = (markNext + 1) % MARKS),
      m = marks[i];
    Object.assign(m, { kind, power, life, age: 0 });
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(sx, 1, sz);
    dummy.updateMatrix();
    markMesh.setMatrixAt(i, dummy.matrix);
    markMesh.instanceMatrix.needsUpdate = true;
  }
  function stepPools(dt) {
    const wx = 26 * W.wind,
      wz = 12 * W.wind;
    let any = false;
    bits.forEach((q, i) => {
      if (q.life <= 0) return;
      any = true;
      q.life -= dt;
      const f = Math.exp(-q.drag * dt);
      q.vx = (q.vx - wx) * f + wx;
      q.vz = (q.vz - wz) * f + wz;
      q.vy = q.vy * f - q.grav * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      q.a += q.spin * dt;
      if (q.y < 0.4) {
        q.y = 0.4;
        q.vx = q.vz = q.vy = q.spin = 0;
      }
      const k = q.life <= 0 ? 0 : q.size * Math.min(1, q.life / (q.full * 0.4));
      dummy.position.set(q.x, q.y, q.z);
      dummy.rotation.set(q.a, q.a * 0.7, 0);
      dummy.scale.setScalar(k);
      dummy.updateMatrix();
      bitMesh.setMatrixAt(i, dummy.matrix);
    });
    if (any) bitMesh.instanceMatrix.needsUpdate = true;
    const a = markMesh.geometry.attributes.aM;
    marks.forEach((m, i) => {
      m.age += dt;
      const t = m.age / m.life;
      a.setXYZW(i, t, m.kind, t >= 1 ? 0 : m.kind === 0 ? m.power * Math.min(1, (1 - t) * 1.6) : m.power, 0);
    });
    a.needsUpdate = true;
  }
  const PETALS = [
    [0xffffff, 0xe4ecff, 0xc8b088],
    [0x9ad85a, 0xffc4da, 0xffffff, 0x7cc04a],
    [0x8ccc4c, 0xffd23e, 0xffffff, 0x6aaa3c],
    [0xe8602a, 0xc8b450, 0xf5a02c, 0x9aa048],
  ];
  // A tile is bought: what grew there is mown in a puff of grass and petals.
  function mow(c, r) {
    for (let i = 0; i < 34; i++) {
      const a = RND(0, 6.283),
        v = RND(10, 46);
      bit(
        (c + RND(0.1, 0.9)) * U,
        RND(1, 5),
        (r + RND(0.1, 0.9)) * U,
        Math.cos(a) * v,
        RND(30, 78),
        Math.sin(a) * v,
        pick(PETALS[W.season], Math.random()),
        RND(0.4, 0.95),
        RND(0.9, 1.7),
        95,
        1.4,
      );
    }
  }
  function shock(x, z, power) {
    const s = UNI.uShock.value.reduce((a, b) => (a.z > b.z ? a : b));
    s.set(x, z, 0, power);
    scares.push({ x: x / U, y: z / U, r: 2.2 + power * 1.6, t: 0.5 });
    if (W.season === 0 && power > 0.7) {
      const p = pines
        .filter((q) => Math.hypot(q[0] - x, q[1] - z) < U * (2 + power * 1.4))
        .sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z))
        .slice(0, 3);
      p.forEach(shed);
    }
  }
  // A conifer sheds its snow.
  function shed([x, z, r, h]) {
    const D = UNI.uDump.value;
    if (D.some((d) => d.z < 27 && Math.hypot(d.x - x, d.y - z) < 3)) return;
    const s = D.reduce((a, b) => (a.z > b.z ? a : b));
    if (s.z < 27) return;
    s.set(x, z, 0, 1);
    const n = r > 15 ? 110 : 46;
    for (let i = 0; i < n; i++) {
      const t = Math.random(),
        a = RND(0, 6.283),
        q = r * (1 - t) * RND(0.6, 1.1);
      bit(
        x + Math.cos(a) * q,
        6 + t * h * 0.85,
        z + Math.sin(a) * q,
        Math.cos(a) * RND(2, 12),
        RND(-12, 8),
        Math.sin(a) * RND(2, 12),
        i % 3 ? 0xffffff : 0xdce6ff,
        RND(0.35, 1.25),
        RND(1.2, 2.4),
        62,
        1.1,
      );
    }
  }

  // ---------- animals ----------
  const scares = [],
    herd = [];
  let nextShed = 4;
  const KINDS = {
    // walk and run in tiles a second, hop height, how near an enemy may come, scale, body: half its length in tiles
    deer: { walk: 0.42, run: 3.0, hop: 2.6, fear: 2.4, s: 1.12, gait: 7, body: 0.3 },
    stag: { walk: 0.4, run: 3.0, hop: 2.6, fear: 2.2, s: 1.25, gait: 7, body: 0.34 },
    fox: { walk: 0.75, run: 2.9, hop: 1.4, fear: 1.7, s: 1.12, gait: 11, body: 0.25 },
    hare: { walk: 0.8, run: 3.2, hop: 3.4, fear: 1.9, s: 1.15, gait: 6, body: 0.14 },
    squirrel: { walk: 1.1, run: 3, hop: 2, fear: 1.6, s: 1.05, gait: 8, body: 0.13 },
    duck: { walk: 0.22, run: 1.3, hop: 0, fear: 1.7, s: 1.1, gait: 4 },
    drake: { walk: 0.22, run: 1.3, hop: 0, fear: 1.7, s: 1.1, gait: 4 },
    heron: { walk: 0.22, run: 1.6, hop: 0, fear: 2, s: 1.1, gait: 3.2, body: 0.16 },
    bird: { walk: 0, run: 5, hop: 0, fear: 1.2, s: 1.05, gait: 0 },
  };
  let G = null;
  // What animals walk round: circles [x, y, radius in tiles] of set pieces, trees, bushes and rocks, as wide as the shape
  // is up to the height of a deer. Kept per source (scenes, rocks, the plants of a season) and looked up by tile.
  const SOLID = new Set(),
    round = {};
  let near = new Map();
  function girth(geo) {
    // centre, and the radius up to every height
    if (geo.userData.girth) return geo.userData.girth;
    const p = geo.attributes.position.array,
      wide = new Float32Array(100);
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    for (let i = 0; i < p.length; i += 3)
      if (p[i + 1] > 0.3 && p[i + 1] < 15) {
        x0 = Math.min(x0, p[i]);
        x1 = Math.max(x1, p[i]);
        z0 = Math.min(z0, p[i + 2]);
        z1 = Math.max(z1, p[i + 2]);
      }
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    for (let i = 0; i < p.length; i += 3)
      if (p[i + 1] > 0.3) {
        const y = Math.min(99, Math.floor(p[i + 1]));
        wide[y] = Math.max(wide[y], Math.hypot(p[i] - cx, p[i + 2] - cz));
      }
    for (let y = 1; y < 100; y++) wide[y] = Math.max(wide[y], wide[y - 1]);
    return (geo.userData.girth = [cx, cz, wide]);
  }
  function circles(...from) {
    const out = [];
    for (const g of from)
      for (const o of g.children) {
        const geo = nearOf(o.geometry);
        if (!o.isInstancedMesh || !SOLID.has(geo)) continue;
        const [cx, cz, wide] = girth(geo),
          a = o.instanceMatrix.array;
        for (let i = 0; i < o.count * 16; i += 16) {
          const k = Math.hypot(a[i], a[i + 1], a[i + 2]);
          out.push([
            (a[i] * cx + a[i + 8] * cz + a[i + 12]) / U,
            (a[i + 2] * cx + a[i + 10] * cz + a[i + 14]) / U,
            (wide[Math.min(99, Math.floor(14 / k))] * k) / U,
          ]);
        }
      }
    return out;
  }
  const tileId = (x, y) => (Math.floor(y) + 4) * 64 + Math.floor(x) + 4;
  function mapSolids() {
    near = new Map();
    const reach = 0.36; // the largest body
    for (const k in round)
      for (const q of round[k])
        for (let y = Math.floor(q[1] - q[2] - reach); y <= q[1] + q[2] + reach; y++)
          for (let x = Math.floor(q[0] - q[2] - reach); x <= q[0] + q[2] + reach; x++) {
            const id = tileId(x, y);
            if (!near.has(id)) near.set(id, []);
            near.get(id).push(q);
          }
  }
  // Room for an animal of this size: clear of everything solid, of the road, and the ponds.
  function walkable(x, y, body) {
    if (W.islandSD(x, y) > -0.6) return false;
    for (let i = 0; i < 5; i++) {
      const c = Math.floor(x + (i === 1 ? body : i === 2 ? -body : 0)),
        r = Math.floor(y + (i === 3 ? body : i === 4 ? -body : 0)),
        k = c + ',' + r;
      if (
        inMap(c, r) &&
        (G.owned.has(k) || BLOCKS[k] === 'water' || (!i && (BLOCKS[k] || G.path.cells.has(k) || RUINS.has(k))))
      )
        return false;
    }
    for (const q of near.get(tileId(x, y)) || []) if (Math.hypot(q[0] - x, q[1] - y) < q[2] + body) return false;
    return true;
  }
  const roomFor = (a) => (a.k.body ? (x, y) => walkable(x, y, a.k.body) : swims);
  const swims = (x, y) => W.maskAt('water', x, y) > 0.97;
  const reach = (ok, x0, y0, x1, y1) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1);
    for (let i = 1; i <= n; i++) if (!ok(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n)) return false;
    return true;
  };
  function buildAnimals(game) {
    const g = groups.animals;
    G = game;
    for (const m of [...g.children]) {
      g.remove(m);
      m.dispose();
    }
    herd.length = 0;
    const seed = (game.mapSeed || 0) % 991,
      open = [],
      pond = [];
    for (let i = 0; i < 1500; i++) {
      const x = W.hash2(i, seed + 0.5) * W.COLS,
        y = W.hash2(i + 0.5, seed + 9) * W.ROWS;
      if (walkable(x, y, 0.34)) open.push([x, y]);
      else if (swims(x, y) && !game.owned.has(Math.floor(x) + ',' + Math.floor(y))) pond.push([x, y]);
    }
    const add = (kind, p, o) => {
      if (p)
        herd.push({
          kind,
          k: KINDS[kind],
          x: p[0],
          y: p[1],
          yaw: RND(0, 6),
          st: 'idle',
          t: RND(0.5, 5),
          ph: RND(0, 6),
          coat: W.turn.to,
          v: 0,
          amp: 0,
          head: 0,
          tail: 0,
          air: 0,
          pitch: 0,
          prints: 0,
          look: RND(0, 0.3),
          ...o,
        });
    };
    const look = W.look(W.biome),
      many = { deer: 3, stag: 1, fox: 1, hare: 6, squirrel: 4, duck: 7, heron: 0, bird: 9, ...look.herd };
    const woodsNear = (p) =>
        Math.min(
          ...Object.keys(BLOCKS)
            .filter((k) => BLOCKS[k] === 'forest')
            .map((k) => {
              const [c, r] = k.split(',').map(Number);
              return Math.hypot(c + 0.5 - p[0], r + 0.5 - p[1]);
            }),
        ),
      wood = [...open].sort((a, b) => woodsNear(a) - woodsNear(b));
    if (open.length) {
      const h0 = open[Math.floor(open.length * 0.31)],
        close = (p, n, r) =>
          open
            .filter((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < r && Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.5)
            .slice(0, n);
      if (many.stag) add('stag', h0);
      for (const p of close(h0, many.deer, 2)) add('deer', p);
      for (let i = 0; i < many.fox; i++) add('fox', wood[3 + i * 40]);
      for (let i = 0; i < many.hare; i++) add('hare', open[Math.floor(((i + 0.5) / many.hare) * open.length)]);
      for (let i = 0; i < many.squirrel; i++) add('squirrel', wood[Math.min(wood.length - 1, 6 + i * 9)]);
    }
    if (many.heron) {
      const bank = open.filter(
        ([x, y]) =>
          W.maskAt('water', x, y) > 0.02 ||
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([a, b]) => W.maskAt('water', x + a * 0.5, y + b * 0.5) > 0.4),
      );
      for (let i = 0; i < many.heron && bank.length; i++)
        add('heron', bank[Math.floor(((i + 0.5) / many.heron) * bank.length)]);
    }
    for (let i = 0; i < many.duck; i++)
      if (pond.length && !hot()) add(i % 2 ? 'duck' : 'drake', pond[Math.floor(((i + 0.5) / many.duck) * pond.length)]);
    for (let i = 0; i < 5 && perches.length; i++) {
      const p = perches[Math.floor(((i + 0.4) / 5) * perches.length)];
      add('bird', p, { post: p, y0: W3.RUIN_POST_H });
    }
    for (const kind in KINDS) {
      const list = herd.filter((a) => a.kind === kind);
      if (!list.length) continue;
      GEO[kind].setAttribute('aAnim', new T.InstancedBufferAttribute(new Float32Array(list.length * 4), 4));
      const m = new T.InstancedMesh(GEO[kind], MATS.beast, list.length);
      m.customDepthMaterial = MATS.beast.userData.depth;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      list.forEach((a, i) => {
        a.mesh = m;
        a.i = i;
      });
      g.add(m);
    }
    herd.forEach(coat);
  }
  const COATS = {
    heron: [0xdde2f0, 0xc8d0e4, 0xc4cee4, 0xccccd8],
    deer: [0xb89a7c, 0xc07a42, 0xc87c3e, 0xa86838],
    stag: [0xe4e6f0, 0xb06c38, 0xb87038, 0x985a30],
    fox: [0xf07a28, 0xe87428, 0xe87024, 0xe0641c],
    hare: [0xf4f6ff, 0xb89468, 0xb08a5c, 0xa07c54],
    squirrel: [0xa8543a, 0xc0562a, 0xc85a28, 0xb84a22],
    duck: [0xffffff, 0xffffff, 0xffffff, 0xffffff],
    drake: [0xffffff, 0xffffff, 0xffffff, 0xffffff],
    bird: [0x8a705c, 0x8a6e54, 0x8a6e54, 0x846650],
  };
  function coat(a) {
    const c = bit.c;
    a.mesh.setColorAt(
      a.i,
      c
        .set((W.look(W.biome).coats?.[a.kind] || COATS[a.kind])[a.coat])
        .multiplyScalar(0.92 + 0.16 * ((a.i * 0.37) % 1)),
    );
    a.mesh.instanceColor.needsUpdate = true;
  }
  function flee(a, from) {
    const water = !a.k.body,
      ok = roomFor(a);
    let best = null;
    a.lost = false;
    for (let i = 0; i < 14; i++) {
      const an = RND(0, 6.283),
        d = water ? RND(0.6, 2) : RND(1.6, 5),
        x = a.x + Math.cos(an) * d,
        y = a.y + Math.sin(an) * d;
      if (!ok(x, y) || !reach(ok, a.x, a.y, x, y)) continue;
      const s = Math.hypot(x - from.x, y - from.y);
      if (!best || s > best.s) best = { s, x, y };
    }
    if (!best && !water && !ok(a.x, a.y))
      for (let i = 0; i < 60; i++) {
        const an = RND(0, 6.283),
          d = RND(0.6, 4),
          x = a.x + Math.cos(an) * d,
          y = a.y + Math.sin(an) * d;
        if (ok(x, y) && (!best || d < best.s)) {
          best = { s: d, x, y };
          a.lost = true;
        }
      } // its land was sold, or something grew there: out by the shortest way
    if (best && Math.hypot(best.x - from.x, best.y - from.y) > Math.hypot(a.x - from.x, a.y - from.y) - 0.3) {
      a.st = 'run';
      a.tx = best.x;
      a.ty = best.y;
    } else {
      a.st = 'idle';
      a.t = 1;
    }
  }
  function threat(a) {
    const f = a.k.fear;
    for (const s of scares) if (Math.hypot(s.x - a.x, s.y - a.y) < s.r) return s;
    if (G.enemies)
      for (const e of G.enemies) if (e.travel > 0 && Math.abs(e.x - a.x) < f && Math.abs(e.y - a.y) < f) return e;
    return null;
  }
  function stepAnimal(a, dt, time) {
    const K = a.k,
      bird = a.kind === 'bird',
      water = a.kind === 'duck' || a.kind === 'drake',
      frozen = UNI.uFrost.value > 0.5;
    let head = 0,
      v = 0,
      air = 0,
      pitch = 0,
      amp = 0,
      tail = 0;
    if ((a.look -= dt) < 0) {
      a.look = 0.22 + Math.random() * 0.1;
      const t = a.st !== 'run' && a.st !== 'fly' ? threat(a) : null;
      if (t && a.st !== 'alert') {
        a.st = 'alert';
        a.t = RND(0.08, 0.3);
        a.from = { x: t.x, y: t.y };
      }
      if (!bird && !water) {
        const ok = roomFor(a);
        if (a.st === 'idle' && !ok(a.x, a.y)) flee(a, { x: a.x, y: a.y });
        else if ((a.st === 'walk' || a.st === 'run') && !a.lost && !reach(ok, a.x, a.y, a.tx, a.ty)) {
          a.st = 'idle';
          a.t = 0.2;
        } // something new stands in the way
      }
    }
    a.t -= dt;
    if (a.st === 'alert') {
      head = 0.28;
      tail = 1;
      if (a.t < 0) {
        if (bird) fly(a);
        else flee(a, a.from);
      }
    } else if (a.st === 'idle') {
      if (a.kind === 'deer' || a.kind === 'stag')
        head = Math.sin(time * 0.23 + a.i * 2.1) > -0.35 ? -1.5 + 0.1 * Math.sin(time * 3 + a.i) : 0.1;
      else if (water) {
        head = Math.sin(time * 0.5 + a.i * 3) * 0.16;
        if (!frozen && Math.sin(time * 0.37 + a.i * 2.7) > 0.93) {
          pitch = -1.15;
          head = -0.7;
        }
      } else if (bird) {
        head = Math.sin(time * 1.1 + a.i * 4) > 0.6 ? -0.5 : 0.1 * Math.sin(time * 2.3 + a.i);
        if (Math.sin(time * 0.7 + a.i * 9) > 0.985) air = 0.8;
      } else head = Math.sin(time * 0.6 + a.i * 2) > 0.1 ? -0.4 + 0.08 * Math.sin(time * 9 + a.i) : 0.22;
      if (a.t < 0) {
        if (bird) {
          if (Math.random() < 0.3) fly(a);
          else {
            a.t = RND(2, 7);
            a.yaw += RND(-1.4, 1.4);
          }
        } else if (a.kind === 'fox' && Math.random() < 0.4) {
          a.st = 'pounce';
          a.t = 0.95;
        } else {
          const ok = roomFor(a);
          a.lost = false;
          a.t = RND(1, 2.4);
          for (let i = 0; i < 8; i++) {
            const an = RND(0, 6.283),
              d = RND(0.4, water ? 1.3 : 1.9),
              x = a.x + Math.cos(an) * d,
              y = a.y + Math.sin(an) * d;
            if (ok(x, y) && reach(ok, a.x, a.y, x, y)) {
              a.st = 'walk';
              a.tx = x;
              a.ty = y;
              break;
            }
          }
        }
      }
    } else if (a.st === 'pounce') {
      // a fox after a mouse under the snow
      const t = 1 - a.t / 0.95;
      if (t < 0.35) {
        head = -0.3 - 0.4 * t;
        pitch = 0.12;
      } else {
        const q = Math.min(1, (t - 0.35) / 0.5);
        air = Math.sin(q * Math.PI) * 11;
        pitch = 0.9 * Math.cos(q * Math.PI);
        v = q < 1 ? 1.1 : 0;
        tail = 1;
      }
      if (a.t < 0) {
        a.st = 'idle';
        a.t = RND(2, 4);
        for (let i = 0; i < 18; i++) {
          const an = RND(0, 6.28),
            s = RND(6, 26);
          bit(
            a.x * U + Math.cos(a.yaw) * 6,
            1,
            a.y * U - Math.sin(a.yaw) * 6,
            Math.cos(an) * s,
            RND(18, 50),
            Math.sin(an) * s,
            W.season ? 0x8ab04c : 0xffffff,
            RND(0.3, 0.8),
            RND(0.6, 1.1),
            90,
            1,
          );
        }
      }
      const nx = a.x + Math.cos(a.yaw) * v * dt,
        ny = a.y - Math.sin(a.yaw) * v * dt;
      if (walkable(nx, ny, K.body)) {
        a.x = nx;
        a.y = ny;
      }
    } else if (a.st === 'fly') {
      const q = Math.min(1, (a.f += dt / a.len)),
        e = q * q * (3 - 2 * q);
      a.x = mix(a.x0, a.tx, e);
      a.y = mix(a.y0b, a.ty, e);
      air = Math.sin(q * Math.PI) * a.peak;
      tail = q < 0.96 ? 1 : 0;
      pitch = Math.cos(q * Math.PI) * 0.5;
      if (q >= 1) {
        a.st = 'idle';
        a.t = RND(3, 9);
      }
    } else {
      // walk, run
      const run = a.st === 'run',
        dx = a.tx - a.x,
        dy = a.ty - a.y,
        d = Math.hypot(dx, dy);
      v = run ? K.run : K.walk;
      if (d < v * dt + 0.02) {
        a.st = 'idle';
        a.t = run ? RND(1.5, 3) : RND(2, 7);
      } else {
        a.x += (dx / d) * v * dt;
        a.y += (dy / d) * v * dt;
        const to = Math.atan2(-dy, dx);
        let q = (to - a.yaw) % 6.2832;
        if (q > 3.1416) q -= 6.2832;
        if (q < -3.1416) q += 6.2832;
        a.yaw += q * (1 - Math.exp(-dt * (run ? 14 : 6)));
      }
      a.ph += dt * K.gait * (run ? 2.1 : 1);
      amp = run ? 0.85 : 0.42;
      tail = run ? 1 : 0;
      head = run ? -0.12 : 0.02;
      if (K.hop && (run || a.kind === 'hare' || a.kind === 'squirrel')) {
        const s = Math.sin(a.ph * 0.5 * (a.kind === 'hare' || a.kind === 'squirrel' ? 2 : 1));
        air = Math.abs(s) * K.hop * (run ? 1 : 0.55);
        pitch =
          Math.cos(a.ph * (a.kind === 'hare' || a.kind === 'squirrel' ? 1 : 0.5)) * Math.sign(s) * (run ? 0.26 : 0.14);
      }
      a.prints += v * dt;
      if (water && !frozen && a.prints > 0.16) {
        a.prints = 0;
        mark(
          2,
          a.x * U - Math.cos(a.yaw) * 5,
          a.y * U + Math.sin(a.yaw) * 5,
          WATER_Y + 0.4,
          a.yaw,
          6.4,
          4.4,
          run ? 0.9 : 0.5,
          1.1,
        );
      }
      const stride = a.kind === 'hare' || a.kind === 'squirrel' ? 0.3 : 0.13;
      if (!water && frozen && a.prints > stride) {
        a.prints = 0;
        a.side = -(a.side || 1);
        const s = a.side * (a.kind === 'deer' || a.kind === 'stag' ? 1 : 0.7),
          big = a.kind === 'deer' || a.kind === 'stag';
        mark(
          0,
          a.x * U + Math.sin(a.yaw) * s,
          a.y * U + Math.cos(a.yaw) * s,
          W.heightAt(a.x, a.y) + 0.55,
          a.yaw,
          big ? 0.95 : 0.8,
          big ? 0.62 : 0.6,
          0.85,
          34,
        );
      }
    }
    if (water && !frozen && a.st === 'idle' && Math.random() < dt * 0.45)
      mark(1, a.x * U, a.y * U, WATER_Y + 0.4, 0, 8, 8, 0.6, 2.2);
    const e = 1 - Math.exp(-dt * 9);
    a.head += (head - a.head) * e;
    a.amp += (amp - a.amp) * e;
    a.tail += (tail - a.tail) * e;
    a.air += (air - a.air) * (1 - Math.exp(-dt * 26));
    a.pitch += (pitch - a.pitch) * (1 - Math.exp(-dt * 12));
    let y0;
    if (bird) y0 = 10.4 + W.heightAt(a.x, a.y);
    else if (water) y0 = WATER_Y + (frozen ? 0.5 : -0.2 + Math.sin(time * 1.7 + a.i) * 0.25);
    else y0 = W.heightAt(a.x, a.y) + 0.2;
    dummy.position.set(a.x * U, y0 + a.air, a.y * U);
    dummy.rotation.set(0, a.yaw, a.pitch);
    dummy.scale.setScalar(K.s);
    dummy.updateMatrix();
    a.mesh.setMatrixAt(a.i, dummy.matrix);
    a.mesh.geometry.attributes.aAnim.setXYZW(a.i, a.ph, a.amp, a.head, a.tail);
  }
  function fly(a) {
    const to = perches.filter((p) => !herd.some((b) => b.post === p) && Math.hypot(p[0] - a.x, p[1] - a.y) > 1.5),
      p = to[Math.floor(Math.random() * to.length)];
    if (!p) {
      a.st = 'idle';
      a.t = 3;
      return;
    }
    const d = Math.hypot(p[0] - a.x, p[1] - a.y);
    a.post = p;
    a.x0 = a.x;
    a.y0b = a.y;
    a.tx = p[0];
    a.ty = p[1];
    a.f = 0;
    a.len = 0.5 + d / 5;
    a.peak = 10 + Math.min(26, d * 5);
    a.yaw = Math.atan2(-(a.ty - a.y), a.tx - a.x);
    a.st = 'fly';
  }
  function stepAnimals(dt, time) {
    let coats = 2; // new coats a frame
    for (const a of herd) {
      if (a.kind === 'bird' && a.st !== 'fly' && !perches.some((p) => p[0] === a.post[0] && p[1] === a.post[1])) fly(a);
      if (a.coat !== W.turn.to && coats > 0 && W.turn.at(a.x, a.y) > 0.4) {
        coats--;
        a.coat = W.turn.to;
        coat(a);
      }
      stepAnimal(a, dt, time);
    }
    for (const m of groups.animals.children) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.aAnim.needsUpdate = true;
    }
    for (let i = scares.length - 1; i >= 0; i--) if ((scares[i].t -= dt) < 0) scares.splice(i, 1);
  }

  // ---------- events of the game ----------
  let scene = null;
  const HANDLERS = {
    'td:impact': ({ t, target }) => {
      if (target && t.key === 'cannon') shock(target.x * U, target.y * U, 0.55);
      else if (target && t.key === 'fire') scares.push({ x: target.x, y: target.y, r: 1.8, t: 0.4 });
    },
    'td:ability': (e) => {
      if (e.phase === 'impact') shock(e.x * U, e.y * U, e.kind === 'meteor' ? 1.9 : 1.2);
    },
    'td:bossDeath': ({ e }) => shock(e.x * U, e.y * U, 2),
    'td:bossSpawn': ({ e }) => {
      if (e) shock(e.x * U, e.y * U, 1.3);
    },
  };
  const unsubscribe = () => {
    if (scene) for (const n in HANDLERS) scene.events.off(n, HANDLERS[n]);
    scene = null;
  };
  function subscribe(game) {
    if (scene === game) return;
    unsubscribe();
    if (!game.events) return;
    scene = game;
    for (const n in HANDLERS) game.events.on(n, HANDLERS[n]);
    game.events.once('shutdown', unsubscribe);
  }

  // ---------- a click on the diorama ----------
  // The ground answers a landing (feel.js) or a click: grass and trees sway, animals near it look up and run.
  W3.rustle = (x, y, power) => {
    if (W && root) shock(x * U, y * U, power);
  };
  // What each set piece throws up when it is clicked: [colours, how many, up, spread, size, gravity], and its name for the sound.
  const POPS = {
    snowman: [[0xffffff, 0xb8d0f4], 30, 74, 34, 0.9, 110],
    leaves: [[0xe8602a, 0xf5a02c, 0xd8402c, 0xc8b450], 44, 92, 44, 1, 46],
    picnic: [[0xf4e0b0, 0xe85a48, 0xffffff], 14, 70, 26, 0.6, 120],
    hives: [[0xffc428, 0x3a2a18, 0xffd860], 26, 46, 40, 0.5, -6],
    well: [[0x9adcf4, 0xffffff, 0x5ab4e0], 30, 118, 20, 0.6, 170],
    scarecrow: [[0xe8c468, 0xd8b058], 20, 64, 34, 0.7, 60],
    haycart: [[0xe8c468, 0xf0d480], 30, 72, 40, 0.8, 60],
    camp: [[0xff9a30, 0xffd060, 0xff6a20], 26, 96, 22, 0.5, 8],
    forge: [[0xff9a30, 0xffd060, 0xff6a20], 26, 96, 22, 0.5, 8],
  };
  const wobbles = []; // { o, i, m: its matrix at rest, x, y, z, t }
  function wobble(q) {
    if (wobbles.some((w) => w.q === q)) return;
    for (const group of [groups.scenes, cur && cur.litter])
      for (const o of (group && group.children) || []) {
        if (!o.isInstancedMesh || o.count > 4) continue;
        for (let i = 0; i < o.count; i++) {
          const m = new T.Matrix4();
          o.getMatrixAt(i, m);
          const e = m.elements;
          if (Math.abs(e[12] / U - q.x) > 0.03 || Math.abs(e[14] / U - q.y) > 0.03) continue;
          wobbles.push({ q, o, i, m, x: e[12], y: e[13], z: e[14], t: 0 });
        }
      }
  }
  function stepWobbles(dt) {
    for (let n = wobbles.length - 1; n >= 0; n--) {
      const w = wobbles[n],
        m = dummy.matrix;
      w.t += dt;
      const on = w.t < 0.8 && w.o.parent,
        s = on ? 0.42 * Math.exp(-5 * w.t) * Math.sin(19 * w.t) : 0;
      m.makeScale(1 + s * 0.45, 1 - s, 1 + s * 0.45);
      m.setPosition(w.x - w.x * (1 + s * 0.45), w.y * s, w.z - w.z * (1 + s * 0.45));
      m.multiply(w.m);
      if (w.o.parent) {
        w.o.setMatrixAt(w.i, m);
        w.o.instanceMatrix.needsUpdate = true;
      }
      if (!on) wobbles.splice(n, 1);
    }
  }
  // A click at a map point (world px): the thing nearest to it answers, and its name comes back for the sound.
  W3.places = () => (plan && plan.scenes) || []; // the set pieces: { kind, c, r, x, y, yaw }, for villagers.js
  W3.poke = (sx, sy) => {
    if (!W || !plan || !plan.scenes) return '';
    const g = unproj(sx, sy),
      over = (x, y, wide, tall) => {
        const p = proj(x, y),
          dy = p.sy - sy;
        return Math.abs(p.sx - sx) < wide && dy > -10 && dy < tall
          ? Math.abs(p.sx - sx) + Math.abs(dy - tall * 0.35)
          : 99;
      };
    let beast = null,
      near = 30;
    for (const a of herd) {
      const d = over(a.x, a.y, 13, 24);
      if (d < near) {
        near = d;
        beast = a;
      }
    }
    if (beast) {
      // a jump on the spot, and off it goes
      beast.st = 'alert';
      beast.t = 0.12;
      beast.from = { x: g.x, y: g.y };
      beast.air = 9;
      return beast.k.body ? (beast.kind === 'heron' ? 'bird' : 'beast') : beast.kind === 'bird' ? 'bird' : 'duck';
    }
    let piece = null;
    near = 40;
    for (const q of plan.scenes) {
      const d = over(q.x, q.y, 20, 30);
      if (d < near) {
        near = d;
        piece = q;
      }
    }
    if (piece) {
      const kind = piece.kind === 'spot' ? ['snowman', 'picnic', 'picnic', 'leaves'][W.season] : piece.kind,
        [colors, n, up, wide, size, grav] = POPS[kind] || [PETALS[W.season], 10, 50, 26, 0.6, 80],
        y0 = W.heightAt(piece.x, piece.y) + 9;
      wobble(piece);
      for (let i = 0; i < n; i++) {
        const a = RND(0, 6.283),
          v = RND(0.2, 1) * wide;
        bit(
          piece.x * U + Math.cos(a) * 4,
          y0 + RND(0, 8),
          piece.y * U + Math.sin(a) * 4,
          Math.cos(a) * v,
          up * RND(0.5, 1),
          Math.sin(a) * v,
          pick(colors, Math.random()),
          size * RND(1.4, 2.6),
          RND(0.8, 1.6),
          grav,
          1.2,
        );
      }
      shock(piece.x * U, piece.y * U, 0.35);
      return kind;
    }
    const tile = BLOCKS[Math.floor(g.x) + ',' + Math.floor(g.y)];
    if (tile === 'water') {
      for (let i = 0; i < 2; i++) mark(1, g.x * U, g.y * U, WATER_Y + 0.4, 0, 8 + i * 5, 8 + i * 5, 0.8, 1.6 + i * 0.6);
      scares.push({ x: g.x, y: g.y, r: 1.4, t: 0.4 });
      return UNI.uFrost.value > 0.5 ? 'ice' : 'water';
    }
    // The crown of a tree covers the tiles behind it: look down the screen for its trunk.
    for (let k = 0; k < 3; k++) {
      const q = unproj(sx, sy + k * 14),
        id = Math.floor(q.x) + ',' + Math.floor(q.y);
      if (BLOCKS[id] !== 'forest') continue;
      const x = (Math.floor(q.x) + 0.5) * U,
        z = (Math.floor(q.y) + 0.5) * U;
      shock(x, z, 0.75); // in winter this shakes the snow off the pines
      if (W.season)
        for (let i = 0; i < 22; i++)
          bit(
            x + RND(-14, 14),
            RND(18, 40),
            z + RND(-14, 14),
            RND(-14, 14),
            RND(-4, 16),
            RND(-14, 14),
            pick(PETALS[W.season], Math.random()),
            RND(0.9, 1.8),
            RND(1.4, 2.6),
            26,
            1.6,
          );
      return 'tree';
    }
    if (inMap(Math.floor(g.x), Math.floor(g.y))) shock(g.x * U, g.y * U, 0.3);
    return '';
  };

  // ---------- owned land ----------
  // Bought ground is levelled (see W.heightAt), so what stands on it settles. Every group knows its instances by tile.
  const stand = {};
  const rough = (x, y) => (W.noise(x * 0.8 + 3, y * 0.8 + 9) - 0.5) * 1.6;
  function survey(group) {
    const at = new Map();
    for (const o of group.children) {
      if (!o.isInstancedMesh || o.userData.still) continue;
      const a = o.instanceMatrix.array;
      for (let i = 0; i < o.count; i++) {
        const [x, y] = o.userData.at || [a[i * 16 + 12] / U, a[i * 16 + 14] / U],
          id = Math.floor(x) + ',' + Math.floor(y),
          h = rough(x, y);
        if (!at.has(id)) at.set(id, []);
        at.get(id).push({ o, i: i * 16 + 13, x, y, h, y0: a[i * 16 + 13] - h * (1 - W.maskAt('owned', x, y)) });
      }
    }
    return at;
  }
  function settle(tiles) {
    const near = new Set();
    for (const [c, r] of tiles)
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) near.add(c + i + ',' + (r + j));
    for (const at of [stand.scenes, stand.rocks, ...(cur ? cur.stand : []), ...(next ? next.stand : [])])
      for (const id of near)
        for (const q of at?.get(id) || []) {
          q.o.instanceMatrix.array[q.i] = q.y0 + q.h * (1 - W.maskAt('owned', q.x, q.y));
          q.o.instanceMatrix.needsUpdate = true;
        }
  }
  function syncOwned(game, now) {
    const changed = [];
    for (let r = 0; r < W.ROWS; r++)
      for (let c = 0; c < W.COLS; c++) {
        const i = (r + W.M) * TW + c + W.M,
          to = game.owned.has(c + ',' + r) ? 1 : 0;
        if (to !== tidyTo[i]) changed.push([c, r]);
        if (to && !tidyTo[i] && !now) mow(c, r);
        tidyTo[i] = to;
        if (now) tidyNow[i] = to;
      }
    // Land beyond the map edge follows the tile beside it, so the tidy ground ends inside the map.
    if (now) writeTidy(true);
    else if (changed.length) settle(changed);
    return changed.length;
  }
  function writeTidy(force, dt = 0) {
    let moved = force;
    for (let i = 0; i < TW * TH; i++)
      if (tidyNow[i] !== tidyTo[i]) {
        const d = tidyTo[i] - tidyNow[i];
        tidyNow[i] = Math.abs(d) <= dt / 1.1 ? tidyTo[i] : tidyNow[i] + (Math.sign(d) * dt) / 1.1;
        moved = true;
      }
    if (!moved) return;
    for (let i = 0; i < TW * TH; i++) tidy[i * 4] = Math.round(tidyNow[i] * 255);
    UNI.uTidy.value.needsUpdate = true;
  }

  // Compiles every material and uploads every shape before it is needed, so that no season stutters when it arrives.
  function warmUp() {
    const g = new T.Group(),
      c = new T.Color(1, 1, 1),
      zero = new T.Matrix4().makeScale(0, 0, 0),
      one = (geo, mat, cast, tint) => {
        const m = new T.InstancedMesh(geo, mat, 1);
        m.setMatrixAt(0, zero);
        if (tint) m.setColorAt(0, c);
        m.castShadow = cast;
        m.receiveShadow = true;
        m.frustumCulled = false;
        if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth;
        g.add(m);
      };
    for (const tint of [true, false]) {
      for (const k of ['solid', 'prop']) one(GEO.leaf, MATS[k], true, tint);
      for (const M of [...SETS, STAYS]) for (const k in M) if (M[k].isMaterial) one(GEO.leaf, M[k], true, tint);
    }
    for (const k in GEO)
      for (const geo of Array.isArray(GEO[k]) ? GEO[k] : [GEO[k]])
        if (geo && geo.attributes.aSurf && !geo.attributes.aBone) {
          one(geo, MATS.solid, false, true);
          if (geo.userData.far) one(geo.userData.far, MATS.solid, false, true);
        }
    root.add(g);
    return g;
  }

  // ---------- the turn of a season ----------
  function newSet(season, side) {
    const set = {
      season,
      side,
      M: SETS[side],
      trees: new T.Group(),
      litter: new T.Group(),
      pines: [],
      tops: [],
      stand: [],
      job: null,
      done: false,
    };
    set.trees.name = 'trees';
    set.litter.name = 'litter';
    set.litter.userData.noMirror = true;
    root.add(set.trees, set.litter);
    return set;
  }
  function dropSet(set) {
    if (set) {
      set.job = null;
      for (const g of [set.trees, set.litter]) {
        W.clear(g);
        root.remove(g);
      }
    }
  }
  function* buildSet(game, set) {
    yield* buildLitter(game, set);
    yield* buildTrees(game, set);
    yield;
    set.stand.push(survey(set.litter));
    yield;
    set.stand.push(survey(set.trees));
    yield;
    set.round = circles(set.trees, set.litter);
    set.tops.sort((a, b) => W.turn.when(a[0], a[1]) - W.turn.when(b[0], b[1]));
    set.done = true;
  }
  // Another map: what stands becomes the old set and stays until the front of the new map reaches it. If a front was
  // crossing the island just then, both its sets are joined first, every plant as large as it is at this moment.
  let leaving = [];
  function sizeAt(set, x, z) {
    // the twin of natSweep in the shaders
    const f = W.turn.was,
      side = set.M.side.value;
    if (f > 2 || f < -0.5) return side > 0.5 === f > 2 ? 1 : 0;
    const k = Math.min(
      1,
      Math.max(
        0,
        (f - W.turn.when(x / U, z / U) - (W.hash2(Math.floor(x * 0.7), Math.floor(z * 0.7)) - 0.5) * 0.09) / 0.42,
      ),
    );
    if (side < 0.5) {
      const q = Math.min(k / 0.68, 1);
      return 1 - q * q * (3 - 2 * q);
    }
    const q = Math.min(1, Math.max(0, (k - 0.16) / 0.84));
    return q >= 1 ? 1 : 1 - Math.exp(-4 * q) * Math.cos(q * 7) * (1 - q ** 4);
  }
  const shrink = (a, i, k) => {
    for (let j = 0; j < 12; j++) if (j % 4 < 3) a[i + j] *= k;
  };
  function hold(set) {
    for (const g of [set.trees, set.litter])
      for (const o of [...g.children]) {
        const a = o.instanceMatrix.array,
          c = o.instanceColor?.array;
        let n = 0;
        for (let i = 0; i < o.count; i++) {
          const k = sizeAt(set, a[i * 16 + 12], a[i * 16 + 14]);
          if (k < 0.03) continue;
          if (n !== i) {
            a.copyWithin(n * 16, i * 16, i * 16 + 16);
            if (c) c.copyWithin(n * 3, i * 3, i * 3 + 3);
          }
          shrink(a, n * 16, k);
          n++;
        }
        if (!n) {
          g.remove(o);
          o.dispose();
          continue;
        }
        o.count = n;
        o.instanceMatrix.needsUpdate = true;
        if (c) o.instanceColor.needsUpdate = true;
      }
  }
  function retire(game) {
    const was = W.turn.was;
    if (next && was < -0.5) {
      dropSet(next);
      next = null;
    } // it had not come up yet
    if (was < 2 && was > -0.5) {
      leaving = [];
      hold(cur);
      if (next) {
        finish(next);
        hold(next);
        const to = new Map(
          Object.keys(next.M)
            .filter((k) => k !== 'side')
            .map((k) => [next.M[k], cur.M[k]]),
        );
        for (const n of ['trees', 'litter'])
          for (const o of [...next[n].children]) {
            o.material = to.get(o.material);
            if (o.customDepthMaterial) o.customDepthMaterial = o.material.userData.depth;
            cur[n].add(o);
          }
        dropSet(next);
        next = null;
      }
    } else if (next) {
      dropSet(cur);
      cur = next;
      next = null;
    } // it had just arrived everywhere
    cur.stand = [];
    cur.pines = pines = [];
    cur.fly = cur.tops.length;
    // Old plants that would stand in the way of the new map, or hang over its road, go at once.
    const ends = endsOf(game);
    for (const g of [cur.trees, cur.litter])
      for (const o of g.children) {
        const [, , wide] = girth(nearOf(o.geometry)),
          a = o.instanceMatrix.array;
        for (let i = 0; i < o.count; i++) {
          const at = i * 16,
            y = a[at + 13],
            x = a[at + 12] / U,
            z = a[at + 14] / U,
            r = (wide[99] * Math.hypot(a[at], a[at + 1], a[at + 2])) / U,
            k = Math.floor(x) + ',' + Math.floor(z);
          if (y < -3) continue; // lies on a pond
          if (
            roadDist(game, x, z) < r * 0.9 + 0.05 ||
            W.maskAt('water', x, z) > 0.1 ||
            BLOCKS[k] === 'rock' ||
            RUINS.has(k) ||
            plan.taken.has(k) ||
            ends.some((e) => Math.hypot(e.x - x, e.y - z) < 1.6 + r)
          )
            leaving.push({ o, at, k: 1 });
        }
      }
    cur.round = circles(cur.trees, cur.litter);
  }
  function stepLeaving(dt) {
    if (!leaving.length) return;
    for (const q of leaving) {
      const k = Math.max(0, q.k - dt / 0.3),
        s = (v) => v * v * (3 - 2 * v);
      shrink(q.o.instanceMatrix.array, q.at, s(k) / s(q.k));
      q.k = k;
      q.o.instanceMatrix.needsUpdate = true;
    }
    leaving = leaving.filter((q) => q.k > 0);
  }
  function finish(set, ms = 1e9) {
    const t = performance.now();
    while (set.job && performance.now() - t < ms) if (set.job.next().done) set.job = null;
  }
  // What flies up where the front passes a tree: snow that falls off, petals, green, leaves.
  const GUST = [
    [0xffffff, 0xe4ecff, 0xffffff],
    [0xffc4da, 0xffffff, 0x9ad85a],
    [0x9acc50, 0xb8dc6a, 0xfff0a0],
    [0xe8602a, 0xf5a02c, 0xf7c840],
  ];
  function puff(set, from, to) {
    const f = UNI.uTurn.value - 0.1;
    let n = 0;
    while (set.fly < set.tops.length && W.turn.when(set.tops[set.fly][0], set.tops[set.fly][1]) < f) {
      const [x, y, h] = set.tops[set.fly++];
      if (++n > 14) continue;
      for (let i = 0; i < 4; i++) {
        const old = i < 2,
          a = RND(0, 6.283),
          snow = (old ? from : to) === 0;
        bit(
          x * U + Math.cos(a) * 7,
          h * RND(0.4, 1.2) + 2,
          y * U + Math.sin(a) * 7,
          Math.cos(a) * RND(4, 16) + 14,
          snow && old ? RND(-6, 12) : RND(10, 36),
          Math.sin(a) * RND(4, 16) - 7,
          pick(GUST[old ? from : to], Math.random()),
          RND(0.5, 1.15),
          RND(1.2, 2.4),
          snow && old ? 60 : 26,
          1.3,
        );
      }
    }
  }
  // Follows W.turn: builds the coming plants while it waits, lets both sets stand while the front runs, then keeps the new one.
  function stepTurn(game) {
    const turn = W.turn;
    if (turn.stage === 'wait') {
      if (!next || next.season !== turn.to) {
        dropSet(next);
        next = newSet(turn.to, 1 - cur.side);
        next.job = buildSet(game, next);
        next.M.side.value = 1;
        cur.M.side.value = 0;
        tintGrass(0, turn.from, turn.bFrom);
        tintGrass(1, turn.to, turn.bTo);
      }
      finish(next, turn.unseen || turn.from === turn.to ? 14 : 4); // another map: the old plants should not wait long on the new land
      if (next.done) {
        turn.hold = false;
        if (!next.fly) {
          next.fly = 0;
          cur.fly = 0;
          round.next = next.round;
          mapSolids();
        }
      }
    } else if (next) {
      finish(next); // only if the wait was cut short
      if (turn.stage === 'run') {
        if (turn.from !== turn.to) puff(cur, turn.from, turn.to);
      } else {
        dropSet(cur);
        cur = next;
        next = null;
        pines = cur.pines;
        round.plants = cur.round;
        delete round.next;
        mapSolids();
      }
    }
  }

  // Shows the light shape of every plant while the whole map is in view, and the full one from close by. Shadows follow.
  function fit(group, close) {
    for (const o of group.children) {
      const g = o.geometry,
        to = g && (close ? g.userData.near : g.userData.far);
      if (to) o.geometry = to;
    }
  }

  let seenMap = null,
    warm = null,
    age = 0;
  W3.register('nature', {
    init(w) {
      W = w;
      T = w.T;
      U = w.U;
      bit.c = new T.Color();
      goal = new T.Color();
      root = new T.Group();
      W.scene.add(root);
      for (const k of ['grass', 'rocks', 'scenes', 'animals']) {
        groups[k] = new T.Group();
        groups[k].name = k;
        root.add(groups[k]);
      }
      groups.grass.userData.noMirror = true; // far too fine to see in the sea
      const t0 = performance.now();
      makeUniforms();
      makeMaterials();
      makeShapes();
      makePools();
      for (const k in GEO)
        if (
          k.startsWith('s_') ||
          /^(pine|spruce|sapling|fir|bare2?|oak|round|spread|maple|poplar|birch|bush|berry|hero\w+|snag|willow|pale|char|elder(Bare)?)$/.test(
            k,
          )
        )
          SOLID.add(GEO[k]);
      for (const g of [
        ...GEO.rocks,
        ...GEO.rocks_basalt,
        ...GEO.rocks_moss,
        ...GEO.rocks_pale,
        ...GEO.rocks_marble,
        ...GEO.spots,
        ...GEO.crops,
      ])
        SOLID.add(g);
      warm = warmUp();
      W.stats.natureInit = Math.round(performance.now() - t0);
    },
    frame(w, game, time, dt) {
      subscribe(game);
      G = game;
      stepTurn(game);
      stepLeaving(dt);
      if (warm && (age += dt) > 1.5) {
        root.remove(warm);
        warm.children.forEach((m) => m.dispose());
        warm = null;
      }
      sun = sun || W.scene.children.find((o) => o.isDirectionalLight && o.castShadow);
      if (sun) UNI.uNatSun.value.copy(sun.color).multiplyScalar(sun.intensity); // for light through leaves
      const k = 1 - Math.exp(-dt * 1.8);
      UNI.uMoteC.value.lerp(moteGoal(), k);
      UNI.uEmber.value = W.look(W.biome).embers ? 1 : 0;
      UNI.uFrost.value += ((W.season ? 0 : 1) - UNI.uFrost.value) * k;
      writeTidy(false, dt);
      const zoomed = W.view.k > 2.5;
      for (const set of [cur, next])
        if (set) {
          fit(set.trees, zoomed);
          fit(set.litter, zoomed);
        }
      fit(groups.rocks, zoomed);
      fit(groups.scenes, zoomed);
      groups.grass.visible = W.gfx.grass;
      if (W.gfx.grass) thinGrass();
      for (const c of chunks) c.im.visible = c.far !== zoomed;
      for (const [x, y, z, color, p, r, tile] of lamps)
        if (!(tidyNow[tile] > 0.9))
          W.light?.(
            x,
            y,
            z,
            color,
            p * (1 - (tidyNow[tile] || 0)) * (0.94 + 0.06 * Math.sin(time * 8.3 + x) * Math.sin(time * 5.1 + z)),
            r,
          );
      const gt = game.paused ? 0 : dt; // explosions, bits and animals rest while the game is paused
      for (const s of UNI.uShock.value) if (s.z < 90) s.z += gt;
      for (const s of UNI.uDump.value) if (s.z < 98.5) s.z += gt;
      if (W.season === 0 && pines.length && (nextShed -= gt * (1 + W.wind * 4)) < 0) {
        nextShed = RND(3.6, 7);
        shed(pines[Math.floor(Math.random() * pines.length)]);
      }
      if (gt) {
        stepPools(gt);
        if (wobbles.length) stepWobbles(gt);
        stepAnimals(gt, time);
      }
      const b = plan.boatMesh;
      if (b) {
        const o = plan.boat,
          q = 1 - UNI.uFrost.value;
        dummy.position.set(o.x * U, WATER_Y + 0.6 + q * Math.sin(time * 1.1) * 0.3, o.y * U);
        dummy.rotation.set(
          q * Math.sin(time * 0.9) * 0.05,
          o.yaw + q * Math.sin(time * 0.3) * 0.12,
          q * Math.sin(time * 1.2) * 0.03,
        );
        dummy.scale.setScalar(1.05);
        dummy.updateMatrix();
        b.setMatrixAt(0, dummy.matrix);
        b.instanceMatrix.needsUpdate = true;
      }
    },
    *rebuild(w, game, what) {
      // yields between its steps, see building in core.js
      const t0 = performance.now(),
        ms = {},
        run = (k, fn) => {
          const t = performance.now();
          fn(game);
          ms[k] = +(performance.now() - t).toFixed(1);
        };
      const map = W.turn.key(game),
        fresh = map !== seenMap; // the same map in a new game keeps everything that stands
      G = game;
      if (fresh) {
        seenMap = map;
        scares.length = 0;
        run('plan', makePlan);
        yield;
        syncOwned(game, true);
        if (!cur) {
          tintGrass(0, W.season);
          tintGrass(1, W.season);
          UNI.uFrost.value = W.season ? 0 : 1;
          UNI.uMoteC.value.copy(moteGoal());
        }
        yield* buildGrass();
        yield;
        run('scenes', buildScenes);
        yield;
        run('rocks', buildRocks);
        yield;
        findPerches();
        if (cur) {
          run('retire', retire);
          stepTurn(game);
        } // the new plants come with the front, see stepTurn
        else {
          cur = newSet(W.season, 1);
          cur.M.side.value = 1;
          cur.job = buildSet(game, cur);
          run('plants', () => finish(cur));
          pines = cur.pines;
        }
        yield;
        run('survey', () => {
          stand.scenes = survey(groups.scenes);
          stand.rocks = survey(groups.rocks);
        });
        // The gate and the keep stand at the ends of the road.
        run('solids', () => {
          if (next?.done) round.next = next.round;
          else delete round.next;
          round.scenes = circles(groups.scenes);
          round.rocks = circles(groups.rocks);
          round.plants = cur.round;
          round.ends = endsOf(game).map((p) => [p.x, p.y, 1.3]);
          mapSolids();
        });
        yield;
        run('animals', buildAnimals);
      } else {
        stepTurn(game);
        if (what.map || what.owned) syncOwned(game, false);
      }
      ms.total = +(performance.now() - t0).toFixed(1);
      W.stats.nature = ms;
    },
  });
})();
