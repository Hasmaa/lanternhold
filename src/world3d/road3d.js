// World 3D: the barricades and the boulder (rules in src/rules/road.js, what the pointer shows in src/ui/road_ui.js: game.roadView).
//   barricade   one merged mesh for each of the two, in three states: whole, hurt, in pieces. It shakes when it is struck.
//   ghost       the same model in one colour, where a barricade in hand would stand
//   boulder     one mesh that rolls, and one for the wedge that holds it at its bend
//   the way     arrows on the road where the boulder would roll: one mesh, made once for a map and cut to length
// Splinters, dust, sparks and rings come from the pools of fx.js.
'use strict';

W3.fxParts = W3.fxParts || [];
(() => {
  const TAU = Math.PI * 2,
    BIG = 1.14, // of a barricade
    R = 10.4; // of the boulder
  let W,
    T,
    root,
    geo = null,
    stone,
    wedge,
    ghost,
    way,
    wayKey = '',
    K = null,
    next = 0;
  const stand = [], // { m, w, state, hitAt }
    roll = { on: false, x: 0, z: 0, back: -1e9 };

  function add(g, geom, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new T.Mesh(geom, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  }
  function rod(g, a, b, r0, r1, mat, n = 6) {
    const p = new T.Vector3(...a),
      d = new T.Vector3(...b).sub(p),
      m = add(g, new T.CylinderGeometry(r1, r0, d.length(), n), mat, 0, 0, 0);
    m.position.copy(p).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return m;
  }
  // x: along the road towards the keep. The points look at the gate.
  function barricade(state) {
    const g = new T.Group(),
      wood = [0xd09656, 0xbd8244, 0xdca868].map((c) => W.mat(c, 0.9, 0, 0, 0.4)),
      dark = W.mat(0x8a5a2e, 0.95, 0, 0, 0.4),
      tip = W.mat(0xfff0c8, 0.8, 0, 0.2, 0.2),
      rope = W.mat(0xe9cf8c, 0.9, 0, 0.06, 0.2),
      cloth = W.mat(0xd8483a, 0.85, 0, 0.12, 0.3),
      iron = W.mat(0x6d7480, 0.4, 0.7, 0, 0.3);
    if (state === 2) {
      // in pieces: a few logs on the ground, and room to walk between them
      for (const [x, z, a, l] of [
        [-4, -11, 0.5, 13],
        [6, -9, -0.9, 10],
        [3, 11, 0.25, 14],
        [-7, 10, 1.3, 9],
      ])
        rod(
          g,
          [x - (Math.cos(a) * l) / 2, 1.3, z - (Math.sin(a) * l) / 2],
          [x + (Math.cos(a) * l) / 2, 1.8, z + (Math.sin(a) * l) / 2],
          1.7,
          1.5,
          wood[l % 3],
        );
      add(g, new T.BoxGeometry(6, 0.4, 4), cloth, 5, 0.6, 5, 0.1, 0.6, 0.05);
      return done(g);
    }
    // the beam across the road, on two trestles
    rod(g, [0, 8.2, -16], [0, 8.2, 16], 2, 1.8, dark, 8);
    for (const z of [-13.4, 13.4]) {
      rod(g, [-5.5, 0, z], [2.6, 12.6, z], 1.5, 1.2, dark);
      rod(g, [5.5, 0, z], [-2.6, 12.6, z], 1.5, 1.2, dark);
      add(g, new T.TorusGeometry(2.3, 0.65, 5, 9), rope, 0, 8.2, z, 0, 0, 0);
      add(g, new T.TorusGeometry(2.5, 0.5, 4, 9), iron, 0, 8.2, z * 0.8, 0, 0, 0);
    }
    // the stakes: every second one is gone when it is hurt
    for (let i = 0; i < 7; i++) {
      const z = -11.4 + i * 3.8,
        k = i % 2 ? 1 : 0.86,
        lean = i % 2 ? 0.95 : 0.7;
      if (state === 1 && i % 3 === 1) {
        rod(g, [6, 0.4, z], [-1, 6.4, z + 0.8], 1.7, 1.5, wood[i % 3]);
        continue;
      }
      const dx = -Math.cos(lean),
        dy = Math.sin(lean),
        l = 21 * k,
        x0 = 7.4,
        y0 = 0.2;
      rod(g, [x0, y0, z], [x0 + dx * l, y0 + dy * l, z], 1.85, 1.6, wood[i % 3], 7);
      rod(g, [x0 + dx * l, y0 + dy * l, z], [x0 + dx * (l + 5.4), y0 + dy * (l + 5.4), z], 1.6, 0.1, tip, 7);
    }
    if (!state) {
      add(g, new T.BoxGeometry(0.5, 7, 6), cloth, 2.3, 5.6, -5.6, 0, 0, 0.1);
      add(g, new T.BoxGeometry(0.5, 7, 6), cloth, 2.3, 5.6, 5.6, 0, 0, 0.1);
    }
    return done(g);
  }
  function done(g) {
    const out = W.merge(g);
    out.userData.keep = true;
    return out;
  }
  function boulder() {
    const g = new T.Group(),
      rock = W.mat(0xaab0b8, 0.9, 0, 0, 0.5),
      pale = W.mat(0xd8dce0, 0.9, 0, 0.04, 0.4),
      moss = W.mat(0x86b04c, 0.95, 0, 0.03, 0.4),
      geom = new T.IcosahedronGeometry(R, 2),
      p = geom.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / R,
        y = p.getY(i) / R,
        z = p.getZ(i) / R,
        k = 1 + 0.07 * Math.sin(x * 4.1 + y * 2.3) + 0.06 * Math.sin(z * 5.2 - y * 3.1);
      p.setXYZ(i, x * R * k, y * R * k, z * R * k);
    }
    geom.computeVertexNormals();
    add(g, geom, rock, 0, 0, 0);
    // a pale band and moss, so that it is seen to turn
    add(g, new T.TorusGeometry(R * 0.95, 1.1, 4, 22), pale, 0, 0, 0, 0.5, 0.4, 0);
    for (const [a, b, s] of [
      [0.4, 1, 4.2],
      [2.4, 0.5, 3.4],
      [4.4, -0.6, 3.8],
    ]) {
      const m = add(
        g,
        new T.SphereGeometry(s, 8, 5),
        moss,
        Math.cos(a) * Math.cos(b) * R * 0.78,
        Math.sin(b) * R * 0.78,
        Math.sin(a) * Math.cos(b) * R * 0.78,
      );
      m.scale.setScalar(1);
    }
    return done(g);
  }
  // +x is the side of the road: a wooden wedge there, with a rope round its peg.
  function chock() {
    const g = new T.Group(),
      wood = W.mat(0x96602f, 0.95, 0, 0, 0.4),
      earth = W.mat(0x8a6a48, 1, 0, 0, 0.5),
      rope = W.mat(0xe9cf8c, 0.9, 0, 0.06, 0.2);
    add(g, new T.CylinderGeometry(8.4, 10.4, 2, 12), earth, 0, 0.4, 0);
    add(g, new T.BoxGeometry(3.4, 5, 11), wood, 9.2, 2, 0, 0, 0, 0.5);
    rod(g, [10.6, -1, -4.6], [10.6, 7.6, -5.2], 1.1, 0.8, wood);
    rod(g, [10.6, -1, 4.6], [10.6, 7.6, 5.2], 1.1, 0.8, wood);
    add(g, new T.TorusGeometry(1.5, 0.5, 4, 8), rope, 10.6, 5, -5, Math.PI / 2);
    add(g, new T.TorusGeometry(1.5, 0.5, 4, 8), rope, 10.6, 5, 5, Math.PI / 2);
    return done(g);
  }
  function solid(geom, mat, cast = true) {
    const m = new T.Mesh(geom, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.visible = false;
    root.add(m);
    return m;
  }

  // ---------- the way ----------
  // Arrows every half tile from where the boulder starts to the furthest place it can reach. Cut to length by the draw range.
  function layWay(game) {
    const o = game.rock,
      key = o ? [o.x, o.y, o.from, o.lane, W.turn ? W.turn.key(game) : ''].join() : '';
    if (key === wayKey) return;
    wayKey = key;
    if (way) {
      root.remove(way);
      way.geometry.dispose();
      way = null;
    }
    if (!o) return;
    const pos = [];
    for (let d = o.from + 0.4; d <= o.from + ROCK.length + 0.01; d += 0.5) {
      const p = game.posAt(d, o.lane),
        a = game.posAt(d - 0.2, o.lane),
        b = game.posAt(d + 0.2, o.lane),
        l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
        ux = (b.x - a.x) / l,
        uy = (b.y - a.y) / l,
        at = (f, s) => {
          const x = p.x + ux * f - uy * s,
            y = p.y + uy * f + ux * s;
          pos.push(x * W.U, W.heightAt(p.x, p.y) + 1.4, y * W.U);
        };
      // a chevron of two bars: the tip in front, the ends behind
      for (const s of [-1, 1]) {
        at(0.2, 0);
        at(0.02, 0);
        at(-0.16, 0.3 * s);
        at(0.2, 0);
        at(-0.16, 0.3 * s);
        at(0.02, 0.3 * s);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    way = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        color: 0xff8a10,
        transparent: true,
        opacity: 0,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    way.frustumCulled = false;
    way.visible = false;
    way.renderOrder = 2;
    root.add(way);
  }

  const size = (k) => (k < 1 ? 1 + 0.25 * Math.sin(k * Math.PI) - (1 - k) * (1 - k) : 1); // it lands with a small bounce
  function drawWalls(game) {
    const now = game.gameTime,
      list = game.walls || [];
    stand.forEach((q, i) => {
      const w = list[i];
      q.m.visible = !!w;
      if (!w) {
        q.w = null;
        return;
      }
      if (q.w !== w) {
        q.w = w;
        q.at = w.builtAt ?? -1e9;
        W.pos(w.x, w.y, 0, q.m.position);
        q.y = q.m.position.y;
        q.m.rotation.y = -w.dir;
      }
      const state = !w.hp ? 2 : w.hp < w.max * 0.5 ? 1 : 0;
      if (state !== q.state) {
        q.state = state;
        q.m.geometry = geo.wall[state];
      }
      const hit = now - (w.hitAt ?? -1e9),
        jolt = hit < 260 ? Math.sin(hit / 26) * (1 - hit / 260) : 0,
        k = size(Math.min(1, Math.max(0, (now - (w.builtAt ?? -1e9)) / 320)));
      q.m.rotation.z = jolt * 0.07;
      q.m.scale.setScalar(Math.max(0.01, k * BIG));
    });
  }
  function drawRock(game, time) {
    const o = game.rock,
      now = game.gameTime,
      open = o && game.roadOpen();
    wedge.visible = !!open;
    stone.visible = !!open && (o.ready || !!o.roll);
    if (!open) return;
    const p = wedge.position,
      road = game.posAt(o.from, o.lane),
      yaw = -Math.atan2(road.y - o.y, road.x - o.x);
    W.pos(o.x, o.y, 0, p);
    wedge.rotation.y = yaw;
    const q = o.roll;
    if (!q) {
      if (!o.ready) {
        roll.on = false;
        return;
      }
      const k = Math.min(1, Math.max(0, (now - roll.back) / 420)),
        drop = (1 - k) * (1 - k) * 34;
      stone.position.set(p.x, p.y + R * 0.92 + drop, p.z);
      if (!roll.on) stone.scale.setScalar(1);
      roll.on = false;
      const see = game.roadView && game.roadView.rock; // it strains at its wedge while its way is shown
      stone.rotation.z = see ? Math.sin(time * 9) * 0.05 : 0;
      return;
    }
    const at = game.posAt(q.d, q.lane),
      off = Math.min(1, (q.d - o.from) / 0.7), // from its corner down onto the road
      x = (o.x + (at.x - o.x) * off) * W.U,
      z = (o.y + (at.y - o.y) * off) * W.U,
      y =
        W.heightAt(at.x, at.y) +
        R * 0.95 +
        Math.sin(Math.min(1, off) * Math.PI) * 5 +
        Math.abs(Math.sin(q.d * 4.2)) * 1.6;
    if (!roll.on) {
      roll.on = true;
      roll.x = p.x;
      roll.z = p.z;
    }
    const dx = x - roll.x,
      dz = z - roll.z,
      l = Math.hypot(dx, dz);
    if (l > 0.001) {
      W3.roadAxis.set(dz / l, 0, -dx / l);
      stone.rotateOnWorldAxis(W3.roadAxis, l / R);
    }
    roll.x = x;
    roll.z = z;
    stone.position.set(x, y, z);
    if (q.hot) W.light(x, y + 6, z, 0xff7a28, 0.09, 130);
  }

  W3.register('road3d', {
    init(w) {
      W = w;
      T = w.T;
      root = new T.Group();
      W.scene.add(root);
      W3.roadAxis = new T.Vector3();
      const mat = W.mergedMat({ snow: 1 });
      geo = { wall: [0, 1, 2].map(barricade), rock: boulder(), wedge: chock() };
      for (let i = 0; i < WALL.most; i++) stand.push({ m: solid(geo.wall[0], mat), w: null, state: 0, y: 0 });
      stone = solid(geo.rock, mat);
      wedge = solid(geo.wedge, mat);
      ghost = solid(
        geo.wall[0],
        new T.MeshBasicMaterial({ color: 0x9fe08a, transparent: true, opacity: 0.55, depthWrite: false }),
        false,
      );
      ghost.receiveShadow = false;
      ghost.scale.setScalar(BIG);
      W3.road3d = { geo, stand, stone, wedge };
    },
    rebuild(w, game, what) {
      if (what.map) wayKey = '-';
    },
    frame(w, game, time) {
      if (game.isW3Menu || !game.walls) {
        for (const m of root.children) m.visible = false;
        return;
      }
      drawWalls(game);
      drawRock(game, time);
      const V = game.roadView,
        g = V && V.wall;
      ghost.visible = !!g;
      if (g) {
        const s = game.roadSpots(g.c, g.r)[0];
        W.pos(g.c + 0.5, g.r + 0.5, 0.3, ghost.position);
        if (s) ghost.rotation.y = -Math.atan2(s.y, s.x);
        ghost.material.color.set(g.ok ? 0x9fe08a : 0xf07060);
      }
      const span = V && V.rock;
      if (span) {
        layWay(game);
        if (way) {
          way.geometry.setDrawRange(0, 12 * Math.max(1, Math.floor((span.to - span.from - 0.4) / 0.5 + 1.01)));
          way.material.opacity = 0.85 + 0.15 * Math.sin(time * 6);
        }
      }
      if (way) way.visible = !!span;
    },
  });

  // ---------- splinters, dust, rings ----------
  const at = { x: 0, y: 0 },
    dust = () => (K.W.season === 0 ? 0xe8eef6 : 0xb59a78);
  W3.fxParts.push({
    init(k) {
      K = k;
    },
    clear() {
      next = 0;
      roll.on = false;
      roll.back = -1e9;
    },
    frame(game) {
      if (!K || !game.walls) return;
      const now = K.now(),
        o = game.rock,
        V = game.roadView;
      if (V)
        for (const e of V.foes) {
          const p = K.foeAt(e, at);
          K.put(K.ground, K.RING, p.x, p.y, 19, 19, 0, 0.3, 0.2, 0xffc23c, 1.8, 0.95, 0.5);
        }
      if (!o) return;
      if (o.ready && game.waveActive && !o.roll && game.roadOpen()) {
        const p = proj(o.x, o.y),
          b = 0.5 + 0.5 * Math.sin(now / 300);
        K.put(K.ground, K.RING, p.sx, p.sy, 20 + 3 * b, 20 + 3 * b, 0, 0.3, 0.2, 0xffd060, 1.5, 0.55 + 0.35 * b, 0.5);
      }
      if (!o.roll || now < next) return;
      next = now + 45;
      const q = game.posAt(o.roll.d, o.roll.lane),
        p = proj(q.x, q.y);
      K.dustRing(p.sx, p.sy, 11, 2, dust(), 0.4);
      if (o.roll.hot) K.sparks(p.sx, p.sy, 12, 3, 60, 0xff9a3c, 2.6);
    },
    on: {
      'td:wallBuild': ({ w }) => {
        if (!w || !K) return;
        w.builtAt = K.scene().gameTime;
        const p = proj(w.x, w.y);
        K.dustRing(p.sx, p.sy, 26, 12, dust());
        K.ring(p.sx, p.sy, 34, 0xffd890, 1.4, 480);
      },
      'td:wallMend': ({ w }) => {
        if (!w || !K) return;
        const p = proj(w.x, w.y);
        K.ring(p.sx, p.sy, 30, 0xffd890, 1.4, 480);
        K.chips(p.sx, p.sy, 10, 8, 50, 0xd8a868);
      },
      'td:wallDrop': ({ w }) => {
        if (!w || !K) return;
        const p = proj(w.x, w.y);
        K.dustRing(p.sx, p.sy, 24, 10, dust());
      },
      'td:wallHit': ({ w, e }) => {
        if (!w || !K) return;
        w.hitAt = K.scene().gameTime;
        const p = proj(w.x, w.y),
          q = K.foeAt(e, at);
        K.chips(p.sx + (q.x - p.sx) * 0.35, p.sy + (q.y - p.sy) * 0.35, 10, 3, 46, 0xd8a868);
      },
      'td:wallBreak': ({ w }) => {
        if (!w || !K) return;
        const p = proj(w.x, w.y);
        K.chips(p.sx, p.sy, 10, 26, 110, 0xb07a44, 1.5);
        K.dustRing(p.sx, p.sy, 34, 16, dust());
      },
      'td:rockReady': () => {
        if (!K) return;
        roll.back = K.scene().gameTime;
        const o = K.scene().rock,
          p = proj(o.x, o.y);
        K.after(300, () => K.dustRing(p.sx, p.sy, 20, 9, dust()));
      },
      'td:rockHit': ({ e, x, y, hot, crush }) => {
        if (!e || !K) return;
        const p = K.foeAt(e, at),
          boss = e.type === 'boss' || e.boss;
        K.sparks(p.x, p.y, 14, crush ? 9 : 5, 90, hot ? 0xff9a3c : 0xffe2a8, 2.2);
        if (crush) K.ring(p.x, p.y, 26, 0xffc23c, 1.6, 320);
        if (!boss) e.w3blow = { at: K.scene().gameTime, a: Math.atan2(e.y - y, e.x - x), k: crush ? 0.9 : 0.6 };
      },
      'td:rockEnd': ({ x, y, hot }) => {
        if (x === undefined || !K) return;
        const p = proj(x, y);
        K.shatter(p.sx, p.sy, 12, 14, 95, 3.4, 0xa4abb4, hot ? 1 : 0);
        K.dustRing(p.sx, p.sy, 38, 16, dust());
      },
    },
  });
})();
