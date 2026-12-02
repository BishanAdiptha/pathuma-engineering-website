/*
 * Pathuma Engineering Work — repeat-visit & weak-connection cache.
 *
 *  - Everything under /assets/ (the JS/CSS bundles and the optimized photos) has a unique,
 *    hashed file name that never changes content -> cache-first: instant on repeat visits,
 *    works even when the connection drops.
 *  - The page itself (index.html) -> network-first with a short timeout. New deploys show up
 *    right away, but a slow or offline visitor still gets the last saved copy instead of a spinner.
 *  - Google Fonts -> served from cache, refreshed in the background.
 *
 * Bump VERSION if you ever need to force every visitor to drop their saved files.
 */
const VERSION = 'v1';
const STATIC = `pew-static-${VERSION}`;
const PAGES = `pew-pages-${VERSION}`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== STATIC && key !== PAGES) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  );
});

const okToStore = (res) => res && res.status === 200 && (res.type === 'basic' || res.type === 'cors');

async function cacheFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (okToStore(res)) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  const refresh = fetch(req)
    .then((res) => {
      if (okToStore(res)) cache.put(req, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || refresh;
}

async function networkFirst(req, timeoutMs) {
  const cache = await caches.open(PAGES);
  const network = fetch(req).then((res) => {
    if (okToStore(res)) cache.put(req, res.clone());
    return res;
  });
  network.catch(() => {}); // avoid "unhandled rejection" noise if we already answered from cache
  try {
    return await Promise.race([
      network,
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), timeoutMs)),
    ]);
  } catch {
    const saved = (await cache.match(req, { ignoreSearch: true })) || (await cache.match(self.registration.scope));
    return saved || network; // nothing saved yet -> just keep waiting for the network
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, 3500));
    return;
  }
  if (url.pathname.startsWith(new URL(self.registration.scope).pathname + 'assets/')) {
    event.respondWith(cacheFirst(req));
  }
});

// The page tells us which files it already downloaded so they are saved for next time too.
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'cache-urls') return;
  event.waitUntil(
    (async () => {
      if (event.data.page && new URL(event.data.page).origin === self.location.origin) {
        try {
          await (await caches.open(PAGES)).add(event.data.page);
        } catch {
          /* ignore */
        }
      }
      const cache = await caches.open(STATIC);
      for (const u of event.data.urls || []) {
        try {
          if (!(await cache.match(u))) await cache.add(u); // usually answered from the browser's own cache
        } catch {
          /* ignore: it will simply be cached the next time it is requested */
        }
      }
    })()
  );
});
