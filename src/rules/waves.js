// Waves: which run this is (setupRun reads globalThis.Run), difficulty, daily twists, the endless generator, weather plans,
// spawn queues and the forecast the interface shows. Who comes in the authored waves is in wave_data.js.
'use strict';

// ---------- the dials ----------
// One place for how hard the game is. Final tuning: change FOE_TUNING first, then a row of WAVE_TOUGHNESS (wave_data.js).
// `node tools/balance.js` plays every island with the test bot and prints what each wave costs.
globalThis.FOE_TUNING = { hp: 1.71, bossHp: 1, speed: 1, gold: 1 };
// hp, speed, gold: x on every foe. gold0, lives: what you start with. windup, castEvery: x on bosses' tells and the time
// between spells. silence: x on how long towers stay silenced. eliteEvery: every nth ordinary foe carries an affix (0: none).
globalThis.FOE_DIFFICULTY = {
  story: {
    name: 'Story',
    hp: 0.92,
    speed: 0.95,
    gold: 1.05,
    gold0: 200,
    lives: 25,
    windup: 1.3,
    castEvery: 1.35,
    silence: 0.7,
    eliteEvery: 0,
  },
  keeper: {
    name: 'Keeper',
    hp: 1,
    speed: 1,
    gold: 1,
    gold0: 150,
    lives: 20,
    windup: 1,
    castEvery: 1,
    silence: 1,
    eliteEvery: 0,
  },
  hollow: {
    name: 'Hollow',
    hp: 1.06,
    speed: 1.03,
    gold: 0.95,
    gold0: 150,
    lives: 15,
    windup: 1,
    castEvery: 0.8,
    silence: 1.1,
    eliteEvery: 8,
  },
};
// x on the health of campaign foes on Hollow, by island: [on wave 1, on wave 12], evenly between. Hollow opens once an island
// is won, so its gift is in hand by then, and Lightning makes Hearthrock much easier. Late waves get more of it than early
// ones, so that a run gets harder as it goes and is not lost at the start.
globalThis.HOLLOW_HP = {
  hearthrock: [1.1, 1.56],
  saltmarsh: [1, 1.12],
  cinderpeak: [1, 1.08],
  thornwood: [1, 1.04],
  throne: [1, 0.98],
};
globalThis.hollowHp = (w) => {
  const h = !Waves.made && Waves.difficulty === 'hollow' && HOLLOW_HP[Waves.island];
  return h ? h[0] + ((h[1] - h[0]) * (Math.min(12, w) - 1)) / 11 : 1;
};
// Health by wave: +16% a wave through wave 12, then a slower curve. From wave 30 another 6% a wave
// compounds on top: a defence grows with the square of the wave, so this is what makes sure that every endless run ends.
globalThis.hpMul = function hpMul(w) {
  if (w <= 12) return Math.pow(1.16, Math.max(0, w - 1));
  const k = w - 12;
  return Math.pow(1.16, 11) * (1 + 0.13 * k + 0.0065 * k * k) * Math.pow(1.06, Math.max(0, w - 30));
};

// Fair maps: foes are tougher on a road that is easy to guard and weaker on a hard one, so that the seed does not decide
// the run. usual: roadGuard() (foes.js) of an island's average map; pull: the power it counts with.
globalThis.ROAD_GUARD = {
  usual: { hearthrock: 18.2, saltmarsh: 19.3, cinderpeak: 19.3, thornwood: 29, throne: 28.6 },
  pull: { hearthrock: 0.7, saltmarsh: 1.9, cinderpeak: 1.7, thornwood: 1.2, throne: 1.2 },
};

