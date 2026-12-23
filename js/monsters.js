/* 《大领主》诡物 v24 —— 纸片立牌风（饥荒式剪纸，保留诡异感）
   粗黑手绘描边（线宽放大）/ 平面色块 / 干墨排线 / 红眼 / 烛火暖边
   以黑为骨，赤为魂。全部 11 种诡物逐个重绘，剪影可辨。
   坐标系：面朝 +x（v24.1 draw 立牌直立：人形固定转头朝上、四足横向，只左右翻转），r = e.r。 */
(function () {
  'use strict';
  if (!window.DL || !DL.Combat) return;
  var INK = '#17110b', INK2 = '#241a14', CORPSE = '#6e6455', CORPSE_D = '#453d33',
      CORPSE_L = '#9a8c74', BONE = '#d8c9a3', BONE_D = '#a08c66',
      BLOOD = '#8b1e1e', BLOOD_L = '#c92a2a', FLESH = '#4e2c28', FLESH_L = '#6e4438',
      CANDLE = 'rgba(255,170,80,0.55)', EYE = '#ff3b30';

  function P(ctx, pts, fill, lw) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = INK; ctx.lineWidth = lw * 1.4; ctx.lineJoin = 'round'; ctx.stroke(); // v24 粗描边
  }
  function E(ctx, x, y, rx, ry, rot, fill, lw) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (lw) { ctx.strokeStyle = INK; ctx.lineWidth = lw * 1.4; ctx.stroke(); }
  }
  function L(ctx, x1, y1, x2, y2, col, lw) {
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.lineCap = 'butt';
  }
  /* 干墨排线：沿方向一组短斜线，黑暗地牢的阴影语言 */
  function hatch(ctx, x, y, w, h, n, col, lw) {
    ctx.strokeStyle = col || 'rgba(10,6,4,0.55)'; ctx.lineWidth = lw || 1.4; ctx.lineCap = 'round';
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var t = n === 1 ? 0.5 : i / (n - 1);
      ctx.moveTo(x + t * w, y); ctx.lineTo(x + t * w - h * 0.45, y + h);
    }
    ctx.stroke(); ctx.lineCap = 'butt';
  }
  function eye(ctx, x, y, s, dead) {
    if (dead) { L(ctx, x - s, y - s, x + s, y + s, INK, s * 0.7); L(ctx, x + s, y - s, x - s, y + s, INK, s * 0.7); return; }
    var g = ctx.createRadialGradient(x, y, 0, x, y, s * 3.2);
    g.addColorStop(0, 'rgba(160,30,25,0.55)'); g.addColorStop(1, 'rgba(255,59,48,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, s * 2.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = EYE; ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd9c9'; ctx.beginPath(); ctx.arc(x - s * 0.3, y - s * 0.3, s * 0.35, 0, Math.PI * 2); ctx.fill();
  }
  function teeth(ctx, x, y, n, len, dir, spread) {
    ctx.fillStyle = BONE; ctx.strokeStyle = INK; ctx.lineWidth = 1;
    for (var i = 0; i < n; i++) {
      var tx = x + (i - (n - 1) / 2) * spread;
      ctx.beginPath(); ctx.moveTo(tx - spread * 0.32, y);
      ctx.lineTo(tx, y + dir * len * (i % 2 ? 0.7 : 1)); ctx.lineTo(tx + spread * 0.32, y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  function claws(ctx, x, y, s, ang) {
    for (var i = -1; i <= 1; i++) {
      var a = ang + i * 0.42;
      L(ctx, x, y, x + Math.cos(a) * s, y + Math.sin(a) * s, BONE, Math.max(1.6, s * 0.22));
      L(ctx, x, y, x + Math.cos(a) * s, y + Math.sin(a) * s, INK, Math.max(0.7, s * 0.08));
    }
  }
  function rim(ctx, x1, y1, x2, y2, lw) { L(ctx, x1, y1, x2, y2, CANDLE, lw); }

  /* ============ 尸犬 / 猎尸犬 / 尸犬王·獠 ============ */
  function drawDog(ctx, e, dead) {
    var r = e.r, king = e.type === 'dogking', runner = e.type === 'runner';
    var t = dead ? 0 : (e.bob || 0);
    var atk = (!dead && e.atkAnim > 0) ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var jaw = dead ? 0.5 : Math.min(1, atk + (e.pounceT > 0 ? 0.9 : 0.12));
    var W = king ? 1.0 : (runner ? 0.58 : 0.78);          // 体宽
    var LEN = runner ? 1.75 : 1.55;
    var lw = Math.max(2.2, r * 0.17);
    ctx.save(); ctx.lineJoin = 'round';
    // 骨节尾
    var sway = Math.sin(t * 2.2) * r * 0.18;
    for (var s = 0; s < 4; s++) {
      E(ctx, -r * (LEN - 0.15 + s * 0.34), sway * s * 0.4, r * (0.17 - s * 0.025), r * (0.15 - s * 0.02), 0, s % 2 ? BONE_D : CORPSE_D, lw * 0.7);
    }
    // 腿（远侧先画，压暗）
    function leg(fx, side, far) {
      var ph = dead ? (fx > 0 ? 0.5 : -0.5) : Math.sin(t * (runner ? 3.4 : 2.5) + (fx > 0 ? 0 : Math.PI) + (side > 0 ? 0 : Math.PI));
      var px = r * fx + ph * r * (runner ? 0.55 : 0.38), py = side * r * (W + 0.34);
      var kx = r * fx * 0.72 + ph * r * 0.18, ky = side * r * (W + 0.1);
      L(ctx, r * fx, side * r * W * 0.55, kx, ky, far ? INK2 : CORPSE_D, r * (king ? 0.42 : 0.32));
      L(ctx, kx, ky, px, py, far ? INK2 : (runner ? BONE_D : CORPSE), r * 0.24);
      claws(ctx, px, py, r * 0.34, side * 0.5);
    }
    leg(0.75, -1, true); leg(-0.85, -1, true);
    // 躯干：尸灰腐肉 + 粗黑边
    P(ctx, [[r * LEN * 0.72, -r * W * 0.62], [r * 0.55, -r * W], [-r * 0.45, -r * W * 0.92],
            [-r * LEN * 0.78, -r * W * 0.55], [-r * LEN * 0.9, 0], [-r * LEN * 0.78, r * W * 0.55],
            [-r * 0.45, r * W * 0.92], [r * 0.55, r * W], [r * LEN * 0.72, r * W * 0.62], [r * LEN * 0.85, 0]],
      king ? '#413a3d' : CORPSE, lw);
    // 肋骨外露（参考图躯干）
    for (var i = 0; i < 3; i++) {
      var rx = r * (0.35 - i * 0.42), rw = r * W * (0.8 - i * 0.1);
      ctx.strokeStyle = BONE_D; ctx.lineWidth = Math.max(1.5, r * 0.09); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(rx, -rw); ctx.quadraticCurveTo(rx - r * 0.22, 0, rx, rw); ctx.stroke();
      ctx.strokeStyle = 'rgba(18,14,12,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(rx + 2, -rw); ctx.quadraticCurveTo(rx - r * 0.22 + 2, 0, rx + 2, rw); ctx.stroke();
    }
    hatch(ctx, -r * 0.9, -r * W * 0.7, r * 1.1, r * W * 0.55, 7, 'rgba(10,6,4,0.5)', Math.max(1.2, r * 0.07));
    // 背脊骨刺
    for (i = 0; i < 6; i++) {
      var sx = r * (0.85 - i * 0.36);
      P(ctx, [[sx, -r * W * 0.72], [sx - r * 0.14, -r * (W + 0.34)], [sx - r * 0.3, -r * W * 0.66]], BONE, lw * 0.6);
      P(ctx, [[sx, r * W * 0.72], [sx - r * 0.14, r * (W + 0.34)], [sx - r * 0.3, r * W * 0.66]], BONE_D, lw * 0.6);
    }
    // 腐肉缺口 + 血
    E(ctx, -r * 0.25, r * W * 0.45, r * 0.3, r * 0.18, 0.4, BLOOD, lw * 0.5);
    rim(ctx, r * 0.6, -r * W * 0.95, -r * 0.7, -r * W * 0.9, Math.max(1.6, r * 0.09));
    leg(0.75, 1, false); leg(-0.85, 1, false);
    // 铁链项圈
    for (i = 0; i < 5; i++) {
      var ca = -1.1 + i * 0.55;
      E(ctx, r * 1.02 + Math.cos(ca) * r * 0.12, Math.sin(ca) * r * W * 0.88, r * 0.11, r * 0.11, 0, null, Math.max(1.6, r * 0.09));
      ctx.strokeStyle = '#6d6257'; ctx.lineWidth = Math.max(1.2, r * 0.06);
      ctx.beginPath(); ctx.arc(r * 1.02 + Math.cos(ca) * r * 0.12, Math.sin(ca) * r * W * 0.88, r * 0.11, 0, Math.PI * 2); ctx.stroke();
    }
    if (king) { // 骨冠 + 胸口诡石
      for (i = -2; i <= 2; i++)
        P(ctx, [[r * 1.28, i * r * 0.24], [r * (1.05 - Math.abs(i) * 0.06), i * r * 0.42], [r * 1.42, i * r * 0.3]], BONE, lw * 0.6);
      P(ctx, [[r * 0.72, 0], [r * 0.5, -r * 0.24], [r * 0.28, 0], [r * 0.5, r * 0.24]], BLOOD_L, lw * 0.7);
      eye(ctx, r * 0.5, 0, r * 0.07, dead);
    }
    // 头：骨面 + 张颌獠牙
    var hx = r * (LEN * 0.82 + atk * 0.22), hw = r * (king ? 0.62 : 0.52);
    P(ctx, [[hx - r * 0.35, -hw], [hx + r * 0.55, -hw * 0.55], [hx + r * 0.95, -hw * 0.18],
            [hx + r * 0.95, hw * 0.18], [hx + r * 0.55, hw * 0.55], [hx - r * 0.35, hw], [hx - r * 0.5, 0]],
      CORPSE_L, lw);
    hatch(ctx, hx - r * 0.3, -hw * 0.8, r * 0.7, hw * 0.6, 5, 'rgba(10,6,4,0.45)', Math.max(1.1, r * 0.06));
    // 撕裂耳
    P(ctx, [[hx - r * 0.3, -hw * 0.8], [hx - r * 0.62, -hw * 1.5], [hx - r * 0.02, -hw * 0.95]], CORPSE_D, lw * 0.7);
    P(ctx, [[hx - r * 0.3, hw * 0.8], [hx - r * 0.55, hw * 1.35], [hx - r * 0.02, hw * 0.95]], CORPSE_D, lw * 0.7);
    // 口腔 + 牙
    E(ctx, hx + r * 0.72, 0, r * 0.34, hw * (0.25 + jaw * 0.55), 0, '#2a0d0d', lw * 0.6);
    teeth(ctx, hx + r * 0.78, -hw * (0.12 + jaw * 0.4), 3, r * 0.3, 1, r * 0.2);
    teeth(ctx, hx + r * 0.78, hw * (0.12 + jaw * 0.4), 3, r * 0.26, -1, r * 0.2);
    eye(ctx, hx + r * 0.18, -hw * 0.48, Math.max(2, r * 0.11), dead);
    eye(ctx, hx + r * 0.18, hw * 0.48, Math.max(2, r * 0.11), dead);
    rim(ctx, hx - r * 0.3, -hw * 0.95, hx + r * 0.6, -hw * 0.5, Math.max(1.4, r * 0.07));
    ctx.restore();
  }

  /* ============ 猴头鬼：亡僧猴面 / 念珠破铃 / 长爪 ============ */
  function drawMonkey(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.2, r * 0.18);
    var sway = Math.sin(t * 2.6) * r * 0.16;
    ctx.save();
    // 破烂僧袍（锯齿下摆）
    var pts = [[r * 0.55, -r * 0.62], [r * 0.95, -r * 0.2], [r * 0.95, r * 0.2], [r * 0.55, r * 0.62]];
    for (var i = 0; i <= 6; i++) pts.push([-r * (0.9 + (i % 2) * 0.45), r * 0.85 - i * r * 0.28]);
    P(ctx, pts, '#241f2b', lw);
    hatch(ctx, -r * 0.7, -r * 0.6, r * 1.2, r * 0.7, 8, 'rgba(0,0,0,0.6)', Math.max(1.2, r * 0.08));
    // 长臂长爪（两侧探出）
    [-1, 1].forEach(function (side) {
      var ax = r * 0.45, ay = side * r * 0.55;
      var ex = r * 1.05, ey = side * r * 1.15 + sway * side;
      var hx2 = r * 1.55, hy2 = side * r * 0.95 + sway * side;
      L(ctx, ax, ay, ex, ey, INK, r * 0.4);
      L(ctx, ax, ay, ex, ey, CORPSE_D, r * 0.28);
      L(ctx, ex, ey, hx2, hy2, INK, r * 0.3);
      L(ctx, ex, ey, hx2, hy2, CORPSE, r * 0.2);
      claws(ctx, hx2, hy2, r * 0.5, side * 0.35);
    });
    // 念珠 + 破铃
    for (i = 0; i < 7; i++) {
      var a = -1.2 + i * 0.4;
      E(ctx, r * 0.62 + Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.52, r * 0.09, r * 0.09, 0, '#4a3423', lw * 0.45);
    }
    P(ctx, [[r * 0.78, -r * 0.16], [r * 1.0, -r * 0.2], [r * 1.05, r * 0.2], [r * 0.78, r * 0.16]], '#7a6428', lw * 0.6);
    // 猴头骨面
    E(ctx, r * 0.85, 0, r * 0.52, r * 0.48, 0, BONE, lw);
    E(ctx, r * 1.18, 0, r * 0.3, r * 0.3, 0, CORPSE_L, lw * 0.7); // 凸吻
    hatch(ctx, r * 0.45, -r * 0.42, r * 0.6, r * 0.4, 5, 'rgba(10,6,4,0.5)', Math.max(1.1, r * 0.07));
    // 鬃毛
    for (i = 0; i < 9; i++) {
      var ma = -2.4 + i * 0.6;
      L(ctx, r * 0.85 + Math.cos(ma) * r * 0.45, Math.sin(ma) * r * 0.45,
             r * 0.85 + Math.cos(ma) * r * 0.78, Math.sin(ma) * r * 0.78, INK, Math.max(2, r * 0.14));
    }
    eye(ctx, r * 0.98, -r * 0.2, Math.max(2, r * 0.1), dead);
    eye(ctx, r * 0.98, r * 0.2, Math.max(2, r * 0.1), dead);
    teeth(ctx, r * 1.32, -r * 0.1, 3, r * 0.22, 1, r * 0.14);
    teeth(ctx, r * 1.32, r * 0.12, 3, r * 0.18, -1, r * 0.14);
    rim(ctx, r * 0.4, -r * 0.6, r * 1.1, -r * 0.42, Math.max(1.4, r * 0.08));
    ctx.restore();
  }

  /* ============ 肉虫诡：肉山 / 巨口 / 虫群触手 ============ */
  function drawWorm(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.4, r * 0.18);
    ctx.save();
    // 触手虫（先画，探出体外蠕动）
    for (var i = 0; i < 6; i++) {
      var a = i * 1.05 + 0.4, wob = Math.sin(t * 3 + i * 1.7) * r * 0.22;
      var x1 = Math.cos(a) * r * 0.8, y1 = Math.sin(a) * r * 0.8;
      var x2 = Math.cos(a) * r * 1.55, y2 = Math.sin(a) * r * 1.55 + wob;
      ctx.strokeStyle = INK; ctx.lineWidth = r * 0.34; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3 - wob, x2, y2); ctx.stroke();
      ctx.strokeStyle = FLESH_L; ctx.lineWidth = r * 0.22;
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3 - wob, x2, y2); ctx.stroke();
      // 虫节环
      for (var s = 1; s <= 3; s++) {
        var tt = s / 4;
        E(ctx, x1 + (x2 - x1) * tt, y1 + (y2 - y1) * tt, r * 0.13, r * 0.13, 0, null, Math.max(1.2, r * 0.06));
      }
      ctx.lineCap = 'butt';
    }
    // 肉山主体（不规则团块）
    var pts = [];
    for (i = 0; i < 14; i++) {
      var aa = i / 14 * Math.PI * 2;
      var rad = r * (1.08 + Math.sin(aa * 3 + 1.2) * 0.16 + Math.sin(t * 2 + i) * 0.03);
      pts.push([Math.cos(aa) * rad, Math.sin(aa) * rad * 0.92]);
    }
    P(ctx, pts, FLESH, lw);
    // 肉瘤
    [[-0.5, -0.55, 0.42], [0.1, -0.75, 0.36], [-0.75, 0.3, 0.4], [0.25, 0.7, 0.38], [-0.2, 0.05, 0.5]].forEach(function (b) {
      E(ctx, b[0] * r, b[1] * r, b[2] * r, b[2] * r * 0.85, 0, FLESH_L, lw * 0.55);
    });
    hatch(ctx, -r * 0.95, -r * 0.5, r * 1.3, r * 0.8, 9, 'rgba(30,8,8,0.55)', Math.max(1.3, r * 0.08));
    // 缝线
    ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1.4, r * 0.08); ctx.setLineDash([r * 0.16, r * 0.12]);
    ctx.beginPath(); ctx.moveTo(-r * 0.9, -r * 0.2); ctx.quadraticCurveTo(-r * 0.2, r * 0.25, r * 0.35, -r * 0.55); ctx.stroke();
    ctx.setLineDash([]);
    // 巨口（朝前）
    E(ctx, r * 0.72, 0, r * 0.52, r * 0.46, 0, '#2a0d0d', lw * 0.8);
    for (i = 0; i < 9; i++) {
      var ta = i / 9 * Math.PI * 2;
      var tx = r * 0.72 + Math.cos(ta) * r * 0.46, ty = Math.sin(ta) * r * 0.4;
      P(ctx, [[tx - r * 0.07, ty], [r * 0.72 + Math.cos(ta) * r * 0.2, Math.sin(ta) * r * 0.16], [tx + r * 0.07, ty]], BONE, 1);
    }
    eye(ctx, r * 0.15, -r * 0.62, Math.max(2, r * 0.09), dead);
    eye(ctx, -r * 0.45, r * 0.55, Math.max(1.8, r * 0.08), dead);
    // 骷髅半埋
    E(ctx, -r * 0.85, r * 0.72, r * 0.24, r * 0.22, 0, BONE, lw * 0.6);
    E(ctx, -r * 0.92, r * 0.68, r * 0.07, r * 0.08, 0, INK, 0);
    E(ctx, -r * 0.76, r * 0.68, r * 0.07, r * 0.08, 0, INK, 0);
    rim(ctx, -r * 0.6, -r * 0.95, r * 0.5, -r * 0.85, Math.max(1.6, r * 0.09));
    ctx.restore();
  }

  /* ============ 轿子女诡：红轿 / 苍白新娘 ============ */
  function drawBride(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.4, r * 0.15);
    var bob = Math.sin(t * 1.8) * r * 0.06;
    ctx.save(); ctx.translate(0, bob);
    // 轿杆
    L(ctx, -r * 2.0, -r * 0.95, r * 2.0, -r * 0.95, INK, r * 0.2);
    L(ctx, -r * 2.0, r * 0.95, r * 2.0, r * 0.95, INK, r * 0.2);
    L(ctx, -r * 2.0, -r * 0.95, r * 2.0, -r * 0.95, '#4a3423', r * 0.11);
    L(ctx, -r * 2.0, r * 0.95, r * 2.0, r * 0.95, '#4a3423', r * 0.11);
    // 轿厢（暗红木 + 粗黑边）
    P(ctx, [[-r * 1.15, -r * 1.0], [r * 1.15, -r * 1.0], [r * 1.3, -r * 0.7], [r * 1.3, r * 0.7],
            [r * 1.15, r * 1.0], [-r * 1.15, r * 1.0], [-r * 1.3, r * 0.7], [-r * 1.3, -r * 0.7]], '#3d2226', lw);
    // 轿顶
    P(ctx, [[-r * 1.45, -r * 0.55], [0, -r * 1.35], [r * 1.45, -r * 0.55], [r * 1.2, -r * 0.35], [-r * 1.2, -r * 0.35]], INK2, lw * 0.8);
    P(ctx, [[-r * 1.45, r * 0.55], [0, r * 1.35], [r * 1.45, r * 0.55], [r * 1.2, r * 0.35], [-r * 1.2, r * 0.35]], INK2, lw * 0.8);
    hatch(ctx, -r * 1.1, -r * 0.9, r * 2.2, r * 0.5, 10, 'rgba(0,0,0,0.55)', Math.max(1.2, r * 0.06));
    // 红帘（朝前开口）
    P(ctx, [[r * 0.55, -r * 0.95], [r * 1.28, -r * 0.68], [r * 1.28, -r * 0.12], [r * 0.7, -r * 0.3]], BLOOD, lw * 0.7);
    P(ctx, [[r * 0.55, r * 0.95], [r * 1.28, r * 0.68], [r * 1.28, r * 0.12], [r * 0.7, r * 0.3]], BLOOD, lw * 0.7);
    hatch(ctx, r * 0.65, -r * 0.9, r * 0.55, r * 0.55, 5, 'rgba(20,4,4,0.6)', Math.max(1.2, r * 0.06));
    hatch(ctx, r * 0.65, r * 0.35, r * 0.55, r * 0.55, 5, 'rgba(20,4,4,0.6)', Math.max(1.2, r * 0.06));
    // 囍字残破（墨块示意，不写字）
    E(ctx, -r * 0.55, 0, r * 0.34, r * 0.4, 0, '#2a1c16', lw * 0.6);
    L(ctx, -r * 0.75, -r * 0.18, -r * 0.35, -r * 0.18, BLOOD, r * 0.09);
    L(ctx, -r * 0.75, r * 0.05, -r * 0.35, r * 0.05, BLOOD, r * 0.09);
    L(ctx, -r * 0.55, -r * 0.3, -r * 0.55, r * 0.28, BLOOD, r * 0.09);
    // 新娘：红嫁衣 + 苍白脸 + 垂发
    P(ctx, [[r * 0.35, -r * 0.5], [r * 1.05, -r * 0.28], [r * 1.15, r * 0.28], [r * 0.35, r * 0.5], [r * 0.1, 0]], BLOOD_L, lw * 0.8);
    hatch(ctx, r * 0.3, -r * 0.45, r * 0.7, r * 0.6, 6, 'rgba(30,4,4,0.55)', Math.max(1.2, r * 0.06));
    E(ctx, r * 0.88, 0, r * 0.34, r * 0.3, 0, '#cfd6d2', lw * 0.8); // 苍白脸
    // 垂发
    for (var i = 0; i < 7; i++) {
      var ha = -2.6 + i * 0.85;
      L(ctx, r * 0.88 + Math.cos(ha) * r * 0.28, Math.sin(ha) * r * 0.26,
             r * 0.88 + Math.cos(ha) * r * 0.62, Math.sin(ha) * r * 0.58, INK, Math.max(2.4, r * 0.16));
    }
    // 红盖头边 + 凤冠
    ctx.strokeStyle = BLOOD_L; ctx.lineWidth = Math.max(2.4, r * 0.14);
    ctx.beginPath(); ctx.arc(r * 0.88, 0, r * 0.4, -2.2, 2.2); ctx.stroke();
    eye(ctx, r * 1.02, -r * 0.13, Math.max(1.8, r * 0.07), dead);
    eye(ctx, r * 1.02, r * 0.13, Math.max(1.8, r * 0.07), dead);
    // 血泪
    if (!dead) { L(ctx, r * 1.02, -r * 0.13, r * 0.82, -r * 0.3, BLOOD_L, Math.max(1.4, r * 0.06));
                 L(ctx, r * 1.02, r * 0.13, r * 0.82, r * 0.3, BLOOD_L, Math.max(1.4, r * 0.06)); }
    // 提灯（烛火）
    [[r * 1.75, -r * 0.95], [r * 1.75, r * 0.95]].forEach(function (p) {
      var g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 0.65);
      g.addColorStop(0, 'rgba(255,170,80,0.75)'); g.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p[0], p[1], r * 0.65, 0, Math.PI * 2); ctx.fill();
      P(ctx, [[p[0] - r * 0.16, p[1] - r * 0.2], [p[0] + r * 0.16, p[1] - r * 0.2],
              [p[0] + r * 0.2, p[1] + r * 0.2], [p[0] - r * 0.2, p[1] + r * 0.2]], '#e8a94c', lw * 0.6);
    });
    ctx.restore();
  }

  /* ============ 独眼巨诡 ============ */
  function drawBrute(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.6, r * 0.16);
    ctx.save();
    [-1, 1].forEach(function (side) { // 巨臂拖地
      var sw = Math.sin(t * 1.9 + (side > 0 ? Math.PI : 0)) * r * 0.3;
      L(ctx, r * 0.3, side * r * 0.85, r * 0.95 + sw, side * r * 1.45, INK, r * 0.62);
      L(ctx, r * 0.3, side * r * 0.85, r * 0.95 + sw, side * r * 1.45, CORPSE_D, r * 0.46);
      E(ctx, r * 1.0 + sw, side * r * 1.5, r * 0.34, r * 0.3, 0, CORPSE, lw * 0.7);
      claws(ctx, r * 1.25 + sw, side * r * 1.5, r * 0.42, side * 0.3);
    });
    P(ctx, [[r * 0.95, -r * 0.7], [r * 0.4, -r * 1.1], [-r * 0.7, -r * 1.0], [-r * 1.15, -r * 0.4],
            [-r * 1.15, r * 0.4], [-r * 0.7, r * 1.0], [r * 0.4, r * 1.1], [r * 0.95, r * 0.7], [r * 1.15, 0]], CORPSE, lw);
    hatch(ctx, -r * 0.95, -r * 0.85, r * 1.5, r * 0.9, 10, 'rgba(10,6,4,0.55)', Math.max(1.4, r * 0.07));
    // 背刺骨板
    for (var i = 0; i < 4; i++)
      P(ctx, [[-r * (0.2 + i * 0.3), -r * 0.85], [-r * (0.35 + i * 0.3), -r * 1.3], [-r * (0.55 + i * 0.3), -r * 0.8]], BONE_D, lw * 0.6);
    // 独眼（巨大）
    E(ctx, r * 0.62, 0, r * 0.42, r * 0.42, 0, BONE, lw * 0.8);
    eye(ctx, r * 0.72, 0, r * 0.17, dead);
    // 裂口牙
    E(ctx, r * 0.95, r * 0.55, r * 0.3, r * 0.16, 0.5, '#2a0d0d', lw * 0.6);
    teeth(ctx, r * 0.95, r * 0.48, 3, r * 0.2, 1, r * 0.16);
    rim(ctx, r * 0.4, -r * 1.05, -r * 0.7, -r * 0.95, Math.max(1.8, r * 0.08));
    ctx.restore();
  }

  /* ============ 诡将·无面 ============ */
  function drawBoss(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.6, r * 0.14);
    ctx.save();
    // 破披风（锯齿）
    var pts = [[r * 0.5, -r * 0.75], [r * 0.9, -r * 0.25], [r * 0.9, r * 0.25], [r * 0.5, r * 0.75]];
    for (var i = 0; i <= 7; i++) pts.push([-r * (1.25 + (i % 2) * 0.5 + Math.sin(t * 2 + i) * 0.08), r * 1.05 - i * r * 0.3]);
    P(ctx, pts, '#171310', lw);
    hatch(ctx, -r * 1.1, -r * 0.8, r * 1.4, r * 0.9, 9, 'rgba(0,0,0,0.65)', Math.max(1.4, r * 0.07));
    // 甲胄躯干
    P(ctx, [[r * 0.85, -r * 0.62], [r * 0.3, -r * 0.88], [-r * 0.55, -r * 0.8], [-r * 0.8, 0],
            [-r * 0.55, r * 0.8], [r * 0.3, r * 0.88], [r * 0.85, r * 0.62], [r * 1.05, 0]], '#2b2723', lw);
    for (i = 0; i < 3; i++) { // 甲片横纹
      ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1.6, r * 0.07);
      ctx.beginPath(); ctx.moveTo(r * (0.55 - i * 0.38), -r * 0.72);
      ctx.quadraticCurveTo(r * (0.35 - i * 0.38), 0, r * (0.55 - i * 0.38), r * 0.72); ctx.stroke();
    }
    P(ctx, [[r * 0.45, 0], [r * 0.22, -r * 0.26], [r * -0.05, 0], [r * 0.22, r * 0.26]], BLOOD_L, lw * 0.7);
    // 长戟
    var sw = Math.sin(t * 1.6) * r * 0.12;
    L(ctx, r * 0.2, r * 0.95, r * 1.9, r * 1.35 + sw, INK, r * 0.22);
    L(ctx, r * 0.2, r * 0.95, r * 1.9, r * 1.35 + sw, '#4a3423', r * 0.13);
    P(ctx, [[r * 1.85, r * 1.28 + sw], [r * 2.45, r * 1.42 + sw], [r * 1.9, r * 1.62 + sw]], BONE, lw * 0.7);
    P(ctx, [[r * 1.7, r * 1.2 + sw], [r * 1.95, r * 0.95 + sw], [r * 2.0, r * 1.35 + sw]], BLOOD, lw * 0.6);
    // 无面骨面具 + 红角
    E(ctx, r * 0.95, 0, r * 0.5, r * 0.46, 0, BONE, lw);
    hatch(ctx, r * 0.55, -r * 0.4, r * 0.65, r * 0.45, 5, 'rgba(10,6,4,0.45)', Math.max(1.2, r * 0.06));
    [-1, 1].forEach(function (side) {
      P(ctx, [[r * 0.75, side * r * 0.4], [r * 0.25, side * r * 1.05], [r * 0.95, side * r * 0.62]], BLOOD, lw * 0.7);
      eye(ctx, r * 1.08, side * r * 0.2, Math.max(2.2, r * 0.09), dead);
    });
    L(ctx, r * 1.32, -r * 0.14, r * 1.32, r * 0.14, INK, Math.max(2, r * 0.09)); // 无口竖缝
    rim(ctx, r * 0.3, -r * 0.85, -r * 0.6, -r * 0.75, Math.max(1.8, r * 0.08));
    ctx.restore();
  }

  /* ============ 雾行者 ============ */
  function drawMist(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.2, r * 0.16);
    ctx.save();
    // 雾尾
    for (var i = 0; i < 4; i++) {
      ctx.fillStyle = 'rgba(90,100,115,' + (0.34 - i * 0.07) + ')';
      ctx.beginPath();
      ctx.ellipse(-r * (0.7 + i * 0.5), Math.sin(t * 2.4 + i * 1.3) * r * 0.3, r * (0.75 - i * 0.1), r * (0.6 - i * 0.08), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 破斗篷
    var pts = [[r * 0.6, -r * 0.6], [r * 1.0, -r * 0.15], [r * 1.0, r * 0.15], [r * 0.6, r * 0.6]];
    for (i = 0; i <= 6; i++) pts.push([-r * (0.85 + (i % 2) * 0.5), r * 0.8 - i * r * 0.27]);
    P(ctx, pts, '#2e2c28', lw);
    hatch(ctx, -r * 0.7, -r * 0.55, r * 1.2, r * 0.65, 8, 'rgba(6,8,12,0.6)', Math.max(1.2, r * 0.08));
    [-1, 1].forEach(function (side) { // 雾爪
      var hx = r * 1.35, hy = side * r * 0.85 + Math.sin(t * 3 + side) * r * 0.14;
      L(ctx, r * 0.5, side * r * 0.5, hx, hy, INK, r * 0.3);
      L(ctx, r * 0.5, side * r * 0.5, hx, hy, '#4a463e', r * 0.19);
      claws(ctx, hx, hy, r * 0.45, side * 0.3);
    });
    E(ctx, r * 0.82, 0, r * 0.46, r * 0.44, 0, '#b8b0a0', lw); // 苍白面具
    eye(ctx, r * 0.98, -r * 0.18, Math.max(2, r * 0.1), dead);
    eye(ctx, r * 0.98, r * 0.18, Math.max(2, r * 0.1), dead);
    E(ctx, r * 1.12, 0, r * 0.14, r * 0.2, 0, INK, 0); // 黑口
    rim(ctx, r * 0.35, -r * 0.58, r * 0.95, -r * 0.35, Math.max(1.4, r * 0.08));
    ctx.restore();
  }

  /* ============ 裂口诡 ============ */
  function drawSplitter(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.4, r * 0.16);
    var open = dead ? 0.7 : 0.45 + Math.sin(t * 2.2) * 0.25;
    ctx.save();
    [-1, 1].forEach(function (side) {
      var sw = Math.sin(t * 2 + (side > 0 ? Math.PI : 0)) * r * 0.25;
      L(ctx, -r * 0.2, side * r * 0.8, r * 0.55 + sw, side * r * 1.3, INK, r * 0.44);
      L(ctx, -r * 0.2, side * r * 0.8, r * 0.55 + sw, side * r * 1.3, CORPSE_D, r * 0.32);
      claws(ctx, r * 0.62 + sw, side * r * 1.32, r * 0.4, side * 0.35);
    });
    P(ctx, [[r * 0.8, -r * 0.75], [r * 0.25, -r * 1.05], [-r * 0.75, -r * 0.9], [-r * 1.1, 0],
            [-r * 0.75, r * 0.9], [r * 0.25, r * 1.05], [r * 0.8, r * 0.75], [r * 1.05, 0]], '#3a2622', lw);
    hatch(ctx, -r * 0.9, -r * 0.8, r * 1.3, r * 0.8, 9, 'rgba(12,4,8,0.6)', Math.max(1.3, r * 0.07));
    // 腹腔巨口（竖裂）
    E(ctx, r * 0.45, 0, r * (0.34 + open * 0.2), r * 0.78, 0, '#2a0d14', lw * 0.8);
    for (var i = 0; i < 6; i++) {
      var ty = -r * 0.62 + i * r * 0.25;
      P(ctx, [[r * (0.45 - open * 0.28), ty - r * 0.09], [r * 0.45, ty], [r * (0.45 - open * 0.28), ty + r * 0.09]], BONE, 1);
      P(ctx, [[r * (0.45 + open * 0.28), ty - r * 0.09], [r * 0.45, ty], [r * (0.45 + open * 0.28), ty + r * 0.09]], BONE, 1);
    }
    // 内里小犬眼（裂开前兆）
    eye(ctx, r * 0.45, -r * 0.3, Math.max(1.8, r * 0.07), dead);
    eye(ctx, r * 0.45, r * 0.3, Math.max(1.8, r * 0.07), dead);
    eye(ctx, r * 0.85, -r * 0.55, Math.max(2, r * 0.09), dead);
    eye(ctx, r * 0.85, r * 0.55, Math.max(2, r * 0.09), dead);
    rim(ctx, r * 0.25, -r * 1.0, -r * 0.75, -r * 0.85, Math.max(1.6, r * 0.08));
    ctx.restore();
  }

  /* ============ 骨翼诡 ============ */
  function drawBonewing(ctx, e, dead) {
    var r = e.r, t = dead ? 0 : (e.bob || 0), lw = Math.max(2.2, r * 0.15);
    var flap = dead ? 0.15 : Math.sin(t * 5.2) * 0.55;
    ctx.save();
    [-1, 1].forEach(function (side) { // 骨翼：指骨 + 破膜
      var tipX = -r * 0.55, tipY = side * r * (2.0 - flap * 0.7);
      var midX = r * 0.25, midY = side * r * (1.35 - flap * 0.45);
      P(ctx, [[r * 0.35, side * r * 0.3], [midX, midY], [tipX, tipY],
              [-r * 0.95, side * r * (1.15 - flap * 0.4)], [-r * 0.75, side * r * 0.45]], 'rgba(70,58,48,0.92)', lw * 0.8);
      // 指骨
      L(ctx, r * 0.35, side * r * 0.3, midX, midY, BONE, Math.max(2, r * 0.13));
      L(ctx, midX, midY, tipX, tipY, BONE, Math.max(1.8, r * 0.11));
      L(ctx, midX, midY, -r * 0.95, side * r * (1.15 - flap * 0.4), BONE_D, Math.max(1.6, r * 0.1));
      hatch(ctx, -r * 0.6, side > 0 ? r * 0.6 : -r * 1.3, r * 0.9, r * 0.6, 6, 'rgba(10,6,4,0.5)', Math.max(1.1, r * 0.06));
    });
    // 躯干
    P(ctx, [[r * 0.95, -r * 0.42], [r * 0.3, -r * 0.62], [-r * 0.7, -r * 0.5], [-r * 1.05, 0],
            [-r * 0.7, r * 0.5], [r * 0.3, r * 0.62], [r * 0.95, r * 0.42], [r * 1.15, 0]], CORPSE_D, lw);
    for (var i = 0; i < 4; i++) { // 肋骨
      ctx.strokeStyle = BONE; ctx.lineWidth = Math.max(1.6, r * 0.1); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(r * (0.35 - i * 0.3), -r * 0.52);
      ctx.quadraticCurveTo(r * (0.18 - i * 0.3), 0, r * (0.35 - i * 0.3), r * 0.52); ctx.stroke();
    }
    // 头：骨喙
    E(ctx, r * 1.0, 0, r * 0.42, r * 0.38, 0, BONE, lw * 0.8);
    P(ctx, [[r * 1.3, -r * 0.16], [r * 1.85, 0], [r * 1.3, r * 0.16]], CORPSE_L, lw * 0.7);
    eye(ctx, r * 1.08, -r * 0.18, Math.max(2, r * 0.1), dead);
    eye(ctx, r * 1.08, r * 0.18, Math.max(2, r * 0.1), dead);
    claws(ctx, -r * 0.55, -r * 0.45, r * 0.4, -2.6);
    claws(ctx, -r * 0.55, r * 0.45, r * 0.4, 2.6);
    rim(ctx, r * 0.3, -r * 0.6, -r * 0.7, -r * 0.48, Math.max(1.4, r * 0.08));
    ctx.restore();
  }

  /* ===== v22 伪3D体积：离屏渲染本体→暗色侧壁挤出(屏幕向下)→本体抬升+顶光 =====
     2D俯视也要有高度：侧壁=墨黑剪影逐层下移，顶面受烛光，脚下接触影由combat画。 */
  var _oc = null, _tc = null;
  var HEIGHT = { walker:0.34, dog:0.34, runner:0.3, dogking:0.52, monkey:0.58, worm:0.44, bride:0.95,
                 brute:0.72, boss:0.85, mist:0.3, splitter:0.52, bonewing:0.26 };
  function extrude(orig) {
    return function (ctx, e, dead) {
      var r = e.r || 16;
      if (typeof document === 'undefined' || !document.createElement) { orig(ctx, e, dead); return; }
      var S = Math.ceil(r * 6.4), half = S / 2;
      if (!_oc) { _oc = document.createElement('canvas'); _tc = document.createElement('canvas'); }
      if (_oc.width < S) { _oc.width = _oc.height = S; _tc.width = _tc.height = S; }
      var o = _oc.getContext('2d'), t = _tc.getContext('2d');
      o.clearRect(0, 0, _oc.width, _oc.height);
      o.save(); o.translate(half, half); orig(o, e, dead); o.restore();
      // 侧壁剪影：本体 alpha 染墨黑偏暖
      t.clearRect(0, 0, _tc.width, _tc.height);
      t.globalCompositeOperation = 'source-over';
      t.drawImage(_oc, 0, 0, S, S, 0, 0, S, S);
      t.globalCompositeOperation = 'source-in';
      t.fillStyle = '#33241a'; t.fillRect(0, 0, _tc.width, _tc.height);
      t.globalCompositeOperation = 'source-over';
      var hgt = r * (HEIGHT[e.type] || 0.4) * 1.35 * (dead ? 0.35 : 1) * (e._up ? 0.45 : 1);
      // v24.1 立牌本地坐标：屏幕向下 = 人形本地 -x / 四足本地 +y（不再用朝向角，防转躺）
      var dx = e._up ? -1 : 0, dy = e._up ? 0 : 1;
      var lift = hgt * 0.85;
      ctx.save();
      // 侧壁：从地面层逐层叠到顶面下缘，越靠下越暗
      var steps = Math.max(3, Math.round(hgt / 2.2));
      for (var i = steps; i >= 1; i--) {
        var f = i / steps;
        ctx.globalAlpha = 0.55 + 0.45 * f;
        ctx.drawImage(_tc, 0, 0, S, S, -half + dx * (hgt * f - lift), -half + dy * (hgt * f - lift), S, S);
      }
      ctx.globalAlpha = 1;
      // 顶面本体抬升
      ctx.drawImage(_oc, 0, 0, S, S, -half - dx * lift, -half - dy * lift, S, S);
      // 吃光：朝诡火一侧暖色轮廓光（剪影染色偏移叠加）+ 顶面提亮
      var C = DL.CONFIG || {};
      var fx = (C.CORE_X || 0) - (e.x || 0), fy = (C.CORE_Y || 0) - (e.y || 0);
      var fl = Math.hypot(fx, fy) || 1; fx /= fl; fy /= fl;
      // 世界方向→屏幕方向（等距投影）→立牌本地方向
      var sx = (fx - fy) * Math.SQRT1_2, sy = (fx + fy) * Math.SQRT1_2 / 2;
      var sl = Math.hypot(sx, sy) || 1; sx /= sl; sy /= sl;
      var flip = e._flip || 1;
      var lx = e._up ? -sy : flip * sx, ly = e._up ? flip * sx : sy;
      t.clearRect(0, 0, _tc.width, _tc.height);
      t.globalCompositeOperation = 'source-over';
      t.drawImage(_oc, 0, 0, S, S, 0, 0, S, S);
      t.globalCompositeOperation = 'source-in';
      t.fillStyle = '#ff8a3c'; t.fillRect(0, 0, _tc.width, _tc.height);
      t.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = dead ? 0.05 : 0.22;
      ctx.drawImage(_tc, 0, 0, S, S, -half - dx * lift + lx * r * 0.16, -half - dy * lift + ly * r * 0.16, S, S);
      ctx.globalAlpha = 0.10;
      ctx.drawImage(_tc, 0, 0, S, S, -half - dx * lift, -half - dy * lift - r * 0.22, S, S);
      ctx.restore();
      ctx.restore(); // 顶光另起一层
      ctx.save();
      ctx.translate(-dx * lift, -dy * lift);
      ctx.globalCompositeOperation = 'lighter';
      var g = ctx.createRadialGradient(-r * 0.3, -r * 0.55, 0, 0, 0, r * 1.9);
      g.addColorStop(0, 'rgba(255,176,92,0.16)');
      g.addColorStop(0.55, 'rgba(255,140,70,0.05)');
      g.addColorStop(1, 'rgba(255,140,70,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 1.75, r * 1.35, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
  }
  DL.Combat._extrudeHeight = HEIGHT;
  DL.Combat._drawDog = extrude(drawDog);
  DL.Combat._drawMonkey = extrude(drawMonkey);
  DL.Combat._drawWorm = extrude(drawWorm);
  DL.Combat._drawBride = extrude(drawBride);
  DL.Combat._drawBrute = extrude(drawBrute);
  DL.Combat._drawBoss = extrude(drawBoss);
  DL.Combat._drawMist = extrude(drawMist);
  DL.Combat._drawSplitter = extrude(drawSplitter);
  DL.Combat._drawBonewing = extrude(drawBonewing);
  DL.Combat._ddStyle = 'darkest-dungeon-v22-3d';
})();
/* v25 站立精灵 + v26.1 合并适配 v24.1 直立变换：combat 已做 flip 翻转/人形-90°/体型封顶，
   精灵不再抵消朝向角（否则躺倒）；人形按 flip 符号转回头朝上，四足抵消 0.84 压扁；
   高度封顶贴合名牌位（普通≈2.1-2.6r，精英≤3.2r），死亡翻倒由 combat 统一处理。 */
