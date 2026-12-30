// Keeps this page's files on the phone so the app opens with no network.
// Newest from the network first; the kept copy only when there is none, or it takes over 4 seconds.
const NAME = 'word-practice-6';
const FILES = ['./', 'app.js', 'store.js', 'words.json', 'listening.json', 'audio/index.json', 'manifest.json', 'fonts/gabarito-500.woff2', 'fonts/gabarito-800.woff2', 'icon-192.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(n => n.startsWith('word-practice-') && n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope) || /\/(voices\.(html|js)|icons\.html|icons\/.*)$/.test(url.pathname)) return;
  if (url.pathname.endsWith('.mp3')) { // a recording never changes under the same address: kept once the page fetched it for a round
    if (e.request.headers.get('range')) return; // the player asking by itself: straight from the network, it wants pieces
    e.respondWith(caches.open('word-voice').then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.status === 200) e.waitUntil(c.put(e.request, r.clone())); return r; })));
    return;
  }
  e.respondWith((async () => {
    const kept = await caches.open(NAME), key = e.request.mode === 'navigate' ? './' : e.request;
    const fresh = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) e.waitUntil(kept.put(key, r.clone())); return r; });
    const copy = await kept.match(key, { ignoreSearch: true });
    if (!copy) return fresh;
    fresh.catch(() => {});
    return Promise.race([fresh.catch(() => copy), new Promise(r => setTimeout(() => r(copy), 4000))]);
  })());
});