// ---------- daily twists ----------
// Run.twists is a list of these ids. mods multiply foeMods (numbers) or set them; waves(def, w, rng) edits a wave's def
// (a private copy); weather(key, w) replaces a wave's weather.
const swapGroups = (def, from, to, k = 1) => {
  for (const g of def.groups)
    if (g.type === from) {
      g.type = to;
      g.n = Math.max(1, Math.round(g.n * k));
      if (to !== 'swarm') g.pack = 1;
    }
};
globalThis.WAVE_TWISTS = {
  tailwind: {
    name: 'Tailwind',
    text: 'Every foe walks 15% faster, and drops 15% more gold.',
    mods: { speed: 1.15, gold: 1.15 },
  },
  ironclad: { name: 'Ironclad', text: 'Arrows and shells do 25% less damage.', mods: { armor: 0.25 } },
  fogbound: {
    name: 'Fogbound',
    text: 'Fog in every wave, except when a boss comes.',
    weather: (key, w) => (w % 6 ? 'fog' : key),
  },
  migration: {
    name: 'Great Migration',
    text: 'Gloomwings join every wave from the second on.',
    waves(def, w) {
      if (w > 1)
        def.groups.push({ type: 'flyer', n: 1 + Math.floor(w * 0.6), gap: 1100, delay: 2000, pack: 1, lane: 'both' });
    },
  },
  tarfall: {
    name: 'Tarfall',
    text: 'Tar Slimes replace all goblins.',
    waves(def) {
      swapGroups(def, 'grunt', 'splitter', 0.34);
    },
  },
  undermined: {
    name: 'Undermined',
    text: 'Burrowers replace all runners.',
    waves(def) {
      swapGroups(def, 'runner', 'digger', 0.65);
    },
  },
  moonless: {
    name: 'Moonless',
    text: 'Hollow Shades replace all Shieldbearers.',
    waves(def) {
      swapGroups(def, 'shield', 'wraith', 0.9);
    },
  },
  champions: {
    name: 'Tournament',
    text: 'A champion walks in every wave without a boss.',
    waves(def, w, rng) {
      if (w > 1 && !def.champion && !def.boss) def.champion = makeChampion(w, rng, Math.min(0.8, 0.3 + 0.07 * w));
    },
  },
  pedigree: {
    name: 'Pedigree',
    text: 'Every fifth foe has a trait, such as swift or warded, and drops more gold.',
    mods: { eliteEvery: 5 },
  },
  glassroad: {
    name: 'Glass Road',
    text: 'You start with half the lives. Foes drop 25% more gold.',
    mods: { lives: 0.5, gold: 1.25 },
  },
  impatience: {
    name: 'Impatience',
    text: 'Foes drop 20% less gold, but calling a wave early pays three times as much.',
    mods: { gold: 0.8, early: 3 },
  },
  restless: {
    name: 'Restless',
    text: 'The next wave comes by itself, 12 seconds after the last. You start with 60% more gold.',
    mods: { restless: 12000, purse: 1.6 },
  },
};
const MOD_SETS = { armor: 1, eliteEvery: 1, restless: 1 }; // these are set, all others multiply

// ---------- the run ----------
// Waves: the active run. plan: the weather by wave (iso.js weatherForWave reads it). scale: its FOE_DIFFICULTY row.
// mods: what foeMods starts from. Everything has a default, so tests and pages without a Run play Hearthrock on Keeper.
globalThis.Waves = {
  plan: null,
  mode: 'campaign',
  island: 'hearthrock',
  difficulty: 'keeper',
  twists: [],
  leg: null,
  scale: FOE_DIFFICULTY.keeper,
  mods: null,
  seed: 1,
  made: false,
  defs: new Map(),
  queues: new Map(),
  views: new Map(),
  order: null,
};

