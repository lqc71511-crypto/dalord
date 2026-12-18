// characters.js —— 玩家 + 群像角色（收集 / 被动加成 / 强化 / 牺牲高光）
window.DL = window.DL || {};

// 玩家角色
DL.createPlayer = function () {
  var C = DL.CONFIG;
  return {
    x: C.CORE_X,
    y: C.CORE_Y + 78,
    hp: 100,
    maxHp: 100,
    atkCd: 0,
    faceX: 0,
    faceY: -1,
    flash: 0          // 攻击闪光计时（表现用）
  };
};

// 群像角色：每个都有背景、口头禅、以及「若赴死」的牺牲高光
// tier1 = 在队被动；tier2 = 强化后的被动（覆盖 tier1）
DL.CHARACTERS = [
  {
    id: 'ash', name: '灰烬', role: '工程师', img: 'assets/portrait_ash.jpg',
    bg: '庇护所的第一任工程师。三年前核心第一次熄灭，是他用备用线圈把它重新点亮——从那以后，没人见他摘过手套。',
    quote: '“灯不能灭。灯灭了，人就散了。”',
    highlight: '核心过载那一夜，他把所有人推出机房，反锁了门，用最后三分钟把输出拨到极限。天亮时，人们看见灯火通明，也看见他靠在电闸上，手还按着开关。',
    tier1: { buildDiscount: 0.15 },
    tier2: { buildDiscount: 0.15, towerDmg: 0.25 },
    t1Text: '建造与修复消耗 -15%',
    t2Text: '建造与修复消耗 -15%，哨戒塔伤害 +25%'
  },
  {
    id: 'lin', name: '林', role: '斥候', img: 'assets/portrait_lin.jpg',
    bg: '常年独行于永夜废土，记得每一条死路和每一口还能喝的水井。她不爱说话，但每次回来，背篓总是满的。',
    quote: '“废土不认路，我认。”',
    highlight: '塌陷的地铁隧道里，她把最后一张手绘地图塞进你怀里，转身去引爆了承重柱。她说，路她记住了，让后面的人别再走错。',
    tier1: { moveMul: 1.15, gatherMul: 1.30 },
    tier2: { moveMul: 1.15, gatherMul: 1.55, playerDmg: 8 },
    t1Text: '移动速度 +15%，采集速度 +30%',
    t2Text: '移动 +15%，采集 +55%，个人伤害 +8'
  },
  {
    id: 'mo', name: '默', role: '医师', img: 'assets/portrait_mo.jpg',
    bg: '话很少的老医师，药箱比命还重。庇护所里每个孩子的名字他都能叫出来，每道伤疤的来历也记得。',
    quote: '“少说两句，多活两年。”',
    highlight: '最后一支血浆，他推进了一个陌生孩子的血管。药箱空了，他靠在墙边合上眼，像是终于可以歇一歇。',
    tier1: { dawnHeal: 15 },
    tier2: { dawnHeal: 30, coreMaxGain: 25 },
    t1Text: '每次黎明核心额外恢复 15',
    t2Text: '每次黎明额外恢复 30，核心上限 +25'
  }
];

