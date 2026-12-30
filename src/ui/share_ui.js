// Sharing a run: the picture card, the text for a chat, and the window of a challenge link.
//   ShareUI.open(game, stats)   the window of the Share button on the end board. Nothing leaves the device before a button is pressed.
//   ShareUI.card(facts, photo, towers)   the card as a canvas, SIZE x SIZE
//   ShareUI.invite()            opens the challenge the page was opened with, if there is one (title_ui.js calls it)
// The words and the link are in src/journey/score.js, the picture of the island comes from photo.js.
'use strict';

globalThis.ShareUI = (() => {
  const { h, icon, btn } = Shell,
    { say } = Score,
    SIZE = 1200,
    SHOT = 790; // height of the picture on the card
  const stroke = (d, w = 2.2) =>
    `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  Object.assign(Shell.icons, {
    share: stroke('M12 14.500V3.500M7.800 7.300L12 3.200l4.200 4.100M8 10.500H5.500V20.500h13V10.500H16'),
    save: stroke('M12 3.500v11M7.800 10.800L12 14.900l4.200-4.100M4.500 17v3.500h15V17'),
    copy: stroke('M8.500 8.500h11v12h-11zM15.500 5V3.500h-11v12H6', 2),
    photo: stroke(
      'M3.500 7.500h4l1.800-3h5.400l1.800 3h4v12h-17zM12 9.500a3.700 3.700 0 1 0 0 7.400 3.700 3.700 0 0 0 0-7.400z',
      2,
    ),
    days: stroke(
      'M4 6h16v14.500H4zM4 10.500h16M8.500 3.500V7M15.500 3.500V7M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01',
      2.1,
    ),
  });

  // ---------- what the card tells ----------
  function facts(g, stats) {
    const run = SagaLink.run(),
      r = SagaLink.result(stats),
      daily = run.mode === 'daily',
      diff = SagaLink.difficulties(run.island).find((d) => d.id === run.difficulty),
      line = EndUI.livesLine(g.endHist || [{ wave: 0, lives: 20 }], stats),
      today = daily && !(run.vs && run.vs.guest),
      c = {
        mode: run.mode,
        island: SagaLink.island(run.island).name,
        title: daily
          ? `daily island, ${Score.day(run.day)}`
          : run.mode === 'endless'
            ? 'Endless'
            : `campaign on ${diff ? diff.name : 'Keeper'}`,
        won: !!stats.won,
        stars: stats.stars || 0,
        wave: stats.wave,
        waves: run.waves,
        lives: Math.max(0, stats.lives),
        max: Math.max(g.maxLives || 20, stats.lives),
        score: r.score,
        row: today ? SagaLink.week().row : 0,
        lost: Score.lost(line),
        twists: daily ? SagaLink.twists(run.twists).map((t) => t.name) : [],
      };
    c.link = Challenge.link(Challenge.code({ ...globalThis.Run, seed: g.mapSeed }, r.score));
    return c;
  }
  // Towers standing at the end, the ones that did most first: [{ key, n }].
  function kinds(g) {
    const m = {};
    for (const t of g.towers) {
      const o = m[t.key] || (m[t.key] = { key: t.key, n: 0, dmg: 0 });
      o.n++;
      o.dmg += t.dmgTotal || 0;
    }
    return Object.values(m).sort((a, b) => b.dmg - a.dmg);
  }

  // ---------- small pictures of the towers, from the toolbar's live models ----------
  // The bytes come by the way the interface gets them anyway (tap, see collect in ui3d.js), a few pictures later.
  function portraits(list) {
    return Promise.all(
      list.map(
        ({ key }) =>
          new Promise((ok) => {
            const cell = globalThis.UI3 && UI3.cells['card_' + key];
            if (!cell || UI3.dead || !cell.on || cell.tap) return ok(null);
            const end = (c) => {
                clearTimeout(t);
                cell.tap = null;
                ok(c);
              },
              t = setTimeout(end, 2500, null);
            cell.redo = true;
            cell.tap = (b, q) => {
              const c = document.createElement('canvas');
              c.width = q.W;
              c.height = q.H;
              const x = c.getContext('2d'),
                im = x.createImageData(q.W, q.H),
                d = im.data;
              // Colours come multiplied with alpha; a canvas wants them plain.
              for (let i = 0; i < d.length; i += 4) {
                const a = b[i + 3],
                  k = a ? 255 / a : 0;
                d[i] = b[i] * k;
                d[i + 1] = b[i + 1] * k;
                d[i + 2] = b[i + 2] * k;
                d[i + 3] = a;
              }
              x.putImageData(im, 0, 0);
              end(c);
            };
          }),
      ),
    );
  }

  // ---------- the card ----------
  const FONT = (size, weight = 600) => `${weight} ${size}px Fredoka, sans-serif`;
  function card(f, photo, towers = []) {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const x = c.getContext('2d'),
      S = SIZE,
      P = 46; // the margin
    x.textBaseline = 'alphabetic';
    const box = (l, t, w, hh, r) => {
      x.beginPath();
      x.roundRect(l, t, w, hh, r);
    };
    const text = (t, l, y, font, fill, align = 'left') => {
      x.font = font;
      x.textAlign = align;
      x.fillStyle = fill;
      x.fillText(t, l, y);
      return x.measureText(t).width;
    };
    // As large as fits.
    const fitted = (t, l, y, size, room, fill, weight) => {
      x.font = FONT(size, weight);
      const w = x.measureText(t).width;
      return text(t, l, y, FONT(w > room ? Math.floor((size * room) / w) : size, weight), fill);
    };
    const glyph = (name, cx, cy, size, fill) => {
      const paths = [...Shell.icons[name].matchAll(/ d="([^"]+)"/g)];
      x.save();
      x.translate(cx - size / 2, cy - size / 2);
      x.scale(size / 24, size / 24);
      x.fillStyle = fill;
      for (const [, d] of paths) x.fill(new Path2D(d), 'evenodd');
      x.restore();
    };
    const gold = (y0, y1) => {
      const g = x.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, '#fff0b8');
      g.addColorStop(0.5, '#ffd257');
      g.addColorStop(1, '#f09a2a');
      return g;
    };

    // The island.
    if (photo) {
      const k = Math.max(S / photo.width, SHOT / photo.height),
        w = photo.width * k,
        hh = photo.height * k;
      x.imageSmoothingQuality = 'high';
      x.drawImage(photo, (S - w) / 2, (SHOT - hh) / 2, w, hh);
    } else {
      const g = x.createRadialGradient(S / 2, SHOT / 2, 60, S / 2, SHOT / 2, 760);
      g.addColorStop(0, '#6a3b2c');
      g.addColorStop(1, '#1f1420');
      x.fillStyle = g;
      x.fillRect(0, 0, S, SHOT);
      glyph('lantern', S / 2, SHOT / 2, 300, '#ffc45a');
    }
    let g = x.createLinearGradient(0, 0, 0, 190);
    g.addColorStop(0, 'rgba(24,12,16,.62)');
    g.addColorStop(1, 'rgba(24,12,16,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, 190);

    // The name of the game, and which island this was.
    x.save();
    x.lineJoin = 'round';
    x.font = FONT(64, 700);
    x.letterSpacing = '3px';
    x.lineWidth = 12;
    x.strokeStyle = '#3a1c0c';
    x.shadowColor = 'rgba(20,6,2,.55)';
    x.shadowBlur = 16;
    x.shadowOffsetY = 5;
    x.strokeText('LANTERNHOLD', P, 96);
    x.shadowColor = 'transparent';
    x.fillStyle = gold(48, 100);
    x.fillText('LANTERNHOLD', P, 96);
    x.restore();
    const tag = f.title.charAt(0).toUpperCase() + f.title.slice(1);
    x.font = FONT(30);
    const tw = x.measureText(tag).width + 48;
    box(S - P - tw, 48, tw, 58, 29);
    x.fillStyle = 'rgba(30,16,12,.78)';
    x.fill();
    x.lineWidth = 2;
    x.strokeStyle = 'rgba(255,211,120,.55)';
    x.stroke();
    text(tag, S - P - tw / 2, 88, FONT(30), '#fff0cf', 'center');

    // The board under it: walnut with a brass edge, as in the game.
    g = x.createLinearGradient(0, SHOT, 0, S);
    g.addColorStop(0, '#5f4229');
    g.addColorStop(1, '#33200f');
    x.fillStyle = g;
    x.fillRect(0, SHOT, S, S - SHOT);
    const dice = rng(7);
    for (let y = SHOT + 4; y < S; y += 5 + dice() * 10) {
      x.strokeStyle = dice() < 0.65 ? 'rgba(18,8,2,.2)' : 'rgba(255,214,150,.06)';
      x.lineWidth = 1 + dice() * 2.4;
      const d = (dice() - 0.5) * 16;
      x.beginPath();
      x.moveTo(0, y);
      x.bezierCurveTo(S * 0.3, y + d, S * 0.7, y - d, S, y + d / 3);
      x.stroke();
    }
    g = x.createLinearGradient(0, SHOT - 7, 0, SHOT + 7);
    g.addColorStop(0, '#ffe7a6');
    g.addColorStop(0.45, '#cd9848');
    g.addColorStop(1, '#6d4418');
    x.fillStyle = g;
    x.fillRect(0, SHOT - 6, S, 12);
    g = x.createLinearGradient(0, SHOT + 6, 0, SHOT + 34);
    g.addColorStop(0, 'rgba(10,4,0,.45)');
    g.addColorStop(1, 'rgba(10,4,0,0)');
    x.fillStyle = g;
    x.fillRect(0, SHOT + 6, S, 28);

    // The score on the right, the result on the left.
    const top = SHOT + 88,
      points = say(f.score);
    const sw = text(points, S - P, top + 34, FONT(104, 700), gold(top - 46, top + 40), 'right');
    x.font = FONT(28);
    text('Score', S - P, top - 48, FONT(28), '#d9c7a0', 'right');
    const room = S - 2 * P - Math.max(sw, 200) - 40,
      word = f.won ? 'Victory' : Number.isFinite(f.waves) ? 'Defeat' : `Wave ${f.wave}`,
      ww = text(word, P, top, FONT(68, 700), f.won ? gold(top - 50, top + 6) : '#e9dcc2');
    if (f.won && f.stars)
      for (let i = 0; i < 3; i++)
        glyph('star', P + ww + 62 + i * 66, top - 24, 62, i < f.stars ? gold(0, 24) : 'rgba(20,8,2,.45)');
    fitted(
      f.won
        ? `${f.island}, ${f.lives} of ${f.max} lives left`
        : Number.isFinite(f.waves)
          ? `${f.island}, lost on wave ${f.wave} of ${f.waves}`
          : `${f.island}, until wave ${f.wave}`,
      P,
      top + 48,
      36,
      room,
      '#fff3da',
    );

    // One lantern a wave. Lit: no life lost.
    const waves = Score.shown(f),
      y1 = top + 134,
      step = 55;
    waves.forEach((w, i) => {
      const cx = P + 24 + i * step,
        t = Score.tone(f, w),
        n = f.lost[w] || 0;
      lantern(x, cx, y1, t);
      if (t !== 'none')
        text(n ? '-' + n : String(w), cx, y1 + 66, FONT(24), n ? '#ffab8c' : 'rgba(255,238,206,.62)', 'center');
    });

    // The towers that stood at the end.
    const many = towers.slice(0, 7),
      right = S - P,
      left = P + waves.length * step + 22,
      slot = Math.min(100, (right - left) / Math.max(1, many.length));
    many.forEach((t, i) => {
      const cx = right - slot * (many.length - i - 0.5),
        foot = y1 + 40;
      if (t.pic) {
        const b = bounds(t.pic),
          k = Math.min(112 / b.h, (slot * 1.12) / b.w);
        x.drawImage(t.pic, b.x, b.y, b.w, b.h, cx - (b.w * k) / 2, foot - b.h * k, b.w * k, b.h * k);
      } else glyph('tower', cx, y1, slot * 0.55, '#e9c98a');
      text('x' + t.n, cx, y1 + 66, FONT(24), '#ffeecb', 'center');
    });

    // The last line: the day's twists, the days in a row.
    const foot = [f.twists.length && f.twists.join(' and '), f.row > 1 && `${f.row} days in a row`].filter(Boolean),
      line = S - 38;
    x.fillStyle = 'rgba(255,220,150,.22)';
    x.fillRect(P, line - 44, S - 2 * P, 2);
    text(
      foot.length ? foot.join('  ·  ') : 'A tower defense game on five small islands',
      P,
      line,
      FONT(26, 500),
      '#d9c7a0',
    );
    text('Free, in the browser', S - P, line, FONT(26, 500), '#d9c7a0', 'right');
    return c;
  }
  // A lantern as on the keep: brass cap and foot, and the light says how the wave went.
  function lantern(x, cx, cy, tone) {
    const lit = { good: ['#fff6cf', '#ffc13d', '#f08a1c'], some: ['#e8b36a', '#a9672a', '#6e3d14'] }[tone],
      brass = tone === 'none' ? '#2a1a0d' : tone === 'bad' ? '#7a5030' : '#d9a04a',
      dark = 'rgba(24,10,2,.9)';
    x.save();
    x.translate(cx, cy);
    if (tone === 'good') {
      const r = x.createRadialGradient(0, 2, 4, 0, 2, 46);
      r.addColorStop(0, 'rgba(255,196,90,.75)');
      r.addColorStop(1, 'rgba(255,160,50,0)');
      x.fillStyle = r;
      x.fillRect(-46, -44, 92, 92);
    }
    const shape = (pts, fill, edge = dark) => {
      x.beginPath();
      pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      x.closePath();
      x.lineJoin = 'round';
      x.lineWidth = 4;
      x.strokeStyle = edge;
      x.stroke();
      x.fillStyle = fill;
      x.fill();
    };
    x.lineWidth = 3.5;
    x.strokeStyle = brass;
    x.beginPath();
    x.arc(0, -33, 7, Math.PI * 0.95, Math.PI * 2.05);
    x.stroke();
    let glass = tone === 'bad' ? '#3a2622' : '#24160d';
    if (lit) {
      glass = x.createRadialGradient(0, 6, 1, 0, 2, 22);
      lit.forEach((c, i) => glass.addColorStop(i / 2, c));
    }
    const pane = [
      [-15, -14],
      [15, -14],
      [12, 20],
      [-12, 20],
    ];
    shape(pane, glass);
    if (tone === 'bad') {
      x.strokeStyle = '#d2614a';
      x.lineWidth = 3;
      x.beginPath();
      x.moveTo(-6, -12);
      x.lineTo(3, 0);
      x.lineTo(-4, 6);
      x.lineTo(5, 19);
      x.stroke();
    }
    shape([[-19, -14], [-9, -28], [9, -28], [19, -14]], brass); // prettier-ignore
    shape([[-16, 20], [16, 20], [18, 28], [-18, 28]], brass); // prettier-ignore
    x.restore();
  }
  // The part of a small picture that is not empty.
  function bounds(c) {
    const { width: w, height: h2 } = c,
      d = c.getContext('2d').getImageData(0, 0, w, h2).data;
    let x0 = w,
      y0 = h2,
      x1 = 0,
      y1 = 0;
    for (let y = 0; y < h2; y++)
      for (let i = 0; i < w; i++)
        if (d[(y * w + i) * 4 + 3] > 90) {
          x0 = Math.min(x0, i);
          x1 = Math.max(x1, i);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    return x1 > x0 ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { x: 0, y: 0, w, h: h2 };
  }
  const rng = (a) => () => {
    a = (a * 1664525 + 1013904223) | 0;
    return (a >>> 8) / 16777216;
  };

  // ---------- handing it over ----------
  async function copy(t) {
    try {
      await navigator.clipboard.writeText(t);
      return true;
    } catch (e) {
      // No clipboard here (a page without https, an old browser): the way that was there before.
      const a = h('textarea', {
        readonly: true,
        style: { position: 'fixed', top: '0', opacity: '0', userSelect: 'text' },
      });
      a.value = t;
      const top = Shell.top();
      (top ? top.el : document.body).append(a);
      a.select();
      a.setSelectionRange(0, t.length);
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (err) {
        /* then not */
      }
      a.remove();
      return ok;
    }
  }
  const tell = (b, word, was) => {
    const l = b.querySelector('.lb span');
    if (!l) return;
    l.textContent = word;
    clearTimeout(b.wait);
    b.wait = setTimeout(() => (l.textContent = was), 2000);
  };
  const NAME = 'lanternhold.jpg';

  async function open(g, stats) {
    const f = facts(g, stats),
      words = Score.text(f),
      dare = `Can you beat ${say(f.score)} on ${f.island} in Lanternhold? ${f.link}`;
    let pic = null,
      url = '',
      gone = false,
      frame = null,
      acts = null;
    const copyText = async (b, t, was) => {
      const ok = await copy(t);
      Shell.cue(ok ? 'confirm' : 'deny');
      tell(b, ok ? 'Copied' : 'Could not copy', was);
      return ok;
    };
    const buttons = () => {
      const sends = pic && Photo.can(pic, NAME);
      const all = [
        sends
          ? btn(
              'Share',
              async () => {
                try {
                  await navigator.share({ files: [Photo.file(pic, NAME)], text: words });
                } catch (e) {
                  if (e.name === 'AbortError') return;
                  if (await copy(words)) Shell.note('Sharing did not work. The text is copied');
                }
              },
              { icon: 'share', cls: 'gold', go: true, cue: 'confirm' },
            )
          : btn('Copy text', (e) => copyText(e.currentTarget, words, 'Copy text'), {
              icon: 'copy',
              cls: 'gold',
              go: true,
              cue: 'none',
            }),
        btn(
          'Save picture',
          (e) => {
            Photo.save(pic, NAME);
            tell(e.currentTarget, 'Saved', 'Save picture');
          },
          { icon: 'save', off: !pic, cue: 'confirm' },
        ),
        sends && btn('Copy text', (e) => copyText(e.currentTarget, words, 'Copy text'), { icon: 'copy', cue: 'none' }),
        btn('Challenge a friend', (e) => challenge(e.currentTarget), { icon: 'sword', cue: 'none' }),
      ];
      acts.replaceChildren(...all.filter(Boolean));
    };
    const challenge = async (b) => {
      if (navigator.share && byFinger())
        try {
          await navigator.share({ text: dare });
          return;
        } catch (e) {
          if (e.name === 'AbortError') return;
        }
      copyText(b, dare, 'Challenge a friend');
    };
    const show = () => {
      frame.classList.toggle('ready', !!url);
      if (url)
        frame.replaceChildren(
          h('img', { src: url, alt: `${f.island}, ${Score.result(f)}, score ${say(f.score)}`, draggable: 'false' }),
        );
    };
    const s = Shell.open('share', {
      title: 'Share this run',
      closed: () => {
        gone = true;
        if (url) URL.revokeObjectURL(url);
        pic = null;
      },
      build: (el) => {
        frame = h('div.shotbox', null, h('p', null, 'Taking the picture'));
        acts = h('div.col');
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.sharec',
            null,
            h(
              'header',
              null,
              h('h2', null, 'Share this run'),
              h(
                'button.close',
                { type: 'button', 'aria-label': 'Close', onclick: () => s.close(), cue: 'none' },
                icon('x'),
              ),
            ),
            h(
              'div.halves',
              null,
              frame,
              h(
                'div.side',
                null,
                h('pre', { 'aria-label': 'The text' }, words),
                acts,
                h(
                  'p.dim',
                  null,
                  'The link opens the same island with your score to beat. The picture and the text stay on this device until you send them.',
                ),
              ),
            ),
          ),
        );
        buttons();
        show();
      },
    });
    if (!s) return;
    // The picture is taken while the window covers the world, so nobody sees the view jump.
    const list = kinds(g),
      [photo, pics] = await Promise.all([
        new Promise((ok) => setTimeout(ok, 220)).then(() =>
          gone ? null : Photo.shoot(g, { rect: Photo.whole(g, SIZE / SHOT), settle: 16 }),
        ),
        portraits(list),
      ]);
    if (!gone) {
      const c = card(
        f,
        photo,
        list.map((t, i) => ({ ...t, pic: pics[i] })),
      );
      pic = await Photo.blob(c);
      Photo.free(c);
    }
    Photo.free(photo);
    pics.forEach(Photo.free);
    if (gone || !pic) {
      pic = null;
      if (!gone) frame.replaceChildren(h('p', null, 'The picture did not work this time. The text is ready.'));
      return;
    }
    url = URL.createObjectURL(pic);
    show();
    buttons();
    Shell.cue('card');
    if (Shell.is('share')) Shell.focus(acts.querySelector('[data-go]'));
  }

  // ---------- a challenge from a link ----------
  let asked = false; // a link was there
  function read() {
    const t = typeof location === 'undefined' ? '' : String(location.hash || '');
    if (!t.startsWith('#vs=')) return null;
    asked = true;
    // Out of the address, so that loading the page again does not ask a second time.
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (e) {
      /* it stays */
    }
    return Challenge.parse(t);
  }
  function invite() {
    const v = read();
    if (!asked) return;
    asked = false;
    if (!v) {
      Shell.note('This challenge link is damaged. Ask your friend to send it again');
      return;
    }
    const daily = v.kind === 'day',
      d = daily ? Saga.daily(v.day) : null,
      isle = SagaLink.island(daily ? d.biome : v.island),
      today = daily && v.day === Saga.dayKey(),
      diff = Saga.DIFFICULTIES[v.difficulty],
      twists = daily ? SagaLink.twists(d.twists) : [],
      counts = today && SagaLink.daily().open;
    const start = async () => {
      const old = SagaLink.saved(),
        g = Shell.game;
      if (
        (old || (g && !g.over && g.wave)) &&
        !(await Shell.ask(
          'Start a new run?',
          old
            ? `Your run on ${SagaLink.island(old.island).name} is still waiting, and a new one takes its place.`
            : 'The run you are playing ends.',
          'Start new run',
          'Cancel',
        ))
      )
        return;
      Shell.close('invite', true);
      if (TitleUI.scene) return TitleUI.go({ vs: v });
      SagaLink.start({ vs: v });
      Shell.closeAll();
      if (g) g.scene.restart();
    };
    Shell.open('invite', {
      title: 'A challenge',
      build: (el, s) =>
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.small',
            null,
            h('h2', null, 'A friend challenges you'),
            h(
              'div.beat',
              null,
              h('small', null, 'Score to beat'),
              h('b', null, say(v.score)),
              h(
                'span',
                null,
                `${isle.name}, ${daily ? `daily island of ${Score.day(v.day)}` : v.mode === 'endless' ? 'Endless' : `campaign on ${diff.name}`}`,
              ),
            ),
            twists.map((t) => h('p.tw', null, h('b', null, t.name), t.text)),
            h(
              'p.dim',
              null,
              counts
                ? "This is today's island, so the run also counts as your own daily island."
                : daily
                  ? 'You get the same island and every tower. Your own campaign stays as it is.'
                  : 'You get the same island, towers and upgrades as your friend had. Your own campaign stays as it is.',
            ),
            h(
              'footer.row.end',
              null,
              btn('Not now', () => s.close(), { cue: 'none' }),
              btn('Play', start, { icon: 'play', cls: 'gold', go: true, cue: 'confirm' }),
            ),
          ),
        ),
    });
  }
  // A link opened in the page that is already running.
  if (Shell.on)
    addEventListener('hashchange', () => {
      if (Shell.is('title') || (Shell.game && !Shell.is('invite'))) invite();
    });
  return { open, card, facts, kinds, invite, copy };
})();

// While a run with a score to beat is played.
Object.assign(IsoGame.prototype, {
  initShare() {
    const v = globalThis.Run && Run.vs;
    if (v && !this.wave) this.time.delayedCall?.(1800, () => this.showMsg?.(`Score to beat: ${Score.say(v.score)}`));
  },
});
