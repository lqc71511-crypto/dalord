// v30 发布版：剧情/势力城池/修行者/李青明/天道炮/雨季
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('ok -', msg); } else { fail++; console.log('FAIL -', msg); } }
const sandbox = { console, Math, JSON, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } };
sandbox.window = sandbox; sandbox.document = undefined; sandbox.Image = function () {};
vm.createContext(sandbox);
['js/config.js','js/paper.js','js/upgrade.js','js/characters.js','js/map.js','js/base.js','js/combat.js','js/v30-sprites.js','js/v30.js']
  .forEach(f => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f }));
const DL = sandbox.DL;
DL.UI = { toast() {}, banner() {}, showEvent(info, tag, perk, opts) { sandbox._ev = { info, tag, opts }; } };
DL.Audio = new Proxy({}, { get: () => () => {} });
DL.Game = { closeEvent() { sandbox._s.eventOpen = false; }, _updateChapter() {} };

ok(DL.CONFIG.BUILD.tiandao && DL.CONFIG.BUILD.xiulian && DL.CONFIG.BUILD.forge, '三新建筑入配置');
ok(DL.CONFIG.BUILD_ORDER.includes('tiandao'), '天道炮入建造序列');
ok(DL.Heroes.def('liqingming').name === '李青明', '李青明（陈默改名）入同伴表');
ok(DL.CONFIG.FACTIONS.length >= 6, '势力城池>=6');
ok(DL.V30Sprites.liqingming.startsWith('data:image/webp'), '李青明AI精灵嵌入');
ok(DL.V30Sprites.tiandao && DL.V30Sprites.capital, '天道炮/主城精灵嵌入');

const s = { day: 8, phase: 'day', wood: 200, stone: 200, scrap: 80, food: 60, coreHp: 100, coreMax: 100,
  shieldHp: 300, campTier: 2, buildings: [], heroes: [], lost: [], enemies: [], drops: [], floats: [], floaters: [], sparks: [], particles: [], corpses: [], tracers: [],
  player: { x: DL.CONFIG.CORE_X, y: DL.CONFIG.CORE_Y, faceX: 1, faceY: 0 }, materials: { '诡骨': 5 }, dmgBonus: 0 };
sandbox._s = s;
DL.V30.ensure(s);
ok(DL.V30.rainInfo(8).warn && DL.V30.rainInfo(9).active && DL.V30.rainInfo(11).stage === 3 && !DL.V30.rainInfo(12).active, '雨季第9-11夜+提前预警');
ok(DL.V30.rainInfo(23).active, '雨季每14天复现');
const _f=s.food,_sc=s.scrap;
ok(DL.V30.recruitLi(s) && s.li.joined && DL.Heroes.has(s, 'liqingming') && s.food===_f && s.scrap===_sc, '李青明无条件入队不耗资源');
// 零资源也能入队
const s2={day:5,phase:'day',food:0,scrap:0,heroes:[],buildings:[],player:{x:0,y:0}};
DL.V30.ensure(s2); ok(DL.V30.recruitLi(s2)&&s2.li.joined&&s2.food===0&&s2.scrap===0,'零粮零诡石李青明照样入队');
s.buildings.push({ type: 'xiulian', level: 1, hp: 105, maxHp: 105, x: 0, y: 0 });
ok(DL.V30.cultivatorCap(s) === 3, '问道台+李青明修行者上限3');
const foodBefore = s.food;
DL.V30.onDawn(s);
ok(s.cultivators.length === 1 && s.food === foodBefore - 6, '黎明招募修行者耗粮');
s.buildings.push({ type: 'forge', level: 1, hp: 115, maxHp: 115, x: 0, y: 0 });
ok(DL.V30.forgeWeapon(s) && s.weaponLv === 1 && s.dmgBonus === 6, '铸兵坊铸诡刃攻击+6');
ok(DL.V30.power(s) > 20, '势力战力计算');
// 势力交涉：赠礼->结盟
s.day = 12;
ok(DL.V30.openFaction(s, 'pingcheng'), '打开势力交涉');
sandbox._ev.opts[0].onClick(); // 赠礼
ok(s.factions.pingcheng.rel >= 18, '赠礼关系提升');
sandbox._ev.opts[0].onClick();
ok(DL.V30.openFaction(s, 'pingcheng'), '再次交涉');
sandbox._ev.opts[1].onClick(); // 结盟
ok(s.factions.pingcheng.allied, '平城结盟成功');
// 雨季怪潮与掉落
s.day = 9; s.phase = 'night';
DL.Combat.startNight(s);
ok(s.wave.rain && s.wave.total > DL.waveForDay(9).length, '雨季波次加大+增援标记');
let dropsBefore = s.drops.length;
const foe = { type: 'walker', name: '尸犬', x: 0, y: 0, hp: 1, maxHp: 10, drop: 2, r: 14 };
s.enemies.push(foe);
DL.Combat.damageEnemy(s, foe, 999);
ok(s.rainKills >= 1 && s.drops.length > dropsBefore, '雨季击杀计数+掉落');
ok(s.drops.filter(d => d.kind === 'scrap').pop().amount >= 4, '雨季诡石掉落翻倍');
const woodBefore = s.wood;
const msg = DL.V30.onRainNightSurvived(s);
ok(msg && s.wood > woodBefore && s.blueprints && s.blueprints.tiandao, '守住雨夜丰收+天道炮蓝图保底');
// 剧情事件
s.phase = 'day'; s.day = 3; s.storyFlags = {};
ok(DL.V30.maybeStory(s) && sandbox._ev.info.name === '荒原传闻', '第3日李青明传闻剧情');
console.log(`\nv30 check: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
