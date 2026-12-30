// Boons (the player reads "gifts"): after waves 3, 6 and 9 (in endless also 12, then after every boss) the lantern offers three
// cards, and one of them stays for the run. Most change a decision: where to build, what to combine, when to call a wave.
//
// Boon: { id, name, text, icon, rarity: 'common' | 'rare' | 'fabled', tags: [theme, ...], plays, on(g), need(g), apply(g, quiet),
//         hooks, with: [id, ...], here(g, type, c, r), again, old, filler }
//   plays   it changes how the run is played, not only a number: every offer holds at least two of these when it can
//   on      the towers it works on right now (for the card, the offer and the light that runs to them)
//   need    false hides it from the offer: it would do nothing now, or it is already as good as it gets
//   apply   runs once when it is taken; quiet is true when a saved run is being restored (no presents then)
//   hooks   { stats(s, t, g), kill(g, p), clear(g, p), wave(g, p), leak(g, p), spawn(g, p) }, all optional
//   with    gifts, or upgrades as 'frost.C2', that work well with it: the card says so when the player has one
//   here    what it does for a tower of this type on this tile, for the label while building ('' for nothing)
//   again   it may be taken more than once       filler  only offered when nothing better is left
//   wren    how many times more damage Wren does with it (hero.js)
//   old     no longer offered; it stays so that a run saved with it goes on
// game.boons      the ones taken         game.choosing  the open offer (the game holds still), or null
// offerBoons()    draws three, opens the offer (td:boonOffer { boons }) and returns them. Seeded.
// takeBoon(id)    takes one, closes the offer, td:boon { boon }       rerollBoons()  draws again, if a perk allows it
// boonTouches(b), boonPartner(b)   what the card shows: the player's towers it works on, the name of what it goes well with
// runStats.gifts  what each one has done so far: { id: { dmg, gold, saved, lives, n } }, see "what gifts have done"
// The boon picker sets game.boonUI = true. Without it, or while the demo plays, the game picks one by itself.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// What boons change, at its starting value. Read by rules.js, firing.js, fields.js, combat.js and abilities.js.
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
    tinder: 0,
    emberWind: false,
    coldIron: 0,
    midwinter: 0,
    reactBurst: 0,
    lastStand: 0,
    abilityCd: 1,
    meteors: 1,
    novaFreeze: 0,
    bloomPoison: 0,
    dawnKills: 0,
    sellAll: false,
  };
}
// The numbers of the gifts, in one place: the texts below are held against them in tests/words.test.js.
globalThis.GIFT = {
  bounce: 0.4, // Bouncing Shells: the damage of the extra bounce
  coldIron: 0.2,
  ice: { slow: 0.25, ms: 2000, r: 0.62, every: 2 },
  midwinter: 0.6,
  tinder: { secs: 1.6, r: 1.15, rest: 3000 }, // seconds of all its burns at once, tiles, ms before the same foe can again
  ember: { r: 1.6, ms: 3000 },
  copper: 0.15,
  crown: 10,
  sprout: { max: 4, ms: 9000, mul: 1, cd: 750, r: 1.5, poison: 1 },
  spore: 0.5,
  wick: 0.06,
  react: { base: 6, wave: 2 },
  hands: 0.04,
  neighbour: 0.05,
  lone: 0.3,
  few: { n: 8, more: 0.25 },
  champion: 0.25,
  haggle: 0.2,
  mastery: 0.33,
  interest: { pct: 0.1, max: 45 },
  rent: 7,
  novaFreeze: 1400,
  dawnKill: { ms: 500, max: 10000 },
  early: 12000,
  abilityCd: 0.3,
  glass: 0.2,
  dark: { hp: 0.15, gold: 0.4 },
  stand: { per: 0.03, max: 0.3 },
  candle: { lives: 3, gold: 200 },
  mend: 1,
  warm: 0.08,
};
const RARITY_WEIGHT = { common: 60, rare: 30, fabled: 6 };

const kinds =
  (...keys) =>
  (g) =>
    g.towers.filter((t) => keys.includes(t.key));
const those = (is) => (g) => g.towers.filter((t) => t.eff && is(t.eff, t, g));
const all = (g) => g.towers.filter((t) => t.key !== 'beacon');
const burns = (s) => s.burnDps > 0;
const poisons = (s) => s.poison > 0;
const roots = (s) => s.rootEvery > 0 || !!s.hedge || s.special === 'pin' || s.special === 'seeds';
const halts = (s) =>
  roots(s) || s.freezeEvery > 0 || !!s.stun || !!s.quake || ['numb', 'frostbomb', 'static'].includes(s.special);