globalThis.setupRun = function setupRun(seed = 1) {
  const R = globalThis.Run || {},
    W = Waves;
  W.mode = ['endless', 'daily', 'voyage'].includes(R.mode) ? R.mode : 'campaign';
  W.leg = (W.mode === 'voyage' && R.leg) || null; // a fight of a voyage, see composeWave
  W.island = ISLAND_WAVES[R.island] ? R.island : ISLAND_WAVES[R.biome] ? R.biome : 'hearthrock';
  W.biome = ISLAND_WEATHER[R.biome] ? R.biome : W.island;
  W.difficulty = FOE_DIFFICULTY[R.difficulty] ? R.difficulty : 'keeper';
  W.scale = FOE_DIFFICULTY[W.difficulty];
  W.twists = (Array.isArray(R.twists) ? R.twists : []).map((t) => (t && t.id) || t).filter((id) => WAVE_TWISTS[id]);
  W.seed = (R.seed ?? seed) >>> 0 || 1;
  W.made = W.mode !== 'campaign'; // endless and daily waves are composed, not authored
  W.defs.clear();
  W.queues.clear();
  W.views.clear();
  W.order = null;
  W.themes = null;
  TOTAL_WAVES = W.mode === 'endless' ? Infinity : R.waves > 0 ? R.waves : 12;
  const s = W.scale,
    m = (W.mods = {
      hp: s.hp * FOE_TUNING.hp,
      bossHp: FOE_TUNING.bossHp,
      speed: s.speed * FOE_TUNING.speed,
      gold: s.gold * FOE_TUNING.gold,
      silence: s.silence,
      windup: s.windup,
      castEvery: s.castEvery,
      eliteEvery: s.eliteEvery,
      armor: 0,
      early: 1,
      lives: 1,
      purse: 1,
      restless: 0,
    });
  for (const id of W.twists) {
    const add = WAVE_TWISTS[id].mods;
    for (const k in add)
      m[k] = MOD_SETS[k]
        ? k === 'eliteEvery' && m[k]
          ? Math.min(m[k], add[k])
          : Math.max(m[k], add[k])
        : m[k] * add[k];
  }
};

// ---------- one wave ----------
// The full def of wave w: { name, idea, line, hp (toughness), groups: [{ type, n, gap, delay, pack, lane, affix }], champion, boss }.
globalThis.waveAt = function waveAt(w) {
  if (!(w >= 1) || w > TOTAL_WAVES) return null;
  const W = Waves;
  if (W.defs.has(w)) return W.defs.get(w);
  const list = ISLAND_WAVES[W.island],
    authored = !W.made && w <= list.length;
  const d = authored ? list[w - 1] : null;
  const def = d
    ? {
        name: d.name,
        idea: d.idea,
        line: d.line,
        hp: WAVE_TOUGHNESS[W.island][w - 1] * hollowHp(w),
        groups: d.groups.map(([type, n, gap, delay = 0, more]) =>
          Object.assign({ type, n, gap, delay, pack: type === 'swarm' ? 5 : 1, lane: 0 }, more),
        ),
        champion: d.champion ? Object.assign({}, d.champion) : null,
        boss: d.boss ? Object.assign({ hp: BOSS_HP[W.island][w <= 6 ? 0 : 1] * hollowHp(w) }, d.boss) : null,
      }
    : composeWave(w);
  const rng = makeRng(W.seed ^ Math.imul(w, 0x2545f491));
  for (const id of W.twists) if (WAVE_TWISTS[id].waves) WAVE_TWISTS[id].waves(def, w, rng);
  W.defs.set(w, def);
  return def;
};

// The spawn queue of wave w: [{ type, n, at, lane, affix?, elite?, boss? }] sorted by at. n foes spawn at once (a pack).
globalThis.expandWave = function expandWave(w) {
  const W = Waves;
  if (W.queues.has(w)) return W.queues.get(w).slice();
  const def = waveAt(w);
  if (!def) return [];
  const out = [];
  for (const g of def.groups) {
    for (let i = 0; i < g.n; i++)
      out.push({
        type: g.type,
        n: g.pack || 1,
        at: (g.delay || 0) + i * g.gap,
        lane: g.lane === 'both' ? i % 2 : g.lane | 0,
        affix: g.affix || null,
      });
  }
  if (def.champion)
    out.push({
      type: def.champion.type,
      n: 1,
      at: def.champion.at,
      lane: def.champion.lane | 0,
      elite: def.champion,
      affix: def.champion.affix || null,
    });
  if (def.boss) out.push({ type: 'boss', n: 1, at: def.boss.at, lane: def.boss.lane | 0, boss: def.boss });
  out.sort((a, b) => a.at - b.at);
  const every = W.mods ? W.mods.eliteEvery : 0;
  if (every && w > 1) {
    // sprinkle elites over the ordinary foes, the same ones every time
    const kinds = Object.keys(AFFIXES);
    let k = w % every;
    for (const u of out)
      if (!u.elite && !u.boss && !u.affix && u.n === 1 && ++k % every === 0)
        u.affix = kinds[Math.floor(hash(w, k, W.seed % 997) * kinds.length) % kinds.length];
  }
  W.queues.set(w, out);
  return out.slice();
};

