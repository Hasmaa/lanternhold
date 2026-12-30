// The shell: every screen around a run is a page layer above the game canvas, so its text is as sharp as the screen allows.
// This file is the ground they stand on: opening and closing, keys, focus, sounds, icons and scale. Looks: src/ui/shell.css.
//   Shell.open(name, { cls, build(el, s), focus, back, key(e), tick(dt, t), closed, hold, modal })   one screen on top of the others
//   Shell.close(name?)  closeAll()  top()  is(name)   s.redraw() builds the screen again in place
//   Shell.h('div.card', { onclick, title }, ...children)   Shell.icon(name)   Shell.btn(label, fn, { icon, sub, cls, key, cue })
//   Shell.cue(name)     click confirm deny open close hover
//   Shell.at(x, y)      page px of a tile position of the running game     Shell.u   page px per logical px
// While a screen is open over a run the game holds (game.settingsOpen is true, which every input guard reads) and
// td:modal { open, name } is sent. hold: false keeps the game going (small bubbles never open a screen at all).
// Owner: shell. Without a page (tests) everything here is a quiet no-op.
'use strict';

globalThis.Shell = (() => {
  const live = typeof document !== 'undefined' && !!document.createElement && !!document.body,
    stack = [],
    NOOP = () => {};
  const S = { on: live, root: null, u: 1, stack, game: null, resizing: false };

  // ---------- small parts ----------
  // 'tag.class.class'; props: on* are listeners, `html` is markup of our own, style is an object, anything else an attribute.
  S.h = (what, props, ...kids) => {
    if (!live) return null;
    const [tag, ...cls] = what.split('.'),
      e = document.createElement(tag || 'div');
    if (cls.length) e.className = cls.join(' ');
    if (props)
      for (const k in props) {
        const v = props[k];
        if (v === undefined || v === null || v === false) continue;
        if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (k === 'html') e.innerHTML = v;
        else if (k === 'style')
          for (const p in v) p.startsWith('--') ? e.style.setProperty(p, v[p]) : (e.style[p] = v[p]);
        else if (k === 'cls') {
          if (v) e.className += ' ' + v;
        } else if (k === 'cue') e.dataset.cue = v;
        else e.setAttribute(k, v === true ? '' : v);
      }
    for (const c of kids.flat(3))
      if (c !== null && c !== undefined && c !== false && c !== '') e.append(c.nodeType ? c : String(c));
    return e;
  };
  // Drawn on a 24 grid, filled with the colour of the text.
  const P = (d, o = '') => `<path d="${d}" ${o}/>`,
    L = (d, w = 2.2) =>
      `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const ICONS = {
    play: P('M7 4.6v14.8c0 .9 1 1.5 1.8 1l11.4-7.4c.7-.5.7-1.5 0-2L8.8 3.6C8 3.1 7 3.700 7 4.600z'),
    map: L(
      'M3.500 6.500l5.500-2.500 6 2.500 5.500-2.500v13.500l-5.500 2.500-6-2.500-5.500 2.500zM9 4v13.500M15 6.500V20',
      2,
    ),
    loop: L('M7 8.500a4 4 0 1 0 0 7c3-1.500 7-5.500 10-7a4 4 0 1 1 0 7c-3-1.500-7-5.500-10-7z'),
    sun:
      P('M12 7.300a4.700 4.700 0 1 0 0 9.400 4.700 4.700 0 0 0 0-9.400z') +
      L(
        'M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400',
        2,
      ),
    book: L(
      'M12 6.500C10 4.800 7 4.500 3.500 4.800v13.400c3.500-.3 6.500 0 8.500 1.800 2-1.800 5-2.100 8.500-1.800V4.800C17 4.500 14 4.800 12 6.500zM12 6.500V20',
      2,
    ),
    ember: P(
      'M12.600 2.500c.6 3.600-1.200 5-2.900 7.100C8.200 11.400 6.500 13 6.500 15.700a5.600 5.600 0 0 0 11.200 0c0-2-.8-3.600-1.900-5-.3 1.300-.9 2.100-1.900 2.700.5-4-.1-7.900-1.300-10.900z',
    ),
    gear: P(
      'M10.200 2.800h3.600l.5 2.500 1.700.7 2.100-1.400 2.500 2.500L19.200 9.200l.7 1.700 2.500.5v3.600l-2.500.5-.7 1.700 1.400 2.100-2.500 2.500-2.100-1.400-1.700.7-.5 2.500h-3.600l-.5-2.500L8 20.400l-2.100 1.400-2.500-2.500 1.400-2.100-.7-1.700-2.500-.5v-3.600l2.500-.5.7-1.700L3.400 7.100l2.500-2.500L8 6l1.700-.7zM12 9.300a3.700 3.700 0 1 0 0 7.400 3.700 3.700 0 0 0 0-7.400z',
      'fill-rule="evenodd" transform="translate(0 -.9)"',
    ),
    star: P(
      'M12 2.300l2.900 6.200 6.800.8-5 4.700 1.300 6.700-6-3.300-6 3.300 1.300-6.700-5-4.700 6.800-.8z',
      'stroke="currentColor" stroke-width="1.200" stroke-linejoin="round"',
    ),
    lock: P(
      'M6.500 10V8a5.500 5.500 0 0 1 11 0v2h.7c.8 0 1.300.6 1.300 1.300v7.400c0 .8-.6 1.300-1.300 1.300H5.800c-.8 0-1.300-.6-1.300-1.300v-7.400c0-.8.600-1.300 1.300-1.300zm2.300 0h6.400V8a3.200 3.200 0 0 0-6.400 0z',
      'fill-rule="evenodd"',
    ),
    x: L('M6 6l12 12M18 6L6 18', 2.8),
    back: L('M14.500 5L7.500 12l7 7', 2.8),
    next: L('M9.500 5l7 7-7 7', 2.8),
    check: L('M5 12.500l4.500 4.500L19 7.500', 2.8),
    again: L('M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.800 3.500v4h-4', 2.3),
    note: P('M9 4.500l11-2v13a3 3 0 1 1-2-2.800V7l-7 1.300v9.200a3 3 0 1 1-2-2.800z'),
    sound:
      P('M4 9.500h3.500L12.500 5v14l-5-4.500H4z') + L('M16 9a4.200 4.200 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11', 2),
    screen: L('M3.500 5h17v11h-17zM9 20h6M12 16v4', 2),
    keys: L('M3 7h18v10H3zM6.500 10.500h.01M10 10.500h.01M13.500 10.500h.01M17 10.500h.01M8 14h8', 2),
    house: P('M12 3.200l9.300 8-1.500 1.700-1.300-1.100V20h-4.700v-5h-3.600v5H5.500v-8.200l-1.300 1.100-1.500-1.700z'),
    help: L('M8.500 9a3.500 3.500 0 1 1 5.300 3c-1.200.8-1.800 1.400-1.800 2.800M12 18.700h.01', 2.7),
    heart: P(
      'M12 20.500S3.500 15.400 3.500 9.300A4.700 4.700 0 0 1 12 6.600a4.700 4.700 0 0 1 8.500 2.700c0 6.100-8.500 11.200-8.500 11.200z',
    ),
    coin: P(
      'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4l1.500 3.300 3.600.4-2.700 2.400.8 3.500L12 14.800l-3.200 1.800.8-3.500-2.700-2.400 3.600-.4z',
      'fill-rule="evenodd"',
    ),
    clock: L('M12 3.800a8.200 8.200 0 1 0 0 16.400 8.200 8.200 0 0 0 0-16.400zM12 7.500V12l3 2', 2.2),
    tower: P('M6 3h2.700v2h2V3h2.600v2h2V3H18v6l-1.500 1.500V21h-9V10.500L6 9z'),
    sword: P(
      'M4 3l4.500 1 8.200 8.900 1.800-1.700 1.400 1.400-2.300 2.300 2.900 2.900-2.200 2.200-2.900-2.900-2.300 2.300-1.400-1.400 1.700-1.800L5 7.800z',
    ),
    skull: P(
      'M12 3a8 8 0 0 0-8 8c0 2.800 1.300 4.800 3.200 6V20h9.600v-3c1.900-1.200 3.200-3.200 3.200-6a8 8 0 0 0-8-8zM8.800 9.300a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6.400 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
      'fill-rule="evenodd"',
    ),
    lantern: P('M10 2.500h4v2h1.500l1.500 4H7l1.500-4H10zM7.500 9.700h9l1 8.600h-11zM6 19.500h12v2H6z'),
    flag: P('M5 3h2v18H5zM8.300 4h11l-3 4 3 4h-11z'),
    crown: P('M3.500 7l4.500 4 4-6.500 4 6.500 4.500-4-1.700 11H5.200zM5.300 19.300h13.400v2H5.300z'),
    bolt: P('M13.500 2L5 13.500h5.500L9.500 22 19 10h-6z'),
    scroll: L(
      'M7 4h11v13.500M7 4a2.200 2.200 0 0 0-2.200 2.200V8H9M7 4a2.200 2.200 0 0 1 2.200 2.200V18a2.200 2.200 0 0 0 2.200 2.200H18a2.200 2.200 0 0 0 2.200-2.200v-.5h-8.500M12.500 8.500h3M12.500 12h3',
      1.9,
    ),
    hammer: P('M4 8.500C5.500 5 9.500 3 14 4l3 3-3 3-2-1.500-1 1 9 9.500-2.500 2.300L8.500 11.500 6.500 13z'),
    sell: P(
      'M12 2.500l9 4.500-9 4.500L3 7zM3.500 11l8.500 4.300 8.500-4.300v2.300L12 17.600l-8.500-4.300zM3.500 15.500L12 19.800l8.500-4.300v2.200L12 22l-8.500-4.300z',
    ),
    ruin: P('M3 21v-9h3.500V9.500H10V14h4v3h3.500v2H21v2z') + L('M2.500 8.500L12 3l9.500 5.500', 2.2),
    land: P('M12 4l9.500 5.500L12 15 2.500 9.500zM2.500 12l9.500 5.500 9.500-5.500v2.500L12 20l-9.500-5.500z'),
    spark: P('M12 2l2.200 7.800L22 12l-7.800 2.200L12 22l-2.200-7.800L2 12l7.800-2.200z'),
    medal: P(
      'M8 2h8l-2 6a7 7 0 1 1-4 0zM12 11.200a3.700 3.700 0 1 0 0 7.500 3.700 3.700 0 0 0 0-7.500z',
      'fill-rule="evenodd"',
    ),
    fusion: L(
      'M9 6.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11zM15 6.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11z',
      2.3,
    ),
    cards: P('M4 6.500L12.500 4l4 13.700L8 20.200zM15 4.500l5.500 1.500-3 11z'),
    candle: P(
      'M12 1.500c1.800 2.300 2.300 3.500 2.300 4.700a2.300 2.300 0 0 1-4.600 0c0-1.200.5-2.400 2.300-4.700zM8.500 10h7v9h-7zM6 20h12v2H6z',
    ),
    redraw: L('M4.500 10a8 8 0 0 1 14-3M19.500 14a8 8 0 0 1-14 3M18.800 3.500V7.300H15M5.200 20.500v-3.800H9', 2.3),
    hand: P(
      'M7 11V5.500a1.300 1.300 0 0 1 2.600 0V10h.6V3.800a1.300 1.300 0 0 1 2.600 0V10h.6V5a1.300 1.300 0 0 1 2.600 0v6.500h.6V8.300a1.300 1.300 0 0 1 2.500 0V15a7 7 0 0 1-7 7c-3 0-4.800-1.500-6-4l-2.300-5a1.300 1.300 0 0 1 2.200-1.300z',
    ),
  };
  S.icon = (name, cls = '') =>
    S.h('span.ic', {
      cls,
      html: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICONS[name] || ICONS.star}</svg>`,
    });
  S.icons = ICONS;
  S.btn = (label, fn, o = {}) =>
    S.h(
      'button.btn',
      {
        cls: o.cls,
        type: 'button',
        cue: o.cue,
        onclick: (e) => {
          if (e.currentTarget.getAttribute('aria-disabled') === 'true') {
            S.cue('deny');
            return;
          }
          fn(e);
        },
        'aria-disabled': o.off ? 'true' : null,
        title: o.title,
        'data-go': o.go,
      },
      o.icon && S.icon(o.icon),
      S.h('span.lb', null, S.h('span', null, label), o.sub && S.h('small', null, o.sub)),
      o.key && S.h('kbd', null, o.key),
    );
  S.stars = (n, of = 3, cls = '') =>
    S.h(
      'span.stars',
      { cls, 'aria-label': `${n} of ${of} stars` },
      Array.from({ length: of }, (_, i) => S.icon('star', i < n ? 'on' : 'off')),
    );
  S.cue = (name) => {
    try {
      Sfx.unlock?.();
      if (Sfx.ui) Sfx.ui(name);
      else Sfx.play?.('click');
    } catch (e) {
      /* a missing sound never stops a click */
    }
  };
  S.time = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  S.calm = () => !!(globalThis.TDSettings && TDSettings.get('reduceMotion'));

  // ---------- scale ----------
  S.fit = () => {
    if (!live) return;
    S.u = Math.min(innerWidth / LW, innerHeight / LH);
    const r = document.documentElement;
    r.style.fontSize = S.u * 10 + 'px';
    r.classList.toggle('tall', LH > 700);
    r.classList.toggle('squat', LH > 700 && LH < 920 && !UPRIGHT); // nearly square
    r.classList.toggle('slim', LW < 930);
    r.classList.toggle('low', LH < 500); // a phone on its side
    r.classList.toggle('up', UPRIGHT);
    r.classList.toggle('touch', byFinger());
    r.classList.toggle('nokeys', noKeys());
    for (const s of stack) s.fit && s.fit(s);
  };
  S.at = (x, y, up = 0) => {
    const g = S.game,
      v = g && g.cameras && g.cameras.main && g.cameras.main.worldView;
    if (!v || !(v.width > 0)) return null;
    const wx = OX + ((x - y) * TW) / 2,
      wy = OY + ((x + y) * TH) / 2 - up;
    return {
      x: ((wx - v.x) / v.width) * innerWidth,
      y: ((wy - v.y) / v.height) * innerHeight,
      k: innerWidth / v.width,
    };
  };
  // A rectangle in logical px (the HUD's own measure) as page px.
  S.rect = (r) => ({
    x: (innerWidth - LW * S.u) / 2 + r.x * S.u,
    y: (innerHeight - LH * S.u) / 2 + r.y * S.u,
    w: r.w * S.u,
    h: r.h * S.u,
  });

  // ---------- screens ----------
  S.top = () => stack[stack.length - 1] || null;
  S.is = (name) => stack.some((s) => s.name === name);
  const hold = (name) => {
    const g = S.game,
      on = stack.some((s) => s.hold !== false);
    if (!g || !g.sys || !g.sys.isActive || !g.sys.isActive()) return;
    if (on === !!g.shellHeld) return;
    g.shellHeld = on;
    g.settingsOpen = on;
    if (g.holdPause) g.holdPause('shell', on);
    g.events.emit('td:modal', { open: on, name });
  };
  S.open = (name, o) => {
    if (!live) return null;
    const old = stack.find((s) => s.name === name);
    if (old) S.close(name, true);
    const back = document.activeElement,
      s = { ...o, name, from: back && S.root.contains(back) ? back : null };
    s.el = S.h('section.scr', {
      cls: `${name} ${o.cls || ''}`,
      role: o.modal === false ? null : 'dialog',
      'aria-label': o.title || name,
    });
    s.redraw = () => {
      const at = s.el.contains(document.activeElement)
          ? [...s.el.querySelectorAll(CAN)].indexOf(document.activeElement)
          : -1,
        sc = [...s.el.querySelectorAll('.scroll')].map((q) => q.scrollTop);
      s.el.replaceChildren();
      o.build(s.el, s);
      s.el.querySelectorAll('.scroll').forEach((q, i) => {
        q.scrollTop = sc[i] || 0;
      });
      if (at >= 0) focus(s.el.querySelectorAll(CAN)[at]);
    };
    s.close = () => S.close(name);
    o.build(s.el, s);
    S.root.append(s.el);
    stack.push(s);
    below();
    if (!S.game || o.hold === false || S.game.shellHeld) {
      if (!o.quiet) S.cue('open');
    }
    hold(name);
    const f =
      o.focus === undefined
        ? s.el.querySelector('[data-go]') || s.el.querySelector(CAN)
        : o.focus && s.el.querySelector(o.focus);
    if (f) focus(f);
    else if (back && back.blur) back.blur();
    if (o.tick) run();
    return s;
  };
  S.close = (name, fast) => {
    const i = name ? stack.findIndex((s) => s.name === name) : stack.length - 1,
      s = stack[i];
    if (!s) return false;
    stack.splice(i, 1);
    below();
    if (s.closed) s.closed(s);
    if (fast) s.el.remove();
    else {
      s.el.classList.add('out');
      s.el.inert = true;
      setTimeout(() => s.el.remove(), 240);
      if (!s.quiet && (!S.game || (S.game.shellHeld && stack.length))) S.cue('close');
    }
    hold(s.name);
    if (s.from && s.from.isConnected && !fast) focus(s.from);
    return true;
  };
  S.closeAll = () => {
    while (stack.length) S.close(null, true);
  };
  S.back = () => {
    const s = S.top();
    if (!s) return false;
    if (s.back === false) return true;
    if (s.back) s.back(s);
    else S.close(s.name);
    return true;
  };
  // Screens under the top one can neither be clicked nor reached with Tab.
  const below = () =>
    stack.forEach((s, i) => {
      s.el.inert = i < stack.length - 1;
      s.el.classList.toggle('under', i < stack.length - 1);
    });
  // One question with two answers. Resolves true or false.
  S.ask = (title, text, yes = 'Yes', no = 'No', danger = false) =>
    new Promise((ok) => {
      if (!live) {
        ok(false);
        return;
      }
      let a = false;
      S.open('ask', {
        title,
        focus: '.no',
        closed: () => ok(a),
        build: (el) =>
          el.append(
            S.h('div.veil'),
            S.h(
              'div.card.wood.small',
              null,
              S.h('h2', null, title),
              S.h('p', null, text),
              S.h(
                'div.row.end',
                null,
                S.btn(no, () => S.close('ask'), { cls: 'no' }),
                S.btn(
                  yes,
                  () => {
                    a = true;
                    S.close('ask');
                  },
                  { cls: danger ? 'danger' : 'gold', cue: 'confirm' },
                ),
              ),
            ),
          ),
      });
    });
  // A short notice on the page itself, for screens without a running game.
  S.note = (text) => {
    if (!live) return;
    const n = S.h('div.note', { role: 'status' }, text);
    S.root.append(n);
    setTimeout(() => n.classList.add('out'), 2400);
    setTimeout(() => n.remove(), 2800);
  };

  // ---------- one frame loop for whatever is open ----------
  let raf = 0,
    last = 0;
  const extra = new Set();
  const loop = (t) => {
    const dt = Math.min(0.1, (t - (last || t)) / 1000);
    last = t;
    let any = extra.size > 0;
    for (const s of [...stack])
      if (s.tick) {
        any = true;
        s.tick(dt, t / 1000, s);
      }
    for (const f of [...extra]) f(dt, t / 1000);
    if (any) raf = requestAnimationFrame(loop);
    else {
      raf = 0;
      last = 0;
    }
  };
  const run = (S.run = () => {
    if (live && !raf) {
      last = 0;
      raf = requestAnimationFrame(loop);
    }
  });
  S.each = (f) => {
    extra.add(f);
    run();
    return () => extra.delete(f);
  };

  // ---------- keys ----------
  const CAN = 'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select, a[href], [tabindex="0"]';
  const focus = (S.focus = (e) => {
    if (e && e.focus) {
      e.focus({ preventScroll: true });
      if (e.scrollIntoView && e.closest('.scroll')) e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
  function move(s, dx, dy) {
    const all = [...s.el.querySelectorAll(CAN)].filter((e) => e.offsetParent !== null),
      at = document.activeElement;
    if (!all.length) return;
    if (!all.includes(at)) {
      focus(all[0]);
      return;
    }
    const a = at.getBoundingClientRect(),
      ax = a.x + a.width / 2,
      ay = a.y + a.height / 2;
    let best = null,
      score = 1e9;
    for (const e of all) {
      if (e === at) continue;
      const b = e.getBoundingClientRect(),
        gx = Math.max(b.left - ax, 0, ax - b.right),
        gy = Math.max(b.top - ay, 0, ay - b.bottom),
        mx = b.x + b.width / 2 - ax,
        my = b.y + b.height / 2 - ay;
      const along = dx ? mx * dx : my * dy,
        edge = dx ? (dx > 0 ? b.left - a.right : a.left - b.right) : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
      if (along <= 2 || edge < -Math.min(a.height, a.width, 24)) continue;
      const v = Math.max(0, edge) + (dx ? gy * 3 + Math.abs(my) * 0.3 : gx * 3 + Math.abs(mx) * 0.3);
      if (v < score) {
        score = v;
        best = e;
      }
    }
    if (best) {
      focus(best);
      S.cue('hover');
    }
  }
  // The first key on a touch screen: there is a keyboard after all, so the keys get their names.
  function firstKey(e) {
    if (keysSeen || !e.isTrusted || !e.key || e.key === 'Unidentified') return;
    keysSeen = true;
    if (byFinger() && !UPRIGHT) setTimeout(namesOfKeys, 0); // boot.js
  }
  function keydown(e) {
    firstKey(e);
    const s = S.top();
    if (!s || e.metaKey || e.altKey) return;
    if (e.key !== 'F5' && e.key !== 'F11' && e.key !== 'F12') e.stopPropagation(); // the game below does not hear it
    if (e.ctrlKey) return;
    if (s.key && s.key(e, s)) {
      e.preventDefault();
      return;
    }
    const at = document.activeElement,
      inside = s.el.contains(at),
      range = inside && at.type === 'range';
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) S.back();
    } else if (e.key === 'Tab') {
      const all = [...s.el.querySelectorAll(CAN)].filter((q) => q.offsetParent !== null);
      if (!all.length) {
        e.preventDefault();
        return;
      }
      const i = all.indexOf(at);
      if (i < 0 || (e.shiftKey ? i === 0 : i === all.length - 1)) {
        e.preventDefault();
        focus(all[e.shiftKey ? all.length - 1 : 0]);
      }
    } else if (/^Arrow/.test(e.key)) {
      const h = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0,
        v = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (range && h) return;
      e.preventDefault();
      move(s, h, v);
    } else if ((e.key === 'Enter' || e.key === ' ') && !inside) {
      e.preventDefault();
      const g = s.el.querySelector('[data-go]');
      if (g && !e.repeat) g.click();
    }
  }

  // ---------- from one place to another ----------
  // Mist closes (1) and opens (0) over everything the game draws; without live 3D a plain dark veil does the same.
  let veil = null;
  S.mist = (k, ms = 600) => {
    if (!live) return Promise.resolve();
    document.documentElement.classList.toggle('misty', k > 0);
    if (W3.on && W3.shown && globalThis.Chart3D && Chart3D.ready && !Chart3D.dead) return Chart3D.mist(k, ms);
    if (!veil) {
      veil = S.h('div', { id: 'mist' });
      document.body.append(veil);
    }
    veil.style.transition = `opacity ${ms}ms ease`;
    void veil.offsetWidth;
    veil.style.opacity = k;
    return new Promise((ok) => setTimeout(ok, ms));
  };
  // The next scene has been started behind the mist: open it once that scene has really been drawn, and its island stands
  // there with the plants and colours of its own season. That takes a moment; after two seconds it opens in any case.
  S.arrive = (ms = 1100) => {
    let n = 0;
    const t0 = performance.now(),
      turn = W3.on && W3.shown ? W3.turn : null;
    if (turn) turn.unseen = true;
    const f = () => {
      const wait = turn && (W3.busy() || turn.stage === 'wait' || turn.next !== null) && performance.now() - t0 < 2000;
      if (++n < 6 || wait) return requestAnimationFrame(f);
      if (turn) turn.unseen = false;
      S.mist(0, ms);
    };
    requestAnimationFrame(f);
  };

  // ---------- wood and paper ----------
  // The same walnut and warm paper as the HUD's boards, painted once and used as backgrounds.
  function paint() {
    const dice = (n) => {
        let a = n;
        return () => {
          a = (a * 1664525 + 1013904223) | 0;
          return (a >>> 8) / 16777216;
        };
      },
      put = (name, w, h, f) => {
        const c = S.h('canvas');
        c.width = w;
        c.height = h;
        f(c.getContext('2d'), dice(77));
        // Packed beside the page's own work, which goes on meanwhile.
        c.toBlob(
          (b) => b && document.documentElement.style.setProperty(name, `url(${URL.createObjectURL(b)})`),
          'image/webp',
          0.9,
        );
      };
    put('--grain', 720, 480, (x, R) => {
      for (let y = 0, i = 0; y < 480; i++, y += 3 + R() * 8) {
        x.strokeStyle = i % 3 ? `rgba(14,6,2,${0.12 + R() * 0.16})` : `rgba(255,205,140,${0.03 + R() * 0.045})`;
        x.lineWidth = 0.7 + R() * 1.7;
        const d = (R() - 0.5) * 9;
        x.beginPath();
        x.moveTo(0, y);
        x.bezierCurveTo(200, y + d, 480, y - d, 720, y);
        x.stroke();
      }
    });
    put('--fibre', 480, 480, (x, R) => {
      for (let i = 0; i < 1500; i++) {
        x.strokeStyle = R() < 0.55 ? 'rgba(150,108,56,.11)' : 'rgba(255,255,255,.24)';
        x.lineWidth = 0.8;
        const a = R() * 480,
          b = R() * 480;
        x.beginPath();
        x.moveTo(a, b);
        x.lineTo(a + (R() - 0.5) * 16, b + (R() - 0.5) * 6);
        x.stroke();
      }
      for (let i = 0; i < 9; i++) {
        const a = R() * 480,
          b = R() * 480,
          r = 30 + R() * 80,
          g = x.createRadialGradient(a, b, 0, a, b, r);
        g.addColorStop(0, `rgba(170,120,60,${0.03 + R() * 0.05})`);
        g.addColorStop(1, 'rgba(170,120,60,0)');
        x.fillStyle = g;
        x.fillRect(0, 0, 480, 480);
      }
    });
  }
  if (live) {
    S.root = document.getElementById('shell') || document.body.appendChild(S.h('div', { id: 'shell' }));
    paint();
    document.addEventListener('keydown', keydown, true);
    S.root.addEventListener(
      'click',
      (e) => {
        const b = e.target.closest('button, .tap');
        if (b && b.dataset.cue !== 'none' && b.getAttribute('aria-disabled') !== 'true')
          S.cue(b.dataset.cue || 'click');
      },
      true,
    );
    S.root.addEventListener('pointerover', (e) => {
      const b = e.target.closest && e.target.closest('button');
      if (b && !b.contains(e.relatedTarget) && b.getAttribute('aria-disabled') !== 'true')
        try {
          Sfx.ui?.('hover');
        } catch (err) {
          /* no sound */
        }
    });
    S.root.addEventListener('contextmenu', (e) => e.preventDefault());
  } else
    for (const k of ['arrive', 'open', 'close', 'closeAll', 'back', 'fit', 'note', 'cue'])
      S[k] = k === 'close' || k === 'back' ? () => false : NOOP;
  return S;
})();

// The scene side: which run the shell belongs to. Everything is let go of when the scene closes.
Object.assign(IsoGame.prototype, {
  initShell() {
    const g = (Shell.game = this);
    this.shellHeld = false;
    this.settingsOpen = false;
    this.helpOpen = false;
    this.events.once('shutdown', () => {
      if (Shell.game === g) {
        Shell.closeAll();
        Shell.game = null;
      }
    });
    this.listen('postupdate', () => {
      if (this.shellEsc) this.shellEsc();
    });
    this.initStoryUI?.();
    this.initEndUI?.();
  },
});
