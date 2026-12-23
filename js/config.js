// config.js —— 全局数值表（调平衡只改这里，逻辑不用动）
window.DL = window.DL || {};

DL.CONFIG = {
  // v8 真·无缝大地图：世界从 2240×1260 扩到 4800×2800（面积约 4.8 倍），
  // 护罩仍居中且尺寸不变。关键区别：相机不再 fit 整个世界，默认只显示
  // VIEW_SPAN_W 宽的局部视野并跟随玩家（饥荒/星露谷式滚动探索），配小地图导航。
  WORLD_W: 4800,
  WORLD_H: 4400, // v15 小说南北骨架：北江北→江南→关西→镇诡关→南关东
  CORE_X: 2050,              // v15 71号站：江北荒原北部（游戏扩写，借原著37号站北部深处方位）
  CORE_Y: 860,
  VIEW_SPAN_W: 1248,         // v27.1 地图等比放大 k=1.25（1560/1.25）：只改渲染视野常量，格子坐标/存档不动；越小角色越大
  RESOURCE_MAX_D: 1950,      // 资源点最大分布半径
  SITE_MAX_D: 2180,          // 探索点最大分布半径
  ENEMY_SPAWN_R: 940,        // 诡物出生半径（相对核心固定，保证夜战时长可控且更短）

  DAY_DURATION: 105,         // v8 白天略缩：115s → 105s，配合大地图节奏（夜晚也同步缩短）
  DAY_START_MIN: 360,        // 游戏时钟：伪昼 06:00 开始
  DAY_END_MIN: 1080,         // 18:00 自动入夜（720 游戏分钟 / 白天时长按上面对应）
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
    crate: { name: '前人遗箱', amount: 30, color: '#e8b45a', res: 'mixed', tick: 0.30 } // v13 稀有：每天至多1只、只在远荒，量大才珍贵
  },

  // v7 荒原探索点：白天走去探索，触发事件拿资源/招募/剧情，是核心玩法钩子。
  // 每天黎明随资源点一起刷新，分布在罩外远处；走近点击即花费游戏时间探索。
  SITES: {
    ruin:   { name: '荒原遗迹', icon: '遗', color: '#b9a6e8', costMin: 45, channelSec: 5, foodCost: 2, desc: '倒塌的古驿站，也许还留着前人的东西。' },
    refugees:{ name: '流民营地', icon: '民', color: '#8fd6a8', costMin: 40, channelSec: 4, foodCost: 0, desc: '火光引来的流民，或许能说服他们加入。' },
    lair:   { name: '诡物巢穴', icon: '巢', color: '#e87a7a', costMin: 55, channelSec: 6, foodCost: 3, desc: '黑雾汇聚之地，清剿可得大量诡石，但有风险。' },
    caravan:{ name: '荒原商队', icon: '商', color: '#e8c07a', costMin: 35, channelSec: 4, foodCost: 1, desc: '往来的行商，能换到稀缺物资。' },
    // v13 探索扩容：遗迹/废弃站点花时间搜刮，宝箱/异宝/蓝图掉落；势力可攻打
    abandoned:{ name: '废弃站点', icon: '站', color: '#c2a472', costMin: 60, channelSec: 6, foodCost: 3, desc: '冷火盆与残墙，前人撤走时没带走的东西还在。' },
    chest:  { name: '荒原宝箱', icon: '宝', color: '#ffd058', costMin: 40, channelSec: 5, foodCost: 2, desc: '半埋在冻土里的铁箍宝箱，锁已锈死，撬开要花时间。' },
    faction:{ name: '丘壑王家站·外寨', icon: '寨', color: '#e85a4e', costMin: 70, channelSec: 8, desc: '王家外寨城墙400、守军驻守。攻下粮仓与图卷归你，不直接掉诡石，夜里会有诡潮报复。', wallHp: 400, foodCost: 6 }
  },
  // v13 掉落池：蓝图（永久增益/解锁）与异宝（种子/天材地宝），诡石仍只从击杀来
  DROP_BLUEPRINTS: [
    { id: 'bp_tower', name: '箭塔蓝图·连发机括', desc: '全箭塔伤害 +10%' },
    { id: 'bp_wall', name: '城墙蓝图·荆棘桩', desc: '庇护罩上限 +40' },
    { id: 'bp_farm', name: '农田蓝图·引水渠', desc: '农田黎明产粮 +4/座' },
    { id: 'bp_cannon', name: '玄武炮塔蓝图', desc: '解锁后期建筑「玄武炮塔」' },
    { id: 'bp_tiandao', name: '天道炮蓝图', desc: '解锁战略建筑「天道炮」· 雨季首领/势力同盟掉落' }
  ],
  DROP_TREASURES: [
    { id: 'monkeyshroom', name: '猴头菇种子', desc: '农田异宝' },
    { id: 'wormseed', name: '肉诡子母种', desc: '农田异宝' },
    { id: 'treasure', name: '天材地宝·诡草', desc: '诡火升7级材料' }
  ],
  // v26.1 高级诡物掉落：不只诡石——蓝图/异宝/高级材料/武器装备（概率掉，落地拾取，黎明清扫入账）
  // 普通尸犬/猎尸犬只掉诡石，保前期经济；材料拾取补罩，装备永久加攻，蓝图/异宝走既有池
  LOOT: {
    mist:    { material: { name: '雾凝珠', chance: 0.20 } },
    worm:    { material: { name: '肉诡筋', chance: 0.25 }, treasure: 0.06 },
    monkey:  { treasure: 0.05 },
    brute:   { material: { name: '巨诡骨', chance: 0.55 }, equip: { name: '独眼骨锤', dmg: 3, chance: 0.18 }, treasure: 0.08 },
    splitter:{ material: { name: '裂口诡牙', chance: 0.50 }, equip: { name: '裂口双刃', dmg: 2, chance: 0.10 }, treasure: 0.12 },
    bonewing:{ material: { name: '骨翼膜', chance: 0.60 }, equip: { name: '骨翼刃', dmg: 2, chance: 0.15 }, blueprint: 0.05 },
    bride:   { material: { name: '轿木芯', chance: 0.70 }, equip: { name: '嫁衣绣针', dmg: 3, chance: 0.35 }, treasure: 0.20, blueprint: 0.12 },
    dogking: { material: { name: '犬王骨', chance: 0.80 }, equip: { name: '犬王獠牙', dmg: 2, chance: 1 }, blueprint: 0.15 },
    boss:    { material: { name: '诡将甲片', chance: 1, count: 2 }, equip: { name: '无面诡刃', dmg: 5, chance: 1 }, treasure: 0.50, blueprint: 0.25 }
  },
  SITE_COUNT: 5,             // 每天刷新的探索点数量（随营地等级+1）

  // v7 章节任务链：跟着原著《我在永夜打造庇护所》一步步推进，给玩家明确目标。
  // 每完成一步推进下一步，形成"探索→建设→守夜"的核心循环驱动。
  CHAPTERS: [
    { id: 'light',  title: '重燃诡火',   desc: '在祭坛周围立起第一座建筑，让71号站重新有了灯火。', check: 'buildAny' },
    { id: 'scout',  title: '探查荒原',   desc: '白天走出护罩，探索一处荒原遗迹或流民营地。', check: 'exploreAny' },
    { id: 'wall',   title: '立起城墙',   desc: '石砌城墙撑起庇护罩，为营地挡下第一波诡潮。', check: 'buildWall' },
    { id: 'survive',title: '守住七夜',   desc: '守住七个夜晚，让火光在朔风荒原站稳脚跟。', check: 'survive7' },
    { id: 'expand', title: '扩建营地',   desc: '用诡火升级营地，从孤站扩成村落。', check: 'tier3' },
    { id: 'greatwall', title: '万里长城', desc: '终极天灾降临前，把防线连成横贯荒原的长城。', check: 'tier5' },
    { id: 'liqingming', title: '十步杀一人', desc: '第5日李青明报救命之恩，无条件跟随入站。', check: 'liJoined' },
    { id: 'cultivators', title: '问道开坛', desc: '建问道台，培养3名修行者守夜。', check: 'cultivators3' },
    { id: 'rainseason', title: '雨季怪潮', desc: '第9-11夜雨季无尽怪潮：危险，也是异宝蓝图材料丰收季。', check: 'rainSurvived' },
    { id: 'factions', title: '势力纵横', desc: '与任一城池/势力结盟，或攻下一处势力据点。', check: 'factionDone' },
    { id: 'tiandao', title: '天道炮', desc: '取得蓝图并建起天道炮，一炮镇雨夜。', check: 'tiandaoBuilt' },
    { id: 'capital', title: '江北立城', desc: '与江北主城结盟，让71号站成为防线一城。', check: 'capitalAllied' }
  ],

  // v9 严格按《三千庇护》/《我在永夜打造庇护所》设定集重做建筑体系。
  // 前期（生存期 1—18 章）：诡火、捕兽夹、农田、袖珍小屋/木屋、城墙、地刺、哨塔、箭塔(→箭堡)、祭塔。
  // 后期战略/蓝图建筑（玄武炮塔等）不在前期建造栏，需击杀首领掉蓝图或天道赐福解锁。
  // 设定外的寒霜塔/药棚/仓库/诡火灯塔保留类型定义仅为兼容旧存档与 3D 模型，不出现在建造栏。
  BUILD: {
    // ---- 前期·生存基础 ----
    tower:  { name: '箭塔', wood: 18, stone: 10, scrap: 0,  hp: 85,  range: 215, dmg: 11, cd: 0.55, era: 'early', lore: '林夜生存期第一座防御工事，4 级升「箭堡」' },
    wall:   { name: '石砌城墙',   wood: 6,  stone: 16, scrap: 0,  hp: 260, shieldBonus: 35, era: 'early', lore: '第一堵环状城墙以 200 枚诡石建成，可耗诡石修复' },
    trap:   { name: '捕兽夹', wood: 8,  stone: 4,  scrap: 0,  hp: 40,  range: 92,  dmg: 16, cd: 1.5, era: 'early', lore: '早期猎杀诡物、换取第一桶金的工具' },
    farm:   { name: '农田', wood: 12, stone: 2,  scrap: 0,  hp: 55,  era: 'early', lore: '种田（猴头菇、诡石矿脉种子），保障粮秣' },
    hut:    { name: '居民房', wood: 14, stone: 6,  scrap: 0,  hp: 80,  era: 'early', lore: '袖珍小屋→木屋；入夜后非战斗人员躲进去' },
    spike:  { name: '地刺', wood: 6,  stone: 8,  scrap: 0,  hp: 60,  range: 74,  dmg: 9,  cd: 0.9, era: 'early', lore: '贴地防御工事，专啃靠近护罩的诡物' },
    watch:  { name: '哨塔', wood: 16, stone: 8,  scrap: 2,  hp: 70,  era: 'early', lore: '崛起期与城墙/祭塔/农田构成完整防御生态' },
    altar:  { name: '祭塔', wood: 20, stone: 16, scrap: 6,  hp: 90,  era: 'early', unlockTier: 2, lore: '献祭诡物尸体获取资源' },
    // ---- 添薪续火（动作，非建筑）----
    repair: { name: '添薪续火', wood: 10, stone: 5, scrap: 2, heal: 25, shieldHeal: 70 },
    // ---- 后期·蓝图解锁（击杀首领掉落 / 天道赐福）----
    cannon: { name: '玄武炮塔', wood: 22, stone: 26, scrap: 6, hp: 120, range: 215, dmg: 34, cd: 1.9, splash: 62, era: 'late', blueprint: 'cannon' },
    xiulian: { name: '问道台', wood: 24, stone: 18, scrap: 8, hp: 105, era: 'v30', unlockTier: 2, lore: '修行者打坐炼气之地；每座容纳2名修行者，黎明招募/精进' },
    forge: { name: '铸兵坊', wood: 26, stone: 22, scrap: 6, hp: 115, era: 'v30', unlockTier: 2, lore: '以高级材料铸造领主武器：诡刃→镇诡剑→天道剑' },
    tiandao: { name: '天道炮', wood: 36, stone: 42, scrap: 24, hp: 190, range: 370, dmg: 125, cd: 4.2, splash: 118, era: 'v30', blueprint: 'tiandao', lore: '引诡火与天雷的战略炮；雨季怪潮的镇潮重器' },
    // ---- 设定外类型：仅兼容旧存档 / 3D 模型 / 图鉴文案，不进建造栏 ----
    frost:  { name: '寒霜塔', wood: 16, stone: 14, scrap: 10, hp: 75, range: 185, dmg: 4, cd: 0.8, slow: 0.45, slowDur: 1.6, era: 'legacy' },
    medic:  { name: '药棚', wood: 20, stone: 8, scrap: 4, hp: 70, era: 'legacy' },
    warehouse:{ name: '仓库', wood: 26, stone: 18, scrap: 0, hp: 110, era: 'legacy' },
    gen:    { name: '诡火灯塔', wood: 14, stone: 10, scrap: 8, hp: 60, era: 'legacy' }
  },
  // 建造栏顺序（严格前期设定；玄武炮以「蓝图未解锁」占位卡出现）
  BUILD_ORDER: ['tower', 'trap', 'farm', 'hut', 'spike', 'watch', 'altar', 'repair', 'cannon', 'xiulian', 'forge', 'tiandao', 'expand'],
  // 蓝图：后期建筑靠击杀首领掉落或天道赐福（设定集「翠雨天降 / 天道赐福」）解锁
  BLUEPRINTS: {
    cannon: { name: '玄武炮塔蓝图', build: 'cannon', desc: '击杀诡将·无面掉落，或天道赐福三选一', icon: '图' },
    tiandao: { name: '天道炮蓝图', build: 'tiandao', desc: '雨季守满一夜/势力结盟/高级诡物掉落', icon: '炮' }
  },
  // 环状城墙：沿护罩内缘 12 等分分段吸附，逐段拼成环（设定集「城墙 / 环状城墙」）
  // v11.1 建造队列（Evan 定版）：普通建筑耗木/石 + 建造时间，单队列依次施工；
  // 诡石可加速瞬间完工（1 枚抵 4 秒）。诡火/环墙本就只耗诡石，瞬间建成。
  BUILD_TIME: { tower: 35, trap: 15, farm: 25, hut: 30, spike: 20, watch: 35, altar: 45, cannon: 60, xiulian: 50, forge: 50, tiandao: 90, frost: 35, medic: 30, warehouse: 40, gen: 35 },
  ACCEL_SEC_PER_SCRAP: 30, // Evan: 1 诡石 = -30 秒
  WALL_SEGMENTS: 12,
  WALL_RADIUS: 248,
  // 居民房：夜里庇护非战斗人员（流民）；无房则黎明有人心/物资损失
  SHELTER_CAP: 4,           // 每座居民房可容纳的流民数
  SHELTER_LOSS: 6,          // 无庇护时每名流民造成的诡火损失
  // 前期建筑产出
  FARM_YIELD: 9,            // 每座农田黎明产木材
  FARM_FOOD: 8,             // 每座农田黎明产粮食
  FOOD_PER_RESIDENT: 1,     // 每名居民黎明耗粮 1
  WATCH_RANGE: 0.10,        // 每座哨塔：全塔射程 +10%
  ALTAR_SCRAP: 1,           // 每座祭塔：每次击杀额外诡石
  // v11 站点：无传送，只能走路抵达；点燃诡火揭开该区域迷雾（文明6式）。
  // igniteCost 诡石：初级站 3 枚，高级站递增。revealR = 点燃后揭图半径。
  FOG: { PLAYER_R: 360, SCOUT_R: 320, HOME_R: 760 },
  MOUNTS: { walk: { name: '步行', speedMul: 1 }, horse: { name: '驿马', speedMul: 1.6, locked: true } }, // 代步工具后期解锁（桩）
  // v15 小说地图骨架（accuracy-notes）：自北向南 江北荒原→大江→江南→关西平原→镇诡关→关东平原；
  // 北海岸江北防线、西江西山脉、东大陆腹地占位。细微改动：71号站/极寒窟/拍卖周期为游戏扩写。
  REGIONS: [
    { id:'northsea', name:'北海 · 海底诡潮', y0:0, y1:300, color:'rgba(20,58,84,0.72)', labelX:2400, labelY:150 },
    { id:'jiangbei', name:'江 北 荒 原', y0:300, y1:1650, color:'rgba(92,72,42,0.10)', labelX:1400, labelY:620 }, // v27.1 标签西移，避开江北防线地标图标压字,
    { id:'river', name:'大 江', y0:1650, y1:1780, color:'rgba(24,78,98,0.78)', labelX:2400, labelY:1715 },
    { id:'jiangnan', name:'江 南', y0:1780, y1:2550, color:'rgba(42,92,52,0.30)', labelX:2400, labelY:1920 },
    { id:'guanxi', name:'关 西 平 原', y0:2550, y1:3350, color:'rgba(96,84,44,0.13)', labelX:2400, labelY:2700 },
    { id:'zhengui', name:'镇 诡 关', y0:3350, y1:3480, color:'rgba(90,40,36,0.28)', labelX:1750, labelY:3415 },
    { id:'guandong', name:'关 东 平 原', y0:3480, y1:4400, color:'rgba(76,58,38,0.16)', labelX:2400, labelY:3650 }
  ],
  LANDMARKS: [
    { id:'northwall', name:'江北防线', x:2050, y:300, icon:'防', tier:5, desc:'北海岸170km防线·防海底诡潮（后期建造目标）' },
    { id:'port', name:'港口', x:3350, y:350, icon:'港', tier:4, desc:'江北防线港口（占位）' },
    { id:'xiyang', name:'夕阳城', x:3000, y:560, icon:'夕', tier:4, desc:'江北城池（占位）' },
    { id:'pingcheng', name:'平城', x:920, y:1080, icon:'平', tier:4, desc:'荒原以西天然诡火区（占位）' },
    { id:'capital', name:'江北城 · 拍卖会', x:3920, y:980, icon:'城', tier:5, desc:'宏大主城·坊市在城西·7游戏天大拍（剧情解锁）' },
    { id:'danzong', name:'丹宗', x:2750, y:2150, icon:'丹', tier:5, desc:'江南炼丹势力（中期占位）' },
    { id:'yaowang', name:'药王谷', x:3300, y:2330, icon:'药', tier:5, desc:'江南炼丹势力（中期占位）' },
    { id:'guanxi', name:'关西站点群', x:2400, y:2980, icon:'站', tier:5, desc:'站点密集·遍地农田（后期占位）' },
    { id:'zhengui', name:'镇诡关', x:2400, y:3415, icon:'关', tier:5, desc:'237km废弃防线·关东关西咽喉（后期占位）' },
    { id:'line7', name:'7号防线', x:2400, y:4180, icon:'防', tier:5, desc:'97km守关东海岸（远期占位）' },
    { id:'jiangxi', name:'江西山脉', x:330, y:1900, icon:'山', tier:5, desc:'西海岸连绵山脉·天然屏障（占位）' },
    { id:'huangquan', name:'黄泉口峡谷', x:4520, y:1500, icon:'泉', tier:5, desc:'大陆腹地方向·节点缺口（远期占位，方位低置信）' },
    { id:'xuanwu', name:'玄武一号前线', x:4520, y:2350, icon:'玄', tier:5, desc:'永夜西部前线（远期占位）' }
  ],
  // v30 势力城池：地图地标不再只是占位——亲至交涉：赠礼/结盟/攻打
  FACTIONS: [
    { id:'capital', landmark:'capital', name:'江北主城', kind:'主城', power:120, gift:{food:20,wood:20}, allyCost:30, desc:'江北防线中枢，商行与拍卖会所在。结盟后每3日送粮与诡石。', reward:'同盟贡给 · 天道炮蓝图线索' },
    { id:'xiyang', landmark:'xiyang', name:'夕阳城', kind:'城池', power:70, gift:{food:14,stone:10}, allyCost:18, desc:'荒原东侧城池，墙高粮足，守军善守。', reward:'同盟送石料与粮食' },
    { id:'pingcheng', landmark:'pingcheng', name:'平城', kind:'城池', power:55, gift:{wood:16,food:10}, allyCost:14, desc:'天然诡火区旁的旧城，流民与猎户聚居。', reward:'同盟送木材与流民' },
    { id:'danzong', landmark:'danzong', name:'丹宗', kind:'修行势力', power:85, gift:{scrap:8,food:8}, allyCost:22, desc:'江南炼丹势力，修行者众多，丹药可助突破境界。', reward:'修行者突破加速 · 异宝' },
    { id:'yaowang', landmark:'yaowang', name:'药王谷', kind:'修行势力', power:65, gift:{food:12,scrap:6}, allyCost:16, desc:'药香谷地，治伤续命，雨季后最懂诡毒。', reward:'黎明回诡火 · 解毒异宝' },
    { id:'wangfaction', landmark:null, station:'wang', name:'丘壑王家', kind:'地方势力', power:60, gift:{wood:14,stone:14}, allyCost:15, desc:'王家站点势力，与71号站相望，可战可和。', reward:'停战/同盟 · 外寨粮仓' }
  ],
  // v30 雨季：原著雨季极危险、无尽怪潮，但资源/异宝/蓝图/材料大量掉落
  RAIN: { firstDay: 9, length: 3, cycle: 14, lootMul: 2.2, scrapMul: 2, waveMul: 1.45, reinforceCap: 48 },
  SITE_TIERS: { refugees:[520,950], caravan:[650,1100], ruin:[950,1550], abandoned:[1050,1700], chest:[900,1800], lair:[1500,2250], faction:[1600,2300] },
  STATIONS: [
    { id: 's71',    name: '71 号站',     x: 2050, y: 860,  icon: '火', tier: 1, igniteCost: 0, revealR: 760, desc: '江北荒原北部孤站，你用三枚诡石重燃诡火', home: true },
    { id: 's37',    name: '37 号站点',   x: 1450, y: 1180, icon: '弃', tier: 1, igniteCost: 3, revealR: 820, desc: '荒原北部深处旧站，冷火盆尚存' },
    { id: 'wang',   name: '丘壑王家站', x: 2280, y: 1340, icon: '王', tier: 2, igniteCost: 6, revealR: 820, desc: '王家势力站点，与37号站相望' },
    { id: 'mount',  name: '无名山',     x: 2920, y: 1260, icon: '山', tier: 3, igniteCost: 10, revealR: 900, desc: '江北荒原孤山，非山脉；中期迁营之地' },
    { id: 'market', name: '江北坊市',   x: 3520, y: 1040, icon: '市', tier: 2, igniteCost: 6, revealR: 860, desc: '江北城城西，数百里最大坊市；点燃解锁拍卖会' },
    { id: 'cold',   name: '极寒窟',     x: 820,  y: 620,  icon: '寒', tier: 4, igniteCost: 15, revealR: 900, desc: '西北远征点（游戏扩写，后期）' },
    { id: 'jiangnan', name: '江南驿站', x: 2050, y: 2250, icon: '江', tier: 4, igniteCost: 20, revealR: 900, desc: '南下江南落脚点（后期）' },
    { id: 'guanxi', name: '关西站点', x: 2050, y: 3000, icon: '西', tier: 5, igniteCost: 25, revealR: 900, desc: '关西平原站点（后期）' },
    { id: 'guandong', name: '关东站点', x: 2050, y: 3850, icon: '东', tier: 5, igniteCost: 30, revealR: 900, desc: '镇诡关以南关东站点（远期）' }
  ],
  STATION_CLICK_RADIUS: 62,
  GEN_RATE: 0.20,            // 兼容旧「诡火灯塔」存档：全塔射速 +20%
  GEN_DMG: 0.15,             // 兼容旧存档：全塔伤害 +15%
  SACRIFICE_TOWER_DMG: 0.12,   // 每次燃命：全箭塔伤害 +12%

  SLOT_RADIUS: 208,  // 兼容旧档/3D 动画相位的默认环半径（新建筑位置由玩家点击决定）
  SLOT_COUNT: 8,
  BUILD_CLICK_RADIUS: 34,    // 兼容旧逻辑的点击判定半径
  // v8 自由选址：建筑可点在营地内任意合法位置，需满足下列约束
  BUILD_MIN_D: 70,           // 离祭坛最小距离（不压住诡火；v9.1 从 92 放宽）
  BUILD_MAX_D: 300,          // 离祭坛最大距离（≈庇护罩内缘，随营地等级放宽；v9.1 从 268 放宽）
  BUILD_GAP: 62,             // 建筑彼此最小间距，避免重叠（v9.1 从 76 缩小，让自由选址真正摆得开）
  SHIELD_RADIUS: 294,        // 庇护罩光圈半径（2D 俯视，光圈边缘即生死线）
  SHIELD_RED_BUILDINGS: 5,   // 建筑数达到此值，庇护罩由蓝白小罩升为红色大罩
  SHIELD_MAX_HP: 340,        // 庇护罩血量：诡物必须先攻破护罩才能进营
  SHIELD_DAWN_RESTORE: 0.60, // 黎明护罩自动恢复比例（其余靠添薪续火修）

  // 敌人原型（实际血量/速度/伤害按天数在 enemyStats 里成长）
  ENEMY: {
    walker: { name: '尸犬', hp: 30,  speed: 56, dmg: 8,  r: 12, cd: 1.0, color: '#3a3f47', drop: 1 },  // 开局诡物：四足尸犬，黑甲红眼
    runner: { name: '猎尸犬', hp: 22,  speed: 102, dmg: 5,  r: 9,  cd: 0.75, color: '#4a4038', drop: 1 },
    brute:  { name: '独眼巨诡', hp: 175, speed: 36, dmg: 20, r: 20, cd: 1.3, color: '#3a3f4a', drop: 3 },
    dogking:{ name: '尸犬王·獠', hp: 260, speed: 40, dmg: 17, r: 27, cd: 1.25, color: '#241f26', drop: 12 }, // 精英：扑击+召唤小犬，掉诡石+装备
    boss:   { name: '诡将·无面', hp: 400, speed: 30, dmg: 24, r: 30, cd: 1.4, color: '#241f2e', drop: 15 },
    mist:   { name: '雾行者', hp: 46, speed: 74, dmg: 10, r: 13, cd: 1.0, color: '#5a6a7a', drop: 2 },
    splitter:{ name: '裂口诡', hp: 120, speed: 42, dmg: 14, r: 19, cd: 1.15, color: '#4a2e3a', drop: 3 },
    bonewing:{ name: '骨翼诡', hp: 85, speed: 88, dmg: 13, r: 15, cd: 1.05, color: '#6a6250', drop: 3 },
    // 原著签名诡物（Evan 纲领 2026-12-22）
    monkey: { name: '猴头鬼', hp: 26, speed: 96, dmg: 6,  r: 11, cd: 0.8, color: '#3d4754', drop: 1 },
    worm:   { name: '肉虫诡', hp: 40, speed: 48, dmg: 12, r: 13, cd: 1.2, color: '#5c3a47', drop: 2 },
    bride:  { name: '轿子女诡', hp: 220, speed: 34, dmg: 18, r: 20, cd: 1.3, color: '#24293b', drop: 6 }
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
  // 原著诡物入场：猴头鬼第2夜、肉虫诡第4夜、轿子女诡第6夜压轴
  if (day >= 2) for (i = 0; i < Math.min(4, day - 1); i++) list.push('monkey');
  if (day >= 4) for (i = 0; i < Math.min(3, day - 3); i++) list.push('worm');
  if (day === 6 || day >= 9) list.push('bride');
  if (day === 3 || day === 6 || day >= 8) list.push('dogking');
  if (day === 5 || day === 7 || day >= 9) list.push('boss');
  return list;
};

