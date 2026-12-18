// assets.js —— 图片素材预加载（全部本地，失败时自动降级为程序绘制，不阻塞游戏）
window.DL = window.DL || {};

DL.Assets = {
  img: {},
  ready: false,

  LIST: {
    terrain: 'assets/terrain.jpg',
    keyart: 'assets/keyart.jpg',
    ash: 'assets/portrait_ash.jpg',
    lin: 'assets/portrait_lin.jpg',
    mo: 'assets/portrait_mo.jpg',
    brute: 'assets/creature_brute.jpg'
  },

  // 等所有图片加载完成（失败也算完成）
  load: function (done) {
    var self = this;
    var keys = Object.keys(this.LIST);
    var left = keys.length;
    if (left === 0) { this.ready = true; done(); return; }
    keys.forEach(function (k) {
      var im = new Image();
      im.onload = im.onerror = function () {
        if (im.naturalWidth > 0) self.img[k] = im;
        left--;
        if (left === 0) { self.ready = true; done(); }
      };
      im.src = self.LIST[k];
    });
  }
};
