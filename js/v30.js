// v30.js —— 发布版全线推进：剧情 / 势力城池 / 修行者 / 李青明 / 天道炮 / 雨季
// 设计原则：新系统集中在本模块，旧存档缺字段自动补齐；雨季按天数推导，不污染存档。
window.DL = window.DL || {};

DL.V30 = {
  REALMS: ['炼气', '筑基', '金丹', '元婴'],
  WEAPONS: [
    { name: '残火短刃', dmg: 0 },
    { name: '诡刃', dmg: 6, cost: { stone: 18, scrap: 8, material: 2 } },
    { name: '镇诡剑', dmg: 14, cost: { stone: 30, scrap: 18, material: 5 } },
    { name: '青冥剑', dmg: 24, cost: { stone: 45, scrap: 32, material: 9 } },
    { name: '天道剑', dmg: 40, cost: { stone: 70, scrap: 60, material: 15 } }
  ],
  NAMES: ['沈青禾', '陆听雨', '顾长安', '苏晚晴', '江临渊', '白小满', '谢云归', '林照夜'],

  ensure: function (s) {
    if (!s) return s;
    s.cultivators = Array.isArray(s.cultivators) ? s.cultivators : [];
    s.factions = (s.factions && typeof s.factions === 'object') ? s.factions : {};
    s.storyFlags = (s.storyFlags && typeof s.storyFlags === 'object') ? s.storyFlags : {};
    s.weaponLv = Math.max(0, Math.min(this.WEAPONS.length - 1, s.weaponLv || 0));
    s.rainKills = s.rainKills || 0;
    s.rainNightsSurvived = s.rainNightsSurvived || 0;
    s.factionWins = s.factionWins || 0;
    if (!s.li) s.li = { joined: false, x: DL.CONFIG.CORE_X - 86, y: DL.CONFIG.CORE_Y + 54, atkCd: 0, faceX: 1, moving: false };
    (DL.CONFIG.FACTIONS || []).forEach(function (f) {
      if (!s.factions[f.id]) s.factions[f.id] = { rel: f.id === 'wangfaction' ? -10 : 0, allied: false, visited: false, defeated: false, lastTribute: 0 };
    });
    return s;
  },

  // 雨季：第9-11夜首场，之后每14天一场3夜。提前一夜预警。
  rainInfo: function (day) {
    var R = DL.CONFIG.RAIN;
    if (day < R.firstDay - 1) return { active: false, warn: false, nextIn: R.firstDay - day, stage: 0 };
    var rel = day - R.firstDay;
    var cyc = ((rel % R.cycle) + R.cycle) % R.cycle;
    if (day === R.firstDay - 1 || cyc === R.cycle - 1) return { active: false, warn: true, nextIn: 1, stage: 0 };
    if (rel >= 0 && cyc < R.length) return { active: true, warn: false, nextIn: 0, stage: cyc + 1, left: R.length - cyc };
    return { active: false, warn: false, nextIn: R.cycle - cyc, stage: 0 };
  },
  isRain: function (s) { return !!(s && this.rainInfo(s.day).active); },

  factionDef: function (id) {
    var list = DL.CONFIG.FACTIONS || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  },
  factionAtLandmark: function (lm) {
    var list = DL.CONFIG.FACTIONS || [];
    for (var i = 0; i < list.length; i++) if (list[i].landmark === lm.id) return list[i];
    return null;
  },
  factionPos: function (f) {
    if (f.landmark) {
      var lm = (DL.CONFIG.LANDMARKS || []).filter(function (x) { return x.id === f.landmark; })[0];
      if (lm) return { x: lm.x, y: lm.y };
    }
    if (f.station) {
      var st = (DL.CONFIG.STATIONS || []).filter(function (x) { return x.id === f.station; })[0];
      if (st) return { x: st.x, y: st.y };
    }
    return { x: DL.CONFIG.CORE_X, y: DL.CONFIG.CORE_Y };
  },
  anyAllied: function (s) {
    this.ensure(s);
    return Object.keys(s.factions).some(function (k) { return s.factions[k].allied; });
  },

  cultivatorCap: function (s) {
    var n = (DL.Base && DL.Base.countType) ? DL.Base.countType(s, 'xiulian') : 0;
    return n * 2 + (s.li && s.li.joined ? 1 : 0);
  },
  realmOf: function (c) { return this.REALMS[Math.min(this.REALMS.length - 1, c.realm || 0)]; },
  power: function (s) {
    this.ensure(s);
    var tower = 0;
    (s.buildings || []).forEach(function (b) {
      if (b.constructing) return;
      if (b.type === 'tower') tower += 8;
      if (b.type === 'cannon') tower += 16;
      if (b.type === 'tiandao') tower += 42;
      if (b.type === 'altar') tower += 4;
    });
    var cult = s.cultivators.reduce(function (a, c) { return a + 7 + (c.realm || 0) * 9; }, 0);
    return Math.round(tower + cult + (s.li.joined ? 24 : 0) + (s.dmgBonus || 0) + this.WEAPONS[s.weaponLv].dmg + (s.campTier || 1) * 6);
  },

  // 黎明结算：修行者招募/精进、同盟贡给、雨季奖励
  onDawn: function (s) {
    this.ensure(s);
    var msgs = [];
    var cap = this.cultivatorCap(s);
    if (cap > s.cultivators.length && s.day >= 5 && (s.food || 0) >= 6) {
      s.food -= 6;
      var idx = s.cultivators.length;
      var c = { name: this.NAMES[idx % this.NAMES.length], realm: 0, xp: 0, atkCd: Math.random(), x: DL.CONFIG.CORE_X - 120 + idx * 34, y: DL.CONFIG.CORE_Y + 96, faceX: 1 };
      s.cultivators.push(c);
      msgs.push('修行者【' + c.name + '】入问道台（耗粮6）');
    }
    s.cultivators.forEach(function (c) {
      c.xp = (c.xp || 0) + 2 + (DL.Base.countType(s, 'xiulian') || 0);
      var need = 10 + (c.realm || 0) * 14;
      if (c.xp >= need && (c.realm || 0) < 3) {
        c.xp -= need; c.realm = (c.realm || 0) + 1;
        msgs.push(c.name + ' 突破至【' + DL.V30.realmOf(c) + '】');
      }
    });
    var self = this;
    Object.keys(s.factions).forEach(function (id) {
      var f = self.factionDef(id), st = s.factions[id];
      if (!f || !st.allied || s.day - (st.lastTribute || 0) < 3) return;
      st.lastTribute = s.day;
      if (id === 'capital') { s.food += 18; s.scrap += 6; msgs.push('江北主城贡给：粮+18 诡石+6'); }
      else if (id === 'danzong') { s.treasure = (s.treasure || 0) + 1; msgs.push('丹宗送来异宝·天材地宝×1'); }
      else if (id === 'yaowang') { s.coreHp = Math.min(s.coreMax, s.coreHp + 18); msgs.push('药王谷丹药：诡火+18'); }
      else { s.wood += 14; s.stone += 10; s.food += 8; msgs.push(f.name + ' 同盟贡给：木+14 石+10 粮+8'); }
    });
    if (msgs.length && DL.UI && DL.UI.toast) DL.UI.toast(s, msgs.join('；'));
    return msgs;
  },

  // 雨季夜结束（endNight 在 day++ 前调用）：丰收结算
  onRainNightSurvived: function (s) {
    this.ensure(s);
    if (!this.isRain(s)) return null;
    s.rainNightsSurvived++;
    var stage = this.rainInfo(s.day).stage;
    var wood = 24 + stage * 10, stone = 18 + stage * 8, food = 14 + stage * 6;
    s.wood += wood; s.stone += stone; s.food = (s.food || 0) + food;
    var msg = '雨季丰收：木+' + wood + ' 石+' + stone + ' 粮+' + food;
    // 首场雨季守满第一夜：天道炮蓝图保底，发布版主线不靠脸
    if (s.rainNightsSurvived === 1 && DL.Base && DL.Base.unlockBlueprint) {
      if (DL.Base.unlockBlueprint(s, 'tiandao')) msg += ' · 天道炮蓝图入手';
      s.blueprintsOwned = s.blueprintsOwned || [];
      if (s.blueprintsOwned.indexOf('bp_tiandao') < 0) s.blueprintsOwned.push('bp_tiandao');
    }
    if (DL.UI && DL.UI.banner) DL.UI.banner('雨夜守住了', msg, 'dawn');
    return msg;
  },

  materialCount: function (s) {
    return Object.keys(s.materials || {}).reduce(function (a, k) { return a + (s.materials[k] || 0); }, 0);
  },
  spendMaterials: function (s, n) {
    var keys = Object.keys(s.materials || {});
    for (var i = 0; i < keys.length && n > 0; i++) {
      var take = Math.min(n, s.materials[keys[i]] || 0);
      s.materials[keys[i]] -= take; n -= take;
      if (s.materials[keys[i]] <= 0) delete s.materials[keys[i]];
    }
  },
  forgeWeapon: function (s) {
    this.ensure(s);
    if (!DL.Base.countType(s, 'forge')) { DL.UI.toast(s, '先建铸兵坊，才能铸造领主武器'); return false; }
    var next = this.WEAPONS[s.weaponLv + 1];
    if (!next) { DL.UI.toast(s, '天道剑已成，武器满级'); return false; }
    var c = next.cost, mats = this.materialCount(s);
    if (s.stone < c.stone || s.scrap < c.scrap || mats < c.material) {
      DL.UI.toast(s, '铸造【' + next.name + '】需 石' + c.stone + ' 诡石' + c.scrap + ' 高级材料' + c.material + '（现有 石' + s.stone + ' 诡石' + s.scrap + ' 材料' + mats + '）');
      return false;
    }
    s.stone -= c.stone; s.scrap -= c.scrap; this.spendMaterials(s, c.material);
    s.weaponLv++;
    s.dmgBonus = (s.dmgBonus || 0) + (next.dmg - this.WEAPONS[s.weaponLv - 1].dmg);
    s.equipment = s.equipment || []; s.equipment.push(next.name);
    DL.UI.banner('铸兵坊开炉', '领主武器【' + next.name + '】铸成 · 攻击+' + next.dmg, 'good');
    DL.Audio.build();
    return true;
  },

  recruitLi: function (s) {
    this.ensure(s);
    if (s.li.joined) return true;
    // 李青明无条件入队：不耗粮、不耗诡石（Evan 2026-12-23 定）
    s.li.joined = true;
    if (!DL.Heroes.has(s, 'liqingming')) s.heroes.push({ id: 'liqingming', strengthened: false });
    s.storyFlags.liJoined = s.day;
    return true;
  },

  // 剧情事件：按天推进，一次一个，不抢招募/拍卖（调用方保证 eventOpen=false）
  maybeStory: function (s) {
    this.ensure(s);
    if (s.eventOpen || s.phase !== 'day') return false;
    var self = this, f = s.storyFlags;
    var close = function () { DL.Game.closeEvent(); };
    var show = function (info, tag, perk, opts) {
      s.eventOpen = true;
      DL.UI.showEvent(info, tag, perk, opts);
      return true;
    };
    if (s.day >= 3 && !f.liRumor) {
      f.liRumor = 1;
      return show({ img: '', banner: 'refugees', name: '荒原传闻', role: '丘壑王家站长',
        bg: '逃难的猎户说，丘壑王家站的站长李青明是2级修行者，使一口快刀，前些日子夜里被诡潮围在站外，险些没命——是71号站的火光引开了诡物，他才捡回一条命。',
        quote: '「这条命是71号站给的。」' }, '剧情 · 李青明', '第5日他将抵达71号站', [
        { label: '等他来', sub: '救命之恩，他自会来报', onClick: function () { DL.Audio.click(); close(); } }
      ]);
    }
    if (s.day >= 5 && !s.li.joined) {
      return show({ img: (DL.V30Sprites||{}).liqingming || '', banner: 'refugees', name: '李青明', role: '2级修行者 · 丘壑王家站长 · 使刀',
        bg: '李青明提刀站在罩外，刀口还滴着黑雾凝的水：「那夜若不是71号站的火，我已经死了。救命之恩，无以为报——从今往后，我李青明无条件跟随林夜，刀为71号站出。」',
        quote: '「十步杀一人，千里不留行。」' }, '剧情 · 配角入队', '入队：领主伤害+6 · 全塔伤害+10% · 夜里亲自守夜', [
        { label: '迎李青明入站', sub: '救命之恩 · 无条件跟随 · 不耗粮 · 不耗诡石',
          onClick: function () {
            self.recruitLi(s); DL.Audio.build(); close(); DL.UI.banner('李青明入站', '十步杀一人，千里不留行 · 修行者上限+1', 'good');
          } }
      ]);
    }
    if (s.day >= 8 && !f.rainWarned) {
      f.rainWarned = 1;
      return show({ img: '', banner: 'danger', name: '雨季将至', role: '第9-11夜 · 无尽怪潮',
        bg: '天色连日发青，诡火的烟被压得贴地。原著里雨季几度危险：雨幕遮天，诡物成潮，护罩会被磨到见底。但雨里也冲出大量资源、异宝、蓝图与高级材料——守住，就是丰收。',
        quote: '「雨季不是灾。是荒原把家底都押上桌。」' }, '剧情 · 雨季预警', '建议：箭塔/问道台/铸兵坊 · 备粮 · 修护罩', [
        { label: '全站备战雨季', sub: '第9夜起连续3夜怪潮，掉落翻倍', onClick: function () { DL.Audio.click(); close(); } }
      ]);
    }
    if (s.day >= 12 && !f.capitalLetter) {
      f.capitalLetter = 1;
      return show({ img: '', banner: 'auction', name: '江北主城来信', role: '势力城池开启',
        bg: '主城信使冒雨送来帖子：江北各城与势力都在看71号站。亲至城池地标可赠礼、结盟或攻打；结盟有贡给，攻下有粮仓图卷，翻脸则夜里报复。',
        quote: '「荒原的火，烧到主城的桌上了。」' }, '剧情 · 势力纵横', '点击地图城池/势力地标前往交涉', [
        { label: '知道了', sub: '夕阳城/平城/丹宗/药王谷/江北主城', onClick: function () { DL.Audio.click(); close(); } }
      ]);
    }
    if (s.day >= 15 && s.li.joined && !f.liSword) {
      f.liSword = 1;
      return show({ img: '', banner: 'dawn', name: '李青明 · 试刀', role: '修行者剧情',
        bg: '李青明在问道台前试刀，刀光把雨后的黑雾切开一线：「林夜，你救我一命，我便陪你走到底。等天道炮立起来，江北防线就该有71号站的名字。」',
        quote: '「十步杀一人，千里不留行。」' }, '剧情 · 青冥刀意', '修行者经验+6 · 李青明好感加深', [
        { label: '与他对练', sub: '全体修行者经验+6', onClick: function () {
          s.cultivators.forEach(function (c) { c.xp = (c.xp || 0) + 6; });
          DL.Audio.build(); close(); DL.UI.toast(s, '修行者经验+6');
        } }
      ]);
    }
    return false;
  },

  // 势力交涉弹窗（亲至地标后打开）
  openFaction: function (s, fid) {
    this.ensure(s);
    var self = this, f = this.factionDef(fid);
    if (!f || s.eventOpen) return false;
    var st = s.factions[fid];
    st.visited = true;
    var close = function () { DL.Game.closeEvent(); };
    var gift = f.gift;
    var canGift = (s.food || 0) >= (gift.food || 0) && s.wood >= (gift.wood || 0) && s.stone >= (gift.stone || 0) && s.scrap >= (gift.scrap || 0);
    var giftText = Object.keys(gift).map(function (k) {
      return { food: '粮', wood: '木', stone: '石', scrap: '诡石' }[k] + gift[k];
    }).join(' ');
    var power = this.power(s);
    s.eventOpen = true;
    DL.UI.showEvent({ img: fid === 'capital' ? ((DL.V30Sprites||{}).capital || '') : '', banner: fid === 'capital' ? 'auction' : 'explore', name: f.name, role: f.kind + ' · 关系 ' + st.rel + (st.allied ? ' · 已结盟' : st.defeated ? ' · 已攻下' : ''),
      bg: f.desc + '（我方战力 ' + power + ' / 对方战力 ' + f.power + '）',
      quote: '「' + f.reward + '」' }, '势力城池 · 交涉', st.allied ? '同盟每3日贡给' : '赠礼涨关系 · 结盟有贡给', [
      { label: '赠礼交好', lack: !canGift, sub: giftText + ' → 关系+18',
        onClick: function () {
          if (!canGift) { DL.Audio.deny(); DL.UI.toast(s, '赠礼物资不足'); return; }
          Object.keys(gift).forEach(function (k) { s[k] -= gift[k]; });
          st.rel += 18; DL.Audio.build(); close();
          DL.UI.toast(s, f.name + ' 关系提升至 ' + st.rel);
        } },
      { label: st.allied ? '同盟已成' : '结盟', lack: st.allied || st.rel < 30 || s.scrap < f.allyCost,
        sub: st.allied ? f.reward : '需关系≥30 · 诡石' + f.allyCost + ' → ' + f.reward,
        onClick: function () {
          if (st.allied || st.rel < 30 || s.scrap < f.allyCost) { DL.Audio.deny(); DL.UI.toast(s, '结盟条件不足：关系≥30且诡石' + f.allyCost); return; }
          s.scrap -= f.allyCost; st.allied = true; st.rel += 20; st.lastTribute = s.day - 3;
          if (fid === 'capital' && DL.Base.unlockBlueprint) {
            DL.Base.unlockBlueprint(s, 'tiandao');
            s.blueprintsOwned = s.blueprintsOwned || [];
            if (s.blueprintsOwned.indexOf('bp_tiandao') < 0) s.blueprintsOwned.push('bp_tiandao');
          }
          DL.Audio.build(); close();
          DL.UI.banner('结盟 · ' + f.name, f.reward, 'good');
          if (DL.Game && DL.Game._updateChapter) DL.Game._updateChapter();
        } },
      { label: '攻打' + f.name, sub: power >= f.power * 1.7 ? '战力碾压 · 对方可能主动归降' : '战力 ' + power + ' vs ' + f.power + ' · 胜得粮仓图卷，败则夜里报复',
        onClick: function () { close(); self.startSiege(s, f, st, power); } },
      { label: '离开', sub: '改日再来', cls: 'ghost', onClick: function () { DL.Audio.click(); close(); } }
    ]);
    return true;
  },

  // v30.9 攻城战动画（文明6式）：对方出兵列阵→双方武器打击→弱小主动归降/攻下/受挫
  startSiege: function (s, f, st, power) {
    var pos = this.factionPos(f);
    var surrender = power >= f.power * 1.7;
    s.siege = { t: 0, fid: f.id, x: pos.x, y: pos.y, power: power, enemyPower: f.power,
      surrender: surrender, win: power >= f.power, struck: 0, done: false };
    s.eventOpen = true;
    DL.UI.banner('攻打' + f.name, surrender ? '对方守军出城列阵，望见我方军势…' : '对方守军出城迎战！', 'danger');
    DL.Audio.hero();
  },
  _siegeOutcome: function (s, sg) {
    var f = this.factionDef(sg.fid), st = s.factions[sg.fid];
    s.siege = null; s.eventOpen = false;
    if (sg.surrender) {
      st.defeated = true; st.allied = true; st.rel += 10; st.lastTribute = s.day - 3; s.factionWins++;
      s.wood += 40; s.stone += 32; s.food = (s.food || 0) + 44; s.scrap += 8;
      DL.UI.banner(f.name + '主动归降', '守军放下武器开城迎降：木+40 石+32 粮+44 诡石+8 · 转为同盟贡给', 'good');
    } else if (sg.win) {
      st.defeated = true; st.rel -= 30; s.factionWins++;
      s.wood += 50; s.stone += 40; s.food = (s.food || 0) + 36;
      var loot = DL.Combat.grantLoot(s, { kind: Math.random() < 0.55 ? 'blueprint' : 'treasure', amount: 1 });
      DL.UI.banner('攻下' + f.name, '城门告破，粮仓图卷归71号站：木+50 石+40 粮+36 · ' + loot, 'good');
    } else {
      st.rel -= 25; s.factionAnger = (s.factionAnger || 0) + 2;
      s.shieldHp = Math.max(0, (s.shieldHp || 0) - 60);
      DL.UI.banner('攻打受挫', f.name + '守军反击，我方撤退，护罩-60，今夜诡潮报复', 'danger');
    }
    DL.Audio.hero();
    if (DL.Game && DL.Game._updateChapter) DL.Game._updateChapter();
    if (DL.Game && DL.Game.saveGame) DL.Game.saveGame(true);
  },
  _updateSiege: function (s, dt) {
    var sg = s.siege;
    if (!sg) return;
    sg.t += dt;
    var p = s.player;
    // 打击阶段：双方武器交火（箭矢/飞剑/魔法/炮弹 vs 对方箭雨）
    if (!sg.surrender && sg.t > 1.05 && sg.t < 2.9) {
      sg.struck -= dt;
      if (sg.struck <= 0) {
        sg.struck = 0.34;
        var kinds = ['arrow', 'sword', 'magic', 'gun'];
        var k = kinds[Math.floor(Math.random() * kinds.length)];
        var tx = sg.x + (Math.random() - 0.5) * 90, ty = sg.y + (Math.random() - 0.5) * 50;
        DL.Combat.addTracer(s, p.x, p.y - 42, tx, ty - 24, k === 'sword' ? '#9fd8c9' : k === 'magic' ? '#c9b8ff' : '#ffd58a', k);
        DL.Combat.addTracer(s, sg.x, sg.y - 52, p.x + (Math.random() - 0.5) * 70, p.y - 20, '#ff9a7a', 'arrow');
        DL.Map.addSparks(s, tx, ty - 20, '#ffcf7a', 7);
        if (Math.random() < 0.5) DL.Audio.shoot();
        s.shake = Math.max(s.shake || 0, 0.12);
      }
    }
    if (sg.t >= (sg.surrender ? 3.4 : 4.1)) this._siegeOutcome(s, sg);
  },
  _drawSoldier: function (ctx, x, y, col, flip, t, seed, fallen, kneel) {
    ctx.save();
    if (DL.Paper) DL.Paper.contact(ctx, x, y + 10, 11, 0.4);
    ctx.translate(x, y + 10); if (DL.Iso) DL.Iso.upright(ctx); ctx.scale(flip, 1);
    var bob = fallen || kneel ? 0 : Math.abs(Math.sin(t * 8 + seed * 2)) * 2.4;
    ctx.translate(0, -bob);
    if (fallen) ctx.rotate(1.35);
    if (kneel) ctx.translate(0, 9);
    ctx.strokeStyle = '#17110b'; ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
    // 腿
    ctx.strokeStyle = '#2c2118'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
    var sw = fallen || kneel ? 0 : Math.sin(t * 8 + seed * 2) * 5;
    ctx.beginPath();
    ctx.moveTo(-2, -14); ctx.lineTo(-3 + sw, kneel ? -2 : 0);
    ctx.moveTo(2.5, -14); ctx.lineTo(3.5 - sw, 0);
    ctx.stroke();
    // 甲袍
    ctx.fillStyle = col; ctx.strokeStyle = '#17110b'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-8, -34); ctx.lineTo(8, -34); ctx.lineTo(6.5, -13); ctx.lineTo(-6.5, -13); ctx.closePath(); ctx.fill(); ctx.stroke();
    // 头+盔
    ctx.fillStyle = '#e8c39a'; ctx.beginPath(); ctx.arc(0, -41, 6.4, 0, 6.29); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4a4238'; ctx.beginPath(); ctx.arc(0, -43.5, 6.8, Math.PI, 6.29); ctx.fill(); ctx.stroke();
    // 盾 + 矛（归降时放下）
    if (!kneel && !fallen) {
      ctx.fillStyle = '#6e5636'; ctx.beginPath(); ctx.ellipse(9.5, -24, 5.5, 9, 0, 0, 6.29); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#3a2c1c'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(-13, -48); ctx.stroke();
      ctx.fillStyle = '#dfe8f2'; ctx.beginPath(); ctx.moveTo(-13, -56); ctx.lineTo(-16, -46); ctx.lineTo(-10, -46); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  },
  _drawSiege: function (ctx, s) {
    var sg = s.siege;
    if (!sg) return;
    var t = s.time || 0, p = s.player;
    var dirx = p.x >= sg.x ? 1 : -1;
    // 对方出兵：城门涌出列阵（0~1.05s 推进，之后交战/归降跪迎）
    for (var i = 0; i < 6; i++) {
      var row = Math.floor(i / 3), colI = i % 3;
      var prog = Math.min(1, Math.max(0, sg.t - i * 0.09) / 0.95);
      var ease = 1 - Math.pow(1 - prog, 2);
      var ex = sg.x + dirx * (26 + ease * (86 + row * 30));
      var ey = sg.y + 26 + (colI - 1) * 34 + row * 16;
      var fallen = !sg.surrender && sg.win && sg.t > 1.7 + i * 0.22 && i % 2 === 0;
      var kneel = sg.surrender && sg.t > 1.5;
      this._drawSoldier(ctx, ex, ey, '#7a3a30', dirx, t, i + 1, fallen, kneel);
    }
    // 我方随行军士（林夜身后列阵）
    for (var j = 0; j < 4; j++) {
      var retreat = !sg.win && sg.t > 2.9 ? (sg.t - 2.9) * 46 : 0;
      this._drawSoldier(ctx, p.x - dirx * (44 + retreat) + (j % 2) * 26 * dirx,
        p.y + 30 + Math.floor(j / 2) * 30, '#2e5f5a', dirx, t, j + 11,
        !sg.win && sg.t > 2.1 && j === 1, false);
    }
    // 城头旗帜：归降升白旗 / 攻下旗倒 / 交战中敌旗
    ctx.save(); DL.Iso.anchor(ctx, sg.x, sg.y);
    var fx = sg.x, fy = sg.y - 96;
    ctx.strokeStyle = '#2c2118'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(fx, fy + 56); ctx.lineTo(fx, fy); ctx.stroke();
    var flagCol = sg.surrender && sg.t > 1.5 ? '#f4efe2' : '#a83226';
    var droop = sg.win && !sg.surrender && sg.t > 2.9 ? Math.min(1, (sg.t - 2.9) * 2) : 0;
    ctx.save(); ctx.translate(fx, fy); ctx.rotate(droop * 1.15);
    ctx.fillStyle = flagCol; ctx.strokeStyle = '#17110b'; ctx.lineWidth = 2.4;
    var wav = Math.sin(t * 6) * 3;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(20, -3 + wav, 40, 3 + wav);
    ctx.quadraticCurveTo(20, 10 + wav, 0, 15); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    if (sg.surrender && sg.t > 1.5) {
      ctx.font = '900 17px serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(20,14,8,0.85)'; ctx.fillText('开城归降', fx + 1, fy - 13);
      ctx.fillStyle = '#ffe9bd'; ctx.fillText('开城归降', fx, fy - 14);
    }
    // 交战烟尘
    if (!sg.surrender && sg.t > 1.05 && sg.t < 3.2) {
      ctx.fillStyle = 'rgba(90,78,62,0.30)';
      for (var sm = 0; sm < 5; sm++) {
        var sx2 = sg.x + dirx * 70 + Math.sin(t * 2.2 + sm * 2.4) * 26;
        ctx.beginPath(); ctx.ellipse(sx2, sg.y + 6 - (t * 14 + sm * 17) % 44, 17 + sm * 3, 8 + sm, 0, 0, 6.29); ctx.fill();
      }
    }
    ctx.restore();
  },
  // 每帧：李青明 + 修行者守夜/跟随；势力赶路到达触发
  update: function (s, dt) {
    this.ensure(s);
    this._updateSiege(s, dt);
    var C = DL.CONFIG;
    if (s.pendingFaction) {
      var f = this.factionDef(s.pendingFaction);
      if (f) {
        var pos = this.factionPos(f);
        if (Math.hypot(s.player.x - pos.x, s.player.y - pos.y) < 170 && s.phase === 'day') {
          var fid = s.pendingFaction; s.pendingFaction = null; s.moveTarget = null;
          this.openFaction(s, fid);
        }
      } else s.pendingFaction = null;
    }
    var fighters = [];
    if (s.li.joined) fighters.push({ obj: s.li, name: '李青明', dmg: 16, range: 230, cdMax: 0.85, color: '#9fd8c9', li: true });
    s.cultivators.forEach(function (c, i) {
      fighters.push({ obj: c, name: c.name, dmg: 8 + (c.realm || 0) * 7, range: 205, cdMax: 1.25, color: '#c9b8ff', idx: i });
    });
    fighters.forEach(function (ft, i) {
      var o = ft.obj;
      if (o.atkAnimT > 0) o.atkAnimT -= dt;
      var tx, ty;
      if (s.phase === 'night' && s.enemies.length) {
        var foe = null, best = 1e9;
        s.enemies.forEach(function (e) {
          var d = Math.hypot(e.x - C.CORE_X, e.y - C.CORE_Y);
          if (d < best) { best = d; foe = e; }
        });
        var a = foe ? Math.atan2(foe.y - C.CORE_Y, foe.x - C.CORE_X) : i;
        var R = Math.max(90, DL.Base.shieldRadius(s) - 64);
        tx = C.CORE_X + Math.cos(a + (i - fighters.length / 2) * 0.16) * R;
        ty = C.CORE_Y + Math.sin(a + (i - fighters.length / 2) * 0.16) * R * 0.94;
        o.atkCd = (o.atkCd || 0) - dt;
        if (foe && o.atkCd <= 0 && Math.hypot(foe.x - o.x, foe.y - o.y) < ft.range) {
          o.atkCd = ft.cdMax;
          o.faceX = foe.x >= o.x ? 1 : -1;
          o.atkAnimT = 0.34; o.atkKind = ft.li ? 'sword' : 'magic';
          DL.Combat.addTracer(s, o.x, o.y - 40, foe.x, foe.y - 8, ft.color, ft.li ? 'sword' : 'magic');
          DL.Map.addSparks(s, foe.x, foe.y, ft.color, ft.li ? 9 : 5);
          DL.Combat.damageEnemy(s, foe, ft.dmg);
          if (ft.li) DL.Audio.shoot();
        }
      } else if (ft.li) {
        tx = s.player.x - s.player.faceX * 58 - 18;
        ty = s.player.y - s.player.faceY * 58 + 24;
      } else {
        var xi = (s.buildings || []).filter(function (b) { return b.type === 'xiulian' && !b.constructing; })[0];
        var bx = xi ? xi.x : C.CORE_X - 120, by = xi ? xi.y : C.CORE_Y + 96;
        tx = bx + ((ft.idx % 3) - 1) * 42;
        ty = by + 34 + Math.floor(ft.idx / 3) * 26;
      }
      var vx = tx - o.x, vy = ty - o.y, dist = Math.hypot(vx, vy);
      o.moving = dist > 8;
      if (o.moving) {
        var step = Math.min(dist, (ft.li ? 215 : 165) * dt);
        o.x += vx / dist * step; o.y += vy / dist * step;
        o.faceX = vx >= 0 ? 1 : -1;
      }
    });
  },

  draw: function (ctx, s) {
    this.ensure(s);
    var t = s.time || 0;
    var drawOne = function (o, key, h, label, sub) {
      ctx.save(); DL.Iso.anchor(ctx, o.x, o.y);
      if (DL.Paper) DL.Paper.contact(ctx, o.x, o.y + 13, 15, 0.42);
      var bob = 0;
      var drawn = false;
      if (DL.V30Sprites && DL.Map && DL.Map.drawWorldSprite) {
        // world-sprites 字典外的新精灵走 V30Sprites 直绘；v30.6 自然步态
        var img = DL.V30._imgs && DL.V30._imgs[key];
        if (img && img.complete && img.naturalWidth) {
          DL.Paper.walkSprite(ctx, img, o.x, o.y + 14, h,
            (o.faceX || 1) < 0 ? -1 : 1, t, o,
            { moving: !!o.moving, upright: false, atkT: o.atkAnimT || 0, atkKind: o.atkKind, seed: key === 'liqingming' ? 3.3 : (o.x * 0.01) });
          drawn = true;
        }
      }
      if (!drawn) {
        ctx.save(); ctx.translate(o.x, o.y + 12 - bob);
        ctx.scale((o.faceX || 1) < 0 ? -1 : 1, 1);
        ctx.fillStyle = key === 'liqingming' ? '#2e5f5a' : '#4a5570';
        ctx.strokeStyle = '#17110b'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-8, -38); ctx.lineTo(8, -38); ctx.lineTo(13, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#e8c39a'; ctx.beginPath(); ctx.arc(0, -47, 10, 0, 6.29); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#d8e6e2'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(10, -34); ctx.lineTo(24, -52); ctx.stroke();
        ctx.restore();
      }
      if (DL.Map && DL.Map.hovered && DL.Map.hovered(s, o.x, o.y, 90)) {
        ctx.save(); ctx.translate(o.x, o.y);
        ctx.font = 'bold 12px serif'; ctx.textAlign = 'center';
        var txt = label + (sub ? ' · ' + sub : '');
        var tw = ctx.measureText(txt).width + 16;
        ctx.fillStyle = 'rgba(43,32,20,0.92)'; ctx.fillRect(-tw / 2, -h - 24, tw, 19);
        ctx.fillStyle = '#ffe9bd'; ctx.fillText(txt, 0, -h - 10);
        ctx.restore();
      }
      ctx.restore();
    };
    var self = this;
    s.cultivators.forEach(function (c) { drawOne(c, 'cultivator', 66, c.name, self.realmOf(c)); });
    if (s.li.joined) drawOne(s.li, 'liqingming', 78, '李青明', '修行者');
    this._drawSiege(ctx, s);
    // 雨幕：雨季昼夜都下，斜雨+地面涟漪（不做天气系统，只做雨季事件层）
    if (this.isRain(s)) {
      ctx.save(); DL.Iso.anchor(ctx, s.player.x, s.player.y);
      ctx.strokeStyle = 'rgba(174,205,226,0.5)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      var cx = s.player.x, cy = s.player.y;
      for (var i = 0; i < 90; i++) {
        var rx = cx - 620 + ((i * 173 + t * 520) % 1240);
        var ry = cy - 420 + ((i * 269 + t * 760) % 840);
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 7, ry + 24); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(174,205,226,0.28)';
      for (var j = 0; j < 22; j++) {
        var px = cx - 520 + ((j * 211) % 1040), py = cy - 300 + ((j * 157) % 600);
        var rr = 4 + ((t * 18 + j * 7) % 16);
        ctx.beginPath(); ctx.ellipse(px, py, rr, rr * 0.36, 0, 0, 6.29); ctx.stroke();
      }
      ctx.restore();
    }
  },
  _imgs: {},
  loadSprites: function () {
    if (!DL.V30Sprites || typeof Image === 'undefined') return;
    var self = this;
    Object.keys(DL.V30Sprites).forEach(function (k) {
      if (self._imgs[k]) return;
      var img = new Image(); img.src = DL.V30Sprites[k]; self._imgs[k] = img;
    });
  }
};
if (typeof document !== 'undefined') DL.V30.loadSprites();
