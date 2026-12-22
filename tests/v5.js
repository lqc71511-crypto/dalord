// v5 断言：随机世界/天气/扩建/新建筑/技能/伪人/图鉴/新怪 + 10天自玩
const assert = require('assert');
const { sandbox: S, els } = require('./harness.js');
const DL = S.DL, G = DL.Game;
G.init();
G.startGame(true);
const st = G.state;

// 地图扩大 + 种子确定性
assert.ok(DL.CONFIG.WORLD_W >= 1600 && DL.CONFIG.WORLD_H >= 900, '地图应扩大到1600x900');
st.worldSeed = 123456; st.day = 3; DL.rollWeather(st); DL.Map.spawnResources(st);
const layout1 = st.nodes.map(n => n.type + ':' + Math.round(n.x) + ',' + Math.round(n.y) + ':' + n.remain).join('|');
const weather1 = st.weather.kind;
DL.Map.spawnResources(st);
const layout2 = st.nodes.map(n => n.type + ':' + Math.round(n.x) + ',' + Math.round(n.y) + ':' + n.remain).join('|');
assert.strictEqual(layout1, layout2, '同种子同天资源布局应可复现');
assert.ok(st.decor && st.decor.length >= 15, '随机地貌装饰应生成');
assert.ok(['clear', 'snow', 'fog', 'wind'].includes(weather1), '天气应合法');
st.weather = { kind: 'snow', name: '朔风暴雪', icon: '❄', desc: '' };
assert.ok(DL.weatherMods(st).move < 1 && DL.weatherMods(st).gather < 1, '暴雪应减速');
st.weather = { kind: 'fog', name: '黑雾压境', icon: '≋', desc: '' };
assert.ok(DL.weatherMods(st).enemySpeed > 1 && DL.weatherMods(st).towerRange < 1, '黑雾应加速诡物缩射程');
console.log('✓ 随机世界/天气/地貌');

// 扩建 + 新建筑解锁
G.startGame(true);
const s2 = G.state;
s2.wood = 999; s2.stone = 999; s2.scrap = 999;
assert.strictEqual(DL.Base.build(s2, 'cannon', 0), false, '孤站不能建炮塔');
assert.ok(DL.Base.expandCamp(s2), '应能扩建到营地');
assert.strictEqual(s2.campTier, 2);
assert.strictEqual(DL.slotCount(s2), 10, '营地槽位10');
// v9 起玄武炮塔蓝图锁定：扩建不再解锁，拿到蓝图才可建
assert.strictEqual(DL.Base.build(s2, 'cannon', 0), false, '无蓝图扩建也不能建炮塔');
s2.blueprints = { cannon: 1 };
assert.ok(DL.Base.build(s2, 'cannon', 0), '蓝图解锁炮塔');
assert.ok(DL.Base.build(s2, 'medic', 1), '营地解锁药棚');
assert.ok(DL.Base.build(s2, 'warehouse', 2), '营地解锁仓库');
// v9 起寒霜塔/药棚/仓库为 legacy：不在建造栏（BUILD_ORDER 无），类型保留兼容旧档
assert.ok(!DL.CONFIG.BUILD_ORDER.includes('frost'), '寒霜塔不应在建造栏');
assert.ok(DL.Base.expandCamp(s2), '扩建村落');
assert.ok(DL.Base.build(s2, 'frost', 3), 'legacy 寒霜塔类型保留可建（旧档兼容）');
assert.ok(DL.Base.expandCamp(s2) && DL.Base.expandCamp(s2), '扩建到巨城');
assert.strictEqual(DL.slotCount(s2), 16, '巨城槽位16');
assert.ok(DL.Base.shieldRadius(s2) > 380, '巨城护罩应显著扩大');
console.log('✓ 营地扩建/新建筑解锁');

// 炮塔溅射 + 寒霜减速 + 药棚回罩 + 索敌模式
s2.day = 6; G._startNightNow();
s2.wave.spawned = s2.wave.total; // 不再刷怪，手动放
function mkEnemy(type, x, y) {
  const e = DL.enemyStats(type, s2.day);
  const en = { type, name: e.name, color: e.color, x, y, hp: e.hp, maxHp: e.hp,
    speed: e.speed, dmg: e.dmg, r: e.r, cd: e.cd, atkCd: 99, hit: 0, angle: 0,
    bob: 0, lunge: 0, atkAnim: 0, seed: 1, drop: e.drop, slowT: 0, slowMul: 1, elite: false };
  s2.enemies.push(en); return en;
}
s2.buildings.forEach(b => { b.constructing = false; }); // v12.0 施工完成
const cannon = s2.buildings.find(b => b.type === 'cannon');
const frost = s2.buildings.find(b => b.type === 'frost');
const a1 = mkEnemy('walker', cannon.x + 120, cannon.y);
const a2 = mkEnemy('walker', cannon.x + 145, cannon.y + 18);
const hpBefore = a1.hp + a2.hp;
cannon.cd = 0; DL.Base.update(s2, 0.016);
assert.ok(a1.hp + a2.hp < hpBefore, '炮塔应溅射伤害');
const f1 = mkEnemy('runner', frost.x + 100, frost.y);
frost.cd = 0; frost.targetMode = 'low'; DL.Base.update(s2, 0.016);
assert.ok(s2.enemies.some(e => e.slowT > 0), '寒霜塔应减速');
s2.shieldHp = 100; const shBefore = s2.shieldHp;
DL.Base.update(s2, 1);
assert.ok(s2.shieldHp > shBefore, '药棚夜里应回罩');
console.log('✓ 炮塔溅射/寒霜减速/药棚回罩');