// The first wave of this run each foe type appears in (for "new foe" cards), or 0.
globalThis.firstWaveOf = function firstWaveOf(type) {
  const last = Math.min(TOTAL_WAVES, 60);
  for (let w = 1; w <= last; w++) {
    const d = waveAt(w);
    if (
      (d.boss && type === 'boss') ||
      (d.champion && d.champion.type === type) ||
      d.groups.some((g) => g.type === type)
    )
      return w;
  }
  return 0;
};

// ---------- composed waves: endless and daily ----------
// Every wave has a theme. A theme lists [type, share of the wave's budget, gap] parts; the budget grows with the wave and
// is spent at THREAT_COST each. No theme returns within three waves, a new foe is never earlier than its FOE_FROM wave,
// every third wave has a champion and every sixth a boss (all five in turn, then again, harder and in a new order).
globalThis.THREAT_COST = {
  grunt: 1,
  runner: 0.9,
  tank: 2.6,
  shield: 1.4,
  swarm: 1.7,
  healer: 1.6,
  flyer: 1.3,
  digger: 1.6,
  splitter: 2.4,
  herald: 2.6,
  sapper: 1.9,
  wraith: 1.7,
}; // swarm: a pack of five
globalThis.FOE_FROM = {
  grunt: 1,
  runner: 1,
  shield: 1,
  swarm: 3,
  tank: 3,
  flyer: 4,
  healer: 5,
  splitter: 5,
  digger: 7,
  sapper: 8,
  herald: 8,
  wraith: 10,
};
globalThis.WAVE_THEMES = [
  {
    id: 'march',
    names: ['The Long March', 'Boots on Gravel', 'Column of Twos'],
    line: 'A long column of ordinary goblins.',
    parts: [
      ['grunt', 0.6, 620],
      ['shield', 0.4, 1000],
    ],
  },
  {
    id: 'stampede',
    names: ['Stampede', 'Downhill Run', 'No Looking Back'],
    line: 'Everything here is fast. Slow it down.',
    parts: [
      ['runner', 0.75, 420],
      ['swarm', 0.25, 1500],
    ],
  },
  {
    id: 'locusts',
    names: ['Locusts', 'Ten Thousand Teeth', 'The Carpet'],
    line: 'Many packs. Use cannons and lightning to hit many at once.',
    parts: [
      ['swarm', 0.8, 1000],
      ['grunt', 0.2, 800],
    ],
  },
  {
    id: 'iron',
    names: ['Iron Tide', 'Plate and Rivet', 'Anvil Song'],
    line: 'Heavy armour. Use fire, frost and lightning.',
    parts: [
      ['tank', 0.75, 1500],
      ['shield', 0.25, 1100],
    ],
  },
  {
    id: 'wall',
    names: ['The Moving Wall', 'Shield to Shield', 'Slow and Certain'],
    line: 'Shields in front, menders behind. Hit the ones at the back.',
    parts: [
      ['shield', 0.6, 800],
      ['healer', 0.4, 1900],
    ],
  },
  {
    id: 'sky',
    names: ['Black Sky', 'Feather and Claw', 'The Flock Returns'],
    line: 'They all fly. Cannon and Thorn cannot hit them.',
    parts: [
      ['flyer', 0.8, 700],
      ['runner', 0.2, 700],
    ],
  },
  {
    id: 'tar',
    names: ['Tarfall', 'Black Porridge', 'Sticky Business'],
    line: 'Slimes that burst into more slimes. Finish them with fire.',
    parts: [
      ['splitter', 0.8, 1300],
      ['grunt', 0.2, 800],
    ],
  },
  {
    id: 'tunnels',
    names: ['Undermine', 'The Floor Moves', 'Knock, Knock'],
    line: 'Burrowers. A chilled one cannot dig.',
    parts: [
      ['digger', 0.75, 950],
      ['tank', 0.25, 1900],
    ],
  },
  {
    id: 'hexes',
    names: ['Hex Night', 'Quiet, Please', 'The Hush'],
    line: 'Sappers silence your towers. Kill them from far away.',
    parts: [
      ['sapper', 0.45, 1700],
      ['tank', 0.3, 1700],
      ['grunt', 0.25, 700],
    ],
  },
  {
    id: 'banners',
    names: ['Under One Banner', 'Red Cloth', 'The Parade'],
    line: 'Banners make all of them faster and tougher. Kill the banner carriers first.',
    parts: [
      ['herald', 0.3, 2600],
      ['grunt', 0.4, 520],
      ['shield', 0.3, 950],
    ],
  },
  {
    id: 'shades',
    names: ['The Unlit Hour', 'Cold Company', 'Nobody There'],
    line: 'Shades. Frost, fire or a Beacon by the road will show them.',
    parts: [
      ['wraith', 0.75, 950],
      ['runner', 0.25, 600],
    ],
  },
  {
    id: 'pincer',
    names: ['Pincer', 'Above and Below', 'Both Ends'],
    line: 'Wings above, burrowers below, both at once.',
    parts: [
      ['flyer', 0.5, 850],
      ['digger', 0.5, 1100],
    ],
  },
  {
    id: 'circus',
    names: ['Everyone at Once', 'Market Day', 'The Whole Village'],
    line: 'A little of everything. You need a mix of towers.',
    parts: [
      ['tank', 0.25, 1900],
      ['flyer', 0.2, 1100],
      ['splitter', 0.2, 1900],
      ['healer', 0.15, 2300],
      ['runner', 0.2, 600],
    ],
  },
  {
    id: 'masquerade',
    names: ['Masquerade', 'Court of Shadows', 'Uninvited Guests'],
    line: 'Shades and sappers with a banner. The sappers silence your towers, so kill them from far away.',
    parts: [
      ['wraith', 0.45, 1100],
      ['sapper', 0.3, 1900],
      ['herald', 0.25, 2800],
    ],
  },
];
// Which themes an island likes: they come up more often there.
const BIOME_THEMES = {
  hearthrock: ['march', 'wall', 'iron'],
  saltmarsh: ['sky', 'tar', 'pincer'],
  cinderpeak: ['tunnels', 'hexes', 'iron'],
  thornwood: ['tar', 'banners', 'shades'],
  throne: ['shades', 'masquerade', 'banners'],
};
const CHAMPION_NAMES = {
  grunt: ['Big Tam', 'Old Snaggle'],
  runner: ['Quickwick', 'Lady Haste'],
  shield: ['The Doorward', 'Oakback'],
  tank: ['Rustmother', 'Slagjaw'],
  flyer: ['Ragwing', 'The Kite'],
  digger: ['Grubsworth', 'The Deep One'],
  splitter: ['Grandfather Tar', 'The Big Spill'],
  herald: ['Loud Osric', 'The Red Pole'],
  sapper: ['Whisper', 'Aunt Hush'],
  wraith: ['The Lamplighter', 'Cold Margery'],
};
// How tough composed waves are by island, for its roads: two lanes split a defence, and Saltmarsh's road lies far from its sky.
const COMPOSED = { hearthrock: 0.85, saltmarsh: 0.82, cinderpeak: 1.06, thornwood: 0.74, throne: 0.76, daily: 1.28 };
const ENDLESS = { budget0: 8, perWave: 1.9, cap: 62, hp0: 1, hp1: 1.55, bossHp: 1000, champEvery: 3, bossEvery: 6 };

