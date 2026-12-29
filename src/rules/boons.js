// Boons: after waves 3, 6 and 9 (in endless also 12, then after every boss) the lantern offers three cards, and one of them stays for
// the run. They open ways to play rather than add numbers: each names what it changes in this.mods, or hooks in.
//
// Boon: { id, name, text, icon, rarity: 'common' | 'rare' | 'fabled', tags: [theme, ...], apply(game, quiet), hooks,
//         need(game), again }
//   apply   runs once when it is taken; quiet is true when a saved run is being restored (no gifts then)
//   hooks   { stats(s, t, game), kill(game, p), clear(game, p), wave(game, p), leak(game, p) }, all optional
//   need    false hides it from the offer (nothing to work on, or already as good as it gets)
//   again   it may be taken more than once (need sets how often)
// game.boons      the ones taken         game.choosing  the open offer (the game holds still), or null
// offerBoons()    draws three, opens the offer (td:boonOffer { boons }) and returns them. Seeded.
// takeBoon(id)    takes one, closes the offer, td:boon { boon }       rerollBoons()  draws again, if a perk allows it
// The boon picker sets game.boonUI = true. Without it, or while the demo plays, the game picks one by itself.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// What boons change, at its starting value. Read by rules.js, firing.js, fields.js and abilities.js.
function freshMods() {
  return {
    rankMul: 1,
    xpMul: 1,
    fuseShare: 0.5, // veterans, fusions
    slowDur: 1,
    rootDur: 1,
    dotDur: 1,
    burnStacks: 3,
    poisonCap: 10, // status effects
    emberWind: false,
    coldIron: 0,
    midwinter: 0,
    reactBurst: 0,
    lastStand: 0,
    abilityCd: 1,
    meteors: 1,
    novaFreeze: 0,
    bloomPoison: 0,
    dawnLong: 1,
  };
}
const RARITY_WEIGHT = { common: 60, rare: 30, fabled: 6 };

const boonHas =
  (...keys) =>
  (g) =>
    g.towers.some((t) => keys.includes(t.key) || (t.fused && keys.includes(t.fused.with)));
const boonCount = (g, keys) => g.towers.filter((t) => keys.includes(t.key)).length;
// By place, not by identity: a preview asks about a copy of a tower, which must not count the tower itself as company.
const same = (a, b) => a === b || (a.c === b.c && a.r === b.r);
const beside = (a, b) => !same(a, b) && Math.abs(a.c - b.c) <= 1 && Math.abs(a.r - b.r) <= 1;

