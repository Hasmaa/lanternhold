// Saga: what a run is (Run), what the player has done (Profile), and the rules that join them (Saga).
// Owner: saga. The words are in story_data.js (Story) and codex_data.js (Codex); nothing here draws anything.
// Loaded before iso.js, so it must not touch the game's own names while loading. The scene calls Saga.attach(this)
// once per run, and everything after that happens through td:* events and public fields.
//
// ---------------------------------------------------------------------------------------------------------------
// Run          { mode, island, biome, difficulty, waves, seed, perks, twists, towers, abilities, mods, resume }
//              The defaults are a normal Hearthrock run with every tower. One object for the whole session: it is
//              changed in place, so keeping a reference is safe. perks is { id: true }; twists is a list of ids.
//
// Profile      get()                       the saved record (plain data, see blank() below)
//              save()                      writes it; true when it reached the disk
//              persistent                  false when storage is blocked: the game plays on, nothing is kept
//              stars(island, difficulty?)  0..3; without a difficulty, the best of the three
//              embers                      embers free to spend; embersEarned is the total so far
//              perks                       ids of the perks bought
//              seen                        { foes: {id: true}, towers, branches, fusions, bosses, islands, seasons, weather, ... }
//              unlocked                    { islands: [], towers: [], abilities: [], difficulties: {island: []}, endless: [], daily, voyage }
//              story                       what Story has said: { id: [times, order] }
//              reset()                     forgets everything (the interface asks "are you sure?" first)
//
// Saga         ISLANDS DIFFICULTIES PERKS PERK_BRANCHES ACHIEVEMENTS EFFECTS    the tables, as lists or maps of plain data.
//                          What a difficulty or a daily twist does to the foes is in waves.js (FOE_DIFFICULTY, WAVE_TWISTS); Saga.twist(id) reads a twist's words.
//              startRun({ mode, island, difficulty, seed, date })  sets Run and forgets the unfinished run. Then start the
//                          IsoGame scene. Returns Run, or null when that island or mode is still locked.
//              savedRun()  the unfinished run for a "Continue" button, or null: { mode, island, difficulty, wave, waves,
//                          gold, lives, towers, at (ms date), ... }
//              resumeRun() sets Run from it; start IsoGame and the towers are put back. Returns Run or null.
//              dropRun()   forgets the unfinished run.
//              allows(kind, id)     kind 'tower' | 'ability' in this run, or 'island' | 'mode' in the campaign
//              mod(key)             an effect's value in this run (the perks taken into it), see EFFECTS
//              perkState(id)        { owned, can, reason }     buyPerk(id)  refundPerks()  (refunds are free)
//              startRun({ vs })     plays a challenge (score.js): the same island, seed, twists and tools. Run.vs is then { ...it, guest }.
//                          guest: the run counts for nothing in the profile and nobody tells the story. Only today's island counts
//              daily(date?)         { key, seed, biome, twists, record }: the same for everybody on that date
//              nextIsland()         the island to suggest on the chart
//              achievements()       [{ id, name, text, secret, done, at, have, goal }]
//              lastResult           what the last finished run brought (also stats.saga in td:end and showEndScreen):
//                          { mode, island, difficulty, won, stars, newStars, embers, unlocked: [{ kind, id }],
//                            achievements: [id], goals: [id] (goals.js), score, record (bool), best, story: [scene, ...] }
//              Show result.story in order after the end screen: victory or defeat first, then the epilogue when there is one.
//
// Events sent  td:story { id, kind, trigger, lines: [{ who, name, text }] }   show them one after another, never two at once
//              td:unlock { kind, id }    td:achievement { id, name, text }
//
// A voyage (voyage.js) is a run of its own kind: Run.mode 'voyage', with Run.leg for the waves. It keeps its own record and leaves the
// unfinished run of the other modes alone.
//
// Test hooks   ?island=saltmarsh ?difficulty=hollow ?mode=endless ?mode=daily ?perks=a,b ?twists=a,b set the Run from the
//              address. ?story lets the characters speak on an ?autoplay page.
// ---------------------------------------------------------------------------------------------------------------
'use strict';

