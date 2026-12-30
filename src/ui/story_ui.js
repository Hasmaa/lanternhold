// The people of the island speak. Two ways:
//   StoryUI.play({ id, lines: [{ who, name, text, mood? }] })   a scene: portraits left and right, text that writes itself.
//        Click, Space, Enter or Right goes on; holding any of them, Esc or Skip ends the scene. Resolves when it is over.
//        It waits its turn when another scene is up. With 'Story scenes' switched off it resolves at once.
//   StoryUI.bubble({ who, name, text })   a small bubble at the edge that needs no click and never stops the game
// During a run td:story { kind, lines } arrives here: kind 'scene' plays, everything else becomes bubbles, one at a time.
// The portraits are live 3D busts (src/world3d/busts3d.js). Owner: shell.
'use strict';

globalThis.StoryUI = (() => {
  const { h, icon, btn } = Shell,
    css = (n) => '#' + (n || 0xffe2a0).toString(16).padStart(6, '0');
  // How a line is said, when the writer did not note it: read from its words.
  function moodOf(l) {
    if (l.mood) return l.mood;
    const t = l.text;
    if (/\b(sorry|gone|alone|never again|miss(ed)?|tired|lost|grief|could not|dark)\b/i.test(t))
      return l.who === 'king' ? 'sad' : 'worry';
    if (/!/.test(t)) return 'glad';
    if (/\?/.test(t)) return 'wonder';
    return l.who === 'king' ? 'sad' : l.who === 'wren' || l.who === 'isolde' ? 'calm' : 'calm';
  }
  const can3D = () => W3.on && globalThis.UI3 && UI3.page && !UI3.dead && UI3.cells.bustA;
  let line = Promise.resolve(),
    asked = 0,
    passed = 0; // a skipped scene takes the ones already waiting behind it along

  function play(scene) {
    if (!Shell.on || !scene || !scene.lines || !scene.lines.length || TDSettings.get('storyScenes') === false)
      return Promise.resolve();
    const g = Shell.game,
      no = ++asked; // a scene still waiting when its run has closed is dropped
    return (line = line.then(() => new Promise((ok) => (Shell.game === g && no > passed ? stage(scene, ok) : ok()))));
  }
  function stage(scene, ok) {
    const L = scene.lines,
      side = { bustA: null, bustB: null },
      faces = {};
    let i = -1,
      n = 0,
      wait = 0,
      cur = null,
      held = 0,
      down = false,
      lastSide = 'bustB',
      text,
      rest,
      name,
      box,
      ring,
      went = 0;
    const put = () => {
      text.textContent = cur.text.slice(0, n);
      rest.textContent = cur.text.slice(n);
      box.classList.toggle('full', n >= cur.text.length);
    };
    const next = () => {
      if (cur && n < cur.text.length) {
        n = cur.text.length;
        put();
        return;
      }
      if (++i >= L.length) {
        Shell.close('talk');
        return;
      }
      cur = L[i];
      n = 0;
      wait = 0.12;
      if (i) Shell.cue('hover');
      let at = Object.keys(side).find((k) => side[k] === cur.who);
      if (!at) {
        at = !side.bustA ? 'bustA' : !side.bustB ? 'bustB' : lastSide === 'bustA' ? 'bustB' : 'bustA';
        side[at] = cur.who;
        enter(at);
      }
      lastSide = at;
      const who = SagaLink.who(cur.who);
      name.textContent = cur.name || who.name;
      box.style.setProperty('--who', css(who.color));
      box.classList.toggle('right', at === 'bustB');
      for (const k in faces) {
        faces[k].classList.toggle('on', k === at);
        const c = can3D() && UI3.cells[k];
        if (c) {
          c.look = k === 'bustA' ? 0.35 : -0.35;
          if (k === at) c.mood = moodOf(cur);
        }
      }
      put();
    };
    const enter = (at) => {
      const f = faces[at];
      f.classList.remove('in');
      void f.offsetWidth;
      f.classList.add('in');
      if (can3D()) {
        Object.assign(UI3.cells[at], { who: side[at], mood: moodOf(cur), is: null, season: W3.game && W3.game.season });
        UI3.page(at, f.firstChild);
      }
    };
    const press = () => {
        if (performance.now() - went < 90) return;
        went = performance.now();
        down = true;
        held = 0;
        next();
      },
      up = () => {
        down = false;
        held = 0;
        if (ring) ring.style.setProperty('--h', 0);
      };
    const keyup = () => up();
    document.addEventListener('keyup', keyup, true);
    addEventListener('pointerup', up);
    went = performance.now() + 400; // a press in the first half second was meant for the island
    Shell.open('talk', {
      title: 'Story',
      focus: null,
      quiet: true,
      back: (s) => s.close(),
      key: (e) => {
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
          if (e.target && e.target.classList && e.target.classList.contains('skip')) return false;
          if (!e.repeat) press();
          return true;
        }
        return /^Arrow/.test(e.key);
      },
      closed: () => {
        if (i < L.length) passed = asked;
        document.removeEventListener('keyup', keyup, true);
        removeEventListener('pointerup', up);
        for (const k in side) globalThis.UI3?.page?.(k, null);
        if (Shell.game) Shell.game.talkedTill = performance.now() + 900;
        setTimeout(ok, 180);
      },
      tick: (dt) => {
        if (down) {
          held += dt;
          ring.style.setProperty('--h', Math.min(1, Math.max(0, held - 0.25) / 0.6));
          if (held > 0.85) {
            Shell.close('talk');
            return;
          }
        }
        const c = can3D() && UI3.cells[lastSide];
        let said = false;
        if (cur && n < cur.text.length) {
          said = true;
          wait -= dt;
          let more = false;
          while (wait <= 0 && n < cur.text.length) {
            const ch = cur.text[n++];
            more = true;
            wait += /[.!?]/.test(ch) && cur.text[n] === ' ' ? 0.26 : ch === ',' ? 0.12 : 0.021;
          }
          if (more) put();
          if (wait > 0.09) said = false;
        }
        for (const k in faces) if (can3D()) UI3.cells[k].talk = c === UI3.cells[k] && said ? 1 : 0;
      },
      build: (el) => {
        for (const k of ['bustA', 'bustB']) faces[k] = h('div.face', { cls: k }, h('canvas'));
        name = h('b.name');
        text = h('span.said');
        rest = h('span.rest');
        ring = h('i.ring');
        box = h('div.say.paper', null, name, h('p', null, text, rest), h('span.more', null, icon('next')));
        el.append(
          h('div.band'),
          h(
            'div.stage',
            null,
            faces.bustA,
            faces.bustB,
            box,
            h(
              'button.skip',
              { type: 'button', onclick: () => Shell.close('talk'), onpointerdown: (e) => e.stopPropagation() },
              ring,
              'Skip',
              h('kbd', null, 'Esc'),
            ),
          ),
        );
        el.addEventListener('pointerdown', (e) => {
          if (e.button === 0) press();
        });
      },
    });
    next();
  }

  // ---------- bubbles ----------
  const queue = [];
  let now = null,
    box = null;
  // brief: small talk about this very moment. It is not kept waiting for long, and its time runs on while it is hidden.
  function bubble(l, brief) {
    if (!Shell.on || !l || !l.text) return;
    l = { ...l, brief: !!brief, at: performance.now() };
    if (queue.length > 5) queue.splice(0, queue.length - 5);
    queue.push(l);
    if (!stop) stop = Shell.each(step);
  }
  let stop = null;
  // Where the bubble's foot stands, in logical px: above the dock, and clear of the gift medals and the hint line there.
  function footOf(g) {
    const R = g.uiRects || {},
      dock = R.dock || { y: PANEL_Y },
      // on an upright phone it stands above the wave button and the abilities: both are needed in the middle of a wave
      low = UPRIGHT ? [dock, R.start, R.dials] : [dock],
      B = g.panelBack;
    if (R.boons && R.boons.w && now.left) low.push(R.boons);
    if (B && B.visible && now.left && B.x + UIK.PAD < 322) low.push({ y: B.y + UIK.PAD });
    return Math.min(...low.filter(Boolean).map((q) => q.y));
  }
  function stand(g) {
    const y = (LH - footOf(g)) / 10 + 1.2;
    if (now.y !== y) box.style.bottom = (now.y = y) + 'rem';
  }
  function step(dt) {
    const g = Shell.game;
    if (!g) {
      clear();
      return;
    }
    const quiet =
      !!Shell.top() ||
      g.paused ||
      !!g.boonOpen ||
      g.time.now < g.giftFlies ||
      !!g.banner ||
      g.time.now < g.bannerOff ||
      !!(g.foeCard && g.foeCard.box.visible) || // one text at a time
      (UPRIGHT && !!(g.uiRects && g.uiRects.tower)); // the sheet needs the place
    if (box) {
      box.classList.toggle('hush', quiet);
      const T = g.uiRects && g.uiRects.tower;
      box.classList.toggle('r', !(now.left = !(T && T.w && T.x < LW / 2)));
      stand(g);
    }
    /* it changes sides when a tower's panel opens over it */
    if (quiet && !(now && now.brief)) return;
    if (now) {
      now.t -= dt;
      const c = can3D() && UI3.cells.bustS;
      if (c) c.talk = now.t > now.all - now.speak ? 1 : 0;
      if (now.t < 0.3 && !box.classList.contains('out')) box.classList.add('out');
      if (now.t <= 0) {
        box.remove();
        box = null;
        now = null;
        globalThis.UI3?.page?.('bustS', null);
      }
      return;
    }
    if (g.coach && g.coach.el) {
      while (queue.length > 1 && queue[0].brief) queue.shift(); // small talk is dropped, the story waits
      return;
    } // a lesson is being taught, and it uses the same small portrait
    const born = performance.now() - 4500;
    while (queue.length && queue[0].brief && queue[0].at < born) queue.shift();
    const l = queue.shift();
    if (!l) {
      if (stop) {
        stop();
        stop = null;
      }
      return;
    }
    const speak = l.text.length * 0.034,
      all = Math.max(2.6, 1.4 + l.text.length * 0.058),
      who = SagaLink.who(l.who),
      cv = h('canvas');
    const tower = g.uiRects && g.uiRects.tower,
      left = !(tower && tower.w && tower.x < LW / 2);
    now = { t: all, all, speak, left, brief: l.brief };
    box = h(
      'div.bubble.paper',
      { cls: left ? '' : 'r', role: 'status', style: { '--who': css(who.color) } },
      h('span.pic', null, cv),
      h('span.tx', null, h('b', null, l.name || who.name), l.text),
    );
    stand(g);
    Shell.root.append(box);
    if (can3D()) {
      Object.assign(UI3.cells.bustS, {
        who: l.who,
        mood: moodOf(l),
        is: null,
        look: left ? 0.3 : -0.3,
        season: g.season,
      });
      UI3.page('bustS', cv);
    } else box.classList.add('flat');
  }
  function clear() {
    queue.length = 0;
    if (box) box.remove();
    box = null;
    now = null;
    globalThis.UI3?.page?.('bustS', null);
    if (stop) {
      stop();
      stop = null;
    }
  }
  return {
    play,
    bubble,
    clear,
    moodOf,
    busy: () => !!now || queue.length > 0,
    telling: () => [now, ...queue].some((l) => l && !l.brief),
  };
})();

