// Offline play. While the server answers, every file comes from the server: a stale copy is never served then.
// The browser keeps a worker only on https or localhost; elsewhere (plain http on the home network) the game runs without it.
//
// The kept copy is one whole version. After a page has started, the worker fetches everything iso.html names into a new
// cache, then asks for all of it a second time. Only if nothing changed in between does that cache replace the old one, so files of
// two versions never mix. If the server goes away while a page loads, the page starts again from the kept copy. If a new version
// arrives while a page loads, the page may have files of both: the worker tells it that it is behind, and the title loads again
// (offline.js).
//
// Way out of a bad worker: open iso.html?sw=off (a script at the top of iso.html removes the worker and its caches), or delete
// this file from the server.
'use strict';

const HOME = new URL('./', self.location).href, // a server's root or any folder
  PAGE = HOME + 'iso.html',
  NAME = 'game:' + HOME + ':', // caches are shared by the whole origin, so ours carry the folder
  WAIT = 10000; // ms without any answer to the page itself: the server is gone

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const bare = (url) => url.split(/[?#]/)[0];
const FRESH = { cache: 'no-cache' }; // asks the server even if the browser has a copy

// ---------- the kept copy ----------
// A cache counts once it holds MARK, which goes in last. The newest one is used.
const MARK = HOME + 'whole';
async function wholes() {
  const all = [];
  for (const k of (await caches.keys()).filter((n) => n.startsWith(NAME)).sort())
    if (await (await caches.open(k)).match(MARK)) all.unshift(k);
  return all;
}
async function kept() {
  const [k] = await wholes();
  return k ? caches.open(k) : null;
}
const print = async (r) => String(new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer())));
// The files of the game: what iso.html and the manifest name, and nothing from outside.
function listed(html, manifest) {
  html = html.replace(/<!--[^]*?-->/g, '');
  const names = [
    ...[...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/url\(([^)'"\s]+)\)/g)].map((m) => m[1]),
    ...(manifest.icons || []).map((i) => i.src),
  ];
  const urls = names.filter((n) => !/^(data:|blob:|#)/.test(n)).map((n) => bare(new URL(n, PAGE).href));
  return [...new Set(urls)].filter((u) => u.startsWith(HOME));
}
// fn over a list, a few at a time, so the running game keeps the network.
async function each(list, fn) {
  let at = 0;
  const lane = async () => {
    while (at < list.length) await fn(list[at++]);
  };
  await Promise.all([1, 2, 3, 4, 5, 6].map(lane));
}
async function get(url) {
  const r = await fetch(url, FRESH);
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r;
}

async function keep() {
  const old = await kept(),
    name = NAME + String(Date.now()).padStart(15, '0'),
    next = await caches.open(name),
    marks = new Map();
  try {
    const take = async (url) => {
      const r = await get(url);
      marks.set(url, await print(r.clone()));
      await next.put(url, r);
      return next.match(url);
    };
    const html = await (await take(PAGE)).text(),
      manifest = await (await take(HOME + 'manifest.webmanifest')).json();
    await each(
      listed(html, manifest).filter((u) => !marks.has(u)),
      take,
    );
    const all = [...marks.keys()];
    let same = !!old && (await old.keys()).length === all.length + 1;
    if (same)
      await each(all, async (u) => {
        const r = await old.match(u);
        if (!r || (await print(r)) !== marks.get(u)) same = false;
      });
    if (same) return 'same';
    // The second look: every file is still what it was, so all of them belong together.
    await each(all, async (u) => {
      if ((await print(await get(u))) !== marks.get(u)) throw new Error('changed meanwhile: ' + u);
    });
    await next.put(MARK, new Response(String(all.length)));
    return 'new';
  } finally {
    const [best] = await wholes(); // everything else is old or half done
    for (const k of await caches.keys()) if (k.startsWith(NAME) && k !== best) await caches.delete(k);
  }
}
let keeping = null;
self.addEventListener('message', (e) => {
  if (e.data !== 'keep') return;
  const load = loads.get(e.source.id);
  if (load) load.up = true;
  if (!keeping)
    keeping = keep()
      .catch((err) => 'no: ' + err.message) // offline, or files changing: the old copy stays
      .finally(() => (keeping = null));
  e.waitUntil(
    keeping.then(async (what) =>
      e.source.postMessage({
        kept: what,
        behind: !!load && !what.startsWith('no') && !(await fits(load, await kept())),
      }),
    ),
  );
});

// ---------- answers ----------
// How each page is being served: { kept: from the copy; sent: url -> tag of what came from the server; up: it has started }.
const loads = new Map();
let again = 0; // until then, the next page comes from the kept copy
const tag = (r) => r.headers.get('etag') || r.headers.get('last-modified') + ' ' + r.headers.get('content-length');
// Whether all that the server sent this page is of the same version as the copy.
async function fits(load, copy) {
  for (const [u, t] of load.sent) {
    const k = await copy.match(u);
    if (k && tag(k) !== t) return false;
  }
  return true;
}
// The browser also remembers files from page to page without asking anyone, as long as the server allows (GitHub Pages: ten
// minutes). So what the page gets says that it must ask.
function asking(r) {
  if (!r.ok) return r;
  const h = new Headers(r.headers);
  h.set('cache-control', 'no-cache');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
const gone = (r) => r.status >= 502 && r.status <= 504; // something between here and the server answers for it

async function page(e) {
  const load = { kept: false, sent: new Map(), up: false },
    stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), WAIT);
  loads.set(e.resultingClientId, load);
  if (loads.size > 20) loads.delete(loads.keys().next().value);
  try {
    if (Date.now() < again) throw new Error('the server went away');
    const r = await fetch(e.request.url, { ...FRESH, redirect: 'manual', signal: stop.signal });
    if (gone(r)) throw new Error('no server');
    if (bare(e.request.url) === PAGE) load.sent.set(PAGE, tag(r));
    return r;
  } catch (err) {
    const c = await kept();
    if (!c) throw err;
    load.kept = true;
    return c.match(PAGE);
  } finally {
    clearTimeout(timer);
    again = 0;
  }
}
async function file(e) {
  const url = bare(e.request.url),
    load = loads.get(e.clientId),
    copy = async () => {
      const c = await kept();
      const r = c && (await c.match(url));
      return r && asking(r);
    };
  if (load && load.kept) return (await copy()) || fetch(e.request);
  try {
    const r = await fetch(e.request, FRESH);
    if (gone(r)) throw new Error('no server');
    if (load) load.sent.set(url, tag(r));
    return asking(r);
  } catch (err) {
    const r = await copy();
    if (!r) throw err;
    if (load && !load.up) {
      // The page is half loaded. Go on from the copy if it is the same version, else start again with the copy alone.
      if (!(await fits(load, await kept()))) {
        if (!load.over) {
          load.over = true;
          again = Date.now() + 10000;
          const client = await self.clients.get(e.clientId);
          if (client) client.navigate(client.url).catch(() => {});
        }
        throw err;
      }
      load.kept = true;
    }
    return r;
  }
}
self.addEventListener('fetch', (e) => {
  const r = e.request,
    url = bare(r.url);
  if (r.method !== 'GET' || !url.startsWith(HOME) || /[?&]sw=off/.test(r.url)) return;
  if (r.mode === 'navigate') {
    if (url === HOME || url === PAGE || url === HOME + 'index.html') e.respondWith(page(e));
  } else if (url !== self.location.href) e.respondWith(file(e));
});
