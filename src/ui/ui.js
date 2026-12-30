// The interface: UIK (baked panels, buttons and icons), then the windows: settings, help, sound test, toasts, banners and
// the end screen. More materials and icons are in ui_kit.js, the HUD in hud.js, the upgrade panel in tower_panel.js, the
// wave forecast, foe cards and boss bar in wave_ui.js, and the boon choice in boon_ui.js.
// The methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// UI kit. Every panel, button and icon is painted once on a 2D canvas at device resolution, kept as a texture and
// shown as an Image, so a still interface costs almost nothing per frame. Sizes are in logical px.
globalThis.UIK = (() => {
  const PAD = 20; // room for the shadow around a panel or button
  const rgba = (n, a = 1) => `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  const canBake = () => typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (typeof document !== 'undefined' && document.fonts && document.fonts.load)
    for (const w of ['400', '600', '700']) document.fonts.load(w + ' 16px Fredoka');

  // Textures are painted for one screen scale. After a change of scale the old ones go (call it before building a HUD).
  let paintedFor = 0;
  function fresh(scene) {
    if (paintedFor && paintedFor !== PX)
      for (const k of scene.textures.getTextureKeys()) if (/^ui/.test(k)) scene.textures.remove(k);
    paintedFor = PX;
  }
  // Paints a w x h texture once and returns its key. paint(ctx, w, h) works in logical px.
  function bake(scene, key, w, h, paint, res = PX) {
    if (scene.textures.exists(key) || !canBake()) return key;
    const c = document.createElement('canvas');
    const draw = () => {
      c.width = Math.max(1, Math.round(w * res));
      c.height = Math.max(1, Math.round(h * res));
      const x = c.getContext('2d', { willReadFrequently: true }); // Phaser reads every new texture back: slow from the GPU
      x.scale(res, res);
      x.lineJoin = x.lineCap = 'round';
      paint(x, w, h);
      return c;
    };
    const to = scene.textures.addImage(key, draw()); // addCanvas would read the whole picture back first
    lend(to && to.source && to.source[0], draw);
    return key;
  }
  // The graphics card has its own copy of a painted picture, so the canvas gives its memory back (some 40 MB on an iPad). Phaser
  // asks for the picture once more only after the card lost everything: then it is painted again.
  function lend(source, draw) {
    const t = source && source.glTexture,
      c = source && source.image;
    if (!t || !c || t.pixels !== c || !t.createResource) return;
    const empty = () => (c.width = c.height = 1);
    t.createResource = function () {
      draw();
      Object.getPrototypeOf(this).createResource.call(this);
      empty();
    };
    empty();
  }
  function rr(x, l, t, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    x.beginPath();
    x.moveTo(l + r, t);
    x.arcTo(l + w, t, l + w, t + h, r);
    x.arcTo(l + w, t + h, l, t + h, r);
    x.arcTo(l, t + h, l, t, r);
    x.arcTo(l, t, l + w, t, r);
    x.closePath();
  }
  const lin = (x, y0, y1, stops) => {
    const g = x.createLinearGradient(0, y0, 0, y1);
    stops.forEach(([o, c]) => g.addColorStop(o, c));
    return g;
  };
  const rad = (x, cx, cy, r, stops) => {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    stops.forEach(([o, c]) => g.addColorStop(o, c));
    return g;
  };

  // A soft shadow that stays outside the shape, so translucent glass above it is not darkened.
  function shadow(x, shape, blur, dy, a) {
    x.save();
    x.shadowColor = `rgba(12,6,2,${a})`;
    x.shadowBlur = blur * PX;
    x.shadowOffsetY = dy * PX;
    x.fillStyle = '#000';
    shape();
    x.fill();
    x.restore();
    x.save();
    x.globalCompositeOperation = 'destination-out';
    shape();
    x.fill();
    x.restore();
  }

  // Panel styles: panel (HUD glass), solid (modals, denser), slot (recess inside a panel), error (toast), tint colours via accent.
  function panelKey(scene, w, h, style = 'panel', r = 12, accent = 0) {
    const key = ['uip', w, h, style, r, accent.toString(16)].join('_');
    return bake(scene, key, w + PAD * 2, h + PAD * 2, (x) => {
      const L = PAD,
        T = PAD,
        shape = () => rr(x, L, T, w, h, r);
      if (style === 'slot') {
        x.fillStyle = 'rgba(8,5,2,0.34)';
        shape();
        x.fill();
        x.strokeStyle = 'rgba(255,226,170,0.09)';
        x.lineWidth = 1;
        rr(x, L + 0.5, T + 0.5, w - 1, h - 1, r - 0.5);
        x.stroke();
        return;
      }
      const a = style === 'solid' ? 1 : style === 'dense' ? 0.9 : 0.82,
        err = style === 'error';
      shadow(x, shape, 14, 5, 0.5);
      x.fillStyle = lin(
        x,
        T,
        T + h,
        err
          ? [
              [0, 'rgba(98,32,22,0.94)'],
              [1, 'rgba(62,18,13,0.94)'],
            ]
          : [
              [0, `rgba(45,37,25,${a})`],
              [Math.min(1, 40 / h), `rgba(29,24,17,${a})`],
              [1, `rgba(21,17,12,${a})`],
            ],
      );
      shape();
      x.fill();
      if (accent) {
        // a glow in the element's colour behind the tower preview
        x.save();
        shape();
        x.clip();
        x.fillStyle = rad(x, L + 58, T + 86, 118, [
          [0, rgba(accent, 0.34)],
          [0.5, rgba(accent, 0.12)],
          [1, rgba(accent, 0)],
        ]);
        x.fillRect(L, T, w, 220);
        x.fillStyle = rgba(accent, 0.9);
        x.fillRect(L, T, w, 2);
        x.restore();
      }
      x.save();
      shape();
      x.clip(); // light catching the top edge
      x.fillStyle = lin(x, T, T + 9, [
        [0, 'rgba(255,240,205,0.16)'],
        [1, 'rgba(255,240,205,0)'],
      ]);
      x.fillRect(L, T, w, 9);
      x.restore();
      x.strokeStyle = err
        ? 'rgba(255,150,125,0.6)'
        : lin(x, T, T + h, [
            [0, 'rgba(255,217,120,0.5)'],
            [0.5, 'rgba(255,211,77,0.24)'],
            [1, 'rgba(255,211,77,0.16)'],
          ]);
      x.lineWidth = 1;
      rr(x, L + 0.5, T + 0.5, w - 1, h - 1, r - 0.5);
      x.stroke();
    });
  }
  function panel(scene, x, y, w, h, style = 'panel', depth = 650, r = 12, accent = 0) {
    return scene.add
      .image(x - PAD, y - PAD, panelKey(scene, w, h, style, r, accent))
      .setOrigin(0)
      .setScale(1 / PX)
      .setDepth(depth);
  }

  function button(scene, w, h, tone, state, selected, lamp) {
    const key = ['uib', w, h, tone, state, selected ? 1 : 0, lamp].join('_'),
      r = Math.min(12, h * 0.28);
    return bake(scene, key, w + PAD * 2, h + PAD * 2, (x) => {
      const L = PAD,
        T = PAD,
        shape = () => rr(x, L, T, w, h, r),
        off = state === 'off';
      if (tone === 'primary' && !off) {
        const c = {
          rest: ['#ffe08a', '#ffc445', '#ef9f27', '#a5600f'],
          hover: ['#ffeaa6', '#ffd15f', '#f8ae38', '#b36c14'],
          press: ['#f3c25a', '#eaa835', '#d98a1c', '#8f500b'],
        }[state];
        const lip = state === 'press' ? 1.5 : Math.max(3, h * 0.07);
        shadow(x, shape, state === 'press' ? 6 : 12, state === 'press' ? 2 : 5, 0.5);
        x.fillStyle = c[3];
        shape();
        x.fill();
        x.fillStyle = lin(x, T, T + h - lip, [
          [0, c[0]],
          [0.45, c[1]],
          [1, c[2]],
        ]);
        rr(x, L, T, w, h - lip, r);
        x.fill();
        x.save();
        rr(x, L + 1.5, T + 1.5, w - 3, h - lip - 3, r - 1.5);
        x.clip();
        x.fillStyle = lin(x, T, T + h * 0.5, [
          [0, 'rgba(255,255,255,0.55)'],
          [0.16, 'rgba(255,255,255,0.2)'],
          [1, 'rgba(255,255,255,0)'],
        ]);
        x.fillRect(L, T, w, h * 0.5);
        x.restore();
      } else {
        const lit = lamp !== '-';
        const c = off
          ? ['rgba(34,28,20,0.72)', 'rgba(24,20,14,0.72)']
          : {
              rest: lit ? ['#4a3d29', '#30271a'] : ['#2a2318', '#211b12'],
              hover: ['#63523a', '#443723'],
              press: ['#2a2217', '#362b1c'],
            }[state];
        if (!off) shadow(x, shape, 7, 2.5, 0.42);
        x.fillStyle = lin(x, T, T + h, [
          [0, c[0]],
          [1, c[1]],
        ]);
        shape();
        x.fill();
        if (!off) {
          x.save();
          shape();
          x.clip();
          x.fillStyle = lin(x, T, T + 6, [
            [0, `rgba(255,240,205,${state === 'press' ? 0.04 : 0.17})`],
            [1, 'rgba(255,240,205,0)'],
          ]);
          x.fillRect(L, T, w, 6);
          x.restore();
        }
        x.lineWidth = 1;
        x.strokeStyle = off ? 'rgba(255,226,170,0.1)' : `rgba(255,217,130,${state === 'hover' ? 0.55 : 0.28})`;
        rr(x, L + 0.5, T + 0.5, w - 1, h - 1, r - 0.5);
        x.stroke();
        if (lamp) {
          const cx = L + 14,
            cy = T + h / 2;
          if (lit) {
            x.fillStyle = rad(x, cx, cy, 9, [
              [0, 'rgba(255,211,77,0.6)'],
              [1, 'rgba(255,211,77,0)'],
            ]);
            x.fillRect(cx - 9, cy - 9, 18, 18);
          }
          x.fillStyle = lit ? '#ffd34d' : '#4d412d';
          x.beginPath();
          x.arc(cx, cy, 3.6, 0, 7);
          x.fill();
        }
      }
      if (selected) {
        x.save();
        x.shadowColor = 'rgba(255,200,70,0.8)';
        x.shadowBlur = 8 * PX;
        x.strokeStyle = '#ffd34d';
        x.lineWidth = 2;
        rr(x, L + 1, T + 1, w - 2, h - 2, r - 1);
        x.stroke();
        x.restore();
      }
    });
  }

  // ---------- icons ----------
  // Drawn in a 24 x 24 box centred on 0,0. ink is the colour for the plain glyphs.
  const line = (x, w, c) => {
    x.lineWidth = w;
    x.strokeStyle = c;
  };
  const path = (x, list, close = true) => {
    x.beginPath();
    list.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    if (close) x.closePath();
  };
  const cloud = (x, fill, dy = 0) => {
    x.fillStyle = fill;
    x.beginPath();
    x.arc(-5, 0 + dy, 4.4, Math.PI * 0.5, Math.PI * 1.5);
    x.arc(-1.5, -4 + dy, 5, Math.PI * 1.05, Math.PI * 1.85);
    x.arc(5, -0.8 + dy, 4.6, Math.PI * 1.4, Math.PI * 0.5);
    x.closePath();
    x.fill();
  };
  const starPath = (x, r, k = 0.5) => {
    x.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5,
        q = i % 2 ? r * k : r;
      x.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    x.closePath();
  };
  const sun = (x, r, rays, c0, c1) => {
    x.fillStyle = rad(x, 0, 0, r + 6, [
      [0, c0],
      [1, c1],
    ]);
    x.beginPath();
    x.arc(0, 0, r, 0, 7);
    x.fill();
    line(x, 2, c1);
    for (let i = 0; i < rays; i++) {
      const a = (i * 2 * Math.PI) / rays;
      x.beginPath();
      x.moveTo(Math.cos(a) * (r + 2.6), Math.sin(a) * (r + 2.6));
      x.lineTo(Math.cos(a) * (r + 5), Math.sin(a) * (r + 5));
      x.stroke();
    }
  };
  const flake = (x, r, c, w) => {
    line(x, w, c);
    for (let i = 0; i < 6; i++) {
      x.save();
      x.rotate((i * Math.PI) / 3);
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(0, -r);
      x.moveTo(-r * 0.27, -r * 0.88);
      x.lineTo(0, -r * 0.6);
      x.lineTo(r * 0.27, -r * 0.88);
      x.stroke();
      x.restore();
    }
  };
  const ICONS = {
    coin(x) {
      x.fillStyle = '#8a5410';
      x.beginPath();
      x.arc(0, 0.8, 10.4, 0, 7);
      x.fill();
      x.fillStyle = lin(x, -10, 10, [
        [0, '#ffeeb0'],
        [0.5, '#ffcf4a'],
        [1, '#e9971c'],
      ]);
      x.beginPath();
      x.arc(0, -0.4, 9.8, 0, 7);
      x.fill();
      line(x, 1.4, 'rgba(160,96,16,0.75)');
      x.beginPath();
      x.arc(0, -0.4, 7, 0, 7);
      x.stroke();
      x.save();
      x.translate(0, -0.2);
      starPath(x, 4.6);
      x.fillStyle = '#b8741a';
      x.fill();
      x.restore();
      line(x, 1.6, 'rgba(255,255,255,0.8)');
      x.beginPath();
      x.arc(0, -0.4, 8.6, Math.PI * 1.1, Math.PI * 1.45);
      x.stroke();
    },
    heart(x) {
      const h = () => {
        x.beginPath();
        x.moveTo(0, 9.6);
        x.bezierCurveTo(-15, -0.5, -9, -11.5, 0, -4.6);
        x.bezierCurveTo(9, -11.5, 15, -0.5, 0, 9.6);
        x.closePath();
      };
      x.fillStyle = lin(x, -9, 10, [
        [0, '#ff9a86'],
        [0.45, '#f4523f'],
        [1, '#bb2a26'],
      ]);
      h();
      x.fill();
      line(x, 1.4, '#6f1512');
      x.stroke();
      line(x, 1.8, 'rgba(255,255,255,0.75)');
      x.beginPath();
      x.arc(-4.6, -2.2, 3.4, Math.PI * 1.05, Math.PI * 1.6);
      x.stroke();
    },
    flag(x) {
      line(x, 2.4, '#e9d3a4');
      x.beginPath();
      x.moveTo(-7.5, 10.5);
      x.lineTo(-7.5, -10);
      x.stroke();
      x.fillStyle = lin(x, -10, 4, [
        [0, '#ffdf7c'],
        [1, '#ef9b26'],
      ]);
      x.beginPath();
      x.moveTo(-6.4, -9.4);
      x.bezierCurveTo(-1, -12.4, 3, -6, 10, -8.6);
      x.lineTo(7.4, -3.2);
      x.lineTo(10, 2.4);
      x.bezierCurveTo(3, 4.6, -1, -1.4, -6.4, 1.6);
      x.closePath();
      x.fill();
      line(x, 1, 'rgba(120,64,8,0.7)');
      x.stroke();
    },
    gear(x, ink) {
      x.fillStyle = ink;
      x.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        for (const [d, r] of [
          [-0.3, 7],
          [-0.19, 10],
          [0.19, 10],
          [0.3, 7],
        ])
          x.lineTo(Math.cos(a + d) * r, Math.sin(a + d) * r);
      }
      x.closePath();
      x.moveTo(3.4, 0);
      x.arc(0, 0, 3.4, 0, Math.PI * 2, true);
      x.fill('evenodd');
    },
    pause(x, ink) {
      x.fillStyle = ink;
      rr(x, -7, -8, 5, 16, 1.8);
      x.fill();
      rr(x, 2, -8, 5, 16, 1.8);
      x.fill();
    },
    play(x, ink) {
      x.fillStyle = ink;
      line(x, 3, ink);
      path(x, [
        [-5, -7.4],
        [7.6, 0],
        [-5, 7.4],
      ]);
      x.fill();
      x.stroke();
    },
    help(x, ink) {
      line(x, 2.8, ink);
      x.beginPath();
      x.arc(0, -3.6, 4.6, Math.PI * 1.02, Math.PI * 2.32);
      x.quadraticCurveTo(0, 1, 0, 3.2);
      x.stroke();
      x.fillStyle = ink;
      x.beginPath();
      x.arc(0, 8.2, 1.9, 0, 7);
      x.fill();
    },
    close(x, ink) {
      line(x, 2.8, ink);
      x.beginPath();
      x.moveTo(-6, -6);
      x.lineTo(6, 6);
      x.moveTo(6, -6);
      x.lineTo(-6, 6);
      x.stroke();
    },
    check(x) {
      x.fillStyle = '#7fc457';
      x.beginPath();
      x.arc(0, 0, 10, 0, 7);
      x.fill();
      line(x, 3, '#1d3310');
      path(
        x,
        [
          [-4.8, 0.4],
          [-1.4, 4],
          [5, -3.8],
        ],
        false,
      );
      x.stroke();
    },
    lock(x, ink) {
      line(x, 2.6, ink);
      x.beginPath();
      x.arc(0, -3, 4.6, Math.PI, 0);
      x.moveTo(-4.6, -3);
      x.lineTo(-4.6, 1);
      x.moveTo(4.6, -3);
      x.lineTo(4.6, 1);
      x.stroke();
      x.fillStyle = ink;
      rr(x, -7.4, -0.6, 14.8, 10.4, 2.6);
      x.fill();
    },
    ban(x, ink) {
      line(x, 2.4, ink);
      x.beginPath();
      x.arc(0, 0, 8, 0, 7);
      x.moveTo(-5.6, -5.6);
      x.lineTo(5.6, 5.6);
      x.stroke();
    },
    aim(x, ink) {
      line(x, 2, ink);
      x.beginPath();
      x.arc(0, 0, 6.4, 0, 7);
      for (const [a, b] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ]) {
        x.moveTo(a * 4, b * 4);
        x.lineTo(a * 10, b * 10);
      }
      x.stroke();
    },
    star(x) {
      x.save();
      x.translate(0, 1);
      starPath(x, 11, 0.52);
      x.fillStyle = lin(x, -10, 10, [
        [0, '#fff0b0'],
        [0.5, '#ffd34d'],
        [1, '#ee9a20'],
      ]);
      line(x, 2, '#8a4e0c');
      x.stroke();
      x.fill();
      x.restore();
    },
    starOff(x) {
      x.save();
      x.translate(0, 1);
      starPath(x, 11, 0.52);
      x.fillStyle = 'rgba(12,8,4,0.55)';
      line(x, 1.6, 'rgba(255,226,170,0.35)');
      x.fill();
      x.stroke();
      x.restore();
    },
    clock(x, ink) {
      line(x, 2.2, ink);
      x.beginPath();
      x.arc(0, 0, 8.6, 0, 7);
      x.moveTo(0, -4.8);
      x.lineTo(0, 0);
      x.lineTo(3.8, 2.4);
      x.stroke();
    },
    tower(x, ink) {
      x.fillStyle = ink;
      path(x, [
        [-7, -9.5],
        [-4, -9.5],
        [-4, -7],
        [-1.6, -7],
        [-1.6, -9.5],
        [1.6, -9.5],
        [1.6, -7],
        [4, -7],
        [4, -9.5],
        [7, -9.5],
        [7, -3],
        [5, -1],
        [6.4, 9.5],
        [-6.4, 9.5],
        [-5, -1],
        [-7, -3],
      ]);
      x.fill();
    },
    clear(x) {
      sun(x, 5.4, 8, '#fff3b8', '#ffc23c');
    },
    heat(x) {
      x.save();
      x.translate(0, -3);
      sun(x, 5, 8, '#ffe39a', '#ff8a3a');
      x.restore();
      line(x, 1.8, '#ffb070');
      for (const y of [7, 10.6]) {
        x.beginPath();
        x.moveTo(-8, y);
        x.bezierCurveTo(-4, y - 3, 4, y + 3, 8, y);
        x.stroke();
      }
    },
    rain(x) {
      cloud(
        x,
        lin(x, -10, 4, [
          [0, '#eef3fb'],
          [1, '#9fb4d0'],
        ]),
        -2.5,
      );
      line(x, 2, '#77b9ff');
      for (const [a, b] of [
        [-5, 5],
        [0, 6.5],
        [5, 5],
      ]) {
        x.beginPath();
        x.moveTo(a + 1, b);
        x.lineTo(a - 0.6, b + 4);
        x.stroke();
      }
    },
    storm(x) {
      cloud(
        x,
        lin(x, -10, 4, [
          [0, '#c9cfe4'],
          [1, '#737da3'],
        ]),
        -2.5,
      );
      x.fillStyle = '#ffe04d';
      path(x, [
        [1.6, 0.6],
        [-4, 7],
        [-0.4, 7],
        [-2, 11.6],
        [4.4, 4.8],
        [0.8, 4.8],
      ]);
      line(x, 1, '#8a5a10');
      x.stroke();
      x.fill();
    },
    snow(x) {
      flake(x, 10, '#d8f2ff', 1.9);
    },
    fog(x) {
      cloud(x, 'rgba(222,228,236,0.9)', -3.5);
      line(x, 2.2, '#c3ccd8');
      for (const [a, b, y] of [
        [-9, 6, 4.6],
        [-5, 9, 8.6],
      ]) {
        x.beginPath();
        x.moveTo(a, y);
        x.lineTo(b, y);
        x.stroke();
      }
    },
    wind(x) {
      line(x, 2.3, '#dceee6');
      x.beginPath();
      x.moveTo(-10, -2.4);
      x.lineTo(3, -2.4);
      x.arc(3, -5.6, 3.2, Math.PI / 2, -Math.PI * 0.9, true);
      x.moveTo(-8, 2);
      x.lineTo(6.4, 2);
      x.arc(6.4, 5, 3, -Math.PI / 2, Math.PI * 0.8);
      x.moveTo(-10, 6.4);
      x.lineTo(-1, 6.4);
      x.stroke();
    },
    meteor(x) {
      x.save();
      x.rotate(0.12);
      for (const [c, w, l] of [
        ['#ff6a2a', 11, 13],
        ['#ffab3a', 7, 10.5],
        ['#ffe79a', 3, 8],
      ]) {
        x.fillStyle = c;
        path(x, [
          [-3 - w * 0.42, 2.4 - w * 0.36],
          [l, -l * 0.92],
          [-3 + w * 0.42, 4.4 + w * 0.36],
        ]);
        x.fill();
      }
      x.fillStyle = rad(x, -5, 3, 8, [
        [0, '#ffd98a'],
        [0.5, '#c8642a'],
        [1, '#6b2d18'],
      ]);
      x.beginPath();
      x.arc(-3.4, 4.2, 6.2, 0, 7);
      x.fill();
      x.fillStyle = 'rgba(60,20,10,0.5)';
      for (const [a, b, r] of [
        [-5, 5.6, 1.5],
        [-1.6, 3, 1.1],
        [-2, 7.6, 1],
      ]) {
        x.beginPath();
        x.arc(a, b, r, 0, 7);
        x.fill();
      }
      x.restore();
    },
    nova(x) {
      flake(x, 10.6, '#4fa9dd', 3.6);
      flake(x, 10.6, '#eafaff', 1.8);
      x.fillStyle = '#fff';
      x.beginPath();
      x.arc(0, 0, 2.2, 0, 7);
      x.fill();
    },
  };
  function iconKey(scene, name, size = 20, ink = UI.ink) {
    const plain = ICONS[name] && ICONS[name].length > 1;
    return bake(
      scene,
      ['uii', name, size, plain ? ink : ''].join('_'),
      size + 4,
      size + 4,
      (x) => {
        x.translate(size / 2 + 2, size / 2 + 2);
        x.scale(size / 24, size / 24);
        if (ICONS[name]) ICONS[name](x, ink);
      },
      PX * 2,
    ); // twice the screen density: hover and pop scales stay sharp
  }
  function icon(scene, name, x, y, size = 20, depth = 660, ink = UI.ink) {
    return scene.add
      .image(x, y, iconKey(scene, name, size, ink))
      .setScale(0.5 / PX)
      .setDepth(depth);
  }

  // ---------- text, key caps ----------
  function text(scene, x, y, str, size = 14, o = {}) {
    const t = scene.add
      .text(x, y, str, {
        fontFamily: FONT,
        fontSize: size + 'px',
        color: o.color || UI.ink,
        fontStyle: o.weight || (o.bold ? '600' : '400'),
        ...(o.wrap ? { wordWrap: { width: o.wrap } } : {}),
        ...(o.align ? { align: o.align } : {}),
        ...(o.leading ? { lineSpacing: o.leading } : {}),
      })
      .setDepth(o.depth || 660);
    if (Array.isArray(o.origin)) t.setOrigin(o.origin[0], o.origin[1]);
    else if (o.origin !== undefined) t.setOrigin(o.origin);
    return t;
  }
  // Centres a Text on (cx, cy) with its top left on a whole pixel, which keeps it sharp.
  function snap(t, cx, cy) {
    const w = Number(t.width) || 0,
      h = Number(t.height) || 0;
    t.setPosition(Math.round((cx - w / 2) * PX) / PX + w / 2, Math.round((cy - h / 2) * PX) / PX + h / 2);
    return t;
  }
  // A key cap centred on (x, y). tone 'gold' sits on a primary button.
  function key(scene, x, y, label, depth = 660, tone = 'dark') {
    const t = text(scene, x, y, label, 11, {
      bold: true,
      origin: 0.5,
      depth: depth + 1,
      color: tone === 'gold' ? '#5a340a' : UI.ink,
    });
    const w = Math.max(18, Math.ceil(((Number(t.width) || 0) + 12) / 2) * 2),
      h = 18;
    const img = scene.add
      .image(
        x,
        y,
        bake(scene, ['uik', w, tone].join('_'), w + 4, h + 4, (c) => {
          if (tone === 'gold') {
            c.fillStyle = 'rgba(122,70,10,0.24)';
            rr(c, 2, 2, w, h, 5);
            c.fill();
            return;
          }
          c.fillStyle = '#17120b';
          rr(c, 2, 3, w, h, 5);
          c.fill();
          c.fillStyle = lin(c, 2, 20, [
            [0, '#6b5a3e'],
            [1, '#493c28'],
          ]);
          rr(c, 2, 2, w, h - 1.5, 5);
          c.fill();
          c.strokeStyle = 'rgba(255,232,185,0.35)';
          c.lineWidth = 1;
          rr(c, 2.5, 2.5, w - 1, h - 2.5, 4.5);
          c.stroke();
        }),
      )
      .setScale(1 / PX)
      .setDepth(depth);
    const cap = {
      img,
      text: t,
      w,
      moveTo(cx, cy) {
        img.setPosition(cx, cy);
        snap(t, cx, cy - 0.5);
        return cap;
      },
    };
    return cap.moveTo(x, y);
  }

  // ---------- light, scrims, title ----------
  function glow(scene, x, y, w, h, color) {
    const k = bake(
      scene,
      'uig_' + color.toString(16),
      64,
      64,
      (c) => {
        c.fillStyle = rad(c, 32, 32, 32, [
          [0, rgba(color, 0.8)],
          [0.45, rgba(color, 0.26)],
          [1, rgba(color, 0)],
        ]);
        c.fillRect(0, 0, 64, 64);
      },
      2,
    );
    return scene.add.image(x, y, k).setDisplaySize(w, h);
  }
  // Full-screen gradients, painted small and stretched. menu: dark top and bottom, clear middle; modal: vignette; sky: sunset stand-in.
  function scrim(scene, kind) {
    const k = bake(
      scene,
      'uis_' + kind,
      160,
      128,
      (c, w, h) => {
        if (kind === 'sky') {
          c.fillStyle = lin(c, 0, h, [
            [0, '#2b2748'],
            [0.42, '#8a4f5a'],
            [0.62, '#e59a5a'],
            [0.7, '#f7c67c'],
            [0.72, '#5c4a5e'],
            [1, '#1d1a2c'],
          ]);
          c.fillRect(0, 0, w, h);
          c.fillStyle = rad(c, w * 0.5, h * 0.68, 60, [
            [0, 'rgba(255,236,180,0.85)'],
            [1, 'rgba(255,200,120,0)'],
          ]);
          c.fillRect(0, 0, w, h * 0.71);
        } else if (kind === 'menu') {
          c.fillStyle = lin(c, 0, h, [
            [0, 'rgba(24,12,10,0.74)'],
            [0.3, 'rgba(24,12,10,0.42)'],
            [0.48, 'rgba(24,12,10,0.04)'],
            [0.66, 'rgba(20,10,8,0.1)'],
            [1, 'rgba(16,8,6,0.76)'],
          ]);
          c.fillRect(0, 0, w, h);
        } else {
          c.save();
          c.translate(w / 2, h / 2);
          c.scale(1, h / w);
          c.fillStyle = rad(c, 0, 0, w * 0.72, [
            [0, 'rgba(18,10,6,0.5)'],
            [0.6, 'rgba(18,10,6,0.62)'],
            [1, 'rgba(12,6,4,0.86)'],
          ]);
          c.fillRect(-w, -w, w * 2, w * 2);
          c.restore();
        }
      },
      1,
    );
    return scene.add.image(LW / 2, LH / 2, k).setDisplaySize(LW + 4, LH + 4);
  }
  // The golden title, one texture pair per letter: back (dark rim, thick side) and face (gradient, lit top edge).
  function titleLetters(scene, word, size, maxW) {
    if (!canBake()) return { width: 0, letters: [] };
    const weight = document.fonts && document.fonts.check('700 16px Fredoka') ? 700 : 600;
    const m = document.createElement('canvas').getContext('2d'),
      font = (s) => `${weight} ${s}px Fredoka, sans-serif`;
    const measure = (s) => {
      m.font = font(s);
      return [...word].map((ch) => (ch === ' ' ? s * 0.34 : m.measureText(ch).width + s * 0.045));
    };
    let adv = measure(size),
      width = adv.reduce((a, v) => a + v, 0);
    if (width > maxW) {
      size = Math.floor((size * maxW) / width);
      adv = measure(size);
      width = adv.reduce((a, v) => a + v, 0);
    }
    const side = size * 0.1;
    const letters = [...word].map((ch, i) => {
      if (ch === ' ') return { adv: adv[i] };
      const k = ['uit', ch, size, ''].join('_'),
        w = adv[i] + size * 0.6,
        h = size * 1.8;
      const setup = (c) => {
        c.font = font(size);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
      };
      bake(scene, k + 'back', w, h, (c) => {
        setup(c);
        c.lineWidth = size * 0.13;
        c.strokeStyle = '#3b1a08';
        c.save();
        c.shadowColor = 'rgba(20,6,0,0.6)';
        c.shadowBlur = size * 0.2 * PX;
        c.shadowOffsetY = size * 0.1 * PX;
        c.strokeText(ch, w / 2, h / 2 + side);
        c.restore();
        for (let d = side; d >= 0; d -= 0.5) c.strokeText(ch, w / 2, h / 2 + d);
        for (let d = side; d >= 0; d -= 0.5) {
          c.fillStyle = d > side * 0.55 ? '#a4560f' : '#c97518';
          c.fillText(ch, w / 2, h / 2 + d);
        }
      });
      bake(scene, k + 'face', w, h, (c) => {
        setup(c);
        const t = h / 2 - size * 0.4,
          b = h / 2 + size * 0.36;
        c.fillStyle = '#fffbe6';
        c.fillText(ch, w / 2, h / 2 - size * 0.012);
        c.fillStyle = lin(c, t, b, [
          [0, '#fff1b4'],
          [0.4, '#ffd34d'],
          [0.62, '#ffbf38'],
          [1, '#f08f1c'],
        ]);
        c.fillText(ch, w / 2, h / 2 + size * 0.014);
      });
      return { adv: adv[i], key: k };
    });
    return { width, letters };
  }

  // A picture of a 3D tower (the same model the map shows), rendered once with the live renderer and cropped to its
  // outline. Returns its texture key and size in world units (1 unit = 1 px on the map), or null while three.js is not ready.
  const shots = new Map();
  function tower3D(scene, type, nodes) {
    const k = 'ui3_' + type + '_' + nodes.join('');
    if (shots.has(k)) return shots.get(k);
    if (typeof W3 === 'undefined' || !W3.on || !W3.ready || !W3.towerModel || !canBake()) return null;
    const T = W3.T,
      R = W3.renderer,
      S = W3.scene,
      UW = 120,
      UH = 130,
      res = 2 * PX,
      w = Math.round(UW * res),
      h = Math.round(UH * res);
    let shot = null,
      rt = null,
      model = null;
    const hidden = [],
      bg = S.background,
      target = R.getRenderTarget(),
      clear = R.getClearColor(new T.Color()).clone(),
      alpha = R.getClearAlpha();
    const U = W3.uniforms,
      keep = ['uSnow', 'uCloud', 'uWet'].map((n) => [n, U[n].value]),
      lights = [];
    try {
      model = W3.towerModel(type, nodes);
      const at = W3.pos(W3.COLS / 2, W3.ROWS / 2, 0);
      at.y = 0;
      model.position.copy(at);
      model.traverse((o) => {
        if (o.material && o.material.blending === T.AdditiveBlending) o.visible = false;
      }); // halos have no outline to cut out
      // Same scene and lights as the map, so no shader is compiled twice; everything else is hidden for this one render.
      for (const o of S.children) {
        if (o.isLight) {
          lights.push([o, o.intensity]);
          if (o.isHemisphereLight) o.intensity = 1.25;
          else if (o.castShadow) o.intensity = 3.8;
          else if (o.isPointLight) o.intensity = 0;
        } else if (o.visible) {
          hidden.push(o);
          o.visible = false;
        }
      }
      keep.forEach(([n]) => {
        U[n].value = 0;
      });
      S.background = null;
      S.add(model);
      const cam = new T.OrthographicCamera(-UW / 2, UW / 2, UH / 2, -UH / 2, 1, 2000),
        c = Math.SQRT1_2 * Math.sqrt(0.75),
        mid = at.clone().setY(48);
      cam.position.set(mid.x + c * 700, mid.y + 350, mid.z + c * 700);
      cam.lookAt(mid);
      rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4 });
      R.setRenderTarget(rt);
      R.setClearColor(0x000000, 0);
      R.clear();
      R.render(S, cam);
      const px = new Uint16Array(w * h * 4);
      R.readRenderTargetPixels(rt, 0, 0, w, h, px);
      // Linear light to screen colour (filmic curve), and the bounds of what was drawn.
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const cx = cv.getContext('2d'),
        im = cx.createImageData(w, h),
        half = T.DataUtils.fromHalfFloat;
      const tone = (v) => {
        v *= 0.95;
        v = Math.min(1, Math.max(0, (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14)));
        return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
      };
      let x0 = w,
        x1 = 0,
        y0 = h,
        y1 = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = ((h - 1 - y) * w + x) * 4,
            a = Math.min(1, half(px[i + 3]));
          if (a < 0.02) continue;
          const o = (y * w + x) * 4;
          for (let n = 0; n < 3; n++) im.data[o + n] = tone(half(px[i + n]) / a);
          im.data[o + 3] = a * 255;
          if (a > 0.3) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      if (x1 > x0) {
        cx.putImageData(im, 0, 0);
        const cw = x1 - x0 + 1,
          ch = y1 - y0 + 1,
          out = document.createElement('canvas');
        out.width = cw;
        out.height = ch;
        const oc = out.getContext('2d');
        oc.drawImage(cv, -x0, -y0);
        oc.globalCompositeOperation = 'lighter';
        oc.globalAlpha = 0.3;
        oc.filter = `blur(${2 * res}px)`;
        oc.drawImage(cv, -x0, -y0); // a little bloom
        if (scene.textures.exists(k)) scene.textures.remove(k);
        scene.textures.addCanvas(k, out);
        shot = { key: k, w: cw / res, h: ch / res };
      }
    } catch (e) {
      console.warn('UI: no 3D tower picture, using the drawn one', e);
    }
    if (model) {
      S.remove(model);
      W3.clear(model);
    }
    hidden.forEach((o) => {
      o.visible = true;
    });
    lights.forEach(([o, v]) => {
      o.intensity = v;
    });
    keep.forEach(([n, v]) => {
      U[n].value = v;
    });
    S.background = bg;
    R.setRenderTarget(target);
    R.setClearColor(clear, alpha);
    if (rt) rt.dispose();
    shots.set(k, shot);
    return shot;
  }

  return {
    PAD,
    ICONS,
    starPath,
    flake,
    shadow,
    fresh,
    tower3D,
    bake,
    rr,
    lin,
    rad,
    rgba,
    panel,
    panelKey,
    button,
    icon,
    iconKey,
    text,
    snap,
    key,
    glow,
    scrim,
    titleLetters,
  };
})();

// Cuts a name at the space that leaves its two lines most alike. ['The Tidemother\'s', 'Daughter']
const longest = (lines) => Math.max(...lines.map((s) => s.length));
const twoLines = (s) =>
  [...s]
    .flatMap((ch, i) => (ch === ' ' ? [[s.slice(0, i), s.slice(i + 1)]] : []))
    .sort((a, b) => longest(a) - longest(b))[0] || [s];

Object.assign(IsoGame.prototype, {
  // ---------- HUD / panel / overlay ----------

  reduced() {
    return !!(typeof TDSettings !== 'undefined' && TDSettings.get('reduceMotion'));
  },

  // Enter motion for a Container or an object: a short rise and fade.
  enter(o, dy = 10, ms = 200) {
    if (!this.tweens) return;
    const y = o.homeY || 0;
    this.tweens.killTweensOf(o);
    o.setAlpha(0).setY(y + (this.reduced() ? 0 : dy));
    this.tweens.add({ targets: o, alpha: 1, y, duration: ms, ease: 'Cubic.easeOut' });
  },

  // Settings and Help hold the game while they are open, then give back the pause state they found.
  holdPause(name, on) {
    const held = this.held || (this.held = { open: new Set(), was: false });
    if (on === held.open.has(name)) return;
    this.busyAt = this.time ? this.time.now : 0; // the key that closed a window does nothing else (uiBusy)
    if (on) {
      if (!held.open.size) held.was = this.paused;
      held.open.add(name);
      this.paused = true;
    } else {
      held.open.delete(name);
      if (!held.open.size) this.paused = held.was;
    }
    this.refreshHud();
    this.refreshPanel();
  },

  // Live 3D pictures (src/world3d/ui3d.js). Shows cell `name` at x, y and hides the 2D stand-in once it is up; if the
  // live models ever fail the stand-in comes back. Returns the cell, or null when there is no live 3D.
  live3D(name, x, y, old = [], parent = null, depth = 660, at = undefined) {
    if (!this.live) return null;
    const im = UI3.image(this, name, x, y),
      cell = UI3.cells[name];
    im.setDepth(depth);
    if (parent) {
      if (at === undefined) parent.add(im);
      else parent.addAt(im, at);
    }
    // The stand-ins stay hidden while the first live frame is on its way, and show only if it does not come.
    let up = false;
    if (old.length) {
      old.forEach((o) => o.setVisible(false));
      this.time.delayedCall(1500, () => {
        if (!up)
          old.forEach((o) => {
            if (o.active) o.setVisible(true);
          });
      });
    }
    UI3.when(name, () => {
      up = true;
      old.forEach((o) => o.setVisible(false));
    });
    cell.lost = () => {
      if (this.sys.isActive()) old.forEach((o) => o.setVisible(true));
    };
    return cell;
  },

  // A modal: shade, solid card, title and a close button inside one Container. Clicks on the shade close it and never reach the map.
  modal(depth, w, h, title, onClose) {
    const X = Math.round(LW / 2 - w / 2),
      Y = Math.round(LH / 2 - h / 2);
    const shade = UIK.scrim(this, 'modal').setDepth(depth).setInteractive().setVisible(false);
    shade.on('pointerdown', (p, lx, ly, ev) => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      onClose();
    });
    const box = this.add
      .container(0, 0)
      .setDepth(depth + 1)
      .setVisible(false);
    // The card itself swallows clicks, so a miss between two buttons does not close the window.
    const guard = this.add.zone(X, Y, w, h).setOrigin(0).setInteractive();
    guard.on('pointerdown', (p, lx, ly, ev) => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    });
    box.add([
      UIK.panel(this, X, Y, w, h, 'solid', 0, 20),
      guard,
      UIK.text(this, X + 26, Y + 18, title, 26, { bold: true }),
    ]);
    this.makeButton(X + w - 48, Y + 18, '', onClose, 0, { w: 32, h: 32, icon: 'close', iconSize: 15, parent: box });
    return {
      X,
      Y,
      shade,
      box,
      show: (on) => {
        shade.setVisible(on);
        box.setVisible(on);
        if (on) {
          this.showHint(null);
          this.enter(box);
        }
      },
    };
  },

  makeButton(x, y, label, cb, depth = 660, opts = {}) {
    const w = opts.w || 120;
    const left = opts.align === 'center' ? x - w / 2 : x;
    return new UIButton(this, left, y, w, label, cb, depth, opts);
  },

  togglePause() {
    if (this.over || this.settingsOpen || this.helpOpen) return;
    this.paused = !this.paused;
    this.events.emit('td:pause', { paused: this.paused });
    this.refreshHud();
    this.refreshPanel(); // the context chip says so for as long as it lasts
  },

  // A large announcement on a dark ribbon that fades by itself (used for the boss wave).
  showBanner(text, color) {
    const y = 190,
      W = Math.min(LW - 40, 760);
    const band = this.add.image(
      LW / 2,
      y,
      UIK.bake(this, 'uiband_' + W, W, 84, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, w, 0),
          l = c.createLinearGradient(0, 0, w, 0);
        [
          [0, 0],
          [0.25, 0.8],
          [0.75, 0.8],
          [1, 0],
        ].forEach(([o, a]) => {
          g.addColorStop(o, `rgba(23,14,8,${a})`);
          l.addColorStop(o, `rgba(255,211,77,${a})`);
        });
        c.fillStyle = g;
        c.fillRect(0, 4, w, h - 8);
        c.fillStyle = l;
        c.fillRect(0, 4, w, 1.5);
        c.fillRect(0, h - 5.5, w, 1.5);
      }),
    );
    const t = UIK.text(this, LW / 2, y, text, 42, { bold: true, color, origin: 0.5 }).setShadow(
      0,
      3,
      'rgba(20,6,0,0.8)',
      6 * PX,
    );
    band.setScale((this.reduced() ? 1 : 0.7) / PX, 1 / PX);
    const box = this.add.container(0, 0).setDepth(720).setAlpha(0).add([band, t]);
    if (this.tweens) {
      this.tweens.add({ targets: box, alpha: 1, duration: 200, ease: 'Cubic.easeOut' });
      this.tweens.add({ targets: band, scaleX: 1 / PX, duration: 420, ease: 'Cubic.easeOut' });
      this.tweens.add({ targets: box, alpha: 0, duration: 300, delay: 2000, ease: 'Cubic.easeIn' });
    }
    this.time.delayedCall(2400, () => box.destroy());
  },

  // Short notices under the top bar: at most two on screen, never the same text twice.
  // Errors are red-tinted and stay 1.5 s; neutral notices stay 1 s.
  showMsg(text, ms, tone) {
    void ms;
    if (!text || !this.toasts) return;
    if (this.toasts.some((t) => t.msg === text)) return;
    if (/^Click where the/.test(text)) return; // the context chip says this for as long as an ability is armed
    const error = tone === 'error';
    if (error && this.game && this.voicedAt !== this.game.loop.frame) {
      Sfx.ui('deny');
      this.voice();
    } // a soft no, once, however the press came
    const look = { bold: true, color: error ? '#ffe3d8' : UI.ink, origin: 0.5, depth: 731 };
    let label = UIK.text(this, LW / 2, 0, text, 14, look);
    if (Number(label.width) > LW - 52) {
      label.destroy(); // an upright phone: on two lines
      label = UIK.text(this, LW / 2, 0, text, 14, { ...look, wrap: LW - 64, align: 'center' });
    }
    const h = Math.max(34, Math.ceil((Number(label.height) || 0) + 16));
    const w = Math.max(144, Math.ceil(((Number(label.width) || 0) + 36) / 16) * 16);
    const gfx = UIK.panel(this, LW / 2 - w / 2, 0, w, h, error ? 'error' : 'panel', 730, 17);
    const t = { msg: text, label, gfx, error, w, h, y: 0 };
    this.toasts.unshift(t);
    while (this.toasts.length > 2) this.dismissToast(this.toasts[this.toasts.length - 1]);
    this.layoutToasts();
    if (this.tweens) {
      const dy = this.reduced() ? 0 : 10;
      label.setAlpha(0);
      gfx.setAlpha(0);
      this.tweens.add({ targets: [label, gfx], alpha: 1, duration: 160, ease: 'Cubic.easeOut' });
      if (dy)
        this.tweens.add({
          targets: [label, gfx],
          y: { from: (o) => o.y - dy, to: (o) => o.y },
          duration: 160,
          ease: 'Cubic.easeOut',
        });
    }
    this.time.delayedCall(Math.max(error ? 1500 : 1000, /again|uses up/i.test(text) ? 2400 : 0), () =>
      this.dismissToast(t),
    );
  },

  dismissToast(t) {
    const i = this.toasts.indexOf(t);
    if (i < 0) return;
    this.toasts.splice(i, 1);
    this.layoutToasts();
    // Removed at once: a fading notice would still count as text on screen next to the new one.
    t.gfx.destroy();
    t.label.destroy();
  },

  // ---------- text panels ----------

  // ---------- banners ----------
  // One slot for big 3D letters: wave and season cards, the boss card and the end-of-run title.
  wordUp(text, look, o = {}) {
    const c = UI3.cells.word;
    if (!this.word3D) this.word3D = UI3.image(this, 'word', LW / 2, 118);
    Object.assign(c, {
      on: true,
      ready: false,
      then: null,
      manual: true,
      text,
      look,
      dry: look === 'ash',
      built: null,
      out: undefined,
      drop: 26,
      emblem: o.emblem === undefined ? null : o.emblem,
    });
    if (this.tweens) this.tweens.killTweensOf(this.word3D);
    this.word3D
      .setPosition(o.x || LW / 2, o.y || 112)
      .setScale((o.k || 1) / UI3.res)
      .setDepth(o.depth || 722)
      .setAlpha(0);
    UI3.when('word', () => this.word3D.setAlpha(1));
  },

  // A title card low on the screen, clear of the gate where the wave comes in: 3D letters, one line of detail, and the boss himself on his wave. It never takes
  // clicks and leaves by itself.
  showCard(text, sub, o = {}) {
    const no = (this.cardNo = (this.cardNo || 0) + 1); // a card still waiting gives way to a newer one
    if (this.live && !UI3.live && !UI3.dead && (o.tries || 0) < 12) {
      // the 3D letters need a moment after loading
      this.time.delayedCall(250, () => {
        if (!this.over && this.cardNo === no)
          this.showCard(text, sub, Object.assign({}, o, { tries: (o.tries || 0) + 1 }));
      });
      return;
    }
    if (!this.live || !UI3.live) {
      this.showBanner(text, o.color || UI.accent);
      return;
    }
    if (this.over) return;
    this.hideBanner(true);
    const cx = this.freeCx(),
      y = midY(428),
      box = this.add.container(0, 0).setDepth(721),
      hold = o.hold || 1900,
      lines = UPRIGHT && text.length > 17 ? twoLines(text) : [text], // upright a long name takes two lines, so its letters stay large
      two = lines.length > 1,
      k = Math.min(
        o.k || 0.86,
        UPRIGHT ? Math.min(0.7, (LW - 24) / Math.min(620, 45 * longest(lines) * (two ? 0.8 : 1))) : 1,
      ),
      side = UPRIGHT ? 0 : 60; // the words make room for the boss; upright he stands over them
    const W = 700,
      back = this.add
        .image(
          cx,
          y + 8,
          UIK.bake(
            this,
            'uicard',
            350,
            90,
            (c, w, h) => {
              c.translate(w / 2, h / 2);
              c.scale(1, h / w);
              c.fillStyle = UIK.rad(c, 0, 0, w / 2, [
                [0, 'rgba(22,12,8,0.72)'],
                [0.5, 'rgba(22,12,8,0.44)'],
                [1, 'rgba(22,12,8,0)'],
              ]);
              c.fillRect(-w, -w, w * 2, w * 2);
            },
            1,
          ),
        )
        .setDisplaySize(W, 190);
    box.add(back);
    if (UI3.cells.word.direct) {
      back.setVisible(false);
      UI3.shade = back;
    } // drawn with the letters, under them (W.letters)
    if (sub) {
      const line = UIK.text(this, cx, y + 55, sub, 16, {
        bold: true,
        wrap: UPRIGHT ? LW - 40 : 0,
        align: 'center',
        color: o.color || UI.ink,
        origin: 0.5,
      }).setShadow(0, 2, 'rgba(20,8,0,0.95)', 6 * PX);
      if (o.foe && side) line.setX(Math.round(Math.max(cx + side, cx - 136 + (Number(line.width) || 0) / 2))); // a long line starts beside the boss
      box.add(line);
    }
    this.banner = box;
    box.foe = !!o.foe;
    this.layoutToasts();
    this.enter(box, 0, 260);
    const foe = o.foe ? UI3.cells.foe : null;
    if (foe) {
      if (!this.foe3D) this.foe3D = UI3.image(this, 'foe', 0, 0).setDepth(723);
      Object.assign(foe, { on: true, ready: false, then: null, manual: true, t: 0, boss: o.foe });
      const fx = UPRIGHT ? cx : cx - 206;
      this.foe3D.setPosition(fx, UPRIGHT ? y - (two ? 142 : 118) : y + 12).setAlpha(0);
      UI3.when('foe', () => {
        this.foe3D.setX(fx - 30);
        this.tweens.add({ targets: this.foe3D, alpha: 1, x: fx, duration: 320, ease: 'Cubic.easeOut' });
      });
    }
    this.wordUp(lines.join('\n'), o.look || 'gold', {
      x: cx + (foe ? side : 0),
      y: two ? y - 14 : y,
      k: foe ? Math.min(0.72, k) : k,
      emblem: o.emblem,
    });
    this.bannerTimer = this.time.delayedCall(hold, () => this.hideBanner());
  },

  hideBanner(now) {
    const box = this.banner;
    if (!box) return;
    this.banner = null;
    this.bannerOff = this.time.now + (now ? 0 : 280); // its letters are still going
    if (this.bannerTimer) this.bannerTimer.remove(false);
    this.layoutToasts();
    if (now) {
      box.destroy();
      for (const [o, cell] of [
        [this.word3D, 'word'],
        [this.foe3D, 'foe'],
      ])
        if (o) {
          this.tweens.killTweensOf(o);
          o.setAlpha(0);
          Object.assign(UI3.cells[cell], { on: false, then: null }); // nor may it come up when its picture is ready
        }
      return;
    }
    const word = this.word3D,
      foe = this.foe3D;
    this.tweens.killTweensOf([box, word, foe]);
    this.tweens.add({ targets: [word, foe].filter(Boolean), alpha: 0, y: '-=14', duration: 260, ease: 'Cubic.easeIn' });
    this.tweens.add({
      targets: box,
      alpha: 0,
      duration: 260,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        box.destroy();
        if (!this.banner && !this.over) {
          UI3.cells.word.on = false;
          UI3.cells.foe.on = false;
        }
      },
    });
  },
});
