// Lumen's lessons: eight small tips on the first island, each taught by doing. A tip waits for its moment, points at the thing itself
// and is over when the player has done it. Nothing pauses and nothing covers the map: only the bubble's two words take clicks.
//   place, start, upgrade, repair, forecast, boon, merge, ability
// What was learned is kept on this device ('td.coach.v1'). TDCoach.reset() starts again from the first. The setting 'coachTips'
// switches all of it. Not in ?autoplay. Owner: shell.
'use strict';

globalThis.TDCoach = (() => {
  const KEY = 'td.coach.v1';
  // when(g): its moment has come. done: the events that finish it. at(g): where it points, in page px { x, y, w, h }, or null.
  const hud = (g, name, d) => {
    const r = (g.uiRects && g.uiRects[name]) || d;
    return r ? Shell.rect(r) : null;
  };
  const but = (g, b) =>
    b && b.w ? Shell.rect({ x: b.x, y: b.y === undefined ? 8 : b.y, w: b.w, h: b.h || 40 }) : null;
  const spot = (p, s) => (p ? { x: p.x - s / 2, y: p.y - s / 2, w: s, h: s, map: true } : null);
  const STEPS = [
    {
      id: 'place',
      text: 'Pick a tower below, or press 1. Then click a lit tile beside the road. Bends are best, because foes walk past twice.',
      done: ['td:build'],
      when: (g) => g.wave <= 1 && !g.towers.length && g.gold >= 50,
      at: (g) => {
        const t = g.coach.tile;
        return t ? spot(Shell.at(t.c + 0.5, t.r + 0.5), 52 * Shell.u) : null;
      },
      also: (g) => hud(g, 'dock', { x: 12, y: PANEL_Y, w: LW - 24, h: 60 }),
    },
    {
      id: 'start',
      text: 'Good. When you are ready, start the wave, or press Space. Starting early pays extra gold.',
      done: ['td:waveStart'],
      when: (g) => !g.wave && g.towers.length > 0,
      at: (g) => but(g, g.btnWave),
    },
    {
      id: 'upgrade',
      text: 'You have enough gold for an upgrade. Click a tower to see its upgrades.',
      open: 'The wide upgrade comes first. After it, choose one of three paths and follow it to the end.',
      done: ['td:upgrade'],
      when: (g) => g.wave >= 1 && !g.waveActive && g.towers.length > 0 && g.gold >= 30,
      at: (g) => {
        const t = g.selTower || g.towers[0];
        return g.selTower && g.uiRects && g.uiRects.tower
          ? hud(g, 'tower')
          : spot(Shell.at(t.x, t.y, 20), 64 * Shell.u);
      },
    },
    {
      id: 'repair',
      text: 'The broken buildings can be repaired. Click one to see what it does and what it costs. Click again to pay.',
      done: ['td:repair'],
      ack: true,
      when: (g) => g.wave >= 2 && !g.waveActive && !!ruin(g),
      at: (g) => {
        const o = ruin(g);
        return o && spot(Shell.at(o.x, o.y, 14), 64 * Shell.u);
      },
    },
    {
      id: 'forecast',
      text: 'Up there you see the next wave: which foes, how many, and the weather. Weather helps some towers and hurts others.',
      done: ['td:waveStart'],
      own: true,
      ack: true,
      when: (g) => g.wave >= 2 && !g.waveActive,
      at: (g) => hud(g, 'forecast') || hud(g, 'wave') || but(g, g.btnWave),
    },
    {
      id: 'boon',
      text: 'You get a gift at the start of every season. Pick one. It lasts until the end of the run.',
      done: ['td:boon'],
      over: true,
      when: (g) => !!g.boonOpen,
      at: () => null,
    },
    {
      id: 'merge',
      text: 'Two different towers side by side can be fused once both have their first upgrade. Click one, then the violet tag above it.',
      done: ['td:merge'],
      ack: true,
      when: (g) => g.wave >= 4 && !g.waveActive && !!pair(g),
      at: (g) => {
        const t = pair(g);
        return t && spot(Shell.at(t.x, t.y, 20), 64 * Shell.u);
      },
    },
    {
      id: 'ability',
      text: "That's a big crowd. Press Q and click the road in front of them.",
      done: ['td:ability'],
      ack: true,
      when: (g) => g.wave >= 2 && g.waveActive && g.enemies.length >= 4 && !(g.meteorCd > 0),
      at: (g) => hud(g, 'dials'),
    },
  ];
  // A ruin the player can pay for, while none is repaired yet.
  const ruin = (g) => (g.ruins || []).every((o) => !o.level) && (g.ruins || []).find((o) => g.gold >= g.ruinCost(o));
  const pair = (g) =>
    g.towers.find(
      (a) =>
        a.nodes.includes('R') &&
        !a.fused &&
        a.key !== 'beacon' &&
        g.towers.some(
          (b) =>
            b !== a &&
            b.key !== a.key &&
            b.key !== 'beacon' &&
            b.nodes.includes('R') &&
            !b.fused &&
            Math.abs(a.c - b.c) + Math.abs(a.r - b.r) === 1,
        ),
    );
  const read = () => {
    try {
      const v = JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null');
      return v && v.done && typeof v.done === 'object' ? v.done : {};
    } catch (_) {
      return {};
    }
  };
  const write = (done) => {
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify({ done }));
    } catch (_) {
      /* not kept */
    }
  };
  // The first unlearned step whose moment has come. Later ones may overtake one whose moment has passed.
  const next = (g, done) => STEPS.find((s) => !done[s.id] && s.when(g)) || null;
  return {
    STEPS,
    read,
    write,
    next,
    pair,
    reset() {
      write({});
      const g = Shell.game;
      if (g && g.coach) {
        g.coach.done = {};
        g.coachHide();
      }
    },
  };
})();

