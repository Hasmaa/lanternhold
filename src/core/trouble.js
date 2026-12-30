// When something breaks. First of all scripts, and it needs none of the others: a file that did not load must not stop it.
//   GAME.version                the number shown under Settings, Game and in the message below
//   Trouble.guard(proto, name)  one broken frame is written to the console and the game goes on; Phaser alone would stop for good.
//                               When every frame breaks for a while, the player gets a message.
//   Trouble.no3D(error)         the 3D world cannot start: without it there is no island to play on
//   Trouble.show(text, error)   the message: what happened, a button to load again, and the details for whoever fixes it
'use strict';

globalThis.GAME = { version: '0.9' };
globalThis.Trouble = (() => {
  const MANY = 45; // broken frames in a row before the player hears of it
  let box = null,
    first = null; // the first error of all is usually the cause of the others
  const words = (e) => String((e && (e.stack || e.message)) || e || 'no details').slice(0, 1200);
  function show(text, error) {
    if (box || typeof document === 'undefined' || !document.body) return;
    const el = (tag, css, txt) => {
      const e = document.createElement(tag);
      e.style.cssText = css;
      if (txt) e.textContent = txt;
      return e;
    };
    box = el(
      'div',
      'position:fixed;inset:0;z-index:99;display:grid;place-items:center;background:rgba(14,8,12,.86);font:500 17px/1.45 Fredoka,sans-serif;color:#f3e6c8',
    );
    box.id = 'trouble';
    box.setAttribute('role', 'alertdialog');
    const card = el(
      'div',
      'width:min(460px,calc(100vw - 32px));box-sizing:border-box;padding:26px 28px;border-radius:18px;background:#3a2417;border:2px solid #d9a854;text-align:center',
    );
    const again = el(
      'button',
      'margin:18px 0 14px;padding:12px 26px;border:0;border-radius:12px;background:#f2b035;color:#2a1608;font:600 18px Fredoka,sans-serif;cursor:pointer',
      'Load again',
    );
    again.onclick = () => location.reload();
    const more = el('details', 'text-align:left;font-size:13px;opacity:.8'),
      pre = el(
        'pre',
        'white-space:pre-wrap;word-break:break-word;max-height:26vh;overflow:auto;user-select:text;-webkit-user-select:text',
        `Version ${GAME.version}\n${words(first || error)}`,
      );
    more.append(el('summary', 'cursor:pointer', 'Details'), pre);
    card.append(el('div', 'font-size:24px;font-weight:600;margin-bottom:8px', 'Something went wrong'));
    card.append(el('div', '', text), again, more);
    box.append(card);
    document.body.append(box);
    again.focus();
  }
  const no3D = (error) =>
    show(
      'This browser cannot draw 3D graphics, and the game needs them. Turn on hardware acceleration in the settings of the browser, or try another browser.',
      error,
    );
  function guard(proto, name) {
    const own = proto && proto[name];
    if (!own) return;
    let bad = 0;
    proto[name] = function (...a) {
      try {
        const r = own.apply(this, a);
        bad = 0;
        return r;
      } catch (e) {
        first = first || e;
        if (++bad < 4) console.error(e);
        if (bad === MANY)
          show('The game has stopped. A run you had begun continues from its last break between waves.', e);
      }
    };
  }
  const LOAD = 'The game could not be loaded. Check your internet connection and try again.';
  if (typeof window !== 'undefined' && window.addEventListener) {
    // Files that did not arrive raise an error on their own element, which only a capturing listener sees.
    window.addEventListener(
      'error',
      (e) => {
        const t = e.target;
        if (t && t.tagName === 'SCRIPT') {
          first = first || 'Not loaded: ' + t.src;
          show(LOAD);
        } else if (e.error) first = first || e.error;
      },
      true,
    );
    window.addEventListener('unhandledrejection', (e) => (first = first || e.reason));
    // An error on the way, and still no picture long after: it will not come any more.
    setTimeout(() => {
      if (first && !(globalThis.Shell && Shell.top()) && !(globalThis.W3 && W3.shown)) show(LOAD);
    }, 15000);
  }
  return { show, no3D, guard };
})();
