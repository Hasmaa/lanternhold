// What everything shares: the size of screen and map, colours, weather, seasons, map geometry, saved settings.
// Classic scripts share one scope, so these names are visible in every file loaded after this one.

let LW = 960; // logical width; follows the window's aspect ratio (see computeLayout)
let PX = 1; // screen pixels per logical px (1..3, see boot.js): canvas is LW*PX wide and cameras zoom by PX
const TW = 48,
  TH = 24; // tile diamond size on screen
let OX = 408;
const OY = 100; // screen position of the map's top corner
const MAP_C = 22,
  MAP_R = 16; // full map size in tiles (the buyable area)
const OFF_C = 4,
  OFF_R = 3; // where the starting 14x10 region sits inside the map
let TOTAL_WAVES = 12; // set from Run.waves in create() (setupRun, src/rules/waves.js); Infinity in endless
let LH = 640; // logical height: 640, more in a window taller than it is wide
let PANEL_Y = 572; // bottom panel starts here
const lowY = (y) => y + LH - 640; // a place measured in the 640 layout that keeps its distance to the bottom edge
const midY = (y) => y + Math.round((LH - 640) / 2); // the same for things that stay in the middle
const HUD_H = 56; // top bar height (8 px grid); the map is drawn under it
// Visual tokens: warm dark glass, cream ink, gold accents (docs/DESIGN_BIBLE.md, UI tokens). Panels and icons are baked by UIK in ui.js.
const UI = {
  panel: 0x17140e,
  panelLine: 0x6b5a34,
  chip: 0x2a2318,
  btn: 0x3a3022,
  btnHover: 0x51442e,
  btnPress: 0x241d13,
  btnOff: 0x1e1912,
  btnLine: 0x7d6a40,
  amber: 0xf2b035,
  amberHover: 0xffc552,
  amberPress: 0xc9861c,
  gold: 0xffd34d,
  ink: '#fff6e2',
  sub: '#c9b994',
  dim: '#9c8e70',
  bad: '#ff9e86',
  good: '#a8e88a',
  accent: '#ffd34d',
};
const TOWER_ROLE = { archer: 'Single', cannon: 'Splash', frost: 'Slows', fire: 'Burns', lightning: 'Chains' };
const FONT = 'Fredoka, sans-serif'; // loaded from Google Fonts in iso.html
let SIDE_X = 960; // right edge of the open map: nothing is docked there any more (post.js still asks)
// Top bar slots. Status is left (12 to 262) with help after it; actions run right to left from the edge.
function hudSlots() {
  const settings = { x: LW - 12 - 40, w: 40 };
  const pause = { x: settings.x - 6 - 40, w: 40 };
  const auto = { x: pause.x - 6 - 40, w: 40 };
  const speed = { x: auto.x - 6 - 48, w: 48 };
  const start = { x: speed.x - 8 - 178, w: 178 };
  return { help: { x: 270, w: 40 }, start, speed, auto, pause, settings };
}

function computeLayout() {
  if (typeof window === 'undefined') return;
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  // The logical width follows the window, so the board fills it with no letterbox bands (floor 800 keeps the HUD readable).
  LW = Math.min(1600, Math.max(800, Math.round(640 * aspect)));
  // A tall window gets a taller layout: the bar goes to its bottom edge and windows stay in the middle.
  LH = aspect > 0 && aspect < 1.25 ? Math.min(1800, Math.round(800 / aspect)) : 640;
  PANEL_Y = LH - (LW < 1010 ? 84 : 68); // narrow windows stack picture, name and price in taller dock cards
  OX = Math.round(LW / 2 - 72);
  SIDE_X = LW;
}
const SIDE_BOX = {}; // the old docked panel's boxes: gone, the name stays for tables that still fill it in
const BRANCH_FILL = { R: 0x8a6428, A: 0x3a5f86, B: 0x96551f, C: 0x3f7340 }; // upgrade plaques by branch

