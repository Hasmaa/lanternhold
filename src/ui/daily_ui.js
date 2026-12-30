// The days of the daily island: how many in a row, the best score, five weeks as a calendar, and what the score is made of.
//   DailyUI.open()
//   DailyUI.board(result)   the score with its parts, for the end board of a daily island, a challenge or an endless run
'use strict';

globalThis.DailyUI = (() => {
  const { h, icon } = Shell,
    { say } = Score;
  const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;

  function open() {
    let pick = 0; // days ago
    return Shell.open('days', {
      title: 'Your daily islands',
      build: (el, s) => {
        const d = SagaLink.days(),
          today = SagaLink.week().back(0),
          // Whole weeks, Monday first; the last one holds today.
          wd = (new Date().getDay() + 6) % 7,
          cells = Array.from({ length: 35 }, (_, i) => 28 + wd - i),
          back = SagaLink.week().back,
          list = cells.map((n) => (n < 0 ? null : { n, ...back(n) })),
          day = SagaLink.dayOf(pick),
          rec = day.record;
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.daysc',
            null,
            h(
              'header',
              null,
              h('h2', null, 'Your daily islands'),
              h(
                'button.close',
                { type: 'button', 'aria-label': 'Close', onclick: () => s.close(), cue: 'none' },
                icon('x'),
              ),
            ),
            h(
              'div.trio',
              null,
              [
                [String(d.row), d.row === 1 ? 'day in a row' : 'days in a row'],
                [String(d.most), 'longest row'],
                [d.top ? say(d.top) : '-', d.topDay ? `best score, ${Score.day(d.topDay).slice(0, -5)}` : 'best score'],
              ].map(([v, l]) => h('span', null, h('b', null, v), h('small', null, l))),
            ),
            h(
              'div.halves',
              null,
              h(
                'div.cal',
                { role: 'group', 'aria-label': 'The last five weeks' },
                WEEK.map((w) => h('small.wd', { 'aria-hidden': 'true' }, w)),
                list.map((o) =>
                  !o
                    ? h('i')
                    : h(
                        'button',
                        {
                          type: 'button',
                          cls: `${o.won ? 'won' : o.played ? 'played' : ''} ${o.today ? 'today' : ''}`,
                          'aria-pressed': String(o.n === pick),
                          'aria-label': `${Score.day(o.key)}, ${o.won ? 'won' : o.played ? 'played' : 'not played'}`,
                          onclick: () => {
                            pick = o.n;
                            s.redraw();
                          },
                        },
                        icon('lantern'),
                        h('small', null, String(Number(o.key.slice(8)))),
                      ),
                ),
              ),
              h(
                'div.side',
                null,
                h('h3', null, day.today ? 'Today' : Score.day(day.key)),
                h('p.which', null, h('b', null, day.name)),
                day.twists.length > 0 && h('p.dim', null, day.twists.map((t) => t.name).join(' and ')),
                h(
                  'p',
                  null,
                  rec
                    ? `${rec.won ? 'Won' : `Lost on wave ${rec.wave}`}. Best score ${say(rec.score)}.`
                    : day.today
                      ? 'Not played yet.'
                      : 'Not played.',
                ),
                h(
                  'details.rules',
                  { open: !document.documentElement.classList.contains('up') },
                  h('summary', null, 'How the score is counted'),
                  h(
                    'dl',
                    null,
                    Score.RULES.flatMap((r) => [
                      h('dt', null, r.name + (r.note ? `, ${r.note}` : '')),
                      h('dd', null, `${r.each}${r.id === 'won' ? '' : ' each'}${r.most ? `, up to ${r.most}` : ''}`),
                    ]),
                  ),
                ),
              ),
            ),
            h(
              'p.dim.foot',
              null,
              today.played
                ? `The next island comes in ${left()}. Everybody gets the same one.`
                : d.row
                  ? `Play today's island to make it ${plural(d.row + 1, 'day')} in a row. Everybody gets the same one.`
                  : 'Everybody gets the same island each day. A new one comes at midnight.',
            ),
          ),
        );
      },
    });
  }
  const left = () => {
    const ms = SagaLink.daily().endsIn;
    return `${Math.floor(ms / 36e5)} h ${Math.floor(ms / 6e4) % 60} min`;
  };

  // r: SagaLink.result(stats)
  function board(r) {
    const run = SagaLink.run();
    if (!r.parts || (run.mode === 'campaign' && !r.vs)) return null;
    const vs = r.vs,
      guest = vs && vs.guest,
      was = run.mode === 'daily' && !guest && r.best ? r.best.score : 0,
      gap = vs ? r.score - vs.score : 0;
    const word = vs
      ? gap > 0
        ? `You beat ${say(vs.score)} by ${say(gap)}`
        : gap < 0
          ? `${say(-gap)} short of ${say(vs.score)}`
          : `The same as your friend: ${say(vs.score)}`
      : was
        ? r.score > was
          ? `Your best today was ${say(was)}`
          : `Your best today: ${say(was)}`
        : '';
    return h(
      'div.scoreb',
      { cls: vs ? (gap > 0 ? 'beat' : 'short') : '' },
      h('div.tot', null, h('small', null, 'Score'), h('b', null, say(r.score)), word && h('em', null, word)),
      h(
        'ul',
        null,
        r.parts
          .filter((p) => p.pts)
          .map((p) =>
            h(
              'li',
              null,
              h('small', null, p.id === 'won' ? p.name : `${p.name}: ${say(p.n)}`),
              h('b', null, `+${say(p.pts)}`),
            ),
          ),
      ),
    );
  }
  // What to come back for tomorrow, as one of the presents of the end board.
  function next() {
    const run = SagaLink.run();
    if (run.mode !== 'daily' || (run.vs && run.vs.guest)) return null;
    const { row } = SagaLink.week();
    if (!row) return null;
    return h(
      'button.gift.daysg',
      { type: 'button', onclick: open },
      icon('days'),
      h('span', null, h('small', null, `Next island in ${left()}`), `${plural(row, 'day')} in a row`),
      icon('next', 'on'),
    );
  }
  return { open, board, next };
})();
