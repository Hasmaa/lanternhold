// Pictures of the live island. Everything stays in the page; saving or sharing is up to who asked.
//   Photo.shoot(game, { rect, settle })   a canvas with the finished world picture, without any interface, or null when it cannot be had.
//                     rect: { x, y, w, h } on the map plane (the px of proj()): the camera looks there for the picture, and goes back
//                     afterwards. Without it: what is on the screen now. settle: world pictures to wait, so that edges get smooth.
//   Photo.whole(game, aspect)             the rect that holds the whole island
//   Photo.blob(canvas)  Photo.save(blob, name)  Photo.free(canvas)
//   PhotoUI.open()    photo mode: no interface, the game stands still, the view moves freely, one button saves the picture
// The drawing buffer of the 3D canvas is only there in the moment of drawing, so the copy is made from inside the frame: W3.letters
// is called right after the world is on the screen and before the interface's own 3D letters are.
'use strict';

globalThis.Photo = (() => {
  const free = (c) => {
    if (c) c.width = c.height = 0; // Safari keeps the memory of a canvas until it is collected; this gives it back at once
  };
  const middle = (cam) => ({ x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, z: cam.zoom });
  const put = (cam, v) => {
    cam.setZoom(v.z);
    cam.centerOn(v.x, v.y);
  };
  let busy = false,
    job = null, // what to do with the next world picture
    bare = false; // photo mode: the interface's 3D letters (wave names and the like) stay away
  const letters = W3.letters;
  if (letters)
    W3.letters = (game) => {
      if (job) job();
      if (!bare) letters(game);
    };
  function shoot(g, { rect = null, settle = 2 } = {}) {
    const W = W3;
    if (busy || !letters || !W.on || !W.ready || W.lost || !g || W.game !== g) return Promise.resolve(null);
    busy = true;
    return new Promise((done) => {
      const cam = g.cameras.main,
        was = middle(cam),
        width = W.el.width;
      if (rect) {
        g.camGoal = g.camGlide = g.camTrip = null;
        put(cam, {
          x: rect.x + rect.w / 2,
          y: rect.y + rect.h / 2,
          z: Math.min(cam.width / rect.w, cam.height / rect.h),
        });
      }
      let n = 0,
        timer = 0;
      const end = (c) => {
        clearTimeout(timer);
        g.events.off('shutdown', gone);
        job = null;
        busy = false;
        if (rect && g.sys.isActive()) put(cam, was);
        done(c);
      };
      const gone = () => end(null);
      job = () => {
        W.hurry = true; // the game is held, and then the world draws every other picture only
        if (++n < settle) return;
        const e = W.el,
          c = document.createElement('canvas'),
          v = W.view; // what the picture shows: { cx, cy, w, h } on the map plane
        let x = 0,
          y = 0,
          w = e.width,
          h = e.height;
        if (rect) {
          const k = e.width / v.w;
          w = Math.min(e.width, Math.round(rect.w * k));
          h = Math.min(e.height, Math.round(rect.h * k));
          x = Math.max(0, Math.round((rect.x - v.cx + v.w / 2) * k));
          y = Math.max(0, Math.round((rect.y - v.cy + v.h / 2) * k));
        }
        c.width = w;
        c.height = h;
        try {
          c.getContext('2d').drawImage(e, x, y, w, h, 0, 0, w, h);
        } catch (err) {
          console.error(err);
          free(c);
          end(null);
          return;
        }
        end(width === e.width || !rect ? c : (free(c), null)); // the window changed its size meanwhile
      };
      g.events.once('shutdown', gone);
      timer = setTimeout(gone, 6000); // no pictures come: the page is in the background or the card is gone
    });
  }
  const whole = (g, aspect = 1.5) => {
    const b = g.camBox,
      w = Math.max(b.maxX - b.minX + 14, (b.maxY - b.minY + 40) * aspect),
      h = w / aspect;
    return { x: (b.minX + b.maxX - w) / 2, y: (b.minY + b.maxY - h) / 2, w, h };
  };
  const blob = (c) => new Promise((ok) => (c ? c.toBlob(ok, 'image/jpeg', 0.93) : ok(null)));
  // As a download. The address of the picture in memory is let go of once the browser has taken it.
  const save = (b, name) => {
    const url = URL.createObjectURL(b),
      a = Shell.h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  };
  // Whether the device can hand a picture to other apps.
  const can = (b, name) => {
    try {
      return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file(b, name)] }));
    } catch (e) {
      return false;
    }
  };
  const file = (b, name) => new File([b], name, { type: b.type });
  return { bare: (on) => (bare = on), shoot, whole, blob, save, can, file, free, middle, put };
})();