// 燃火斩 + 连杀 + 图鉴
s2.skillCd = 0;
s2.player.x = DL.CONFIG.CORE_X; s2.player.y = DL.CONFIG.CORE_Y;
const near = mkEnemy('walker', s2.player.x + 60, s2.player.y);
const killsBefore = s2.kills;
assert.ok(G.castSkill(), '燃火斩应释放');
assert.ok(s2.skillCd > 0, '技能进入冷却');
assert.strictEqual(G.castSkill(), false, '冷却中不能再放');
assert.ok(s2.codex.walker >= 1, '击杀应解锁图鉴');
console.log('✓ 燃火斩/图鉴解锁');

// 裂口诡分裂 + 骨翼诡飞越护罩
const sp = mkEnemy('splitter', DL.CONFIG.CORE_X + 300, DL.CONFIG.CORE_Y);
const nBefore = s2.enemies.length;
DL.Combat.damageEnemy(s2, sp, 9999);
assert.ok(s2.enemies.length >= nBefore + 1, '裂口诡死后应钻出尸犬');
const bw = mkEnemy('bonewing', DL.CONFIG.CORE_X + DL.Base.shieldRadius(s2) + 30, DL.CONFIG.CORE_Y);
bw.atkCd = 99;
const bwX = bw.x;
DL.Combat.update(s2, 0.5);
assert.ok(bw.x < bwX - 10, '骨翼诡应飞越护罩向内');
console.log('✓ 裂口诡分裂/骨翼诡飞越');

// 夜晚异象确定性
s2.worldSeed = 777; s2.day = 6;
const m1 = DL.rollNightMod(s2).name + DL.rollNightMod(s2).dir;
const m2 = DL.rollNightMod(s2).name + DL.rollNightMod(s2).dir;
assert.strictEqual(m1, m2, '夜晚异象同种子可复现');
console.log('✓ 夜晚异象/主攻方向');

// 伪人：识破驱逐奖励 / 收留现形破坏 / 真人误逐惩罚
G.startGame(true);
const s3 = G.state;
s3.day = 4; s3.worldSeed = 42;
let v = null;
for (let seed = 1; seed < 200 && !v; seed++) { s3.worldSeed = seed; v = G.maybeSpawnVisitor(); }
assert.ok(v, '应能生成访客');
v.isImpostor = true; v.resolved = false; s3.visitor = v;
const scrapB = s3.scrap;
G.resolveVisitor(false);
assert.ok(s3.scrap === scrapB && !s3.visitor, '原著纲领：识破伪人不掉诡石（击杀才掉）');
v = { name: '测试', isImpostor: true, flaw: { id: 'eyes', tell: 'x', real: 'y' },
  asked: 1, resolved: false, x: DL.CONFIG.CORE_X + 80, y: DL.CONFIG.CORE_Y, seed: 1 };
s3.visitor = v; G.resolveVisitor(true);
assert.ok(s3.visitor && s3.visitor.kept, '收留伪人应留到入夜');
const shB = s3.shieldHp;
G._startNightNow();
assert.ok(s3.shieldHp < shB, '伪人入夜应破坏护罩');
assert.ok(s3.enemies.some(e => e.name.includes('伪人')), '伪人应现形为精英怪');
assert.ok(!s3.visitor, '现形后访客清除');
console.log('✓ 伪人系统三结局');

// 存档往返新字段
G.startGame(true);
const s4 = G.state;
s4.campTier = 3; s4.codex = { walker: 5, mist: 2 }; s4.worldSeed = 999888;
s4.wood = 500; s4.stone = 500; s4.scrap = 50;
DL.Base.build(s4, 'frost', 5);
s4.buildings[0].targetMode = 'elite';
assert.ok(G.saveGame(true));
const saved = G.readSave();
G.applySave(saved);
assert.strictEqual(G.state.campTier, 3, '存档应保留营地等级');
assert.strictEqual(G.state.codex.mist, 2, '存档应保留图鉴');
assert.strictEqual(G.state.worldSeed, 999888, '存档应保留世界种子');
assert.strictEqual(G.state.buildings[0].targetMode, 'elite', '存档应保留索敌模式');
console.log('✓ 存档新字段往返');