// 按天数给敌人属性加成
DL.enemyStats = function (type, day) {
  var b = DL.CONFIG.ENEMY[type];
  var s = 1 + (day - 1) * 0.09; // v12 平衡：夜3/5尖峰软化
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
DL.rollWeather = function (state) { state.weather = { kind: 'clear', name: '', icon: '', desc: '' }; return state.weather; };
DL.weatherMods = function () { return { move: 1, gather: 1, enemySpeed: 1, towerRange: 1, towerCd: 1 }; };
// ---- 营地扩建：孤站→营地→村落→城镇→巨城 ----
// ---- v10.4 诡火升级 + 环状城墙（严格按原著《我在永夜打造庇护所》）----
// 原著规则：打造/升级建筑只消耗诡石，无需其他材料（第19章）。
// 诡火：1→2 = 10 诡石，安全区直径 10m→20m（第19章+设定集）；
//       5→6 = 500 诡石，直径 1000m→2000m；6→7 = 1000 诡石 + 天材地宝任意一
//       （诡草/七星草，第160章）。中间档原著未逐档给出，按曲线外推并标注。
//       每次升级三选一升级方向（第160章：降炮塔消耗/增强震慑/降农作物成熟时间等）。
// 城墙：以诡火为圆心的环墙，直径=1级诡火安全区（10m），周长约32m，
//       10 诡石/米 → 建墙 320；升2级 50/米 → 1600（第19章，5倍）；
//       后续每米价（第160章）：3级500 / 4级1000 / 5级2000。
// 游戏缩放：环墙半径取 WALL_RADIUS(248)，周长按原著 32m 计价（不随护罩放大）；
// 安全区直径映射为护罩半径 +24/级、诡火上限 +20/级、震慑减速 3%/级。
DL.FIRE = {
  MAX_LV: 7,
  COST: { 2: 10, 3: 40, 4: 120, 5: 250, 6: 500, 7: 1000 },  // 升到该级的诡石（2/6/7级原著值，3-5级外推）
  DIAMETER: { 1: 10, 2: 20, 3: 50, 4: 150, 5: 1000, 6: 2000, 7: 4000 }, // 安全区直径 m（1/2/5/6 原著值）
  SHIELD_R_PER_LV: 24, CORE_HP_PER_LV: 20, DETER_PER_LV: 0.03,
  TREASURE_LV: 7,   // 升7级需天材地宝（诡草/七星草）：游戏暂无此道具，祭塔献祭可产出，见 base.js
  DIRS: [
    { id: 'towerCost', name: '降低炮塔消耗', desc: '箭塔/玄武炮造价 -15%' },
    { id: 'deter',     name: '增强震慑',     desc: '诡物在罩外移速再 -6%' },
    { id: 'farm',      name: '农作物速熟',   desc: '农田黎明产出 +60%' },
    { id: 'shield',    name: '护罩坚韧',     desc: '庇护罩上限 +60' },
    { id: 'core',      name: '诡火旺盛',     desc: '诡火上限 +30 并回满' },
    { id: 'towerDmg',  name: '炮塔增伤',     desc: '全塔伤害 +10%' }
  ]
};
DL.WALL_RING = {
  METERS: 32,                                            // 环墙周长（原著直径10m→周长≈32m）
  PER_METER: { 1: 10, 2: 50, 3: 500, 4: 1000, 5: 2000 }, // 升到该级每米诡石（原著值）
  HP: { 1: 1200, 2: 2600, 3: 5600, 4: 12000, 5: 26000 },
  SHIELD_BONUS: { 1: 100, 2: 180, 3: 300, 4: 460, 5: 680 },
  MAX_LV: 5
  // 质变（原著方向）：3级荆棘反甲（反伤20%）/ 4级诡血纹路（夜里缓回墙血）/ 5级禁飞（骨翼诡也得啃墙）
};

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
// v9.1 自由选址后，旧「槽位数」只用于 3D 动画相位/兼容字段，不再限制建筑数量。
// 实际上限由可建面积 + BUILD_GAP 自然决定，这里给一个宽松的结构性上限防止异常存档撑爆。
DL.freeBuildCap = function (state) {
  return DL.slotCount(state) + DL.CONFIG.WALL_SEGMENTS + 12;
};

// ---- 诡物图鉴 v26（12种全收录，击杀解锁；卡面用 v25 AI 站立精灵）----
// name/tier/first(首现) / origin(来历) / skill(习性技能) / weak(打法) / lore(守夜人批注)
// dog=小尸犬：犬王/诡将召唤的幼犬，战斗按尸犬结算，图鉴随尸犬击杀一并解锁(alias)。
DL.CODEX = [
  { type: 'walker', name: '尸犬', tier: '普通', first: '第1夜', weak: '箭塔集火 · 捕兽夹/地刺贴罩边',
    origin: '永夜里最常见的诡物，荒原上饿死的野犬被黑雾浸透，披上黑甲、长出骨面具，成群围猎火光。',
    skill: '成群扑罩啃咬，单只不强，靠数量磨护罩。',
    lore: '守夜人批注：第一夜听见的抓挠声，就是它。火在，它们只敢在罩外转。' },
  { type: 'runner', name: '猎尸犬', tier: '普通', first: '第2夜', weak: '寒霜减速 · 提前集火',
    origin: '尸犬中的猎手，身形瘦长、四肢如柴，专挑落单与火光边缘下口。',
    skill: '速度极快，贴近护罩时蓄力疾扑（短暂加速近一倍），塔容易跟丢。',
    lore: '守夜人批注：它不跟你耗，它抢在箭落下之前先咬一口罩。' },
  { type: 'monkey', name: '猴头鬼', tier: '普通', first: '第2夜', weak: '箭塔点杀 · 残血收割',
    origin: '荒原枯林里吊死的猿猴头颅被永夜唤醒，身子小、爪子利，专学人声引人出罩。',
    skill: '移速快、血薄，混在犬群里窜跳，啃罩频率高。',
    lore: '守夜人批注：夜里听见有人喊你名字，先数一遍营里的人头。' },
  { type: 'dogking', name: '尸犬王·獠', tier: '精英', first: '第3夜', weak: '精英优先 · 躲扑击后集火',
    origin: '犬群之王，骨冠金链，胸口嵌着一枚诡石。荒原的尸犬都听它的哨。',
    skill: '蓄力扑罩（1.6 倍伤害+大震屏），周期召唤两只小尸犬；击杀掉装备【犬王獠牙】与物资。',
    lore: '守夜人批注：第三夜它来试你的罩。獠牙是好东西，前提是你活着捡。' },
  { type: 'dog', name: '小尸犬', tier: '普通', first: '犬王召唤', alias: 'walker', weak: '炮塔溅射 · 别让它贴罩',
    origin: '尸犬王与诡将豢养的幼犬，骨刺未硬、红眼未退，听哨声从黑雾里窜出护主。',
    skill: '随召唤成对出现，扑向护罩分散塔火，为犬王扑击打掩护。',
    lore: '守夜人批注：小犬先到，犬王不远。听见幼犬呜咽，就该把塔切到精英优先。' },
  { type: 'mist', name: '雾行者', tier: '进阶', first: '第4夜', weak: '炮塔溅射成片驱散',
    origin: '没有实体的诡物，黑雾凝成人形，脸是空的。它不是走来的，是雾自己站了起来。',
    skill: '移速偏快、成群涌现，单点箭矢效率低，溅射一炮散一片。',
    lore: '守夜人批注：雾最浓的那晚，罩外站满了人影——没有一个是人。' },
  { type: 'worm', name: '肉虫诡', tier: '进阶', first: '第4夜', weak: '集火速杀 · 别拖到贴罩',
    origin: '尸堆下滋生的巨虫，通体烂肉与环口，靠吞食尸体与诡石残渣长大。',
    skill: '移速慢但啃罩一口顶两口，血厚耐打，贴罩后掉血肉眼可见。',
    lore: '守夜人批注：它爬过的地方，土都是腥的。黎明记得把尸体烧干净。' },
  { type: 'brute', name: '独眼巨诡', tier: '进阶', first: '第4夜', weak: '精英优先索敌 · 全塔集火',
    origin: '荒原巨人的尸骸被永夜撑起，只剩一只独眼还亮着，专找火光最盛的站点砸门。',
    skill: '血厚攻高，每第三下砸罩是 1.8 倍重击，震得诡火都晃。',
    lore: '守夜人批注：数它的拳头：一、二——第三下之前，护罩必须修好。' },
  { type: 'splitter', name: '裂口诡', tier: '进阶', first: '第5夜', weak: '炮塔溅射 · 杀前留好收尾火力',
    origin: '腹腔里寄生着两只尸犬的母体诡物，胸口裂着一张竖嘴，死时才真正张开。',
    skill: '死后腹腔裂开，钻出两只尸犬贴脸扑罩——杀它只是打了一半。',
    lore: '守夜人批注：它倒下时别欢呼，箭塔的弦别松。' },
  { type: 'boss', name: '诡将·无面', tier: '首领', first: '第5夜', weak: '全塔集火 · 残血阶段留修复',
    origin: '永夜军团的将领，无面骨面具、红角长戟。没人见过面具下的脸，见过的人都在罩外。',
    skill: '血攻双高，周期召唤尸犬；残血三成时狂怒加速增伤；击杀掉玄武炮塔蓝图。',
    lore: '守夜人批注：它不急着破罩，它等你先慌。火别灭，塔别停。' },
  { type: 'bonewing', name: '骨翼诡', tier: '危险', first: '第6夜', weak: '箭塔防空 · 城墙5级禁飞',
    origin: '只剩骨架与膜翼的夜枭诡物，永夜给了它第二双翅膀，专从天上进院子。',
    skill: '飞越庇护罩直扑建筑与诡火，罩再厚也挡不住；环墙升到 5 级可禁飞。',
    lore: '守夜人批注：别人守门，它守天。听见骨头扇风，抬头。' },
  { type: 'bride', name: '轿子女诡', tier: '危险', first: '第6夜压轴', weak: '全塔集火 · 护罩修复跟上',
    origin: '荒原上迎亲的轿子半路遇上永夜，新娘至今坐在轿里，轿夫早已不是人。',
    skill: '血极厚、啃罩极重，压轴登场；轿帘掀开那一下，护罩掉得最快。',
    lore: '守夜人批注：夜里听见唢呐，别开门——那不是来接亲的。' }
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
// v10.4 两档画质（Evan 定版）：只留「高画质 / 流畅画质」。
// 审计结论：旧四档相邻档位只差 DPR 上限 1/1.25/1.5/2 与阴影尺寸，
// 法线贴图/粒子/阴影开关在所有档位都常开，2D 侧除画布 DPR 外无任何
// 档位差异——所以切换「没区别」。两档拉开真实差距：
//   高画质：DPR 上限 2、2048 阴影、辉光、法线贴图、16x 各向异性、
//           几何细分、粒子全开、2D 光影/粒子全开。
//   流畅画质：DPR 1、阴影关、辉光关、法线关、粒子减半、2D 减粒子/光晕。
DL.QUALITY = {
  smooth: { name: '流畅画质', dprMul: 1, dprCap: 1, shadow: 0,    aniso: 1,  exposure: 1.16, bloom: false, subdiv: 1, shadows: false, normal: false, particles: 0.4 },
  high:   { name: '高画质',   dprMul: 1, dprCap: 2, shadow: 2048, aniso: 16, exposure: 1.26, bloom: true,  subdiv: 3, shadows: true,  normal: true,  particles: 1 }
};
DL.QUALITY_ORDER = ['high', 'smooth'];
// 旧档位迁移：极致/高清/标准 → 高画质，流畅 → 流畅画质
DL.QUALITY_MIGRATE = { ultra: 'high', high: 'high', mid: 'high', low: 'smooth' };
DL.Quality = {
  load: function () {
    var lv = 'high';                       // 默认高画质（拉满）
    try { lv = localStorage.getItem(DL.QUALITY_KEY) || 'high'; } catch (e) {}
    if (DL.QUALITY_MIGRATE[lv]) lv = DL.QUALITY_MIGRATE[lv];
    if (!DL.QUALITY[lv]) lv = 'high';      // 脏数据兜底
    return lv;
  },
  save: function (lv) {
    if (DL.QUALITY_MIGRATE[lv]) lv = DL.QUALITY_MIGRATE[lv];
    if (!DL.QUALITY[lv]) return;
    try { localStorage.setItem(DL.QUALITY_KEY, lv); } catch (e) {}
  },
  get: function () { return DL.QUALITY[this.load()]; },
  level: function () { return this.load(); },
  cycle: function () {                     // 两档互切
    var next = this.load() === 'high' ? 'smooth' : 'high';
    this.save(next);
    return next;
  },
  dpr: function (q) {
    q = q || this.get();
    var base = window.devicePixelRatio || 1;
    return Math.min(Math.max(base, 1) * (q.dprMul || 1), q.dprCap || 1);
  },
  apply: function () {
    var q = this.get();
    if (DL.Camp3D && DL.Camp3D.applyQuality) DL.Camp3D.applyQuality(q);
    if (DL.Game && DL.Game.resizeCanvas) DL.Game.resizeCanvas();
  }
};

// ---- v6.4 帧率稳定：动态分辨率（帧率自适应）----
// 画质档位决定画质上限；动态分辨率只在实测帧率不足时临时下调渲染倍率，帧率恢复后缓慢升回。
// 强机/简单场景保持满分辨率，弱机/复杂场景自动保帧率——画质档位本身不动，玩家无需手动切换。
// 关键：60Hz 屏幕满速帧时间≈16.7ms，升档阈值必须高于它，否则倍率永远升不回去。
DL.PERF = {
  window: 40,        // 滑动采样窗口（帧）
  downMs: 20,        // 平均帧时间 >20ms(<50fps) → 降倍率
  upMs: 18.5,        // 平均帧时间 <18.5ms(>54fps) → 升倍率（60Hz 满速 16.7ms 可触发）
  minScale: 0.55,    // 倍率下限（像素量约 30%，再低画面明显糊）
  maxScale: 1,       // 上限=画质档位的满分辨率
  downStep: 0.08,    // 降步长（快降，迅速止住卡顿）
  upStep: 0.02,      // 升步长（慢升，避免在 60/30fps 边界来回横跳）
  downCooldown: 500, // 降档冷却 ms
  upCooldown: 1200   // 升档冷却 ms（更保守，防抖动）
};
DL.PERF_HUD_KEY = 'dl_perf_hud_v1';
DL.Perf = {
  scale: 1,
  fps: 60,
  enabled: true,
  _samples: [],
  _lastAdjust: 0,
  _lastDir: 0,
  // 每帧喂真实帧时间(ms)。返回倍率是否变化（true 表示需要重新应用到渲染器）。
  tick: function (now, ms) {
    if (!this.enabled || !(ms > 0) || ms > 250) return false;  // 忽略切后台/构建卡顿的异常帧
    var s = this._samples;
    s.push(ms);
    if (s.length > DL.PERF.window) s.shift();
    var sum = 0;
    for (var i = 0; i < s.length; i++) sum += s[i];
    var avg = sum / s.length;
    this.fps = avg > 0 ? Math.min(240, Math.round(1000 / avg)) : 60;
    if (s.length < DL.PERF.window) return false;               // 窗口未满不调整
    var dir = 0, next = this.scale;
    if (avg > DL.PERF.downMs) {
      dir = -1; next = Math.max(DL.PERF.minScale, this.scale - DL.PERF.downStep);
    } else if (avg < DL.PERF.upMs) {
      dir = 1; next = Math.min(DL.PERF.maxScale, this.scale + DL.PERF.upStep);
    }
    if (!dir || Math.abs(next - this.scale) < 0.001) return false;  // 滞回区间内保持
    var cd = dir < 0 ? DL.PERF.downCooldown : DL.PERF.upCooldown;
    if (now - this._lastAdjust < cd) return false;
    this.scale = next;
    this._lastAdjust = now;
    this._lastDir = dir;
    return true;
  },
  reset: function () {
    this._samples.length = 0;
    this.scale = 1; this.fps = 60;
    this._lastAdjust = 0; this._lastDir = 0;
  },
  hud: function () {
    try { return localStorage.getItem(DL.PERF_HUD_KEY) === '1'; } catch (e) { return false; }
  },
  toggleHud: function () {
    var v = !this.hud();
    try { localStorage.setItem(DL.PERF_HUD_KEY, v ? '1' : '0'); } catch (e) {}
    return v;
  },
  // 把新倍率应用到渲染器（camp3d 侧做存在性判断）
  apply: function () {
    if (DL.Camp3D && DL.Camp3D.applyRenderScale) DL.Camp3D.applyRenderScale();
  }
};

// v10.5 时段光照：清晨/上午/中午/下午/黄昏/入夜，关键帧平滑插值，2D 色罩与 3D 灯光共用一套参数
DL.Daylight = {
  // mins: 游戏时钟分钟(360=06:00,1080=18:00)；sun: 方向光色/强度；hemi: 天光/地光；bg/fog: 天空与雾；
  // tint: 2D 全屏色罩 rgb+alpha；dark: 2D 底部压暗 alpha；elev: 太阳高度角系数(影长/光位)
  KEYS: [
    { mins: 360,  id: 'dawn',      label: '清晨', sun: [255,170,110], sunI: 0.85, hemiSky: [150,170,205], hemiGnd: [70,55,40],  hemiI: 0.62, amb: [90,100,130],  ambI: 0.34, bg: [96,110,140],  fog: [110,116,140], tint: [255,150,90],  tintA: 0.20, dark: 0.10, elev: 0.18 },
    { mins: 540,  id: 'morning',   label: '上午', sun: [255,225,180], sunI: 1.25, hemiSky: [170,200,235], hemiGnd: [90,80,60],  hemiI: 0.85, amb: [120,135,160], ambI: 0.42, bg: [140,175,215], fog: [155,180,205], tint: [220,232,245], tintA: 0.07, dark: 0.02, elev: 0.62 },
    { mins: 720,  id: 'noon',      label: '中午', sun: [255,246,225], sunI: 1.5,  hemiSky: [185,215,245], hemiGnd: [105,95,72], hemiI: 1.0,  amb: [140,155,180], ambI: 0.5,  bg: [165,200,235], fog: [180,205,225], tint: [235,242,250], tintA: 0.05, dark: 0.0,  elev: 1.0 },
    { mins: 900,  id: 'afternoon', label: '下午', sun: [255,205,140], sunI: 1.3,  hemiSky: [165,185,220], hemiGnd: [95,75,52],  hemiI: 0.85, amb: [125,125,150], ambI: 0.42, bg: [145,170,205], fog: [165,170,195], tint: [250,205,140], tintA: 0.12, dark: 0.05, elev: 0.6 },
    { mins: 1020, id: 'dusk',      label: '黄昏', sun: [255,120,55],  sunI: 0.95, hemiSky: [110,105,150], hemiGnd: [70,45,35],  hemiI: 0.6,  amb: [95,85,120],   ambI: 0.36, bg: [92,78,110],   fog: [105,80,100],  tint: [255,105,45],  tintA: 0.30, dark: 0.26, elev: 0.16 },
    { mins: 1080, id: 'nightfall', label: '入夜', sun: [150,175,225], sunI: 0.5,  hemiSky: [80,100,145],  hemiGnd: [42,34,26],  hemiI: 0.5,  amb: [70,88,122],   ambI: 0.42, bg: [16,24,42],    fog: [22,30,48],    tint: [30,45,80],    tintA: 0.22, dark: 0.34, elev: 0.3 }
  ],
  _lerp: function (a, b, t) { return a + (b - a) * t; },
  _lerp3: function (a, b, t) { return [this._lerp(a[0],b[0],t), this._lerp(a[1],b[1],t), this._lerp(a[2],b[2],t)]; },
  // 按游戏时钟取插值后的光照参数；夜晚固定入夜帧（月光）
  at: function (mins, isNight) {
    var K = this.KEYS;
    if (isNight || mins >= 1080) return this._copy(K[K.length - 1]);
    if (mins <= K[0].mins) return this._copy(K[0]);
    for (var i = 0; i < K.length - 1; i++) {
      if (mins >= K[i].mins && mins <= K[i + 1].mins) {
        var t = (mins - K[i].mins) / (K[i + 1].mins - K[i].mins);
        t = t * t * (3 - 2 * t); // smoothstep，时段交界不跳变
        var a = K[i], b = K[i + 1], o = { id: t < 0.5 ? a.id : b.id, label: t < 0.5 ? a.label : b.label };
        ['sunI','hemiI','ambI','tintA','dark','elev'].forEach(function (k) { o[k] = DL.Daylight._lerp(a[k], b[k], t); });
        ['sun','hemiSky','hemiGnd','amb','bg','fog','tint'].forEach(function (k) { o[k] = DL.Daylight._lerp3(a[k], b[k], t); });
        return o;
      }
    }
    return this._copy(K[K.length - 1]);
  },
  _copy: function (k) { var o = {}; for (var p in k) o[p] = Array.isArray(k[p]) ? k[p].slice() : k[p]; return o; },
  forState: function (state) {
    var mins = (DL.Game && DL.Game.clockMinutes) ? DL.Game.clockMinutes(state) : 720;
    return this.at(mins, state && state.phase !== 'day');
  },
  rgb: function (c) { return Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]); },
  hex: function (c) { return (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2]); }
};

// v23 等距斜45视角：取消俯视。世界(x,y)->等距(ix,iy)，地面菱形，实体反变换直立。
DL.Iso = {
  A: Math.SQRT1_2, B: Math.SQRT1_2 / 2,
  project: function (x, y) { return { x: (x - y) * this.A, y: (x + y) * this.B }; },
  inverse: function (ix, iy) { var d = ix / this.A, s = iy / this.B; return { x: (s + d) / 2, y: (s - d) / 2 }; },
  apply: function (ctx) { ctx.transform(this.A, this.B, -this.A, this.B, 0, 0); },
  upright: function (ctx) { ctx.transform(this.A, -this.A, 1 / this.A, 1 / this.A, 0, 0); },
  // 在锚点(x,y)处把后续绝对坐标绘制恢复直立（实体/文字）
  anchor: function (ctx, x, y) { ctx.translate(x, y); this.upright(ctx); ctx.translate(-x, -y); },
  angle: function (a) { var c = Math.cos(a), s = Math.sin(a); return Math.atan2(this.B * (c + s), this.A * (c - s)); },
  bounds: function (W, H) { return { minX: -H * this.A, maxX: W * this.A, minY: 0, maxY: (W + H) * this.B }; }
};
