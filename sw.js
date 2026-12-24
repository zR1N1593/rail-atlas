// ゲーム本体を端末に保存して、ネットがなくても起動できるようにする。地図・標高・建物など、外のデータは保存しない。
// 版ごとに全ファイルをまとめて保存するので、古いファイルと新しいファイルは混ざらない。版とファイルの一覧(files.js)は公開時に build.sh が作る。
importScripts('files.js');
const NAME = 'rail-atlas-' + self.RA_VERSION;
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(self.RA_FILES.map((f) => new Request(f, { cache: 'no-cache' }))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('rail-atlas-') && k !== NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); }); // 新しい版への切り替えは、遊んでいる人が押したときだけ
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  const home = e.request.mode === 'navigate' && /\/(index\.html)?$/.test(u.pathname);
  e.respondWith(caches.open(NAME).then((c) => c.match(home ? 'index.html' : e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
