/* ==========================================================================
 * v10.3 · 风格化等距建筑重制（2D 主视角）
 * --------------------------------------------------------------------------
 * 把原来「扁平矢量贴片 / AI sprite」的建筑换成真正的立体几何：
 *   · 等距斜投影（isometric），每个建筑由若干凸多面体的面组成
 *   · 面法线 × 固定方向光 → 顶面/侧面/正面分面明暗（Lambert + 环境光）
 *   · 材质纹理（石砖错缝 / 木纹 / 茅草 / 铁铆 / 垄沟 / 布纹）按面 clip 后绘制
 *   · 落地接触阴影 + 沿光线方向的软投影 + 上缘高光 + 暗描边（体积分离）
 *   · 画家算法按视深排序，多构件互相遮挡正确
 *   · 静态几何烘焙进离屏 canvas 缓存（type|level），每帧只 drawImage 一次；
 *     动态部分（床弩/炮管/旗帜/窗光/火把/火焰/选中圈/血条）单独叠加
 *   => 视觉是 3D 建模，开销接近一张贴图，配合 DL.Perf 稳 50-60 帧
 *
 * 对外：DL.Build3D.enabled(state) / draw(ctx,b,lv,nb,t) -> bool / setEnabled / clearCache / types
 * 关闭开关后 base.draw 自动回退到 v9 的矢量绘制，玩法与旧存档零影响。
 * ========================================================================== */
