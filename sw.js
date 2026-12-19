// sw.js —— PWA 离线缓存（添加到主屏幕后全屏、断网也能玩）
var CACHE = 'dalingzhu-v5-0';
var ASSETS = [
  './', './index.html', './manifest.webmanifest', './css/style.css',
  './js/config.js', './js/assets.js', './js/bgm.js', './js/audio.js', './js/characters.js',
  './js/map.js', './js/base.js', './js/combat.js', './js/ui.js',
  './js/vendor/three.min.js', './js/camp3d.js', './js/main.js',
  './assets/portrait_ash.jpg', './assets/portrait_lin.jpg', './assets/portrait_mo.jpg',
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(e.request).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
