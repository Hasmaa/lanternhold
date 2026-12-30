// The voyage: a run over a generated chart of small stops. Seven steps, two or three stops to choose from at each, a boss at the end.
// Lives, gold, gifts and towers sail along from stop to stop. Rules and words only: the page is src/ui/voyage_ui.js, the
// sea under it src/world3d/chart3d.js.
//
//   Voyage.chart(seed, level)   { steps: [[stop]], stops: [stop] }, the same for the same seed and level. Pure.
//             stop: { id, step, lane, kind, to: [ids], ... }  kind: 'fight' 'hard' 'boss' 'merchant' 'event' 'rest'
//             a fight also has { biome, seed, waves, from (its first wave is as hard as wave from + 1), twists, reward: { gift, tower, gold } }
//   Voyage.start({ seed, level })   a new one; the old one is gone     Voyage.drop()
//   Voyage.state              the one on the water (or its end), read from the browser's storage. See blank() below
//   Voyage.open()             ids of the stops that can be reached now
//   Voyage.go(id)             sails there. True when it is a fight: then start the IsoGame scene
//   Voyage.todo()             what has to be decided before sailing on, or null: { kind: 'gift' | 'tower' | 'train' | 'merchant' | 'event' | 'rest', ... }
//   Voyage.pick(i, j)         decides it. For 'train': tower i, upgrade j. pick(-1) goes without (leaves the merchant, skips a gift)
//   Voyage.fight()            sets Run for the stop the ship is at (after a reload too)
//   Voyage.attach(g)          called by Saga.attach for a fight: puts lives, gold and gifts in place, hands out the towers on board
//   Voyage.finish(g, stats)   called by Saga at the end of a fight
//   Voyage.spare(type)        how many towers of this kind are still on board during a fight. They are free to build (TOWERS[k].cost)
// Everything is decided by the seed and by what the player does: a stop played again is the same stop.
'use strict';