(function () {
  const TOWERS_ALL = ['archer', 'cannon', 'frost', 'fire', 'lightning', 'thorn', 'beacon'];
  const ABILITIES_ALL = ['meteor', 'nova', 'bloom', 'dawn'];
  const COOLDOWNS = ['meteorCd', 'novaCd', 'bloomCd', 'dawnCd']; // ms left, counted down by abilities.js
  const DIFFICULTY_ORDER = ['story', 'keeper', 'hollow'];
  const DAY = 86400000;

  // ---------- islands ----------
  // chart: where the island sits on the sea chart, 0..1 from the top left. gives: what the first win there unlocks.
  const ISLANDS = [
    {
      id: 'hearthrock',
      n: 1,
      name: 'Hearthrock',
      epithet: 'Home',
      boss: 'warden',
      chart: { x: 0.17, y: 0.7 },
      text: 'One hill, one keep and one road. A good place to learn.',
      gives: [{ kind: 'tower', id: 'lightning' }],
    },
    {
      id: 'saltmarsh',
      n: 2,
      name: 'Saltmarsh',
      epithet: 'The marsh',
      boss: 'tidemother',
      chart: { x: 0.36, y: 0.42 },
      text: 'A marsh with a small town on stilts. The tide has been wrong since the lantern went out.',
      gives: [{ kind: 'tower', id: 'thorn' }],
    },
    {
      id: 'cinderpeak',
      n: 3,
      name: 'Cinderpeak',
      epithet: 'The volcano',
      boss: 'kiln',
      chart: { x: 0.56, y: 0.7 },
      text: 'A volcano with a town on it. Everyone left when the mountain went cold.',
      gives: [
        { kind: 'tower', id: 'beacon' },
        { kind: 'ability', id: 'bloom' },
      ],
    },
    {
      id: 'thornwood',
      n: 4,
      name: 'Thornwood',
      epithet: 'The forest',
      boss: 'briar',
      chart: { x: 0.7, y: 0.33 },
      text: 'A dark forest. Two roads go in and join before the keep.',
      gives: [{ kind: 'ability', id: 'dawn' }],
    },
    {
      id: 'throne',
      n: 5,
      name: 'The Hollow Throne',
      epithet: 'Forty winters',
      boss: 'king',
      chart: { x: 0.88, y: 0.56 },
      text: "The King's island. It has been winter here for forty years, and everyone else has left.",
      gives: [],
    },
  ];
  const islandOf = (id) => ISLANDS.find((i) => i.id === id) || null;

  // ---------- effects ----------
  // Every perk speaks this one small language, and Saga.mod(key) gives the combined value for this run.
  // op: add, mul or max. by: 'saga' means it already works from here; otherwise the module that reads it.
  const EFFECTS = {
    secondWind: {
      op: 'add',
      def: 0,
      by: 'saga',
      text: 'times per run the last life is held and the foes are blown back',
    },
    leakGold: { op: 'max', def: 0, by: 'saga', text: 'a foe that gets through still pays its reward, as this share' },
    sellBack: { op: 'max', def: 0.5, by: 'combat.js', text: 'share of its price a sold tower returns' },
    earlyRecharge: { op: 'add', def: 0, by: 'saga', text: 'ms taken off every ability when a wave is called early' },
    flawlessHeal: { op: 'add', def: 0, by: 'saga', text: 'lives mended after a whole season without a leak' },
    freeFirstTower: { op: 'max', def: 0, by: 'saga', text: 'the first tower of the run is paid back' },
    inheritKills: { op: 'max', def: 0, by: 'saga', text: 'a sold tower leaves its kills to the next one of its kind' },
    fusionRefund: { op: 'max', def: 0, by: 'saga', text: "share of the second tower's upgrades paid back by a fusion" },
    reactionGold: { op: 'add', def: 0, by: 'saga', text: 'gold for the first reaction of each kind in a wave' },
    freeRepair: { op: 'max', def: 0, by: 'saga', text: 'the first ruin repaired in a run is paid back' },
    bossReady: { op: 'max', def: 0, by: 'saga', text: 'abilities are ready the moment a boss arrives' },
    solstice: {
      op: 'max',
      def: 0,
      by: 'saga',
      text: 'ms at the start of each season in which towers fire a third faster',
    },
    lastLight: { op: 'max', def: 0, by: 'saga', text: 'abilities recharge twice as fast at five lives or fewer' },
    boonExtra: { op: 'add', def: 0, by: 'boons.js', text: 'extra cards in every boon offer' },
    boonReroll: { op: 'add', def: 0, by: 'boons.js and the picker', text: 'times per run an offer can be drawn again' },
  };

  const DIFFICULTIES = {
    story: {
      id: 'story',
      name: 'Story',
      text: 'Easy. Foes are weaker and slower, and you start with more gold and lives.',
    },
    keeper: { id: 'keeper', name: 'Keeper', text: 'The normal difficulty.' },
    hollow: { id: 'hollow', name: 'Hollow', text: 'Hard. Foes are tougher, and you start with fewer lives.' },
  };

  // ---------- the Keeper's Almanac ----------
  // Three branches of five. row: how deep in its branch. needs: any one of these must be owned first.
  // effect: { EFFECTS key: value }, so a rules module can read Saga.mod(key) instead of knowing perks by name.
  const PERKS = [
    {
      id: 'lostProperty',
      branch: 'hearth',
      row: 1,
      cost: 1,
      needs: [],
      name: 'Lost Property',
      icon: 'coin',
      text: 'You still get the gold for a foe that gets through.',
      lore: 'They drop things when they run. Nobody ever comes back for them.',
      effect: { leakGold: 1 },
    },
    {
      id: 'sweptStep',
      branch: 'hearth',
      row: 2,
      cost: 2,
      needs: ['lostProperty'],
      name: 'Swept Step',
      icon: 'heart',
      text: 'Let nobody through for a whole season, and you get two lives back.',
      lore: 'Sweep the step after every wave. I slipped on it twice.',
      effect: { flawlessHeal: 2 },
    },
    {
      id: 'longTable',
      branch: 'hearth',
      row: 2,
      cost: 2,
      needs: ['lostProperty'],
      name: 'The Long Table',
      icon: 'sell',
      text: 'Selling a tower returns three quarters of its price.',
      lore: 'Keep the stones, the beams and the nails. You will need them again.',
      effect: { sellBack: 0.75 },
    },
    {
      id: 'gardenGate',
      branch: 'hearth',
      row: 3,
      cost: 2,
      needs: ['sweptStep', 'longTable'],
      name: 'Spare Bricks',
      icon: 'ruin',
      text: 'The first ruin you repair in a run is paid back.',
      lore: 'There is a pile of bricks behind the keep. Use those first.',
      effect: { freeRepair: 1 },
    },
    {
      id: 'spareWick',
      branch: 'hearth',
      row: 4,
      cost: 4,
      needs: ['gardenGate'],
      name: 'Spare Wick',
      icon: 'lantern',
      text: 'Once a run, when you lose your last life, you keep one, and every foe is pushed back down the road.',
      lore: 'There is a spare wick in the drawer. One.',
      effect: { secondWind: 1 },
    },

    {
      id: 'firstStone',
      branch: 'workshop',
      row: 1,
      cost: 1,
      needs: [],
      name: 'First Stone',
      icon: 'hammer',
      text: 'The first tower you build is paid back, whatever it cost.',
      lore: 'Bram laid the first stone. It is crooked, but it holds.',
      effect: { freeFirstTower: 1 },
    },
    {
      id: 'goodCompany',
      branch: 'workshop',
      row: 2,
      cost: 2,
      needs: ['firstStone'],
      name: 'Good Company',
      icon: 'spark',
      text: 'The first reaction of each kind in a wave pays 4 gold.',
      lore: 'Frost and fire work better side by side. It took me years to try it.',
      effect: { reactionGold: 4 },
    },
    {
      id: 'oldHands',
      branch: 'workshop',
      row: 2,
      cost: 2,
      needs: ['firstStone'],
      name: 'Old Hands',
      icon: 'medal',
      text: 'Sell a tower, and the next one you build of that kind keeps its rank and its kills.',
      lore: 'Archers do not forget how to shoot because you moved them.',
      effect: { inheritKills: 1 },
    },
    {
      id: 'twinForge',
      branch: 'workshop',
      row: 3,
      cost: 3,
      needs: ['goodCompany', 'oldHands'],
      name: 'Twin Forge',
      icon: 'fusion',
      text: "A fusion pays back half of the second tower's upgrades.",
      lore: 'Two fires can share a chimney if you clean it first.',
      effect: { fusionRefund: 0.5 },
    },
    {
      id: 'solstice',
      branch: 'workshop',
      row: 4,
      cost: 4,
      needs: ['twinForge'],
      name: 'Solstice',
      icon: 'sun',
      text: 'For the first 12 seconds of every season, all towers fire a third faster.',
      lore: 'First day of the season. Everybody works faster today.',
      effect: { solstice: 12000 },
    },

    {
      id: 'earlyRiser',
      branch: 'lantern',
      row: 1,
      cost: 1,
      needs: [],
      name: 'Early Riser',
      icon: 'clock',
      text: 'Calling a wave early also makes every ability ready 8 seconds sooner.',
      lore: 'Got up at four to light the lantern. It was worth it.',
      effect: { earlyRecharge: 8000 },
    },
    {
      id: 'fourthCard',
      branch: 'lantern',
      row: 2,
      cost: 3,
      needs: ['earlyRiser'],
      name: 'The Fourth Card',
      icon: 'cards',
      text: 'You choose from one more gift each time.',
      lore: 'If you do not like the first three, ask what else there is.',
      effect: { boonExtra: 1 },
    },
    {
      id: 'lastLight',
      branch: 'lantern',
      row: 2,
      cost: 2,
      needs: ['earlyRiser'],
      name: 'Last Light',
      icon: 'candle',
      text: 'With five lives or fewer, abilities recharge twice as fast.',
      lore: 'The oil was nearly gone, and I have never worked so fast.',
      effect: { lastLight: 1 },
    },
    {
      id: 'secondThoughts',
      branch: 'lantern',
      row: 3,
      cost: 2,
      needs: ['fourthCard', 'lastLight'],
      name: 'Second Thoughts',
      icon: 'redraw',
      text: 'Once a run, you can swap the gifts for new ones.',
      lore: 'You can change your mind. Write down why, for the next Keeper.',
      effect: { boonReroll: 1 },
    },
    {
      id: 'openHand',
      branch: 'lantern',
      row: 4,
      cost: 4,
      needs: ['secondThoughts'],
      name: 'Open Hand',
      icon: 'hand',
      text: 'When a boss arrives, every ability is ready at once.',
      lore: 'Storm coming. I had everything ready the evening before.',
      effect: { bossReady: 1 },
    },
  ];
  const PERK_BRANCHES = [
    { id: 'hearth', name: 'The Hearth', text: 'Gold, repairs and second chances.' },
    { id: 'workshop', name: 'The Workshop', text: 'Towers and what they do together.' },
    { id: 'lantern', name: 'The Lantern', text: 'Abilities, gifts and good timing.' },
  ];
  const perkOf = (id) => PERKS.find((p) => p.id === id) || null;

  // ---------- twists ----------
  // The daily island draws two of the WAVE_TWISTS in waves.js ({ id: { name, text } }), which loads after this file.
  const twistOf = (id) => {
    const t = globalThis.WAVE_TWISTS && WAVE_TWISTS[id];
    return t ? { id, name: t.name, text: t.text } : null;
  };

  // ---------- the run ----------
  const Run = (globalThis.Run = globalThis.Run || {});
  const DEFAULT_RUN = () => ({
    mode: 'campaign',
    island: 'hearthrock',
    biome: 'hearthrock',
    difficulty: 'keeper',
    waves: 12,
    seed: null,
    perks: {},
    twists: [],
    towers: TOWERS_ALL.slice(),
    abilities: ABILITIES_ALL.slice(),
    mods: {},
    resume: null,
    day: null,
  });
  const setRun = (o) => {
    for (const k of Object.keys(Run)) delete Run[k];
    Object.assign(Run, DEFAULT_RUN(), o);
    Run.mods = foldMods(Run);
    return Run;
  };

  // The perks folded into one table; keys nobody set are left out (Saga.mod fills in the default).
  function foldMods(run) {
    const out = {};
    const add = (mods) => {
      for (const k in mods) {
        const spec = EFFECTS[k],
          v = mods[k];
        if (!spec) continue;
        const had = k in out ? out[k] : spec.def;
        out[k] = spec.op === 'add' ? had + v : spec.op === 'mul' ? had * v : spec.op === 'max' ? Math.max(had, v) : v;
      }
    };
    for (const id of Object.keys(run.perks || {})) {
      const p = run.perks[id] && perkOf(id);
      if (p) add(p.effect);
    }
    return out;
  }
  const mod = (key) => {
    const m = Run.mods || {},
      s = EFFECTS[key];
    return key in m ? m[key] : s ? s.def : undefined;
  };

  // ---------- storage ----------
  const PROFILE_KEY = 'lanternhold.profile',
    RUN_KEY = 'lanternhold.run',
    OLD_BEST_KEY = 'td-iso-best';
  const PROFILE_V = 1,
    RUN_V = 1;
  const Store = {
    ok: true,
    read(key) {
      try {
        const s = globalThis.localStorage;
        return s ? s.getItem(key) : null;
      } catch (_) {
        this.ok = false;
        return null;
      }
    },
    write(key, text) {
      try {
        const s = globalThis.localStorage;
        if (!s) {
          this.ok = false;
          return false;
        }
        s.setItem(key, text);
        this.ok = true;
        return true;
      } catch (_) {
        this.ok = false;
        return false;
      }
    },
    drop(key) {
      try {
        globalThis.localStorage?.removeItem(key);
      } catch (_) {
        this.ok = false;
      }
    },
  };
  const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const clampInt = (v, a, b) => Math.max(a, Math.min(b, Math.floor(num(v, a))));

  const SEEN_KINDS = [
    'foes',
    'towers',
    'branches',
    'masteries',
    'fusions',
    'bosses',
    'ruins',
    'islands',
    'seasons',
    'weather',
    'reactions',
    'abilities',
    'affixes',
  ];
  // The saved record. Embers and unlocks are not in it: they are worked out from stars and wins, so they cannot disagree.
  const TALE = 2; // the edition of the story; what was heard of an older one is forgotten, so the new one is told from the start
  function blank() {
    const seen = {};
    for (const k of SEEN_KINDS) seen[k] = {};
    return {
      v: PROFILE_V,
      best: {}, // island -> difficulty -> { stars, ms, lives, wins }
      perks: [], // ids bought
      seen,
      story: {}, // entry id -> [times, order]
      storyTick: 0,
      tale: TALE,
      achievements: {}, // id -> date (ms)
      goals: {}, // island -> { goal id: true }, see goals.js
      daily: {}, // 'YYYY-MM-DD' -> { score, won, wave }, the last 60 played
      dailyWins: 0, // days won, each counted once
      days: { last: '', row: 0, most: 0, top: 0, topDay: '' }, // daily islands: the last one, days in a row, the longest row, the best score
      endless: {}, // island -> { wave, score, ms }
      voyage: { won: 0, level: 0, step: 0, runs: 0 }, // the highest level won; the furthest stop reached on the highest level tried; how many
      losses: {}, // island -> defeats since the last win there
      village: Village.blank(), // see village.js
      counters: { runs: 0, wins: 0, kills: 0, built: 0, fusions: 0, reactions: 0, flawless: 0 },
      last: { island: 'hearthrock', difficulty: 'keeper' },
    };
  }
  const ISDAY = /^\d{4}-\d\d-\d\d$/;
  // A daily island was finished on this day.
  function countDay(d, key, points) {
    if (key > d.last) {
      const [y, m, n] = key.split('-').map(Number);
      d.row = d.last === dayKey(new Date(y, m - 1, n - 1, 12)) ? d.row + 1 : 1;
      d.last = key;
      d.most = Math.max(d.most, d.row);
    }
    if (points > d.top) Object.assign(d, { top: points, topDay: key });
  }
  // Takes whatever was stored and keeps only what makes sense, field by field: a damaged part never spoils the rest.
  function clean(raw) {
    const p = blank();
    if (!isObj(raw)) return p;
    if (isObj(raw.best))
      for (const { id } of ISLANDS)
        for (const d of DIFFICULTY_ORDER) {
          const b = isObj(raw.best[id]) && raw.best[id][d];
          if (isObj(b))
            (p.best[id] || (p.best[id] = {}))[d] = {
              stars: clampInt(b.stars, 0, 3),
              ms: Math.max(0, num(b.ms)),
              lives: Math.max(0, num(b.lives)),
              wins: Math.max(0, num(b.wins)),
            };
        }
    if (isObj(raw.seen))
      for (const k of SEEN_KINDS)
        if (isObj(raw.seen[k])) for (const id in raw.seen[k]) if (raw.seen[k][id]) p.seen[k][id] = true;
    if (isObj(raw.story) && raw.tale === TALE)
      for (const id in raw.story) {
        const s = raw.story[id];
        if (Array.isArray(s)) p.story[id] = [Math.max(0, num(s[0])), Math.max(0, num(s[1]))];
      }
    p.storyTick = Math.max(0, num(raw.storyTick));
    if (isObj(raw.achievements))
      for (const id in raw.achievements) if (num(raw.achievements[id])) p.achievements[id] = raw.achievements[id];
    if (isObj(raw.goals))
      for (const { id } of ISLANDS)
        for (const o of GOALS[id])
          if (isObj(raw.goals[id]) && raw.goals[id][o.id]) (p.goals[id] || (p.goals[id] = {}))[o.id] = true;
    if (isObj(raw.daily))
      for (const k in raw.daily)
        if (ISDAY.test(k) && isObj(raw.daily[k]))
          p.daily[k] = { score: num(raw.daily[k].score), won: !!raw.daily[k].won, wave: num(raw.daily[k].wave) };
    p.dailyWins = Math.max(0, Math.floor(num(raw.dailyWins)));
    for (const k of Object.keys(p.daily).sort()) countDay(p.days, k, p.daily[k].score);
    if (isObj(raw.days)) {
      // What the kept days tell is the least; older ones are only in here.
      const d = raw.days,
        n = (k) => Math.max(0, Math.floor(num(d[k])));
      if (d.last === p.days.last) p.days.row = Math.max(p.days.row, n('row'));
      p.days.most = Math.max(p.days.most, p.days.row, n('most'));
      if (n('top') > p.days.top && ISDAY.test(d.topDay)) Object.assign(p.days, { top: n('top'), topDay: d.topDay });
    }
    if (isObj(raw.endless))
      for (const { id } of ISLANDS)
        if (isObj(raw.endless[id]))
          p.endless[id] = {
            wave: num(raw.endless[id].wave),
            score: num(raw.endless[id].score),
            ms: num(raw.endless[id].ms),
          };
    if (isObj(raw.voyage)) for (const k in p.voyage) p.voyage[k] = Math.max(0, Math.floor(num(raw.voyage[k])));
    p.voyage.won = Math.min(p.voyage.won, VOYAGE_LEVELS.length);
    if (isObj(raw.losses))
      for (const { id } of ISLANDS) if (num(raw.losses[id])) p.losses[id] = Math.max(0, raw.losses[id]);
    if (isObj(raw.counters)) for (const k in p.counters) p.counters[k] = Math.max(0, num(raw.counters[k]));
    p.village = Village.clean(raw.village, p);
    if (isObj(raw.last))
      p.last = {
        island: islandOf(raw.last.island) ? raw.last.island : 'hearthrock',
        difficulty: DIFFICULTIES[raw.last.difficulty] ? raw.last.difficulty : 'keeper',
      };
    // Perks are taken in the tree's order, and only as far as the embers reach.
    let left = earned(p);
    if (Array.isArray(raw.perks))
      for (const perk of PERKS) {
        if (
          !raw.perks.includes(perk.id) ||
          perk.cost > left ||
          (perk.needs.length && !perk.needs.some((n) => p.perks.includes(n)))
        )
          continue;
        p.perks.push(perk.id);
        left -= perk.cost;
      }
    return p;
  }
  // One ember for every star on every difficulty, one for each island goal, one for each daily island won, one for every six
  // endless waves past the twelfth, two for every voyage level won.
  function earned(p) {
    let n = p.dailyWins + VOYAGE.embers * p.voyage.won;
    for (const id in p.best) for (const d in p.best[id]) n += p.best[id][d].stars;
    for (const id in p.goals) n += Object.keys(p.goals[id]).length;
    let far = 0;
    for (const id in p.endless) far = Math.max(far, p.endless[id].wave);
    return n + Math.max(0, Math.floor((far - 12) / 6));
  }
  const spent = (p) => p.perks.reduce((n, id) => n + (perkOf(id) ? perkOf(id).cost : 0), 0);

  let data = null,
    readOnly = false;
  function loadProfile() {
    readOnly = false;
    const text = Store.read(PROFILE_KEY);
    if (text) {
      let raw = null;
      try {
        raw = JSON.parse(text);
      } catch (_) {
        raw = null;
      }
      if (!isObj(raw)) {
        Store.write(PROFILE_KEY + '.broken', text);
        return blank();
      } // kept aside, in case someone can mend it
      if (num(raw.v) > PROFILE_V) readOnly = true; // written by a newer game: play with what we understand, change nothing
      return clean(raw);
    }
    const p = blank();
    try {
      // the old game knew one best run; it was on what is now Hearthrock, and its own record stays where it is
      const old = JSON.parse(Store.read(OLD_BEST_KEY) || 'null');
      if (isObj(old) && num(old.stars) >= 1) {
        const b = {
          stars: clampInt(old.stars, 1, 3),
          ms: Math.max(0, num(old.ms)),
          lives: Math.max(0, num(old.lives)),
          wins: 1,
        };
        p.best.hearthrock = { story: { ...b }, keeper: b };
      }
    } catch (_) {
      /* an unreadable old record is simply not carried over */
    }
    return p;
  }
  const P = () => data || (data = loadProfile());

  const everything = () => !!(globalThis.TDSettings && TDSettings.get('unlockAll'));
  const starsOf = (island, difficulty) => {
    const b = P().best[island] || {};
    return difficulty
      ? b[difficulty]
        ? b[difficulty].stars
        : 0
      : Math.max(0, ...DIFFICULTY_ORDER.map((d) => (b[d] ? b[d].stars : 0)));
  };
  function unlockedNow(all = everything()) {
    const out = {
      islands: [],
      towers: TOWERS_ALL.slice(0, 4),
      abilities: ABILITIES_ALL.slice(0, 2),
      difficulties: {},
      endless: [],
      daily: all || starsOf('hearthrock') > 0,
      voyage: all || starsOf('hearthrock') > 0 ? Math.min(VOYAGE_LEVELS.length, all ? 99 : P().voyage.won + 1) : 0, // the highest level open
    };
    let open = true;
    for (const isle of ISLANDS) {
      const won = starsOf(isle.id) > 0;
      if (open || all) out.islands.push(isle.id);
      out.difficulties[isle.id] = won || all ? DIFFICULTY_ORDER.slice() : DIFFICULTY_ORDER.slice(0, 2);
      if (won || all) {
        out.endless.push(isle.id);
        for (const g of isle.gives) (g.kind === 'tower' ? out.towers : out.abilities).push(g.id);
      }
      open = won;
    }
    out.towers = TOWERS_ALL.filter((t) => all || out.towers.includes(t));
    out.abilities = ABILITIES_ALL.filter((a) => all || out.abilities.includes(a));
    return out;
  }

  globalThis.Profile = {
    get: () => P(),
    save() {
      P();
      return !readOnly && Store.write(PROFILE_KEY, JSON.stringify(data));
    },
    reload() {
      data = null;
      return P();
    },
    reset() {
      data = blank();
      readOnly = false;
      Store.drop(RUN_KEY);
      return this.save();
    },
    stars: starsOf,
    goal: (island, id) => !!(P().goals[island] && P().goals[island][id]),
    see(kind, id) {
      const s = P().seen[kind];
      if (!s || !id || s[id]) return false;
      s[id] = true;
      dirty = true;
      return true;
    },
    get persistent() {
      P();
      return Store.ok && !readOnly;
    },
    get embers() {
      return earned(P()) - spent(P());
    },
    get embersEarned() {
      return earned(P());
    },
    get perks() {
      return P().perks;
    },
    get seen() {
      return P().seen;
    },
    get story() {
      return P().story;
    },
    get unlocked() {
      return unlockedNow();
    },
  };
  let dirty = false; // the profile changed during play; written between waves and at the end

  // ---------- starting ----------
  const rngOf = (seed) => {
    // the same generator as makeRng in iso.js, which is not loaded yet
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const pickOne = (rng, list) => list[Math.floor(rng() * list.length)];
  const dayKey = (date) => {
    const d = date === undefined ? new Date() : new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  function seedOf(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function daily(date) {
    const key = typeof date === 'string' && ISDAY.test(date) ? date : dayKey(date);
    const seed = seedOf('lanternhold ' + key),
      rng = rngOf(seed);
    for (let i = 0; i < 4; i++) rng(); // neighbouring dates start close together; a few steps pull them apart
    const biome = pickOne(rng, ISLANDS).id;
    const bag = Object.keys(globalThis.WAVE_TWISTS || {}).sort(),
      twists = [];
    while (twists.length < 2 && bag.length) twists.push(bag.splice(Math.floor(rng() * bag.length), 1)[0]);
    return { key, seed, biome, twists, record: P().daily[key] || null };
  }
  // A challenge: the tools are those of the player who sent it. Today's island counts like any daily run, once it is open.
  function makeVs(v) {
    if (v.kind === 'day') {
      makeRun({ mode: 'daily', date: v.day });
      Run.vs = { ...v, guest: v.day !== dayKey() || !unlockedNow().daily };
      return Run;
    }
    const { mode, island, difficulty, seed, towers, abilities } = v;
    return setRun({
      mode,
      island,
      biome: island,
      difficulty,
      seed,
      waves: mode === 'endless' ? Infinity : 12,
      perks: Object.fromEntries(v.perks.map((id) => [id, true])),
      towers,
      abilities,
      vs: { ...v, guest: true },
    });
  }
  const isGuest = () => !!(Run.vs && Run.vs.guest);
  function makeRun({ mode = 'campaign', island = 'hearthrock', difficulty = 'keeper', seed = null, date } = {}) {
    const u = unlockedNow(),
      perks = {};
    if (mode === 'daily') {
      // everybody gets the same island and the same tools: no perks, every tower
      const d = daily(date);
      return setRun({
        mode,
        island: d.biome,
        biome: d.biome,
        difficulty: 'keeper',
        seed: d.seed,
        twists: d.twists,
        day: d.key,
      });
    }
    for (const id of P().perks) perks[id] = true;
    return setRun({
      mode,
      island,
      biome: island,
      difficulty: DIFFICULTIES[difficulty] ? difficulty : 'keeper',
      seed,
      waves: mode === 'endless' ? Infinity : 12,
      perks,
      towers: u.towers,
      abilities: u.abilities,
    });
  }
  function canStart({ mode = 'campaign', island = 'hearthrock', difficulty = 'keeper' } = {}) {
    const u = unlockedNow();
    if (mode === 'daily') return u.daily;
    if (!islandOf(island) || !u.islands.includes(island)) return false;
    if (mode === 'endless') return u.endless.includes(island);
    return mode === 'campaign' && (u.difficulties[island].includes(difficulty) || !DIFFICULTIES[difficulty]);
  }
  function startRun(opts = {}) {
    if (opts.vs) {
      dropRun();
      return makeVs(opts.vs);
    }
    if (!canStart(opts)) return null;
    dropRun();
    makeRun(opts);
    if (Run.mode !== 'daily') {
      P().last = { island: Run.island, difficulty: Run.difficulty };
      Profile.save();
    }
    return Run;
  }

  // ---------- the unfinished run ----------
  function savedRun() {
    let s = null;
    try {
      s = JSON.parse(Store.read(RUN_KEY) || 'null');
    } catch (_) {
      return null;
    }
    if (
      !isObj(s) ||
      s.v !== RUN_V ||
      !islandOf(s.island) ||
      !Array.isArray(s.towers) ||
      !(num(s.wave, -1) >= 0) ||
      !(num(s.lives) > 0)
    )
      return null;
    if (s.mode === 'daily' && s.day !== dayKey() && !s.vs) return null; // yesterday's island is gone
    if (s.vs && !(s.vs = Challenge.parse(s.vs))) return null;
    s.waves = s.mode === 'endless' ? Infinity : 12;
    return s;
  }
  const dropRun = () => Store.drop(RUN_KEY);
  function resumeRun() {
    const s = savedRun();
    if (!s) return null;
    if (s.vs) makeVs(s.vs);
    else
      makeRun({
        mode: s.mode,
        island: s.island,
        difficulty: s.difficulty,
        seed: num(s.seed) >>> 0,
        date: s.day || undefined,
      });
    if (isObj(s.perks)) {
      Run.perks = s.perks;
      Run.mods = foldMods(Run);
    } // the perks it was started with
    if (Array.isArray(s.toolsT)) Run.towers = s.toolsT;
    if (Array.isArray(s.toolsA)) Run.abilities = s.toolsA;
    Run.resume = s;
    return Run;
  }
  // left: { early, foes } when the next wave was called while foes still walked.
  function snapshot(g, left = g.stragglers) {
    const S = g.saga;
    return {
      v: RUN_V,
      at: Date.now(),
      mode: Run.mode,
      island: Run.island,
      difficulty: Run.difficulty,
      day: Run.day,
      vs: Run.vs ? Challenge.recode(Run.vs) : null,
      perks: Run.perks,
      toolsT: Run.towers,
      toolsA: Run.abilities,
      seed: g.mapSeed,
      wave: g.wave,
      gold: Math.round(g.gold),
      dare: num(g.dareOn),
      lives: g.lives,
      ms: Math.round(g.gameTime),
      ruins: g.ruins.map((o) => o.level),
      boons: (g.boons || []).map((b) => b.id || b),
      offer: S.offerOpen,
      offerN: num(g.offerN) - (S.offerOpen ? 1 : 0),
      streak: num(g.flawlessStreak),
      rerolls: num(g.boonRerolls),
      cds: COOLDOWNS.map((k) => num(g[k])),
      stats: g.runStats,
      left: left || null,
      end: { hist: g.endHist, gone: g.endGone, leaks: g.endLeaks }, // what the end board tells (end_ui.js)
      saga: S.keep,
      hero: g.heroSave?.() || null,
      road: g.roadSave?.() || null,
      towers: g.towers.map((t) => ({
        k: t.key,
        c: t.c,
        r: t.r,
        n: t.nodes,
        f: t.fused,
        m: t.merge || null,
        t: t.target || null,
        s: t.spent,
        x: t.kills || 0,
        d: Math.round(t.dmgTotal || 0),
        q: t.rank || 0,
        e: t.xp || 0,
        w: t.grown || 0,
      })),
    };
  }
  const store = (g, left) => {
    if (Run.mode !== 'voyage' && (g.wave > 0 || g.towers.length))
      Store.write(RUN_KEY, JSON.stringify(snapshot(g, left)));
  };
  // The foes that still walked when the run was left, or null. What cannot be read is left out.
  function stragglersOf(left) {
    if (!isObj(left) || !Array.isArray(left.foes)) return null;
    const foes = left.foes.filter(
      (o) =>
        isObj(o) &&
        o.type !== 'boss' &&
        Object.hasOwn(ENEMIES, o.type) &&
        ['travel', 'lane', 'hp', 'max', 'shield', 'guard', 'purse'].every((k) => Number.isFinite(o[k])) &&
        o.hp > 0 &&
        (!o.elite || isObj(o.elite)),
    );
    return foes.length ? { early: Math.max(0, num(left.early)), foes } : null;
  }
  // Builds one saved tower again. Returns the gold to pay back when its place is no longer free.
  function putBack(g, o) {
    if (!isObj(o)) return 0;
    const t = g.buildTower(o.k, o.c, o.r);
    if (!t) return Math.max(0, num(o.s));
    g.selTower = t;
    for (const id of Array.isArray(o.n) ? o.n : []) g.purchaseId(id);
    if (isObj(o.f)) {
      t.fused = o.f;
      t.merge = o.m;
    }
    if (o.t) t.target = o.t;
    Object.assign(t, { spent: num(o.s, t.spent), kills: num(o.x), dmgTotal: num(o.d), born: g.gameTime });
    if (o.q) t.rank = o.q;
    if (o.e) t.xp = o.e;
    if (o.w) t.grown = num(o.w);
    g.refreshEff(t);
    return 0;
  }
  // Takes over what was saved, field by field, where it is the same kind of thing as what the run has there.
  function takeOver(to, from) {
    if (!isObj(from)) return;
    for (const k in from) {
      const was = to[k],
        v = from[k];
      if (isObj(was)) to[k] = Object.assign({}, was, isObj(v) ? v : null);
      else if (was === undefined || was === null || typeof v === typeof was) to[k] = v;
    }
  }
  // Puts a saved run back through the rules' own methods. What no longer fits is refunded.
  function restore(g, s) {
    const S = g.saga;
    S.restoring = g.restoring = true;
    g.showMsg = () => {}; // no toast for each stone; the prototype's method comes back below
    let refund = 0;
    try {
      for (const b of Array.isArray(s.boons) ? s.boons : []) {
        try {
          g.takeBoon?.(b, true);
        } catch (err) {
          console.error(err);
        }
      }
      g.gold = 1e9;
      // A run saved when land was still for sale gets that gold back.
      if (Array.isArray(s.land)) s.land.forEach((_, i) => (refund += 40 + 20 * i));
      g.ruins.forEach((o, i) => {
        o.level = Math.min(2, Math.max(0, Math.floor(num(Array.isArray(s.ruins) && s.ruins[i]))));
      });
      for (const o of s.towers)
        try {
          refund += putBack(g, o);
        } catch (err) {
          console.error(err); // this one is lost, the others are not
        }
    } catch (err) {
      console.error(err);
    }
    delete g.showMsg;
    g.heroBack?.(s.hero);
    g.roadBack?.(s.road);
    g.refreshBuffs?.();
    if (g.hasBoon?.('oldGuard')) g.crownChampion(); // the towers and their kills came after the gift
    g.selTower = null;
    g.lastBuild = null;
    g.wave = num(s.wave);
    g.dareOn = num(s.dare) === g.wave + 1 && g.dareFor?.(g.wave + 1) ? g.wave + 1 : 0;
    g.gold = num(s.gold) + refund;
    g.lives = num(s.lives, livesOf(g));
    g.flawlessStreak = num(s.streak); // the next flawless wave pays for the ones before it
    g.gameTime = Math.max(g.gameTime, num(s.ms));
    for (const t of g.towers) t.born = g.gameTime;
    COOLDOWNS.forEach((k, i) => {
      if (typeof g[k] === 'number') g[k] = num(s.cds && s.cds[i]);
    });
    if (g.boons) {
      g.offerN = num(s.offerN);
      g.boonRerolls = num(s.rerolls);
    } // an open offer comes back with the same cards
    takeOver(g.runStats, s.stats);
    takeOver(S.keep, s.saga);
    const end = isObj(s.end) ? s.end : {},
      hist = Array.isArray(end.hist)
        ? end.hist.filter((p) => isObj(p) && Number.isFinite(p.wave) && Number.isFinite(p.lives) && p.wave <= g.wave)
        : [];
    if (hist.length) g.endHist = hist;
    if (Array.isArray(end.gone)) g.endGone = end.gone.filter((o) => isObj(o) && TOWERS[o.key] && num(o.dmg) > 0);
    if (isObj(end.leaks) && g.endLeaks)
      for (const k in end.leaks)
        if (isObj(end.leaks[k])) g.endLeaks[k] = { n: num(end.leaks[k].n), lives: num(end.leaks[k].lives) };
    g.stragglers = stragglersOf(s.left);
    S.offerOpen = false;
    g.goalSaid = null; // goals done before are not news
    g.lastClearAt = undefined;
    if (g.wave > 0) g.onWaveSeason?.(g.wave);
    S.restoring = g.restoring = false;
    if (s.offer && g.offerBoons && !g.choosing) {
      try {
        g.offerBoons();
      } catch (err) {
        console.error(err);
      }
    }
    g.refreshHud?.();
    g.refreshPanel?.();
    const n = g.stragglers ? g.stragglers.foes.length : 0;
    if (n)
      g.showMsg(`${n} foe${n > 1 ? 's' : ''} from wave ${g.wave} will walk on when wave ${g.wave + 1} starts`, 5000);
  }

  // ---------- achievements ----------
  // on: the moments it is checked at. test(s, p, ev): s is this run's tally (S.keep), p the profile, ev the event.
  // count(s, p): [have, goal], for a progress bar on the ones that build up over time.
  const wonIsland = (id) => (s, p) => starsOf(id) > 0;
  const FOES_ALL = [
    'grunt',
    'runner',
    'tank',
    'shield',
    'swarm',
    'healer',
    'flyer',
    'digger',
    'splitter',
    'slimelet',
    'herald',
    'sapper',
    'wraith',
  ];
  const FUSABLE = TOWERS_ALL.filter((t) => t !== 'beacon');
  const FUSIONS_ALL = FUSABLE.flatMap((a, i) => FUSABLE.slice(i + 1).map((b) => [a, b].sort().join('+')));
  const have = (set, all) => all.filter((k) => set[k]).length;
  const counted = (count) => ({
    count,
    test: (s, p) => {
      const [n, goal] = count(s, p);
      return n >= goal;
    },
  });
  const ACHIEVEMENTS = [
    { id: 'firstLight', on: 'end', name: 'First Light', text: 'Win on Hearthrock.', test: wonIsland('hearthrock') },
    { id: 'wetBoots', on: 'end', name: 'Wet Boots', text: 'Win on Saltmarsh.', test: wonIsland('saltmarsh') },
    { id: 'goodSoil', on: 'end', name: 'Good Soil', text: 'Win on Cinderpeak.', test: wonIsland('cinderpeak') },
    { id: 'bothRoads', on: 'end', name: 'Both Roads', text: 'Win on Thornwood.', test: wonIsland('thornwood') },
    { id: 'whenItThaws', on: 'end', name: 'When It Thaws', text: 'Beat the Hollow King.', test: wonIsland('throne') },
    {
      id: 'clearSky',
      on: 'end',
      name: 'A Clear Sky',
      text: 'Three stars on every island, on any difficulty.',
      ...counted(() => [ISLANDS.reduce((n, i) => n + starsOf(i.id), 0), 15]),
    },
    {
      id: 'coldHands',
      on: 'end',
      name: 'Cold Hands',
      text: 'Win any island on Hollow, the hardest difficulty.',
      test: (s, p, ev) => ev.won && Run.mode === 'campaign' && Run.difficulty === 'hollow',
    },
    {
      id: 'longestNight',
      on: 'end',
      name: 'The Longest Night',
      text: 'Win all five islands on Hollow, the hardest difficulty.',
      ...counted(() => [ISLANDS.filter((i) => starsOf(i.id, 'hollow') > 0).length, 5]),
    },
    {
      id: 'notOne',
      on: 'end',
      name: 'Not One',
      text: 'Win without letting a single foe through.',
      test: (s, p, ev) => ev.won && !ev.leaks,
    },
    {
      id: 'byAThread',
      on: 'end',
      name: 'By a Thread',
      text: 'Win with one life left.',
      test: (s, p, ev) => ev.won && ev.lives === 1,
    },
    {
      id: 'fewHands',
      on: 'end',
      name: 'Few Hands',
      text: 'Win with eight towers built, or fewer.',
      test: (s, p, ev) => ev.won && s.built <= 8,
    },
    {
      id: 'oneTrade',
      on: 'end',
      name: 'One Trade',
      text: 'Win a run building only one kind of tower.',
      test: (s, p, ev) => ev.won && Object.keys(s.kinds).length === 1,
    },
    {
      id: 'sittingOnHands',
      on: 'end',
      name: 'Sitting on Your Hands',
      text: 'Win on Keeper or Hollow without using an ability.',
      test: (s, p, ev) => ev.won && !s.casts && Run.difficulty !== 'story',
    },
    {
      id: 'ninthStep',
      on: 'end',
      secret: true,
      name: 'Fourth Time Lucky',
      text: 'Win an island that has beaten you three times.',
      test: (s, p, ev) => ev.won && s.lossesBefore >= 3,
    },
    {
      id: 'quietSeason',
      on: 'clear',
      name: 'A Quiet Season',
      text: 'Let nobody through for three waves in a row.',
      test: (s) => s.streak >= 3,
    },
    {
      id: 'earlyBird',
      on: 'wave',
      name: 'Early Bird',
      text: 'Call six waves early in one run.',
      test: (s) => s.early >= 6,
    },
    {
      id: 'fullBench',
      on: 'build',
      name: 'Full Bench',
      text: 'Have all seven kinds of tower standing at once.',
      test: (s, p, ev) => new Set(ev.g.towers.map((t) => t.key)).size >= 7,
    },
    { id: 'twoIntoOne', on: 'merge', name: 'Two Into One', text: 'Fuse two towers.', test: () => true },
    {
      id: 'matchmaker',
      on: 'merge',
      name: 'Matchmaker',
      text: 'Make every fusion there is, over as many runs as it takes.',
      ...counted((s, p) => [have(p.seen.fusions, FUSIONS_ALL), FUSIONS_ALL.length]),
    },
    {
      id: 'journeywork',
      on: 'mastery',
      name: 'Journeywork',
      text: 'Upgrade a tower all the way to its mastery, the last upgrade.',
      test: () => true,
    },
    {
      id: 'threeMasters',
      on: 'mastery',
      name: 'Three Masters',
      text: 'Have three masteries standing at once.',
      test: (s, p, ev) => ev.g.towers.filter((t) => t.nodes.some((n) => n[1] === '4')).length >= 3,
    },
    {
      id: 'oldFriend',
      on: 'kill',
      name: 'Old Friend',
      text: 'A single tower beats a hundred foes.',
      test: (s, p, ev) => !!ev.src && ev.src.kills >= 100,
    },
    {
      id: 'wellMixed',
      on: 'reaction',
      name: 'Well Mixed',
      text: 'Set off four kinds of reaction in one run.',
      test: (s) => Object.keys(s.reactions).length >= 4,
    },
    {
      id: 'kettle',
      on: 'reaction',
      name: 'Steam and Sparks',
      text: 'Set off five hundred reactions in all.',
      ...counted((s, p) => [p.counters.reactions, 500]),
    },
    {
      id: 'landlord',
      on: 'repair',
      name: 'Good as New',
      text: 'Repair all three ruins in one run.',
      test: (s) => s.repaired >= 3,
    },
    {
      id: 'seams',
      on: 'repair',
      name: 'Better Than New',
      text: 'Improve all three ruins in one run.',
      test: (s) => s.improved >= 3,
    },
    {
      id: 'eightUnder',
      on: 'meteor',
      name: 'Mind Your Heads',
      text: 'Catch eight foes with one meteor.',
      test: (s, p, ev) => ev.hits >= 8,
    },
    {
      id: 'notToday',
      on: 'boss',
      name: 'Far Enough',
      text: 'Stop a boss before the halfway mark of the road.',
      test: (s, p, ev) => ev.share < 0.5,
    },
    {
      id: 'coldComfort',
      on: 'boss',
      secret: true,
      name: 'Cold Comfort',
      text: 'Kill the Kiln Giant with a frost tower.',
      test: (s, p, ev) => ev.boss === 'kiln' && !!ev.src && ev.src.key === 'frost',
    },
    { id: 'todaysPost', on: 'end', name: 'Day Trip', text: 'Win a daily island.', test: (s, p) => p.dailyWins >= 1 },
    {
      id: 'regular',
      on: 'end',
      name: 'A Regular',
      text: 'Win seven daily islands.',
      ...counted((s, p) => [p.dailyWins, 7]),
    },
    {
      id: 'twoYears',
      on: 'clear',
      name: 'Two Years Running',
      text: 'Clear wave 24 of an endless run.',
      test: (s, p, ev) => Run.mode === 'endless' && ev.wave >= 24,
    },
    {
      id: 'introductions',
      on: 'seen',
      name: 'Introductions',
      text: 'Meet every kind of foe.',
      ...counted((s, p) => [have(p.seen.foes, FOES_ALL), FOES_ALL.length]),
    },
    {
      id: 'wellRead',
      on: 'perk',
      name: 'Well Read',
      text: 'Buy every upgrade in the Almanac.',
      ...counted((s, p) => [p.perks.length, PERKS.length]),
    },
  ];

  let live = null; // the scene whose run is being recorded
  const NO_TALLY = Object.freeze({ kinds: {}, reactions: {} });
  function award(on, ev = {}) {
    if (isGuest()) return [];
    const p = P(),
      s = live ? live.saga.keep : NO_TALLY,
      won = [];
    for (const a of ACHIEVEMENTS) {
      if (a.on !== on || p.achievements[a.id]) continue;
      let ok = false;
      try {
        ok = a.test(s, p, ev);
      } catch (err) {
        console.error(err);
      }
      if (!ok) continue;
      p.achievements[a.id] = Date.now();
      dirty = true;
      won.push(a.id);
      if (live) live.events.emit('td:achievement', { id: a.id, name: a.name, text: a.text });
    }
    if (live) live.saga.won.push(...won);
    return won;
  }

  // ---------- perks ----------
  function perkState(id) {
    const k = perkOf(id),
      owned = P().perks;
    if (!k) return { owned: false, can: false, reason: 'No such upgrade' };
    if (owned.includes(id)) return { owned: true, can: false, reason: '' };
    if (k.needs.length && !k.needs.some((n) => owned.includes(n)))
      return { owned: false, can: false, reason: `Buy ${k.needs.map((n) => perkOf(n).name).join(' or ')} first` };
    const short = k.cost - Profile.embers;
    return short > 0
      ? { owned: false, can: false, reason: `${short} more ember${short === 1 ? '' : 's'} needed` }
      : { owned: false, can: true, reason: '' };
  }
  function buyPerk(id) {
    if (!perkState(id).can) return false;
    P().perks.push(id);
    award('perk');
    Profile.save();
    return true;
  }
  function refundPerks() {
    P().perks = [];
    Profile.save();
  }

  // ---------- a run, from the first frame to the last ----------
  const q = () => (typeof location !== 'undefined' ? location.search || '' : '');
  const qp = (name) => {
    const m = new RegExp('[?&]' + name + '(?:=([^&]*))?(?:&|$)').exec(q());
    return m ? (m[1] === undefined ? '' : decodeURIComponent(m[1])) : null;
  };
  const bossIdOf = (e) => {
    if (e.boss && e.boss.id) return e.boss.id;
    const name = String(e.title || (e.boss && e.boss.name) || '').toLowerCase();
    return /warden/.test(name)
      ? 'warden'
      : /king/.test(name)
        ? 'king'
        : /tide/.test(name)
          ? 'tidemother'
          : /kiln/.test(name)
            ? 'kiln'
            : /briar/.test(name)
              ? 'briar'
              : 'boss';
  };
  const isLesser = (e) => !!(e.boss && e.boss.lesser); // the younger boss at wave 6
  const bossCtx = (e) => (isLesser(e) ? { boss: 'boss', lesser: bossIdOf(e) } : { boss: bossIdOf(e) });
  const livesOf = (g) => num(g.maxLives, 20);
  const score = (s, k = live && live.saga.keep) => Score.of(s, k);

  function fromAddress() {
    const isle = qp('island'),
      mode = qp('mode'),
      diff = qp('difficulty'),
      perks = qp('perks'),
      twists = qp('twists');
    if (isle === null && mode === null && diff === null && perks === null && twists === null) return;
    if (Run.fromAddress === q() && mode !== 'daily') return;
    if (mode === 'daily')
      makeRun({ mode, date: qp('date') || undefined }); // again before each run: the twists load later than this file
    else
      setRun({
        mode: mode === 'endless' ? 'endless' : 'campaign',
        waves: mode === 'endless' ? Infinity : 12,
        island: islandOf(isle) ? isle : 'hearthrock',
        biome: islandOf(isle) ? isle : 'hearthrock',
        difficulty: DIFFICULTIES[diff] ? diff : 'keeper',
      });
    if (perks) for (const id of perks.split(',')) if (perkOf(id)) Run.perks[id] = true;
    if (twists) Run.twists = twists.split(','); // unknown ids are passed over by waves.js
    Run.mods = foldMods(Run);
    Run.fromAddress = q();
  }

  // Called once by IsoGame.create(), after the rules are set up. Everything a run needs from the campaign hangs here.
  function attach(g) {
    const auto = /autoplay/.test(q()),
      staged = /[?&](wave|gold|defend|fuse)\b/.test(q());
    const S = (g.saga = {
      record: !auto && !staged, // a run set up by a test hook is not written into the profile
      speaks: (!auto || qp('story') !== null) && !isGuest() && Run.mode !== 'voyage',
      restoring: false,
      offerOpen: false,
      won: [],
      waveKinds: {},
      clock: g.gameTime,
      solsticeEnd: 0,
      windEnd: 0,
      saveIn: 0,
      flushIn: 0,
      unsaved: false,
      keep: {
        built: 0,
        kinds: {},
        reactions: {},
        casts: 0,
        early: 0,
        streak: 0,
        repaired: 0,
        improved: 0,
        winds: 0,
        firstPaid: false,
        heirs: {},
        lossesBefore: num(P().losses[Run.island]),
        ...Goals.tally(),
      },
    });
    live = g;
    dirty = false;
    S.embersBefore = earned(P()); // an endless record is written as the run goes, so the end screen
    S.villageBefore = Village.built(P());
    S.farBefore = P().endless[Run.island] || null; // compares with what stood here at the start
    const K = S.keep,
      resume = Run.resume;
    Run.resume = null;
    if (Run.mode === 'campaign' && resume && !Run.vs) Run.seed = null; // after this one, a restart rolls a new road again
    Goals.watch(g, K);
    const see = (kind, id) => {
      if (S.record && Profile.see(kind, id)) award('seen');
    };
    see('islands', Run.biome);
    const pay = (n, x, y) => {
      n = Math.round(n);
      if (n > 0) {
        g.gold += n;
        g.runStats.earned += n;
      }
      return n;
    };
    const refund = (n) => {
      g.gold += Math.round(n);
    }; // gold coming back is not gold earned
    const change = () => {
      if (!S.restoring) S.unsaved = true;
    };

    g.listen('td:spawn', ({ e }) => {
      if (e.type === 'boss') {
        if (!isLesser(e)) see('bosses', bossIdOf(e));
      } else see('foes', e.type);
      if (e.affix) see('affixes', e.affix);
    });
    g.listen('td:build', ({ t }) => {
      see('towers', t.key);
      if (S.restoring) return;
      K.built++;
      K.kinds[t.key] = (K.kinds[t.key] || 0) + 1;
      if (mod('freeFirstTower') && !K.firstPaid) {
        K.firstPaid = true;
        refund(t.spent);
        t.spent = 0;
        t.free = true;
      }
      if (mod('inheritKills') && K.heirs[t.key]) {
        const h = K.heirs[t.key];
        t.kills = h.kills;
        if (h.xp) t.xp = h.xp;
        delete K.heirs[t.key];
      }
      const aboard = Run.mode === 'voyage' && Voyage.spare(t.key) > 0; // from the hold: it was counted when it was built
      if (S.record && !aboard) {
        P().counters.built++;
        award('build', { g });
      }
      change();
    });
    g.listen('td:upgrade', ({ t, id }) => {
      if (id !== 'R') see('branches', t.key + '.' + id[0]);
      if (id[1] === '4') see('masteries', t.key + '.' + id);
      if (S.restoring) return;
      if (id[1] === '4' && S.record) award('mastery', { g, t });
      change();
    });
    g.listen('td:sell', ({ t, full }) => {
      if (full) {
        K.built = Math.max(0, K.built - 1);
        if (--K.kinds[t.key] <= 0) delete K.kinds[t.key];
        if (t.free) K.firstPaid = false;
        if (S.record && !t.cargo) P().counters.built = Math.max(0, P().counters.built - 1);
      } // an undo
      if (mod('inheritKills') && t.kills > (K.heirs[t.key] ? K.heirs[t.key].kills : 0))
        K.heirs[t.key] = { kills: t.kills, xp: t.xp || 0 };
      change();
    });
    g.listen('td:merge', ({ a, b }) => {
      see('fusions', [a.key, b.key].sort().join('+'));
      if (mod('fusionRefund')) {
        const back = Math.round(Math.max(0, b.spent - b.def.cost) * mod('fusionRefund'));
        refund(back);
        a.spent -= back; // a later sale does not pay it a second time
      }
      if (S.record) {
        P().counters.fusions++;
        award('merge', { g });
      }
      change();
    });
    g.listen('td:repair', ({ kind, level, cost }) => {
      see('ruins', kind);
      const k = level > 1 ? 'improved' : 'repaired';
      K[k] = num(K[k]) + 1;
      if (mod('freeRepair') && level === 1 && K.repaired === 1) refund(cost);
      if (S.record) {
        if (level === 1) P().village.repairs++;
        award('repair', { g });
      }
      change();
    });
    g.listen('td:reaction', ({ kind }) => {
      see('reactions', kind);
      K.reactions[kind] = (K.reactions[kind] || 0) + 1;
      if (mod('reactionGold') && !S.waveKinds[kind]) {
        S.waveKinds[kind] = true;
        pay(mod('reactionGold'));
      }
      if (S.record) {
        P().counters.reactions++;
        dirty = true;
        award('reaction', { g });
      }
    });
    g.listen('td:ability', ({ kind, phase, x, y, radius }) => {
      if (phase === 'cast' || (phase === 'impact' && kind !== 'meteor')) K.casts++;
      if (phase !== 'impact') return;
      see('abilities', kind);
      if (kind !== 'meteor' || !S.record) return;
      let hits = 0; // sent right after the blow, before the fallen are cleared away
      for (const e of g.enemies)
        if (e.hp <= 0 && !e.rewarded && !e.killedBy && Math.hypot(e.x - x, e.y - y) <= (radius || 1.6)) hits++;
      award('meteor', { g, hits });
    });
    g.listen('td:waveStart', ({ wave, early, def }) => {
      S.waveKinds = {};
      see('weather', (def && def.weatherKey) || g.weather.kind || 'clear');
      if (g.darkNow()) see('weather', 'night'); // surprises.js
      see('seasons', ['winter', 'spring', 'summer', 'autumn'][num(g.season)]);
      if (early > 0) {
        K.early++;
        for (const k of COOLDOWNS) if (g[k] > 0) g[k] = Math.max(0, g[k] - mod('earlyRecharge'));
        if (S.record) award('wave', { g });
      }
      if (mod('solstice') && wave % 3 === 1) S.solsticeEnd = g.gameTime + mod('solstice');
    });
    g.listen('td:bossSpawn', () => {
      if (mod('bossReady')) for (const k of COOLDOWNS) if (g[k] > 0) g[k] = 0;
    });
    g.listen('td:leak', ({ e }) => {
      if (mod('leakGold')) pay((e.reward ?? e.def.reward ?? 0) * mod('leakGold'));
      // Lives are already taken when this is sent, and defeat is checked at the end of the step: time enough to hold on.
      if (g.lives > 0 || !mod('secondWind')) return;
      if (K.winds < mod('secondWind')) {
        K.winds++;
        S.windEnd = g.gameTime + 3000;
        for (const e of g.enemies)
          if (e.hp > 0 && !e.leaked && !e.back && e.travel > 0)
            e.travel = Math.max(0, e.travel - (e.type === 'boss' ? 3 : 6));
        g.lensPulse?.(0.14, 600);
        g.showBanner?.('SECOND CHANCE', '#ffd34d');
        say('secondWind', {}, 2);
      }
      if (g.gameTime < S.windEnd) g.lives = 1;
    });
    g.listen('td:kill', ({ src }) => {
      if (S.record && src && src.kills >= 100) award('kill', { g, src });
    });
    g.listen('td:bossDeath', ({ e }) => {
      if (S.record && !isLesser(e)) {
        const v = P().village;
        v.bosses++;
        v.boss = v.boss || bossIdOf(e);
        dirty = true;
      }
      if (S.record)
        award('boss', {
          g,
          boss: isLesser(e) ? 'boss' : bossIdOf(e),
          src: e.killedBy,
          share: e.travel / ((g.laneOf?.(e) || g.path).total || 1),
        });
    });
    g.listen('td:waveClear', ({ wave, flawless, final, leaks }) => {
      if (!leaks) K.streak++;
      else K.streak = 0;
      if (mod('flawlessHeal') && wave % 3 === 0 && K.streak >= 3 && g.lives < livesOf(g))
        g.lives = Math.min(livesOf(g), g.lives + mod('flawlessHeal'));
      if (S.record) {
        if (flawless) P().counters.flawless++;
        if (Run.mode === 'endless') keepEndless(wave, g);
        award('clear', { g, wave });
        Profile.save();
        dirty = false;
      }
      if (!final) change();
      g.refreshHud?.();
    });
    // A wave starts: the last word on the time before it, also when it was called while foes still walked, or at once.
    g.listen('td:waveLeave', ({ early, called }) => {
      if (!S.record || !(S.unsaved || called)) return;
      S.unsaved = false;
      store(g, called ? { early, foes: g.walkers() } : undefined);
    });
    g.listen('td:dare', change);
    for (const n of ['td:wallBuild', 'td:wallMend', 'td:wallDrop']) g.listen(n, change); // road.js
    g.listen('td:boonOffer', () => {
      if (!S.restoring) {
        S.offerOpen = true;
        change();
      }
    });
    g.listen('td:boon', () => {
      if (!S.restoring) {
        S.offerOpen = false;
        change();
      }
    });
    g.listen('td:end', (stats) => {
      stats.saga = finish(g, stats);
    });

    // Every frame after the rules: things that run on the game clock, and the save between waves.
    let first = true;
    g.listen('postupdate', (time, delta) => {
      if (first) {
        first = false;
        // The first run of all: its first two waves have a mild sky, and calling early opens later (canCall).
        g.firstRun = S.speaks && isFirst();
        if (g.firstRun)
          for (const w of [1, 2])
            if (['fog', 'wind', 'storm'].includes(g.weatherPlan?.[w])) {
              g.weatherPlan[w] = 'clear';
              Waves.views.clear();
            }
        if (resume || Run.mode === 'voyage') {
          Sfx.hushed = true;
          try {
            if (resume) restore(g, resume);
            else Voyage.board(g);
          } finally {
            Sfx.hushed = false;
          }
        } else if (S.speaks)
          // The very first run opens with the prologue alone. The crew introduces itself after the first wave (attachStory).
          if (Run.mode !== 'campaign' || !say('prologue', {}, 2)) say('arrive', {}, 2);
      }
      const dt = g.gameTime - S.clock;
      S.clock = g.gameTime;
      if (dirty && S.record && (S.flushIn += delta || 16) > 8000) {
        S.flushIn = 0;
        dirty = false;
        Profile.save();
      } // a closed tab sends no goodbye
      if (dt > 0 && dt < 1000 && !g.over) {
        if (mod('lastLight') && g.lives <= 5) for (const k of COOLDOWNS) if (g[k] > 0) g[k] = Math.max(0, g[k] - dt);
        if (g.gameTime < S.solsticeEnd) for (const t of g.towers) if (t.cool > 0) t.cool -= dt / 3;
      }
      if (!S.unsaved || !S.record || g.waveActive || g.over || g.ending) return;
      S.saveIn += delta || 16;
      if (S.saveIn < 400) return; // several quick purchases make one save
      S.saveIn = 0;
      S.unsaved = false;
      store(g);
    });
    g.events.once('shutdown', () => {
      if (live === g) live = null;
      if (S.record && dirty) {
        dirty = false;
        Profile.save();
      }
    });
    if (S.speaks) attachStory(g);
    if (Run.mode === 'voyage') Voyage.attach(g);
  }

  function keepEndless(wave, g) {
    const p = P(),
      was = p.endless[Run.island];
    if (isGuest()) return false;
    if (was && was.wave >= wave) return false;
    p.endless[Run.island] = { wave, score: wave * 100 + num(g.runStats.kills), ms: Math.round(g.gameTime) };
    return true;
  }

  // Writes a finished run into the profile and says what it brought.
  function finish(g, stats) {
    if (Run.mode === 'voyage') return (Saga.lastResult = Voyage.finish(g, stats));
    const S = g.saga,
      p = P(),
      res = {
        mode: Run.mode,
        island: Run.island,
        difficulty: Run.difficulty,
        won: !!stats.won,
        stars: stats.stars || 0,
        newStars: 0,
        embers: 0,
        unlocked: [],
        achievements: [],
        goals: [], // met for the first time
        score: Score.of(stats, S.keep),
        parts: Score.parts(stats, S.keep),
        vs: null, // a challenge: { score (to beat), beaten }
        record: false,
        best: null,
        story: [],
        village: null, // what this run brought to the home village, see village.js
      };
    if (Run.vs) res.vs = { score: Run.vs.score, beaten: res.score > Run.vs.score, guest: Run.vs.guest };
    if (S.record && isGuest()) {
      dropRun();
      p.counters.runs++;
      p.counters.kills += num(stats.kills);
    } else if (S.record) {
      dropRun();
      const before = unlockedNow(false),
        farBefore = S.farBefore;
      p.counters.runs++;
      if (stats.won) p.counters.wins++;
      p.counters.kills += num(stats.kills);
      if (Run.mode === 'campaign') {
        const isle = p.best[Run.island] || (p.best[Run.island] = {});
        const mine = isle[Run.difficulty];
        res.best = mine ? { ...mine } : null;
        if (stats.won) {
          res.record = !mine || stats.stars > mine.stars || (stats.stars === mine.stars && stats.ms < mine.ms);
          res.newStars = Math.max(0, stats.stars - (mine ? mine.stars : 0));
          for (const d of DIFFICULTY_ORDER) {
            // a win counts for the gentler difficulties too
            const b = isle[d] || (isle[d] = { stars: 0, ms: 0, lives: 0, wins: 0 });
            if (d === Run.difficulty) b.wins++;
            if (stats.stars > b.stars || (stats.stars === b.stars && d === Run.difficulty && stats.ms < b.ms))
              Object.assign(b, { stars: stats.stars, ms: stats.ms, lives: stats.lives });
            if (d === Run.difficulty) break;
          }
          delete p.losses[Run.island];
          const done = p.goals[Run.island] || {};
          res.goals = Goals.met(Run.island, g).filter((id) => !done[id]);
          for (const id of res.goals) done[id] = true;
          if (res.goals.length) p.goals[Run.island] = done;
        } else {
          p.losses[Run.island] = num(p.losses[Run.island]) + 1;
          if (!Object.keys(isle).length) delete p.best[Run.island];
        }
      } else if (Run.mode === 'daily' && Run.day) {
        const was = p.daily[Run.day] || null;
        res.best = was;
        res.record = !was || res.score > was.score;
        if (stats.won && !(was && was.won)) p.dailyWins++;
        p.daily[Run.day] = {
          score: Math.max(res.score, was ? was.score : 0),
          won: !!stats.won || !!(was && was.won),
          wave: Math.max(stats.wave, was ? was.wave : 0),
        };
        countDay(p.days, Run.day, res.score);
        const days = Object.keys(p.daily).sort();
        while (days.length > 60) delete p.daily[days.shift()];
      } else if (Run.mode === 'endless') {
        res.best = farBefore;
        res.record = !farBefore || (p.endless[Run.island] && p.endless[Run.island].wave > farBefore.wave);
      }
      res.embers = earned(p) - S.embersBefore;
      const after = unlockedNow(false);
      const fresh = (kind, a, b) => b.filter((id) => !a.includes(id)).forEach((id) => res.unlocked.push({ kind, id }));
      fresh('island', before.islands, after.islands);
      fresh('tower', before.towers, after.towers);
      fresh('ability', before.abilities, after.abilities);
      fresh('endless', before.endless, after.endless);
      if (after.daily && !before.daily)
        res.unlocked.push({ kind: 'daily', id: 'daily' }, { kind: 'voyage', id: 'voyage' });
      award('end', { ...stats, g });
      res.achievements = S.won.slice();
      for (const u of res.unlocked) g.events.emit('td:unlock', u);
    }
    if (S.speaks) {
      const last = Story.next(stats.won ? 'victory' : 'defeat', {
        lives: stats.lives,
        wave: stats.wave,
        stars: stats.stars,
      });
      if (last) res.story.push(last);
      if (stats.won) {
        const more = Story.next('epilogue', {});
        if (more) res.story.push(more);
      }
    }
    if (S.record) {
      res.village = Village.news(S.villageBefore, p);
      dirty = false;
      Profile.save();
    }
    Saga.lastResult = res;
    return res;
  }

  // A fight of a voyage is over. won: the whole voyage; over: it ends here. step: how many stops are behind. Returns the embers it brought.
  function voyaged({ won, over, level, step, kills }) {
    const p = P(),
      v = p.voyage,
      was = earned(p);
    p.counters.kills += kills;
    if (over) v.runs++;
    if (won) v.won = Math.max(v.won, level);
    if (level > v.level) Object.assign(v, { level, step });
    else if (level === v.level) v.step = Math.max(v.step, step);
    dirty = false;
    Profile.save();
    return earned(p) - was;
  }

  // ---------- who speaks when ----------
  // rank 2 always speaks, 1 needs a short silence before it, 0 a long one. Game time, so speed and pause are respected.
  const HUSH = [16000, 7000];
  // kind: 'aside' has a scene said in the corner, without stopping the game.
  function say(trigger, ctx, rank = 0, kind = '') {
    const g = live,
      S = g && g.saga;
    if (!S || !S.speaks || S.restoring || !globalThis.Story) return null;
    if (rank < 2 && g.gameTime - num(S.saidAt, -1e9) < HUSH[rank]) return null;
    const out = Story.next(trigger, { wave: g.wave, lives: g.lives, season: num(g.season), ...ctx });
    if (!out) return null;
    if (kind) out.kind = kind;
    // A scene opens a few seconds after it is asked for and holds the game then. Until it is there nobody chats, least of all
    // somebody who introduces himself in it.
    S.saidAt = g.gameTime + (out.kind === 'scene' ? 5000 : (out.lines.length - 1) * 2500);
    g.events.emit('td:story', out);
    return out;
  }
  // Hearthrock has not been won yet, and the crew has not been met.
  const isFirst = () =>
    Run.mode === 'campaign' && Run.island === 'hearthrock' && !P().best.hearthrock && Story.fresh('arrive', {});
  function attachStory(g) {
    const told = {}; // foes, towers and reactions already remarked on in this run
    const once = (key, fn) => {
      if (!told[key] && fn()) told[key] = true;
    };
    let phase = 0,
      low = false,
      turn = 0;
    g.listen('td:waveStart', ({ wave, final, early, def }) => {
      if (Run.mode === 'endless' && wave > 12 && wave % 6 === 1) {
        say('endless', {}, 2);
        return;
      }
      if (wave > 1 && wave % 3 === 1) {
        say('season', {}, 2);
        return;
      }
      if (def && def.boss) return;
      if (wave === 1 && g.firstRun && say('prologueKing', {}, 2, 'aside')) return;
      turn++;
      if (early > 0 && turn % 2) say('early', {}, 0);
      else if (def && def.weatherKey !== 'clear' && turn % 2) say('weather', { weather: def.weatherKey }, 0);
      else say('waveStart', {}, 0);
    });
    g.listen('td:spawn', ({ e }) => {
      if (e.type === 'boss') return;
      if (e.elite) {
        once('elite' + g.wave, () => say('champion', { foe: e.type }, 1));
        return;
      }
      if (e.affix) once('affix', () => say('affix', { affix: e.affix }, 1));
      if (g.firstRun && g.wave === 1) {
        Story.next('foe', { foe: e.type }); // Wren is telling whose army this is; her word on goblins would come late
        return;
      }
      if (Story.fresh('foe', { foe: e.type })) once('foe.' + e.type, () => say('foe', { foe: e.type }, 1));
    });
    g.listen('td:bossSpawn', ({ e }) => {
      phase = 0;
      say('bossArrive', bossCtx(e), 2);
    });
    g.listen('td:bossPhase', ({ e }) => {
      phase++;
      say('bossPhase', { ...bossCtx(e), nth: phase }, bossIdOf(e) === 'king' ? 2 : 1);
    });
    g.listen('td:bossDeath', ({ e }) => {
      say('bossDefeat', bossCtx(e), 2);
    });
    g.listen('td:leak', () => {
      if (g.lives <= 0) return;
      if (g.lives <= 5 && !low) {
        low = true;
        say('lowLives', {}, 2);
      } else say('leak', {}, 0);
    });
    g.listen('td:waveClear', ({ flawless, final, wave, called }) => {
      if (wave === 1 && !called && Run.mode === 'campaign' && Run.island === 'hearthrock' && Story.fresh('arrive', {}))
        say('arrive', {}, 2);
      else if (!final && !called) say(flawless ? 'flawless' : 'cleared', {}, wave % 2 ? 1 : 0);
    });
    g.listen('td:build', ({ t }) => {
      if (Story.fresh('tower', { tower: t.key })) once('tower.' + t.key, () => say('tower', { tower: t.key }, 1));
    });
    g.listen('td:merge', ({ a, b }) => say('fusion', { fusion: [a.key, b.key].sort().join('+') }, 1));
    g.listen('td:reaction', ({ kind }) => {
      if (Story.fresh('reaction', { reaction: kind })) once('re.' + kind, () => say('reaction', { reaction: kind }, 1));
    });
    g.listen('td:mastery', ({ t }) => say('mastery', { tower: t.key }, 1));
    g.listen('td:boon', () => {
      const first = g.firstRun || !P().best.hearthrock;
      if (first && Run.mode === 'campaign' && Run.island === 'hearthrock' && say('prologueSpring', {}, 2)) return;
      say('boon', {}, 0);
    });
    g.listen('td:ability', ({ kind, phase: ph }) => {
      if (ph === 'impact') say('ability', { ability: kind }, Story.fresh('ability', { ability: kind }) ? 1 : 0);
    });
    g.listen('td:repair', () => say('repair', {}, 0));
  }

  // ---------- what other modules call ----------
  const Saga = (globalThis.Saga = {
    ISLANDS,
    DIFFICULTIES,
    DIFFICULTY_ORDER,
    PERKS,
    PERK_BRANCHES,
    ACHIEVEMENTS,
    EFFECTS,
    TOWERS_ALL,
    ABILITIES_ALL,
    FUSIONS_ALL,
    FOES_ALL,
    lastResult: null,
    island: islandOf,
    perk: perkOf,
    twist: twistOf,
    // The profile changed. now: write it at once, unless a test page is running.
    touched(now) {
      if (live && !live.saga.record) return;
      dirty = true;
      if (now) {
        dirty = false;
        Profile.save();
      }
    },
    // The island a new scene must use, or null for a fresh one (pickSeed in iso.js).
    seed() {
      if (!Run.resume) fromAddress();
      return Run.seed == null ? null : Run.seed >>> 0;
    },
    startRun,
    setRun,
    voyaged,
    canStart,
    savedRun,
    resumeRun,
    dropRun,
    daily,
    dayKey,
    attach,
    mod,
    perkState,
    buyPerk,
    refundPerks,
    score,
    bossIdOf,
    say,
    defaults: () => setRun({}),
    allows(kind, id) {
      if (kind === 'tower') return !Run.towers || Run.towers.includes(id);
      if (kind === 'ability') return !Run.abilities || Run.abilities.includes(id);
      if (kind === 'island') return unlockedNow().islands.includes(id);
      if (kind === 'mode')
        return id === 'campaign' || (id === 'daily' ? unlockedNow().daily : unlockedNow().endless.length > 0);
      return true;
    },
    nextIsland() {
      const open = unlockedNow(false).islands;
      return open.find((id) => !starsOf(id)) || P().last.island;
    },
    // Time left until the next daily island, in ms.
    dailyEndsIn(now = Date.now()) {
      const d = new Date(now);
      d.setHours(24, 0, 0, 0);
      return Math.min(DAY + 3600000, d.getTime() - now);
    },
    achievements() {
      const p = P(),
        s = live ? live.saga.keep : NO_TALLY;
      return ACHIEVEMENTS.map((a) => {
        const at = p.achievements[a.id] || 0,
          n = a.count ? a.count(s, p) : [at ? 1 : 0, 1];
        return {
          id: a.id,
          name: a.name,
          text: a.text,
          secret: !!a.secret,
          done: !!at,
          at,
          have: Math.min(n[0], n[1]),
          goal: n[1],
        };
      });
    },
  });
  setRun({ ...Run }); // fields a test put on Run before this file loaded are kept
  if (globalThis.TDSettings) {
    TDSettings.register('unlockAll', {
      def: false,
      label: 'Everything unlocked',
      group: 'game',
      tip: 'Opens every island, tower and ability. Stars and embers still count.',
    });
  }
  fromAddress();
})();
