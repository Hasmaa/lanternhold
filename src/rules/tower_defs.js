// Towers: base stats, upgrade trees, costs, fusion pairs, and how a tower's fighting stats are worked out.
// Split out of src/scene/iso.js; loaded right after it. Classic script: these names are shared globals.
'use strict';

// ---------- towers ----------
// base: starting stats. Upgrade nodes (TREES) modify them. What sets the towers apart is the role: archer single target,
// cannon splash, frost control, fire stacking burns, lightning chains, thorn poison and roots, beacon helps its neighbours.
const TOWERS = {
  archer: {
    key: 'archer',
    name: 'Archer',
    cost: 50,
    type: 'phys',
    color: 0xd8f0b0,
    base: { damage: 10, range: 3.2, cooldown: 560 },
  },
  cannon: {
    key: 'cannon',
    name: 'Cannon',
    cost: 100,
    type: 'phys',
    color: 0xffb347,
    base: { damage: 34, range: 2.8, cooldown: 1250, splash: 1.0, splashPct: 0.6 },
  },
  frost: {
    key: 'frost',
    name: 'Frost',
    cost: 60,
    type: 'ice',
    color: 0x9fe3ff,
    base: { damage: 9, range: 2.7, cooldown: 760, slow: 0.4, slowDur: 2000 },
  },
  fire: {
    key: 'fire',
    name: 'Fire',
    cost: 75,
    type: 'fire',
    color: 0xff7a3d,
    base: { damage: 7, range: 2.6, cooldown: 650, burnDps: 7, burnDur: 2500 },
  },
  lightning: {
    key: 'lightning',
    name: 'Lightning',
    cost: 90,
    type: 'lightning',
    color: 0xfff06b,
    base: { damage: 15, range: 2.9, cooldown: 1000, chain: 2 },
  },
  thorn: {
    key: 'thorn',
    name: 'Thorn',
    cost: 85,
    type: 'nature',
    color: 0x8fd06a,
    base: {
      damage: 6,
      range: 2.5,
      cooldown: 850,
      poison: 1,
      poisonDps: 3.5,
      poisonDur: 5000,
      rootEvery: 5,
      rootMs: 800,
    },
  },
  beacon: {
    key: 'beacon',
    name: 'Beacon',
    cost: 120,
    type: 'light',
    color: 0xffe2a0,
    base: { damage: 5, range: 2.3, cooldown: 1500, lift: 0.12 },
  },
};
const TOWER_ORDER = ['archer', 'cannon', 'frost', 'fire', 'lightning', 'thorn', 'beacon'];

// What things cost this run, as shares of the listed price. Boons and perks lower them; initRules resets them.
// TOWERS[k].cost is always the price to pay now; baseCost is the listed one.
globalThis.COSTS = { crowd: 1, tower: 1, node: 1, mastery: 1, merge: 1, repair: 1 };
// Every tower past the first CROWD_FREE makes the next one dearer, so a long run grows by better towers, not by more.
const CROWD_FREE = 16,
  CROWD_STEP = 0.1;
function crowdCost(n) {
  return 1 + CROWD_STEP * Math.max(0, n - CROWD_FREE);
}
function resetCosts() {
  COSTS.crowd = COSTS.tower = COSTS.node = COSTS.mastery = COSTS.merge = COSTS.repair = 1;
}
for (const k of TOWER_ORDER) {
  const def = TOWERS[k];
  def.baseCost = def.cost;
  Object.defineProperty(def, 'cost', {
    enumerable: true,
    get() {
      return Voyage.spare(this.key) ? 0 : Math.round(this.baseCost * COSTS.tower * COSTS.crowd); // on board already
    },
  });
}

