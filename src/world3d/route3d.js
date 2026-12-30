// The islands of a voyage on the sea chart: where the stops stand, their shapes, and how far every point of the sea is from a shore.
// chart3d.js draws them (Chart3D.open({ route })). All stops together are one mesh, so the whole route costs one draw call.
//   Route3D.place(stop, of, seed, wide) -> [x, z, r]   the middle of a stop on the chart and its radius. Pure; the page without live 3D uses it too
//   Route3D.mesh(tools, stops, pts)                     tools: the building kit of chart3d.js. stops: [{ kind, look, biome, step }]
//   Route3D.field(pts)                                  the distance to the nearest shore as a texture
'use strict';

globalThis.Route3D = (() => {
  const TAU = Math.PI * 2,
    F = { x: 180, z: 170, w: 240, h: 226 }; // the field covers -x to x and -z to z
  const hash = (a, b) => {
    let h = Math.imul(a + 11, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
  function place(o, of, seed, wide) {
    const r = o.kind === 'boss' ? 18 : 12.8,
      j = (k) => (hash(seed + o.id * 31, k) - 0.5) * 9,
      side = of > 1 ? (o.lane - (of - 1) / 2) * (of > 2 ? (wide ? 60 : 50) : 62) : 0;
    return wide
      ? [-98 + o.step * 32.5 + j(1) * 0.7, side + j(2) * 1.6, r]
      : [side + j(1) * 1.4, 97 - o.step * 32.5 + j(2) * 0.6, r];
  }
  // The harbour the voyage starts from lies just off the chart.
  const home = (wide) => (wide ? [-122, 2, 5] : [0, 122, 5]);
  const shore = (i, a, r) =>
    r * (0.88 + 0.1 * Math.sin(2 * a + i * 1.9) + 0.06 * Math.sin(3 * a + i * 4.1) + 0.035 * Math.sin(7 * a + i * 2.7));

  const LAND = {
    hearthrock: [0x6f9a45, 0x8fb457, 'round'],
    saltmarsh: [0x8a9a55, 0xb3a862, 'reed'],
    cinderpeak: [0x59433f, 0x8a4a35, 'bare'],
    thornwood: [0x3f6b41, 0x55824a, 'pine'],
    throne: [0x5d5878, 0x7d78a0, 'bare'],
  };
  function mesh(q, stops, pts) {
    const { T, Kit, M, H, tree, house, mix } = q,
      K = new Kit(),
      all = K.g;
    stops.forEach((o, i) => {
      const [px, pz, r] = pts[i],
        L = LAND[o.biome] || LAND.hearthrock,
        cold = o.step < 2,
        ink = new T.Color(),
        P = [],
        C = [],
        I = [],
        rings = 12,
        seg = 40,
        top = (d) => 0.3 + Math.min(d * 0.35, 0.9) + (d > 1.4 ? Math.min(1, (d - 1.4) / 1.1) * 1.5 : 0);
      const g = (K.g = new T.Group());
      g.position.set(px, 0, pz);
      const big = o.kind === 'boss' ? 1.2 : 1.22; // what stands on an island, drawn a little larger than life
      all.add(g);
      for (let a = 0; a <= rings; a++)
        for (let s = 0; s <= seg; s++) {
          const an = (s / seg) * TAU,
            R = shore(o.id, an, r),
            u = (a / rings) * 1.18,
            d = (1 - u) * R,
            x = Math.cos(an) * R * u,
            z = Math.sin(an) * R * u;
          P.push(
            x,
            d < 0 ? d * 1.1 - 0.3 : top(d) + 0.5 * Math.sin(x * 0.6 + o.id) * Math.min(1, Math.max(0, d - 2) / 3),
            z,
          );
          let c =
            d < 1.5
              ? o.biome === 'cinderpeak'
                ? 0x4a3d40
                : 0xe2c98e
              : d < 2.4
                ? 0x8a7458
                : mix(L[0], L[1], hash(a * 41 + s, i));
          if (cold && d > 1) c = mix(c, 0xeaf1ff, d < 2.4 ? 0.45 : 0.88);
          ink.set(c);
          C.push(ink.r, ink.g, ink.b);
        }
      for (let a = 0; a < rings; a++)
        for (let s = 0; s < seg; s++) {
          const m = a * (seg + 1) + s,
            n = m + seg + 1;
          I.push(m, m + 1, n, m + 1, n + 1, n);
        }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(P, 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(C, 3));
      geo.setIndex(I);
      geo.computeVertexNormals();
      K.put(geo, M(0xffffff, 0.92));
      const ground = g;
      K.g = new T.Group();
      K.g.position.y = 2.6 * (1 - big);
      K.g.scale.setScalar(big);
      ground.add(K.g);
      const y = 2.6,
        fire = M(0xffb04a, 0.4, 0, 3),
        wood = M(0x7a5230),
        stone = M(0xb9ab95),
        dark = M(0x3d3650),
        red = M(0xc8452e),
        cream = M(0xf3e2bd);
      const flag = (x, h, z, m) => {
        K.cyl(0.14, 0.1, h, wood, [x, y, z], undefined, 6);
        K.box(2.2, 1.3, 0.12, m, [x + 1.15, y + h - 1.5, z]);
      };
      // What stands there tells the kind of the stop.
      if (o.kind === 'fight' || o.kind === 'hard') {
        const n = o.kind === 'hard' ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const x = n > 1 ? (k ? 2.6 : -2.4) : 0,
            z = k ? 0.6 : -1.4,
            h = n > 1 ? 6.4 - k * 1.4 : 5;
          K.cyl(1.9, 1.5, h, n > 1 ? M(0x6d6076) : stone, [x, y - 0.4, z]);
          K.cyl(2.05, 2.05, 0.9, n > 1 ? dark : stone, [x, y + h - 0.6, z]);
          K.cyl(2.3, 0.05, 2.7, n > 1 ? M(0x8c2430) : M(0x3f6f9c), [x, y + h + 0.3, z]);
          K.box(0.7, 1.1, 0.2, fire, [x, y + h * 0.5, z + 1.66]);
        }
        if (n > 1) flag(-5.4, 6, 1.6, red);
      } else if (o.kind === 'boss') {
        const glow = M(
          { hearthrock: 0xff7a3a, saltmarsh: 0x4ad8d0, cinderpeak: 0xff5a20, thornwood: 0x9cf05a }[o.biome] || 0xa27cff,
          0.4,
          0,
          3,
        );
        K.cyl(5.2, 4.4, 4, dark, [0, y - 0.4, -1]);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * TAU + 0.6,
            x = Math.cos(a) * 4.6,
            z = -1 + Math.sin(a) * 4.2,
            h = 6 + H(k, 3) * 3;
          K.cyl(1.1, 0.9, h, dark, [x, y, z]);
          K.cyl(1.4, 0.04, 2.8, M(0x2b2540), [x, y + h, z]);
          K.ball(0.5, glow, [x, y + h * 0.7, z + 1]);
        }
        K.cyl(2.4, 1.8, 10, dark, [0, y + 2, -1]);
        K.cyl(2.7, 0.04, 4.6, M(0x2b2540), [0, y + 12, -1]);
        K.ball(1.1, glow, [0, y + 9.6, 1.1]);
        K.box(2, 2.6, 0.3, glow, [0, y, 3.9]);
      } else if (o.kind === 'merchant') {
        for (const s of [-1, 1])
          for (const z of [-1.6, 1.6]) K.cyl(0.18, 0.18, 4, wood, [s * 3.1, y - 0.2, z], undefined, 6);
        for (let k = 0; k < 7; k++) K.box(1.02, 0.35, 4.8, k % 2 ? cream : red, [-3 + k, y + 3.7, 0], [0.16, 0, 0]);
        K.box(6, 1.5, 1.6, wood, [0, y - 0.2, 0.8]);
        for (let k = 0; k < 4; k++) K.ball(0.5, [fire, red, M(0x6fae4a), cream][k], [-2 + k * 1.3, y + 1.6, 0.8]);
        K.box(1.6, 1.5, 1.6, M(0x9a6c3e), [-4.9, y - 0.2, 3.4], [0, 0.4, 0]);
        K.box(1.3, 1.2, 1.3, M(0x9a6c3e), [4.8, y - 0.2, 3.6], [0, 0.9, 0]);
      } else if (o.kind === 'rest') {
        const tent = new T.CylinderGeometry(2.6, 2.6, 5, 3, 1);
        tent.rotateZ(Math.PI / 2);
        tent.rotateX(Math.PI / 6);
        K.put(tent, cream, [-1.6, y + 1.1, -1.6], [0, 0.5, 0]);
        for (let k = 0; k < 3; k++)
          K.cyl(
            0.25,
            0.25,
            2,
            wood,
            [3 + Math.cos(k * 2.1), y, 3 + Math.sin(k * 2.1)],
            [Math.sin(k * 2.1) * -0.9, 0, Math.cos(k * 2.1) * 0.9],
            6,
          );
        K.cyl(0.8, 0.05, 2.2, fire, [3, y, 3], undefined, 8);
      } else if (o.look === 'light') {
        for (let k = 0; k < 4; k++)
          K.cyl(1.7 - k * 0.2, 1.5 - k * 0.2, 2.2, k % 2 ? red : cream, [0, y + k * 2.2 - 0.3, -1]);
        K.cyl(0.8, 0.8, 1.3, fire, [0, y + 8.5, -1]);
        K.cyl(1.2, 0.05, 1.3, dark, [0, y + 9.8, -1]);
      } else if (o.look === 'wreck') {
        const hull = new T.SphereGeometry(1, 16, 10, 0, TAU, Math.PI / 2, Math.PI / 2);
        K.put(hull, wood, [0, y + 1.8, 1], [0.5, 0.5, 0.35], [5.2, 2.6, 2]);
        K.cyl(0.24, 0.16, 7, wood, [-0.8, y, 0.4], [0, 0, 0.5], 7);
        K.box(2.8, 2.2, 0.12, cream, [-3.6, y + 3.4, 0.4], [0, 0, 0.5]);
      } else {
        house(K, -2.2, y - 0.2, -1.6, 1.5, 0.3, 0xb4532f);
        house(K, 2.6, y - 0.2, 0.6, 1.25, -0.4, 0x4d7a96);
        flag(0.2, 5.4, 3, M(0xf0b43a));
      }
      for (let k = 0; k < (o.kind === 'boss' ? 14 : 10); k++) {
        const a = hash(o.id * 13 + k, 5) * TAU,
          d = (r / big) * (0.58 + 0.16 * hash(o.id * 13 + k, 6)),
          x = Math.cos(a) * d,
          z = Math.sin(a) * d;
        if (z > r * 0.3 && Math.abs(x) < r * 0.5) continue; // nothing hides what stands in the middle
        tree(K, x, y - 0.5, z, 0.8 + 0.5 * hash(k, o.id), L[2], k + o.id);
      }
    });
    K.g = all;
    return K.mesh();
  }

  function field(T, pts) {
    const { x: X, z: Z, w, h } = F,
      d = new Uint16Array(w * h * 4),
      half = T.DataUtils.toHalfFloat;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = -X + ((i + 0.5) / w) * 2 * X,
          z = -Z + ((j + 0.5) / h) * 2 * Z;
        let m = 99;
        for (const [px, pz, r, id] of pts) {
          const q = Math.hypot(x - px, z - pz);
          if (q - r * 1.1 < m) m = Math.min(m, q - shore(id, Math.atan2(z - pz, x - px), r));
        }
        d[(j * w + i) * 4] = half(m);
      }
    const t = new T.DataTexture(d, w, h, T.RGBAFormat, T.HalfFloatType);
    t.minFilter = t.magFilter = T.LinearFilter;
    t.needsUpdate = true;
    return t;
  }
  return { place, home, mesh, field, FIELD: F };
})();
