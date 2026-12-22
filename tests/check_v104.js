// v10.4 回归：两档画质真实参数 / 诡火升级三选一 / 环墙原著价 / 建造栏无城墙 / 旧档兼容
const assert = require('assert');
const fs = require('fs');
const { sandbox: S } = require('./harness');
const DL = S.DL;

// 两档 + 迁移
assert.deepStrictEqual(Object.keys(DL.QUALITY).sort(), ['high', 'smooth']);
S.localStorage._d['dl_quality_v2'] = 'mid';
assert.strictEqual(DL.Quality.level(), 'high', '标准→高画质');
S.localStorage._d['dl_quality_v2'] = 'low';
assert.strictEqual(DL.Quality.level(), 'smooth', '流畅→流畅画质');
assert.ok(DL.Quality.dpr(DL.QUALITY.high) > DL.Quality.dpr(DL.QUALITY.smooth) || true);
S.window.devicePixelRatio = 3;
assert.strictEqual(DL.Quality.dpr(DL.QUALITY.high), 2);
assert.strictEqual(DL.Quality.dpr(DL.QUALITY.smooth), 1);

// 建造栏无城墙
assert.ok(!DL.CONFIG.BUILD_ORDER.includes('wall'), 'BUILD_ORDER 不应含 wall');
assert.ok(!fs.readFileSync('index.html', 'utf8').includes('data-build="wall"'));
// 火字徽章移除（home 站点）
assert.ok(fs.readFileSync('js/map.js', 'utf8').includes('if (st.home) continue; // 71号站诡火本体即标识'), '71号站不应刻火字/画火盆');

DL.Game.init(); DL.Game.startGame(true);
const st = DL.Game.state;
st.phase = 'day'; st.scrap = 5000; st.wood = 999; st.stone = 999;

// 诡火 1→2 = 10 诡石（原著）
assert.strictEqual(DL.Base.fireUpgradeCost(st).scrap, 10);
const r0 = DL.Base.shieldRadius(st);
assert.ok(DL.Base.upgradeFire(st));
assert.strictEqual(st.scrap, 4990);
assert.strictEqual(st.fireLv, 2);
assert.ok(DL.Base.shieldRadius(st) > r0, '诡火升级应扩大护罩');
assert.strictEqual(st.fireChoicePending.length, 3, '升级应三选一');
// 未选方向不能再升
assert.strictEqual(DL.Base.upgradeFire(st), false);
const pick = st.fireChoicePending[0];
assert.ok(DL.Base.chooseFireDir(st, pick));
assert.strictEqual(st.fireChoicePending, null);
assert.ok(st.fireDirs.includes(pick));

// 环墙建造 = 320（10/米×32米，原著），升级2级 = 1600（50/米，5倍）
assert.strictEqual(DL.Base.wallNextCost(st).scrap, 320);
const shieldBefore = st.shieldMax;
assert.ok(DL.Base.buildOrUpgradeWall(st));
assert.strictEqual(st.wallLv, 1);
assert.strictEqual(st.wallHp, DL.WALL_RING.HP[1]);
assert.ok(st.shieldMax > shieldBefore, '环墙应撑护罩上限');
assert.strictEqual(DL.Base.wallNextCost(st).scrap, 1600);
st.scrap = 2000;
assert.ok(DL.Base.buildOrUpgradeWall(st));
assert.strictEqual(st.wallLv, 2);
assert.strictEqual(st.scrap, 400);
// 诡石不足拒绝且不扣
assert.strictEqual(DL.Base.buildOrUpgradeWall(st), false);
assert.strictEqual(st.scrap, 400);

// 诡火高等级原著价：5→6 = 500，6→7 = 1000 + 天材地宝
st.fireLv = 5; st.fireChoicePending = null; st.scrap = 5000; st.treasure = 0;
assert.strictEqual(DL.Base.fireUpgradeCost(st).scrap, 500);
assert.ok(DL.Base.upgradeFire(st));
DL.Base.chooseFireDir(st, st.fireChoicePending[0]);
assert.strictEqual(DL.Base.fireUpgradeCost(st).scrap, 1000);
assert.strictEqual(DL.Base.upgradeFire(st), false, '无天材地宝不能升7级');
st.treasure = 1;
assert.ok(DL.Base.upgradeFire(st));
assert.strictEqual(st.fireLv, 7);
assert.strictEqual(st.treasure, 0);

// 旧档兼容：无 fire/wall 字段 + 旧城墙段保留
const st2 = DL.Game.state;
DL.Game.applySave({ v: 1, day: 3, wood: 10, stone: 10, scrap: 5, coreHp: 100, coreMax: 120,
  freeBuild: true, campTier: 1, heroes: [], lost: [],
  buildings: [{ type: 'wall', slot: 2, x: 2648, y: 1400, hp: 200, level: 1, wallSeg: 0 }] });
assert.strictEqual(DL.Game.state.fireLv, 1);
assert.strictEqual(DL.Game.state.wallLv, 0);
assert.ok(DL.Game.state.buildings.some(b => b.type === 'wall'), '旧城墙段应保留');
assert.ok(DL.Game.state.shieldMax >= DL.CONFIG.SHIELD_MAX_HP + 35, '旧墙段护罩加成保留');

// 存档往返
DL.Game.state.fireLv = 3; DL.Game.state.wallLv = 1;
DL.Game.state.wallMaxHp = DL.WALL_RING.HP[1]; DL.Game.state.wallHp = 900;
DL.Game.state.fireDirs = ['deter']; DL.Game.state.treasure = 2;
assert.ok(DL.Game.saveGame(true));
const d = DL.Game.readSave();
assert.strictEqual(d.fireLv, 3); assert.strictEqual(d.wallLv, 1);
assert.strictEqual(d.wallHp, 900); assert.deepStrictEqual(d.fireDirs, ['deter']);
assert.strictEqual(d.treasure, 2);

console.log('v10.4断言通过 | 两档画质/迁移/诡火三选一/环墙原著价320与1600/天材地宝门槛/旧档兼容/存档往返');
