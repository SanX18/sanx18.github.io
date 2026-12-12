/* Mi Binder: funciona sin conexión y guarda las imágenes de cartas ya vistas */
const SHELL = 'shell-v6';
const IMGS = 'imgs-v2';
const FILES = ['./', 'index.html', 'app.js?v=6', 'manifest.json', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== IMGS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  /* imágenes de cartas y logos: primero la caché */
  if (u.hostname === 'assets.tcgdex.net' || u.hostname === 'limitlesstcg.nyc3.cdn.digitaloceanspaces.com' || u.hostname === 'images.pokemontcg.io') {
    e.respondWith(caches.open(IMGS).then(async c => {
      const hit = await c.match(e.request.url);
      if (hit) return hit;
      try {
        const r = await fetch(e.request.url, { mode: 'cors' });
        if (r.ok) c.put(e.request.url, r.clone());
        return r;
      } catch { return fetch(e.request); }
    }));
    return;
  }
  /* la app: primero la red (para recibir actualizaciones), si no hay, la caché */
  if (u.origin === location.origin) {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(SHELL).then(c => c.put(e.request, cp)); }
      return r;
    }).catch(() => caches.match(e.request).then(m => m || caches.match('index.html'))));
  }
});
