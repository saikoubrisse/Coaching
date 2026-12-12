// Réseau d'abord ; la page est gardée en cache pour s'ouvrir sans réseau.
const C = 'coaching-v2';
self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const page = e.request.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('.html');
  e.respondWith(fetch(e.request, page ? { cache: 'no-cache' } : undefined).then(r => { if (r.ok && (u.pathname.endsWith('/') || u.pathname.endsWith('.html'))) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('./'))));
});
