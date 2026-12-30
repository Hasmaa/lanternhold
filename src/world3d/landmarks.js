// World 3D: landmarks (see docs/WORLD3D.md). The spawn gate, the keep, lamp posts on the road, the sea dressing
// (rock stacks, lighthouse, sailboats) and the small life (gulls, butterflies, hearth smoke). Clouds are in sky.js.
// Models are built once in init; rebuild only places them. Everything repeats for the same map seed.
'use strict';

(() => {
  let T, W, U;
  const S = {}; // meshes and groups by name
  // Every road has its own gate; two are built, the second shows on islands with two roads. uGate is the one being built.
  const gateU = () => ({ uFlare: { value: 0 }, uBoss: { value: 0 }, uThread: { value: 9 } }),
    uDress = { uGateT: { value: null } },
    GATES = [
      { u: gateU(), spin: 0 },
      { u: gateU(), spin: 2 },
    ];
  let uGate = GATES[0].u;
  const uLan = { uLit: { value: 1 }, uGlory: { value: 0 } }; // THE lantern (see lanternLight)
  const uSeaL = { uSeaT: { value: null }, uSeaG: { value: null }, uNoMill: { value: 0 } },
    NOMILL = `if (uNoMill > .5) { vec3 w0 = (modelMatrix * vec4(position, 1.)).xyz; if (length(w0.xz - uMillAt.xy) < 40. || length(w0.xz - uMillAt.zw) < 104.) transformed = vec3(0., -900., 0.); }`;
  const uKeep = {
    uHurt: { value: 0 },
    uDmg: { value: 0 },
    uFire: { value: 0 },
    uWin: { value: 0 },
    uFallen: { value: 0 },
    uFell: { value: 0 },
    uRoofT: { value: null },
    uKeepT: { value: null },
  };
  const uFlock = { uAt: { value: null }, uDir: { value: null }, uShow: { value: 1 } };
  const uIvy = { uLeafA: { value: null }, uLeafB: { value: null }, uLeafA0: { value: null }, uLeafB0: { value: null } }; // 0: before the front of a new season
  // Ivy tones by season (winter, spring, summer, autumn).
  const IVY = [
    [0x3c5034, 0x5a5a3a],
    [0x5c9a30, 0x86b83c],
    [0x3e7a28, 0x5e9430],
    [0xb03a20, 0xe08a28],
  ];
  const uLampU = { uLamp: { value: 1 } },
    uSail = { uFurl: { value: 0 } }; // lamps burn brighter in bad light; sails come down in a storm
  const uFly = { uShow: { value: 0 } };
  const seen = { game: null, wave: false, queue: 0, lives: null, max: 20 };
  const rnd = (i, k) => hash(i, 7, 6100 + k); // stable 0..1

  // ---------- model kit ----------
  // A box with cut edges, so every stone catches the light. 44 triangles.
  function block(w, h, d, b = 0.5) {
    const half = [w / 2, h / 2, d / 2],
      P = [];
    b = Math.min(b, half[0] * 0.6, half[1] * 0.6, half[2] * 0.6);
    const v = (s, ax) => s.map((q, i) => q * (i === ax ? half[i] : half[i] - b));
    const tri = (p, q, r) => {
      const nx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]),
        ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]),
        nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      if (nx * (p[0] + q[0] + r[0]) + ny * (p[1] + q[1] + r[1]) + nz * (p[2] + q[2] + r[2]) >= 0)
        P.push(...p, ...q, ...r);
      else P.push(...p, ...r, ...q);
    };
    const quad = (p, q, r, s) => {
      tri(p, q, r);
      tri(p, r, s);
    };
    for (let a = 0; a < 3; a++) {
      const x = (a + 1) % 3,
        y = (a + 2) % 3;
      for (const s of [-1, 1]) {
        const c = (i, j) => {
          const o = [0, 0, 0];
          o[a] = s;
          o[x] = i;
          o[y] = j;
          return v(o, a);
        };
        quad(c(-1, -1), c(1, -1), c(1, 1), c(-1, 1));
        for (const t of [-1, 1]) {
          const e = (k, ax) => {
            const o = [0, 0, 0];
            o[a] = s;
            o[x] = t;
            o[y] = k;
            return v(o, ax);
          };
          quad(e(-1, a), e(1, a), e(1, x), e(-1, x));
        }
      }
    }
    for (const i of [-1, 1])
      for (const j of [-1, 1]) for (const k of [-1, 1]) tri(v([i, j, k], 0), v([i, j, k], 1), v([i, j, k], 2));
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.computeVertexNormals();
    return g;
  }
  function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  }
  const cyl = (a, b, h, n = 10) => new T.CylinderGeometry(a, b, h, n);
  let stoneN = 0;
  // One stone colour of a set, stable by build order.
  const pick = (set) => set[Math.floor(rnd(stoneN++, 1) * set.length)];
  const jit = (a) => (rnd(stoneN++, 2) - 0.5) * a;
  // Dressing of one season (the gardens): every mesh keeps the middle of its foot (the soil for what grows in the beds), so that each piece can sink or spring up by
  // itself when the front of a new season reaches it. Meshes marked userData.stays are the same in all seasons.
  const bakePieces = (g) => {
    const A = [],
      box = new T.Box3();
    g.updateMatrixWorld(true);
    const geo = W.merge(g, {
      tag(o, n) {
        box.setFromObject(o);
        const x = (box.min.x + box.max.x) / 2,
          z = (box.min.z + box.max.z) / 2,
          y = box.max.y < 8 ? 0.6 : box.min.y;
        for (let i = 0; i < n; i++) A.push(x, y, z, o.userData.stays ? 1 : 0);
      },
    });
    geo.setAttribute('aFoot', new T.Float32BufferAttribute(A, 4));
    geo.userData.keep = true;
    return geo;
  };
  const SWAP =
    'if (aFoot.w < .5) transformed = mix(aFoot.xyz, transformed, w3swap((modelMatrix * vec4(aFoot.xyz, 1.)).xz, uSide));';
  function gardenMats() {
    // one pair for each garden, same programs: the colours, and the shadow with the same movement
    const uniforms = { uSide: { value: 2 } },
      vertPars = 'attribute vec4 aFoot; uniform float uSide;',
      depth = new T.MeshDepthMaterial();
    depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, W.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${W.GLSL}\n${vertPars}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAP}`);
    };
    depth.customProgramCacheKey = () => 'lm-garden-depth';
    return {
      side: uniforms.uSide,
      mat: surfMat({ key: 'lm-garden', snow: 0.55, uniforms, vertPars, vert: SWAP }),
      depth,
    };
  }
  const bake = (g) => {
    const geo = W.merge(g);
    geo.userData.keep = true;
    return geo;
  };
  function surfMat(opt) {
    return W.patch(new T.MeshStandardMaterial({ vertexColors: true }), Object.assign({ surf: true, snow: 1 }, opt));
  }
  const GRAIN = 'float gr = w3noise(vW3P.xz * .55 + vW3P.y * .73) * .6 + w3noise(vW3P.xy * .16 + vW3P.z * .13) * .4;';
  // Instanced screen-facing or flat sprites from plain attribute arrays { name: [size, numbers] }.
  function sprites(attrs, vs, fs, { uniforms = {}, add: additive = false, base = null } = {}) {
    const g = new T.InstancedBufferGeometry(),
      b = base || new T.PlaneGeometry(1, 1);
    g.index = b.index;
    for (const k in b.attributes) g.setAttribute(k, b.attributes[k]);
    let n = 0;
    for (const k in attrs) {
      const [s, a] = attrs[k];
      n = a.length / s;
      g.setAttribute(k, new T.InstancedBufferAttribute(new Float32Array(a), s));
    }
    g.instanceCount = n;
    const m = new T.ShaderMaterial({
      vertexShader: W.GLSL + vs,
      fragmentShader: W.GLSL + fs,
      uniforms: { ...W.uniforms, ...uniforms },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    const o = new T.Mesh(g, m);
    o.frustumCulled = false;
    o.visible = n > 0;
    return o;
  }
  function swap(name, o, parent) {
    const old = S[name];
    if (old) {
      old.removeFromParent();
      old.geometry.dispose();
      old.material.dispose();
    }
    S[name] = o;
    (parent || W.scene).add(o);
  }

  // ---------- the spawn gate: local +x is the way out ----------
  const GX = 6,
    GH = 26,
    GR = 13; // arch centre, height of the straight part, inner radius
  function runeOn(g, rune, x, y, z, face, k, sc = 1) {
    // a carved rune: a stave and two or three strokes
    const q = new T.Group();
    q.position.set(x, y, z);
    if (face === 'z') q.rotation.y = -Math.PI / 2;
    g.add(q);
    const bar = (u, v, l, a) => add(q, new T.BoxGeometry(0.35, l * sc, 0.62 * sc), rune, 0, v * sc, u * sc, a);
    bar(0, 0, 4.4, 0);
    if (k % 3 === 0) {
      bar(0.8, 0.9, 2.2, 0.8);
      bar(0.8, -0.6, 2.2, 0.8);
    } else if (k % 3 === 1) {
      bar(0.8, 1.2, 2.2, -0.8);
      bar(-0.8, 1.2, 2.2, 0.8);
    } else {
      bar(0.9, 0.9, 2.2, -0.8);
      bar(0.9, -0.5, 2.2, 0.8);
      bar(-0.7, -1.4, 1.8, 0.8);
    }
  }
  // Ivy: strands that wander up a round wall (R > 0, angle a0) or hang down a flat +x face (R = 0, at z = a0).
  function ivy(g, cx, cz, R, a0, y0, len, strands, spread) {
    const tones = [0x8c8c8c, 0xb4b4b4, 0xd8d8d8, 0xffffff].map((c) => W.mat(c, 0.8)),
      leaf = new T.BufferGeometry();
    leaf.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        [
          0, 0.9, 0.1, 0, -0.1, 0.75, 0.35, 0.1, 0, 0, 0.9, 0.1, 0.35, 0.1, 0, 0, -0.1, -0.6, 0, -0.1, 0.75, 0.15, -1,
          0, 0.35, 0.1, 0, 0.35, 0.1, 0, 0.15, -1, 0, 0, -0.1, -0.6,
        ],
        3,
      ),
    );
    leaf.computeVertexNormals();
    for (let i = 0; i < strands; i++) {
      const L = Math.abs(len) * (0.45 + rnd(i, 90) * 0.55),
        n = Math.round(L * 1.9),
        side = (i / Math.max(1, strands - 1) - 0.5) * spread;
      for (let k = 0; k < n; k++) {
        const t = k / n,
          y = y0 + Math.sign(len) * t * L,
          w = side * (1 - t * 0.35) + Math.sin(t * 5 + i * 2.1) * 1.1 + jit(1.5),
          sc = (0.75 + rnd(stoneN++, 5) * 0.75) * (1.15 - t * 0.55),
          q = new T.Group();
        if (R) {
          const a = a0 + w / R;
          q.position.set(cx + Math.cos(a) * (R + 0.5 + rnd(stoneN, 6) * 0.5), y, cz + Math.sin(a) * (R + 0.5));
          q.rotation.y = -a;
        } else q.position.set(cx + 0.3 + rnd(stoneN, 6) * 0.6, y, cz + a0 + w);
        g.add(q);
        const m = add(q, leaf, tones[Math.floor(rnd(stoneN++, 7) * 4)], 0, 0, 0, jit(2.2), jit(0.9), jit(0.5) + 0.25);
        m.scale.setScalar(sc);
      }
    }
  }
  function gateModel() {
    const g = new T.Group(),
      st = [0x9a92a2, 0x8c8699, 0xa89ea8, 0x807a90, 0xb2a6a4].map((c) => W.mat(c, 0.95)),
      dark = W.mat(0x4b465c, 1);
    const rune = W.mat(0xa060ff, 0.4, 0, 2.6, 0),
      cry = W.mat(0x8a48f0, 0.18, 0, 0.75, 0.2);
    const glyph = (...a) => runeOn(g, rune, ...a);
    for (const s of [-1, 1]) {
      add(g, block(16, 4, 11.5, 0.9), dark, GX, 0.4, s * 17.6, 0, jit(0.04));
      let y = 2.2;
      for (let i = 0; i < 5; i++) {
        const h = 4.9,
          w = 9.2 - i * 0.16,
          d = 12.4 - i * 0.2;
        if (i % 2) {
          const c = jit(2.4);
          add(
            g,
            block(d / 2 + c - 0.12, h, w, 0.6),
            pick(st),
            GX - d / 4 + c / 2,
            y + h / 2,
            s * 17.4 + jit(0.5),
            0,
            jit(0.05),
          );
          add(
            g,
            block(d / 2 - c - 0.12, h, w, 0.6),
            pick(st),
            GX + d / 4 + c / 2,
            y + h / 2,
            s * 17.4 + jit(0.5),
            0,
            jit(0.05),
          );
        } else add(g, block(d, h, w, 0.7), pick(st), GX + jit(0.4), y + h / 2, s * 17.4 + jit(0.4), 0, jit(0.05));
        if (i !== 4) glyph(GX + d / 2 + 0.12, y + h / 2, s * 17.4, 'x', i + (s > 0 ? 1 : 0), 0.8);
        if (s > 0 && i % 2 === 0) glyph(GX, y + h / 2, 17.4 + w / 2 + 0.2, 'z', i + 2, 0.8);
        y += h;
      }
      add(g, block(14.6, 2.4, 11, 0.7), dark, GX, y + 0.4, s * 17.5);
      // Horns: tapering stones that curl up and inwards.
      for (let i = 0; i < 6; i++) {
        const t = i / 5,
          k = 1 - t * 0.78;
        add(
          g,
          block(8.4 * k, 6.6, 6.4 * k, 0.8),
          pick(st),
          GX - 0.5,
          31.5 + i * 5.3,
          s * (20.4 + Math.sin(t * 2.5) * 2.6 - t * t * 6.2),
          s * (0.18 - t * 0.62),
          jit(0.1),
        );
      }
      // Crystals grown through the foot of the pillar.
      for (let i = 0; i < 5; i++) {
        const c = add(
          g,
          new T.OctahedronGeometry(1.5, 0),
          cry,
          GX + 6.5 + rnd(i, 3) * 4.5,
          1.6 + rnd(i, 4) * 1.6,
          s * (14.5 + i * 1.8),
          s * (rnd(i, 5) - 0.3) * 0.7,
          i,
          -0.35,
        );
        c.scale.set(0.8, 1.7 + rnd(i, 6) * 1.6, 0.8);
      }
    }
    for (let i = 0; i < 9; i++) {
      const t = (Math.PI * (i + 0.5)) / 9,
        key = i === 4,
        r = GR + 4.1 + (key ? 0.9 : 0);
      add(
        g,
        block(key ? 14 : 11.6 + jit(0.8), key ? 10.4 : 8.2, 5.75, 0.6),
        key ? dark : pick(st),
        GX,
        GH + 1 + Math.sin(t) * r,
        Math.cos(t) * r,
        Math.PI / 2 - t,
        0,
        0,
      );
      if (i % 2 === 0) {
        const q = new T.Group();
        q.position.set(0, GH + 1 + Math.sin(t) * r, Math.cos(t) * r);
        q.rotation.x = Math.PI / 2 - t;
        const n = g.children.length;
        glyph(GX + (key ? 7.2 : 6.1), 0, 0, 'x', i, key ? 1.15 : 0.9);
        q.add(g.children[n]);
        g.add(q);
      }
    }
    // Worn flagstones in front, and rubble.
    for (let i = 0; i < 12; i++)
      add(
        g,
        block(6 + rnd(i, 7) * 2, 1.4, 5.2 + rnd(i, 8) * 1.6, 0.4),
        i % 3 ? pick(st) : dark,
        GX + 2 + Math.floor(i / 4) * 7.1 - 5,
        -1.75 + rnd(i, 9) * 0.35,
        -10 + (i % 4) * 6.8 + jit(1),
        0,
        jit(0.3),
      );
    for (let i = 0; i < 8; i++) {
      const s = i % 2 ? 1 : -1;
      add(
        g,
        block(1.6 + rnd(i, 10) * 2, 1.6 + rnd(i, 11) * 1.4, 2, 0.5),
        pick(st),
        GX - 10 + rnd(i, 12) * 9,
        -0.4,
        s * (14 + rnd(i, 13) * 8),
        0,
        i,
      );
    }
    return bake(g);
  }
  function gateCrown() {
    // floats between the horns
    const g = new T.Group(),
      c = add(g, new T.OctahedronGeometry(2.7, 0), W.mat(0xa565ff, 0.15, 0, 1.7, 0), 0, 0, 0);
    c.scale.y = 1.9;
    const rune = W.mat(0xa060ff, 0.4, 0, 2.6, 0),
      st = [W.mat(0x9a92a2, 0.95), W.mat(0x807a90, 0.95)];
    for (let i = 0; i < 5; i++) {
      // rune stones in a slow ring, with chips between them
      const a = (i / 5) * 6.283,
        q = new T.Group();
      q.position.set(Math.cos(a) * 9.5, Math.sin(i * 2.4) * 2.6, Math.sin(a) * 9.5);
      q.rotation.set(jit(0.3), -a, jit(0.4));
      g.add(q);
      add(q, block(1.5, 6.2, 3.8, 0.6), st[i % 2], 0, 0, 0);
      runeOn(q, rune, 0.85, 0, 0, 'x', i, 0.8);
      runeOn(q, rune, -0.85, 0, 0, 'x', i + 1, 0.8);
      for (let k = 0; k < 3; k++) {
        const b = a + 0.45 + k * 0.17;
        add(
          g,
          block(1, 0.9 + rnd(i * 3 + k, 14), 1.1, 0.3),
          st[k % 2],
          Math.cos(b) * (9 + jit(2)),
          jit(6),
          Math.sin(b) * (9 + jit(2)),
          a,
          b,
        );
      }
    }
    return bake(g);
  }
  function portal() {
    const sh = new T.Shape();
    sh.moveTo(-GR - 0.6, 0);
    sh.lineTo(GR + 0.6, 0);
    sh.lineTo(GR + 0.6, GH + 1);
    sh.absarc(0, GH + 1, GR + 0.6, 0, Math.PI, false);
    sh.lineTo(-GR - 0.6, 0);
    const geo = new T.ShapeGeometry(sh, 24);
    geo.rotateY(Math.PI / 2);
    const m = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { ...W.uniforms, ...uGate },
      vertexShader:
        'varying vec2 vP; void main(){ vP = vec2(position.z, position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `${W.GLSL} varying vec2 vP; uniform float uFlare, uBoss;
        float arch(vec2 q){ return q.y > ${GH + 1}. ? ${GR}. + .6 - length(q - vec2(0., ${GH + 1}.)) : min(${GR}. + .6 - abs(q.x), q.y + 6.); } // distance in from the frame
        mat2 rot(float a){ float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
        void main(){
          // The camera looks along (-1, -.816, -1), so a point D behind the surface shows shifted by D * (-1, -.816).
          // Everything is drawn at a real depth, which makes the arch a tunnel instead of a painted disc.
          vec2 deep = vec2(-1., -.816); vec3 c = vec3(.012, .004, .05); float bossy = uBoss;
          vec2 p = (vP + deep * 9. - vec2(-6., 12.)) / vec2(14., 18.); float r = length(p), t = uTime * .5;
          vec2 q1 = rot(2.6 / (r + .32) + t) * p, q2 = rot(1.7 / (r + .25) + t * .6) * p;
          float n = w3fbm(q1 * 2.6 + 4.), m = w3fbm(q2 * 4.6 - 7.), arms = smoothstep(.42, .72, n), fine = smoothstep(.5, .74, m);
          c += vec3(.12, .025, .42) * n + vec3(.5, .13, 1.35) * arms * (.45 + .55 * exp(-r * 1.4)) + vec3(1., .42, 1.7) * fine * arms * .7;
          c += vec3(1., .5, 1.8) * exp(-r * r * 11.) * (.8 + .2 * sin(uTime * 1.9));
          for (int i = 0; i < 4; i++) { // glowing hoops travel up the tunnel toward the player
            float k = fract(float(i) * .25 + uTime * .07), D = (1. - k) * 26.; vec2 q = vP + deep * D; float e = arch(q) - (1. - k) * 3.5 + (w3noise(q * .35 + uTime * .5) - .5) * 2.4;
            c += mix(vec3(.25, .1, 1.3), vec3(.9, .25, 1.8), k) * (exp(-e * e * .9) + .22 * exp(-max(e, 0.) * .5) * step(0., e)) * smoothstep(0., .25, k) * smoothstep(1., .8, k) * .75; }
          for (int i = 0; i < 3; i++) { // three depths of stars
            float D = 5. + float(i) * 8.; vec2 q = (vP + deep * D) * (.3 + .05 * float(i)) + vec2(0., uTime * .12 * (3. - float(i))), id = floor(q); float h = w3hash(id + float(i) * 17.);
            c += vec3(1.8, 1.3, 2.8) * step(.8, h) * smoothstep(.2, 0., length(fract(q) - .5 - .28 * vec2(sin(h * 40.), cos(h * 70.)))) * (.5 + .5 * sin(uTime * 3. + h * 50.)) * (1. - .25 * float(i)); }
          float d = max(arch(vP), 0.), lick = w3fbm(vec2(atan(vP.y - 20., vP.x) * 3., d * .2 - uTime * .7)); // flames of light round the frame
          c += vec3(.8, .22, 2.) * (exp(-d * .8) + smoothstep(.35, .75, lick) * exp(-d * .32) * .7);
          c *= 1. + 1.6 * uFlare; c += vec3(1.4, .7, 2.4) * uFlare * uFlare * exp(-r * 2.2);
          { float L = dot(c, vec3(.3, .2, .35)); c = mix(c, vec3(L * 1.15 + .03, L * L * .16 + L * .05, L * .015), bossy * .96); } c += vec3(2.2, .30, .06) * bossy * exp(-d * .45) * (.8 + .3 * sin(uTime * 3.1));
          gl_FragColor = vec4(c, 1.); }`,
    });
    return new T.Mesh(geo, m);
  }

  // ---------- the keep ----------
  // Local space: the road comes in along +x and ends at the origin, under a vaulted gatehouse that is open on two sides.
  // The great gate is on +z. place() turns and mirrors the keep so that this side always faces the camera.
  const KW = [],
    GLASS = []; // cloth pieces and stained glass, filled by keepModel
  const FZ = 11.5,
    FX = 13.5,
    TOP = 34; // front face, side face, height of the parapet floor
  // Towers: x, z, radius, height, roof. a stands left of the gate, b is a small turret on the near corner, c the great
  // tower, d looks over the hall from behind. The near corner stays low, or it would hide the gate and the rose window.
  const TW_ = {
    a: [-18, 11, 5, 48, 18],
    b: [13, 11, 2.7, 31, 8],
    c: [8.5, -12.5, 7.4, 72, 31],
    d: [-13.2, -13, 4.8, 57, 17],
  };
  const CUT = 41; // tower a breaks here when the keep is nearly lost
  let KM = null; // materials, made once
  function kit() {
    if (KM) return KM;
    const m = (c, ...a) => W.mat(c, ...a);
    return (KM = {
      st: [0xcdbb98, 0xc2ae8c, 0xd8c8a6, 0xb8a588, 0xc9b69a].map((c) => m(c, 0.92)),
      mortar: m(0x7f705e, 1),
      trim: m(0xe6d9bc, 0.85),
      slate: [0x40598a, 0x4d6a9a, 0x384f7c, 0x5876a4].map((c) => m(c, 0.5)),
      gold: m(0xf0b840, 0.28, 1, 0.12, 0.3),
      wood: m(0x7a4c2a, 0.85),
      wood2: m(0x8f5c34, 0.85),
      iron: m(0x3a3a44, 0.5, 0.7),
      warm: m(0xffa040, 0.6, 0, 2.3, 0),
      inner: m(0xff8a30, 0.8, 0, 1.0, 0),
      black: m(0x2a2022, 1),
      bloom: m(0xd8405a, 0.8),
      green: m(0x4c7a34, 0.95),
    });
  }
  // A lit window on a wall whose outside is at angle a (0 = +x, toward +z).
  function windowAt(g, cx, cz, r, y, a, w = 2.3, h = 4.4, box = false) {
    const { trim, warm, black, wood, bloom, green } = kit(),
      q = new T.Group();
    q.position.set(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
    q.rotation.y = -a;
    g.add(q);
    add(q, block(1.1, 0.9, w + 2.4, 0.2), trim, 0.35, -h / 2 - 0.5, 0);
    for (const s of [-1, 1]) add(q, block(0.9, h, 0.8, 0.2), trim, 0.3, 0, s * (w / 2 + 0.4));
    add(q, new T.BoxGeometry(0.5, h, w), warm, 0.2, 0, 0);
    if (box) {
      add(q, block(1.6, 1, w + 1.8, 0.2), wood, 1.3, -h / 2 - 1.1, 0);
      for (let k = 0; k < 7; k++)
        add(
          q,
          new T.IcosahedronGeometry(0.42 + rnd(k, 23) * 0.25, 0),
          k % 2 ? bloom : green,
          1.4 + jit(0.8),
          -h / 2 - 0.4 + rnd(k, 24) * 0.4,
          (k / 6 - 0.5) * (w + 1.2),
        );
    }
    add(q, cyl(w / 2, w / 2, 0.5, 12), warm, 0.2, h / 2, 0, 0, 0, Math.PI / 2);
    add(q, new T.TorusGeometry(w / 2 + 0.4, 0.45, 5, 8, Math.PI), trim, 0.35, h / 2, 0, 0, Math.PI / 2, 0).scale.z =
      1.2;
    add(q, new T.BoxGeometry(0.25, h + 1, 0.22), black, 0.52, 0.3, 0);
    add(q, new T.BoxGeometry(0.25, 0.22, w), black, 0.52, 0.4, 0);
  }
  function slateSlab(g, x, z, p, q, u, v, y0, hh) {
    // one slate: p, q its lower corners, u, v its upper ones; a rounded tip and a little lift
    const l = 0.3 + rnd(stoneN++, 3) * 0.4,
      mid = [((p[0] + q[0]) / 2) * 1.02, ((p[1] + q[1]) / 2) * 1.02],
      P = [],
      yb = y0 - 0.1 + l * 0.4,
      yt = y0 + hh * 1.25,
      V = (o, yy, f = 1) => [x + o[0] * f, yy, z + o[1] * f];
    const A = V(p, yb + 0.5),
      B = V(q, yb + 0.5),
      M = V(mid, yb - 0.55),
      C = V(u, yt),
      D = V(v, yt),
      k = 0.93,
      A2 = V(p, yb + 0.2, k),
      B2 = V(q, yb + 0.2, k),
      M2 = V(mid, yb - 0.8, k);
    P.push(
      ...A,
      ...D,
      ...M,
      ...M,
      ...D,
      ...C,
      ...M,
      ...C,
      ...B,
      ...A,
      ...M,
      ...A2,
      ...M,
      ...M2,
      ...A2,
      ...M,
      ...B,
      ...M2,
      ...B,
      ...B2,
      ...M2,
    );
    const f = new T.BufferGeometry();
    f.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    f.computeVertexNormals();
    add(g, f, pick(kit().slate), 0, 0, 0);
  }
  function roof(g, x, z, y, r, h, n, rows) {
    // round: overlapping slate skirts with a bell-shaped flare
    const { slate, gold } = kit(),
      at = (t) => r * (Math.pow(1 - t, 1.22) * 0.93 + 0.07 * Math.pow(1 - t, 5));
    for (let i = 0; i < rows; i++) {
      const a = at(i / rows),
        b = at((i + 1) / rows) * 0.97,
        hh = h / rows,
        m = Math.max(8, Math.round(n * (0.45 + 0.55 * (1 - i / rows))));
      for (let k = 0; k < m; k++) {
        const a0 = ((k + (i % 2) * 0.5 + 0.03) / m) * 6.2832,
          a1 = a0 + (6.2832 / m) * 0.94,
          c = (R, an) => [Math.cos(an) * R, Math.sin(an) * R];
        slateSlab(g, x, z, c(a, a0), c(a, a1), c(b, a1), c(b, a0), y + i * hh, hh);
      }
    }
    add(g, new T.ConeGeometry(r * 0.72, h, 16), slate[2], x, y + h / 2 - 0.4, z);
    add(g, cyl(0.5, 1.1, 2.2, 8), gold, x, y + h + 0.6, z);
    add(g, new T.SphereGeometry(1.35, 10, 8), gold, x, y + h + 2.4, z);
    add(g, cyl(0.08, 0.5, 4.6, 6), gold, x, y + h + 5.6, z);
  }
  // A round tower from y0 up to H. foot: it stands on the ground; head: with a machicolated crown, windows and a roof.
  function tower(g, [x, z, R, H, rh], { y0 = 0, foot = true, head = true, lantern = false } = {}) {
    const { st, mortar, trim } = kit();
    add(g, cyl(R - 0.35, R - 0.1, H - y0, 20), mortar, x, (H + y0) / 2, z);
    if (foot) {
      add(g, cyl(R + 0.7, R + 1.5, 4, 16), pick(st), x, 0.6, z);
      add(g, cyl(R + 0.4, R + 0.7, 1, 16), trim, x, 3, z);
    }
    const from = foot ? 3 : y0,
      rows = Math.max(1, Math.round((H - from) / 3.1)),
      hh = (H - from) / rows,
      n = R < 5.6 ? 10 : 12;
    for (let i = 0; i < rows; i++)
      for (let k = 0; k < n; k++) {
        const a = ((k + (i % 2) * 0.5) / n) * 6.2832 + jit(0.04),
          taper = R - 0.5 - i * 0.03;
        if (Math.cos(a - Math.PI / 4) < -0.62) continue; // never seen from the camera side
        add(
          g,
          block(1.5 + jit(0.5), hh - 0.24, (6.2832 * R) / n - 0.28, 0.4),
          pick(st),
          x + Math.cos(a) * taper,
          from + (i + 0.5) * hh,
          z + Math.sin(a) * taper,
          0,
          -a,
        );
      }
    if (!head) return;
    add(g, cyl(R + 1.6, R - 0.2, 2.6, 18), trim, x, H + 0.4, z);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.2832;
      add(
        g,
        block(1.8, 2.4, 1.5, 0.3),
        st[1],
        x + Math.cos(a) * (R + 0.5),
        H - 1.6,
        z + Math.sin(a) * (R + 0.5),
        0,
        -a,
      );
    }
    add(g, cyl(R + 1.5, R + 1.5, 4.2, 18), st[2], x, H + 3.6, z);
    for (let k = 0; k < 6; k++) {
      const a = ((k + 0.25) / 6) * 6.2832;
      if (Math.cos(a - Math.PI / 4) > -0.5) windowAt(g, x, z, R + 1.4, H + 3.7, a, 1.5, 1.7);
    }
    if (!lantern) {
      roof(g, x, z, H + 5.4, R + 2.9, rh, 22, 11);
      return;
    }
    // The lantern of the keep: an open chamber of gilded ribs round a cradle; its fire is lanternLight.
    const { gold, slate, iron } = kit(),
      y = H + 6;
    add(g, cyl(R + 1.9, R + 1.5, 1, 18), trim, x, y, z);
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * 6.2832,
        cx = Math.cos(a),
        cz = Math.sin(a);
      add(g, cyl(0.5, 0.62, 15, 7), gold, x + cx * R, y + 7.6, z + cz * R);
      add(g, new T.SphereGeometry(0.95, 8, 6), gold, x + cx * R, y + 0.9, z + cz * R);
      const b = a + 0.3927,
        w = 2 * R * Math.sin(0.3927);
      add(
        g,
        new T.TorusGeometry(w * 0.46, 0.34, 5, 10, Math.PI),
        gold,
        x + Math.cos(b) * R * 0.95,
        y + 11.4,
        z + Math.sin(b) * R * 0.95,
        0,
        Math.PI / 2 - b,
        0,
      );
      add(
        g,
        block(0.5, 2.6, w - 0.9, 0.15),
        iron,
        x + Math.cos(b) * R * 0.94,
        y + 1.6,
        z + Math.sin(b) * R * 0.94,
        0,
        -b,
      );
    }
    add(g, cyl(3.4, 1.7, 2.2, 10), gold, x, y + 2.2, z);
    add(g, cyl(R + 2, R + 0.8, 1.8, 18), trim, x, y + 15.6, z);
    add(g, new T.TorusGeometry(R + 1.6, 0.45, 6, 24), gold, x, y + 16.4, z, Math.PI / 2);
    roof(g, x, z, y + 16.4, R + 2.6, H + rh - y - 16.4, 20, 7);
  }
  // A flat wall in running bond. face 'z' looks to +z at plane p and runs along x; face 'x' looks to +x and runs along z.
  function wall(g, face, p, u0, u1, y0, y1, hole = null, row = 3.9, len = 4.8) {
    const { st, mortar } = kit(),
      rows = Math.round((y1 - y0) / row),
      hh = (y1 - y0) / rows;
    for (let i = 0; i < rows; i++)
      for (let u = u0 - (i % 2) * len * 0.5; u < u1 - 0.3;) {
        const w = len * (0.82 + rnd(stoneN++, 8) * 0.36),
          a = Math.max(u, u0),
          b = Math.min(u + w, u1),
          c = (a + b) / 2,
          y = y0 + (i + 0.5) * hh;
        u += w;
        if (b - a < 0.7 || (hole && hole(c, y, (b - a) / 2, hh / 2))) continue;
        const q = 1.6 + jit(0.5);
        if (face === 'z') add(g, block(b - a - 0.22, hh - 0.22, q, 0.4), pick(st), c, y, p - 0.5);
        else add(g, block(q, hh - 0.22, b - a - 0.22, 0.4), pick(st), p - 0.5, y, c);
      }
  }
  function battlement(g, face, p, u0, u1, y) {
    // a corbelled ledge with merlons
    const { st, trim } = kit(),
      L = u1 - u0,
      c = (u0 + u1) / 2,
      put = (w, h, d, u, yy, off, m, b) =>
        face === 'z' ? add(g, block(w, h, d, b), m, u, yy, p + off) : add(g, block(d, h, w, b), m, p + off, yy, u),
      n = Math.round(L / 4),
      k2 = Math.round(L / 2.6);
    for (let i = 0; i < k2; i++) put(1.3, 2, 2, u0 + ((i + 0.5) * L) / k2, y - 1.5, 0.5, st[1], 0.3);
    put(L + 0.8, 1.7, 3.2, c, y + 0.2, 0.6, trim, 0.4);
    put(L, 1.6, 1.3, c, y + 1.7, 1.2, st[2], 0.3);
    for (let i = 0; i < n; i++) {
      put(2.3, 2.7, 1.5, u0 + ((i + 0.5) * L) / n, y + 3.6, 1.2, pick(st), 0.35);
      put(2.6, 0.6, 1.8, u0 + ((i + 0.5) * L) / n, y + 5.1, 1.2, trim, 0.2);
    }
  }
  const glass = (kind, o, r, w, h) => GLASS.push({ kind, o, r, d: [0, -1, 0], w, h }); // o centre, r the way it runs
  function lancet(g, face, p, u, y, w, h) {
    // a tall pointed stained window with a stone frame
    const { trim } = kit(),
      q = new T.Group();
    q.position.set(face === 'z' ? u : p, y, face === 'z' ? p : u);
    q.rotation.y = face === 'z' ? -Math.PI / 2 : 0;
    g.add(q);
    const s0 = h / 2 - w * 0.75;
    add(q, block(1.5, 1, w + 2.6, 0.25), trim, 0.5, -h / 2 - 0.6, 0);
    for (const s of [-1, 1]) {
      add(q, block(1.2, s0 + h / 2, 0.9, 0.2), trim, 0.4, (s0 - h / 2) / 2, s * (w / 2 + 0.4));
      const L = Math.hypot(w / 2 + 0.4, w * 0.75 + 0.5);
      add(
        q,
        block(1.2, L + 0.5, 0.9, 0.2),
        trim,
        0.4,
        s0 + (w * 0.75 + 0.5) / 2,
        s * (w / 4 + 0.2),
        -s * Math.atan2(w / 2 + 0.4, w * 0.75 + 0.5),
      );
    }
    glass(1, face === 'z' ? [u, y, p + 0.35] : [p + 0.35, y, u], face === 'z' ? [1, 0, 0] : [0, 0, -1], w, h);
  }
  function keepModel() {
    const g = new T.Group(),
      { st, mortar, trim, gold, wood, wood2, iron, warm, inner, black, slate, green } = kit();
    tower(g, [...TW_.a.slice(0, 3), CUT, 0], { head: false });
    tower(g, TW_.b, { y0: 26, foot: false });
    add(g, new T.ConeGeometry(3, 7, 14), trim, TW_.b[0], 22.8, TW_.b[1], Math.PI);
    tower(g, TW_.c, { lantern: true });
    tower(g, TW_.d);
    for (const [t, y, a, w, h, b] of [
      ['a', 33, 1.0, 1.8, 3.6, 1],
      ['a', 14, 1.1, 1.6, 3.2],
      ['c', 66, 0.5, 1.8, 3],
      ['c', 43, 0.75, 2, 4, 1],
      ['d', 50, 0.8, 1.7, 3.2],
    ])
      windowAt(g, TW_[t][0], TW_[t][1], TW_[t][2], y, a, w, h, !!b);

    // Gatehouse: piers and a vault, open to -x (the road) and to +z (the great gate).
    const R = 9.4,
      YS = 14.5,
      AX = -1,
      arch = (u, y) => Math.abs(u - AX) < R && y < YS + Math.sqrt(Math.max(0, R * R - u * u));
    add(g, new T.BoxGeometry(FX * 2 - 2, TOP - 24, FZ + 13), mortar, 0, 24 + (TOP - 24) / 2, (FZ - 15) / 2);
    add(g, new T.BoxGeometry(4, 25, 5), mortar, AX + R + 2.4, 12, FZ - 3.5);
    add(g, new T.BoxGeometry(2.4, 25, 3), mortar, AX - R - 1.4, 12, FZ - 2.5);
    add(g, new T.BoxGeometry(2.4, 25, FZ + 13), mortar, FX - 2.4, 12, (FZ - 15) / 2);
    add(g, new T.BoxGeometry(FX * 2 - 2, 25, 3), mortar, 0, 12, -12.5);
    for (let i = 0; i < 14; i++) {
      const t = (Math.PI * (i + 0.5)) / 14,
        u = AX + Math.cos(t) * (R + 2),
        yy = YS + Math.sin(t) * (R + 2);
      add(g, block(2.9, 4.6, 2, 0.2), mortar, u, yy, FZ - 1.6, 0, 0, t - Math.PI / 2);
    } // fills the corners round the arch
    wall(g, 'z', FZ, -FX + 0.4, FX - 0.4, 0, TOP - 2, (u, y) => arch(u, y - 1.6) || Math.abs(u) > FX - 0.2);
    wall(g, 'x', FX, -13.5, FZ - 0.6, 0, TOP - 2, null);
    for (let i = 0; i < 9; i++) {
      const t = (Math.PI * (i + 0.5)) / 9,
        key = i === 4;
      add(
        g,
        block(3.15, key ? 4.6 : 3.2, key ? 3.6 : 2.6, 0.4),
        key ? gold : i % 2 ? trim : st[3],
        AX + Math.cos(t) * (R + 1.2),
        YS + Math.sin(t) * (R + 1.2 + (key ? 0.5 : 0)),
        FZ + 0.6,
        0,
        0,
        t - Math.PI / 2,
      );
    }
    add(g, new T.TorusGeometry(R + 3.1, 0.55, 6, 22, Math.PI), trim, AX, YS, FZ + 0.9);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++)
        add(g, block(3, 3.5, 3, 0.4), i % 2 ? st[3] : trim, AX + s * (R + 1.2), 0.6 + i * 3.6, FZ + 0.4);
      add(g, block(3.8, 1.2, 3.6, 0.3), trim, AX + s * (R + 1.2), YS - 0.2, FZ + 0.6);
    }
    // Inside: firelight on the far wall, ribs, hanging lamps, a fallen shadow of the raised portcullis.
    add(g, new T.PlaneGeometry(26, 24), inner, 0, 12, -10.9);
    add(g, new T.PlaneGeometry(22, 24), inner, FX - 3.7, 12, 0, 0, -Math.PI / 2);
    for (const z of [2, -5])
      for (let i = 0; i < 7; i++) {
        const t = (Math.PI * (i + 0.5)) / 7;
        add(
          g,
          block(4.2, 1.6, 1.4, 0.3),
          trim,
          AX + Math.cos(t) * (R + 0.6),
          YS + Math.sin(t) * (R + 0.6),
          z,
          0,
          0,
          t - Math.PI / 2,
        );
      }
    add(g, cyl(0.12, 0.12, 5, 4), iron, 0, 20, 2);
    add(g, new T.TorusGeometry(2.6, 0.3, 5, 14), iron, 0, 17.4, 2, Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.283;
      add(g, new T.OctahedronGeometry(0.6), warm, Math.cos(a) * 2.6, 18.2, 2 + Math.sin(a) * 2.6).scale.y = 1.5;
    }
    for (let i = -3; i <= 3; i++) {
      add(g, block(0.5, 4.6, 0.6, 0.15), iron, AX + i * 2.4, 21.6 - Math.abs(i) * 0.8, FZ - 1.4);
      add(g, new T.ConeGeometry(0.5, 1.2, 4), iron, AX + i * 2.4, 18.8 - Math.abs(i) * 0.8, FZ - 1.4, Math.PI);
    }
    for (const s of [-1, 1]) {
      // the great doors stand open against the piers
      const q = new T.Group();
      q.position.set(AX + s * (R - 0.2), 0, FZ + 1.6);
      q.rotation.y = s > 0 ? -0.62 : Math.PI + 0.62;
      g.add(q);
      for (let i = 0; i < 3; i++)
        add(q, block(2.1, 15.4 - i * 0.9, 0.9, 0.25), i % 2 ? wood : wood2, 1.1 + i * 2.15, 7.2 - i * 0.4, 0);
      for (const y of [3.2, 10.6]) add(q, block(6.4, 0.8, 1.4, 0.2), iron, 3.3, y, 0);
      add(q, new T.TorusGeometry(0.8, 0.2, 5, 10), gold, 5.4, 6.8, 0.8);
      add(g, cyl(0.25, 0.4, 3, 5), iron, AX + s * 12, 12.4, FZ + 2, 0.35);
      add(g, new T.IcosahedronGeometry(1.05, 0), warm, AX + s * 12, 14.8, FZ + 2.8).scale.set(0.8, 1.5, 0.8); // torches
    }
    // The golden sun over the gate, the parapet, the side with its three windows and buttresses.
    add(g, cyl(2.7, 2.7, 1, 20), gold, AX, 29.2, FZ + 0.9, Math.PI / 2);
    add(g, cyl(1.7, 1.7, 1.2, 16), W.mat(0xc83a3a, 0.5), AX, 29.2, FZ + 1.1, Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283;
      add(
        g,
        new T.ConeGeometry(0.6, i % 2 ? 2 : 1.3, 4),
        gold,
        AX + Math.cos(a) * 3.5,
        29.2 + Math.sin(a) * 3.5,
        FZ + 0.7,
        0,
        0,
        a - Math.PI / 2,
      );
    }
    battlement(g, 'z', FZ, -13, 9.6, TOP);
    battlement(g, 'x', FX, -6.4, 7.6, TOP);
    for (const z of [-1.8, 4.2]) lancet(g, 'x', FX + 0.3, z, 17, 3.7, 15);
    for (const z of [-4.9, 1.2, 7.2]) {
      add(g, block(3, 24, 1.7, 0.4), st[0], FX + 1, 12, z);
      add(g, block(4.6, 11, 2, 0.4), st[3], FX + 1.4, 5, z);
      add(g, block(3.4, 1.4, 2, 0.3), trim, FX + 1, 24.6, z, 0, 0, -0.3);
    }
    // The hall over the gate: a gabled storey with the rose window, slates, dormers and a chimney.
    const HX = 9,
      HZ = 4.6,
      HT = 47,
      PK = 60;
    add(g, new T.BoxGeometry(HX * 2 - 1, HT - TOP, 16), mortar, 0, (HT + TOP) / 2, HZ - 8.6);
    const tri = new T.Shape();
    tri.moveTo(-HX + 0.5, 0);
    tri.lineTo(HX - 0.5, 0);
    tri.lineTo(0, PK - HT);
    add(g, new T.ExtrudeGeometry(tri, { depth: 15, bevelEnabled: false }), mortar, 0, HT, HZ - 15.6);
    const rose = (u, y) => Math.hypot(u, y - 46.4) < 5.6;
    wall(g, 'z', HZ, -HX, HX, TOP, HT, (u, y) => rose(u, y), 3.25, 4);
    wall(
      g,
      'z',
      HZ,
      -HX,
      HX,
      HT,
      PK,
      (u, y, w, h) => rose(u, y) || Math.abs(u) + w * 0.6 > ((PK - y) / (PK - HT)) * HX,
      3.25,
      3,
    );
    wall(g, 'x', HX, HZ - 14, HZ - 0.4, TOP, HT, null, 3.25, 4);
    add(g, new T.TorusGeometry(5.1, 0.8, 8, 28), trim, 0, 46.4, HZ + 0.5);
    add(g, new T.TorusGeometry(6, 0.4, 6, 28), st[3], 0, 46.4, HZ + 0.5);
    glass(0, [0, 46.4, HZ + 0.45], [1, 0, 0], 9.8, 9.8);
    for (const z of [-7.6, -3.6, 0.8]) lancet(g, 'x', HX + 0.3, z, 41, 2.3, 8);
    for (const s of [-1, 1]) {
      // slopes: rows of slates from the eaves to the ridge, and a stone verge on the gable
      const sl = Math.atan2(PK - HT, HX),
        rows = 8,
        L = Math.hypot(PK - HT, HX) + 1.6;
      add(
        g,
        new T.BoxGeometry(L, 0.6, 17),
        slate[2],
        s * (HX / 2 + 0.55),
        (PK + HT) / 2 - 0.2,
        HZ - 7.8,
        0,
        0,
        -s * sl,
      );
      if (s > 0)
        for (let i = 0; i < rows; i++)
          for (let k = 0; k < 9; k++) {
            const t = (i + 0.35) / rows;
            add(
              g,
              block(L / rows + 0.6, 0.55, 1.78, 0.2),
              pick(slate),
              s * (HX + 1.1) * (1 - t) + 0.25,
              HT - 0.9 + (PK - HT + 1.4) * t + 0.4,
              HZ - 15.6 + (k + 0.5 + (i % 2) * 0.35) * 1.86,
              0,
              0,
              -s * (sl - 0.1),
            );
          }
      add(g, block(L + 0.6, 1.5, 1.8, 0.35), trim, s * (HX / 2 + 0.4), (PK + HT) / 2 + 0.3, HZ + 0.5, 0, 0, -s * sl);
      add(g, block(2, 2.6, 2.2, 0.4), trim, s * (HX + 0.9), HT + 0.2, HZ + 0.5);
    }
    add(g, block(1.4, 1.2, 16.6, 0.3), gold, 0.2, PK + 0.7, HZ - 7.6);
    add(g, new T.SphereGeometry(1.1, 10, 8), gold, 0, PK + 2.6, HZ + 0.6);
    add(g, new T.ConeGeometry(0.5, 4, 6), gold, 0, PK + 5.2, HZ + 0.6);
    add(g, block(4, 5, 5, 0.3), st[1], 6.8, 52.4, -1.6);
    add(g, new T.ConeGeometry(4, 3.8, 4), slate[1], 6.6, 56.6, -1.6, 0, Math.PI / 4);
    windowAt(g, 8.8, -1.6, 0, 52.6, 0, 1.8, 2.4); // dormer
    add(g, block(4, 16, 4, 0.5), pick(st), -5, 59, -5.4);
    add(g, block(5, 1.6, 5, 0.4), trim, -5, 67, -5.4);
    for (const s of [-1, 1]) add(g, cyl(0.8, 0.9, 2, 7), W.mat(0xb0623c, 0.9), -5 + s, 68.6, -5.4);
    // A covered bridge from tower a to the hall; a timber gallery round the great tower.
    {
      const [x0, z0] = [-13.6, 8.6],
        [x1, z1] = [-8, 1.6],
        q = new T.Group(),
        L = Math.hypot(x1 - x0, z1 - z0) + 1;
      q.position.set((x0 + x1) / 2, 37, (z0 + z1) / 2);
      q.rotation.y = Math.atan2(-(z1 - z0), x1 - x0);
      g.add(q);
      add(q, block(L, 1.6, 5, 0.4), trim, 0, 0, 0);
      for (const s of [-1, 1]) {
        add(q, block(L, 1.8, 0.6, 0.15), wood2, 0, 1.7, s * 2.2);
        for (let i = 0; i < 4; i++) add(q, block(0.7, 5, 0.7, 0.15), wood, (i / 3 - 0.5) * (L - 1.2), 3, s * 2);
        for (let r = 0; r < 3; r++)
          for (let i = 0; i < 5; i++)
            add(
              q,
              block(L / 5 - 0.1, 0.5, 1.6, 0.15),
              pick(slate),
              ((i - 2) * L) / 5,
              5.9 + r * 0.95,
              s * (2.9 - r * 1.05),
              s * 0.68,
            );
      }
      add(q, block(L, 0.6, 0.8, 0.2), gold, 0, 8.7, 0);
      add(q, new T.OctahedronGeometry(0.75), warm, 0, 4.2, 0);
    }
    {
      const [x, z, R0] = TW_.c,
        y = 58;
      add(g, cyl(R0 + 3, R0 + 3, 0.8, 20), wood2, x, y, z);
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * 6.2832;
        if (Math.cos(a - Math.PI / 4) < -0.55) continue;
        const cx = Math.cos(a),
          cz = Math.sin(a);
        add(g, block(4.2, 0.8, 0.7, 0.15), wood, x + cx * (R0 + 1), y - 1.9, z + cz * (R0 + 1), 0, -a, 0.75);
        add(g, block(0.6, 3.6, 0.6, 0.1), wood, x + cx * (R0 + 2.7), y + 2, z + cz * (R0 + 2.7));
        add(g, block(0.5, 0.6, 4, 0.1), wood2, x + cx * (R0 + 2.7), y + 3.6, z + cz * (R0 + 2.7), 0, -a);
      }
      windowAt(g, x, z, R0, y + 5.6, 0.8, 2.6, 5);
    }
    {
      const [x, z, , H, rh] = TW_.c,
        y0 = H + rh + 9;
      add(g, cyl(0.35, 0.5, 20, 6), wood, x, y0 + 8, z);
      add(g, new T.SphereGeometry(1.1, 8, 6), gold, x, y0 + 18.4, z);
    }
    // Forecourt: the road's paving runs in under the vault and fans out before the great gate.
    for (let r = 0; r < 7; r++)
      for (let k = 0; k < 6; k++) {
        const z = -11 + r * 5.2,
          x = -21 + k * 5.3 + (r % 2) * 1.6;
        if (Math.hypot(x, z) > 22.5 || (x < -12 && Math.abs(z) > 8) || z > 19.5) continue;
        add(
          g,
          block(4.9 + rnd(r * 6 + k, 20) * 0.5, 1.3, 4.7 + rnd(r * 6 + k, 21) * 0.5, 0.35),
          (r + k) % 3 ? pick(st) : trim,
          x,
          -1.55 + rnd(r * 6 + k, 22) * 0.25,
          z,
          0,
          jit(0.12),
        );
      }
    for (const [x, z] of [
      [13.4, 17.4],
      [-9.6, 21],
    ]) {
      add(g, block(3.4, 4, 3.4, 0.5), trim, x, 1, z);
      add(g, cyl(1.9, 1.2, 1.6, 9), iron, x, 3.8, z);
      add(g, new T.IcosahedronGeometry(1.3, 0), warm, x, 5.2, z).scale.y = 1.5;
    } // fire bowls
    for (const s of [-1, 1]) {
      add(g, block(2.6, 7, 2.6, 0.5), trim, -19.5, 2.4, s * 9.6);
      add(g, new T.OctahedronGeometry(1.2), warm, -19.5, 7.6, s * 9.6).scale.y = 1.4;
    }
    for (let i = 0; i < 2; i++) {
      add(g, cyl(1.5, 1.35, 3.6, 9), wood, -14.5 - i * 3.6, 1.2, 20.5 - i * 1.4);
      add(g, cyl(1.58, 1.58, 0.5, 9), iron, -14.5 - i * 3.6, 2, 20.5 - i * 1.4);
    }
    // Cloth: long banners beside the gate and down the towers, a pennant on every roof, the giant flag on the great tower.
    const hang = (cx, cz, r, a, y, w, h, ph, k = 0) => {
      const q = [cx + Math.cos(a) * (r + 0.9), y, cz + Math.sin(a) * (r + 0.9)],
        t = [-Math.sin(a), 0, Math.cos(a)];
      if (k !== 3) add(g, cyl(0.28, 0.28, w + 1.6, 6), gold, q[0], y + 0.2, q[2]).rotation.set(Math.PI / 2, 0, a);
      KW.push({
        o: [q[0] + (t[0] * w) / 2, y, q[2] + (t[2] * w) / 2],
        r: [-t[0], 0, -t[2]],
        d: [0, -1, 0],
        w,
        h,
        k,
        ph,
      });
    };
    const on = (t, a, y, w, h, ph, k) => hang(TW_[t][0], TW_[t][1], TW_[t][2] + 0.2, a, y, w, h, ph, k);
    on('a', 0.75, 30, 5, 14, 0.3);
    on('c', 0.95, 56, 5.4, 15, 1.9);
    on('c', 0.1, 56, 5.4, 15, 3.4);
    on('a', 1.5, 39, 4.6, 22, 5.1, 3);
    on('c', 0.5, 56, 4.4, 25, 2.6, 3);
    on('d', 0.7, 53, 4, 12, 4.2, 3); // golden, unrolled only after a victory
    const top = (t) => [TW_[t][0], TW_[t][3] + TW_[t][4] + 12.6, TW_[t][1]],
      fly = [0.86, 0, -0.5],
      c = TW_.c;
    KW.push(
      { o: top('a'), r: fly, d: [0, -1, 0], w: 8, h: 3.6, k: 1.2, ph: 2.2 },
      { o: top('b'), r: fly, d: [0, -1, 0], w: 8.5, h: 3.8, k: 1, ph: 4.4 },
      { o: [c[0], c[3] + c[4] + 26.6, c[1]], r: fly, d: [0, -1, 0], w: 24, h: 13.5, k: 2, ph: 0 },
    );
    return bake(g);
  }
  function towerTop() {
    const g = new T.Group(),
      t = TW_.a;
    tower(g, t, { y0: CUT, foot: false });
    g.traverse((o) => {
      if (o.parent === g) {
        o.position.x -= t[0];
        o.position.z -= t[1];
        o.position.y -= CUT;
      }
    });
    return bake(g);
  } // origin at the break
  function rubbleModel() {
    // what is left when the tower beside the gate has come down, and the patching done before that
    const g = new T.Group(),
      { st, slate, wood, black } = kit(),
      [x, z, R] = TW_.a;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 6.283,
        h = 1 + rnd(k, 41) * 6.5;
      add(
        g,
        block(1.8, h, 2.1, 0.4),
        pick(st),
        x + Math.cos(a) * (R - 0.7),
        CUT + h / 2 - 0.4,
        z + Math.sin(a) * (R - 0.7),
        jit(0.2),
        -a,
        jit(0.2),
      );
    }
    add(g, cyl(R - 1.4, R - 1.4, 1, 14), black, x, CUT + 0.2, z);
    for (let k = 0; k < 6; k++)
      add(g, block(0.9, 9 + rnd(k, 42) * 7, 0.9, 0.2), wood, x + jit(6), CUT + 3, z + jit(6), jit(1.6), k, jit(1.6));
    for (let k = 0; k < 26; k++) {
      const s = 1.4 + rnd(k, 43) * 2.6;
      add(
        g,
        k % 4 ? block(s, s * 0.8, s * 1.1, 0.4) : block(3, 0.6, 2.2, 0.2),
        k % 4 ? pick(st) : pick(slate),
        -22 + rnd(k, 46) * 13,
        -0.6 + rnd(k, 45) * 2.4 * (1 - rnd(k, 44)),
        18 + rnd(k, 44) * 7,
        k,
        k * 1.7,
        k * 0.6,
      );
    }
    return bake(g);
  }
  function scaffoldModel() {
    // half the lives are gone: props, planks and boarded holes
    const g = new T.Group(),
      { wood, wood2, black } = kit(),
      [x, z, R] = TW_.c;
    const P = [];
    for (let k = 0; k < 5; k++) {
      const a = -0.75 + k * 0.5;
      P.push([x + Math.cos(a) * (R + 3), z + Math.sin(a) * (R + 3), a]);
      add(g, cyl(0.35, 0.4, 54, 5), wood, P[k][0], 26, P[k][1]);
    }
    for (const y of [9, 19.5, 30, 40.5, 51])
      for (let k = 0; k < 4; k++) {
        const [a, b] = [P[k], P[k + 1]],
          m = add(
            g,
            block(Math.hypot(b[0] - a[0], b[1] - a[1]) + 1, 0.6, 2.6, 0.15),
            k % 2 ? wood : wood2,
            (a[0] + b[0]) / 2,
            y,
            (a[1] + b[1]) / 2,
          );
        m.rotation.y = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
        if (y < 45)
          add(
            g,
            cyl(0.22, 0.22, 12, 4),
            wood,
            (a[0] + b[0]) / 2,
            y + 5.3,
            (a[1] + b[1]) / 2,
            (k % 2 ? 1 : -1) * 0.4,
            m.rotation.y,
            0.35,
          );
      }
    for (const [u, y, r] of [
      [10.6, 22, 2],
      [6, 40, 1.8],
    ]) {
      add(g, new T.DodecahedronGeometry(r), black, u, y, y > 34 ? 4.6 : FZ, 0, 0, u).scale.z = 0.5;
      for (let i = 0; i < 3; i++)
        add(
          g,
          block(r * 2.6, 0.8, 0.5, 0.15),
          i % 2 ? wood : wood2,
          u,
          y - r * 0.6 + i * r * 0.6,
          (y > 34 ? 4.6 : FZ) + 1.2,
          0,
          0,
          jit(0.5),
        );
    }
    return bake(g);
  }
  // The garden along the side wall and before the towers, one planting for each season.
  function gardenModel(season) {
    const g = new T.Group(),
      { trim } = kit(),
      m = (c, gl = 0) => W.mat(c, 0.85, 0, gl, gl ? 0 : 1),
      ball = (r) => new T.IcosahedronGeometry(r, 1),
      leaf = [m(0x3c5a44), m(0x6ea03a), m(0x4c8a30), m(0x8a6a2c)][season];
    const beds = [
      [19.2, -8, 4.6, 10],
      [19.2, 2.6, 4.6, 8],
      [-22.5, 18.4, 4, 5],
      [15.5, 21.6, 7, 3.4],
    ];
    beds.forEach(([x, z, w, d], b) => {
      add(g, block(w, 1.6, d, 0.4), trim, x, -0.2, z).userData.stays = true;
      add(g, block(w - 1.2, 1.3, d - 1.2, 0.3), m(0x4a3426), x, 0.35, z).userData.stays = true;
      const n = Math.round((w * d) / 2.7);
      for (let i = 0; i < n; i++) {
        const px = x + (rnd(i + b * 40, 51) - 0.5) * (w - 1.8),
          pz = z + (rnd(i + b * 40, 52) - 0.5) * (d - 1.8),
          k = i % 4;
        if (season === 0) {
          if (i % 3 === 0) add(g, ball(1 + rnd(i, 53) * 0.5), leaf, px, 1.5, pz);
          if (i % 4 === 1) add(g, ball(0.34), m(0xd83a3a, 0.6), px, 2.2, pz);
        } else if (season === 1) {
          add(g, cyl(0.12, 0.16, 2.2, 4), leaf, px, 1.8, pz);
          add(
            g,
            new T.ConeGeometry(0.62, 1.3, 5),
            m([0xff7aa8, 0xffd84a, 0xf4f0ff, 0xe84a6a][k]),
            px,
            3.2,
            pz,
            Math.PI,
          );
        } else if (season === 2) {
          if (k < 2) {
            add(g, cyl(0.14, 0.2, 4.4, 4), leaf, px, 2.8, pz);
            add(g, cyl(1.05, 1.05, 0.25, 9), m(0xffc020, 0.15), px + 0.3, 5.2, pz + 0.3, 1.0, 0.78, 0);
            add(g, cyl(0.45, 0.45, 0.34, 7), m(0x5a3418), px + 0.38, 5.28, pz + 0.38, 1.0, 0.78, 0);
          } else add(g, new T.ConeGeometry(0.5, 2.6, 5), m(0x8a62d8), px, 2.2, pz);
        } else if (i % 2) {
          const s = 0.9 + rnd(i, 54) * 0.7,
            q = add(g, new T.SphereGeometry(s, 9, 6), m(0xf07a1c, 0.05), px, 1.4, pz);
          q.scale.y = 0.78;
          add(g, cyl(0.14, 0.2, 0.7, 4), m(0x55702c), px, 1.4 + s * 0.85, pz);
        } else add(g, ball(0.8), m([0xd8481c, 0xe8a024][k >> 1]), px, 1.5, pz);
      }
    });
    // One small tree at the corner.
    const tx = 21,
      tz = 14.6;
    add(g, cyl(0.6, 0.9, 7, 6), m(0x6a4a34), tx, 3, tz).userData.stays = true;
    if (season === 0) {
      for (let i = 0; i < 4; i++) add(g, new T.ConeGeometry(4.4 - i * 0.95, 5, 9), leaf, tx, 5 + i * 3.1, tz, 0, i);
      for (let i = 0; i < 26; i++) {
        const t = i / 26,
          a = i * 2.4,
          r = 4.3 * (1 - t) + 0.4;
        add(
          g,
          new T.SphereGeometry(0.42, 6, 5),
          W.mat([0xff5040, 0xffc040, 0x58b0ff, 0x70ff80][i % 4], 0.4, 0, 2.4, 0),
          tx + Math.cos(a) * r,
          3.4 + t * 12.6,
          tz + Math.sin(a) * r,
        );
      }
      add(g, new T.OctahedronGeometry(1.2), W.mat(0xffd860, 0.3, 0, 2.6, 0), tx, 18, tz);
      const w = m(0xeef4ff),
        sx = -10,
        sz = 22.6;
      add(g, ball(1.9), w, sx, 1.2, sz);
      add(g, ball(1.35), w, sx, 3.7, sz);
      add(g, ball(0.95), w, sx, 5.6, sz);
      add(g, new T.ConeGeometry(0.22, 1.2, 5), m(0xf08020), sx + 0.9, 5.6, sz + 0.7, 0, 0, -1.4);
      add(g, cyl(0.8, 0.8, 1.3, 8), m(0x2a2430), sx, 6.9, sz);
      add(g, cyl(1.3, 1.3, 0.25, 8), m(0x2a2430), sx, 6.3, sz);
    } else {
      const cs = [null, [0xffa8c4, 0xffc4d8, 0xff90b4], [0x4c8a30, 0x5e9c38, 0x427a2a], [0xe0701c, 0xf0a028, 0xc84a1c]][
        season
      ];
      for (let i = 0; i < 9; i++)
        add(
          g,
          ball(2.2 + rnd(i, 55) * 0.9),
          m(cs[i % 3]),
          tx + (rnd(i, 56) - 0.5) * 5,
          8 + rnd(i, 57) * 4.4,
          tz + (rnd(i, 58) - 0.5) * 5,
        );
    }
    // Winter: a garland of small lights on the parapet and down the gable.
    if (season === 0) {
      const bulb = (x, y, z, i) =>
        add(
          g,
          new T.SphereGeometry(0.36, 6, 5),
          W.mat([0xffc060, 0xff6048, 0xffc060, 0x68c0ff][i % 4], 0.4, 0, 2.6, 0),
          x,
          y,
          z,
        );
      for (let i = 0; i < 24; i++) {
        const t = (i / 23) * 4;
        bulb(-12 + (i / 23) * 21, TOP - 0.6 - 1.7 * Math.sin((t % 1) * Math.PI), FZ + 2.4, i);
      }
      for (const s of [-1, 1]) for (let i = 1; i < 9; i++) bulb(s * (9.6 - i * 1.07), 46.6 + i * 1.55, 6.1, i);
      for (let i = 0; i < 16; i++)
        bulb(FX + 2.2, TOP - 0.6 - 1.5 * Math.sin((((i / 15) * 3) % 1) * Math.PI), -6 + i * 0.8, i);
    }
    return bakePieces(g);
  }
  function glassGeo() {
    const P = [],
      N = [],
      Q = [],
      n = 1;
    for (const b of GLASS) {
      const no = new T.Vector3(...b.r).cross(new T.Vector3(...b.d)).normalize();
      if (no.x + no.z < 0) no.negate();
      for (const [u, v] of [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        for (let i = 0; i < 3; i++) P.push(b.o[i] + (b.r[i] * u * b.w) / 2 + (b.d[i] * v * b.h) / 2);
        N.push(no.x, no.y, no.z);
        Q.push(u, -v, b.kind, b.h / b.w);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
    g.setAttribute('aQ', new T.Float32BufferAttribute(Q, 4));
    return g;
  }
  function glassMat() {
    // panes between dark leads, lit from inside; a sun rose (kind 0) or a pointed window (kind 1)
    return W.patch(new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.25 }), {
      key: 'lm-glass',
      uniforms: uKeep,
      vertPars: 'attribute vec4 aQ; varying vec4 vQ;',
      vert: 'vQ = aQ;',
      fragPars: `varying vec4 vQ; uniform float uDmg, uWin, uFallen; vec3 pane;`,
      frag: `{ vec2 p = vQ.xy; float lead = 1., id, far = 0.; vec3 avg = vec3(0.);
        if (vQ.z < .5) { float r = length(p), a = atan(p.y, p.x) / 6.28318; if (r > 1.) discard;
          float ring = r < .24 ? 0. : r < .62 ? 1. : 2., n = ring < .5 ? 1. : 8., s = a * n + (ring > 1.5 ? .5 : 0.); id = ring * 7. + mod(floor(s), n);
          float e = min(min(abs(r - .24), abs(r - .62)), 1. - r); if (ring > .5) e = min(e, (.5 - abs(fract(s) - .5)) / n * 6.28 * r); float w = fwidth(r); far = smoothstep(.05, .16, w); lead = smoothstep(.02 - w, .05 + w, e); avg = mix(vec3(1., .55, .14), vec3(.55, .20, .52), smoothstep(.1, .7, r));
          pane = ring < .5 ? vec3(1., .62, .12) : ring < 1.5 ? mix(vec3(.08, .28, 1.), vec3(.95, .08, .10), mod(floor(s), 2.)) : mix(vec3(1., .50, .08), vec3(.42, .12, .85), mod(floor(s), 2.)); }
        else { float x = abs(p.x), y = (p.y * .5 + .5) * vQ.w, top = vQ.w - .75; if (y > top && x > 1. - pow((y - top) / .75, 1.25)) discard;
          vec2 q = vec2(p.x * .8 + y * .8, p.x * .8 - y * .8), c = abs(fract(q) - .5), w2 = fwidth(q); float w = max(w2.x, w2.y); far = smoothstep(.10, .30, w); // wide diamonds in two alternating hues
          id = w3hash(floor(q) + 3.); float even = mod(floor(q.x) + floor(q.y), 2.), up = clamp(y / vQ.w, 0., 1.); lead = smoothstep(.46 + w, .40 - w, max(c.x, c.y)) * smoothstep(.97, .88, x);
          pane = mix(mix(vec3(.08, .24, .95), vec3(.42, .10, .80), up), mix(vec3(1., .20, .07), vec3(1., .58, .12), up), even); avg = mix(vec3(.38, .20, .62), vec3(.85, .42, .28), up); }
        pane = mix(pane * lead, avg * .8, far); // far away a window is one soft colour
        float broken = step(w3hash(vec2(id * 17., 5.)), uDmg * .45); pane *= 1. - broken * (1. - .5 * far); diffuseColor.rgb = pane * .3 + .02; }`,
      emissive:
        'totalEmissiveRadiance += pane * (1.15 + .12 * sin(uTime * 2.1 + vW3P.y) + 1.1 * uWin) * (1. - .92 * uFallen);',
    });
  }
  // Guards and townsfolk, about 7 units tall, facing +x. Tinted per person.
  function folkModel(guard) {
    const g = new T.Group(),
      skin = W.mat(0xf0c0a0, 0.8),
      dark = W.mat(0x4a3428, 0.9),
      coat = W.mat(0xffffff, 0.85, 0, 0, 0),
      steel = W.mat(0xb8c4d4, 0.3, 0.7);
    for (const s of [-1, 1]) add(g, cyl(0.42, 0.5, 2, 5), dark, 0, 1, s * 0.55);
    add(g, cyl(0.8, 1.35, 3, 8), coat, 0, 3.2, 0);
    add(g, new T.SphereGeometry(1.15, 9, 7), skin, 0.1, 5.6, 0);
    for (const s of [-1, 1])
      add(g, cyl(0.35, 0.35, 2.2, 5), coat, 0.3, 3.6, s * 1.25, 0, 0, s > 0 && guard ? 0.9 : 0.3);
    if (guard) {
      add(g, new T.SphereGeometry(1.3, 9, 5, 0, 6.283, 0, 1.6), steel, 0, 5.9, 0);
      add(g, new T.ConeGeometry(0.3, 1.2, 5), kit().gold, 0, 7.6, 0);
      add(g, cyl(0.16, 0.16, 9.4, 5), dark, 1.3, 4.7, 1.5);
      add(g, new T.ConeGeometry(0.5, 1.7, 4), steel, 1.3, 10, 1.5);
      add(g, block(0.4, 2.8, 2.2, 0.2), kit().bloom, 1, 3.3, -1.5);
    } else {
      add(g, new T.ConeGeometry(1.25, 1.6, 8), dark, 0, 6.9, 0);
      add(g, new T.SphereGeometry(0.7, 6, 5), W.mat(0xc89a5a, 0.9), 0.9, 3.1, 0.9);
    }
    return bake(g);
  }
  function ivyModel(where) {
    const g = new T.Group();
    if (where === 'keep') {
      ivy(g, -18, 11, 4.9, 1.0, 1, 30, 7, 7);
      ivy(g, 8.5, -12.5, 7.3, 0.2, 1, 34, 6, 8);
      ivy(g, FX + 0.3, 0, 0, 9.3, 1, 19, 4, 3);
      ivy(g, FX + 0.4, 0, 0, -8, 33, -14, 4, 4);
    } else {
      ivy(g, GX + 6.1, 0, 0, 17.4, 31, -21, 5, 7);
      ivy(g, GX + 6.1, 0, 0, -18.5, 33, -13, 4, 5);
      ivy(g, GX + 6, 0, 0, 8, 45, -9, 3, 4);
    }
    return bake(g);
  }
  function clothGeo(list) {
    const P = [],
      N = [],
      UV = [],
      C = [],
      nx = 18,
      ny = 10;
    for (const b of list) {
      const n = new T.Vector3(...b.r).cross(new T.Vector3(...b.d)).normalize();
      if (n.x + n.z < 0) n.negate();
      const at = (i, j) => {
        const u = i / nx,
          v = j / ny;
        P.push(
          b.o[0] + b.r[0] * u * b.w + b.d[0] * v * b.h,
          b.o[1] + b.r[1] * u * b.w + b.d[1] * v * b.h,
          b.o[2] + b.r[2] * u * b.w + b.d[2] * v * b.h,
        );
        N.push(n.x, n.y, n.z);
        UV.push(u, v);
        C.push(b.k, b.ph, b.h);
      };
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          at(i, j);
          at(i + 1, j);
          at(i, j + 1);
          at(i + 1, j);
          at(i + 1, j + 1);
          at(i, j + 1);
        }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
    g.setAttribute('aUV', new T.Float32BufferAttribute(UV, 2));
    g.setAttribute('aCloth', new T.Float32BufferAttribute(C, 3));
    return g;
  }
  function clothMat() {
    // kind 0 and 3 hang from the top edge (3 is golden, for a victory), 1 and 2 fly from the left edge
    return W.patch(new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.75 }), {
      key: 'lm-cloth',
      uniforms: uKeep,
      vertPars: 'attribute vec2 aUV; attribute vec3 aCloth; varying vec4 vCl; varying float vFold; uniform float uWin;',
      vert: `vCl = vec4(aUV, aCloth.x, aCloth.y); float hung = step(aCloth.x, .5) + step(2.5, aCloth.x), free = hung > .5 ? aUV.y : aUV.x, w = .55 + uWind * 1.8;
        float ph = uTime * (hung > .5 ? 1.7 : aCloth.x > 1.5 ? 2.9 : 4.2) * (.8 + uWind) + aCloth.y - free * 5.5 + aUV.x * (hung > .5 ? 1.4 : aUV.y * .9) ;
        float a = sin(ph) * free * w; vFold = cos(ph) * free * w;
        transformed += normal * a * (hung > .5 ? 1. : aCloth.x > 1.5 ? 2.6 : 1.5); if (aCloth.x > 2.5) transformed.y += aUV.y * aCloth.z * (1. - uWin); if (hung < .5) transformed.y += (sin(ph * .7 + 1.) * .8 - 1.2 * (1. - uWind)) * free * free;`,
      fragPars: 'varying vec4 vCl; varying float vFold; uniform float uDmg, uHurt, uWin, uFallen, uFell;',
      frag: `{ vec2 u = vCl.xy; bool gala = vCl.z > 2.5, hung = vCl.z < .5 || gala; if (gala && uWin < .02 || uFell > .5 && vCl.z > 1.1 && vCl.z < 1.4) discard;
        if (hung) { if (u.y > .86 + .14 * abs(u.x * 2. - 1.)) discard; }
        else if (vCl.z < 1.5) { if (abs(u.y - .5) > .5 * (1. - u.x)) discard; }
        else if (u.x > .8 + .2 * abs(u.y * 2. - 1.)) discard;
        float rag = max(uDmg * .5, uFallen * .72); if (rag > .01 && !gala && (hung ? u.y : u.x) > .35 - .25 * uFallen && w3noise(u * vec2(7., 9.) + vCl.w * 9.) < rag) discard;
        vec3 red = vec3(.5, .018, .035), gold = vec3(.95, .52, .09), c = red;
        vec2 e; float edge;
        if (hung) { e = (u - vec2(.5, .36)) * vec2(1., 2.9); edge = min(min(u.x, 1. - u.x) * 1., u.y * 2.9); }
        else { e = (u - vec2(.38, .5)) * vec2(1.62, 1.) * 1.1; edge = vCl.z > 1.5 ? min(min(u.x + .1, 1.), min(u.y, 1. - u.y)) : 1.; }
        float r = length(e), an = atan(e.y, e.x), ray = .23 + .09 * smoothstep(-.2, .3, cos(an * 8.));
        if (hung || vCl.z > 1.5) { c = mix(c, gold, 1. - smoothstep(ray, ray + .04, r)); c = mix(c, red * 1.2, (1. - smoothstep(.17, .2, r)) * smoothstep(.1, .13, r)); }
        else c = mix(c, gold, step(u.x, .16));
        if (hung) c = mix(c, gold, step(.66, u.y) * step(fract(u.y * 7. - abs(u.x - .5) * 2.), .4) * step(u.y, .82));
        c = mix(gold, c, smoothstep(.07, .1, edge));
        if (gala) c = mix(vec3(.52, .02, .05), vec3(.95, .50, .07), smoothstep(.35, .3, abs(c.g / max(c.r, .01) - .04))); diffuseColor.rgb = c * (1. + .42 * vFold) * (1. - .8 * uFallen); }`,
      emissive: 'totalEmissiveRadiance += diffuseColor.rgb * .14 + vec3(.8, .05, .03) * uHurt;',
    });
  }
  // Puffs. kind 0: hearth smoke, 1: damage smoke, 2: flames. Origins are local to the keep.
  function keepSmoke() {
    const O = [],
      P = [];
    const src = (x, y, z, n, kind, size, sp) => {
      for (let i = 0; i < n; i++) {
        O.push(x, y, z);
        P.push((i + rnd(i, 30 + kind) * 0.5) / n, kind, size, sp);
      }
    };
    src(-5, 69, -5.4, 10, 0, 9, 0.1);
    src(8, 72, -12, 16, 1, 17, 0.13);
    src(-17, 40, 11, 14, 1, 14, 0.15);
    src(-18, 42, 11, 12, 2, 8, 0.8);
    src(14, 58, -10, 10, 2, 6, 0.9);
    src(4, 36, 7, 9, 2, 6, 1);
    return sprites(
      { aO: [3, O], aP: [4, P] },
      `attribute vec3 aO; attribute vec4 aP; varying vec2 vU; varying vec3 vK; uniform float uDmg, uFire;
      void main(){ float t = fract(aP.x + uTime * aP.w), sd = floor(aP.x * 37. + uTime * aP.w), flame = step(1.5, aP.y); vU = uv * 2. - 1.;
        vec3 p = aO; float h = flame > .5 ? 9. : 46.; p.y += t * h; vec2 w = vec2(1., -.3) * (.35 + uWind * 1.6) * pow(t, 1.4) * h * .8;
        p.xz += w + (vec2(w3hash(vec2(sd, aP.x)), w3hash(vec2(aP.x, sd + 3.))) - .5) * (flame > .5 ? 5. : 3. + 6. * t);
        float s = aP.z * (flame > .5 ? 1.1 - t * .8 : .35 + t * 1.15), show = aP.y < .5 ? 1. : (aP.y < 1.5 ? uDmg : uFire);
        vK = vec3(smoothstep(0., .12, t) * (1. - smoothstep(aP.y < .5 ? .35 : .6, 1., t)) * show, aP.y, sd + aP.x * 11.);
        vec4 mv = modelViewMatrix * vec4(p, 1.); mv.xy += position.xy * s * (flame > .5 ? vec2(.75, 1.5) : vec2(1.)); mv.z += 14.; gl_Position = projectionMatrix * mv; if (show < .01) gl_Position = vec4(2., 2., 2., 1.); }`,
      `varying vec2 vU; varying vec3 vK;
      void main(){ vec2 vU2 = vU; if (vK.y > 1.5) vU2 = vec2(vU.x * (1.25 + vU.y * .9), vU.y); float n = w3fbm(vU2 * 1.7 + vK.z * 3.1 - vec2(0., vK.y > 1.5 ? uTime * 1.6 : 0.)), r = length(vU2) + (n - .5) * .9, a = 1. - smoothstep(vK.y < .5 ? .1 : .35, 1., r);
        float lit = clamp(.55 - vU.x * .3 + vU.y * .35 + (n - .5), 0., 1.);
        vec3 c = vK.y < .5 ? mix(vec3(.5, .5, .66), vec3(1., .86, .7), lit) : mix(vec3(.05, .04, .06), vec3(.26, .2, .19), lit); a *= vK.x * (vK.y < .5 ? .2 : .95);
        if (vK.y > 1.5) { c = mix(vec3(1.5, .2, .02), vec3(2.3, 1.05, .2), smoothstep(.2, .9, a)); a = min(1., a * 1.2); }
        gl_FragColor = vec4(c, a); }`,
      { uniforms: uKeep },
    );
  }

  function glory() {
    // soft golden rays that stand behind the keep after a victory
    const m = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { ...W.uniforms, ...uKeep },
      vertexShader:
        'varying vec2 vU; void main(){ vU = uv * 2. - 1.; vec4 mv = modelViewMatrix * vec4(0., 46., 0., 1.); mv.xy += position.xy * 330.; mv.z -= 60.; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `${W.GLSL} varying vec2 vU; uniform float uWin; void main(){ float r = length(vU), a = atan(vU.y, vU.x), k = pow(.5 + .5 * sin(a * 9. + uTime * .12), 2.) * .6 + pow(.5 + .5 * sin(a * 14. - uTime * .17 + 2.), 3.) * .5; gl_FragColor = vec4(vec3(1., .62, .20) * (k * smoothstep(1., .1, r) * .26 + exp(-r * r * 9.) * .20) * uWin, 1.); }`,
    });
    const o = new T.Mesh(new T.PlaneGeometry(1, 1), m);
    o.frustumCulled = false;
    o.renderOrder = 6;
    o.visible = false;
    return o;
  }
  // Guards: [from x, z, to x, z, height, seconds one way]; the same point twice is a post, facing the camera side.
  const GUARDS = [
    [-13.4, 17.6, -13.4, 17.6, 0, 1],
    [12.4, 21, 12.4, 21, 0, 1],
    [-11, 9.4, 7, 9.4, TOP + 1, 13],
    [11.4, 6, 11.4, -4.4, TOP + 1, 9],
    [6, 9.4, -9, 9.4, TOP + 1, 17],
    [14.6, -4.9, 16.6, -14, 58.4, 8],
    [3.6, -4, 14.4, -4.8, 58.4, 10],
  ];
  const FOLK = [
    { c: 0x4a78b8, x: 4, z: 17.4, r: 3.4, w: 0.32 },
    { c: 0xd8a040, x: -4, z: 21, r: 4.6, w: -0.24 },
    { c: 0x6a9a50, x: 17.4, z: 19, r: 2.2, w: 0.4 },
    { c: 0xc05a7a, x: 0, z: 18.6, r: 6.2, w: 0.18 },
  ];
  function stepPeople(time, dt, game) {
    const d = S.dummy,
      win = Math.max(uKeep.uWin.value, W.feel ? W.feel.keep : 0), // the last wave is won, or a wave was perfect
      gone = uKeep.uFallen.value > 0.4;
    S.alarm =
      (S.alarm || 0) +
      ((game.waveActive && !game.isW3Menu && win < 0.1 ? 1 : 0) - (S.alarm || 0)) * (1 - Math.exp(-dt * 0.9));
    GUARDS.forEach(([x0, z0, x1, z1, y, secs], i) => {
      const L = Math.hypot(x1 - x0, z1 - z0),
        c = (time / secs + i * 0.37) % 2,
        back = c > 1,
        f = W.smooth(0.06, 0.94, back ? 2 - c : c),
        walk = L > 0 && f > 0.01 && f < 0.99;
      d.position.set(
        x0 + (x1 - x0) * f,
        y +
          (win > 0.3
            ? Math.abs(Math.sin(time * 5 + i)) * 2.2 * win
            : walk
              ? Math.abs(Math.sin(time * 6 + i)) * 0.35
              : 0),
        z0 + (z1 - z0) * f,
      );
      const yaw = L
        ? Math.atan2(-(z1 - z0), x1 - x0) + (back ? Math.PI : 0)
        : -Math.PI / 4 + Math.sin(time * 0.5 + i) * 0.3;
      d.rotation.set(0, win > 0.3 || !walk ? -Math.PI / 4 : yaw, 0);
      d.scale.setScalar(gone ? 0.0001 : 0.95);
      d.updateMatrix();
      S.guards.setMatrixAt(i, d.matrix);
    });
    FOLK.forEach((p, i) => {
      // they stroll in the forecourt, and hurry in under the arch when a wave begins
      const a = time * p.w + i * 1.9,
        h = W.smooth(0.1 + i * 0.1, 0.6 + i * 0.1, S.alarm),
        x = p.x + Math.cos(a) * p.r,
        z = p.z + Math.sin(a) * p.r * 0.5,
        tx = 6 - i * 2,
        tz = -4,
        run = h > 0.02 && h < 0.98,
        s = Math.sign(p.w);
      d.position.set(
        x + (tx - x) * h,
        win > 0.3 ? Math.abs(Math.sin(time * 6 + i * 2)) * 2.6 : Math.abs(Math.sin(time * (run ? 11 : 6) + i)) * 0.4,
        z + (tz - z) * h,
      );
      d.rotation.set(
        0,
        run ? Math.PI / 2 : win > 0.3 ? -Math.PI / 4 : Math.atan2(-Math.cos(a) * 0.5 * s, -Math.sin(a) * s),
        0,
      );
      d.scale.setScalar(gone || h > 0.985 ? 0.0001 : 0.8);
      d.updateMatrix();
      S.folk.setMatrixAt(i, d.matrix);
    });
    S.guards.instanceMatrix.needsUpdate = S.folk.instanceMatrix.needsUpdate = true;
  }

  // ---------- lamp post ----------
  function lampModel() {
    const g = new T.Group(),
      iron = W.mat(0x3c3844, 0.55, 0.5),
      wood = W.mat(0x6b4630, 0.9),
      lit = W.mat(0xffb050, 0.5, 0, 2.6, 0);
    add(g, block(3, 2, 3, 0.5), W.mat(0x9a9088, 0.95), 0, 0.6, 0);
    add(g, cyl(0.5, 0.75, 18, 6), wood, 0, 10, 0);
    add(g, block(5.4, 0.8, 0.8, 0.2), wood, 2, 18.2, 0);
    add(g, block(3, 0.6, 0.6, 0.15), wood, 1.2, 16.4, 0, 0, 0, 0.75);
    add(g, cyl(0.12, 0.12, 1.4, 4), iron, 4, 17.4, 0);
    add(g, cyl(0.3, 1.7, 1.3, 6), iron, 4, 16.3, 0);
    add(g, cyl(1.15, 0.9, 2.6, 6), lit, 4, 14.4, 0);
    add(g, cyl(1.2, 1.2, 0.5, 6), iron, 4, 12.9, 0);
    return bake(g);
  }

  // ---------- the sea around the island ----------
  // A sea point from its place on the screen: dx px right of OX and sy px down, so dressing sits where the view shows it.
  const seaPoint = (dx, sy) => {
    const a = dx / 24,
      b = (sy + W.SEA * 0.866 - OY) / 12;
    return { x: (a + b) / 2, y: (b - a) / 2 };
  };
  // Everything at sea keeps clear of the coast and of each other's lanes (checked numerically when it was laid out).
  // [dx, sy, radius, height, seed]
  const ROCKS = [
    [-335, 178, 13, 34, 1],
    [-306, 190, 8, 17, 2],
    [-358, 196, 6, 9, 3],
    [512, 512, 14, 30, 4],
    [545, 498, 9, 18, 5],
    [487, 528, 6, 8, 6],
    [-196, 500, 9, 15, 7],
    [-214, 510, 5, 7, 8],
    [240, 118, 7, 13, 9],
    [-470, 330, 12, 26, 10],
    [660, 330, 13, 30, 11],
    [-640, 120, 15, 32, 12],
    [120, 690, 11, 22, 13],
  ];
  const ISLET = [372, 176],
    MILL = [-232, 112],
    GROVE = [535, 104],
    RUIN = [392, 556],
    FAR = [
      [-560, 20],
      [760, 190],
      [-620, 610],
    ];
  const BOATS = [
    { at: [-350, 462], a: 1.5, b: 2.3, sp: 0.024, ph: 0.4, s: 1.05 },
    { at: [130, 70], a: 1.7, b: 0.8, sp: 0.024, ph: 2.6, s: 0.85 },
    { at: [-405, 118], a: 1.0, b: 1.9, sp: 0.028, ph: 4.4, s: 0.7 },
    { at: [494, 246], a: 1.5, b: 1.1, sp: 0.026, ph: 1.2, s: 0.8 },
    { at: [700, 440], a: 2.2, b: 1.5, sp: 0.02, ph: 3, s: 1.1 },
    { at: [30, 640], a: 1.9, b: 0.9, sp: 0.022, ph: 5, s: 1 },
  ];
  // Leaping fish: [dx, sy, heading, size, seconds between leaps, phase]; the first three are a small pod of dolphins.
  const FISH = [
    [296, 604, 0.35, 1.5, 11, 0],
    [272, 620, 0.35, 1.3, 11, 0.05],
    [318, 622, 0.4, 1.1, 11, 0.09],
    [-392, 366, -0.4, 0.7, 9, 0.3],
    [-90, 560, 0.5, 0.65, 13, 0.6],
    [452, 482, 2.8, 0.7, 10, 0.2],
    [292, 196, 3.3, 0.65, 12, 0.75],
  ];
  const WHALE = [-246, 566, 0.55]; // dx, sy, heading
  function seaModel(foam, leafy) {
    // leafy: a second group for foliage, which is painted in the season's leaf colours
    const g = new T.Group(),
      leafs = [0x8c8c8c, 0xb4b4b4, 0xd8d8d8, 0xffffff].map((c) => W.mat(c, 0.85)),
      rock = [0x6a6878, 0x747082, 0x5e5e70].map((c) => W.mat(c, 0.95)),
      wet = W.mat(0x35394c, 0.5),
      moss = W.mat(0x66794e, 1);
    const stack = (px, pz, R, H, seed, top = moss) => {
      // A broad broken crag: leaning facets with a lower shoulder on each side; the islet (its own top) is a flat plinth.
      const q = new T.Group();
      q.position.set(px, W.SEA, pz);
      g.add(q);
      const crag = (x, z, r, h, k) => {
        const f = new T.CylinderGeometry(r * 0.46, r, h + 3, 8, Math.max(2, Math.round(h / 6))),
          c = f.attributes.position;
        for (let j = 0; j < c.count; j++) {
          const an = Math.atan2(c.getZ(j), c.getX(j)),
            t = c.getY(j) / (h + 3) + 0.5,
            w = 0.72 + 0.6 * W.noise(Math.cos(an) * 1.6 + k * 9 + 40, Math.sin(an) * 1.6 + t * 2.2 + 40);
          c.setX(j, c.getX(j) * w + t * r * 0.22 * Math.sin(k));
          c.setZ(j, c.getZ(j) * w);
          if (t > 0.9) c.setY(j, c.getY(j) + (W.noise(c.getX(j) * 0.4 + 60, c.getZ(j) * 0.4 + 60) - 0.6) * r * 0.55);
        }
        add(q, f, rock[k % 3], x, (h + 3) / 2 - 3, z, 0, k);
        add(q, cyl(r * 1.02, r * 1.2, 2.2, 9), wet, x, 0, z, 0, k);
      };
      if (top !== moss) {
        add(q, cyl(R * 0.86, R, H, 11), rock[0], 0, H / 2 - 1.6, 0);
        add(q, cyl(R * 0.7, R * 0.88, 1.8, 11), top, 0, H - 0.8, 0);
        add(q, cyl(R * 1.02, R * 1.12, 2.4, 11), wet, 0, 0, 0);
        for (let k = 0; k < Math.round(R * 1.1); k++) {
          const a = (k / Math.round(R * 1.1)) * 6.283 + rnd(k, 25) * 0.4,
            e = add(
              q,
              new T.DodecahedronGeometry(1.6 + rnd(k, 26) * R * 0.14, 0),
              k % 4 === 1 ? wet : rock[k % 3],
              Math.cos(a) * R * 0.95,
              rnd(k, 27) * H * 0.6,
              Math.sin(a) * R * 0.95,
              k,
              k * 2,
            );
          e.scale.y = 0.7 + rnd(k, 28) * 0.8;
        }
        for (let k = 0; k < R; k++) {
          const a = rnd(k, 29) * 6.283,
            e = R * (0.45 + 0.35 * rnd(k, 31));
          add(
            q,
            new T.IcosahedronGeometry(0.9 + rnd(k, 32), 0),
            k % 3 ? moss : top,
            Math.cos(a) * e,
            H,
            Math.sin(a) * e,
            k,
          ).scale.y = 0.7;
        }
      } else {
        crag(0, 0, R, H, seed);
        if (R > 7) {
          crag(R * 0.75, R * 0.35, R * 0.6, H * 0.5, seed + 1);
          crag(-R * 0.6, R * 0.6, R * 0.5, H * 0.32, seed + 2);
        }
      }
      foam.push([px, pz, R * 1.75]);
    };
    for (const [dx, sy, R, H, s] of ROCKS) {
      const p = seaPoint(dx, sy);
      stack(p.x * U, p.y * U, R, H, s);
    }
    // The islet: low rock, a green top, the lighthouse, a hut and a jetty.
    const i = seaPoint(...ISLET),
      x = i.x * U,
      z = i.y * U,
      y = W.SEA;
    stack(x, z, 23, 6, 12, W.mat(0x7d8c58, 1));
    stack(x + 17, z - 6, 7, 5, 13);
    stack(x - 15, z + 11, 6, 4, 14);
    const white = W.mat(0xd6cfc6, 0.85),
      red = W.mat(0xa04a48, 0.8),
      iron = W.mat(0x3f4250, 0.6),
      t0 = y + 6;
    for (let k = 0; k < 5; k++)
      add(g, cyl(4.2 - k * 0.42 - 0.42, 4.2 - k * 0.42, 6.4, 14), k % 2 ? red : white, x, t0 + 3 + k * 6.4, z);
    add(g, cyl(3.5, 2.6, 1.4, 14), iron, x, t0 + 33, z);
    add(g, cyl(1.7, 1.7, 4, 10), W.mat(0xffc870, 0.4, 0, 2.2, 0), x, t0 + 35.6, z);
    for (let k = 0; k < 6; k++)
      add(g, cyl(0.16, 0.16, 4, 4), iron, x + Math.cos(k * 1.047) * 2, t0 + 35.6, z + Math.sin(k * 1.047) * 2);
    add(g, new T.ConeGeometry(2.9, 3.4, 12), red, x, t0 + 39.2, z);
    add(g, new T.SphereGeometry(0.6, 8, 6), iron, x, t0 + 41.2, z);
    add(g, block(7, 5, 6, 0.4), white, x + 8, t0 + 2, z + 4);
    const h = add(g, new T.ConeGeometry(5.8, 4, 4), W.mat(0x7a5048, 0.9), x + 8, t0 + 6.4, z + 4, 0, Math.PI / 4);
    h.scale.set(1, 1, 0.9);
    add(g, new T.BoxGeometry(0.3, 1.7, 1.5), W.mat(0xffa850, 0.5, 0, 1.6, 0), x + 11.6, t0 + 2.2, z + 4);
    for (let k = 0; k < 5; k++)
      add(g, block(4.4, 0.7, 2, 0.2), W.mat(0x7a5c44, 0.95), x + 2, y + 2.6, z + 21 + k * 2.3);
    // Islets with a life of their own: a windmill farm, a wooded one with a cabin, and three far ones seen when zoomed out.
    const at = (p) => {
        const q = seaPoint(p[0], p[1]);
        return [q.x * U, q.y * U];
      },
      grass = W.mat(0x7d9a52, 1),
      bark = W.mat(0x6a4a36, 0.95),
      lit = W.mat(0xffa850, 0.5, 0, 1.9, 0),
      roofM = W.mat(0x9a4a3c, 0.85),
      plank = W.mat(0x7a5c44, 0.95);
    const tree = (px, pz, h, k, fir) => {
      add(g, cyl(h * 0.06, h * 0.09, h * 0.5, 5), bark, px, y + 6 + h * 0.2, pz);
      if (fir)
        for (let i = 0; i < 3; i++)
          add(
            leafy,
            new T.ConeGeometry(h * (0.32 - i * 0.075), h * 0.42, 7),
            leafs[(k + i) % 3],
            px,
            y + 6 + h * (0.42 + i * 0.22),
            pz,
            0,
            k + i,
          );
      else
        for (let i = 0; i < 4; i++)
          add(
            leafy,
            new T.IcosahedronGeometry(h * (0.24 + rnd(k * 5 + i, 91) * 0.08), 1),
            leafs[(k + i) % 4],
            px + (rnd(k * 5 + i, 92) - 0.5) * h * 0.34,
            y + 6 + h * (0.55 + rnd(k * 5 + i, 93) * 0.28),
            pz + (rnd(k * 5 + i, 94) - 0.5) * h * 0.34,
            i,
            k,
          );
    };
    const cottage = (px, pz, a, s = 1) => {
      const q = new T.Group();
      q.position.set(px, y + 6, pz);
      q.rotation.y = a;
      q.scale.setScalar(s);
      g.add(q);
      add(q, block(8, 5.4, 6.4, 0.4), white, 0, 2.4, 0);
      for (const e of [-1, 1]) add(q, block(9.4, 0.8, 5, 0.25), roofM, 0, 6.6, e * 1.9, e * 0.72);
      add(q, block(1.6, 4.4, 1.6, 0.3), rock[0], -2.6, 8, -0.8);
      for (const u of [-2.3, 2.3]) add(q, new T.BoxGeometry(1.5, 1.8, 0.3), lit, u, 2.8, 3.25);
      add(q, new T.BoxGeometry(1.5, 3, 0.3), bark, 0, 1.6, 3.25);
      add(q, new T.BoxGeometry(0.3, 1.8, 1.6), lit, 4.05, 2.8, 0);
    };
    {
      const [mx, mz] = at(MILL);
      stack(mx, mz, 24, 6, 21, grass);
      stack(mx - 19, mz + 13, 6, 5, 22);
      stack(mx + 22, mz + 5, 5, 4, 23);
      const bx = mx - 3,
        bz = mz - 3;
      for (let k = 0; k < 4; k++)
        add(g, cyl(5.6 - k * 0.75 - 0.75, 5.6 - k * 0.75, 5.2, 12), white, bx, y + 8.2 + k * 5.2, bz);
      add(g, cyl(6.2, 6.4, 0.7, 12), plank, bx, y + 13.4, bz);
      add(g, new T.SphereGeometry(3.4, 12, 7, 0, 6.283, 0, 1.6), roofM, bx, y + 26.4, bz);
      for (const [h, a] of [
        [10, 0.8],
        [18, 0.5],
      ])
        add(
          g,
          new T.BoxGeometry(0.5, 2, 1.5),
          lit,
          bx + Math.cos(a) * 4.9 * (h > 12 ? 0.82 : 1),
          y + h,
          bz + Math.sin(a) * 4.9 * (h > 12 ? 0.82 : 1),
          0,
          -a,
        );
      add(g, new T.BoxGeometry(0.5, 3.4, 2), bark, bx + 3.9, y + 7.6, bz + 3.9, 0, -0.78);
      cottage(mx + 10, mz + 9, 0.5, 0.95);
      tree(mx - 13, mz + 6, 12, 1);
      tree(mx + 14, mz - 7, 14, 2);
      tree(mx - 5, mz + 15, 9, 3);
      tree(mx + 5, mz - 15, 13, 4, true);
      for (let k = 0; k < 9; k++)
        add(
          g,
          block(0.5, 2.4, 0.5, 0.1),
          plank,
          mx + 17 * Math.cos(1.1 + k * 0.2),
          y + 6.6,
          mz + 17 * Math.sin(1.1 + k * 0.2),
        );
      for (let k = 0; k < 6; k++) add(g, block(4, 0.7, 1.9, 0.2), plank, mx + 8, y + 2.4, mz + 23 + k * 2.2);
      S.millAt = [bx + 3.6, y + 25.6, bz + 3.6];
      S.lights = [
        [mx + 13, y + 8.8, mz + 12, 16],
        [bx + 4, y + 14, bz + 4, 18],
      ];
    }
    {
      const [mx, mz] = at(GROVE);
      stack(mx, mz, 28, 6, 24, grass);
      stack(mx + 24, mz + 12, 8, 7, 25);
      stack(mx - 26, mz + 6, 6, 5, 26);
      cottage(mx + 5, mz + 13, 0.7);
      S.lights.push([mx + 8, y + 8.6, mz + 16, 17]);
      for (let k = 0; k < 13; k++) {
        const a = k * 2.4,
          r = 6 + Math.sqrt(k / 13) * 17,
          px = mx + Math.cos(a) * r - 4,
          pz = mz + Math.sin(a) * r - 4;
        if (Math.hypot(px - mx - 5, pz - mz - 13) > 9 && Math.hypot(px - mx, pz - mz) < 23)
          tree(px, pz, 13 + rnd(k, 97) * 8, k, k % 3 === 0);
      }
    }
    FAR.forEach((p, n) => {
      const [mx, mz] = at(p);
      stack(mx, mz, 26, 6, 30 + n, grass);
      stack(mx + 22, mz - 14, 11, 20, 34 + n);
      for (let k = 0; k < 9; k++) {
        const a = k * 2.4 + n,
          r = Math.sqrt(k / 9) * 19;
        tree(mx + Math.cos(a) * r, mz + Math.sin(a) * r, 12 + rnd(k + n * 9, 98) * 9, k + n, (k + n) % 2 === 0);
      }
      if (n === 1) {
        cottage(mx + 6, mz + 12, 0.6);
        S.lights.push([mx + 9, y + 8.6, mz + 15, 17]);
      }
    });
    // A drowned gate: a broken arch and the stumps of a colonnade, older than the island.
    {
      const [mx, mz] = at(RUIN),
        old = [0x8d8794, 0x7d788a, 0xa09aa2].map((c) => W.mat(c, 0.95)),
        q = new T.Group();
      q.position.set(mx, y, mz);
      q.rotation.y = 0.5;
      g.add(q);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 5; i++)
          add(q, block(8 - i * 0.2, 4.6, 7.4, 0.8), pick(old), s * 12 + jit(0.8), i * 4.5, jit(0.6), 0, jit(0.12));
        add(q, block(9.6, 2, 9, 0.6), old[2], s * 12, 21.6, 0);
        add(q, new T.DodecahedronGeometry(6, 0), wet, s * 13, -1.4, 2).scale.y = 0.5;
      }
      for (let i = 0; i < 9; i++) {
        if (i === 5 || i === 6) continue;
        const t = (Math.PI * (i + 0.5)) / 9;
        add(
          q,
          block(5.6, 5.2, 6.4, 0.7),
          pick(old),
          Math.cos(t) * 12.4,
          23 + Math.sin(t) * 12.4,
          jit(0.5),
          0,
          0,
          t - Math.PI / 2 + jit(0.06),
        );
      }
      add(q, block(5.4, 5, 6, 0.8), old[0], -3, 0.4, 10, 0.4, 0.7, 0.3);
      add(q, block(5, 4.4, 5, 0.8), old[1], 5, -0.6, 8, 0.2, 0.2, 0.7);
      for (const [cx, cz, h] of [
        [-22, 6, 9],
        [23, 7, 15],
        [-19, -14, 14],
        [21, -13, 7],
      ]) {
        add(q, cyl(2.6, 3, h, 9), pick(old), cx * 0.8, h / 2 - 1, cz);
        add(q, cyl(3.5, 3.5, 1.2, 9), wet, cx * 0.8, 0, cz);
        if (h > 12) add(q, cyl(3.6, 2.8, 1.6, 9), old[2], cx * 0.8, h - 0.6, cz);
      }
      const vine = new T.Group();
      vine.position.copy(q.position);
      vine.rotation.copy(q.rotation);
      leafy.add(vine); // moss on the capitals, hanging down the near sides
      for (let i = 0; i < 34; i++) {
        const s = i % 2 ? 1 : -1,
          d = rnd(i, 99),
          hangs = i % 3 !== 0;
        add(
          vine,
          new T.IcosahedronGeometry(1.5 - d * 0.7, 0),
          leafs[i % 4],
          s * 12 + (rnd(i, 100) - 0.5) * 8.6,
          hangs ? 22.4 - d * d * 13 : 23.2,
          hangs ? 4.3 : (rnd(i, 101) - 0.5) * 7,
        ).scale.y = hangs ? 1 : 0.55;
      }
      for (const s of [-1, 1]) foam.push([mx + Math.cos(0.5) * 12 * s, mz - Math.sin(0.5) * 12 * s, 13]);
    }
    S.lampAt = [x, t0 + 35.6, z];
    return bake(g);
  }
  function boatModel() {
    // bow toward +x, waterline at y = 0
    const g = new T.Group(),
      hull = W.mat(0x7a4a34, 0.8),
      deck = W.mat(0xb08a62, 0.9),
      sail = W.mat(0xe6dac4, 0.9, 0, 0.06, 0.3),
      red = W.mat(0xb05a4a, 0.9, 0, 0.05, 0.3);
    const geo = new T.CylinderGeometry(3.3, 1.9, 4.2, 14, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / 3.3,
        y = p.getY(i);
      p.setX(i, p.getX(i) * 2.9 + (y > 0 && x > 0 ? x * x * 1.4 : 0));
      p.setZ(i, p.getZ(i) * (x > 0 ? 1 - x * x * 0.45 : 1));
      if (y > 0) p.setY(i, y + x * x * 1.1);
    }
    add(g, geo, hull, 0, 0.6, 0);
    const d = add(g, cyl(2.8, 2.8, 0.5, 12), deck, 0, 2.7, 0);
    d.scale.x = 2.7;
    add(g, cyl(0.25, 0.4, 24, 6), deck, 0.8, 14, 0);
    add(g, cyl(0.2, 0.25, 11, 5), deck, -4.2, 5.6, 0, 0, 0, Math.PI / 2);
    const cloth = (a, b, c, belly, mat) => {
      // a triangular sail that bellies to the side
      const n = 6,
        P = [],
        v = (i, j) => {
          const s = i / n,
            t = j / n,
            k = 1 - s - t;
          return [
            a[0] * k + b[0] * s + c[0] * t,
            a[1] * k + b[1] * s + c[1] * t,
            belly * 27 * s * t * k + belly * (s * t + t * k) * 1.4,
          ];
        };
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n - i; j++) {
          P.push(...v(i, j), ...v(i + 1, j), ...v(i, j + 1));
          if (j < n - i - 1) P.push(...v(i + 1, j), ...v(i + 1, j + 1), ...v(i, j + 1));
        }
      const f = new T.BufferGeometry();
      f.setAttribute('position', new T.Float32BufferAttribute(P, 3));
      f.computeVertexNormals();
      add(g, f, mat, 0, 0, 0);
    };
    cloth([0.4, 6.2], [0.6, 25], [-9.6, 6.6], 2.4, sail);
    cloth([1.6, 5.4], [1.2, 22], [10.6, 4.8], 1.8, red);
    add(g, cyl(0.12, 0.12, 2, 4), deck, -8.4, 4.6, 0);
    add(g, new T.OctahedronGeometry(0.75), W.mat(0xffb050, 0.4, 0, 2.6, 0), -8.4, 6.2, 0);
    return bake(g);
  }
  function millModel() {
    // four sails that turn about local x
    const g = new T.Group(),
      wood = W.mat(0x6b4a34, 0.9),
      cloth = W.mat(0xe8dcc6, 0.9, 0, 0.05, 0.3);
    add(g, cyl(0.7, 0.9, 2.4, 8), wood, 0, 0, 0, 0, 0, Math.PI / 2);
    for (let k = 0; k < 4; k++) {
      const q = new T.Group();
      q.rotation.x = (k * Math.PI) / 2;
      g.add(q);
      add(q, block(0.6, 17, 0.7, 0.15), wood, 0.8, 8.6, 0);
      add(q, block(0.3, 12.4, 3.4, 0.1), cloth, 0.7, 10.4, 1.9, 0, 0.16, 0);
      for (let i = 0; i < 6; i++) add(q, block(0.4, 0.3, 3.8, 0.1), wood, 1, 4.6 + i * 2.35, 1.9, 0, 0.16, 0);
    }
    return bake(g);
  }
  // The whale is bent along a circle and rolls about its centre below the surface, so the back shows first and the flukes last.
  const WR = 30;
  function whaleModel() {
    const P = [],
      N = 40,
      M = 16,
      at = (i, j) => {
        const s = (i / N) * 2 - 1,
          th = s * 0.8,
          r =
            s > 0.55
              ? 6.2 * Math.sqrt(Math.max(0, 1 - ((s - 0.55) / 0.45) ** 2.6))
              : 6.2 * Math.pow((s + 1.06) / 1.61, 0.85) + 0.3,
          a = (j / M) * 6.28318,
          up = Math.cos(a) * r * 0.92,
          z = Math.sin(a) * r;
        return [Math.sin(th) * (WR + up), Math.cos(th) * (WR + up), z];
      };
    const I = [];
    for (let i = 0; i <= N; i++)
      for (let j = 0; j < M; j++) {
        P.push(...at(i, j));
        if (i < N) {
          const a = i * M + j,
            c = i * M + ((j + 1) % M);
          I.push(a, c, a + M, c, c + M, a + M);
        }
      }
    const f = new T.BufferGeometry();
    f.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    f.setIndex(I);
    f.computeVertexNormals();
    const g = new T.Group(),
      skin = W.mat(0x34495e, 0.22),
      n = f.attributes.normal,
      p = f.attributes.position,
      C = [];
    for (let i = 0; i < p.count; i++) {
      const h = (Math.hypot(p.getX(i), p.getY(i)) - WR) / 6,
        k = 1 + 1.7 * W.smooth(-0.1, -0.6, h) + 0.2 * rnd(i, 103);
      C.push(k, k, k);
    }
    f.setAttribute('color', new T.Float32BufferAttribute(C, 3));
    add(g, f, skin, 0, 0, 0);
    const q = new T.Group();
    q.position.set(Math.sin(-0.82) * WR, Math.cos(-0.82) * WR, 0);
    q.rotation.z = 0.82;
    g.add(q);
    for (const s of [-1, 1]) {
      const w = new T.BufferGeometry(),
        v = [
          [2, 0, 0],
          [0.5, 0.6, 5 * s],
          [-4.6, 1, 10.5 * s],
          [-2.6, 0.6, 4 * s],
          [-1.6, 0, 0],
        ],
        y2 = 0.8,
        T3 = [];
      for (const [a, b, c] of [
        [0, 1, 4],
        [1, 3, 4],
        [1, 2, 3],
      ]) {
        T3.push(...v[a], ...v[b], ...v[c]);
        for (const k of [c, b, a]) T3.push(v[k][0], v[k][1] - y2, v[k][2]);
      }
      w.setAttribute('position', new T.Float32BufferAttribute(T3, 3));
      w.computeVertexNormals();
      add(q, w, skin, 0, 0, 0);
    }
    add(
      g,
      new T.ConeGeometry(1.4, 3, 5),
      skin,
      Math.sin(-0.3) * (WR + 5),
      Math.cos(-0.3) * (WR + 5),
      0,
      0,
      0,
      0.7,
    ).scale.z = 0.35;
    return W.merge(g, { flat: false });
  }
  const uWhale = { uWh: { value: 9 } }; // 0..1 through one surfacing
  function whaleSpray() {
    // the blow, and white water where the back breaks the surface
    const O = [],
      K = [];
    for (let i = 0; i < 26; i++) {
      O.push(rnd(i, 104), rnd(i, 105), rnd(i, 106), 0);
    }
    for (let i = 0; i < 60; i++) O.push(rnd(i, 107), rnd(i, 108), i / 60, 1);
    return sprites(
      { aO: [4, O] },
      `attribute vec4 aO; uniform float uWh; varying vec2 vU; varying float vA; void main(){ vU = uv * 2. - 1.; vec3 p; float s;
        if (aO.w < .5) { float t = (uWh - .27 - aO.x * .10) / .22; float h = t * (1.8 - t * .95); p = vec3(1. + (aO.y - .5) * 12. * t + 8. * t * t, 8. + h * 34. * (.6 + .4 * aO.z), (aO.z - .5) * 12. * t); s = 2.5 + t * 11.; vA = smoothstep(0., .12, t) * smoothstep(1., .35, t) * .34; }
        else { float a = aO.z * 6.283, w = smoothstep(.08, .3, uWh) * smoothstep(1., .72, uWh), f = fract(uTime * .5 + aO.x); p = vec3(cos(a) * (18. + 8. * f), 1.5, sin(a) * (7. + 7. * f)); s = 5. + 6. * f; vA = w * (1. - f) * .5; }
        vec4 mv = modelViewMatrix * vec4(p, 1.); mv.xy += position.xy * s * (aO.w > .5 ? vec2(1.3, .5) : vec2(1.)); mv.z += 4.; gl_Position = projectionMatrix * mv; if (vA < .002) gl_Position = vec4(2., 2., 2., 1.); }`,
      `varying vec2 vU; varying float vA; void main(){ float r = length(vU) + (w3noise(vU * 2.4 + vA * 9.) - .5) * .6; gl_FragColor = vec4(.80, .86, .94, vA * smoothstep(1., .1, r) * smoothstep(1., .7, length(vU))); }`,
      { uniforms: uWhale },
    );
  }
  // The lighthouse beam: two soft cones of lit air, and the pool of light they draw over the water.
  const uBeam = { uBeamK: { value: 0.5 }, uBeamDir: { value: null } };
  function beams() {
    const P = [],
      K = [],
      L = 330,
      n = 40,
      m = 20;
    for (const s of [1, -1]) {
      for (let i = 0; i < m; i++)
        for (let j = 0; j < n; j++)
          for (const [a, b] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [0, 1],
            [1, 0],
            [1, 1],
          ]) {
            const t = Math.pow((i + a) / m, 1.4),
              an = ((j + b) / n) * 6.28318,
              r = 1.6 + t * 26;
            P.push(s * t * L, Math.cos(an) * r - t * 34, Math.sin(an) * r);
            K.push(t, s, 0, an);
          }
      for (let i = 0; i < m; i++)
        for (const [a, b] of [
          [0, -1],
          [1, -1],
          [0, 1],
          [0, 1],
          [1, -1],
          [1, 1],
        ]) {
          const t = (i + a) / m;
          P.push(s * t * L, W.SEA + 1.6 - S.lampAt[1], b * (6 + t * 44));
          K.push(t, s, 1, b);
        }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('aK', new T.Float32BufferAttribute(K, 4));
    const M = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { ...W.uniforms, ...uBeam },
      vertexShader:
        'attribute vec4 aK; varying vec4 vK; varying vec3 vW, vNn; void main(){ vK = aK; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vNn = mat3(modelMatrix) * vec3(0., cos(aK.w), sin(aK.w)); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `${W.GLSL} varying vec4 vK; varying vec3 vW, vNn; uniform float uBeamK; uniform vec2 uBeamDir;
        void main(){ float t = vK.x, sd = w3island(vW.xz / ${U.toFixed(5)}), off = smoothstep(-.6, 2.4, sd), a; float dust = .72 + .5 * w3noise(vW.xz * .045 + uTime * .5) * w3noise(vW.xy * .06 - uTime * .3);
          if (vK.z < .5) { float f = abs(dot(normalize(vNn), vec3(.6124, .5, .6124))); a = pow(f, 2.2) * exp(-t * 2.6) * smoothstep(1., .55, t) * smoothstep(0., .015, t) * .34 * dust * (.25 + .75 * off); }
          else { a = pow(max(0., 1. - abs(vK.w)), 1.6) * smoothstep(.04, .5, t) * smoothstep(1., .5, t) * .22 * off * (.7 + .5 * w3fbm(vec2(vW.x - vW.z, (vW.x + vW.z) * 2.4) * .12 + uTime * vec2(.5, .3))); }
          gl_FragColor = vec4(vec3(1.25, .92, .52) * a * uBeamK, 1.); }`,
    });
    const o = new T.Mesh(g, M);
    o.frustumCulled = false;
    o.renderOrder = 8;
    return o;
  }
  // Lanterns on the boats: small halos that ride with them.
  function lanterns(n) {
    const o = sprites(
      { aO: [3, new Array(n * 3).fill(0)] },
      'attribute vec3 aO; varying vec2 vU; void main(){ vU = uv * 2. - 1.; vec4 mv = viewMatrix * vec4(aO, 1.); mv.xy += position.xy * 24.; mv.z += 5.; gl_Position = projectionMatrix * mv; }',
      'varying vec2 vU; uniform float uLamp; void main(){ float a = max(0., 1. - length(vU)); gl_FragColor = vec4(vec3(1.5, .72, .24) * (a * a * .5 + pow(a, 9.) * 2.2) * uLamp, 1.); }',
      { uniforms: uLampU, add: true },
    );
    o.renderOrder = 6;
    return o;
  }

  function fishModel() {
    // nose toward +x, about 12 long
    const g = new T.Group(),
      back = W.mat(0x5a6c86, 0.35),
      belly = W.mat(0xc8ccd0, 0.4),
      b = new T.SphereGeometry(1, 14, 10),
      p = b.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        k = x < 0 ? 1 - x * x * 0.75 : 1 - x * x * 0.2;
      p.setXYZ(i, x * 6, p.getY(i) * 1.7 * k, p.getZ(i) * 1.45 * k);
    }
    add(g, b, back, 0, 0, 0);
    const u = add(g, b, belly, 0.2, -0.35, 0);
    u.scale.set(0.94, 0.88, 0.95);
    add(g, new T.ConeGeometry(0.6, 2.4, 7), back, 6.2, -0.2, 0, 0, 0, -Math.PI / 2);
    add(g, new T.ConeGeometry(1.1, 2.4, 4), back, -0.8, 2.1, 0, 0, 0, 0.5).scale.z = 0.25;
    for (const s of [-1, 1]) {
      add(g, new T.ConeGeometry(1, 3.2, 4), back, -6.4, 0.1, s * 1.2, s * 1.3, 0, 0.5).scale.x = 0.5;
      add(g, new T.ConeGeometry(0.7, 2.4, 4), back, 1.6, -1.1, s * 1.5, s * 2.2, 0, 0).scale.x = 0.7;
    }
    return bake(g);
  }
  // Foam rings round the rocks (kind 0) and wakes behind the boats (kind 1), flat on the water.
  function foamMesh(list) {
    const K = list
        .map(() => [0, rnd(K0++, 40)])
        .concat(
          BOATS.map(() => [1, 0.5]),
          FISH.map((f) => [1 + f[4], f[5]]),
        )
        .flat(),
      n = list.length + BOATS.length + FISH.length;
    const geo = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    geo.setAttribute('aK', new T.InstancedBufferAttribute(new Float32Array(K), 2));
    const m = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...W.uniforms },
      vertexShader:
        'attribute vec2 aK; varying vec2 vP, vK; varying vec3 vW; void main(){ vP = position.xz; vK = aK; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `${W.GLSL} varying vec2 vP, vK; varying vec3 vW;
        void main(){ float a = 0., n = w3fbm(vW.xz * .16 + vK.y * 20. + uTime * .06), f = clamp(1.15 - 5.5 * abs(w3fbm(vW.xz * .13 + (n - .5) * 1.4 - uTime * .03) - .47), 0., 1.) * .8 + .25 * w3noise(vW.xz * .6 - uTime * .2); // a lace of foam
          if (vK.x < .5) { float r = length(vP) + (n - .5) * .22, b = fract(uTime * .11 + vK.y); // a steady collar and one slow ring moving out
            a = smoothstep(.86, .56, r) * .8 * smoothstep(.45, .85, f + .5 * smoothstep(.75, .55, r)) + smoothstep(.055, 0., abs(r - .6 - b * .36)) * (1. - b) * .5 * smoothstep(.3, .6, f); }
          else if (vK.x > 2.) { float t = (fract(uTime / (vK.x - 1.) + vK.y) * (vK.x - 1.)) / 1.5, r = length(vP); // splash rings where a fish leaves and lands
            for (int i = 0; i < 2; i++) { float q = t - float(i); vec2 c = vec2(i == 0 ? -.5 : .5, 0.); r = length(vP - c); if (q > 0. && q < 1.6) a += (smoothstep(.07, 0., abs(r - q * .3)) * smoothstep(.2, .7, f) + smoothstep(.12, 0., r) * step(q, .3)) * (1. - q / 1.6) * .9; } }
          else { float x = .5 - vP.x * .5, w = .1 + x * .62, y = abs(vP.y); // narrow at the bow (+x), wide behind
            a = (smoothstep(.13, .0, abs(y - w)) * .8 + smoothstep(w, 0., y) * .28) * smoothstep(1., .25, x) * smoothstep(0., .06, x) * smoothstep(.22, .62, f + .12); }
          gl_FragColor = vec4(vec3(.62, .72, .8), a * .62); }`,
    });
    const o = new T.InstancedMesh(geo, m, n),
      d = new T.Object3D();
    o.frustumCulled = false;
    o.renderOrder = 3;
    list.forEach(([x, z, r], i) => {
      d.position.set(x, W.SEA + 1.2, z);
      d.rotation.set(0, i, 0);
      d.scale.set(r, 1, r);
      d.updateMatrix();
      o.setMatrixAt(i, d.matrix);
    });
    o.userData.first = list.length;
    FISH.forEach(([dx, sy, h, s], i) => {
      const p = seaPoint(dx, sy);
      d.position.set(p.x * U, W.SEA + 1.2, p.y * U);
      d.rotation.set(0, h, 0);
      d.scale.set(22 * s, 1, 22 * s);
      d.updateMatrix();
      o.setMatrixAt(list.length + BOATS.length + i, d.matrix);
    });
    return o;
  }
  let K0 = 0;

  // ---------- the sky ----------
  function wings(list) {
    // [x along the body, z out along the wing] triangles for one side, mirrored; aW marks the outer wing
    const P = [],
      Q = [];
    for (const s of [-1, 1])
      for (const [x, z, w] of list) {
        P.push(x, 0, z * s);
        Q.push(w);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('aW', new T.Float32BufferAttribute(Q, 1));
    return g;
  }
  function gulls() {
    const O = [],
      n = 7;
    for (let i = 0; i < n; i++) {
      const k = Math.ceil(i / 2),
        s = i % 2 ? 1 : -1;
      O.push(-k * 15 - rnd(i, 60) * 7, (rnd(i, 61) - 0.5) * 12, s * k * 13 + rnd(i, 62) * 6, rnd(i, 63));
    }
    const lead = [
        [1.7, 0],
        [2.5, 2.6],
        [2.1, 5.2],
        [0.6, 8],
        [-1.9, 10.8],
      ],
      trail = [
        [-1.5, 0],
        [-0.8, 2.6],
        [-0.5, 5.2],
        [-1.1, 8],
        [-2.3, 10.8],
      ],
      tri = [];
    for (let k = 0; k < 4; k++) {
      const w = (q, z) => [q[0], q[1], z],
        a = w(lead[k], k / 4),
        b = w(lead[k + 1], (k + 1) / 4),
        c = w(trail[k], k / 4),
        e = w(trail[k + 1], (k + 1) / 4);
      tri.push(a, c, b, b, c, e);
    }
    for (const [x0, x1, w0, w1] of [
      [4.4, 3.2, 0.1, 0.75],
      [3.2, 0.6, 0.75, 1.1],
      [0.6, -2.6, 1.1, 0.5],
      [-2.6, -4.8, 0.5, 1.5],
    ])
      tri.push([x0, 0, 0], [x1, 0, 0], [x1, w1, 0], [x0, 0, 0], [x1, w1, 0], [x0, w0, 0]);
    const base = wings(tri);
    const o = sprites(
      { aO: [4, O] },
      `attribute vec4 aO; attribute float aW; uniform vec3 uAt; uniform vec2 uDir; varying vec3 vC;
      void main(){ float t = uTime + aO.w * 9., glide = smoothstep(-.3, .5, sin(t * .43)), fl = sin(t * 7.5) * (1. - glide * .9);
        vec3 p = position; float s = abs(p.z); p.y += s * (.18 + fl * .5) - aW * aW * s * (.28 - fl * -.3) ; p.z *= 1. - .12 * abs(fl);
        p += aO.xyz + vec3(0., sin(t * .8) * 3. + fl * -.6, sin(t * .37) * 5.); vec3 w = vec3(uDir.x * p.x - uDir.y * p.z, p.y, uDir.y * p.x + uDir.x * p.z) + uAt;
        float lit = .62 + .3 * sign(position.z) * fl + .1; vC = mix(vec3(.95, .9, .86), vec3(.16, .17, .24), smoothstep(.72, 1., aW)) * lit; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      'varying vec3 vC; uniform float uShow; void main(){ gl_FragColor = vec4(vC, .82 * uShow); }',
      { uniforms: uFlock, base },
    );
    o.renderOrder = 19;
    return o;
  }
  function butterflies(list) {
    const O = [],
      C = [],
      c = new T.Color(),
      cols = [0xffd860, 0xff9cc0, 0x9ad4ff, 0xfff4e0];
    list.forEach((p, i) => {
      O.push(p.x, p.y, p.z, rnd(i, 70) * 40);
      c.set(cols[i % 4]);
      C.push(c.r, c.g, c.b);
    });
    const base = wings([
      [0.3, 0, 0],
      [2.1, 2.3, 0.6],
      [-0.2, 2.6, 1],
      [0.3, 0, 0],
      [-0.2, 2.6, 1],
      [-0.6, 0, 0],
      [-0.1, 0, 0],
      [-0.7, 1.9, 0.8],
      [-1.9, 1.3, 1],
      [1.5, 0, 9],
      [-1.6, 0.25, 9],
      [-1.6, 0, 9],
    ]);
    return sprites(
      { aO: [4, O], aC: [3, C] },
      `attribute vec4 aO; attribute vec3 aC; attribute float aW; varying vec3 vC; uniform float uShow;
      vec3 at(float t){ return vec3(sin(t * .31) * 20. + sin(t * .83) * 7., 9. + sin(t * .7) * 4. + sin(t * 2.3) * 1.5, cos(t * .27) * 20. + cos(t * .91) * 7.); }
      void main(){ float t = uTime + aO.w, f = sin(t * 15.) * .5 + .45; vec3 a = at(t), v = at(t + .1) - a; vec2 d = normalize(v.xz + 1e-3); vec3 p = position * uShow; float z = p.z; p.z = z * cos(f * 1.25); p.y += abs(z) * sin(f * 1.25);
        vC = aW > 5. ? vec3(.05, .04, .05) : aC * mix(1., .5, smoothstep(.6, 1., aW)) * (.75 + .25 * f); gl_Position = projectionMatrix * viewMatrix * vec4(aO.xyz + a + vec3(d.x * p.x - d.y * p.z, p.y, d.y * p.x + d.x * p.z), 1.); }`,
      'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }',
      { uniforms: uFly, base },
    );
  }
  // Halos: soft additive discs that face the screen (flat 0) or lie on the ground (flat 1). gate: follows the portal flare.
  function halos(list) {
    const O = [],
      C = [],
      K = [],
      c = new T.Color();
    list.forEach((h, i) => {
      O.push(...h.at);
      c.set(h.color);
      C.push(c.r * h.k, c.g * h.k, c.b * h.k);
      K.push(h.size, h.flat ? 1 : 0, h.gate ? 1 : 0, i * 1.7);
    });
    const o = sprites(
      { aO: [3, O], aC: [3, C], aK: [4, K] },
      `attribute vec3 aO, aC; attribute vec4 aK; varying vec2 vU; varying vec3 vC; uniform float uFlare, uBoss, uLamp;
      void main(){ vU = uv * 2. - 1.; vC = (aK.z > .5 ? mix(aC, vec3(aC.b, aC.b * .10, aC.b * .01) * .8, uBoss) : aC) * (aK.z > .5 ? .85 + .15 * sin(uTime * 1.6) + 1.6 * uFlare : .9 + .07 * sin(uTime * 2.3 + aK.w) + .05 * sin(uTime * 7.1 + aK.w * 3.)) * (aK.z > .5 ? 1. : uLamp);
        vec4 mv; if (aK.y > .5) mv = viewMatrix * vec4(aO + vec3(position.x, 0., position.y) * aK.x, 1.); else { mv = viewMatrix * vec4(aO, 1.); mv.xy += position.xy * aK.x; mv.z += 6.; } gl_Position = projectionMatrix * mv; }`,
      'varying vec2 vU; varying vec3 vC; void main(){ float r = length(vU), a = max(0., 1. - r); gl_FragColor = vec4(vC * (a * a * .7 + pow(a, 6.) * .5), 1.); }',
      { uniforms: { ...uGate, ...uLampU }, add: true },
    );
    o.renderOrder = 6;
    return o;
  }
  // THE lantern: a living flame in the chamber of the great tower, its halo, slow rays and rising sparks. uLit is what the
  // lives left of it, uGlory flares when a wave is cleared.
  function lanternLight() {
    const L = TW_.c,
      O = [],
      K = [];
    [[0, 0], [1, 0], [2, 0], ...Array.from({ length: 12 }, (_, i) => [3, i / 12])].forEach((k) => {
      O.push(L[0], L[3] + 14, L[1]);
      K.push(...k);
    });
    const o = sprites(
      { aO: [3, O], aK: [2, K] },
      `attribute vec3 aO; attribute vec2 aK; varying vec2 vU; varying vec3 vK; uniform float uLit, uGlory;
      void main(){ vU = uv * 2. - 1.; float t = fract(aK.y + uTime * .16), l = clamp(uLit, 0., 1.5), sz = aK.x < .5 ? 0. : aK.x < 1.5 ? 74. * (.45 + .55 * l) + 26. * uGlory : aK.x < 2.5 ? 210. * (.4 + .6 * l) + 110. * uGlory : 2.6 * (1. - t); vec4 mv = modelViewMatrix * vec4(aO, 1.);
        if (aK.x < .5) mv.xy += position.xy * vec2(13., 21.) * (.42 + .5 * l + .3 * uGlory) + vec2(sin(uTime * 2.1) * .25, 1.); else mv.xy += position.xy * sz;
        if (aK.x > 2.5) mv.xy += vec2(sin(aK.y * 40. + t * 5.) * (3. + 9. * t), t * (26. + 30. * uGlory)); mv.z += aK.x < .5 ? 1. : aK.x < 1.5 ? 12. : aK.x < 2.5 ? -10. : 14.;
        vK = vec3(aK.x, t, l); gl_Position = projectionMatrix * mv; }`,
      `varying vec2 vU; varying vec3 vK; uniform float uGlory; void main(){ float r = length(vU), a; vec3 c = mix(vec3(1.0, .30, .06), vec3(1.25, .74, .28), smoothstep(.1, .8, vK.z));
        if (vK.x < .5) { vec2 q = vU; q.x += (w3noise(vec2(q.y * 1.6 - uTime * 2.2, 3.)) - .5) * .5 * (q.y + 1.); float w = .62 * (1. - pow(clamp(q.y * .5 + .5, 0., 1.), 1.6)) * smoothstep(-1., -.62, q.y) + .001, e = abs(q.x) / w; a = smoothstep(1., .25, e); c = mix(c * 1.7, vec3(3.4, 2.7, 1.5), smoothstep(.75, .0, e) * smoothstep(.7, -.6, q.y)); a *= smoothstep(.02, .2, vK.z); }
        else if (vK.x < 1.5) a = (pow(max(0., 1. - r), 2.4) * .46 + pow(max(0., 1. - r), 9.) * .7) * (.93 + .07 * sin(uTime * 3.1 + sin(uTime * 1.7) * 2.)) * vK.z * (1. + .35 * uGlory);
        else if (vK.x < 2.5) { float an = atan(vU.y, vU.x), ray = pow(.5 + .5 * sin(an * 7. + uTime * .13), 3.) * .6 + pow(.5 + .5 * sin(an * 11. - uTime * .19 + 2.), 4.) * .5; a = ray * pow(max(0., 1. - r), 2.) * smoothstep(.02, .14, r) * (.13 * vK.z + .20 * uGlory); }
        else a = pow(max(0., 1. - r), 2.) * 2.2 * smoothstep(0., .1, vK.y) * smoothstep(1., .5, vK.y) * (.35 * vK.z + uGlory);
        gl_FragColor = vec4(c * a, 1.); }`,
      { uniforms: uLan, add: true },
    );
    o.renderOrder = 7;
    return o;
  }
  // Shafts of sunlight that fall between the trees of Thornwood, and through the haze over the throne.
  function shafts(list) {
    const O = [],
      K = [];
    list.forEach(([x, y, z], i) => {
      O.push(x, y, z);
      K.push(rnd(i, 240), rnd(i, 241), rnd(i, 242));
    });
    const o = sprites(
      { aO: [3, O], aK: [3, K] },
      `attribute vec3 aO, aK; varying vec2 vU; varying vec3 vK; uniform vec3 uSunTo; void main(){ vU = vec2(position.x * 2., position.y + .5); vK = aK; vec4 a = viewMatrix * vec4(aO, 1.), b = viewMatrix * vec4(aO + uSunTo * (95. + 45. * aK.x), 1.), m = mix(a, b, vU.y); vec2 d = normalize(b.xy - a.xy);
        m.xy += vec2(-d.y, d.x) * position.x * (13. + 15. * aK.y) * mix(1.25, .7, vU.y); m.z += 5.; gl_Position = projectionMatrix * m; }`,
      `varying vec2 vU; varying vec3 vK; uniform float uShaft; void main(){ float e = 1. - vU.x * vU.x, n = .35 + .9 * w3noise(vec2(vU.x * 2.6 + vK.z * 30. + uTime * .05, vK.x * 9.)) * (.7 + .6 * w3noise(vec2(vU.x * 7. - uTime * .07, vK.y * 20.)));
        float a = e * e * n * smoothstep(0., .22, vU.y) * pow(1. - vU.y, .8) * (.72 + .28 * sin(uTime * .35 + vK.z * 6.28)); gl_FragColor = vec4(vec3(1.25, .86, .38) * a * .30 * uShaft, 1.); }`,
      { uniforms: { uSunTo: { value: W.sunDir }, uShaft }, add: true },
    );
    o.renderOrder = 6;
    return o;
  }
  const uShaft = { value: 1 },
    uErupt = { value: 0 }, // 0..1: how awake the mountain of Cinderpeak is (W3.event in island_events.js)
    uBurst = { value: 99 }; // seconds since it burst
  // The plume of the mountain: rolling smoke lit from the crater, and sparks.
  function plume(at) {
    const K = [];
    for (let i = 0; i < 26; i++) K.push(i / 26, 0, rnd(i, 230), rnd(i, 231));
    for (let i = 0; i < 18; i++) K.push(i / 18, 1, rnd(i, 232), rnd(i, 233));
    for (let i = 0; i < 64; i++) K.push(i / 64, 2, rnd(i, 234), rnd(i, 235)); // the throw at the start of an eruption
    const o = sprites(
      { aK: [4, K] },
      `attribute vec4 aK; uniform float uErupt, uBurst; varying vec2 vU; varying vec4 vK; void main(){ vU = uv * 2. - 1.;
        if (aK.y > 1.5) { float a = uBurst - aK.x * aK.x * 2.6, len = 1.5 + .9 * aK.w, u = a / len; vK = vec4(clamp(u, 0., 1.), 2., aK.z * 40., 0.); if (u < 0. || u > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float an = aK.z * 6.2832, sp = 12. + 34. * aK.w; vec3 q = vec3(${at.map((v) => v.toFixed(2)).join(',')}) + vec3(cos(an) * sp * a, (74. + 62. * fract(aK.z * 7.3)) * a - 62. * a * a, sin(an) * sp * a); vec4 m = viewMatrix * vec4(q, 1.); m.xy += position.xy * (7. + 6. * fract(aK.w * 5.1)) * (1. - .45 * u); m.z += 10.; gl_Position = projectionMatrix * m; return; }
        float t = fract(aK.x + uTime * (aK.y > .5 ? .16 : .022)); vec3 p = vec3(${at.map((v) => v.toFixed(2)).join(',')});
        p.y += aK.y > .5 ? (t * (34. + 26. * aK.z) - t * t * 20.) * (1. + 2.6 * uErupt) : t * 96.; vec2 w = vec2(1., -.4) * pow(t, 1.35) * (aK.y > .5 ? 18. : 120.); p.xz += w + (aK.zw - .5) * (aK.y > .5 ? 34. * t * (1. + 2.4 * uErupt) : 12. + 26. * t); vec4 mv = viewMatrix * vec4(p, 1.);
        mv.xy += position.xy * (aK.y > .5 ? 3.4 * (1. - t) * (1. + 1.7 * uErupt) : (24. + 74. * t) * (1. + .45 * uErupt)); mv.z += 8.; vK = vec4(t, aK.y, aK.z * 40., 0.); gl_Position = projectionMatrix * mv; }`,
      `uniform float uErupt; varying vec2 vU; varying vec4 vK; void main(){ float r = length(vU), t = vK.x; if (vK.y > 1.5) { float n = w3noise(vU * 1.6 + vK.z), d = r + (n - .5) * .5, a = smoothstep(.72, .6, d); if (a < .01) discard; gl_FragColor = vec4(mix(mix(vec3(3.2, 1.4, .25), vec3(1.6, .22, .03), smoothstep(.15, .5, d + .5 * t)), vec3(.10, .04, .04), smoothstep(.55, 1., t + .3 * n)), a * smoothstep(1., .9, t)); return; }
        if (vK.y > .5) { float a = pow(max(0., 1. - r), 2.) * smoothstep(1., .6, t); gl_FragColor = vec4(vec3(3.2, 1.1, .2), a); return; }
        float n = w3fbm(vU * 1.5 + vK.z + vec2(0., -uTime * .06)), n2 = w3noise(vU * 4. + vK.z * 2.), a = smoothstep(1., .25, r + (n - .5) * 1.1) * smoothstep(0., .06, t) * smoothstep(1., .35, t) * .42; float lit = clamp(.5 - vU.x * .45 + vU.y * .35 + (n - .5) * 1.2 + (n2 - .5) * .3, 0., 1.);
        gl_FragColor = vec4(mix(vec3(.15, .115, .16), vec3(.72, .50, .44), lit) + vec3(1.5, .34, .05) * exp(-t * mix(9., 2.6, uErupt)) * (1. + uErupt) * (1. - lit * .5), a); }`,
      { uniforms: { uErupt, uBurst } },
    );
    o.renderOrder = 7;
    return o;
  }
  // Threads of light that crawl along the road out of the gate when a wave begins. uThread: seconds since then.
  function threads(points) {
    const P = [],
      K = [],
      reach = 7.5 * U,
      W2 = 0.62 * U;
    let s = 0;
    for (let i = 0; i < points.length - 1 && s < reach; i++) {
      const a = points[i],
        b = points[i + 1],
        L = Math.hypot(b.x - a.x, b.y - a.y) * U,
        dx = ((b.x - a.x) * U) / L,
        dz = ((b.y - a.y) * U) / L,
        n = Math.ceil(L / 8),
        t0 = i ? -W2 : 0,
        t1 = L + W2; // legs overlap at a corner
      const at = (d, v) => {
        P.push(a.x * U + dx * d - dz * v, -0.2, a.y * U + dz * d + dx * v);
        K.push(s + d, v / W2);
      };
      for (let k = 0; k < n; k++) {
        const d0 = t0 + ((t1 - t0) * k) / n,
          d1 = t0 + ((t1 - t0) * (k + 1)) / n;
        at(d0, -W2);
        at(d0, W2);
        at(d1, -W2);
        at(d1, -W2);
        at(d0, W2);
        at(d1, W2);
      }
      s += L;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('aK', new T.Float32BufferAttribute(K, 2));
    const m = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -40,
      uniforms: { ...W.uniforms, ...uGate },
      vertexShader:
        'attribute vec2 aK; varying vec2 vK; varying vec3 vW; void main(){ vK = aK; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `${W.GLSL} varying vec2 vK; varying vec3 vW; uniform float uThread, uBoss;
        void main(){ float head = 235. * (1. - exp(-uThread * .85)), life = exp(-max(uThread - 2.6, 0.) * 1.1), s = vK.x; if (s > head) discard; float a = 0.;
          vec2 q = vW.xz * .055; float wob = w3fbm(q * 1.6 + uTime * .06) - .5;
          for (int i = 0; i < 3; i++) { float f = float(i), n = w3fbm(q * (1. + f * .55) + vec2(f * 9., -uTime * .10) + wob * .6), e = abs(n - .47); a += (smoothstep(.020, .0, e) + smoothstep(.075, .0, e) * .20) * (1. - f * .25); } // veins
          float front = smoothstep(46., 0., head - s), pulse = .5 + .5 * smoothstep(.55, 1., sin(s * .06 - uTime * 6.));
          a *= smoothstep(1., .45, abs(vK.y)) * (.35 + pulse * .5 + front * 1.5) * smoothstep(240., 60., s) * smoothstep(0., 16., s);
          a += smoothstep(9., 0., head - s) * smoothstep(1., .2, abs(vK.y)) * .35 * smoothstep(235., 120., s);
          a = min(a * life, 1.4); gl_FragColor = vec4(mix(vec3(.62, .15, 1.95), vec3(2.3, .30, .06), uBoss) * a, min(.85, a * 1.1)); }`,
    });
    const o = new T.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = 4;
    o.visible = false;
    return o;
  }
  // The ground splits open round the gate while a boss comes through.
  function cracks() {
    const m = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -40,
      uniforms: { ...W.uniforms, ...uGate },
      vertexShader:
        'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `${W.GLSL} varying vec2 vP; uniform float uBoss;
        void main(){ float r = length(vP * vec2(1., .92)), grow = uBoss * 66.; if (r > grow) discard; float a = atan(vP.y, vP.x), n = w3fbm(vP * .05 + 4.);
          float k = 0.; for (int i = 0; i < 2; i++) { float N = i == 0 ? 7. : 13., q = a / 6.28318 * N + (n - .5) * 2.4 + float(i) * .37, w = (i == 0 ? .055 : .035) * (1.1 - r / 70.) * N * .5 / max(r * .09, 1.); k = max(k, smoothstep(w, 0., abs(fract(q) - .5)) * step(w3hash(vec2(floor(q), float(i))), .85) * smoothstep(grow, grow * .55, r + n * 14.)); }
          float side = smoothstep(.018, .0, abs(w3fbm(vP * .085 + 20.) - .47)) * smoothstep(grow * .8, 4., r) * .5; k = max(k, side);
          float hot = .75 + .25 * sin(uTime * 2.6 - r * .12); gl_FragColor = vec4((vec3(2.6, .42, .07) * k * hot + vec3(.30, .035, .01) * smoothstep(grow, 0., r)) * smoothstep(0., .25, uBoss), min(.9, k * 1.3) * smoothstep(0., .25, uBoss)); }`,
    });
    const o = new T.Mesh(new T.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), m);
    o.position.set(GX + 6, 4, 0);
    o.frustumCulled = false;
    o.renderOrder = 4;
    o.visible = false;
    return o;
  }
  // A shaft of light over the gate, taller than any tower, so the spawn can always be found.
  function shaft() {
    const m = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { ...W.uniforms, ...uGate },
      vertexShader: `varying vec2 vU; void main(){ vU = vec2(position.x * 2., position.y + .5); vec4 mv = modelViewMatrix * vec4(${GX}., 40. + vU.y * 120., 0., 1.); mv.x += position.x * mix(34., 58., vU.y); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${W.GLSL} varying vec2 vU; uniform float uFlare, uBoss; void main(){ float e = 1. - abs(vU.x), n = .6 + .8 * w3noise(vec2(vU.x * 5. + 3., vU.y * 3. - uTime * .5));
        float a = (e * e * .55 + pow(e, 8.) * .5) * n * smoothstep(0., .18, vU.y) * pow(1. - vU.y, 1.4) * (.62 + .9 * uFlare + .4 * uBoss); gl_FragColor = vec4(mix(vec3(.55, .20, 1.45), vec3(1.6, .2, .04), uBoss) * a, 1.); }`,
    });
    const o = new T.Mesh(new T.PlaneGeometry(1, 1), m);
    o.frustumCulled = false;
    o.renderOrder = 7;
    return o;
  }
  // Violet motes that are drawn out of the portal and rise.
  function motes() {
    const A = [];
    for (let i = 0; i < 26; i++) A.push(rnd(i, 80), rnd(i, 81), rnd(i, 82), rnd(i, 83));
    return sprites(
      { aM: [4, A] },
      `attribute vec4 aM; varying vec2 vU; varying float vA; uniform float uFlare;
      void main(){ vU = uv * 2. - 1.; float t = fract(aM.x + uTime * (.1 + .08 * aM.w)); vec3 p = vec3(${GX + 2}. + t * (12. + 9. * aM.y), 2. + aM.z * 26. + t * t * 20., (aM.y - .5) * 24. + sin(uTime * .9 + aM.w * 20.) * 2.5);
        vA = smoothstep(0., .15, t) * (1. - smoothstep(.5, 1., t)) * (.7 + uFlare); vec4 mv = modelViewMatrix * vec4(p, 1.); mv.xy += position.xy * (1.3 + aM.w * 1.6 + uFlare); gl_Position = projectionMatrix * mv; }`,
      'varying vec2 vU; varying float vA; uniform float uBoss; void main(){ float a = max(0., 1. - length(vU)); gl_FragColor = vec4(mix(vec3(1.3, .5, 2.6), vec3(3., .6, .12), uBoss) * a * a * vA * 1.6, 1.); }',
      { uniforms: uGate, add: true },
    );
  }

  // Wisps: ribbons of light that wind out of the portal and fade over the road.
  function wisps() {
    const P = [],
      K = [],
      n = 40;
    for (let i = 0; i < 7; i++)
      for (let j = 0; j < n; j++)
        for (const [a, b] of [
          [0, -1],
          [1, -1],
          [0, 1],
          [1, -1],
          [1, 1],
          [0, 1],
        ]) {
          P.push((j + a) / n, b, 0);
          K.push(i, rnd(i, 95), rnd(i, 96));
        }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('aK', new T.Float32BufferAttribute(K, 3));
    const m = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { ...W.uniforms, ...uGate },
      vertexShader: `${W.GLSL} attribute vec3 aK; uniform float uFlare; varying vec3 vK;
        vec3 at(float s){ float a = aK.x * .9 + uTime * (.35 + .2 * aK.y) + s * (2.2 + aK.z * 2.), r = 12. * (1. - s * .45) + sin(s * 7. + uTime + aK.x) * 1.5; return vec3(${GX + 1}. + s * (17. + 9. * aK.y + 10. * uFlare), 21. + sin(a) * r * 1.25 + s * s * 9., cos(a) * r); }
        void main(){ float s = position.x; vec4 a = modelViewMatrix * vec4(at(s), 1.), b = modelViewMatrix * vec4(at(s + .02), 1.); vec2 d = normalize(b.xy - a.xy + 1e-4);
          a.xy += vec2(-d.y, d.x) * position.y * (.2 + .75 * sin(3.1416 * s)); vK = vec3(s, position.y, aK.y); gl_Position = projectionMatrix * a; }`,
      fragmentShader: `${W.GLSL} varying vec3 vK; uniform float uFlare, uBoss; void main(){ float f = 1. - abs(vK.y), run = .35 + .65 * smoothstep(.35, .8, w3noise(vec2(vK.x * 5. - uTime * 1.4, vK.z * 30.))); gl_FragColor = vec4(mix(vec3(.6, .2, 1.5), vec3(1.7, .24, .06), uBoss) * f * f * run * smoothstep(0., .12, vK.x) * pow(1. - vK.x, 1.3) * (.75 + 1.3 * uFlare), 1.); }`,
    });
    const o = new T.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = 7;
    return o;
  }

  // ---------- placing ----------
  const yawOf = (a, b) => Math.atan2(-(b.y - a.y), b.x - a.x);
  // Both landmarks grow upward far more than sideways: the tiles beside them can be built on.
  const GATE = [1.1, 1.42, 1.06],
    KEEP = [1.08, 1.36];
  function place(game) {
    const lanes = game.path.lanes || [game.path],
      p = game.path.points,
      n = p.length,
      z = p[n - 1],
      glow = [],
      seed = (game.mapSeed || 0) >>> 0;
    GATES.forEach((G, i) => {
      const q = lanes[i] && lanes[i].points;
      G.on = G.group.visible = !!q;
      if (!q) {
        if (S['threads' + i]) S['threads' + i].visible = false;
        if (S['halos' + i]) S['halos' + i].visible = false;
        return;
      }
      W.pos(q[0].x, q[0].y, 0, G.group.position);
      G.group.position.y = -0.6;
      G.group.rotation.y = yawOf(q[0], q[1]);
      G.group.scale.set(...GATE);
    });
    W.pos(z.x, z.y, 0, S.keep.position);
    S.keep.position.y = -0.6;
    {
      const dx = z.x - p[n - 2].x,
        dz = z.y - p[n - 2].y,
        k = Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 0 : 1) : dz >= 0 ? 2 : 3; // turned, and mirrored where needed, so that the great gate is on a side the camera sees
      S.keep.rotation.y = [0, Math.PI, -Math.PI / 2, Math.PI / 2][k];
      S.keep.scale.set(KEEP[0], KEEP[1], KEEP[0] * [1, -1, -1, 1][k]);
    }
    dress();
    S.keep.updateMatrixWorld(true);
    const from = (g, x, y, q) => new T.Vector3(x, y, q).applyMatrix4(g.matrixWorld).toArray();
    GATES.forEach((G, i) => {
      if (!G.on) return;
      uGate = G.u;
      const o = G.group;
      o.updateMatrixWorld(true);
      swap('threads' + i, threads(lanes[i].points));
      swap(
        'halos' + i,
        halos([
          { at: from(o, 22, 5, 0), color: 0x9a50ff, k: 0.6, size: 92, flat: 1, gate: 1 },
          { at: from(o, GX, 68, 0), color: 0x9a50ff, k: 0.5, size: 66, gate: 1 },
          { at: from(o, GX + 3, 24, 0), color: 0x9048ff, k: 0.16, size: 88, gate: 1 },
        ]),
      );
    });
    uGate = GATES[0].u;
    glow.push(
      { at: from(S.keep, -1, 0.2, 17), color: 0xff9a40, k: 0.6, size: 46, flat: 1 },
      { at: from(S.keep, 0, 5, 6), color: 0xffa850, k: 0.4, size: 96, flat: 1 },
      { at: from(S.keep, -1, 12, 12), color: 0xff9a40, k: 0.16, size: 44 },
      { at: from(S.keep, 0, 46, 7), color: 0xff8a50, k: 0.12, size: 40 },
      { at: from(S.keep, -9.6, 6, 21), color: 0xff9a40, k: 0.3, size: 17 },
      { at: from(S.keep, 13.4, 6, 17.4), color: 0xff9a40, k: 0.3, size: 17 },
    );
    const mark = S.marks[W.biome];
    S.lights.forEach(([x, y, q2, size], i) => {
      if (i > 1 || !mark) glow.push({ at: [x, y, q2], color: 0xffa050, k: 0.42, size });
    }); // the first two are the mill's
    if (mark)
      for (const [x, y, q2, size, color] of mark.lights)
        glow.push({
          at: [x + S.markAt[0], y, q2 + S.markAt[1]],
          color: color || (mark.hot ? 0xff6a20 : 0xffa850),
          k: 0.5,
          size,
        });
    if (W.biome !== 'throne')
      glow.push(
        { at: S.lampAt, color: 0xffc070, k: 0.7, size: 46 },
        { at: S.lampAt, color: 0xffc070, k: 0.09, size: 130 },
      );
    // Lamp posts: on straight stretches of the road, at its edge, about every five tiles, on alternating sides.
    const list = [],
      cells = [...(game.path.cells.keys ? game.path.cells.keys() : game.path.cells)].map((k) =>
        k.split(',').map(Number),
      ),
      ends = [...lanes.map((l) => l.points[0]), z],
      spans = new Set((game.path.spans || []).map((q) => q.c + ',' + q.r)),
      has = (c, r) => game.path.cells.has(c + ',' + r);
    S.lampPts = [];
    let since = 2 + (seed % 2),
      side = seed % 3 ? 1 : -1;
    cells.forEach(([c, r], i) => {
      since++;
      if (
        since < 5 ||
        spans.has(c + ',' + r) ||
        (lanes.length > 1
          ? ends.some((q) => Math.hypot(q.x - c - 0.5, q.y - r - 0.5) < 2.2)
          : i < 2 || i > cells.length - 3)
      )
        return;
      const alongX = has(c - 1, r) && has(c + 1, r) && !has(c, r - 1) && !has(c, r + 1),
        alongY = has(c, r - 1) && has(c, r + 1) && !has(c - 1, r) && !has(c + 1, r);
      if (!alongX && !alongY) return;
      const x = c + 0.5 + (alongY ? side * 0.5 : 0),
        y = r + 0.5 + (alongX ? side * 0.5 : 0),
        yaw = alongX ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : side > 0 ? Math.PI : 0;
      list.push({ x, y, yaw, lift: 0.4 });
      const q = W.pos(x, y, 14.8),
        lx = q.x + Math.cos(yaw) * 4,
        lz = q.z - Math.sin(yaw) * 4;
      glow.push(
        { at: [lx, q.y, lz], color: 0xffa648, k: 0.5, size: 20 },
        { at: [lx, 0.2, lz], color: 0xff9a40, k: 0.26, size: 40, flat: 1 },
      );
      S.lampPts.push(lx, q.y, lz);
      since = 0;
      side = -side;
    });
    if (S.lamps) {
      S.lamps.removeFromParent();
      S.lamps.dispose();
    }
    S.lamps = W.instances(S.lampGeo, W.mergedMat(), list);
    W.scene.add(S.lamps);
    swap('halos', halos(glow));
  }
  // What the island does to the masonry and to the sea around it (W.look).
  function placeShafts(game) {
    const n = W.look(W.biome).shafts || 0,
      at = [],
      from = Object.keys(BLOCKS)
        .filter((k) => BLOCKS[k] === (W.biome === 'throne' ? 'rock' : 'forest'))
        .map((k) => k.split(',').map(Number))
        .sort((a, b) => hash(a[0], a[1], 77) - hash(b[0], b[1], 77));
    for (const [c, r] of from) {
      if (at.length >= n) break;
      if (at.every(([x, , z]) => Math.hypot(x / U - c, z / U - r) > 2)) {
        const q = W.pos(c + 0.9, r + 0.9, 2);
        at.push([q.x, q.y, q.z]);
      }
    }
    swap('shafts', shafts(at));
    S.shafts.visible = at.length > 0;
  }
  const leavesOf = (s, biome) => (W.look(biome).ivy || IVY)[s];
  function dress() {
    const look = W.look(W.biome),
      c = new T.Color(),
      base = new T.Color(0x9a92a2);
    if (look.gate) {
      c.set(look.gate[0]);
      uDress.uGateT.value.set(c.r / base.r, c.g / base.g, c.b / base.b);
    } else uDress.uGateT.value.set(1, 1, 1);
    uKeep.uKeepT.value.set(...(look.keep || [1, 1, 1]));
    c.set(look.roof || 0);
    uKeep.uRoofT.value.set(c.r, c.g, c.b, look.roof ? 1 : 0);
    uSeaL.uSeaT.value.set(...(look.sea || [1, 1, 1]));
    c.set(look.seaTop || 0);
    uSeaL.uSeaG.value.set(c.r, c.g, c.b, look.seaTop ? 1 : 0);
    uLan.uLit.value = 1;
    S.ivy = null;
    const mark = S.marks[W.biome];
    uSeaL.uNoMill.value = mark ? 1 : 0;
    S.mill.visible = !mark;
    S.beam.visible = W.biome !== 'throne';
    for (const k in S.marks) if (S.marks[k].mesh) S.marks[k].mesh.visible = S.marks[k] === mark;
    S.plume.visible = W.biome === 'cinderpeak';
    uErupt.value = 0;
    S.shards.visible = W.biome === 'throne';
    // Foam rings: the mill's belong to what stands in its place.
    const d = S.dummy;
    S.foamList.forEach(([x, z0, r], i) => {
      const near =
          mark &&
          (Math.hypot(x - S.millXZ[0], z0 - S.millXZ[1]) < 40 || Math.hypot(x - S.markAt[0], z0 - S.markAt[1]) < 104),
        own = mark && i === S.foamList.length - 1,
        k = own ? mark.foam * 1.75 : near || i === S.foamList.length - 1 ? 0.001 : r;
      d.position.set(x, W.SEA + 1.2, z0);
      d.rotation.set(0, i, 0);
      d.scale.set(k, 1, k);
      d.updateMatrix();
      S.foam.setMatrixAt(i, d.matrix);
    });
  }
  function placeButterflies(game) {
    const list = [];
    for (let k = 0; k < 2 && list.length < 9; k++)
      for (const key of game.owned.size ? game.owned : []) {
        const [c, r] = key.split(',').map(Number);
        if (
          list.length >= 9 ||
          BLOCKS[key] ||
          RUINS.has(key) ||
          GROUNDS.has(key) ||
          game.path.cells.has(key) ||
          hash(c, r, 70) < (k ? 0.6 : 0.86)
        )
          continue; // the flower tiles
        list.push(W.pos(c + 0.5, r + 0.5));
      }
    swap('flies', butterflies(list));
  }

  // A click on the sea at a map point (world px): a boat there hops and rings its bell.
  W3.pokeSea = (sx, sy) => {
    const m = S.boats && S.boats.instanceMatrix.array;
    for (let i = 0; m && i < BOATS.length; i++) {
      const p = proj(m[i * 16 + 12] / U, m[i * 16 + 14] / U);
      if (Math.abs(p.sx - sx) > 22 || Math.abs(p.sy - 0.866 * (W.SEA + 12) - sy) > 24) continue;
      BOATS[i].hop = 1;
      return 'boat';
    }
    return '';
  };
  W3.register('landmarks', {
    init(w) {
      W = w;
      T = W.T;
      U = W.U;
      for (const k in uIvy) uIvy[k].value = new T.Color();
      uFlock.uAt.value = new T.Vector3();
      uFlock.uDir.value = new T.Vector2(1, 0);
      const mesh = (geo, mat, parent, shadow = true) => {
        const m = new T.Mesh(geo, mat);
        m.castShadow = shadow;
        m.receiveShadow = true;
        m.frustumCulled = false;
        parent.add(m);
        return m;
      };
      uDress.uGateT.value = new T.Vector3(1, 1, 1);
      uKeep.uRoofT.value = new T.Vector4();
      uKeep.uKeepT.value = new T.Vector3(1, 1, 1);
      uSeaL.uSeaT.value = new T.Vector3(1, 1, 1);
      uSeaL.uSeaG.value = new T.Vector4();
      S.keep = new T.Group();
      W.scene.add(S.keep);
      // The gate: runes breathe and flare with the portal; moss sits on the stone.
      S.gateGeo = gateModel();
      S.crownGeo = gateCrown();
      GATES.forEach((G, gi) => {
        uGate = G.u;
        G.group = new T.Group();
        W.scene.add(G.group);
        const gm = surfMat({
          key: 'lm-gate',
          uniforms: { ...G.u, ...uDress },
          fragPars: 'uniform float uFlare, uBoss; uniform vec3 uGateT;',
          frag: `${GRAIN} if (vSurf.z < .2) diffuseColor.rgb *= uGateT; if (vSurf.z > .5) diffuseColor.rgb *= 1. - .92 * uBoss; if (vSurf.z < .2) { diffuseColor.rgb *= .7 + .55 * gr; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.075, .12, .03), smoothstep(.5, .68, w3noise(vW3P.xz * .19 + vW3P.y * .12) + vW3N.y * .16) * .62); }`,
          emissive:
            'totalEmissiveRadiance *= .62 + .3 * sin(uTime * 1.5 - vW3P.y * .13) + 1.3 * uFlare; totalEmissiveRadiance = mix(totalEmissiveRadiance, dot(totalEmissiveRadiance, vec3(.4)) * vec3(1.5, .13, .02), uBoss); if (vSurf.z < .2) totalEmissiveRadiance += vec3(.05, .012, .13) * uFlare;',
        });
        G.stone = mesh(gi ? W.twin(S.gateGeo) : S.gateGeo, gm, G.group);
        W.trim(G.stone);
        G.crown = mesh(S.crownGeo, gm, G.group);
        G.portal = portal();
        G.portal.position.set(GX + 1, -1, 0);
        G.portal.frustumCulled = false;
        G.cracks = cracks();
        G.group.add(G.portal, motes(), wisps(), shaft(), G.cracks);
        G.group.visible = !gi;
      });
      uGate = GATES[0].u;
      S.gate = GATES[0].group;
      S.gate2 = GATES[1].group;
      S.portal = GATES[0].portal;
      this.gates = GATES;

      // The keep: cracks and soot grow with uDmg, a red pulse answers a lost life.
      const km = surfMat({
        key: 'lm-keep',
        uniforms: uKeep,
        fragPars: 'uniform float uHurt, uDmg, uFire, uWin, uFallen; uniform vec4 uRoofT; uniform vec3 uKeepT;',
        frag: `${GRAIN} if (vSurf.z < .1 && vSurf.y < .5) { if (uRoofT.a > .5 && diffuseColor.b > diffuseColor.r * 1.6) diffuseColor.rgb = uRoofT.rgb * (dot(diffuseColor.rgb, vec3(.3, .5, .2)) / .11); else diffuseColor.rgb *= uKeepT; } diffuseColor.rgb *= mix(vec3(1.), vec3(.95, .3, .26), uHurt); if (vSurf.z < .1 && vSurf.y < .5) { diffuseColor.rgb *= .76 + .46 * gr;
          if (uDmg > .01) { vec2 q = vec2(vW3P.x - vW3P.z, vW3P.y * 1.3); float ck = abs(w3fbm(q * .11 + 3.) - .47); diffuseColor.rgb *= mix(1., .12, smoothstep(.02 + .012 * uDmg, .006, ck) * uDmg);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.035, .03, .035), uDmg * .6 * smoothstep(.45, .75, w3noise(q * .07 + 9.) + vW3P.y * .003)); } }`,
        emissive:
          'if (uDmg > .01) totalEmissiveRadiance *= 1. - uDmg * .45 * step(.5, w3noise(vec2(uTime * 6., floor(vW3P.y * .12) * 7.))); totalEmissiveRadiance *= (1. - .94 * uFallen) * (1. + .5 * uWin); totalEmissiveRadiance += vec3(.6, .012, .008) * uHurt * (.35 + .65 * smoothstep(0., 60., vW3P.y)); if (uFallen > .01) { float cr = abs(w3fbm(vec2(vW3P.x - vW3P.z, vW3P.y * 1.3 - uTime * 1.2) * .06 + 9.) - .47); totalEmissiveRadiance += vec3(.42, .10, 1.1) * smoothstep(.04, 0., cr) * smoothstep(70., 0., vW3P.y) * uFallen; }',
      });
      W.trim(mesh(keepModel(), km, S.keep), { when: () => !S.fall && !uKeep.uFell.value });
      mesh(clothGeo(KW), clothMat(), S.keep);
      mesh(glassGeo(), glassMat(), S.keep, false);
      S.lantern = lanternLight();
      S.keep.add(keepSmoke(), S.lantern);
      S.top = mesh(towerTop(), km, S.keep);
      S.top.position.set(TW_.a[0], CUT, TW_.a[1]);
      S.rubble = mesh(rubbleModel(), km, S.keep);
      S.scaffold = mesh(scaffoldModel(), km, S.keep);
      S.gardens = [0, 1, 2, 3].map((i) => {
        const k = gardenMats(),
          o = mesh(gardenModel(i), k.mat, S.keep);
        o.customDepthMaterial = k.depth;
        o.userData.side = k.side;
        return o;
      });
      const crew = (guard, n) => {
        const o = new T.InstancedMesh(
          folkModel(guard),
          W.mergedMat({
            key: 'lm-folk',
            vert: '\n#ifdef USE_INSTANCING_COLOR\nif (aSurf.w > .5) vColor.rgb = color.rgb;\n#endif\n',
          }),
          n,
        );
        o.castShadow = true;
        o.frustumCulled = false;
        S.keep.add(o);
        return o;
      };
      S.guards = crew(true, GUARDS.length);
      S.folk = crew(false, FOLK.length);
      const tint = new T.Color();
      GUARDS.forEach((_, i) => S.guards.setColorAt(i, tint.set(0xb83238)));
      FOLK.forEach((f, i) => S.folk.setColorAt(i, tint.set(f.c)));
      S.glory = glory();
      S.keep.add(S.glory);

      const IVYP = 'uniform vec3 uLeafA, uLeafB, uLeafA0, uLeafB0;',
        IVYF =
          'diffuseColor.rgb *= mix(mix(uLeafA0, uLeafA, w3sK), mix(uLeafB0, uLeafB, w3sK), smoothstep(.35, .65, w3noise(vW3P.xy * .22 + vW3P.z * .2)));',
        IVYV = 'transformed.xz += vec2(.8, .5) * sin(uTime * 2.4 + position.y * .7 + position.z) * (.1 + uWind * .7);';
      const im = W.patch(new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }), {
        surf: true,
        snow: 0.8,
        key: 'lm-ivy',
        uniforms: uIvy,
        fragPars: IVYP,
        frag: IVYF,
        vert: IVYV,
      });
      mesh(ivyModel('keep'), im, S.keep);
      {
        const q = ivyModel('gate');
        for (const G of GATES) mesh(q, im, G.group);
      }
      S.lampGeo = lampModel();
      const foam = [],
        leafy = new T.Group(),
        sm = W3.seaMarks({ W, T, block, add, cyl, bake, rnd }),
        sp = (dx, sy) => {
          const q = seaPoint(dx, sy);
          return [q.x * U, q.y * U];
        };
      W.mark = S.markAt = sp(...sm.at);
      S.millXZ = sp(...MILL);
      S.marks = sm.marks;
      const MILLV = `uniform float uNoMill; const vec4 uMillAt = vec4(${[...S.millXZ, ...S.markAt].map((v) => v.toFixed(2)).join(',')});`;
      S.seaMesh = mesh(
        seaModel(foam, leafy),
        (S.seaMat = surfMat({
          key: 'lm-sea',
          snow: 0.8,
          uniforms: uSeaL,
          vertPars: MILLV,
          vert: NOMILL,
          fragPars: 'uniform vec3 uSeaT; uniform vec4 uSeaG;',
          frag: `${GRAIN} if (uSeaG.a > .5 && diffuseColor.g > diffuseColor.r * 1.12 && diffuseColor.g > diffuseColor.b * 1.2) diffuseColor.rgb = uSeaG.rgb; else if (vSurf.z < .1) diffuseColor.rgb *= uSeaT; diffuseColor.rgb *= .74 + .42 * gr; diffuseColor.rgb = mix(diffuseColor.rgb * .85, diffuseColor.rgb * vec3(.4, .5, .62), smoothstep(${W.SEA + 7}., ${W.SEA}., vW3P.y));`,
        })),
        W.scene,
        false,
      );
      mesh(
        bake(leafy),
        W.patch(new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }), {
          surf: true,
          snow: 0.8,
          key: 'lm-leafy',
          uniforms: { ...uIvy, ...uSeaL },
          vertPars: MILLV,
          fragPars: IVYP,
          frag: IVYF,
          vert: IVYV + NOMILL,
        }),
        W.scene,
        false,
      );
      {
        const mm = surfMat({
          key: 'lm-mark',
          snow: 0.7,
          frag: `${GRAIN} if (vSurf.z < .1) diffuseColor.rgb *= .74 + .46 * gr; diffuseColor.rgb = mix(diffuseColor.rgb * .85, diffuseColor.rgb * vec3(.4, .5, .62), smoothstep(${W.SEA + 6}., ${W.SEA}., vW3P.y));`,
          emissive:
            'totalEmissiveRadiance *= .85 + .25 * w3noise(vec2(vW3P.x * .08 + vW3P.z * .08, vW3P.y * .06 + uTime * .5));',
        });
        for (const k of ['saltmarsh', 'cinderpeak', 'thornwood', 'throne']) {
          const o = (S.marks[k].mesh = mesh(S.marks[k].geo, mm, W.scene, false));
          o.position.set(S.markAt[0], 0, S.markAt[1]);
          o.visible = false;
        }
        const v = S.marks.cinderpeak.smoke;
        S.plume = plume([v[0] + S.markAt[0], v[1], v[2] + S.markAt[1]]);
        W.scene.add(S.plume);
        S.shardAt = [
          [-250, 262, 40, 0.9],
          [-372, 236, 62, 0.62],
          [-300, 300, 26, 0.55],
          [-150, 62, 70, 0.8],
          [20, 28, 60, 0.6],
          [150, 60, 84, 1],
          [232, 104, 50, 0.6],
          [440, 330, 40, 0.8],
          [392, 398, 66, 0.55],
          [300, 470, 30, 0.7],
          [-330, 420, 48, 1.05],
          [-226, 478, 34, 0.55],
          [470, 250, 80, 0.7],
        ].map(([dx, sy, h, k], i) => [...sp(dx, sy), h, k, i]);
        S.shards = new T.InstancedMesh(S.marks.shard, mm, S.shardAt.length);
        delete S.marks.shard;
        S.shards.frustumCulled = false;
        S.shards.visible = false;
        W.scene.add(S.shards);
      }
      S.mill = new T.Group();
      S.mill.position.set(...S.millAt);
      S.mill.rotation.y = -Math.PI / 4;
      S.millSails = mesh(millModel(), W.mergedMat({ snow: 0.3 }), S.mill, false);
      W.scene.add(S.mill);
      S.beam = beams();
      S.beam.position.set(...S.lampAt);
      W.scene.add(S.beam);
      S.lanterns = lanterns(BOATS.length);
      W.scene.add(S.lanterns);
      {
        const q = seaPoint(WHALE[0], WHALE[1]);
        S.whale = new T.Group();
        S.whale.position.set(q.x * U, W.SEA, q.y * U);
        S.whale.rotation.y = WHALE[2];
        S.whaleBody = mesh(whaleModel(), W.mergedMat({ snow: 0 }), S.whale, false);
        S.whale.add(whaleSpray());
        W.scene.add(S.whale);
      }
      foam.push([S.markAt[0], S.markAt[1], 1]);
      S.foamList = foam;
      S.foam = foamMesh(foam);
      W.scene.add(S.foam);
      S.boats = new T.InstancedMesh(
        boatModel(),
        W.patch(new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }), {
          surf: true,
          snow: 0.4,
          key: 'lm-boat',
          uniforms: uSail,
          vertPars: 'uniform float uFurl;',
          vert: 'if (aSurf.z > .03 && aSurf.z < .08) { transformed.y = mix(transformed.y, 6.4 + (transformed.y - 6.4) * .10, uFurl); transformed.z *= 1. - .6 * uFurl; }',
        }),
        BOATS.length,
      );
      S.boats.frustumCulled = false;
      W.scene.add(S.boats);
      W.trim(S.seaMesh, { when: () => uSeaL.uNoMill.value < 0.01 });
      S.gulls = gulls();
      W.scene.add(S.gulls);
      S.fish = new T.InstancedMesh(fishModel(), W.mergedMat({ snow: 0 }), FISH.length);
      S.fish.frustumCulled = false;
      W.scene.add(S.fish);
      S.dummy = new T.Object3D();
      this.S = S;
      this.uGate = uGate;
      this.uKeep = uKeep;
      this.uLantern = uLan;
      W.lanternAt = new T.Vector3();
    },
    rebuild(w, game, what) {
      if (what.map) {
        place(game);
        placeShafts(game);
      }
      if (what.map || what.season || what.owned) placeButterflies(game);
    },
    frame(w, game, time, dt) {
      if (S.plume && S.plume.visible) {
        const v = W.event,
          peak = 1 - W.smooth(1.5, 5, v.burst);
        uErupt.value += (Math.max(peak, 0.6 * v.heat) - uErupt.value) * (1 - Math.exp(-dt * 3));
        uBurst.value = v.burst;
        if (v.heat > 0.01) {
          const c = S.marks.cinderpeak.smoke;
          W.light(c[0] + S.markAt[0], c[1] + 26, c[2] + S.markAt[1], 0xff7a28, 0.12 * uErupt.value, 330);
        }
      }
      // Portal: a flare when a wave begins, a smaller one for each arrival.
      if (seen.game !== game || seen.path !== game.path) {
        seen.game = game;
        seen.path = game.path;
        seen.wave = game.waveActive ? game.wave : 0;
        seen.queue = 0;
        seen.lives = game.lives;
        seen.max = Math.max(20, game.lives || 0);
        uKeep.uHurt.value = uKeep.uDmg.value = uKeep.uFire.value = uKeep.uFallen.value = uKeep.uWin.value = S.fall = 0;
        if (seen.ev && seen.ev.off) seen.ev.off('td:waveClear', seen.on);
        seen.ev = game.events;
        seen.on = (p) => {
          if (!p || !p.called) uLan.uGlory.value = 1;
        };
        if (seen.ev && seen.ev.on) seen.ev.on('td:waveClear', seen.on);
      }
      const q = game.queue ? game.queue.length : 0,
        start = game.waveActive && seen.wave !== game.wave, // a wave can be called into the one before it
        roads = (game.path.lanes || [0]).length,
        laneOf = (o) =>
          (((o && o.lane) | 0) % 100) %
          roads /* a flyer's lane is 100 + its gate's; an island with one road takes every lane */,
        foes = game.enemies || [];
      const boss = foes.find((e) => e.type === 'boss' && !e.dead),
        due = !boss && game.waveActive && game.queue && game.queue.find((g) => g.type === 'boss'),
        next = game.queue && game.queue[0];
      const L = S.lightAt || (S.lightAt = new W.T.Vector3()),
        lamp = uLampU.uLamp.value;
      GATES.forEach((G, i) => {
        if (!G.on) return;
        const f = G.u.uFlare;
        f.value *= Math.exp(-dt * 1.5);
        G.u.uThread.value += dt;
        if (start) {
          f.value = 1;
          G.u.uThread.value = 0;
        } else if (game.waveActive && q < seen.queue && laneOf(foes[foes.length - 1]) === i)
          f.value = Math.max(f.value, 0.42);
        S['threads' + i].visible = G.u.uThread.value < 6.5;
        // Boss: its gate swells and burns red from the moment the wave starts until it has walked away from it.
        const want =
          S.forceBoss ||
          (laneOf(boss || due) !== i
            ? 0
            : boss
              ? boss.travel < 3.2
                ? 1
                : 0
              : due
                ? next && next.type === 'boss'
                  ? 0.8
                  : 0.35
                : 0);
        G.u.uBoss.value += (want - G.u.uBoss.value) * (1 - Math.exp(-dt * (want ? 1.5 : 0.7)));
        const bz = G.u.uBoss.value;
        G.cracks.visible = bz > 0.02;
        G.group.scale.set(GATE[0], GATE[1], GATE[2]).multiplyScalar(1 + 0.16 * bz);
        L.set(GX + 15, 20, 0).applyMatrix4(G.group.matrixWorld);
        W.light(
          L.x,
          L.y,
          L.z,
          bz > 0.5 ? 0xff3a14 : 0x9040ff,
          0.07 + 0.05 * bz + 0.012 * Math.sin(time * 1.7 + i) + 0.3 * f.value,
          130,
        );
        G.crown.position.set(GX, 68 + Math.sin(time * 1.1 + i) * 1.5, 0);
        G.crown.scale.set(1.55, 1.2, 1.55);
        G.crown.rotation.y = G.spin += dt * (0.35 + 1.4 * bz + 1.6 * f.value);
      });
      seen.wave = game.waveActive ? game.wave : 0;
      seen.queue = q;
      // Real light on the ground and on whoever passes: the firelit hall, the road lamps.
      L.set(-1, 13, 6).applyMatrix4(S.keep.matrixWorld);
      W.light(
        L.x,
        L.y,
        L.z,
        0xff9540,
        (0.05 + 0.004 * Math.sin(time * 9.1) + 0.004 * Math.sin(time * 13.7)) *
          lamp *
          (1 + uKeep.uFire.value * 0.6) *
          (1 - 0.85 * uKeep.uFallen.value),
        120,
      );
      for (let i = 0; i < S.lampPts.length; i += 3)
        W.light(S.lampPts[i], S.lampPts[i + 1], S.lampPts[i + 2], 0xffa648, 0.014 * lamp, 70);
      // Keep: health of the home.
      const hurt = uKeep.uHurt,
        lives = game.lives === undefined ? seen.max : game.lives,
        part = lives / seen.max;
      hurt.value *= Math.exp(-dt * 3.4);
      if (seen.lives !== undefined && lives < seen.lives) {
        hurt.value = 1;
        const k = S.keep.position;
        W.flash(k.x + 26, 34, k.z + 26, 0xff2818, 0.3, 420);
      }
      seen.lives = lives;
      const e = 1 - Math.exp(-dt * 1.5);
      uKeep.uDmg.value += ((part < 0.25 ? 1 : part < 0.5 ? 0.55 : 0) - uKeep.uDmg.value) * e;
      const lost = !!(game.over && !game.won),
        won = !!(game.over && game.won);
      uKeep.uFallen.value += ((lost ? 1 : 0) - uKeep.uFallen.value) * e;
      uKeep.uWin.value += ((won ? 1 : 0) - uKeep.uWin.value) * e;
      uKeep.uFire.value += ((part < 0.25 && !won ? 1 : 0) - uKeep.uFire.value) * e;
      // The lantern: as bright as what is left of the home, never quite out while it stands; a cleared wave makes it flare.
      {
        const goal = lost ? 0 : won ? 1.35 : 0.2 + 0.8 * Math.pow(Math.max(0, Math.min(1, part)), 0.8),
          low = part < 0.3 && !won ? 0.12 * Math.sin(time * 11) * Math.sin(time * 7.3) : 0;
        uLan.uLit.value += (goal + low - uLan.uLit.value) * e;
        uLan.uGlory.value = Math.max(won ? 0.35 : 0, uLan.uGlory.value * Math.exp(-dt * 0.75));
        const l = uLan.uLit.value,
          gl = uLan.uGlory.value;
        const q3 = W.lanternAt.set(TW_.c[0], TW_.c[3] + 14, TW_.c[1]).applyMatrix4(S.keep.matrixWorld);
        W.lanternLit = l;
        if (l > 0.02)
          W.light(
            q3.x + 10,
            q3.y - 34,
            q3.z + 10,
            l > 0.5 ? 0xffb860 : 0xff8438,
            (0.045 + 0.003 * Math.sin(time * 5.3)) * l + 0.05 * gl,
            250 + 170 * gl,
          );
      }
      // Its story: props and boards at half the lives; near the end the tower beside the gate leans, breaks and falls.
      S.scaffold.visible = part < 0.5;
      S.fall = Math.max(0, Math.min(1, (S.fall || 0) + (part < 0.25 ? dt / 1.5 : -dt * 4)));
      const fl = S.fall * S.fall;
      S.top.visible = S.fall < 1;
      S.top.rotation.set(fl * 0.75, 0, fl * 0.5);
      S.top.position.set(TW_.a[0] - fl * 6, CUT - fl * 46, TW_.a[1] + fl * 9);
      S.rubble.visible = S.fall > 0.55;
      uKeep.uFell.value = S.fall > 0.02 ? 1 : 0;
      S.glory.visible = uKeep.uWin.value > 0.01;
      // A new season comes with its front (W.turn): the old garden and leaf colours stand before it, the new ones behind it.
      const { from, to, stage } = W.turn,
        both = stage !== 'still' && from !== to;
      S.gardens.forEach((o, i) => {
        o.visible = i === to || (both && i === from);
        o.userData.side.value = !both ? 2 : i === to ? 1 : 0;
      });
      {
        const k = from + to * 4 + (W.turn.bFrom || '') + (W.turn.bTo || '');
        if (S.ivy !== k) {
          S.ivy = k;
          const a = leavesOf(from, W.turn.bFrom),
            b = leavesOf(to, W.turn.bTo);
          uIvy.uLeafA0.value.set(a[0]);
          uIvy.uLeafB0.value.set(a[1]);
          uIvy.uLeafA.value.set(b[0]);
          uIvy.uLeafB.value.set(b[1]);
        }
      }
      stepPeople(time, dt, game);
      uShaft.value += (({ clear: 1, heat: 1.15, wind: 0.8 }[W.weather] || 0.22) - uShaft.value) * e;
      // Boats: slow loops on the open water, leaning a little, wakes behind them.
      const d = S.dummy;
      BOATS.forEach((b, i) => {
        const c = b.c || (b.c = seaPoint(...b.at)),
          t = time * b.sp + b.ph,
          ct = Math.cos(t),
          st = Math.sin(t);
        const x = (c.x + ct * b.a) * U,
          z = (c.y + st * b.b) * U,
          dx = -st * b.a,
          dz = ct * b.b;
        const swell = 1 + 1.9 * uSail.uFurl.value,
          yaw = Math.atan2(-dz, dx);
        const hop = b.hop > 0 ? (b.hop -= dt) : 0; // it was clicked (W3.pokeSea)
        d.position.set(
          x,
          W.SEA + 0.6 + Math.sin(time * 1.1 + i * 2) * 0.7 * swell + 12 * Math.abs(Math.sin(hop * 7)) * hop,
          z,
        );
        d.rotation.set(
          Math.sin(time * 0.8 + i) * 0.05 * swell + 0.07 + 0.3 * hop * Math.sin(hop * 13),
          yaw,
          Math.sin(time * 1.1 + i * 2 + 0.8) * 0.045 * swell,
          'YXZ',
        );
        const hide = W.biome !== 'hearthrock' && i === 2;
        d.scale.setScalar(hide ? 0.001 : b.s);
        d.updateMatrix();
        S.boats.setMatrixAt(i, d.matrix); // that lane runs under the island's own landmark
        S.lanterns.geometry.attributes.aO.setXYZ(
          i,
          x - Math.cos(yaw) * 8.4 * b.s,
          hide ? -900 : W.SEA + 7 * b.s,
          z + Math.sin(yaw) * 8.4 * b.s,
        );
        const l = Math.hypot(dx, dz) || 1,
          L = hide ? 0.001 : 24 * b.s;
        d.position.set(x - (dx / l) * (L - 11 * b.s), W.SEA + 1.1, z - (dz / l) * (L - 11 * b.s));
        d.rotation.set(0, Math.atan2(-dz, dx), 0);
        d.scale.set(L, 1, 11 * b.s);
        d.updateMatrix();
        S.foam.setMatrixAt(S.foam.userData.first + i, d.matrix);
      });
      if (S.shards.visible) {
        S.shardAt.forEach(([x, z, h, k, j]) => {
          d.position.set(x, h + 5 * Math.sin(time * 0.5 + j * 1.9), z);
          d.rotation.set(0.1 * Math.sin(time * 0.3 + j), j * 1.3 + time * 0.05, 0.12 * Math.sin(time * 0.37 + j * 2));
          d.scale.setScalar(k * 1.35);
          d.updateMatrix();
          S.shards.setMatrixAt(j, d.matrix);
        });
        S.shards.instanceMatrix.needsUpdate = true;
      }
      FISH.forEach(([dx, sy, h, s, every, ph], i) => {
        // same clock as the splash rings in the foam shader
        const q = FISH[i].p || (FISH[i].p = seaPoint(dx, sy)),
          t = (((time / every + ph) % 1) * every) / 1.5,
          x = (Math.min(t, 1) - 0.5) * 22 * s,
          up = Math.sin(Math.min(t, 1) * Math.PI) * 15 * s;
        d.position.set(q.x * U + Math.cos(h) * x, W.SEA - 1 + up, q.y * U - Math.sin(h) * x);
        d.rotation.set(0, h, Math.cos(Math.min(t, 1) * Math.PI) * 0.95, 'YXZ');
        d.scale.setScalar(t < 1 ? s : 0.0001);
        d.updateMatrix();
        S.fish.setMatrixAt(i, d.matrix);
      });
      S.fish.instanceMatrix.needsUpdate = true;
      S.boats.instanceMatrix.needsUpdate = true;
      S.foam.instanceMatrix.needsUpdate = true;
      S.lanterns.geometry.attributes.aO.needsUpdate = true;
      const dim = { storm: 1, fog: 1, rain: 0.8, snow: 0.7 }[W.weather] || (W.season === 0 ? 0.35 : 0);
      uLampU.uLamp.value += (1 + 0.75 * dim - uLampU.uLamp.value) * e;
      uSail.uFurl.value += ((W.weather === 'storm' ? 1 : 0) - uSail.uFurl.value) * (1 - Math.exp(-dt * 0.6));
      uBeam.uBeamK.value += (0.42 + 1.3 * dim - uBeam.uBeamK.value) * e;
      S.beam.rotation.y = -time * 0.21;
      S.millSails.rotation.x = S.millA = (S.millA || 0) - dt * (0.35 + 2.4 * W.wind);
      const wt = ((time + 24) % 49) / 9,
        wr = Math.min(wt, 1);
      uWhale.uWh.value = wt < 1.2 ? wt : 9;
      S.whale.visible = wt < 1.2;
      S.whaleBody.visible = wt < 1;
      S.whaleBody.position.set((wr - 0.5) * 22, -WR + 3.4, 0);
      S.whaleBody.rotation.z = 1.75 - 3.55 * wr;
      // Gulls: one wide lap round the island, over the coast; they shelter from heavy weather.
      const fair =
          W.weather === 'storm' || W.weather === 'fog' ? 0 : W.weather === 'rain' || W.weather === 'snow' ? 0.5 : 1,
        ga = time * 0.055 + 0.9,
        R1 = (W.COLS / 2 + 5.4) * U,
        R2 = (W.ROWS / 2 + 5.4) * U,
        back = 50 * 1.2247; // back: what 50 units of height shift them up the screen, so that they follow the coast and not the lawn
      {
        const c = Math.cos(ga),
          s = Math.sin(ga),
          se = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.62);
        uFlock.uAt.value.set((W.COLS / 2) * U + se(c) * R1 + back, 50, (W.ROWS / 2) * U + se(s) * R2 + back);
        const gb = ga + 0.02;
        uFlock.uDir.value.set((se(Math.cos(gb)) - se(c)) * R1, (se(Math.sin(gb)) - se(s)) * R2).normalize();
      } // a rounded rectangle, like the island
      uFlock.uShow.value += ((fair === 1 ? 1 : 0) - uFlock.uShow.value) * e;
      S.gulls.visible = uFlock.uShow.value > 0.02;
      uFly.uShow.value += (((W.season === 1 || W.season === 2) && fair === 1 ? 1 : 0) - uFly.uShow.value) * e;
      if (S.flies) S.flies.visible = uFly.uShow.value > 0.02 && S.flies.geometry.instanceCount > 0;
    },
  });
})();
