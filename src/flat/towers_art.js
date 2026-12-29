// Tower art for the isometric game: one drawing routine per tower type, in the golden-hour diorama look.
// Light comes from the upper left: lit faces lean warm, shaded faces lean violet, and cast shadows fall to the
// lower right. Everything is drawn into the Graphics passed in; no Phaser objects are created per frame.
// Only the global TowerArt is defined; all helpers live inside the IIFE so no names clash with iso.js.
const TowerArt = (() => {
  const SUN = 0xffd9a0,
    VIOLET = 0x3b3a6e,
    CAST = 0x2a2358;

  // Mix two 0xRRGGBB colours by t (0 = a, 1 = b).
  function mix(a, b, t) {
    const ar = (a >> 16) & 255,
      ag = (a >> 8) & 255,
      ab = a & 255;
    const br = (b >> 16) & 255,
      bg = (b >> 8) & 255,
      bb = b & 255;
    return (
      (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t)
    );
  }
  function lit(c) {
    return mix(c, SUN, 0.16);
  }
  function dark(c) {
    return mix(c, VIOLET, 0.28);
  }

  // Per-tower variety: each tower's grid cell picks a flag colour (archer) and a wood or iron tone (cannon wheels).
  // The pick is stable for the tile, so two archers on different tiles look a little different.
  const FLAG_COLOURS = [0xe8553b, 0x3b82d6, 0x3fae6a, 0x8e5bd6];
  const WHEEL_TONES = [0x9b7650, 0x6e7785, 0x7a5a3a];
  function tileVar(t, n) {
    const c = t.c !== undefined ? t.c : Math.floor(t.x || 0),
      r = t.r !== undefined ? t.r : Math.floor(t.y || 0);
    let h = Math.imul(c + 11, 374761393) ^ Math.imul(r + 5, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) % n;
  }

  // Convex hull (monotone chain) of a small point list, used for cast shadows.
  function hull(list) {
    list.sort((p, q) => p.x - q.x || p.y - q.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lo = [],
      up = [];
    for (const p of list) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    up.pop();
    lo.pop();
    return lo.concat(up);
  }

  // Cast shadow of a column with footprint w x d standing on yb and H tall. It falls to the lower right.
  function castShadow(g, X, yb, w, d, H, a) {
    const hw = w / 2,
      q = d / 4,
      dx = H * 0.45,
      dy = H * 0.2;
    const base = [
      { x: X - hw, y: yb },
      { x: X, y: yb + q },
      { x: X + hw, y: yb },
      { x: X, y: yb - q },
    ];
    const far = [];
    for (const p of base) far.push({ x: p.x + dx, y: p.y + dy });
    g.fillStyle(CAST, a).fillPoints(hull(base.concat(far)), true);
  }

  // A block standing on yb: w wide, d deep, h tall. Returns the y of its top face.
  // opt.courses = mortar course height (stone); opt.planks = vertical seams (timber or fluted stone).
  function box(g, X, yb, w, d, h, litC, darkC, topC, opt) {
    const yt = yb - h,
      q = d / 4,
      hw = w / 2;
    const L = lit(litC),
      D = dark(darkC),
      T = lit(topC);
    g.fillStyle(L, 1).fillPoints(
      [
        { x: X - hw, y: yt },
        { x: X, y: yt + q },
        { x: X, y: yb + q },
        { x: X - hw, y: yb },
      ],
      true,
    );
    g.fillStyle(D, 1).fillPoints(
      [
        { x: X, y: yt + q },
        { x: X + hw, y: yt },
        { x: X + hw, y: yb },
        { x: X, y: yb + q },
      ],
      true,
    );
    g.fillStyle(T, 1).fillPoints(
      [
        { x: X - hw, y: yt },
        { x: X, y: yt - q },
        { x: X + hw, y: yt },
        { x: X, y: yt + q },
      ],
      true,
    );
    if (opt && opt.courses) {
      g.lineStyle(1, 0x000000, 0.2);
      for (let y = opt.courses; y < h; y += opt.courses) {
        const v = yt + y;
        g.lineBetween(X - hw, v, X, v + q).lineBetween(X, v + q, X + hw, v);
      }
    }
    if (opt && opt.planks) {
      g.lineStyle(1, 0x000000, 0.22);
      for (const f of [0.33, 0.66]) {
        g.lineBetween(X - hw + f * hw, yt + f * q, X - hw + f * hw, yb + f * q);
        g.lineBetween(X + f * hw, yt + (1 - f) * q, X + f * hw, yb + (1 - f) * q);
      }
    }
    g.lineStyle(1, 0x1a1530, 0.35)
      .lineBetween(X - hw, yb, X, yb + q)
      .lineBetween(X, yb + q, X + hw, yb);
    g.lineStyle(1, SUN, 0.5).lineBetween(X - hw, yt, X, yt - q);
    return yt;
  }

  // A horizontal band (iron hoop, gold trim) wrapped round a box at height yv.
  function band(g, X, yv, w, d, col, alpha, width) {
    const hw = w / 2,
      q = d / 4;
    g.lineStyle(width, col, alpha)
      .lineBetween(X - hw, yv, X, yv + q)
      .lineBetween(X, yv + q, X + hw, yv);
  }

  // A pyramid roof on a block whose top face is at yt. Returns the apex y.
  function roof(g, X, yt, w, d, h, litC, darkC) {
    const hw = w / 2 + 2,
      q = d / 4,
      apex = yt - h;
    const L = lit(litC),
      D = dark(darkC);
    g.fillStyle(L, 1).fillPoints(
      [
        { x: X - hw, y: yt },
        { x: X, y: yt + q + 1 },
        { x: X, y: apex },
      ],
      true,
    );
    g.fillStyle(D, 1).fillPoints(
      [
        { x: X, y: yt + q + 1 },
        { x: X + hw, y: yt },
        { x: X, y: apex },
      ],
      true,
    );
    g.lineStyle(1, 0x000000, 0.25);
    const ridge = yt + q + 1;
    for (const s of [0.35, 0.7]) {
      const ly = yt + (apex - yt) * s,
        cy = ridge + (apex - ridge) * s;
      g.lineBetween(X - hw + s * hw, ly, X, cy).lineBetween(X + hw - s * hw, ly, X, cy);
    }
    g.lineStyle(1, SUN, 0.5).lineBetween(X - hw, yt, X, apex);
    return apex;
  }

  // The stone slab every tower stands on, with its own cast shadow.
  function plinth(g, X, Y) {
    castShadow(g, X, Y + 1, 44, 32, 6, 0.2);
    g.fillStyle(CAST, 0.28).fillEllipse(X + 4, Y + 2, 40, 14);
    box(g, X, Y + 1, 44, 32, 4, 0xbfb49c, 0x6f6578, 0xd9cfba, { courses: 2 });
  }

  // A flame tongue with a bright inner core. Its tip sways by `sway`.
  function flame(g, x, yb, h, w, sway, outer, inner, innerH) {
    g.fillStyle(outer, 0.95).fillPoints(
      [
        { x: x - w / 2, y: yb },
        { x: x - w * 0.32 + sway * 0.25, y: yb - h * 0.42 },
        { x: x + sway, y: yb - h },
        { x: x + w * 0.32 + sway * 0.25, y: yb - h * 0.42 },
        { x: x + w / 2, y: yb },
      ],
      true,
    );
    const ih = h * innerH,
      iw = w * 0.5;
    g.fillStyle(inner, 1).fillPoints(
      [
        { x: x - iw / 2, y: yb },
        { x: x + sway * 0.5, y: yb - ih },
        { x: x + iw / 2, y: yb },
      ],
      true,
    );
  }

  // A jagged bolt from (x1,y1) to (x2,y2), with fresh jitter for each seed.
  function jag(x1, y1, x2, y2, seed) {
    const p = [{ x: x1, y: y1 }];
    for (let k = 1; k < 4; k++) {
      const f = k / 4,
        j = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
      const jx = (j - Math.floor(j) - 0.5) * 6,
        jy = Math.sin(seed * 4.1 + k * 9.7) * 0.5 * 6;
      p.push({ x: x1 + (x2 - x1) * f + jx, y: y1 + (y2 - y1) * f + jy });
    }
    p.push({ x: x2, y: y2 });
    return p;
  }

  // ---------- archer: a stone base, a timber tower, a bow and a banner ----------
  function archer(g, X, Y, t, time, has) {
    const rc = t.recoil || 0,
      seed = t.x || 0;
    const top = Y - 3;
    castShadow(g, X, top, 30, 24, 58, 0.2);
    const yA = box(g, X, top, 30, 24, 14, 0xa7a293, 0x5f5a6e, 0xcac5b2, { courses: 4 });
    const yB = box(g, X, yA, 18, 16, 22, 0xc98f57, 0x7a4f2c, 0xe0ab72, { planks: true });
    if (has('R')) {
      // Reinforced: iron hoops round the timber
      band(g, X, yA - 5, 18, 16, 0x4f545c, 1, 2);
      band(g, X, yA - 17, 18, 16, 0x4f545c, 1, 2);
    }
    g.fillStyle(0x1f2b22, 1).fillRect(X - 5, yA - 16, 2, 7); // arrow slit
    const yR = roof(g, X, yB, 18, 16, 16, has('A3') ? 0xc9424f : 0x5aa852, has('A3') ? 0x8f2430 : 0x367a3c);
    if (has('B3')) {
      // Storm: wind swirls round the roof
      const sw = (time * 2) % (Math.PI * 2);
      g.lineStyle(1.5, 0xcfe9ff, 0.7);
      g.beginPath();
      g.arc(X, yR + 6, 19, sw, sw + 1.2, false);
      g.strokePath();
      g.beginPath();
      g.arc(X, yR + 6, 25, sw + 2.5, sw + 3.6, false);
      g.strokePath();
      g.fillStyle(0xf2c14e, 1).fillCircle(X, yR - 18, 2.4); // gilded finial
    }
    // Banner on a pole, fluttering from the apex.
    const poleTop = yR - 18;
    g.lineStyle(1.5, 0x3d3d3d, 1).lineBetween(X, yR, X, poleTop);
    const fc = has('B3') ? 0xf2c14e : has('A3') ? 0xb8414f : FLAG_COLOURS[tileVar(t, FLAG_COLOURS.length)];
    const flag = [];
    for (let i = 0; i <= 3; i++) {
      const off = Math.sin(time * 7 + seed + i * 0.9) * (0.4 + i * 0.9);
      flag.push({ x: X + 1 + i * 3, y: poleTop + 0.5 + off * 0.4 });
    }
    for (let i = 3; i >= 0; i--) {
      const off = Math.sin(time * 7 + seed + i * 0.9) * (0.4 + i * 0.9);
      flag.push({ x: X + 1 + i * 3, y: poleTop + 8 + off });
    }
    g.fillStyle(fc, 1).fillPoints(flag, true);
    if (has('A3'))
      g.lineStyle(1.2, 0xffe0e0, 0.85)
        .strokeCircle(X + 7, poleTop + 4, 3.5)
        .lineBetween(X + 3, poleTop + 4, X + 11, poleTop + 4);

    // Bow on the right. Its limbs flex on release, and the string snaps forward then draws back again.
    const bx = X + 14,
      by = yA - 9 + Math.sin(time * 1.3 + seed) * 0.4;
    const bend = 4.5 - 2.2 * rc;
    const bow = [];
    for (let k = -4; k <= 4; k++) {
      const u = k / 4;
      bow.push({ x: bx + bend * (1 - u * u), y: by + u * 11 });
    }
    g.lineStyle(2.2, 0x6b4a25, 1).strokePoints(bow, false);
    const nock = bx - 1 - 5 * (1 - rc);
    g.lineStyle(0.8, 0xf2f2e6, 0.85)
      .lineBetween(bx, by - 11, nock, by)
      .lineBetween(nock, by, bx, by + 11);
    if (rc < 0.5) {
      // nocked arrow
      g.lineStyle(1, 0x5a3b1e, 1).lineBetween(nock, by, nock + 14, by);
      g.fillStyle(0xc9d1da, 1).fillTriangle(nock + 14, by, nock + 11, by - 2, nock + 11, by + 2);
      g.fillStyle(0xf2f2e6, 1).fillTriangle(nock, by, nock + 3, by - 2, nock + 3, by + 2);
    }
    if (rc > 0.15) g.fillStyle(0xfff1b0, rc * 0.8).fillCircle(bx + bend, by, 2 + 4 * rc);
    if (has('A2')) {
      // Marksman: brass sight above the bow, with a glint
      const glint = 0.5 + 0.5 * Math.sin(time * 4 + seed);
      g.fillStyle(0xd9a83c, 1).fillRect(bx - 1, by - 15, 2.5, 6);
      g.fillStyle(0xffffff, 0.4 + 0.6 * glint).fillCircle(bx, by - 15, 1 + glint);
    }
    if (has('B2')) {
      // Volley: a leather quiver of arrows on the left
      g.lineStyle(5, 0x6b4a25, 1).lineBetween(X - 13, yA - 1, X - 17, yA - 19);
      g.lineStyle(1.2, 0x5a3b1e, 1)
        .lineBetween(X - 17, yA - 19, X - 19, yA - 29)
        .lineBetween(X - 16, yA - 19, X - 14, yA - 30);
      g.fillStyle(0xf2f2e6, 1)
        .fillCircle(X - 19, yA - 30, 1.8)
        .fillCircle(X - 14, yA - 31, 1.8);
    }
  }

  // The barrel(s) on the turret, aimed by t.aim, with muzzle flash and smoke. 2D on top of the baked turret.
  function barrels(g, bx, by, t, has, rc) {
    const aims = has('B2') ? [-0.22, 0.22, 0] : [0];
    const bronze = has('A2') ? 0xc07a38 : 0xa8622c;
    for (const da of aims) {
      const a = t.aim + da;
      const vx = Math.cos(a) * 20,
        vy = Math.sin(a) * 13;
      const L = Math.sqrt(vx * vx + vy * vy) || 1;
      const nx = -vy / L,
        ny = vx / L;
      const sx = bx - (vx / L) * rc * 3,
        sy = by - (vy / L) * rc * 3; // breech kicks back on firing
      const ex = sx + vx,
        ey = sy + vy;
      const w0 = (has('A2') ? 6 : 5) * (da === 0 ? 1 : 0.8),
        w1 = (has('A2') ? 4.6 : 3.8) * (da === 0 ? 1 : 0.8);
      g.fillStyle(bronze, 1).fillPoints(
        [
          { x: sx + nx * w0, y: sy + ny * w0 },
          { x: ex + nx * w1, y: ey + ny * w1 },
          { x: ex - nx * w1, y: ey - ny * w1 },
          { x: sx - nx * w0, y: sy - ny * w0 },
        ],
        true,
      );
      g.lineStyle(1.5, 0xf0b070, 0.8).lineBetween(
        sx + nx * w0 * 0.5,
        sy + ny * w0 * 0.5,
        ex + nx * w1 * 0.5,
        ey + ny * w1 * 0.5,
      );
      g.lineStyle(1.5, 0x5a3010, 0.7).lineBetween(
        sx - nx * w0 * 0.6,
        sy - ny * w0 * 0.6,
        ex - nx * w1 * 0.6,
        ey - ny * w1 * 0.6,
      );
      const bandCol = has('A3') ? 0xd9a83c : 0x3a3f46;
      for (const f of [0.22, 0.5, 0.78]) {
        // iron (or gold) hoops
        const cx = sx + vx * f,
          cy = sy + vy * f,
          hw = w0 + (w1 - w0) * f + 0.6;
        g.lineStyle(2, bandCol, 1).lineBetween(cx + nx * hw, cy + ny * hw, cx - nx * hw, cy - ny * hw);
      }
      g.fillStyle(0x1a1410, 1).fillEllipse(ex, ey, w1 * 1.8, w1 * 1.2); // bore
      if (rc > 0.1) {
        // muzzle flash on firing
        const fl = 6 + 9 * rc;
        g.fillStyle(0xffd34d, rc * 0.9).fillTriangle(
          ex,
          ey - nx * 3 * rc,
          ex + (vx / L) * fl,
          ey + (vy / L) * fl,
          ex + nx * 3 * rc,
          ey + ny * 3 * rc,
        );
        g.fillStyle(0xfff6d0, rc).fillCircle(ex, ey, 2 + 3 * rc);
      }
    }
    if (rc < 0.95) {
      // smoke puffs rising from the muzzle after a shot
      for (let i = 0; i < 3; i++) {
        const age = 1 - rc + i * 0.22;
        if (age >= 1) continue;
        g.fillStyle(0xb9bcc6, (1 - age) * 0.35).fillCircle(bx + 14 + age * 10, by - 10 - age * 14, 2 + age * 4);
      }
    }
    g.fillStyle(0x2b2f35, 1).fillCircle(bx, by, 5);
    g.fillStyle(0x6b717c, 1).fillCircle(bx - 1, by - 1, 2.4);
  }

  // ---------- cannon: a wooden carriage on iron wheels, with a bronze barrel that is banded and aimed ----------
  function cannon(g, X, Y, t, time, has) {
    const rc = t.recoil || 0,
      seed = t.x || 0;
    const top = Y - 3;
    castShadow(g, X, top, 22, 14, 22, 0.2);
    const spin = time * 0.5 + rc * 3 + seed;
    const wy = top - 4.5;
    for (const wx of [X - 12, X + 12]) {
      // wheels, drawn behind the deck
      g.fillStyle(0x2e2a28, 1).fillEllipse(wx, wy, 12, 10);
      g.lineStyle(1.6, has('A3') ? 0xd9a83c : 0x6b717c, 1).strokeEllipse(wx, wy, 12, 10);
      g.lineStyle(1, WHEEL_TONES[tileVar(t, WHEEL_TONES.length)], 0.9);
      for (let k = 0; k < 4; k++) {
        const a = spin + (k * Math.PI) / 2;
        g.lineBetween(wx, wy, wx + Math.cos(a) * 5, wy + Math.sin(a) * 4);
      }
    }
    const yD = box(g, X, top, 24, 16, 4, 0x8a5e36, 0x5a3b20, 0xa27a4f, { planks: true });
    const yG = box(g, X, yD, 16, 12, 6, 0x9aa1ab, 0x4f5660, 0xb4bac4); // iron cradle
    if (has('R')) {
      // Reinforced: rivets on the cradle and iron bands on the deck
      g.fillStyle(0xc9ced6, 1);
      for (const rx of [-5, 0, 5]) g.fillCircle(X + rx, yG + 3, 1);
      band(g, X, yD - 2, 24, 16, 0x3a3f46, 1, 1.6);
    }
    if (has('A3')) g.fillStyle(0xd9a83c, 1).fillRect(X - 8, yG - 2, 16, 1.6);

    barrels(g, X, yG - 5, t, has, rc);
    if (has('B3')) {
      // Carpet: gold-tipped shells stacked on the deck
      for (const k of [0, 1, 2]) {
        g.fillStyle(0xd9a83c, 1).fillEllipse(X + 18, yD - 2 - k * 3, 6, 4.5);
        g.fillStyle(0xffe9a0, 1).fillCircle(X + 18, yD - 4 - k * 3, 1.2);
      }
    }
  }

  // ---------- frost: a faceted ice crystal on a frosted stone cup ----------
  function frost(g, X, Y, t, time, has) {
    const rc = t.recoil || 0,
      seed = t.x || 0;
    const top = Y - 3;
    castShadow(g, X, top, 14, 12, 50, 0.18);
    const pulse = 0.5 + 0.5 * Math.sin(time * 3 + seed);
    const yP = box(g, X, top, 22, 18, 8, 0x8fb7c9, 0x5d7f91, 0xc4e4f0, { courses: 3 });
    const yQ = box(g, X, yP, 14, 12, 5, 0x9fd0e2, 0x4a7388, 0xd4eef8);
    g.fillStyle(0xf2fbff, 0.9);
    for (const sx of [-4, 0, 4]) g.fillCircle(X + sx, yQ - 1, 1.6); // snow on the rim
    if (has('B3')) {
      // Permafrost: icicles hanging off the plinth
      g.fillStyle(0xd9f4ff, 0.85);
      for (let i = -2; i <= 2; i++) g.fillTriangle(X + i * 5 - 2, yP, X + i * 5 + 2, yP, X + i * 5, yP + 5);
    }
    const H = has('B3') ? 52 : 45;
    const rx = has('A2') ? 10 : 8.5;
    const tipY = yQ - H,
      eqY = yQ - H * 0.42,
      botY = yQ - 1,
      ry = rx * 0.34;

    // Frost aura and a ring of rime on the ground around the cup.
    g.fillStyle(0x9fe3ff, 0.1 + 0.1 * pulse).fillCircle(X, eqY, 22 + 3 * pulse);
    g.lineStyle(1, 0xcff6ff, 0.35 + 0.3 * pulse).strokeEllipse(X, yQ, 34, 10);
    if (has('A3')) {
      // Shatter: a cracked ice shell round the crystal
      const s = 0.95 + 0.05 * pulse,
        sh = [];
      for (let i = 0; i < 6; i++) {
        const a = time * 0.2 + (i * Math.PI) / 3;
        sh.push({ x: X + Math.cos(a) * (rx + 7) * s, y: eqY + Math.sin(a) * (rx + 7) * s * 0.4 });
      }
      g.fillStyle(0xcff6ff, 0.14).fillPoints(sh, true);
      g.lineStyle(1.2, 0xcff6ff, 0.7).strokePoints(sh, true);
      g.lineStyle(1, 0xffffff, 0.7)
        .lineBetween(X - 5, eqY - 6, X + 1, eqY)
        .lineBetween(X + 1, eqY, X + 6, eqY + 4);
    }

    // The crystal is a hexagonal double pyramid turning slowly. Only its front facets are drawn.
    const th = time * 0.45 + seed;
    const eq = [];
    for (let i = 0; i < 6; i++) {
      const a = th + (i * Math.PI) / 3;
      eq.push({ x: X + rx * Math.cos(a), y: eqY + ry * Math.sin(a), a });
    }
    for (let i = 0; i < 6; i++) {
      const a0 = eq[i],
        a1 = eq[(i + 1) % 6];
      const m = a0.a + Math.PI / 6;
      if (Math.sin(m) <= 0) continue;
      const b = 0.5 - 0.5 * Math.cos(m); // 1 = faces the upper-left light
      const col = mix(0x3f86ad, 0xe4f8ff, b);
      g.fillStyle(col, 1).fillTriangle(X, tipY, a0.x, a0.y, a1.x, a1.y);
      g.fillStyle(mix(col, 0x5fa9c9, 0.45), 1).fillTriangle(X, botY, a0.x, a0.y, a1.x, a1.y);
      g.lineStyle(0.8, 0xffffff, 0.5).lineBetween(X, tipY, a0.x, a0.y).lineBetween(a0.x, a0.y, a1.x, a1.y);
    }
    const sweep = (time * 0.6 + seed * 0.1) % 1; // a glint climbs the crystal
    const gy = tipY + (botY - tipY) * sweep;
    g.lineStyle(2, 0xffffff, 0.55 * (1 - Math.abs(sweep - 0.5) * 2)).lineBetween(X - 3, gy + 3, X + 3, gy - 3);

    if (rc > 0.02) {
      // Fire: a white core and an expanding frost ripple
      const rr = 10 + (1 - rc) * 30;
      g.lineStyle(2, 0xcff6ff, rc * 0.8).strokeEllipse(X, yQ, rr * 2, rr * 0.6);
      g.fillStyle(0xffffff, rc * 0.6).fillCircle(X, eqY, 3 + 6 * rc);
    }
    if (has('R')) {
      // Chill: shards round the base
      g.fillStyle(0xbff0ff, 0.95);
      g.fillTriangle(X - 12, yQ + 1, X - 8, yQ - 9, X - 4, yQ + 1);
      g.fillTriangle(X + 5, yQ + 1, X + 9, yQ - 11, X + 13, yQ + 1);
    }
    if (has('A2')) {
      // Deep Freeze: a spiked crown on the cup
      g.fillStyle(0xd9f4ff, 0.95);
      for (let i = -2; i <= 2; i++) {
        const cx = X + i * 3.5,
          ty = yQ - 4 - (2 - Math.abs(i)) * 2.5;
        g.fillTriangle(cx - 1.6, yQ - 1, cx + 1.6, yQ - 1, cx, ty);
      }
    }
    if (has('B2')) {
      // Blizzard: snowflakes orbiting
      g.fillStyle(0xffffff, 0.9);
      for (let i = 0; i < 4; i++) {
        const a = time * 1.6 + (i * Math.PI) / 2;
        g.fillCircle(X + Math.cos(a) * 22, eqY + Math.sin(a) * 7, 1.8);
      }
    }
  }

  // ---------- fire: a fluted stone column, a smouldering iron brazier and tall flame tongues ----------
  function fire(g, X, Y, t, time, has) {
    const rc = t.recoil || 0,
      seed = t.x || 0;
    const top = Y - 3;
    const glow = 0.5 + 0.5 * Math.sin(time * 7 + seed * 3);
    const hot = has('A3') ? 0xc0231b : has('A2') ? 0xff4a1c : 0xff7a3d;
    castShadow(g, X, top, 14, 12, 42, 0.2);
    if (has('B3')) {
      // Brand: a rune obelisk behind the brazier
      const yO = box(g, X - 15, top, 8, 8, 30, 0x4a4038, 0x30291f, 0x5e5247, { courses: 5 });
      for (let k = 0; k < 3; k++) g.fillStyle(0xff7a3d, 0.5 + 0.5 * glow).fillRect(X - 19, yO + 6 + k * 7, 2, 3);
    }
    const yPil = box(g, X, top, 14, 12, 16, 0x8a8074, 0x574e45, 0xa29888, { planks: true });
    const yBowl = box(g, X, yPil, 22, 14, 4, 0x5c534a, 0x2e2925, 0x6b6258);
    g.fillStyle(0x3a0c06, 1).fillEllipse(X, yBowl, 18, 6);
    g.fillStyle(hot, 0.5 + 0.4 * glow).fillEllipse(X, yBowl - 1, 14, 4);
    if (has('R')) g.lineStyle(2, 0x8a8f96, 1).strokeEllipse(X, yBowl, 22, 9); // Kindle: iron rim
    if (has('A3')) {
      // Hellfire: horns on the bowl
      g.fillStyle(0x2a2622, 1)
        .fillTriangle(X - 11, yBowl, X - 15, yBowl - 11, X - 7, yBowl - 1)
        .fillTriangle(X + 11, yBowl, X + 15, yBowl - 11, X + 7, yBowl - 1);
    }
    g.fillStyle(hot, 0.1 + 0.12 * glow).fillCircle(X, yBowl - 10, 22 + 3 * glow);
    g.fillStyle(0xffb36b, 0.12).fillCircle(X, yBowl - 10, 12);

    // Flames: each tongue flickers out of phase. A shot makes them flare up.
    const n = has('A2') ? 5 : 3;
    const flare = 1 + 0.8 * rc;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 6;
      const fl = 0.8 + 0.2 * Math.sin(time * 13 + i * 2.1 + seed);
      const h = (15 + 5 * Math.sin(time * 9 + i * 1.7 + seed) + (has('A3') ? 6 : 0)) * fl * flare;
      const sway = Math.sin(time * 6 + i) * 1.5;
      flame(g, X + off, yBowl - 1, h, 9, sway, hot, has('A3') ? 0x3a0a08 : 0xffe27a, 0.55);
    }
    if (rc > 0.02) {
      // sparks thrown out by the flare
      g.fillStyle(0xffd27a, rc * 0.9);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + 0.3,
          r = (1 - rc) * 18 + 2;
        g.fillCircle(X + Math.cos(a) * r, yBowl - 8 + Math.sin(a) * r * 0.6 - (1 - rc) * 6, 1.4);
      }
    }
    // Embers rising from the brazier.
    const ec = has('B2') ? 10 : 5;
    g.fillStyle(0xffb347, 1);
    for (let i = 0; i < ec; i++) {
      const ph = (time * 0.45 + i / ec + seed * 0.13) % 1;
      const ex = X + Math.sin(i * 2.7 + ph * 5) * (3 + ph * 7);
      const ey = yBowl - 6 - ph * 30;
      g.setAlpha ? null : null;
      g.fillStyle(has('B2') ? 0xffd27a : 0xffb347, (1 - ph) * 0.9).fillCircle(
        ex,
        ey,
        (has('B2') ? 1.7 : 1.3) * (1 - ph * 0.6),
      );
    }
  }

  // ---------- lightning: a copper-coiled Tesla pylon with a crackling orb ----------
  function lightning(g, X, Y, t, time, has) {
    const rc = t.recoil || 0,
      seed = t.x || 0;
    const top = Y - 3;
    const flick = 0.6 + 0.4 * Math.sin(time * 19 + seed * 7) * Math.sin(time * 5 + t.y);
    castShadow(g, X, top, 14, 12, 54, 0.2);
    const yB = box(g, X, top, 16, 14, 6, 0x5b5470, 0x3c3550, 0x736b8c, { courses: 3 });
    const tipY = yB - 50;
    // Tapered pylon: lit left, dark right.
    g.fillStyle(0x6a6284, 1).fillPoints(
      [
        { x: X - 5.5, y: yB },
        { x: X, y: tipY },
        { x: X, y: yB + 1 },
      ],
      true,
    );
    g.fillStyle(0x433b5c, 1).fillPoints(
      [
        { x: X, y: tipY },
        { x: X + 5.5, y: yB },
        { x: X, y: yB + 1 },
      ],
      true,
    );
    // Coils: wire rings that get narrower up the pylon. A charge pulse travels up them.
    for (let k = 0; k < 4; k++) {
      const cy = yB - 8 - k * 8;
      const hwid = 5.5 * (1 - (yB - cy) / (yB - tipY)) + 1.5;
      const b = 0.5 + 0.5 * Math.sin(time * 7 - k * 0.9);
      const col = has('R') ? 0xd08a4a : 0xc8d0dc;
      g.lineStyle(has('R') ? 2.2 : 1.1, col, 0.55 + 0.45 * b);
      g.beginPath();
      g.arc(X, cy, hwid, 0, Math.PI, false);
      g.strokePath();
      g.lineStyle(1, col, 0.3);
      g.beginPath();
      g.arc(X, cy, hwid, Math.PI, Math.PI * 2, false);
      g.strokePath();
    }
    if (has('B2')) {
      // Conductor: copper wire wound up the pylon
      g.lineStyle(1, 0xe0a060, 0.9);
      for (let i = 0; i < 5; i++) g.lineBetween(X - 4, yB - 6 - i * 9, X + 4, yB - 11 - i * 9);
    }
    if (has('A2')) {
      // Storm: a second, smaller rod
      g.fillStyle(0x5b5470, 1).fillRect(X + 9, yB - 26, 3, 20);
      g.fillStyle(0xfff06b, 0.6 * flick).fillCircle(X + 10.5, yB - 28, 3.5);
    }
    // Orb at the tip, with a pulsing halo and sparks circling it.
    const oy = tipY - 4;
    g.fillStyle(0xfff06b, 0.08).fillCircle(X, oy, 24);
    g.fillStyle(0xfff06b, 0.22 * flick).fillCircle(X, oy, has('A3') ? 19 : 16);
    g.fillStyle(0xfff06b, flick).fillCircle(X, oy, 6);
    g.fillStyle(0xffffff, 0.9).fillCircle(X - 1, oy - 1, 2);
    for (let i = 0; i < 3; i++) {
      const a = time * 4 + (i * Math.PI * 2) / 3 + seed;
      g.fillStyle(0xfff06b, 0.9).fillCircle(X + Math.cos(a) * 10, oy + Math.sin(a) * 5, 1.4);
    }
    if (has('B3')) g.lineStyle(2, 0xffd34d, 0.5 + 0.5 * flick).strokeCircle(X, oy, 11); // Thunderlord: gold ring
    if (rc > 0.02) {
      // a discharge flash
      g.fillStyle(0xffffff, rc * 0.5).fillCircle(X, oy, 8 + 12 * rc);
      g.lineStyle(2, 0xfff06b, rc).strokePoints(jag(X, oy, X + 24, yB - 6, Math.floor(time * 30) + 3), false);
    }
    // Crackling arcs to the side points, re-drawn with fresh jitter each frame.
    const frame = Math.floor(time * 12);
    const arcs = has('A3') ? 3 : 1;
    for (let i = 0; i < arcs; i++) {
      const tx = X + (i % 2 ? 12 : -12),
        ty = yB - 22 - i * 8;
      g.lineStyle(1.2, 0xfff06b, 0.5 + 0.5 * flick).strokePoints(jag(X, oy, tx, ty, frame + i), false);
    }
  }

  // Winter only: a few warm lights strung over the tower, twinkling out of phase.
  function stringLights(g, X, Y, time, seed) {
    const cols = [0xff5a4a, 0x7fe08a, 0xffd34d, 0x9fd8ff];
    for (let i = 0; i < 4; i++) {
      const x = X + (i - 1.5) * 9,
        y = Y - 30 + 2.2 * (i - 1.5) * (i - 1.5);
      const tw = 0.45 + 0.55 * Math.sin(time * 5 + i * 2.1 + seed);
      g.fillStyle(cols[i], 0.35 * tw).fillCircle(x, y, 3.2);
      g.fillStyle(cols[i], 0.5 + 0.5 * tw).fillCircle(x, y, 1.5);
    }
  }

  // Pips, the tier glow and winter lights. Drawn after the tower on both paths.
  function chrome(g, X, Y, t, time, winter) {
    if (t.nodes && t.nodes.length) {
      const col = t.nodes.some((n) => n[0] === 'B')
        ? 0xffd34d
        : t.nodes.some((n) => n[0] === 'A')
          ? 0xbfd7ff
          : 0xffffff;
      g.fillStyle(col, 0.12).fillEllipse(X, Y - 6, 46, 20);
    }
    if (winter) stringLights(g, X, Y, time, t.x || 0);
    // Upgrade pips: white = shared first upgrade, silver = branch A, gold = branch B.
    if (t.nodes) {
      t.nodes.forEach((id, i) => {
        const col = id === 'R' ? 0xffffff : id[0] === 'A' ? 0xbfd7ff : 0xffd34d;
        g.fillStyle(col, 1)
          .fillCircle(X - 9 + i * 9, Y + 7, 4.2)
          .lineStyle(1, 0x0c1a0e, 0.9)
          .strokeCircle(X - 9 + i * 9, Y + 7, 4.2);
      });
    }
  }

  // The overlay anchors when TowerRender has the baked sprite for this tower and tier and the game draws it.
  // Otherwise null, and draw() keeps the full 2D art.
  function bakedAnchors(t, has) {
    if (typeof TowerRender === 'undefined' || !TowerRender.useBaked) return null;
    const tier = TowerRender.keyOf(['R', 'A2', 'A3', 'B2', 'B3'].filter((id) => has(id)));
    if (!TowerRender.ready(t.key, tier)) return null;
    return TowerRender.anchors(t.key, tier);
  }

  // Draws one tower standing with its base centre at (X, Y). has(id) tells whether an upgrade node is owned;
  // when it is omitted, it is read from t.nodes. winter adds the string lights.
  function draw(g, X, Y, t, time, has, winter) {
    if (typeof has !== 'function') {
      const ns = t.nodes || [];
      has = (id) => ns.includes(id);
    }
    const A = bakedAnchors(t, has);
    if (A) {
      overlay(g, X, Y, t, time, has, A);
    } else {
      plinth(g, X, Y);
      if (t.key === 'archer') archer(g, X, Y, t, time, has);
      else if (t.key === 'cannon') cannon(g, X, Y, t, time, has);
      else if (t.key === 'frost') frost(g, X, Y, t, time, has);
      else if (t.key === 'fire') fire(g, X, Y, t, time, has);
      else lightning(g, X, Y, t, time, has);
    }
    chrome(g, X, Y, t, time, winter);
  }

  // ---------- baked path: TowerRender's sprite holds the static 3D body; these are the parts that move ----------
  // A holds screen offsets (from the base centre) of the anchors in TowerRender.anchors().
  function overlay(g, X, Y, t, time, has, A) {
    const rc = t.recoil || 0,
      seed = t.x || 0;
    if (t.key === 'archer') overlayArcher(g, X, Y, time, has, A, rc, seed, t);
    else if (t.key === 'cannon') overlayCannon(g, X, Y, t, time, has, A, rc, seed);
    else if (t.key === 'frost') overlayFrost(g, X, Y, time, has, A, rc, seed);
    else if (t.key === 'fire') overlayFire(g, X, Y, time, has, A, rc, seed);
    else overlayLightning(g, X, Y, t, time, has, A, rc, seed);
  }

  function overlayArcher(g, X, Y, time, has, A, rc, seed, t) {
    const px = X + A.pole.dx,
      py = Y + A.pole.dy; // flag pole top
    const fc = has('B3') ? 0xf2c14e : has('A3') ? 0xb8414f : FLAG_COLOURS[tileVar(t, FLAG_COLOURS.length)];
    const flag = [];
    for (let i = 0; i <= 3; i++) {
      const off = Math.sin(time * 7 + seed + i * 0.9) * (0.4 + i * 0.9);
      flag.push({ x: px + 1 + i * 3, y: py + 0.5 + off * 0.4 });
    }
    for (let i = 3; i >= 0; i--) {
      const off = Math.sin(time * 7 + seed + i * 0.9) * (0.4 + i * 0.9);
      flag.push({ x: px + 1 + i * 3, y: py + 8 + off });
    }
    g.fillStyle(fc, 1).fillPoints(flag, true);
    if (has('A3'))
      g.lineStyle(1.2, 0xffe0e0, 0.85)
        .strokeCircle(px + 7, py + 4, 3.5)
        .lineBetween(px + 3, py + 4, px + 11, py + 4);
    if (has('B3')) {
      // Storm: wind swirls round the roof
      const ax = X + A.apex.dx,
        ay = Y + A.apex.dy + 6,
        sw = (time * 2) % (Math.PI * 2);
      g.lineStyle(1.5, 0xcfe9ff, 0.7);
      g.beginPath();
      g.arc(ax, ay, 19, sw, sw + 1.2, false);
      g.strokePath();
      g.beginPath();
      g.arc(ax, ay, 25, sw + 2.5, sw + 3.6, false);
      g.strokePath();
    }
    // The bow string snaps forward on release, and an arrow is nocked while it draws back.
    const bx = X + A.bow.dx,
      by = Y + A.bow.dy + Math.sin(time * 1.3 + seed) * 0.4;
    const nock = bx - 1 - 5 * (1 - rc);
    g.lineStyle(0.8, 0xf2f2e6, 0.85)
      .lineBetween(bx, by - 9.5, nock, by)
      .lineBetween(nock, by, bx, by + 9.5);
    if (rc < 0.5) {
      g.lineStyle(1, 0x5a3b1e, 1).lineBetween(nock, by, nock + 14, by);
      g.fillStyle(0xc9d1da, 1).fillTriangle(nock + 14, by, nock + 11, by - 2, nock + 11, by + 2);
      g.fillStyle(0xf2f2e6, 1).fillTriangle(nock, by, nock + 3, by - 2, nock + 3, by + 2);
    }
    if (rc > 0.15) g.fillStyle(0xfff1b0, rc * 0.8).fillCircle(bx + 3, by, 2 + 4 * rc);
    if (has('A2')) {
      // Marksman: the sight glints
      const glint = 0.5 + 0.5 * Math.sin(time * 4 + seed);
      g.fillStyle(0xffffff, 0.4 + 0.6 * glint).fillCircle(bx, by - 13.9, 1 + glint);
    }
  }

  function overlayCannon(g, X, Y, t, time, has, A, rc, seed) {
    const spin = time * 0.5 + rc * 3 + seed;
    for (const p of [A.wl, A.wr]) {
      // spokes turn in the wheels
      const wx = X + p.dx,
        wy = Y + p.dy;
      g.lineStyle(1, WHEEL_TONES[tileVar(t, WHEEL_TONES.length)], 0.9);
      for (let k = 0; k < 4; k++) {
        const a = spin + (k * Math.PI) / 2;
        g.lineBetween(wx, wy, wx + Math.cos(a) * 6.5, wy + Math.sin(a) * 5.5);
      }
    }
    barrels(g, X + A.pivot.dx, Y + A.pivot.dy, t, has, rc);
  }

  function overlayFrost(g, X, Y, time, has, A, rc, seed) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 3 + seed),
      rx = has('A2') ? 10 : 8.5;
    const eq = [X + A.eq.dx, Y + A.eq.dy],
      tip = [X + A.tip.dx, Y + A.tip.dy],
      bot = [X + A.bot.dx, Y + A.bot.dy];
    const cup = [X + A.cupTop.dx, Y + A.cupTop.dy];
    g.fillStyle(0x9fe3ff, 0.1 + 0.1 * pulse).fillCircle(eq[0], eq[1], 22 + 3 * pulse);
    g.lineStyle(1, 0xcff6ff, 0.35 + 0.3 * pulse).strokeEllipse(cup[0], cup[1], 34, 10);
    if (has('A3')) {
      // Shatter: a cracked ice shell round the crystal
      const s = 0.95 + 0.05 * pulse,
        sh = [];
      for (let i = 0; i < 6; i++) {
        const a = time * 0.2 + (i * Math.PI) / 3;
        sh.push({ x: eq[0] + Math.cos(a) * (rx + 7) * s, y: eq[1] + Math.sin(a) * (rx + 7) * s * 0.4 });
      }
      g.fillStyle(0xcff6ff, 0.14).fillPoints(sh, true);
      g.lineStyle(1.2, 0xcff6ff, 0.7).strokePoints(sh, true);
    }
    const sweep = (time * 0.6 + seed * 0.1) % 1; // a glint climbs the crystal
    const gy = tip[1] + (bot[1] - tip[1]) * sweep;
    g.lineStyle(2, 0xffffff, 0.55 * (1 - Math.abs(sweep - 0.5) * 2)).lineBetween(eq[0] - 3, gy + 3, eq[0] + 3, gy - 3);
    if (rc > 0.02) {
      // Fire: a white core and an expanding frost ripple
      const rr = 10 + (1 - rc) * 30;
      g.lineStyle(2, 0xcff6ff, rc * 0.8).strokeEllipse(cup[0], cup[1], rr * 2, rr * 0.6);
      g.fillStyle(0xffffff, rc * 0.6).fillCircle(eq[0], eq[1], 3 + 6 * rc);
    }
    if (has('B2')) {
      // Blizzard: snowflakes orbiting
      g.fillStyle(0xffffff, 0.9);
      for (let i = 0; i < 4; i++) {
        const a = time * 1.6 + (i * Math.PI) / 2;
        g.fillCircle(eq[0] + Math.cos(a) * 22, eq[1] + Math.sin(a) * 7, 1.8);
      }
    }
  }

  function overlayFire(g, X, Y, time, has, A, rc, seed) {
    const glow = 0.5 + 0.5 * Math.sin(time * 7 + seed * 3);
    const hot = has('A3') ? 0xc0231b : has('A2') ? 0xff4a1c : 0xff7a3d;
    const cx = X + A.coals.dx,
      yBowl = Y + A.coals.dy;
    g.fillStyle(hot, 0.2 + 0.3 * glow).fillEllipse(cx, yBowl - 1, 16, 5); // the coal bed flickers
    // Flames: each tongue flickers out of phase. A shot makes them flare up.
    const n = has('A2') ? 5 : 3;
    const flare = 1 + 0.8 * rc;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 6;
      const fl = 0.8 + 0.2 * Math.sin(time * 13 + i * 2.1 + seed);
      const h = (15 + 5 * Math.sin(time * 9 + i * 1.7 + seed) + (has('A3') ? 6 : 0)) * fl * flare;
      const sway = Math.sin(time * 6 + i) * 1.5;
      flame(g, cx + off, yBowl - 1, h, 9, sway, hot, has('A3') ? 0x3a0a08 : 0xffe27a, 0.55);
    }
    if (rc > 0.02) {
      // sparks thrown out by the flare
      g.fillStyle(0xffd27a, rc * 0.9);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + 0.3,
          r = (1 - rc) * 18 + 2;
        g.fillCircle(cx + Math.cos(a) * r, yBowl - 8 + Math.sin(a) * r * 0.6 - (1 - rc) * 6, 1.4);
      }
    }
    // Embers rising from the brazier.
    const ec = has('B2') ? 10 : 5;
    for (let i = 0; i < ec; i++) {
      const ph = (time * 0.45 + i / ec + seed * 0.13) % 1;
      const ex = cx + Math.sin(i * 2.7 + ph * 5) * (3 + ph * 7);
      const ey = yBowl - 6 - ph * 30;
      g.fillStyle(has('B2') ? 0xffd27a : 0xffb347, (1 - ph) * 0.9).fillCircle(
        ex,
        ey,
        (has('B2') ? 1.7 : 1.3) * (1 - ph * 0.6),
      );
    }
  }

  function overlayLightning(g, X, Y, t, time, has, A, rc, seed) {
    const flick = 0.6 + 0.4 * Math.sin(time * 19 + seed * 7) * Math.sin(time * 5 + t.y);
    const ox = X + A.orb.dx,
      oy = Y + A.orb.dy;
    g.fillStyle(0xfff06b, 0.22 * flick).fillCircle(ox, oy, has('A3') ? 19 : 16);
    g.fillStyle(0xfff06b, 0.35 * flick).fillCircle(ox, oy, 5);
    for (let i = 0; i < 3; i++) {
      // sparks circling the orb
      const a = time * 4 + (i * Math.PI * 2) / 3 + seed;
      g.fillStyle(0xfff06b, 0.9).fillCircle(ox + Math.cos(a) * 10, oy + Math.sin(a) * 5, 1.4);
    }
    if (has('B3')) g.lineStyle(2, 0xffd34d, 0.5 + 0.5 * flick).strokeCircle(ox, oy, 11); // Thunderlord: gold ring
    if (rc > 0.02) {
      // a discharge flash
      g.fillStyle(0xffffff, rc * 0.5).fillCircle(ox, oy, 8 + 12 * rc);
      g.lineStyle(2, 0xfff06b, rc).strokePoints(jag(ox, oy, X + 24, Y - 14, Math.floor(time * 30) + 3), false);
    }
    // Crackling arcs to the side points, re-drawn with fresh jitter each frame.
    const frame = Math.floor(time * 12);
    const arcs = has('A3') ? 3 : 1;
    for (let i = 0; i < arcs; i++) {
      const p = i % 2 ? A.arcR : A.arcL;
      const tx = X + p.dx,
        ty = Y + p.dy - 8 * i;
      g.lineStyle(1.2, 0xfff06b, 0.5 + 0.5 * flick).strokePoints(jag(ox, oy, tx, ty, frame + i), false);
    }
  }

  return { draw, archer, cannon, frost, fire, lightning, castShadow, box, roof, plinth };
})();
