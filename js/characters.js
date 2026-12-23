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
    // v10.5：精进/燃命不再按天固定弹窗（更不会在护罩破时强弹），
    // 改由玩家点诡火祭坛「居民」面板自愿选择；此处只保留流民投奔招募事件。
    var plan = {
      2: { kind: 'recruit', id: 'ash' },
      4: { kind: 'recruit', id: 'lin' },
      6: { kind: 'recruit', id: 'mo' }
    };
    var p = plan[state.day];
    if (!p) return null;
    var info = this.def(p.id);
    if (!info) return null;
    var inTeam = this.has(state, p.id);
    if (p.kind === 'recruit' && (inTeam || state.lost.indexOf(p.id) >= 0)) return null;
    return { kind: p.kind, info: info };
  },

  // 招募：消耗 16 木 / 6 石
  recruit: function (state, id) {
    if (state.wood < 16 || state.stone < 6) return false;
    state.wood -= 16;
    state.stone -= 6;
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
    state.towerDmgBonus = (state.towerDmgBonus || 0) + DL.CONFIG.SACRIFICE_TOWER_DMG;
    state.coreMax += 25;
    state.coreHp = state.coreMax;
    return true;
  }
};

// 通用血条（敌方 / 建筑复用）：带描边，低血自动转红，可带数字标签
DL.drawBar = function (ctx, x, y, w, h, ratio, color, label) {
  ratio = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = 'rgba(23,17,11,0.92)'; // v24 墨边血条
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = ratio < 0.3 ? '#ff6a52' : color;
  ctx.fillRect(x, y, Math.max(0, w * ratio), h);
  if (label) {
    ctx.font = '600 9.5px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(label, x + w / 2 + 1, y - 3);
    ctx.fillStyle = ratio < 0.3 ? '#ffb09e' : '#e8f0f9';
    ctx.fillText(label, x + w / 2, y - 4);
  }
};

