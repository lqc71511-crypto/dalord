// flow-v39.js —— 全流程自测：白天采集四种物资 → 建造 → 入夜诡物攻罩
// → 守住 → 天亮自动存档。运行：node tests/flow-v39.js（仓库根目录）
const assert = require('assert');
const { sandbox: S, els } = require('./harness.js');
const DL = S.DL, G = DL.Game, C = DL.CONFIG;

G.init();
G.startGame(true);
const st = G.state;
let t = 1000;
function step(dt) { t += dt * 1000; S.__now = t; G.loop(t); }
function runUntil(cond, maxSec, label) {
  let n = 0;
  while (!cond() && n * 0.05 < maxSec) { step(0.05); n++; }
  assert.ok(cond(), '超时未达成: ' + label);
  return n * 0.05;
}

console.log('== 白天 06:00 · 71号站 ==');
console.log('物资点:', st.nodes.map(n => C.NODES[n.type].name).join('/'));
assert.strictEqual(DL.Audio.musicMode, 'day', '白天应播低沉弦乐 BGM');

// 依次点击四种物资：赶路 + 采集（每种采一部分，验证入账与耗时）
const plan = [
  ['tree', 'wood'], ['stone', 'stone'], ['scrap', 'scrap'], ['crate', null]
];
for (const [type, field] of plan) {
  const node = st.nodes.find(n => n.type === type);
  assert.ok(node, '应有物资点 ' + type);
  const before = st.wood + st.stone + st.scrap;
  const clockBefore = G.clockMinutes(st);
  G.onCanvasClick(node.x, node.y);
  assert.ok(st.moveTarget && st.moveTarget.node === node, type + ' 点击锁定');
  console.log('点' + C.NODES[type].name + ' →', els['toast'].textContent);
  runUntil(() => st.wood + st.stone + st.scrap >= before + 3, 30, '采集' + type);
  console.log('  采到 +3 · 时钟', G.formatClock(clockBefore), '→', G.formatClock(G.clockMinutes(st)),
    '·', st.actionText);
  assert.ok(G.clockMinutes(st) > clockBefore, '赶路采集耗游戏时间');
  if (field) assert.ok(st[field] > 0);
}
console.log('采集后资源 木/石/诡石:', st.wood, st.stone, st.scrap);

// 建造：箭塔 x2 + 拒马 + 阵眼（材料不够时补齐，模拟多采几趟）
st.wood += 120; st.stone += 120; st.scrap += 40;
assert.ok(DL.Base.build(st, 'tower', 0));
assert.ok(DL.Base.build(st, 'tower', 2));
assert.ok(DL.Base.build(st, 'wall', 4));
assert.ok(DL.Base.build(st, 'gen', 6));
console.log('建造完成:', st.buildings.map(b => C.BUILD[b.type].name).join(' / '));

// 入夜：诡物攻罩
const shieldFull = st.shieldHp;
G.requestNight(); G.requestNight(); // 两段确认
assert.strictEqual(st.phase, 'night');
assert.strictEqual(DL.Audio.musicMode, 'night', '夜晚应播紧张鼓点 BGM');
console.log('== 入夜 · 诡潮', st.wave.total, '只 · 护罩', shieldFull + '/' + st.shieldMax, '==');
let minShield = shieldFull, enteredWhileShieldUp = false;
let guard = 0;
while (st.phase === 'night' && guard++ < 6000) {
  // 林夜走到罩边协防（点击移动到东侧罩边）
  if (guard % 60 === 1 && st.enemies.length) {
    const e = st.enemies[0];
    const a = Math.atan2(e.y - C.CORE_Y, e.x - C.CORE_X);
    const R = DL.Base.shieldRadius(st) - 26;
    G.onCanvasClick(C.CORE_X + Math.cos(a) * R, C.CORE_Y + Math.sin(a) * R * 0.94);
  }
  step(0.05);
  minShield = Math.min(minShield, st.shieldHp);
  if (st.shieldHp > 0) {
    for (const e of st.enemies) {
      const d = Math.hypot(e.x - C.CORE_X, e.y - C.CORE_Y);
      if (d < DL.Base.shieldRadius(st) - e.r - 2) enteredWhileShieldUp = true;
    }
  }
}
assert.strictEqual(enteredWhileShieldUp, false, '护罩未破时诡物不得进营');
assert.strictEqual(st.phase, 'day', '应守住到天亮');
assert.strictEqual(st.day, 2);
console.log('守夜结果 · 击退', st.kills, '· 护罩最低', Math.ceil(minShield),
  '· 天亮恢复后', Math.ceil(st.shieldHp) + '/' + st.shieldMax,
  '· 诡火', Math.ceil(st.coreHp) + '/' + st.coreMax);
assert.ok(minShield < shieldFull, '诡物确实攻击了护罩');
assert.strictEqual(st.coreHp, st.coreMax, '护罩守住时诡火不应受伤');
assert.strictEqual(DL.Audio.musicMode, 'day', '天亮切回白天 BGM');

// 天亮自动存档（含护罩）
const save = G.readSave();
assert.ok(save && save.day === 2, '天亮应自动存档到第2天');
assert.strictEqual(save.shieldHp, Math.ceil(st.shieldHp), '存档应含护罩血量');
console.log('天亮自动存档 ✓ 第' + save.day + '天 · 护罩 ' + save.shieldHp + '/' + save.shieldMax);
if (st.eventOpen) G.closeEvent();
console.log('✓ 全流程自测通过：采集四种物资→建造→攻罩守夜→天亮存档');
