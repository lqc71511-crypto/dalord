// base.js —— 诡火祭坛、庇护罩、建筑槽位、建造/添薪、箭塔射击、火光渲染
window.DL = window.DL || {};

DL.Base = {
  // 槽位坐标（围绕核心的 8 个点位）
  slotPos: function (index) {
    var C = DL.CONFIG;
    var a = (index / C.SLOT_COUNT) * Math.PI * 2 - Math.PI / 2;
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
      if (state.buildings[i].type === type) n++;
    }
    return n;
  },

  // 实际造价（含「灰烬」的建造折扣）
  cost: function (state, type) {
    var cfg = DL.CONFIG.BUILD[type];
    var disc = DL.Heroes.buffs(state).buildDiscount;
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

  // 在指定空槽位建造
  build: function (state, type, slotIndex) {
    if (state.phase !== 'day') return false;
    var cfg = DL.CONFIG.BUILD[type];
    if (!cfg || !cfg.hp) return false;                 // repair 走 repairCore
    if (this.buildingAtSlot(state, slotIndex)) return false;
    var c = this.cost(state, type);
    if (!this.canAfford(state, c)) {
      DL.Audio.deny();
      DL.UI.toast(state, '材料不足：' + cfg.name + ' 需要 ' + c.wood + ' 木 / ' + c.stone + ' 石' + (c.scrap ? ' / ' + c.scrap + ' 诡石' : ''));
      return false;
    }
    this.pay(state, c);
    var pos = this.slotPos(slotIndex);
    state.buildings.push({
      type: type, slot: slotIndex, x: pos.x, y: pos.y,
      hp: cfg.hp, maxHp: cfg.hp, cd: 0, flash: 0, angle: pos.angle + Math.PI
    });
    DL.Audio.build();
    DL.Map.addSparks(state, pos.x, pos.y, '#ffcf7a', 8);
    DL.UI.toast(state, '已立起：' + cfg.name);
    return true;
  },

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
    var wasBroken = (state.shieldHp || 0) <= 0;
    state.coreHp = Math.min(state.coreMax, state.coreHp + cfg.heal);
    state.shieldMax = shieldMax;
    state.shieldHp = Math.min(shieldMax, (state.shieldHp || 0) + cfg.shieldHeal);
    DL.Audio.build();
    DL.Audio.shieldRepair();
    DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 46, '+' + cfg.heal + ' 诡火', '#ffb45e');
    DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 64,
      (wasBroken ? '护罩重撑 +' : '护罩 +') + cfg.shieldHeal, '#8fd4ff');
    DL.UI.toast(state, '添薪完成，诡火 +' + cfg.heal + ' · 护罩 +' + cfg.shieldHeal);
    return true;
  },

  // 庇护罩当前半径（大罩更大，诡物攻罩判定与绘制共用）
  shieldRadius: function (state) {
    return DL.CONFIG.SHIELD_RADIUS * (this.shieldTier(state) === 2 ? 1.14 : 1);
  },
  shieldAlive: function (state) {
    return (state.shieldHp || 0) > 0;
  },

  // 箭塔当前有效属性（火脉阵眼加成 + 灰烬被动 + 燃命全局加成）
  towerStats: function (state) {
    var C = DL.CONFIG;
    var gens = this.countType(state, 'gen');
    var buffs = DL.Heroes.buffs(state);
    var cfg = C.BUILD.tower;
    return {
      dmg: cfg.dmg * (1 + buffs.towerDmg + gens * C.GEN_DMG) + state.dmgBonus,
      cd: cfg.cd / (1 + gens * C.GEN_RATE),
      range: cfg.range
    };
  },

  // 每帧：塔的攻击冷却与开火（只在夜晚）
  update: function (state, dt) {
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
    if (state.phase !== 'night') return;
    var ts = this.towerStats(state);
    for (i = 0; i < state.buildings.length; i++) {
      var tw = state.buildings[i];
      if (tw.type !== 'tower') continue;
      tw.cd -= dt;
      if (tw.cd > 0) continue;
      var target = null, best = ts.range;
      for (var j = 0; j < state.enemies.length; j++) {
        var e = state.enemies[j];
        var d = Math.hypot(e.x - tw.x, e.y - tw.y) - e.r;
        if (d < best) { best = d; target = e; }
      }
      if (!target) continue;
      tw.cd = ts.cd;
      tw.flash = 0.12;
      tw.angle = Math.atan2(target.y - tw.y, target.x - tw.x);
      DL.Combat.damageEnemy(state, target, ts.dmg);
      DL.Combat.addTracer(state, tw.x, tw.y, target.x, target.y, '#ffd58a');
      DL.Audio.shoot();
    }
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
  drawShield: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, nb = state.nightBlend || 0;
    var tier = this.shieldTier(state);
    var R = this.shieldRadius(state);
    var rgb = tier === 2 ? '255,72,58' : '120,200,255';
    var shieldMax = state.shieldMax || C.SHIELD_MAX_HP;
    var hpRatio = Math.max(0, Math.min(1, (state.shieldHp || 0) / shieldMax));
    var broken = hpRatio <= 0;
    // 血量越低罩越暗、闪烁越不稳；受击瞬间整罩一闪
    var flicker = hpRatio < 0.3 && !broken ? (0.55 + 0.45 * Math.abs(Math.sin(t * 13))) : 1;
    var pulse = (0.85 + 0.15 * Math.sin(t * 2.2)) * (0.35 + 0.65 * hpRatio) * flicker
      + (state.shieldFlash > 0 ? state.shieldFlash * 1.6 : 0);
    // 罩外压暗（夜里诡物在圈外先露眼睛）
    if (nb > 0.03) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, C.WORLD_W, C.WORLD_H);
      ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(2,4,12,' + (nb * 0.34) + ')';
      ctx.fill();
      ctx.restore();
    }
    // 罩内微光
    var g = ctx.createRadialGradient(C.CORE_X, C.CORE_Y, R * 0.2, C.CORE_X, C.CORE_Y, R);
    g.addColorStop(0, 'rgba(' + rgb + ',0)');
    g.addColorStop(0.82, 'rgba(' + rgb + ',' + ((0.03 + nb * 0.05) * pulse) + ')');
    g.addColorStop(1, 'rgba(' + rgb + ',' + ((0.10 + nb * 0.16) * pulse) + ')');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();
    // 罩缘光圈
    ctx.strokeStyle = 'rgba(' + rgb + ',' + ((0.35 + nb * 0.45) * pulse) + ')';
    ctx.lineWidth = tier === 2 ? 3 : 2.2;
    ctx.beginPath();
    ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 罩缘流光（一段亮弧绕罩流动）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.55 + nb * 0.35) + ')';
    ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, t * 0.55, t * 0.55 + 0.85);
    ctx.stroke();
    // 第二道反向流光 + 外圈辉光晕
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.28 + nb * 0.3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(C.CORE_X, C.CORE_Y, R + 3, (R + 3) * 0.94, 0, -t * 0.38 + 2.4, -t * 0.38 + 3.0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.10 + nb * 0.14) * pulse + ')';
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 流转符文刻度（罩破后只剩残缺刻度）
    ctx.strokeStyle = 'rgba(' + rgb + ',' + ((0.5 + nb * 0.4) * (broken ? 0.25 : 1)) + ')';
    ctx.lineWidth = 2;
    var n = tier === 2 ? 36 : 24, i, a;
    for (i = 0; i < n; i++) {
      if (broken && i % 3 !== 0) continue;
      a = i / n * Math.PI * 2 + t * 0.12;
      ctx.beginPath();
      ctx.moveTo(C.CORE_X + Math.cos(a) * (R - 5), C.CORE_Y + Math.sin(a) * (R - 5) * 0.94);
      ctx.lineTo(C.CORE_X + Math.cos(a) * (R + 4), C.CORE_Y + Math.sin(a) * (R + 4) * 0.94);
      ctx.stroke();
    }
    // 裂纹：血量 <70% 开始出现，越低越多越长（确定性角度，不闪烁）
    if (!broken && hpRatio < 0.7) {
      var crackN = hpRatio < 0.25 ? 14 : (hpRatio < 0.45 ? 9 : 5);
      ctx.save();
      ctx.strokeStyle = 'rgba(230,245,255,' + (0.35 + (0.7 - hpRatio) * 0.8) + ')';
      ctx.lineWidth = 1.4;
      for (i = 0; i < crackN; i++) {
        a = i * 2.39996 + 0.7;                       // 黄金角散布
        var len = 14 + ((i * 37) % 22) + (0.7 - hpRatio) * 36;
        var x0 = C.CORE_X + Math.cos(a) * R, y0 = C.CORE_Y + Math.sin(a) * R * 0.94;
        var x1 = C.CORE_X + Math.cos(a + 0.05) * (R - len), y1 = C.CORE_Y + Math.sin(a + 0.05) * (R - len) * 0.94;
        var x2 = C.CORE_X + Math.cos(a - 0.04) * (R - len * 0.55), y2 = C.CORE_Y + Math.sin(a - 0.04) * (R - len * 0.55) * 0.94;
        ctx.beginPath();
        ctx.moveTo(x0, y0); ctx.lineTo(x2, y2); ctx.lineTo(x1, y1);
        ctx.moveTo(x2, y2);
        ctx.lineTo(C.CORE_X + Math.cos(a + 0.16) * (R - len * 0.8), C.CORE_Y + Math.sin(a + 0.16) * (R - len * 0.8) * 0.94);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 撞罩涟漪：撞击点扩散的亮弧
    if (state.shieldFx && state.shieldFx.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (i = 0; i < state.shieldFx.length; i++) {
        var fx = state.shieldFx[i];
        var p = 1 - Math.max(0, fx.life) / fx.max;
        ctx.strokeStyle = 'rgba(190,230,255,' + ((1 - p) * 0.85) + ')';
        ctx.lineWidth = 3.5 * (1 - p) + 1;
        var spread = 0.12 + p * 0.55;
        ctx.beginPath();
        ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, fx.angle - spread, fx.angle + spread);
        ctx.stroke();
        var hx = C.CORE_X + Math.cos(fx.angle) * R, hy = C.CORE_Y + Math.sin(fx.angle) * R * 0.94;
        ctx.fillStyle = 'rgba(255,240,200,' + ((1 - p) * 0.9) + ')';
        ctx.beginPath(); ctx.arc(hx, hy, 4 + p * 10, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      ctx.lineCap = 'butt';
    }
    // 罩顶血量标签（夜里/掉血时显示，与 HUD 数字一致）
    if (nb > 0.05 || hpRatio < 1) {
      var label = broken ? '庇护罩 已破' :
        '庇护罩 ' + Math.ceil(state.shieldHp) + '/' + shieldMax;
      ctx.font = '600 11px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      var ly = C.CORE_Y - R * 0.94 - 10;
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillText(label, C.CORE_X + 1, ly + 1);
      ctx.fillStyle = broken ? '#ff9a80' : (hpRatio < 0.3 ? '#ffb09e' : '#bfe6ff');
      ctx.fillText(label, C.CORE_X, ly);
    }
    // 罩破：残片弧段 + 警示字
    if (broken && nb > 0.05) {
      ctx.save();
      ctx.strokeStyle = 'rgba(' + rgb + ',0.28)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([26, 34]);
      ctx.lineDashOffset = t * 18;
      ctx.beginPath();
      ctx.ellipse(C.CORE_X, C.CORE_Y, R, R * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  },

  // 地面光池：诡火/火脉阵眼/提灯的暖光（夜里唯一暖光源）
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
        this._glow(ctx, b.x, b.y, 80, '90,180,255', 0.08 + nb * 0.18);   // 火脉幽蓝
      }
    }
    this._glow(ctx, state.player.x, state.player.y, 84, '255,180,90', 0.04 + nb * 0.12);
    ctx.restore();
  },

  // 白天槽位提示 + 选中建造时的可放置脉冲
  drawSlots: function (ctx, state) {
    if (state.phase !== 'day') return;
    var C = DL.CONFIG, t = state.time;
    for (var s = 0; s < C.SLOT_COUNT; s++) {
      if (this.buildingAtSlot(state, s)) continue;
      var p = this.slotPos(s);
      if (state.buildSel) {
        var pulse = 0.55 + 0.35 * Math.sin(t * 5 + s);
        ctx.fillStyle = 'rgba(255,200,110,0.08)';
        ctx.beginPath(); ctx.arc(p.x, p.y, 17, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,206,120,' + pulse + ')';
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(p.x, p.y, 18, 0, Math.PI * 2); ctx.stroke();
        // 加号
        ctx.strokeStyle = 'rgba(255,220,160,' + pulse + ')';
        ctx.beginPath();
        ctx.moveTo(p.x - 5, p.y); ctx.lineTo(p.x + 5, p.y);
        ctx.moveTo(p.x, p.y - 5); ctx.lineTo(p.x, p.y + 5);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(220,215,200,0.16)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 5]);
        ctx.beginPath(); ctx.arc(p.x, p.y, 15, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  },

  // 建筑 + 诡火祭坛本体（古代玄幻：箭塔 / 拒马土墙 / 火脉阵眼 / 石圈篝火）
  draw: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, nb = state.nightBlend || 0, i;
    // ---- 火脉管线：祭坛 → 各火脉阵眼（幽蓝光纹贴地）----
    for (i = 0; i < state.buildings.length; i++) {
      var gb = state.buildings[i];
      if (gb.type !== 'gen') continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(63,167,255,' + (0.25 + nb * 0.4 + 0.12 * Math.sin(t * 4)) + ')';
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

    // ---- 建筑 ----
    for (i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + 9, 18, 6, 0, 0, Math.PI * 2); ctx.fill();

      if (b.type === 'tower') {
        // 箭塔：木台 + 四角桩 + 尖顶棚 + 床弩
        ctx.fillStyle = '#6b4a2f';
        ctx.fillRect(b.x - 14, b.y - 12, 28, 24);
        ctx.strokeStyle = '#43301e'; ctx.lineWidth = 1.6;
        ctx.strokeRect(b.x - 14, b.y - 12, 28, 24);
        ctx.strokeStyle = 'rgba(40,26,14,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(b.x - 14, b.y - 4); ctx.lineTo(b.x + 14, b.y - 4);
        ctx.moveTo(b.x - 14, b.y + 4); ctx.lineTo(b.x + 14, b.y + 4);
        ctx.stroke();
        var corners = [[-14, -12], [14, -12], [-14, 12], [14, 12]];
        ctx.fillStyle = '#4a3421';
        for (var q = 0; q < 4; q++) {
          ctx.beginPath(); ctx.arc(b.x + corners[q][0], b.y + corners[q][1], 3, 0, Math.PI * 2); ctx.fill();
        }
        // 尖顶（俯视菱形茅草顶）
        ctx.fillStyle = '#7a6238';
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 17); ctx.lineTo(b.x + 15, b.y); ctx.lineTo(b.x, b.y + 17); ctx.lineTo(b.x - 15, b.y);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#93794a';
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 17); ctx.lineTo(b.x + 15, b.y); ctx.lineTo(b.x, b.y);
        ctx.closePath(); ctx.fill();
        // 床弩（朝向目标）
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.strokeStyle = '#2e2013'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(19, 0); ctx.stroke();
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(15, -7); ctx.quadraticCurveTo(20, 0, 15, 7);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(237,230,214,0.85)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(15, -7); ctx.lineTo(11, 0); ctx.lineTo(15, 7); ctx.stroke();
        ctx.restore();
        ctx.lineCap = 'butt';
        if (b.flash > 0) {
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          this._glow(ctx, b.x + Math.cos(b.angle) * 20, b.y + Math.sin(b.angle) * 20, 16, '255,200,120', b.flash * 3);
          ctx.restore();
        }
        // 塔顶红旗（迎风）+ 檐下灯笼
        ctx.strokeStyle = '#33261a'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(b.x, b.y - 15); ctx.lineTo(b.x, b.y - 27); ctx.stroke();
        var tw2 = Math.sin(t * 4 + b.slot * 1.7) * 2;
        ctx.fillStyle = '#8e2a24';
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 27);
        ctx.quadraticCurveTo(b.x + 8, b.y - 28 + tw2, b.x + 15, b.y - 24.5 + tw2);
        ctx.quadraticCurveTo(b.x + 8, b.y - 21.5 + tw2, b.x, b.y - 20);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffb45e';
        ctx.beginPath(); ctx.ellipse(b.x - 13, b.y + 13, 3, 3.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#7e2320'; ctx.fillRect(b.x - 15.6, b.y + 8.6, 5.2, 1.8);
      } else if (b.type === 'wall') {
        // 拒马土墙：夯土墙体 + 交叉木桩尖刺朝外
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle + Math.PI / 2);
        ctx.fillStyle = '#5d4a33';
        ctx.fillRect(-19, -6, 38, 12);
        ctx.fillStyle = '#71603f';
        ctx.fillRect(-19, -6, 38, 5);
        ctx.strokeStyle = '#3c2f1e'; ctx.lineWidth = 1.4;
        ctx.strokeRect(-19, -6, 38, 12);
        // 拒马尖桩（朝外一侧，-y 为外）
        ctx.strokeStyle = '#4a3421'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        for (var sp = -2; sp <= 2; sp++) {
          ctx.beginPath();
          ctx.moveTo(sp * 8 - 4, 3); ctx.lineTo(sp * 8 + 3, -13);
          ctx.moveTo(sp * 8 + 4, 3); ctx.lineTo(sp * 8 - 3, -13);
          ctx.stroke();
        }
        // 墙顶积雪
        ctx.fillStyle = 'rgba(226,234,240,0.65)';
        ctx.beginPath(); ctx.ellipse(-9, -5, 8, 2.6, 0.1, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(10, -5, 6.5, 2.2, -0.1, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.lineCap = 'butt';
        // 两端火把（夜里照亮墙外）
        var outA = b.angle;
        [-1, 1].forEach(function (sd) {
          var tx3 = b.x + Math.cos(outA + Math.PI / 2) * 19 * sd + Math.cos(outA) * 4;
          var ty3 = b.y + Math.sin(outA + Math.PI / 2) * 19 * sd + Math.sin(outA) * 4;
          ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.moveTo(tx3, ty3 + 5); ctx.lineTo(tx3, ty3 - 4); ctx.stroke();
          var fl3 = 1 + Math.sin(t * 12 + sd * 2 + b.slot) * 0.2;
          ctx.fillStyle = '#ff8a3d';
          ctx.beginPath(); ctx.ellipse(tx3, ty3 - 7 * fl3, 2.6, 4.2 * fl3, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffe1a0';
          ctx.beginPath(); ctx.ellipse(tx3, ty3 - 6 * fl3, 1.3, 2.4 * fl3, 0, 0, Math.PI * 2); ctx.fill();
        });
      } else if (b.type === 'gen') {
        // 火脉阵眼：石圈 + 幽蓝阵晶 + 流转阵纹
        ctx.fillStyle = '#3c4149';
        ctx.beginPath(); ctx.arc(b.x, b.y, 14, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#5a6068'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.x, b.y, 14, 0, Math.PI * 2); ctx.stroke();
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(t * 0.9);
        ctx.strokeStyle = 'rgba(63,167,255,' + (0.55 + nb * 0.4) + ')';
        ctx.lineWidth = 1.8;
        for (var rn = 0; rn < 6; rn++) {
          var ra = rn / 6 * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ra) * 8, Math.sin(ra) * 8);
          ctx.lineTo(Math.cos(ra) * 12, Math.sin(ra) * 12);
          ctx.stroke();
        }
        ctx.restore();
        var cpr = 4.5 + Math.sin(t * 5) * 0.8;
        ctx.fillStyle = '#9fd4ff';
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - cpr - 3); ctx.lineTo(b.x + cpr, b.y); ctx.lineTo(b.x, b.y + cpr + 3); ctx.lineTo(b.x - cpr, b.y);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#eaf6ff';
        ctx.beginPath(); ctx.arc(b.x, b.y, 2, 0, Math.PI * 2); ctx.fill();
        // 三枚浮空小晶绕阵眼旋转
        for (var oc = 0; oc < 3; oc++) {
          var oa = t * 1.7 + oc / 3 * Math.PI * 2 + b.slot;
          var ox = b.x + Math.cos(oa) * 17, oy = b.y + Math.sin(oa) * 12 - 3 + Math.sin(t * 3 + oc) * 1.6;
          ctx.fillStyle = '#7ec3ff';
          ctx.beginPath();
          ctx.moveTo(ox, oy - 4); ctx.lineTo(ox + 2.4, oy); ctx.lineTo(ox, oy + 4); ctx.lineTo(ox - 2.4, oy);
          ctx.closePath(); ctx.fill();
        }
      }
      // 建筑血条常显；掉血后带数字（满血不标数字防 clutter）
      DL.drawBar(ctx, b.x - 16, b.y - 27, 32, 3.5, b.hp / b.maxHp, '#a8c686',
        b.hp < b.maxHp ? Math.ceil(b.hp) + '/' + b.maxHp : null);
    }

    // ---- 诡火祭坛：石圈 + 柴堆 + 诡火（橙焰蓝芯）+ 诡石 ----
    var cx = C.CORE_X, cy = C.CORE_Y;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.ellipse(cx + 3, cy + 13, 42, 14, 0, 0, Math.PI * 2); ctx.fill();
    // 夯土祭坛台
    ctx.fillStyle = '#4c3d2a';
    ctx.beginPath(); ctx.arc(cx, cy, 37, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6b5636'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, 37, 0, Math.PI * 2); ctx.stroke();
    // 石圈
    for (var si = 0; si < 12; si++) {
      var sa = si / 12 * Math.PI * 2;
      var sx2 = cx + Math.cos(sa) * 29, sy2 = cy + Math.sin(sa) * 29;
      ctx.fillStyle = si % 2 ? '#565d66' : '#454b54';
      ctx.beginPath();
      ctx.ellipse(sx2, sy2, 6.5, 5, sa, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(201,210,214,0.35)';
      ctx.beginPath();
      ctx.ellipse(sx2 - 1.5, sy2 - 1.8, 3, 1.8, sa, 0, Math.PI * 2);
      ctx.fill();
    }
    // 柴堆（交叉圆木）
    ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    for (var li = 0; li < 5; li++) {
      var la = li / 5 * Math.PI + 0.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(la) * -17, cy + Math.sin(la) * -11 + 5);
      ctx.lineTo(cx + Math.cos(la) * 17, cy + Math.sin(la) * 11 + 5);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    // 诡石（祭坛四角红晶）
    for (var gi = 0; gi < 4; gi++) {
      var ga = gi / 4 * Math.PI * 2 + Math.PI / 4;
      var gx = cx + Math.cos(ga) * 33, gy = cy + Math.sin(ga) * 33;
      ctx.fillStyle = '#c9332e';
      ctx.beginPath();
      ctx.moveTo(gx, gy - 6); ctx.lineTo(gx + 3.6, gy); ctx.lineTo(gx, gy + 5); ctx.lineTo(gx - 3.6, gy);
      ctx.closePath(); ctx.fill();
    }
    // 火焰：三层火舌（外橙 / 中金 / 芯蓝白），随时间摇曳
    var hpRatio = Math.max(0.25, state.coreHp / state.coreMax);
    var flick = 0.86 + 0.14 * Math.sin(t * 11) + 0.07 * Math.sin(t * 23 + 1.7);
    var fh = 34 * hpRatio * flick;
    var sway = Math.sin(t * 3.1) * 3;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var layers = [
      ['rgba(255,110,40,0.75)', 15, 1.0],
      ['rgba(255,170,60,0.85)', 10.5, 0.78],
      ['rgba(255,225,160,0.95)', 6.5, 0.55],
      ['rgba(140,210,255,0.8)', 3.6, 0.34]
    ];
    for (var fi = 0; fi < layers.length; fi++) {
      var L = layers[fi], w = L[1] * hpRatio, h = fh * L[2];
      ctx.fillStyle = L[0];
      ctx.beginPath();
      ctx.moveTo(cx - w, cy + 6);
      ctx.quadraticCurveTo(cx - w * 0.7, cy - h * 0.45, cx + sway * L[2], cy - h);
      ctx.quadraticCurveTo(cx + w * 0.7, cy - h * 0.45, cx + w, cy + 6);
      ctx.quadraticCurveTo(cx, cy + 10, cx - w, cy + 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // 火星上飘
    ctx.fillStyle = 'rgba(255,180,90,0.9)';
    for (var ei = 0; ei < 7; ei++) {
      var ep = (t * 0.35 + ei / 7) % 1;
      var ex = cx + Math.sin(ei * 9.3 + t * 2) * (4 + ep * 9);
      var ey = cy - 8 - ep * 44;
      ctx.globalAlpha = (1 - ep) * 0.9;
      ctx.beginPath(); ctx.arc(ex, ey, 1.6 - ep, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
};