Object.assign(IsoGame.prototype, {
  initCoach() {
    this.coach = null;
    if (!Shell.on || /autoplay/.test(location.search)) return;
    const C = (this.coach = { done: TDCoach.read(), cur: null, el: null, look: 3100, tile: null }),
      evs = new Set(TDCoach.STEPS.flatMap((s) => s.done));
    for (const ev of evs)
      this.listen(ev, (p) => {
        if (ev === 'td:ability' && p && p.phase !== 'cast' && p.phase !== 'impact') return;
        for (const s of TDCoach.STEPS) if (s.done.includes(ev) && (!s.own || C.cur === s)) this.coachDone(s);
      });
    this.listen('td:settings', ({ key, value }) => {
      if (key !== 'coachTips') return;
      if (value === false) this.coachHide();
      else TDCoach.reset();
    });
    this.listen('td:end', () => this.coachHide());
    this.events.once('shutdown', () => this.coachHide());
    this.listen('postupdate', (t, dt) => this.stepCoach(dt || 16));
  },
  coachDone(s) {
    const C = this.coach;
    if (!C || C.done[s.id]) return;
    C.done[s.id] = 1;
    TDCoach.write(C.done);
    if (C.cur === s) {
      this.coachHide();
      C.look = 1100;
    }
  },
  coachHide() {
    const C = this.coach;
    if (!C || !C.el) return;
    for (const e of [C.el, C.ring, C.ring2])
      if (e) {
        e.classList.add('out');
        setTimeout(() => e.remove(), 260);
      }
    C.el = C.ring = C.ring2 = null;
    C.cur = null;
    C.tile = null;
    C.spotKey = '';
  },
  // A tile beside the road with the most road in reach, and one that can be seen.
  coachTile() {
    let best = null,
      top = -99;
    const pts = this.path.points || [],
      gates = (this.path.lanes || [this.path]).map((l) => (l.points || [])[0]),
      keep = pts[pts.length - 1],
      far = (p, c, r) => !p || Math.hypot(p.x - c - 0.5, p.y - r - 0.5) > 3.2,
      ok = this.canPlace ? (c, r) => this.canPlace(c, r) : () => false;
    for (const k of this.owned || []) {
      const [c, r] = k.split(',').map(Number);
      if (!ok(c, r)) continue;
      let n = 0,
        near = 9;
      for (const p of pts) {
        const d = Math.hypot(p.x - c - 0.5, p.y - r - 0.5);
        near = Math.min(near, d);
        if (d < 2.6) n++;
      }
      if (near > 1.3) n -= 5;
      if (gates.some((q) => !far(q, c, r)) || !far(keep, c, r)) n -= 7;
      const s = Shell.at(c + 0.5, r + 0.5);
      if (
        !s ||
        s.x < innerWidth * 0.12 ||
        s.x > innerWidth * 0.88 ||
        s.y < innerHeight * 0.3 ||
        s.y > innerHeight * 0.74
      )
        n -= 9;
      if (n > top) {
        top = n;
        best = { c, r };
      }
    }
    return best;
  },
  stepCoach(dt) {
    const C = this.coach;
    if (!C) return;
    const off = TDSettings.get('coachTips') === false,
      busy =
        off || this.over || this.scenes > 0 || !!Shell.top() || document.documentElement.classList.contains('misty');
    if (C.el) {
      C.el.classList.toggle('hush', busy);
      C.ring.classList.toggle('hush', busy);
      if (C.ring2) C.ring2.classList.toggle('hush', busy);
      if (!busy) this.coachPlace();
    }
    C.look -= dt;
    if (C.look > 0 || busy) return;
    C.look = 250;
    const want = TDCoach.next(this, C.done);
    if (want === C.cur) return;
    if (want && !C.cur && this.banner) return;
    /* the big letters first */ this.coachHide();
    if (!want) {
      C.held = 0;
      return;
    }
    // A lesson lets a line in the corner finish, but not a whole queue of them.
    if (StoryUI.busy() && !want.over && (C.held = (C.held || 0) + 250) < 3500) return;
    C.held = 0;
    StoryUI.clear();
    this.coachShow(want);
  },
  coachShow(s) {
    const C = this.coach,
      { h, btn } = Shell,
      cv = h('canvas');
    C.cur = s;
    if (s.id === 'place') C.tile = this.coachTile();
    C.el = h(
      'div.coach.paper',
      { role: 'status', cls: s.over ? 'over' : '' },
      h('span.pic', null, cv),
      h('span.tx', null, h('b', null, 'Lumen'), (C.words = document.createTextNode(s.text))),
      h(
        'span.acts',
        null,
        s.ack && h('button', { type: 'button', onclick: () => this.coachDone(s) }, 'I see'),
        h(
          'button.no',
          {
            type: 'button',
            onclick: () => {
              TDSettings.set('coachTips', false);
              this.showMsg?.('No more tips. Settings, Game brings them back', 2400);
            },
          },
          'No more tips',
        ),
      ),
    );
    C.ring = h('div.ring', { cls: s.at(this)?.map ? 'map' : '' });
    C.ring2 = s.also ? h('div.ring') : null;
    Shell.root.append(C.ring, C.ring2 || '', C.el);
    if (W3.on && UI3.page && UI3.cells.bustS && !UI3.dead) {
      Object.assign(UI3.cells.bustS, { who: 'lumen', mood: 'glad', is: null, look: 0.2, talk: 0 });
      UI3.page('bustS', cv);
    }
    this.coachPlace();
  },
  // Page rectangles a bubble should keep off, each with what covering it costs: the target, the road and its two ends, the HUD.
  coachKeepOff(r) {
    const u = Shell.u,
      out = [],
      add = (q, cost) => {
        if (q && q.w > 0) out.push({ x: q.x, y: q.y, w: q.w, h: q.h, cost });
      },
      at = (p, w, up, cost) => {
        const s = Shell.at(p.x, p.y);
        if (s) add({ x: s.x - (w * u) / 2, y: s.y - up * u, w: w * u, h: (up + 14) * u }, cost);
      };
    if (r) add({ x: r.x - 6 * u, y: r.y - 6 * u, w: r.w + 12 * u, h: r.h + 12 * u }, 60);
    if (r && this.coach.cur.id === 'merge' && this.selTower)
      add({ x: r.x + r.w / 2 - 90 * u, y: r.y - 50 * u, w: 180 * u, h: 60 * u }, 60); // the violet tag it speaks of
    if (this.coach.cur.id === 'ability')
      add(
        Shell.rect({
          x: LW / 2 - 135,
          y: ((this.uiRects && this.uiRects.dock) || { y: PANEL_Y }).y - 56,
          w: 270,
          h: 54,
        }),
        40,
      ); // the aiming line comes up here
    const R = this.uiRects || {};
    for (const k in R) if (k !== 'modal' && R[k]) add(Shell.rect(R[k]), k === 'boons' ? 3 : 40);
    if (this.panelBack && this.panelBack.visible)
      add(
        Shell.rect({
          x: this.panelBack.x + UIK.PAD,
          y: this.panelBack.y + UIK.PAD,
          w: this.panelBack.displayWidth - 2 * UIK.PAD,
          h: this.panelBack.displayHeight - 2 * UIK.PAD,
        }),
        20,
      );
    (this.path.lanes || [this.path]).forEach((l, i) => {
      if (!(l.total > 0) || !this.posAt) return;
      at(this.posAt(0, i), 80, 110, 12);
      at(this.posAt(l.total, i), 90, 130, 8);
      for (let d = 1; d < l.total - 1; d += 0.8) at(this.posAt(d, i), 34, 22, 1);
    });
    for (const t of this.towers) at(t, 40, 56, 5);
    return out;
  },
  // The bubble stands where it hides the least, close to what it points at, inside the window, clear of the top bar and the dock.
  // The place is chosen again only when the lesson, the target or the HUD around it changes.
  coachPlace() {
    const C = this.coach,
      s = C.cur,
      el = C.el;
    if (!s || !el) return;
    if (s.open) {
      const t = this.selTower ? s.open : s.text;
      if (C.words.data !== t) C.words.data = t;
    }
    const r = s.at(this),
      w = el.offsetWidth,
      hh = el.offsetHeight,
      u = Shell.u,
      m = 10 * u,
      dock = Shell.rect((this.uiRects && this.uiRects.dock) || { x: 0, y: PANEL_Y, w: LW, h: 1 }).y,
      top = Shell.rect({ x: 0, y: HUD_H, w: 1, h: 1 }).y;
    const ring = (e, q) => {
      if (!e) return;
      e.style.display = q ? '' : 'none';
      e.classList.toggle('map', !!(q && q.map));
      if (q) {
        const d = q.map ? 0 : 4 * u;
        Object.assign(e.style, {
          transform: `translate(${q.x - d}px, ${q.y - d}px)`,
          width: q.w + d * 2 + 'px',
          height: q.h + d * 2 + 'px',
        });
      }
    };
    ring(C.ring, r);
    if (C.ring2) ring(C.ring2, s.also(this));
    let x = innerWidth / 2 - w / 2,
      y = top + m;
    if (s.over) {
      // under the gift cards, or in the corner over the darkened bar when there is no room
      const low = Shell.rect({ x: 0, y: LH / 2 + 186, w: 1, h: 1 }).y;
      if (!(this.boonRerolls > 0) && innerHeight - low >= hh + m) y = (low + innerHeight - hh) / 2;
      else x = y = m;
    } else if (r) {
      const g = m * 1.4,
        key = [
          s.id,
          w,
          hh,
          innerWidth,
          innerHeight,
          this.waveActive,
          ...[r.x, r.y].map((v) => Math.round(v / 24)),
          ...Object.values(this.uiRects || {}).map((q) => q && Math.round(q.y + q.h + q.w)),
          !!(this.panelBack && this.panelBack.visible),
        ].join();
      if (C.spotKey !== key) {
        C.spotKey = key;
        const off = this.coachKeepOff(r),
          cx = r.x + r.w / 2,
          cy = r.y + r.h / 2,
          xs = [cx - w / 2, r.x, r.x + r.w - w, r.x - w - g, r.x + r.w + g, m, innerWidth - w - m],
          ys = [r.y - hh - g, r.y + r.h + g, cy - hh / 2, top + m, dock - hh - m, dock - hh - 60 * u];
        let best = 1e9;
        for (let px of xs)
          for (let py of ys) {
            px = Math.max(m, Math.min(innerWidth - w - m, px));
            py = Math.max(top + m, Math.min(innerHeight - hh - m, py));
            let v = Math.hypot(px + w / 2 - cx, py + hh / 2 - cy) / (260 * u);
            for (const q of off) {
              const ox = Math.min(px + w, q.x + q.w) - Math.max(px, q.x),
                oy = Math.min(py + hh, q.y + q.h) - Math.max(py, q.y);
              if (ox > 0 && oy > 0) v += q.cost * (0.3 + (ox * oy) / (q.w * q.h));
            }
            if (v < best - 0.01) {
              best = v;
              C.spot = { x: px, y: py };
            }
          }
      }
      x = C.spot.x;
      y = C.spot.y;
    }
    x = Math.max(m, Math.min(innerWidth - w - m, x));
    y = Math.max(m, Math.min(innerHeight - hh - m, y));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  },
});
