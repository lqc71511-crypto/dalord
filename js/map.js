// map.js —— 朔风荒原地图：程序绘制古代荒原地面 + 资源点采集 + 雾气/余烬/浮字等氛围特效
window.DL = window.DL || {};

DL.Map = {
  // 每天黎明刷新资源点（木材/石料/诡石/物资箱），避开祭坛与彼此。
  // 四种物资全部在罩外荒原，点击后林夜自动赶路过去采集。
  spawnResources: function (state) {
    var C = DL.CONFIG;
    var defs = ['tree', 'tree', 'tree', 'stone', 'stone', 'stone', 'scrap', 'scrap', 'crate', 'crate'];
    state.nodes = [];
    for (var i = 0; i < defs.length; i++) {
      var type = defs[i], x = 0, y = 0, ok = false;
      for (var t = 0; t < 50 && !ok; t++) {
        var a = Math.random() * Math.PI * 2;
        var d = 150 + Math.random() * 250;
        x = C.CORE_X + Math.cos(a) * d;
        y = C.CORE_Y + Math.sin(a) * d * 0.72;
        if (x < 46 || x > C.WORLD_W - 46 || y < 46 || y > C.WORLD_H - 46) continue;
        if (Math.hypot(x - C.CORE_X, y - C.CORE_Y) < 135) continue;
        ok = true;
        for (var j = 0; j < state.nodes.length; j++) {
          if (Math.hypot(x - state.nodes[j].x, y - state.nodes[j].y) < 56) { ok = false; break; }
        }
      }
      state.nodes.push({
        type: type, x: x, y: y,
        remain: C.NODES[type].amount, max: C.NODES[type].amount, cd: 0, pulse: 0
      });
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
          n.cd = C.GATHER_TICK / buffs.gatherMul;
          n.remain -= 1;
          // 入账：物资箱轮流开出木材/石料/诡石，其余按配置 res 字段
          var resField = C.NODES[n.type].res;
          var resName = C.NODES[n.type].name;
          if (resField === 'mixed') {
            var cycle = [['wood', '木材', '#6fbf7f'], ['stone', '石料', '#9fb0c6'], ['scrap', '诡石', '#ff5a4e']];
            var got = cycle[(n.max - n.remain - 1) % 3];
            resField = got[0]; resName = got[1];
            state[resField] += 1;
            this.addFloat(state, n.x, n.y - 24, '+1 ' + resName, got[2], 'res-' + resField);
            DL.UI.flashResource(state, resField === 'wood' ? 'tree' : resField);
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

  // 地面：古代荒原（干裂黄土 + 残雪 + 枯草 + 石砾，全部程序绘制）
  // 白天是灰蒙蒙的"伪白天"（土黄灰褐）；入夜压暗偏墨夜蓝，暖光只剩诡火
  drawGround: function (ctx, state) {
    var C = DL.CONFIG, nb = state.nightBlend || 0, i, j;
    // 基底：土黄灰褐 → 墨夜蓝
    var g = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, 60, C.CORE_X, C.CORE_Y, C.WORLD_W * 0.72);
    g.addColorStop(0, nb > 0.5 ? '#2a2f3a' : '#57462f');
    g.addColorStop(0.55, nb > 0.5 ? '#1a1f2b' : '#463a29');
    g.addColorStop(1, nb > 0.5 ? '#0b1220' : '#33291c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);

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
    ctx.strokeStyle = 'rgba(196,172,130,' + (0.16 - nb * 0.07) + ')';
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
    ctx.fillStyle = 'rgba(46,36,24,' + (0.28 - nb * 0.08) + ')';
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
    var peaks = [[70, 26], [150, 48], [235, 18], [330, 44], [430, 24], [540, 50], [650, 20], [760, 46], [860, 28], [960, 52]];
    for (i = 0; i < peaks.length; i++) ctx.lineTo(peaks[i][0], peaks[i][1]);
    ctx.lineTo(C.WORLD_W, 64); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(215,226,238,' + (0.5 - nb * 0.18) + ')';
    [[235, 18], [650, 20], [430, 24], [860, 28]].forEach(function (pk) {
      ctx.beginPath();
      ctx.moveTo(pk[0] - 13, pk[1] + 12); ctx.lineTo(pk[0], pk[1]); ctx.lineTo(pk[0] + 13, pk[1] + 12);
      ctx.lineTo(pk[0] + 4, pk[1] + 8); ctx.lineTo(pk[0], pk[1] + 12); ctx.lineTo(pk[0] - 5, pk[1] + 7);
      ctx.closePath(); ctx.fill();
    });
    // 石板路：南门 → 祭坛的踏石 + 环祭坛小径
    for (i = 0; i < 9; i++) {
      var py2 = C.CORE_Y + 52 + i * 27;
      var px2 = C.CORE_X + Math.sin(i * 1.15) * 9;
      ctx.fillStyle = 'rgba(104,110,118,' + (0.75 - nb * 0.3) + ')';
      ctx.beginPath(); ctx.ellipse(px2, py2, 15 - i * 0.5, 6.5, Math.sin(i) * 0.14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(205,216,226,' + (0.28 - nb * 0.1) + ')';
      ctx.beginPath(); ctx.ellipse(px2 - 4, py2 - 2, 7, 2.6, -0.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(170,148,108,' + (0.20 - nb * 0.08) + ')';
    ctx.lineWidth = 13; ctx.setLineDash([9, 7]);
    ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, 126, 126 * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    // 脚印（雪地里通向营地的小路印记）
    ctx.fillStyle = 'rgba(30,24,18,' + (0.35 - nb * 0.14) + ')';
    for (i = 0; i < 16; i++) {
      var fx2 = C.CORE_X - 14 + (i % 2 ? 9 : -2) + Math.sin(i * 0.8) * 7;
      var fy2 = C.CORE_Y + 70 + i * 13;
      ctx.beginPath(); ctx.ellipse(fx2, fy2, 2.2, 3.6, 0.25, 0, Math.PI * 2); ctx.fill();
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
    fg.addColorStop(0, 'rgba(255,170,80,' + (0.16 + nb * 0.22) + ')');
    fg.addColorStop(0.45, 'rgba(255,130,55,' + (0.07 + nb * 0.10) + ')');
    fg.addColorStop(1, 'rgba(255,110,40,0)');
    ctx.fillStyle = fg;
    ctx.fillRect(C.CORE_X - fr, C.CORE_Y - fr, fr * 2, fr * 2);
    // 林夜提灯小辉光
    if (state.player) {
      var pg = ctx.createRadialGradient(state.player.x, state.player.y - 8, 0, state.player.x, state.player.y - 8, 66);
      pg.addColorStop(0, 'rgba(255,190,100,' + (0.13 + nb * 0.17) * flick + ')');
      pg.addColorStop(1, 'rgba(255,160,70,0)');
      ctx.fillStyle = pg;
      ctx.fillRect(state.player.x - 66, state.player.y - 74, 132, 132);
    }
    ctx.restore();
    // 暗角：四角压暗，视线收束到营地（夜里更重）
    var vg = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, C.WORLD_H * 0.42, C.CORE_X, C.CORE_Y, C.WORLD_W * 0.66);
    vg.addColorStop(0, 'rgba(2,4,10,0)');
    vg.addColorStop(1, 'rgba(2,4,10,' + (0.34 + nb * 0.3) + ')');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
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
      shadow(x, y, 30 * s, 11 * s);
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
      // 墙体
      var wallG = ctx.createLinearGradient(-26, 0, 26, 0);
      wallG.addColorStop(0, '#4e3520'); wallG.addColorStop(0.5, '#6b4a2f'); wallG.addColorStop(1, '#42301e');
      ctx.fillStyle = wallG; ctx.fillRect(-26, -14, 52, 30);
      ctx.strokeStyle = 'rgba(30,20,12,0.8)'; ctx.lineWidth = 1.4;
      for (var i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-26, i * 7); ctx.lineTo(26, i * 7); ctx.stroke(); }
      // 茅草屋顶（俯视两坡面+屋脊+残雪）
      var roofG = ctx.createLinearGradient(0, -16, 0, 0);
      roofG.addColorStop(0, '#a07c46'); roofG.addColorStop(1, '#7d5f33');
      ctx.fillStyle = roofG;
      ctx.beginPath(); ctx.moveTo(-31, -16); ctx.lineTo(31, -16); ctx.lineTo(24, 0); ctx.lineTo(-24, 0); ctx.closePath(); ctx.fill();
      var roofG2 = ctx.createLinearGradient(0, 0, 0, 17);
      roofG2.addColorStop(0, '#86683a'); roofG2.addColorStop(1, '#5f4826');
      ctx.fillStyle = roofG2;
      ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.lineTo(31, 17); ctx.lineTo(-31, 17); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(60,44,20,0.55)'; ctx.lineWidth = 1;
      for (var j = -4; j <= 4; j++) {
        ctx.beginPath(); ctx.moveTo(j * 7, -15); ctx.lineTo(j * 5.4, 0); ctx.lineTo(j * 7, 16); ctx.stroke();
      }
      ctx.fillStyle = '#4a3421'; ctx.fillRect(-25, -2.4, 50, 4.8);
      ctx.fillStyle = 'rgba(226,234,240,0.75)';
      ctx.beginPath(); ctx.ellipse(-13, -10, 11, 4.4, -0.25, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(15, 10, 9, 3.8, 0.2, 0, Math.PI * 2); ctx.fill();
      // 暖窗（十字窗棂）+ 木门
      ctx.fillStyle = '#ffc06a'; ctx.fillRect(9, 11, 8, 6);
      ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1.2; ctx.strokeRect(9, 11, 8, 6);
      ctx.beginPath(); ctx.moveTo(13, 11); ctx.lineTo(13, 17); ctx.moveTo(9, 14); ctx.lineTo(17, 14); ctx.stroke();
      ctx.fillStyle = '#3c2a18'; ctx.fillRect(-17, 6, 9, 11);
      ctx.strokeStyle = '#241708'; ctx.strokeRect(-17, 6, 9, 11);
      ctx.fillStyle = '#c9973f'; ctx.beginPath(); ctx.arc(-9.6, 11.5, 1.2, 0, Math.PI * 2); ctx.fill();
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
    function tent(x, y, s, rot) {
      shadow(x, y, 24 * s, 9 * s);
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
      ctx.fillStyle = '#9a8a72';
      ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#87765e';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 23, 0.4, 2.4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,76,54,0.7)'; ctx.lineWidth = 1.2;
      for (var i = 0; i < 6; i++) {
        var a = i / 6 * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 23, Math.sin(a) * 23); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(226,234,240,0.6)';
      ctx.beginPath(); ctx.ellipse(-8, -10, 8, 4, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb45e';   // 帐口暖光
      ctx.beginPath(); ctx.moveTo(-5, 21); ctx.lineTo(0, 9); ctx.lineTo(5, 21); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a3421'; ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, Math.PI * 2); ctx.fill();
      // 帐篷风绳 + 地钉
      ctx.strokeStyle = 'rgba(70,56,38,0.8)'; ctx.lineWidth = 1;
      for (var ri = 0; ri < 4; ri++) {
        var ra = ri / 4 * Math.PI * 2 + 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ra) * 17, Math.sin(ra) * 17);
        ctx.lineTo(Math.cos(ra) * 29, Math.sin(ra) * 29);
        ctx.stroke();
        ctx.fillStyle = '#4a3421';
        ctx.fillRect(Math.cos(ra) * 29 - 1, Math.sin(ra) * 29 - 1, 2.4, 2.4);
      }
      ctx.restore();
    }
    function barrels(x, y) {
      [[0, 0], [15, 5], [6, -11]].forEach(function (o) {
        shadow(x + o[0], y + o[1], 9, 4);
        ctx.fillStyle = '#6b4a2f'; ctx.beginPath(); ctx.arc(x + o[0], y + o[1], 8.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(x + o[0], y + o[1], 8.5, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(x + o[0], y + o[1], 5, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(226,234,240,0.55)';
        ctx.beginPath(); ctx.ellipse(x + o[0] - 2, y + o[1] - 3, 4.5, 2.4, -0.4, 0, Math.PI * 2); ctx.fill();
      });
    }
    function woodpile(x, y, rot) {
      shadow(x, y, 26, 9);
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      for (var r = 0; r < 3; r++) for (var i = 0; i < 6 - r; i++) {
        var lx = -22 + i * 8.6 + r * 4.3, ly = 8 - r * 8;
        ctx.fillStyle = (i + r) % 2 ? '#5c3d20' : '#4a3018';
        ctx.beginPath(); ctx.arc(lx, ly, 4.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c9a876'; ctx.beginPath(); ctx.arc(lx, ly, 2.7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(90,64,36,0.8)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.arc(lx, ly, 1.4, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
    function well(x, y) {
      shadow(x, y, 17, 7);
      ctx.fillStyle = '#5a6068'; ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#454b54';
      for (var i = 0; i < 8; i++) {
        var a = i / 8 * Math.PI * 2;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * 13, y + Math.sin(a) * 13, 4.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#16283e'; ctx.beginPath(); ctx.arc(x, y, 10.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(150,200,240,' + (0.35 + 0.2 * Math.sin(t * 2)) + ')';
      ctx.beginPath(); ctx.ellipse(x - 3, y - 3, 4.5, 2.2, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#43301e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - 15, y + 4); ctx.lineTo(x - 15, y - 20); ctx.moveTo(x + 15, y + 4); ctx.lineTo(x + 15, y - 20); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 17, y - 20); ctx.lineTo(x + 17, y - 20); ctx.stroke();
      // 辘轳绳 + 木桶
      ctx.strokeStyle = 'rgba(40,30,20,0.9)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, y - 20); ctx.lineTo(x, y - 6); ctx.stroke();
      ctx.fillStyle = '#6b4a2f';
      ctx.beginPath(); ctx.moveTo(x - 4.6, y - 7); ctx.lineTo(x + 4.6, y - 7); ctx.lineTo(x + 3.6, y - 1); ctx.lineTo(x - 3.6, y - 1); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(150,200,240,0.7)'; ctx.fillRect(x - 4.2, y - 7.4, 8.4, 1.6);
    }
    function cart(x, y, rot) {
      shadow(x, y, 26, 10);
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.fillStyle = '#6b4a2f'; ctx.fillRect(-24, -13, 42, 26);
      ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 1.4;
      for (var i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(-24, i * 8); ctx.lineTo(18, i * 8); ctx.stroke(); }
      for (var l = 0; l < 4; l++) {
        ctx.fillStyle = '#4a3018'; ctx.fillRect(-20 + (l % 2) * 4, -10 + l * 5.5, 34, 4.4);
        ctx.fillStyle = '#c9a876'; ctx.beginPath(); ctx.arc(15 + (l % 2) * 4, -7.8 + l * 5.5, 2.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = '#43301e'; ctx.lineWidth = 3.4;
      [-16, 16].forEach(function (wy) {
        ctx.beginPath(); ctx.arc(-6, wy, 8, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-14, wy); ctx.lineTo(2, wy); ctx.moveTo(-6, wy - 8); ctx.lineTo(-6, wy + 8); ctx.stroke();
      });
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(18, -8); ctx.lineTo(36, -13); ctx.moveTo(18, 8); ctx.lineTo(36, 13); ctx.stroke();
      ctx.restore();
    }
    function rack(x, y, rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.strokeStyle = '#43301e'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.stroke();
      var cols = ['#7a4a3a', '#4a5a6e', '#9a8a72', '#5c6e4a'];
      for (var i = 0; i < 4; i++) {
        var sway = Math.sin(t * 2 + i * 1.4) * 2;
        ctx.fillStyle = cols[i];
        ctx.fillRect(-21 + i * 12, 1, 9, 13 + sway * 0.4);
      }
      ctx.restore();
    }
    function lanternPost(x, y) {
      ctx.strokeStyle = '#3a2a18'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.lineTo(x, y - 16); ctx.stroke();
      var fl = 0.85 + 0.15 * Math.sin(t * 9 + x);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var lg = ctx.createRadialGradient(x, y - 19, 0, x, y - 19, 26);
      lg.addColorStop(0, 'rgba(255,180,90,' + ((0.16 + nb * 0.4) * fl) + ')');
      lg.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = lg; ctx.fillRect(x - 26, y - 45, 52, 52); ctx.restore();
      ctx.fillStyle = '#ffb45e';
      ctx.beginPath(); ctx.ellipse(x, y - 19, 4.6, 5.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7e2320'; ctx.fillRect(x - 4, y - 25.5, 8, 2.4);
    }
    function flag(x, y, ph) {
      ctx.strokeStyle = '#33261a'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.lineTo(x, y - 30); ctx.stroke();
      var wave = Math.sin(t * 3.2 + ph) * 3;
      ctx.fillStyle = '#7e2320';
      ctx.beginPath();
      ctx.moveTo(x, y - 30);
      ctx.quadraticCurveTo(x + 13, y - 32 + wave, x + 25, y - 27 + wave);
      ctx.quadraticCurveTo(x + 13, y - 22 + wave, x, y - 19);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffc06a'; ctx.beginPath(); ctx.arc(x + 8, y - 24.5 + wave * 0.5, 2.6, 0, Math.PI * 2); ctx.fill();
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
    // ---- 罩外荒原：枯树/雪丘/残垣 ----
    var outside = [[70, 70, 1.1], [180, 46, 0.85], [800, 60, 1.15], [900, 150, 0.9], [60, 430, 1], [150, 495, 0.8], [850, 470, 1.05], [920, 360, 0.85], [330, 42, 0.7], [640, 500, 0.75]];
    for (var oi = 0; oi < outside.length; oi++) deadTree(outside[oi][0], outside[oi][1], outside[oi][2]);
    ctx.fillStyle = 'rgba(210,220,230,' + (0.13 - nb * 0.05) + ')';
    [[120, 180, 46], [840, 250, 54], [250, 480, 40], [720, 90, 44], [90, 330, 36], [880, 420, 40]].forEach(function (m) {
      ctx.beginPath(); ctx.ellipse(m[0], m[1], m[2], m[2] * 0.34, 0.2, 0, Math.PI * 2); ctx.fill();
    });
    // 残垣断墙（左上/右下）
    ctx.fillStyle = 'rgba(84,90,100,' + (0.85 - nb * 0.3) + ')';
    [[210, 96, 0.4], [752, 452, -0.5]].forEach(function (w) {
      ctx.save(); ctx.translate(w[0], w[1]); ctx.rotate(w[2]);
      for (var bi = 0; bi < 5; bi++) ctx.fillRect(-34 + bi * 14, -7 - (bi % 3) * 4, 12, 14 + (bi % 3) * 4);
      ctx.restore();
    });
    // ---- 营地建筑群（槽位夹角环） ----
    var R = 136;
    function at(deg, r) { var a = deg * Math.PI / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.94]; }
    var p;
    p = at(-112, R); hut(p[0], p[1], 1.12, 0.35);
    p = at(-68, R); hut(p[0], p[1], 1.0, -0.3);
    p = at(-158, R); tent(p[0], p[1], 1.12, 0.8);
    p = at(-22, R); tent(p[0], p[1], 1.05, -0.7);
    p = at(158, R); hut(p[0], p[1], 0.95, 0.9);
    p = at(22, R); woodpile(p[0], p[1], 0.4);
    p = at(112, R - 6); cart(p[0], p[1], 2.5);
    p = at(68, R - 4); well(p[0], p[1]);
    p = at(-90, R + 2); rack(p[0] + 34, p[1] + 6, 0.15);
    p = at(180, R - 18); barrels(p[0], p[1]);
    p = at(0, R - 20); barrels(p[0], p[1] - 14);
    // 灯笼柱：南门两侧 + 环内四点
    lanternPost(cx - 26, cy + 150); lanternPost(cx + 26, cy + 150);
    [[-45, 118], [45, 118], [-135, 118], [135, 118]].forEach(function (lp) {
      var q = at(lp[0], lp[1]); lanternPost(q[0], q[1]);
    });
    // 旗帜：营地四角
    [[-140, -118], [140, -118], [-140, 104], [140, 104]].forEach(function (fp, fi) {
      flag(cx + fp[0], cy + fp[1], fi * 1.3);
    });
    // ---- 流民小人：围火而坐 + 环营走动（带名字） ----
    var robeCols = ['#c96a2b', '#4a5a6e', '#7a6a4a', '#5c4a3a', '#6e5a3a', '#4a4e3a', '#5a4a6e', '#3a4a5c'];
    var names = ['沈青禾', '陆长安', '顾小满', '苏归鸿', '江听雪', '林望舒', '陈半夏', '萧南乔'];
    function person(x, y, col, seated, faceA, name) {
      shadow(x, y + 4, 8, 3);
      ctx.save(); ctx.translate(x, y);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, seated ? -6 : -9);
      ctx.lineTo(6.5, 7); ctx.lineTo(-6.5, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-6.5, 3.4, 13, 2);
      ctx.fillStyle = '#e0b48c';
      ctx.beginPath(); ctx.arc(0, seated ? -9 : -12, 4.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1c1611';
      ctx.beginPath(); ctx.arc(0, (seated ? -10.6 : -13.6), 3.4, Math.PI, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, (seated ? -13.4 : -16.4), 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      if (name) {
        ctx.font = '10px "PingFang SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = 'center';
        var tw = ctx.measureText(name).width + 10;
        ctx.fillStyle = 'rgba(6,9,15,0.62)';
        ctx.beginPath(); ctx.roundRect(x - tw / 2, y - 32, tw, 14, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(255,205,130,0.55)'; ctx.lineWidth = 0.8; ctx.stroke();
        ctx.fillStyle = '#ffe9bd'; ctx.fillText(name, x, y - 21.5);
      }
    }
    // 副手张西号：开局就在71号站，肩伤未愈，坐在火边养伤（第一天营地只有他和林夜）
    person(cx + 34, cy + 30 + Math.sin(t * 1.4) * 0.7, '#4a4e55', true, 0.8, '张西号');
    ctx.fillStyle = '#e8e2d4';
    ctx.fillRect(cx + 28, cy + 22 + Math.sin(t * 1.4) * 0.7, 11, 3.4); // 肩上绷带
    // 流民：第1天没有，守住第一夜后逐日被火光引来
    var pop = DL.campPopulation(state.day).d2;
    var shown = 0;
    for (var si = 0; si < 4 && shown < pop; si++, shown++) {
      var sa = si / 4 * Math.PI * 2 + 0.55;
      person(cx + Math.cos(sa) * 44, cy + Math.sin(sa) * 41 + Math.sin(t * 1.6 + si) * 0.8,
        robeCols[si], true, sa, names[si]);
    }
    for (var wi = 0; wi < 4 && shown < pop; wi++, shown++) {
      var dir = wi % 2 ? -1 : 1;
      var wr = wi < 2 ? 82 : 120;
      var wa = t * 0.045 * dir * (wi < 2 ? 1.5 : 1) + wi * 1.7;
      person(cx + Math.cos(wa) * wr, cy + Math.sin(wa) * wr * 0.94 + Math.abs(Math.sin(t * 5 + wi * 2)) * -1.6,
        robeCols[4 + wi], false, wa, wi < 2 ? names[4 + wi] : null);
    }
  },

  // 资源点绘制：世界物件 + 采集进度环
  drawNodes: function (ctx, state) {
    var C = DL.CONFIG;
    for (var i = 0; i < state.nodes.length; i++) {
      var n = state.nodes[i];
      var col = C.NODES[n.type].color;
      // 阴影
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(n.x + 3, n.y + 8, 16, 6, 0, 0, Math.PI * 2); ctx.fill();

      if (n.type === 'tree') {
        // 枯树：树干 + 层叠树冠
        ctx.fillStyle = '#3b2c1e';
        ctx.fillRect(n.x - 2.5, n.y - 2, 5, 12);
        ctx.fillStyle = '#3a3428';
        ctx.beginPath(); ctx.arc(n.x - 6, n.y - 10, 10, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(n.x + 6, n.y - 10, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4a4232';
        ctx.beginPath(); ctx.arc(n.x, n.y - 16, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#6b5c40';
        ctx.beginPath(); ctx.arc(n.x - 4, n.y - 20, 6, 0, Math.PI * 2); ctx.fill();
      } else if (n.type === 'stone') {
        // 石块：多边形切面
        ctx.fillStyle = '#4c5666';
        ctx.beginPath();
        ctx.moveTo(n.x - 15, n.y + 6); ctx.lineTo(n.x - 11, n.y - 6);
        ctx.lineTo(n.x - 2, n.y - 13); ctx.lineTo(n.x + 9, n.y - 8);
        ctx.lineTo(n.x + 15, n.y + 3); ctx.lineTo(n.x + 8, n.y + 10);
        ctx.lineTo(n.x - 8, n.y + 11); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#74839a';
        ctx.beginPath();
        ctx.moveTo(n.x - 11, n.y - 6); ctx.lineTo(n.x - 2, n.y - 13);
        ctx.lineTo(n.x + 9, n.y - 8); ctx.lineTo(n.x + 1, n.y - 1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#95a5bd';
        ctx.beginPath();
        ctx.moveTo(n.x - 2, n.y - 13); ctx.lineTo(n.x + 9, n.y - 8); ctx.lineTo(n.x + 1, n.y - 1); ctx.closePath(); ctx.fill();
      } else if (n.type === 'scrap') {
        // 诡石矿簇：红色多面宝石，刻符纹，泛红光（击杀诡物亦掉落）
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var rg = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, 30);
        rg.addColorStop(0, 'rgba(255,70,50,0.28)');
        rg.addColorStop(1, 'rgba(255,70,50,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(n.x - 30, n.y - 30, 60, 60);
        ctx.restore();
        var shards = [[-9, 6, 15, -0.35], [0, 8, 21, 0.05], [9, 6, 14, 0.4], [4, 9, 11, 0.7]];
        for (var q = 0; q < shards.length; q++) {
          var sh = shards[q];
          ctx.save();
          ctx.translate(n.x + sh[0], n.y + sh[1]);
          ctx.rotate(sh[3]);
          ctx.fillStyle = '#7e1d22';
          ctx.beginPath();
          ctx.moveTo(-4.5, 0); ctx.lineTo(0, -sh[2]); ctx.lineTo(4.5, 0); ctx.lineTo(0, 3);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#c9332e';
          ctx.beginPath();
          ctx.moveTo(0, -sh[2]); ctx.lineTo(4.5, 0); ctx.lineTo(0, 3);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = 'rgba(255,150,120,0.85)';
          ctx.beginPath();
          ctx.moveTo(0, -sh[2]); ctx.lineTo(1.8, -sh[2] * 0.45); ctx.lineTo(0, -sh[2] * 0.3);
          ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      } else {
        // 物资箱：木箱 + 铁箍 + 封条 + 里面露出的物资（布包/罐子）
        ctx.fillStyle = '#6b4a2f';
        ctx.fillRect(n.x - 15, n.y - 9, 30, 19);
        ctx.fillStyle = '#7d5836';
        ctx.fillRect(n.x - 15, n.y - 9, 30, 6);
        ctx.strokeStyle = '#43301e'; ctx.lineWidth = 1.6;
        ctx.strokeRect(n.x - 15, n.y - 9, 30, 19);
        ctx.beginPath();
        ctx.moveTo(n.x - 15, n.y - 3); ctx.lineTo(n.x + 15, n.y - 3);
        ctx.moveTo(n.x - 15, n.y + 4); ctx.lineTo(n.x + 15, n.y + 4);
        ctx.stroke();
        // 铁箍
        ctx.fillStyle = '#3c4149';
        ctx.fillRect(n.x - 11, n.y - 9, 3.4, 19);
        ctx.fillRect(n.x + 7.6, n.y - 9, 3.4, 19);
        // 封条 + 锁扣
        ctx.fillStyle = '#e8dcc0';
        ctx.fillRect(n.x - 3, n.y - 9, 6, 12);
        ctx.fillStyle = '#b3232a';
        ctx.beginPath(); ctx.arc(n.x, n.y - 1, 2.6, 0, Math.PI * 2); ctx.fill();
        // 箱顶物资：布包与陶罐
        ctx.fillStyle = '#8a7a52';
        ctx.beginPath(); ctx.ellipse(n.x - 8, n.y - 12, 6, 4.6, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#9a5f3c';
        ctx.beginPath(); ctx.ellipse(n.x + 8, n.y - 12, 4.6, 5.6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#6e4026';
        ctx.fillRect(n.x + 6.2, n.y - 19, 3.6, 3);
        // 金色微光提示可拾取
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var cg = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, 30);
        cg.addColorStop(0, 'rgba(232,180,90,0.20)');
        cg.addColorStop(1, 'rgba(232,180,90,0)');
        ctx.fillStyle = cg;
        ctx.fillRect(n.x - 30, n.y - 30, 60, 60);
        ctx.restore();
      }

      // 采集进度环（剩余量）
      var ratio = n.remain / n.max;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(n.x, n.y, 21, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(n.x, n.y, 21, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio); ctx.stroke();
      // 玩家采集时的高亮脉冲
      if (n.pulse > 0) {
        ctx.strokeStyle = 'rgba(255,220,150,' + (n.pulse * 1.8) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(n.x, n.y, 25 + (0.3 - n.pulse) * 20, 0, Math.PI * 2); ctx.stroke();
      }

      // 物资名称 + 剩余量标签（点之前就知道采什么、还剩多少）
      ctx.font = '600 11px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      var label = C.NODES[n.type].name + ' ×' + n.remain;
      var tw = ctx.measureText ? ctx.measureText(label).width : 44;
      ctx.fillStyle = 'rgba(5,8,14,0.62)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(n.x - tw / 2 - 6, n.y + 22, tw + 12, 16, 8);
      else ctx.rect(n.x - tw / 2 - 6, n.y + 22, tw + 12, 16);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.fillText(label, n.x, n.y + 34);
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
