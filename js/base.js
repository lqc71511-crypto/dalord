// base.js —— 诡火祭坛、庇护罩、建筑槽位、建造/添薪、箭塔射击、火光渲染
window.DL = window.DL || {};

DL.Base = {
  // 槽位坐标（围绕核心的 8 个点位）
  slotPos: function (index, state) {
    var C = DL.CONFIG;
    var count = state ? DL.slotCount(state) : C.SLOT_COUNT;
    var a = (index / count) * Math.PI * 2 - Math.PI / 2;
    return {
      x: C.CORE_X + Math.cos(a) * C.SLOT_RADIUS,
      y: C.CORE_Y + Math.sin(a) * C.SLOT_RADIUS,
      angle: a
    };
  },

  buildingAtSlot: function (state, slotIndex) {
    for (var i = 0; i < state.buildings.length; i++) {
      if (state.buildings[i].slot === slotIndex) return state.buildings[i];
    }
    return null;
  },

  countType: function (state, type) {
    var n = 0;
    for (var i = 0; i < state.buildings.length; i++) {
      if (state.buildings[i].type === type && !state.buildings[i].constructing) n++;
    }
    return n;
  },

  // 实际造价（含「灰烬」的建造折扣）
  cost: function (state, type) {
    var cfg = DL.CONFIG.BUILD[type];
    var disc = DL.Heroes.buffs(state).buildDiscount;
    // v10.4 诡火方向「降低炮塔消耗」：箭塔/玄武炮造价 -15%/次
    if ((type === 'tower' || type === 'cannon') && state.fireDirs) {
      var tc = state.fireDirs.filter(function (d) { return d === 'towerCost'; }).length;
      disc = Math.min(0.6, disc + tc * 0.15);
    }
    return {
      wood: Math.ceil(cfg.wood * (1 - disc)),
      stone: Math.ceil(cfg.stone * (1 - disc)),
      scrap: Math.ceil(cfg.scrap * (1 - disc))
    };
  },

  canAfford: function (state, c) {
    return state.wood >= c.wood && state.stone >= c.stone && state.scrap >= c.scrap;
  },

  pay: function (state, c) {
    state.wood -= c.wood;
    state.stone -= c.stone;
    state.scrap -= c.scrap;
  },

  // v8 自由选址：判断某个世界坐标能否放建筑（纯函数，可单测）
  // 约束：白天 / 在营地可建环内 / 不压祭坛 / 不与已有建筑重叠。
  canPlaceAt: function (state, x, y, ignore) {
    var C = DL.CONFIG;
    if (!state || state.phase !== 'day') return false;
    if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return false;
    var dx = x - C.CORE_X, dy = y - C.CORE_Y;
    var d = Math.hypot(dx, dy);
    // 可建环随营地等级放宽：巨城范围更大
    var maxD = C.BUILD_MAX_D + (DL.CAMP_TIERS[Math.max(1, Math.min(5, state.campTier || 1))].shieldR || 0);
    if (d < C.BUILD_MIN_D || d > maxD) return false;
    for (var i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      if (b === ignore) continue;
      if (Math.hypot(x - b.x, y - b.y) < C.BUILD_GAP) return false;
    }
    return true;
  },

  // v9 蓝图：后期建筑必须解锁蓝图才能造（击杀首领掉落 / 天道赐福）
  isBlueprintUnlocked: function (state, type) {
    var cfg = DL.CONFIG.BUILD[type];
    if (!cfg || !cfg.blueprint) return true;
    return !!(state && state.blueprints && state.blueprints[cfg.blueprint]);
  },
  unlockBlueprint: function (state, id) {
    var bp = DL.CONFIG.BLUEPRINTS[id];
    if (!bp) return false;
    state.blueprints = state.blueprints || {};
    if (state.blueprints[id]) return false;
    state.blueprints[id] = 1;
    if (DL.UI && DL.UI.toast) DL.UI.toast(state, '蓝图入手：' + bp.name + ' · ' + DL.CONFIG.BUILD[bp.build].name + ' 已解锁');
    if (DL.Map && DL.Map.addFloat) DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 70, '蓝图解锁 · ' + bp.name, '#ffd58a');
    return true;
  },
  // v9 居民房：夜里庇护非战斗人员（流民）
  shelterCap: function (state) {
    // 开局预置的那座居民房（drawCamp 绘制，2D/3D 各一座）算 1 座，
    // 之后玩家自建的居民房按 countType 累加。
    return (this.countType(state, 'hut') + 1) * DL.CONFIG.SHELTER_CAP;
  },
  hasShelter: function (state) { return this.shelterCap(state) > 0; },

  // v9 环状城墙：把任意落点吸附到护罩内缘 12 等分的一个段位
  wallSegment: function (state, x, y) {
    var C = DL.CONFIG;
    var ang = Math.atan2(y - C.CORE_Y, x - C.CORE_X);
    var n = C.WALL_SEGMENTS;
    var seg = ((Math.round((ang + Math.PI) / (Math.PI * 2) * n) % n) + n) % n;
    var a = seg / n * Math.PI * 2 - Math.PI;
    return { seg: seg, angle: a, x: C.CORE_X + Math.cos(a) * C.WALL_RADIUS,
             y: C.CORE_Y + Math.sin(a) * C.WALL_RADIUS * 0.94 };
  },
  wallSegTaken: function (state, seg) {
    for (var i = 0; i < state.buildings.length; i++) {
      if (state.buildings[i].type === 'wall' && state.buildings[i].wallSeg === seg) return true;
    }
    return false;
  },

  // 在指定坐标建造（v8：slotIndex 仅作兼容；传入 x,y 时以玩家落点为准）
  build: function (state, type, slotIndex, x, y) {
    if (state.phase !== 'day') return false;
    var cfg = DL.CONFIG.BUILD[type];
    if (!cfg || !cfg.hp) return false;                 // repair 走 repairCore
    if (cfg.unlockTier && (state.campTier || 1) < cfg.unlockTier) {
      DL.Audio.deny();
      DL.UI.toast(state, cfg.name + ' 需要营地扩建到「' + DL.CAMP_TIERS[cfg.unlockTier].name + '」');
      return false;
    }
    if (!this.isBlueprintUnlocked(state, type)) {
      DL.Audio.deny();
      var bp = DL.CONFIG.BLUEPRINTS[cfg.blueprint];
      DL.UI.toast(state, cfg.name + ' 需先获得蓝图：' + (bp ? bp.desc : '击杀首领或天道赐福'));
      return false;
    }
    // 自由坐标：给了 x,y 就用落点；否则退回槽位坐标（兼容旧调用/测试）
    var pos, free = (typeof x === 'number' && typeof y === 'number'), wseg = null;
    if (free) {
      if (type === 'wall') {
        // 城墙走环状段位吸附：点环上任意处 → 落到最近的空段
        wseg = this.wallSegment(state, x, y);
        if (this.wallSegTaken(state, wseg.seg)) {
          // 该段已建，向后找最近的空段
          var found = -1, n = DL.CONFIG.WALL_SEGMENTS;
          for (var k = 1; k < n; k++) {
            var a1 = (wseg.seg + k) % n, a2 = (wseg.seg - k + n) % n;
            if (!this.wallSegTaken(state, a1)) { found = a1; break; }
            if (!this.wallSegTaken(state, a2)) { found = a2; break; }
          }
          if (found < 0) { DL.Audio.deny(); DL.UI.toast(state, '环状城墙已合拢'); return false; }
          wseg = this.wallSegment(state,
            DL.CONFIG.CORE_X + Math.cos(found / n * Math.PI * 2 - Math.PI) * 300,
            DL.CONFIG.CORE_Y + Math.sin(found / n * Math.PI * 2 - Math.PI) * 300);
        }
        pos = { x: wseg.x, y: wseg.y, angle: wseg.angle };
      } else {
        if (!this.canPlaceAt(state, x, y)) {
          DL.Audio.deny();
          DL.UI.toast(state, '这里放不下：要在营地火光范围内，且别挨着其他建筑');
          return false;
        }
        pos = { x: x, y: y, angle: Math.atan2(y - DL.CONFIG.CORE_Y, x - DL.CONFIG.CORE_X) };
      }
    } else {
      if (this.buildingAtSlot(state, slotIndex)) return false;
      pos = this.slotPos(slotIndex, state);
    }
    var c = this.cost(state, type);
    if (!this.canAfford(state, c)) {
      DL.Audio.deny();
      DL.UI.toast(state, '材料不足：' + cfg.name + ' 需要 ' + c.wood + ' 木 / ' + c.stone + ' 石' + (c.scrap ? ' / ' + c.scrap + ' 诡石' : ''));
      return false;
    }
    this.pay(state, c);
    // slot：自由建造时分配一个空闲槽号（用于 3D 动画相位/兼容字段），位置仍用落点
    var useSlot = free ? this._nextFreeSlot(state) : slotIndex;
    var nb = { type: type, slot: useSlot, x: pos.x, y: pos.y, level: 1,
      hp: cfg.hp, maxHp: cfg.hp, cd: 0, flash: 0, angle: pos.angle + Math.PI, targetMode: 'near' };
    if (wseg) nb.wallSeg = wseg.seg;
    // v11.1 建造队列：普通建筑进入施工（城墙段/诡火系诡石瞬间建成，豁免）
    var bt = (DL.CONFIG.BUILD_TIME || {})[type] || 0;
    if (bt > 0 && type !== 'wall') {
      nb.constructing = true; nb.buildTotal = bt; nb.buildLeft = bt;
    }
    state.buildings.push(nb);
    if (type === 'wall') {
      this.syncShieldMax(state, true);
      var walls = this.countType(state, 'wall');
      if (walls >= DL.CONFIG.WALL_SEGMENTS) DL.UI.toast(state, '环状城墙合拢了 · 71 号站有了完整的墙');
      else DL.UI.toast(state, '已立起：石砌城墙（' + walls + '/' + DL.CONFIG.WALL_SEGMENTS + ' 段）');
    }
    DL.Audio.build();
    DL.Map.addSparks(state, pos.x, pos.y, '#ffcf7a', 8);
    if (nb.constructing) {
      var q = state.buildings.filter(function (x) { return x.constructing; }).length;
      DL.UI.toast(state, '施工中：' + cfg.name + ' · 约 ' + nb.buildTotal + ' 秒 · 点它 1诡石=-30秒');
    } else if (type !== 'wall') DL.UI.toast(state, '已立起：' + cfg.name);
    if (DL.Game && DL.Game._updateChapter) DL.Game._updateChapter();
    return true;
  },

  // 找一个未被占用的槽号（仅作兼容标识）
  _nextFreeSlot: function (state) {
    var n = DL.slotCount(state) + 16;
    for (var i = 0; i < n; i++) if (!this.buildingAtSlot(state, i)) return i;
    return state.buildings.length;
  },


  // ---- v10.4 诡火升级 + 环状城墙（原著：只耗诡石，见 config DL.FIRE/DL.WALL_RING）----
  fireLv: function (state) { return Math.max(1, Math.min(DL.FIRE.MAX_LV, state.fireLv || 1)); },
  wallLv: function (state) { return Math.max(0, Math.min(DL.WALL_RING.MAX_LV, state.wallLv || 0)); },
  fireDirCount: function (state, id) {
    return (state.fireDirs || []).filter(function (d) { return d === id; }).length;
  },
  // 升下一级诡火所需 {scrap, treasure}；满级返回 null
  fireUpgradeCost: function (state) {
    var lv = this.fireLv(state);
    if (lv >= DL.FIRE.MAX_LV) return null;
    return { scrap: DL.FIRE.COST[lv + 1], treasure: (lv + 1 >= DL.FIRE.TREASURE_LV) ? 1 : 0, toLv: lv + 1 };
  },
  upgradeFire: function (state) {
    if (state.phase !== 'day') { DL.UI.toast(state, '夜里不能升级诡火 · 天亮再说'); return false; }
    if (state.fireChoicePending && state.fireChoicePending.length) {
      DL.UI.toast(state, '先选一个升级方向，再继续升诡火'); return false;
    }
    var c = this.fireUpgradeCost(state);
    if (!c) { DL.UI.toast(state, '诡火已满级'); return false; }
    if (state.scrap < c.scrap) {
      DL.Audio.deny();
      DL.UI.toast(state, '诡石不足：诡火升 ' + c.toLv + ' 级需 ' + c.scrap + ' 诡石（还差 ' + (c.scrap - state.scrap) + '）');
      return false;
    }
    if (c.treasure && !(state.treasure > 0)) {
      DL.Audio.deny();
      DL.UI.toast(state, '升 7 级还需天材地宝任意一（诡草/七星草）· 祭塔献祭有机会产出');
      return false;
    }
    state.scrap -= c.scrap;
    if (c.treasure) state.treasure -= 1;
    state.fireLv = c.toLv;
    state.coreMax += DL.FIRE.CORE_HP_PER_LV;
    state.coreHp = Math.min(state.coreMax, state.coreHp + DL.FIRE.CORE_HP_PER_LV);
    this.syncShieldMax(state, true);
    // 三选一升级方向（原著第160章）：按等级轮转取 3 个
    var dirs = DL.FIRE.DIRS, opts = [];
    for (var i = 0; i < 3; i++) opts.push(dirs[(c.toLv * 2 + i) % dirs.length].id);
    state.fireChoicePending = opts;
    DL.Audio.build(); DL.Audio.dawn();
    DL.Map.addSparks(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 30, '#ffb45e', 30);
    DL.UI.toast(state, '诡火升至 ' + c.toLv + ' 级 · 安全区直径 ' + DL.FIRE.DIAMETER[c.toLv] + 'm · 选一个升级方向');
    if (DL.Game && DL.Game._updateChapter) DL.Game._updateChapter();
    return true;
  },
  chooseFireDir: function (state, id) {
    if (!state.fireChoicePending || state.fireChoicePending.indexOf(id) < 0) return false;
    state.fireDirs = state.fireDirs || [];
    state.fireDirs.push(id);
    state.fireChoicePending = null;
    if (id === 'shield') this.syncShieldMax(state, true);
    if (id === 'core') { state.coreMax += 30; state.coreHp = state.coreMax; }
    if (id === 'towerDmg') state.towerDmgBonus = (state.towerDmgBonus || 0) + 0.10;
    var def = DL.FIRE.DIRS.filter(function (d) { return d.id === id; })[0];
    DL.Audio.build();
    DL.UI.toast(state, '升级方向：' + (def ? def.name + ' · ' + def.desc : id));
    return true;
  },
  // 环墙建造/升级到下一级所需诡石（每米价 × 32m）；满级 null
  wallNextCost: function (state) {
    var lv = this.wallLv(state);
    if (lv >= DL.WALL_RING.MAX_LV) return null;
    return { scrap: DL.WALL_RING.PER_METER[lv + 1] * DL.WALL_RING.METERS, toLv: lv + 1,
             perMeter: DL.WALL_RING.PER_METER[lv + 1] };
  },
  buildOrUpgradeWall: function (state) {
    if (state.phase !== 'day') { DL.UI.toast(state, '夜里不能筑墙 · 天亮再说'); return false; }
    var c = this.wallNextCost(state);
    if (!c) { DL.UI.toast(state, '环状城墙已满级'); return false; }
    if (state.scrap < c.scrap) {
      DL.Audio.deny();
      DL.UI.toast(state, '诡石不足：' + (c.toLv === 1 ? '建造环状城墙' : '城墙升 ' + c.toLv + ' 级') +
        '需 ' + c.scrap + ' 诡石（' + c.perMeter + '/米 × ' + DL.WALL_RING.METERS + '米，还差 ' + (c.scrap - state.scrap) + '）');
      return false;
    }
    state.scrap -= c.scrap;
    state.wallLv = c.toLv;
    state.wallMaxHp = DL.WALL_RING.HP[c.toLv];
    state.wallHp = state.wallMaxHp;   // 诡石打造即完好（原著：消耗诡石直接成型）
    this.syncShieldMax(state, true);
    DL.Audio.build();
    DL.Map.addSparks(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - DL.CONFIG.WALL_RADIUS, '#ffd58a', 24);
    DL.UI.toast(state, c.toLv === 1
      ? '环状城墙建成 · 高五米宽三米，墙顶跑道预留箭塔卡槽'
      : '环状城墙升至 ' + c.toLv + ' 级');
    if (DL.Game && DL.Game._updateChapter) DL.Game._updateChapter();
    return true;
  },
  wallAlive: function (state) { return this.wallLv(state) > 0 && (state.wallHp || 0) > 0; },

  // 添薪续火：白天可用，耗木/石/诡石，同时回诡火 + 修复庇护罩
  repairCore: function (state) {
    if (state.phase !== 'day') return false;
    var cfg = DL.CONFIG.BUILD.repair;
    var shieldMax = state.shieldMax || DL.CONFIG.SHIELD_MAX_HP;
    if (state.coreHp >= state.coreMax && (state.shieldHp || 0) >= shieldMax) {
      DL.Audio.deny();
      DL.UI.toast(state, '诡火正旺、护罩完好，无需添薪');
      return false;
    }
    var c = this.cost(state, 'repair');
    if (!this.canAfford(state, c)) {
      DL.Audio.deny();
      DL.UI.toast(state, '材料不足：添薪续火需要 ' + c.wood + ' 木 / ' + c.stone + ' 石 / ' + c.scrap + ' 诡石');
      return false;
    }
    this.pay(state, c);
    if (this.wallLv(state) > 0 && (state.wallHp || 0) < (state.wallMaxHp || 0)) {
      state.wallHp = Math.min(state.wallMaxHp, (state.wallHp || 0) + 220);
    }
    var wasBroken = (state.shieldHp || 0) <= 0;
    state.coreHp = Math.min(state.coreMax, state.coreHp + cfg.heal);
    state.shieldMax = shieldMax;
    state.shieldHp = Math.min(shieldMax, (state.shieldHp || 0) + cfg.shieldHeal);
    DL.Audio.build();
    DL.Audio.shieldRepair();
    DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 46, '+' + cfg.heal + ' 诡火', '#ffb45e');
    DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 64,
      (wasBroken ? '护罩重撑 +' : '护罩 +') + cfg.shieldHeal, '#ff8a7a');
    DL.UI.toast(state, '添薪完成，诡火 +' + cfg.heal + ' · 护罩 +' + cfg.shieldHeal);
    return true;
  },

  // 营地扩建：孤站→营地→村落→城镇→巨城（槽位/罩半径/诡火上限/新建筑）
  expandCamp: function (state) {
    if (state.phase !== 'day') return false;
    var tier = state.campTier || 1;
    if (tier >= 5) { DL.UI.toast(state, '已是巨城，荒原再无更大的人间'); return false; }
    var next = DL.CAMP_TIERS[tier + 1], c = next.cost;
    if (!this.canAfford(state, c)) {
      DL.Audio.deny();
      DL.UI.toast(state, '扩建到「' + next.name + '」需要 木' + c.wood + ' 石' + c.stone + ' 诡石' + c.scrap);
      return false;
    }
    this.pay(state, c);
    state.campTier = tier + 1;
    state.coreMax += next.coreBonus - DL.CAMP_TIERS[tier].coreBonus;
    state.coreHp = Math.min(state.coreMax, state.coreHp + 20);
    // v8 自由选址：保留玩家摆好的建筑位置，不再按槽位重排（旧档无 freePos 标记时仍重排）
    if (!state.freeBuild) {
      for (var i = 0; i < state.buildings.length; i++) {
        var b = state.buildings[i], pos = this.slotPos(b.slot, state);
        b.x = pos.x; b.y = pos.y; b.angle = pos.angle + Math.PI;
      }
    } else {
      for (var i = 0; i < state.buildings.length; i++) {
        var b = state.buildings[i];
        b.angle = Math.atan2(b.y - DL.CONFIG.CORE_Y, b.x - DL.CONFIG.CORE_X) + Math.PI;
      }
    }
    DL.Audio.build(); DL.Audio.dawn();
    DL.Map.addSparks(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 30, '#ffd58a', 26);
    DL.UI.toast(state, '营地扩建为「' + next.name + '」：槽位 ' + next.slots + ' · 庇护罩扩大');
    if (DL.Game && DL.Game._updateChapter) DL.Game._updateChapter();
    return true;
  },

  // 城墙加成：庇护罩上限 = 基础 + Σ城墙 35×等级；新建/升级时新增部分直接补满
  syncShieldMax: function (state, healDelta) {
    var bonus = 0;
    for (var i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      if (b.type === 'wall') bonus += DL.Upgrade.stat(b).shieldBonus;
    }
    if (this.wallLv(state) > 0) bonus += DL.WALL_RING.SHIELD_BONUS[this.wallLv(state)];
    bonus += this.fireDirCount(state, 'shield') * 60;
    if ((state.blueprintsOwned || []).indexOf('bp_wall') >= 0) bonus += 40; // v13 蓝图·荆棘桩
    var oldMax = state.shieldMax || DL.CONFIG.SHIELD_MAX_HP;
    var newMax = DL.CONFIG.SHIELD_MAX_HP + bonus;
    state.shieldMax = newMax;
    if (healDelta && newMax > oldMax) state.shieldHp = (state.shieldHp || 0) + (newMax - oldMax);
    state.shieldHp = Math.max(0, Math.min(newMax, state.shieldHp || 0));
    return newMax;
  },

  maxHpFor: function (type, level) {
    // 与 upgrade.js 同一公式，读档血量上限不跳变
    return DL.Upgrade.stat({ type: type, level: level || 1 }).hp;
  },

  upgradeCost: function (state, b) {
    // 面板显示与实际扣费共用 upgrade.js 造价（含建造折扣）
    if (!b || b === 'core') return null;
    return DL.Upgrade.costFor(state, b);
  },

  upgrade: function (state, b) {
    if (!b || state.phase !== 'day' || (b.level || 1) >= 3) return false;
    var c = this.upgradeCost(state, b);
    if (!this.canAfford(state, c)) {
      DL.Audio.deny();
      DL.UI.toast(state, '升级材料不足：需要 木' + c.wood + ' 石' + c.stone + ' 诡石' + c.scrap);
      return false;
    }
    if (!DL.Upgrade.doUpgrade(state, b)) return false;
    if (b.type === 'wall') this.syncShieldMax(state, true);
    DL.Audio.build();
    DL.Map.addSparks(state, b.x, b.y, '#ffcf7a', 12);
    DL.UI.toast(state, DL.CONFIG.BUILD[b.type].name + ' 升至 Lv.' + b.level);
    return true;
  },

  // 建筑信息面板数据（攻击/射程/血量/等级/作用）
  buildingInfo: function (state, b) {
    var cfg = DL.CONFIG.BUILD[b.type], lv = b.level || 1;
    var rows = [['血量', Math.ceil(b.hp) + ' / ' + b.maxHp]];
    if (b.type === 'tower') {
      var ts = this.towerStats(state, b);
      rows.push(['攻击', Math.round(ts.dmg * 10) / 10]);
      rows.push(['射程', Math.round(ts.range)]);
      rows.push(['攻速', (Math.round(10 / ts.cd) / 10) + ' 次/秒']);
      rows.push(['索敌', { near: '最近', elite: '精英优先', low: '残血收割' }[b.targetMode || 'near']]);
      rows.push(['作用', '罩内迎敌，自动射击']);
    } else if (b.type === 'wall') {
      rows.push(['护罩上限', '+' + DL.Upgrade.stat(b).shieldBonus]);
      rows.push(['作用', '撑起庇护罩；罩破后诡物优先啃城墙']);
    } else if (b.type === 'xiulian') {
      rows.push(['修行者', (state.cultivators || []).length + ' / ' + (DL.V30 ? DL.V30.cultivatorCap(state) : 0)]);
      rows.push(['作用', '黎明招募修行者（耗粮6）· 打坐突破境界']);
    } else if (b.type === 'forge') {
      var wpn = DL.V30 ? DL.V30.WEAPONS[state.weaponLv || 0] : null;
      rows.push(['领主武器', wpn ? wpn.name + '（攻击+' + wpn.dmg + '）' : '残火短刃']);
      rows.push(['作用', '点下方「铸造武器」以高级材料升级']);
    } else if (b.type === 'cannon' || b.type === 'frost' || b.type === 'tiandao') {
      var ts2 = this.towerStats(state, b);
      rows.push(['攻击', Math.round(ts2.dmg * 10) / 10]);
      rows.push(['射程', Math.round(ts2.range)]);
      rows.push(['索敌', { near: '最近', elite: '精英优先', low: '残血收割' }[b.targetMode || 'near']]);
      rows.push(['作用', b.type === 'tiandao' ? '天雷炮弹大范围溅射 · 雨季镇潮' : b.type === 'cannon' ? '炮弹溅射，成群诡物克星' : '寒霜减速诡物 45%']);
    } else if (b.type === 'medic') {
      rows.push(['作用', '夜里缓慢修复庇护罩，黎明回诡火']);
      rows.push(['回罩', (2.2 * lv) + ' /秒']);
    } else if (b.type === 'warehouse') {
      rows.push(['作用', '采集提速 8%，黎明清点物资入账']);
    } else if (b.type === 'gen') {
      rows.push(['全塔射速', '+' + Math.round(DL.CONFIG.GEN_RATE * lv * 100) + '%']);
      rows.push(['全塔伤害', '+' + Math.round(DL.CONFIG.GEN_DMG * lv * 100) + '%']);
      rows.push(['作用', '诡火供能，照亮并强化全部箭塔']);
    }
    return { name: cfg.name, level: lv, rows: rows };
  },

  // 庇护罩当前半径（大罩更大，诡物攻罩判定与绘制共用）
  shieldRadius: function (state) {
    return (DL.CONFIG.SHIELD_RADIUS + DL.CAMP_TIERS[Math.max(1, Math.min(5, state.campTier || 1))].shieldR
      + (this.fireLv(state) - 1) * DL.FIRE.SHIELD_R_PER_LV) * (this.shieldTier(state) === 2 ? 1.1 : 1);
  },
  shieldAlive: function (state) {
    return (state.shieldHp || 0) > 0;
  },

  // 箭塔当前有效属性（诡火灯塔加成 + 灰烬被动 + 燃命全局加成）
  towerStats: function (state, building) {
    var C = DL.CONFIG;
    var genLv = 0, watchLv = 0;
    for (var i = 0; i < state.buildings.length; i++) {
      if (state.buildings[i].constructing) continue;
      if (state.buildings[i].type === 'gen') genLv += state.buildings[i].level || 1;
      if (state.buildings[i].type === 'watch') watchLv += state.buildings[i].level || 1;
    }
    var buffs = DL.Heroes.buffs(state);
    var cfg = C.BUILD.tower;
    var lv = building ? (building.level || 1) : 1;
    var wm = DL.weatherMods(state);
    // 等级缩放只走 upgrade.js stat() 一次（旧 0.45/级等倍率已移除，防双重缩放）
    var baseCfg = building && DL.CONFIG.BUILD[building.type] ? DL.Upgrade.stat(building) : cfg;
    return {
      dmg: baseCfg.dmg
        * (1 + buffs.towerDmg + genLv * C.GEN_DMG + (state.towerDmgBonus || 0)),
      cd: baseCfg.cd / (1 + genLv * C.GEN_RATE) / (1 + 0.12 * (lv - 1)) * wm.towerCd,
      range: baseCfg.range * wm.towerRange * (1 + watchLv * C.WATCH_RANGE),
      splash: baseCfg.splash || 0,
      slow: baseCfg.slow || 0, slowDur: baseCfg.slowDur || 0
    };
  },

  accelCost: function (b) {
    if (!b || !b.constructing) return 0;
    return Math.max(1, Math.ceil((b.buildLeft || 0) / (DL.CONFIG.ACCEL_SEC_PER_SCRAP || 4)));
  },
  // 诡石加速：瞬间完工
  accelerate: function (state, b) {
    if (!b || !b.constructing) return false;
    var cost = this.accelCost(b), cfg = DL.CONFIG.BUILD[b.type];
    if (state.scrap < cost) {
      DL.Audio.deny();
      DL.UI.toast(state, '诡石不足：加速 ' + cfg.name + ' 需 ' + cost + ' 枚（还差 ' + (cost - state.scrap) + '）');
      return false;
    }
    state.scrap -= cost;
    this._finishBuild(state, b, true);
    return true;
  },
  _finishBuild: function (state, b, byScrap) {
    b.constructing = false; b.buildLeft = 0;
    var cfg = DL.CONFIG.BUILD[b.type];
    DL.Audio.build();
    DL.Map.addSparks(state, b.x, b.y, byScrap ? '#ff8a6e' : '#ffcf7a', 12);
    DL.Map.addFloat(state, b.x, b.y - 40, cfg.name + ' 建成', '#e4d2ac');
    DL.UI.toast(state, '已立起：' + cfg.name + (byScrap ? '（诡石加速）' : ''));
    if (DL.Game && DL.Game._updateChapter) DL.Game._updateChapter();
  },
  // 施工脚手架 + 进度条（队列中显示「排队」）
  drawConstruction: function (ctx, state) {
    var first = null;
    for (var i = 0; i < state.buildings.length; i++) {
      if (state.buildings[i].constructing) { first = state.buildings[i]; break; }
    }
    for (var j = 0; j < state.buildings.length; j++) {
      var b = state.buildings[j];
      if (!b.constructing) continue;
      ctx.save(); DL.Iso.anchor(ctx, b.x, b.y);
      ctx.strokeStyle = 'rgba(194,164,114,0.85)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x - 20, b.y + 12); ctx.lineTo(b.x - 20, b.y - 26);
      ctx.moveTo(b.x + 20, b.y + 12); ctx.lineTo(b.x + 20, b.y - 26);
      ctx.moveTo(b.x - 24, b.y - 26); ctx.lineTo(b.x + 24, b.y - 26);
      ctx.moveTo(b.x - 20, b.y - 6); ctx.lineTo(b.x + 20, b.y - 6);
      ctx.stroke();
      var pct = b.buildTotal ? 1 - (b.buildLeft || 0) / b.buildTotal : 0;
      ctx.fillStyle = 'rgba(11,17,20,0.8)';
      ctx.fillRect(b.x - 22, b.y - 38, 44, 6);
      ctx.fillStyle = '#c2a472';
      ctx.fillRect(b.x - 21, b.y - 37, 42 * Math.max(0, Math.min(1, pct)), 4);
      ctx.fillStyle = '#e7eef2'; ctx.font = '600 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('施工 ' + Math.ceil(b.buildLeft) + 's', b.x, b.y - 44);
      ctx.restore();
    }
  },

  // 每帧：塔的攻击冷却与开火（只在夜晚）
  update: function (state, dt) {
    // v11.1 建造队列：单队列依次施工，只在白天推进
    if (state.phase === 'day') {
      // 并行施工：居民分队同时开工，队列只是先后下单顺序
      for (var qi = 0; qi < state.buildings.length; qi++) {
        var qb = state.buildings[qi];
        if (!qb.constructing) continue;
        qb.buildLeft -= dt;
        if (qb.buildLeft <= 0) this._finishBuild(state, qb, false);
      }
    }
    var i;
    for (i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      if (b.flash > 0) b.flash -= dt;
    }
    // 护罩受击涟漪衰减
    if (state.shieldFx) {
      for (i = state.shieldFx.length - 1; i >= 0; i--) {
        state.shieldFx[i].life -= dt;
        if (state.shieldFx[i].life <= 0) state.shieldFx.splice(i, 1);
      }
    }
    if (state.shieldFlash > 0) state.shieldFlash = Math.max(0, state.shieldFlash - dt);
    // 药棚：夜里缓慢回罩
    if (state.phase === 'night' && (state.shieldHp || 0) > 0) {
      var medicLv = 0;
      for (i = 0; i < state.buildings.length; i++) {
        if (state.buildings[i].type === 'medic' && !state.buildings[i].constructing) medicLv += state.buildings[i].level || 1;
      }
      if (medicLv) {
        state.shieldHp = Math.min(state.shieldMax || DL.CONFIG.SHIELD_MAX_HP,
          state.shieldHp + 2.2 * medicLv * dt);
      }
    }
    if (state.phase !== 'night') return;
    for (i = 0; i < state.buildings.length; i++) {
      var tw = state.buildings[i];
      // v9 前期设定工事：箭塔/玄武炮(蓝图)/寒霜塔(旧档)，以及捕兽夹、地刺
      if (tw.constructing) continue;
      if (tw.type !== 'tower' && tw.type !== 'cannon' && tw.type !== 'tiandao' && tw.type !== 'frost' &&
          tw.type !== 'trap' && tw.type !== 'spike') continue;
      tw.cd -= dt;
      if (tw.cd > 0) continue;
      var ts = this.towerStats(state, tw);
      var target = null, bestScore = -1e9;
      for (var j = 0; j < state.enemies.length; j++) {
        var e = state.enemies[j];
        var d = Math.hypot(e.x - tw.x, e.y - tw.y) - e.r;
        if (d > ts.range) continue;
        var score;
        if (tw.targetMode === 'elite') score = (e.elite ? 10000 : 0) + e.maxHp - d;
        else if (tw.targetMode === 'low') score = -e.hp * 10 - d * 0.1;
        else score = -d;
        if (score > bestScore) { bestScore = score; target = e; }
      }
      if (!target) continue;
      tw.cd = ts.cd;
      tw.flash = 0.12;
      tw.angle = Math.atan2(target.y - tw.y, target.x - tw.x);
      if (tw.type === 'cannon' || tw.type === 'tiandao') {
        var isTD = tw.type === 'tiandao';
        tw.atkAnimT = 0.3; DL.Combat.addTracer(state, tw.x, tw.y - (isTD ? 46 : 34), target.x, target.y - 6, isTD ? '#bfe6ff' : '#ffb45e', isTD ? 'magic' : 'gun');
        DL.Map.addSparks(state, target.x, target.y, isTD ? '#bfe6ff' : '#ffb45e', isTD ? 34 : 14);
        if (isTD) DL.Map.addFloat(state, target.x, target.y - 54, '天道炮！', '#bfe6ff');
        state.shake = Math.max(state.shake || 0, isTD ? 0.42 : 0.18);
        var victims = state.enemies.slice();
        for (var vi = 0; vi < victims.length; vi++) {
          var ve = victims[vi];
          var vd = Math.hypot(ve.x - target.x, ve.y - target.y);
          if (vd <= ts.splash + ve.r) {
            DL.Combat.damageEnemy(state, ve, ts.dmg * (vd < 20 ? 1 : 0.62));
          }
        }
        DL.Audio.shoot();
      } else if (tw.type === 'frost') {
        target.slowT = Math.max(target.slowT || 0, ts.slowDur);
        target.slowMul = 1 - ts.slow;
        DL.Combat.damageEnemy(state, target, ts.dmg);
        tw.atkAnimT = 0.3; DL.Combat.addTracer(state, tw.x, tw.y - 34, target.x, target.y - 6, '#a8dcff', 'frost');
        DL.Map.addSparks(state, target.x, target.y, '#a8dcff', 6);
      } else if (tw.type === 'trap' || tw.type === 'spike') {
        // 捕兽夹 / 地刺：贴地机关，不发射弹道，命中时崩起碎屑
        DL.Combat.damageEnemy(state, target, ts.dmg);
        DL.Map.addSparks(state, target.x, target.y, tw.type === 'trap' ? '#d8c088' : '#9fb0c6', 5);
      } else {
        DL.Combat.damageEnemy(state, target, ts.dmg);
        tw.atkAnimT = 0.28; DL.Combat.addTracer(state, tw.x, tw.y - 38, target.x, target.y - 6, '#ffd58a', 'arrow');
        DL.Audio.shoot();
      }
    }
  },

  // v9 前期新建筑的程序绘制（设定集里的生存基础/防御工事，风格与厚涂材质一致）
  _drawSimpleBuilding: function (ctx, b, lv, nb, t) {
    var C = DL.CONFIG, x = b.x, y = b.y;
    ctx.save();
    ctx.translate(x, y); // 调用方已 Iso.anchor 直立，此处不再 upright（v24 修双重变换倾斜）
    // v24.1 同款接触影（与主建筑一致，不再蓝灰基座椭圆）
    DL.Paper.contact(ctx, 0, 12, 21, 0.42);
    var T = b.type;
    if (T === 'hut') {
      // 袖珍小屋 / 木屋：木板墙 + 茅草双坡顶 + 夜里亮灯的窗
      ctx.fillStyle = '#7a5a38'; ctx.fillRect(-15, -12, 30, 19); DL.Paper.ink(ctx, 3); ctx.strokeRect(-15, -12, 30, 19); DL.Paper.hatch(ctx, 3, -9, 10, 14, 5, 'rgba(23,17,11,0.4)', 1.8);
      ctx.strokeStyle = 'rgba(32,20,10,0.6)'; ctx.lineWidth = 0.9;
      for (var pi = 0; pi < 5; pi++) { ctx.beginPath(); ctx.moveTo(-15 + pi * 6, -12); ctx.lineTo(-15 + pi * 6, 7); ctx.stroke(); }
      ctx.fillStyle = '#8a6c40'; // v24.1 平面色
      ctx.beginPath(); ctx.moveTo(-20, -12); ctx.lineTo(0, -24); ctx.lineTo(20, -12); ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3.2); ctx.stroke(); DL.Paper.hatch(ctx, -14, -16, 28, 4, 10, 'rgba(52,38,18,0.6)', 2);
      ctx.strokeStyle = 'rgba(48,34,16,0.6)';
      ctx.beginPath(); ctx.moveTo(-20, -12); ctx.lineTo(20, -12); ctx.stroke();
      ctx.fillStyle = '#3a2818'; ctx.fillRect(-4, -3, 8, 10);
      // 窗：夜里透出暖光（流民躲进屋）
      var lit = nb > 0.35;
      ctx.fillStyle = lit ? '#ffcf7a' : '#ffe0a0'; ctx.fillRect(7, -8, 7, 6); // 暖窗
      if (lit) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,190,110,' + (0.10 + nb * 0.16) + ')';
        ctx.beginPath(); ctx.arc(10.5, -5, 13, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = '#2f2214'; ctx.lineWidth = 1; ctx.strokeRect(7, -8, 7, 6);
    } else if (T === 'farm') {
      // v24.1 农田：降饱和土垄+描边排线+错落菇苗（去亮绿棋盘）
      ctx.fillStyle = '#4e4028'; ctx.fillRect(-18, -13, 36, 22);
      DL.Paper.ink(ctx, 2.8); ctx.strokeRect(-18, -13, 36, 22);
      for (var r = 0; r < 4; r++) {
        ctx.fillStyle = r % 2 ? '#584a30' : '#63543a';
        ctx.fillRect(-16.5, -11.5 + r * 5.4, 33, 3.8);
        DL.Paper.hatch(ctx, -15, -11 + r * 5.4, 30, 3, 9, 'rgba(23,17,11,0.35)', 1.4);
        for (var q = 0; q < 5; q++) {
          var mx = -13.5 + q * 6.8 + (r % 2) * 2.4 + Math.sin(x * 0.11 + r * 3.7 + q * 2.1) * 1.1;
          var my = -10 + r * 5.4 + Math.cos(x * 0.07 + q * 1.9 + r) * 0.7;
          ctx.fillStyle = (q + r) % 3 ? '#5f7350' : '#6b7f57'; // 降饱和灰绿
          ctx.beginPath(); ctx.ellipse(mx, my, 2.1, 3.1, 0.25, 0, Math.PI * 2); ctx.fill();
          DL.Paper.ink(ctx, 1.6); ctx.stroke();
          ctx.strokeStyle = 'rgba(23,17,11,0.5)'; ctx.lineWidth = 1.1;
          ctx.beginPath(); ctx.moveTo(mx - 1.2, my + 1.6); ctx.lineTo(mx + 0.8, my - 1.8); ctx.stroke();
        }
      }
    } else if (T === 'trap') {
      // 捕兽夹：铁齿环 + 踏板
      ctx.strokeStyle = '#8a9099'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.ellipse(0, 2, 13, 7, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#5a4a34';
      ctx.beginPath(); ctx.ellipse(0, 2, 6.5, 3.6, 0, 0, Math.PI * 2); ctx.fill();
      for (var ti = 0; ti < 10; ti++) {
        var a = ti / 10 * Math.PI * 2;
        ctx.strokeStyle = '#b8bec6'; ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 12, 2 + Math.sin(a) * 6);
        ctx.lineTo(Math.cos(a) * 8, 2 + Math.sin(a) * 3.6);
        ctx.stroke();
      }
    } else if (T === 'spike') {
      // 地刺：三排朝外的尖木/铁刺
      for (var sk = 0; sk < 7; sk++) {
        var sx = -15 + sk * 5, sh = 12 + (sk % 3) * 4;
        ctx.fillStyle = sk % 2 ? '#7c848e' : '#5d646d';
        ctx.beginPath(); ctx.moveTo(sx - 2.2, 6); ctx.lineTo(sx, 6 - sh); ctx.lineTo(sx + 2.2, 6); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(220,230,240,0.45)'; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(sx, 6 - sh); ctx.lineTo(sx + 1, 6 - sh * 0.4); ctx.stroke();
      }
    } else if (T === 'watch') {
      // 哨塔：四柱高台 + 顶棚 + 小旗
      ctx.strokeStyle = '#5b4028'; ctx.lineWidth = 2.4;
      [-9, 9].forEach(function (px) { ctx.beginPath(); ctx.moveTo(px, 6); ctx.lineTo(px, -18); ctx.stroke(); });
      ctx.fillStyle = '#6d5030'; ctx.fillRect(-12, -20, 24, 3.4);
      ctx.fillStyle = '#86683e'; // v24.1 平面色
      ctx.beginPath(); ctx.moveTo(-14, -22); ctx.lineTo(0, -32); ctx.lineTo(14, -22); ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3); ctx.stroke(); DL.Paper.hatch(ctx, -9, -25, 18, 3, 8, 'rgba(52,38,18,0.6)', 1.8);
      ctx.strokeStyle = '#3d2c1a'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-9, -6); ctx.lineTo(9, -6); ctx.stroke();
      ctx.fillStyle = '#c96a3b';
      ctx.beginPath(); ctx.moveTo(0, -32); ctx.lineTo(9 + Math.sin(t * 3) * 2, -29); ctx.lineTo(0, -26); ctx.closePath(); ctx.fill();
    } else if (T === 'altar') {
      // 祭塔：三层石台 + 火盆
      for (var al = 0; al < 3; al++) {
        ctx.fillStyle = al % 2 ? '#7d7060' : '#6e6050';
        ctx.beginPath(); ctx.ellipse(0, 6 - al * 5, 16 - al * 3.4, 5 - al * 0.7, 0, 0, Math.PI * 2); ctx.fill(); DL.Paper.ink(ctx, 2.6); ctx.stroke();
      }
      ctx.fillStyle = '#6b5a44';
      ctx.beginPath(); ctx.ellipse(0, -10, 8, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      DL.Paper.flame(ctx, 0, -9, 5.5, 15, t, x * 0.01); // v24 手绘火
    }
    // 等级徽记
    if (lv > 1) {
      ctx.fillStyle = '#ffd782';
      for (var gi2 = 0; gi2 < lv - 1; gi2++) {
        ctx.beginPath(); ctx.arc(-5 + gi2 * 10, 11, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  },

  // 光晕工具（加色混合，先设 lighter 再调用）
  _glow: function (ctx, x, y, r, rgb, alpha) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')');
    g.addColorStop(0.5, 'rgba(' + rgb + ',' + alpha * 0.35 + ')');
    g.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  },

  // 庇护罩等级：小罩蓝白（石圈篝火期）→ 大罩红色（城池期），颜色即成长信号
  shieldTier: function (state) {
    return (state.buildings.length >= DL.CONFIG.SHIELD_RED_BUILDINGS || state.day >= 5) ? 2 : 1;
  },

  // 庇护罩光圈：光圈边缘即生死线。罩外夜色更深，罩缘符文流转、受击涟漪
  // v13 护罩重绘（Gemini规格）：分层菲涅尔椭圆 + 72段呼吸环 + 12符文环绕 + 受击涟漪外推
  // 原著红罩：白天 #C92A2A，夜晚 #FF3B30；不再有蓝白罩/同心回波/竖纹等不伦不类元素
  drawShield: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, nb = state.nightBlend || 0;
    this.drawRingWall(ctx, state);
    var R = this.shieldRadius(state);
    // 白天深红 -> 夜晚亮红，按 nightBlend 插值
    var cr = Math.round(201 + (255 - 201) * nb), cg = Math.round(42 + (59 - 42) * nb), cb = Math.round(42 + (48 - 42) * nb);
    var rgb = cr + ',' + cg + ',' + cb;
    var shieldMax = state.shieldMax || C.SHIELD_MAX_HP;
    var hpRatio = Math.max(0, Math.min(1, (state.shieldHp || 0) / shieldMax));
    var broken = hpRatio <= 0;
    var flicker = hpRatio < 0.3 && !broken ? (0.55 + 0.45 * Math.abs(Math.sin(t * 13))) : 1;
    var pulse = (0.85 + 0.15 * Math.sin(t * 2.2)) * (0.35 + 0.65 * hpRatio) * flicker
      + (state.shieldFlash > 0 ? state.shieldFlash * 1.6 : 0);
    if (nb > 0.03) { // 罩外压暗
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, C.WORLD_W, C.WORLD_H);
      ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(2,4,12,' + (nb * 0.34) + ')'; ctx.fill(); ctx.restore();
    }
    if (!broken) {
      // 分层菲涅尔边缘光：4 层椭圆由内向外渐亮，边缘最亮（光圈边缘即生死线）
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var layers = [[0.72, 0.012], [0.86, 0.03], [0.95, 0.065], [1.0, 0.12]];
      for (var li = 0; li < layers.length; li++) {
        var lr = R * layers[li][0];
        var lg = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, lr * 0.55, C.CORE_X, C.CORE_Y, lr);
        lg.addColorStop(0, 'rgba(' + rgb + ',0)');
        lg.addColorStop(1, 'rgba(' + rgb + ',' + (layers[li][1] * (0.6 + nb) * pulse) + ')');
        ctx.fillStyle = lg; ctx.beginPath();
        ctx.ellipse(C.CORE_X, C.CORE_Y, lr, lr * 0.94, 0, 0, Math.PI * 2); ctx.fill();
      }
      // 72 段呼吸环：每段亮度随相位呼吸，受击点附近段被涟漪外推
      ctx.lineCap = 'round';
      for (var si = 0; si < 72; si++) {
        var a0 = si / 72 * Math.PI * 2, a1 = (si + 0.72) / 72 * Math.PI * 2;
        var breath = 0.55 + 0.45 * Math.sin(t * 2.4 - si * 0.42);
        var push = 0;
        if (state.shieldFx) for (var fi = 0; fi < state.shieldFx.length; fi++) {
          var fx = state.shieldFx[fi], pp = 1 - Math.max(0, fx.life) / fx.max;
          var da = Math.atan2(Math.sin(a0 - fx.angle), Math.cos(a0 - fx.angle));
          push += Math.max(0, 1 - Math.abs(da) / (0.25 + pp * 0.7)) * (1 - pp) * 14; // 涟漪外推
        }
        ctx.strokeStyle = 'rgba(' + rgb + ',' + ((0.55 + nb * 0.45) * breath * pulse) + ')';
        ctx.lineWidth = 4.2; ctx.shadowColor = 'rgba(255,59,48,0.9)'; ctx.shadowBlur = 9;
        ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, R + push, (R + push) * 0.94, 0, a0, a1); ctx.stroke();
      }
      ctx.shadowBlur = 0;
      // 12 符文环绕：菱形刻符沿罩缘缓慢公转
      for (var ri = 0; ri < 12; ri++) {
        var ra = ri / 12 * Math.PI * 2 + t * 0.10;
        var rx = C.CORE_X + Math.cos(ra) * R, ry = C.CORE_Y + Math.sin(ra) * R * 0.94;
        var rs = 7.2 + Math.sin(t * 3 + ri * 1.7) * 0.9;
        ctx.save(); ctx.translate(rx, ry); ctx.rotate(ra + Math.PI / 2);
        ctx.strokeStyle = 'rgba(255,190,150,' + ((0.55 + nb * 0.4) * pulse) + ')'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(0, -rs); ctx.lineTo(rs * 0.62, 0); ctx.lineTo(0, rs); ctx.lineTo(-rs * 0.62, 0); ctx.closePath(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,220,190,' + (0.8 * pulse) + ')';
        ctx.beginPath(); ctx.arc(0, 0, 1.3, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      // 受击涟漪：撞击点扩散弧 + 亮核
      if (state.shieldFx) for (var fj = 0; fj < state.shieldFx.length; fj++) {
        var fx2 = state.shieldFx[fj], p2 = 1 - Math.max(0, fx2.life) / fx2.max;
        ctx.strokeStyle = 'rgba(255,205,180,' + ((1 - p2) * 0.9) + ')';
        ctx.lineWidth = 3.5 * (1 - p2) + 1;
        var spread = 0.12 + p2 * 0.55, rr2 = R + p2 * 16;
        ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, rr2, rr2 * 0.94, 0, fx2.angle - spread, fx2.angle + spread); ctx.stroke();
        ctx.fillStyle = 'rgba(255,240,210,' + ((1 - p2) * 0.9) + ')';
        ctx.beginPath(); ctx.arc(C.CORE_X + Math.cos(fx2.angle) * R, C.CORE_Y + Math.sin(fx2.angle) * R * 0.94, 4 + p2 * 10, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore(); ctx.lineCap = 'butt';
      // 裂纹（血量<70%）
      if (hpRatio < 0.7) {
        var crackN = hpRatio < 0.25 ? 14 : (hpRatio < 0.45 ? 9 : 5);
        ctx.save(); ctx.strokeStyle = 'rgba(255,225,210,' + (0.35 + (0.7 - hpRatio) * 0.8) + ')'; ctx.lineWidth = 1.4;
        for (var ci = 0; ci < crackN; ci++) {
          var ca = ci * 2.39996 + 0.7, len = 14 + ((ci * 37) % 22) + (0.7 - hpRatio) * 36;
          ctx.beginPath();
          ctx.moveTo(C.CORE_X + Math.cos(ca) * R, C.CORE_Y + Math.sin(ca) * R * 0.94);
          ctx.lineTo(C.CORE_X + Math.cos(ca - 0.04) * (R - len * 0.55), C.CORE_Y + Math.sin(ca - 0.04) * (R - len * 0.55) * 0.94);
          ctx.lineTo(C.CORE_X + Math.cos(ca + 0.05) * (R - len), C.CORE_Y + Math.sin(ca + 0.05) * (R - len) * 0.94);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    ctx.save(); DL.Iso.anchor(ctx, C.CORE_X - R*0.72, C.CORE_Y - R*0.72);
    var _showShieldLabel = broken || state.selBuilding === 'core' ||
      (DL.Map && DL.Map.hovered && DL.Map.hovered(state, C.CORE_X, C.CORE_Y, R));
    if (_showShieldLabel) { // v29.1 护罩标签默认隐藏，悬停/选中/已破才显
      var label = broken ? '庇护罩 已破' : '庇护罩 ' + Math.ceil(state.shieldHp) + '/' + shieldMax;
      ctx.font = '700 13px "PingFang SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center';
      var lw = ctx.measureText ? ctx.measureText(label).width + 18 : 110;
      ctx.fillStyle = 'rgba(17,26,31,0.88)'; ctx.fillRect(C.CORE_X - R*0.72 - lw / 2, C.CORE_Y - R*0.72 - 10, lw, 20);
      ctx.strokeStyle = 'rgba(255,72,58,0.8)'; ctx.lineWidth = 1.2; ctx.strokeRect(C.CORE_X - R*0.72 - lw / 2, C.CORE_Y - R*0.72 - 10, lw, 20);
      var ly = C.CORE_Y - R*0.72; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fillText(label, C.CORE_X - R*0.72 + 1, ly + 1);
      ctx.fillStyle = broken ? '#ff9a80' : (hpRatio < 0.3 ? '#ffb09e' : '#ffd9c9');
      ctx.fillText(label, C.CORE_X - R*0.72, ly);
    }
    ctx.restore();
    if (broken && nb > 0.05) {
      ctx.save(); ctx.strokeStyle = 'rgba(' + rgb + ',0.28)'; ctx.lineWidth = 2.4;
      ctx.setLineDash([26, 34]); ctx.lineDashOffset = t * 18;
      ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.restore();
    }
  },

  // v10.4 环状城墙绘制：以诡火为圆心的整环（12 段垛口），等级越高墙越厚越高
  drawRingWall: function (ctx, state) {
    var lv = this.wallLv(state);
    if (!lv) return;
    var C = DL.CONFIG, R = C.WALL_RADIUS;
    var ratio = Math.max(0, Math.min(1, (state.wallHp || 0) / (state.wallMaxHp || 1)));
    var thick = 7 + lv * 2.2;
    ctx.save();
    // 墙身（下半环先画，建筑/人物会盖住上半环的内侧——这里整环画在护罩层之下）
    ctx.strokeStyle = ratio <= 0 ? 'rgba(90,84,78,0.55)' : '#5d6672';
    ctx.lineWidth = thick;
    ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = ratio <= 0 ? 'rgba(120,112,104,0.5)' : '#79848f';
    ctx.lineWidth = thick * 0.55;
    ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
    // 垛口 + 墙顶火把（4 处石阶方位留缺口感）
    for (var i = 0; i < 48; i++) {
      var a = i / 48 * Math.PI * 2;
      if (i % 12 === 0) continue;   // 石阶缺口
      var x = C.CORE_X + Math.cos(a) * R, y = C.CORE_Y + Math.sin(a) * R * 0.94;
      ctx.fillStyle = ratio <= 0 ? 'rgba(100,94,88,0.6)' : '#454e59';
      ctx.fillRect(x - 3, y - 3 - lv, 6, 5 + lv);
      if (i % 6 === 3 && ratio > 0) {
        ctx.fillStyle = 'rgba(255,170,80,' + (0.75 + 0.25 * Math.sin((state.time || 0) * 9 + i)) + ')';
        ctx.beginPath(); ctx.arc(x, y - 8 - lv, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    // 诡血纹路（4级+）：墙面暗红流光
    if (lv >= 4 && ratio > 0) {
      ctx.strokeStyle = 'rgba(255,60,50,' + (0.25 + 0.15 * Math.sin((state.time || 0) * 3)) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    if (ratio < 1 && (state.nightBlend || 0) > 0.05 && (state.selBuilding === 'core' || (DL.Map && DL.Map.hovered && DL.Map.hovered(state, C.CORE_X, C.CORE_Y, R + 30)))) {
      ctx.font = '600 11px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = ratio <= 0 ? '#ff9a80' : '#e8dcc0';
      ctx.fillText(ratio <= 0 ? '环状城墙 已破' : '环状城墙 ' + Math.ceil(state.wallHp) + '/' + state.wallMaxHp,
        C.CORE_X, C.CORE_Y - R * 0.94 - 26);
    }
  },

  // 地面光池：诡火/诡火灯塔/提灯的暖光（夜里唯一暖光源）
  drawLights: function (ctx, state) {
    var C = DL.CONFIG, nb = state.nightBlend || 0, i, t = state.time || 0;
    var flick = 0.9 + 0.1 * Math.sin(t * 11) + 0.05 * Math.sin(t * 23 + 1.7);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this._glow(ctx, C.CORE_X, C.CORE_Y, 195 * flick, '255,150,70', (0.12 + nb * 0.34) * flick);
    this._glow(ctx, C.CORE_X, C.CORE_Y, 86 * flick, '255,205,130', (0.14 + nb * 0.3) * flick);
    for (i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      if (b.type === 'gen') {
        this._glow(ctx, b.x, b.y, 80, '255,140,70', 0.08 + nb * 0.18);   // v24 灯塔暖光
      }
    }
    this._glow(ctx, state.player.x, state.player.y, 84, '255,180,90', 0.04 + nb * 0.12);
    ctx.restore();
  },

  // v8 自由选址提示：选中建造时画出一圈"可建环带"与鼠标预览点，
  // 未选中时画淡淡的内外边界，让玩家知道能往哪儿放。
  drawSlots: function (ctx, state) {
    if (state.phase !== 'day') return;
    var C = DL.CONFIG, t = state.time;
    var maxD = C.BUILD_MAX_D + (DL.CAMP_TIERS[Math.max(1, Math.min(5, state.campTier || 1))].shieldR || 0);
    // v9 城墙：选「石砌城墙」时画出 12 段环状城墙的段位，逐段拼环
    if (state.buildSel === 'wall') {
      var n = C.WALL_SEGMENTS, R = C.WALL_RADIUS;
      var hi = state.buildCursor ? this.wallSegment(state, state.buildCursor.x, state.buildCursor.y).seg : -1;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,206,120,0.42)'; ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 7]); ctx.lineDashOffset = -t * 10;
      ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      for (var ws = 0; ws < n; ws++) {
        var wa = ws / n * Math.PI * 2 - Math.PI;
        var wx = C.CORE_X + Math.cos(wa) * R, wy = C.CORE_Y + Math.sin(wa) * R * 0.94;
        var taken = this.wallSegTaken(state, ws);
        ctx.fillStyle = taken ? 'rgba(150,160,172,0.32)'
          : (ws === hi ? 'rgba(126,231,135,0.35)' : 'rgba(255,206,120,0.16)');
        ctx.beginPath(); ctx.ellipse(wx, wy, 17, 8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = taken ? 'rgba(160,170,182,0.5)'
          : (ws === hi ? 'rgba(126,231,135,0.95)' : 'rgba(255,206,120,0.7)');
        ctx.lineWidth = ws === hi ? 2.2 : 1.2;
        ctx.beginPath(); ctx.ellipse(wx, wy, 17, 8, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (state.buildSel) {
      var pulse = 0.5 + 0.28 * Math.sin(t * 4);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,206,120,' + (0.30 + pulse * 0.35) + ')';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 8]); ctx.lineDashOffset = -t * 14;
      ctx.beginPath(); ctx.arc(C.CORE_X, C.CORE_Y, maxD, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,120,90,0.28)';
      ctx.lineWidth = 1.4; ctx.setLineDash([3, 6]);
      ctx.beginPath(); ctx.arc(C.CORE_X, C.CORE_Y, C.BUILD_MIN_D, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (state.buildCursor && this.canPlaceAt(state, state.buildCursor.x, state.buildCursor.y)) {
        var bc = state.buildCursor;
        ctx.fillStyle = 'rgba(126,231,135,0.14)';
        ctx.beginPath(); ctx.arc(bc.x, bc.y, 22, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(126,231,135,0.85)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(bc.x, bc.y, 22, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(220,215,200,0.12)';
      ctx.lineWidth = 1.3; ctx.setLineDash([4, 7]);
      ctx.beginPath(); ctx.arc(C.CORE_X, C.CORE_Y, maxD, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
  },

  // 建筑 + 诡火祭坛本体（原著前期：箭塔 / 石砌城墙 / 诡火灯塔 / 石圈篝火）
  draw: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, nb = state.nightBlend || 0, i;
    // ---- 火脉管线：祭坛 → 各诡火灯塔（诡石红光纹贴地）----
    for (i = 0; i < state.buildings.length; i++) {
      var gb = state.buildings[i];
      if (gb.type !== 'gen') continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,80,55,' + (0.25 + nb * 0.4 + 0.12 * Math.sin(t * 4)) + ')'; // v24 诡石红火脉
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 7]);
      ctx.lineDashOffset = -t * 26;
      ctx.beginPath();
      ctx.moveTo(C.CORE_X, C.CORE_Y);
      ctx.lineTo(gb.x, gb.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // v29.1 营地城墙连弧：相邻墙段间石基连线+转角墩，不再倾斜石板
    var _walls = state.buildings.filter(function (b) { return b.type === 'wall'; })
      .sort(function (a, b) { return Math.atan2(a.y - C.CORE_Y, a.x - C.CORE_X) - Math.atan2(b.y - C.CORE_Y, b.x - C.CORE_X); });
    if (_walls.length > 1) {
      ctx.save(); ctx.lineCap = 'round';
      for (var _wi = 0; _wi < _walls.length; _wi++) {
        var _wa = _walls[_wi], _wb = _walls[(_wi + 1) % _walls.length];
        if (Math.hypot(_wa.x - _wb.x, _wa.y - _wb.y) > 460) continue;
        ctx.strokeStyle = 'rgba(24,20,16,0.5)'; ctx.lineWidth = 22;
        ctx.beginPath(); ctx.moveTo(_wa.x, _wa.y + 10); ctx.lineTo(_wb.x, _wb.y + 10); ctx.stroke();
        ctx.strokeStyle = '#5a5348'; ctx.lineWidth = 15;
        ctx.beginPath(); ctx.moveTo(_wa.x, _wa.y + 6); ctx.lineTo(_wb.x, _wb.y + 6); ctx.stroke();
        ctx.strokeStyle = '#7a7264'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(_wa.x, _wa.y + 2); ctx.lineTo(_wb.x, _wb.y + 2); ctx.stroke();
      }
      ctx.restore();
    }
    // ---- 建筑（厚涂材质 + 体积阴影 + 等级外观）----
    var _bs = state.buildings.slice().sort(function(a,b){return (a.x+a.y)-(b.x+b.y);});
    for (i = 0; i < _bs.length; i++) {
      var b = _bs[i], lv = b.level || 1; ctx.save(); DL.Iso.anchor(ctx, b.x, b.y);
      DL.Paper.contact(ctx, b.x, b.y + 13, 24, 0.42); // v24 立牌接触影
      DL.Paper.rotateAround(ctx, b.x, b.y + 13, DL.Paper.sway(t, (b.slot || 0) * 1.3 + b.x * 0.01, 0.007));
      // v10 建筑 3D 翻新：立体分面光照模型（离屏烘焙缓存）优先接管；
      // 关闭开关或烘焙失败时自动回退到下方 v9 矢量绘制，玩法/存档零影响。
      // v29 城防/营地建筑全 AI 精灵（黑暗地牢纸片风），未加载时回退 Build3D/矢量
      var _AI_B = { tower:['b_tower',98], cannon:['b_cannon',102], frost:['b_frost',90], watch:['b_watch',94],
        xiulian:['xiulian',118], forge:['forge',116], tiandao:['tiandao',112],
        spike:['b_spike',98], trap:['b_trap',90], altar:['b_altar',94], wall:['b_wall',108],
        farm:['b_farm',112], hut:['b_hut',102], warehouse:['b_warehouse',110], medic:['b_medic',102], gen:['b_gen',90] };
      var _aiB = _AI_B[b.type], _aiDrawn = false;
      if (_aiB && DL.Map && DL.Map.drawWorldSprite) {
        if (state.selBuilding === b) {
          ctx.strokeStyle = 'rgba(255,213,138,' + (0.65 + 0.3 * Math.sin(t * 5)) + ')';
          ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -t * 14;
          ctx.beginPath(); ctx.ellipse(b.x, b.y + 4, 30, 18, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }
        if (b.type === 'wall') { // v29.1 统一等距透视不旋转，带墙基影，镜像交替
          ctx.fillStyle = 'rgba(20,16,12,0.45)';
          ctx.beginPath(); ctx.ellipse(b.x, b.y + 14, 52, 15, 0, 0, Math.PI * 2); ctx.fill();
          _aiDrawn = DL.Map.drawWorldSprite(ctx, _aiB[0], b.x, b.y + 12, _aiB[1], ((b.slot || 0) | 0) % 2 === 0);
        } else {
          _aiDrawn = DL.Map.drawWorldSprite(ctx, _aiB[0], b.x, b.y + 12, _aiB[1]);
        }
        if (_aiDrawn) {
          if (b.flash > 0) {
            ctx.save(); ctx.globalCompositeOperation = 'lighter';
            this._glow(ctx, b.x + Math.cos(b.angle || 0) * 30, b.y - 18 + Math.sin(b.angle || 0) * 30, 24, '255,190,110', b.flash * 3);
            ctx.restore();
          }
          if (lv >= 2) {
            ctx.fillStyle = '#ffd58a';
            for (var _st = 0; _st < lv; _st++) {
              ctx.beginPath(); ctx.arc(b.x - (lv - 1) * 4 + _st * 8, b.y - 52, 2.1, 0, Math.PI * 2); ctx.fill();
            }
          }
          if (b.hp < b.maxHp) DL.drawBar(ctx, b.x - 16, b.y - 46, 32, 3.4, b.hp / b.maxHp, '#a8c686',
            Math.ceil(b.hp) + '/' + b.maxHp);
          ctx.restore(); continue;
        }
      }
      if (DL.Build3D && DL.Build3D.draw(ctx, b, lv, nb, t)) { ctx.restore(); continue; }
      // v24.1 接触影已由上方 Paper.contact 统一绘制，不再叠双重椭圆影
      // 选中高亮圈
      if (state.selBuilding === b) {
        ctx.strokeStyle = 'rgba(255,213,138,' + (0.65 + 0.3 * Math.sin(t * 5)) + ')';
        ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -t * 14;
        ctx.beginPath(); ctx.ellipse(b.x, b.y + 4, 24, 15, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }

      // v7 荒漠重绘：AI 生成的建筑 sprite 优先，加载失败自动走下方程序绘制兜底
      var SPR = { tower: 'sp_tower', wall: 'sp_wall', gen: 'sp_gen', cannon: 'sp_cannon',
                  frost: 'sp_frost', medic: 'sp_medic', warehouse: 'sp_warehouse' };
      var sprKey = SPR[b.type], spr = null; // v24 纸片立牌：不用 AI 照片贴图，走下方手绘矢量
      if (spr && spr.naturalWidth > 0) {
        var dh = (b.type === 'wall') ? 40 : 62;          // 城墙矮而宽，塔类高
        var dw = dh * (spr.naturalWidth / spr.naturalHeight);
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.drawImage(spr, b.x - dw / 2, b.y - dh * 0.78, dw, dh);
        // 等级徽记：Lv.2/3 在底座加金色小点，保留等级可读性
        if (lv > 1) {
          ctx.fillStyle = '#ffd782';
          for (var gi = 0; gi < lv - 1; gi++) {
            ctx.beginPath(); ctx.arc(b.x - 5 + gi * 10, b.y + 9, 2.4, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();
        ctx.restore(); continue;   // 已用 sprite
      }

      // v9 设定集前期建筑（捕兽夹/农田/居民房/地刺/哨塔/祭塔）走统一程序绘制
      if (['trap', 'farm', 'hut', 'spike', 'watch', 'altar'].indexOf(b.type) >= 0) {
        this._drawSimpleBuilding(ctx, b, lv, nb, t);
        ctx.restore(); continue;
      }

      if (b.type === 'tower') {
        // 箭塔：石基座 + 木平台（木板纹）+ 茅草尖顶（层叠）+ 床弩 + 红旗灯笼
        for (var sb2 = 0; sb2 < 5; sb2++) {
          ctx.fillStyle = sb2 % 2 ? '#565d66' : '#454b54';
          ctx.beginPath(); ctx.ellipse(b.x - 13 + sb2 * 6.6, b.y + 13.5, 4.2, 2.8, 0.1, 0, Math.PI * 2); ctx.fill();
        }
        var platCols = ['#755334', '#6b4a2f', '#7d5836', '#604226'];
        for (var pp = 0; pp < 4; pp++) {
          ctx.fillStyle = platCols[pp];
          ctx.fillRect(b.x - 15, b.y - 12 + pp * 6.2, 30, 6.2);
        }
        ctx.strokeStyle = 'rgba(46,30,16,0.6)'; ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (var wg2 = 0; wg2 < 5; wg2++) {
          ctx.moveTo(b.x - 13, b.y - 8 + wg2 * 4.6);
          ctx.quadraticCurveTo(b.x, b.y - 9.4 + wg2 * 4.6, b.x + 13, b.y - 7.8 + wg2 * 4.6);
        }
        ctx.stroke();
        DL.Paper.ink(ctx, 3.2); ctx.strokeRect(b.x - 15, b.y - 12, 30, 25);
        DL.Paper.hatch(ctx, b.x + 3, b.y - 9, 10, 19, 5, 'rgba(23,17,11,0.42)', 2);
        // 四角木桩（圆头+高光）
        [[-15, -12], [15, -12], [-15, 13], [15, 13]].forEach(function (cn) {
          ctx.fillStyle = '#4a3421';
          ctx.beginPath(); ctx.arc(b.x + cn[0], b.y + cn[1], 3.4, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#c9a876';
          ctx.beginPath(); ctx.arc(b.x + cn[0] - 0.8, b.y + cn[1] - 0.8, 1.7, 0, Math.PI * 2); ctx.fill();
        });
        // 茅草尖顶：四坡面明暗 + 草帘层叠 + 雪
        var roofFaces = [
          ['#93794a', [[0, -19], [16, 0], [0, 0]]],
          ['#7a6238', [[16, 0], [0, 18], [0, 0]]],
          ['#66502c', [[0, 18], [-16, 0], [0, 0]]],
          ['#86683a', [[-16, 0], [0, -19], [0, 0]]]
        ];
        for (var rf = 0; rf < 4; rf++) {
          ctx.fillStyle = roofFaces[rf][0];
          ctx.beginPath();
          var pts = roofFaces[rf][1];
          ctx.moveTo(b.x + pts[0][0], b.y + pts[0][1]);
          ctx.lineTo(b.x + pts[1][0], b.y + pts[1][1]);
          ctx.lineTo(b.x + pts[2][0], b.y + pts[2][1]);
          ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = 'rgba(52,38,18,0.55)'; ctx.lineWidth = 1; ctx.lineCap = 'round';
        ctx.beginPath();
        for (var th = 0; th < 12; th++) {
          var tha = th / 12 * Math.PI * 2;
          ctx.moveTo(b.x + Math.cos(tha) * 6, b.y + Math.sin(tha) * 6.5);
          ctx.lineTo(b.x + Math.cos(tha) * 13.5, b.y + Math.sin(tha) * 14.5);
        }
        ctx.stroke(); ctx.lineCap = 'butt';
        ctx.strokeStyle = 'rgba(238,246,252,0.7)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(b.x - 8, b.y - 12); ctx.quadraticCurveTo(b.x - 2, b.y - 17, b.x + 5, b.y - 14); ctx.stroke();
        ctx.lineCap = 'butt';
        if (lv >= 2) { // Lv2+ 塔身铁箍
          ctx.strokeStyle = '#333943'; ctx.lineWidth = 2.4;
          ctx.strokeRect(b.x - 15, b.y - 12, 30, 25);
        }
        // 床弩
        ctx.save();
        ctx.translate(b.x, b.y); ctx.rotate(b.angle);
        ctx.strokeStyle = '#2e2013'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(20, 0); ctx.stroke();
        ctx.strokeStyle = '#5c3d20'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(15.5, -8); ctx.quadraticCurveTo(21, 0, 15.5, 8); ctx.stroke();
        ctx.strokeStyle = 'rgba(237,230,214,0.9)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(15.5, -8); ctx.lineTo(11, 0); ctx.lineTo(15.5, 8); ctx.stroke();
        ctx.fillStyle = '#c9d2d6';
        ctx.beginPath(); ctx.moveTo(22.5, 0); ctx.lineTo(18.5, -1.8); ctx.lineTo(18.5, 1.8); ctx.closePath(); ctx.fill();
        ctx.restore(); ctx.lineCap = 'butt';
        if (b.flash > 0) {
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          this._glow(ctx, b.x + Math.cos(b.angle) * 21, b.y + Math.sin(b.angle) * 21, 17, '255,200,120', b.flash * 3);
          ctx.restore();
        }
        // 红旗 + 灯笼
        ctx.strokeStyle = '#33261a'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(b.x, b.y - 16); ctx.lineTo(b.x, b.y - 29); ctx.stroke();
        var tw2 = Math.sin(t * 4 + b.slot * 1.7) * 2;
        ctx.fillStyle = '#96302a'; // v24.1 平面色
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 29);
        ctx.quadraticCurveTo(b.x + 8, b.y - 30 + tw2, b.x + 16, b.y - 26 + tw2);
        ctx.quadraticCurveTo(b.x + 8, b.y - 22.5 + tw2, b.x, b.y - 21.5);
        ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 2.2); ctx.stroke();
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        this._glow(ctx, b.x - 14, b.y + 14, 15, '255,180,90', 0.10 + nb * 0.30);
        ctx.restore();
        ctx.fillStyle = '#ffb45e';
        ctx.beginPath(); ctx.ellipse(b.x - 14, b.y + 14, 3.2, 4.1, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(126,35,32,0.85)'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.ellipse(b.x - 14, b.y + 14, 1.7, 4.1, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#7e2320'; ctx.fillRect(b.x - 16.8, b.y + 9.4, 5.6, 1.9);
      } else if (b.type === 'wall') {
        // 石砌城墙：石砖错缝砌筑 + 垛口 + 墙顶走道 + 火把（原著前期城墙）
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle + Math.PI / 2);
        // 墙体侧面（厚度体积）
        ctx.fillStyle = '#39424f';
        ctx.beginPath();
        ctx.moveTo(-21, 4); ctx.lineTo(21, 4); ctx.lineTo(24, 11); ctx.lineTo(-18, 11);
        ctx.closePath(); ctx.fill();
        // 主墙面石砖
        var wallTop = ctx.createLinearGradient(0, -9, 0, 6);
        wallTop.addColorStop(0, '#7d8ca0'); wallTop.addColorStop(0.5, '#5d6a7a'); wallTop.addColorStop(1, '#475262');
        ctx.fillStyle = '#8a7d68'; ctx.fillRect(-21, -8, 42, 13); DL.Paper.ink(ctx, 3); ctx.strokeRect(-21, -8, 42, 13); DL.Paper.hatch(ctx, 6, -6, 13, 10, 6, 'rgba(23,17,11,0.45)', 2);
        // 砖缝：横缝 + 错缝竖缝
        ctx.strokeStyle = 'rgba(22,28,38,0.65)'; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-21, -3.6); ctx.lineTo(21, -3.6);
        ctx.moveTo(-21, 0.8); ctx.lineTo(21, 0.8);
        for (var bk = 0; bk < 6; bk++) {
          ctx.moveTo(-17.5 + bk * 7, -8); ctx.lineTo(-17.5 + bk * 7, -3.6);
          ctx.moveTo(-14 + bk * 7, -3.6); ctx.lineTo(-14 + bk * 7, 0.8);
          ctx.moveTo(-17.5 + bk * 7, 0.8); ctx.lineTo(-17.5 + bk * 7, 5);
        }
        ctx.stroke();
        // 单砖明暗斑驳 + 苔藓
        ctx.fillStyle = 'rgba(220,232,244,0.16)';
        ctx.fillRect(-20, -7.4, 9, 3); ctx.fillRect(2, -3, 11, 3); ctx.fillRect(-9, 1.4, 8, 3);
        ctx.fillStyle = 'rgba(96,124,84,0.5)';
        ctx.beginPath(); ctx.ellipse(-13, 3.6, 5, 1.8, 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(14, -5.4, 4, 1.5, -0.2, 0, Math.PI * 2); ctx.fill();
        // 垛口（朝外 -y）+ 积雪
        for (var cr = 0; cr < 5; cr++) {
          var crx = -18.4 + cr * 9.2;
          ctx.fillStyle = cr % 2 ? '#6a7889' : '#75859a';
          ctx.fillRect(crx, -13.5, 6.4, 6);
          ctx.strokeStyle = 'rgba(22,28,38,0.6)'; ctx.lineWidth = 0.9;
          ctx.strokeRect(crx, -13.5, 6.4, 6);
          ctx.fillStyle = 'rgba(238,246,252,0.85)';
          ctx.beginPath(); ctx.ellipse(crx + 3.2, -13.6, 3.6, 1.5, 0, 0, Math.PI * 2); ctx.fill();
        }
        if (lv >= 2) { // Lv2+ 墙面铁箍加固
          ctx.fillStyle = '#333943';
          ctx.fillRect(-21, -1.4, 42, 2.2);
          ctx.fillStyle = '#9aa5b2';
          for (var rv2 = 0; rv2 < 6; rv2++) {
            ctx.beginPath(); ctx.arc(-17.5 + rv2 * 7, -0.3, 0.9, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();
        // 两端火把
        var outA = b.angle;
        [-1, 1].forEach(function (sd) {
          var tx3 = b.x + Math.cos(outA + Math.PI / 2) * 21 * sd + Math.cos(outA) * 5;
          var ty3 = b.y + Math.sin(outA + Math.PI / 2) * 21 * sd + Math.sin(outA) * 5;
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          DL.Base._glow(ctx, tx3, ty3 - 7, 16, '255,170,80', 0.08 + nb * 0.28);
          ctx.restore();
          ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(tx3, ty3 + 6); ctx.lineTo(tx3, ty3 - 4); ctx.stroke();
          ctx.lineCap = 'butt';
          var fl3 = 1 + Math.sin(t * 12 + sd * 2 + b.slot) * 0.2;
          ctx.fillStyle = '#ff8a3d';
          ctx.beginPath(); ctx.ellipse(tx3, ty3 - 7.5 * fl3, 2.8, 4.6 * fl3, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffe1a0';
          ctx.beginPath(); ctx.ellipse(tx3, ty3 - 6.4 * fl3, 1.4, 2.6 * fl3, 0, 0, Math.PI * 2); ctx.fill();
        });
      } else if (b.type === 'cannon') {
        // 玄武炮塔：石砌炮台 + 铁炮管 + 炮弹堆 + 红绸
        ctx.fillStyle = '#39424f';
        ctx.beginPath(); ctx.ellipse(b.x, b.y + 10, 19, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#6e6050'; // v24.1 平面石色
        ctx.beginPath(); ctx.arc(b.x, b.y, 16.5, 0, Math.PI * 2); ctx.fill();
        DL.Paper.ink(ctx, 3); ctx.stroke(); DL.Paper.hatch(ctx, b.x + 2, b.y - 8, 11, 14, 5, 'rgba(23,17,11,0.4)', 1.8);
        ctx.strokeStyle = 'rgba(22,28,38,0.65)'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.arc(b.x, b.y, 12.5, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(b.x, b.y, 8, 0, Math.PI * 2); ctx.stroke();
        for (var cbr = 0; cbr < 8; cbr++) {
          var cba = cbr / 8 * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(b.x + Math.cos(cba) * 8, b.y + Math.sin(cba) * 8);
          ctx.lineTo(b.x + Math.cos(cba) * 16.5, b.y + Math.sin(cba) * 16.5);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(238,246,252,0.75)';
        ctx.beginPath(); ctx.ellipse(b.x - 7, b.y - 12, 8, 3.4, -0.4, 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.angle);
        ctx.fillStyle = '#2c3038'; // v24.1 平面色
        ctx.beginPath();
        ctx.moveTo(-6, -4.6); ctx.lineTo(19, -3.4); ctx.lineTo(19, 3.4); ctx.lineTo(-6, 4.6);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#333943'; ctx.fillRect(15.5, -4.6, 4.5, 9.2);
        ctx.fillStyle = '#0a0c10';
        ctx.beginPath(); ctx.ellipse(20.2, 0, 2.2, 3.6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(220,232,244,0.5)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-4, -3.4); ctx.lineTo(17, -2.4); ctx.stroke();
        ctx.fillStyle = '#8a6a34';
        ctx.beginPath(); ctx.arc(-2, 0, 3.4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        if (b.flash > 0) {
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          this._glow(ctx, b.x + Math.cos(b.angle) * 24, b.y + Math.sin(b.angle) * 24, 26, '255,170,80', b.flash * 4);
          ctx.restore();
        }
        [[-15, 12], [-9, 14], [-12, 8]].forEach(function (cb) {
          ctx.fillStyle = '#1c2027';
          ctx.beginPath(); ctx.arc(b.x + cb[0], b.y + cb[1], 3.6, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(220,232,244,0.55)';
          ctx.beginPath(); ctx.arc(b.x + cb[0] - 1.2, b.y + cb[1] - 1.4, 1.2, 0, Math.PI * 2); ctx.fill();
        });
        ctx.fillStyle = '#a8322a';
        ctx.beginPath();
        ctx.moveTo(b.x + 12, b.y - 14);
        ctx.quadraticCurveTo(b.x + 20, b.y - 16 + Math.sin(t * 4 + b.slot) * 2, b.x + 23, b.y - 10);
        ctx.quadraticCurveTo(b.x + 16, b.y - 9, b.x + 12, b.y - 8);
        ctx.closePath(); ctx.fill();
      } else if (b.type === 'frost') {
        // 寒霜塔：冰晶簇 + 悬浮霜核 + 寒气环
        ctx.fillStyle = 'rgba(140,190,230,0.35)';
        ctx.beginPath(); ctx.ellipse(b.x, b.y + 10, 18, 6.5, 0, 0, Math.PI * 2); ctx.fill();
        var crystals = [[0, -26, 7], [-10, -16, 5.5], [10, -18, 6], [-5, -11, 4.5], [6, -10, 4]];
        for (var ci = 0; ci < crystals.length; ci++) {
          var cx2 = b.x + crystals[ci][0], cy2 = b.y + 8, ch = crystals[ci][1], cw = crystals[ci][2];
          ctx.fillStyle = '#9fc4d8'; // v24.1 平面冰色（降饱和）
          ctx.beginPath();
          ctx.moveTo(cx2 - cw, cy2); ctx.lineTo(cx2, cy2 + ch); ctx.lineTo(cx2 + cw, cy2);
          ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 2.2); ctx.stroke();
          ctx.strokeStyle = 'rgba(240,250,255,0.8)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(cx2, cy2 + ch); ctx.lineTo(cx2 - cw * 0.3, cy2); ctx.stroke();
        }
        var bob = Math.sin(t * 2.4 + b.slot * 1.9) * 2.2;
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        this._glow(ctx, b.x, b.y - 24 + bob, 30, '140,210,255', 0.22 + nb * 0.4);
        ctx.restore();
        ctx.fillStyle = '#dff4ff';
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 33 + bob); ctx.lineTo(b.x + 5.5, b.y - 24 + bob);
        ctx.lineTo(b.x, b.y - 15 + bob); ctx.lineTo(b.x - 5.5, b.y - 24 + bob);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ff8a7a';
        ctx.beginPath(); ctx.arc(b.x, b.y - 24 + bob, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(168,220,255,' + (0.5 + nb * 0.4) + ')'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y + 6, 17 + Math.sin(t * 3 + b.slot) * 2, 7.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.type === 'medic') {
        // 药棚：布棚 + 红十字旗 + 药罐
        ctx.fillStyle = '#5d4a33'; ctx.fillRect(b.x - 15, b.y - 4, 30, 16);
        DL.Paper.ink(ctx, 2.8); ctx.strokeRect(b.x - 15, b.y - 4, 30, 16);
        ctx.strokeStyle = 'rgba(40,28,16,0.7)'; ctx.lineWidth = 1;
        for (var mg = 0; mg < 4; mg++) {
          ctx.beginPath(); ctx.moveTo(b.x - 15, b.y + mg * 4.4); ctx.lineTo(b.x + 15, b.y + mg * 4.4); ctx.stroke();
        }
        ctx.fillStyle = '#b3a184';
        ctx.beginPath();
        ctx.moveTo(b.x - 19, b.y - 3); ctx.lineTo(b.x, b.y - 20); ctx.lineTo(b.x + 19, b.y - 3);
        ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3); ctx.stroke();
        ctx.fillStyle = 'rgba(90,76,54,0.4)';
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 20); ctx.lineTo(b.x + 19, b.y - 3); ctx.lineTo(b.x, b.y - 3);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(238,246,252,0.8)';
        ctx.beginPath(); ctx.ellipse(b.x - 6, b.y - 14, 8, 3, -0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ece4d2'; ctx.fillRect(b.x - 6, b.y - 27, 12, 9);
        ctx.fillStyle = '#b03a30';
        ctx.fillRect(b.x - 1.6, b.y - 26, 3.2, 7); ctx.fillRect(b.x - 4.6, b.y - 24.2, 9.2, 3.2);
        [[-12, 13, '#7a4a3a'], [-5, 14.5, '#5d6a4a'], [11, 13, '#8a6a34']].forEach(function (pot) {
          ctx.fillStyle = pot[2];
          ctx.beginPath(); ctx.ellipse(b.x + pot[0], b.y + pot[1], 4.2, 3.6, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(255,240,210,0.5)';
          ctx.beginPath(); ctx.ellipse(b.x + pot[0] - 1.4, b.y + pot[1] - 1.6, 1.4, 1, -0.4, 0, Math.PI * 2); ctx.fill();
        });
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        this._glow(ctx, b.x + 15, b.y + 6, 15, '255,190,120', 0.10 + nb * 0.3);
        ctx.restore();
        ctx.fillStyle = '#ffb45e';
        ctx.beginPath(); ctx.ellipse(b.x + 15, b.y + 6, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
      } else if (b.type === 'warehouse') {
        // 仓库：大木屋 + 双开门 + 麻袋木箱
        var whCols = ['#6b4a2f', '#755334', '#604226', '#7d5836', '#6b4a2f'];
        for (var wp = 0; wp < 5; wp++) {
          ctx.fillStyle = whCols[wp];
          ctx.fillRect(b.x - 17 + wp * 6.8, b.y - 8, 6.8, 20);
        }
        DL.Paper.ink(ctx, 3); ctx.strokeRect(b.x - 17, b.y - 8, 34, 20);
        ctx.fillStyle = '#7d643c'; // v24.1 平面色
        ctx.beginPath();
        ctx.moveTo(b.x - 21, b.y - 7); ctx.lineTo(b.x, b.y - 22); ctx.lineTo(b.x + 21, b.y - 7);
        ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3); ctx.stroke();
        DL.Paper.hatch(ctx, b.x + 3, b.y - 14, 13, 5, 6, 'rgba(52,38,18,0.55)', 1.8);
        ctx.strokeStyle = 'rgba(52,38,18,0.55)'; ctx.lineWidth = 1;
        for (var wr = -3; wr <= 3; wr++) {
          ctx.beginPath();
          ctx.moveTo(b.x + wr * 5.6, b.y - 8.4);
          ctx.lineTo(b.x + wr * 1.6, b.y - 20.4);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(238,246,252,0.85)';
        ctx.beginPath(); ctx.ellipse(b.x - 5, b.y - 17, 10, 3.6, -0.35, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#33241a'; ctx.fillRect(b.x - 7, b.y - 2, 14, 14);
        ctx.strokeStyle = '#c9973f'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(b.x, b.y - 2); ctx.lineTo(b.x, b.y + 12); ctx.stroke();
        ctx.fillStyle = '#c9973f';
        ctx.beginPath(); ctx.arc(b.x - 2.2, b.y + 5, 1.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(b.x + 2.2, b.y + 5, 1.5, 0, Math.PI * 2); ctx.fill();
        [[-20, 12], [18, 13]].forEach(function (sack) {
          ctx.fillStyle = '#9a8a72';
          ctx.beginPath(); ctx.ellipse(b.x + sack[0], b.y + sack[1], 5.6, 4.6, 0.2, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = 'rgba(70,58,40,0.7)'; ctx.lineWidth = 0.9;
          ctx.beginPath(); ctx.ellipse(b.x + sack[0], b.y + sack[1] - 3.4, 2.6, 1.4, 0, 0, Math.PI * 2); ctx.stroke();
        });
        ctx.fillStyle = '#755334'; ctx.fillRect(b.x + 12, b.y + 4, 9, 8);
        ctx.strokeStyle = '#43301e'; ctx.strokeRect(b.x + 12, b.y + 4, 9, 8);
        ctx.beginPath();
        ctx.moveTo(b.x + 12, b.y + 4); ctx.lineTo(b.x + 21, b.y + 12);
        ctx.moveTo(b.x + 21, b.y + 4); ctx.lineTo(b.x + 12, b.y + 12);
        ctx.stroke();
      } else if (b.type === 'gen') {
        // 诡火灯塔：石砌塔身 + 灯室蓝焰 + 塔顶 + 阵纹光环
        ctx.fillStyle = '#39424f';
        ctx.beginPath(); ctx.ellipse(b.x, b.y + 10, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#7d7060'; // v24.1 平面石色
        ctx.beginPath();
        ctx.moveTo(b.x - 11, b.y + 11); ctx.lineTo(b.x - 8, b.y - 9);
        ctx.lineTo(b.x + 8, b.y - 9); ctx.lineTo(b.x + 11, b.y + 11);
        ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3); ctx.stroke();
        DL.Paper.hatch(ctx, b.x + 1, b.y - 6, 8, 15, 4, 'rgba(23,17,11,0.42)', 1.8);
        ctx.strokeStyle = 'rgba(22,28,38,0.6)'; ctx.lineWidth = 1;
        ctx.beginPath();
        for (var lr = 0; lr < 4; lr++) {
          var ly2 = b.y - 4 + lr * 4.6, lw2 = 8.6 + lr * 0.8;
          ctx.moveTo(b.x - lw2, ly2); ctx.lineTo(b.x + lw2, ly2);
        }
        ctx.moveTo(b.x - 3, b.y - 9); ctx.lineTo(b.x - 4.4, b.y + 11);
        ctx.moveTo(b.x + 4, b.y - 9); ctx.lineTo(b.x + 5.4, b.y + 11);
        ctx.stroke();
        // 灯室：木框 + 蓝焰（呼吸）+ 辉光
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        this._glow(ctx, b.x, b.y - 16, 30, '255,140,70', 0.16 + nb * 0.34);
        ctx.restore();
        ctx.fillStyle = '#3a2c1e';
        ctx.fillRect(b.x - 7.5, b.y - 22, 15, 13); DL.Paper.ink(ctx, 2.8); ctx.strokeRect(b.x - 7.5, b.y - 22, 15, 13);
        DL.Paper.flame(ctx, b.x, b.y - 9.5, 5, 12.5, t, b.slot * 2.1); // v24 纸片诡火
        ctx.strokeStyle = '#43301e'; ctx.lineWidth = 1.8;
        ctx.strokeRect(b.x - 7.5, b.y - 22, 15, 13);
        ctx.beginPath(); ctx.moveTo(b.x, b.y - 22); ctx.lineTo(b.x, b.y - 9); ctx.stroke();
        // 塔顶（青瓦坡面 + 雪）
        ctx.fillStyle = '#3d4a56';
        ctx.beginPath();
        ctx.moveTo(b.x - 11, b.y - 22); ctx.lineTo(b.x, b.y - 30); ctx.lineTo(b.x + 11, b.y - 22);
        ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 3); ctx.stroke(); DL.Paper.hatch(ctx, b.x - 7, b.y - 25, 14, 3, 7, 'rgba(23,17,11,0.5)', 1.8);
        ctx.strokeStyle = 'rgba(16,22,30,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath();
        for (var tl = -3; tl <= 3; tl++) {
          ctx.moveTo(b.x + tl * 3, b.y - 22.6);
          ctx.lineTo(b.x + tl * 1.1, b.y - 28.6);
        }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(238,246,252,0.8)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(b.x - 7, b.y - 25.4); ctx.quadraticCurveTo(b.x - 2, b.y - 29, b.x + 3, b.y - 27.4); ctx.stroke();
        ctx.lineCap = 'butt';
        // 地面阵纹光环（旋转刻度）
        ctx.save();
        ctx.translate(b.x, b.y + 6); ctx.rotate(t * 0.7);
        ctx.strokeStyle = 'rgba(255,80,55,' + (0.5 + nb * 0.4) + ')'; ctx.lineWidth = 1.8;
        for (var rn = 0; rn < 8; rn++) {
          var ra = rn / 8 * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ra) * 13, Math.sin(ra) * 8);
          ctx.lineTo(Math.cos(ra) * 17, Math.sin(ra) * 10.5);
          ctx.stroke();
        }
        ctx.restore();
        // 浮空小晶
        for (var oc = 0; oc < 3; oc++) {
          var oa = t * 1.7 + oc / 3 * Math.PI * 2 + b.slot;
          var ox = b.x + Math.cos(oa) * 18, oy = b.y + Math.sin(oa) * 11 - 12 + Math.sin(t * 3 + oc) * 1.6;
          ctx.fillStyle = '#e04a3a'; // 诡石红晶
          ctx.beginPath();
          ctx.moveTo(ox, oy - 4.4); ctx.lineTo(ox + 2.6, oy); ctx.lineTo(ox, oy + 4.4); ctx.lineTo(ox - 2.6, oy);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.beginPath(); ctx.arc(ox - 0.7, oy - 1.6, 0.9, 0, Math.PI * 2); ctx.fill();
        }
      }
      // 等级星点（Lv2/3 头顶小金点，不用文字）
      if (lv >= 2) {
        ctx.fillStyle = '#ffd58a';
        for (var st3 = 0; st3 < lv; st3++) {
          ctx.beginPath();
          ctx.arc(b.x - (lv - 1) * 4 + st3 * 8, b.y - 34, 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (b.hp < b.maxHp) DL.drawBar(ctx, b.x - 13, b.y - 27, 26, 3, b.hp / b.maxHp, '#a8c686',
        Math.ceil(b.hp) + '/' + b.maxHp); // v24.1 血条缩窄贴合、满血不显
      ctx.restore();
    }

    ctx.save(); DL.Iso.anchor(ctx, C.CORE_X, C.CORE_Y); // v23 祭坛直立
    // ---- v29.1 中央篝火 AI 精灵（石圈柴火火焰），代码祭坛仅兜底 ----
    var coreRatio = state.coreHp / state.coreMax;
    var _aiFire = DL.Map && DL.Map.drawWorldSprite &&
      DL.Map.drawWorldSprite(ctx, 'campfire', C.CORE_X, C.CORE_Y + 30, 182);
    if (_aiFire) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      this._glow(ctx, C.CORE_X, C.CORE_Y - 34, 96, '255,150,60', 0.13 + nb * 0.20);
      for (i = 0; i < 18; i++) { // 火星动态保留
        var _sp = (t * (0.32 + (i % 5) * 0.07) + i / 18) % 1;
        ctx.globalAlpha = (1 - _sp) * (0.55 + nb * 0.45);
        ctx.fillStyle = i % 4 === 0 ? '#ff7a55' : '#ffc46a';
        ctx.beginPath();
        ctx.arc(C.CORE_X + Math.sin(i * 12.9 + t * 2.2) * (8 + _sp * 20), C.CORE_Y - 30 - _sp * 78, 1.7 - _sp * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.restore();
    }
    if (!_aiFire) {
    // 焦土灰烬圈
    ctx.fillStyle = 'rgba(24,18,14,0.55)';
    ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y + 3, 46, 31, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(92,82,74,0.5)';
    ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y + 2, 36, 24, 0, 0, Math.PI * 2); ctx.fill();
    // 余烬床（呼吸红光斑）
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < 16; i++) {
      var emA = i / 16 * Math.PI * 2 + 0.4;
      var emR = 8 + (i * 37 % 17);
      var emP = 0.45 + 0.55 * Math.sin(t * 2.6 + i * 1.93);
      ctx.fillStyle = 'rgba(255,' + Math.round(90 + emP * 80) + ',40,' + (0.25 + emP * 0.5) + ')';
      ctx.beginPath();
      ctx.ellipse(C.CORE_X + Math.cos(emA) * emR, C.CORE_Y + 4 + Math.sin(emA) * emR * 0.62,
        2.6 + emP * 1.6, 1.7 + emP, emA, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // v6 高清祭坛贴图：八角石圈+雕刻+火盆（AI 素材），加载失败时降级为下方程序石圈。
    var _altarTex = null; // v24 纸片祭坛：不用 AI 贴图，走手绘石圈+纸片火焰
    if (_altarTex && _altarTex.naturalWidth > 0 && ctx.drawImage) {
      ctx.save();
      ctx.globalAlpha = 0.96 - nb * 0.10;
      // 俯视略压扁贴合地面透视；贴图中心对准祭坛，留程序火焰在上层跳动
      var aw = 152, ah = 130;
      ctx.drawImage(_altarTex, C.CORE_X - aw / 2, C.CORE_Y + 5 - ah / 2, aw, ah);
      ctx.restore();
    } else {
      // 石圈：逐块石头（朝向/明暗/苔藓/雪顶/暖光面）
      for (i = 0; i < 13; i++) {
        var a = i / 13 * Math.PI * 2 + 0.14;
        var sx2 = C.CORE_X + Math.cos(a) * 40, sy2 = C.CORE_Y + Math.sin(a) * 27 + 2;
        ctx.save(); ctx.translate(sx2, sy2); ctx.rotate(a + Math.PI / 2);
        var stoneG = ctx.createLinearGradient(-8, 0, 8, 0);
        stoneG.addColorStop(0, '#94866e'); stoneG.addColorStop(0.55, '#7d7060'); stoneG.addColorStop(1, '#5c5042');
        ctx.fillStyle = stoneG;
        ctx.beginPath();
        ctx.moveTo(-8, 4); ctx.lineTo(-7, -3.4); ctx.lineTo(-2.5, -6.4);
        ctx.lineTo(4.5, -5.6); ctx.lineTo(8, -1); ctx.lineTo(7, 4.6);
        ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 2.6); ctx.stroke();
        ctx.fillStyle = 'rgba(255,170,100,' + (0.10 + nb * 0.22) + ')';   // 朝火暖面
        ctx.beginPath(); ctx.ellipse(0, 3.4, 6.4, 2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(96,124,84,0.5)';
        ctx.beginPath(); ctx.ellipse(-4.6, 2.6, 2.8, 1.4, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(238,246,252,0.8)';
        ctx.beginPath(); ctx.ellipse(-1, -5.6, 4.4, 1.7, -0.12, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
    // 诡石镶嵌（石圈间红晶，脉冲）
    for (i = 0; i < 6; i++) {
      var ga = i / 6 * Math.PI * 2 + 0.42;
      var gx2 = C.CORE_X + Math.cos(ga) * 40, gy2 = C.CORE_Y + Math.sin(ga) * 27 + 2;
      var gp = 0.75 + 0.25 * Math.sin(t * 3.4 + i * 1.3);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      this._glow(ctx, gx2, gy2, 13 * gp, '255,70,50', (0.18 + nb * 0.3) * gp);
      ctx.restore();
      ctx.fillStyle = '#c22a2e';
      ctx.beginPath();
      ctx.moveTo(gx2, gy2 - 6.4); ctx.lineTo(gx2 + 4.2, gy2); ctx.lineTo(gx2, gy2 + 5.4); ctx.lineTo(gx2 - 4.2, gy2);
      ctx.closePath(); ctx.fill(); DL.Paper.ink(ctx, 2.2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,190,160,0.95)';
      ctx.beginPath();
      ctx.moveTo(gx2, gy2 - 6.4); ctx.lineTo(gx2 + 1.9, gy2 - 1); ctx.lineTo(gx2, gy2 + 0.6);
      ctx.closePath(); ctx.fill();
    }
    // 柴堆：交叉原木（树皮纹+年轮端面）——贴图模式跳过（贴图已含柴堆），降级时绘制
    if (!_altarTex || !_altarTex.naturalWidth) {
      var logDefs = [[-16, 8, -0.5], [15, 9, 0.45], [-9, 12, 0.16], [10, 13, -0.2], [0, 15, 0.02]];
      for (i = 0; i < logDefs.length; i++) {
        var lg = logDefs[i];
        ctx.save(); ctx.translate(C.CORE_X + lg[0], C.CORE_Y + lg[1]); ctx.rotate(lg[2]);
        var logG = ctx.createLinearGradient(0, -4, 0, 4);
        logG.addColorStop(0, '#6e4a2c'); logG.addColorStop(0.6, '#4a3018'); logG.addColorStop(1, '#2e1e10');
        ctx.fillStyle = logG;
        ctx.beginPath(); ctx.ellipse(0, 0, 15, 4.2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(20,12,6,0.7)'; ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(-13, -1.6); ctx.quadraticCurveTo(0, -2.6, 13, -1.4);
        ctx.moveTo(-13, 1.2); ctx.quadraticCurveTo(0, 0.2, 13, 1.4);
        ctx.stroke();
        ctx.fillStyle = '#c9a876';
        ctx.beginPath(); ctx.ellipse(14.6, 0, 3, 3.9, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.ellipse(14.6, 0, 1.9, 2.6, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(14.6, 0, 0.9, 1.3, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    }
    // 火焰：多舌纸片形（外红/中橙/内金奶白），各舌错相摆动+粗描边
    var fireH = (30 + coreRatio * 34) * (1 + nb * 0.14);
    var tongues = [
      { dx: 0, w: 21, h: 1.0, ph: 0 },
      { dx: -13, w: 13, h: 0.72, ph: 2.1 },
      { dx: 13, w: 12.5, h: 0.78, ph: 4.2 },
      { dx: -6, w: 10, h: 0.86, ph: 1.2 },
      { dx: 7, w: 9.5, h: 0.9, ph: 3.3 }
    ];
    var layers = [ // v24 平面纸片色层（外红须露边，芯不抢）
      { s: 1.0, c0: '#b02a18', c1: '#c93a1e', c2: '#d84a22' },
      { s: 0.66, c0: '#e86a24', c1: '#f08a30', c2: '#f6a83c' },
      { s: 0.38, c0: '#f6a83c', c1: '#ffc46a', c2: '#ffe3a1' }
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 火焰辉光底（暖光圈）
    this._glow(ctx, C.CORE_X, C.CORE_Y - fireH * 0.34, fireH * 1.5, '255,150,60', 0.16 + nb * 0.22);
    // 贴图模式下外层程序火焰半透明：贴图自带精美火焰，程序火焰只补动态
    if (_altarTex && _altarTex.naturalWidth) ctx.globalAlpha = 0.42;
    for (var li = 0; li < layers.length; li++) {
      var lay = layers[li];
      for (var tj = 0; tj < tongues.length; tj++) {
        var tg2 = tongues[tj];
        var sway = Math.sin(t * 7.3 + tg2.ph + li * 0.9) * 3.2 + Math.sin(t * 13.1 + tg2.ph * 2) * 1.4;
        var hh = fireH * tg2.h * lay.s * (0.94 + 0.08 * Math.sin(t * 9.7 + tg2.ph * 1.7));
        var ww = tg2.w * lay.s;
        var bx = C.CORE_X + tg2.dx * lay.s, by = C.CORE_Y + 9 - li * 1.5;
        var fgrad = ctx.createLinearGradient(bx, by, bx + sway, by - hh);
        fgrad.addColorStop(0, lay.c0);
        fgrad.addColorStop(0.55, lay.c1);
        fgrad.addColorStop(1, lay.c2);
        ctx.fillStyle = fgrad;
        ctx.beginPath();
        ctx.moveTo(bx - ww, by);
        ctx.bezierCurveTo(bx - ww * 0.92, by - hh * 0.42, bx - ww * 0.3 + sway * 0.4, by - hh * 0.72, bx + sway, by - hh);
        ctx.bezierCurveTo(bx + ww * 0.34 + sway * 0.4, by - hh * 0.7, bx + ww * 0.9, by - hh * 0.4, bx + ww, by);
        ctx.quadraticCurveTo(bx, by + 4.5, bx - ww, by);
        ctx.closePath(); ctx.fill();
        if (li === 0) { ctx.save(); ctx.globalCompositeOperation = 'source-over'; DL.Paper.ink(ctx, 3); ctx.stroke(); ctx.restore(); }
      }
    }
    if (_altarTex && _altarTex.naturalWidth) ctx.globalAlpha = 1;
    // v24 焰心：奶白纸片芯（诡火暖源，无蓝无绿）
    var blueSway = Math.sin(t * 8.6) * 1.6;
    ctx.fillStyle = '#fff3d0';
    ctx.beginPath();
    ctx.moveTo(C.CORE_X - 8.5, C.CORE_Y + 10);
    ctx.bezierCurveTo(C.CORE_X - 7.5, C.CORE_Y - fireH * 0.16, C.CORE_X - 2.5 + blueSway * 0.5, C.CORE_Y - fireH * 0.3, C.CORE_X + blueSway, C.CORE_Y - fireH * 0.42);
    ctx.bezierCurveTo(C.CORE_X + 2.8 + blueSway * 0.5, C.CORE_Y - fireH * 0.28, C.CORE_X + 7.5, C.CORE_Y - fireH * 0.14, C.CORE_X + 8.5, C.CORE_Y + 10);
    ctx.quadraticCurveTo(C.CORE_X, C.CORE_Y + 13.5, C.CORE_X - 8.5, C.CORE_Y + 10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(235,248,255,0.95)';
    ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y + 3.5, 3.2, 5.6, 0, 0, Math.PI * 2); ctx.fill();
    // 火星（上升飘散，错相循环）
    var emberN = (DL.Quality && DL.Quality.get().particles < 1) ? 8 : 22;
    for (i = 0; i < emberN; i++) {
      var sp = (t * (0.32 + (i % 5) * 0.07) + i / emberN) % 1;
      var spx = C.CORE_X + Math.sin(i * 12.9 + t * 2.2) * (6 + sp * 17);
      var spy = C.CORE_Y - 6 - sp * (fireH + 34);
      ctx.globalAlpha = (1 - sp) * (0.55 + nb * 0.45);
      ctx.fillStyle = i % 4 === 0 ? '#ff7a55' : '#ffc46a';
      ctx.beginPath(); ctx.arc(spx, spy, 1.7 - sp * 0.9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // 青烟（半透明灰蓝团块缓升）
    for (i = 0; i < 4; i++) {
      var sm = (t * 0.13 + i / 4) % 1;
      ctx.fillStyle = 'rgba(150,164,182,' + ((1 - sm) * (0.10 + nb * 0.08)) + ')';
      ctx.beginPath();
      ctx.ellipse(C.CORE_X + Math.sin(t * 0.9 + i * 2.4) * 7 + sm * 13,
        C.CORE_Y - fireH - 8 - sm * 44, 8 + sm * 15, 5 + sm * 8, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    } // end !_aiFire 代码祭坛兜底
    // 核心血条：默认隐藏，悬停/选中才显
    if (state.selBuilding === 'core' || (DL.Map && DL.Map.hovered && DL.Map.hovered(state, C.CORE_X, C.CORE_Y, 90)))
      DL.drawBar(ctx, C.CORE_X - 28, C.CORE_Y + 52, 56, 4, coreRatio, '#ffb45e', null);
    if (state.selBuilding === 'core') {
      ctx.strokeStyle = 'rgba(255,213,138,' + (0.65 + 0.3 * Math.sin(t * 5)) + ')';
      ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -t * 14;
      ctx.beginPath(); ctx.ellipse(C.CORE_X, C.CORE_Y + 3, 52, 36, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
};
