// v27.1 评审REJECT小修 + 地图等比放大 k=1.25
const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
assert.ok(sw.includes("VERSION = '27.1'"),'sw 27.1');
assert.ok(html.includes('v27.1')&&(html.match(/\?v=27\.1/g)||[]).length>=20,'index 27.1');
const css=fs.readFileSync('css/style.css','utf8');
assert.ok(!/^=======$/m.test(css),'CSS 无残留合并标记（曾吞 mm-collapsed 尺寸规则）');
assert.ok(css.includes('#minimap-wrap.mm-collapsed{width:40px!important;height:40px!important}'),'小地图收起 40×40');
assert.ok(css.includes('body:has(#minimap-wrap:not(.mm-collapsed)) .btn-codex'),'展开时图鉴避让');
assert.ok(css.includes('#toast{bottom:calc(132px'),'toast 上移错开节点标签');
const map=fs.readFileSync('js/map.js','utf8');
assert.ok(map.includes('var tileW = 2000, tileH = 1125'),'tileW/H ×1.25');
assert.ok(map.includes('DL.Paper.contact(ctx, x, y + 12'),'NPC 接触影贴脚');
assert.ok(map.includes('Math.cos(sa) * 80')&&map.includes('wi < 2 ? 112 : 144'),'NPC 站位拉开');
assert.ok(map.includes('drawHutOnce'),'NPC 与木屋深度排序');
assert.ok(!map.includes('moveTo(icx, 17.6)'),'冰凌不再挂墙基以下');
const cfg=fs.readFileSync('js/config.js','utf8');
assert.ok(cfg.includes('VIEW_SPAN_W: 1248'),'地图放大 k=1.25 渲染常量');
assert.ok(cfg.includes('WORLD_W: 4800')&&cfg.includes('CORE_X: 2050'),'世界坐标不动');
assert.ok(cfg.includes("labelX:1400, labelY:620"),'江北荒原标签避开防线图标');
// 真跑：人口/节点/存档坐标不受放大影响
const {sandbox:S}=require('./harness.js');const DL=S.DL;
DL.Game.init();DL.Game.startGame();
const st=DL.Game.state;st.day=4;
assert.strictEqual(DL.campPopulation(4).d2,7,'day4 流民数不变');
assert.ok(st.nodes.length>0,'资源点正常');
assert.strictEqual(DL.CONFIG.VIEW_SPAN_W,1248,'VIEW_SPAN 1248');
console.log('check_v271 ok | NPC站位/接触影/冰凌/右上避让/toast/地图k=1.25/版本27.1');