globalThis.BOONS = [
  // ---------- steel ----------
  {
    id: 'extraQuiver',
    name: 'Extra Quiver',
    text: 'Archer towers shoot one extra arrow every time.',
    icon: 'arrow',
    rarity: 'rare',
    tags: ['steel'],
    need: boonHas('archer'),
    hooks: {
      stats(s, t) {
        if (t.key === 'archer') {
          const n = s.multishot;
          s.multiDmg = n > 1 ? (s.multiDmg * (n - 1) + 1) / n : 1;
          s.multishot = n + 1;
        }
      },
    },
  },
  {
    id: 'ironRain',
    name: 'Iron Rain',
    text: 'All explosions are 25% wider.',
    icon: 'bomb',
    rarity: 'common',
    tags: ['steel'],
    need: (g) => boonHas('cannon')(g) || g.towers.some((t) => t.eff.hotSplash),
    hooks: {
      stats(s) {
        if (s.splash) s.splash *= 1.25;
        if (s.hotSplash) s.hotSplash *= 1.25;
        if (s.mine) s.mine = Object.assign({}, s.mine, { r: s.mine.r * 1.25 });
      },
    },
  },
  {
    id: 'coldIron',
    name: 'Cold Iron',
    text: 'Arrows and shells do 25% more damage to chilled foes.',
    icon: 'swords',
    rarity: 'rare',
    tags: ['steel', 'frost'],
    need: (g) => boonHas('archer', 'cannon')(g) && boonHas('frost')(g),
    apply(g) {
      g.mods.coldIron = 0.25;
    },
  },
  // ---------- frost ----------
  {
    id: 'deepWinter',
    name: 'Deep Winter',
    text: 'Chilled foes stay slow twice as long, and walk even slower.',
    icon: 'frost',
    rarity: 'common',
    tags: ['frost'],
    need: boonHas('frost'),
    apply(g) {
      g.mods.slowDur *= 2;
    },
    hooks: {
      stats(s) {
        s.slow *= 1.07;
      },
    },
  },
  {
    id: 'midwinter',
    name: 'Midwinter',
    text: 'Frozen or held foes take 60% more damage, chilled ones 20%.',
    icon: 'frost',
    rarity: 'fabled',
    tags: ['frost', 'nature'],
    need: boonHas('frost', 'thorn', 'lightning'),
    apply(g) {
      g.mods.midwinter = 0.6;
    },
  },
  // ---------- fire ----------
  {
    id: 'dryTinder',
    name: 'Dry Tinder',
    text: 'A foe can have 5 burns instead of 3, and burns do 30% more.',
    icon: 'flame',
    rarity: 'rare',
    tags: ['fire'],
    need: (g) => boonCount(g, ['fire']) >= 2,
    apply(g) {
      g.mods.burnStacks = 5;
    },
    hooks: {
      stats(s) {
        s.burnDps *= 1.3;
      },
    },
  },
  {
    id: 'emberWind',
    name: 'Ember Wind',
    text: 'Burns do 25% more, and spread when a burning foe dies.',
    icon: 'flame',
    rarity: 'common',
    tags: ['fire'],
    need: boonHas('fire'),
    apply(g) {
      g.mods.emberWind = true;
    },
    hooks: {
      stats(s) {
        s.burnDps *= 1.25;
      },
    },
  },
  {
    id: 'everburning',
    name: 'Everburning',
    text: 'Burns and poison last three times as long.',
    icon: 'flame',
    rarity: 'fabled',
    tags: ['fire', 'nature'],
    need: boonHas('fire', 'thorn'),
    apply(g) {
      g.mods.dotDur *= 3;
    },
  },
  // ---------- storm ----------
  {
    id: 'stormglass',
    name: 'Stormglass',
    text: 'Lightning jumps to two more foes, and jumps further.',
    icon: 'bolt',
    rarity: 'common',
    tags: ['storm'],
    need: boonHas('lightning'),
    hooks: {
      stats(s) {
        if (s.chain) {
          s.chain += 2;
          s.chainRange += 0.5;
        }
      },
    },
  },
  {
    id: 'copperVeins',
    name: 'Copper Veins',
    text: 'Lightning towers do +15% for each one beside them (max 45%).',
    icon: 'bolt',
    rarity: 'rare',
    tags: ['storm', 'place'],
    need: (g) => boonCount(g, ['lightning']) >= 2,
    hooks: {
      stats(s, t, g) {
        if (t.key === 'lightning') {
          let n = 0;
          for (const o of g.towers) if (o.key === 'lightning' && beside(o, t)) n++;
          s.damage *= 1 + 0.15 * Math.min(3, n);
        }
      },
    },
  },
  {
    id: 'stormCrown',
    name: 'Storm Crown',
    text: 'Every 10th kill drops a lightning bolt on the strongest foe.',
    icon: 'crown',
    rarity: 'fabled',
    tags: ['storm'],
    hooks: {
      kill(g) {
        g.crownN = (g.crownN || 0) + 1;
        if (g.crownN % 10 === 0) g.skyBolt(null, g.strongestNear(null, 0), 80 + 30 * g.wave, 0.9, 500);
      },
    },
  },
  // ---------- nature ----------
  {
    id: 'oldGrowth',
    name: 'Old Growth',
    text: 'Poison can build up to 20 on a foe instead of 10.',
    icon: 'poison',
    rarity: 'rare',
    tags: ['nature'],
    need: boonHas('thorn'),
    apply(g) {
      g.mods.poisonCap = 20;
    },
  },
  {
    id: 'deepRoots',
    name: 'Deep Roots',
    text: 'Thorn towers and Verdant Snare hold foes twice as long.',
    icon: 'thorn',
    rarity: 'common',
    tags: ['nature'],
    need: (g) => boonHas('thorn')(g) || g.hasAbility('bloom'),
    apply(g) {
      g.mods.rootDur *= 2;
    },
  },
  {
    id: 'sporeCloud',
    name: 'Spore Cloud',
    text: 'A poisoned foe that dies poisons the ones next to it.',
    icon: 'poison',
    rarity: 'rare',
    tags: ['nature'],
    need: boonHas('thorn'),
    hooks: {
      kill(g, { e }) {
        const p = e.poison;
        if (!p || !p.stacks) return;
        for (let i = 0; i < g.enemies.length; i++) {
          const o = g.enemies[i];
          if (o !== e && g.onRoad(o) && (o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) <= 1.7)
            g.applyPoison(o, Math.ceil(p.stacks * 0.4), p.dps, 4000, p.src);
        }
      },
    },
  },
  // ---------- light ----------
  {
    id: 'longWicks',
    name: 'Long Wicks',
    text: 'Beacons reach 1 tile further and add 6% more damage.',
    icon: 'lantern',
    rarity: 'rare',
    tags: ['light', 'place'],
    need: boonHas('beacon'),
    hooks: {
      stats(s, t) {
        if (t.key === 'beacon') {
          s.range += 1;
          s.lift += 0.06;
          if (s.beam) s.beam = Object.assign({}, s.beam, { len: s.beam.len + 0.5 });
        }
      },
    },
  },
  // ---------- reactions and fusion ----------
  {
    id: 'alchemistsHour',
    name: "Alchemist's Hour",
    text: 'Every reaction also does extra damage to the foe it hits.',
    icon: 'spark',
    rarity: 'rare',
    tags: ['reaction'],
    need: (g) =>
      new Set(g.towers.map((t) => AURA_OF[t.def.type]).filter(Boolean)).size + g.towers.filter((t) => t.fused).length >=
      2,
    apply(g) {
      g.mods.reactBurst = 1;
    },
  },
  {
    id: 'closeBonds',
    name: 'Close Bonds',
    text: 'Fusing two towers is free.',
    icon: 'link',
    rarity: 'common',
    tags: ['fusion'],
    need: (g) => g.towers.filter((t) => t.key !== 'beacon' && !t.fused).length >= 2,
    apply() {
      COSTS.merge = 0;
    },
  },
  {
    id: 'heirloom',
    name: 'Heirloom',
    text: "A fusion keeps all of the second tower's damage, not half.",
    icon: 'gem',
    rarity: 'rare',
    tags: ['fusion'],
    need: (g) => g.towers.length >= 2,
    apply(g) {
      const k = 1 / g.mods.fuseShare;
      g.mods.fuseShare = 1;
      for (const t of g.towers) if (t.fused) t.fused.addDmg *= k;
    },
  },
  {
    id: 'manyHands',
    name: 'Many Hands',
    text: 'Each fused tower gives all others +4% damage, up to 32%.',
    icon: 'gem',
    rarity: 'fabled',
    tags: ['fusion'],
    need: (g) => g.towers.some((t) => t.fused),
    hooks: {
      stats(s, t, g) {
        let n = 0;
        for (const o of g.towers) if (o.fused && !same(o, t)) n++;
        boonLift(s, 1 + 0.04 * Math.min(8, n));
      },
    },
  },
  // ---------- where towers stand ----------
  {
    id: 'goodNeighbours',
    name: 'Good Neighbours',
    text: 'Towers do +5% for each different kind of tower beside them.',
    icon: 'house',
    rarity: 'rare',
    tags: ['place'],
    need: (g) => g.towers.length >= 4 && !g.hasBoon('loneWatch'),
    hooks: {
      stats(s, t, g) {
        let n = 0;
        for (const k of TOWER_ORDER) if (k !== t.key && g.towers.some((o) => o.key === k && beside(o, t))) n++;
        boonLift(s, 1 + 0.05 * n);
      },
    },
  },
  {
    id: 'loneWatch',
    name: 'Lone Watch',
    text: 'Towers with no other tower next to them do 30% more damage.',
    icon: 'eye',
    rarity: 'rare',
    tags: ['place'],
    need: (g) => !g.hasBoon('goodNeighbours') && !g.hasBoon('copperVeins'),
    hooks: {
      stats(s, t, g) {
        if (!g.towers.some((o) => beside(o, t))) boonLift(s, 1.3);
      },
    },
  },
  {
    id: 'fewAndProud',
    name: 'Few and Proud',
    text: 'While you have 8 towers or fewer, they do 25% more damage.',
    icon: 'rank',
    rarity: 'rare',
    tags: ['place'],
    need: (g) => g.towers.length <= 9,
    hooks: {
      stats(s, t, g) {
        if (g.towers.length <= 8) boonLift(s, 1.25);
      },
    },
  },
  {
    id: 'oldGuard',
    name: 'The Old Guard',
    text: 'Towers gain ranks twice as fast, and ranks count double.',
    icon: 'rank',
    rarity: 'rare',
    tags: ['place'],
    need: (g) => g.towers.length > 0,
    apply(g) {
      g.mods.rankMul = 2;
      g.mods.xpMul *= 2;
    },
  },
  // ---------- gold ----------
  {
    id: 'haggler',
    name: 'Haggler',
    text: 'New towers cost 20% less.',
    icon: 'coin',
    rarity: 'common',
    tags: ['gold'],
    apply() {
      COSTS.tower *= 0.8;
    },
  },
  {
    id: 'oldFriends',
    name: 'Old Friends',
    text: 'Masteries, the last upgrades, cost a third less.',
    icon: 'coin',
    rarity: 'rare',
    tags: ['gold'],
    apply() {
      COSTS.mastery *= 0.67;
    },
  },
  {
    id: 'carefulKeeper',
    name: 'Careful Keeper',
    text: 'After each wave you earn 10% of your gold, up to 45.',
    icon: 'coin',
    rarity: 'common',
    tags: ['gold'],
    hooks: {
      clear(g) {
        g.addGold(Math.min(45, Math.round(g.gold * 0.1)));
      },
    },
  },
  {
    id: 'goldenVein',
    name: 'Fair Rent',
    text: 'Each repaired building pays you 9 gold after every wave.',
    icon: 'ruin',
    rarity: 'common',
    tags: ['gold'],
    need: (g) => g.ruins.some((o) => o.level),
    hooks: {
      clear(g) {
        g.addGold(9 * g.ruins.filter((o) => o.level).length);
      },
    },
  },
  {
    id: 'openGate',
    name: 'Stonemasons',
    text: 'Repairing and improving ruins costs half as much.',
    icon: 'ruin',
    rarity: 'common',
    tags: ['gold', 'place'],
    need: (g) => g.ruins.some((o) => o.level < 2),
    apply() {
      COSTS.repair = 0.5;
    },
  },
  // ---------- the keeper's abilities ----------
  {
    id: 'twinStars',
    name: 'Twin Stars',
    text: 'Your meteor is followed by a second one.',
    icon: 'meteor',
    rarity: 'rare',
    tags: ['ability', 'fire'],
    need: (g) => g.hasAbility('meteor'),
    apply(g) {
      g.mods.meteors = 2;
    },
  },
  {
    id: 'longNight',
    name: 'Long Night',
    text: 'Frost Nova also freezes everyone it hits for 1.4 seconds.',
    icon: 'nova',
    rarity: 'common',
    tags: ['ability', 'frost'],
    need: (g) => g.hasAbility('nova'),
    apply(g) {
      g.mods.novaFreeze = 1400;
    },
  },
  {
    id: 'wildGarden',
    name: 'Wild Garden',
    text: 'Verdant Snare also poisons everyone it holds.',
    icon: 'bloom',
    rarity: 'common',
    tags: ['ability', 'nature'],
    need: (g) => g.hasAbility('bloom'),
    apply(g) {
      g.mods.bloomPoison = 6;
    },
  },
  {
    id: 'longMorning',
    name: 'Long Morning',
    text: 'Dawnlight lasts twice as long.',
    icon: 'dawn',
    rarity: 'common',
    tags: ['ability', 'light'],
    need: (g) => g.hasAbility('dawn'),
    apply(g) {
      g.mods.dawnLong = 2;
    },
  },
  {
    id: 'quickHands',
    name: 'Quick Hands',
    text: 'Abilities take 30% less time to recharge.',
    icon: 'hourglass',
    rarity: 'rare',
    tags: ['ability'],
    apply(g) {
      g.mods.abilityCd *= 0.7;
      for (const k of ABILITY_KINDS) g[k + 'Cd'] *= 0.7;
    },
  },
  {
    id: 'firstLight',
    name: 'First Light',
    text: 'Every wave starts with 10 seconds of Dawnlight.',
    icon: 'dawn',
    rarity: 'fabled',
    tags: ['ability', 'light'],
    hooks: {
      wave(g) {
        g.shineDawn(10000);
      },
    },
  },
  // ---------- risk and reward ----------
  {
    id: 'glassLantern',
    name: 'Glass Lantern',
    text: 'Towers do 25% more damage, but every leak costs double.',
    icon: 'lantern',
    rarity: 'rare',
    tags: ['risk'],
    need: (g) => g.lives >= 6,
    hooks: {
      stats(s) {
        boonLift(s, 1.25);
      },
      leak(g, p) {
        g.lives -= p.cost;
      },
    },
  },
  {
    id: 'hungryDark',
    name: 'Hungry Dark',
    text: 'Foes have 15% more health, but drop 40% more gold.',
    icon: 'skull',
    rarity: 'rare',
    tags: ['risk', 'gold'],
    apply(g) {
      if (g.foeMods) {
        g.foeMods.hp *= 1.15;
        g.foeMods.gold *= 1.4;
      } else g.plainDark = true;
    },
    hooks: {
      spawn(g, { e }) {
        if (g.plainDark) {
          e.hp *= 1.15;
          e.maxHp *= 1.15;
        }
      },
      kill(g, { reward }) {
        if (g.plainDark) g.addGold(reward * 0.4);
      },
    },
  },
  {
    id: 'lastStand',
    name: 'Last Stand',
    text: 'With eight lives or fewer, towers fire 35% faster.',
    icon: 'heart',
    rarity: 'common',
    tags: ['risk'],
    apply(g) {
      g.mods.lastStand = 0.35;
    },
  },
  {
    id: 'spentCandle',
    name: 'Spent Candle',
    text: 'Lose 3 lives now and get 260 gold.',
    icon: 'heart',
    rarity: 'common',
    tags: ['risk', 'gold'],
    need: (g) => g.lives >= 8,
    apply(g, quiet) {
      if (!quiet) {
        g.lives -= 3;
        g.addGold(260);
      }
    },
  },
  // ---------- always welcome ----------
  {
    id: 'mendingLight',
    name: 'Mending Light',
    text: 'You get one life back after every wave without a leak.',
    icon: 'heart',
    rarity: 'common',
    tags: ['light'],
    need: (g) => g.lives < (g.maxLives || 20),
    hooks: {
      clear(g, p) {
        if (p.flawless) g.lives = Math.min(g.maxLives || 20, g.lives + 1);
      },
    },
  },
  {
    id: 'warmHands',
    name: 'Warm Hands',
    text: 'All towers do 8% more damage.',
    icon: 'spark',
    rarity: 'common',
    tags: ['steady'],
    again: true,
    need: (g) => g.boons.filter((b) => b.id === 'warmHands').length < 5,
    hooks: {
      stats(s) {
        boonLift(s, 1.08);
      },
    },
  },
];
// More damage of every sort a tower deals.
function boonLift(s, k) {
  s.damage *= k;
  s.burnDps *= k;
  s.poisonDps *= k;
}

