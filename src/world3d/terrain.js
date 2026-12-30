// World 3D: terrain. The island ground (lawn, road, banks, beach), its cliffs with everything that hangs from them, the
// inland water, the waterfalls and the sea. See docs/WORLD3D.md. Everything is shaded from the map masks, a few small
// tiling textures baked on the GPU at start, and a half-size mirror image of the world for reflections.
'use strict';

(() => {
  const X0 = -2.6,
    X1 = 24.6,
    Y0 = -2.6,
    Y1 = 18.6,
    D = 16; // ground mesh bounds (tiles) and vertices per tile
  const NX = Math.round((X1 - X0) * D) + 1,
    NY = Math.round((Y1 - Y0) * D) + 1,
    N = NX * NY;
  const WATER_Y = -3.5;
  const MIRROR_PAD = 40; // world units the mirror image reaches past the screen on each side
  const SOFT = 5; // blur radius of the owned-land edge (two passes, vertices)
  const ROAD = { x: -1, y: -1, w: 24, h: 18, px: 64 }; // road wear texture: tile bounds, texels per tile
  const SH = { x: -5, y: -5, w: 32, h: 26, px: 14 }; // shore texture: distance to boulders and the coast, falls
  const FALLS = 3;

  // Colours that are not in the season palette: [winter, spring, summer, autumn].
  const OWN = {
    uPath: [0x9a8a80, 0xdcb684, 0xe2bc80, 0xd2b692],
    uPathRim: [0x5a5050, 0x6e4c2a, 0x6e4c2a, 0x5a3a20],
    uStone: [0xb4aeb0, 0xdccaaa, 0xdec9a4, 0xd4b894],
    uRockA: [0x9a929c, 0xb49a7c, 0xb89674, 0x9c8878],
    uRockB: [0x5f5768, 0x70594e, 0x745a4a, 0x5a4c48],
    uSoil: [0x4a4048, 0x5a3c28, 0x5e3e28, 0x4e3426],
    uStratA: [0xa89c98, 0xc89a62, 0xcc9a5c, 0xb48a60], // ochre
    uStratB: [0xc4bcc0, 0xe0cba2, 0xe6cd9e, 0xd2bc9c], // pale lime
    uStratC: [0x84727a, 0x9c5e44, 0xa05c40, 0x8a4e3c], // rust
    uMoss: [0x66786c, 0x6a9440, 0x5e8a38, 0x7c8038],
    uSand: [0xc9c0b8, 0xe6cd9a, 0xe8d0a0, 0xd2bf9c],
    uSeaDeep: [0x0e2c48, 0x06305a, 0x052c5c, 0x0f304e],
    uSeaMid: [0x22607c, 0x0c7492, 0x0a7a9a, 0x17647a],
    uSeaShal: [0x86c0d0, 0x58d4c8, 0x4cd6ce, 0x66bcae],
    uSkyC: [0x8f9ccc, 0x9cc0dc, 0xa4bcdc, 0x9a9cc0], // what still water mirrors where nothing stands
    uOff: [0xecf0f6, 0xecf6e2, 0xf0f4de, 0xf8eedc], // tint of land not bought yet: a breath deeper, as warm as its grass
    uHazeC: [0x5a7396, 0x5a94a0, 0x6f98a0, 0x6c8488],
    uLeafA: [0x000000, 0xffd2e0, 0x000000, 0xe2622a],
    uLeafB: [0x000000, 0xfff0f4, 0x000000, 0xf2b63c],
  };
  // Autumn grass leans olive here, or the amber sun turns the whole lawn mustard.
  const AUTUMN = { uGrassA: 0x94ae5c, uGrassB: 0x7e9c50, uGrassL: 0xd8c868, uGrassD: 0x587a40 };
  // The rest comes from W.pal.
  const PAL = {
    uGrassA: 'grassA',
    uGrassB: 'grassB',
    uGrassL: 'clumpLight',
    uGrassD: 'clumpDark',
    uDeep: 'deep',
    uMid: 'mid',
    uShallow: 'shallow',
    uFoam: 'foam',
    uGlint: 'glint',
  };
  // What an island is made of (biomes.js), 0 or 1 each. uKind: x fire runs where water would, y basalt, z marble.
  // uKind2: x tidal flats, y old forest.
  const KINDS = { uKind: 'kind', uKind2: 'kind2' };
  const HUES = [...Object.keys(OWN), ...Object.keys(PAL), ...Object.keys(KINDS)];
  // How rough the sea runs.
  const SEAS = { clear: 0.34, rain: 0.42, fog: 0.12, wind: 0.68, storm: 1, snow: 0.2, heat: 0.2 };

  // ---------- the turn of a season ----------
  // A front crosses the island from the sunny left of the screen: before it lies the old season, behind it the new one.
  // Ground, water's edge, cliffs (here) and all plants (nature.js) read the same front, so they change together.
  //   stage   'still', 'wait' (until nature has built the new plants and clears hold, 2 s at most) or 'run'
  //   at(x, y)   0 old season .. 1 new season at a tile point, the twin of w3turn() in the shaders
  const SPAN = 0.42,
    FIRST = -0.14,
    LAST = 1.14 + SPAN,
    SECONDS = 2.8;
  const RIM = [0x9cc8ff, 0xffb0c8, 0xffd070, 0xff9a40]; // the light that runs along the front, by new season
  const turn = (W3.turn = {
    stage: 'still',
    from: 0,
    to: 0,
    next: null,
    hold: false,
    unseen: false, // the screen is closed by mist: the change needs no front (Shell.arrive)
    t: 0,
    was: 9,
    uni: null,
    // What a map is made of. Two games on the same map (title to game, restart) have the same key, though not the same path object.
    bFrom: 'hearthrock',
    bTo: 'hearthrock', // the islands before and behind the front
    key: (game) =>
      JSON.stringify([
        game.path.biome,
        (game.path.lanes || []).map((l) => l.points[0]),
        game.path.points.map((p) => [p.x, p.y]),
        Object.entries(BLOCKS),
        [...RUINS],
        [...GROUNDS],
      ]),
    // Part of W.GLSL, so every shader has it. w: world x, z.
    glsl: `uniform float uTurn; uniform vec2 uTurnSnow; uniform vec4 uHearth, uEvent, uShade; uniform vec3 uSpots[3];
    // The keep's lantern holds winter off: 1 beside it, 0 where snow may lie. w: world x, z.
    float w3thaw(vec2 w) { if (uHearth.z < .01) return 0.; vec2 t = w / ${W3.U.toFixed(4)}; float d = distance(t, uHearth.xy); return d > 5. ? 0. : uHearth.z * smoothstep(3.7, 1.9, d + (w3noise(t * 1.3) - .5) * 1.7 + (w3noise(t * 4.1) - .5) * .7); }
    // The old wood is one plant: now and then light runs through its roots towards the keep. 0 to 1.
    float w3root(vec2 w) { if (uHearth.w < .01) return 0.; vec2 t = w / ${W3.U.toFixed(4)}; float d = distance(t, uHearth.xy), run = sin(d * .85 + uTime * .8 + w3noise(t * .3) * 3.), big = 0.;
      // After a wave it runs to the deep soil instead, and brighter (island_events.js).
      if (uEvent.w > .01) { for (int i = 0; i < 3; i++) { float q = distance(w, uSpots[i].xy) / ${W3.U.toFixed(4)} - uEvent.z; big = max(big, smoothstep(-.5, .5, q) * smoothstep(6., 1., q) * max(uSpots[i].z, step(.9, uEvent.w))); } big *= uEvent.w; run = max(run, big); }
      if (run < .3) return 0.;
      float n = w3noise(t * .62 + 3.) + (w3noise(t * 1.9) - .5) * .22, net = 1. - abs(n - .5) * 9.5; return net <= 0. ? 0. : net * uHearth.w * (1. + 2.2 * big) * smoothstep(.3, 1., run) * smoothstep(1.5, 4., d); }
    // When the front reaches a place: 0 to 1 on the island. Islets lie further out: squeezed in before 0 and after 1, they
    // still change in order, just before the first shore and just after the last.
    float w3turnAt(vec2 w) { vec2 t = w / ${W3.U.toFixed(4)}; float f = (1.3 * t.x - .7 * t.y + 13.2) / 43.8 + (w3noise(t * .45) - .5) * .10; return f < 0. ? -.13 * (1. - exp(f / .13)) : f > 1. ? 1. + .13 * (1. - exp((1. - f) / .13)) : f; }
    float w3turn(vec2 w) { return uTurn > 2. ? 1. : uTurn < -.5 ? 0. : clamp((uTurn - w3turnAt(w)) / ${SPAN}, 0., 1.); }
    // The same for surfaces, with a ragged edge like melting snow.
    float w3turnG(vec2 w) { if (uTurn > 2.) return 1.; if (uTurn < -.5) return 0.; float k = w3turn(w); return smoothstep(.22, .72, k + (w3noise(w * .16) * .6 + w3noise(w * .47) * .4 - .5) * .5 * smoothstep(0., .2, k) * smoothstep(1., .8, k)); }
    // Size of a thing that belongs to one season. side 0: it leaves, sinks as the front arrives. 1: it comes, springs up a
    // moment later. 2: stands through all seasons. Around the middle both are there, so no spot is ever bare.
    float w3swap(vec2 w, float side) { if (side > 1.5) return 1.; if (uTurn > 2. || uTurn < -.5) return (side > .5) == (uTurn > 2.) ? 1. : 0.;
      float k = clamp((uTurn - w3turnAt(w) - (w3hash(floor(w * .7)) - .5) * .09) / ${SPAN}, 0., 1.);
      if (side < .5) { float q = min(k / .68, 1.); return 1. - q * q * (3. - 2. * q); }
      float q = clamp((k - .16) / .84, 0., 1.); return q >= 1. ? 1. : 1. - exp(-4. * q) * cos(q * 7.) * (1. - q * q * q * q); }`,
    when(x, y) {
      const f = (1.3 * x - 0.7 * y + 13.2) / 43.8 + (W3.noise(x * 0.45, y * 0.45) - 0.5) * 0.1;
      return f < 0 ? -0.13 * (1 - Math.exp(f / 0.13)) : f > 1 ? 1 + 0.13 * (1 - Math.exp((1 - f) / 0.13)) : f;
    },
    // The twins of w3swap (without its scatter) and of the snow, at a tile point.
    swap(x, y, side) {
      const k = turn.at(x, y);
      if (side > 1.5) return 1;
      if (side < 0.5) {
        const q = Math.min(k / 0.68, 1);
        return 1 - q * q * (3 - 2 * q);
      }
      const q = Math.max(0, (k - 0.16) / 0.84);
      return q >= 1 ? 1 : 1 - Math.exp(-4 * q) * Math.cos(q * 7) * (1 - q ** 4);
    },
    snow(x, y) {
      const s = turn.uni.uTurnSnow.value;
      return s.x + (s.y - s.x) * W3.smooth(0.22, 0.72, turn.at(x, y));
    },
    at(x, y) {
      const f = turn.uni.uTurn.value;
      return f > 2 ? 1 : f < -0.5 ? 0 : Math.min(1, Math.max(0, (f - turn.when(x, y)) / SPAN));
    },
    // Also for another map in the same season. was: how far the front before this one had come.
    start(season) {
      turn.was = turn.uni.uTurn.value;
      turn.from = turn.to;
      turn.bFrom = turn.bTo;
      turn.to = season;
      turn.bTo = W3.biome;
      turn.stage = 'wait';
      turn.t = 0;
      turn.hold = true;
      turn.uni.uTurn.value = -1;
    },
    // The first map stands complete in the first picture.
    open(season) {
      turn.from = turn.to = season;
      turn.bFrom = turn.bTo = W3.biome;
      turn.next = null;
      turn.hold = false;
      turn.stage = 'still';
      turn.uni.uTurn.value = 9;
    },
    step(dt) {
      const f = turn.uni.uTurn;
      if (turn.stage === 'wait') {
        turn.t += dt;
        if (!turn.hold || turn.t > 2) {
          turn.stage = turn.unseen ? 'still' : 'run';
          f.value = turn.unseen ? 9 : FIRST;
        }
      } else if (turn.stage === 'run') {
        f.value += (dt * (LAST - FIRST)) / (turn.from === turn.to ? SECONDS * 0.6 : SECONDS);
        if (f.value > LAST) {
          f.value = 9;
          turn.stage = 'still';
        }
      } // quicker for another map
    },
  });

  W3.GLSL += turn.glsl;

  // ---------- baked tiling textures ----------
  const BAKE = `varying vec2 vUv;
    float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec2 h2(vec2 p) { return vec2(h1(p), h1(p + 57.3)); }
    float tn(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(h1(mod(i, per)), h1(mod(i + vec2(1, 0), per)), f.x), mix(h1(mod(i + vec2(0, 1), per)), h1(mod(i + vec2(1, 1), per)), f.x), f.y); }
    float fb(vec2 u, float per) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * tn(u * per, vec2(per)); per *= 2.; a *= .5; } return s / .97; }
    // Cells: nearest distance, distance to the border, cell id.
    vec3 cell(vec2 p, float per) { vec2 i = floor(p), f = fract(p); float a = 9., b = 9., id = 0.;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), c = mod(i + g, vec2(per)); float d = length(g + .15 + .7 * h2(c) - f);
        if (d < a) { b = a; a = d; id = h1(c + 11.7); } else if (d < b) b = d; }
      return vec3(a, b - a, id); }`;
  const BAKES = {
    // rg normal, b stone id, a stone height (0 in the gaps)
    uTexStone: `float H(vec2 u) { vec3 c = cell(u * 26. + (fb(u, 26.) - .5) * .5, 26.); return smoothstep(.05, .4, c.y) * smoothstep(.74, .3, c.x) * (.6 + .4 * c.z) * (.86 + .28 * fb(u, 90.)); }
      void main() { float e = 1. / 2048., h = H(vUv); vec3 c = cell(vUv * 26. + (fb(vUv, 26.) - .5) * .5, 26.);
        gl_FragColor = vec4(.5 + (h - H(vUv + vec2(e, 0))) * 8., .5 + (h - H(vUv + vec2(0, e))) * 8., c.z, h); }`,
    // r soft noise, g another, b brush strokes running away from the camera, a grain
    uTexNoise: `void main() { vec2 u = vUv, d = vec2(u.x - u.y, u.x + u.y);
        float s = tn(d * vec2(150., 36.), vec2(150., 36.)) * .5 + tn(d * vec2(84., 20.) + 7.3, vec2(84., 20.)) * .5;
        gl_FragColor = vec4(fb(u, 5.), fb(u + .37, 9.), s, fb(u + .71, 64.)); }`,
    // Three layers of short grass blades leaning up the screen: rg normal, b tone (dark roots, light tips), a blade id
    uTexGrass: `vec4 G(vec2 u) { vec2 d = vec2(u.x - u.y, u.x + u.y); vec4 best = vec4(0., .25, .5, 0.);
        for (int l = 0; l < 4; l++) { float L = float(l); vec2 per = vec2(74., 26.) + L * vec2(8., 4.), q = d * per + L * vec2(3.37, 7.91), i = floor(q);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = i + vec2(float(x), float(y)), k = mod(g, per); float a = h1(k + L * 31.), b = h1(k + 17.3 + L * 31.);
            vec2 v = q - g - vec2(a, b); float len = .75 + .55 * h1(k + 5.1), up = -v.y / len; if (up < 0. || up > 1.) continue;
            float w = (.42 - .4 * up) * (.7 + .5 * a), off = v.x - (b - .5) * 1.5 * up * up; if (abs(off) > w) continue;
            float z = up + L * .22 + a * .2; if (z > best.x) best = vec4(z, .3 + .7 * up, a, off / w * .5); } }
        return best; }
      void main() { vec4 g = G(vUv); vec2 n = normalize(vec2(1., -1.)) * g.w - normalize(vec2(1., 1.)) * (.35 - .3 * g.y);
        gl_FragColor = vec4(.5 + n * .5, g.y, g.z); }`,
    // rg ripple normal, b web of light, a soft foam: billows eaten by bubbles
    uTexWater: `float H(vec2 u) { return fb(u, 9.) * .75 + fb(u.yx + .31, 14.) * .5; }
      float B(vec2 u, float n) { return smoothstep(.12, .62, cell(u * n, n).x); }
      void main() { float e = 1. / 1024., h = H(vUv); vec2 w = vUv * 11. + (vec2(fb(vUv, 11.), fb(vUv + .4, 11.)) - .5) * 1.4; vec3 c = cell(w, 11.);
        vec2 q = vUv + (vec2(fb(vUv + .2, 12.), fb(vUv + .6, 12.)) - .5) * .05;
        float f = .5 + (fb(vUv + .13, 8.) - .5) * 1.5 - .20 * (1. - B(q, 34.)) - .13 * (1. - B(q + .3, 71.)) + .10;
        gl_FragColor = vec4(.5 + (h - H(vUv + vec2(e, 0))) * 28., .5 + (h - H(vUv + vec2(0, e))) * 28., 1. - smoothstep(0., .22, c.y), clamp(f, 0., 1.)); }`,
  };
  const RTS = {};
  // Draws the tiling textures. Runs again into the same targets after a lost WebGL context.
  function bake(W, uniforms) {
    const T = W.T,
      quad = new T.Mesh(new T.PlaneGeometry(2, 2)),
      cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      keep = W.renderer.getRenderTarget();
    quad.frustumCulled = false;
    for (const k in BAKES) {
      const rt =
        RTS[k] ||
        (RTS[k] = new T.WebGLRenderTarget(2048, 2048, {
          depthBuffer: false,
          generateMipmaps: true,
          minFilter: T.LinearMipmapLinearFilter,
          magFilter: T.LinearFilter,
          wrapS: T.RepeatWrapping,
          wrapT: T.RepeatWrapping,
          anisotropy: 2,
        })); // the view squeezes the ground 2:1, more would be wasted
      quad.material = new T.ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: BAKE + BAKES[k],
        depthTest: false,
        depthWrite: false,
      });
      W.renderer.setRenderTarget(rt);
      W.renderer.render(quad, cam);
      quad.material.dispose();
      uniforms[k] = { value: rt.texture };
    }
    // The view squeezes level ground 2:1 along the texture's diagonal, which would need two or more samples a read. So the
    // ground and the sea read copies that are turned by 45 degrees and squeezed the same way: one read is as sharp.
    const turned = new T.ShaderMaterial({
      uniforms: { tS: { value: null }, uHalf: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D tS; uniform float uHalf;
        vec4 at(vec2 p){ vec2 u = vec2(p.x + p.y, p.y - p.x), o = vec2(.25 / 1536.); return (textureLod(tS, u - o, 0.) + textureLod(tS, u + o, 0.)) * .5; }
        void main(){ vec2 a = vec2(.5 / 3072., .5 / 1536.), b = vec2(a.x, -a.y); // half: what the next smaller level would hold
          gl_FragColor = uHalf < 1.5 ? at(vUv) : (at(vUv - a) + at(vUv + a) + at(vUv - b) + at(vUv + b)) * .25; }`,
      depthTest: false,
      depthWrite: false,
    });
    quad.material = turned;
    for (const k in BAKES) {
      // Grass and water repeat so often that even at the closest zoom a tablet reads them at half size: the largest level
      // was 36 MB that never showed.
      const half = W.handheld && (k === 'uTexGrass' || k === 'uTexWater') ? 2 : 1,
        name = k.replace('uTex', 'uIso'),
        rt =
          RTS[name] ||
          (RTS[name] = new T.WebGLRenderTarget(3072 / half, 1536 / half, {
            depthBuffer: false,
            generateMipmaps: true,
            minFilter: T.LinearMipmapLinearFilter,
            magFilter: T.LinearFilter,
            wrapS: T.RepeatWrapping,
            wrapT: T.RepeatWrapping,
          }));
      turned.uniforms.tS.value = RTS[k].texture;
      turned.uniforms.uHalf.value = half;
      W.renderer.setRenderTarget(rt);
      W.renderer.render(quad, cam);
      uniforms[name] = { value: rt.texture };
    }
    for (const k of ['uTexGrass', 'uTexWater', 'uTexStone']) {
      RTS[k].dispose();
      delete RTS[k];
      delete uniforms[k];
    } // only their copies are read
    W.renderer.setRenderTarget(keep);
    quad.geometry.dispose();
  }

  // ---------- shaders ----------
  const S2 = (24 * Math.SQRT2).toFixed(5);
  const PARS = (W) => `
    uniform sampler2D uBasin, uMask, uTexNoise, uIsoGrass, uIsoStone, uIsoNoise, uIsoWater, uRoad, uShore, uRefl;
    // The uIso textures for level ground: read them only like this. See bake().
    vec2 sq2(vec2 u) { return vec2(u.x - u.y, u.x + u.y) * .5; }
    vec4 iso(sampler2D s, vec2 u) { return texture2D(s, sq2(u)); }
    // Colours and winter come in pairs, old season and new; season(k) mixes them for this pixel before anything is shaded.
    uniform vec3 ${HUES.flatMap((k) => [k + '_0', k + '_1']).join(', ')}, uTurnC; uniform vec2 uIceT, uLeafT;
    vec3 ${HUES.join(', ')}; float uIce, uLeaf;
    void season(float k) { ${HUES.map((k) => `${k} = mix(${k}_0, ${k}_1, k);`).join(' ')} uIce = mix(uIceT.x, uIceT.y, k); uLeaf = mix(uLeafT.x, uLeafT.y, k); }
    uniform float uSunK, uSeas, uSwell, uFlow, uRain, uTurnSea; uniform mat4 uReflM; uniform vec2 uReflS; uniform vec4 uFalls[${FALLS}];
    vec4 maskT(vec2 t) { return texture2D(uMask, (t + ${W.M}.) / vec2(${W.COLS + 2 * W.M}., ${W.ROWS + 2 * W.M}.)); }
    // r tiles to the nearest boulder, g falling water, b distance to the coast (as coast()), a the same without the wobble
    vec4 shoreT(vec2 t) { vec2 u = (t - vec2(${SH.x}., ${SH.y}.)) / vec2(${SH.w}., ${SH.h}.), q = abs(u - .5); if (max(q.x, q.y) < .495) return texture2D(uShore, u); float d = w3island(t); return vec4(1.5, 0., d, d); }
    // Texture reads inside branches: the caller sets the footprint of a tile first.
    vec2 gX, gY; vec4 gtx(sampler2D s, vec2 u, float k) { return textureGrad(s, sq2(u), sq2(gX) * k, sq2(gY) * k); }
    float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
    // Distance to the coast (tiles) with the same wobble the ground mesh has. The water's edge lies near .83.
    float coast(vec2 t) { return w3island(t) + (w3noise(t * 2.3) - .5) * .5; }
    // The world mirrored in level water at p: rgb is premultiplied by a (0 where only sky would show;
    // the scene keeps its share of sunlight in alpha, 0.1 to 1, so ten times that is coverage).
    vec4 mirror(vec3 p, vec2 bend, float blur) { vec2 u = (uReflM * vec4(p, 1.)).xy + bend * uReflS; vec4 r = vec4(0.);
      for (int i = 0; i < 4; i++) { float f = float(i) * 1.25 - 1.5; vec4 q = texture2D(uRefl, u + vec2(f * .25, f) * blur * uReflS); r += vec4(min(q.rgb, vec3(2.5)), min(1., q.a * 10.)); } return r * .25; }
    // Foam eats into its own texture: k is how much there is (0..1), tx the texture. Edges stay soft.
    float lather(float k, float tx) { return smoothstep(0., .55, k * 1.3 + tx - 1.05) * min(1., k * 2.2); }
    // Waves running up the beach. e: distance to the coast. x foam, y wet film on the sand, z the smooth hump before it breaks.
    vec3 surf(vec2 t, float e, float tx, float push) {
      float n = textureLod(uIsoNoise, sq2(t * .030), 1.).r * 2.8 + textureLod(uIsoNoise, sq2(t * .014 + .5), 0.).g * 1.8, foam = 0., wet = 0., hump = 0.;
      for (int k = 0; k < 2; k++) {
        float p = fract(uSwell * .085 + float(k) * .5 + n), in1 = 1. - min(p / .7, 1.), back = smoothstep(.68, 1., p);
        float at = mix(.70, .42, push) + 2.5 * pow(in1, 1.45) + .34 * back * back, d = e - at, live = smoothstep(.10, .46, p) * (1. - back);
        float front = smoothstep(-.035, .05, d);
        foam = max(foam, front * exp(-max(d, 0.) / mix(.62, .16, in1)) * live);
        foam = max(foam, .55 * smoothstep(.55, .75, p) * (1. - smoothstep(.8, 1., p)) * smoothstep(-.05, .2, d) * exp(-max(d, 0.) * .9));   // lace left on the back wash
        hump += exp(-pow((d - .10) / .20, 2.)) * smoothstep(.02, .22, p) * (1. - smoothstep(.34, .60, p));
        wet = max(wet, front * smoothstep(.45, .6, p) * (1. - .8 * back));
      }
      return vec3(lather(foam * push, tx), wet, hump * push); }
    // Rings where raindrops land: xy slope, z brightness.
    vec3 drops(vec2 t, float s) { vec3 o = vec3(0.); for (int k = 0; k < 2; k++) { vec2 q = t * s * (1. + .37 * float(k)) + float(k) * 7.7, i = floor(q), f = fract(q); float h = w3hash(i + 5.1 * float(k)), c = uTime * (.9 + .5 * h) + h * 17.; vec2 g = i + floor(c) * 3.1;
        vec2 v = f - .3 - .4 * vec2(w3hash(g), w3hash(g + 9.3)); float r = length(v), a = fract(c), w = (r - a * .34) / .035, b = exp(-w * w) * (1. - a) * step(.25, w3hash(g + 2.2)); o += vec3(v / max(r, .01) * b, b); } return o; }
    vec3 bumpN; float rough1;
    // Fire under a crust. q: tiles, already moving. x how hot (0 crust .. 1 white), y the crust's own relief.
    vec2 lava(vec2 q, float speed) { vec4 a = iso(uIsoStone, q * .085 + vec2(uTime * .0016, uTime * .0011) * speed), n = iso(uIsoNoise, q * .11 - uTime * .0022 * speed), f = iso(uIsoNoise, q * .47 + uTime * .003 * speed), b = iso(uIsoStone, q * .21 + (n.rg - .5) * .05 + vec2(uTime * .0023, uTime * .0019) * speed);
      float seam = 1. - smoothstep(.02, .34, a.a + (f.g - .5) * .16), fine = 1. - smoothstep(.0, .20, b.a), open = smoothstep(.50, .66, n.r * .75 + n.g * .3);
      return vec2(clamp(max(seam, .75 * fine * (.35 + .65 * open)) + open * .34 * (.5 + .8 * f.r) + .10 * sin(uTime * .7 + n.g * 20.) * seam, 0., 1.), a.a * .6 + b.a * .4 + f.a * .15); }
    vec3 fire(float h) { return mix(mix(vec3(.10, .006, .0), vec3(1.55, .20, .015), smoothstep(.05, .5, h)), vec3(2.9, 1.15, .18), smoothstep(.58, 1.08, h)) * smoothstep(.03, .3, h); }
    // The gleam that runs out from the old hall along the gold in the joints.
    float goldAt(vec2 t, float n) { return pow(max(sin(distance(t, uHearth.xy) * .55 - uTime * .5 + n * 1.5), 0.), 6.); }
    // Laid marble in the frame of the tiles: x joint, y a number of the slab, z veins.
    vec3 slabs(vec2 q) { float row = floor(q.y); q.x += .5 * mod(row, 2.); vec2 i = vec2(floor(q.x), row), f = fract(q), e = min(f, 1. - f); vec4 n = iso(uIsoNoise, q * .17 + w3hash(i) * 3.), m = iso(uIsoNoise, q * .45 + w3hash(i + 3.));
      return vec3(1. - smoothstep(.015, .055, min(e.x, e.y) + (m.a - .5) * .03), w3hash(i + 7.7), pow(1. - abs(n.g - m.r * .4 - .3) * 2., 14.) + .5 * pow(1. - abs(n.r + m.g * .3 - .65) * 2., 22.)); }`;
  // First lines of every surface. uSnow here is this module's own, it follows the front (the core's fades everywhere at once).
  const HERE =
      'float sk = w3turnG(vW3P.xz), thaw = w3thaw(vW3P.xz), cold = mix(uTurnSnow.x, uTurnSnow.y, sk), uSnow = cold * (1. - thaw); season(sk); vec3 vein = vec3(0.); float ebb = .5 + .5 * sin(uTime * .1);',
    FAR =
      'float sk = uTurnSea, ebb = .5 + .5 * sin(uTime * .1), uSnow = mix(uTurnSnow.x, uTurnSnow.y, sk); season(sk);';
  const NORMAL = 'normal = w3viewN(bumpN); roughnessFactor = rough1;';

  const GROUND = `
    vec2 t = vW3P.xz / ${S2};
    float y = vW3P.y, own = vG.x, e = vG.y;
    vec4 n1 = iso(uIsoNoise, t * .061), n2 = iso(uIsoNoise, t * .19 + .3), n3 = iso(uIsoNoise, t * .43);
    vec2 wob = (vec2(n2.g, n2.r) - .5) * .34 + (vec2(n3.g, n3.r) - .5) * .16;
    vec4 mk = maskT(t + wob);
    vec3 N = normalize(vW3N), film = vec3(0.); rough1 = .95;
    vec2 atRoad = (t - vec2(${ROAD.x}., ${ROAD.y}.)) / vec2(${ROAD.w}., ${ROAD.h}.);

    // Gentle rolls in the lawn: only the light shows them, the height stays level for building.
    vec2 roll = (texture2D(uBasin, ((t - vec2(${X0}, ${Y0})) * ${D}. + .5) / vec2(${NX}., ${NY}.)).ba - .5) * .24;

    // Lawn: broad drifts of tone, darker clover patches, sunny patches, brush strokes.
    vec3 g = mix(uGrassB, uGrassA, smoothstep(.35, .65, n1.r));
    g = mix(g, uGrassD, .55 * smoothstep(.5, .72, n2.g * .6 + n1.g * .4));
    g = mix(g, uGrassL, .4 * smoothstep(.52, .74, n2.r * .5 + n1.a * .1 + n1.r * .4));
    vec4 gb = iso(uIsoGrass, t * .2 + (n2.rg - .5) * .03);
    g = mix(g, mix(uGrassD, uGrassL, gb.a), .22);                          // every blade its own green
    g *= (.42 + .78 * gb.b) * (.84 + .3 * n3.g);
    g = mix(g, g * g * 1.25, .3);
    g *= 1. + clamp(dot(roll, vec2(-.73, .68)) * 3.2, -.22, .26);
    vec2 bump = (vec2(n3.r, n3.b) - .5) * .4 + (gb.xy - .5) * .9 * (1. - uSnow * .8) + roll * 5.;
    // Snow over the lawn: drifts with blue hollows, grass showing through where it is thin.
    float thin = smoothstep(.56, .72, n2.r * .55 + n3.b * .3 + n1.g * .2 + gb.b * .16 - .08);
    vec3 snow = mix(vec3(.50, .60, .80), vec3(.74, .79, .88), smoothstep(.3, .7, n1.r * .5 + n2.g * .5)) * (.94 + .1 * n3.a);
    snow *= 1. + clamp(dot(roll, vec2(-.73, .68)) * 2.4, -.16, .16);
    snow += vec3(.5, .45, .4) * step(.985, w3hash(floor(t * 60.))) * step(.6, n3.a) * uSunK;   // crystals
    float sn = uSnow * (1. - .7 * thin);
    // Round the lantern the grass of spring is already there, with the first crocuses.
    if (thaw * cold > .01) { g = mix(g, mix(vec3(.11, .26, .05), vec3(.36, .56, .12), gb.b * .7 + n3.r * .4) * (.75 + .5 * n2.g), thaw * cold);
      vec2 q = t * 7.; vec2 i = floor(q); float h = w3hash(i + 2.3); vec2 f = fract(q) - .5 - (vec2(w3hash(i + 5.), w3hash(i + 9.)) - .5) * .6; g = mix(g, h > .5 ? vec3(.46, .22, .80) : vec3(.95, .72, .16), smoothstep(.17, .10, length(f)) * step(.80, w3hash(i + 13.)) * smoothstep(.4, .8, thaw) * cold); }

    // Worn grass and dust beside the road.
    float wear = smoothstep(.06, .5, vG.w + (n3.g - .5) * .35), bald = smoothstep(.50, .64, n2.g * .55 + n3.r * .45) * smoothstep(.02, .22, vG.w);
    g = mix(g, mix(uPathRim, uPath, .35) * .8, max(wear * .5, bald * .5));
    sn *= 1. - .30 * wear;
    // Fire near by: the snow is gone round it and the soil is burnt.
    float heat = uKind.x > .01 ? uKind.x * smoothstep(.015, .30, vG.z + (n3.g - .5) * .08) : 0.;
    if (heat > 0.) { sn *= 1. - smoothstep(.0, .5, heat); g = mix(g, uSoil * (.7 + .5 * n3.g), smoothstep(.1, .8, heat)); }
    // Volcanic ground: ash and clinker between thin grass, cracked where it cooled.
    if (uKind.y > .01) { vec4 ck = iso(uIsoStone, t * .16 + (n2.rg - .5) * .06), cl = iso(uIsoStone, t * .55 + .3); float ash = smoothstep(.40, .60, n2.r * .5 + n1.g * .3 + n3.b * .2) * uKind.y;
      vec3 ac = mix(uRockA, uRockB, .25 + .5 * n1.r) * (.72 + .36 * n3.g) * (.88 + .22 * ck.b); ac = mix(ac, uRockB * (.7 + .8 * cl.b), .6 * smoothstep(.28, .46, cl.a) * step(.62, cl.b)); ac *= 1. - .42 * (1. - smoothstep(.0, .13, ck.a)) * smoothstep(.45, .6, n1.g * .6 + n2.g * .4);
      // Fire walks through the cracks far below: a slow wave of ember light that comes from the mountain.
      vein = fire(.62 * (1. - smoothstep(.0, .15, ck.a)) * smoothstep(.44, .58, n1.g * .6 + n2.g * .4) * smoothstep(.1, 1., sin(uTime * .42 - (t.x * .5 + t.y * .28) + n1.r * 5. - uEvent.x * uTime * 1.2) + uEvent.x * .7)) * uKind.y * (.75 + 1.1 * uEvent.x);
      g = mix(g, ac, ash * .85); bump = mix(bump, (cl.xy - .5) * 1.2 * step(.62, cl.b) + (ck.xy - .5) * .8, ash * (1. - uSnow * .7)); }
    // The floor of a hall that is gone: slabs lie in the grass, whole near its middle, scattered further out.
    if (uKind.z > .01) { vec3 s1 = slabs(t * 1.5 + (n1.rg - .5) * .03); float lie = uKind.z * step(.52, .62 * iso(uIsoNoise, (floor(t * 1.5) + .5) / 1.5 * .043 + .2).r + .38 * s1.y + .12 * own) * (1. - s1.x) * smoothstep(.36, .5, n3.g * .4 + n2.r * .35 + .22 + .1 * own);
      vec3 mc = mix(uRockA, uStratB, .5 + .5 * s1.y) * (.74 + .22 * n3.g + .14 * n1.r); mc = mix(mc, mix(uStone, vec3(.86, .62, .34), .45), clamp(s1.z, 0., 1.) * .45); mc *= .86 + .26 * fract(s1.y * 7.);
      // The mortar was gold once. A gleam runs out from the hall through every joint that is left.
      float gleam = goldAt(t, n1.r), near = step(.52, .62 * iso(uIsoNoise, (floor(t * 1.5) + .5) / 1.5 * .043 + .2).r + .38 * s1.y + .12 * own); vein = vec3(1., .50, .13) * uKind.z * gleam * near * (s1.x * .55 + clamp(s1.z, 0., 1.) * .16) * (1. - .5 * uSnow);
      g = mix(g, mc, lie * .9); bump = mix(bump, vec2(s1.y - .5, fract(s1.y * 5.) - .5) * .22, lie); rough1 = mix(rough1, .48, lie * (1. - uSnow)); sn *= 1. - .25 * lie; }
    // Tidal flats: pans of wet mud and salt between the grass, outside the fence.
    if (uKind2.x > .01) { float pan = uKind2.x * (1. - smoothstep(.1, .6, own)) * smoothstep(.575 - .035 * ebb, .625 - .035 * ebb, n1.g * .45 + n2.r * .45 + n3.g * .1), rim = pan * (1. - pan) * 4.;
      vec3 mud = mix(uSand * .66, uSeaShal * .55, .35) * (.8 + .4 * n3.g); g = mix(g, mud, pan); g = mix(g, uSand * 1.02, rim * .5); rough1 = mix(rough1, .13, pan * (1. - uSnow)); bump *= 1. - .85 * pan; film += pan * (1. - uSnow) * mix(uSkyC * .08, uSeaShal * .16, ebb * smoothstep(.4, .9, pan)); }   // the tide fills them and leaves again
    // Old forest: cushions of moss, brown leaf mould in the hollows.
    if (uKind2.y > .01) { float ms = uKind2.y * smoothstep(.50, .62, n2.r * .5 + n1.r * .3 + n3.r * .2), mould = uKind2.y * smoothstep(.54, .66, n1.g * .5 + n2.g * .5);
      g = mix(g, uMoss * (.62 + .62 * n3.a) * (.75 + .5 * n3.r), ms * .6); g = mix(g, mix(uSoil, uPathRim, .5) * (.85 + .7 * gb.a), mould * .55 * (1. - .5 * own)); vein = vec3(.10, .62, .30) * w3root(vW3P.xz) * .6; }
    // Along the cliff no tufts grow, so the bare turf takes the brighter tone of the meadow behind it.
    float brim = smoothstep(-.85, -.3, e) * smoothstep(-2.6, -1.2, y);
    g = mix(g, mix(g, mix(uGrassA, uGrassL, .45) * (.52 + .5 * gb.b), .5), brim * .9);
    vec3 col = mix(g, snow, sn);

    // Road: packed dirt, flagstones, wheel ruts, prints, moss, grass creeping over ragged edges.
    vec3 gold = vec3(0.); float pm = mk.r + (n3.g - .5) * .3, p = 0.;
    if (pm > .19) { pm -= (iso(uIsoGrass, t * .27 + .4).b - .5) * .34 * smoothstep(.40, .62, n3.r * .5 + n2.g * .5); p = smoothstep(.36, .47, pm); } // the grass takes or gives .17 at most
    if (p > 0.) {
      vec4 road = texture2D(uRoad, atRoad);   // r wheel ruts, g prints, b trodden middle
      float mid = min(road.b * 1.7, 1.), hill = max(1. - smoothstep(.5, .92, pm), 1. - smoothstep(.0, .5, mid) * 1.3);   // 1 at the verge, 0 in the middle
      hill = clamp(hill, 0., 1.);
      vec2 sq = t + (n2.rg - .5) * .25;
      vec4 st = iso(uIsoStone, sq * .2), big = iso(uIsoStone, sq.yx * .118 + .31);
      float slab = smoothstep(.60, .66, n1.g * .4 + n2.g * .25 + big.b * .34) * smoothstep(.16, .30, big.a);
      float where = smoothstep(.53, .64, n2.r * .62 + st.b * .42 - road.r * .10) * (1. - slab), stone = smoothstep(.20, .40, st.a) * where;
      float rut = road.r * (1. - .7 * max(slab, stone)), mark = road.g * (1. - max(slab, stone));
      vec3 dirt = uPath * (.80 + .34 * n2.g + .12 * (n3.a - .5)) * mix(vec3(.93, .9, .9), vec3(1.05, 1.02, .97), n1.g);
      dirt = mix(dirt, uPathRim, .22 * smoothstep(.55, .8, n3.r));
      dirt *= 1. + .10 * road.b * (1. - rut);                                // pale and dusty where feet pass
      dirt = mix(dirt, uPathRim * 1.1, rut * .62) * (1. - .22 * mark);
      dirt *= 1. - .3 * where * (1. - smoothstep(.0, .3, st.a));
      vec3 cob = mix(uStone, mix(uRockA, uStratB, st.b), .35) * (.74 + .46 * fract(st.b * 7.3)) * (.92 + .16 * n3.a);
      vec3 flag = mix(uStone, mix(uRockA, uStratA, fract(big.b * 5.1)), .32) * (.80 + .34 * fract(big.b * 9.7)) * (.86 + .28 * n3.g);
      dirt = mix(dirt, cob, stone * .85); dirt = mix(dirt, flag, slab * .9);
      vec4 gr = iso(uIsoStone, t * .62 + .17);                         // small gravel between the stones
      float grav = smoothstep(.3, .5, gr.a) * step(.45, gr.b) * (1. - stone) * (1. - slab) * (1. - rut * .8);
      dirt = mix(dirt, uStone * (.62 + .5 * gr.b), grav * .5);
      dirt *= 1. - .25 * (1. - smoothstep(.0, .25, gr.a)) * (1. - max(stone, slab)) * step(.45, gr.b);
      float joint = max(where * (1. - smoothstep(.05, .22, st.a)), slab * (1. - smoothstep(.2, .42, big.a)));
      dirt = mix(dirt, uMoss * (.55 + .7 * n3.a), .6 * joint * smoothstep(.42, .58, n1.a * .2 + n3.g * .5 + n1.r * .3) * (1. - uSnow));   // moss in the joints
      dirt = mix(dirt, uMoss * .8, .4 * max(stone, slab) * smoothstep(.56, .68, n3.r * .6 + n1.g * .4) * smoothstep(.1, .7, hill) * (1. - uSnow));
      dirt = mix(dirt, uPathRim, .5 * hill * hill);
      float pave = 0.; vec3 sl = vec3(0.);
      if (uKind.z > .01) { sl = slabs(t * 2. + .25); pave = uKind.z * (1. - sl.x) * step(.16 + .5 * hill, fract(sl.y * 3.7)); vec3 mc = mix(uStone, uRockA, .55 * step(.5, sl.y)) * (.80 + .26 * n3.g); mc = mix(mc, vec3(.80, .52, .24), clamp(sl.z, 0., 1.) * .5); dirt = mix(dirt, mc * (.88 + .2 * fract(sl.y * 9.)) * (1. - .2 * mark), pave * .94); dirt *= 1. - .45 * uKind.z * sl.x; gold = vec3(1., .46, .10) * uKind.z * sl.x * goldAt(t, n1.r) * (1.5 - .9 * uSnow) * (1. - .6 * hill); }
      if (uKind2.x > .01) dirt = mix(dirt, uStratB * 1.08, uKind2.x * .7 * smoothstep(.3, .45, gr.a) * step(.82, gr.b));   // shells
      vec2 rb = (st.xy - .5) * 2. * where + (big.xy - .5) * 2.6 * slab + (gr.xy - .5) * .8 * step(.45, gr.b) * (1. - max(stone, slab)) + (vec2(n3.g, n3.r) - .5) * .6;
      rb += vec2(dFdx(road.r + .6 * road.g), dFdy(road.r + .6 * road.g)).x * vec2(.7, -.7) * 1.2;
      float rr = mix(.95, .8, max(stone, slab)); if (pave > 0.) { rb = mix(rb, vec2(sl.y - .5, fract(sl.y * 5.) - .5) * .3 + (n3.rg - .5) * .2, pave); rr = mix(rr, .42, pave); }
      // Winter: drifts creep in from the verge, the middle is trodden to slush, ruts hold dark meltwater.
      if (uSnow > .01) {
        float tread = clamp(rut * .55 + mark * .5, 0., 1.), lay = (1. - mid) * .92 + (n2.g - .5) * 1.5 + (n3.g - .5) * .9 - tread * .34 - .16 - .26 * uKind.z;   // the Throne's pale paving is swept: under drifts nobody would find it
        float drift = smoothstep(.36, .62, lay), slush = smoothstep(.0, .34, lay + .25) * (1. - drift);
        vec3 mush = mix(vec3(.17, .15, .165), vec3(.40, .42, .50), smoothstep(.35, .7, n3.g * .6 + n3.a * .4)) * (1. - .35 * max(rut, mark));
        dirt = mix(dirt, dirt * vec3(.62, .60, .66), uSnow * .75);
        dirt = mix(dirt, mush, uSnow * .72 * slush * (1. - .4 * max(stone, slab)));
        dirt = mix(dirt, snow * mix(vec3(.72, .74, .82), vec3(1.), smoothstep(.45, .85, lay)) * (1. - .30 * mark - .16 * rut), min(1., uSnow * 1.2) * drift);
        rb = mix(rb, (vec2(n3.r, n3.b) - .5) * 1.2 + vec2(.5, -.5) * dFdx(lay) * 2., uSnow * drift);
        rr = mix(rr, .28, uSnow * slush * rut);
        p = max(p - uSnow * .5 * drift * (1. - mid), 0.);
        dirt *= mix(vec3(1.), vec3(.60, .50, .50), uKind.z * uSnow * (1. - .6 * drift));   // and darker and warmer than the violet snow beside it
      }
      // Rain: dark and shining, puddles in the ruts and hollows that mirror what stands around them.
      if (uWet > .01) {
        float low = rut * .20 + n1.r * .35 + n2.r * .55 + road.b * .05 - max(stone, slab) * .10, pud = smoothstep(.565, .60, low + .035 * uWet) * uWet * smoothstep(.9, .4, hill);
        dirt *= mix(1., .66, uWet); rr = mix(rr, .42, uWet);
        vec3 dr = drops(t, 5.5) * uRain; vec4 m = mirror(vec3(vW3P.x, -1.8, vW3P.z), dr.xy * 5. + (n3.rg - .5) * 1.5, 1.);
        dirt = mix(dirt, dirt * .35 + uSkyC * .05, pud); film = pud * p * (uSkyC * .20 * (1. - m.a) + m.rgb * .55 + dr.z * .16);
        rb = mix(rb, dr.xy * .8, pud); rr = mix(rr, .08, pud);
      }
      // Fallen leaves in autumn, petals in spring, thickest along the verge.
      if (uLeaf > .01) for (int k = 0; k < 2; k++) {
        vec2 q = t * (6.5 + 2.3 * float(k)) + float(k) * 3.7, i = floor(q); float h = w3hash(i + 1.7), a = h * 6.283; vec2 f = fract(q) - .5 - (vec2(w3hash(i + 4.), w3hash(i + 8.)) - .5) * .5;
        f = vec2(f.x * cos(a) + f.y * sin(a), f.y * cos(a) - f.x * sin(a)); float l = f.x / .30, leaf = smoothstep(.02, -.02, abs(f.y) - .13 * (1. - l * l)) * step(abs(l), 1.) * step(1. - uLeaf * (.12 + .75 * hill * smoothstep(.35, .6, n2.g)), w3hash(i + 13.));
        dirt = mix(dirt, mix(uLeafA, uLeafB, w3hash(i + 21.)) * (.72 + .5 * smoothstep(-.1, .1, f.y)) * (1. - .3 * smoothstep(.015, .0, abs(f.y))), leaf); }
      col = mix(col, dirt, p);
      bump = mix(bump, rb, p);
      rough1 = mix(rough1, rr, p);
    }

    // Banks: damp sand and pebbles round the ponds, dark mud under water.
    float bank = smoothstep(.14, .36, vG.z + (n3.g - .5) * .2) * (1. - p * .7);
    if (bank > 0.) {
      vec4 st = iso(uIsoStone, t * .3 + .4);
      float peb = smoothstep(.25, .45, st.a) * step(.52, st.b);
      vec3 b = uSand * (.62 + .34 * n3.g);
      b = mix(b, uRockA * (.6 + .7 * st.b), peb);
      b = mix(b, uMoss * .7, .5 * smoothstep(.52, .64, n2.g * .6 + n3.r * .4) * (1. - uSnow));
      b *= mix(1., .55, smoothstep(-.6, -3.6, y));
      b = mix(b, snow, uSnow * .5 * smoothstep(-2.4, -.4, y));
      b *= mix(vec3(1.), vec3(.35, .5, .55), smoothstep(-4., -9., y));
      if (uKind.x > .01) { float ck = 1. - smoothstep(.0, .16, iso(uIsoStone, t * .21).a); b = mix(b, uSoil * (.45 + .5 * st.b) , uKind.x); film += uKind.x * bank * fire(ck * smoothstep(-.2, -2.6, y + (n3.g - .5) * 2.) * .72) * .9; }   // burnt rim, fire in its cracks
      col = mix(col, b, bank);
      bump = mix(bump, (st.xy - .5) * 1.4 * step(.52, st.b), bank);
      rough1 = mix(rough1, .4, bank * smoothstep(-1.6, -3.4, y));
    }

    // A very faint tile grid on free lawn the player owns.
    vec2 gd = abs(fract(t - .5) - .5), gw = max(fwidth(t), vec2(.012));
    float line = max(1. - smoothstep(gw.x * .5, gw.x * 1.6, gd.x), 1. - smoothstep(gw.y * .5, gw.y * 1.6, gd.y));
    float open = own * (1. - p) * (1. - bank);
    col *= 1. - .2 * line * open * smoothstep(.3, .6, n3.g + .2);

    // Below the turf: bare earth behind the cliff, then the beach and its swash.
    float edge = smoothstep(-1.2, -3.2, y) * smoothstep(-.3, -.06, e);
    if (edge > 0.) {
      vec4 st = iso(uIsoStone, t * .47 + .2), st2 = iso(uIsoStone, t * .8);
      vec3 sand = uSand * (.82 + .22 * n3.a + .20 * (n2.g - .5) + .05 * sin((e * 26. + n3.r * 9.)));
      sand = mix(sand, mix(uRockA, uRockB, st.b) * (.8 + .5 * fract(st.b * 7.)), smoothstep(.24, .42, st.a) * step(.55, st.b) * smoothstep(.50, .62, n2.r * .6 + n3.g * .4));       // shingle
      sand = mix(sand, mix(uStratB, uRockB, step(.5, fract(st2.b * 11.))), smoothstep(.3, .45, st2.a) * step(.82, st2.b) * .8);           // shells
      sand = mix(sand, uSoil * .8, .55 * smoothstep(.05, .0, abs(e - .56 + (n3.g - .5) * .22)) * smoothstep(.42, .6, n3.r));              // weed left by the tide
      sand = mix(sand, snow, uSnow * .92 * smoothstep(.86, .62, e + (n3.g - .5) * .25));
      float tx = iso(uIsoWater, t * .23).a; vec3 sf = surf(t, e, tx, mix(.55 + .45 * uSeas, .35, uIce));
      float damp = max(smoothstep(.56, .72, e + (n3.g - .5) * .12), sf.y);
      sand *= mix(1., .56, damp); sand = mix(sand, sand * mix(vec3(1.), uSeaShal, .5) * 1.3, smoothstep(.88, 1.1, e));
      sand = mix(sand, uFoam * .9, sf.x);
      vec4 fz = shoreT(t); sand = mix(sand, uFoam * .85, .7 * smoothstep(.25, .8, fz.g + (tx - .5) * .7));
      vec3 dirt = uSoil * (.5 + .4 * n3.g);
      float bch = smoothstep(-19., -25., y);
      col = mix(col, mix(dirt, sand, bch), edge);
      bump = mix(bump, (st.xy - .5) * step(.72, st.b) + (n3.rg - .5) * .3, edge);
      rough1 = mix(rough1, mix(.9, .22, damp * (1. - sf.x)), edge * bch);
    }

    // Land not bought yet is a touch deeper in the same hue; the fence and the mown lawn tell the rest. A wide, ragged blend.
    float off = (1. - smoothstep(.14, .86, own + (n2.g - .5) * .45 + (n3.r - .5) * .2)) * (1. - .7 * edge);
    col = mix(col, col * uOff, off);
    if (heat > 0.) film += vec3(1., .26, .04) * heat * heat * .17 * (.88 + .12 * sin(uTime * 1.3 + n1.r * 30.)) * (1. - p * .5);
    film += gold * p + vein * (1. - p) * (1. - bank) * (1. - .55 * own) * (1. - smoothstep(-.8, -.3, e)); // ember and root light never on the road, faint where towers stand
    diffuseColor.rgb = max(col, 0.);
    bumpN = N + vec3(bump.x, 0., bump.y);
    // The front itself: a breath of light in the colour of the coming season.
    if (uTurn < 2.) { float q = w3turn(vW3P.xz), b = smoothstep(0., .3, q) * smoothstep(.8, .3, q); film += uTurnC * b * (.35 + 1.3 * smoothstep(.45, .7, n3.r) * n3.a) * (1. - edge); }`;

  // Two ripple layers sliding over each other: normal in xy, web of light in z.
  const RIPPLE = `vec3 ripple(vec2 t, float s, float v) {
      vec4 a = iso(uIsoWater, t * s + vec2(uTime * .013, uTime * .009) * v), b = iso(uIsoWater, t.yx * s * 1.37 + vec2(-uTime * .011, uTime * .014) * v);
      return vec3(a.xy + b.xy - 1., min(a.z, b.z) + a.z * b.z); }`;

  // Sparks: soft dashes lying across the screen, each twinkling on its own clock.
  const SPARK = `float spark(vec2 t, float s, float many) {
      vec2 q = vec2(t.x - t.y, (t.x + t.y) * .5) * s * vec2(.5, 1.); vec2 i = floor(q), f = fract(q) - .5;
      float h = w3hash(i + 3.7); vec2 o = (vec2(w3hash(i + 9.1), w3hash(i + 21.3)) - .5) * .6;
      float tw = pow(max(0., sin(uTime * (1.1 + h * 1.6) + h * 40.)), 5.), d = length((f - o) * vec2(1., 2.4));
      return smoothstep(1. - many, 1.02 - many, w3hash(i + 31.9)) * tw * smoothstep(.17, .02, d / (.35 + .65 * tw)); }`;

  // The bed seen through the water: rippled sand and pebbles, bent by the surface, lit by a moving web of light.
  const BED = `vec3 bed(vec2 t, vec2 bend, float deep, float web) {
      vec2 q = t + bend; vec4 st = gtx(uIsoStone, q * .27, .27), a = gtx(uIsoNoise, q * .43, .43);
      vec3 c = uSand * (.62 + .4 * a.g + .10 * sin((q.x + q.y * 1.7) * 26. + a.r * 14.));
      c = mix(c, mix(uRockB, uRockA, st.b) * 1.1, smoothstep(.22, .4, st.a) * step(.5, st.b));
      c *= .75 + .5 * smoothstep(.0, .2, st.a);
      return c * (1. + 1.6 * web * smoothstep(1., .1, deep)); }`;

  const POND = `
    vec2 t = vW3P.xz / ${S2};
    vec2 bs = texture2D(uBasin, ((t - vec2(${X0}, ${Y0})) * ${D}. + .5) / vec2(${NX}., ${NY}.)).rg;   // r depth of the bed (0..1), g the same, blurred wide
    gX = dFdx(t); gY = dFdy(t); float m = (bs.r - .318) / .682; if (m < -.12) discard;
    vec4 n = iso(uIsoNoise, t * .19), nf = iso(uIsoNoise, t * .5);
    vec3 rp = ripple(t, .22, 1.); rp.xy += ripple(t, .55, 1.6).xy * .5;
    vec3 dr = vec3(0.); if (uRain > .01) dr = drops(t, 4.6) * uRain;
    float depth = smoothstep(.0, 1., m) * (.45 + .55 * smoothstep(.4, .85, bs.g + (n.r - .5) * .25));
    vec3 c = mix(mix(uShallow, uSeaShal, .6), mix(uMid, uSeaShal, .3), smoothstep(.0, .5, depth)); c = mix(c, mix(uDeep, uSeaMid, .55), smoothstep(.4, 1., depth) * .9);
    c *= .95 + .35 * n.g;
    c = mix(bed(t, rp.xy * .10 * (.3 + depth) + vec2(-.12) * depth, depth, rp.z) * mix(vec3(1.), uSeaShal * 1.7, smoothstep(0., .5, depth)), c, 1. - exp(-depth * 5.));
    c += uShallow * rp.z * .10;
    // Foam: a thin soft line lapping at the bank.
    float lap = m + (nf.g - .5) * .20 + sin(uTime * .8 + n.r * 14.) * .03, tx = iso(uIsoWater, t * .4 + uTime * .004).a;
    float foam = lather(.8 * smoothstep(.20, .02, lap), tx) * (1. - uIce); c = mix(c, uFoam * .9, foam * .8);
    float al = smoothstep(-.02, .06, m); al = max(al, foam * .9);
    // Ice: pale plates, white cracks, snow blown in from the rim.
    vec4 ck = iso(uIsoStone, t * .031 + (n.rg - .5) * .02), ck2 = iso(uIsoStone, t * .083 + .3 + (n.gr - .5) * .02);
    float crack = (1. - smoothstep(.0, .10, ck.a)) + .4 * (1. - smoothstep(.0, .07, ck2.a)) * smoothstep(.45, .6, n.g);
    vec3 ice = mix(vec3(.52, .72, .84), vec3(.26, .50, .68), depth * (.55 + .5 * n.r)) * (.9 + .2 * ck.b);
    ice = mix(ice, vec3(.86, .94, 1.), clamp(crack, 0., 1.) * .75);
    float dust = max(1. - smoothstep(.0, .5, m + (nf.g - .5) * .6), .8 * smoothstep(.54, .68, n.r * .7 + nf.r * .3)); ice = mix(ice, vec3(.78, .84, .93), dust);
    c = mix(c, ice, uIce); al = mix(al, 1., uIce);
    float off = 1. - smoothstep(.2, .8, maskT(t).b);
    c = mix(c, mix(vec3(lum(c)), c, .85) * vec3(.80, .86, .94), off * .5);
    // The world upside down in it.
    vec4 mi = mirror(vW3P, (rp.xy * 26. + dr.xy * 10.) * (1. - .85 * uIce), mix(1.6, 2.6, uIce)); float mk = mix(.62, .30 * (1. - dust), uIce) * smoothstep(.0, .22, m) * (1. - foam);
    float cl = smoothstep(.5, .72, iso(uIsoNoise, t * .05 + rp.xy * .04 + uTime * .0025).r);
    c = c * (1. - mk * mix(.45, .95, mi.a)); c = max(c, 0.);
    diffuseColor = vec4(c, al);
    rough1 = mix(.16, .3, uIce); rough1 = mix(rough1, .9, foam);
    vec2 rn = rp.xy * mix(.5, .05, uIce) + (ck.xy - .5) * .3 * uIce + dr.xy * .8;
    bumpN = vec3(rn.x, 1., rn.y);
    float gl = spark(t, 4.2, .26) * smoothstep(.1, .3, m) * (1. - uIce) * (1. - off * .6);
    vec3 hot = vec3(0.); float lk = uKind.x;   // uEvent.x: an eruption
    if (lk > .01) { vec2 lv = lava(t, 1.); lv.x += uEvent.x * (.16 + .14 * sin(uTime * 2.3 + t.x + t.y * 1.7)); float rim = smoothstep(.22, .0, m + (nf.g - .5) * .12), h = clamp(lv.x + .10 * (1. - depth) - rim * .5, 0., 1.);
      vec3 crust = mix(vec3(.035, .026, .030), vec3(.13, .10, .105), lv.y) * (.7 + .6 * nf.a); diffuseColor = mix(diffuseColor, vec4(crust, smoothstep(-.06, .05, m)), lk); hot = fire(h) * (1. - .5 * rim) + vec3(.16, .022, .0) * depth;
      rough1 = mix(rough1, .85, lk); bumpN = mix(bumpN, vec3((nf.r - .5) * 1.4, 1., (nf.g - .5) * 1.4), lk); }
    glint = uGlint * gl * 1.8 * uSunK + mk * (mi.rgb * .9 + uSkyC * (1. - mi.a) * (.16 + .22 * cl) * (.45 + .55 * uSunK)) + dr.z * vec3(.12, .15, .18);
    glint = mix(glint, hot, lk);`;

  const SEAFRAG = `
    vec2 t = vW3P.xz / ${S2};
    gX = dFdx(t); gY = dFdy(t);
    vec4 sh = shoreT(t); float e = sh.b, sd = max(sh.a, 0.), rk = sh.r;
    float away = -(t.x - 11. + t.y - 8.) * .7071, side = (t.x - t.y - 3.) * .7071;   // up the screen, across the screen
    vec4 n = iso(uIsoNoise, t * .023 + uTime * .0006), nf = iso(uIsoNoise, t * .11 - uTime * .002);
    float open = smoothstep(.9, 4.2, e);
    // Swells: five long wave trains, bent and grouped so no two crests match. h.z height, h.xy slope.
    vec3 h = vec3(0.); { float grp = .55 + .9 * smoothstep(.3, .7, iso(uIsoNoise, t * .017 - uTime * .0016).g), bend = (n.r - .5) * 7. + (nf.g - .5) * 1.2;
      for (int i = 0; i < 5; i++) { float f = float(i), a = .20 + (f - 2.) * .27 * (mod(f, 2.) * 2. - 1.), L = 4.0 * pow(.68, f), k = 6.2832 / L; vec2 d = vec2(cos(a), sin(a));
        float ph = dot(d, t) * k - uSwell * .62 * sqrt(k) + bend * (1. + .35 * f) + f * 1.9, w = pow(.62, f) * exp(sin(ph) - 1.); h.z += w; h.xy += d * w * cos(ph) * k * .42; }
      float amp = grp * mix(.16, 1., open) * mix(.42, 1.25, uSeas); h *= amp; }
    vec3 rp = ripple(t, .085, .8 + uSeas), r2 = ripple(t, .27, 1.5 + uSeas), dr = vec3(0.); if (uRain > .01) dr = drops(t, 3.4) * uRain;
    // Depth: turquoise lagoon, reef, then deep blue.
    float shelf = exp(-max(sd - .75 + (n.g - .5) * 1.3 + (nf.r - .5) * .5, 0.) * mix(.92, .36, uKind2.x)), reef = exp(-max(sd - .5 + (n.r - .5) * 3.4, 0.) * .30);
    vec3 c = mix(uSeaDeep, uSeaMid, reef * .92); c = mix(c, uSeaShal, shelf * .88);
    c *= .97 + .20 * (n.g - .5) + .10 * (nf.r - .5);
    float dp = clamp((e - .78) / 1.9 + (n.g - .5) * .25, 0., 1.);
    if (dp < .98) c = mix(bed(t * .8, (rp.xy + r2.xy) * .10 * (.3 + dp), dp, r2.z) * mix(vec3(1.), uSeaShal * 1.8, smoothstep(0., .6, dp)), c, 1. - exp(-dp * 3.4));
    // Tidal flats: long bars of sand just under the surface, some of them dry.
    float bar = 0.; if (uKind2.x > .01 && sd < 9.) { float b0 = iso(uIsoNoise, t * vec2(.034, .034) + .13).r * .7 + iso(uIsoNoise, t * .09 + .4).g * .3 + (nf.r - .5) * .04; bar = uKind2.x * smoothstep(9., 5., sd) * smoothstep(.9, 1.7, sd); float lvl = .632 + .022 * ebb, dry = smoothstep(lvl - .012, lvl + .022, b0 + .006 * sin(uTime * .5 + n.r * 20.)) * .86, rib = .5 + .5 * sin((t.x + t.y * .35) * 9. + n.r * 40. + nf.g * 6.); c = mix(c, uSeaShal * 1.02, bar * smoothstep(.50, .63, b0) * .8); c = mix(c, mix(uSand * uSeaShal * 1.05, uSand * .62, smoothstep(lvl, lvl + .07, b0)) * (.82 + .16 * nf.g + .14 * rib), bar * dry * (1. - uIce)); /* wet sand, ribbed by the tide */ h *= 1. - .8 * bar * smoothstep(.5, .6, b0); bar *= dry; }
    // Light on the swell: sunward faces lift, lee faces sink, thin crests glow turquoise.
    float lit = dot(h.xy, vec2(.73, -.68));
    c *= clamp(1. + lit * .62 + (h.z - .45) * .34, .42, 1.9);
    c += uSeaShal * .11 * smoothstep(.85, 1.7, h.z) * (.4 + .6 * uSunK);
    c += uSeaShal * r2.z * .05 * shelf;
    c = mix(c, c * vec3(.62, .70, .78), uRain * (.6 + .4 * uSeas));
    // Mirror: islets, cliffs and boats, and between them a slow pale sky.
    float still = 1. - .72 * smoothstep(.1, .9, uSeas), fres = (.115 + .05 * uIce) * (1. - .45 * uRain);
    vec4 mi = mirror(vW3P, h.xy * vec2(9., 20.) + rp.xy * 16. + r2.xy * 9. + dr.xy * 8., 1.6 + 5. * uSeas); mi *= smoothstep(.86, 1.25, e) * still;
    float cl = smoothstep(.44, .72, iso(uIsoNoise, t * vec2(.020, .020) + h.xy * .012 + rp.xy * .02 + uTime * .0008).r);
    c *= 1. - .62 * mi.a;
    vec3 refl = mi.rgb * .62 + uSkyC * (1. - mi.a) * fres * (.55 + .45 * cl) * (.5 + .5 * uSunK) * (1. - .75 * shelf) * clamp(1. - lit * .5, .3, 1.6);
    // Foam: waves that run in and fade, a collar round every boulder, whitecaps when it blows.
    float tx = .5, tx2 = .5; if (e < 5.6 || uSeas > .45) { tx = gtx(uIsoWater, t * .23, .23).a; tx2 = textureGrad(uIsoWater, sq2(t.yx * .17 + rp.xy * .03 + uTime * .002), sq2(gX.yx) * .17, sq2(gY.yx) * .17).a; }
    vec2 out2 = vec2(0.); vec3 sf = vec3(0.); float push = 1., foam = 0., brk = .5 + .5 * sin(uSwell * .9 + n.r * 30. + t.x * 2.);
    if (e < 4.) { out2 = vec2(shoreT(t + vec2(.08, 0.)).b - e, shoreT(t + vec2(0., .08)).b - e); out2 /= max(length(out2), 1e-3);
      push = mix(.62, 1., .5 - .5 * dot(out2, vec2(.98, .2))) * mix(.66, 1.15, uSeas) * (1. - .6 * uIce); sf = surf(t, e, tx, push); foam = sf.x; }
    foam = max(foam, lather(.40 * smoothstep(1.25, .85, e + .10 * brk) * push, tx2));
    foam = max(foam, lather((.34 + .5 * brk * push) * smoothstep(.34 + .16 * brk, .02, rk) * smoothstep(5.5, 3.5, e), tx) * .95);
    if (sh.g > .02) foam = max(foam, lather(1.1 * smoothstep(.12, .75, sh.g + (tx2 - .5) * .3) * (.8 + .2 * sin(uTime * 5. + tx * 9.)), gtx(uIsoWater, t * .31 + vec2(uFlow * .05), .31).a) * (1. - uIce));
    if (uSeas > .45) { vec2 ct = vec2(dot(t, vec2(.98, .2)), dot(t, vec2(-.2, .98))); float cap = smoothstep(.45, 1., uSeas) * smoothstep(.95, 1.7, h.z) * smoothstep(.54, .72, texture2D(uTexNoise, vec2(ct.x * .30 - uSwell * .05, ct.y * .085)).g) * open; foam = max(foam, lather(.60 * cap, iso(uIsoWater, t * .5).a));   // whitecaps: short, on the steepest crests
    foam = max(foam, .16 * smoothstep(.62, .9, uSeas) * smoothstep(.62, .82, texture2D(uTexNoise, vec2(dot(t, vec2(.98, .2)) * .05 - uTime * .004, dot(t, vec2(-.2, .98)) * .28)).r) * open); }   // streaks of spume
    c = mix(c, c * vec3(.66, .84, .88), sf.z * .55 * (1. - foam)); c += uSeaShal * .10 * smoothstep(.45, .95, sf.z) * (1. - foam);
    c = mix(c, uFoam * mix(.80, .92, tx), foam * .94);
    // Winter: a shelf of plates along the shore, breaking up into floes that drift.
    float floe = 0.; vec4 fs = vec4(.5);
    if (uIce > .01) { vec2 fd = t * .05 + vec2(uTime * .0005, 0.) + (nf.rg - .5) * .012;
    vec4 fl = iso(uIsoStone, fd); fs = iso(uIsoStone, t * .083 + (nf.gr - .5) * .012 + sin(uTime * .35 + n.r * 9.) * .0006);
    float bob = .94 + .06 * sin(uTime * .8 + fl.b * 40.), fast = smoothstep(2.1, 1.0, e + (nf.g - .5) * 1.1 + (fs.b - .5) * .7), isF = smoothstep(.26, .32, fl.a) * step(.84, fl.b) * smoothstep(1.7, 2.6, e) * smoothstep(7.5, 3.8, sd) * smoothstep(.49, .58, n.r);
    float isS = smoothstep(.10, .17, fs.a) * smoothstep(.4, .6, fast); floe = uIce * max(isF, isS); float thick = mix(fs.a, fl.a * bob, step(isS, isF));
    vec3 plate = mix(vec3(.38, .60, .72), vec3(.68, .78, .88), smoothstep(.20, .62, thick + (nf.a - .5) * .3)) * (.84 + .26 * nf.r);
    c = mix(c, c * vec3(.55, .75, .85), uIce * .5 * max(smoothstep(.12, .3, fl.a) * step(.84, fl.b) * smoothstep(1.7, 2.6, e) * smoothstep(7.5, 3.8, sd) * smoothstep(.49, .58, n.r), smoothstep(.3, .6, fast)) * (1. - floe));
    c = mix(c, plate, floe); }
    foam *= 1. - floe; refl *= (1. - floe) * (1. - foam) * (1. - bar);
    vec3 hot = vec3(0.); if (uKind.x > .01 && sh.g > .01) { float h = smoothstep(.10, .9, sh.g + (tx2 - .5) * .5); hot = uKind.x * (fire(h) + vec3(.5, .09, .01) * sh.g); c = mix(c, vec3(.04), uKind.x * h); foam *= 1. - uKind.x * h; }
    // Distance: dims toward the edges, warms into haze up the screen.
    float far = mix(1., .66, smoothstep(5., 28., sd)); c *= far; refl *= far;
    float hz = smoothstep(8., 46., away); c = mix(c, uHazeC * .5, hz * .45);
    diffuseColor = vec4(c, max(max(smoothstep(.70, .98, e), smoothstep(.10, .35, sh.g)), foam));
    rough1 = mix(mix(.30, .42, uSeas), .9, max(foam, floe));
    vec2 wv = (h.xy * .16 * open + rp.xy * .22 + r2.xy * .16 + dr.xy * .5) * (1. - floe) + out2 * -.35 * sf.z + (fs.xy - .5) * .5 * floe;
    bumpN = vec3(wv.x, 1., wv.y) + vec3(.25, 0., .25) * foam * (tx - .5);
    // The sun's road: a lane of glitter from the island toward the light, resting on the crests.
    vec2 q2 = vec2(side + 8., away * .5 - 3.2); vec2 ax = vec2(-.900, .436); float al2 = dot(q2, ax), wd = 2.0 + .30 * max(al2, 0.), pr = dot(q2, vec2(ax.y, -ax.x)) + (n.g - .5) * 3.;
    float lane = exp(-pow(pr / wd, 2.)) * smoothstep(-3., 5., al2) * smoothstep(.8, 2.4, e) * (1. - uRain), crest = smoothstep(.25, 1.1, h.z + lit * .5);
    float gl = spark(t, 1.6, .012 + .46 * lane) * .8, shim = 0.;
    if (lane > .02) { gl += spark(t + 5.3, 2.7, .55 * lane) + .9 * spark(t + 2.1, 4.4, .75 * lane);
      vec2 r3 = gtx(uIsoWater, t * .71 + vec2(uTime * .021, -uTime * .017), .71).xy - .5; shim = smoothstep(.17, .44, dot(rp.xy * .40 + r2.xy * .60 + r3 * .75, vec2(-.73, .68)) + .10 * crest) * lane; }   // the small faces that tilt toward the sun
    float bare = (1. - foam) * (1. - floe); gl *= mix(.25, 1., crest) * bare; shim *= bare;
    glint = refl + uGlint * uSunK * (shim * (.18 + .95 * crest) + gl * (.4 + 2.2 * lane) + lane * (.035 + .16 * crest * crest)) * (1. - hz * .6) * (1. - bar) + dr.z * vec3(.07, .09, .11) + hot;`;

  // ---------- the cliffs ----------
  // Bands of rock from the turf down: lower edge (world y, before the dip) and how far they stand out (tiles).
  const BANDS = [
    [-2.6, 0.02],
    [-6.6, 0.1],
    [-9.2, 0.0],
    [-13.4, 0.15],
    [-15.6, 0.03],
    [-20.4, 0.17],
    [-23.2, 0.06],
    [-60, 0.15],
  ];
  const CLIFF = `
    vec2 t = vW3P.xz / ${S2}; float y = vW3P.y, s = vC.x, yy = y - vC.y, cav = vC.z, hurt = vC.w;
    vec3 N = normalize(vW3N);
    vec4 a1 = texture2D(uTexNoise, vec2(s * .043, yy * .011)), a2 = texture2D(uTexNoise, vec2(s * .17, yy * .031 + .3)), a3 = texture2D(uTexNoise, vec2(s * .47, yy * .0137 + .6)), a4 = texture2D(uTexNoise, vec2(s * .9, y * .0075));
    float q = yy + (a2.r - .5) * 1.8 + (a1.g - .5) * 1.6;
    #define BAND(v) smoothstep((v) + .28, (v) - .28, q)
    vec3 r = uSoil * (.72 + .6 * a3.a);
    r = mix(r, uStratA, BAND(-2.6)); r = mix(r, mix(uSoil, uStratC, .55), BAND(-6.6)); r = mix(r, uStratB, BAND(-9.2)); r = mix(r, uStratC, BAND(-13.4));
    r = mix(r, uRockA, BAND(-15.6)); r = mix(r, mix(uStratA, uStratC, .4), BAND(-20.4)); r = mix(r, uRockB, BAND(-23.2));
    r *= mix(vec3(1.), mix(vec3(.80, .86, 1.02), vec3(1.14, 1.02, .88), a1.r), .55);
    r *= .80 + .42 * (texture2D(uTexNoise, vec2(s * .012, yy * .19 + a2.g * .06)).g);                        // thin bedding inside each band
    r *= .84 + .32 * a3.g + .18 * (a4.a - .5);
    r *= 1. - .42 * smoothstep(.56, .68, a4.r) * smoothstep(-1., -5., y);                                     // dark streaks where water ran
    r = mix(r, r * 1.35 + .03, .5 * smoothstep(.60, .72, texture2D(uTexNoise, vec2(s * .6 + .4, y * .006)).g) * smoothstep(-9., -12., y));   // pale salt runs
    vec3 film = vec3(0.); float under = smoothstep(-1.6, -3.4, y);
    if (uKind.y > .01) {   // basalt: grey columns with cross joints, a few still glowing far down
      float cs = s * COLS, id = floor(cs), f = fract(cs), hh = w3hash(vec2(id, 3.)), jn = fract((y + hh * 9.) / (3.2 + 2.6 * w3hash(vec2(id, 9.)))), seg = floor((y + hh * 9.) / (3.2 + 2.6 * w3hash(vec2(id, 9.))));
      vec3 bc = mix(uRockB, uRockA, .25 + .75 * hh) * (.72 + .30 * a3.g + .14 * (a4.a - .5)) * (.86 + .24 * w3hash(vec2(id, seg))); bc = mix(bc, uStratC, .35 * smoothstep(.5, .7, a2.r)); float gap = smoothstep(.13, .02, min(f, 1. - f));
      bc *= (1. - .72 * gap) * (1. - .4 * smoothstep(.09, .02, min(jn, 1. - jn))); bc *= mix(1.05, 1.25, smoothstep(.75, .95, vW3N.y)); r = mix(r, bc, uKind.y * under);
      float ember = gap * smoothstep(.62, .74, a1.r * .6 + a2.g * .4) * smoothstep(-8., -15., y) * smoothstep(-28., -20., y); film += uKind.x * fire(ember * (.62 + .2 * sin(uTime * .8 + id))) * .8; }
    if (uKind.z > .01) {   // marble: great courses of cut stone over raw rock, gold in the veins
      float lay = floor(yy / 5.2), q1 = s * .72 + .5 * mod(lay, 2.) + .3 * w3hash(vec2(lay, 5.)); vec2 bf = vec2(fract(q1), fract(yy / 5.2)); float bid = w3hash(vec2(floor(q1), lay)), jt = 1. - smoothstep(.0, .05, min(min(bf.x, 1. - bf.x) * 1.4, min(bf.y, 1. - bf.y))), cut = smoothstep(-17., -11., y + (a2.g - .5) * 10. + (bid - .5) * 6.);
      vec3 mc = mix(uRockB, uStratB, .22 + .6 * bid) * (.70 + .30 * a3.g + .2 * a1.g); float vein = pow(1. - abs(texture2D(uTexNoise, vec2(s * .11 + bid, y * .012 + bid)).g - .5) * 2., 16.); mc = mix(mc, vec3(.84, .60, .32), vein * .42); mc = mix(mc, mix(uRockB, uRockA, a2.r) * (.65 + .5 * a3.g), 1. - cut); mc *= 1. - .62 * jt * cut; r = mix(r, mc, uKind.z * under); }
    r *= mix(1.18, .30, smoothstep(-.35, .75, cav)); r *= 1. - .78 * hurt;                                     // edges catch light, cracks and hollows are dark
    // Moss and grass on the ledges, creeping down from the turf; algae above the tide; snow in winter.
    float up = N.y + (a3.g - .5) * .5, moss = max(.8 * smoothstep(.45, .8, up) * smoothstep(.44, .60, a1.r * .5 + a2.g * .5), .8 * smoothstep(-6.5, -1.5, y + (a2.r - .5) * 9.) * smoothstep(.46, .60, a3.r * .5 + a2.g * .5));
    r = mix(r, mix(uMoss * .62, uMoss * 1.15, a3.a) * (.8 + .4 * a2.a), moss * .85 * (1. - .65 * uSnow));
    float wet = smoothstep(-22.6, -25.4, y + (a2.g - .5) * 3.4), rough = .95;
    r = mix(r, r * vec3(.48, .52, .54), wet); r = mix(r, uMoss * vec3(.20, .36, .26), .45 * wet * smoothstep(.45, .62, a2.r * .6 + a3.r * .4) * (1. - uSnow * .7));
    rough = mix(rough, .58, wet);
    // Springs: a dark mouth in the rock and a wet apron under it.
    for (int i = 0; i < ${FALLS}; i++) { vec4 f = uFalls[i]; if (f.z <= 0.) continue; vec2 v = t - f.xy; float d = abs(dot(v, vec2(.7071, -.7071))) + .4 * abs(dot(v, vec2(.7071))) * 0.; if (length(v) > 1.4) continue;
      float half1 = f.z, arch = length(vec2(d / (half1 * 1.45), max(y - f.w + 1.2, 0.) / 3.2)), mouth = smoothstep(1.06, .82, arch) * step(f.w - 3.6, y), apron = smoothstep(half1 * 2.6, half1 * .9, d + (a3.g - .5) * .16) * smoothstep(f.w + 1., f.w - 3., y);
      r = mix(r, mix(r * .5, uMoss * .5, .45 * a2.g), apron); rough = mix(rough, .62, apron); r = mix(r, uStratB * .7, .5 * smoothstep(1.32, 1.1, arch) * step(f.w - 3., y) * (1. - mouth)); r = mix(r, vec3(.012, .014, .02), mouth * .94); }
    float sn = uSnow * smoothstep(.34, .60, up + .10 * (a2.g - .5)) * smoothstep(-25.5, -23.5, y); r = mix(r, vec3(.70, .76, .88), sn);
    r = mix(r, r * vec3(.78, .90, 1.12) + vec3(.02, .035, .055), uIce * .55 * smoothstep(.54, .66, a4.r) * (1. - sn)); rough = mix(rough, .60, uIce * .8 * smoothstep(.54, .66, a4.r) * (1. - sn));   // glaze
    float off = 1. - smoothstep(.2, .8, maskT(t - normalize(vC2) * .9).b);
    r *= mix(vec3(1.), vec3(.95, .96, .97), off);
    vec3 turf = mix(uGrassB, uGrassA, smoothstep(.35, .65, iso(uIsoNoise, t * .061).r)) ; vec4 gb = iso(uIsoGrass, t * .2); float flat1 = smoothstep(.35, .8, N.y), tone = mix(a3.a, gb.b, flat1);   // on top the blades of the lawn, a3 only where the turf hangs
    turf *= .44 + .44 * tone; turf = mix(turf, mix(uGrassA, uGrassL, .45) * (.46 + .48 * tone), .45); turf = mix(turf, vec3(.70, .75, .86), uSnow * .9) * mix(vec3(1.), uOff, off); r = mix(r, turf, smoothstep(-2.3, -1.5, y + (a3.g - .5) * 1.6));   // the turf rolls over the edge
    diffuseColor.rgb = max(r, 0.); rough1 = rough;
    if (uKind.y > .01) { vec3 fn = normalize(cross(dFdx(vW3P), dFdy(vW3P))); if (dot(fn, N) < 0.) fn = -fn; N = normalize(mix(N, fn, uKind.y * under * .85)); }
    vec2 bv = vec2(a3.g - .5 + (a4.a - .5) * .35, a3.r - .5) * .9; bumpN = N + (vec3(-vC2.y, 0., vC2.x) * bv.x + vec3(0., 1., 0.) * bv.y) * (1. - .5 * wet) * (1. - smoothstep(-2.3, -1.5, y) * flat1) + vec3(gb.x - .5, 0., gb.y - .5) * .9 * flat1 * smoothstep(-2.3, -1.5, y) * (1. - uSnow * .8);`;

  // Basalt stands in columns, each with its own reach and its own height. Nothing moves near falling fire (it hugs the rock).
  const COLUMNS = `vC = aC; vC2 = aN2; { float k = mix(uKind_0.y, uKind_1.y, w3turnG(position.xz)); if (k > .01) {
      for (int i = 0; i < ${FALLS}; i++) if (uFalls[i].z > 0.) k *= smoothstep(.35, .8, distance(position.xz / ${S2}, uFalls[i].xy));
      float cs = aC.x * COLS, id = floor(cs), f = fract(cs) * 2. - 1., h = w3hash(vec2(id, 1.)), top = -4. - 15. * w3hash(vec2(floor(id / 2.), 6.)) * h; float o = (h - .5) * .16 - .07 * f * f * f * f + .20 * smoothstep(.5, -.5, position.y - top);
      transformed.xz += aN2 * (o * k * smoothstep(-1.4, -3.4, position.y) * ${W3.U.toFixed(4)}); } }`;

  // Everything that hangs from the turf: aD is the way from its root, aK = kind (0 turf, 1 root, 2 leaf, 3 stem, 4 icicle), tip 0..1, a random number.
  const FRINGE_V = `vK = aK; float uIce = mix(uIceT.x, uIceT.y, w3turnG(position.xz)); float ice = step(3.5, aK.x), leafy = step(1.5, aK.x) * step(aK.x, 2.5);
    float grow = mix(1. - .45 * uIce * leafy, uIce * uIce * (3. - 2. * uIce), ice); vec2 sw = w3wind(position.xz + aD.xz) * aK.y * (1. - ice) * mix(1., .35, step(.5, aK.x) * (1. - leafy)) * 1.5;
    transformed = position + aD * grow + vec3(sw.x, abs(sw.x) * .15, sw.y);`;
  const FRINGE = `
    vec2 t = vW3P.xz / ${S2}; vec3 c; float k = vK.x, tip = vK.y, rn = vK.z; rough1 = .9; bumpN = normalize(vW3N) * (gl_FrontFacing ? 1. : -1.);
    vec4 n1 = iso(uIsoNoise, t * .061);
    if (k < .5) {   // the root has the colour of the turf it stands in, in every season, so only the tips show
      c = mix(mix(uGrassB, uGrassA, smoothstep(.35, .65, n1.r)), mix(uGrassA, uGrassL, .45), .45) * mix(.64, .98, tip); c = mix(c, c * mix(vec3(.86, .92, .9), vec3(1.14, 1.08, .96), rn), tip);
      c = mix(c, mix(vec3(.66, .71, .81), mix(vec3(.62, .69, .66), vec3(.72, .66, .52), smoothstep(.55, .95, rn)), smoothstep(.35, 1., tip)), uSnow * .95); bumpN = normalize(mix(bumpN, vec3(0., 1., 0.), .85)); }
    else if (k < 1.5) { c = mix(uSoil * 1.1, uStratA * .7, rn) * mix(1.1, .8, tip); c = mix(c, vec3(.7, .76, .88), uSnow * .35 * step(.6, fract(tip * 5. + rn))); }
    else if (k < 2.5) { c = mix(uMoss, mix(uGrassL, uGrassA, rn), .55) * (.62 + .62 * rn); c = mix(c, mix(uLeafA, uLeafB, rn), .65 * step(.01, uLeafA.r) * step(.45, rn) * step(uGrassL.g, uGrassL.r)); c = mix(c, mix(uSoil, vec3(.72, .78, .88), step(.5, rn)), uSnow * .8); bumpN = normalize(mix(bumpN, vec3(-.3, .8, .4), .4)); }
    else if (k < 3.5) c = mix(uMoss * .5, uSoil, .4);
    else { c = mix(vec3(.62, .80, .92), vec3(.86, .95, 1.), tip); rough1 = .08; }
    float off = 1. - smoothstep(.2, .8, maskT(t).b); c *= mix(vec3(1.), uOff, off * step(k, 2.6));
    diffuseColor.rgb = max(c, 0.); icy = step(3.5, k);`;

  // Falling water: vQ.x across (-1..1), vQ.y down (0..1), vQ.z length in world units, vQ.w a random number.
  const FALL = `
    float x = vQ.x, v = vQ.y * vQ.z, w = 1. - .10 * sin(v * .5 + vQ.w * 9. - uFlow * 5.);
    float a = texture2D(uTexNoise, vec2(x * .045 + vQ.w, v * .0125 - uFlow * .34)).a, b = texture2D(uTexNoise, vec2(x * .11 + vQ.w, v * .009 - uFlow * .22)).r, c2 = texture2D(uTexNoise, vec2(x * .22 + vQ.w * 2., v * .006 - uFlow * .30)).g;
    float body = smoothstep(1., .72, abs(x) / w + (b - .5) * .5), str = smoothstep(.36, .66, c2 * .65 + b * .2 + a * .15), foot = smoothstep(.72, 1., vQ.y);
    vec3 c = mix(uSeaMid * 1.25, uSeaShal * 1.1, .4 + .5 * b); c = mix(c, uFoam * .95, max(str * .95, foot * smoothstep(.3, .6, a + b * .4)));
    vec4 ic = texture2D(uTexNoise, vec2(x * .13 + vQ.w, v * .0035)); vec3 ice = mix(vec3(.30, .54, .74), vec3(.80, .92, 1.), smoothstep(.36, .66, ic.g * .7 + ic.r * .3)) * (.66 + .5 * smoothstep(.35, .65, texture2D(uTexNoise, vec2(x * .5 + vQ.w, v * .002)).g));
    c = mix(c, ice, uIce); body *= mix(1., smoothstep(.0, .12, texture2D(uTexNoise, vec2(x * .3 + vQ.w, .3)).g * 1.1 + .28 - vQ.y * .62 * abs(x)), uIce); float al = body * mix(.62 + .38 * str, .96, uIce) * smoothstep(0., .05, vQ.y) * mix(1., mix(smoothstep(.25, .6, a + b * .5), 1., uIce), foot * .8);
    diffuseColor = vec4(c, al); rough1 = mix(.35, .12, uIce); bumpN = normalize(vW3N + vec3((c2 - .5) * .8, 0., -(c2 - .5) * .8)); glint = uFoam * .06 * str * (1. - uIce);
    if (uKind.x > .01) { float cr = smoothstep(.40, .62, a * .55 + c2 * .5 + .10 * sin(v * .3 + vQ.w * 20. - uFlow)), h = clamp(1.05 - .75 * cr - .30 * abs(x) + .1 * b, 0., 1.); diffuseColor = mix(diffuseColor, vec4(vec3(.05, .035, .035), smoothstep(1., .82, abs(x) / w + (b - .5) * .35)), uKind.x); rough1 = mix(rough1, .85, uKind.x); glint = mix(glint, fire(h), uKind.x); }`;

  // ---------- shapes that never change: the coast line, the cliff, what hangs from it, boulders in the surf ----------
  const rnd = (i, k) => W3.hash2(i * 1.37 + k * 13.1, k * 7.7 + i * 0.013);
  const edgeAt = (W, x, y) => W.islandSD(x, y) + (W.noise(x * 2.3, y * 2.3) - 0.5) * 0.5;
  // The coast (distance 0) as evenly spaced points with smoothed outward normals. It starts at the far corner.
  function coastLine(W) {
    const raw = [],
      cx = W.COLS / 2,
      cy = W.ROWS / 2,
      n = 5200;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 1.25 + (i / n) * Math.PI * 2,
        dx = Math.cos(a),
        dy = Math.sin(a);
      let r = 17,
        e;
      while ((e = edgeAt(W, cx + dx * r, cy + dy * r)) > 0 && r > 1) r -= Math.max(0.03, e * 0.4);
      let lo = r,
        hi = r + 0.2;
      for (let k = 0; k < 14; k++) {
        const m = (lo + hi) / 2;
        if (edgeAt(W, cx + dx * m, cy + dy * m) > 0) hi = m;
        else lo = m;
      }
      raw.push([cx + dx * lo, cy + dy * lo]);
    }
    let len = 0;
    const at = raw.map((p, i) => {
      const q = raw[(i + 1) % n],
        o = len;
      len += Math.hypot(q[0] - p[0], q[1] - p[1]);
      return o;
    });
    const m = Math.round(len / 0.045),
      P = [];
    for (let i = 0, j = 0; i < m; i++) {
      const s = (i / m) * len;
      while (j < n - 1 && at[j + 1] <= s) j++;
      const p = raw[j],
        q = raw[(j + 1) % n],
        f = (s - at[j]) / Math.max(1e-6, (j < n - 1 ? at[j + 1] : len) - at[j]);
      P.push({ x: p[0] + (q[0] - p[0]) * f, y: p[1] + (q[1] - p[1]) * f, s });
    }
    P.forEach((p, i) => {
      const a = P[(i + m - 9) % m],
        b = P[(i + 9) % m],
        l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      p.nx = (b.y - a.y) / l;
      p.ny = -(b.x - a.x) / l;
    });
    return { P, len, R: raw.map((p) => Math.hypot(p[0] - cx, p[1] - cy)) };
  }
  // Signed distance (tiles) to that line for the points of the ground mesh, exact within 0.65 and +-9 beyond. The wobbled
  // field of edgeAt has hollows and flat spots behind the line, so it alone cannot say where the land ends.
  function coastDist(W, { P, R }) {
    const d = new Float32Array(N).fill(81),
      cx = W.COLS / 2,
      cy = W.ROWS / 2,
      reach = 0.65,
      q = R.length;
    P.forEach((a, n) => {
      const b = P[(n + 1) % P.length],
        ux = b.x - a.x,
        uy = b.y - a.y,
        l = ux * ux + uy * uy || 1;
      for (let j = Math.max(0, Math.ceil((a.y - reach - Y0) * D)); j <= Math.min(NY - 1, (a.y + reach - Y0) * D); j++)
        for (
          let k = Math.max(0, Math.ceil((a.x - reach - X0) * D));
          k <= Math.min(NX - 1, (a.x + reach - X0) * D);
          k++
        ) {
          const x = X0 + k / D - a.x,
            y = Y0 + j / D - a.y,
            t = Math.min(1, Math.max(0, (x * ux + y * uy) / l)),
            p = x - ux * t,
            s = y - uy * t,
            v = p * p + s * s,
            i = j * NX + k;
          if (v < d[i]) d[i] = v;
        }
    });
    for (let j = 0, i = 0; j < NY; j++)
      for (let k = 0; k < NX; k++, i++) {
        d[i] = Math.sqrt(d[i]);
        if (d[i] === 9) {
          if (k && d[i - 1] < 0) d[i] = -9;
          continue;
        } // far from the line: on the same side as its neighbour
        const x = X0 + k / D - cx,
          y = Y0 + j / D - cy,
          a = ((((Math.atan2(y, x) / (Math.PI * 2) - 0.625) % 1) + 1) % 1) * q,
          m = Math.floor(a) % q,
          r = R[m] + (R[(m + 1) % q] - R[m]) * (a - Math.floor(a));
        if (Math.hypot(x, y) < r) d[i] = -d[i];
      }
    return d;
  }
  // Nearest cell centre and the border next to it (tiles), for cracks and blocks in the rock.
  function cells(W, x, y, seed) {
    const ix = Math.floor(x),
      iy = Math.floor(y);
    let a = 9,
      b = 9,
      id = 0;
    for (let j = -1; j < 2; j++)
      for (let i = -1; i < 2; i++) {
        const h = W.hash2(ix + i + seed, iy + j),
          k = W.hash2(ix + i, iy + j + seed + 31),
          d = Math.hypot(ix + i + 0.15 + 0.7 * h - x, iy + j + 0.15 + 0.7 * k - y);
        if (d < a) {
          b = a;
          a = d;
          id = h;
        } else if (d < b) b = d;
      }
    return [b - a, id];
  }
  const TUCK = [-0.17, -0.74]; // the turf of the cliff goes on under the lawn: how far (tiles), how high
  const ROWS_Y = [];
  for (let i = 0; i < 48; i++) ROWS_Y.push(-0.5 - 33 * Math.pow(i / 47, 1.04));
  function cliffMesh(W, coast) {
    const { P } = coast,
      n = P.length + 1,
      R = ROWS_Y.length,
      O = new Float32Array(n * R),
      H = new Float32Array(n * R),
      dip = new Float32Array(n),
      S = W.smooth;
    for (let i = 0; i < n; i++) {
      const p = P[i % P.length],
        { x, y } = p;
      dip[i] = (W.noise(x * 0.33 + 4, y * 0.33 + 8) - 0.5) * 9 + (W.noise(x * 1.1, y * 1.1 + 3) - 0.5) * 2.2;
      const but = (W.noise(x * 0.62 + 9, y * 0.62) - 0.5) * 0.34 + (W.noise(x * 1.7 + 2, y * 1.7) - 0.5) * 0.12,
        grit = [];
      const big = [cells(W, x * 1.25, y * 1.25, 3), cells(W, x * 1.6, y * 1.6, 41), cells(W, x * 1.05, y * 1.05, 77)],
        small = [cells(W, x * 3.1, y * 3.1, 5), cells(W, x * 3.6, y * 3.6, 19)];
      const amp = BANDS.map((b, k) => 0.05 + 1.75 * S(0.3, 0.7, W.noise(x * 0.8 + k * 17.3, y * 0.8 + k * 5.1)));
      for (let r = 0; r < R; r++) {
        const v = ROWS_Y[r],
          yy = v - dip[i] + (W.noise(x * 3 + 5, y * 3 + r * 0.21) - 0.5) * 1.1;
        let k = 0;
        while (yy < BANDS[k][0]) k++;
        const near = k > 0 ? BANDS[k - 1][0] : 9,
          f = S(0, -0.7, yy - near),
          out = k ? BANDS[k - 1][1] * amp[k - 1] * (1 - f) + BANDS[k][1] * amp[k] * f : BANDS[0][1];
        const g = k < 3 ? 0 : k < 6 ? 1 : 2,
          [cr, id] = big[g],
          [c2, id2] = small[k & 1],
          deep = S(-2, -6, v);
        const crack = (1 - S(0.03, 0.13, cr)) * deep * (0.55 + 0.45 * W.noise(x * 2 + k, y * 2)),
          fine = (1 - S(0.02, 0.12, c2)) * deep * 0.5;
        const lip = S(-0.4, -1.5, v) * (1 - S(-2.2, -3.6, v)) * 0.05;
        let o =
          0.085 * S(-0.3, -1.2, v) -
          0.03 +
          lip +
          out +
          but * S(-2, -14, v) +
          ((id - 0.5) * 0.2 + (id2 - 0.5) * 0.08) * deep -
          0.15 * crack -
          0.05 * fine;
        o += 0.13 * S(-21, -31, v) + (W.noise(x * 5 + r * 0.31, y * 5 - r * 0.27) - 0.5) * 0.045 * deep;
        O[i * R + r] = Math.max(o, r ? 0.075 + 0.02 * S(-6, -26, v) + 0.06 * S(-24, -31, v) : -0.03);
        H[i * R + r] = Math.min(1, crack + fine * 0.6);
      }
    }
    const T = W.T,
      U = W.U,
      Q = R + 1,
      pos = new Float32Array(n * Q * 3),
      aC = new Float32Array(n * Q * 4),
      aN2 = new Float32Array(n * Q * 2),
      idx = new Uint32Array((n - 1) * R * 6);
    for (let i = 0, o = 0; i < n; i++) {
      const p = P[i % P.length];
      for (let r = -1; r < R; r++, o++) {
        let s = 0,
          w = 0;
        for (let a = -4; a <= 4; a += 2)
          for (let b = -3; b <= 3; b++) {
            const rr = r + b;
            if (rr < 0 || rr >= R) continue;
            s += O[((i + a + n - 1) % (n - 1)) * R + rr];
            w++;
          }
        const at = i * R + r,
          out = r < 0 ? TUCK[0] : O[at];
        pos[o * 3] = (p.x + p.nx * out) * U;
        pos[o * 3 + 1] = r < 0 ? TUCK[1] : ROWS_Y[r];
        pos[o * 3 + 2] = (p.y + p.ny * out) * U;
        aC[o * 4] = i === n - 1 ? coast.len : p.s;
        aC[o * 4 + 1] = dip[i];
        aC[o * 4 + 2] = r < 0 ? 0 : (s / w - out) * 13;
        aC[o * 4 + 3] = r < 0 ? 0 : H[at];
        aN2[o * 2] = p.nx;
        aN2[o * 2 + 1] = p.ny;
      }
    }
    for (let i = 0, o = 0; i < n - 1; i++)
      for (let r = 0; r < R; r++) {
        const a = i * Q + r,
          b = a + 1,
          c = a + Q,
          d = c + 1;
        idx[o++] = a;
        idx[o++] = c;
        idx[o++] = b;
        idx[o++] = c;
        idx[o++] = d;
        idx[o++] = b;
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aC', new T.BufferAttribute(aC, 4));
    g.setAttribute('aN2', new T.BufferAttribute(aN2, 2));
    g.setIndex(new T.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    {
      const q = g.attributes.normal,
        L = (n - 1) * Q;
      let dot = 0;
      for (let r = 0; r < Q; r++) {
        const x = q.getX(r) + q.getX(L + r),
          y = q.getY(r) + q.getY(L + r),
          z = q.getZ(r) + q.getZ(L + r),
          l = Math.hypot(x, y, z) || 1;
        q.setXYZ(r, x / l, y / l, z / l);
        q.setXYZ(L + r, x / l, y / l, z / l);
      }
      for (let i = 20 * Q + 20; i < L; i += 997) dot += q.getX(i) * aN2[i * 2] + q.getZ(i) * aN2[i * 2 + 1];
      if (dot < 0) {
        for (let i = 0; i < idx.length; i += 3) {
          const t = idx[i];
          idx[i] = idx[i + 1];
          idx[i + 1] = t;
        }
        for (let i = 0; i < q.array.length; i++) q.array[i] *= -1;
      }
    }
    return { geo: g, O, R };
  }
  // How far the rock stands out (tiles) at coast point i and world height y.
  const cliffOut = (cl, i, y) => {
    const m = cl.O.length / cl.R - 1;
    let r = 0;
    while (r < cl.R - 1 && ROWS_Y[r] > y) r++;
    return cl.O[(((i % m) + m) % m) * cl.R + r];
  };

  function fringeMesh(W, coast, cl) {
    const T = W.T,
      U = W.U,
      { P } = coast;
    let n = 0,
      buf = Array.from({ length: 4 }, () => new Float32Array(900000)); // root, way from it, kind, normal
    const tri = (o, a, b, c, k, ta, tb, tc, h) => {
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = c[0] - a[0],
        vy = c[1] - a[1],
        vz = c[2] - a[2],
        nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx,
        l = Math.hypot(nx, ny, nz) || 1;
      if (n + 9 > buf[0].length)
        buf = buf.map((q) => {
          const r = new Float32Array(q.length * 2);
          r.set(q);
          return r;
        });
      const [pos, aD, aK, nor] = buf;
      for (let i = 0; i < 3; i++, n += 3) {
        const v = i ? (i === 1 ? b : c) : a;
        pos[n] = o[0];
        pos[n + 1] = o[1];
        pos[n + 2] = o[2];
        aD[n] = v[0];
        aD[n + 1] = v[1];
        aD[n + 2] = v[2];
        aK[n] = k;
        aK[n + 1] = i ? (i === 1 ? tb : tc) : ta;
        aK[n + 2] = h;
        nor[n] = nx / l;
        nor[n + 1] = ny / l;
        nor[n + 2] = nz / l;
      }
    };
    P.forEach((p, i) => {
      const front = p.nx + p.ny > -0.25,
        tx = -p.ny,
        tz = p.nx,
        O = (y, extra = 0) => (cliffOut(cl, i, y) + extra) * U;
      const at = (al, out, y) => [tx * al + p.nx * out, y, tz * al + p.ny * out];
      // Turf: on top short blades that stand in the lawn (k near 1), at the rim blades that arch over the edge. Their roots lie below the ground.
      const lush = W.noise(p.x * 1.9 + 60, p.y * 1.9),
        root = [p.x * U, 0, p.y * U];
      for (let b = 0; b < (front ? 7 : 4); b++) {
        const h = rnd(i * 7 + b, 1),
          h2 = rnd(i * 7 + b, 2),
          h3 = rnd(i * 7 + b, 3),
          al = (h - 0.5) * 2.6,
          o0 = 1.6 - 9 * h2 * h2,
          k = W.smooth(1, -1, o0),
          rise = 2.1 + 2.6 * k * h3,
          L = 1.4 + 2.6 * h3 + 2.6 * W.smooth(0.45, 0.75, lush) * h,
          w = (0.34 + 0.3 * rnd(i * 7 + b, 4)) * (1 - 0.45 * k),
          lean = (rnd(i * 7 + b, 5) - 0.5) * (2.2 + 1.6 * k);
        const pt = (f) => [
          al + lean * f,
          o0 + L * 0.72 * (1 - 0.6 * k) * Math.sin(Math.min(1, f) * 1.5),
          -1 + rise * f - (1.3 + L * 0.62) * (1 - 0.8 * k) * f * f,
        ];
        const seg = [0, 0.4, 0.75, 1];
        for (let s = 0; s < 3; s++) {
          const a = pt(seg[s]),
            c = pt(seg[s + 1]),
            wa = w * (1 - seg[s] * 0.7),
            wc = s === 2 ? 0 : w * (1 - seg[s + 1] * 0.7);
          const A = at(a[0] - wa, a[1], a[2]),
            B = at(a[0] + wa, a[1], a[2]),
            C = at(c[0] - wc, c[1], c[2]),
            E = at(c[0] + wc, c[1], c[2]);
          tri(root, A, B, C, 0, seg[s], seg[s], seg[s + 1], h);
          if (s < 2) tri(root, B, E, C, 0, seg[s], seg[s + 1], seg[s + 1], h);
        }
      }
      if (!front) return;
      const r0 = rnd(i, 11),
        wood = W.noise(p.x * 0.9 + 21, p.y * 0.9 + 77);
      // Roots, crooked and thin, feeling their way down the rock.
      if (r0 < 0.1 + 0.22 * W.smooth(0.55, 0.75, wood)) {
        const y0 = -1.6 - 2.2 * rnd(i, 12),
          L = 3 + 9 * rnd(i, 13) ** 1.6,
          w = 0.28 + 0.28 * rnd(i, 14),
          rt = [p.x * U, y0, p.y * U];
        let al = 0,
          prev = null;
        for (let k = 0; k <= 6; k++) {
          const f = k / 6;
          al += (rnd(i * 9 + k, 15) - 0.5) * 1.5;
          const y = -L * f,
            out = O(y0 + y, 0.022) * (1 - 0.3 * f) + 0.5 * f,
            ww = w * (1 - 0.8 * f),
            a = at(al - ww, out, y),
            b = at(al + ww, out, y);
          if (prev) {
            tri(rt, prev[0], prev[1], a, 1, f - 0.16, f - 0.16, f, (r0 * 9) % 1);
            tri(rt, prev[1], b, a, 1, f - 0.16, f, f, (r0 * 9) % 1);
          }
          prev = [a, b];
        }
      }
      // Vines: a stem with leaves either side, in curtains.
      const vine = W.noise(p.x * 1.1 + 300, p.y * 1.1 + 40);
      if (rnd(i, 21) < 0.42 * W.smooth(0.6, 0.74, vine)) {
        const L = 5 + 15 * rnd(i, 22) * W.smooth(0.55, 0.85, vine),
          rt = [p.x * U, -0.8, p.y * U],
          m = Math.round(L / 0.95);
        let al = 0,
          prev = null,
          big = -9;
        for (let k = 0; k <= m; k++) {
          const f = k / m,
            y = -L * f;
          al += (rnd(i * 31 + k, 23) - 0.5) * 0.6;
          big = Math.max(big, O(-0.8 + y, 0.03));
          const out = big + 0.3,
            a = at(al - 0.09, out, y),
            b = at(al + 0.09, out, y);
          if (prev) {
            tri(rt, prev[0], prev[1], a, 3, f, f, f, 0.3);
            tri(rt, prev[1], b, a, 3, f, f, f, 0.3);
          }
          prev = [a, b];
          for (const sd of [-1, 1]) {
            const h = rnd(i * 31 + k * 2 + (sd > 0), 24);
            if (h < 0.15) continue;
            const q = 0.62 + 0.62 * h * (1 - 0.5 * f),
              o = [al, out, y],
              A = at(o[0], o[1], o[2]),
              B = at(o[0] + sd * q, o[1] + 0.45, o[2] + 0.25),
              C = at(o[0] + sd * q * 1.5, o[1] + 0.35, o[2] - q * 0.9),
              E = at(o[0] + sd * q * 0.45, o[1] + 0.25, o[2] - q * 0.95);
            tri(rt, A, B, C, 2, f, f, f, h);
            tri(rt, A, C, E, 2, f, f, f, h);
          }
        }
      }
      // Icicles under the lip and under the ledges.
      for (let b = 0; b < 2; b++) {
        const cold = W.noise(p.x * 1.6 + 500 + b * 40, p.y * 1.6);
        if (rnd(i * 2 + b, 31) > 0.1 + 0.75 * W.smooth(0.42, 0.68, cold)) continue;
        const y0 = b ? BANDS[3][0] + 0.4 + (W.noise(p.x * 0.33 + 4, p.y * 0.33 + 8) - 0.5) * 5 : -2.2,
          L = (1.2 + 6.5 * rnd(i * 2 + b, 32) ** 2.2) * (b ? 0.7 : 1),
          w = 0.26 + 0.075 * L,
          al = (rnd(i * 2 + b, 33) - 0.5) * 1.4,
          out = O(y0, 0.03),
          rt = [p.x * U, y0, p.y * U];
        for (let k = 0; k < 4; k++) {
          const a0 = (k / 4) * 6.283,
            a1 = ((k + 1) / 4) * 6.283;
          tri(
            rt,
            at(al + Math.cos(a0) * w, out + Math.sin(a0) * w, 0),
            at(al, out, -L),
            at(al + Math.cos(a1) * w, out + Math.sin(a1) * w, 0),
            4,
            0,
            1,
            0,
            0.5,
          );
        }
      }
    });
    const g = new T.BufferGeometry();
    ['position', 'aD', 'aK', 'normal'].forEach((k, i) =>
      g.setAttribute(k, new T.BufferAttribute(buf[i].slice(0, n), 3)),
    );
    return g;
  }

  // Fallen rock at the cliff foot and in the surf: [x, y (tiles), size (world units), shape, yaw].
  function boulderList(W, coast) {
    const out = [],
      { P } = coast;
    for (let i = 0; i < P.length; i += 4) {
      const p = P[i],
        c = W.noise(p.x * 0.75 + 130, p.y * 0.75 + 9),
        front = p.nx + p.ny > -0.2;
      if (rnd(i, 41) > (front ? 0.06 + 0.55 * W.smooth(0.58, 0.72, c) : 0.05)) continue;
      const d = 0.42 + 1.55 * rnd(i, 42) ** 1.5,
        z = (2.2 + 7.5 * rnd(i, 43) ** 2.2) * (d > 1.5 ? 0.8 : 1),
        x = p.x + p.nx * d,
        y = p.y + p.ny * d;
      if (out.some((o) => Math.hypot(o[0] - x, o[1] - y) * W.U < (o[2] + z) * 0.72)) continue;
      out.push([x, y, z, Math.floor(rnd(i, 44) * 2.99), rnd(i, 45) * 6.283]);
    }
    return out;
  }
  function boulderShape(W, seed) {
    const T = W.T,
      g = new T.IcosahedronGeometry(1, 3),
      p = g.attributes.position,
      v = new T.Vector3(),
      cut = [];
    for (let k = 0; k < 9; k++)
      cut.push([
        new T.Vector3(rnd(k, seed) - 0.5, rnd(k, seed + 1) - 0.35, rnd(k, seed + 2) - 0.5).normalize(),
        0.62 + 0.3 * rnd(k, seed + 3),
      ]);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      for (const [n, d] of cut) {
        const q = v.dot(n) - d;
        if (q > 0) v.addScaledVector(n, -q * 0.93);
      }
      const k = 1 + (W.noise(v.x * 3 + 9 + seed, v.y * 3 + v.z * 2.3 + 20) - 0.5) * 0.12;
      p.setXYZ(i, v.x * k * 1.12, v.y * k * 0.86, v.z * k);
    }
    g.computeVertexNormals();
    return g;
  }
  const BOULDER = `vec2 t = vW3P.xz / ${S2}; float y = vW3P.y; vec3 N = normalize(vW3N); vec4 a = texture2D(uTexNoise, t * .55 + y * .013), b = texture2D(uTexNoise, vec2(t.x - t.y, y * .03) * .5), b2 = iso(uIsoNoise, t * .09);
    vec3 r = mix(uRockB, uRockA, .25 + .9 * smoothstep(.35, .7, b2.r)) * (.70 + .34 * a.g + .28 * b.r) * (.82 + .30 * smoothstep(-.4, .9, N.y)); r = mix(r, uStratB * .8, .25 * smoothstep(.5, .65, b.g));
    float hi = y - ${'(-30.)'}, tide = 1.6 + 1.6 * a.g + .7 * sin(uSwell * .9 + b2.g * 20.), wet = smoothstep(tide + 1.4, tide - .4, hi);
    r = mix(r, uMoss * .8, .75 * smoothstep(.55, .85, N.y + (a.g - .5) * .6) * smoothstep(3.4, 5., hi) * smoothstep(.42, .56, b2.g) * (1. - uSnow));
    r *= mix(1., .46, wet); r = mix(r, uMoss * vec3(.30, .46, .26), .5 * wet * smoothstep(.45, .6, a.r));
    rough1 = mix(.92, .55, wet); r = mix(r, vec3(.74, .80, .90), uSnow * smoothstep(.45, .7, N.y + (a.g - .5) * .5) * (1. - wet));
    diffuseColor.rgb = max(r, 0.); bumpN = N + (vec3(a.g, b.g, a.r) - .5) * .5;`;

  // Wear on the road, painted once per map: r two wheel ruts, g boot, hoof and paw prints, b the trodden middle.
  function paintRoad(cv, path) {
    const c = cv.getContext('2d');
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.fillRect(0, 0, cv.width, cv.height);
    c.globalCompositeOperation = 'lighter';
    c.lineCap = c.lineJoin = 'round';
    for (const l of path.lanes || [path]) paintLane(c, l, l === path.lanes?.[1] ? l.join : l.total);
  }
  // The second lane is painted as far as the road it joins, which has its own wear from there on.
  function paintLane(c, path, end) {
    const k = ROAD.px,
      pts = [];
    const at = (s) => {
      const L = path.lens,
        q = path.points;
      s = Math.max(0, Math.min(path.total, s));
      let i = 1;
      while (i < q.length - 1 && L[i] < s) i++;
      const f = (s - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]);
      return [q[i - 1].x + (q[i].x - q[i - 1].x) * f, q[i - 1].y + (q[i].y - q[i - 1].y) * f];
    };
    for (let s = 0; s <= end; s += 0.06) {
      let x = 0,
        y = 0;
      for (let j = -4; j <= 4; j++) {
        const p = at(s + j * 0.11);
        x += p[0];
        y += p[1];
      }
      pts.push([x / 9, y / 9, s]);
    }
    const n = pts.length,
      nrm = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)],
          b = pts[Math.min(n - 1, i + 1)],
          l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      });
    const put = (i, off) => [(pts[i][0] + nrm[i][0] * off - ROAD.x) * k, (pts[i][1] + nrm[i][1] * off - ROAD.y) * k];
    const wob = (s, a) => (W3.noise(s * 0.55 + a, a * 3.1) - 0.5) * 0.16 + (W3.noise(s * 1.7 + a, a) - 0.5) * 0.03;
    const whole = (off, w, style) => {
      c.strokeStyle = style;
      c.lineWidth = w * k;
      c.beginPath();
      for (let i = 0; i < n; i++) c.lineTo(...put(i, off(pts[i][2])));
      c.stroke();
    };
    for (let q = 0; q < 12; q++) whole((s) => wob(s, 5) * 0.5, 0.8 - q * 0.052, 'rgb(0,0,13)');
    for (const [w, v] of [
      [0.105, 70],
      [0.07, 80],
      [0.035, 90],
    ])
      for (const sd of [-1, 1]) whole((s) => sd * 0.165 + wob(s, 1), w, `rgb(${v},0,0)`);
    for (const [w, v] of [
      [0.07, 35],
      [0.035, 45],
    ])
      for (const sd of [-1, 1]) whole((s) => sd * 0.165 + wob(s, 31) * 1.7 + 0.04, w, `rgb(${v},0,0)`);
    // Walkers: [lane, stride, foot spread, length, width, kind]
    [
      [0.03, 0.17, 0.045, 0.058, 0.026, 0],
      [-0.27, 0.19, 0.05, 0.062, 0.028, 0],
      [0.29, 0.15, 0.04, 0.05, 0.024, 0],
      [-0.06, 0.26, 0.07, 0.052, 0.045, 1],
      [0.12, 0.13, 0.03, 0.03, 0.026, 2],
    ].forEach(([lane, st, spread, L, wd, kind], w) => {
      for (let s = 0.2 * w, j = 0; s < end; s += st, j++) {
        if (W3.noise(s * 0.33 + w * 40, w * 7) < 0.36) continue;
        const i = Math.min(n - 1, Math.round(s / 0.06)),
          sd = j & 1 ? 1 : -1,
          [x, y] = put(i, lane + wob(s, 60 + w * 9) + sd * spread),
          a = Math.atan2(-nrm[i][0], nrm[i][1]) + sd * 0.14 + (rnd(j, w) - 0.5) * 0.2;
        c.save();
        c.translate(x, y);
        c.rotate(a);
        c.fillStyle = `rgb(0,${170 + Math.round(70 * rnd(j, w + 9))},0)`;
        c.beginPath();
        if (kind === 0) {
          c.ellipse(L * k * 0.28, 0, L * k * 0.62, wd * k, 0, 0, 7);
          c.ellipse(-L * k * 0.66, 0, L * k * 0.36, wd * k * 0.8, 0, 0, 7);
          c.fill();
        } else if (kind === 1) {
          c.lineWidth = wd * k * 0.55;
          c.strokeStyle = c.fillStyle;
          c.arc(0, 0, wd * k * 0.8, 0.7, 5.6);
          c.stroke();
        } else {
          c.ellipse(0, 0, L * k * 0.5, wd * k * 0.7, 0, 0, 7);
          c.fill();
          for (let q = -1; q < 2; q++) {
            c.beginPath();
            c.arc(L * k * 0.8, q * wd * k * 0.75, wd * k * 0.3, 0, 7);
            c.fill();
          }
        }
        c.restore();
      }
    });
  }

  // ---------- the ground with fewer triangles ----------
  // At the usual zoom a triangle of the full grid covers some ten pixels, and the graphics card shades small triangles twice
  // over along their edges. Most of the lawn is level, so there large triangles look the same. This works out where: the
  // grid is halved again and again along the longest side, and a corner in the middle of a side is left out if height, light
  // and aG there are what the two ends give anyway (LEAN: the largest error of each). No cracks: a corner that stays keeps
  // all corners it hangs on. With no error allowed the result is the full grid. A generator, so it can be spread over frames.
  const LEAN = { y: 0.02, n: 0.004, aG: [0.006, 0.006, 0.006, 0.006] },
    SQ = 512; // SQ: a power of two that holds the grid
  function* leanGround(P, NR, G, err, out) {
    const V = SQ + 1;
    const off = (i, a, b) => {
      // the error at vertex i against the middle of a and b, 1 = the most allowed
      let m = Math.abs(P[i * 3 + 1] - (P[a * 3 + 1] + P[b * 3 + 1]) / 2) / LEAN.y;
      for (let c = 0; c < 3; c++)
        m = Math.max(m, Math.abs(NR[i * 3 + c] - (NR[a * 3 + c] + NR[b * 3 + c]) / 2) / LEAN.n);
      for (let c = 0; c < 4; c++) {
        const lo = c === 1 ? -1 : -9;
        m = Math.max(
          m,
          Math.abs(Math.max(lo, G[i * 4 + c]) - (Math.max(lo, G[a * 4 + c]) + Math.max(lo, G[b * 4 + c])) / 2) /
            LEAN.aG[c],
        );
      } // the distance to the coast plays no part further inland
      const e = Math.min(G[i * 4 + 1], G[a * 4 + 1], G[b * 4 + 1]);
      return m * (e > 1.1 ? 0.1 : e > 0 ? 0.5 : 1);
    }; // the sea hides the bed from 1 on; the beach is all grain
    const at = (x, y, dx, dy) =>
      x + dx < NX && y + dy < NY && x - dx >= 0 && y - dy >= 0 && x - dx < NX && y + dy >= 0 && y - dy < NY
        ? off(y * NX + x, (y - dy) * NX + x - dx, (y + dy) * NX + x + dx)
        : Infinity;
    for (let s = 2; s <= SQ; s *= 2) {
      const h = s / 2,
        q = h / 2;
      for (let y = 0; y <= SQ; y += h) {
        // the middles of level sides, length s
        for (let x = (y / h) & 1 ? 0 : h; x <= SQ; x += s) {
          let m = (y / h) & 1 ? at(x, y, 0, h) : at(x, y, h, 0);
          if (h > 1) {
            if (x >= q && y >= q) m = Math.max(m, err[(y - q) * V + x - q]);
            if (x + q <= SQ && y >= q) m = Math.max(m, err[(y - q) * V + x + q]);
            if (x >= q && y + q <= SQ) m = Math.max(m, err[(y + q) * V + x - q]);
            if (x + q <= SQ && y + q <= SQ) m = Math.max(m, err[(y + q) * V + x + q]);
          }
          err[y * V + x] = m;
        }
        yield;
      }
      for (let y = h; y < SQ; y += s) {
        // the middles of the slanting sides of squares, side s
        for (let x = h; x < SQ; x += s) {
          const anti = (((x - h) / s) ^ ((y - h) / s)) & 1;
          err[y * V + x] = Math.max(
            at(x, y, anti ? -h : h, h),
            err[y * V + x - h],
            err[y * V + x + h],
            err[(y - h) * V + x],
            err[(y + h) * V + x],
          );
        }
        yield;
      }
    }
    let n = 0;
    const cut = (ax, ay, bx, by, cx, cy) => {
      // a and b are the ends of the long side
      if (Math.min(ax, bx, cx) >= NX - 1 || Math.min(ay, by, cy) >= NY - 1) return;
      const mx = (ax + bx) / 2,
        my = (ay + by) / 2;
      if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && err[my * V + mx] > 1) {
        cut(cx, cy, ax, ay, mx, my);
        cut(bx, by, cx, cy, mx, my);
        return;
      }
      if (Math.max(ax, bx, cx) >= NX || Math.max(ay, by, cy) >= NY) return;
      out[n++] = ay * NX + ax;
      out[n++] = by * NX + bx;
      out[n++] = cy * NX + cx;
    };
    const B = 32;
    for (let y = 0; y < SQ; y += B) {
      for (let x = 0; x < SQ; x += B) {
        // by blocks: their borders are cut alike on both sides
        if (((x / B) ^ (y / B)) & 1) {
          cut(x, y + B, x + B, y, x, y);
          cut(x + B, y, x, y + B, x + B, y + B);
        } else {
          cut(x, y, x + B, y + B, x + B, y);
          cut(x + B, y + B, x, y, x, y + B);
        }
      }
      yield;
    }
    return n;
  }

  // ---------- module ----------
  W3.register('terrain', {
    init(W) {
      const T = W.T,
        U = W.U;
      const black = new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat);
      black.needsUpdate = true;
      this.u = {
        uIceT: { value: new T.Vector2() },
        uLeafT: { value: new T.Vector2() },
        uTurn: W.uniforms.uTurn,
        uTurnSnow: W.uniforms.uTurnSnow,
        uTurnSea: { value: 1 },
        uTurnC: { value: new T.Color(0) },
        uSunK: { value: 1 },
        uSeas: { value: 0.35 },
        uSwell: { value: 0 },
        uFlow: { value: 0 },
        uRain: { value: 0 },
        uRefl: { value: black },
        uReflM: { value: new T.Matrix4() },
        uReflS: { value: new T.Vector2(1, 1) },
        uFalls: { value: Array.from({ length: FALLS }, () => new T.Vector4()) },
      };
      this.black = black;
      this.ice = 0;
      turn.uni = { uTurn: this.u.uTurn, uTurnSnow: this.u.uTurnSnow };
      for (const k of HUES) for (const i of '01') this.u[k + '_' + i] = { value: new T.Color(0x808080) };
      bake(W, this.u);
      this.basin = new T.DataTexture(new Uint8Array(N * 4), NX, NY, T.RGBAFormat);
      this.basin.minFilter = this.basin.magFilter = T.LinearFilter;
      this.u.uBasin = { value: this.basin };
      const cv = (this.road = document.createElement('canvas'));
      cv.width = ROAD.w * ROAD.px;
      cv.height = ROAD.h * ROAD.px;
      this.roadTex = new T.CanvasTexture(cv);
      Object.assign(this.roadTex, {
        flipY: false,
        anisotropy: 2,
        generateMipmaps: true,
        minFilter: T.LinearMipmapLinearFilter,
      });
      this.u.uRoad = { value: this.roadTex };
      this.shoreF = new Float32Array(SH.w * SH.px * SH.h * SH.px * 4);
      this.shore = new T.DataTexture(
        new Uint16Array(this.shoreF.length),
        SH.w * SH.px,
        SH.h * SH.px,
        T.RGBAFormat,
        T.HalfFloatType,
      );
      this.shore.minFilter = this.shore.magFilter = T.LinearFilter;
      this.u.uShore = { value: this.shore };
      const pars = PARS(W),
        std = (o) => new T.MeshStandardMaterial(Object.assign({ color: 0xffffff, roughness: 0.95 }, o));

      // Ground grid: x, z and the index list never change; heights, normals and aG are refilled in rebuild.
      const g = (this.geo = new T.BufferGeometry()),
        pos = new Float32Array(N * 3),
        idx = new Uint32Array((NX - 1) * (NY - 1) * 6),
        F = () => new Float32Array(N);
      Object.assign(this, {
        e: F(),
        e0: F(),
        d: F(),
        crag: F(),
        h: F(),
        base: F(),
        dip: F(),
        raw: F(),
        own: F(),
        wat: F(),
        pth: F(),
        tmp: F(),
        tmp2: F(),
      });
      for (let j = 0, i = 0; j < NY; j++)
        for (let k = 0; k < NX; k++, i++) {
          const x = X0 + k / D,
            y = Y0 + j / D;
          pos[i * 3] = x * U;
          pos[i * 3 + 2] = y * U;
          this.e[i] = this.e0[i] = edgeAt(W, x, y);
          const R = (a, b) => W.noise(a * 0.55 + 31, b * 0.55 + 17) + 0.45 * W.noise(a * 1.25 + 7, b * 1.25 + 90),
            q = R(x, y),
            bd = this.basin.image.data; // the lawn's gentle rolls, as slopes
          bd[i * 4 + 2] = 127.5 + 1000 * (q - R(x + 0.1, y)) * 0.32;
          bd[i * 4 + 3] = 127.5 + 1000 * (q - R(x, y + 0.1)) * 0.32;
          this.crag[i] = (W.noise(x * 4.1 + 7, y * 4.1) - 0.5) * 1.3 + (W.noise(x * 8.5 + 3, y * 8.5 + 5) - 0.5) * 0.7;
        }
      for (let j = 0, o = 0; j < NY - 1; j++)
        for (let k = 0; k < NX - 1; k++) {
          const a = j * NX + k,
            b = a + 1,
            c = a + NX,
            d = c + 1;
          if ((j + k) & 1) {
            idx[o++] = a;
            idx[o++] = c;
            idx[o++] = b;
            idx[o++] = b;
            idx[o++] = c;
            idx[o++] = d;
          } else {
            idx[o++] = a;
            idx[o++] = c;
            idx[o++] = d;
            idx[o++] = a;
            idx[o++] = d;
            idx[o++] = b;
          }
        }
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(new Float32Array(N * 3), 3));
      g.setAttribute('aG', new T.BufferAttribute(new Float32Array(N * 4), 4));
      g.setIndex((this.fullIndex = new T.BufferAttribute(idx, 1)));
      this.leanIndex = new T.BufferAttribute(new Uint32Array(idx.length), 1);
      this.leanIndex.setUsage(T.DynamicDrawUsage);
      this.err = new Float32Array((SQ + 1) * (SQ + 1));
      const ground = (this.ground = new T.Mesh(
        g,
        W.patch(std(), {
          key: 'terrain-ground',
          uniforms: this.u,
          vertPars: 'attribute vec4 aG; varying vec4 vG;',
          vert: 'vG = aG;',
          fragPars: pars + 'varying vec4 vG;',
          frag: HERE + GROUND,
          normal: NORMAL,
          emissive: 'totalEmissiveRadiance += film;',
        }),
      ));

      // The cliff stands in front of the ground's own drop.
      const coast = (this.coast = coastLine(W)),
        sd = (this.d = coastDist(W, coast));
      for (let i = 0; i < N; i++) if (sd[i] < 0) this.e[i] = Math.min(this.e[i], 0.5 * Math.max(sd[i], -0.65)); // no sea and no beach on this side of the line
      const cl = (this.cl = cliffMesh(W, coast));
      const cols = (Math.round(coast.len / 0.36) / coast.len).toFixed(6); // basalt columns a tile, a whole number round the island
      const cliff = (this.cliff = new T.Mesh(
        cl.geo,
        W.patch(std(), {
          key: 'terrain-cliff',
          uniforms: this.u,
          vertPars: `uniform vec3 uKind_0, uKind_1; uniform vec4 uFalls[${FALLS}]; attribute vec4 aC; attribute vec2 aN2; varying vec4 vC; varying vec2 vC2;`,
          vert: COLUMNS.replace('COLS', cols),
          fragPars: pars + 'varying vec4 vC; varying vec2 vC2;',
          frag: HERE + CLIFF.replaceAll('COLS', cols),
          normal: NORMAL,
          emissive: 'totalEmissiveRadiance += film;',
        }),
      ));
      const fringe = (this.fringe = new T.Mesh(
        fringeMesh(W, coast, cl),
        W.patch(std({ side: T.DoubleSide }), {
          key: 'terrain-fringe',
          uniforms: this.u,
          vertPars: 'uniform vec2 uIceT; attribute vec3 aD, aK; varying vec3 vK;',
          vert: FRINGE_V,
          fragPars: pars + 'varying vec3 vK; float icy;',
          frag: HERE + FRINGE,
          normal: NORMAL,
          emissive: ' totalEmissiveRadiance += icy * vec3(.05, .09, .13);',
        }),
      ));
      const rocks = (this.boulders = boulderList(W, coast)),
        rockMat = W.patch(std(), {
          key: 'terrain-boulder',
          uniforms: this.u,
          fragPars: pars,
          frag: HERE + BOULDER,
          normal: NORMAL,
        }),
        d = new T.Object3D();
      for (let s = 0; s < 3; s++) {
        const list = rocks.filter((o) => o[3] === s),
          im = new T.InstancedMesh(boulderShape(W, 60 + s * 7), rockMat, Math.max(1, list.length));
        im.count = list.length;
        list.forEach((o, i) => {
          d.position.set(o[0] * U, W.SEA + (edgeAt(W, o[0], o[1]) < 0.8 ? 2 : 0) + o[2] * 0.22, o[1] * U);
          d.rotation.set((rnd(i, 51 + s) - 0.5) * 0.7, o[4], (rnd(i, 52 + s) - 0.5) * 0.7);
          d.scale.set(o[2], o[2] * (0.75 + 0.5 * rnd(i, 53 + s)), o[2] * (0.8 + 0.4 * rnd(i, 54 + s)));
          d.updateMatrix();
          im.setMatrixAt(i, d.matrix);
        });
        im.castShadow = im.receiveShadow = true;
        im.frustumCulled = false;
        W.scene.add(im);
      }
      ground.renderOrder = 1; // after the grass and the models, which hide much of it
      for (const m of [ground, cliff, fringe]) {
        m.receiveShadow = true;
        m.castShadow = m === cliff; // the blades that hang over the edge are too thin for a shadow anyone sees
        m.frustumCulled = false;
      } // the sun sees only the top of the ground, and shadows are drawn from the far sides of things

      // Most of the coast faces away. Leaves blow, hence soft. Basalt columns move the rock too far: there all of it is drawn.
      const leaf = (g) => {
        const p = g.attributes.position,
          d = g.attributes.aD,
          out = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
          out[i * 3] = p.getX(i) + d.getX(i);
          out[i * 3 + 1] = p.getY(i) + d.getY(i);
          out[i * 3 + 2] = p.getZ(i) + d.getZ(i);
        }
        return out;
      };
      const plain = () => this.u.uKind_0.value.g < 0.01 && this.u.uKind_1.value.g < 0.01;
      W.trim(cliff, { soft: 3, under: [ground], when: plain });
      W.trim(fringe, { soft: 4, when: plain, ghost: true, under: [cliff], points: leaf });
      const wet = (name, frag, more = {}, side = T.FrontSide) =>
        W.patch(
          std({ transparent: true, side }),
          Object.assign(
            {
              key: 'terrain-' + name,
              uniforms: this.u,
              fragPars: pars + RIPPLE + SPARK + BED + 'vec3 glint;' + (more.pars || ''),
              frag,
              normal: NORMAL,
              emissive: ' totalEmissiveRadiance += glint * mix(.35, 1., w3cloud(vW3P.xz));',
            },
            more,
          ),
        );
      const sg = new T.PlaneGeometry(9000, 9000);
      sg.rotateX(-Math.PI / 2);
      sg.translate(11 * U, W.SEA, 8 * U);
      this.sea = new T.Mesh(sg, wet('sea', FAR + SEAFRAG));
      this.sea.renderOrder = -3;
      this.pond = new T.Mesh(new T.BufferGeometry(), wet('pond', HERE + POND));
      this.pond.renderOrder = -2;
      this.fall = new T.Mesh(
        new T.BufferGeometry(),
        wet(
          'fall',
          HERE + FALL,
          { pars: 'varying vec4 vQ;', vertPars: 'attribute vec4 aQ; varying vec4 vQ;', vert: 'vQ = aQ;' },
          T.DoubleSide,
        ),
      );
      this.fall.renderOrder = -1;
      this.fall.material.forceSinglePass = true; // it never overlaps itself; two passes set the material up twice a picture
      for (const m of [this.sea, this.pond, this.fall]) {
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
      this.sunLight = W.scene.children.find((o) => o.isDirectionalLight && o.castShadow);
      W.scene.add(ground, cliff, fringe, this.sea, this.pond, this.fall);

      this.mirrorRT = new T.WebGLRenderTarget(8, 8, { type: T.HalfFloatType });
      /* the camera's jitter and the temporal pass smooth its edges */ this.mirrorCam = new T.OrthographicCamera();
      this.v = new T.Vector3();
      this.m4 = new T.Matrix4();
      this.clear = new T.Color();
      this.hidden = [];
      this.eye = [0, 0, 0, 0]; // what the mirror image shows, see W.mirrorEye
      this.eyeNow = [0, 0, 0, 0];
      this.swapped = [];
      this.placed = new Set(['towers', 'trees', 'rocks', 'scenes', 'animals']); // groups whose copies stand where their matrices say
      this.rocksToShore(W);
    },

    // The GPU-drawn textures are gone after a lost WebGL context; everything else is uploaded again by three.js.
    restore(W) {
      bake(W, this.u);
    },

    // Box blur of a grid field, r cells each way; rows j0..j1 and columns k0..k1 only.
    blur(a, r, j0 = 0, j1 = NY - 1, k0 = 0, k1 = NX - 1) {
      const b = this.tmp,
        n = 1 / (2 * r + 1),
        jl = Math.max(0, j0 - r),
        jh = Math.min(NY - 1, j1 + r);
      for (let j = jl; j <= jh; j++) {
        const o = j * NX;
        let s = 0;
        for (let k = -r; k <= r; k++) s += a[o + Math.max(0, Math.min(NX - 1, k0 + k))];
        for (let k = k0; k <= k1; k++) {
          b[o + k] = s * n;
          s += a[o + Math.min(NX - 1, k + r + 1)] - a[o + Math.max(0, k - r)];
        }
      }
      for (let k = k0; k <= k1; k++) {
        let s = 0;
        for (let j = -r; j <= r; j++) s += b[Math.max(jl, Math.min(jh, j0 + j)) * NX + k];
        for (let j = j0; j <= j1; j++) {
          a[j * NX + k] = s * n;
          s += b[Math.min(jh, j + r + 1) * NX + k] - b[Math.max(jl, j - r) * NX + k];
        }
      }
    },

    *rebuild(W, game, what) {
      // yields between its steps, see building in core.js
      const t0 = performance.now();
      const key = turn.key(game),
        moved = key !== this.seenMap; // the same map in a new game is no change at all
      if (moved && this.seenMap) {
        turn.next = null;
        this.begin(W, W.season);
      } // another map: its plants come with a front, like a season
      else if (moved) {
        this.dress(0, W.season);
        this.dress(1, W.season);
        const v = this.snowTo(W, W.season);
        this.u.uTurnSnow.value.set(v, v);
        this.ice = W.season ? 0 : 1;
        this.u.uTurnC.value.set(0);
        turn.open(W.season);
      } else if (what.season) turn.next = W.season; // see frame
      this.seenMap = key;
      if (moved) {
        const end = game.path.points[game.path.points.length - 1];
        W.uniforms.uHearth.value.set(end.x, end.y, W.biome === 'throne' ? 0 : 1, W.biome === 'thornwood' ? 1 : 0); // the King's own lantern is out
        this.findFalls(W);
        yield;
        paintRoad(this.road, game.path);
        this.roadTex.needsUpdate = true;
        yield;
      }
      if (moved || what.map || what.owned) this.shape(W, game, moved);
      if (moved) {
        yield;
        this.fillPonds(W);
      }
      W.stats.terrainMs = Math.round((performance.now() - t0) * 10) / 10;
    },

    // The colours of a season, for the land before (0) or behind (1) the front.
    dress(i, s, biome = W3.biome) {
      const u = this.u,
        pal = SEASON_PAL[s],
        look = W3.look(biome),
        own = look.ground || {};
      for (const k in OWN) u[k + '_' + i].value.set((own[k] || OWN[k])[s]);
      for (const k in KINDS) u[k + '_' + i].value.setRGB(...(look[KINDS[k]] || [0, 0, 0]));
      for (const k in PAL) u[k + '_' + i].value.set(own[k] ? own[k][s] : (s === 3 && AUTUMN[k]) || pal[PAL[k]]);
      u.uIceT.value.setComponent(i, s === 0 ? 1 : 0);
      u.uLeafT.value.setComponent(i, s === 3 ? 1 : s === 1 ? 0.45 : 0);
    },
    // Sends a new front over the island. One that still waits has changed nothing yet and is replaced.
    begin(W, s) {
      const u = this.u,
        snow = u.uTurnSnow.value;
      if (turn.stage === 'wait') {
        turn.to = turn.from;
        turn.bTo = turn.bFrom;
      } else snow.x = snow.y;
      turn.start(s);
      this.dress(0, turn.from, turn.bFrom);
      this.dress(1, s, turn.bTo);
      snow.y = this.snowTo(W, s);
      u.uTurnC.value.set(RIM[s]).multiplyScalar(0.16);
    },
    snowTo: (W, s) => (s === 0 ? 1 : W.weather === 'snow' ? 0.45 : 0),

    // Heights, normals and the soft owned-land field. When land is bought or given back only the vertices near it change.
    shape(W, game, all) {
      const { h, e, e0, d: sd, crag, base, dip, raw, own, wat, pth, tmp2 } = this,
        at = this.geo.attributes,
        P = at.position.array,
        NR = at.normal.array,
        G = at.aG.array,
        U = W.U,
        S = W.smooth;
      let c0 = 0,
        c1 = 0,
        r0 = 0,
        r1 = 0;
      const had = this.had || new Set(),
        fresh = [...game.owned].filter((k) => !had.has(k)).concat([...had].filter((k) => !game.owned.has(k)));
      this.had = new Set(game.owned);
      if (all) {
        c0 = r0 = -99;
        c1 = r1 = 99;
      } else {
        if (!fresh.length) return;
        c0 = r0 = 99;
        c1 = r1 = -99;
        for (const k of fresh) {
          const [c, r] = k.split(',').map(Number);
          c0 = Math.min(c0, c);
          c1 = Math.max(c1, c + 1);
          r0 = Math.min(r0, r);
          r1 = Math.max(r1, r + 1);
        }
      }
      const pad = 2 * SOFT + 3,
        K = (v) => Math.max(0, Math.min(NX - 1, v)),
        J = (v) => Math.max(0, Math.min(NY - 1, v));
      const ka = K(Math.floor((c0 - X0) * D) - 3),
        kb = K(Math.ceil((c1 - X0) * D) + 3),
        ja = J(Math.floor((r0 - Y0) * D) - 3),
        jb = J(Math.ceil((r1 - Y0) * D) + 3);
      for (let j = ja; j <= jb; j++)
        for (let k = ka, i = j * NX + ka; k <= kb; k++, i++) {
          const x = X0 + k / D,
            y = Y0 + j / D;
          raw[i] = W.maskAt('owned', x, y);
          if (all) {
            wat[i] = W.maskAt('water', x, y);
            pth[i] = W.maskAt('path', x, y);
          }
          // Level turf out to the coast (heightAt has a slope there), then a sheer drop behind the cliff and a beach.
          let v = W.heightAt(x, y) + 11 * W.maskAt('water', x, y) + 46 * S(-0.35, 0.75, e0[i]);
          if (sd[i] > -0.6) {
            v += (-0.6 - v) * S(-0.6, -0.1, sd[i]) - 46 * S(-0.02, 0.06, sd[i]); // level with the turf on the cliff where they meet
            let shelf = -27.3 - (e[i] - 0.3) * 5.1 + crag[i];
            for (const f of this.falls) shelf -= 5 * Math.exp(-((x - f.lx) ** 2 + (y - f.ly) ** 2) / 0.16);
            const d = v - shelf;
            v = shelf + (d > 3 ? d : d < -3 ? 0 : ((d + 3) * (d + 3)) / 12);
          }
          base[i] = v;
        }
      // Two box blurs of the owned field, worked out in a scratch copy around the changed part.
      const ea = K(ka - pad),
        eb = K(kb + pad),
        fa = J(ja - pad),
        fb = J(jb + pad),
        ea2 = K(ea - pad),
        eb2 = K(eb + pad),
        fa2 = J(fa - pad),
        fb2 = J(fb + pad);
      for (let j = fa2; j <= fb2; j++) tmp2.set(raw.subarray(j * NX + ea2, j * NX + eb2 + 1), j * NX + ea2);
      this.blur(tmp2, SOFT, J(fa - SOFT), J(fb + SOFT), K(ea - SOFT), K(eb + SOFT));
      this.blur(tmp2, SOFT, fa, fb, ea, eb);
      for (let j = fa; j <= fb; j++) own.set(tmp2.subarray(j * NX + ea, j * NX + eb + 1), j * NX + ea);
      if (all) {
        // Pond beds slope in gently; their depth also goes to a texture for the water shader.
        const bd = this.basin.image.data,
          wide = h;
        this.blur(wat, 4);
        this.blur(pth, 3);
        for (let i = 0; i < N; i++) {
          wide[i] = dip[i] = S(0.3, 0.95, wat[i]);
          bd[i * 4] = dip[i] * 255;
        }
        this.blur(wide, 7);
        for (let i = 0; i < N; i++) bd[i * 4 + 1] = wide[i] * 255;
        this.basin.needsUpdate = true;
        for (let i = 0; i < N; i++) h[i] = base[i] - 11 * dip[i];
      } else
        for (let j = ja; j <= jb; j++)
          for (let k = ka, i = j * NX + ka; k <= kb; k++, i++) h[i] = base[i] - 11 * dip[i];
      const cell = U / D; // the last vertices before the drop are level, or the light would draw a line along the turf there
      for (let j = fa; j <= fb; j++)
        for (let k = ea, i = j * NX + ea; k <= eb; k++, i++) {
          const lip = sd[i] > -0.2 && sd[i] < 0.03 ? 0 : 1,
            dx = lip * (h[k ? i - 1 : i] - h[k < NX - 1 ? i + 1 : i]),
            dz = lip * (h[j ? i - NX : i] - h[j < NY - 1 ? i + NX : i]),
            l = 1 / Math.hypot(dx, dz, 2 * cell);
          P[i * 3 + 1] = h[i];
          NR[i * 3] = dx * l;
          NR[i * 3 + 1] = 2 * cell * l;
          NR[i * 3 + 2] = dz * l;
          G[i * 4] = own[i];
          G[i * 4 + 1] = e[i];
          G[i * 4 + 2] = wat[i];
          G[i * 4 + 3] = pth[i];
        }
      for (const a of ['position', 'normal', 'aG']) {
        const b = at[a];
        b.clearUpdateRanges();
        if (!all && this.shaped) b.addUpdateRange(fa * NX * b.itemSize, (fb - fa + 1) * NX * b.itemSize);
        b.needsUpdate = true;
      }
      this.shaped = true;
      this.geo.setIndex(this.fullIndex);
      this.geo.setDrawRange(0, Infinity);
      this.lean = leanGround(P, NR, G, this.err, this.leanIndex.array); // see thin()
    },

    // One quad per water tile and per neighbour of one; the shader cuts the shore out of them.
    fillPonds(W) {
      const T = W.T,
        U = W.U,
        tiles = new Set(),
        q = [],
        ix = [];
      for (const key in BLOCKS)
        if (BLOCKS[key] === 'water') {
          const [c, r] = key.split(',').map(Number);
          for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) tiles.add(c + a + ',' + (r + b));
        }
      for (const key of tiles) {
        const [c, r] = key.split(',').map(Number),
          n = q.length / 3;
        q.push(
          c * U,
          WATER_Y,
          r * U,
          c * U,
          WATER_Y,
          (r + 1) * U,
          (c + 1) * U,
          WATER_Y,
          (r + 1) * U,
          (c + 1) * U,
          WATER_Y,
          r * U,
        );
        ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(q, 3));
      g.setAttribute(
        'normal',
        new T.Float32BufferAttribute(
          q.map((_, i) => (i % 3 === 1 ? 1 : 0)),
          3,
        ),
      );
      g.setIndex(ix);
      this.pond.geometry.dispose();
      this.pond.geometry = g;
      this.pond.visible = ix.length > 0;
      // Where the mirror image is looked up: the sea shows it from 0.86 tiles off the coast, a pond everywhere.
      this.pools = W.mirrorGrid(W.COLS * U, W.ROWS * U, ix.length ? [W.SEA, WATER_Y] : [W.SEA], (x, z, y) =>
        y === W.SEA ? W.islandSD(x / U, z / U) > 0.5 : W.maskAt('water', x / U, z / U) > 0,
      );
    },

    // Springs: where a pond lies close to the coast we can see, its water leaves the rock and falls into the sea.
    findFalls(W) {
      const T = W.T,
        U = W.U,
        { P } = this.coast,
        wet = Object.keys(BLOCKS)
          .filter((k) => BLOCKS[k] === 'water')
          .map((k) => k.split(',').map((v) => +v + 0.5)),
        best = [],
        falls = (this.falls = []);
      P.forEach((p, i) => {
        if (i % 3 || p.nx + p.ny < 0.75) return;
        let d = 99;
        for (const [x, y] of wet) d = Math.min(d, Math.hypot(p.x - x, p.y - y));
        if (d < 5.2) best.push([d + 0.6 * W.noise(i * 0.05, 3), i]);
      });
      best.sort((a, b) => a[0] - b[0]);
      for (const [d, i] of best) {
        const p = P[i];
        if (falls.length === FALLS) break;
        if (falls.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < 3.4)) continue;
        falls.push({ x: p.x, y: p.y, i, w: 0.1 + 0.05 * Math.max(0, 1 - d / 5), top: -5.2 });
      }
      const pos = [],
        nor = [],
        aQ = [],
        ix = [];
      this.u.uFalls.value.forEach((v) => v.set(0, 0, 0, 0));
      falls.forEach((f, q) => {
        const p = P[f.i],
          o0 = cliffOut(this.cl, f.i, f.top);
        let out = o0 - 0.02;
        const pts = [];
        this.u.uFalls.value[q].set(p.x + p.nx * o0, p.y + p.ny * o0, f.w, f.top);
        for (let k = 0; k <= 26; k++) {
          const v = k / 26,
            y = f.top - 0.6 - (W.SEA * -1 + f.top + 0.2) * v;
          let rock = 0;
          for (let s = -3; s <= 3; s++) rock = Math.max(rock, cliffOut(this.cl, f.i + s, y));
          out = Math.max(out + (k < 8 ? 0.017 * (1 - k / 8) : 0), k ? rock + 0.028 : out);
          pts.push([out, y, v]);
        }
        f.lx = p.x + p.nx * (out + 0.06);
        f.ly = p.y + p.ny * (out + 0.06);
        for (const [o, y, v] of pts)
          for (let k = 0; k <= 8; k++) {
            const a = k / 4 - 1,
              w = f.w * (0.86 + 0.3 * v),
              oo = o + 0.035 * (1 - a * a),
              n = pos.length / 3;
            pos.push((p.x + p.nx * oo - p.ny * a * w) * U, y, (p.y + p.ny * oo + p.nx * a * w) * U);
            nor.push(p.nx - p.ny * a * 0.6, 0.25, p.ny + p.nx * a * 0.6);
            aQ.push(a, v, W.SEA * -1 + f.top, q * 0.37 + 0.11);
            if (v < 1 && k < 8) ix.push(n, n + 9, n + 1, n + 1, n + 9, n + 10);
          }
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      g.setAttribute('aQ', new T.Float32BufferAttribute(aQ, 4));
      g.setIndex(ix);
      this.fall.geometry.dispose();
      this.fall.geometry = g;
      this.fall.visible = ix.length > 0;
      const a = this.shoreF,
        w = SH.w * SH.px;
      for (let i = 0; i < a.length; i += 4) {
        const x = SH.x + (((i / 4) % w) + 0.5) / SH.px,
          y = SH.y + (Math.floor(i / 4 / w) + 0.5) / SH.px;
        let v = 0;
        for (const f of falls) v = Math.max(v, Math.exp(-((x - f.lx) ** 2 + (y - f.ly) ** 2) / 0.14));
        a[i + 1] = v;
      }
      this.sendShore(W);
    },
    // Distance from every point near the shore to the closest boulder, for the foam around them.
    rocksToShore(W) {
      const a = this.shoreF,
        w = SH.w * SH.px,
        hh = SH.h * SH.px;
      for (let i = 0; i < a.length; i += 4) {
        const x = SH.x + (((i / 4) % w) + 0.5) / SH.px,
          y = SH.y + (Math.floor(i / 4 / w) + 0.5) / SH.px,
          d = W.islandSD(x, y),
          f = W.smooth(4.4, 2.6, d);
        a[i] = 1.5;
        a[i + 2] = d + (W.noise(x * 2.3, y * 2.3) - 0.5) * 0.5 * f;
        a[i + 3] = d;
      }
      for (const [x, y, z] of this.boulders) {
        const r = (z / W3.U) * 0.95,
          cx = (x - SH.x) * SH.px,
          cy = (y - SH.y) * SH.px,
          R = Math.ceil((1.5 + r) * SH.px);
        for (let j = Math.max(0, Math.floor(cy) - R); j <= Math.min(hh - 1, cy + R); j++)
          for (let k = Math.max(0, Math.floor(cx) - R); k <= Math.min(w - 1, cx + R); k++) {
            const d = Math.max(0, Math.hypot(k + 0.5 - cx, j + 0.5 - cy) / SH.px - r),
              i = (j * w + k) * 4;
            a[i] = Math.min(a[i], d);
          }
      }
    },
    sendShore(W) {
      const a = this.shoreF,
        b = this.shore.image.data;
      for (let i = 0; i < a.length; i++) b[i] = W.T.DataUtils.toHalfFloat(a[i]);
      this.shore.needsUpdate = true;
    },

    // The world seen from under the sea, at half size. The view is parallel, so this one image serves level water at any height.
    drawMirror(W) {
      const R = W.renderer,
        C = W.camera,
        M = this.mirrorCam,
        rt = this.mirrorRT,
        u = this.u,
        vw = C.right - C.left + 2 * MIRROR_PAD,
        vh = C.top - C.bottom + 2 * MIRROR_PAD,
        v = this.v;
      const w = Math.max(8, Math.round((vw * W.pxPerUnit * W.pr) / 2)),
        h = Math.max(8, Math.round((vh * W.pxPerUnit * W.pr) / 2));
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      this.mirrorK = W.pxPerUnit;
      M.left = C.left - MIRROR_PAD;
      M.right = C.right + MIRROR_PAD;
      M.top = C.top + MIRROR_PAD;
      M.bottom = C.bottom - MIRROR_PAD;
      M.near = C.near;
      M.far = C.far;
      M.updateProjectionMatrix();
      C.getWorldDirection(v);
      M.position.set(C.position.x, 2 * W.SEA - C.position.y, C.position.z);
      M.lookAt(M.position.x + v.x, M.position.y - v.y, M.position.z + v.z);
      M.updateMatrixWorld();
      // The near plane is the water itself: nothing below it shows up. Row 3 of the projection becomes height above the sea.
      v.set(0, 1, 0).transformDirection(M.matrixWorldInverse);
      const P = M.projectionMatrix.elements,
        k = 2 / 700,
        d = M.position.y - W.SEA - 0.3;
      P[2] = k * v.x;
      P[6] = k * v.y;
      P[10] = k * v.z;
      P[14] = k * d - 1;
      M.projectionMatrixInverse.copy(M.projectionMatrix).invert();
      u.uReflM.value
        .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1)
        .multiply(M.projectionMatrix)
        .multiply(M.matrixWorldInverse);
      u.uReflS.value.set(1 / vw, 1 / vh);
      const hid = this.hidden,
        eye = W.mirrorEye(C, M, this.eye),
        dry = !W.noTrim && W.uniforms.uWet.value <= 0.01, // the wet road mirrors everything along it
        PLACED = this.placed,
        out = (o) =>
          dry &&
          o.isInstancedMesh &&
          (o.userData.foe || PLACED.has(o.parent.name)) &&
          !W.mirrorShows(o, this.pools, eye);
      hid.length = 0;
      W.scene.traverseVisible((o) => {
        if (o.userData.noMirror || out(o)) {
          hid.push(o);
          return;
        }
        if ((o.isMesh || o.isPoints || o.isLine) && (o.material.transparent || (o.isInstancedMesh && o.count > 4000)))
          hid.push(o);
      });
      for (const o of hid) o.visible = false;
      // From afar the models come in a rough copy (see roughOf in trim.js).
      const swap = this.swapped;
      swap.length = 0;
      if (!W.noTrim && W.pxPerUnit * W.pr < 2.8 && W.roughOf)
        W.scene.traverseVisible((o) => {
          const g = o.isMesh && o !== this.ground && o !== this.fringe && W.roughOf(o.geometry);
          if (g) {
            swap.push(o, o.geometry);
            o.geometry = g;
          }
        });
      const bg = W.scene.background,
        sh = R.shadowMap.autoUpdate,
        a = R.getClearAlpha();
      R.getClearColor(this.clear);
      W.scene.background = null;
      R.shadowMap.autoUpdate = false;
      R.setClearColor(0x000000, 0);
      u.uRefl.value = this.black;
      const sun = this.sunLight.shadow,
        was = sun.radius;
      sun.radius = -1; // one shadow sample a pixel is enough here, see getShadow in core.js
      R.setRenderTarget(rt);
      R.clear();
      R.render(W.scene, M);
      R.setRenderTarget(null);
      sun.radius = was;
      u.uRefl.value = rt.texture;
      W.scene.background = bg;
      R.shadowMap.autoUpdate = sh;
      R.setClearColor(this.clear, a);
      for (const o of hid) o.visible = true;
      for (let i = 0; i < swap.length; i += 2) swap[i].geometry = swap[i + 1];
    },

    inMirror(W) {
      const a = this.eye,
        b = W.mirrorEye(W.camera, W.camera, this.eyeNow),
        k = W.pxPerUnit / this.mirrorK;
      return b[0] >= a[0] && b[1] >= a[1] && b[2] <= a[2] && b[3] <= a[3] && k < 1.25 && k > 0.8;
    },

    // A changed ground is drawn with the full grid until the lean one is worked out, a millisecond a frame.
    thin() {
      const t = performance.now();
      let r;
      do r = this.lean.next();
      while (!r.done && performance.now() - t < 1);
      if (!r.done) return;
      const ix = this.leanIndex;
      this.lean = null;
      ix.clearUpdateRanges();
      ix.addUpdateRange(0, r.value);
      ix.needsUpdate = true;
      this.geo.setIndex(ix);
      this.geo.setDrawRange(0, r.value);
    },

    frame(W, game, time, dt) {
      if (this.lean && W.shown) this.thin();
      const k = 1 - Math.exp(-dt * 1.8),
        u = this.u,
        wx = W.weather,
        snow = u.uTurnSnow.value;
      // A season that came while the last one was still arriving waits for its turn.
      if (turn.next !== null && turn.stage !== 'run') {
        const s = turn.next;
        turn.next = null;
        if (s !== turn.to) this.begin(W, s);
      }
      turn.step(dt);
      // The lantern flares up as it sends the new season out.
      if (turn.stage === 'run' && turn.from !== turn.to) {
        const h = W.uniforms.uHearth.value,
          k = W.smooth(FIRST, 0.25, this.u.uTurn.value) * W.smooth(LAST, 0.6, this.u.uTurn.value);
        if (h.z > 0) W.light(h.x * W.U, 95, h.y * W.U, 0xffd488, 0.09 * k, 420);
      }
      const f = u.uTurn.value;
      u.uTurnSea.value = f > 2 ? 1 : W.smooth(FIRST, LAST, f);
      snow.y += (this.snowTo(W, turn.to) - snow.y) * k;
      this.ice += ((turn.to === 0 ? 1 : 0) - this.ice) * k;
      const to = (n, v, r = k) => {
        u[n].value += (v - u[n].value) * r;
      };
      to('uRain', wx === 'rain' || wx === 'storm' ? 1 : 0);
      to('uSeas', (SEAS[wx] === undefined ? 0.34 : SEAS[wx]) * (turn.to === 0 ? 0.62 : 1), 1 - Math.exp(-dt * 0.7));
      u.uSwell.value += dt * (0.62 + 0.75 * u.uSeas.value);
      u.uFlow.value += dt * (1 - this.ice) * (1 + 0.35 * u.uRain.value);
      u.uSunK.value = Math.min(1.1, this.sunLight.intensity / 3.8);
      // A new mirror image is needed only every fourth frame (see W.beat in core.js), also while the camera moves: the image
      // stays where it was drawn in the world, and it is a little wider than the screen. Sooner only when the screen leaves it.
      // A picture that is dealt over several page frames draws it in the second, because the first is the longest.
      W.late = null;
      if (!W.gfx.mirror) {
        u.uRefl.value = this.black;
        this.mirrorK = 0; // drawn afresh when it comes back
        return;
      }
      if (!W.shown) return;
      if (!this.mirrorK || !this.inMirror(W)) this.drawMirror(W);
      else if (W.beat === 1) {
        if (W.slices > 1) W.late = this;
        else this.drawMirror(W);
      }
    },
  });
})();
