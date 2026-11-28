// Service worker : garde l'interface en cache pour qu'elle s'ouvre instantanément (même hors ligne).
// Les données (GitHub) ne sont jamais mises en cache : elles sont toujours lues en direct.
const VERSION = 'studio-v3';
const FICHIERS = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/github.js', 'js/dom.js', 'js/editeur.js',
  'icones/icone.svg', 'icones/icone-192.png', 'icones/icone-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (pour avoir toujours la dernière version de l'app), cache en secours
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, {cache: 'no-cache'}).then((r) => {
      if (r.ok) { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); }
      return r;
    }).catch(() => caches.match(e.request).then((r) => r ?? caches.match('index.html'))),
  );
});