(function (root) {
  'use strict';
  var DL = root.DL || (root.DL = {});

  // ---- 投影 / 相机 / 光照 ----
  var KX = 0.86, KZ = 0.46, KH = 0.95;         // 等距投影系数（x/z 水平，y 为高度）
  var VIEW = [0.59, 0.57, 0.59];               // 物体 → 相机方向（等距视线 (1,~1,1)）
  var LIGHT = [0.48, 0.76, -0.44];             // 物体 → 光源方向（左上前方）
  var SS = 3;                                  // 离屏超采样倍率（配合主画布 DPR）
  var PAD = 16;                                // 缓存画布留白（世界单位）

  function proj(p) { return [(p[0] - p[2]) * KX, (p[0] + p[2]) * KZ - p[1] * KH]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function norm(a) { var l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  // ---- 材质 ----
  var MAT = {
    stone:  { c: '#8797a8', t: 'brick' },
    stoneD: { c: '#4c5d70', t: 'brick' },
    stoneL: { c: '#b2c2cf', t: 'brick' },
    wood:   { c: '#a87343', t: 'wood' },
    woodD:  { c: '#563522', t: 'wood' },
    woodL:  { c: '#d49a59', t: 'wood' },
    thatch: { c: '#d2a653', t: 'thatch' },
    thatchD:{ c: '#936b36', t: 'thatch' },
    cloth:  { c: '#d6c49d', t: 'cloth' },
    iron:   { c: '#9baebb', t: 'iron' },
    ironD:  { c: '#354553', t: 'iron' },
    dirt:   { c: '#80613b', t: 'dirt' },
    dirtD:  { c: '#49351f', t: 'dirt' },
    leaf:   { c: '#83b95d', t: 'leaf' },
    shell:  { c: '#45685f', t: 'shell' },
    red:    { c: '#bd5142', t: 'cloth' },
    ice:    { c: '#9de1f2', t: 'ice' },
    gold:   { c: '#f2c66d', t: null },
    ember:  { c: '#ed8845', t: null }
  };
  function parseHex(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  function shade(hex, mul, tint) {
    var c = parseHex(hex), i;
    for (i = 0; i < 3; i++) {
      c[i] = Math.max(0, Math.min(255, Math.round(c[i] * mul + (tint ? tint[i] : 0))));
    }
    return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
  }

  // ---- 几何收集器：所有基元只生成朝向相机的可见面 ----
  function Geo() { this.f = []; }
  Geo.prototype.face = function (p, m, t, lum) {
    this.f.push({ p: p, m: m || 'stone', t: t, lum: lum || 1 });
    return this;
  };
  // 轴对齐长方体：cx/cy/cz 为底面中心，w/d 为平面尺寸，h 为高
  Geo.prototype.box = function (cx, cy, cz, w, d, h, m, t) {
    var x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y0 = cy, y1 = cy + h;
    // 顶面 (+y)
    this.face([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], m, t);
    // +x 面
    this.face([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], m, t);
    // +z 面
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], m, t);
    return this;
  };
  // 棱柱/棱台（n 边），rTop 可小于 rBot 形成收分
  Geo.prototype.cyl = function (cx, cy, cz, rBot, rTop, h, n, m, t) {
    n = n || 10;
    var top = [], i, a;
    for (i = 0; i < n; i++) {
      a = i / n * Math.PI * 2;
      top.push([cx + Math.cos(a) * rTop, cy + h, cz + Math.sin(a) * rTop]);
    }
    this.face(top.slice().reverse(), m, t);   // 顶面法线 +y（reverse 保证朝上）
    for (i = 0; i < n; i++) {
      var j = (i + 1) % n;
      a = (i + 0.5) / n * Math.PI * 2;
      if (Math.cos(a) + Math.sin(a) < -0.12) continue;   // 背面剔除
      var a0 = i / n * Math.PI * 2, a1 = j / n * Math.PI * 2;
      var p0 = [cx + Math.cos(a0) * rBot, cy, cz + Math.sin(a0) * rBot];
      var p1 = [cx + Math.cos(a1) * rBot, cy, cz + Math.sin(a1) * rBot];
      var p2 = [cx + Math.cos(a1) * rTop, cy + h, cz + Math.sin(a1) * rTop];
      var p3 = [cx + Math.cos(a0) * rTop, cy + h, cz + Math.sin(a0) * rTop];
      this.face([p0, p1, p2, p3], m, t);
    }
    return this;
  };
  // 四棱锥（尖顶 / 地刺 / 菇苗）
  Geo.prototype.pyr = function (cx, cy, cz, w, d, h, m, t) {
    var x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    var T = [cx, cy + h, cz];
    this.face([[x0, cy, z1], [x1, cy, z1], T], m, t);   // +z 坡
    this.face([[x1, cy, z1], [x1, cy, z0], T], m, t);   // +x 坡
    return this;
  };
  // 双坡屋顶：脊沿 x 方向，坡朝 ±z
  Geo.prototype.roof = function (cx, cy, cz, w, d, h, m, t) {
    var x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    var R0 = [x0, cy + h, cz], R1 = [x1, cy + h, cz];
    this.face([[x0, cy, z1], R0, R1, [x1, cy, z1]], m, t);      // +z 坡
    this.face([[x1, cy, z0], [x1, cy, z1], R1], m, t);          // +x 山墙
    return this;
  };

  // ---- 建筑几何（严格对应 v9 设定集建造栏）----
  function geometry(type, lv) {
    var g = new Geo(), i, k;
    lv = lv || 1;
    switch (type) {
      case 'tower': {                       // 箭塔：开放式高台 + 自动床弩（绝不做成房子）
        var burst = lv >= 4, th = burst ? 34 : 27, deckY = 6 + th;
        g.box(0, 0, 0, 37, 33, 3.4, 'stoneD', 'brick');
        g.box(0, 3.4, 0, 31, 27, 3.2, 'stone', 'brick');
        // 四根外张支柱，抬高射击平台，留出通透空间
        [[-12, -10], [12, -10], [-12, 10], [12, 10]].forEach(function (q) {
          g.box(q[0], 6.6, q[1], 4.2, 4.2, th, 'woodD', 'wood');
          g.box(q[0], deckY - 5, q[1], 5.2, 5.2, 2.1, 'woodL', 'wood');
        });
        g.box(0, deckY, 0, 38, 34, 3.2, 'woodL', 'wood');
        g.box(0, deckY + 3.2, 0, 39, 35, 1.2, 'ironD', 'iron');
        // 低矮开放护栏与垛口，不遮挡顶部武器
        for (i = 0; i < 4; i++) {
          var ra = i * Math.PI / 2;
          var rx = Math.sin(ra) * 15, rz = Math.cos(ra) * 13;
          g.box(rx, deckY + 4.4, rz, i % 2 ? 4 : 27, 1.8, 1.8, 'woodD', 'wood');
          for (k = -1; k <= 1; k++) g.box(rx + (i % 2 ? 0 : k * 8), deckY + 5.2, rz + (i % 2 ? k * 8 : 0), 2.2, 2.2, 3.4, 'woodL', 'wood');
        }
        // 床弩座、粗壮弩身、横向弩臂和箭槽，作为最高对比焦点
        g.box(0, deckY + 4.5, 0, 13, 12, 3.4, 'ironD', 'iron');
        g.box(0, deckY + 6.2, 3, 5.2, 19, 4.2, 'woodD', 'wood');
        g.box(0, deckY + 7.4, 12, 4.2, 5.2, 3.2, 'iron', 'iron');
        g.box(0, deckY + 6.8, 5, 28, 4.2, 4.2, 'woodL', 'wood');
        g.box(0, deckY + 7.2, 7.4, 24, 1.4, 1.4, 'iron', 'iron');
        g.box(0, deckY + 7.1, -8, 5.2, 5.2, 13, 'ironD', 'iron');
        // 后侧箭匣与识别旗；高等级升级为石质护盾垛台
        g.box(-13, deckY + 4.6, -8, 6, 8, 12, 'woodD', 'wood');
        for (i = 0; i < 4; i++) g.box(-14 + i * 2, deckY + 10, -8, 0.9, 0.9, 13, 'gold', null);
        g.box(15, deckY + 7, -11, 1.2, 1.2, 18, 'ironD', 'iron');
        g.box(18, deckY + 13, -11, 7, 1.2, 7, 'red', 'cloth');
        if (lv >= 2) g.box(0, 6 + th * 0.52, 0, 34, 30, 1.5, 'ironD', 'iron');
        if (burst) {
          g.box(0, deckY + 3.2, 0, 28, 25, 3.2, 'stone', 'brick');
          g.box(0, deckY + 6.4, 0, 23, 20, 2, 'gold', null);
        }
        break;
      }
      case 'wall': {                        // 石砌城墙段（12 段拼环）
        g.box(0, 0, 0, 46, 11, 15, 'stone', 'brick');
        g.box(0, 15, 0, 46, 11, 1.4, 'stoneD', 'brick');
        for (i = 0; i < 5; i++) g.box(-18.4 + i * 9.2, 16.4, 3.4, 6.4, 4.4, 5.6, 'stoneL', 'brick');
        if (lv >= 2) g.box(0, 6.4, 5.6, 46, 1.2, 1.6, 'ironD', 'iron');
        break;
      }
      case 'trap': {                        // 捕兽夹：铁齿环 + 踏板
        g.cyl(0, 0, 0, 14, 13.4, 2.4, 12, 'ironD', 'iron');
        g.cyl(0, 2.4, 0, 7.2, 7.2, 1.4, 10, 'woodD', 'wood');
        for (i = 0; i < 10; i++) {
          k = i / 10 * Math.PI * 2;
          g.pyr(Math.cos(k) * 11, 2.4, Math.sin(k) * 11, 4.4, 4.4, 6.4, 'iron', 'iron');
        }
        break;
      }
      case 'farm': {                        // 农田：四垄畦 + 猴头菇苗
        g.box(0, 0, 0, 36, 30, 2.6, 'dirtD', 'dirt');
        for (i = 0; i < 4; i++) {
          var rz = -11 + i * 7.2;
          g.box(0, 2.6, rz, 32, 4.6, 2.2, i % 2 ? 'dirt' : 'dirtD', 'dirt');
          for (k = 0; k < 5; k++) {
            g.pyr(-13 + k * 6.5 + (i % 2) * 1.6, 4.8, rz, 3.2, 3.2, 3.6, 'leaf', 'leaf');
          }
        }
        g.box(-17.4, 0, 0, 1.6, 30, 4.4, 'woodD', 'wood');
        g.box(17.4, 0, 0, 1.6, 30, 4.4, 'woodD', 'wood');
        break;
      }
      case 'hut': {                         // 居民房：夜里非战斗人员躲入
        var wide = lv >= 2 ? 32 : 27;
        g.box(0, 0, 0, wide + 3, 26, 2.6, 'stoneD', 'brick');
        g.box(0, 2.6, 0, wide, 23, 16.4, 'wood', 'wood');
        g.box(0, 2.6, 11.6, 8.4, 1.4, 11, 'woodD', 'wood');      // 门
        g.box(wide / 2, 8, 4, 1.4, 6, 6, 'woodD', 'wood');        // 窗框（+x 面）
        g.roof(0, 18.6, 0, wide + 7, 30, 12, 'thatch', 'thatch');
        g.box(-7.6, 27, -6, 4.4, 4.4, 7, 'stoneD', 'brick');      // 烟囱
        break;
      }
      case 'spike': {                       // 地刺：三排交错尖刺
        g.box(0, 0, 0, 34, 18, 2.4, 'woodD', 'wood');
        for (i = 0; i < 7; i++) {
          var row = i % 3;
          g.pyr(-14 + i * 4.7, 2.4, -5.4 + row * 5.2, 3.6, 3.6,
            12 + row * 3.4, i % 2 ? 'iron' : 'ironD', 'iron');
        }
        break;
      }
      case 'watch': {                       // 哨塔：四柱高台 + 顶棚 + 旗
        [[-10, -8], [10, -8], [-10, 8], [10, 8]].forEach(function (q) {
          g.box(q[0], 0, q[1], 3.2, 3.2, 26, 'wood', 'wood');
        });
        g.box(0, 26, 0, 30, 26, 3, 'woodL', 'wood');
        g.box(0, 13, 0, 26, 22, 1.4, 'woodD', 'wood');
        g.pyr(0, 29, 0, 36, 32, 11, 'thatch', 'thatch');
        if (lv >= 2) g.box(0, 29, 0, 24, 20, 2.2, 'ironD', 'iron');
        break;
      }
      case 'altar': {                       // 祭塔：三层石台 + 火盆
        g.cyl(0, 0, 0, 17, 15, 5, 12, 'stoneD', 'brick');
        g.cyl(0, 5, 0, 13, 11, 5, 12, 'stone', 'brick');
        g.cyl(0, 10, 0, 9, 8, 5, 12, 'stoneL', 'brick');
        g.cyl(0, 15, 0, 8, 8.6, 3.4, 10, 'ironD', 'iron');
        break;
      }
      case 'cannon': {                      // 玄武炮塔（后期蓝图）
        g.cyl(0, 0, 0, 18, 16, 6, 12, 'stone', 'brick');
        g.cyl(0, 6, 0, 15, 12, 4, 12, 'shell', 'shell');
        g.cyl(0, 10, 0, 11, 7, 3.4, 12, 'shell', 'shell');
        g.cyl(0, 13.4, 0, 6, 3, 2.2, 10, 'shell', 'shell');
        for (i = 0; i < 3; i++) g.cyl(-13 + i * 4.6, 0, 11, 2.6, 2.6, 4.4, 7, 'ironD', 'iron');
        break;
      }
      case 'gen': {                         // 诡火灯塔（旧档兼容）
        g.cyl(0, 0, 0, 12, 9, 20, 10, 'stone', 'brick');
        g.box(0, 20, 0, 15, 15, 11, 'ironD', 'iron');
        g.pyr(0, 31, 0, 21, 21, 9, 'stoneD', 'brick');
        break;
      }
      case 'frost': {                       // 寒霜塔（旧档兼容）
        g.cyl(0, 0, 0, 14, 12, 5, 10, 'stoneD', 'brick');
        [[0, 0, 8, 24], [-8, 3, 6, 16], [8, -3, 6, 18], [-3, 8, 5, 13]].forEach(function (q) {
          g.pyr(q[0], 5, q[1], q[2] * 0.8, q[2] * 0.8, q[3], 'ice', 'ice');
        });
        break;
      }
      case 'medic': {                       // 药棚：四柱布棚 + 斜顶 + 十字旗板（旧档兼容）
        g.box(0, 0, 0, 32, 26, 2.6, 'woodD', 'wood');
        [[-14, -11], [14, -11], [-14, 11], [14, 11]].forEach(function (q) {
          g.box(q[0], 2.6, q[1], 2.4, 2.4, 12.4, 'wood', 'wood');
        });
        g.box(0, 15, 0, 34, 28, 1.4, 'cloth', 'cloth');
        g.roof(0, 16.4, 0, 38, 32, 7, 'cloth', 'cloth');
        g.box(0, 17, 13.4, 12, 1.2, 8.4, 'cloth', 'cloth');
        g.box(-13, 2.6, 9, 5, 5, 4, 'woodD', 'wood');
        break;
      }
      case 'warehouse': {                   // 仓库：大木屋 + 双开门 + 木箱（旧档兼容）
        g.box(0, 0, 0, 36, 28, 3, 'stoneD', 'brick');
        g.box(0, 3, 0, 32, 25, 19, 'wood', 'wood');
        g.box(0, 3, 12.7, 13, 1.4, 12, 'woodD', 'wood');
        g.roof(0, 22, 0, 40, 32, 13, 'thatchD', 'thatch');
        g.box(15, 3, 10, 8, 8, 7, 'woodL', 'wood');
        break;
      }
      default:
        return null;
    }
    // v10.3 cohesive stylized-fantasy language: warm brass identity marks,
    // chunky silhouettes and small high-contrast details; static and baked once.
    switch (type) {
      case 'wall':
        g.box(0, 17.8, 4.2, 9, 1.2, 1.2, 'gold', null);
        break;
      case 'trap':
        g.box(0, 3.9, 0, 3.2, 3.2, 4.8, 'red', null);
        break;
      case 'farm':
        for (i = 0; i < 3; i++) g.pyr(-10 + i * 10, 6.8, 13, 5.5, 5.5, 5.2, 'leaf', 'leaf');
        break;
      case 'hut':
        g.box(0, 7, 13.2, 3, 1.2, 13, 'gold', null);
        g.box(-1.5, 12, 13.8, 3, 1, 2, 'gold', null);
        break;
      case 'spike':
        g.box(0, 2.5, 9.4, 34, 1.4, 1.2, 'gold', null);
        break;
      case 'watch':
        g.box(0, 31, -10, 2, 2, 20, 'ironD', 'iron');
        g.box(4, 38, -10, 9, 1.2, 8, 'red', 'cloth');
        break;
      case 'altar':
        g.cyl(0, 18.4, 0, 5.4, 4.8, 2, 8, 'gold', null);
        break;
      case 'cannon':
        g.box(0, 15.6, 7, 4, 4, 16, 'gold', null);
        break;
      case 'gen':
        g.cyl(0, 31, 0, 3.4, 3.4, 4, 8, 'ember', null);
        break;
      case 'frost':
        g.cyl(0, 5, 0, 3.4, 3.4, 2.2, 8, 'gold', null);
        break;
      case 'medic':
        g.box(0, 17, 14.4, 3.2, 1.2, 12, 'red', null);
        g.box(0, 21.4, 14.4, 12, 1.2, 3.2, 'red', null);
        break;
      case 'warehouse':
        g.box(0, 3.2, 14.4, 4, 1.2, 13, 'gold', null);
        break;
    }
    return g.f;
  }

  // ---- 材质纹理（在面裁剪区内绘制，缓存期一次）----
  function texture(ctx, kind, bx, by, bw, bh, lum) {
    var i, n, step;
    if (!kind) return;
    ctx.save();
    if (kind === 'brick') {
      step = 7 * SS;
      ctx.strokeStyle = 'rgba(16,22,30,0.42)'; ctx.lineWidth = 0.9 * SS;
      ctx.beginPath();
      for (i = by; i < by + bh; i += step) { ctx.moveTo(bx, i); ctx.lineTo(bx + bw, i); }
      ctx.stroke();
      var row = 0;
      for (i = by; i < by + bh; i += step, row++) {
        ctx.beginPath();
        for (var x = bx + (row % 2 ? step : 0); x < bx + bw; x += step * 1.7) {
          ctx.moveTo(x, i); ctx.lineTo(x, i + step);
        }
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(232,240,250,' + (0.06 + lum * 0.06) + ')';
      for (i = 0; i < 5; i++) {
        ctx.fillRect(bx + ((i * 37) % Math.max(1, bw)), by + ((i * 23) % Math.max(1, bh)), 4 * SS, 1.6 * SS);
      }
    } else if (kind === 'wood') {
      step = 4.2 * SS;
      ctx.strokeStyle = 'rgba(30,18,8,0.34)'; ctx.lineWidth = 1 * SS;
      ctx.beginPath();
      for (i = bx; i < bx + bw; i += step) { ctx.moveTo(i, by + bh); ctx.lineTo(i - bh * 0.22, by); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(226,196,148,0.13)'; ctx.lineWidth = 0.8 * SS;
      ctx.beginPath();
      for (i = bx + step * 0.5; i < bx + bw; i += step * 2) { ctx.moveTo(i, by + bh); ctx.lineTo(i - bh * 0.22, by); }
      ctx.stroke();
    } else if (kind === 'thatch') {
      step = 3.4 * SS;
      ctx.strokeStyle = 'rgba(48,34,14,0.34)'; ctx.lineWidth = 1 * SS;
      ctx.beginPath();
      for (i = bx; i < bx + bw; i += step) { ctx.moveTo(i, by + bh); ctx.lineTo(i + Math.min(bh * 0.5, bw * 0.3), by); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(240,214,150,0.16)'; ctx.lineWidth = 0.9 * SS;
      ctx.beginPath();
      for (i = bx + step * 0.5; i < bx + bw; i += step * 2) { ctx.moveTo(i, by + bh); ctx.lineTo(i + Math.min(bh * 0.5, bw * 0.3), by); }
      ctx.stroke();
    } else if (kind === 'iron' || kind === 'shell') {
      ctx.strokeStyle = 'rgba(226,238,248,0.16)'; ctx.lineWidth = 1.4 * SS;
      ctx.beginPath(); ctx.moveTo(bx, by + bh * 0.24); ctx.lineTo(bx + bw, by + bh * 0.18); ctx.stroke();
      ctx.fillStyle = 'rgba(232,240,250,0.22)';
      for (i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(bx + bw * (0.16 + i * 0.22), by + bh * 0.72, 1.2 * SS, 0, Math.PI * 2); ctx.fill();
      }
      if (kind === 'shell') {
        ctx.strokeStyle = 'rgba(18,30,26,0.5)'; ctx.lineWidth = 1.1 * SS;
        ctx.beginPath();
        for (i = bx; i < bx + bw; i += 6 * SS) { ctx.moveTo(i, by); ctx.lineTo(i + 3 * SS, by + bh); }
        ctx.stroke();
      }
    } else if (kind === 'dirt') {
      ctx.strokeStyle = 'rgba(28,20,10,0.4)'; ctx.lineWidth = 1.3 * SS;
      ctx.beginPath();
      for (i = by + 2 * SS; i < by + bh; i += 4 * SS) { ctx.moveTo(bx, i); ctx.lineTo(bx + bw, i); }
      ctx.stroke();
    } else if (kind === 'leaf') {
      ctx.fillStyle = 'rgba(214,240,170,0.28)';
      for (i = 0; i < 4; i++) ctx.fillRect(bx + bw * (0.2 + i * 0.2), by + bh * 0.3, 1.6 * SS, 2.4 * SS);
    } else if (kind === 'cloth') {
      ctx.strokeStyle = 'rgba(60,48,30,0.24)'; ctx.lineWidth = 0.9 * SS;
      ctx.beginPath();
      for (i = bx; i < bx + bw; i += 5 * SS) { ctx.moveTo(i, by + bh); ctx.lineTo(i + Math.min(bh * 0.4, bw * 0.25), by); }
      ctx.stroke();
    } else if (kind === 'ice') {
      ctx.strokeStyle = 'rgba(240,252,255,0.5)'; ctx.lineWidth = 1.2 * SS;
      ctx.beginPath(); ctx.moveTo(bx + bw * 0.35, by + bh); ctx.lineTo(bx + bw * 0.6, by); ctx.stroke();
    }
    ctx.restore();
  }

  // ---- 单个面绘制 ----
  function paintFace(ctx, f, ox, oy) {
    var pts = f.p.map(proj), i;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (i = 0; i < pts.length; i++) {
      var X = pts[i][0] + ox, Y = pts[i][1] + oy;
      if (X < minX) minX = X; if (X > maxX) maxX = X;
      if (Y < minY) minY = Y; if (Y > maxY) maxY = Y;
    }
    var N = norm(cross(sub(f.p[1], f.p[0]), sub(f.p[2], f.p[0])));
    var lum = (0.34 + 0.66 * Math.max(0, dot(N, LIGHT))) * (f.lum || 1);
    var mat = MAT[f.m] || MAT.stone;
    // 路径工具：纹理内部会 beginPath，裁剪前必须重建面路径
    function facePath() {
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
      for (var j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0] + ox, pts[j][1] + oy);
      ctx.closePath();
    }
    facePath();
    // 基础分面明暗 + 面内自上而下微渐变
    var grad = ctx.createLinearGradient(0, minY, 0, maxY);
    grad.addColorStop(0, shade(mat.c, lum * 1.08));
    grad.addColorStop(1, shade(mat.c, lum * 0.84));
    ctx.fillStyle = grad; ctx.fill();
    // 暗描边让各体积分离（必须在纹理改写路径之前）
    ctx.strokeStyle = 'rgba(10,14,20,0.55)'; ctx.lineWidth = 0.85 * SS;
    ctx.stroke();
    // 纹理严格裁剪在面多边形内，避免木纹/茅草斜线溢出成放射状黑线
    if (f.t || mat.t) {
      ctx.save();
      facePath();
      ctx.clip();
      texture(ctx, f.t || mat.t, minX, minY, maxX - minX, maxY - minY, lum);
      ctx.restore();
    }
    // 上缘高光（受光边）
    if (N[1] > 0.15 || dot(N, LIGHT) > 0.55) {
      ctx.strokeStyle = 'rgba(255,246,222,' + (0.10 + lum * 0.20) + ')';
      ctx.lineWidth = 1.1 * SS;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
      for (i = 1; i < pts.length; i++) {
        var pp = proj(f.p[i]);
        if (pp[1] <= pts[0][1] + 0.2) ctx.lineTo(pp[0] + ox, pp[1] + oy);
      }
      ctx.stroke();
    }
  }

  // ---- 烘焙静态模型到离屏 canvas ----
  var cache = {};
  function bake(type, lv) {
    var key = type + '|' + lv;
    if (cache[key]) return cache[key];
    var faces = geometry(type, lv);
    if (!faces || !faces.length) return null;
    var i, j, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (i = 0; i < faces.length; i++) {
      for (j = 0; j < faces[i].p.length; j++) {
        var p = proj(faces[i].p[j]);
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
      }
    }
    // 软阴影向右下延伸，画布需额外留白
    minX -= 16; minY -= 16; maxX += 46; maxY += 26;
    var w = Math.ceil((maxX - minX) * SS), h = Math.ceil((maxY - minY) * SS);
    var cv = root.document.createElement('canvas');
    cv.width = Math.max(1, w); cv.height = Math.max(1, h);
    var c = cv.getContext('2d');
    if (!c) return null;
    c.setTransform(SS, 0, 0, SS, 0, 0);
    var ox = -minX, oy = -minY;   // 世界原点 (0,0) 在缓存图内坐标
    // ---- 落地接触阴影 + 方向软投影 ----
    c.save();
    var sg = c.createRadialGradient(ox + 5, oy + 7, 1, ox + 5, oy + 7, 30);
    sg.addColorStop(0, 'rgba(0,0,0,0.48)'); sg.addColorStop(0.55, 'rgba(0,0,0,0.22)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sg;
    c.beginPath(); c.ellipse(ox + 5, oy + 7, 30, 12, 0.06, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.16)';
    c.beginPath();
    c.moveTo(ox - 14, oy + 2); c.lineTo(ox + 14, oy + 2);
    c.lineTo(ox + 40, oy + 13); c.lineTo(ox + 12, oy + 15);
    c.closePath(); c.fill();
    c.restore();
    // ---- 画家算法：远的先画 ----
    var sorted = faces.slice();
    for (i = 0; i < sorted.length; i++) {
      var ctr = [0, 0, 0];
      for (j = 0; j < sorted[i].p.length; j++) {
        ctr[0] += sorted[i].p[j][0]; ctr[1] += sorted[i].p[j][1]; ctr[2] += sorted[i].p[j][2];
      }
      var n = sorted[i].p.length;
      sorted[i]._d = dot([ctr[0] / n, ctr[1] / n, ctr[2] / n], VIEW);
    }
    sorted.sort(function (a, b) { return a._d - b._d; });
    for (i = 0; i < sorted.length; i++) paintFace(c, sorted[i], ox, oy);
    var rec = { cv: cv, ox: ox, oy: oy, w: w / SS, h: h / SS, faces: faces.length };
    cache[key] = rec;
    return rec;
  }

  // ---- 动态叠加层（每帧，成本极低）----
  function dyn(ctx, b, lv, nb, t, type) {
    var x = b.x, y = b.y, ph = (b.slot || 0) * 1.7;
    var flick = 0.85 + 0.15 * Math.sin(t * 11 + ph);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (type === 'hut') {
      // 夜里窗光：非战斗人员躲进屋的暖光
      if (nb > 0.12) {
        var wx = x + 13, wy = y - 8;
        ctx.fillStyle = 'rgba(255,190,110,' + (0.10 + nb * 0.24) + ')';
        ctx.beginPath(); ctx.arc(wx, wy, 17, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,208,130,' + (nb * 0.75) + ')';
        ctx.fillRect(wx - 3, wy - 3, 6, 6);
      }
    } else if (type === 'altar') {
      ctx.fillStyle = 'rgba(255,150,70,' + (0.32 + nb * 0.3) * flick + ')';
      ctx.beginPath(); ctx.ellipse(x, y - 21, 6, 9 * flick, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,226,150,' + (0.5 * flick) + ')';
      ctx.beginPath(); ctx.ellipse(x, y - 20, 2.6, 4.6 * flick, 0, 0, Math.PI * 2); ctx.fill();
    } else if (type === 'gen') {
      ctx.fillStyle = 'rgba(90,180,255,' + (0.22 + nb * 0.3) * flick + ')';
      ctx.beginPath(); ctx.ellipse(x, y - 27, 6.5, 9 * flick, 0, 0, Math.PI * 2); ctx.fill();
    } else if (type === 'wall') {
      [-21, 21].forEach(function (sd, ii) {
        ctx.fillStyle = 'rgba(255,170,80,' + (0.08 + nb * 0.26) + ')';
        ctx.beginPath(); ctx.arc(x + sd, y - 12, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,140,60,' + (0.5 + nb * 0.4) * (0.9 + 0.1 * Math.sin(t * 12 + ii)) + ')';
        ctx.beginPath(); ctx.ellipse(x + sd, y - 12, 2.8, 4.6, 0, 0, Math.PI * 2); ctx.fill();
      });
    } else if (type === 'tower' || type === 'cannon') {
      if (b.flash > 0) {
        ctx.fillStyle = 'rgba(255,190,110,' + Math.min(0.8, b.flash * 3) + ')';
        ctx.beginPath(); ctx.arc(x + Math.cos(b.angle || 0) * 22, y + Math.sin(b.angle || 0) * 22,
          18 * Math.min(1, b.flash * 4), 0, Math.PI * 2); ctx.fill();
      }
    } else if (type === 'frost') {
      ctx.fillStyle = 'rgba(140,210,255,' + (0.18 + nb * 0.3) + ')';
      ctx.beginPath(); ctx.arc(x, y - 28, 24, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // 旋转构件：床弩 / 炮管 / 旗帜（普通混合）
    ctx.save();
    if (type === 'tower' || type === 'cannon') {
      ctx.translate(x, y - (type === 'cannon' ? 12 : 30));
      ctx.rotate(b.angle || 0);
      ctx.strokeStyle = type === 'cannon' ? '#22262e' : '#2e2013';
      ctx.lineWidth = type === 'cannon' ? 8 : 3.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(type === 'cannon' ? 24 : 20, 0); ctx.stroke();
      ctx.strokeStyle = type === 'cannon' ? '#3d434c' : '#5c3d20';
      ctx.lineWidth = type === 'cannon' ? 9.6 : 2.4;
      ctx.beginPath(); ctx.moveTo(type === 'cannon' ? 20 : 15.5, -8);
      ctx.quadraticCurveTo(type === 'cannon' ? 26 : 21, 0, type === 'cannon' ? 20 : 15.5, 8); ctx.stroke();
      ctx.lineCap = 'butt';
    } else if (type === 'watch' || type === 'tower') {
      // 旗杆与飘动小旗
      var fy = type === 'watch' ? -40 : -46;
      ctx.strokeStyle = '#33261a'; ctx.lineWidth = 2.6; //v19 ink
      ctx.beginPath(); ctx.moveTo(x, y + fy + 14); ctx.lineTo(x, y + fy); ctx.stroke();
      var tw = Math.sin(t * 4 + ph) * 2;
      ctx.fillStyle = '#a8322a';
      ctx.beginPath();
      ctx.moveTo(x, y + fy);
      ctx.quadraticCurveTo(x + 8, y + fy - 1 + tw, x + 16, y + fy + 3 + tw);
      ctx.quadraticCurveTo(x + 8, y + fy + 6 + tw, x, y + fy + 7);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // ---- 对外 API ----
  var on = false; // v24 纸片立牌为默认建筑风，3D 建模降为设置里可选旧风
  var B = {
    enabled: function (state) {
      if (!on) return false;
      if (state && state.build3d === false) return false;
      return true;
    },
    isEnabled: function () { return on; },
    setEnabled: function (v) { on = !!v; if (!v) this.clearCache(); },
    clearCache: function () { cache = {}; },
    types: function () {
      return ['tower', 'wall', 'trap', 'farm', 'hut', 'spike', 'watch', 'altar',
        'cannon', 'gen', 'frost', 'medic', 'warehouse'];
    },
    geometry: geometry,       // 供单测：返回面数组
    bake: bake,               // 供单测：离屏烘焙
    cacheSize: function () { return Object.keys(cache).length; },
    // 主入口：成功接管返回 true，base.draw 会 continue 跳过旧矢量绘制
    draw: function (ctx, b, lv, nb, t) {
      if (!this.enabled()) return false;
      var type = b.type, rec;
      try { rec = bake(type, lv); } catch (e) { return false; }
      if (!rec) return false;
      var ox = b.x, oy = b.y;
      ctx.drawImage(rec.cv, ox - rec.ox, oy - rec.oy, rec.w, rec.h);
      // 选中高亮圈
      var st = (root.DL && DL.Game && DL.Game.state) || null;
      if (st && st.selBuilding === b) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,213,138,' + (0.65 + 0.3 * Math.sin(t * 5)) + ')';
        ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -t * 14;
        ctx.beginPath(); ctx.ellipse(ox, oy + 4, 25, 15, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      dyn(ctx, b, lv, nb, t, type);
      // 等级徽记
      if (lv > 1) {
        ctx.fillStyle = '#ffd782';
        for (var i = 0; i < lv - 1; i++) {
          ctx.beginPath(); ctx.arc(ox - 5 + i * 10, oy + 12, 2.4, 0, Math.PI * 2); ctx.fill();
        }
      }
      // 血条（沿用旧位置，保持可读性）
      if (b.maxHp && b.hp < b.maxHp) {
        DL.drawBar(ctx, ox - 13, oy - 30, 26, 3, b.hp / b.maxHp, '#a8c686',
          Math.ceil(b.hp) + '/' + b.maxHp); // v24.1 血条缩窄贴合、满血不显
      }
      return true;
    }
  };
  DL.Build3D = B;
})(typeof window !== 'undefined' ? window : globalThis);
