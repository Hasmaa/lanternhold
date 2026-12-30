// World 3D effects, part three: Verdant Snare and Dawnlight, the bosses' spells with their warnings, and the moments of a
// run: a boon taken, a mastery, a rank, a boss phase, the last kill, the end of a run on the island.
//
// A part of fx.js (toolkit K, see its head). Events: td:ability (bloom, dawn), td:bossCast { e, spell, x, y, ms, radius },
// td:bossSpell, td:silence, td:burrow, td:reveal, td:split, td:boon, td:mastery, td:rank, td:bossPhase, td:slowmo.
// Everything is optional: a missing radius, an unknown boss or an unknown spell gets the plain look.
'use strict';

W3.fxParts = W3.fxParts || [];
W3.fxParts.push(
  (() => {
    let K, W, TAU, rnd, lerp, clamp01, put, ground, air, spawn;
    const NO = [],
      P = { x: 0, y: 0 },
      Q = { x: 0, y: 0 };

    // ---------- marks that lie flat and change: { type, x, y, r, hex, ms, grow, m, gain, peak } ----------
    // grow is the time (ms) in which the mark's k runs from 0 to its end; it fades over its last share `out`.
    const flats = [];
    function flat(type, x, y, r, hex, ms, o = {}) {
      const f = {
        type,
        x,
        y,
        r,
        hex,
        ms,
        t0: K.now() + (o.wait || 0),
        grow: o.grow || ms,
        k0: o.k0 || 0,
        k1: o.k1 === undefined ? 1 : o.k1,
        m: o.m || 0,
        gain: o.gain || 1.4,
        peak: o.peak === undefined ? 1 : o.peak,
        out: o.out || 0.3,
        add: o.add || 0,
        ease: o.ease || 2,
        seed: Math.random(),
      };
      flats.push(f);
      return f;
    }
    function drawFlats() {
      const now = K.now();
      for (let i = flats.length - 1; i >= 0; i--) {
        const f = flats[i],
          t = now - f.t0;
        if (t < 0) continue;
        if (t >= f.ms) {
          flats[i] = flats[flats.length - 1];
          flats.pop();
          continue;
        }
        const u = Math.min(1, t / f.grow),
          k = lerp(f.k0, f.k1, 1 - Math.pow(1 - u, f.ease)),
          a = f.peak * Math.min(1, (1 - t / f.ms) / f.out);
        if (f.type === K.CRACKS)
          put(
            ground,
            K.CRACKS,
            f.x,
            f.y,
            f.r,
            f.r,
            0,
            f.seed,
            Math.max(0, 1 - (t / f.ms) * 1.2),
            f.hex,
            f.gain,
            a,
            f.add,
            k,
          );
        else put(ground, f.type, f.x, f.y, f.r, f.r, 0, f.seed, k, f.hex, f.gain, a, f.add, f.m);
      }
    }

    // ---------- Verdant Snare ----------
    const BLOOM = [0xff8cc0, 0xffffff, 0xffc4e0, 0xffe27a];
    function snare(x, y, R, hold) {
      const RUN = 380;
      flat(K.ROOTS, x, y, R * 1.12, 0x5f8a34, RUN + hold + 1000, { grow: RUN, out: 0.2, gain: 1.1 });
      K.decal(K.SCORCH, x, y, R * 0.4, 2600);
      K.ring(x, y, R * 1.05, 0xa8f050, 1.7, RUN + 160, 0.9);
      K.ring(x, y, R * 0.6, 0xfff0a0, 1.2, RUN, 0.4, 80);
      K.light(x, y, 40, 0xa0f050, 0.75, 700, true);
      W.pulse(0.03);
      K.glow(x, y, 10, R * 0.7, 0x9ae040, 1.1, 420);
      K.rays(x, y, 10, R * 1.1, 0xc0f060, 1.5, 460);
      // the earth jumps as the roots run out below it
      K.emit(RUN, 26, (u) => {
        const r = R * (0.1 + 0.9 * u);
        for (let i = 0; i < 4; i++) {
          const a = rnd(TAU),
            px = x + Math.cos(a) * r,
            py = y + Math.sin(a) * r * 0.5;
          K.shatter(px, py, 1, 1, 90, 2.4, K.EARTH(), 0, 900, 1.5);
          const p = spawn(K.PUFF, px, py, 1, W.season === 0 ? 0xe4eaf4 : 0x9a7a52, rnd(420, 760));
          p.vz = 18;
          p.size = 3;
          p.end = rnd(9, 14);
          p.alpha = 0.45;
          p.asp = 0.75;
          p.dep = -5;
        }
      });
      // three rings of vines: a wall that leans in, a tangle, and tall shoots in the middle
      for (const [d, n, h, inward] of [
        [0.96, 22, 40, true],
        [0.68, 15, 32, true],
        [0.38, 9, 38, false],
        [0.12, 4, 48, false],
      ])
        for (let i = 0; i < n; i++) {
          const a = ((i + rnd(-0.35, 0.35)) / n) * TAU,
            q = d * R * rnd(0.92, 1.06),
            dx = Math.cos(a),
            dy = Math.sin(a);
          K.vine(
            x + dx * q,
            y + dy * q * 0.5,
            Math.atan2(dy - dx, dx + dy) + (inward ? Math.PI : 0) + rnd(-0.6, 0.6),
            h * rnd(0.75, 1.2),
            d * RUN + rnd(90),
            hold * rnd(0.88, 1.06),
            0,
            i % 2 ? K.pick(BLOOM) : 0,
            460,
          );
        }
      K.after(RUN + 260, () => {
        // it blooms: flowers open flat on the ground between the vines
        for (let i = 0; i < 26; i++) {
          const a = rnd(TAU),
            d = R * Math.sqrt(rnd(0.02, 0.95)),
            p = spawn(
              K.FLOWER,
              x + Math.cos(a) * d,
              y + Math.sin(a) * d * 0.5,
              0,
              K.pick(BLOOM),
              hold * rnd(0.8, 1.05) + 300,
            );
          p.flat = true;
          p.heat = 5;
          p.prog = 2;
          p.size = p.end = rnd(4, 7.5);
          p.alpha = 1.5;
          p.spin = 0;
          p.wait = rnd(260);
        }
        K.petals(x, y, R, 34, 34, 0xffb0d4, 2200);
        K.twinkles(x, y, R * 0.9, 50, 18, 0xfff0a0, 1100, 1.9);
        K.ring(x, y, R, 0xffb0d8, 1, 520, 0.5);
      });
      K.emit(hold + RUN, 90, () => {
        K.spores(x, y, R, 2, 0xc8f060, 1400);
        if (Math.random() < 0.5)
          K.leaves(x + rnd(-R, R) * 0.7, y + rnd(-R, R) * 0.35, rnd(20, 36), 1, 14, [0x8ac850, 0xb8e070], 1500);
      });
      K.after(RUN + hold, () => {
        K.leaves(x, y, 20, 26, 80, [0x8a7a34, 0xa88a40, 0x6a7a30], 1700);
        K.petals(x, y, R, 30, 16, 0xe8c8b0, 1800);
      }); // and withers
    }

    // ---------- after the meteor and the nova (their own show is in fx.js) ----------
    // The ground stays split and glowing, a second wave of dust rolls out, and embers sink back out of the smoke.
    function afterMeteor(x, y, R) {
      flat(K.CRACKS, x, y, R * 1.45, 0xffffff, 5200, { grow: 260, gain: 1.15, out: 0.35 });
      K.after(130, () => K.dustRing(x, y, R * 1.7, 24, W.season === 0 ? 0xe4eaf4 : 0xb59a78, 0.42));
      K.heat(x, y, 0, R, 2200, 1.3);
      K.emit(1700, 60, () => {
        for (let i = 0; i < 2; i++) {
          const a = rnd(TAU),
            d = R * 1.5 * Math.sqrt(rnd()),
            p = spawn(
              K.GLOW,
              x + Math.cos(a) * d,
              y + Math.sin(a) * d * 0.5,
              rnd(70, 130),
              i ? 0xff7a24 : 0xffb050,
              rnd(1200, 2000),
            );
          p.vz = -rnd(24, 60);
          p.size = rnd(1.4, 2.6);
          p.end = 0.5;
          p.gain = 3;
          p.add = 1;
          p.sway = 9;
        }
      });
    }
    // Curtains of cold light stand over the ice, and the air glitters until it melts.
    function afterNova(x, y, R) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        K.pillar(
          x + Math.cos(a) * R * 0.62,
          y + Math.sin(a) * R * 0.31,
          17,
          92,
          i % 2 ? 0x74d8ff : 0x9a9cff,
          1500,
          0.85,
          160 + i * 45,
        );
      }
      K.emit(2100, 80, () => K.twinkles(x, y, R * 0.95, 60, 2, 0xd8f4ff, 700, 1.9));
    }

    // ---------- Dawnlight ----------
    const dawn = { until: 0, t0: 0, x: 0, y: 0, R: 0, ms: 1700, lit: [] };
    const keepAt = () => K.roadEnd() || { sx: 0, sy: 0 };
    function sunrise(hold) {
      const p = keepAt(),
        x = p.sx,
        y = p.sy,
        now = K.now();
      let R = 520;
      const g = K.scene();
      for (const [c, r] of [
        [0, 0],
        [W.COLS, 0],
        [0, W.ROWS],
        [W.COLS, W.ROWS],
      ]) {
        K.pj(c, r, P);
        R = Math.max(R, Math.hypot(P.x - x, (P.y - y) * 2) * 1.05);
      }
      Object.assign(dawn, { until: now + hold, t0: now, x, y, R, lit: [] });
      flat(K.DAWN, x, y, R, 0xffc458, dawn.ms, { ease: 1.35, out: 0.25, gain: 1.35, add: 0.55, peak: 0.62 });
      flat(K.DAWN, x, y, R, 0xff9a50, dawn.ms, { wait: 170, ease: 1.35, out: 0.3, gain: 1.1, add: 0.6, peak: 0.38 });
      // the lantern flares: a small sun stands up over the keep
      K.pillar(x, y, 44, 170, 0xffc050, 2200, 1.5);
      K.sigil(x, y, 74, 0xffc040, 9, 2400, 1.6);
      K.rays(x, y, 60, 150, 0xffc860, 1.6, 1100, K.NONE);
      K.rays(x, y, 60, 96, 0xffe8a0, 1.5, 1500, K.NONE);
      K.glow(x, y, 60, 90, 0xffa040, 1.1, 1300, K.GLOW, K.NONE);
      K.glow(x, y, 60, 46, 0xffe0a0, 2, 800, K.FLARE, K.NONE);
      for (let i = 0; i < 10; i++)
        K.comet(
          K.helix(x, y, 34, 150, 1.2, (i / 10) * TAU),
          1100,
          0.45,
          2.6,
          i % 2 ? 0xffd060 : 0xfff0b0,
          1.9,
          i * 45,
          { pts: 22 },
        );
      K.twinkles(x, y, 60, 120, 34, 0xffe090, 1700, 2);
      K.light(x, y, 70, 0xffb850, 1.5, 1300, true);
      W.pulse(0.06);
    }
    // The front reaches things one by one: towers catch the light, hidden foes stand out for a moment.
    function stepDawn(game, dt) {
      const now = K.now();
      if (game.dawnMore > 0) dawn.until = Math.max(dawn.until, now + game.dawnUntil - game.gameTime); // kills keep it up (Long Morning)
      if (now > dawn.until && now > dawn.t0 + dawn.ms) return;
      const u = Math.min(1, (now - dawn.t0) / dawn.ms),
        front = (1 - Math.pow(1 - u, 1.35)) * dawn.R;
      if (u < 1)
        for (const list of [game.towers || NO, game.enemies || NO])
          for (const o of list) {
            if (dawn.lit.includes(o)) continue;
            K.pj(o.x, o.y, P);
            if (Math.hypot(P.x - dawn.x, (P.y - dawn.y) * 2) > front) continue;
            dawn.lit.push(o);
            const x = P.x,
              y = P.y;
            if (o.def && o.def.r) {
              if (o.veiled || o.under) K.ring(x, y, 26, 0xffe8b0, 1.4, 500, 0.4);
            } else {
              const z = K.top(o);
              K.ring(x, y, 34, 0xffd060, 1.4, 520, 0.7);
              K.pillar(x, y, 17, z * 0.8, 0xffc850, 900, 1);
              K.glow(x, y, z, 17, 0xffe090, 1.9, 420, K.FLARE, 8);
              K.twinkles(x, y, 16, z, 6, 0xffe090, 900, 1.9);
            }
          }
      if (now < dawn.until && dt > 0)
        for (const t of game.towers || NO) {
          // while it lasts, sparks of morning climb the towers
          K.pj(t.x, t.y, P);
          put(ground, K.GLOW, P.x, P.y, 34, 34, 0, 0, 0, 0xffc050, 1, 0.3 * Math.min(1, (dawn.until - now) / 500), 0.9);
          if (Math.random() < dt * 5) {
            const a = rnd(TAU),
              p = spawn(K.FLARE, P.x + Math.cos(a) * 17, P.y + Math.sin(a) * 8.5, rnd(6), 0xffd870, rnd(600, 1000));
            p.vz = rnd(40, 80);
            p.size = p.end = rnd(2, 3.6);
            p.gain = 2;
            p.sway = 3;
          }
        }
    }

    // ---------- bosses ----------
    // look: the pattern of the warning; two colours for everything the boss does; what its strike looks like.
    const BOSS = {
      warden: {
        look: 0,
        hex: 0xffb43c,
        two: 0x6fb7ff,
        strike(x, y, R) {
          K.ring(x, y, R * 1.15, 0xffc860, 1.7, 420, 0.6);
          K.dustRing(x, y, R, 22, W.season === 0 ? 0xe4eaf4 : 0xb59a78, 0.45);
          K.shatter(x, y, 4, 22, 150, 3.4, [0x8f8474, 0xb0a288, 0x7c838e], 0, 1300, 1.3);
          flat(K.CRACKS, x, y, R, 0xffb050, 2600, { grow: 200, gain: 0.9 });
          for (let i = 0; i < 9; i++) {
            const a = (i / 9) * TAU,
              px = x + Math.cos(a) * R * 0.92,
              py = y + Math.sin(a) * R * 0.46;
            K.pillar(px, py, 9, 34, i % 2 ? 0x6fb7ff : 0xffd070, 900, 1.3, i * 26);
            K.sparks(px, py, 3, 3, 90, 0xffd080, 2);
          }
        },
      },
      tidemother: {
        look: 1,
        hex: 0x3cd6d8,
        two: 0xc8f6ff,
        strike(x, y, R) {
          flat(K.TIDE, x, y, R * 1.25, 0x1e7f92, 2200, { grow: 700, k0: 0.1, out: 0.45, gain: 1 });
          K.ring(x, y, R * 1.2, 0xc8f8ff, 1.3, 620, 0.5, 60);
          for (let i = 0; i < 16; i++) {
            const a = ((i + rnd(0.5)) / 16) * TAU,
              d = R * rnd(0.6, 1.1),
              h = rnd(30, 64);
            K.comet(
              (u, o) => {
                o.x = x + Math.cos(a) * d * u;
                o.y = y + Math.sin(a) * d * 0.5 * u;
                o.z = 4 * h * u * (1 - u);
              },
              rnd(480, 700),
              0.6,
              rnd(3.5, 6),
              i % 3 ? 0x9fdce6 : 0xf0fcff,
              0.95,
              0,
              {
                look: K.SMOKE,
                head: false,
                pts: 12,
                onEnd: () => K.ring(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 9, 0xd8f8ff, 1, 340, 0.3),
              },
            );
          }
          for (let i = 0; i < 46; i++) {
            const a = rnd(TAU),
              v = rnd(60, 190),
              p = spawn(K.STREAK, x, y, 6, 0xc4f2fa, rnd(500, 900));
            p.vx = Math.cos(a) * v;
            p.vy = Math.sin(a) * v * 0.5;
            p.vz = rnd(80, 230);
            p.g = 420;
            p.size = 1.7;
            p.gain = 1.2;
          }
          K.steam(x, y, R * 0.6, 10, 1100, 0.3);
        },
      },
      kiln: {
        look: 2,
        hex: 0xff6a1e,
        two: 0xffc040,
        strike(x, y, R) {
          flat(K.CRACKS, x, y, R * 1.15, 0xffffff, 4200, { grow: 240, gain: 1.1 });
          K.explosion(x, y, 1.15, { clean: true });
          K.ring(x, y, R * 1.15, 0xff8a30, 1.7, 460, 0.9);
          K.heat(x, y, 0, R, 1400, 1.8);
          for (let i = 0; i < 8; i++) {
            const a = ((i + rnd(0.5)) / 8) * TAU,
              d = R * rnd(0.45, 0.95),
              px = x + Math.cos(a) * d,
              py = y + Math.sin(a) * d * 0.5;
            K.after(60 + i * 45, () => {
              K.fireball(px, py, 2, 5, 13, 0x4a403e, 560);
              K.flames(px, py, 6, 2, 1700, 12);
              K.shatter(px, py, 3, 3, 130, 2.8, 0x3a2e2a, 1, 1500, 1.5);
            });
          }
        },
      },
      briar: {
        look: 3,
        hex: 0xff5a9e,
        two: 0x8ed040,
        strike(x, y, R) {
          flat(K.ROOTS, x, y, R * 1.15, 0x5a4a3a, 2600, { grow: 260, gain: 1 });
          K.ringOfVines(x, y, R * 0.9, 16, 40, 1300, 0, 0xff4a90, 160);
          K.ringOfVines(x, y, R * 0.45, 8, 34, 1200, 0, 0xff80b0, 120, false);
          K.ring(x, y, R * 1.1, 0xff70b0, 1.5, 460, 0.8);
          K.petals(x, y, R, 40, 26, 0xff5a90, 1900);
          K.mist(x, y, R, 6, 0x9a5a80, 1400, 0.28);
          K.shatter(x, y, 2, 14, 120, 2.6, K.EARTH(), 0, 1100, 1.4);
        },
      },
      king: {
        look: 4,
        hex: 0x9a5cff,
        two: 0xd8b8ff,
        strike(x, y, R) {
          const d = spawn(K.DOME, x, y, 0, 0x4a1c9a, 620);
          d.size = R * 0.3;
          d.end = R * 1.15;
          d.rot = 0;
          d.heat = 1;
          d.gain = 0.9;
          d.alpha = 0.8;
          d.dep = -10;
          d.add = 0.1;
          K.ring(x, y, R * 1.2, 0xb080ff, 1.8, 520, 0.9);
          K.ring(x, y, R * 0.7, 0x5020c0, 1.4, 700, 0.5, 90);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * TAU + 0.4;
            K.after(i * 50, () => K.skyBolt(x + Math.cos(a) * R * 0.6, y + Math.sin(a) * R * 0.3, 110, 0xa070ff, 1.2));
          }
          for (let i = 0; i < 26; i++) {
            const a = rnd(TAU),
              q = R * rnd(0.2, 1),
              p = spawn(K.PUFF, x + Math.cos(a) * q, y + Math.sin(a) * q * 0.5, 2, 0x2a1a44, rnd(900, 1600));
            p.vz = rnd(24, 80);
            p.drag = 1;
            p.size = 5;
            p.end = rnd(12, 20);
            p.alpha = 0.55;
            p.dep = -7;
          }
          K.light(x, y, 40, 0x8a50ff, 0.7, 500, true);
        },
      },
      plain: {
        look: 5,
        hex: 0xff5a5a,
        two: 0xffb060,
        strike(x, y, R) {
          K.ring(x, y, R * 1.15, 0xff8a60, 1.7, 460, 0.8);
          K.dustRing(x, y, R, 18, 0x9a8a96, 0.45);
          K.shatter(x, y, 4, 16, 140, 3, K.EARTH(), 0, 1200, 1.3);
          K.rays(x, y, 10, R * 1.4, 0xff9a60, 1.7, 360);
        },
      },
    };
    const styleOf = (e) => BOSS[(e && e.boss && e.boss.id) || ''] || BOSS.plain;
    const HUES = { plain: [0xffa040, 0xc060ff] },
      hues = (e) => {
        const b = styleOf(e);
        return b === BOSS.plain ? HUES.plain : [b.hex, b.two];
      };
    // Warnings in the making. A spell with targets warns at each of them; a spell on himself (radius 0) shows a small mark at
    // his feet; one that covers the island (radius over 8) a wide one round him and a small one under every tower.
    const casts = [],
      ONE = [null];
    function sizeOf(ev) {
      const r = ev.radius === undefined ? ev.r : ev.radius;
      return (
        (r === undefined
          ? 1.4
          : r <= 0
            ? 1.9
            : ev.targets && ev.targets.length
              ? r * 1.6
              : /* round the tower, not under it */ r > 8
                ? 3
                : r) * W.U
      );
    }
    function spots(ev, fn) {
      const list = ev.targets && ev.targets.length ? ev.targets : ONE;
      for (const t of list) {
        const at = t && isFinite(t.x) ? t : isFinite(ev.x) ? ev : ev.e;
        if (at && isFinite(at.x)) {
          const p = proj(at.x, at.y);
          fn(p.sx, p.sy, t);
        }
      }
    }
    function castStart(ev) {
      const e = ev.e,
        s = styleOf(e),
        ms = Math.max(200, ev.ms || 1000),
        R = sizeOf(ev),
        add = (x, y, r, small, t) => {
          if (casts.length < 48)
            casts.push({
              small: !!small,
              e,
              t, // the tower it is meant for, if it has one
              spell: ev.spell,
              x,
              y,
              R: r,
              t0: K.now(),
              ms,
              s,
              gone: 0,
              seed: Math.random(),
            });
        };
      spots(ev, (x, y, t) => add(x, y, R, false, t));
      if (ev.radius > 8)
        for (const t of K.scene().towers || NO) {
          const p = proj(t.x, t.y);
          if (casts.length < 40) add(p.sx, p.sy, 0.7 * W.U, true);
        }
      if (!e || !e.def) return;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU;
        K.comet(
          (u, o) => {
            const q = K.foeAt(e, Q),
              r = 46 * (1 - u) + 4,
              w = a + u * 3;
            o.x = q.x + Math.cos(w) * r;
            o.y = q.y + Math.sin(w) * r * 0.5;
            o.z = K.chest(e) * 1.7 * u;
          },
          Math.min(900, ms * 0.8),
          0.4,
          2.2,
          i % 2 ? s.hex : s.two,
          1.8,
          i * ms * 0.03,
          { pts: 12 },
        );
      } // he gathers his strength
    }
    // Spells that are not a blow on the ground. (x, y): his feet, R: the reach in px, z: his chest.
    const SPELL = {
      rally(x, y, R) {
        K.ring(x, y, R, 0xffb43c, 1.5, 620, 0.35);
        K.ring(x, y, R * 0.7, 0xffd890, 1.2, 560, 0.4, 110);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          K.comet(
            (u, o) => {
              o.x = x + Math.cos(a) * R * 0.95 * u;
              o.y = y + Math.sin(a) * R * 0.475 * u;
              o.z = 8 + 18 * Math.sin(u * 3.1);
            },
            460,
            0.35,
            2.6,
            0xffc050,
            1.8,
            (i % 3) * 40,
          );
        }
      },
      raincall(x, y, R, z) {
        K.pillar(x, y, 26, 210, 0x6fd0e8, 1500, 1.3);
        jets(x, y, 12, 190);
        K.ring(x, y, 90, 0xbdf0ff, 1.2, 760, 0.5);
        K.steam(x, y, 40, 9, 1500, 0.26);
      },
      spawnlings(x, y) {
        jets(x, y, 12, 120);
        K.ring(x, y, 92, 0xc8f8ff, 1.2, 520, 0.6);
      },
      stoke(x, y, R, z) {
        K.pillar(x, y, 28, 110, 0xff7a20, 1000, 1.6);
        K.fireball(x, y, 6, 10, 20, 0x4a403e, 700);
        K.flames(x, y, 62, 14, 2200, 15);
        K.ring(x, y, 104, 0xff8a30, 1.7, 520, 0.8);
        K.heat(x, y, z, 40, 1400, 1.7);
        flat(K.CRACKS, x, y, 92, 0xffffff, 3000, { grow: 260 });
      },
      brood(x, y) {
        // tar is flung out from under her skirts and splashes up wherever a slime comes out of it
        for (const o of (K.scene().enemies || NO).filter((q) => q.type === 'splitter' && q.hp > 0).slice(-2)) {
          const p = K.foeAt(o, Q),
            ox = p.x,
            oy = p.y;
          tar(ox, oy, 0);
          K.comet(
            (u, c) => {
              c.x = lerp(x, ox, u);
              c.y = lerp(y + 6, oy, u);
              c.z = 14 * (1 - u) + 150 * u * (1 - u);
            },
            330,
            0.7,
            9,
            0x2c1a3e,
            1,
            0,
            { look: K.SMOKE, pts: 14, over: true, onEnd: () => tar(ox, oy, 1) },
          );
        }
        K.ring(x, y, 118, 0xb060ff, 1.8, 620, 0.9);
        K.ring(x, y, 84, 0xff5a9e, 1.4, 480, 0.6, 80);
        K.mist(x, y, 66, 10, 0x3a3044, 1300, 0.5);
        K.ringOfVines(x, y, 60, 11, 34, 700, 0, 0, 120);
        K.petals(x, y, 62, 30, 16, 0xff5a90);
      },
      bramble(x, y, R, z) {
        K.ringOfVines(x, y, 50, 14, z * 1.9, 1900, 0, 0xff4a90, 260);
        K.ringOfVines(x, y, 34, 9, z * 2.4, 1900, 0, 0, 260);
        K.leaves(x, y, z, 12, 90, 0x8ac850);
        K.ring(x, y, 88, 0xff70b0, 1.4, 460, 0.7);
      },
      court(x, y) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU,
            px = x + Math.cos(a) * 76,
            py = y + Math.sin(a) * 38;
          K.pillar(px, py, 13, 70, i % 2 ? 0x9a5cff : 0xd8b8ff, 1100, 1.3, i * 50);
          K.mist(px, py, 12, 1, 0x2e2440, 1100, 0.45);
        }
        K.ring(x, y, 96, 0x9a5cff, 1.5, 620, 0.6);
      },
      shroud(x, y, R) {
        K.ring(x, y, R, 0x6a48c8, 1.4, 820, 0.8);
        K.mist(x, y, R * 1.3, 24, 0x332648, 2300, 0.42);
        K.twinkles(x, y, R * 0.8, 40, 16, 0xa880ff, 1300, 1.7);
      },
      snuff(x, y) {
        flat(K.DAWN, x, y, 620, 0x7a4ae0, 1500, { ease: 1.5, gain: 1.2, add: 0.1, out: 0.3 });
        K.ring(x, y, 170, 0x9a5cff, 1.7, 800, 0.9);
        K.mist(x, y, 90, 14, 0x241a38, 1700, 0.5);
        for (const t of (K.scene().towers || NO).slice(0, 40)) {
          const p = proj(t.x, t.y),
            d = Math.hypot(p.sx - x, (p.sy - y) * 2);
          K.after(200 + d * 1.4, () => {
            K.busy(true);
            K.steam(p.sx, p.sy, 12, 2, 900, 0.25);
            K.glow(p.sx, p.sy, K.top(t), 18, 0x9a5cff, 1.3, 420);
            K.busy(false);
          });
        }
      },
    };
    // A splash of tar: a dark pool with a violet rim, thick drops thrown up, and a few bubbles after it. k: 0 the first gush, 1 the landing.
    function tar(x, y, k) {
      flat(K.GLOW, x, y, 62, 0x0c0612, 2600, { grow: 260, gain: 1, out: 0.6 });
      K.ring(x, y, k ? 62 : 44, 0xb478ff, 1.8, 560, 0.9);
      K.ring(x, y, 34, 0x5a2a90, 1.4, 760, 0.6, 90);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * TAU + rnd(0.3),
          v = rnd(24, 86),
          p = spawn(K.PUFF, x + Math.cos(a) * 8, y + Math.sin(a) * 4, 4, i % 4 ? 0x24142f : 0x8a50d0, rnd(560, 900));
        p.vx = Math.cos(a) * v;
        p.vy = Math.sin(a) * v * 0.5;
        p.vz = rnd(110, 250);
        p.g = 470;
        p.size = rnd(3, 6.5);
        p.end = 2;
        p.alpha = 0.95;
        p.dep = 14;
      }
      if (k) K.twinkles(x, y, 24, 40, 9, 0xb880ff, 900, 1.9);
      K.light(x, y, 26, 0xa060ff, 0.6, 420, true);
    }
    function jets(x, y, n, h) {
      // fountains of drops in a ring round her, each a little later than the last
      for (let i = 0; i < n; i++)
        for (let j = 0; j < 9; j++) {
          const a = (i / n) * TAU,
            v = Math.sqrt(840 * h * rndOf(i)) * rnd(0.72, 1.04),
            p = spawn(
              j % 3 ? K.STREAK : K.GLOW,
              x + Math.cos(a) * 58 + rnd(-3, 3),
              y + Math.sin(a) * 29 + rnd(-1.5, 1.5),
              2,
              j % 2 ? 0x9ae4f2 : 0xe8fcff,
              (v / 420) * 2000 + 60,
            );
          p.vx = Math.cos(a) * 26 + rnd(-9, 9);
          p.vy = Math.sin(a) * 13 + rnd(-5, 5);
          p.vz = v;
          p.g = 420;
          p.size = j % 3 ? 1.9 : 2.6;
          p.end = 1;
          p.gain = 1.3;
          p.alpha = 0.9;
          p.wait = i * 26 + j * 24;
        }
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        K.ring(x + Math.cos(a) * 58, y + Math.sin(a) * 29, 15, 0xd8f8ff, 1, 420, 0.4, i * 26 + 60);
      }
    }
    const rndOf = (i) => 0.75 + 0.5 * ((i * 0.618) % 1);
    function strike(ev) {
      const e = ev.e,
        s = styleOf(e),
        R = sizeOf(ev);
      let from = null;
      for (let i = casts.length - 1; i >= 0; i--) {
        const c = casts[i];
        if (c.e === e && c.spell === ev.spell) casts.splice(i, 1);
      }
      if (ev.fizzled) {
        spots(ev, (x, y) => {
          K.steam(x, y, 26, 7, 1100, 0.35);
          K.ring(x, y, 34, 0xb8b0c0, 0.8, 420, 0.4);
        });
        return;
      } // it came to nothing
      const own = SPELL[ev.spell];
      if (own) {
        from = e && e.def ? K.foeAt(e, P) : K.pj(ev.x || 0, ev.y || 0, P);
        own(from.x, from.y, R, e && e.def ? K.chest(e) : 16);
        return;
      }
      let n = 0;
      spots(ev, (x, y) => {
        const go = () => {
          s.strike(x, y, R);
          K.light(x, y, 34, s.hex, 0.9, 420, true);
        };
        if (n++) K.after(n * 60, go);
        else go();
      });
    }
    // What each wind-up shows on top of its mark, so two spells of one boss are never mistaken: c the cast, k 0..1 how far it
    // is, (x, y) and R the place, n how many particles are due this frame. A spell that is not here has only the mark.
    const upward = (type, x, y, R, hex, v, size, ms) => {
      const a = rnd(TAU),
        d = R * Math.sqrt(rnd()),
        p = spawn(type, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 2, hex, ms);
      p.vz = rnd(v * 0.5, v);
      p.size = size;
      p.end = size * 0.6;
      p.gain = 1.7;
      return p;
    };
    const inward = (type, x, y, R, hex, size, ms) => {
      const a = rnd(TAU),
        p = spawn(type, x + Math.cos(a) * R, y + Math.sin(a) * R * 0.5, rnd(4, 26), hex, ms),
        v = (R / ms) * 1000;
      p.vx = -Math.cos(a) * v;
      p.vy = -Math.sin(a) * v * 0.5;
      p.size = size;
      p.end = size * 0.5;
      p.gain = 1.6;
      return p;
    };
    const WINDUP = {
      shieldwall(c, k, x, y, R, n, a) {
        const m = 9,
          up = Math.ceil(k * m);
        for (let i = 0; i < up; i++) {
          const w = (i / m) * TAU,
            u = Math.min(1, k * m - i),
            px = x + Math.cos(w) * R * 0.92,
            py = y + Math.sin(w) * R * 0.46;
          K.at(py);
          put(
            air,
            K.EMBLEM,
            px,
            py - 11 * u,
            11 * u,
            13 * u,
            0,
            i / m,
            K.E_HEX,
            i % 2 ? 0x8fc4ff : 0xffc860,
            1.3,
            0.85 * a,
            0.1,
            0.15,
          );
        }
        K.at();
      }, // plates of light stand up one by one
      rally(c, k, x, y, R, n, a) {
        for (let i = 0; i < 3; i++) {
          const u = (k * 3 + i / 3) % 1;
          put(ground, K.RING, x, y, R * u, R * u, 0, 0.3, 0.2, 0xffc050, 1.5, a * (1 - u), 0.6);
        }
      }, // the call goes out in beats
      flood(c, k, x, y, R, n, a) {
        put(
          ground,
          K.TIDE,
          x,
          y,
          R * (0.4 + 0.5 * k),
          R * (0.4 + 0.5 * k),
          0,
          c.seed,
          0.25 + 0.45 * k,
          0x1e7f92,
          1,
          0.75 * a,
          0,
        );
        while (n-- > 0) upward(K.GLOW, x, y, R, 0x9ae8f4, 46, 2, 600);
      },
      raincall(c, k, x, y, R, n) {
        n *= 2;
        while (n-- > 0) {
          const p = upward(K.STREAK, x, y, 52, 0xa8e8f8, 330, 1.6, 700);
          p.alpha = 0.9;
        }
      },
      spawnlings(c, k, x, y, R, n) {
        while (n-- > 0) {
          const p = upward(K.PUFF, x, y, 66, 0xd8f4fa, 60, 4, 620);
          p.end = 13;
          p.alpha = 0.7;
        }
      },
      eruption(c, k, x, y, R, n, a) {
        put(ground, K.CRACKS, x, y, R * 1.1, R * 1.1, 0, c.seed, k, 0xffffff, 1, a, 0, 0.15 + 0.85 * k);
        while (n-- > 0) if (Math.random() < 0.3 + k) upward(K.GLOW, x, y, R * 0.8, 0xff8a30, 90, 2, 600).add = 1;
      },
      stoke(c, k, x, y, R, n, a) {
        put(ground, K.GLOW, x, y, 70 + 40 * k, 70 + 40 * k, 0, 0, 0, 0xff6a1c, 1.1, a * k, 1);
        while (n-- > 0) inward(K.GLOW, x, y, 110, 0xffa040, 3.2, 460).add = 1;
      },
      entangle(c, k, x, y, R, n, a) {
        put(ground, K.ROOTS, x, y, R * 1.15, R * 1.15, 0, c.seed, 0.1 + 0.9 * k, 0x5a7a34, 1, a, 0);
        // The root runs over the ground from her feet to the tower, so everyone sees whose it is.
        const f = K.foeAt(c.e, Q),
          dx = x - f.x,
          dy = y - f.y,
          m = Math.max(3, Math.ceil(Math.hypot(dx, dy * 2) / 17)),
          run = Math.min(1, k * 1.7) * m;
        for (let i = 1; i < m; i++) {
          const g = clamp01(run - i);
          if (g <= 0) break;
          const w = Math.sin(i * 1.9 + c.seed * 9) * 5;
          put(
            ground,
            K.ROOTS,
            f.x + (dx * i) / m,
            f.y + (dy * i) / m + w * 0.5,
            15 * g,
            15 * g,
            0,
            i * 0.37 + c.seed,
            g,
            0x6f9440,
            1.15,
            a,
            0,
          );
          if (n > 0 && i + 1 > run) {
            K.vine(f.x + (dx * i) / m, f.y + (dy * i) / m, rnd(TAU), 9, 0, 420, 0, 0, 160);
            K.shatter(f.x + (dx * i) / m, f.y + (dy * i) / m, 1, 1, 70, 2, K.EARTH(), 0, 700, 1.4);
          }
        }
        if (n > 0 && Math.random() < 0.3) {
          const w = rnd(TAU);
          K.vine(x + Math.cos(w) * R * 0.8, y + Math.sin(w) * R * 0.4, rnd(TAU), 10 + 12 * k, 0, 260, 0, 0, 200);
        }
      },
      brood(c, k, x, y, R, n, a) {
        put(ground, K.GLOW, x, y, 84 * k + 20, 84 * k + 20, 0, 0, 0, 0x100a16, 1, 0.95 * a, 0);
        while (n-- > 0) {
          const p = upward(K.RING, x, y, 66 * k, 0xa07ad8, 18, 2, 520);
          p.end = 7;
          p.heat = 0.6;
        }
      },
      bramble(c, k, x, y, R, n) {
        while (n-- > 0) {
          const p = inward(K.LEAFLET, x, y, 84, Math.random() < 0.3 ? 0xff70a8 : 0x8ac850, 4.6, 620);
          p.end = 4.6;
          p.vz = 60;
          p.spin = 6;
          p.gain = 1;
        }
      },
      darken(c, k, x, y, R, n, a) {
        put(ground, K.GLOW, x, y, R * 1.25, R * 1.25, 0, 0, 0, 0x08040f, 1, (0.25 + 0.6 * k) * a, 0);
        while (n-- > 0) inward(K.GLOW, x, y, R, 0xffd890, 2, 520);
      }, // light runs out of the place
      court(c, k, x, y, R, n, a) {
        for (let i = 0; i < 8; i++) {
          const w = (i / 8) * TAU,
            u = clamp01(k * 8 - i * 0.8);
          if (u > 0)
            put(
              ground,
              K.SIGIL,
              x + Math.cos(w) * 76,
              y + Math.sin(w) * 38,
              17 * u,
              17 * u,
              0,
              i / 8,
              5,
              0xb890ff,
              1.5,
              a,
              1,
              1,
            );
        }
      }, // graves light up in a ring
      shroud(c, k, x, y, R, n) {
        if (n > 0) {
          const w = rnd(TAU),
            d = R * (1 - 0.5 * k),
            p = spawn(K.PUFF, x + Math.cos(w) * d, y + Math.sin(w) * d * 0.5, 4, 0x3a2c54, 900);
          p.vx = -Math.sin(w) * 40;
          p.vy = Math.cos(w) * 20;
          p.size = 7;
          p.end = 18;
          p.alpha = 0.4;
        }
      },
      snuff(c, k, x, y, R, n, a) {
        if (c.small) {
          if (n > 0 && Math.random() < 0.2) {
            const e = c.e,
              p = e && e.def ? K.foeAt(e, Q) : Q,
              tx = p.x,
              ty = p.y;
            K.comet(
              (u, o) => {
                o.x = lerp(x, tx, u * u);
                o.y = lerp(y, ty, u * u);
                o.z = 34 + 30 * Math.sin(u * 3.1);
              },
              700,
              0.35,
              2,
              0xffd080,
              1.8,
              0,
              { pts: 12 },
            );
          }
          return;
        } // every light leans towards him
        for (let i = 0; i < 3; i++) {
          const u = 1 - ((k * 4 + i / 3) % 1);
          put(ground, K.RING, x, y, R * 2 * u, R * 2 * u, 0, 0.4, 0.2, 0x9a5cff, 1.4, a * (1 - u) * 0.9, 0.5);
        }
      },
    };
    function drawCasts(dt) {
      const now = K.now();
      for (let i = casts.length - 1; i >= 0; i--) {
        const c = casts[i],
          t = now - c.t0,
          k = Math.min(1, t / c.ms);
        const cut = c.t && c.e.cast && c.e.cast.cut.includes(c.t); // the player freed this tower
        if (!c.gone && (cut || (c.e && c.e.hp <= 0) || t > c.ms + 260)) c.gone = now; // he fell before it was done
        const a = c.gone ? 1 - (now - c.gone) / 220 : Math.min(1, t / 140);
        if (c.gone && a <= 0) {
          casts.splice(i, 1);
          continue;
        }
        const r = c.R * (1 + 0.12 * Math.pow(1 - Math.min(1, t / 200), 2));
        put(ground, K.TELE, c.x, c.y, r, r, 0, c.seed, k, c.s.hex, 1.7, a, 0.12, c.s.look);
        if (k > 0.8) put(ground, K.GLOW, c.x, c.y, r * 1.2, r * 1.2, 0, 0, 0, c.s.hex, 1.2, (k - 0.8) * 2 * a, 1);
        const wind = WINDUP[c.spell];
        if (wind && !c.gone) {
          let n = 0;
          if (dt > 0) {
            c.acc = (c.acc || 0) + dt * 26;
            n = Math.floor(c.acc);
            c.acc -= n;
          }
          wind(c, k, c.x, c.y, c.R, n, a);
        }
      }
    }
    // A staggered boss: gold stars reel round his head, and a gold ring on the ground runs out with the time he stays open.
    function drawStagger(game) {
      const gt = game.gameTime || 0,
        now = K.now();
      for (const e of game.enemies || NO) {
        if (!(e.staggerUntil > gt) || e.hp <= 0 || !e.def) continue;
        const left = (e.staggerUntil - gt) / STAGGER.ms,
          a = Math.min(1, left * 8),
          z = (e.w3h ? e.w3h * 0.8 : 70) + 6;
        K.foeAt(e, P);
        const x = P.x,
          y = P.y,
          R = 34 + 42 * left;
        put(ground, K.RING, x, y, R, R, 0, 0.3, 0.2, 0xffc840, 1.6, 0.85 * a, 0.5);
        put(ground, K.GLOW, x, y, 70, 70, 0, 0, 0, 0xffb030, 1.1, 0.4 * a, 1);
        for (let i = 0; i < 5; i++) {
          const w = (i / 5) * TAU + now * 0.0042,
            s = Math.sin(w),
            r = 11 + 2 * s;
          K.at(y + 12 * s + 4);
          put(
            air,
            K.EMBLEM,
            x + Math.cos(w) * 34,
            y - z + s * 11,
            r,
            r,
            now * 0.003 + i,
            0.3,
            K.E_STAR,
            0xffd040,
            1.9,
            a,
            0.3,
            0.2,
          );
        }
        K.at();
      }
    }
    // His spell breaks: the light he had gathered flies apart.
    function broken({ e }) {
      if (!e || !e.def) return;
      const p = K.foeAt(e, P),
        x = p.x,
        y = p.y,
        z = K.chest(e),
        [h1, h2] = hues(e);
      K.ring(x, y, 150, 0xffd050, 2, 620, 0.9);
      K.ring(x, y, 96, 0xffffff, 1.6, 420, 0.5, 60);
      K.rays(x, y, z, 120, 0xffd860, 2, 560, -10);
      K.glow(x, y, z, 62, 0xfff0c0, 2, 260, K.FLARE, 10);
      K.shatter(x, y, z, 26, 230, 4, h1, -0.3, 1300);
      K.shatter(x, y, z, 14, 180, 3.4, h2, -0.3, 1300);
      K.sparks(x, y, z, 34, 280, 0xffd860, 2.6);
      K.twinkles(x, y, 46, 70, 18, 0xffe9a0, 1200, 2);
      K.dustRing(x, y, 58, 20, W.season === 0 ? 0xe4eaf4 : 0xb8a27a, 0.45);
      K.light(x, y, 50, 0xffd070, 1.1, 620, true);
      W.pulse(0.05);
    }
    // Roots cut from a tower.
    function cutLoose({ t }) {
      if (!t) return;
      const p = proj(t.x, t.y),
        x = p.sx,
        y = p.sy;
      K.leaves(x, y, 18, 12, 110, 0x9ad050);
      K.shatter(x, y, 10, 10, 150, 2.8, 0x6f8a3c, 0, 900, 1.4);
      K.ring(x, y, 36, 0xd8ff90, 1.6, 340, 0.7);
      K.glow(x, y, 20, 22, 0xe8ffb0, 1.6, 220, K.FLARE, 8);
    }
    // A silenced tower sits under a dark star in the colour of what silenced it: violet dark and hexes, dripping water,
    // smoke, or roots that hold it.
    const QUIET = {
        hex: [0x9a60ff, 0x3a2458],
        dark: [0x7a4ae0, 0x1c1030],
        burst: [0xff8a5a, 0x4a2c30],
        flood: [0x3cc8dc, 0x9adcea],
        scorch: [0xff7a30, 0x3c3434],
        root: [0x9ad050, 0x4a5a34],
      },
      quietBy = new WeakMap();
    function drawSilenced(game, dt) {
      const gt = game.gameTime || 0,
        now = K.now();
      for (const t of game.towers || NO) {
        if (!(t.silencedUntil > gt) || t.carried || t.homeUntil >= t.silencedUntil) continue;
        const by = quietBy.get(t),
          [hex, fog] = QUIET[by] || QUIET.hex,
          a = Math.min(1, (t.silencedUntil - gt) / 300),
          z = K.top(t) + 9;
        K.pj(t.x, t.y, P);
        const x = P.x,
          y = P.y;
        put(ground, K.SIGIL, x, y, 27, 27, 0, 0.4, 5, hex, 1.5, 0.85 * a, 1, 1);
        put(ground, K.GLOW, x, y, 40, 40, 0, 0, 0, 0x140a28, 1, 0.6 * a, 0);
        K.at(y + 14);
        put(air, K.EMBLEM, x, y - z + Math.sin(now * 0.003) * 2, 12, 12, 0, 0.3, K.E_SKULL, hex, 1.5, a, 0.1, 0.12);
        K.at();
        if (dt > 0 && Math.random() < dt * 8) {
          if (by === 'flood') {
            const p = spawn(K.STREAK, x + rnd(-12, 12), y + rnd(-4, 6), rnd(20, z), fog, 500);
            p.g = 260;
            p.size = 1.5;
            p.gain = 1.2;
            p.dep = 8;
          } else {
            const p = spawn(K.PUFF, x + rnd(-14, 14), y + rnd(-6, 6), rnd(8, z), fog, rnd(600, 1000));
            p.vz = by === 'scorch' ? rnd(20, 50) : rnd(-6, 16);
            p.size = 3;
            p.end = rnd(8, 12);
            p.alpha = 0.4;
            p.dep = 8;
          }
        }
      }
    }

    // A standard-bearer's reach lies on the ground as a warm ring that beats slowly, with a glow under every foe it hastens.
    function drawBanners(game) {
      const now = K.now(),
        gt = game.gameTime || 0;
      for (const e of game.enemies || NO) {
        if (e.hp <= 0 || !e.def || e.travel < 0) continue;
        const b = e.def.banner;
        if (b) {
          K.foeAt(e, P);
          const R = b.r * W.U,
            u = (now * 0.0006) % 1,
            a = Math.min(1, e.travel);
          put(ground, K.RING, P.x, P.y, R, R, 0, 0.3, 0.16, 0xff8a3a, 1.3, 0.55 * a, 0.4);
          put(ground, K.RING, P.x, P.y, R * u, R * u, 0, 0.3, 0.16, 0xffb060, 1.2, 0.4 * a * (1 - u), 0.5);
        } else if (e.bannerUntil > gt && !e.under && !(e.veiled > 0.5)) {
          K.foeAt(e, P);
          const r = e.def.r * 2.1;
          put(ground, K.GLOW, P.x, P.y, r, r, 0, 0, 0, 0xff8a30, 1.1, 0.5, 0.8);
        }
      }
    }

    // ---------- moments ----------
    const RARE = { common: [0xffd070, 0xfff0c0], rare: [0x6fc0ff, 0xe0f4ff], fabled: [0xffa030, 0xff70d0] };
    // A boon: the lantern gives a pulse, and its light runs over the ground to every tower and up into it.
    function boon({ boon: b } = {}) {
      const g = K.scene(),
        p = keepAt(),
        [h1, h2] = RARE[b && b.rarity] || RARE.common,
        x = p.sx,
        y = p.sy,
        big = b && b.rarity === 'fabled';
      K.pillar(x, y, 36, big ? 160 : 118, h1, 1500, 1.4);
      K.sigil(x, y, 60, h1, big ? 8 : 5, 2000, 1.6);
      K.ring(x, y, 96, h1, 1.5, 760, 0.8);
      K.rays(x, y, 50, 90, h1, 1.6, 800, -20);
      K.twinkles(x, y, 34, 100, 22, h2, 1300, 2.1);
      K.light(x, y, 60, h1, 1, 800, true);
      // To the towers the gift works on; to all of them when it is not about towers.
      const on = b && g.boonTouches ? g.boonTouches(b) : NO;
      for (const t of (on.length ? on : g.towers || NO).slice(0, 60)) {
        const q = proj(t.x, t.y),
          d = Math.hypot(q.sx - x, (q.sy - y) * 2),
          ms = 420 + d * 0.9,
          side = rnd(-0.16, 0.16) * d;
        const way = (u, o) => {
          const e = u * u * (3 - 2 * u),
            s = Math.sin(e * Math.PI) * side;
          o.x = lerp(x, q.sx, e) - ((q.sy - y) / (d || 1)) * 2 * s;
          o.y = lerp(y, q.sy, e) + ((q.sx - x) / (d || 1)) * 0.5 * s;
          o.z = 26 * (1 - e) * (1 - e) + 4 + 9 * Math.sin(u * Math.PI);
        };
        K.comet(way, ms, 0.42, 4.2, h1, 2, 160, { pts: 22 });
        K.comet(way, ms, 0.26, 1.8, h2, 2.1, 210, {
          pts: 16,
          head: false,
          onEnd: () => {
            if (!K.stands(t)) return;
            const z = K.top(t);
            K.ring(q.sx, q.sy, 36, h1, 1.4, 460, 0.7);
            K.pillar(q.sx, q.sy, 19, z * 0.75, h1, 820, 1.15);
            for (let i = 0; i < 2; i++)
              K.comet(K.helix(q.sx, q.sy, 21, z + 8, 1, i * Math.PI), 460, 0.5, 2, i ? h2 : h1, 1.9, 0, { pts: 18 });
            K.after(420, () => {
              K.glow(q.sx, q.sy, z, 20, h2, 1.9, 300, K.FLARE, 8);
              K.twinkles(q.sx, q.sy, 10, 24, 4, h1, 700, 1.9);
            });
          },
        });
      }
    }
    // A last upgrade: the new tower falls from the sky (towers.js) and strikes the ground. What flies up tells which tower it is.
    // It waits on real time, so it meets the landing at any game speed. All of it is over 1.5 seconds after the click.
    const crowned = new WeakMap();
    const BURST = {
      archer(x, y) {
        leaflets(x, y, [0xffd060, 0xf4f0d0, 0x9fd070]);
      },
      cannon(x, y) {
        K.fireball(x, y, 3, 12, 26, 0x5e534e, 620);
        K.shatter(x, y, 4, 12, 190, 3, K.EARTH(), 0, 1000, 1.5);
      },
      frost(x, y) {
        K.icePatch(x, y, 12, 32, 30, 420);
        K.shatter(x, y, 6, 12, 170, 2.8, 0x9fd8ff, -0.35, 800);
      },
      fire(x, y) {
        K.flames(x, y, 34, 12, 750, 15);
      },
      lightning(x, y) {
        K.crawl(x, y, 54, 9, 0xe0b8ff, 520);
        K.crawl(x, y, 34, 6, 0xffe070, 420);
      },
      thorn(x, y) {
        leaflets(x, y, [0xff9ac8, 0xffd0e4, 0x8fd06a]);
      },
      beacon(x, y) {
        K.coins(x, y, 26, 14, 120);
      },
    };
    // Leaves and petals thrown up all round, that sail down again.
    function leaflets(x, y, colours) {
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * TAU + rnd(0.2),
          v = rnd(60, 130),
          p = spawn(
            K.LEAFLET,
            x + Math.cos(a) * 16,
            y + Math.sin(a) * 8,
            rnd(4, 30),
            colours[i % colours.length],
            rnd(600, 900),
          );
        p.vx = Math.cos(a) * v;
        p.vy = Math.sin(a) * v * 0.5;
        p.vz = rnd(70, 150);
        p.g = 200;
        p.drag = 1.6;
        p.size = p.end = rnd(3.4, 5);
        p.spin = rnd(-8, 8);
      }
    }
    const soon = (s, fn) => (W.feel && W.feel.after ? W.feel.after(s, fn) : K.after(s * 1000, fn));
    function mastery(t) {
      const now = K.now();
      if (!t || (crowned.has(t) && Math.abs(now - crowned.get(t)) < 400)) return;
      crowned.set(t, now);
      const p = K.pj(t.x, t.y, P),
        x = p.x,
        y = p.y,
        hex = K.EL[t.key] || (t.def ? t.def.color : 0xffc850);
      K.sigil(x, y, 46, 0xffc040, 5, 1000, 1.2); // where it will land
      soon((W.feel && W.feel.CROWNED) || 0.7, () => {
        if (!K.stands(t)) return;
        K.dustRing(x, y, 58, 26, W.season === 0 ? 0xe4eaf4 : 0xd8c8a0, 0.6);
        K.ring(x, y, 92, 0xffc040, 1.5, 460, 0.9);
        K.shatter(x, y, 3, 9, 150, 2.6, K.EARTH(), 0, 900, 1.3);
        (BURST[t.key] || BURST.archer)(x, y);
        K.light(x, y, 40, hex, 0.8, 420, true);
        soon(0.3, () => K.stands(t) && K.sparks(x, y, K.top(t) + 10, 12, 120, 0xffd060, 2));
      });
    }
    // A rank: one gold star for each, they circle the tower's head and drop to its foot.
    function rank({ t, rank: n = 1 }) {
      if (!t) return;
      K.pj(t.x, t.y, P);
      const x = P.x,
        y = P.y,
        z = K.top(t),
        c = Math.max(1, Math.min(3, n));
      for (let i = 0; i < c; i++) {
        const a0 = (i / c) * TAU;
        K.comet(
          (u, o) => {
            const a = a0 + u * 7.5,
              r = 15 + 5 * Math.sin(u * 3.1);
            o.x = x + Math.cos(a) * r;
            o.y = y + Math.sin(a) * r * 0.5;
            o.z = (z + 12) * (1 - Math.pow(u, 3)) + 3;
          },
          1050,
          0.26,
          2.6,
          0xffc838,
          2.1,
          i * 50,
          { pts: 18, onEnd: () => K.sparks(x, y + 4, 2, 5, 80, 0xffd060, 2.2) },
        );
      }
      K.glow(x, y, z, 20, 0xffc850, 1.8, 320, K.FLARE, 8);
      K.after(1050, () => {
        K.ring(x, y, 28 + c * 5, 0xffc840, 1.4, 420, 0.5);
        K.twinkles(x, y, 16, 26, 4 + c * 2, 0xffe090, 700, 1.9);
      });
    }
    function phase({ e }) {
      // td:bossPhase
      if (!e || !e.def) return;
      const p = K.foeAt(e, P),
        x = p.x,
        y = p.y,
        [h1, h2] = hues(e),
        z = K.chest(e);
      K.ring(x, y, 128, h1, 1.8, 760, 0.9);
      K.ring(x, y, 84, h2, 1.6, 620, 0.6, 110);
      K.rays(x, y, z, 110, h1, 1.8, 680, -26);
      K.dustRing(x, y, 64, 26, W.season === 0 ? 0xe4eaf4 : 0x9a8a96, 0.45);
      K.sparks(x, y, z, 30, 230, h1, 2.2);
      K.crawl(x, y, 52, 7, h2, 620);
      K.light(x, y, 46, h1, 1, 700, true);
      for (let i = 0; i < 8; i++)
        K.comet(K.helix(x, y, 34, 96, 0.9, (i / 8) * TAU), 760, 0.45, 3, i % 2 ? h2 : h1, 1.8, i * 30, { pts: 18 });
    }
    // What is left when a boss is gone, each its own (after the common finish in fx.js).
    // Returns true when the ending is the boss's own; false leaves the fire and the crater of fx.js.
    function bossEnd(e, x, y) {
      const id = e && e.boss && e.boss.id;
      if (id === 'kiln') {
        flat(K.CRACKS, x, y, 90, 0xffffff, 9000, { grow: 400, gain: 1 });
        return false;
      }
      if (id === 'tidemother') {
        // she falls back into water: a column stands up, drops, and runs out over the grass in rings
        K.pillar(x, y, 30, 170, 0x58d8e8, 1500, 1.4);
        K.pillar(x, y, 15, 210, 0xe0fbff, 1100, 1.3, 90);
        K.light(x, y, 44, 0x60e0f0, 0.8, 800, true);
        W.pulse(0.04);
        K.emit(900, 40, (u) => {
          for (let i = 0; i < 4; i++) {
            const a = rnd(TAU),
              v = rnd(40, 120),
              p = spawn(
                K.GLOW,
                x + Math.cos(a) * 12,
                y + Math.sin(a) * 6,
                20 + 90 * (1 - u),
                i % 2 ? 0xc8f6ff : 0x4cc4dc,
                rnd(700, 1200),
              );
            p.vx = Math.cos(a) * v;
            p.vy = Math.sin(a) * v * 0.5;
            p.vz = rnd(60, 190);
            p.g = 330;
            p.size = rnd(2.2, 4.4);
            p.end = 1.2;
            p.gain = 1.5;
            p.alpha = 0.9;
          }
        });
        flat(K.TIDE, x, y, 118, 0x2f93a4, 6200, { grow: 1300, out: 0.6, gain: 1, wait: 260 });
        for (let i = 0; i < 4; i++)
          K.ring(x, y, 78 + i * 26, i % 2 ? 0xe0fbff : 0x58d8e8, 1.5, 1000 + i * 120, 0.5, 260 + i * 260);
        K.after(420, () => {
          K.steam(x, y, 50, 12, 1500, 0.3);
          K.twinkles(x, y, 90, 40, 34, 0xd8f8ff, 2600, 1.9);
        });
        return true;
      }
      if (id === 'briar') {
        // the thorns let go: they stand once more, flower, and leave a meadow behind
        K.ringOfVines(x, y, 58, 15, 58, 2600, 0, 0xffa0c8, 420);
        K.ringOfVines(x, y, 28, 8, 78, 2600, 0, 0xffffff, 420);
        flat(K.ROOTS, x, y, 104, 0x5f8a34, 5200, { grow: 460, out: 0.4, gain: 1.1 });
        K.ring(x, y, 112, 0xff8cc0, 1.6, 800, 0.8);
        K.ring(x, y, 70, 0xb8f070, 1.4, 640, 0.6, 120);
        K.light(x, y, 44, 0xff9ac8, 0.7, 900, true);
        W.pulse(0.03);
        for (let i = 0; i < 44; i++) {
          const a = rnd(TAU),
            d = 96 * Math.sqrt(rnd()),
            p = spawn(
              K.FLOWER,
              x + Math.cos(a) * d,
              y + Math.sin(a) * d * 0.5,
              0,
              K.pick([0xffffff, 0xff9ac8, 0xffd86a]),
              rnd(6000, 9000),
            );
          p.flat = true;
          p.heat = 5;
          p.prog = 2;
          p.size = p.end = rnd(4, 8);
          p.alpha = 1.5;
          p.wait = 400 + d * 12;
        }
        K.after(500, () => {
          K.petals(x, y, 80, 80, 60, 0xffb0d0, 3400);
          K.spores(x, y, 80, 18, 0xd8f080, 2400);
        });
        K.after(3100, () => K.leaves(x, y, 30, 24, 80, [0x8ac850, 0xb8e070, 0xd8c060], 1900));
        return true;
      }
      if (id === 'king') {
        // the dark is drawn into the empty crown, holds for a breath, and his lantern burns again
        K.mist(x, y, 62, 12, 0x2a2040, 1500, 0.6);
        K.sigil(x, y, 88, 0x8a50f0, 6, 1100, 1.4);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU;
          K.comet(
            (u, o) => {
              const r = 120 * (1 - u * u),
                w = a + u * 1.8;
              o.x = x + Math.cos(w) * r;
              o.y = y + Math.sin(w) * r * 0.5;
              o.z = 6 + 44 * u * u;
            },
            820,
            0.4,
            3,
            i % 3 ? 0x8a50f0 : 0xd0a8ff,
            1.8,
            (i % 4) * 40,
            { pts: 18 },
          );
        }
        K.after(980, () => {
          K.glow(x, y, 50, 46, 0xffd070, 2, 700, K.FLARE, K.NONE);
          K.pillar(x, y, 40, 230, 0xffd070, 5200, 1.5);
          K.sigil(x, y, 80, 0xffc850, 7, 4200, 1.5);
          K.light(x, y, 50, 0xffc860, 1, 1200, true);
          W.pulse(0.05);
          flat(K.DAWN, x, y, 420, 0xffc860, 2600, { ease: 1.6, gain: 1.3, add: 0.55, peak: 0.8 });
          K.twinkles(x, y, 70, 130, 50, 0xffe0a0, 2600, 2);
          for (let i = 0; i < 16; i++) lamp(x + rnd(-60, 60), y + rnd(-24, 24), i * 210, 1);
        });
        return true;
      }
      return false;
    }
    // The last blow of a run (td:slowmo FINAL_KILL): a still circle of light round it while time holds its breath.
    function lastKill(ev) {
      if (ev.preset !== 'FINAL_KILL' || !isFinite(ev.x)) return;
      const p = proj(ev.x, ev.y),
        k = keepAt(),
        x = p.sx,
        y = p.sy;
      K.ring(x, y, 92, 0xffe0a0, 1.6, 620, 0.35);
      K.ring(x, y, 60, 0xffffff, 1.2, 460, 0.8, 60);
      K.rays(x, y, 14, 88, 0xffd080, 1.7, 620, -20);
      K.twinkles(x, y, 40, 60, 24, 0xffe8b0, 1300, 2);
      K.light(x, y, 40, 0xffd890, 0.8, 620, true);
      K.comet(
        (u, o) => {
          const e = u * u;
          o.x = lerp(x, k.sx, e);
          o.y = lerp(y, k.sy, e);
          o.z = 14 + Math.sin(u * Math.PI) * 90 + 50 * e;
        },
        1300,
        0.4,
        3.6,
        0xffe0a0,
        2.1,
        240,
        {
          pts: 30,
          over: true,
          onEnd: () => {
            K.glow(k.sx, k.sy, 60, 40, 0xffe0a0, 2, 500, K.FLARE, K.NONE);
            K.ring(k.sx, k.sy, 90, 0xffcf5a, 1.4, 700, 0.6);
          },
        },
      ); // and the light goes home
    }

    // ---------- the end of a run ----------
    const lamps = []; // paper lanterns that rise and drift off
    function lamp(x, y, wait, s = 1) {
      if (lamps.length < 90)
        lamps.push({
          x,
          y,
          s: s * rnd(0.8, 1.25),
          t0: K.now() + wait,
          ms: rnd(9000, 13000),
          v: rnd(17, 27),
          ph: rnd(9),
          hex: K.pick([0xffa040, 0xffb850, 0xff8a3a, 0xffc870]),
        });
    }
    function drawLamps() {
      const now = K.now();
      for (let i = lamps.length - 1; i >= 0; i--) {
        const l = lamps[i],
          t = (now - l.t0) / 1000;
        if (t < 0) continue;
        const u = (t * 1000) / l.ms;
        if (u >= 1) {
          lamps[i] = lamps[lamps.length - 1];
          lamps.pop();
          continue;
        }
        const z = 6 + l.v * t * (0.4 + 0.6 * Math.min(1, t / 3)),
          x = l.x + Math.sin(t * 0.55 + l.ph) * 9 + t * 5 * (0.4 + W.wind),
          a = Math.min(1, t * 1.4) * Math.min(1, (1 - u) * 4),
          s = 8.5 * l.s * (1 - 0.25 * u),
          fl = 0.92 + 0.08 * Math.sin(now * 0.011 + l.ph * 7);
        K.at(z > 70 ? K.NONE : l.y);
        put(air, K.LAMP, x, l.y - z, s, s * 1.12, Math.sin(t * 0.8 + l.ph) * 0.09, l.ph, 0, l.hex, 1.35 * fl, a, 0.12);
        K.at();
        if (z < 60) put(ground, K.GLOW, x, l.y, 26, 26, 0, 0, 0, 0xffa040, 1, 0.4 * a * (1 - z / 60), 0.9);
      }
    }
    function ending(won) {
      const g = K.scene(),
        p = keepAt(),
        x = p.sx,
        y = p.sy;
      if (won) {
        sunrise(4200);
        K.after(600, () => {
          for (const t of g.towers || NO) {
            const q = proj(t.x, t.y);
            lamp(q.sx + rnd(-8, 8), q.sy + 6, rnd(2600), 1);
          }
        });
        const road = g.path && g.path.total && g.posAt ? g.path.total : 0;
        for (let i = 0; i < 46; i++) {
          const two = g.path.lanes && g.path.lanes.length > 1 ? i % 2 : 0,
            q = road
              ? K.at0(g.posAt((two ? g.path.lanes[1].total : road) * rnd(), two))
              : { sx: x + rnd(-260, 200), sy: y + rnd(-60, 60) };
          lamp(q.sx + rnd(-26, 26), q.sy + rnd(-13, 13), 900 + i * 190 + rnd(400), rnd(0.8, 1.1));
        }
        return;
      }
      // Defeat: the lantern goes out. A cold ring crosses the island and every tower's light sinks as it passes; then ash, and one
      // small spark that is still alive over the keep.
      const R = 640;
      flat(K.DAWN, x, y, R, 0x6a48c8, 3000, { ease: 1.5, gain: 1.1, peak: 0.85, add: 0.1, out: 0.35 });
      K.ring(x, y, 120, 0x7a58d8, 1.4, 900, 0.8);
      K.dustRing(x, y, 60, 26, 0x6a6272, 0.5);
      for (let i = 0; i < 30; i++) {
        const q = spawn(K.PUFF, x + rnd(-24, 24), y + rnd(-10, 10), rnd(20, 70), 0x2e2636, rnd(1600, 3200));
        q.vz = rnd(16, 44);
        q.vx = rnd(2, 18);
        q.size = 8;
        q.end = rnd(18, 32);
        q.alpha = 0.5;
        q.wait = i * 60;
        q.dep = 6;
      }
      for (const t of g.towers || NO) {
        const q = proj(t.x, t.y),
          d = Math.hypot(q.sx - x, (q.sy - y) * 2),
          at = 3000 * (1 - Math.pow(1 - Math.min(0.99, d / R), 1 / 1.5));
        K.after(at, () => {
          const z = K.top(t);
          K.steam(q.sx, q.sy, 14, 3, 1300, 0.22);
          for (let i = 0; i < 6; i++) {
            const s = spawn(K.GLOW, q.sx + rnd(-8, 8), q.sy, z * rnd(0.5, 1), 0xff8a40, rnd(900, 1700));
            s.vz = rnd(-26, 6);
            s.g = 18;
            s.size = 2;
            s.end = 0.5;
            s.gain = 2.4;
            s.add = 1;
            s.sway = 5;
          }
          K.ring(q.sx, q.sy, 28, 0x7a58d8, 1, 520, 0.5);
        });
      }
      gloom.on = true;
      gloom.t0 = K.now();
      gloom.x = x;
      gloom.y = y;
      gloom.R = R;
      const v = K.view.value;
      for (let i = 0; i < 190; i++) {
        const q = spawn(
          K.CHIP,
          v.x + rnd(-0.5, 0.5) * v.z,
          v.y + rnd(-0.45, 0.5) * v.w,
          rnd(60, 220),
          i % 3 ? 0x5a5460 : 0x8a8490,
          rnd(5000, 9000),
        );
        q.vz = -rnd(12, 26);
        q.vx = rnd(-6, 12);
        q.size = q.end = rnd(1.4, 2.8);
        q.sway = 10;
        q.spin = rnd(-1, 1);
        q.wait = rnd(5200);
        q.alpha = 0.8;
        q.dep = K.NONE;
      }
      K.after(2600, () => {
        spark.on = true;
        spark.t0 = K.now();
        spark.x = x;
        spark.y = y;
        K.glow(x, y, 60, 26, 0xffd080, 1.8, 900, K.FLARE, K.NONE);
      });
    }
    // Behind the cold ring the land stays dim and blue, with mist lying in it.
    const gloom = { on: false, t0: 0, x: 0, y: 0, R: 0 };
    function drawGloom(dt) {
      if (!gloom.on) return;
      const u = Math.min(1, (K.now() - gloom.t0) / 3000),
        r = gloom.R * (1 - Math.pow(1 - u, 1.5));
      put(ground, K.GLOW, gloom.x, gloom.y, r * 2.1, r * 2.1, 0, 0, 0, 0x1a1636, 1, 0.8 * u, 0);
      put(ground, K.GLOW, gloom.x - 260, gloom.y, r * 1.5, r * 1.5, 0, 0, 0, 0x1a1636, 1, 0.6 * u, 0);
      if (dt > 0 && Math.random() < dt * 9) {
        const a = rnd(TAU),
          d = r * Math.sqrt(rnd()) * 0.9,
          p = spawn(K.PUFF, gloom.x + Math.cos(a) * d, gloom.y + Math.sin(a) * d * 0.5, 6, 0x6a6088, rnd(3000, 5000));
        p.vx = rnd(4, 14);
        p.size = 16;
        p.end = rnd(40, 62);
        p.asp = 0.4;
        p.rot = 0;
        p.alpha = 0.2;
        p.dep = -8;
      }
    }
    const spark = { on: false, t0: 0, x: 0, y: 0 };
    function drawSpark() {
      // Lumen does not go out
      if (!spark.on) return;
      const t = (K.now() - spark.t0) / 1000,
        a = Math.min(1, t),
        x = spark.x + Math.sin(t * 0.7) * 12,
        z = 62 + 14 * Math.min(1, t / 3) + Math.sin(t * 1.3) * 4,
        b = 0.85 + 0.15 * Math.sin(t * 2.6);
      put(air, K.GLOW, x, spark.y - z, 38 * b, 38 * b, 0, 0, 0, 0xffa040, 1.3, 0.8 * a, 1);
      put(air, K.FLARE, x, spark.y - z, 11 * b, 11 * b, 0, 0, 0, 0xffe0a0, 2, a, 0.6);
      if (Math.random() < 0.05) {
        const p = spawn(K.GLOW, x, spark.y, z, 0xffb050, 1200);
        p.vz = -12;
        p.size = 1.4;
        p.end = 0.5;
        p.gain = 2.4;
        p.add = 1;
        p.sway = 3;
        p.dep = K.NONE;
      }
      const q = K.un(spark.x, spark.y, Q);
      W.light(q.x * W.U, 50, q.y * W.U, 0xffa850, 0.035 * a * b, 110);
    }

    return {
      init(k) {
        K = k;
        ({ W, TAU, rnd, lerp, clamp01, put, ground, air, spawn } = K);
        Object.assign(K, { mastery, hues, bossEnd, ending, flat, lamp });
      },
      frame(game, dt) {
        drawFlats();
        drawCasts(dt);
        drawSilenced(game, dt);
        drawStagger(game);
        stepDawn(game, dt);
        drawBanners(game);
        drawGloom(dt);
        drawLamps();
        drawSpark();
        for (const e of game.enemies || NO)
          if (e.under && e.hp > 0 && dt > 0 && Math.random() < dt * 9) {
            K.foeAt(e, P);
            K.shatter(P.x + rnd(-6, 6), P.y + rnd(-3, 3), 2, 1, 46, 1.7, K.EARTH(), 0, 600, 1.4);
            const p = spawn(K.PUFF, P.x, P.y, 2, W.season === 0 ? 0xe4eaf4 : 0x9a7a52, 420);
            p.size = 3;
            p.end = 9;
            p.alpha = 0.45;
            p.asp = 0.7;
          }
      },
      clear() {
        flats.length = casts.length = lamps.length = 0;
        dawn.until = dawn.t0 = -1e9;
        dawn.lit = [];
        spark.on = gloom.on = false;
      },
      on: {
        'td:ability': (ev) => {
          if (ev.phase === 'impact' && isFinite(ev.x) && (ev.kind === 'meteor' || ev.kind === 'nova')) {
            const p = proj(ev.x, ev.y);
            (ev.kind === 'meteor' ? afterMeteor : afterNova)(p.sx, p.sy, (ev.radius || 1.6) * W.U);
            return;
          }
          if (ev.kind === 'bloom' && ev.phase === 'impact' && isFinite(ev.x)) {
            const p = proj(ev.x, ev.y);
            snare(p.sx, p.sy, (ev.radius || 2) * W.U, Math.max(700, Math.min(8000, ev.ms || ev.holdMs || 2500)) - 380);
          } else if (ev.kind === 'dawn' && (ev.phase === 'impact' || (ev.phase === 'cast' && !ev.impactSoon))) {
            if (K.now() - dawn.t0 > 300) sunrise(Math.max(1500, ev.ms || 8000));
          }
        },
        'td:bossCast': castStart,
        'td:bossSpell': strike,
        'td:bossPhase': phase,
        'td:bossBreak': broken,
        'td:cut': cutLoose,
        'td:boon': boon,
        'td:mastery': ({ t }) => mastery(t),
        'td:rank': rank,
        'td:champion': ({ t }) => rank({ t, rank: 3 }),
        'td:slowmo': lastKill,
        'td:hexCast': ({ e, t, ms }) => {
          // a sapper winds up: a dark star over the tower it has picked, fed from its hands
          if (!e || !e.def || !t) return;
          const q = proj(t.x, t.y),
            z = K.top(t) + 9,
            n = Math.max(3, Math.round((ms || 900) / 160));
          K.sigil(q.sx, q.sy, 27, 0x9a60ff, 5, ms || 900, 1.3);
          for (let i = 0; i < n; i++)
            K.comet(
              (u, o) => {
                const s = K.foeAt(e, Q),
                  h = K.chest(e);
                o.x = lerp(s.x, q.sx, u);
                o.y = lerp(s.y, q.sy, u);
                o.z = e.hp > 0 ? lerp(h, z, u) + Math.sin(u * Math.PI) * 26 : -50;
              },
              420,
              0.35,
              2,
              i % 2 ? 0x9a60ff : 0xd0b0ff,
              1.7,
              i * 150,
              { pts: 12 },
            );
        },
        'td:volatile': (ev) => {
          if (!isFinite(ev.x)) return;
          const p = K.pj(ev.x, ev.y, P),
            x = p.x,
            y = p.y,
            R = (ev.radius || 1.7) * W.U;
          K.explosion(x, y, 0.75, { clean: true });
          K.ring(x, y, R, 0xff8a5a, 1.7, 460, 0.8);
          K.ring(x, y, R * 0.7, 0x9a60ff, 1.3, 460, 0.6, 70);
          K.sparks(x, y, 10, 16, 210, 0xffa070, 2.2);
        },
        'td:silence': ({ t, ms, kind }) => {
          if (!t) return;
          quietBy.set(t, kind);
          const q = proj(t.x, t.y),
            z = K.top(t),
            [hex, fog] = QUIET[kind] || QUIET.hex,
            many = casts.length > 6 || (ms || 0) < 1;
          K.ring(q.sx, q.sy, 38, hex, 1.5, 480, 0.8);
          if (!many) {
            K.mist(q.sx, q.sy, 22, 4, fog, 900, 0.4);
            K.sparks(q.sx, q.sy, z, 7, 110, hex, 2);
          }
          if (kind === 'root')
            K.ringOfVines(
              q.sx,
              q.sy,
              21,
              8,
              Math.max(34, z * 0.8),
              Math.max(400, (ms || 3000) - 700),
              0,
              0xff5a9e,
              200,
            );
        },
        'td:burrow': ({ e, under }) => {
          if (!e || !e.def) return;
          const p = K.foeAt(e, P),
            x = p.x,
            y = p.y,
            r = e.def.r;
          K.shatter(x, y, 2, 12, 120, 2.8, K.EARTH(), 0, 1000, 1.6);
          K.dustRing(x, y, r * 2.2, 10, W.season === 0 ? 0xe4eaf4 : 0x9a7a52, 0.5);
          K.flat(K.CRACKS, x, y, r * 2.4, 0x201408, under ? 1600 : 2600, { grow: 160, gain: 0.3 });
          if (!under) K.ring(x, y, r * 2.6, 0xe0c090, 1, 320, 0.4);
        },
        'td:reveal': ({ e }) => {
          if (!e || !e.def) return;
          const p = K.foeAt(e, P);
          K.ring(p.x, p.y, 30, 0xffe8b0, 1.5, 460, 0.4);
          K.twinkles(p.x, p.y, e.def.r * 1.3, 34, 7, 0xffe8b0, 700, 1.9);
        },
        'td:split': ({ e }) => {
          if (!e || !e.def) return;
          const p = K.foeAt(e, P),
            x = p.x,
            y = p.y;
          for (let i = 0; i < 11; i++) {
            const a = (i / 11) * TAU,
              v = rnd(60, 120),
              q = spawn(K.CHIP, x, y, 10, i % 3 ? 0x2a2430 : 0x4a3e58, rnd(500, 800));
            q.vx = Math.cos(a) * v;
            q.vy = Math.sin(a) * v * 0.5;
            q.vz = rnd(70, 150);
            q.g = 420;
            q.size = rnd(2.5, 4.4);
            q.end = q.size * 0.8;
          }
          K.decal(K.SCORCH, x, y, 20, 2600);
          K.ring(x, y, 28, 0x8a6ab0, 0.9, 360, 0.5);
        },
      },
    };
  })(),
);
