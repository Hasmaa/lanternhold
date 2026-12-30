// Two books. The codex: a page for everything you have met, with its live 3D model. The Keeper's Almanac: the perks that embers
// buy, drawn as three branches, and the list of deeds. Both open from the title, the chart, the pause menu.
//   CodexUI.open(kind?, id?, closed?)    AlmanacUI.open('perks' | 'deeds', closed?)     closed: called when the book is shut
// All content comes through SagaLink. Owner: shell.
'use strict';

// The barricade and the boulder.
Shell.icons.rock = '<path d="M3 14 5 7l6-4 7 2 3.500 7-2.500 7-7 2.500L5.500 19z"/>';
Shell.icons.wall =
  '<path d="M4 20 5.800 8 8 4l1.400 4.500L9 20zM10.500 20V7L12 3l1.500 4v13zM15 20l-.4-11.500L16 4l2.200 4L20 20z"/><path d="M2 12.500h20v3H2z"/>';

globalThis.CodexUI = (() => {
  const { h, icon } = Shell;
  const CHAPTERS = [
    ['towers', 'Towers', 'tower'],
    ['fusions', 'Fusions', 'fusion'],
    ['foes', 'Foes', 'sword'],
    ['bosses', 'Bosses', 'crown'],
    ['reactions', 'Reactions', 'spark'],
    ['abilities', 'Abilities', 'bolt'],
    ['affixes', 'Traits', 'medal'],
    ['ruins', 'Ruins', 'ruin'],
    ['road', 'The road', 'wall'],
    ['islands', 'Islands', 'map'],
    ['seasons', 'Seasons', 'sun'],
    ['weather', 'Weather', 'clock'],
    ['cast', 'People', 'heart'],
    ['tales', 'Tales', 'scroll'],
  ];
  const MODEL = {
    towers: (p, st) => ({
      kind: 'tower',
      id: p.id,
      nodes: { '': [], A: ['R', 'A2', 'A3'], B: ['R', 'B2', 'B3'], C: ['R', 'C2', 'C3'] }[st].filter(
        (n) => !p.nodes || p.nodes.some((q) => q.id === n),
      ),
      merge: null,
    }),
    fusions: (p) => ({ kind: 'tower', id: p.parts[0], nodes: ['R'], merge: { key: p.parts[1] } }),
    foes: (p) => ({ kind: 'foe', id: p.id }),
    bosses: (p) => ({ kind: 'foe', id: 'boss:' + p.id }),
    cast: (p) => ({ kind: 'cast', id: p.id, mood: 'calm' }),
  };
  const PIC = {
    reactions: 'spark',
    abilities: 'bolt',
    affixes: 'medal',
    ruins: 'ruin',
    road: 'wall',
    islands: 'map',
    seasons: 'sun',
    weather: 'clock',
    tales: 'scroll',
  };

  function open(kind = 'towers', id, closed) {
    let chap = kind,
      at = id || null,
      branch = '',
      cv = null,
      had = CHAPTERS.filter(([k]) => k === 'tales' || SagaLink.codex(k).length);
    const live = () => W3.on && globalThis.UI3 && UI3.page && !UI3.dead && UI3.cells.book;
    return Shell.open('codex', {
      title: 'Codex',
      focus: '.entry[aria-current=true]',
      closed: () => {
        globalThis.UI3?.page?.('book', null);
        closed?.();
      },
      build: (el, s) => {
        const tales = chap === 'tales',
          list = tales ? SagaLink.tales().map((t) => ({ ...t, name: t.title, seen: true })) : SagaLink.codex(chap);
        if (!list.some((p) => p.id === at)) at = (list.find((p) => p.seen) || list[0] || {}).id;
        const p = list.find((q) => q.id === at),
          n = list.filter((q) => q.seen).length;
        const to = (c) => {
            chap = c;
            at = null;
            branch = '';
            s.redraw();
            Shell.focus(el.querySelector('.marks [aria-selected=true]'));
          },
          pick = (i) => {
            if (at === i && !tales) return;
            at = i;
            branch = '';
            s.redraw();
          };
        const left = h(
          'div.leaf.l',
          null,
          h('h2', null, CHAPTERS.find((c) => c[0] === chap)[1]),
          !tales && h('p.dim', null, `${n} of ${list.length} met`),
          h(
            'div.entries.scroll',
            null,
            list.map((q) =>
              h(
                'button.entry',
                {
                  type: 'button',
                  'aria-current': String(q.id === at),
                  cls: q.seen ? '' : 'unknown',
                  onclick: () => pick(q.id),
                },
                q.seen ? q.name : 'Not met yet',
              ),
            ),
            !list.length && h('p.dim', null, 'Conversations you have seen are kept here. You can replay them.'),
          ),
        );
        const right = h('div.leaf.r');
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.book',
            null,
            h(
              'nav.marks',
              { role: 'tablist' },
              had.map(([k, name, ic]) =>
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': String(k === chap),
                    title: name,
                    onclick: () => to(k),
                  },
                  icon(ic),
                  h('span', null, name),
                ),
              ),
            ),
            h('div.spread', null, left, right),
            h(
              'button.close',
              { type: 'button', 'aria-label': 'Close', cue: 'none', onclick: () => s.close() },
              icon('x'),
            ),
          ),
        );
        globalThis.UI3?.page?.('book', null);
        if (!p) return;
        if (tales) {
          const sc = SagaLink.scene(p.id);
          right.append(
            h('h2', null, p.name),
            h('div.script.scroll', null, sc && sc.lines.map((l) => h('p', null, h('b', null, l.name), l.text))),
            sc &&
              Shell.btn(
                'Replay',
                () => {
                  const keep = TDSettings.get('storyScenes');
                  if (keep === false) TDSettings.set('storyScenes', true);
                  StoryUI.play(sc).then(() => {
                    if (keep === false) TDSettings.set('storyScenes', false);
                  });
                },
                { icon: 'play', cls: 'ink' },
              ),
          );
          return;
        }
        const m = MODEL[chap];
        cv = m && h('canvas.model', { cls: p.seen ? '' : 'shade' });
        right.append(
          h(
            'div.plate',
            { cls: m && live() ? '' : 'pic' },
            m && live() ? cv : icon(p.id === 'rock' ? 'rock' : PIC[chap] || 'star'),
          ),
          h(
            'div.about.scroll',
            null,
            h('h2', null, p.seen ? p.name : 'Not met yet'),
            p.role && p.seen && h('small.no', null, p.role),
            p.seen
              ? [
                  p.text && h('p', null, p.text),
                  p.tip && h('p.tipline', null, p.tip),
                  p.facts.length > 0 &&
                    h(
                      'dl.facts2',
                      null,
                      p.facts.map(([a, b]) => [h('dt', null, a), h('dd', null, b)]),
                    ),
                  p.nodes &&
                    p.nodes.length > 0 &&
                    h(
                      'div.paths',
                      null,
                      ['A', 'B', 'C']
                        .filter((b) => p.nodes.some((q) => q.id[0] === b))
                        .map((b) => {
                          const own = p.nodes.filter((q) => q.id[0] === b),
                            br = (p.branches || []).find((q) => q.id === b);
                          return h(
                            'button.path',
                            {
                              type: 'button',
                              'aria-pressed': String(branch === b),
                              onclick: () => {
                                branch = branch === b ? '' : b;
                                s.redraw();
                              },
                            },
                            h('b', null, br ? br.name : own[0].name),
                            own.map((q) => h('span', null, h('i', null, q.name), ' ', q.text)),
                          );
                        }),
                    ),
                ]
              : h(
                  'p.dim',
                  null,
                  {
                    towers: 'You unlock this tower later in the campaign.',
                    fusions: 'Two towers side by side, both with their first upgrade, can become this.',
                    foes: 'You have not met this foe yet.',
                    bosses: 'You have not fought this boss yet.',
                  }[chap] || 'You have not found this yet.',
                ),
          ),
        );
        if (m && live()) {
          Object.assign(UI3.cells.book, { key: null, talk: 0, season: 1, gift: null }, m(p, branch));
          UI3.page('book', cv);
          let x = null;
          cv.addEventListener('pointerdown', (e) => {
            x = e.clientX;
            cv.setPointerCapture(e.pointerId);
          });
          cv.addEventListener('pointermove', (e) => {
            if (x !== null) {
              UI3.cells.book.spin = (UI3.cells.book.spin || 0) + (e.clientX - x) * 0.012;
              x = e.clientX;
            }
          });
          cv.addEventListener('pointerup', () => {
            x = null;
          });
        }
      },
    });
  }
  return { open, CHAPTERS };
})();