function makeChampion(w, rng, k = 1) {
  const types = Object.keys(CHAMPION_NAMES).filter((t) => (FOE_FROM[t] || 1) <= w),
    type = types[Math.floor(rng() * types.length)],
    names = CHAMPION_NAMES[type];
  const kinds = Object.keys(AFFIXES);
  return {
    type,
    name: names[Math.floor(rng() * names.length)],
    hpMul: (type === 'tank' ? 3.4 : 4.8) * k,
    speedMul: 0.85,
    lives: w < 9 ? 3 : 4,
    reward: Math.round(24 + 2.4 * w),
    at: 9500,
    lane: rng() < 0.5 ? 0 : 1,
    affix: w > 6 ? kinds[Math.floor(rng() * kinds.length)] : null,
  };
}

// The theme of every composed wave, chosen in order so that nothing repeats within three waves.
function themeAt(w) {
  const W = Waves,
    list = W.themes || (W.themes = [null]),
    love = BIOME_THEMES[W.biome] || [];
  while (list.length <= w) {
    const i = list.length,
      rng = makeRng(W.seed ^ Math.imul(i, 0x9e3779b1)),
      recent = list.slice(-3);
    const open = WAVE_THEMES.filter((t) => !recent.includes(t) && t.parts.every(([type]) => FOE_FROM[type] <= i));
    // Until enough foes are known, the first waves may repeat, but never twice running.
    const pool = open.length
      ? open
      : WAVE_THEMES.filter((t) => t !== list[i - 1] && t.parts.every(([type]) => FOE_FROM[type] <= i));
    if (!pool.length) {
      list.push(WAVE_THEMES[0]);
      continue;
    }
    let sum = 0;
    const seen = new Set(list),
      weight = (t) => (love.includes(t.id) ? 1.8 : 1) * (seen.has(t) ? 1 : 2.5); // new ideas first
    for (const t of pool) sum += weight(t);
    let roll = rng() * sum,
      pick = pool[0];
    for (const t of pool) {
      pick = t;
      roll -= weight(t);
      if (roll <= 0) break;
    }
    list.push(pick);
  }
  return list[w];
}

