// The end of a run, one thing at a time: the fireworks or the dark; the stars (cheer) when the win brought something new; the
// story; a present for each new tower or ability (gifts); then one board with how the lives went wave by wave, what each kind
// of tower did, the best tower or, after a defeat, what got through and what to try. Any press goes on to the next at once.
//   showEndScreen(stats, now)   called by endGame (combat.js). stats is the td:end payload; stats.saga adds what the campaign gave
// endArgs and endBox.visible stay for the sound hooks. Owner: shell.
'use strict';

globalThis.EndUI = (() => {
  const { h, icon, btn } = Shell,
    NS = 'http://www.w3.org/2000/svg';
  const s_ = (tag, at, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const k in at) e.setAttribute(k, at[k]);
    e.append(...kids);
    return e;
  };
  const short = shortNumber;

  // What every kind of tower did, sold ones too: [{ key, name, n, dmg, kills }], most damage first.
  function byKind(towers, gone) {
    const m = {},
      put = (key, name, n, dmg, kills) => {
        const o = m[name] || (m[name] = { key, name, n: 0, dmg: 0, kills: 0 });
        o.n += n;
        o.dmg += dmg || 0;
        o.kills += kills || 0;
      };
    for (const t of towers) put(t.key, t.fused ? t.fused.name : t.def.name, 1, t.dmgTotal, t.kills);
    for (const o of gone || []) put(o.key, o.name, 0, o.dmg, o.kills);
    return Object.values(m)
      .filter((o) => o.dmg > 0 || o.n)
      .sort((a, b) => b.dmg - a.dmg);
  }
  // The lives after each wave: [{ wave, lives }], beginning before the first.
  function livesLine(hist, stats) {
    const l = hist.slice(),
      e = l[l.length - 1];
    if (!e || e.wave < stats.wave || e.lives !== stats.lives)
      l.push({ wave: Math.max(stats.wave, e ? e.wave : 0), lives: Math.max(0, stats.lives) });
    return l.filter((p, i) => i === l.length - 1 || l[i + 1].wave !== p.wave);
  }

  function livesChart(line, max) {
    const W = 300,
      H = 116,
      L = 24,
      R = 10,
      T = 12,
      B = 20,
      x0 = line[0].wave,
      x1 = Math.max(x0 + 1, line[line.length - 1].wave),
      X = (w) => L + ((w - x0) / (x1 - x0)) * (W - L - R),
      Y = (v) => T + (1 - v / max) * (H - T - B);
    let d = `M${X(x0)} ${Y(line[0].lives)}`;
    for (let i = 1; i < line.length; i++) d += `H${X(line[i].wave)}V${Y(line[i].lives)}`;
    const svg = s_('svg', {
        viewBox: `0 0 ${W} ${H}`,
        class: 'plot',
        role: 'img',
        'aria-label': 'Lives after each wave: ' + line.map((p) => `wave ${p.wave}, ${p.lives}`).join('; '),
      }),
      last = line[line.length - 1];
    for (const v of [0, max / 2, max])
      svg.append(
        s_('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: v ? 'gridl' : 'axisl' }),
        s_('text', { x: L - 5, y: Y(v) + 3.5, 'text-anchor': 'end' }, String(Math.round(v))),
      );
    const step = Math.max(1, Math.ceil((x1 - x0) / 6));
    for (let w = x0; w <= x1; w += step)
      svg.append(s_('text', { x: X(w), y: H - 5, 'text-anchor': 'middle' }, w ? String(w) : 'Start'));
    svg.append(
      s_('path', { d: `${d}V${Y(0)}H${X(x0)}Z`, class: 'areaf' }),
      s_('path', { d, class: 'linef', pathLength: 1 }),
      s_('circle', { cx: X(last.wave), cy: Y(last.lives), r: 4, class: 'dotf' }),
    );
    const cross = s_('g', { class: 'cross' }, s_('line', { y1: T, y2: H - B }), s_('circle', { r: 4, class: 'dotf' })),
      tip = h('div.tip'),
      box = h('div.plotbox', null, svg, tip);
    svg.append(cross);
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect(),
        px = ((e.clientX - r.x) / r.width) * W;
      let p = line[0];
      for (const q of line) if (Math.abs(X(q.wave) - px) < Math.abs(X(p.wave) - px)) p = q;
      const i = line.indexOf(p),
        lost = i ? line[i - 1].lives - p.lives : 0;
      cross.firstChild.setAttribute('x1', X(p.wave));
      cross.firstChild.setAttribute('x2', X(p.wave));
      cross.lastChild.setAttribute('cx', X(p.wave));
      cross.lastChild.setAttribute('cy', Y(p.lives));
      box.classList.add('hot');
      tip.textContent = `${p.wave ? 'Wave ' + p.wave : 'Start'}: ${p.lives} ${p.lives === 1 ? 'life' : 'lives'}${lost > 0 ? `, ${lost} lost` : ''}`;
      tip.style.left = Math.min(82, Math.max(18, (X(p.wave) / W) * 100)) + '%';
    });
    svg.addEventListener('pointerleave', () => box.classList.remove('hot'));
    return box;
  }
  function damageChart(rows) {
    const top = rows.slice(0, 5),
      rest = rows.slice(5),
      all = rows.reduce((n, o) => n + o.dmg, 0) || 1;
    if (rest.length)
      top.push({
        name: 'Others',
        n: rest.reduce((n, o) => n + o.n, 0),
        dmg: rest.reduce((n, o) => n + o.dmg, 0),
        kills: rest.reduce((n, o) => n + o.kills, 0),
      });
    const max = Math.max(1, ...top.map((o) => o.dmg));
    return h(
      'div.bars',
      { role: 'table', 'aria-label': 'Damage by kind of tower' },
      top.map((o, i) =>
        h(
          'div.bar',
          {
            role: 'row',
            title: `${o.name}: ${Math.round(o.dmg)} damage, ${o.kills} foes, ${Math.round((o.dmg / all) * 100)}% of all damage`,
          },
          h('span.nm', { role: 'cell' }, o.name, o.n > 1 && h('small', null, `x${o.n}`)),
          h(
            'span.tr',
            null,
            h('i', { style: { width: Math.max(1, (o.dmg / max) * 100) + '%', animationDelay: 0.25 + i * 0.07 + 's' } }),
          ),
          h('span.vl', { role: 'cell' }, short(o.dmg)),
        ),
      ),
    );
  }

  // What each gift of the run did, most damage first: [{ id, name, icon, text, did }].
  function giftList(g) {
    const G = g.runStats.gifts || {},
      seen = new Set();
    return (g.boons || [])
      .filter((b) => !seen.has(b.id) && seen.add(b.id))
      .map((b) => ({ id: b.id, name: b.name, icon: UIK.boonIcon(b), text: b.text, did: g.giftTally(b.id) }))
      .sort((a, b) => ((G[b.id] || {}).dmg || 0) - ((G[a.id] || {}).dmg || 0));
  }
  // The picture of a gift, painted by the HUD's own icons.
  function giftIcon(name) {
    const c = h('canvas.pic', { width: 56, height: 56 }),
      x = c.getContext && c.getContext('2d');
    if (!x || !UIK.ICONS[name]) return icon('star');
    x.translate(28, 28);
    x.scale(2.1, 2.1);
    UIK.ICONS[name](x, '#ffd34d');
    return c;
  }
  function giftRow(g) {
    const l = giftList(g);
    if (!l.length) return null;
    const show = l.slice(0, 4),
      rest = l.slice(4);
    return h(
      'div.took',
      { role: 'list', 'aria-label': 'What your gifts did' },
      h('h3', null, 'Your gifts'),
      show.map((o) =>
        h(
          'span',
          { role: 'listitem', title: `${o.name}. ${o.text}` },
          giftIcon(o.icon),
          h('b', null, o.name),
          h('small', null, o.did || 'no use this time'),
        ),
      ),
      rest.length > 0 &&
        h(
          'span.more',
          { title: rest.map((o) => `${o.name}: ${o.did || 'no use this time'}`).join('\n') },
          `and ${rest.length} more`,
        ),
    );
  }

  // Lives that count for each star, the same shares as endGame: [two stars, three stars].
  const starLives = (max) => [Math.ceil(max * 0.4), Math.ceil(max * 0.75)];
  // What took the most lives: { kind, id, name, n, lives }, or null. leaks: { type: { n, lives } }.
  function culprit(leaks) {
    let top = null;
    for (const id in leaks || {}) if (!top || leaks[id].lives > leaks[top].lives) top = id;
    if (!top) return null;
    const boss = top.startsWith('boss:');
    return {
      kind: boss ? 'bosses' : 'foes',
      id: boss ? top.slice(5) : top,
      name: boss ? SagaLink.bossName(top.slice(5)) : SagaLink.foeName(top),
      ...leaks[top],
    };
  }
  const can3D = (name) => W3.on && globalThis.UI3 && UI3.page && UI3.cells[name] && !UI3.dead;
  // Towers and abilities the run unlocked, and the very first embers: each is worth a moment of its own.
  function presents(r) {
    const l = r.unlocked.filter((u) => u.kind === 'tower' || u.kind === 'ability');
    if (r.embers > 0 && SagaLink.embersEarned() === r.embers) l.push({ kind: 'embers', n: r.embers });
    return l;
  }

  function letters(word, stars, stats, still) {
    const c = UI3.cells.endWord;
    Object.assign(c, {
      text: stats.won ? 'Victory!' : 'Defeat',
      look: stats.won ? 'gold' : 'ash',
      dry: !stats.won,
      built: null,
      out: undefined,
      drop: 26,
      still,
    });
    UI3.page('endWord', word);
    if (stats.won && stars) {
      Object.assign(UI3.cells.endStars, { won: true, n: stats.stars, t: still ? 5 : 0, sp: null });
      UI3.page('endStars', stars);
    }
  }
  // Keys that mean "go on" on the screens before the board.
  const onward = (go) => (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return false;
    if (e.target && e.target.closest && e.target.closest('button')) return false;
    if (!e.repeat) go();
    return true;
  };

  // The stars over the island, one after another. Ends by itself or with any press.
  const cheer = (stats) =>
    new Promise((ok) => {
      if (!can3D('endWord')) {
        ok(false);
        return;
      }
      const end = () => Shell.close('cheer'),
        max = (Shell.game && Shell.game.maxLives) || 20,
        c = UI3.cells.endStars,
        t = setTimeout(end, 6000);
      Shell.open('cheer', {
        title: 'Victory',
        quiet: true,
        focus: null,
        back: end,
        key: onward(end),
        tick: () => {
          if (c.t > 1.7 + stats.stars * 0.28) end(); // the stars' own clock, so a slow picture still shows them all
        },
        closed: () => {
          clearTimeout(t);
          for (const n of ['endWord', 'endStars']) UI3.page(n, null);
          ok(true);
        },
        build: (el) => {
          const word = h('canvas.word'),
            stars = h('canvas.st3');
          el.append(
            h('div.glow'),
            h('div.top', null, stars, word, h('p', null, icon('heart'), `${stats.lives} of ${max} lives left`)),
          );
          el.addEventListener('pointerdown', end);
          letters(word, stars, stats, false);
        },
      });
    });

  // One present: { kind: 'tower' | 'ability' | 'embers', id, n }.
  const gift = (u, i, all) =>
    new Promise((ok) => {
      const three = u.kind !== 'embers' && can3D('book'),
        page =
          u.kind === 'embers'
            ? null
            : SagaLink.codex(u.kind === 'tower' ? 'towers' : 'abilities').find((p) => p.id === u.id),
        end = () => Shell.close('present');
      let cv = null,
        el = null;
      // The words wait for the lid, so the present keeps its secret. A press before that opens it at once.
      const open = () => {
          if (!el || el.classList.contains('open')) return;
          el.classList.add('open');
          Shell.cue(u.kind === 'embers' ? 'ember' : 'gift');
          Shell.focus(el.querySelector('[data-go]'));
        },
        press = () => {
          if (el.classList.contains('open')) end();
          else if (three) UI3.cells.book.gift = Math.max(UI3.cells.book.gift || 0, UI3.OPEN - 0.01);
          else open();
        };
      const model = (wrapped) => {
        if (!three || !cv) return;
        Object.assign(UI3.cells.book, {
          kind: u.kind,
          id: u.id,
          nodes: [],
          merge: null,
          shows: null,
          gift: wrapped ? 0 : null,
          opened: open,
        });
        UI3.page('book', cv);
      };
      Shell.open('present', {
        title: 'Something new',
        quiet: true,
        back: end,
        key: onward(press),
        closed: () => {
          if (three) {
            UI3.page('book', null);
            UI3.cells.book.gift = null;
          }
          ok();
        },
        build: (e) => {
          el = e;
          cv = three && h('canvas.model');
          el.classList.toggle('flat', !three);
          el.append(
            h('div.veil'),
            h(
              'div.box',
              null,
              h('i.rays'),
              three ? cv : icon(u.kind === 'embers' ? 'ember' : u.kind === 'tower' ? 'tower' : 'spark', 'big'),
              h(
                'div.card.paper.what',
                null,
                h('small', null, { tower: 'New tower', ability: 'New ability', embers: 'Your first embers' }[u.kind]),
                h('h2', null, u.kind === 'embers' ? `${u.n} ember${u.n === 1 ? '' : 's'}` : SagaLink.unlockName(u)),
                u.kind === 'embers'
                  ? h(
                      'p',
                      null,
                      'Spend them in the Almanac on upgrades that you keep for every run. Each new star and each island goal is one ember.',
                    )
                  : page && [h('p', null, page.text), page.tip && h('p.tipline', null, page.tip)],
                u.kind !== 'embers' &&
                  h(
                    'p.from',
                    null,
                    u.kind === 'tower'
                      ? 'You can build it from your next run on.'
                      : 'You can use it from your next run on.',
                  ),
                h(
                  'footer.row',
                  null,
                  btn('Continue', end, { icon: 'next', cls: 'gold', go: true, cue: 'confirm' }),
                  u.kind === 'tower' &&
                    btn(
                      'See its upgrades',
                      () => CodexUI.open('towers', u.id, () => Shell.is('present') && model(false)),
                      { icon: 'book', cls: 'ink' },
                    ),
                  u.kind === 'embers' &&
                    btn('Open the Almanac', () => AlmanacUI.open('perks', end), { icon: 'book', cls: 'ink' }),
                ),
              ),
              all > 1 &&
                h(
                  'div.dots',
                  { 'aria-hidden': 'true' },
                  Array.from({ length: all }, (_, k) => h('i', { cls: k === i ? 'on' : '' })),
                ),
            ),
          );
          el.addEventListener('pointerdown', () => {
            if (!el.classList.contains('open')) press();
          });
          model(true);
          setTimeout(open, three ? 2500 : 250);
          Shell.cue('card');
        },
      });
    });
  async function gifts(g, r) {
    const l = presents(r);
    for (let i = 0; i < l.length && Shell.game === g; i++) await gift(l[i], i, l.length);
  }

  const GIVES = {
    island: ['map', 'New island'],
    tower: ['tower', 'New tower'],
    ability: ['spark', 'New ability'],
    endless: ['loop', 'Endless'],
    daily: ['sun', 'Now open'],
    voyage: ['wheel', 'Now open'],
  };
  // lit: the stars have been shown already. said: a scene of a line or two for the board.
  function show(g, stats, fast, lit, said) {
    const r = SagaLink.result(stats),
      run = SagaLink.run(),
      isle = SagaLink.island(run.island),
      won = stats.won,
      // What was a present a moment ago is not told again.
      unlocked = r.unlocked
        .filter((u) => fast || (u.kind !== 'tower' && u.kind !== 'ability'))
        .filter((u) => u.kind !== 'endless' || !r.unlocked.some((q) => q.kind === 'island')),
      rows = byKind(g.towers, g.endGone),
      by = won ? null : culprit(g.endLeaks),
      line = livesLine(g.endHist || [{ wave: 0, lives: 20 }], stats),
      maxL = Math.max(g.maxLives || 20, ...line.map((p) => p.lives));
    let best = null;
    for (const t of g.towers) if (!best || (t.dmgTotal || 0) > (best.dmgTotal || 0)) best = t;
    if (best && !(best.dmgTotal > 0)) best = null;
    const boss = !won && (g.enemies || []).find((e) => e.type === 'boss' && e.hp > 0 && !e.leaked),
      left = boss ? Math.max(1, Math.round((boss.hp / boss.maxHp) * 100)) : 0,
      need = starLives(g.maxLives || 20)[stats.stars - 1],
      tip = won ? null : SagaLink.advice(by, g.gold, !rows.length);
    const next =
        won && run.mode === 'campaign' && !run.vs
          ? SagaLink.islands().find((o) => o.id === SagaLink.next() && o.open && !o.stars)
          : null,
      // The last island, won for the first time: the chart shows it and says what is left.
      whole = won && run.mode === 'campaign' && !next && r.unlocked.some((u) => u.kind === 'endless'),
      waves = isFinite(run.waves) ? ` of ${run.waves}` : '';
    const lead = won
      ? stats.lives === 1
        ? 'You won with one life left.'
        : `You survived ${run.waves} waves, with ${stats.lives} lives left.${need ? ` Finish with ${need} for ${stats.stars === 1 ? 'two' : 'three'} stars.` : ''}`
      : run.mode === 'endless'
        ? `You reached wave ${stats.wave}.`
        : stats.wave
          ? `You lost on wave ${stats.wave}${waves}.${boss ? ` ${(boss.boss && boss.boss.name) || boss.title || 'The boss'} had ${left}% health left.` : ''}`
          : 'You lost during the first wave.';
    const again = () => {
        Shell.closeAll();
        SagaLink.again();
        g.scene.restart();
      },
      chart = () => {
        Shell.closeAll();
        globalThis.ChartUI?.from(
          g,
          !next
            ? { thaw: whole ? isle.id : null }
            : r.unlocked.some((u) => u.id === next.id)
              ? { sail: next.id }
              : { pick: next.id },
        );
      },
      title = () => {
        Shell.closeAll();
        g.scene.start('IsoMenu');
      };
    const easier = () => {
        Shell.closeAll();
        SagaLink.start({
          mode: run.mode,
          island: run.island,
          difficulty: run.difficulty === 'hollow' ? 'keeper' : 'story',
        });
        g.scene.restart();
      },
      // The books borrow the picture of the best tower; it comes back when they are shut.
      share = () => ShareUI.open(g, stats),
      books = (tab) => () => AlmanacUI.open(tab, () => Shell.stack.find((s) => s.name === 'end')?.redraw());
    let drawn = false;
    // Whoever presses keys to hurry here must not press the board away unread.
    const born = performance.now(),
      early = () => !fast && performance.now() - born < 500;
    Shell.open('end', {
      title: won ? 'Victory' : 'Defeat',
      cls: `${won ? 'won' : 'lost'} ${fast ? 'fast' : ''}`,
      quiet: true,
      back: () => {
        if (!early()) chart();
      },
      key: (e) => {
        const k = e.key.toLowerCase();
        if (e.repeat) return false;
        if (early() && (k === 'enter' || k === ' ')) return true;
        if (k === 'r') {
          again();
          return true;
        }
        if (k === 's') {
          share();
          return true;
        }
        if (k === 'm') {
          title();
          return true;
        }
        return false;
      },
      closed: () => {
        for (const n of ['endWord', 'endStars', 'book']) globalThis.UI3?.page?.(n, null);
      },
      build: (el) => {
        const word = h('canvas.word'),
          stars = h('canvas.st3'),
          face = by && can3D('book'),
          model = (face || best) && h('canvas.model'),
          up = can3D('endWord'),
          seen = drawn;
        drawn = true;
        el.classList.toggle('calm', seen);
        el.append(
          h('div.veil'),
          h(
            'div.card.wood.endc',
            null,
            h(
              'div.hero',
              null,
              up && won && run.mode !== 'endless' && stars,
              up ? word : h('h1', null, won ? 'Victory!' : 'Defeat'),
              !up && won && Shell.stars(stats.stars),
            ),
            h('p.lead', null, h('b', null, isle.name), ': ', lead, whole && ' All five lanterns are lit.'),
            DailyUI.board(r),
            said && h('p.said', null, h('b', null, said.lines[0].name), said.lines[0].text),
            h(
              'div.cols',
              { cls: best || by ? '' : 'nobest' },
              h(
                'section',
                null,
                h('h3', null, 'Lives'),
                livesChart(line, maxL),
                h(
                  'div.facts',
                  null,
                  [
                    ['clock', Shell.time(stats.ms), 'Time'],
                    ['skull', short(stats.kills || 0), 'Foes beaten'],
                    ['coin', short(stats.earned || 0), 'Gold earned'],
                    ['spark', String(Object.values(stats.reactions || {}).reduce((a, b) => a + b, 0)), 'Reactions'],
                  ].map(([ic, v, l]) => h('span', { title: l }, icon(ic), h('b', null, v), h('small', null, l))),
                ),
              ),
              h(
                'section',
                null,
                h('h3', null, 'Damage'),
                rows.length ? damageChart(rows) : h('p', null, 'No tower hit anything.'),
                giftRow(g),
              ),
              by &&
                h(
                  'section.best',
                  null,
                  h('h3', null, 'What got through'),
                  model,
                  h('b', null, by.n > 1 ? `${by.name} x${by.n}` : by.name),
                  h('small', null, `Cost you ${by.lives} ${by.lives === 1 ? 'life' : 'lives'}`),
                ),
              !by &&
                best &&
                h(
                  'section.best',
                  null,
                  h('h3', null, 'Best tower'),
                  model,
                  h('b', null, best.fused ? best.fused.name : best.def.name),
                  h('small', null, `${short(best.dmgTotal)} damage, ${best.kills || 0} foes`),
                ),
            ),
            tip &&
              tip.text &&
              h(
                'div.advice',
                null,
                icon('help'),
                h('p', null, h('b', null, tip.foe && by ? `Against ${by.name}` : 'Try this'), tip.text),
                tip.act &&
                  btn(tip.label, tip.act === 'almanac' ? books('perks') : easier, {
                    icon: tip.act === 'almanac' ? 'ember' : 'play',
                  }),
              ),
            h(
              'div.gifts',
              null,
              GoalsUI.gifts(r),
              VillageUI.gift(r, () => VillageUI.visit(g)),
              DailyUI.next(),
              r.record &&
                r.best &&
                h('span.gift.rec', null, icon('crown'), h('span', null, h('small', null, 'Record'), 'Your best yet')),
              r.embers > 0 &&
                h(
                  'button.gift.emb',
                  { type: 'button', onclick: books('perks') },
                  icon('ember'),
                  h(
                    'span',
                    null,
                    h('small', null, SagaLink.embers() ? `${SagaLink.embers()} to spend` : 'For the Almanac'),
                    `+${r.embers} ember${r.embers === 1 ? '' : 's'}`,
                  ),
                  SagaLink.perks().some((p) => p.can) && icon('next', 'on'),
                ),
              unlocked.map((u) =>
                h(
                  'span.gift',
                  null,
                  icon((GIVES[u.kind] || ['star'])[0]),
                  h('span', null, h('small', null, (GIVES[u.kind] || ['', 'New'])[1]), SagaLink.unlockName(u)),
                ),
              ),
              r.achievements.length > 0 &&
                h(
                  'button.gift.ach',
                  { type: 'button', onclick: books('deeds') },
                  icon('medal'),
                  h(
                    'span',
                    null,
                    h('small', null, r.achievements.length > 1 ? `${r.achievements.length} new deeds` : 'New deed'),
                    r.achievements
                      .slice(0, 2)
                      .map((id) => SagaLink.achievement(id).name)
                      .join(', ') + (r.achievements.length > 2 ? ` and ${r.achievements.length - 2} more` : ''),
                  ),
                  icon('next', 'on'),
                ),
            ),
            h(
              'footer.row',
              null,
              next
                ? btn(`Sail to ${next.name}`, chart, { icon: 'next', cls: 'gold', go: true, cue: 'confirm' })
                : whole
                  ? btn('See the sea chart', chart, { icon: 'map', cls: 'gold', go: true, cue: 'confirm' })
                  : btn(won ? 'Play again' : 'Try again', again, {
                      icon: 'again',
                      cls: 'gold',
                      key: 'R',
                      go: true,
                      cue: 'confirm',
                    }),
              (next || whole) && btn('Play again', again, { icon: 'again', key: 'R' }),
              !next && !whole && btn('Sea chart', chart, { icon: 'map' }),
              btn('Share', share, { icon: 'share', key: 'S', cue: 'none' }),
              btn('Title', title, { icon: 'house', key: 'M' }),
            ),
          ),
        );
        if (up) {
          letters(word, stars, stats, !!(fast || lit || seen));
          if (face)
            Object.assign(UI3.cells.book, {
              kind: 'foe',
              id: by.kind === 'bosses' ? 'boss:' + by.id : by.id,
              gift: null,
            });
          else if (best)
            Object.assign(UI3.cells.book, {
              gift: null,
              kind: 'tower',
              id: best.key,
              nodes: best.nodes.slice(),
              merge: best.merge || null,
            });
          if (model) UI3.page('book', model);
        }
      },
    });
    g.endBox.visible = true;
  }
  return { show, cheer, gifts, giftList, presents, culprit, starLives, byKind, livesLine, short };
})();

