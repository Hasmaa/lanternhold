// World 3D for the interface: every live model in the HUD and on the title screen, and the marks on the ground
// (range ring, tile frame, tower ghost). Loaded last of the world modules.
//
// Models. Each picture is a cell of one atlas. A cell is drawn off screen with the world's renderer and materials,
// tone mapped with its own bloom, and the atlas is copied once a frame into the Phaser texture 'ui3d'. The HUD shows
// a cell as a normal Image, so depth, containers, fades and tweens work as for any other picture, and text stays crisp.
//   UI3.begin(scene, kind)          'menu' or 'game': lays out the atlas for this scene
//   UI3.image(scene, name, x, y)    an Image of the cell, centred on x, y (logical px), hidden until its first frame
//   UI3.cells[name]                 its live state: on (drawn or not) plus what the painter of that cell reads
// Ground marks. The scene puts what it wants shown into game.place3D (see placement.js).
// Without WebGL2 or three.js UI3.live stays false and the HUD keeps its 2D pictures.
'use strict';

globalThis.UI3 = (() => {
  const W = W3,
    TAU = Math.PI * 2,
    DIR = [0.61237, 0.5, 0.61237];
  const lerp = (a, b, k) => a + (b - a) * k,
    clamp01 = (v) => Math.min(1, Math.max(0, v)),
    damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
  const ss = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  // Damped spring on { x, v }.
  const spring = (s, to, om, ze, dt) => {
    const n = Math.max(1, Math.ceil(dt * 200)),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      s.v += (-2 * ze * om * s.v - om * om * (s.x - to)) * h;
      s.x += s.v * h;
    }
    return s.x;
  };
  const U3 = { live: false, cells: {}, res: 2, scene: null, dead: false, more: [], lab: null };
  let T = null,
    stage,
    cam,
    pcam,
    sun,
    hemi,
    lights,
    big,
    small,
    Q,
    cellRT,
    bigRT,
    bigUsed = 0,
    sheet = { w: 0, h: 0 }, // the atlas in pixels
    smallRTs = [],
    brA,
    brB,
    atlasRT,
    tex,
    size,
    tick = 0,
    busy = 0, // seconds until the toolbar towers may move at full speed again
    owed = 0, // toolbar towers that are due, in parts of one
    kit = null;

  // ---------- outlines: any 2D drawing traced into smooth closed loops, then turned into bevelled solids ----------
  // Marching squares over the alpha of a w x h canvas. Returns loops of { x, y, nx, ny } (y up, outward normals).
  function trace(w, h, paint, spacing) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    paint(x);
    const px = x.getImageData(0, 0, w, h).data,
      v = (i, j) => px[(j * w + i) * 4 + 3] / 255,
      next = new Map(),
      pos = new Map();
    const H = (i, j) => {
      const k = 2 * (j * w + i);
      if (!pos.has(k)) pos.set(k, [i + (0.5 - v(i, j)) / (v(i + 1, j) - v(i, j)), j]);
      return k;
    };
    const V = (i, j) => {
      const k = 2 * (j * w + i) + 1;
      if (!pos.has(k)) pos.set(k, [i, j + (0.5 - v(i, j)) / (v(i, j + 1) - v(i, j))]);
      return k;
    };
    for (let j = 0; j < h - 1; j++)
      for (let i = 0; i < w - 1; i++) {
        const m =
          (v(i, j) > 0.5 ? 1 : 0) |
          (v(i + 1, j) > 0.5 ? 2 : 0) |
          (v(i + 1, j + 1) > 0.5 ? 4 : 0) |
          (v(i, j + 1) > 0.5 ? 8 : 0);
        if (!m || m === 15) continue;
        const t = () => H(i, j),
          r = () => V(i + 1, j),
          b = () => H(i, j + 1),
          l = () => V(i, j),
          go = (p, q) => next.set(p, q);
        if (m === 1) go(l(), t());
        else if (m === 2) go(t(), r());
        else if (m === 4) go(r(), b());
        else if (m === 8) go(b(), l());
        else if (m === 3) go(l(), r());
        else if (m === 6) go(t(), b());
        else if (m === 12) go(r(), l());
        else if (m === 9) go(b(), t());
        else if (m === 14) go(t(), l());
        else if (m === 13) go(r(), t());
        else if (m === 11) go(b(), r());
        else if (m === 7) go(l(), b());
        else if (m === 5) {
          go(l(), t());
          go(r(), b());
        } else {
          go(t(), r());
          go(b(), l());
        }
      }
    const loops = [],
      seen = new Set();
    for (const s of next.keys()) {
      if (seen.has(s)) continue;
      let p = [];
      for (let k = s; k !== undefined && !seen.has(k); k = next.get(k)) {
        seen.add(k);
        p.push(pos.get(k));
      }
      if (p.length < 12) continue;
      for (let q = 0; q < 3; q++)
        p = p.map((a, i) => {
          const b = p[(i + 1) % p.length],
            c2 = p[(i + p.length - 1) % p.length];
          return [(a[0] * 2 + b[0] + c2[0]) / 4, (a[1] * 2 + b[1] + c2[1]) / 4];
        });
      let len = 0;
      const L = p.map((a, i) => {
        const b = p[(i + 1) % p.length],
          d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        len += d;
        return d;
      });
      const n = Math.max(12, Math.round(len / spacing)),
        out = [];
      let i = 0,
        acc = 0;
      for (let k = 0; k < n; k++) {
        const d = (k / n) * len;
        while (acc + L[i] < d) {
          acc += L[i];
          i++;
        }
        const a = p[i],
          b = p[(i + 1) % p.length],
          f = (d - acc) / (L[i] || 1);
        out.push({ x: lerp(a[0], b[0], f), y: -lerp(a[1], b[1], f) });
      }
      out.forEach((o, k) => {
        const a = out[(k + n - 1) % n],
          b = out[(k + 1) % n],
          dx = b.x - a.x,
          dy = -(b.y - a.y),
          l = Math.hypot(dx, dy) || 1;
        o.nx = -dy / l;
        o.ny = -dx / l;
      });
      let area = 0;
      out.forEach((o, k) => {
        const b = out[(k + 1) % n];
        area += o.x * b.y - b.x * o.y;
      });
      out.area = area / 2;
      loops.push(out);
    }
    const big = loops.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a), loops[0]);
    for (const l of loops) l.hole = Math.sign(l.area) !== Math.sign(big.area);
    return loops;
  }
  // Loops to a solid. prof = [[offset, z], ...] from back to front: offset pushes the outline in or out. Steps marked
  // sharp (third value 1) keep a hard edge after them. col(x, y, z, front) gives [r, g, b], surf = [rough, metal, glow, snow].
  // The corners are written into one block that every solid uses again: position, normal, colour, surface, 13 numbers each.
  let ink = null;
  function solid(loops, prof, col, surf, sx = 1) {
    ink = ink || new Float32Array(13 * 30000);
    let used = 0;
    const vtx = (p, n) => {
      if (used + 13 > ink.length) {
        const more = new Float32Array(ink.length * 2);
        more.set(ink);
        ink = more;
      }
      const c = col(p[0], p[1], p[2], n[2]);
      for (let i = 0; i < 3; i++) {
        ink[used + i] = p[i];
        ink[used + 3 + i] = n[i];
        ink[used + 6 + i] = c[i];
      }
      for (let i = 0; i < 4; i++) ink[used + 9 + i] = surf[i];
      used += 13;
    };
    const tri = (a, b, c, na, nb, nc) => {
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = c[0] - a[0],
        vy = c[1] - a[1],
        vz = c[2] - a[2];
      const d =
        (uy * vz - uz * vy) * (na[0] + nb[0] + nc[0]) +
        (uz * vx - ux * vz) * (na[1] + nb[1] + nc[1]) +
        (ux * vy - uy * vx) * (na[2] + nb[2] + nc[2]);
      vtx(a, na);
      if (d >= 0) {
        vtx(b, nb);
        vtx(c, nc);
      } else {
        vtx(c, nc);
        vtx(b, nb);
      }
    };
    // Slope normal of each profile step, averaged at the points in between unless the step is sharp.
    const step = [];
    for (let i = 0; i < prof.length - 1; i++) {
      const a = prof[i],
        b = prof[i + 1],
        d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      step.push([(b[1] - a[1]) / d, -(b[0] - a[0]) / d]);
    }
    const nrm = (i, s) => {
      const o = s ? i - 1 : i + 1,
        e = step[i],
        q = step[o],
        hard = s ? prof[i][2] : prof[i + 1][2];
      if (!q || hard) return e;
      const x = e[0] + q[0],
        y = e[1] + q[1],
        l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    };
    const at = (o, p) => [(o.x + o.nx * p[0]) * sx, (o.y + o.ny * p[0]) * sx, p[1] * sx],
      nn = (o, n) => [o.nx * n[0], o.ny * n[0], n[1]];
    for (const l of loops)
      for (let k = 0; k < l.length; k++) {
        const a = l[k],
          b = l[(k + 1) % l.length];
        for (let i = 0; i < step.length; i++) {
          const n0 = nrm(i, 1),
            n1 = nrm(i, 0),
            p = at(a, prof[i]),
            q = at(b, prof[i]),
            r = at(b, prof[i + 1]),
            s = at(a, prof[i + 1]);
          tri(p, q, r, nn(a, n0), nn(b, n0), nn(b, n1));
          tri(p, r, s, nn(a, n0), nn(b, n1), nn(a, n1));
        }
      }
    const inside = (o, l) => {
      let c = false;
      for (let i = 0, j = l.length - 1; i < l.length; j = i++)
        if (l[i].y > o.y !== l[j].y > o.y && o.x < ((l[j].x - l[i].x) * (o.y - l[i].y)) / (l[j].y - l[i].y) + l[i].x)
          c = !c;
      return c;
    };
    for (const [p, z] of [
      [prof[prof.length - 1], 1],
      [prof[0], -1],
    ])
      for (const l of loops) {
        if (l.hole) continue;
        const v2 = (o) => new T.Vector2(o.x + o.nx * p[0], o.y + o.ny * p[0]),
          ring = l.map(v2),
          holes = loops.filter((h) => h.hole && inside(h[0], l)).map((h) => h.map(v2)),
          all = [ring, ...holes].flat(),
          n = [0, 0, z];
        for (const f of T.ShapeUtils.triangulateShape(ring, holes)) {
          const [a, b, c] = f.map((i) => [all[i].x * sx, all[i].y * sx, p[1] * sx]);
          tri(a, b, c, n, n, n);
        }
      }
    const part = (from, size) => {
      const a = new Float32Array((used / 13) * size);
      for (let v = from, to = 0; v < used; v += 13) for (let i = 0; i < size; i++) a[to++] = ink[v + i];
      return a;
    };
    return geo(part(0, 3), part(3, 3), part(6, 3), part(9, 4));
  }
  function geo(P, N, C, S) {
    const g = new T.BufferGeometry(),
      f = (a, n) => (a instanceof Float32Array ? new T.BufferAttribute(a, n) : new T.Float32BufferAttribute(a, n));
    g.setAttribute('position', f(P, 3));
    g.setAttribute('normal', f(N, 3));
    g.setAttribute('color', f(C, 3));
    g.setAttribute('aSurf', f(S, 4));
    g.userData.keep = true;
    return g;
  }
  // A round bevel for solid(): from the side wall (offset 0) in by r over n steps, ending at z.
  const round = (z, r, n = 5) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = ((i / n) * Math.PI) / 2;
      return [-r * (1 - Math.cos(a)), z - r + r * Math.sin(a)];
    });
  const hex = (h) => {
    const c = new T.Color(h);
    return [c.r, c.g, c.b];
  };
  const flat = (h) => {
    const c = hex(h);
    return () => c;
  };
  // A solid from a drawing in a 100 x 100 box, centred, s units across.
  function badge(paint, s, prof, col, surf, sp = 3) {
    const k = 2.4,
      l = trace(
        300,
        300,
        (x) => {
          x.translate(150, 150);
          x.scale(k, k);
          x.fillStyle = x.strokeStyle = '#000';
          x.lineJoin = x.lineCap = 'round';
          paint(x);
        },
        (sp * k) / 2,
      );
    for (const q of l)
      for (const o of q) {
        o.x = (o.x - 150) / k;
        o.y = (o.y + 150) / k;
      }
    return solid(l, prof, col, surf, s / 100);
  }

  // ---------- materials ----------
  const uSweep = { value: -9999 },
    uAxis = { value: null },
    uHeat = { value: 0 };
  const RICH = (
    warm = 1,
  ) => `if (vSurf.y > .3) { vec3 mr = reflect(-vec3(.612, .5, .612), normalize(vW3N)); float hz = smoothstep(-.2, .1, mr.y) * (1. - smoothstep(.1, .75, mr.y)), sn = pow(max(dot(mr, normalize(vec3(-.45, .7, .55))), 0.), 18.);
    totalEmissiveRadiance += (vColor.rgb * (vec3(1., .74, .42) * hz * ${(0.42 * warm).toFixed(2)} + vec3(1., .88, .62) * sn * ${(1.5 * warm).toFixed(2)}) + vec3(.05, .07, .13) * smoothstep(.3, 1., mr.y)) * vSurf.y * (1. - w3sn); }`;
  function materials() {
    const L = { vertPars: 'varying vec3 vL;', vert: 'vL = position;', fragPars: 'varying vec3 vL;' };
    const std = (o, opt) => W.patch(new T.MeshStandardMaterial({ vertexColors: true, ...o }), { surf: true, ...opt });
    uAxis.value = new T.Vector3(1, 0, 0);
    const sweep = { uSweep, uAxis, uHeat };
    return {
      solid: std(
        {},
        {
          snow: 0,
          ...L,
          key: 'ui3solid',
          frag: 'diffuseColor.rgb *= .9 + .2 * w3noise(vL.xy * .8 + vL.z);',
          emissive: RICH(),
        },
      ),
      // Letters: rich gold set into carved stone; a slow band of light passes over them. Stone is any face with no metal.
      letter: std(
        {},
        {
          snow: 1,
          ...L,
          key: 'ui3letter',
          uniforms: sweep,
          fragPars: 'varying vec3 vL; uniform float uSweep, uHeat; uniform vec3 uAxis;',
          frag: `float n1 = w3noise(vL.xy * 9. + vL.z * 5.), n2 = w3noise(vL.xy * 26. + vL.z * 14.);
          if (vSurf.y > .3) { diffuseColor.rgb *= .88 + .16 * n1 + .1 * n2;
            // Polished front: a bright sky half over a deeper ground half, as in cast metal.
            float hz3 = smoothstep(-.035, .03, vL.y - .02 + .028 * sin(vL.x * 5. + uTime * .5)); diffuseColor.rgb *= mix(vec3(.84, .6, .42), vec3(1.12, 1.1, 1.06), hz3); }
          else { float cr = smoothstep(.05, .0, abs(w3noise(vL.xy * 4.2 + vL.z * 3.) - .5)); diffuseColor.rgb *= (.7 + .34 * n1 + .22 * n2) * (1. - .45 * cr); }`,
          emissive: `${RICH(1.05)} { float d = dot(vW3P, uAxis) - uSweep, b = exp(-d * d / 900.) + .35 * exp(-(d + 60.) * (d + 60.) / 260.);
          totalEmissiveRadiance += (vSurf.y > .3 ? vec3(1.5, 1.05, .45) : vec3(.3, .24, .16)) * b * (.35 + .65 * max(dot(normalize(vW3N), vec3(.612, .5, .612)), 0.)) * (1. - w3sn);
          if (vSurf.y < .3) totalEmissiveRadiance += vec3(1.8, .34, .04) * uHeat * smoothstep(.09, .0, abs(w3noise(vL.xy * 4.2 + vL.z * 3.) - .5)) * (.6 + .4 * sin(uTime * 2.2 + vL.x * 4.)); }`,
        },
      ),
      snow: std(
        {},
        {
          snow: 0,
          ...L,
          key: 'ui3snow',
          emissive:
            'totalEmissiveRadiance += vec3(.1, .15, .3) * (.55 - .45 * normalize(vW3N).y); { vec2 g = floor(vW3P.xy * 1.6 + vW3P.z); totalEmissiveRadiance += vec3(1.3, 1.45, 1.7) * step(.985, w3hash(g)) * pow(.5 + .5 * sin(uTime * 1.7 + w3hash(g + 3.) * 40.), 10.); }',
        },
      ),
      cloth: std(
        { side: T.DoubleSide },
        {
          snow: 0,
          key: 'ui3cloth',
          uniforms: { uGust: kitGust },
          vertPars: 'uniform float uGust;',
          vert: 'float cx = position.x + 7.; transformed.z += sin(uTime * 5.2 - cx * .5) * cx * (.09 + .1 * uGust); transformed.y += sin(uTime * 4.1 - cx * .42) * cx * .05 - cx * cx * .006 * (1. - uGust);',
          emissive: 'totalEmissiveRadiance += vColor.rgb * .16;',
        },
      ),
      rock: std(
        {},
        {
          snow: 0,
          ...L,
          key: 'ui3rock',
          uniforms: { uHot: kitHot },
          fragPars: 'varying vec3 vL; uniform float uHot;',
          frag: 'float a1 = w3noise(vL.xy * .42 + vL.z * .31 + 4.), a2 = w3noise(vL.zy * .5 + vL.x * .37); float lav = smoothstep(.16, .02, abs(a1 - .5) + abs(a2 - .5) * .55); diffuseColor.rgb *= (.55 + .7 * w3noise(vL.xz * 1.6 + vL.y)) * (1. - .7 * lav);',
          emissive:
            'float wz = w3noise(vL.xy * .3 - uTime * .7); totalEmissiveRadiance += mix(vec3(1.4, .16, .01), vec3(3., 1.2, .16), lav * wz * 1.4) * lav * uHot + vec3(1.3, .3, .03) * pow(1. - max(dot(normalize(vW3N), vec3(.612, .5, .612)), 0.), 2.2) * uHot * .8;',
        },
      ),
      ice: std(
        {},
        {
          snow: 0,
          ...L,
          key: 'ui3ice',
          uniforms: { uCold: kitCold },
          fragPars: 'varying vec3 vL; uniform float uCold;',
          frag: 'diffuseColor.rgb = mix(vec3(.03, .2, .55), vec3(.35, .75, 1.), vColor.r) * (.5 + .5 * uCold);',
          emissive: `vec3 wn = normalize(vW3N), vd = -vec3(.612, .5, .612), rf = refract(vd, wn, .72); float fr = 1. - max(dot(wn, -vd), 0.);
          vec3 q1 = vL * .34 + rf * 1.1, q2 = vL * .22 + rf * 3.; float ck = 1. - smoothstep(0., .08, abs(w3noise(q1.xy * 2.2 + q1.z * 1.7) - .5)), dp = smoothstep(.45, .85, w3noise(q2.xz * 1.6 + vec2(q2.y, uTime * .15)));
          float gl = pow(.5 + .5 * sin(uTime * 1.6 + vColor.g * 40.), 20.);
          totalEmissiveRadiance += (vec3(.01, .1, .36) * (.4 + vColor.g) + vec3(.1, .5, .8) * dp * .7 + vec3(.3, .7, .95) * ck * .3 + vec3(.4, .85, 1.1) * (pow(fr, 2.4) * .8 + gl * .5)) * (.35 + .65 * uCold);`,
        },
      ),
      // The dial's rim: a torus that fills with lava (mode 0) or frost (mode 1) as the ability recharges.
      ring: new T.ShaderMaterial({
        uniforms: { ...W.uniforms, uFill: kitFill, uMode: kitMode, uArm: kitArm },
        vertexShader:
          'varying vec3 vL, vN; void main(){ vL = position; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} varying vec3 vL, vN; uniform float uFill, uMode, uArm; void main(){ float a = fract(atan(vL.x, vL.y) / 6.28318 + 1.), l = clamp(dot(normalize(vN), normalize(vec3(-.5, .65, .6))), 0., 1.), f = clamp(normalize(vN).z, 0., 1.);
          vec2 q = vec2(a * 34., length(vL.xy) * .5); float n = w3noise(q + vec2(-uTime * .8, uTime * .3)) * .6 + w3noise(q * 2.3 + uTime * .5) * .4, on = smoothstep(uFill + .004, uFill - .012, a); if (uFill > .999) on = 1.;
          float edge = uFill < .999 ? exp(-pow((uFill - a) * 46., 2.)) : 0.;
          vec3 cold = mix(vec3(.05, .035, .03), vec3(.3, .23, .16), l * (.6 + .6 * w3noise(q * 1.7))) ;
          vec3 lava = mix(vec3(.75, .07, .005), vec3(2.6, 1., .12), smoothstep(.35, .7, n)) * (.55 + .6 * f);
          vec3 ice = mix(vec3(.08, .38, .85), vec3(.75, 1.25, 1.5), smoothstep(.4, .72, n)) * (.4 + .7 * l) + vec3(.8, 1.1, 1.3) * pow(l, 14.);
          vec3 leaf = mix(vec3(.08, .4, .04), vec3(.8, 1.7, .3), smoothstep(.38, .72, n)) * (.45 + .6 * l), sunl = mix(vec3(.9, .45, .04), vec3(2.6, 1.9, .7), smoothstep(.35, .7, n)) * (.5 + .6 * f);
          vec3 h = uMode < .5 ? lava : uMode < 1.5 ? ice : uMode < 2.5 ? leaf : sunl; vec3 c = mix(cold, h * (1. + .7 * uArm * (.6 + .4 * sin(uTime * 7.))), on) + h * edge * 1.5; gl_FragColor = vec4(c, 1.); }`,
      }),
      // Comet tail: a camera-facing sheet of flame.
      tail: new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        side: T.DoubleSide,
        uniforms: { ...W.uniforms, uHot: kitHot },
        vertexShader:
          'varying vec2 vP; void main(){ vP = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} varying vec2 vP; uniform float uHot; void main(){ float y = vP.y, x = (vP.x - .5) * 2.; x += (w3noise(vec2(y * 3. - uTime * 2.4, 3.)) - .5) * .7 * y; float n = w3fbm(vec2(x * 2.6, y * 3.4 - uTime * 3.1));
          float w = mix(.62, .12, y), b = smoothstep(w, w * .1, abs(x)) * (1. - y), h = b * 1.5 + (n - .5) * 1.1 - y * .35; float a = smoothstep(.12, .55, h) * (.25 + .75 * uHot);
          vec3 c = mix(vec3(.9, .08, .01), vec3(2.2, .6, .05), smoothstep(.2, .7, h)); c = mix(c, vec3(2.8, 1.7, .5), smoothstep(.7, 1.15, h)); gl_FragColor = vec4(c * a, a * .85); }`,
      }),
      // Light on the floor under a model: a hoop with slow rays, kept as pure glow.
      base: new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        uniforms: { ...W.uniforms, uCol: kitCol, uOn: kitOn },
        vertexShader:
          'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `${W.GLSL} varying vec2 vP; uniform vec3 uCol; uniform float uOn; void main(){ float r = length(vP), a = atan(vP.y, vP.x); float h = exp(-pow((r - .72) * 15., 2.)) + .55 * exp(-pow((r - .72) * 4., 2.));
          float ry = pow(.5 + .5 * sin(a * 9. + uTime * .9), 3.) * smoothstep(.98, .5, r) * smoothstep(.2, .6, r), t = step(.25, fract(a / 6.28318 * 24. - uTime * .06)) * exp(-pow((r - .86) * 26., 2.));
          vec3 c = uCol * (h * 1.5 + ry * .5 + t * .9 + .28 * smoothstep(1., 0., r)) * uOn * smoothstep(1., .92, r); gl_FragColor = vec4(c, 0.); }`,
      }),
    };
  }
  const kitGust = { value: 0 },
    kitHot = { value: 1 },
    kitCold = { value: 1 },
    kitFill = { value: 1 },
    kitMode = { value: 0 },
    kitArm = { value: 0 },
    kitCol = { value: null },
    kitOn = { value: 0 };

  // ---------- letters ----------
  // Glyphs are traced from the page font, so the 3D title is the same typeface as every other text.
  const EM = 150,
    glyphs = new Map(),
    GOLD = [
      [1, 0.66, 0.13],
      [1, 0.42, 0.025],
      [0.6, 0.14, 0.006],
    ];
  const LOOKS = {
    gold: {
      face: (x, y) => {
        const t = clamp01((y + 0.36) / 0.74),
          a = t > 0.5 ? GOLD[0] : GOLD[2],
          k = Math.abs(t - 0.5) * 2;
        return [lerp(GOLD[1][0], a[0], k), lerp(GOLD[1][1], a[1], k), lerp(GOLD[1][2], a[2], k)];
      },
      surf: [0.24, 0.66, 0.1, 0],
      stone: [0.2, 0.135, 0.088],
    },
    iron: {
      face: (x, y) => {
        const t = clamp01((y + 0.36) / 0.74);
        return [lerp(0.5, 0.95, t), lerp(0.05, 0.26, t), lerp(0.03, 0.12, t)];
      },
      surf: [0.3, 0.55, 0.1, 0],
      stone: [0.09, 0.075, 0.085],
    },
    ash: {
      face: (x, y) => {
        const t = clamp01((y + 0.36) / 0.74);
        return [lerp(0.2, 0.52, t), lerp(0.2, 0.5, t), lerp(0.25, 0.55, t)];
      },
      surf: [0.45, 0.5, 0, 0],
      stone: [0.12, 0.11, 0.13],
    },
  };
  function glyph(ch, look) {
    const k = look + ch;
    if (glyphs.has(k)) return glyphs.get(k);
    const weight = document.fonts && document.fonts.check('700 16px Fredoka') ? 700 : 600,
      font = `${weight} ${EM}px Fredoka, sans-serif`,
      w = EM * 1.7,
      h = EM * 1.7;
    const set = (x) => {
      x.font = font;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.lineJoin = 'round';
    };
    const m = document.createElement('canvas').getContext('2d');
    set(m);
    const adv = m.measureText(ch).width / EM,
      fix = (ls) => {
        for (const l of ls)
          for (const o of l) {
            o.x = (o.x - w / 2) / EM;
            o.y = (o.y + h / 2) / EM;
          }
        return ls;
      };
    const face = fix(
      trace(
        w,
        h,
        (x) => {
          set(x);
          x.fillText(ch, w / 2, h / 2);
        },
        EM * 0.022,
      ),
    );
    const plate = fix(
      trace(
        w,
        h,
        (x) => {
          set(x);
          x.fillText(ch, w / 2, h / 2);
          x.lineWidth = EM * 0.15;
          x.strokeText(ch, w / 2, h / 2);
        },
        EM * 0.026,
      ),
    );
    const K = LOOKS[look],
      st = K.stone;
    const g = {
      adv,
      gold: solid(face, [[0, -0.02], ...round(0.13, 0.055, 6)], K.face, K.surf),
      stone: solid(
        plate,
        [[-0.02, -0.2], [0, -0.18, 1], [0, -0.02], ...round(0.02, 0.03, 3)],
        (x, y) => {
          const q = 0.82 + 0.3 * clamp01(y + 0.5);
          return [st[0] * q, st[1] * q, st[2] * q];
        },
        [0.88, 0.02, 0, 0.3],
      ),
      snow: snowCap(plate),
      tops: [],
    };
    // Points along the upper edges, for leaves and petals.
    for (const l of plate) for (let i = 0; i < l.length; i += 2) if (l[i].ny > 0.75) g.tops.push([l[i].x, l[i].y]);
    for (const q of [g.gold, g.stone, g.snow]) if (q && q.isBufferGeometry) W.packSoon(q);
    glyphs.set(k, g);
    return g;
  }
  // Snow lying along every upper edge: a soft bolster, thickest where the edge is flat, with a lip hanging over the front.
  function snowCap(loops) {
    const P = [],
      N = [],
      I = [],
      SEG = 12;
    for (const l of loops) {
      const n = l.length;
      let s = l.findIndex((o) => o.ny < 0.35);
      if (s < 0) s = 0;
      for (let i = 0; i < n;) {
        const o = l[(s + i) % n];
        if (o.ny < 0.42) {
          i++;
          continue;
        }
        const run = [];
        while (i < n && l[(s + i) % n].ny >= 0.42) {
          run.push(l[(s + i) % n]);
          i++;
        }
        if (run.length < 5) continue;
        const b0 = P.length / 3,
          row = SEG + 1;
        run.forEach((q, k) => {
          const u = k / (run.length - 1),
            end = Math.pow(Math.sin(u * Math.PI), 0.42),
            bump = W.noise(q.x * 9 + 3, q.y * 9 + 7),
            hh = (0.03 + 0.05 * bump) * end * ss(0.38, 0.85, q.ny) + 0.004,
            lip = 0.03 + 0.055 * Math.pow(W.noise(q.x * 15 + 9, q.y * 5), 2);
          for (let j = 0; j <= SEG; j++) {
            const a = Math.PI * (j / SEG),
              c = Math.cos(a),
              t = Math.sin(a),
              z = -0.085 + c * (0.125 * end + 0.005),
              up = hh * Math.pow(t, 0.7) - (c > 0.6 ? lip * end * ss(0.6, 1, c) : 0);
            P.push(q.x + q.nx * up, q.y + q.ny * up, z);
          }
        });
        for (let k = 0; k < run.length - 1; k++)
          for (let j = 0; j < SEG; j++) {
            const a = b0 + k * row + j,
              b = a + 1,
              c = a + row,
              d = c + 1;
            I.push(a, c, b, b, c, d);
          }
      }
    }
    if (!I.length) return null;
    // Face winding follows the outline's direction, so normals are pointed upwards and out by hand.
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    let up = 0;
    const nn = g.attributes.normal;
    for (let i = 0; i < nn.count; i++) up += nn.getY(i);
    if (up < 0) {
      for (let i = 0; i < I.length; i += 3) {
        const t = I[i];
        I[i] = I[i + 1];
        I[i + 1] = t;
      }
      g.setIndex(I);
      g.computeVertexNormals();
    }
    const n = P.length / 3,
      C = new Float32Array(n * 3),
      S = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      C.set([0.86, 0.91, 1], i * 3);
      S.set([0.75, 0, 0, 0], i * 4);
    }
    g.setAttribute('color', new T.BufferAttribute(C, 3));
    g.setAttribute('aSurf', new T.BufferAttribute(S, 4));
    g.userData.keep = true;
    return g;
  }
  let leafGeo = null;
  const LINE = 1.02; // from one line of a word to the next, in letter heights
  // A word as a group of letters facing +z, size = letter height in units. Each letter carries a spring in userData. A line break
  // (\n) starts a second line.
  function word(str, size, look = 'gold') {
    const g = new T.Group(),
      track = 0.075;
    let x = 0,
      row = [],
      widest = 0;
    const rows = str.split('\n').length,
      endRow = () => {
        for (const l of row) l.position.x -= x / 2;
        widest = Math.max(widest, x);
        x = 0;
        row = [];
      };
    let y = ((rows - 1) * LINE * size) / 2;
    g.userData.letters = [];
    for (const ch of str) {
      if (ch === '\n') {
        endRow();
        y -= LINE * size;
        continue;
      }
      if (ch === ' ') {
        x += size * 0.36;
        continue;
      }
      const q = glyph(ch, look),
        l = new T.Group(),
        body = new T.Group();
      x += ((q.adv + track) * size) / 2;
      l.position.x = x;
      x += ((q.adv + track) * size) / 2;
      body.scale.setScalar(size);
      l.add(body);
      for (const [n, m] of [
        ['stone', kit.letter],
        ['gold', kit.letter],
        ['snow', kit.snow],
      ])
        if (q[n]) {
          const me = new T.Mesh(q[n], m);
          me.castShadow = me.receiveShadow = true;
          me.name = n;
          body.add(me);
        }
      // Petals and leaves, one instanced mesh per letter: spring pink, summer green, autumn copper.
      if (q.tops.length) {
        const n = Math.min(9, q.tops.length),
          im = new T.InstancedMesh(leafGeo, kit.solid, n),
          d = new T.Object3D();
        im.name = 'leaf';
        im.frustumCulled = false;
        im.castShadow = im.receiveShadow = true;
        im.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
        for (let i = 0; i < n; i++) {
          const h = W.hash2(i * 3.7 + g.userData.letters.length, 5.1),
            p = q.tops[Math.floor(h * q.tops.length)];
          d.position.set(p[0] + (W.hash2(i, 2.2) - 0.5) * 0.05, p[1] + 0.012, 0.02 - W.hash2(i, 9.4) * 0.2);
          d.rotation.set(0.75 + (h - 0.5) * 1.1, W.hash2(i, 1.7) * TAU, (h - 0.5) * 1.4);
          d.scale.setScalar(0.085 + 0.06 * W.hash2(i, 6.6));
          d.updateMatrix();
          im.setMatrixAt(i, d.matrix);
        }
        im.userData.tops = 1;
        body.add(im);
      }
      l.userData = { p: { x: 1, v: 0 }, i: g.userData.letters.length, y };
      g.userData.letters.push(l);
      row.push(l);
      g.add(l);
    }
    endRow();
    g.userData.w = widest;
    g.userData.rows = rows;
    return g;
  }
  const LEAVES = [null, [0xff9cc4, 0xffd3e4, 0xf77fb0], [0x5f9a34, 0x86b845, 0x3f7a2c], [0xd8541c, 0xf09a28, 0xa8341a]];
  function dress(g, season) {
    // snow in winter, petals or leaves otherwise
    if (!g || g.userData.season === season) return;
    g.userData.season = season;
    g.traverse((o) => {
      if (o.name === 'snow') o.visible = season === 0;
      if (o.name === 'leaf') {
        o.visible = season !== 0;
        const c = LEAVES[season];
        if (c) {
          for (let i = 0; i < o.count; i++) o.instanceColor.setXYZ(i, ...hex(c[i % 3]));
          o.instanceColor.needsUpdate = true;
        }
      }
    });
  }
  // Letters drop in one after another and settle; phase 'out' sends them up and away.
  function stepWord(g, t, dt, out, drop = 170) {
    for (const l of g.userData.letters) {
      const u = l.userData,
        on = out === undefined ? t > u.i * 0.045 : false;
      if (out === undefined) spring(u.p, on ? 0 : 1, 14, 0.66, dt);
      else if (out > u.i * 0.018) {
        u.p.v += dt * 26;
        u.p.x += u.p.v * dt;
      }
      const p = u.p.x,
        up = out !== undefined;
      l.position.y = u.y + p * (up ? 170 : drop);
      l.rotation.set(
        up ? -p * 1.6 : p * 1.5,
        up ? p * 0.8 * (u.i % 2 ? 1 : -1) : 0,
        up ? 0 : p * 0.25 * (u.i % 2 ? 1 : -1),
      );
      const s = up ? Math.max(0.001, 1 - p * 0.35) : ss(1, 0.75, p);
      l.scale.setScalar(Math.max(0.001, s));
    }
  }

  // ---------- small models ----------
  const starPath = (x, r, k = 0.5, n = 5) => {
    x.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / n,
        q = i % 2 ? r * k : r;
      x.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    x.closePath();
  };
  const heartPath = (x) => {
    x.beginPath();
    x.moveTo(0, 42);
    x.bezierCurveTo(-68, -2, -42, -52, 0, -20);
    x.bezierCurveTo(42, -52, 68, -2, 0, 42);
    x.closePath();
  };
  function parts() {
    const mesh = (g, m, cast = true) => {
        const o = new T.Mesh(g, m);
        o.castShadow = cast;
        o.receiveShadow = cast;
        return o;
      },
      grp = (...a) => {
        const g = new T.Group();
        a.forEach((o) => g.add(o));
        return g;
      };
    const M = W.mat,
      turn = (g, m) => {
        const h = new T.Group();
        h.add(new T.Mesh(g, m));
        const o = W.merge(h, { flat: false });
        o.userData.keep = true;
        return o;
      };
    // Leaf: a small folded blade.
    leafGeo = geo(
      [0, 0, 0, 0.5, 0.18, 0.42, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0.5, 0.18, -0.42],
      [0, 1, 0.4, 0, 1, 0.4, 0, 1, 0.4, 0, 1, -0.4, 0, 1, -0.4, 0, 1, -0.4],
      new Array(18).fill(1),
      Array.from({ length: 6 }, () => [0.7, 0, 0.18, 0]).flat(),
    );
    const G = {};
    const lathe = (p, c, r, m) =>
      turn(
        new T.LatheGeometry(
          p.map(([a, b]) => new T.Vector2(a, b)),
          48,
        ).rotateX(Math.PI / 2),
        M(c, r, m, 0, 0),
      );
    G.coin = () => {
      const st = badge(
          (x) => {
            starPath(x, 40, 0.5);
            x.fill();
          },
          13,
          [[0, 0], ...round(9, 7, 4)],
          flat(0xffc53a),
          [0.2, 0.62, 0.05, 0],
        ),
        b = mesh(st, kit.solid);
      b.position.z = 1.3;
      const f = mesh(st, kit.solid);
      f.position.z = -1.3;
      f.rotation.y = Math.PI;
      return grp(
        mesh(
          lathe(
            [
              [0, -1.3],
              [8.4, -1.3],
              [8.7, -2.1],
              [10.2, -2.1],
              [10.9, -1.4],
              [10.9, 1.4],
              [10.2, 2.1],
              [8.7, 2.1],
              [8.4, 1.3],
              [0, 1.3],
            ],
            0xffb42a,
            0.24,
            0.62,
          ),
          kit.solid,
        ),
        b,
        f,
      );
    };
    G.heart = () => {
      const g = badge(
        (x) => {
          heartPath(x);
          x.fill();
        },
        25,
        [[-9, -17], [-3, -13], [0, -7], [0, 0], ...round(22, 17, 7)],
        (x, y) => [lerp(0.55, 1, clamp01(y / 18 + 0.5)), 0.035, 0.04],
        [0.16, 0.02, 0.12, 0],
      );
      return grp(mesh(g, kit.solid));
    };
    G.flag = () => {
      const pole = turn(new T.CylinderGeometry(0.85, 1, 25, 12), M(0xd9a24a, 0.35, 0.5, 0, 0)),
        ball = turn(new T.SphereGeometry(1.9, 18, 12), M(0xffc53a, 0.22, 0.62, 0, 0)),
        P = [],
        N = [],
        C = [],
        S = [],
        n = 14,
        c0 = hex(0xffb52e),
        c1 = hex(0xe8501e);
      const pt = (i, t) => {
        const u = i / n,
          x = -7 + u * 17,
          h = 6.2 - u * 1.4;
        return [x, 5 + (t ? h : -h) * (i === n ? 0.92 : 1), 0];
      };
      for (let i = 0; i < n; i++)
        for (const f of [
          [pt(i, 0), pt(i + 1, 0), pt(i + 1, 1)],
          [pt(i, 0), pt(i + 1, 1), pt(i, 1)],
        ])
          for (const p of f) {
            P.push(...p);
            N.push(0, 0, 1);
            const mid = Math.abs(p[1] - 5) < 7 && (i === 4 || i === 5 || i === 8 || i === 9);
            C.push(...(mid ? c0 : c1));
            S.push(0.7, 0, 0.05, 0);
          }
      const cl = mesh(geo(P, N, C, S), kit.cloth),
        p = mesh(pole, kit.solid),
        b = mesh(ball, kit.solid);
      p.position.set(-7.6, -0.5, 0);
      b.position.set(-7.6, 12.6, 0);
      cl.position.y = -0.4;
      return grp(p, b, cl);
    };
    // A cut star: ten facets rising to a peak over a bevelled rim; the socket is the same star hollowed out.
    G.star = (on) => {
      const P = [],
        N = [],
        C = [],
        S = [],
        pt = (i, r, z) => {
          const a = Math.PI / 2 + (i * Math.PI) / 5,
            q = (i % 2 ? 25 : 45) * r;
          return new T.Vector3(Math.cos(a) * q, Math.sin(a) * q, z);
        },
        top = new T.Vector3(0, 0, on ? 21 : -4);
      const f = (a, b, c, dark = 1) => {
        const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        for (const p of [a, b, c]) {
          P.push(p.x, p.y, p.z);
          N.push(n.x, n.y, n.z);
          const t = clamp01(p.y / 90 + 0.5);
          C.push(...(on ? [1, lerp(0.32, 0.6, t), lerp(0.015, 0.1, t)] : [0.075, 0.055, 0.04]).map((v) => v * dark));
          S.push(...(on ? [0.2, 0.62, 0.05, 0] : [0.7, 0.3, 0, 0]));
        }
      };
      const rim = on
        ? [
            [0.94, -9],
            [1, -6],
            [1, 1],
            [0.92, 5],
          ]
        : [
            [0.96, -9],
            [1.02, -6],
            [1.02, 3],
            [0.96, 5],
            [0.86, 2],
          ];
      for (let i = 0; i < 10; i++) {
        for (let k = 0; k < rim.length - 1; k++) {
          const a = pt(i, ...rim[k]),
            b = pt(i + 1, ...rim[k]),
            c = pt(i + 1, ...rim[k + 1]),
            d = pt(i, ...rim[k + 1]);
          f(a, b, c);
          f(a, c, d);
        }
        const e = rim[rim.length - 1];
        f(pt(i, ...e), pt(i + 1, ...e), top, on ? 1 : 0.6);
      }
      return mesh(geo(P, N, C, S), kit.solid);
    };
    G.rock = () => {
      const g = new T.IcosahedronGeometry(11, 5),
        p = g.attributes.position,
        v = new T.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const n = v.clone().normalize(),
          k =
            1 +
            0.3 * (W.noise(n.x * 2.1 + 5 + n.z, n.y * 2.1 + 9) - 0.5) +
            0.18 * (W.noise(n.y * 4.3 + 11, n.z * 4.3 + n.x * 2 + 4) - 0.5);
        v.copy(n).multiplyScalar(11 * k);
        p.setXYZ(i, v.x, v.y, v.z);
      }
      g.computeVertexNormals();
      return mesh(turn(g, M(0x6b4a3c, 0.85, 0.05, 0, 0)), kit.rock);
    };
    G.tail = () => {
      const o = mesh(new T.PlaneGeometry(30, 46), kit.tail, false);
      o.geometry.translate(0, 20, 0);
      o.renderOrder = 4;
      return o;
    };
    // A frost crystal: one tall prism in a crown of smaller ones, facets coloured by hash.
    G.crystal = () => {
      const P = [],
        N = [],
        C = [],
        S = [],
        v = (a) => new T.Vector3(...a);
      let id = 0;
      const gem = (r, h, q, off) => {
        const n = 6,
          pr = [
            [0, -h * 0.55],
            [r * 0.8, -h * 0.28],
            [r, h * 0.2],
            [0, h * 0.62],
          ],
          e = new T.Vector3(),
          at = (i, s) => {
            const a = ((s + 0.5) / n) * TAU;
            return e
              .set(pr[i][0] * Math.cos(a), pr[i][1], pr[i][0] * Math.sin(a))
              .applyQuaternion(q)
              .add(off)
              .toArray();
          };
        for (let i = 0; i < 3; i++)
          for (let s = 0; s < n; s++) {
            const f = [at(i, s), at(i + 1, s), at(i + 1, s + 1), at(i, s + 1)],
              tone = W.hash2(id++, 3.7),
              t2 =
                i === 0
                  ? [[0, 1, 2]]
                  : i === 2
                    ? [[0, 1, 3]]
                    : [
                        [0, 1, 2],
                        [0, 2, 3],
                      ];
            for (const t of t2) {
              const [a, b, c] = t.map((k) => v(f[k])),
                nn = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
              for (const p of [a, b, c]) {
                P.push(p.x, p.y, p.z);
                N.push(nn.x, nn.y, nn.z);
                C.push(tone, W.hash2(id, 8.1), tone);
                S.push(0.1, 0, 0, 0);
              }
            }
          }
      };
      gem(5, 30, new T.Quaternion(), new T.Vector3());
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU,
          d = new T.Vector3(Math.cos(a), i % 2 ? 0.55 : -0.35, Math.sin(a)).normalize();
        gem(
          2.7,
          i % 2 ? 17 : 14,
          new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d),
          d.clone().multiplyScalar(7.4),
        );
      }
      return mesh(geo(P, N, C, S), kit.ice);
    };
    // The snare: an open blossom on a ring of leaves. The dawn: a brass lantern with a lit glass.
    G.bloom = () => {
      const g = grp(),
        f = part ? part('season', 1).clone() : F[1]();
      f.scale.setScalar(0.2);
      f.position.z = 2;
      g.add(f);
      const lf = badge(
        (x) => {
          x.beginPath();
          x.moveTo(0, 46);
          x.bezierCurveTo(-30, 16, -22, -26, 0, -46);
          x.bezierCurveTo(22, -26, 30, 16, 0, 46);
          x.fill();
        },
        17,
        [[0, -4], ...round(5, 6, 4)],
        (x, y) => {
          const t = clamp01(y / 16 + 0.5);
          return [lerp(0.06, 0.3, t), lerp(0.3, 0.72, t), 0.05];
        },
        [0.5, 0, 0.1, 0],
      );
      for (let i = 0; i < 6; i++) {
        const m = mesh(lf, kit.solid),
          h = grp(m);
        m.position.y = 11.5;
        h.rotation.z = ((i + 0.5) / 6) * TAU;
        h.position.z = -2;
        g.add(h);
      }
      return g;
    };
    G.lantern = () => {
      const up = (p, c, r, m, e) =>
          mesh(
            turn(
              new T.LatheGeometry(
                p.map(([a, b]) => new T.Vector2(a, b)),
                6,
              ),
              M(c, r, m, e || 0, 0),
            ),
            kit.solid,
          ),
        rim = mesh(turn(new T.TorusGeometry(4, 0.9, 10, 28, Math.PI), M(0xffb42a, 0.26, 0.6, 0, 0)), kit.solid),
        g = grp(
          up(
            [
              [0, -13.5],
              [8, -13.5],
              [8.6, -11.5],
              [7, -9.6],
              [0, -9.6],
            ],
            0xffb42a,
            0.26,
            0.6,
          ),
          up(
            [
              [0, 9],
              [8.6, 9],
              [7.8, 10.8],
              [3.4, 14],
              [0, 14.4],
            ],
            0xffb42a,
            0.26,
            0.6,
          ),
          up(
            [
              [0, -9.4],
              [5.4, -9.4],
              [6.8, 0],
              [5.6, 9],
              [0, 9],
            ],
            0xffd58a,
            0.3,
            0,
            1.7,
          ),
          rim,
        );
      rim.position.y = 14;
      for (let i = 0; i < 6; i++) {
        const b = mesh(turn(new T.CylinderGeometry(0.6, 0.6, 18.6, 6), M(0xb8792a, 0.3, 0.55, 0, 0)), kit.solid),
          a = (i / 6) * TAU;
        b.position.set(Math.sin(a) * 7, -0.2, Math.cos(a) * 7);
        g.add(b);
      }
      return g;
    };
    G.hoop = () => mesh(new T.TorusGeometry(25.4, 2.5, 20, 96), kit.ring, false);
    G.disc = () => {
      const o = mesh(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), kit.base, false);
      o.renderOrder = -1;
      return o;
    };
    // Season emblems.
    const stroke = (x, w) => {
        x.lineWidth = w;
      },
      F = {
        0: () =>
          mesh(
            badge(
              (x) => {
                stroke(x, 7);
                for (let i = 0; i < 6; i++) {
                  x.save();
                  x.rotate((i * Math.PI) / 3);
                  x.beginPath();
                  x.moveTo(0, 0);
                  x.lineTo(0, -43);
                  x.moveTo(-13, -38);
                  x.lineTo(0, -25);
                  x.lineTo(13, -38);
                  x.stroke();
                  x.restore();
                }
              },
              100,
              [[0, -5], ...round(5, 3, 4)],
              (x, y) => [0.45 + 0.2 * clamp01(y / 80 + 0.5), 0.8, 1],
              [0.12, 0.05, 0.22, 0],
            ),
            kit.solid,
          ),
        1: () => {
          const g = grp();
          for (let i = 0; i < 5; i++) {
            const p = mesh(
                badge(
                  (x) => {
                    x.beginPath();
                    x.moveTo(0, 40);
                    x.bezierCurveTo(-34, 14, -30, -34, -8, -40);
                    x.lineTo(0, -32);
                    x.lineTo(8, -40);
                    x.bezierCurveTo(30, -34, 34, 14, 0, 40);
                    x.fill();
                  },
                  54,
                  [[0, -5], ...round(9, 8, 5)],
                  (x, y) => {
                    const t = clamp01(y / 44 + 0.45);
                    return [1, lerp(0.12, 0.55, t), lerp(0.3, 0.72, t)];
                  },
                  [0.5, 0, 0.12, 0],
                ),
                kit.solid,
              ),
              h = grp(p);
            p.position.y = 27;
            p.rotation.x = 0.34;
            h.rotation.z = (i / 5) * TAU;
            g.add(h);
          }
          const c = mesh(turn(new T.SphereGeometry(8.5, 24, 16), M(0xffc53a, 0.5, 0, 0.2, 0)), kit.solid);
          c.position.z = 6;
          g.add(c);
          return g;
        },
        2: () =>
          grp(
            mesh(turn(new T.SphereGeometry(24, 40, 28).scale(1, 1, 0.6), M(0xffa51e, 0.3, 0.35, 0.35, 0)), kit.solid),
            mesh(
              badge(
                (x) => {
                  starPath(x, 46, 0.62, 12);
                  x.fill();
                },
                108,
                [[0, -4], ...round(4, 4, 4)],
                flat(0xff7c12),
                [0.35, 0.4, 0.25, 0],
              ),
              kit.solid,
            ),
          ),
        3: () =>
          mesh(
            badge(
              (x) => {
                x.beginPath();
                const p = [
                  [0, -46],
                  [9, -28],
                  [22, -34],
                  [19, -14],
                  [42, -14],
                  [30, 2],
                  [36, 12],
                  [12, 16],
                  [4, 22],
                  [5, 46],
                  [-5, 46],
                  [-4, 22],
                ];
                p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
                for (const [a, b] of [
                  [-12, 16],
                  [-36, 12],
                  [-30, 2],
                  [-42, -14],
                  [-19, -14],
                  [-22, -34],
                  [-9, -28],
                ])
                  x.lineTo(a, b);
                x.closePath();
                x.fill();
                x.lineWidth = 4;
                x.stroke();
              },
              100,
              [[0, -4], ...round(5, 4, 4)],
              (x, y) => {
                const t = clamp01(y / 90 + 0.5);
                return [lerp(0.7, 1, t), lerp(0.09, 0.42, t), 0.03];
              },
              [0.5, 0.1, 0.1, 0],
            ),
            kit.solid,
          ),
      };
    const have = {};
    return (n, a) => {
      const k = n + (a === undefined ? '' : a);
      return have[k] || (have[k] = n === 'season' ? F[a]() : G[n](a));
    };
  }
  let part = null;

  // ---------- towers and foes borrowed from the world modules ----------
  // Runs a world module for one stand-in and hands its meshes to the stage. restore() puts the real game back.
  const borrowed = new Set();
  const mod = (n) => W.modules.find((m) => m.name === n && !m.dead);
  function borrowTower(t, dt, time) {
    const m = mod('towers'),
      root = W.scene.getObjectByName('towers');
    if (!m || !root) return null;
    borrowed.add('towers');
    t.clock += dt * 1000;
    t.recoil = Math.max(0, t.recoil - (dt * 1000) / 180);
    if (t.cool > 0) t.cool = Math.max(0, t.cool - dt * 1000);
    else if (t.fires) {
      t.cool = t.eff.cooldown * 1.5;
      t.recoil = 1;
    }
    const look = towerLook;
    towerLook = '3d'; // models show here whatever look the map uses
    try {
      m.frame(W, { towers: [t], gameTime: t.clock }, time, dt);
    } finally {
      towerLook = look;
    }
    root.traverse(soft);
    return root;
  }
  // Additive halos must not write alpha, or they would come out as opaque squares. On the map this changes nothing.
  const soft = (o) => {
    const m = o.material;
    if (m && m.blending === T.AdditiveBlending) {
      m.blending = T.CustomBlending;
      m.blendSrc = T.SrcAlphaFactor;
      m.blendDst = T.OneFactor;
      m.blendSrcAlpha = T.ZeroFactor;
      m.blendDstAlpha = T.OneFactor;
    }
  };
  const mkTower = (type) => ({
    key: type,
    def: TOWERS[type],
    nodes: [],
    eff: computeStats(TOWERS[type], []),
    x: 11,
    y: 8,
    aim: 0.7,
    recoil: 0,
    cool: 0,
    born: -1e6,
    merge: null,
    clock: 5000,
    fires: false,
  });
  let foe = null;
  function borrowFoe(type, dt, time, yaw, game, boss) {
    const m = mod('enemies');
    if (!m) return null;
    borrowed.add('enemies');
    if (!ENEMIES[type]) {
      boss = boss || type;
      type = 'boss';
    } // a boss id: his own body
    if (!foe || foe.type !== type || foe.bid !== boss)
      foe = {
        type,
        bid: boss,
        boss: boss ? { id: boss, name: '' } : null,
        def: ENEMIES[type],
        under: false,
        veiled: 0,
        affix: '',
        lane: 0,
        burns: [],
        phase: 1.3,
        travel: 2,
        x: 11,
        y: 8,
        face: 1,
        hp: 1,
        maxHp: 1,
        shield: 0,
        shieldMax: 0,
        slowUntil: 0,
        stunUntil: 0,
      };
    foe.travel += dt * foe.def.speed * 1.1;
    if (foe.w3) foe.w3.yaw = yaw;
    const flags = W.scene.children.map((o) => [o, o.visible]);
    for (const f of flags) f[0].visible = false;
    m.frame(
      W,
      {
        enemies: [foe],
        dying: [],
        path: {
          points: [
            { x: 11, y: 8 },
            { x: 11, y: 9 },
          ],
          lens: [0, 1],
          total: 1,
        },
        towers: [],
        posAt: game.posAt,
        posInto: game.posInto,
        laneOf: game.laneOf,
        listen() {},
        gameTime: game.gameTime || 0,
      },
      time,
      0,
    );
    const out = W.scene.children.filter((o) => o.visible);
    for (const [o, v] of flags) if (!out.includes(o)) o.visible = v;
    out.forEach((o) => o.traverse(soft));
    return out;
  }
  function restore(game, time) {
    W.again = true; // their second time in this picture: nothing is built ahead in it
    const root = W.scene.getObjectByName('towers');
    if (borrowed.has('towers')) {
      root.position.set(0, 0, 0);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.updateMatrixWorld(true);
      mod('towers').frame(W, game, time, 0);
    }
    if (borrowed.has('enemies')) mod('enemies').frame(W, game, time, 0);
    W.again = false;
    borrowed.clear();
  }

  // ---------- painters: fill the stage for one cell, then return { at, zoom } ----------
  // zoom = world units per logical px. at = the world point in the middle of the cell.
  const V = {};
  const HEIGHT = { archer: 74, cannon: 62, frost: 76, fire: 84, lightning: 74 }; // used until towers.js is ready
  const heightOf = (key, nodes) => (W.towerHeight && W.towerHeight(key, nodes)) || HEIGHT[key] || 74;
  function towerCell(c, dt, time, zoom, lift, hot, turnRate) {
    const t = c.tower;
    c.yaw = (c.yaw === undefined ? 0.35 : c.yaw) + dt * turnRate + (c.kick = damp(c.kick || 0, 0, 5, dt)) * dt;
    const root = borrowTower(t, dt, time);
    if (!root) return null;
    const f = W.pos(t.x, t.y, 0, V.f); // the foot of the stand-in: everything turns round it
    V.q.setFromAxisAngle(V.right, c.tiltX || 0).multiply(V.q2.setFromAxisAngle(V.up, c.tiltY || 0));
    V.q.multiply(V.q2.setFromAxisAngle(V.y, c.yaw));
    const s = c.squash ? c.squash.x : 1;
    root.scale.set(2 - s, s, 2 - s);
    root.quaternion.copy(V.q);
    root.position.copy(f).sub(V.a.copy(f).multiply(root.scale).applyQuaternion(V.q));
    root.updateMatrixWorld(true);
    stage.add2(root);
    if (hot > 0.01) {
      const d = part('disc');
      d.position.copy(f);
      d.position.y += 0.5;
      d.scale.setScalar(c.paint === 'side' ? 30 : 27);
      kitOn.value = hot;
      kitCol.value.set(c.glow || TOWERS[t.key].color);
      if (!c.glow) kitCol.value.lerp(V.gold, 0.35);
      stage.add2(d);
    }
    return { at: V.a.copy(f).addScaledVector(V.up, lift), zoom };
  }
  const face = (g, rx, ry, rz = 0) => {
    g.quaternion.copy(cam.quaternion).multiply(V.q.setFromEuler(V.e.set(rx, ry, rz, 'YXZ')));
    g.position.set(0, 0, 0);
  };
  const PAINT = {
    card(c, dt, time) {
      const hov = (c.hov = damp(c.hov || 0, c.hover ? 1 : 0, 12, dt)),
        sel = (c.sel = damp(c.sel || 0, c.selected ? 1 : 0, 9, dt)),
        t = c.tower;
      t.fires = c.selected || c.hover;
      c.tiltY = damp(c.tiltY || 0, c.hover ? c.px * 0.5 : 0, 10, dt);
      c.tiltX = damp(c.tiltX || 0, c.hover ? c.py * 0.32 : 0, 10, dt);
      const h = heightOf(t.key, t.nodes);
      return towerCell(
        c,
        dt,
        time,
        Math.max(h, 76) / 62 / (1 + 0.13 * hov + 0.07 * sel),
        h * 0.43,
        Math.max(sel, hov * 0.35),
        0.35 + 0.5 * hov,
      );
    },
    side(c, dt, time) {
      let t = c.tower;
      const want = c.want;
      if (!want) return null;
      // The towers module keeps its state per tower object, so another model needs another object.
      const swap = () => {
        const o = t;
        t = c.tower = Object.assign(mkTower(want.key), {
          clock: o.clock,
          aim: o.aim,
          cool: o.cool,
          nodes: want.nodes.slice(),
          merge: want.merge || null,
          fused: want.fused || null,
          rank: want.rank || 0,
        });
        t.eff = computeStats(t.def, t.nodes);
        c.key = key;
      };
      c.squash = c.squash || { x: 1, v: 0 };
      const key = want.key + want.nodes.join() + (want.merge ? '+' + want.merge.key : '');
      if (key !== c.key) {
        // squeeze, swap at the bottom of the squeeze, spring back with a turn
        if (!c.key || t.key !== want.key) {
          swap();
          c.squash.x = 0.6;
        } else {
          c.swap = (c.swap || 0) + dt;
          c.squash.x = 1 - 0.5 * clamp01(c.swap / 0.09);
          if (c.swap > 0.09) {
            c.swap = 0;
            swap();
            c.kick = 16;
            c.squash.v = 3;
            c.flash = 1;
          }
        }
      }
      if (!c.swap) spring(c.squash, 1, 17, 0.42, dt);
      c.flash = damp(c.flash || 0, 0, 3.2, dt);
      c.prev = damp(c.prev || 0, want.preview ? 1 : 0, 9, dt);
      t.fires = true;
      c.glow = want.preview ? 0x9dff70 : 0;
      const h = heightOf(t.key, t.nodes);
      c.z = damp(c.z || h / 80, h / 80, 7, dt);
      return towerCell(c, dt, time, c.z, h * 0.44, 0.45 + 0.6 * c.prev + 1.2 * c.flash, 0.5);
    },
    coin(c, dt, time) {
      const g = part('coin');
      c.spin = damp(c.spin || 0, 0, 2.6, dt);
      c.a = (c.a || 0) + dt * (0.9 + c.spin);
      c.hop = damp(c.hop || 0, 0, 7, dt);
      face(g, 0.12, Math.sin(c.a) * 0.6 + (c.turns = (c.turns || 0) + dt * c.spin), 0.08);
      g.scale.setScalar(1 + 0.22 * c.hop);
      stage.add2(g);
      return { at: V.o, zoom: 1.02 };
    },
    heart(c, dt, time) {
      const g = part('heart');
      c.hit = damp(c.hit || 0, 0, 4, dt);
      const low = c.low ? 1 : 0,
        r = low ? 1.35 : 0.8,
        b = Math.pow(Math.max(0, Math.sin(time * Math.PI * r * 1.6)), 8) * (0.06 + 0.1 * low);
      face(g, 0.1, Math.sin(time * 0.9) * 0.45 + c.hit * Math.sin(time * 26) * 0.5, 0);
      const s = 1 + b + 0.25 * c.hit;
      g.scale.set(s, s * (1 - 0.25 * c.hit * Math.abs(Math.sin(time * 18))), s);
      stage.add2(g);
      return { at: V.o, zoom: 1.02 };
    },
    flag(c, dt, time) {
      const g = part('flag');
      c.wave = damp(c.wave || 0, 0, 1.3, dt);
      kitGust.value = 0.35 + 1.5 * c.wave;
      face(g, 0.08, 0.35 + Math.sin(time * 0.6) * 0.2, 0.06 * Math.sin(time * 1.1) + 0.3 * c.wave * Math.sin(time * 9));
      stage.add2(g);
      return { at: V.o, zoom: 1.05 };
    },
    dial(c, dt, time) {
      const fire = c.name === 'meteor',
        ready = c.fill >= 0.999,
        g = part({ meteor: 'rock', nova: 'crystal', bloom: 'bloom', dawn: 'lantern' }[c.name]),
        h = part('hoop');
      c.heat = damp(c.heat === undefined ? 1 : c.heat, ready ? 1 : 0.12, 5, dt);
      c.arm = damp(c.arm || 0, c.armed ? 1 : 0, 9, dt);
      c.pop = c.pop || { x: 1, v: 0 };
      if (ready && !c.was) c.pop.v = 9;
      c.was = ready;
      spring(c.pop, 1, 16, 0.35, dt);
      c.shown = c.fill < (c.shown || 0) - 0.2 ? c.fill : damp(c.shown === undefined ? c.fill : c.shown, c.fill, 14, dt);
      if (ready && c.shown > 0.985) c.shown = 1;
      c.a = (c.a || 0) + dt * (0.5 + 1.4 * c.heat + 3 * c.arm + (c.hover ? 1.2 : 0));
      const s = c.pop.x * (1 + 0.1 * c.arm + (c.hover ? 0.05 : 0));
      kitHot.value = c.heat * (1 + 0.5 * c.arm);
      kitCold.value = c.heat * (1 + 0.5 * c.arm);
      kitFill.value = c.shown;
      kitMode.value = { meteor: 0, nova: 1, bloom: 2, dawn: 3 }[c.name];
      kitArm.value = c.arm;
      if (fire) {
        face(g, c.a * 0.7, c.a * 0.9);
        g.position.copy(V.o).addScaledVector(V.right, -2.6).addScaledVector(V.up, -3);
        g.scale.setScalar(1.12 * s);
        const t = part('tail');
        face(t, 0, 0, -0.78);
        t.position.copy(g.position).addScaledVector(V.back, 4);
        t.scale.set(s, s * (0.66 + 0.34 * c.heat), s);
        stage.add2(t);
      } else if (c.name === 'bloom') {
        face(g, 0.25 * Math.sin(time * 0.7), 0.3 * Math.sin(time * 0.9), c.a * 0.35);
        g.scale.setScalar((0.86 + 0.2 * c.heat) * s);
      } else if (c.name === 'dawn') {
        face(g, 0.12, c.a * 0.5, 0.14 * Math.sin(time * 1.4));
        g.position.addScaledVector(V.up, -1);
        g.scale.setScalar(0.98 * s);
      } else {
        face(g, 0.32 + 0.12 * Math.sin(time * 0.8), c.a * 0.8, 0.1);
        g.scale.setScalar(1.12 * s);
      }
      face(h, 0, 0);
      h.position.addScaledVector(V.back, 3);
      stage.add2(g);
      stage.add2(h);
      return { at: V.o, zoom: 1 };
    },
    foe(c, dt, time, game) {
      const a = (c.t = (c.t || 0) + dt),
        list = borrowFoe(
          c.type || 'boss',
          dt,
          time,
          -Math.PI / 4 - 0.35 + (c.once ? 0 : 0.55 * Math.sin(a * 0.9)),
          game,
          c.boss,
        );
      if (!list) return null;
      const tall = c.type === 'boss' || !ENEMIES[c.type] ? 70 : ENEMY_SPRITE_H[c.type] || 44; // every foe fills its picture alike
      list.forEach((o) => stage.add2(o));
      const f = W.pos(11, 8, 0, V.f);
      return { at: V.a.copy(f).addScaledVector(V.up, tall * 0.457), zoom: (tall * 1.2) / c.h };
    },
    stars(c, dt) {
      c.t = (c.t || 0) + dt;
      c.sp = c.sp || [0, 1, 2].map(() => ({ x: 0, v: 0, a: 0 }));
      for (let i = 0; i < 3; i++) {
        const on = c.won && i < c.n,
          sock = c.sock || (c.sock = [0, 1, 2].map(() => part('star', 0).clone())),
          gold = c.gold || (c.gold = [0, 1, 2].map(() => part('star', 1).clone())),
          big = i === 1 ? 0.92 : 0.72,
          x = (i - 1) * 96,
          y = i === 1 ? 8 : -4,
          rz = (1 - i) * 0.16,
          s = c.sp[i];
        const place = (g, ry, k, up) => {
          face(g, 0.06, ry, rz);
          g.position
            .copy(V.o)
            .addScaledVector(V.right, x)
            .addScaledVector(V.up, y + up);
          g.scale.setScalar(k);
          stage.add2(g);
        };
        place(sock[i], 0, big, 0);
        if (on && c.t > 0.55 + i * 0.28) {
          spring(s, 1, 14, 0.45, dt);
          s.a += dt;
          place(
            gold[i],
            (1 - Math.min(1, s.a / 0.9)) ** 3 * 9 + Math.sin(s.a * 0.9 + i) * 0.22,
            big * Math.max(0.01, s.x) * 1.03,
            (1 - s.x) * 60,
          );
          gold[i].position.addScaledVector(V.back, 9);
        }
      }
      return { at: V.o, zoom: 1 };
    },
    // A line of 3D letters: the title, wave and season names, victory and defeat. text, size, look, out.
    word(c, dt, time, game) {
      if (!c.text) return null;
      if (c.built !== c.text + c.look) {
        c.built = c.text + c.look;
        c.group = word(c.text, c.size, c.look);
        c.k = Math.min(
          1,
          (c.w * (c.fit || 1) - 40) / (c.group.userData.w + (c.emblem !== undefined && c.emblem !== null ? 110 : 0)),
          c.group.userData.rows > 1 ? 0.8 : 1, // both lines fit into the picture
        );
        c.t = 0;
        c.out = undefined;
        if (c.still) {
          c.t = 9;
          for (const l of c.group.userData.letters) l.userData.p.x = 0;
        }
      }
      const g = c.group;
      dress(g, c.dry ? 9 : W.season);
      c.t += Math.min(dt, 0.05);
      if (c.out !== undefined) c.out += dt;
      stepWord(g, c.t - (c.delay || 0), Math.min(dt, 0.05), c.out, c.drop);
      c.tx = damp(c.tx || 0, c.ptx || 0, 4, dt);
      c.ty = damp(c.ty || 0, c.pty || 0, 4, dt);
      face(g, -0.13 + c.ty * 0.1 + Math.sin(time * 0.5) * 0.012, c.tx * 0.13 + Math.sin(time * 0.37) * 0.02);
      g.scale.setScalar(c.k);
      g.position.addScaledVector(V.up, Math.sin(time * 0.8) * (c.float || 0));
      const span = c.group.userData.w * c.k;
      uAxis.value.copy(V.right);
      const cyc = (time - (c.t0 || (c.t0 = time - 1.6))) % (c.period || 6.5);
      uSweep.value = -span * 0.6 + cyc * 420;
      uHeat.value = c.look === 'iron' ? 1 : 0;
      if (c.emblem !== undefined && c.emblem !== null) {
        const e = part('season', c.emblem),
          s = c.es || (c.es = { x: 0, v: 0 });
        if (c.t < 0.05) {
          s.x = 0;
          s.v = 0;
        }
        spring(s, c.out === undefined ? 1 : 0, 11, 0.5, dt);
        face(e, 0.1, (1 - s.x) * 4 + Math.sin(time * 0.9) * 0.4, Math.sin(time * 0.6) * 0.1);
        e.scale.setScalar(Math.max(0.01, s.x) * 0.82);
        e.position.addScaledVector(V.right, -span / 2 - 6);
        g.position.addScaledVector(V.right, 50);
        stage.add2(e);
      }
      stage.add2(g);
      return { at: V.o, zoom: 1, persp: true, snow: c.dry ? 0 : W.season === 0 ? 1 : 0, wide: c.w };
    },
  };

  // ---------- layout ----------
  const CARD_W = 104,
    CARD_H = 104;
  // Toolbar towers: drawn about as large as they are shown (hud.js shows them at 0.93), so there is time to draw them often.
  const cardFine = () => Math.min(1, (PX * 0.93 * (PX < 2 ? 1.25 : 1)) / U3.res);
  function specs(kind) {
    const list = [],
      add = (name, paint, w, h, every, o = {}) =>
        list.push(Object.assign({ name, paint, w, h, every, on: true, ready: false, wait: 0, acc: 0 }, o));
    for (const f of U3.more) f(kind, add); // [ov/shell] cells of other files
    if (kind === 'menu') {
      add('title', 'word', Math.min(1180, LW - 8), 236, 1, {
        size: 118,
        fit: UPRIGHT ? 1.05 : 0.84,
        look: 'gold',
        float: 2.2,
        delay: 0.15,
      });
      return list;
    }
    add('word', 'word', 660, 150, 1, { on: false, direct: true, size: 74, look: 'gold', period: 3 });
    add('stars', 'stars', 320, 120, 1, { on: false });
    add('foe', 'foe', 200, 200, 1, { on: false, direct: true, type: 'boss' });
    add('side', 'side', 150, 176, 1, { on: false, tower: mkTower('archer') });
    add('show', 'side', 150, 176, 1, { on: false, tower: mkTower('archer') }); // the tower card over the dock (hud.js)
    // One still portrait of every foe, taken the first time the HUD asks for it (foeFace in wave_ui.js sets on).
    for (const t in ENEMIES) add('foe_' + t, 'foe', 60, 60, 1, { on: false, once: true, type: t });
    TOWER_ORDER.forEach((t) =>
      add('card_' + t, 'card', CARD_W, CARD_H, 2, { tower: mkTower(t), px: 0, py: 0, fine: cardFine }),
    );
    add('meteor', 'dial', 84, 84, 2, { fill: 1 });
    add('nova', 'dial', 84, 84, 2, { fill: 1 });
    add('bloom', 'dial', 84, 84, 2, { on: false, fill: 1 });
    add('dawn', 'dial', 84, 84, 2, { on: false, fill: 1 });
    add('coin', 'coin', 36, 36, 2);
    add('heart', 'heart', 36, 36, 2);
    add('flag', 'flag', 36, 36, 2);
    return list;
  }
  U3.begin = (scene, kind) => {
    if (!W.on || U3.dead || typeof document === 'undefined') return false;
    const list = specs(kind),
      side = UPRIGHT ? Math.max(window.innerWidth, window.innerHeight) : window.innerWidth, // as sharp upright as sideways
      winW = side * Math.max(2, window.devicePixelRatio || 1),
      AW = Math.max(...list.map((c) => c.w), kind === 'menu' ? 0 : 1024);
    // Drawn larger than shown, to smooth the edges. A tablet has little memory and its pixels are fine enough: a little larger will do.
    const over = W.handheld ? 1.2 : kind === 'menu' ? 1.5 : 2;
    U3.res = Math.min(3, Math.max(1.5, PX * over), winW / AW, 4096 / AW);
    U3.scene = scene;
    U3.kind = kind;
    U3.cells = {};
    U3.live = false;
    let x = 0,
      y = 0,
      row = 0;
    const pad = 2;
    for (const c of [...list].sort((a, b) => b.h - a.h)) {
      if (x + c.w > AW) {
        x = 0;
        y += row + pad;
        row = 0;
      }
      c.x = x;
      c.y = y;
      x += c.w + pad;
      row = Math.max(row, c.h);
      U3.cells[c.name] = c;
    }
    size = { w: AW, h: y + row };
    const r = U3.res;
    const cv = document.createElement('canvas'),
      w = (sheet.w = Math.ceil(AW * r)),
      h = (sheet.h = Math.ceil(size.h * r));
    cv.width = cv.height = 1;
    if (scene.textures.exists('ui3d')) scene.textures.remove('ui3d');
    // Only the graphics card holds the pictures. A canvas of this size, and the copy Phaser takes of one, were 36 MB for nothing.
    tex = scene.textures.create('ui3d', cv, w, h);
    const to = tex.source[0].glTexture;
    if (to && to.update) {
      const clamp = scene.sys.renderer.gl.CLAMP_TO_EDGE; // this size cannot repeat
      to.update(null, w, h, false, clamp, clamp, to.minFilter, to.magFilter, to.format);
    }
    for (const c of list) {
      c.res = r * (c.fine ? c.fine() : 1); // pixels per logical px in this cell
      c.X = Math.round(c.x * r);
      c.Y = Math.round(c.y * r);
      c.W = Math.floor(c.w * c.res);
      c.H = Math.floor(c.h * c.res);
      tex.add(c.name, 0, c.X, c.Y, c.W, c.H);
    }
    U3.fresh = true;
    return true;
  };
  U3.image = (scene, name, x, y) => {
    const c = U3.cells[name];
    if (!c) return null;
    if (c.paint === 'dial') c.on = true;
    const im = scene.add
      .image(x, y, 'ui3d', name)
      .setScale(1 / c.res)
      .setAlpha(0);
    c.img = im;
    return im;
  };
  // Runs fn once the cell shows its first real frame (at once if it already does).
  U3.when = (name, fn) => {
    const c = U3.cells[name];
    if (!c) return;
    if (c.ready) fn();
    else (c.then = c.then || []).push(fn);
  };

  // ---------- rendering ----------
  function setup() {
    stage = new T.Scene();
    stage.environment = W.scene.environment;
    stage.environmentIntensity = 0.75;
    const kids = [];
    stage.add2 = (o) => kids.push(o);
    stage.kids = kids;
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 2400);
    pcam = new T.PerspectiveCamera(15, 1, 10, 9000);
    cam.position.set(...DIR);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    Object.assign(V, {
      o: new T.Vector3(),
      a: new T.Vector3(),
      f: new T.Vector3(),
      q: new T.Quaternion(),
      q2: new T.Quaternion(),
      e: new T.Euler(),
      y: new T.Vector3(0, 1, 0),
      right: new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion),
      up: new T.Vector3(0, 1, 0).applyQuaternion(cam.quaternion),
      back: new T.Vector3(0, 0, 1).applyQuaternion(cam.quaternion),
      gold: new T.Color(0xffc03a),
    });
    // The same set of lights as the world has, so the shaders it compiled are used again.
    lights = [];
    W.scene.traverse((o) => {
      if (!o.isLight) return;
      const l = o.isHemisphereLight
        ? new T.HemisphereLight(0xb9c4f4, 0x8a7060, 1.35)
        : o.isDirectionalLight
          ? new T.DirectionalLight(o.castShadow ? 0xffdcb0 : 0xcfe0ff, o.castShadow ? 3.7 : 1.1)
          : new T.PointLight(0xffffff, 0, 190, 1.6);
      if (l.isHemisphereLight) hemi = l;
      if (o.castShadow) {
        sun = l;
        l.castShadow = true;
        l.shadow.mapSize.set(2048, 2048);
        l.shadow.bias = -0.0006;
        l.shadow.normalBias = 0.6;
        l.shadow.radius = 2;
        big = l.shadow;
        small = big.clone();
        small.mapSize.set(768, 768);
        W.leanShadow(big);
        W.leanShadow(small);
      }
      lights.push(l);
      if (l.target) lights.push(l.target);
    });
    lights.forEach((l) => {
      if (l.isDirectionalLight && l !== sun) l.position.set(500, 420, -640);
    });
    kitCol.value = new T.Color();
    kit = materials();
    part = parts();
    const pass = (fs, u) =>
        new T.ShaderMaterial({
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
          fragmentShader: fs,
          uniforms: u,
          depthTest: false,
          depthWrite: false,
          blending: T.NoBlending,
        }),
      v2 = () => ({ value: new T.Vector2(1, 1) });
    Q = {
      mesh: new T.Mesh(new T.PlaneGeometry(2, 2)),
      cam: new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      over: new T.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        transparent: true,
        premultipliedAlpha: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        uniforms: {
          tC: { value: null },
          uR: { value: new T.Vector4() },
          uC: { value: new T.Vector4() },
          uA: { value: 1 },
          uCloud2: { value: 0 },
        },
        vertexShader:
          'varying vec2 vUv; uniform vec4 uR; void main(){ vUv = uv; gl_Position = vec4(uR.xy + position.xy * uR.zw, 0., 1.); }',
        fragmentShader: `varying vec2 vUv; uniform sampler2D tC; uniform vec4 uC; uniform float uA, uCloud2;
          void main(){ if (uCloud2 > .5) { float r = length(vUv - .5) * 2., a = (r < .5 ? mix(.72, .44, r * 2.) : mix(.44, 0., min(1., r * 2. - 1.))) * uA; gl_FragColor = vec4(vec3(22., 12., 8.) / 255. * a, a); return; }
            vec2 px = 1.5 / vec2(textureSize(tC, 0)); gl_FragColor = texture2D(tC, clamp(uC.xy + vec2(vUv.x, 1. - vUv.y) * uC.zw, uC.xy + px, uC.xy + uC.zw - px)) * uA; } // never the neighbour's pixels`,
      }),
      bright: pass(
        'varying vec2 vUv; uniform sampler2D tC; uniform vec2 uS; void main(){ vec3 c = texture2D(tC, vUv * uS).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(min(c, 6.) * smoothstep(.85, 2., l) / (1. + .15 * l), 1.); }',
        { tC: { value: null }, uS: v2() },
      ),
      blur: pass(
        'varying vec2 vUv; uniform sampler2D tC; uniform vec2 uS, uD, uO; void main(){ vec3 s = vec3(0.); float w = 0.; for (int i = -6; i <= 6; i++) { float f = float(i), k = exp(-f * f / 14.); vec2 u = uO + clamp(vUv * uS + uD * f, vec2(0.), uS); s += texture2D(tC, u).rgb * k; w += k; } gl_FragColor = vec4(s / w, 1.); }',
        { tC: { value: null }, uS: v2(), uD: v2(), uO: v2() },
      ),
      out: pass(
        `varying vec2 vUv; uniform sampler2D tC, tB; uniform vec2 uS, uSB, uO; uniform float uGlow, uEdge;
        vec3 tone(vec3 x){ return pow(clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.), vec3(1. / 2.2)); }
        void main(){ vec4 c = texture2D(tC, vec2(vUv.x, 1. - vUv.y) * uS); c.rgb = max(c.rgb, 0.); float m = max(c.r, max(c.g, c.b)), a = max(clamp(c.a, 0., 1.), min(1., m * 1.1));
          vec3 col = a > .002 ? tone(c.rgb / a * .95) : vec3(0.); float l = dot(col, vec3(.2126, .7152, .0722)); col = clamp(mix(vec3(l), col, 1.1), 0., 1.) * a;
          vec3 b = texture2D(tB, uO + vec2(vUv.x, 1. - vUv.y) * uSB).rgb * uGlow; vec2 e = min(vUv, 1. - vUv); float ed = min(e.x, e.y); b = max(b - .012, 0.) * smoothstep(0., .16, ed); b = 1. - exp(-b * 1.5); float kp = smoothstep(0., uEdge, ed); col *= kp; a *= kp; b *= kp; float ba = max(b.r, max(b.g, b.b));
          gl_FragColor = vec4(1. - (1. - col) * (1. - b), 1. - (1. - a) * (1. - ba)); }`,
        {
          tC: { value: null },
          tB: { value: null },
          uS: v2(),
          uSB: v2(),
          uO: v2(),
          uGlow: { value: 0.6 },
          uEdge: { value: 0.01 },
        },
      ),
    };
    Q.mesh.frustumCulled = false;
    W.uniforms.uTime.value += 0;
  }
  const quad = (m, target) => {
    Q.mesh.material = m;
    W.renderer.setRenderTarget(target);
    W.renderer.render(Q.mesh, Q.cam);
  };
  const area = (rt, x, y, w, h) => {
    rt.viewport.set(x, y, w, h);
    rt.scissor.set(x, y, w, h);
    rt.scissorTest = true;
  };
  const tiny = (c) => c.w <= 150 && c.h <= 180;
  U3.rest = () => {
    if (bigRT) bigRT.dispose();
    bigUsed = 0;
  };
  function targets() {
    const cs = Object.values(U3.cells),
      mw = Math.max(...cs.map((c) => c.W)),
      mh = Math.max(...cs.map((c) => c.H)),
      hf = { type: T.HalfFloatType };
    for (const r of [bigRT, ...smallRTs, brA, brB, atlasRT]) if (r) r.dispose();
    // Banners and the title get a large target and a fine shadow; the small pictures share cheap ones.
    const rt = (on) => {
      const l = cs.filter((c) => on(c));
      return l.length
        ? new T.WebGLRenderTarget(Math.max(...l.map((c) => c.W)), Math.max(...l.map((c) => c.H)), {
            ...hf,
            resolveDepthBuffer: false,
            samples: Math.min(on === tiny ? 4 : 8, W.renderer.capabilities.maxSamples),
          })
        : null;
    };
    smallRTs = [rt(tiny)];
    if (smallRTs[0]) while (smallRTs.length < BATCH) smallRTs.push(smallRTs[0].clone());
    else smallRTs = [];
    bigRT = rt((c) => !tiny(c));
    slot = Math.ceil(mh / 4) + 2;
    brA = new T.WebGLRenderTarget(Math.ceil(mw / 4), slot * BATCH, { ...hf, depthBuffer: false });
    brB = brA.clone();
    atlasRT = new T.WebGLRenderTarget(sheet.w, sheet.h, { depthBuffer: false });
    W.renderer.setRenderTarget(atlasRT);
    W.renderer.clear();
  }
  function drawCell(c, dt, time, game) {
    const R = W.renderer;
    stage.kids.length = 0;
    const v = PAINT[c.paint](c, dt, time, game);
    if (!v) return false;
    const wd = c.paint === 'word' || c.paint === 'stars';
    hemi.color.set(wd ? 0xffe6bc : 0xb9c4f4);
    hemi.groundColor.set(wd ? 0x9a5222 : 0x8a7060);
    hemi.intensity = wd ? 0.95 : 1.35;
    if (v.light) v.light(hemi, sun);
    const U = W.uniforms,
      snow = U.uSnow.value,
      S2 = U.uTurnSnow.value,
      sx = S2.x,
      sy = S2.y,
      front = U.uTurn.value;
    U.uSnow.value = v.snow || 0;
    S2.set(v.snow || 0, v.snow || 0);
    U.uTurn.value = 9; // no front crosses the pictures
    stage.children.length = 0;
    stage.children.push(...lights, ...stage.kids);
    cellRT = tiny(c) ? smallRTs[batch.length] : bigRT;
    if (cellRT === bigRT) bigUsed = performance.now();
    sun.shadow = tiny(c) ? small : big;
    let C = cam;
    const hw = (c.w / 2) * v.zoom,
      hh = (c.h / 2) * v.zoom;
    if (v.persp) {
      C = pcam;
      C.aspect = c.w / c.h;
      const d = hh / Math.tan((C.fov * Math.PI) / 360);
      C.position.copy(v.at).addScaledVector(V.back, d);
      C.quaternion.copy(cam.quaternion);
      C.near = d - 600;
      C.far = d + 600;
      if (C.near < 5) C.near = 5;
    } else {
      C.left = -hw;
      C.right = hw;
      C.top = hh;
      C.bottom = -hh;
      C.position.copy(v.at).addScaledVector(V.back, 700);
    }
    C.updateProjectionMatrix();
    C.updateMatrixWorld();
    const r = v.persp ? hw * 1.02 : Math.max(hw, hh) * 1.15 + 6,
      s = sun.shadow.camera;
    sun.position.copy(v.at).addScaledVector(W.sunDir, 900);
    sun.target.position.copy(v.at);
    sun.target.updateMatrixWorld();
    if (s.right !== r) {
      Object.assign(s, {
        left: -r,
        right: r,
        top: v.persp ? hh * 1.6 : r,
        bottom: v.persp ? -hh * 1.6 : -r,
        near: 200,
        far: 1700,
      });
      s.updateProjectionMatrix();
    }
    area(cellRT, 0, 0, c.W, c.H);
    R.setRenderTarget(cellRT);
    // A cell's first picture waits, for a second at most, until the driver has its programs; drawing at once would stop the page.
    if (!c.ready && !c.sent && (c.asked = (c.asked || 0) + 1) < 60) {
      const had = R.info.programs.length;
      if (c.asked === 1) R.compile(stage, C);
      let ok = c.asked > 1 || R.info.programs.length === had; // a second card of a kind needs nothing new
      stage.traverse((o) => {
        if (ok && o.material)
          for (const m of [o.material].flat()) {
            const p = R.properties.get(m).currentProgram;
            if (p && !p.isReady()) ok = false;
          }
      });
      if (!ok) {
        U.uSnow.value = snow;
        S2.set(sx, sy);
        U.uTurn.value = front;
        if (v.light) {
          sun.color.set(0xffdcb0);
          sun.intensity = 3.7;
        }
        return false;
      }
    }
    R.render(stage, C);
    U.uSnow.value = snow;
    S2.set(sx, sy);
    U.uTurn.value = front;
    if (v.light) {
      sun.color.set(0xffdcb0);
      sun.intensity = 3.7;
    }
    batch.push([c, cellRT]);
    if (batch.length === BATCH || cellRT === bigRT) finish();
    return true;
  }
  // Glow and film curve for the cells drawn so far, step by step for all of them together: every change of target costs the
  // graphics card about as much as the small quads themselves. Each cell has its own strip (slot) in the glow pictures.
  const BATCH = 4;
  let batch = [],
    slot = 0;
  function finish() {
    if (!batch.length) return;
    const R = W.renderer,
      B = Q.blur.uniforms,
      O = Q.out.uniforms,
      auto = R.autoClear;
    R.autoClear = false; // each quad covers its area
    const glow = (rt, mat, fn) =>
      batch.forEach(([c, cell], i) => {
        const bw = Math.ceil(c.W / 4),
          bh = Math.ceil(c.H / 4);
        area(rt, 0, i * slot, bw, bh);
        fn(c, cell, bw / brA.width, bh / brA.height, (i * slot) / brA.height);
        quad(mat, rt);
      });
    glow(brA, Q.bright, (c, cell) => {
      Q.bright.uniforms.tC.value = cell.texture;
      Q.bright.uniforms.uS.value.set(c.W / cell.width, c.H / cell.height);
    });
    for (const k of [0.8, 2.1])
      for (const x of [1, 0])
        glow(x ? brB : brA, Q.blur, (c, cell, w, h, y) => {
          B.tC.value = (x ? brA : brB).texture;
          B.uS.value.set(w, h);
          B.uO.value.set(0, y);
          B.uD.value.set((x * k) / brA.width, ((1 - x) * k) / brA.height);
        });
    batch.forEach(([c, cell], i) => {
      O.tC.value = cell.texture;
      O.tB.value = brA.texture;
      O.uS.value.set(c.W / cell.width, c.H / cell.height);
      O.uSB.value.set(Math.ceil(c.W / 4) / brA.width, Math.ceil(c.H / 4) / brA.height);
      O.uO.value.set(0, (i * slot) / brA.height);
      O.uGlow.value = c.paint === 'word' ? 0.42 : 0.75;
      O.uEdge.value = c.paint === 'foe' ? 0.22 : 0.02;
      area(atlasRT, c.X, c.Y, c.W, c.H);
      quad(Q.out, atlasRT); // upside down: rows in the order of a picture
    });
    R.autoClear = auto;
    batch = [];
  }
  // The pictures travel from this WebGL context to Phaser's through memory: the graphics card copies the new cells into a
  // buffer, and the next frame moves them into Phaser's texture. Drawing one canvas into the other would make the card
  // finish the current frame first (6 ms). A buffer is collected once the card says it is done (its fence), so the page never
  // waits for the card; the core keeps the two in step (see crowded in core.js).
  let mail = [],
    spare = [],
    bytes = new Uint8Array(0);
  function send(cells) {
    const g = W.renderer.getContext(),
      m = spare.pop() || { buf: g.createBuffer(), size: 0 };
    let n = 0;
    m.tex = tex;
    m.cells = cells.map((c) => {
      c.sent = true;
      const at = n;
      n += c.W * c.H * 4;
      return [c, at];
    });
    W.renderer.setRenderTarget(atlasRT);
    g.bindBuffer(g.PIXEL_PACK_BUFFER, m.buf);
    if (m.size < n) {
      m.size = n;
      g.bufferData(g.PIXEL_PACK_BUFFER, n, g.STREAM_READ);
    }
    for (const [c, at] of m.cells) g.readPixels(c.X, c.Y, c.W, c.H, g.RGBA, g.UNSIGNED_BYTE, at);
    g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
    m.n = n;
    m.at = performance.now();
    m.sync = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
    g.flush();
    mail.push(m);
  }
  // Runs fn with Phaser's copy of the atlas bound and puts its state back.
  function post(fn) {
    const to = tex.source[0].glTexture,
      p = U3.scene.sys.renderer.gl;
    if (!to || !p) return;
    const was = p.getParameter(p.TEXTURE_BINDING_2D),
      pre = p.getParameter(p.UNPACK_PREMULTIPLY_ALPHA_WEBGL),
      flip = p.getParameter(p.UNPACK_FLIP_Y_WEBGL);
    p.bindTexture(p.TEXTURE_2D, to.webGLTexture || to);
    p.pixelStorei(p.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    p.pixelStorei(p.UNPACK_FLIP_Y_WEBGL, false);
    fn((c, data) => p.texSubImage2D(p.TEXTURE_2D, 0, c.X, c.Y, c.W, c.H, p.RGBA, p.UNSIGNED_BYTE, data));
    p.pixelStorei(p.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre);
    p.pixelStorei(p.UNPACK_FLIP_Y_WEBGL, flip);
    p.bindTexture(p.TEXTURE_2D, was);
  }
  // Banner letters and the boss beside them are millions of pixels: a trip through memory cost the page up to 20 ms a frame.
  // They need no trip: these cells (direct) are drawn over the finished world picture, under the HUD, where their Phaser
  // image stands; that image itself stays empty and only carries place, size and alpha. shade is the dark cloud behind them.
  W.letters = (game) => {
    if (!atlasRT || !U3.scene || U3.scene.game !== game.game) return;
    const L = Object.values(U3.cells).filter(
      (c) => c.direct && c.on && c.ready && c.img && c.img.active && c.img.visible && c.img.alpha > 0.004,
    );
    const dark = U3.shade && U3.shade.active && U3.shade.parentContainer ? U3.shade : null;
    if (!L.length && !dark) return;
    const r = game.game.canvas.getBoundingClientRect(),
      k = r.width / LW,
      vw = window.innerWidth,
      vh = window.innerHeight,
      R = W.renderer,
      u = Q.over.uniforms,
      auto = R.autoClear;
    const put = (x, y, w, h, a) => {
      u.uR.value.set(((r.left + x * k) / vw) * 2 - 1, 1 - ((r.top + y * k) / vh) * 2, (w * k) / vw, (h * k) / vh);
      u.uA.value = a;
      quad(Q.over, null);
    };
    R.autoClear = false;
    if (dark) {
      const b = dark.parentContainer;
      u.uCloud2.value = 1;
      put(b.x + dark.x * b.scaleX, b.y + dark.y * b.scaleY, dark.displayWidth, dark.displayHeight, b.alpha);
    }
    u.uCloud2.value = 0;
    u.tC.value = atlasRT.texture;
    for (const c of L.sort((a, b) => a.img.depth - b.img.depth)) {
      u.uC.value.set(c.X / atlasRT.width, c.Y / atlasRT.height, c.W / atlasRT.width, c.H / atlasRT.height);
      put(c.img.x, c.img.y, c.W * c.img.scaleX, c.H * c.img.scaleY, c.img.alpha);
    }
    R.autoClear = auto;
  };
  const wipe = (c) => c.direct || post((put) => put(c, new Uint8Array(c.W * c.H * 4))); // a cell that was off still holds its last picture
  // behind: how many pictures the card still has to finish. With none a fetch takes 1 ms, with two 8 to 24. So one mail a page
  // frame when it is done, with one picture left after a short wait, and otherwise only after a long one.
  W.mailWait = (behind) => [0, 50, 800][Math.min(2, behind)];
  W.collect = (behind) => {
    if (!mail.length || !tex || !U3.scene) return;
    if (W.sync) safely(receive, 99);
    else if (performance.now() - mail[0].at >= W.mailWait(behind)) safely(receive, 1);
  };
  function receive(most) {
    const g = W.renderer.getContext();
    while (most-- > 0 && mail.length && g.getSyncParameter(mail[0].sync, g.SYNC_STATUS) === g.SIGNALED) {
      const m = mail.shift();
      spare.push(m);
      g.deleteSync(m.sync);
      if (m.tex !== tex) continue; // the scene changed meanwhile
      if (bytes.length < m.n) bytes = new Uint8Array(m.n);
      g.bindBuffer(g.PIXEL_PACK_BUFFER, m.buf);
      g.getBufferSubData(g.PIXEL_PACK_BUFFER, 0, bytes, 0, m.n);
      g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
      for (const [c, at] of m.cells) if (c.tap && !c.off) c.tap(bytes.subarray(at, at + c.W * c.H * 4), c); // [ov/shell] cells shown in the page itself (busts3d.js)
      post((put) => {
        for (const [c, at] of m.cells) if (!c.off && !c.page) put(c, bytes.subarray(at, at + c.W * c.H * 4));
      });
      for (const [c] of m.cells) shown(c);
    }
  }
  function shown(c) {
    if (c.ready) return;
    c.ready = true;
    U3.live = true;
    if (c.img && c.img.active && !c.manual) c.img.setAlpha(c.alpha === undefined ? 1 : c.alpha);
    (c.then || []).forEach((f) => f());
    c.then = null;
  }
  function fail(c, e) {
    if (c.paint !== 'card' && c.paint !== 'side' && c.paint !== 'foe') throw e;
    if (c.paint === 'side') {
      c.tower = mkTower('archer');
      c.key = '';
      if ((c.fails = (c.fails || 0) + 1) < 4) return;
    }
    c.bad = true;
    if (c.img && c.img.active) c.img.setVisible(false);
    if (c.lost) c.lost();
    console.warn('UI3: no live picture for ' + c.name + ' (' + e.message + ')');
  }
  // Called with every world picture, and once more half way when that one takes several page frames (W.between). So it has its
  // own clock: ahead is how long ago the world's time stood still.
  let before = 0,
    begun = 0;
  const lively = (c) => [c.hov, c.sel, c.hop, c.hit, c.wave, c.spin].some((v) => v > 0.03) || c.low;
  function atlas(game, half) {
    const now = performance.now(),
      dt = Math.min(0.1, (now - (before || now)) / 1000),
      world = W.uniforms.uTime.value;
    before = now;
    if (!half) begun = now;
    const time = world + Math.min(0.1, (now - begun) / 1000);
    if (!U3.scene || !tex || U3.scene.game !== game.game || !U3.scene.sys.isActive()) return;
    const R = W.renderer;
    if (U3.fresh) {
      U3.fresh = false;
      targets();
    }
    // The large target is for banners and bosses only, 50 MB on a tablet. three.js makes its memory again with the next one.
    if (bigUsed && now - bigUsed > 8000) U3.rest();
    const clear = R.getClearColor(V.cc || (V.cc = new T.Color())).getHex(),
      ca = R.getClearAlpha(),
      cloud = W.uniforms.uCloud.value,
      wet = W.uniforms.uWet.value,
      todo = [];
    tick++;
    // Toolbar towers move at 30 pictures a second, whatever the pace of the world, and at 20 while the card is short of time.
    // They take turns, so every picture has about the same number of them to draw.
    busy = W.slices > 1 || W.slicing.late > 0.04 ? 4 : Math.max(0, busy - dt);
    // On a tablet or a phone each of these little pictures costs as much as a tenth of the island. There a tower on the toolbar
    // moves while it is picked, and the coin, the heart and the flag hurry only when something happens to them.
    const still = W.handheld || W.gfx.small,
      wait = busy > 0 ? 1 / 20 : 1 / 30,
      cards = [];
    let i = 0;
    for (const n in U3.cells) {
      const c = U3.cells[n];
      i++;
      if (c.bad || (c.once && c.ready)) continue;
      if (!c.on) {
        c.acc = 0;
        c.off = true;
        continue;
      }
      if (c.off) {
        c.off = false;
        if (c.ready) wipe(c);
        c.redo = true;
      }
      c.acc += dt;
      if (mail.length > 2 && !W.sync && !c.direct && (c.ready || c.sent)) continue; // enough on the way
      if (
        (!c.ready && !c.sent) ||
        c.hover ||
        c.selected ||
        c.armed ||
        W.sync ||
        (c.paint !== 'card' && (tick + i) % (still && !lively(c) ? c.every * 4 : c.every) === 0)
      )
        todo.push(c);
      else if (c.paint === 'card' && (!still || c.redo || lively(c))) cards.push(c);
    }
    owed = Math.min(cards.length, owed + (cards.length * dt) / wait);
    cards.sort((p, q) => q.acc - p.acc);
    for (; owed >= 1 && cards.length; owed--) todo.push(cards.shift());
    W.hurry = false;
    if (!todo.length) return;
    // New pictures come after the others, as many as fit into a few ms. One that waits for its programs does not hold up the next.
    const late = todo.filter((c) => !c.ready && !c.sent),
      due = todo.filter((c) => c.ready || c.sent).concat(late);
    const start = performance.now();
    let fresh = 0;
    R.setClearColor(0, 0);
    W.uniforms.uCloud.value = 0;
    W.uniforms.uWet.value = 0;
    W.uniforms.uTime.value = time;
    const drawn = [];
    try {
      for (const c of due) {
        if (late.includes(c) && fresh++ && performance.now() - start > 4) break;
        // A model that cannot be drawn (a tower or foe without one yet) loses its own picture only.
        try {
          if (drawCell(c, Math.min(0.12, c.acc), time, game)) drawn.push(c);
        } catch (e) {
          fail(c, e);
        }
        c.acc = 0;
        c.redo = false;
      }
      finish();
    } finally {
      batch = [];
      W.uniforms.uTime.value = world;
      restore(game, world);
      W.uniforms.uCloud.value = cloud;
      W.uniforms.uWet.value = wet;
      stage.children.length = 0;
    }
    for (const c of drawn)
      if (c.direct) {
        c.sent = true;
        shown(c);
      }
    W.hurry = late.length > 0;
    const rest = drawn.filter((c) => !c.direct);
    if (rest.length) send(rest);
    R.setClearColor(clear, ca);
  }

  // ---------- marks on the ground ----------
  let G = null;
  function ground() {
    const drape = `uniform sampler2D uMask; uniform vec3 uC; float gy(vec2 t){ vec4 m = texture2D(uMask, (t + ${W.M}.) / vec2(${W.COLS + 2 * W.M}., ${W.ROWS + 2 * W.M}.)); return max(-1.8 * m.r - 3.5 * m.g - smoothstep(-.35, .75, w3island(t)) * 46., ${W.SEA + 2}.); }
      vec4 lay(vec2 p, float lift){ vec2 w = uC.xy * ${W.U.toFixed(4)} + p; float mown = smoothstep(.4, .6, texture2D(uMask, (w / ${W.U.toFixed(4)} + ${W.M}.) / vec2(${W.COLS + 2 * W.M}., ${W.ROWS + 2 * W.M}.)).b); vec4 v = viewMatrix * vec4(w.x, gy(w / ${W.U.toFixed(4)}) + lift, w.y, 1.); v.z += mix(11., 3.5, mown); return projectionMatrix * v; }`;
    const m = (o) =>
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        ...o,
        uniforms: {
          ...W.uniforms,
          uC: { value: new T.Vector3() },
          uCol: { value: new T.Color() },
          uA: { value: 0 },
          ...o.uniforms,
        },
      });
    // Range ring: a lit hoop, dashes that drift round it, a faint fill and a slow pulse running outwards.
    const ringMat = () =>
      m({
        vertexShader: `${W.GLSL} ${drape} varying vec2 vP; void main(){ vP = position.xz; gl_Position = lay(position.xz * uC.z, .8); }`,
        fragmentShader: `${W.GLSL} varying vec2 vP; uniform vec3 uC, uCol; uniform float uA; void main(){ float r = length(vP), a = atan(vP.y, vP.x), d = (r - .965) * uC.z; float w = fwidth(d) * .75;
        float line = smoothstep(1.1 + w, 1.1 - w, abs(d)), dash = smoothstep(.45, .5, abs(fract(a / 6.28318 * floor(uC.z * .42) - uTime * .12) - .5) * 2.) * smoothstep(.8 + w, .8 - w, abs(d + 4.6));
        float dark = smoothstep(4.2, 1., abs(d)), glow = exp(-abs(d) * .16) * step(d, 3.) , p = fract(uTime * .32), wave = exp(-pow((r - p) * uC.z * .11, 2.)) * (1. - p) * p * 1.6, fill = smoothstep(.2, 1., r) * step(r, .965);
        vec3 pale = mix(uCol, vec3(1.), .12); float al = clamp(line * .95 + dash * .8, 0., 1.);
        vec3 c = pale * al * 1.15 + uCol * (glow * .22 + wave * .4 + fill * .07 + .015); gl_FragColor = vec4(c, clamp(al + dark * .5 + glow * .16 + wave * .25 + fill * .08 + .03, 0., 1.)) * uA; }`,
      });
    // Tile frame: rounded corners, a soft fill and a sign: 1 check, 2 cross, 3 plus.
    const tileMat = () =>
      m({
        uniforms: { uMark: { value: 0 }, uIn: { value: 0 } },
        vertexShader: `${W.GLSL} ${drape} varying vec2 vP; void main(){ vP = position.xz; gl_Position = lay(position.xz * 1.12 * ${(W.U / 2).toFixed(4)}, 1.); }`,
        fragmentShader: `${W.GLSL} varying vec2 vP; uniform vec3 uCol; uniform float uA, uMark, uIn; float box(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; } float seg(vec2 p, vec2 a, vec2 b){ vec2 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)); }
        void main(){ vec2 p = vP * 1.12; float s = .93 + .025 * sin(uTime * 3.2) + (1. - uIn) * .25, d = box(p, vec2(s), .26), w = fwidth(d);
          float line = smoothstep(.045 + w, .045 - w, abs(d + .045)), corner = smoothstep(.35, .62, min(abs(p.x), abs(p.y))), in_ = smoothstep(0., -w, d), glow = exp(min(d, 0.) * 5.) * in_ + exp(-max(d, 0.) * 13.) * (1. - in_) * .5;
          vec2 q = vec2(p.x - p.y, p.x + p.y) * .7071; float k = 9.; // q: screen right, screen down
          if (uMark > .5 && uMark < 1.5) k = min(seg(q, vec2(-.3, .0), vec2(-.08, .26)), seg(q, vec2(-.08, .26), vec2(.34, -.28))); else if (uMark > 1.5 && uMark < 2.5) k = min(seg(q, vec2(-.25), vec2(.25)), seg(q, vec2(-.25, .25), vec2(.25, -.25))); else if (uMark > 2.5) k = min(seg(q, vec2(-.32, 0.), vec2(.32, 0.)), seg(q, vec2(0., -.32), vec2(0., .32)));
          float mk = smoothstep(.075 + w, .075 - w, k), sh = smoothstep(.2, .05, k) * .5; float e = line * (.55 + .45 * corner);
          vec3 c = mix(uCol, vec3(1.), .15) * e * 1.3 + uCol * (glow * .42 + in_ * .2); float a = clamp(e + in_ * .34 + glow * .2 + sh, 0., 1.); c = mix(c, vec3(1.25, 1.18, 1.), mk); a = max(a, mk); gl_FragColor = vec4(c, a) * uA; }`,
      });
    const hoopMat = () =>
      m({
        vertexShader: `${W.GLSL} ${drape} varying vec2 vP; void main(){ vP = position.xz; gl_Position = lay(position.xz * uC.z, 1.4); }`,
        fragmentShader: `${W.GLSL} varying vec2 vP; uniform vec3 uCol; uniform float uA; void main(){ float r = length(vP), a = atan(vP.y, vP.x), h = exp(-pow((r - .78) * 24., 2.)), t = step(.4, fract(a / 6.28318 * 20. + uTime * .1)) * exp(-pow((r - .91) * 30., 2.)), g = exp(-pow((r - .78) * 6., 2.)), ry = pow(.5 + .5 * sin(a * 8. - uTime * 1.3), 4.) * smoothstep(1., .6, r) * smoothstep(.5, .75, r);
        vec3 c = uCol * (h * 2.1 + t * 1.3 + g * .4 + ry * .5) * smoothstep(1., .96, r); gl_FragColor = vec4(c, clamp(h + t * .7, 0., 1.) * .75) * uA; }`,
      });
    const disc = (seg, rings) => {
      const P = [],
        I = [];
      for (let j = 0; j <= rings; j++)
        for (let i = 0; i <= seg; i++) {
          const a = (i / seg) * TAU,
            r = j / rings;
          P.push(Math.cos(a) * r, 0, Math.sin(a) * r);
        }
      for (let j = 0; j < rings; j++)
        for (let i = 0; i < seg; i++) {
          const a = j * (seg + 1) + i,
            b = a + seg + 1;
          I.push(a, a + 1, b, a + 1, b + 1, b);
        }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
      g.setIndex(I);
      return g;
    };
    const dg = disc(128, 26),
      sq = new T.PlaneGeometry(2, 2, 12, 12).rotateX(-Math.PI / 2),
      mk = (g, mat, o) => {
        mat.side = T.DoubleSide;
        const e = new T.Mesh(g, mat);
        e.frustumCulled = false;
        e.renderOrder = o;
        e.visible = false;
        W.scene.add(e);
        return e;
      };
    // The ghost: a hologram of the real model. A depth-only pass first, so only its outer skin shows.
    const vs =
      'varying vec3 vN, vC, vP; void main(){ mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.); vP = w.xyz; vC = color; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }';
    const holo = new T.ShaderMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: {
        ...W.uniforms,
        uCol: { value: new T.Color() },
        uA: { value: 0 },
        uY: { value: 0 },
        uUp: { value: 0 },
        uSun: { value: W.sunDir },
      },
      vertexShader: vs,
      fragmentShader: `${W.GLSL} varying vec3 vN, vC, vP; uniform vec3 uCol, uSun; uniform float uA, uY, uUp; void main(){ vec3 n = normalize(vN); float h = vP.y - uY, cut = uUp * 120. - 6.; if (h > cut) discard; float f = pow(1. - max(dot(n, vec3(.612, .5, .612)), 0.), 2.), l = max(dot(n, uSun), 0.);
        float sc = smoothstep(.35, .5, abs(fract(h * .28 - uTime * .7) - .5)), band = exp(-pow(fract(uTime * .35) * 130. - 10. - h, 2.) * .02), edge = exp(-(cut - h) * .35);
        vec3 c = min(vC, vec3(1.)) * (.25 + l * .85) * .75; c = mix(c, uCol * (.18 + l * .6), .52) + uCol * (f * 1.1 + sc * .1 + band * .4 + edge * 2.); float a = clamp(.82 + f * .18 - sc * .1, 0., 1.) * uA; gl_FragColor = vec4(c * a, a); }`,
    });
    const pre = new T.ShaderMaterial({
      colorWrite: false,
      transparent: true,
      uniforms: holo.uniforms,
      vertexColors: true,
      vertexShader: vs,
      fragmentShader:
        'varying vec3 vN, vC, vP; uniform float uY, uUp; void main(){ if (vP.y - uY > uUp * 120. - 6.) discard; gl_FragColor = vec4(0.); }',
    });
    // The road within reach: light running along it towards the keep, only where a tower at uR would hit. One strip for all
    // roads; the tile positions are fixed, so each frame only three numbers change.
    const roadMat = m({
      uniforms: { uR: { value: new T.Vector3() } },
      vertexShader: `${W.GLSL} ${drape} varying vec2 vT, vR; void main(){ vT = position.xz; vR = uv; gl_Position = lay(position.xz * ${W.U.toFixed(4)}, .9); }`,
      fragmentShader: `${W.GLSL} varying vec2 vT, vR; uniform vec3 uCol, uR; uniform float uA; void main(){ float d = distance(vT, uR.xy) - uR.z, w = fwidth(d), in_ = smoothstep(w, -w, d); if (in_ < .01) discard;
        float x = abs(vR.x), f = fract((vR.y - x * .16) * 1.6 - uTime * .9), chev = smoothstep(.0, .12, f) * smoothstep(.5, .3, f) * smoothstep(.62, .5, x), rail = exp(-pow((x - .82) * 13., 2.)), edge = exp(d * 5.) * .6;
        vec3 c = uCol * (chev * .95 + rail * .9 + .16 + edge * .5) + vec3(1.) * chev * .16; float al = clamp(chev * .5 + rail * .55 + .16, 0., 1.) * smoothstep(1., .9, x); gl_FragColor = vec4(c * smoothstep(1., .9, x) * .8, al) * in_ * uA; }`,
    });
    // Threads of light between a beacon and the towers it helps.
    const linkMat = () =>
      m({
        uniforms: { uTo: { value: new T.Vector2() } },
        vertexShader: `${W.GLSL} varying vec2 vR; uniform vec3 uC; uniform vec2 uTo; void main(){ float k = position.z * .5 + .5; vec2 a = uC.xy, d = normalize(uTo - a + 1e-4), t = mix(a, uTo, k) + vec2(-d.y, d.x) * position.x * .16; vR = vec2(position.x, k * distance(a, uTo)); vec4 v = viewMatrix * vec4(t.x * ${W.U.toFixed(4)}, 7. + 16. * k * (1. - k), t.y * ${W.U.toFixed(4)}, 1.); v.z += 14.; gl_Position = projectionMatrix * v; }`,
        fragmentShader: `${W.GLSL} varying vec2 vR; uniform vec3 uCol; uniform float uA; void main(){ float x = abs(vR.x), c = exp(-x * x * 26.), g = exp(-x * x * 5.) * smoothstep(1., .7, x), p = pow(.5 + .5 * sin(vR.y * 9. - uTime * 6.), 6.); gl_FragColor = vec4(uCol * (c * (.9 + p * 1.6) + g * .4), clamp(c * .7 + g * .2, 0., 1.)) * uA; }`,
      });
    // The line flyers will take, in the sky: dots that drift towards the keep, each with a dark rim so it shows over snow too.
    const airMat = m({
      depthTest: false,
      vertexShader: `${W.GLSL} varying vec2 vR; varying float vL; attribute float aLen; void main(){ vR = uv; vL = aLen; vec4 v = modelViewMatrix * vec4(position.x * ${W.U.toFixed(4)}, position.y, position.z * ${W.U.toFixed(4)}, 1.); gl_Position = projectionMatrix * v; }`,
      fragmentShader: `${W.GLSL} varying vec2 vR; varying float vL; uniform vec3 uCol; uniform float uA; void main(){ float s = (vR.y - uTime * .55) / .8, along = (fract(s) - .5) * .8; vec2 p = vec2(vR.x * .26, along); float d = length(p), w = fwidth(vR.y) * .7, dot_ = smoothstep(.11 + w, .11 - w, d), rim = smoothstep(.2 + w, .2 - w, d), ends = smoothstep(.3, 1.4, vR.y) * smoothstep(.3, 1.4, vL - vR.y);
        gl_FragColor = vec4(mix(vec3(.05, .01, .12) * rim * .8, uCol * 1.25, dot_), max(rim * .8, dot_)) * ends * uA; }`,
    });
    G = {
      air: mk(new T.BufferGeometry(), airMat, 16),
      airOf: null,
      road: mk(new T.BufferGeometry(), roadMat, 11),
      roadOf: null,
      links: Array.from({ length: 10 }, () => mk(sq, linkMat(), 15)),
      rings: [0, 1].map(() => mk(dg, ringMat(), 12)),
      tile: mk(sq, tileMat(), 13),
      bad: mk(sq, tileMat(), 14),
      hoop: mk(dg, hoopMat(), 13),
      holo,
      pre,
      ghosts: {},
      ghost: null,
      s: { x: 0, y: 0, k: { x: 1, v: 0 } },
    };
  }
  const FLIGHT = 46; // as high as a Gloomwing flies (alt in foe_figures.js)
  // A strip over roads, or over lines in the sky (y: how high at d): x across (-1..1) in uv.x, tiles along in uv.y.
  function roadStrip(roads, y = () => 0, half = 0.34) {
    const P = [],
      LEN = [],
      UV = [],
      I = [];
    for (const L of roads) {
      const at = (d) => {
        let i = 1;
        while (i < L.lens.length - 1 && L.lens[i] < d) i++;
        const a = L.points[i - 1],
          b = L.points[i],
          k = clamp01((d - L.lens[i - 1]) / (L.lens[i] - L.lens[i - 1] || 1));
        return [lerp(a.x, b.x, k), lerp(a.y, b.y, k)];
      };
      const n = Math.ceil(L.total * 6),
        base = P.length / 3;
      for (let i = 0; i <= n; i++) {
        const d = (L.total * i) / n,
          p = at(d),
          a = at(Math.max(0, d - 0.22)),
          b = at(Math.min(L.total, d + 0.22)),
          l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
          nx = -(b[1] - a[1]) / l,
          ny = (b[0] - a[0]) / l;
        for (let j = -2; j <= 2; j++) {
          P.push(p[0] + (nx * j * half) / 2, y(d, L.total), p[1] + (ny * j * half) / 2);
          LEN.push(L.total);
          UV.push(j / 2, d);
        }
      }
      for (let i = 0; i < n; i++)
        for (let j = 0; j < 4; j++) {
          const a = base + i * 5 + j,
            b = a + 5;
          I.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(UV, 2));
    g.setAttribute('aLen', new T.Float32BufferAttribute(LEN, 1));
    g.setIndex(I);
    return g;
  }
  function ghostOf(type) {
    if (G.ghosts[type]) return G.ghosts[type];
    const src = W.towerModel(type, []),
      g = new T.Group();
    for (const o of src.children) {
      if (o.material.transparent || !o.geometry.attributes.color) continue;
      for (const [m, ord] of [
        [G.pre, 20],
        [G.holo, 21],
      ]) {
        const c = new T.InstancedMesh(o.geometry, m, o.count);
        c.instanceMatrix = o.instanceMatrix;
        c.renderOrder = ord;
        c.frustumCulled = false;
        g.add(c);
      }
    }
    g.visible = false;
    W.scene.add(g);
    return (G.ghosts[type] = g);
  }
  const ghostSafe = (type) => {
    try {
      return ghostOf(type);
    } catch (e) {
      return (G.ghosts[type] = ghostOf('archer'));
    }
  }; // no model yet
  function marks(game, dt) {
    const P = game.place3D || {},
      S = G.s,
      col = (m, h) => m.uniforms.uCol.value.set(h);
    const fade = (o, on, k = 13) => {
      const u = o.material.uniforms.uA;
      u.value = damp(u.value, on ? 1 : 0, k, dt);
      o.visible = u.value > 0.01;
      return o.visible;
    };
    [P.ring, P.ring2].forEach((r, i) => {
      const o = G.rings[i],
        c = o.material.uniforms.uC.value;
      if (r) {
        const fresh = !o.visible;
        col(o.material, r.color);
        if (fresh) {
          c.set(r.x, r.y, r.r * W.U * 0.7);
        }
        const k = fresh ? 0 : 1 - Math.exp(-dt * 18);
        c.x += (r.x - c.x) * k;
        c.y += (r.y - c.y) * k;
        c.z = damp(c.z, r.r * W.U, 15, dt);
      }
      fade(o, !!r);
    });
    const t = P.tile,
      to = G.tile,
      tu = to.material.uniforms;
    if (t) {
      if (!to.visible || S.key !== t.c + ',' + t.r) {
        S.key = t.c + ',' + t.r;
        tu.uIn.value = 0;
        tu.uC.value.set(t.c + 0.5, t.r + 0.5, 1);
      }
      col(to.material, t.color);
      tu.uMark.value = { check: 1, cross: 2, plus: 3 }[t.mark] || 0;
    }
    tu.uIn.value = damp(tu.uIn.value, 1, 16, dt);
    fade(to, !!t, 18);
    const b = P.bad,
      bu = G.bad.material.uniforms;
    if (b) {
      bu.uC.value.set(b.c + 0.5, b.r + 0.5, 1);
      col(G.bad.material, 0xff3b2e);
      bu.uMark.value = 2;
      bu.uIn.value = 1;
      bu.uA.value = b.k;
    } else bu.uA.value = 0;
    G.bad.visible = bu.uA.value > 0.01;
    if (P.road && G.roadOf !== game.path) {
      G.roadOf = game.path;
      G.road.geometry.dispose();
      G.road.geometry = roadStrip(game.path.lanes || [game.path]);
    }
    const sky = P.air && P.air.length ? P.air : null;
    if (sky && (G.airOf !== game.path || G.airKey !== sky.join())) {
      G.airOf = game.path;
      G.airKey = sky.join();
      G.air.geometry.dispose();
      G.air.geometry = roadStrip(
        sky.map((i) => roadLane(game.path, AIR_LANE + i)),
        (d) => FLIGHT * (0.35 + 0.65 * ss(0.1, 1.8, d)),
        0.26,
      );
    }
    col(G.air.material, 0xe6dcff);
    fade(G.air, !!sky, 5);
    if (P.road) {
      const u = G.road.material.uniforms;
      u.uR.value.set(P.road.x, P.road.y, P.road.r);
      col(G.road.material, P.road.color);
    }
    fade(G.road, !!P.road, 14);
    for (let i = 0; i < G.links.length; i++) {
      const l = P.links && P.links[i],
        o = G.links[i],
        u = o.material.uniforms;
      if (l) {
        u.uC.value.set(l.x0, l.y0, 1);
        u.uTo.value.set(l.x1, l.y1);
        if (l.color) u.uCol.value.set(l.color).multiplyScalar(1.25);
        else u.uCol.value.setRGB(1.3, 0.95, 0.4);
      }
      fade(o, !!l, 16);
    }
    const h = P.select,
      hu = G.hoop.material.uniforms;
    if (h) {
      hu.uC.value.x = h.x;
      hu.uC.value.y = h.y;
      hu.uC.value.z = damp(G.hoop.visible ? hu.uC.value.z : 14, 27, 12, dt);
      col(G.hoop.material, 0xffc23a);
    }
    fade(G.hoop, !!h);
    // Ghost: glides from tile to tile, builds upwards when it appears or changes type, and dips a little as it lands.
    const g = P.ghost,
      u = G.holo.uniforms;
    if (g && g.type !== S.type) {
      S.type = g.type;
      u.uUp.value = 0;
      S.x = g.x;
      S.y = g.y;
    }
    if (!g) S.type = null;
    if (g) {
      const far = Math.hypot(g.x - S.x, g.y - S.y);
      if (far > 6) {
        S.x = g.x;
        S.y = g.y;
      }
      S.x = damp(S.x, g.x, 20, dt);
      S.y = damp(S.y, g.y, 20, dt);
      S.cur = ghostSafe(g.type);
      u.uCol.value.set(g.ok ? 0x4dff7a : 0xff3a2a);
      if (S.ok !== g.ok) S.ok = g.ok;
      if (far > 0.4) S.k.v = Math.min(S.k.v + 1.2, 2.5);
    }
    u.uUp.value = damp(u.uUp.value, 1, 5.5, dt);
    u.uA.value = damp(u.uA.value, g ? (g.ok ? 0.95 : 0.85) : 0, g ? 16 : 34, dt); // gone at once: the tower itself is on its way
    spring(S.k, 1, 18, 0.45, dt);
    for (const k in G.ghosts) G.ghosts[k].visible = G.ghosts[k] === S.cur && u.uA.value > 0.02;
    if (S.cur && S.cur.visible) {
      W.pos(S.x, S.y, 1.5, S.cur.position);
      S.cur.scale.set(2 - S.k.x, S.k.x, 2 - S.k.x);
      u.uY.value = S.cur.position.y;
    }
  }

  W.register('ui3d', {
    init() {
      T = W.T;
      setup();
      ground();
      U3.marks = true;
      U3.lab = { PAINT, V, face, spring, damp, heightOf, mkTower, mod, soft, borrowed, stage, kit, part, RICH }; // [ov/shell] for painters in other files
    },
    restore() {
      mail = [];
      spare = [];
      for (const n in U3.cells) {
        U3.cells[n].sent = false;
        U3.cells[n].redo = true;
      }
      W.leanShadow(big);
      W.leanShadow(small);
      stage.environment = W.scene.environment; // the sky's light was drawn again too
    },
    frame(_, game, time, dt) {
      marks(game, dt);
      safely(atlas, game, false);
    },
  });
  function safely(fn, a, b) {
    if (U3.dead) return;
    try {
      fn(a, b);
    } catch (e) {
      U3.dead = true;
      U3.live = false;
      for (const n in U3.cells) {
        const c = U3.cells[n];
        if (c.img && c.img.active) c.img.setVisible(false);
        if (c.lost) c.lost();
      }
      console.error('UI3: live models off, using pictures', e);
    }
  }
  W.between = (game) => safely(atlas, game, true);
  // Letters are heavy to trace, so the game asks for the ones it will need ahead of time, one a frame.
  U3.warm = (str, look) => {
    if (!T || !kit) return true;
    for (const ch of str)
      if (ch !== ' ' && !glyphs.has(look + ch)) {
        glyph(ch, look);
        return false;
      }
    return true;
  };
  return U3;
})();
