// config.js —— 全局数值表（调平衡只改这里，逻辑不用动）
window.DL = window.DL || {};

DL.CONFIG = {
  WORLD_W: 960,              // 逻辑画布尺寸（CSS 等比适配手机/电脑）
  WORLD_H: 540,
  CORE_X: 480,               // 庇护所核心位置（地图中央）
  CORE_Y: 272,

  DAY_DURATION: 55,          // 白天备战时长（秒）
  CORE_MAX_HP: 120,
  DAWN_HEAL: 15,             // 每次黎明基础回复
  VICTORY_DAY: 7,            // 守住第 7 夜 → 第一章通关

  PLAYER_SPEED: 195,
  PLAYER_ATK_RANGE: 58,
  PLAYER_ATK_DMG: 11,
  PLAYER_ATK_CD: 0.42,

  GATHER_RANGE: 38,          // 采集距离
  GATHER_TICK: 0.20,         // 每 +1 资源的间隔（秒）

  // 三种资源点：名字 / 总量 / 主色
  NODES: {
    tree:  { name: '木料', amount: 14, color: '#6fbf7f' },
    stone: { name: '石料', amount: 12, color: '#9fb0c6' },
    scrap: { name: '废铁', amount: 10, color: '#e0a45c' }
  },

  // 可建造物（cost 会被「灰烬」被动打折，计算在 base.js）
  BUILD: {
    tower:  { name: '哨戒塔', wood: 20, stone: 10, scrap: 0,  hp: 85,  range: 152, dmg: 9, cd: 0.55 },
    wall:   { name: '路障',   wood: 8,  stone: 10, scrap: 0,  hp: 175 },
    gen:    { name: '发电机', wood: 15, stone: 10, scrap: 10, hp: 60 },
    repair: { name: '修复核心', wood: 15, stone: 10, scrap: 0, heal: 25 }
  },
  GEN_RATE: 0.20,            // 每台发电机：全部哨戒塔射速 +20%
  GEN_DMG: 0.15,             // 每台发电机：全部哨戒塔伤害 +15%

  SLOT_RADIUS: 102,          // 建筑槽位环绕核心的半径
  SLOT_COUNT: 8,
  BUILD_CLICK_RADIUS: 34,    // 点击放置的判定半径

  // 敌人原型（实际血量/速度/伤害按天数在 enemyStats 里成长）
  ENEMY: {
    walker: { name: '游荡者', hp: 30,  speed: 44, dmg: 8,  r: 11, cd: 1.0, color: '#c8503f' },
    runner: { name: '疾行者', hp: 22,  speed: 86, dmg: 5,  r: 8,  cd: 0.75, color: '#e070a8' },
    brute:  { name: '巨像',   hp: 175, speed: 30, dmg: 20, r: 20, cd: 1.3, color: '#a33a46' },
    boss:   { name: '巨像王', hp: 500, speed: 25, dmg: 30, r: 30, cd: 1.4, color: '#c0392b' }
  }
};

// 第 day 夜的来袭名单（boss 固定在最后出场）
DL.waveForDay = function (day) {
  var list = [];
  var i;
  var walkers = 4 + day;                        // 第1夜 5 只，逐夜 +1
  for (i = 0; i < walkers; i++) list.push('walker');
  if (day >= 2) {
    var runners = Math.min(6, 1 + Math.floor((day - 2) * 1.3));
    for (i = 0; i < runners; i++) list.push('runner');
  }
  if (day >= 3) {
    var brutes = Math.floor((day - 1) / 2);     // 第3夜1只、第5夜2只…
    for (i = 0; i < brutes; i++) list.push('brute');
  }
  if (day === 5 || day === 7 || day >= 9) list.push('boss');
  return list;
};

// 按天数给敌人属性加成
DL.enemyStats = function (type, day) {
  var b = DL.CONFIG.ENEMY[type];
  var s = 1 + (day - 1) * 0.09;
  return {
    name: b.name,
    hp: Math.round(b.hp * s),
    speed: b.speed + (day - 1) * 1.2,
    dmg: Math.round(b.dmg * (1 + (day - 1) * 0.05)),
    r: b.r,
    cd: b.cd,
    color: b.color
  };
};
