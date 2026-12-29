// World FX: a transparent three.js overlay drawn above the Phaser map. It only reads game state
// (season, weather kind, scene visibility) and never changes it. Effects:
//   shafts    soft sun glow and god rays from the top-left, with a slow warm breathing wash (golden hour)
//   particles GPU points, one set per season (pollen, blossom, leaves, snow) and rising heat motes in heatwaves
//   haze      soft drifting fog banks in fog, rain and storm weather
// Everything is screen-space, so the overlay needs no camera mapping. The overlay sits on top of the Phaser
// canvas with pointer-events:none, so clicks reach the game. Three.js is imported lazily from the same pinned
// jsDelivr build that TowerRender uses, so the module is downloaded once. If three or WebGL fails, nothing shows
// and the game runs unchanged.
const WorldFX = (() => {
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js';
  const FX_KEY = 'td_world_fx_v1';
  // Effect switches, saved on this device. Toggle from the console with WorldFX.set('haze', false).
  const FX = { shafts: true, particles: true, haze: true };
  try {
    Object.assign(FX, JSON.parse(localStorage.getItem(FX_KEY)) || {});
  } catch (e) {
    /* storage unavailable */
  }

  const LOGICAL_H = 640; // the Phaser canvas is always LW x 640 logical units
  let T = null,
    initPromise = null,
    built = false,
    failed = false;
  let renderer = null,
    world = null,
    camera = null,
    el = null,
    shaftMat = null,
    shaftMesh = null;
  let layers = {},
    haze = [],
    softTexture = null,
    lastRect = '',
    frameN = 0,
    t0 = 0,
    live = null;

  const SEASON_LAYER = ['snow', 'petals', 'pollen', 'leaves'];
  // Light colour and strength per season, then the weather multiplier on top.
  const SUN = [0xfff1c8, 0xfff0c4, 0xffe08a, 0xffb866];
  const SHAFT = [0.11, 0.13, 0.15, 0.14];
  const WEATHER_SHAFT = { clear: 1, rain: 0.55, fog: 0.6, wind: 1.1, storm: 0.25, snow: 0.8, heat: 1.45 };
  const HAZE = {
    fog: { n: 16, color: 0xdfe6ee, op: [0.14, 0.24], size: [240, 360] },
    rain: { n: 6, color: 0xb9c6d6, op: [0.05, 0.09], size: [260, 380] },
    storm: { n: 8, color: 0x7d879c, op: [0.1, 0.16], size: [280, 400] },
  };
  // Point layers. mode: 0 drift in place, 1 fall, 2 rise. shape: 0 soft dot, 1 petal or leaf, 2 sparkle.
  const LAYER_CFG = {
    snow: { n: 190, mode: 1, shape: 2, colA: 0xffffff, colB: 0xcfe9ff, size: [4, 9], spin: 0, speed: 0.8, alpha: 0.9 },
    petals: {
      n: 120,
      mode: 1,
      shape: 1,
      colA: 0xffc6df,
      colB: 0xffe3f0,
      size: [6, 11],
      spin: 1.2,
      speed: 0.9,
      alpha: 0.85,
    },
    pollen: {
      n: 200,
      mode: 0,
      shape: 0,
      colA: 0xffe27a,
      colB: 0xfff7c9,
      size: [2.5, 5.5],
      spin: 0,
      speed: 1.0,
      alpha: 0.8,
    },
    leaves: {
      n: 150,
      mode: 1,
      shape: 1,
      colA: 0xc8602a,
      colB: 0xe8b44a,
      size: [6, 10],
      spin: 0.9,
      speed: 0.85,
      alpha: 0.92,
    },
    heat: {
      n: 100,
      mode: 2,
      shape: 0,
      colA: 0xffb070,
      colB: 0xfff0c0,
      size: [2, 4.5],
      spin: 0,
      speed: 1.0,
      alpha: 0.32,
    },
  };

  const VERT = `
    uniform float uTime, uSpeed, uSpin, uPR, uW, uH, uSizeMin, uSizeMax, uAlpha;
    uniform float uMode;
    uniform vec3 uColA, uColB;
    attribute vec4 aSeed;
    varying float vA, vRot;
    varying vec3 vCol;
    void main() {
      float t = uTime * uSpeed;
      vec2 p = aSeed.xy;
      float fade = 1.0;
      if (uMode < 0.5) {
        p += vec2(sin(t * 0.37 + aSeed.z * 6.283), cos(t * 0.29 + aSeed.w * 6.283)) * vec2(0.025, 0.02);
        fade = 0.55 + 0.45 * sin(uTime * (0.8 + aSeed.w * 1.7) + aSeed.z * 40.0);
      } else if (uMode < 1.5) {
        p.y = fract(aSeed.y + t * (0.035 + 0.03 * aSeed.w));
        p.x = fract(aSeed.x + 0.02 * sin(t * 0.9 + aSeed.z * 6.283) + t * 0.006 * (aSeed.w - 0.5));
        fade = smoothstep(0.0, 0.08, p.y) * smoothstep(1.0, 0.92, p.y);
      } else {
        p.y = fract(aSeed.y - t * (0.06 + 0.05 * aSeed.w));
        p.x = fract(aSeed.x + 0.012 * sin(t * 3.0 + aSeed.z * 6.283) * (1.0 - p.y));
        fade = smoothstep(0.0, 0.08, p.y) * smoothstep(1.0, 0.92, p.y);
      }
      vec2 pos = vec2(p.x * uW, p.y * uH);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
      gl_PointSize = mix(uSizeMin, uSizeMax, aSeed.w) * uPR;
      vA = uAlpha * fade;
      vRot = aSeed.z * 6.283 + uTime * (0.6 + aSeed.w) * uSpin;
      vCol = mix(uColA, uColB, fract(aSeed.z * 7.13));
    }`;
  const FRAG = `
    uniform float uShape;
    varying float vA, vRot;
    varying vec3 vCol;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float a;
      if (uShape < 0.5) {
        a = 1.0 - smoothstep(0.35, 1.0, length(c) * 2.0);
      } else if (uShape < 1.5) {
        float s = sin(vRot), co = cos(vRot);
        vec2 r = vec2(c.x * co - c.y * s, c.x * s + c.y * co);
        a = 1.0 - smoothstep(0.7, 1.0, length(r * vec2(4.5, 2.0)));
      } else {
        float cx = abs(c.x), cy = abs(c.y);
        float star = exp(-cx * 34.0) * exp(-cy * 5.0) + exp(-cy * 34.0) * exp(-cx * 5.0);
        a = clamp(star * 0.9 + exp(-length(c) * 14.0) * 0.6, 0.0, 1.0);
      }
      a *= vA;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vCol, a);
    }`;
  // Full-width light plane: god rays fan out from a sun above the top-left corner, plus a warm wash.
  const SHAFT_VERT = `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const SHAFT_FRAG = `
    uniform vec2 uRes, uSun;
    uniform float uTime, uStrength, uMapH, uWarmth;
    uniform vec3 uSunCol, uWarm;
    varying vec2 vUv;
    void main() {
      vec2 p = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
      vec2 d = p - uSun;
      float dist = length(d);
      float ang = atan(d.x, d.y);
      float t = uTime;
      float r1 = 0.5 + 0.5 * sin(ang * 11.0 + sin(ang * 3.0 + t * 0.21) * 1.7 + t * 0.04);
      float r2 = 0.5 + 0.5 * sin(ang * 23.0 - t * 0.09 + 1.3);
      float rays = pow(r1, 4.0) * (0.55 + 0.45 * r2);
      float shafts = rays * exp(-dist / (uRes.x * 0.75));
      float glow = exp(-dist / (uRes.x * 0.22)) * 0.55;
      float lum = (shafts * 0.9 + glow) * uStrength * (0.92 + 0.08 * sin(t * 1.7));
      float wash = (p.x / uRes.x) * uWarmth;
      lum *= 1.0 - smoothstep(uMapH - 10.0, uMapH, p.y);
      vec3 col = mix(uSunCol, uWarm, clamp(dist / (uRes.x * 0.6), 0.0, 1.0));
      col = mix(col, uWarm, wash * 0.6);
      gl_FragColor = vec4(col, clamp(lum + wash * 0.04, 0.0, 1.0));
    }`;

  // Shared settings: saved between visits, and a short check that the environment is usable.
  function saveFx() {
    try {
      localStorage.setItem(FX_KEY, JSON.stringify(FX));
    } catch (e) {
      /* storage unavailable */
    }
  }
  function logicalW() {
    return typeof LW !== 'undefined' ? LW : 960;
  }
  function mapH() {
    return typeof PANEL_Y !== 'undefined' ? PANEL_Y : 572;
  }

  function makeLayer(cfg) {
    const n = cfg.n;
    const seed = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) seed[i] = Math.random();
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aSeed', new T.BufferAttribute(seed, 4));
    const mat = new T.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: cfg.speed },
        uSpin: { value: cfg.spin },
        uPR: { value: 1 },
        uW: { value: logicalW() },
        uH: { value: mapH() },
        uMode: { value: cfg.mode },
        uShape: { value: cfg.shape },
        uSizeMin: { value: cfg.size[0] },
        uSizeMax: { value: cfg.size[1] },
        uAlpha: { value: cfg.alpha },
        uColA: { value: new T.Color(cfg.colA) },
        uColB: { value: new T.Color(cfg.colB) },
      },
    });
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = false;
    return pts;
  }

  function softTex() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return new T.CanvasTexture(c);
  }

  // Builds the renderer and every object once. Throws when WebGL is unavailable; init() catches that.
  function build() {
    const canvas = document.createElement('canvas');
    renderer = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
      powerPreference: 'low-power',
    });
    renderer.setClearColor(0x000000, 0);
    el = renderer.domElement;
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, { position: 'fixed', pointerEvents: 'none', zIndex: '2', display: 'none' });
    document.body.appendChild(el);

    world = new T.Scene();
    camera = new T.OrthographicCamera(0, logicalW(), 0, LOGICAL_H, -10, 10); // top = 0, so y runs down like the canvas

    shaftMat = new T.ShaderMaterial({
      vertexShader: SHAFT_VERT,
      fragmentShader: SHAFT_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uRes: { value: new T.Vector2(logicalW(), LOGICAL_H) },
        uSun: { value: new T.Vector2(logicalW() * 0.12, -30) },
        uTime: { value: 0 },
        uStrength: { value: 0 },
        uMapH: { value: mapH() },
        uWarmth: { value: 0 },
        uSunCol: { value: new T.Color(SUN[0]) },
        uWarm: { value: new T.Color(0xff9a4a) },
      },
    });
    shaftMesh = new T.Mesh(new T.PlaneGeometry(1, 1), shaftMat);
    shaftMesh.frustumCulled = false;
    world.add(shaftMesh);

    for (const k of Object.keys(LAYER_CFG)) {
      layers[k] = makeLayer(LAYER_CFG[k]);
      world.add(layers[k]);
    }

    softTexture = softTex();
    for (const kind of Object.keys(HAZE)) {
      const h = HAZE[kind];
      for (let i = 0; i < h.n; i++) {
        const mat = new T.SpriteMaterial({
          map: softTexture,
          color: h.color,
          transparent: true,
          depthWrite: false,
          opacity: 0,
        });
        const sp = new T.Sprite(mat);
        sp.visible = false;
        sp.userData = {
          kind,
          bx: Math.random(),
          by: 0.15 + Math.random() * 0.75,
          s: h.size[0] + Math.random() * (h.size[1] - h.size[0]),
          op: h.op[0] + Math.random() * (h.op[1] - h.op[0]),
          ph: Math.random() * 6.283,
          sp: 0.006 + Math.random() * 0.01,
        };
        world.add(sp);
        haze.push(sp);
      }
    }
    built = true;
  }

  // Loads three once. Resolves true when the overlay is ready, false when three or WebGL is missing.
  function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return false;
      if (!T) T = await import(THREE_URL);
      build();
      t0 = performance.now();
      return true;
    })().catch((e) => {
      failed = true;
      console.warn('WorldFX: three.js overlay unavailable, continuing without it', e);
      return false;
    });
    return initPromise;
  }

  // Fits the overlay to the Phaser canvas's on-screen box, so logical coordinates line up with the game.
  function place(scene) {
    const c = scene.game && scene.game.canvas;
    if (!c || !el) return;
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const key = [r.left, r.top, r.width, r.height, logicalW()].join(',');
    if (key === lastRect) return;
    lastRect = key;
    Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(r.width, r.height, false);
    const W = logicalW(),
      H = LOGICAL_H;
    camera.left = 0;
    camera.right = W;
    camera.top = 0;
    camera.bottom = H;
    camera.updateProjectionMatrix();
    shaftMesh.position.set(W / 2, H / 2, 0);
    shaftMesh.scale.set(W, H, 1);
    shaftMat.uniforms.uRes.value.set(W, H);
    shaftMat.uniforms.uSun.value.set(W * 0.12, -30);
    shaftMat.uniforms.uMapH.value = mapH();
    for (const k of Object.keys(layers)) {
      layers[k].material.uniforms.uW.value = W;
      layers[k].material.uniforms.uH.value = mapH();
    }
  }

  // Shows the overlay for a scene. Loads three on first use. Called from the game scene's create.
  function attach(scene) {
    if (!scene || typeof window === 'undefined') return;
    if (!FX.shafts && !FX.particles && !FX.haze) return;
    if (!scene.__worldFxBound) {
      scene.__worldFxBound = true;
      // Hide on any event that stops the scene from updating, so the overlay never sits over a menu.
      const hide = () => {
        if (live === scene) {
          live = null;
          if (el) el.style.display = 'none';
        }
      };
      scene.events.on('shutdown', hide);
      scene.events.on('pause', hide);
      scene.events.on('sleep', hide);
      const show = () => {
        if (built && !failed) {
          live = scene;
          el.style.display = 'block';
          place(scene);
        }
      };
      scene.events.on('resume', show);
      scene.events.on('wake', show);
    }
    const go = () => {
      if (failed || !scene.sys || !scene.sys.isActive()) return;
      init().then((ok) => {
        if (ok && scene.sys && scene.sys.isActive()) {
          live = scene;
          el.style.display = 'block';
          place(scene);
        }
      });
    };
    // Waits a moment so the menu and the first frames of the map are on screen before three loads.
    if (built) go();
    else scene.time.delayedCall(600, go);
  }

  // Called once per frame from the game's drawAll. Renders only while this scene is the live one.
  function frame(scene) {
    if (!built || live !== scene) return;
    if ((++frameN & 31) === 0) place(scene);
    const t = (performance.now() - t0) / 1000;
    const season = (scene.season | 0) & 3;
    const kind = typeof scene.weatherKey === 'function' ? scene.weatherKey() : 'clear';

    // Light
    shaftMesh.visible = FX.shafts;
    if (FX.shafts) {
      const u = shaftMat.uniforms;
      const mul = WEATHER_SHAFT[kind] != null ? WEATHER_SHAFT[kind] : 1;
      const stormy = kind === 'storm' || kind === 'rain';
      u.uStrength.value = SHAFT[season] * mul;
      u.uSunCol.value.set(stormy ? 0xd8dce8 : SUN[season]);
      u.uTime.value = t;
      u.uWarmth.value = 0.04 + 0.05 * (0.5 + 0.5 * Math.sin(t * 0.03)); // slow golden-hour breathing (about 3.5 minutes)
    }

    // Points: the season's layer, plus rising heat motes in heatwaves
    const want = {};
    if (FX.particles) {
      want[SEASON_LAYER[season]] = true;
      if (kind === 'heat') want.heat = true;
    }
    for (const k of Object.keys(layers)) {
      const on = !!want[k];
      layers[k].visible = on;
      if (on) {
        const uu = layers[k].material.uniforms;
        uu.uTime.value = t;
        uu.uPR.value = renderer.getPixelRatio();
      }
    }

    // Haze: fog banks drift across the map in fog, rain and storm weather
    const W = logicalW(),
      H = mapH();
    for (const sp of haze) {
      const d = sp.userData;
      const on = FX.haze && d.kind === kind;
      sp.visible = on;
      if (!on) continue;
      const x = ((((d.bx + t * d.sp) % 1) + 1) % 1) * (W + 2 * d.s) - d.s;
      sp.position.set(x, d.by * H, 0);
      sp.scale.set(d.s, d.s * 0.55, 1);
      sp.material.opacity = d.op * (0.8 + 0.2 * Math.sin(t * 0.4 + d.ph));
    }

    renderer.render(world, camera);
  }

  // Turns one effect on or off, and remembers the choice on this device.
  function set(name, on) {
    if (!(name in FX)) return;
    FX[name] = !!on;
    saveFx();
    if (live) frame(live);
  }

  return {
    init,
    attach,
    frame,
    set,
    FX,
    get ready() {
      return built && !failed;
    },
  };
})();
