// UI kit, second half: the materials of the HUD (walnut and brass, warm paper), more icons, the pictures of boons, quick
// numbers without text rebuilds, and the scene helpers every HUD part shares: where a map point is on the screen, which
// parts of the screen belong to the interface, and small follow-the-map labels.
// UIK itself (panels, buttons, text) is in ui.js; this file adds to it.
'use strict';

(() => {
  const { PAD, rr, lin, rad, rgba, ICONS, starPath, flake, shadow, bake } = UIK;
  // Ink for warm paper, the counterpart of UI.ink and UI.sub on dark wood.
  UIK.PAPER = { ink: '#3b2413', sub: '#7b5a35', good: '#3f7a22', bad: '#b03a22', accent: '#a5600f', line: 0xb08a54 };

  // The same few random numbers on every paint, so a panel painted again looks the same.
  const dice = (n) => {
    let a = n | 0;
    return () => {
      a = (a * 1664525 + 1013904223) | 0;
      return (a >>> 8) / 16777216;
    };
  };
  const brass = (x, y0, y1, a = 1) =>
    lin(x, y0, y1, [
      [0, `rgba(250,222,150,${a})`],
      [0.25, `rgba(205,152,72,${a})`],
      [0.7, `rgba(132,86,34,${a})`],
      [1, `rgba(190,138,62,${a})`],
    ]);

  // Walnut board with a brass rim. accent: a glow in that colour at the upper left (behind a tower picture).
  function woodPaint(x, L, T, w, h, r, o = {}) {
    const shape = () => rr(x, L, T, w, h, r),
      R = dice(w * 31 + h),
      a = o.alpha || 0.95;
    shadow(x, shape, 14, 5, 0.55);
    x.fillStyle = lin(x, T, T + h, [
      [0, `rgba(72,47,29,${a})`],
      [Math.min(1, 46 / h), `rgba(50,32,20,${a})`],
      [1, `rgba(34,21,13,${a})`],
    ]);
    shape();
    x.fill();
    x.save();
    shape();
    x.clip();
    for (let i = 0, y = T + 3; y < T + h; i++, y += 3 + R() * 6) {
      // grain
      x.strokeStyle = i % 3 ? `rgba(14,6,2,${0.1 + R() * 0.12})` : `rgba(255,205,140,${0.03 + R() * 0.035})`;
      x.lineWidth = 0.6 + R() * 1.1;
      const d = (R() - 0.5) * 7;
      x.beginPath();
      x.moveTo(L, y);
      x.bezierCurveTo(L + w * 0.3, y + d, L + w * 0.6, y - d, L + w, y + d * 0.4);
      x.stroke();
    }
    if (o.accent) {
      x.fillStyle = rad(x, L + (o.ax || 58), T + (o.ay || 66), o.ar || 110, [
        [0, rgba(o.accent, 0.4)],
        [0.5, rgba(o.accent, 0.14)],
        [1, rgba(o.accent, 0)],
      ]);
      x.fillRect(L, T, w, h);
    }
    x.fillStyle = lin(x, T, T + 10, [
      [0, 'rgba(255,232,190,0.2)'],
      [1, 'rgba(255,232,190,0)'],
    ]);
    x.fillRect(L, T, w, 10);
    x.restore();
    x.lineWidth = 1;
    x.strokeStyle = 'rgba(10,4,1,0.6)';
    rr(x, L + 2.5, T + 2.5, w - 5, h - 5, r - 2);
    x.stroke();
    x.lineWidth = 1.8;
    x.strokeStyle = o.rim ? rgba(o.rim, 0.95) : brass(x, T, T + h);
    rr(x, L + 0.9, T + 0.9, w - 1.8, h - 1.8, r - 0.5);
    x.stroke();
    if (o.rivets !== false && w > 120 && h > 70)
      for (const [a1, b1] of [
        [9, 9],
        [w - 9, 9],
        [9, h - 9],
        [w - 9, h - 9],
      ]) {
        x.fillStyle = 'rgba(8,3,1,0.55)';
        x.beginPath();
        x.arc(L + a1, T + b1 + 0.7, 2.7, 0, 7);
        x.fill();
        x.fillStyle = rad(x, L + a1 - 0.7, T + b1 - 0.8, 3, [
          [0, '#ffe7ae'],
          [0.5, '#c8933f'],
          [1, '#6d4517'],
        ]);
        x.beginPath();
        x.arc(L + a1, T + b1, 2.2, 0, 7);
        x.fill();
      }
  }
  // Warm paper: fibres, a darker worn edge, a thin ink frame.
  function paperPaint(x, L, T, w, h, r, o = {}) {
    const shape = () => rr(x, L, T, w, h, r),
      R = dice(w * 17 + h * 3);
    if (o.shadow !== false) shadow(x, shape, 12, 4, 0.5);
    x.fillStyle = lin(x, T, T + h, [
      [0, '#fbf0d6'],
      [0.5, '#f4e4c1'],
      [1, '#e9d2a4'],
    ]);
    shape();
    x.fill();
    x.save();
    shape();
    x.clip();
    for (let i = 0; i < (w * h) / 260; i++) {
      x.strokeStyle = R() < 0.5 ? 'rgba(150,108,56,0.1)' : 'rgba(255,255,255,0.2)';
      x.lineWidth = 0.7;
      const a = L + R() * w,
        b = T + R() * h;
      x.beginPath();
      x.moveTo(a, b);
      x.lineTo(a + (R() - 0.5) * 9, b + (R() - 0.5) * 5);
      x.stroke();
    }
    x.shadowColor = 'rgba(130,78,28,0.55)';
    x.shadowBlur = 14 * PX;
    x.lineWidth = 3;
    x.strokeStyle = 'rgba(140,90,40,0.5)';
    rr(x, L - 1.5, T - 1.5, w + 3, h + 3, r + 1.5);
    x.stroke();
    x.restore();
    x.lineWidth = 1.2;
    x.strokeStyle = o.rim ? rgba(o.rim, 1) : '#9a6c34';
    rr(x, L + 0.6, T + 0.6, w - 1.2, h - 1.2, r - 0.4);
    x.stroke();
    if (o.frame !== false && w > 90 && h > 60) {
      x.lineWidth = 0.8;
      x.strokeStyle = 'rgba(140,92,42,0.4)';
      rr(x, L + 4.5, T + 4.5, w - 9, h - 9, Math.max(2, r - 4));
      x.stroke();
    }
  }
  UIK.woodPaint = woodPaint;
  UIK.paperPaint = paperPaint;
  const skin = (tag, paint) => ({
    key: (scene, w, h, r = 12, o = {}) =>
      bake(
        scene,
        ['ui' + tag, Math.round(w), Math.round(h), r, JSON.stringify(o)].join('_'),
        w + PAD * 2,
        h + PAD * 2,
        (x) => paint(x, PAD, PAD, w, h, r, o),
      ),
  });
  const WOOD = skin('wood', woodPaint),
    PAPER = skin('paper', paperPaint);
  UIK.woodKey = WOOD.key;
  UIK.paperKey = PAPER.key;
  const lay =
    (key) =>
    (scene, x, y, w, h, r = 12, o = {}, depth = 0) =>
      scene.add
        .image(x - PAD, y - PAD, key(scene, w, h, r, o))
        .setOrigin(0)
        .setScale(1 / PX)
        .setDepth(depth);
  UIK.wood = lay(WOOD.key);
  UIK.paper = lay(PAPER.key);

  // ---------- icons ----------
  const L2 = (x, w, c) => {
    x.lineWidth = w;
    x.strokeStyle = c;
  };
  const poly = (x, p, close = true) => {
    x.beginPath();
    p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    if (close) x.closePath();
  };
  const disc = (x, a, b, r) => {
    x.beginPath();
    x.arc(a, b, r, 0, 7);
  };
  const leaf = (x, a, b, ang, l, c) => {
    x.save();
    x.translate(a, b);
    x.rotate(ang);
    x.fillStyle = c;
    x.beginPath();
    x.moveTo(0, 0);
    x.quadraticCurveTo(l * 0.5, -l * 0.42, l, 0);
    x.quadraticCurveTo(l * 0.5, l * 0.42, 0, 0);
    x.fill();
    x.restore();
  };
  Object.assign(ICONS, {
    fast(x, ink) {
      x.fillStyle = ink;
      for (const d of [-7, 1]) {
        poly(x, [
          [d - 1, -7],
          [d + 7, 0],
          [d - 1, 7],
        ]);
        x.fill();
      }
    },
    faster(x, ink) {
      x.fillStyle = ink;
      for (const d of [-10, -3.4, 3.2]) {
        poly(x, [
          [d - 0.5, -6.6],
          [d + 6.6, 0],
          [d - 0.5, 6.6],
        ]);
        x.fill();
      }
    },
    slowplay(x, ink) {
      x.fillStyle = ink;
      poly(x, [
        [-5, -7.6],
        [7.6, 0],
        [-5, 7.6],
      ]);
      x.fill();
    },
    auto(x, ink) {
      L2(x, 2.5, ink);
      x.beginPath();
      x.arc(0, 0, 7.6, -0.4, Math.PI * 1.45);
      x.stroke();
      x.fillStyle = ink;
      poly(x, [
        [3.2, -11.4],
        [4.2, -3.4],
        [-2.6, -7.4],
      ]);
      x.fill();
      poly(x, [
        [-2.4, -3.4],
        [3.6, 0],
        [-2.4, 3.4],
      ]);
      x.fill();
    },
    // four corners round a point: the normal view again
    frame(x, ink) {
      L2(x, 2.5, ink);
      for (let i = 0; i < 4; i++) {
        x.beginPath();
        x.moveTo(-8.4, -3);
        x.lineTo(-8.4, -8.4);
        x.lineTo(-3, -8.4);
        x.stroke();
        x.rotate(Math.PI / 2);
      }
      x.fillStyle = ink;
      x.beginPath();
      x.arc(0, 0, 2.4, 0, 7);
      x.fill();
    },
    bag(x, ink) {
      x.fillStyle = ink;
      x.beginPath();
      x.moveTo(-3.4, -4.6);
      x.bezierCurveTo(-11, 2, -10, 10, 0, 10);
      x.bezierCurveTo(10, 10, 11, 2, 3.4, -4.6);
      x.closePath();
      x.fill();
      poly(x, [
        [-4.6, -9.6],
        [-1.6, -8],
        [0, -10],
        [1.6, -8],
        [4.6, -9.6],
        [3, -5.8],
        [-3, -5.8],
      ]);
      x.fill();
    },
    skull(x, ink) {
      x.fillStyle = ink;
      x.beginPath();
      x.arc(0, -1.8, 8, Math.PI * 0.9, Math.PI * 0.1);
      x.lineTo(5, 4.4);
      x.lineTo(5, 9);
      x.lineTo(-5, 9);
      x.lineTo(-5, 4.4);
      x.closePath();
      x.moveTo(-0.9, -1.2);
      x.arc(-3.3, -1.2, 2.3, 0, Math.PI * 2, true);
      x.moveTo(5.6, -1.2);
      x.arc(3.3, -1.2, 2.3, 0, Math.PI * 2, true);
      x.fill('evenodd');
    },
    swords(x, ink) {
      L2(x, 2.3, ink);
      for (const s of [1, -1]) {
        x.beginPath();
        x.moveTo(-8 * s, -8.6);
        x.lineTo(6 * s, 6);
        x.moveTo(1.4 * s, 8.6);
        x.lineTo(8.4 * s, 1.6);
        x.moveTo(5.6 * s, 5.6);
        x.lineTo(9 * s, 9);
        x.stroke();
      }
    },
    crown(x) {
      x.fillStyle = lin(x, -8, 8, [
        [0, '#ffe9a0'],
        [1, '#e2941f'],
      ]);
      poly(x, [
        [-9.4, -5],
        [-4.6, 0],
        [0, -8.6],
        [4.6, 0],
        [9.4, -5],
        [7.4, 7.6],
        [-7.4, 7.6],
      ]);
      L2(x, 1.5, '#7a430c');
      x.stroke();
      x.fill();
      x.fillStyle = '#d8402e';
      disc(x, 0, 3.6, 1.7);
      x.fill();
    },
    link(x, ink) {
      L2(x, 2.4, ink);
      for (const s of [1, -1]) {
        x.save();
        x.rotate(-Math.PI / 4);
        x.beginPath();
        x.ellipse(3.9 * s, 0, 5.4, 3.5, 0, 0, 7);
        x.stroke();
        x.restore();
      }
    },
    hush(x) {
      x.fillStyle = '#3a2352';
      disc(x, 0, 0, 10.4);
      x.fill();
      L2(x, 1.6, '#c79bff');
      x.stroke();
      L2(x, 2.2, '#efe0ff');
      x.beginPath();
      x.moveTo(-5.4, 0);
      x.lineTo(5.4, 0);
      for (const a of [-3.6, 0, 3.6]) {
        x.moveTo(a, -2.8);
        x.lineTo(a, 2.8);
      }
      x.stroke();
    },
    rank(x) {
      L2(x, 3, '#6b3f0c');
      const c = () => {
        for (const y of [-4.6, 1, 6.6]) {
          x.beginPath();
          x.moveTo(-6.6, y);
          x.lineTo(0, y - 4);
          x.lineTo(6.6, y);
          x.stroke();
        }
      };
      x.lineWidth = 4.6;
      c();
      L2(x, 2.4, '#ffd76a');
      c();
    },
    bloom(x) {
      L2(x, 3.4, '#2f5a20');
      const v = () => {
        x.beginPath();
        x.moveTo(-9, 8);
        x.bezierCurveTo(-13, -6, 0, -13, 7, -6);
        x.bezierCurveTo(12, 0, 5, 7, 0, 4);
        x.stroke();
      };
      v();
      L2(x, 1.8, '#8fd06a');
      v();
      for (const [a, b, g] of [
        [-9, -1, 2.7],
        [-2, -9.4, 4.2],
        [8.2, -4, 5.6],
        [6, 5, 0.6],
      ])
        leaf(x, a, b, g, 6, '#a9e07c');
      for (let i = 0; i < 5; i++) {
        const g = (i / 5) * 6.283;
        x.fillStyle = '#ffb3d1';
        disc(x, Math.cos(g) * 3, 1.4 + Math.sin(g) * 3, 2.4);
        x.fill();
      }
      x.fillStyle = '#ffd34d';
      disc(x, 0, 1.4, 1.9);
      x.fill();
    },
    dawn(x) {
      x.fillStyle = rad(x, 0, 1, 12, [
        [0, 'rgba(255,240,180,0.95)'],
        [0.5, 'rgba(255,200,90,0.4)'],
        [1, 'rgba(255,190,80,0)'],
      ]);
      disc(x, 0, 1, 12);
      x.fill();
      L2(x, 1.6, '#ffd97a');
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        x.beginPath();
        x.moveTo(Math.cos(a) * 8.4, 1 + Math.sin(a) * 8.4);
        x.lineTo(Math.cos(a) * 11, 1 + Math.sin(a) * 11);
        x.stroke();
      }
      x.fillStyle = '#5a3712';
      rr(x, -4.6, -5.6, 9.2, 2.4, 1);
      x.fill();
      rr(x, -5, 5.2, 10, 2.6, 1);
      x.fill();
      x.fillStyle = '#fff2b8';
      rr(x, -3.8, -3.2, 7.6, 8.4, 1.4);
      x.fill();
      x.fillStyle = '#ff9c2e';
      x.beginPath();
      x.moveTo(0, -2.4);
      x.quadraticCurveTo(3.4, 1.4, 0, 4.2);
      x.quadraticCurveTo(-3.4, 1.4, 0, -2.4);
      x.fill();
      L2(x, 1.5, '#5a3712');
      x.beginPath();
      x.arc(0, -6, 2.8, Math.PI, 0);
      x.stroke();
    },
    lantern(x) {
      ICONS.dawn(x);
    },
    flame(x) {
      const f = (k, c) => {
        x.fillStyle = c;
        x.beginPath();
        x.moveTo(0.6 * k, -10.4 * k + (1 - k) * 6);
        x.bezierCurveTo(9 * k, -3 * k + (1 - k) * 6, 8.4 * k, 9.6, 0, 9.6);
        x.bezierCurveTo(-9.6 * k, 9.6, -8 * k, 0, -3 * k, -3 * k + (1 - k) * 6);
        x.quadraticCurveTo(-1 * k, 0, 0.6 * k, -10.4 * k + (1 - k) * 6);
        x.fill();
      };
      f(1, '#e2431b');
      f(0.72, '#ff9a2c');
      f(0.42, '#ffe58a');
    },
    frost(x) {
      flake(x, 10.4, '#3f8fc4', 3.6);
      flake(x, 10.4, '#dff5ff', 1.8);
    },
    bolt(x) {
      L2(x, 2.4, '#8a5a10');
      x.fillStyle = lin(x, -10, 10, [
        [0, '#fff7b0'],
        [1, '#ffc22e'],
      ]);
      poly(x, [
        [2.6, -10.6],
        [-6.6, 1.6],
        [-1, 1.6],
        [-3, 10.6],
        [6.8, -2.4],
        [1, -2.4],
      ]);
      x.stroke();
      x.fill();
    },
    arrow(x) {
      L2(x, 2.6, '#8d6234');
      x.beginPath();
      x.moveTo(-8, 8);
      x.lineTo(5, -5);
      x.stroke();
      x.fillStyle = '#dfe6ee';
      L2(x, 1.2, '#4e5a68');
      poly(x, [
        [10, -10],
        [2, -7],
        [7, -2],
      ]);
      x.fill();
      x.stroke();
      x.fillStyle = '#d8402e';
      poly(x, [
        [-9.6, 4.6],
        [-5.4, 4.2],
        [-4.2, 5.4],
        [-4.6, 9.6],
        [-8, 8],
      ]);
      x.fill();
    },
    bomb(x) {
      x.fillStyle = rad(x, -3, -1, 11, [
        [0, '#8e97a6'],
        [0.4, '#474e5a'],
        [1, '#1f232b'],
      ]);
      disc(x, -1, 2.4, 7.8);
      x.fill();
      L2(x, 2, '#b98a4a');
      x.beginPath();
      x.moveTo(3.6, -4);
      x.quadraticCurveTo(6, -9, 9, -7);
      x.stroke();
      x.fillStyle = '#ffcf4a';
      x.save();
      x.translate(9.4, -7.4);
      starPath(x, 3.8, 0.45);
      x.fill();
      x.restore();
    },
    thorn(x) {
      L2(x, 3.4, '#35591f');
      const v = () => {
        x.beginPath();
        x.moveTo(-9, 9);
        x.bezierCurveTo(-2, 8, -8, -4, 0, -3);
        x.bezierCurveTo(8, -2, 2, -10, 9, -9);
        x.stroke();
      };
      v();
      L2(x, 1.7, '#8fd06a');
      v();
      x.fillStyle = '#e9d9b0';
      for (const [a, b, c, d] of [
        [-7, 4.6, -11, 2],
        [-3.6, -2, -6, -6],
        [3.4, -3.4, 5.6, 0.6],
        [-2.6, 6, 1.6, 8.6],
        [5.6, -8.4, 5, -11.4],
      ]) {
        x.save();
        x.translate(a, b);
        x.rotate(Math.atan2(d - b, c - a));
        poly(x, [
          [0, -1.7],
          [5, 0],
          [0, 1.7],
        ]);
        x.fill();
        x.restore();
      }
    },
    poison(x) {
      x.fillStyle = lin(x, -10, 10, [
        [0, '#c6f08a'],
        [1, '#4c9a2e'],
      ]);
      x.beginPath();
      x.moveTo(0, -10.6);
      x.bezierCurveTo(9.6, 0.6, 8.4, 9.6, 0, 9.6);
      x.bezierCurveTo(-8.4, 9.6, -9.6, 0.6, 0, -10.6);
      L2(x, 1.5, '#2c5a18');
      x.stroke();
      x.fill();
      x.fillStyle = 'rgba(255,255,255,0.65)';
      x.beginPath();
      x.ellipse(-3, 3, 1.4, 3, 0.35, 0, 7);
      x.fill();
    },
    shieldIcon(x) {
      const s = () => {
        x.beginPath();
        x.moveTo(0, -10);
        x.lineTo(8.6, -6.6);
        x.bezierCurveTo(8.6, 2, 5.6, 7.6, 0, 10.4);
        x.bezierCurveTo(-5.6, 7.6, -8.6, 2, -8.6, -6.6);
        x.closePath();
      };
      x.fillStyle = lin(x, -10, 10, [
        [0, '#b7dcff'],
        [1, '#3e74b8'],
      ]);
      s();
      L2(x, 1.8, '#1d3a63');
      x.stroke();
      x.fill();
      L2(x, 1.8, 'rgba(255,255,255,0.75)');
      x.beginPath();
      x.moveTo(0, -6.6);
      x.lineTo(0, 6);
      x.moveTo(-5, -2.4);
      x.lineTo(5, -2.4);
      x.stroke();
    },
    wing(x) {
      x.fillStyle = lin(x, -10, 8, [
        [0, '#cfc2f2'],
        [1, '#6a55a8'],
      ]);
      x.beginPath();
      x.moveTo(-10, 7);
      x.bezierCurveTo(-8, -6, 2, -11, 10.4, -9.6);
      x.quadraticCurveTo(8, -6, 9, -3.4);
      x.quadraticCurveTo(5, -3, 5.4, 1);
      x.quadraticCurveTo(1.6, 0.6, 1, 4.4);
      x.quadraticCurveTo(-4, 3, -10, 7);
      L2(x, 1.4, '#3a2b66');
      x.stroke();
      x.fill();
    },
    eye(x, ink) {
      L2(x, 2.1, ink);
      x.beginPath();
      x.moveTo(-10, 0);
      x.quadraticCurveTo(0, -10.4, 10, 0);
      x.quadraticCurveTo(0, 10.4, -10, 0);
      x.stroke();
      x.fillStyle = ink;
      disc(x, 0, 0, 3.2);
      x.fill();
    },
    hourglass(x) {
      x.fillStyle = '#e9d3a4';
      poly(x, [
        [-6, -8],
        [6, -8],
        [1.4, 0],
        [6, 8],
        [-6, 8],
        [-1.4, 0],
      ]);
      x.fill();
      x.fillStyle = '#f2a52c';
      poly(x, [
        [-3.4, -4.4],
        [3.4, -4.4],
        [0, 0],
      ]);
      x.fill();
      poly(x, [
        [0, 2.6],
        [4.6, 7.4],
        [-4.6, 7.4],
      ]);
      x.fill();
      L2(x, 2.6, '#8a5a22');
      x.beginPath();
      x.moveTo(-7.6, -9);
      x.lineTo(7.6, -9);
      x.moveTo(-7.6, 9);
      x.lineTo(7.6, 9);
      x.stroke();
    },
    gem(x) {
      x.fillStyle = lin(x, -9, 10, [
        [0, '#e5d2ff'],
        [0.5, '#a47bff'],
        [1, '#5a34b8'],
      ]);
      poly(x, [
        [-5.6, -8.6],
        [5.6, -8.6],
        [10, -2.6],
        [0, 10],
        [-10, -2.6],
      ]);
      L2(x, 1.6, '#34196e');
      x.stroke();
      x.fill();
      L2(x, 1, 'rgba(255,255,255,0.6)');
      x.beginPath();
      x.moveTo(-10, -2.6);
      x.lineTo(10, -2.6);
      x.moveTo(-3.4, -2.6);
      x.lineTo(0, 10);
      x.lineTo(3.4, -2.6);
      x.lineTo(0, -8.6);
      x.closePath();
      x.stroke();
    },
    land(x) {
      x.fillStyle = '#7a5230';
      poly(x, [
        [-10, 0],
        [0, 5],
        [10, 0],
        [10, 4],
        [0, 9.6],
        [-10, 4],
      ]);
      x.fill();
      x.fillStyle = lin(x, -6, 6, [
        [0, '#a4dc6a'],
        [1, '#5f9c38'],
      ]);
      poly(x, [
        [-10, 0],
        [0, -5.4],
        [10, 0],
        [0, 5.4],
      ]);
      x.fill();
      L2(x, 2, '#fff6d8');
      x.beginPath();
      x.moveTo(-3, 0);
      x.lineTo(3, 0);
      x.moveTo(0, -2.4);
      x.lineTo(0, 2.4);
      x.stroke();
    },
    ruin(x) {
      x.fillStyle = lin(x, -4, 10, [
        [0, '#e8dcc0'],
        [1, '#a08c6c'],
      ]);
      poly(x, [
        [-9, 9.6],
        [-9, -1],
        [-5.4, -1],
        [-5.4, -4],
        [-1.6, -4],
        [-1.6, 0.6],
        [2.4, 0.6],
        [2.4, 3.6],
        [5.6, 3.6],
        [5.6, 6],
        [9, 6],
        [9, 9.6],
      ]);
      x.fill();
      L2(x, 1.1, '#6e5a40');
      x.beginPath();
      for (const [a, b, c, d] of [
        [-9, 2.8, -1.6, 2.8],
        [-9, 6.2, 5.6, 6.2],
        [-5.4, -1, -5.4, 2.8],
        [-2.4, 2.8, -2.4, 6.2],
        [1.4, 6.2, 1.4, 9.6],
        [-6, 6.2, -6, 9.6],
      ]) {
        x.moveTo(a, b);
        x.lineTo(c, d);
      }
      x.stroke();
      L2(x, 2.2, '#ffc94d');
      x.beginPath();
      x.moveTo(-10, -5);
      x.lineTo(0, -10.4);
      x.lineTo(10, -5);
      x.stroke();
    },
    house(x) {
      x.fillStyle = '#c9502e';
      L2(x, 1.4, '#5a1f0e');
      poly(x, [
        [0, -10],
        [10, -1],
        [-10, -1],
      ]);
      x.stroke();
      x.fill();
      x.fillStyle = '#f0d9a8';
      rr(x, -7, -1, 14, 10, 1);
      x.fill();
      x.fillStyle = '#7a4a22';
      rr(x, -2.2, 3, 4.4, 6, 1);
      x.fill();
    },
    spark(x) {
      x.fillStyle = lin(x, -10, 10, [
        [0, '#fffbe0'],
        [1, '#ffbe3a'],
      ]);
      L2(x, 1.2, '#8a4f0e');
      for (const [a, b, r] of [
        [-2, 1, 8.6],
        [7, -7, 4],
      ]) {
        x.save();
        x.translate(a, b);
        poly(x, [
          [0, -r],
          [r * 0.24, -r * 0.24],
          [r, 0],
          [r * 0.24, r * 0.24],
          [0, r],
          [-r * 0.24, r * 0.24],
          [-r, 0],
          [-r * 0.24, -r * 0.24],
        ]);
        x.stroke();
        x.fill();
        x.restore();
      }
    },
    book(x) {
      x.fillStyle = '#7a3f22';
      rr(x, -10, -7.4, 20, 15.6, 2);
      x.fill();
      x.fillStyle = '#fbf0d6';
      poly(x, [
        [-8.6, -7],
        [-0.6, -5],
        [-0.6, 7],
        [-8.6, 5],
      ]);
      x.fill();
      poly(x, [
        [8.6, -7],
        [0.6, -5],
        [0.6, 7],
        [8.6, 5],
      ]);
      x.fill();
      L2(x, 1, '#b08a54');
      for (const y of [-3, 0, 3]) {
        x.beginPath();
        x.moveTo(-7, y - 1);
        x.lineTo(-2.4, y);
        x.moveTo(7, y - 1);
        x.lineTo(2.4, y);
        x.stroke();
      }
    },
  });

  // Boon pictures: a boon names its icon; a name this kit does not know is matched by words in the icon, tags and text.
  const BOON_WORDS = [
    [/lantern|dawn|light|beacon|glow/, 'dawn'],
    [/meteor|comet/, 'meteor'],
    [/nova/, 'nova'],
    [/bloom|snare|petal|spring|garden/, 'bloom'],
    [/poison|venom|toxic/, 'poison'],
    [/thorn|briar|root|nature|hedge/, 'thorn'],
    [/fire|burn|flame|ember|cinder|kindl|heat|melt/, 'flame'],
    [/frost|ice|chill|snow|cold|winter|freez/, 'frost'],
    [/light?ning|bolt|zap|shock|storm|chain|spark|thunder/, 'bolt'],
    [/arrow|archer|bow|volley|crit|marks/, 'arrow'],
    [/cannon|bomb|splash|blast|powder|shell|siege/, 'bomb'],
    [/heart|life|lives|heal|mend/, 'heart'],
    [/shield|ward|armou?r|wall/, 'shieldIcon'],
    [/fus|merge|bond|twin/, 'gem'],
    [/ruin|repair|building/, 'ruin'],
    [/land|tile|field|harvest/, 'land'],
    [/gold|coin|purse|tax|interest|merchant|sell|cheap|cost|economy/, 'coin'],
    [/fly|wing|feather/, 'wing'],
    [/time|speed|haste|cooldown|hour|slow/, 'hourglass'],
    [/boss|king|crown|champion/, 'crown'],
    [/rank|veteran|drill/, 'rank'],
    [/kill|death|skull|execut/, 'skull'],
    [/range|far|eye|sight|watch/, 'eye'],
    [/book|lore|lesson|wis/, 'book'],
  ];
  UIK.boonIcon = (b) => {
    if (!b) return 'star';
    if (b.icon && ICONS[b.icon]) return b.icon;
    for (const s of [b.icon, b.id, (b.tags || []).join(' '), b.name, b.text])
      if (s) for (const [re, n] of BOON_WORDS) if (re.test(String(s).toLowerCase())) return n;
    return 'star';
  };
  // A round brass medallion with an icon in it. tone: the colour of its enamel.
  UIK.medal = (scene, name, d, tone = 0x4a2f1c) =>
    bake(
      scene,
      ['uimed', name, d, tone.toString(16)].join('_'),
      d + 12,
      d + 12,
      (x) => {
        x.translate(d / 2 + 6, d / 2 + 6);
        const r = d / 2;
        x.save();
        x.shadowColor = 'rgba(12,6,2,0.6)';
        x.shadowBlur = 5 * PX;
        x.shadowOffsetY = 2 * PX;
        x.fillStyle = '#3a220c';
        disc(x, 0, 0, r);
        x.fill();
        x.restore();
        x.fillStyle = brass(x, -r, r);
        disc(x, 0, 0, r);
        x.fill();
        x.fillStyle = rad(x, 0, -r * 0.3, r * 1.2, [
          [0, rgba(shade(tone, 0.22))],
          [1, rgba(shade(tone, -0.45))],
        ]);
        disc(x, 0, 0, r - Math.max(1.6, d * 0.06));
        x.fill();
        x.save();
        x.scale((d * 0.62) / 24, (d * 0.62) / 24);
        if (ICONS[name]) ICONS[name](x, '#ffeec8');
        x.restore();
        L2(x, 1, 'rgba(255,246,214,0.5)');
        x.beginPath();
        x.arc(0, 0, r - 0.7, Math.PI * 1.1, Math.PI * 1.85);
        x.stroke();
      },
      PX * 1.5,
    );

  // The ring of light that runs off a medal when its gift has done something.
  UIK.medalRing = (scene, d) =>
    bake(
      scene,
      'uimedring_' + d,
      d + 12,
      d + 12,
      (x) => {
        x.translate(d / 2 + 6, d / 2 + 6);
        x.shadowColor = 'rgba(255,214,120,0.9)';
        x.shadowBlur = 5 * PX;
        L2(x, 2.2, '#ffe6a0');
        x.beginPath();
        x.arc(0, 0, d / 2, 0, Math.PI * 2);
        x.stroke();
      },
      PX * 1.5,
    );

  // ---------- meters ----------
  // Bars that change nearly every frame, made of one stretched picture of a pill. (A Graphics would cut its rounded shapes
  // into triangles again for every picture: about 50 MB of garbage a second for one meter.)
  // clear(), then pill() and flat() from back to front; flat ones always lie on top. box is the game object.
  const PILL = 12;
  UIK.meter = (scene) => {
    const key = bake(
        scene,
        'uipill',
        PILL * 2 + 4,
        PILL,
        (x) => {
          x.fillStyle = '#ffffff';
          rr(x, 0, 0, PILL * 2 + 4, PILL, PILL / 2);
          x.fill();
        },
        PX,
      ),
      cap = Math.round(PILL * PX),
      box = scene.add.container(0, 0),
      pills = [],
      flats = [];
    let np = 0,
      nf = 0;
    return {
      box,
      clear() {
        for (const o of pills) o.setVisible(false);
        for (const o of flats) o.setVisible(false);
        np = nf = 0;
        return this;
      },
      pill(x, y, w, h, color, alpha = 1) {
        let o = pills[np];
        if (!o) {
          o = pills[np] = scene.add.nineslice(0, 0, key, null, cap * 2, cap, cap, cap).setOrigin(0, 0);
          box.addAt(o, np);
        }
        np++;
        const k = h / cap; // two caps are the least it can show
        o.setPosition(x, y)
          .setScale(k)
          .setSize(Math.max(w / k, cap * 2), cap);
        if (w < 2 * h) o.setScale(w / (cap * 2), k);
        o.setTint(color).setAlpha(alpha).setVisible(true);
        return this;
      },
      flat(x, y, w, h, color, alpha = 1) {
        const o = flats[nf] || (flats[nf] = scene.add.image(0, 0, '__WHITE').setOrigin(0, 0));
        if (!o.parentContainer) box.add(o);
        nf++;
        o.setPosition(x, y).setDisplaySize(w, h).setTint(color).setAlpha(alpha).setVisible(true);
        return this;
      },
    };
  };

  // ---------- numbers ----------
  // Damage numbers are sprites of one painted alphabet (a bitmap font), so a new number costs no text painting at all.
  const CHARS = '0123456789+-.k!%× ';
  UIK.numberFont = (scene) => {
    const key = 'uinum',
      res = 2 * PX,
      size = 22;
    if (typeof document === 'undefined' || !document.createElement || !scene.cache || !scene.cache.bitmapFont)
      return null;
    if (scene.textures.exists(key) && scene.cache.bitmapFont.has(key)) return key;
    const m = document.createElement('canvas').getContext('2d'),
      font = `700 ${size}px Fredoka, sans-serif`;
    m.font = font;
    const adv = [...CHARS].map((c) => m.measureText(c).width),
      cell = size + 14,
      W = adv.reduce((a, v) => a + Math.ceil(v) + 10, 0),
      at = [];
    bake(
      scene,
      key,
      W,
      cell,
      (x) => {
        x.font = font;
        x.textBaseline = 'middle';
        let p = 0;
        [...CHARS].forEach((c, i) => {
          at.push(p);
          x.lineWidth = 5;
          x.strokeStyle = 'rgba(34,14,4,0.92)';
          x.strokeText(c, p + 5, cell / 2 + 1);
          x.fillStyle = '#ffffff';
          x.fillText(c, p + 5, cell / 2 + 1);
          p += Math.ceil(adv[i]) + 10;
        });
      },
      res,
    );
    const tex = scene.textures.get(key),
      tw = Math.round(W * res),
      th = Math.round(cell * res),
      chars = {};
    [...CHARS].forEach((c, i) => {
      const x = Math.round(at[i] * res),
        w = Math.round((Math.ceil(adv[i]) + 10) * res);
      chars[c.charCodeAt(0)] = {
        x,
        y: 0,
        width: w,
        height: th,
        centerX: w / 2,
        centerY: th / 2,
        xOffset: 0,
        yOffset: 0,
        xAdvance: Math.round((adv[i] + 0.5) * res),
        data: {},
        kerning: {},
        u0: x / tw,
        v0: 0,
        u1: (x + w) / tw,
        v1: 1,
      };
    });
    void tex;
    scene.cache.bitmapFont.add(key, {
      data: { font: key, size: Math.round(size * res), lineHeight: th, retroFont: false, chars },
      texture: key,
      frame: null,
    });
    return key;
  };
})();