DL.Heroes = {
  def: function (id) {
    for (var i = 0; i < DL.CHARACTERS.length; i++) {
      if (DL.CHARACTERS[i].id === id) return DL.CHARACTERS[i];
    }
    return null;
  },

  has: function (state, id) {
    for (var i = 0; i < state.heroes.length; i++) {
      if (state.heroes[i].id === id) return true;
    }
    return false;
  },

  // 汇总所有在队角色的当前被动
  buffs: function (state) {
    var b = {
      buildDiscount: 0, towerDmg: 0, moveMul: 1, gatherMul: 1,
      dawnHeal: 0, playerDmg: 0
    };
    for (var i = 0; i < state.heroes.length; i++) {
      var h = state.heroes[i];
      var t = h.strengthened ? this.def(h.id).tier2 : this.def(h.id).tier1;
      b.buildDiscount += t.buildDiscount || 0;
      b.towerDmg += t.towerDmg || 0;
      b.moveMul *= t.moveMul || 1;
      b.gatherMul *= t.gatherMul || 1;
      b.dawnHeal += t.dawnHeal || 0;
      b.playerDmg += t.playerDmg || 0;
    }
    return b;
  },

  // 当天是否有角色事件（招募 / 抉择）
  eventForDay: function (state) {
    var plan = {
      2: { kind: 'recruit', id: 'ash' },
      3: { kind: 'choice',  id: 'ash' },
      4: { kind: 'recruit', id: 'lin' },
      5: { kind: 'choice',  id: 'lin' },
      6: { kind: 'recruit', id: 'mo' },
      7: { kind: 'choice',  id: 'mo' }
    };
    var p = plan[state.day];
    if (!p) return null;
    var info = this.def(p.id);
    if (!info) return null;
    var inTeam = this.has(state, p.id);
    if (p.kind === 'recruit' && (inTeam || state.lost.indexOf(p.id) >= 0)) return null;
    if (p.kind === 'choice' && !inTeam) return null;
    return { kind: p.kind, info: info };
  },

  // 招募：消耗 20 木 / 10 石
  recruit: function (state, id) {
    if (state.wood < 20 || state.stone < 10) return false;
    state.wood -= 20;
    state.stone -= 10;
    state.heroes.push({ id: id, strengthened: false });
    return true;
  },

  // 强化：消耗 15 木 / 15 石，该角色被动升级到 tier2
  strengthen: function (state, id) {
    if (state.wood < 15 || state.stone < 15) return false;
    for (var i = 0; i < state.heroes.length; i++) {
      if (state.heroes[i].id === id && !state.heroes[i].strengthened) {
        state.wood -= 15;
        state.stone -= 15;
        state.heroes[i].strengthened = true;
        var t2 = this.def(id).tier2;
        if (t2.coreMaxGain) {
          state.coreMax += t2.coreMaxGain;
          state.coreHp += t2.coreMaxGain;
        }
        return true;
      }
    }
    return false;
  },

  // 牺牲：角色离队，换来永久大增益（+8 全体伤害、+25 核心上限并回满）
  sacrifice: function (state, id) {
    var idx = -1;
    for (var i = 0; i < state.heroes.length; i++) {
      if (state.heroes[i].id === id) { idx = i; break; }
    }
    if (idx < 0) return false;
    state.heroes.splice(idx, 1);
    state.lost.push(id);
    state.dmgBonus += 8;
    state.coreMax += 25;
    state.coreHp = state.coreMax;
    return true;
  }
};

// 通用血条（敌方 / 建筑复用）
DL.drawBar = function (ctx, x, y, w, h, ratio, color) {
  ratio = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = 'rgba(6,10,16,0.75)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * ratio, h);
};

// 绘制玩家（俯视角幸存者：身影 + 手电光锥）
DL.drawPlayer = function (ctx, p, state) {
  // 影子
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 9, 13, 5, 0, 0, Math.PI * 2); ctx.fill();

  // 夜晚手电光锥（加色）
  if (state && state.nightBlend > 0.05) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.faceY, p.faceX));
    var fg = ctx.createLinearGradient(0, 0, 125, 0);
    fg.addColorStop(0, 'rgba(150,225,255,' + (0.20 * state.nightBlend) + ')');
    fg.addColorStop(1, 'rgba(150,225,255,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 125, -0.32, 0.32); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // 脚环
  ctx.strokeStyle = 'rgba(127,224,234,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.stroke();

  // 身体（深色外套）
  var g = ctx.createRadialGradient(p.x - 4, p.y - 4, 1, p.x, p.y, 11);
  g.addColorStop(0, '#31505c');
  g.addColorStop(1, '#152229');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2); ctx.fill();

  // 兜帽 / 朝向
  ctx.fillStyle = '#c2eaef';
  ctx.beginPath(); ctx.arc(p.x + p.faceX * 5, p.y + p.faceY * 5, 4.2, 0, Math.PI * 2); ctx.fill();
};