// Upgrade tree. Every tower: R (shared), then one of three branches, A, B or C (tiers 2 and 3), then that branch's
// mastery (tier 4). At most four nodes. Each branch is a different way to use the tower:
//   archer     A sniper that finishes the wounded   B volleys, then a rain        C marks foes for everyone else
//   cannon     A heavy shells that crack armour     B wide blasts that skip on    C lays mines on the road
//   frost      A freezes one foe at a time          B chills whole packs          C ices the road and pushes foes back
//   fire       A burns that grow and spread         B hard hits, then a breath    C heats up while it keeps firing
//   lightning  A arcs through crowds                B stuns, then a sky bolt      C live wires strung between towers
//   thorn      A poison that stacks and bursts      B roots, then a hedge         C sprouts little helpers from the fallen
//   beacon     A neighbours fire faster             B earns gold                  C a lighthouse beam that sears
const NODE_IDS = ['R', 'A2', 'A3', 'A4', 'B2', 'B3', 'B4', 'C2', 'C3', 'C4'];
const NODE_PARENT = { R: null, A2: 'R', A3: 'A2', A4: 'A3', B2: 'R', B3: 'B2', B4: 'B3', C2: 'R', C3: 'C2', C4: 'C3' };
const NODE_TIER = { R: 1, A2: 2, A3: 3, A4: 4, B2: 2, B3: 3, B4: 4, C2: 2, C3: 3, C4: 4 };
const TIER_COST = [0.6, 0.9, 1.2, 2.6];
const MAX_NODES = 4;
const TREES = {
  archer: {
    R: { name: 'Bodkin Points', text: '+25% damage, +0.2 range', mods: { damageMul: 1.25, rangeAdd: 0.2 } },
    A2: {
      name: 'Marksman',
      text: '+0.6 range, 25% crit x2.5',
      mods: { rangeAdd: 0.6, crit: { chance: 0.25, mult: 2.5 } },
    },
    A3: {
      name: 'Deadeye',
      text: '+50% damage, 35% crit x3',
      mods: { damageMul: 1.5, crit: { chance: 0.35, mult: 3 } },
    },
    A4: { name: 'Last Word', text: 'kills foes below 20% health', mods: { damageMul: 1.9, exec: 0.2 } },
    B2: {
      name: 'Volley',
      text: 'two arrows, fires 10% faster',
      mods: { multishot: 2, multiDmg: 0.9, cooldownMul: 0.9 },
    },
    B3: {
      name: 'Arrowstorm',
      text: 'three arrows, +40% damage',
      mods: { multishot: 3, multiDmg: 0.95, damageMul: 1.4 },
    },
    B4: {
      name: 'Black Sky',
      text: 'every 4th volley hits an area',
      mods: { rain: { every: 4, ms: 2000, r: 1.3, mul: 2 } },
    },
    C2: {
      name: 'Red Feather',
      text: 'marked foes: +20% damage taken',
      mods: { mark: { mul: 1.2, ms: 3000 }, rangeAdd: 0.3 },
    },
    C3: {
      name: 'Long Memory',
      text: 'now +30%, moves on if foe dies',
      mods: { damageMul: 1.4, mark: { mul: 1.3, ms: 4500 }, markLeap: true },
    },
    C4: { name: 'The Hunt', text: 'shoots when others hit its mark', mods: { hunt: 200, damageMul: 1.8 } },
  },
  cannon: {
    R: { name: 'Packed Powder', text: '+25% damage, wider blast', mods: { damageMul: 1.25, splashAdd: 0.15 } },
    A2: {
      name: 'Heavy Shot',
      text: '+35% damage, weakens armour',
      mods: { damageMul: 1.35, splashMul: 1.1, crack: 0.1 },
    },
    A3: { name: 'Siege Mortar', text: '+40% damage, +0.6 range', mods: { damageMul: 1.4, rangeAdd: 0.6 } },
    A4: {
      name: 'Earthshaker',
      text: 'every 3rd shell stuns foes',
      mods: { quake: { every: 3, ms: 900 }, damageMul: 1.25 },
    },
    B2: { name: 'Cluster', text: 'wider blast, fires 15% faster', mods: { splashAdd: 0.4, cooldownMul: 0.85 } },
    B3: {
      name: 'Carpet',
      text: 'foes at the edge take 90%',
      mods: { splashAdd: 0.25, splashPct: 0.9, damageMul: 1.3 },
    },
    B4: { name: 'Skipping Shell', text: 'shells bounce two more times', mods: { bounce: 2, bounceMul: 0.75 } },
    C2: {
      name: 'Powder Keg',
      text: 'lays mines, up to 3 at a time',
      mods: { mine: { every: 4600, max: 3, mul: 1.8, r: 0.95 } },
    },
    C3: {
      name: 'Minefield',
      text: 'up to 6 mines, laid faster',
      mods: { mine: { every: 3000, max: 6, mul: 2.1, r: 1.05 } },
    },
    C4: {
      name: 'Chain Fuse',
      text: 'mines set off nearby mines',
      mods: { mine: { every: 1400, max: 10, mul: 3, r: 1.2, chain: 2 } },
    },
  },
  frost: {
    R: { name: 'Chill', text: '+25% damage, stronger slow', mods: { damageMul: 1.25, slowAdd: 0.05 } },
    A2: {
      name: 'Deep Freeze',
      text: 'stronger slow, +50% damage',
      mods: { slowAdd: 0.15, slowDurAdd: 1000, damageMul: 1.5 },
    },
    A3: {
      name: 'Glacier',
      text: 'every 3rd shot freezes a foe',
      mods: { freezeEvery: 3, freezeMs: 1200, damageMul: 1.5 },
    },
    A4: {
      name: 'Heart of Winter',
      text: 'frozen foes explode on death',
      mods: { freezeEvery: 3, freezeMs: 1300, iceBurst: { pct: 0.3, r: 1.4, ms: 800 }, damageMul: 1.8 },
    },
    B2: { name: 'Blizzard', text: '+0.8 range, slows nearby foes', mods: { rangeAdd: 0.8, aoeSlow: 1.0 } },
    B3: { name: 'Shatterfrost', text: 'next arrow or shell does x1.6', mods: { shatter: true, damageMul: 1.3 } },
    B4: { name: 'Whiteout', text: 'slows and hurts all in range', mods: { whiteout: { mul: 0.6, slow: 0.5 } } },
    C2: { name: 'Black Ice', text: 'shots leave ice that slows', mods: { ice: { ms: 3000, r: 0.7, slow: 0.45 } } },
    C3: {
      name: 'Slick',
      text: 'its ice pushes foes back a bit',
      mods: { ice: { ms: 3600, r: 0.8, slow: 0.5, slip: 0.55 }, damageMul: 1.2 },
    },
    C4: {
      name: 'Avalanche',
      text: 'an avalanche pushes foes back',
      mods: { avalanche: { every: 14000, push: 0.5, mul: 4 } },
    },
  },
  fire: {
    R: { name: 'Kindle', text: '+40% burn damage', mods: { burnDpsMul: 1.4 } },
    A2: { name: 'Inferno', text: '+50% burn, spreads on death', mods: { burnDpsMul: 1.5, spreadBurn: true } },
    A3: { name: 'Hellfire', text: '+40% burn damage, lasts longer', mods: { burnDpsMul: 1.4, burnDurAdd: 1500 } },
    A4: { name: 'Undying Flame', text: 'burns get stronger over time', mods: { burnRamp: 0.5, burnDpsMul: 1.6 } },
    B2: { name: 'Ember', text: 'fires 30% faster', mods: { cooldownMul: 0.7 } },
    B3: { name: 'Brand', text: 'x2.2 hit damage, +0.5 range', mods: { rangeAdd: 0.5, damageMul: 2.2 } },
    B4: {
      name: 'Dragon Breath',
      text: 'flames hit everyone in front',
      mods: { breath: { pct: 0.8, cos: 0.82 }, damageMul: 1.2 },
    },
    C2: { name: 'Stoke', text: 'speeds up while it is firing', mods: { stoke: { max: 10, per: 0.06 } } },
    C3: { name: 'White Heat', text: 'at full heat, shots explode', mods: { hotSplash: 0.85, damageMul: 1.25 } },
    C4: {
      name: 'Phoenix',
      text: 'full heat sends out a firebird',
      mods: { phoenix: { every: 8000, mul: 7 }, damageMul: 1.15 },
    },
  },
  lightning: {
    R: { name: 'Charge', text: '+20% damage, jumps further', mods: { damageMul: 1.2, chainRangeAdd: 0.3 } },
    A2: { name: 'Forked', text: 'jumps to 2 more foes', mods: { chainAdd: 2 } },
    A3: {
      name: 'Tempest',
      text: '2 more jumps, +40% damage',
      mods: { chainAdd: 2, chainFalloff: 0.88, damageMul: 1.4 },
    },
    A4: {
      name: 'Endless Arc',
      text: 'can hit the same foe again',
      mods: { chainAdd: 3, chainBack: true, damageMul: 1.7 },
    },
    B2: {
      name: 'Conductor',
      text: '20% chance to stun, +25% damage',
      mods: { stun: { chance: 0.2, ms: 600 }, damageMul: 1.25 },
    },
    B3: {
      name: 'Thunderlord',
      text: '30% chance to stun, +30% damage',
      mods: { stun: { chance: 0.3, ms: 800 }, damageMul: 1.3 },
    },
    B4: {
      name: 'Skybreaker',
      text: 'every 5th shot is a huge bolt',
      mods: { sky: { every: 5, mul: 4, r: 0.8, ms: 900 }, damageMul: 1.2 },
    },
    C2: { name: 'Live Wire', text: 'strings a wire that burns foes', mods: { wire: { n: 1, dps: 18 } } },
    C3: { name: 'Power Line', text: '2 wires, linked towers speed up', mods: { wire: { n: 2, dps: 28, rate: 0.12 } } },
    C4: {
      name: 'Storm Grid',
      text: '4 wires that also stun foes',
      mods: { wire: { n: 4, dps: 64, rate: 0.18, stun: 500 }, damageMul: 1.4 },
    },
  },
  thorn: {
    R: { name: 'Rich Soil', text: '+30% poison, +0.2 range', mods: { poisonDpsMul: 1.3, rangeAdd: 0.2 } },
    A2: { name: 'Nettle Sap', text: 'each hit adds 2 poison', mods: { poison: 2 } },
    A3: { name: 'Blight', text: 'poisoned foes take more damage', mods: { blight: 0.03, poisonDpsMul: 1.5 } },
    A4: {
      name: 'Nightshade',
      text: 'foes full of poison explode',
      mods: { burstPoison: { mul: 0.5, r: 1.2 }, poison: 3, poisonDpsMul: 1.5 },
    },
    B2: { name: 'Grasping Vines', text: 'every 3rd hit holds a foe', mods: { rootEvery: 3, rootMs: 1200 } },
    B3: {
      name: 'Briar Patch',
      text: 'also holds foes next to it',
      mods: { rootR: 1.1, damageMul: 2.5, poisonDpsMul: 1.3 },
    },
    B4: {
      name: 'Old Hedge',
      text: 'grows a hedge across the road',
      mods: { hedge: { every: 9000, hold: 14000 }, damageMul: 1.6, poisonDpsMul: 1.3 },
    },
    C2: {
      name: 'Seedlings',
      text: 'dead foes leave biting plants',
      mods: { sprout: { max: 4, ms: 9000, mul: 0.7, cd: 750, r: 1.5 } },
    },
    C3: {
      name: 'Overgrowth',
      text: 'more plants, and they poison',
      mods: { sprout: { max: 7, ms: 12000, mul: 0.9, cd: 700, r: 1.6, poison: 1 } },
    },
    C4: {
      name: 'Old Grove',
      text: 'plants last longer, hold foes',
      mods: { sprout: { max: 10, ms: 40000, mul: 1.2, cd: 600, r: 1.8, poison: 1, root: 6 }, damageMul: 1.2 },
    },
  },
  beacon: {
    R: { name: 'Bright Wick', text: 'towers nearby: +18% damage', mods: { lift: 0.18, rangeAdd: 0.2 } },
    A2: { name: 'Quick Flame', text: 'towers nearby fire 12% faster', mods: { liftRate: 0.12 } },
    A3: { name: 'Far Sight', text: 'now 18% faster, +0.4 range', mods: { liftRate: 0.18, liftRange: 0.4 } },
    A4: { name: 'Answering Bell', text: 'every 4th shot nearby repeats', mods: { liftEcho: 4 } },
    B2: { name: 'Toll Lamp', text: '+75% gold from nearby kills', mods: { toll: 0.75 } },
    B3: { name: 'Night Market', text: '+36 gold after every wave', mods: { market: 36 } },
    B4: {
      name: 'Golden Hour',
      text: '+12% of gold per wave, max 120',
      mods: { interest: { pct: 0.12, max: 120 }, lift: 0.24 },
    },
    C2: { name: 'Lighthouse', text: 'a turning beam burns foes', mods: { beam: { dps: 34, len: 3.2, spin: 1.9 } } },
    C3: {
      name: 'Glare',
      text: 'stronger beam that also slows',
      mods: { beam: { dps: 58, len: 3.6, spin: 2.2, slow: 0.35 } },
    },
    C4: {
      name: 'Sunlance',
      text: 'beam follows one foe until dead',
      mods: { beam: { dps: 36, len: 3.8, spin: 2.2, slow: 0.35, lock: true, ramp: 0.35, max: 1.6 } },
    },
  },
};

