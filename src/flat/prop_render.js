// Offline 3D bake of the environment props: trees (per species and season) and boulders (round, slab, shard,
// with or without moss). three.js, classic script: defines the global PropRender. Each prop is a small procedural
// low-poly model, lit like enemy_render.js, rendered once from the tower camera (45 degree azimuth, 30 degree pitch,
// orthographic) into a transparent canvas. Every canvas records its anchor (ox, oy): the ground point under the
// trunk or the stone, so iso.js can place it with setOrigin(ox, oy) and lean trees from that point.
// Nothing is rendered per frame. Only starts in a browser; in Node init() resolves false and nothing is built.
const PropRender = (() => {
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js';
  const S = 3; // canvas pixels per logical unit (1 unit = 1 logical px, as in the 2D art)
  const PAD = 3; // logical margin around each model
  const SPRITE = { scale: S, pad: PAD };
  const SA = Math.SQRT1_2,
    SE = 0.5,
    CE = Math.sqrt(0.75);
  const BARK = 0x5a3b1e,
    ROCK = 0x8a8f9c,
    MOSS = 0x5f8a45;

  let T = null,
    renderer = null,
    scene = null,
    camera = null,
    toonMap = null,
    blobMap = null;
  let initPromise = null,
    bakeMs = 0,
    made = [];
  const trees = [],
    rocks = {};

  // World point -> screen plane [vx right, vy up] of the tower camera.
  function view(x, y, z) {
    return [SA * (x - z), -SE * SA * x + CE * y - SE * SA * z];
  }
  function lerpHex(a, b, t) {
    const mix = (sh) => Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * t);
    return (mix(16) << 16) | (mix(8) << 8) | mix(0);
  }
  function dark(c) {
    return lerpHex(c, 0x141a2a, 0.25);
  }
  function rnd(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // ---------- three.js helpers (only used once T is loaded) ----------
  function mat(color, extra) {
    const m = new T.MeshToonMaterial(Object.assign({ color, gradientMap: toonMap, flatShading: true }, extra || {}));
    made.push(m);
    return m;
  }
  function mesh(grp, geo, m, x, y, z) {
    made.push(geo);
    const o = new T.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    grp.add(o);
    return o;
  }
  // Cylinder centred on (x, y, z); rz tilts it in the screen plane.
  function cylAt(grp, r0, r1, h, x, y, z, m, rz) {
    const o = mesh(grp, new T.CylinderGeometry(r0, r1, h, 7), m, x, y, z);
    o.rotation.z = rz || 0;
    return o;
  }
  function cyl(grp, r0, r1, h, x, y0, z, m) {
    return cylAt(grp, r0, r1, h, x, y0 + h / 2, z, m, 0);
  }
  function sph(grp, r, x, y, z, m, sx, sy, sz) {
    const o = mesh(grp, new T.SphereGeometry(r, 8, 6), m, x, y, z);
    o.scale.set(sx || 1, sy || 1, sz || 1);
    return o;
  }
  // Shifts the vertices of a geometry by a hash of their position, so shared corners move together.
  function jitter(geo, amt, seed) {
    const pos = geo.attributes.position,
      R = rnd(seed),
      memo = new Map();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const k = [x, y, z].map((v) => v.toFixed(3)).join();
      let o = memo.get(k);
      if (!o) {
        o = [(R() - 0.5) * amt, (R() - 0.5) * amt, (R() - 0.5) * amt];
        memo.set(k, o);
      }
      pos.setXYZ(i, x + o[0], y + o[1], z + o[2]);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }
  // Soft contact shadow on the ground under the model.
  function blob(grp, r) {
    const m = new T.MeshBasicMaterial({
      color: 0x2a2050,
      map: blobMap,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });
    const geo = new T.PlaneGeometry(r * 2, r * 2);
    made.push(m, geo);
    const o = new T.Mesh(geo, m);
    o.rotation.x = -Math.PI / 2;
    o.position.y = 0.05;
    grp.add(o);
  }

  // ---------- trees: base at the origin, trunk up the y axis, sized in logical px as the 2D trees ----------
  function pine(grp, P) {
    cyl(grp, 1.1, 1.5, 8, 0, 0, 0, mat(BARK));
    for (let k = 0; k < 3; k++) {
      const base = 7 + k * 5.5,
        hw = 13 - k * 2.6,
        col = k % 2 ? P.leafB : P.leafA;
      mesh(grp, new T.ConeGeometry(hw, 11, 8), mat(col), 0, base + 5.5, 0); // tier: base at 'base', apex 11 up
      mesh(grp, new T.ConeGeometry(hw * 0.55, 5, 8), mat(P.leafC), 0, base + 8.5, 0); // lighter tip
    }
  }
  function round(grp, cA, cB, cC, petal) {
    const R = 10.5,
      top = 9,
      cy = top + 0.55 * R;
    cyl(grp, 1.0, 1.3, top, 0, 0, 0, mat(BARK));
    sph(grp, 0.85 * R, 0, cy, 0, mat(dark(cA)));
    for (let k = 0; k < 6; k++) {
      const th = (k / 6) * Math.PI * 2 + 0.3;
      sph(
        grp,
        0.46 * R,
        Math.cos(th) * 0.62 * R,
        cy + (k % 2 ? 0.12 : -0.08) * R,
        Math.sin(th) * 0.62 * R,
        mat(k % 2 ? cA : cB),
      );
    }
    sph(grp, 0.5 * R, 0, cy + 0.28 * R, 0, mat(cB));
    sph(grp, 0.2 * R, -0.3 * R, cy + 0.45 * R, 0.1 * R, mat(cC));
    if (petal)
      for (let k = 0; k < 5; k++)
        sph(
          grp,
          0.9,
          Math.cos(k * 1.3) * 0.7 * R,
          cy + (0.1 + k * 0.12) * R,
          Math.sin(k * 1.3) * 0.7 * R,
          mat(0xfff0f7),
        );
  }
  function oak(grp, cA, cB) {
    const top = 6.75,
      R = 10.5,
      cy = top + 0.4 * R;
    cyl(grp, 0.9, 1.2, top, 0, 0, 0, mat(BARK));
    for (const s of [-1, 1]) cylAt(grp, 0.5, 0.7, 5.2, s * 2.2, top + 1.1, 0, mat(BARK), -s * 0.55);
    sph(grp, R, 0, cy, 0, mat(dark(cA)), 1.25, 0.65, 1.25);
    for (let k = 0; k < 7; k++) {
      const th = (k / 7) * Math.PI * 2,
        rr = (0.42 + (0.1 * ((k * 3) % 4)) / 3) * R;
      sph(grp, rr, Math.cos(th) * 0.95 * R, cy + 0.05 * R, Math.sin(th) * 0.8 * R, mat(k % 2 ? cA : cB));
    }
  }
  function birch(grp, cA, cB) {
    const top = 12,
      W = 6,
      cy = top + 9;
    cyl(grp, 0.6, 0.85, top, 0, 0, 0, mat(0xe9e4d4));
    for (let k = 0; k < 3; k++) sph(grp, 0.45, 0.6, 3 + k * 4, 0.25, mat(0x3a3028));
    sph(grp, W, 0, cy, 0, mat(dark(cB)), 1, 1.83, 1);
    for (let k = 0; k < 5; k++) {
      const x = (k % 2 ? 1 : -1) * 1.3 * W * (0.3 + 0.12 * k),
        z = (k - 2) * 1.6;
      sph(grp, 2.8 + (k % 2) * 0.9, x, top + 3 + k * 3.2, z, mat(k % 2 ? cA : cB));
    }
  }
  function poplar(grp, cA, cB) {
    const top = 7.2;
    cyl(grp, 0.6, 0.8, top, 0, 0, 0, mat(BARK));
    sph(grp, 1, 0, top + 12, 0, mat(cA), 5.5, 16, 5.5);
    sph(grp, 1, 2.2, top + 12, 0, mat(dark(cA)), 2.4, 15, 4.4);
    sph(grp, 1, -2, top + 16, 0.5, mat(cB), 1.8, 9, 2.5);
  }
  function bush(grp, cA, cB, cC) {
    sph(grp, 1, 0, 3, 0, mat(dark(cA)), 11, 3.5, 9);
    sph(grp, 6.5, -6, 6, 0, mat(cA));
    sph(grp, 5.85, 6, 5, 1.5, mat(cB));
    sph(grp, 7.8, 0, 10, -1, mat(cA));
    sph(grp, 2, -4.5, 15, 0.5, mat(cB));
    sph(grp, 1.1, -6, 17, 0, mat(cC));
  }
  function bare(grp) {
    // dead tree: bare limbs
    const TR = 15;
    cyl(grp, 0.8, 1.3, TR, 0, 0, 0, mat(0x4a3018));
    for (const [sd, hh, len] of [
      [-1, 0.3, 0.9],
      [1, 0.45, 1.0],
      [-1, 0.7, 0.6],
      [1, 0.15, 0.7],
    ]) {
      const by = TR * (1 - hh),
        dx = sd * 9 * len,
        dy = 7 * len,
        L = Math.hypot(dx, dy);
      cylAt(grp, 0.35, 0.6, L, dx / 2, by + dy / 2, 0, mat(0x4a3018), Math.atan2(-dx, dy));
    }
  }
  function willow(grp, cA, cB) {
    const R = 10.5,
      cy = 9 + 0.4 * R;
    cyl(grp, 0.8, 1.1, 9, 0, 0, 0, mat(BARK));
    sph(grp, R, 0, cy, 0, mat(cB), 1.1, 0.65, 1.1);
    for (let k = 0; k < 7; k++) {
      const dx = (k / 6 - 0.5) * 1.8 * R,
        len = R * (0.55 + ((k * 5) % 3) / 6);
      cylAt(grp, 0.25, 0.25, len, dx, cy - 0.2 * R - len / 2, (k % 2 ? 1 : -1) * 1.5, mat(dark(cA)), 0);
    }
  }
  const TREE_BUILD = {
    pine: (g, P) => pine(g, P),
    round: (g, P) => round(g, P.leafA, P.leafB, P.leafC, false),
    blossom: (g, P) => round(g, lerpHex(P.leafA, 0xff9cc8, 0.7), lerpHex(P.leafB, 0xffbfe0, 0.6), 0xfff0f7, true),
    oak: (g, P) => oak(g, P.leafA, P.leafB),
    birch: (g, P) => birch(g, P.leafA, P.leafB),
    poplar: (g, P) => poplar(g, P.leafA, P.leafB),
    bush: (g, P) => bush(g, P.leafA, P.leafB, P.leafC),
    bare: (g) => bare(g),
    willow: (g, P) => willow(g, P.leafA, P.leafB),
  };

  // ---------- rocks: sized to scale 1 (round radius 8, slab 20 wide, shard 14 tall), set on the ground ----------
  const ROCK_BUILD = {
    round(grp, moss) {
      mesh(grp, jitter(new T.IcosahedronGeometry(8, 1), 3.2, 11), mat(ROCK), 0, 6.4, 0).scale.set(1, 0.8, 0.9);
      if (moss)
        mesh(grp, jitter(new T.IcosahedronGeometry(4.6, 1), 1.2, 12), mat(MOSS), 1.2, 11.2, -0.6).scale.set(
          1.25,
          0.32,
          1.05,
        );
    },
    slab(grp, moss) {
      mesh(grp, jitter(new T.BoxGeometry(20, 8, 10), 1.6, 21), mat(ROCK), 0, 4, 0).rotation.y = 0.15;
      if (moss) mesh(grp, jitter(new T.BoxGeometry(16, 1.6, 8), 1.0, 22), mat(MOSS), 1, 8.4, 0).rotation.y = 0.15;
    },
    shard(grp) {
      mesh(grp, jitter(new T.OctahedronGeometry(7, 0), 2.2, 31), mat(ROCK), 0, 9, 0).scale.set(0.9, 1.5, 0.75);
    },
  };

  function setup() {
    const c = document.createElement('canvas'); // hidden: never attached to the page
    renderer = new T.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 1.1;

    scene = new T.Scene();
    camera = new T.OrthographicCamera(-50, 50, 50, -50, 0.1, 2000);
    const D = 400;
    camera.position.set(SA * CE * D, SE * D, SA * CE * D);
    camera.lookAt(0, 0, 0);

    // Same light rig as enemy_render.js: violet sky fill, warm low sun from upper left, cool back light.
    scene.add(new T.HemisphereLight(0x8c80d0, 0x4a3024, 1.0));
    const key = new T.DirectionalLight(0xffd9a0, 2.6);
    key.position.set(-0.45, 0.7, 0.55).multiplyScalar(220);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    Object.assign(key.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 10, far: 600 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.001;
    key.shadow.normalBias = 0.4;
    scene.add(key);
    const back = new T.DirectionalLight(0xbfe0ff, 1.5);
    back.position.set(-0.6, 0.5, -0.9).multiplyScalar(200);
    scene.add(back);

    toonMap = new T.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, T.RedFormat);
    toonMap.minFilter = T.NearestFilter;
    toonMap.magFilter = T.NearestFilter;
    toonMap.needsUpdate = true;
    const bc = document.createElement('canvas');
    bc.width = bc.height = 64;
    const cx = bc.getContext('2d'),
      gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = gr;
    cx.fillRect(0, 0, 64, 64);
    blobMap = new T.CanvasTexture(bc);
  }

  // Renders one prop group. Returns the canvas and its anchor: the fraction of the canvas at which the ground point (0, 0, 0) sits.
  function bakeOne(grp) {
    made = [];
    scene.add(grp);
    grp.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(grp, true);
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const v = view(x, y, z);
          minX = Math.min(minX, v[0]);
          maxX = Math.max(maxX, v[0]);
          minY = Math.min(minY, v[1]);
          maxY = Math.max(maxY, v[1]);
        }
    const left = minX - PAD,
      right = maxX + PAD,
      bottom = minY - PAD,
      top = maxY + PAD;
    const W = Math.max(1, Math.ceil((right - left) * S)),
      H = Math.max(1, Math.ceil((top - bottom) * S));
    Object.assign(camera, { left, right, top, bottom });
    camera.updateProjectionMatrix();
    renderer.setSize(W, H, false);
    renderer.render(scene, camera);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    out.getContext('2d').drawImage(renderer.domElement, 0, 0);
    scene.remove(grp);
    for (const o of made) if (o.dispose) o.dispose();
    made = [];
    const ax = view(0, 0, 0);
    return { canvas: out, ox: (ax[0] - left) / (right - left), oy: (top - ax[1]) / (top - bottom) };
  }

  // Puts the lowest point of a group on the ground (y = 0).
  function settle(grp) {
    grp.updateMatrixWorld(true);
    grp.position.y -= new T.Box3().setFromObject(grp, true).min.y;
  }

  async function bakeAll(palettes, speciesBySeason) {
    const t0 = performance.now();
    setup();
    const pause = () => new Promise((res) => setTimeout(res, 0)); // let the game draw between models
    for (let s = 0; s < palettes.length; s++) {
      trees[s] = {};
      for (const sp of [...new Set(speciesBySeason[s] || [])]) {
        if (!TREE_BUILD[sp]) continue;
        try {
          const grp = new T.Group();
          TREE_BUILD[sp](grp, palettes[s]);
          blob(grp, 9);
          trees[s][sp] = bakeOne(grp);
        } catch (e) {
          console.warn('PropRender: tree bake failed for', sp, e);
        }
        await pause();
      }
    }
    for (const kind of ['round', 'slab', 'shard']) {
      for (const moss of [false, true]) {
        try {
          const grp = new T.Group();
          ROCK_BUILD[kind](grp, moss);
          settle(grp);
          blob(grp, 8);
          rocks[kind + (moss ? '_m' : '')] = bakeOne(grp);
        } catch (e) {
          console.warn('PropRender: rock bake failed for', kind, e);
        }
        await pause();
      }
    }
    renderer.forceContextLoss();
    renderer = null;
    scene = null;
    camera = null;
    toonMap = null;
    blobMap = null;
    bakeMs = performance.now() - t0;
  }

  // Loads three.js and bakes every prop once. palettes = one colour set per season; speciesBySeason = the tree species
  // each season uses. Resolves true when at least one prop is ready, false otherwise (the 2D art is kept).
  function init(palettes, speciesBySeason) {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return false;
      T = await import(THREE_URL);
      await bakeAll(palettes, speciesBySeason);
      return Object.keys(rocks).length > 0 || trees.some((m) => m && Object.keys(m).length > 0);
    })().catch((e) => {
      console.warn('PropRender: three.js unavailable, keeping the 2D trees and rocks', e);
      return false;
    });
    return initPromise;
  }

  // Baked tree for species sp in season s: { canvas, ox, oy }, or null while not ready.
  function tree(sp, s) {
    const m = trees[s];
    return (m && m[sp]) || null;
  }
  // Baked boulder of a kind ('round', 'slab', 'shard'), with or without moss, or null while not ready.
  function rock(kind, moss) {
    return rocks[kind + (moss ? '_m' : '')] || null;
  }

  return {
    init,
    tree,
    rock,
    SPRITE,
    get bakeMs() {
      return bakeMs;
    },
  };
})();
