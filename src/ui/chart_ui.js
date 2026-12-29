// The page side of the sea chart: names over the islands and the card with everything about the one you look at.
// The sea itself is src/world3d/chart3d.js. Without live 3D the islands lie on a plain painted sea.
//   ChartUI.open({ mode: 'campaign' | 'endless' | 'daily', sail })   on the title scene. sail: the island that has just been opened;
//                    its fog lifts and the boat sets out for it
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
    card = null,
    going = false,
    hidden = -1,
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
      tall = document.documentElement.classList.contains('tall');
    return !r
      ? { right: 0, bottom: 0 }
      : tall
        ? { right: 0, bottom: innerHeight - r.top + 44 * Shell.u }
        : { right: innerWidth - r.left, bottom: 0 };
  };

  U.open = (o = {}) => {
    load();
    mode = o.mode || 'campaign';
    if ((mode === 'daily' && !day.open) || (mode === 'endless' && !end.open.length)) mode = 'campaign';
    dif = SagaLink.lastDifficulty();
    going = false;
    timers = [];
    const nx = isles.findIndex((q) => q.id === SagaLink.next()),
      here = isles.findIndex((q) => q.id === SagaLink.run().island),
      sail = o.sail ? isles.findIndex((q) => q.id === o.sail) : -1,
      at = sail > 0 ? sail - 1 : Math.max(0, here);
    sel =
      sail > 0
        ? sail - 1
        : mode === 'daily'
          ? isles.findIndex((q) => q.id === day.biome)
          : o.arrive && here >= 0 && isles[here].open
            ? here
            : Math.max(0, nx);
    hidden = sail;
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
        islands: isles.map((q, i) => ({ id: q.id, open: q.open && i !== hidden, lit: q.lit && i !== sail - 1 })),
        sel,
        at: isles[at].open ? at : 0,
        inset: inset(),
      });
    if (sail > 0) {
      timers.push(
        setTimeout(() => {
          if (live()) Chart3D.update(isles.map((q, i) => ({ id: q.id, open: q.open && i !== hidden, lit: q.lit })));
          Shell.cue('confirm');
        }, 1100),
        setTimeout(() => {
          hidden = -1;
          if (live()) Chart3D.reveal(sail);
          const f = labels.includes(document.activeElement);
          select(sail);
          if (f) Shell.focus(labels[sail]);
        }, 2300),
      );
    } else {
      const say = SagaLink.say('chart');
      if (say)
        timers.push(
          setTimeout(() => {
            if (U.on) hail(say.lines[0]);
          }, 1300),
        );
    }
    Shell.focus(labels[sel]);
  };
  // One line from the cast as the chart opens.
  function hail(l) {
    const s = Shell.stack.find((q) => q.name === 'chart');
    if (!s) return;
    const n = h('p.hail', { role: 'status' }, h('b', null, l.name), l.text);
    s.el.append(n);
    timers.push(
      setTimeout(() => n.classList.add('out'), 5200),
      setTimeout(() => n.remove(), 5700),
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
        btn('Almanac', () => AlmanacUI.open(), {
          icon: 'ember',
          cls: 'plain',
          cue: 'none',
          key: SagaLink.embers() ? String(SagaLink.embers()) : null,
        }),
        btn('Codex', () => CodexUI.open(), { icon: 'book', cls: 'plain', cue: 'none' }),
      ),
      ...labels,
      card,
    );
    el.addEventListener('pointermove', (e) => {
      if (live()) Chart3D.point((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    });
    draw();
  }
  function draw() {
    const q = isles[sel],
      open = can(sel) && sel !== hidden,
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
    labels.forEach((b, i) => {
      const o = isles[i],
        on = o.open && i !== hidden;
      b.className = `isle ${i === sel ? 'sel' : ''} ${on ? '' : 'fog'} ${can(i) ? '' : 'no'}`;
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
        rec = mode === 'daily' ? day.record : null;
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
                h(
                  'p.dim',
                  null,
                  `Everyone gets the same island today. The next one comes in ${Math.floor(day.endsIn / 36e5)} h ${Math.floor(day.endsIn / 6e4) % 60} min.`,
                ),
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
              ),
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
          story && h('p.dim.dt', null, d ? d.text : ''),
          h(
            'p.bestline',
            null,
            icon('clock'),
            story
              ? best && best.stars
                ? `Best: ${best.lives} lives in ${Shell.time(best.ms)}`
                : 'Not won yet'
              : mode === 'endless'
                ? eb
                  ? `Best: wave ${eb.wave}`
                  : 'Not played yet'
                : rec
                  ? `Your best today: ${rec.score}`
                  : 'Not played today',
          ),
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
      b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, 0)`;
    });
  }
  return U;
})();
