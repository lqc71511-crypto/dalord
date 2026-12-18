// combat.js —— 夜晚诡潮：波次生成、诡物行进/攻击、领主协防、箭矢与诡物渲染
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
    state._shieldWarned = false;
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
      DL.UI.banner('诡将 · 无面', '它骑着骨马来了。守住诡火。', 'danger');
      state.shake = 0.6;
      DL.Audio.hero();
    }
  },

  // 诡物撞罩：护罩掉血 + 涟漪/火花/音效；罩破瞬间全营警示
  damageShield: function (state, enemy) {
    var C = DL.CONFIG;
    if (!DL.Base.shieldAlive(state)) return;
    state.shieldHp = Math.max(0, state.shieldHp - enemy.dmg);
    state.shieldFlash = 0.22;
    var ang = Math.atan2(enemy.y - C.CORE_Y, enemy.x - C.CORE_X);
    var R = DL.Base.shieldRadius(state);
    var hx = C.CORE_X + Math.cos(ang) * R;
    var hy = C.CORE_Y + Math.sin(ang) * R * 0.94;
    state.shieldFx = state.shieldFx || [];
    state.shieldFx.push({ angle: ang, life: 0.45, max: 0.45 });
    if (state.shieldFx.length > 24) state.shieldFx.shift();
    DL.Map.addSparks(state, hx, hy, '#bfe6ff', 5);
    DL.Map.addFloat(state, hx, hy - 14, '护罩 -' + enemy.dmg, '#8fd4ff', 'shield');
    state.shake = Math.max(state.shake, 0.12);
    DL.Audio.shieldHit();
    if (state.shieldHp <= 0) {
      state.shake = Math.max(state.shake, 0.55);
      DL.Map.addSparks(state, hx, hy, '#dff2ff', 30);
      DL.Audio.shieldBreak();
      DL.UI.banner('庇护罩碎了！', '诡物冲进来了——守住建筑与诡火！', 'danger');
      DL.UI.toast(state, '庇护罩已破 · 白天添薪续火可重撑');
    } else if (state.shieldHp <= (state.shieldMax || C.SHIELD_MAX_HP) * 0.25 && !state._shieldWarned) {
      state._shieldWarned = true;
      DL.UI.toast(state, '护罩快撑不住了！');
      DL.Audio.coreHurt();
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
        // 诡石掉落：杀诡爆诡石，落地拾取（磁吸向林夜，黎明自动清扫）
        state.drops = state.drops || [];
        state.drops.push({ x: enemy.x, y: enemy.y, amount: enemy.drop || 1,
          vx: (Math.random() - 0.5) * 46, vy: (Math.random() - 0.5) * 46, life: 999 });
        DL.Map.addSparks(state, enemy.x, enemy.y, enemy.color, enemy.type === 'boss' ? 34 : 13);
        DL.Map.addSparks(state, enemy.x, enemy.y, '#9fb4c8', enemy.type === 'boss' ? 18 : 7); // 死亡消散灰雾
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

  // 诡石拾取：磁吸 + 收集入账
  updateDrops: function (state, dt) {
    if (!state.drops || !state.drops.length) return;
    var p = state.player;
    for (var i = state.drops.length - 1; i >= 0; i--) {
      var d = state.drops[i];
      d.x += d.vx * dt; d.y += d.vy * dt;
      d.vx *= 0.86; d.vy *= 0.86;
      var dist = Math.hypot(p.x - d.x, p.y - d.y);
      if (dist < 96 && dist > 1) {
        var pull = 260 * dt;
        d.x += (p.x - d.x) / dist * pull;
        d.y += (p.y - d.y) / dist * pull;
      }
      if (dist < 27) {
        state.scrap += d.amount;
        DL.Map.addFloat(state, p.x, p.y - 30, '+' + d.amount + ' 诡石', '#ff8a7a', 'res-scrap');
        DL.Map.addSparks(state, d.x, d.y, '#ff5a4e', 6);
        DL.Audio.gather('scrap');
        if (DL.UI.flashResource) DL.UI.flashResource(state, 'scrap');
        state.drops.splice(i, 1);
      }
    }
  },

  drawDrops: function (ctx, state) {
    if (!state.drops) return;
    var t = state.time || 0;
    for (var i = 0; i < state.drops.length; i++) {
      var d = state.drops[i];
      var bob = Math.sin(t * 4.2 + i * 1.7) * 2.4;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var g = ctx.createRadialGradient(d.x, d.y + bob, 0, d.x, d.y + bob, 17);
      g.addColorStop(0, 'rgba(255,80,60,0.5)');
      g.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.fillStyle = g; ctx.fillRect(d.x - 17, d.y + bob - 17, 34, 34);
      ctx.restore();
      ctx.fillStyle = '#c22a2e';
      ctx.beginPath();
      ctx.moveTo(d.x, d.y + bob - 8); ctx.lineTo(d.x + 5.4, d.y + bob);
      ctx.lineTo(d.x, d.y + bob + 7); ctx.lineTo(d.x - 5.4, d.y + bob);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,200,175,0.95)';
      ctx.beginPath();
      ctx.moveTo(d.x, d.y + bob - 8); ctx.lineTo(d.x + 2.4, d.y + bob - 1);
      ctx.lineTo(d.x, d.y + bob + 1.2); ctx.closePath(); ctx.fill();
      if (d.amount > 1) {
        ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd9d2';
        ctx.fillText('×' + d.amount, d.x, d.y + bob - 12);
      }
    }
  },

  update: function (state, dt) {
    var C = DL.CONFIG;
    // 弹道衰减（昼夜都跑，避免残留）
    for (var t = state.tracers.length - 1; t >= 0; t--) {
      state.tracers[t].life -= dt;
      if (state.tracers[t].life <= 0) state.tracers.splice(t, 1);
    }
    this.updateDrops(state, dt);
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
        this.addTracer(state, p.x + p.faceX * 10, p.y + p.faceY * 10, target.x, target.y, '#ffe2a8');
        DL.Audio.shoot();
        this.damageEnemy(state, target, dmg);
      }
    }

    // 怪物行进与攻击
    for (var k = 0; k < state.enemies.length; k++) {
      var e = state.enemies[k];
      if (e.hit > 0) e.hit -= dt;
      if (e.lunge > 0) e.lunge -= dt;
      e.bob += dt * 6;
      e.atkCd -= dt;
      e.angle = Math.atan2(C.CORE_Y - e.y, C.CORE_X - e.x);

      // 庇护罩未破：诡物被挡在罩外，必须先攻击护罩，进不了营。
      // （已在罩内的诡物不受此限——正常生成都在罩外。）
      var dCenter = Math.hypot(C.CORE_X - e.x, C.CORE_Y - e.y);
      if (DL.Base.shieldAlive(state)) {
        var R = DL.Base.shieldRadius(state);
        var stopD = R + e.r * 0.55;
        if (dCenter > R - e.r) {
          if (dCenter > stopD + 2) {
            // 还没到罩边：逼近，但绝不穿罩（钳制在罩外）
            var nx = e.x + Math.cos(e.angle) * e.speed * dt;
            var ny = e.y + Math.sin(e.angle) * e.speed * dt;
            var nd = Math.hypot(C.CORE_X - nx, C.CORE_Y - ny);
            if (nd < stopD) {
              var ux = (nx - C.CORE_X) / (nd || 1), uy = (ny - C.CORE_Y) / (nd || 1);
              nx = C.CORE_X + ux * stopD;
              ny = C.CORE_Y + uy * stopD;
            }
            e.x = nx; e.y = ny;
          } else if (e.atkCd <= 0) {
            // 贴罩攻击：撞罩掉血，涟漪+音效在 damageShield 里
            e.atkCd = e.cd;
            e.lunge = 0.18;
            this.damageShield(state, e);
          }
          continue;
        }
      }

      // 罩破后进营：石砌城墙嘲讽优先（先啃城墙），其余建筑就近拆
      var ob = null, bestD = 14;
      for (var b = 0; b < state.buildings.length; b++) {
        var bd = Math.hypot(state.buildings[b].x - e.x, state.buildings[b].y - e.y) - e.r - 12;
        if (state.buildings[b].type === 'wall') bd -= 46;   // 城墙嘲讽范围更大
        if (bd < bestD) { bestD = bd; ob = state.buildings[b]; }
      }
      if (ob) {
        if (e.atkCd <= 0) {
          e.atkCd = e.cd;
          ob.hp -= e.dmg;
          DL.Map.addSparks(state, ob.x, ob.y, '#ffb45e', 4);
          DL.Map.addFloat(state, ob.x, ob.y - 34, DL.CONFIG.BUILD[ob.type].name + ' -' + e.dmg, '#ffb45e', 'bld' + ob.slot);
          if (ob.hp <= 0) {
            var bi = state.buildings.indexOf(ob);
            if (bi >= 0) state.buildings.splice(bi, 1);
            if (ob.type === 'wall') DL.Base.syncShieldMax(state, false);
            if (state.selBuilding === ob) state.selBuilding = null;
            DL.Map.addFloat(state, ob.x, ob.y - 16, DL.CONFIG.BUILD[ob.type].name + '被毁', '#ff8f7a');
            state.shake = Math.max(state.shake, 0.2);
          }
        }
        continue;
      }

      var dCore = Math.hypot(C.CORE_X - e.x, C.CORE_Y - e.y);
      if (dCore < 26 + e.r) {
        // 扑向诡火祭坛
        if (e.atkCd <= 0) {
          e.atkCd = e.cd;
          state.coreHp -= e.dmg;
          state.shake = Math.max(state.shake, 0.35);
          DL.Map.addSparks(state, C.CORE_X, C.CORE_Y, '#ff9a6a', 6);
          DL.Map.addFloat(state, C.CORE_X, C.CORE_Y - 42, '诡火 -' + e.dmg, '#ff8f7a', 'core');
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

  // 箭矢 + 诡物（剪影 + 眼睛优先：雾里先看到轮廓和眼睛）
  draw: function (ctx, state) {
    var i;
    // 箭矢曳光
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
        // 箭头亮点
        ctx.globalAlpha = a;
        ctx.fillStyle = '#fff3d6';
        ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    for (i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      var r = e.r;
      var bob = Math.sin(e.bob) * 1.5;
      // 影子
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath(); ctx.ellipse(e.x + 3, e.y + r * 0.75, r * 1.05, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();

      // 眼睛辉光（幽绿为主，诡将为血红）——圈外先露眼睛
      var eyeRgb = e.type === 'boss' ? '255,60,45' : '125,255,154';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(e.x, e.y - r * 0.25, 0, e.x, e.y - r * 0.25, r * 1.6);
      eg.addColorStop(0, 'rgba(' + eyeRgb + ',0.34)');
      eg.addColorStop(1, 'rgba(' + eyeRgb + ',0)');
      ctx.fillStyle = eg;
      ctx.fillRect(e.x - r * 2, e.y - r * 2, r * 4, r * 4);
      ctx.restore();

      ctx.save();
      var lungeOff = e.lunge > 0 ? Math.sin((0.18 - e.lunge) / 0.18 * Math.PI) * 7 : 0;
      ctx.translate(e.x + Math.cos(e.angle) * lungeOff, e.y + bob + Math.sin(e.angle) * lungeOff);
      ctx.rotate(e.angle);

      if (e.type === 'runner') {
        // 疾行诡：纸扎人式惨白细长身，朱砂点眼，飘移无声
        ctx.fillStyle = 'rgba(216,210,196,0.92)';
        ctx.beginPath();
        ctx.moveTo(r * 1.5, 0); ctx.lineTo(-r * 0.9, r * 0.75);
        ctx.lineTo(-r * 0.35, 0); ctx.lineTo(-r * 0.9, -r * 0.75);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(90,80,66,0.8)'; ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(r * 0.4, -r * 0.42); ctx.lineTo(r * 0.4, r * 0.42);
        ctx.stroke();
        // 纸飘带
        ctx.strokeStyle = 'rgba(216,210,196,0.65)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 0.8, -r * 0.4);
        ctx.quadraticCurveTo(-r * 1.5, -r * 0.7 + Math.sin(e.bob * 2) * 2, -r * 1.9, -r * 0.2);
        ctx.moveTo(-r * 0.8, r * 0.4);
        ctx.quadraticCurveTo(-r * 1.5, r * 0.7 + Math.cos(e.bob * 2) * 2, -r * 1.9, r * 0.2);
        ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.fillStyle = '#b3232a';
        ctx.beginPath(); ctx.arc(r * 1.05, -r * 0.24, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 1.05, r * 0.24, 1.8, 0, Math.PI * 2); ctx.fill();
      } else if (e.type === 'walker') {
        // 雾行尸：雾中佝偻人形，长臂垂地，幽绿双眼
        ctx.fillStyle = 'rgba(90,107,115,0.55)';
        ctx.beginPath(); ctx.ellipse(-r * 0.3, 0, r * 1.25, r * 1.05, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#46525b';
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.95, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
        // 长臂（垂地拖行）
        ctx.strokeStyle = '#3c474f'; ctx.lineWidth = Math.max(2.4, r * 0.3); ctx.lineCap = 'round';
        var swing = Math.sin(e.bob) * r * 0.22;
        ctx.beginPath();
        ctx.moveTo(r * 0.2, -r * 0.65); ctx.lineTo(r * 1.15, -r * 1.05 + swing);
        ctx.moveTo(r * 0.2, r * 0.65); ctx.lineTo(r * 1.15, r * 1.05 - swing);
        ctx.stroke();
        ctx.lineCap = 'butt';
        // 佝偻头颅
        ctx.fillStyle = '#2c343b';
        ctx.beginPath(); ctx.arc(r * 0.62, 0, r * 0.48, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#7dff9a';
        ctx.beginPath(); ctx.arc(r * 0.95, -r * 0.2, 1.9, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 0.95, r * 0.2, 1.9, 0, Math.PI * 2); ctx.fill();
      } else if (e.type === 'brute') {
        // 独眼巨诡：兽首人身，头颅正中一只巨眼，黑甲壳红裂纹
        ctx.fillStyle = '#2e333d';
        ctx.beginPath(); ctx.ellipse(0, 0, r * 1.1, r * 0.95, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#23272f'; ctx.lineWidth = r * 0.36; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 0.1, -r * 0.8); ctx.lineTo(r * 0.75, -r * 1.3);
        ctx.moveTo(-r * 0.1, r * 0.8); ctx.lineTo(r * 0.75, r * 1.3);
        ctx.stroke();
        ctx.lineCap = 'butt';
        // 背甲骨刺
        ctx.fillStyle = '#1d2129';
        for (var s = -2; s <= 2; s++) {
          var sa = Math.PI + s * 0.5;
          ctx.beginPath();
          ctx.moveTo(Math.cos(sa) * r * 0.95, Math.sin(sa) * r * 0.95);
          ctx.lineTo(Math.cos(sa) * r * 1.5, Math.sin(sa) * r * 1.5);
          ctx.lineTo(Math.cos(sa + 0.18) * r * 0.95, Math.sin(sa + 0.18) * r * 0.95);
          ctx.closePath(); ctx.fill();
        }
        // 红色发光裂纹
        ctx.strokeStyle = 'rgba(255,70,50,0.75)'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-r * 0.7, -r * 0.4); ctx.lineTo(-r * 0.25, -r * 0.1); ctx.lineTo(-r * 0.5, r * 0.35);
        ctx.moveTo(r * 0.1, r * 0.55); ctx.lineTo(r * 0.4, r * 0.2);
        ctx.stroke();
        // 巨眼
        ctx.fillStyle = '#e8e2d2';
        ctx.beginPath(); ctx.arc(r * 0.55, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#b3232a';
        ctx.beginPath(); ctx.arc(r * 0.62, 0, r * 0.24, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#12060a';
        ctx.beginPath(); ctx.arc(r * 0.68, 0, r * 0.11, 0, Math.PI * 2); ctx.fill();
      } else {
        // 诡将·无面：无面甲胄将军，弯曲红角，黑甲红裂纹，持长戟
        ctx.fillStyle = '#1c1826';
        ctx.beginPath(); ctx.ellipse(0, 0, r * 1.05, r * 0.92, 0, 0, Math.PI * 2); ctx.fill();
        // 肩甲
        ctx.fillStyle = '#2c2438';
        ctx.beginPath(); ctx.arc(r * 0.15, -r * 0.78, r * 0.42, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 0.15, r * 0.78, r * 0.42, 0, Math.PI * 2); ctx.fill();
        // 红色裂纹
        ctx.strokeStyle = 'rgba(255,60,45,0.85)'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-r * 0.8, -r * 0.3); ctx.lineTo(-r * 0.3, 0); ctx.lineTo(-r * 0.65, r * 0.45);
        ctx.moveTo(r * 0.2, -r * 0.55); ctx.lineTo(r * 0.45, -r * 0.15);
        ctx.stroke();
        // 长戟
        ctx.strokeStyle = '#4a3a28'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-r * 0.4, r * 0.95); ctx.lineTo(r * 1.65, r * 0.95); ctx.stroke();
        ctx.fillStyle = '#c9d2d6';
        ctx.beginPath();
        ctx.moveTo(r * 1.65, r * 0.95); ctx.lineTo(r * 1.35, r * 0.72); ctx.lineTo(r * 1.35, r * 1.18);
        ctx.closePath(); ctx.fill();
        ctx.lineCap = 'butt';
        // 无面头颅 + 红角
        ctx.fillStyle = '#d8d2c4';
        ctx.beginPath(); ctx.arc(r * 0.6, 0, r * 0.46, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#b3232a'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(r * 0.45, -r * 0.4);
        ctx.quadraticCurveTo(r * 0.1, -r * 0.95, -r * 0.35, -r * 0.9);
        ctx.moveTo(r * 0.45, r * 0.4);
        ctx.quadraticCurveTo(r * 0.1, r * 0.95, -r * 0.35, r * 0.9);
        ctx.stroke();
        ctx.lineCap = 'butt';
        // 无面：只有两道血红竖痕
        ctx.fillStyle = '#ff3c2d';
        ctx.fillRect(r * 0.88, -r * 0.3, 2.4, r * 0.24);
        ctx.fillRect(r * 0.88, r * 0.08, 2.4, r * 0.24);
        ctx.strokeStyle = 'rgba(255,120,70,0.7)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2); ctx.stroke();
      }
      // 受击白闪
      if (e.hit > 0) {
        ctx.globalAlpha = Math.min(0.8, e.hit * 6);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // 轮廓冷光：夜里也能一眼看清诡物贴在罩外
      ctx.strokeStyle = 'rgba(170,215,255,0.4)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(e.x, e.y + bob, r * 1.12, r * 0.98, e.angle, 0, Math.PI * 2); ctx.stroke();
      // 血条：掉血才显示小怪（满血不 clutter）；巨诡/Boss 常显带名字+数字
      if (e.hp < e.maxHp || e.type === 'brute' || e.type === 'boss') {
        var bw = e.type === 'boss' ? 76 : (e.type === 'brute' ? 52 : (r + 4) * 2);
        DL.drawBar(ctx, e.x - bw / 2, e.y - r - 13, bw, e.type === 'boss' ? 5 : 3.5,
          e.hp / e.maxHp, '#e0604a',
          (e.type === 'brute' || e.type === 'boss')
            ? e.name + ' ' + Math.max(0, Math.ceil(e.hp)) + '/' + e.maxHp : null);
      }
    }
  }
};
