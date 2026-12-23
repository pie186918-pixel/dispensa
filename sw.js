// Rende l'app installabile e la fa aprire anche con poca rete.
const CACHE = 'dispensa-v3';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'vendor/supabase.js', 'vendor/gabarito.woff2', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  // Su GitHub Pages i tuoi siti condividono le cache: tocca solo quelle di Dispensa.
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dispensa-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Prima la rete (così gli aggiornamenti si vedono subito), poi la copia salvata.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => { if (res.ok) { const copia = res.clone(); caches.open(CACHE).then(c => c.put(req, copia)).catch(() => {}); } return res; })
      .catch(() => caches.open(CACHE).then(c => c.match(req).then(r => r || c.match('./'))))
  );
});
