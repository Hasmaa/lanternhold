// World 3D core: the one live three.js renderer that draws the whole game world. Phaser keeps the simulation, the
// input and the HUD on a transparent canvas above this one.
//
// Classic script; defines the global W3. Modules in src/world3d/*.js add themselves with W3.register(name, module):
//   init(W3)                         once, after three.js is loaded (W3.T, W3.scene are ready)
//   rebuild(W3, game, what)          when the map changed; what = { map, season, owned, towers } booleans; may be a generator
//   restore(W3)                      optional: the WebGL context came back, draw GPU-made textures again; a full rebuild follows
//   frame(W3, game, time, dt)        every frame; time and dt in seconds (time runs on while paused, game.gameTime does not)
//
// Space: x = tile column * W3.U, z = tile row * W3.U, y = up. The camera is orthographic at 45 degrees azimuth and
// 30 degrees pitch, so 1 world unit across the screen is 1 logical px, exactly as proj() in iso.js, and a point at
// height h sits 0.866 * h px above the ground point. If WebGL2 or three.js is missing, W3.on is false and the
// Phaser drawing code is used as before. ?w3=0 forces that.
'use strict';

globalThis.W3 = (() => {
  const THREE_URL = '../../vendor/three/three.module.js'; // from this file's own place, as import() reads it
  const U = 24 * Math.SQRT2; // world units per tile
  const COLS = 22,
    ROWS = 16; // same as MAP_C, MAP_R
  const M = 3; // tiles of margin around the map covered by the masks
  const RES = 16; // mask texels per tile
  const MW = (COLS + 2 * M) * RES,
    MH = (ROWS + 2 * M) * RES;
  const SEA = -30; // sea level (world y)
  const CE = Math.sqrt(0.75),
    CAM_DIR = [Math.SQRT1_2 * CE, 0.5, Math.SQRT1_2 * CE];

  const W = {
    on: false,
    ready: false,
    T: null,
    scene: null,
    camera: null,
    renderer: null,
    U,
    COLS,
    ROWS,
    M,
    RES,
    SEA,
    modules: [],
    game: null,
    season: 0,
    pal: null,
    wind: 0.1,
    stats: {},
    scale: 0.667,
  };

  function supported() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
    if (typeof location !== 'undefined' && /[?&]w3=0/.test(location.search)) return false;
    try {
      return !!document.createElement('canvas').getContext('webgl2');
    } catch (e) {
      return false;
    }
  }
  W.on = supported();
  // iPads and phones: a page gets far less memory there (Safari closes it at about 1 GB) and the graphics card is several times
  // slower. An iPad calls itself a Mac, but Macs have no touch screen.
  W.handheld =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|Android/.test(navigator.userAgent || '') ||
      (/Mac/.test(navigator.platform || '') && navigator.maxTouchPoints > 1));
  // How much the picture may cost, chosen in the settings ('quality'). Nearly all of it is the number of pixels; a single effect
  // is worth 2 to 5 of 100. So the middle level keeps them and draws fewer pixels, and only the last one drops effects.
  // out: x on the sharpness of the finished world (the interface always stays sharp); small: whether the scene may be drawn very
  // small; ao: occlusion and bounce light; air: beams and mist; con: contact shadows; mirror: the sea's reflections; grass;
  // soft: shadows with a soft edge; sunEvery: the sun's shadow map is drawn every so many pictures; lens: depth of field and
  // glow, what their two switches are set to when the level is picked.
  W.QUALITY = {
    best: {
      out: 1,
      small: false,
      ao: true,
      air: true,
      con: true,
      mirror: true,
      grass: true,
      soft: true,
      sunEvery: 2,
      lens: true,
    },
    balanced: {
      out: 0.8,
      small: false,
      ao: true,
      air: true,
      con: true,
      mirror: false,
      grass: true,
      soft: true,
      sunEvery: 2,
      lens: true,
    },
    fast: {
      out: 0.75,
      small: true,
      ao: false,
      air: false,
      con: false,
      mirror: false,
      grass: false,
      soft: false,
      sunEvery: 2,
      lens: false,
    },
  };
  W.gfx = Object.assign({}, W.QUALITY.best, W.QUALITY[globalThis.TDSettings?.get('quality')]);
  globalThis.TDSettings?.onChange((k, v) => k === 'quality' && W.setQuality(v));
  W.register = (name, mod) => {
    mod.name = name;
    W.modules.push(mod);
    if (W.ready) {
      guard(mod, 'init', W);
      W.dirty.map = true;
    }
  };
  // One broken module must not take the world down: it is reported once and switched off.
  function guard(mod, fn, ...args) {
    if (mod.dead || !mod[fn]) return;
    try {
      mod[fn](...args);
    } catch (e) {
      mod.dead = true;
      console.error('W3 module "' + mod.name + '" failed in ' + fn, e);
    }
  }

  // ---------- noise and the island shape (JS; the GLSL twins are in W.GLSL) ----------
  const fract = (v) => v - Math.floor(v);
  function hash2(x, y) {
    let a = fract(x * 0.1031),
      b = fract(y * 0.1031),
      c = a;
    const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
    a += d;
    b += d;
    c += d;
    return fract((a + b) * c);
  }
  function noise(x, y) {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      fx = x - ix,
      fy = y - iy;
    const u = fx * fx * (3 - 2 * fx),
      v = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy),
      b = hash2(ix + 1, iy),
      c = hash2(ix, iy + 1),
      d = hash2(ix + 1, iy + 1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  // Signed distance (tiles) to the island's coast: negative on land. A rounded rectangle with a wobbly edge.
  function islandSD(x, y) {
    const px = Math.abs(x - COLS / 2) - (COLS / 2 + 0.9 - 2.2),
      py = Math.abs(y - ROWS / 2) - (ROWS / 2 + 0.9 - 2.2);
    const d = Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - 2.2;
    return d - 0.28 * Math.sin(x * 0.9 + y * 0.55) - 0.2 * Math.sin(y * 1.7 - x * 0.8 + 1.7);
  }

  // GLSL shared by every module's shaders. Tile coordinates are worldPos.xz / U.
  const LATTICE = 1024,
    LATTICE_LOW = 256; // cells -256 to 767 are the true hashes; the clouds' finest noise reaches about 500
  W.GLSL = `
    uniform float uTime, uSnow, uWind, uCloud, uWet;
    float w3hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    // Value noise: w3hash at the corners of each cell, smoothly mixed. The hashes come from a picture (uLattice, see
    // bakeLattice), one linear read in place of four hashes; it repeats after ${LATTICE} cells.
    uniform highp sampler2D uLattice;
    float w3noise(vec2 p) { vec2 i = floor(p), f = p - i; return textureLod(uLattice, (i + f * f * (3. - 2. * f) + .5) / ${LATTICE}., 0.).r; }
    float w3fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * w3noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
    float w3island(vec2 t) {
      vec2 q = abs(t - vec2(${COLS / 2}., ${ROWS / 2}.)) - vec2(${(COLS / 2 - 1.3).toFixed(3)}, ${(ROWS / 2 - 1.3).toFixed(3)});
      float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 2.2;
      return d - .28 * sin(t.x * .9 + t.y * .55) - .2 * sin(t.y * 1.7 - t.x * .8 + 1.7);
    }
    // Slow cloud shadows over the land: 1 in the sun, lower under a cloud. The pattern only drifts, so its noise,
    // w3fbm(wxz * .0042 + uTime * vec2(.022, .009)), is read from a picture that covers the visible world (see stepCloudMap).
    uniform highp sampler2D uCloudTex; uniform vec3 uCloudAt;
    float w3cloud(vec2 wxz) { return 1. - uCloud * smoothstep(.5, .72, textureLod(uCloudTex, wxz * uCloudAt.z + uCloudAt.xy, 0.).r); }
    // Wind offset (world units, before scaling by height) at a world position.
    vec2 w3wind(vec2 wxz) {
      float g = w3noise(wxz * .012 - vec2(uTime * .55, uTime * .3));
      float s = sin(uTime * 2.1 + wxz.x * .05 + wxz.y * .03) * .5 + sin(uTime * 3.7 + wxz.x * .11) * .2;
      return vec2(1., .45) * uWind * (g * 1.4 - .25 + s * .45);
    }`;

  // ---------- masks: R path, G water, B owned land, A clear of grass (towers, trees, rocks, ruins), 0..255, smoothed ----------
  const mask = {
    path: new Float32Array(MW * MH),
    water: new Float32Array(MW * MH),
    owned: new Float32Array(MW * MH),
    bare: new Float32Array(MW * MH),
  };
  const maskData = new Uint8Array(MW * MH * 4);
  function blur(a, r) {
    const b = new Float32Array(a.length),
      n = 2 * r + 1;
    for (let y = 0; y < MH; y++) {
      let s = 0;
      for (let x = -r; x <= r; x++) s += a[y * MW + Math.min(MW - 1, Math.max(0, x))];
      for (let x = 0; x < MW; x++) {
        b[y * MW + x] = s / n;
        s += a[y * MW + Math.min(MW - 1, x + r + 1)] - a[y * MW + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < MW; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += b[Math.min(MH - 1, Math.max(0, y)) * MW + x];
      for (let y = 0; y < MH; y++) {
        a[y * MW + x] = s / n;
        s += b[Math.min(MH - 1, y + r + 1) * MW + x] - b[Math.max(0, y - r) * MW + x];
      }
    }
  }
  function fill(a, c, r, grow = 0) {
    const g = Math.round(grow * RES);
    for (let y = (r + M) * RES - g; y < (r + 1 + M) * RES + g; y++)
      for (let x = (c + M) * RES - g; x < (c + 1 + M) * RES + g; x++)
        if (x >= 0 && y >= 0 && x < MW && y < MH) a[y * MW + x] = 1;
  }
  // Paints the masks that `what` changed: a new tower only bares its tile, bought land only moves the owned edge. A whole map
  // rests between the masks (see building). Each mask is finished aside, so heights read in the meantime are never half-done.
  function* buildMasks(game, what) {
    const each = (it, fn) => {
      for (const k of it) {
        const [c, r] = k.split(',').map(Number);
        fn(c, r, k);
      }
    };
    const paint = {
      path: (a) =>
        each(game.path.cells instanceof Map ? game.path.cells.keys() : game.path.cells, (c, r) => fill(a, c, r)),
      water: (a) =>
        each(Object.keys(BLOCKS), (c, r, k) => {
          if (BLOCKS[k] === 'water') fill(a, c, r, 0.06);
        }),
      owned: (a) => each(game.owned, (c, r) => fill(a, c, r)),
      bare: (a) => {
        each(Object.keys(BLOCKS), (c, r, k) => {
          if (BLOCKS[k] !== 'water') fill(a, c, r, -0.12);
        });
        each(RUINS.keys(), (c, r) => fill(a, c, r, -0.1));
        each(GROUNDS.keys(), (c, r) => fill(a, c, r, 0.02));
        for (const t of game.towers) fill(a, Math.floor(t.x), Math.floor(t.y), -0.02);
      },
    };
    const names = what.map
      ? ['path', 'water', 'owned', 'bare']
      : [what.owned && 'owned', what.towers && 'bare'].filter(Boolean);
    for (const k of names) {
      const a = new Float32Array(MW * MH);
      paint[k](a);
      // Two box blurs and a threshold round the tile corners; one more blur leaves a soft edge.
      if (k === 'path' || k === 'water') {
        blur(a, 4);
        yield;
        blur(a, 4);
        for (let i = 0; i < a.length; i++) a[i] = smooth(0.34, 0.66, a[i]);
      }
      blur(a, 1);
      mask[k].set(a);
      const at = ['path', 'water', 'owned', 'bare'].indexOf(k);
      for (let i = 0; i < a.length; i++) maskData[i * 4 + at] = a[i] * 255;
      if (what.map) yield;
    }
    W.maskTex.needsUpdate = true;
  }
  W.buildMasks = buildMasks;
  // Mask value 0..1 at tile coordinates (floats): name is 'path', 'water', 'owned' or 'bare'.
  W.maskAt = (name, x, y) => {
    const a = mask[name],
      fx = Math.min(MW - 1.001, Math.max(0, (x + M) * RES - 0.5)),
      fy = Math.min(MH - 1.001, Math.max(0, (y + M) * RES - 0.5));
    const ix = Math.floor(fx),
      iy = Math.floor(fy),
      u = fx - ix,
      v = fy - iy,
      i = iy * MW + ix;
    return (a[i] * (1 - u) + a[i + 1] * u) * (1 - v) + (a[i + MW] * (1 - u) + a[i + MW + 1] * u) * v;
  };
  // Ground height (world units) at tile coordinates. Lawn is near 0, the path is worn in, water basins and the coast fall away.
  W.heightAt = (x, y) => {
    const sd = islandSD(x, y);
    let h = (noise(x * 0.8 + 3, y * 0.8 + 9) - 0.5) * 1.6 * (1 - W.maskAt('owned', x, y));
    h -= 1.8 * W.maskAt('path', x, y) + 11 * W.maskAt('water', x, y);
    const cliff = smooth(-0.35, 0.75, sd + (noise(x * 2.3, y * 2.3) - 0.5) * 0.5);
    return h - cliff * 46;
  };
  W.islandSD = islandSD;
  W.noise = noise;
  W.hash2 = hash2;
  W.smooth = smooth;
  // World position of a tile point, standing on the ground (plus lift).
  W.pos = (x, y, lift = 0, out) => (out || new W.T.Vector3()).set(x * U, W.heightAt(x, y) + lift, y * U);

  // ---------- materials ----------
  const uniforms = (W.uniforms = {
    uTime: { value: 0 },
    uSnow: { value: 0 },
    uWind: { value: 0.1 },
    uCloud: { value: 0.35 },
    uWet: { value: 0 },
    uMask: { value: null },
    uCloudTex: { value: null },
    uCloudAt: { value: null },
    uLattice: { value: null },
    uTurn: { value: 9 },
    uHearth: { value: null }, // xy the keep (tiles), z 1: its lantern keeps the snow away, w 1: light runs in the ground, see w3thaw and w3root in terrain.js
    // the great moments of an island, set by island_events.js: uEvent x the heat of an eruption, z and w the light in Thornwood's roots
    // (how far it still has to go, how strong); uShade a dark ring (centre x and z, outer and inner radius, w 0: none); uSpots the special
    // ground (world x and z, and a strength)
    uEvent: { value: null },
    uShade: { value: null },
    uSpots: { value: null },
    uTurnSnow: { value: null }, // the front of a new season: see W.turn in terrain.js, which moves it
    uSunLit: { value: null },
    uSunDir: { value: null }, // sun colour x strength (vec3) and the direction towards the sun; declare them yourself
  });
  // Adds the shared world effects to a standard material: snow on upward faces, wind sway, cloud shadows, wet darkening.
  // Snow follows the front of a new season (W.turn). Its place is taken per vertex; the ragged edge comes from the noise the
  // snow needs anyway, so a still season costs nothing more. In frag, w3sK is how far this spot has changed (0 old season,
  // 1 new one) and uSnow the snow that lies here. ownSnow: the module's frag declares its own uSnow (nature.js).
  // opt: { snow: 0..1, wind: strength (sway grows with local height), surf: true for merged geometry (see W.merge),
  //        vertPars, vert (runs on 'transformed', local space), fragPars, frag (runs on diffuseColor),
  //        normal (edits view-space 'normal' and 'roughnessFactor' before lighting; w3viewN(worldNormal) converts), emissive, uniforms, key }
  W.patch = (m, opt = {}) => {
    const front = opt.snow && !opt.ownSnow;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms, opt.uniforms || {});
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>\n${W.GLSL}\nvarying vec3 vW3P, vW3N;\n${opt.surf ? 'attribute vec4 aSurf; varying vec4 vSurf;' : ''}\n${front ? 'varying float vFront;' : ''}\n${opt.vertPars || ''}`,
        )
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${opt.vertNormal || ''}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          ${opt.surf ? 'vSurf = aSurf;' : ''}
          ${opt.vert || ''}
          mat4 w3m = modelMatrix;
          #ifdef USE_INSTANCING
            w3m = modelMatrix * instanceMatrix;
          #endif
          ${opt.wind ? `{ vec2 w = w3wind(w3m[3].xz) * ${Number(opt.wind).toFixed(3)} * max(transformed.y, 0.); vec3 l = transpose(mat3(w3m)) * vec3(w.x, 0., w.y); transformed += l / max(dot(w3m[0].xyz, w3m[0].xyz), 1e-4); }` : ''}
          vW3P = (w3m * vec4(transformed, 1.)).xyz;${front ? ' vFront = w3turn(vW3P.xz);' : ''}
          vW3N = normalize(mat3(w3m) * objectNormal);`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\n${W.GLSL}\nvarying vec3 vW3P, vW3N;\nvec3 w3viewN(vec3 n) { return normalize((viewMatrix * vec4(n, 0.)).xyz); }\n${opt.surf ? 'varying vec4 vSurf;' : ''}\n${front ? 'varying float vFront;' : ''}\n${opt.fragPars || ''}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float w3sn = 0.;
          ${opt.snow ? `float w3sC = vW3N.y + (w3noise(vW3P.xz * .22) - .5) * .4;` : ''}
          ${
            front
              ? `float w3sK = 1.; if (uTurn < 2.) { // steep and thin places melt first; snow settles first where it will lie thickest
            float k = clamp(vFront, 0., 1.); w3sK = smoothstep(.22, .72, k + clamp(w3sC - .8, -.4, .4) * (uTurnSnow.y < uTurnSnow.x ? -2.6 : 2.6) * k * (1. - k)); }
          float uSnow = mix(uTurnSnow.x, uTurnSnow.y, w3sK);`
              : ''
          }
          ${opt.frag || ''}
          ${
            opt.snow
              ? `w3sn = smoothstep(.42, .72, w3sC) * uSnow * ${Number(opt.snow).toFixed(2)}${opt.surf ? ' * vSurf.w' : ''};
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .91, 1.), w3sn);`
              : ''
          }
          diffuseColor.rgb *= 1. - .22 * uWet;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>\n${opt.surf ? 'roughnessFactor = mix(vSurf.x, .8, w3sn);' : ''}\nroughnessFactor *= 1. - .35 * uWet;`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>\n${opt.surf ? 'metalnessFactor = vSurf.y * (1. - w3sn);' : ''}`,
        )
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${opt.normal || ''}`)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>\n${opt.surf ? 'totalEmissiveRadiance += vColor.rgb * vSurf.z * (1. - w3sn);' : ''}\n${opt.emissive || ''}`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          { float w3c = w3cloud(vW3P.xz); reflectedLight.directDiffuse *= w3c; reflectedLight.directSpecular *= w3c; }`,
        );
    };
    m.customProgramCacheKey = () =>
      'w3' +
      (opt.key ||
        JSON.stringify([
          opt.snow,
          opt.wind,
          !!opt.surf,
          opt.vert,
          opt.vertNormal,
          opt.vertPars,
          opt.frag,
          opt.fragPars,
          opt.emissive,
          opt.normal,
        ]));
    return m;
  };
  // Build-time material for models that will go through W.merge: colour, roughness, metalness, emissive strength
  // (emissive light = colour * glow; above about 1.2 it blooms) and whether snow settles on it.
  const matCache = new Map();
  W.mat = (color, rough = 0.85, metal = 0, glow = 0, snow = 1) => {
    const k = [color, rough, metal, glow, snow].join();
    if (!matCache.has(k)) {
      const m = new W.T.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
      m.userData.surf = [rough, metal, glow, snow];
      matCache.set(k, m);
    }
    return matCache.get(k);
  };
  // The material for merged geometry. opt: { snow, wind, side, ...W.patch options }. One per option set; reuse it.
  // Uniforms objects count by identity, so two models with the same starting values keep their own material.
  const mergedCache = new Map(),
    uniformIds = new WeakMap();
  let uniformId = 0;
  W.mergedMat = (opt = {}) => {
    if (opt.uniforms && !uniformIds.has(opt.uniforms)) uniformIds.set(opt.uniforms, ++uniformId);
    const k = JSON.stringify({ ...opt, uniforms: opt.uniforms ? uniformIds.get(opt.uniforms) : 0 });
    if (!mergedCache.has(k)) {
      const m = new W.T.MeshStandardMaterial({ vertexColors: true });
      if (opt.side === 'double') m.side = W.T.DoubleSide;
      mergedCache.set(k, W.patch(m, Object.assign({ surf: true, snow: 1 }, opt)));
    }
    return mergedCache.get(k);
  };
  // Bakes every mesh in a group into ONE non-indexed geometry with position, normal, color and aSurf (rough, metal,
  // glow, snow), so a whole model is a single draw call. flat = facet normals. tag(mesh, count) may push extra data.
  W.merge = (group, o) => W.drain(W.mergeWork(group, o));
  W.drain = (work) => {
    for (;;) {
      const s = work.next();
      if (s.done) return s.value;
    }
  };
  // The same in small steps: the caller goes on with it when there is time.
  W.mergeWork = function* (group, { flat = true, tag = null } = {}) {
    const T = W.T,
      list = [];
    group.updateMatrixWorld(true);
    const inv = new T.Matrix4().copy(group.matrixWorld).invert(),
      mx = new T.Matrix4(),
      nm = new T.Matrix3();
    let total = 0;
    group.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry,
        count = g.index ? g.index.count : g.attributes.position.count;
      list.push([o, count]);
      total += count;
    });
    const P = new Float32Array(total * 3),
      N = new Float32Array(total * 3),
      C = new Float32Array(total * 3),
      S = new Float32Array(total * 4);
    let start = 0,
      since = 0;
    for (const [o, count] of list) {
      if ((since += count) > 4000) {
        since = 0;
        yield;
      }
      const g = o.geometry,
        ix = g.index && g.index.array,
        col = o.material.color,
        s = o.material.userData.surf || [o.material.roughness, o.material.metalness, 0, 1],
        p = plain(g.attributes.position),
        n = plain(g.attributes.normal),
        vc = plain(g.attributes.color);
      mx.multiplyMatrices(inv, o.matrixWorld);
      nm.getNormalMatrix(mx);
      const m = mx.elements,
        k = nm.elements,
        mirror = mx.determinant() < 0,
        own = p.length / 3;
      // Every corner of the part is worked out once, then written for each triangle that uses it.
      const p1 = new Float32Array(own * 3),
        n1 = new Float32Array(own * 3);
      for (let j = 0; j < own * 3; j += 3) {
        const x = p[j],
          y = p[j + 1],
          z = p[j + 2],
          w = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
        p1[j] = (m[0] * x + m[4] * y + m[8] * z + m[12]) * w;
        p1[j + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) * w;
        p1[j + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) * w;
        if (n) {
          const a = n[j],
            b = n[j + 1],
            c = n[j + 2],
            X = k[0] * a + k[3] * b + k[6] * c,
            Y = k[1] * a + k[4] * b + k[7] * c,
            Z = k[2] * a + k[5] * b + k[8] * c,
            l = 1 / (Math.sqrt(X * X + Y * Y + Z * Z) || 1);
          n1[j] = X * l;
          n1[j + 1] = Y * l;
          n1[j + 2] = Z * l;
        } else n1[j + 1] = 1;
      }
      for (let i = 0; i < count; i++) {
        const e = mirror ? i - (i % 3) + ((3 - (i % 3)) % 3) : i,
          j = (ix ? ix[e] : e) * 3,
          a = (start + i) * 3,
          b = (start + i) * 4;
        P[a] = p1[j];
        P[a + 1] = p1[j + 1];
        P[a + 2] = p1[j + 2];
        N[a] = n1[j];
        N[a + 1] = n1[j + 1];
        N[a + 2] = n1[j + 2];
        C[a] = vc ? col.r * vc[j] : col.r;
        C[a + 1] = vc ? col.g * vc[j + 1] : col.g;
        C[a + 2] = vc ? col.b * vc[j + 2] : col.b;
        S[b] = s[0];
        S[b + 1] = s[1];
        S[b + 2] = s[2];
        S[b + 3] = s[3];
      }
      if (tag) tag(o, count, start);
      start += count;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(P, 3));
    geo.setAttribute('normal', new T.BufferAttribute(N, 3));
    geo.setAttribute('color', new T.BufferAttribute(C, 3));
    geo.setAttribute('aSurf', new T.BufferAttribute(S, 4));
    yield;
    if (flat) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  };
  // An attribute's numbers, three to a corner.
  function plain(a) {
    if (!a) return null;
    if (a.itemSize === 3 && !a.isInterleavedBufferAttribute && !a.normalized && a.array instanceof Float32Array)
      return a.array;
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) out.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
    return out;
  }
  // Models come as loose triangles with 52 bytes and more a corner, and the card reads all of it several times a frame (view,
  // shadow, mirror). pack() keeps each different corner once and stores everything except positions in 16 bits a
  // number: the same picture from a fraction of the memory traffic. It runs for models that stand in the scene, a little
  // each frame (see packStep). Left alone: anything that changes, has an index or groups, or says userData.loose.
  // The loose arrays must not stay behind: they are ten times the packed ones, so the set only remembers them weakly.
  const packed = new WeakMap(); // position attribute -> the packed set, as several geometries may share one model
  function packable(g) {
    if (
      g.index ||
      g.groups.length ||
      g.userData.loose ||
      g.drawRange.count !== Infinity ||
      g.drawRange.start ||
      !g.attributes.position
    )
      return null;
    const A = [];
    for (const k in g.attributes) {
      const a = g.attributes[k];
      if (a.isInstancedBufferAttribute) continue;
      if (
        a.isInterleavedBufferAttribute ||
        !(a.array instanceof Float32Array) ||
        a.usage !== W.T.StaticDrawUsage ||
        a.version > 1 ||
        a.normalized ||
        a.count !== g.attributes.position.count
      )
        return null;
      A.push([k, a]);
    }
    for (const k in g.morphAttributes) if (g.morphAttributes[k].length) return null;
    return A;
  }
  // Runs fn(from, to) over n corners, a few thousand at a time, with a rest after each part.
  function* chunks(n, fn) {
    for (let i = 0; i < n; i += 8192) {
      fn(i, Math.min(n, i + 8192));
      yield;
    }
  }
  W.chunks = chunks;
  // In small steps (it yields), because a large model takes 10 ms and more in one go.
  function* pack(g, A) {
    const T = W.T,
      pos = g.attributes.position;
    let done = packed.get(pos);
    if (
      !done ||
      A.some(([k, a]) => !done.from[k] || done.from[k].deref() !== a) ||
      Object.keys(done.from).length !== A.length
    ) {
      const n = pos.count,
        half = T.DataUtils.toHalfFloat,
        out = [],
        from = {};
      let words = 0;
      for (const [k, a] of A) {
        const s = a.itemSize,
          src = a.array;
        let dst = src,
          wide = s,
          top = 0,
          low = 0;
        from[k] = new WeakRef(a);
        if (k === 'normal') {
          wide = 4;
          const to = (dst = new Int16Array(n * 4));
          yield* chunks(n, (i, end) => {
            for (; i < end; i++)
              for (let c = 0; c < 3; c++) to[i * 4 + c] = Math.round(Math.max(-1, Math.min(1, src[i * 3 + c])) * 32767);
          });
        } else if (k !== 'position') {
          // NaN counts as too large
          yield* chunks(n, (i, end) => {
            for (i *= s, end *= s; i < end; i++) {
              const v = src[i];
              if (!(v <= top)) top = v === v ? v : Infinity;
              if (v < low) low = v;
            }
          });
          if (k === 'color') {
            if (s === 3 && low >= 0 && top <= 1) {
              wide = 4;
              const to = (dst = new Uint16Array(n * 4));
              yield* chunks(n, (i, end) => {
                for (; i < end; i++) for (let c = 0; c < 3; c++) to[i * 4 + c] = Math.round(src[i * 3 + c] * 65535);
              });
            }
          } else if (top <= 2 && low >= -2) {
            const w = (wide = s + (s & 1)),
              to = (dst = new Uint16Array(n * w));
            yield* chunks(n, (from, end) => {
              for (let c = 0; c < s; c++)
                for (let i = from, was = NaN, h = 0; i < end; i++) {
                  const v = src[i * s + c]; // most neighbours are the same
                  if (v !== was) h = half((was = v));
                  to[i * w + c] = h;
                }
            });
          }
        }
        const bits = new Uint32Array(dst.buffer, dst.byteOffset, dst.byteLength >> 2),
          w = bits.length / n;
        out.push({ k, a, dst, wide, bits, w });
        words += w;
      }
      // Same bits, same corner: an open hash table over whole corners, each laid out in one row.
      const rows = new Uint32Array(n * words);
      let col = 0;
      for (const { bits, w } of out) {
        const at = col;
        col += w;
        yield* chunks(n, (from, end) => {
          for (let c = 0; c < w; c++) for (let i = from; i < end; i++) rows[i * words + at + c] = bits[i * w + c];
        });
      }
      let size = 1;
      while (size < n * 2) size *= 2;
      const table = new Int32Array(size).fill(-1),
        index = new Uint32Array(n),
        keep = new Uint32Array(n);
      let m = 0;
      yield* chunks(n, (i, end) => {
        for (; i < end; i++) {
          const r = i * words;
          let h = 2166136261;
          for (let c = 0; c < words; c++) h = Math.imul(h ^ rows[r + c], 16777619);
          h ^= h >>> 15;
          h = Math.imul(h, 2246822519);
          h ^= h >>> 13;
          for (let at = h & (size - 1); ; at = (at + 1) & (size - 1)) {
            const v = table[at];
            if (v < 0) {
              table[at] = m;
              keep[m] = i;
              index[i] = m++;
              break;
            }
            const q = keep[v] * words;
            let c = 0;
            while (c < words && rows[r + c] === rows[q + c]) c++;
            if (c === words) {
              index[i] = v;
              break;
            }
          }
        }
      });
      const attrs = {};
      for (const o of out) {
        const { dst, wide } = o,
          arr = new dst.constructor(m * wide);
        yield* chunks(m, (i, end) => {
          for (; i < end; i++) for (let c = 0; c < wide; c++) arr[i * wide + c] = dst[keep[i] * wide + c];
        });
        // (three.js takes a colour of four numbers for one with transparency, so the padding stays outside the attribute)
        attrs[o.k] =
          o.k === 'color' && o.dst instanceof Uint16Array
            ? new T.InterleavedBufferAttribute(new T.InterleavedBuffer(arr, 4), 3, 0, true)
            : o.dst instanceof Uint16Array
              ? new T.Float16BufferAttribute(arr, o.wide)
              : new T.BufferAttribute(arr, o.wide, o.dst instanceof Int16Array);
      }
      done = {
        from,
        attrs,
        index: new T.BufferAttribute(m > 65535 ? index : new Uint16Array(index), 1),
        was: n,
        now: m,
      };
      packed.set(pos, done);
      packed.set(attrs.position, done);
    }
    if (g.index || A.some(([k, a]) => g.attributes[k] !== a || a.version > 1)) return; // it changed meanwhile
    g.dispose();
    for (const k in done.attrs) g.setAttribute(k, done.attrs[k]);
    g.setIndex(done.index); // the old buffers go, the new ones come with the next draw
    W.stats.packed = (W.stats.packed || 0) + done.was - done.now;
  }
  W.pack = (g) => {
    const A = packable(g);
    if (A) for (const _ of pack(g, A));
    return !!A;
  };
  W.packWork = function* (g) {
    const A = packable(g);
    if (A) yield* pack(g, A);
  };
  const packSeen = new WeakSet();
  let packList = [],
    packJob = null,
    packTurn = false;
  function packStep(ms) {
    const end = performance.now() + ms;
    while ((packJob || packList.length) && performance.now() < end) {
      if (!packJob) packJob = W.packWork(packList.pop());
      if (packJob.next().done) packJob = null;
    }
  }
  W.packStep = packStep;
  W.packSoon = (g) => {
    if (!packSeen.has(g) && g.attributes.position && g.attributes.position.count >= 1000) {
      packSeen.add(g);
      packList.push(g);
    }
  }; // for a shape made before it is first drawn
  function packFind() {
    W.scene.traverse((o) => {
      const g = o.geometry;
      if (
        g &&
        o.isMesh &&
        !packSeen.has(g) &&
        g.attributes.position &&
        g.attributes.position.count * (o.isInstancedMesh ? Math.max(1, o.count) : 1) >= 3000
      ) {
        packSeen.add(g);
        if (packable(g)) packList.push(g);
      }
    });
  }
  // An instanced mesh from merged geometry. list = [{ x, y (tiles), lift, scale (number or [x,y,z]), yaw, tilt, tint (hex) }].
  W.instances = (geo, mat, list, { cast = true, receive = true } = {}) => {
    const T = W.T,
      im = new T.InstancedMesh(geo, mat, Math.max(1, list.length)),
      d = new T.Object3D(),
      c = new T.Color();
    im.count = list.length;
    list.forEach((o, i) => {
      W.pos(o.x, o.y, o.lift || 0, d.position);
      d.rotation.set(o.tilt || 0, o.yaw || 0, 0, 'YXZ');
      if (Array.isArray(o.scale)) d.scale.set(...o.scale);
      else d.scale.setScalar(o.scale || 1);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
      if (o.tint !== undefined) im.setColorAt(i, c.set(o.tint));
    });
    im.castShadow = cast;
    im.receiveShadow = receive;
    im.frustumCulled = false;
    return im;
  };
  // Empties a group and frees geometry made for it (materials from the caches are kept).
  W.clear = (group) => {
    for (const o of [...group.children]) {
      group.remove(o);
      o.traverse((q) => {
        if (q.geometry && !q.geometry.userData.keep) q.geometry.dispose();
        if (q.isInstancedMesh) q.dispose();
      });
    }
  };

  // ---------- light: one sun with shadows, a sky dome for ambient and reflections, moods by season and weather ----------
  // sun colour, sun strength, sky fill, ground fill, fill strength, exposure, haze colour, low mist over the sea
  const MOOD = [
    {
      sun: 0xffc07c,
      sunI: 4.9,
      sky: 0x8c9cf4,
      gnd: 0x8a80a8,
      fill: 0.74,
      expo: 0.98,
      haze: 0x8fa3c8,
      mist: 0.75,
      low: 6,
    },
    { sun: 0xffe2ae, sunI: 4.4, sky: 0x9fc0f4, gnd: 0x7a8a50, fill: 0.86, expo: 1.03, haze: 0x9cc4c8, mist: 0.4 },
    { sun: 0xffcb84, sunI: 4.4, sky: 0x98aef2, gnd: 0x8a7a48, fill: 0.78, expo: 1.03, haze: 0xd8b888, mist: 0.22 },
    { sun: 0xffc68c, sunI: 4.7, sky: 0x929cee, gnd: 0x806448, fill: 0.82, expo: 1.03, haze: 0xc8a08c, mist: 0.6 },
  ];
  // cool: how far haze and sunlight turn to grey-blue; mist: factor on the season's sea mist; shaft: visible light beams
  const WX = {
    clear: { sun: 1, fill: 1, cloud: 0.42, wet: 0, wind: 0.1, sat: 1, haze: 0, cool: 0, mist: 1, shaft: 1 },
    rain: {
      sun: 0.42,
      fill: 1.2,
      cloud: 0.5,
      wet: 1,
      wind: 0.2,
      sat: 0.92,
      haze: 0.13,
      cool: 0.8,
      mist: 1.3,
      shaft: 0.9,
    },
    fog: {
      sun: 0.74,
      fill: 1.06,
      cloud: 0.3,
      wet: 0.2,
      wind: 0.05,
      sat: 1,
      haze: 0.17,
      hazeCol: 0xa0a2cc,
      cool: 0.3,
      mist: 1.7,
      shaft: 1.2,
    },
    wind: { sun: 0.95, fill: 1, cloud: 0.62, wet: 0, wind: 0.42, sat: 1, haze: 0.02, cool: 0, mist: 0.4, shaft: 1.1 },
    storm: {
      sun: 0.26,
      fill: 0.8,
      cloud: 0.65,
      wet: 1,
      wind: 0.6,
      sat: 0.92,
      haze: 0.16,
      hazeCol: 0x5e6690,
      cool: 1,
      mist: 1.5,
      shaft: 0.8,
    },
    snow: {
      sun: 0.62,
      fill: 1.15,
      cloud: 0.35,
      wet: 0,
      wind: 0.14,
      sat: 0.94,
      haze: 0.14,
      cool: 0.35,
      mist: 1.4,
      shaft: 1,
    },
    heat: {
      sun: 1.12,
      fill: 0.95,
      cloud: 0.1,
      wet: 0,
      wind: 0.05,
      sat: 1,
      haze: 0.05,
      hazeCol: 0xe6d2b8,
      cool: 0,
      mist: 0.3,
      shaft: 0.8,
    },
  };
  // The boss wave: an ember sunset with a hot rim light. It replaces the season's light and calms the weather's haze.
  const BOSS = {
    sun: 0xff9a58,
    sunI: 5,
    sky: 0x5f74ee,
    gnd: 0x5a4a86,
    fill: 0.8,
    haze: 0x6a4c86,
    rim: 0xffa070,
    rimI: 1.7,
  };
  const COOL_HAZE = 0x8a9ab8,
    COOL_SUN = 0xd4def4,
    LOW_SUN = 0xff9a50;
  let sun,
    hemi,
    rim,
    mood = null,
    dayPhase = -1;
  // Local lights are drawn on the finished image (see pComp), so many can burn at once without slowing the materials.
  const MAX_LIGHTS = 24,
    LIGHT_W = 48,
    LIGHT_H = 30,
    flashes = Array.from({ length: 12 }, () => ({ left: 0, ms: 1, power: 0, x: 0, y: 0, z: 0, r: 190, c: null }));
  const lights = Array.from({ length: 96 }, () => ({ x: 0, y: 0, z: 0, r: 0, power: 0, c: null }));
  let lightCount = 0;
  const setLight = (l, x, y, z, color, power, radius) => {
    l.x = x;
    l.y = y;
    l.z = z;
    l.r = radius;
    l.power = power;
    (l.c || (l.c = new W.T.Color())).set(color);
  };
  // A light for this frame only: call it every frame from a module's frame(). power 0.1 is about sunlight 40 units away.
  // The 24 strongest are drawn.
  W.light = (x, y, z, color, power = 0.1, radius = 150) => {
    if (W.T && lightCount < lights.length) setLight(lights[lightCount++], x, y, z, color, power, radius);
  };
  // A short light at a world position (explosions, lightning) that fades by itself.
  W.flash = (x, y, z, color, power = 1, ms = 260) => {
    if (!W.T) return;
    const l = flashes.reduce((a, b) => (a.left <= b.left ? a : b));
    setLight(l, x, y, z, color, power, 190);
    l.left = l.ms = ms;
  };
  // Hot air: bends the picture above a point. Strength 1 moves it by about 3 px. radius in world units.
  const heats = Array.from({ length: 8 }, () => ({ left: 0, ms: 1, x: 0, y: 0, z: 0, r: 1, k: 0 }));
  W.heat = (x, y, z, radius = 40, strength = 1, ms = 600) => {
    const h = heats.reduce((a, b) => (a.left <= b.left ? a : b));
    h.x = x;
    h.y = y;
    h.z = z;
    h.r = radius;
    h.k = strength;
    h.left = h.ms = ms;
  };
  function stepLights(game, time, dt) {
    // Magic towers light the ground round them.
    for (const t of game.towers) {
      const c = t.key === 'fire' ? 0xff7a2a : t.key === 'lightning' ? 0xffd884 : t.key === 'frost' ? 0x74c8ff : 0;
      if (!c || t.flooded || t.silencedUntil > game.gameTime) continue; // a silenced tower is dark
      const flick =
        t.key === 'fire'
          ? 0.85 + 0.25 * noise(time * 7 + t.x * 9, t.y * 5)
          : t.key === 'lightning'
            ? 0.7 + 0.5 * noise(time * 11, t.x * 7 + t.y)
            : 0.9 + 0.1 * Math.sin(time * 1.4 + t.x);
      W.light(t.x * U, 46, t.y * U, c, 0.034 * flick, 120);
    }
    for (const f of flashes)
      if (f.left > 0) {
        if (lightCount < lights.length) {
          const l = lights[lightCount++];
          l.x = f.x;
          l.y = f.y;
          l.z = f.z;
          l.r = f.r;
          l.power = f.power * (f.left / f.ms) ** 2;
          (l.c || (l.c = new W.T.Color())).copy(f.c);
        }
        f.left -= dt * 1000;
      }
    for (const h of heats) h.left = Math.max(0, h.left - dt * 1000);
    for (let i = lightCount; i < lights.length; i++) lights[i].power = 0;
    if (lightCount > MAX_LIGHTS) lights.sort((a, b) => b.power - a.power);
  }
  const SH = { w: 1000, h: 660, near: 200, far: 1700 }; // the sun's shadow box in world units
  // Changes to three.js' own shader text, made before any material compiles.
  function patchChunks(T) {
    const C = T.ShaderChunk,
      src = C.shadowmap_pars_fragment,
      i = src.lastIndexOf('float getShadow('),
      j = i < 0 ? -1 : i + src.slice(i).search(/#endif\s+#if NUM_SUN_LIGHT_SHADOWS/);
    if (i < 0 || j < i) {
      console.error('W3: three.js shadow shader changed, plain shadows used');
      return;
    }
    // Soft shadows as the real sun casts them: sharp where the object touches the ground, wider with distance. First the
    // mean distance to what blocks the light, then a disc of that size. The disc follows the receiver's own plane, so a
    // wide disc on sloped ground causes no false shadow. shadowRadius carries the frame number: every frame takes other
    // samples, and the temporal pass adds up those of some 18 frames, so few are needed in each.
    C.shadowmap_pars_fragment =
      src.slice(0, i) +
      `
      #if NUM_DIR_LIGHT_SHADOWS > 0
      uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
      const mat2 w3turn1 = mat2(-.7373688, .6754903, -.6754903, -.7373688);   // the golden angle: each sample is the last one turned by it
      float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
        vec3 c = shadowCoord.xyz / shadowCoord.w;
        if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. || c.z > 1.) return 1.;
        mat4 m = directionalShadowMatrix[0];
        #ifdef FLAT_SHADED
          vec3 n = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        #else
          vec3 n = normalize(vNormal);
        #endif
        n = normalize((vec4(n, 0.) * viewMatrix).xyz);
        vec3 r0 = vec3(m[0].x, m[1].x, m[2].x), r1 = vec3(m[0].y, m[1].y, m[2].y), r2 = vec3(m[0].z, m[1].z, m[2].z);
        vec3 q = vec3(dot(r0, n) / dot(r0, r0), dot(r1, n) / dot(r1, r1), dot(r2, n) / dot(r2, r2));
        vec2 toUv = 1. / vec2(${SH.w}., ${SH.h}.), g = vec2(0.);
        if (abs(q.z) > 1e-4) g = clamp(-q.xy / q.z * toUv, -.004, .004);         // depth change per world unit on the plane
        c.z += shadowBias;
        if (shadowRadius < 0.) return mix(1., step(c.z - .0004, texture2D(shadowMap, c.xy).r), shadowIntensity);   // the sea's mirror: small, bent and blurred
        float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * shadowRadius, vec2(.06711056, .00583715)))) * 6.2831853;
        float sum = 0., cnt = 0.; vec2 e = vec2(cos(phi), sin(phi)), e2 = mat2(-.1288445, .9916648, -.9916648, -.1288445) * e;   // e2: turned by 1.7
        for (int i = 0; i < 6; i++) {
          vec2 o = e * (sqrt((float(i) + .5) / 6.) * 3.4); e = w3turn1 * e; float z = texture2D(shadowMap, c.xy + o * toUv).r, zr = c.z + dot(g, o) - .00022;
          if (z < zr) { sum += zr - z; cnt += 1.; }
        }
        if (cnt < .5) return 1.; if (cnt > 5.5) return 1. - shadowIntensity;       // clear of any edge
        float w = clamp(sum / cnt * ${SH.far - SH.near}. * .034, .25, 3.2), s = 0.;
        for (int i = 0; i < 8; i++) { vec2 o = e2 * (sqrt((float(i) + .5) / 8.) * w); e2 = w3turn1 * e2; s += 1.75 * step(c.z + dot(g, o) - .00005 * w, texture2D(shadowMap, c.xy + o * toUv).r); }
        return mix(1., s / 14., shadowIntensity);
      }
      #endif
      ` +
      src.slice(j);
    // A surface turned away from the sun gets nothing from it, shadow or not, so it need not look the shadow up.
    {
      const b = C.lights_fragment_begin,
        k = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow(',
        i = b.indexOf(k);
      if (i > 0)
        C.lights_fragment_begin =
          b.slice(0, i) +
          'directLight.color *= ( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0. ) ? getShadow(' +
          b.slice(i + k.length);
      else console.warn('W3: three.js light shader changed, shadows are looked up everywhere');
    }
    // Opaque lit surfaces write in alpha how much of their light comes straight from the sun (1 = none or unknown,
    // 0.1 = all of it). The post passes use it: occlusion belongs to the sky light, contact shadows to the sun.
    C.opaque_fragment += `
      #if defined(OPAQUE) && defined(STANDARD)
        { vec3 lw = vec3(.3, .59, .11); gl_FragColor.a = 1. - .9 * clamp(dot(reflectedLight.directDiffuse + reflectedLight.directSpecular, lw) / max(dot(outgoingLight, lw), 1e-4), 0., 1.); }
      #endif
    `;
  }
  // The hashes behind w3noise. The graphics card writes them itself: w3hash magnifies rounding, so numbers worked out in
  // JavaScript would give other clouds. Laid out so that a repeating texture finds each cell.
  let latticeRT = null,
    pLattice = null;
  function bakeLattice() {
    const T = W.T;
    if (!latticeRT) {
      latticeRT = new T.WebGLRenderTarget(LATTICE, LATTICE, {
        depthBuffer: false,
        type: T.HalfFloatType,
        format: T.RedFormat,
        wrapS: T.RepeatWrapping,
        wrapT: T.RepeatWrapping,
      });
      pLattice = pass(
        `${W.GLSL} void main(){ vec2 i = floor(gl_FragCoord.xy); i -= ${LATTICE}. * step(${LATTICE - LATTICE_LOW}., i); gl_FragColor = vec4(w3hash(i)); }`,
        {},
      );
    }
    draw(pLattice, latticeRT);
    W.renderer.setRenderTarget(null);
    uniforms.uLattice.value = latticeRT.texture;
  }
  // The noise behind w3cloud, drawn once for a square of the drifting pattern; again when the drift has used up the margin
  // (about every 40 s) or the graphics context was lost. Smooth between texels: the finest wave spans 7 of them.
  const CLOUD_MAP = { size: 1024, span: 17.2, slack: 0.45, u: 0, v: 0, rt: null, mat: null };
  function stepCloudMap() {
    const c = CLOUD_MAP,
      T = W.T,
      t = uniforms.uTime.value,
      du = t * 0.022,
      dv = t * 0.009,
      mx = (COLS / 2) * U * 0.0042,
      mz = (ROWS / 2) * U * 0.0042;
    if (!c.rt) {
      c.rt = new T.WebGLRenderTarget(c.size, c.size, {
        depthBuffer: false,
        type: T.HalfFloatType,
        format: T.RedFormat,
        wrapS: T.MirroredRepeatWrapping,
        wrapT: T.MirroredRepeatWrapping,
      });
      c.mat = pass(
        `${W.GLSL} varying vec2 vUv; uniform vec3 uAt; void main(){ gl_FragColor = vec4(w3fbm((vUv - .5) * uAt.z + uAt.xy)); }`,
        { uLattice: uniforms.uLattice, uAt: { value: new T.Vector3() } },
      );
      uniforms.uCloudTex.value = c.rt.texture;
      uniforms.uCloudAt.value = new T.Vector3();
      c.stale = true;
    }
    if (c.stale || Math.abs(du - c.u) > c.slack || Math.abs(dv - c.v) > c.slack) {
      c.stale = false;
      c.u = du + c.slack * 0.9;
      c.v = dv + c.slack * 0.4;
      c.mat.uniforms.uAt.value.set(c.u + mx, c.v + mz, c.span);
      draw(c.mat, c.rt);
      W.renderer.setRenderTarget(null);
    }
    uniforms.uCloudAt.value.set(0.5 + (du - c.u - mx) / c.span, 0.5 + (dv - c.v - mz) / c.span, 0.0042 / c.span);
  }
  // Where the enemies are on the screen, for effects and post passes. enemies.js draws every figure into a small picture of its
  // own at the start of the scene's render: tex (rgb look, a > 0 on a figure) and vel (its move on the screen since the last
  // frame, in uv). on is 1 only while the game's own view is drawn. mark is added to the alpha of a figure's pixels, so the
  // composite knows them; reflections and HUD pictures draw with 0. thick: how many hits land together (set by fx.js).
  W.fig = { tex: { value: null }, vel: { value: null }, on: { value: 0 }, mark: { value: 0 }, thick: { value: 0 } };
  // A round place in the sea that the lens keeps sharp: x, z, radius (0: none).
  W.inFocus = { value: { x: 0, y: 0, z: 0 } };
  const lightCentre = [(COLS * U) / 2, 0, (ROWS * U) / 2];
  function buildLights() {
    const T = W.T;
    hemi = new T.HemisphereLight(0xa9b8ee, 0x8a86a0, 1);
    sun = new T.DirectionalLight(0xffd2a0, 3.3);
    const c = new T.Vector3(...lightCentre);
    const dir = new T.Vector3(...STYLE.light.sunDir).normalize();
    W.sunDir = dir;
    uniforms.uSunDir.value = dir;
    uniforms.uSunLit.value = new T.Color(3, 2.6, 2);
    sun.position.copy(c).addScaledVector(dir, 900);
    sun.target.position.copy(c);
    sun.castShadow = true;
    // 8192 is over three texels to a pixel when the whole island shows. Half of it is still finer than a tablet's pixels.
    sizeSun();
    Object.assign(sun.shadow.camera, {
      left: -SH.w / 2,
      right: SH.w / 2,
      top: SH.h / 2,
      bottom: -SH.h / 2,
      near: SH.near,
      far: SH.far,
    });
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.5;
    rim = new T.DirectionalLight(STYLE.light.rim, 0.7);
    rim.position.copy(c).add(new T.Vector3(500, 420, -640));
    rim.target.position.copy(c);
    W.scene.add(hemi, sun, sun.target, rim, rim.target);
    W.leanShadow(sun.shadow);
    buildSky();
  }
  // On Fast a quarter of that: the map was eleven million pixels on a tablet, twenty times the scene it is for. True when it changed.
  function sizeSun() {
    const sm = Math.min(W.gfx.small ? 2048 : W.handheld ? 4096 : 8192, W.renderer.capabilities.maxTextureSize),
      s = sun.shadow;
    if (s.mapSize.x === sm) return false;
    s.mapSize.set(sm, Math.ceil((sm * SH.h) / SH.w / 8) * 8); // square texels
    if (s.map) {
      s.map.depthTexture.dispose();
      s.map.dispose();
      s.map = null;
    }
    return true;
  }
  // three.js gives a shadow map a colour picture that nobody reads and 32 bits of depth. For a large map that is hundreds
  // of megabytes written each frame. This map has 16 bits of depth (0.02 units a step) and no colour.
  W.leanShadow = (shadow) => {
    const T = W.T,
      R = W.renderer,
      gl = R.getContext(),
      { x, y } = shadow.mapSize;
    if (!shadow.map) {
      R.shadowMap.render([{ shadow: { autoUpdate: false, needsUpdate: false } }], new T.Scene(), W.camera); // its first run replaces every map
      const rt = (shadow.map = new T.WebGLRenderTarget(x, y, { format: T.RedFormat })),
        d = (rt.depthTexture = new T.DepthTexture(x, y, T.UnsignedShortType));
      d.minFilter = d.magFilter = T.NearestFilter;
      shadow.camera.updateProjectionMatrix();
    }
    R.setRenderTarget(shadow.map);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.drawBuffers([gl.NONE]);
    const idle = R.properties.get(shadow.map.texture); // the colour picture itself: nothing holds it any more, so its memory goes back
    if (idle.__webglTexture) gl.deleteTexture(idle.__webglTexture);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    R.setRenderTarget(null);
    if (!ok) console.error('W3: shadow map without colour is not supported here');
  };
  function buildSky() {
    const T = W.T,
      dir = W.sunDir;
    // Reflections: a small gradient sky, prefiltered.
    const sky = new T.Scene(),
      geo = new T.SphereGeometry(50, 24, 16);
    sky.add(
      new T.Mesh(
        geo,
        new T.ShaderMaterial({
          side: T.BackSide,
          uniforms: { d: { value: dir } },
          vertexShader:
            'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
          fragmentShader: `varying vec3 p; uniform vec3 d; void main(){ vec3 n = normalize(p); vec3 c = mix(vec3(1., .62, .34), vec3(.2, .27, .58), smoothstep(-.02, .6, n.y)); c = mix(c, vec3(.12, .08, .05), smoothstep(.02, -.2, n.y)); c += vec3(9., 6., 3.) * pow(max(dot(n, normalize(d)), 0.), 90.); gl_FragColor = vec4(c, 1.); }`,
        }),
      ),
    );
    const pm = new T.PMREMGenerator(W.renderer);
    W.scene.environment = pm.fromScene(sky, 0.02).texture;
    W.scene.environmentIntensity = 0.35;
    pm.dispose();
    geo.dispose();
  }
  const bossOn = (game) => {
    for (const e of game.enemies) if (e.type === 'boss') return true;
    return false;
  };
  // The sun sinks a little through the three waves of a season and breathes slowly, so the light never stands still.
  function stepSun(game, time, dt) {
    const w = Math.max(0, (game.wave | 0) - 1) % 3,
      to = bossOn(game) ? 1 : Math.min(1, (w + (game.waveActive ? 0.5 : 0)) / 2.5);
    dayPhase = dayPhase < 0 ? to : dayPhase + (to - dayPhase) * (1 - Math.exp(-dt / 14));
    mood.low += ((W.moodOf(MOOD[W.season], W.season).low || 0) - mood.low) * (1 - Math.exp(-dt / 4));
    const el = ((35 - mood.low - (7 - mood.low * 0.5) * dayPhase + 1.2 * Math.sin(time / 31)) * Math.PI) / 180,
      az = Math.atan2(0.58, -0.62) + ((6 * dayPhase - 3 + 2.5 * Math.sin(time / 47)) * Math.PI) / 180;
    W.sunDir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    sun.position.set(...lightCentre).addScaledVector(W.sunDir, 900);
    sun.shadow.radius = W.gfx.soft ? frameNo % 64 : -1; // below 0: one look into the map a pixel, see getShadow
  }
  const CDL = ['winter', 'spring', 'summer', 'autumn'];
  function stepMood(game, dt) {
    const T = W.T,
      kind = W.weather,
      m = W.moodOf(MOOD[W.season], W.season),
      w = WX[kind] || WX.clear,
      k = mood ? 1 - Math.exp(-dt * 0.9) : 1,
      cdl = m.cdl || STYLE.cdl[CDL[W.season]]; // an island may have a grade of its own
    if (!mood)
      mood = {
        sun: new T.Color(m.sun),
        sky: new T.Color(m.sky),
        gnd: new T.Color(m.gnd),
        haze: new T.Color(m.haze),
        slope: new T.Color(...cdl.slope),
        offset: new T.Color(...cdl.offset),
        rim: new T.Color(STYLE.light.rim),
        low: m.low || 0,
        v: {},
        tmp: new T.Color(),
        tmp2: new T.Color(),
      };
    stepSun(game, uniforms.uTime.value, dt);
    const c = mood.tmp,
      c2 = mood.tmp2,
      boss = bossOn(game),
      B = boss ? 1 : 0;
    mood.sun.lerp(
      c
        .set(m.sun)
        .lerp(c2.set(LOW_SUN), 0.22 * dayPhase)
        .lerp(c2.set(COOL_SUN), w.cool * 0.75)
        .lerp(c2.set(BOSS.sun), B * 0.85),
      k,
    );
    mood.haze.lerp(
      c
        .set(m.haze)
        .lerp(c2.set(w.hazeCol || COOL_HAZE), w.hazeCol ? 0.9 : w.cool)
        .lerp(c2.set(BOSS.haze), B * 0.75),
      k,
    );
    mood.sky.lerp(c.set(m.sky).lerp(c2.set(BOSS.sky), B * 0.8), k);
    mood.gnd.lerp(c.set(m.gnd).lerp(c2.set(BOSS.gnd), B * 0.7), k);
    mood.rim.lerp(c.set(STYLE.light.rim).lerp(c2.set(BOSS.rim), B), k);
    mood.slope.lerp(c.setRGB(...cdl.slope).lerp(c2.setRGB(1, 0.97, 1.02), B * 0.8), k);
    mood.offset.lerp(c.setRGB(...cdl.offset), k);
    const to = {
      sunI: boss ? BOSS.sunI * Math.max(0.7, w.sun) : m.sunI * w.sun,
      fill: boss ? BOSS.fill : m.fill * w.fill,
      rimI: boss ? BOSS.rimI : 0.7,
      expo: m.expo,
      cloud: w.cloud,
      wet: w.wet,
      wind: w.wind,
      sat: w.sat * (cdl.sat * 0.5 + 0.55),
      power: cdl.power,
      hazeA: w.haze * (boss ? 0.7 : 1),
      mist: m.mist * w.mist,
      shaft: w.shaft,
      shimmer: kind === 'heat' ? 1 : 0,
      snow: W.season === 0 ? 1 : kind === 'snow' ? 0.45 : 0,
    };
    for (const n in to) mood.v[n] = mood.v[n] === undefined ? to[n] : mood.v[n] + (to[n] - mood.v[n]) * k;
    const v = mood.v,
      U2 = uniforms;
    sun.color.copy(mood.sun);
    sun.intensity = v.sunI;
    hemi.color.copy(mood.sky);
    hemi.groundColor.copy(mood.gnd);
    hemi.intensity = v.fill;
    rim.color.copy(mood.rim);
    rim.intensity = v.rimI;
    U2.uSunLit.value.copy(mood.sun).multiplyScalar(v.sunI);
    U2.uCloud.value = v.cloud;
    U2.uWet.value = v.wet;
    U2.uSnow.value = v.snow;
    U2.uWind.value = W.wind = v.wind;
  }

  // ---------- post: MSAA scene -> occlusion and bounce light -> light beams and mist -> composite -> temporal
  // anti-aliasing -> lens blur -> bloom -> grade ----------
  const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  let sceneRT,
    aoRT,
    aoRT2,
    volRT,
    softRT,
    compRT,
    histRT = [],
    photos = [],
    bloomRT = [],
    quad,
    quadCam,
    airRT,
    linRT,
    pAir,
    pLin,
    pAO,
    pBlur,
    pVol,
    pSoft,
    pComp,
    pTaa,
    pDown,
    pUp,
    pLens,
    pFinal,
    lensRT,
    moveRT,
    pShow,
    pMove,
    size = { w: 0, h: 0, pr: 1, out: 1 };
  let frameNo = 0,
    histOk = false;
  const prevView = { cx: 0, cy: 0, w: 1, h: 1 };
  // The scene is drawn smaller than the screen (W.pr pixels per CSS px) and the temporal pass rebuilds the full picture
  // (W.outPr) from the frames before: each of the JITTERS frames looks at slightly different points between the pixels.
  const JITTERS = 18,
    LENS = 4,
    BLOOM_K = 0.9, // the finest level of the glow also stands for the half-size one that is left out
    AIR = 4000; // LENS: a blur wider than this many px is drawn at half size, AIR: world units across the picture of clouds and mist, see pAir
  const jit = { x: 0, y: 0 };
  const halton = (i, b) => {
    let f = 1,
      r = 0;
    while (i > 0) {
      f /= b;
      r += f * (i % b);
      i = Math.floor(i / b);
    }
    return r;
  };
  function pass(fs, u) {
    const T = W.T;
    return new T.ShaderMaterial({
      vertexShader: QUAD_VS,
      fragmentShader: fs,
      uniforms: u,
      depthTest: false,
      depthWrite: false,
    });
  }
  function draw(mat, target) {
    quad.material = mat;
    W.renderer.setRenderTarget(target);
    W.renderer.render(quad, quadCam);
  }
  // View space for the post passes, in world units: x right, y up, z towards the camera. The camera is orthographic, so
  // a depth value is a plain distance.
  const VIEW = `varying vec2 vUv; uniform sampler2D tD; uniform vec2 uView, uTexel; uniform float uRange, uFrame; uniform mat4 uCam;
    const vec3 UPV = vec3(0., .8660254, .5);
    float ign(vec2 p){ return fract(52.9829189 * fract(dot(p + 5.588238 * uFrame, vec2(.06711056, .00583715)))); }
    vec3 vpos(vec2 uv){ return vec3((uv - .5) * uView, -texture2D(tD, uv).x * uRange); }
    vec3 world(vec3 p){ return (uCam * vec4(p.xy, p.z - 1., 1.)).xyz; }
    vec3 vnorm(vec2 uv, vec3 p){
      vec3 l = p - vpos(uv - vec2(uTexel.x, 0.)), r = vpos(uv + vec2(uTexel.x, 0.)) - p, d = p - vpos(uv - vec2(0., uTexel.y)), u = vpos(uv + vec2(0., uTexel.y)) - p;
      return normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u)); }
    // Two points belong together when they are at the same height (level ground) or the same distance (upright things).
    float same(vec3 a, vec3 b){ vec3 d = a - b; return exp(-min(abs(dot(d, UPV)), abs(d.z)) * .8); }
    vec3 safe(vec3 c){ return (c.r >= 0. && c.g >= 0. && c.b >= 0. && c.r < 1e4 && c.g < 1e4 && c.b < 1e4) ? c : vec3(-1.); }`;
  let viewU;
  function buildPost() {
    const T = W.T,
      v2 = () => ({ value: new T.Vector2() }),
      tex = () => ({ value: null }),
      num = (value) => ({ value });
    quad = new T.Mesh(new T.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const opt = { type: T.HalfFloatType, depthBuffer: false },
      rt = () => new T.WebGLRenderTarget(4, 4, opt);
    // No multisampling here: the per-frame jitter and the temporal pass smooth the edges, still and moving, for far less.
    sceneRT = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType });
    sceneRT.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType);
    airRT = new T.WebGLRenderTarget(640, 640, { ...opt, format: T.RGFormat });
    aoRT = rt();
    linRT = new T.WebGLRenderTarget(4, 4, {
      type: T.FloatType,
      format: T.RedFormat,
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
      depthBuffer: false,
    });
    aoRT2 = rt();
    volRT = rt();
    softRT = rt();
    compRT = rt();
    histRT = [rt(), rt()]; // the newest first
    // Finished pictures (graded, 10 bits a colour), the newest first, while a world picture takes several page frames: see show.
    photos = [0, 1].map(
      () =>
        new T.WebGLRenderTarget(4, 4, {
          type: 'UNSIGNED_INT_2_10_10_10_REV',
          internalFormat: 'RGB10_A2',
          depthBuffer: false,
        }),
    );
    moveRT = rt();
    lensRT = rt();
    for (let i = 0; i < 6; i++) bloomRT.push(rt());
    viewU = {
      tD: { value: sceneRT.depthTexture },
      uView: v2(),
      uTexel: v2(),
      uRange: num(1),
      uFrame: num(0),
      uCam: { value: new T.Matrix4() },
    };

    // Horizon-based occlusion (GTAO) at half size. The same steps along the horizon also collect the light that nearby
    // surfaces throw back, so grass tints a tower's foot green and fire paints the stones. rgb bounce light, a openness.
    pAO = pass(
      `${VIEW} uniform sampler2D tS; uniform highp sampler2D tL; uniform float uR; // tL: the packed depth, see pLin
      vec3 far(vec2 uv){ return vec3((uv - .5) * uView, -texture2D(tL, uv).x * uRange); }
      void main(){
        vec3 p = vpos(vUv), n = vnorm(vUv, p), gi = vec3(0.); float vis = 0., j = ign(gl_FragCoord.xy), j2 = fract(j * 7.77 + .37);
        n = normalize(mix(n, UPV, .25));
        for (int s = 0; s < 2; s++) {
          float phi = (float(s) + j) * 1.5707963; vec2 d = vec2(cos(phi), sin(phi)); vec3 D = vec3(d, 0.), ax = vec3(-d.y, d.x, 0.);
          vec3 np = n - ax * dot(n, ax); float nl = max(length(np), 1e-4), gam = atan(dot(np, D), np.z);
          vec2 cs = vec2(sin(gam), -sin(gam)); cs = min(cs, 0.) - .02; vec2 hor = vec2(-1.);
          for (int k = 0; k < 5; k++) {
            float f = (float(k) + j2) / 5.; f = f * f * uR + .6;
            for (int e = 0; e < 2; e++) {
              vec2 uv = vUv + d * (e == 0 ? 1. : -1.) * f / uView; vec3 q = far(uv) - p; q -= UPV * clamp(dot(q, UPV), 0., 4.2); float L = length(q); vec3 dir = q / max(L, 1e-3);
              float c = mix(-1., dir.z, clamp(1.6 - 1.6 * L / uR, 0., 1.)), h = e == 0 ? hor.x : hor.y;
              if (c > h) { vec3 col = safe(texture2D(tS, uv).rgb); if (col.r >= 0.) gi += min(col, vec3(4.)) * max(dot(n, dir), 0.) * min(c - h, 1.); if (e == 0) hor.x = mix(h, c, .9); else hor.y = mix(h, c, .9); }
            } }
          float h1 = gam + max(-acos(clamp(hor.y, -1., 1.)) - gam, -1.5707963), h2 = gam + min(acos(clamp(hor.x, -1., 1.)) - gam, 1.5707963);
          vis += nl * .25 * ((-cos(2. * h1 - gam) + cos(gam) + 2. * h1 * sin(gam)) + (-cos(2. * h2 - gam) + cos(gam) + 2. * h2 * sin(gam)));
        }
        gl_FragColor = vec4(gi / 2., clamp(vis / 2., 0., 1.)); }`,
      { ...viewU, tS: tex(), tL: { value: linRT.texture }, uR: num(24) },
    );
    // The depth at the pixels of the half-size picture, packed tight: the occlusion, the blur and the composite read it many times.
    pLin = pass(
      'varying vec2 vUv; uniform highp sampler2D tD; void main(){ gl_FragColor = vec4(texture2D(tD, vUv).x); }',
      { tD: viewU.tD },
    );
    pBlur = pass(
      `${VIEW} uniform sampler2D tA; uniform vec2 uDir;
      void main(){ vec3 p = vpos(vUv); vec4 s = texture2D(tA, vUv); float w = 1.;
        for (int i = -4; i <= 4; i++) { if (i == 0) continue; vec2 uv = vUv + uDir * float(i); float k = same(p, vpos(uv)) * exp(-float(i * i) * .09); s += texture2D(tA, uv) * k; w += k; }
        gl_FragColor = s / w; }`,
      { ...viewU, tD: { value: linRT.texture }, tA: tex(), uDir: v2() },
    );

    // Light beams and mist: walks from the surface towards the eye and asks the shadow map and the clouds how much sun
    // reaches the air there. Quarter size. rgb light added, a how much of the scene shows through.
    // What depends on the ground position alone is drawn into a small picture first: r gaps in the clouds, g sea mist.
    pAir = pass(
      `${W.GLSL} varying vec2 vUv; void main(){ vec2 g = (vUv - .5) * ${AIR}. + vec2(${((COLS / 2) * U).toFixed(2)}, ${((ROWS / 2) * U).toFixed(2)});
      float cl = smoothstep(.42, .8, w3noise(g * .0105 + vec2(uTime * .03, uTime * .012)) * .75 + w3noise(g * .031 - uTime * .02) * .25) * w3cloud(g);
      gl_FragColor = vec4(cl, smoothstep(-.6, 1.4, w3island(g / ${U.toFixed(4)})) * smoothstep(.42, .72, w3fbm(g * .007 + vec2(uTime * .035, -uTime * .015))), 0., 1.); }`,
      uniforms,
    );
    pVol = pass(
      `${VIEW} ${W.GLSL} uniform sampler2D tSh, tAir; uniform mat4 uShM; uniform vec3 uSunDir, uSunCol, uHaze; uniform float uShaft, uMist;
      void main(){
        vec3 v = normalize(uCam[2].xyz), P = world(vpos(vUv)); float top = 96., len = max(0., (top - P.y) / v.y), dt = len / 18., j = ign(gl_FragCoord.xy), tr = 1.; vec3 L = vec3(0.);
        float sea = smoothstep(0., 3., w3island(P.xz / ${U.toFixed(4)})); vec2 mid = vec2(${((COLS / 2) * U).toFixed(2)}, ${((ROWS / 2) * U).toFixed(2)});
        for (int i = 0; i < 18; i++) {
          vec3 q = P + v * (float(i) + j) * dt; vec4 s = uShM * vec4(q, 1.); float lit = 1.;
          if (s.x > 0. && s.x < 1. && s.y > 0. && s.y < 1. && s.z < 1.) lit = step(s.z - .001, texture2D(tSh, s.xy).r);
          float cl = textureLod(tAir, (q.xz - uSunDir.xz / uSunDir.y * q.y - mid) / ${AIR}. + .5, 0.).r;
          float h = max(q.y, 0.), air = exp(-h * .022) * uShaft * .00036 * smoothstep(-8., 4., q.y) * mix(.32, .55, sea);
          float low = q.y > -4. ? 0. : smoothstep(-4., -26., q.y) * uMist * .0016 * textureLod(tAir, (q.xz - mid) / ${AIR}. + .5, 0.).g;
          L += (uSunCol * lit * cl * (air + low * .1) + uHaze * low * .55) * tr * dt; tr *= exp(-low * dt);
        }
        gl_FragColor = vec4(L, tr); }`,
      {
        ...viewU,
        ...uniforms,
        tSh: tex(),
        tAir: { value: airRT.texture },
        uShM: { value: new T.Matrix4() },
        uSunCol: { value: new T.Color() },
        uHaze: { value: new T.Color() },
        uShaft: num(1),
        uMist: num(0),
      },
    );

    // The walk's grain goes under a box four texels wide. Read halfway between its neighbours, this picture gives the same
    // result at every full-size pixel as adding up the box there.
    pSoft = pass(
      'varying vec2 vUv; uniform sampler2D tS; uniform vec2 uPx; void main(){ vec2 a = vUv - 1.5 * uPx, b = vUv + .5 * uPx; gl_FragColor = (texture2D(tS, a) + texture2D(tS, vec2(b.x, a.y)) + texture2D(tS, vec2(a.x, b.y)) + texture2D(tS, b)) * .25; }',
      { tS: { value: volRT.texture }, uPx: v2() },
    );

    // Composite: contact shadows, occlusion, bounce light, local lights, beams. Alpha carries the lens blur amount, -1 on an enemy.
    const vec4s = (n) => ({ value: Array.from({ length: n }, () => new T.Vector4()) });
    pComp = pass(
      `${VIEW} ${W.GLSL} uniform sampler2D tS, tA, tV; uniform highp sampler2D tL; uniform vec2 uAPx, uVPx; uniform vec3 uSunV, uAmb, uHaze; uniform float uHazeA, uAO, uGI, uFogL, uCon; uniform vec4 uL[${MAX_LIGHTS}], uLC[${MAX_LIGHTS}]; uniform highp sampler2D uLMap; uniform sampler2D uFig; uniform float uFigs, uThick; uniform vec3 uClear;
      void main(){
        vec4 t = texture2D(tS, vUv); vec3 c = safe(t.rgb);
        if (c.r < 0.) { float n = 0.; c = vec3(0.); for (int i = 0; i < 4; i++) { vec2 o = i == 0 ? vec2(1., 0.) : i == 1 ? vec2(-1., 0.) : i == 2 ? vec2(0., 1.) : vec2(0., -1.); vec3 q = safe(texture2D(tS, vUv + o * uTexel * 2.).rgb); if (q.r >= 0.) { c += q; n += 1.; } } c /= max(n, 1.); t.a = 1.; }
        c = min(c, vec3(40.)); float t0 = t.a, fig = step(1.5, t0); t.a -= 2. * fig;      // an enemy's own pixel, see W.fig;
        if (uFigs > .5 && texelFetch(uFig, ivec2(gl_FragCoord.xy), 0).a > .1) fig = 1.;       // or its silhouette on what hides it
        float lum = dot(c, vec3(.3, .59, .11)), f = clamp((1. - t.a) / .9, 0., 1.);
        vec3 p = vpos(vUv), n = vnorm(vUv, p), wp = world(p);
        // Occlusion and bounce light, brought to full size without crossing edges.
        vec4 a = vec4(0.); float aw = 1e-4;
        for (int i = 0; i < 4; i++) { vec2 uv = (floor(vUv / uAPx - .5) + vec2(float(i & 1), float(i >> 1)) + .5) * uAPx; float k = same(p, vec3((uv - .5) * uView, -texture2D(tL, uv).x * uRange)) + .002; a += texture2D(tA, uv) * k; aw += k; }
        a /= aw;
        // Contact shadow: a short walk towards the sun through the depth image.
        float con = 1.;
        if (f > .08 && uCon > 0.) { float j = ign(gl_FragCoord.xy + 3.); vec3 s = p + n * .25;
          for (int i = 0; i < 14; i++) { float d = (float(i) + j) / 14.; d = .25 + 9. * d * d; vec3 q = s + uSunV * d; float z = -texture2D(tD, q.xy / uView + .5).x * uRange - q.z; if (z > .8 + d * .1 && z < 6.) { con = smoothstep(3., 9., d); break; } } con = mix(1., con, uCon); }
        vec3 alb = c * (1. - f) / uAmb;
        // A figure is lit from within a little, so this guess comes out too bright. Capped channel by channel it would turn
        // white and every light would bleach it; capped by its strongest channel it keeps the body's hue.
        if (fig > .5) { alb = alb * alb / max(lum * (1. - f) / dot(uAmb, vec3(.3, .59, .11)), .05); alb *= .7 / max(.7, max(alb.r, max(alb.g, alb.b))); }
        alb = clamp(alb, 0., .85);
        float o = mix(1., pow(a.a, 1.25), uAO); o = mix(o, 1., smoothstep(1.1, 2.6, lum));
        vec3 bent = mix(vec3(.30, .27, .50), vec3(1.), o);                       // cool violet in the creases
        bent = max(bent, vec3(o) * (1. + alb * .35 * (1. - o)));                 // light colours lose less, as light bounces on
        vec3 amb = c * (1. - f) * min(bent, vec3(1.)), dir = c * f * mix(vec3(.42, .38, .5), vec3(1.), con) * mix(1., o, .35), own = amb + dir;
        c = own + alb * a.rgb * uGI;
        // Local lights. All of them share one budget per pixel: the sum is what gets compressed, by its brightest channel,
        // so one light looks as rich as ever and twenty on one spot keep their hue and never bleach what stands there.
        vec3 nl = normalize(mix(n, UPV, .4)), Ls = vec3(0.), Hs = vec3(0.); float H1 = 0.;
        // uLMap: which lights reach this part of the screen, one bit each (see lightMap).
        vec3 lm = texelFetch(uLMap, min(ivec2(vUv * vec2(${LIGHT_W}., ${LIGHT_H}.)), ivec2(${LIGHT_W - 1}, ${LIGHT_H - 1})), 0).rgb * 255. + .5; int bits = int(lm.r) | int(lm.g) << 8 | int(lm.b) << 16;
        for (int i = 0; i < ${MAX_LIGHTS}; i++) { if (bits >> i == 0) break; if ((bits >> i & 1) == 0) continue;
          vec3 d = uL[i].xyz - p; float r2 = dot(d, d), R = uL[i].w; vec2 h = d.xy; if (dot(h, h) > R * R * 1.2) continue;
          if (r2 < R * R) { float r = sqrt(r2), x = r / R; x *= x; float win = 1. - x * x; vec3 e = uLC[i].rgb * (max(dot(nl, d / r) * .75 + .25, 0.) * win * win * pow(max(r, 30.), -1.6) * .318 * mix(.4, 1., o)); Ls += e; }
          vec3 g = uLC[i].rgb * uFogL * exp(-length(h) / (R * .16)) * .0011 * smoothstep(-16., 44., d.z); Hs += g; H1 = max(H1, max(g.r, max(g.g, g.b))); // only the lit air in front of the surface: a body beside the light stays clear
        }
        c += alb * Ls / (1. + 1.1 * max(Ls.r, max(Ls.g, Ls.b)));
        { float m = max(Hs.r, max(Hs.g, Hs.b)), x = m - H1; c += Hs / max(m, 1e-4) * (H1 + x / (1. + 5. * x)) * (1. - .65 * fig); } // the strongest glow in full, the rest share a little on top
        // In a thick fight a figure takes less of all this light and keeps a deeper colour: what stands there matters more than
        // what lights it.
        if (fig * uThick > .01) { c = own + (c - own) * (1. - .65 * uThick); c = max(mix(vec3(dot(c, vec3(.3, .59, .11))), c, 1. + .24 * uThick), 0.) * (1. - .14 * uThick); }
        // The King's darkness: it spares the foes, whatever shines by itself, and a ring round each black stone.
        if (uShade.w > 0.) {
          float q = distance(wp.xz, uShade.xy) + (w3noise(wp.xz * .021 + uTime * .3) - .5) * 70. + (w3noise(wp.xz * .07 - uTime * .4) - .5) * 26., lamp = 0.;
          for (int i = 0; i < 3; i++) lamp = max(lamp, uSpots[i].z * smoothstep(66., 34., distance(wp.xz, uSpots[i].xy)));
          float k = smoothstep(uShade.z + 14., uShade.z - 26., q) * smoothstep(uShade.w - 60., uShade.w + 90., q), rim = exp(-pow((q - uShade.z) / 15., 2.)) * step(uShade.z, 1190.);
          c = mix(c, c * vec3(.16, .13, .25) + vec3(.004, .002, .012), k * (1. - lamp) * (1. - .8 * fig) * (1. - .8 * smoothstep(.8, 2.4, lum))) + vec3(.30, .10, .95) * rim * .55 * (1. - fig); }
        vec4 vol = texture2D(tV, vUv + .5 * uVPx);                              // smoothed by pSoft
        c = c * vol.a + vol.rgb;
        // Haze gathers over the sea and towards the top of the frame, and stays thin over the board.
        float sd = w3island(wp.xz / ${U.toFixed(4)}); c = mix(c, uHaze, clamp(uHazeA * (.7 + 1.1 * smoothstep(-.3, .5, vUv.y - .5)) * mix(.1, 1.35, smoothstep(-3.5, 3., sd)), 0., .8));
        // The island stays sharp; the sea, far from the coast, falls out of focus like a photographed miniature.
        float coc = smoothstep(1.5, 9., sd); if (uClear.z > 0.) coc *= smoothstep(uClear.z, uClear.z * 1.5, distance(wp.xz, uClear.xy)); // the home village stays sharp too
        gl_FragColor = vec4(c, t0 > 1.5 ? -1. : coc); }`,
      {
        ...viewU,
        ...uniforms,
        tS: tex(),
        tA: tex(),
        tV: tex(),
        tL: { value: linRT.texture },
        uAPx: v2(),
        uVPx: v2(),
        uSunV: { value: new T.Vector3() },
        uAmb: { value: new T.Vector3() },
        uHaze: { value: new T.Color() },
        uHazeA: num(0),
        uAO: num(1),
        uCon: num(1),
        uGI: num(0.4),
        uFogL: num(0),
        uFig: W.fig.tex,
        uFigs: num(0),
        uThick: num(0),
        uL: vec4s(MAX_LIGHTS),
        uLC: vec4s(MAX_LIGHTS),
        uLMap: { value: null },
        uClear: W.inFocus,
      },
    );

    // Temporal upscaling. Each frame's pixels are samples at slightly different places (uJit); a full-size pixel takes the
    // samples that fell close to it and adds them to what it already knows. The camera is orthographic, so panning and zooming
    // move every pixel by the same rule and the old image can be fetched exactly; old colours outside the range of the new
    // neighbourhood are pulled in, so nothing ghosts.
    // Enemies move by themselves: W.fig.vel says how far each of their pixels came since the last frame. The ink line round a
    // body, and the pixel beside it, are not in that picture and take the move of the nearest body pixel.
    pTaa = pass(
      `varying vec2 vUv; uniform sampler2D tC, tH; uniform vec2 uIn, uTexel, uJit; uniform vec4 uRe; uniform float uKeep, uFigs, uReach, uNarrow, uGain, uBox; uniform vec3 uMoved; uniform highp sampler2D uFig, uVel;
      vec3 enc(vec3 c){ c /= 1. + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(.25, .5, .25)), c.r - c.b, c.g - .5 * (c.r + c.b)); }
      vec3 dec(vec3 y){ float t = y.x - y.z * .5; vec3 c = vec3(t + y.y * .5, y.x + y.z * .5, t - y.y * .5); c = max(c, 0.); return c / max(1. - max(c.r, max(c.g, c.b)), .012); }
      vec3 hist(vec2 uv){ vec2 sz = 1. / uTexel, q = uv * sz, t1 = floor(q - .5) + .5, f = q - t1;
        vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2;
        vec2 a = (t1 - 1.) * uTexel, b = (t1 + w2 / w12) * uTexel, d = (t1 + 2.) * uTexel;
        vec4 s = vec4(enc(texture2D(tH, vec2(b.x, a.y)).rgb), 1.) * w12.x * w0.y + vec4(enc(texture2D(tH, vec2(a.x, b.y)).rgb), 1.) * w0.x * w12.y + vec4(enc(texture2D(tH, b).rgb), 1.) * w12.x * w12.y
          + vec4(enc(texture2D(tH, vec2(d.x, b.y)).rgb), 1.) * w3.x * w12.y + vec4(enc(texture2D(tH, vec2(b.x, d.y)).rgb), 1.) * w12.x * w3.y;
        return s.rgb / s.a; }
      void main(){
        vec2 p = vUv * uIn - uJit, f = fract(p) - .5; ivec2 at = ivec2(p), hi = ivec2(uIn) - 1;     // at: the sample nearest to this pixel, f: how far we are from it
        vec3 m = vec3(0.), m2 = m, near = m, soft = m; float body = 1., wn = 0., ws = 0., coc = 0.;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec4 qs = texelFetch(tC, clamp(at + ivec2(x, y), ivec2(0), hi), 0); vec3 q = enc(qs.rgb); vec2 d = vec2(float(x), float(y)) - f; float r = dot(d, d), a = exp(-r * uNarrow), b = exp(-r * 2.2);
          if (x == 0 && y == 0) coc = qs.a;
          body = min(body, qs.a); m += q; m2 += q * q; near += q * a; wn += a; soft += q * b; ws += b; }
        m /= 9.; near /= wn; soft /= ws; vec3 sd = sqrt(max(m2 / 9. - m * m, 0.)) + .0005;
        vec2 mv = vec2(0.);
        if (uFigs > .5) { float on = texelFetch(uFig, at, 0).a;
          if (on > .1 || (on > 0. && body < -.5)) mv = texelFetch(uVel, at, 0).xy;
          else if (body < -.5) for (int i = 0; i < 24; i++) { float g = float(i) * .785398 + float(i / 8) * .39; ivec2 q = at + ivec2(round(vec2(cos(g), sin(g)) * uReach * float(i / 8 + 1) / 3.)); if (texelFetch(uFig, q, 0).a > 0.) { mv = texelFetch(uVel, q, 0).xy; break; } } }
        vec2 uv = (vUv - mv - .5) * uRe.xy + .5 + uRe.zw; float k = uKeep; if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) k = 0.;
        // Rain, snow, ribbons and sparks have no motion of their own to follow and are too thin for the clamp below. They show in
        // the average over a few pixels, which the jitter hardly moves: where that left the past, this frame counts for more.
        vec2 o1 = uRe.xy / uIn; vec3 was = (enc(texture2D(tH, uv + o1 * .8).rgb) + enc(texture2D(tH, uv - o1 * .8).rgb) + enc(texture2D(tH, uv + vec2(o1.x, -o1.y) * .8).rgb) + enc(texture2D(tH, uv + vec2(-o1.x, o1.y) * .8).rgb)) * .25;
        vec3 dm = abs(m - was); float moved = smoothstep(uMoved.x, uMoved.y, max(dm.x, max(dm.y, dm.z) * .7) / (max(sd.x, max(sd.y, sd.z) * .7) + .012));
        sd *= mix(uBox, 1., moved);
        vec3 h = hist(uv), d = h - m, e = abs(d) / sd; float o = max(e.x, max(e.y, e.z)); if (o > 1.) h = m + d / o;
        // A sample far from this pixel says little about it and weighs little. Where the past does not fit, or there is none,
        // the picture is filled from this frame alone, a touch softer.
        float lost = clamp((o - 1.) * .4, 0., 1.), w = min(wn, 1.) * (1. - k) / max(k, .001) * uGain, a = k > 0. ? w / (1. + w) : 1.;
        float fresh = max(1. - step(.001, k), max(lost, moved)); vec3 c = mix(near, soft, fresh); a = max(a, k > 0. ? max(.18 * lost, uMoved.z * moved) : 1.);
        if (body < -.5) c = mix(c, m, .55 * clamp((o - 1.) * 1.5, 0., 1.) * smoothstep(.15, .8, length(mv * uIn)));
        gl_FragColor = vec4(dec(mix(h, c, a)), max(coc, 0.)); }`,
      {
        uFig: W.fig.tex,
        uVel: W.fig.vel,
        uFigs: num(0),
        uReach: num(3),
        tC: tex(),
        tH: tex(),
        uIn: v2(),
        uJit: v2(),
        uNarrow: num(12),
        uGain: num(3),
        uBox: num(2),
        uMoved: { value: new T.Vector3(0.24, 0.62, 0.48) },
        uTexel: v2(),
        uRe: { value: new T.Vector4(1, 1, 0, 0) },
        uKeep: num(0),
      },
    );

    // Bloom: 13-tap downsample (the first level keeps only bright light, with a soft knee, and tames fireflies), then tent upsamples.
    pDown = pass(
      `varying vec2 vUv; uniform sampler2D tS; uniform vec2 uPx; uniform float uFirst;
      vec3 s(float x, float y){ vec3 c = texture2D(tS, vUv + vec2(x, y) * uPx).rgb; return uFirst > .5 ? c / (1. + .15 * max(c.r, max(c.g, c.b))) : c; }
      void main(){ vec3 c = s(0.,0.)*.125 + (s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.))*.125 + (s(-2.,0.)+s(2.,0.)+s(0.,-2.)+s(0.,2.))*.0625 + (s(-2.,-2.)+s(2.,-2.)+s(-2.,2.)+s(2.,2.))*.03125;
        if (uFirst > .5) { float l = max(c.r, max(c.g, c.b)); float k = clamp(l - .75, 0., .7); c *= max(k * k / 1.4, l - 1.1) / max(l, 1e-4); }
        gl_FragColor = vec4(max(c, 0.), 1.); }`,
      { tS: tex(), uPx: v2(), uFirst: num(0) },
    );
    pUp = pass(
      `varying vec2 vUv; uniform sampler2D tS; uniform vec2 uPx; uniform vec3 uK;
      vec3 s(float x, float y){ return texture2D(tS, vUv + vec2(x, y) * uPx).rgb; }
      void main(){ gl_FragColor = vec4((s(0.,0.)*4. + (s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))*2. + s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.)) / 16. * uK, 1.); }`,
      { tS: tex(), uPx: v2(), uK: { value: new T.Vector3(1, 1, 1) } },
    );
    pUp.blending = T.AdditiveBlending;
    pUp.transparent = true;

    // Lens and film in one pass. Hot air bends the image; then either a round lens blur where alpha asks for it (bright
    // points open into discs, and a sharp thing never smears into the blur beside it) or sharpening. Then the grade.
    // Far out the blur is wide and nothing sharp is left, so there it is worked out at half size (pLens) and only laid in.
    const DISC = `vec3 disc(vec3 s, vec2 uv, float r, vec2 sh){ vec3 n = vec3(1.); float N = clamp(r * r * .8, 7., 55.); // as many samples as the disc needs, 55 for the widest
      vec2 e = vec2(1., 0.); const mat2 turn = mat2(-.7373688, .6754903, -.6754903, -.7373688); // the golden angle
      for (int i = 1; i < 56; i++) { float f = float(i); if (f > N) break; float rr = sqrt(f / N) * r; e = turn * e; vec2 o = e * rr; vec4 p = texture2D(tS, uv + o * uPx); p.rgb = min(p.rgb, vec3(12.));
        vec3 k = clamp(min(vec3(p.a * uMax - rr), r - vec3(length(o - sh), rr, length(o + sh))) + 1.5, 0., 1.) * (1. + 1.6 * smoothstep(.7, 3., max(p.r, max(p.g, p.b)))); s += p.rgb * k; n += k; }
      return s / n; }
      vec2 fringe(vec2 q, float fr){ return q * (fr > .05 ? fr * 1.4 : 0.); }`;
    pLens = pass(
      `varying vec2 vUv; uniform sampler2D tS; uniform vec2 uPx; uniform float uMax, uPr; ${DISC}
      void main(){ vec4 t = texture2D(tS, vUv); float r = t.a * uMax; vec2 q = vUv - .5; if (r < ${LENS - 1}.) { gl_FragColor = vec4(t.rgb, 1.); return; }
        gl_FragColor = vec4(disc(t.rgb, vUv, r, fringe(q, smoothstep(.16, .5, dot(q, q)) * 1.6 * uPr)), 1.); }`,
      { tS: tex(), uPx: v2(), uMax: num(6), uPr: num(1) },
    );
    // Reads a picture between its pixels through a sharp filter (Catmull-Rom); a plain one would blur everything that moves.
    const SHARP = `vec4 sharp(sampler2D t, vec2 uv){ vec2 q = uv / uTexel, c = floor(q - .5) + .5, f = q - c; vec4 mid = texture2D(t, uv);
        if (max(min(f.x, 1. - f.x), min(f.y, 1. - f.y)) < .02) return mid;
        vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2;
        vec2 a = (c - 1.) * uTexel, b = (c + w2 / w) * uTexel, d = (c + 2.) * uTexel; float k0 = w.x * w0.y, k1 = w0.x * w.y, k2 = w.x * w.y, k3 = w3.x * w.y, k4 = w.x * w3.y;
        vec3 p0 = texture2D(t, vec2(b.x, a.y)).rgb, p1 = texture2D(t, vec2(a.x, b.y)).rgb, p2 = texture2D(t, b).rgb, p3 = texture2D(t, vec2(d.x, b.y)).rgb, p4 = texture2D(t, vec2(b.x, d.y)).rgb;
        vec3 r = (p0 * k0 + p1 * k1 + p2 * k2 + p3 * k3 + p4 * k4) / (k0 + k1 + k2 + k3 + k4);
        return vec4(clamp(r, min(min(p0, p1), min(p2, min(p3, p4))), max(max(p0, p1), max(p2, max(p3, p4)))), mid.a); } // no rings round bright points`;
    const GRAIN =
        'float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
      FILM =
        'c *= 1. - uVig * smoothstep(.12, .62, dot(q, q)); c += (h(gl_FragCoord.xy + fract(uTime) * 91.7) - .5) * .012;';
    pFinal = pass(
      `varying vec2 vUv; uniform sampler2D tS, tB, tL; uniform vec2 uPx, uView; uniform float uMax, uShimmer; uniform vec4 uH[8]; uniform float uHK[8]; uniform int uHN; uniform float uBloom, uExpo, uTime, uSat, uPulse, uVig, uPr, uGlow, uSharp;
      uniform vec3 uSlope, uOffset, uSunCol; uniform float uPower, uThick; uniform sampler2D uFig; uniform float uFilm; ${DISC}
      ${GRAIN}
      float curve(float x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      // Film curve per channel, mixed with one that keeps the hue, so fire stays orange and magic stays violet when bright.
      vec3 tone(vec3 x){ vec3 a = vec3(curve(x.r), curve(x.g), curve(x.b)); float m = max(x.r, max(x.g, x.b)); vec3 b = x / max(m, 1e-4) * curve(m); return mix(a, b, .24); }
      float hs(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1., 0.)), f.x), mix(hs(i + vec2(0., 1.)), hs(i + vec2(1.)), f.x), f.y) - .5; }
      void main(){
        vec2 q = vUv - .5, uv = vUv, wo = q * uView, off = vec2(0.);
        for (int i = 0; i < 8; i++) { if (i >= uHN) break; vec2 d = (wo - uH[i].xy) / uH[i].z; d.y = d.y > 0. ? d.y * .55 : d.y * 1.4; float k = smoothstep(1., .15, length(d)) * uHK[i];
          if (k > 0.) { vec2 p = wo * .12 + vec2(0., -uTime * 4.) + uH[i].w; off += vec2(ns(p), ns(p + 31.) * .7) * k * 2.6; } }
        if (uShimmer > .01) { vec2 p = wo * vec2(.07, .13) + vec2(0., -uTime * 2.4); off += vec2(ns(p), 0.) * uShimmer * 1.1; }
        uv += off / uView; vec4 t = texture2D(tS, uv); vec3 c = t.rgb; float r = t.a * uMax;
        // A breath of colour fringing in the outer corners only: red and blue are shifted apart, in pixels.
        float fr = smoothstep(.16, .5, dot(q, q)) * 1.6 * uPr; vec2 sh = fringe(q, fr);
        if (r > .6) { float far = smoothstep(${LENS}., ${LENS + 1.5}, r); if (far < 1.) c = disc(c, uv, r, sh); if (far > 0.) c = mix(c, texture2D(tL, uv).rgb, far); }
        else if (fr > .05) { c.r = mix(c.r, texture2D(tS, uv + sh * uPx).r, .8); c.b = mix(c.b, texture2D(tS, uv - sh * uPx).b, .8); }
        // Sharpen by the local contrast, never past the neighbours' range. What the lens blurs has none left.
        float crisp = uSharp * smoothstep(3., .6, r);
        if (crisp > 0.) {
          vec3 a = texture2D(tS, uv + vec2(uPx.x, 0.)).rgb, b = texture2D(tS, uv - vec2(uPx.x, 0.)).rgb, d = texture2D(tS, uv + vec2(0., uPx.y)).rgb, e = texture2D(tS, uv - vec2(0., uPx.y)).rgb, m = t.rgb;
          vec3 lo = min(m, min(min(a, b), min(d, e))), hi = max(m, max(max(a, b), max(d, e)));
          c += clamp((m - (a + b + d + e) * .25) * crisp, (lo - m) * .6, (hi - m) * .6); }
        c += texture2D(tB, vUv).rgb * uBloom * (uThick > .01 && texelFetch(uFig, ivec2(vUv * vec2(textureSize(uFig, 0))), 0).a > 0. ? 1. - .7 * uThick : 1.); // in a thick fight the glow stays round the bodies, not on them
        vec2 sp = vec2(vUv.x + .08, 1.12 - vUv.y); c += uSunCol * uGlow * exp(-length(sp) * 3.);
        c *= uExpo * (1. + uPulse); c = tone(c);
        c = pow(c, vec3(1. / 2.2));
        c = pow(max(c * uSlope + uOffset, 0.), vec3(uPower)); c = mix(c, c * c * (3. - 2. * c), .34);
        float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, uSat);
        c = mix(c, c * mix(vec3(.93, .95, 1.09), vec3(1.05, 1.01, .94), smoothstep(.15, .8, l)), .8);
        if (uFilm > .5) { ${FILM} }
        gl_FragColor = vec4(c, 1.); }`,
      {
        tS: tex(),
        tB: tex(),
        tL: { value: lensRT.texture },
        uPx: v2(),
        uView: viewU.uView,
        uMax: num(6),
        uShimmer: num(0),
        uH: vec4s(8),
        uHK: { value: new Array(8).fill(0) },
        uHN: num(0),
        uBloom: num(0.3),
        uExpo: num(1),
        uTime: uniforms.uTime,
        uSat: num(1),
        uPulse: num(0),
        uVig: num(0.42),
        uPr: num(1),
        uGlow: num(0),
        uSharp: num(0.55),
        uSlope: { value: new T.Color(1, 1, 1) },
        uOffset: { value: new T.Color() },
        uSunCol: { value: new T.Color() },
        uPower: num(1),
        uFig: W.fig.tex,
        uThick: num(0),
        uFilm: num(1), // 0: a photo, which gets vignette and grain when it is shown
      },
    );
    // Pictures in between, see "a world picture over several page frames". pMove: how far the enemies near each spot moved,
    // spread a little past their outlines. pShow: the last two photos, each moved to the moment and the camera of now.
    pMove = pass(
      `varying vec2 vUv; uniform highp sampler2D uFig, uVel; uniform vec2 uStep; uniform float uFigs;
      void main(){ vec2 best = vec2(0.); float far = 9.; if (uFigs > .5) { ivec2 sz = textureSize(uFig, 0), at = ivec2(vUv * vec2(sz));
          for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { ivec2 q = clamp(at + ivec2(round(vec2(float(x), float(y)) * uStep)), ivec2(0), sz - 1); float d = float(x * x + y * y);
            if (d < far && texelFetch(uFig, q, 0).a > 0.) { far = d; best = texelFetch(uVel, q, 0).xy; } } }
        gl_FragColor = vec4(best, 0., 1.); }`,
      { uFig: W.fig.tex, uVel: W.fig.vel, uStep: v2(), uFigs: num(0) },
    );
    // Enemies come from the newest picture alone, moved along: two blended ones would show their legs twice. Where a picture is
    // read between its pixels it goes through a sharp filter.
    pShow = pass(
      `varying vec2 vUv; uniform sampler2D tA, tB, tM; uniform vec4 uReA, uReB; uniform float uT, uVig, uTime; uniform vec2 uTexel;
      ${SHARP}
      ${GRAIN}
      void main(){ vec2 a = (vUv - .5) * uReA.xy + .5 + uReA.zw, b = (vUv - .5) * uReB.xy + .5 + uReB.zw, v = texture2D(tM, b).xy, q = vUv - .5;
        b = 1. - abs(1. - abs(b)); // a view that has just grown past the picture: its edge is mirrored, not drawn out in stripes
        vec3 c = sharp(tB, b + v * (1. - uT)).rgb; float in0 = step(0., min(min(a.x, a.y), min(1. - a.x, 1. - a.y))), still = step(dot(v, v), 1e-12);
        if ((1. - uT) * in0 * still > 0.) c = mix(c, sharp(tA, a).rgb, 1. - uT);
        ${FILM}
        gl_FragColor = vec4(c, 1.); }`,
      {
        tA: tex(),
        tB: tex(),
        tM: { value: moveRT.texture },
        uReA: { value: new T.Vector4(1, 1, 0, 0) },
        uReB: { value: new T.Vector4(1, 1, 0, 0) },
        uT: num(1),
        uTexel: v2(),
        uVig: pFinal.uniforms.uVig,
        uTime: uniforms.uTime,
      },
    );
    W.post = {
      ao: pAO.uniforms,
      vol: pVol.uniforms,
      comp: pComp.uniforms,
      taa: pTaa.uniforms,
      dof: pFinal.uniforms,
      final: pFinal.uniforms,
    }; // for tuning in the console
  }
  // out: device pixels per CSS px of the finished picture, pr: of the scene. A new pr keeps the picture built up so far.
  function resize(w, h, pr, out) {
    if (w === size.w && h === size.h && pr === size.pr && out === size.out) return;
    const px = (v, r) => Math.max(8, Math.round(v * r)),
      pw = px(w, pr),
      ph = px(h, pr);
    if (w !== size.w || h !== size.h || out !== size.out) {
      histOk = false;
      W.renderer.setPixelRatio(out);
      W.renderer.setSize(w, h, false);
      const ow = px(w, out),
        oh = px(h, out),
        part = (r, n) => r.setSize(Math.max(2, Math.ceil(ow / n)), Math.max(2, Math.ceil(oh / n)));
      for (const r of [...histRT, ...photos]) r.setSize(ow, oh);
      photos[0].of = photos[1].of = null;
      for (const r of [aoRT, aoRT2, linRT]) part(r, 2.4);
      part(volRT, 5);
      part(softRT, 5);
      part(lensRT, 2);
      part(moveRT, 4);
      bloomRT.forEach((r, i) => part(r, 4 << i)); // from a quarter size on; the half-size level cost more than all others together
    }
    size = { w, h, pr, out };
    sceneRT.setSize(pw, ph);
    compRT.setSize(pw, ph);
  }
  // Marks in a small picture which lights each part of the screen needs, by the same reach as in pComp.
  function lightMap(c, n, view) {
    const T = W.T;
    let t = c.uLMap.value;
    if (!t) {
      t = c.uLMap.value = new T.DataTexture(new Uint8Array(LIGHT_W * LIGHT_H * 4), LIGHT_W, LIGHT_H, T.RGBAFormat);
    }
    const a = t.image.data,
      cw = view.w / LIGHT_W,
      ch = view.h / LIGHT_H;
    a.fill(0);
    for (let i = 0; i < n; i++) {
      const l = c.uL.value[i],
        r = l.w * 1.1 + 0.5,
        x = l.x + view.w / 2,
        y = l.y + view.h / 2,
        at = i >> 3,
        bit = 1 << (i & 7);
      const x0 = Math.max(0, Math.floor((x - r) / cw)),
        x1 = Math.min(LIGHT_W - 1, Math.floor((x + r) / cw)),
        y0 = Math.max(0, Math.floor((y - r) / ch)),
        y1 = Math.min(LIGHT_H - 1, Math.floor((y + r) / ch));
      for (let k = y0; k <= y1; k++)
        for (let j = x0; j <= x1; j++) {
          const dx = Math.max(j * cw - x, 0, x - (j + 1) * cw),
            dy = Math.max(k * ch - y, 0, y - (k + 1) * ch);
          if (dx * dx + dy * dy <= r * r) a[(k * LIGHT_W + j) * 4 + at] |= bit;
        }
    }
    t.needsUpdate = true;
  }
  // Big pictures that change slowly take turns, so no frame draws them all: W.beat counts the frames 0 to 3. The sun's shadow
  // map is drawn on 0 and 2, the sea's mirror (terrain.js) on 1, the clouds (sky.js) on 3.
  W.beat = 0;
  W.late = null; // the module whose slow picture (drawMirror) waits for the second page frame, because the first is the longest
  // The scene in three draws into the same picture, for three page frames: first the solid things that hide much (towers, trees,
  // the ground) and the figures seen through them, then the small solid things, then enemies and everything see-through, which
  // must come last. W.part tells enemies.js which one it is: 0 the whole scene, or 1 to 3. The parts are camera layers; every
  // other camera (mirror, portraits, warm-up) looks at layer 0, where everything stays. The sun's map is drawn with the first
  // part and needs them all.
  const PART = [1 << 27, 1 << 28, 1 << 29],
    ALL = PART[0] | PART[1] | PART[2],
    SMALL = new Set(['grass', 'scenes', 'animals', 'rocks', 'fence']);
  W.part = 0;
  function sortParts() {
    const go = (o, small) => {
      small = small || SMALL.has(o.name);
      if (o.layers.mask & 1) {
        if (o.isLight) o.layers.mask |= ALL;
        else if (o.material) {
          const p = o.material.transparent || o.userData.foe ? 2 : small ? 1 : 0;
          o.layers.mask = (o.layers.mask & ~ALL) | PART[p];
        }
      }
      for (const c of o.children) go(c, small);
    };
    go(W.scene, false);
  }
  function* inParts(R, cam) {
    const sm = R.shadowMap,
      drawSun = sm.render,
      mask = cam.layers.mask,
      back = W.scene.background;
    sortParts();
    for (let i = 0; i < 3; i++) {
      // Without the flush the driver joins the parts into one pass again, and a pass with some 240 objects of 80 materials
      // suddenly costs a third more than the same objects in two or three.
      if (i) {
        if (!W.onePass) R.getContext().flush();
        yield;
      } else
        sm.render = function (...a) {
          const was = cam.layers.mask; // not always the first part: the figures' own picture is drawn inside this one
          cam.layers.mask = ALL;
          drawSun.apply(sm, a);
          cam.layers.mask = was;
        };
      W.part = i + 1;
      cam.layers.mask = PART[i];
      R.autoClear = i === 0;
      sm.autoUpdate = false;
      if (i) W.scene.background = null; // a background colour clears the picture
      W.scene.matrixWorldAutoUpdate = !i; // nothing in the world moves between the parts
      R.setRenderTarget(sceneRT);
      try {
        R.render(W.scene, cam);
      } finally {
        W.scene.background = back;
        sm.render = drawSun;
        W.scene.matrixWorldAutoUpdate = true;
        sm.autoUpdate = true;
        R.autoClear = true;
        cam.layers.mask = mask;
        W.part = 0;
      }
    }
  }
  // What a pass that is switched off leaves behind: no light added (rgb 0), nothing darkened (a 1). One pixel is enough.
  let none = null;
  const nothing = () => {
    if (!none) {
      none = new W.T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
      none.needsUpdate = true;
    }
    return none;
  };
  function* post() {
    const R = W.renderer,
      cam = W.camera,
      pw = sceneRT.width,
      ph = sceneRT.height,
      v = mood.v,
      view = W.view,
      tmp = V3 || (V3 = new W.T.Vector3());
    const sm = R.shadowMap;
    sm.autoUpdate = false;
    sm.needsUpdate = !W.shown || W.fresh || W.beat % W.gfx.sunEvery === 0;
    W.fresh = false;
    if (!W.onePass) yield* inParts(R, cam);
    else {
      R.setRenderTarget(sceneRT);
      R.render(W.scene, cam);
    }
    sm.autoUpdate = true;
    yield;
    viewU.uView.value.set(view.w, view.h);
    viewU.uTexel.value.set(1 / pw, 1 / ph);
    viewU.uRange.value = cam.far - cam.near;
    viewU.uFrame.value = frameNo % 64;
    viewU.uCam.value.copy(cam.matrixWorld);
    pAO.uniforms.tS.value = sceneRT.texture;
    draw(pLin, linRT);
    if (W.gfx.ao) {
      draw(pAO, aoRT);
      for (const step of [1, 2])
        for (const x of [1, 0]) {
          pBlur.uniforms.tA.value = (x ? aoRT : aoRT2).texture;
          pBlur.uniforms.uDir.value.set((x * step) / aoRT.width, ((1 - x) * step) / aoRT.height);
          draw(pBlur, x ? aoRT2 : aoRT);
        }
    }
    const u = pVol.uniforms,
      c = pComp.uniforms,
      shadow = sun.shadow.map && sun.shadow.map.depthTexture;
    u.tSh.value = shadow;
    u.uShM.value.copy(sun.shadow.matrix);
    u.uSunCol.value.copy(mood.sun).multiplyScalar(v.sunI);
    u.uHaze.value.copy(mood.haze).lerp(mood.sky, 0.7);
    u.uShaft.value = v.shaft;
    u.uMist.value = v.mist;
    if (W.gfx.air) {
      draw(pAir, airRT);
      draw(pVol, volRT);
      pSoft.uniforms.uPx.value.set(1 / volRT.width, 1 / volRT.height);
      draw(pSoft, softRT);
    }
    c.tS.value = sceneRT.texture;
    c.tA.value = W.gfx.ao ? aoRT.texture : nothing();
    c.tV.value = W.gfx.air ? softRT.texture : nothing();
    c.uAPx.value.set(1 / aoRT.width, 1 / aoRT.height);
    c.uVPx.value.set(1 / volRT.width, 1 / volRT.height);
    c.uSunV.value.copy(W.sunDir).transformDirection(cam.matrixWorldInverse);
    c.uAmb.value.set(
      mood.sky.r * v.fill * 0.32 + 0.11,
      mood.sky.g * v.fill * 0.32 + 0.1,
      mood.sky.b * v.fill * 0.32 + 0.11,
    );
    c.uHaze.value.copy(mood.haze);
    c.uHazeA.value = v.hazeA;
    c.uCon.value = W.gfx.con ? 0.6 - 0.55 * v.snow : 0;
    c.uFogL.value = 0.15 + v.wet * 0.5 + v.hazeA * 3;
    let n = 0;
    for (const l of lights)
      if (n < MAX_LIGHTS && l.power > 0.0005) {
        tmp.set(l.x, l.y, l.z).applyMatrix4(cam.matrixWorldInverse);
        c.uL.value[n].set(tmp.x, tmp.y, tmp.z + cam.near, l.r);
        const p = 9000 * l.power;
        c.uLC.value[n++].set(l.c.r * p, l.c.g * p, l.c.b * p, 0);
      }
    lightMap(c, n, view);
    c.uFigs.value = W.game.enemies.length ? 1 : 0;
    c.uThick.value = c.uFigs.value * W.fig.thick.value;
    draw(pComp, compRT);
    yield;
    // Where this frame's pixels were in the last one.
    const t = pTaa.uniforms,
      same = histOk && Math.abs(view.w / prevView.w - 1) < 0.0005,
      [old, now] = histRT;
    t.tC.value = compRT.texture;
    t.tH.value = old.texture;
    t.uIn.value.set(pw, ph);
    t.uJit.value.set(jit.x, jit.y);
    t.uTexel.value.set(1 / now.width, 1 / now.height);
    t.uRe.value.set(
      view.w / prevView.w,
      view.h / prevView.h,
      (view.cx - prevView.cx) / prevView.w,
      -(view.cy - prevView.cy) / prevView.h,
    );
    t.uKeep.value = histOk ? (same ? 0.93 : 0.8) : 0;
    t.uFigs.value = c.uFigs.value;
    t.uReach.value = Math.max(3, 1.7 * W.pxPerUnit * size.pr);
    draw(pTaa, now);
    histRT.unshift(histRT.pop());
    now.seen = { cx: view.cx, cy: view.cy, w: view.w, h: view.h };
    now.after = histOk; // whether the picture before it can be blended with it
    histOk = true;
    Object.assign(prevView, view);
    if (W.slices > 1) {
      pMove.uniforms.uStep.value.set((pw / moveRT.width) * 0.5, (ph / moveRT.height) * 0.5);
      pMove.uniforms.uFigs.value = c.uFigs.value;
      draw(pMove, moveRT);
    }
    const d = pFinal.uniforms;
    d.uMax.value = dofOn ? 4.2 * size.out * Math.sqrt(Math.max(1, view.k)) : 0;
    d.uShimmer.value = v.shimmer;
    n = 0;
    for (let i = 0; i < heats.length; i++) {
      const h = heats[i];
      if (h.left <= 0) continue;
      tmp.set(h.x, h.y, h.z).applyMatrix4(cam.matrixWorldInverse);
      const f = h.left / h.ms;
      d.uH.value[n].set(tmp.x, tmp.y, h.r, i * 17.3);
      d.uHK.value[n++] = h.k * Math.min(1, f * 2.5) * Math.min(1, (1 - f) * 8 + 0.15);
    }
    d.uHN.value = n;
    if (bloomOn) {
      let src = now;
      bloomRT.forEach((r, i) => {
        pDown.uniforms.tS.value = src.texture;
        const wide = i ? 1 : 2; // the first step goes down by 4: its taps stand twice as far apart and still touch every pixel
        pDown.uniforms.uPx.value.set(wide / src.width, wide / src.height);
        pDown.uniforms.uFirst.value = i ? 0 : 1;
        draw(pDown, r);
        src = r;
      });
      R.autoClear = false;
      // The wide levels are a little weaker and redder, like light scattered in film.
      for (let i = bloomRT.length - 1; i > 0; i--) {
        const w = (i + 1) / (bloomRT.length + 1),
          k = (0.92 - 0.12 * w) * (i > 1 ? 1 : BLOOM_K / (1 + BLOOM_K));
        pUp.uniforms.tS.value = bloomRT[i].texture;
        pUp.uniforms.uPx.value.set(1 / bloomRT[i].width, 1 / bloomRT[i].height);
        pUp.uniforms.uK.value.set(k, k * (1 - 0.08 * w), k * (1 - 0.14 * w));
        draw(pUp, bloomRT[i - 1]);
      }
      R.autoClear = true;
    }
    const f = pFinal.uniforms;
    f.tS.value = now.texture;
    f.tB.value = bloomRT[0].texture;
    f.uPx.value.set(1 / now.width, 1 / now.height);
    f.uBloom.value = bloomOn ? 0.3 * (1 + BLOOM_K) : 0;
    f.uExpo.value = v.expo;
    f.uPr.value = size.out;
    f.uSharp.value = size.out < 1.6 ? 0.8 : 0.55; // fewer extra pixels, a little more bite
    f.uSat.value = v.sat * 1.07;
    f.uSunCol.value.copy(mood.sun);
    f.uGlow.value = 0.012 * v.sunI;
    f.uSlope.value.copy(mood.slope);
    f.uOffset.value.copy(mood.offset);
    f.uPower.value = v.power;
    f.uThick.value = c.uThick.value;
    if (d.uMax.value > LENS - 1) {
      const l = pLens.uniforms;
      l.tS.value = now.texture;
      l.uPx.value.copy(f.uPx.value);
      l.uMax.value = d.uMax.value;
      l.uPr.value = size.out;
      draw(pLens, lensRT);
    }
    if (W.slices > 1) develop();
  }
  W.showNow = (t, eye, straight) => (straight ? draw(pFinal, null) : show(t, eye)); // for timing and tests
  let V3 = null;
  const same = (a, b) => Math.abs(a.w - b.w) + Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy) < 1e-6 * b.w;
  // Lens, glow, film curve and grade for the newest picture, kept as a photo.
  function develop() {
    const now = histRT[0],
      p = photos.pop();
    photos.unshift(p);
    pFinal.uniforms.uFilm.value = 0;
    draw(pFinal, p);
    pFinal.uniforms.uFilm.value = 1;
    p.of = now.seen;
    p.after = now.after && photos[1].of === histRT[1].seen; // whether the photo before it can be blended with it
  }
  // Puts the world on the screen. t: how far between the last two world pictures, 1 the newest itself. A picture that is shown
  // once is graded straight onto the screen. One that is shown over several page frames was developed once, and each of
  // these only lays two photos over each other, which costs a small part of the grading.
  function show(t, eye) {
    const now = histRT[0];
    if (!now.seen) return;
    if (photos[0].of !== now.seen) {
      if (t >= 1 && same(now.seen, eye)) {
        draw(pFinal, null);
        return;
      }
      develop();
    }
    const [B, A] = photos,
      u = pShow.uniforms,
      both = t < 1 && B.after,
      to = (v, p) => v.set(eye.w / p.w, eye.h / p.h, (eye.cx - p.cx) / p.w, -(eye.cy - p.cy) / p.h);
    to(u.uReB.value, B.of);
    to(u.uReA.value, both ? A.of : B.of);
    u.tB.value = B.texture;
    u.tA.value = A.texture;
    u.uTexel.value.set(1 / B.width, 1 / B.height);
    u.uT.value = both ? t : 1;
    draw(pShow, null);
  }
  // A brief exposure lift, used in place of any camera shake. Limits come from the design bible.
  W.pulse = (k) => {
    if (pFinal)
      pFinal.uniforms.uPulse.value = Math.min(STYLE.lens.exposureMax, Math.max(pFinal.uniforms.uPulse.value, k));
  };

  // ---------- camera: follows the Phaser camera and fills the whole window, so there are no letterbox bands ----------
  function lookNow(game) {
    const c = game.game.canvas,
      r = c.getBoundingClientRect(),
      cam = game.cameras.main,
      vw = window.innerWidth,
      vh = window.innerHeight;
    if (!r.width) return false;
    const view = cam.worldView,
      menu = !!game.isW3Menu;
    const wide = menu ? LW : view.width,
      cx = menu ? LW / 2 : view.x + view.width / 2,
      cy = menu ? 330 : view.y + view.height / 2;
    const k = r.width / wide; // CSS px per logical px
    if (!isFinite(k) || k <= 0) return false;
    return {
      cx: cx + (vw / 2 - (r.left + r.width / 2)) / k,
      cy: cy + (vh / 2 - (r.top + r.height / 2)) / k,
      w: vw / k,
      h: vh / k,
      k,
    };
  }
  // Zooming out shows land that the last picture did not have yet. So while the view grows, a picture is drawn as wide as the
  // view will be when it is last shown. was, now: the view at the last picture and at this one, ms apart; ms ahead: how long
  // this one is on show; goal: { z: how many times wider the view is going to be, x, y: the point that stays } of an easing zoom.
  W.widen = (was, now, ms, ahead, goal) => {
    const n = ms > 0 && ms < 250 ? Math.min(2, ahead / ms) : 0,
      grow = was && now.w > was.w * 1.0005 ? n : 0;
    if (!grow && !(goal && goal.z > 1)) return now;
    let l = now.cx - now.w / 2,
      r = l + now.w,
      t = now.cy - now.h / 2,
      b = t + now.h;
    if (goal) {
      l = Math.min(l, goal.x + (l - goal.x) * goal.z);
      r = Math.max(r, goal.x + (r - goal.x) * goal.z);
      t = Math.min(t, goal.y + (t - goal.y) * goal.z);
      b = Math.max(b, goal.y + (b - goal.y) * goal.z);
    } else {
      l += Math.min(0, l - was.cx + was.w / 2) * grow;
      r += Math.max(0, r - was.cx - was.w / 2) * grow;
      t += Math.min(0, t - was.cy + was.h / 2) * grow;
      b += Math.max(0, b - was.cy - was.h / 2) * grow;
    }
    const s = Math.min(1.3, Math.max((r - l) / now.w, (b - t) / now.h));
    return { cx: (l + r) / 2, cy: (t + b) / 2, w: now.w * s, h: now.h * s, k: now.k / s };
  };
  let seenEye = null,
    seenAt = 0;
  function lookAhead(game) {
    const eye = lookNow(game),
      now = performance.now();
    if (!eye) return eye;
    const was = seenEye,
      ms = now - seenAt;
    seenEye = eye;
    seenAt = now;
    if (W.sync || !W.shown || W.slices < 2) return eye;
    const ahead = 2 * W.slices * pace.page,
      g = game.camGoal,
      cam = game.cameras.main;
    let goal = null;
    if (g && g.z < cam.zoom) {
      const p = cam.getWorldPoint(g.sx, g.sy);
      goal = { z: Math.pow(cam.zoom / g.z, 1 - Math.exp(-0.015 * ahead)), x: p.x, y: p.y };
    }
    return W.widen(was, eye, ms, ahead, goal);
  }
  function syncCamera(game) {
    const eye = lookAhead(game);
    if (!eye) return false;
    const { cx: lx, cy: ly, k } = eye,
      vw = window.innerWidth,
      vh = window.innerHeight;
    const a = (lx - OX) / 24,
      b = (ly - OY) / 12,
      gx = ((a + b) / 2) * U,
      gz = ((b - a) / 2) * U,
      C = W.camera,
      D = 1400;
    // A sub-pixel offset that changes every frame; the temporal pass averages it away and leaves smooth edges.
    jit.x = halton((frameNo % JITTERS) + 1, 2) - 0.5;
    jit.y = halton((frameNo % JITTERS) + 1, 3) - 0.5;
    const jx = jit.x / (k * W.pr),
      jy = jit.y / (k * W.pr);
    C.left = -vw / 2 / k + jx;
    C.right = vw / 2 / k + jx;
    C.top = vh / 2 / k + jy;
    C.bottom = -vh / 2 / k + jy;
    C.position.set(gx + CAM_DIR[0] * D, CAM_DIR[1] * D, gz + CAM_DIR[2] * D);
    C.lookAt(gx, 0, gz);
    C.updateProjectionMatrix();
    C.updateMatrixWorld();
    frameNo++;
    W.beat = frameNo & 3;
    W.pxPerUnit = k;
    W.view = eye;
    resize(vw, vh, W.pr, W.outPr);
    return true;
  }

  // ---------- warm-up: every shader program is ready before the first effect needs it ----------
  // compileAll starts all programs at once, so the driver builds them side by side. A program is finished only by its first
  // draw, so warmStep then draws whatever is still hidden (effects, enemies, other weather) into a tiny target of the same
  // format, a few objects a frame.
  const WARM = 31; // the camera layer of the hidden draws
  let warmList = null,
    warmRT = null,
    warmFor = 0;
  function compileAll() {
    const R = W.renderer,
      one = new W.T.Scene(),
      keep = quad.material;
    R.compile(W.scene, W.camera);
    one.add(quad);
    for (const m of [pAO, pLin, pBlur, pAir, pVol, pSoft, pComp, pTaa, pDown, pUp, pLens, pFinal, pShow, pMove]) {
      quad.material = m;
      R.compile(one, quadCam);
    }
    one.remove(quad);
    quad.material = keep;
  }
  const hidden = (o) => {
    const g = o.geometry;
    if (o.count === 0 || g.instanceCount === 0 || g.drawRange.count === 0) return true;
    for (let p = o; p; p = p.parent) if (!p.visible) return true;
    return false;
  };
  function warmStep(dt) {
    const T = W.T,
      C = W.camera;
    if (!warmList) {
      warmFor = 0;
      warmList = [];
      W.scene.traverse((o) => {
        if (o.isLight) o.layers.enable(WARM);
        else if ((o.isMesh || o.isPoints || o.isLine) && hidden(o)) warmList.push(o);
      }); // the number of lights is part of a program
      warmRT = new T.WebGLRenderTarget(8, 8, { type: T.HalfFloatType });
      warmRT.depthTexture = new T.DepthTexture(8, 8, T.UnsignedIntType);
    }
    // These draws overwrite the sun's shadow map with the few things they show. So they take the frames in which post() draws
    // the map again right after; in between, every other picture would lose its shadows.
    if (!warmList.length || W.beat & 1) return;
    const undo = [],
      set = (o, k, v) => {
        const was = o[k];
        undo.push(() => {
          o[k] = was;
        });
        o[k] = v;
      },
      mask = C.layers.mask;
    // Only what the driver has finished, so nothing waits for it; after 4 s everything that is left.
    const ready = (o) => {
      if (o.userData.unmade) return false; // its model is still being made (enemies.js)
      if (warmFor > 4) return true;
      for (const m of [o.material].flat()) {
        const p = W.renderer.properties.get(m).currentProgram;
        if (p && !p.isReady()) return false;
      }
      return true;
    };
    warmFor += dt;
    const now = warmList.filter(ready).slice(0, 8);
    warmList = warmList.filter((o) => !now.includes(o));
    for (const o of now) {
      if (!o.parent) continue;
      const g = o.geometry;
      for (let p = o; p; p = p.parent) if (!p.visible) set(p, 'visible', true);
      if (o.count === 0) set(o, 'count', 1);
      if (g.instanceCount === 0) set(g, 'instanceCount', 1);
      if (g.drawRange.count === 0) set(g.drawRange, 'count', 3);
      if (o.frustumCulled) set(o, 'frustumCulled', false);
      const was = o.layers.mask;
      undo.push(() => {
        o.layers.mask = was;
      });
      o.layers.enable(WARM);
    }
    C.layers.set(WARM);
    W.renderer.setRenderTarget(warmRT);
    W.renderer.render(W.scene, C);
    C.layers.mask = mask;
    while (undo.length) undo.pop()();
    if (!warmList.length) {
      warmRT.dispose();
      warmRT.depthTexture.dispose();
    }
  }

  // ---------- life cycle ----------
  W.dirty = { map: true, season: true, owned: true, towers: true };
  let last = 0,
    seen = {},
    initPromise = null;
  function sync(game) {
    const d = W.dirty,
      now = {
        map: game.path,
        season: game.season,
        owned: game.owned.size,
        towers: game.towers.map((t) => t.x + ',' + t.y).join(';'),
      };
    for (const k in now) if (now[k] !== seen[k]) d[k] = true;
    seen = now;
    if (!d.map && !d.season && !d.owned && !d.towers) return;
    const what = Object.assign({}, d);
    W.season = game.season | 0;
    W.pal = game.pal;
    for (const k in d) d[k] = false;
    W.fresh = true;
    build = building(game, what);
  }
  // Building a map takes the page some 100 ms. It is cut into pieces of a few ms: a module's rebuild may be a generator that
  // yields wherever it can rest. Until all is built the last picture stays on the screen, so nothing half-built is ever seen,
  // while the interface and the sound go on. A build that has begun is always finished, even if the map changed again.
  let build = null;
  function* building(game, what) {
    if (what.map || what.owned || what.towers) yield* buildMasks(game, what);
    for (const m of W.modules) {
      if (what.map) yield;
      if (m.dead || !m.rebuild) continue;
      try {
        const r = m.rebuild(W, game, what);
        if (r && typeof r.next === 'function') yield* r;
      } catch (e) {
        m.dead = true;
        console.error('W3 module "' + m.name + '" failed in rebuild', e);
      }
    }
  }
  // Works on the map for some ms; true when it is ready.
  function built(ms) {
    const end = performance.now() + ms;
    while (build) {
      if (build.next().done) build = null;
      else if (performance.now() > end) return false;
    }
    return true;
  }
  // ---------- pace: keeps the picture at 60 a second by choosing how small the scene is drawn ----------
  // The graphics card reports how long it worked on a frame. Over the budget for most of a second: one step smaller; well under
  // it for some seconds: one step larger. A step up that had to be taken back makes the next try wait twice as long, so the size
  // never swings. A card with little to do slows itself down, and then its clock always looks full. So what counts most is
  // whether pictures came in time (easy: for how many seconds): then nothing gets smaller, and after a while a step up is tried. The temporal pass keeps its full-size picture through a change, which is why nobody sees one.
  const SCALES = [0.667, 0.75, 0.85, 1], // see fit
    BUDGET = 14.5;
  const pace = {
    at: 0,
    ext: null,
    q: [],
    free: [],
    ms: [],
    over: 0,
    under: 0,
    wait: 4,
    sinceUp: 1e9,
    hold: 3,
    easy: 0,
    gpu: 0,
    js: 0,
    gap: 16.7,
    page: 16.7, // ms between two page frames, the pace of the screen
    box: null,
    shown: 0,
  };
  W.pace = pace;
  W.SCALES = SCALES;
  // The sharpness of the finished world and the sizes its scene may be drawn at, from the screen and the chosen quality.
  // Plain screens get a quarter more pixels each way, to smooth what is finer than a pixel, and a scene of at least one pixel
  // a point. Twice as many looked the same beside it and cost twice the time.
  function fit() {
    const dpr = window.devicePixelRatio || 1,
      { out, small } = W.gfx;
    W.outPr = W.fullPr = Math.max(0.8, Math.max(dpr, Math.min(2, dpr * 1.25)) * Math.min(out, W.handheld ? 0.875 : 1));
    SCALES.length = 0;
    SCALES.push(...(W.handheld || small ? [0.5, 0.585] : []), 0.667, 0.75, 0.85, 1);
    if (dpr < 1.6 && !small) SCALES.forEach((v, i) => (SCALES[i] = Math.max(v, 0.8 + i * 0.05)));
    // With much less than a pixel a point the picture is mush, whatever is made of it afterwards.
    const least = Math.min(1, Math.max((W.handheld || small ? 0.75 : 1) / W.outPr, W.handheld || small ? 0 : 0.667));
    SCALES.splice(0, SCALES.length, ...SCALES.filter((v) => v > least + 0.03));
    SCALES.unshift(least);
  }
  // 'best', 'balanced' or 'fast'; works at once, also in the middle of a run.
  W.setQuality = (name) => {
    Object.assign(W.gfx, W.QUALITY[name] || W.QUALITY.best);
    if (!W.ready) return;
    fit();
    if (sizeSun()) W.leanShadow(sun.shadow);
    setScale(W.handheld ? 0 : SCALES.length - 1); // the pace finds its size again, a tablet from below
    W.fresh = true;
  };
  function setScale(i) {
    pace.at = i;
    W.scale = SCALES[i];
    W.pr = W.outPr * W.scale;
    pace.over = pace.under = 0;
    pace.ms.length = 0;
    pace.hold = 1;
  }
  function clockStart() {
    const gl = W.renderer.getContext(),
      P = pace;
    if (P.ext === null) P.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') || false;
    if (!P.ext || W.sync || P.q.length > 9) return null;
    const q = P.free.pop() || gl.createQuery();
    gl.beginQuery(P.ext.TIME_ELAPSED_EXT, q);
    return q;
  }
  function clockStop(q, done = true) {
    if (q) {
      W.renderer.getContext().endQuery(pace.ext.TIME_ELAPSED_EXT);
      q.done = done; // the last part of a world picture
      pace.q.push(q);
    }
  }
  // One step of the decision, given the card's ms in P.gpu: how many sizes to go, 1 up or as many down as it takes. Down goes
  // in one jump: a fight that opens at full size would else be slow for the five seconds that single steps need.
  W.paceStep = (P, dt) => {
    P.sinceUp += dt;
    P.hold -= dt;
    if (P.hold > 0) return 0;
    const up = P.at < SCALES.length - 1 ? P.gpu * (0.35 + 0.65 * (SCALES[P.at + 1] / SCALES[P.at]) ** 2) : 1e9;
    P.over = P.gpu > BUDGET && !(P.easy > 0.5) ? P.over + dt : Math.max(0, P.over - 2 * dt);
    P.under = up < BUDGET * 0.9 || (P.easy > 1 && P.at < SCALES.length - 1) ? P.under + dt : 0;
    if (P.over > 0.7 && P.at > 0) {
      if (P.sinceUp < 12) P.wait = Math.min(120, P.wait * 2);
      const cost = (i) => (P.gpu * (0.35 + 0.65 * SCALES[i] ** 2)) / (0.35 + 0.65 * SCALES[P.at] ** 2);
      let i = P.at - 1;
      while (i > 0 && cost(i) > BUDGET) i--;
      return i - P.at;
    }
    if (P.under > P.wait) {
      P.sinceUp = 0;
      return 1;
    }
    return 0;
  };
  // The finished picture itself (W.outPr), the last resort of a handheld. It gets fewer pixels when the smallest scene and the most
  // slices are still too slow for three seconds, and gets them back, a step at a time, once everything else is at its best and
  // stays so: a hot or busy moment must not blur the rest of the game. slow, best: what is true now. Returns -1, 0 or 1.
  W.screenStep = (P, dt, slow, best) => {
    P.last = slow ? (P.last || 0) + dt : 0;
    P.calm = best ? (P.calm || 0) + dt : 0;
    P.grown = (P.grown ?? 1e9) + dt;
    P.patience = P.patience || 4;
    if (P.last > 3) {
      if (P.grown < 20) P.patience = Math.min(120, P.patience * 2); // that was too much: ask again later
      P.last = 0;
      return -1;
    }
    if (P.calm > P.patience) {
      P.calm = P.grown = 0;
      return 1;
    }
    return 0;
  };
  function stepPace(raw) {
    const gl = W.renderer.getContext(),
      P = pace,
      dt = Math.min(0.1, raw / 1000);
    if (raw > 0 && raw < 250) P.gap += (raw - P.gap) * 0.05;
    P.easy = slicing.missed || P.gap > 18.5 * Math.max(1, (W.slices * P.page) / 16.7) ? 0 : P.easy + dt;
    while (P.q.length && gl.getQueryParameter(P.q[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = P.q.shift();
      if (!gl.getParameter(P.ext.GPU_DISJOINT_EXT))
        P.sum = (P.sum || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      if (q.done) {
        P.ms.push(P.sum || 0);
        P.sum = 0;
      }
      P.free.push(q);
    }
    // No clock on this card (all of Safari on iPads): late pictures tell that it is too much, and roughly by how much.
    if (!P.ext) P.ms.push(BUDGET * (slicing.late > 0.4 ? 1.7 : slicing.late > 0.12 ? 1.1 : 0.9));
    while (P.ms.length > 24) P.ms.shift();
    if (P.ms.length < 12) return;
    // Two frames on the card at once overlap, and its clock then counts the same time twice. But then the card is never idle
    // and the gap between pictures is what one costs; and when it is idle the clock is right. So the smaller one is true.
    P.gpu = Math.min(P.ms.reduce((a, b) => a + b, 0) / P.ms.length, P.ext ? P.gap : 1e9);
    if (W.fixedScale || raw > 250) return;
    // While pictures are dealt out, more slices come before a smaller scene, and a bigger scene waits until one slice is enough.
    const by = W.paceStep(P, dt);
    if (by > 0 ? W.slices === 1 : by < 0 && W.slices >= slicing.most) setScale(P.at + by);
    else if (by) {
      P.over = P.under = 0;
      if (by > 0) P.sinceUp = 1e9; // it was not taken, so it cannot have been too much
    }
    // The interface has a canvas of its own and stays as sharp as before.
    if (!W.handheld) return;
    const top = SCALES.length - 1,
      go = W.screenStep(
        P,
        dt,
        W.outPr > 1.25 && P.at === 0 && W.slices >= slicing.most && slicing.late > 0.12,
        W.outPr < W.fullPr && P.at === top && W.slices === 1 && P.easy > 1,
      );
    if (go < 0) {
      W.outPr = Math.max(1.2, W.outPr * 0.8);
      setScale(0);
    } else if (go > 0) {
      W.outPr = Math.min(W.fullPr, W.outPr * 1.25);
      setScale(top - 1); // the scene keeps about the pixels it had
    }
  }
  // ?perf or the developer switch shows the numbers in a corner.
  function perfBox() {
    const P = pace,
      now = performance.now();
    if (!TDSettings.get('perfBox') && !/[?&]perf\b/.test(location.search)) {
      if (P.box) P.box.remove();
      P.box = null;
      return;
    }
    if (!P.box) {
      P.box = document.createElement('div');
      {
        P.box.style.cssText =
          'position:fixed;left:8px;top:50%;z-index:99;padding:6px 9px;border-radius:6px;background:rgba(10,14,26,.78);color:#dfe8ff;font:11px/1.45 ui-monospace,Menlo,monospace;white-space:pre;pointer-events:none';
        document.body.appendChild(P.box);
      }
    }
    if (now - P.shown < 250) return;
    P.shown = now;
    P.box.textContent = `${(1000 / W.stats.ms).toFixed(0)} pictures/s, ${(1000 / P.gap).toFixed(0)} of the world (${W.slices} slices)\ngraphics ${P.ext ? P.gpu.toFixed(1) + ' ms' : 'no clock'}  script ${P.js.toFixed(1)} ms\nscene ${sceneRT.width}x${sceneRT.height} (${Math.round(W.scale * 100)}%)\nscreen ${histRT[0].width}x${histRT[0].height}\n${W.stats.calls} draws  ${(W.stats.tris / 1e6).toFixed(2)} M triangles`;
  }

  // The page and the graphics card work side by side. Each finished frame leaves a fence. When the card is W.queue frames
  // behind, nothing is drawn, neither the world nor the HUD over it, until the oldest frame is done; stepWith looks for that
  // every moment and then draws at once, not only at the next page frame. So the card never idles, pictures come evenly, and
  // the HUD always moves together with the world. The game itself runs on at the page's pace.
  W.queue = 2;
  W.drawn = 0; // counts every picture handed to the screen, for the counter of fps.js
  const fences = [];
  let away = 0, // pictures since the chart took the screen
    halfRate = false,
    held = false,
    strained = false; // strained: a picture was held back since the last one
  function crowded() {
    const gl = W.renderer.getContext();
    while (fences.length && gl.getSyncParameter(fences[0], gl.SYNC_STATUS) === gl.SIGNALED)
      gl.deleteSync(fences.shift());
    return fences.length >= W.queue + (W.slices > 1 ? 1 : 0); // a slice is a small thing to be behind
  }
  function stepWith(G) {
    const R = G.renderer,
      own = { pre: R.preRender, draw: R.render, post: R.postRender };
    let turn = 0,
      skip = false,
      eye = '';
    // While the island takes more than one page frame, a tablet draws the interface over every other one and leaves its last picture
    // standing in between: it is four million pixels and some 80 objects. Not while a finger is down or the view moves.
    const stands = () => {
      const v = W.view,
        now = v ? [v.cx, v.cy, v.w].map(Math.round).join() : '',
        still = now === eye;
      eye = now;
      skip = !skip && still && W.handheld && W.slices > 1 && W.shown && !W.sync && !G.input.activePointer.isDown;
      return skip;
    };
    const full = () => W.on && W.ready && !W.lost && W.shown && !W.sync && W.game && W.game.game === G && crowded();
    const late = (my) => {
      if (my !== turn || !G.isRunning) return; // the next page frame has begun
      if (full()) {
        setTimeout(late, 1, my);
        return;
      }
      turn++;
      held = skip = false;
      W.drawn++;
      own.pre.call(R);
      G.scene.render(R);
      R.postRender();
      G.events.emit('postrender', R, 0, 0);
    };
    // The small pictures of the HUD come back from the card (collect in ui3d.js). Fetching one waits until everything asked
    // of the card before is taken in, so it happens first thing in a page frame and when nothing else is under way.
    G.events.on('prestep', () => {
      if (!W.on || !W.ready || W.lost || !W.collect || !W.game || W.game.game !== G) return;
      crowded();
      W.collect(fences.length);
    });
    const gaps = [];
    let before = 0,
      probe = 0,
      probeAt = 0;
    R.preRender = () => {
      const now = performance.now();
      if (probe && !--probe) {
        pace.page = now - before > 25 ? 33.3 : Math.min(pace.page, 16.7);
        gaps.length = 0;
      } else if (before && now - before < 60 && !probe) gaps.push(now - before);
      before = now;
      if (gaps.length >= 60) {
        // A busy moment makes gaps longer, so not the middle one.
        const p = Math.max(6, gaps.sort((a, b) => a - b)[12]);
        // 30 a second is what a card shows that cannot keep up, and also what an iPad shows that saves its battery. Mistaking the
        // first for the second is a trap: nothing counts as late any more, and it stays slow. So the world rests for a few page
        // frames, and how fast they come tells.
        if (p < 18) pace.page = p;
        else if (p > 28 && now > probeAt && W.shown && !W.sync) {
          probeAt = now + 90000;
          W.rest = 10;
          probe = 8; // while it still rests
        }
        gaps.length = 0;
      }
      held = full();
      turn++;
      if (held) {
        strained = true;
        setTimeout(late, 1, turn);
      } else {
        W.drawn++;
        if (!stands()) own.pre.call(R);
      }
    };
    R.render = (...a) => {
      if (!held && !skip) own.draw.apply(R, a);
    };
    R.postRender = () => {
      if (!held && !skip) own.post.call(R);
    };
  }
  // A world picture over several page frames. A fast screen asks for a new picture every 8 ms, less than the world takes to
  // draw. So the work on one is dealt out over W.slices page frames, and each of these first shows the way between the last
  // two world pictures (show): the camera where it is now, the enemies moved along, everything else blended. The cheap picture
  // comes first and the heavy part after it, so the card finishes the one that is due in time.
  // work: what is left of the picture being drawn; turn: page frames since it began; shown: seconds of effects drawn over it.
  W.slices = 1;
  const PLAN = { 1: [5], 2: [3, 5], 3: [2, 3, 5], 4: [1, 2, 3, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 4, 5] };
  const cut = (W.cut = { work: null, turn: 0 });
  // How many slices: judged by whether the pictures come in time, because the card's clock counts overlapping work twice.
  // C: { n, late (0 to 1, lately), calm (seconds without trouble), wait (seconds before trying fewer), since }. Returns the new n.
  W.sliceStep = (C, dt, missed) => {
    // A dropped picture has a long dt of its own: it may not count twice, or a single one would cost a slice.
    C.late += ((missed ? 1 : 0) - C.late) * Math.min(0.1, dt * 4);
    C.calm = C.late > 0.12 ? 0 : C.calm + dt;
    C.since += dt;
    if (C.since < 0.5) return C.n;
    if (C.late > 0.12 && C.n < (C.most || 4)) {
      if (C.tried && C.since < 6) C.wait = Math.min(120, C.wait * 2); // fewer was too few: ask again later
      C.tried = false;
      C.n++;
    } else if (C.calm > C.wait && C.n > 1) {
      C.tried = true;
      C.n--;
    } else return C.n;
    C.since = C.calm = C.late = 0;
    return C.n;
  };
  const slicing = { n: 2, most: 2, late: 0, calm: 0, wait: 3, since: 0, tried: false };
  W.slicing = slicing;
  function choose(raw) {
    const missed = strained || raw > pace.page * 1.6;
    strained = false;
    // The world itself, with all that walks and turns in it, keeps 27 pictures a second. What is still too much then gets fewer
    // pixels. So 2 slices at 60 a second, 4 at 120, and 1 when an iPad saves its battery and shows only 30.
    slicing.most = Math.max(1, Math.min(6, Math.floor(37 / pace.page)));
    if (W.handheld && pace.at === 0 && W.outPr <= 1.25) slicing.most++; // nothing else is left to give
    slicing.n = Math.min(slicing.n, slicing.most);
    if (raw > 0 && raw < 250) W.sliceStep(slicing, raw / 1000, missed);
    slicing.missed = missed;
  }
  function render() {
    const game = W.game;
    if (!W.ready || W.lost || !game || !game.path || (W.shown && !W.sync && (held || crowded()))) return;
    if (W.rest > 0) {
      W.rest--;
      return;
    }
    // Behind a menu the world only breathes: every other picture is enough and saves the battery (W.hurry: the
    // HUD still waits for some of its small pictures).
    if (W.shown && !W.sync && (game.paused || game.choosing) && !W.hurry && (halfRate = !halfRate)) return;
    const now = performance.now(),
      raw = now - (cut.last || now);
    cut.last = now;
    if (W.shown && !W.sync && !game.paused && !game.choosing) choose(raw);
    const clock = clockStart();
    let done = true;
    if (
      cut.work &&
      cut.on === game &&
      !W.sync &&
      histRT[0].width === Math.max(8, Math.round(window.innerWidth * W.outPr))
    ) {
      cut.turn++;
      present(game, raw);
      done = draw1();
      // A world picture that takes long: the small live models of the HUD get a turn half way, so they stay smooth.
      if (W.between && cut.of > 2 && cut.turn === cut.of >> 1) W.between(game);
    } else {
      cut.work = null;
      if (!syncCamera(game)) return clockStop(clock);
      if (W.takeover && W.takeover()) {
        last = 0;
        if (++away === 90) {
          // The last pictures of the island are not needed under the chart: 90 MB on a tablet, made again on the way back.
          for (const r of [...histRT, ...photos]) r.dispose();
          histOk = false;
        }
        return clockStop(clock);
      } // the sea chart is on screen instead of the island (chart3d.js)
      away = 0;
      const split = W.shown && !W.sync && histOk && W.slices > 1;
      if (split) {
        cut.turn = 0;
        present(game, raw);
      }
      if (!begin(game, now)) return clockStop(clock);
      if (split) done = draw1();
      else {
        for (const _ of cut.work);
        cut.work = null;
        cut.of = 1;
        cut.turn = 0;
        present(game, raw);
      }
    }
    clockStop(clock, done);
    if (!W.sync) {
      const gl = W.renderer.getContext();
      fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
      gl.flush();
    }
    if (!W.shown) {
      W.shown = true;
      W.el.style.opacity = 1;
    }
    if (raw > 0 && raw < 250) W.stats.ms = (W.stats.ms || 16) * 0.95 + raw * 0.05;
    pace.js += (performance.now() - now - pace.js) * 0.05;
    perfBox();
  }
  // The next part of the world picture. True when it is finished; page frames may be left over then.
  function draw1() {
    // Five parts: three of the scene, its light, the temporal pass. The last one puts a new picture on show, so it
    // waits for the last page frame. PLAN: how many parts are done after each.
    if (cut.turn === 1 && W.late) {
      const m = W.late;
      W.late = null;
      guard(m, 'drawMirror', W);
    }
    for (const goal = PLAN[cut.of][cut.turn]; cut.done < goal; cut.done++) cut.work.next();
    if (cut.turn < cut.of - 1) return false;
    cut.work = null;
    return true;
  }
  function present(game, raw) {
    const eye = cut.of > 1 || cut.work ? lookNow(game) || W.view : W.view;
    pFinal.uniforms.uPulse.value *= Math.pow(0.9, Math.min(raw, 100) / 16.7);
    // By the clock, not by counting: a page frame that came late is further along the way.
    const way = (performance.now() - cut.began + pace.page) / (cut.of * pace.page);
    show(cut.turn + 1 < cut.of ? Math.min(1, W.sync || W.fixedSlices ? (cut.turn + 1) / cut.of : way) : 1, eye);
    if (W.letters) W.letters(game); // big 3D letters over the world (ui3d.js)
    if (W.overlay) W.overlay(Math.min(0.1, raw / 1000)); // [ov/shell] mist between two places (chart3d.js)
  }
  // The world at this moment: everything moves on, then the picture is ready to be drawn. False while the map is being built.
  function begin(game, now) {
    const dt = Math.min(0.1, (now - (last || now)) / 1000),
      raw = now - (last || now);
    last = now;
    stepPace(raw);
    W.slices = W.fixedSlices || (W.sync ? 1 : slicing.n);
    W.weather = typeof game.weatherKey === 'function' ? game.weatherKey() : 'clear';
    uniforms.uTime.value += dt;
    if (game.step) game.step(dt);
    stepCloudMap();
    const slice = W.shown ? 6 : W.sync ? 1e9 : 40;
    if (build && !built(slice)) return false;
    sync(game);
    if (!built(slice)) return false;
    stepMood(game, dt);
    lightCount = 0;
    // Making models and packing them take turns: only one of the two in a picture.
    const mine = (packTurn = !packTurn) && (packJob || packList.length > 0);
    W.making = mine;
    for (const m of W.modules) guard(m, 'frame', W, game, uniforms.uTime.value, dt);
    stepLights(game, uniforms.uTime.value, dt);
    if (!firstReady()) return false;
    if (W.shown) {
      if (!warmList || warmList.length) warmStep(dt);
      if (W.beat === 0 && !packList.length) packFind();
      if (mine || !W.making) packStep(1.2);
      if (W.trimStep && !packList.length && !packJob) W.trimStep(1.5);
    }
    W.stats.calls = W.renderer.info.render.calls;
    W.stats.tris = W.renderer.info.render.triangles;
    W.renderer.info.reset();
    cut.on = game;
    cut.began = now;
    cut.of = W.slices;
    cut.done = 0;
    cut.work = post();
    return true;
  }
  // Blended things leave the target's alpha alone: it holds the sunlight share of the solid surface (see patchChunks).
  function preserveAlpha(R) {
    const gl = R.getContext();
    if (gl.w3alpha) return;
    const bf = gl.blendFuncSeparate.bind(gl);
    gl.w3alpha = true;
    gl.blendFuncSeparate = (a, b) => bf(a, b, gl.ZERO, gl.ONE);
    gl.blendFunc = (a, b) => bf(a, b, gl.ZERO, gl.ONE);
  }
  // Lets the page live for a moment (the loading lantern, a key press) between two long steps of the start.
  let breathed = 0;
  async function breath() {
    if (performance.now() - breathed < 40) return;
    await new Promise((go) => {
      const c = new MessageChannel();
      c.port1.onmessage = go;
      c.port2.postMessage(0);
    });
    breathed = performance.now();
  }
  // The first picture takes a second of work. It is got ready over several page frames: programs ordered from the card, models
  // packed while it makes them, and drawn when they are there (or after a second and a half). True when it may be drawn.
  const eve = { at: 0, packed: 0 };
  function firstReady() {
    if (W.shown || W.sync) return true;
    const now = performance.now();
    if (!eve.at) {
      eve.at = now;
      compileAll();
      packFind();
      return false;
    }
    if (eve.packed < 400 && (packJob || packList.length)) {
      packStep(40);
      eve.packed += performance.now() - now;
      return false;
    }
    return now - eve.at > 1500 || W.renderer.info.programs.every((p) => p.isReady());
  }
  async function start() {
    const T = (W.T = await import(THREE_URL));
    uniforms.uTurnSnow.value = new T.Vector2();
    uniforms.uHearth.value = new T.Vector4(0, 0, 0, 0);
    uniforms.uEvent.value = new T.Vector4(0, 0, 0, 0);
    uniforms.uShade.value = new T.Vector4(0, 0, 0, 0);
    uniforms.uSpots.value = [0, 1, 2].map(() => new T.Vector3());
    const el = (W.el = document.createElement('canvas'));
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, {
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      zIndex: '0',
      opacity: '0',
      transition: 'opacity .6s ease-out',
      pointerEvents: 'none',
    });
    document.body.insertBefore(el, document.body.firstChild);
    const R = (W.renderer = new T.WebGLRenderer({
      canvas: el,
      antialias: false,
      alpha: false,
      depth: false, // only whole pictures are laid on the canvas itself
      stencil: false,
      powerPreference: 'high-performance',
    }));
    R.debug.checkShaderErrors = /autoplay/.test(location.search); // asking every new program for errors makes the page wait for the card; tests ask
    R.shadowMap.enabled = true;
    R.shadowMap.type = T.BasicShadowMap;
    R.toneMapping = T.NoToneMapping;
    R.outputColorSpace = T.LinearSRGBColorSpace;
    preserveAlpha(R);
    R.info.autoReset = false; // reset once per frame, so stats count every pass
    fit();
    setScale(0);
    pace.hold = 3;
    W.scene = new T.Scene();
    W.scene.background = new T.Color(0x0b2a3c);
    W.camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 3200);
    W.maskTex = new T.DataTexture(maskData, MW, MH, T.RGBAFormat);
    W.maskTex.minFilter = W.maskTex.magFilter = T.LinearFilter;
    W.maskTex.generateMipmaps = false;
    uniforms.uMask.value = W.maskTex;
    // Modules throw materials away and make the same ones again (a new season's textures, butterflies). Freeing the program
    // with them would mean a new compile and a frozen frame each time, so programs stay.
    T.Material.prototype.dispose = () => {};
    patchChunks(T);
    await breath();
    buildLights();
    buildPost();
    await breath();
    bakeLattice();
    for (const m of W.modules) {
      await breath();
      guard(m, 'init', W);
    }
    // three.js sets its own state up again after a lost context, and uploads textures and geometry anew. What was drawn
    // on the GPU is gone: the core draws its own again, a module does so in restore(W).
    el.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      W.lost = true;
    });
    el.addEventListener('webglcontextrestored', () => {
      preserveAlpha(R);
      W.leanShadow(sun.shadow);
      bakeLattice();
      buildSky();
      CLOUD_MAP.stale = true;
      W.maskTex.needsUpdate = true;
      histOk = false;
      photos[0].of = photos[1].of = null;
      warmList = null;
      fences.length = pace.q.length = pace.free.length = 0;
      pace.ext = null;
      for (const m of W.modules) guard(m, 'restore', W);
      W.dirty = { map: true, season: true, owned: true, towers: true };
      W.lost = false;
    });
    W.ready = true;
  }
  // Starts showing a scene (the game, or the menu's demo island). onFail runs when three.js or WebGL2 is missing.
  W.attach = (game, onFail) => {
    if (!W.on) return;
    W.game = game;
    W.dirty = { map: true, season: true, owned: true, towers: true };
    if (W.shown) W.rest = 1; // the scene has just built its whole interface; the map waits for the next frame, the last picture stays
    if (!W.bound) {
      W.bound = true;
      stepWith(game.game);
      game.game.events.on('postrender', () => {
        if (W.on) render();
      });
    }
    if (!initPromise) initPromise = start();
    initPromise.catch((e) => {
      W.on = false;
      if (W.el) W.el.remove();
      console.warn('W3: live 3D world unavailable', e);
      Trouble.no3D(e);
      if (onFail) onFail();
    });
  };
  W.busy = () => !!build; // the island is being built
  // The title screen's island: a random map with a few towers and a patrol walking the road. It has the fields the
  // modules read from a game, but no rules run and nothing can be clicked.
  W.attachMenu = (scene) => {
    if (!W.on) return;
    const seed = pickSeed(),
      layout = genMap(makeRng(seed)),
      season = 1 + (seed % 3);
    BLOCKS = layout.blocks;
    RUINS = layout.ruins;
    GROUNDS = layout.grounds || new Map();
    const g = {
      isW3Menu: true,
      game: scene.game,
      cameras: scene.cameras,
      events: scene.events,
      mapSeed: seed,
      path: layout.path,
      owned: new Set(),
      towers: [],
      enemies: [],
      dying: [],
      fx: [],
      particles: [],
      season,
      pal: SEASON_PAL[season],
      weather: WEATHER.clear,
      weatherKey: () => 'clear',
      gameTime: 0,
      wave: 1,
      waveActive: true,
      lives: 20,
      hover: null,
      paused: false,
      over: false,
      posAt: IsoGame.prototype.posAt,
      posInto: IsoGame.prototype.posInto,
      laneOf: IsoGame.prototype.laneOf,
      setSeason(n) {
        g.season = n & 3;
        g.pal = SEASON_PAL[g.season];
      },
    };
    for (let r = OFF_R; r < OFF_R + 10; r++) for (let c = OFF_C; c < OFF_C + 14; c++) g.owned.add(c + ',' + r);
    const cells = [...g.owned]
      .map((k) => k.split(',').map(Number))
      .filter(
        ([c, r]) =>
          !BLOCKS[c + ',' + r] &&
          !g.path.cells.has(c + ',' + r) &&
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([a, b]) => g.path.cells.has(c + a + ',' + (r + b))),
      );
    const looks = [
      ['archer', ['R', 'A2']],
      ['frost', ['R', 'B2']],
      ['fire', ['R']],
      ['cannon', ['R', 'A2', 'A3']],
      ['lightning', ['R', 'B2']],
      ['archer', []],
      ['frost', []],
    ];
    looks.forEach(([key, nodes], i) => {
      const [c, r] = cells[Math.floor(((i + 0.5) / looks.length) * cells.length)];
      const def = TOWERS[key],
        eff = computeStats(def, nodes);
      g.towers.push({
        key,
        def,
        nodes,
        eff,
        stats: eff,
        c,
        r,
        x: c + 0.5,
        y: r + 0.5,
        aim: i * 1.7,
        recoil: 0,
        cool: eff.cooldown,
        born: -1e6,
        merge: null,
      });
    });
    ['grunt', 'grunt', 'runner', 'shield', 'healer', 'tank'].forEach((type, i) =>
      g.enemies.push({
        type,
        def: ENEMIES[type],
        phase: i * 2.4,
        travel: i * 2.6,
        x: 0,
        y: 0,
        face: 1,
        hp: 1,
        maxHp: 1,
        shield: 0,
        shieldMax: 0,
        slowUntil: 0,
        stunUntil: 0,
      }),
    );
    g.step = (dt) => {
      g.gameTime += dt * 1000;
      for (const e of g.enemies) {
        e.travel = (e.travel + dt * 0.9) % g.path.total;
        const p = g.posAt(e.travel);
        e.x = p.x;
        e.y = p.y;
      }
      g.towers.forEach((t, i) => {
        t.aim = Math.sin(g.gameTime / 2600 + i * 2) * 1.6 + i;
      });
    };
    g.step(0);
    W.attach(g);
  };
  return W;
})();