// Applies a mods table: keys ending in Mul multiply, Add add, anything else sets the stat (names in WHOLE are never split).
const WHOLE = { bounceMul: true };
function applyMods(s, mods) {
  for (const k in mods) {
    const v = mods[k];
    if (WHOLE[k]) s[k] = v;
    else if (k.endsWith('Mul')) s[k.slice(0, -3)] *= v;
    else if (k.endsWith('Add')) s[k.slice(0, -3)] += v;
    else s[k] = v;
  }
  return s;
}
function computeStats(def, nodes) {
  const s = {
    damage: 0,
    range: 0,
    cooldown: 0,
    splash: 0,
    splashPct: 0.5,
    chain: 0,
    chainFalloff: 0.75,
    chainRange: 2.2,
    burnDps: 0,
    burnDur: 0,
    slow: 0,
    slowDur: 0,
    aoeSlow: 0,
    multishot: 1,
    multiDmg: 1,
    crit: null,
    shatter: false,
    stun: null,
    spreadBurn: false,
    freezeEvery: 0,
    freezeMs: 0,
    pierce: 0,
    aura2: null,
    special: null,
    pool: null,
    steam: null,
    plasma: null,
    air: false,
    // archer: finishing blow, arrow rain, marks. cannon: armour cracking, quakes, skipping shells, mines.
    exec: 0,
    rain: null,
    mark: null,
    markLeap: false,
    hunt: 0,
    crack: 0,
    quake: null,
    bounce: 0,
    bounceMul: 0,
    lastBounce: 0,
    mine: null,
    // frost: bursts, whiteout, road ice, avalanche. fire: growing burns, breath, heat, phoenix. lightning: returning arcs, sky bolts, wires.
    iceBurst: null,
    whiteout: null,
    ice: null,
    avalanche: null,
    burnRamp: 0,
    breath: null,
    stoke: null,
    hotSplash: 0,
    phoenix: null,
    chainBack: false,
    sky: null,
    wire: null,
    // thorn: poison stacks, roots, blight, hedge, sprouts. beacon: what it lends its neighbours, gold, the beam.
    poison: 0,
    poisonDps: 0,
    poisonDur: 0,
    rootEvery: 0,
    rootMs: 0,
    rootR: 0,
    blight: 0,
    burstPoison: null,
    hedge: null,
    sprout: null,
    lift: 0,
    liftRate: 0,
    liftRange: 0,
    liftEcho: 0,
    toll: 0,
    market: 0,
    interest: null,
    beam: null,
    reach: 0,
  };
  Object.assign(s, def.base);
  for (const id of nodes) applyMods(s, TREES[def.key][id].mods);
  return s;
}

