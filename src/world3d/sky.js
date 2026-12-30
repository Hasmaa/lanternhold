// World 3D: sky (see docs/WORLD3D.md). Ray-marched clouds that hang where the cloud shadows fall, sea mist in real
// layers, the winter aurora, light inside storm clouds, and birds that belong to a season (swallows, geese).
// The clouds are marched at half resolution into their own target and laid over the scene. They keep off the island:
// the density is worn away over land, so a cloud frays at the coast and never hides the board.
'use strict';

(() => {
  let T, W, U;
  const S = {},
    H0 = 78,
    H1 = 208; // the cloud slab, world y
  const u = {}; // uniforms shared by the passes of this file
  const seen = { game: null, bolt: 0, boltAt: 0 };
  const rnd = (i, k) => hash(i, 11, 7300 + k);

  // ---------- a tiling 3D noise, baked on the GPU slice by slice: r soft billows, g small billows, b fine ones ----------
  function bakeNoise(n = 96) {
    const rt = new T.WebGL3DRenderTarget(n, n, n, { depthBuffer: false });
    Object.assign(rt.texture, {
      format: T.RGBAFormat,
      type: T.UnsignedByteType,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      wrapS: T.RepeatWrapping,
      wrapT: T.RepeatWrapping,
      wrapR: T.RepeatWrapping,
      generateMipmaps: false,
    });
    const m = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uZ: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 vUv; uniform float uZ;
        vec3 h3(vec3 p, float per){ p = mod(p, per); p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
        float worley(vec3 p, float per){ p *= per; vec3 i = floor(p), f = fract(p); float d = 1.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 g = vec3(float(x), float(y), float(z)), o = g + h3(i + g, per) - f; d = min(d, dot(o, o)); } return 1. - sqrt(d); }
        float value(vec3 p, float per){ p *= per; vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          #define V(a, b, c) h3(i + vec3(a, b, c), per).x
          return mix(mix(mix(V(0,0,0), V(1,0,0), f.x), mix(V(0,1,0), V(1,1,0), f.x), f.y), mix(mix(V(0,0,1), V(1,0,1), f.x), mix(V(0,1,1), V(1,1,1), f.x), f.y), f.z); }
        void main(){ vec3 p = vec3(vUv, uZ); float w = worley(p, 4.) * .62 + worley(p, 8.) * .26 + worley(p, 16.) * .12, v = value(p, 4.) * .5 + value(p, 8.) * .3 + value(p, 16.) * .2;
          gl_FragColor = vec4(clamp(w * .75 + v * .35, 0., 1.), worley(p, 8.) * .6 + worley(p, 16.) * .28 + worley(p, 32.) * .12, worley(p, 16.) * .6 + worley(p, 32.) * .4, v); }`,
    });
    const q = new T.Mesh(new T.PlaneGeometry(2, 2), m),
      cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    q.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      m.uniforms.uZ.value = (i + 0.5) / n;
      W.renderer.setRenderTarget(rt, i);
      W.renderer.render(q, cam);
    }
    W.renderer.setRenderTarget(null);
    m.dispose();
    q.geometry.dispose();
    return rt.texture;
  }
  const NOISE3 = 'uniform highp sampler3D uN3; vec4 n3(vec3 p){ return texture(uN3, p); }';

  // ---------- passes ----------
  const AUH = 26; // how high the aurora's light lies over the sea
  const MAP = 3600; // world size of the coverage map, centred on the island
  const quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  function pass(fs, uniforms) {
    return new T.ShaderMaterial({
      vertexShader: quadVS,
      fragmentShader: fs,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
  }
  function buildClouds() {
    S.quad = new T.Mesh(new T.PlaneGeometry(2, 2));
    S.quad.frustumCulled = false;
    S.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    S.covRT = new T.WebGLRenderTarget(512, 512, { depthBuffer: false, type: T.HalfFloatType });
    S.cloudRT = new T.WebGLRenderTarget(4, 4, { depthBuffer: false, type: T.HalfFloatType });
    // Coverage: the same field that darkens the land (w3cloud), so every cloud stands over its own shadow.
    S.cov = pass(
      `${W.GLSL} varying vec2 vUv; uniform vec2 uMid; uniform float uThick;
      // A field of round heads, one per cell, that drifts with the clouds: how high the cloud stands here, 0 to 1 per cell size.
      float heads(vec2 p, float cell, float sd){ p /= cell; vec2 i = floor(p), f = p - i; float h = 0.;                       // summed as a soft maximum, so heads melt into each other without a crease
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { vec2 g = vec2(float(x), float(y)), k = i + g; float a = w3hash(k + sd), b = w3hash(k + sd + 31.7), r = .52 + .42 * w3hash(k + sd + 63.1);
          vec2 o = g + .2 + .6 * vec2(a, b) - f; float q = 1. - dot(o, o) / (r * r); if (q > 0.) { float e = q * r * r; h += e * e * e; } } return pow(h, 1. / 6.); }
      void main(){ vec2 p = (vUv - .5) * ${MAP}. + uMid; float c = 1. - w3cloud(p), big = w3fbm(p * .0031 + vec2(uTime * .02, uTime * .008) + 40.);
        c = max(c, uThick * smoothstep(.40, .62, big)); float wide = 0.; for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472; wide += 1. - w3cloud(p + vec2(cos(a), sin(a)) * 62.); } wide = max(wide / 6., uThick * smoothstep(.40, .62, big)); // how far this is from the cloud's edge: small clouds stay low
        // b: the height of the top. Broad heads carry smaller ones, and both sink towards the rim, so no side stands straight.
        vec2 q = p + uTime * vec2(5.238, 2.143); q += (vec2(w3noise(q * .013), w3noise(q * .013 + 40.)) - .5) * 20.;
        float in0 = smoothstep(.04, .95, min(c * 1.15, wide * 1.3)), rise = sqrt(in0), hd = heads(q, 118., 3.), top = rise * (.15 + .76 * hd + .34 * heads(q, 52., 90.) * (.4 + .6 * rise)) - .13 * (1. - smoothstep(.1, .7, in0)) * (1. - smoothstep(.2, .75, hd)); // between two heads the rim draws in
        gl_FragColor = vec4(c, wide, top, 1.); }`,
      { ...W.uniforms, uCloud: { value: 1 }, uMid: u.uMid, uThick: u.uThick },
    );
    S.march = pass(
      `${W.GLSL} ${NOISE3} varying vec2 vUv; uniform sampler2D uCov; uniform vec3 uC0, uSunDir, uSunCol, uSkyCol, uLow, uAuA; uniform vec2 uMid, uSize, uClear[5]; uniform vec4 uBolt; uniform float uFair, uDark, uAurora;
      const vec3 R = vec3(.70710678, 0., -.70710678), Up = vec3(-.35355339, .8660254, -.35355339), D = vec3(-.61237244, -.5, -.61237244);
      float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
      vec3 cover(vec3 p){ vec2 g = p.xz - uSunDir.xz / uSunDir.y * ${((H0 + H1) / 2 + 30).toFixed(1)}; return texture2D(uCov, (g - uMid) / ${MAP}. + .5).rgb; }
      // Density at p. keep is what the coast leaves of it. big skips the finest billows (used toward the sun).
      float dens(vec3 p, float keep, bool fine){
        vec3 cw = cover(p); float c = cw.x - (1. - keep); if (c <= .01) return 0.;
        float h = (p.y - ${H0}.) / ${H1 - H0}., top = cw.z * smoothstep(0., .55, c), body = min(min((top - h) * 2.5, c * 2.2), (h - .12 * (1. - top)) * 7.); if (body <= 0.) return 0.; // a dome over a gently rounded base
        vec3 q = p + vec3(uTime * 5.2, uTime * .8, uTime * 2.1);
        vec4 n = n3(q * vec3(.0050, .0064, .0050)); float d = min(body, 1.2) - (1. - n.r) * 1.25 + .30;
        if (d <= 0.) return 0.;
        vec4 e = n3(q * .0125 + n.a * .09); d -= (1. - e.g) * .62 * (1. - .6 * clamp(d, 0., 1.));
        if (fine) d -= (1. - n3(q * .0235 + e.r * .08).b) * .24 * (1. - d);
        return clamp(d * 5., 0., 1.); }
      void main(){
        vec2 s = (vUv - .5) * uSize; vec3 Q = uC0 + R * s.x + Up * s.y;                          // a point of this pixel's ray
        vec3 g0 = Q - D * (Q.y / D.y); vec2 tile = g0.xz / U_; float sd = w3island(tile), keep = smoothstep(1.2, 9.5, sd + (w3noise(tile * .5) - .5) * 2.) * uFair;
        vec2 o = vec2((g0.x - g0.z) * .70710678, -(g0.x + g0.z) * .35355339 + 228.);           // the same point in logical px, sy upside down
        for (int i = 0; i < 5; i++) keep *= 1. - smoothstep(150., 70., length((o - uClear[i]) * vec2(1., 1.25)));     // clouds part round the islets
        vec3 col = vec3(0.); float tr = 1.;
        if (keep > .02) {
          vec3 a = Q - D * ((Q.y - ${H1}.) / D.y), acc = vec3(0.); const int N = 64; float L = ${(H1 - H0) / 0.5}., st = L / float(N), j = ign(gl_FragCoord.xy);
          for (int i = 0; i < N; i++) { vec3 p = a + D * st * (float(i) + j); float d = dens(p, keep, true); if (d < .004) continue;
            float tau = 0.; for (int k = 1; k < 6; k++) { float f = float(k); tau += dens(p + uSunDir * (f * f * 3.4 + 2.), keep, k < 3) * (2. * f + 1.) * 3.4; }
            float h = clamp((p.y - ${H0}.) / ${H1 - H0}., 0., 1.), sun = exp(-tau * .10) * .84 + exp(-tau * .016) * .22, edge = 1. - exp(-d * 5.);
            vec3 lit = uSunCol * sun * mix(1.12, .9, edge) + mix(uLow, uSkyCol, smoothstep(-.05, .8, h)) * (.42 + .4 * h) * (.6 + .4 * exp(-tau * .05));
            lit += vec3(.9, 1.05, 1.9) * uBolt.w * exp(-dot(p.xz - uBolt.xy, p.xz - uBolt.xy) / (uBolt.z * uBolt.z)) * (.35 + .9 * (1. - d));
            if (uAurora > .004) lit += uAuA * .10 * uAurora * h;
            float al = 1. - exp(-d * st * .085); acc += tr * al * lit; tr *= 1. - al; if (tr < .02) break; }
          col = col * tr + acc * .86; tr = 1. - (1. - tr) * .86; }
        // Their shadow on the sea, at the place the sun throws it.
        float sh = texture2D(uCov, (g0.xz - uMid) / MAP_ + .5).r * smoothstep(.6, 5., sd) * uFair * .52; col += vec3(.006, .012, .035) * sh * tr; tr *= 1. - sh;
        gl_FragColor = vec4(col, 1. - tr); }`
        .replaceAll('U_', U.toFixed(5))
        .replaceAll('MAP_', MAP + '.'),
      Object.assign({ ...W.uniforms, uCov: { value: S.covRT.texture } }, u),
    );
    // The aurora has its own picture. It is laid over the sea before the clouds, and with a depth: whatever stands higher
    // than AUH above the sea in front of it (the keep's flag, treetops, a lighthouse) keeps its colours.
    S.aurRT = new T.WebGLRenderTarget(4, 4, { depthBuffer: false, type: T.HalfFloatType });
    S.aur = pass(
      `${W.GLSL} varying vec2 vUv; uniform vec3 uC0, uAuA, uAuB; uniform vec2 uSize; uniform float uAurora;
      const vec3 R = vec3(.70710678, 0., -.70710678), Up = vec3(-.35355339, .8660254, -.35355339), D = vec3(-.61237244, -.5, -.61237244);
      // Aurora: three curtains of light over the far sea. X runs along the screen, Y up it, both in logical px.
      vec3 aurora(vec2 s, float sea){ vec3 c = vec3(0.); float wing = abs(s.x) * .43;
        for (int i = 0; i < 3; i++) { float f = float(i), X = s.x * .0042 + f * 3.7, w = (w3noise(vec2(X * 1.5 + uTime * .05, uTime * .035 + f * 9.)) - .5) * 110. + sin(X * 5. + uTime * .16 + w3noise(vec2(X * 2., uTime * .06)) * 4.) * 20.;
          float base = 128. + f * 34. - wing + w, v = (s.y - base) / (150. + 40. * f); if (v < -.12) continue;
          float rays = .35 + .65 * pow(w3noise(vec2(s.x * .055 + w * .05 + uTime * .22, f * 7.)), 1.5) + .5 * w3noise(vec2(s.x * .17 - uTime * .3, f * 5.)) * w3noise(vec2(s.x * .02, uTime * .2));
          float a = smoothstep(-.1, .035, v) * exp(-max(v, 0.) * 3.1) * rays * (.45 + .75 * smoothstep(.3, .75, w3noise(vec2(X * 1.1 - uTime * .04, f * 3. + uTime * .03))));
          c += (mix(uAuA, uAuB, smoothstep(.12, .75, v + .15 * w3noise(vec2(X * 3., 2.)))) + vec3(.5, .9, .7) * exp(-abs(v) * 26.) * .35) * a; }
        return c * sea; }
      void main(){ vec2 s = (vUv - .5) * uSize; vec3 Q = uC0 + R * s.x + Up * s.y, g0 = Q - D * (Q.y / D.y); float sd = w3island(g0.xz / ${U.toFixed(5)});
        vec2 o = vec2((g0.x - g0.z) * .70710678, -(g0.x + g0.z) * .35355339 + 228.);
        gl_FragColor = vec4(aurora(o - vec2(72., 0.), smoothstep(.2, 4., sd) * smoothstep(-10., 90., o.y)) * uAurora, 0.); }`,
      Object.assign({ ...W.uniforms }, u),
    );
    const am = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneFactor,
      uniforms: { tC: { value: S.aurRT.texture }, uC0: u.uC0, uSize: u.uSize },
      vertexShader: `varying vec2 vUv; uniform vec3 uC0; uniform vec2 uSize; const vec3 R = vec3(.70710678, 0., -.70710678), Up = vec3(-.35355339, .8660254, -.35355339), D = vec3(-.61237244, -.5, -.61237244);
        void main(){ vUv = uv; vec2 s = (uv - .5) * uSize; vec3 Q = uC0 + R * s.x + Up * s.y; vec4 c = projectionMatrix * viewMatrix * vec4(Q - D * ((Q.y - ${(W.SEA + AUH).toFixed(1)}) / D.y), 1.); gl_Position = vec4(position.xy, c.z / c.w, 1.); }`,
      fragmentShader:
        'varying vec2 vUv; uniform sampler2D tC; void main(){ gl_FragColor = vec4(texture2D(tC, vUv).rgb, 0.); }',
    });
    S.aurora = new T.Mesh(new T.PlaneGeometry(2, 2), am);
    S.aurora.frustumCulled = false;
    S.aurora.renderOrder = 39;
    S.aurora.userData.noMirror = true;
    W.scene.add(S.aurora);
    // The overlay: a small tent filter (1 2 1 texels) hides the march's grain. On enlarged texels it weighs four a side by
    // 1-f, 2-f, 1+f, f, which is two linear reads.
    const m = pass(
      `varying vec2 vUv; uniform sampler2D tC; uniform vec2 uPx; void main(){ vec2 b = vUv / uPx - .5, f = fract(b), i = floor(b) - .5, w0 = (3. - 2. * f) * .25, w1 = (1. + 2. * f) * .25, a0 = (i + (2. - f) / (3. - 2. * f)) * uPx, a1 = (i + 2. + f / (1. + 2. * f)) * uPx;
      vec4 c = (texture2D(tC, a0) * w0.x + texture2D(tC, vec2(a1.x, a0.y)) * w1.x) * w0.y + (texture2D(tC, vec2(a0.x, a1.y)) * w0.x + texture2D(tC, a1) * w1.x) * w1.y;
      if (c.a <= 0. && c.r + c.g + c.b <= 0.) discard; gl_FragColor = c; }`,
      { tC: { value: S.cloudRT.texture }, uPx: { value: new T.Vector2() } },
    );
    m.transparent = true;
    m.blending = T.CustomBlending;
    m.blendSrc = T.OneFactor;
    m.blendDst = T.OneMinusSrcAlphaFactor;
    m.blendEquation = T.AddEquation;
    S.over = new T.Mesh(new T.PlaneGeometry(2, 2), m);
    S.over.frustumCulled = false;
    S.over.renderOrder = 40;
    W.scene.add(S.over);
  }
  function draw(mat, rt) {
    S.quad.material = mat;
    W.renderer.setRenderTarget(rt);
    W.renderer.render(S.quad, S.cam);
  }
  function renderClouds() {
    const v = W.view,
      pr = W.pr || 1,
      w = Math.max(8, Math.round((v.w * v.k * pr) / 2)),
      h = Math.max(8, Math.round((v.h * v.k * pr) / 2));
    if (S.cloudRT.width !== w || S.cloudRT.height !== h) {
      S.cloudRT.setSize(w, h);
      S.over.material.uniforms.uPx.value.set(1 / w, 1 / h);
    }
    const a = (v.cx - OX) / 24,
      b = (v.cy - OY) / 12;
    // Clouds drift a tenth of a pixel a frame, so a still camera needs a new picture only every fourth frame (see W.beat
    // in core.js). Lightning in them is never late.
    const at = v.cx + v.cy * 3 + v.w * 7 + w;
    if (W.beat !== 3 && at === S.seenAt && !u.uBolt.value.w && S.drawn) return;
    S.seenAt = at;
    S.drawn = true;
    u.uC0.value.set(((a + b) / 2) * U, 0, ((b - a) / 2) * U);
    u.uSize.value.set(v.w, v.h);
    const au = u.uAurora.value > 0.004;
    if (au || !S.warm) {
      S.warm = true;
      if (S.aurRT.width !== w || S.aurRT.height !== h) S.aurRT.setSize(w, h);
      draw(S.aur, S.aurRT);
    }
    S.aurora.visible = au;
    draw(S.cov, S.covRT);
    draw(S.march, S.cloudRT);
    W.renderer.setRenderTarget(null);
  }

  // ---------- sea mist: thin sheets one above the other, so rocks, hulls and the cliff foot stand in it ----------
  function buildMist() {
    const n = 9,
      g = new T.PlaneGeometry(4200, 4200).rotateX(-Math.PI / 2),
      m = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          ...W.uniforms,
          uN3: u.uN3,
          uMist: { value: 0 },
          uMistCol: { value: new T.Color() },
          uMistLow: { value: new T.Color() },
        },
        vertexShader:
          'varying vec3 vW; varying float vK; void main(){ vec4 w = instanceMatrix * vec4(position, 1.); vW = w.xyz; vK = float(gl_InstanceID) / 8.; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `${W.GLSL} ${NOISE3} varying vec3 vW; varying float vK; uniform float uMist; uniform vec3 uMistCol, uMistLow;
        void main(){ float sd = w3island(vW.xz / ${U.toFixed(5)}); if (sd < .7) discard; vec3 p = vec3(vW.x + uTime * 4., vW.y * 2.2 + uTime * .7, vW.z + uTime * 1.6);
          float n = n3(p * .0021).r * .62, need = mix(.80, .36, uMist) + vK * .26; if (n + .43 < need) discard; // clear air whatever the finer noise says
          n += n3(p.zyx * .0072 + .3).g * .38; float a = smoothstep(need, need + .34, n + .05 * exp(-max(sd - 2.5, 0.) * .5));
          float lit = smoothstep(.3, .75, n) * .6 + vK * .5; a *= .26 * smoothstep(.7, 2.8, sd) * smoothstep(0., .12, uMist);
          gl_FragColor = vec4(mix(uMistLow, uMistCol, lit), a); }`,
      });
    const o = (S.mist = new T.InstancedMesh(g, m, n)),
      d = new T.Object3D();
    o.frustumCulled = false;
    o.renderOrder = 5;
    for (let i = 0; i < n; i++) {
      d.position.set((W.COLS / 2) * U, W.SEA + 2.2 + i * 2.7, (W.ROWS / 2) * U);
      d.updateMatrix();
      o.setMatrixAt(i, d.matrix);
    }
    W.scene.add(o);
  }

  // ---------- flocks: birds fly their shape in the shader; a second copy lies on the ground as their shadow ----------
  function flock(list, { size, dark, light, beat, glide, swirl }) {
    const lead = [
        [1.5, 0],
        [2.1, 2.6],
        [1.5, 5.4],
        [-0.3, 8.2],
        [-2.6, 10.6],
      ],
      trail = [
        [-1.6, 0],
        [-1.1, 2.6],
        [-1.2, 5.4],
        [-2, 8.2],
        [-3, 10.6],
      ],
      P = [],
      K = [];
    const push = (x, z, w) => {
      P.push(x, 0, z);
      K.push(w);
    };
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const q = (l, i) => [l[i][0], l[i][1] * s, i / 4];
        for (const t of [q(lead, k), q(trail, k), q(lead, k + 1), q(lead, k + 1), q(trail, k), q(trail, k + 1)])
          push(...t);
      }
      for (const [x0, x1, w0, w1] of [
        [7.4, 6, 0.1, 0.5],
        [6, 3.4, 0.5, 0.45],
        [3.4, 0.5, 0.45, 1.25],
        [0.5, -3, 1.25, 0.6],
        [-3, -5, 0.6, 1.4],
      ])
        for (const [x, w] of [
          [x0, 0],
          [x1, 0],
          [x1, w1],
          [x0, 0],
          [x1, w1],
          [x0, w0],
        ])
          push(x, w * s, 2);
    }
    const g = new T.InstancedBufferGeometry(),
      O = [];
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('aW', new T.Float32BufferAttribute(K, 1));
    for (const sh of [0, 1]) for (const p of list) O.push(p[0], p[1], p[2], p[3] + sh * 10);
    g.setAttribute('aO', new T.InstancedBufferAttribute(new Float32Array(O), 4));
    g.instanceCount = list.length * 2;
    const m = new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...W.uniforms,
        uAt: { value: new T.Vector3() },
        uDir: { value: new T.Vector2(1, 0) },
        uShow: { value: 0 },
        uSunDir: u.uSunDir,
      },
      vertexShader: `${W.GLSL} attribute vec4 aO; attribute float aW; uniform vec3 uAt, uSunDir; uniform vec2 uDir; varying vec4 vC;
        void main(){ float sh = step(5., aO.w), id = aO.w - sh * 10., t = uTime + id * 7., f = sin(t * ${beat.toFixed(1)}) * (1. - ${glide.toFixed(2)} * smoothstep(-.2, .5, sin(t * .5)));
          vec3 p = position * ${size.toFixed(2)}; float s = abs(position.z) * step(aW, 1.5) * ${size.toFixed(2)}; p.y += s * (.12 + f * .55) - aW * aW * s * .22 * step(aW, 1.5) * (1. + f); p.z *= 1. - .14 * abs(f);
          vec3 o = aO.xyz + vec3(sin(t * .31) * 3., sin(t * .7) * 2.5 - f * .8, cos(t * .27) * 3.) + ${swirl.toFixed(1)} * vec3(sin(t * .9), .5 * sin(t * 1.3), cos(t * 1.1));
          p += o; vec3 w = vec3(uDir.x * p.x - uDir.y * p.z, p.y, uDir.y * p.x + uDir.x * p.z) + uAt;
          float lit = .75 + .3 * sign(position.z) * f; vC = vec4(mix(vec3(${light}), vec3(${dark}), step(.62, aW) * step(aW, 1.5) + step(1.5, aW) * step(3.5, position.x)) * lit, 1.);
          if (sh > .5) { float gy = w3island(w.xz / ${U.toFixed(5)}) < 0. ? 2. : ${W.SEA + 1}.; w -= uSunDir * ((w.y - gy) / uSunDir.y); vC = vec4(.02, .03, .09, .26); }
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader: 'varying vec4 vC; uniform float uShow; void main(){ gl_FragColor = vec4(vC.rgb, vC.a * uShow); }',
    });
    const o = new T.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = 19;
    o.visible = false;
    W.scene.add(o);
    return o;
  }
  // A flock crosses the sea beside the island on a straight line, seen from the screen: [dx, sy] logical px, from and to.
  function fly(o, from, to, height, secs, every, time, want, dt) {
    const q = o.material.uniforms,
      f = ((time + every * 0.4) % every) / secs;
    q.uShow.value += (want - q.uShow.value) * (1 - Math.exp(-dt * 2));
    o.visible = f < 1 && q.uShow.value > 0.02;
    if (!o.visible) return;
    const g = (p) => {
        const a = p[0] / 24,
          b = (p[1] + height * 0.866 - OY) / 12;
        return [((a + b) / 2) * U, ((b - a) / 2) * U];
      },
      a = g(from),
      b = g(to);
    q.uAt.value.set(a[0] + (b[0] - a[0]) * f, height, a[1] + (b[1] - a[1]) * f);
    q.uDir.value.set(b[0] - a[0], b[1] - a[1]).normalize();
  }

  // ---------- moods ----------
  const SUNC = [
      [1.02, 0.82, 0.7],
      [1.06, 0.88, 0.69],
      [1.14, 0.86, 0.58],
      [1.18, 0.77, 0.48],
    ],
    SKYC = [
      [0.46, 0.5, 0.74],
      [0.46, 0.54, 0.76],
      [0.48, 0.5, 0.72],
      [0.5, 0.44, 0.66],
    ],
    LOWC = [
      [0.25, 0.24, 0.42],
      [0.24, 0.25, 0.42],
      [0.27, 0.23, 0.4],
      [0.3, 0.21, 0.38],
    ];
  // sunlight on the clouds, thickness added by the weather, how much cloud the view gets, sea mist
  const WXS = {
    clear: [1, 0, 0.92, 0.1],
    rain: [0.34, 0.35, 1, 0.24],
    fog: [0.62, 0.25, 0.8, 0.74],
    wind: [0.95, 0.2, 1, 0.05],
    storm: [0.1, 0.45, 1, 0.3],
    snow: [0.55, 0.3, 0.95, 0.4],
    heat: [1.1, 0, 0.7, 0.22],
  };
  // Heavy weather has its own cloud colours, whatever the season: [lit from the sky, underside, share].
  const HEAVY = {
    storm: [[0.1, 0.12, 0.22], [0.03, 0.035, 0.085], 1],
    rain: [[0.24, 0.28, 0.4], [0.11, 0.12, 0.21], 0.9],
    snow: [[0.5, 0.56, 0.74], [0.28, 0.3, 0.46], 0.7],
    fog: [[0.52, 0.54, 0.62], [0.36, 0.37, 0.46], 0.6],
  };
  const PLAINC = { sun: [1, 1, 1], sky: [1, 1, 1] };
  const now = { sun: 1, thick: 0, fair: 0.9, mist: 0.1, au: 0, c: null };

  W3.register('sky', {
    init(w) {
      W = w;
      T = W.T;
      U = W.U;
      const v3 = () => ({ value: new T.Vector3() });
      Object.assign(u, {
        uN3: { value: bakeNoise() },
        uC0: v3(),
        uSunDir: { value: W.sunDir },
        uSunCol: v3(),
        uSkyCol: v3(),
        uLow: v3(),
        uAuA: { value: new T.Vector3(0.05, 0.62, 0.36) },
        uAuB: { value: new T.Vector3(0.38, 0.12, 0.72) },
        uMid: { value: new T.Vector2((W.COLS / 2) * U, (W.ROWS / 2) * U) },
        uSize: { value: new T.Vector2(1, 1) },
        uBolt: { value: new T.Vector4(0, 0, 105, 0) },
        uFair: { value: 0.9 },
        uDark: { value: 0 },
        uAurora: { value: 0 },
        uThick: { value: 0 },
        uClear: {
          value: [
            [300, 117],
            [-232, 104],
            [535, 96],
            [392, 545],
            [0, 9999], // the home village: set by village.js
          ].map(([x, y]) => new T.Vector2(x, 328 - y)),
        },
      }); // lighthouse, windmill, wooded islet, drowned gate, home village (see landmarks.js)
      W.homeClear = u.uClear.value[4];
      buildClouds();
      buildMist();
      const V = [];
      for (let i = 0; i < 11; i++) {
        const k = Math.ceil(i / 2),
          s = i % 2 ? 1 : -1;
        V.push([-k * 15 - rnd(i, 1) * 4, rnd(i, 2) * 5, s * k * 12 + rnd(i, 3) * 3, rnd(i, 4)]);
      }
      S.geese = flock(V, {
        size: 0.95,
        dark: '.07, .06, .07',
        light: '.40, .33, .27',
        beat: 6.2,
        glide: 0.3,
        swirl: 0,
      });
      const B = [];
      for (let i = 0; i < 16; i++)
        B.push([(rnd(i, 5) - 0.5) * 90, (rnd(i, 6) - 0.5) * 26, (rnd(i, 7) - 0.5) * 70, rnd(i, 8)]);
      S.swallows = flock(B, {
        size: 0.5,
        dark: '.03, .04, .11',
        light: '.12, .15, .30',
        beat: 12,
        glide: 0.75,
        swirl: 16,
      });
      this.S = S;
      this.u = u;
      this.now = now;
    },
    // The WebGL context came back: the baked noise is gone, so bake it again (the other targets redraw every frame).
    restore() {
      u.uN3.value = bakeNoise();
      S.drawn = false;
    },
    // Light inside a cloud. dx, sy: where on the screen (logical px) it goes off.
    bolt(dx, sy, power = 1) {
      const a = dx / 24,
        b = (sy + (H0 + 50) * 0.866 - OY) / 12;
      u.uBolt.value.x = ((a + b) / 2) * U;
      u.uBolt.value.y = ((b - a) / 2) * U;
      seen.bolt = power;
      seen.t = 0;
    },
    frame(w, game, time, dt) {
      if (seen.game !== game) {
        // fx may say where its bolt strikes: td:lightning { sx, sy } in logical px
        if (seen.game && seen.game.events && seen.on) seen.game.events.off('td:lightning', seen.on);
        seen.game = game;
        seen.on = (e) => {
          if (e && isFinite(e.sx)) {
            this.bolt(e.sx - OX, Math.max(e.sy, W.view.cy - W.view.h / 2 + 60), 1.5);
            seen.boltAt = time + 6;
          }
        };
        if (game.events && game.events.on) game.events.on('td:lightning', seen.on);
      }
      const look = W.look(W.biome),
        cs = (look.cloud || PLAINC).sun,
        ck = (look.cloud || PLAINC).sky; // the island's own tint on clouds and mist
      const x = WXS[W.weather] || WXS.clear,
        s = W.season,
        k = now.c ? 1 - Math.exp(-dt * 1.1) : 1,
        L = (n, to) => {
          now[n] += (to - now[n]) * k;
        };
      L('sun', x[0]);
      L('thick', x[1]);
      L('fair', x[2]);
      L('mist', Math.min(1, x[3] + (s === 0 ? 0.14 : 0) + (look.fog || 0) + 0.06 * Math.sin(time * 0.05)));
      L('au', s === 0 && (W.weather === 'clear' || W.weather === 'wind') ? 1 : 0);
      if (!now.c) now.c = { sun: SUNC[s].slice(), sky: SKYC[s].slice(), low: LOWC[s].slice() };
      const hv = HEAVY[W.weather],
        mixTo = (c, i, j) => (hv ? c[i] + (hv[j][i] - c[i]) * hv[2] : c[i]);
      for (let i = 0; i < 3; i++) {
        now.c.sun[i] += (SUNC[s][i] * cs[i] - now.c.sun[i]) * k;
        now.c.sky[i] += (mixTo(SKYC[s], i, 0) * ck[i] - now.c.sky[i]) * k;
        now.c.low[i] += (mixTo(LOWC[s], i, 1) * ck[i] - now.c.low[i]) * k;
      }
      u.uSunCol.value.fromArray(now.c.sun).multiplyScalar(now.sun * 0.66);
      u.uSkyCol.value.fromArray(now.c.sky).multiplyScalar(0.8);
      u.uLow.value.fromArray(now.c.low);
      u.uThick.value = now.thick;
      u.uFair.value = now.fair;
      u.uAurora.value = now.au * (1.05 + 0.2 * Math.sin(time * 0.13));
      // Storm: light wanders inside the clouds, two soft beats, never a flash of the whole frame.
      if (W.weather === 'storm') {
        if (time > seen.boltAt) {
          seen.boltAt = time + 3 + Math.random() * 5;
          const v = W.view,
            sd = Math.random() < 0.5 ? -1 : 1;
          this.bolt(
            v.cx - OX + sd * v.w * (0.28 + Math.random() * 0.2),
            v.cy + (Math.random() < 0.6 ? -1 : 1) * v.h * (0.26 + Math.random() * 0.18),
            0.6 + Math.random() * 0.6,
          );
        }
      }
      if (seen.bolt) {
        seen.t += dt;
        const t = seen.t,
          p = (c, w2) => Math.exp(-((t - c) ** 2) / (w2 * w2));
        u.uBolt.value.w = seen.bolt * (p(0.09, 0.06) + 0.55 * p(0.32, 0.09) + 0.3 * p(0.6, 0.22));
        if (t > 1.4) seen.bolt = u.uBolt.value.w = 0;
      }
      renderClouds();
      const m = S.mist.material.uniforms;
      m.uMist.value = now.mist;
      S.mist.visible = now.mist > 0.01;
      // A sheet shows only where the noise passes its limit (need in the shader); the noise ends at .867 and .929, so in clear
      // weather the upper sheets stay empty.
      S.mist.count = Math.max(1, Math.min(9, Math.ceil(((0.941 - (0.8 - 0.44 * now.mist)) / 0.26) * 8)));
      m.uMistCol.value.setRGB(
        now.c.sun[0] * 0.62 * (0.35 + 0.65 * now.sun) + 0.06,
        now.c.sun[1] * 0.62 * (0.4 + 0.6 * now.sun) + 0.08,
        now.c.sun[2] * 0.66 * (0.5 + 0.5 * now.sun) + 0.16,
      );
      m.uMistLow.value.setRGB(now.c.sky[0] * 0.8, now.c.sky[1] * 0.86, now.c.sky[2] * 0.92);
      const calm = W.weather === 'clear' || W.weather === 'wind' || W.weather === 'heat';
      fly(S.geese, [-60, 748], [780, 392], 74, 44, 78, time, s === 3 && calm ? 1 : 0, dt);
      fly(S.swallows, [-560, 296], [40, -26], 60, 30, 52, time, s === 1 && calm ? 1 : 0, dt);
    },
  });
})();