// Weather: one per wave on a fixed schedule. Effects apply to every tower and enemy.
// dmg: damage multipliers by tower damage type (phys, ice, fire, lightning).
const WEATHER = {
  clear: {
    name: 'Clear',
    desc: 'no effect',
    dmg: {},
    rangeMul: 1,
    cooldownMul: 1,
    slowDurMul: 1,
    enemySpeed: 1,
    kind: null,
  },
  rain: {
    name: 'Rain',
    desc: 'fire -35% damage, lightning +25%',
    dmg: { fire: 0.65, lightning: 1.25 },
    rangeMul: 1,
    cooldownMul: 1,
    slowDurMul: 1,
    enemySpeed: 1,
    kind: 'rain',
  },
  fog: {
    name: 'Fog',
    desc: 'all tower ranges -25%',
    dmg: {},
    rangeMul: 0.75,
    cooldownMul: 1,
    slowDurMul: 1,
    enemySpeed: 1,
    kind: 'fog',
  },
  wind: {
    name: 'Windy',
    desc: 'physical -15% damage, enemies +15% speed',
    dmg: { phys: 0.85 },
    rangeMul: 1,
    cooldownMul: 1,
    slowDurMul: 1,
    enemySpeed: 1.15,
    kind: 'wind',
  },
  storm: {
    name: 'Storm',
    desc: 'lightning +40%, all towers fire 10% slower',
    dmg: { lightning: 1.4 },
    rangeMul: 1,
    cooldownMul: 1.1,
    slowDurMul: 1,
    enemySpeed: 1,
    kind: 'storm',
  },
  snow: {
    name: 'Snow',
    desc: 'slows last 40% longer, enemies -10% speed',
    dmg: {},
    rangeMul: 1,
    cooldownMul: 1,
    slowDurMul: 1.4,
    enemySpeed: 0.9,
    kind: 'snow',
  },
  heat: {
    name: 'Heatwave',
    desc: 'fire +30% damage, enemies +10% speed',
    dmg: { fire: 1.3 },
    rangeMul: 1,
    cooldownMul: 1,
    slowDurMul: 1,
    enemySpeed: 1.1,
    kind: 'heat',
  },
};
const WEATHER_GRADE = {
  rain: 0x9db4d6,
  fog: 0xd2d9e0,
  wind: 0xf0eedb,
  storm: 0x8794b8,
  snow: 0xe6f0ff,
  heat: 0xffd59a,
};
// Fallback schedule, used only before a run has rolled its seeded weather plan (src/rules/waves.js rollWeatherPlan).
const WEATHER_SCHEDULE = [
  'clear',
  'snow',
  'fog',
  'rain',
  'clear',
  'wind',
  'heat',
  'clear',
  'storm',
  'wind',
  'rain',
  'fog',
];
// The weather of wave w: the run's seeded plan when one exists (Waves.plan, set by initRules), else the fallback schedule.
function weatherForWave(w) {
  const plan = globalThis.Waves && globalThis.Waves.plan;
  const i = Math.max(1, Math.min(w, TOTAL_WAVES));
  return (
    WEATHER[(plan && (plan[i] || plan[1 + ((i - 1) % (plan.length - 1))])) || WEATHER_SCHEDULE[(i - 1) % 12]] ||
    WEATHER.clear
  );
}

// ---------- procedural map ----------
// Each run gets a seeded map: a path with random turns through the starting region, then water,
// rock, forest and three ruins scattered around it. ?seed=N in the URL reproduces a map; tests use a fixed seed.
let BLOCKS = {};
let RUINS = new Map(); // 'c,r' -> kind, see src/rules/ruins.js

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Best run is kept on this device (localStorage, with a fallback when storage is blocked).
const BEST_KEY = 'td-iso-best';
function loadBest() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY)) || null;
  } catch (e) {
    return null;
  }
}
function saveBest(b) {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(b));
  } catch (e) {
    /* storage unavailable */
  }
}
let keepSeed = null; // the island on screen when a scene hands over to the next (title to game and back), used once
function pickSeed() {
  const own = globalThis.Saga?.seed?.() ?? null; // [saga] a daily island or a continued run
  if (own !== null) {
    keepSeed = null;
    return own;
  }
  if (keepSeed !== null) {
    const s = keepSeed;
    keepSeed = null;
    return s;
  }
  if (typeof location === 'undefined') return 4242; // simulations: fixed map
  const m = /[?&]seed=(\d+)/.exec(location.search);
  return m ? Number(m[1]) >>> 0 : (Math.random() * 1e9) >>> 0;
}

