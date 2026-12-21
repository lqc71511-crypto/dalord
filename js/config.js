// config.js —— 全局数值表（调平衡只改这里，逻辑不用动）
window.DL = window.DL || {};

DL.CONFIG = {
  WORLD_W: 1600,  // 视角放大：内圈生活/中圈核心/外圈防御/罩外资源              // 逻辑画布尺寸（CSS 等比适配手机/电脑）
  WORLD_H: 900,
  CORE_X: 800,               // 诡火祭坛位置（地图中央）
  CORE_Y: 452,

  DAY_DURATION: 55,          // 白天备战时长（真实秒）
  DAY_START_MIN: 360,        // 游戏时钟：伪昼 06:00 开始
  DAY_END_MIN: 1080,         // 18:00 自动入夜（720 游戏分钟 / 55 真实秒）
  NODE_CLICK_RADIUS: 38,     // 点击资源点的判定半径（世界单位）
  CORE_MAX_HP: 120,
  DAWN_HEAL: 15,             // 每次黎明基础回复
  VICTORY_DAY: 7,            // 守住第 7 夜 → 第一章通关

  PLAYER_SPEED: 252,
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
    tower:  { name: '箭塔', wood: 18, stone: 10, scrap: 0,  hp: 85,  range: 198, dmg: 9, cd: 0.55 },
    cannon: { name: '玄武炮塔', wood: 22, stone: 26, scrap: 6, hp: 120, range: 215, dmg: 34, cd: 1.9, splash: 62, unlockTier: 2 },
    frost:  { name: '寒霜塔', wood: 16, stone: 14, scrap: 10, hp: 75, range: 185, dmg: 4, cd: 0.8, slow: 0.45, slowDur: 1.6, unlockTier: 3 },
    medic:  { name: '药棚', wood: 20, stone: 8, scrap: 4, hp: 70, unlockTier: 2 },
    warehouse:{ name: '仓库', wood: 26, stone: 18, scrap: 0, hp: 110, unlockTier: 2 },
    wall:   { name: '石砌城墙',   wood: 6,  stone: 16, scrap: 0,  hp: 260, shieldBonus: 35 }, // 每座城墙庇护罩上限 +40/级，罩破后优先被啃
    gen:    { name: '诡火灯塔', wood: 14, stone: 10, scrap: 8, hp: 60 }, // 原著前期建筑：灯塔供能，全塔射速/伤害提升
    // 添薪续火：耗木/石/诡石，同时回诡火并修复庇护罩（罩破也能重撑）
    repair: { name: '添薪续火', wood: 10, stone: 5, scrap: 2, heal: 25, shieldHeal: 70 }
  },
  GEN_RATE: 0.20,            // 每座诡火灯塔：全部箭塔射速 +20%
  GEN_DMG: 0.15,             // 每座诡火灯塔：全部箭塔伤害 +15%
  SACRIFICE_TOWER_DMG: 0.12,   // 每次燃命：全箭塔伤害 +12%

  SLOT_RADIUS: 208,  // 外圈防御工事环          // 建筑槽位环绕祭坛的半径
  SLOT_COUNT: 8,
  BUILD_CLICK_RADIUS: 34,    // 点击放置的判定半径
  SHIELD_RADIUS: 294,        // 庇护罩光圈半径（2D 俯视，光圈边缘即生死线）
  SHIELD_RED_BUILDINGS: 5,   // 建筑数达到此值，庇护罩由蓝白小罩升为红色大罩
  SHIELD_MAX_HP: 340,        // 庇护罩血量：诡物必须先攻破护罩才能进营
  SHIELD_DAWN_RESTORE: 0.45, // 黎明护罩自动恢复比例（其余靠添薪续火修）

  // 敌人原型（实际血量/速度/伤害按天数在 enemyStats 里成长）
  ENEMY: {
    walker: { name: '尸犬', hp: 30,  speed: 56, dmg: 8,  r: 12, cd: 1.0, color: '#3a3f47', drop: 1 },  // 开局诡物：四足尸犬，黑甲红眼
    runner: { name: '猎尸犬', hp: 22,  speed: 102, dmg: 5,  r: 9,  cd: 0.75, color: '#4a4038', drop: 1 },
    brute:  { name: '独眼巨诡', hp: 175, speed: 36, dmg: 20, r: 20, cd: 1.3, color: '#3a3f4a', drop: 2 },
    dogking:{ name: '尸犬王·獠', hp: 340, speed: 40, dmg: 22, r: 27, cd: 1.25, color: '#241f26', drop: 6 }, // 精英：扑击+召唤小犬，掉诡石+装备
    boss:   { name: '诡将·无面', hp: 500, speed: 30, dmg: 30, r: 30, cd: 1.4, color: '#241f2e', drop: 6 },
    mist:   { name: '雾行者', hp: 46, speed: 74, dmg: 10, r: 13, cd: 1.0, color: '#5a6a7a', drop: 2 },
    splitter:{ name: '裂口诡', hp: 120, speed: 42, dmg: 14, r: 19, cd: 1.15, color: '#4a2e3a', drop: 3 },
    bonewing:{ name: '骨翼诡', hp: 85, speed: 88, dmg: 13, r: 15, cd: 1.05, color: '#6a6250', drop: 3 }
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
  if (day >= 4) for (i = 0; i < Math.min(5, day - 3); i++) list.push('mist');
  if (day >= 5) for (i = 0; i < Math.min(4, Math.floor((day - 3) / 2)); i++) list.push('splitter');
  if (day >= 6) for (i = 0; i < Math.min(4, day - 5); i++) list.push('bonewing');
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

// ---- 随机世界：种子 RNG（同种子同世界，存档可复现）----
DL.makeRng = function (seed) {
  var a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
};
DL.WEATHERS = {
  clear: { name: '晴空伪昼', icon: '☀', desc: '天色清亮，采集赶路都顺当' },
  snow:  { name: '朔风暴雪', icon: '❄', desc: '暴雪封路：移动与采集变慢' },
  fog:   { name: '黑雾压境', icon: '☁', desc: '黑雾弥漫：诡物更快，箭塔射程缩短' },
  wind:  { name: '荒原劲风', icon: '〰', desc: '劲风助行：移动加快，箭塔攻速略降' }
};
DL.rollWeather = function (state) {
  if (!state.worldSeed) state.worldSeed = Math.floor(Math.random() * 1e9) + 1;
  var rng = DL.makeRng(state.worldSeed ^ Math.imul(state.day || 1, 7919));
  var roll = rng();
  var kind = state.day <= 1 ? 'clear' : (roll < 0.42 ? 'clear' : roll < 0.67 ? 'snow' : roll < 0.88 ? 'fog' : 'wind');
  state.weather = { kind: kind, name: DL.WEATHERS[kind].name, icon: DL.WEATHERS[kind].icon, desc: DL.WEATHERS[kind].desc };
  return state.weather;
};
DL.weatherMods = function (state) {
  var k = state && state.weather ? state.weather.kind : 'clear';
  return {
    move: k === 'snow' ? 0.86 : (k === 'wind' ? 1.14 : 1),
    gather: k === 'snow' ? 0.82 : 1,
    enemySpeed: k === 'fog' ? 1.09 : 1,
    towerRange: k === 'fog' ? 0.88 : 1,
    towerCd: k === 'wind' ? 1.12 : 1
  };
};
// ---- 营地扩建：孤站→营地→村落→城镇→巨城 ----
DL.CAMP_TIERS = [
  null,
  { name: '孤站', slots: 8, shieldR: 0, coreBonus: 0, cost: null },
  { name: '营地', slots: 10, shieldR: 26, coreBonus: 30, cost: { wood: 60, stone: 45, scrap: 8 } },
  { name: '村落', slots: 12, shieldR: 52, coreBonus: 65, cost: { wood: 110, stone: 90, scrap: 18 } },
  { name: '城镇', slots: 14, shieldR: 78, coreBonus: 110, cost: { wood: 180, stone: 150, scrap: 32 } },
  { name: '巨城', slots: 16, shieldR: 104, coreBonus: 170, cost: { wood: 280, stone: 240, scrap: 55 } }
];
DL.slotCount = function (state) {
  return DL.CAMP_TIERS[Math.max(1, Math.min(5, (state && state.campTier) || 1))].slots;
};

// ---- 诡物图鉴（击杀解锁）----
DL.CODEX = [
  { type: 'walker', icon: '🐺', tier: '普通', weak: '箭塔集火 · 燃火斩', lore: '永夜最常见的四足诡物，黑甲红眼、骨面具。成群扑罩，单只不难对付，难的是数量。' },
  { type: 'runner', icon: '🦮', tier: '普通', weak: '寒霜塔减速', lore: '猎尸犬身形瘦长、速度极快，贴近护罩时会蓄力疾扑。寒霜塔是它的天敌。' },
  { type: 'mist', icon: '🌫️', tier: '进阶', weak: '炮塔溅射 · 灯塔照亮', lore: '雾行者没有实体，黑雾凝成人形。雾天夜里更多更快，炮弹溅射能成片驱散。' },
  { type: 'brute', icon: '👁️', tier: '进阶', weak: '精英优先索敌 · 集火', lore: '独眼巨诡力大无穷，每第三下砸罩都是重击。别让它在罩边站太久。' },
  { type: 'splitter', icon: '👄', tier: '进阶', weak: '炮塔 · 残血收割', lore: '裂口诡死后腹腔裂开，钻出两只尸犬。杀它之前先想好怎么收尾。' },
  { type: 'bonewing', icon: '🦇', tier: '危险', weak: '箭塔 · 燃火斩', lore: '骨翼诡能飞越庇护罩，直接扑向建筑与诡火。罩再厚也挡不住它，只能靠塔和你。' },
  { type: 'dogking', icon: '👑', tier: '精英', weak: '集火 · 护罩修复', lore: '尸犬王·獠：骨冠金链、胸口嵌诡石。会蓄力扑罩、召唤小犬，击杀掉装备【犬王獠牙】。' },
  { type: 'boss', icon: '🎭', tier: '首领', weak: '全塔集火 · 燃火斩留给它', lore: '诡将·无面：无面骨面具、红角长戟。残血狂怒、召唤尸犬，是荒原夜里最深的噩梦。' }
];
// ---- 夜晚异象（随机）----
DL.NIGHT_MODS = [
  { id: 'none', name: '寻常永夜', desc: '诡潮如常', hpMul: 1, spdMul: 1, dropBonus: 0 },
  { id: 'blood', name: '血月狂潮', desc: '诡物更凶，掉落更多诡石', hpMul: 1.18, spdMul: 1.05, dropBonus: 1 },
  { id: 'quiet', name: '寂夜', desc: '诡潮稀疏，喘息之夜', hpMul: 0.92, spdMul: 0.95, dropBonus: 0 },
  { id: 'frenzy', name: '疾风诡潮', desc: '诡物来得又快又急', hpMul: 0.95, spdMul: 1.22, dropBonus: 0 }
];
DL.rollNightMod = function (state) {
  var rng = DL.makeRng((state.worldSeed || 1) ^ Math.imul(state.day || 1, 104729));
  var roll = rng();
  var mod = state.day <= 2 ? DL.NIGHT_MODS[0]
    : (roll < 0.5 ? DL.NIGHT_MODS[0] : roll < 0.68 ? DL.NIGHT_MODS[1]
      : roll < 0.84 ? DL.NIGHT_MODS[2] : DL.NIGHT_MODS[3]);
  var dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  var dirIdx = Math.floor(rng() * 8);
  state.nightMod = { id: mod.id, name: mod.name, desc: mod.desc, hpMul: mod.hpMul,
    spdMul: mod.spdMul, dropBonus: mod.dropBonus,
    dir: dirs[dirIdx], dirAngle: -Math.PI / 2 + dirIdx * Math.PI / 4 };
  return state.nightMod;
};

// ---- 画质档位（v6.2）：3D 营地 + 2D 画布渲染精度，设置面板可切换 ----
// 数字只在档位表里调；dpr 越高越清晰也越耗电，shadow 是阴影贴图边长，
// aniso 是纹理各向异性过滤（斜视角地面更清晰）。默认高清，老旧手机可切流畅。
// v6.3 终极画质：默认「极致」= 全程拉满——超采样 DPR、4096 阴影、16x 各向异性、
// 真实法线贴图、几何细分翻倍、辉光后处理。低端机可在设置里切「流畅/标准」保帧率。
// dprMul = 对设备像素比的超采样倍率（>1 即超采样，普通 1x 屏也变清晰）；dprCap = 绝对上限。
DL.QUALITY_KEY = 'dl_quality_v2';
DL.QUALITY = {
  low:  { name: '流畅', dprMul: 1,   dprCap: 1,   shadow: 512,  aniso: 1,  exposure: 1.14, bloom: false, subdiv: 1 },
  mid:  { name: '标准', dprMul: 1,   dprCap: 1.5, shadow: 1024, aniso: 4,  exposure: 1.20, bloom: false, subdiv: 1 },
  high: { name: '高清', dprMul: 1.5, dprCap: 2.5, shadow: 2048, aniso: 8,  exposure: 1.24, bloom: true,  subdiv: 2 },
  ultra:{ name: '极致', dprMul: 2,   dprCap: 3,   shadow: 4096, aniso: 16, exposure: 1.28, bloom: true,  subdiv: 3 }
};
DL.QUALITY_ORDER = ['low', 'mid', 'high', 'ultra'];
DL.Quality = {
  load: function () {
    var lv = 'ultra';                      // 默认极致（画质拉满）
    try { lv = localStorage.getItem(DL.QUALITY_KEY) || 'ultra'; } catch (e) {}
    if (!DL.QUALITY[lv]) lv = 'ultra';     // 脏数据兜底
    return lv;
  },
  save: function (lv) {
    if (!DL.QUALITY[lv]) return;
    try { localStorage.setItem(DL.QUALITY_KEY, lv); } catch (e) {}
  },
  get: function () { return DL.QUALITY[this.load()]; },
  level: function () { return this.load(); },
  cycle: function () {                     // 点一次换下一档，循环
    var i = DL.QUALITY_ORDER.indexOf(this.load());
    var next = DL.QUALITY_ORDER[(i + 1) % DL.QUALITY_ORDER.length];
    this.save(next);
    return next;
  },
  // 实际渲染像素比：设备像素比 × 超采样倍率，再压到上限内
  dpr: function (q) {
    q = q || this.get();
    var base = window.devicePixelRatio || 1;
    return Math.min(Math.max(base, 1) * (q.dprMul || 1), q.dprCap || 1);
  },
  // 把当前档位应用到所有渲染模块（模块可能尚未构建，各自做存在性判断）
  apply: function () {
    var q = this.get();
    if (DL.Camp3D && DL.Camp3D.applyQuality) DL.Camp3D.applyQuality(q);
    if (DL.Game && DL.Game.resizeCanvas) DL.Game.resizeCanvas();
  }
};