Object.assign(IsoGame.prototype, {
  initStoryUI() {
    const born = (this.time && this.time.now) || 0;
    this.scenes = 0;
    this.listen('td:story', (s) => {
      if (!s || !s.lines) return;
      if (s.kind !== 'scene') {
        s.lines.forEach((l) => StoryUI.bubble(l, s.kind === 'bark'));
        return;
      }
      if (!this.time || !this.time.delayedCall || !Shell.on || TDSettings.get('storyScenes') === false) return;
      // A scene that opens a run waits until the island has been seen for a moment.
      this.scenes++;
      const asked = this.time.now;
      const go = () => {
        // the big letters of a won wave are read first
        const letters = this.banner && this.time.now - asked < 6000;
        const talk = StoryUI.telling() && this.time.now - asked < 9000; // nor is somebody cut off in the corner
        if (letters || talk || document.documentElement.classList.contains('misty')) {
          this.time.delayedCall(150, go);
          return;
        }
        StoryUI.play(s).then(() => {
          this.scenes--;
        });
      };
      // and one that follows a gift waits until the gift has flown to its place
      const since = this.time.now - Math.max(born, this.giftAt || -1e9);
      this.time.delayedCall(Math.max(60, 1500 - since), go);
    });
    this.events.once('shutdown', () => StoryUI.clear());
  },
});