// 绘制玩家：林夜（22岁，黑金挑染碎发 + 耳环 + 破损深色斗篷暗红破边
// + 皮甲束带 + 火把）。3/4 俯视小人，朝向随移动方向，走路摆臂摆腿、
// 斗篷飘动；夜里火把光锥照亮前方。
DL.drawPlayer = function (ctx, p, state) {
  var t = state ? state.time : 0;
  var moving = p.state === 'walk'; // 单一事实源 player.state
  var gathering = p.state === 'gather';
  var swing = moving ? Math.sin(t * 11) : Math.sin(t * 2.2) * 0.25;
  var bob = moving ? Math.abs(Math.sin(t * 11)) * 1.6 : Math.sin(t * 2.2) * 0.5;
  var faceA = Math.atan2(p.faceY, p.faceX);
  var flip = p.faceX < -0.15 ? -1 : 1;   // 朝左时镜像，火把手不穿模

  // 影子 + 脚下金环（领主标记，收细不抢戏）
  if (DL.Paper) DL.Paper.contact(ctx, p.x, p.y + 14, 15, 0.45); // v24 立牌接触影
  ctx.strokeStyle = 'rgba(232,179,75,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 12, 13, 5, 0, 0, Math.PI * 2); ctx.stroke();

  // 夜晚火把光锥（加色，朝向前方）
  if (state && state.nightBlend > 0.05) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(p.x, p.y - 6);
    ctx.rotate(faceA);
    var fg = ctx.createLinearGradient(0, 0, 135, 0);
    fg.addColorStop(0, 'rgba(255,180,90,' + (0.24 * state.nightBlend) + ')');
    fg.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 135, -0.34, 0.34); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // v26.2 林夜 AI 精灵（Evan 脸模参考、与诡物同画风）：直立 billboard，翻转+走路浮动+纸片摇摆
  if (DL.HeroSprite) {
    if (!DL._heroImg) { DL._heroImg = new Image(); DL._heroImg.onload = function () { DL._heroReady = 1; }; DL._heroImg.src = DL.HeroSprite; }
    if (DL._heroReady) {
      var hh = 80, hw = hh * DL._heroImg.width / DL._heroImg.height;
      ctx.save();
      ctx.translate(p.x, p.y + 14 - bob); DL.Iso.upright(ctx);
      ctx.rotate(DL.Paper ? DL.Paper.sway(t, 1, moving ? 0.012 : 0.02) : 0);
      ctx.scale(flip, 1);
      if (gathering) ctx.rotate(Math.sin(t * 9) * 0.06); // 采集挥臂感：整体前倾摇摆
      ctx.drawImage(DL._heroImg, -hw / 2, -hh, hw, hh);
      ctx.restore();
      return;
    }
  }

  ctx.save();
  ctx.translate(p.x, p.y - bob); DL.Iso.upright(ctx);
  ctx.rotate(DL.Paper ? DL.Paper.sway(t, 1, moving ? 0.01 : 0.024) : 0); // v24 纸片呼吸摇摆
  ctx.scale(flip * 1.8, 1.8); // 纸片小人：头略大

  // ---- 斗篷：身后飘动，破损下摆锯齿 + 暗红破边 ----
  var flutter = Math.sin(t * (moving ? 9 : 3.4)) * 2.2;
  ctx.fillStyle = '#22181d';
  ctx.beginPath();
  ctx.moveTo(-3, -13);
  ctx.quadraticCurveTo(-15, -8 + flutter * 0.4, -16 - (moving ? 4 : 0), 4 + flutter);
  ctx.lineTo(-12, 6); ctx.lineTo(-13.5, 11); ctx.lineTo(-8, 9);
  ctx.lineTo(-9, 14); ctx.lineTo(-4, 10); ctx.lineTo(-2, 13);
  ctx.quadraticCurveTo(1, 4, 0, -6);
  ctx.closePath(); ctx.fill();
  if (DL.Paper) { DL.Paper.ink(ctx, 2.2); ctx.stroke(); DL.Paper.hatch(ctx, -13, -2, 7, 10, 4, 'rgba(0,0,0,0.55)', 1.4); }
  ctx.strokeStyle = 'rgba(165,48,42,0.9)'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-16 - (moving ? 4 : 0), 4 + flutter);
  ctx.lineTo(-12, 6); ctx.lineTo(-13.5, 11); ctx.lineTo(-8, 9);
  ctx.lineTo(-9, 14); ctx.lineTo(-4, 10);
  ctx.stroke();
  // 斗篷内衬暗红
  ctx.fillStyle = 'rgba(110,32,32,0.55)';
  ctx.beginPath();
  ctx.moveTo(-4, -8);
  ctx.quadraticCurveTo(-11, -2, -11, 7);
  ctx.lineTo(-6, 6); ctx.quadraticCurveTo(-4, 0, -3, -5);
  ctx.closePath(); ctx.fill();

  // ---- 腿与靴（走路交替） ----
  ctx.strokeStyle = '#2c2118'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2.5, 6); ctx.lineTo(-3.5 + swing * 4.5, 13);
  ctx.moveTo(3, 6); ctx.lineTo(4 - swing * 4.5, 13);
  ctx.stroke();
  ctx.fillStyle = '#191008';
  ctx.beginPath(); ctx.ellipse(-3 + swing * 4.5, 14.2, 3.6, 1.9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(4.5 - swing * 4.5, 14.2, 3.6, 1.9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.lineCap = 'butt';

  // ---- 躯干皮甲：收腰、束带交叉、腰带铜扣 ----
  var tg = ctx.createLinearGradient(0, -13, 0, 9);
  tg.addColorStop(0, '#54402c'); tg.addColorStop(0.55, '#3a2b1d'); tg.addColorStop(1, '#241a11');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(-7.5, -12);
  ctx.quadraticCurveTo(0, -15, 7.5, -12);
  ctx.lineTo(6, 5);
  ctx.quadraticCurveTo(0, 8.5, -6, 5);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#17110b'; ctx.lineWidth = 2.8; ctx.stroke(); // v24 粗描边
  if (DL.Paper) DL.Paper.hatch(ctx, 1, -8, 5, 12, 4, 'rgba(23,17,11,0.5)', 1.3);
  // 胸前交叉束带
  ctx.strokeStyle = '#1d130b'; ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-6, -11); ctx.lineTo(5.5, 1);
  ctx.moveTo(6, -11); ctx.lineTo(-5.5, 1);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,205,130,0.35)'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(-6, -12.2); ctx.lineTo(5.5, -0.2); ctx.stroke();
  // 腰带 + 铜扣
  ctx.fillStyle = '#17100a'; ctx.fillRect(-6.2, 3.4, 12.4, 3.2);
  ctx.fillStyle = '#c9973f'; ctx.fillRect(-1.8, 3.9, 3.6, 2.2);
  // 肩甲（双肩，朝外微翘）
  ctx.fillStyle = '#4c3a26';
  ctx.beginPath(); ctx.ellipse(-7.6, -11.5, 4.6, 3.4, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(7.6, -11.5, 4.6, 3.4, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.4)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.ellipse(-7.6, -12.4, 4.2, 2.6, -0.5, Math.PI, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(7.6, -12.4, 4.2, 2.6, 0.5, Math.PI, Math.PI * 2); ctx.stroke();

  // 毛领 + 围巾（荒原防寒，暗红围巾随风）
  ctx.fillStyle = '#3a2e26';
  ctx.beginPath(); ctx.ellipse(0, -12.6, 8.6, 3.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(230,215,190,0.35)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
  ctx.beginPath();
  for (var furI = -4; furI <= 4; furI++) {
    ctx.moveTo(furI * 1.9, -14.6);
    ctx.lineTo(furI * 2.1, -11.8 + Math.abs(furI) * 0.3);
  }
  ctx.stroke(); ctx.lineCap = 'butt';
  ctx.fillStyle = '#7e2a2e';
  ctx.beginPath();
  ctx.moveTo(-3.4, -11.6); ctx.quadraticCurveTo(1, -9.8, 4.6, -11.4);
  ctx.quadraticCurveTo(5.6, -8.6, 3.4, -7.4);
  ctx.quadraticCurveTo(0, -8.8, -3, -8.2);
  ctx.closePath(); ctx.fill();
  var scarfFlut = Math.sin(t * (moving ? 8 : 3)) * 1.6;
  ctx.beginPath();
  ctx.moveTo(-3.2, -10.4);
  ctx.quadraticCurveTo(-8.6, -8 + scarfFlut, -10.4 - (moving ? 3 : 0), -3.4 + scarfFlut);
  ctx.lineTo(-7.4, -2.6 + scarfFlut);
  ctx.quadraticCurveTo(-5.4, -6.4, -2.6, -7.6);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,180,150,0.4)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-3.4, -11.2); ctx.quadraticCurveTo(1, -9.6, 4.4, -11); ctx.stroke();
  // 皮甲铆钉 + 腰侧短刀 + 钱袋
  ctx.fillStyle = '#d8b26a';
  [[-5, -9], [5, -9], [-5.6, -3], [5.6, -3], [0, -6.4]].forEach(function (rv) {
    ctx.beginPath(); ctx.arc(rv[0], rv[1], 0.95, 0, Math.PI * 2); ctx.fill();
  });
  ctx.save(); ctx.rotate(0.42);
  ctx.fillStyle = '#2a1c12'; ctx.fillRect(-9.8, 2.2, 2.7, 8.6);
  ctx.fillStyle = '#c9973f'; ctx.fillRect(-9.8, 2.2, 2.7, 1.5);
  ctx.restore();
  ctx.fillStyle = '#5c4630';
  ctx.beginPath(); ctx.ellipse(6.8, 6.4, 2.7, 3.3, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2e2114'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(4.6, 4.6); ctx.quadraticCurveTo(6.8, 3.4, 8.8, 4.8); ctx.stroke();
  // ---- 左臂（摆动/采集时抬起挥砍） ----
  var armSwing = gathering ? Math.sin(t * 9) * 0.9 : swing * 0.55;
  ctx.strokeStyle = '#33261a'; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-7, -10);
  ctx.lineTo(-10.5, -3 + armSwing * 4);
  ctx.lineTo(-9 + armSwing * 3, 3 + Math.abs(armSwing) * 2);
  ctx.stroke();
  ctx.strokeStyle = '#4c3a26'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-10.2, -2 + armSwing * 4); ctx.lineTo(-9.2 + armSwing * 3, 2.4 + Math.abs(armSwing) * 2); ctx.stroke();
  ctx.fillStyle = '#e8c39a';
  ctx.beginPath(); ctx.arc(-9 + armSwing * 3, 3.6 + Math.abs(armSwing) * 2, 2.3, 0, Math.PI * 2); ctx.fill();

  // ---- 右臂举火把 ----
  ctx.strokeStyle = '#3a2b1d'; ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.moveTo(7, -10);
  ctx.lineTo(12, -6);
  ctx.lineTo(14.5, -11);
  ctx.stroke();
  ctx.fillStyle = '#e8c39a';
  ctx.beginPath(); ctx.arc(14.5, -11, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.lineCap = 'butt';

  // ---- 头：脸 + 黑金挑染碎发 + 耳环 + 鼻钉 ----
  ctx.fillStyle = '#e9bd8f';
  ctx.beginPath(); ctx.ellipse(0.6, -19, 6.6, 7.4, 0, 0, Math.PI * 2); ctx.fill();
  if (DL.Paper) { DL.Paper.ink(ctx, 2); ctx.stroke(); }
  // 下颌阴影
  ctx.fillStyle = 'rgba(160,105,65,0.35)';
  ctx.beginPath(); ctx.ellipse(1.4, -14.6, 4.4, 2.4, 0, 0, Math.PI); ctx.fill();
  // 眼睛（朝前一侧）+ 眉
  ctx.fillStyle = '#241a12';
  ctx.beginPath(); ctx.ellipse(3.7, -19.3, 1.35, 1.85, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff6e8';
  ctx.beginPath(); ctx.arc(4.15, -19.9, 0.45, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#241a12'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(1.8, -22); ctx.lineTo(5.2, -21.6); ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.fillStyle = 'rgba(205,120,85,0.38)';
  ctx.beginPath(); ctx.ellipse(4.9, -16.4, 1.7, 1.15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(130,75,55,0.85)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(2.9, -14.9); ctx.quadraticCurveTo(4.2, -14.4, 5.5, -14.9); ctx.stroke();
  ctx.lineCap = 'butt';
  // 鼻钉（小银点）
  ctx.fillStyle = '#e8f0f4';
  ctx.beginPath(); ctx.arc(5.6, -17.2, 0.75, 0, Math.PI * 2); ctx.fill();
  // 碎发：多层尖刺发束（黑底）
  ctx.fillStyle = '#16110d';
  var spikes = [
    [-6.4, -20, -8.6, -27, -3.4, -24.6], [-4.4, -24, -4.8, -31, -0.6, -26],
    [-0.8, -26, 0.8, -32.5, 3.2, -26.4], [2.6, -26, 6.2, -31, 6.4, -24.4],
    [5.6, -24.6, 9.2, -27.5, 7.6, -20.5], [6.8, -21, 9.6, -20, 7.2, -16.8],
    [-6.8, -21.5, -9.4, -19.5, -6.6, -16.4]
  ];
  for (var si = 0; si < spikes.length; si++) {
    var sp = spikes[si];
    ctx.beginPath();
    ctx.moveTo(sp[0], sp[1]); ctx.lineTo(sp[2], sp[3]); ctx.lineTo(sp[4], sp[5]);
    ctx.closePath(); ctx.fill();
  }
  // 刘海盖额
  ctx.beginPath();
  ctx.moveTo(-6.6, -21.5);
  ctx.quadraticCurveTo(-3, -26.5, 1.5, -26);
  ctx.quadraticCurveTo(6, -25.6, 7.4, -21);
  ctx.lineTo(4.6, -23.4); ctx.lineTo(2.2, -21.2); ctx.lineTo(-0.6, -23.8);
  ctx.lineTo(-3.4, -21.4); ctx.lineTo(-5.6, -23.2);
  ctx.closePath(); ctx.fill();
  // 金色挑染：前额一束 + 侧边一束（标志性）
  ctx.fillStyle = '#e3bc6d';
  ctx.beginPath();
  ctx.moveTo(2.4, -26.2); ctx.lineTo(5.8, -30.6); ctx.lineTo(5.2, -24.2);
  ctx.lineTo(3.8, -22.6); ctx.lineTo(3.1, -24.8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c9973f';
  ctx.beginPath();
  ctx.moveTo(-5.2, -24.4); ctx.lineTo(-7.8, -28.6); ctx.lineTo(-3.6, -25.4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,226,160,0.9)';
  ctx.beginPath();
  ctx.moveTo(3.4, -25.6); ctx.lineTo(5.2, -29.2); ctx.lineTo(4.8, -24.8);
  ctx.closePath(); ctx.fill();
  // 耳环（金圈，左耳）
  ctx.strokeStyle = '#e8c26a'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(-5.9, -16.6, 1.9, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffe1a0';
  ctx.beginPath(); ctx.arc(-5.9, -14.6, 0.9, 0, Math.PI * 2); ctx.fill();

  // ---- 火把：木柄缠布 + 三层火焰（橙外焰/金中焰/蓝芯）+ 火星 ----
  var tx = 15.5, ty = -13;
  ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(13.6, -7.5); ctx.lineTo(tx, ty - 3); ctx.stroke();
  ctx.strokeStyle = '#6e4a26'; ctx.lineWidth = 3.8;
  ctx.beginPath(); ctx.moveTo(tx - 0.4, ty - 5.5); ctx.lineTo(tx + 0.2, ty - 9); ctx.stroke();
  ctx.lineCap = 'butt';
  var fl = 1 + Math.sin(t * 13) * 0.16 + Math.sin(t * 29) * 0.07;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  var tglow = ctx.createRadialGradient(tx, ty - 13, 0, tx, ty - 13, 26);
  tglow.addColorStop(0, 'rgba(255,190,100,0.8)'); tglow.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = tglow; ctx.fillRect(tx - 26, ty - 39, 52, 52);
  var flameLayers = [ // v24 手绘纸片焰：红橙金奶白，无蓝芯
    ['#c93a1e', 4.8, 10.5], ['#e86a24', 3.5, 8.2],
    ['#f6a83c', 2.3, 5.8], ['#ffe3a1', 1.3, 3.6]
  ];
  for (var fi = 0; fi < flameLayers.length; fi++) {
    var L = flameLayers[fi], sway = Math.sin(t * 7 + fi) * 0.9;
    ctx.fillStyle = L[0];
    ctx.beginPath();
    ctx.moveTo(tx - L[1], ty - 8);
    ctx.quadraticCurveTo(tx - L[1] * 0.7, ty - 8 - L[2] * 0.55 * fl, tx + sway, ty - 8 - L[2] * fl);
    ctx.quadraticCurveTo(tx + L[1] * 0.7, ty - 8 - L[2] * 0.55 * fl, tx + L[1], ty - 8);
    ctx.quadraticCurveTo(tx, ty - 5.6, tx - L[1], ty - 8);
    ctx.closePath(); ctx.fill();
    if (fi === 0 && DL.Paper) { DL.Paper.ink(ctx, 1.6); ctx.stroke(); }
  }
  ctx.fillStyle = 'rgba(255,190,100,0.95)';
  for (var ei = 0; ei < 3; ei++) {
    var ep = (t * 0.7 + ei / 3) % 1;
    ctx.globalAlpha = (1 - ep) * 0.9;
    ctx.beginPath();
    ctx.arc(tx + Math.sin(ei * 7.3 + t * 3) * (2 + ep * 5), ty - 14 - ep * 13, 1.15 - ep * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  ctx.restore();

  // 攻击挥砍弧光（夜里协防出手瞬间）
  if (p.flash > 0) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.translate(p.x, p.y - 8); ctx.rotate(faceA);
    ctx.strokeStyle = 'rgba(255,205,130,' + Math.min(0.85, p.flash * 7) + ')';
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 34, -0.85, 0.55); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,210,' + Math.min(0.6, p.flash * 5) + ')';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 27, -0.7, 0.4); ctx.stroke();
    ctx.restore(); ctx.lineCap = 'butt';
  }

  // 2D 不显示名字牌（简洁原则；3D 入城保留随机名字）
};
