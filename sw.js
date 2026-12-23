// sw.js —— PWA 离线缓存（添加到主屏幕后全屏、断网也能玩）
// v10.3 更新策略（修「打开没变化」）：
// 旧版 cache-first 先给旧版、后台才更新，必须开两次才见新版。
// 新版：代码类（html/js/css/manifest）network-first，有网必拿最新，
// 断网才回退缓存；图片 cache-first。安装时 cache:'reload' 绕 HTTP 缓存预缓存；
// 激活后把已打开的旧页面导航到带版本号的 URL，强制换新版（每版只跳一次）。
var VERSION = '30.5';
var CACHE = 'dalingzhu-v16-3';
var ASSETS = [
  './', './index.html', './manifest.webmanifest', './css/style.css',
  './js/config.js', './js/paper.js', './js/assets.js', './js/audio.js', './js/fuel.js', './js/upgrade.js', './js/characters.js',
  './js/map.js', './js/build3d.js', './js/base.js', './js/combat.js', './js/monster-sprites.js','./js/hero-sprite.js','./js/npc-sprites.js','./js/world-sprites.js','./js/event-art.js','./js/monsters.js','./js/v30-sprites.js','./js/v30.js', './js/ui.js', './js/camp3d.js', './js/main.js'
  // v13 预缓存瘦身：bgm(1.6MB)/three/postfx/头像不预缓存，首次用到时运行时缓存
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(ASSETS.map(function (u) {
      return fetch(new Request(u, { cache: 'reload' })).then(function (res) {
        if (res && res.ok) return c.put(u, res);
      }).catch(function () {});
    }));
  })); // v13 不 skipWaiting：游戏中不切换 SW，下次打开生效
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
  // v13 不强制 navigate：不打断正在进行的游戏
});
function isCode(url) {
  return /\.(?:html|js|css|webmanifest)$/.test(url.pathname) || /\/$/.test(url.pathname);
}
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (isCode(url) || e.request.mode === 'navigate') {
    e.respondWith(
      fetch(new Request(e.request, { cache: 'no-store' })).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match(e.request, { ignoreSearch: true });
      })
    );
  } else {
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
  }
});
