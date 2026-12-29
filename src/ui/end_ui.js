// The end of a run: the moment first (the fireworks or the dark), then the reckoning on one board: stars, embers, how the
// lives went wave by wave, what each kind of tower did, the best tower, what was unlocked, and where to go next.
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
  const short = (n) =>
    n >= 1e6
      ? (n / 1e6).toFixed(1) + 'm'
      : n >= 1e4
        ? Math.round(n / 1e3) + 'k'
        : n >= 1e3
          ? (n / 1e3).toFixed(1) + 'k'
          : String(Math.round(n));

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

  const GIVES = {
    island: ['map', 'New island'],
    tower: ['tower', 'New tower'],
    ability: ['spark', 'New ability'],
    endless: ['loop', 'Endless on'],
    daily: ['sun', 'Now open'],
  };
  function show(g, stats, fast) {
    const r = SagaLink.result(stats),
      run = SagaLink.run(),
      isle = SagaLink.island(run.island),
      won = stats.won,
      unlocked = r.unlocked.filter((u) => u.kind !== 'endless' || !r.unlocked.some((q) => q.kind === 'island')),
      rows = byKind(g.towers, g.endGone),
      line = livesLine(g.endHist || [{ wave: 0, lives: 20 }], stats),
      maxL = Math.max(g.maxLives || 20, ...line.map((p) => p.lives));
    let best = null;
    for (const t of g.towers) if (!best || (t.dmgTotal || 0) > (best.dmgTotal || 0)) best = t;
    if (best && !(best.dmgTotal > 0)) best = null;
    const next = won && run.mode === 'campaign' ? SagaLink.islands().find((o) => o.n === isle.n + 1 && o.open) : null,
      waves = isFinite(run.waves) ? ` of ${run.waves}` : '';
    const lead = won
      ? stats.lives === 1
        ? 'You won with one life left.'
        : `You survived ${run.waves} waves, with ${stats.lives} lives left.`
      : run.mode === 'endless'
        ? `You reached wave ${stats.wave}.`
        : stats.wave
          ? `You lost on wave ${stats.wave}${waves}.`
          : 'You lost during the first wave.';
    const again = () => {
        Shell.closeAll();
        SagaLink.again();
        g.scene.restart();
      },
      chart = () => {
        Shell.closeAll();
        globalThis.ChartUI?.from(g);
      },
      title = () => {
        Shell.closeAll();
        g.scene.start('IsoMenu');
      };
    const go = () => {
      Shell.closeAll();
      globalThis.ChartUI?.from(g, { sail: next.id });
    };
    Shell.open('end', {
      title: won ? 'Victory' : 'Defeat',
      cls: `${won ? 'won' : 'lost'} ${fast ? 'fast' : ''}`,
      quiet: true,
      back: chart,
      key: (e) => {
        const k = e.key.toLowerCase();
        if (e.repeat) return false;
        if (k === 'r') {
          again();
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
          model = best && h('canvas.model'),
          up = W3.on && UI3.page && UI3.cells.endWord && !UI3.dead;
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
            h('p.lead', null, h('b', null, isle.name), ': ', lead),
            h(
              'div.cols',
              { cls: best ? '' : 'nobest' },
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
              h('section', null, h('h3', null, 'Damage'), damageChart(rows)),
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
            h(
              'div.gifts',
              null,
              r.record &&
                h('span.gift.rec', null, icon('crown'), h('span', null, h('small', null, 'Record'), 'Your best yet')),
              r.embers > 0 &&
                h(
                  'span.gift.emb',
                  null,
                  icon('ember'),
                  h('span', null, h('small', null, 'For the Almanac'), `${r.embers} ember${r.embers === 1 ? '' : 's'}`),
                ),
              unlocked.map((u) =>
                h(
                  'span.gift',
                  null,
                  icon((GIVES[u.kind] || ['star'])[0]),
                  h('span', null, h('small', null, (GIVES[u.kind] || ['', 'New'])[1]), SagaLink.unlockName(u)),
                ),
              ),
              r.achievements.slice(0, 3).map((id) => {
                const a = SagaLink.achievement(id);
                return h(
                  'span.gift.ach',
                  { title: a.text },
                  icon('medal'),
                  h('span', null, h('small', null, 'Deed'), a.name),
                );
              }),
            ),
            h(
              'footer.row',
              null,
              next
                ? btn(`Sail to ${next.name}`, go, { icon: 'next', cls: 'gold', go: true, cue: 'confirm' })
                : btn(won ? 'Play again' : 'Try again', again, {
                    icon: 'again',
                    cls: 'gold',
                    key: 'R',
                    go: true,
                    cue: 'confirm',
                  }),
              next && btn('Play again', again, { icon: 'again', key: 'R' }),
              btn('Sea chart', chart, { icon: 'map' }),
              btn('Title', title, { icon: 'house', key: 'M' }),
            ),
          ),
        );
        if (up) {
          const c = UI3.cells.endWord;
          Object.assign(c, {
            text: won ? 'Victory!' : 'Defeat',
            look: won ? 'gold' : 'ash',
            dry: !won,
            built: null,
            out: undefined,
            drop: 26,
            still: !!fast,
          });
          UI3.page('endWord', word);
          if (won) {
            Object.assign(UI3.cells.endStars, { won: true, n: stats.stars, t: fast ? 5 : 0, sp: null });
            UI3.page('endStars', stars);
          }
          if (best) {
            Object.assign(UI3.cells.book, {
              kind: 'tower',
              id: best.key,
              nodes: best.nodes.slice(),
              merge: best.merge || null,
            });
            UI3.page('book', model);
          }
        }
      },
    });
    g.endBox.visible = true;
  }
  return { show, byKind, livesLine, short };
})();

Object.assign(IsoGame.prototype, {
  buildOverlay() {
    if (!this.endBox || !this.over) this.endBox = { visible: false };
    this.overlay = [];
  },
  initEndUI() {
    this.endHist = [{ wave: this.wave || 0, lives: this.lives }];
    this.endGone = [];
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
    this.showHint?.(null);
    if (!Shell.on || !this.time || !this.time.delayedCall) return;
    const wait = now ? 0 : s.won ? ((this.dying || []).some((e) => e.type === 'boss') ? 3700 : 1300) : 1500;
    this.endUp = true;
    this.time.delayedCall(wait, async () => {
      if (this.banner) this.hideBanner?.(true);
      this.selTower = null;
      this.refreshPanel?.();
      Shell.closeAll();
      if (!now && Shell.game === this) {
        const tale = SagaLink.result(s).story;
        await Promise.all((tale || []).map((t) => globalThis.StoryUI?.play(t)));
        if (Shell.game !== this) return;
      }
      EndUI.show(this, s, now);
    });
  },
});