function bossOrder(round) {
  const ids = Object.keys(BOSSES),
    home = { hearthrock: 'warden', saltmarsh: 'tidemother', cinderpeak: 'kiln', thornwood: 'briar', throne: 'king' }[
      Waves.biome
    ];
  const rng = makeRng(Waves.seed ^ Math.imul(round + 7, 0x5bd1e995));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1)),
      t = ids[i];
    ids[i] = ids[j];
    ids[j] = t;
  }
  if (round === 0) {
    ids.splice(ids.indexOf(home), 1);
    ids.splice(1, 0, home);
  } // the island's own boss comes at wave 12
  return ids;
}

// n: the wave of this run. A fight of a voyage (Waves.leg, see voyage.js) begins further on: its first waves are like wave
// leg.from + 1 and on, and its champion or boss comes in its last one.
function composeWave(n) {
  const E = ENDLESS,
    L = Waves.leg,
    w = n + (L ? L.from : 0),
    last = n === TOTAL_WAVES,
    rng = makeRng(Waves.seed ^ Math.imul(w, 0x6c8e9cf5)),
    theme = themeAt(w);
  const tough = (COMPOSED[Waves.biome] || 1) * (Waves.mode === 'daily' ? COMPOSED.daily : L ? L.hp : 1);
  const bossWave = L ? last && !!L.boss : w % E.bossEvery === 0,
    champ = L ? last && !!L.champion : !bossWave && w % E.champEvery === 0;
  let budget = Math.min(E.cap, E.budget0 + E.perWave * w) * (0.92 + rng() * 0.16);
  if (bossWave) budget *= 0.55;
  else if (champ) budget *= 0.8;
  const span = 14000 + 160 * Math.min(w, 60); // a wave's foes arrive within about this long, so late waves get dense
  const lanes = rng() < 0.5 ? 0 : 1,
    groups = [],
    affixes = Object.keys(AFFIXES);
  theme.parts.forEach(([type, share, gap], i) => {
    const n = Math.max(1, Math.round((budget * share) / THREAT_COST[type]));
    const g = {
      type,
      n,
      gap: Math.round(Math.min(gap, span / n)),
      delay: i * 1400,
      pack: type === 'swarm' ? 5 : 1,
      lane: theme.parts.length > 1 && w % 2 ? (lanes + i) % 2 : 'both',
    };
    groups.push(g);
    if (w > 8 && g.pack === 1 && rng() < Math.min(0.75, 0.15 + w * 0.012)) {
      // some of them are elites, more as the run goes on
      const k = Math.max(1, Math.round(n * Math.min(0.5, 0.12 + w * 0.006)));
      g.n = Math.max(1, n - k);
      groups.push(
        Object.assign({}, g, {
          n: k,
          gap: Math.round(span / (k + 1)),
          delay: g.delay + 900,
          affix: affixes[Math.floor(rng() * affixes.length)],
        }),
      );
    }
  });
  const def = {
    name: theme.names[Math.floor(rng() * theme.names.length)],
    idea: theme.id,
    line: theme.line,
    theme: theme.id,
    hp: ((tough * (E.hp0 + (E.hp1 - E.hp0) * Math.min(1, w / 10))) / hpMul(n)) * hpMul(w), // startWave takes it x hpMul(n)
    groups,
    champion: champ ? makeChampion(w, rng) : null,
    boss: null,
  };
  if (bossWave && L) {
    const B = BOSSES[L.boss];
    def.boss = {
      id: L.boss,
      name: B.name,
      hp: Math.round(tough * L.bossHp * E.bossHp * hpMul(w)),
      at: 9500,
      lane: lanes,
      lesser: false,
    };
    def.name = B.name;
    def.line = B.answer;
  } else if (bossWave) {
    const k = w / E.bossEvery - 1,
      id = bossOrder(Math.floor(k / 5))[k % 5],
      B = BOSSES[id];
    def.boss = {
      id,
      name: k < 5 ? B.name : `${B.name}, ${['again', 'a third time', 'once more'][Math.min(2, Math.floor(k / 5) - 1)]}`,
      hp: Math.round(tough * E.bossHp * hpMul(w) * (k === 0 ? 0.65 : 1)),
      at: 9500,
      lane: lanes,
      lesser: k === 0,
    };
    def.name = def.boss.name;
    def.line = B.answer;
  }
  return def;
}

