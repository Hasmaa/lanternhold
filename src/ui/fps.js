// The frame counter: how many new pictures reached the screen in the last half second, as pictures a second.
// K or Settings, Graphics turns it on and off; the choice is kept. Without the 3D world every page frame counts.
//   Fps.tick(now, drawn)   one page frame; returns the new number when it is time to write one, else null
'use strict';

globalThis.Fps = (() => {
  const EVERY = 500; // ms between two numbers
  let el = null,
    on = false,
    from = 0,
    seen = -1,
    count = 0;

  function tick(now, drawn) {
    // After a pause of the page (another tab, a dialog) the count begins again.
    if (!from || now - from > EVERY * 4) {
      from = now;
      seen = drawn;
      count = 0;
      return null;
    }
    // Two pictures within one page frame are one on the screen.
    if (drawn !== seen) count++;
    seen = drawn;
    if (now - from < EVERY) return null;
    const n = Math.round((count * 1000) / (now - from));
    from = now;
    count = 0;
    return n;
  }
  let frames = 0;
  function loop(now) {
    if (!on) return;
    requestAnimationFrame(loop);
    const n = tick(now, W3.on ? W3.drawn : ++frames);
    if (n !== null) el.textContent = n + ' fps';
  }
  function show(v) {
    if (v === on) return;
    on = v;
    if (!el) {
      el = document.createElement('div');
      el.id = 'fps';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
    }
    el.hidden = !on;
    if (!on) return;
    el.textContent = '- fps';
    from = 0;
    requestAnimationFrame(loop);
  }

  TDSettings.register('showFps', {
    def: false,
    label: 'Show FPS',
    group: 'screen',
    tip: 'Shows how many pictures the game draws each second. The K key does the same',
  });
  TDSettings.onChange((k, v) => k === 'showFps' && show(!!v));
  if (typeof window !== 'undefined' && window.addEventListener && document.body) {
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key.toLowerCase() !== 'k' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        TDSettings.set('showFps', !TDSettings.get('showFps'));
        // an open settings page shows the switch as it is now
        Shell.stack.find((s) => s.name === 'settings')?.redraw();
      },
      true,
    );
    show(!!TDSettings.get('showFps'));
  }
  return { tick };
})();