Object.assign(IsoGame.prototype, {
  initBoons() {
    resetCosts();
    this.mods = freshMods();
    this.boons = [];
    this.choosing = null;
    this.offerN = 0;
    this.goldAcc = 0;
    this.crownN = 0;
    this.plainDark = false;
    this.boonHooks = { stats: [], kill: [], clear: [], wave: [], leak: [], spawn: [] };
    this.boonRerolls = this.sagaMod('boonReroll');
    this.listen('td:kill', (p) => this.runBoons('kill', p));
    this.listen('td:leak', (p) => this.runBoons('leak', p));
    this.listen('td:spawn', (p) => this.runBoons('spawn', p));
    this.listen('td:waveStart', (p) => this.runBoons('wave', p));
    this.listen('td:waveClear', (p) => {
      this.runBoons('clear', p);
      if (!p.final && p.wave % (p.wave > 12 ? 6 : 3) === 0) this.offerBoons(); // past wave 12, each fallen boss leaves one
    });
  },
  // A number from the campaign's perks and twists (saga.js), 0 without them.
  sagaMod(key) {
    return (globalThis.Saga && Saga.mod && Number(Saga.mod(key))) || 0;
  },

  runBoons(hook, p) {
    const list = this.boonHooks[hook];
    for (let i = 0; i < list.length; i++) list[i](this, p);
  },
  // Called by effectiveStats for every tower: the boons that change what towers can do.
  boonStats(s, t) {
    const list = this.boonHooks.stats;
    for (let i = 0; i < list.length; i++) list[i](s, t, this);
  },
  hasBoon(id) {
    return this.boons.some((b) => b.id === id);
  },

  // ---------- the offer ----------
  // n different cards by rarity, none already taken, none useless right now. The first card suits what the player has
  // built (it shares a theme with their towers) when one does. Later offers hold more of the rare ones. The same seed,
  // offer and towers give the same cards.
  drawBoons(n) {
    const rng = makeRng((this.mapSeed >>> 0 || 1) ^ (0x51ed270b + Math.imul(++this.offerN, 0x9e3779b1)));
    const pool = BOONS.filter((b) => (b.again || !this.hasBoon(b.id)) && (!b.need || b.need(this))),
      out = [];
    const luck = 1 + 0.35 * Math.min(4, this.boons.length);
    const weigh = (b) =>
      (b.rarity === 'common' ? RARITY_WEIGHT.common : RARITY_WEIGHT[b.rarity] * luck) * (b.again ? 0.25 : 1);
    const pick = (list) => {
      let sum = 0;
      for (const b of list) sum += weigh(b);
      let u = rng() * sum;
      for (const b of list) {
        u -= weigh(b);
        if (u <= 0) return b;
      }
      return list[list.length - 1];
    };
    const mine = new Set(this.towers.map((t) => BOON_THEME[t.key]));
    while (out.length < n) {
      let left = pool.filter((b) => !out.includes(b));
      if (!left.length) break;
      if (!out.length) {
        const suited = left.filter((b) => b.tags.some((k) => mine.has(k)));
        if (suited.length) left = suited;
      } else {
        const fresh = left.filter((b) => !out.some((o) => o.tags[0] === b.tags[0]));
        if (fresh.length) left = fresh;
      } // three different themes
      out.push(pick(left));
    }
    return out;
  },

  offerBoons() {
    if (this.over || this.choosing) return this.choosing || [];
    const boons = this.drawBoons(3 + this.sagaMod('boonExtra'));
    if (!boons.length) return boons;
    this.cancelArmed();
    this.choosing = boons;
    this.events.emit('td:boonOffer', { boons });
    if (this.choosing === boons && !this.boonUI) this.takeBoon(this.likeliestBoon(boons).id); // nobody to ask
    return boons;
  },

  // Turns the open offer down for a new one. Returns the new cards, or null when no redraw is left.
  rerollBoons() {
    if (!this.choosing || !(this.boonRerolls > 0)) return null;
    this.boonRerolls--;
    this.choosing = null;
    return this.offerBoons();
  },

  // Takes a boon by id. quiet: a saved run is being put back together, so gifts are not given twice. An open offer only
  // gives what is on its cards.
  takeBoon(id, quiet = false) {
    const b = BOONS.find((o) => o.id === id);
    if (!b || (!quiet && this.choosing && !this.choosing.includes(b)) || (this.hasBoon(id) && !b.again)) return false;
    this.choosing = null;
    this.boons.push(b);
    for (const k in b.hooks) this.boonHooks[k].push(b.hooks[k]);
    if (b.apply) b.apply(this, quiet);
    this.refreshBuffs();
    this.events.emit('td:boon', { boon: b });
    if (!this.boonUI && !quiet) this.showMsg(`${b.name}: ${b.text}`, 2600);
    this.refreshHud?.();
    this.refreshPanel?.();
    return true;
  },

  // The card a sensible player would take: rare over common, their own themes first, risks last.
  likeliestBoon(boons) {
    const mine = new Set(this.towers.map((t) => BOON_THEME[t.key]));
    const v = (b) =>
      ({ common: 1, rare: 2, fabled: 3.5 })[b.rarity] +
      (b.tags.some((k) => mine.has(k)) ? 1 : 0) -
      (b.tags.includes('risk') ? 2 : 0) -
      (b.id === 'loneWatch' ? 2 : 0);
    let best = boons[0];
    for (const b of boons) if (v(b) > v(best)) best = b;
    return best;
  },
});
const BOON_THEME = {
  archer: 'steel',
  cannon: 'steel',
  frost: 'frost',
  fire: 'fire',
  lightning: 'storm',
  thorn: 'nature',
  beacon: 'light',
};
