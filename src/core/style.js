// Shared design tokens, the numbers from docs/DESIGN_BIBLE.md in one frozen object. Owner: ws/light-lens.
// Everyone reads STYLE; only the owner changes values. A global on globalThis, so it works in the browser
// and in the Node test harness alike.
'use strict';

globalThis.STYLE = Object.freeze({
  light: {
    sunDir: [-0.62, 0.52, 0.58],
    sun: 0xffd2a0,
    sunI: 3.0,
    hemiSky: 0x9aa6e0,
    hemiGround: 0x5a4030,
    hemiI: 0.8,
    rim: 0xcfe0ff,
    rimI: 1.2,
    skyZenith: 0x6f7fc0,
    skyHorizon: 0xffc890,
    skyGround: 0x4a3a2c,
    shadow2d: { dx: 0.45, dy: 0.2, alphaMin: 0.3, alphaMax: 0.38 }, // drawn shadows fall to the lower right
  },
  // Colour decision lists per season: per-channel slope, offset, power; saturation.
  cdl: {
    winter: { slope: [0.97, 1.0, 1.05], offset: [0, 0.004, 0.018], power: 1.02, sat: 0.88 },
    spring: { slope: [1.02, 1.02, 0.98], offset: [0, 0, 0], power: 1.0, sat: 1.04 },
    summer: { slope: [1.04, 1.0, 0.94], offset: [0, 0, 0], power: 0.98, sat: 1.06 },
    autumn: { slope: [1.03, 1.0, 0.95], offset: [0, 0, 0.012], power: 1.0, sat: 1.02 },
  },
  weatherGrade: {
    fog: { sat: 0.85, contrast: 0.9 },
    storm: { expo: -0.08, sat: 0.8 },
    rain: { expo: -0.04, sat: 0.92 },
    snow: { expo: 0.04, sat: 0.9 },
    heat: { r: 0.04, shimmer: true },
  },
  valueBands: { backdrop: [20, 35], terrain: [45, 70], path: [70, 82], towers: [40, 85], uiInk: 95, enemyMinDelta: 18 }, // L*
  elem: { archer: 0xd8f0b0, cannon: 0xffb347, frost: 0x9fe3ff, fire: 0xff7a3d, lightning: 0xfff06b },
  accent: { fusion: 0xb48cff, gold: 0xffd34d, danger: 0xff5a4a, heal: 0x7dffa0, shield: 0x6fb7ff },
  mat: {
    stoneWarm: 0xc8b89a,
    timber: 0xb07a4a,
    iron: 0x7c838e,
    gold: 0xe8b84a,
    roofRed: 0xb84848,
    roofSlate: 0x3f5a8f,
    rock: 0xa89c8c,
    snow: 0xf4f8ff,
  },
  model: {
    toonSteps: [70, 140, 200, 255],
    toonMin: 0.45,
    ink: 0x1a0f14,
    inkScale: 1.08, // outline hull, characters and enemies only
    tierRise: [6, 6, 8], // px a tower grows per tier
    bakeScale: { tower: 3, towerHiDpi: 4, prop: 4, enemy: 3 },
    bakeSliceMs: 8, // time-sliced baking: at most this much per frame
  },
  caps: { particles: 640, coins: 60, decals: 12, windPulses: 8, popups: 24, muzzleMs: 120 },
  lens: { exposureMax: 0.18, vignetteMax: 0.15 },
  slowmo: ['METEOR', 'BOSS_DEATH', 'FINAL_KILL', 'DEFEAT'],
  ui: {
    font: 'Fredoka',
    size: { title: 64, header: 28, number: 22, body: 13, caption: 11 },
    chip: { fill: 0x17140e, alpha: 0.82, radius: 12 },
    ink: '#fff6e2',
    sub: '#c9b994',
    accent: '#ffd34d',
    valid: 0x6dff6d,
    invalid: 0xff5a5a,
    cbValid: 0x3c8dde,
    cbInvalid: 0xef8a17, // colourblind mode: with a check mark and a cross
  },
  depth: {
    hud: 650,
    coins: 655,
    hudText: 660,
    dock: 690,
    sidePanel: 700,
    ribbons: 715,
    toasts: 730,
    coach: 760,
    modal: 800,
    modalTop: 880,
  },
  motion: {
    microMin: 60,
    microMax: 120,
    enterMin: 160,
    enterMax: 260,
    exitMin: 120,
    exitMax: 200,
    ceremonyMin: 300,
    ceremonyMax: 700,
  },
  spring: {
    object: { omega: 26, zeta: 0.42 },
    hit: { omega: 38, zeta: 0.55 },
    recoil: { omega: 28, zeta: 0.4 },
    ui: { omega: 30, zeta: 0.5 },
  },
  audio: {
    maxVoices: 16,
    shotsPer200ms: 6,
    panMax: 0.65,
    lowpassHz: 6000,
    minAttackMs: 2,
    maxPureToneHz: 2000,
    minHz: 45,
    limiterDb: -1,
    pitchJitter: 0.03,
    loudness: { shot: -24, impact: -26, kill: -24, ui: -28, hover: -34, stinger: -18, bed: -30 }, // LUFS-ish targets
  },
  perf: { frameMs: 16.6, simDrawMs: 10, idleGfxCmds: 4000, stressGfxCmds: 8000, idleSetTextPerFrame: 0.1 },
});