function proj(x, y) {
  return { sx: OX + ((x - y) * TW) / 2, sy: OY + ((x + y) * TH) / 2 };
}
function unproj(sx, sy) {
  const a = (sx - OX) / (TW / 2),
    b = (sy - OY) / (TH / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}
// Lighten (f > 0) or darken (f < 0) a 0xRRGGBB colour.
function shade(hex, f) {
  const ch = (v) => (f >= 0 ? Math.round(v + (255 - v) * f) : Math.round(v * (1 + f)));
  return (ch((hex >> 16) & 255) << 16) | (ch((hex >> 8) & 255) << 8) | ch(hex & 255);
}
// Stable pseudo-random 0..1 value for a tile, so the map looks the same every load.
function hash(c, r, k) {
  let h = Math.imul(c + 1, 374761393) ^ Math.imul(r + 1, 668265263) ^ Math.imul(k + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
// Smooth value noise in 0..1 on a 3-tile lattice: lawn tone drifts in soft patches instead of per tile.
function valueNoise(c, r) {
  const gx = c / 3,
    gy = r / 3,
    x0 = Math.floor(gx),
    y0 = Math.floor(gy);
  const fx = gx - x0,
    fy = gy - y0,
    sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => hash(i, j, 19);
  const top = h(x0, y0) * (1 - sx) + h(x0 + 1, y0) * sx,
    bot = h(x0, y0 + 1) * (1 - sx) + h(x0 + 1, y0 + 1) * sx;
  return top * (1 - sy) + bot * sy;
}
function pts(list) {
  return list.map((p) => ({ x: p.sx, y: p.sy }));
}
const EDGE_NB = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
// Golden-hour light: lit faces lean warm (honey), shaded faces lean cool (violet). Used by blocks, roofs and enemies.
const SUN_WARM = 0xffd9a0,
  SHADOW_COOL = 0x3b3a6e;
// Mix two 0xRRGGBB colours by t (0 = a, 1 = b).
function mixHex(a, b, t) {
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
function litFace(hex) {
  return mixHex(hex, SUN_WARM, 0.16);
}
function shadeFace(hex) {
  return mixHex(hex, SHADOW_COOL, 0.28);
}
// Screen position of a logical point, without allocating an object (for per-frame loops).
function projX(x, y) {
  return OX + ((x - y) * TW) / 2;
}
function projY(x, y) {
  return OY + ((x + y) * TH) / 2;
}
// Season: 3 waves each, 4 seasons per 12-wave year. Wave 0 (before the first wave) is winter.
const SEASON_NAMES = ['winter', 'spring', 'summer', 'autumn'];
// seasonBase is the season the game starts in (winter, unless an autoplay page picks a random one).
function seasonFor(wave, seasonBase = 0) {
  return (seasonBase + Math.floor(Math.max(0, wave - 1) / 3)) % 4;
}
// Palettes per season: terrain, water, foliage, shadow and the light grade.
const SEASON_PAL = [
  {
    // winter: snow-dusted lawn, frozen water, pines, violet shadows, cold grade with a golden sun
    grassA: 0xbdd6b8,
    grassB: 0xb2cfb0,
    clumpLight: 0xf2f8ff,
    clumpDark: 0x8fae9a,
    dust: 0xf4faff,
    path: 0xdde6ee,
    pathRim: 0x8d9bab,
    pathStone: 0xb9c4d0,
    deep: 0x4f86b8,
    mid: 0x8cc6e6,
    shallow: 0xd4f0fb,
    foam: 0xf4fbff,
    glint: 0xfff1c8,
    forest: 0x1d4a3a,
    leafA: 0x245c46,
    leafB: 0x2f6e55,
    leafC: 0xdfeff7,
    pine: true,
    shadow: 0x2a2a5a,
    shadowA: 0.42,
    grade: 0xf0ecff,
    gradeA: 0.26,
    sun: 0xffe2a0,
    sunA: 0.1,
    snow: true,
  },
  {
    // spring: bright new grass, pale blue water, blossom
    grassA: 0x9ed86a,
    grassB: 0x92cf5f,
    clumpLight: 0xb8ec7a,
    clumpDark: 0x5c9e44,
    dust: 0xffd6ec,
    path: 0xd6b07e,
    pathRim: 0x6e4c2a,
    pathStone: 0xbf9a68,
    deep: 0x2a78b8,
    mid: 0x4ea6dc,
    shallow: 0x9adcf2,
    foam: 0xffffff,
    glint: 0xfff4c8,
    forest: 0x2f7a4a,
    leafA: 0x3a8c4e,
    leafB: 0x4fa35e,
    leafC: 0xb8e88a,
    pine: false,
    shadow: 0x1a1030,
    shadowA: 0.3,
    grade: 0xf4fff0,
    gradeA: 0.25,
    sun: 0xfff4c8,
    sunA: 0.09,
  },
  {
    // summer: deep greens, clear blue water, warm sun
    grassA: 0x8fd062,
    grassB: 0x84c456,
    clumpLight: 0xa8e27a,
    clumpDark: 0x5a9c3c,
    dust: 0xffffff,
    path: 0xe0b878,
    pathRim: 0x6e4c2a,
    pathStone: 0xc89a5e,
    deep: 0x1f6fb0,
    mid: 0x3b9ad8,
    shallow: 0x7fd6f0,
    foam: 0xffffff,
    glint: 0xfff0c0,
    forest: 0x2a6a2c,
    leafA: 0x2f7a32,
    leafB: 0x3f8f37,
    leafC: 0x8ad06a,
    pine: false,
    shadow: 0x1a1030,
    shadowA: 0.3,
    grade: 0xfff0d0,
    gradeA: 0.5,
    sun: 0xffe9a8,
    sunA: 0.09,
  },
  {
    // autumn: ochre grass, orange-gold trees
    grassA: 0xb8a84e,
    grassB: 0xa89a44,
    clumpLight: 0xd6c25e,
    clumpDark: 0x7e7a34,
    dust: 0xffd08a,
    path: 0xc89a5e,
    pathRim: 0x5e3e22,
    pathStone: 0xa87a4a,
    deep: 0x2b5c8a,
    mid: 0x4a86b0,
    shallow: 0x8ebfd4,
    foam: 0xfff6e0,
    glint: 0xffe2a0,
    forest: 0x7a3a1c,
    leafA: 0xa04a1e,
    leafB: 0xc2622a,
    leafC: 0xf0b040,
    pine: false,
    shadow: 0x2a1420,
    shadowA: 0.34,
    grade: 0xffd8a0,
    gradeA: 0.4,
    sun: 0xffb860,
    sunA: 0.11,
  },
];

// Most grass tufts that sway live per frame (the nearest to the forests); the rest are baked. Caps the per-frame cost.
const GRASS_SWAY_MAX = 240;
// Tree species per season (five each). Each tree picks one from hash(), so a forest mixes them.
const TREE_SPECIES = [
  ['pine', 'round', 'poplar', 'bush', 'bare'], // winter
  ['birch', 'round', 'oak', 'bush', 'blossom'], // spring
  ['oak', 'round', 'poplar', 'pine', 'willow'], // summer
  ['oak', 'round', 'birch', 'bush', 'bare'], // autumn
];
// Ground props a lawn tile can carry (about 1 tile in 6). Reeds are added for tiles beside water.
const PROP_KINDS = [
  ['log', 'stump', 'tuft', 'rocks', 'tuft'], // winter
  ['log', 'stump', 'tuft', 'rocks', 'tuft'], // spring
  ['log', 'stump', 'tuft', 'mushroom', 'rocks'], // summer
  ['log', 'stump', 'mushroom', 'mushroom', 'tuft'], // autumn
];
// Shifts a 0xRRGGBB colour a little in hue (toward `toward`, t in 0..0.12) and lightness (+/- 8%).
function jitterHex(col, toward, hueT, lightT) {
  return shade(mixHex(col, toward, hueT * 0.12), (lightT - 0.5) * 0.16);
}
function inStart(c, r) {
  return c >= OFF_C && c < OFF_C + 14 && r >= OFF_R && r < OFF_R + 10;
}

function buildPath(wp) {
  const cells = new Set();
  for (let i = 0; i < wp.length - 1; i++) {
    const [c1, r1] = wp[i],
      [c2, r2] = wp[i + 1];
    const dc = Math.sign(c2 - c1),
      dr = Math.sign(r2 - r1);
    let c = c1,
      r = r1;
    cells.add(c + ',' + r);
    while (c !== c2 || r !== r2) {
      if (c !== c2) c += dc;
      else r += dr;
      cells.add(c + ',' + r);
    }
  }
  const points = wp.map(([c, r]) => ({ x: c + 0.5, y: r + 0.5 }));
  const lens = [0];
  for (let i = 1; i < points.length; i++) {
    lens.push(lens[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return { cells, points, lens, total: lens[lens.length - 1] };
}

// The spawn queue of wave w: [{ type, n, at, ... }] sorted by at (ms), n enemies per entry. The waves are authored in
// src/rules/waves.js; this wrapper keeps older callers (the next-wave preview) working.
function waveSpec(w) {
  return typeof expandWave === 'function' ? expandWave(w) : [];
}

// ---------- scenes ----------
// Particle kinds: gravity (g), drag, spin and growth per frame. Smoke rises and swells, sparks streak, shards tumble, embers drift up.
const PARTICLE = {
  dot: { g: 0.08, drag: 1, spin: 0, grow: 0 },
  smoke: { g: -0.02, drag: 0.96, spin: 0, grow: 0.12 },
  spark: { g: 0.12, drag: 0.92, spin: 0, grow: 0 },
  shard: { g: 0.14, drag: 0.97, spin: 0.2, grow: 0 },
  ember: { g: -0.03, drag: 0.985, spin: 0, grow: 0 },
  glow: { g: 0, drag: 0.86, spin: 0, grow: 0.5 }, // soft additive flare, for muzzle flashes and impacts
};
// Effect caps: the oldest particles and rings are dropped first when a burst would go over.
const PARTICLE_CAP = 480;
const RING_CAP = 40;
const RING_KINDS = { ring: 1, shock: 1, pop: 1, scorch: 1, crack: 1 };
const IMPACT_MS = 160; // a tower shot's flight time: impact effects wait for the projectile to land
const DEATH_MS = 260;
const TARGET_LABEL = { first: 'First', strong: 'Strongest', weak: 'Weakest', close: 'Nearest' };
const TARGET_TIP = {
  first: 'Targets the enemy nearest the exit',
  strong: 'Targets the strongest enemy in range (most HP left)',
  weak: 'Targets the weakest enemy in range (finish them off)',
  close: 'Targets the enemy nearest this tower',
};
const SHOT_SFX = { archer: 'shot', cannon: 'shell', frost: 'frost', fire: 'fire', lightning: 'zap' };

// Depth of field: a tilt-shift post-process. Map pixels far from a sharp focus band blur, which
// reads as a miniature camera lens. The HUD, side panel and bottom panel are outside the map
// rectangle in the shader, so they stay sharp. It needs WebGL; the canvas fallback skips it.
let dofOn = true;
// Tower look: true = 3D baked bodies (TowerRender); false = the original 2D tower art only.
let towerLook = '3d'; // '3d' baked bodies, 'pixel' PixelLab sprites, '2d' the original tower art
const TOWER_LOOKS = ['3d', 'pixel', '2d'];
const TOWER_LOOK_LABEL = { '3d': 'Towers: 3D bodies', pixel: 'Towers: pixel art', '2d': 'Towers: original 2D art' };
const TOWER_PIX_H = 64; // on-screen height of a pixel tower (logical px)
let bloomOn = true;
let autoWave = false; // start the next wave automatically 3 s after a clear
let tiltRegistered = false;

// Volume settings are remembered on this device (localStorage, with a fallback when storage is blocked).
const SETTINGS_KEY = 'td-iso-settings';
function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
  } catch (e) {
    return {};
  }
}
function saveSettings() {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        sfx: Sfx.volume,
        music: Music.volume,
        muted: Sfx.muted,
        dof: dofOn,
        towerLook,
        bloom: bloomOn,
        autoWave,
        layers: typeof Ambience !== 'undefined' ? Ambience.layers : undefined,
        sfxOff: Sfx.off,
      }),
    );
  } catch (e) {
    /* storage unavailable: settings last for this session only */
  }
}
{
  const saved = loadSettings();
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  if (typeof saved.sfx === 'number') Sfx.volume = clamp01(saved.sfx);
  if (typeof saved.music === 'number') Music.volume = clamp01(saved.music);
  if (typeof saved.muted === 'boolean') Sfx.muted = saved.muted;
  if (typeof saved.dof === 'boolean') dofOn = saved.dof;
  if (typeof W3 !== 'undefined' && W3.on)
    towerLook = '3d'; // flat towers do not belong on the 3D board
  else if (TOWER_LOOKS.includes(saved.towerLook)) towerLook = saved.towerLook;
  else if (typeof saved.tower3d === 'boolean') towerLook = saved.tower3d ? '3d' : '2d';
  if (typeof saved.bloom === 'boolean') bloomOn = saved.bloom;
  if (typeof saved.autoWave === 'boolean') autoWave = saved.autoWave;
  if (saved.layers && typeof Ambience !== 'undefined') Object.assign(Ambience.layers, saved.layers);
  if (saved.sfxOff && typeof saved.sfxOff === 'object') Object.assign(Sfx.off, saved.sfxOff);
}
