/* v24.0 纸片立牌视觉层（饥荒/幸福谷式 cutout standee）
   统一语言：粗黑手绘描边（线宽抖动）+ 平面色块 + 干墨排线 + 接触影椭圆
   + 轻微纸片摇摆 + 纸纹颗粒/强暗角 overlay。只管绘制，不碰玩法/存档。 */
window.DL = window.DL || {};
DL.Paper = {
  INK: '#17110b',
  WARM: 'rgba(255,196,120,0.75)',
  /* 纸片 idle 摇摆角（弧度，幅度小；seed 错相避免齐刷刷） */
  sway: function (t, seed, amp) {
    return Math.sin((t || 0) * 1.7 + (seed || 0) * 2.39) * (amp == null ? 0.022 : amp)
         + Math.sin((t || 0) * 3.1 + (seed || 0) * 5.1) * (amp == null ? 0.022 : amp) * 0.35;
  },
  /* 绕锚点 (x,y) 旋转——立牌脚底不动、顶端轻晃 */
  rotateAround: function (ctx, x, y, ang) {
    ctx.translate(x, y); ctx.rotate(ang); ctx.translate(-x, -y);
  },
  /* 接触影：立牌插进地面的椭圆 + 一道手绘地线 */
  contact: function (ctx, x, y, rx, alpha) {
    ctx.fillStyle = 'rgba(12,8,5,' + (alpha == null ? 0.42 : alpha) + ')';
    ctx.beginPath(); ctx.ellipse(x + rx * 0.12, y, rx, rx * 0.30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(23,17,11,0.55)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - rx * 0.95, y + rx * 0.16);
    ctx.quadraticCurveTo(x, y + rx * 0.34, x + rx * 0.95, y + rx * 0.10);
    ctx.stroke(); ctx.lineCap = 'butt';
  },
  ink: function (ctx, w) {
    ctx.strokeStyle = this.INK; ctx.lineWidth = w || 3;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  },
  /* 干墨排线簇：斜短线组，饥荒式阴影 */
  hatch: function (ctx, x, y, w, h, n, col, lw) {
    ctx.strokeStyle = col || 'rgba(23,17,11,0.6)'; ctx.lineWidth = lw || 2; ctx.lineCap = 'round';
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var t = n === 1 ? 0.5 : i / (n - 1);
      var j = Math.sin(i * 12.9898) * 1.6; // 确定性抖动
      ctx.moveTo(x + t * w + j, y + Math.abs(j) * 0.4);
      ctx.lineTo(x + t * w - h * 0.42 + j, y + h);
    }
    ctx.stroke(); ctx.lineCap = 'butt';
  },
  /* 饥荒式旋涡草纹：螺旋弧 + 中心点 */
  swirl: function (ctx, x, y, r, seed, col, lw) {
    ctx.strokeStyle = col || 'rgba(23,17,11,0.5)'; ctx.lineWidth = lw || 2.2; ctx.lineCap = 'round';
    var a0 = (seed || 0) * 1.7;
    ctx.beginPath();
    for (var i = 0; i <= 26; i++) {
      var t = i / 26, a = a0 + t * Math.PI * 1.65, rr = r * (0.34 + t * 0.66); // v24.1 开放纸纹弧，不闭合成圈/脸
      var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.46;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke(); ctx.lineCap = 'butt';
  },
  /* 手绘抖动色块路径（边缘不规则，像剪纸/干笔触） */
  blob: function (ctx, x, y, rx, ry, seed) {
    var n = 9, i, a, j;
    ctx.beginPath();
    for (i = 0; i <= n; i++) {
      a = i / n * Math.PI * 2;
      j = 1 + Math.sin((seed || 0) * 7.3 + i * 2.7) * 0.16;
      var px = x + Math.cos(a) * rx * j, py = y + Math.sin(a) * ry * j;
      if (i === 0) ctx.moveTo(px, py);
      else {
        var pa = (i - 0.5) / n * Math.PI * 2;
        ctx.quadraticCurveTo(x + Math.cos(pa) * rx * 1.06, y + Math.sin(pa) * ry * 1.06, px, py);
      }
    }
    ctx.closePath();
  },
  /* 手绘纸片火焰：平面色层 + 粗描边，红/橙/金/奶白（无蓝无绿） */
  flame: function (ctx, x, y, w, h, t, seed) {
    var sway = Math.sin((t || 0) * 7.3 + (seed || 0)) * w * 0.16
             + Math.sin((t || 0) * 13.1 + (seed || 0) * 2) * w * 0.06;
    var layers = [
      [1.0, '#c93a1e'], [0.76, '#e86a24'], [0.54, '#f6a83c'], [0.32, '#ffe3a1']
    ];
    for (var i = 0; i < layers.length; i++) {
      var s = layers[i][0], ww = w * s, hh = h * (0.55 + s * 0.45);
      var tipX = x + sway * s + (i % 2 ? w * 0.05 : -w * 0.04);
      ctx.fillStyle = layers[i][1];
      ctx.beginPath();
      ctx.moveTo(x - ww, y);
      ctx.quadraticCurveTo(x - ww * 1.02, y - hh * 0.42, x - ww * 0.34 + sway * 0.4, y - hh * 0.68);
      ctx.quadraticCurveTo(x - ww * 0.12 + sway * 0.6, y - hh * 0.86, tipX, y - hh);
      ctx.quadraticCurveTo(x + ww * 0.30 + sway * 0.5, y - hh * 0.74, x + ww * 0.72, y - hh * 0.5);
      ctx.quadraticCurveTo(x + ww * 1.0, y - hh * 0.28, x + ww, y);
      ctx.quadraticCurveTo(x, y + w * 0.22, x - ww, y);
      ctx.closePath(); ctx.fill();
      if (i === 0) { this.ink(ctx, Math.max(2, w * 0.14)); ctx.stroke(); }
    }
  },
  /* 纸纹颗粒 tile（预烘焙一次，overlay 平铺） */
  _grain: null,
  grainTile: function () {
    if (this._grain) return this._grain;
    if (typeof document === 'undefined' || !document.createElement) return null;
    var cv = document.createElement('canvas'); cv.width = cv.height = 256;
    var x = cv.getContext('2d'); if (!x) return null;
    var seed = 20261223;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    for (var i = 0; i < 5200; i++) {
      x.fillStyle = rnd() < 0.5 ? 'rgba(255,244,214,0.16)' : 'rgba(10,8,6,0.16)';
      x.fillRect(rnd() * 256, rnd() * 256, 1.4, 1.4);
    }
    x.strokeStyle = 'rgba(60,44,26,0.10)'; x.lineWidth = 1;
    for (i = 0; i < 90; i++) { // 纸纤维短线
      var fx = rnd() * 256, fy = rnd() * 256, fa = rnd() * Math.PI;
      x.beginPath(); x.moveTo(fx, fy);
      x.lineTo(fx + Math.cos(fa) * (5 + rnd() * 9), fy + Math.sin(fa) * (5 + rnd() * 9)); x.stroke();
    }
    this._grain = cv; return cv;
  },
  /* v30.6 自然步态：单帧精灵的程序化走路。相位按实际移动距离推进（脚步与
     地面速度锁定、不滑步），起停振幅缓入缓出；身体上下起伏+左右摆动+前倾+
     挤压拉伸，下半身左右腿交错切片、上半身反向摆，衣摆波浪传导。
     entity 上挂 _gait 状态（不进存档，序列化时忽略下划线字段的约定外：
     调用方传的都是运行时对象，存档只挑字段）。opts:{moving,seed,gather} */
  walkSprite: function (ctx, img, x, feetY, h, flip, t, entity, opts) {
    opts = opts || {};
    var w = h * (img.naturalWidth || img.width) / (img.naturalHeight || img.height);
    var g = entity && entity._gait;
    if (!g) { g = { px: x, py: feetY, phase: (opts.seed || 0) * 1.7, amp: 0, lt: t || 0 }; if (entity) entity._gait = g; }
    var dx = x - g.px, dy = feetY - g.py, dist = Math.hypot(dx, dy);
    var dt = Math.max(0, Math.min(0.1, (t || 0) - g.lt)); g.lt = t || 0;
    if (dist > 90) dist = 0; // 传送/切图不甩步
    g.px = x; g.py = feetY;
    var stride = Math.max(30, h * 0.62); // 一个完整步态周期走过的地面距离
    g.phase += dist / stride * Math.PI * 2;
    var target = (opts.moving || dist > 0.35) ? 1 : 0;
    g.amp += (target - g.amp) * Math.min(1, dt * 7 + (dist > 0.35 ? 0.25 : 0));
    if (g.amp < 0.003) g.amp = target ? g.amp : 0;
    var amp = g.amp, ph = g.phase;
    var step = Math.sin(ph), lift = Math.abs(Math.cos(ph));
    var bob = amp * h * 0.058 * lift + (1 - amp) * Math.sin((t || 0) * 2 + (opts.seed || 0)) * 0.6;
    var roll = amp * 0.072 * step + this.sway(t || 0, opts.seed || 1, 0.014 * (1 - amp) + 0.004);
    var sy = 1 + amp * 0.028 * Math.sin(ph * 2 + 0.6) + (1 - amp) * 0.008 * Math.sin((t || 0) * 2.1 + (opts.seed || 0));
    var sx = 1 - amp * 0.02 * Math.sin(ph * 2 + 0.6);
    ctx.save();
    ctx.translate(x, feetY - bob);
    if (DL.Iso && opts.upright !== false) DL.Iso.upright(ctx);
    ctx.rotate(roll);
    ctx.scale((flip || 1) * sx, sy);
    ctx.rotate(amp * 0.085); // 朝行进方向前倾（已翻转坐标系内恒为向前）
    // v30.8 攻击本体动作：挥砍转身劈/穿刺前冲/飞剑掐诀前指/魔法抬升施法
    var atkT = opts.atkT != null ? opts.atkT : (entity && entity.atkAnimT) || 0;
    var atkKind = opts.atkKind || (entity && entity.atkKind) || '';
    if (atkT > 0) {
      var ap = Math.max(0, Math.min(1, 1 - atkT / 0.32)), sw2 = Math.sin(ap * Math.PI);
      if (atkKind === 'slash') { ctx.translate(sw2 * h * 0.10, -sw2 * 2); ctx.rotate(-0.22 + ap * 0.44); }
      else if (atkKind === 'thrust') { ctx.translate(Math.sin(Math.min(1, ap * 1.4) * Math.PI) * h * 0.16, 0); ctx.rotate(0.10 * sw2); }
      else if (atkKind === 'sword') { ctx.translate(-sw2 * h * 0.04 + ap * h * 0.07, -sw2 * 3); ctx.rotate(-0.12 + ap * 0.24); }
      else if (atkKind === 'magic' || atkKind === 'frost') { ctx.translate(0, -sw2 * h * 0.07); ctx.scale(1 + sw2 * 0.05, 1 + sw2 * 0.07); ctx.rotate(Math.sin(ap * Math.PI * 2) * 0.05); }
    }
    if (opts.gather) ctx.rotate(Math.sin((t || 0) * 9) * 0.07);
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (amp < 0.02) { ctx.drawImage(img, -w / 2, -h, w, h); ctx.restore(); return; }
    // 上半身（0~62%）：横向切片波浪，头肩与髋反向摆
    var splitV = 0.70, strips = 10, i, v0, v1;
    for (i = 0; i < strips; i++) {
      v0 = splitV * i / strips; v1 = splitV * (i + 1) / strips;
      var offU = -amp * h * 0.052 * step * (1 - v0 / splitV) + amp * h * 0.008 * Math.sin(ph - v0 * 4) * (1 - v0 / splitV);
      ctx.drawImage(img, 0, ih * v0, iw, ih * (v1 - v0) + 1,
        -w / 2 + offU, -h + h * v0, w, h * (v1 - v0) + 1);
    }
    // 下半身：左右腿交错——前摆腿抬起前伸、后蹬腿压低后送
    var legH = h * (1 - splitV), swing = amp * h * 0.115 * step;
    var liftL = amp * h * 0.062 * Math.max(0, Math.sin(ph + 0.5));
    var liftR = amp * h * 0.062 * Math.max(0, Math.sin(ph + Math.PI + 0.5));
    ctx.save(); ctx.beginPath(); ctx.rect(-w * 0.16, -legH, w * 0.32, legH); ctx.clip();
    ctx.drawImage(img, 0, ih * splitV, iw, ih * (1 - splitV), -w / 2, -legH, w, legH);
    ctx.restore(); // 只补中间窄条，长袍分腿不透空、无幽灵边
    // 左腿（画面左半）
    ctx.drawImage(img, 0, ih * splitV, iw / 2, ih * (1 - splitV),
      -w / 2 + swing, -legH - liftL, w / 2, legH);
    // 右腿
    ctx.drawImage(img, iw / 2, ih * splitV, iw / 2, ih * (1 - splitV),
      -swing, -legH - liftR, w / 2, legH);
    ctx.restore();
  },
  /* 屏幕空间 overlay：轻去饱和暖罩 + 纸纹颗粒 + 强暗角。不挡操作（纯绘制）。 */
  overlay: function (ctx, w, h, nb) {
    nb = nb || 0;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // 去饱和纸面罩：白天灰黄、夜里深蓝黑
    ctx.fillStyle = nb > 0.5 ? 'rgba(16,20,38,0.16)' : 'rgba(122,104,66,0.10)';
    ctx.fillRect(0, 0, w, h);
    var tile = this.grainTile();
    if (tile && ctx.createPattern) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = ctx.createPattern(tile, 'repeat');
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    // 强暗角 vignette（饥荒式四角压暗）
    var vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.72);
    vg.addColorStop(0, 'rgba(6,5,10,0)');
    vg.addColorStop(0.62, 'rgba(6,5,10,' + (0.16 + nb * 0.14) + ')');
    vg.addColorStop(1, 'rgba(3,3,8,' + (0.52 + nb * 0.24) + ')');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
};
