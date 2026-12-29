// Offline 3D bake of the tower sprites (three.js). Classic script: defines the global TowerRender.
// three.js is an ES module, so it is imported dynamically. Each tower type and upgrade tier is rendered once
// into a 240x240 canvas (120x120 logical px, base centre at (60,102)); TowerArt draws the animated parts on top.
// Nothing runs in the sims: the bake only starts in a browser (window and document exist).
const TowerRender = (() => {
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js';
  const TYPES = ['archer', 'cannon', 'frost', 'fire', 'lightning'];
  const NODE_IDS = ['R', 'A2', 'A3', 'B2', 'B3'];
  // Every upgrade state the tree allows: base, R, R+A2, R+A2+A3, R+B2, R+B2+B3.
  const TIERS = ['', 'R', 'R+A2', 'R+A2+A3', 'R+B2', 'R+B2+B3'];
  const SPRITE = { w: 120, h: 120, ox: 60, oy: 102, scale: 2 };
  // Camera: 45 degree azimuth, 30 degree pitch, orthographic, 1 world unit = 1 logical px.
  const SA = Math.SQRT1_2,
    SE = 0.5,
    CE = Math.sqrt(0.75);

  let T = null,
    renderer = null,
    scene = null,
    camera = null,
    glowMap = null;
  let initPromise = null,
    bakeMs = 0;
  const store = {};
  let made = []; // geometries, materials and textures created for the tower being baked

  // The tier key for a list of owned upgrade ids, e.g. ['R','A2'] -> 'R+A2'.
  function keyOf(nodes) {
    const list = nodes || [];
    return NODE_IDS.filter((id) => list.includes(id)).join('+');
  }

  // World point [x right, y up, z toward the viewer] -> screen offset from the base centre (y down).
  function screen(p) {
    const up = -SE * SA * p[0] + CE * p[1] - SE * SA * p[2];
    return { dx: SA * (p[0] - p[2]), dy: -up };
  }

  // Named world anchors per tower and tier. The bake places geometry here and TowerArt's overlays use them too.
  function points(type, tier) {
    const has = (id) => tier.split('+').includes(id);
    if (type === 'archer') return { bow: [14, 26, 0], apex: [0, 56, 0], pole: [0, 74, 0] };
    if (type === 'cannon') return { pivot: [0, 24, 0], wl: [-12, 10, 0], wr: [12, 10, 0] };
    if (type === 'frost') {
      const H = has('B3') ? 52 : 45,
        yq = 17;
      return { cupTop: [0, yq, 0], eq: [0, yq + 0.42 * H, 0], tip: [0, yq + H, 0], bot: [0, 18, 0] };
    }
    if (type === 'fire') return { coals: [0, 24, 0], halo: [0, 30, 0] };
    return { orb: [0, 64, 0], arcL: [-12, 32, 0], arcR: [12, 32, 0] };
  }

  // Screen offsets of the anchors for a tower type and tier key, or null if the type is unknown.
  function anchors(type, tier) {
    if (!TYPES.includes(type)) return null;
    const P = points(type, tier || ''),
      out = {};
    for (const k in P) out[k] = screen(P[k]);
    return out;
  }

  // ---------- three.js helpers (only used once T is loaded) ----------
  function mat(color, rough, metal, extra) {
    const m = new T.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal }, extra || {}));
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
  // Box centred on (x, y, z).
  function cbox(grp, w, h, d, x, y, z, m) {
    return mesh(grp, new T.BoxGeometry(w, h, d), m, x, y, z);
  }
  // Box standing on y0.
  function box(grp, w, h, d, x, y0, z, m) {
    return cbox(grp, w, h, d, x, y0 + h / 2, z, m);
  }
  function cyl(grp, r0, r1, h, seg, x, y0, z, m) {
    return mesh(grp, new T.CylinderGeometry(r0, r1, h, seg), m, x, y0 + h / 2, z);
  }
  function sphere(grp, r, x, y, z, m) {
    return mesh(grp, new T.SphereGeometry(r, 14, 10), m, x, y, z);
  }
  function tube(grp, pts, r, m) {
    return mesh(
      grp,
      new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(p[0], p[1], p[2]))), 48, r, 6, false),
      m,
      0,
      0,
      0,
    );
  }
  function glowSprite(grp, hex, size, x, y, z, opacity) {
    if (!glowMap) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const cx = c.getContext('2d'),
        gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.35, 'rgba(255,255,255,0.4)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      cx.fillStyle = gr;
      cx.fillRect(0, 0, 64, 64);
      glowMap = new T.CanvasTexture(c);
      made.push(glowMap);
    }
    const m = new T.SpriteMaterial({
      map: glowMap,
      color: hex,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity,
    });
    made.push(m);
    const s = new T.Sprite(m);
    s.scale.set(size, size, 1);
    s.position.set(x, y, z);
    grp.add(s);
    return s;
  }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // A convex solid from triangles. Each triangle is wound outward, judged against an interior point.
  function solid(grp, tris, inner, m, x, y, z) {
    const pos = [];
    for (const tri of tris) {
      let [a, b, c] = tri;
      const cen = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      if (dot(cross(sub(b, a), sub(c, a)), sub(cen, inner)) < 0) [b, c] = [c, b];
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals(); // non-indexed, so these are flat face normals
    return mesh(grp, geo, m, x, y, z);
  }
  // Square pyramid on a base of half sizes hw x hd standing on y0 with its apex h above.
  function pyr(grp, hw, hd, h, x, y0, z, m) {
    const c = [
        [-hw, 0, -hd],
        [hw, 0, -hd],
        [hw, 0, hd],
        [-hw, 0, hd],
      ],
      ap = [0, h, 0];
    const tris = [
      [c[0], c[1], ap],
      [c[1], c[2], ap],
      [c[2], c[3], ap],
      [c[3], c[0], ap],
    ];
    return solid(grp, tris, [0, h * 0.35, 0], m, x, y0, z);
  }
  function lying(o) {
    o.rotation.x = Math.PI / 2;
    return o;
  }

  // ---------- the five towers, built in world units around the base centre ----------
  const stoneMat = () => mat(0xbfb49c, 0.92, 0);
  function plinth(grp) {
    box(grp, 44, 4, 32, 0, 0, 0, stoneMat());
  }

  function archer(grp, has) {
    plinth(grp);
    const stone = mat(0xa7a293, 0.92, 0),
      cap = mat(0xcac5b2, 0.9, 0);
    const wood = mat(0xc98f57, 0.78, 0),
      woodDark = mat(0x7a4f2c, 0.8, 0);
    const iron = mat(0x4f545c, 0.42, 0.8),
      gold = mat(0xf2c14e, 0.25, 1);
    box(grp, 30, 14, 24, 0, 4, 0, stone);
    box(grp, 31, 1.2, 25, 0, 18, 0, cap);
    box(grp, 18, 22, 16, 0, 18, 0, wood);
    for (const x of [-6, 0, 6]) box(grp, 0.5, 22, 0.4, x, 18, 8.15, woodDark); // plank seams, front
    for (const z of [-5, 5]) box(grp, 0.4, 22, 0.5, 9.15, 18, z, woodDark); // plank seams, right
    cbox(grp, 1.6, 6, 0.4, -5, 29, 8.2, mat(0x1f2b22, 0.9, 0)); // arrow slit
    if (has('R')) {
      // Reinforced: iron hoops
      cbox(grp, 18.8, 1.3, 16.8, 0, 22.5, 0, iron);
      cbox(grp, 18.8, 1.3, 16.8, 0, 34.5, 0, iron);
    }
    const roof = has('A3') ? mat(0xc9424f, 0.7, 0) : mat(0x5aa852, 0.7, 0);
    pyr(grp, 9.5, 8.5, 16, 0, 40, 0, roof);
    cyl(grp, 0.5, 0.5, 18, 6, 0, 56, 0, iron); // flag pole
    if (has('B3')) sphere(grp, 1.8, 0, 74, 0, gold); // gilded finial
    // The bow: limbs only, the string and nocked arrow are overlay so they can snap.
    const limb = [];
    for (let k = -4; k <= 4; k++) {
      const u = k / 4;
      limb.push([14 + 4.5 * (1 - u * u), 26 + 11 * u, 0]);
    }
    tube(grp, limb, 0.75, mat(0x6b4a25, 0.7, 0));
    if (has('A2')) cbox(grp, 1.6, 6, 1.4, 14, 42, 0, gold); // marksman's sight
    if (has('B2')) {
      // quiver with arrows, leaning left
      const q = cbox(grp, 4, 16, 4, -15, 26, 0, mat(0x6b4a25, 0.8, 0));
      q.rotation.z = 0.3;
      for (const a of [-19, -14]) cbox(grp, 0.6, 8, 0.6, a, 40, 0, mat(0xf2f2e6, 0.5, 0));
    }
  }

  function cannon(grp, has) {
    plinth(grp);
    const wood = mat(0x8a5e36, 0.8, 0),
      iron = mat(0x9aa1ab, 0.42, 0.85),
      dark = mat(0x3a3f46, 0.5, 0.8);
    const gold = mat(0xd9a83c, 0.3, 1);
    box(grp, 24, 4, 16, 0, 4, 0, wood);
    cbox(grp, 16, 14, 12, 0, 15, 0, iron); // cradle: 8 to 22, the trunnion sits at 24
    if (has('R')) {
      // Reinforced: rivets and an iron band on the deck
      for (const x of [-5, 0, 5]) sphere(grp, 0.9, x, 18, 6.1, mat(0xc9ced6, 0.3, 1));
      cbox(grp, 24.6, 1.4, 16.6, 0, 8, 0, dark);
    }
    if (has('A3')) cbox(grp, 16.2, 1.6, 12.2, 0, 19, 0, gold);
    const rim = has('A3') ? gold : mat(0x6b717c, 0.4, 0.9);
    for (const x of [-12, 12]) {
      // iron-rimmed wheels, axle along z
      lying(mesh(grp, new T.CylinderGeometry(7, 7, 2.6, 18), wood, x, 10, 0));
      lying(mesh(grp, new T.CylinderGeometry(7.6, 7.6, 1.2, 18), rim, x, 10, 0));
      lying(mesh(grp, new T.CylinderGeometry(1.4, 1.4, 3.2, 8), dark, x, 10, 0));
    }
    if (has('B3')) {
      // Carpet: gold-tipped shells on the deck
      for (let k = 0; k < 3; k++) {
        const s = sphere(grp, 2.2, 9, 10 + 3 * k, 3, gold);
        s.scale.set(1, 0.8, 1);
      }
    }
  }

  function frost(grp, has) {
    plinth(grp);
    const H = has('B3') ? 52 : 45,
      rx = has('A2') ? 10 : 8.5,
      yq = 17,
      eqY = 0.42 * H;
    const stone = mat(0x8fb7c9, 0.7, 0),
      frostM = mat(0xd4eef8, 0.5, 0);
    box(grp, 22, 8, 18, 0, 4, 0, stone);
    box(grp, 14, 5, 12, 0, 12, 0, mat(0x9fd0e2, 0.6, 0));
    for (const x of [-4, 0, 4]) sphere(grp, 1.5, x, yq + 0.2, 4.5, mat(0xf2fbff, 0.6, 0));
    if (has('B3')) {
      // Permafrost: icicles hanging off the front edge
      for (let i = -2; i <= 2; i++) {
        const c = new T.ConeGeometry(1.3, 5, 6);
        const o = mesh(grp, c, mat(0xd9f4ff, 0.2, 0, { transparent: true, opacity: 0.9 }), i * 5, 9.5, 9.4);
        o.rotation.x = Math.PI;
      }
    }
    // The crystal: a hexagonal double pyramid, glassy with an emissive ice-blue core.
    const ring = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      ring.push([rx * Math.cos(a), 0, rx * Math.sin(a)]);
    }
    const tip = [0, H - eqY, 0],
      bot = [0, -(eqY - 1), 0],
      tris = [];
    for (let i = 0; i < 6; i++) {
      const p0 = ring[i],
        p1 = ring[(i + 1) % 6];
      tris.push([tip, p0, p1], [bot, p1, p0]);
    }
    const crystal = new T.MeshStandardMaterial({
      color: 0xbfe9ff,
      roughness: 0.06,
      metalness: 0.1,
      emissive: 0x2f8fc8,
      emissiveIntensity: 0.45,
      flatShading: true,
      transparent: true,
      opacity: 0.88,
    });
    made.push(crystal);
    solid(grp, tris, [0, 0, 0], crystal, 0, yq + eqY, 0);
    sphere(grp, 3, 0, yq + eqY, 0, mat(0x9fe3ff, 0.3, 0, { emissive: 0x7fd6ff, emissiveIntensity: 1.6 }));
    const pl = new T.PointLight(0x9fe3ff, 40, 0, 1.2);
    pl.position.set(0, yq + eqY, 0);
    grp.add(pl);
    if (has('R')) {
      // Chill: shards round the base
      pyr(grp, 1.2, 1.2, 9, -10, 12, 8, frostM);
      pyr(grp, 1.2, 1.2, 11, 6, 12, 9, frostM);
    }
    if (has('A2')) {
      // Deep Freeze: a spiked crown on the cup
      for (let i = -2; i <= 2; i++) {
        mesh(grp, new T.ConeGeometry(1.6, 6, 5), frostM, i * 3.5, yq + 3, 0);
      }
    }
  }

  function fire(grp, has) {
    plinth(grp);
    const hot = has('A3') ? 0xc0231b : has('A2') ? 0xff4a1c : 0xff7a3d;
    const stone = mat(0x8a8074, 0.9, 0),
      iron = mat(0x5c534a, 0.42, 0.85);
    const col = cyl(grp, 7, 7.5, 16, 10, 0, 4, 0, stone);
    col.scale.z = 0.85;
    mesh(grp, new T.CylinderGeometry(11, 7, 4, 18), iron, 0, 22, 0);
    const coals = new T.Mesh(
      new T.CircleGeometry(9.5, 18),
      mat(0x3a0c06, 0.9, 0, { emissive: hot, emissiveIntensity: 1.7 }),
    );
    made.push(coals.geometry);
    coals.rotation.x = -Math.PI / 2;
    coals.position.set(0, 24.2, 0);
    grp.add(coals);
    const pl = new T.PointLight(hot, 60, 0, 1.2);
    pl.position.set(0, 28, 5);
    grp.add(pl);
    glowSprite(grp, hot, 34, 0, 30, 0, 0.7);
    if (has('R')) {
      // Kindle: iron rim
      lying(mesh(grp, new T.TorusGeometry(11, 0.9, 6, 24), iron, 0, 24, 0));
    }
    if (has('A3')) {
      // Hellfire: horns on the bowl
      for (const s of [-1, 1]) {
        const o = mesh(grp, new T.ConeGeometry(1.6, 9, 6), mat(0x2a2622, 0.5, 0.7), s * 12, 25, 0);
        o.rotation.z = -s * 0.6;
      }
    }
    if (has('B3')) {
      // Brand: a rune obelisk behind the brazier
      cbox(grp, 7, 30, 7, -16, 19, 0, mat(0x4a4038, 0.9, 0));
      const rune = mat(0x222222, 0.6, 0, { emissive: 0xff7a3d, emissiveIntensity: 2 });
      for (let k = 0; k < 3; k++) cbox(grp, 1.6, 3, 0.4, -16, 12 + 7 * k, 3.6, rune);
    }
  }

  function lightning(grp, has) {
    plinth(grp);
    const copper = has('R'),
      coilM = mat(copper ? 0xd08a4a : 0xc8d0dc, 0.35, 1);
    const metal = mat(0x6a6284, 0.45, 0.4),
      base = mat(0x5b5470, 0.6, 0.3);
    cbox(grp, 16, 6, 14, 0, 7, 0, base);
    pyr(grp, 5.5, 5.5, 50, 0, 10, 0, metal);
    for (let k = 0; k < 4; k++) {
      // coils: rings that narrow up the pylon
      const h = 18 + 8 * k,
        r = 5.5 * (1 - (h - 10) / 50) + 1.5;
      lying(mesh(grp, new T.TorusGeometry(r, copper ? 1.1 : 0.55, 6, 28), coilM, 0, h, 0));
    }
    if (has('B2')) {
      // Conductor: copper wire wound up the pylon
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const u = i / 40,
          h = 12 + u * 46,
          a = u * Math.PI * 2 * 2.5,
          r = 5.5 * (1 - (h - 10) / 50) + 0.8;
        pts.push([r * Math.cos(a), h, r * Math.sin(a)]);
      }
      tube(grp, pts, 0.35, mat(0xe0a060, 0.35, 1));
    }
    if (has('A2')) {
      // Storm: a second, smaller rod
      cbox(grp, 3, 20, 3, 10.5, 26, 0, metal);
      sphere(grp, 1.6, 10.5, 37, 0, mat(0xfff06b, 0.3, 0, { emissive: 0xfff06b, emissiveIntensity: 2 }));
    }
    const orbM = mat(0xfff6c0, 0.3, 0, { emissive: 0xfff06b, emissiveIntensity: 2.4 });
    sphere(grp, 5.5, 0, 64, 0, orbM);
    glowSprite(grp, 0xfff06b, 44, 0, 64, 0, 0.9);
    const pl = new T.PointLight(0xfff06b, 50, 0, 1.2);
    pl.position.set(0, 64, 4);
    grp.add(pl);
    if (has('B3')) {
      // Thunderlord: gold ring
      mesh(grp, new T.TorusGeometry(11, 0.8, 6, 28), mat(0xffd34d, 0.3, 1), 0, 64, 0); // lies in the screen plane
    }
  }

  const BUILD = { archer, cannon, frost, fire, lightning };

  // Renders one tower and returns it as a canvas.
  function bakeOne(type, tier) {
    made = [];
    const grp = new T.Group();
    scene.add(grp);
    BUILD[type](grp, (id) => tier.split('+').includes(id));
    renderer.render(scene, camera);
    const out = document.createElement('canvas');
    out.width = SPRITE.w * SPRITE.scale;
    out.height = SPRITE.h * SPRITE.scale;
    out.getContext('2d').drawImage(renderer.domElement, 0, 0);
    scene.remove(grp);
    for (const o of made) if (o.dispose) o.dispose();
    made = [];
    return out;
  }

  function setup() {
    const c = document.createElement('canvas'); // hidden: never attached to the page
    c.width = SPRITE.w * SPRITE.scale;
    c.height = SPRITE.h * SPRITE.scale;
    renderer = new T.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(c.width, c.height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 1.2;

    scene = new T.Scene();
    // Orthographic camera on the 45/30 view. The base centre sits at view origin, so the frustum is offset.
    camera = new T.OrthographicCamera(-SPRITE.ox, SPRITE.w - SPRITE.ox, SPRITE.oy, -(SPRITE.h - SPRITE.oy), 0.1, 2000);
    const D = 400;
    camera.position.set(SA * CE * D, SE * D, SA * CE * D);
    camera.lookAt(0, 0, 0);

    // Warm low sun upper left (shadows fall lower right), violet sky fill, cool rim from behind.
    scene.add(new T.HemisphereLight(0x8c80d0, 0x4a3024, 0.9));
    const sun = new T.DirectionalLight(0xffd9a0, 3.2);
    sun.position.set(-0.45, 0.7, 0.55).multiplyScalar(220); // lights the left (+z) face, the right face falls into violet shade
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 600 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.6;
    sun.shadow.radius = 3;
    scene.add(sun);
    const rim = new T.DirectionalLight(0xbfd8ff, 0.9);
    rim.position.set(-0.6, 0.45, -0.9).multiplyScalar(200);
    scene.add(rim);
    const ground = new T.Mesh(new T.PlaneGeometry(400, 400), new T.ShadowMaterial({ color: 0x2a2358, opacity: 0.45 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
  }

  async function bakeAll() {
    const t0 = performance.now();
    setup();
    for (const type of TYPES) {
      store[type] = {};
      for (const tier of TIERS) {
        try {
          store[type][tier] = bakeOne(type, tier);
        } catch (e) {
          console.warn('TowerRender: bake failed for', type, tier, e);
        }
        await new Promise((r) => setTimeout(r, 0)); // let the game draw a frame between sprites
      }
    }
    renderer.forceContextLoss();
    renderer = null;
    scene = null;
    camera = null;
    glowMap = null;
    bakeMs = performance.now() - t0;
  }

  // Loads three.js and bakes every tower. Resolves true when all sprites are ready, false when WebGL or three.js is missing.
  function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return false;
      T = await import(THREE_URL);
      await bakeAll();
      return true;
    })().catch((e) => {
      console.warn('TowerRender: three.js unavailable, keeping the 2D tower art', e);
      return false;
    });
    return initPromise;
  }

  // The baked canvas for a tower type and tier key, or null when it is not ready.
  function ready(type, tier) {
    const row = store[type];
    return row ? row[tier || ''] || null : null;
  }

  const api = {
    init,
    ready,
    keyOf,
    anchors,
    screen,
    TYPES,
    TIERS,
    SPRITE,
    whenReady: () => initPromise || Promise.resolve(false),
    // Set to true once iso.js draws the baked canvases as textures. Until then TowerArt keeps its 2D art.
    useBaked: false,
    get bakeMs() {
      return bakeMs;
    },
  };
  // Not started here: iso.js calls TowerRender.init() when the game scene opens, so the menu appears first.
  return api;
})();
