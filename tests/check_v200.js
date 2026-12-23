// v20 诡物黑暗地牢风：全部 11 种有专属绘制，猴/虫/轿不再共用尸犬
const fs = require('fs'), vm = require('vm');
const { sandbox } = require('./harness.js');
vm.runInContext(fs.readFileSync('js/monsters.js', 'utf8'), sandbox, { filename: 'monsters.js' });
const DL = sandbox.DL;
let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok ' : 'FAIL ') + m); if (!c) fail++; };
ok(DL.Combat._ddStyle === 'darkest-dungeon-v22-3d', 'DD style marker');
['_drawDog','_drawMonkey','_drawWorm','_drawBride','_drawBrute','_drawBoss','_drawMist','_drawSplitter','_drawBonewing']
  .forEach(f => ok(typeof DL.Combat[f] === 'function', f + ' exists'));
ok(DL.Combat._drawMonkey !== DL.Combat._drawDog, 'monkey not dog');
const combat = fs.readFileSync('js/combat.js', 'utf8');
['monkey','worm','bride'].forEach(t =>
  ok((combat.match(new RegExp("type === '" + t + "'", 'g')) || []).length >= 2, t + ' dispatched live+corpse'));
ok(fs.readFileSync('index.html','utf8').includes('js/monsters.js'), 'index loads monsters.js');
ok(/VERSION = '2[1-9]\./.test(fs.readFileSync('sw.js','utf8')), 'sw bumped past 20');
// 每种都真画一遍不抛错（桩 ctx）
const grad = { addColorStop(){} };
const ctx = new Proxy({}, { get(t,k){
  if (k==='createRadialGradient'||k==='createLinearGradient') return () => grad;
  return typeof t[k] !== 'undefined' ? t[k] : (()=>{});
}, set(t,k,v){ t[k]=v; return true; }});
Object.keys(DL.CONFIG.ENEMY).forEach(type => {
  const st = DL.enemyStats(type, 6);
  const e = { type, r: st.r, bob: 1.3, atkAnim: 0.1, pounceT: 0, dashT: 0 };
  try {
    const fn = {brute:'_drawBrute',boss:'_drawBoss',mist:'_drawMist',splitter:'_drawSplitter',
      bonewing:'_drawBonewing',monkey:'_drawMonkey',worm:'_drawWorm',bride:'_drawBride'}[type] || '_drawDog';
    DL.Combat[fn](ctx, e, false); DL.Combat[fn](ctx, e, true);
    ok(true, type + ' draws live+dead');
  } catch (err) { ok(false, type + ' draws: ' + err.message); }
});
console.log(fail ? fail + ' FAIL' : 'check_v200 ok');
process.exit(fail ? 1 : 0);