globalThis.VOYAGE = {
  steps: 7,
  waves: { fight: 3, hard: 4, boss: 4 },
  from: [0, 3, 6, 9, 12, 15, 18], // by step: how many waves of foes the first wave there is ahead
  tough: { fight: 1.05, hard: 1.15, boss: 1.05 }, // x health
  room: 10, // the best towers that sail on after a fight; the others are sold for all the gold in them
  gold: 150, // at the start
  prize: (step) => 50 + 20 * step, // gold as a reward, by step (0 to 6)
  hardPrize: (step) => 30 + 10 * step,
  rest: 6,
  merchant: { gift: { common: 90, rare: 140, fabled: 210 }, tower: 0.7, repair: 50, mend: 4, train: 0.75 },
  embers: 2, // for the first win on each level
};
// Every level keeps what the ones before it changed.
globalThis.VOYAGE_LEVELS = [
  { text: 'You start with 20 lives and 150 gold.' },
  { text: 'Foes have 12% more health.', hp: 1.12 },
  { text: 'You start with 15 lives, and never have more.', lives: 15 },
  { text: 'Merchants ask for 30% more gold.', price: 1.3 },
  { text: 'The boss has 30% more health.', boss: 1.3 },
  { text: 'Every fight has a twist.', twist: true },
];
// Two choices each. What they cost and give is told from fx, so a text here never repeats a number.
//   fx: lives, gold (grows with the step), tower: n upgrades on it, gift: 'any' | 'rare', train: 1, lose: 1 (the weakest tower on board),
//   next: { hp, gold }, both for the next fight
globalThis.VOYAGE_EVENTS = [
  {
    id: 'crew',
    name: 'Stranded crew',
    text: 'A crew sits on a sandbank next to their broken ship. Their tower still works.',
    picks: [
      { name: 'Take them aboard', fx: { lives: -2, tower: 1 } },
      { name: 'Buy their cargo and sell it', fx: { gold: 60 } },
    ],
  },
  {
    id: 'lighthouse',
    name: 'Dark lighthouse',
    text: 'The lamp is broken. The keeper of the lighthouse asks for help.',
    picks: [
      { name: 'Pay for a new lamp', fx: { gold: -50, lives: 5 } },
      { name: 'Buy the old lamp and sell it', fx: { gold: 45 } },
    ],
  },
  {
    id: 'shipyard',
    name: 'Shipyard',
    text: 'The builders have time to work on one of your towers.',
    picks: [
      { name: 'Hire them', fx: { gold: -40, train: 1 } },
      { name: 'Sell them your spare wood', fx: { gold: 55 } },
    ],
  },
  {
    id: 'smugglers',
    name: 'Smugglers',
    text: 'They have rare gifts and are short of food.',
    picks: [
      { name: 'Trade your food for a gift', fx: { lives: -4, gift: 'rare' } },
      { name: 'Tell the harbour guard', fx: { gold: 60 } },
    ],
  },
  {
    id: 'strait',
    name: 'Narrow strait',
    text: 'There are rocks everywhere. The ships behind you pay whoever goes first.',
    picks: [
      { name: 'Go first', fx: { lives: -3, gold: 120 } },
      { name: 'Go last', fx: { gold: 30 } },
    ],
  },
  {
    id: 'bet',
    name: 'Another Keeper',
    text: 'They bet that you cannot win your next fight against tougher foes.',
    picks: [
      { name: 'Take the bet', fx: { next: { hp: 1.25, gold: 150 } } },
      { name: 'Refuse, and sell them a map', fx: { gold: 45 } },
    ],
  },
  {
    id: 'wreck',
    name: 'Shipwreck',
    text: 'A wreck lies on the rocks. There is a good tower on its deck.',
    picks: [
      { name: 'Climb over and take it', fx: { lives: -3, tower: 2 } },
      { name: 'Use its planks for repairs', fx: { lives: 3 } },
    ],
  },
  {
    id: 'town',
    name: 'Harbour town',
    text: 'The town has a market today. You can stay for one night.',
    picks: [
      { name: 'Rest', fx: { lives: 4 } },
      { name: 'Work at the market', fx: { gold: 75 } },
    ],
  },
  {
    id: 'armoury',
    name: 'Empty armoury',
    text: 'The soldiers have left. The ship has room for one crate.',
    picks: [
      { name: 'The small crate', fx: { gift: 'any' } },
      { name: 'The big crate', fx: { tower: 1 } },
    ],
  },
  {
    id: 'collector',
    name: 'Collector',
    text: 'They buy old towers for their garden, and sell gifts.',
    picks: [
      { name: 'Sell your weakest tower', fx: { lose: 1, gold: 110 } },
      { name: 'Buy a gift', fx: { gold: -70, gift: 'any' } },
    ],
  },
];

