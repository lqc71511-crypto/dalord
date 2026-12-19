// combat.js —— 夜晚诡潮：波次生成、诡物行进/攻击、领主协防、箭矢与诡物渲染
window.DL = window.DL || {};

DL.Combat = {
  // 入夜：按天数生成来袭名单
  startNight: function (state) {
    var list = DL.waveForDay(state.day);
    DL.rollNightMod(state);
    if (state.nightMod.id === 'quiet' && list.length > 6) {
      list = list.filter(function (t, i) { return t === 'boss' || t === 'dogking' || i % 4 !== 3; });
    }
    // 种子打乱出场顺序（首领/精英压轴保留）
    var rng = DL.makeRng((state.worldSeed || 1) ^ Math.imul(state.day, 31));
    var tail = list.filter(function (t) { return t === 'boss' || t === 'dogking'; });
    var body = list.filter(function (t) { return t !== 'boss' && t !== 'dogking'; });
    for (var si = body.length - 1; si > 0; si--) {
      var sj = Math.floor(rng() * (si + 1));
      var tmp = body[si]; body[si] = body[sj]; body[sj] = tmp;
    }
    list = body.concat(tail);
    state.killStreak = 0; state.streakT = 0;
    state.wave = {
      queue: list,
      total: list.length,
      spawned: 0,
      cd: 0.7,
      interval: Math.max(0.55, 1.5 - state.day * 0.1)
    };
    state.enemies = [];
    state.corpses = [];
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
    var x, y, pad = st.r + 6;
    if (state.nightMod && Math.random() < 0.62) {
      // 主攻方向：多数诡物从今夜主攻方位涌来（布防有重点）
      var da = state.nightMod.dirAngle + (Math.random() - 0.5) * 1.15;
      var dd = Math.max(C.WORLD_W, C.WORLD_H) * 0.62;
      x = Math.max(-pad, Math.min(C.WORLD_W + pad, C.CORE_X + Math.cos(da) * dd));
      y = Math.max(-pad, Math.min(C.WORLD_H + pad, C.CORE_Y + Math.sin(da) * dd));
      if (x > 0 && x < C.WORLD_W && y > 0 && y < C.WORLD_H) {
        if (Math.abs(Math.cos(da)) > Math.abs(Math.sin(da))) x = Math.cos(da) > 0 ? C.WORLD_W + pad : -pad;
        else y = Math.sin(da) > 0 ? C.WORLD_H + pad : -pad;
      }
    } else {
      var edge = Math.floor(Math.random() * 4);
      if (edge === 0) { x = Math.random() * C.WORLD_W; y = -pad; }
      else if (edge === 1) { x = Math.random() * C.WORLD_W; y = C.WORLD_H + pad; }
      else if (edge === 2) { x = -pad; y = Math.random() * C.WORLD_H; }
      else { x = C.WORLD_W + pad; y = Math.random() * C.WORLD_H; }
    }
    var mod = state.nightMod || { hpMul: 1, spdMul: 1, dropBonus: 0 };
    state.enemies.push({
      type: type, name: st.name, color: st.color,
      x: x, y: y, hp: Math.round(st.hp * mod.hpMul), maxHp: Math.round(st.hp * mod.hpMul),
      speed: st.speed * DL.weatherMods(state).enemySpeed * mod.spdMul, dmg: st.dmg, r: st.r, cd: st.cd, slowT: 0, slowMul: 1,
      atkCd: 0, hit: 0, angle: 0, bob: Math.random() * 6, lunge: 0, atkAnim: 0, seed: Math.random() * 10,
      elite: type === 'dogking' || type === 'boss' || type === 'brute',
      drop: st.drop + mod.dropBonus, pounceCd: 3.2, summonCd: 6, pounceT: 0, slamCount: 0, dashCd: 2.5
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
        state.codex = state.codex || {};
        if (!state.codex[enemy.type]) {
          state.codex[enemy.type] = 1;
          DL.UI.toast(state, '图鉴解锁：' + enemy.name);
        } else state.codex[enemy.type]++;
        // 连杀奖励：4 秒内连续击杀，每 5 连杀 +2 诡石
        state.killStreak = (state.streakT > 0 ? (state.killStreak || 0) : 0) + 1;
        state.streakT = 4;
        if (state.killStreak % 5 === 0) {
          state.scrap += 2;
          DL.Map.addFloat(state, enemy.x, enemy.y - 38, state.killStreak + ' 连杀！诡石+2', '#ffd58a');
          DL.Audio.gather('scrap');
        }
        if (enemy.type === 'splitter') {
          for (var spk = 0; spk < 2; spk++) {
            var sst = DL.enemyStats('walker', state.day);
            state.enemies.push({
              type: 'walker', name: sst.name, color: sst.color,
              x: enemy.x + (spk ? 22 : -22), y: enemy.y + (spk ? 10 : -10),
              hp: sst.hp, maxHp: sst.hp, speed: sst.speed, dmg: sst.dmg, r: sst.r, cd: sst.cd,
              atkCd: 0.5, hit: 0, angle: enemy.angle, bob: Math.random() * 6, lunge: 0,
              atkAnim: 0, seed: Math.random() * 10, drop: sst.drop, slowT: 0, slowMul: 1
            });
          }
          DL.Map.addFloat(state, enemy.x, enemy.y - 30, '裂口诡裂开了！', '#ff9a7a');
        }
        // 死亡动画：尸体翻倒、黑雾消散（不占波次判定）
        state.corpses = state.corpses || [];
        state.corpses.push({ type: enemy.type, name: enemy.name, color: enemy.color,
          x: enemy.x, y: enemy.y, r: enemy.r, angle: enemy.angle, bob: enemy.bob,
          seed: enemy.seed || 0, life: enemy.type === 'boss' || enemy.type === 'dogking' ? 1.5 : 1.05,
          max: enemy.type === 'boss' || enemy.type === 'dogking' ? 1.5 : 1.05 });
        if (state.corpses.length > 18) state.corpses.shift();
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
    if (state.corpses) for (var ci = state.corpses.length - 1; ci >= 0; ci--) {
      state.corpses[ci].life -= dt;
      if (state.corpses[ci].life <= 0) state.corpses.splice(ci, 1);
    }
    if (state.streakT > 0) { state.streakT -= dt; if (state.streakT <= 0) state.killStreak = 0; }
    if (state.skillFx) for (var sfi = state.skillFx.length - 1; sfi >= 0; sfi--) {
      state.skillFx[sfi].life -= dt;
      if (state.skillFx[sfi].life <= 0) state.skillFx.splice(sfi, 1);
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
        this.addTracer(state, p.x + p.faceX * 10, p.y + p.faceY * 10, target.x, target.y, '#ffe2a8');
        DL.Audio.shoot();
        this.damageEnemy(state, target, dmg);
      }
    }

    // 怪物行进与攻击
    for (var k = 0; k < state.enemies.length; k++) {
      var e = state.enemies[k];
      if (e.hit > 0) e.hit -= dt;
      if (e.slowT > 0) e.slowT -= dt;
      var spd = e.speed * (e.slowT > 0 ? (e.slowMul || 0.55) : 1);
      // 猎尸犬疾扑：贴近护罩时短暂加速
      if (e.type === 'runner') {
        e.dashCd = (e.dashCd === undefined ? 2.5 : e.dashCd) - dt;
        var dSh = Math.hypot(C.CORE_X - e.x, C.CORE_Y - e.y) - DL.Base.shieldRadius(state);
        if (e.dashCd <= 0 && dSh > 30 && dSh < 190) { e.dashT = 0.55; e.dashCd = 3.6; }
        if (e.dashT > 0) { e.dashT -= dt; spd *= 1.85; }
      }
      // 诡将：残血狂怒 + 召唤
      if (e.type === 'boss') {
        if (e.hp < e.maxHp * 0.3 && !e.enraged) {
          e.enraged = true; e.speed *= 1.35; e.dmg = Math.round(e.dmg * 1.25);
          DL.Map.addFloat(state, e.x, e.y - 52, '诡将狂怒了！', '#ff7a6a');
          state.shake = Math.max(state.shake, 0.4);
        }
        e.summonCd = (e.summonCd === undefined ? 7 : e.summonCd) - dt;
        if (e.summonCd <= 0 && state.enemies.length < 26) {
          e.summonCd = 10;
          var bst = DL.enemyStats('walker', state.day);
          state.enemies.push({
            type: 'walker', name: bst.name, color: bst.color,
            x: e.x + 36, y: e.y + 18, hp: bst.hp, maxHp: bst.hp, speed: bst.speed,
            dmg: bst.dmg, r: bst.r, cd: bst.cd, atkCd: 0.5, hit: 0, angle: e.angle,
            bob: Math.random() * 6, lunge: 0, atkAnim: 0, seed: Math.random() * 10,
            drop: bst.drop, slowT: 0, slowMul: 1
          });
          DL.Map.addFloat(state, e.x, e.y - 48, '诡将唤来尸犬！', '#ff9a7a');
        }
      }
      if (e.lunge > 0) e.lunge -= dt;
      if (e.atkAnim > 0) e.atkAnim -= dt;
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
              atkCd: 0.4, hit: 0, angle: e.angle, bob: Math.random() * 6, lunge: 0, atkAnim: 0, seed: Math.random() * 10, drop: pst.drop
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
      if (DL.Base.shieldAlive(state) && e.type !== 'bonewing') { // 骨翼诡飞越护罩
        var R = DL.Base.shieldRadius(state);
        var stopD = R + e.r * 0.55;
        if (dCenter > R - e.r) {
          if (dCenter > stopD + 2) {
            // 还没到罩边：逼近，但绝不穿罩（钳制在罩外）
            var nx = e.x + Math.cos(e.angle) * spd * dt;
            var ny = e.y + Math.sin(e.angle) * spd * dt;
            var nd = Math.hypot(C.CORE_X - nx, C.CORE_Y - ny);
            if (nd < stopD) {
              var ux = (nx - C.CORE_X) / (nd || 1), uy = (ny - C.CORE_Y) / (nd || 1);
              nx = C.CORE_X + ux * stopD;
              ny = C.CORE_Y + uy * stopD;
            }
            e.x = nx; e.y = ny;
          } else if (e.atkCd <= 0) {
            // 贴罩攻击：撞罩掉血；独眼巨诡每第三下重砸 1.8 倍
            e.atkCd = e.cd;
            e.lunge = 0.18; e.atkAnim = 0.34;
            if (e.type === 'brute') {
              e.slamCount = (e.slamCount || 0) + 1;
              if (e.slamCount % 3 === 0) {
                var keepD = e.dmg;
                e.dmg = Math.round(e.dmg * 1.8);
                this.damageShield(state, e);
                e.dmg = keepD;
                DL.Map.addFloat(state, e.x, e.y - 44, '巨诡重砸！', '#ff9a7a');
                state.shake = Math.max(state.shake, 0.38);
              } else this.damageShield(state, e);
            } else this.damageShield(state, e);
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
          e.atkCd = e.cd; e.lunge = 0.18; e.atkAnim = 0.34;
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
          e.atkCd = e.cd; e.lunge = 0.18; e.atkAnim = 0.34;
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
        e.x += Math.cos(e.angle) * spd * dt;
        e.y += Math.sin(e.angle) * spd * dt;
      }
    }

    // 波次清空 → 黎明
    if (w.spawned >= w.total && state.enemies.length === 0) {
      DL.Game.endNight();
    }
  },

  drawSkillFx: function (ctx, state) {
    if (!state.skillFx) return;
    for (var i = 0; i < state.skillFx.length; i++) {
      var fx = state.skillFx[i];
      var p = 1 - Math.max(0, fx.life) / fx.max;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,170,80,' + ((1 - p) * 0.9) + ')';
      ctx.lineWidth = 7 * (1 - p) + 2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 26 + p * fx.r, fx.a0, fx.a0 + Math.PI * 1.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,230,180,' + ((1 - p) * 0.8) + ')';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 18 + p * fx.r * 0.92, fx.a0 + 0.4, fx.a0 + Math.PI * 1.35);
      ctx.stroke();
      ctx.restore(); ctx.lineCap = 'butt';
    }
  },

  // ---- 诡物模型 v4.5：参考暗黑地狱犬设计语言（骨面具/背脊骨刺/锁链项圈/
  // 红裂纹甲壳/暴露肋骨），全部程序化厚涂绘制，带步态/攻击/受击/死亡动画 ----
  _drawDog: function (ctx, e, deadP) {
    var r = e.r, king = e.type === 'dogking', runner = e.type === 'runner';
    var lean = runner ? 0.8 : 1;
    var t = e.bob || 0;
    var gait = Math.sin(t * 2.4), gait2 = Math.sin(t * 2.4 + Math.PI);
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0; // 攻击前扑
    var jaw = 0.12 + atk * 0.55 + (e.pounceT > 0 ? 0.4 : 0) + Math.max(0, Math.sin(t * 1.7)) * 0.08;
    if (deadP) { gait = 0.6; jaw = 0.5; }
    var fur = king ? '#241d2c' : (runner ? '#33291f' : '#2b3038');
    var furHi = king ? '#453a52' : (runner ? '#5a4632' : '#4c5663');
    var bone = '#d9cfb4', boneDk = '#a89a7c';
    // 尾巴：分节骨尾，末端骨刺，摆动平衡
    ctx.lineCap = 'round';
    for (var ts = 0; ts < 4; ts++) {
      var tx0 = -r * (1.22 + ts * 0.2), ty0 = -r * ts * 0.16 + gait * r * 0.05 * ts;
      ctx.strokeStyle = ts % 2 ? boneDk : fur;
      ctx.lineWidth = Math.max(1.6, r * (0.2 - ts * 0.035));
      ctx.beginPath(); ctx.moveTo(tx0, ty0);
      ctx.lineTo(tx0 - r * 0.22, ty0 - r * 0.17 + gait * r * 0.05);
      ctx.stroke();
    }
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.moveTo(-r * 2.02, -r * 0.62 + gait * r * 0.14);
    ctx.lineTo(-r * 2.34, -r * 0.98 + gait * r * 0.18);
    ctx.lineTo(-r * 1.9, -r * 0.86 + gait * r * 0.14);
    ctx.closePath(); ctx.fill();
    // 远侧腿（暗）+ 近侧腿：大腿/小腿/爪三段，奔跑交错
    var legs = [
      { hipX: 0.68, side: -1, ph: gait, far: true }, { hipX: -0.74, side: -1, ph: gait2, far: true },
      { hipX: 0.68, side: 1, ph: gait2, far: false }, { hipX: -0.74, side: 1, ph: gait, far: false }
    ];
    for (var li = 0; li < legs.length; li++) {
      var L = legs[li], sw = L.ph * r * (runner ? 0.52 : 0.42);
      var hipY = L.side * r * 0.4 * lean;
      var kneeX = r * L.hipX + sw * 0.55 + (L.hipX > 0 ? r * 0.14 : -r * 0.1);
      var kneeY = L.side * r * 0.78 * lean;
      var pawX = r * L.hipX + sw + r * 0.22, pawY = L.side * r * 1.04 * lean;
      ctx.strokeStyle = L.far ? '#191c22' : fur;
      ctx.lineWidth = Math.max(2.4, r * (L.far ? 0.24 : 0.32)); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(r * L.hipX, hipY); ctx.lineTo(kneeX, kneeY); ctx.lineTo(pawX, pawY); ctx.stroke();
      // 肌肉高光
      if (!L.far) {
        ctx.strokeStyle = 'rgba(190,205,225,0.28)'; ctx.lineWidth = Math.max(1, r * 0.09);
        ctx.beginPath(); ctx.moveTo(r * L.hipX, hipY); ctx.lineTo(kneeX, kneeY); ctx.stroke();
      }
      // 三趾骨爪
      ctx.strokeStyle = bone; ctx.lineWidth = Math.max(1.1, r * 0.09);
      for (var toe = -1; toe <= 1; toe++) {
        ctx.beginPath(); ctx.moveTo(pawX, pawY);
        ctx.lineTo(pawX + r * 0.24, pawY + toe * r * 0.13 * lean); ctx.stroke();
      }
      // 前腿骨甲护腕（地狱犬标志）
      if (L.hipX > 0 && !L.far) {
        ctx.fillStyle = boneDk;
        ctx.beginPath(); ctx.ellipse(kneeX, kneeY, r * 0.17, r * 0.24 * lean, 0.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = bone;
        ctx.beginPath(); ctx.ellipse(kneeX - r * 0.04, kneeY - r * 0.05, r * 0.1, r * 0.15 * lean, 0.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.lineCap = 'butt';
    // 躯干：胸腔厚重、腰腹收紧、臀部肌肉
    var bg = ctx.createLinearGradient(-r * 1.35, -r * 0.7, r * 1.05, r * 0.7);
    bg.addColorStop(0, fur); bg.addColorStop(0.45, furHi); bg.addColorStop(1, '#1c2027');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(r * 1.02, -r * 0.3 * lean);
    ctx.quadraticCurveTo(r * 0.72, -r * 0.78 * lean, r * 0.08, -r * 0.7 * lean);
    ctx.quadraticCurveTo(-r * 0.72, -r * 0.66 * lean, -r * 1.18, -r * 0.34 * lean);
    ctx.quadraticCurveTo(-r * 1.4, 0, -r * 1.18, r * 0.34 * lean);
    ctx.quadraticCurveTo(-r * 0.72, r * 0.66 * lean, r * 0.08, r * 0.7 * lean);
    ctx.quadraticCurveTo(r * 0.72, r * 0.78 * lean, r * 1.02, r * 0.3 * lean);
    ctx.quadraticCurveTo(r * 1.14, 0, r * 1.02, -r * 0.3 * lean);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(8,10,14,0.85)'; ctx.lineWidth = Math.max(1, r * 0.07); ctx.stroke();
    // 肩胛/臀肌轮廓
    ctx.strokeStyle = 'rgba(200,215,235,0.22)'; ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath(); ctx.ellipse(r * 0.58, -r * 0.34 * lean, r * 0.34, r * 0.22 * lean, 0.5, Math.PI * 0.9, Math.PI * 1.9); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-r * 0.82, r * 0.32 * lean, r * 0.36, r * 0.24 * lean, -0.5, -0.4, Math.PI * 0.7); ctx.stroke();
    // 暴露肋骨（尸犬腐烂感）：胸侧三道骨弧 + 暗红肌理
    ctx.strokeStyle = 'rgba(150,45,40,0.55)'; ctx.lineWidth = Math.max(1.4, r * 0.14); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(r * 0.42, -r * 0.42 * lean); ctx.quadraticCurveTo(r * 0.2, 0, r * 0.42, r * 0.42 * lean); ctx.stroke();
    ctx.strokeStyle = bone; ctx.lineWidth = Math.max(1.2, r * 0.1);
    for (var rib = 0; rib < 3; rib++) {
      var rx = r * (0.38 - rib * 0.2);
      ctx.beginPath();
      ctx.moveTo(rx, -r * (0.5 - rib * 0.04) * lean);
      ctx.quadraticCurveTo(rx - r * 0.16, 0, rx, r * (0.5 - rib * 0.04) * lean);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    // 背甲分片（黑曜甲壳）+ 熔岩红裂纹发光
    for (var plate = 0; plate < 4; plate++) {
      var px = r * (0.52 - plate * 0.42), pw = r * (0.6 - plate * 0.05) * lean;
      var pg = ctx.createLinearGradient(px, -pw, px, pw);
      pg.addColorStop(0, king ? '#3b3049' : '#39424e');
      pg.addColorStop(0.5, '#171b23'); pg.addColorStop(1, king ? '#2c2338' : '#2a313c');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.ellipse(px, 0, r * 0.27, pw, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(215,230,250,0.3)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(px, 0, r * 0.27, pw, 0, -Math.PI * 0.75, -Math.PI * 0.15); ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,72,44,' + (king ? 0.95 : 0.7) + ')';
      ctx.lineWidth = king ? 2 : 1.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - r * 0.14, -pw * 0.55);
      ctx.lineTo(px + r * 0.04, -pw * 0.12); ctx.lineTo(px - r * 0.08, pw * 0.3);
      ctx.lineTo(px + r * 0.1, pw * 0.62);
      ctx.stroke(); ctx.restore(); ctx.lineCap = 'butt';
    }
    // 背脊骨刺（双列，犬王成冠状鬃刺）
    var spikes = king ? 7 : 5;
    for (var sk = 0; sk < spikes; sk++) {
      var skx = r * (0.66 - sk * (king ? 0.3 : 0.36));
      var skh = r * (king ? 0.62 : 0.42) * (1 - Math.abs(sk - 2) * 0.1);
      [-1, 1].forEach(function (sd) {
        var sg = ctx.createLinearGradient(skx, sd * r * 0.1, skx - r * 0.2, sd * (r * 0.1 + skh));
        sg.addColorStop(0, boneDk); sg.addColorStop(1, bone);
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(skx + r * 0.15, sd * r * 0.12);
        ctx.quadraticCurveTo(skx - r * 0.02, sd * (r * 0.12 + skh * 0.6), skx - r * 0.24, sd * (r * 0.12 + skh));
        ctx.quadraticCurveTo(skx - r * 0.12, sd * (r * 0.1 + skh * 0.45), skx - r * 0.18, sd * r * 0.08);
        ctx.closePath(); ctx.fill();
      });
    }
    // 锁链项圈：铁链环 + 骷髅坠（犬王金链大坠）
    ctx.strokeStyle = king ? '#8a6a34' : '#565e68';
    ctx.lineWidth = Math.max(1.6, r * 0.13);
    ctx.beginPath(); ctx.ellipse(r * 0.86, 0, r * 0.2, r * 0.52 * lean, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(230,238,248,0.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(r * 0.86, 0, r * 0.2, r * 0.52 * lean, 0, -2.4, -1.2); ctx.stroke();
    for (var lk = 0; lk < 5; lk++) {
      var la = -1.1 + lk * 0.55;
      ctx.strokeStyle = king ? '#c9973f' : '#78828e'; ctx.lineWidth = Math.max(1.1, r * 0.08);
      ctx.beginPath();
      ctx.ellipse(r * 0.86 + Math.cos(la) * r * 0.2, Math.sin(la) * r * 0.52 * lean, r * 0.09, r * 0.13, la, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 肩甲骨板
    [-1, 1].forEach(function (sd) {
      var shg = ctx.createLinearGradient(r * 0.4, sd * r * 0.3, r * 0.95, sd * r * 0.85);
      shg.addColorStop(0, bone); shg.addColorStop(1, boneDk);
      ctx.fillStyle = shg;
      ctx.beginPath();
      ctx.moveTo(r * 0.42, sd * r * 0.28 * lean);
      ctx.quadraticCurveTo(r * 0.85, sd * r * 0.42 * lean, r * 0.92, sd * r * 0.82 * lean);
      ctx.quadraticCurveTo(r * 0.62, sd * r * 0.78 * lean, r * 0.44, sd * r * 0.58 * lean);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(70,58,40,0.7)'; ctx.lineWidth = 1; ctx.stroke();
    });
    // ---- 犬首：骨面具 + 长吻 + 张合下颌 ----
    var hx = r * (1.06 + atk * 0.22);
    // 鬃毛尖刺（头后）
    ctx.fillStyle = fur;
    for (var mn = -3; mn <= 3; mn++) {
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.08, mn * r * 0.15 * lean);
      ctx.lineTo(hx - r * (king ? 0.62 : 0.44), mn * r * 0.3 * lean);
      ctx.lineTo(hx + r * 0.1, mn * r * 0.2 * lean);
      ctx.closePath(); ctx.fill();
    }
    // 立耳（后掠，内耳暗红）
    [-1, 1].forEach(function (sd) {
      ctx.fillStyle = '#161a20';
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.02, sd * r * 0.36 * lean);
      ctx.quadraticCurveTo(hx - r * 0.34, sd * r * 0.86 * lean, hx - r * 0.42, sd * r * 1.02 * lean);
      ctx.quadraticCurveTo(hx + r * 0.16, sd * r * 0.72 * lean, hx + r * 0.34, sd * r * 0.44 * lean);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(190,60,50,0.75)';
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.04, sd * r * 0.44 * lean);
      ctx.lineTo(hx - r * 0.24, sd * r * 0.84 * lean);
      ctx.lineTo(hx + r * 0.22, sd * r * 0.52 * lean);
      ctx.closePath(); ctx.fill();
    });
    // 头骨基底
    var hg = ctx.createLinearGradient(hx, -r * 0.55, hx + r * 0.9, r * 0.55);
    hg.addColorStop(0, furHi); hg.addColorStop(1, '#1e232c');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.12, -r * 0.5 * lean);
    ctx.quadraticCurveTo(hx + r * 0.42, -r * 0.56 * lean, hx + r * 0.72, -r * 0.3 * lean);
    ctx.lineTo(hx + r * 0.98, -r * 0.13 * lean);
    ctx.lineTo(hx + r * 1.0, r * 0.1 * lean);
    ctx.lineTo(hx + r * 0.66, r * 0.34 * lean);
    ctx.quadraticCurveTo(hx + r * 0.2, r * 0.58 * lean, hx - r * 0.12, r * 0.5 * lean);
    ctx.quadraticCurveTo(hx - r * 0.3, 0, hx - r * 0.12, -r * 0.5 * lean);
    ctx.closePath(); ctx.fill();
    // 骨面具（苍白颅骨盖，裂纹+眼窝）
    var mg = ctx.createLinearGradient(hx, -r * 0.5, hx + r * 0.75, r * 0.5);
    mg.addColorStop(0, '#efe6cf'); mg.addColorStop(0.6, bone); mg.addColorStop(1, boneDk);
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.06, -r * 0.46 * lean);
    ctx.quadraticCurveTo(hx + r * 0.4, -r * 0.52 * lean, hx + r * 0.66, -r * 0.3 * lean);
    ctx.lineTo(hx + r * 0.8, -r * 0.1 * lean);
    ctx.lineTo(hx + r * 0.58, r * 0.08 * lean);
    ctx.lineTo(hx + r * 0.66, r * 0.32 * lean);
    ctx.quadraticCurveTo(hx + r * 0.24, r * 0.52 * lean, hx - r * 0.04, r * 0.44 * lean);
    ctx.quadraticCurveTo(hx - r * 0.2, 0, hx - r * 0.06, -r * 0.46 * lean);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,76,52,0.8)'; ctx.lineWidth = 1; ctx.stroke();
    // 面具裂纹
    ctx.strokeStyle = 'rgba(80,66,44,0.75)'; ctx.lineWidth = Math.max(0.8, r * 0.05); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.1, -r * 0.42 * lean); ctx.lineTo(hx + r * 0.26, -r * 0.18 * lean);
    ctx.lineTo(hx + r * 0.16, r * 0.06 * lean);
    ctx.moveTo(hx + r * 0.52, r * 0.4 * lean); ctx.lineTo(hx + r * 0.4, r * 0.16 * lean);
    ctx.stroke(); ctx.lineCap = 'butt';
    // 犬王骨冠双角
    if (king) {
      [-1, 1].forEach(function (sd) {
        var cg = ctx.createLinearGradient(hx, sd * r * 0.3, hx - r * 0.5, sd * r * 1.05);
        cg.addColorStop(0, boneDk); cg.addColorStop(1, '#f2e8d2');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(hx + r * 0.16, sd * r * 0.3 * lean);
        ctx.quadraticCurveTo(hx - r * 0.28, sd * r * 0.78 * lean, hx - r * 0.52, sd * r * 1.12 * lean);
        ctx.quadraticCurveTo(hx - r * 0.06, sd * r * 0.72 * lean, hx + r * 0.36, sd * r * 0.48 * lean);
        ctx.closePath(); ctx.fill();
      });
      // 胸口诡石结晶
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,64,48,0.95)';
      ctx.beginPath();
      ctx.moveTo(r * 0.98, -r * 0.2); ctx.lineTo(r * 1.14, 0); ctx.lineTo(r * 0.98, r * 0.2);
      ctx.lineTo(r * 0.86, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,210,190,0.95)';
      ctx.beginPath(); ctx.arc(r * 1.0, -r * 0.05, r * 0.05, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // 上吻 + 鼻 + 上獠牙
    ctx.fillStyle = '#20252e';
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.55, -r * 0.26 * lean);
    ctx.lineTo(hx + r * 1.06, -r * 0.1 * lean);
    ctx.lineTo(hx + r * 1.08, r * 0.06 * lean);
    ctx.lineTo(hx + r * 0.6, r * 0.14 * lean);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#0d0a10';
    ctx.beginPath(); ctx.ellipse(hx + r * 1.06, -r * 0.02, r * 0.11, r * 0.13 * lean, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,120,100,0.5)';
    ctx.beginPath(); ctx.arc(hx + r * 1.08, -r * 0.05, r * 0.035, 0, Math.PI * 2); ctx.fill();
    // 下颌（张合）+ 舌 + 下獠牙
    var jawDrop = jaw * r * 0.34;
    ctx.fillStyle = '#2c2126';
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.34, r * 0.2 * lean);
    ctx.lineTo(hx + r * 1.0, r * 0.14 * lean + jawDrop);
    ctx.lineTo(hx + r * 0.94, r * 0.34 * lean + jawDrop);
    ctx.quadraticCurveTo(hx + r * 0.5, r * 0.5 * lean + jawDrop * 0.5, hx + r * 0.3, r * 0.38 * lean);
    ctx.closePath(); ctx.fill();
    if (jaw > 0.25) { // 口腔暗红 + 舌
      ctx.fillStyle = 'rgba(120,24,28,0.9)';
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.55, r * 0.14 * lean);
      ctx.lineTo(hx + r * 1.0, r * 0.12 * lean + jawDrop);
      ctx.lineTo(hx + r * 0.6, r * 0.3 * lean + jawDrop * 0.6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#a83a44';
      ctx.beginPath(); ctx.ellipse(hx + r * 0.82, r * 0.2 * lean + jawDrop * 0.72, r * 0.2, r * 0.09 * lean, 0.25, 0, Math.PI * 2); ctx.fill();
    }
    // 獠牙组（上下交错）
    ctx.fillStyle = '#f4ecd8';
    var fangL = king ? 0.42 : 0.3;
    [[0.94, -1, fangL], [0.94, 1, fangL], [0.72, -1, fangL * 0.62], [0.72, 1, fangL * 0.62]].forEach(function (f) {
      ctx.beginPath();
      ctx.moveTo(hx + r * f[0], f[1] * r * 0.13 * lean);
      ctx.lineTo(hx + r * (f[0] - 0.1), f[1] * r * (0.13 + f[2]) * lean);
      ctx.lineTo(hx + r * (f[0] - 0.2), f[1] * r * 0.12 * lean);
      ctx.closePath(); ctx.fill();
    });
    [[0.88, -1], [0.88, 1]].forEach(function (f) { // 下獠牙向上
      ctx.beginPath();
      ctx.moveTo(hx + r * f[0], f[1] * r * 0.16 * lean + jawDrop);
      ctx.lineTo(hx + r * (f[0] - 0.06), f[1] * r * 0.34 * lean + jawDrop * 0.4);
      ctx.lineTo(hx + r * (f[0] - 0.16), f[1] * r * 0.15 * lean + jawDrop);
      ctx.closePath(); ctx.fill();
    });
    // 眼窝 + 燃烧红眼 + 眉骨怒纹
    [-1, 1].forEach(function (sd) {
      ctx.fillStyle = '#120a0c';
      ctx.beginPath(); ctx.ellipse(hx + r * 0.42, sd * r * 0.27 * lean, r * 0.15, r * 0.13 * lean, sd * 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(hx + r * 0.44, sd * r * 0.27 * lean, 0, hx + r * 0.44, sd * r * 0.27 * lean, r * 0.34);
      eg.addColorStop(0, 'rgba(255,70,45,0.95)'); eg.addColorStop(0.4, 'rgba(255,50,35,0.5)'); eg.addColorStop(1, 'rgba(255,50,35,0)');
      ctx.fillStyle = eg;
      ctx.fillRect(hx + r * 0.44 - r * 0.36, sd * r * 0.27 * lean - r * 0.36, r * 0.72, r * 0.72);
      ctx.fillStyle = '#ffd9c9';
      ctx.beginPath(); ctx.arc(hx + r * 0.46, sd * r * 0.27 * lean, Math.max(1.2, r * 0.055), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(60,48,32,0.9)'; ctx.lineWidth = Math.max(1.2, r * 0.09); ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.24, sd * r * 0.42 * lean);
      ctx.lineTo(hx + r * 0.58, sd * r * 0.2 * lean);
      ctx.stroke(); ctx.lineCap = 'butt';
    });
    // 攻击爪击弧光
    if (atk > 0.25) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,170,110,' + (atk * 0.8) + ')';
      ctx.lineWidth = Math.max(1.6, r * 0.12); ctx.lineCap = 'round';
      [-0.55, 0, 0.55].forEach(function (off) {
        ctx.beginPath();
        ctx.arc(r * 1.15, off * r * lean, r * 0.95, -0.5 + atk * 0.5, 0.15 + atk * 0.5);
        ctx.stroke();
      });
      ctx.restore(); ctx.lineCap = 'butt';
    }
    // 口鼻黑雾吐息
    if (!deadP) {
      var br = (t * 0.45 + (e.seed || 0)) % 1;
      ctx.fillStyle = 'rgba(16,20,28,' + (0.32 * (1 - br)) + ')';
      ctx.beginPath();
      ctx.ellipse(hx + r * (1.2 + br * 0.8), Math.sin(t * 2 + br * 4) * r * 0.12,
        r * (0.16 + br * 0.3), r * (0.1 + br * 0.18) * lean, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  },


  _drawMist: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var sway = Math.sin(t * 2.2 + (e.seed || 0)) * r * 0.14;
    // 雾体：层叠半透明雾团凝成人形（无实体、边缘飘散）
    for (var i = 5; i >= 0; i--) {
      var p = i / 5;
      var rad = r * (0.55 + p * 0.75);
      var cx = -r * 0.5 + p * r * 0.9 + Math.sin(t * 2.6 + i * 1.4) * r * 0.12;
      var cy = sway * p + Math.cos(t * 2.1 + i) * r * 0.16;
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, 'rgba(150,175,200,' + (0.34 - p * 0.12) + ')');
      g.addColorStop(0.65, 'rgba(90,110,135,' + (0.22 - p * 0.08) + ')');
      g.addColorStop(1, 'rgba(60,80,105,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(cx, cy, rad * 1.25, rad * 0.92, 0.3, 0, Math.PI * 2); ctx.fill();
    }
    // 拖尾雾丝
    ctx.strokeStyle = 'rgba(150,175,200,0.35)'; ctx.lineWidth = r * 0.16; ctx.lineCap = 'round';
    for (var w = -1; w <= 1; w++) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, w * r * 0.4);
      ctx.quadraticCurveTo(-r * 1.5, w * r * 0.7 + Math.sin(t * 3 + w) * r * 0.2,
        -r * 2.3, w * r * 0.5 + Math.cos(t * 2.4 + w * 2) * r * 0.3);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    // 雾中双眼（苍白蓝）+ 裂口
    [-1, 1].forEach(function (sd) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(r * 0.62, sd * r * 0.3 + sway, 0, r * 0.62, sd * r * 0.3 + sway, r * 0.4);
      eg.addColorStop(0, 'rgba(190,230,255,0.95)'); eg.addColorStop(1, 'rgba(140,200,255,0)');
      ctx.fillStyle = eg;
      ctx.fillRect(r * 0.62 - r * 0.42, sd * r * 0.3 + sway - r * 0.42, r * 0.84, r * 0.84);
      ctx.restore();
      ctx.fillStyle = '#eaf6ff';
      ctx.beginPath(); ctx.ellipse(r * 0.64, sd * r * 0.3 + sway, r * 0.1, r * 0.15, sd * 0.3, 0, Math.PI * 2); ctx.fill();
    });
    ctx.strokeStyle = 'rgba(10,16,24,0.75)'; ctx.lineWidth = r * 0.12; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(r * 0.55, -r * 0.18 + sway);
    ctx.quadraticCurveTo(r * 0.85, sway, r * 0.55, r * 0.18 + sway);
    ctx.stroke(); ctx.lineCap = 'butt';
  },

  _drawSplitter: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var wob = Math.sin(t * 2.6) * 0.06;
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    // 肿胀躯体（暗紫肉瘤质感）
    var bg = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.2, 0, 0, r * 1.45);
    bg.addColorStop(0, '#6a4456'); bg.addColorStop(0.55, '#472b3a'); bg.addColorStop(1, '#2a1a26');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * (1.28 + wob), r * (1.02 - wob), 0, 0, Math.PI * 2); ctx.fill();
    // 肉瘤疙瘩
    [[-0.7, -0.55, 0.3], [-0.2, 0.72, 0.36], [0.35, -0.78, 0.28], [-0.95, 0.3, 0.24]].forEach(function (bump) {
      ctx.fillStyle = 'rgba(140,90,110,0.75)';
      ctx.beginPath(); ctx.arc(bump[0] * r, bump[1] * r, bump[2] * r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(230,190,200,0.5)';
      ctx.beginPath(); ctx.arc(bump[0] * r - bump[2] * r * 0.3, bump[1] * r - bump[2] * r * 0.35, bump[2] * r * 0.36, 0, Math.PI * 2); ctx.fill();
    });
    // 短腿
    ctx.strokeStyle = '#33202c'; ctx.lineWidth = r * 0.3; ctx.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      var sw = Math.sin(t * 2.6 + (sd > 0 ? Math.PI : 0)) * r * 0.24;
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, sd * r * 0.72);
      ctx.lineTo(-r * 0.62 + sw, sd * r * 1.18);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.55, sd * r * 0.72);
      ctx.lineTo(r * 0.66 - sw, sd * r * 1.18);
      ctx.stroke();
    });
    ctx.lineCap = 'butt';
    // 腹腔裂口（标志）：纵裂大口 + 参差獠牙 + 里面钻动的小犬影
    var open = 0.34 + atk * 0.3 + Math.max(0, Math.sin(t * 1.8)) * 0.14;
    ctx.fillStyle = '#160a10';
    ctx.beginPath();
    ctx.ellipse(r * 0.52, 0, r * 0.52, r * open, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(150,40,50,0.85)';
    ctx.beginPath();
    ctx.ellipse(r * 0.48, 0, r * 0.4, r * open * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(20,12,16,0.9)';
    ctx.beginPath(); ctx.ellipse(r * 0.55, Math.sin(t * 3.4) * r * 0.1, r * 0.2, r * 0.14, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff5a45';
    ctx.beginPath(); ctx.arc(r * 0.68, Math.sin(t * 3.4) * r * 0.1 - r * 0.05, r * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.68, Math.sin(t * 3.4) * r * 0.1 + r * 0.07, r * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8dcc0';
    for (var fi = 0; fi < 7; fi++) {
      var fa = -1.25 + fi * 0.42;
      var fx = r * 0.52 + Math.cos(fa) * r * 0.5, fy = Math.sin(fa) * r * open;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx - Math.cos(fa) * r * 0.24, fy - Math.sin(fa) * r * 0.24);
      ctx.lineTo(fx + r * 0.1, fy + (fa > 0 ? -r * 0.08 : r * 0.08));
      ctx.closePath(); ctx.fill();
    }
    // 头顶小眼群
    [[0.95, -0.55], [1.05, 0.5], [0.8, -0.85]].forEach(function (eye) {
      ctx.fillStyle = '#120a0c';
      ctx.beginPath(); ctx.arc(eye[0] * r, eye[1] * r, r * 0.13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff6a50';
      ctx.beginPath(); ctx.arc(eye[0] * r + r * 0.03, eye[1] * r, r * 0.06, 0, Math.PI * 2); ctx.fill();
    });
  },

  _drawBonewing: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var flap = deadP ? 0.2 : Math.sin(t * 4.6);
    var bone = '#ddd2b8', boneDk = '#a89a7c';
    // 双翼：骨架翼指 + 破膜
    [-1, 1].forEach(function (sd) {
      var lift = flap * r * 0.55 * sd;
      ctx.fillStyle = 'rgba(52,42,52,0.88)';
      ctx.beginPath();
      ctx.moveTo(r * 0.25, sd * r * 0.3);
      ctx.quadraticCurveTo(-r * 0.5, sd * r * 1.7 + lift, -r * 1.85, sd * r * 2.15 + lift * 1.25);
      ctx.quadraticCurveTo(-r * 1.35, sd * r * 1.25 + lift * 0.7, -r * 1.55, sd * r * 0.72 + lift * 0.4);
      ctx.quadraticCurveTo(-r * 0.85, sd * r * 0.95 + lift * 0.35, -r * 0.9, sd * r * 0.35);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = bone; ctx.lineCap = 'round';
      ctx.lineWidth = r * 0.13;
      ctx.beginPath();
      ctx.moveTo(r * 0.25, sd * r * 0.3);
      ctx.quadraticCurveTo(-r * 0.5, sd * r * 1.7 + lift, -r * 1.85, sd * r * 2.15 + lift * 1.25);
      ctx.stroke();
      ctx.lineWidth = r * 0.07;
      [[-0.5, 1.55], [-1.05, 1.5], [-1.5, 1.15]].forEach(function (fp) {
        ctx.beginPath();
        ctx.moveTo(r * 0.1, sd * r * 0.32);
        ctx.lineTo(fp[0] * r, sd * fp[1] * r + lift * (fp[1] / 1.7));
        ctx.stroke();
      });
      ctx.lineCap = 'butt';
      // 翼爪
      ctx.fillStyle = bone;
      ctx.beginPath();
      ctx.moveTo(-r * 1.85, sd * r * 2.15 + lift * 1.25);
      ctx.lineTo(-r * 2.2, sd * r * 2.3 + lift * 1.3);
      ctx.lineTo(-r * 1.78, sd * r * 1.95 + lift * 1.18);
      ctx.closePath(); ctx.fill();
    });
    // 瘦长躯干 + 肋骨
    var bg = ctx.createLinearGradient(-r, 0, r, 0);
    bg.addColorStop(0, '#3a3444'); bg.addColorStop(0.6, '#2b2634'); bg.addColorStop(1, '#1d1a26');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.05, r * 0.52, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(221,210,184,0.85)'; ctx.lineWidth = r * 0.08;
    for (var rib = 0; rib < 4; rib++) {
      ctx.beginPath();
      ctx.ellipse(r * (0.42 - rib * 0.3), 0, r * 0.16, r * (0.5 - rib * 0.045), 0, -1.25, 1.25);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(r * (0.42 - rib * 0.3), 0, r * 0.16, r * (0.5 - rib * 0.045), 0, Math.PI - 1.25, Math.PI + 1.25);
      ctx.stroke();
    }
    // 长尾骨节
    ctx.strokeStyle = boneDk; ctx.lineCap = 'round';
    for (var ts2 = 0; ts2 < 4; ts2++) {
      ctx.lineWidth = Math.max(1.4, r * (0.13 - ts2 * 0.025));
      ctx.beginPath();
      ctx.moveTo(-r * (0.95 + ts2 * 0.34), Math.sin(t * 3 + ts2) * r * 0.1);
      ctx.lineTo(-r * (1.29 + ts2 * 0.34), Math.sin(t * 3 + ts2 + 0.7) * r * 0.14);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.moveTo(-r * 2.3, Math.sin(t * 3 + 3.4) * r * 0.14);
    ctx.lineTo(-r * 2.72, Math.sin(t * 3 + 3.4) * r * 0.14 - r * 0.22);
    ctx.lineTo(-r * 2.62, Math.sin(t * 3 + 3.4) * r * 0.14 + r * 0.16);
    ctx.closePath(); ctx.fill();
    // 头：尖喙骨面 + 红眼 + 耳羽骨刺
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.moveTo(r * 0.72, -r * 0.34);
    ctx.quadraticCurveTo(r * 1.25, -r * 0.3, r * 1.78, 0);
    ctx.quadraticCurveTo(r * 1.25, r * 0.3, r * 0.72, r * 0.34);
    ctx.quadraticCurveTo(r * 0.58, 0, r * 0.72, -r * 0.34);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,104,78,0.8)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(r * 1.15, -r * 0.2); ctx.lineTo(r * 1.72, 0); ctx.lineTo(r * 1.15, r * 0.2); ctx.stroke();
    [-1, 1].forEach(function (sd) {
      ctx.fillStyle = '#16090c';
      ctx.beginPath(); ctx.ellipse(r * 0.95, sd * r * 0.24, r * 0.13, r * 0.11, sd * 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var eg2 = ctx.createRadialGradient(r * 0.97, sd * r * 0.24, 0, r * 0.97, sd * r * 0.24, r * 0.3);
      eg2.addColorStop(0, 'rgba(255,70,45,0.95)'); eg2.addColorStop(1, 'rgba(255,50,35,0)');
      ctx.fillStyle = eg2;
      ctx.fillRect(r * 0.97 - r * 0.32, sd * r * 0.24 - r * 0.32, r * 0.64, r * 0.64);
      ctx.restore();
      ctx.fillStyle = bone;
      ctx.beginPath();
      ctx.moveTo(r * 0.7, sd * r * 0.3);
      ctx.lineTo(r * 0.38, sd * r * 0.78);
      ctx.lineTo(r * 0.88, sd * r * 0.42);
      ctx.closePath(); ctx.fill();
    });
    // 利爪前探
    ctx.strokeStyle = bone; ctx.lineWidth = r * 0.09; ctx.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      ctx.moveTo(r * 0.55, sd * r * 0.42);
      ctx.lineTo(r * 1.05, sd * r * 0.72);
      ctx.stroke();
      for (var cl = -1; cl <= 1; cl++) {
        ctx.beginPath();
        ctx.moveTo(r * 1.05, sd * r * 0.72);
        ctx.lineTo(r * 1.32, sd * r * 0.72 + cl * r * 0.16);
        ctx.stroke();
      }
    });
    ctx.lineCap = 'butt';
  },

  _drawBrute: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var step = Math.sin(t * 1.9);
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var bone = '#d9cfb4', boneDk = '#a89a7c';
    // 双腿（粗壮，脚爪）
    [-1, 1].forEach(function (sd) {
      var sw = sd * step * r * 0.22;
      ctx.strokeStyle = sd < 0 ? '#1d2129' : '#2b313c';
      ctx.lineWidth = r * 0.42; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.25, sd * r * 0.42);
      ctx.lineTo(-r * 0.55 + sw, sd * r * 0.82);
      ctx.lineTo(-r * 0.3 + sw * 1.4, sd * r * 1.12);
      ctx.stroke();
      ctx.strokeStyle = bone; ctx.lineWidth = r * 0.09;
      for (var toe = -1; toe <= 1; toe++) {
        ctx.beginPath();
        ctx.moveTo(-r * 0.3 + sw * 1.4, sd * r * 1.12);
        ctx.lineTo(-r * 0.02 + sw * 1.4, sd * r * 1.12 + toe * r * 0.14);
        ctx.stroke();
      }
    });
    ctx.lineCap = 'butt';
    // 佝偻躯干（大肚+厚背）
    var bg = ctx.createLinearGradient(-r, -r, r * 0.9, r);
    bg.addColorStop(0, '#454f5c'); bg.addColorStop(0.5, '#2e3540'); bg.addColorStop(1, '#1b1f27');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(r * 0.72, -r * 0.42);
    ctx.quadraticCurveTo(r * 0.3, -r * 1.02, -r * 0.42, -r * 0.92);
    ctx.quadraticCurveTo(-r * 1.12, -r * 0.6, -r * 1.05, 0);
    ctx.quadraticCurveTo(-r * 1.12, r * 0.6, -r * 0.42, r * 0.92);
    ctx.quadraticCurveTo(r * 0.3, r * 1.02, r * 0.72, r * 0.42);
    ctx.quadraticCurveTo(r * 0.92, 0, r * 0.72, -r * 0.42);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(8,10,14,0.85)'; ctx.lineWidth = 1.6; ctx.stroke();
    // 腹肌/胸肌轮廓 + 腰布
    ctx.strokeStyle = 'rgba(205,220,240,0.2)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(r * 0.28, -r * 0.36, r * 0.4, r * 0.26, 0.4, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(r * 0.28, r * 0.36, r * 0.4, r * 0.26, -0.4, 0, Math.PI); ctx.stroke();
    ctx.fillStyle = '#4a3423';
    ctx.beginPath(); ctx.ellipse(-r * 0.52, 0, r * 0.3, r * 0.78, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,8,0.8)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(-r * 0.52, 0, r * 0.3, r * 0.78, 0, -1.2, 1.2); ctx.stroke();
    // 背甲 + 骨刺 + 红裂纹
    for (var plate = 0; plate < 3; plate++) {
      var px = -r * (0.18 + plate * 0.34);
      ctx.fillStyle = plate % 2 ? '#232833' : '#313a46';
      ctx.beginPath(); ctx.ellipse(px, 0, r * 0.26, r * (0.72 - plate * 0.08), 0, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,72,44,0.75)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - r * 0.1, -r * 0.4); ctx.lineTo(px + r * 0.06, 0); ctx.lineTo(px - r * 0.08, r * 0.42);
      ctx.stroke(); ctx.restore(); ctx.lineCap = 'butt';
    }
    for (var sk = 0; sk < 5; sk++) {
      var sa = Math.PI + (sk - 2) * 0.42;
      var sx0 = Math.cos(sa) * r * 0.95, sy0 = Math.sin(sa) * r * 0.88;
      ctx.fillStyle = sk % 2 ? boneDk : bone;
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(Math.cos(sa) * r * 1.52, Math.sin(sa) * r * 1.44);
      ctx.lineTo(Math.cos(sa + 0.2) * r * 0.95, Math.sin(sa + 0.2) * r * 0.88);
      ctx.closePath(); ctx.fill();
    }
    // 巨臂（长臂垂地，攻击时抡砸）+ 骨甲肩 + 巨爪
    [-1, 1].forEach(function (sd) {
      var swing = atk * r * 0.85, sway = Math.sin(t * 1.9 + sd) * r * 0.08;
      var shX = r * 0.42, shY = sd * r * 0.72;
      var elX = r * 0.78 + swing * 0.4, elY = sd * r * 1.18 + sway;
      var fistX = r * (1.02 + atk * 0.55), fistY = sd * r * (1.34 - atk * 0.34) + sway;
      ctx.strokeStyle = sd < 0 ? '#222833' : '#39424e';
      ctx.lineWidth = r * 0.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(elX, elY); ctx.lineTo(fistX, fistY); ctx.stroke();
      ctx.strokeStyle = 'rgba(205,220,240,0.25)'; ctx.lineWidth = r * 0.1;
      ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(elX, elY); ctx.stroke();
      // 肩甲骨板
      var shg = ctx.createLinearGradient(shX - r * 0.3, shY, shX + r * 0.4, shY + sd * r * 0.4);
      shg.addColorStop(0, bone); shg.addColorStop(1, boneDk);
      ctx.fillStyle = shg;
      ctx.beginPath(); ctx.ellipse(shX, shY, r * 0.42, r * 0.36, sd * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(70,58,40,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = bone;
      ctx.beginPath();
      ctx.moveTo(shX - r * 0.1, shY + sd * r * 0.24);
      ctx.lineTo(shX - r * 0.42, shY + sd * r * 0.66);
      ctx.lineTo(shX + r * 0.2, shY + sd * r * 0.36);
      ctx.closePath(); ctx.fill();
      // 拳 + 三根巨爪
      ctx.fillStyle = '#2b313c';
      ctx.beginPath(); ctx.arc(fistX, fistY, r * 0.27, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = bone; ctx.lineWidth = r * 0.11; ctx.lineCap = 'round';
      for (var cl = -1; cl <= 1; cl++) {
        ctx.beginPath();
        ctx.moveTo(fistX + r * 0.16, fistY + cl * r * 0.16);
        ctx.quadraticCurveTo(fistX + r * 0.52, fistY + cl * r * 0.24, fistX + r * 0.66, fistY + cl * r * 0.34);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    });
    // 头颅：巨眼 + 眉骨 + 血盆口 + 双角
    var hx = r * (0.78 + atk * 0.18);
    [-1, 1].forEach(function (sd) {
      ctx.fillStyle = boneDk;
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.18, sd * r * 0.34);
      ctx.quadraticCurveTo(hx - r * 0.62, sd * r * 0.72, hx - r * 0.78, sd * r * 1.02);
      ctx.quadraticCurveTo(hx - r * 0.28, sd * r * 0.66, hx + r * 0.12, sd * r * 0.5);
      ctx.closePath(); ctx.fill();
    });
    var hg = ctx.createRadialGradient(hx - r * 0.1, -r * 0.15, r * 0.1, hx, 0, r * 0.72);
    hg.addColorStop(0, '#4c5766'); hg.addColorStop(1, '#20262f');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(hx, 0, r * 0.62, r * 0.58, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(8,10,14,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
    // 眉骨
    ctx.fillStyle = '#171c24';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.3, 0, r * 0.34, r * 0.5, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
    // 巨眼（血丝/虹膜/瞳孔随攻击收缩，眨眼）
    var blink = (Math.sin(t * 0.9 + (e.seed || 0)) > 0.985 && !deadP) ? 0.18 : 1;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(hx + r * 0.34, 0, r * 0.4, r * 0.42 * blink, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#e9e0c8';
    ctx.fillRect(hx - r * 0.1, -r * 0.45, r * 0.9, r * 0.9);
    ctx.strokeStyle = 'rgba(180,40,40,0.75)'; ctx.lineWidth = 1.1;
    for (var vn = 0; vn < 7; vn++) {
      var va = vn / 7 * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.34 + Math.cos(va) * r * 0.38, Math.sin(va) * r * 0.4);
      ctx.quadraticCurveTo(hx + r * 0.34 + Math.cos(va + 0.3) * r * 0.28, Math.sin(va + 0.3) * r * 0.3,
        hx + r * 0.34 + Math.cos(va) * r * 0.2, Math.sin(va) * r * 0.2);
      ctx.stroke();
    }
    var ig = ctx.createRadialGradient(hx + r * 0.4, 0, 0, hx + r * 0.34, 0, r * 0.26);
    ig.addColorStop(0, '#ff7a52'); ig.addColorStop(0.55, '#c1272d'); ig.addColorStop(1, '#5e0f18');
    ctx.fillStyle = ig;
    ctx.beginPath(); ctx.arc(hx + r * 0.38, 0, r * 0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0d0408';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.44, 0, r * (0.1 - atk * 0.035), r * 0.17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.arc(hx + r * 0.48, -r * 0.1, r * 0.055, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(10,8,10,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(hx + r * 0.34, 0, r * 0.4, r * 0.42 * blink, 0, 0, Math.PI * 2); ctx.stroke();
    // 大嘴獠牙（眼下）
    var jaw = 0.15 + atk * 0.5;
    ctx.fillStyle = '#3d1420';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.52, 0, r * 0.2, r * (0.34 + jaw * 0.22), 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
    ctx.fillStyle = '#f4ecd8';
    [-0.3, -0.12, 0.12, 0.3].forEach(function (off) {
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.6, off * r);
      ctx.lineTo(hx + r * 0.86, off * r * 1.25);
      ctx.lineTo(hx + r * 0.58, off * r + r * 0.09);
      ctx.closePath(); ctx.fill();
    });
    if (atk > 0.3) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,170,110,' + atk * 0.75 + ')'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      [-0.8, 0, 0.8].forEach(function (off) {
        ctx.beginPath(); ctx.arc(r * 1.2, off * r, r * 1.05, -0.45 + atk * 0.45, 0.2 + atk * 0.45); ctx.stroke();
      });
      ctx.restore(); ctx.lineCap = 'butt';
    }
  },

  _drawBoss: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var bone = '#ddd2ba', boneDk = '#a89a7c';
    // 破损披风（身后飘动，暗红内衬）
    var flut = Math.sin(t * 2.6) * r * 0.1;
    var cg = ctx.createLinearGradient(-r * 1.7, 0, r * 0.2, 0);
    cg.addColorStop(0, '#120e1a'); cg.addColorStop(1, '#2c2138');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(r * 0.1, -r * 0.72);
    ctx.quadraticCurveTo(-r * 1.15, -r * 1.05 + flut, -r * 1.78, -r * 0.62 + flut);
    ctx.lineTo(-r * 1.5, -r * 0.3); ctx.lineTo(-r * 1.72, 0); ctx.lineTo(-r * 1.44, r * 0.34);
    ctx.lineTo(-r * 1.74, r * 0.66 - flut);
    ctx.quadraticCurveTo(-r * 1.1, r * 1.02 - flut, r * 0.1, r * 0.72);
    ctx.quadraticCurveTo(-r * 0.35, 0, r * 0.1, -r * 0.72);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(165,48,42,0.85)'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 1.78, -r * 0.62 + flut);
    ctx.lineTo(-r * 1.5, -r * 0.3); ctx.lineTo(-r * 1.72, 0); ctx.lineTo(-r * 1.44, r * 0.34);
    ctx.lineTo(-r * 1.74, r * 0.66 - flut);
    ctx.stroke(); ctx.lineJoin = 'miter';
    // 战裙甲片
    for (var sk = -2; sk <= 2; sk++) {
      ctx.fillStyle = sk % 2 ? '#241c30' : '#332842';
      ctx.beginPath();
      ctx.moveTo(-r * 0.52, sk * r * 0.3);
      ctx.lineTo(-r * 1.02, sk * r * 0.42);
      ctx.lineTo(-r * 0.94, sk * r * 0.42 + r * 0.2);
      ctx.lineTo(-r * 0.48, sk * r * 0.3 + r * 0.18);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(201,151,63,0.5)'; ctx.lineWidth = 1; ctx.stroke();
    }
    // 甲胄躯干（层叠甲片+金边+红裂纹）
    var bg = ctx.createLinearGradient(-r * 0.7, -r * 0.9, r * 0.8, r * 0.9);
    bg.addColorStop(0, '#3d3050'); bg.addColorStop(0.5, '#241c33'); bg.addColorStop(1, '#151020');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(r * 0.72, -r * 0.4);
    ctx.quadraticCurveTo(r * 0.42, -r * 0.92, -r * 0.3, -r * 0.86);
    ctx.quadraticCurveTo(-r * 0.85, -r * 0.55, -r * 0.78, 0);
    ctx.quadraticCurveTo(-r * 0.85, r * 0.55, -r * 0.3, r * 0.86);
    ctx.quadraticCurveTo(r * 0.42, r * 0.92, r * 0.72, r * 0.4);
    ctx.quadraticCurveTo(r * 0.9, 0, r * 0.72, -r * 0.4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(201,151,63,0.65)'; ctx.lineWidth = 1.6; ctx.stroke();
    for (var lam = 0; lam < 4; lam++) {
      var lx = r * (0.42 - lam * 0.3);
      ctx.strokeStyle = 'rgba(201,151,63,' + (0.55 - lam * 0.08) + ')'; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(lx, -r * (0.72 - lam * 0.05));
      ctx.quadraticCurveTo(lx + r * 0.2, 0, lx, r * (0.72 - lam * 0.05));
      ctx.stroke();
      ctx.fillStyle = '#c9973f';
      [-0.45, 0, 0.45].forEach(function (off) {
        ctx.beginPath(); ctx.arc(lx + r * 0.08, off * r, 1.7, 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,64,45,0.9)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.5); ctx.lineTo(-r * 0.18, -r * 0.14); ctx.lineTo(-r * 0.42, r * 0.3);
    ctx.lineTo(-r * 0.08, r * 0.62);
    ctx.moveTo(r * 0.3, -r * 0.62); ctx.lineTo(r * 0.48, -r * 0.28);
    ctx.stroke(); ctx.restore(); ctx.lineCap = 'butt';
    // 胸口诡石核心
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    var coreG = ctx.createRadialGradient(r * 0.52, 0, 0, r * 0.52, 0, r * 0.42);
    coreG.addColorStop(0, 'rgba(255,120,90,0.95)'); coreG.addColorStop(0.35, 'rgba(220,45,40,0.75)');
    coreG.addColorStop(1, 'rgba(220,45,40,0)');
    ctx.fillStyle = coreG; ctx.fillRect(r * 0.52 - r * 0.45, -r * 0.45, r * 0.9, r * 0.9);
    ctx.fillStyle = '#ff5a44';
    ctx.beginPath();
    ctx.moveTo(r * 0.52, -r * 0.24); ctx.lineTo(r * 0.68, 0); ctx.lineTo(r * 0.52, r * 0.24);
    ctx.lineTo(r * 0.38, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
    // 肩甲（层叠+骨刺）+ 双臂
    [-1, 1].forEach(function (sd) {
      var shX = r * 0.3, shY = sd * r * 0.84;
      for (var layer = 0; layer < 3; layer++) {
        ctx.fillStyle = ['#3d3050', '#2e2440', '#201830'][layer];
        ctx.beginPath();
        ctx.ellipse(shX - layer * r * 0.07, shY + sd * layer * r * 0.13,
          r * (0.46 - layer * 0.05), r * (0.38 - layer * 0.04), sd * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(201,151,63,0.55)'; ctx.lineWidth = 1.2; ctx.stroke();
      }
      ctx.fillStyle = bone;
      ctx.beginPath();
      ctx.moveTo(shX - r * 0.12, shY + sd * r * 0.3);
      ctx.lineTo(shX - r * 0.52, shY + sd * r * 0.78);
      ctx.lineTo(shX + r * 0.24, shY + sd * r * 0.44);
      ctx.closePath(); ctx.fill();
      // 手臂（持戟侧随攻击挥动）
      var isWeapon = sd > 0;
      var handX = r * (0.78 + (isWeapon ? atk * 0.5 : 0.08));
      var handY = sd * r * (1.08 - (isWeapon ? atk * 0.42 : 0));
      ctx.strokeStyle = '#241c33'; ctx.lineWidth = r * 0.3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(shX, shY);
      ctx.quadraticCurveTo(r * 0.72, sd * r * 1.05, handX, handY); ctx.stroke();
      ctx.strokeStyle = 'rgba(201,151,63,0.6)'; ctx.lineWidth = r * 0.09;
      ctx.beginPath(); ctx.moveTo(r * 0.62, sd * r * 1.0); ctx.lineTo(handX, handY); ctx.stroke();
      ctx.fillStyle = boneDk;
      ctx.beginPath(); ctx.arc(handX, handY, r * 0.17, 0, Math.PI * 2); ctx.fill();
      ctx.lineCap = 'butt';
    });
    // 长戟（攻击横扫，弧光残影）
    var sweep = atk * 1.15;
    ctx.save();
    ctx.translate(r * 0.78, r * 1.08);
    ctx.rotate(-0.32 + sweep);
    ctx.strokeStyle = '#4a3421'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-r * 0.85, 0); ctx.lineTo(r * 1.55, 0); ctx.stroke();
    ctx.strokeStyle = 'rgba(201,151,63,0.8)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(r * 1.02, 0); ctx.lineTo(r * 1.16, 0); ctx.stroke();
    var bladeG = ctx.createLinearGradient(r * 1.15, -r * 0.3, r * 1.95, r * 0.3);
    bladeG.addColorStop(0, '#e8f0f4'); bladeG.addColorStop(0.5, '#9fb2c0'); bladeG.addColorStop(1, '#e8f0f4');
    ctx.fillStyle = bladeG;
    ctx.beginPath();
    ctx.moveTo(r * 1.95, 0); ctx.lineTo(r * 1.42, -r * 0.17); ctx.lineTo(r * 1.3, 0);
    ctx.lineTo(r * 1.42, r * 0.17); ctx.closePath(); ctx.fill();
    ctx.beginPath(); // 月牙刃
    ctx.moveTo(r * 1.34, -r * 0.06);
    ctx.quadraticCurveTo(r * 1.05, -r * 0.62, r * 1.42, -r * 0.78);
    ctx.quadraticCurveTo(r * 1.28, -r * 0.38, r * 1.52, -r * 0.1);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b3232a'; // 红缨
    ctx.beginPath();
    ctx.moveTo(r * 1.12, 0);
    ctx.quadraticCurveTo(r * 0.9, r * 0.34 + Math.sin(t * 6) * r * 0.06, r * 1.02, r * 0.58);
    ctx.quadraticCurveTo(r * 1.2, r * 0.3, r * 1.24, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore(); ctx.lineCap = 'butt';
    if (atk > 0.2) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,180,110,' + atk * 0.8 + ')'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(r * 0.78, r * 1.08, r * 1.85, -0.9 + sweep, -0.25 + sweep); ctx.stroke();
      ctx.restore(); ctx.lineCap = 'butt';
    }
    // 无面头颅：苍白面具 + 红角 + 血痕 + 冠刺
    var hx = r * 0.82;
    [-1, 1].forEach(function (sd) {
      var hornG = ctx.createLinearGradient(hx, sd * r * 0.3, hx - r * 0.7, sd * r * 1.1);
      hornG.addColorStop(0, '#7e1a22'); hornG.addColorStop(1, '#d63a34');
      ctx.fillStyle = hornG;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.05, sd * r * 0.3);
      ctx.quadraticCurveTo(hx - r * 0.42, sd * r * 0.82, hx - r * 0.72, sd * r * 1.08);
      ctx.quadraticCurveTo(hx - r * 0.3, sd * r * 0.68, hx + r * 0.34, sd * r * 0.46);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,170,140,0.55)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.05, sd * r * 0.42);
      ctx.quadraticCurveTo(hx - r * 0.4, sd * r * 0.8, hx - r * 0.62, sd * r * 1.0);
      ctx.stroke();
    });
    var mg = ctx.createRadialGradient(hx - r * 0.12, -r * 0.16, r * 0.08, hx, 0, r * 0.62);
    mg.addColorStop(0, '#f2ead8'); mg.addColorStop(0.65, bone); mg.addColorStop(1, boneDk);
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.ellipse(hx, 0, r * 0.52, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(90,76,52,0.85)'; ctx.lineWidth = 1.6; ctx.stroke();
    // 面具裂纹
    ctx.strokeStyle = 'rgba(80,66,44,0.8)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.28, -r * 0.4); ctx.lineTo(hx - r * 0.08, -r * 0.14); ctx.lineTo(hx - r * 0.24, r * 0.14);
    ctx.moveTo(hx + r * 0.18, r * 0.44); ctx.lineTo(hx + r * 0.3, r * 0.2);
    ctx.stroke(); ctx.lineCap = 'butt';
    // 无面：两道燃烧竖痕（眼）+ 一道横痕（口）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    [-1, 1].forEach(function (sd) {
      var eg = ctx.createRadialGradient(hx + r * 0.36, sd * r * 0.2, 0, hx + r * 0.36, sd * r * 0.2, r * 0.34);
      eg.addColorStop(0, 'rgba(255,70,45,0.95)'); eg.addColorStop(1, 'rgba(255,50,35,0)');
      ctx.fillStyle = eg;
      ctx.fillRect(hx + r * 0.36 - r * 0.36, sd * r * 0.2 - r * 0.36, r * 0.72, r * 0.72);
      ctx.fillStyle = '#ff4636';
      ctx.beginPath(); ctx.ellipse(hx + r * 0.4, sd * r * 0.2, r * 0.055, r * 0.17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,220,200,0.95)';
      ctx.beginPath(); ctx.ellipse(hx + r * 0.42, sd * r * 0.2, r * 0.022, r * 0.09, 0, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = 'rgba(255,70,50,0.85)';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.46, 0, r * 0.04, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 血泪痕
    ctx.strokeStyle = 'rgba(160,30,34,0.75)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.38, sd * r * 0.34);
      ctx.quadraticCurveTo(hx + r * 0.3, sd * r * 0.46, hx + r * 0.18, sd * r * 0.5);
      ctx.stroke();
    });
    ctx.lineCap = 'butt';
    // 王者光圈（双环旋转刻度）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,130,80,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.42, r * 1.3, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,190,110,0.75)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (var tick = 0; tick < 8; tick++) {
      var ta = t * 0.7 + tick / 8 * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ta) * r * 1.42, Math.sin(ta) * r * 1.3);
      ctx.lineTo(Math.cos(ta) * r * 1.56, Math.sin(ta) * r * 1.44);
      ctx.stroke();
    }
    ctx.restore(); ctx.lineCap = 'butt';
  },

  // 箭矢 + 诡物（剪影 + 眼睛优先：雾里先看到轮廓和眼睛）
  draw: function (ctx, state) {
    var i;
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
        ctx.globalAlpha = a;
        ctx.fillStyle = '#fff3d6';
        ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // 死亡消散：翻倒 + 下沉 + 黑雾升腾
    if (state.corpses) for (i = 0; i < state.corpses.length; i++) {
      var cp = state.corpses[i];
      var p = 1 - Math.max(0, cp.life) / cp.max; // 0→1
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p * 1.15);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(cp.x + 3, cp.y + cp.r * 0.75, cp.r * (1.05 + p * 0.3), cp.r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.translate(cp.x, cp.y + p * cp.r * 0.35);
      ctx.rotate(cp.angle + p * 0.85);
      ctx.scale(1 + p * 0.12, 1 - p * 0.3);
      if (cp.type === 'brute') this._drawBrute(ctx, cp, true);
      else if (cp.type === 'boss') this._drawBoss(ctx, cp, true);
      else if (cp.type === 'mist') this._drawMist(ctx, cp, true);
      else if (cp.type === 'splitter') this._drawSplitter(ctx, cp, true);
      else if (cp.type === 'bonewing') this._drawBonewing(ctx, cp, true);
      else this._drawDog(ctx, cp, true);
      ctx.restore();
      // 黑雾粒子升腾
      ctx.save();
      for (var mp = 0; mp < 6; mp++) {
        var ma = mp * 1.13 + (cp.seed || 0);
        var mx = cp.x + Math.cos(ma) * cp.r * (0.5 + p * 0.9);
        var my = cp.y + Math.sin(ma) * cp.r * 0.5 - p * cp.r * 1.5;
        ctx.fillStyle = 'rgba(18,22,32,' + (0.4 * (1 - p)) + ')';
        ctx.beginPath(); ctx.arc(mx, my, cp.r * (0.22 + p * 0.3), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    for (i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      var r = e.r;
      var bob = Math.sin(e.bob) * 1.5;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath(); ctx.ellipse(e.x + 3, e.y + r * 0.78, r * 1.12, r * 0.44, 0, 0, Math.PI * 2); ctx.fill();
      // 脚下黑雾
      ctx.fillStyle = 'rgba(10,14,22,0.4)';
      ctx.beginPath(); ctx.ellipse(e.x, e.y + r * 0.62, r * 1.35, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      var eyeRgb = (e.type === 'brute') ? '255,90,60' : '255,60,45';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(e.x, e.y - r * 0.25, 0, e.x, e.y - r * 0.25, r * 1.7);
      eg.addColorStop(0, 'rgba(' + eyeRgb + ',0.3)');
      eg.addColorStop(1, 'rgba(' + eyeRgb + ',0)');
      ctx.fillStyle = eg;
      ctx.fillRect(e.x - r * 2, e.y - r * 2, r * 4, r * 4);
      ctx.restore();

      ctx.save();
      var lungeOff = e.lunge > 0 ? Math.sin((0.18 - e.lunge) / 0.18 * Math.PI) * 8 : 0;
      var recoil = e.hit > 0 ? -e.hit * 26 : 0; // 受击后仰
      ctx.translate(e.x + Math.cos(e.angle) * (lungeOff + recoil),
        e.y + bob + Math.sin(e.angle) * (lungeOff + recoil));
      ctx.rotate(e.angle + (e.hit > 0 ? Math.sin(e.hit * 40) * 0.06 : 0));
      if (e.hit > 0) ctx.scale(1 - e.hit * 0.55, 1 + e.hit * 0.4); // 受击挤压
      if (e.type === 'brute') this._drawBrute(ctx, e, false);
      else if (e.type === 'boss') this._drawBoss(ctx, e, false);
      else if (e.type === 'mist') this._drawMist(ctx, e, false);
      else if (e.type === 'splitter') this._drawSplitter(ctx, e, false);
      else if (e.type === 'bonewing') this._drawBonewing(ctx, e, false);
      else this._drawDog(ctx, e, false);
      if (e.pounceT > 0) {
        ctx.strokeStyle = 'rgba(255,120,80,0.55)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 1.6, -r * 0.45); ctx.lineTo(-r * 2.9, -r * 0.45);
        ctx.moveTo(-r * 1.6, r * 0.45); ctx.lineTo(-r * 2.9, r * 0.45);
        ctx.moveTo(-r * 1.6, 0); ctx.lineTo(-r * 2.7, 0);
        ctx.stroke(); ctx.lineCap = 'butt';
      }
      // 受击闪红（贴合轮廓的椭圆，非生硬白圆）
      if (e.hit > 0) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(0.55, e.hit * 4.2);
        ctx.fillStyle = '#ff8a70';
        ctx.beginPath(); ctx.ellipse(0, 0, r * 1.28, r * 1.02, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(170,215,255,0.34)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(e.x, e.y + bob, r * 1.2, r * 1.04, e.angle, 0, Math.PI * 2); ctx.stroke();
      if (e.hp < e.maxHp || e.type === 'brute' || e.type === 'boss' || e.type === 'dogking') {
        var bw = e.type === 'boss' ? 80 : (e.type === 'dogking' ? 72 : (e.type === 'brute' ? 56 : (r + 5) * 2));
        DL.drawBar(ctx, e.x - bw / 2, e.y - r - 18, bw, (e.type === 'boss' || e.type === 'dogking') ? 5 : 3.5,
          e.hp / e.maxHp, '#e0604a',
          (e.type === 'brute' || e.type === 'boss' || e.type === 'dogking')
            ? e.name + ' ' + Math.max(0, Math.ceil(e.hp)) + '/' + e.maxHp : null);
      }
    }
  }
};