globalThis.PhotoUI = (() => {
  const { h, icon, btn } = Shell;
  // The sea ends some way off the island, so the view stays within this much of its middle, px of the map plane.
  const SEA = { x: 1100, up: 980, down: 820 };
  const clamp = (v, a, b) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)));
  function open() {
    const g = Shell.game;
    if (!g || g.over || !W3.on || !W3.ready || Shell.is('photo')) return null;
    const cam = g.cameras.main,
      back = Photo.middle(cam),
      b = g.camBox,
      mid = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 },
      min = Math.max(cam.width / (2 * SEA.x), cam.height / (SEA.up + SEA.down)),
      max = Math.max(min * 2, 3.4 * PX),
      at = { ...back }, // where the view is, and where it goes
      to = { ...back },
      held = new Map(),
      keys = new Set();
    let bar = null,
      saving = false,
      moved = false;
    const box = () => g.game.canvas.getBoundingClientRect();
    const limit = (v) => {
      v.z = clamp(v.z, min, max);
      const w = cam.width / v.z / 2,
        hh = cam.height / v.z / 2;
      v.x = clamp(v.x, mid.x - SEA.x + w, mid.x + SEA.x - w);
      v.y = clamp(v.y, mid.y - SEA.up + hh, mid.y + SEA.down - hh);
    };
    // Page px to the map plane, from the middle of the view.
    const off = (x, y, z) => {
      const r = box(),
        k = cam.width / r.width / z;
      return { x: (x - r.left - r.width / 2) * k, y: (y - r.top - r.height / 2) * k };
    };
    const pan = (dx, dy) => {
      const r = box(),
        k = cam.width / r.width / to.z;
      to.x -= dx * k;
      to.y -= dy * k;
      limit(to);
      touched();
    };
    const zoom = (f, x = innerWidth / 2, y = innerHeight / 2) => {
      const p = off(x, y, to.z),
        z = clamp(to.z * f, min, max),
        q = off(x, y, z);
      to.x += p.x - q.x;
      to.y += p.y - q.y;
      to.z = z;
      limit(to);
      touched();
    };
    const touched = () => {
      if (moved || !bar) return;
      moved = true;
      bar.classList.add('used');
    };
    const pair = () => {
      const [p, q] = [...held.values()];
      return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, d: Math.max(20, Math.hypot(p.x - q.x, p.y - q.y)) };
    };
    async function save(button) {
      if (saving) return;
      saving = true;
      Object.assign(at, to);
      Photo.put(cam, at);
      const c = await Photo.shoot(g, { settle: W3.fixedScale ? 2 : 14 }),
        pic = await Photo.blob(c);
      Photo.free(c);
      const word = button.querySelector('.lb span'),
        name = 'lanternhold.jpg';
      if (!Shell.is('photo')) return;
      if (!pic) word.textContent = 'That did not work. Try again';
      else {
        const s = Shell.stack.find((q) => q.name === 'photo').el,
          f = h('i.flash');
        s.append(f);
        setTimeout(() => f.remove(), 700);
        Shell.cue('confirm');
        let given = false;
        // On a tablet or a phone the system's own sheet can put it among the photos; a download would end up in a folder.
        if (byFinger() && Photo.can(pic, name))
          try {
            await navigator.share({ files: [Photo.file(pic, name)] });
            given = true;
          } catch (e) {
            given = e.name === 'AbortError'; // closed by the player
          }
        if (!given) Photo.save(pic, name);
        word.textContent = 'Picture saved';
      }
      saving = false;
      setTimeout(() => (word.textContent = 'Save picture'), 1800);
    }
    const s = Shell.open('photo', {
      title: 'Photo mode',
      quiet: true,
      back: () => leave(),
      focus: null,
      key: (e) => {
        const k = e.key.toLowerCase();
        if (/^arrow/.test(k)) keys.add(k);
        else if (k === '+' || k === '=') zoom(1.2);
        else if (k === '-') zoom(1 / 1.2);
        else if (k === 'f') Object.assign(to, back);
        else return false;
        return true;
      },
      tick: (dt) => {
        const n = (a, c) => (keys.has(a) ? 1 : 0) - (keys.has(c) ? 1 : 0),
          x = n('arrowleft', 'arrowright'),
          y = n('arrowup', 'arrowdown');
        if (x || y) pan(x * 620 * dt, y * 620 * dt);
        const k = g.reduced() || saving ? 1 : 1 - Math.exp(-16 * dt);
        for (const a in at) at[a] += (to[a] - at[a]) * k;
        Photo.put(cam, at);
        W3.hurry = true;
      },
      closed: () => {
        removeEventListener('keyup', up, true);
        document.documentElement.classList.remove('photographing');
        Photo.bare(false);
        g.posing = false;
        if (g.sys.isActive()) Photo.put(cam, back);
      },
      build: (el) => {
        bar = h(
          'div.photobar',
          null,
          h('p', null, byFinger() ? 'Drag to move, pinch to zoom' : 'Drag to move, scroll to zoom'),
          h(
            'div.row',
            null,
            btn('Back', () => leave(), { icon: 'back', cue: 'none' }),
            btn('Save picture', (e) => save(e.currentTarget), { icon: 'save', cls: 'gold', go: true, cue: 'none' }),
          ),
        );
        el.append(bar);
        el.addEventListener('pointerdown', (e) => {
          if (e.target !== el || held.size > 1) return;
          el.setPointerCapture(e.pointerId);
          held.set(e.pointerId, { x: e.clientX, y: e.clientY });
        });
        el.addEventListener('pointermove', (e) => {
          const p = held.get(e.pointerId);
          if (!p) return;
          const was = held.size > 1 ? pair() : p,
            wx = was.x,
            wy = was.y;
          p.x = e.clientX;
          p.y = e.clientY;
          const now = held.size > 1 ? pair() : p;
          pan(now.x - wx, now.y - wy);
          if (held.size > 1) zoom(now.d / was.d, now.x, now.y);
        });
        const drop = (e) => held.delete(e.pointerId);
        for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, drop);
        el.addEventListener(
          'wheel',
          (e) => {
            e.preventDefault();
            zoom(
              Math.exp(-Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1))) / 420),
              e.clientX,
              e.clientY,
            );
          },
          { passive: false },
        );
      },
    });
    const up = (e) => keys.delete(e.key.toLowerCase());
    addEventListener('keyup', up, true);
    if (!s) return null;
    g.camGoal = g.camGlide = g.camTrip = null;
    limit(to);
    Photo.bare(true);
    g.posing = true;
    g.selTower = null;
    g.building = false;
    document.documentElement.classList.add('photographing');
    Shell.close('pause', true);
    return s;
  }
  // Back to the pause menu, from where photo mode was opened.
  function leave() {
    SettingsUI.pause();
    Shell.close('photo', true);
  }
  return { open };
})();
