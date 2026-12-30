// The page side of the sea chart: names over the islands and the card with everything about the one you look at.
// The sea itself is src/world3d/chart3d.js. Without live 3D the islands lie on a plain painted sea.
//   ChartUI.open({ mode: 'campaign' | 'endless' | 'daily', sail })   on the title scene. sail: the island that has just been opened;
//                    its fog lifts and the boat sets out for it. pick: an island that was open before, to look at first.
//                    thaw: the last island, just won, with no other to open
//   ChartUI.from(game, o)    leaves a run for the chart, through the mist
// Owner: shell.
'use strict';

globalThis.ChartUI = (() => {
  const { h, icon, btn } = Shell,
    U = { on: false };
  const FLAT = [
      [0.2, 0.68],
      [0.3, 0.34],
      [0.46, 0.6],
      [0.58, 0.3],
      [0.72, 0.5],
    ],
    FLAT_TALL = [
      [0.28, 0.6],
      [0.7, 0.5],
      [0.32, 0.36],
      [0.7, 0.24],
      [0.36, 0.13],
    ];
  const live = () => W3.on && globalThis.Chart3D && Chart3D.ready && !Chart3D.dead;
  let mode = 'campaign',
    sel = 0,
    dif = 'keeper',
    isles = [],
    day = null,
    end = null,
    labels = [],
    widths = [],
    card = null,
    going = false,
    hidden = -1, // the island whose fog is about to lift
    fresh = -1, // the island just won: it thaws and its stars land
    told = false, // what is left after the campaign has been said
    iced = false, // its thaw is still to come
    timers = [];

  U.from = async (g, o = {}) => {
    if (U.leaving) return;
    U.leaving = true;
    await Shell.mist(1, 520);
    U.leaving = false;
    g.scene.start('IsoMenu', { to: 'chart', ...o });
  };

  const can = (i) =>
    mode === 'daily' ? isles[i].id === day.biome : mode === 'endless' ? end.open.includes(isles[i].id) : isles[i].open;
  function load() {
    isles = SagaLink.islands();
    day = SagaLink.daily();
    end = SagaLink.endless();
  }
  function pickDif() {
    const l = SagaLink.difficulties(isles[sel].id);
    if (!l.find((d) => d.id === dif && d.open)) dif = 'keeper';
  }
  const inset = () => {
    const r = card && card.getBoundingClientRect(),
      { classList: C } = document.documentElement,
      tall = C.contains('tall') && !C.contains('squat');
    return !r
      ? { right: 0, bottom: 0 }
      : tall
        ? { right: 0, bottom: innerHeight - r.top + 44 * Shell.u, top: UPRIGHT ? 50 * Shell.u : 0 }
        : { right: innerWidth - r.left, bottom: 0 };
  };

  U.open = (o = {}) => {
    load();
    mode = o.mode || 'campaign';
    if ((mode === 'daily' && !day.open) || (mode === 'endless' && !end.open.length)) mode = 'campaign';
    dif = SagaLink.lastDifficulty();
    going = false;
    timers = [];
    const after = mode === 'campaign' && !o.pick && (o.thaw || !o.arrive) ? SagaLink.after() : null;
    if (after) dif = after.difficulty;
    const nx = isles.findIndex((q) => q.id === (after ? after.island : SagaLink.next())),
      here = isles.findIndex((q) => q.id === SagaLink.run().island),
      sail = o.sail ? isles.findIndex((q) => q.id === o.sail) : -1,
      at = sail > 0 ? sail - 1 : Math.max(0, here);
    sel =
      sail > 0
        ? sail // the card is about the new island from the first moment, so a fast press sets sail for it
        : mode === 'daily'
          ? isles.findIndex((q) => q.id === day.biome)
          : o.pick
            ? isles.findIndex((q) => q.id === o.pick)
            : o.arrive && !after && here >= 0 && isles[here].open
              ? here
              : Math.max(0, nx);
    hidden = sail;
    fresh = sail > 0 ? sail - 1 : isles.findIndex((q) => q.id === o.thaw);
    iced = fresh >= 0;
    if (!can(sel))
      sel = Math.max(
        0,
        isles.findIndex((q, i) => can(i)),
      );
    pickDif();
    U.on = true;
    document.documentElement.classList.add('charted');
    globalThis.Music?.playChart?.();
    const s = Shell.open('chart', {
      title: 'The sea chart',
      quiet: true,
      back: () => U.leave(),
      focus: null,
      tick,
      fit: () => {
        if (live()) Chart3D.inset(inset());
      },
      build,
      closed: () => {
        U.on = false;
        timers.forEach(clearTimeout);
        document.documentElement.classList.remove('charted');
        if (globalThis.Chart3D) Chart3D.close();
      },
    });
    if (!s) return;
    if (live())
      Chart3D.open({
        islands: isles.map((q, i) => ({ id: q.id, open: q.open && i !== hidden, lit: q.lit && i !== fresh })),
        sel,
        at: isles[at].open ? at : 0,
        inset: inset(),
      });
    if (sail > 0) {
      timers.push(
        setTimeout(() => {
          if (live()) Chart3D.update(isles.map((q, i) => ({ id: q.id, open: q.open && i !== hidden, lit: q.lit })));
          thawCue();
        }, 700),
        setTimeout(unveil, 1900),
      );
    } else {
      if (fresh >= 0)
        timers.push(
          setTimeout(() => {
            if (live()) Chart3D.update(isles.map((q) => ({ id: q.id, open: q.open, lit: q.lit })));
            thawCue();
          }, 700),
          setTimeout(() => (fresh = -1), 2200),
        );
      if (o.pick) timers.push(setTimeout(() => live() && !going && Chart3D.sail(sel), 900));
      const say = o.thaw ? null : SagaLink.say('chart');
      if (after && (o.thaw || (!say && !told))) {
        told = true; // once a visit is enough
        timers.push(
          setTimeout(
            () => {
              if (!U.on) return;
              if (UPRIGHT) {
                // no room for sentences there: two counts in the free water beside the first island
                hail(
                  {
                    name: 'All five lanterns are lit',
                    text: [
                      h('span', null, `Won on Hollow: ${after.hollow} of 5`),
                      h('span', null, `Island goals: ${after.goals} of ${after.goalsOf}`),
                    ],
                  },
                  o.thaw ? 10000 : 7000,
                  '.todo',
                );
                return;
              }
              const l = [
                after.hollow < 5 && `win the islands on Hollow (${after.hollow} of 5)`,
                after.goals < after.goalsOf && `reach the island goals (${after.goals} of ${after.goalsOf})`,
              ].filter(Boolean);
              hail(
                {
                  name: 'All five lanterns are lit',
                  text: `${l.length ? `Still to do: ${l.join(', ')}. ` : ''}The Daily brings another island every day.`,
                },
                o.thaw ? 10000 : 7000,
              );
            },
            o.thaw ? 4200 : 1300, // the thaw is seen first
          ),
        );
      } else if (say)
        timers.push(
          setTimeout(() => {
            if (U.on) hail(say.lines[0]);
          }, 1300),
        );
    }
    Shell.focus(labels[sel]);
  };
  // The ice goes, and once the thaw is halfway (1.6 a second in chart3d.js) the lantern burns.
  function thawCue() {
    if (!iced) return;
    iced = false;
    Shell.cue('thaw');
    timers.push(setTimeout(() => U.on && Shell.cue('lantern'), 450));
  }
  // The fog lifts and the boat sets out. A press anywhere on the sea does it at once.
  function unveil() {
    if (hidden < 0) return;
    const i = hidden;
    hidden = fresh = -1; // its stars have landed
    if (live()) {
      Chart3D.update(isles.map((q) => ({ id: q.id, open: q.open, lit: q.lit })));
      if (sel === i && !going) Chart3D.sail(i);
    }
    thawCue(); // a press before the thaw brings that on too
    Shell.cue('unlock');
    draw();
  }
  // One line from the cast as the chart opens.
  function hail(l, ms = 5200, look = '') {
    const s = Shell.stack.find((q) => q.name === 'chart');
    if (!s) return;
    const n = h('p.hail' + look, { role: 'status' }, h('b', null, l.name), l.text);
    s.el.append(n);
    timers.push(
      setTimeout(() => n.classList.add('out'), ms),
      setTimeout(() => n.remove(), ms + 500),
    );
  }
  // Back to the title.
  U.leave = async () => {
    if (going) return;
    going = true;
    const t = TitleUI.scene;
    await Shell.mist(1, 420);
    Shell.closeAll();
    going = false;
    if (t && t.stale) {
      t.stale = false;
      t.resized();
    }
    if (t && UI3.cells.title) {
      UI3.cells.title.built = null;
    }
    if (t) {
      t.revealed = false;
      t.reveal(350);
    }
    Shell.mist(0, 700);
  };

  function select(i, quiet) {
    if (going || i < 0) return;
    unveil();
    const was = sel;
    sel = i;
    pickDif();
    if (live()) {
      Chart3D.select(i);
      if (can(i) && i !== hidden && isles[i].open) Chart3D.sail(i);
    }
    if (was !== i && !quiet) Shell.cue('hover');
    draw();
  }
  async function start(o) {
    if (going) return;
    const i = sel,
      old = SagaLink.saved();
    if (
      old &&
      !(await Shell.ask(
        'Start a new run?',
        `Your run on ${SagaLink.island(old.island).name}, wave ${Math.min(old.wave + 1, old.waves)}, is still waiting, and a new one takes its place. To go back to it, choose Continue on the title.`,
        'Start new run',
        'Cancel',
      ))
    )
      return;
    if (going) return;
    if (!SagaLink.start(o)) {
      Shell.cue('deny');
      return;
    }
    unveil();
    going = true;
    const s = Shell.stack.find((q) => q.name === 'chart');
    s.el.classList.add('leaving');
    if (live()) {
      document.documentElement.classList.add('misty');
      await Chart3D.dive(i);
    } else await Shell.mist(1, 500);
    const t = TitleUI.scene;
    if (t) t.cross();
    Shell.arrive(1300);
  }

  // The Almanac's button. It glows while the embers reach for something, and counts again when the book is shut.
  function purse() {
    const n = SagaLink.embers(),
      again = () => U.on && document.querySelector('.sea .alm')?.replaceWith(purse());
    return btn('Almanac', () => AlmanacUI.open('perks', again), {
      icon: 'ember',
      cls: `plain alm ${SagaLink.perks().some((p) => p.can) ? 'can' : ''}`,
      cue: 'none',
      key: n ? String(n) : null,
    });
  }
  function build(el, s) {
    labels = isles.map((q, i) =>
      h('button.isle', {
        type: 'button',
        cue: 'none',
        onclick: () => {
          if (i === sel && document.activeElement === labels[i] && can(i)) Shell.focus(card.querySelector('[data-go]'));
          else select(i);
        },
        onfocus: () => {
          if (i !== sel) select(i);
        },
      }),
    );
    card = h('aside.card.paper.isl', { 'aria-live': 'polite' });
    el.append(
      h(
        'header.sea',
        null,
        btn('Title', () => U.leave(), { icon: 'back', cls: 'plain', cue: 'none' }),
        h('h1', null, 'The Ember Sea'),
        h('span.sum', null, icon('star'), `${SagaLink.totalStars()} of 15`),
        purse(),
        btn('Codex', () => CodexUI.open(), { icon: 'book', cls: 'plain', cue: 'none' }),
      ),
      ...labels,
      card,
    );
    el.addEventListener('pointerdown', (e) => {
      if (e.target === el) unveil();
    });
    el.addEventListener('pointermove', (e) => {
      if (live()) Chart3D.point((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    });
    draw();
  }
  // The last seven days as lanterns: lit when won, half lit when played.
  function days() {
    const w = SagaLink.week();
    return h(
      'button.week',
      { type: 'button', title: 'Your daily islands', cue: 'none', onclick: () => DailyUI.open() },
      w.days.map((d) =>
        h(
          'span',
          {
            cls: `${d.won ? 'won' : d.played ? 'played' : ''} ${d.today ? 'today' : ''}`,
            title: `${d.key}: ${d.won ? 'won' : d.played ? 'played' : 'not played'}`,
          },
          icon('lantern'),
          h('small', null, d.today ? 'Today' : d.day),
        ),
      ),
      h('p', null, w.row > 1 ? `${w.row} days in a row` : 'Your daily islands', icon('next')),
    );
  }
  function draw() {
    const q = isles[sel],
      open = can(sel),
      difs = SagaLink.difficulties(q.id),
      d = difs.find((x) => x.id === dif),
      best = q.best && q.best[dif],
      after = isles[sel - 1],
      tab = (id, name, off) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(mode === id),
            'aria-disabled': off ? 'true' : null,
            onclick: () => {
              if (off) {
                Shell.cue('deny');
                return;
              }
              mode = id;
              if (id === 'daily')
                select(
                  isles.findIndex((x) => x.id === day.biome),
                  true,
                );
              else if (!can(sel))
                select(
                  isles.findIndex((x, i) => can(i)),
                  true,
                );
              else draw();
              Shell.focus(card.querySelector('.modes3 [aria-selected=true]'));
            },
          },
          name,
        );
    widths = [];
    labels.forEach((b, i) => {
      const o = isles[i],
        on = (o.open && i !== hidden) || (mode === 'daily' && can(i)); // today's island has a name even in the fog
      b.className = `isle ${i === sel ? 'sel' : ''} ${on ? '' : 'fog'} ${can(i) ? '' : 'no'} ${i === fresh ? 'won' : ''}`;
      b.setAttribute('aria-label', `${on ? o.name : 'An island hidden by fog'}, ${o.stars} of 3 stars`);
      b.replaceChildren(
        ...(on ? [h('b', null, o.name), Shell.stars(o.stars)] : [icon('lock'), h('b', null, 'Hidden by fog')]),
      );
    });
    const n = [
      h(
        'nav.modes3',
        { role: 'tablist' },
        tab('campaign', 'Campaign'),
        tab('endless', 'Endless', !end.open.length),
        tab('daily', 'Daily', !day.open),
      ),
    ];
    if (!open)
      n.push(
        h(
          'div.in',
          null,
          h('small.no', null, `Island ${q.n}`),
          h('h2', null, 'Hidden by fog'),
          h(
            'p',
            null,
            mode === 'endless'
              ? `Win on ${q.name} once to play it without a last wave.`
              : after
                ? `You cannot sail here yet. Win on ${after.name} to open it.`
                : 'You cannot sail here yet.',
          ),
        ),
        h(
          'footer',
          null,
          btn('Locked', () => 0, { icon: 'lock', off: true }),
        ),
      );
    else {
      const story = mode === 'campaign',
        eb = end.best[q.id],
        rec = mode === 'daily' ? day.record : null,
        record = story
          ? best &&
            best.stars &&
            `Best: ${best.lives} ${best.lives === 1 ? 'life' : 'lives'} left, in ${Shell.time(best.ms)}`
          : mode === 'endless'
            ? eb && `Best: wave ${eb.wave}`
            : rec && `Your best today: ${Score.say(rec.score)}`;
      n.push(
        h(
          'div.in.scroll',
          null,
          h('small.no', null, `Island ${q.n}  ·  ${q.epithet}`),
          h('h2', null, q.name),
          h('p.txt', null, q.text),
          mode === 'daily'
            ? h(
                'div.twists',
                null,
                day.twists.length > 0 && h('h3', null, `Today's twists`),
                day.twists.map((t) => h('p', null, h('b', null, t.name), t.text)),
                days(),
                h(
                  'p.dim',
                  null,
                  `${rec && rec.won ? 'You won it today and earned 1 ember.' : 'Win it today to earn 1 ember.'} Every tower is unlocked. New island in ${Math.floor(day.endsIn / 36e5)} h ${Math.floor(day.endsIn / 6e4) % 60} min.`,
                ),
              )
            : mode === 'endless'
              ? h(
                  'div.twists',
                  null,
                  h('p', null, 'There is no last wave. The foes get tougher until you lose.'),
                  h('p.dim', null, 'You earn 1 ember for every six waves past wave 12. Only your best island counts.'),
                )
              : h(
                  'dl',
                  null,
                  h('dt', null, 'Foes'),
                  h(
                    'dd',
                    null,
                    h(
                      'span.foes',
                      null,
                      q.foes.map((f) => h('span', null, SagaLink.foeName(f))),
                    ),
                  ),
                  h('dt', null, 'Boss'),
                  h('dd.boss', null, icon('crown'), SagaLink.bossName(q.boss)),
                  GROUND_OF[q.id] && h('dt', null, GROUND_KINDS[GROUND_OF[q.id]].many),
                  GROUND_OF[q.id] && h('dd', null, GROUND_KINDS[GROUND_OF[q.id]].text),
                ),
          story && GoalsUI.list(q.id),
        ),
        // What is chosen stays in sight; only what is read may scroll.
        h(
          'div.choose',
          null,
          story &&
            h(
              'div.difs',
              { role: 'radiogroup', 'aria-label': 'Difficulty' },
              difs.map((x) =>
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'radio',
                    'aria-checked': String(x.id === dif),
                    'aria-disabled': x.open ? null : 'true',
                    title: x.open ? x.text : `Win on Keeper first`,
                    onclick: () => {
                      if (!x.open) {
                        Shell.cue('deny');
                        return;
                      }
                      dif = x.id;
                      draw();
                      Shell.focus(card.querySelector('[aria-checked=true]'));
                    },
                  },
                  h('span.dn', null, x.open ? null : icon('lock'), x.name),
                  Shell.stars(SagaLink.stars(q.id, x.id)),
                ),
              ),
            ),
          story && d && d.id !== 'keeper' && h('p.dim.dt', null, d.text),
          record && h('p.bestline', null, icon('clock'), record),
        ),
        h(
          'footer',
          null,
          btn(
            { campaign: q.lit ? 'Sail again' : 'Set sail', endless: 'Set sail', daily: 'Set sail' }[mode],
            () => start({ mode, island: q.id, difficulty: story ? dif : 'keeper' }),
            { icon: 'lantern', cls: 'gold', go: true, cue: 'confirm' },
          ),
        ),
      );
    }
    card.classList.toggle('daily', mode === 'daily');
    card.replaceChildren(...n);
  }
  // The names follow the islands.
  function tick() {
    const l = live(),
      tall = document.documentElement.classList.contains('tall');
    labels.forEach((b, i) => {
      const p = l
        ? Chart3D.screen(i)
        : { x: (tall ? FLAT_TALL : FLAT)[i][0] * innerWidth, y: (tall ? FLAT_TALL : FLAT)[i][1] * innerHeight };
      if (!p) {
        b.style.opacity = 0;
        return;
      }
      b.style.opacity = '';
      const half = (widths[i] || (widths[i] = b.offsetWidth)) / 2 + 4; // a name at the edge stays on the page
      p.x = Math.min(innerWidth - half, Math.max(half, p.x));
      b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, 0)`;
    });
  }
  return U;
})();
