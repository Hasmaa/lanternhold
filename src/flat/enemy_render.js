// Offline 3D bake of the enemy figures (three.js). Classic script: defines the global EnemyRender.
// Each enemy type is a small procedural low-poly model, posed twice (walk frame 0 'a' and frame 1 'b', opposite
// leg and arm swings), lit with a warm key, a cool fill, a rim light and a toon ramp (armour uses standard shading for
// a metal sheen), outlined with an inked back-face hull, and rendered into a transparent canvas at SPRITE.scale.
// The camera is the tower camera (45 degree azimuth, 30 degree pitch, orthographic); each canvas is cropped to its
// figure, so the feet sit on the bottom edge (origin 0.5, 1). Both frames of a type share one crop, so they swap
// without a size change. Everything is baked once in init(); nothing is rendered per frame. Only starts in a browser.
const EnemyRender = (() => {
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js';
  const TYPES = ['grunt', 'runner', 'shield', 'swarm', 'healer', 'boss', 'tank'];
  const S = 4; // canvas pixels per logical unit (the bake is supersampled; iso.js draws it at ENEMY_SPRITE_H)
  const PAD = 3; // logical margin around each figure
  const SPRITE = { scale: S, pad: PAD };
  const HULL = 1.1; // outline hull scale (ink line about 0.1 logical units thick per part)
  // Camera: 45 degree azimuth, 30 degree pitch. Figures face +x (screen right); the red goblin is turned to face -x.
  const SA = Math.SQRT1_2,
    SE = 0.5,
    CE = Math.sqrt(0.75);

  let T = null,
    renderer = null,
    scene = null,
    camera = null,
    toonMap = null,
    blobMap = null,
    hullMat = null;
  let initPromise = null,
    bakeMs = 0,
    made = [];
  const store = {},
    dims = {};

  // World point -> screen plane [vx right, vy up] of the tower camera.
  function view(x, y, z) {
    return [SA * (x - z), -SE * SA * x + CE * y - SE * SA * z];
  }

  // ---------- three.js helpers (only used once T is loaded) ----------
  function mat(color, extra) {
    const m = new T.MeshToonMaterial(Object.assign({ color, gradientMap: toonMap }, extra || {}));
    made.push(m);
    return m;
  }
  // Metal and polished parts: standard shading so the key light makes a specular sheen on them.
  function metal(color, rough, metalness) {
    const m = new T.MeshStandardMaterial({
      color,
      roughness: rough === undefined ? 0.38 : rough,
      metalness: metalness === undefined ? 0.3 : metalness,
    });
    made.push(m);
    return m;
  }
  function glow(color, k) {
    const m = mat(color, { emissive: color, emissiveIntensity: k || 0.8 });
    m.userData.noHull = true;
    return m;
  }
  // Adds a mesh; unless it is a glow, it also gets an ink hull (a slightly larger back-face copy in near-black).
  function mesh(grp, geo, m, x, y, z) {
    made.push(geo);
    const o = new T.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    grp.add(o);
    if (!(m.userData && m.userData.noHull)) {
      // The hull is a child, so it follows any later scale or rotation the caller sets on the mesh.
      const h = new T.Mesh(geo, hullMat);
      h.scale.setScalar(HULL);
      h.castShadow = false;
      o.add(h);
    }
    return o;
  }
  function cbox(grp, w, h, d, x, y, z, m) {
    return mesh(grp, new T.BoxGeometry(w, h, d), m, x, y, z);
  }
  function cyl(grp, r0, r1, h, seg, x, y0, z, m) {
    return mesh(grp, new T.CylinderGeometry(r0, r1, h, seg), m, x, y0 + h / 2, z);
  }
  function sphere(grp, r, x, y, z, m) {
    return mesh(grp, new T.SphereGeometry(r, 14, 10), m, x, y, z);
  }
  function cone(grp, r, h, x, y, z, m) {
    return mesh(grp, new T.ConeGeometry(r, h, 8), m, x, y, z);
  }
  // A limb hanging from a pivot at (x, y, z). fwd swings it along +x, lat tilts it sideways (z). Returns the pivot group.
  function limb(parent, len, r0, r1, m, x, y, z, fwd, lat) {
    const g = new T.Group();
    g.position.set(x, y, z);
    g.rotation.set(lat || 0, 0, fwd || 0);
    parent.add(g);
    mesh(g, new T.CylinderGeometry(r0, r1, len, 10), m, 0, -len / 2, 0);
    return g;
  }
  // Flat ring lying in the ground plane (y up) or facing sideways (x).
  function ring(grp, r, tube, x, y, z, m, facingX) {
    const o = mesh(grp, new T.TorusGeometry(r, tube, 6, 28), m, x, y, z);
    if (facingX) o.rotation.y = Math.PI / 2;
    else o.rotation.x = Math.PI / 2;
    return o;
  }
  // Upper half-sphere (a helmet or a cap), centred on (x, y, z).
  function dome(grp, r, x, y, z, m) {
    return mesh(grp, new T.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), m, x, y, z);
  }

  // A standing biped facing +x. Arms and legs hang from pivots, so one swing angle poses each one.
  // c = colours (hex), o = proportions, p = pose phase (+1 for frame a, -1 for frame b). Returns the arm pivots { A, B }.
  function humanoid(grp, c, o, p) {
    const hip = o.legLen,
      sh = hip + o.torsoH - 1.5,
      arms = {};
    for (const s of [-1, 1]) {
      const leg = limb(grp, o.legLen, o.legR, o.legR * 0.8, mat(c.legs), 0, hip, s * o.hipZ, s * o.swing * p);
      cbox(leg, o.footX, 2, o.legR * 2.2, 1.2, -o.legLen + 1, 0, mat(c.feet));
      cbox(leg, o.footX * 0.6, 1.2, o.legR * 1.6, o.footX * 0.35 + 1.2, -o.legLen + 1.8, 0, mat(c.feet)); // heel
      const arm = limb(grp, o.armLen, o.armR, o.armR * 0.8, mat(c.arm), 0, sh, s * o.shoulderZ, -s * o.swing * 1.1 * p);
      sphere(arm, o.armR * 1.15, 0, -o.armLen, 0, mat(c.skin));
      arms[s > 0 ? 'A' : 'B'] = arm;
    }
    if (o.boxW) cbox(grp, o.boxD, o.torsoH, o.boxW, 0, hip + o.torsoH / 2, 0, mat(c.body));
    else cyl(grp, o.torsoR0, o.torsoR1, o.torsoH, 12, 0, hip, 0, mat(c.body));
    if (c.belt && o.boxW) cbox(grp, o.boxD + 0.5, 1.8, o.boxW + 0.5, 0, hip + 2.4, 0, mat(c.belt));
    else if (c.belt) cyl(grp, o.torsoR0 * 1.02 + 0.2, o.torsoR1 * 1.02 + 0.2, 1.8, 12, 0, hip + 2.4, 0, mat(c.belt));
    sphere(grp, o.headR, 0, hip + o.torsoH + o.headR * 0.6, 0, mat(c.skin));
    return arms;
  }

  // ---------- the seven figures, built in logical units around the feet at the origin ----------
  const GOB = {
    legLen: 11,
    legR: 2.5,
    hipZ: 2.8,
    footX: 5,
    torsoH: 13,
    torsoR0: 6.2,
    torsoR1: 5.2,
    shoulderZ: 6,
    armLen: 10,
    armR: 1.9,
    headR: 6,
    swing: 0.45,
  };
  const GOB_COL = {
    skin: 0xd0482c,
    body: 0x7a4a2c,
    arm: 0xd0482c,
    legs: 0x4a2a1a,
    feet: 0x2a1812,
    wood: 0x8b5a2b,
    belt: 0x2a1a10,
  };
  function goblin(grp, c, p) {
    const arms = humanoid(grp, c, GOB, p);
    const hy = GOB.legLen + GOB.torsoH + GOB.headR * 0.6;
    for (const s of [-1, 1]) {
      const ear = cone(grp, 1.5, 5, 0, hy + 1, s * 7, mat(c.skin));
      ear.rotation.x = s * (Math.PI / 2 - 0.5);
      sphere(grp, 0.9, GOB.headR * 0.85, hy + 0.8, s * 2.5, glow(0xffe27a, 0.7)); // eyes
      cbox(grp, 0.9, 0.8, 2.6, GOB.headR * 0.84, hy + 2.1, s * 2.5, mat(0x2a1812)); // heavy brow
      cone(grp, 0.45, 1.6, GOB.headR * 0.9, hy - 0.7, s * 1.1, mat(0xf4ecd8)); // tusks
    }
    cbox(grp, 0.5, 1.4, 4.4, GOB.headR * 0.88, hy - 2.6, 0, mat(0x2a0c08)); // mouth
    cbox(grp, 0.4, 0.9, 3.6, GOB.headR * 0.9, hy - 2.0, 0, mat(0xf4ecd8)); // teeth
    // Round wooden shield on the +z arm, facing forward, with a steel rim, straps and a boss; club in the other hand.
    const shield = mesh(arms.A, new T.CylinderGeometry(7, 7, 1.2, 20), mat(c.wood), 2.2, -GOB.armLen - 1, 0);
    shield.rotation.z = Math.PI / 2;
    ring(arms.A, 7, 0.8, 2.2, -GOB.armLen - 1, 0, metal(0xb8c0cc, 0.3, 0.6), true);
    cbox(arms.A, 0.5, 0.9, 13.6, 2.9, -GOB.armLen - 1 + 3, 0, metal(0x6b5538, 0.5, 0.2));
    sphere(arms.A, 2, 3.2, -GOB.armLen - 1, 0, metal(0xc9d0da, 0.25, 0.7));
    const club = mesh(arms.B, new T.CylinderGeometry(1, 2.4, 13, 10), mat(c.wood), 0.5, -GOB.armLen + 2, 0.5);
    club.rotation.z = 0.5;
    sphere(arms.B, 1.6, 2.4, -GOB.armLen + 6.8, 1.6, mat(0x5a3a1c)); // knobbled club head
  }

  const RUN_COL = { skin: 0xf2c230, body: 0xf2c230, arm: 0xf2c230, legs: 0x3a2a14, feet: 0x2a1a0c, wood: 0x6b4a25 };
  function runner(grp, c, p) {
    cbox(grp, 17, 7, 8, 0, 14, 0, mat(c.body)); // long low torso
    cbox(grp, 15, 2.2, 6.4, 0.5, 10.6, 0, mat(0xffe690)); // pale belly
    cbox(grp, 5.5, 5.5, 6, 11, 15.5, 0, mat(c.body)); // head
    cbox(grp, 4.6, 1.2, 5.2, 13.2, 17.6, 0, mat(0x5a3a14)); // brow plate
    const snout = cone(grp, 2.6, 7, 14.5, 14.5, 0, mat(c.body));
    snout.rotation.z = -Math.PI / 2;
    cbox(grp, 1.4, 0.8, 3.6, 17.6, 13.3, 0, mat(0x3a2410)); // jaw line
    for (const s of [-1, 1]) {
      cone(grp, 1.1, 4, 9.5, 19.5, s * 2, mat(c.body)); // ears
      sphere(grp, 0.9, 13.6, 16, s * 2.2, glow(0xff5a1e, 0.9)); // eyes
      for (const x of [-4, 0, 4]) cbox(grp, 2.2, 1.0, 0.3, x, 14, s * 4.1, mat(0x7a5020)); // flank scales
    }
    for (const x of [-3, 2, 6]) cbox(grp, 1.2, 7.2, 8.4, x, 14, 0, mat(0x5a3a14)); // stripes
    for (const x of [-6, -1, 4]) cone(grp, 1.2, 3.5, x, 18.5, 0, mat(0x5a3a14)); // back spikes
    const tail = cone(grp, 1.3, 11, -11.5, 15, 0, mat(c.body));
    tail.rotation.z = 1.1;
    for (const x of [-5.5, 5.5])
      for (const s of [-1, 1]) {
        const fwd = x > 0 === s > 0 ? 0.5 : -0.5; // diagonal gait pair
        const leg = limb(grp, 9, 1.5, 1.1, mat(c.legs), x, 11, s * 3.2, fwd * p);
        cbox(leg, 2.6, 0.9, 2.2, 0.8, -8.6, 0, mat(c.feet)); // clawed foot
      }
  }

  const SHD_COL = {
    skin: 0x9ba7b5,
    body: 0x6f7d8c,
    arm: 0x6f7d8c,
    legs: 0x4b5664,
    feet: 0x2b313a,
    wood: 0x8b5a2b,
    belt: 0x3b2a1a,
  };
  const SHD = {
    legLen: 15,
    legR: 2.9,
    hipZ: 3.2,
    footX: 6,
    torsoH: 15,
    boxW: 13,
    boxD: 9,
    shoulderZ: 7.8,
    armLen: 12,
    armR: 2.2,
    headR: 6.3,
    swing: 0.35,
  };
  function shieldman(grp, c, p) {
    const arms = humanoid(grp, c, SHD, p);
    const hy = SHD.legLen + SHD.torsoH + SHD.headR * 0.6;
    const hip = SHD.legLen,
      sh = hip + SHD.torsoH - 1.5;
    // Steel: helmet cap, breastplate with a ridge, pauldrons, gold belt buckle.
    dome(grp, SHD.headR * 1.06, 0, hy - 0.2, 0, metal(0xaab4c2, 0.3, 0.45));
    cbox(grp, 1.2, 2, 6, 5.6, hy + 0.5, 0, glow(0x3fe6ff, 0.9)); // visor slit, cyan
    cbox(grp, 0.9, 0.9, 11.4, 5.7, hy + 3.1, 0, metal(0x8d98a8, 0.35, 0.5)); // helmet brow band
    cone(grp, 1.8, 7, 0, hy + SHD.headR + 3, 0, mat(0xc9424f)); // helmet plume
    cbox(grp, SHD.boxD + 0.9, 9, SHD.boxW - 2.2, 0.3, hip + SHD.torsoH * 0.58, 0, metal(0x8c98a8, 0.3, 0.35)); // breastplate
    cbox(grp, SHD.boxD + 1.2, 1.0, 1.2, 0.5, hip + SHD.torsoH * 0.58, 0, metal(0x5d6878, 0.4, 0.3)); // ridge
    cbox(grp, 2.6, 2.6, 2.6, SHD.boxD / 2 + 0.6, hip + 2.4, 0, metal(0xe0b64a, 0.28, 0.6)); // buckle
    for (const s of [-1, 1])
      sphere(grp, 4.1, 0, sh + 0.9, s * (SHD.shoulderZ + 0.5), metal(0xa3aebd, 0.3, 0.45)).scale.set(1, 0.72, 1);
    cbox(arms.A, 1.4, 15, 10, 2.6, -SHD.armLen - 1.5, 0, metal(0x46505e, 0.36, 0.35)); // tall shield
    cbox(arms.A, 1.6, 1.0, 10.6, 2.8, -SHD.armLen + 4.2, 0, metal(0xb8c2d0, 0.3, 0.6)); // shield top rim
    cbox(arms.A, 1.6, 1.0, 10.6, 2.8, -SHD.armLen - 7.0, 0, metal(0xb8c2d0, 0.3, 0.6)); // shield bottom rim
    cbox(arms.A, 0.4, 6, 3, 3.4, -SHD.armLen - 1.5, 0, glow(0x3fe6ff, 0.9));
    cbox(arms.B, 1.2, 15, 1.2, 0.5, -SHD.armLen - 7, 0, metal(0xdfe6ee, 0.18, 0.6)); // sword blade
    cbox(arms.B, 1.8, 1.0, 5.2, 0.6, -SHD.armLen + 0.4, 0, metal(0xc9a14a, 0.3, 0.6)); // gold crossguard
    ring(grp, 9.5, 0.7, 0, SHD.legLen + SHD.torsoH * 0.55, 0, glow(0x3fe6ff, 1.4)); // the cyan ring
  }

  const SWM_COL = { body: 0x5fb53a, legs: 0x3d7a24 };
  function swarm(grp, c, p) {
    sphere(grp, 4.8, -4, 7.5, 0, mat(c.body)).scale.set(1.15, 0.95, 1);
    sphere(grp, 3, 3, 8, 0, mat(c.body));
    cone(grp, 1.1, 3.2, 5.8, 7.2, 1.2, mat(0x2b4a18)).rotation.z = -1.3; // mandibles
    cone(grp, 1.1, 3.2, 5.8, 7.2, -1.2, mat(0x2b4a18)).rotation.z = -1.3;
    for (let i = 0; i < 4; i++) {
      const x = [3, 1, -1, -3][i],
        f = i < 2 ? 0.8 : -0.8;
      for (const s of [-1, 1]) limb(grp, 13, 0.55, 0.35, mat(c.legs), x, 8, s * 1.4, f * p, -s * 0.5);
    }
    for (const s of [-1, 1])
      for (const dx of [0, 0.9]) sphere(grp, 0.55, 5.4 + dx, 9.4, s * (1.2 - dx * 0.5), glow(0xff3b2e, 1.2));
  }

  const MAGE_COL = {
    body: 0x3f9b5c,
    skin: 0xe8d3b0,
    arm: 0x3f9b5c,
    legs: 0x3f9b5c,
    feet: 0x3f9b5c,
    trim: 0xf2c14e,
    wood: 0x6b4a25,
  };
  function healer(grp, c, p) {
    cyl(grp, 2.5, 9.5, 26, 14, 0, 0, 0, mat(c.body)); // robe
    ring(grp, 9.4, 0.6, 0, 0.8, 0, mat(c.trim)); // hem trim
    ring(grp, 6.6, 0.5, 0, 18, 0, mat(c.trim)); // belt
    cbox(grp, 1.0, 9, 1.4, 6.9, 12, 0, mat(c.trim)); // gold sash down the front
    for (const z of [-4.5, 4.5]) cbox(grp, 0.7, 14, 0.9, 5.6, 14, z, mat(0x2e7a47)); // robe folds
    for (const s of [-1, 1]) {
      const arm = limb(grp, 10, 2, 1.6, mat(c.body), 0, 22, s * 6, (s > 0 ? 0.4 : 1.0) * (p > 0 ? 1 : 0.85));
      sphere(arm, 1.6, 0, -10, 0, mat(c.skin));
      cyl(arm, 1.9, 1.9, 1.4, 10, 0, -2.8, 0, mat(c.trim)); // gold sleeve cuff
    }
    dome(grp, 5.6, 0, 30.4, 0, mat(c.body)); // hood
    cone(grp, 5.4, 8, 0, 34, 0, mat(c.body));
    sphere(grp, 3.2, 2.3, 28.5, 0, mat(c.skin)); // face
    cone(grp, 0.9, 1.6, 4.0, 28.5, 0, mat(0x8d8478)).rotation.z = -Math.PI / 2 + 0.1; // nose
    cyl(grp, 0.55, 0.55, 46, 8, 8.8, 0, -6, mat(c.wood)); // staff
    ring(grp, 2.2, 0.35, 8.8, 44, -6, metal(0xf2c14e, 0.3, 0.7), true); // gold collar under the orb
    sphere(grp, 2.6, 8.8, 47.5, -6, glow(0x9dff7a, 1.6)); // glowing orb
    sphere(grp, 3.8, 8.8, 47.5, -6, glow(0x6dff5a, 0.25)); // soft halo
  }

  const BOSS_COL = {
    skin: 0xb3261e,
    body: 0x8e1d17,
    arm: 0x8e1d17,
    legs: 0x5c1410,
    feet: 0x2a0a08,
    horn: 0x2a1a14,
    eye: 0xffd34d,
    wood: 0x6b4a25,
    belt: 0x2a1a0c,
  };
  const BOSS = {
    legLen: 20,
    legR: 4.2,
    hipZ: 5,
    footX: 8,
    torsoH: 21,
    boxW: 18,
    boxD: 13,
    shoulderZ: 10.5,
    armLen: 17,
    armR: 3.6,
    headR: 8,
    swing: 0.4,
  };
  function demon(grp, c, p) {
    const arms = humanoid(grp, c, BOSS, p);
    const hy = BOSS.legLen + BOSS.torsoH + BOSS.headR * 0.6;
    const sh = BOSS.legLen + BOSS.torsoH - 1.5;
    for (const s of [-1, 1]) {
      const horn = cone(grp, 2.2, 14, -1, hy + 7, s * 5, mat(c.horn));
      horn.rotation.set(s * 0.45, 0, -0.35);
      sphere(grp, 1.5, BOSS.headR * 0.8, hy + 1, s * 3.4, glow(c.eye, 1.2)); // eyes
      cbox(grp, 1.4, 1.2, 4.6, BOSS.headR * 0.86, hy + 3.2, s * 3.4, mat(c.horn)); // brow ridge
      sphere(grp, 3.4, 0, sh + 1.4, s * (BOSS.shoulderZ + 0.6), metal(0x5a2a22, 0.4, 0.35)).scale.set(1, 0.7, 1); // pauldron
      for (const z of [-1.8, 0, 1.8]) cone(grp, 0.42, 2.0, BOSS.headR * 0.84, hy - 4.2, z + s * 0, mat(0xf0e6d0)); // fangs
    }
    sphere(grp, 3, 9.8, BOSS.legLen + 12, 0, glow(0xff7a1e, 1.2)); // chest ember
    cbox(grp, 0.9, 6, 9, BOSS.boxD / 2 + 0.2, BOSS.legLen + BOSS.torsoH * 0.6, 0, mat(0x3a0c08)); // sternum plate
    for (let k = 0; k < 4; k++) cone(grp, 1.4, 5, -7, 26 + k * 4, 0, mat(c.horn)).rotation.z = 0.3; // back spikes
    arms.A && sphere(arms.A, 2.8, 0, -BOSS.armLen - 2, 0, mat(c.skin));
  }

  const TANK_COL = {
    skin: 0x9a6ac0,
    body: 0x6b4a8a,
    arm: 0x9a6ac0,
    legs: 0x3e2b56,
    feet: 0x251a36,
    wood: 0x8b5a2b,
    belt: 0x2a1a40,
  };

  // Shadow footprint under each figure (logical radius).
  const FOOT = { grunt: 8, runner: 11, shield: 9, swarm: 9, healer: 9, boss: 14, tank: 8 };
  const BUILD = {
    grunt: (g, p) => goblin(g, GOB_COL, p),
    tank: (g, p) => goblin(g, TANK_COL, p),
    runner: (g, p) => runner(g, RUN_COL, p),
    shield: (g, p) => shieldman(g, SHD_COL, p),
    swarm: (g, p) => swarm(g, SWM_COL, p),
    healer: (g, p) => healer(g, MAGE_COL, p),
    boss: (g, p) => demon(g, BOSS_COL, p),
  };

  // Soft contact shadow under the feet.
  function blob(grp, r) {
    const m = new T.MeshBasicMaterial({
      map: blobMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
      color: 0x1a1030,
    });
    made.push(m);
    const g = new T.PlaneGeometry(r * 2.6, r * 1.5);
    made.push(g);
    const o = new T.Mesh(g, m);
    o.rotation.x = -Math.PI / 2;
    o.position.y = 0.05;
    grp.add(o);
  }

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

    // Violet sky fill, warm low sun from upper left (+z side), cool fill from the right, cool rim from behind.
    scene.add(new T.HemisphereLight(0x8c80d0, 0x4a3024, 0.95));
    const key = new T.DirectionalLight(0xffd9a0, 2.6);
    key.position.set(-0.45, 0.7, 0.55).multiplyScalar(220);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 10, far: 600 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.3;
    scene.add(key);
    const fill = new T.DirectionalLight(0xa9c4ff, 0.55);
    fill.position.set(0.7, 0.35, -0.2).multiplyScalar(200);
    scene.add(fill);
    const back = new T.DirectionalLight(0xbfe0ff, 1.5);
    back.position.set(-0.6, 0.5, -0.9).multiplyScalar(200);
    scene.add(back);

    // Two-step toon ramp.
    toonMap = new T.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, T.RedFormat);
    toonMap.minFilter = T.NearestFilter;
    toonMap.magFilter = T.NearestFilter;
    toonMap.needsUpdate = true;
    hullMat = new T.MeshBasicMaterial({ color: 0x160c12, side: T.BackSide });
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

  // One posed figure (pose phase p) in its own group, added to the scene. Dispose it with poseDone().
  function poseBuild(type, p) {
    made = [];
    const grp = new T.Group();
    BUILD[type](grp, p);
    if (type === 'grunt' || type === 'tank') grp.rotation.y = Math.PI; // the red goblin faces -x, like the old sprite
    if (type === 'runner') grp.scale.setScalar(1.35);
    blob(grp, FOOT[type]);
    scene.add(grp);
    grp.updateMatrixWorld(true);
    return grp;
  }
  function poseDone(grp) {
    scene.remove(grp);
    for (const o of made) if (o.dispose) o.dispose();
    made = [];
  }
  // Screen bounds of a posed group.
  function screenBounds(grp) {
    const box = new T.Box3().setFromObject(grp, true);
    const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const v = view(x, y, z);
          b.minX = Math.min(b.minX, v[0]);
          b.maxX = Math.max(b.maxX, v[0]);
          b.minY = Math.min(b.minY, v[1]);
          b.maxY = Math.max(b.maxY, v[1]);
        }
    return b;
  }

  // Bakes both walk frames of one type on a shared crop, so the two canvases have the same size.
  function bakeType(type) {
    const union = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const p of [1, -1]) {
      const grp = poseBuild(type, p);
      const b = screenBounds(grp);
      poseDone(grp);
      union.minX = Math.min(union.minX, b.minX);
      union.maxX = Math.max(union.maxX, b.maxX);
      union.minY = Math.min(union.minY, b.minY);
      union.maxY = Math.max(union.maxY, b.maxY);
    }
    const left = union.minX - PAD,
      right = union.maxX + PAD,
      bottom = union.minY - PAD,
      top = union.maxY + PAD;
    const W = Math.ceil((right - left) * S),
      H = Math.ceil((top - bottom) * S);
    Object.assign(camera, { left, right, top, bottom });
    camera.updateProjectionMatrix();
    renderer.setSize(W, H, false);
    const frames = [];
    for (const p of [1, -1]) {
      const grp = poseBuild(type, p);
      renderer.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = W;
      out.height = H;
      out.getContext('2d').drawImage(renderer.domElement, 0, 0);
      poseDone(grp);
      frames.push(out);
    }
    return { frames, w: right - left, h: top - bottom };
  }

  async function bakeAll() {
    const t0 = performance.now();
    setup();
    for (const type of TYPES) {
      try {
        const r = bakeType(type);
        store[type] = r.frames;
        dims[type] = { w: r.w, h: r.h };
      } catch (e) {
        console.warn('EnemyRender: bake failed for', type, e);
      }
      await new Promise((res) => setTimeout(res, 0)); // let the game draw between figures
    }
    renderer.forceContextLoss();
    renderer = null;
    scene = null;
    camera = null;
    toonMap = null;
    blobMap = null;
    hullMat = null;
    bakeMs = performance.now() - t0;
  }

  // Loads three.js and bakes every figure once. Resolves true when at least one figure is ready, false otherwise.
  function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return false;
      T = await import(THREE_URL);
      await bakeAll();
      return TYPES.some((t) => store[t]);
    })().catch((e) => {
      console.warn('EnemyRender: three.js unavailable, keeping the 2D enemy art', e);
      return false;
    });
    return initPromise;
  }

  // The baked canvas for an enemy type (walk frame a), or null while it is not ready. Logical size via size().
  function ready(type) {
    return store[type] ? store[type][0] : null;
  }
  // Walk frame by index: 0 = pose a, 1 = pose b (other integers wrap, so readyFrame(type, step) alternates with a step count).
  function readyFrame(type, frame) {
    return store[type] ? store[type][Math.abs(frame | 0) % 2] : null;
  }
  function size(type) {
    return dims[type] || null;
  }

  return {
    init,
    ready,
    readyFrame,
    size,
    TYPES,
    SPRITE,
    get bakeMs() {
      return bakeMs;
    },
  };
})();
