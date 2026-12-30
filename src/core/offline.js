// Starts the worker that keeps a copy of the game for playing without a network (sw.js, next to iso.html).
// Browsers have one only on https and localhost; anywhere else nothing happens here and the game needs its server.
// iso.html?sw=off removes the worker and its copy; it comes back when the game is opened without that.
'use strict';

(() => {
  const N = typeof navigator !== 'undefined' && navigator.serviceWorker;
  if (!N || !N.register) return;
  const home = new URL('./', location.href).href;
  if (/[?&](sw=|autoplay)/.test(location.search)) return; // just removed (see the top of iso.html), or a test
  async function remove() {
    for (const r of await N.getRegistrations()) if (r.scope === home) await r.unregister();
    for (const k of await caches.keys()) if (k.startsWith('game:' + home + ':')) await caches.delete(k);
  }
  // A new version arrived on the server while this page was loading (it may have files of both) or just after: load again, but
  // only from the bare title, never out of a run, and only once.
  function behind(e) {
    const top = globalThis.Shell && Shell.top();
    if (!e.data || !e.data.behind || !top || top.name !== 'title') return;
    try {
      if (sessionStorage.getItem('lanternhold.again')) return;
      sessionStorage.setItem('lanternhold.again', '1');
    } catch {
      return;
    }
    location.reload();
  }
  async function start() {
    N.addEventListener('message', behind);
    try {
      await N.register('sw.js', { updateViaCache: 'none' });
      (await N.ready).active.postMessage('keep');
    } catch (e) {
      // No worker file on the server any more: then no worker here either. Without a network the old one stays.
      const r = await fetch('sw.js', { method: 'HEAD', cache: 'no-store' }).catch(() => null);
      if (r && r.status === 404) await remove().catch(() => {});
    }
  }
  // Not before the title has settled: the picture comes first.
  const wait = setInterval(() => {
    if (document.readyState !== 'complete' || (globalThis.W3 && W3.on && !W3.shown)) return;
    clearInterval(wait);
    setTimeout(start, 3000);
  }, 500);
})();
