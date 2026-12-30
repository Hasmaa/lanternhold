// World 3D: Wren, the captain the player moves (rules in src/rules/hero.js). One figure in one draw, and one more for its shadow:
// every corner of the model belongs to a joint (aJoint), and the joints are matrices worked out here once a picture.
//   walk, idle, bow drawn and let go, a short sword against the foe they hold, Arrow Fan, falling, coming back, a cheer
// Model space: x forward, y up, z to the right; about 18 units tall, drawn SIZE times that.
// Arrows, rings and dust come from the pools of fx.js, so they add no draw of their own.
'use strict';

(() => {
  const SIZE = 1.72,
    TAU = Math.PI * 2,
    // joints
    J = {
      body: 0,
      head: 1,
      legL: 2,
      legR: 3,
      upL: 4,
      foreL: 5,
      upR: 6,
      foreR: 7,
      cloak: 8,
      bow: 9,
      s1: 10,
      s2: 11,
      arrow: 12,
      sword: 13,
      lamp: 14,
    },
    N = 15,
    clamp01 = (v) => Math.min(1, Math.max(0, v)),
    lerp = (a, b, k) => a + (b - a) * k,
    ss = (a, b, v) => {
      const k = clamp01((v - a) / (b - a));
      return k * k * (3 - 2 * k);
    },
    damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
  let W, T, mesh, mats, tmp, uni, sil, fig, was;
  const S = { x: 0, y: 0, yaw: 0, walk: 0, step: 0, draw: 0, fight: 0, cheer: 0, up: 1, lean: 0, seen: false, foot: 0 };

  // ---------- the model ----------
  function build() {
    const g = new T.Group(),
      M = (c, r = 0.85, m = 0, e = 0, s = 0.25) => W.mat(c, r, m, e, s),
      skin = M(0xd99a6c, 0.7),
      hair = [M(0x5a2a18, 0.6), M(0x7a3c20, 0.6)],
      green = M(0x5f8a3a, 0.9),
      dark = M(0x3c5a2c, 0.95),
      coat = M(0xe9dcb8, 0.9),
      leather = M(0x6a4326, 0.75),
      pale = M(0xb07a4a, 0.7),
      gold = M(0xf0bc48, 0.3, 0.7, 0.12),
      wood = M(0x8a5a30, 0.6),
      steel = M(0xdfe6ee, 0.25, 0.8),
      eye = M(0x1c120c, 0.4),
      white = M(0xffffff, 0.8),
      red = M(0xe8604a, 0.8);
    let part = 0;
    const add = (geo, m, x = 0, y = 0, z = 0, s = 1, r = [0, 0, 0]) => {
        const o = new T.Mesh(geo, m);
        o.position.set(x, y, z);
        o.rotation.set(...r);
        if (Array.isArray(s)) o.scale.set(...s);
        else o.scale.setScalar(s);
        o.userData.joint = part;
        g.add(o);
        return o;
      },
      ball = (r, m, x, y, z, s, n = 9) => add(new T.SphereGeometry(r, n, Math.round(n * 0.7)), m, x, y, z, s),
      turn = (pts, m, x, y, z, s, n = 14) =>
        add(
          new T.LatheGeometry(
            pts.map(([a, b]) => new T.Vector2(a, b)),
            n,
          ),
          m,
          x,
          y,
          z,
          s,
        ),
      rod = (a, b, r0, r1, m, n = 7) => {
        const p = new T.Vector3(...a),
          d = new T.Vector3(...b).sub(p),
          o = add(new T.CylinderGeometry(r1, r0, d.length(), n), m);
        o.position.copy(p).addScaledVector(d, 0.5);
        o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
        return o;
      },
      tube = (pts, r, m, n = 12, k = 6) =>
        add(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))), n, r, k, false), m);
    // legs: from the hip down, so that they swing round it
    for (const j of ['legL', 'legR']) {
      part = J[j];
      rod([0, 0, 0], [0, -3.4, 0], 1.25, 1.05, dark, 9);
      rod([0, -2.6, 0], [0, -4.7, 0], 1.45, 1.2, leather, 9);
      ball(1.4, leather, 0.55, -4.7, 0, [1.35, 0.7, 1]);
      add(new T.TorusGeometry(1.4, 0.32, 4, 10), pale, 0, -2.6, 0, 1, [Math.PI / 2, 0, 0]);
    }
    // body: a cream shirt under a green tunic, belt with a gold clasp, hood thrown back, quiver
    part = J.body;
    turn(
      [
        [3.9, -1],
        [3.7, 0.2],
        [2.55, 3],
        [2.95, 5],
        [2.5, 6.2],
        [1.2, 7],
        [0, 7],
      ],
      green,
      0,
      0,
      0,
      1,
      13,
    );
    turn(
      [
        [4.05, -1.35],
        [4.1, -0.75],
        [3.6, 0.1],
      ],
      pale,
      0,
      0,
      0,
      1,
      13,
    );
    add(new T.TorusGeometry(2.75, 0.5, 5, 14), leather, 0, 2.7, 0, 1, [Math.PI / 2, 0, 0]);
    add(new T.BoxGeometry(0.7, 1.5, 1.6), gold, 2.85, 2.7, 0);
    turn(
      [
        [2.1, 0],
        [3.2, 0.3],
        [3.5, 1.2],
        [2.9, 1.8],
        [1.9, 1.2],
      ],
      dark,
      -0.35,
      5.8,
      0,
      1,
      16,
    );
    ball(2.3, dark, -2.5, 6.9, 0, [0.9, 0.75, 1.15]);
    ball(0.75, gold, 2.6, 6.3, 0);
    ball(0.42, M(0x9fd06a, 0.2, 0.1, 0.5), 3.15, 6.35, 0);
    rod([1.9, 6, -2], [2.2, 1.8, 2.1], 0.5, 0.5, leather, 5);
    rod([-2.7, 0.8, 1.2], [-4, 7.6, 2.7], 1.25, 1.5, leather, 10);
    add(new T.TorusGeometry(1.5, 0.3, 4, 10), gold, -4, 7.6, 2.7, 1, [Math.PI / 2, 0.2, 0]);
    for (let i = 0; i < 5; i++) {
      const x = -4.1 - (i % 2) * 0.7 + 0.3,
        z = 2 + i * 0.38,
        y = 10.1 + W.hash2(i, 3) * 1.2;
      rod([x, 7, z], [x - 0.35, y, z + 0.1], 0.16, 0.16, pale, 4);
      add(new T.BoxGeometry(1.1, 1.9, 0.22), i % 2 ? coat : red, x - 0.3, y - 0.3, z + 0.1, 1, [0, i * 0.7, 0.16]);
    }
    // head
    part = J.head;
    ball(2.95, skin, 0.35, 2.8, 0, [1, 1.02, 1], 15);
    ball(0.5, skin, 3.3, 2.3, 0);
    for (const e of [-1, 1]) {
      ball(0.5, eye, 2.92, 3.05, e * 1.15, [0.7, 1.25, 1]);
      ball(0.17, white, 3.24, 3.4, e * 1.15 - 0.12);
      ball(0.62, M(0xe08a68, 0.8), 2.65, 1.85, e * 1.75, [0.5, 0.6, 1]);
      rod([2.95, 4.15, e * 0.7], [2.6, 4.35, e * 1.75], 0.2, 0.14, hair[0], 4);
      ball(0.62, skin, 0.2, 2.5, e * 2.95, [0.7, 1, 0.6]);
    }
    ball(3.2, hair[0], -0.55, 3.55, 0, [1, 0.98, 1.04], 13);
    for (const [y0, z0, z1, y1, m] of [
      [5.9, 0.6, -1.6, 4.3, 0],
      [5.9, 0.6, -2.8, 3.2, 1],
      [6, 0.7, 2.6, 3.4, 0],
      [6.1, 0.6, 1.4, 4.6, 1],
    ])
      tube(
        [
          [0.4, y0, z0],
          [2.5, y0 - 0.5, (z0 + z1) / 2],
          [2.1, y1, z1],
        ],
        0.85,
        hair[m],
        6,
        6,
      );
    for (let i = 0; i < 6; i++)
      ball(1.05 - i * 0.07, hair[i % 2], -1.7 + i * 0.52, 0.9 - i * 0.95, 2.9 + Math.sin(i * 0.8) * 0.35, 1, 7);
    ball(0.7, gold, 1.45, -4.6, 3.1, 1, 8);
    rod([-0.4, 4.6, -2.8], [-3.6, 9, -3.9], 0.18, 0.1, white, 4);
    for (let i = 0; i < 5; i++)
      add(
        new T.SphereGeometry(1, 5, 4),
        [coat, green, red][i % 3 === 2 ? 2 : i % 2],
        -1.4 - i * 0.55,
        6 + i * 0.75,
        -3.15 - i * 0.18,
        [0.75 - i * 0.05, 0.95, 0.16],
        [0, 0, 0.62],
      );
    // arms: unit long along y, stretched between shoulder, elbow and hand
    for (const [a, b] of [
      ['upL', 'foreL'],
      ['upR', 'foreR'],
    ]) {
      part = J[a];
      add(new T.CylinderGeometry(0.95, 1.2, 1, 8), coat, 0, 0.5, 0);
      part = J[b];
      add(new T.CylinderGeometry(0.8, 0.95, 0.94, 8), leather, 0, 0.47, 0);
      ball(1, skin, 0, 1, 0, [1, 0.27, 1]);
    }
    // cloak: hangs from the shoulders behind the back
    part = J.cloak;
    const cl = new T.CylinderGeometry(2.5, 4.9, 8.6, 12, 3, true, Math.PI * 1.16, Math.PI * 0.68),
      cp = cl.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const k = 0.5 - cp.getY(i) / 8.6; // 0 at the top
      cp.setX(i, cp.getX(i) * (1 + 0.1 * k * Math.sin(Math.atan2(cp.getZ(i), cp.getX(i)) * 9)));
    }
    cl.computeVertexNormals();
    const inner = cl.clone();
    inner.scale(0.95, 1, 0.95);
    const ix = inner.index.array;
    for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]];
    inner.computeVertexNormals();
    add(cl, green, 1, -4.3, 0);
    add(inner, dark, 1, -4.3, 0);
    // bow and its string, an arrow, the sword
    part = J.bow;
    tube(
      [
        [-2.6, 8.4, 0],
        [-0.7, 7.2, 0],
        [1, 3.6, 0],
        [0.4, 0, 0],
        [1, -3.6, 0],
        [-0.7, -7.2, 0],
        [-2.6, -8.4, 0],
      ],
      0.62,
      wood,
      14,
      6,
    );
    rod([0.45, -1.4, 0], [0.45, 1.4, 0], 0.92, 0.92, leather, 8);
    for (const e of [-1, 1]) {
      ball(0.85, gold, -2.6, e * 8.4, 0, 1, 8);
      add(new T.TorusGeometry(0.75, 0.22, 4, 10), gold, 0.95, e * 3.6, 0, 1, [Math.PI / 2, 0, 0]);
    }
    for (const j of ['s1', 's2']) {
      part = J[j];
      add(new T.CylinderGeometry(0.16, 0.16, 1, 4), white, 0, 0.5, 0);
    }
    part = J.arrow;
    rod([0, 0, 0], [12, 0, 0], 0.3, 0.3, pale, 5);
    rod([11.6, 0, 0], [14.6, 0, 0], 0.95, 0.02, steel, 4);
    for (const r of [0, 1])
      add(new T.BoxGeometry(3, 0.22, 2.1), r ? coat : red, 1.6, 0, 0, 1, [(r * Math.PI) / 2, 0, 0]);
    part = J.sword;
    add(new T.BoxGeometry(1.5, 7.4, 0.34), steel, 0, 5.4, 0);
    add(new T.ConeGeometry(1.06, 1.8, 4), steel, 0, 10, 0, [0.71, 1, 0.16], [0, Math.PI / 4, 0]);
    add(new T.BoxGeometry(3.4, 0.7, 0.9), gold, 0, 1.5, 0);
    rod([0, -1.2, 0], [0, 1.4, 0], 0.45, 0.45, leather, 6);
    ball(0.7, gold, 0, -1.4, 0, 1, 8);

    // the lantern for a night wave, on Wren's back over the shoulder
    part = J.lamp;
    const lampGold = M(0xf0bc48, 0.3, 0.7, 0.12);
    rod([0, 0, 0], [0, 9, 0], 0.3, 0.3, wood, 5);
    rod([0, 9, 0], [0, 9, -3.4], 0.28, 0.28, wood, 5);
    ball(1.7, M(0xffd070, 0.4, 0, 3), 0, 6, -3.4, [1, 1.15, 1], 8);
    add(new T.ConeGeometry(2, 1.4, 6), lampGold, 0, 8.3, -3.4);
    add(new T.CylinderGeometry(1.5, 1.7, 0.7, 6), lampGold, 0, 3.9, -3.4);

    const ids = [];
    const geo = W.merge(g, {
      flat: false,
      tag(o, n) {
        for (let i = 0; i < n; i++) ids.push(o.userData.joint);
      },
    });
    geo.setAttribute('aJoint', new T.Float32BufferAttribute(new Float32Array(ids), 1));
    return geo;
  }

  // ---------- the pose ----------
  // from and to in model space: a part one unit long along y is laid between them.
  function link(j, ax, ay, az, bx, by, bz) {
    const m = mats[j],
      d = tmp.d.set(bx - ax, by - ay, bz - az),
      l = d.length() || 0.01;
    tmp.q.setFromUnitVectors(tmp.up, d.divideScalar(l));
    m.compose(tmp.p.set(ax, ay, az), tmp.q, tmp.s.set(1, l, 1));
  }
  function seat(j, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
    tmp.q.setFromEuler(tmp.e.set(rx, ry, rz, 'YXZ'));
    mats[j].compose(tmp.p.set(x, y, z), tmp.q, tmp.s.setScalar(Math.max(0.0001, s)));
  }
  function arm(up, fore, sx, sy, sz, hx, hy, hz, out) {
    const ex = (sx + hx) / 2 - 0.6,
      ey = (sy + hy) / 2 - 1.5,
      ez = (sz + hz) / 2 + out;
    link(up, sx, sy, sz, ex, ey, ez);
    link(fore, ex, ey, ez, hx, hy, hz);
  }
  function pose(h, game, time, dt) {
    const now = game.gameTime,
      still = game.paused,
      shot = now - h.shotAt,
      fan = now - h.fanAt,
      busy = shot < 1400 && !h.moving;
    if (still) dt = 0;
    S.walk = damp(S.walk, h.moving ? 1 : 0, 14, dt);
    S.lamp = damp(S.lamp || 0, W.night === 1 ? 1 : 0, 6, dt);
    S.fight = damp(S.fight, h.foe ? 1 : 0, 12, dt);
    const level = game.over && game.won ? 1 : now - (h.levelAt ?? -1e9) < 1300 ? 1 : 0;
    S.cheer = damp(S.cheer, level && !h.moving ? 1 : 0, 9, dt);
    S.step += dt * 11.5 * S.walk;
    const w = S.walk,
      p = S.step,
      sw = Math.sin(p),
      br = Math.sin(time * 2) * 0.12,
      F = S.fight,
      C = S.cheer,
      // the bow comes up as the next shot gets close, and rests when there is nothing to shoot at
      ready = busy && !h.foe ? 1 : 0;
    S.draw = damp(S.draw, ready, 10, dt);
    const D = S.draw * (1 - w),
      loose = Math.exp(-shot / 90) * (shot < 700 ? 1 : 0),
      pull = D * (shot < 120 ? 0 : ss(120, HERO.every - 160, shot)),
      hop =
        Math.abs(Math.cos(p)) * 1.1 * w +
        C * Math.abs(Math.sin(time * 7)) * 2.4 +
        (fan < 420 ? Math.sin((fan / 420) * Math.PI) * 5 : 0),
      crouch = F * 0.5,
      hipY = 5.6 + hop - crouch,
      lean = 0.2 * w + 0.1 * F - 0.07 * loose * D,
      twist = 0.14 * sw * w - 0.35 * D * (1 - w) - F * 0.25;
    // body and all that hangs on it
    seat(J.body, 0, hipY + br * 0.4, 0, 0, twist, -lean);
    const up = mats[J.body],
      on = (x, y, z) => tmp.v.set(x, y, z).applyMatrix4(up);
    const neck = on(0.1, 6.7, 0),
      nx = neck.x,
      ny = neck.y,
      nz = neck.z,
      look = (1 - w) * (1 - D) * (1 - F) * Math.sin(time * 0.6) * 0.5;
    seat(J.head, nx, ny + br * 0.5, nz, 0, look + twist * -0.6, -0.05 * w + 0.12 * C);
    const back = on(-0.9, 6.6, 0);
    seat(
      J.cloak,
      back.x,
      back.y,
      back.z,
      0,
      twist,
      -lean - 0.42 * w - 0.05 * Math.sin(p * 2) * w - 0.04 * Math.sin(time * 1.7) - 0.05,
    );
    seat(J.lamp, back.x - 0.8, back.y - 1, back.z - 1.4, 0, twist, -lean, S.lamp);
    const spread = 1.55 + 0.35 * F;
    seat(J.legL, -0.2 + F * 1.2, hipY - 0.4, -spread, 0, 0, sw * 0.85 * w + 0.25 * F);
    seat(J.legR, -0.2 - F * 1.2, hipY - 0.4, spread, 0, 0, -sw * 0.85 * w - 0.25 * F);
    // the bow in the left hand
    const sl = on(0.4, 5.6, -2.7),
      lx = sl.x,
      ly = sl.y,
      lz = sl.z,
      rest = 1 - Math.max(D, C);
    let bx = lerp(3.4 + sw * 1.8 * w, 7.2, D),
      by = lerp(hipY + 1.4, hipY + 5.6 + br, D),
      bz = lerp(-4.6, -1, D);
    bx = lerp(bx, 1.5, C);
    by = lerp(by, hipY + 12.6, C);
    const tilt = -0.95 * rest * (1 - C) - 0.12 * w;
    seat(J.bow, bx, by, bz, 0.1 * D, 0, tilt, 1);
    arm(J.upL, J.foreL, lx, ly, lz, bx, by, bz, -1);
    // the right hand: at the string, at the quiver, or with the sword
    const sr = on(0.3, 5.6, 2.7),
      rx = sr.x,
      ry = sr.y,
      rz = sr.z,
      nockX = bx - 2.6 - 6.2 * pull,
      qk = D * (1 - ss(130, 330, shot)) * ss(0, 90, shot);
    let hx = lerp(2.2 - sw * 2.4 * w, nockX, D),
      hy = lerp(hipY + 0.6 + 0.5 * w, by, D),
      hz = lerp(4.6, bz + 0.3, D);
    hx = lerp(hx, -3.4, qk);
    hy = lerp(hy, hipY + 9.6, qk);
    hz = lerp(hz, 3, qk);
    // a cut with the sword: up and over, once for each blow
    const cut = clamp01(shot / 260),
      raise = F * (shot < 260 ? Math.sin(cut * Math.PI * 0.5) : 1 - ss(260, 620, shot)),
      ang = lerp(0.75, -1.5, raise);
    hx = lerp(hx, lerp(1.5, 6.4, raise), F);
    hy = lerp(hy, lerp(hipY + 7.4, hipY + 3, raise), F);
    hz = lerp(hz, 3.4 - raise * 2, F);
    hx = lerp(hx, 1.6 + Math.sin(time * 11), C);
    hy = lerp(hy, hipY + 12, C);
    arm(J.upR, J.foreR, rx, ry, rz, hx, hy, hz, 1.2);
    seat(J.sword, hx, hy, hz, 0, 0, ang, F > 0.3 && C < 0.5 ? F : 0);
    // the string: to the hand while it is drawn
    const ct = Math.cos(tilt),
      st = Math.sin(tilt),
      held = pull > 0.02 && qk < 0.1,
      wob = loose * Math.sin(shot / 9) * 1.1 * D,
      mx = held ? hx : bx - 2.6 * ct + wob,
      my = held ? hy : by - 2.6 * st;
    for (const e of [-1, 1])
      link(e > 0 ? J.s1 : J.s2, bx - 2.6 * ct - e * 8.4 * st, by - 2.6 * st + e * 8.4 * ct, bz, mx, my, bz);
    seat(
      J.arrow,
      held ? hx : hx - 0.2,
      hy,
      hz,
      0,
      0,
      held ? 0 : lerp(1.3, 0, ss(200, 340, shot)),
      D > 0.6 && shot > 90 && C < 0.1 ? 1 : 0,
    );
  }

  // ---------- W3 ----------
  W3.register('hero3d', {
    init(w) {
      W = w;
      T = w.T;
      was = new T.Matrix4();
      mats = Array.from({ length: N }, () => new T.Matrix4());
      tmp = {
        d: new T.Vector3(),
        p: new T.Vector3(),
        s: new T.Vector3(),
        v: new T.Vector3(),
        q: new T.Quaternion(),
        e: new T.Euler(),
        up: new T.Vector3(0, 1, 0),
      };
      uni = { uJoint: { value: mats }, uHurt: { value: 0 } };
      const PARS = `attribute float aJoint; uniform mat4 uJoint[${N}];`,
        MOVE = 'mat4 jm = uJoint[int(aJoint + .5)]; transformed = (jm * vec4(position, 1.)).xyz;';
      const mat = W.mergedMat({
        key: 'hero',
        snow: 0.25,
        uniforms: uni,
        vertPars: PARS,
        vertNormal: 'objectNormal = normalize(mat3(uJoint[int(aJoint + .5)]) * objectNormal);',
        vert: MOVE,
        fragPars: 'uniform float uHurt;',
        emissive:
          'totalEmissiveRadiance += diffuseColor.rgb * .14 + vec3(.85, .1, .04) * uHurt + vec3(.5, .44, .28) * pow(1. - clamp(dot(normalize(normal), normalize(vViewPosition)), 0., 1.), 3.);',
      });
      const patch = mat.onBeforeCompile; // the mark of a figure that moves by itself, see W.fig in core.js
      mat.onBeforeCompile = (sh) => {
        patch(sh);
        sh.uniforms.uMark = W.fig.mark;
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uMark;')
          .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a += uMark;');
      };
      mesh = new T.Mesh(build(), mat);
      mesh.userData.foe = true; // drawn with the foes, in the last part of the scene
      const depth = new T.MeshDepthMaterial();
      depth.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uni);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\n${PARS}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVE}`);
      };
      depth.customProgramCacheKey = () => 'hero-depth';
      mesh.customDepthMaterial = depth;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.position.y = -80; // out of sight, but there, so its programs are made with all the others
      mesh.scale.setScalar(SIZE);
      mesh.rotation.order = 'YXZ';
      W.scene.add(mesh);
      // Seen through a tower or a tree in one colour, like the foes, and how far each pixel came, for the temporal smoothing.
      sil = new T.Mesh(
        mesh.geometry,
        new T.ShaderMaterial({
          glslVersion: T.GLSL3,
          blending: T.NoBlending,
          uniforms: { ...uni, uWas: { value: was } },
          vertexShader: `${PARS} uniform mat4 uWas; varying vec3 vN; varying vec2 vV;
            void main() { mat4 j = uJoint[int(aJoint + .5)]; vec4 p = vec4((j * vec4(position, 1.)).xyz, 1.); vN = mat3(modelMatrix) * mat3(j) * normal;
              vV = (projectionMatrix * viewMatrix * vec4(((modelMatrix - uWas) * p).xyz, 0.)).xy * .5; gl_Position = projectionMatrix * viewMatrix * modelMatrix * p; }`,
          fragmentShader: `layout(location = 0) out vec4 oLook; layout(location = 1) out vec4 oMove; varying vec3 vN; varying vec2 vV;
            void main() { vec3 n = normalize(vN), c = vec3(.62, .95, .4) * (.7 + .22 * n.y); oLook = vec4(sqrt(clamp(c, 0., 1.)), .49); oMove = vec4(vV, 0., 1.); }`,
        }),
      );
      sil.frustumCulled = false;
      sil.matrixAutoUpdate = false;
      sil.visible = false;
      fig = { sil, moves: false, ball: { center: new T.Vector3(), radius: 14 * SIZE } };
      (W.figs = W.figs || []).push(fig);
    },
    rebuild(w, game, what) {
      if (what.map) S.seen = false;
    },
    frame(w, game, time, dt) {
      const h = game.hero;
      if (!h || !h.here || game.isW3Menu) {
        mesh.position.y = -80;
        S.seen = sil.visible = fig.moves = false;
        return;
      }
      const now = game.gameTime,
        down = h.downUntil ? now - h.downAt : -1,
        gone = down > 2600;
      mesh.visible = sil.visible = !gone;
      if (gone) {
        S.seen = fig.moves = false;
        return;
      }
      const fresh = !S.seen;
      if (fresh) {
        S.seen = true;
        S.x = h.x;
        S.y = h.y;
        S.yaw = -h.aim;
      }
      S.x = h.x;
      S.y = h.y;
      // With nothing to do Wren turns to face the player.
      const calm = !h.moving && !h.foe && now - Math.max(h.shotAt, S.halt ?? -1e9) > 1800;
      if (h.moving) S.halt = now;
      let turn = -(calm ? Math.PI / 4 : h.aim) - S.yaw;
      turn -= Math.round(turn / TAU) * TAU;
      S.yaw += turn * (1 - Math.exp(-(game.paused ? 0 : dt) * 16));
      pose(h, game, time, Math.min(dt, 0.05));
      const back = now - h.backAt,
        pop = back < 500 ? 1 + 0.25 * Math.sin(clamp01(back / 500) * Math.PI) : 1,
        fall = down < 0 ? 0 : ss(0, 480, down),
        sink = down < 0 ? 0 : ss(1900, 2600, down);
      W.pos(S.x, S.y, fall * 2.6 - sink * 14, mesh.position);
      mesh.rotation.set(0, S.yaw, fall * 1.45); // on their back
      mesh.scale.set(SIZE * (2 - pop), SIZE * pop * (back < 160 ? ss(0, 160, back) : 1), SIZE * (2 - pop));
      was.copy(mesh.matrixWorld);
      mesh.updateMatrixWorld(true);
      if (fresh) was.copy(mesh.matrixWorld);
      sil.matrixWorld.copy(mesh.matrixWorld);
      fig.ball.center.copy(mesh.position);
      fig.ball.center.y += 9 * SIZE;
      if (h.moving || game.heroSel) S.moved = time;
      fig.moves = time - (S.moved ?? -9) < 0.6;
      uni.uHurt.value = Math.max(0, 1 - (now - h.hurtAt) / 220) * 0.7;
    },
  });

  // ---------- arrows, rings, dust ----------
  let K = null;
  const at = (h) => proj(h.x, h.y);
  (W3.fxParts = W3.fxParts || []).push({
    init(k) {
      K = k;
    },
    clear() {},
    frame() {},
    on: {
      'td:heroShot'({ h, e, ms, melee, i }) {
        if (!h) return;
        const p = at(h),
          q = proj(h.x + Math.cos(h.aim), h.y + Math.sin(h.aim)),
          l = Math.hypot(q.sx - p.sx, q.sy - p.sy) || 1;
        if (!melee) K.arrow3(p.sx + ((q.sx - p.sx) / l) * 13, p.sy + ((q.sy - p.sy) / l) * 13, 19, e, ms, i);
      },
      'td:heroFan'({ h }) {
        if (!h) return;
        const p = at(h);
        K.ring(p.sx, p.sy, HERO.range * 34, 0xd8f0b0, 1.1, 420);
      },
      'td:heroGo'({ x, y }) {
        if (x === undefined) return;
        const p = proj(x, y);
        K.ring(p.sx, p.sy, 24, 0xffd060, 1.8, 460);
        K.ring(p.sx, p.sy, 14, 0xffd060, 1.8, 420, 0.6, 150);
      },
      'td:heroBite'({ h }) {
        if (!h) return;
        const p = at(h);
        K.sparks(p.sx, p.sy, 16, 4, 70, 0xffd8a0, 1.8);
      },
      'td:heroDown'({ h }) {
        if (!h) return;
        const p = at(h);
        K.after(380, () => K.dustRing(p.sx, p.sy, 16, 8, W.season === 0 ? 0xe8eef6 : 0xb59a78));
      },
      'td:heroUp'({ h }) {
        if (!h) return;
        const p = at(h);
        K.ring(p.sx, p.sy, 34, 0xffd060, 1.8, 560);
      },
      'td:heroLevel'({ h }) {
        if (!h) return;
        const p = at(h);
        h.levelAt = K.scene().gameTime;
        K.ring(p.sx, p.sy, 40, 0xffd060, 2, 640);
        K.twinkles(p.sx, p.sy, 16, 34, 10, 0xffe08a, 900);
      },
    },
  });
})();
