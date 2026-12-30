// The page side of a voyage: the chart of stops, the card of the stop you look at, and the windows in which something is decided.
// What happens is in src/journey/voyage.js, the sea with its islands in src/world3d/chart3d.js and route3d.js. Without live 3D
// the stops lie on a plain painted sea. Looks: voyage.css.
//   VoyageUI.open({ arrive })    on the title scene          VoyageUI.from(game)    leaves a fight for the chart, through the mist
//   VoyageUI.ended(game, stats)  a fight is over (end_ui.js)  VoyageUI.say()         one line for the title: how the voyage stands
// Owner: shell.
'use strict';

globalThis.VoyageUI = (() => {
  const { h, icon, btn } = Shell,
    U = { on: false },
    KIND = {
      fight: ['sword', 'Fight'],
      hard: ['skull', 'Hard fight'],
      boss: ['crown', 'Boss'],
      merchant: ['bag', 'Merchant'],
      event: ['help', 'Meeting'],
      rest: ['heart', 'Rest'],
    },
    LOOK = { lighthouse: 'light', strait: 'light', crew: 'wreck', wreck: 'wreck', smugglers: 'wreck' },
    TOWER_PIC = {
      archer: 'arrow',
      cannon: 'bomb',
      frost: 'frost',
      fire: 'flame',
      lightning: 'bolt',
      thorn: 'thorn',
      beacon: 'lantern',
    },
    live = () => W3.on && globalThis.Chart3D && Chart3D.ready && !Chart3D.dead,
    lives = (n) => `${n} ${n === 1 ? 'life' : 'lives'}`;
  Shell.icons.bag =
    '<path d="M7.500 8V7a4.500 4.500 0 0 1 9 0v1H19l1.200 11.500c.1.900-.6 1.500-1.400 1.500H5.200c-.8 0-1.500-.6-1.400-1.500L5 8zm2.200 0h4.600V7a2.300 2.300 0 0 0-4.600 0z" fill-rule="evenodd"/>';
  let map = null, // the chart that is shown: of the voyage, or of the one that could begin
    plan = null, // { seed, level } before the start
    sel = -1,
    going = false,
    peek = false, // the window is put aside to look at the chart
    train = -1, // the tower that is being worked on
    labels = [],
    card = null,
    lines = null,
    of = {};

  const S = () => Voyage.state;
  const rich = (name, color = '#ffd34d') => {
    const c = h('canvas.pic', { width: 64, height: 64, 'aria-hidden': 'true' }),
      x = c.getContext && c.getContext('2d');
    if (!x || !UIK.ICONS[name]) return icon('star');
    x.translate(32, 32);
    x.scale(2.3, 2.3);
    UIK.ICONS[name](x, color);
    return c;
  };
  const towerPic = (k) => rich(TOWER_PIC[k] || 'tower', '#' + TOWERS[k].color.toString(16).padStart(6, '0'));
  const chips = (fx) =>
    h(
      'ul.fx',
      null,
      Voyage.say(fx).map((o) => h('li', { cls: o.good ? 'good' : 'bad' }, icon(o.icon), o.text)),
    );

  U.say = () => {
    const s = Voyage.busy && S();
    return s ? `Stop ${Math.min(VOYAGE.steps, s.path.length + (s.stage === 'sail' ? 1 : 0))} of ${VOYAGE.steps}` : '';
  };
  const levels = () => Math.max(1, SagaLink.voyage().open);
  const newSeed = () => 1 + Math.floor(Math.random() * 99999);

  // ---------- coming and going ----------
  function load() {
    const s = S();
    if (s) {
      map = Voyage.map;
      plan = null;
    } else {
      if (!plan) plan = { seed: newSeed(), level: levels() };
      map = Voyage.chart(plan.seed, plan.level);
    }
    of = {};
    for (const o of map.stops) of[o.step] = (of[o.step] || 0) + 1;
    const open = s ? Voyage.open() : map.steps[0].map((o) => o.id);
    sel = s && s.stage !== 'sail' ? s.at : s ? open[Math.floor((open.length - 1) / 2)] : -1;
  }
  const inset = () => {
    const r = card && card.offsetParent !== null && card.getBoundingClientRect(),
      C = document.documentElement.classList,
      tall = C.contains('tall') && !C.contains('squat');
    return !r || !r.width
      ? { right: 0, bottom: 0 }
      : tall
        ? { right: 0, bottom: innerHeight - r.top + 34 * Shell.u, top: 50 * Shell.u }
        : { right: innerWidth - r.left, bottom: 0, top: 30 * Shell.u };
  };
  const route = () => ({
    seed: map.seed,
    level: map.level,
    stops: map.stops.map((o) => ({
      id: o.id,
      step: o.step,
      lane: o.lane,
      kind: o.kind,
      biome: o.biome || ['hearthrock', 'saltmarsh', 'thornwood'][o.id % 3],
      look: LOOK[o.event] || '',
    })),
    links: map.stops.flatMap((o) => o.to.map((id) => [o.id, id])),
    open: S() ? Voyage.open() : map.steps[0].map((o) => o.id),
    path: S() ? S().path.slice() : [],
  });
  function sea() {
    if (live()) Chart3D.open({ route: route(), sel, at: S() && S().at !== null ? S().at : -1, inset: inset() });
  }

  U.open = () => {
    if (!Shell.on) return;
    load();
    going = peek = false;
    train = -1;
    U.on = true;
    globalThis.Music?.playChart?.();
    const s = Shell.open('voyage', {
      title: 'Voyage',
      cls: 'chart',
      quiet: true,
      back: () => (peek ? aside(false) : U.leave()),
      tick,
      fit: () => {
        if (live()) Chart3D.inset(inset());
        draw();
      },
      build,
      closed: () => {
        U.on = false;
        document.documentElement.classList.remove('charted');
        if (globalThis.Chart3D) Chart3D.close();
      },
    });
    if (!s) return;
    document.documentElement.classList.add('charted');
    sea();
    aim();
  };
  // Through the mist from the title.
  U.enter = async () => {
    if (U.busy || !TitleUI.scene) return;
    U.busy = true;
    await Shell.mist(1, 480);
    U.busy = false;
    Shell.closeAll();
    if (TitleUI.scene) U.open();
    Shell.mist(0, 800);
  };
  U.from = async (g) => {
    if (U.busy) return;
    U.busy = true;
    await Shell.mist(1, 520);
    U.busy = false;
    g.scene.start('IsoMenu', { to: 'voyage' });
  };
  U.leave = async () => {
    if (going) return;
    going = true;
    await Shell.mist(1, 420);
    Shell.closeAll();
    going = false;
    TitleUI.back();
    Shell.mist(0, 700);
  };
  // The fireworks or the dark play out first. A press cuts them short.
  U.ended = (g, s) => {
    if (g.endUp || !Shell.on) return;
    g.endUp = true;
    g.showHint?.(null);
    let gone = false;
    const next = () => {
        if (gone) return;
        gone = true;
        off();
        if (Shell.game === g) U.from(g);
      },
      off = () => {
        removeEventListener('pointerdown', next, true);
        removeEventListener('keydown', next, true);
      };
    setTimeout(() => {
      if (gone) return;
      addEventListener('pointerdown', next, true);
      addEventListener('keydown', next, true);
    }, 700);
    setTimeout(next, s.won ? ((g.dying || []).some((e) => e.type === 'boss') ? 3700 : 1500) : 1900);
    g.events.once('shutdown', () => {
      gone = true;
      off();
      g.endUp = false;
    });
  };

  function select(i) {
    if (going || i < 0 || i === sel) return;
    sel = i;
    if (live()) Chart3D.select(i);
    Shell.cue('hover');
    draw();
  }
  async function begin() {
    if (going) return;
    Voyage.start(plan);
    load();
    if (live()) Chart3D.way(route());
    if (live()) Chart3D.select(sel);
    Shell.cue('unlock');
    draw();
    aim();
  }
  async function sail(id) {
    if (going) return;
    const back = S().stage === 'fight'; // the page was closed in the middle of it
    if (!back && !Voyage.open().includes(id)) return Shell.cue('deny');
    const fight = back || Voyage.go(id);
    going = true;
    const s = Shell.stack.find((q) => q.name === 'voyage');
    s.el.classList.add('leaving');
    if (live()) Chart3D.way({ open: [], path: S().path.slice() });
    if (!fight) {
      if (live()) await Chart3D.sail(id);
      going = false;
      s.el.classList.remove('leaving');
      Shell.cue('open');
      draw();
      aim();
      return;
    }
    if (live()) {
      const there = Chart3D.sail(id);
      await Promise.race([there, new Promise((ok) => setTimeout(ok, 1500))]);
      document.documentElement.classList.add('misty');
      await Chart3D.dive(id);
    } else await Shell.mist(1, 500);
    Voyage.fight();
    if (TitleUI.scene) TitleUI.scene.cross();
    Shell.arrive(1300);
  }
  // The key and the focus go to what can be done now.
  const aim = () => {
    const s = Shell.stack.find((q) => q.name === 'voyage');
    if (s)
      Shell.focus(
        s.el.querySelector('.deal [data-go], .deal .pick:not([aria-disabled]), .isl [data-go]') ||
          s.el.querySelector('.stop.can'),
      );
  };

  // ---------- the page ----------
  function build(el) {
    labels = map.stops.map((o) =>
      h('button.stop', {
        type: 'button',
        cue: 'none',
        onclick: () => {
          if (o.id === sel) Shell.focus(card.querySelector('[data-go]'));
          else select(o.id);
        },
        onfocus: () => select(o.id),
      }),
    );
    card = h('aside.card.paper.isl', { 'aria-live': 'polite' });
    lines = h('div.flat', { 'aria-hidden': 'true' });
    el.append(lines, h('header.sea'), ...labels, card);
    el.addEventListener('pointermove', (e) => {
      if (live()) Chart3D.point((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    });
    draw();
  }
  function bar() {
    const s = S(),
      stat = (ic, text, title) => h('span.stat', { cls: ic, title }, icon(ic), text);
    return [
      btn('Title', () => U.leave(), { icon: 'back', cls: 'plain', cue: 'none' }),
      h('h1', null, 'Voyage'),
      s && [
        stat('heart', `${s.lives}`, `Lives: ${s.lives} of ${s.max}`),
        stat('coin', `${s.gold}`, 'Gold'),
        btn(`${s.hold.length}`, () => cargo(), {
          icon: 'tower',
          cls: 'plain on',
          title: 'Your towers and gifts',
          cue: 'none',
          sub: null,
        }),
        btn(`${s.gifts.length}`, () => cargo(), {
          icon: 'star',
          cls: 'plain on',
          title: 'Your towers and gifts',
          cue: 'none',
        }),
      ],
    ];
  }
  function draw() {
    const s = Shell.stack.find((q) => q.name === 'voyage'),
      el = s ? s.el : card && card.parentNode;
    if (!el || !card) return;
    const st = S(),
      open = st ? Voyage.open() : [],
      path = st ? st.path : [],
      reach = new Set(st ? (st.at === null ? map.steps[0].map((o) => o.id) : [st.at]) : map.steps[0].map((o) => o.id));
    for (const o of map.stops) if (reach.has(o.id)) o.to.forEach((i) => reach.add(i));
    el.querySelector('header.sea').replaceChildren(...[bar()].flat(3).filter(Boolean));
    labels.forEach((b, i) => {
      const o = map.stops[i],
        R = o.reward || {},
        prize = o.kind === 'fight' ? (R.gift ? 'star' : R.tower ? 'tower' : 'coin') : null,
        been = path.includes(i);
      b.className = `stop k-${o.kind} ${i === sel ? 'sel' : ''} ${open.includes(i) || (!st && !o.step) ? 'can' : ''} ${been ? 'been' : reach.has(i) ? '' : 'no'}`;
      b.setAttribute('aria-label', `Stop ${o.step + 1}: ${KIND[o.kind][1]}${been ? ', done' : ''}`);
      b.replaceChildren(
        icon(been && i !== (st && st.at) ? 'check' : KIND[o.kind][0]),
        ...(prize && !been ? [h('i', null, icon(prize))] : []),
      );
    });
    card.replaceChildren(...(sel < 0 ? harbour() : about(map.stops[sel])).filter(Boolean));
    el.querySelectorAll('.deal, .veil, .peek').forEach((q) => q.remove());
    const p = !going && decide();
    el.classList.toggle('busy', !!p);
    if (p)
      el.append(
        ...(peek
          ? [btn('Back to the choice', () => aside(false), { icon: 'back', cls: 'gold peek', cue: 'none' })]
          : [h('div.veil'), p]),
      );
    if (live()) Chart3D.inset(inset());
    flat();
  }
  function aside(on) {
    peek = on;
    draw();
    aim();
  }

  // Before the start: what a voyage is, and how hard it should be.
  function harbour() {
    const top = levels(),
      r = SagaLink.voyage(),
      pick = (n) => {
        plan = { seed: plan.seed, level: n };
        redo();
        Shell.focus(card.querySelector('.levels [aria-checked=true]'));
      },
      redo = () => {
        map = Voyage.chart(plan.seed, plan.level);
        const s = Shell.stack.find((q) => q.name === 'voyage');
        s.redraw();
        sea();
      };
    return [
      h(
        'div.in.scroll',
        null,
        h('h2', null, 'A new voyage'),
        h('p', null, 'Choose your way over seven stops. The last one is a boss.'),
        h('p', null, 'Towers, gifts, gold and lives sail with you. With 0 lives it is over.'),
        h('h3', null, `Level ${plan.level}`),
        h(
          'ul.rules',
          null,
          VOYAGE_LEVELS.slice(0, plan.level)
            .filter((l, i) => i || plan.level < 3) // from level 3 on the start is a different one
            .map((l) => h('li', null, l.text)),
        ),
      ),
      h(
        'div.choose',
        null,
        h(
          'div.levels',
          { role: 'radiogroup', 'aria-label': 'Level' },
          VOYAGE_LEVELS.map((l, i) =>
            h(
              'button',
              {
                type: 'button',
                role: 'radio',
                'aria-checked': String(plan.level === i + 1),
                'aria-disabled': i < top ? null : 'true',
                'aria-label': `Level ${i + 1}`,
                title: i < top ? `Level ${i + 1}` : `Win level ${i} first`,
                onclick: () => (i < top ? pick(i + 1) : Shell.cue('deny')),
              },
              i < top ? String(i + 1) : icon('lock'),
            ),
          ),
        ),
        h(
          'p.bestline',
          null,
          icon('flag'),
          r.won >= plan.level
            ? 'You have won this level.'
            : `${r.level === plan.level && r.step ? `Your best: ${r.step} of 7 stops. ` : ''}Win it for ${VOYAGE.embers} embers${plan.level < VOYAGE_LEVELS.length ? ' and the next level' : ''}.`,
        ),
        h(
          'div.seed',
          null,
          h('span.dim', null, `Chart ${plan.seed}`),
          btn(
            'Another chart',
            () => {
              plan.seed = newSeed();
              redo();
              Shell.focus(card.querySelector('.seed .btn'));
            },
            { cls: 'thin' },
          ),
        ),
      ),
      h('footer', null, btn('Set sail', begin, { icon: 'flag', cls: 'gold', go: true, cue: 'confirm' })),
    ];
  }

  // The card of one stop: what waits there and what it gives.
  function about(o) {
    const st = S(),
      fight = Voyage.FIGHTS.includes(o.kind),
      rows = [];
    let name = KIND[o.kind][1],
      text = '';
    if (fight) {
      const f = Voyage.foes(o);
      name = o.kind === 'boss' ? SagaLink.bossName(o.boss) : SagaLink.island(o.biome).name;
      rows.push(['Waves', `${o.waves}`]);
      rows.push(['Foes', f.foes.slice(0, 5).map(SagaLink.foeName).join(', ')]);
      if (f.champion) rows.push(['Champion', f.champion]);
      if (o.kind === 'boss') rows.push(['Island', SagaLink.island(o.biome).name]);
      for (const t of SagaLink.twists(o.twists)) rows.push(['Twist', [h('b', null, t.name + '. '), t.text]]);
      if (st && st.next && !st.path.includes(o.id))
        rows.push([
          'Your bet',
          `Foes have ${Math.round((st.next.hp - 1) * 100)}% more health. +${st.next.gold} gold if you win.`,
        ]);
    } else if (o.kind === 'event') {
      const e = VOYAGE_EVENTS.find((q) => q.id === o.event);
      name = e.name;
      text = e.text;
    } else if (o.kind === 'merchant') text = 'Sells two gifts, a tower and repairs. You see the prices there.';
    else text = `Repair the ship for +${VOYAGE.rest} lives, or give one of your towers an upgrade.`;
    const open = st ? Voyage.open().includes(o.id) : false,
      again = st && st.stage === 'fight' && st.at === o.id,
      been = st && st.path.includes(o.id) && !again,
      ahead = labels[o.id] && !labels[o.id].classList.contains('no');
    return [
      h(
        'div.in.scroll',
        null,
        h(
          'small.no',
          null,
          `Stop ${o.step + 1} of ${VOYAGE.steps}`,
          o.kind !== 'rest' && o.kind !== 'merchant' && `  ·  ${KIND[o.kind][1]}`,
        ),
        h('h2', null, name),
        text && h('p.txt2', null, text),
        rows.length > 0 &&
          h(
            'dl',
            null,
            rows.map(([a, b]) => [h('dt', null, a), h('dd', null, b)]),
          ),
        o.kind === 'event' &&
          Voyage.choices(o).map((c, i) =>
            h('div.either', null, h('b', null, c.name), chips(c.fx), !i && h('em', null, 'or')),
          ),
      ),
      // What it gives stays in sight; only the rest may scroll.
      fight &&
        h(
          'div.choose.gain2',
          null,
          h(
            'div.either.prize',
            null,
            h('b', null, 'When you win'),
            o.kind === 'boss'
              ? h('ul.fx', null, h('li.good', null, icon('flag'), 'The voyage is won'))
              : chips(o.reward),
          ),
        ),
      h(
        'footer',
        null,
        st
          ? open
            ? btn('Set sail', () => sail(o.id), { icon: 'flag', cls: 'gold', go: true, cue: 'confirm' })
            : again
              ? btn('Start the fight', () => sail(o.id), { icon: 'sword', cls: 'gold', go: true, cue: 'confirm' })
              : btn(been ? 'You were here' : ahead ? 'You can get here later' : 'Out of reach', () => 0, {
                  off: true,
                  icon: been ? 'check' : null,
                })
          : btn('Back', () => ((sel = -1), live() && Chart3D.select(-1), draw(), aim()), { icon: 'back', go: true }),
      ),
    ];
  }

  // ---------- windows ----------
  const pickCard = (o) =>
    h(
      'button.pick',
      {
        type: 'button',
        cls: o.cls,
        cue: 'confirm',
        'aria-disabled': o.off ? 'true' : null,
        onclick: (e) => {
          if (o.off) {
            e.stopPropagation();
            Shell.cue('deny');
          } else o.fn();
        },
      },
      o.pic,
      h(
        'span.what',
        null,
        o.tag && h('small.tagl', null, o.tag),
        h('b', null, o.name),
        o.text && h('span', null, o.text),
        o.fx && chips(o.fx),
      ),
      o.off ? h('em.off', null, o.off) : o.price !== undefined && h('em.price', null, icon('coin'), `${o.price}`),
    );
  const choose = (i, j) => {
    if (!Voyage.pick(i, j)) return Shell.cue('deny');
    train = -1;
    const s = S();
    if (s.stage === 'sail') {
      load();
      if (live()) {
        Chart3D.way(route());
        Chart3D.select(sel);
      }
    }
    draw();
    aim();
  };
  const giftOf = (id) => BOONS.find((b) => b.id === id);
  const giftCard = (id, more) => {
    const b = giftOf(id);
    return pickCard({
      pic: rich(UIK.boonIcon(b)),
      cls: b.rarity,
      tag: { common: 'Gift', rare: 'Rare gift', fabled: 'Fabled gift' }[b.rarity],
      name: b.name,
      text: b.text,
      ...more,
    });
  };
  const nodeText = (o) => {
    const n = o.n.length && TREES[o.k][o.n[o.n.length - 1]];
    return n ? `${n.name}: ${n.text}` : 'No upgrade yet';
  };
  const have = (k) => S().hold.filter((o) => o.k === k).length;
  const towerCard = (o, more) =>
    pickCard({
      pic: towerPic(o.k),
      tag: `${o.n.length} ${o.n.length === 1 ? 'upgrade' : 'upgrades'}${have(o.k) ? `, you have ${have(o.k)}` : ', new kind for you'}`,
      name: Voyage.nameOf(o),
      text: nodeText(o),
      ...more,
    });
  // What the fight before brought, over the first choice.
  function news() {
    const n = S().news;
    if (!n || !n.won) return null;
    return h(
      'p.news',
      null,
      h('b', null, 'Fight won. '),
      [
        `${lives(S().lives)} left`,
        n.got && `+${n.got} gold`,
        n.sold && `the ship has room for ${VOYAGE.room} towers, so the other ${n.sold} were sold for ${n.soldFor} gold`,
      ]
        .filter(Boolean)
        .join(', ') + '.',
    );
  }
  function decide() {
    const s = S();
    if (!s) return null;
    if (s.stage === 'won' || s.stage === 'lost') return result(s);
    const p = Voyage.todo();
    if (!p) return null;
    const box = (title, text, list, ...foot) =>
      h(
        'div.card.wood.deal',
        { cls: p.kind },
        news(),
        h('h2', null, title),
        text && h('p.lead', null, text),
        h('div.picks.scroll', { cls: 'n' + list.length }, list),
        h(
          'div.foot',
          null,
          btn('Look at the chart', () => aside(true), { icon: 'map', cls: 'plain', cue: 'none' }),
          ...foot,
        ),
      );
    if (p.kind === 'gift')
      return box(
        'Choose a gift',
        'It lasts until the end of the voyage.',
        p.picks.map((id, i) => giftCard(id, { fn: () => choose(i) })),
      );
    if (p.kind === 'tower')
      return box(
        'Choose a tower',
        'It comes aboard. Placing it on an island costs nothing.',
        p.picks.map((o, i) => towerCard(o, { fn: () => choose(i) })),
      );
    if (p.kind === 'merchant')
      return box(
        'Merchant',
        `You have ${s.gold} gold.`,
        p.items.map((it, i) => {
          const more = {
            fn: () => choose(i),
            price: it.cost,
            off: it.sold ? 'Sold' : s.gold < it.cost ? `${it.cost} gold: ${it.cost - s.gold} short` : '',
          };
          if (it.gift) return giftCard(it.gift, more);
          if (it.crate) return towerCard(it.crate, more);
          return pickCard({
            pic: rich('heart'),
            tag: 'Repair',
            name: `+${lives(it.lives)}`,
            text: `You have ${s.lives} of ${s.max}.`,
            ...more,
            off: more.off || (s.lives >= s.max ? 'All lives are there' : ''),
          });
        }),
        btn('Sail on', () => choose(-1), { icon: 'flag', cls: 'gold', cue: 'confirm' }),
      );
    if (p.kind === 'train') {
      const o = s.hold[train];
      if (!s.hold.some((q) => Voyage.nextOf(q).length))
        return box(
          'No tower to upgrade',
          'Every tower on board has all its upgrades.',
          [],
          btn('Sail on', () => choose(-1), { cls: 'gold', go: true }),
        );
      if (!o)
        return box(
          'Which tower?',
          'It gets one upgrade for nothing.',
          s.hold.map((q, i) => {
            const full = !Voyage.nextOf(q).length;
            return towerCard(q, {
              tag: `${q.n.length} ${q.n.length === 1 ? 'upgrade' : 'upgrades'}`,
              off: full ? 'All upgrades' : '',
              fn: () => {
                train = i;
                draw();
                aim();
              },
            });
          }),
        );
      return box(
        `${Voyage.nameOf(o)} tower`,
        'Choose the upgrade.',
        Voyage.nextOf(o).map((id) =>
          pickCard({
            pic: towerPic(o.k),
            name: TREES[o.k][id].name,
            text: TREES[o.k][id].text,
            fn: () => choose(train, id),
          }),
        ),
        btn('Another tower', () => ((train = -1), draw(), aim()), { icon: 'back', cls: 'plain' }),
      );
    }
    const e = p.kind === 'event' && VOYAGE_EVENTS.find((q) => q.id === map.stops[s.at].event),
      l = Voyage.picks();
    return box(
      e ? e.name : 'Rest',
      e ? e.text : 'The ship lies in a quiet bay. There is time for one of two things.',
      l.map((c, i) => pickCard({ name: c.name, fx: c.fx, off: c.off, fn: () => choose(i) })),
      l.every((c) => c.off) && btn('Sail on', () => choose(-1), { cls: 'gold', go: true }),
    );
  }
  function result(s) {
    const T = s.tally,
      won = s.stage === 'won',
      next = won && s.level < VOYAGE_LEVELS.length,
      row = (a, b) => h('span', null, h('b', null, b), h('small', null, a)),
      stops = s.path.length - (won ? 0 : 1);
    return h(
      'div.card.wood.deal.over',
      { cls: won ? 'won' : 'lost' },
      h('h2', null, won ? 'The voyage is won' : 'The voyage is over'),
      h(
        'p.lead',
        null,
        won
          ? `You beat ${SagaLink.bossName(map.stops[s.at].boss)} on level ${s.level} with ${lives(s.lives)} left.`
          : `You lost your last life at stop ${s.path.length} of ${VOYAGE.steps}, in wave ${s.news ? s.news.wave : 1}.`,
      ),
      h(
        'div.trail',
        { 'aria-label': `${stops} of ${VOYAGE.steps} stops` },
        Array.from({ length: VOYAGE.steps }, (_, i) => {
          const o = map.stops[s.path[i]];
          return h('span', { cls: i < stops ? 'on' : o ? 'fell' : '' }, icon(o ? KIND[o.kind][0] : 'x'));
        }),
      ),
      h(
        'div.sums',
        null,
        row('fights won', T.fights),
        row('foes beaten', T.kills),
        row('gifts', s.gifts.length),
        row('time', Shell.time(T.ms)),
      ),
      s.news && s.news.embers > 0 && h('p.gain', null, icon('ember'), `+${s.news.embers} embers for the Almanac`),
      next && h('p.gain', null, icon('flag'), `Level ${s.level + 1} is open: ${VOYAGE_LEVELS[s.level].text}`),
      s.news &&
        s.news.village &&
        h(
          'div.gifts',
          null,
          VillageUI.gift(
            { village: { built: s.news.village.map((id) => Village.byId[id]).filter(Boolean), next: Village.next() } },
            async () => {
              await U.leave();
              VillageUI.open();
            },
          ),
        ),
      h(
        'div.foot',
        null,
        btn('Title', () => U.leave(), { icon: 'house', cue: 'none' }),
        btn(
          'New voyage',
          () => {
            plan = { seed: newSeed(), level: next ? Math.min(levels(), s.level + 1) : Math.min(levels(), s.level) };
            Voyage.drop();
            load();
            Shell.stack.find((q) => q.name === 'voyage').redraw();
            sea();
            aim();
          },
          { icon: 'flag', cls: 'gold', go: true, cue: 'confirm' },
        ),
      ),
    );
  }
  // Everything on board.
  function cargo() {
    const s = S();
    Shell.open('cargo', {
      title: 'On board',
      build: (el, w) =>
        el.append(
          h('div.veil', { onclick: () => w.close() }),
          h(
            'div.card.wood.cargoc',
            null,
            h(
              'header',
              null,
              h('h2', null, 'On board'),
              h('button.close', { type: 'button', 'aria-label': 'Close', onclick: () => w.close() }, icon('x')),
            ),
            h(
              'div.scroll.lists',
              null,
              h('h3', null, `Towers: ${s.hold.length}`),
              h(
                'p.dim',
                null,
                `Placing them costs nothing. After a fight the best ${VOYAGE.room} sail on, and the others are sold for all the gold in them.`,
              ),
              h(
                'ul.goods',
                null,
                s.hold.map((o) =>
                  h(
                    'li',
                    null,
                    towerPic(o.k),
                    h(
                      'span',
                      null,
                      h('b', null, Voyage.nameOf(o)),
                      h('small', null, `${nodeText(o)}${o.x ? `. ${o.x} kills` : ''}`),
                    ),
                  ),
                ),
              ),
              h('h3', null, `Gifts: ${s.gifts.length}`),
              h(
                'ul.goods',
                null,
                s.gifts
                  .map(giftOf)
                  .map((b) =>
                    h(
                      'li',
                      null,
                      rich(UIK.boonIcon(b)),
                      h('span', null, h('b', null, b.name), h('small', null, b.text)),
                    ),
                  ),
              ),
            ),
            Voyage.busy &&
              btn(
                'Give up this voyage',
                async () => {
                  if (
                    !(await Shell.ask(
                      'Give up this voyage?',
                      'It ends here, and everything on board is gone.',
                      'Give up',
                      'Sail on',
                      true,
                    ))
                  )
                    return;
                  Voyage.drop();
                  Shell.close('cargo');
                  load();
                  Shell.stack.find((q) => q.name === 'voyage').redraw();
                  sea();
                },
                { cls: 'plain', icon: 'x' },
              ),
          ),
        ),
    });
  }

  // ---------- every frame ----------
  const wide = () => innerWidth / innerHeight > 1.12;
  // Without the live chart: the same places on a plain sea.
  function flatAt(o) {
    const i = inset(),
      [x, z] = Route3D.place(o, of[o.step], map.seed, wide()),
      w = innerWidth - i.right,
      H = innerHeight - i.bottom - (i.top || 0);
    return wide()
      ? { x: ((x + 125) / 250) * w, y: (i.top || 0) + ((z + 78) / 156) * H }
      : { x: ((x + 72) / 144) * w, y: (i.top || 0) + ((z + 118) / 236) * H };
  }
  function flat() {
    lines.replaceChildren();
    if (live()) return;
    const path = S() ? S().path : [];
    lines.innerHTML = `<svg width="100%" height="100%">${map.stops
      .flatMap((a) =>
        a.to.map((id) => {
          const p = flatAt(a),
            q = flatAt(map.stops[id]),
            on = path.includes(a.id) && path.includes(id);
          return `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" class="${on ? 'on' : ''}"/>`;
        }),
      )
      .join('')}</svg>`;
  }
  function tick() {
    const l = live();
    labels.forEach((b, i) => {
      const p = l ? Chart3D.screen(i) : flatAt(map.stops[i]);
      b.style.opacity = p ? '' : 0;
      if (p)
        b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, ${l ? '-18%' : '-50%'}) scale(${i === sel ? 1.2 : 1})`;
    });
  }
  return U;
})();
