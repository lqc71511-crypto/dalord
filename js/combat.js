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
      atkCd: 0, hit: 0, angle: 0, bob: Math.random() * 6, lunge: 0,
      drop: st.drop, pounceCd: 3.2, summonCd: 6, pounceT: 0
    });
    w.spawned++;
    if (type === 'dogking') {
      DL.UI.banner('尸犬王 · 獠', '精英诡物！它会扑击护罩，还会唤来小犬——集火它！', 'danger');
      state.shake = Math.max(state.shake, 0.45);
      DL.Audio.hero();
    }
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
        state.drops.push({ x: enemy.x, y: enemy.y, amount: enemy.drop || 1, kind: 'scrap',
          vx: (Math.random() - 0.5) * 46, vy: (Math.random() - 0.5) * 46, life: 999 });
        if (enemy.type === 'dogking') {
          // 精英奖励：装备掉落（拾取攻击+2）+ 物资直接入账
          state.drops.push({ x: enemy.x + 16, y: enemy.y + 8, amount: 1, kind: 'equip',
            vx: 30, vy: 18, life: 999 });
          state.wood += 18; state.stone += 14;
          DL.Map.addFloat(state, enemy.x, enemy.y - 34, '物资 +18木 +14石', '#ffd58a');
        }
        DL.Map.addSparks(state, enemy.x, enemy.y, enemy.color, enemy.type === 'boss' ? 34 : 13);
        DL.Map.addSparks(state, enemy.x, enemy.y, '#9fb4c8', enemy.type === 'boss' ? 18 : 7); // 死亡消散灰雾
        if (enemy.type === 'boss' || enemy.type === 'brute' || enemy.type === 'dogking') {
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
        if (d.kind === 'equip') {
          state.dmgBonus = (state.dmgBonus || 0) + 2;
          DL.Map.addFloat(state, p.x, p.y - 34, '装备·犬王獠牙 攻击+2', '#ffd58a');
          DL.UI.toast(state, '拾取装备【犬王獠牙】：林夜攻击 +2');
        } else {
          state.scrap += d.amount;
          DL.Map.addFloat(state, p.x, p.y - 30, '+' + d.amount + ' 诡石', '#ff8a7a', 'res-scrap');
        }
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
      if (d.kind === 'equip') {
        ctx.fillStyle = '#ffd58a';
        ctx.beginPath();
        ctx.moveTo(d.x - 3, d.y + bob - 10); ctx.lineTo(d.x + 5, d.y + bob - 8);
        ctx.lineTo(d.x - 1, d.y + bob + 10); ctx.closePath(); ctx.fill();
        ctx.font = '700 10px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = '#ffe9bd';
        ctx.fillText('装备', d.x, d.y + bob - 15);
        continue;
      }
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

      // 精英尸犬王技能：召唤小犬 + 蓄力扑击
      if (e.type === 'dogking') {
        e.summonCd = (e.summonCd === undefined ? 6 : e.summonCd) - dt;
        e.pounceCd = (e.pounceCd === undefined ? 3.2 : e.pounceCd) - dt;
        if (e.summonCd <= 0 && state.enemies.length < 26) {
          e.summonCd = 9;
          for (var pk = 0; pk < 2; pk++) {
            var pst = DL.enemyStats('walker', state.day);
            var pa2 = e.angle + (pk ? 2.4 : -2.4);
            state.enemies.push({
              type: 'walker', name: pst.name, color: pst.color,
              x: e.x + Math.cos(pa2) * 34, y: e.y + Math.sin(pa2) * 34,
              hp: pst.hp, maxHp: pst.hp, speed: pst.speed, dmg: pst.dmg, r: pst.r, cd: pst.cd,
              atkCd: 0.4, hit: 0, angle: e.angle, bob: Math.random() * 6, lunge: 0, drop: pst.drop
            });
          }
          DL.Map.addFloat(state, e.x, e.y - 44, '尸犬王唤来小犬！', '#ff9a7a');
          DL.Map.addSparks(state, e.x, e.y, '#ff7a5a', 16);
          DL.Audio.hero();
        }
        var dC0 = Math.hypot(C.CORE_X - e.x, C.CORE_Y - e.y);
        if (e.pounceT > 0) {
          e.pounceT -= dt;
          e.x += Math.cos(e.angle) * 360 * dt;
          e.y += Math.sin(e.angle) * 360 * dt;
          e.lunge = 0.18;
          var dC1 = Math.hypot(C.CORE_X - e.x, C.CORE_Y - e.y);
          var stopP = DL.Base.shieldRadius(state) + e.r * 0.55;
          if (DL.Base.shieldAlive(state) && dC1 <= stopP + 4) {
            // 扑击撞罩：1.6倍伤害 + 大震屏
            var keepDmg = e.dmg;
            e.dmg = Math.round(e.dmg * 1.6);
            this.damageShield(state, e);
            e.dmg = keepDmg;
            DL.Map.addFloat(state, e.x, e.y - 40, '扑击！', '#ff9a7a');
            state.shake = Math.max(state.shake, 0.4);
            e.pounceT = 0; e.pounceCd = 5.5; e.atkCd = e.cd;
            var ux2 = (e.x - C.CORE_X) / (dC1 || 1), uy2 = (e.y - C.CORE_Y) / (dC1 || 1);
            e.x = C.CORE_X + ux2 * stopP; e.y = C.CORE_Y + uy2 * stopP;
          } else if (e.pounceT <= 0) {
            e.pounceCd = 5.5;
          }
          continue;
        }
        if (e.pounceCd <= 0 && DL.Base.shieldAlive(state) &&
            dC0 > DL.Base.shieldRadius(state) + 78 && dC0 < DL.Base.shieldRadius(state) + 260) {
          e.pounceT = 0.55;
          DL.Map.addFloat(state, e.x, e.y - 44, '尸犬王蓄力扑击…', '#ff9a7a');
          continue;
        }
      }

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
      var eyeRgb = (e.type === 'boss' || e.type === 'dogking' || e.type === 'walker' || e.type === 'runner') ? '255,60,45' : '125,255,154';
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

      if (e.type === 'walker' || e.type === 'runner' || e.type === 'dogking') {
        // 犬诡（尸犬/猎尸犬/尸犬王）：四足犬形，黑甲背板、红眼、獠牙、摆尾奔跑
        var king = e.type === 'dogking';
        var lean = e.type === 'runner' ? 0.82 : 1;
        var gait = Math.sin(e.bob * 2.2);
        // 尾巴（上翘摆动，犬王带骨刺）
        ctx.strokeStyle = king ? '#1d1a22' : '#2c3038';
        ctx.lineWidth = Math.max(2.2, r * 0.2); ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 1.25, 0);
        ctx.quadraticCurveTo(-r * 1.75, -r * 0.55 + gait * r * 0.16, -r * 1.95, -r * 1.0 + gait * r * 0.22);
        ctx.stroke();
        // 四足（前后交错奔跑步态）
        ctx.strokeStyle = '#23262e'; ctx.lineWidth = Math.max(2.6, r * 0.27);
        var legSwing = gait * r * 0.42;
        ctx.beginPath();
        ctx.moveTo(r * 0.72, -r * 0.42 * lean); ctx.lineTo(r * 0.95 + legSwing, -r * 1.02 * lean);
        ctx.moveTo(r * 0.72, r * 0.42 * lean); ctx.lineTo(r * 0.95 - legSwing, r * 1.02 * lean);
        ctx.moveTo(-r * 0.78, -r * 0.42 * lean); ctx.lineTo(-r * 1.05 - legSwing, -r * 1.0 * lean);
        ctx.moveTo(-r * 0.78, r * 0.42 * lean); ctx.lineTo(-r * 1.05 + legSwing, r * 1.0 * lean);
        ctx.stroke();
        // 爪子
        ctx.fillStyle = '#c9c2b2';
        [[0.95 + legSwing / r, -1.02], [0.95 - legSwing / r, 1.02],
         [-1.05 - legSwing / r, -1.0], [-1.05 + legSwing / r, 1.0]].forEach(function (pw) {
          ctx.beginPath(); ctx.arc(r * pw[0], r * pw[1] * lean, Math.max(1.4, r * 0.11), 0, Math.PI * 2); ctx.fill();
        });
        ctx.lineCap = 'butt';
        // 躯干（流线犬身，胸腔厚、腰腹收）
        var bodyG = ctx.createLinearGradient(-r * 1.3, 0, r * 1.1, 0);
        bodyG.addColorStop(0, king ? '#2a2430' : '#343a44');
        bodyG.addColorStop(0.55, king ? '#3a3242' : '#454e5a');
        bodyG.addColorStop(1, '#262b33');
        ctx.fillStyle = bodyG;
        ctx.beginPath();
        ctx.moveTo(r * 1.08, 0);
        ctx.quadraticCurveTo(r * 0.75, -r * 0.72 * lean, r * 0.05, -r * 0.66 * lean);
        ctx.quadraticCurveTo(-r * 0.85, -r * 0.6 * lean, -r * 1.3, -r * 0.18 * lean);
        ctx.quadraticCurveTo(-r * 1.42, 0, -r * 1.3, r * 0.18 * lean);
        ctx.quadraticCurveTo(-r * 0.85, r * 0.6 * lean, r * 0.05, r * 0.66 * lean);
        ctx.quadraticCurveTo(r * 0.75, r * 0.72 * lean, r * 1.08, 0);
        ctx.closePath(); ctx.fill();
        // 黑甲背板（分片甲壳 + 红裂纹）
        for (var plate = 0; plate < 4; plate++) {
          var px3 = r * (0.62 - plate * 0.44);
          ctx.fillStyle = plate % 2 ? 'rgba(18,20,28,0.85)' : 'rgba(30,34,44,0.9)';
          ctx.beginPath();
          ctx.ellipse(px3, 0, r * 0.3, r * (0.58 - plate * 0.045) * lean, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,70,50,' + (king ? 0.8 : 0.5) + ')';
          ctx.lineWidth = king ? 1.8 : 1.2;
          ctx.beginPath();
          ctx.moveTo(px3 - r * 0.16, -r * 0.3 * lean);
          ctx.lineTo(px3 + r * 0.05, 0);
          ctx.lineTo(px3 - r * 0.1, r * 0.32 * lean);
          ctx.stroke();
        }
        // 背脊骨刺（犬王更长更密）
        ctx.fillStyle = king ? '#17141e' : '#22262e';
        var spikes = king ? 6 : 4;
        for (var sk = 0; sk < spikes; sk++) {
          var skx = r * (0.55 - sk * (king ? 0.34 : 0.42));
          var skh = r * (king ? 0.52 : 0.34) * (1 - sk * 0.09);
          ctx.beginPath();
          ctx.moveTo(skx + r * 0.13, -r * 0.14);
          ctx.lineTo(skx - r * 0.1, -r * 0.14 - skh * 0.4);
          ctx.lineTo(skx - r * 0.16, r * 0.1);
          ctx.closePath(); ctx.fill();
          ctx.beginPath();
          ctx.moveTo(skx + r * 0.13, r * 0.14);
          ctx.lineTo(skx - r * 0.1, r * 0.14 + skh * 0.4);
          ctx.lineTo(skx - r * 0.16, -r * 0.1);
          ctx.closePath(); ctx.fill();
        }
        // 犬首：长吻 + 立耳 + 獠牙 + 红眼
        ctx.fillStyle = king ? '#332b3c' : '#3d454f';
        ctx.beginPath();
        ctx.moveTo(r * 1.02, -r * 0.46 * lean);
        ctx.lineTo(r * 1.78, -r * 0.2 * lean);   // 长吻上沿
        ctx.lineTo(r * 1.86, 0);                  // 鼻尖
        ctx.lineTo(r * 1.72, r * 0.24 * lean);   // 下颌
        ctx.lineTo(r * 1.02, r * 0.46 * lean);
        ctx.quadraticCurveTo(r * 0.82, 0, r * 1.02, -r * 0.46 * lean);
        ctx.closePath(); ctx.fill();
        // 立耳（后掠）
        ctx.fillStyle = '#1e222b';
        ctx.beginPath();
        ctx.moveTo(r * 1.06, -r * 0.4 * lean); ctx.lineTo(r * 0.72, -r * 0.92 * lean);
        ctx.lineTo(r * 1.3, -r * 0.52 * lean); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(r * 1.06, r * 0.4 * lean); ctx.lineTo(r * 0.72, r * 0.92 * lean);
        ctx.lineTo(r * 1.3, r * 0.52 * lean); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,90,70,0.65)';
        ctx.beginPath();
        ctx.moveTo(r * 1.04, -r * 0.44 * lean); ctx.lineTo(r * 0.86, -r * 0.76 * lean);
        ctx.lineTo(r * 1.2, -r * 0.52 * lean); ctx.closePath(); ctx.fill();
        // 獠牙（上下交错，犬王大獠牙）
        ctx.fillStyle = '#ece2cc';
        var fang = king ? 0.34 : 0.22;
        ctx.beginPath();
        ctx.moveTo(r * 1.66, -r * 0.16 * lean); ctx.lineTo(r * 1.52, -r * (0.16 + fang) * lean);
        ctx.lineTo(r * 1.44, -r * 0.14 * lean); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(r * 1.66, r * 0.16 * lean); ctx.lineTo(r * 1.52, r * (0.16 + fang) * lean);
        ctx.lineTo(r * 1.44, r * 0.14 * lean); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(r * 1.38, -r * 0.2 * lean); ctx.lineTo(r * 1.3, -r * (0.2 + fang * 0.6) * lean);
        ctx.lineTo(r * 1.22, -r * 0.18 * lean); ctx.closePath(); ctx.fill();
        // 鼻 + 红眼
        ctx.fillStyle = '#120d12';
        ctx.beginPath(); ctx.arc(r * 1.84, 0, Math.max(1.6, r * 0.11), 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,50,40,0.95)';
        ctx.beginPath(); ctx.arc(r * 1.34, -r * 0.27 * lean, Math.max(1.9, r * 0.13), 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 1.34, r * 0.27 * lean, Math.max(1.9, r * 0.13), 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        if (king) { // 犬王鬃毛 + 金红光圈
          ctx.strokeStyle = 'rgba(255,120,70,0.75)'; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.ellipse(0, 0, r * 1.55, r * 1.18, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = '#17141e'; ctx.lineWidth = 3; ctx.lineCap = 'round';
          ctx.beginPath();
          for (var mane = -3; mane <= 3; mane++) {
            ctx.moveTo(r * 0.92, mane * r * 0.16);
            ctx.lineTo(r * 0.55, mane * r * 0.3);
          }
          ctx.stroke(); ctx.lineCap = 'butt';
        }
        if (e.pounceT > 0) { // 扑击残影
          ctx.strokeStyle = 'rgba(255,120,80,0.55)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-r * 1.5, -r * 0.4); ctx.lineTo(-r * 2.6, -r * 0.4);
          ctx.moveTo(-r * 1.5, r * 0.4); ctx.lineTo(-r * 2.6, r * 0.4);
          ctx.stroke(); ctx.lineCap = 'butt';
        }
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
      if (e.hp < e.maxHp || e.type === 'brute' || e.type === 'boss' || e.type === 'dogking') {
        var bw = e.type === 'boss' ? 76 : (e.type === 'dogking' ? 68 : (e.type === 'brute' ? 52 : (r + 4) * 2));
        DL.drawBar(ctx, e.x - bw / 2, e.y - r - 16, bw, (e.type === 'boss' || e.type === 'dogking') ? 5 : 3.5,
          e.hp / e.maxHp, '#e0604a',
          (e.type === 'brute' || e.type === 'boss' || e.type === 'dogking')
            ? e.name + ' ' + Math.max(0, Math.ceil(e.hp)) + '/' + e.maxHp : null);
      }
    }
  }
};
