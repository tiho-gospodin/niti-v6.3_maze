/* Service worker «Нить». CACHE_VERSION меняет tools/bump-version.js.
   Важно: SW кэширует ТОЛЬКО файлы приложения. localStorage с записями пользователя он не трогает,
   поэтому обновление никогда не стирает прогресс. */
const CACHE_VERSION = '6.3.3';
const CACHE = 'nit-' + CACHE_VERSION;
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('nit-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Всегда свежее: версия, конфиг, API — только сеть
  if (url.origin === location.origin && (/\/(version|config)\.json$/.test(url.pathname) || url.pathname.includes('/api/'))) {
    e.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }

  // Страница: сначала сеть (чтобы новая версия приходила сразу), офлайн — из кэша
  if (req.mode === 'navigate' || (url.origin === location.origin && /(\/|index\.html)$/.test(url.pathname))) {
    e.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('index.html', copy)); return res; })
        .catch(() => caches.match('index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // Остальное (шрифты, tailwind, иконки): из кэша, параллельно обновляем
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
