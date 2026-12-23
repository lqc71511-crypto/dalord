// v27.1 合并版：v24.1评审小修 + v25站立精灵 + v26图鉴，版本统一27.1
const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
const css=fs.readFileSync('css/style.css','utf8'),monsters=fs.readFileSync('js/monsters.js','utf8');
const combat=fs.readFileSync('js/combat.js','utf8'),map=fs.readFileSync('js/map.js','utf8');
assert.ok(sw.includes("VERSION = '27.1'"),'sw 27.1');
assert.ok(html.includes('v27.1')&&(html.match(/\?v=27\.1/g)||[]).length>=20,'index 27.1');
assert.ok(html.includes('js/monster-sprites.js?v=27.1'),'精灵脚本加载');
assert.ok(sw.includes("'./js/monster-sprites.js'"),'精灵预缓存');
// v24.1 小修在
assert.ok(html.includes('id="minimap-wrap" class="mm-collapsed"'),'小地图默认收起');
assert.ok(css.includes('#minimap-wrap.mm-collapsed{width:40px!important'),'HUD渐进CSS');
assert.ok(combat.includes('立牌直立朝镜头')&&combat.includes('ctx.scale(flip * vScale, vScale)'),'怪物直立翻转');
assert.ok(map.includes('i < 620'),'地面降密');
// v25 精灵适配新变换：不抵消朝向角、人形按flip转回、体型封顶
assert.ok(!monsters.includes('rotate(-DL.Iso.angle'),'精灵不得抵消朝向角(会躺倒)');
assert.ok(monsters.includes('ctx.rotate(Math.PI/2)')&&!monsters.includes('(e._flip||1)*Math.PI/2'),'人形精灵头朝上(恒+90,flip变号会倒置)');
assert.ok(monsters.includes('ai-standing-v261-merged'),'精灵合并标记');
// v26 图鉴在
assert.ok(css.includes('v26 怪物图鉴')&&css.includes('brightness(0)'),'图鉴CSS');
global.window=global;eval(fs.readFileSync('js/config.js','utf8'));
assert.strictEqual(global.DL.CODEX.length,12,'图鉴12种');
// 铁律
assert.ok(css.includes('.core-bars{width:164px!important}'),'资源HUD铁律');
assert.ok(!html.includes('btn-night'),'无入夜按钮');
console.log('check_v261 ok | 合并v24.1+v25+v26/版本27.1/精灵直立适配');
// v27.1 高级掉落功能：掷骰/入账真跑
eval(fs.readFileSync('js/combat.js','utf8'));
const DLg=global.DL;
DLg.Map={addFloat(){},addSparks(){}}; DLg.UI={toast(){}};
const loot=DLg.CONFIG.LOOT;
assert.ok(loot.bride.blueprint>0&&loot.boss.equip.dmg===5&&loot.dogking.equip.chance===1,'高级掉落表');
assert.ok(!loot.walker&&!loot.runner,'普通尸犬只掉诡石');
let st={drops:[],scrap:0,shieldHp:50,shieldMax:100,blueprintsOwned:[],seeds:{},treasure:0};
DLg.Combat.rollLoot(st,{type:'boss',x:0,y:0});
assert.ok(st.drops.some(d=>d.kind==='equip'&&d.name==='无面诡刃'),'诡将必掉武器');
assert.ok(st.drops.some(d=>d.kind==='material'&&d.amount===2),'诡将必掉材料x2');
let m1=DLg.Combat.grantLoot(st,{kind:'equip',name:'无面诡刃',dmg:5});
assert.strictEqual(st.dmgBonus,5); assert.deepStrictEqual(st.equipment,['无面诡刃']);
let m2=DLg.Combat.grantLoot(st,{kind:'material',name:'巨诡骨',amount:1});
assert.strictEqual(st.materials['巨诡骨'],1); assert.strictEqual(st.shieldHp,56,'材料补罩+6');
let m3=DLg.Combat.grantLoot(st,{kind:'blueprint',amount:1});
assert.strictEqual(st.blueprintsOwned.length,1,'蓝图入账');
let m4=DLg.Combat.grantLoot(st,{kind:'treasure',amount:1});
assert.ok(m4.includes('异宝'),'异宝入账');
const mainSrc=fs.readFileSync('js/main.js','utf8');
assert.ok(mainSrc.includes('grantLoot(s, s.drops[di])'),'黎明清扫全入账');
assert.ok(mainSrc.includes('materials: s.materials')&&mainSrc.includes('equipment: s.equipment'),'存档持久化');
console.log('check_v261 loot ok | 蓝图/异宝/材料/装备掉落入账');
