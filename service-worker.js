// Cambiare un asset della shell cambia il digest verificato dalla suite e,
// di conseguenza, il sorgente del service worker visto dal browser.
const APP_SHELL_REVISION = 'sha256-16af4a0d0cfc1214';
const CACHE_NAME = 'golden-dice-' + APP_SHELL_REVISION;
const APP_PAGE = './golden-dice.html';
const APP_SHELL = [
  './',
  './index.html',
  APP_PAGE,
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fonts/medievalsharp-latin.woff2',
  './fonts/cinzel-latin.woff2'
];
const APP_SHELL_URLS = new Set(
  APP_SHELL.map(path => new URL(path, self.location.href).href)
);

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL))
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith('golden-dice-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    const appPageUrl = new URL(APP_PAGE, self.location.href);
    event.respondWith(
      fetch(event.request)
        .then(response => {
          // Una 404 o una pagina diversa non deve mai sostituire l'app shell.
          const responseUrl = response.url ? new URL(response.url) : requestUrl;
          if (!response.ok ||
              requestUrl.pathname !== appPageUrl.pathname ||
              responseUrl.origin !== appPageUrl.origin ||
              responseUrl.pathname !== appPageUrl.pathname) {
            return response;
          }
          const copy = response.clone();
          return caches.open(CACHE_NAME)
            .then(cache => cache.put(APP_PAGE, copy))
            // Un errore dello storage non deve trasformare una risposta di
            // rete valida in un fallback offline.
            .then(() => response, () => response);
        })
        .catch(() => caches.open(CACHE_NAME).then(cache =>
          cache.match(event.request)
            .then(cached => cached || cache.match(APP_PAGE))
        ))
    );
    return;
  }

  // Non intercettare endpoint o risorse future estranee alla shell statica.
  // In particolare, risposte dinamiche o personali non devono mai finire
  // accidentalmente nella cache offline dell'app.
  if (!APP_SHELL_URLS.has(requestUrl.href)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(cache =>
      cache.match(event.request).then(cached => {
        if (cached) return cached;
        return fetch(event.request).then(response => {
          if (!response.ok) return response;
          const copy = response.clone();
          return cache.put(event.request, copy)
            .then(() => response, () => response);
        });
      })
    )
      // Offline con un asset della shell non in cache: respondWith deve
      // risolversi con un 504 esplicito, non rigettare (errore di rete opaco).
      .catch(() => new Response('Offline: asset not cached', {
        status: 504,
        statusText: 'Offline'
      }))
  );
});
