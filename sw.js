/**
 * Service Worker für EinkaufsApp (GitHub Pages Subpath-kompatibel).
 * - Versionierter App-Shell-Cache mit strikt relativen Pfaden (./...)
 * - Stale-While-Revalidate für Same-Origin-Assets mit Offline-Fallback
 * - Strikte Network-Only-Regel für fremde Origins & Nicht-GET-Requests
 * - Kontrollierte Update-Aktivierung über SKIP_WAITING-Message
 */

const CACHE_NAME = 'einkaufsapp-shell-v34';

const APP_SHELL_URLS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/categories.js',
  './js/store.js',
  './js/photoViewer.js',
  './js/scanner.js',
  './js/ui.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        APP_SHELL_URLS.map(async (url) => {
          const response = await fetch(new Request(url, { cache: 'reload' }));
          if (!response || !response.ok) {
            throw new Error(`Precache fehlgeschlagen für ${url} (${response?.status ?? 'network'})`);
          }
          await cache.put(url, response);
        })
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigationen: Stale-While-Revalidate mit Offline-Fallback auf ./index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached =
          (await cache.match('./index.html')) || (await cache.match(request));
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put('./index.html', response.clone());
              cache.put('./', response.clone());
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const networkRes = await networkPromise;
        return networkRes || (await cache.match('./index.html')) || Response.error();
      })
    );
    return;
  }

  // Same-Origin statische Assets: Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }
      const networkRes = await networkPromise;
      return networkRes || Response.error();
    })
  );
});