// 10 天自玩：扩建+新建筑策略
G.startGame(true);
const st5 = G.state;
const plan = [['tower', 0], ['tower', 2], ['wall', 4], ['gen', 6], ['tower', 1], ['wall', 3]];
for (let day = 1; day <= 10; day++) {
  if (st5.phase === 'gameover') break;
  let guard = 0;
  while (st5.phase === 'day' && guard++ < 6000) {
    if (st5.eventOpen) { const b = els['event-opt1']; if (b && b.onclick) b.onclick();
      if (st5.eventOpen) { const b2 = els['event-opt2']; if (b2 && b2.onclick) b2.onclick(); }
      if (st5.eventOpen) G.closeEvent(); }
    if (st5.visitor && !st5.visitor.resolved) { st5.visitor.asked = 1; G.resolveVisitor(!st5.visitor.isImpostor ? true : false); }
    let acted = false;
    // 有钱先扩建（第4天起）
    if (day >= 4 && (st5.campTier || 1) < 3) {
      const c = DL.CAMP_TIERS[(st5.campTier || 1) + 1].cost;
      if (DL.Base.canAfford(st5, c)) { DL.Base.expandCamp(st5); acted = true; }
    }
    if (!acted) {
      const want = plan.concat([['cannon', 5], ['frost', 7], ['medic', 8], ['warehouse', 9], ['tower', 10], ['cannon', 11]]);
      for (const [type, slot] of want) {
        if (slot >= DL.slotCount(st5)) continue;
        if (!DL.Base.buildingAtSlot(st5, slot)) {
          const cfg = DL.CONFIG.BUILD[type];
          if (cfg.unlockTier && (st5.campTier || 1) < cfg.unlockTier) continue;
          const c = DL.Base.cost(st5, type);
          if (DL.Base.canAfford(st5, c)) { DL.Base.build(st5, type, slot); acted = true; }
          break;
        }
      }
    }
    if (!acted) {
      const cand = st5.buildings.filter(b => (b.level || 1) < 3)[0];
      if (cand) { const c = DL.Base.upgradeCost(st5, cand);
        if (c && DL.Base.canAfford(st5, c)) { DL.Base.upgrade(st5, cand); acted = true; } }
    }
    if (!acted && (st5.coreHp < st5.coreMax * 0.7 || st5.shieldHp < st5.shieldMax * 0.45)) {
      const c = DL.Base.cost(st5, 'repair');
      if (DL.Base.canAfford(st5, c)) { DL.Base.repairCore(st5); acted = true; }
    }
    if (G.clockMinutes(st5) >= 1010) break;
    if (!st5.moveTarget) {
      const nodes = st5.nodes.filter(n => n.remain > 0)
        .sort((a, b) => Math.hypot(a.x - st5.player.x, a.y - st5.player.y) - Math.hypot(b.x - st5.player.x, b.y - st5.player.y));
      if (nodes.length) G.onCanvasClick(nodes[0].x, nodes[0].y);
      else break;
    }
    G.update(0.1);
  }
  if (st5.phase === 'day') G.beginNight();
  let ng = 0;
  while (st5.phase === 'night' && ng++ < 20000) {
    if ((st5.skillCd || 0) <= 0 && st5.enemies.length >= 4) G.castSkill();
    // 林夜站罩边协防
    const nearE = st5.enemies.slice().sort((a, b) =>
      Math.hypot(a.x - DL.CONFIG.CORE_X, a.y - DL.CONFIG.CORE_Y) -
      Math.hypot(b.x - DL.CONFIG.CORE_X, b.y - DL.CONFIG.CORE_Y))[0];
    if (nearE) { st5.player.x = DL.CONFIG.CORE_X + (nearE.x - DL.CONFIG.CORE_X) * 0.55;
      st5.player.y = DL.CONFIG.CORE_Y + (nearE.y - DL.CONFIG.CORE_Y) * 0.55; }
    G.update(0.1);
  }
  console.log(`  第${day}夜后: phase=${st5.phase} day=${st5.day} 诡火=${Math.ceil(st5.coreHp)} 罩=${Math.ceil(st5.shieldHp)}/${st5.shieldMax} 建筑=${st5.buildings.length} 营地=${DL.CAMP_TIERS[st5.campTier].name} 击杀=${st5.kills} 天气=${st5.weather ? st5.weather.name : '-'}`);
  if (st5.phase === 'gameover') break;
}
assert.ok(st5.day >= 8 || st5.phase === 'gameover', '自玩应推进多天');
console.log('✓ v5 全部断言通过 · 自玩到第', st5.day, '天', st5.phase);