// ---------- weather ----------
// The weather of each wave, shuffled once per run by the seed inside each season. Boss waves are never foggy, and no
// weather repeats on two waves in a row. Endless rolls 20 years of it; after that it comes round again.
globalThis.rollWeatherPlan = function rollWeatherPlan(rng, seasonBase = 0) {
  const plan = [null],
    table = ISLAND_WEATHER[Waves.biome] || ISLAND_WEATHER.hearthrock,
    seasons = TOTAL_WAVES > 12 ? 80 : 4;
  const swap = (bag, a, b) => {
    const t = bag[a];
    bag[a] = bag[b];
    bag[b] = t;
  };
  for (let s = 0; s < seasons; s++) {
    const bag = table[(seasonBase + s) % 4].slice(),
      w0 = plan.length;
    for (let i = 2; i > 0; i--) swap(bag, i, Math.floor(rng() * (i + 1)));
    for (let pass = 0; pass < 3; pass++)
      for (let k = 0; k < 3; k++) {
        if ((bag[k] === 'fog' && (w0 + k) % 6 === 0) || (k === 0 && bag[0] === plan[w0 - 1])) swap(bag, k, (k + 1) % 3);
      }
    for (const key of bag) {
      let k = key;
      for (const id of Waves.twists) if (WAVE_TWISTS[id].weather) k = WAVE_TWISTS[id].weather(k, plan.length);
      plan.push(k);
    }
  }
  Waves.views.clear();
  return plan;
};

