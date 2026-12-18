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
    id: 'ash', name: '灰烬', role: '铸火匠', img: 'assets/portrait_ash.jpg',
    bg: '荒原上最后一个会刻火脉阵纹的人。三年前诡火将熄，是他割开手掌以血续阵，把火重新点亮——从那以后，没人见他摘下那双焦黑的皮手套。',
    quote: '“火不能灭。火灭了，人就散了。”',
    highlight: '诡潮压境那一夜，他把所有人推出祭坛，反手落下石门，独自守在阵眼旁，把火脉催到极限。天亮时，人们看见满营灯火，也看见他靠在祭坛边，手还按在阵纹上。',
    tier1: { buildDiscount: 0.15 },
    tier2: { buildDiscount: 0.15, towerDmg: 0.25 },
    t1Text: '建造与添薪消耗 -15%',
    t2Text: '建造与添薪消耗 -15%，箭塔伤害 +25%'
  },
  {
    id: 'lin', name: '阿篱', role: '荒原猎户', img: 'assets/portrait_lin.jpg',
    bg: '常年独行于朔风荒原，记得每一条死路和每一口还没冻透的井。她不爱说话，但每次回来，背篓总是满的，箭壶总是空的。',
    quote: '“荒原不认路，我认。”',
    highlight: '雾峡崩塌那一夜，她把最后一张手绘舆图塞进你怀里，转身射断了吊桥的绳索。她说，路她记住了，让后面的人别再走错。',
    tier1: { moveMul: 1.15, gatherMul: 1.30 },
    tier2: { moveMul: 1.15, gatherMul: 1.55, playerDmg: 8 },
    t1Text: '移动速度 +15%，采集速度 +30%',
    t2Text: '移动 +15%，采集 +55%，个人伤害 +8'
  },
  {
    id: 'mo', name: '默翁', role: '游方医者', img: 'assets/portrait_mo.jpg',
    bg: '话很少的老医者，药箱比命还重。营地里每个孩子的名字他都能叫出来，每道伤疤的来历也记得——只是他自己的来历，从没人问得出来。',
    quote: '“少说两句，多活两年。”',
    highlight: '最后一丸续命丹，他喂进了一个陌生孩子的嘴里。药箱空了，他靠在篝火边合上眼，像是终于可以歇一歇。',
    tier1: { dawnHeal: 15 },
    tier2: { dawnHeal: 30, coreMaxGain: 25 },
    t1Text: '每次黎明诡火额外恢复 15',
    t2Text: '每次黎明额外恢复 30，诡火上限 +25'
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

  // 燃命：角色自愿以命续火，换来永久大增益（+8 全体伤害、+25 诡火上限并回满）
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

// 绘制玩家（俯视角领主：黑蓝长袍 + 发冠 + 提灯暖光）
DL.drawPlayer = function (ctx, p, state) {
  // 影子
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 9, 13, 5, 0, 0, Math.PI * 2); ctx.fill();

  // 夜晚提灯光锥（加色）
  if (state && state.nightBlend > 0.05) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.faceY, p.faceX));
    var fg = ctx.createLinearGradient(0, 0, 125, 0);
    fg.addColorStop(0, 'rgba(255,180,90,' + (0.22 * state.nightBlend) + ')');
    fg.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 125, -0.32, 0.32); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // 脚环
  ctx.strokeStyle = 'rgba(232,179,75,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.stroke();

  // 林夜：破损深色斗篷（暗红破边）拖尾
  var backA = Math.atan2(-p.faceY, -p.faceX);
  ctx.fillStyle = '#241a1e';
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.arc(p.x, p.y, 15, backA - 0.85, backA + 0.85);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(150,45,40,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, 15, backA - 0.85, backA + 0.85); ctx.stroke();
  // 皮甲身体
  var g = ctx.createRadialGradient(p.x - 4, p.y - 4, 1, p.x, p.y, 11);
  g.addColorStop(0, '#4a3a2c');
  g.addColorStop(1, '#1c1410');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.5)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(p.x, p.y, 8.5, 0, Math.PI * 2); ctx.stroke();
  // 头：黑金挑染碎发
  ctx.fillStyle = '#e8c39a';
  ctx.beginPath(); ctx.arc(p.x + p.faceX * 4, p.y + p.faceY * 4, 4.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#191410';
  ctx.beginPath(); ctx.arc(p.x + p.faceX * 2.5, p.y + p.faceY * 2.5 - 1.6, 4.4, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillStyle = '#d8b878';
  ctx.beginPath(); ctx.arc(p.x + p.faceX * 5.5 + 2.4, p.y + p.faceY * 5.5 - 2.6, 1.9, 0, Math.PI * 2); ctx.fill();
  // 火把（朝向前侧，火焰摇曳）
  var tx = p.x + p.faceX * 14 - p.faceY * 6, ty = p.y + p.faceY * 14 + p.faceX * 6;
  ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(p.x + p.faceX * 7, p.y + p.faceY * 7); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.lineCap = 'butt';
  var ft = state ? state.time : 0;
  var fl = 1 + Math.sin(ft * 13) * 0.18;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  var tg = ctx.createRadialGradient(tx, ty - 3, 0, tx, ty - 3, 20);
  tg.addColorStop(0, 'rgba(255,190,100,0.75)'); tg.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = tg; ctx.fillRect(tx - 20, ty - 23, 40, 40);
  ctx.fillStyle = '#ff8a3d';
  ctx.beginPath(); ctx.ellipse(tx, ty - 4 * fl, 3.4, 5.6 * fl, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe1a0';
  ctx.beginPath(); ctx.ellipse(tx, ty - 3 * fl, 1.8, 3.4 * fl, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // 头顶名字
  ctx.font = '700 11px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(6,9,15,0.62)';
  ctx.beginPath(); ctx.roundRect(p.x - 19, p.y - 34, 38, 15, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.7)'; ctx.lineWidth = 0.8; ctx.stroke();
  ctx.fillStyle = '#ffe9bd'; ctx.fillText('林夜', p.x, p.y - 23);
};
