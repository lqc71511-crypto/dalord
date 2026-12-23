// combat.js —— 夜晚诡潮：波次生成、诡物行进/攻击、领主协防、箭矢与诡物渲染
window.DL = window.DL || {};

DL.Combat = {
  // 入夜：按天数生成来袭名单
  startNight: function (state) {
    var list = DL.waveForDay(state.day);
    // v30 雨季无尽怪潮：基础波次×1.65，夜里还会持续增援（见 update）
    var rain = DL.V30 && DL.V30.isRain(state);
    if (rain) {
      var extra = Math.round(list.length * (DL.CONFIG.RAIN.waveMul - 1));
      var pool = ['walker','runner','monkey','mist','worm','splitter','bonewing','brute'];
      for (var ri = 0; ri < extra; ri++) list.push(pool[ri % pool.length]);
      list.push('bride');
      if (DL.V30.rainInfo(state.day).stage === 3) list.push('boss');
      if (DL.UI && DL.UI.banner) DL.UI.banner('雨季怪潮', '第' + DL.V30.rainInfo(state.day).stage + '夜 · 无尽增援 · 掉落翻倍', 'danger');
    }
    if (state.factionAnger > 0) { // v13 攻寨报复：额外诡潮（诡石靠击杀）
      for (var fa = 0; fa < state.factionAnger * 3; fa++) list.push(fa % 3 === 2 ? 'monkey' : 'walker');
      state.factionAnger = 0;
    }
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
      interval: Math.max(0.3, (1.5 - state.day * 0.1) * (rain ? 0.45 : 1)), rain: !!rain, reinforce: 0
    };
    state.enemies = [];
    state.corpses = [];
    state._shieldWarned = false;
    state.phase = 'night';
    return list.length;
  },

  // v30.8 战斗动画弹道：kind=slash挥砍/thrust穿刺/sword飞剑/magic魔法符箓/
  // gun开枪炮弹/arrow箭矢/frost寒霜；无 kind 保持旧直线
  addTracer: function (state, x1, y1, x2, y2, color, kind) {
    var life = { slash: 0.26, thrust: 0.22, sword: 0.34, magic: 0.42, gun: 0.3, arrow: 0.3, frost: 0.36 }[kind] || 0.12;
    state.tracers.push({ x1: x1, y1: y1, x2: x2, y2: y2, color: color || '#ffd58a', kind: kind || '', life: life, max: life });
    if (state.tracers.length > 80) state.tracers.shift();
  },

  _sectorOf: function (ang) {
    var k = Math.round((ang + Math.PI / 2) / (Math.PI / 4));
    return ((k % 8) + 8) % 8;
  },

  // 最薄防御扇区：按塔 DPS 加权，相邻扇区吃 42% 溢出
  weakestSector: function (state) {
    var C = DL.CONFIG;
    var score = [0, 0, 0, 0, 0, 0, 0, 0];
    for (var b = 0; b < state.buildings.length; b++) {
      var bd = state.buildings[b], def = DL.Upgrade.stat(bd);
      if (!def) continue;
      var k = this._sectorOf(Math.atan2(bd.y - C.CORE_Y, bd.x - C.CORE_X));
      var dps = def.dmg ? def.dmg / (def.cd || 1) : 0;
      if (bd.type === 'wall')  dps += 5;
      if (bd.type === 'medic') dps += 1.5;
      score[k] += dps;
      score[(k + 1) % 8] += dps * 0.42;
      score[(k + 7) % 8] += dps * 0.42;
    }
    var minK = 0, i;
    for (i = 1; i < 8; i++) if (score[i] < score[minK]) minK = i;
    var ties = [];
    for (i = 0; i < 8; i++) if (score[i] <= score[minK] + 0.001) ties.push(i);
    var pick = ties[Math.floor(Math.random() * ties.length)];
    return { sector: pick, angle: -Math.PI / 2 + pick * Math.PI / 4, scores: score };
  },

  // 本只诡物从哪个角度来：45% 最薄处 / 30% 夜潮异象 / 25% 随机
  _attackAngle: function (state) {
    if (!state.wave) return null;
    if (!state.wave._weak) state.wave._weak = this.weakestSector(state);
    var roll = Math.random();
    if (roll < 0.45) return state.wave._weak.angle;
    if (roll < 0.75 && state.nightMod && state.nightMod.dirAngle !== undefined) {
      return state.nightMod.dirAngle;
    }
    return null;
  },

  spawnEnemy: function (state) {
    var C = DL.CONFIG;
    var w = state.wave;
    var type = w.queue[w.spawned];
    var st = DL.enemyStats(type, state.day);
    var x, y, pad = st.r + 6;
    var aim = this._attackAngle(state);
    // v8 夜战节奏：出生点改为围绕核心的固定半径环（不再贴世界边缘），
    // 大地图下敌人不会走半天才到，夜晚时长可控且明显缩短。
    var dd = C.ENEMY_SPAWN_R || 940;
    var da;
    if (aim !== null) {
      da = aim + (Math.random() - 0.5) * 1.15;   // 主攻方向：最薄防御处 / 夜潮异象方位
    } else {
      da = Math.random() * Math.PI * 2;
    }
    x = C.CORE_X + Math.cos(da) * dd;
    y = C.CORE_Y + Math.sin(da) * dd * 0.94;
    // 出生点兜底不越界（大地图半径远小于半宽，正常不触发）
    x = Math.max(pad, Math.min(C.WORLD_W - pad, x));
    y = Math.max(pad, Math.min(C.WORLD_H - pad, y));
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
    DL.Map.addFloat(state, hx, hy - 14, '护罩 -' + enemy.dmg, '#ff8a7a', 'shield');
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
        if (DL.V30 && DL.V30.isRain(state)) {
          state.rainKills = (state.rainKills || 0) + 1;
          (state.cultivators || []).forEach(function (c) { c.xp = (c.xp || 0) + 0.35; });
        }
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
        // v9 祭塔：献祭诡物尸体，每次击杀额外诡石（设定集「祭塔：献祭尸体获取资源」）
        var altarBonus = (DL.Base && DL.Base.countType) ? DL.Base.countType(state, 'altar') * (DL.CONFIG.ALTAR_SCRAP || 1) : 0;
        // v10.4 天材地宝（诡草/七星草）：有祭塔时击杀小概率献祭产出，诡火升7级材料
        if (altarBonus > 0 && Math.random() < 0.012) {
          state.treasure = (state.treasure || 0) + 1;
          DL.Map.addFloat(state, enemy.x, enemy.y - 46, '天材地宝 · 诡草入手', '#a8e6a1');
        }
        var rainMul = (DL.V30 && DL.V30.isRain(state)) ? DL.CONFIG.RAIN.scrapMul : 1;
        state.drops.push({ x: enemy.x, y: enemy.y, amount: Math.round(((enemy.drop || 1) + altarBonus) * rainMul), kind: 'scrap',
          vx: (Math.random() - 0.5) * 46, vy: (Math.random() - 0.5) * 46, life: 999 });
        // v9 后期蓝图：击杀首领「诡将·无面」掉落玄武炮塔蓝图
        if (enemy.type === 'boss' && DL.Base && DL.Base.unlockBlueprint) {
          if (DL.Base.unlockBlueprint(state, 'cannon')) state.shake = Math.max(state.shake, 0.32);
        }
        if (enemy.type === 'dogking') {
          state.wood += 18; state.stone += 14;
          DL.Map.addFloat(state, enemy.x, enemy.y - 34, '物资 +18木 +14石', '#ffd58a');
        }
        // v26.1 高级诡物掉落池：蓝图/异宝/高级材料/武器装备（概率见 CONFIG.LOOT）
        this.rollLoot(state, enemy);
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

  // v26.1 高级掉落掷骰：每类独立概率，落地为可拾取物（蓝图金卷/异宝绿珠/材料骨白/装备金刃）
  rollLoot: function (state, enemy) {
    var loot = DL.CONFIG.LOOT && DL.CONFIG.LOOT[enemy.type];
    var rain = DL.V30 && DL.V30.isRain(state);
    // v30 雨季：普通诡物也冲出材料/异宝/蓝图，高级诡物概率×2.2
    if (!loot && rain) {
      loot = { material: { name: '雨诡骨', chance: 0.16 }, treasure: 0.025, blueprint: 0.012,
        equip: { name: '雨夜诡刃', dmg: 2, chance: 0.02 } };
    }
    if (!loot) return;
    var mul = rain ? DL.CONFIG.RAIN.lootMul : 1;
    var ch = function (x) { return Math.min(1, (x || 0) * mul); };
    state.drops = state.drops || [];
    var n = 0;
    var push = function (d) {
      n++;
      d.x = enemy.x + (n - 1) * 22 - 11; d.y = enemy.y + 10 + (n % 2) * 10;
      d.vx = (Math.random() - 0.5) * 60; d.vy = 14 + Math.random() * 22; d.life = 999;
      state.drops.push(d);
    };
    if (loot.material && Math.random() < ch(loot.material.chance))
      push({ kind: 'material', name: loot.material.name, amount: loot.material.count || 1 });
    if (loot.equip && Math.random() < ch(loot.equip.chance))
      push({ kind: 'equip', name: loot.equip.name, dmg: loot.equip.dmg, amount: 1 });
    if (loot.treasure && Math.random() < ch(loot.treasure))
      push({ kind: 'treasure', amount: 1 });
    if (loot.blueprint && Math.random() < ch(loot.blueprint))
      push({ kind: 'blueprint', amount: 1 });
    if (n) DL.Map.addFloat(state, enemy.x, enemy.y - 44, '高级掉落 ×' + n, '#ffd58a');
  },

  // v26.1 掉落入账（拾取与黎明清扫共用）：返回播报文字
  grantLoot: function (state, d) {
    var C = DL.CONFIG;
    if (d.kind === 'equip') {
      state.dmgBonus = (state.dmgBonus || 0) + (d.dmg || 2);
      state.equipment = state.equipment || [];
      state.equipment.push(d.name || '犬王獠牙');
      return '装备【' + (d.name || '犬王獠牙') + '】攻击+' + (d.dmg || 2);
    }
    if (d.kind === 'material') {
      state.materials = state.materials || {};
      state.materials[d.name] = (state.materials[d.name] || 0) + (d.amount || 1);
      // 高级材料当场补罩：诡骨诡筋糊上护罩裂口
      var heal = 6 * (d.amount || 1);
      state.shieldHp = Math.min(state.shieldMax || C.SHIELD_MAX_HP, (state.shieldHp || 0) + heal);
      return '高级材料【' + d.name + '】×' + (d.amount || 1) + ' 护罩+' + heal;
    }
    if (d.kind === 'treasure') {
      var tr = C.DROP_TREASURES[Math.floor(Math.random() * C.DROP_TREASURES.length)];
      if (tr.id === 'treasure') state.treasure = (state.treasure || 0) + 1;
      else { state.seeds = state.seeds || {}; state.seeds[tr.id] = (state.seeds[tr.id] || 0) + 1; }
      return '异宝【' + tr.name + '】';
    }
    if (d.kind === 'blueprint') {
      state.blueprintsOwned = state.blueprintsOwned || [];
      var pool = C.DROP_BLUEPRINTS.filter(function (b) { return state.blueprintsOwned.indexOf(b.id) < 0; });
      if (!pool.length) { state.scrap += 8; return '蓝图已集齐，折诡石+8'; }
      var bp = pool[Math.floor(Math.random() * pool.length)];
      state.blueprintsOwned.push(bp.id);
      if (bp.id === 'bp_tower') state.towerDmgBonus = (state.towerDmgBonus || 0) + 0.10;
      if (bp.id === 'bp_wall') { state.shieldMax = (state.shieldMax || C.SHIELD_MAX_HP) + 40; state.shieldHp = (state.shieldHp || 0) + 40; }
      if (bp.id === 'bp_cannon') { state.blueprints = state.blueprints || {}; state.blueprints.cannon = 1; }
      if (bp.id === 'bp_tiandao') { state.blueprints = state.blueprints || {}; state.blueprints.tiandao = 1; }
      return '蓝图【' + bp.name + '】' + bp.desc;
    }
    state.scrap += d.amount || 0;
    return '+' + (d.amount || 0) + ' 诡石';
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
        var msg = this.grantLoot(state, d);
        var col = d.kind === 'scrap' ? '#ff8a7a' : (d.kind === 'treasure' ? '#a8e6a1' : '#ffd58a');
        DL.Map.addFloat(state, p.x, p.y - 34, msg, col, d.kind === 'scrap' ? 'res-scrap' : null);
        if (d.kind !== 'scrap') DL.UI.toast(state, '拾取' + msg);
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
      var d = state.drops[i]; ctx.save(); DL.Iso.anchor(ctx, d.x, d.y);
      var bob = Math.sin(t * 4.2 + i * 1.7) * 2.4;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var g = ctx.createRadialGradient(d.x, d.y + bob, 0, d.x, d.y + bob, 17);
      g.addColorStop(0, 'rgba(255,80,60,0.5)');
      g.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.fillStyle = g; ctx.fillRect(d.x - 17, d.y + bob - 17, 34, 34);
      ctx.restore();
      if (d.kind !== 'scrap') {
        // v26.1 高级掉落造型：装备金刃/蓝图金卷/异宝绿珠/材料骨白，带名牌
        // 稀有度光柱：夜里也一眼可见
        var beam = ctx.createLinearGradient(d.x, d.y + bob - 46, d.x, d.y + bob + 8);
        var beamCol = d.kind === 'treasure' ? '168,230,161' : '255,213,138';
        beam.addColorStop(0, 'rgba(' + beamCol + ',0)');
        beam.addColorStop(1, 'rgba(' + beamCol + ',0.45)');
        ctx.fillStyle = beam; ctx.fillRect(d.x - 5, d.y + bob - 46, 10, 54);
        ctx.save(); ctx.translate(d.x, d.y + bob); ctx.scale(1.45, 1.45); ctx.translate(-d.x, -(d.y + bob));
        var lab = d.kind === 'equip' ? (d.name || '装备') : d.kind === 'blueprint' ? '蓝图'
          : d.kind === 'treasure' ? '异宝' : (d.name || '材料');
        if (d.kind === 'equip') {
          ctx.fillStyle = '#ffd58a'; ctx.strokeStyle = '#17110b'; ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(d.x - 3, d.y + bob - 12); ctx.lineTo(d.x + 6, d.y + bob - 9);
          ctx.lineTo(d.x - 1, d.y + bob + 11); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (d.kind === 'blueprint') {
          ctx.fillStyle = '#e8d5a8'; ctx.strokeStyle = '#17110b'; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.rect(d.x - 8, d.y + bob - 6, 16, 12); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = '#8e2822'; ctx.beginPath();
          ctx.moveTo(d.x - 5, d.y + bob - 2); ctx.lineTo(d.x + 5, d.y + bob - 2);
          ctx.moveTo(d.x - 5, d.y + bob + 2); ctx.lineTo(d.x + 3, d.y + bob + 2); ctx.stroke();
        } else if (d.kind === 'treasure') {
          ctx.fillStyle = '#7fc46a'; ctx.strokeStyle = '#17110b'; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.arc(d.x, d.y + bob, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,230,0.9)';
          ctx.beginPath(); ctx.arc(d.x - 2, d.y + bob - 2, 2, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = '#e6dcc4'; ctx.strokeStyle = '#17110b'; ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(d.x - 7, d.y + bob + 5); ctx.lineTo(d.x - 2, d.y + bob - 8);
          ctx.lineTo(d.x + 4, d.y + bob - 4); ctx.lineTo(d.x + 7, d.y + bob + 6);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.font = '700 10px sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,6,3,0.85)';
        ctx.strokeText(lab, d.x, d.y + bob - 15);
        ctx.fillStyle = d.kind === 'treasure' ? '#c9f0b8' : '#ffe9bd';
        ctx.fillText(lab, d.x, d.y + bob - 15);
        ctx.restore(); ctx.restore(); continue;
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
      ctx.restore();
    }
  },

  update: function (state, dt) {
    var C = DL.CONFIG;
    DL.state = state;
    if (DL.FUEL) DL.FUEL.update(state, dt);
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
    // v30 雨季无尽增援：队列打空但潮未退，持续补潮（有上限，保证能天亮）
    if (w.rain && w.spawned >= w.total && state.enemies.length < 10 && (w.reinforce || 0) < DL.CONFIG.RAIN.reinforceCap) {
      var rpool = ['walker','runner','monkey','mist','worm','splitter','bonewing'];
      for (var rj = 0; rj < 8; rj++) w.queue.push(rpool[(w.reinforce + rj) % rpool.length]);
      w.total = w.queue.length; w.reinforce = (w.reinforce || 0) + 8;
      DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 190, '雨幕里又涌来一潮！', '#a8cdea');
    }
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
    if (p.atkAnimT > 0) p.atkAnimT -= dt;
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
        p.atkFlip = !p.atkFlip; p.atkAnimT = 0.28; p.atkKind = p.atkFlip ? 'slash' : 'thrust';
        this.addTracer(state, p.x + p.faceX * 10, p.y - 18 + p.faceY * 10, target.x, target.y - 8, '#ffe2a8', p.atkKind);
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
      // v10.4 诡火震慑（原著）：等级越高，诡物在罩外越迟滞
      var _dCore0 = Math.hypot(C.CORE_X - e.x, C.CORE_Y - e.y);
      if (DL.Base && _dCore0 > DL.Base.shieldRadius(state)) {
        var deter = (DL.Base.fireLv(state) - 1) * DL.FIRE.DETER_PER_LV
          + DL.Base.fireDirCount(state, 'deter') * 0.06;
        if (deter > 0) spd *= Math.max(0.6, 1 - deter);
      }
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

      // v10.4 环状城墙：罩破后诡物被挡在环墙外啃墙（5级禁飞：骨翼诡也得啃）
      if (DL.Base.wallAlive(state) && (e.type !== 'bonewing' || DL.Base.wallLv(state) >= 5)) {
        var WR = C.WALL_RADIUS, wStop = WR + e.r * 0.55;
        if (dCenter > WR - e.r) {
          if (dCenter > wStop + 2) {
            var wnx = e.x + Math.cos(e.angle) * spd * dt;
            var wny = e.y + Math.sin(e.angle) * spd * dt;
            var wnd = Math.hypot(C.CORE_X - wnx, C.CORE_Y - wny);
            if (wnd < wStop) {
              var wux = (wnx - C.CORE_X) / (wnd || 1), wuy = (wny - C.CORE_Y) / (wnd || 1);
              wnx = C.CORE_X + wux * wStop; wny = C.CORE_Y + wuy * wStop;
            }
            e.x = wnx; e.y = wny;
          } else if (e.atkCd <= 0) {
            e.atkCd = e.cd; e.lunge = 0.18; e.atkAnim = 0.34;
            state.wallHp = Math.max(0, (state.wallHp || 0) - e.dmg);
            DL.Map.addSparks(state, e.x, e.y, '#c9b896', 4);
            DL.Map.addFloat(state, e.x, e.y - 30, '城墙 -' + e.dmg, '#e8dcc0', 'ringwall');
            // 3级荆棘反甲：反伤 20%
            if (DL.Base.wallLv(state) >= 3) this.damageEnemy(state, e, Math.max(1, Math.round(e.dmg * 0.2)));
            if (state.wallHp <= 0) {
              DL.Map.addFloat(state, C.CORE_X, C.CORE_Y - WR * 0.94 - 40, '环状城墙被攻破！', '#ff8f7a');
              state.shake = Math.max(state.shake, 0.45);
              DL.Audio.shieldBreak();
            }
          }
          continue;
        }
      }
      // 4级诡血纹路：夜里墙血缓回
      if (DL.Base.wallLv(state) >= 4 && state.wallHp > 0 && state.wallHp < state.wallMaxHp) {
        state.wallHp = Math.min(state.wallMaxHp, state.wallHp + 3 * dt);
      }

      // 罩破后进营：旧城墙段嘲讽优先（先啃城墙），其余建筑就近拆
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

  // ---- 诡物模型 v5.1 美术二期：大形优先、剪影可辨 ----
  // 矿化黑甲 + 灰骨 + 余火眼；红色只留眼睛/少量甲缝/攻击提示。
  // 尸犬低肩窄胸 / 猎尸犬收腹长腿节骨白下肢 / 獠重肩颈+一侧断冠角。
  _drawDog: function (ctx, e, deadP) {
    var r = e.r, king = e.type === 'dogking', runner = e.type === 'runner';
    var t = e.bob || 0;
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var pounce = e.pounceT > 0 ? 1 : 0, dash = e.dashT > 0 ? 1 : 0;
    // 四足步态下颌闭合，只在攻击/扑击时张开
    var jaw = deadP ? 0.22 : Math.min(1, atk * 0.95 + pounce * 0.9);
    // 三种体型比例（剪影区分，不靠颜色）
    var chest = king ? 0.95 : (runner ? 0.46 : 0.62);   // 胸宽半幅
    var waist = king ? 0.76 : (runner ? 0.34 : 0.54);    // 腰腹（猎犬收腹）
    var hipW = king ? 0.84 : (runner ? 0.54 : 0.7);   // 臀宽（尸犬臀宽于肩=低肩窄胸）
    var bodyF = king ? 1.08 : (runner ? 1.14 : 1.0);
    var bodyB = runner ? -1.55 : -1.3;
    var neckW = king ? 0.66 : (runner ? 0.3 : 0.44);  // 獠肩颈沉重 / 猎犬细长颈
    var headX = r * ((king ? 1.12 : (runner ? 1.42 : 1.06)) + atk * 0.16 + pounce * 0.2 + dash * 0.12);
    var headW = king ? 0.6 : (runner ? 0.36 : 0.46);
    var muzzle = king ? 1.0 : (runner ? 0.94 : 0.9);
    var legOut = king ? 0.2 : (runner ? 0.34 : 0.22);  // 爪超出体侧距离（猎犬腿节长）
    var legThick = king ? 0.38 : (runner ? 0.2 : 0.28);
    var stride = runner ? 0.8 : (king ? 0.4 : 0.52);
    var freq = runner ? 3.2 : (king ? 2.0 : 2.4);
    var armor = king ? '#272430' : (runner ? '#2c2822' : '#262b33');
    var armorHi = king ? '#474152' : (runner ? '#55483a' : '#414a56');
    var armorDk = '#14171d', bone = '#c9c0aa', boneDk = '#8d8570', iron = '#6d7681';
    ctx.save();
    // 扑击/疾扑前倾：整体前移拉伸；步态侧摆（獠最沉）
    ctx.translate(pounce * r * 0.14 + dash * r * 0.08,
      deadP ? 0 : Math.sin(t * freq) * r * (king ? 0.045 : 0.025));
    ctx.scale(1 + pounce * 0.07 + dash * 0.06, 1 - pounce * 0.04);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // ---- 尾：分节，猎犬细长鞭尾 / 獠粗重骨节尾 / 尸犬中长垂尾 ----
    var tailLen = runner ? 1.25 : (king ? 0.85 : 0.95);
    var tailSway = deadP ? 0.3 : 0.16 + Math.sin(t * freq * 0.8 + 1) * (runner ? 0.2 : 0.12);
    var tx = r * (bodyB + 0.12), ty = 0;
    for (var ts = 0; ts < 4; ts++) {
      var nx = tx - r * tailLen / 4, ny = ty + tailSway * r * (ts + 1) * 0.32 - (king ? 0 : r * 0.03 * ts);
      ctx.strokeStyle = ts % 2 ? boneDk : armorHi;
      ctx.lineWidth = Math.max(1.8, r * (king ? 0.38 : (runner ? 0.2 : 0.28)) * (1 - ts * 0.16));
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(nx, ny); ctx.stroke();
      if (king) { // 尾节骨刺
        ctx.fillStyle = bone;
        ctx.beginPath();
        ctx.moveTo(nx, ny); ctx.lineTo(nx - r * 0.08, ny - r * 0.24); ctx.lineTo(nx + r * 0.14, ny - r * 0.05);
        ctx.closePath(); ctx.fill();
      }
      tx = nx; ty = ny;
    }
    ctx.fillStyle = bone; // 尾尖骨刃
    ctx.beginPath();
    ctx.moveTo(tx + r * 0.1, ty);
    ctx.lineTo(tx - r * (runner ? 0.42 : 0.34), ty - r * 0.2);
    ctx.lineTo(tx - r * 0.05, ty + r * 0.14);
    ctx.closePath(); ctx.fill();

    // ---- 腿：前腿肩-肘-爪 / 后腿髋-膝-飞节-爪，关节方向符合四足 ----
    // 步态：尸犬/獠对角小跑，猎犬前后同相腾跃
    function legPhase(front, side) {
      if (deadP) return front ? 0.5 : -0.5;
      if (runner) return Math.sin(t * freq + (front ? 0 : Math.PI) + side * 0.35);
      return Math.sin(t * freq + ((front === (side > 0)) ? 0 : Math.PI));
    }
    function drawLeg(front, side, far) {
      var ph = legPhase(front, side), sw = ph * stride * r;
      var lift = deadP ? 0 : Math.max(0, Math.cos(t * freq + (front ? 0 : Math.PI))) * 0.1;
      var baseW = front ? chest : hipW;
      var hipX = r * (front ? 0.58 : -0.8), hipY = side * baseW * r * 0.62;
      var pawReach = front ? (pounce * 0.42 + atk * 0.3 + dash * 0.25) : -(pounce * 0.34 + dash * 0.2);
      var pawX = r * ((front ? 0.92 : -0.56) + pawReach) + sw;
      var pawY = side * (baseW + legOut - lift) * r;
      var pts;
      if (front) {
        pts = [[hipX, hipY],
          [r * 0.34 + sw * 0.4, side * (chest + legOut * 0.55) * r],   // 肘向后
          [pawX, pawY]];
      } else {
        pts = [[hipX, hipY],
          [r * -0.42 + sw * 0.35, side * (hipW + legOut * 0.5) * r], // 膝向前
          [r * -1.04 + sw * 0.75, side * (hipW + legOut * 0.8) * r], // 飞节向后
          [pawX, pawY]];
      }
      var col = far ? '#171a20' : (runner ? '#4d4133' : '#3a434f');
      if (!far) { // 肩/髋肌群连接躯干与腿
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(hipX, hipY + side * r * 0.12, r * 0.42, r * legThick * 1.05, side * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      // 大腿/上臂粗，下段细
      for (var sg = 0; sg < pts.length - 1; sg++) {
        var last = sg === pts.length - 2;
        ctx.strokeStyle = (!far && runner && last) ? bone : col; // 猎犬骨白下肢，混战认腿
        ctx.lineWidth = Math.max(1.8, r * legThick * (sg === 0 ? 1.3 : (last ? 0.78 : 0.95)) * (far ? 0.85 : 1));
        ctx.beginPath(); ctx.moveTo(pts[sg][0], pts[sg][1]); ctx.lineTo(pts[sg + 1][0], pts[sg + 1][1]); ctx.stroke();
      }
      if (!far) { // 肌肉受光边
        ctx.strokeStyle = 'rgba(195,210,228,0.3)'; ctx.lineWidth = Math.max(1, r * 0.07);
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1] - side * r * 0.06);
        ctx.lineTo(pts[1][0], pts[1][1] - side * r * 0.06); ctx.stroke();
        // 关节骨节
        ctx.fillStyle = boneDk;
        ctx.beginPath(); ctx.arc(pts[1][0], pts[1][1], Math.max(1.4, r * legThick * 0.34), 0, Math.PI * 2); ctx.fill();
        if (front && !runner) { // 前臂甲片（受力面朝前）
          ctx.fillStyle = armorHi;
          ctx.beginPath();
          ctx.ellipse((pts[1][0] + pawX) / 2 + r * 0.05, (pts[1][1] + pawY) / 2,
            r * 0.13, r * legThick * 0.72, side * 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(200,214,232,0.45)'; ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse((pts[1][0] + pawX) / 2 + r * 0.05, (pts[1][1] + pawY) / 2,
            r * 0.13, r * legThick * 0.72, side * 0.5, -1.2, 0.6);
          ctx.stroke();
        }
      }
      // 爪：三趾抓地，獠趾更开更长
      ctx.fillStyle = far ? '#101318' : armorDk;
      ctx.beginPath(); ctx.ellipse(pawX, pawY, r * (king ? 0.2 : 0.15), r * (king ? 0.24 : 0.17), 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = far ? boneDk : bone;
      ctx.lineWidth = Math.max(1.1, r * (king ? 0.11 : 0.085));
      var toeSpread = king ? 0.24 : 0.15, toeLen = king ? 0.36 : (runner ? 0.3 : 0.26);
      for (var toe = -1; toe <= 1; toe++) {
        ctx.beginPath(); ctx.moveTo(pawX + r * 0.08, pawY + toe * r * toeSpread * 0.55);
        ctx.lineTo(pawX + r * (0.08 + toeLen), pawY + toe * r * toeSpread);
        ctx.stroke();
      }
    }
    drawLeg(true, -1, true); drawLeg(false, -1, true);

    // ---- 躯干 ----
    var bg = ctx.createLinearGradient(-r, -r, r * 0.8, r);
    bg.addColorStop(0, armorHi); bg.addColorStop(0.45, armor); bg.addColorStop(1, armorDk);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(r * bodyF, -chest * r * 0.52);
    ctx.quadraticCurveTo(r * (bodyF - 0.28), -chest * r, r * 0.42, -chest * r * 0.94);
    ctx.quadraticCurveTo(r * 0.02, -waist * r, r * -0.5, -waist * r * 1.06);
    ctx.quadraticCurveTo(r * -0.92, -hipW * r, r * bodyB, -hipW * r * 0.5);
    ctx.quadraticCurveTo(r * (bodyB - 0.14), 0, r * bodyB, hipW * r * 0.5);
    ctx.quadraticCurveTo(r * -0.92, hipW * r, r * -0.5, waist * r * 1.06);
    ctx.quadraticCurveTo(r * 0.02, waist * r, r * 0.42, chest * r * 0.94);
    ctx.quadraticCurveTo(r * (bodyF - 0.28), chest * r, r * bodyF, chest * r * 0.52);
    ctx.quadraticCurveTo(r * (bodyF + 0.12), 0, r * bodyF, -chest * r * 0.52);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(6,8,12,0.9)'; ctx.lineWidth = Math.max(1, r * 0.07); ctx.stroke();
    // 受光轮廓边（黑雾里勾形）
    ctx.strokeStyle = 'rgba(185,202,222,0.4)'; ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(r * bodyF, -chest * r * 0.52);
    ctx.quadraticCurveTo(r * (bodyF - 0.28), -chest * r, r * 0.42, -chest * r * 0.94);
    ctx.quadraticCurveTo(r * 0.02, -waist * r, r * -0.5, -waist * r * 1.06);
    ctx.stroke();
    if (king) { // 肩颈隆起的厚重肌群
      var hg2 = ctx.createRadialGradient(r * 0.55, -r * 0.3, r * 0.1, r * 0.55, 0, r * 0.95);
      hg2.addColorStop(0, armorHi); hg2.addColorStop(1, 'rgba(20,18,28,0)');
      ctx.fillStyle = hg2;
      ctx.beginPath(); ctx.ellipse(r * 0.55, 0, r * 0.58, r * 0.94, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (runner) { // 肩胛骨脊两道斜线 + 脊背骨白细线（速度感标记）
      ctx.strokeStyle = 'rgba(226,214,188,0.85)'; ctx.lineWidth = Math.max(1.6, r * 0.17);
      ctx.beginPath(); ctx.moveTo(r * 0.78, 0); ctx.quadraticCurveTo(r * -0.2, r * 0.05, r * -1.15, 0); ctx.stroke();
      [-1, 1].forEach(function (sd) {
        ctx.strokeStyle = 'rgba(210,198,172,0.55)'; ctx.lineWidth = Math.max(1, r * 0.09);
        ctx.beginPath(); ctx.moveTo(r * 0.72, sd * r * 0.1); ctx.lineTo(r * 0.3, sd * chest * r * 0.92); ctx.stroke();
      });
    }
    // 肋侧灰骨弧（不发红）
    ctx.strokeStyle = 'rgba(190,180,155,0.28)'; ctx.lineWidth = Math.max(1, r * 0.07);
    for (var rib = 0; rib < 2; rib++) {
      var rx = r * (0.18 - rib * 0.3);
      ctx.beginPath();
      ctx.moveTo(rx, -waist * r * 0.92);
      ctx.quadraticCurveTo(rx - r * 0.14, 0, rx, waist * r * 0.92);
      ctx.stroke();
    }

    drawLeg(true, 1, false); drawLeg(false, 1, false);

    // ---- 背甲：按受力方向搭接的鳞片，后缘凸起唇边，带损伤缺口 ----
    var plates = king ? 5 : 4;
    for (var pl = plates - 1; pl >= 0; pl--) { // 后片先画，前片压后片
      var px = r * (0.72 - pl * (king ? 0.44 : 0.52));
      var prof = pl === 0 ? chest : (pl >= plates - 1 ? hipW : waist + (chest - waist) * 0.4);
      var pw = prof * r * (king ? 0.82 : 0.76);
      var pg = ctx.createLinearGradient(px, -pw, px, pw);
      pg.addColorStop(0, armorHi); pg.addColorStop(0.5, armor); pg.addColorStop(1, armorDk);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.moveTo(px + r * 0.2, -pw * 0.82);
      ctx.quadraticCurveTo(px + r * 0.29, 0, px + r * 0.2, pw * 0.82);
      ctx.lineTo(px - r * 0.16, pw);
      ctx.quadraticCurveTo(px - r * 0.26, 0, px - r * 0.16, -pw);
      ctx.closePath(); ctx.fill();
      // 凸起后唇：上缘高光 + 下缘投影，读出厚度
      ctx.strokeStyle = 'rgba(205,220,238,0.38)'; ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.beginPath();
      ctx.moveTo(px - r * 0.16, -pw);
      ctx.quadraticCurveTo(px - r * 0.26, 0, px - r * 0.16, pw);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = Math.max(1, r * 0.07);
      ctx.beginPath();
      ctx.moveTo(px - r * 0.09, -pw * 0.94);
      ctx.quadraticCurveTo(px - r * 0.18, 0, px - r * 0.09, pw * 0.94);
      ctx.stroke();
      // 甲片损伤：缺口 + 划痕（每只固定一两处）
      if (pl === 1 || (king && pl === 3)) {
        ctx.fillStyle = armorDk;
        ctx.beginPath();
        ctx.moveTo(px - r * 0.16, -pw * 0.55);
        ctx.lineTo(px - r * 0.02, -pw * 0.38);
        ctx.lineTo(px - r * 0.16, -pw * 0.22);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(215,205,180,0.6)'; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + r * 0.12, pw * 0.3); ctx.lineTo(px - r * 0.1, pw * 0.52);
        ctx.moveTo(px + r * 0.16, pw * 0.2); ctx.lineTo(px - r * 0.04, pw * 0.44);
        ctx.stroke();
      }
    }
    // 红色只留一两道甲缝余烬（獠多一道肩缝）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,74,44,' + (king ? 0.8 : 0.55) + ')';
    ctx.lineWidth = Math.max(1.1, r * 0.055);
    ctx.beginPath();
    ctx.moveTo(r * 0.28, -waist * r * 0.5); ctx.lineTo(r * 0.18, 0); ctx.lineTo(r * 0.28, waist * r * 0.5);
    if (king) { ctx.moveTo(r * 0.72, -chest * r * 0.55); ctx.lineTo(r * 0.62, -chest * r * 0.1); }
    ctx.stroke(); ctx.restore();
    // 脊骨节（獠肩部成簇，猎犬低矮骨鳍）
    var nubs = king ? 6 : 5;
    for (var nb = 0; nb < nubs; nb++) {
      var nbx = r * (0.78 - nb * 0.4);
      var nbh = r * (king ? 0.26 : (runner ? 0.1 : 0.15)) * (1 - Math.abs(nb - 1) * 0.12);
      ctx.fillStyle = boneDk;
      ctx.beginPath();
      ctx.moveTo(nbx + r * 0.12, 0);
      ctx.lineTo(nbx - r * 0.16, -nbh);
      ctx.lineTo(nbx - r * 0.1, 0);
      ctx.lineTo(nbx - r * 0.16, nbh);
      ctx.closePath(); ctx.fill();
    }
    // 肩甲骨板（獠大而厚，尸犬低矮，猎犬几乎没有）
    if (!runner) [-1, 1].forEach(function (sd) {
      var sw2 = king ? 0.44 : 0.28;
      var sg2 = ctx.createLinearGradient(r * 0.35, sd * chest * r * 0.4, r * 0.95, sd * (chest + sw2 * 0.5) * r);
      sg2.addColorStop(0, boneDk); sg2.addColorStop(1, '#6f6450');
      ctx.fillStyle = sg2;
      ctx.beginPath();
      ctx.moveTo(r * 0.34, sd * chest * r * 0.42);
      ctx.quadraticCurveTo(r * 0.88, sd * chest * r * 0.66, r * 0.94, sd * (chest + sw2 * 0.42) * r);
      ctx.quadraticCurveTo(r * 0.58, sd * (chest + sw2 * 0.3) * r, r * 0.38, sd * chest * r * 0.86);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(72,62,46,0.75)'; ctx.lineWidth = 1; ctx.stroke();
      if (king) { // 肩板骨刺
        ctx.fillStyle = bone;
        ctx.beginPath();
        ctx.moveTo(r * 0.6, sd * (chest + 0.18) * r);
        ctx.lineTo(r * 0.34, sd * (chest + 0.52) * r);
        ctx.lineTo(r * 0.82, sd * (chest + 0.3) * r);
        ctx.closePath(); ctx.fill();
      }
    });

    // ---- 颈 + 残链：断口在近侧，几节链环拖在肩侧 ----
    ctx.fillStyle = armorHi;
    ctx.beginPath();
    ctx.moveTo(r * 0.66, -neckW * r);
    ctx.lineTo(headX - r * 0.16, -headW * r * 0.92);
    ctx.lineTo(headX - r * 0.16, headW * r * 0.92);
    ctx.lineTo(r * 0.66, neckW * r);
    ctx.closePath(); ctx.fill();
    var collarX = r * (king ? 0.86 : 0.8), collarRy = (neckW + 0.1) * r;
    ctx.strokeStyle = iron; ctx.lineWidth = Math.max(1.6, r * (king ? 0.13 : 0.1));
    ctx.beginPath(); ctx.ellipse(collarX, 0, r * 0.17, collarRy, 0, Math.PI * 0.72, Math.PI * 1.94); ctx.stroke();
    for (var lk = 0; lk < (king ? 6 : 4); lk++) {
      var la = Math.PI * (0.82 + lk * 0.19);
      ctx.strokeStyle = lk === 2 ? '#7a5c40' : iron; // 一节锈环
      ctx.lineWidth = Math.max(1.1, r * 0.07);
      ctx.beginPath();
      ctx.ellipse(collarX + Math.cos(la) * r * 0.17, Math.sin(la) * collarRy, r * 0.08, r * 0.12, la, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 断链拖尾（近侧）
    var chainN = king ? 4 : 3;
    for (var ck = 0; ck < chainN; ck++) {
      var cx2 = collarX - r * (0.08 + ck * 0.17);
      var cy2 = collarRy * 0.92 + r * (0.1 + ck * 0.09) + Math.sin(t * freq + ck) * r * 0.03;
      ctx.strokeStyle = iron; ctx.lineWidth = Math.max(1.1, r * 0.07);
      ctx.beginPath(); ctx.ellipse(cx2, cy2, r * 0.09, r * 0.13, 0.7 + ck * 0.4, 0, Math.PI * 2); ctx.stroke();
    }

    // ---- 犬首：灰骨颅面 + 矿化吻甲 + 余火眼 ----
    var hx = headX;
    // 耳：猎犬长耳后掠 / 尸犬一耳撕裂 / 獠短耳贴冠下
    [-1, 1].forEach(function (sd) {
      var earLen = runner ? 1.02 : (king ? 0.42 : (sd > 0 ? 0.34 : 0.55));
      ctx.fillStyle = armorDk;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.06, sd * headW * r * 0.78);
      ctx.quadraticCurveTo(hx - r * earLen * 0.7, sd * (headW + earLen * 0.62) * r,
        hx - r * earLen, sd * (headW + earLen * 0.78) * r);
      ctx.quadraticCurveTo(hx + r * 0.3, sd * (headW + earLen * 0.34) * r, hx + r * 0.36, sd * headW * r * 0.86);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(185,202,222,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    });
    // 颅基底
    var hg = ctx.createLinearGradient(hx, -headW * r, hx + muzzle * r, headW * r);
    hg.addColorStop(0, armorHi); hg.addColorStop(1, armorDk);
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.18, -headW * r);
    ctx.quadraticCurveTo(hx + r * 0.4, -headW * r * 1.05, hx + muzzle * r * 0.72, -headW * r * 0.42);
    ctx.lineTo(hx + muzzle * r, -headW * r * 0.2);
    ctx.lineTo(hx + muzzle * r, headW * r * 0.2);
    ctx.lineTo(hx + muzzle * r * 0.72, headW * r * 0.42);
    ctx.quadraticCurveTo(hx + r * 0.4, headW * r * 1.05, hx - r * 0.18, headW * r);
    ctx.quadraticCurveTo(hx - r * 0.34, 0, hx - r * 0.18, -headW * r);
    ctx.closePath(); ctx.fill();
    // 灰骨颅面甲（盖住额/颊，吻部露出黑甲）
    var mg = ctx.createLinearGradient(hx - r * 0.2, -headW * r, hx + muzzle * r * 0.6, headW * r);
    mg.addColorStop(0, '#cfc7b0'); mg.addColorStop(0.6, '#b3aa92'); mg.addColorStop(1, boneDk);
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.12, -headW * r * 0.94);
    ctx.quadraticCurveTo(hx + r * 0.36, -headW * r, hx + muzzle * r * 0.58, -headW * r * 0.5);
    ctx.lineTo(hx + muzzle * r * 0.44, -headW * r * 0.14);
    ctx.lineTo(hx + muzzle * r * 0.58, headW * r * 0.34);
    ctx.quadraticCurveTo(hx + r * 0.3, headW * r * 0.98, hx - r * 0.1, headW * r * 0.88);
    ctx.quadraticCurveTo(hx - r * 0.26, 0, hx - r * 0.12, -headW * r * 0.94);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(84,74,56,0.85)'; ctx.lineWidth = 1; ctx.stroke();
    // 颅面裂纹 + 颊骨后掠刺
    ctx.strokeStyle = 'rgba(84,72,52,0.8)'; ctx.lineWidth = Math.max(0.8, r * 0.045);
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.02, -headW * r * 0.86);
    ctx.lineTo(hx + r * 0.18, -headW * r * 0.4);
    ctx.lineTo(hx + r * 0.06, headW * r * 0.05);
    if (king) { ctx.moveTo(hx + r * 0.3, headW * r * 0.8); ctx.lineTo(hx + r * 0.16, headW * r * 0.38); }
    ctx.stroke();
    [-1, 1].forEach(function (sd) {
      ctx.fillStyle = boneDk;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.05, sd * headW * r * 0.9);
      ctx.lineTo(hx - r * (king ? 0.5 : 0.34), sd * (headW + 0.22) * r);
      ctx.lineTo(hx + r * 0.3, sd * headW * r * 0.72);
      ctx.closePath(); ctx.fill();
    });
    // 獠冠角：一侧完整长角，一侧断裂残桩（断面苍白锯齿，混战认人）
    if (king) {
      var cg1 = ctx.createLinearGradient(hx, -headW * r, hx - r * 0.9, -r * 1.3);
      cg1.addColorStop(0, boneDk); cg1.addColorStop(1, '#e9e0c8');
      ctx.fillStyle = cg1;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.22, -headW * r * 0.72);
      ctx.quadraticCurveTo(hx - r * 0.42, -r * 1.02, hx - r * 0.88, -r * 1.34);
      ctx.quadraticCurveTo(hx - r * 0.28, -r * 0.82, hx + r * 0.42, -headW * r * 0.34);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(96,84,62,0.7)'; ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.08, -r * 0.78); ctx.lineTo(hx + r * 0.14, -r * 0.6);
      ctx.moveTo(hx - r * 0.38, -r * 1.02); ctx.lineTo(hx - r * 0.14, -r * 0.86);
      ctx.stroke();
      // 断角残桩
      ctx.fillStyle = boneDk;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.24, headW * r * 0.66);
      ctx.quadraticCurveTo(hx - r * 0.18, r * 0.86, hx - r * 0.34, r * 0.98);
      ctx.lineTo(hx - r * 0.14, r * 0.9); ctx.lineTo(hx - r * 0.26, r * 0.8);
      ctx.lineTo(hx - r * 0.04, r * 0.78);
      ctx.quadraticCurveTo(hx + r * 0.3, headW * r * 0.52, hx + r * 0.44, headW * r * 0.4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f0e7d0'; // 新鲜断面
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.34, r * 0.98); ctx.lineTo(hx - r * 0.14, r * 0.9);
      ctx.lineTo(hx - r * 0.26, r * 0.8); ctx.lineTo(hx - r * 0.04, r * 0.78);
      ctx.lineTo(hx - r * 0.18, r * 0.88);
      ctx.closePath(); ctx.fill();
      // 冠心小刺
      ctx.fillStyle = bone;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.08, -r * 0.14); ctx.lineTo(hx - r * 0.34, 0); ctx.lineTo(hx + r * 0.08, r * 0.14);
      ctx.closePath(); ctx.fill();
    }
    // 吻甲中脊 + 鼻
    ctx.fillStyle = armorHi;
    ctx.beginPath();
    ctx.moveTo(hx + muzzle * r * 0.42, -headW * r * 0.3);
    ctx.lineTo(hx + muzzle * r * 0.98, -headW * r * 0.16);
    ctx.lineTo(hx + muzzle * r * 0.98, headW * r * 0.16);
    ctx.lineTo(hx + muzzle * r * 0.42, headW * r * 0.3);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(205,220,238,0.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(hx + muzzle * r * 0.45, 0); ctx.lineTo(hx + muzzle * r * 0.96, 0); ctx.stroke();
    ctx.fillStyle = '#0c0a0e';
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      ctx.ellipse(hx + muzzle * r * 0.97, sd * headW * r * 0.17, r * 0.07, headW * r * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    // 下颌：闭合时只有颌线与齿缝；张开露出暗口与獠牙
    var jawDrop = jaw * r * 0.3;
    if (jaw > 0.06) {
      ctx.fillStyle = '#33141a';
      ctx.beginPath();
      ctx.moveTo(hx + muzzle * r * 0.4, -headW * r * 0.34);
      ctx.lineTo(hx + muzzle * r * 0.98, -headW * r * 0.14);
      ctx.lineTo(hx + muzzle * r * 0.94, headW * r * 0.14 + jawDrop);
      ctx.lineTo(hx + muzzle * r * 0.44, headW * r * 0.36 + jawDrop * 0.55);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8e3540'; // 舌（暗，不抢眼）
      ctx.beginPath();
      ctx.ellipse(hx + muzzle * r * 0.78, jawDrop * 0.55, r * 0.17, headW * r * 0.2, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#23262e'; // 下颌甲
    ctx.beginPath();
    ctx.moveTo(hx + muzzle * r * 0.34, -headW * r * 0.4 + jawDrop * 0.25);
    ctx.lineTo(hx + muzzle * r * 0.96, -headW * r * 0.2 + jawDrop * 0.7);
    ctx.lineTo(hx + muzzle * r * 0.9, headW * r * 0.22 + jawDrop);
    ctx.quadraticCurveTo(hx + muzzle * r * 0.5, headW * r * 0.52 + jawDrop * 0.5, hx + muzzle * r * 0.3, headW * r * 0.42);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(10,12,16,0.9)'; ctx.lineWidth = Math.max(1, r * 0.055);
    ctx.beginPath(); // 齿缝线
    ctx.moveTo(hx + muzzle * r * 0.42, -headW * r * 0.3 + jawDrop * 0.3);
    ctx.lineTo(hx + muzzle * r * 0.95, -headW * r * 0.1 + jawDrop * 0.65);
    ctx.moveTo(hx + muzzle * r * 0.42, headW * r * 0.3 + jawDrop * 0.45);
    ctx.lineTo(hx + muzzle * r * 0.95, headW * r * 0.1 + jawDrop * 0.8);
    ctx.stroke();
    // 獠牙：獠的下獠外露是招牌；其余张口才露
    ctx.fillStyle = '#efe7d2';
    [-1, 1].forEach(function (sd) {
      var fang = king ? 0.4 : (jaw > 0.25 ? 0.24 : 0.1);
      ctx.beginPath();
      ctx.moveTo(hx + muzzle * r * 0.82, sd * headW * r * 0.3 + jawDrop * 0.6);
      ctx.quadraticCurveTo(hx + muzzle * r * 1.02, sd * (headW + fang * 0.7) * r,
        hx + muzzle * r * 1.06, sd * (headW + fang) * r + jawDrop * 0.3);
      ctx.quadraticCurveTo(hx + muzzle * r * 0.88, sd * (headW + fang * 0.45) * r,
        hx + muzzle * r * 0.68, sd * headW * r * 0.34 + jawDrop * 0.5);
      ctx.closePath(); ctx.fill();
      if (jaw > 0.25) { // 上犬齿
        ctx.beginPath();
        ctx.moveTo(hx + muzzle * r * 0.88, sd * headW * r * 0.24);
        ctx.lineTo(hx + muzzle * r * 0.8, sd * (headW + 0.2) * r);
        ctx.lineTo(hx + muzzle * r * 0.7, sd * headW * r * 0.26);
        ctx.closePath(); ctx.fill();
      }
    });
    // 余火眼：深眼窝 + 小而亮的烬芯（猎犬眼略大，方便锁定）
    [-1, 1].forEach(function (sd) {
      var ex = hx + r * 0.34, ey = sd * headW * r * 0.58;
      ctx.fillStyle = '#100b0d';
      ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.17, headW * r * 0.34, sd * 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, r * 0.3);
      eg.addColorStop(0, 'rgba(255,96,52,0.9)'); eg.addColorStop(0.45, 'rgba(255,64,36,0.35)');
      eg.addColorStop(1, 'rgba(255,64,36,0)');
      ctx.fillStyle = eg; ctx.fillRect(ex - r * 0.32, ey - r * 0.32, r * 0.64, r * 0.64);
      ctx.fillStyle = '#ffe0bd';
      ctx.beginPath(); ctx.arc(ex + r * 0.02, ey, Math.max(1.4, r * (runner ? 0.095 : 0.078)), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(70,60,44,0.95)'; ctx.lineWidth = Math.max(1.2, r * 0.085); // 眉骨怒纹
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.16, ey + sd * headW * r * 0.34);
      ctx.lineTo(ex + r * 0.2, ey - sd * headW * r * 0.2);
      ctx.stroke();
    });
    // 攻击爪弧（红色只作攻击提示）
    if (atk > 0.25) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,150,95,' + (atk * 0.6) + ')';
      ctx.lineWidth = Math.max(1.6, r * 0.1);
      [-0.5, 0, 0.5].forEach(function (off) {
        ctx.beginPath();
        ctx.arc(r * 1.62, off * r * 0.8, r * 0.6, -0.55 + atk * 0.5, 0.1 + atk * 0.5);
        ctx.stroke();
      });
      ctx.restore();
    }
    // 口鼻黑雾吐息
    if (!deadP) {
      var br = (t * 0.4 + (e.seed || 0)) % 1;
      ctx.fillStyle = 'rgba(14,18,26,' + (0.3 * (1 - br)) + ')';
      ctx.beginPath();
      ctx.ellipse(hx + muzzle * r + r * (0.25 + br * 0.7), Math.sin(t * 2 + br * 4) * r * 0.1,
        r * (0.14 + br * 0.26), r * (0.09 + br * 0.15), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  },

  // 雾行者：无足，头肩凝实、身后拖长雾尾，冷青眼（与红眼诡物分开）
  _drawMist: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var sway = Math.sin(t * 2.1 + (e.seed || 0)) * r * 0.16;
    var reach = atk * r * 0.35;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 雾尾：三缕向后收束飘散，无腿无足
    for (var w = -1; w <= 1; w++) {
      for (var sg = 0; sg < 4; sg++) {
        var p0 = sg / 4, p1 = (sg + 1) / 4;
        ctx.strokeStyle = 'rgba(148,176,202,' + (0.34 - p0 * 0.24) + ')';
        ctx.lineWidth = r * (0.34 - p0 * 0.22) * (w === 0 ? 1.25 : 0.85);
        ctx.beginPath();
        ctx.moveTo(r * (-0.35 - p0 * 1.9), sway * (1 - p0) + w * r * (0.42 - p0 * 0.2) +
          Math.sin(t * 3 + w * 2 + p0 * 5) * r * 0.16 * p0);
        ctx.lineTo(r * (-0.35 - p1 * 1.9), sway * (1 - p1) + w * r * (0.42 - p1 * 0.2) +
          Math.sin(t * 3 + w * 2 + p1 * 5) * r * 0.16 * p1);
        ctx.stroke();
      }
    }
    // 躯干雾团：肩宽、腰收、尾尖（彗星形大形）
    for (var i = 4; i >= 0; i--) {
      var p = i / 4;
      var cx = r * (0.55 - p * 1.15), cy = sway * (1 - p * 0.6);
      var radX = r * (0.62 + p * 0.35), radY = r * (0.78 - p * 0.34);
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radX * 1.3);
      g.addColorStop(0, 'rgba(168,194,218,' + (0.4 - p * 0.14) + ')');
      g.addColorStop(0.6, 'rgba(96,120,148,' + (0.3 - p * 0.1) + ')');
      g.addColorStop(1, 'rgba(62,84,110,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(cx, cy, radX * 1.3, radY * 1.25, 0, 0, Math.PI * 2); ctx.fill();
    }
    // 肩部凝实核心（人形肩线）
    var sg3 = ctx.createLinearGradient(r * 0.2, -r, r * 0.9, r);
    sg3.addColorStop(0, 'rgba(196,218,238,0.75)');
    sg3.addColorStop(0.55, 'rgba(120,148,178,0.62)');
    sg3.addColorStop(1, 'rgba(70,94,124,0.4)');
    ctx.fillStyle = sg3;
    ctx.beginPath();
    ctx.moveTo(r * 0.95, sway - r * 0.34);
    ctx.quadraticCurveTo(r * 0.62, sway - r * 0.98, r * 0.05, sway - r * 0.92);
    ctx.quadraticCurveTo(r * -0.55, sway - r * 0.5, r * -0.72, sway);
    ctx.quadraticCurveTo(r * -0.55, sway + r * 0.5, r * 0.05, sway + r * 0.92);
    ctx.quadraticCurveTo(r * 0.62, sway + r * 0.98, r * 0.95, sway + r * 0.34);
    ctx.quadraticCurveTo(r * 1.12, sway, r * 0.95, sway - r * 0.34);
    ctx.closePath(); ctx.fill();
    // 前缘冷光轮廓（黑雾中勾形）
    ctx.strokeStyle = 'rgba(205,232,252,0.65)'; ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.beginPath();
    ctx.moveTo(r * 0.62, sway - r * 0.98);
    ctx.quadraticCurveTo(r * 1.08, sway - r * 0.5, r * 1.1, sway);
    ctx.quadraticCurveTo(r * 1.08, sway + r * 0.5, r * 0.62, sway + r * 0.98);
    ctx.stroke();
    // 雾臂：双臂前探，末端三指雾爪（攻击时伸长）
    [-1, 1].forEach(function (sd) {
      var shX = r * 0.45, shY = sway + sd * r * 0.78;
      var handX = r * 1.3 + reach, handY = sway + sd * r * (0.84 - atk * 0.2) +
        Math.sin(t * 2.8 + sd * 2) * r * 0.07;
      ctx.strokeStyle = 'rgba(165,196,224,0.66)'; ctx.lineWidth = r * 0.28;
      ctx.beginPath(); ctx.moveTo(shX, shY);
      ctx.quadraticCurveTo(r * 0.95, sway + sd * r * 1.05, handX, handY); ctx.stroke();
      ctx.strokeStyle = 'rgba(200,226,248,0.8)'; ctx.lineWidth = Math.max(1.2, r * 0.09);
      for (var fg = -1; fg <= 1; fg++) {
        ctx.beginPath(); ctx.moveTo(handX, handY);
        ctx.quadraticCurveTo(handX + r * 0.3, handY + fg * r * 0.2,
          handX + r * (0.48 + atk * 0.18), handY + fg * r * 0.3);
        ctx.stroke();
      }
    });
    // 头：凝实雾首 + 深陷面孔
    var hx = r * 0.78, hy = sway;
    var hg = ctx.createRadialGradient(hx - r * 0.12, hy - r * 0.18, r * 0.08, hx, hy, r * 0.62);
    hg.addColorStop(0, 'rgba(222,238,252,0.95)');
    hg.addColorStop(0.55, 'rgba(150,182,212,0.85)');
    hg.addColorStop(1, 'rgba(84,110,142,0.55)');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(hx, hy, r * 0.62, r * 0.56, 0, 0, Math.PI * 2); ctx.fill();
    // 面孔黑洞
    ctx.fillStyle = 'rgba(8,14,24,0.88)';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.24, hy, r * 0.34, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    // 冷青竖瞳眼 + 小口（唯一冷色眼，混战一眼分开）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    [-1, 1].forEach(function (sd) {
      var ex = hx + r * 0.36, ey = hy + sd * r * 0.21;
      var eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, r * 0.34);
      eg.addColorStop(0, 'rgba(170,228,255,0.95)'); eg.addColorStop(1, 'rgba(120,200,255,0)');
      ctx.fillStyle = eg; ctx.fillRect(ex - r * 0.36, ey - r * 0.36, r * 0.72, r * 0.72);
      ctx.fillStyle = '#eaf8ff';
      ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.055, r * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = 'rgba(150,215,255,0.8)';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.5, hy, r * 0.035, r * (0.1 + atk * 0.12), 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 头顶雾发飘丝
    ctx.strokeStyle = 'rgba(190,218,242,0.6)'; ctx.lineWidth = Math.max(1.2, r * 0.1);
    for (var hs = -1; hs <= 1; hs++) {
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.2, hy + hs * r * 0.3);
      ctx.quadraticCurveTo(hx - r * 0.75, hy + hs * r * 0.55 + Math.sin(t * 3.2 + hs) * r * 0.1,
        hx - r * 1.15, hy + hs * r * 0.42 + Math.cos(t * 2.6 + hs * 2) * r * 0.14);
      ctx.stroke();
    }
    ctx.restore(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  },

  // 裂口诡：纵向腹裂，两片厚壳瓣沿脊线张合，裂内深红只露一线
  _drawSplitter: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var breathe = deadP ? 1 : 0.45 + Math.max(0, Math.sin(t * 1.7)) * 0.3;
    var open = Math.min(1, breathe + atk * 0.55); // 裂口张开度
    var gap = r * (0.1 + open * 0.3);             // 裂缝半宽
    var bone = '#c9bda2', boneDk = '#8d7f68';
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 短粗腿（壳下探出）
    [-1, 1].forEach(function (sd) {
      [0.55, -0.62].forEach(function (lx, idx) {
        var sw = deadP ? 0 : Math.sin(t * 2.4 + (sd > 0 ? Math.PI : 0) + idx * Math.PI) * r * 0.2;
        ctx.strokeStyle = sd < 0 ? '#241722' : '#352231';
        ctx.lineWidth = r * 0.3;
        ctx.beginPath();
        ctx.moveTo(r * lx, sd * r * 0.68);
        ctx.lineTo(r * (lx - 0.08) + sw, sd * r * 1.16);
        ctx.stroke();
        ctx.strokeStyle = boneDk; ctx.lineWidth = Math.max(1.2, r * 0.08);
        for (var toe = -1; toe <= 1; toe++) {
          ctx.beginPath();
          ctx.moveTo(r * (lx - 0.08) + sw, sd * r * 1.16);
          ctx.lineTo(r * (lx + 0.14) + sw, sd * r * 1.16 + toe * r * 0.13);
          ctx.stroke();
        }
      });
    });
    // 裂内腔体（先画，被壳瓣压住边缘）
    ctx.fillStyle = '#140810';
    ctx.beginPath();
    ctx.moveTo(r * 1.08, 0);
    ctx.quadraticCurveTo(r * 0.3, -gap * 1.5, r * -0.72, -gap * 0.7);
    ctx.quadraticCurveTo(r * -1.02, 0, r * -0.72, gap * 0.7);
    ctx.quadraticCurveTo(r * 0.3, gap * 1.5, r * 1.08, 0);
    ctx.closePath(); ctx.fill();
    // 裂内深红一线 + 里面小犬的双眼（死亡裂开后更明显）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(200,52,44,' + (0.35 + open * 0.45) + ')';
    ctx.lineWidth = Math.max(1.4, r * 0.09);
    ctx.beginPath();
    ctx.moveTo(r * 0.92, 0);
    ctx.quadraticCurveTo(r * 0.1, Math.sin(t * 3.1) * r * 0.05, r * -0.68, 0);
    ctx.stroke(); ctx.restore();
    var pupY = Math.sin(t * 3.4) * r * 0.06;
    ctx.fillStyle = '#ff6a4a';
    [-1, 1].forEach(function (sd) {
      ctx.beginPath(); ctx.arc(r * 0.62, pupY + sd * gap * 0.42, Math.max(1.3, r * 0.055), 0, Math.PI * 2); ctx.fill();
    });
    // 两片厚壳瓣：内侧骨质厚唇 + 外侧矿化壳面 + 分节甲纹
    [-1, 1].forEach(function (sd) {
      // 厚唇（壳的断面厚度，苍白骨质）
      ctx.fillStyle = boneDk;
      ctx.beginPath();
      ctx.moveTo(r * 1.12, sd * gap * 0.35);
      ctx.quadraticCurveTo(r * 0.35, sd * (gap + r * 0.3), r * -0.78, sd * (gap * 0.8 + r * 0.22));
      ctx.quadraticCurveTo(r * -1.06, sd * r * 0.3, r * -1.02, sd * r * 0.52);
      ctx.quadraticCurveTo(r * -0.4, sd * (gap + r * 0.52), r * 0.45, sd * (gap + r * 0.5));
      ctx.quadraticCurveTo(r * 1.02, sd * (gap + r * 0.34), r * 1.12, sd * gap * 0.35);
      ctx.closePath(); ctx.fill();
      // 壳面
      var cg = ctx.createLinearGradient(r * 0.6, sd * gap, r * -0.6, sd * r * 1.15);
      cg.addColorStop(0, '#5d4152'); cg.addColorStop(0.5, '#402b3c'); cg.addColorStop(1, '#241722');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(r * 1.16, sd * (gap + r * 0.16));
      ctx.quadraticCurveTo(r * 0.72, sd * r * 1.02, r * 0.02, sd * r * 1.12);
      ctx.quadraticCurveTo(r * -0.78, sd * r * 1.08, r * -1.14, sd * r * 0.52);
      ctx.quadraticCurveTo(r * -1.22, sd * r * 0.2, r * -0.95, sd * (gap + r * 0.3));
      ctx.quadraticCurveTo(r * -0.3, sd * (gap + r * 0.44), r * 0.5, sd * (gap + r * 0.42));
      ctx.quadraticCurveTo(r * 1.0, sd * (gap + r * 0.3), r * 1.16, sd * (gap + r * 0.16));
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(8,6,12,0.85)'; ctx.lineWidth = Math.max(1, r * 0.06); ctx.stroke();
      // 壳面分节弧纹 + 受光边
      ctx.strokeStyle = 'rgba(226,205,220,0.28)'; ctx.lineWidth = Math.max(1, r * 0.055);
      for (var seg = 0; seg < 3; seg++) {
        var sx = r * (0.62 - seg * 0.52);
        ctx.beginPath();
        ctx.moveTo(sx, sd * (gap + r * 0.4));
        ctx.quadraticCurveTo(sx - r * 0.16, sd * r * 0.82, sx - r * 0.05, sd * r * 1.06);
        ctx.stroke();
      }
      if (sd < 0) {
        ctx.strokeStyle = 'rgba(232,214,228,0.45)';
        ctx.beginPath();
        ctx.moveTo(r * 1.05, -r * 0.55);
        ctx.quadraticCurveTo(r * 0.4, -r * 1.1, r * -0.5, -r * 1.08);
        ctx.stroke();
      }
      // 壳上骨瘤
      [[0.35, 0.78, 0.17], [-0.45, 0.85, 0.21], [-0.85, 0.55, 0.14]].forEach(function (bump) {
        ctx.fillStyle = 'rgba(150,112,130,0.85)';
        ctx.beginPath(); ctx.arc(bump[0] * r, sd * bump[1] * r, bump[2] * r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(235,215,225,0.55)';
        ctx.beginPath();
        ctx.arc(bump[0] * r - bump[2] * r * 0.3, sd * bump[1] * r - bump[2] * r * 0.3, bump[2] * r * 0.38, 0, Math.PI * 2);
        ctx.fill();
      });
      // 裂缘獠牙：沿纵裂交错向内（大形标记）
      ctx.fillStyle = '#e9dfc6';
      for (var fi = 0; fi < 6; fi++) {
        var fx = r * (0.88 - fi * 0.31);
        var fy = sd * (gap + r * (0.3 - Math.abs(fi - 2.5) * 0.03));
        var fl = r * (0.3 - Math.abs(fi - 2.5) * 0.035) * (0.7 + open * 0.5);
        ctx.beginPath();
        ctx.moveTo(fx + r * 0.09, fy);
        ctx.lineTo(fx - r * 0.05, fy - sd * fl);
        ctx.lineTo(fx - r * 0.13, fy);
        ctx.closePath(); ctx.fill();
      }
      // 壳前小眼（每侧一颗，不抢裂口）
      ctx.fillStyle = '#140a10';
      ctx.beginPath(); ctx.arc(r * 1.02, sd * r * 0.52, r * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff7a52';
      ctx.beginPath(); ctx.arc(r * 1.05, sd * r * 0.52, r * 0.055, 0, Math.PI * 2); ctx.fill();
    });
    // 尾端骨刺簇
    ctx.fillStyle = bone;
    [-0.3, 0, 0.3].forEach(function (off) {
      ctx.beginPath();
      ctx.moveTo(r * -1.08, off * r);
      ctx.lineTo(r * -1.5, off * r * 1.7);
      ctx.lineTo(r * -1.02, off * r + r * 0.14);
      ctx.closePath(); ctx.fill();
    });
    ctx.restore(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  },

  // 骨翼诡：宽翼指骨架 + 破膜，一侧翼膜撕裂缺块，翼展是标记
  _drawBonewing: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var flap = deadP ? 0.15 : Math.sin(t * 4.8);
    var bone = '#d8cdb2', boneDk = '#9a8d70';
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    [-1, 1].forEach(function (sd) {
      var broken = sd > 0; // 近侧翼破损
      var fold = 1 - Math.max(0, flap) * 0.16;          // 扇动时翼面收拢
      var sweep = flap * r * 0.22;                       // 翼尖前后摆
      function P(x, y) { return [x * r + sweep * (Math.abs(y) / 2.6), sd * y * r * fold]; }
      var shoulder = P(0.3, 0.32), wrist = P(-0.05, 1.5);
      var tip = broken ? P(-0.72, 2.18) : P(-1.02, 2.68);
      // 翼指末端（后缘 scallop 点）
      var fingers = broken
        ? [P(-1.28, 1.72), P(-1.34, 1.18), P(-1.18, 0.68), P(-0.92, 0.34)]
        : [P(-1.62, 2.18), P(-1.72, 1.62), P(-1.56, 1.05), P(-1.24, 0.55), P(-0.92, 0.32)];
      // 翼膜：指间扇贝边，破翼缺一块露出指骨
      var mg = ctx.createLinearGradient(0, 0, tip[0], tip[1]);
      mg.addColorStop(0, 'rgba(74,60,76,0.94)');
      mg.addColorStop(0.6, 'rgba(52,42,58,0.92)');
      mg.addColorStop(1, 'rgba(36,30,44,0.9)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.moveTo(shoulder[0], shoulder[1]);
      ctx.quadraticCurveTo(P(0.28, 1.05)[0], P(0.28, 1.05)[1], wrist[0], wrist[1]);
      ctx.quadraticCurveTo(P(-0.55, broken ? 1.95 : 2.35)[0], P(-0.55, broken ? 1.95 : 2.35)[1], tip[0], tip[1]);
      for (var fi = 0; fi < fingers.length; fi++) {
        var fp = fingers[fi];
        var prev = fi === 0 ? tip : fingers[fi - 1];
        var midX = (prev[0] + fp[0]) / 2 + r * 0.22, midY = (prev[1] + fp[1]) / 2 - sd * r * 0.1;
        if (broken && fi === 1) { // 撕裂缺口：膜边内凹成尖角
          ctx.lineTo(midX + r * 0.34, midY - sd * r * 0.34);
          ctx.lineTo(fp[0], fp[1]);
        } else {
          ctx.quadraticCurveTo(midX, midY, fp[0], fp[1]);
        }
      }
      ctx.quadraticCurveTo(P(-0.4, 0.3)[0], P(-0.4, 0.3)[1], shoulder[0], shoulder[1]);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(10,8,16,0.8)'; ctx.lineWidth = 1; ctx.stroke();
      // 膜上破洞（暗斑+撕口线，不用 destination-out 免擦背景）
      if (!broken) {
        ctx.fillStyle = 'rgba(12,10,18,0.85)';
        ctx.beginPath();
        var hole = P(-1.05, 1.55);
        ctx.ellipse(hole[0], hole[1], r * 0.2, r * 0.13, sd * 0.7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(200,190,175,0.5)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(hole[0] - r * 0.16, hole[1]); ctx.lineTo(hole[0] + r * 0.2, hole[1] + sd * r * 0.08); ctx.stroke();
      }
      // 翼指骨：宽展放射，破翼指骨伸出膜外
      ctx.strokeStyle = bone;
      ctx.lineWidth = Math.max(1.8, r * 0.12);
      ctx.beginPath(); ctx.moveTo(shoulder[0], shoulder[1]);
      ctx.quadraticCurveTo(P(0.28, 1.05)[0], P(0.28, 1.05)[1], wrist[0], wrist[1]);
      ctx.quadraticCurveTo(P(-0.55, broken ? 1.95 : 2.35)[0], P(-0.55, broken ? 1.95 : 2.35)[1], tip[0], tip[1]);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.2, r * 0.075);
      fingers.forEach(function (fp, idx) {
        ctx.beginPath(); ctx.moveTo(wrist[0], wrist[1]);
        var ext = (broken && idx <= 1) ? 1.18 : 1;
        ctx.lineTo(wrist[0] + (fp[0] - wrist[0]) * ext, wrist[1] + (fp[1] - wrist[1]) * ext);
        ctx.stroke();
        ctx.fillStyle = boneDk; // 指节
        ctx.beginPath();
        ctx.arc((wrist[0] + fp[0]) / 2, (wrist[1] + fp[1]) / 2, Math.max(1.2, r * 0.06), 0, Math.PI * 2);
        ctx.fill();
      });
      // 腕爪
      ctx.fillStyle = bone;
      ctx.beginPath();
      ctx.moveTo(wrist[0], wrist[1]);
      ctx.lineTo(wrist[0] + r * 0.34, wrist[1] + sd * r * 0.3);
      ctx.lineTo(wrist[0] - r * 0.05, wrist[1] + sd * r * 0.34);
      ctx.closePath(); ctx.fill();
      if (broken) { // 垂落的破膜片
        ctx.fillStyle = 'rgba(58,46,64,0.92)';
        ctx.beginPath();
        var dp = P(-1.34, 1.18);
        ctx.moveTo(dp[0], dp[1]);
        ctx.quadraticCurveTo(dp[0] - r * 0.1, dp[1] + sd * r * 0.5, dp[0] - r * 0.42, dp[1] + sd * r * 0.62);
        ctx.quadraticCurveTo(dp[0] - r * 0.3, dp[1] + sd * r * 0.22, dp[0] - r * 0.36, dp[1]);
        ctx.closePath(); ctx.fill();
      }
    });
    // 尾：骨节 + 扇形尾羽骨
    ctx.strokeStyle = boneDk;
    for (var ts = 0; ts < 3; ts++) {
      ctx.lineWidth = Math.max(1.4, r * (0.13 - ts * 0.03));
      ctx.beginPath();
      ctx.moveTo(-r * (0.9 + ts * 0.3), Math.sin(t * 3 + ts) * r * 0.08);
      ctx.lineTo(-r * (1.2 + ts * 0.3), Math.sin(t * 3 + ts + 0.7) * r * 0.11);
      ctx.stroke();
    }
    ctx.fillStyle = bone;
    [-0.42, -0.14, 0.14, 0.42].forEach(function (off) {
      ctx.beginPath();
      ctx.moveTo(-r * 1.78, Math.sin(t * 3 + 2.4) * r * 0.11);
      ctx.lineTo(-r * 2.34, off * r * 1.5);
      ctx.lineTo(-r * 1.86, off * r);
      ctx.closePath(); ctx.fill();
    });
    // 瘦躯 + 肋骨笼
    var bg = ctx.createLinearGradient(-r, 0, r, 0);
    bg.addColorStop(0, '#3d3748'); bg.addColorStop(0.6, '#2c2738'); bg.addColorStop(1, '#1e1a28');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.02, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(8,8,14,0.85)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.strokeStyle = 'rgba(216,205,178,0.9)'; ctx.lineWidth = Math.max(1.2, r * 0.08);
    for (var rib = 0; rib < 4; rib++) {
      var rx = r * (0.44 - rib * 0.3);
      [-1, 1].forEach(function (sd) {
        ctx.beginPath();
        ctx.moveTo(rx, sd * r * 0.08);
        ctx.quadraticCurveTo(rx - r * 0.14, sd * r * 0.42, rx - r * 0.3, sd * r * (0.46 - rib * 0.04));
        ctx.stroke();
      });
    }
    ctx.strokeStyle = boneDk; ctx.lineWidth = Math.max(1.4, r * 0.09); // 脊柱
    ctx.beginPath(); ctx.moveTo(r * 0.85, 0); ctx.lineTo(-r * 0.95, 0); ctx.stroke();
    // 利爪前探（攻击时伸）
    [-1, 1].forEach(function (sd) {
      var footX = r * (0.92 + atk * 0.4), footY = sd * r * (0.62 - atk * 0.12);
      ctx.strokeStyle = boneDk; ctx.lineWidth = Math.max(1.6, r * 0.11);
      ctx.beginPath(); ctx.moveTo(r * 0.45, sd * r * 0.4); ctx.lineTo(footX, footY); ctx.stroke();
      ctx.strokeStyle = bone; ctx.lineWidth = Math.max(1.2, r * 0.08);
      for (var cl = -1; cl <= 1; cl++) {
        ctx.beginPath(); ctx.moveTo(footX, footY);
        ctx.quadraticCurveTo(footX + r * 0.3, footY + cl * r * 0.18, footX + r * 0.44, footY + cl * r * 0.3);
        ctx.stroke();
      }
    });
    // 头：长喙骨颅 + 后掠骨冠 + 红眼
    var hx = r * (0.88 + atk * 0.14);
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.24, -r * 0.36);
    ctx.quadraticCurveTo(hx + r * 0.42, -r * 0.34, hx + r * 1.02, -r * 0.05);
    ctx.lineTo(hx + r * 1.08, 0);
    ctx.lineTo(hx + r * 1.02, r * 0.05);
    ctx.quadraticCurveTo(hx + r * 0.42, r * 0.34, hx - r * 0.24, r * 0.36);
    ctx.quadraticCurveTo(hx - r * 0.42, 0, hx - r * 0.24, -r * 0.36);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(110,96,72,0.85)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.strokeStyle = 'rgba(110,96,72,0.75)'; // 喙缝
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.42, -r * 0.18); ctx.lineTo(hx + r * 1.02, 0); ctx.lineTo(hx + r * 0.42, r * 0.18);
    ctx.stroke();
    [-1, 1].forEach(function (sd) {
      ctx.fillStyle = boneDk; // 冠刺
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.14, sd * r * 0.3);
      ctx.lineTo(hx - r * 0.62, sd * r * 0.72);
      ctx.lineTo(hx + r * 0.14, sd * r * 0.4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#16090c';
      ctx.beginPath(); ctx.ellipse(hx + r * 0.2, sd * r * 0.25, r * 0.14, r * 0.12, sd * 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(hx + r * 0.22, sd * r * 0.25, 0, hx + r * 0.22, sd * r * 0.25, r * 0.3);
      eg.addColorStop(0, 'rgba(255,80,48,0.95)'); eg.addColorStop(1, 'rgba(255,60,38,0)');
      ctx.fillStyle = eg; ctx.fillRect(hx + r * 0.22 - r * 0.32, sd * r * 0.25 - r * 0.32, r * 0.64, r * 0.64);
      ctx.fillStyle = '#ffe0bd';
      ctx.beginPath(); ctx.arc(hx + r * 0.24, sd * r * 0.25, Math.max(1.2, r * 0.06), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
    ctx.restore(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  },

  // 独眼巨诡：不对称肩背——一侧巨肩巨臂，另一侧萎缩，独眼居中
  _drawBrute: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var step = deadP ? 0.4 : Math.sin(t * 1.9);
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var bone = '#d5c9ac', boneDk = '#9a8d70';
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 双腿：巨肩侧更粗
    [-1, 1].forEach(function (sd) {
      var big = sd < 0;
      var sw = sd * step * r * 0.2;
      ctx.strokeStyle = big ? '#333c48' : '#262e3a';
      ctx.lineWidth = r * (big ? 0.5 : 0.4);
      ctx.beginPath();
      ctx.moveTo(-r * 0.28, sd * r * 0.44);
      ctx.lineTo(-r * 0.58 + sw, sd * r * (big ? 0.88 : 0.78));
      ctx.lineTo(-r * 0.3 + sw * 1.4, sd * r * (big ? 1.18 : 1.04));
      ctx.stroke();
      ctx.strokeStyle = bone; ctx.lineWidth = Math.max(1.4, r * 0.09);
      for (var toe = -1; toe <= 1; toe++) {
        ctx.beginPath();
        ctx.moveTo(-r * 0.3 + sw * 1.4, sd * r * (big ? 1.18 : 1.04));
        ctx.lineTo(-r * 0.0 + sw * 1.4, sd * r * (big ? 1.18 : 1.04) + toe * r * 0.15);
        ctx.stroke();
      }
    });
    // 佝偻躯干：背峰偏向巨肩侧，脊线斜走
    var bg = ctx.createLinearGradient(-r, -r, r * 0.9, r);
    bg.addColorStop(0, '#49535f'); bg.addColorStop(0.5, '#303844'); bg.addColorStop(1, '#1c212b');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(r * 0.74, -r * 0.34);
    ctx.quadraticCurveTo(r * 0.38, -r * 1.08, -r * 0.34, -r * 1.0);
    ctx.quadraticCurveTo(-r * 1.14, -r * 0.72, -r * 1.08, -r * 0.08);
    ctx.quadraticCurveTo(-r * 1.06, r * 0.52, -r * 0.44, r * 0.8);
    ctx.quadraticCurveTo(r * 0.24, r * 0.94, r * 0.68, r * 0.42);
    ctx.quadraticCurveTo(r * 0.92, r * 0.04, r * 0.74, -r * 0.34);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(8,10,14,0.88)'; ctx.lineWidth = Math.max(1.2, r * 0.07); ctx.stroke();
    ctx.strokeStyle = 'rgba(205,220,240,0.42)'; ctx.lineWidth = Math.max(1.1, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(r * 0.5, -r * 0.78);
    ctx.quadraticCurveTo(r * -0.1, -r * 1.06, r * -0.72, -r * 0.86);
    ctx.stroke();
    // 背甲鳞片偏向巨肩侧搭接 + 一道甲缝红
    for (var pl = 2; pl >= 0; pl--) {
      var px = -r * (0.05 + pl * 0.36), py = -r * (0.22 - pl * 0.05);
      ctx.fillStyle = pl % 2 ? '#242b36' : '#333d4a';
      ctx.beginPath(); ctx.ellipse(px, py, r * 0.27, r * (0.78 - pl * 0.09), 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(205,220,238,0.4)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(px, py, r * 0.27, r * (0.78 - pl * 0.09), 0.18, Math.PI * 0.95, Math.PI * 1.55); ctx.stroke();
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,74,44,0.65)'; ctx.lineWidth = Math.max(1.2, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, -r * 0.62); ctx.lineTo(-r * 0.16, -r * 0.18); ctx.lineTo(-r * 0.3, r * 0.24);
    ctx.stroke(); ctx.restore();
    // 脊刺沿斜脊线，巨肩侧更高
    for (var sk = 0; sk < 5; sk++) {
      var skx = r * (0.34 - sk * 0.34), sky = -r * (0.34 - sk * 0.06);
      var skh = r * (0.52 - sk * 0.06);
      ctx.fillStyle = sk % 2 ? boneDk : bone;
      ctx.beginPath();
      ctx.moveTo(skx + r * 0.13, sky);
      ctx.lineTo(skx - r * 0.3, sky - skh);
      ctx.lineTo(skx - r * 0.16, sky + r * 0.1);
      ctx.closePath(); ctx.fill();
    }
    // 腰布 + 骨片裙
    ctx.fillStyle = '#46311f';
    ctx.beginPath(); ctx.ellipse(-r * 0.56, r * 0.06, r * 0.28, r * 0.72, 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = boneDk;
    [-0.42, -0.14, 0.14, 0.42].forEach(function (off) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, off * r + r * 0.06);
      ctx.lineTo(-r * 1.02, off * r * 1.25 + r * 0.06);
      ctx.lineTo(-r * 0.68, off * r + r * 0.2);
      ctx.closePath(); ctx.fill();
    });
    // 双臂：巨臂（-侧）长而粗、攻击主砸；萎缩臂（+侧）短细
    [-1, 1].forEach(function (sd) {
      var big = sd < 0;
      var sway = deadP ? 0 : Math.sin(t * 1.9 + sd) * r * 0.07;
      var shX = r * (big ? 0.4 : 0.34), shY = sd * r * (big ? 0.86 : 0.66);
      var elX = r * (big ? 0.82 : 0.66) + atk * r * (big ? 0.34 : 0.14);
      var elY = sd * r * (big ? 1.34 : 1.02) + sway;
      var fistX = r * ((big ? 1.14 : 0.88) + atk * (big ? 0.62 : 0.24));
      var fistY = sd * r * ((big ? 1.52 : 1.14) - atk * (big ? 0.5 : 0.2)) + sway;
      ctx.strokeStyle = big ? '#39434f' : '#252c37';
      ctx.lineWidth = r * (big ? 0.52 : 0.34);
      ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(elX, elY); ctx.stroke();
      ctx.lineWidth = r * (big ? 0.38 : 0.24);
      ctx.beginPath(); ctx.moveTo(elX, elY); ctx.lineTo(fistX, fistY); ctx.stroke();
      ctx.strokeStyle = 'rgba(205,220,240,0.3)'; ctx.lineWidth = Math.max(1.2, r * 0.09);
      ctx.beginPath(); ctx.moveTo(shX, shY - sd * r * 0.1); ctx.lineTo(elX, elY - sd * r * 0.1); ctx.stroke();
      // 肩甲：巨侧三层骨板+双刺，萎缩侧一小片
      var layers = big ? 3 : 1;
      for (var ly = layers - 1; ly >= 0; ly--) {
        var shg = ctx.createLinearGradient(shX - r * 0.3, shY, shX + r * 0.4, shY + sd * r * 0.4);
        shg.addColorStop(0, boneDk); shg.addColorStop(1, '#6f6450');
        ctx.fillStyle = shg;
        ctx.beginPath();
        ctx.ellipse(shX - ly * r * 0.09, shY + sd * ly * r * 0.15,
          r * ((big ? 0.44 : 0.3) - ly * 0.05), r * ((big ? 0.39 : 0.27) - ly * 0.04), sd * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(72,62,46,0.8)'; ctx.lineWidth = 1.1; ctx.stroke();
      }
      if (big) {
        ctx.fillStyle = bone;
        [[-0.14, 0.34, -0.58, 0.86], [0.18, 0.4, -0.08, 0.98]].forEach(function (sp) {
          ctx.beginPath();
          ctx.moveTo(shX + sp[0] * r, shY + sd * sp[1] * r);
          ctx.lineTo(shX + sp[2] * r, shY + sd * sp[3] * r);
          ctx.lineTo(shX + (sp[0] + 0.34) * r, shY + sd * (sp[1] + 0.14) * r);
          ctx.closePath(); ctx.fill();
        });
      }
      // 拳 + 巨爪
      ctx.fillStyle = '#3a4350';
      ctx.beginPath(); ctx.arc(fistX, fistY, r * (big ? 0.31 : 0.22), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = bone; ctx.lineWidth = Math.max(1.4, r * (big ? 0.12 : 0.09));
      for (var cl = -1; cl <= 1; cl++) {
        ctx.beginPath();
        ctx.moveTo(fistX + r * 0.18, fistY + cl * r * 0.17);
        ctx.quadraticCurveTo(fistX + r * 0.54, fistY + cl * r * 0.26,
          fistX + r * (big ? 0.72 : 0.52), fistY + cl * r * 0.38);
        ctx.stroke();
      }
    });
    // 头颅偏向萎缩侧，独眼正对前方
    var hx = r * (0.84 + atk * 0.16), hy = r * 0.14;
    // 双角不对称：巨侧长角，另一侧断桩
    ctx.fillStyle = boneDk;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.16, hy - r * 0.36);
    ctx.quadraticCurveTo(hx - r * 0.66, hy - r * 0.8, hx - r * 0.86, hy - r * 1.12);
    ctx.quadraticCurveTo(hx - r * 0.3, hy - r * 0.72, hx + r * 0.14, hy - r * 0.52);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.12, hy + r * 0.38);
    ctx.quadraticCurveTo(hx - r * 0.4, hy + r * 0.66, hx - r * 0.5, hy + r * 0.78);
    ctx.lineTo(hx - r * 0.34, hy + r * 0.68); ctx.lineTo(hx - r * 0.42, hy + r * 0.58);
    ctx.quadraticCurveTo(hx - r * 0.1, hy + r * 0.6, hx + r * 0.16, hy + r * 0.5);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#efe7d2';
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.5, hy + r * 0.78); ctx.lineTo(hx - r * 0.34, hy + r * 0.68);
    ctx.lineTo(hx - r * 0.42, hy + r * 0.58); ctx.lineTo(hx - r * 0.3, hy + r * 0.72);
    ctx.closePath(); ctx.fill();
    var hg = ctx.createRadialGradient(hx - r * 0.12, hy - r * 0.16, r * 0.1, hx, hy, r * 0.74);
    hg.addColorStop(0, '#525e6c'); hg.addColorStop(1, '#212833');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(hx, hy, r * 0.64, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(8,10,14,0.88)'; ctx.lineWidth = Math.max(1.2, r * 0.06); ctx.stroke();
    // 眉骨骨檐（巨侧更厚）
    ctx.fillStyle = boneDk;
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.1, hy - r * 0.58);
    ctx.quadraticCurveTo(hx + r * 0.66, hy - r * 0.52, hx + r * 0.78, hy - r * 0.12);
    ctx.quadraticCurveTo(hx + r * 0.6, hy - r * 0.3, hx + r * 0.28, hy - r * 0.3);
    ctx.quadraticCurveTo(hx + r * 0.02, hy - r * 0.4, hx + r * 0.1, hy - r * 0.58);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.14, hy + r * 0.56);
    ctx.quadraticCurveTo(hx + r * 0.6, hy + r * 0.48, hx + r * 0.72, hy + r * 0.16);
    ctx.quadraticCurveTo(hx + r * 0.52, hy + r * 0.3, hx + r * 0.24, hy + r * 0.3);
    ctx.quadraticCurveTo(hx + r * 0.06, hy + r * 0.4, hx + r * 0.14, hy + r * 0.56);
    ctx.closePath(); ctx.fill();
    // 独眼
    var blink = (!deadP && Math.sin(t * 0.85 + (e.seed || 0)) > 0.986) ? 0.16 : 1;
    var eyeX = hx + r * 0.38;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(eyeX, hy, r * 0.42, r * 0.44 * blink, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#e9dfc6';
    ctx.fillRect(eyeX - r * 0.45, hy - r * 0.48, r * 0.95, r * 0.96);
    ctx.strokeStyle = 'rgba(176,42,42,0.7)'; ctx.lineWidth = 1.1;
    for (var vn = 0; vn < 7; vn++) {
      var va = vn / 7 * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(eyeX + Math.cos(va) * r * 0.4, hy + Math.sin(va) * r * 0.42);
      ctx.quadraticCurveTo(eyeX + Math.cos(va + 0.3) * r * 0.3, hy + Math.sin(va + 0.3) * r * 0.32,
        eyeX + Math.cos(va) * r * 0.21, hy + Math.sin(va) * r * 0.22);
      ctx.stroke();
    }
    var ig = ctx.createRadialGradient(eyeX + r * 0.06, hy, 0, eyeX, hy, r * 0.27);
    ig.addColorStop(0, '#ff7a52'); ig.addColorStop(0.55, '#c1272d'); ig.addColorStop(1, '#5e0f18');
    ctx.fillStyle = ig;
    ctx.beginPath(); ctx.arc(eyeX + r * 0.04, hy, r * 0.26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0d0408';
    ctx.beginPath(); ctx.ellipse(eyeX + r * 0.1, hy, r * (0.1 - atk * 0.035), r * 0.18, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.arc(eyeX + r * 0.14, hy - r * 0.1, r * 0.055, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(10,8,10,0.92)'; ctx.lineWidth = Math.max(1.6, r * 0.09);
    ctx.beginPath(); ctx.ellipse(eyeX, hy, r * 0.42, r * 0.44 * blink, 0, 0, Math.PI * 2); ctx.stroke();
    // 眼下小嘴獠牙
    ctx.fillStyle = '#38121e';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.62, hy, r * 0.18, r * (0.3 + atk * 0.16), 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
    ctx.fillStyle = '#f0e7d0';
    [-0.26, -0.09, 0.09, 0.26].forEach(function (off) {
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.68, hy + off * r);
      ctx.lineTo(hx + r * 0.94, hy + off * r * 1.3);
      ctx.lineTo(hx + r * 0.66, hy + off * r + r * 0.09);
      ctx.closePath(); ctx.fill();
    });
    if (atk > 0.3) { // 巨臂砸击弧
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,150,95,' + atk * 0.75 + ')';
      ctx.lineWidth = Math.max(2, r * 0.11);
      [-0.85, -0.35, 0.15].forEach(function (off) {
        ctx.beginPath(); ctx.arc(r * 1.25, off * r, r * 1.02, -0.45 + atk * 0.45, 0.2 + atk * 0.45); ctx.stroke();
      });
      ctx.restore();
    }
    ctx.restore(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  },

  // 诡将·无面：竖长面甲 + 骨马轮廓（马首/肋笼/四骨腿），披风长戟，光圈预警
  _drawBoss: function (ctx, e, deadP) {
    var r = e.r, t = e.bob || 0;
    var atk = e.atkAnim > 0 ? Math.sin((0.34 - e.atkAnim) / 0.34 * Math.PI) : 0;
    var enraged = !!e.enraged;
    var bone = '#d9cfb4', boneDk = '#9a8d70';
    var gallop = deadP ? 0.4 : Math.sin(t * 3.4);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 披风双片（覆在马臀两侧，暗红衬边）
    var flut = deadP ? 0 : Math.sin(t * 2.6) * r * 0.09;
    [-1, 1].forEach(function (sd) {
      var cg = ctx.createLinearGradient(-r * 1.9, 0, r * 0.2, 0);
      cg.addColorStop(0, '#100c18'); cg.addColorStop(1, '#2e2340');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(r * 0.05, sd * r * 0.62);
      ctx.quadraticCurveTo(-r * 1.1, sd * (r * 0.98 + flut), -r * 1.95, sd * (r * 0.72 + flut));
      ctx.lineTo(-r * 1.66, sd * r * 0.42);
      ctx.lineTo(-r * 1.9, sd * r * 0.14);
      ctx.quadraticCurveTo(-r * 1.0, sd * r * 0.34, -r * 0.4, sd * r * 0.44);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(165,48,42,' + (enraged ? 0.95 : 0.7) + ')';
      ctx.lineWidth = Math.max(1.4, r * 0.06);
      ctx.beginPath();
      ctx.moveTo(-r * 1.95, sd * (r * 0.72 + flut));
      ctx.lineTo(-r * 1.66, sd * r * 0.42);
      ctx.lineTo(-r * 1.9, sd * r * 0.14);
      ctx.stroke();
    });
    // ---- 骨马：四骨腿（前腿前探、后腿后蹬的奔袭姿态） ----
    function horseLeg(front, sd, far) {
      var ph = (front === (sd > 0)) ? gallop : -gallop;
      var hipX = r * (front ? 0.72 : -1.08), hipY = sd * r * 0.42;
      var kneeX = hipX + r * (front ? 0.42 : -0.4) + ph * r * 0.22;
      var kneeY = sd * r * 0.82;
      var hoofX = hipX + r * (front ? 0.86 : -0.78) + ph * r * 0.42;
      var hoofY = sd * r * 1.02;
      ctx.strokeStyle = far ? boneDk : bone;
      ctx.lineWidth = Math.max(2.2, r * (far ? 0.15 : 0.2));
      ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(kneeX, kneeY); ctx.lineTo(hoofX, hoofY); ctx.stroke();
      ctx.fillStyle = far ? '#6e6350' : boneDk;
      ctx.beginPath(); ctx.arc(kneeX, kneeY, Math.max(1.8, r * 0.1), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1c1826'; // 铁蹄
      ctx.beginPath(); ctx.ellipse(hoofX + r * 0.06, hoofY, r * 0.14, r * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(220,228,240,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(hoofX - r * 0.04, hoofY - r * 0.09); ctx.lineTo(hoofX + r * 0.16, hoofY - r * 0.05); ctx.stroke();
    }
    horseLeg(true, -1, true); horseLeg(false, -1, true);
    // 马身暗影躯干 + 肋笼
    var hb = ctx.createLinearGradient(-r * 1.4, -r * 0.6, r * 1.1, r * 0.6);
    hb.addColorStop(0, '#3a2f4a'); hb.addColorStop(0.55, '#28203a'); hb.addColorStop(1, '#1a1526');
    ctx.fillStyle = hb;
    ctx.beginPath();
    ctx.moveTo(r * 1.12, -r * 0.36);
    ctx.quadraticCurveTo(r * 0.7, -r * 0.8, r * 0.05, -r * 0.76);
    ctx.quadraticCurveTo(-r * 0.9, -r * 0.8, -r * 1.34, -r * 0.44);
    ctx.quadraticCurveTo(-r * 1.52, 0, -r * 1.34, r * 0.44);
    ctx.quadraticCurveTo(-r * 0.9, r * 0.8, r * 0.05, r * 0.76);
    ctx.quadraticCurveTo(r * 0.7, r * 0.8, r * 1.12, r * 0.36);
    ctx.quadraticCurveTo(r * 1.28, 0, r * 1.12, -r * 0.3);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(6,5,12,0.9)'; ctx.lineWidth = Math.max(1.2, r * 0.06); ctx.stroke();
    ctx.strokeStyle = 'rgba(190,202,224,0.35)'; ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.beginPath();
    ctx.moveTo(r * 0.95, -r * 0.44);
    ctx.quadraticCurveTo(r * 0.1, -r * 0.68, r * -0.95, -r * 0.6);
    ctx.stroke();
    // 肋骨（两侧弧排，鞍下露出）
    ctx.strokeStyle = 'rgba(224,214,188,0.95)'; ctx.lineWidth = Math.max(1.8, r * 0.1);
    for (var rib = 0; rib < 5; rib++) {
      var rx = r * (0.62 - rib * 0.34);
      [-1, 1].forEach(function (sd) {
        ctx.beginPath();
        ctx.moveTo(rx, sd * r * 0.14);
        ctx.quadraticCurveTo(rx - r * 0.1, sd * r * 0.62, rx - r * 0.3, sd * r * (0.74 - rib * 0.03));
        ctx.stroke();
      });
    }
    // 马脊椎 + 尾骨链 + 暗鬃尾
    ctx.strokeStyle = boneDk; ctx.lineWidth = Math.max(1.8, r * 0.1);
    ctx.beginPath(); ctx.moveTo(r * 1.05, 0); ctx.lineTo(-r * 1.4, 0); ctx.stroke();
    for (var vt = 0; vt < 6; vt++) {
      ctx.fillStyle = bone;
      ctx.beginPath(); ctx.arc(r * (0.85 - vt * 0.42), 0, Math.max(1.6, r * 0.075), 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(24,18,34,0.95)'; ctx.lineWidth = r * 0.2;
    ctx.beginPath();
    ctx.moveTo(-r * 1.42, 0);
    ctx.quadraticCurveTo(-r * 1.95, Math.sin(t * 3 + 1) * r * 0.14, -r * 2.4, Math.sin(t * 3.4) * r * 0.2);
    ctx.stroke();
    ctx.strokeStyle = boneDk; ctx.lineWidth = Math.max(1.4, r * 0.07);
    ctx.beginPath();
    ctx.moveTo(-r * 1.42, 0);
    ctx.quadraticCurveTo(-r * 1.9, Math.sin(t * 3 + 1) * r * 0.12, -r * 2.32, Math.sin(t * 3.4) * r * 0.18);
    ctx.stroke();
    horseLeg(true, 1, false); horseLeg(false, 1, false);
    // 马颈椎 + 马首骨颅（长颅、耳、烬眼、嚼环残链）
    ctx.strokeStyle = bone; ctx.lineWidth = Math.max(2.2, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(r * 0.95, 0);
    ctx.quadraticCurveTo(r * 1.35, -r * 0.05, r * 1.62, 0);
    ctx.stroke();
    for (var nv = 0; nv < 3; nv++) {
      ctx.fillStyle = boneDk;
      ctx.beginPath(); ctx.arc(r * (1.08 + nv * 0.24), 0, Math.max(1.8, r * 0.09), 0, Math.PI * 2); ctx.fill();
    }
    [-1, 1].forEach(function (sd) { // 马耳
      ctx.fillStyle = boneDk;
      ctx.beginPath();
      ctx.moveTo(r * 1.58, sd * r * 0.2);
      ctx.lineTo(r * 1.34, sd * r * 0.58);
      ctx.lineTo(r * 1.78, sd * r * 0.34);
      ctx.closePath(); ctx.fill();
    });
    var skull = ctx.createLinearGradient(r * 1.5, -r * 0.3, r * 2.35, r * 0.3);
    skull.addColorStop(0, '#e6dcc2'); skull.addColorStop(0.6, bone); skull.addColorStop(1, boneDk);
    ctx.fillStyle = skull;
    ctx.beginPath();
    ctx.moveTo(r * 1.5, -r * 0.3);
    ctx.quadraticCurveTo(r * 1.95, -r * 0.32, r * 2.32, -r * 0.13);
    ctx.lineTo(r * 2.38, 0);
    ctx.lineTo(r * 2.32, r * 0.13);
    ctx.quadraticCurveTo(r * 1.95, r * 0.32, r * 1.5, r * 0.3);
    ctx.quadraticCurveTo(r * 1.38, 0, r * 1.5, -r * 0.3);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(96,84,62,0.85)'; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.strokeStyle = 'rgba(96,84,62,0.8)'; // 鼻骨缝 + 齿列
    ctx.beginPath();
    ctx.moveTo(r * 1.85, -r * 0.16); ctx.lineTo(r * 2.3, -r * 0.05);
    ctx.moveTo(r * 1.85, r * 0.16); ctx.lineTo(r * 2.3, r * 0.05);
    ctx.stroke();
    ctx.fillStyle = '#efe7d2';
    [-1, 1].forEach(function (sd) {
      for (var th = 0; th < 3; th++) {
        ctx.beginPath();
        var thx = r * (2.08 + th * 0.11);
        ctx.moveTo(thx, sd * r * 0.14);
        ctx.lineTo(thx + r * 0.05, sd * r * 0.24);
        ctx.lineTo(thx + r * 0.1, sd * r * 0.13);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#140a0c'; // 马眼窝烬火
      ctx.beginPath(); ctx.ellipse(r * 1.74, sd * r * 0.24, r * 0.11, r * 0.1, sd * 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,84,48,0.95)';
      ctx.beginPath(); ctx.arc(r * 1.76, sd * r * 0.24, Math.max(1.4, r * 0.055), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#efe7d2';
    });
    // 缰绳残链（骑手手到嚼环）
    ctx.strokeStyle = 'rgba(140,150,162,0.85)'; ctx.lineWidth = Math.max(1.2, r * 0.05);
    ctx.setLineDash([r * 0.09, r * 0.07]);
    ctx.beginPath();
    ctx.moveTo(r * 0.72, -r * 0.98);
    ctx.quadraticCurveTo(r * 1.5, -r * 0.72, r * 2.12, -r * 0.16);
    ctx.stroke();
    ctx.setLineDash([]);
    // 鞍具
    ctx.fillStyle = '#3d2c1c';
    ctx.beginPath(); ctx.ellipse(-r * 0.08, 0, r * 0.52, r * 0.66, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(201,151,63,0.75)'; ctx.lineWidth = Math.max(1.2, r * 0.06);
    ctx.beginPath(); ctx.ellipse(-r * 0.08, 0, r * 0.52, r * 0.66, 0, 0, Math.PI * 2); ctx.stroke();
    // ---- 骑手躯干（层叠甲片+金边，甲缝红只一两道） ----
    var bg = ctx.createLinearGradient(-r * 0.6, -r * 0.85, r * 0.75, r * 0.85);
    bg.addColorStop(0, '#423454'); bg.addColorStop(0.5, '#28203a'); bg.addColorStop(1, '#171126');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(r * 0.66, -r * 0.32);
    ctx.quadraticCurveTo(r * 0.38, -r * 0.74, -r * 0.28, -r * 0.7);
    ctx.quadraticCurveTo(-r * 0.78, -r * 0.44, -r * 0.72, 0);
    ctx.quadraticCurveTo(-r * 0.78, r * 0.44, -r * 0.28, r * 0.7);
    ctx.quadraticCurveTo(r * 0.38, r * 0.74, r * 0.66, r * 0.32);
    ctx.quadraticCurveTo(r * 0.84, 0, r * 0.66, -r * 0.36);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(201,151,63,0.7)'; ctx.lineWidth = Math.max(1.3, r * 0.06); ctx.stroke();
    for (var lam = 0; lam < 4; lam++) {
      var lx = r * (0.38 - lam * 0.29);
      ctx.strokeStyle = 'rgba(201,151,63,' + (0.55 - lam * 0.08) + ')';
      ctx.lineWidth = Math.max(1.3, r * 0.06);
      ctx.beginPath();
      ctx.moveTo(lx, -r * (0.58 - lam * 0.05));
      ctx.quadraticCurveTo(lx + r * 0.18, 0, lx, r * (0.58 - lam * 0.05));
      ctx.stroke();
      ctx.fillStyle = '#c9973f';
      [-0.42, 0.42].forEach(function (off) {
        ctx.beginPath(); ctx.arc(lx + r * 0.07, off * r, Math.max(1.3, r * 0.055), 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,64,45,' + (enraged ? 0.95 : 0.7) + ')';
    ctx.lineWidth = Math.max(1.4, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.48); ctx.lineTo(-r * 0.2, -r * 0.16);
    ctx.moveTo(r * 0.28, r * 0.58); ctx.lineTo(r * 0.44, r * 0.3);
    ctx.stroke();
    // 胸口诡石核心（首领红色层级最高）
    var coreG = ctx.createRadialGradient(r * 0.48, 0, 0, r * 0.48, 0, r * 0.4);
    coreG.addColorStop(0, 'rgba(255,126,92,0.95)');
    coreG.addColorStop(0.35, 'rgba(220,45,40,0.75)');
    coreG.addColorStop(1, 'rgba(220,45,40,0)');
    ctx.fillStyle = coreG; ctx.fillRect(r * 0.48 - r * 0.42, -r * 0.42, r * 0.84, r * 0.84);
    ctx.fillStyle = '#ff5a44';
    ctx.beginPath();
    ctx.moveTo(r * 0.48, -r * 0.22); ctx.lineTo(r * 0.63, 0); ctx.lineTo(r * 0.48, r * 0.22);
    ctx.lineTo(r * 0.35, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,224,200,0.95)';
    ctx.beginPath(); ctx.arc(r * 0.49, -r * 0.05, Math.max(1.4, r * 0.05), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 肩甲 + 双臂（持戟臂随攻击挥，缰绳臂前伸）
    [-1, 1].forEach(function (sd) {
      var shX = r * 0.28, shY = sd * r * 0.72;
      for (var layer = 2; layer >= 0; layer--) {
        ctx.fillStyle = ['#423454', '#312747', '#221a36'][layer];
        ctx.beginPath();
        ctx.ellipse(shX - layer * r * 0.07, shY + sd * layer * r * 0.13,
          r * (0.46 - layer * 0.05), r * (0.38 - layer * 0.04), sd * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(201,151,63,0.6)'; ctx.lineWidth = 1.2; ctx.stroke();
      }
      ctx.fillStyle = bone;
      ctx.beginPath();
      ctx.moveTo(shX - r * 0.12, shY + sd * r * 0.3);
      ctx.lineTo(shX - r * 0.54, shY + sd * r * 0.8);
      ctx.lineTo(shX + r * 0.24, shY + sd * r * 0.44);
      ctx.closePath(); ctx.fill();
      var isWeapon = sd > 0;
      var handX = isWeapon ? r * (0.78 + atk * 0.5) : r * 0.72;
      var handY = sd * r * (isWeapon ? (1.08 - atk * 0.42) : 0.98);
      ctx.strokeStyle = '#28203a'; ctx.lineWidth = r * 0.3;
      ctx.beginPath(); ctx.moveTo(shX, shY);
      ctx.quadraticCurveTo(r * 0.7, sd * r * 1.04, handX, handY); ctx.stroke();
      ctx.strokeStyle = 'rgba(201,151,63,0.65)'; ctx.lineWidth = Math.max(1.4, r * 0.08);
      ctx.beginPath(); ctx.moveTo(r * 0.6, sd * r * 1.0); ctx.lineTo(handX, handY); ctx.stroke();
      ctx.fillStyle = boneDk;
      ctx.beginPath(); ctx.arc(handX, handY, r * 0.17, 0, Math.PI * 2); ctx.fill();
    });
    // 长戟横扫
    var sweep = atk * 1.15;
    ctx.save();
    ctx.translate(r * 0.78, r * 1.08);
    ctx.rotate(-0.32 + sweep);
    ctx.strokeStyle = '#4a3421'; ctx.lineWidth = Math.max(2.6, r * 0.13);
    ctx.beginPath(); ctx.moveTo(-r * 0.85, 0); ctx.lineTo(r * 1.55, 0); ctx.stroke();
    ctx.strokeStyle = 'rgba(201,151,63,0.85)'; ctx.lineWidth = Math.max(3, r * 0.16);
    ctx.beginPath(); ctx.moveTo(r * 1.02, 0); ctx.lineTo(r * 1.16, 0); ctx.stroke();
    var bladeG = ctx.createLinearGradient(r * 1.15, -r * 0.3, r * 1.95, r * 0.3);
    bladeG.addColorStop(0, '#eef4f8'); bladeG.addColorStop(0.5, '#9fb2c0'); bladeG.addColorStop(1, '#eef4f8');
    ctx.fillStyle = bladeG;
    ctx.beginPath();
    ctx.moveTo(r * 1.98, 0); ctx.lineTo(r * 1.42, -r * 0.17); ctx.lineTo(r * 1.3, 0);
    ctx.lineTo(r * 1.42, r * 0.17); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r * 1.34, -r * 0.06);
    ctx.quadraticCurveTo(r * 1.05, -r * 0.62, r * 1.42, -r * 0.8);
    ctx.quadraticCurveTo(r * 1.28, -r * 0.38, r * 1.52, -r * 0.1);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b3232a';
    ctx.beginPath();
    ctx.moveTo(r * 1.12, 0);
    ctx.quadraticCurveTo(r * 0.9, r * 0.34 + Math.sin(t * 6) * r * 0.06, r * 1.02, r * 0.58);
    ctx.quadraticCurveTo(r * 1.2, r * 0.3, r * 1.24, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    if (atk > 0.2) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,170,100,' + atk * 0.8 + ')';
      ctx.lineWidth = Math.max(2.2, r * 0.1);
      ctx.beginPath(); ctx.arc(r * 0.78, r * 1.08, r * 1.88, -0.9 + sweep, -0.25 + sweep); ctx.stroke();
      ctx.restore();
    }
    // ---- 无面竖长面甲：长椭圆甲面 + 中脊 + 双竖痕眼 + 横口痕 ----
    var hx = r * 0.86;
    [-1, 1].forEach(function (sd) { // 后掠骨角（一侧缺口）
      var hornG = ctx.createLinearGradient(hx, sd * r * 0.26, hx - r * 0.72, sd * r * 1.02);
      hornG.addColorStop(0, '#8d8570'); hornG.addColorStop(1, '#e2d8be');
      ctx.fillStyle = hornG;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.02, sd * r * 0.26);
      if (sd > 0) {
        ctx.quadraticCurveTo(hx - r * 0.4, sd * r * 0.78, hx - r * 0.74, sd * r * 1.04);
        ctx.quadraticCurveTo(hx - r * 0.28, sd * r * 0.64, hx + r * 0.32, sd * r * 0.42);
      } else {
        ctx.quadraticCurveTo(hx - r * 0.34, sd * r * 0.66, hx - r * 0.52, sd * r * 0.82);
        ctx.lineTo(hx - r * 0.38, sd * r * 0.72); ctx.lineTo(hx - r * 0.46, sd * r * 0.6);
        ctx.quadraticCurveTo(hx - r * 0.16, sd * r * 0.58, hx + r * 0.32, sd * r * 0.42);
      }
      ctx.closePath(); ctx.fill();
    });
    // 面甲主体（沿朝向拉长，额宽颏尖）
    var mg = ctx.createLinearGradient(hx - r * 0.55, -r * 0.34, hx + r * 0.62, r * 0.34);
    mg.addColorStop(0, '#f0e8d4'); mg.addColorStop(0.55, bone); mg.addColorStop(1, boneDk);
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.52, -r * 0.3);
    ctx.quadraticCurveTo(hx + r * 0.1, -r * 0.42, hx + r * 0.48, -r * 0.26);
    ctx.quadraticCurveTo(hx + r * 0.72, -r * 0.1, hx + r * 0.74, 0);
    ctx.quadraticCurveTo(hx + r * 0.72, r * 0.1, hx + r * 0.48, r * 0.26);
    ctx.quadraticCurveTo(hx + r * 0.1, r * 0.42, hx - r * 0.52, r * 0.3);
    ctx.quadraticCurveTo(hx - r * 0.68, 0, hx - r * 0.52, -r * 0.3);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,76,52,0.9)'; ctx.lineWidth = Math.max(1.3, r * 0.06); ctx.stroke();
    // 甲面分片线 + 中脊
    ctx.strokeStyle = 'rgba(110,96,72,0.75)'; ctx.lineWidth = Math.max(1, r * 0.045);
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.5, 0); ctx.lineTo(hx + r * 0.7, 0);
    ctx.moveTo(hx - r * 0.18, -r * 0.36); ctx.quadraticCurveTo(hx - r * 0.05, 0, hx - r * 0.18, r * 0.36);
    ctx.moveTo(hx + r * 0.3, -r * 0.32); ctx.quadraticCurveTo(hx + r * 0.42, 0, hx + r * 0.3, r * 0.32);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(84,72,52,0.85)'; // 裂纹
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.42, -r * 0.26); ctx.lineTo(hx - r * 0.2, -r * 0.1); ctx.lineTo(hx - r * 0.34, r * 0.1);
    ctx.stroke();
    // 额心小诡石
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,70,48,0.95)';
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.3, -r * 0.09); ctx.lineTo(hx - r * 0.18, 0);
    ctx.lineTo(hx - r * 0.3, r * 0.09); ctx.lineTo(hx - r * 0.4, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // 双竖痕眼 + 横口痕（燃烧）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    [-1, 1].forEach(function (sd) {
      var ex = hx + r * 0.42, ey = sd * r * 0.19;
      var eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, r * (enraged ? 0.44 : 0.34));
      eg.addColorStop(0, 'rgba(255,76,48,0.95)'); eg.addColorStop(1, 'rgba(255,56,38,0)');
      ctx.fillStyle = eg; ctx.fillRect(ex - r * 0.46, ey - r * 0.46, r * 0.92, r * 0.92);
      ctx.fillStyle = '#ff4636';
      ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.16, r * 0.05, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,226,204,0.97)';
      ctx.beginPath(); ctx.ellipse(ex + r * 0.03, ey, r * 0.085, r * 0.022, 0, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = 'rgba(255,72,50,0.9)';
    ctx.beginPath(); ctx.ellipse(hx + r * 0.62, 0, r * 0.1, r * 0.035, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 血泪痕沿甲面后流
    ctx.strokeStyle = 'rgba(158,32,36,0.8)'; ctx.lineWidth = Math.max(1.4, r * 0.06);
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.34, sd * r * 0.22);
      ctx.quadraticCurveTo(hx + r * 0.05, sd * r * 0.3, hx - r * 0.3, sd * r * 0.28);
      ctx.stroke();
    });
    // 王者光圈（首领预警层级保留，椭圆贴合骨马长形）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,130,80,' + (enraged ? 0.75 : 0.52) + ')';
    ctx.lineWidth = Math.max(1.6, r * 0.07);
    ctx.beginPath(); ctx.ellipse(r * 0.15, 0, r * 1.62, r * 1.3, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,192,112,0.8)'; ctx.lineWidth = Math.max(2, r * 0.09);
    for (var tick = 0; tick < 8; tick++) {
      var ta = (deadP ? 0 : t * 0.7) + tick / 8 * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(r * 0.15 + Math.cos(ta) * r * 1.62, Math.sin(ta) * r * 1.3);
      ctx.lineTo(r * 0.15 + Math.cos(ta) * r * 1.77, Math.sin(ta) * r * 1.43);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  },

  // 箭矢 + 诡物（剪影 + 眼睛优先：雾里先看到轮廓和眼睛）
  draw: function (ctx, state) { /* v24 纸片诡物：粗描边+排线+红眼+立牌摇摆 */
    var i;
    if (state.tracers.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < state.tracers.length; i++) {
        var tr = state.tracers[i];
        var a = Math.max(0, tr.life / tr.max), pr = 1 - a;
        ctx.save(); if (DL.Iso) DL.Iso.anchor(ctx, tr.x1, tr.y1); // 特效直立不被等距压扁
        var ang = Math.atan2(tr.y2 - tr.y1, tr.x2 - tr.x1);
        var px = tr.x1 + (tr.x2 - tr.x1) * pr, py = tr.y1 + (tr.y2 - tr.y1) * pr;
        ctx.strokeStyle = tr.color; ctx.fillStyle = tr.color; ctx.lineCap = 'round';
        if (tr.kind === 'slash') {
          // 挥砍：月牙弧光扫过目标，弧角随进度展开
          ctx.globalAlpha = Math.sin(pr * Math.PI) * 0.95;
          ctx.lineWidth = 9 - pr * 4;
          ctx.beginPath();
          ctx.arc(tr.x2, tr.y2, 48, ang - 1.9 + pr * 1.5, ang - 0.5 + pr * 1.7);
          ctx.stroke();
          ctx.lineWidth = 3.4; ctx.strokeStyle = '#fff6e0';
          ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 38, ang - 1.7 + pr * 1.5, ang - 0.7 + pr * 1.7); ctx.stroke();
        } else if (tr.kind === 'thrust') {
          // 穿刺：细长枪芒直贯 + 尖端星芒
          var ex = tr.x1 + (tr.x2 - tr.x1) * Math.min(1, pr * 1.6), ey = tr.y1 + (tr.y2 - tr.y1) * Math.min(1, pr * 1.6);
          ctx.globalAlpha = a;
          ctx.lineWidth = 5.5; ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(ex, ey); ctx.stroke();
          ctx.lineWidth = 1.4; ctx.strokeStyle = '#ffffff';
          ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(ex, ey); ctx.stroke();
          ctx.globalAlpha = Math.sin(pr * Math.PI);
          for (var sp = 0; sp < 4; sp++) {
            var sa = ang + sp * Math.PI / 2 + pr * 2;
            ctx.beginPath(); ctx.moveTo(tr.x2, tr.y2);
            ctx.lineTo(tr.x2 + Math.cos(sa) * 13, tr.y2 + Math.sin(sa) * 13); ctx.stroke();
          }
        } else if (tr.kind === 'sword') {
          // 飞剑：剑形投射物旋转飞行 + 青色剑气尾迹
          ctx.globalAlpha = a * 0.6; ctx.lineWidth = 7;
          ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(px, py); ctx.stroke();
          ctx.save(); ctx.translate(px, py); ctx.rotate(ang + pr * Math.PI * 4); ctx.scale(1.7, 1.7);
          ctx.globalAlpha = 1; ctx.fillStyle = '#e8fbff';
          ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(2, -3.4); ctx.lineTo(-9, -2); ctx.lineTo(-12, 0); ctx.lineTo(-9, 2); ctx.lineTo(2, 3.4); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#2e5f5a'; ctx.fillRect(-13, -4.5, 3.4, 9);
          ctx.restore();
          if (pr > 0.82) { ctx.globalAlpha = (pr - 0.82) * 5; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 8 + (pr - 0.82) * 90, 0, Math.PI * 2); ctx.stroke(); }
        } else if (tr.kind === 'magic' || tr.kind === 'frost') {
          // 魔法/符箓：施法者头顶法阵旋转 + 符光弹弧线飞出 + 命中爆开
          ctx.globalAlpha = a * 0.95; ctx.lineWidth = 3.4;
          ctx.save(); ctx.translate(tr.x1, tr.y1 - 8); ctx.rotate(pr * 5);
          ctx.beginPath(); ctx.arc(0, 0, 24, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath();
          for (var mp2 = 0; mp2 < 3; mp2++) {
            var ma2 = mp2 * Math.PI * 2 / 3;
            ctx.moveTo(Math.cos(ma2) * 24, Math.sin(ma2) * 24);
            ctx.lineTo(Math.cos(ma2 + 2.4) * 24, Math.sin(ma2 + 2.4) * 24);
          }
          ctx.stroke(); ctx.restore();
          var arcY = py - Math.sin(pr * Math.PI) * 42;
          ctx.globalAlpha = 0.5; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1 - 8);
          ctx.quadraticCurveTo((tr.x1 + tr.x2) / 2, Math.min(tr.y1, tr.y2) - 84, px, arcY); ctx.stroke();
          ctx.globalAlpha = 1;
          var mg = ctx.createRadialGradient(px, arcY, 0, px, arcY, 21);
          mg.addColorStop(0, '#ffffff'); mg.addColorStop(0.45, tr.color); mg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(px, arcY, 21, 0, Math.PI * 2); ctx.fill();
          if (pr > 0.8) { ctx.globalAlpha = (pr - 0.8) * 4.5; ctx.strokeStyle = tr.color; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 6 + (pr - 0.8) * 110, 0, Math.PI * 2); ctx.stroke(); }
        } else if (tr.kind === 'gun') {
          // 开枪/炮：炮口火光 + 高速弹丸拖尾 + 命中火花环
          if (pr < 0.3) {
            ctx.globalAlpha = (0.3 - pr) * 3; ctx.fillStyle = '#ffd98a';
            ctx.save(); ctx.translate(tr.x1, tr.y1); ctx.rotate(ang);
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(30, -8); ctx.lineTo(20, 0); ctx.lineTo(30, 8); ctx.closePath(); ctx.fill();
            ctx.restore();
          }
          var bp = Math.min(1, pr * 1.35);
          var bx = tr.x1 + (tr.x2 - tr.x1) * bp, by = tr.y1 + (tr.y2 - tr.y1) * bp - Math.sin(bp * Math.PI) * 16;
          ctx.globalAlpha = a; ctx.lineWidth = 7.5;
          ctx.beginPath(); ctx.moveTo(bx - Math.cos(ang) * 26, by - Math.sin(ang) * 26); ctx.lineTo(bx, by); ctx.stroke();
          ctx.fillStyle = '#fff3d6'; ctx.beginPath(); ctx.arc(bx, by, 6.5, 0, Math.PI * 2); ctx.fill();
          if (pr > 0.72) { ctx.globalAlpha = (pr - 0.72) * 3.2; ctx.strokeStyle = tr.color; ctx.lineWidth = 3.4;
            ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 8 + (pr - 0.72) * 130, 0, Math.PI * 2); ctx.stroke(); }
        } else if (tr.kind === 'arrow') {
          // 箭矢：抛物线飞行 + 羽尾
          var ay = py - Math.sin(pr * Math.PI) * 30;
          var aAng = Math.atan2((tr.y2 - tr.y1) - Math.cos(pr * Math.PI) * 30 * Math.PI * 0.4, tr.x2 - tr.x1);
          ctx.globalAlpha = a; ctx.lineWidth = 2.4; ctx.strokeStyle = '#e8d9ae';
          ctx.save(); ctx.translate(px, ay); ctx.rotate(aAng); ctx.scale(1.6, 1.6);
          ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(11, 0); ctx.stroke();
          ctx.fillStyle = '#fff6e0';
          ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(9, -3.4); ctx.lineTo(9, 3.4); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#c94f38'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-18, -4.4); ctx.moveTo(-13, 0); ctx.lineTo(-18, 4.4); ctx.stroke();
          ctx.restore();
        } else {
          ctx.globalAlpha = a * 0.85;
          ctx.lineWidth = 1.5 + a * 1.5;
          ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(tr.x2, tr.y2); ctx.stroke();
          ctx.globalAlpha = a;
          ctx.fillStyle = '#fff3d6';
          ctx.beginPath(); ctx.arc(tr.x2, tr.y2, 2.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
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
      ctx.translate(cp.x, cp.y + p * cp.r * 0.35); DL.Iso.upright(ctx);
      // v24.1 立牌朝镜头：只左右翻转不随朝向旋转（人形头朝上、四足横向侧影）
      var _cup = ['brute','boss','bride','monkey','mist','splitter'].indexOf(cp.type) >= 0;
      var _cflip = (Math.cos(cp.angle || 0) - Math.sin(cp.angle || 0)) < 0 ? -1 : 1;
      cp._up = _cup; cp._flip = _cflip;
      var _cvr = Math.min(cp.r, cp.type === 'boss' ? 44 : (cp.type === 'dogking' ? 40 : 32)) * (cp.r <= 15 ? 2.1 : 1.7);
      ctx.scale(_cflip * (_cvr / cp.r), _cvr / cp.r);
      if (_cup) ctx.rotate(-Math.PI / 2); else ctx.scale(1, 0.84);
      ctx.rotate(p * 0.85); // 死亡翻倒
      ctx.scale(1 + p * 0.12, 1 - p * 0.3);
      if (cp.type === 'brute') this._drawBrute(ctx, cp, true);
      else if (cp.type === 'boss') this._drawBoss(ctx, cp, true);
      else if (cp.type === 'mist') this._drawMist(ctx, cp, true);
      else if (cp.type === 'splitter') this._drawSplitter(ctx, cp, true);
      else if (cp.type === 'bonewing') this._drawBonewing(ctx, cp, true);
      else if (cp.type === 'monkey') this._drawMonkey(ctx, cp, true);
      else if (cp.type === 'worm') this._drawWorm(ctx, cp, true);
      else if (cp.type === 'bride') this._drawBride(ctx, cp, true);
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

    var _es = state.enemies.slice().sort(function(a,b){return (a.x+a.y)-(b.x+b.y);});
    for (i = 0; i < _es.length; i++) {
      var e = _es[i];
      var r = e.r;
      // v24.1 体型封顶：普通怪视觉半径≤16.5，仅精英（尸犬王21/诡将23）可大，不衬建筑像玩具
      var vR = Math.min(r, e.type === 'boss' ? 44 : (e.type === 'dogking' ? 40 : 32)) * (r <= 15 ? 2.1 : 1.7); // v30.7/30.9 诡物放大
      var vScale = vR / r;
      var upType = ['brute','boss','bride','monkey','mist','splitter'].indexOf(e.type) >= 0;
      // 屏幕朝向只决定左右翻转（等距投影 x 分量），永不旋转躺倒
      var flip = (Math.cos(e.angle || 0) - Math.sin(e.angle || 0)) < 0 ? -1 : 1;
      e._up = upType; e._flip = flip;
      var bob = Math.sin(e.bob) * 1.5;
      // 深色接触影（水平椭圆贴脚底，不随朝向斜）
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      var shRx = vR * (upType ? 1.05 : 1.55);
      ctx.beginPath(); ctx.ellipse(e.x + 2, e.y + vR * 0.98, shRx, shRx * 0.30, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(10,14,22,0.35)';
      ctx.beginPath(); ctx.ellipse(e.x, e.y + vR * 0.98, shRx * 1.18, shRx * 0.36, 0, 0, Math.PI * 2); ctx.fill();
      var eyeRgb = e.type === 'brute' ? '255,90,60' : '255,60,45'; // v24 红眼统一
      var glowA = e.type === 'boss' ? 0.34 : (e.type === 'dogking' ? 0.3 :
        (e.type === 'brute' ? 0.26 : (e.type === 'mist' ? 0.2 : 0.16)));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var eg = ctx.createRadialGradient(e.x, e.y - vR * 0.4, 0, e.x, e.y - vR * 0.4, vR * 1.7);
      eg.addColorStop(0, 'rgba(' + eyeRgb + ',' + glowA + ')');
      eg.addColorStop(1, 'rgba(' + eyeRgb + ',0)');
      ctx.fillStyle = eg;
      ctx.fillRect(e.x - vR * 2, e.y - vR * 2, vR * 4, vR * 4);
      ctx.restore();

      ctx.save();
      var lungeOff = e.lunge > 0 ? Math.sin((0.18 - e.lunge) / 0.18 * Math.PI) * 8 : 0;
      var recoil = e.hit > 0 ? -e.hit * 26 : 0; // 受击后仰
      ctx.translate(e.x + Math.cos(e.angle) * (lungeOff + recoil),
        e.y + bob + Math.sin(e.angle) * (lungeOff + recoil)); DL.Iso.upright(ctx);
      // v24.1 立牌直立朝镜头：人形固定 -90° 头朝上、四足横向侧影；只翻转+微摇摆，绝不随移动方向转躺
      ctx.scale(flip * vScale, vScale);
      if (upType) ctx.rotate(-Math.PI / 2); else ctx.scale(1, 0.84);
      ctx.rotate((e.hit > 0 ? Math.sin(e.hit * 40) * 0.05 : 0)
        + (DL.Paper ? DL.Paper.sway(state.time, (e.seed || e.x * 0.01), 0.018) : 0)); // 纸片摇摆
      var _br = 1 + Math.sin(state.time * 3.4 + (e.seed || 0) * 3) * 0.015; ctx.scale(_br, 1 / _br); // 纸片呼吸
      if (e.hit > 0) ctx.scale(1 - e.hit * 0.55, 1 + e.hit * 0.4); // 受击挤压
      if (e.type === 'brute') this._drawBrute(ctx, e, false);
      else if (e.type === 'boss') this._drawBoss(ctx, e, false);
      else if (e.type === 'mist') this._drawMist(ctx, e, false);
      else if (e.type === 'splitter') this._drawSplitter(ctx, e, false);
      else if (e.type === 'bonewing') this._drawBonewing(ctx, e, false);
      else if (e.type === 'monkey') this._drawMonkey(ctx, e, false);
      else if (e.type === 'worm') this._drawWorm(ctx, e, false);
      else if (e.type === 'bride') this._drawBride(ctx, e, false);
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

      /* v22 去掉淡蓝贴纸圈，体积靠侧壁挤出+接触影 */
      if (e.hp < e.maxHp || e.type === 'brute' || e.type === 'boss' || e.type === 'dogking') {
        // v24.1 名牌/血条水平置头顶（Iso.anchor 还原直立，不再斜穿身体），宽度贴合封顶体型
        var bw = e.type === 'boss' ? 58 : (e.type === 'dogking' ? 52 : (e.type === 'brute' ? 42 : Math.max(24, vR * 2)));
        var barY = e.y - vR * (upType ? 2.5 : 1.65) - 12;
        ctx.save(); DL.Iso.anchor(ctx, e.x, barY);
        DL.drawBar(ctx, e.x - bw / 2, barY, bw, (e.type === 'boss' || e.type === 'dogking') ? 4.5 : 3.5,
          e.hp / e.maxHp, '#e0604a',
          (e.type === 'brute' || e.type === 'boss' || e.type === 'dogking')
            ? e.name + ' ' + Math.max(0, Math.ceil(e.hp)) + '/' + e.maxHp : null);
        ctx.restore();
      }
    }
  }
};