// By place, not by identity: a preview asks about a copy of a tower, which must not count the tower itself as company.
const same = (a, b) => a === b || (a.c === b.c && a.r === b.r);
const beside = (a, b) => !same(a, b) && Math.abs(a.c - b.c) <= 1 && Math.abs(a.r - b.r) <= 1;
const kindsBeside = (g, t) =>
  TOWER_ORDER.filter((k) => k !== t.key && g.towers.some((o) => o.key === k && beside(o, t))).length;
const likeBeside = (g, t) => g.towers.filter((o) => o.key === t.key && beside(o, t)).length;
const pc = (x) => Math.round(x * 100) + '%';

globalThis.BOONS = [
  // ---------- steel ----------
  {
    id: 'extraQuiver',
    name: 'Extra Quiver',
    text: 'Archers and Wren shoot one more arrow, at another foe.',
    icon: 'arrow',
    rarity: 'rare',
    tags: ['steel'],
    on: kinds('archer'),
    need: (g) => kinds('archer')(g).length > 0,
    with: ['coldIron', 'archer.B2'],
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
    name: 'Bouncing Shells',
    text: 'Cannon shells bounce on once more and hit for 40%.',
    icon: 'bomb',
    rarity: 'common',
    tags: ['steel'],
    plays: true,
    on: kinds('cannon'),
    need: (g) => kinds('cannon')(g).length > 0,
    with: ['coldIron', 'cannon.B4'],
    hooks: {
      stats(s, t) {
        if (t.key === 'cannon') {
          s.bounce++;
          s.lastBounce = GIFT.bounce;
        }
      },
    },
  },
  {
    id: 'coldIron',
    name: 'Cold Iron',
    text: "Arrows, Wren's too, and shells hurt chilled foes 20% more.",
    icon: 'swords',
    rarity: 'rare',
    tags: ['steel', 'frost'],
    plays: true,
    on: kinds('archer', 'cannon'),
    need: (g) => kinds('archer', 'cannon')(g).length > 0 && g.towers.some((t) => t.eff.slow > 0),
    with: ['deepWinter', 'extraQuiver', 'ironRain', 'frost.B2', 'frost.C2'],
    apply(g) {
      g.mods.coldIron = GIFT.coldIron;
    },
  },
  // ---------- frost ----------
  {
    id: 'deepWinter',
    name: 'Frozen Path',
    text: 'Every 2nd Frost shot leaves ice that slows foes by 25%.',
    icon: 'frost',
    rarity: 'common',
    tags: ['frost'],
    plays: true,
    on: kinds('frost'),
    need: (g) => kinds('frost')(g).length > 0,
    with: ['coldIron', 'frost.C2'],
    hooks: {
      stats(s, t) {
        if (t.key !== 'frost') return;
        // A tower that makes ice already makes it last twice as long.
        s.ice = s.ice
          ? Object.assign({}, s.ice, { ms: s.ice.ms * 2 })
          : Object.assign({ gift: 'deepWinter' }, GIFT.ice);
      },
    },
  },
  {
    id: 'midwinter',
    name: 'Midwinter',
    text: 'Frozen, stunned or held foes take 60% more damage.',
    icon: 'frost',
    rarity: 'fabled',
    tags: ['frost', 'nature'],
    plays: true,
    on: those(halts),
    need: (g) => g.towers.some((t) => halts(t.eff)) || g.hasAbility('bloom') || g.mods.novaFreeze > 0,
    with: ['deepRoots', 'longNight', 'frost.A3', 'cannon.A4', 'thorn.B2', 'lightning.B2'],
    apply(g) {
      g.mods.midwinter = GIFT.midwinter;
    },
  },
  // ---------- fire ----------
  {
    id: 'dryTinder',
    name: 'Dry Tinder',
    text: 'A foe set on fire by 2 towers explodes, again every 3 s.',
    icon: 'flame',
    rarity: 'rare',
    tags: ['fire'],
    plays: true,
    on: those(burns),
    need: (g) => those(burns)(g).length >= 2,
    with: ['everburning', 'emberWind', 'fire.A2'],
    apply(g) {
      g.mods.tinder = GIFT.tinder.secs;
    },
  },
  {
    id: 'emberWind',
    name: 'Ember Wind',
    text: 'When a burning foe dies, foes next to it catch fire.',
    icon: 'flame',
    rarity: 'common',
    tags: ['fire'],
    plays: true,
    on: those(burns),
    need: (g) => those(burns)(g).length > 0,
    with: ['everburning', 'dryTinder'],
    apply(g) {
      g.mods.emberWind = true;
    },
  },
  {
    id: 'everburning',
    name: 'Everburning',
    text: 'Fire and poison on a foe last until it dies.',
    icon: 'flame',
    rarity: 'fabled',
    tags: ['fire', 'nature'],
    plays: true,
    on: those((s) => burns(s) || poisons(s)),
    need: (g) => g.towers.some((t) => burns(t.eff) || poisons(t.eff)),
    with: ['emberWind', 'dryTinder', 'sporeCloud', 'wildGarden', 'fire.A4'],
    apply(g) {
      g.mods.dotDur = 1000;
    },
  },
  // ---------- storm ----------
  {
    id: 'stormglass',
    name: 'Stormglass',
    text: 'Lightning jumps on to 2 more foes, half a tile further.',
    icon: 'bolt',
    rarity: 'common',
    tags: ['storm'],
    on: those((s) => s.chain > 0),
    need: (g) => g.towers.some((t) => t.eff.chain > 0),
    with: ['copperVeins', 'lightning.A2'],
    hooks: {
      stats(s) {
        if (s.chain) {
          s.chain += 2;
          s.moreHops = 2;
          s.chainRange += 0.5;
        }
      },
    },
  },
  {
    id: 'copperVeins',
    name: 'Copper Veins',
    text: 'Lightning does 15% more per Lightning beside it, up to 45%.',
    icon: 'bolt',
    rarity: 'rare',
    tags: ['storm', 'place'],
    plays: true,
    on: kinds('lightning'),
    need: (g) => kinds('lightning')(g).length >= 2 && !g.hasBoon('loneWatch'),
    with: ['stormglass'],
    here(g, type, c, r) {
      const n = type === 'lightning' ? Math.min(3, likeBeside(g, { key: type, c, r })) : 0;
      return n ? `${pc(GIFT.copper * n)} more damage here` : '';
    },
    hooks: {
      stats(s, t, g) {
        if (t.key === 'lightning') s.damage *= 1 + GIFT.copper * Math.min(3, likeBeside(g, t));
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
    plays: true,
    with: ['firstLight'],
    hooks: {
      kill(g) {
        g.crownN = (g.crownN || 0) + 1;
        if (g.crownN % GIFT.crown !== 0) return;
        const e = g.strongestNear(null, 0);
        if (!e) return;
        g.asGift('stormCrown', () => g.skyBolt(null, e, 80 + 30 * g.depth(), 0.9, 500));
        g.giftDid('stormCrown');
      },
    },
  },
  // ---------- nature ----------
  {
    id: 'oldGrowth',
    name: 'Old Growth',
    text: 'Poisoned foes that die leave a plant that bites the next.',
    icon: 'bloom',
    rarity: 'rare',
    tags: ['nature'],
    plays: true,
    on: kinds('thorn'),
    need: (g) => kinds('thorn')(g).length > 0,
    with: ['sporeCloud', 'thorn.C2'],
    hooks: {
      stats(s, t) {
        if (t.key !== 'thorn') return;
        s.sprout = s.sprout
          ? Object.assign({}, s.sprout, { max: s.sprout.max + 3 })
          : Object.assign({ gift: 'oldGrowth' }, GIFT.sprout);
      },
    },
  },
  {
    id: 'deepRoots',
    name: 'Deep Roots',
    text: 'Thorn towers and Verdant Snare hold foes twice as long.',
    icon: 'thorn',
    rarity: 'common',
    tags: ['nature'],
    on: those(roots),
    need: (g) => g.towers.some((t) => roots(t.eff)) || g.hasAbility('bloom'),
    with: ['midwinter', 'thorn.B2'],
    apply(g) {
      g.mods.rootDur *= 2;
    },
  },
  {
    id: 'sporeCloud',
    name: 'Spore Cloud',
    text: 'A poisoned foe that dies gives half its poison to the next.',
    icon: 'poison',
    rarity: 'rare',
    tags: ['nature'],
    plays: true,
    on: those(poisons),
    need: (g) => g.towers.some((t) => poisons(t.eff)),
    with: ['everburning', 'oldGrowth', 'wildGarden', 'thorn.A2'],
    hooks: {
      kill(g, { e }) {
        const p = e.poison;
        if (!p || !p.stacks) return;
        let any = false;
        for (let i = 0; i < g.enemies.length; i++) {
          const o = g.enemies[i];
          if (o !== e && g.onRoad(o) && (o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) <= 1.7) {
            any = true;
            g.asGift('sporeCloud', () => g.applyPoison(o, Math.ceil(p.stacks * GIFT.spore), p.dps, 4000, p.src));
          }
        }
        if (any) g.giftDid('sporeCloud');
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
    on: kinds('beacon'),
    need: (g) => kinds('beacon')(g).length > 0,
    with: ['beacon.A2'],
    hooks: {
      stats(s, t) {
        if (t.key === 'beacon') {
          s.range += 1;
          s.lift += GIFT.wick;
          if (s.beam) s.beam = Object.assign({}, s.beam, { len: s.beam.len + 0.5 });
        }
      },
    },
  },
  // ---------- reactions and fusion ----------
  {
    id: 'alchemistsHour',
    name: "Alchemist's Hour",
    text: 'Reactions do 6 more damage, and 2 more for each wave.',
    icon: 'spark',
    rarity: 'rare',
    tags: ['reaction'],
    plays: true,
    on: (g) => g.towers.filter((t) => g.towers.some((o) => o !== t && reactionOf(t, o))),
    need: (g) => g.towers.some((t) => g.towers.some((o) => o !== t && reactionOf(t, o))),
    with: ['closeBonds'],
    apply(g) {
      g.mods.reactBurst = 1;
    },
  },
  {
    id: 'closeBonds',
    name: 'Close Bonds',
    text: 'Fusing two towers costs nothing instead of 90 gold.',
    icon: 'link',
    rarity: 'common',
    tags: ['fusion'],
    plays: true,
    need: (g) => new Set(g.towers.filter((t) => t.key !== 'beacon' && !t.fused).map((t) => t.key)).size >= 2,
    with: ['manyHands', 'alchemistsHour', 'fewAndProud'],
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
    old: true,
    on: (g) => g.towers.filter((t) => t.fused),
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
    plays: true,
    on: all,
    need: (g) => g.towers.some((t) => t.fused),
    with: ['closeBonds'],
    hooks: {
      stats(s, t, g) {
        let n = 0;
        for (const o of g.towers) if (o.fused && !same(o, t)) n++;
        boonLift(s, 1 + GIFT.hands * Math.min(8, n));
      },
    },
  },
  // ---------- where towers stand ----------
  {
    id: 'goodNeighbours',
    name: 'Good Neighbours',
    text: 'Towers do 5% more damage per other tower kind beside them.',
    icon: 'house',
    rarity: 'rare',
    tags: ['place'],
    plays: true,
    on: (g) => all(g).filter((t) => kindsBeside(g, t) > 0),
    need: (g) => !g.hasBoon('loneWatch') && all(g).filter((t) => kindsBeside(g, t) > 0).length >= 2,
    with: ['haggler', 'movingDay'],
    here(g, type, c, r) {
      const n = type === 'beacon' ? 0 : kindsBeside(g, { key: type, c, r });
      return n ? `${pc(GIFT.neighbour * n)} more damage here` : '';
    },
    hooks: {
      stats(s, t, g) {
        boonLift(s, 1 + GIFT.neighbour * kindsBeside(g, t));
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
    plays: true,
    on: (g) => all(g).filter((t) => g.loneAt(t.c, t.r)),
    need: (g) =>
      !g.hasBoon('goodNeighbours') && !g.hasBoon('copperVeins') && all(g).filter((t) => g.loneAt(t.c, t.r)).length >= 2,
    with: ['movingDay', 'fewAndProud'],
    here: (g, type, c, r) =>
      type === 'beacon'
        ? ''
        : g.loneAt(c, r)
          ? `${pc(GIFT.lone)} more damage here`
          : 'nothing here, a tower stands next to it',
    hooks: {
      stats(s, t, g) {
        if (!g.towers.some((o) => beside(o, t))) boonLift(s, 1 + GIFT.lone);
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
    plays: true,
    on: (g) => (g.towers.length <= GIFT.few.n ? all(g) : []),
    need: (g) => g.towers.length <= GIFT.few.n,
    with: ['oldFriends', 'closeBonds', 'loneWatch', 'movingDay'],
    here(g) {
      const n = g.towers.length + 1;
      return n === GIFT.few.n + 1 ? 'ends with this tower' : n > GIFT.few.n ? '' : `tower ${n} of ${GIFT.few.n}`;
    },
    hooks: {
      stats(s, t, g) {
        if (g.towers.length <= GIFT.few.n) boonLift(s, 1 + GIFT.few.more);
      },
    },
  },
  {
    id: 'oldGuard',
    name: 'The Champion',
    text: 'Your tower with the most kills fires 25% faster.',
    icon: 'rank',
    rarity: 'rare',
    tags: ['place'],
    plays: true,
    on: (g) => [g.mostKills()].filter(Boolean),
    need: (g) => !!g.mostKills(),
    with: ['oldFriends', 'archer.A4'],
    apply(g) {
      g.crownChampion();
    },
    hooks: {
      stats(s, t, g) {
        if (g.champion && same(g.champion, t)) s.cooldown /= 1 + GIFT.champion;
      },
      wave: (g) => g.crownChampion(),
      clear: (g) => g.crownChampion(),
    },
  },
  {
    id: 'movingDay',
    name: 'Moving Day',
    text: 'Selling a tower pays back all the gold it cost you.',
    icon: 'bag',
    rarity: 'common',
    tags: ['gold', 'place'],
    plays: true,
    need: (g) => g.towers.length > 0,
    with: ['loneWatch', 'goodNeighbours', 'fewAndProud'],
    apply(g) {
      g.mods.sellAll = true;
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
    with: ['goodNeighbours'],
    apply() {
      COSTS.tower *= 1 - GIFT.haggle;
    },
  },
  {
    id: 'oldFriends',
    name: 'Old Friends',
    text: "Masteries, a tower's fourth upgrade, cost a third less.",
    icon: 'coin',
    rarity: 'rare',
    tags: ['gold'],
    plays: true,
    with: ['fewAndProud', 'oldGuard'],
    apply() {
      COSTS.mastery *= 1 - GIFT.mastery;
    },
  },
  {
    id: 'carefulKeeper',
    name: 'Careful Keeper',
    text: 'After each wave you earn 10% of your gold, up to 45.',
    icon: 'coin',
    rarity: 'common',
    tags: ['gold'],
    plays: true,
    with: ['spentCandle', 'beacon.B4'],
    hooks: {
      clear(g) {
        g.giftGold('carefulKeeper', Math.min(GIFT.interest.max, Math.round(g.gold * GIFT.interest.pct)));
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
    old: true,
    hooks: {
      clear(g) {
        g.giftGold('goldenVein', 9 * g.ruins.filter((o) => o.level).length);
      },
    },
  },
  {
    id: 'openGate',
    name: 'Stonemasons',
    text: 'Repairs cost half. Each repaired ruin pays 7 gold a wave.',
    icon: 'ruin',
    rarity: 'common',
    tags: ['gold', 'place'],
    plays: true,
    need: (g) => g.ruins.some((o) => o.level < 2),
    apply() {
      COSTS.repair = 0.5;
    },
    hooks: {
      clear(g) {
        g.giftGold('openGate', GIFT.rent * g.ruins.filter((o) => o.level).length);
      },
    },
  },
  // ---------- the keeper's abilities, and calling waves ----------
  {
    id: 'twinStars',
    name: 'Twin Stars',
    text: 'Your Meteor is followed by a second one.',
    icon: 'meteor',
    rarity: 'rare',
    tags: ['ability', 'fire'],
    need: (g) => g.hasAbility('meteor'),
    with: ['quickHands'],
    apply(g) {
      g.mods.meteors = 2;
    },
  },
  {
    id: 'longNight',
    name: 'Long Night',
    text: 'Frost Nova also freezes everyone it hits for 1.4 s.',
    icon: 'nova',
    rarity: 'common',
    tags: ['ability', 'frost'],
    plays: true,
    need: (g) => g.hasAbility('nova'),
    with: ['midwinter', 'quickHands'],
    apply(g) {
      g.mods.novaFreeze = GIFT.novaFreeze;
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
    with: ['everburning', 'sporeCloud', 'quickHands'],
    apply(g) {
      g.mods.bloomPoison = 6;
    },
  },
  {
    id: 'longMorning',
    name: 'Long Morning',
    text: 'Kills in Dawnlight keep it up 0.5 s longer, 10 s at most.',
    icon: 'dawn',
    rarity: 'common',
    tags: ['ability', 'light'],
    plays: true,
    need: (g) => g.hasAbility('dawn'),
    with: ['firstLight', 'quickHands'],
    apply(g) {
      g.mods.dawnKills = GIFT.dawnKill.ms;
    },
    hooks: {
      kill(g) {
        const D = GIFT.dawnKill;
        if (!(g.dawnUntil > g.gameTime) || g.dawnMore >= D.max) return;
        g.dawnMore += D.ms;
        g.dawnUntil += D.ms;
        g.giftDid('longMorning');
      },
    },
  },
  {
    id: 'quickHands',
    name: 'Quick Hands',
    text: 'Your abilities are ready 30% sooner.',
    icon: 'hourglass',
    rarity: 'rare',
    tags: ['ability'],
    with: ['twinStars', 'longNight', 'wildGarden', 'longMorning'],
    apply(g) {
      g.mods.abilityCd *= 1 - GIFT.abilityCd;
      for (const k of ABILITY_KINDS) g[k + 'Cd'] *= 1 - GIFT.abilityCd;
    },
  },
  {
    id: 'firstLight',
    name: 'First Light',
    text: 'Call a wave early and towers fire 50% faster for 12 s.',
    icon: 'dawn',
    rarity: 'rare',
    tags: ['call', 'light'],
    plays: true,
    with: ['longMorning', 'stormCrown'],
    hooks: {
      wave(g, p) {
        if (!(p && p.early > 0)) return;
        g.shineDawn(GIFT.early);
        g.giftDid('firstLight');
      },
    },
  },
  // ---------- risk and reward ----------
  {
    id: 'glassLantern',
    name: 'Glass Lantern',
    text: 'Towers do 20% more damage. Each lost life counts double.',
    icon: 'lantern',
    rarity: 'rare',
    tags: ['risk'],
    plays: true,
    on: all,
    need: (g) => g.lives >= 6,
    with: ['lastStand', 'mendingLight'],
    hooks: {
      stats(s) {
        boonLift(s, 1 + GIFT.glass);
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
    plays: true,
    with: ['beacon.B2'],
    apply(g) {
      g.foeMods.hp *= 1 + GIFT.dark.hp;
      g.foeMods.gold *= 1 + GIFT.dark.gold;
    },
    hooks: {
      kill(g, { reward }) {
        g.giftSum('hungryDark', 'gold', (reward * GIFT.dark.gold) / (1 + GIFT.dark.gold));
      },
    },
  },
  {
    id: 'lastStand',
    name: 'Last Stand',
    text: 'Towers fire 3% faster per life you have lost, up to 30%.',
    icon: 'heart',
    rarity: 'common',
    tags: ['risk'],
    plays: true,
    on: all,
    need: (g) => (g.maxLives || 20) - g.lives >= 4 || g.hasBoon('spentCandle'),
    with: ['spentCandle', 'glassLantern'],
    apply(g) {
      g.mods.lastStand = GIFT.stand.per;
    },
  },
  {
    id: 'spentCandle',
    name: 'Spent Candle',
    text: 'Lose 3 lives now and get 200 gold.',
    icon: 'heart',
    rarity: 'common',
    tags: ['risk', 'gold'],
    plays: true,
    need: (g) => g.lives >= 8,
    with: ['lastStand', 'mendingLight', 'carefulKeeper'],
    apply(g, quiet) {
      if (quiet) return;
      g.lives -= GIFT.candle.lives;
      g.giftGold('spentCandle', GIFT.candle.gold);
    },
  },
  // ---------- always welcome ----------
  {
    id: 'mendingLight',
    name: 'Mending Light',
    text: 'A wave that lets nobody through gives one life back.',
    icon: 'heart',
    rarity: 'common',
    tags: ['light'],
    need: (g) => g.lives <= (g.maxLives || 20) - 3,
    with: ['spentCandle', 'glassLantern'],
    hooks: {
      clear(g, p) {
        const max = g.maxLives || 20;
        if (!p.flawless || g.lives >= max) return;
        const got = Math.min(GIFT.mend, max - g.lives);
        g.lives += got;
        g.giftSum('mendingLight', 'lives', got);
        g.giftDid('mendingLight');
      },
    },
  },
  {
    id: 'warmHands',
    name: 'Warm Hands',
    text: 'All towers and Wren do 8% more damage.',
    icon: 'spark',
    rarity: 'common',
    tags: ['steady'],
    again: true,
    filler: true,
    on: all,
    need: (g) => g.boons.filter((b) => b.id === 'warmHands').length < 5,
    wren: 1 + GIFT.warm,
    hooks: {
      stats(s) {
        boonLift(s, 1 + GIFT.warm);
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
    this.champion = null;
    this.giftNow = null; // the gift whose doing the damage of this moment is, and its share of it
    this.giftPart = 1;
    this.giftSeen = {}; // when each one last did something, for its medal
    this.runStats.gifts = {};
    this.boonHooks = { stats: [], kill: [], clear: [], wave: [], leak: [], spawn: [] };
    this.boonRerolls = this.sagaMod('boonReroll');
    this.listen('td:kill', (p) => this.runBoons('kill', p));
    this.listen('td:leak', (p) => this.runBoons('leak', p));
    this.listen('td:spawn', (p) => this.runBoons('spawn', p));
    this.listen('td:waveStart', (p) => this.runBoons('wave', p));
    this.listen('td:waveClear', (p) => {
      this.runBoons('clear', p);
      if (!p.final && !Waves.leg && p.wave % (p.wave > 12 ? 6 : 3) === 0) this.offerBoons(); // past wave 12, each fallen boss leaves one
    });
    this.listen('td:hit', (p) => this.creditHit(p));
    this.creditSavings();
  },
  // A number from the campaign's perks and twists (saga.js), 0 without them.
  sagaMod(key) {
    return (globalThis.Saga && Saga.mod && Number(Saga.mod(key))) || 0;
  },

  runBoons(hook, p) {
    const list = this.boonHooks[hook];
    for (let i = 0; i < list.length; i++) list[i].hooks[hook](this, p);
  },
  // Called by effectiveStats for every tower: the boons that change what towers can do. t.gains notes what share of the
  // tower's damage each of them adds: [id, share, id, share, ...], or null.
  boonStats(s, t) {
    const list = this.boonHooks.stats;
    let gains = null;
    for (let i = 0; i < list.length; i++) {
      const was = s.damage / s.cooldown;
      list[i].hooks.stats(s, t, this);
      const now = s.damage / s.cooldown;
      if (now > was) (gains || (gains = [])).push(list[i].id, 1 - was / now);
    }
    t.gains = gains;
  },
  hasBoon(id) {
    return this.boons.some((b) => b.id === id);
  },

  // The tower with the most kills, or null before the first one.
  mostKills() {
    let best = null;
    for (const t of this.towers) if (t.kills > (best ? best.kills : 0)) best = t;
    return best;
  },
  crownChampion() {
    const t = this.mostKills(),
      was = this.champion;
    if (t === was) return;
    this.champion = t;
    if (was && this.towers.includes(was)) this.refreshEff(was);
    if (!t) return;
    this.refreshEff(t);
    if (!this.restoring) this.events.emit('td:champion', { t });
  },

  // ---------- what gifts have done ----------
  giftSum(id, what, n) {
    if (!(n > 0)) return;
    const G = this.runStats.gifts || (this.runStats.gifts = {}),
      o = G[id] || (G[id] = {});
    o[what] = (o[what] || 0) + n;
  },
  // A gift has just done something: its medal in the HUD gives a small sign.
  giftDid(id, n = 1) {
    this.giftSum(id, 'n', n);
    this.giftSeen[id] = this.gameTime;
  },
  giftGold(id, n) {
    if (!(n > 0)) return;
    this.addGold(n);
    this.giftSum(id, 'gold', n);
    this.giftSeen[id] = this.gameTime;
  },
  // Everything fn hurts is the doing of this gift.
  asGift(id, fn) {
    const was = this.giftNow;
    this.giftNow = id;
    fn();
    this.giftNow = was;
  },
  creditHit({ e, dealt, src, type, tick }) {
    if (!(dealt > 0) || !this.boons.length) return;
    if (this.giftNow) {
      this.giftSum(this.giftNow, 'dmg', dealt * this.giftPart);
      this.giftSeen[this.giftNow] = this.gameTime;
      return;
    }
    const M = this.mods,
      now = this.gameTime;
    if (M.coldIron && type === 'phys' && e.slowUntil > now)
      this.giftSum('coldIron', 'dmg', dealt * (1 - 1 / (1 + M.coldIron)));
    if (M.midwinter && (e.stunUntil > now || e.rootUntil > now))
      this.giftSum('midwinter', 'dmg', dealt * (1 - 1 / (1 + M.midwinter)));
    if (!src) return;
    if (M.lastStand && !tick) this.giftSum('lastStand', 'dmg', dealt * (1 - 1 / this.lastStandRate()));
    const L = src.gains;
    if (L) for (let i = 0; i < L.length; i += 2) this.giftSum(L[i], 'dmg', dealt * L[i + 1]);
    if (src.buffs && src.buffs.dmg > 0 && this.hasBoon('longWicks'))
      this.giftSum('longWicks', 'dmg', (dealt * GIFT.wick) / (1 + src.buffs.dmg));
  },
  // What the gifts that make things cheaper have saved.
  creditSavings() {
    const save = (id, n) => {
      if (this.hasBoon(id) && !this.restoring) this.giftSum(id, 'saved', n);
    };
    this.listen('td:build', ({ t }) => save('haggler', (t.spent * GIFT.haggle) / (1 - GIFT.haggle)));
    this.listen('td:upgrade', ({ id, cost }) => {
      if (NODE_TIER[id] === 4) save('oldFriends', (cost * GIFT.mastery) / (1 - GIFT.mastery));
    });
    this.listen('td:merge', ({ a, b }) => {
      if (this.champion === b) this.champion = a;
      save('closeBonds', MERGE_COST);
    });
    this.listen('td:repair', ({ cost }) => save('openGate', cost));
    this.listen('td:sell', ({ t, full }) => {
      if (this.champion === t) this.champion = null; // the next wave names another
      if (!full) save('movingDay', t.spent * (1 - (this.sagaMod('sellBack') || 0.5)));
    });
  },
  // The same in words: "4.3k damage", "120 gold", or '' while there is nothing to tell.
  giftTally(id) {
    const o = (this.runStats.gifts || {})[id];
    if (!o) return '';
    const n = shortNumber;
    if (o.dmg >= 1) return `${n(o.dmg)} damage`;
    const gold = (o.gold || 0) + (o.saved || 0);
    if (gold >= 1) return o.gold ? `${n(gold)} gold` : `${n(gold)} gold saved`;
    if (o.lives) return o.lives === 1 ? '1 life' : `${o.lives} lives`;
    if (o.n) return o.n === 1 ? 'once' : `${n(o.n)} times`;
    return '';
  },

  // ---------- what a card tells ----------
  // The player's towers a gift works on right now.
  boonTouches(b) {
    return b.on ? b.on(this) : [];
  },
  // Whether it suits what stands on the board: it works on a good part of it.
  boonFits(b) {
    const n = this.boonTouches(b).length;
    return n > 0 && (n >= 3 || n >= this.towers.length / 4 || b.id === 'oldGuard');
  },
  // What the player has that works well with this gift, by name: another gift, or an upgrade on one of the towers.
  boonPartner(b) {
    for (const o of this.boons)
      if (o.id !== b.id && ((b.with || []).includes(o.id) || (o.with || []).includes(b.id))) return o.name;
    for (const k of b.with || []) {
      const [key, node] = k.split('.');
      if (node && this.towers.some((t) => t.key === key && t.nodes.includes(node))) return TREES[key][node].name;
    }
    return '';
  },
  // What the gifts held say about a tower of this type on this tile, a line each: "Lone Watch: 30% more damage here".
  giftsHere(type, c, r) {
    const out = [];
    for (const b of this.boons) {
      const s = b.here && b.here(this, type, c, r);
      if (s) out.push(`${b.name}: ${s}`);
    }
    return out;
  },

  // ---------- the offer ----------
  // n different cards by rarity, none already taken, none useless right now. The first suits what the player has built, the
  // second opens another way to play, and of three at most one only changes a number. What works well with a gift or an
  // upgrade the player has comes more often. Later offers hold more of the rare ones. The same seed, offer and towers give
  // the same cards.
  // from: the gifts to draw from.
  drawBoons(n, from = BOONS) {
    const rng = makeRng((this.mapSeed >>> 0 || 1) ^ (0x51ed270b + Math.imul(++this.offerN, 0x9e3779b1)));
    let pool = from.filter((b) => !b.old && (b.again || !this.hasBoon(b.id)) && (!b.need || b.need(this)));
    const good = pool.filter((b) => !b.filler);
    if (good.length >= n) pool = good;
    const out = [],
      luck = 1 + 0.35 * Math.min(4, this.boons.length),
      W = new Map(
        pool.map((b) => [
          b,
          (b.rarity === 'common' ? RARITY_WEIGHT.common : RARITY_WEIGHT[b.rarity] * luck) *
            (this.boonPartner(b) ? 2.5 : 1) *
            (b.on && this.towers.length > 3 && !this.boonFits(b) ? 0.4 : 1), // it would work on a tower or two of many
        ]),
      );
    const pick = (list) => {
      let sum = 0;
      for (const b of list) sum += W.get(b);
      let u = rng() * sum;
      for (const b of list) {
        u -= W.get(b);
        if (u <= 0) return b;
      }
      return list[list.length - 1];
    };
    while (out.length < n) {
      let left = pool.filter((b) => !out.includes(b));
      if (!left.length) break;
      // Each wish holds only while something is left that meets it.
      const wish = (is) => {
        const l = left.filter(is);
        if (l.length) left = l;
      };
      if (!out.length) wish((b) => this.boonFits(b));
      else {
        if (out.length === 1 || out.filter((b) => b.plays).length < 2) wish((b) => b.plays);
        wish((b) => !out.some((o) => o.tags[0] === b.tags[0])); // three different themes
        wish((b) => !b.tags.includes('risk') || !out.some((o) => o.tags.includes('risk')));
      }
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
    for (const k in b.hooks) this.boonHooks[k].push(b);
    if (b.apply) b.apply(this, quiet);
    this.refreshBuffs();
    this.events.emit('td:boon', { boon: b });
    if (!this.boonUI && !quiet) this.showMsg(`${b.name}: ${b.text}`, 2600);
    this.refreshHud?.();
    this.refreshPanel?.();
    return true;
  },

  // The card a sensible player would take: rare over common, what suits their towers and gifts first, risks last.
  likeliestBoon(boons) {
    const v = (b) =>
      ({ common: 1, rare: 2, fabled: 3.5 })[b.rarity] +
      (this.boonFits(b) ? 1 : 0) +
      (this.boonPartner(b) ? 1 : 0) -
      (b.tags.includes('risk') ? 3 : 0) -
      (b.id === 'loneWatch' || b.id === 'movingDay' ? 2 : 0);
    let best = boons[0];
    for (const b of boons) if (v(b) > v(best)) best = b;
    return best;
  },
});