UIK.capital = (s) => {
  s = String(s || '')
    .replace(/[-_]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
UIK.short = shortNumber;

Object.assign(IsoGame.prototype, {
  // Screen place (logical px) of a point on the 2D map plane, through the camera. Writes into out. false without a camera.
  uiPoint(wx, wy, out) {
    const cam = this.cameras && this.cameras.main,
      v = cam && cam.worldView;
    if (!v || !(v.width > 0)) return false;
    out.x = ((wx - v.x) / v.width) * LW;
    out.y = ((wy - v.y) / v.height) * LH;
    out.k = LW / v.width;
    return true;
  },
  // The parts of the screen that belong to the interface: a click or hover there never reaches the map.
  uiRect(name, x, y, w, h) {
    const R = this.uiRects || (this.uiRects = {});
    if (w > 0) {
      const q = R[name] || (R[name] = {});
      q.x = x;
      q.y = y;
      q.w = w;
      q.h = h;
    } else delete R[name];
  },
  uiAt(lx, ly) {
    for (const n in this.uiRects) {
      const q = this.uiRects[n];
      if (!q.off && lx >= q.x && lx <= q.x + q.w && ly >= q.y && ly <= q.y + q.h) return n;
    }
    return '';
  },
  // True while a window or a choice covers the game: no building, no casting, no wave calls.
  uiBusy() {
    return !!(
      this.over ||
      this.settingsOpen ||
      this.helpOpen ||
      this.boonOpen ||
      this.modalOpen ||
      this.choosing ||
      this.storyOpen ||
      (this.busyAt > 0 && this.busyAt === this.time.now)
    );
  },
  // Everything made after the HUD was built and thrown away with it when the window changes size.
  late(o) {
    (this.lateUI || (this.lateUI = [])).push(o);
    return o;
  },
  // Removes an object made with late(), after an optional fade.
  drop(o, ms = 0, dy = 0) {
    if (!o) return;
    const gone = () => {
      if (this.lateUI) this.lateUI = this.lateUI.filter((q) => q !== o);
      if (o.active !== false) o.destroy();
    };
    if (!ms || !this.tweens) {
      gone();
      return;
    }
    this.tweens.killTweensOf(o);
    this.tweens.add({
      targets: o,
      alpha: 0,
      y: '+=' + (this.reduced() ? 0 : dy),
      duration: ms,
      ease: 'Cubic.easeIn',
      onComplete: gone,
    });
  },

  // A number that rises from a map point: kind 'hit', 'crit', 'gold' or 'heal'. At most 24 at a time; the oldest gives way.
  // A blow that lands on a whole group says "65 ×6" once instead of six numbers on one spot; different numbers that would
  // cover each other move to a free place around the point, and a plain hit that finds none is left out.
  popNumber(sx, sy, value, kind = 'hit') {
    const font = this.numFont === undefined ? (this.numFont = UIK.numberFont(this)) : this.numFont;
    if (!font || !this.tweens || !this.add.bitmapText) return;
    const P = this.numbers || (this.numbers = { list: [], i: 0 }),
      at = { x: 0, y: 0 };
    if (!this.uiPoint(sx, sy, at)) return;
    const big = kind === 'crit',
      now = this.time.now,
      said = typeof value === 'number' ? UIK.short(Math.max(1, value)) : value,
      size = big ? 21 : 15;
    const words = (kind === 'gold' || kind === 'heal' ? '+' : '') + said + (big ? '!' : ''),
      w = (words.length + (kind === 'hit' ? 3 : 0)) * size * 0.58 + 4,
      h = size * 0.95;
    for (const o of P.list) {
      if (
        !o.active ||
        o.words !== words ||
        o.kind !== kind ||
        now - o.at > 140 ||
        Math.abs(o.x0 - at.x) > 90 ||
        Math.abs(o.y0 - at.y) > 60
      )
        continue;
      o.n++;
      o.setText(`${words} ×${o.n}`);
      return;
    }
    let jx = 0,
      jy = 0,
      free = false;
    for (let i = 0; i < 9 && !free; i++) {
      jx = [0, 1, -1][i % 3] * w;
      jy = -h * Math.floor(i / 3);
      free = true;
      for (const o of P.list)
        if (
          o.active &&
          now - o.at < 520 &&
          Math.abs(o.x - at.x - jx) < (o.w + w) / 2 &&
          Math.abs(o.y - at.y - jy) < (o.h + h) / 2
        ) {
          free = false;
          break;
        }
    }
    if (!free) {
      if (kind === 'hit') return;
      jx = (((P.i * 7) % 5) - 2) * 5;
      jy = 0;
    }
    at.x += jx;
    at.y += jy;
    let t = P.list[P.i];
    if (!t || !t.active) {
      t = P.list[P.i] = this.add.bitmapText(0, 0, font, '', 16).setOrigin(0.5).setDepth(642);
      this.late(t);
    }
    P.i = (P.i + 1) % 24;
    this.tweens.killTweensOf(t);
    t.words = words;
    t.kind = kind;
    t.at = now;
    t.n = 1;
    t.x0 = at.x - jx;
    t.y0 = at.y - jy;
    t.w = w;
    t.h = h;
    t.setText(words)
      .setFontSize(size)
      .setTint({ hit: 0xfff4dc, crit: 0xffd34d, gold: 0xffe066, heal: 0x9dff9a }[kind] || 0xffffff)
      .setPosition(at.x, at.y)
      .setAlpha(1)
      .setScale(big ? 0.6 : 0.8);
    this.tweens.add({ targets: t, scale: 1, duration: 130, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, y: at.y - (big ? 40 : 28), duration: 760, ease: 'Cubic.easeOut' });
    this.tweens.add({ targets: t, alpha: 0, delay: 420, duration: 340, ease: 'Cubic.easeIn' });
  },
});