globalThis.Voyage = (() => {
  const KEY = 'lanternhold.voyage',
    V = VOYAGE,
    FIGHTS = ['fight', 'hard', 'boss'],
    HOME = { hearthrock: 'warden', saltmarsh: 'tidemother', cinderpeak: 'kiln', thornwood: 'briar', throne: 'king' },
    TWISTS = ['tailwind', 'ironclad', 'fogbound', 'migration', 'tarfall', 'undermined', 'moonless', 'pedigree'],
    round5 = (n) => 5 * Math.round(n / 5),
    isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o),
    num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d),
    dice = (...n) => {
      let s = 0x9e3779b9;
      for (const v of n) s = Math.imul(s ^ (v >>> 0), 0x5bd1e995) ^ (s >>> 13);
      const r = makeRng(s >>> 0 || 1);
      r();
      return r;
    },
    one = (rng, l) => l[Math.floor(rng() * l.length)],
    mix = (rng, l) => {
      const a = l.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
  let state,
    made = null, // the chart of the state
    hold = null, // the towers still on board during a fight
    game = null;

  // What the levels up to this one change, together.
  function rules(level) {
    const out = { hp: 1, lives: 20, price: 1, boss: 1, twist: false };
    for (const l of VOYAGE_LEVELS.slice(0, level)) for (const k in out) if (k in l) out[k] = l[k];
    return out;
  }

  // ---------- towers as cargo ----------
  // { k, n, f, m, t, s, x, d, q, e, c, r }: kind, upgrades, fusion, target, gold in it, kills, damage, rank, and where it last stood.
  const pack = (t) => ({
    k: t.key,
    n: t.nodes.slice(),
    f: t.fused || null,
    m: t.merge || null,
    t: t.target || null,
    s: t.spent,
    x: t.kills || 0,
    d: Math.round(t.dmgTotal || 0),
    q: t.rank || 0,
    e: t.xp || 0,
    c: t.c,
    r: t.r,
  });
  const worth = (k, n) => n.reduce((a, id) => a + nodeCost({ baseCost: TOWERS[k].baseCost }, id), TOWERS[k].baseCost);
  const crate = (k, n) => ({ k, n, f: null, m: null, t: null, s: worth(k, n), x: 0, d: 0, q: 0, e: 0, c: -9, r: -9 });
  // n upgrades: the first, then along one branch.
  const nodesFor = (rng, k, n) => {
    const b = one(rng, ['A', 'B', 'C']);
    return ['R', b + '2', b + '3', b + '4'].slice(0, n);
  };
  const nameOf = (o) => (o.f && o.f.name ? o.f.name : TOWERS[o.k].name);
  // The next upgrades of a tower on board.
  const nextOf = (o) => availableNodes({ key: o.k, nodes: o.n });
  // n different kinds, those the player has few of first, so that a choice opens something new.
  function drawTowers(rng, n, ups) {
    const have = {};
    for (const o of state ? state.hold : []) have[o.k] = (have[o.k] || 0) + 1;
    const bag = mix(rng, TOWER_ORDER).filter(
      (k) => k !== 'beacon' || (state && state.hold.length >= 3 && !have.beacon),
    );
    bag.sort((a, b) => Math.min(2, have[a] || 0) - Math.min(2, have[b] || 0));
    const top = bag.slice(0, n + 1);
    return mix(rng, top)
      .slice(0, n)
      .map((k) => crate(k, nodesFor(rng, k, ups)));
  }

  // ---------- gifts without a fight ----------
  // boons.js asks a game about its towers. Between two fights this stands in for one: the towers as they stood last.
  function stand() {
    const g = Object.create(IsoGame.prototype),
      own = state.gifts.map((id) => BOONS.find((b) => b.id === id)).filter(Boolean);
    Object.assign(g, {
      mapSeed: state.seed,
      offerN: state.offers,
      mods: freshMods(),
      boons: own,
      lives: state.lives,
      maxLives: state.max,
      wave: 1,
      ruins: [{ level: 0 }],
      choosing: null,
      over: false,
    });
    g.towers = state.hold.map((o) => {
      const t = { key: o.k, def: TOWERS[o.k], nodes: o.n, fused: o.f, kills: o.x, rank: o.q, c: o.c, r: o.r };
      t.eff = effectiveStats(t, WEATHER.clear);
      return t;
    });
    return g;
  }
  function drawGifts(n, rare) {
    const g = stand(),
      own = (b) => state.gifts.includes(b.id) && !b.again,
      from = BOONS.filter((b) => !own(b) && (!rare || b.rarity !== 'common')),
      l = g.drawBoons(n, from.length >= n ? from : BOONS);
    state.offers = g.offerN;
    return l.map((b) => b.id);
  }
  function takeGift(id) {
    const b = BOONS.find((o) => o.id === id);
    if (!b) return;
    state.gifts.push(id);
    if (id !== 'spentCandle') return; // the one that does its work the moment it is taken
    state.lives = Math.max(1, state.lives - GIFT.candle.lives);
    state.gold += GIFT.candle.gold;
  }

  // ---------- the chart ----------
  const BAG = [
    () => ['fight', 'fight'],
    () => ['fight', 'fight', 'event'],
    () => ['hard', 'fight', 'event'],
    (r) => ['merchant', 'fight', r() < 0.5 ? 'event' : 'rest'],
    (r) => ['hard', 'fight', r() < 0.5 ? 'event' : 'fight'],
    () => ['rest', 'merchant'],
    () => ['boss'],
  ];
  function chart(seed, level = 1) {
    const rng = dice(seed, 77),
      R = rules(level),
      isles = Object.keys(HOME),
      events = mix(rng, VOYAGE_EVENTS),
      stops = [],
      steps = BAG.map((bag, step) => {
        let prizes = [];
        const near = stops.filter((o) => o.step === step - 1).map((o) => o.biome),
          lands = mix(rng, isles).sort((a, b) => near.includes(a) - near.includes(b));
        return mix(rng, bag(rng)).map((kind, lane) => {
          const o = { id: stops.length, step, lane, kind, to: [] };
          stops.push(o);
          if (kind === 'event') {
            const e = events.pop();
            o.event = e.id;
            o.crate = pickCrate(rng, step, e);
          }
          if (!FIGHTS.includes(kind)) return o;
          o.biome = lands.shift();
          o.seed = Math.floor(rng() * 0xffffffff) >>> 0;
          o.waves = V.waves[kind];
          o.from = V.from[step];
          o.twists = kind === 'hard' || (R.twist && kind === 'fight') ? [one(rng, TWISTS)] : [];
          if (kind === 'boss') o.boss = HOME[o.biome];
          if (!prizes.length) prizes = step ? mix(rng, ['gift', 'tower', 'gold']) : mix(rng, ['gift', 'tower']);
          if (kind === 'fight') {
            const p = prizes.shift();
            o.reward =
              p === 'gold' ? { gold: V.prize(step) } : p === 'gift' ? { gift: 'any' } : { tower: step > 2 ? 2 : 1 };
          } else o.reward = kind === 'hard' ? { gift: 'rare', gold: V.hardPrize(step) } : {};
          return o;
        });
      });
    // Two ways on from every stop where there are two to choose from, never past a neighbour.
    for (let s = 0; s + 1 < steps.length; s++) {
      const to = steps[s + 1],
        n = to.length;
      steps[s].forEach((o, i) => {
        const at = steps[s].length > 1 ? Math.round((i * (n - 1)) / (steps[s].length - 1)) : 0;
        let l =
          n < 3
            ? to.map((_, k) => k)
            : at === 0
              ? [0, 1]
              : at === n - 1
                ? [n - 2, n - 1]
                : one(rng, [
                    [0, 1],
                    [1, 2],
                    [0, 1, 2],
                  ]);
        if (n === 3 && steps[s].length === 2) l = i ? [1, 2] : [0, 1];
        o.to = l.map((k) => to[k].id);
      });
    }
    return { seed, level, steps, stops };
  }
  const pickCrate = (rng, step, e) => {
    const n = Math.max(0, ...e.picks.map((p) => p.fx.tower || 0));
    if (!n) return null;
    const k = one(rng, TOWER_ORDER.slice(0, 6));
    return { k, n: nodesFor(rng, k, Math.min(3, n + (step > 3 ? 1 : 0))) };
  };
  const byId = (id) => (made && made.stops[id]) || null;
  // Gold in an event grows with the step.
  const goldAt = (n, step) => round5(n * (0.8 + 0.2 * step));

  // What an event's choice does at this stop, in numbers: { lives, gold, crate, gift, train, lose, next }.
  function choices(stop) {
    const e = VOYAGE_EVENTS.find((o) => o.id === stop.event);
    return e.picks.map((p) => {
      const f = p.fx,
        fx = {};
      if (f.lives) fx.lives = f.lives;
      if (f.gold) fx.gold = goldAt(f.gold, stop.step);
      if (f.tower) fx.crate = stop.crate;
      if (f.next) fx.next = { hp: f.next.hp, gold: goldAt(f.next.gold, stop.step) };
      for (const k of ['gift', 'train', 'lose']) if (f[k]) fx[k] = f[k];
      return { name: p.name, fx };
    });
  }
  // The same as short lines: [{ icon, text, good }]. good: false for what it costs.
  function say(fx) {
    const out = [],
      n = (v, a, b) => `${v} ${v === 1 ? a : b}`;
    if (fx.lose) out.push({ icon: 'tower', text: 'Lose your weakest tower', good: false });
    if (fx.lives)
      out.push({
        icon: 'heart',
        text: `${fx.lives > 0 ? '+' : '-'}${n(Math.abs(fx.lives), 'life', 'lives')}`,
        good: fx.lives > 0,
      });
    if (fx.gold)
      out.push({ icon: 'coin', text: `${fx.gold > 0 ? '+' : '-'}${Math.abs(fx.gold)} gold`, good: fx.gold > 0 });
    if (fx.crate) out.push({ icon: 'tower', text: crateName(fx.crate), good: true });
    if (fx.tower)
      out.push({ icon: 'tower', text: `Choose 1 of 3 towers with ${n(fx.tower, 'upgrade', 'upgrades')}`, good: true });
    if (fx.gift)
      out.push({ icon: 'star', text: `Choose 1 of 3 ${fx.gift === 'rare' ? 'rare ' : ''}gifts`, good: true });
    if (fx.train) out.push({ icon: 'hammer', text: 'One upgrade for a tower on board', good: true });
    if (fx.next) {
      out.push({
        icon: 'skull',
        text: `Next fight: foes have ${Math.round((fx.next.hp - 1) * 100)}% more health`,
        good: false,
      });
      out.push({ icon: 'coin', text: `+${fx.next.gold} gold when you win it`, good: true });
    }
    return out;
  }
  const topNode = (o) => (o.n.length ? TREES[o.k][o.n[o.n.length - 1]].name : '');
  const crateName = (o) => `${nameOf(o)} tower${o.n.length ? ` with ${topNode(o)}` : ''}`;
  // Why a choice cannot be taken, or ''.
  function refuse(fx) {
    if (fx.gold < 0 && state.gold < -fx.gold) return `${-fx.gold - state.gold} gold short`;
    if (fx.lives < 0 && state.lives <= -fx.lives) return 'Not enough lives';
    if (fx.lose && !state.hold.length) return 'No tower on board';
    if (fx.train && !state.hold.some((o) => nextOf(o).length)) return 'No tower to upgrade';
    if (fx.lives > 0 && !(fx.gold > 0) && state.lives >= state.max && Object.keys(fx).length === 1)
      return 'You have all your lives';
    return '';
  }

  // ---------- the state ----------
  const blank = (seed, level) => {
    const R = rules(level);
    return {
      v: 1,
      seed,
      level,
      at: null, // the stop the ship is at
      path: [], // ids of all stops so far
      stage: 'sail', // 'sail': choose the next stop. 'fight', 'todo': still busy at this one. 'won', 'lost': over
      todo: [],
      lives: R.lives,
      max: R.lives,
      gold: V.gold,
      gifts: [],
      done: {}, // what the gifts did, see runStats.gifts
      hold: [],
      next: null, // { hp, gold } for the next fight
      offers: 0,
      tally: { kills: 0, waves: 0, fights: 0, ms: 0, earned: 0 },
      stood: null, // what stood in the home village at the start
      news: null, // the last fight, for the page: { won, lives, kills, wave, prize, village: [ids of what is new since the start] }
    };
  };
  // A choice that was saved, with everything it needs.
  const known = (id) => BOONS.some((b) => b.id === id),
    tower = (q) => isObj(q) && TOWERS[q.k] && Array.isArray(q.n);
  function whole(p, at) {
    if (!isObj(p)) return false;
    if (p.kind === 'gift' || p.kind === 'tower')
      return Array.isArray(p.picks) && p.picks.length > 0 && p.picks.every(p.kind === 'gift' ? known : tower);
    if (p.kind === 'merchant')
      return (
        Array.isArray(p.items) &&
        p.items.every((it) => isObj(it) && it.cost >= 0 && (known(it.gift) || tower(it.crate) || it.lives > 0))
      );
    return p.kind === 'train' || (!!at && at.kind === p.kind);
  }
  function check(s) {
    if (!isObj(s) || s.v !== 1 || !(s.seed >= 0) || !(s.level >= 1) || !Array.isArray(s.path)) return null;
    const o = Object.assign(blank(s.seed >>> 0, Math.min(VOYAGE_LEVELS.length, Math.floor(s.level))), s);
    o.level = Math.min(VOYAGE_LEVELS.length, Math.floor(s.level));
    o.lives = Math.max(0, num(s.lives, o.max));
    o.gold = Math.max(0, num(s.gold));
    o.gifts = (Array.isArray(s.gifts) ? s.gifts : []).filter(known);
    o.hold = (Array.isArray(s.hold) ? s.hold : []).filter(tower);
    for (const q of o.hold) q.n = q.n.filter((id) => TREES[q.k][id]);
    const c = chart(o.seed, o.level);
    o.todo = (Array.isArray(s.todo) ? s.todo : []).filter((p) => whole(p, c.stops[o.at]));
    for (const k of ['tally', 'done']) if (!isObj(o[k])) o[k] = blank(0, 1)[k];
    if (!o.path.every((id) => c.stops[id]) || (o.at !== null && !c.stops[o.at])) return null;
    if (o.stage === 'fight' && !(o.at !== null && FIGHTS.includes(c.stops[o.at].kind))) return null;
    if (o.stage === 'todo' && !o.todo.length) o.stage = 'sail';
    made = c;
    return o;
  }
  function load() {
    if (state !== undefined) return state;
    state = null;
    try {
      const s = globalThis.localStorage && localStorage.getItem(KEY);
      if (s) state = check(JSON.parse(s));
    } catch (_) {
      state = null; // an unreadable voyage is no voyage
    }
    return state;
  }
  function save() {
    try {
      if (state) globalThis.localStorage?.setItem(KEY, JSON.stringify(state));
      else globalThis.localStorage?.removeItem(KEY);
    } catch (_) {
      /* without storage it lasts as long as the page */
    }
  }
  function start({ seed, level = 1 } = {}) {
    level = Math.max(1, Math.min(VOYAGE_LEVELS.length, Math.floor(level)));
    seed = (seed ?? Math.random() * 0xffffffff) >>> 0;
    state = blank(seed, level);
    state.stood = Village.built();
    made = chart(seed, level);
    save();
    return state;
  }

  // ---------- sailing ----------
  function open() {
    if (!load() || state.stage !== 'sail') return [];
    return state.at === null ? made.steps[0].map((o) => o.id) : made.stops[state.at].to.slice();
  }
  function go(id) {
    if (!open().includes(id)) return false;
    const o = byId(id);
    state.at = id;
    state.path.push(id);
    state.news = null;
    if (FIGHTS.includes(o.kind)) state.stage = 'fight';
    else {
      state.stage = 'todo';
      state.todo = [o.kind === 'merchant' ? stock(o) : { kind: o.kind }];
    }
    save();
    return state.stage === 'fight';
  }
  function stock(o) {
    const rng = dice(state.seed, o.id, 5),
      P = V.merchant,
      k = rules(state.level).price,
      cost = (n) => round5(n * k),
      items = drawGifts(2).map((id) => ({ gift: id, cost: cost(P.gift[BOONS.find((b) => b.id === id).rarity]) }));
    const t = drawTowers(rng, 1, o.step > 3 ? 3 : 2)[0];
    items.push({ crate: t, cost: cost(t.s * P.tower) });
    items.push({ lives: P.mend, cost: cost(P.repair) });
    return { kind: 'merchant', items };
  }

  // ---------- deciding ----------
  const todo = () => (load() && state.stage === 'todo' && state.todo[0]) || null;
  // Hands out what fx holds; what asks for a choice of its own goes to the front of the list.
  function give(fx) {
    const more = [];
    if (fx.lose && state.hold.length) state.hold.splice(state.hold.indexOf(weakest()), 1);
    if (fx.lives) state.lives = Math.max(1, Math.min(state.max, state.lives + fx.lives));
    if (fx.gold) state.gold = Math.max(0, state.gold + fx.gold);
    if (fx.crate) state.hold.push(crate(fx.crate.k, fx.crate.n));
    if (fx.next) state.next = fx.next;
    if (fx.tower) more.push({ kind: 'tower', picks: drawTowers(dice(state.seed, state.at, 11), 3, fx.tower) });
    if (fx.gift) more.push({ kind: 'gift', picks: drawGifts(3, fx.gift === 'rare') });
    if (fx.train) more.push({ kind: 'train' });
    state.todo.unshift(...more);
  }
  const weakest = () => state.hold.reduce((a, b) => (b.s < a.s ? b : a), state.hold[0]);
  const REST = [
    { name: 'Repair the ship', fx: { lives: V.rest } },
    { name: 'Work on a tower', fx: { train: 1 } },
  ];
  // The choices of an event or a rest: [{ name, fx, off }]. off: why not, or ''.
  function picks() {
    const p = todo();
    if (!p || (p.kind !== 'event' && p.kind !== 'rest')) return [];
    const l = p.kind === 'rest' ? REST : choices(byId(state.at));
    return l.map((c) => ({ ...c, off: refuse(c.fx) }));
  }
  function pick(i, j) {
    const p = todo();
    if (!p) return false;
    const done = () => {
      state.todo.splice(state.todo.indexOf(p), 1);
    };
    if (p.kind === 'merchant') {
      const it = p.items[i];
      if (i >= 0) {
        if (!it || it.sold || state.gold < it.cost || (it.lives && state.lives >= state.max)) return false;
        state.gold -= it.cost;
        it.sold = true;
        if (it.gift) takeGift(it.gift);
        else give({ crate: it.crate, lives: it.lives });
      } else done();
    } else if (p.kind === 'gift' || p.kind === 'tower') {
      if (i >= p.picks.length) return false;
      done();
      if (i >= 0) p.kind === 'gift' ? takeGift(p.picks[i]) : state.hold.push(p.picks[i]);
    } else if (p.kind === 'train') {
      const o = state.hold[i];
      if (i >= 0 && (!o || !nextOf(o).includes(j))) return false;
      done();
      if (o) {
        o.s += nodeCost({ baseCost: TOWERS[o.k].baseCost }, j);
        o.n.push(j);
      }
    } else {
      const c = picks()[i];
      if (c ? c.off : picks().some((q) => !q.off)) return false; // only a stop with nothing to take can be left without
      done();
      if (c) give(c.fx);
    }
    if (!state.todo.length) state.stage = 'sail';
    save();
    return true;
  }

  // ---------- a fight ----------
  const SEASON = [0, 0, 1, 1, 2, 2, 3];
  function runOf(o) {
    const R = rules(state ? state.level : 1),
      next = (state && state.next) || null;
    return {
      mode: 'voyage',
      island: o.biome,
      biome: o.biome,
      difficulty: 'keeper',
      seed: o.seed,
      waves: o.waves,
      twists: o.twists.slice(),
      season: SEASON[o.step],
      // for waves.js: where on the way this fight is, and what is in its last wave
      leg: {
        from: o.from,
        hp: V.tough[o.kind] * R.hp * (next ? next.hp : 1),
        boss: o.boss || null,
        bossHp: R.boss,
        champion: o.kind === 'hard',
      },
    };
  }
  function fight() {
    if (!load() || state.stage !== 'fight') return null;
    return Saga.setRun(runOf(byId(state.at)));
  }
  // Which foes come, for the card: { foes: [types, the most first], champion: name or '', boss: id or null }. Leaves the running waves as they are.
  function foes(o) {
    const was = { ...Waves },
      run = globalThis.Run,
      total = TOTAL_WAVES,
      n = {};
    let champion = '';
    Object.assign(Waves, { defs: new Map(), queues: new Map(), views: new Map() });
    try {
      globalThis.Run = runOf(o);
      setupRun(o.seed);
      for (let w = 1; w <= o.waves; w++) {
        const d = waveAt(w);
        for (const g of d.groups) n[g.type] = (n[g.type] || 0) + g.n * THREAT_COST[g.type];
        if (d.champion && d.champion.type) champion = `${d.champion.name}, a big ${ENEMY_NAMES[d.champion.type]}`;
      }
    } finally {
      globalThis.Run = run;
      TOTAL_WAVES = total;
      Object.assign(Waves, was);
    }
    return { foes: Object.keys(n).sort((a, b) => n[b] - n[a]), champion, boss: o.boss || null };
  }

  const spare = (k) => {
    if (!hold) return 0;
    let n = 0;
    for (const o of hold) if (o.k === k) n++;
    return n;
  };
  function attach(g) {
    if (!load() || state.stage !== 'fight') return;
    game = g;
    hold = state.hold.map((o) => ({ ...o, n: o.n.slice() }));
    g.maxLives = state.max;
    g.lives = Math.min(state.max, state.lives);
    g.gold = state.gold;
    g.offerN = state.offers;
    const mine = () => game === g && hold;
    // The first tower of a kind comes out of the hold as long as there is one: the best first.
    g.listen('td:build', ({ t }) => {
      const l = mine() ? hold.filter((o) => o.k === t.key) : [];
      if (!l.length) return;
      const o = l.reduce((a, b) => (b.s > a.s ? b : a));
      hold.splice(hold.indexOf(o), 1);
      Object.assign(t, {
        nodes: o.n.slice(),
        stats: computeStats(t.def, o.n),
        fused: o.f,
        merge: o.m,
        spent: o.s,
        kills: num(o.x),
        dmgTotal: num(o.d),
        rank: num(o.q),
        xp: num(o.e),
        cargo: o,
      });
      if (o.t) t.target = o.t;
      g.refreshEff(t);
      g.refreshBuffs();
    });
    g.listen('td:sell', ({ t, full }) => {
      if (!full || !t.cargo || !mine()) return; // undone: it goes back on board, and its worth was never paid
      g.gold -= t.cargo.s;
      hold.push(t.cargo);
    });
    // Lives lost stay lost, also when the page is closed in the middle of a fight.
    const keep = () => {
      if (!g.saga.record || g.over || g.lives <= 0) return;
      state.lives = Math.min(state.max, g.lives);
      save();
    };
    g.listen('td:leak', keep);
    g.listen('td:waveClear', keep);
    g.events.once('shutdown', () => {
      if (game === g) game = hold = null;
    });
  }
  // The gifts, on the first frame, when everything they touch is there (called by saga.js where a saved run is put back).
  function board(g) {
    if (game !== g) return;
    g.saga.restoring = g.restoring = true;
    g.showMsg = () => {};
    try {
      for (const id of state.gifts) g.takeBoon(id, true);
    } finally {
      delete g.showMsg;
      g.saga.restoring = g.restoring = false;
    }
    g.runStats.gifts = JSON.parse(JSON.stringify(state.done));
    g.refreshHud?.();
    g.refreshPanel?.();
    if (hold.length)
      g.showMsg(
        `${hold.length === 1 ? 'Your tower is' : `Your ${hold.length} towers are`} on board. Placing ${hold.length === 1 ? 'it' : 'them'} costs nothing.`,
        5000,
      );
  }

  function finish(g, stats) {
    const o = byId(state.at),
      won = !!stats.won,
      T = state.tally,
      res = {
        mode: 'voyage',
        won,
        story: [],
        unlocked: [],
        achievements: [],
        goals: [],
        embers: 0,
        newStars: 0,
        score: 0,
      };
    if (state.stage !== 'fight') return res;
    T.kills += num(stats.kills);
    T.waves += won ? stats.wave : Math.max(0, stats.wave - 1);
    T.ms += num(stats.ms);
    T.earned += num(stats.earned);
    state.done = JSON.parse(JSON.stringify(g.runStats.gifts || {}));
    state.offers = num(g.offerN);
    state.news = { won, kills: num(stats.kills), wave: stats.wave, lives: g.lives, got: 0 };
    if (won) {
      T.fights++;
      state.lives = Math.min(state.max, g.lives);
      const all = g.towers
          .map(pack)
          .concat(hold || [])
          .sort((a, b) => b.s - a.s),
        left = all.splice(V.room);
      state.hold = all;
      state.news.sold = left.length;
      state.news.soldFor = Math.round(left.reduce((a, o) => a + o.s, 0));
      state.gold = Math.max(0, Math.round(g.gold)) + state.news.soldFor;
      const prize = num(o.reward.gold) + (state.next ? state.next.gold : 0);
      state.next = null;
      state.news.got = prize;
      state.todo = [];
      if (o.kind === 'boss') state.stage = 'won';
      else {
        give({ ...o.reward, gold: prize });
        state.stage = state.todo.length ? 'todo' : 'sail';
      }
    } else {
      state.lives = 0;
      state.stage = 'lost';
    }
    hold = null;
    if (g.saga.record)
      res.embers = Saga.voyaged({
        won: state.stage === 'won',
        over: state.stage !== 'todo' && state.stage !== 'sail',
        level: state.level,
        step: o.step + (won ? 1 : 0),
        kills: num(stats.kills),
      });
    state.news.embers = res.embers;
    if (g.saga.record) {
      res.village = Village.news(Array.isArray(state.stood) ? state.stood : g.saga.villageBefore);
      state.news.village = res.village.built.map((s) => s.id);
    }
    save();
    return res;
  }

  return {
    KEY,
    FIGHTS,
    get state() {
      return load();
    },
    get map() {
      return load() ? made : null;
    },
    get busy() {
      return !!load() && !['won', 'lost'].includes(state.stage);
    },
    stop: byId,
    rules,
    chart,
    start,
    drop() {
      state = null;
      made = null;
      save();
    },
    reload() {
      state = undefined;
      return load();
    },
    open,
    go,
    todo,
    picks,
    pick,
    choices,
    say,
    crateName,
    topNode,
    nameOf,
    nextOf,
    fight,
    foes,
    attach,
    board,
    finish,
    spare,
  };
})();
