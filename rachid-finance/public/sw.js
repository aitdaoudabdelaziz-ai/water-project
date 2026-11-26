// RACHID FINANCE – Service worker (app shell cache; data always from the server)
const CACHE = 'rf-shell-v1';
const SHELL = ['/', '/index.html', '/css/app.css', '/js/app.js', '/js/core.js', '/js/i18n.js', '/js/components.js', '/js/pages.js', '/js/pages2.js',
  '/vendor/chart.umd.min.js', '/icons/icon.svg', '/icons/icon-192.png', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return; // financial data: never cached
  // network first, cache fallback (always fresh code when online, works offline for the shell)
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && (SHELL.includes(u.pathname) || u.pathname.startsWith('/vendor/') || u.pathname.startsWith('/icons/'))) {
      const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return r;
  }).catch(() => caches.match(e.request).then((m) => m || caches.match('/index.html'))));
});
