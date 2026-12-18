// map.js —— 废土地图：真实俯视地面 + 资源点采集 + 雾气/余烬/浮字等氛围特效
window.DL = window.DL || {};

DL.Map = {
  // 每天黎明刷新资源点（木料/石料/废铁），避开核心与彼此
  spawnResources: function (state) {
    var C = DL.CONFIG;
    var defs = ['tree', 'tree', 'tree', 'stone', 'stone', 'scrap', 'scrap', 'scrap'];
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

  addFloat: function (state, x, y, text, color) {
    state.floaters.push({ x: x, y: y, text: text, color: color || '#eaf2fa', life: 0.9, max: 0.9 });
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

  // 白天采集：靠近资源点自动开采
  updateGather: function (state, dt) {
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
      if (d < C.GATHER_RANGE && n.remain > 0) {
        n.pulse = 0.3;
        anyGather = true;
        if (n.cd <= 0) {
          n.cd = C.GATHER_TICK / buffs.gatherMul;
          n.remain -= 1;
          var resName = C.NODES[n.type].name;
          state[n.type === 'tree' ? 'wood' : n.type] += 1;
          this.addFloat(state, n.x + (Math.random() * 16 - 8), n.y - 20, '+1 ' + resName, C.NODES[n.type].color);
          DL.UI.flashResource(state, n.type);
          DL.Audio.gather();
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

  // 地面：真实俯视废墟 + 昼夜环境色调（nightBlend 0=白昼 1=深夜，平滑过渡）
  drawGround: function (ctx, state) {
    var C = DL.CONFIG;
    var img = DL.Assets.img.terrain;
    if (img) {
      ctx.drawImage(img, 0, 0, C.WORLD_W, C.WORLD_H);
    } else {
      ctx.fillStyle = '#12161e';
      ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    }
    var nb = state.nightBlend || 0;
    // 白昼：清冷晨光；入夜：压暗并偏冷蓝
    ctx.fillStyle = 'rgba(64,82,110,' + (0.16 - nb * 0.10) + ')';
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    if (nb > 0.01) {
      ctx.fillStyle = 'rgba(3,6,16,' + (nb * 0.52) + ')';
      ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
    }
    // 左上冷月光晕
    var g = ctx.createRadialGradient(C.WORLD_W * 0.15, 0, 0, C.WORLD_W * 0.15, 0, C.WORLD_H * 1.2);
    g.addColorStop(0, 'rgba(120,150,200,' + (0.10 - nb * 0.04) + ')');
    g.addColorStop(1, 'rgba(120,150,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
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
        ctx.fillStyle = '#1f3d2c';
        ctx.beginPath(); ctx.arc(n.x - 6, n.y - 10, 10, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(n.x + 6, n.y - 10, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#2e5c41';
        ctx.beginPath(); ctx.arc(n.x, n.y - 16, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#48815b';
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
      } else {
        // 废铁堆：半埋的锈蚀车壳
        ctx.save();
        ctx.translate(n.x, n.y);
        ctx.rotate(-0.25);
        ctx.fillStyle = '#5e3f28';
        ctx.beginPath();
        ctx.moveTo(-17, 4); ctx.lineTo(-13, -6); ctx.lineTo(4, -9);
        ctx.lineTo(15, -4); ctx.lineTo(17, 5); ctx.lineTo(-15, 8); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#8a5a33';
        ctx.beginPath();
        ctx.moveTo(-11, -6); ctx.lineTo(2, -8); ctx.lineTo(6, -1); ctx.lineTo(-9, 1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2f2a26';
        ctx.beginPath(); ctx.arc(-9, 7, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(10, 6, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(160,170,185,0.55)';
        ctx.fillRect(8, -7, 6, 4);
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
    }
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
    // 粒子（余烬/火花）
    for (i = 0; i < state.particles.length; i++) {
      var p = state.particles[i];
      var a = Math.max(0, Math.min(1, p.life / p.max));
      ctx.globalAlpha = p.kind === 'ember' ? a * 0.75 * (0.4 + 0.6 * Math.abs(Math.sin(t * 2 + i))) : a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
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