Object.assign(IsoGame.prototype, {
  buildOverlay() {
    if (!this.endBox || !this.over) this.endBox = { visible: false };
    this.overlay = [];
  },
  initEndUI() {
    this.endHist = [{ wave: this.wave || 0, lives: this.lives }];
    this.endGone = [];
    this.endLeaks = {}; // what got through: { type or 'boss:id': { n, lives } }
    this.endUp = false;
    this.endBox = { visible: false };
    const note = () => {
      const l = this.endHist,
        e = l[l.length - 1];
      if (e.wave === this.wave) e.lives = Math.max(0, this.lives);
      else l.push({ wave: this.wave, lives: Math.max(0, this.lives) });
    };
    this.listen('td:waveStart', () => {
      const e = this.endHist[0];
      if (this.endHist.length === 1) {
        e.lives = this.lives;
        e.wave = Math.max(0, this.wave - 1);
      }
    });
    this.listen('td:waveClear', note);
    this.listen('td:leak', ({ e, cost }) => {
      if (!e) return;
      const k = e.type === 'boss' ? 'boss:' + (globalThis.Saga?.bossIdOf?.(e) || 'boss') : e.type,
        o = this.endLeaks[k] || (this.endLeaks[k] = { n: 0, lives: 0 });
      o.n++;
      o.lives += cost || 1;
    });
    this.listen('td:end', (p) => {
      note();
      StoryUI.clear(); // nobody talks over the last moment
      if (!p.won) return;
      // The year is held: winter comes back over the island while the lantern burns, as Lumen says in the scene that follows.
      this.weather = WEATHER.snow;
      this.onWaveSeason(this.wave + 1);
    });
    this.listen('td:sell', ({ t, full }) => {
      if (t && !full && t.dmgTotal > 0)
        this.endGone.push({
          key: t.key,
          name: t.fused ? t.fused.name : t.def.name,
          dmg: t.dmgTotal,
          kills: t.kills || 0,
        });
    });
  },
  // The bursts over the keep, or its fall, play out first; then the story speaks; then the board comes up.
  showEndScreen(s, now) {
    this.endArgs = s;
    if (Shell.resizing && this.endUp) return;
    if (Run.mode === 'voyage') return globalThis.VoyageUI?.ended(this, s);
    this.showHint?.(null);
    if (!Shell.on || !this.time || !this.time.delayedCall) return;
    // The bursts or the dark play out; a press after a moment (not the click that was meant for the fight) cuts them short.
    const wait = now ? 0 : s.won ? ((this.dying || []).some((e) => e.type === 'boss') ? 3700 : 1300) : 1500;
    this.endUp = true;
    let gone = false;
    const press = () => next();
    if (!now) {
      setTimeout(() => {
        if (gone) return;
        addEventListener('pointerdown', press, true);
        addEventListener('keydown', press, true);
      }, 600);
      this.events.once('shutdown', () => {
        gone = true;
        stop();
      });
    }
    const stop = () => {
      removeEventListener('pointerdown', press, true);
      removeEventListener('keydown', press, true);
    };
    const next = async () => {
      if (gone) return;
      gone = true;
      stop();
      if (this.banner) this.hideBanner?.(true);
      this.selTower = null;
      this.refreshPanel?.();
      Shell.closeAll();
      if (!now && Shell.game === this) {
        const r = SagaLink.result(s),
          all = r.story || [],
          // After a defeat the player wants to go again, so nobody makes a speech: the first line stands on the board, and the
          // codex keeps the scene. The same goes for what was said before in other words.
          tale = all.filter((t) => s.won && !/\.again#/.test(t.id));
        said = TDSettings.get('storyScenes') === false ? null : all.find((t) => !tale.includes(t));
        // With something new to show, the stars come first and alone. Otherwise the board brings them, with nothing to wait for.
        if (s.won && this.endArgs.stars && (tale.length || EndUI.presents(r).length)) {
          this.endBox.visible = true;
          lit = await EndUI.cheer(s);
        }
        if (Shell.game !== this) return;
        await Promise.all(tale.map((t) => globalThis.StoryUI?.play(t)));
        if (Shell.game !== this) return;
        if (s.won) await EndUI.gifts(this, r);
        if (Shell.game !== this) return;
      }
      EndUI.show(this, s, now, lit, said);
    };
    let lit = false,
      said = null;
    this.time.delayedCall(wait, next);
  },
});
