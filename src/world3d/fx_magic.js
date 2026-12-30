// World 3D effects, part two: living briars, the thorn tower and the beacon, what each fusion adds to a hit, the
// spectacles of the elemental reactions, and what stays on the ground (burning pools, steam, poison, roots, mines).
//
// A part of fx.js: it draws with the toolkit K that fx.js hands to init (screen px, z = height; see the head of fx.js).
// It reads, all optional: game.pools, game.fields, t.wires, t.beam, t.eff.steam, e.poison, e.rootUntil, e.scUntil. An unknown fusion,
// reaction or tower falls back to something plain and never throws.
'use strict';

W3.fxParts = W3.fxParts || [];
W3.fxParts.push(
  (() => {
    let K, W, T, TAU, rnd, lerp, clamp01, put, ground, air, spawn;
    const NO = [],
      hashOf = (i, k) => hash(i, k, 77);

    // ---------- briars: thorny vines that uncurl out of the ground, hold, and wither ----------
    // The mesh stores a vine as (offset, place along it, offset); the shader lays it along a fern's curl, up to where it has
    // grown. aVine = (grown, withered, look, seed); looks: 0 living, 1 frozen, 2 burning, 3 the king's dark.
    const VMAX = 520,
      vines = [],
      vineFree = [],
      CURVE = 24,
      curl = [];
    let vineMesh,
      vineAt,
      flowerMesh,
      flowerN = 0,
      apex;
    const V_PARS = `attribute vec4 aVine; uniform vec2 uCurl[${CURVE + 1}];
    vec3 vineC(float u) { float s = clamp(u, 0., 1.) * ${CURVE}.; int i = int(min(s, ${CURVE - 1}.)); vec2 c = mix(uCurl[i], uCurl[i + 1], s - float(i)); return vec3(c, sin(u * 5. + aVine.w * 40.) * .07 * u); }`;
    const V_POS = `float vG = aVine.x, vU = position.y * vG, thick = smoothstep(0., .35, vG) * (1. - .45 * aVine.y);
    vec3 vC = vineC(vU), vT = normalize(vineC(vU + .03) - vC + vec3(0., 1e-4, 0.)), vN = normalize(vec3(-vT.y, vT.x, 0.) + vec3(1e-5, 0., 0.)), vB = cross(vT, vN);
    transformed = vC + (vN * position.x + vB * position.z) * thick; transformed.y *= 1. - .3 * aVine.y; transformed.x += aVine.y * .12 * position.y;`;
    function buildVines() {
      let x = 0,
        y = 0;
      curl.push(new T.Vector2(0, 0));
      for (let i = 1; i <= CURVE; i++) {
        const a = 5.9 * Math.pow((i - 0.5) / CURVE, 2.3) - 0.22;
        x += Math.sin(a) / CURVE;
        y += Math.cos(a) / CURVE;
        curl.push(new T.Vector2(x, y));
      }
      apex = curl.reduce((a, b) => (b.y > a.y ? b : a));
      const P = [],
        C = [],
        tri = (a, b, c, col) => {
          P.push(...a, ...b, ...c);
          for (let i = 0; i < 3; i++) C.push(...col);
        };
      const R = (t) => 0.056 * (1 - t * 0.9),
        at = (t, a, r = R(t)) => [Math.cos(a) * r, t, Math.sin(a) * r],
        SEG = 11,
        SIDE = 5;
      for (let i = 0; i < SEG; i++)
        for (let j = 0; j < SIDE; j++) {
          const t0 = i / SEG,
            t1 = (i + 1) / SEG,
            a0 = (j / SIDE) * TAU,
            a1 = ((j + 1) / SIDE) * TAU,
            g = 0.75 + 0.35 * t0 + (j % 2) * 0.12,
            c = [0.14 * g + 0.14 * t0, 0.32 * g + 0.24 * t0, 0.06 * g];
          tri(at(t0, a0), at(t1, a0), at(t1, a1), c);
          tri(at(t0, a0), at(t1, a1), at(t0, a1), c);
        }
      for (let i = 0; i < 9; i++) {
        const t = 0.1 + i * 0.085,
          a = i * 2.2,
          r = R(t),
          tip = at(t + 0.012, a, r + 0.075 - 0.004 * i),
          c = [0.62, 0.2, 0.16];
        tri(at(t - 0.022, a, r * 0.8), at(t + 0.022, a, r * 0.8), tip, c);
        tri(at(t, a - 0.9, r * 0.8), at(t, a + 0.9, r * 0.8), tip, c);
      }
      for (let i = 0; i < 4; i++) {
        const t = 0.3 + i * 0.13,
          a = i * 2.9 + 1,
          m = 0.15,
          c = [0.2, 0.46, 0.1],
          c2 = [0.27, 0.56, 0.13];
        const b = at(t, a, R(t)),
          e = at(t + 0.02, a, R(t) + m),
          l = at(t - 0.05, a + 0.32, R(t) + m * 0.5),
          q = at(t + 0.07, a - 0.32, R(t) + m * 0.5);
        tri(b, l, e, c);
        tri(b, e, q, c2);
      } // leaves
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(P, 3));
      geo.setAttribute(
        'normal',
        new T.Float32BufferAttribute(
          P.map((v, i) => (i % 3 === 1 ? 0 : v * 18)),
          3,
        ),
      );
      geo.setAttribute('color', new T.Float32BufferAttribute(C, 3));
      vineAt = new T.InstancedBufferAttribute(new Float32Array(VMAX * 4), 4);
      vineAt.setUsage(T.DynamicDrawUsage);
      geo.setAttribute('aVine', vineAt);
      const uni = { uCurl: { value: curl } },
        mat = W.patch(
          new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, flatShading: true, side: T.DoubleSide }),
          {
            key: 'fxvine',
            uniforms: uni,
            vertPars: `${V_PARS} varying vec4 vVine;`,
            vert: `${V_POS} vVine = vec4(aVine.xyz, position.y);`,
            fragPars: 'varying vec4 vVine;',
            frag: `{ float dry = vVine.y, lk = vVine.z; vec3 v0 = diffuseColor.rgb; float th = step(.4, v0.r); diffuseColor.rgb = mix(v0, vec3(.17, .1, .05) * (.7 + v0.g), dry);
        if (lk > .5 && lk < 1.5) diffuseColor.rgb = mix(vec3(.24, .46, .66), vec3(.7, .88, 1.), th + v0.g * .8); else if (lk > 1.5 && lk < 2.5) diffuseColor.rgb = mix(vec3(.05, .035, .03), v0 * .5, .3); else if (lk > 2.5) diffuseColor.rgb = mix(vec3(.05, .03, .09), vec3(.34, .1, .5), th); }`,
            emissive: `if (vVine.z > 1.5 && vVine.z < 2.5) { float q = w3noise(vW3P.xy * .5 + uTime * vec2(0., -2.4)); totalEmissiveRadiance += mix(vec3(.5, .9, .06), vec3(1.7, .5, .05), q) * smoothstep(.45, .85, q) * (1. - vVine.y); }
        else if (vVine.z > .5 && vVine.z < 1.5) totalEmissiveRadiance += vec3(.02, .06, .1); else if (vVine.z > 2.5) totalEmissiveRadiance += vec3(.3, .05, .6) * smoothstep(.7, 1., vVine.w) * (1. - vVine.y); else totalEmissiveRadiance += diffuseColor.rgb * .24;`,
          },
        );
      vineMesh = K.dynamic(new T.InstancedMesh(geo, mat, VMAX));
      const depth = new T.MeshDepthMaterial({ side: T.DoubleSide }); // its shadow grows with it
      depth.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uni);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\n${V_PARS}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${V_POS}`);
      };
      depth.customProgramCacheKey = () => 'fxvine-depth';
      vineMesh.customDepthMaterial = depth;
      // A blossom of five folded petals round a golden heart; the instance colour paints the petals.
      const F = [],
        FC = [],
        ft = (a, b, c, col) => {
          F.push(...a, ...b, ...c);
          for (let i = 0; i < 3; i++) FC.push(...col);
        };
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU,
          q = (r, h, d) => [Math.cos(a + d) * r, h, Math.sin(a + d) * r],
          o = [0, 0.02, 0],
          l = q(0.62, 0.3, -0.5),
          rr = q(0.62, 0.3, 0.5),
          tip = q(1.05, 0.2, 0),
          m = q(0.6, 0.12, 0),
          c = [1, 1, 1],
          c2 = [0.8, 0.8, 0.86];
        ft(o, m, l, c2);
        ft(o, rr, m, c);
        ft(l, m, tip, c2);
        ft(m, rr, tip, c);
        const h = 0.24,
          v = (n) => [Math.cos((n / 5) * TAU) * 0.2, h, Math.sin((n / 5) * TAU) * 0.2];
        ft([0, h + 0.16, 0], v(i + 1), v(i), [1.5, 1.05, 0.2]);
      }
      const fg = new T.BufferGeometry();
      fg.setAttribute('position', new T.Float32BufferAttribute(F, 3));
      fg.setAttribute('color', new T.Float32BufferAttribute(FC, 3));
      fg.computeVertexNormals();
      flowerMesh = K.dynamic(
        new T.InstancedMesh(
          fg,
          W.patch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: T.DoubleSide }), {
            key: 'fxflower',
            emissive: 'totalEmissiveRadiance += diffuseColor.rgb * .22;',
          }),
          260,
        ),
      );
      for (let i = 0; i < 260; i++) flowerMesh.setColorAt(i, K.tmpC.set(0xffffff));
      flowerMesh.instanceColor.setUsage(T.DynamicDrawUsage);
    }
    const LORD = { x: 0, y: 0 };
    // One vine at a screen ground point. a: the way it curls, in tile space. flower: petal colour or 0.
    function vine(x, y, a, h, wait, hold, look = 0, flower = 0, grow = 380) {
      if (vines.length >= VMAX) return;
      // At a boss's feet a vine stays below his knees, whoever it is for: grown to his height it would hide him.
      for (const e of (W.game && W.game.enemies) || NO)
        if (e.boss && e.hp > 0 && h > 15) {
          const q = K.foeAt(e, LORD);
          if (Math.abs(q.x - x) < 60 && y - q.y < 70 && y - q.y > -40) h = 15 + (h - 15) * 0.08;
        }
      const v = vineFree.pop() || {};
      v.x = x;
      v.y = y;
      v.a = a;
      v.h = h;
      v.t0 = K.now() + wait;
      v.grow = grow;
      v.out = v.t0 + grow + hold;
      v.look = look;
      v.flower = flower;
      v.seed = Math.random();
      v.burst = false;
      vines.push(v);
      return v;
    }
    // n vines in a ring that close over the middle (or lean out of it).
    function ringOfVines(x, y, r, n, h, hold, look = 0, flower = 0, wait = 60, inward = true) {
      const a0 = rnd(TAU);
      for (let i = 0; i < n; i++) {
        const a = a0 + ((i + rnd(-0.25, 0.25)) / n) * TAU,
          d = r * rnd(0.85, 1.12),
          dx = Math.cos(a),
          dy = Math.sin(a);
        vine(
          x + dx * d,
          y + dy * d * 0.5,
          Math.atan2(dy - dx, dx + dy) + (inward ? Math.PI : 0) + rnd(-0.3, 0.3),
          h * rnd(0.75, 1.2),
          rnd(wait),
          hold * rnd(0.85, 1.15),
          look,
          flower && i % 2 ? flower : 0,
        );
      }
    }
    function drawVines() {
      const now = K.now(),
        o = K.tmpO,
        U = W.U;
      let n = 0;
      flowerN = 0;
      for (let i = vines.length - 1; i >= 0; i--) {
        const v = vines[i],
          t = now - v.t0;
        if (t < 0) continue;
        const dry = clamp01((now - v.out) / 620);
        if (dry >= 1) {
          vines[i] = vines[vines.length - 1];
          vines.pop();
          vineFree.push(v);
          continue;
        }
        const u = Math.min(1, t / v.grow),
          g = (1 - Math.pow(1 - u, 2.6)) * (1 - 0.55 * dry * dry),
          sway = 0.05 * Math.sin(now * 0.004 + v.seed * 20),
          q = K.un(v.x, v.y, G),
          s = v.h * (1 - 0.35 * dry * dry);
        W.pos(q.x, q.y, -1, o.position);
        o.rotation.set(0, -v.a, sway);
        o.scale.setScalar(s);
        o.updateMatrix();
        vineMesh.setMatrixAt(n, o.matrix);
        const j = n * 4,
          A = vineAt.array;
        A[j] = Math.max(0.02, g);
        A[j + 1] = dry;
        A[j + 2] = v.look;
        A[j + 3] = v.seed;
        n++;
        if (v.flower && u > 0.72 && dry < 0.7 && flowerN < 260) {
          const op = Math.min(1, (u - 0.72) / 0.28),
            k = op * (2 - op) * (1 - dry / 0.7) * v.h * 0.17;
          o.position.y += apex.y * s;
          o.position.x += Math.cos(v.a) * apex.x * s;
          o.position.z += Math.sin(v.a) * apex.x * s;
          o.rotation.set(0.5, v.seed * 6, 0.35);
          o.scale.set(k, k * (1.6 - 0.8 * op), k);
          o.updateMatrix();
          flowerMesh.setMatrixAt(flowerN, o.matrix);
          flowerMesh.setColorAt(flowerN++, K.tmpC.set(v.flower));
        }
        if (dry > 0 && !v.burst) {
          v.burst = true;
          if (v.seed < 0.4) leaves(v.x, v.y, v.h * 0.4, 1, 24, v.look === 1 ? 0xbfe6ff : 0x8a7a34);
          if (v.look === 1) K.shatter(v.x, v.y, v.h * 0.3, 2, 60, 1.6, 0x9fd8ff, -0.35, 700);
        }
      }
      vineMesh.count = n;
      vineMesh.visible = n > 0;
      if (n) {
        vineMesh.instanceMatrix.needsUpdate = true;
        vineAt.needsUpdate = true;
      }
      flowerMesh.count = flowerN;
      flowerMesh.visible = flowerN > 0;
      if (flowerN) {
        flowerMesh.instanceMatrix.needsUpdate = true;
        flowerMesh.instanceColor.needsUpdate = true;
      }
    }
    const G = { x: 0, y: 0 },
      F = { x: 0, y: 0 };
    function leaves(x, y, z, n, speed, hex, ms = 1100) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          v = speed * rnd(0.4, 1),
          p = spawn(K.LEAFLET, x, y, z, Array.isArray(hex) ? K.pick(hex) : hex, ms * rnd(0.6, 1.2));
        p.vx = Math.cos(a) * v;
        p.vy = Math.sin(a) * v * 0.5;
        p.vz = speed * rnd(0.5, 1.2);
        p.g = 90;
        p.drag = 2.4;
        p.size = p.end = rnd(2.6, 4.4);
        p.asp = 0.8;
        p.spin = rnd(-5, 5);
        p.sway = 5;
        p.gain = 1.05;
      }
    }
    function petals(x, y, r, h, n, hex, ms = 1600) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          d = r * Math.sqrt(rnd()),
          p = spawn(K.LEAFLET, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, rnd(h), hex, ms * rnd(0.6, 1.2));
        p.vz = rnd(4, 26);
        p.vx = rnd(-14, 20);
        p.g = 16;
        p.drag = 0.6;
        p.size = p.end = rnd(2, 3.2);
        p.asp = 1.2;
        p.spin = rnd(-3, 3);
        p.sway = 7;
        p.gain = 1.2;
      }
    }
    // Spores: soft green motes that hang about.
    function spores(x, y, r, n, hex = 0xa8e040, ms = 1300) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          d = r * Math.sqrt(rnd()),
          p = spawn(K.GLOW, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, rnd(12), hex, ms * rnd(0.6, 1.2));
        p.vz = rnd(5, 24);
        p.size = rnd(1.6, 2.8);
        p.end = 1;
        p.gain = 2.2;
        p.add = 0.8;
        p.sway = 5;
      }
    }
    function mist(x, y, r, n, hex, ms, alpha) {
      for (let i = 0; i < n; i++) {
        const p = spawn(K.PUFF, x + rnd(-r, r) * 0.6, y + rnd(-r, r) * 0.3, rnd(2, 7), hex, ms * rnd(0.7, 1.2));
        p.size = r * 0.25;
        p.end = r * rnd(0.5, 0.75);
        p.asp = 0.62;
        p.rot = 0;
        p.alpha = alpha;
        p.vx = rnd(-9, 9);
        p.vz = rnd(2, 9);
        p.drag = 1;
        p.dep = -7;
      }
    }

    // ---------- the thorn tower and the beacon ----------
    const THORN = {
      A: [0x6fd040, 0xffffff],
      B: [0xb050e0, 0xe080ff],
      C: [0xffb040, 0xffd060],
      '': [0x8fd06a, 0xff9ac8],
    }; // by branch: poison, petals
    function shots() {
      // The thorn tower does not throw: a root runs through the earth, breaks the ground on its way and comes up under its target.
      K.SHOT.thorn = (s, k, t, dt) => {
        if (k >= 1) return;
        const look = s.mg === 'frost' ? 1 : s.mg === 'fire' ? 2 : 0,
          x = lerp(s.x0, s.x1, k),
          y = lerp(s.y0 + 8, s.y1, k),
          white = W.season === 0 && s.land === null;
        for (let u = Math.ceil(s.last / 0.1) * 0.1; u < k; u += 0.1) {
          if (u < 0.08) continue;
          const px = lerp(s.x0, s.x1, u) + Math.sin(u * 14 + s.seed * 9) * 3.4,
            py = lerp(s.y0 + 8, s.y1, u);
          vine(px, py, rnd(TAU), 9 + s.lv * 1.5 + rnd(4), 0, 90, look, 0, 130);
          K.shatter(px, py, 1, 1, 46, 1.6, K.EARTH(), 0, 620, 1.3);
          const p = spawn(K.PUFF, px, py, 1, white ? 0xe8eef6 : 0x8a6c4a, rnd(280, 460));
          p.size = 2.4;
          p.end = rnd(6, 9);
          p.alpha = 0.55;
          p.vz = 14;
          p.asp = 0.8;
        }
        put(ground, K.GLOW, x, y, 15, 15, 0, 0, 0, 0x1c1006, 1, 0.5, 0);
        put(
          ground,
          K.GLOW,
          x,
          y,
          17,
          17,
          0,
          0,
          0,
          look === 1 ? 0x7ad4ff : look === 2 ? 0xff8a30 : 0xa0e050,
          1,
          0.45,
          1,
        );
        if (s.mg === 'lightning') K.crawl(x, y, 12, 2, 0xffe060, 120);
      };
      K.SHOT.beacon = (s, k, t) => {
        const off = clamp01((t - s.ms) / 220),
          P = {};
        K.trail(s, Math.max(0, k - 0.6 + off * 0.6), k, 14, 0.5, 4.2, K.LINE, 0xffd880, 1.8, 1 - off, 0.45);
        if (k < 1) {
          K.along(s, k, P);
          put(air, K.FLARE, P.x, P.y - P.z, 12, 12, 0, 0, 0, 0xffe0a0, 2, 1, 0.6);
          put(air, K.GLOW, P.x, P.y - P.z, 20, 20, 0, 0, 0, 0xffc860, 1.5, 0.7, 1);
        }
      };
    }
    function muzzle(t, m) {
      const hex = t.key === 'thorn' ? 0x9ade50 : t.key === 'beacon' ? 0xffe0a0 : t.def ? t.def.color : 0xffe0a0;
      K.glow(m.x, m.y, m.z, 18, hex, 1.2, 240, K.GLOW, 8);
      if (t.key === 'thorn') {
        leaves(m.x, m.y, m.z * 0.7, 3, 40, [0x7ec850, 0xa8dc60], 800);
        K.chips(m.x, m.y + 4, 2, 3, 44, 0x6b4a2e, 0.8);
      }
    }
    function thornHit(t, x, y, z, target) {
      const lv = (t.nodes || NO).length,
        br = K.branch(t),
        pal = THORN[br] || THORN[''],
        mg = t.merge ? t.merge.key : '',
        look = mg === 'frost' ? 1 : mg === 'fire' ? 2 : 0,
        hold = 260 + lv * 90,
        m4 = K.master(t);
      ringOfVines(
        x,
        y,
        15 + lv,
        5 + Math.min(3, lv),
        Math.max(34, z * 2.5) * (1 + lv * 0.05),
        hold,
        look,
        lv > 1 ? pal[1] : 0,
        70,
      );
      K.ring(x, y, 26 + lv * 2, look === 1 ? 0x9adcff : look === 2 ? 0xffa040 : 0xb8f060, 1.3, 300, 0.7);
      K.decal(K.SCORCH, x, y, 9 + lv, 1200);
      K.shatter(x, y, 1, 4, 80, 2, K.EARTH(), 0, 800, 1.3);
      leaves(x, y, z * 0.6, 6 + lv, 90, [0x8ae050, 0xc8f070, pal[0]]);
      spores(x, y, 18, 5 + lv, pal[0]);
      K.glow(x, y, 8, 26, look === 2 ? 0xff8a30 : look === 1 ? 0x7ad4ff : 0x90e040, 0.9, 280);
      if (br || lv > 1) mist(x, y, 20, 2, br === 'B' ? 0x9a70b8 : 0x8ab850, 900, 0.26);
      if (m4) {
        K.ring(x, y, 40, pal[0], 1.2, 420, 0.7);
        ringOfVines(x, y, 28, 8, 34, hold + 200, look, pal[1], 160, false);
      }
    }

    // ---------- fusions: what a pair adds to its hit, by both names in alphabetical order ----------
    const pairOf = (t) =>
      t.merge ? (t.key < t.merge.key ? t.key + '+' + t.merge.key : t.merge.key + '+' + t.key) : '';
    const PAIR = {
      // Siege Bow: the bolt goes straight on through; the road tears open behind the target.
      'archer+cannon'(x, y, z, s, t) {
        const g = dirOf(t, x, y),
          L = 74;
        K.comet(
          (u, o) => {
            o.x = x + g.x * L * u;
            o.y = y + g.y * L * u;
            o.z = z * (1 - 0.7 * u);
          },
          150,
          0.8,
          9,
          0xfff0d0,
          1.7,
          0,
          { look: K.WIND, head: false },
        );
        K.comet(
          (u, o) => {
            o.x = x + g.x * L * u;
            o.y = y + g.y * L * u;
            o.z = z * (1 - 0.7 * u);
          },
          150,
          0.65,
          4,
          0xffb840,
          2.1,
        );
        for (let i = 1; i < 6; i++) {
          const u = i / 6;
          K.after(u * 150, () => {
            const px = x + g.x * L * u,
              py = y + g.y * L * u;
            K.dustRing(px, py, 12, 4, W.season === 0 ? 0xe4eaf4 : 0xc8ac84, 0.6);
            K.shatter(px, py, 1, 1, 70, 2, K.EARTH(), 0, 700, 1.4);
          });
        }
        K.sparks(x, y, z, 8, 190, 0xffc060, 2.2);
      },
      // Fire Arrow: a fan of burning feathers.
      'archer+fire'(x, y, z, s, t) {
        const g = dirOf(t, x, y),
          a0 = Math.atan2(g.y * 2, g.x);
        for (let i = -2; i <= 2; i++) {
          const a = a0 + i * 0.42,
            d = 30 - Math.abs(i) * 4;
          K.comet(
            (u, o) => {
              o.x = x + Math.cos(a) * d * u;
              o.y = y + Math.sin(a) * d * 0.5 * u;
              o.z = z * 0.7 + 12 * Math.sin(u * 3.1) - z * 0.7 * u;
            },
            260,
            0.8,
            6,
            0xffffff,
            1.15,
            0,
            {
              look: K.STREAM,
              head: false,
              onEnd: () => K.flames(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 2, 1, 1100, 9),
            },
          );
        }
        K.fireball(x, y, z * 0.5, 5, 12, 0x4a3e3c, 420);
      },
      // Frost Bow: a row of ice stands up behind the target, taller and taller.
      'archer+frost'(x, y, z, s, t) {
        const g = dirOf(t, x, y),
          q = K.un(x, y, G),
          qx = q.x,
          qy = q.y,
          r = K.un(x + g.x * 10, y + g.y * 10, F),
          ux = r.x - qx,
          uy = r.y - qy,
          an = Math.atan2(uy, ux);
        for (let i = 0; i < 5; i++)
          K.spike(
            qx + ux * (i * 0.95 + 0.3),
            qy + uy * (i * 0.95 + 0.3),
            an,
            8 + i * 3.4,
            4 + i * 0.7,
            0.42,
            i * 32,
            420,
          );
        K.flakes(x, y, 16, 24, 5, 900);
      },
      // Spark Bow: the sky answers with a thin bolt of its own.
      'archer+lightning'(x, y, z) {
        skyBolt(x, y, 74, 0xffe060, 1);
        K.crawl(x, y, 22, 4, 0xffe060, 280);
        K.sparks(x, y, z, 6, 150, 0xffe080, 2.2);
      },
      // Firebomb: burning drops fly out of the blast; the pool itself is drawn from game.pools.
      'cannon+fire'(x, y) {
        for (let i = 0; i < 6; i++) {
          const a = ((i + rnd(0.6)) / 6) * TAU,
            d = rnd(24, 38);
          K.comet(
            (u, o) => {
              o.x = x + Math.cos(a) * d * u;
              o.y = y + Math.sin(a) * d * 0.5 * u;
              o.z = 92 * u * (1 - u) + 2;
            },
            rnd(300, 420),
            0.6,
            3,
            0xffffff,
            1.1,
            0,
            { look: K.STREAM, onEnd: () => K.flames(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 3, 1, 1100, 7) },
          );
        }
        K.heat(x, y, 2, 32, 1200, 1);
      },
      // Shatter Shell: the shell bursts into flying ice.
      'cannon+frost'(x, y) {
        K.ring(x, y, 40, 0xaee6ff, 1.4, 340, 0.6);
        K.icePatch(x, y, 8, 21, 17, 520);
        K.decal(K.FROST, x, y, 32, 3000, 260);
        for (let i = 0; i < 7; i++) {
          const a = ((i + rnd(0.5)) / 7) * TAU,
            d = rnd(34, 48);
          K.comet(
            (u, o) => {
              o.x = x + Math.cos(a) * d * u;
              o.y = y + Math.sin(a) * d * 0.5 * u;
              o.z = 4 + 84 * u * (1 - u);
            },
            300,
            0.55,
            2.6,
            0x8fdcff,
            1.7,
            0,
            {
              look: K.ICE,
              onEnd: () =>
                K.shatter(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 2, 3, 60, 1.7, 0x9fd8ff, -0.35, 600),
            },
          );
        }
      },
      // Thunder Mortar: lightning hits where the shell did.
      'cannon+lightning'(x, y) {
        skyBolt(x, y, 130, 0xffe878, 1.6);
        K.after(60, () => {
          K.crawl(x, y, 44, 8, 0xffe060, 420);
          K.ring(x, y, 46, 0xffe070, 1.3, 380, 0.5);
          K.sparks(x, y, 3, 14, 230, 0xffe080, 2.4);
          K.light(x, y, 30, 0xfff0a0, 0.5, 220);
        });
      },
      // Steam Vent: a jet that whistles up (the cone itself is drawn below).
      'fire+frost'(x, y) {
        K.steam(x, y, 24, 9, 1100, 0.6);
        K.ring(x, y, 34, 0xf0f8ff, 1.2, 380, 0.7);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + rnd(0.6);
          K.comet(
            (u, o) => {
              o.x = x + Math.cos(a) * 26 * u;
              o.y = y + Math.sin(a) * 13 * u;
              o.z = 58 * u * (1.4 - 0.6 * u);
            },
            420,
            0.7,
            6,
            0xf4faff,
            0.95,
            i * 26,
            { look: K.SMOKE, head: false, pts: 12 },
          );
        }
      },
      // Plasma Coil: a rose-coloured ball that hangs and unravels.
      'fire+lightning'(x, y, z) {
        plasma(x, y, z);
      },
      // Storm Conduit: six ice rods and the arcs that run round them.
      'frost+lightning'(x, y) {
        const q = K.un(x, y, G),
          qx = q.x,
          qy = q.y,
          r = 19 / W.U;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          K.spike(qx + Math.cos(a) * r, qy + Math.sin(a) * r, a, 16, 4.6, 0.12, i * 16, 560);
        }
        cages.push({ x, y, r: 19, t0: K.now() + 90, ms: 480, hex: 0xb8b0ff });
        K.decal(K.FROST, x, y, 22, 2200, 300);
      },
      // Thorn pairs: the briars themselves change (see thornHit); this is what the partner sees of it.
      'archer+thorn'(x, y, z, s, t) {
        if (t.key !== 'thorn') ringOfVines(x, y, 13, 4, 36, 420, 0, 0xffffff, 60, false);
        leaves(x, y, z, 6, 90, [0xa8dc60, 0xffffff]);
      },
      'cannon+thorn'(x, y) {
        ringOfVines(x, y, 28, 9, 36, 820, 0, 0xff9ac8, 140, false);
        petals(x, y, 30, 24, 8, 0xffb0d0);
        K.dustRing(x, y, 28, 8, 0x9a8a50, 0.35);
      },
      'fire+thorn'(x, y, z, s, t) {
        if (t.key !== 'thorn') ringOfVines(x, y, 15, 5, 38, 520, 2, 0, 70);
        K.flames(x, y, 18, 5, 1500, 11, 0xb0ff70);
      },
      'frost+thorn'(x, y, z, s, t) {
        if (t.key !== 'thorn') ringOfVines(x, y, 15, 5, 38, 640, 1, 0, 70);
        K.decal(K.FROST, x, y, 22, 2400, 320);
        K.flakes(x, y, 16, 22, 4, 900);
      },
      'lightning+thorn'(x, y, z, s, t) {
        if (t.key !== 'thorn') ringOfVines(x, y, 15, 4, 36, 460, 0, 0xffe860, 70);
        K.crawl(x, y, 25, 4, 0xd8ff60, 340);
        spores(x, y, 20, 8, 0xfff070, 1000);
      },
    };
    const dirV = { x: 1, y: 0 };
    // The way from a tower to a point, in screen px (one px long on the ground plane).
    function dirOf(t, x, y) {
      const p = K.pj(t.x, t.y, F),
        dx = x - p.x,
        dy = y - p.y,
        L = Math.hypot(dx, dy * 2) || 1;
      dirV.x = dx / L;
      dirV.y = dy / L;
      const o = { x: dirV.x, y: dirV.y };
      return o;
    }
    // A short vertical bolt out of the air, with a glowing foot.
    const skies = [],
      cages = [],
      balls = [];
    function skyBolt(x, y, h, hex, w = 1) {
      if (skies.length < 14) skies.push({ x, y, h, hex, w, t0: K.now(), seed: 1 + Math.floor(rnd(900)) });
      K.glow(x, y, 6, 20 * w, hex, 1.6, 200, K.FLARE, 4);
    }
    function plasma(x, y, z) {
      if (balls.length > 10) balls.shift();
      balls.push({ x, y, z, t0: K.now(), seed: Math.random() });
      K.ring(x, y, 24, 0xff70c0, 1.3, 340, 0.6);
      K.sparks(x, y, z, 6, 140, 0xff90c8, 2.2);
    }
    function drawArcs() {
      const now = K.now(),
        st = Math.floor(now / 38);
      for (let i = skies.length - 1; i >= 0; i--) {
        const s = skies[i],
          t = now - s.t0;
        if (t > 210) {
          skies.splice(i, 1);
          continue;
        }
        const a = t < 120 ? 1 - 0.3 * (Math.floor(t / 40) % 2) : 1 - (t - 120) / 90,
          sd = s.seed + Math.floor(t / 40) * 13;
        K.arcLine(s.x + (hashOf(s.seed, 1) - 0.5) * 40, s.y - s.h, s.x, s.y, K.NONE, 3 * s.w, 6.5 * s.w, sd, 0.26, 4);
        K.rend(K.BOLT, 0.3, s.hex, 1.9, 0.25, a);
        put(ground, K.GLOW, s.x, s.y, 34 * s.w, 34 * s.w, 0, 0, 0, s.hex, 1.2, 0.6 * a, 1);
      }
      for (let i = cages.length - 1; i >= 0; i--) {
        // arcs round a hexagon of ice rods
        const c = cages[i],
          t = now - c.t0;
        if (t < 0) continue;
        if (t > c.ms) {
          cages.splice(i, 1);
          continue;
        }
        const a = Math.min(1, (c.ms - t) / 160);
        for (let j = 0; j < 6; j++) {
          if (hashOf(st, j + 3) < 0.25) continue;
          const b0 = (j / 6) * TAU,
            b1 = ((j + 1) / 6) * TAU,
            k = 0.7071,
            x0 = c.x + (Math.cos(b0) - Math.sin(b0)) * c.r * k,
            y0 = c.y + (Math.cos(b0) + Math.sin(b0)) * c.r * k * 0.5 - 14,
            x1 = c.x + (Math.cos(b1) - Math.sin(b1)) * c.r * k,
            y1 = c.y + (Math.cos(b1) + Math.sin(b1)) * c.r * k * 0.5 - 14;
          K.arcLine(x0, y0, x1, y1, Math.max(y0, y1) + 14, 3.4, 3.4, st * 5 + j, 0.3, 3);
          K.rend(K.BOLT, 0.5, c.hex, 1.7, 0.3, a);
        }
      }
      for (let i = balls.length - 1; i >= 0; i--) {
        const b = balls[i],
          u = (now - b.t0) / 520;
        if (u >= 1) {
          balls.splice(i, 1);
          continue;
        }
        const s = (0.5 + 0.7 * Math.sin(Math.min(1, u * 1.4) * 1.57)) * 15,
          a = 1 - u * u,
          z = b.z + u * 8;
        K.at(b.y + 4);
        put(air, K.GLOW, b.x, b.y - z, s * 2, s * 2, 0, 0, 0, 0xff50b0, 1.6, a * 0.9, 1);
        put(air, K.FLARE, b.x, b.y - z, s * 1.3, s * 1.3, now * 0.004, 0, 0, 0xffa0d8, 1.8, a, 0.6);
        K.at();
        for (let j = 0; j < 3; j++) {
          const an = hashOf(st, j + 20 + i) * TAU,
            r = s * (1 + 0.5 * hashOf(st, j + 40));
          K.arcLine(
            b.x,
            b.y - z,
            b.x + Math.cos(an) * r,
            b.y - z + Math.sin(an) * r,
            b.y + 4,
            3,
            1,
            st * 3 + j,
            0.4,
            3,
          );
          K.rend(K.BOLT, 0.2, 0xff78c8, 1.8, 0.35, a);
        }
      }
    }

    // Called for every landed shot, after the tower's own impact.
    function hit(t, x, y, z, target, shot, crit) {
      const lv = (t.nodes || NO).length,
        s = 1 + lv * 0.1,
        br = K.branch(t),
        mg = t.merge ? t.merge.key : '';
      if (t.key === 'thorn') thornHit(t, x, y, z, target);
      else if (t.key === 'beacon') {
        K.rays(x, y, z, 40 * s, 0xffe0a0, 1.8, 320);
        K.ring(x, y, 34 * s, 0xffd070, 1.4, 360, 0.6);
        K.pillar(x, y, 13, 44, 0xffd060, 480, 1.2);
        K.glow(x, y, z, 24, 0xffd080, 1.6, 240);
        K.twinkles(x, y, 12, 28, 5, 0xffe0a0, 700);
        K.light(x, y, 24, 0xffd890, 0.4, 260);
      } else if (!OWN[t.key]) {
        K.sparks(x, y, z, 8, 130, t.def ? t.def.color : 0xffffff, 2);
        K.rays(x, y, z, 20, t.def ? t.def.color : 0xffffff, 1.4, 180);
      }
      if (br === 'C' && C_HIT[t.key]) C_HIT[t.key](x, y, z, lv);
      if (K.master(t) && M_HIT[t.key]) M_HIT[t.key](x, y, z, br);
      if (mg && mg !== t.key) {
        const f = PAIR[pairOf(t)];
        if (f) f(x, y, z, s, t);
        else K.accentHit(mg, x, y, s);
      }
    }
    const OWN = { archer: 1, cannon: 1, frost: 1, fire: 1, lightning: 1 };
    // What the third branch and a mastery show on top of the tower's own impact.
    const C_HIT = {
      archer(x, y, z, lv) {
        K.rays(x, y, z, 26, 0xc8a0ff, 1.5, 220);
        K.glow(x, y, z, 12 + lv * 2, 0xd8b8ff, 1.8, 220, K.FLARE, 6);
      },
      cannon(x, y, z, lv) {
        K.dustRing(x, y, 30 + lv * 4, 10, W.season === 0 ? 0xe4eaf4 : 0xa89068, 0.5);
        K.decal(K.CRACKS, x, y, 26 + lv * 3, 2600, 160);
        K.shatter(x, y, 2, 6, 110, 2.6, K.EARTH(), 0, 1100, 1.5);
      },
      frost(x, y, z, lv) {
        for (let i = 0; i < 3 + lv; i++) {
          const p = spawn(K.FLAKE, x, y, z, 0x8ad4ff, 460);
          const a = (i / (3 + lv)) * TAU;
          p.vx = Math.cos(a) * 90;
          p.vy = Math.sin(a) * 45;
          p.drag = 1.6;
          p.size = 3;
          p.end = 6.5;
          p.spin = 6;
          p.gain = 1.5;
          p.add = 0.3;
        }
      },
      fire(x, y, z, lv) {
        K.ring(x, y, 28 + lv * 3, 0xff8a3a, 1.3, 340, 0.8);
        K.heat(x, y, 4, 34, 800, 1.2);
      },
    };
    const M_HIT = {
      archer(x, y, z, br) {
        K.rays(x, y, z, 40, 0xffd880, 1.8, 260);
        K.ring(x, y, 26, 0xffe0a0, 1.2, 300, 0.4);
        K.sparks(x, y, z, 6, 190, 0xffe090, 2.2);
      },
      cannon(x, y, z, br) {
        K.ring(x, y, 58, 0xffb060, 1.4, 520, 0.9, 40);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU;
          K.after(60 + i * 12, () => {
            const q = spawn(K.PUFF, x + Math.cos(a) * 24, y + Math.sin(a) * 12, 3, 0x4a403e, 760);
            q.vz = rnd(60, 100);
            q.drag = 1.6;
            q.size = 5;
            q.end = 14;
            q.heat = 1.1;
            q.alpha = 0.7;
            q.dep = -9;
          });
        }
      },
      frost(x, y) {
        K.icePatch(x, y, 9, 25, 20, 760);
        K.ring(x, y, 40, 0xaee6ff, 1.2, 420, 0.7);
      },
      fire(x, y) {
        K.flames(x, y, 24, 6, 2200, 11);
        K.ring(x, y, 36, 0xff8a30, 1.3, 420, 0.8);
      },
    };

    // ---------- reactions ----------
    // Each has its own shape, colour and way of moving: melt a drop (aqua, falls), superconduct a hexagon (violet, splits),
    // overload a star (gold, bursts), shatter a gem (ice white, flies apart), wildfire a swirl (green, turns), photosynth a
    // blossom (pink, opens). Reactions close together share one larger sign, and the more there are the fewer extras each brings.
    let react = 0;
    const signsUp = [];
    const RX = {
      melt: {
        e: 'E_DROP',
        hex: 0x5cd8e8,
        fx(x, y, z, q) {
          K.steam(x, y, 17, Math.round(6 * q), 900, 0.4);
          for (let i = 0, n = Math.round(9 * q); i < n; i++) {
            const a = rnd(TAU),
              v = rnd(40, 90),
              p = spawn(K.STREAK, x, y, z, 0x8ae8f4, rnd(380, 620));
            p.vx = Math.cos(a) * v;
            p.vy = Math.sin(a) * v * 0.5;
            p.vz = rnd(60, 130);
            p.g = 420;
            p.size = 1.5;
            p.gain = 1.5;
          }
          K.ring(x, y, 24, 0x9ae8f0, 1, 380, 0.8);
          K.glow(x, y, z, 22, 0xff8a40, 1.3, 220);
        },
      },
      superconduct: {
        e: 'E_HEX',
        hex: 0x9a7cff,
        fx(x, y, z, q) {
          K.shatter(x, y, z, Math.round(8 * q), 92, 2.6, [0x6a6488, 0xa89ad8], -0.25, 900);
          K.crawl(x, y, 24, 4, 0xa890ff, 320);
          K.sparks(x, y, z, Math.round(5 * q), 120, 0xb8a8ff, 2);
        },
      },
      overload: {
        e: 'E_STAR',
        hex: 0xffc21c,
        fx(x, y, z, q) {
          const R = ((REACTIONS.overload && REACTIONS.overload.radius) || 0.9) * W.U;
          K.ring(x, y, R, 0xffc830, 1.7, 300, 0.9);
          K.rays(x, y, z, 48, 0xffb428, 2.1, 260);
          K.sparks(x, y, z, Math.round(12 * q), 230, 0xffd050, 2.4);
          K.fireball(x, y, 4, Math.round(6 * q), 15, 0x5e534e, 460);
          K.decal(K.SCORCH, x, y, 16, 2200);
          K.light(x, y, 26, 0xffc040, 0.45, 220);
        },
      },
      shatter: {
        e: 'E_GEM',
        hex: 0xc4f0ff,
        fx(x, y, z, q) {
          for (let i = 0, n = Math.round(10 * q); i < n; i++) {
            const a = (i / n) * TAU + rnd(0.3),
              v = rnd(110, 190),
              p = spawn(K.SHARD, x, y, z, 0xbfeaff, rnd(260, 420));
            p.vx = Math.cos(a) * v;
            p.vz = Math.sin(a) * v;
            p.rot = Math.atan2(-p.vz, p.vx);
            p.drag = 3;
            p.size = rnd(5, 8);
            p.end = 3;
            p.asp = 0.3;
            p.gain = 1.4;
            p.add = 0.2;
          }
          K.shatter(x, y, z, Math.round(9 * q), 130, 2.5, 0x9fd8ff, -0.35, 900);
          K.flakes(x, y, 20, 26, Math.round(4 * q), 900);
        },
      },
      wildfire: {
        e: 'E_SWIRL',
        hex: 0x86dc2c,
        fx(x, y, z, q) {
          for (let i = 0; i < 3; i++) {
            const a0 = (i / 3) * TAU;
            K.comet(
              (u, o) => {
                const a = a0 + u * 3.6,
                  r = 6 + 30 * u;
                o.x = x + Math.cos(a) * r;
                o.y = y + Math.sin(a) * r * 0.5;
                o.z = 6 + 10 * Math.sin(u * 3.1);
              },
              420,
              0.55,
              4,
              0xb8ff70,
              1.05,
              0,
              { look: K.STREAM, head: false },
            );
          }
          K.flames(x, y, 22, Math.round(5 * q), 1300, 8.5, 0xa8ff60);
          spores(x, y, 20, Math.round(6 * q), 0xc0ff50);
          K.ring(x, y, 34, 0x9ae040, 1.1, 420, 0.7);
        },
      },
      photosynth: {
        e: 'E_BLOSSOM',
        hex: 0xff8cc8,
        fx(x, y, z, q) {
          const p = spawn(K.FLOWER, x, y, 0, 0xff9ad0, 900);
          p.flat = true;
          p.heat = 6;
          p.prog = 2;
          p.size = 16;
          p.end = 27;
          p.alpha = 1.6;
          p.rot = 0;
          petals(x, y, 22, 20, Math.round(7 * q), 0xffb0d8, 1300);
          K.twinkles(x, y, 18, 46, Math.round(8 * q), 0xffe080, 900, 2);
          K.pillar(x, y, 15, 34, 0xffd060, 620, 1.1);
        },
      },
    };
    function reaction(ev) {
      const { e, kind } = ev,
        r = RX[kind],
        p = e && e.def ? K.foeAt(e, F) : K.pj(ev.x || 0, ev.y || 0, F),
        x = p.x,
        y = p.y,
        z = e && e.def ? K.chest(e) : 12,
        now = K.now(),
        lord = e && e.boss && e.hp > 0;
      if (lord) {
        // many towers set off the same one over and over on a boss: it is shown once in a while
        const seen = e.fxReact || (e.fxReact = {});
        if (now - (seen[kind] ?? -1e9) < 2600) return;
        seen[kind] = now;
      }
      react += 1;
      const q = Math.max(0.35, 1 / (1 + 0.16 * Math.max(0, react - 2)));
      if (!r) {
        const c = globalThis.REACTIONS && REACTIONS[kind];
        K.ring(x, y, 30, c ? c.color : 0xffffff, 1.4, 380, 0.6);
        return;
      }
      for (let i = signsUp.length - 1; i >= 0; i--) if (now - signsUp[i].t0 > 620) signsUp.splice(i, 1);
      const near = signsUp.find((s) => s.kind === kind && now - s.t0 < 260 && Math.hypot(s.x - x, (s.y - y) * 2) < 30);
      if (near) {
        near.n = Math.min(4, near.n + 1);
        return;
      } // one sign for a knot of them
      if (signsUp.length < 24)
        signsUp.push({ kind, e: K[r.e], hex: r.hex, x, y, z, n: 1, t0: now, foe: e || null, seed: Math.random() });
      K.busy(true);
      r.fx(x, y, z, q);
      K.busy(false);
    }
    let packed = 0; // 0..1: many signs at once are drawn smaller and above the heads, so that the foes stay in sight
    function drawSigns(dt) {
      const now = K.now();
      let up = 0;
      for (const s of signsUp) if (now - s.t0 < 620) up++;
      packed += (clamp01((up - 2) / 5) - packed) * Math.min(1, dt * 14);
      for (const s of signsUp) {
        const t = now - s.t0,
          m = t / 620;
        if (m >= 1) continue;
        if (s.foe && s.foe.hp > 0) {
          const p = K.foeAt(s.foe, F);
          s.x = p.x;
          s.y = p.y;
        }
        const u = Math.min(1, t / 130),
          pop = 1 + 1.7 * Math.pow(u - 1, 3) + 0.7 * Math.pow(u - 1, 2),
          r = (25 + s.z * 0.42 + (s.n - 1) * 5) * Math.max(0.05, pop) * (1 + 0.12 * m) * (1 - 0.46 * packed),
          lord = s.foe && s.foe.boss,
          y = s.y - (lord ? 20 : s.z) - 2 - (lord ? 0 : packed * (s.z + 13));
        K.at(s.y - 7);
        // on a boss a small one beside him, never on his chest
        const x = lord ? s.x + (s.seed < 0.5 ? -1 : 1) * (s.foe.def.r * 1.6 + 16) : s.x,
          w = lord ? r * 0.5 : r;
        put(air, K.GLOW, x, y, w * 1.1, w * 1.1, 0, 0, 0, 0x140c1c, 1, 0.42 * (1 - m), 0);
        put(air, K.EMBLEM, x, y, w, w, 0, s.seed, s.e, s.hex, 1.5, 1, 0.12, m);
        K.at();
      }
    }

    // ---------- what stays on the ground ----------
    let steamAcc = 0;
    function fields(game, dt, time) {
      const now = K.now(),
        gt = game.gameTime || 0;
      for (const p of game.pools || NO) {
        // Firebomb pools
        const c = K.pj(p.x, p.y, F),
          x = c.x,
          y = c.y,
          fade = Math.min(1, (gt - p.born) / 160) * clamp01((p.until - gt) / 480),
          R = p.r * W.U * 1.12,
          seed = ((p.seed || 0) * 0.0137) % 1;
        if (fade <= 0) continue;
        put(ground, K.POOL, x, y, R, R, 0, seed, fade, 0, 1, 1, 0.1);
        put(ground, K.GLOW, x, y, R * 1.7, R * 1.7, 0, 0, 0, 0xff6a1c, 1, 0.34 * fade, 0.9);
        for (let i = 0; i < 6; i++) {
          const a = i * 2.4 + seed * 9,
            d = R * (0.2 + 0.62 * hashOf(i, p.seed | 0)),
            fx = x + Math.cos(a) * d,
            fy = y + Math.sin(a) * d * 0.5,
            s = (6.5 + 4.5 * hashOf(i + 9, p.seed | 0)) * (0.5 + 0.5 * fade);
          K.at(fy);
          K.busy(true);
          put(
            air,
            K.FLAME,
            fx,
            fy - s * 0.92,
            s * 0.62,
            s,
            0,
            (seed + i * 0.21) % 1,
            0.9 + 0.2 * fade,
            0xffffff,
            1.1,
            fade * 0.95,
            0.4,
          );
          K.busy(false);
        }
        K.at();
        if (dt > 0 && Math.random() < dt * 7) {
          const q = spawn(K.GLOW, x + rnd(-R, R) * 0.6, y + rnd(-R, R) * 0.3, 3, 0xff8a30, rnd(500, 1000));
          q.vz = rnd(22, 54);
          q.size = 1.6;
          q.end = 0.6;
          q.gain = 3;
          q.add = 1;
          q.sway = 4;
        }
        W.light(p.x * W.U, 14, p.y * W.U, 0xff7a2a, 0.035 * fade * (0.85 + 0.25 * W.noise(time * 8, seed * 30)), 80);
      }
      // Steam cones: it hisses out along the tower's aim, thin while idle, a white rush while it scalds somebody.
      steamAcc += dt;
      const puff = steamAcc > 0.045;
      if (puff) steamAcc = 0;
      for (const t of game.towers || NO) {
        const st = t.eff && t.eff.steam;
        if (!st || !puff || dt <= 0) continue;
        const hot = clamp01(1 - (gt - (t.steamHot === undefined ? -1e9 : t.steamHot)) / 600);
        if (hot <= 0 && Math.random() < 0.75) continue;
        const reach = 0.5 + st.reach,
          n = hot > 0 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const a = t.aim + rnd(-0.62, 0.62),
            ca = Math.cos(a),
            sa = Math.sin(a),
            ms = rnd(420, 700),
            v = ((reach * W.U) / (ms / 1000)) * rnd(1.1, 1.8),
            c = K.pj(t.x + ca * 0.42, t.y + sa * 0.42, F),
            p = spawn(K.PUFF, c.x, c.y, rnd(8, 18), 0xeef4fa, ms);
          p.vx = (ca - sa) * 0.7071 * v;
          p.vy = (ca + sa) * 0.35355 * v;
          p.vz = rnd(-6, 12);
          p.drag = 1.7;
          p.size = 3;
          p.end = rnd(9, 15);
          p.alpha = 0.2 + 0.32 * hot;
          p.spin = rnd(-1.5, 1.5);
          p.dep = 2;
        }
        if (hot > 0 && Math.random() < 0.3) K.heat(F.x, F.y, 10, 24, 300, 0.5);
      }
      status(game, dt, gt);
      for (const f of game.fields || NO) {
        const d = FIELD[f.kind];
        if (d) d(f, gt, dt, K.pj(f.x, f.y, F));
      }
      if (game.towers)
        for (const t of game.towers) {
          if (t.silencedUntil > gt) continue;
          if (t.wires) for (const o of t.wires) wire(t, o);
          if (t.beam && t.eff && t.eff.beam && ((game.enemies && game.enemies.length) || game.waveActive))
            beam(t, t.beam);
        }
    }
    // Poisoned, rooted or cracked foes wear it: bubbles rise from poison, vines hold the feet, violet sparks leak from armour.
    function status(game, dt, gt) {
      if (dt <= 0) return;
      for (const e of game.enemies || NO) {
        if (e.hp <= 0 || e.under) continue;
        const po = e.poison,
          stacks = po ? po.stacks || (typeof po === 'number' ? po : 1) : 0,
          sick = stacks > 0 && !(po.until < gt),
          held = e.rootUntil > gt + 200,
          /* a hedge renews its hold each frame and shows itself */ cracked = e.scUntil > gt;
        if (!sick && !held && !cracked) {
          if (e.fxRoot) e.fxRoot = 0;
          continue;
        }
        const p = K.foeAt(e, F),
          x = p.x,
          y = p.y,
          r = e.def.r,
          low = e.boss ? 0.4 : 1 - 0.45 * (e.w3crowd || 0); // a pack shares one cloud, a boss wears it at his feet
        if (sick) {
          put(
            ground,
            K.GLOW,
            x,
            y,
            r * 2,
            r * 2,
            0,
            0,
            0,
            0x78c828,
            1,
            (0.26 + 0.06 * Math.min(4, stacks)) * low * low,
            0.7,
          );
          if (Math.random() < dt * (2 + Math.min(5, stacks) * 1.6) * low) {
            const q = spawn(K.RING, x + rnd(-r, r), y, rnd(r * 0.5, r * 2) * low, 0x9ae83c, rnd(420, 760));
            q.vz = rnd(14, 30);
            q.size = 1.2;
            q.end = rnd(2.4, 4.2);
            q.heat = 0.6;
            q.gain = 1.5;
            q.add = 0.4;
            q.dep = 3;
          }
        }
        if (held && !(e.fxRoot > gt)) {
          const hold = Math.min(2600, e.rootUntil - gt);
          e.fxRoot = e.rootUntil;
          ringOfVines(
            x,
            y,
            r * (e.boss ? 1.4 : 1.05),
            5,
            e.boss ? 13 : Math.max(15, K.chest(e) * 1.15),
            Math.max(120, hold - 300),
            0,
            0,
            60,
          );
        }
        if (cracked && Math.random() < dt * 3)
          K.sparks(x + rnd(-r, r) * 0.6, y, rnd(r * 0.5, r * 1.8), 1, 60, 0xa890ff, 2);
      }
    }
    // ---------- what towers leave behind (game.fields, see src/rules/fields.js) ----------
    // Fields that are made of vines keep them here until td:field 'end'.
    const grown = new Map();
    const FIELD = {
      // a low iron cap with a slow heartbeat of light; it glares once its fuse burns
      mine(f, gt, dt, c) {
        const x = c.x,
          y = c.y,
          on = !(f.armAt > gt),
          beat = f.fuse ? 1 : on ? Math.pow(0.5 + 0.5 * Math.sin(gt * 0.004 + (f.x + f.y) * 5), 6) : 0,
          in_ = Math.min(1, (gt - (f.born || 0)) / 260),
          lift = (1 - in_) * 16;
        put(ground, K.GLOW, x, y + 1, 10, 10, 0, 0, 0, 0x120c0a, 1, 0.8 * in_, 0);
        put(ground, K.RING, x, y, 8.4, 8.4, 0, 0.3, 0.25, f.fuse ? 0xff5030 : 0xe0a850, 1.3, 0.9 * in_, 0.6);
        K.at(y + 3);
        put(air, K.CHIP, x, y - 3 - lift, 6.6, 4.6, 0, 0.2, 0, 0x4e4a50, 1, 1, 0);
        put(air, K.CHIP, x, y - 5.5 - lift, 3, 2.2, 0, 0.6, 0, 0x8a8078, 1, 1, 0);
        if (on)
          put(air, K.GLOW, x, y - 6, 3.4 + 8 * beat, 3.4 + 8 * beat, 0, 0, 0, 0xff5030, 2.2, 0.55 + 0.45 * beat, 1);
        K.at();
      },
      // black ice: a dark mirror with a white rim, and now and then a glint
      ice(f, gt, dt, c) {
        const a = Math.min(1, (gt - f.born) / 260) * clamp01((f.until - gt) / 500),
          x = c.x,
          y = c.y,
          R = f.r * W.U;
        if (a <= 0) return;
        put(ground, K.GLOW, x, y, R * 1.05, R * 1.05, 0, 0, 0, 0x0c2038, 1, 0.75 * a, 0);
        put(
          ground,
          K.FROST,
          x,
          y,
          R * 1.1,
          R * 1.1,
          0,
          (f.id * 0.137) % 1,
          0.1 + 0.9 * a,
          0xc4e8ff,
          1.05,
          a,
          0.15,
          R / 17,
        );
        put(ground, K.RING, x, y, R * 1.02, R * 1.02, 0, 0.2, 0.18, 0xe8f8ff, 1, 0.55 * a, 0.2);
        if (dt > 0 && Math.random() < dt * 3) K.twinkles(x, y, R * 0.7, 3, 1, 0xe8f8ff, 500, 1.8);
      },
      briar() {},
      hedge(f) {
        // it thins out as it is trampled
        const v = grown.get(f);
        if (!v) return;
        const keep = Math.ceil(v.length * Math.max(0.25, Math.min(1, f.hold / (f.hold0 || 1))));
        for (let i = keep; i < v.length; i++)
          if (v[i] && v[i].out > K.now()) {
            v[i].out = K.now();
            K.leaves(v[i].x, v[i].y, 14, 3, 50, 0x8ac850);
          }
        if (f.load > 0 && Math.random() < 0.08) K.leaves(c0(f).x + rnd(-10, 10), F.y, 12, 1, 40, 0x9ad860);
      },
      sprout(f, gt) {
        // the shoot snaps at whoever it bites
        const v = grown.get(f);
        if (!v) return;
        const u = (gt - (f.bit === undefined ? -1e9 : f.bit)) / 260,
          m = v[0],
          c = c0(f);
        // turned earth with a green rim, so the plant is found among the feet
        put(ground, K.GLOW, c.x, c.y, 15, 15, 0, 0, 0, 0x2a1a0c, 1, 0.7, 0);
        put(ground, K.RING, c.x, c.y, 15, 15, 0, 0.3, 0.2, 0xb8f060, 1.2, u < 1 ? 1 : 0.55, 0.5);
        if (u < 1) {
          const k = Math.sin(u * Math.PI);
          m.a = f.aim || 0;
          m.h = m.h0 * (1 + 0.5 * k);
          if (f.fxBit !== f.bit) {
            f.fxBit = f.bit;
            K.busy(true);
            K.leaves(c0(f).x, F.y, 10, 2, 60, 0xa8e060);
            K.busy(false);
          }
        } else m.h = m.h0;
      },
      // arrows keep falling in the circle
      rain(f, gt, dt, c) {
        const x = c.x,
          y = c.y,
          R = f.r * W.U,
          a = Math.min(1, (gt - f.born) / 200) * clamp01((f.until - gt) / 300);
        put(ground, K.GLOW, x, y, R * 1.1, R * 1.1, 0, 0, 0, 0x181426, 1, 0.4 * a, 0);
        put(ground, K.RING, x, y, R, R, 0, 0.4, 0.12, 0xffe0a0, 1.1, 0.5 * a, 0.6);
        for (let i = 0; i < 12; i++) {
          const t = gt * 0.0026 + hashOf(i, f.id),
            n = Math.floor(t),
            u = t - n,
            an = hashOf(i + n * 13, f.id + 1) * TAU,
            q = R * Math.sqrt(hashOf(i + n * 13, f.id + 2)),
            px = x + Math.cos(an) * q,
            py = y + Math.sin(an) * q * 0.5,
            fly = Math.min(1, u / 0.72),
            z = 130 * (1 - fly);
          K.at(py);
          if (fly < 1) {
            K.rp(px + 26 * (1 - fly) + 7, py - z - 26, 0.4, py, 0, 0);
            K.rp(px + 26 * (1 - fly), py - z, 1.8, py, 1, 1);
            K.rend(K.LINE, 0.3, 0xffe6b0, 1.6, 0.4, a);
          } else {
            put(air, K.STREAK, px + 2, py - 6, 6.5, 0.9, 1.3, 0, 0, 0xb89a68, 1, a * (1 - (u - 0.72) / 0.28), 0);
            if (dt > 0 && u < 0.76) {
              K.busy(true);
              K.chips(px, py, 2, 1, 40, 0xa8885a, 0.7);
              K.busy(false);
            }
          }
          K.at();
        }
      },
      // a wall of snow comes down the road
      avalanche(f, gt, dt, c) {
        const x = c.x,
          y = c.y,
          R = f.r * W.U;
        put(ground, K.GLOW, x, y, R * 1.6, R * 1.6, 0, 0, 0, 0xdcecff, 1, 0.5, 0.2);
        const an = f.aim || 0,
          gx = (Math.cos(an) - Math.sin(an)) * 0.7071,
          gy = (Math.cos(an) + Math.sin(an)) * 0.35355,
          nx = -gy * 2,
          ny = gx * 0.5; // along the road, and across it
        for (let row = 2; row >= 0; row--)
          for (let i = 0; i < 7; i++) {
            // three rows: a blue foot, a tumbling middle, a bright crest that curls over
            const v = (i / 6 - 0.5) * 2,
              h1 = hashOf(i, row + 4),
              lead = R * ((row === 0 ? 0.55 : row === 1 ? 0.15 : -0.3) - 0.5 * v * v),
              roll = gt * 0.009 + h1 * 6,
              px = x + gx * lead + nx * v * R * 0.95,
              py = y + gy * lead + ny * v * R * 0.95,
              s = (row === 2 ? 11 : 8.5) * (0.8 + 0.5 * h1) * (1 - 0.3 * v * v),
              h = (row === 0 ? 2 : row === 1 ? 7 : 11) * (1 - 0.45 * v * v) + 2.5 * Math.sin(roll);
            K.at(py + 3 - row);
            put(
              air,
              K.PUFF,
              px,
              py - h,
              s * 1.15,
              s,
              roll,
              h1,
              0,
              row === 0 ? 0x6f96c8 : row === 1 ? 0xb4d0ee : 0xf4f9ff,
              row === 2 ? 1 : 0.92,
              0.95,
              0,
            );
            if (row < 2)
              put(
                air,
                K.CHIP,
                px + gx * (8 - row * 5),
                py - 3 - (7 + row * 7) * Math.abs(Math.sin(roll)),
                4.6 + 2 * h1,
                4 + 1.6 * h1,
                roll * 1.6,
                h1,
                0,
                0x86b4e0,
                1,
                1,
                0,
              );
          }
        K.at();
        if (dt <= 0) return;
        if (Math.random() < dt * 34) K.shatter(x + rnd(-R, R) * 0.5, y, 8, 1, 90, 3, 0xd8ecff, -0.2, 700);
        if (Math.random() < dt * 40) {
          const p = spawn(K.PUFF, x + rnd(-R, R) * 0.6, y + rnd(-6, 6), 4, 0xeef6ff, rnd(700, 1200));
          p.vz = rnd(6, 18);
          p.size = 5;
          p.end = rnd(10, 16);
          p.alpha = 0.32;
          p.asp = 0.6;
          p.rot = 0;
          p.dep = -5;
        }
        if (!(f.fxMark > gt)) {
          f.fxMark = gt + 130;
          K.decal(K.FROST, x, y, R * 0.8, 2600, 160);
        }
      },
      // the firebird: two wings that beat, a long tail, and fire where it has flown
      phoenix(f, gt, dt, c) {
        const x = c.x,
          y = c.y,
          a = f.aim || 0,
          gx = (Math.cos(a) - Math.sin(a)) * 0.7071,
          gy = (Math.cos(a) + Math.sin(a)) * 0.35355,
          nx = -gy * 2,
          ny = gx * 0.5,
          z = 27,
          flap = Math.sin(gt * 0.017);
        K.at(y + 6);
        for (let s = -1; s < 2; s += 2)
          for (let k = 0; k < 3; k++) {
            const len = 38 - k * 8,
              sw = 0.25 + k * 0.45;
            for (let i = 0; i <= 5; i++) {
              const u = i / 5;
              K.rp(
                x + nx * s * len * u - gx * len * sw * u * u,
                y - z + ny * s * len * u - gy * len * sw * u * u - (Math.sin(u * 2.4) * 11 + u * 13 * flap),
                8.5 * (1 - u * 0.85) + 0.5,
                y + 6,
                1 - u * 0.35,
                1 - u * 0.6,
              );
            }
            K.rend(K.STREAM, 0.2 + k * 0.3, 0xffffff, 1.15, 0.3, 1);
          }
        for (let i = 0; i <= 7; i++) {
          const u = i / 7;
          K.rp(
            x - gx * 78 * u + nx * Math.sin(gt * 0.012 - u * 5) * 9 * u,
            y - z - gy * 78 * u + ny * Math.sin(gt * 0.012 - u * 5) * 9 * u + u * 9,
            9 * (1 - u * 0.8),
            y + 6,
            1 - u,
            1 - u * 0.7,
          );
        }
        K.rend(K.STREAM, 0.7, 0xffffff, 1.15, 0.3, 1);
        put(air, K.GLOW, x, y - z, 40, 40, 0, 0, 0, 0xff7a20, 1.2, 0.6, 1);
        put(air, K.FLARE, x + gx * 12, y - z + gy * 12 - 3, 11, 11, 0, 0, 0, 0xffe0a0, 2, 1, 0.5);
        K.at();
        put(ground, K.GLOW, x, y, 44, 44, 0, 0, 0, 0xff7a20, 1, 0.6, 1);
        W.light(f.x * W.U, 26, f.y * W.U, 0xff7a2a, 0.09, 120);
        if (dt > 0 && !(f.fxMark > gt)) {
          f.fxMark = gt + 90;
          K.busy(true);
          K.flames(x, y, 6, 1, 900, 8);
          K.busy(false);
        }
        if (dt > 0 && Math.random() < dt * 26) {
          const p = spawn(K.GLOW, x - gx * 20, y - gy * 20, z, 0xffa040, rnd(500, 900));
          p.vz = rnd(-20, 20);
          p.size = 2;
          p.end = 0.5;
          p.gain = 3;
          p.add = 1;
          p.sway = 6;
        }
      },
    };
    const c0 = (f) => K.pj(f.x, f.y, F);
    const FIELD_ON = {
      briar(f, x, y, R) {
        grown.set(f, briarBed(x, y, R, 18, 25, f.until - f.born));
      },
      hedge(f, x, y) {
        const v = [],
          a = (f.aim || 0) + Math.PI / 2,
          dx = Math.cos(a),
          dy = Math.sin(a);
        for (let i = 0; i < 20; i++) {
          const u = (((i * 7) % 20) / 19 - 0.5) * 1.15 * W.U,
            w = rnd(-5, 5),
            px = (dx - dy) * 0.7071,
            py = (dx + dy) * 0.35355,
            o = vine(
              x + px * u + rnd(-3, 3),
              y + py * u + w * 0.5,
              a + (i % 2 ? 0 : Math.PI) + rnd(-0.4, 0.4),
              rnd(32, 44),
              i * 12,
              1e9,
              0,
              i % 4 === 0 ? 0xffffff : 0,
              420,
            );
          if (o) v.push(o);
        }
        grown.set(f, v);
        K.dustRing(x, y, 26, 8, W.season === 0 ? 0xe4eaf4 : 0x9a8258, 0.45);
      },
      sprout(f, x, y) {
        const v = [];
        for (let i = 0; i < 3; i++) {
          const o = vine(
            x + (i ? rnd(-5, 5) : 0),
            y + (i ? rnd(-3, 3) : 0),
            rnd(TAU),
            i ? rnd(17, 22) : 46,
            i * 40,
            1e9,
            0,
            i ? 0 : 0xff6aa8,
            420,
          );
          if (o) {
            o.h0 = o.h;
            v.push(o);
          }
        }
        if (v.length) grown.set(f, v);
        K.leaves(x, y, 6, 4, 40, 0xa8dc60);
      },
      mine(f, x, y) {
        K.after(200, () => {
          K.busy(true);
          K.dustRing(x, y, 10, 4, 0x9a8258, 0.35);
          K.busy(false);
        });
      },
      ice(f, x, y, R) {
        K.ring(x, y, R, 0xbfeaff, 1, 320, 0.7);
      },
      avalanche(f, x, y) {
        K.dustRing(x, y, 44, 14, 0xeef6ff, 0.6);
        K.ring(x, y, 44, 0xc8e8ff, 1.2, 420, 0.7);
      },
      phoenix(f, x, y) {
        K.fireball(x, y, 10, 9, 20, 0x5a3a30, 600);
        K.ring(x, y, 50, 0xffa040, 1.7, 460, 0.7);
        K.rays(x, y, 26, 70, 0xffb050, 1.8, 460);
        K.light(x, y, 40, 0xff9040, 0.9, 420, true);
      },
    };
    const BURST = {
      mine(x, y, R) {
        K.explosion(x, y, 0.72);
        K.shatter(x, y, 4, 7, 170, 1.8, [0x4e4a50, 0x8a8078], 0.6, 1100, 1.3);
      },
      sky(x, y, R) {
        K.ring(x, y, R, 0xffe0a0, 1.5, 420, 0.6);
        K.dustRing(x, y, R * 0.8, 10, W.season === 0 ? 0xe4eaf4 : 0xb59a78, 0.4);
        for (let i = 0; i < 9; i++) {
          const a = rnd(TAU),
            d = R * Math.sqrt(rnd()),
            px = x + Math.cos(a) * d,
            py = y + Math.sin(a) * d * 0.5;
          K.comet(
            (u, o) => {
              o.x = px + 30 * (1 - u);
              o.y = py;
              o.z = 150 * (1 - u);
            },
            170,
            0.35,
            2,
            0xffe6b0,
            1.7,
            i * 22,
            { head: false, onEnd: () => K.chips(px, py, 2, 2, 60, 0xa8885a, 0.8) },
          );
        }
      },
      // Dry Tinder: the fires of two towers go up at once
      tinder(x, y, R) {
        // The foe burns already, so it takes a white flash, a tall ball of fire and dark smoke to be told from that.
        K.glow(x, y, 18, 46, 0xffe8b0, 1.9, 200, K.GLOW, 14);
        K.glow(x, y, 18, 60, 0xfff4d8, 2.2, 150, K.FLARE, 15);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU,
            p = spawn(K.PUFF, x + Math.cos(a) * 7, y + Math.sin(a) * 3.5, 16 + rnd(8), 0x4a3634, rnd(420, 760));
          p.vx = Math.cos(a) * 46;
          p.vy = Math.sin(a) * 20;
          p.vz = rnd(36, 84);
          p.drag = 3;
          p.size = 7;
          p.end = rnd(12, 18);
          p.heat = rnd(0.9, 1.3);
          p.alpha = 0.9;
          p.spin = rnd(-1.6, 1.6);
          p.dep = i % 3 ? 12 : -8;
        }
        K.ring(x, y, R, 0xffe0a0, 2, 420, 0.9);
        K.sparks(x, y, 12, 12, 190, 0xffd070, 2.2);
      },
      nightshade(x, y, R) {
        const p = spawn(K.VENOM, x, y, 0, 0x7ac030, 1500);
        p.flat = true;
        p.heat = 1;
        p.size = R * 0.4;
        p.end = R * 1.1;
        p.alpha = 1;
        K.ring(x, y, R, 0xb050e0, 1.5, 420, 0.8);
        mist(x, y, R, 7, 0x7a9a40, 1300, 0.42);
        spores(x, y, R * 0.9, 14, 0xb8f040, 1300);
        petals(x, y, R * 0.6, 16, 8, 0xb050e0, 1300);
      },
      iceburst(x, y, R) {
        PAIR['cannon+frost'](x, y);
        K.ring(x, y, R, 0xaee6ff, 1.4, 360, 0.7);
      },
    };
    function briarBed(x, y, R, n, h, ms) {
      const v = [];
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          d = R * Math.sqrt(rnd(0.05, 0.9)),
          o = vine(
            x + Math.cos(a) * d,
            y + Math.sin(a) * d * 0.5,
            rnd(TAU),
            h * rnd(0.7, 1.25),
            rnd(180),
            ms - 420,
            0,
            i % 4 ? 0 : 0xffb0d0,
            360,
          );
        if (o) v.push(o);
      }
      return v;
    }
    function field(ev) {
      if (!isFinite(ev.x)) return;
      const { f, kind, phase } = ev,
        p = K.pj(ev.x, ev.y, F),
        x = p.x,
        y = p.y,
        R = (ev.r || 0.6) * W.U;
      if (phase === 'start') {
        if (f && FIELD_ON[kind]) FIELD_ON[kind](f, x, y, R);
      } else if (phase === 'burst') {
        if (BURST[kind]) BURST[kind](x, y, R);
        else K.ring(x, y, R, 0xffe0a0, 1.3, 380, 0.7);
      } else if (phase === 'end' && f && grown.has(f)) {
        for (const v of grown.get(f)) if (v.out > K.now()) v.out = K.now() + rnd(160);
        grown.delete(f);
      }
    }
    // A live wire between two towers: a taut dark cable, light that creeps along it and now and then a jump of current.
    const WA = { x: 0, y: 0 };
    function wire(t, o) {
      const a = K.pj(t.x, t.y, F),
        x0 = a.x,
        y0 = a.y,
        z0 = K.top(t) * 0.82,
        b = K.pj(o.x, o.y, WA),
        x1 = b.x,
        y1 = b.y,
        z1 = K.top(o) * 0.72,
        st = Math.floor(K.now() / 46),
        d = Math.max(y0, y1),
        L = Math.hypot(x1 - x0, y1 - y0);
      for (let i = 0; i <= 8; i++) {
        const u = i / 8;
        K.rp(
          lerp(x0, x1, u),
          lerp(y0 - z0, y1 - z1, u) + Math.sin(u * Math.PI) * L * 0.07,
          2.6,
          lerp(y0, y1, u),
          1,
          0.6,
        );
      }
      K.rend(K.LINE, 0.3, 0xffd850, 1.25, 0.35, 0.8);
      if (hashOf(st >> 2, t.c * 7 + o.c) > 0.35) {
        K.arcLine(x0, y0 - z0, x1, y1 - z1 + L * 0.05, d, 2.6, 2.6, st * 3 + t.c, 0.12, 4);
        K.rend(K.BOLT, 0.4, 0xffe070, 1.7, 0.35, 0.9);
      }
      const u = (K.now() * 0.0011 + t.c * 0.3) % 1;
      put(
        air,
        K.FLARE,
        lerp(x0, x1, u),
        lerp(y0 - z0, y1 - z1, u) + Math.sin(u * Math.PI) * L * 0.07,
        6,
        6,
        0,
        0,
        0,
        0xfff0a0,
        2,
        Math.sin(u * Math.PI),
        0.7,
      );
    }
    // The lighthouse beam: a cone of warm light in the air, a pool of it running over the ground; it whitens as it heats.
    function beam(t, B) {
      const a = K.pj(t.x, t.y, F),
        x0 = a.x,
        y0 = a.y,
        z = K.top(t) * 0.86,
        ca = Math.cos(B.a),
        sa = Math.sin(B.a),
        L = B.len,
        hot = Math.min(1, (B.hot || 0) / 2),
        hex = hot > 0.6 ? 0xfff0c8 : 0xffd070;
      for (let k = 0; k < 2; k++) {
        const w = k ? 0.42 : 1,
          g = k ? 1.3 : 0.9,
          al = k ? 0.34 + 0.3 * hot : 0.2;
        for (let i = 0; i <= 6; i++) {
          const u = i / 6,
            q = K.pj(t.x + ca * L * u, t.y + sa * L * u, WA);
          K.rp(q.x, q.y - z * (1 - u) * (1 - 0.25 * u), (4 + 26 * u) * w, Math.max(q.y, y0) + 2, 1 - 0.55 * u, 1);
        }
        K.rend(K.LINE, 0.3, hex, g * (1 + 0.6 * hot), 0.9, al);
      }
      for (let i = 1; i <= 4; i++) {
        const u = i / 4,
          q = K.pj(t.x + ca * L * u, t.y + sa * L * u, WA),
          r = (0.34 + 0.11 * L * u) * W.U * 1.5;
        put(ground, K.GLOW, q.x, q.y, r, r, 0, 0, 0, hex, 1, 0.24 + 0.2 * hot + (B.on ? 0.08 : 0), 1);
      }
      put(air, K.FLARE, x0, y0 - z, 15 + 8 * hot, 15 + 8 * hot, 0, 0, 0, 0xffe6b0, 1.8, 0.9, 0.7);
    }

    return {
      init(k) {
        K = k;
        ({ W, T, TAU, rnd, lerp, clamp01, put, ground, air, spawn } = K);
        W.fields = true;
        buildVines();
        shots();
        Object.assign(K, { hit, muzzle, vine, ringOfVines, leaves, petals, spores, mist, skyBolt });
        K.arcHit = (t, b) => {
          const f = t.merge && PAIR[pairOf(t)];
          if (f) {
            K.busy(true);
            f(b.x1, b.g, b.g - b.y1, b.t ? 1 : 0.7, t);
            K.busy(false);
          }
        };
      },
      frame(game, dt, time) {
        react *= Math.exp(-dt / 0.5);
        fields(game, dt, time);
        drawArcs();
        drawVines();
        drawSigns(dt);
      },
      clear() {
        vines.length = skies.length = cages.length = balls.length = signsUp.length = 0;
        react = packed = 0;
        grown.clear();
      },
      on: {
        'td:field': field,
        'td:reaction': reaction,
        // A root takes hold: the ground gives a jerk (the vines themselves follow e.rootUntil).
        'td:root': ({ e, ms }) => {
          if (!e || !e.def) return;
          const p = K.foeAt(e, F),
            x = p.x,
            y = p.y;
          if (!(e.rootUntil > 0)) ringOfVines(x, y, e.def.r * 1.05, 5, Math.max(16, K.chest(e) * 1.2), ms || 800);
          K.dustRing(x, y, e.def.r * 1.8, 6, W.season === 0 ? 0xe4eaf4 : 0x9a8258, 0.42);
          K.shatter(x, y, 1, 4, 80, 2, K.EARTH(), 0, 800, 1.3);
          leaves(x, y, 4, 4, 60, 0x8ac850);
        },
        'td:poison': ({ e, stacks }) => {
          if (!e || !e.def || react > 6) return;
          const p = K.foeAt(e, F);
          K.busy(true);
          spores(p.x, p.y, e.def.r, 2 + Math.min(4, stacks || 1), 0x9ae83c, 800);
          K.busy(false);
        },
      },
    };
  })(),
);
