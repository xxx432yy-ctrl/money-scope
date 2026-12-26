// Money Scope: オフラインで動かすためのキャッシュ。記録データはここを通らない。
const CACHE = 'moneyscope-v1.19.1';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'app.css', 'app.js', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
self.addEventListener('install', e => {
  // 新しいバージョンは待たずにすぐ使う（開いたままの画面があっても入れかわる）
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('moneyscope-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.endsWith('/market.json')) return; // 相場データは毎回ネットから
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
