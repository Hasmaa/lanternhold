// World 3D: the moments that belong to one island. The rules are in src/rules/grounds.js, the models of the special ground in
// grounds.js; here is what happens round them, drawn only.
//   Cinderpeak     waves 5, 8, 11: the mountain bursts first, the lava on the island burns brighter, the ground round each vent
//                  splits until the cracks reach as far as it burns, then lava shoots up and lumps of it fly, land and cool
//   Saltmarsh      the same waves: a wave runs over the island, water stands in the hollows and over the sandbanks; after the
//                  wave of foes it runs off and leaves the sand wet
//   Thornwood      after a wave: roots come up, light runs through them to the deep soil and the tower there grows. After waves
//                  2, 5, 8, 11 from all over the forest and to every patch of deep soil
//   Hollow Throne  waves 5, 8, 11: the King's darkness runs over the island from his ruin; only the black stones keep a light
//   W3.event       { heat, burst, dark, grow(i) } for grounds.js and landmarks.js: how hot, how long since the mountain burst (s),
//                  how dark, and how far the light has filled deep soil i (0..1)
// Nothing here is read by the rules. The fight's own clock drives it, so it stops in a pause and keeps pace at triple speed.
'use strict';

(() => {
  let W, T, U, K, scene;
  const COLS = 22,
    ROWS = 16, // as MAP_C and MAP_R, which load later
    MW = COLS + 6,
    MH = ROWS + 6, // the masks have three tiles of margin
    LEAD = 800, // ms of warning before a vent bursts
    FIRST = 1500, // as in setEruption: the first burst, and the time between one vent and the next
    GOLD = 2.39996;
  const ev = (W3.event = { heat: 0, burst: 99, dark: 0, grow: () => 0 });
  const clamp01 = (x) => Math.max(0, Math.min(1, x)),
    ss = (a, b, x) => {
      x = clamp01((x - a) / (b - a));
      return x * x * (3 - 2 * x);
    };
  const uV = { value: null }, // per vent: x how far its cracks run (0..1), y seconds since it burst, z a number of its own, w 0 none, 1 open, 2 under a tower
    uF = { value: null }, // the tide: x where its front stands (tiles), y 1 while it comes in or stands, z how wet the ground still is, w 0 none
    uR = { value: null }; // roots: x seconds since the light set out, y how strong
  const vent = [], // { next: when it bursts, at: when it burst }
    lumps = [];
  let grounds = [],
    cracks = null,
    jets = null,
    sheet = null,
    roots = null,
    now = 0,
    tide = null, // { t0, high }
    shade = -1e9,
    surge = -1e9,
    rooted = [];

  const hash = (i, j) => W.hash2(i * 1.7 + 3.1, j * 2.3 + 1.9);
  const show = (m, on) => {
    if (m && m.visible !== on) m.visible = on;
  };

  // ---------- shaders ----------
  // Lava in three tones with firm edges: dull red, orange, yellow. h 0..1.
  const HOT = `vec3 hot(float h) { return mix(mix(vec3(.16, .012, .004), vec3(1.7, .24, .02), smoothstep(.12, .38, h)), vec3(3., 1.35, .22), smoothstep(.62, .82, h)); }`;
  const CRACKV = `attribute vec3 aP; varying vec3 vP; varying vec2 vW; void main(){ vP = aP; vW = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
    crackF = () => `${W.GLSL} ${HOT} uniform vec4 uV[3]; uniform sampler2D uMask; varying vec3 vP; varying vec2 vW;
    void main(){ vec4 v = uV[int(vP.z + .5)]; vec2 p = vP.xy; float r = length(p); if (v.w < .5 || r > 1.) discard;
      vec4 mk = texture2D(uMask, (vW / ${U.toFixed(4)} + 3.) / vec2(${MW}., ${MH}.)); if (mk.g > .4) discard;
      vec2 q = p * 2.3 + v.z * 7.; float n = w3noise(q * 2.7), n2 = w3noise(q * 6.1 + 9.), age = v.y;
      vec2 b = q + (vec2(n, w3noise(q * 2.7 + 31.)) - .5) * .5;
      float an = atan(p.y, p.x) + (n - .5) * 1.1 * r, id = floor(an * 11. / 6.28318 + v.z), ln = .62 + .38 * w3hash(vec2(id, v.z)),
        ray = abs(fract(an * 11. / 6.28318 + v.z) - .5) * r * .571, web = abs(w3noise(b * 1.7) - .5) * .42, run = v.x * 1.05;
      float hotK = age < 90. ? .30 + 1.1 * exp(-age * 1.5) : .45 + .5 * v.x, wide = (.018 + .034 * hotK) * smoothstep(run, run - .35, r) * (.55 + .9 * n2);
      float c1 = (1. - smoothstep(wide * .55, wide, ray)) * step(r, ln * run + .02), c2 = (1. - smoothstep(wide * .4, wide * .8, web)) * step(r, run - .05) * .85, line = max(c1, c2);
      float burnt = max((1. - smoothstep(wide, wide * 3.4 + .012, min(ray, web))) * .6, .32 * smoothstep(1., .3, r)) * step(r, run);
      // The rim: a ragged ring of split earth, as far as the vent burns. It is there from the first moment of the warning.
      float e = abs(r - .955 + (n2 - .5) * .03), warn = age < 90. ? exp(-age * 2.2) : smoothstep(0., .18, v.x), rim = (1. - smoothstep(.012, .024, e)) * warn * step(.25, n + .25 * v.x), rimd = (1. - smoothstep(.024, .05, e)) * warn;
      // The burst: a crest of fire that runs out to the rim and dies there.
      float R = 1. - pow(1. - clamp(age / .42, 0., 1.), 2.4), cr = R - r + (n2 - .5) * .09, wave = step(0., cr) * smoothstep(.20, .0, cr) * (1. - smoothstep(.30, .52, age));
      float h = max(max(line * (.42 + .5 * hotK) * (1. - .35 * r), rim * (.5 + .3 * v.x)), wave * (.55 + .5 * n));
      float a = max(max(line, rim), max(wave * .95, max(burnt, rimd * .5))); vec3 c = mix(vec3(.022, .014, .014), hot(h), clamp(max(line, max(rim, wave)), 0., 1.));
      float gone = smoothstep(0., .25, v.x); a *= gone * (1. - .25 * mk.r); if (a < .004) discard; gl_FragColor = vec4(c * a, a); }`;
  // A jet of lava: a lathe whose skin runs upwards and breaks up at the top.
  const jetV = () => `${W.GLSL} uniform vec4 uV[3]; attribute vec4 aJ, aK; varying vec4 vJ; varying float vR;
    void main(){ vec4 v = uV[int(aK.x + .5)]; float under = step(1.5, v.w), age = v.y - aK.y, up = smoothstep(0., .17, age) * (1. - smoothstep(.62, 1.05, age));
      float H = aJ.z * mix(1., aK.w, under) * up * (.92 + .08 * sin(uTime * 31. + aK.y * 90.)), y = position.y, a = atan(position.z, position.x), lift = age * 5.;
      if (aK.w < .01 && under > .5) H = 0.;
      float n = w3noise(vec2(a * 1.4 + aK.y * 50., y * 4.6 - lift)), n2 = w3noise(vec2(a * 3. + 9., y * 11. - lift * 2.));
      float knob = exp(-pow((y - .80 - .06 * n2) / .13, 2.)), R = aJ.w * (.34 + .66 * pow(1. - y, 1.6) + .62 * knob) * (.62 + .78 * n) * smoothstep(1., .93, y) * step(.5, H);
      vec2 out1 = normalize(aJ.xy + 1e-3), b = vec2(aJ.x, aJ.y) + out1 * y * y * aK.z * min(1., H * .03);
      vec3 p = vec3(b.x + position.x * R, position.y * H - 1.5, b.y + position.z * R); vR = dot(position.xz, vec2(.7071)); vJ = vec4(y, n, n2, up);
      gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(uAt[int(aK.x + .5)]), 1.); }`,
    JETF = `varying vec4 vJ; varying float vR; void main(){ float h = .30 + .62 * smoothstep(-.35, .75, vR) * (1. - .45 * vJ.x) + .22 * (vJ.z - .5) - .5 * smoothstep(.58, .78, vJ.y) * smoothstep(.25, .8, vJ.x); gl_FragColor = vec4(hot(clamp(h, 0., 1.)) * 1.05, 1.); }`;
  // The tide lies on the island as one sheet a hand above the lawn. Its skin works out where the water is.
  const TIDEV = `transformed.y += 2.5 + 1.6 * near(position.xz / U1) * smoothstep(.0, 2.5, uF.x - way(position.xz / U1)) * uF.y; { float b = uF.x - way(position.xz / U1); transformed.y += uF.y * uF.w * (6.5 * exp(-pow((b - .45) / .45, 2.)) + 1.8 * exp(-pow((b - 2.) / .5, 2.))); }`,
    tideP = () => `uniform vec4 uF;
    #define U1 ${U.toFixed(4)}
    float near(vec2 t) { float k = 0.; for (int i = 0; i < 3; i++) { vec2 d = t - uSpots[i].xy / U1; k = max(k, exp(-dot(d, d) * .62)); } return k; }
    // How far the water has to come to a place, in tiles: it comes from the lower right, its front bends.
    float way(vec2 t) { return (${COLS}. - t.x) * .82 + (${ROWS}. - t.y) * .42 + (w3noise(t * .33) - .5) * 2.6 + (w3noise(t * 1.1 + 5.) - .5) * .7; }`,
    TIDEF = `vec2 t = vW3P.xz / U1; vec4 mk = texture2D(uMask, (t + 3.) / vec2(${MW}., ${MH}.)); float coast = w3island(t); if (coast > -.15 || mk.g > .45) discard;
      float n1 = w3noise(t * .62 + 3.), n2 = w3noise(t * 1.55 + 11.), n3 = w3noise(t * 4.7), nr = near(t), b = uF.x - way(t), T = uTime;
      float low = n1 * .55 + n2 * .33 + n3 * .12 + nr * .62, back = smoothstep(.9, 5., b), thr = mix(.05, .46, uF.y > .5 ? back : 1.);
      float road = smoothstep(.25, .6, mk.r) * mix(.35, 1., back), in1 = smoothstep(.0, .10, b), cov = smoothstep(thr, thr + .06, low - .4 * road) * in1 * uF.w * smoothstep(-.15, -.7, coast);
      // Skin of the water: ripples that run with the tide, rings round whatever stands in it.
      vec2 q = t * 3.1 + vec2(T * .32, T * .16), g = vec2(w3noise(q) - w3noise(q + vec2(.35, 0.)), w3noise(q) - w3noise(q + vec2(0., .35))) * 1.3; float ring = 0.;
      for (int i = 0; i < 3; i++) { vec2 d = t - uSpots[i].xy / U1; float l = length(d); if (l > 2.2 || l < .3) continue; float w = sin(l * 17. - T * 4.2 + n2 * 1.5) * exp(-(l - .55) * 1.9) * uSpots[i].z * in1; g += d / l * w * .55; ring = max(ring, smoothstep(.55, .95, w)); ring = max(ring, uSpots[i].z * (1. - smoothstep(.05, .10, abs(l - .60 - .03 * sin(T * 2.6) - (n3 - .5) * .10)))); }
      float web = 1. - abs(w3noise(t * 3.3 + g * 1.5 + T * .22) + w3noise(t * 3.3 - T * .19 + 7.) - 1.) * 3.2; web = clamp(web, 0., 1.); web *= web;
      float lace = smoothstep(.50, .62, w3noise(t * 6.5 + g + vec2(T * .5, 0.)) * .6 + n3 * .4), lip = (1. - smoothstep(.45, .85, b + (n3 - .5) * .5)) * in1 * uF.y, tail = smoothstep(4.6, .5, b) * smoothstep(-.02, .10, lace - .25 * smoothstep(.6, 4., b)) * uF.y, edge = smoothstep(.02, .3, cov) * smoothstep(.95, .5, cov) * .7;
      float foam = clamp(max(max(lip, tail * .8), max(edge * (.5 + .5 * lace), ring * .75)), 0., 1.) * step(.01, cov);
      float deep = clamp((low - thr) * 2.6, 0., 1.); vec3 sea = mix(uShal, uDeepC, .25 + .55 * deep) * (.72 + .25 * n2) + uShal * web * .42; vec3 wc = mix(sea, vec3(.90, .96, .97), foam);
      // Where it has been the sand stays dark and shining for a while.
      float wet = uF.z * smoothstep(.40, .56, low - .15 * road) * smoothstep(-.15, -.7, coast) * (1. - cov), al = max(cov * mix(.70, .97, foam), 0.);
      float A = al + wet * .60 * (1. - al); diffuseColor = vec4(mix(vec3(.10, .085, .07), wc, al / max(A, .001)), A); tideN = vec3(g.x, 1., g.y) * vec3(1. - foam * .6, 1., 1. - foam * .6); tideR = mix(mix(.16, .10, al), .85, foam); if (A < .006) discard;`;
  // A root: up out of the ground when the light comes, and down again when it has passed.
  const ROOTV = `float hd = uR.x * 9.5 - aR.y, up1 = smoothstep(-1.1, .2, hd) * (1. - smoothstep(2.6, 3.9, uR.x - aR.y * .08)); transformed.y += mix(-5., .0, up1 * uR.y * step(aR.z, uR.y + .01)); vR = vec4(aR.x, hd, aR.w, up1);`,
    ROOTF = `float gr = w3noise(vec2(vR.z * 60., vR.x * 90.)); diffuseColor.rgb = mix(vec3(.055, .030, .018), vec3(.16, .095, .05), gr);`,
    ROOTE = `{ float run = exp(-pow(max(0., vR.y - .2) * .55, 2.)) * step(-.3, vR.y), beads = .55 + .45 * sin(vR.y * 5. - uTime * 7.), vein = smoothstep(.45, .8, gr); totalEmissiveRadiance += (vec3(.55, 1.9, .42) * run * (.55 + 1.3 * smoothstep(.75, 1., run)) + vec3(.10, .52, .20) * smoothstep(5., 0., vR.y) * step(0., vR.y) * beads * vein) * vR.w; }`;

  // ---------- models ----------
  const swapGeo = (m, g) => {
    if (m.geometry) m.geometry.dispose();
    m.geometry = g;
    g.userData.loose = true;
  };
  function geoOf(attrs, index) {
    const g = new T.BufferGeometry();
    for (const k in attrs) g.setAttribute(k, new T.Float32BufferAttribute(attrs[k][1], attrs[k][0]));
    if (index) g.setIndex(index);
    return g;
  }
  // Three discs that follow the ground, as wide as a vent burns.
  function crackGeo(list, reach) {
    const P = [],
      A = [],
      I = [],
      N = 14,
      S = 44;
    list.forEach((o, i) => {
      const v0 = P.length / 3;
      for (let k = 0; k <= N; k++)
        for (let j = 0; j <= S; j++) {
          const a = (j / S) * Math.PI * 2,
            r = k / N,
            x = Math.cos(a) * r,
            z = Math.sin(a) * r;
          P.push((o.x + x * reach) * U, W.heightAt(o.x + x * reach, o.y + z * reach) + 0.7, (o.y + z * reach) * U);
          A.push(x, z, i);
          if (k && j) {
            const q = v0 + k * (S + 1) + j;
            I.push(q, q - 1, q - S - 2, q, q - S - 2, q - S - 1);
          }
        }
    });
    return geoOf({ position: [3, P], aP: [3, A] }, I);
  }
  // Per vent one tall jet in the middle (not under a tower) and seven round it, low in front so that a tower stays in view.
  function jetGeo() {
    const P = [],
      J = [],
      Q = [],
      I = [],
      N = 16,
      S = 10;
    for (let v = 0; v < 3; v++)
      for (let i = 0; i < 8; i++) {
        const a = ((i - 1) / 7) * Math.PI * 2 + 0.35,
          r = i ? 18.5 : 0.01,
          x = Math.cos(a) * r,
          z = Math.sin(a) * r,
          front = clamp01((x + z) / 26 + 0.5),
          tall = i ? 40 + 16 * hash(i, v) : 88,
          v0 = P.length / 3;
        for (let k = 0; k <= N; k++)
          for (let j = 0; j <= S; j++) {
            const b = (j / S) * Math.PI * 2;
            P.push(Math.cos(b), k / N, Math.sin(b));
            J.push(x, z, tall, i ? 5.4 : 9.5);
            Q.push(v, i ? 0.05 + 0.16 * hash(i + 9, v) : 0, i ? 15 : 0, i ? 1.15 - 0.85 * front : 0);
            if (k && j) {
              const q = v0 + k * (S + 1) + j;
              I.push(q, q - S - 2, q - 1, q, q - S - 1, q - S - 2);
            }
          }
      }
    return geoOf({ position: [3, P], aJ: [4, J], aK: [4, Q] }, I);
  }
  function tideGeo() {
    const g = new T.PlaneGeometry(COLS * U, ROWS * U, 88, 64);
    g.rotateX(-Math.PI / 2);
    g.translate((COLS * U) / 2, 0, (ROWS * U) / 2);
    return g;
  }
  // Roots that wind to each patch of deep soil. aR: x along (0..1), y tiles still to go when the light sets out, z which roots come
  // up only in the great moment, w thickness by place. They dive under the road and under water.
  function rootGeo(list) {
    const P = [],
      N = [],
      A = [],
      I = [],
      S = 6,
      C = new T.Vector3(),
      D = new T.Vector3(),
      SIDE = new T.Vector3(),
      UPV = new T.Vector3();
    list.forEach((o, i) => {
      for (let k = 0; k < 7; k++) {
        const a0 = (k / 7) * Math.PI * 2 + hash(k, i) * 0.7,
          L = 4.2 + 2.6 * hash(k + 5, i),
          bend = (hash(k, i + 7) - 0.5) * 2.2,
          M = 34,
          v0 = P.length / 3,
          great = k % 2 ? 0.75 : 0,
          at = (u, out) => {
            const r = 0.5 + (1 - u) * L,
              a = a0 + bend * (1 - u) * (1 - u) + 0.22 * Math.sin((1 - u) * 11 + k * 2) * (1 - u),
              x = o.x + Math.cos(a) * r,
              y = o.y + Math.sin(a) * r,
              m = Math.max(W.maskAt('path', x, y), W.maskAt('water', x, y)),
              land = x > 0.6 && y > 0.6 && x < COLS - 0.6 && y < ROWS - 0.6;
            return out.set(x * U, (land ? W.heightAt(x, y) : -30) + 0.5 - 9 * ss(0.12, 0.45, m), y * U);
          };
        for (let j = 0; j <= M; j++) {
          const u = j / M,
            w = (0.7 + 2.5 * Math.pow(u, 0.8)) * (0.85 + 0.3 * hash(j, k + i * 9));
          at(u, C);
          at(Math.min(1, u + 0.02), D);
          at(Math.max(0, u - 0.02), SIDE);
          D.sub(SIDE).normalize();
          SIDE.set(-D.z, 0, D.x).normalize();
          UPV.crossVectors(SIDE, D).normalize();
          if (UPV.y < 0) UPV.negate();
          for (let q = 0; q <= S; q++) {
            const b = (q / S) * Math.PI * 2,
              c = Math.cos(b),
              s = Math.sin(b);
            P.push(
              C.x + (SIDE.x * c + UPV.x * s) * w,
              C.y + (SIDE.y * c + UPV.y * s) * w,
              C.z + (SIDE.z * c + UPV.z * s) * w,
            );
            N.push(SIDE.x * c + UPV.x * s, SIDE.y * c + UPV.y * s, SIDE.z * c + UPV.z * s);
            A.push(u, u * L, great, hash(k, i));
            if (j && q) {
              const e = v0 + j * (S + 1) + q;
              I.push(e, e - 1, e - S - 2, e, e - S - 2, e - S - 1);
            }
          }
        }
      }
    });
    return geoOf({ position: [3, P], normal: [3, N], aR: [4, A] }, I);
  }

  // ---------- the clock of each event ----------
  const lead = () => LEAD * Math.min(1.7, (scene && scene.speed) || 1); // at triple speed the warning keeps half a second
  // The mountain throws burning rock over the bay; it hisses out in the sea before the first vent opens.
  function volley() {
    const m = W && W.mark;
    if (!m) return;
    const p = proj(m[0] / U, m[1] / U),
      x = p.sx,
      y = p.sy;
    for (let i = 0; i < 9; i++) {
      let tx = 0,
        ty = 0,
        sea = false;
      for (let k = 0; k < 24 && !sea; k++) {
        tx = x + K.rnd(30, 330);
        ty = y + K.rnd(-10, 170);
        const g = unproj(tx, ty + 26);
        sea = W.heightAt(g.x, g.y) < W.SEA + 6;
      }
      if (!sea) continue;
      const h = K.rnd(90, 170),
        ms = K.rnd(950, 1500);
      K.comet(
        (u, o) => {
          o.x = x + (tx - x) * u;
          o.y = y + (ty - y) * u;
          o.z = 64 - 90 * u + h * 4 * u * (1 - u);
        },
        ms,
        0.22,
        K.rnd(2.6, 4.6),
        0xff7a24,
        2.4,
        120 + 150 * i,
        {
          over: true,
          onEnd: () => {
            for (let k = 0; k < 6; k++) {
              const q = K.spawn(K.PUFF, tx + K.rnd(-6, 6), ty + 26, 2, 0xe8eaf0, K.rnd(700, 1200));
              q.vz = K.rnd(20, 60);
              q.vx = K.rnd(-10, 16);
              q.drag = 1.2;
              q.size = 3;
              q.end = K.rnd(8, 14);
              q.alpha = 0.5;
              q.dep = K.NONE;
            }
          },
        },
      );
    }
  }
  function erupt(on) {
    vent.length = 0;
    if (!on) return;
    ev.burst = 0;
    volley();
    grounds.forEach((o, i) =>
      vent.push({ next: now + FIRST + (o.def.every / grounds.length) * i, at: -1e9, seed: hash(i, 5) }),
    );
  }
  const xy = { x: 0, y: 0 };
  // One lump of lava on its way: it pulls a trail, lands with a splash, and lies there until it is dark.
  function lump(x, y, z, a, v, vz, size, ms) {
    const vx = Math.cos(a) * v,
      vy = Math.sin(a) * v * 0.5;
    K.lump(x, y, z, vx, vy, vz, size, 0x3a2a28, 1, ms);
    lumps.push({ t0: now, x, y, z, vx, vy, vz, size, down: 0, seed: Math.random() });
    if (lumps.length > 70) lumps.shift();
  }
  const G = 460; // as the debris of fx.js falls
  function drawLumps() {
    for (let i = lumps.length - 1; i >= 0; i--) {
      const q = lumps[i],
        end = (q.vz + Math.sqrt(q.vz * q.vz + 2 * G * q.z)) / G,
        t = (now - q.t0) / 1000,
        hd = Math.min(t, end),
        tl = Math.max(0, t - 0.24);
      if (!q.down && t >= end) {
        q.down = 1;
        const x = q.x + q.vx * end,
          y = q.y + q.vy * end;
        K.sparks(x, y, 2, 4, 70 + 8 * q.size, 0xff9a3a, 2.2);
        K.decal(K.SCORCH, x, y, 5 + q.size * 1.6, 2600);
        const p = K.spawn(K.PUFF, x, y, 4, 0x5a4a48, 700);
        p.vz = 26;
        p.size = q.size;
        p.end = q.size * 2.6;
        p.alpha = 0.4;
        p.heat = 0.5;
      }
      if (tl >= end) {
        lumps.splice(i, 1);
        continue;
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j <= 8; j++) {
          const u = j / 8,
            s = tl + (hd - tl) * u,
            z = q.z + q.vz * s - (G / 2) * s * s;
          K.rp(
            q.x + q.vx * s,
            q.y + q.vy * s - z,
            q.size * (pass ? 0.2 + 0.75 * u : 0.7 + 0.5 * u),
            q.y + q.vy * s,
            pass ? u : 0.5 * u,
            1 - u,
          );
        }
        if (pass) K.rend(K.LINE, q.seed, 0xff6a1c, 1.7, 0.35, 0.95);
        else K.rend(K.SMOKE, q.seed, 0x4a3c3a, 1, 0, 0.6);
      }
    }
  }
  // What a burst does round the vent: the foes in reach are thrown up and out, the tower on it jumps.
  function burst(o, reach) {
    const i = grounds.findIndex((g) => g.c === o.c && g.r === o.r),
      t = scene.towerAt && scene.towerAt(o.c, o.r),
      p = proj(o.x, o.y),
      x = p.sx,
      y = p.sy,
      R = reach * 34,
      slow = Math.max(1, Math.min(2, scene.speed || 1));
    if (i >= 0 && vent[i]) {
      vent[i].at = now;
      vent[i].next = scene.erupting ? now + o.def.every : 1e12;
    }
    for (let k = 0; k < 15; k++) {
      const a = k * GOLD + K.rnd(0.5),
        far = R * K.rnd(0.35, 1.02),
        vz = K.rnd(210, 330),
        z = t ? 14 : 34,
        s = (vz + Math.sqrt(vz * vz + 2 * G * z)) / G;
      K.after(20 + 16 * k, () =>
        lump(x + Math.cos(a) * 9, y + Math.sin(a) * 4.5, z, a, far / s, vz, K.rnd(2.6, 5.4), 2600),
      );
    }
    K.sparks(x, y, 16, 22, 300, 0xffa040, 2.6);
    K.chips(x, y, 6, 10, 170, 0x2f282c, 1.5);
    for (let k = 0; k < 7; k++) {
      // dark smoke goes up behind, never over the tower or the foes
      const q = K.spawn(K.PUFF, x + K.rnd(-14, 14), y - 10, 30, 0x50444a, K.rnd(1100, 1700) * slow);
      q.vz = K.rnd(40, 85);
      q.vx = K.rnd(4, 22);
      q.drag = 0.7;
      q.size = 7;
      q.end = K.rnd(16, 26);
      q.alpha = 0.42;
      q.heat = 0.55;
      q.wait = K.rnd(260);
      q.dep = -22;
    }
    K.heat(x, y, 24, 58, 1000, 1.6);
    K.light(x, y, 34, 0xff7a28, 1.7, 900 * slow, true);
    for (const e of scene.enemies) {
      if (!(e.hp > 0) || e.travel < 0 || e.under) continue;
      const d = Math.hypot(e.x - o.x, e.y - o.y);
      if (d > reach || !scene.canHit(null, e)) continue;
      e.w3blow = {
        at: now0 + 60 + d * 70,
        a: Math.atan2(e.y - o.y, e.x - o.x),
        k: (e.boss ? 0.16 : 1) * (1.15 - 0.3 * d),
      };
      K.foeAt(e, xy);
      K.sparks(xy.x, xy.y, 8, 5, 120, 0xffa040, 2);
      K.emit(1300, e.boss ? 330 : 210, () => {
        if (!(e.hp > 0)) return;
        K.foeAt(e, xy);
        const q = K.spawn(K.PUFF, xy.x + K.rnd(-4, 4), xy.y, K.chest(e) * 1.6, 0x4a4246, 620);
        q.vz = K.rnd(26, 44);
        q.size = 2;
        q.end = K.rnd(5, 8);
        q.alpha = 0.42;
        q.dep = -6;
      });
    }
    if (!t) return;
    // The tower gains by it: it jumps, and flames stand round its top for a while.
    if (W.feel) W.feel.kick(t, 0, 0.1, 7);
    K.emit(1500, 75, (u) => {
      const a = K.rnd(6.28),
        q = K.spawn(K.FLAME, x + Math.cos(a) * 10, y + Math.sin(a) * 5, K.top(t) - 12 + K.rnd(8), 0xffffff, 420);
      q.vz = 46;
      q.size = 5 + 8 * (1 - u);
      q.end = 3;
      q.asp = 1.7;
      q.rot = 0;
      q.heat = 1;
      q.gain = 1.15;
      q.dep = Math.sin(a) > 0 ? 6 : -8;
    });
  }
  let now0 = 0; // the fight's own time; now is the clock of the effects, which starts at 0 with every run

  function stepVents(dt) {
    const on = vent.length > 0,
      wake = !on && scene.grounds && scene.grounds.length && !scene.waveActive && erupts(scene.wave + 1) ? 0.3 : 0; // it smokes already while the player builds
    ev.heat += ((on ? 1 : wake) - ev.heat) * (1 - Math.exp(-dt * (on ? 2.2 : 0.8)));
    if (ev.heat < 0.002) ev.heat = 0;
    ev.burst = Math.min(99, ev.burst + dt);
    let any = false,
      jet = false;
    for (let i = 0; i < 3; i++) {
      const v = vent[i],
        u = uV.value[i],
        o = grounds[i];
      if (!v || !o) {
        u.x = Math.max(0, u.x - dt * 0.7); // after the wave the cracks close
        u.y += dt;
        if (u.x === 0) u.w = 0;
        any = any || u.w > 0;
        continue;
      }
      const L = lead(),
        to = v.next - now,
        since = (now - v.at) / 1000,
        t = scene.towerAt && scene.towerAt(o.c, o.r);
      const open = clamp01(1 - to / L);
      u.z = 1 + v.seed * 5;
      u.w = to < L || since < 90 ? (t ? 2 : 1) : 0;
      if (to < L) {
        u.x = Math.pow(open, 0.7);
        u.y = 99;
        if (!v.told) {
          v.told = true;
          const p = proj(o.x, o.y);
          if (scene.audVent) scene.audVent(o);
          K.chips(p.sx, p.sy, 4, 8, 110, 0x3a3034, 1.2);
          K.dustRing(p.sx, p.sy, 22, 7, 0x6a5a58, 0.3);
        }
        if (Math.random() < dt * 26) {
          // steam and embers find a way out of the cracks first
          const a = K.rnd(6.28),
            r = open * 60 * Math.sqrt(K.rnd(1)),
            p = proj(o.x, o.y),
            q = K.spawn(K.GLOW, p.sx + Math.cos(a) * r, p.sy + Math.sin(a) * r * 0.5, 1, 0xff8a30, 620);
          q.vz = K.rnd(50, 110);
          q.size = K.rnd(1.2, 2.2);
          q.end = 0.6;
          q.gain = 3;
          q.add = 1;
        }
      } else {
        v.told = false;
        u.x = 1;
        u.y = since;
      }
      any = any || u.w > 0;
      if (since < 1.1) {
        jet = true;
        const p = W.pos(o.x, o.y, 0, uAt.value[i]);
        const f = ss(0, 0.12, since) * (1 - ss(0.6, 1.1, since));
        W.light(p.x, p.y + 26, p.z, 0xff7a24, 0.16 * f, 210);
      }
    }
    show(cracks, any);
    show(jets, jet);
  }
  const uAt = { value: null };

  // The tide: in over 3.3 s, off again over 3.6 s, and the ground dries for 14 s more.
  const FAR = COLS * 0.82 + ROWS * 0.42 + 3;
  function stepTide(dt) {
    const f = uF.value;
    if (!tide) {
      show(sheet, false);
      return;
    }
    const t = (now - tide.t0) / 1000,
      slow = Math.max(1, Math.min(2, scene.speed || 1));
    f.w = 1;
    if (tide.high) {
      const u = Math.min(1, t / (3.3 * slow));
      f.x = -1 + FAR * u;
      f.y = 1;
      f.z = 1;
      if (u < 1) spray(f.x, dt);
    } else {
      const u = Math.min(1, t / (3.6 * slow));
      f.x = -1 + FAR * (1 - u * u * (3 - 2 * u));
      f.y = Math.max(0, 1 - t * 2);
      f.z = 1 - ss(5, 16, t / slow);
      if (f.z <= 0) tide = null;
    }
    grounds.forEach((o, i) => {
      const at = passed(o);
      if (at !== !!o.w3wet) {
        o.w3wet = at;
        const p = proj(o.x, o.y);
        K.ring(p.sx, p.sy, 46, 0xd4f4f8, 0.9, 900, 0.35);
        if (!at) return;
        K.sparks(p.sx, p.sy, 6, 16, 150, 0xc8f0f4, 0.9);
        K.dustRing(p.sx, p.sy, 27, 12, 0xeafafc, 0.5);
        const w = scene.towerAt(o.c, o.r);
        if (w && W.feel) W.feel.kick(w, 0, 0.07, 3);
      }
    });
    show(sheet, true);
  }
  const wayTo = (x, y) => (COLS - x) * 0.82 + (ROWS - y) * 0.42;
  const passed = (o) => !!tide && uF.value.x - wayTo(o.x, o.y) > 0.4;
  // Drops and foam fly off the crest as it runs.
  let owed = 0;
  function spray(front, dt) {
    owed = Math.min(8, owed + dt * 150);
    while (owed >= 1) {
      owed--;
      const y = K.rnd(0.6, ROWS - 0.6),
        x = COLS - (front - (ROWS - y) * 0.42) / 0.82 + K.rnd(-0.4, 0.4);
      if (x < 0.8 || x > COLS - 0.8) continue;
      const p = proj(x, y),
        big = Math.random() < 0.35,
        q = K.spawn(big ? K.PUFF : K.CHIP, p.sx, p.sy, 5, big ? 0xf0fafc : 0xcdf2f6, big ? 520 : 460);
      q.vx = K.rnd(-60, -20);
      q.vy = K.rnd(-30, -10);
      q.vz = K.rnd(30, big ? 50 : 100);
      q.g = 300;
      q.size = big ? 3 : K.rnd(0.8, 1.8);
      q.end = big ? 8 : 0.6;
      q.alpha = big ? 0.4 : 0.9;
    }
  }
  // A tower in the water wears a drop above its roof: it does not shoot.
  function drawFlooded() {
    for (const t of scene.towers) {
      if (!t.flooded || !passed(t)) continue;
      const p = K.pj(t.x, t.y, xy) || xy,
        z = K.top(t) + 23 + Math.sin(now * 0.003) * 2; // clear of the swirl of a silenced tower
      K.at(p.y + 14);
      K.put(K.air, K.GLOW, p.x, p.y - z, 15, 15, 0, 0, 0, 0x0c2c3a, 1, 0.75, 0);
      K.put(K.air, K.EMBLEM, p.x, p.y - z, 10.5, 10.5, 0, 0.3, K.E_DROP, 0x5cd4ee, 1.35, 1, 0.1, 0.12);
      K.at();
    }
  }

  // Thornwood: the light runs 9.5 tiles a second, so the longest root takes 0.7 s, and stays up to four.
  function stepRoots(dt) {
    const t = (now - surge) / 1000,
      on = t >= 0 && t < 4.6;
    show(roots, on);
    uR.value.x = on ? t : 0;
    uEvent.w = on ? uR.value.y * ss(0, 0.4, t) * (1 - ss(2.2, 4.2, t)) : 0;
    uEvent.z = on ? 11 * (1 - clamp01(t / 1.5)) : 0;
    if (on && t < 1.6 && Math.random() < dt * 30 * uR.value.y) {
      const o = K.pick(grounds),
        a = K.rnd(6.28),
        r = (1 - t / 1.6) * 5,
        p = proj(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r),
        q = K.spawn(K.FLARE, p.sx, p.sy, 3, 0xb8ff90, 900);
      q.vz = K.rnd(14, 34);
      q.size = q.end = K.rnd(2.5, 5);
      q.gain = 2;
      q.sway = 4;
    }
  }
  ev.grow = (i) => {
    const t = (now - surge) / 1000;
    return t < 0.8 || t > 4.2 || !(uR.value && (uR.value.y >= 1 || rooted.includes(i)))
      ? 0
      : ss(0.8, 1.05, t) * (1 - ss(2.6, 4.2, t));
  };
  let uEvent = null;
  function answer(great) {
    rooted = grounds.map((o, i) => (scene.towerAt(o.c, o.r) ? i : -1)).filter((i) => i >= 0);
    if (!great && !rooted.length) return;
    surge = now;
    uR.value.y = great ? 1 : 0.6;
    const list = great ? grounds : rooted.map((i) => grounds[i]);
    K.after(900, () => {
      for (const o of list) {
        const p = proj(o.x, o.y);
        K.ring(p.sx, p.sy, 38, 0xa8f070, 1.2, 700, 0.4);
        K.twinkles(p.sx, p.sy, 22, 44, great ? 14 : 8, 0xb8f07a, 1100, 2);
        if (K.leaves) K.leaves(p.sx, p.sy, 8, great ? 10 : 5, 90, 0x9ad050);
        const t = scene.towerAt(o.c, o.r);
        if (t && W.feel) W.feel.kick(t, 0, 0.07, 5);
      }
    });
  }

  // The Throne: the dark sets out from the ruin in the sea, stands over the island for two seconds and draws off after itself.
  const DARK = 5.4;
  function stepShade() {
    const t = (now - shade) / 1000,
      s = W.uniforms.uShade.value;
    if (t < 0 || t > DARK || !W.mark) {
      s.w = 0;
      ev.dark = 0;
      return;
    }
    s.x = W.mark[0];
    s.y = W.mark[1];
    s.z = 60 + 1150 * ss(0, 1.9, t); // its front
    s.w = 1 + 1290 * ss(3.1, DARK, t); // its end
    ev.dark = ss(0.5, 1.4, t) * (1 - ss(3.6, 4.8, t));
    grounds.forEach((o, i) => {
      const l = W.uniforms.uSpots.value[i];
      l.z = l.z && !scene.loneAt(o.c, o.r) ? 0.35 : 1; // the stone helps only a tower that stands alone
      if (ev.dark > 0.05) {
        const p = W.pos(o.x, o.y, 16);
        W.light(p.x, p.y, p.z, 0xb08cff, 0.1 * ev.dark * l.z, 130);
        if (Math.random() < 0.25) {
          const q0 = proj(o.x, o.y),
            a = K.rnd(6.28),
            q = K.spawn(K.FLARE, q0.sx + Math.cos(a) * 20, q0.sy + Math.sin(a) * 10, 3, 0xd8c4ff, 1100);
          q.vz = K.rnd(22, 48);
          q.size = q.end = K.rnd(2, 4.4);
          q.gain = 2;
        }
      }
    });
  }

  // ---------- wiring ----------
  W3.register('events', {
    init(w) {
      W = w;
      T = w.T;
      U = w.U;
      const vec = (n) => Array.from({ length: 3 }, () => new T[n]());
      uV.value = vec('Vector4');
      uAt.value = vec('Vector3');
      uF.value = new T.Vector4();
      uR.value = new T.Vector4();
      uEvent = W.uniforms.uEvent.value;
      const glow = (vs, fs, uniforms, more) =>
        new T.ShaderMaterial({
          vertexShader: vs,
          fragmentShader: fs,
          uniforms: { ...W.uniforms, ...uniforms },
          ...more,
        });
      const mesh = (mat, order) => {
        // one empty triangle: the core draws every hidden mesh once at the start, so no material is met for the first time in a fight
        const none = (n) => [n, new Array(3 * n).fill(0)],
          m = new T.Mesh(geoOf({ position: none(3), normal: none(3), aP: none(3), aR: none(4) }), mat);
        m.frustumCulled = false;
        m.visible = false;
        m.renderOrder = order;
        W.scene.add(m);
        return m;
      };
      cracks = mesh(
        glow(
          CRACKV,
          crackF(),
          { uV },
          {
            transparent: true,
            depthWrite: false,
            blending: T.CustomBlending,
            blendSrc: T.OneFactor,
            blendDst: T.OneMinusSrcAlphaFactor,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -8,
          },
        ),
        2,
      );
      jets = mesh(glow('uniform vec3 uAt[3];' + jetV(), W.GLSL + HOT + JETF, { uV, uAt }, { side: T.DoubleSide }), 0);
      swapGeo(jets, jetGeo());
      const pal = { uShal: { value: new T.Color(0x78ecd8) }, uDeepC: { value: new T.Color(0x20b0b0) } };
      sheet = mesh(
        W.patch(new T.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.15 }), {
          key: 'ev-tide',
          uniforms: { uF, ...pal },
          vertPars: tideP(),
          vert: TIDEV,
          fragPars: tideP() + ' uniform sampler2D uMask; uniform vec3 uShal, uDeepC; vec3 tideN; float tideR;',
          frag: TIDEF,
          normal: 'normal = w3viewN(normalize(tideN)); roughnessFactor = tideR;',
        }) || null,
        1,
      );
      sheet.userData.pal = pal;
      sheet.receiveShadow = true;
      swapGeo(sheet, tideGeo());
      roots = mesh(
        W.patch(new T.MeshStandardMaterial({ roughness: 0.85 }), {
          key: 'ev-root',
          uniforms: { uR },
          vertPars: 'uniform vec4 uR; attribute vec4 aR; varying vec4 vR;',
          vert: ROOTV,
          fragPars: 'uniform vec4 uR; varying vec4 vR;',
          frag: ROOTF,
          emissive: ROOTE,
        }),
        0,
      );
      roots.receiveShadow = true;
    },
    *rebuild(w, game, what) {
      if (what.season && sheet) {
        const g = W.look('saltmarsh').ground,
          s = W.season || 0;
        sheet.userData.pal.uShal.value.set(g.uSeaShal[s]);
        sheet.userData.pal.uDeepC.value.set(g.uSeaMid[s]);
      }
      if (!what.map) return;
      grounds = game.grounds || [];
      const kind = grounds.length ? grounds[0].kind : '';
      grounds.forEach((o, i) => i < 3 && W.uniforms.uSpots.value[i].set(o.x * U, o.y * U, 0));
      yield;
      if (kind === 'vent') swapGeo(cracks, crackGeo(grounds, grounds[0].def.reach));
      yield;
      if (kind === 'soil') swapGeo(roots, rootGeo(grounds));
    },
    frame() {},
  });

  W3.fxParts = W3.fxParts || [];
  W3.fxParts.push({
    init(k) {
      K = k;
    },
    clear() {
      vent.length = lumps.length = 0;
      tide = null;
      shade = surge = -1e9;
      ev.heat = ev.dark = 0;
      ev.burst = 99;
      scene = null;
      now = 0;
      if (uV.value) for (const u of uV.value) u.set(0, 99, 0, 0);
      if (uEvent) uEvent.set(0, 0, 0, 0);
      for (const m of [cracks, jets, sheet, roots]) show(m, false);
      if (W && W.uniforms.uShade.value) W.uniforms.uShade.value.w = 0;
    },
    frame(game, dt) {
      scene = game;
      now = K.now();
      now0 = game.gameTime || 0;
      if (grounds !== game.grounds) grounds = game.grounds || [];
      const kind = grounds.length ? grounds[0].kind : '';
      if (kind) grounds.forEach((o, i) => (W.uniforms.uSpots.value[i].z = game.towerAt(o.c, o.r) ? 1 : 0));
      if (kind === 'vent') {
        stepVents(dt);
        drawLumps();
        uEvent.x = ev.heat;
      }
      if (kind === 'tide') {
        stepTide(dt);
        drawFlooded();
      }
      if (kind === 'soil') stepRoots(dt);
      if (kind === 'plinth') stepShade();
    },
    on: {
      'td:erupt': ({ on }) => scene && erupt(on),
      'td:vent': ({ o, reach }) => scene && o && burst(o, reach || 2.1),
      'td:tide': ({ high }) => {
        if (scene) tide = { t0: now, high };
      },
      'td:waveStart': ({ wave }) => {
        if (scene && grounds.length && darkens(wave)) shade = now;
      },
      'td:waveClear': ({ wave, called }) => {
        if (scene && grounds.length && grounds[0].kind === 'soil') answer(wave % 3 === 2 && !called);
      },
    },
  });
})();