// Veterancy: t.rank 0 to 3 grows with a tower's kills (and half of each kill it helped with, t.xp).
const RANKS = [
  { name: 'Fresh', xp: 0, dmg: 0, range: 0 },
  { name: 'Seasoned', xp: 12, dmg: 0.04, range: 0 },
  { name: 'Veteran', xp: 40, dmg: 0.08, range: 0.1 },
  { name: 'Old Guard', xp: 100, dmg: 0.12, range: 0.2 },
];

// The stats a tower fights with: its tree, its fusion (t.fused), its rank, the run's boons (when `game` is given), what
// the beacons around it lend (t.buffs), then the weather. t may be a plain { def, nodes, fused } for previews.
function effectiveStats(t, weather, game) {
  const s = computeStats(t.def, t.nodes);
  if (t.fused) applyFusion(s, t.fused, t.def);
  const rk = t.rank ? RANKS[t.rank] : null,
    boost = game && game.mods ? game.mods.rankMul : 1;
  if (rk) {
    s.damage *= 1 + rk.dmg * boost;
    s.range += rk.range * boost;
  }
  if (game && game.boonStats) game.boonStats(s, t);
  const b = t.buffs;
  if (b) {
    s.damage *= 1 + b.dmg;
    s.burnDps *= 1 + b.dmg;
    s.poisonDps *= 1 + b.dmg;
    s.cooldown /= 1 + b.rate;
    s.range += b.range;
  }
  if (game && game.ruinStats) game.ruinStats(s, t);
  if (game && game.groundStats) game.groundStats(s, t);
  s.reach = s.range; // a beacon's light: the weather does not shorten it
  const dm = weather.dmg[t.def.type];
  if (dm) s.damage *= dm;
  s.range *= weather.rangeMul;
  s.cooldown *= weather.cooldownMul;
  if (s.slowDur) s.slowDur *= weather.slowDurMul;
  return s;
}
function nodeCost(def, id) {
  const tier = NODE_TIER[id];
  return Math.round((def.baseCost ?? def.cost) * TIER_COST[tier - 1] * COSTS.node * (tier === 4 ? COSTS.mastery : 1));
}
// The branch a tower has taken: 'A', 'B', 'C' or null.
function branchOf(t) {
  for (const n of t.nodes) if (n !== 'R') return n[0];
  return null;
}
function availableNodes(t) {
  if (t.nodes.length >= MAX_NODES) return [];
  const branch = branchOf(t);
  return NODE_IDS.filter((id) => {
    if (t.nodes.includes(id)) return false;
    if (NODE_PARENT[id] !== null && !t.nodes.includes(NODE_PARENT[id])) return false;
    return id === 'R' || branch === null || id[0] === branch;
  });
}

