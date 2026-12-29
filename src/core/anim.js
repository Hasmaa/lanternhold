// Motion helpers shared by every module: springs, frame-rate independent damping, easings.
// Owner: ws/fx-juice. A global on globalThis (works in the browser and the Node test harness).
// Clocks: combat animation runs on scene.gameTime (pauses and speeds up with the game);
// ambient animation runs on scene.time.now. Durations and spring settings: STYLE.motion, STYLE.spring.
'use strict';

globalThis.Anim = {
  // Damped spring toward target. s is { x, v } and is updated in place; dt in seconds. Sub-steps keep it
  // stable at low frame rates. Returns s.x.
  spring(s, target, omega, zeta, dt) {
    if (!(dt > 0)) return s.x;
    const n = Math.min(32, Math.max(1, Math.ceil(dt * 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -2 * zeta * omega * s.v - omega * omega * (s.x - target);
      s.v += a * h;
      s.x += s.v * h;
    }
    return s.x;
  },

  // Exponential approach that looks the same at any frame rate: x += (target - x) * (1 - e^(-lambda dt)).
  damp(x, target, lambda, dt) {
    return x + (target - x) * (1 - Math.exp(-lambda * dt));
  },

  lerp(a, b, t) {
    return a + (b - a) * t;
  },
  clamp01(t) {
    return t < 0 ? 0 : t > 1 ? 1 : t;
  },
  // 0..1 progress of a timed effect that started at `at` and lasts `ms`, on any clock.
  progress(now, at, ms) {
    return ms > 0 ? this.clamp01((now - at) / ms) : 1;
  },

  ease: {
    linear: (t) => t,
    inQuad: (t) => t * t,
    outQuad: (t) => t * (2 - t),
    inCubic: (t) => t * t * t,
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outBack: (t) => {
      const c1 = 1.70158,
        c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    },
    outElastic: (t) =>
      t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1,
    outSine: (t) => Math.sin((t * Math.PI) / 2),
    inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  },

  // Reduce-motion: halve amplitudes, no slow motion. Reads the TDSettings key 'reduceMotion'.
  reduced() {
    return !!(globalThis.TDSettings && TDSettings.get('reduceMotion'));
  },
  amp(x) {
    return this.reduced() ? x * 0.5 : x;
  },
};