(function(){var DL=window.DL;if(!DL||!DL.Combat)return;var imgs={},ready={};
function img(t){if(!imgs[t]&&DL.MonsterSprites&&DL.MonsterSprites[t]){var i=new Image();i.onload=function(){ready[t]=1};i.src=DL.MonsterSprites[t];imgs[t]=i}return imgs[t]}
var H={walker:2.0,dog:2.1,runner:2.1,dogking:2.9,monkey:2.5,worm:2.4,bride:2.9,brute:2.9,boss:3.2,mist:2.6,splitter:2.6,bonewing:2.7};
function draw(ctx,e,dead){var t=e.type||'dog';var i=img(t);if(!i||!ready[t])return false;
 var r=e.r||16;ctx.save();
 if(e._up)ctx.rotate(Math.PI/2); // 恒+90抵消combat的-90，flip只镜像；按flip变号会上下颠倒else ctx.scale(1,1/0.84);
 var h=r*(H[t]||2.4),w=h*i.width/i.height;
 var bob=dead?0:Math.abs(Math.sin(e.bob||0))*r*0.10;
 ctx.drawImage(i,-w/2,-h+r*0.75-bob,w,h);ctx.restore();return true}
var map={_drawDog:'dog',_drawMonkey:'monkey',_drawWorm:'worm',_drawBride:'bride',_drawBrute:'brute',_drawBoss:'boss',_drawMist:'mist',_drawSplitter:'splitter',_drawBonewing:'bonewing'};
Object.keys(map).forEach(function(k){var orig=DL.Combat[k];DL.Combat[k]=function(ctx,e,dead){var ee=Object.assign({},e);if(k==='_drawDog'&&!DL.MonsterSprites[e.type])ee.type='dog';if(!draw(ctx,ee,dead))orig(ctx,e,dead)}});
DL.Combat._spriteStyle='ai-standing-v261-merged';})();
