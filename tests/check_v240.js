// v24.1 纸片立牌视觉：版本统一 + Paper 绘制层 + 关键绘制接入 + 铁律不回退
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
assert.ok(sw.includes("VERSION = '24.1'"), 'sw VERSION 应为 24.1');
assert.ok(html.includes('v24.1'), 'index 版本标应为 v24.1');
assert.ok((html.match(/\?v=24\.1/g) || []).length >= 20, '脚本查询串应全 24.1');
assert.ok(html.includes('js/paper.js?v=24.1'), '应加载 paper.js');
assert.ok(sw.includes("'./js/paper.js'"), 'sw 应预缓存 paper.js');

// Paper 绘制层 API
global.window = global;
eval(fs.readFileSync('js/paper.js', 'utf8'));
const P = global.DL.Paper;
['sway', 'rotateAround', 'contact', 'ink', 'hatch', 'swirl', 'blob', 'flame', 'overlay', 'grainTile']
  .forEach(k => assert.strictEqual(typeof P[k], 'function', 'Paper 缺 ' + k));
assert.ok(Math.abs(P.sway(1.3, 5)) < 0.05, '摇摆幅度应小');
assert.strictEqual(P.INK, '#17110b', '统一墨色');

// 关键绘制接入
const map = fs.readFileSync('js/map.js', 'utf8');
const base = fs.readFileSync('js/base.js', 'utf8');
const combat = fs.readFileSync('js/combat.js', 'utf8');
const chars = fs.readFileSync('js/characters.js', 'utf8');
const monsters = fs.readFileSync('js/monsters.js', 'utf8');
const main = fs.readFileSync('js/main.js', 'utf8');
const build3d = fs.readFileSync('js/build3d.js', 'utf8');
const css = fs.readFileSync('css/style.css', 'utf8');
assert.ok(map.includes('DL.Paper.swirl') && map.includes('DL.Paper.hatch') && map.includes('DL.Paper.blob'),
  '地面烘焙应有旋涡/排线/抖动色块');
assert.ok(map.includes('DL.Paper.contact') && map.includes('DL.Paper.sway'), '实体应有接触影+摇摆');
assert.ok(map.includes('锯齿树冠'), '树应为锯齿层叠冠');
assert.ok(base.includes('DL.Paper.flame') && base.includes('DL.Paper.contact'), '建筑/祭坛应纸片化');
assert.ok(!base.includes("addColorStop(0, 'rgba(40,110,255"), '诡火不应再有蓝芯');
assert.ok(combat.includes('DL.Paper.sway') && combat.includes('红眼统一'), '怪物应摇摆+红眼');
assert.ok(monsters.includes('lw * 1.4'), '怪物描边应加粗');
assert.ok(chars.includes('DL.Paper.sway') && chars.includes('DL.Paper.contact'), '林夜应纸片化');
assert.ok(main.includes('DL.Paper.overlay'), '主循环应叠纸纹暗角');
assert.ok(build3d.includes('var on = false'), '旧版 3D 建筑默认关，纸片为默认');
assert.ok(css.includes('v24 纸片立牌 UI'), '面板应羊皮纸化');
// 铁律：资源 HUD 不扩大 / 天气删除 / 无入夜按钮
assert.ok(css.includes('.core-bars{width:164px!important}'), '资源区宽度铁律 164px 不变');
assert.ok(css.includes('.weather-mini,.weather-chip{display:none!important}'), '天气保持删除');
assert.ok(!html.includes('btn-night') && !html.includes('入夜按钮'), '不得有入夜按钮');
console.log('check_v240 ok | 纸片立牌/版本24.1/Paper层/铁律');
