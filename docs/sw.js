const CACHE_NAME = 'piniriyong-pwa-v2';

const SHELL_FILES = [
  './',
  'index.html',
  'styles.css',
  'core.mjs',
  'app.mjs',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'data/practices_catalog.json',
];

function shellUrls() {
  return SHELL_FILES.map((rel) => new URL(rel, self.registration.scope).toString());
}

async function populateShellCache() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    shellUrls().map(async (url) => {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!response.ok) {
        throw new Error(`Cache fetch failed: ${url} (${response.status})`);
      }
      await cache.put(url, response);
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    populateShellCache().then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('piniriyong-') && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const indexUrl = new URL('index.html', self.registration.scope).toString();
        const rootUrl = new URL('./', self.registration.scope).toString();
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok) {
            await cache.put(indexUrl, fresh.clone());
          }
          return fresh;
        } catch {
          return (
            (await cache.match(request, { ignoreSearch: true })) ||
            (await cache.match(indexUrl)) ||
            (await cache.match(rootUrl))
          );
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      const response = await fetch(request);
      if (response && response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    })()
  );
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  const port = event.ports && event.ports[0];
  if (!port) return;

  if (type === 'status') {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const urls = shellUrls();
        const hits = await Promise.all(urls.map((u) => cache.match(u)));
        const cachedCount = hits.filter(Boolean).length;
        port.postMessage({
          ready: cachedCount === urls.length,
          cachedCount,
          totalCount: urls.length,
          cacheName: CACHE_NAME,
        });
      })()
    );
  } else if (type === 'refresh') {
    event.waitUntil(
      (async () => {
        try {
          await populateShellCache();
          const urls = shellUrls();
          port.postMessage({
            ok: true,
            ready: true,
            cachedCount: urls.length,
            totalCount: urls.length,
            cacheName: CACHE_NAME,
          });
        } catch (err) {
          port.postMessage({
            ok: false,
            ready: false,
            error: err && err.message ? err.message : String(err),
          });
        }
      })()
    );
  }
});
