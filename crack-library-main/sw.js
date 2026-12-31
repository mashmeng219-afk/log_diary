/* 크랙 라이브러리 — 최신 버전 즉시 반영 & 로컬 오프라인 지원 Service Worker (v16) */
const CACHE_NAME = 'crack-library-shell-v19';
const ASSETS = [
  './',
  './index.html',
  './mac.css?v=20261230-19',
  './app.css?v=20261230-19',
  './app.js?v=20261230-19',
  './manifest.webmanifest?v=20261230-19',
  './icons/icon.svg?v=20261230-19',
  './icons/icon-192.png?v=20261230-19',
  './icons/icon-512.png',
  './lib/parser.js?v=20261230-19',
  './lib/storage.js?v=20261230-19',
  './lib/stickers.js?v=20261230-19',
  './lib/standalone.js?v=20261230-19',
  './lib/qr-sync.js?v=20261230-19',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await Promise.all(ASSETS.map(url =>
        fetch(url, { cache: 'no-cache' }).then(r => r.ok ? cache.put(url, r) : null).catch(() => null)
      ));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(async () => {
        const exact = await caches.match(e.request, { ignoreSearch: false });
        if (exact) return exact;
        const loose = await caches.match(e.request, { ignoreSearch: true });
        if (loose) return loose;
        if (e.request.mode === 'navigate') {
          return (await caches.match('./index.html', { ignoreSearch: true })) || caches.match('./', { ignoreSearch: true });
        }
        return undefined;
      })
  );
});
