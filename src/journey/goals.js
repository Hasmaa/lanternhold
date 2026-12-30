// Island goals: three on every island, each asking for another way to play. A goal counts when the island is won with it, on any
// difficulty; the first time it brings one ember.
//   GOALS[island]             [{ id, name, text, icon, no, need, have(k, g), lost(k, g) }]
//                             need and have: how much must be there at the end. lost: a rule was broken, for this run.
//                             no: the icon is shown struck out. All of them read the run's tally (S.keep in saga.js) and the towers.
//   Goals.state(goal, g)      { n, need, lost, met }: how it stands at this moment
//   Goals.met(island, g)      ids of the goals met now, for the end of a won run
//   Goals.watch(g, tally)     keeps the tally. Called by Saga.attach
// The interface is src/ui/goals_ui.js. What was reached is kept by saga.js (Profile.goal).
'use strict';

const GOALS = (() => {
  const count = (id, name, icon, need, text, have) => ({ id, name, icon, need, text, have, lost: () => false });
  const rule = (id, name, icon, text, lost, no = false) => ({ id, name, icon, need: 0, text, have: () => 0, lost, no });
  const without = (id, kind, name, icon, text) => rule(id, name, icon, text, (k) => !!k.kinds[kind], true);
  const on = (kind, ok) => (k, g) =>
    g.grounds.filter((o) => {
      const t = o.kind === kind && g.towerAt(o.c, o.r);
      return t && ok(t, o);
    }).length;
  return {
    hearthrock: [
      without('noCannon', 'cannon', 'No cannons', 'bomb', 'Win without building a cannon.'),
      count('rush', 'No waiting', 'hourglass', 5, 'Call 5 waves while foes are still on the road.', (k) => k.calls),
      count(
        'fused',
        'Two fusions',
        'gem',
        2,
        'Win with two fused towers standing.',
        (k, g) => g.towers.filter((t) => t.fused).length,
      ),
    ],
    saltmarsh: [
      without('noArcher', 'archer', 'No archers', 'arrow', 'Win without building an archer.'),
      count(
        'banks',
        'On the sand',
        'land',
        3,
        'Win with a tower on each of the three sandbanks.',
        on('tide', () => true),
      ),
      {
        ...count('extra', 'Extra foes', 'coin', 3, 'Take extra foes 3 times and stop them all.', (k) => k.dares),
        lost: (k) => k.dareLeaks > 0,
      },
    ],
    cinderpeak: [
      without('noFire', 'fire', 'No fire towers', 'flame', 'Win without building a fire tower.'),
      count('many', 'Many towers', 'ruin', 18, 'Win with 18 towers standing.', (k, g) => g.towers.length),
      count('mix', 'Chain reactions', 'star', 400, 'Set off 400 reactions in one run.', (k) =>
        Object.values(k.reactions).reduce((a, b) => a + b, 0),
      ),
    ],
    thornwood: [
      without('noFrost', 'frost', 'No frost towers', 'frost', 'Win without building a frost tower.'),
      {
        ...count(
          'grown',
          'Fully grown',
          'thorn',
          1,
          '',
          on('soil', (t, o) => (t.grown || 0) >= o.def.most),
        ),
        get text() {
          return `Win with a tower that has stood on deep soil for ${GROUND_KINDS.soil.most} waves.`;
        },
      },
      count('casts', 'Busy hands', 'meteor', 20, 'Use abilities 20 times in one run.', (k) => k.casts),
    ],
    throne: [
      rule(
        'apart',
        'Room to breathe',
        'eye',
        'Win with no tower next to another one in any wave.',
        (k, g) => k.crowded > 0 || Goals.crowded(g),
      ),
      rule('pairs', 'Two of each', 'rank', 'Win with at most two towers of each kind built.', (k) =>
        Object.values(k.kinds).some((n) => n > 2),
      ),
      rule('early', 'Built by wave 6', 'flag', 'Win without a new tower after wave 6.', (k) => k.late > 0),
    ],
  };
})();
globalThis.GOALS = GOALS;

globalThis.Goals = {
  state(goal, g) {
    const k = g.saga.keep,
      n = goal.have(k, g),
      lost = !!goal.lost(k, g);
    return { n: Math.min(n, goal.need), need: goal.need, lost, met: !lost && n >= goal.need };
  },
  met(island, g) {
    return (GOALS[island] || []).filter((o) => Goals.state(o, g).met).map((o) => o.id);
  },
  // Two towers side by side, corners included.
  crowded: (g) => g.towers.some((t) => !g.loneAt(t.c, t.r)),
  tally: () => ({ calls: 0, dares: 0, dareLeaks: 0, crowded: 0, late: 0 }),
  watch(g, k) {
    const see = () => {
        if (Goals.crowded(g)) k.crowded = 1; // between waves a neighbour can still be sold or fused
      },
      late = () => g.wave > 6 || (g.wave === 6 && !g.waveActive);
    g.listen('td:waveClear', ({ called }) => {
      if (called) k.calls++;
    });
    g.listen('td:waveStart', () => {
      if (g.queue.some((u) => u.purse)) k.dares++;
      see();
    });
    g.listen('td:leak', ({ e }) => {
      if (e && e.purse) k.dareLeaks++;
    });
    g.listen('td:build', () => {
      if (g.saga.restoring) return;
      if (late()) k.late++;
      if (g.waveActive) see();
    });
    g.listen('td:sell', ({ full }) => {
      if (full && late()) k.late = Math.max(0, k.late - 1); // an undo
    });
  },
};
