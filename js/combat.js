// combat.js —— 夜晚尸潮：波次生成、怪物行进/攻击、玩家协防、弹道与怪物渲染
window.DL = window.DL || {};

DL.Combat = {
  // 入夜：按天数生成来袭名单
  startNight: function (state) {
    var list = DL.waveForDay(state.day);
    state.wave = {
      queue: list,
      total: list.length,
      spawned: 0,
      cd: 0.7,
      interval: Math.max(0.55, 1.5 - state.day * 0.1)
    };
    state.enemies = [];
    state.phase = 'night';
    return list.length;
  },

  addTracer: function (state, x1, y1, x2, y2, color) {
    state.tracers.push({ x1: x1, y1: y1, x2: x2, y2: y2, color: color || '#ffd58a', life: 0.12, max: 0.12 });
    if (state.tracers.length > 60) state.tracers.shift();
  },

  spawnEnemy: function (state) {
    var C = DL.CONFIG;
    var w = state.wave;
    var type = w.queue[w.spawned];
    var st = DL.enemyStats(type, state.day);
    var edge = Math.floor(Math.random() * 4), x, y, pad = st.r + 6;
    if (edge === 0) { x = Math.random() * C.WORLD_W; y = -pad; }
    else if (edge === 1) { x = Math.random() * C.WORLD_W; y = C.WORLD_H + pad; }
    else if (edge === 2) { x = -pad; y = Math.random() * C.WORLD_H; }
    else { x = C.WORLD_W + pad; y = Math.random() * C.WORLD_H; }
    state.enemies.push({
      type: type, name: st.name, color: st.color,
      x: x, y: y, hp: st.hp, maxHp: st.hp,
      speed: st.speed, dmg: st.dmg, r: st.r, cd: st.cd,
      atkCd: 0, hit: 0, angle: 0, bob: Math.random() * 6
    });
    w.spawned++;
    if (type === 'boss') {
      DL.Game.banner('巨像王 · 苏醒', '它来了。守住核心。', 'danger');
      state.shake = 0.6;
      DL.Audio.hero();
    }
  },

  damageEnemy: function (state, enemy, dmg) {
    enemy.hp -= dmg;
    enemy.hit = 0.12;
    if (enemy.hp <= 0) {
      var idx = state.enemies.indexOf(enemy);
      if (idx >= 0) {
        state.enemies.splice(idx, 1);
        state.kills++;
        DL.Map.addSparks(state, enemy.x, enemy.y, enemy.color, enemy.type === 'boss' ? 26 : 7);
        if (enemy.type === 'boss' || enemy.type === 'brute') {
          DL.Map.addFloat(state, enemy.x, enemy.y - 20, enemy.name + ' 倒下了', '#ffd58a');
          state.shake = Math.max(state.shake, 0.25);
        }
        DL.Audio.death();
      }
    } else {
      DL.Audio.hit();
    }
  },

  update: function (state, dt) {
    var C = DL.CONFIG;
    // 弹道衰减（昼夜都跑，避免残留）
    for (var t = state.tracers.length - 1; t >= 0; t--) {
      state.tracers[t].life -= dt;
      if (state.tracers[t].life <= 0) state.tracers.splice(t, 1);
    }
    if (state.phase !== 'night') return;

    var w = state.wave;
    if (!w) return;              // 防御：入夜但波次尚未生成时不更新
    // 按节奏从边缘放怪
    if (w.spawned < w.total) {
      w.cd -= dt;
      if (w.cd <= 0) {
        this.spawnEnemy(state);
        w.cd = w.interval;
      }
    }

    // 玩家自动攻击最近的怪物
    var p = state.player;
    if (p.flash > 0) p.flash -= dt;
    p.atkCd -= dt;
    if (p.atkCd <= 0) {
      var buffs = DL.Heroes.buffs(state);
      var dmg = C.PLAYER_ATK_DMG + state.dmgBonus + buffs.playerDmg;
      var target = null, best = C.PLAYER_ATK_RANGE;
      for (var i = 0; i < state.enemies.length; i++) {
        var en = state.enemies[i];
        var d = Math.hypot(en.x - p.x, en.y - p.y) - en.r;
        if (d < best) { best = d; target = en; }
      }
      if (target) {
        p.atkCd = C.PLAYER_ATK_CD;
        p.faceX = (target.x - p.x) / (Math.hypot(target.x - p.x, target.y - p.y) || 1);
        p.faceY = (target.y - p.y) / (Math.hypot(target.x - p.x, target.y - p.y) || 1);
        p.flash = 0.1;
        this.addTracer(state, p.x + p.faceX * 10, p.y + p.faceY * 10, target.x, target.y, '#9fe8ff');
        DL.Audio.shoot();
        this.damageEnemy(state, target, dmg);
      }
    }

    // 怪物行进与攻击
    for (var k = 0; k < state.enemies.length; k++) {
      var e = state.enemies[k];
      if (e.hit > 0) e.hit -= dt;
      e.bob += dt * 6;
      e.atkCd -= dt;
      e.angle = Math.atan2(C.CORE_Y - e.y, C.CORE_X - e.x);

      // 附近有建筑就先拆建筑（路障挡路，塔和发电机也会被啃）
      var ob = null, bestD = 14;
      for (var b = 0; b < state.buildings.length; b++) {
        var bd = Math.hypot(state.buildings[b].x - e.x, state.buildings[b].y - e.y) - e.r - 12;
        if (bd < bestD) { bestD = bd; ob = state.buildings[b]; }
      }
      if (ob) {
        if (e.atkCd <= 0) {
          e.atkCd = e.cd;
          ob.hp -= e.dmg;
          DL.Map.addSparks(state, ob.x, ob.y, '#ffb45e', 4);
          if (ob.hp <= 0) {
            var bi = state.buildings.indexOf(ob);
            if (bi >= 0) state.buildings.splice(bi, 1);
            DL.Map.addFloat(state, ob.x, ob.y - 16, '建筑被毁', '#ff8f7a');
            state.shake = Math.max(state.shake, 0.2);
          }
        }
        continue;
      }

      var dCore = Math.hypot(C.CORE_X - e.x, C.CORE_Y - e.y);
      if (dCore < 26 + e.r) {
        // 攻击核心
        if (e.atkCd <= 0) {
          e.atkCd = e.cd;
          state.coreHp -= e.dmg;
          state.shake = Math.max(state.shake, 0.35);
          DL.Map.addSparks(state, C.CORE_X, C.CORE_Y, '#ff9a6a', 6);
          DL.Map.addFloat(state, C.CORE_X + (Math.random() * 24 - 12), C.CORE_Y - 42, '-' + e.dmg, '#ff8f7a');
          DL.Audio.coreHurt();
          if (state.coreHp <= 0) {
            state.coreHp = 0;
            DL.Game.endGame();
            return;
          }
        }
      } else {
        // 朝核心逼近
        e.x += Math.cos(e.angle) * e.speed * dt;
        e.y += Math.sin(e.angle) * e.speed * dt;
      }
    }

    // 波次清空 → 黎明
    if (w.spawned >= w.total && state.enemies.length === 0) {
      DL.Game.endNight();
    }
  },

  // 弹道 + 怪物
  draw: function (ctx, state) {
    var i;
    // 弹道曳光
    if (state.tracers.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < state.tracers.length; i++) {
        var tr = state.tracers[i];
        var a = Math.max(0, tr.life / tr.max);
        ctx.strokeStyle = tr.color;
        ctx.globalAlpha = a * 0.85;
        ctx.lineWidth = 1.5 + a * 1.5;
        ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(tr.x2, tr.y2); ctx.stroke();
      }
      ctx.restore();
    }

    for (i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      var r = e.r;
      var bob = Math.sin(e.bob) * 1.5;
      // 影子
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(e.x + 3, e.y + r * 0.7, r * 1.05, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();

      // 眼部红光（加色）
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(e.x, e.y - r * 0.25, 0, e.x, e.y - r * 0.25, r * 1.5);
      eg.addColorStop(0, 'rgba(255,80,60,0.22)');
      eg.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.fillStyle = eg;
      ctx.fillRect(e.x - r * 2, e.y - r * 2, r * 4, r * 4);
      ctx.restore();

      ctx.save();
      ctx.translate(e.x, e.y + bob);
      ctx.rotate(e.angle);

      if (e.type === 'runner') {
        // 疾行者：细长尖梭
        ctx.fillStyle = e.color;
        ctx.beginPath();
        ctx.moveTo(r * 1.5, 0); ctx.lineTo(-r * 0.9, r * 0.8);
        ctx.lineTo(-r * 0.4, 0); ctx.lineTo(-r * 0.9, -r * 0.8);
        ctx.closePath(); ctx.fill();
      } else {
        // 游荡者/巨像/巨像王：躯干 + 头 + 双臂
        ctx.fillStyle = e.color;
        ctx.beginPath(); ctx.ellipse(0, 0, r * 1.05, r * 0.86, 0, 0, Math.PI * 2); ctx.fill();
        // 肩臂
        ctx.strokeStyle = e.color; ctx.lineWidth = Math.max(2, r * 0.32); ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.7); ctx.lineTo(r * 0.9, -r * 1.25);
        ctx.moveTo(0, r * 0.7); ctx.lineTo(r * 0.9, r * 1.25);
        ctx.stroke();
        ctx.lineCap = 'butt';
        // 头
        ctx.fillStyle = '#2a1b1c';
        ctx.beginPath(); ctx.arc(r * 0.55, 0, r * 0.5, 0, Math.PI * 2); ctx.fill();
        // 背刺（巨像）
        if (e.type === 'brute' || e.type === 'boss') {
          ctx.fillStyle = e.color;
          for (var s = -2; s <= 2; s++) {
            var sa = Math.PI + s * 0.5;
            ctx.beginPath();
            ctx.moveTo(Math.cos(sa) * r * 0.9, Math.sin(sa) * r * 0.9);
            ctx.lineTo(Math.cos(sa) * r * 1.45, Math.sin(sa) * r * 1.45);
            ctx.lineTo(Math.cos(sa + 0.18) * r * 0.9, Math.sin(sa + 0.18) * r * 0.9);
            ctx.closePath(); ctx.fill();
          }
        }
        if (e.type === 'boss') {
          ctx.strokeStyle = '#ffb15a'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2); ctx.stroke();
        }
      }
      // 眼睛（朝核心方向）
      ctx.fillStyle = '#ffd9c8';
      ctx.beginPath(); ctx.arc(r * 0.98, -r * 0.26, Math.max(1.4, r * 0.12), 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.98, r * 0.26, Math.max(1.4, r * 0.12), 0, Math.PI * 2); ctx.fill();
      // 受击白闪
      if (e.hit > 0) {
        ctx.globalAlpha = Math.min(0.8, e.hit * 6);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // 血条
      DL.drawBar(ctx, e.x - r - 4, e.y - r - 13, (r + 4) * 2, e.type === 'boss' ? 5 : 3, e.hp / e.maxHp, '#e0604a');
    }
  }
};
