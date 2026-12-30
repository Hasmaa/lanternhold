// Live 3D pictures inside the page: portraits of the cast, and the model on a codex page. They are cells of ui3d.js
// (same renderer, materials, light and glow as the world), but their pixels go to a <canvas> in the page instead of to Phaser.
//   UI3.page(name, canvas)   shows cell `name` in this canvas from now on; UI3.page(name, null) stops drawing it
//   cells bustA, bustB, bustS   { who, mood, talk 0..1, look -1..1, dim 0..1, season }   a portrait: two large, one small
//   cells endWord, endStars     the letters and the stars of the end screen (end_ui.js)
//   cell book                   { kind: 'tower' | 'foe' | 'cast' | 'ability', id, nodes, merge, spin }   the turning model of a page
//                               gift: 0 brings it in a present that opens after 0.7 s and then calls opened()
// Moods: calm, glad, sad, stern, wonder, worry. An unknown person or mood falls back to Lumen and calm.
'use strict';

(() => {
  if (typeof UI3 === 'undefined' || typeof document === 'undefined') return;
  const W = W3,
    TAU = Math.PI * 2,
    clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  let T = null,
    L = null;
  UI3.more.push((kind, add) => {
    for (const n of ['bustA', 'bustB'])
      add(n, 'bust', 232, 250, 2, { on: false, page: true, who: 'lumen', mood: 'calm' });
    add('bustS', 'bust', 96, 96, 2, { on: false, page: true, who: 'lumen', mood: 'calm', small: true });
    add('book', 'book', 300, 250, 1, { on: false, page: true, kind: 'tower', id: 'archer' });
    if (kind !== 'menu') {
      add('endWord', 'word', 560, 150, 1, { on: false, page: true, size: 74, look: 'gold', period: 4 });
      add('endStars', 'stars', 320, 120, 1, { on: false, page: true });
    }
  });
  UI3.page = (name, canvas) => {
    const c = UI3.cells[name];
    if (!c) return null;
    if (!canvas) {
      c.on = false;
      c.tap = null;
      return c;
    }
    c.on = true;
    c.page = true;
    const x = canvas.getContext('2d');
    let im = null,
      d = null;
    c.tap = (b, q) => {
      if (!im || im.width !== q.W || im.height !== q.H) {
        canvas.width = q.W;
        canvas.height = q.H;
        im = x.createImageData(q.W, q.H);
        d = new Uint32Array(im.data.buffer);
      }
      // The cell's colours are premultiplied with alpha; a canvas wants them plain.
      const s = new Uint32Array(b.buffer, b.byteOffset, d.length);
      for (let i = 0; i < d.length; i++) {
        const v = s[i],
          a = v >>> 24;
        if (a === 255 || a === 0) d[i] = v;
        else {
          const k = 255 / a,
            r = (v & 255) * k,
            g = ((v >> 8) & 255) * k,
            l = ((v >> 16) & 255) * k;
          d[i] = (a << 24) | ((l > 255 ? 255 : l) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
        }
      }
      x.putImageData(im, 0, 0);
      if (!canvas.classList.contains('up')) canvas.classList.add('up');
    };
    return c;
  };

  // ---------- building blocks ----------
  const M = (c, r = 0.8, m = 0, g = 0) => W.mat(c, r, m, g, 0);
  // Like the pictures' solid stuff, but skin, wool and hair stay smooth: only a soft, broad change of tone.
  let clayM = null;
  const clay = () =>
    clayM ||
    (clayM = W.patch(new T.MeshStandardMaterial({ vertexColors: true }), {
      surf: true,
      snow: 0,
      vertPars: 'varying vec3 vL;',
      vert: 'vL = position;',
      fragPars: 'varying vec3 vL;',
      key: 'bustclay',
      frag: 'diffuseColor.rgb *= .95 + .1 * w3noise(vL.xy * .07 + vL.z * .05);',
      emissive: L.RICH(),
    }));
  const H = (i, k = 0) => W.hash2(i * 3.17 + 0.5, k * 5.3 + 1.1);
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
    ball(r, m, at, sc = 1, rot, n = 22) {
      return this.put(new T.SphereGeometry(r, n, Math.round(n * 0.7)), m, at, rot, sc);
    }
    rod(a, b, r0, r1, m, n = 10) {
      const p = new T.Vector3(...a),
        q = new T.Vector3(...b),
        d = q.clone().sub(p),
        o = this.put(new T.CylinderGeometry(r1, r0, d.length(), n), m);
      o.position.copy(p).add(q).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
      return o;
    }
    // A lock of hair: a tapering tube through three points.
    lock(a, b, c, r, m, tip = 0.12, n = 10) {
      const cv = new T.QuadraticBezierCurve3(new T.Vector3(...a), new T.Vector3(...b), new T.Vector3(...c)),
        g = new T.TubeGeometry(cv, 12, 1, n, false),
        p = g.attributes.position,
        o = new T.Vector3(),
        v = new T.Vector3();
      for (let i = 0; i <= 12; i++) {
        cv.getPointAt(i / 12, o);
        const t = i / 12,
          w =
            r *
            Math.max(
              tip,
              (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, t * 1.7 + 0.1))) * Math.pow(1 - Math.pow(t, 2.4), 0.8) +
                tip * t,
            );
        for (let j = 0; j <= n; j++) {
          const k = i * (n + 1) + j;
          v.fromBufferAttribute(p, k).sub(o).multiplyScalar(w).add(o);
          p.setXYZ(k, v.x, v.y, v.z);
        }
      }
      g.computeVertexNormals();
      return this.put(g, m);
    }
    turn(pts, m, at, rot, sc, n = 40, gap = 0) {
      return this.put(
        new T.LatheGeometry(
          pts.map(([x, y]) => new T.Vector2(Math.max(0, x), y)),
          n,
          gap,
          TAU - gap * 2,
        ),
        m,
        at,
        rot,
        sc,
      );
    }
    ring(r, t, m, at, rot, sc, arc = TAU) {
      return this.put(new T.TorusGeometry(r, t, 12, 48, arc), m, at, rot, sc);
    }
    leaf(at, rot, s, m) {
      const g = new T.SphereGeometry(1, 10, 8);
      g.scale(0.5, 1, 0.12);
      g.translate(0, 0.9, 0);
      return this.put(g, m, at, rot, s);
    }
    mesh(mat) {
      const o = new T.Mesh(W.merge(this.g, { flat: false }), mat || clay());
      o.geometry.userData.keep = true;
      o.castShadow = o.receiveShadow = true;
      return o;
    }
  }
  // A head: an egg with cheeks and a jaw. zAt(x, y) is the front of the face there, for eyes, brows and mouth.
  function head(K, o) {
    const rx = o.rx || 19.5,
      ry = o.ry || 21,
      rz = o.rz || 18.5,
      jaw = o.jaw === undefined ? 0.24 : o.jaw,
      g = new T.SphereGeometry(1, 56, 42),
      p = g.attributes.position;
    const nar = (y) => (y < 0 ? 1 - jaw * y * y : 1 - 0.05 * y * y);
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const k = nar(y);
      const ch =
          Math.exp(-((Math.abs(x) - 0.52) ** 2 + (y + 0.32) ** 2) * 9) *
          (z > 0 ? 1 : 0) *
          (o.cheek === undefined ? 0.05 : o.cheek),
        chin = Math.exp(-(x * x * 8 + (y + 0.82) ** 2 * 16)) * (z > 0 ? 0.07 : 0);
      p.setXYZ(i, x * rx * k * (1 + ch * 0.6), y * ry, (z * k + ch + chin) * rz);
    }
    g.computeVertexNormals();
    K.put(g, M(o.skin, 0.62));
    const zAt = (x, y) => {
      const k = nar(y / ry),
        q = 1 - (x / (rx * k)) ** 2 - (y / ry) ** 2,
        ch =
          Math.exp(-((Math.abs(x / rx) - 0.52) ** 2 + (y / ry + 0.32) ** 2) * 9) *
          (o.cheek === undefined ? 0.05 : o.cheek);
      return (
        (Math.sqrt(Math.max(0, q)) * k + ch + Math.exp(-((x / rx) ** 2 * 8 + (y / ry + 0.82) ** 2 * 16)) * 0.07) * rz
      );
    };
    if (o.ears !== false)
      for (const s of [-1, 1]) {
        K.ball(4.2, M(o.skin, 0.65), [s * (rx - 0.2), -1.5, -1], [0.45, 1, 0.75], [0, 0, -s * 0.12]);
        K.ball(2.6, M(W3shade(o.skin, -0.22), 0.8), [s * (rx + 1), -1.3, 0.6], [0.3, 1, 0.7]);
      }
    K.ball(
      o.nose || 2.9,
      M(W3shade(o.skin, o.noseTint === undefined ? -0.06 : o.noseTint), 0.55),
      [0, -3.4, zAt(0, -3.4) + 0.5],
      [0.92, 0.86, 1],
    );
    K.rod([0, -14, -2], [0, -34, -3], 8.6, 10.5, M(W3shade(o.skin, -0.12), 0.7), 20);
    for (const s of [-1, 1])
      if (o.blush)
        K.ball(3.6, M(o.blush, 0.9), [s * 10.6, -7.4, zAt(s * 10.6, -7.4) - 0.75], [1, 0.62, 0.3], [0, s * 0.6, 0]);
    return zAt;
  }
  const W3shade = (h, f) => shade(h, f);
  // Shoulders: a wide soft cone that runs out of the bottom of the picture.
  function shoulders(K, m, w = 37, top = -29, d = 0.6) {
    const arc = new T.SplineCurve(
      [
        [0, 3],
        [w * 0.32, 2],
        [w * 0.62, -3],
        [w * 0.86, -10],
        [w * 0.98, -20],
        [w, -46],
      ].map((p) => new T.Vector2(...p)),
    )
      .getPoints(26)
      .map((p) => [p.x, p.y]);
    K.turn([...arc, [0, -46]], m, [0, top, -3], [0, 0, 0], [1, 1, d], 56);
  }

  // ---------- the cast ----------
  // Each returns { still: meshes that never move, face: colours and places of eyes, brows and mouth, tick(o, time) }.
  const CAST = {
    wren() {
      const K = new Kit(),
        skin = 0xd99a6c,
        hair = 0x5a2a18,
        zAt = head(K, { skin, jaw: 0.32, rx: 18.4, blush: 0xd07a55 });
      const g1 = M(0x4d6a35, 0.9),
        g2 = M(0x35492a, 0.95),
        lth = M(0x6a4326, 0.7),
        h1 = M(hair, 0.55),
        h2 = M(0x7a3c20, 0.5);
      // hair: a cap, a swept fringe and a braid over the shoulder
      K.ball(19.6, h1, [0, 3.2, -2.4], [1.02, 1, 1.02]);
      for (let i = 0; i < 9; i++) {
        const u = i / 8;
        K.lock(
          [5 - u * 4, 22, 6],
          [-6 - u * 14 + 4, 21 - u * 2, 18 - u * 6],
          [-13 - u * 7, 9 - u * 9, 14.5 - u * 9],
          4.2,
          i % 2 ? h1 : h2,
        );
      }
      for (let i = 0; i < 6; i++) {
        const u = i / 5;
        K.lock(
          [5, 22, 6],
          [13 + u * 4, 21 - u * 2, 15 - u * 6],
          [17 + u * 2.4, 9 - u * 10, 11 - u * 8],
          3.8,
          i % 2 ? h2 : h1,
        );
      }
      for (let i = 0; i < 8; i++)
        K.ball(
          4 - i * 0.18,
          i % 2 ? h1 : h2,
          [18.5 + Math.sin(i * 0.7) * 1.5 - i * 0.3, -9 - i * 4.4, 3 + i * 1.6],
          [1, 0.86, 0.9],
          [0, 0, i % 2 ? 0.5 : -0.5],
        );
      K.ring(3, 0.9, M(0xe8b84a, 0.3, 0.7), [17, -41, 15.6], [1.2, 0, 0]);
      K.lock([17, -42, 15], [17, -46, 16], [16, -50, 17], 3, h1);
      // hood thrown back, cloak, strap and quiver
      shoulders(K, g1, 35);
      K.turn(
        [
          [13, -4],
          [19, -3],
          [22.5, 2],
          [22, 6.5],
          [17.5, 7],
          [13.5, 2],
          [12.5, -4],
        ],
        g2,
        [0, -27, -3.5],
        [0.2, 0, 0],
        [1, 1, 0.92],
      );
      K.ball(15, g2, [0, -22, -17], [1.1, 0.75, 0.8]);
      K.ring(4.2, 1.3, M(0xe8b84a, 0.28, 0.75), [0, -32.5, 18], [0.2, 0, 0]);
      K.ball(2.1, M(0x9fd06a, 0.2, 0.1, 0.35), [0, -32.5, 18.6]);
      K.rod([-27, -30, 8], [18, -60, 22], 2.6, 2.6, lth);
      K.rod([-24, -52, -12], [-31, -8, -16], 6.4, 7.2, lth, 18);
      K.ring(7.2, 1, M(0xb07a4a, 0.5), [-31, -8.4, -16], [Math.PI / 2 - 0.16, -0.15, 0]);
      for (let i = 0; i < 4; i++) {
        const x = -33 + (i % 2) * 5,
          z = -18 + (i >> 1) * 4.5,
          y = 4 + H(i, 3) * 5;
        K.rod([x + 1, -12, z], [x, y, z], 0.6, 0.6, M(0xc8a070, 0.8), 6);
        for (let q = 0; q < 3; q++)
          K.leaf([x, y - 7, z], [0, (q / 3) * TAU, 0.2], [3.4, 4, 3.4], M(i % 2 ? 0xd8f0b0 : 0xe8604a, 0.8));
      }
      // the feather behind the ear
      K.rod([-17, 4, -2], [-25, 25, -8], 0.5, 0.25, M(0xf0e8d0, 0.7), 6);
      for (let i = 0; i < 12; i++) {
        const u = i / 11;
        for (const s of [-1, 1])
          K.leaf(
            [-18.4 - u * 6.4, 8 + u * 15, -3 - u * 5],
            [0, 0.3, 0.35 + s * 0.75],
            [2.6, 3.2 * (1.15 - u * 0.65), 3],
            M(u > 0.7 ? 0xf4f0dc : u > 0.45 ? 0x3f7a6a : 0x8fcf8a, 0.7),
          );
      }
      for (const [x, y] of [
        [-6, -5],
        [-8.6, -4],
        [6, -5.2],
        [8.8, -4.2],
        [-7.4, -6.6],
        [7.4, -6.8],
      ])
        K.ball(0.5, M(0xa8623c, 0.9), [x, y, zAt(x, y) + 0.05], [1, 1, 0.4]);
      return {
        still: K.mesh(),
        face: { zAt, brow: 0x4a2012, iris: 0x6f8f3a, eyeX: 7.3, browW: 5.2, browT: 1.15, mouthW: 5.4 },
      };
    },
    bram() {
      const K = new Kit(),
        skin = 0xe8a17a,
        zAt = head(K, {
          skin,
          jaw: 0.02,
          rx: 21,
          ry: 20.5,
          rz: 19.5,
          nose: 4.3,
          noseTint: -0.14,
          cheek: 0.1,
          blush: 0xd8674c,
        }),
        be = [M(0xc8561c, 0.7), M(0xe07a2c, 0.65), M(0xa8400f, 0.75)],
        lth = M(0x5a3520, 0.65),
        brass = M(0xe0a83a, 0.26, 0.75),
        iron = M(0x5a5f6a, 0.4, 0.6);
      for (let r = 0; r < 4; r++)
        for (let i = 0; i < 13; i++) {
          const a = (i / 12 - 0.5) * 2.7,
            q = 17.5 + r * 0.4,
            y = -6 - r * 3.6 + Math.abs(a) * 3;
          K.lock(
            [Math.sin(a) * q, y, Math.cos(a) * q - 1],
            [Math.sin(a) * (q + 3), y - 8, Math.cos(a) * (q + 5)],
            [Math.sin(a * 0.75) * (q - 1 - r * 2), y - 17 - r * 2.5 + Math.abs(a) * 4, Math.cos(a) * (q + 3)],
            4.6,
            be[(i + r) % 3],
          );
        }
      for (const s of [-1, 1]) {
        K.lock([0.5 * s, -7.6, zAt(0, -7) + 2.4], [8 * s, -5.6, zAt(8, -7) + 5], [18 * s, -11.5, 13], 3.9, be[1], 0.1);
        K.lock([0.5 * s, -8.8, zAt(0, -8) + 2], [7 * s, -9, zAt(8, -8) + 4], [14 * s, -15, 15], 3.2, be[0], 0.1);
      }
      // leather cap with ear flaps, goggles pushed up
      K.turn(
        [
          [0, 13],
          [9, 11.6],
          [16, 7.5],
          [20.4, 0.5],
          [21.6, -7],
          [21.2, -8.4],
          [18, -8.4],
        ],
        lth,
        [0, 12.6, -0.9],
        [-0.1, 0, 0],
        [1.08, 1.02, 1.08],
      );
      K.ring(22.8, 1.6, M(0x3c2214, 0.7), [0, 5.2, -0.4], [Math.PI / 2 - 0.1, 0, 0]);
      for (let i = 0; i < 9; i++) {
        const a = (i / 8 - 0.5) * 2.2;
        K.ball(0.9, brass, [Math.sin(a) * 23.6, 8.6 + Math.cos(a) * 0.4, Math.cos(a) * 23.4 - 0.4]);
      }
      for (const s of [-1, 1]) {
        K.ring(6, 1.7, brass, [s * 7.6, 16, 18.8], [-0.5, s * 0.3, 0]);
        K.ball(5.4, M(0x2f5a6a, 0.05, 0.35, 0.12), [s * 7.6, 16, 18.2], [1, 1, 0.45], [-0.5, s * 0.3, 0]);
        K.ball(5.6, lth, [s * 21, -5, -1], [0.45, 1.15, 0.9]);
      }
      K.rod([-2, 16.2, 21.2], [2, 16.2, 21.2], 1, 1, brass);
      // the brass ear trumpet on his good side
      K.turn(
        [
          [1.2, 0],
          [1.6, 5],
          [2.6, 9],
          [5, 12.6],
          [8.4, 14.2],
          [8.9, 14],
          [5, 11.4],
          [0, 9],
        ],
        brass,
        [21.5, -3, 3],
        [0.55, 0, -1.05],
      );
      shoulders(K, M(0x7a4a2c, 0.8), 42, -29, 0.66);
      K.turn(
        [
          [11, -5],
          [17, -5],
          [20, 0],
          [18, 4],
          [13, 3],
        ],
        M(0xc8b089, 0.95),
        [0, -29, -3],
      );
      for (const s of [-1, 1]) {
        K.ball(12, iron, [s * 33, -38, -2], [1, 0.72, 1.05], [0, 0, -s * 0.35]);
        K.ring(11.6, 1.1, brass, [s * 33.6, -39.5, -2], [Math.PI / 2, s * 0.35, 0]);
        for (let i = 0; i < 4; i++) K.ball(1, brass, [s * (28 + i * 3.6), -31.5 - i * i * 0.5, 7.5]);
      }
      return {
        still: K.mesh(),
        face: {
          zAt,
          brow: 0xb84a14,
          iris: 0x4a7a9a,
          eyeX: 7.6,
          browW: 5.6,
          browT: 2,
          mouthW: 5,
          mouthY: -11.4,
          mouthLift: 2.6,
        },
      };
    },
    isolde() {
      const K = new Kit(),
        skin = 0xf2d2c2,
        zAt = head(K, { skin, jaw: 0.36, rx: 18, ry: 21.4, nose: 2.5, blush: 0xe8a8a0 }),
        h1 = M(0xcfe0f2, 0.42),
        h2 = M(0xa6c0dc, 0.45),
        blue = M(0x243a68, 0.75),
        fur = M(0xf4f8ff, 0.98),
        ice = M(0x9fe3ff, 0.08, 0, 0.35),
        silver = M(0xdfe8f4, 0.2, 0.75);
      K.ball(19.2, h1, [0, 3.4, -2.6], [1.02, 1.02, 1]);
      for (const s of [-1, 1])
        for (let i = 0; i < 8; i++) {
          const u = i / 7;
          K.lock(
            [s * 0.6, 22.6, 9 - u * 6],
            [s * (10 + u * 4), 22 - u, 16 - u * 10],
            [s * (18.4 + u * 0.6), 5 - u * 3, 9 - u * 9],
            3.6,
            i % 2 ? h1 : h2,
            0.4,
          );
        }
      for (const s of [-1, 1]) K.lock([s * 17.4, 6, 9], [s * 20, -6, 11], [s * 16.4, -18, 10], 2.1, h2, 0.1);
      K.ball(9.6, h1, [0, 27.5, -6], [1.1, 0.92, 1]);
      for (let i = 0; i < 5; i++)
        K.ring(8.6 - i * 1.5, 1.7, i % 2 ? h1 : h2, [0, 25 + i * 2.5, -5.6], [Math.PI / 2 + 0.12, 0, 0]);
      for (const [a, l] of [
        [-0.9, 17],
        [0.75, 14],
      ]) {
        K.rod([Math.sin(a) * 5, 27, -3], [Math.sin(a) * l, 27 + l * 0.62, 0], 0.55, 0.55, silver, 8);
        const o = K.put(
          new T.OctahedronGeometry(3, 0),
          ice,
          [Math.sin(a) * (l + 1.6), 28 + l * 0.7, 0.4],
          [0.2, a, -a * 0.7],
          [0.8, 1.5, 0.8],
        );
        o.name = 'ice';
      }
      for (const s of [-1, 1]) {
        K.ring(6.1, 0.55, silver, [s * 7.2, 0.6, zAt(7, 0) + 2.3], [0, s * 0.16, 0]);
        K.rod([s * 13.2, 1.4, zAt(12, 0) + 1.8], [s * 18.6, 2, 1], 0.45, 0.45, silver, 6);
      }
      K.ring(1.7, 0.5, silver, [0, 1.6, zAt(0, 1) + 2.4], [0, 0, 0], 1, Math.PI);
      shoulders(K, blue, 33);
      K.turn(
        [
          [13.5, -12],
          [14.6, -2],
          [17.5, 7.5],
          [19.4, 9],
          [18.6, 5],
          [16.4, -4],
          [15.6, -12],
        ],
        blue,
        [0, -26, -3.4],
        [0.16, 0, 0],
        [1, 1, 0.92],
      );
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * TAU;
        K.ball(
          4.6 + H(i, 1) * 1.2,
          fur,
          [Math.sin(a) * 21, -33 + Math.cos(a) * -2.4, Math.cos(a) * 16 - 2],
          [1, 0.9, 1],
          undefined,
          12,
        );
      }
      K.put(new T.OctahedronGeometry(3.6, 0), ice, [0, -36, 18.4], [0, 0, 0], [0.9, 1.3, 0.6]);
      for (const y of [-46, -54]) K.ball(1.5, silver, [0, y, 19.4]);
      return {
        still: K.mesh(),
        face: { zAt, brow: 0x9ab4d0, iris: 0x4a86c8, eyeX: 7.1, browW: 4.6, browT: 0.85, mouthW: 4.6 },
      };
    },
    cinder() {
      const K = new Kit(),
        skin = 0xa8663e,
        zAt = head(K, { skin, jaw: 0.14, rx: 19.6, ry: 19.6, rz: 18.6, nose: 2.5, cheek: 0.09, blush: 0xc85a36 }),
        F = [M(0xd8380c, 0.6, 0, 0.12), M(0xff6a14, 0.55, 0, 0.26), M(0xffb02a, 0.5, 0, 0.5)];
      K.ball(19.8, F[0], [0, 3.6, -3], [1, 1, 1]);
      // hair stands up like a fire
      const fl = new Kit();
      for (let i = 0; i < 34; i++) {
        const a = (i * 2.399) % TAU,
          r = Math.sqrt((i + 0.5) / 34),
          x = Math.sin(a) * r * 17,
          z = Math.cos(a) * r * 14 - 3,
          y = 20.5 - r * r * 13,
          l = 21 - r * 9 + H(i, 2) * 7;
        if (z > 8 && y < 13) continue;
        fl.lock(
          [x, y - 5, z],
          [x * 1.35 + (H(i, 5) - 0.5) * 5, y + l * 0.45, z * 1.1],
          [x * 1.12 + (H(i, 6) - 0.5) * 10, y + l, z * 0.8],
          5.4 - r * 1.3,
          F[((i % 3) + (r < 0.45 ? 1 : 0)) % 3],
          0.06,
        );
      }
      for (let i = 0; i < 6; i++)
        fl.lock(
          [-10 + i * 4, 17, 10],
          [-13 + i * 5, 17, 18],
          [-14 + i * 5.4, 8.5 + H(i, 9) * 3, 17.4 - Math.abs(i - 2.5)],
          3.4,
          F[(i + 1) % 3],
          0.06,
        );
      for (const [x, y, r] of [
        [11, -5.4, 2.6],
        [12.8, -3.4, 1.6],
        [-4, 10.5, 1.8],
      ])
        K.ball(r, M(0x3a2a24, 1), [x, y, zAt(x, y) - 0.35], [1.2, 0.7, 0.4], [0, x > 0 ? 0.6 : 0, 0.4]);
      shoulders(K, M(0x4a3f3a, 0.9), 31, -30);
      for (let i = 0; i < 3; i++)
        K.ring(
          14.5 + i * 1.6,
          4.4 - i * 0.3,
          M([0xe04a24, 0xc23a1c, 0xe8642c][i], 0.92),
          [0, -25 - i * 4.4, -1.5 + i],
          [Math.PI / 2 + 0.18, i * 0.05 - 0.05, 0],
          [1, 0.9, 1],
        );
      K.lock([10, -33, 14], [14, -40, 20], [11, -56, 21], 5, M(0xe04a24, 0.92), 0.7);
      K.ball(3.4, M(0xffa83a, 0.25, 0.55), [-15, -42, 15], [1, 1, 0.5]);
      return {
        still: K.mesh(),
        sway: fl.mesh(),
        face: { zAt, brow: 0xb8330c, iris: 0xe08a1c, eyeX: 7.5, eye: 1.12, browW: 4.8, browT: 1.25, mouthW: 6 },
        tick(o, t) {
          o.scale.y = 1 + 0.025 * Math.sin(t * 5.3) + 0.02 * Math.sin(t * 8.1);
          o.rotation.z = 0.02 * Math.sin(t * 3.7);
        },
      };
    },
    tamsin() {
      const K = new Kit(),
        skin = 0x6e4330,
        zAt = head(K, { skin, jaw: 0.26, rx: 18.6, nose: 3, blush: 0x9a4c38 }),
        C = [M(0x4a4560, 0.95), M(0x5e5878, 0.95), M(0x37334a, 0.95), M(0xe8e4f4, 0.95)],
        y1 = M(0xf0b62c, 0.5),
        y2 = M(0xc88c18, 0.6),
        cop = M(0xe08a4a, 0.25, 0.7);
      const cl = new Kit();
      for (let i = 0; i < 70; i++) {
        const a = i * 2.399,
          v = 1 - ((i + 0.5) / 70) * 1.45,
          r = Math.sqrt(Math.max(0, 1 - v * v)),
          x = Math.sin(a) * r,
          z = Math.cos(a) * r;
        if (z > 0.35 && v < 0.62) continue;
        cl.ball(
          6.6 + H(i, 1) * 2.4,
          C[x < -0.35 && x > -0.75 && v > 0 ? 3 : i % 3],
          [x * 23, 7 + v * 20, z * 19 - 4],
          1,
          undefined,
          14,
        );
      }
      cl.rod([9, 22, 3], [14, 37, 1], 0.8, 0.5, cop, 8);
      cl.ring(2.2, 0.5, cop, [11.9, 30.6, 2], [1.3, 0.3, 0]);
      cl.ring(1.7, 0.5, cop, [12.8, 33.6, 1.6], [1.3, 0.3, 0]);
      cl.ball(2.2, M(0xfff06b, 0.2, 0, 2.4), [14.3, 38.2, 1]);
      for (const s of [-1, 1]) {
        K.ring(2.7, 0.6, cop, [s * 19.4, -8.6, 0], [0, 0.4, 0]);
      }
      shoulders(K, y1, 36);
      K.turn(
        [
          [12, -10],
          [16, -6],
          [24, 0],
          [25, 5],
          [21, 6],
          [15, -1],
          [12.5, -6],
        ],
        y2,
        [0, -28, -3],
        [0.24, 0, 0],
        [1, 1, 0.92],
      );
      K.rod([0, -34, 17], [0, -60, 21], 1.2, 1.2, y2);
      for (const y of [-39, -49]) {
        K.rod([-4, y, 19.6], [4, y, 19.6], 1.6, 1.6, M(0x5a3a20, 0.6), 10);
      }
      return {
        still: K.mesh(),
        sway: cl.mesh(),
        face: { zAt, brow: 0x2a2438, iris: 0xb8a0e8, eyeX: 7.2, browW: 5, browT: 1.2, mouthW: 5.8, lip: 0x7a2c2c },
        tick(o, t) {
          o.rotation.z = 0.018 * Math.sin(t * 1.3);
          o.scale.setScalar(1 + 0.008 * Math.sin(t * 1.9));
        },
      };
    },
    moss() {
      const K = new Kit(),
        skin = 0xb98560,
        zAt = head(K, { skin, jaw: 0.1, rx: 18.8, ry: 20.6, nose: 4, noseTint: -0.1, cheek: 0.07, blush: 0xb8684a }),
        G = [M(0x7f9458, 1), M(0x95a86a, 1), M(0x66794a, 1), M(0xb8c08c, 1)],
        st = M(0xd8b060, 0.85),
        st2 = M(0xb88c40, 0.9);
      for (let r = 0; r < 5; r++)
        for (let i = 0; i < 13; i++) {
          const a = (i / 12 - 0.5) * 2.5,
            q = 16.6,
            y = -5 - r * 4 + Math.abs(a) * 3;
          K.lock(
            [Math.sin(a) * q, y, Math.cos(a) * q - 1],
            [Math.sin(a) * (q + 2), y - 13, Math.cos(a) * (q + 6)],
            [
              Math.sin(a * 0.6 + (H(i, r) - 0.5) * 0.4) * (q - 5 - r),
              y - 30 - r * 3 + Math.abs(a) * 8,
              Math.cos(a) * (q + 3),
            ],
            4.3,
            G[(i * 3 + r) % 4],
          );
        }
      for (const s of [-1, 1])
        K.lock([0.4 * s, -7.8, zAt(0, -7) + 2.6], [8 * s, -7, zAt(8, -7) + 4.6], [15 * s, -17, 14], 3.7, G[3], 0.12);
      for (let i = 0; i < 9; i++) {
        const a = (H(i, 1) - 0.5) * 1.6,
          y = -20 - H(i, 2) * 20;
        if (i % 3)
          for (let q = 0; q < 2; q++)
            K.leaf(
              [Math.sin(a) * 13, y, 22 + Math.cos(a) * 2],
              [0.4, 0, q * 1.6 - 0.8 + a],
              [3, 3.4, 3],
              M(0x5fa03a, 0.7),
            );
        else {
          for (let q = 0; q < 5; q++)
            K.ball(
              1.5,
              M(0xfff2f6, 0.7),
              [Math.sin(a) * 13 + Math.sin((q / 5) * TAU) * 1.9, y + Math.cos((q / 5) * TAU) * 1.9, 24.6],
              [1, 1, 0.5],
              undefined,
              10,
            );
          K.ball(1.2, M(0xffcf3a, 0.6), [Math.sin(a) * 13, y, 25.2], 1, undefined, 10);
        }
      }
      // straw hat with a bramble round it
      K.turn(
        [
          [0, 15.6],
          [8, 15],
          [13.6, 11.4],
          [16.4, 3],
          [18.4, 1],
          [30, -1.4],
          [40, -5.4],
          [40.4, -6.4],
          [30, -3],
          [17, -1.6],
        ],
        st,
        [0, 11.6, -3],
        [-0.13, 0, 0.05],
      );
      for (let i = 0; i < 5; i++)
        K.ring(22 + i * 4.2, 0.55, st2, [0, 11.9 - i * i * 0.18 - i * 0.55, -3], [Math.PI / 2 - 0.13, 0.05, 0]);
      K.ring(16.9, 1.7, M(0x5a4028, 0.9), [0.2, 15, -3.2], [Math.PI / 2 - 0.13, 0.05, 0]);
      for (let i = 0; i < 15; i++) {
        const a = (i / 15) * TAU;
        K.leaf(
          [Math.sin(a) * 17.4, 15.4 - Math.cos(a) * -2, Math.cos(a) * 17.4 - 3],
          [0.5, a, (i % 2 ? 1 : -1) * 0.9],
          [3.6, 4.6, 3.6],
          M(i % 3 ? 0x4f8f34 : 0x7ab84a, 0.7),
        );
        if (i % 4 === 1) K.ball(2, M(0x8a1f4a, 0.3, 0, 0.1), [Math.sin(a) * 19, 15, Math.cos(a) * 19 - 3]);
      }
      for (const s of [-1, 1])
        for (let i = 0; i < 4; i++)
          K.lock(
            [s * (4 + i * 2.6), 7.4 + i * 0.3, zAt(s * (4 + i * 2.6), 7) - 0.4],
            [s * (6 + i * 2.8), 9.6, zAt(8, 7) + 3.4],
            [s * (7.6 + i * 3.2), 5.4 - i * 0.6, zAt(10, 7) + 2.6],
            2.2,
            G[3 - (i % 2) * 2],
            0.1,
          );
      shoulders(K, M(0x5c5a34, 0.95), 37);
      for (const s of [-1, 1]) K.ball(11, M(0x6d6a3c, 0.95), [s * 27, -38, -2], [1.1, 0.7, 1]);
      return {
        still: K.mesh(),
        face: {
          zAt,
          brow: null,
          iris: 0x4a7a3a,
          eyeX: 7,
          eye: 0.84,
          browW: 5,
          browT: 1.6,
          mouthW: 4.4,
          mouthY: -12.2,
          mouthLift: 3.2,
          slow: 0.7,
        },
      };
    },
    lumen() {
      const brass = M(0xe8b84a, 0.24, 0.75),
        dark = M(0x4a3018, 0.45, 0.4),
        K = new Kit(),
        B = new Kit();
      // a drop of light held between the cap and the foot of a small lantern
      const prof = [
          [0, -25],
          [7, -24.4],
          [13.6, -21],
          [18.6, -14],
          [20.6, -5],
          [19.6, 4],
          [15.6, 13],
          [10, 21],
          [5.4, 28.4],
          [2, 35],
          [0, 40],
        ],
        sm = new T.CatmullRomCurve3(prof.map(([x, y]) => new T.Vector3(x, y, 0))).getPoints(48).map((p) => [p.x, p.y]);
      B.turn(sm, M(0xffc45a, 0.35, 0, 0.95), [0, 0, 0], [0, 0, 0], [1, 1, 0.94], 56);
      const at = (y) => {
        let r = 0;
        for (let i = 1; i < sm.length; i++)
          if (sm[i][1] >= y) {
            const a = sm[i - 1],
              b = sm[i];
            r = a[0] + (b[0] - a[0]) * clamp((y - a[1]) / (b[1] - a[1] || 1));
            break;
          }
        return r;
      };
      const zAt = (x, y) => {
        const r = at(y);
        return Math.sqrt(Math.max(0, r * r - x * x)) * 0.94;
      };
      K.turn(
        [
          [0, 0],
          [17, 0],
          [19.6, 2.2],
          [19.6, 4.6],
          [17, 6.4],
          [13, 7],
          [0, 7],
        ],
        brass,
        [0, -36, 0],
      );
      K.turn(
        [
          [0, 0],
          [22, 0],
          [24, 2.4],
          [22, 4.4],
          [0, 4.4],
        ],
        dark,
        [0, -41, 0],
      );
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.52;
        K.ball(2, brass, [Math.sin(a) * 18.6, -30.6, Math.cos(a) * 18.6]);
      }
      K.ring(28.5, 1.35, brass, [0, -4, -6], [0, 0, 0]);
      K.ball(2.6, brass, [0, 24.8, -6]);
      K.ring(4.2, 1, brass, [0, 30, -6]);
      for (const s of [-1, 1]) K.ball(2.1, brass, [s * 28.5, -4, -6]);
      const sp = new Kit();
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU;
        sp.ball(
          0.9 + H(i, 1) * 0.8,
          M(0xffe08a, 0.4, 0, 2.6),
          [Math.sin(a) * (25 + H(i, 2) * 6), -14 + H(i, 3) * 44, Math.cos(a) * 14],
          1,
          undefined,
          10,
        );
      }
      return {
        still: K.mesh(),
        body: B.mesh(),
        sway: sp.mesh(),
        spirit: true,
        face: {
          zAt,
          brow: 0xb86a14,
          iris: 0x5a2c0a,
          eye: 1.04,
          eyeX: 7,
          eyeY: -2.4,
          browW: 3.6,
          browT: 0.9,
          browY: 5.4,
          mouthW: 4.6,
          mouthY: -10.6,
          lip: 0x7a3208,
          nose: 0,
        },
        tick(o, t) {
          o.rotation.y = t * 0.5;
          o.position.y = Math.sin(t * 0.9) * 2;
        },
      };
    },
    king() {
      const K = new Kit(),
        skin = 0xa9a6c4,
        zAt = head(K, { skin, jaw: 0.42, rx: 17.4, ry: 22.6, rz: 17.6, nose: 2.9, cheek: -0.05, noseTint: -0.12 }),
        h1 = M(0xe4e6f4, 0.6),
        h2 = M(0xbfc2da, 0.65),
        cl = M(0x2a2440, 0.95),
        c2 = M(0x3c3358, 0.95),
        iron = M(0x4c4a5c, 0.35, 0.7),
        fr = M(0xcfe4ff, 0.25, 0, 0.2);
      K.ball(18.4, h2, [0, 3.4, -3.4], [1.02, 1, 1]);
      for (const s of [-1, 1])
        for (let i = 0; i < 9; i++) {
          const u = i / 8;
          K.lock(
            [s * (1 + u), 21.6, 8 - u * 8],
            [s * (17 + u * 3), 19 - u * 4, 13 - u * 13],
            [s * (17 + u * 5), -26 - u * 9 + H(i, s + 2) * 6, 9 - u * 14],
            3.9,
            i % 2 ? h1 : h2,
            0.14,
          );
        }
      for (let i = 0; i < 9; i++) {
        const a = (i / 8 - 0.5) * 1.5;
        K.lock(
          [Math.sin(a) * 13, -14 + Math.abs(a) * 5, zAt(Math.sin(a) * 12, -13) - 1.4],
          [Math.sin(a) * 14, -23, 17],
          [Math.sin(a) * 6, -38 + Math.abs(a) * 7, 16],
          3.1,
          i % 2 ? h2 : h1,
          0.1,
        );
      }
      // the crown: bare iron branches, one of them broken
      K.ring(18.4, 1.7, iron, [0, 11.6, -1.6], [Math.PI / 2 - 0.14, 0, 0], [1, 1, 1.3]);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * TAU + 0.1,
          x = Math.sin(a) * 18.4,
          z = Math.cos(a) * 18.4 - 1.6,
          hh = i === 1 ? 7 : 17 + H(i, 4) * 9,
          y = 11.6 + Math.cos(a) * 2.4;
        K.lock(
          [x, y, z],
          [x * 1.12, y + hh * 0.5, z * 1.1],
          [x * 1.04 + (H(i, 7) - 0.5) * 6, y + hh, z * 1.02],
          2,
          iron,
          0.08,
        );
        if (i !== 1) {
          K.lock(
            [x * 1.08, y + hh * 0.42, z * 1.06],
            [x * 1.3, y + hh * 0.6, z * 1.2],
            [x * 1.42, y + hh * 0.86, z * 1.24],
            1.1,
            iron,
            0.08,
          );
        }
        if (i % 3 === 2) K.ball(1.5, fr, [x * 1.04, y + 1.4, z * 1.04]);
      }
      for (const s of [-1, 1])
        K.ball(4.6, M(0x7f7ba6, 0.95), [s * 7, 0.6, zAt(7, 0.6) - 1.7], [1.15, 1.05, 0.5], [0, s * 0.35, 0]);
      shoulders(K, cl, 41);
      K.turn(
        [
          [13, -12],
          [16, -6],
          [23, 6],
          [29, 20],
          [30.6, 22],
          [28.4, 12],
          [22, -4],
          [16, -12],
        ],
        c2,
        [0, -31, -7],
        [-0.12, 0, 0],
        [1.08, 1, 0.8],
        40,
        1.02,
      );
      for (let i = 0; i < 18; i++) {
        const s = i % 2 ? 1 : -1,
          u = H(i, 3);
        K.leaf(
          [s * (23 + u * 8), -18 + u * 9, -5 + H(i, 6) * 3],
          [0, 0, -s * (0.7 + H(i, 5) * 0.8)],
          [2.4, 5 + H(i, 8) * 3, 2.4],
          fr,
        );
      }
      // his lantern, out
      K.turn(
        [
          [0, 10],
          [3, 9],
          [6, 5],
          [6, -6],
          [7, -8],
          [0, -8],
        ],
        iron,
        [0, -47, 18],
        [0, 0, 0],
        [1, 1, 0.8],
        8,
      );
      K.ring(3, 0.7, iron, [0, -35, 18]);
      return {
        still: K.mesh(),
        face: {
          zAt,
          brow: 0xd2d4e8,
          iris: 0x8fd0ff,
          glow: 1.5,
          eyeX: 7,
          eye: 0.86,
          browW: 5.4,
          browT: 1.2,
          browSad: 0.22,
          mouthW: 4.6,
          mouthY: -10.4,
          lip: 0x4c4468,
        },
      };
    },
  };

  // ---------- faces ----------
  // brow: height and tilt (+ worried, - stern), open: eyes, smile, gape: mouth open, wide: mouth width.
  const MOOD = {
    calm: { b: 0, t: 0, e: 1, s: 0.28, g: 0, w: 1 },
    glad: { b: 1.6, t: 0.1, e: 0.82, s: 1, g: 0.3, w: 1.25 },
    sad: { b: 0.4, t: 0.42, e: 0.74, s: -0.55, g: 0, w: 0.85 },
    stern: { b: -1.7, t: -0.34, e: 0.72, s: -0.3, g: 0, w: 0.95 },
    wonder: { b: 3.2, t: 0.12, e: 1.2, s: 0.15, g: 0.65, w: 0.7 },
    worry: { b: 1.4, t: 0.4, e: 1.04, s: -0.35, g: 0.12, w: 0.9 },
  };
  const ALIAS = {
    happy: 'glad',
    smile: 'glad',
    joy: 'glad',
    warm: 'glad',
    laugh: 'glad',
    angry: 'stern',
    firm: 'stern',
    dry: 'calm',
    neutral: 'calm',
    surprised: 'wonder',
    awe: 'wonder',
    afraid: 'worry',
    tired: 'sad',
    grief: 'sad',
    worried: 'worry',
    proud: 'glad',
    wry: 'calm',
  };
  const moodOf = (m) => MOOD[m] || MOOD[ALIAS[m]] || MOOD.calm;
  const MN = 15; // points across the mouth
  function build(who) {
    const def = CAST[who](),
      f = def.face,
      root = new T.Group(),
      nod = new T.Group(),
      P = { root, nod, def, f };
    root.add(nod);
    nod.add(def.still);
    if (def.body) nod.add(def.body);
    if (def.sway) nod.add(def.sway);
    const e = f.eye || 1;
    P.eyes = [-1, 1].map((s) => {
      const K = new Kit();
      K.ball(1, M(0x1c100c, 0.12, 0, 0), [0, 0, 0], [3 * e, 4.1 * e, 1.5], undefined, 28);
      K.ball(1, M(f.iris, 0.2, 0, f.glow || 0.35), [0, -0.7, 0.42], [2.2 * e, 2.7 * e, 1.24], undefined, 24);
      K.ball(1, M(0x140a08, 0.1), [0, -0.2, 0.62], [1.35 * e, 1.75 * e, 1.16], undefined, 20);
      K.ball(1, M(0xffffff, 0.2, 0, 1.4), [-0.95 * e, 1.65 * e, 1.25], [0.86 * e, 0.98 * e, 0.42], undefined, 14);
      K.ball(1, M(0xffffff, 0.2, 0, 0.7), [0.95 * e, -1.6 * e, 1.3], [0.42 * e, 0.42 * e, 0.3], undefined, 10);
      const m = K.mesh(),
        x = s * f.eyeX,
        y = f.eyeY === undefined ? 0.6 : f.eyeY;
      m.position.set(x, y, f.zAt(x, y) - 0.35);
      m.rotation.y = s * 0.24;
      m.rotation.x = -0.04;
      m.userData.at = m.position.clone();
      nod.add(m);
      return m;
    });
    P.brows =
      f.brow === null
        ? []
        : [-1, 1].map((s) => {
            const K = new Kit(),
              w = f.browW,
              th = f.browT;
            K.lock([-s * w * 0.5, -0.5, 0], [0, 1.5, 0.9], [s * w * 0.62, -0.9, -1.6], th, M(f.brow, 0.8), 0.45);
            const m = K.mesh(),
              x = s * f.eyeX,
              y = (f.eyeY === undefined ? 0.6 : f.eyeY) + (f.browY || 6.6);
            m.position.set(x, y, f.zAt(x, y) + 0.5);
            m.userData.at = m.position.clone();
            nod.add(m);
            return m;
          });
    // The mouth: a dark shape between an upper and a lower line, with a tongue; its outline is worked out every frame.
    const g = new T.BufferGeometry(),
      I = [];
    for (let i = 0; i < MN - 1; i++) {
      const a = i * 2;
      I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    for (const [n, k] of [
      ['position', 3],
      ['normal', 3],
      ['color', 3],
      ['aSurf', 4],
    ])
      g.setAttribute(n, new T.BufferAttribute(new Float32Array(MN * 2 * k), k));
    const c = new T.Color(f.lip || 0x5a1c18),
      c2 = new T.Color(who === 'lumen' ? 0xd8742a : 0xc84a44);
    for (let i = 0; i < MN * 2; i++) {
      const q = i % 2 ? c2 : c;
      g.attributes.color.setXYZ(i, q.r, q.g, q.b);
      g.attributes.normal.setXYZ(i, 0, 0, 1);
      g.attributes.aSurf.setXYZW(i, 0.5, 0, 0, 0);
    }
    g.setIndex(I);
    g.userData.keep = true;
    P.mouth = new T.Mesh(g, L.kit.solid);
    P.mouth.frustumCulled = false;
    nod.add(P.mouth);
    return P;
  }
  function mouth(P, s, gape, wide) {
    const f = P.f,
      w = f.mouthW * wide * (1 - gape * 0.22),
      y0 = f.mouthY === undefined ? -10.2 : f.mouthY,
      p = P.mouth.geometry.attributes.position,
      lift = (f.mouthLift || 0) + 0.45;
    for (let i = 0; i < MN; i++) {
      const u = (i / (MN - 1)) * 2 - 1,
        x = u * w,
        arc = 1 - u * u,
        y = y0 - s * 2.6 * arc + s * 1.3,
        r = Math.pow(arc, 0.55),
        up = 0.42 * r + gape * 1.5 * r,
        dn = 0.42 * r + gape * 4.6 * r;
      p.setXYZ(i * 2, x, y + up, f.zAt(x, y + up) + lift);
      p.setXYZ(i * 2 + 1, x, y - dn, f.zAt(x, Math.max(y - dn, -16)) + lift + 0.15);
    }
    p.needsUpdate = true;
  }

  const LIGHT = [
    { sky: 0xb4c6ff, gnd: 0x5e6292, h: 1.25, sun: 0xffd2a4, s: 3.7 },
    { sky: 0xd4e6ff, gnd: 0x7c9a60, h: 1.3, sun: 0xffeccb, s: 3.6 },
    { sky: 0xc4d2ff, gnd: 0xa88450, h: 1.25, sun: 0xffd18c, s: 4.1 },
    { sky: 0xc2b2ea, gnd: 0x9c5c34, h: 1.25, sun: 0xffb06a, s: 4 },
  ];
  const people = {};
  function paint() {
    const { V, face, damp, spring } = L;
    L.PAINT.bust = (c, dt, time) => {
      const who = CAST[c.who] ? c.who : 'lumen';
      if (c.is !== who) {
        c.is = who;
        c.in = { x: 0.86, v: 0 };
        c.f = Object.assign({}, moodOf(c.mood));
        c.seed = who.length * 7.3;
        c.blink = 1.5;
      }
      const P = people[who] || (people[who] = build(who)),
        f = c.f,
        m = moodOf(c.mood),
        slow = P.f.slow || 1;
      for (const k in m) f[k] = damp(f[k], m[k], 9 * slow, dt);
      c.t = (c.t || 0) + dt * slow;
      const t = c.t + c.seed,
        talk = (c.amp = damp(c.amp || 0, c.talk || 0, 14, dt));
      c.blink -= dt;
      if (c.blink < -0.14) c.blink = 1.6 + 3.4 * W.hash2(Math.floor(t * 3), c.seed);
      const bl = c.blink < 0 ? Math.abs(c.blink + 0.07) / 0.07 : 1;
      const jaw = talk * (0.5 + 0.5 * Math.sin(t * 17)) * (0.6 + 0.4 * Math.sin(t * 7.3 + 1));
      mouth(P, f.s, clamp(f.g + jaw * 0.62), f.w * (1 - jaw * 0.12));
      const gx = clamp((c.look || 0) * 0.9 + 0.35 * Math.sin(t * 0.43)),
        gy = 0.3 * Math.sin(t * 0.31 + 1);
      for (const e of P.eyes) {
        e.position.copy(e.userData.at);
        e.position.x += gx * 0.7;
        e.position.y += gy * 0.5;
        e.scale.set(1 + (1 - bl) * 0.12, Math.max(0.07, f.e * bl), 1);
      }
      P.brows.forEach((b, i) => {
        const s = i ? 1 : -1;
        b.position.copy(b.userData.at);
        b.position.y += f.b + jaw * 0.5;
        b.rotation.z = -s * (f.t + (P.f.browSad || 0));
        b.position.y -= Math.min(0, f.t) * -1.2;
      });
      const sp = P.def.spirit,
        br = Math.sin(t * 1.5) * 0.6;
      c.yaw = damp(c.yaw || 0, (c.look || 0) * 0.42, 5, dt);
      P.nod.rotation.set(
        0.05 * Math.sin(t * 0.7) + talk * 0.045 * Math.sin(t * 5.1) - f.b * 0.012,
        0.06 * Math.sin(t * 0.5) + c.yaw,
        0.028 * Math.sin(t * 0.6 + 2) + talk * 0.02 * Math.sin(t * 3.7),
      );
      P.nod.position.y = br + (sp ? Math.sin(t * 1.9) * 1.6 : 0);
      if (P.def.tick && P.def.sway) P.def.tick(P.def.sway, t);
      if (P.def.body) {
        const q = 1 + 0.02 * Math.sin(t * 6.1) + 0.05 * jaw;
        P.def.body.scale.set(2 - q, q, 2 - q);
      }
      spring(c.in, 1, 15, 0.62, dt);
      face(P.root, 0.02, 0.04, 0);
      P.root.scale.setScalar(c.in.x);
      L.stage.add2(P.root);
      const lt = LIGHT[c.season === undefined ? W.season & 3 : c.season & 3],
        cold = who === 'king' ? 0.55 : 1;
      const zoom = c.small ? 0.66 : 0.415,
        up = c.small ? (sp ? 2 : 3) : sp ? -1 : -6;
      return {
        at: V.a.set(0, 0, 0).addScaledVector(V.up, up),
        zoom,
        persp: true,
        light: (h, s) => {
          h.color.set(lt.sky);
          h.groundColor.set(lt.gnd);
          h.intensity = lt.h;
          s.color.set(lt.sun);
          s.intensity = lt.s * cold;
        },
      };
    };

    // ---------- the model of a codex page ----------
    // The same way ui3d.js borrows models, but for any foe, boss or affix. Unknown types fall back to the first foe.
    const foes = {};
    function borrow(id, dt, time, yaw, game) {
      const m = L.mod('enemies');
      if (!m) return null;
      L.borrowed.add('enemies');
      const boss = /^boss:/.test(id) ? id.slice(5) : null,
        type = boss ? 'boss' : ENEMIES[id] ? id : 'grunt',
        def = ENEMIES[type];
      const e =
        foes[id] ||
        (foes[id] = {
          type,
          def,
          id: 9000,
          phase: 1.3,
          travel: 2,
          lane: 0,
          x: 11,
          y: 8,
          face: 1,
          hp: 1,
          maxHp: 1,
          shield: def.shield ? 1 : 0,
          shieldMax: def.shield ? 1 : 0,
          slowUntil: 0,
          stunUntil: 0,
          veiled: 0,
          under: false,
          boss: boss ? { id: boss, name: id } : null,
        });
      e.travel += dt * (def.speed || 1) * 1.1;
      if (e.w3) e.w3.yaw = yaw;
      const flags = W.scene.children.map((o) => [o, o.visible]);
      for (const q of flags) q[0].visible = false;
      const pts = [
          { x: 11, y: 8 },
          { x: 11, y: 9 },
        ],
        lane = { points: pts, lens: [0, 1], total: 1 };
      let out = [];
      try {
        m.frame(
          W,
          { enemies: [e], dying: [], towers: [], path: { ...lane, lanes: [lane] }, laneOf: () => lane, gameTime: 0 },
          time,
          0,
        );
        out = W.scene.children.filter((o) => o.visible);
      } finally {
        for (const [o, v] of flags) if (!out.includes(o)) o.visible = v;
      }
      out.forEach((o) => o.traverse(L.soft));
      return { list: out, e };
    }
    // A present: it shakes, the lid flies off and what is in it springs up. c.gift: seconds since it was put down.
    const OPEN = 0.72;
    let box = null;
    UI3.OPEN = OPEN;
    const present = () => {
      if (box) return box;
      const red = M(0xb8342a, 0.55),
        gold = M(0xffc94a, 0.35, 0.5, 0.12),
        slab = (K, w, h, d, m, y) => K.put(new T.BoxGeometry(w, h, d), m, [0, y, 0]),
        done = (K) => {
          const o = new T.Mesh(W.merge(K.g, { flat: true }), clay());
          o.castShadow = o.receiveShadow = true;
          return o;
        },
        a = new Kit(),
        b = new Kit();
      slab(a, 1, 0.72, 1, red, 0.36);
      slab(a, 1.03, 0.73, 0.2, gold, 0.36);
      slab(a, 0.2, 0.73, 1.03, gold, 0.36);
      slab(b, 1.1, 0.2, 1.1, red, 0.1);
      slab(b, 1.13, 0.21, 0.22, gold, 0.1);
      slab(b, 0.22, 0.21, 1.13, gold, 0.1);
      for (const s of [-1, 1])
        b.put(new T.TorusGeometry(0.15, 0.055, 8, 18), gold, [s * 0.15, 0.32, 0], [0, 0, s * 0.6], [1.15, 0.85, 1]);
      b.ball(0.08, gold, [0, 0.25, 0]);
      return (box = { body: done(a), lid: done(b) });
    };
    // Called after the model has been put on the stage, so it knows how large the picture is.
    const unwrap = (c, v) => {
      const t = c.gift,
        o = present(),
        size = v.zoom * c.h * 0.4,
        foot = (c.foot || (c.foot = new T.Vector3())).copy(v.at).addScaledVector(V.up, -v.zoom * c.h * 0.31),
        shake = t < OPEN ? Math.sin(t * 34) * 0.07 * clamp(t * 3) * (t > 0.3 ? 1 : 0.4) : 0,
        squat = t < OPEN ? 1 - 0.12 * clamp((t - OPEN + 0.16) / 0.16) : 1,
        gone = clamp((t - OPEN) / 0.2),
        fly = clamp((t - OPEN) / 0.6);
      if (t < OPEN) L.stage.kids.length = 0; // still shut
      if (gone < 1) {
        const k = size * (1 - gone);
        o.body.position.copy(foot);
        o.body.rotation.set(0, 0.55, shake);
        o.body.scale.set(k * (2 - squat), k * squat, k * (2 - squat));
        L.stage.add2(o.body);
      }
      if (fly < 1) {
        const k = size * (1 - fly * fly);
        o.lid.position.copy(foot).addScaledVector(V.up, size * (0.7 * squat + fly * 1.5));
        o.lid.rotation.set(fly * 1.6, 0.55 + fly * 3, shake * 1.6);
        o.lid.scale.setScalar(Math.max(0.01, k));
        L.stage.add2(o.lid);
      }
    };
    L.PAINT.book = (c, dt, time, game) => {
      const had = c.gift,
        wrapped = had !== undefined && had !== null;
      if (wrapped) {
        c.gift += Math.min(dt, 0.05);
        if (had < OPEN && c.gift >= OPEN) {
          c.squash = { x: 0.15, v: 6 }; // towers spring by this, the rest by pop
          c.pop = { x: 0.25, v: 5 };
          if (c.opened) c.opened();
        }
      }
      const v = model(c, dt, time, game);
      if (v && wrapped && c.gift < 2) unwrap(c, v);
      return v;
    };
    const ART = { meteor: 'rock', nova: 'crystal', bloom: 'bloom', dawn: 'lantern' };
    const model = (c, dt, time, game) => {
      c.a = (c.a || 0) + dt;
      c.yaw2 = (c.yaw2 || 0) + (c.spin || 0);
      c.spin = 0;
      const key = c.kind + c.id + (c.nodes || []).join() + (c.merge ? c.merge.key : '');
      // Not in c.key: that belongs to PAINT.side, which draws the towers and plays a swap whenever it changes.
      if (c.shows !== key) {
        c.shows = key;
        c.pop = { x: 0.7, v: 0 };
      }
      spring(c.pop, 1, 14, 0.5, dt);
      const f = W.pos(11, 8, 0, V.f);
      if (c.kind === 'cast') {
        c.who = c.id;
        const v = L.PAINT.bust(c, dt, time);
        v.zoom = 0.44;
        return v;
      }
      if (c.kind === 'tower') {
        const type = TOWERS[c.id] ? c.id : 'archer';
        if (c.for !== key) {
          c.for = key;
          c.tower = Object.assign(L.mkTower(type), { nodes: (c.nodes || []).slice(), merge: c.merge || null });
          c.tower.eff = computeStats(c.tower.def, c.tower.nodes);
        }
        c.tower.fires = true;
        const h = L.heightOf(type, c.tower.nodes) || 70;
        c.want = { key: type, nodes: c.tower.nodes, merge: c.merge || null };
        c.yaw = (c.yaw || 0) + c.yaw2;
        c.yaw2 = 0;
        const v = L.PAINT.side(c, dt, time);
        if (v) {
          v.zoom = Math.max(0.36, (h + 26) / 236);
          v.at.copy(f).addScaledVector(V.up, h * 0.44);
        }
        return v;
      }
      if (c.kind === 'ability') {
        const g = L.part(ART[c.id] || 'crystal');
        L.face(g, 0.18, Math.sin(c.a * 0.8) * 0.7 + c.yaw2, 0.1);
        g.scale.setScalar(Math.max(0.05, c.pop.x));
        L.stage.add2(g);
        return { at: V.o, zoom: 0.36 };
      }
      const b = borrow(c.id, dt, time, -Math.PI / 4 - 0.35 + 0.5 * Math.sin(c.a * 0.7) + c.yaw2, game);
      if (!b) return null;
      b.list.forEach((o) => L.stage.add2(o));
      const h = clamp(b.e.w3h || (c.id.startsWith('boss') ? 74 : 34), 20, 130);
      c.fh = damp(c.fh || h, h, 6, dt);
      return { at: V.a.copy(f).addScaledVector(V.up, c.fh * 0.5), zoom: (c.fh + 20) / 236 / Math.max(0.5, c.pop.x) };
    };
  }
  UI3.cast = Object.keys(CAST);
  W.register('busts', {
    init() {
      T = W.T;
      L = UI3.lab;
      if (L) paint();
    },
    frame() {},
  });
})();