// ---------- the forecast ----------
Object.assign(IsoGame.prototype, {
  // Everything the interface needs about wave w, or null past the last wave. Built once per wave: read it, do not change it.
  //   name, line (hint), idea, theme       groups, champion (herald is its older name), boss
  //   counts { type: n }, total, lives     newTypes: types never seen before in this run
  //   threats: [{ type, name, text, threat, n, isNew }], the most telling first
  //   answers: [{ tower, for: [types], score }], best first     elites: { affix: n }     lanes: [lane numbers used]
  //   weather, weatherKey, season, hpMul, toughness, hpScale, final
  waveDef(w) {
    if (!(w >= 1) || w > TOTAL_WAVES) return null;
    let v = Waves.views.get(w);
    if (v) return v;
    const d = waveAt(w),
      counts = {},
      elites = {},
      lanes = [],
      air = [],
      roads = this.path && this.path.lanes ? this.path.lanes.length : 1;
    let total = 0,
      lives = 0;
    for (const u of expandWave(w)) {
      counts[u.type] = (counts[u.type] || 0) + u.n;
      total += u.n;
      lives += u.n * ((u.elite && u.elite.lives) || ENEMIES[u.type].lives || 1);
      if (u.affix) elites[u.affix] = (elites[u.affix] || 0) + u.n;
      const lane = u.lane % roads;
      if (!lanes.includes(lane)) lanes.push(lane);
      if (ENEMIES[u.type].fly && !air.includes(lane)) air.push(lane); // roads whose gate sends flyers
    }
    const newTypes = Object.keys(counts).filter((type) => firstWaveOf(type) === w);
    const weather = weatherForWave(w),
      weatherKey = Object.keys(WEATHER).find((k) => WEATHER[k] === weather) || 'clear';
    // How much each type matters in this wave: its number by its threat, more when it is new or needs a special answer.
    const weigh = (type) =>
      type === 'boss'
        ? 40
        : counts[type] *
          (type === 'swarm' ? 0.34 : THREAT_COST[type] || 1) *
          (newTypes.includes(type) ? 2 : 1) *
          (['flyer', 'wraith', 'digger', 'sapper', 'herald'].includes(type) ? 1.6 : 1);
    const types = Object.keys(counts).sort((a, b) => weigh(b) - weigh(a));
    const threats = types
      .filter((t) => ENEMY_THREAT[t] || newTypes.includes(t))
      .map((type) => ({
        type,
        n: counts[type],
        isNew: newTypes.includes(type),
        threat: ENEMY_THREAT[type] || '',
        name: type === 'boss' && d.boss ? d.boss.name : ENEMY_NAMES[type] || type,
        text: type === 'boss' && d.boss && BOSSES[d.boss.id] ? BOSSES[d.boss.id].answer : ENEMY_TRAITS[type] || '',
      }));
    const score = {};
    for (const type of types) {
      const list =
        (type === 'boss' && d.boss && BOSSES[d.boss.id] && BOSSES[d.boss.id].towers) || ENEMY_ANSWERS[type] || [];
      list.forEach((tower, i) => {
        if (!TOWERS[tower]) return; // a tower this build does not have
        const s = score[tower] || (score[tower] = { tower, for: [], score: 0 });
        s.for.push(type);
        s.score += Math.min(25, weigh(type)) * (1 - 0.25 * i) * (WEATHER[weatherKey].dmg[TOWERS[tower].type] || 1);
      });
    }
    v = {
      wave: w,
      name: d.name,
      line: d.line,
      idea: d.idea,
      theme: d.theme || null,
      groups: d.groups,
      champion: d.champion,
      herald: d.champion,
      boss: d.boss,
      weather,
      weatherKey,
      season: seasonFor(w, this.seasonBase || 0),
      hpMul: hpMul(w),
      toughness: d.hp || 1,
      hpScale: hpMul(w) * (d.hp || 1) * this.foeMods.hp * this.roadHp,
      counts,
      total,
      lives,
      newTypes,
      threats,
      elites,
      lanes,
      air,
      answers: Object.values(score)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3),
      final: w === TOTAL_WAVES,
    };
    Waves.views.set(w, v);
    return v;
  },

  // The wave the player will start next (for the forecast chip and the wave ribbon), or null after the last.
  nextWaveDef() {
    return this.waveDef(this.wave + 1);
  },
});
setupRun();
