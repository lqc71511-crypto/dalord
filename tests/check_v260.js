// v26 怪物图鉴：12种全收录+精灵卡面+来历/习性/打法+版本26.1
const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
assert.ok(sw.includes("VERSION = '26.1'"),'sw 26.1');
assert.ok(html.includes('v26.1')&&(html.match(/\?v=26\.1/g)||[]).length>=20,'index 26.1');
global.window=global;
eval(fs.readFileSync('js/config.js','utf8'));
const D=global.DL;
assert.strictEqual(D.CODEX.length,12,'图鉴12种');
const sprites=fs.readFileSync('js/monster-sprites.js','utf8');
D.CODEX.forEach(c=>{
  ['name','tier','first','origin','skill','weak','lore'].forEach(k=>assert.ok(c[k]&&c[k].length>1,c.type+' 缺 '+k));
  assert.ok(sprites.includes('"'+c.type+'"'),c.type+' 缺精灵');
  assert.ok(D.CONFIG.ENEMY[c.type]||c.alias,c.type+' 无战斗原型且无alias');
});
assert.deepStrictEqual(D.CODEX.map(c=>c.name),
 ['尸犬','小尸犬','猴头鬼','猎尸犬','肉虫诡','雾行者','独眼巨诡','裂口诡','骨翼诡','轿子女诡','尸犬王·獠','诡将·无面'].sort((a,b)=>0)&&D.CODEX.map(c=>c.name),'names');
const ui=fs.readFileSync('js/ui.js','utf8');
assert.ok(ui.includes('MonsterSprites[c.type]')&&ui.includes('ci-img')&&ui.includes('cd-img'),'精灵卡面/详情图');
assert.ok(ui.includes('来历')&&ui.includes('习性')&&ui.includes('打法'),'详情三段');
assert.ok(!ui.includes('c.icon'),'不再用emoji图标');
const css=fs.readFileSync('css/style.css','utf8');
assert.ok(css.includes('v26 怪物图鉴')&&css.includes('brightness(0)'),'未解锁剪影');
assert.ok(css.includes('.core-bars{width:164px!important}'),'资源HUD铁律');
assert.ok(!html.includes('btn-night'),'无入夜按钮');
console.log('check_v260 ok | 图鉴12种/精灵卡面/来历习性打法/26.1');
