// v21 3D 诡物：入城场景六类黑暗地牢风诡物护罩外徘徊，v20 2D 保留
const fs = require('fs');
let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok ' : 'FAIL ') + m); if (!c) fail++; };
const camp = fs.readFileSync('js/camp3d.js', 'utf8');
['_monkey3d', '_worm3d', '_bride3d', '_boss3d', '_dog3d', '_buildMonsters3D', '_updateMonsters3D', '_inkShell', '_eye3d']
  .forEach(f => ok(camp.includes(f + ': function'), f + ' exists'));
['dog', 'dogking', 'monkey', 'worm', 'bride', 'boss']
  .forEach(k => ok(camp.includes("kind = '" + k + "'") || camp.includes("'" + k + "'"), 'kind ' + k));
// 护罩外：半径下限 29.2 > 大罩 24*1.14=27.36
ok(camp.includes('Math.max(29.2'), 'monsters stay outside big dome');
// 粗黑描边 + 红眼
ok(camp.includes('0x120e0c') && camp.includes('BackSide'), 'ink outline shell');
ok(camp.includes('0xff3b30'), 'red glowing eyes');
// 徘徊动画接入 update
ok(camp.includes('this._updateMonsters3D(t, dt)'), 'wander tick in update');
// v20 2D 诡物保留
ok(fs.existsSync('js/monsters.js'), 'v20 2D monsters.js kept');
ok(fs.readFileSync('index.html', 'utf8').includes('js/monsters.js'), 'index loads 2D monsters');
ok(fs.readFileSync('index.html', 'utf8').includes('v27.1'), 'index v27.1');
ok(fs.readFileSync('sw.js', 'utf8').includes("VERSION = '27.1'"), 'sw 27.1');
console.log(fail ? fail + ' FAIL' : 'check_v210 ok');
process.exit(fail ? 1 : 0);
