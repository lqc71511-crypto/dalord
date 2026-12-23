const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8'),
map=fs.readFileSync('js/map.js','utf8'),base=fs.readFileSync('js/base.js','utf8'),
ws=fs.readFileSync('js/world-sprites.js','utf8');
assert.ok(sw.includes("VERSION = '29.1'"));assert.ok(html.includes('world-sprites.js?v=29.1'));
assert.ok(html.includes('>v29.1<'));
// 新精灵齐全
['deadtree','hutruin','hutlit','ruinwall','ruinwall2','snowdrift','wallseg','walltower',
 'b_tower','b_cannon','b_frost','b_watch','b_spike','b_trap','b_altar','b_wall',
 'b_farm','b_hut','b_warehouse','b_medic','b_gen','chest','stone']
 .forEach(k=>assert.ok(ws.includes(k+":'data:image/webp"),k));
// 枯树/石/残垣/雪丘走AI精灵
assert.ok(map.includes("drawWorldSprite(ctx,'deadtree'"));
assert.ok(map.includes("drawWorldSprite(ctx,'stone',0,10,84,d.seed>5)"));
assert.ok(map.includes("'ruinwall'")&&map.includes("drawWorldSprite(ctx,'snowdrift'"));
// 站点茅草屋 未点燃残破/点燃暖光
assert.ok(map.includes("isLit ? 'hutlit' : 'hutruin'"));
// 不明小建筑:废弃站点/流民/外寨走AI
assert.ok(map.includes("s.type === 'abandoned' && this.drawWorldSprite(ctx,'hutruin'"));
assert.ok(map.includes("s.type === 'faction' && this.drawWorldSprite(ctx,'b_wall'"));
// 江北连绵城墙:段拼接+角楼,单栋城楼已删,红线已删
assert.ok(map.includes('drawNorthWall')&&map.includes("drawWorldSprite(ctx, 'wallseg'"));
assert.ok(map.includes("drawWorldSprite(ctx, 'walltower'"));
assert.ok(!map.includes("drawWorldSprite(ctx,'wall',0,0,300)"),'单栋城楼已删');
assert.ok(!map.includes('江北防线 170km'),'红线已删');
// 城防建筑全AI
['b_tower','b_cannon','b_frost','b_watch','b_spike','b_trap','b_altar','b_wall','b_farm','b_hut']
 .forEach(k=>assert.ok(base.includes("'"+k+"'"),k));
assert.ok(base.indexOf('_AI_B')<base.indexOf('DL.Build3D.draw'),'AI精灵优先于代码建筑');
// 铁律不回退
assert.ok(!map.includes('富集·'));
console.log('check_v290 ok');
// v29.1 评审修复
const base2=fs.readFileSync('js/base.js','utf8'),main2=fs.readFileSync('js/main.js','utf8'),char2=fs.readFileSync('js/characters.js','utf8');
['campfire','braziercold','brazierlit'].forEach(k=>assert.ok(ws.includes(k+":'data:image/webp"),k));
assert.ok(base2.includes("drawWorldSprite(ctx, 'campfire'"),'中央篝火AI');
assert.ok(map.includes("isLit ? 'brazierlit' : 'braziercold'"),'站点火盆AI');
assert.ok(map.includes('x += 400')&&map.includes("'wallseg', 0, 26, 548"),'城墙无缝重叠拼接');
assert.ok(map.includes('墙基阴影带')&&map.includes('墙基碎石')&&map.includes('海岸过渡'));
assert.ok(base2.includes('营地城墙连弧')&&!base2.includes('Iso.angle((b.angle'),'营地墙不倾斜');
assert.ok(base2.includes('_showShieldLabel'),'护罩标签默认隐藏');
assert.ok(main2.indexOf('drawLandmarks')<main2.indexOf('DL.drawPlayer'),'人物Z序在墙后');
assert.ok(char2.includes('CORE_X + 118'),'出生移出火心');
assert.ok(!char2.includes("strokeStyle = 'rgba(232,179,75"),'黄椭圆已换柔光晕');
console.log('check_v291 ok');
