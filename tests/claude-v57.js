// v6.1 Claude（基于远程v6.0美术） 接入断言：升级造价/单次缩放/城墙护罩/夜间禁升/日耗/读档/最薄扇区/资源衰减
const assert = require('assert');
const { sandbox: S, els } = require('./harness.js');
const DL = S.DL, G = DL.Game;
G.init(); G.startGame(true);
G.resetState();
const st = G.state;
st.wood = 500; st.stone = 500; st.scrap = 100; st.heroes = [];

// 造价：箭塔 Lv1→2 木31 石17（18×1.7 / 10×1.7），面板与扣费一致
assert.ok(DL.Base.build(st, 'tower', 0));
const tw = st.buildings[0];
assert.deepStrictEqual(JSON.parse(JSON.stringify(DL.Base.upgradeCost(st, tw))), { wood: 31, stone: 17, scrap: 0 });
assert.deepStrictEqual(JSON.parse(JSON.stringify(DL.Upgrade.costFor(st, tw))), { wood: 31, stone: 17, scrap: 0 });
const w0 = st.wood, s0 = st.stone;
assert.strictEqual(DL.Base.towerStats(st, tw).dmg, 11);
assert.ok(DL.Base.upgrade(st, tw) && tw.level === 2);
assert.strictEqual(w0 - st.wood, 31); assert.strictEqual(s0 - st.stone, 17);
// 单次缩放：Lv2 箭伤 13（不是双重缩放的 ~19），射程 210
assert.strictEqual(DL.Base.towerStats(st, tw).dmg, 16, 'Lv2 dmg=' + DL.Base.towerStats(st, tw).dmg);
assert.strictEqual(Math.round(DL.Base.towerStats(st, tw).range), 228);
assert.strictEqual(tw.maxHp, 119); // 85×1.40
assert.strictEqual(DL.Base.maxHpFor('tower', 2), 119, '读档 maxHp 公式一致');
// Lv2→3 造价 木54 石30
assert.deepStrictEqual(JSON.parse(JSON.stringify(DL.Base.upgradeCost(st, tw))), { wood: 54, stone: 30, scrap: 0 });

// 城墙护罩线性 35/70/105 + 升级即时同步
st.shieldMax = DL.CONFIG.SHIELD_MAX_HP; st.shieldHp = st.shieldMax;
assert.ok(DL.Base.build(st, 'wall', 2));
const wall = DL.Base.buildingAtSlot(st, 2);
assert.strictEqual(st.shieldMax, DL.CONFIG.SHIELD_MAX_HP + 35);
assert.ok(DL.Base.upgrade(st, wall));
assert.strictEqual(st.shieldMax, DL.CONFIG.SHIELD_MAX_HP + 70, '城墙Lv2护罩同步');
assert.ok(DL.Base.upgrade(st, wall));
assert.strictEqual(st.shieldMax, DL.CONFIG.SHIELD_MAX_HP + 105);

// 夜间禁升（Base 与 Upgrade 面板接管两条路）
st.phase = 'night';
assert.strictEqual(DL.Base.upgrade(st, tw), false);
DL.state = st; st.selBuilding = tw;
DL.Upgrade._onUpgrade();
assert.strictEqual(tw.level, 2, '夜间面板升级被拦');
// 祭坛 core 不误报满级/不崩
st.selBuilding = 'core'; DL.Upgrade._onUpgrade(); DL.Upgrade.refreshPanel(st, 'core');
st.phase = 'day';

// 按钮不被 disabled 锁死
st.selBuilding = tw; DL.UI.update(st);
assert.ok(!els['bp-upgrade'].disabled, '升级按钮 disabled 已清除');
assert.ok(els['bp-upgrade'].textContent.includes('木54'), '面板费用=' + els['bp-upgrade'].textContent);

// 日耗：第2天营地1级 木8 石6 诡火+6，只扣一次
G.resetState(); const f = G.state;
f.day = 2; f.campTier = 1; f.wood = 100; f.stone = 100; f.coreHp = 100; f.coreMax = 120;
DL.FUEL.update(f, 0.016);
assert.strictEqual(f.wood, 92); assert.strictEqual(f.stone, 94); assert.strictEqual(f.coreHp, 106);
DL.FUEL.update(f, 0.016);
assert.strictEqual(f.wood, 92, '同日不重复扣');
// 存档/读档后不重复扣
G.state = f; assert.ok(G.saveGame(true));
const saved = G.readSave(); assert.strictEqual(saved.fuelDay, 2);
G.applySave(saved);
DL.FUEL.update(G.state, 0.016);
assert.strictEqual(G.state.wood, 92, '读档后日耗不重复扣, wood=' + G.state.wood);
// 欠供伤诡火但不致死
G.resetState(); const f2 = G.state;
f2.day = 3; f2.wood = 0; f2.stone = 0; f2.coreHp = 5;
DL.FUEL.update(f2, 0.016);
assert.ok(f2.coreHp >= 1 && f2.coreHp < 5, '欠供伤火不致死 coreHp=' + f2.coreHp);

// 最薄扇区：塔在正北 → 最弱不是北(0)
G.resetState(); const c = G.state;
c.buildings = [{ type: 'tower', slot: 0, x: DL.CONFIG.CORE_X, y: DL.CONFIG.CORE_Y - 208, level: 1, hp: 85, maxHp: 85 }];
const weak = DL.Combat.weakestSector(c);
assert.notStrictEqual(weak.sector, 0, '北有塔，最薄不应是北');
assert.ok(weak.scores[0] > weak.scores[weak.sector]);

// 资源天数衰减：同种子 day5 总量 < day1
function total(day) {
  G.resetState(); const s = G.state;
  s.day = day; s.worldSeed = 123456; s.weather = null; s.decor = null; s.decorSeed = 0;
  DL.Map.spawnResources(s);
  return s.nodes.reduce((a, n) => a + n.max, 0);
}
assert.ok(total(5) < total(1), 'day5 资源应衰减 ' + total(5) + ' < ' + total(1));

console.log('✓ claude-v57 全部断言通过');
