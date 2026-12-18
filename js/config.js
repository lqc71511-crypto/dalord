// config.js —— 全局数值表（调平衡只改这里，逻辑不用动）
window.DL = window.DL || {};

DL.CONFIG = {
  WORLD_W: 960,              // 逻辑画布尺寸（CSS 等比适配手机/电脑）
  WORLD_H: 540,
  CORE_X: 480,               // 诡火祭坛位置（地图中央）
  CORE_Y: 272,

  DAY_DURATION: 55,          // 白天备战时长（真实秒）
  DAY_START_MIN: 360,        // 游戏时钟：伪昼 06:00 开始
  DAY_END_MIN: 1080,         // 18:00 自动入夜（720 游戏分钟 / 55 真实秒）
  NODE_CLICK_RADIUS: 38,     // 点击资源点的判定半径（世界单位）
  CORE_MAX_HP: 120,
  DAWN_HEAL: 15,             // 每次黎明基础回复
  VICTORY_DAY: 7,            // 守住第 7 夜 → 第一章通关

  PLAYER_SPEED: 195,
  PLAYER_ATK_RANGE: 58,
  PLAYER_ATK_DMG: 11,
  PLAYER_ATK_CD: 0.42,

  GATHER_RANGE: 38,          // 采集距离
  GATHER_TICK: 0.20,         // 每 +1 资源的间隔（秒）

  // 四种资源点：名字 / 总量 / 主色 / 入账字段（物资箱轮流开出木/石/诡石）
  // 全部资源点统一走「点击 → 自动赶路 → 到旁采集 → 耗时显示」流程。
  NODES: {
    tree:  { name: '木材',   amount: 14, color: '#6fbf7f', res: 'wood' },
    stone: { name: '石料',   amount: 12, color: '#9fb0c6', res: 'stone' },
    scrap: { name: '诡石',   amount: 10, color: '#ff5a4e', res: 'scrap' },
    crate: { name: '物资箱', amount: 9,  color: '#e8b45a', res: 'mixed' }
  },

  // 可建造物（cost 会被「灰烬」被动打折，计算在 base.js）
  BUILD: {
    tower:  { name: '箭塔', wood: 20, stone: 10, scrap: 0,  hp: 85,  range: 152, dmg: 9, cd: 0.55 },
    wall:   { name: '拒马土墙',   wood: 8,  stone: 10, scrap: 0,  hp: 175 },
    gen:    { name: '火脉阵眼', wood: 15, stone: 10, scrap: 10, hp: 60 },
    // 添薪续火：耗木/石/诡石，同时回诡火并修复庇护罩（罩破也能重撑）
    repair: { name: '添薪续火', wood: 10, stone: 5, scrap: 2, heal: 25, shieldHeal: 70 }
  },
  GEN_RATE: 0.20,            // 每座火脉阵眼：全部箭塔射速 +20%
  GEN_DMG: 0.15,             // 每座火脉阵眼：全部箭塔伤害 +15%

  SLOT_RADIUS: 102,          // 建筑槽位环绕祭坛的半径
  SLOT_COUNT: 8,
  BUILD_CLICK_RADIUS: 34,    // 点击放置的判定半径
  SHIELD_RADIUS: 168,        // 庇护罩光圈半径（2D 俯视，光圈边缘即生死线）
  SHIELD_RED_BUILDINGS: 5,   // 建筑数达到此值，庇护罩由蓝白小罩升为红色大罩
  SHIELD_MAX_HP: 340,        // 庇护罩血量：诡物必须先攻破护罩才能进营
  SHIELD_DAWN_RESTORE: 0.45, // 黎明护罩自动恢复比例（其余靠添薪续火修）

  // 敌人原型（实际血量/速度/伤害按天数在 enemyStats 里成长）
  ENEMY: {
    walker: { name: '雾行尸', hp: 30,  speed: 44, dmg: 8,  r: 11, cd: 1.0, color: '#5a6b73' },
    runner: { name: '疾行诡', hp: 22,  speed: 86, dmg: 5,  r: 8,  cd: 0.75, color: '#d8d2c4' },
    brute:  { name: '独眼巨诡', hp: 175, speed: 30, dmg: 20, r: 20, cd: 1.3, color: '#3a3f4a' },
    boss:   { name: '诡将·无面', hp: 500, speed: 25, dmg: 30, r: 30, cd: 1.4, color: '#241f2e' }
  }
};

// 营地人口（与开场剧情对齐）：第1天71号站只有林夜与副手张西号，
// 守住第一夜后火光引来流民，逐日增多。返回 {d2:2D俯视流民数, d3:3D营地流民数}（不含张西号）
DL.campPopulation = function (day) {
  if (day <= 1) return { d2: 0, d3: 0 };
  if (day === 2) return { d2: 3, d3: 3 };
  if (day === 3) return { d2: 5, d3: 6 };
  if (day === 4) return { d2: 7, d3: 9 };
  return { d2: 8, d3: 12 };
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