// ---------- elemental fusion ----------
// Two orthogonally adjacent towers of different types, both with their R upgrade, can fuse for MERGE_COST.
// The primary (the tower selected first) keeps its type, look and tree, gains half the secondary's damage and
// leaves the secondary's elemental aura on every hit, so it sets up reactions. Every pair also has its own mechanic
// (special), which works whichever of the two is the primary. A beacon cannot fuse.
const MERGE_COST = 90;
const AURA_OF = { fire: 'fire', ice: 'ice', lightning: 'shock', nature: 'poison', light: 'light' };
const MERGE_DEFS = {
  'archer+cannon': { name: 'Siege Bow', special: 'pierce', text: 'Shots go through 2 more foes, +0.6 range' },
  'archer+frost': { name: 'Frost Bow', special: 'splinter', text: 'Arrows burst into three ice shards' },
  'archer+fire': { name: 'Fire Arrow', special: 'kindled', text: 'Always crits on burning foes' },
  'archer+lightning': { name: 'Spark Bow', special: 'static', text: 'Every 5th shot calls down a bolt' },
  'archer+thorn': { name: 'Briar Bow', special: 'pin', text: 'More range, hits flyers, 3rd shot holds' },
  'cannon+frost': { name: 'Shatter Shell', special: 'frostbomb', text: 'Explosions freeze foes for a moment' },
  'cannon+fire': { name: 'Firebomb', special: 'pool', text: 'Explosions leave fire on the road for 2 s' },
  'cannon+lightning': { name: 'Thunder Mortar', special: 'sparks', text: 'Each explosion throws sparks at 3 foes' },
  'cannon+thorn': { name: 'Seed Mortar', special: 'seeds', text: 'Explosions plant briars that hold foes' },
  'fire+frost': { name: 'Steam Vent', special: 'steam', text: 'A cone of steam that burns and slows 35%' },
  'frost+lightning': { name: 'Storm Conduit', special: 'conduct', text: 'Hits also hurt every chilled foe nearby' },
  'frost+thorn': { name: 'Winterbloom', special: 'numb', text: 'Three doses of poison freeze a foe' },
  'fire+lightning': { name: 'Plasma Coil', special: 'plasma', text: 'Every foe the lightning hits catches fire' },
  'fire+thorn': { name: 'Ember Briar', special: 'scatter', text: 'Dying foes pass on their fire and poison' },
  'lightning+thorn': { name: 'Thunder Vine', special: 'quicken', text: 'Each hit adds 1 s of poison damage' },
};
function mergeDef(a, b) {
  return MERGE_DEFS[[a, b].sort().join('+')] || null;
}
function mergeName(a, b) {
  const d = mergeDef(a, b);
  return d ? d.name : a + ' ' + b;
}
// Adds a fusion to the primary's computed stats. f = t.fused: { with, name, elem, aura, addDmg, special }.
// A fire partner lights a small burn, a frost partner a light chill and a thorn partner one poison stack, on towers that
// have none of their own. A fusion with a cannon gives a tower without a blast a small one.
function applyFusion(s, f, def) {
  s.damage += f.addDmg || 0;
  s.aura2 = f.aura || null;
  s.special = f.special || null;
  if (f.elem === 'fire' && !s.burnDps) {
    s.burnDps = 4;
    s.burnDur = 2000;
  }
  if (f.elem === 'ice' && !s.slow) {
    s.slow = 0.2;
    s.slowDur = 1200;
  }
  if (f.elem === 'nature' && !s.poison) {
    s.poison = 1;
    s.poisonDps = 3.5;
    s.poisonDur = 4000;
  }
  switch (f.special) {
    case 'pin':
      s.air = true;
      s.range += 0.5;
      break; // the arrows carry the thorns up to flyers
    case 'pierce':
      s.pierce = 2;
      s.range += 0.6;
      break;
    case 'pool':
      s.pool = { dps: 8, ms: 2000 };
      blast(s, 0.6, 0.4);
      break;
    case 'steam':
      s.steam = { reach: 0.9, slow: 0.35, dps: 18 };
      break;
    case 'plasma':
      s.plasma = { dps: 7, ms: 2500 };
      if (!s.chain) {
        s.chain = 1;
        s.chainFalloff = 0.6;
      }
      break;
    case 'frostbomb':
      blast(s, 0.6, 0.4);
      break;
    case 'seeds':
      blast(s, 0.55, 0.35);
      break;
    case 'quicken':
      if (!s.chain) {
        s.chain = 1;
        s.chainFalloff = 0.7;
      }
      break;
    case 'sparks':
      if (s.chain) blast(s, 0.7, 0.5);
      else {
        s.chain = 3;
        s.chainFalloff = 0.5;
      }
      break;
  }
  return s;
}
function blast(s, r, pct) {
  if (!s.splash) {
    s.splash = r;
    s.splashPct = pct;
  }
}

// ---------- entries for the shared tables of src/scene/iso.js ----------
// Labels, sounds and side panel boxes for the new ids, wherever their owners have not set them.
{
  const fill = (o, more) => {
    for (const k in more) if (o[k] === undefined) o[k] = more[k];
  };
  fill(TOWER_ROLE, { thorn: 'Poison', beacon: 'Helps' });
  fill(SHOT_SFX, { thorn: 'shot', beacon: 'zap' });
  fill(BRANCH_FILL, { C: 0x5a3f6e });
  fill(SIDE_BOX, {
    A4: { ...SIDE_BOX.A3, dx: -4000 },
    B4: { ...SIDE_BOX.B3, dx: -4000 },
    C2: { ...SIDE_BOX.A2, dx: -4000 },
    C3: { ...SIDE_BOX.A3, dx: -4000 },
    C4: { ...SIDE_BOX.A3, dx: -4000 },
  });
}
