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
    var defs = ['tree', 'tree', 'tree', 'tree', 'stone', 'stone', 'stone', 'crate', 'crate', 'crate'];
    var extra = rng();
    if (extra < 0.3) defs.push('crate');
    else if (extra < 0.55) defs.push('tree');
    else if (extra < 0.75) defs.push('stone');
    if ((state.campTier || 1) >= 3) defs.push(rng() < 0.5 ? 'tree' : 'crate'); // 村落起多一处资源
    if ((state.campTier || 1) >= 5) defs.push('stone');

    // 罩外下界随营地等级同步：护罩长大了资源必须跟着往外让，
    // 否则村落/城镇/巨城会把树石刷进光圈里。
    var shieldR = DL.Base.shieldRadius(state);
    var minD = shieldR + 48;
    // 上界受 y 轴 0.72 压缩限制：d*0.72 不能顶到地图边（900/2-52 ≈ 398）
    var maxD = 560;
    if (maxD < minD + 70) maxD = minD + 70;   // 极端等级兜底

    state.nodes = [];
    for (var i = 0; i < defs.length; i++) {
      var type = defs[i], x = 0, y = 0, ok = false;
      for (var t = 0; t < 80 && !ok; t++) {
        var a = rng() * Math.PI * 2;
        var d = minD + rng() * (maxD - minD);
        x = C.CORE_X + Math.cos(a) * d;
        y = C.CORE_Y + Math.sin(a) * d * 0.72;
        if (x < 52 || x > C.WORLD_W - 52 || y < 52 || y > C.WORLD_H - 52) continue;
        // 用椭圆判定：护罩绘制是 ellipse(R, R*0.94)，圆判定会在南北方向漏判
        var ex = (x - C.CORE_X) / (shieldR + 24);
        var ey = (y - C.CORE_Y) / ((shieldR + 24) * 0.94);
        if (ex * ex + ey * ey < 1) continue;
        ok = true;
        for (var j = 0; j < state.nodes.length; j++) {
          if (Math.hypot(x - state.nodes[j].x, y - state.nodes[j].y) < 86) { ok = false; break; }
        }
      }
      var rich = rng() < 0.22;
      var amount = Math.round(C.NODES[type].amount * (rich ? 1.75 : (0.85 + rng() * 0.4)));
      state.nodes.push({
        type: type, x: x, y: y, rich: rich,
        remain: amount, max: amount, cd: 0, pulse: 0
      });
    }
  },

  // 随机地貌装饰（同世界种子固定：枯树/巨石/残垣/兽骨/雪丘，罩外散布）
  genDecor: function (state) {
    if (state.decor && state.decorSeed === state.worldSeed) return;
    var C = DL.CONFIG;
    var rng = DL.makeRng((state.worldSeed || 1) ^ 0x5f3759df);
    var kinds = ['deadtree', 'rock', 'ruin', 'bones', 'drift', 'deadtree', 'rock'];
    state.decor = [];
    for (var i = 0; i < 34; i++) {
      var a = rng() * Math.PI * 2;
      var d = 330 + rng() * 430;
      var x = C.CORE_X + Math.cos(a) * d;
      var y = C.CORE_Y + Math.sin(a) * d * 0.72;
      if (x < 40 || x > C.WORLD_W - 40 || y < 70 || y > C.WORLD_H - 40) continue;
      state.decor.push({ kind: kinds[Math.floor(rng() * kinds.length)],
        x: x, y: y, s: 0.75 + rng() * 0.9, rot: rng() * Math.PI * 2, seed: rng() * 10 });
    }
    state.decorSeed = state.worldSeed;
  },

  drawDecor: function (ctx, state) {
    if (!state.decor) return;
    var nb = state.nightBlend || 0;
    for (var i = 0; i < state.decor.length; i++) {
      var d = state.decor[i];
      ctx.save(); ctx.translate(d.x, d.y); ctx.scale(d.s, d.s);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(3, 7, 17, 5.5, 0, 0, Math.PI * 2); ctx.fill();
      if (d.kind === 'deadtree') {
        ctx.strokeStyle = 'rgba(38,30,24,' + (0.95 - nb * 0.25) + ')';
        ctx.lineCap = 'round';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(0, 8); ctx.quadraticCurveTo(-2, -14, 2, -30); ctx.stroke();
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, -16); ctx.quadraticCurveTo(-13, -24, -19, -36);
        ctx.moveTo(1, -22); ctx.quadraticCurveTo(12, -30, 17, -42);
        ctx.moveTo(2, -29); ctx.quadraticCurveTo(-4, -40, -9, -48);
        ctx.moveTo(-13, -27); ctx.lineTo(-20, -30);
        ctx.moveTo(11, -33); ctx.lineTo(19, -34);
        ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = 'rgba(226,234,240,' + (0.55 - nb * 0.2) + ')';
        ctx.beginPath(); ctx.ellipse(-2, 7, 15, 4.2, 0, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 'rock') {
        var rg = ctx.createLinearGradient(-18, -16, 18, 10);
        rg.addColorStop(0, '#77859a'); rg.addColorStop(0.55, '#4c5766'); rg.addColorStop(1, '#323b47');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(-19, 8); ctx.lineTo(-14, -9); ctx.lineTo(-3, -19); ctx.lineTo(11, -14);
        ctx.lineTo(19, 2); ctx.lineTo(12, 9); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(18,22,28,0.7)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.strokeStyle = 'rgba(215,228,240,0.4)';
        ctx.beginPath(); ctx.moveTo(-14, -9); ctx.lineTo(-3, -19); ctx.lineTo(11, -14); ctx.stroke();
        ctx.fillStyle = 'rgba(232,242,250,' + (0.8 - nb * 0.25) + ')';
        ctx.beginPath(); ctx.ellipse(-3, -17.5, 9, 3.4, -0.12, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 'ruin') {
        ctx.fillStyle = '#4c4438';
        ctx.fillRect(-20, -6, 40, 14);
        ctx.fillStyle = '#5d5342';
        ctx.fillRect(-20, -16, 13, 12); ctx.fillRect(8, -22, 12, 18);
        ctx.strokeStyle = 'rgba(24,20,14,0.75)'; ctx.lineWidth = 1.1;
        for (var rb = 0; rb < 4; rb++) {
          ctx.beginPath(); ctx.moveTo(-20, -2 + rb * 4); ctx.lineTo(20, -2 + rb * 4); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(-7, -6); ctx.lineTo(-7, 8); ctx.moveTo(8, -22); ctx.lineTo(8, 8); ctx.stroke();
        ctx.fillStyle = 'rgba(232,242,250,' + (0.75 - nb * 0.25) + ')';
        ctx.fillRect(-21, -18.5, 15, 3); ctx.fillRect(7, -24.5, 14, 3);
        ctx.fillStyle = 'rgba(255,176,90,' + (0.25 + nb * 0.5) + ')';
        ctx.fillRect(11, -14, 5, 7);
      } else if (d.kind === 'bones') {
        ctx.strokeStyle = 'rgba(222,212,188,' + (0.92 - nb * 0.2) + ')';
        ctx.lineWidth = 3; ctx.lineCap = 'round';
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
      } else { // drift 雪丘
        var dg = ctx.createRadialGradient(-6, -4, 2, 0, 2, 30);
        dg.addColorStop(0, 'rgba(238,246,252,' + (0.85 - nb * 0.3) + ')');
        dg.addColorStop(1, 'rgba(190,205,220,' + (0.25 - nb * 0.1) + ')');
        ctx.fillStyle = dg;
        ctx.beginPath(); ctx.ellipse(0, 2, 29, 10.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 - nb * 0.2) + ')'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(-4, -1, 17, 5.5, -0.08, Math.PI * 1.05, Math.PI * 1.8); ctx.stroke();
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
          n.cd = (C.NODES[n.type].tick || C.GATHER_TICK) / buffs.gatherMul / DL.weatherMods(state).gather / (1 + DL.Base.countType(state, 'warehouse') * 0.08);
          n.remain -= 1;
          // 入账：物资箱轮流开出木材/石料/诡石，其余按配置 res 字段
          var resField = C.NODES[n.type].res;
          var resName = C.NODES[n.type].name;
          if (resField === 'mixed') {
            var cycle = [['wood', '木材', '#6fbf7f'], ['wood', '木材', '#6fbf7f'],
              ['stone', '石料', '#9fb0c6'], ['scrap', '诡石', '#ff5a4e']];
            var got = cycle[(n.max - n.remain - 1) % 4];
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
    // 石板路：南门 → 祭坛的踏石 + 环祭坛小径
    for (i = 0; i < 11; i++) {
      var py2 = C.CORE_Y + 52 + i * 26;
      var px2 = C.CORE_X + Math.sin(i * 1.15) * 9;
      ctx.fillStyle = 'rgba(104,110,118,' + (0.75 - nb * 0.3) + ')';
      ctx.beginPath(); ctx.ellipse(px2, py2, 15 - i * 0.5, 6.5, Math.sin(i) * 0.14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(205,216,226,' + (0.28 - nb * 0.1) + ')';
      ctx.beginPath(); ctx.ellipse(px2 - 4, py2 - 2, 7, 2.6, -0.2, 0, Math.PI * 2); ctx.fill();
    }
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
    // 天色渐变（与时钟配套）：清晨暖粉/正午青白/黄昏橙红压暗
    var sky = this.skyPhase(state);
    if (state.phase === 'day') {
      var skyCol = { dawn: '255,166,110', morning: '214,226,238', noon: '224,236,248',
        afternoon: '240,205,150', dusk: '255,112,58' }[sky.tint] || '214,226,238';
      var skyA = sky.tint === 'dusk' ? 0.20 : (sky.tint === 'dawn' ? 0.14 : 0.08);
      var sg = ctx.createLinearGradient(0, 0, 0, C.WORLD_H);
      sg.addColorStop(0, 'rgba(' + skyCol + ',' + skyA + ')');
      sg.addColorStop(0.55, 'rgba(' + skyCol + ',' + skyA * 0.35 + ')');
      sg.addColorStop(1, 'rgba(20,14,8,' + (sky.tint === 'dusk' ? 0.22 : 0.05) + ')');
      ctx.fillStyle = sg; ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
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
      ctx.beginPath(); ctx.moveTo(-31, -16); ctx.lineTo(31, -16); ctx.lineTo(24, 0); ctx.lineTo(-24, 0); ctx.closePath(); ctx.fill();
      var roofG2 = ctx.createLinearGradient(0, 0, 0, 17);
      roofG2.addColorStop(0, '#86683a'); roofG2.addColorStop(1, '#5f4826');
      ctx.fillStyle = roofG2;
      ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.lineTo(31, 17); ctx.lineTo(-31, 17); ctx.closePath(); ctx.fill();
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
      var tentG = ctx.createRadialGradient(-8, -9, 2, 0, 0, 25);
      tentG.addColorStop(0, '#b3a184'); tentG.addColorStop(0.55, '#9a8a72'); tentG.addColorStop(1, '#6e5f49');
      ctx.fillStyle = tentG;
      ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(70,58,40,0.35)';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 23, 0.4, 2.4); ctx.closePath(); ctx.fill();
      // 帆布补丁 + 缝线
      ctx.fillStyle = '#7a6a52'; ctx.fillRect(7, -14, 9, 8);
      ctx.strokeStyle = 'rgba(50,40,26,0.8)'; ctx.lineWidth = 0.9; ctx.setLineDash([2.4, 2]);
      ctx.strokeRect(7, -14, 9, 8); ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,240,210,0.28)';
      ctx.beginPath(); ctx.arc(0, 0, 15, Math.PI * 1.05, Math.PI * 1.65); ctx.stroke();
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
        ctx.strokeStyle = 'rgba(46,30,16,0.65)'; ctx.lineWidth = 0.9;
        ctx.beginPath();
        for (var bv = -2; bv <= 2; bv++) {
          ctx.moveTo(x + o[0] + bv * 3.4, y + o[1] - 7.6);
          ctx.quadraticCurveTo(x + o[0] + bv * 3.9, y + o[1], x + o[0] + bv * 3.4, y + o[1] + 7.6);
        }
        ctx.stroke();
        ctx.strokeStyle = '#2e333b'; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.arc(x + o[0], y + o[1], 6.8, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(x + o[0], y + o[1], 3.6, 0, Math.PI * 2); ctx.stroke();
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
    var outside = [[90, 90, 1.15], [250, 60, 0.9], [1040, 76, 1.2], [1180, 190, 0.95], [80, 560, 1.05], [210, 650, 0.85], [1110, 620, 1.1], [1210, 470, 0.9], [440, 56, 0.75], [850, 660, 0.8], [70, 300, 0.9], [1220, 300, 0.85]];
    for (var oi = 0; oi < outside.length; oi++) deadTree(outside[oi][0], outside[oi][1], outside[oi][2]);
    ctx.fillStyle = 'rgba(210,220,230,' + (0.13 - nb * 0.05) + ')';
    [[160, 230, 52], [1100, 320, 60], [330, 630, 46], [950, 120, 50], [120, 430, 42], [1150, 540, 46]].forEach(function (m) {
      ctx.beginPath(); ctx.ellipse(m[0], m[1], m[2], m[2] * 0.34, 0.2, 0, Math.PI * 2); ctx.fill();
    });
    // 残垣断墙（左上/右下）
    ctx.fillStyle = 'rgba(84,90,100,' + (0.85 - nb * 0.3) + ')';
    [[280, 120, 0.4], [990, 600, -0.5]].forEach(function (w) {
      ctx.save(); ctx.translate(w[0], w[1]); ctx.rotate(w[2]);
      for (var bi = 0; bi < 5; bi++) ctx.fillRect(-34 + bi * 14, -7 - (bi % 3) * 4, 12, 14 + (bi % 3) * 4);
      ctx.restore();
    });
    // ---- 营地建筑群（槽位夹角环） ----
    var R = 134;  // 内圈生活建筑（防御工事在外圈208，核心居中；地图扩大）
    function at(deg, r) { var a = deg * Math.PI / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.94]; }
    var p;
    p = at(-112, R); hut(p[0], p[1], 1.0, 0.35);
    p = at(-68, R); hut(p[0], p[1], 0.92, -0.3);
    p = at(-158, R); tent(p[0], p[1], 1.0, 0.8);
    p = at(-22, R); tent(p[0], p[1], 0.95, -0.7);
    p = at(158, R); hut(p[0], p[1], 0.86, 0.9);
    p = at(22, R); woodpile(p[0], p[1], 0.4);
    p = at(112, R - 6); cart(p[0], p[1], 2.5);
    p = at(68, R - 4); well(p[0], p[1]);
    p = at(-90, R + 2); rack(p[0] + 34, p[1] + 6, 0.15);
    p = at(180, R - 18); barrels(p[0], p[1]);
    p = at(0, R - 20); barrels(p[0], p[1] - 14);
    // 灯笼柱：南门两侧 + 环内四点
    lanternPost(cx - 26, cy + 138); lanternPost(cx + 26, cy + 138);
    [[-45, 132], [45, 132], [-135, 132], [135, 132]].forEach(function (lp) {
      var q = at(lp[0], lp[1]); lanternPost(q[0], q[1]);
    });
    // 旗帜：营地四角
    [[-122, -104], [122, -104], [-122, 96], [122, 96]].forEach(function (fp, fi) {
      flag(cx + fp[0], cy + fp[1], fi * 1.3);
    });
    // ---- 流民小人：围火而坐 + 环营走动（2D 不显示名字，画面简洁；3D 才有名字牌） ----
    var robeCols = ['#c96a2b', '#4a5a6e', '#7a6a4a', '#5c4a3a', '#6e5a3a', '#4a4e3a', '#5a4a6e', '#3a4a5c'];
    function person(x, y, col, seated, faceA, variant) {
      // 流民 v4.5：每人独立发型/肤色/配饰/动作（织补婆婆头巾、老账房须、
      // 小孩短发、伤员绷带、搬柴背篓、巡营斗笠…），2D 不显示名字靠形象辨认
      var v = variant || 0;
      var skins = ['#e0b48c', '#c98f5f', '#eec39b', '#d9a878', '#c98f5f', '#e0b48c', '#b57e52', '#eec39b'];
      var skin = skins[v % skins.length];
      var walkPh = Math.sin(t * 7 + v * 2.1);
      shadow(x, y + 5, 9.5, 3.4);
      ctx.save(); ctx.translate(x, y);
      var flipP = Math.cos(faceA || 0) < -0.2 ? -1 : 1;
      ctx.scale(flipP, 1);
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
      } else {
        ctx.fillStyle = '#3a2f22';
        ctx.beginPath(); ctx.ellipse(-4.4, 8, 4.6, 2.4, 0.35, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(4.4, 8, 4.6, 2.4, -0.35, 0, Math.PI * 2); ctx.fill();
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
      // 手臂（坐时伸向篝火取暖，走时摆动）+ 手
      var armSw = seated ? Math.sin(t * 1.7 + v) * 0.7 : walkPh * 2.6;
      ctx.strokeStyle = col; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
      ctx.beginPath();
      if (seated) {
        ctx.moveTo(-4.6, topY + 3.4); ctx.quadraticCurveTo(-6.4, 1.5, -3.4, 4.6 + armSw * 0.4);
        ctx.moveTo(4.6, topY + 3.4); ctx.quadraticCurveTo(6.6, 1.5, 3.8, 4.6 - armSw * 0.4);
      } else {
        ctx.moveTo(-4.8, topY + 3.4); ctx.lineTo(-6.6, 1 + armSw);
        ctx.moveTo(4.8, topY + 3.4); ctx.lineTo(6.6, 1 - armSw);
      }
      ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = skin;
      var handY = seated ? 5.2 : 1.8;
      ctx.beginPath(); ctx.arc(seated ? -3.2 : -6.6, handY + (seated ? armSw * 0.4 : armSw), 1.9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(seated ? 4 : 6.6, handY + (seated ? -armSw * 0.4 : -armSw), 1.9, 0, Math.PI * 2); ctx.fill();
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
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.ellipse(0.4, headY, 4.6, 5.2, 0, 0, Math.PI * 2); ctx.fill();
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
        ctx.beginPath(); ctx.arc(0, headY - 1.6, 4.7, Math.PI, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = hair; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0.4, headY - 6); ctx.quadraticCurveTo(1.8, headY - 8.6, 3.4, headY - 8); ctx.stroke();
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
    var shown = 0;
    for (var si = 0; si < 4 && shown < pop; si++, shown++) {
      var sa = si / 4 * Math.PI * 2 + 0.55;
      person(cx + Math.cos(sa) * 44, cy + Math.sin(sa) * 41 + Math.sin(t * 1.6 + si) * 0.8,
        robeCols[si], true, sa, si);
    }
    for (var wi = 0; wi < 4 && shown < pop; wi++, shown++) {
      var dir = wi % 2 ? -1 : 1;
      var wr = wi < 2 ? 72 : 98;
      var wa = t * 0.045 * dir * (wi < 2 ? 1.5 : 1) + wi * 1.7;
      person(cx + Math.cos(wa) * wr, cy + Math.sin(wa) * wr * 0.94 + Math.abs(Math.sin(t * 5 + wi * 2)) * -1.6,
        robeCols[4 + wi], false, wa, 4 + wi);
    }
  },

  // 副手张西号专属模型（2D 不显示名字，靠绷带/短须/长刀/暖色光圈辨认）
  drawZhang: function (ctx, state) {
    var z = state.zhang;
    if (!z) return;
    var t = state.time || 0;
    var seated = z.mode === 'rest';
    var bob = z.moving ? Math.abs(Math.sin(t * 9)) * -2.2 : Math.sin(t * 1.8) * 0.7;
    // 脚下暖色辨认圈
    ctx.strokeStyle = 'rgba(255,205,130,' + (0.4 + 0.18 * Math.sin(t * 3)) + ')';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(z.x, z.y + 11, 15, 5.4, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(z.x + 2, z.y + 11, 12, 4.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(z.x, z.y + bob);
    var flip = (z.faceX || 1) < 0 ? -1 : 1;
    ctx.scale(flip * 1.28, 1.28);
    if (seated) { // 养伤：盘坐 + 原木靠背
      ctx.fillStyle = '#5c3d20';
      ctx.beginPath(); ctx.ellipse(0, 8.5, 13, 4.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c9a876';
      ctx.beginPath(); ctx.ellipse(12.4, 8.5, 2.6, 3.8, 0, 0, Math.PI * 2); ctx.fill();
    }
    // 腿与靴（站立行走交替，坐时盘腿）
    if (!seated) {
      var zSwing = z.moving ? Math.sin(t * 9) * 3.6 : 0;
      ctx.strokeStyle = '#2c2c30'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.6, 6); ctx.lineTo(-3.4 + zSwing, 12.6);
      ctx.moveTo(2.8, 6); ctx.lineTo(3.6 - zSwing, 12.6);
      ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = '#1a120a';
      ctx.beginPath(); ctx.ellipse(-3 + zSwing, 13.4, 3.4, 1.7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(4 - zSwing, 13.4, 3.4, 1.7, 0, 0, Math.PI * 2); ctx.fill();
      // 绑腿
      ctx.strokeStyle = 'rgba(200,180,140,0.65)'; ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-4.4 + zSwing, 10.6); ctx.lineTo(-2.2 + zSwing, 11.8);
      ctx.moveTo(2.6 - zSwing, 10.6); ctx.lineTo(4.8 - zSwing, 11.8);
      ctx.stroke();
    }
    // 灰袍（明暗+衣纹）
    var robeG = ctx.createLinearGradient(-8, 0, 8, 0);
    robeG.addColorStop(0, '#5d646e'); robeG.addColorStop(0.55, '#454b54'); robeG.addColorStop(1, '#2e333b');
    ctx.fillStyle = robeG;
    ctx.beginPath();
    ctx.moveTo(0, seated ? -7 : -10);
    ctx.lineTo(8, 9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-2.8, seated ? -4 : -7); ctx.lineTo(-4.4, 8);
    ctx.moveTo(3, seated ? -4 : -7); ctx.lineTo(4.6, 8); ctx.stroke();
    // 交领内衬 + 肩甲（旧铁）+ 手臂
    ctx.strokeStyle = 'rgba(235,225,200,0.8)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-3.6, seated ? -6.4 : -9.4); ctx.lineTo(0.8, seated ? -1.4 : -4.4);
    ctx.moveTo(3.8, seated ? -6.4 : -9.4); ctx.lineTo(0.8, seated ? -1.4 : -4.4);
    ctx.stroke();
    ctx.fillStyle = '#3c4149';
    ctx.beginPath(); ctx.ellipse(-7.4, seated ? -4.6 : -7.6, 4.2, 3, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(7.4, seated ? -4.6 : -7.6, 4.2, 3, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(220,230,240,0.4)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(-7.4, seated ? -5.4 : -8.4, 3.8, 2.2, -0.5, Math.PI, Math.PI * 2); ctx.stroke();
    var zArm = z.moving ? Math.sin(t * 9) * 2.6 : Math.sin(t * 1.8) * 0.8;
    ctx.strokeStyle = '#454b54'; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7, seated ? -4 : -7);
    ctx.lineTo(-9.6, (seated ? 2.6 : 1.6) + zArm);
    ctx.stroke(); ctx.lineCap = 'butt';
    ctx.fillStyle = '#d9a878';
    ctx.beginPath(); ctx.arc(-9.6, (seated ? 3.4 : 2.4) + zArm, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a2118'; ctx.fillRect(-5.4, 2.2, 10.8, 2.1);   // 腰带
    ctx.fillStyle = '#8a6a34'; ctx.fillRect(-1.6, 2.6, 3.2, 1.4);     // 铜扣
    // 刀鞘（腰侧）
    ctx.save(); ctx.rotate(0.5);
    ctx.fillStyle = '#33241a'; ctx.fillRect(-11.5, 1.5, 3, 10);
    ctx.fillStyle = '#8a6a34'; ctx.fillRect(-11.5, 1.5, 3, 1.6);
    ctx.restore();
    // 绷带斜挎（标志）
    ctx.save(); ctx.rotate(-0.62);
    ctx.fillStyle = '#ece4d2'; ctx.fillRect(-9, -3.4, 18, 4.6);
    ctx.fillStyle = 'rgba(180,60,50,0.55)'; ctx.fillRect(1.5, -3.4, 3.4, 4.6);
    ctx.strokeStyle = 'rgba(150,138,112,0.8)'; ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-6, -3.4); ctx.lineTo(-6, 1.2); ctx.moveTo(-2.6, -3.4); ctx.lineTo(-2.6, 1.2);
    ctx.moveTo(5.4, -3.4); ctx.lineTo(5.4, 1.2);
    ctx.stroke();
    ctx.restore();
    // 头 + 短须 + 发髻
    ctx.fillStyle = '#d9a878';
    ctx.beginPath(); ctx.arc(0, seated ? -11 : -14, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#241c14';
    ctx.beginPath(); ctx.arc(0, (seated ? -12.8 : -15.8), 4.2, Math.PI, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, (seated ? -16.4 : -19.4), 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); // 短须
    ctx.moveTo(-3.4, seated ? -8.6 : -11.6);
    ctx.quadraticCurveTo(0, seated ? -4.6 : -7.6, 3.4, seated ? -8.6 : -11.6);
    ctx.quadraticCurveTo(0, seated ? -7 : -10, -3.4, seated ? -8.6 : -11.6);
    ctx.fill();
    // 眼/浓眉/鼻（忠厚脸）
    ctx.fillStyle = '#241a12';
    ctx.beginPath(); ctx.ellipse(2.9, seated ? -11.2 : -14.2, 0.85, 1.15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#241c14'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(1.2, seated ? -13 : -16); ctx.lineTo(4.6, seated ? -12.7 : -15.7); ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = 'rgba(160,105,65,0.5)';
    ctx.beginPath(); ctx.ellipse(4.3, seated ? -9.6 : -12.6, 1.1, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    // 长刀（守夜/跟随握刀，养伤插地）
    if (seated) {
      ctx.strokeStyle = '#b8c2cc'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(11, 10); ctx.lineTo(13.5, -8); ctx.stroke();
      ctx.strokeStyle = '#43301e'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(13.5, -8); ctx.lineTo(14.6, -12); ctx.stroke();
      ctx.lineCap = 'butt';
    } else {
      ctx.strokeStyle = '#d6dee6'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(6.5, 1); ctx.lineTo(15.5, -7.5); ctx.stroke();
      ctx.strokeStyle = '#43301e'; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(4.2, 3.4); ctx.lineTo(6.5, 1); ctx.stroke();
      ctx.lineCap = 'butt';
    }
    ctx.restore();
  },


  // 伪人访客：蹲在火边，破绽藏在细节里（影子/眼睛/白气/话术）
  drawVisitor: function (ctx, state) {
    var v = state.visitor;
    if (!v || state.phase !== 'day') return;
    var C = DL.CONFIG, t = state.time;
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
    ctx.save(); ctx.translate(v.x, v.y);
    var robeG = ctx.createLinearGradient(0, -16, 0, 12);
    robeG.addColorStop(0, '#6a6258'); robeG.addColorStop(0.55, '#4e4840'); robeG.addColorStop(1, '#332e28');
    ctx.fillStyle = robeG;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.quadraticCurveTo(10, -8, 11, 8);
    ctx.quadraticCurveTo(0, 13, -11, 8);
    ctx.quadraticCurveTo(-10, -8, 0, -13);
    ctx.fill();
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
        // 雪松：粗树干树皮纹+根 + 三层针叶簇（笔触）+ 积雪
        ctx.fillStyle = 'rgba(210,220,230,0.35)';
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 9, 17, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3b2c1e';
        ctx.beginPath();
        ctx.moveTo(n.x - 3.6, n.y + 11); ctx.lineTo(n.x - 1.8, n.y - 8);
        ctx.lineTo(n.x + 1.8, n.y - 8); ctx.lineTo(n.x + 3.6, n.y + 11);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(18,12,7,0.8)'; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(n.x - 1.4, n.y + 10); ctx.quadraticCurveTo(n.x - 0.6, n.y, n.x - 1, n.y - 7);
        ctx.moveTo(n.x + 1.5, n.y + 10); ctx.quadraticCurveTo(n.x + 0.8, n.y + 1, n.x + 1.1, n.y - 7);
        ctx.moveTo(n.x - 3, n.y + 11); ctx.lineTo(n.x - 8, n.y + 13);
        ctx.moveTo(n.x + 3, n.y + 11); ctx.lineTo(n.x + 8.5, n.y + 13);
        ctx.stroke();
        var tiers = [[0, -26, 11], [0, -17, 15], [0, -8, 18]];
        for (var tr = 0; tr < tiers.length; tr++) {
          var tcx = n.x + tiers[tr][0], tcy = n.y + tiers[tr][1], twd = tiers[tr][2];
          var tg = ctx.createLinearGradient(tcx - twd, tcy, tcx + twd, tcy);
          tg.addColorStop(0, '#2c4034'); tg.addColorStop(0.45, '#3d5a44'); tg.addColorStop(1, '#223329');
          ctx.fillStyle = tg;
          ctx.beginPath();
          ctx.moveTo(tcx, tcy - 10);
          ctx.quadraticCurveTo(tcx + twd * 0.7, tcy - 2, tcx + twd, tcy + 6);
          ctx.quadraticCurveTo(tcx + twd * 0.4, tcy + 3, tcx, tcy + 7);
          ctx.quadraticCurveTo(tcx - twd * 0.4, tcy + 3, tcx - twd, tcy + 6);
          ctx.quadraticCurveTo(tcx - twd * 0.7, tcy - 2, tcx, tcy - 10);
          ctx.closePath(); ctx.fill();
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
          ctx.strokeStyle = 'rgba(232,242,250,0.75)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tcx - twd * 0.62, tcy - 3.5);
          ctx.quadraticCurveTo(tcx - twd * 0.2, tcy - 8.5, tcx + twd * 0.34, tcy - 6.5);
          ctx.stroke(); ctx.lineCap = 'butt';
        }
      } else if (n.type === 'stone') {
        // 石堆：三块切面岩（渐变+裂纹+苔藓+雪帽+碎石）
        ctx.fillStyle = 'rgba(210,220,230,0.3)';
        ctx.beginPath(); ctx.ellipse(n.x, n.y + 10, 19, 5.5, 0, 0, Math.PI * 2); ctx.fill();
        var rocks = [[-10, 5, 11], [9, 6, 9], [0, -2, 15]];
        for (var rk = 0; rk < rocks.length; rk++) {
          var rx = n.x + rocks[rk][0], ry = n.y + rocks[rk][1], rr = rocks[rk][2];
          var rg2 = ctx.createLinearGradient(rx - rr, ry - rr, rx + rr, ry + rr);
          rg2.addColorStop(0, '#7d8ca0'); rg2.addColorStop(0.5, '#556274'); rg2.addColorStop(1, '#39424f');
          ctx.fillStyle = rg2;
          ctx.beginPath();
          ctx.moveTo(rx - rr, ry + rr * 0.55); ctx.lineTo(rx - rr * 0.72, ry - rr * 0.4);
          ctx.lineTo(rx - rr * 0.12, ry - rr * 0.92); ctx.lineTo(rx + rr * 0.62, ry - rr * 0.55);
          ctx.lineTo(rx + rr, ry + rr * 0.2); ctx.lineTo(rx + rr * 0.52, ry + rr * 0.72);
          ctx.lineTo(rx - rr * 0.5, ry + rr * 0.78);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = 'rgba(196,210,226,0.5)';
          ctx.beginPath();
          ctx.moveTo(rx - rr * 0.72, ry - rr * 0.4); ctx.lineTo(rx - rr * 0.12, ry - rr * 0.92);
          ctx.lineTo(rx + rr * 0.62, ry - rr * 0.55); ctx.lineTo(rx + rr * 0.05, ry - rr * 0.05);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(24,30,40,0.65)'; ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(rx - rr * 0.3, ry - rr * 0.5); ctx.lineTo(rx - rr * 0.05, ry);
          ctx.lineTo(rx - rr * 0.34, ry + rr * 0.45);
          ctx.moveTo(rx + rr * 0.42, ry - rr * 0.2); ctx.lineTo(rx + rr * 0.2, ry + rr * 0.3);
          ctx.stroke();
          ctx.fillStyle = 'rgba(96,124,84,0.55)';
          ctx.beginPath(); ctx.ellipse(rx - rr * 0.45, ry + rr * 0.42, rr * 0.34, rr * 0.16, 0.4, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(238,246,252,0.85)';
          ctx.beginPath(); ctx.ellipse(rx - rr * 0.08, ry - rr * 0.82, rr * 0.42, rr * 0.17, -0.15, 0, Math.PI * 2); ctx.fill();
        }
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
          ctx.closePath(); ctx.fill();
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
        ctx.strokeStyle = '#33241a'; ctx.lineWidth = 1.6;
        ctx.strokeRect(n.x - 15, n.y - 6, 29, 17);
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
      ctx.font = '600 10px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      var label = (n.rich ? '富集·' : '') + C.NODES[n.type].name + ' ×' + n.remain;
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
