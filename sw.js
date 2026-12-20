/* الهُدى — المنصة الإسلامية الشاملة - offline shell.

   Pages: always revalidated with the server, so a deploy shows up on the next
   load; the cached copy is only used when the network is gone.
   Static files: cache first, refreshed in the background.
   Data and API requests are never cached and never answered from the cache, so a
   signed-in user can never be shown an old answer. */
const CACHE = 'huda-shell-v2';
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png"
];
const STATIC = /\.(?:css|js|txt|png|jpe?g|svg|webp|ico|woff2?|ttf)$/i;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(new Request(u, { cache: 'reload' })); }));
  }).catch(function () {}).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // accounts, sessions and any data call: straight to the network, never cached
  var accept = req.headers.get('accept') || '';
  if (url.pathname.indexOf('/api/') >= 0 || url.pathname.indexOf('/functions/') >= 0 ||
      accept.indexOf('application/json') >= 0) return;

  if (req.mode === 'navigate') {
    e.respondWith(fetch(new Request(req, { cache: 'no-cache' })).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) {
        return hit || caches.match('./') || caches.match('./index.html');
      });
    }));
    return;
  }

  if (!STATIC.test(url.pathname)) return;

  e.respondWith(caches.match(req).then(function (hit) {
    var net = fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