globalThis.AlmanacUI = (() => {
  const { h, icon, btn } = Shell;
  function open(tab = 'perks', closed) {
    let at = tab,
      sel = null,
      lit = null;
    const say = SagaLink.say('almanac');
    return Shell.open('almanac', {
      title: "The Keeper's Almanac",
      focus: '.perk.can, .perk',
      closed: () => closed?.(),
      build: (el, s) => {
        const have = SagaLink.embers(),
          perks = SagaLink.perks(),
          deeds = SagaLink.achievements(),
          done = deeds.filter((d) => d.done).length;
        if (!perks.some((p) => p.id === sel))
          sel = (perks.find((p) => p.can) || perks.find((p) => !p.owned) || perks[0] || {}).id;
        const p = perks.find((q) => q.id === sel);
        const tabs = h(
          'nav.marks',
          { role: 'tablist' },
          [
            ['perks', 'Pages', 'ember'],
            ['deeds', 'Deeds', 'medal'],
          ].map(([k, name, ic]) =>
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                'aria-selected': String(k === at),
                onclick: () => {
                  at = k;
                  s.redraw();
                  Shell.focus(el.querySelector('.marks [aria-selected=true]'));
                },
              },
              icon(ic),
              h('span', null, name),
            ),
          ),
        );
        const purse = h(
          'div.purse',
          { title: 'You earn embers with stars, island goals, daily islands and long endless runs' },
          icon('ember'),
          h('b', null, String(have)),
          h('small', null, have === 1 ? 'ember to spend' : 'embers to spend'),
        );
        const body =
          at === 'deeds'
            ? h(
                'div.leaf.whole',
                null,
                h('h2', null, 'Deeds'),
                h('p.dim', null, `${done} of ${deeds.length} done`),
                h(
                  'div.deeds.scroll',
                  null,
                  deeds.map((d) =>
                    h(
                      'div.deed',
                      { cls: d.done ? 'done' : '' },
                      icon(d.done ? 'medal' : 'lock'),
                      h(
                        'span',
                        null,
                        h('b', null, d.secret && !d.done ? 'A secret' : d.name),
                        h('small', null, d.secret && !d.done ? 'This one is a secret.' : d.text),
                        !d.done &&
                          d.goal > 1 &&
                          h('i.prog', { style: { '--p': d.have / d.goal } }, h('em', null, `${d.have} of ${d.goal}`)),
                      ),
                    ),
                  ),
                ),
              )
            : h(
                'div.leaf.whole.tree',
                null,
                h('h2', null, "The Keeper's Almanac"),
                say
                  ? h('p.dim', null, h('q', null, say.lines[0].text), '  ', say.lines[0].name)
                  : h('p.dim', null, 'Permanent upgrades. You buy them with embers and keep them for every run.'),
                purse,
                h(
                  'div.branches',
                  null,
                  SagaLink.branches().map((b) => {
                    const own = perks.filter((q) => q.branch === b.id),
                      rows = Math.max(...own.map((q) => q.row));
                    return h(
                      'section.br',
                      { cls: b.id },
                      h('h3', null, b.name),
                      h(
                        'div.twig',
                        { style: { '--rows': rows } },
                        Array.from({ length: rows }, (_, r) =>
                          h(
                            'div.tier',
                            null,
                            own
                              .filter((q) => q.row === r + 1)
                              .map((q) =>
                                h(
                                  'button.perk',
                                  {
                                    type: 'button',
                                    'data-id': q.id,
                                    cls: `${q.owned ? 'own' : q.can ? 'can' : 'shut'} ${q.id === sel ? 'sel' : ''} ${lit === q.id ? 'lit' : ''}`,
                                    'aria-label': `${q.name}. ${q.text} ${q.owned ? 'Yours' : q.reason || `Costs ${q.cost}`}`,
                                    onclick: (e) => {
                                      if (e.detail === 0 && sel === q.id && q.can) {
                                        take(q);
                                        return;
                                      }
                                      sel = q.id;
                                      s.redraw();
                                    },
                                    onfocus: () => {
                                      if (sel !== q.id) {
                                        sel = q.id;
                                        detail();
                                        el.querySelectorAll('.perk').forEach((x) =>
                                          x.classList.toggle('sel', x.dataset.id === sel),
                                        );
                                      }
                                    },
                                  },
                                  icon(q.icon),
                                  h('small', null, q.owned ? icon('check') : [String(q.cost), icon('ember')]),
                                ),
                              ),
                          ),
                        ),
                      ),
                    );
                  }),
                ),
                h('div.detail'),
              );
        const detail = () => {
          const q = perks.find((x) => x.id === sel),
            d = el.querySelector('.detail');
          if (!d || !q) return;
          d.replaceChildren(
            h('div', null, h('h3', null, q.name), h('p', null, q.text), q.lore && h('p.lore', null, q.lore)),
            h(
              'div.act',
              null,
              q.owned
                ? h('span.mine', null, icon('check'), 'Yours')
                : btn(q.can ? `Buy for ${q.cost}` : q.reason, () => take(q), {
                    icon: q.can ? 'ember' : 'lock',
                    cls: 'ink',
                    off: !q.can,
                    cue: 'none',
                  }),
              perks.some((x) => x.owned) &&
                btn(
                  'Take all embers back',
                  async () => {
                    if (
                      await Shell.ask(
                        'Take back all embers?',
                        'You lose every upgrade you bought and get all your embers back.',
                        'Take back',
                        'Cancel',
                      )
                    ) {
                      SagaLink.refund();
                      lit = null;
                      s.redraw();
                      globalThis.TitleUI?.refresh();
                    }
                  },
                  { cls: 'thin' },
                ),
            ),
          );
        };
        const take = (q) => {
          if (!SagaLink.buy(q.id)) {
            Shell.cue('deny');
            return;
          }
          Shell.cue('confirm');
          lit = q.id;
          s.redraw();
          lit = null;
          globalThis.TitleUI?.refresh();
        };
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.book.alm',
            null,
            tabs,
            h('div.spread.one', null, body),
            h(
              'button.close',
              { type: 'button', 'aria-label': 'Close', cue: 'none', onclick: () => s.close() },
              icon('x'),
            ),
          ),
        );
        if (p && at === 'perks') detail();
      },
    });
  }
  return { open };
})();
