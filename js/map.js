// map.js —— 朔风荒原地图：程序绘制古代荒原地面 + 资源点采集 + 雾气/余烬/浮字等氛围特效
window.DL = window.DL || {};

DL.Map = {
  // 每天黎明刷新资源点（木材/石料/诡石/物资箱），避开祭坛与彼此。
  // 四种物资全部在罩外荒原，点击后林夜自动赶路过去采集。
  spawnResources: function (state) {
    var C = DL.CONFIG;
    if (!state.worldSeed) state.worldSeed = Math.floor(Math.random() * 1e9) + 1;
    if (!state.weather) DL.rollWeather(state);
    this.genDecor(state);
    // 种子随机：同种子+天数 → 同布局（可复现）；构成/富集点每日变化
    var rng = DL.makeRng(state.worldSeed ^ Math.imul(state.day || 1, 2654435761));
    // v8 大地图：资源点数量随地图面积增加（原 10 → 22），散布荒原各处
    // v13 物资箱珍贵化：不再满大街，每天至多 1 只前人遗箱且只刷远荒
    var defs = ['tree','tree','tree','tree','tree','tree','stone','stone','stone','stone','stone',
                'tree','tree','stone','tree','stone','tree','stone'];
    var extra = rng();
    if (extra < 0.4) defs.push('crate');
    else if (extra < 0.7) defs.push('tree');
    else defs.push('stone');
    if ((state.campTier || 1) >= 3) defs.push(rng() < 0.5 ? 'tree' : 'stone');
    if ((state.campTier || 1) >= 5) defs.push('stone');

    // 罩外下界随营地等级同步：护罩长大了资源必须跟着往外让，
    // 否则村落/城镇/巨城会把树石刷进光圈里。
    var shieldR = DL.Base.shieldRadius(state);
    var minD = shieldR + 48;
    // v8 大地图：资源点散布到整个荒原（4800×2800），远处更肥，鼓励滚动探索
    var maxD = C.RESOURCE_MAX_D || 1950;
    if (maxD < minD + 70) maxD = minD + 70;   // 极端等级兜底

    state.nodes = [];
    for (var i = 0; i < defs.length; i++) {
      var type = defs[i], x = 0, y = 0, ok = false;
      for (var t = 0; t < 400 && !ok; t++) {
        var a = rng() * Math.PI * 2;
        var dLo = type === 'crate' ? Math.max(minD, 1050) : minD;
        var d = dLo + rng() * Math.max(60, maxD - dLo);
        x = C.CORE_X + Math.cos(a) * d;
        y = C.CORE_Y + Math.sin(a) * d * 0.72;
        if (x < 680 || x > 4200 || y < 360 || y > 1600) continue; // v15 当前章只在江北荒原
        // 用椭圆判定：护罩绘制是 ellipse(R, R*0.94)，圆判定会在南北方向漏判
        var ex = (x - C.CORE_X) / (shieldR + 24);
        var ey = (y - C.CORE_Y) / ((shieldR + 24) * 0.94);
        if (ex * ex + ey * ey < 1) continue;
        ok = true;
        for (var lm2 = 0; lm2 < (C.LANDMARKS || []).length; lm2++) if (Math.hypot(x-C.LANDMARKS[lm2].x,y-C.LANDMARKS[lm2].y) < 90) { ok=false; break; }
        if (ok) for (var st2 = 0; st2 < (C.STATIONS || []).length; st2++) if (Math.hypot(x-C.STATIONS[st2].x,y-C.STATIONS[st2].y) < 90) { ok=false; break; }
        if (!ok) continue;
        for (var j = 0; j < state.nodes.length; j++) {
          if (Math.hypot(x - state.nodes[j].x, y - state.nodes[j].y) < 86) { ok = false; break; }
        }
      }
      var rich = rng() < 0.22;
      // 天数衰减：越往后荒原越被搜刮干净，下限 0.55
      var dayDecay = Math.max(0.55, 1 - (Math.max(1, state.day || 1) - 1) * 0.045);
      // 距离富集：越远离营地越肥（上限 +50%）
      var distN = Math.hypot(x - C.CORE_X, (y - C.CORE_Y) / 0.72);
      var farBonus = 1 + Math.min(0.5,
        Math.max(0, (distN - minD) / ((maxD - minD) || 1)) * 0.5);
      var amount = Math.max(3, Math.round(
        C.NODES[type].amount * dayDecay * farBonus * (rich ? 1.75 : (0.85 + rng() * 0.4))
      ));
      var rarity = null;
      if (type === 'crate') { // DeepSeek稀有度 70/25/5，开3次耗尽
        var rr = rng(); rarity = rr < 0.70 ? 'common' : (rr < 0.95 ? 'rare' : 'epic');
        amount = 3;
      }
      state.nodes.push({
        type: type, x: x, y: y, rich: rich, rarity: rarity,
        remain: amount, max: amount, cd: 0, pulse: 0
      });
    }
    // v7 探索点：与资源点同一批刷新，分布在罩外远处
    this.spawnSites(state, rng);
  },

  // v7 核心玩法：荒原探索点（遗迹/流民/诡巢/商队）。
  // 每天黎明刷新，走去点击触发事件；营地等级越高点越多。
  spawnSites: function (state, rng) {
    var C = DL.CONFIG;
    rng = rng || DL.makeRng((state.worldSeed || 1) ^ Math.imul(state.day || 1, 40503));
    var kinds = ['refugees','ruin','abandoned','caravan','lair','faction']; // v30.7 荒野宝箱不在地图刷，改解锁/探索概率抽奖
    var off = (state.day || 1) % kinds.length; kinds = kinds.slice(off).concat(kinds.slice(0, off));
    var count = (C.SITE_COUNT || 4) + (state.campTier >= 3 ? 1 : 0);
    state.sites = [];
    for (var i = 0; i < count; i++) {
      var type = kinds[i % kinds.length];
      var tier = (C.SITE_TIERS || {})[type] || [900, 1800];
      var x = 0, y = 0, ok = false;
      for (var t = 0; t < 160 && !ok; t++) {
        var a = rng() * Math.PI * 2;
        var d = tier[0] + rng() * (tier[1] - tier[0]);
        x = C.CORE_X + Math.cos(a) * d; y = C.CORE_Y + Math.sin(a) * d * 0.72;
        if (x < 720 || x > 4150 || y < 390 || y > 1580) continue; // v15 探索不越过大江
        ok = true;
        for (var j = 0; j < state.sites.length; j++) if (Math.hypot(x-state.sites[j].x,y-state.sites[j].y) < 460) { ok=false; break; }
        if (ok) for (var k = 0; k < (C.STATIONS||[]).length; k++) if (Math.hypot(x-C.STATIONS[k].x,y-C.STATIONS[k].y) < 340) { ok=false; break; }
        if (ok) for (var m = 0; m < (C.LANDMARKS||[]).length; m++) if (Math.hypot(x-C.LANDMARKS[m].x,y-C.LANDMARKS[m].y) < 300) { ok=false; break; }
      }
      if (ok) state.sites.push({ type: type, x: x, y: y, done: false, pulse: rng() * 6.28 });
    }
  },

  // v11 迷雾：已点燃站点半径 + 玩家/斥候身边小半径 = 已揭图（文明6式）
  isRevealed: function (state, x, y) {
    var C = DL.CONFIG, list = C.STATIONS || [], lit = state.stations || {};
    for (var i = 0; i < list.length; i++) {
      var st = list[i];
      if (!lit[st.id]) continue;
      var r = st.home ? (C.FOG ? C.FOG.HOME_R : 980) : (st.revealR || 820);
      if (Math.hypot(x - st.x, y - st.y) <= r) return true;
    }
    var p = state.player;
    if (p && Math.hypot(x - p.x, y - p.y) <= (C.FOG ? C.FOG.PLAYER_R : 360)) return true;
    var sc = state.scout;
    if (sc && sc.active && Math.hypot(x - sc.x, y - sc.y) <= (C.FOG ? C.FOG.SCOUT_R : 320)) return true;
    return false;
  },
  // 迷雾层：低分离屏（10 世界单位/像素）+ 平滑放大，边缘天然柔和
  drawFog: function (ctx, state) {
    var C = DL.CONFIG;
    if (typeof document === 'undefined' || !document.createElement) return;
    var gw = Math.ceil(C.WORLD_W / 10), gh = Math.ceil(C.WORLD_H / 10);
    var litKey = Object.keys(state.stations || {}).sort().join(',');
    var px = state.player ? Math.round(state.player.x / 60) : 0;
    var py = state.player ? Math.round(state.player.y / 60) : 0;
    var sc = state.scout;
    var sx = sc && sc.active ? Math.round(sc.x / 60) : -1;
    var sy = sc && sc.active ? Math.round(sc.y / 60) : -1;
    var key = litKey + '|' + px + ',' + py + '|' + sx + ',' + sy;
    if (!this._fogCv) { this._fogCv = document.createElement('canvas'); this._fogCv.width = gw; this._fogCv.height = gh; this._fogKey = ''; }
    if (this._fogKey !== key) {
      this._fogKey = key;
      var fctx = this._fogCv.getContext('2d');
      if (!fctx.createImageData || !fctx.putImageData) { this._fogKey = key; return; }
      var img = fctx.createImageData(gw, gh), d = img.data;
      // 柔边：按到最近揭图圆的距离渐变 alpha（文明6式过渡带）
      var centers = [];
      var lit2 = state.stations || {};
      for (var ci = 0; ci < (C.STATIONS || []).length; ci++) {
        var cst = C.STATIONS[ci];
        if (lit2[cst.id]) centers.push([cst.x, cst.y, cst.home ? C.FOG.HOME_R : (cst.revealR || 820)]);
      }
      if (state.player) centers.push([state.player.x, state.player.y, C.FOG.PLAYER_R]);
      if (state.scout && state.scout.active) centers.push([state.scout.x, state.scout.y, C.FOG.SCOUT_R]);
      for (var gy = 0; gy < gh; gy++) for (var gx = 0; gx < gw; gx++) {
        var o = (gy * gw + gx) * 4;
        var wx = gx * 10 + 5, wy = gy * 10 + 5, over = 1e9;
        for (var cj = 0; cj < centers.length; cj++) {
          var dd = Math.hypot(wx - centers[cj][0], wy - centers[cj][1]) - centers[cj][2];
          if (dd < over) over = dd;
        }
        var a = over <= 0 ? 0 : Math.min(242, Math.round(over / 140 * 242));
        d[o] = 7; d[o + 1] = 12; d[o + 2] = 17; d[o + 3] = a;
      }
      fctx.putImageData(img, 0, 0);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._fogCv, 0, 0, C.WORLD_W, C.WORLD_H);
    ctx.restore();
  },
  drawScout: function (ctx, state) {
    var sc = state.scout;
    if (!sc || !sc.active) return;
    ctx.save(); DL.Iso.anchor(ctx, sc.x, sc.y);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(sc.x, sc.y + 8, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2c3e46'; ctx.strokeStyle = '#3ad6c3'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(sc.x, sc.y - 6, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9f4ee'; ctx.font = 'bold 10px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('探', sc.x, sc.y - 6);
    ctx.fillStyle = 'rgba(217,244,238,0.9)'; ctx.font = '600 10px sans-serif';
    ctx.fillText('斥候·阿青', sc.x, sc.y + 16);
    ctx.restore();
  },

  // v8 大地图小地图：把整个世界缩略画到右上角 canvas，标注玩家/营地/资源/探索点。
  drawMinimap: function (state) {
    if (typeof document === 'undefined') return;
    var cv = document.getElementById('minimap');
    if (!cv || !cv.getContext) return;
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    var C = DL.CONFIG, W = cv.width, H = cv.height;
    var sx = W / C.WORLD_W, sy = H / C.WORLD_H;
    // v11 底：未揭图全黑（青石墨色），只画已点燃站点揭开的圆域
    ctx.fillStyle = '#070c11'; ctx.fillRect(0, 0, W, H);
    // v15 小说骨架带（诡皮地图已知方位，低透明；站点仍迷雾隐藏）
    var mmCols=['#17394f','#4a3a24','#1d5468','#274d30','#4d4426','#5a2c28','#44351f'];
    (C.REGIONS||[]).forEach(function(r,i){ ctx.fillStyle=mmCols[i]||'#222'; ctx.globalAlpha=0.85; ctx.fillRect(0,r.y0*sy,W,(r.y1-r.y0)*sy); ctx.globalAlpha=1;
      });
    (C.LANDMARKS||[]).forEach(function(lm){ if(!DL.Map.isRevealed(state,lm.x,lm.y))return; ctx.fillStyle='#f0c973'; ctx.beginPath(); ctx.arc(lm.x*sx,lm.y*sy,3,0,6.29); ctx.fill(); });
    ctx.strokeStyle='rgba(255,72,58,0.65)'; ctx.beginPath(); ctx.moveTo(0,300*sy); ctx.lineTo(W,300*sy); ctx.moveTo(0,4180*sy); ctx.lineTo(W,4180*sy); ctx.stroke();
    var litMap = state.stations || {};
    for (var li = 0; li < (C.STATIONS || []).length; li++) {
      var lst = C.STATIONS[li];
      if (!litMap[lst.id]) continue;
      var lr = lst.home ? C.FOG.HOME_R : (lst.revealR || 820);
      ctx.fillStyle = '#232d33';
      ctx.beginPath(); ctx.ellipse(lst.x * sx, lst.y * sy, lr * sx, lr * sy, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (state.player) { ctx.fillStyle = 'rgba(58,214,195,0.10)'; ctx.beginPath(); ctx.ellipse(state.player.x * sx, state.player.y * sy, C.FOG.PLAYER_R * sx, C.FOG.PLAYER_R * sy, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = 'rgba(143,116,68,0.16)'; ctx.lineWidth = 1;
    for (var gx = 0; gx <= 4; gx++) { ctx.beginPath(); ctx.moveTo(gx * W / 4, 0); ctx.lineTo(gx * W / 4, H); ctx.stroke(); }
    for (var gy = 0; gy <= 3; gy++) { ctx.beginPath(); ctx.moveTo(0, gy * H / 3); ctx.lineTo(W, gy * H / 3); ctx.stroke(); }
    // 视野框（当前镜头看到的世界范围）：平滑插值，镜头跟随的微抖不传到小地图
    if (DL.Game && DL.Game.view && DL.Game.view.cssScale) {
      var v = DL.Game.view;
      var tx = Math.max(0, -v.cssOx / v.cssScale) * sx, ty = Math.max(0, -v.cssOy / v.cssScale) * sy;
      var tw = v.w / v.cssScale * sx, th = v.h / v.cssScale * sy;
      var mv = this._mmView;
      if (!mv) mv = this._mmView = { x: tx, y: ty, w: tw, h: th };
      var mk = 0.35;
      mv.x += (tx - mv.x) * mk; mv.y += (ty - mv.y) * mk;
      mv.w += (tw - mv.w) * mk; mv.h += (th - mv.h) * mk;
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1;
      ctx.strokeRect(mv.x, mv.y, mv.w, mv.h);
    }
    // 庇护罩范围
    var shieldR = DL.Base.shieldRadius(state);
    ctx.strokeStyle = 'rgba(255,72,58,0.75)'; // v13 原著红罩 ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(C.CORE_X * sx, C.CORE_Y * sy, shieldR * sx, shieldR * sy, 0, 0, Math.PI * 2); ctx.stroke();
    // 资源点
    if (state.nodes) for (var i = 0; i < state.nodes.length; i++) {
      var n = state.nodes[i];
      if (!this.isRevealed(state, n.x, n.y)) continue;
      ctx.fillStyle = n.remain > 0 ? 'rgba(150,200,140,0.75)' : 'rgba(90,90,90,0.5)';
      ctx.fillRect(n.x * sx - 1, n.y * sy - 1, 2.2, 2.2);
    }
    // 探索点（未探索金色，已探索暗）
    if (state.sites) for (var j = 0; j < state.sites.length; j++) {
      var st = state.sites[j];
      if (!this.isRevealed(state, st.x, st.y)) continue;
      ctx.fillStyle = st.done ? 'rgba(110,110,110,0.55)' : '#ffd058';
      ctx.beginPath(); ctx.arc(st.x * sx, st.y * sy, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    // v11 站点：未点燃不露（Evan 定版），只标已点燃
    var sts = C.STATIONS || [];
    for (var q = 0; q < sts.length; q++) {
      var sq = sts[q];
      if (!(state.stations || {})[sq.id]) continue;
      ctx.fillStyle = '#ff8a3d';
      ctx.beginPath(); ctx.arc(sq.x * sx, sq.y * sy, 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,157,59,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(sq.x * sx, sq.y * sy, 5.2, 0, Math.PI * 2); ctx.stroke();
    }
    // 营地核心（诡火橙点）
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath(); ctx.arc(C.CORE_X * sx, C.CORE_Y * sy, 3.6, 0, Math.PI * 2); ctx.fill();
    (C.REGIONS||[]).forEach(function(r){ var ry=r.y0*sy; if((r.y1-r.y0)*sy<16)return; ctx.font='700 15px sans-serif'; ctx.textAlign='left'; ctx.fillStyle='rgba(0,0,0,0.55)'; ctx.fillText(r.name.replace(/ /g,''),5,ry+16); ctx.fillStyle='rgba(240,220,180,0.95)'; ctx.fillText(r.name.replace(/ /g,''),4,ry+15); });
    // 玩家（白点 + 光晕）
    var p = state.player || { x: C.CORE_X, y: C.CORE_Y };
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(p.x * sx, p.y * sy, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.x * sx, p.y * sy, 2.6, 0, Math.PI * 2); ctx.fill();
  },

  // 随机地貌装饰（v27 瘦身成簇：不可采集的枯树/石/残垣/兽骨/雪丘
  // 不再满地图散布，改为三三两两成簇、簇间留大片空地，营地核心区外推；
  // 可采集资源点 spawnResources 不受影响）
  genDecor: function (state) {
    if (state.decor && state.decorSeed === state.worldSeed) return;
    var C = DL.CONFIG;
    var rng = DL.makeRng((state.worldSeed || 1) ^ 0x5f3759df);
    // 每簇一个主题 + 陪衬，簇内 2-3 件贴近摆放
    var themes = [ // v29 白骨扁平代码件下线，装饰全 AI 精灵
      ['deadtree', 'deadtree', 'rock'], ['rock', 'rock', 'drift'],
      ['deadtree', 'rock'], ['ruin', 'rock', 'drift'],
      ['ruin', 'rock'], ['deadtree', 'drift', 'rock'], ['rock', 'deadtree']
    ];
    state.decor = [];
    var centers = [], decorMax = (C.RESOURCE_MAX_D || 1950) * 0.98;
    var clusterN = 15; // v26 为 130 件散布，v27 约 15 簇共 32-40 件
    for (var ci = 0; ci < clusterN; ci++) {
      var cx = 0, cy = 0, ok = false;
      for (var tries = 0; tries < 40 && !ok; tries++) {
        var a = rng() * Math.PI * 2;
        var d = 470 + rng() * (decorMax - 470); // 核心区更干净：内圈 330→470
        cx = C.CORE_X + Math.cos(a) * d;
        cy = C.CORE_Y + Math.sin(a) * d * 0.72;
        if (cx < 720 || cx > 4160 || cy < 400 || cy > 1580) continue;
        ok = true;
        for (var k = 0; k < centers.length; k++) {
          var dx = cx - centers[k][0], dy = cy - centers[k][1];
          if (dx * dx + dy * dy < 300 * 300) { ok = false; break; } // 簇间大片空地
        }
      }
      if (!ok) continue;
      centers.push([cx, cy]);
      var theme = themes[Math.floor(rng() * themes.length)];
      var n = 2 + Math.floor(rng() * 2); // 每簇 2-3 件
      for (var i = 0; i < n; i++) {
        var oa = rng() * Math.PI * 2, od = i === 0 ? 0 : 26 + rng() * 44;
        state.decor.push({ kind: theme[i % theme.length],
          x: cx + Math.cos(oa) * od, y: cy + Math.sin(oa) * od * 0.72,
          s: 0.75 + rng() * 0.85, rot: rng() * Math.PI * 2, seed: rng() * 10,
          cluster: ci });
      }
    }
    state.decorSeed = state.worldSeed;
  },

  drawDecor: function (ctx, state) {
    if (!state.decor) return;
    var nb = state.nightBlend || 0;
    var _decor = state.decor.slice().sort(function(a,b){return (a.x+a.y)-(b.x+b.y);});
    for (var i = 0; i < _decor.length; i++) {
      var d = _decor[i];
      ctx.save(); ctx.translate(d.x, d.y); DL.Iso.upright(ctx); ctx.scale(d.s, d.s); // v23等距直立
      ctx.rotate(DL.Paper.sway(state.time, d.seed, d.kind === 'deadtree' ? 0.03 : 0.01)); // v24 纸片摇摆
      ctx.globalAlpha = 0.96;
      DL.Paper.contact(ctx, 0, 8, 18, 0.4);
      if (d.kind === 'deadtree' && this.drawWorldSprite(ctx,'deadtree',0,10,92,d.seed>5)) {
      } else if (d.kind === 'deadtree') {
        ctx.strokeStyle = '#241a12';
        ctx.lineCap = 'round';
        ctx.lineWidth = 6.5; // v24 扭曲枯树粗描边
        ctx.beginPath(); ctx.moveTo(0, 8); ctx.quadraticCurveTo(-2, -14, 2, -30); ctx.stroke();
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(0, -16); ctx.quadraticCurveTo(-13, -24, -19, -36);
        ctx.moveTo(1, -22); ctx.quadraticCurveTo(12, -30, 17, -42);
        ctx.moveTo(2, -29); ctx.quadraticCurveTo(-4, -40, -9, -48);
        ctx.moveTo(-13, -27); ctx.lineTo(-20, -30);
        ctx.moveTo(11, -33); ctx.lineTo(19, -34);
        ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = 'rgba(226,234,240,' + (0.22 - nb * 0.2) + ')';
        ctx.beginPath(); ctx.ellipse(-2, 7, 15, 4.2, 0, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 'rock' && this.drawWorldSprite(ctx,'stone',0,10,84,d.seed>5)) {
      } else if (d.kind === 'rock') {
        // v24.1 不规则石块簇：三块错落圆钝石+形态随 seed 变，粗描边平面色，去梯形帐篷/条纹
        var _rs = d.seed || 0;
        var _rocks = [[-11, 4, 11, '#6e6050'], [10, 5, 9, '#7d7060'], [0, -3, 14, '#8a7d68'], [14, 8, 5.5, '#5d5342']];
        for (var _ri = 0; _ri < _rocks.length; _ri++) {
          var _rx = _rocks[_ri][0] + Math.sin(_rs * 3.1 + _ri * 2.3) * 2.4;
          var _ry = _rocks[_ri][1] + Math.cos(_rs * 2.7 + _ri * 1.9) * 1.6;
          var _rr = _rocks[_ri][2] * (0.88 + 0.24 * Math.abs(Math.sin(_rs + _ri * 1.7)));
          ctx.fillStyle = _rocks[_ri][3];
          ctx.beginPath();
          for (var _rp = 0; _rp <= 7; _rp++) {
            var _ra = _rp / 7 * Math.PI * 2;
            var _rj = 1 + Math.sin(_rs * 5.3 + _ri * 3.7 + _rp * 2.9) * 0.17;
            var _px = _rx + Math.cos(_ra) * _rr * _rj, _py = _ry + Math.sin(_ra) * _rr * 0.78 * _rj;
            if (_rp === 0) ctx.moveTo(_px, _py); else ctx.lineTo(_px, _py);
          }
          ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3); ctx.stroke();
          ctx.strokeStyle = 'rgba(23,17,11,0.45)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(_rx - _rr * 0.3, _ry - _rr * 0.28); ctx.lineTo(_rx - _rr * 0.05, _ry + _rr * 0.3);
          ctx.moveTo(_rx + _rr * 0.34, _ry - _rr * 0.1); ctx.lineTo(_rx + _rr * 0.5, _ry + _rr * 0.34);
          ctx.stroke(); ctx.lineCap = 'butt';
        }
        ctx.fillStyle = 'rgba(232,242,250,' + (0.5 - nb * 0.2) + ')'; // 薄雪只点主石顶
        ctx.beginPath(); ctx.ellipse(-2, -14.5, 5, 1.6, -0.15, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 'ruin' && this.drawWorldSprite(ctx,(d.seed>5?'ruinwall2':'ruinwall'),0,10,98,d.seed>7.5)) {
      } else if (d.kind === 'ruin') {
        ctx.fillStyle = '#6e6050';
        ctx.fillRect(-20, -6, 40, 14); DL.Paper.ink(ctx, 3); ctx.strokeRect(-20, -6, 40, 14);
        ctx.fillStyle = '#5d5342';
        ctx.fillRect(-20, -16, 13, 12); ctx.fillRect(8, -22, 12, 18);
        ctx.strokeStyle = 'rgba(24,20,14,0.75)'; ctx.lineWidth = 1.1;
        for (var rb = 0; rb < 4; rb++) {
          ctx.beginPath(); ctx.moveTo(-20, -2 + rb * 4); ctx.lineTo(20, -2 + rb * 4); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(-7, -6); ctx.lineTo(-7, 8); ctx.moveTo(8, -22); ctx.lineTo(8, 8); ctx.stroke();
        ctx.fillStyle = 'rgba(232,242,250,' + (0.75 - nb * 0.25) + ')';
        ctx.fillRect(-21, -18.5, 15, 3); ctx.fillRect(7, -24.5, 14, 3);
        // 残垣窗洞只留暗缝+霜边：无暖光/无光圈，避免误认成可采集/可交互物
        ctx.fillStyle = 'rgba(12,14,18,0.9)';
        ctx.fillRect(11, -14, 5, 7);
        ctx.strokeStyle = 'rgba(226,234,240,' + (0.45 - nb * 0.15) + ')'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(10.4, -14.4); ctx.lineTo(16.6, -14.4); ctx.stroke();
        // 石板裂缝沿厚边走：下缘厚边先裂，再向板面分叉
        ctx.strokeStyle = 'rgba(20,16,12,0.75)'; ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-19, 7.4); ctx.lineTo(-11, 6.2); ctx.lineTo(-6, 7.6); ctx.lineTo(2, 6.4); ctx.lineTo(12, 7.5);
        ctx.moveTo(-11, 6.2); ctx.lineTo(-9, 2.4); ctx.moveTo(2, 6.4); ctx.lineTo(4.4, 2.8);
        ctx.stroke();
      } else if (d.kind === 'bones') {
        ctx.strokeStyle = '#e2d4b8';
        ctx.lineWidth = 4.2; ctx.lineCap = 'round';
        for (var rib2 = 0; rib2 < 4; rib2++) {
          ctx.beginPath();
          ctx.arc(-10 + rib2 * 7, 6, 13 - rib2 * 1.4, Math.PI * 1.05, Math.PI * 1.95);
          ctx.stroke();
        }
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(-16, 7); ctx.lineTo(16, 7); ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.fillStyle = 'rgba(222,212,188,' + (0.95 - nb * 0.2) + ')';
        ctx.beginPath(); ctx.ellipse(21, 3, 7.5, 5.5, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#14100c';
        ctx.beginPath(); ctx.arc(23.5, 1.5, 1.8, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 'drift' && this.drawWorldSprite(ctx,'snowdrift',0,10,96)) {
      } else { // drift 背风雪堆：西北风把雪堆在东南背风面，尾巴向东南拖，霜脊同向
        ctx.fillStyle = 'rgba(198,212,226,' + (0.35 - nb * 0.12) + ')';
        ctx.beginPath(); ctx.ellipse(16, 6, 20, 6.5, 0.32, 0, Math.PI * 2); ctx.fill();
        var dg = ctx.createRadialGradient(-6, -4, 2, 0, 2, 30);
        dg.addColorStop(0, 'rgba(238,246,252,' + (0.85 - nb * 0.3) + ')');
        dg.addColorStop(1, 'rgba(190,205,220,' + (0.25 - nb * 0.1) + ')');
        ctx.fillStyle = dg;
        ctx.beginPath(); ctx.ellipse(0, 2, 22, 7.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 - nb * 0.2) + ')'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(-4, -1, 17, 5.5, -0.08, Math.PI * 1.05, Math.PI * 1.8); ctx.stroke();
        // 霜脊：短弧线一律西北→东南排布，给荒原一个统一风向
        ctx.strokeStyle = 'rgba(240,248,255,' + (0.4 - nb * 0.15) + ')'; ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (var fr3 = 0; fr3 < 4; fr3++) {
          ctx.moveTo(-16 + fr3 * 8, -3 + fr3 * 2.2);
          ctx.quadraticCurveTo(-11 + fr3 * 8, -5.4 + fr3 * 2.2, -5 + fr3 * 8, -2.4 + fr3 * 2.2);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  },

  // 飘字：同类短时间合并计数（+1 木材 ×N / 护罩 -N 累计），不刷屏重叠
  addFloat: function (state, x, y, text, color, mergeKey) {
    if (mergeKey) {
      for (var i = 0; i < state.floaters.length; i++) {
        var f = state.floaters[i];
        if (f.mergeKey === mergeKey && f.life > 0.25) {
          f.count = (f.count || 1) + 1;
          var m = text.match(/^(.*?)(\d+)(.*)$/);
          if (m && f.baseNum !== undefined) {
            f.baseNum += parseInt(m[2], 10);
            f.text = m[1] + f.baseNum + m[3];
          } else {
            f.text = text;
          }
          f.x = x; f.y = Math.min(f.y, y);
          f.life = f.max;
          return;
        }
      }
      var mm = text.match(/^(.*?)(\d+)(.*)$/);
      state.floaters.push({ x: x, y: y, text: text, color: color || '#eaf2fa',
        life: 1.05, max: 1.05, mergeKey: mergeKey, count: 1,
        baseNum: mm ? parseInt(mm[2], 10) : undefined });
    } else {
      state.floaters.push({ x: x, y: y, text: text, color: color || '#eaf2fa', life: 0.9, max: 0.9 });
    }
    if (state.floaters.length > 40) state.floaters.shift();
  },

  addSparks: function (state, x, y, color, n) {
    // v10.4 流畅画质：2D 粒子减半（高画质全开，两档真实有别）
    if (DL.Quality && DL.Quality.get().particles < 1) n = Math.max(1, Math.round(n * DL.Quality.get().particles));
    for (var i = 0; i < n; i++) {
      if (state.particles.length > 160) break;
      var a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 120;
      state.particles.push({
        kind: 'spark', x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.25 + Math.random() * 0.25, max: 0.5,
        size: 1.5 + Math.random() * 1.8, color: color
      });
    }
  },

  // 白天采集：只采点击选中的资源点（赶到旁边后自动开采）
  updateGather: function (state, dt, targetNode) {
    var C = DL.CONFIG;
    var buffs = DL.Heroes.buffs(state);
    var p = state.player;
    var anyGather = false;
    for (var i = state.nodes.length - 1; i >= 0; i--) {
      var n = state.nodes[i];
      n.pulse = Math.max(0, n.pulse - dt);
      if (n.cd > 0) n.cd -= dt;
      if (state.phase !== 'day') continue;
      var d = Math.hypot(n.x - p.x, n.y - p.y);
      if (n === targetNode && d < C.GATHER_RANGE && n.remain > 0) {
        n.pulse = 0.3;
        anyGather = true;
        if (n.cd <= 0) {
          n.cd = ((n.type === 'crate' ? 1.15 : C.NODES[n.type].tick) || C.GATHER_TICK) / buffs.gatherMul / DL.weatherMods(state).gather / (1 + DL.Base.countType(state, 'warehouse') * 0.08);
          n.remain -= 1;
          // 入账：物资箱轮流开出木材/石料/诡石，其余按配置 res 字段
          var resField = C.NODES[n.type].res;
          var resName = C.NODES[n.type].name;
          if (resField === 'mixed') {
            // v13 遗箱按稀有度整包开（70/25/5），共3开耗尽；诡石仍只靠杀诡
            var bundle = n.rarity === 'epic' ? { wood: 26, stone: 22, food: 18 }
              : n.rarity === 'rare' ? { wood: 16, stone: 13, food: 10 } : { wood: 9, stone: 7, food: 5 };
            state.wood += bundle.wood; state.stone += bundle.stone; state.food = (state.food || 0) + bundle.food;
            var rname = n.rarity === 'epic' ? '史诗遗箱' : n.rarity === 'rare' ? '稀有遗箱' : '前人遗箱';
            this.addFloat(state, n.x, n.y - 30, rname + ' 木+' + bundle.wood + ' 石+' + bundle.stone + ' 粮+' + bundle.food, '#ffd058', 'res-wood');
            if (n.rarity === 'epic' && n.remain <= 0) { state.treasure = (state.treasure || 0) + 1;
              this.addFloat(state, n.x, n.y - 48, '异宝·天材地宝 +1', '#ff8a7a', 'res-scrap'); }
            DL.UI.flashResource(state, 'tree');
          } else {
            state[resField] += 1;
            this.addFloat(state, n.x, n.y - 24, '+1 ' + resName, C.NODES[n.type].color, 'res-' + resField);
            DL.UI.flashResource(state, n.type);
          }
          DL.Audio.gather(n.type);
          if (n.remain <= 0) {
            this.addSparks(state, n.x, n.y, C.NODES[n.type].color, 6);
            state.nodes.splice(i, 1);
          }
        }
      }
    }
    state.gathering = anyGather;
  },

  // 粒子 / 浮字 / 余烬（每帧都跑，不受暂停影响）
  updateFx: function (state, dt) {
    var i;
    for (i = state.floaters.length - 1; i >= 0; i--) {
      var f = state.floaters[i];
      f.life -= dt; f.y -= 26 * dt;
      if (f.life <= 0) state.floaters.splice(i, 1);
    }
    for (i = state.particles.length - 1; i >= 0; i--) {
      var pt = state.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      if (pt.kind === 'spark') { pt.vx *= 0.92; pt.vy *= 0.92; }
      if (pt.life <= 0) state.particles.splice(i, 1);
    }
    // 余烬：从画面下方缓缓飘起的火星
    state.emberT -= dt;
    if (state.emberT <= 0 && state.particles.length < 110) {
      state.emberT = 0.09 + Math.random() * 0.12;
      state.particles.push({
        kind: 'ember',
        x: Math.random() * DL.CONFIG.WORLD_W,
        y: DL.CONFIG.WORLD_H + 8,
        vx: (Math.random() - 0.35) * 22,
        vy: -(14 + Math.random() * 30),
        life: 4 + Math.random() * 4, max: 8,
        size: 1 + Math.random() * 1.6,
        color: Math.random() < 0.75 ? '#ffb45e' : '#ff7a3c'
      });
    }
  },

  // 确定性伪随机（同一坐标永远同一结果，地形不闪烁）
  _seedRand: function (seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  },

  // 时段判定（HUD 图标/剩余时间/天色共用）：一眼知道白天黑夜还剩多久
  skyPhase: function (state) {
    if (state.phase !== 'day') {
      return { icon: '☾', label: '永夜 · 守城', remain: '', sunPos: 1, tint: 'night' };
    }
    var mins = DL.Game ? DL.Game.clockMinutes(state) : 360;
    var left = Math.max(0, DL.CONFIG.DAY_END_MIN - mins);
    var lh = Math.floor(left / 60), lm = Math.round(left % 60);
    var remain = '距入夜 ' + (lh ? lh + '时' : '') + (lm || !lh ? lm + '分' : '');
    var label, tint;
    if (mins < 480) { label = '清晨 · 布防'; tint = 'dawn'; }
    else if (mins < 660) { label = '上午 · 布防'; tint = 'morning'; }
    else if (mins < 780) { label = '正午 · 布防'; tint = 'noon'; }
    else if (mins < 960) { label = '下午 · 布防'; tint = 'afternoon'; }
    else { label = '黄昏 · 布防'; tint = 'dusk'; }
    return {
      icon: mins >= 1020 ? '☾' : '☀', label: label, remain: remain,
      sunPos: Math.max(0, Math.min(1, (mins - 360) / 720)), tint: tint
    };
  },

  // 固定地理分区（地图设计层）：方位可读的五区 + 古道/北径/巡道环。
  // 全部扁平、低饱和、无暖光无底牌，不与罩外随机资源点混淆；种子固定不闪烁。
  // 在 drawGround 天色渐变之前调用，昼夜罩与天色会统一压暗这一层。
  drawMapDesign: function (ctx, state) {
    var C = DL.CONFIG, nb = state.nightBlend || 0, i, j;
    var cx = C.CORE_X, cy = C.CORE_Y;
    var self = this;
    var dim = 1 - nb * 0.42;   // 夜里整体压暗（天色/夜罩还会再压一层）
    var shieldR = (DL.Base && DL.Base.shieldRadius) ? DL.Base.shieldRadius(state) : C.SHIELD_RADIUS;
    function seed(n) { return self._seedRand(n); }
    // 离散装饰（松/岩片/瓦砾）避开当前护罩：营地扩张即清出空地，分区洗色与道路固定不动
    function outside(x, y, pad) {
      var ex = (x - cx) / (shieldR + pad), ey = (y - cy) / ((shieldR + pad) * 0.94);
      return ex * ex + ey * ey > 1;
    }
    function wash(x, y, rx, ry, rot, rgb, a) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, ry / rx);
      var g = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
      g.addColorStop(0, 'rgba(' + rgb + ',' + a + ')');
      g.addColorStop(0.66, 'rgba(' + rgb + ',' + (a * 0.52) + ')');
      g.addColorStop(1, 'rgba(' + rgb + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // ---- 分区洗色：西北深绿 / 东北灰褐 / 东南旧灰 / 西南冰蓝晕 ----
    wash(255, 208, 355, 178, -0.12, '32,56,42', 0.34 * dim);
    wash(1348, 202, 355, 172, 0.10, '98,84,68', 0.34 * dim);
    wash(1332, 664, 325, 168, -0.06, '76,70,62', 0.27 * dim);
    wash(258, 664, 305, 142, -0.07, '62,92,116', 0.20 * dim);

    // ---- 环营巡道：护罩外一圈压实土环（半径随护罩走，永远在罩外）----
    var ringR = shieldR + 36;
    ctx.strokeStyle = 'rgba(190,162,116,' + (0.15 * dim) + ')'; ctx.lineWidth = 16;
    ctx.beginPath(); ctx.ellipse(cx, cy, ringR, ringR * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(214,188,140,' + (0.13 * dim) + ')'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.ellipse(cx, cy, ringR, ringR * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(70,56,38,' + (0.26 * dim) + ')'; ctx.lineWidth = 1.6;
    ctx.setLineDash([15, 11]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, ringR - 8, (ringR - 8) * 0.94, 0, 0, Math.PI * 2);
    ctx.ellipse(cx, cy, ringR + 8, (ringR + 8) * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke(); ctx.setLineDash([]);
    // 巡道脚印刻痕（切向短痕，成批一描）
    ctx.strokeStyle = 'rgba(52,42,28,' + (0.30 * dim) + ')'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (i = 0; i < 40; i++) {
      var ra = i / 40 * Math.PI * 2 + seed(i * 3 + 901) * 0.06;
      if (Math.abs(ra - Math.PI / 2) < 0.07) continue;   // 南门出口留空
      var rx2 = cx + Math.cos(ra) * ringR, ry2 = cy + Math.sin(ra) * ringR * 0.94;
      ctx.moveTo(rx2 - Math.sin(ra) * 4, ry2 + Math.cos(ra) * 2.4);
      ctx.lineTo(rx2 + Math.sin(ra) * 4, ry2 - Math.cos(ra) * 2.4);
    }
    ctx.stroke();

    // ---- 东西向古道：弯曲土路横贯南门外，与南门土路在罩南交汇 ----
    var roadPts = [[-40, 742], [220, 796], [480, 766], [800, 798], [1080, 760], [1340, 800], [1640, 756]];
    function roadPath(dy) {
      ctx.beginPath();
      ctx.moveTo(roadPts[0][0], roadPts[0][1] + dy);
      for (var k = 1; k < roadPts.length - 1; k++) {
        ctx.quadraticCurveTo(roadPts[k][0], roadPts[k][1] + dy,
          (roadPts[k][0] + roadPts[k + 1][0]) / 2, (roadPts[k][1] + roadPts[k + 1][1]) / 2 + dy);
      }
      ctx.lineTo(roadPts[roadPts.length - 1][0], roadPts[roadPts.length - 1][1] + dy);
    }
    function roadY(x) {
      for (var k = 0; k < roadPts.length - 1; k++) {
        if (x <= roadPts[k + 1][0]) {
          var t = (x - roadPts[k][0]) / (roadPts[k + 1][0] - roadPts[k][0]);
          return roadPts[k][1] + (roadPts[k + 1][1] - roadPts[k][1]) * t;
        }
      }
      return roadPts[roadPts.length - 1][1];
    }
    ctx.strokeStyle = 'rgba(186,158,112,' + (0.17 * dim) + ')'; ctx.lineWidth = 37;
    roadPath(0); ctx.stroke();
    ctx.strokeStyle = 'rgba(205,180,134,' + (0.14 * dim) + ')'; ctx.lineWidth = 24;
    roadPath(0); ctx.stroke();
    ctx.strokeStyle = 'rgba(84,66,44,' + (0.24 * dim) + ')'; ctx.lineWidth = 1.7;
    roadPath(-17); ctx.stroke(); roadPath(17); ctx.stroke();
    // 车辙双线（断续磨损）
    ctx.strokeStyle = 'rgba(56,42,26,' + (0.34 * dim) + ')'; ctx.lineWidth = 2.3;
    ctx.setLineDash([26, 10]);
    roadPath(-7); ctx.stroke(); roadPath(7); ctx.stroke();
    ctx.setLineDash([]);
    // 路边石（贴路缘散布，扁平灰石成批一填 + 雪顶一描）
    ctx.fillStyle = 'rgba(104,102,98,' + (0.72 * dim + nb * 0.1) + ')';
    ctx.beginPath();
    var stonePts = [];
    for (i = 0; i < 30; i += 2) { // v27 路边石减半
      var stx = 26 + i * 53 + seed(i * 7 + 911) * 30;
      var side = seed(i * 7 + 912) < 0.5 ? -1 : 1;
      var sty = roadY(stx) + side * (21 + seed(i * 7 + 913) * 6);
      var str = 3.6 + seed(i * 7 + 914) * 3.6;
      stonePts.push([stx, sty, str]);
      ctx.moveTo(stx + str, sty);
      ctx.ellipse(stx, sty, str, str * 0.58, seed(i + 915) * 0.8 - 0.4, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(224,234,242,' + (0.38 * dim) + ')'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (i = 0; i < stonePts.length; i++) {
      ctx.moveTo(stonePts[i][0] - stonePts[i][2] * 0.7, stonePts[i][1] - stonePts[i][2] * 0.34);
      ctx.quadraticCurveTo(stonePts[i][0], stonePts[i][1] - stonePts[i][2] * 0.72,
        stonePts[i][0] + stonePts[i][2] * 0.7, stonePts[i][1] - stonePts[i][2] * 0.3);
    }
    ctx.stroke();

    // ---- 北向小径：自巡道环北侧蜿蜒入远山（窄于古道，单线脚印）----
    function northPath(dx) {
      ctx.beginPath();
      ctx.moveTo(804 + dx, 152);
      ctx.quadraticCurveTo(766 + dx, 108, 778 + dx, 74);
      ctx.quadraticCurveTo(788 + dx, 46, 796 + dx, 26);
    }
    ctx.strokeStyle = 'rgba(190,164,118,' + (0.15 * dim) + ')'; ctx.lineWidth = 15;
    northPath(0); ctx.stroke();
    ctx.strokeStyle = 'rgba(208,184,140,' + (0.12 * dim) + ')'; ctx.lineWidth = 8;
    northPath(0); ctx.stroke();
    ctx.strokeStyle = 'rgba(60,46,30,' + (0.32 * dim) + ')'; ctx.lineWidth = 2;
    ctx.setLineDash([3, 11]);
    northPath(-2.5); ctx.stroke(); northPath(2.5); ctx.stroke();
    ctx.setLineDash([]);

    // ---- 西南冻湖：冰蓝椭圆湖面 + 岸线 + 冰裂纹 ----
    var lakeX = 258, lakeY = 662, lakeRx = 232, lakeRy = 96, lakeRot = -0.07;
    ctx.fillStyle = 'rgba(18,26,34,' + (0.38 * dim) + ')';
    ctx.beginPath(); ctx.ellipse(lakeX, lakeY + 6, lakeRx + 5, lakeRy + 4, lakeRot, 0, Math.PI * 2); ctx.fill();
    var iceG = ctx.createLinearGradient(lakeX - lakeRx, lakeY - lakeRy, lakeX + lakeRx, lakeY + lakeRy);
    iceG.addColorStop(0, 'rgba(138,178,204,' + (0.52 * dim + nb * 0.08) + ')');
    iceG.addColorStop(0.55, 'rgba(96,138,172,' + (0.54 * dim + nb * 0.08) + ')');
    iceG.addColorStop(1, 'rgba(62,98,132,' + (0.56 * dim + nb * 0.08) + ')');
    ctx.fillStyle = iceG;
    ctx.beginPath(); ctx.ellipse(lakeX, lakeY, lakeRx, lakeRy, lakeRot, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(220,238,248,' + (0.16 * dim) + ')';
    ctx.beginPath(); ctx.ellipse(lakeX - 42, lakeY - 20, lakeRx * 0.72, lakeRy * 0.62, lakeRot, 0, Math.PI * 2); ctx.fill();
    // 岸线：外暗沿 + 雪岸亮沿（东南背风岸雪更厚）
    ctx.strokeStyle = 'rgba(34,46,56,' + (0.45 * dim) + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(lakeX, lakeY, lakeRx + 3, lakeRy + 3, lakeRot, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(216,230,240,' + (0.42 * dim) + ')'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(lakeX, lakeY, lakeRx, lakeRy, lakeRot, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(232,242,250,' + (0.34 * dim) + ')'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(lakeX, lakeY, lakeRx + 2, lakeRy + 2, lakeRot, Math.PI * 0.08, Math.PI * 0.72); ctx.stroke();
    // 冰裂纹：深蓝宽裂打底 + 霜白细裂叠上，种子固定、限在湖面内
    var crackDark = [], crackLight = [];
    for (i = 0; i < 11; i++) {
      var ca = seed(i * 13 + 921) * Math.PI * 2;
      var cd = 0.16 + seed(i * 13 + 922) * 0.5;
      var cpx = lakeX + Math.cos(ca) * lakeRx * cd, cpy = lakeY + Math.sin(ca) * lakeRy * cd;
      var cang = seed(i * 13 + 923) * Math.PI * 2;
      var pts = [[cpx, cpy]];
      for (j = 0; j < 4; j++) {
        cang += (seed(i * 17 + j + 924) - 0.5) * 1.1;
        cpx += Math.cos(cang) * (26 + seed(i * 19 + j + 925) * 34);
        cpy += Math.sin(cang) * (11 + seed(i * 23 + j + 926) * 15);
        var nx = (cpx - lakeX) / lakeRx, ny = (cpy - lakeY) / lakeRy;
        if (nx * nx + ny * ny > 0.86) break;
        pts.push([cpx, cpy]);
      }
      if (pts.length > 1) { crackDark.push(pts); crackLight.push(pts); }
    }
    function strokeCracks(list, style, w, off) {
      ctx.strokeStyle = style; ctx.lineWidth = w;
      ctx.beginPath();
      for (var a = 0; a < list.length; a++) {
        ctx.moveTo(list[a][0][0] + off, list[a][0][1] + off);
        for (var b = 1; b < list[a].length; b++) ctx.lineTo(list[a][b][0] + off, list[a][b][1] + off);
      }
      ctx.stroke();
    }
    strokeCracks(crackDark, 'rgba(38,66,92,' + (0.42 * dim) + ')', 2.6, 0);
    strokeCracks(crackLight, 'rgba(228,242,250,' + (0.48 * dim) + ')', 1.2, -0.8);
    // 冰面压力脊弧（冻胀隆起的霜线）
    ctx.strokeStyle = 'rgba(226,240,248,' + (0.30 * dim) + ')'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(lakeX - 30, lakeY + 6, lakeRx * 0.55, lakeRy * 0.52, lakeRot, Math.PI * 1.08, Math.PI * 1.72);
    ctx.ellipse(lakeX + 46, lakeY - 4, lakeRx * 0.42, lakeRy * 0.4, lakeRot, Math.PI * 0.12, Math.PI * 0.62);
    ctx.ellipse(lakeX - 96, lakeY + 22, lakeRx * 0.3, lakeRy * 0.34, lakeRot, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();

    // ---- 东北石原高地：等高线弧（向营地一侧展开）+ 扁平岩片 ----
    var hiX = 1372, hiY = 178;
    var contourR = [54, 98, 144, 192, 242];
    ctx.strokeStyle = 'rgba(202,182,150,' + (0.30 * dim) + ')'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (i = 0; i < contourR.length; i++) {
      var cr = contourR[i];
      ctx.moveTo(hiX + Math.cos(Math.PI * 0.52) * cr, hiY + Math.sin(Math.PI * 0.52) * cr * 0.52);
      ctx.ellipse(hiX, hiY, cr, cr * 0.52, 0.06, Math.PI * 0.52, Math.PI * 1.62);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(70,58,44,' + (0.22 * dim) + ')'; ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (i = 0; i < contourR.length; i++) {
      var cr2 = contourR[i] + 4;
      ctx.moveTo(hiX + Math.cos(Math.PI * 0.52) * cr2, hiY + Math.sin(Math.PI * 0.52) * cr2 * 0.52 + 2);
      ctx.ellipse(hiX, hiY + 2, cr2, cr2 * 0.52, 0.06, Math.PI * 0.52, Math.PI * 1.62);
    }
    ctx.stroke();
    // 岩片：扁平多边形贴地（与立体石料资源点一眼分开），成批一填
    var shardPts = [];
    ctx.fillStyle = 'rgba(96,90,82,' + (0.78 * dim + nb * 0.08) + ')';
    ctx.beginPath();
    for (i = 0; i < 12; i++) { // v27 岩片 26→12 成簇感
      var shx = 1128 + (i % 3) * 150 + seed(i * 29 + 931) * 90;
      var shy = 110 + Math.floor(i / 3) * 56 + seed(i * 31 + 932) * 36;
      if (!outside(shx, shy, 30)) continue;
      var shw = 9 + seed(i * 37 + 933) * 15, shh = shw * (0.34 + seed(i * 41 + 934) * 0.2);
      var shp = [[shx - shw, shy + shh * 0.4], [shx - shw * 0.4, shy - shh],
        [shx + shw * 0.35, shy - shh * 0.72], [shx + shw, shy + shh * 0.3], [shx + shw * 0.3, shy + shh]];
      shardPts.push(shp);
      ctx.moveTo(shp[0][0], shp[0][1]);
      for (j = 1; j < shp.length; j++) ctx.lineTo(shp[j][0], shp[j][1]);
      ctx.closePath();
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(216,228,240,' + (0.36 * dim) + ')'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (i = 0; i < shardPts.length; i++) {
      ctx.moveTo(shardPts[i][0][0], shardPts[i][0][1]);
      ctx.lineTo(shardPts[i][1][0], shardPts[i][1][1]);
      ctx.lineTo(shardPts[i][2][0], shardPts[i][2][1]);
    }
    ctx.stroke();

    // ---- 西北朔风松林：成排雪松剪影（扁平深绿、无辉光，不冒充可采集松）----
    // v27 松林瘦身：不再成排满铺，三三两两成簇（3 簇共约 11 棵），簇间留空
    var pines = [];
    var pineClusters = [[150, 170], [330, 250], [190, 320]];
    for (i = 0; i < pineClusters.length; i++) {
      var pn = 3 + (i % 2);
      for (j = 0; j < pn; j++) {
        var pnx = pineClusters[i][0] + (seed(i * 43 + j * 7 + 941) - 0.5) * 110;
        var pny = pineClusters[i][1] + (seed(i * 47 + j * 11 + 942) - 0.5) * 56;
        if (!outside(pnx, pny, 36)) continue;
        pines.push([pnx, pny, 0.78 + seed(i * 53 + j + 943) * 0.4]);
      }
    }
    ctx.fillStyle = 'rgba(10,18,14,' + (0.30 * dim) + ')';
    ctx.beginPath();
    for (i = 0; i < pines.length; i++) {
      ctx.moveTo(pines[i][0] + 15 * pines[i][2], pines[i][1] + 3);
      ctx.ellipse(pines[i][0] + 4, pines[i][1] + 3, 15 * pines[i][2], 4.2 * pines[i][2], 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(26,46,36,' + (0.9 - nb * 0.28) + ')';
    ctx.beginPath();
    for (i = 0; i < pines.length; i++) {
      var tx = pines[i][0], ty = pines[i][1], ts = pines[i][2];
      ctx.rect(tx - 1.6 * ts, ty - 4 * ts, 3.2 * ts, 7 * ts);   // 树干并入同一填充
      var tiers = [[15, 2], [11.5, -11], [7.5, -23]];
      for (j = 0; j < tiers.length; j++) {
        var tw = tiers[j][0] * ts, tyy = ty + tiers[j][1] * ts;
        ctx.moveTo(tx, tyy - 13 * ts);
        ctx.lineTo(tx + tw, tyy + 3 * ts);
        ctx.lineTo(tx + tw * 0.34, tyy + 1 * ts);
        ctx.lineTo(tx, tyy + 4.4 * ts);
        ctx.lineTo(tx - tw * 0.34, tyy + 1 * ts);
        ctx.lineTo(tx - tw, tyy + 3 * ts);
        ctx.closePath();
      }
    }
    ctx.fill();
    // 雪松受雪边（西北侧斜边霜线，成批一描）
    ctx.strokeStyle = 'rgba(222,234,242,' + (0.42 * dim) + ')'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (i = 0; i < pines.length; i++) {
      var sx4 = pines[i][0], sy4 = pines[i][1], ss4 = pines[i][2];
      ctx.moveTo(sx4 - 11 * ss4, sy4 - 8 * ss4);
      ctx.lineTo(sx4 - 1 * ss4, sy4 - 20 * ss4);
      ctx.moveTo(sx4 - 6.4 * ss4, sy4 - 21 * ss4);
      ctx.lineTo(sx4, sy4 - 34 * ss4);
    }
    ctx.stroke();

    // ---- 东南旧站废墟：残墙轮廓 + 瓦砾 + 站台沿（无窗光，不冒充建筑）----
    ctx.save(); ctx.translate(1332, 662); ctx.rotate(-0.05);
    ctx.fillStyle = 'rgba(98,92,82,' + (0.20 * dim) + ')';
    ctx.fillRect(-152, -80, 304, 158);
    ctx.strokeStyle = 'rgba(60,54,46,' + (0.4 * dim) + ')'; ctx.lineWidth = 1.6;
    ctx.setLineDash([34, 13]);
    ctx.strokeRect(-152, -80, 304, 158);
    ctx.setLineDash([]);
    // 残墙段（俯视墙基：厚线墙体 + 顶面亮线 + 墙头积雪虚线）
    var walls = [
      [-142, -70, -34, -70], [8, -70, 96, -70],           // 北墙（中段塌口）
      [142, -70, 142, 8], [142, 46, 142, 76],              // 东墙（门洞缺口）
      [142, 76, 34, 76], [-58, 76, -142, 76],              // 南墙
      [-142, 76, -142, -12], [-142, -44, -142, -70],       // 西墙（塌段）
      [-42, -70, -42, -2], [30, 76, 30, 20], [-42, 34, 30, 34]  // 内隔墙残段
    ];
    function strokeWalls(style, w, dy, dash) {
      ctx.strokeStyle = style; ctx.lineWidth = w;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      for (var k = 0; k < walls.length; k++) {
        ctx.moveTo(walls[k][0], walls[k][1] + dy);
        ctx.lineTo(walls[k][2], walls[k][3] + dy);
      }
      ctx.stroke(); ctx.setLineDash([]);
    }
    strokeWalls('rgba(72,64,54,' + (0.92 - nb * 0.3) + ')', 9, 0, null);
    strokeWalls('rgba(178,166,146,' + (0.4 * dim) + ')', 2.6, -2.4, null);
    strokeWalls('rgba(230,240,248,' + (0.34 * dim) + ')', 2, -3.6, [16, 22]);
    // 东北角残塔基（双环断弧）
    ctx.strokeStyle = 'rgba(72,64,54,' + (0.9 - nb * 0.3) + ')'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(142, -70, 25, Math.PI * 0.9, Math.PI * 2.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(178,166,146,' + (0.38 * dim) + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(142, -72, 25, Math.PI * 0.95, Math.PI * 2.1); ctx.stroke();
    // 瓦砾（墙内外散布的小碎块，成批一填）
    ctx.fillStyle = 'rgba(110,100,88,' + (0.74 * dim + nb * 0.08) + ')';
    ctx.beginPath();
    for (i = 0; i < 14; i++) { // v27 瓦砾 34→14
      var rbx = -168 + seed(i * 59 + 951) * 336;
      var rby = -92 + seed(i * 61 + 952) * 196;
      var rbw = 3 + seed(i * 67 + 953) * 6.5;
      ctx.rect(rbx, rby, rbw, rbw * 0.62);
    }
    ctx.fill();
    // 站台沿双线（南侧，临古道）
    ctx.strokeStyle = 'rgba(88,80,68,' + (0.5 * dim) + ')'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-164, 94); ctx.lineTo(164, 94);
    ctx.moveTo(-164, 106); ctx.lineTo(164, 106);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(226,236,244,' + (0.3 * dim) + ')'; ctx.lineWidth = 1.6;
    ctx.setLineDash([20, 16]);
    ctx.beginPath(); ctx.moveTo(-164, 92.4); ctx.lineTo(164, 92.4); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // ---- 地名小字：低调字距拉开，无底牌；字色随 nightBlend 变暗 ----
    var lr = Math.round(224 - nb * 92), lg2 = Math.round(230 - nb * 92), lb = Math.round(218 - nb * 78);
    var labelCol = 'rgba(' + lr + ',' + lg2 + ',' + lb + ',' + (0.5 - nb * 0.18) + ')';
    ctx.font = '600 14px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var labels = [
      ['朔风松林', 238, 354], ['石原高地', 1348, 356], ['西南冻湖', 258, 664],
      ['旧站废墟', 1332, 664], ['南门古道', 922, 840]
    ];
    for (i = 0; i < labels.length; i++) {
      var lt = labels[i][0].split('').join(' ');
      ctx.fillStyle = 'rgba(8,10,10,' + (0.38 - nb * 0.12) + ')';
      ctx.fillText(lt, labels[i][1] + 1, labels[i][2] + 1.5);
      ctx.fillStyle = labelCol;
      ctx.fillText(lt, labels[i][1], labels[i][2]);
    }
    ctx.restore();
  },

  // 地面：古代荒原（干裂黄土 + 残雪 + 枯草 + 石砾，全部程序绘制）
  // 白天是灰蒙蒙的"伪白天"（土黄灰褐）；入夜压暗偏墨夜蓝，暖光只剩诡火
  // v16 真实地貌层：山脉/河流/森林/荒原/海岸/农田/峡谷，静态烘焙离屏画布，
  // 每帧只贴视口（半分辨率 2400×2200，手机不掉帧）。高度感=峰体明暗面+投影+等高线。
  _terrainCanvas: null,
  _bakeTerrain: function () {
    if (typeof document === 'undefined' || !document.createElement) return null;
    var C = DL.CONFIG, S = 0.8; // 效果拉满：近全分辨率烘焙（iOS canvas 上限内）
    var cv = document.createElement('canvas');
    cv.width = C.WORLD_W * S; cv.height = C.WORLD_H * S;
    var x = cv.getContext('2d'); if (!x) return null;
    x.scale(S, S);
    var seed = 20261222;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    function rr(a, b) { return a + rnd() * (b - a); }
    function ell(cx, cy, rx, ry, col) { x.fillStyle = col; x.beginPath(); x.ellipse(cx, cy, rx, ry, rr(0, 3), 0, 6.29); x.fill(); }
    function band(y0, y1, col, wob) { // 不规则边界色带（非直尺矩形）
      x.fillStyle = col; x.beginPath(); x.moveTo(0, y0 + Math.sin(0) * wob);
      for (var px = 0; px <= 4800; px += 160) x.lineTo(px, y0 + Math.sin(px * 0.004 + y0) * wob + Math.sin(px * 0.013) * wob * 0.4);
      x.lineTo(4800, y1); x.lineTo(0, y1); x.closePath(); x.fill();
    }
    // —— 基底分区（自北向南小说骨架）——
    band(0, 4400, '#7e6f52', 0); // v24 灰黄纸面 //v19 ink earth // v18 暗蓝灰地面(参考图)                       // 荒原底
    band(1780, 4400, '#5d6c47', 46);                   // 江南以南绿意
    band(2550, 4400, '#8a7a54', 40);                   // 关西/关东平原
    band(3480, 4400, '#77804f', 36);                   // 关东草原
    // 大色斑驳（土丘/草甸明暗）
    for (var i = 0; i < 300; i++) {
      var bx = rr(560, 4300), by = rr(280, 4380);
      var tone = by < 1650 ? (rnd() < 0.5 ? 'rgba(168,146,102,0.34)' : 'rgba(96,80,56,0.34)')
        : by < 2550 ? (rnd() < 0.5 ? 'rgba(110,132,82,0.36)' : 'rgba(62,82,52,0.36)')
        : (rnd() < 0.5 ? 'rgba(178,160,102,0.32)' : 'rgba(104,104,64,0.32)');
      x.globalAlpha=0.45; ell(bx, by, rr(20, 64), rr(9, 24), tone); x.globalAlpha=1;
    }
    // —— 北海：深水渐变+浪纹+泡沫海岸线+沙滩 ——
    var sea = x.createLinearGradient(0, 0, 0, 330);
    sea.addColorStop(0, '#274b5c'); sea.addColorStop(0.75, '#35606e'); sea.addColorStop(1, '#4a7a7c');
    x.fillStyle = sea; x.beginPath(); x.moveTo(0, 0); x.lineTo(4800, 0);
    for (var cx2 = 4800; cx2 >= 0; cx2 -= 120) x.lineTo(cx2, 292 + Math.sin(cx2 * 0.005) * 26 + Math.sin(cx2 * 0.017) * 9);
    x.closePath(); x.fill();
    x.strokeStyle = 'rgba(210,230,235,0.20)'; x.lineWidth = 2;
    for (i = 0; i < 130; i++) { var wx = rr(0, 4750), wy = rr(14, 262); x.beginPath(); x.arc(wx, wy, rr(14, 42), 0.15, 2.6); x.stroke(); }
    x.strokeStyle = 'rgba(235,242,240,0.55)'; x.lineWidth = 5; x.beginPath();
    for (cx2 = 0; cx2 <= 4800; cx2 += 120) { var fy = 296 + Math.sin(cx2 * 0.005) * 26 + Math.sin(cx2 * 0.017) * 9; cx2 === 0 ? x.moveTo(cx2, fy) : x.lineTo(cx2, fy); }
    x.stroke();
    x.strokeStyle = 'rgba(196,172,128,0.5)'; x.lineWidth = 20; x.beginPath();
    for (cx2 = 0; cx2 <= 4800; cx2 += 120) { var sy2 = 316 + Math.sin(cx2 * 0.005) * 26; cx2 === 0 ? x.moveTo(cx2, sy2) : x.lineTo(cx2, sy2); }
    x.stroke();
    // v29.1 海岸过渡：宽滩涂渐变带+多层浪沫+礁石，去硬切边
    for (var tb = 0; tb < 5; tb++) {
      x.strokeStyle = 'rgba(178,156,112,' + (0.30 - tb * 0.055) + ')'; x.lineWidth = 26;
      x.beginPath();
      for (cx2 = 0; cx2 <= 4800; cx2 += 120) { var ty2 = 330 + tb * 24 + Math.sin(cx2 * 0.005) * 26 + Math.sin(cx2 * 0.017) * 9; cx2 === 0 ? x.moveTo(cx2, ty2) : x.lineTo(cx2, ty2); }
      x.stroke();
    }
    for (var fm = 0; fm < 3; fm++) {
      x.strokeStyle = 'rgba(238,246,244,' + (0.5 - fm * 0.14) + ')'; x.lineWidth = 3.2 - fm * 0.7;
      x.beginPath();
      for (cx2 = 0; cx2 <= 4800; cx2 += 60) { var fy2 = 288 + fm * 13 + Math.sin(cx2 * 0.005 + fm * 0.7) * 26 + Math.sin(cx2 * 0.021 + fm) * 7; cx2 === 0 ? x.moveTo(cx2, fy2) : x.lineTo(cx2, fy2); }
      x.stroke();
    }
    for (i = 0; i < 46; i++) { // 礁石
      var rfx = rr(40, 4760), rfy = 282 + Math.sin(rfx * 0.005) * 26 + rr(-16, 30), rfr = rr(7, 22);
      ell(rfx + rfr * 0.3, rfy + rfr * 0.34, rfr * 0.72, rfr * 0.36, 'rgba(16,20,22,0.35)');
      ell(rfx, rfy, rfr * 0.72, rfr * 0.42, 'rgba(74,80,84,0.85)');
      ell(rfx - rfr * 0.22, rfy - rfr * 0.2, rfr * 0.44, rfr * 0.24, 'rgba(122,128,128,0.8)');
    }
    // —— 江北荒原：裂纹/沙丘弧/干河床/岩丘投影 ——
    x.strokeStyle = 'rgba(34,26,16,0.4)'; x.lineWidth = 1.6;
    for (i = 0; i < 110; i++) { // v27 裂纹降密
      var kx = rr(600, 4250), ky = rr(330, 1640), ka = rr(0, 6.28);
      x.beginPath(); x.moveTo(kx, ky);
      for (var j = 0; j < 4; j++) { ka += rr(-0.8, 0.8); kx += Math.cos(ka) * rr(18, 46); ky += Math.sin(ka) * rr(10, 26); x.lineTo(kx, ky); }
      x.stroke();
    }
    x.strokeStyle = 'rgba(168,138,88,0.35)'; x.lineWidth = 3;
    for (i = 0; i < 20; i++) { x.beginPath(); x.arc(rr(650, 4200), rr(360, 1620), rr(30, 95), rr(0, 3), rr(3.4, 5.6)); x.stroke(); }
    x.strokeStyle = 'rgba(96,84,64,0.55)'; x.lineWidth = 15; x.lineCap = 'round';
    [[900, 420, 1500, 900, 1250, 1640], [3300, 380, 3050, 950, 3500, 1640]].forEach(function (p) {
      x.beginPath(); x.moveTo(p[0], p[1]); x.quadraticCurveTo(p[2], p[3], p[4], p[5]); x.stroke();
    });
    for (i = 0; i < 52; i++) { // v27 岩丘降密
      // 岩丘：东南投影+西北受光，高度感
      var hx = rr(640, 4240), hy = rr(350, 1630), hr = rr(16, 52);
      ell(hx + hr * 0.35, hy + hr * 0.3, hr*0.7, hr * 0.38, 'rgba(20,16,12,0.22)');
      ell(hx, hy, hr*0.7, hr * 0.4, 'rgba(104,92,74,0.35)');
      ell(hx - hr * 0.25, hy - hr * 0.18, hr * 0.55, hr * 0.3, 'rgba(158,140,108,0.5)');
    }
    // —— 大江：蜿蜒河道+沙洲+两岸滩涂+渡口桥 ——
    function riverPath(off) {
      x.beginPath();
      for (var px = 0; px <= 4800; px += 120) {
        var py = 1715 + Math.sin(px * 0.0016) * 52 + Math.sin(px * 0.005) * 18 + (off || 0);
        px === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
      }
    }
    x.lineCap = 'round';
    x.strokeStyle = 'rgba(188,164,118,0.75)'; x.lineWidth = 168; riverPath(0); x.stroke();
    var rg = x.createLinearGradient(0, 1620, 0, 1810);
    rg.addColorStop(0, '#4a7a7c'); rg.addColorStop(0.5, '#35606e'); rg.addColorStop(1, '#4a7a7c');
    x.strokeStyle = rg; x.lineWidth = 132; riverPath(0); x.stroke();
    x.strokeStyle = 'rgba(190,220,228,0.28)'; x.lineWidth = 3;
    [-38, -14, 16, 40].forEach(function (o) { riverPath(o); x.stroke(); });
    for (i = 0; i < 26; i++) ell(rr(700, 4200), 1715 + rr(-42, 42), rr(16, 44), rr(5, 10), 'rgba(198,174,126,0.38)');
    // 渡口石桥（x≈2050 南下主路）
    x.fillStyle = '#6a6258'; x.fillRect(2018, 1608, 64, 216);
    x.fillStyle = '#8a8074'; for (i = 0; i < 7; i++) x.fillRect(2018, 1616 + i * 30, 64, 7);
    x.fillStyle = 'rgba(255,184,77,0.9)';
    [[2012, 1620], [2088, 1620], [2012, 1804], [2088, 1804]].forEach(function (p) { x.beginPath(); x.arc(p[0], p[1], 6, 0, 6.29); x.fill(); });
    // —— 江南绿林：密林树冠（避开丹宗/药王谷/驿站空地）+溪流+竹林 ——
    var clearings = [[2750, 2150, 190], [3300, 2330, 190], [2050, 2250, 210]];
    function inClear(px, py) { return clearings.some(function (c) { return (px - c[0]) * (px - c[0]) + (py - c[1]) * (py - c[1]) < c[2] * c[2]; }); }
    for (i = 0; i < 2700; i++) {
      var tx = rr(600, 4260), ty = rr(1880, 2540);
      if (inClear(tx, ty)) continue;
      if (Math.abs(tx - (2050 + (ty - 1830) * 0.32)) < 78) continue;
      var tr = rr(9, 24);
      x.fillStyle='rgba(52,38,24,0.8)'; x.fillRect(tx-2,ty+tr*0.4,4,tr*0.7);
      ell(tx + 5, ty + 6, tr, tr * 0.8, 'rgba(12,26,16,0.5)');
      ell(tx, ty, tr, tr * 0.82, ['rgba(36,66,42,0.88)', 'rgba(44,78,46,0.88)', 'rgba(30,58,40,0.88)', 'rgba(54,90,52,0.85)'][i % 4]);
      ell(tx - tr * 0.28, ty - tr * 0.3, tr * 0.42, tr * 0.3, 'rgba(96,130,84,0.45)');
    }
    x.strokeStyle = 'rgba(90,150,160,0.6)'; x.lineWidth = 7;
    [[1500, 1820, 1900, 2150, 1650, 2540], [3600, 1820, 3350, 2180, 3750, 2540]].forEach(function (p) {
      x.beginPath(); x.moveTo(p[0], p[1]); x.quadraticCurveTo(p[2], p[3], p[4], p[5]); x.stroke();
    });
    // —— 关西农田：阡陌田块+水渠（站点群遍地农田）——
    var fieldCols = ['rgba(150,138,72,0.34)', 'rgba(104,128,62,0.34)', 'rgba(172,152,84,0.3)', 'rgba(86,112,58,0.34)', 'rgba(128,118,66,0.3)'];
    for (var fy2 = 2580; fy2 < 3320; fy2 += 92) for (var fx = 660; fx < 4180; fx += 138) {
      if (rnd() < 0.16) continue;
      x.fillStyle = fieldCols[Math.floor(rnd() * 5)];
      x.fillRect(fx + rr(-14, 10), fy2 + rr(-10, 8), rr(96, 140), rr(62, 88));
      x.strokeStyle = 'rgba(52,64,40,0.5)'; x.lineWidth = 2; x.strokeRect(fx, fy2, 126, 80);
      x.strokeStyle = 'rgba(70,96,52,0.35)'; x.lineWidth = 1;
      for (j = 1; j < 5; j++) { x.beginPath(); x.moveTo(fx + 4, fy2 + j * 16); x.lineTo(fx + 122, fy2 + j * 16); x.stroke(); }
    }
    x.strokeStyle = 'rgba(84,140,152,0.65)'; x.lineWidth = 9;
    x.beginPath(); x.moveTo(700, 2960); x.quadraticCurveTo(2400, 2880, 4200, 3000); x.stroke();
    // —— 关东草原：草甸+南海岸 ——
    for (i = 0; i < 900; i++) {
      var gx = rr(620, 4260), gy = rr(3520, 4280);
      x.strokeStyle = 'rgba(122,146,84,' + rr(0.25, 0.6) + ')'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + rr(-5, 5), gy - rr(8, 18)); x.stroke();
    }
    var sea2 = x.createLinearGradient(0, 4280, 0, 4400);
    sea2.addColorStop(0, '#2a6472'); sea2.addColorStop(1, '#123a52');
    x.fillStyle = sea2; x.beginPath(); x.moveTo(0, 4400); x.lineTo(4800, 4400);
    for (cx2 = 4800; cx2 >= 0; cx2 -= 120) x.lineTo(cx2, 4312 + Math.sin(cx2 * 0.006) * 20);
    x.closePath(); x.fill();
    // —— 江西山脉（西）：层叠山脊+雪峰+谷影，天然屏障 ——
    function peak(px, py, w, h, snow) {
      x.fillStyle = 'rgba(16,14,18,0.45)';
      x.beginPath(); x.moveTo(px - w * 0.4, py + 8); x.lineTo(px + w * 0.75, py + 14); x.lineTo(px + w * 0.5, py); x.closePath(); x.fill();
      x.fillStyle = '#4a4238'; // 背光面（东）
      x.beginPath(); x.moveTo(px, py - h); x.lineTo(px + w * 0.55, py); x.lineTo(px, py); x.closePath(); x.fill();
      x.fillStyle = '#6e6252'; // 受光面（西）
      x.beginPath(); x.moveTo(px, py - h); x.lineTo(px - w * 0.55, py); x.lineTo(px, py); x.closePath(); x.fill();
      x.strokeStyle = 'rgba(20,22,28,0.5)'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(px, py - h); x.lineTo(px - w * 0.18, py - h * 0.45); x.lineTo(px - w * 0.34, py); x.stroke();
      x.beginPath(); x.moveTo(px, py - h); x.lineTo(px + w * 0.14, py - h * 0.5); x.lineTo(px + w * 0.3, py); x.stroke();
      x.strokeStyle = 'rgba(230,220,200,0.28)'; x.lineWidth = 1.4;
      x.beginPath(); x.moveTo(px, py - h); x.lineTo(px - w * 0.3, py - h * 0.25); x.stroke();
      if (snow) {
        x.fillStyle = 'rgba(228,236,242,0.92)';
        x.beginPath(); x.moveTo(px, py - h); x.lineTo(px - w * 0.17, py - h * 0.72); x.lineTo(px - w * 0.05, py - h * 0.78);
        x.lineTo(px + w * 0.03, py - h * 0.7); x.lineTo(px + w * 0.16, py - h * 0.74); x.closePath(); x.fill();
      }
    }
    for (var row = 0; row < 4; row++) {
      for (var py2 = 420 + row * 60; py2 < 4360; py2 += rr(150, 230)) {
        if (py2 > 1560 && py2 < 1900) continue;
        peak(90 + row * 145 + rr(-36, 36), py2, rr(210, 330) - row * 26, rr(150, 260) - row * 22, row < 2 && rnd() < 0.75);
      }
    }
    // 东大陆腹地：暗雾丘陵
    for (i = 0; i < 60; i++) peak(rr(4300, 4740), rr(420, 4300), rr(150, 260), rr(90, 180), false);
    ell(4520, 1500, 190, 90, 'rgba(10,8,16,0.55)'); // 黄泉口峡谷深影
    // —— 无名山：孤峰+等高线（江北荒原，非山脉）——
    x.strokeStyle = 'rgba(70,60,44,0.5)'; x.lineWidth = 2;
    for (i = 1; i <= 4; i++) { x.beginPath(); x.ellipse(2920, 1290, i * 62, i * 40, 0, 0, 6.29); x.stroke(); }
    peak(2920, 1330, 330, 300, true); peak(2780, 1345, 200, 180, false); peak(3065, 1345, 210, 195, false);
    // —— 镇诡关：峡谷峭壁+237km关墙+烽火台+关门 ——
    for (i = 0; i < 34; i++) { var zx = rr(640, 4200); if (Math.abs(zx - 2400) < 260) continue; peak(zx, rr(3340, 3400), rr(110, 240), rr(60, 145), false); }
    for (i = 0; i < 34; i++) { var zx2 = rr(640, 4200); if (Math.abs(zx2 - 2400) < 260) continue; peak(zx2, rr(3460, 3520), rr(110, 240), rr(55, 130), false); }
    x.fillStyle = '#4c4438'; x.fillRect(620, 3398, 3600, 34);
    x.fillStyle = '#6a5f4c'; x.fillRect(620, 3398, 3600, 9);
    x.fillStyle = 'rgba(18,14,10,0.5)'; x.fillRect(620, 3424, 3600, 8);
    for (var tx2 = 700; tx2 < 4200; tx2 += 290) {
      if (Math.abs(tx2 - 2400) < 170) continue; // 关门缺口
      x.fillStyle = '#5a5040'; x.fillRect(tx2 - 26, 3372, 52, 62);
      x.fillStyle = '#776a52'; x.fillRect(tx2 - 32, 3362, 64, 13);
      x.fillStyle = 'rgba(255,140,60,0.85)'; x.beginPath(); x.arc(tx2, 3356, 6, 0, 6.29); x.fill();
    }
    x.fillStyle = '#2e2a22'; x.fillRect(2336, 3388, 128, 48); // 关门洞
    x.fillStyle = '#776a52'; x.fillRect(2318, 3368, 164, 16);
    // —— 官道：71号站南下渡江→江南→镇诡关门；东去江北城 ——
    x.strokeStyle = 'rgba(198,172,126,0.6)'; x.lineWidth = 17; x.lineCap = 'round';
    x.beginPath(); x.moveTo(2050, 900); x.quadraticCurveTo(2020, 1300, 2050, 1620); x.stroke();
    x.beginPath(); x.moveTo(2050, 1830); x.quadraticCurveTo(2100, 2400, 2280, 3000); x.quadraticCurveTo(2360, 3250, 2400, 3390); x.stroke();
    x.beginPath(); x.moveTo(2400, 3450); x.quadraticCurveTo(2350, 3850, 2050, 4200); x.stroke();
    x.beginPath(); x.moveTo(2120, 880); x.quadraticCurveTo(2900, 760, 3880, 960); x.stroke();
    x.strokeStyle = 'rgba(90,72,48,0.45)'; x.lineWidth = 2; x.setLineDash([4, 16]);
    x.beginPath(); x.moveTo(2050, 900); x.quadraticCurveTo(2020, 1300, 2050, 1620); x.stroke(); x.setLineDash([]);
    for (i = 0; i < 9000; i++) {
      x.fillStyle = rnd() < 0.5 ? 'rgba(255,244,220,0.05)' : 'rgba(10,10,12,0.06)';
      x.fillRect(rr(0, 4800), rr(0, 4400), rr(1, 3), rr(1, 3));
    }
    // v19 饥荒式地面排线(烘焙,零运行时成本)
    x.strokeStyle='rgba(10,6,4,0.26)';x.lineWidth=2; // v24.1 排线降密降对比
    for(i=0;i<4200;i++){var hx2=rr(0,4780),hy2=rr(320,4380),hl=rr(14,38);x.beginPath();x.moveTo(hx2,hy2);x.lineTo(hx2+hl,hy2+hl*0.28);x.stroke();}
    x.strokeStyle='rgba(216,201,163,0.07)';
    for(i=0;i<800;i++){var hx3=rr(0,4780),hy3=rr(320,4380);x.beginPath();x.moveTo(hx3,hy3);x.lineTo(hx3+rr(10,26),hy3+4);x.stroke();}
    // v24 纸片地面：旋涡草纹 + 排线簇 + 手绘抖动色块 + 干笔触（烘焙零运行时成本）
    if (DL.Paper) {
      for (i = 0; i < 620; i++) { // v24.1 旋涡：密度/对比降一半以上、尺度放大、只留开放纸纹弧
        var swx = rr(40, 4760), swy = rr(340, 4360);
        DL.Paper.swirl(x, swx, swy, rr(38, 86), i, 'rgba(38,30,18,' + rr(0.10, 0.20) + ')', rr(1.8, 2.6));
      }
      for (i = 0; i < 480; i++) { // 干墨排线簇（降密降对比）
        DL.Paper.hatch(x, rr(40, 4720), rr(340, 4340), rr(30, 64), rr(10, 20), 5,
          'rgba(38,30,18,' + rr(0.10, 0.20) + ')', 1.9);
      }
      for (i = 0; i < 150; i++) { // 抖动色块（去闭合描边圈，只留淡色纸面）
        var blx = rr(60, 4740), bly = rr(350, 4350);
        x.fillStyle = i % 2 ? 'rgba(190,168,120,0.13)' : 'rgba(84,70,48,0.13)';
        DL.Paper.blob(x, blx, bly, rr(52, 120), rr(22, 52), i); x.fill();
      }
      x.lineCap = 'round';
      for (i = 0; i < 1100; i++) { // 干笔触短擦（降密）
        var dbx = rr(20, 4780), dby = rr(330, 4380), dbl = rr(14, 44);
        x.strokeStyle = rnd() < 0.5 ? 'rgba(226,208,168,0.16)' : 'rgba(52,42,28,0.18)';
        x.lineWidth = rr(2.5, 5);
        x.beginPath(); x.moveTo(dbx, dby);
        x.quadraticCurveTo(dbx + dbl * 0.5, dby - rr(1, 5), dbx + dbl, dby + rr(-2, 4)); x.stroke();
      }
      x.lineCap = 'butt';
    }
    // v24.1 营地空地：径向渐变夯土向外淡出，与荒原同纹理过渡（去硬边墨圈、内外不再两张地）
    x.save(); x.translate(C.CORE_X, C.CORE_Y); x.scale(1, 0.92);
    var campG = x.createRadialGradient(0, 0, 60, 0, 0, 430);
    campG.addColorStop(0, 'rgba(168,144,104,0.42)');
    campG.addColorStop(0.62, 'rgba(158,134,96,0.30)');
    campG.addColorStop(0.86, 'rgba(150,128,92,0.13)');
    campG.addColorStop(1, 'rgba(150,128,92,0)');
    x.fillStyle = campG; x.beginPath(); x.arc(0, 0, 430, 0, 6.29); x.fill(); x.restore();
    if (DL.Paper) { // 营地内外同款淡纸纹，密度向外渐增衔接荒原
      for (i = 0; i < 90; i++) {
        var ca2 = rr(0, 6.29), cd = rr(40, 460);
        DL.Paper.swirl(x, C.CORE_X + Math.cos(ca2) * cd, C.CORE_Y + Math.sin(ca2) * cd * 0.92,
          rr(34, 70), i + 500, 'rgba(38,30,18,' + (0.05 + cd / 460 * 0.11) + ')', 2);
      }
      for (i = 0; i < 70; i++) {
        var ha = rr(0, 6.29), hd = rr(30, 440);
        DL.Paper.hatch(x, C.CORE_X + Math.cos(ha) * hd, C.CORE_Y + Math.sin(ha) * hd * 0.92,
          rr(26, 54), rr(9, 16), 5, 'rgba(38,30,18,' + (0.05 + hd / 440 * 0.10) + ')', 1.8);
      }
    }
    this._terrainCanvas = cv;
    return cv;
  },
  _terrainTiles: null,
  drawTerrain: function (ctx, state) {
    var C = DL.CONFIG, nb = state.nightBlend || 0;
    var src = this._terrainCanvas || this._bakeTerrain();
    if (!src || typeof document === 'undefined') return;
    if (!this._terrainTiles) this._terrainTiles = new Map();
    var vx = 0, vy = 0, vw = C.WORLD_W, vh = C.WORLD_H;
    if (DL.Game && DL.Game.view && DL.Game.view.cssScale) {
      var v = DL.Game.view;
      vx = Math.max(0, -v.cssOx / v.cssScale - 80); vy = Math.max(0, -v.cssOy / v.cssScale - 80);
      vw = Math.min(C.WORLD_W - vx, v.w / v.cssScale + 160);
      vh = Math.min(C.WORLD_H - vy, v.h / v.cssScale + 160);
    }
    var T = 800;
    ctx.save(); ctx.globalAlpha = 0.96 - nb * 0.12;
    for (var ty = Math.floor(vy / T) * T; ty < vy + vh; ty += T) {
      for (var tx = Math.floor(vx / T) * T; tx < vx + vw; tx += T) {
        var key = tx + ',' + ty, tile = this._terrainTiles.get(key);
        if (tile) { this._terrainTiles.delete(key); this._terrainTiles.set(key, tile); }
        else {
          tile = document.createElement('canvas'); tile.width = T * 0.8; tile.height = T * 0.8;
          tile.getContext('2d').drawImage(src, tx * 0.8, ty * 0.8, T * 0.8, T * 0.8, 0, 0, T * 0.8, T * 0.8);
          this._terrainTiles.set(key, tile);
          if (this._terrainTiles.size > 24) this._terrainTiles.delete(this._terrainTiles.keys().next().value);
        }
        ctx.drawImage(tile, tx, ty, T + 1, T + 1);
      }
    }
    ctx.restore();
    if (nb > 0.02) { // v24 夜：纸面转深蓝黑，暖光只剩诡火圈（drawLighting 叠加）
      ctx.fillStyle = 'rgba(10,14,30,' + (nb * 0.52) + ')';
      ctx.fillRect(vx, vy, vw, vh);
    }
  },
  drawRegions: function (ctx, state) {
    var C = DL.CONFIG, nb = state.nightBlend || 0;
    (C.REGIONS || []).forEach(function (r) {
      ctx.strokeStyle = 'rgba(214,174,92,' + (0.20 - nb * 0.08) + ')'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(620, r.y1); ctx.lineTo(4220, r.y1); ctx.stroke();
      ctx.font = '700 23px "PingFang SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(231,238,242,' + (0.20 - nb * 0.08) + ')'; // v29.1 区域大字缩小降透明
      ctx.save(); DL.Iso.anchor(ctx, r.labelX, r.labelY); ctx.fillText(r.name, r.labelX, r.labelY); ctx.restore();
    });
    // 江西山脉（西）/大陆腹地（东）竖带
    ctx.save(); ctx.translate(310, 2200); ctx.rotate(-Math.PI / 2);
    ctx.font = '700 34px serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(231,238,242,0.34)'; ctx.fillText('江 西 山 脉', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(4510, 2200); ctx.rotate(Math.PI / 2);
    ctx.font = '700 34px serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(231,238,242,0.30)'; ctx.fillText('大 陆 腹 地 →', 0, 0); ctx.restore();
    // 江北防线/7号防线红线 + 镇诡关墙
    [[4180,'7号防线 97km']].forEach(function (L) { // 江北防线改连绵城墙本体，不再画红线
      ctx.strokeStyle = 'rgba(255,72,58,0.78)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(620, L[0]); ctx.lineTo(4220, L[0]); ctx.stroke();
      ctx.font = '700 20px serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,150,130,0.75)'; ctx.save(); DL.Iso.anchor(ctx, 1500, L[0]-24); ctx.fillText(L[1], 1500, L[0] - 24); ctx.restore();
    });
    ctx.strokeStyle = 'rgba(180,160,130,0.65)'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(620, 3415); ctx.lineTo(2320, 3415); ctx.moveTo(2480, 3415); ctx.lineTo(4220, 3415); ctx.stroke();
  },
  drawGround: function (ctx, state) {
    var C = DL.CONFIG, nb = state.nightBlend || 0, i, j;
    // 基底：土黄灰褐 → 墨夜蓝
    var g = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, 60, C.CORE_X, C.CORE_Y, C.WORLD_W * 0.72);
    g.addColorStop(0, nb > 0.5 ? '#171a24' : '#9a8a68');
    g.addColorStop(0.55, nb > 0.5 ? '#10121c' : '#857556');
    g.addColorStop(1, nb > 0.5 ? '#080a12' : '#6d5f47');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);

    // v6 高清质感底层：AI 生成的裂纹冻土图铺底，保留上方程序分区/道路/雪堆层次。
    // 未加载（测试/离线降级）时整段跳过，完全走原程序绘制。
    var _tex = (DL.Assets && DL.Assets.img && DL.Assets.img.ground);
    if (_tex && _tex.naturalWidth > 0 && ctx.drawImage) {
      ctx.save();
      // v8 大地图：底图改成平铺（约 2000×1125 一个 tile，v27.1 随 k 放大），避免拉伸整张导致糊；
      // 平铺后纹理密度与原 2240 世界接近，滚动探索时质感稳定。
      ctx.globalAlpha = 0.16 - nb * 0.06; // v24 纸面主导，照片贴图只留肌理
      // 用循环 drawImage 平铺（比 createPattern 更可靠，兼容各种 canvas 实现）。
      // 只画覆盖当前视野的 tile，避免大地图全量绘制开销。
      var tileW = 2000, tileH = 1125; // v27.1 与地图放大 k=1.25 同步（1600×900×1.25），纹理密度不变
      var vx0 = 0, vy0 = 0, vx1 = C.WORLD_W, vy1 = C.WORLD_H;
      if (DL.Game && DL.Game.view && DL.Game.view.cssScale && DL.Game.state) {
        var vv = DL.Game.view;
        vx0 = Math.max(0, -vv.cssOx / vv.cssScale - tileW);
        vy0 = Math.max(0, -vv.cssOy / vv.cssScale - tileH);
        vx1 = Math.min(C.WORLD_W, vx0 + vv.w / vv.cssScale + tileW * 2);
        vy1 = Math.min(C.WORLD_H, vy0 + vv.h / vv.cssScale + tileH * 2);
      }
      // v11 镜像平铺：奇偶 tile 翻转绘制，接缝两侧像素镜像衔接，分界线消失
      var tx = Math.floor(vx0 / tileW) * tileW, ty = Math.floor(vy0 / tileH) * tileH;
      for (var ty2 = ty; ty2 < vy1; ty2 += tileH) {
        for (var tx2 = tx; tx2 < vx1; tx2 += tileW) {
          var flipX = Math.round(tx2 / tileW) % 2 !== 0;
          var flipY = Math.round(ty2 / tileH) % 2 !== 0;
          if (!flipX && !flipY) { ctx.drawImage(_tex, tx2, ty2, tileW + 1, tileH + 1); continue; }
          ctx.save();
          ctx.translate(tx2 + (flipX ? tileW : 0), ty2 + (flipY ? tileH : 0));
          ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
          ctx.drawImage(_tex, 0, 0, tileW + 1, tileH + 1);
          ctx.restore();
        }
      }
      ctx.restore();
      // 贴图偏冷，叠一层土黄调让它融入荒原基调（夜里转冷蓝）
      ctx.fillStyle = nb > 0.5 ? 'rgba(16,20,38,0.3)' : 'rgba(150,130,92,0.18)'; // v24 纸面罩
      ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    }

    // 干裂土地纹：种子固定的裂纹折线
    ctx.strokeStyle = 'rgba(30,24,16,' + (0.35 - nb * 0.12) + ')';
    ctx.lineWidth = 1.2;
    for (i = 0; i < 46; i++) {
      var cx = this._seedRand(i * 3 + 1) * C.WORLD_W;
      var cy = this._seedRand(i * 3 + 2) * C.WORLD_H;
      var ang = this._seedRand(i * 3 + 3) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (j = 0; j < 4; j++) {
        ang += (this._seedRand(i * 7 + j) - 0.5) * 1.5;
        cx += Math.cos(ang) * (16 + this._seedRand(i + j * 13) * 26);
        cy += Math.sin(ang) * (10 + this._seedRand(i + j * 17) * 16);
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    // 残雪斑块（雪灰，夜里泛冷光）
    for (i = 0; i < 26; i++) {
      var sx = this._seedRand(i * 5 + 40) * C.WORLD_W;
      var sy = this._seedRand(i * 5 + 41) * C.WORLD_H;
      var sr = 10 + this._seedRand(i * 5 + 42) * 26;
      ctx.fillStyle = 'rgba(201,210,214,' + ((0.06 + this._seedRand(i) * 0.08) * (1 - nb * 0.35)) + ')';
      ctx.beginPath();
      ctx.ellipse(sx, sy, sr, sr * 0.42, this._seedRand(i * 3) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // 石砾与枯草丛
    for (i = 0; i < 70; i++) {
      var px = this._seedRand(i * 11 + 7) * C.WORLD_W;
      var py = this._seedRand(i * 11 + 8) * C.WORLD_H;
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(74,79,85,' + (0.55 - nb * 0.2) + ')';
        ctx.beginPath();
        ctx.ellipse(px, py, 3 + this._seedRand(i) * 5, 2 + this._seedRand(i + 1) * 3, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(150,128,80,' + (0.5 - nb * 0.25) + ')';
        ctx.lineWidth = 1;
        for (j = -2; j <= 2; j++) {
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + j * 2.4, py - 6 - Math.abs(2 - Math.abs(j)) * 2);
          ctx.stroke();
        }
      }
    }
    // 地面噪点纹理（细沙砾/雪粒，种子固定不闪烁）
    for (i = 0; i < 420; i++) {
      var nx = this._seedRand(i * 17 + 3) * C.WORLD_W;
      var ny = this._seedRand(i * 19 + 5) * C.WORLD_H;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(220,228,235,' + (0.10 - nb * 0.04) + ')' : 'rgba(24,18,12,' + (0.20 - nb * 0.08) + ')';
      ctx.fillRect(nx, ny, 1.6, 1.6);
    }
    // 南门土路（脚印压实的浅色路，通向罩外）
    ctx.save();
    ctx.strokeStyle = 'rgba(150,128,96,' + (0.10 - nb * 0.04) + ')';
    ctx.lineWidth = 26; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(C.CORE_X, C.CORE_Y + 30);
    ctx.quadraticCurveTo(C.CORE_X + 18, C.CORE_Y + 150, C.CORE_X - 8, C.WORLD_H + 10);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,46,30,' + (0.25 - nb * 0.1) + ')';
    ctx.lineWidth = 2; ctx.setLineDash([3, 14]);
    ctx.beginPath();
    ctx.moveTo(C.CORE_X - 7, C.CORE_Y + 40);
    ctx.quadraticCurveTo(C.CORE_X + 11, C.CORE_Y + 150, C.CORE_X - 15, C.WORLD_H);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
    // 营地夯土圈（篱笆内地面压实，颜色略深）
    ctx.fillStyle = 'rgba(232,169,76,' + (0.10 + nb * 0.10) + ')'; // v18 篝火暖光池非棕盘
    ctx.beginPath();
    ctx.ellipse(C.CORE_X, C.CORE_Y, C.SHIELD_RADIUS - 6, (C.SHIELD_RADIUS - 6) * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();
    // 篱笆桩圈（木桩 + 横杆，营地边界）
    var fenceR = C.SHIELD_RADIUS - 14;
    ctx.strokeStyle = 'rgba(107,74,47,' + (0.85 - nb * 0.3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(C.CORE_X, C.CORE_Y, fenceR, fenceR * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(84,58,36,' + (0.95 - nb * 0.3) + ')';
    for (i = 0; i < 44; i++) {
      var fa = i / 44 * Math.PI * 2;
      if (Math.abs(fa - Math.PI / 2) < 0.09) continue;   // 南门缺口
      var fx = C.CORE_X + Math.cos(fa) * fenceR;
      var fy = C.CORE_Y + Math.sin(fa) * fenceR * 0.94;
      ctx.fillRect(fx - 1.6, fy - 5, 3.2, 8);
    }

    // 大色块肌理：土丘/冻土的明暗斑驳（种子固定）
    for (i = 0; i < 34; i++) {
      var mx = this._seedRand(i * 23 + 90) * C.WORLD_W;
      var my = this._seedRand(i * 29 + 91) * C.WORLD_H;
      var mr = 42 + this._seedRand(i * 31 + 92) * 86;
      var mg2 = ctx.createRadialGradient(mx, my, 0, mx, my, mr);
      var tone = i % 2 ? '120,96,58' : '52,44,34';
      mg2.addColorStop(0, 'rgba(' + tone + ',' + (0.13 - nb * 0.05) + ')');
      mg2.addColorStop(1, 'rgba(' + tone + ',0)');
      ctx.fillStyle = mg2;
      ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    }
    // 远山剪影（画面上沿，雪山+残塔，压出纵深）
    ctx.fillStyle = 'rgba(24,32,48,' + (0.55 + nb * 0.25) + ')';
    ctx.beginPath();
    ctx.moveTo(0, 64);
    var peaks = [[110, 30], [250, 54], [400, 20], [560, 50], [725, 26], [900, 56], [1075, 22], [1250, 52], [1410, 30], [1600, 58]];
    for (i = 0; i < peaks.length; i++) ctx.lineTo(peaks[i][0], peaks[i][1]);
    ctx.lineTo(C.WORLD_W, 64); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(215,226,238,' + (0.5 - nb * 0.18) + ')';
    [[400, 20], [1075, 22], [725, 26], [1410, 30]].forEach(function (pk) {
      ctx.beginPath();
      ctx.moveTo(pk[0] - 13, pk[1] + 12); ctx.lineTo(pk[0], pk[1]); ctx.lineTo(pk[0] + 13, pk[1] + 12);
      ctx.lineTo(pk[0] + 4, pk[1] + 8); ctx.lineTo(pk[0], pk[1] + 12); ctx.lineTo(pk[0] - 5, pk[1] + 7);
      ctx.closePath(); ctx.fill();
    });
    // 石板路：南门踏石引向诡火——越近火越暖、越远越冷；板有厚边，裂缝沿厚边走
    for (i = 0; i < 12; i++) {
      var py2 = C.CORE_Y + 42 + i * 24;
      var px2 = C.CORE_X + Math.sin(i * 1.15) * 9;
      var pw2 = 15.5 - i * 0.45, warm2 = 1 - i / 12;
      // 石间冻土裂缝（霜白描一边、暗裂描另一边，方向朝南门放射）
      if (i > 0) {
        ctx.strokeStyle = 'rgba(24,19,13,' + (0.5 - nb * 0.18) + ')'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px2 - 13, py2 - 11); ctx.lineTo(px2 - 4, py2 - 13.5); ctx.lineTo(px2 + 5, py2 - 11.5); ctx.lineTo(px2 + 14, py2 - 13);
        ctx.moveTo(px2 - 4, py2 - 13.5); ctx.lineTo(px2 - 7, py2 - 18);
        ctx.moveTo(px2 + 5, py2 - 11.5); ctx.lineTo(px2 + 9, py2 - 17);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(222,234,244,' + (0.34 - nb * 0.1) + ')'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px2 - 13, py2 - 12.2); ctx.lineTo(px2 - 4, py2 - 14.7); ctx.lineTo(px2 + 5, py2 - 12.7); ctx.stroke();
        ctx.lineCap = 'butt';
      }
      // 厚边（下缘暗面）→ 板面（近火暖灰、远门冷灰）→ 北缘霜脊
      ctx.fillStyle = 'rgba(38,42,50,' + (0.85 - nb * 0.25) + ')';
      ctx.beginPath(); ctx.ellipse(px2, py2 + 2.6, pw2, 6.4, Math.sin(i) * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(' + Math.round(104 + warm2 * 52) + ',' + Math.round(108 + warm2 * 30) + ',' +
        Math.round(118 - warm2 * 26) + ',' + (0.88 - nb * 0.28) + ')';
      ctx.beginPath(); ctx.ellipse(px2, py2, pw2, 6.4, Math.sin(i) * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(28,30,36,' + (0.65 - nb * 0.2) + ')'; ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(px2 - pw2 * 0.82, py2 + 3.4);
      ctx.lineTo(px2 - pw2 * 0.3, py2 + 5.2); ctx.lineTo(px2 + pw2 * 0.18, py2 + 4.2); ctx.lineTo(px2 + pw2 * 0.8, py2 + 3.2);
      ctx.moveTo(px2 - pw2 * 0.3, py2 + 5.2); ctx.lineTo(px2 - pw2 * 0.16, py2 + 1.4);
      ctx.moveTo(px2 + pw2 * 0.18, py2 + 4.2); ctx.lineTo(px2 + pw2 * 0.34, py2 + 0.8);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(235,244,252,' + (0.38 - nb * 0.12) + ')'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(px2, py2 - 0.6, pw2 * 0.88, 5.6, Math.sin(i) * 0.12, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      ctx.lineCap = 'butt';
      if (warm2 > 0.45) { // 近火三块石面吃到暖光
        ctx.fillStyle = 'rgba(255,176,90,' + ((warm2 - 0.45) * 0.4 * (0.55 + nb * 0.45)) + ')';
        ctx.beginPath(); ctx.ellipse(px2 - 3, py2 - 1.6, pw2 * 0.55, 3.4, -0.15, 0, Math.PI * 2); ctx.fill();
      }
    }
    // 背风雪堆沿篱笆东南弧积聚（西北风）+ 霜脊方向统一向东南
    ctx.save(); ctx.lineCap = 'round';
    for (i = 0; i < 15; i++) {
      var la2 = -0.25 + i * 0.19;                    // 东→南→西南弧（背风侧）
      var lx2 = C.CORE_X + Math.cos(la2) * (fenceR + 13 + (i % 3) * 5);
      var ly2 = C.CORE_Y + Math.sin(la2) * (fenceR + 13) * 0.94 + 5;
      if (Math.abs(la2 - Math.PI / 2) < 0.16) continue; // 南门踏石不被雪埋
      ctx.fillStyle = 'rgba(206,220,234,' + (0.34 - nb * 0.12) + ')';
      ctx.beginPath(); ctx.ellipse(lx2 + 7, ly2 + 4, 21, 6.4, la2 + 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(240,248,255,' + (0.42 - nb * 0.14) + ')'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx2 - 9, ly2 - 2); ctx.quadraticCurveTo(lx2 + 2, ly2 - 5.5, lx2 + 13, ly2 + 1.5);
      ctx.moveTo(lx2 - 4, ly2 + 3); ctx.quadraticCurveTo(lx2 + 6, ly2, lx2 + 16, ly2 + 5.5);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(170,148,108,' + (0.20 - nb * 0.08) + ')';
    ctx.lineWidth = 13; ctx.setLineDash([9, 7]);
    ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, 140, 140 * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    // 脚印（雪地里通向营地的小路印记）
    ctx.fillStyle = 'rgba(30,24,18,' + (0.35 - nb * 0.14) + ')';
    for (i = 0; i < 16; i++) {
      var fx2 = C.CORE_X - 14 + (i % 2 ? 9 : -2) + Math.sin(i * 0.8) * 7;
      var fy2 = C.CORE_Y + 70 + i * 13;
      ctx.beginPath(); ctx.ellipse(fx2, fy2, 2.2, 3.6, 0.25, 0, Math.PI * 2); ctx.fill();
    }

    // ---- 厚涂肌理层（v4.4）：成批笔触一次描边，种子固定不闪烁 ----
    ctx.save(); ctx.lineCap = 'round';
    var tones = [
      ['rgba(146,112,66,', 0.16], ['rgba(70,54,34,', 0.20],
      ['rgba(196,206,214,', 0.13], ['rgba(96,104,84,', 0.12]
    ];
    for (var ti = 0; ti < tones.length; ti++) {
      ctx.strokeStyle = tones[ti][0] + (tones[ti][1] * (1 - nb * 0.45)) + ')';
      ctx.lineWidth = 3.2 - ti * 0.4;
      ctx.beginPath();
      for (i = 0; i < 110; i++) {
        var bx = this._seedRand(i * 31 + ti * 101 + 5) * C.WORLD_W;
        var by = this._seedRand(i * 37 + ti * 103 + 9) * C.WORLD_H;
        var ba = this._seedRand(i * 41 + ti * 107) * Math.PI;
        var bl = 9 + this._seedRand(i * 43 + ti) * 22;
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + Math.cos(ba) * bl * 0.5, by + Math.sin(ba) * bl * 0.22 - 1.5,
          bx + Math.cos(ba) * bl, by + Math.sin(ba) * bl * 0.45);
      }
      ctx.stroke();
    }
    ctx.restore();
    // 雪堆：不规则团块 + 底部阴影边 + 顶部受光边（体积感）
    for (i = 0; i < 20; i++) {
      var dx2 = this._seedRand(i * 53 + 201) * C.WORLD_W;
      var dy2 = this._seedRand(i * 59 + 203) * C.WORLD_H;
      if (Math.hypot(dx2 - C.CORE_X, dy2 - C.CORE_Y) < 150) continue;
      var dr = 22 + this._seedRand(i * 61 + 207) * 44;
      ctx.fillStyle = 'rgba(168,182,198,' + (0.16 - nb * 0.05) + ')';
      ctx.beginPath();
      for (j = 0; j <= 9; j++) {
        var da = j / 9 * Math.PI * 2;
        var drr = dr * (0.72 + this._seedRand(i * 67 + j * 3) * 0.45);
        var dpx = dx2 + Math.cos(da) * drr, dpy = dy2 + Math.sin(da) * drr * 0.36;
        if (j === 0) ctx.moveTo(dpx, dpy); else ctx.lineTo(dpx, dpy);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(238,246,252,' + (0.34 - nb * 0.12) + ')';
      ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(dx2, dy2 - dr * 0.10, dr * 0.82, dr * 0.27, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke(); ctx.lineCap = 'butt';
    }
    // 营地夯土磨损：同心踩踏环 + 放射刮痕
    ctx.save();
    for (i = 0; i < 4; i++) {
      ctx.strokeStyle = 'rgba(196,168,120,' + ((0.10 - i * 0.018) * (1 - nb * 0.4)) + ')';
      ctx.lineWidth = 7 - i;
      ctx.beginPath();
      ctx.ellipse(C.CORE_X, C.CORE_Y, 62 + i * 38, (62 + i * 38) * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(40,30,18,' + (0.22 - nb * 0.08) + ')'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath();
    for (i = 0; i < 42; i++) {
      var sa2 = this._seedRand(i * 71 + 301) * Math.PI * 2;
      var sr2 = 48 + this._seedRand(i * 73 + 303) * 150;
      var sx3 = C.CORE_X + Math.cos(sa2) * sr2, sy3 = C.CORE_Y + Math.sin(sa2) * sr2 * 0.94;
      ctx.moveTo(sx3, sy3);
      ctx.lineTo(sx3 + Math.cos(sa2 + 1.57) * (7 + this._seedRand(i) * 12),
        sy3 + Math.sin(sa2 + 1.57) * 5);
    }
    ctx.stroke(); ctx.restore();
    // 固定地理分区层（五区/古道/北径/巡道环），天色与夜罩在其上统一压暗
    this.drawMapDesign(ctx, state);
    // v10.5 天色渐变：DL.Daylight 按游戏时钟插值（清晨暖粉/中午青白/黄昏橙红压暗/入夜深蓝）
    if (state.phase === 'day' && DL.Daylight) {
      var dl = DL.Daylight.forState(state);
      var sg = ctx.createLinearGradient(0, 0, 0, C.WORLD_H);
      sg.addColorStop(0, 'rgba(' + DL.Daylight.rgb(dl.tint) + ',' + dl.tintA.toFixed(3) + ')');
      sg.addColorStop(0.55, 'rgba(' + DL.Daylight.rgb(dl.tint) + ',' + (dl.tintA * 0.4).toFixed(3) + ')');
      sg.addColorStop(1, 'rgba(16,12,20,' + dl.dark.toFixed(3) + ')');
      ctx.fillStyle = sg; ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
      // 太阳方位光晕：清晨在东(左)、黄昏在西(右)，高度随 elev
      var mins2 = DL.Game ? DL.Game.clockMinutes(state) : 720;
      var sunX = C.WORLD_W * (0.08 + 0.84 * Math.max(0, Math.min(1, (mins2 - 360) / 720)));
      var sunY = C.WORLD_H * (0.42 - 0.34 * dl.elev);
      var sgr = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, C.WORLD_W * 0.55);
      sgr.addColorStop(0, 'rgba(' + DL.Daylight.rgb(dl.sun) + ',' + (0.16 * dl.sunI).toFixed(3) + ')');
      sgr.addColorStop(1, 'rgba(' + DL.Daylight.rgb(dl.sun) + ',0)');
      ctx.fillStyle = sgr; ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    }

    // 昼夜色调罩
    ctx.fillStyle = 'rgba(90,107,115,' + (0.10 - nb * 0.06) + ')';   // 青灰雾光
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    if (nb > 0.01) {
      ctx.fillStyle = 'rgba(3,6,16,' + (nb * 0.46) + ')';
      ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    }
    // 惨白月光（左上）
    var mg = ctx.createRadialGradient(C.WORLD_W * 0.15, 0, 0, C.WORLD_W * 0.15, 0, C.WORLD_H * 1.2);
    mg.addColorStop(0, 'rgba(190,205,225,' + (0.08 + nb * 0.05) + ')');
    mg.addColorStop(1, 'rgba(190,205,225,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    // 雪地反光闪点（月光下雪晶 twinkle，种子位置+时间相位）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < 90; i++) {
      var tw = Math.sin(state.time * 2.4 + i * 2.39);
      if (tw < 0.55) continue;
      var spx = this._seedRand(i * 23 + 7) * C.WORLD_W;
      var spy = this._seedRand(i * 29 + 11) * C.WORLD_H;
      ctx.fillStyle = 'rgba(235,244,252,' + ((tw - 0.55) * (0.5 + nb * 0.7)) + ')';
      ctx.fillRect(spx - 2.4, spy, 4.8, 1.1);
      ctx.fillRect(spx, spy - 2.4, 1.1, 4.8);
    }
    ctx.restore();
  },

  // 全屏光影罩层（最后叠加）：篝火辉光呼吸 + 冷暖对比 + 暗角纵深
  drawLighting: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, nb = state.nightBlend || 0;
    var flick = 0.9 + 0.1 * Math.sin(t * 11) + 0.05 * Math.sin(t * 23 + 1.7);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 篝火大辉光（半径随火势/闪烁呼吸）
    var coreRatio = Math.max(0.25, (state.coreHp || 100) / (state.coreMax || 120));
    var fr = (210 + nb * 130) * flick * (0.7 + coreRatio * 0.45);
    var fg = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, 0, C.CORE_X, C.CORE_Y, fr);
    fg.addColorStop(0, 'rgba(255,175,88,' + (0.28 + nb * 0.20) + ')');
    fg.addColorStop(0.4, 'rgba(255,138,58,' + (0.13 + nb * 0.10) + ')');
    fg.addColorStop(1, 'rgba(255,110,40,0)');
    ctx.fillStyle = fg;
    ctx.fillRect(C.CORE_X - fr, C.CORE_Y - fr, fr * 2, fr * 2);
    // v6 暖金高光晕：中心一圈柔和金光，强化"庇护所是荒原唯一暖源"的焦点
    var hg = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, 0, C.CORE_X, C.CORE_Y, 120);
    hg.addColorStop(0, 'rgba(255,196,110,' + (0.12 + nb * 0.14) + ')');
    hg.addColorStop(1, 'rgba(255,170,80,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(C.CORE_X - 120, C.CORE_Y - 120, 240, 240);
    // 林夜提灯小辉光
    if (state.player) {
      var pg = ctx.createRadialGradient(state.player.x, state.player.y - 8, 0, state.player.x, state.player.y - 8, 66);
      pg.addColorStop(0, 'rgba(255,190,100,' + (0.13 + nb * 0.17) * flick + ')');
      pg.addColorStop(1, 'rgba(255,160,70,0)');
      ctx.fillStyle = pg;
      ctx.fillRect(state.player.x - 66, state.player.y - 74, 132, 132);
    }
    ctx.restore();
    // 天气视觉：暴雪斜飞雪幕 / 黑雾贴地雾团 / 劲风草浪线
    var wk = state.weather ? state.weather.kind : 'clear';
    if (wk === 'snow') {
      ctx.save(); ctx.strokeStyle = 'rgba(238,246,252,0.55)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath();
      for (var si2 = 0; si2 < 130; si2++) {
        var sx2 = (this._seedRand(si2 * 3 + 7) * (C.WORLD_W + 240) + t * 260) % (C.WORLD_W + 240) - 120;
        var sy2 = (this._seedRand(si2 * 5 + 9) * C.WORLD_H + t * 190) % C.WORLD_H;
        ctx.moveTo(sx2, sy2); ctx.lineTo(sx2 - 13, sy2 + 8);
      }
      ctx.stroke(); ctx.restore(); ctx.lineCap = 'butt';
    } else if (wk === 'fog') {
      ctx.save();
      for (var fi2 = 0; fi2 < 14; fi2++) {
        var fx3 = (this._seedRand(fi2 * 7 + 3) * C.WORLD_W + Math.sin(t * 0.14 + fi2) * 60);
        var fy3 = this._seedRand(fi2 * 11 + 5) * C.WORLD_H;
        var fr2 = 130 + this._seedRand(fi2 * 13) * 170;
        var fogG = ctx.createRadialGradient(fx3, fy3, 0, fx3, fy3, fr2);
        fogG.addColorStop(0, 'rgba(16,22,34,' + (0.34 + nb * 0.2) + ')');
        fogG.addColorStop(1, 'rgba(16,22,34,0)');
        ctx.fillStyle = fogG;
        ctx.fillRect(fx3 - fr2, fy3 - fr2, fr2 * 2, fr2 * 2);
      }
      ctx.restore();
    } else if (wk === 'wind') {
      ctx.save(); ctx.strokeStyle = 'rgba(220,232,244,0.28)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath();
      for (var wi2 = 0; wi2 < 42; wi2++) {
        var wx2 = (this._seedRand(wi2 * 7 + 21) * (C.WORLD_W + 300) + t * 420) % (C.WORLD_W + 300) - 150;
        var wy2 = this._seedRand(wi2 * 11 + 23) * C.WORLD_H;
        ctx.moveTo(wx2, wy2);
        ctx.quadraticCurveTo(wx2 + 34, wy2 - 6, wx2 + 72, wy2 + Math.sin(t * 3 + wi2) * 4);
      }
      ctx.stroke(); ctx.restore(); ctx.lineCap = 'butt';
    }
    // v24 夜里光圈外压暗：诡火暖光圈是唯一暖源，圈外沉入深蓝黑
    if (nb > 0.02) {
      var og = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, fr * 0.9, C.CORE_X, C.CORE_Y, fr * 3.4);
      og.addColorStop(0, 'rgba(8,10,24,0)');
      og.addColorStop(0.55, 'rgba(8,10,24,' + (nb * 0.34) + ')');
      og.addColorStop(1, 'rgba(5,6,16,' + (nb * 0.62) + ')');
      ctx.fillStyle = og;
      ctx.fillRect(C.CORE_X - fr * 3.4, C.CORE_Y - fr * 3.4, fr * 6.8, fr * 6.8);
      // 护罩红光晕（贴地红圈呼吸）
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var shR = (DL.Base && DL.Base.shieldRadius) ? DL.Base.shieldRadius(state) : 260;
      var sg2 = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, shR * 0.82, C.CORE_X, C.CORE_Y, shR * 1.12);
      sg2.addColorStop(0, 'rgba(255,59,48,0)');
      sg2.addColorStop(0.72, 'rgba(255,59,48,' + (0.10 + nb * 0.16) * flick + ')');
      sg2.addColorStop(1, 'rgba(255,59,48,0)');
      ctx.fillStyle = sg2;
      ctx.fillRect(C.CORE_X - shR * 1.12, C.CORE_Y - shR * 1.12, shR * 2.24, shR * 2.24);
      ctx.restore();
    }
    // 暗角：四角压暗，视线收束到营地（夜里更重）
    var vg = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, C.WORLD_H * 0.40, C.CORE_X, C.CORE_Y, C.WORLD_W * 0.64);
    vg.addColorStop(0, 'rgba(4,10,26,0)');
    vg.addColorStop(0.6, 'rgba(6,14,34,' + (0.10 + nb * 0.12) + ')');
    vg.addColorStop(1, 'rgba(3,8,24,' + (0.58 + nb * 0.28) + ')');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
  },


  // v27 NPC AI精灵 billboard：直立+翻转+纸片摇摆；未加载/无精灵返回 false 走代码 fallback
  _npcImgs: {},
  _drawNpcSprite: function (ctx, key, x, feetY, h, flip, t, seed, entity, moving) {
    if (!DL.NpcSprites || !DL.NpcSprites[key] || typeof Image === 'undefined') return false;
    var img = this._npcImgs[key];
    if (!img) { img = new Image(); this._npcImgs[key] = img; img.src = DL.NpcSprites[key]; }
    if (!img.complete || !img.naturalWidth) return false;
    // v30.6 自然步态；无 entity 时用 seed 缓存步态状态（流民每帧重建 jobs）
    if (!entity) {
      this._gaitCache = this._gaitCache || {};
      entity = this._gaitCache[key + ':' + (seed || 0)] =
        this._gaitCache[key + ':' + (seed || 0)] || {};
    }
    DL.Paper.walkSprite(ctx, img, x, feetY, h, flip || 1, t || 0, entity,
      { moving: !!moving, seed: seed || 1 });
    return true;
  },

  // 营地场景层（v3 俯视丰富度）：木屋/帐篷/水井/推车/柴堆/灯笼/旗帜/流民小人
  // 位置在槽位环(102)与篱笆(154)之间、槽位夹角处，不挡建造与战斗
  drawCamp: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, nb = state.nightBlend || 0;
    var cx = C.CORE_X, cy = C.CORE_Y;
    function shadow(x, y, rx, ry) {
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath(); ctx.ellipse(x + 4, y + ry * 0.7, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    }
    function hut(x, y, s, rot) {
      // v29 金色扁平代码木屋 -> AI 茅草居民房精灵（立体纸片风）
      ctx.save(); ctx.translate(x, y); DL.Iso.upright(ctx);
      var _hutAI = DL.Map.drawWorldSprite(ctx, 'b_hut', 0, 16 * s, 122 * s);
      ctx.restore();
      if (_hutAI) {
        for (var sm2 = 0; sm2 < 4; sm2++) {
          var sp2 = (t * 0.16 + sm2 / 4 + x * 0.01) % 1;
          ctx.fillStyle = 'rgba(205,215,226,' + ((1 - sp2) * (0.30 - nb * 0.12)) + ')';
          ctx.beginPath();
          ctx.ellipse(x - 26 * s + Math.sin(sp2 * 6 + x) * 6 + sp2 * 14, y - 62 * s - sp2 * 40, 3.5 + sp2 * 8, 2.6 + sp2 * 5.5, 0.3, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }
      shadow(x, y, 30 * s, 11 * s);
      ctx.save(); ctx.translate(x, y); DL.Iso.upright(ctx); ctx.rotate(rot + DL.Paper.sway(t, x * 0.01, 0.006)); ctx.scale(s, s);
      // 石基座（错缝石块+雪沿）
      for (var sb = 0; sb < 6; sb++) {
        ctx.fillStyle = sb % 2 ? '#565d66' : '#454b54';
        ctx.beginPath(); ctx.ellipse(-22 + sb * 9, 17.5, 5.4, 3.4, 0.1, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(226,234,240,0.4)';
        ctx.beginPath(); ctx.ellipse(-23 + sb * 9, 15.8, 3.2, 1.4, -0.2, 0, Math.PI * 2); ctx.fill();
      }
      // 墙体：竖木板逐块明暗 + 木纹波线 + 木结
      var plankCols = ['#5d4026', '#6b4a2f', '#54381f', '#755334', '#604226', '#6b4a2f', '#4e3520'];
      for (var pi2 = 0; pi2 < 7; pi2++) {
        ctx.fillStyle = plankCols[pi2];
        ctx.fillRect(-26 + pi2 * 7.45, -14, 7.45, 30);
      }
      DL.Paper.ink(ctx, 3); ctx.strokeRect(-26, -14, 52, 30); // v24 立牌描边
      DL.Paper.hatch(ctx, 8, -10, 15, 22, 6, 'rgba(23,17,11,0.4)', 2);
      var wallG = ctx.createLinearGradient(-26, 0, 26, 0);
      wallG.addColorStop(0, 'rgba(255,210,150,0.13)'); wallG.addColorStop(0.55, 'rgba(0,0,0,0)');
      wallG.addColorStop(1, 'rgba(0,0,0,0.34)');
      ctx.fillStyle = wallG; ctx.fillRect(-26, -14, 52, 30);
      ctx.strokeStyle = 'rgba(28,18,10,0.75)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (var i = 0; i <= 7; i++) { ctx.moveTo(-26 + i * 7.45, -14); ctx.lineTo(-26 + i * 7.45, 16); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(46,30,16,0.55)'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (var gi = 0; gi < 12; gi++) {
        var gx = -23 + gi * 4.2;
        ctx.moveTo(gx, -12);
        ctx.quadraticCurveTo(gx + 1.6, 0, gx - 0.8, 14);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(40,26,14,0.8)';
      [[-15, 2], [4, -6], [18, 7]].forEach(function (kn) {
        ctx.beginPath(); ctx.ellipse(kn[0], kn[1], 1.7, 2.4, 0.2, 0, Math.PI * 2); ctx.fill();
      });
      // 茅草屋顶（俯视两坡面+屋脊+残雪）
      var roofG = ctx.createLinearGradient(0, -16, 0, 0);
      roofG.addColorStop(0, '#a07c46'); roofG.addColorStop(1, '#7d5f33');
      ctx.fillStyle = roofG;
      ctx.beginPath(); ctx.moveTo(-31, -16); ctx.lineTo(31, -16); ctx.lineTo(24, 0); ctx.lineTo(-24, 0); ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3.2); ctx.stroke();
      var roofG2 = ctx.createLinearGradient(0, 0, 0, 17);
      roofG2.addColorStop(0, '#86683a'); roofG2.addColorStop(1, '#5f4826');
      ctx.fillStyle = roofG2;
      ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.lineTo(32, 5); ctx.lineTo(-32, 5); ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3.2); ctx.stroke(); // v24 立牌正面檐口（墙面窗门露出）
      DL.Paper.hatch(ctx, -24, -13, 48, 11, 12, 'rgba(52,38,18,0.55)', 2); // 屋顶排线
      ctx.strokeStyle = 'rgba(60,44,20,0.55)'; ctx.lineWidth = 1;
      for (var j = -4; j <= 4; j++) {
        ctx.beginPath(); ctx.moveTo(j * 7, -15); ctx.lineTo(j * 5.4, 0); ctx.lineTo(j * 7, 16); ctx.stroke();
      }
      // 茅草层叠：两坡各三排扇贝草帘 + 草丝笔触
      ctx.strokeStyle = 'rgba(52,38,18,0.5)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
      for (var row = 0; row < 3; row++) {
        var ry1 = -13 + row * 4.6, ry2 = 4.5 + row * 4.6;
        ctx.beginPath();
        for (var sc = -4; sc <= 4; sc++) {
          ctx.moveTo(sc * 6.4 - 3.2, ry1);
          ctx.quadraticCurveTo(sc * 6.4, ry1 + 3.4, sc * 6.4 + 3.2, ry1);
          ctx.moveTo(sc * 6.4 - 3.2, ry2);
          ctx.quadraticCurveTo(sc * 6.4, ry2 + 3.4, sc * 6.4 + 3.2, ry2);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(214,178,110,0.4)'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (var st2 = 0; st2 < 26; st2++) {
        var stx = -27 + (st2 * 37 % 54), sty = -14 + (st2 * 23 % 28);
        ctx.moveTo(stx, sty); ctx.lineTo(stx + 2.2, sty + 4.6);
      }
      ctx.stroke(); ctx.lineCap = 'butt';
      // 屋脊瓦：半圆瓦当一排 + 檐口投影
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(-31, 15.5, 62, 3);
      for (var ti2 = 0; ti2 < 9; ti2++) {
        ctx.fillStyle = ti2 % 2 ? '#5d4a33' : '#6e583c';
        ctx.beginPath(); ctx.arc(-22 + ti2 * 5.5, 0, 3.1, Math.PI, 0); ctx.fill();
        ctx.fillStyle = 'rgba(226,234,240,0.5)';
        ctx.beginPath(); ctx.arc(-22 + ti2 * 5.5, -1.6, 2.2, Math.PI, 0); ctx.fill();
      }
      ctx.fillStyle = '#4a3421'; ctx.fillRect(-25, -2.4, 50, 4.8);
      // 屋脊梁木纹顺梁长走（横纹），与墙板竖纹区分构件
      ctx.strokeStyle = 'rgba(214,178,120,0.4)'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-24, -1.2); ctx.quadraticCurveTo(0, -0.2, 24, -1.4);
      ctx.moveTo(-24, 1.1); ctx.quadraticCurveTo(2, 2, 24, 0.9);
      ctx.stroke();
      // 屋顶积雪顺坡：脊上最厚，雪舌沿坡面下滑向檐口收细，檐口挂冰凌
      ctx.fillStyle = 'rgba(232,240,248,0.42)';
      ctx.beginPath(); ctx.ellipse(0, -2.2, 19, 2.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(232,240,248,0.4)'; ctx.lineCap = 'round';
      for (var sn2 = -4; sn2 <= 4; sn2++) {
        if (sn2 === 1 || sn2 === -3) continue;       // 留化雪露草处，雪不是整片贴图
        ctx.lineWidth = 2.5 - Math.abs(sn2) * 0.28;
        ctx.beginPath();
        ctx.moveTo(sn2 * 5.6, -3.4); ctx.lineTo(sn2 * 6.8, -13.5);   // 北坡雪舌
        ctx.moveTo(sn2 * 5.6 + 2, 1.6); ctx.lineTo(sn2 * 6.8 + 2.4, 13.8); // 南坡雪舌
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      // v27.1 冰凌挂前檐口下贴墙面（原 y17.6 在墙基以下悬空，像抠图蓝白残边）
      ctx.fillStyle = 'rgba(205,228,244,0.55)';
      for (var ic2 = 0; ic2 < 6; ic2++) {
        var icx = -22 + ic2 * 8.8;
        ctx.beginPath(); ctx.moveTo(icx, 5.2); ctx.lineTo(icx + 1.5, 5.2); ctx.lineTo(icx + 0.75, 8.4 + (ic2 % 3) * 0.9); ctx.closePath(); ctx.fill();
      }
      // 暖窗（十字窗棂）+ 木门
      ctx.fillStyle = '#ffc06a'; ctx.fillRect(9, 11, 8, 6);
      ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1.2; ctx.strokeRect(9, 11, 8, 6);
      ctx.beginPath(); ctx.moveTo(13, 11); ctx.lineTo(13, 17); ctx.moveTo(9, 14); ctx.lineTo(17, 14); ctx.stroke();
      ctx.fillStyle = '#3c2a18'; ctx.fillRect(-17, 6, 9, 11);
      ctx.strokeStyle = '#241708'; ctx.strokeRect(-17, 6, 9, 11);
      ctx.fillStyle = '#c9973f'; ctx.beginPath(); ctx.arc(-9.6, 11.5, 1.2, 0, Math.PI * 2); ctx.fill();
      // 门板木纹顺门高竖走 + 门闩横木纹横走；旧铁铰链冷反光 vs 皮拉手哑光
      ctx.strokeStyle = 'rgba(140,104,64,0.55)'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-14.6, 6.6); ctx.quadraticCurveTo(-13.8, 11, -14.8, 16.4);
      ctx.moveTo(-11.4, 6.6); ctx.quadraticCurveTo(-10.8, 11, -11.6, 16.4);
      ctx.moveTo(-16.6, 9.2); ctx.lineTo(-8.6, 9.2);
      ctx.stroke();
      ctx.fillStyle = '#39424e'; ctx.fillRect(-17, 7.4, 3.4, 1.5); ctx.fillRect(-17, 14.2, 3.4, 1.5);
      ctx.fillStyle = 'rgba(214,230,244,0.85)'; ctx.fillRect(-17, 7.4, 3.4, 0.55); ctx.fillRect(-17, 14.2, 3.4, 0.55);
      ctx.strokeStyle = '#5a3d28'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-9.6, 12.4); ctx.quadraticCurveTo(-8.4, 14.4, -9.8, 15.6); ctx.stroke(); ctx.lineCap = 'butt';
      // 石烟囱
      ctx.fillStyle = '#5a6068'; ctx.fillRect(15, -15, 7, 9);
      ctx.fillStyle = '#454b54'; ctx.fillRect(14, -16.5, 9, 2.6);
      ctx.restore();
      // 炊烟（确定性上升飘散，白天更明显）
      for (var sm = 0; sm < 4; sm++) {
        var sp = (t * 0.16 + sm / 4 + x * 0.01) % 1;
        ctx.fillStyle = 'rgba(205,215,226,' + ((1 - sp) * (0.30 - nb * 0.12)) + ')';
        ctx.beginPath();
        ctx.ellipse(x + 18 * s + Math.sin(sp * 6 + x) * 6 + sp * 14, y - 20 * s - sp * 44, 3.5 + sp * 8, 2.6 + sp * 5.5, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (nb > 0.05) { // 夜里窗光晕
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        var wg = ctx.createRadialGradient(x + 12 * s, y + 14 * s, 0, x + 12 * s, y + 14 * s, 30 * s);
        wg.addColorStop(0, 'rgba(255,176,90,' + (0.30 * nb) + ')'); wg.addColorStop(1, 'rgba(255,176,90,0)');
        ctx.fillStyle = wg; ctx.fillRect(x - 22 * s, y - 18 * s, 68 * s, 64 * s); ctx.restore();
      }
    }
    function deadTree(x, y, s) {
      ctx.strokeStyle = 'rgba(40,30,20,' + (0.9 - nb * 0.3) + ')';
      ctx.lineCap = 'round';
      ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.moveTo(x, y + 8 * s); ctx.quadraticCurveTo(x + 2 * s, y - 8 * s, x - 2 * s, y - 20 * s); ctx.stroke();
      ctx.lineWidth = 2.2 * s;
      [[-14, -30], [12, -34], [-7, -40], [16, -22]].forEach(function (b) {
        ctx.beginPath(); ctx.moveTo(x - 2 * s, y - 18 * s);
        ctx.quadraticCurveTo(x + b[0] * 0.5 * s, y + (b[1] + 6) * s, x + b[0] * s, y + b[1] * s); ctx.stroke();
      });
      ctx.lineCap = 'butt';
      shadow(x, y + 6 * s, 12 * s, 4 * s);
    }
    // ---- v9 营地观感精简：只留诡火（火堆由 base.draw 绘制）与一座居民房 ----
    // 按设定集「袖珍小屋 / 木屋」：夜里非战斗人员（流民）躲进去，屋外不再有人影。
    var hutX = cx - 118, hutY = cy + 26;
    // v27.1 木屋与流民按 (x+y) 深度排序绘制：屋后的人被屋挡，不再像站屋顶
    var _hutDrawn = false;
    function drawHutOnce() {
      if (_hutDrawn) return; _hutDrawn = true;
      hut(hutX, hutY, 1.12, 0);
    }
    if (nb > 0.30) { drawHutOnce();
      // 窗内暖光 + 屋内人影剪影（躲避永夜）
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,186,100,' + (0.06 + nb * 0.14) + ')';
      ctx.beginPath(); ctx.arc(hutX + 18, hutY - 3, 40, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(30,20,14,' + (0.30 * nb) + ')';
      for (var hs = 0; hs < 3; hs++) {
        ctx.beginPath(); ctx.ellipse(hutX - 12 + hs * 12, hutY - 2, 3.2, 5.4, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // ---- 流民小人：围火而坐 + 环营走动（2D 不显示名字，画面简洁；3D 才有名字牌） ----
    var robeCols = ['#c96a2b', '#4a5a6e', '#7a6a4a', '#5c4a3a', '#6e5a3a', '#4a4e3a', '#5a4a6e', '#3a4a5c'];
    function person(x, y, col, seated, faceA, variant) {
      // 流民 v4.5：每人独立发型/肤色/配饰/动作（织补婆婆头巾、老账房须、
      // 小孩短发、伤员绷带、搬柴背篓、巡营斗笠…），2D 不显示名字靠形象辨认
      var v = variant || 0;
      var skins = ['#e0b48c', '#c98f5f', '#eec39b', '#d9a878', '#c98f5f', '#e0b48c', '#b57e52', '#eec39b'];
      var skin = skins[v % skins.length];
      var walkPh = Math.sin(t * 7 + v * 2.1);
      // 三类剪影（2D 不显示名字，靠体型辨认）：瘦窄匠人 / 矮小孩童 / 披肩守夜人
      var arch = (v % 3 === 2) ? 'child' : (v % 3 === 0 ? 'watch' : 'artisan');
      DL.Paper.contact(ctx, x, y + 12, arch === 'child' ? 10 : 14.5, 0.46); // v27.1 接触影贴脚加大，不再悬空无影
      // v27 流民AI精灵：按 variant 固定分配变体（不闪烁），婆婆/老翁/孩童/女猎户/农夫轮换
      var npcKeys = ['granny', 'elder', 'child', 'huntress', 'farmer', 'huntress', 'granny', 'elder'];
      var npcKey = npcKeys[v % npcKeys.length];
      // v27.1 比例统一：成人站 60 / 围火 54 / 孩童 42，婆婆佝偻略矮、老翁次之
      var npcH = (npcKey === 'child' ? 42 : (seated ? 54 : 60)) *
        (npcKey === 'granny' ? 0.92 : (npcKey === 'elder' ? 0.96 : 1));
      if (DL.Map._drawNpcSprite(ctx, npcKey, x, y + 12, npcH,
          Math.cos(faceA || 0) < -0.2 ? -1 : 1, t, v * 1.7, null, !seated)) return;
      ctx.save(); ctx.translate(x, y); DL.Iso.upright(ctx); ctx.rotate(DL.Paper.sway(t, v * 1.7, seated ? 0.012 : 0.02)); // v24 纸片小人摇摆
      var flipP = Math.cos(faceA || 0) < -0.2 ? -1 : 1;
      if (arch === 'artisan') ctx.scale(flipP * 0.84, 1.07);       // 瘦窄高挑
      else if (arch === 'child') ctx.scale(flipP * 0.9, 0.74);     // 矮小（头另放大）
      else ctx.scale(flipP * 1.14, 1.0);                           // 守夜人宽肩披肩
      var topY = seated ? -6 : -10;
      // 腿与布鞋（走动交替，坐时盘腿）
      if (!seated) {
        ctx.strokeStyle = '#33291d'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-2.2, 4); ctx.lineTo(-3 + walkPh * 3.4, 10.5);
        ctx.moveTo(2.4, 4); ctx.lineTo(3.2 - walkPh * 3.4, 10.5);
        ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = '#241a10';
        ctx.beginPath(); ctx.ellipse(-2.6 + walkPh * 3.4, 11.2, 3, 1.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(3.6 - walkPh * 3.4, 11.2, 3, 1.5, 0, 0, Math.PI * 2); ctx.fill();
      } else if (arch === 'artisan') {
        // 匠人坐石墩：臀贴石面、双脚平踏地面（接触点不悬空）
        ctx.fillStyle = '#565d66';
        ctx.beginPath(); ctx.ellipse(0, 9.6, 7.6, 3.1, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(24,28,34,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-6.4, 10.6); ctx.lineTo(-2, 11.8); ctx.lineTo(3, 11); ctx.lineTo(6.6, 10.4); ctx.stroke();
        ctx.strokeStyle = '#33291d'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-3.4, 5); ctx.lineTo(-5.6, 8.6); ctx.lineTo(-5.4, 11.6);
        ctx.moveTo(3.6, 5); ctx.lineTo(5.8, 8.6); ctx.lineTo(6, 11.6);
        ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = '#241a10';
        ctx.beginPath(); ctx.ellipse(-4.6, 12.2, 3.1, 1.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(6.8, 12.2, 3.1, 1.5, 0, 0, Math.PI * 2); ctx.fill();
      } else {
        // 守夜人/孩童蹲姿：膝外张、脚跟离地脚尖撑地、臀近脚跟
        ctx.strokeStyle = '#33291d'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-2.6, 4.6); ctx.lineTo(-7.2, 7.6); ctx.lineTo(-5.6, 11.4);
        ctx.moveTo(2.8, 4.6); ctx.lineTo(7.4, 7.6); ctx.lineTo(6, 11.4);
        ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = '#241a10';
        ctx.beginPath(); ctx.ellipse(-4.4, 12, 3.2, 1.5, -0.28, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(7.2, 12, 3.2, 1.5, -0.28, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(226,236,246,0.5)';   // 脚尖前雪被踩实
        ctx.beginPath(); ctx.ellipse(-1.6, 12.6, 2.6, 1, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(9.8, 12.6, 2.6, 1, 0, 0, Math.PI * 2); ctx.fill();
      }
      // 长袍（渐变+下摆破边+衣纹+补丁）
      var robeG = ctx.createLinearGradient(-7, topY, 7, 9);
      robeG.addColorStop(0, col); robeG.addColorStop(1, 'rgba(20,16,12,0.92)');
      ctx.fillStyle = robeG;
      ctx.beginPath();
      ctx.moveTo(0, topY);
      ctx.quadraticCurveTo(6.8, topY + 4, 7.4, 8.4);
      ctx.lineTo(4.6, 7.2); ctx.lineTo(2.2, 9); ctx.lineTo(-0.6, 7.4);
      ctx.lineTo(-3.4, 9.2); ctx.lineTo(-5.6, 7.4); ctx.lineTo(-7.4, 8.6);
      ctx.quadraticCurveTo(-6.8, topY + 4, 0, topY);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.moveTo(-2.6, topY + 3); ctx.quadraticCurveTo(-3.8, 2, -4.2, 7.6);
      ctx.moveTo(2.8, topY + 3); ctx.quadraticCurveTo(3.9, 2, 4.4, 7.6);
      ctx.moveTo(0.2, topY + 2); ctx.lineTo(-0.4, 3);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,235,200,0.38)';
      ctx.beginPath(); ctx.moveTo(-1.4, topY + 1.4); ctx.quadraticCurveTo(-2.4, 2, -2.8, 6.8); ctx.stroke();
      // 补丁
      ctx.fillStyle = 'rgba(230,220,195,0.5)';
      ctx.fillRect(v % 2 ? 2.6 : -5.2, 4.6, 3.1, 2.7);
      ctx.strokeStyle = 'rgba(60,45,30,0.7)'; ctx.lineWidth = 0.6;
      ctx.strokeRect(v % 2 ? 2.6 : -5.2, 4.6, 3.1, 2.7);
      // 交领 + 腰带 + 绳结
      ctx.strokeStyle = 'rgba(245,232,205,0.75)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-3.2, topY + 0.6); ctx.lineTo(0.6, topY + 5);
      ctx.moveTo(3.4, topY + 0.6); ctx.lineTo(0.6, topY + 5);
      ctx.stroke();
      ctx.fillStyle = '#2e2114'; ctx.fillRect(-5.6, 1.8, 11.2, 2.1);
      ctx.strokeStyle = '#8a6a3e'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(3.4, 3.9); ctx.quadraticCurveTo(4.4, 6.4, 3.6, 8.2); ctx.stroke();
      ctx.lineCap = 'butt';
      // 腰包（旧皮哑光+翻盖针脚+铜扣暖点）：匠人工具包最大、孩童最小
      var pouchW = arch === 'artisan' ? 5.2 : (arch === 'child' ? 3.6 : 4.4);
      ctx.fillStyle = '#5a3d28';
      ctx.beginPath();
      ctx.moveTo(-5.8, 3.6); ctx.lineTo(-5.8 + pouchW, 3.6);
      ctx.lineTo(-5.4 + pouchW, 8); ctx.quadraticCurveTo(-5.8 + pouchW / 2, 9, -5.4, 8);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6e4c30'; ctx.fillRect(-5.8, 3.6, pouchW, 1.9);
      ctx.strokeStyle = 'rgba(232,214,178,0.8)'; ctx.lineWidth = 0.7; ctx.setLineDash([1.6, 1.6]);
      ctx.beginPath(); ctx.moveTo(-5.6, 5.5); ctx.lineTo(-6 + pouchW, 5.5); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#c9973f'; ctx.beginPath(); ctx.arc(-5.8 + pouchW / 2, 5.9, 0.85, 0, Math.PI * 2); ctx.fill();
      if (arch === 'watch') {
        // 守夜人披肩：毛边织物覆双肩垂到腰，雪压肩头、破边齿口
        var shawlG = ctx.createLinearGradient(-8, topY, 8, 4);
        shawlG.addColorStop(0, '#4c4438'); shawlG.addColorStop(0.55, '#3c352b'); shawlG.addColorStop(1, '#29241d');
        ctx.fillStyle = shawlG;
        ctx.beginPath();
        ctx.moveTo(-2.6, topY - 0.6);
        ctx.quadraticCurveTo(-8.6, topY + 1.6, -8.8, 3.4);
        ctx.lineTo(-6.2, 2.2); ctx.lineTo(-4, 4.2); ctx.lineTo(-1.4, 2.6);
        ctx.lineTo(1.2, 4.4); ctx.lineTo(3.8, 2.6); ctx.lineTo(6.2, 4.2); ctx.lineTo(8.8, 3.2);
        ctx.quadraticCurveTo(8.6, topY + 1.6, 2.8, topY - 0.6);
        ctx.quadraticCurveTo(0, topY + 2.2, -2.6, topY - 0.6);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(190,170,140,0.5)'; ctx.lineWidth = 0.9; ctx.setLineDash([2.2, 2]);
        ctx.beginPath(); ctx.moveTo(-8.2, 1.6); ctx.quadraticCurveTo(0, 4.6, 8.2, 1.6); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(232,240,248,0.7)';
        ctx.beginPath(); ctx.ellipse(-5.6, topY + 1.2, 3.6, 1.5, -0.35, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(5.8, topY + 1.2, 3.4, 1.4, 0.35, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#8a6a34';   // 披肩铜别针（暖反光）
        ctx.beginPath(); ctx.arc(0.2, topY + 3.4, 1.25, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,226,170,0.95)'; ctx.fillRect(-0.6, topY + 2.7, 1.5, 0.6);
      }
      // 手臂+道具贴手：先算双手坐标，道具握柄穿过手心，再画手压住握柄
      var armSw = seated ? Math.sin(t * 1.7 + v) * 0.7 : walkPh * 2.6;
      var hx1, hy1, hx2, hy2;   // 左手 / 右手（本地坐标，+x 为朝向）
      if (arch === 'child' && !seated) {          // 孩童搂柴：双手托在柴捆下
        hx1 = -2.6; hy1 = 3.4 + Math.abs(walkPh) * 0.5; hx2 = 4.6; hy2 = 3.2 + Math.abs(walkPh) * 0.5;
      } else if (seated) {
        hx1 = -3.2; hy1 = 5.2 + armSw * 0.4; hx2 = 4; hy2 = 5.2 - armSw * 0.4;
      } else {
        hx1 = -6.6; hy1 = 1.8 + armSw; hx2 = 6.6; hy2 = 1.8 - armSw;
      }
      if (arch === 'watch') { hx2 = 7.6; hy2 = seated ? 3.4 : 0.6; }  // 右手握矛定点
      ctx.strokeStyle = col; ctx.lineWidth = arch === 'child' ? 3 : 3.6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4.6, topY + 3.4); ctx.quadraticCurveTo(-6.6, (topY + hy1) / 2 + 1, hx1, hy1);
      ctx.moveTo(4.6, topY + 3.4); ctx.quadraticCurveTo(6.8, (topY + hy2) / 2 + 1, hx2, hy2);
      ctx.stroke(); ctx.lineCap = 'butt';
      // 旧皮护腕（哑光+绑绳）：守夜人双腕、匠人右腕，贴在手腕处
      function wristGuard(hx, hy) {
        ctx.strokeStyle = '#5a3d28'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(hx * 0.82, hy - 1.7); ctx.lineTo(hx * 0.94, hy - 0.5); ctx.stroke();
        ctx.strokeStyle = 'rgba(232,214,178,0.85)'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(hx * 0.84, hy - 1.9); ctx.lineTo(hx * 0.96, hy - 0.7); ctx.stroke();
        ctx.lineCap = 'butt';
      }
      if (arch === 'watch') { wristGuard(hx1, hy1); wristGuard(hx2, hy2); }
      else if (arch === 'artisan') wristGuard(hx2, hy2);
      // 道具（握柄必穿手心）
      if (arch === 'watch') {
        // 长矛：矛杆穿过右手，矛尖旧铁冷光，杆尾杵地（蹲时）/ 随步轻晃（走时）
        var spearTilt = seated ? 0.06 : Math.sin(t * 3.5 + v) * 0.05;
        ctx.save(); ctx.translate(hx2, hy2); ctx.rotate(spearTilt);
        ctx.strokeStyle = '#4a3421'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(0, seated ? 9.4 : 11.6); ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = '#6a7684';
        ctx.beginPath(); ctx.moveTo(-2, -18.6); ctx.lineTo(0, -26); ctx.lineTo(2, -18.6); ctx.lineTo(0, -16.8); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(224,238,250,0.95)';
        ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(1.1, -20); ctx.lineTo(0, -18.4); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#5a3d28'; ctx.lineWidth = 2.6;   // 矛缨皮绳
        ctx.beginPath(); ctx.moveTo(0, -16.4); ctx.quadraticCurveTo(2.6, -13.6, 1.6, -11.4); ctx.stroke();
        ctx.restore();
      } else if (arch === 'artisan') {
        // 匠人斧：走时右手挥斧劈柴节奏，坐时斧刃朝下抵石墩磨刃
        var chop = seated ? 0.5 : Math.sin(t * 4.6 + v * 1.9) * 0.85 - 0.35;
        ctx.save(); ctx.translate(hx2, hy2); ctx.rotate(chop);
        ctx.strokeStyle = '#6e5230'; ctx.lineWidth = 2.3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 3.4); ctx.lineTo(0, -8.6); ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = '#4c5766';
        ctx.beginPath();
        ctx.moveTo(0, -9.4); ctx.quadraticCurveTo(6.4, -9.8, 7.2, -5.4);
        ctx.quadraticCurveTo(3.6, -4.2, 0, -4.6); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(224,238,250,0.95)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(6.9, -8.6); ctx.quadraticCurveTo(7.3, -6.4, 6.4, -4.9); ctx.stroke(); ctx.lineCap = 'butt';
        ctx.restore();
      } else if (!seated) {
        // 孩童搂柴：三根短柴横抱胸前，双手托底、柴端年轮朝外
        ctx.save(); ctx.translate(1, 0.6 + Math.abs(walkPh) * 0.5); ctx.rotate(-0.1);
        for (var lg6 = 0; lg6 < 3; lg6++) {
          ctx.fillStyle = lg6 % 2 ? '#5c3d20' : '#4a3018';
          ctx.fillRect(-5.4, -2.6 + lg6 * 2.7, 11.4, 2.5);
          ctx.fillStyle = '#c9a876';
          ctx.beginPath(); ctx.ellipse(6.1, -1.35 + lg6 * 2.7, 1.15, 1.25, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = 'rgba(90,64,36,0.85)'; ctx.lineWidth = 0.6;
          ctx.beginPath(); ctx.ellipse(6.1, -1.35 + lg6 * 2.7, 0.55, 0.6, 0, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.strokeStyle = '#5a3d28'; ctx.lineWidth = 1.6;   // 捆柴皮绳
        ctx.beginPath(); ctx.moveTo(-2.6, -3); ctx.lineTo(-2.6, 5.4); ctx.moveTo(2.8, -3); ctx.lineTo(2.8, 5.4); ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.arc(hx1, hy1, 1.9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(hx2, hy2, 1.9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(120,80,50,0.75)'; ctx.lineWidth = 0.8; ctx.lineCap = 'round';
      ctx.beginPath();   // 指节线压在握柄上
      ctx.moveTo(hx2 - 1.3, hy2 - 0.5); ctx.lineTo(hx2 + 1.3, hy2 - 0.5);
      ctx.moveTo(hx2 - 1.3, hy2 + 0.7); ctx.lineTo(hx2 + 1.3, hy2 + 0.7);
      ctx.stroke(); ctx.lineCap = 'butt';
      // 配饰：背篓/包袱/斗笠/拐杖（按 variant）
      if (v === 4) { // 搬柴背篓+柴
        ctx.fillStyle = '#6e5230';
        ctx.beginPath(); ctx.moveTo(-9.5, -4); ctx.lineTo(-5.8, -4); ctx.lineTo(-6.6, 4.6); ctx.lineTo(-8.8, 4.6); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(40,28,14,0.7)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(-9.3, -1); ctx.lineTo(-6, -1); ctx.moveTo(-9, 1.8); ctx.lineTo(-6.3, 1.8); ctx.stroke();
        ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-8.6, -4); ctx.lineTo(-9.6, -9); ctx.moveTo(-7, -4); ctx.lineTo(-6.8, -9.6); ctx.stroke();
        ctx.lineCap = 'butt';
      }
      if (v === 6) { // 包袱
        ctx.fillStyle = '#7a4a52';
        ctx.beginPath(); ctx.ellipse(-7.6, -2, 3.6, 4.4, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(40,20,26,0.7)'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(-10.6, -4.6); ctx.lineTo(-4.8, 0.8); ctx.stroke();
      }
      if (v === 1 || v === 7) { // 拐杖
        ctx.strokeStyle = '#4a3421'; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(7.4, -6); ctx.quadraticCurveTo(8.6, -8.4, 7.2, -9.6);
        ctx.moveTo(7.4, -6); ctx.lineTo(8.4, 10.6); ctx.stroke(); ctx.lineCap = 'butt';
      }
      // 头：脸（眼/眉/腮）+ 发型变体
      var headY = seated ? -10.4 : -14.4;
      var headR = arch === 'child' ? 1.28 : 1;   // 孩童头身比大，矮小剪影成立
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.ellipse(0.4, headY, 4.6 * headR, 5.2 * headR, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(190,110,80,0.4)';
      ctx.beginPath(); ctx.ellipse(2.9, headY + 1.7, 1.5, 1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#241a12';
      ctx.beginPath(); ctx.ellipse(2.4, headY - 0.2, 0.75, 1.05, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#241a12'; ctx.lineWidth = 0.9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(1.2, headY - 1.9); ctx.lineTo(3.6, headY - 1.7); ctx.stroke();
      ctx.strokeStyle = 'rgba(120,70,50,0.8)';
      ctx.beginPath(); ctx.moveTo(2.2, headY + 2.7); ctx.quadraticCurveTo(3.1, headY + 3.1, 4, headY + 2.6); ctx.stroke();
      ctx.lineCap = 'butt';
      var hair = ['#5a4632', '#8a8a86', '#1c1611', '#2a2018', '#1c1611', '#3a2c1e', '#16110d', '#6e5a44'][v % 8];
      ctx.fillStyle = hair;
      if (v === 0) { // 织补婆婆：头巾
        ctx.beginPath(); ctx.arc(0, headY - 1.2, 5.1, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
        ctx.fillStyle = '#a83a44';
        ctx.beginPath();
        ctx.moveTo(-5.2, headY - 2.6); ctx.quadraticCurveTo(0, headY - 8.6, 5.4, headY - 2.4);
        ctx.lineTo(4.4, headY - 0.8); ctx.quadraticCurveTo(0, headY - 5.6, -4.2, headY - 1);
        ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(-4.9, headY - 1.4, 1.7, 0, Math.PI * 2); ctx.fill();
      } else if (v === 2) { // 小孩：短发呆毛
        ctx.beginPath(); ctx.arc(0, headY - 2, 5.7, Math.PI, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = hair; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0.4, headY - 7.4); ctx.quadraticCurveTo(1.8, headY - 10.2, 3.6, headY - 9.4); ctx.stroke();
        ctx.lineCap = 'butt';
      } else if (v === 5) { // 斗笠
        ctx.beginPath(); ctx.arc(0, headY - 1.4, 4.7, Math.PI, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#b89a5e';
        ctx.beginPath(); ctx.ellipse(0.4, headY - 3.6, 8.6, 2.5, -0.08, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(110,84,40,0.8)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.ellipse(0.4, headY - 3.6, 6.2, 1.7, -0.08, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(0.4, headY - 3.6, 3.6, 1, -0.08, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#9a7c46';
        ctx.beginPath(); ctx.ellipse(0.4, headY - 4.8, 3.4, 1.9, 0, Math.PI, Math.PI * 2); ctx.fill();
      } else { // 发髻/辫子
        ctx.beginPath(); ctx.arc(-0.3, headY - 1.7, 4.8, Math.PI * 0.92, Math.PI * 2.02); ctx.fill();
        ctx.beginPath(); ctx.arc(-0.6, headY - 6.3, 2.1, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,210,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(-0.6, headY - 6.3, 1.5, Math.PI, Math.PI * 1.7); ctx.stroke();
        if (v === 6 || v === 3) { // 长辫
          ctx.strokeStyle = hair; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-3.8, headY - 3.4);
          ctx.quadraticCurveTo(-6.4, headY + 2, -5.6, headY + 8.4);
          ctx.stroke(); ctx.lineCap = 'butt';
          ctx.fillStyle = '#a83a44';
          ctx.beginPath(); ctx.arc(-5.6, headY + 8.8, 1.3, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (arch === 'artisan' && v !== 1) {
        // 匠人头巾：毛边布巾包髻、侧边打结垂尾，干活不散发
        ctx.fillStyle = v % 2 ? '#6e5a44' : '#5c6650';
        ctx.beginPath();
        ctx.moveTo(-5, headY - 2.2);
        ctx.quadraticCurveTo(0, headY - 8.8, 5.2, headY - 2.4);
        ctx.lineTo(4.2, headY - 0.9);
        ctx.quadraticCurveTo(0, headY - 5.4, -4, headY - 1.1);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(240,228,200,0.55)'; ctx.lineWidth = 0.8; ctx.setLineDash([1.8, 1.8]);
        ctx.beginPath(); ctx.moveTo(-4.4, headY - 2); ctx.quadraticCurveTo(0, headY - 5.6, 4.6, headY - 2.2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = v % 2 ? '#6e5a44' : '#5c6650';
        ctx.beginPath(); ctx.arc(-4.8, headY - 1.6, 1.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-5.4, headY - 1); ctx.lineTo(-3.9, headY - 0.8);
        ctx.lineTo(-4.4 + Math.sin(t * 3 + v) * 0.7, headY + 4.6); ctx.lineTo(-6 + Math.sin(t * 3 + v) * 0.7, headY + 4);
        ctx.closePath(); ctx.fill();
      }
      if (v === 1) { // 老账房白须
        ctx.fillStyle = '#d8d8d2';
        ctx.beginPath();
        ctx.moveTo(-1.8, headY + 2.4);
        ctx.quadraticCurveTo(1.8, headY + 8.6, 4.6, headY + 2.6);
        ctx.quadraticCurveTo(1.6, headY + 4.6, -1.8, headY + 2.4);
        ctx.closePath(); ctx.fill();
      }
      if (v === 3) { // 伤员额头绷带
        ctx.save(); ctx.rotate(-0.18);
        ctx.fillStyle = '#ece4d2'; ctx.fillRect(-4.6, headY - 4.4, 9.6, 2.6);
        ctx.fillStyle = 'rgba(180,60,50,0.6)'; ctx.fillRect(1.6, headY - 4.4, 2.4, 2.6);
        ctx.restore();
      }
      ctx.restore();
    }
    // 张西号由 drawZhang 单独绘制（专属模型：灰袍/绷带/短须/长刀，养伤→跟随→守夜）
    // 流民：第1天没有，守住第一夜后逐日被火光引来
    var pop = DL.campPopulation(state.day).d2;
    if (nb > 0.30) pop = 0;   // v9 入夜：非战斗人员躲进居民房
    // v27.1 站位拉开：围火环 44→80、环营走动 72/98→112/144，相位错开不叠压切身
    var jobs = [], shown = 0;
    for (var si = 0; si < 4 && shown < pop; si++, shown++) {
      var sa = si / 4 * Math.PI * 2 + 1.35;
      jobs.push({ x: cx + Math.cos(sa) * 80, y: cy + Math.sin(sa) * 72 + Math.sin(t * 1.6 + si) * 0.8,
        col: robeCols[si], seated: true, faceA: sa, v: si });
    }
    for (var wi = 0; wi < 4 && shown < pop; wi++, shown++) {
      var dir = wi % 2 ? -1 : 1;
      var wr = wi < 2 ? 112 : 144;
      var wa = t * 0.04 * dir * (wi < 2 ? 1.4 : 1) + wi * 1.85 + 0.6;
      jobs.push({ x: cx + Math.cos(wa) * wr, y: cy + Math.sin(wa) * wr * 0.94,
        col: robeCols[4 + wi], seated: false, faceA: wa + dir * Math.PI / 2, v: 4 + wi });
    }
    jobs.sort(function (a, b) { return (a.x + a.y) - (b.x + b.y); });
    for (var ji = 0; ji < jobs.length; ji++) {
      if (!_hutDrawn && jobs[ji].x + jobs[ji].y > hutX + hutY) drawHutOnce();
      person(jobs[ji].x, jobs[ji].y, jobs[ji].col, jobs[ji].seated, jobs[ji].faceA, jobs[ji].v);
    }
    drawHutOnce();
  },

  // 副手张西号专属模型（2D 不显示名字）：高髻散发短须、宽肩厚灰黑交领战袍、
  // 右肩后刀柄+绕肩背皮带（旧铜边缘光）、前臂绷带补丁；养伤贴原木坐/跟随走/守夜站
  drawZhang: function (ctx, state) {
    var z = state.zhang;
    if (!z) return;
    var t = state.time || 0;
    var seated = z.mode === 'rest';
    var guard = z.mode === 'guard';
    var moving = !!z.moving && !seated;
    var stepPh = Math.sin(t * 9);
    var bob = moving ? Math.abs(Math.cos(t * 9)) * -1.9
      : (seated ? Math.sin(t * 1.5) * 0.45 : Math.sin(t * 1.8) * 0.55);
    // 脚下暖色辨认圈（诡火色，与冷色荒原分开）+ 落地影
    ctx.strokeStyle = 'rgba(255,205,130,' + (0.4 + 0.18 * Math.sin(t * 3)) + ')';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(z.x, z.y + 13, 16, 5.6, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(z.x + 3, z.y + 13, 13, 4.6, 0, 0, Math.PI * 2); ctx.fill();
    // v27 张西号专属AI精灵（绷带缠头/伤员副手）：养伤坐火边略矮，跟随/守夜站立
    if (seated) { // 养伤原木垫在脚下
      ctx.fillStyle = '#4a3018';
      ctx.beginPath(); ctx.ellipse(z.x, z.y + 12, 17, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(232,240,248,0.5)';
      ctx.beginPath(); ctx.ellipse(z.x - 6, z.y + 9.5, 8, 2, -0.1, 0, Math.PI * 2); ctx.fill();
    }
    if (DL.Map._drawNpcSprite(ctx, 'zhang', z.x, z.y + 14, seated ? 68 : 76,
        (z.faceX || 1) < 0 ? -1 : 1, t, 7, z, moving)) return;
    ctx.save(); ctx.translate(z.x, z.y + bob); DL.Iso.upright(ctx); ctx.rotate(DL.Paper.sway(t, 7, moving ? 0.008 : 0.018));
    var flip = (z.faceX || 1) < 0 ? -1 : 1;
    ctx.scale(flip * 1.3, 1.3);
    var hipY = seated ? 3.4 : 5.6;
    var shoulderY = seated ? -6.4 : (guard ? -7.6 : -8.8);   // 守夜微沉肩蓄势
    var headY = seated ? -12.4 : (guard ? -13.6 : -14.8);
    var lean = seated ? -0.06 : (guard ? 0.05 : (moving ? 0.07 : 0.01));
    ctx.rotate(lean);

    // ---- 背后刀柄（右肩后露出）先画，压在肩后只露柄+铜镡 ----
    var handleBob = moving ? Math.sin(t * 9 + 0.7) * 0.7 : Math.sin(t * 1.8) * 0.25;
    ctx.save(); ctx.translate(-7.6, shoulderY - 1.6 + handleBob); ctx.rotate(-0.62);
    ctx.fillStyle = '#2e2015'; ctx.fillRect(-1.5, -8.6, 3, 8.6);          // 柄身缠绳
    ctx.strokeStyle = 'rgba(196,164,110,0.8)'; ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (var hw = 0; hw < 4; hw++) { ctx.moveTo(-1.5, -7.8 + hw * 2); ctx.lineTo(1.5, -6.6 + hw * 2); }
    ctx.stroke();
    ctx.fillStyle = '#8a6a34'; ctx.fillRect(-2.7, -1.4, 5.4, 1.9);       // 旧铜镡
    ctx.fillStyle = 'rgba(255,226,170,0.95)'; ctx.fillRect(-2.7, -1.4, 5.4, 0.65); // 铜边缘光
    ctx.fillStyle = '#6e5226'; ctx.beginPath(); ctx.arc(0, -9.3, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,226,170,0.9)'; ctx.fillRect(-1.6, -10.6, 2.6, 0.7);
    ctx.restore();

    // ---- 养伤原木：横木贴背臀后，截面年轮+树皮纹，雪压木背 ----
    if (seated) {
      ctx.fillStyle = '#4a3018';
      ctx.beginPath(); ctx.ellipse(-1, 9.4, 14.5, 4.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(24,16,9,0.85)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-13, 7.6); ctx.quadraticCurveTo(0, 6.2, 12, 7.4);
      ctx.moveTo(-13.6, 10.6); ctx.quadraticCurveTo(0, 12, 12.6, 10.4);
      ctx.stroke();
      ctx.fillStyle = '#c9a876';
      ctx.beginPath(); ctx.ellipse(13.2, 9.4, 2.9, 4.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(90,64,36,0.9)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.ellipse(13.2, 9.4, 1.8, 2.8, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(13.2, 9.4, 0.8, 1.4, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(232,240,248,0.65)';
      ctx.beginPath(); ctx.ellipse(-6, 5.6, 7.5, 2, -0.12, 0, Math.PI * 2); ctx.fill();
    }

    // ---- 腿与靴 ----
    if (seated) {
      // 贴原木坐：臀压木面、双膝屈起、双脚平踏地面为支点
      ctx.strokeStyle = '#2c2c30'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-3.4, hipY); ctx.lineTo(-7.6, 7.4); ctx.lineTo(-7.2, 12.2);
      ctx.moveTo(3.6, hipY); ctx.lineTo(8, 7.2); ctx.lineTo(8.4, 12.2);
      ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = '#1a120a';
      ctx.beginPath(); ctx.ellipse(-6.2, 13.1, 3.8, 1.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(9.6, 13.1, 3.8, 1.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(226,236,246,0.55)';   // 脚掌前雪踩实
      ctx.beginPath(); ctx.ellipse(-2.8, 13.8, 2.8, 1.05, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(12.8, 13.8, 2.8, 1.05, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      // 跟随走：脚掌下摆（蹬地脚跟抬起脚尖下压、落地脚平）；守夜：双脚分开钉地
      var sw1 = moving ? stepPh * 4.2 : (guard ? -4.6 : -1.4);
      var sw2 = moving ? -stepPh * 4.2 : (guard ? 5.2 : 1.8);
      var lift1 = moving ? Math.max(0, Math.cos(t * 9)) * 2.6 : 0;
      var lift2 = moving ? Math.max(0, -Math.cos(t * 9)) * 2.6 : 0;
      var kneeBend = guard ? 1.6 : 0.6;
      ctx.strokeStyle = '#2c2c30'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.8, hipY); ctx.lineTo(-3.6 + sw1 * 0.55, 9.4 + kneeBend * 0.4); ctx.lineTo(-3.4 + sw1, 12.8 - lift1);
      ctx.moveTo(3, hipY); ctx.lineTo(3.8 + sw2 * 0.55, 9.4 + kneeBend * 0.4); ctx.lineTo(3.6 + sw2, 12.8 - lift2);
      ctx.stroke(); ctx.lineCap = 'butt';
      // 靴：脚掌角度随步态下摆/上翘，靴底厚边可见
      function boot(bx, by, pitch) {
        ctx.save(); ctx.translate(bx, by); ctx.rotate(pitch);
        ctx.fillStyle = '#1a120a';
        ctx.beginPath();
        ctx.moveTo(-2.6, -1.4); ctx.lineTo(2.2, -1.4); ctx.quadraticCurveTo(4.6, -0.6, 4.4, 0.9);
        ctx.lineTo(-2.8, 1.1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#3a2a18'; ctx.fillRect(-2.9, 0.9, 7.4, 1.15);   // 厚靴底
        ctx.strokeStyle = 'rgba(200,180,140,0.7)'; ctx.lineWidth = 1;   // 绑腿绳
        ctx.beginPath(); ctx.moveTo(-2.4, -3.4); ctx.lineTo(1.8, -2.2); ctx.stroke();
        ctx.restore();
      }
      boot(-3.4 + sw1, 13.2 - lift1, moving ? Math.cos(t * 9) * 0.42 : 0);
      boot(3.6 + sw2, 13.2 - lift2, moving ? -Math.cos(t * 9) * 0.42 : 0);
    }

    // ---- 刀鞘：腰侧悬挂，走路随步摆动（与同侧腿反相），守夜手压鞘口 ----
    var scabSwing = moving ? Math.sin(t * 9 - 0.9) * 0.34 : (guard ? 0.1 : 0.04);
    ctx.save(); ctx.translate(-6.4, hipY - 1.4); ctx.rotate(0.42 + scabSwing);
    ctx.fillStyle = '#33241a';
    ctx.beginPath();
    ctx.moveTo(-1.7, 0); ctx.lineTo(1.7, 0); ctx.lineTo(1.25, 11.6);
    ctx.quadraticCurveTo(0, 13, -1.25, 11.6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(150,110,70,0.55)'; ctx.lineWidth = 0.8;   // 皮鞘磨损纹（哑光）
    ctx.beginPath(); ctx.moveTo(-0.7, 2.4); ctx.lineTo(-0.4, 10.4); ctx.stroke();
    ctx.fillStyle = '#8a6a34'; ctx.fillRect(-1.85, -0.4, 3.7, 1.7);   // 铜鞘口
    ctx.fillStyle = 'rgba(255,226,170,0.95)'; ctx.fillRect(-1.85, -0.4, 3.7, 0.6);
    ctx.fillStyle = '#6e5226'; ctx.fillRect(-1.35, 10.8, 2.7, 1.5);   // 铜鞘尾
    ctx.restore();

    // ---- 宽肩厚战袍：灰黑衣层（外袍/内衬/下摆），肩宽于腰 ----
    var robeG = ctx.createLinearGradient(-9, shoulderY, 9, 10);
    robeG.addColorStop(0, '#626a74'); robeG.addColorStop(0.45, '#454b54'); robeG.addColorStop(1, '#262b32');
    ctx.fillStyle = robeG;
    ctx.beginPath();
    ctx.moveTo(-8.6, shoulderY + 1.2);
    ctx.quadraticCurveTo(0, shoulderY - 2.2, 8.6, shoulderY + 1.2);   // 宽肩线
    ctx.quadraticCurveTo(8.2, hipY + 1, 8.8, 9.6);
    ctx.lineTo(5.4, 8.4); ctx.lineTo(2.6, 10); ctx.lineTo(-0.4, 8.6);
    ctx.lineTo(-3.6, 10.2); ctx.lineTo(-6, 8.4); ctx.lineTo(-8.8, 9.8);  // 毛边下摆
    ctx.quadraticCurveTo(-8.2, hipY + 1, -8.6, shoulderY + 1.2);
    ctx.closePath(); ctx.fill();
    DL.Paper.ink(ctx, 2.6); ctx.stroke();
    DL.Paper.hatch(ctx, 2, shoulderY + 8, 6, 10, 4, 'rgba(23,17,11,0.45)', 1.8);
    // 衣层：内衬交领（双层领口）+ 袍面竖纹 + 肩头雪
    ctx.strokeStyle = 'rgba(235,225,200,0.85)'; ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-4.2, shoulderY + 0.4); ctx.lineTo(1, shoulderY + 6.2);
    ctx.moveTo(4.4, shoulderY + 0.4); ctx.lineTo(1, shoulderY + 6.2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,178,150,0.55)'; ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-5.6, shoulderY + 0.8); ctx.lineTo(0.6, shoulderY + 7.4);
    ctx.moveTo(5.8, shoulderY + 0.8); ctx.lineTo(0.6, shoulderY + 7.4);
    ctx.stroke();
    ctx.fillStyle = '#394048';   // 交领下露出的深色内衣三角
    ctx.beginPath();
    ctx.moveTo(-3.4, shoulderY + 1.2); ctx.lineTo(3.6, shoulderY + 1.2); ctx.lineTo(1, shoulderY + 5.6);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(16,20,26,0.55)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-5.4, shoulderY + 4); ctx.quadraticCurveTo(-6.4, hipY + 2, -6.2, 8.8);
    ctx.moveTo(5.8, shoulderY + 4); ctx.quadraticCurveTo(6.6, hipY + 2, 6.4, 8.8);
    ctx.moveTo(0.4, shoulderY + 7.6); ctx.lineTo(-0.2, 9);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,160,0.4)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';  // 诡火暖边（朝火侧）
    ctx.beginPath(); ctx.moveTo(7.8, shoulderY + 2.4); ctx.quadraticCurveTo(8.4, hipY + 2, 8.2, 8.6); ctx.stroke();
    ctx.lineCap = 'butt';
    // 袍面补丁（针脚）
    ctx.fillStyle = 'rgba(122,106,82,0.85)'; ctx.fillRect(3.4, hipY + 2.2, 3.6, 3);
    ctx.strokeStyle = 'rgba(235,222,190,0.8)'; ctx.lineWidth = 0.75; ctx.setLineDash([1.5, 1.5]);
    ctx.strokeRect(3.4, hipY + 2.2, 3.6, 3); ctx.setLineDash([]);
    // 肩甲旧铁（冷反光弧）+ 肩头积雪
    [-7.8, 7.8].forEach(function (px3) {
      ctx.fillStyle = '#3c4149';
      ctx.beginPath(); ctx.ellipse(px3, shoulderY + 1.4, 4.4, 3.1, px3 < 0 ? -0.5 : 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(220,234,246,0.75)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(px3, shoulderY + 0.6, 3.9, 2.3, px3 < 0 ? -0.5 : 0.5, Math.PI * 1.05, Math.PI * 1.72); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = 'rgba(232,240,248,0.7)';
      ctx.beginPath(); ctx.ellipse(px3 - 0.8, shoulderY - 0.9, 3, 1.25, -0.3, 0, Math.PI * 2); ctx.fill();
    });
    // ---- 绕肩背皮带：右肩斜跨到左腰（哑光皮面+针脚），旧铜扣/铆钉暖边缘光 ----
    ctx.fillStyle = '#4e3520';
    ctx.beginPath();
    ctx.moveTo(-8.2, shoulderY + 0.6); ctx.lineTo(7.6, hipY + 0.6);
    ctx.lineTo(5.2, hipY + 3.4); ctx.lineTo(-6.4, shoulderY + 3.6);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(232,214,178,0.75)'; ctx.lineWidth = 0.85; ctx.setLineDash([2.2, 2]);
    ctx.beginPath();
    ctx.moveTo(-7.6, shoulderY + 1.7); ctx.lineTo(6.8, hipY + 1.2);
    ctx.moveTo(-6.2, shoulderY + 3.3); ctx.lineTo(5.4, hipY + 3);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#8a6a34'; ctx.fillRect(-1.9, (shoulderY + hipY) / 2 + 0.4, 4.4, 3.2);  // 铜带扣
    ctx.fillStyle = 'rgba(255,226,170,0.95)'; ctx.fillRect(-1.9, (shoulderY + hipY) / 2 + 0.4, 4.4, 0.85);
    ctx.fillStyle = '#2e2114'; ctx.fillRect(-0.7, (shoulderY + hipY) / 2 + 1.5, 2, 1.2);
    // 绷带斜挎（伤员标志，压在皮带下层只露胸前一段，避免与皮带混成一条）
    ctx.save(); ctx.rotate(-0.5);
    ctx.fillStyle = 'rgba(236,228,210,0.92)'; ctx.fillRect(-8.6, shoulderY + 6.4, 9.5, 3.6);
    ctx.fillStyle = 'rgba(180,60,50,0.5)'; ctx.fillRect(-3.4, shoulderY + 6.4, 2.6, 3.6);
    ctx.restore();
    // 腰带 + 铜扣
    ctx.fillStyle = '#2a2118'; ctx.fillRect(-6.6, hipY - 0.6, 13.2, 2.4);
    ctx.fillStyle = '#8a6a34'; ctx.fillRect(-1.7, hipY - 0.2, 3.4, 1.6);
    ctx.fillStyle = 'rgba(255,226,170,0.9)'; ctx.fillRect(-1.7, hipY - 0.2, 3.4, 0.55);

    // ---- 双臂：养伤手落膝侧 / 跟随摆臂 / 守夜一手压鞘一手抬起戒备 ----
    var armSw2 = moving ? stepPh * 2.8 : Math.sin(t * 1.8) * 0.6;
    var lh, rh;
    if (seated) { lh = [-8.6, 8.2]; rh = [9, 8]; }                        // 双手搭膝外侧
    else if (guard) { lh = [-7.4, hipY - 0.6]; rh = [9.6, shoulderY + 5.4 + Math.sin(t * 2.2) * 0.5]; }
    else { lh = [-9.4, 2.2 + armSw2]; rh = [9.4, 2.2 - armSw2]; }
    function arm(sx, sy, hx, hy, bandaged) {
      var ex = (sx + hx) / 2 + (hx < 0 ? -1.6 : 1.6), ey = (sy + hy) / 2 + 1.4;
      ctx.strokeStyle = '#454b54'; ctx.lineWidth = 4.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex, ey, hx, hy); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,214,160,0.35)'; ctx.lineWidth = 1.2;   // 袖口暖边
      ctx.beginPath(); ctx.moveTo(ex, ey - 1.6); ctx.quadraticCurveTo((ex + hx) / 2, (ey + hy) / 2 - 1.4, hx, hy - 1.2); ctx.stroke();
      ctx.lineCap = 'butt';
      if (bandaged) {
        // 前臂绷带：一圈圈缠到腕，带血渍+松脱布尾
        var bx = ex + (hx - ex) * 0.42, by = ey + (hy - ey) * 0.42;
        ctx.strokeStyle = '#ece4d2'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(hx * 0.96, hy - 0.4); ctx.stroke();
        ctx.strokeStyle = 'rgba(150,138,112,0.9)'; ctx.lineWidth = 1;
        ctx.beginPath();
        for (var bw = 1; bw <= 3; bw++) {
          var wx = bx + (hx - bx) * bw / 4, wy = by + (hy - by) * bw / 4;
          ctx.moveTo(wx - 1.9, wy - 1.4); ctx.lineTo(wx + 1.9, wy + 1.2);
        }
        ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = 'rgba(180,60,50,0.55)';
        ctx.beginPath(); ctx.ellipse((bx + hx) / 2, (by + hy) / 2, 1.7, 1.25, 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ece4d2'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(hx * 0.94, hy + 0.6);
        ctx.quadraticCurveTo(hx * 0.94 + 1.4, hy + 3, hx * 0.9 + Math.sin(t * 3.4) * 0.8, hy + 4.6);
        ctx.stroke(); ctx.lineCap = 'butt';
      }
      ctx.fillStyle = '#d9a878';
      ctx.beginPath(); ctx.arc(hx, hy, 2.25, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(120,80,50,0.8)'; ctx.lineWidth = 0.85; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx - 1.4, hy - 0.4); ctx.lineTo(hx + 1.4, hy - 0.4); ctx.stroke();
      ctx.lineCap = 'butt';
    }
    arm(-7.6, shoulderY + 2.6, lh[0], lh[1], false);
    arm(7.6, shoulderY + 2.6, rh[0], rh[1], true);      // 右前臂绷带（伤臂）
    if (guard) {
      // 守夜：右手虚握刀柄方向的戒备势 + 左手压鞘口；呼出白气、目光扫罩外
      ctx.strokeStyle = 'rgba(214,222,230,0.9)'; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(rh[0], rh[1]); ctx.lineTo(rh[0] + 5.6, rh[1] - 4.6); ctx.stroke();
      ctx.strokeStyle = '#43301e'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(rh[0] - 2, rh[1] + 1.7); ctx.lineTo(rh[0], rh[1]); ctx.stroke();
      ctx.lineCap = 'butt';
      var bp2 = (t * 0.5) % 1;
      ctx.fillStyle = 'rgba(235,242,248,' + (0.38 * (1 - bp2)) + ')';
      ctx.beginPath();
      ctx.ellipse(6.4 + bp2 * 6, headY + 2.6 - bp2 * 3, 2.2 + bp2 * 3, 1.5 + bp2 * 1.9, 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (seated) {
      // 养伤：长刀插地靠原木，刀柄在右手边（伸手可及）
      ctx.strokeStyle = '#b8c2cc'; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(12.6, 12.6); ctx.lineTo(14.6, -3.4); ctx.stroke();
      ctx.strokeStyle = 'rgba(240,248,255,0.9)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(13.4, 8); ctx.lineTo(14.9, -3); ctx.stroke();
      ctx.strokeStyle = '#43301e'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(14.6, -3.4); ctx.lineTo(15.6, -7.6); ctx.stroke();
      ctx.fillStyle = '#8a6a34'; ctx.fillRect(13.4, -4.4, 3.4, 1.5);
      ctx.lineCap = 'butt';
    }

    // ---- 头：高髻 + 太阳穴散发 + 短须 + 浓眉 ----
    var scan = guard ? Math.sin(t * 0.9) * 0.9 : 0;      // 守夜左右扫视
    ctx.save(); ctx.translate(scan, 0);
    ctx.fillStyle = '#d9a878';
    ctx.beginPath(); ctx.ellipse(0.4, headY, 5, 5.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(190,110,80,0.38)';
    ctx.beginPath(); ctx.ellipse(3.2, headY + 1.9, 1.6, 1.05, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#241c14';
    // 发盖 + 高髻（束发带铜环）
    ctx.beginPath(); ctx.ellipse(-0.2, headY - 2.5, 5.1, 4, 0, Math.PI * 0.92, Math.PI * 2.04); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-0.5, headY - 7.6, 2.35, 2.7, 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8a6a34'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(-0.5, headY - 5.7, 2.15, 1.05, 0.1, 0.15, Math.PI - 0.15); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,226,170,0.9)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.ellipse(-0.5, headY - 5.9, 2.15, 1.05, 0.1, Math.PI * 1.1, Math.PI * 1.55); ctx.stroke();
    ctx.strokeStyle = '#241c14'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    ctx.beginPath();   // 髻尾散发
    ctx.moveTo(-1.8, headY - 9.6); ctx.quadraticCurveTo(-4.6, headY - 8.6, -5.6, headY - 5.8);
    ctx.moveTo(0.8, headY - 10); ctx.quadraticCurveTo(2.8, headY - 9.2, 3.4, headY - 7);
    ctx.stroke();
    ctx.lineWidth = 1.25;
    ctx.beginPath();   // 太阳穴散发（两侧鬓角碎发，风里轻飘）
    var strand = Math.sin(t * 3.1) * 0.7;
    ctx.moveTo(4.3, headY - 3.2); ctx.quadraticCurveTo(5.7, headY - 0.6, 5.1 + strand, headY + 2.6);
    ctx.moveTo(3.7, headY - 3.8); ctx.quadraticCurveTo(5, headY - 1.4, 4.5 + strand, headY + 1.6);
    ctx.moveTo(-4.5, headY - 3); ctx.quadraticCurveTo(-5.8, headY - 0.4, -5.2 + strand, headY + 2.8);
    ctx.stroke(); ctx.lineCap = 'butt';
    // 短须（下颌一圈，不遮嘴）+ 须上霜
    ctx.fillStyle = '#241c14';
    ctx.beginPath();
    ctx.moveTo(-3.9, headY + 1.8);
    ctx.quadraticCurveTo(-3.4, headY + 6.4, 0.6, headY + 6.9);
    ctx.quadraticCurveTo(4.4, headY + 6.4, 4.7, headY + 1.6);
    ctx.quadraticCurveTo(2.6, headY + 4.3, 0.4, headY + 4.4);
    ctx.quadraticCurveTo(-2.2, headY + 4.3, -3.9, headY + 1.8);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(226,236,246,0.65)'; ctx.lineWidth = 0.95; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2.4, headY + 5.6); ctx.lineTo(-1.4, headY + 6.4);
    ctx.moveTo(1.6, headY + 6); ctx.lineTo(2.6, headY + 6.5);
    ctx.stroke(); ctx.lineCap = 'butt';
    // 眼/浓眉/鼻/嘴（忠厚脸，守夜眼神更利）
    ctx.fillStyle = '#241a12';
    ctx.beginPath(); ctx.ellipse(3.1, headY - 0.1, 0.9, guard ? 0.95 : 1.2, 0, 0, Math.PI * 2); ctx.fill();
    if (guard) {
      ctx.fillStyle = 'rgba(255,214,160,0.95)';
      ctx.beginPath(); ctx.arc(3.45, headY - 0.45, 0.34, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#241c14'; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(1.1, headY - 2.1); ctx.lineTo(4.8, headY - (guard ? 1.5 : 1.85));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120,70,50,0.85)'; ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(4.9, headY + 0.7); ctx.quadraticCurveTo(5.5, headY + 2, 4.7, headY + 2.7);
    ctx.moveTo(2.4, headY + 3.9); ctx.quadraticCurveTo(3.4, headY + 4.25, 4.4, headY + 3.85);
    ctx.stroke(); ctx.lineCap = 'butt';
    ctx.restore();
    ctx.restore();
  },


  // 伪人访客：蹲在火边，破绽藏在细节里（影子/眼睛/白气/话术）
  drawVisitor: function (ctx, state) {
    var v = state.visitor;
    if (!v || state.phase !== 'day') return;
    var C = DL.CONFIG, t = state.time;
    ctx.save(); DL.Iso.anchor(ctx, v.x, v.y);
    var dx = v.x - C.CORE_X, dy = v.y - C.CORE_Y;
    var d = Math.hypot(dx, dy) || 1;
    var ux = dx / d, uy = dy / d;
    // 影子：真人背火拉长；伪人影子朝火（破绽）
    var shDir = v.isImpostor && v.flaw.id === 'shadow' ? -1 : 1;
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(v.x + ux * 16 * shDir, v.y + 8 + uy * 8 * shDir, 17, 5.5,
      Math.atan2(uy * shDir, ux * shDir), 0, Math.PI * 2);
    ctx.fill();
    // 头顶问号标记（可点击盘问）
    var bob = Math.sin(t * 3.2) * 2.4;
    ctx.fillStyle = 'rgba(10,14,22,0.78)';
    ctx.beginPath(); ctx.arc(v.x, v.y - 40 + bob, 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,213,138,0.85)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = '#ffd58a';
    ctx.font = '700 13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('?', v.x, v.y - 35.5 + bob);
    ctx.font = '600 10.5px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillText('访客·' + v.name, v.x + 1, v.y + 27);
    ctx.fillStyle = '#e8dcc0';
    ctx.fillText('访客·' + v.name, v.x, v.y + 26);
    // 身体：蹲坐流民（灰袍、包袱）
    ctx.save(); ctx.translate(v.x, v.y); ctx.rotate(DL.Paper.sway(t, v.seed || 3, 0.02));
    var robeG = ctx.createLinearGradient(0, -16, 0, 12);
    robeG.addColorStop(0, '#6a6258'); robeG.addColorStop(0.55, '#4e4840'); robeG.addColorStop(1, '#332e28');
    ctx.fillStyle = robeG;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.quadraticCurveTo(10, -8, 11, 8);
    ctx.quadraticCurveTo(0, 13, -11, 8);
    ctx.quadraticCurveTo(-10, -8, 0, -13);
    ctx.fill(); DL.Paper.ink(ctx, 2.8); ctx.stroke();
    ctx.strokeStyle = 'rgba(30,26,20,0.7)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-4, -8); ctx.lineTo(-6, 8); ctx.moveTo(4.5, -8); ctx.lineTo(6.5, 8); ctx.stroke();
    ctx.fillStyle = '#7a6a52';
    ctx.beginPath(); ctx.ellipse(13, 7, 6, 5, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4a3c28'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(9, 3); ctx.lineTo(17, 11); ctx.stroke();
    // 头（低头，脸半藏）
    ctx.fillStyle = '#c9a076';
    ctx.beginPath(); ctx.arc(0, -17, 6.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a2118';
    ctx.beginPath(); ctx.arc(0, -19.5, 5.8, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -24, 2.6, 0, Math.PI * 2); ctx.fill();
    // 眼睛：伪人红反光 / 真人正常
    var eyeCol = v.isImpostor && v.flaw.id === 'eyes' ? '#ff4a38' : '#241a12';
    ctx.fillStyle = eyeCol;
    ctx.beginPath(); ctx.arc(-2.4, -16, 1.05, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(2.4, -16, 1.05, 0, Math.PI * 2); ctx.fill();
    if (v.isImpostor && v.flaw.id === 'eyes') {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,60,40,0.35)';
      ctx.beginPath(); ctx.arc(0, -16, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    // 白气：真人有，伪人（breath 破绽）没有
    if (!(v.isImpostor && v.flaw.id === 'breath')) {
      var bp = (t * 0.55 + v.seed) % 1;
      ctx.fillStyle = 'rgba(235,242,248,' + (0.4 * (1 - bp)) + ')';
      ctx.beginPath();
      ctx.ellipse(v.x + 5 + bp * 7, v.y - 15 - bp * 6, 2.4 + bp * 3.4, 1.7 + bp * 2.2, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    // 重复话气泡（repeat 破绽时偶尔冒同一句）
    if (v.isImpostor && v.flaw.id === 'repeat' && Math.sin(t * 0.7 + v.seed) > 0.55) {
      var bubbleText = '让我睡一夜吧…让我睡一夜吧…';
      ctx.font = '10.5px "PingFang SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center';
      var bubbleRx = Math.ceil(ctx.measureText(bubbleText).width / 2) + 10;
      var bubbleCx = v.x + 16 + bubbleRx;   // 左缘避开头顶问号标记
      ctx.fillStyle = 'rgba(10,14,22,0.82)';
      ctx.beginPath(); ctx.ellipse(bubbleCx, v.y - 34, bubbleRx, 12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,213,138,0.5)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#e8dcc0';
      ctx.fillText(bubbleText, bubbleCx, v.y - 30.5);
    }
    ctx.restore();
  },

  // 资源点绘制：世界物件 + 采集进度环
  // v7 绘制荒原探索点：AI 补给营地 sprite + 类型图标 + 未探索脉冲光环
  // v13 探索点各画各的：遗迹残柱/废站冷盆/宝箱铁箍/外寨黑旗/流民帐/诡巢/商队车，不再共用补给营地贴图

  _worldImg:{},
  drawWorldSprite:function(ctx,key,x,y,w,flip){
    // v30 新精灵（问道台/铸兵坊/天道炮/主城）走 V30Sprites
    if (DL.V30Sprites && DL.V30Sprites[key]) {
      if (DL.V30) DL.V30.loadSprites();
      var vimg = DL.V30 && DL.V30._imgs[key];
      if (!vimg || !vimg.complete || !vimg.naturalWidth) return false;
      var vh = w * vimg.naturalHeight / vimg.naturalWidth;
      ctx.save(); ctx.translate(x,y); if (flip) ctx.scale(-1,1);
      ctx.drawImage(vimg,-w/2,-vh+14,w,vh); ctx.restore(); return true;
    }
    var src=DL.WorldSprites&&DL.WorldSprites[key]; if(!src||!ctx.drawImage) return false;
    var img=this._worldImg[key];
    if(!img){ img=new Image(); img.src=src; this._worldImg[key]=img; }
    if(!img.naturalWidth) return false;
    var h=w*img.naturalHeight/img.naturalWidth;
    ctx.save(); ctx.translate(x,y); if(flip) ctx.scale(-1,1); // v29.1 镜像变体防重复
    ctx.drawImage(img,-w/2,-h+14,w,h); ctx.restore(); return true;
  },
  hovered:function(state,x,y,r){
    var hw=state&&state.hoverWorld; return !!(hw&&Math.hypot(hw.x-x,hw.y-y)<(r||58));
  },
  drawSites: function (ctx, state) {
    if (!state.sites) return;
    var C = DL.CONFIG, t = state.time || 0;
    for (var i = 0; i < state.sites.length; i++) {
      var s = state.sites[i], cfg = C.SITES[s.type];
      ctx.save(); ctx.translate(s.x, s.y); DL.Iso.upright(ctx); ctx.rotate(DL.Paper.sway(t, s.x * 0.01, 0.008)); ctx.scale(1.35, 1.35);
      if (s.done) ctx.globalAlpha = 0.38; // 已探索留灰迹，不凭空消失
      DL.Paper.contact(ctx, 0, 12, 32, 0.42);
      if (!s.done) { // 脚下光环（探索点专属，装饰物没有）
        var pulse = 0.55 + 0.45 * Math.sin(t * 2 + s.pulse);
        ctx.strokeStyle = cfg.color; ctx.globalAlpha = 0.20 + pulse * 0.28; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, 10, 34 + pulse * 6, 13 + pulse * 3, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (s.type === 'ruin' && this.drawWorldSprite(ctx,'ruin',0,0,118)) {
      } else if (s.type === 'ruin') { // 残柱+断梁+碎砖
        ctx.fillStyle = '#8a7d68'; ctx.fillRect(-24, -34, 9, 44); ctx.fillRect(14, -24, 9, 34); DL.Paper.ink(ctx,2.8); ctx.strokeRect(-24,-34,9,44); ctx.strokeRect(14,-24,9,34); DL.Paper.hatch(ctx,-22,-6,6,14,3,'rgba(23,17,11,0.5)',1.8);
        ctx.fillStyle = '#7d7466'; ctx.fillRect(-27, -39, 15, 6); ctx.fillRect(11, -29, 15, 6);
        ctx.save(); ctx.translate(-2, -30); ctx.rotate(0.5); ctx.fillRect(-16, -3, 32, 6); ctx.restore();
        ctx.fillStyle = '#575046';
        [[-16,8],[2,10],[18,7],[-4,4]].forEach(function(b){ctx.fillRect(b[0],b[1],9,5);});
      } else if (s.type === 'abandoned' && this.drawWorldSprite(ctx,'hutruin',0,6,132)) {
      } else if (s.type === 'abandoned') { // 残墙+冷火盆+破旗
        ctx.fillStyle = '#7d7060'; ctx.fillRect(-30, -18, 34, 26); ctx.fillRect(10, -10, 20, 18); DL.Paper.ink(ctx,2.8); ctx.strokeRect(-30,-18,34,26); ctx.strokeRect(10,-10,20,18);
        ctx.strokeStyle = 'rgba(20,16,12,0.7)'; ctx.lineWidth = 1;
        for (var rb=0;rb<3;rb++){ctx.beginPath();ctx.moveTo(-30,-10+rb*8);ctx.lineTo(4,-10+rb*8);ctx.stroke();}
        ctx.fillStyle = '#39424a'; ctx.beginPath(); ctx.ellipse(16, 2, 11, 4.5, 0, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = 'rgba(150,160,168,0.6)'; ctx.beginPath(); ctx.ellipse(16, 1, 7, 2.6, 0, 0, Math.PI*2); ctx.fill();
        ctx.strokeStyle = '#3a2e22'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(-22, 8); ctx.lineTo(-22, -38); ctx.stroke();
        ctx.fillStyle = 'rgba(122,40,34,0.85)';
        ctx.beginPath(); ctx.moveTo(-22,-38); ctx.lineTo(-6,-33); ctx.lineTo(-22,-27); ctx.closePath(); ctx.fill();
      } else if (s.type === 'chest' && this.drawWorldSprite(ctx,'chest',0,0,112)) {
      } else if (s.type === 'chest') { // 铁箍宝箱+金光
        ctx.save(); ctx.globalCompositeOperation='lighter';
        var cg=ctx.createRadialGradient(0,-6,0,0,-6,40);
        cg.addColorStop(0,'rgba(255,208,88,0.35)'); cg.addColorStop(1,'rgba(255,208,88,0)');
        ctx.fillStyle=cg; ctx.fillRect(-40,-46,80,80); ctx.restore();
        ctx.fillStyle = '#7a5230'; ctx.fillRect(-18, -12, 36, 22); DL.Paper.ink(ctx,3); ctx.strokeRect(-18,-12,36,22);
        ctx.fillStyle = '#6e4c2a'; ctx.beginPath(); ctx.ellipse(0, -12, 18, 8, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#333943'; ctx.fillRect(-13,-19,4,29); ctx.fillRect(9,-19,4,29); ctx.fillRect(-18,-13,36,3.4);
        ctx.fillStyle = '#e8b45a'; ctx.fillRect(-3.4,-14,6.8,9);
        ctx.fillStyle = '#7a5a20'; ctx.beginPath(); ctx.arc(0,-9.5,1.8,0,Math.PI*2); ctx.fill();
      } else if (s.type === 'faction' && this.drawWorldSprite(ctx,'b_wall',0,8,138)) {
        ctx.strokeStyle = '#2e2118'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0,8); ctx.lineTo(0,-62); ctx.stroke();
        ctx.fillStyle = '#1c1f26';
        ctx.beginPath(); ctx.moveTo(0,-62); ctx.lineTo(26,-56+Math.sin(t*4)*2); ctx.lineTo(0,-48); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#e85a4e'; ctx.font='bold 12px serif'; ctx.textAlign='center'; ctx.fillText('王',11,-52);
        if (!s.done && s.wallHp != null) {
          ctx.fillStyle='rgba(0,0,0,0.65)'; ctx.fillRect(-26,-76,52,6);
          ctx.fillStyle='#e85a4e'; ctx.fillRect(-25,-75,50*Math.max(0,s.wallHp/400),4);
        }
      } else if (s.type === 'faction') { // 外寨：木栅+黑旗+哨塔，墙血条
        ctx.fillStyle = '#4a3826';
        for (var fp=-4;fp<=4;fp++){ ctx.beginPath(); ctx.moveTo(fp*7-3,10); ctx.lineTo(fp*7,-16-Math.abs(fp)); ctx.lineTo(fp*7+3,10); ctx.closePath(); ctx.fill(); }
        ctx.fillStyle = '#5d4630'; ctx.fillRect(-30,-4,60,5);
        ctx.strokeStyle = '#2e2118'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0,8); ctx.lineTo(0,-46); ctx.stroke();
        ctx.fillStyle = '#1c1f26';
        ctx.beginPath(); ctx.moveTo(0,-46); ctx.lineTo(24,-40+Math.sin(t*4)*2); ctx.lineTo(0,-33); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#e85a4e'; ctx.font='bold 11px serif'; ctx.textAlign='center'; ctx.fillText('王',10,-37);
        if (!s.done && s.wallHp != null) {
          ctx.fillStyle='rgba(0,0,0,0.65)'; ctx.fillRect(-26,-58,52,6);
          ctx.fillStyle='#e85a4e'; ctx.fillRect(-25,-57,50*Math.max(0,s.wallHp/400),4);
        }
      } else if (s.type === 'refugees' && this.drawWorldSprite(ctx,'hutlit',0,6,118)) {
      } else if (s.type === 'refugees') {
        ctx.fillStyle = '#7a6a4e'; ctx.beginPath(); ctx.moveTo(-24,10); ctx.lineTo(0,-22); ctx.lineTo(24,10); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#5d5040'; ctx.beginPath(); ctx.moveTo(-7,10); ctx.lineTo(0,-8); ctx.lineTo(7,10); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,157,59,0.9)'; ctx.beginPath(); ctx.arc(18,4,3.4,0,Math.PI*2); ctx.fill();
      } else if (s.type === 'lair' && this.drawWorldSprite(ctx,'lair',0,0,124)) {
      } else if (s.type === 'lair') {
        ctx.fillStyle = '#2c222e'; ctx.beginPath(); ctx.ellipse(0,2,26,15,0,0,Math.PI*2); ctx.fill();
        ctx.fillStyle = '#17121c'; ctx.beginPath(); ctx.ellipse(0,0,14,8.5,0,0,Math.PI*2); ctx.fill();
        ctx.fillStyle = 'rgba(255,60,50,0.9)';
        ctx.beginPath(); ctx.arc(-4,-2,1.8,0,Math.PI*2); ctx.arc(4,-2,1.8,0,Math.PI*2); ctx.fill();
        ctx.strokeStyle='rgba(90,60,90,0.8)'; ctx.lineWidth=2;
        for(var tn=0;tn<5;tn++){ctx.beginPath();ctx.moveTo(-20+tn*10,10);ctx.quadraticCurveTo(-16+tn*10,-4,-12+tn*10,-12);ctx.stroke();}
      } else if (this.drawWorldSprite(ctx,'caravan',0,0,150)) {
      } else { // caravan 木车+货包
        ctx.fillStyle = '#6b4a2f'; ctx.fillRect(-22,-10,42,16);
        ctx.fillStyle = '#8a6238'; ctx.beginPath(); ctx.ellipse(-6,-14,13,8,0,Math.PI,0); ctx.fill();
        ctx.fillStyle = '#a89468'; ctx.beginPath(); ctx.ellipse(11,-13,8,6,0.3,0,Math.PI*2); ctx.fill();
        ctx.strokeStyle = '#3d2c1a'; ctx.lineWidth=2.6;
        [-14,12].forEach(function(wx){ctx.beginPath();ctx.arc(wx,9,6.5,0,Math.PI*2);ctx.stroke();
          ctx.beginPath();ctx.moveTo(wx-6,9);ctx.lineTo(wx+6,9);ctx.moveTo(wx,3);ctx.lineTo(wx,15);ctx.stroke();});
      }
      // 探索进度条（搜刮/攻寨进行中）
      if (state.exploring && state.exploring.site === s) {
        var pr = Math.min(1, state.exploring.t / state.exploring.dur);
        ctx.fillStyle='rgba(0,0,0,0.7)'; ctx.fillRect(-26,-66,52,7);
        ctx.fillStyle=cfg.color; ctx.fillRect(-25,-65,50*pr,5);
      }
      // 名称牌：宝箱只显图，悬停/探索中才显名字（上浮动画）
      var _hovSite=this.hovered(state,s.x,s.y,70)||(state.exploring&&state.exploring.site===s);
      if(!_hovSite){ctx.restore();continue;}
      ctx.globalAlpha = s.done ? 0.55 : 1;
      var label = cfg.name;
      ctx.font = '700 12px "PingFang SC","Microsoft YaHei",sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
      var tw = ctx.measureText ? ctx.measureText(label).width + 16 : 90;
      ctx.fillStyle = 'rgba(43,32,20,0.94)'; // 羊皮纸牌 ctx.fillRect(-tw/2, 18, tw, 18);
      ctx.strokeStyle = cfg.color; ctx.lineWidth = 1; ctx.strokeRect(-tw/2, 18, tw, 18);
      ctx.fillStyle = '#e7eef2'; ctx.fillText(label, 0, 27);
      ctx.restore();
    }
  },

  // v29 江北防线：连绵城墙沿北海海岸横贯（城墙段精灵拼接+角楼点缀），迷雾揭到哪修到哪
  drawNorthWall: function (ctx, state) {
    var coastY = function (x) { return 356 + Math.sin(x * 0.005) * 26 + Math.sin(x * 0.017) * 9; };
    ctx.save(); ctx.strokeStyle = 'rgba(18,14,10,0.42)'; ctx.lineWidth = 30; ctx.lineCap = 'round';
    ctx.beginPath(); // 墙基阴影带
    for (var sx3 = 620; sx3 <= 4240; sx3 += 120) {
      if (!this.isRevealed(state, sx3, coastY(sx3))) continue;
      if (sx3 === 620) ctx.moveTo(sx3, coastY(sx3) + 34); else ctx.lineTo(sx3, coastY(sx3) + 34);
    }
    ctx.stroke(); ctx.restore();
    for (var x = 640; x <= 4200; x += 400) { // v29.1 步距收紧+宽段重叠镜像，端面被下一段盖住无断口
      if (!this.isRevealed(state, x, coastY(x))) continue;
      ctx.save(); ctx.translate(x, coastY(x)); DL.Iso.upright(ctx);
      ctx.rotate(DL.Iso.angle(Math.atan2(coastY(x + 200) - coastY(x - 200), 400))); // 沿海岸坡度对齐
      if (!this.drawWorldSprite(ctx, 'wallseg', 0, 26, 548, ((x / 400) | 0) % 2 === 0)) {
        ctx.fillStyle = '#5d6a7a'; ctx.fillRect(-250, -46, 500, 72);
        ctx.fillStyle = '#75859a';
        for (var mI = 0; mI < 16; mI++) ctx.fillRect(-248 + mI * 31, -62, 17, 18);
      }
      ctx.restore();
    }
    for (var rx2 = 760; rx2 <= 4160; rx2 += 235) { // 墙基碎石
      if (!this.isRevealed(state, rx2, coastY(rx2))) continue;
      ctx.save(); ctx.translate(rx2, coastY(rx2) + 40); DL.Iso.upright(ctx);
      this.drawWorldSprite(ctx, 'stone', 0, 8, 54, rx2 % 470 < 235);
      ctx.restore();
    }
    [1180, 2260, 3340].forEach(function (tx) {
      if (!this.isRevealed(state, tx, coastY(tx))) return;
      ctx.save(); ctx.translate(tx, coastY(tx) + 6); DL.Iso.upright(ctx);
      this.drawWorldSprite(ctx, 'walltower', 0, 22, 148);
      ctx.restore();
    }, this);
  },
  drawLandmarks: function (ctx, state) {
    var C = DL.CONFIG, list = C.LANDMARKS || [];
    this.drawNorthWall(ctx, state);
    for (var i = 0; i < list.length; i++) {
      var lm = list[i];
      if (!this.isRevealed(state, lm.x, lm.y)) continue;
      ctx.save(); ctx.translate(lm.x, lm.y); DL.Iso.upright(ctx);
      ctx.fillStyle='rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(0,16,52,15,0,0,6.29); ctx.fill();
      // 江北防线本体=连绵城墙（drawNorthWall），此处只留悬停名牌
      ctx.fillStyle='#4a3f30'; ctx.strokeStyle='#17110b'; ctx.lineWidth=3.4;
      if(lm.id==='capital' && this.drawWorldSprite(ctx,'capital',0,18,210)){ }
      else if(lm.id!=='northwall'){ctx.beginPath(); ctx.moveTo(-34,14); ctx.lineTo(-22,-26); ctx.lineTo(0,-44); ctx.lineTo(22,-26); ctx.lineTo(34,14); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle='#f0c973'; ctx.font='bold 20px serif'; ctx.textAlign='center'; ctx.fillText(lm.icon,0,-6);}
      if(!this.hovered(state,lm.x,lm.y,lm.id==='northwall'?260:150)){ctx.restore();continue;} ctx.font='bold 13px serif'; var tw=ctx.measureText(lm.name).width+18;
      ctx.fillStyle='rgba(43,32,20,0.92)'; ctx.fillRect(-tw/2,20,tw,20);
      ctx.strokeStyle='rgba(214,174,92,0.55)'; ctx.strokeRect(-tw/2,20,tw,20);
      ctx.fillStyle='#e7eef2'; ctx.fillText(lm.name,0,34);
      ctx.restore();
    }
  },
  drawStations: function (ctx, state) {
    var C = DL.CONFIG, t = state.time || 0, list = C.STATIONS || [];
    var lit = state.stations || {};
    for (var i = 0; i < list.length; i++) {
      var st = list[i];
      if (!st.home && !this.isRevealed(state, st.x, st.y)) continue; // 迷雾里不露
      if (st.home) continue; // 71号站诡火本体即标识，不画火盆/名称牌
      var isLit = !!lit[st.id];
      ctx.save();
      ctx.translate(st.x, st.y); DL.Iso.upright(ctx);
      ctx.scale(1.25, 1.25);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(3, 14, 34, 11, 0, 0, Math.PI * 2); ctx.fill();
      if (isLit) {
        // 已点燃：暖光 + 小护罩圈
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        var fl = 0.16 + 0.05 * Math.sin(t * 3 + i);
        var grd = ctx.createRadialGradient(0, -6, 4, 0, -6, 58);
        grd.addColorStop(0, 'rgba(255,157,59,' + fl + ')');
        grd.addColorStop(1, 'rgba(255,157,59,0)');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(0, -6, 58, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,80,60,0.5)'; // v24 护罩红 ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(0, 4, 44, 23, 0, 0, Math.PI * 2); ctx.stroke();
      }
      // v29 站点茅草屋：未点燃=残破废弃，点燃=暖光完整（火盆在屋前）
      this.drawWorldSprite(ctx, isLit ? 'hutlit' : 'hutruin', -52, 8, 168);
      if (isLit) this.drawWorldSprite(ctx, 'ruinwall2', 74, 12, 76);
      // v29.1 站点火盆 AI 精灵：未点燃=灰烬焦柴细节，点燃=火焰+地面暖光（精灵自带光晕地）
      if (this.drawWorldSprite(ctx, isLit ? 'brazierlit' : 'braziercold', 34, 24, isLit ? 108 : 84, i % 2 === 0)) {
      } else {
      ctx.save(); ctx.translate(30, 8); ctx.scale(1.5, 1.5);
      // 石火盆：三足石台 + 盆口
      ctx.fillStyle = isLit ? '#4a545e' : '#39424a';
      ctx.beginPath();
      ctx.moveTo(-20, 2); ctx.lineTo(20, 2); ctx.lineTo(13, 12); ctx.lineTo(-13, 12);
      ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3); ctx.stroke();
      ctx.fillStyle = '#232b31';
      ctx.beginPath(); ctx.ellipse(0, 2, 20, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(194,164,114,0.65)'; ctx.stroke();
      for (var k = -1; k <= 1; k++) {
        ctx.fillStyle = '#2e363d';
        ctx.fillRect(k * 12 - 3, 12, 6, 9);
      }
      if (isLit) {
        // 诡火苗（双层）
        DL.Paper.flame(ctx, 0, 1, 9, 27, t, i * 2.1); // v24 手绘纸片火
      } else {
        // 冷灰烬 + 微弱青烟
        ctx.fillStyle = 'rgba(150,160,168,0.5)';
        ctx.beginPath(); ctx.ellipse(0, 1, 12, 3.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(160,180,190,0.35)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -2);
        ctx.quadraticCurveTo(Math.sin(t * 1.4 + i) * 5, -14, Math.sin(t * 1.4 + i + 1) * 7, -26);
        ctx.stroke();
      }
      ctx.restore();
      }
      // 名称牌：悬停/靠近才显（渐进披露，防贴边裁切压HUD）
      if (!(this.hovered && this.hovered(state, st.x, st.y, 110)) && Math.hypot(state.player.x-st.x,state.player.y-st.y)>220) { ctx.restore(); continue; }
      var label = st.name + (isLit ? ' · 已点燃' : ' · 点燃耗' + (st.igniteCost || 3) + '诡石');
      ctx.font = '600 11px "PingFang SC","Microsoft YaHei",sans-serif';
      var tw = ctx.measureText ? ctx.measureText(label).width + 16 : 110;
      ctx.fillStyle = 'rgba(17,26,31,0.92)';
      ctx.fillRect(-tw / 2, 45, tw, 19);
      ctx.strokeStyle = isLit ? 'rgba(214,174,92,0.85)' : 'rgba(143,116,68,0.7)'; ctx.lineWidth = 1.1;
      ctx.strokeRect(-tw / 2, 45, tw, 19);
      ctx.fillStyle = isLit ? '#e4d2ac' : '#a8b5b3';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 54.5);
      ctx.restore();
    }
  },
  drawNodes: function (ctx, state) {
    var C = DL.CONFIG;
    var _labels = []; // v24.1 标签收集后顶层绘制，不被后画实体挡截断
    var _nodes = state.nodes.slice().sort(function(a,b){return (a.x+a.y)-(b.x+b.y);});
    for (var i = 0; i < _nodes.length; i++) {
      var n = _nodes[i]; ctx.save(); DL.Iso.anchor(ctx, n.x, n.y);
      var col = C.NODES[n.type].color;
      DL.Paper.contact(ctx, n.x, n.y + 11, 19, 0.42); // v24 立牌接触影
      DL.Paper.rotateAround(ctx, n.x, n.y + 12,
        DL.Paper.sway(state.time, n.x * 0.011 + n.y * 0.017, n.type === 'tree' ? 0.032 : 0.012));

      var _hovN=this.hovered(state,n.x,n.y,62)||state.gatherNode===n||(state.moveTarget&&state.moveTarget.node===n);
      var _bob=_hovN?Math.sin((state.time||0)*6)*2.2-2:0;
      if (n.type==='tree'&&this.drawWorldSprite(ctx,'tree',n.x,n.y+_bob,86)) {
      } else if (n.type==='stone'&&this.drawWorldSprite(ctx,'stone',n.x,n.y+_bob,92)) {
      } else if (n.type==='crate'&&this.drawWorldSprite(ctx,'crate',n.x,n.y+_bob,84)) {
      } else if (n.type === 'tree') {
        // 雪松：粗树干树皮纹+根 + 三层针叶簇（笔触）+ 积雪
        ctx.fillStyle = 'rgba(210,220,230,0.16)';
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 9, 17, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4a3421'; // v24 扭曲弯干
        ctx.beginPath();
        ctx.moveTo(n.x - 4.4, n.y + 12);
        ctx.quadraticCurveTo(n.x - 5.4, n.y + 1, n.x - 1.6, n.y - 9);
        ctx.lineTo(n.x + 2.4, n.y - 9);
        ctx.quadraticCurveTo(n.x + 1.2, n.y + 2, n.x + 4.6, n.y + 12);
        ctx.quadraticCurveTo(n.x, n.y + 9.4, n.x - 4.4, n.y + 12);
        ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 2.8); ctx.stroke();
        ctx.strokeStyle = 'rgba(18,12,7,0.8)'; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(n.x - 1.4, n.y + 10); ctx.quadraticCurveTo(n.x - 0.6, n.y, n.x - 1, n.y - 7);
        ctx.moveTo(n.x + 1.5, n.y + 10); ctx.quadraticCurveTo(n.x + 0.8, n.y + 1, n.x + 1.1, n.y - 7);
        ctx.moveTo(n.x - 3, n.y + 11); ctx.lineTo(n.x - 8, n.y + 13);
        ctx.moveTo(n.x + 3, n.y + 11); ctx.lineTo(n.x + 8.5, n.y + 13);
        ctx.stroke();
        var tiers = [[0, -34, 14], [0, -22, 19], [0, -10, 23]];
        for (var tr = 0; tr < tiers.length; tr++) {
          var tcx = n.x + tiers[tr][0], tcy = n.y + tiers[tr][1], twd = tiers[tr][2];
          ctx.fillStyle = ['#3d5c3a', '#33502f', '#2a4429'][tr]; // v24 平面色块
          ctx.beginPath(); // 锯齿树冠（饥荒式层叠尖角）
          ctx.moveTo(tcx, tcy - 13);
          var _teeth = 6;
          for (var _tj = 1; _tj <= _teeth; _tj++) {
            var _tt = _tj / _teeth;
            ctx.lineTo(tcx + twd * _tt, tcy - 13 + _tt * 15 + (_tj % 2 ? 3.4 : 0));
            if (_tj < _teeth) ctx.lineTo(tcx + twd * (_tt + 0.5 / _teeth), tcy - 13 + (_tt + 0.5 / _teeth) * 15 - 2.6);
          }
          ctx.lineTo(tcx + twd * 0.55, tcy + 8.6); ctx.lineTo(tcx + twd * 0.2, tcy + 5.4);
          ctx.lineTo(tcx, tcy + 9); ctx.lineTo(tcx - twd * 0.2, tcy + 5.4); ctx.lineTo(tcx - twd * 0.55, tcy + 8.6);
          for (_tj = _teeth; _tj >= 1; _tj--) {
            var _tt2 = _tj / _teeth;
            ctx.lineTo(tcx - twd * _tt2, tcy - 13 + _tt2 * 15 + (_tj % 2 ? 3.4 : 0));
            if (_tj > 1) ctx.lineTo(tcx - twd * (_tt2 - 0.5 / _teeth), tcy - 13 + (_tt2 - 0.5 / _teeth) * 15 - 2.6);
          }
          ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3.2); ctx.stroke();
          DL.Paper.hatch(ctx, tcx + twd * 0.18, tcy - 4, twd * 0.62, 9, 6, 'rgba(16,26,18,0.55)', 2);
          // 针叶笔触（成批）
          ctx.strokeStyle = 'rgba(24,40,30,0.65)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
          ctx.beginPath();
          for (var nd = 0; nd < 16; nd++) {
            var na = -0.4 + nd / 15 * (Math.PI + 0.8);
            var nx2 = tcx + Math.cos(na) * twd * 0.72, ny2 = tcy + Math.sin(na) * 5.5;
            ctx.moveTo(nx2, ny2);
            ctx.lineTo(nx2 + Math.cos(na) * 5, ny2 + 3.4);
          }
          ctx.stroke(); ctx.lineCap = 'butt';
          // 积雪受光边
          ctx.strokeStyle = 'rgba(255,205,130,0.55)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tcx - twd * 0.62, tcy - 3.5);
          ctx.quadraticCurveTo(tcx - twd * 0.2, tcy - 8.5, tcx + twd * 0.34, tcy - 6.5);
          ctx.stroke(); ctx.lineCap = 'butt';
        }
      } else if (n.type === 'stone') {
        // 石堆：三块切面岩（渐变+裂纹+苔藓+雪帽+碎石）
        ctx.fillStyle = 'rgba(210,220,230,0.3)';
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 10, 19, 5.5, 0, 0, Math.PI * 2); ctx.fill();
        // v24.1 不规则石块簇：圆钝错落+形态随位置变，粗描边平面色，去梯形切面/条纹/雪帽面
        var _seed = n.x * 0.013 + n.y * 0.017;
        var rocks = [[-13, 6, 12], [12, 7, 10], [0, -3, 16], [16, 11, 6]];
        for (var rk = 0; rk < rocks.length; rk++) {
          var rx = n.x + rocks[rk][0] + Math.sin(_seed * 3.1 + rk * 2.3) * 2.2;
          var ry = n.y + rocks[rk][1] + Math.cos(_seed * 2.7 + rk * 1.9) * 1.5;
          var rr = rocks[rk][2] * (0.88 + 0.24 * Math.abs(Math.sin(_seed + rk * 1.7)));
          ctx.fillStyle = ['#7d7060', '#8a7d68', '#94866e', '#6e6050'][rk];
          ctx.beginPath();
          for (var rp = 0; rp <= 7; rp++) {
            var ra = rp / 7 * Math.PI * 2;
            var rj = 1 + Math.sin(_seed * 5.3 + rk * 3.7 + rp * 2.9) * 0.17;
            var px = rx + Math.cos(ra) * rr * rj, py = ry + Math.sin(ra) * rr * 0.78 * rj;
            if (rp === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3.2); ctx.stroke();
          ctx.strokeStyle = 'rgba(23,17,11,0.45)'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(rx - rr * 0.32, ry - rr * 0.3); ctx.lineTo(rx - rr * 0.06, ry + rr * 0.32);
          ctx.moveTo(rx + rr * 0.36, ry - rr * 0.12); ctx.lineTo(rx + rr * 0.52, ry + rr * 0.36);
          ctx.stroke(); ctx.lineCap = 'butt';
          ctx.fillStyle = 'rgba(96,124,84,0.4)'; // 苔藓小点
          ctx.beginPath(); ctx.ellipse(rx - rr * 0.48, ry + rr * 0.4, rr * 0.26, rr * 0.12, 0.4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = 'rgba(232,242,250,0.45)'; // 薄雪点主石顶
        ctx.beginPath(); ctx.ellipse(n.x - 2, n.y - 15.5, 5.5, 1.7, -0.15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5a6575';
        [[-17, 11, 3.4], [16, 12, 2.8], [5, 13, 2.2]].forEach(function (pb) {
          ctx.beginPath(); ctx.ellipse(n.x + pb[0], n.y + pb[1], pb[2], pb[2] * 0.62, 0.3, 0, Math.PI * 2); ctx.fill();
        });
      } else if (n.type === 'scrap') {
        // 诡石矿簇：岩基 + 多面红晶（内光/刻符/浮尘）+ 地面红光池
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var rg = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, 34);
        rg.addColorStop(0, 'rgba(255,70,50,0.32)');
        rg.addColorStop(1, 'rgba(255,70,50,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(n.x - 34, n.y - 34, 68, 68);
        ctx.restore();
        ctx.fillStyle = '#3a3238';
        ctx.beginPath();
        ctx.moveTo(n.x - 17, n.y + 11); ctx.lineTo(n.x - 11, n.y + 2);
        ctx.lineTo(n.x + 12, n.y + 1); ctx.lineTo(n.x + 17, n.y + 11);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,120,90,0.35)';
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 6, 13, 4, 0, 0, Math.PI * 2); ctx.fill();
        var shards = [[-10, 7, 16, -0.38], [0, 9, 24, 0.04], [10, 7, 15, 0.42], [5, 10, 11, 0.72], [-5, 10, 10, -0.7]];
        for (var q = 0; q < shards.length; q++) {
          var sh = shards[q];
          ctx.save();
          ctx.translate(n.x + sh[0], n.y + sh[1]);
          ctx.rotate(sh[3]);
          var cg2 = ctx.createLinearGradient(-5, 0, 5, -sh[2]);
          cg2.addColorStop(0, '#6e161d'); cg2.addColorStop(0.55, '#b3232a'); cg2.addColorStop(1, '#e04a3a');
          ctx.fillStyle = cg2;
          ctx.beginPath();
          ctx.moveTo(-5, 0); ctx.lineTo(0, -sh[2]); ctx.lineTo(5, 0); ctx.lineTo(0, 3.4);
          ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 2.4); ctx.stroke();
          ctx.fillStyle = 'rgba(255,170,140,0.9)';
          ctx.beginPath();
          ctx.moveTo(0, -sh[2]); ctx.lineTo(2, -sh[2] * 0.42); ctx.lineTo(0, -sh[2] * 0.28);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(255,210,180,0.75)'; ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(-2.2, -sh[2] * 0.52); ctx.lineTo(2.2, -sh[2] * 0.62);
          ctx.moveTo(0, -sh[2] * 0.72); ctx.lineTo(0, -sh[2] * 0.4);
          ctx.stroke();
          ctx.restore();
        }
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,140,110,0.85)';
        for (var fp = 0; fp < 5; fp++) {
          var fph = (state.time * 0.4 + fp / 5) % 1;
          ctx.globalAlpha = (1 - fph) * 0.8;
          ctx.beginPath();
          ctx.arc(n.x + Math.sin(fp * 7.1 + state.time) * 10, n.y - 8 - fph * 22, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore(); ctx.globalAlpha = 1;
      } else {
        // 物资箱：立体木箱（顶面/正面/侧面）+ 木纹 + 铁箍铆钉 + 封条 + 布包陶罐
        ctx.fillStyle = 'rgba(210,220,230,0.3)';
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 12, 19, 5.5, 0, 0, Math.PI * 2); ctx.fill();
        // 侧面（暗）
        ctx.fillStyle = '#4e3520';
        ctx.beginPath();
        ctx.moveTo(n.x + 14, n.y - 6); ctx.lineTo(n.x + 19, n.y - 11);
        ctx.lineTo(n.x + 19, n.y + 7); ctx.lineTo(n.x + 14, n.y + 11);
        ctx.closePath(); ctx.fill();
        // 顶面（受光木板）
        var topG = ctx.createLinearGradient(n.x - 15, n.y - 12, n.x + 19, n.y - 4);
        topG.addColorStop(0, '#8a6238'); topG.addColorStop(1, '#6b4a2f');
        ctx.fillStyle = topG;
        ctx.beginPath();
        ctx.moveTo(n.x - 15, n.y - 6); ctx.lineTo(n.x - 10, n.y - 12);
        ctx.lineTo(n.x + 19, n.y - 11); ctx.lineTo(n.x + 14, n.y - 6);
        ctx.closePath(); ctx.fill();
        // 正面木板
        var frontCols = ['#755334', '#6b4a2f', '#7d5836'];
        for (var fp2 = 0; fp2 < 3; fp2++) {
          ctx.fillStyle = frontCols[fp2];
          ctx.fillRect(n.x - 15, n.y - 6 + fp2 * 5.7, 29, 5.7);
        }
        ctx.strokeStyle = 'rgba(46,30,16,0.6)'; ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (var wg = 0; wg < 6; wg++) {
          ctx.moveTo(n.x - 13, n.y - 3.4 + wg * 2.6);
          ctx.quadraticCurveTo(n.x, n.y - 4.4 + wg * 2.6, n.x + 12, n.y - 3.2 + wg * 2.6);
        }
        ctx.stroke();
        DL.Paper.ink(ctx, 3); ctx.strokeRect(n.x - 15, n.y - 6, 29, 17);
        DL.Paper.hatch(ctx, n.x + 2, n.y - 4, 10, 13, 4, 'rgba(23,17,11,0.45)', 1.8);
        // 铁箍 + 铆钉
        ctx.fillStyle = '#333943';
        ctx.fillRect(n.x - 11, n.y - 6, 3.6, 17);
        ctx.fillRect(n.x + 7, n.y - 6, 3.6, 17);
        ctx.fillStyle = '#9aa5b2';
        [[-9.2, -3.4], [-9.2, 8.4], [8.8, -3.4], [8.8, 8.4]].forEach(function (rv) {
          ctx.beginPath(); ctx.arc(n.x + rv[0], n.y + rv[1], 0.95, 0, Math.PI * 2); ctx.fill();
        });
        // 封条 + 朱印
        ctx.fillStyle = '#e8dcc0'; ctx.fillRect(n.x - 3, n.y - 11, 6.4, 15);
        ctx.fillStyle = '#b3232a';
        ctx.beginPath(); ctx.arc(n.x + 0.2, n.y - 1, 2.7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,220,0.9)';
        ctx.fillRect(n.x - 0.9, n.y - 2.1, 2.2, 0.8);
        // 箱顶布包与陶罐（体积明暗）
        var sackG = ctx.createRadialGradient(n.x - 10, n.y - 16, 1, n.x - 8, n.y - 12, 8);
        sackG.addColorStop(0, '#a89468'); sackG.addColorStop(1, '#6e5f42');
        ctx.fillStyle = sackG;
        ctx.beginPath(); ctx.ellipse(n.x - 8, n.y - 12.5, 6.4, 5, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(60,48,28,0.8)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(n.x - 11, n.y - 16); ctx.quadraticCurveTo(n.x - 8, n.y - 13, n.x - 5, n.y - 16.4); ctx.stroke();
        var jarG = ctx.createLinearGradient(n.x + 3, n.y - 18, n.x + 13, n.y - 6);
        jarG.addColorStop(0, '#b87a4e'); jarG.addColorStop(0.55, '#9a5f3c'); jarG.addColorStop(1, '#63391f');
        ctx.fillStyle = jarG;
        ctx.beginPath(); ctx.ellipse(n.x + 8, n.y - 11.5, 5, 6.2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#6e4026'; ctx.fillRect(n.x + 6, n.y - 19.4, 4, 3.2);
        ctx.fillStyle = 'rgba(255,230,200,0.55)';
        ctx.beginPath(); ctx.ellipse(n.x + 5.6, n.y - 14, 1.5, 3, 0.25, 0, Math.PI * 2); ctx.fill();
        // 金色微光
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var cg = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, 32);
        cg.addColorStop(0, 'rgba(232,180,90,0.20)');
        cg.addColorStop(1, 'rgba(232,180,90,0)');
        ctx.fillStyle = cg;
        ctx.fillRect(n.x - 32, n.y - 32, 64, 64);
        ctx.restore();
      }

      // v24.1 默认只留深色接触影；金圈仅靠近/选中/采集中出现（去满地调试标记）
      var ratio = n.remain / n.max;
      var distP = state.player ? Math.hypot(state.player.x - n.x, state.player.y - n.y) : 9999;
      var nearP = distP < 190;
      var active = nearP || state.gatherNode === n ||
        (state.moveTarget && state.moveTarget.node === n);
      if (active) {
        ctx.strokeStyle = 'rgba(232,195,116,0.28)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 15, 27, 9, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,208,88,0.85)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 15, 27, 9, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio); ctx.stroke();
        ctx.lineCap = 'butt';
      }
      // 采集反馈：无悬浮工具图标，人物挥臂在 characters.js；此处只留砍中碎屑
      var gatheringThis = state.gatherNode === n && n.remain > 0 && state.player && state.player.state === 'gather'; // node.chop门控：无悬浮斧
      if (gatheringThis && Math.sin((state.time || 0) * 9) > 0.82) {
        ctx.fillStyle = n.type === 'stone' ? 'rgba(190,200,212,0.9)' : 'rgba(150,110,64,0.95)';
        for (var chip = 0; chip < 7; chip++) {
          var ca = chip * 0.9 + n.x;
          ctx.beginPath(); ctx.arc(n.x + Math.cos(ca) * (8 + chip * 2.4), n.y - 8 - Math.abs(Math.sin(ca)) * 13, 1.8, 0, 6.29); ctx.fill();
        }
      }
      // 玩家采集时的高亮脉冲
      if (n.pulse > 0) {
        ctx.strokeStyle = 'rgba(255,220,150,' + (n.pulse * 1.8) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 13, 26 + (0.3 - n.pulse) * 20, 9 + (0.3 - n.pulse) * 7, 0, 0, Math.PI * 2); ctx.stroke();
      }

      if (!_hovN) { ctx.restore(); continue; } // v28 只显图，悬停/选中才显名字
      // 物资名称 + 剩余量标签（收集，循环后顶层错开绘制；远景缩小淡化）
      var label = n.type === 'crate' ? ((n.rarity === 'epic' ? '史诗·' : n.rarity === 'rare' ? '稀有·' : '') + '前人遗箱 · 剩' + n.remain + '开') : (C.NODES[n.type].name + ' ×' + n.remain);
      _labels.push({ x: n.x, y: n.y + 22 + Math.sin((state.time||0)*6)*1.6, text: label, col: col, far: distP > 430 });
      ctx.restore();
    }
    // 标签顶层：相邻标签纵向错开防重叠截断
    _labels.sort(function (a, b) { return a.y - b.y; });
    for (var li = 0; li < _labels.length; li++) {
      var lb = _labels[li];
      for (var lj = 0; lj < li; lj++) {
        if (Math.abs(_labels[lj].x - lb.x) < 78 && Math.abs(_labels[lj].y - lb.y) < 18) lb.y = _labels[lj].y + 18;
      }
      ctx.save(); DL.Iso.anchor(ctx, lb.x, lb.y);
      ctx.globalAlpha = lb.far ? 0.55 : 1;
      ctx.font = '700 12px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      var tw = ctx.measureText ? ctx.measureText(lb.text).width : 44;
      ctx.fillStyle = 'rgba(20,14,8,0.94)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lb.x - tw / 2 - 6, lb.y, tw + 12, 16, 8);
      else ctx.rect(lb.x - tw / 2 - 6, lb.y, tw + 12, 16);
      ctx.fill();
      ctx.fillStyle = lb.col;
      ctx.fillText(lb.text, lb.x, lb.y + 12);
      ctx.restore();
    }
  },

  // 点击移动目标标记：虚线路径 + 落点脉冲圈（资源点则圈住资源）
  drawMoveTarget: function (ctx, state) {
    var t = state.moveTarget;
    if (!t) return;
    var p = state.player;
    var tx = t.node ? t.node.x : t.x, ty = t.node ? t.node.y : t.y;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,213,138,0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y + 6); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.setLineDash([]);
    var pulse = 1 + Math.sin(state.time * 6) * 0.15;
    ctx.strokeStyle = '#ffd58a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(tx, ty + (t.node ? 4 : 0), (t.node ? 27 : 13) * pulse, (t.node ? 27 : 6) * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (!t.node) {
      ctx.fillStyle = '#ffd58a';
      ctx.beginPath(); ctx.arc(tx, ty, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },

  // 前景特效：雾气、余烬、浮字、暗角
  drawFx: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, i;
    // 漂移雾气
    for (i = 0; i < 3; i++) {
      var fx = (C.WORLD_W * (0.2 + i * 0.3) + Math.sin(t * 0.07 + i * 2) * 120);
      var fy = C.WORLD_H * (0.35 + (i % 2) * 0.3) + Math.cos(t * 0.05 + i) * 40;
      var fg = ctx.createRadialGradient(fx, fy, 0, fx, fy, 230);
      fg.addColorStop(0, 'rgba(150,175,205,0.06)');
      fg.addColorStop(1, 'rgba(150,175,205,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(fx - 230, fy - 230, 460, 460);
    }
    // 飘雪（罩外更密，伪昼也有）
    ctx.fillStyle = 'rgba(230,238,246,0.55)';
    for (i = 0; i < 70; i++) {
      var swx = ((i * 137.5 + t * (14 + (i % 5) * 4)) % (C.WORLD_W + 20)) - 10;
      var swy = ((i * 89.3 + t * (26 + (i % 4) * 7)) % (C.WORLD_H + 16)) - 8;
      ctx.globalAlpha = 0.25 + (i % 4) * 0.13;
      ctx.beginPath(); ctx.arc(swx + Math.sin(t + i) * 5, swy, 1 + (i % 3) * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 粒子（余烬/火花，辉光叠加）
    for (i = 0; i < state.particles.length; i++) {
      var p = state.particles[i];
      var a = Math.max(0, Math.min(1, p.life / p.max));
      ctx.globalAlpha = p.kind === 'ember' ? a * 0.75 * (0.4 + 0.6 * Math.abs(Math.sin(t * 2 + i))) : a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      if (p.kind === 'ember' || p.size > 2) {
        ctx.globalAlpha *= 0.35;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 2.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // 浮字
    ctx.textAlign = 'center';
    ctx.font = '600 13px "PingFang SC","Microsoft YaHei",sans-serif';
    for (i = 0; i < state.floaters.length; i++) {
      var f = state.floaters[i];
      ctx.globalAlpha = Math.min(1, f.life / f.max * 1.4);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(f.text, f.x + 1, f.y + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // 暗角
    var vg = ctx.createRadialGradient(C.WORLD_W / 2, C.WORLD_H / 2, C.WORLD_H * 0.42, C.WORLD_W / 2, C.WORLD_H / 2, C.WORLD_W * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,' + (0.5 + (state.nightBlend || 0) * 0.25) + ')');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
  }
};
