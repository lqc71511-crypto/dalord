// config.js —— 全局数值表（调平衡只改这里，逻辑不用动）
window.DL = window.DL || {};

DL.CONFIG = {
  WORLD_W: 1280,  // 视角放大：内圈生活/中圈核心/外圈防御/罩外资源              // 逻辑画布尺寸（CSS 等比适配手机/电脑）
  WORLD_H: 720,
  CORE_X: 640,               // 诡火祭坛位置（地图中央）
  CORE_Y: 362,

  DAY_DURATION: 55,          // 白天备战时长（真实秒）
  DAY_START_MIN: 360,        // 游戏时钟：伪昼 06:00 开始
  DAY_END_MIN: 1080,         // 18:00 自动入夜（720 游戏分钟 / 55 真实秒）
  NODE_CLICK_RADIUS: 38,     // 点击资源点的判定半径（世界单位）
  CORE_MAX_HP: 120,
  DAWN_HEAL: 15,             // 每次黎明基础回复
  VICTORY_DAY: 7,            // 守住第 7 夜 → 第一章通关

  PLAYER_SPEED: 225,
  PLAYER_ATK_RANGE: 58,
  PLAYER_ATK_DMG: 11,
  PLAYER_ATK_CD: 0.42,

  GATHER_RANGE: 38,          // 采集距离
  GATHER_TICK: 0.20, // 基础间隔；各资源点 tick 覆盖（木快石慢，平衡消耗）         // 每 +1 资源的间隔（秒）

  // 四种资源点：名字 / 总量 / 主色 / 入账字段（物资箱轮流开出木/石/诡石）
  // 全部资源点统一走「点击 → 自动赶路 → 到旁采集 → 耗时显示」流程。
  NODES: {
    tree:  { name: '木材',   amount: 13, color: '#6fbf7f', res: 'wood', tick: 0.20 },
    stone: { name: '石料',   amount: 14, color: '#9fb0c6', res: 'stone', tick: 0.24 },
    scrap: { name: '诡石',   amount: 10, color: '#ff5a4e', res: 'scrap', tick: 0.2 }, // 白天不再刷诡石点：杀诡掉落拾取
    crate: { name: '物资箱', amount: 11, color: '#e8b45a', res: 'mixed', tick: 0.22 }
  },

  // 可建造物（cost 会被「灰烬」被动打折，计算在 base.js）
  BUILD: {
    tower:  { name: '箭塔', wood: 18, stone: 10, scrap: 0,  hp: 85,  range: 175, dmg: 9, cd: 0.55 },
    wall:   { name: '石砌城墙',   wood: 6,  stone: 16, scrap: 0,  hp: 260, shieldBonus: 35 }, // 每座城墙庇护罩上限 +40/级，罩破后优先被啃
    gen:    { name: '诡火灯塔', wood: 14, stone: 10, scrap: 8, hp: 60 }, // 原著前期建筑：灯塔供能，全塔射速/伤害提升
    // 添薪续火：耗木/石/诡石，同时回诡火并修复庇护罩（罩破也能重撑）
    repair: { name: '添薪续火', wood: 10, stone: 5, scrap: 2, heal: 25, shieldHeal: 70 }
  },
  GEN_RATE: 0.20,            // 每座诡火灯塔：全部箭塔射速 +20%
  GEN_DMG: 0.15,             // 每座诡火灯塔：全部箭塔伤害 +15%

  SLOT_RADIUS: 168,  // 外圈防御工事环          // 建筑槽位环绕祭坛的半径
  SLOT_COUNT: 8,
  BUILD_CLICK_RADIUS: 34,    // 点击放置的判定半径
  SHIELD_RADIUS: 238,        // 庇护罩光圈半径（2D 俯视，光圈边缘即生死线）
  SHIELD_RED_BUILDINGS: 5,   // 建筑数达到此值，庇护罩由蓝白小罩升为红色大罩
  SHIELD_MAX_HP: 340,        // 庇护罩血量：诡物必须先攻破护罩才能进营
  SHIELD_DAWN_RESTORE: 0.45, // 黎明护罩自动恢复比例（其余靠添薪续火修）

  // 敌人原型（实际血量/速度/伤害按天数在 enemyStats 里成长）
  ENEMY: {
    walker: { name: '尸犬', hp: 30,  speed: 56, dmg: 8,  r: 12, cd: 1.0, color: '#3a3f47', drop: 1 },  // 开局诡物：四足尸犬，黑甲红眼
    runner: { name: '猎尸犬', hp: 22,  speed: 102, dmg: 5,  r: 9,  cd: 0.75, color: '#4a4038', drop: 1 },
    brute:  { name: '独眼巨诡', hp: 175, speed: 36, dmg: 20, r: 20, cd: 1.3, color: '#3a3f4a', drop: 2 },
    dogking:{ name: '尸犬王·獠', hp: 340, speed: 40, dmg: 22, r: 27, cd: 1.25, color: '#241f26', drop: 6 }, // 精英：扑击+召唤小犬，掉诡石+装备
    boss:   { name: '诡将·无面', hp: 500, speed: 30, dmg: 30, r: 30, cd: 1.4, color: '#241f2e', drop: 6 }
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
  if (day >= 4) {
    var brutes = Math.floor((day - 2) / 2);     // 第4夜1只、第6夜2只…
    for (i = 0; i < brutes; i++) list.push('brute');
  }
  // 精英尸犬王：第3夜首秀（压轴），第6夜再来一只，第8夜起每夜一只
  if (day === 3 || day === 6 || day >= 8) list.push('dogking');
  if (day === 5 || day === 7 || day >= 9) list.push('boss');
  return list;
};

// 按天数给敌人属性加成
DL.enemyStats = function (type, day) {
  var b = DL.CONFIG.ENEMY[type];
  var s = 1 + (day - 1) * 0.105;
  return {
    name: b.name,
    hp: Math.round(b.hp * s),
    speed: b.speed + (day - 1) * 1.2,
    dmg: Math.round(b.dmg * (1 + (day - 1) * 0.07)),
    r: b.r,
    cd: b.cd,
    color: b.color, drop: b.drop || 1
  };
};
