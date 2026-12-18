// base.js —— 庇护所核心、建筑槽位、建造/修复、哨戒塔开火、灯光渲染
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
      DL.UI.toast(state, '资源不足：' + cfg.name + ' 需要 ' + c.wood + ' 木 / ' + c.stone + ' 石' + (c.scrap ? ' / ' + c.scrap + ' 铁' : ''));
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
    DL.UI.toast(state, '已建造：' + cfg.name);
    return true;
  },

  // 修复核心：白天可用，消耗资源换核心血量
  repairCore: function (state) {
    if (state.phase !== 'day') return false;
    var cfg = DL.CONFIG.BUILD.repair;
    if (state.coreHp >= state.coreMax) {
      DL.Audio.deny();
      DL.UI.toast(state, '核心完好，无需修复');
      return false;
    }
    var c = this.cost(state, 'repair');
    if (!this.canAfford(state, c)) {
      DL.Audio.deny();
      DL.UI.toast(state, '资源不足：修复核心需要 ' + c.wood + ' 木 / ' + c.stone + ' 石');
      return false;
    }
    this.pay(state, c);
    state.coreHp = Math.min(state.coreMax, state.coreHp + cfg.heal);
    DL.Audio.build();
    DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 46, '+' + cfg.heal + ' 核心', '#7fd0ff');
    DL.UI.toast(state, '核心已修复 +' + cfg.heal);
    return true;
  },

  // 哨戒塔当前有效属性（发电机加成 + 灰烬被动 + 牺牲全局加成）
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

  // 地面光池：核心/发电机/玩家的暖光（夜晚最明显）
  drawLights: function (ctx, state) {
    var C = DL.CONFIG, nb = state.nightBlend || 0, i;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this._glow(ctx, C.CORE_X, C.CORE_Y, 170, '255,186,110', 0.10 + nb * 0.30);
    for (i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      if (b.type === 'gen') {
        this._glow(ctx, b.x, b.y, 96, '255,170,90', 0.10 + nb * 0.20);
      }
    }
    this._glow(ctx, state.player.x, state.player.y, 84, '140,220,255', 0.04 + nb * 0.12);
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

  // 建筑 + 核心本体
  draw: function (ctx, state) {
    var C = DL.CONFIG, t = state.time, nb = state.nightBlend || 0, i;
    // ---- 建筑 ----
    for (i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + 8, 17, 6, 0, 0, Math.PI * 2); ctx.fill();

      if (b.type === 'tower') {
        ctx.fillStyle = '#20262f';
        ctx.beginPath(); ctx.arc(b.x, b.y, 15, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#5c6a80'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.x, b.y, 15, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#303847';
        ctx.beginPath(); ctx.arc(b.x, b.y, 10, 0, Math.PI * 2); ctx.fill();
        // 炮管
        ctx.strokeStyle = '#c9d2df'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(b.angle) * 4, b.y + Math.sin(b.angle) * 4);
        ctx.lineTo(b.x + Math.cos(b.angle) * 19, b.y + Math.sin(b.angle) * 19);
        ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.fillStyle = '#e0a45c';
        ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2); ctx.fill();
        if (b.flash > 0) {
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          this._glow(ctx, b.x + Math.cos(b.angle) * 20, b.y + Math.sin(b.angle) * 20, 22, '255,205,120', b.flash * 4);
          ctx.restore();
        }
      } else if (b.type === 'wall') {
        // 沙袋路障：沿切线方向排布的 3 个沙袋
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle + Math.PI / 2);
        ctx.fillStyle = '#5c5142';
        ctx.strokeStyle = '#3a3228';
        ctx.lineWidth = 1.5;
        var bags = [[-11, -4], [0, -5], [11, -4], [-5, 4], [5, 4]];
        for (var q = 0; q < bags.length; q++) {
          ctx.beginPath();
          ctx.ellipse(bags[q][0], bags[q][1], 7, 4, 0, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,220,170,0.12)';
        ctx.beginPath(); ctx.ellipse(-6, -6, 5, 2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (b.type === 'gen') {
        ctx.fillStyle = '#262d38';
        ctx.fillRect(b.x - 12, b.y - 11, 24, 22);
        ctx.strokeStyle = '#6a778c'; ctx.lineWidth = 1.5;
        ctx.strokeRect(b.x - 12, b.y - 11, 24, 22);
        // 线圈脉冲
        var pr = 4 + (Math.sin(t * 6) * 0.5 + 0.5) * 6;
        ctx.strokeStyle = 'rgba(255,190,100,' + (0.55 + 0.3 * Math.sin(t * 6)) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.x, b.y, pr, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#e0a45c';
        ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, Math.PI * 2); ctx.fill();
      }
      // 血条（受损时显示）
      if (b.hp < b.maxHp) {
        DL.drawBar(ctx, b.x - 14, b.y - 24, 28, 3, b.hp / b.maxHp, '#8fd18f');
      }
    }

    // ---- 核心 ----
    var cx = C.CORE_X, cy = C.CORE_Y;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.ellipse(cx + 3, cy + 12, 40, 14, 0, 0, Math.PI * 2); ctx.fill();

    // 外环基座
    ctx.fillStyle = '#1c222c';
    ctx.beginPath(); ctx.arc(cx, cy, 36, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6b5a3a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, 36, 0, Math.PI * 2); ctx.stroke();
    // 刻度环
    ctx.strokeStyle = 'rgba(255,206,120,0.5)'; ctx.lineWidth = 2;
    for (var k = 0; k < 8; k++) {
      var ang = k / 8 * Math.PI * 2 + t * 0.25;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 29, cy + Math.sin(ang) * 29);
      ctx.lineTo(cx + Math.cos(ang) * 34, cy + Math.sin(ang) * 34);
      ctx.stroke();
    }
    // 六边形反应芯
    ctx.beginPath();
    for (var h = 0; h < 6; h++) {
      var ha = h / 6 * Math.PI * 2 - Math.PI / 2;
      var hx = cx + Math.cos(ha) * 23, hy = cy + Math.sin(ha) * 23;
      if (h === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fillStyle = '#243040'; ctx.fill();
    ctx.strokeStyle = '#ffcf7a'; ctx.lineWidth = 2; ctx.stroke();
    // 脉动灯芯
    var pulse = 0.72 + 0.28 * Math.sin(t * 3.2);
    var coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 14);
    coreGrad.addColorStop(0, 'rgba(255,244,214,' + pulse + ')');
    coreGrad.addColorStop(0.5, 'rgba(255,196,104,' + (pulse * 0.85) + ')');
    coreGrad.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();

    // 夜晚：旋转探照光束
    if (nb > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.55);
      var beam = ctx.createLinearGradient(0, 0, 330, 0);
      beam.addColorStop(0, 'rgba(255,206,120,' + (0.30 * nb) + ')');
      beam.addColorStop(0.6, 'rgba(255,206,120,' + (0.07 * nb) + ')');
      beam.addColorStop(1, 'rgba(255,206,120,0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 330, -0.20, 0.20);
      ctx.closePath();
      ctx.fill();
      // 对称的第二束（心形扫光）
      ctx.rotate(Math.PI);
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 250, -0.14, 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
};
