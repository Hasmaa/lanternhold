// The home village: people from the islands move in, and it grows with what the player does, in lost runs too. It is for looking at
// and changes no rule. What stands is worked out from the profile, so an older profile has at once what it has earned.
//   Village.STEPS             [{ id, name, need, have(p), left(n) }]   left(n): what is still to do, in words
//   Village.built(p)          ids of what stands            Village.fresh(p)   those of them the player has not looked at yet
//   Village.next(p)           the open step that is nearest: { step, have, need, left }, or null when all stand
//   Village.news(was, p)      after a run: { built: [steps], next }; was: the ids that stood before it
//   Village.blank()  clean(raw, p)   its part of the profile: { seen: [ids], boss, bosses, repairs }
// Drawn by src/world3d/village.js, shown by src/ui/village_ui.js; saga.js counts and saves.
'use strict';

globalThis.Village = (() => {
  const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
  const won = (p, id) => Object.values(p.best[id] || {}).some((b) => b.stars > 0);
  const kills = (id, name, need) => ({
    id,
    name,
    need,
    have: (p) => p.counters.kills,
    left: (n) => `Beat ${many(n, 'more foe', 'more foes')}`,
  });
  const island = (id, name, isle, title) => ({
    id,
    name,
    isle,
    need: 1,
    have: (p) => (won(p, isle) ? 1 : 0),
    left: () => `Win ${title}`,
  });
  const BOSS = {
    warden: 'Warden',
    tidemother: 'Tidemother',
    kiln: 'Kiln Giant',
    briar: 'Briar Queen',
    king: 'Hollow King',
  };
  const STEPS = [
    kills('cottage', 'First cottage', 60),
    {
      id: 'lamps',
      name: 'Street lamps',
      need: 6,
      have: (p) => p.counters.flawless,
      left: (n) => `Clear ${many(n, 'more wave', 'more waves')} without losing a life`,
    },
    { id: 'statue', name: 'Statue', need: 1, have: (p) => p.village.bosses, left: () => 'Beat a boss' },
    kills('bakery', 'Bakery', 400),
    {
      id: 'smithy',
      name: 'Smithy',
      need: 40,
      have: (p) => p.counters.built,
      left: (n) => `Build ${many(n, 'more tower', 'more towers')}`,
    },
    {
      id: 'market',
      name: 'Market',
      need: 4,
      have: (p) => p.village.repairs,
      left: (n) => `Repair ${many(n, 'more old building', 'more old buildings')}`,
    },
    island('pier', 'Pier and boats', 'hearthrock', 'Hearthrock'),
    {
      id: 'garden',
      name: 'Vegetable garden',
      need: 1,
      have: (p) => Object.keys(p.daily).length,
      left: () => 'Play a daily island',
      after: 'hearthrock',
    },
    kills('inn', 'Inn', 1200),
    {
      id: 'charts',
      name: 'Chart house',
      need: 6, // stops behind the ship: the seventh is the last
      have: (p) => (p.voyage.won ? 6 : p.voyage.step),
      left: () => 'Reach the last stop of a voyage',
      after: 'hearthrock',
    },
    island('fishers', 'House of the fishers', 'saltmarsh', 'Saltmarsh'),
    island('kiln', 'Pottery', 'cinderpeak', 'Cinderpeak'),
    kills('mill', 'Windmill', 3000),
    {
      id: 'light',
      name: 'Lighthouse',
      need: 1,
      have: (p) => p.voyage.won,
      left: () => 'Win a voyage',
      after: 'hearthrock',
    },
    island('orchard', 'Orchard', 'thornwood', 'Thornwood'),
    island('tower', 'Bell tower', 'throne', 'The Hollow Throne'),
  ];
  const byId = Object.fromEntries(STEPS.map((s) => [s.id, s]));
  const P = () => globalThis.Profile?.get(),
    done = (s, p) => s.have(p) >= s.need,
    built = (p = P()) => (p && p.village ? STEPS.filter((s) => done(s, p)).map((s) => s.id) : []);
  // What can be done now: of the islands the first that has not been won; dailies and voyages open with the first win.
  const open = (s, p) =>
    (s.after ? won(p, s.after) : !s.isle) || s === STEPS.filter((q) => q.isle).find((q) => !done(q, p));
  const view = (s, p) => {
    const have = Math.min(s.need, Math.floor(s.have(p)));
    return { step: s, have, need: s.need, done: have >= s.need, left: s.left(s.need - have) };
  };
  function next(p = P()) {
    let best = null;
    for (const s of p && p.village ? STEPS : [])
      if (!done(s, p) && open(s, p)) {
        const v = view(s, p);
        if (!best || v.have / v.need > best.have / best.need) best = v;
      }
    return best;
  }
  const blank = () => ({ seen: [], boss: '', bosses: 0, repairs: 0 });
  const count = (v) => (typeof v === 'number' && v > 0 && Number.isFinite(v) ? Math.floor(v) : 0);
  // p: the rest of the profile, already cleaned. A profile from before the village tells what it can: every island won had a boss,
  // and each kind of old building it knows was repaired once.
  function clean(raw, p) {
    const v = blank(),
      r = raw && typeof raw === 'object' ? raw : {},
      old = r !== raw; // from before the village
    if (Array.isArray(r.seen)) v.seen = STEPS.map((s) => s.id).filter((id) => r.seen.includes(id));
    v.bosses = old ? STEPS.filter((s) => s.isle && won(p, s.isle)).length : count(r.bosses);
    v.boss = Object.hasOwn(BOSS, r.boss) ? r.boss : v.bosses ? 'warden' : '';
    v.repairs = old ? Object.keys(p.seen.ruins).length : count(r.repairs);
    return v;
  }
  return {
    STEPS,
    byId,
    BOSS,
    built,
    next,
    blank,
    clean,
    list: (p = P()) => STEPS.map((s) => view(s, p)),
    name: (s, p = P()) =>
      s.id === 'statue' && p && BOSS[p.village.boss] ? `Statue of the ${BOSS[p.village.boss]}` : s.name,
    fresh: (p = P()) => built(p).filter((id) => !p.village.seen.includes(id)),
    look(p = P()) {
      const l = p ? built(p) : [];
      if (p && p.village) p.village.seen = [...new Set([...p.village.seen, ...l])];
      return l;
    },
    news(was, p = P()) {
      return {
        built: built(p)
          .filter((id) => !was.includes(id))
          .map((id) => byId[id]),
        next: next(p),
      };
    },
  };
})();
