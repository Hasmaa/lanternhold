// The shell's one door to the campaign: Saga, Run, Profile, Story and Codex (saga.js, story_data.js, codex_data.js).
// Nothing else in the shell calls them, so a changed name is mended here. When they are missing, a small stand-in
// (kept for this session only) lets every screen be opened and tested. Owner: shell. No drawing here.
'use strict';

globalThis.SagaLink = (() => {
  const G = globalThis,
    S = () => G.Saga,
    P = () => G.Profile,
    list = (v) => (Array.isArray(v) ? v : v ? Object.keys(v) : []);
  const get = (fn, d) => {
    try {
      const v = fn();
      return v === undefined || v === null ? d : v;
    } catch (e) {
      console.error(e);
      return d;
    }
  };
  const IDS = ['hearthrock', 'saltmarsh', 'cinderpeak', 'thornwood', 'throne'];

  // ---------- the stand-in ----------
  const T0 = {
    isles: [
      ['hearthrock', 'Hearthrock', 'Home', 'warden', 'One hill, one keep, one road.'],
      ['saltmarsh', 'Saltmarsh', 'Where the tide is late', 'tidemother', 'A marsh with a small town on stilts.'],
      ['cinderpeak', 'Cinderpeak', 'The volcano', 'kiln', 'A volcano that people live on.'],
      ['thornwood', 'Thornwood', 'Two roads, one shadow', 'briar', 'A dark forest with two roads through it.'],
      [
        'throne',
        'The Hollow Throne',
        'Forty winters',
        'king',
        "The King's island. It has been winter there for forty years.",
      ],
    ],
    diff: [
      ['story', 'Story', 'Easy. Foes are softer and slower.'],
      ['keeper', 'Keeper', 'The normal difficulty.'],
      ['hollow', 'Hollow', 'Hard. Foes are tougher, and mistakes cost more.'],
    ],
    cast: {
      lumen: 'Lumen',
      wren: 'Wren',
      bram: 'Bram',
      isolde: 'Isolde',
      cinder: 'Cinder',
      tamsin: 'Tamsin',
      moss: 'Old Moss',
      king: 'The Hollow King',
    },
    perks: [
      ['hearth', 'Lost Property', 'A foe that gets through still drops its gold.'],
      ['hearth', 'Swept Step', 'A season without a leak mends two lives.'],
      ['workshop', 'First Stone', 'The first tower you build is paid back.'],
      ['workshop', 'Good Company', 'The first reaction of each kind in a wave pays a few coins.'],
      ['lantern', 'Early Riser', 'Calling a wave early also takes time off every ability.'],
      ['lantern', 'Last Light', 'With five lives or fewer, abilities recharge twice as fast.'],
    ].map(([branch, name, text], i) => ({
      id: 'p' + i,
      branch,
      row: 1 + (i % 2),
      cost: 1 + (i % 2),
      needs: i % 2 ? ['p' + (i - 1)] : [],
      name,
      text,
      lore: '',
      icon: 'star',
    })),
    stars: {},
    bought: [],
    unlock: false,
  };
  const real = () => !!(S() && P());
  const all = () => !!(G.TDSettings && TDSettings.get('unlockAll'));

  // ---------- islands ----------
  // Foes a card may promise before the wave tables say so themselves.
  const FOES = {
    hearthrock: ['grunt', 'runner', 'shield', 'tank', 'healer'],
    saltmarsh: ['flyer', 'splitter', 'swarm', 'healer'],
    cinderpeak: ['digger', 'sapper', 'tank', 'herald'],
    thornwood: ['wraith', 'splitter', 'digger', 'swarm'],
    throne: ['wraith', 'sapper', 'herald', 'tank'],
  };
  const BOSS = {
    warden: 'The Warden',
    tidemother: 'The Tidemother',
    kiln: 'The Kiln Giant',
    briar: 'The Briar Queen',
    king: 'The Hollow King',
  };
  const FOE_NAME = {
    grunt: 'Goblin',
    runner: 'Runner',
    tank: 'Brute',
    shield: 'Shieldbearer',
    swarm: 'Biter',
    healer: 'Mender',
    boss: 'Boss',
    flyer: 'Gloomwing',
    digger: 'Burrower',
    splitter: 'Tar Slime',
    slimelet: 'Slimelet',
    herald: 'Standard-bearer',
    sapper: 'Sapper',
    wraith: 'Hollow Shade',
  };
  const foeName = (id) =>
    get(() => G.Codex && G.Codex.get && (G.Codex.get('foes', id) || {}).name, null) ||
    get(() => (typeof ENEMIES !== 'undefined' && ENEMIES[id] ? ENEMIES[id].name : null), null) ||
    FOE_NAME[id] ||
    cap(id);
  const cap = (s) => {
    s = String(s || '')
      .replace(/[-_]/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const stars = (id, d) =>
    real()
      ? get(() => P().stars(id, d), 0)
      : d
        ? (T0.stars[id] || {})[d] || 0
        : Math.max(0, ...Object.values(T0.stars[id] || {}));
  const unlocked = () =>
    real()
      ? get(() => P().unlocked, {})
      : (() => {
          const u = {
            islands: [],
            endless: [],
            difficulties: {},
            daily: all() || stars('hearthrock') > 0,
            towers: ['archer', 'cannon', 'frost', 'fire', 'lightning'],
            abilities: ['meteor', 'nova'],
          };
          let open = true;
          for (const id of IDS) {
            if (open || all()) u.islands.push(id);
            open = stars(id) > 0;
            if (open || all()) u.endless.push(id);
            u.difficulties[id] = open || all() ? ['story', 'keeper', 'hollow'] : ['story', 'keeper'];
          }
          return u;
        })();

  const L = {
    IDS,
    real,
    foeName,
    cap,
    stars,
    unlocked,
    bossName: (id) =>
      get(() => G.Codex && G.Codex.get && (G.Codex.get('bosses', id) || {}).name, null) || BOSS[id] || cap(id),
    // [{ id, n, name, epithet, text, boss, foes, open, lit, stars, best }], in the order of the tale.
    islands() {
      const u = unlocked(),
        from = real()
          ? S().ISLANDS
          : T0.isles.map(([id, name, epithet, boss, text], i) => ({
              id,
              n: i + 1,
              name,
              epithet,
              boss,
              text,
              gives: [],
            }));
      return from.map((o, i) => {
        const n = stars(o.id);
        return {
          ...o,
          n: o.n || i + 1,
          foes: o.foes || get(() => G.WAVE_FOES && G.WAVE_FOES[o.id], null) || FOES[o.id] || [],
          open: u.islands.includes(o.id),
          lit: n > 0,
          stars: n,
          best: get(() => P() && P().get().best[o.id], {}),
        };
      });
    },
    island: (id) => L.islands().find((o) => o.id === id) || L.islands()[0],
    // [{ id, name, text, open }]
    difficulties(island) {
      const u = unlocked().difficulties[island] || ['story', 'keeper'];
      return ['story', 'keeper', 'hollow'].map((id, i) => ({
        id,
        ...(real() && S().DIFFICULTIES[id] ? S().DIFFICULTIES[id] : { name: T0.diff[i][1], text: T0.diff[i][2] }),
        open: u.includes(id),
      }));
    },
    lastDifficulty: () => get(() => (P() ? P().get().last.difficulty : 'keeper'), 'keeper'),
    next: () =>
      real()
        ? get(() => S().nextIsland(), 'hearthrock')
        : IDS.find((id) => unlocked().islands.includes(id) && !stars(id)) || 'throne',
    totalStars: () => IDS.reduce((n, id) => n + stars(id), 0),
    // Nobody has played here yet.
    fresh: () => !L.saved() && !L.totalStars() && (!real() || !get(() => P().get().counters.runs, 0)),

    // ---------- runs ----------
    // The run in progress as { mode, island, difficulty, twists, waves }.
    run: () => {
      const R = G.Run || {};
      return {
        mode: R.mode || 'campaign',
        island: R.island || 'hearthrock',
        biome: R.biome || R.island || 'hearthrock',
        difficulty: R.difficulty || 'keeper',
        twists: list(R.twists),
        waves: R.waves || 12,
        day: R.day || null,
      };
    },
    saved: () => (real() ? get(() => S().savedRun(), null) : null),
    // Sets up a run; the caller then starts the IsoGame scene. false when it is still locked.
    start(o) {
      if (real()) return !!get(() => S().startRun(o), null);
      G.Run = Object.assign(
        G.Run || {},
        { mode: 'campaign', difficulty: 'keeper', waves: 12, seed: null, perks: {}, twists: [] },
        o,
        { biome: o.island || 'hearthrock' },
      );
      return true;
    },
    resume: () => (real() ? !!get(() => S().resumeRun(), null) : false),
    drop: () => {
      if (real()) get(() => S().dropRun());
    },
    // Plays the run on screen once more, from its beginning.
    again() {
      const r = L.run();
      return L.start({ mode: r.mode, island: r.island, difficulty: r.difficulty });
    },

    // ---------- endless and daily ----------
    daily() {
      const u = unlocked();
      if (!real())
        return {
          key: 'today',
          biome: 'hearthrock',
          name: 'Hearthrock',
          twists: [{ name: 'Long Winter', text: 'Every season is cold.' }],
          record: null,
          open: !!u.daily,
          endsIn: 5 * 36e5,
        };
      const d = get(() => S().daily(), { twists: [], biome: 'hearthrock' });
      return {
        ...d,
        name: L.island(d.biome).name,
        twists: d.twists.map((id) => get(() => S().twist(id), null) || { id, name: cap(id), text: '' }),
        open: !!u.daily,
        endsIn: get(() => S().dailyEndsIn(), 0),
      };
    },
    endless() {
      const u = unlocked(),
        best = {};
      for (const id of IDS) best[id] = get(() => P() && P().get().endless[id], null);
      return { open: u.endless, best };
    },

    // ---------- the Almanac ----------
    embers: () =>
      real()
        ? get(() => P().embers, 0)
        : Math.max(0, L.totalStars() - T0.bought.reduce((n, id) => n + T0.perks.find((p) => p.id === id).cost, 0)),
    embersEarned: () => (real() ? get(() => P().embersEarned, 0) : L.totalStars()),
    branches: () =>
      real()
        ? S().PERK_BRANCHES
        : [
            ['hearth', 'The Hearth', 'Gold, repairs and second chances.'],
            ['workshop', 'The Workshop', 'Towers and what they do together.'],
            ['lantern', 'The Lantern', 'Abilities, gifts and good timing.'],
          ].map(([id, name, text]) => ({ id, name, text })),
    perks() {
      if (real()) return S().PERKS.map((p) => ({ ...p, ...S().perkState(p.id) }));
      return T0.perks.map((p) => {
        const owned = T0.bought.includes(p.id),
          ok = !p.needs.length || p.needs.some((n) => T0.bought.includes(n)),
          short = p.cost - L.embers();
        return {
          ...p,
          owned,
          can: !owned && ok && short <= 0,
          reason: owned
            ? ''
            : !ok
              ? 'First: ' + p.needs.map((n) => T0.perks.find((q) => q.id === n).name).join(' or ')
              : short > 0
                ? `${short} more ember${short === 1 ? '' : 's'} needed`
                : '',
        };
      });
    },
    buy(id) {
      if (real()) return !!get(() => S().buyPerk(id), false);
      const p = L.perks().find((q) => q.id === id);
      if (!p || !p.can) return false;
      T0.bought.push(id);
      return true;
    },
    refund() {
      if (real()) get(() => S().refundPerks());
      else T0.bought = [];
    },
    // [{ id, name, text, secret, done, at, have, goal }]
    achievements: () =>
      real()
        ? get(() => S().achievements(), [])
        : [
            {
              id: 'first',
              name: 'First Light',
              text: 'Win Hearthrock.',
              secret: false,
              done: stars('hearthrock') > 0,
              at: 0,
              have: stars('hearthrock') ? 1 : 0,
              goal: 1,
            },
          ],
    achievement: (id) => L.achievements().find((a) => a.id === id) || { id, name: cap(id), text: '' },

    // ---------- the end of a run ----------
    // stats is the td:end payload. { newStars, embers, unlocked: [{ kind, id }], achievements, record, best, score, story: [scene] }
    result(stats) {
      const r = (stats && stats.saga) || (real() && S().lastResult) || null;
      if (r)
        return { newStars: 0, embers: 0, unlocked: [], achievements: [], record: false, best: null, story: [], ...r };
      const R = L.run(),
        was = stars(R.island),
        won = !!(stats && stats.won),
        unlockedNow = [];
      if (won && !real()) {
        const o = T0.stars[R.island] || (T0.stars[R.island] = {});
        o[R.difficulty] = Math.max(o[R.difficulty] || 0, stats.stars);
        const i = IDS.indexOf(R.island);
        if (!was && IDS[i + 1]) unlockedNow.push({ kind: 'island', id: IDS[i + 1] });
      }
      return {
        mode: R.mode,
        island: R.island,
        difficulty: R.difficulty,
        won,
        stars: stats ? stats.stars : 0,
        newStars: Math.max(0, stars(R.island) - was),
        embers: Math.max(0, stars(R.island) - was),
        unlocked: unlockedNow,
        achievements: [],
        record: !!(stats && stats.isBest),
        best: (stats && stats.best) || null,
        story: [],
        score: 0,
      };
    },
    unlockName(u) {
      return u.kind === 'island'
        ? L.island(u.id).name
        : u.kind === 'tower'
          ? (TOWERS[u.id] || {}).name || cap(u.id)
          : u.kind === 'ability'
            ? { meteor: 'Meteor', nova: 'Frost Nova', bloom: 'Verdant Snare', dawn: 'Dawnlight' }[u.id] || cap(u.id)
            : u.kind === 'endless'
              ? L.island(u.id).name
              : u.kind === 'daily'
                ? 'The daily island'
                : cap(u.id);
    },

    // ---------- words ----------
    // One scene to show: { id, kind: 'scene' | 'aside' | 'bark', lines: [{ who, name, text, mood? }] }, or null.
    say: (when, ctx) => (G.Story && Story.next ? get(() => Story.next(when, ctx || {}), null) : null),
    scene: (id) => (G.Story && Story.get ? get(() => Story.get(id), null) : null),
    // Scenes already seen: [{ id, title }]
    tales: () =>
      G.Story && Story.told
        ? get(() => Story.told(), []).map((id) => {
            const [isle, when] = String(id).split('.'),
              o = L.islands().find((q) => q.id === isle);
            return {
              id,
              title: o
                ? `${o.name}, ${{ arrive: 'arrival', victory: 'victory', defeat: 'defeat' }[when] || cap(when)}`
                : cap(isle) + (when ? ', ' + cap(when) : ''),
            };
          })
        : [],
    who(id) {
      const c = G.Story && Story.CAST && Story.CAST[id];
      return c ? { id, ...c } : { id, name: T0.cast[id] || cap(id), role: '', color: 0xffe2a0 };
    },
    cast: () => (G.Story && Story.CAST ? Object.keys(Story.CAST) : Object.keys(T0.cast)),

    // ---------- the codex ----------
    // Pages of one chapter: [{ id, name, seen, text, lore, facts: [[label, value]] }]. Codex entries win over what the rules tell.
    codex(kind) {
      const seenAll = all() || !real(),
        seen = (real() && get(() => P().seen, {})) || {},
        C = G.Codex,
        extra = (k, id) => get(() => (C && C.get ? C.get(k, id) : C && C[k] ? C[k][id] : null), null) || {};
      const page = (k, id, o) => {
        const x = extra(k, id),
          s = seen[k] || {};
        return {
          ...o,
          id,
          kind: k,
          seen: seenAll || (x.known === undefined ? !!s[id] : !!x.known),
          name: x.name || o.name || cap(id),
          text: x.text || o.text || '',
          tip: x.tip || o.tip || '',
          facts: [...(o.facts || []), ...(Array.isArray(x.facts) ? x.facts : [])],
        };
      };
      const pct = (v) => Math.round(v * 100) + '%';
      if (kind === 'foes')
        return Object.keys(ENEMIES)
          .filter((id) => id !== 'boss')
          .map((id) => {
            const d = ENEMIES[id];
            return page('foes', id, {
              name: foeName(id),
              text: '',
              facts: [
                ['Health', String(d.hp)],
                ['Pace', d.speed >= 2 ? 'Quick' : d.speed <= 0.8 ? 'Slow' : 'Steady'],
                ['Costs you', `${d.lives} ${d.lives === 1 ? 'life' : 'lives'}`],
                ['Reward', `${d.reward} gold`],
                ...(d.armor ? [['Armour', pct(d.armor)]] : []),
              ],
            });
          });
      if (kind === 'bosses') {
        const at = {};
        L.islands().forEach((o) => {
          at[o.boss] = o.name;
        });
        return Object.keys(BOSS).map((id) =>
          page('bosses', id, { name: BOSS[id], facts: at[id] ? [['Walks on', at[id]]] : [] }),
        );
      }
      if (kind === 'towers')
        return TOWER_ORDER.map((id) => {
          const d = TOWERS[id],
            u = unlocked().towers || TOWER_ORDER;
          const p = page('towers', id, {
            branches: ['A', 'B', 'C'].map((b) => ({ id: b, ...extra('branches', id + '.' + b) })).filter((b) => b.name),
            name: d.name,
            facts: [
              ['Cost', `${d.cost} gold`],
              ['Damage', String(d.base.damage || 0)],
              ['Range', `${d.base.range} tiles`],
              [
                'Kind',
                {
                  phys: 'Physical',
                  ice: 'Ice',
                  fire: 'Fire',
                  lightning: 'Lightning',
                  nature: 'Nature',
                  light: 'Light',
                }[d.type] || cap(d.type),
              ],
            ],
            nodes: TREE_OF(id),
          });
          p.seen = p.seen || u.includes(id);
          return p;
        });
      if (kind === 'fusions')
        return Object.keys(typeof MERGE_DEFS === 'undefined' ? {} : MERGE_DEFS).map((id) =>
          page('fusions', id, {
            name: MERGE_DEFS[id].name,
            text: MERGE_DEFS[id].text || '',
            parts: id.split('+'),
            facts: [
              [
                'Made of',
                id
                  .split('+')
                  .map((k) => (TOWERS[k] || {}).name || cap(k))
                  .join(' and '),
              ],
            ],
          }),
        );
      if (kind === 'islands')
        return L.islands().map((o) =>
          page('islands', o.id, {
            name: o.name,
            text: o.text,
            seenBy: o.open,
            facts: [
              ['Boss', BOSS[o.boss] || cap(o.boss)],
              ['Stars', `${o.stars} of 3`],
            ],
          }),
        );
      if (kind === 'ruins')
        return Object.keys(RUIN_KINDS).map((id) => {
          const d = RUIN_KINDS[id];
          return page('ruins', id, {
            name: d.name,
            facts: [
              ['Repair', `${d.cost[0]} gold`],
              ['Repaired', d.text(d.v[0])],
              ['Improve', `${d.cost[1]} gold`],
              ['Improved', d.text(d.v[1])],
            ],
          });
        });
      if (kind === 'cast')
        return L.cast().map((id) => {
          const w = L.who(id),
            x = extra('cast', id);
          return {
            id,
            kind,
            seen:
              seenAll ||
              ['lumen', 'wren'].includes(id) ||
              get(() => Story.told().some((s) => Story.get(s).lines.some((l) => l.who === id)), false),
            name: w.name,
            role: w.role,
            text: x.text || w.role || '',
            tip: x.tip || '',
            facts: [],
          };
        });
      return C && C.list ? get(() => C.list(kind), []).map((x) => page(kind, x.id, {})) : [];
    },

    // ---------- the profile ----------
    reset() {
      if (real()) return get(() => P().reset(), false);
      T0.stars = {};
      T0.bought = [];
      return true;
    },
    keeps: () => (real() ? get(() => P().persistent !== false, true) : false),
    standIn: T0,
  };
  // Upgrades of a tower by branch: [{ id, name, text }], in reading order.
  function TREE_OF(id) {
    const t =
      (typeof TREES !== 'undefined' && TREES[id]) ||
      (typeof TOWERS !== 'undefined' && TOWERS[id] && TOWERS[id].tree) ||
      {};
    return Object.keys(t).map((n) => ({ id: n, name: t[n].name, text: t[n].text }));
  }
  return L;
})();
