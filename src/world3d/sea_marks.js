// World 3D: what stands in the sea beside each island (see biomes.js): the stilt village of the saltmarsh, the smoking
// peak of Cinderpeak, the islet of Thornwood's oldest tree (nature.js plants it), the old king's fallen keep. Hearthrock keeps its
// windmill there. landmarks.js calls W3.seaMarks once with its model kit; every mark is one mesh, shown on its own island.
//   returns { at: [dx, sy] on the screen (see seaPoint), marks: { biome: { geo, foam, lights } } }
'use strict';

W3.seaMarks = ({ W, T, block, add, cyl, bake, rnd }) => {
  const Y = W.SEA,
    marks = {},
    m = (c, rough = 0.95, metal = 0, glow = 0, snow = 1) => W.mat(c, rough, metal, glow, snow),
    TAU = 6.28318;
  const limb = (g, a, b, r0, r1, mat, n = 6) => {
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      L = d.length(),
      o = add(g, cyl(r1, r0, L, n), mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return o;
  };
  // A low islet with a broken rim.
  const isle = (g, x, z, R, H, rock, top, wet) => {
    const f = cyl(R * 0.9, R * 1.06, H + 3, 22),
      p = f.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)),
        k = 0.84 + 0.36 * W.noise(Math.cos(a) * 2 + 20 + x, Math.sin(a) * 2 + 20 + z);
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    f.computeVertexNormals();
    add(g, f, rock, x, Y + (H - 3) / 2, z);
    const t = f.clone();
    add(g, t, top, x, Y + H - 0.2, z).scale.set(0.93, 0.12, 0.93);
    for (let i = 0; i < R * 0.9; i++) {
      const a = (i / (R * 0.9)) * TAU,
        s = 2 + 4 * rnd(i, 210);
      add(
        g,
        new T.DodecahedronGeometry(s, 0),
        i % 3 ? rock : wet,
        x + Math.cos(a) * R * 1.02,
        Y + s * 0.2,
        z + Math.sin(a) * R * 1.02,
        i,
        i * 2,
      ).scale.y = 0.7 + 0.6 * rnd(i, 211);
    }
  };

  {
    // ---------- saltmarsh: a village on stilts ----------
    const g = new T.Group(),
      wood = m(0xa8967c),
      dark = m(0x7a6852),
      plank = m(0xc0ab8a),
      thatch = [m(0xcaa866), m(0xb89658), m(0xd8b878)],
      lit = m(0xffb050, 0.5, 0, 2.2, 0),
      paint = [m(0x9cc0b8, 0.8), m(0xd8a878, 0.8), m(0xe4dcc8, 0.8), m(0x8cb0c0, 0.8)],
      sand = m(0xe8d4a4),
      lights = [];
    for (const [x, z, r] of [
      [6, 8, 30],
      [-24, 4, 18],
      [30, -8, 17],
    ]) {
      const s = add(g, new T.SphereGeometry(r, 26, 8), sand, x, Y - 0.6, z);
      s.scale.y = 0.075;
    }
    const hut = (x, z, yaw, s, k) => {
      const q = new T.Group();
      q.position.set(x, Y, z);
      q.rotation.y = yaw;
      q.scale.setScalar(s);
      g.add(q);
      for (const a of [-7, 0, 7])
        for (const b of [-6, 6]) limb(q, [a * 1.12, -2, b * 1.12], [a, 11, b], 0.8, 0.6, dark, 5);
      add(q, block(19, 1, 16, 0.2), plank, 0, 11, 0);
      for (let i = 0; i < 6; i++) add(q, block(1.95, 8, 0.7, 0.12), paint[k % 4], -5 + i * 2, 15.4, 4.2);
      for (let i = 0; i < 5; i++) add(q, block(0.7, 8, 1.75, 0.12), paint[k % 4], 6.4, 15.4, 3.2 - i * 1.85);
      add(q, new T.BoxGeometry(11.6, 8, 8), paint[k % 4], 0, 15.4, -0.4);
      add(q, new T.BoxGeometry(2, 2.6, 0.3), lit, -2, 16, 4.7);
      add(q, new T.BoxGeometry(0.3, 2.6, 2), lit, 6.9, 16, 0.4);
      add(q, new T.BoxGeometry(2.2, 5, 0.3), dark, 2.6, 14, 4.7);
      for (const e of [-1, 1])
        for (let i = 0; i < 4; i++)
          add(
            q,
            block(15.6 - i * 0.5, 1.1, 2.7, 0.3),
            thatch[(i + k) % 3],
            0,
            19.6 + i * 1.75,
            e * (6.1 - i * 1.6),
            e * 0.8,
          );
      limb(q, [-8, 26.6, 0], [8, 26.6, 0], 0.7, 0.7, thatch[1], 6);
      const v = new T.Vector3(4, 16, 7).applyEuler(q.rotation).multiplyScalar(s);
      lights.push([x + v.x, Y + v.y, z + v.z, 20 * s]);
    };
    const huts = [
      [-20, -8, 0.3, 1, 0],
      [6, -16, -0.25, 1.15, 1],
      [30, -4, 0.5, 0.95, 2],
      [-2, 14, 0.1, 1.05, 3],
      [26, 24, -0.4, 0.8, 0],
    ];
    huts.forEach((h) => hut(...h));
    const walk = (a, b) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]),
        n = Math.round(L / 2.6),
        yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      for (let i = 0; i <= n; i++) {
        const t = i / n,
          x = a[0] + (b[0] - a[0]) * t,
          z = a[1] + (b[1] - a[1]) * t;
        add(g, block(2.2, 0.6, 5, 0.12), i % 2 ? plank : wood, x, Y + 10.6 + rnd(i, 212) * 0.3, z, 0, yaw);
        if (i % 4 === 0)
          for (const s of [-1, 1])
            limb(
              g,
              [x + Math.sin(yaw) * s * 2.6, Y - 1, z + Math.cos(yaw) * s * 2.6],
              [x + Math.sin(yaw) * s * 2.6, Y + 14, z + Math.cos(yaw) * s * 2.6],
              0.5,
              0.4,
              dark,
              5,
            );
      }
    };
    walk([-10, -8], [-4, -12]);
    walk([14, -12], [22, -6]);
    walk([-14, 0], [-6, 8]);
    walk([8, 16], [18, 20]);
    {
      const x = 44,
        z = 14;
      limb(g, [x, Y - 1, z], [x + 1, Y + 34, z], 0.9, 0.5, dark, 6);
      add(g, block(6, 0.8, 6, 0.2), plank, x + 1, Y + 28, z);
      add(g, new T.OctahedronGeometry(1.8), lit, x + 1, Y + 31, z).scale.y = 1.4;
      add(g, new T.ConeGeometry(4, 3.4, 6), thatch[0], x + 1, Y + 36, z);
      lights.push([x + 1, Y + 31, z, 34]);
    } // the village's own light
    {
      const q = new T.Group();
      q.position.y = Y;
      q.scale.setScalar(1.35);
      const inner = new T.Group();
      inner.position.y = -Y;
      inner.add(...g.children.slice());
      q.add(inner);
      g.add(q);
      lights.forEach((l) => {
        l[0] *= 1.35;
        l[1] = Y + (l[1] - Y) * 1.35;
        l[2] *= 1.35;
      });
    }
    marks.saltmarsh = { geo: bake(g), foam: 30, lights };
  }
  {
    // ---------- Cinderpeak: the mountain ----------
    const g = new T.Group(),
      H = 104,
      R = 84,
      rock = [m(0x544c58), m(0x484250), m(0x625864)],
      wet = m(0x302c3a, 0.5),
      lava = m(0xff6a18, 0.6, 0, 1.9, 0),
      hot = m(0xffb040, 0.6, 0, 2.7, 0);
    const prof = (t) => 0.17 + 0.83 * Math.pow(1 - t, 1.75),
      ridge = (a, t) =>
        (Math.pow(Math.abs(Math.sin(a * 4.5 + 1.7 * W.noise(t * 3 + 7, a + 9))), 0.7) - 0.5) * 0.15 * (1 - t * 0.5) +
        (W.noise(Math.cos(a) * 3 + 11, Math.sin(a) * 3 + t * 4 + 11) - 0.5) * 0.2 * (1 - t),
      rad = (a, t) => R * Math.max(0.12, prof(t) * (1 + ridge(a, t))),
      lip = (a) =>
        1 -
        0.1 * Math.exp(-((((a - 0.95 + Math.PI * 3) % TAU) - Math.PI) ** 2) * 5) +
        0.04 * (W.noise(a * 2 + 9, 5) - 0.5),
      at = (a, t, k = 1) => [
        Math.cos(a) * rad(a, t) * k,
        Y - 3 + (H + 3) * t * (t > 0.93 ? lip(a) : 1),
        Math.sin(a) * rad(a, t) * k,
      ];
    {
      const N = 60,
        M = 20,
        f = new T.CylinderGeometry(1, 1, 1, N, M, true),
        p = f.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, ...at(Math.atan2(p.getZ(i), p.getX(i)), p.getY(i) + 0.5));
      const fl = f.toNonIndexed();
      fl.computeVertexNormals();
      add(g, fl, rock[0], 0, 0, 0);
    }
    add(g, new T.CircleGeometry(R * 0.165, 20).rotateX(-Math.PI / 2), hot, 0, Y + H - 11, 0);
    add(g, new T.TorusGeometry(R * 0.155, 2.6, 5, 18), lava, 0, Y + H - 7, 0, Math.PI / 2);
    const run = (a0, t0, w0, seed) => {
      let a = a0;
      const P = [],
        S = [];
      for (let i = 0; i <= 26; i++) {
        const t = t0 * (1 - i / 26);
        a += (W.noise(i * 0.35 + seed, 3) - 0.5) * 0.17;
        const w = (w0 * (0.7 + (0.7 * i) / 26)) / Math.max(12, rad(a, t));
        P.push(at(a - w, t, 1.012), at(a + w, t, 1.012));
        S.push(a);
      }
      const v = [];
      for (let i = 0; i < 26; i++)
        v.push(...P[i * 2], ...P[i * 2 + 1], ...P[i * 2 + 2], ...P[i * 2 + 1], ...P[i * 2 + 3], ...P[i * 2 + 2]);
      const f = new T.BufferGeometry();
      f.setAttribute('position', new T.Float32BufferAttribute(v, 3));
      f.computeVertexNormals();
      add(g, f, w0 > 2 ? hot : lava, 0, 1, 0);
      return at(a, 0.02);
    };
    const e = [run(0.95, 0.985, 2.6, 4), run(0.62, 0.7, 1.4, 30), run(1.42, 0.56, 1.3, 50), run(0.18, 0.62, 1.1, 70)];
    for (let i = 0; i < 46; i++) {
      const a = -0.5 + (i / 46) * 2.7,
        d = 1 + 0.1 * rnd(i, 213),
        h = 5 + 13 * rnd(i, 214) * (0.5 + 0.5 * Math.sin(i)),
        c = at(a, 0, d);
      add(g, cyl(3.4, 3.4, h + 4, 6), rock[i % 3], c[0], Y + h / 2 - 2, c[2], 0, 0.3);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU,
        c = at(a, 0, 1.12);
      add(g, new T.DodecahedronGeometry(4 + 4 * rnd(i, 215), 0), wet, c[0], Y - 1, c[2], i, i);
    }
    marks.cinderpeak = {
      geo: bake(g),
      foam: 72,
      lights: [
        [0, Y + H - 2, 0, 90],
        [e[0][0], Y + 4, e[0][2], 40],
        [0, Y + H * 0.66, 0, 60],
      ],
      smoke: [0, Y + H - 6, 0],
      hot: 1,
    };
  }
  {
    // ---------- Thornwood: the islet of the oldest tree ----------
    const g = new T.Group(),
      rock = m(0x7c806c),
      wet = m(0x353c40, 0.5),
      moss = m(0x5c8c38),
      wood = m(0x6c4e38),
      plank = m(0x98704a),
      lit = m(0xffc060, 0.5, 0, 2.3, 0),
      blue = m(0x60f0dc, 0.5, 0, 1.6, 0),
      lights = [];
    isle(g, 0, 0, 40, 8, rock, moss, wet);
    isle(g, 44, 16, 9, 6, rock, moss, wet);
    isle(g, -40, 22, 7, 4, rock, moss, wet);
    for (let i = 0; i < 9; i++) {
      const a = -0.6 + i * 0.36,
        r = 17,
        y = Y + 11 + i * 4.6;
      add(
        g,
        block(7, 1, 4.4, 0.2),
        plank,
        Math.cos(a) * r * (1 - i * 0.03),
        y,
        Math.sin(a) * r * (1 - i * 0.03),
        0,
        -a,
      );
    } // steps that wind up the trunk
    {
      const q = new T.Group();
      q.position.set(9, Y + 54, 13);
      q.rotation.y = 0.2;
      g.add(q);
      add(q, block(16, 1.4, 14, 0.3), plank, 0, 0, 0);
      add(q, block(9, 8, 8, 0.4), m(0xc09468), 0, 4.6, 0);
      add(q, new T.ConeGeometry(9.4, 8, 4), m(0x4c7440), 0, 12.4, 0, 0, Math.PI / 4);
      add(q, new T.BoxGeometry(2, 2.4, 0.3), lit, 0, 5, 4.2);
      add(q, new T.BoxGeometry(0.3, 2.4, 2), lit, 4.7, 5, 0);
      for (let i = 0; i < 6; i++) add(q, block(0.5, 3, 0.5, 0.1), wood, -7 + i * 2.8, 2, 6.6);
      lights.push([12, Y + 59, 20, 34]);
    }
    for (const [x, y, z] of [
      [24, 60, 12],
      [-14, 64, 26],
      [6, 70, 30],
      [32, 72, -4],
      [16, 46, 28],
    ]) {
      limb(g, [x, Y + y, z], [x, Y + y + 14, z], 0.15, 0.15, wood, 4);
      add(g, new T.OctahedronGeometry(2), lit, x, Y + y - 1.4, z).scale.y = 1.35;
      lights.push([x, Y + y - 1, z, 24]);
    }
    for (let i = 0; i < 16; i++) {
      const a = -0.4 + i * 0.14,
        r = 26 + 9 * rnd(i, 216),
        x = Math.cos(a * 1.4) * r,
        z = Math.sin(a * 1.4) * r,
        h = 3 + 5 * rnd(i, 217);
      add(g, cyl(0.5, 0.7, h, 5), m(0xe4f0ec), x, Y + 8 + h / 2, z);
      add(g, new T.SphereGeometry(1.4 + 1.6 * rnd(i, 218), 8, 4, 0, TAU, 0, 1.6), blue, x, Y + 7.6 + h, z).scale.y =
        0.7;
    }
    lights.push([26, Y + 14, 22, 44, 0x40e8d0]);
    marks.thornwood = { geo: bake(g), foam: 46, lights, tree: 3.1 };
  }
  {
    // ---------- the throne: the old king's keep, broken; one window is still lit ----------
    const g = new T.Group(),
      st = [m(0x7c7490), m(0x6e6684), m(0x8a829e), m(0x625a78)],
      wet = m(0x34304a, 0.5),
      top = m(0x807c90),
      gold = m(0xc89c50, 0.3, 0.9, 0.05, 0.3),
      roof = m(0x3c3a60, 0.5),
      lit = m(0xffb050, 0.5, 0, 2.6, 0),
      dark = m(0x181424),
      pickS = (i) => st[Math.floor(rnd(i, 219) * 4)];
    isle(g, 0, 0, 50, 13, st[1], top, wet);
    let n = 0;
    const B = Y + 13;
    const drum = (x, z, R, H, cut) => {
      const rows = Math.round(H / 5),
        per = Math.round(R * 1.35);
      add(g, cyl(R - 1.4, R - 0.8, H * 0.72, 14), dark, x, B + H * 0.36, z);
      for (let i = 0; i < rows; i++)
        for (let k = 0; k < per; k++) {
          n++;
          const a = ((k + (i % 2) * 0.5) / per) * TAU,
            lim = H * (1 - cut * (0.5 + 0.5 * Math.cos(a - 0.4)) - 0.12 * rnd(k, 220));
          if (i * 5 > lim || rnd(n, 221) < (0.025 * i) / rows) continue;
          add(
            g,
            block(2.4, 4.7, (TAU * R) / per - 0.35, 0.6),
            pickS(n),
            x + Math.cos(a) * (R - 0.8),
            B + i * 5 + 2.4,
            z + Math.sin(a) * (R - 0.8),
            0,
            -a,
          );
        }
    };
    drum(-16, -14, 12, 76, 0.3);
    drum(17, -17, 9.5, 52, 0.45);
    drum(20, 14, 8, 30, 0.6);
    drum(-20, 17, 8.4, 40, 0.35);
    add(g, new T.ConeGeometry(11, 26, 16, 1, false, 2.2, 4), roof, -17, B + 80, -15);
    add(g, new T.TorusGeometry(12.6, 0.8, 6, 24), gold, -16, B + 56, -14, Math.PI / 2);
    for (let i = 0; i < 6; i++)
      for (let k = 0; k < 6; k++)
        if (i * 5 < 30 - Math.abs(k - 1.4) * 4 && !(k > 1 && k < 4 && i < 4))
          add(g, block(6.2, 4.7, 3, 0.6), pickS(++n), -10 + k * 6, B + i * 5 + 2.4, 17); // the wall with the gate
    for (let i = 0; i < 7; i++) {
      if (i === 5) continue;
      const a = (Math.PI * (i + 0.5)) / 7;
      add(g, block(4.6, 5, 4.4, 0.6), st[2], 5 + Math.cos(a) * 9, B + 17 + Math.sin(a) * 9, 17, 0, 0, a - Math.PI / 2);
    }
    for (let i = 0; i < 5; i++) add(g, block(17 - i * 0.6, 1.8, 3.4, 0.4), st[2], 5, B - 1 - i * 1.7, 21 + i * 3);
    for (let i = 0; i < 16; i++) {
      const a = rnd(i, 222) * 2.4 - 0.4,
        r = 26 + 17 * rnd(i, 223);
      add(
        g,
        block(5 * rnd(i, 224) + 2.4, 4, 4, 0.6),
        pickS(i),
        Math.cos(a) * r,
        B + 0.8,
        Math.sin(a) * r,
        rnd(i, 225),
        i,
        rnd(i, 226),
      );
    }
    add(
      g,
      new T.BoxGeometry(0.6, 5.4, 3.2),
      lit,
      -16 + Math.cos(0.8) * 12.7,
      B + 44,
      -14 + Math.sin(0.8) * 12.7,
      0,
      -0.8,
    );
    add(
      g,
      new T.TorusGeometry(2, 0.5, 5, 10, Math.PI),
      gold,
      -16 + Math.cos(0.8) * 12.8,
      B + 47,
      -14 + Math.sin(0.8) * 12.8,
      0,
      Math.PI / 2 - 0.8,
    );
    {
      const x = -16,
        z = -14,
        q = add(g, cyl(5, 6, 3, 8), gold, x, B + 78, z);
      q.scale.set(0.8, 1, 0.8);
    } // the empty cradle of the old lantern
    marks.throne = {
      geo: bake(g),
      foam: 54,
      lights: [[-16 + Math.cos(0.8) * 14, B + 44, -14 + Math.sin(0.8) * 14, 40]],
    };
  }
  {
    // blocks that hang over the water round the throne
    const g = new T.Group(),
      a = m(0x8c84a4),
      b = m(0x746c90),
      gl = m(0xa070ff, 0.4, 0, 1.6, 0);
    add(g, block(10, 6, 8, 0.8), a, 0, 0, 0);
    add(g, block(6, 3, 5, 0.6), m(0x9c94b0), 1, 4, -0.6, 0, 0.3);
    add(g, new T.ConeGeometry(4.8, 9, 6), b, 0, -7, 0, Math.PI);
    add(g, new T.OctahedronGeometry(1.1), gl, 0, -12.6, 0).scale.y = 1.7;
    marks.shard = bake(g);
  }
  return { at: [-318, 150], marks };
};
