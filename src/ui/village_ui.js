// The home village on the page: the screen opened from the title, and one line on the end board.
//   VillageUI.open()        flies to the islet; what is new is built before the player's eyes
//   VillageUI.gift(r, go)   the line of the end board: what this run brought, or what the next thing still needs
//   VillageUI.visit(g)      from a finished run to the title, straight into the village
// The rules are in src/journey/village.js, the picture in src/world3d/village.js. Owner: shell.
'use strict';

globalThis.VillageUI = (() => {
  const { h, icon, btn } = Shell;
  let due = false;
  const glide = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - Math.pow(-2 * k + 2, 3) / 2);

  // A camera of its own for the island of the title, which otherwise always shows the same view.
  function eye(scene) {
    const g = W3.on && W3.ready && W3.home?.mesh && W3.game?.isW3Menu ? W3.game : null;
    if (!g) return null;
    const view = { x: 0, y: 330 - LH / 2, width: LW, height: LH },
      own = g.cameras,
      far = { cx: LW / 2, cy: 330, w: LW },
      lens = dofOn,
      goal = () => {
        // The middle of what the list leaves free: beside it, or above it in a tall window.
        const tall = LH > LW,
          { sx, sy, k } = W3.home.at,
          z = tall ? Math.min(LW / 216, (LH * 0.5) / 130) : Math.min((LW - 400) / 216, LH / 170),
          w = (LW * k) / Math.min(3.4, z);
        return tall ? { cx: sx, cy: sy + 0.2 * LH * (w / LW), w } : { cx: sx + 200 * (w / LW), cy: sy - 4 * k, w };
      };
    let k = 0,
      to = 1,
      ms = Shell.calm() ? 1 : 1500,
      ended = null;
    g.isTitle = true;
    g.isW3Menu = false;
    g.cameras = { main: { worldView: view } };
    dofOn = false; // the islet lies where the sea is out of focus
    const E = {
      view,
      tick(dt) {
        if (k === to) return;
        k = to ? Math.min(1, k + (dt * 1000) / ms) : Math.max(0, k - (dt * 1000) / ms);
        const u = glide(k),
          q = goal();
        view.width = far.w * Math.pow(q.w / far.w, u);
        view.height = (view.width * LH) / LW;
        // the place glides evenly on the screen while the picture grows
        const e = u >= 1 ? 1 : (1 - view.width / far.w) / (1 - q.w / far.w);
        view.x = far.cx + (q.cx - far.cx) * e - view.width / 2;
        view.y = far.cy + (q.cy - far.cy) * e - view.height / 2;
        if (k === to && ended) ended();
      },
      back: () =>
        new Promise((ok) => {
          to = 0;
          ms = Shell.calm() ? 1 : 900;
          ended = ok;
        }),
      free() {
        g.isTitle = false;
        g.isW3Menu = true;
        g.cameras = own;
        dofOn = lens;
      },
      get there() {
        return k >= 1;
      },
    };
    scene.tweens.add({ targets: [scene.scrim, ...scene.letters2D].filter(Boolean), alpha: 0, duration: 400 });
    if (UI3.cells.title) UI3.cells.title.out = 0;
    return E;
  }
  function letters(scene) {
    const c = globalThis.UI3?.cells.title;
    if (c) {
      c.out = undefined;
      c.t = 9;
      for (const l of c.group?.userData.letters || []) if (l.userData.p) l.userData.p.x = 0;
    }
    if (scene.sys?.isActive())
      scene.tweens.add({ targets: [scene.scrim, ...scene.letters2D].filter(Boolean), alpha: 1, duration: 400 });
  }

  function open() {
    const scene = TitleUI.scene;
    if (!scene || scene.leaving || Shell.is('village')) return;
    const fresh = Village.fresh(),
      home = W3.on && W3.home,
      E = eye(scene),
      up = new Set(E ? fresh : []); // still to be built before the player's eyes
    let raised = !E,
      shutting = false;
    if (E) {
      home.held = true;
      home.show(Village.built(), fresh);
    }
    Village.look();
    Profile.save();
    const close = async () => {
      if (shutting) return;
      shutting = true;
      if (E) {
        Shell.stack.find((s) => s.name === 'village')?.el.classList.add('leave');
        await E.back();
      }
      Shell.close('village');
    };
    const gone = () => Shell.close('village', true);
    scene.events.once('shutdown', gone);
    Shell.open('village', {
      title: 'Home village',
      focus: '.shut',
      back: close,
      closed: () => {
        scene.events.off('shutdown', gone);
        if (E) {
          E.free();
          home.held = false;
          home.onRise = null;
          home.show(Village.built());
          letters(scene);
        }
        TitleUI.refresh();
      },
      tick: (dt, t, s) => {
        if (!E) return;
        E.tick(Math.min(0.05, dt));
        if (raised || !E.there) return;
        raised = true;
        home.onRise = (step) => {
          up.delete(step.id);
          Shell.cue('card');
          s.redraw();
          s.el.querySelector(`[data-id=${step.id}]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        };
        if (Shell.calm()) {
          home.show(Village.built());
          up.clear();
          s.redraw();
        } else if (fresh.length) home.raise(fresh, Math.min(0.9, 6 / fresh.length));
      },
      build: (el) => {
        const all = Village.list(),
          near = Village.next(),
          done = all.filter((v) => v.done && !up.has(v.step.id)).length;
        const sea = h('div.sea');
        sea.addEventListener('pointerdown', (e) => {
          if (!E) return;
          const c = document.querySelector('#game canvas').getBoundingClientRect(),
            x = E.view.x + ((e.clientX - c.x) / c.width) * E.view.width,
            y = E.view.y + ((e.clientY - c.y) / c.height) * E.view.height;
          if (W3.poke(x, y) === 'folk') Shell.cue('hover');
        });
        el.append(
          ...(E ? [] : [h('div.veil')]),
          sea,
          h(
            'div.card.wood.vil',
            null,
            h(
              'header',
              null,
              h('h2', null, 'Home village'),
              h('button.close.shut', { type: 'button', 'aria-label': 'Close', onclick: close }, icon('x')),
            ),
            h(
              'p.lead',
              null,
              done === all.length
                ? 'Everything is built.'
                : `${done} of ${all.length} built. Every run counts, lost ones too.`,
            ),
            h(
              'div.steps.scroll',
              { role: 'list' },
              all.map((v) => {
                const has = v.done && !up.has(v.step.id),
                  isNew = has && fresh.includes(v.step.id);
                return h(
                  'div.vstep',
                  {
                    role: 'listitem',
                    'data-id': v.step.id,
                    cls: `${has ? 'done' : ''} ${isNew ? 'new' : ''} ${near && near.step === v.step ? 'near' : ''}`,
                  },
                  icon(has ? 'check' : 'house'),
                  h(
                    'span',
                    null,
                    h('b', null, Village.name(v.step)),
                    !v.done && h('small', null, v.left),
                    !v.done &&
                      v.need > 1 &&
                      h('i.prog', { style: { '--p': v.have / v.need } }, h('em', null, `${v.have} of ${v.need}`)),
                  ),
                  isNew && h('i.vnew', null, 'New'),
                );
              }),
            ),
          ),
        );
      },
    });
  }

  // One plain line. r: the result of the run (saga.js).
  function gift(r, go) {
    const v = r.village;
    if (!v || (!v.built.length && !v.next)) return null;
    const names = v.built.map((s) => Village.name(s)),
      text = names.length
        ? names.length > 2
          ? `${names[0]} and ${names.length - 1} more`
          : names.join(' and ')
        : `${v.next.step.name}: ${v.next.left[0].toLowerCase()}${v.next.left.slice(1)}`;
    return h(
      'button.gift.vill',
      { type: 'button', onclick: go, title: 'See the home village' },
      icon('house'),
      h('span', null, h('small', null, names.length ? 'New in your village' : 'Next in your village'), text),
      icon('next', 'on'),
    );
  }
  function visit(g) {
    due = true;
    Shell.closeAll();
    g.scene.start('IsoMenu');
  }
  return {
    open,
    gift,
    visit,
    // The title is up: go on to the village when that was the wish.
    arrived() {
      if (!due) return;
      due = false;
      open();
    },
  };
})();
