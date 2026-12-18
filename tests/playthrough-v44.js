// v4.4 自测：完整玩多局（采集→建造/升级→入夜守城→黎明），多策略找问题
const { sandbox: S, els } = require('./harness.js');
const DL = S.DL, G = DL.Game;
G.init();

function playGame(name, plan) {
  G.startGame(true);
  const st = G.state;
  let t = 1000;
  const step = (dt) => { G.update(dt); };  // 直跑逻辑不渲染（快）
  const log = [];
  for (let day = 1; day <= 7; day++) {
    if (st.phase === 'gameover' || st.phase === 'victory') break;
    // 白天：按计划建造/升级，材料不够就去采集，17点前收尾
    if (st.eventOpen) { const b = els['event-opt1']; if (b && b.onclick) b.onclick();
      if (st.eventOpen && st.day % 2 === 0) { const b2 = els['event-opt2']; if (b2 && b2.onclick) b2.onclick(); } }
    let guard = 0;
    while (st.phase === 'day' && guard++ < 4000) {
      if (st.eventOpen) { const b = els['event-opt1']; if (b && b.onclick) b.onclick();
      if (st.eventOpen && st.day % 2 === 0) { const b2 = els['event-opt2']; if (b2 && b2.onclick) b2.onclick(); } }
      const mins = G.clockMinutes(st);
      // 建造计划：[type, slot] 依次尝试
      let acted = false;
      for (const [type, slot] of plan.builds) {
        if (!DL.Base.buildingAtSlot(st, slot)) {
          const c = DL.Base.cost(st, type);
          if (DL.Base.canAfford(st, c)) { DL.Base.build(st, type, slot); acted = true; }
          break;
        }
      }
      if (!acted && plan.upgrade) {
        const cand = st.buildings.filter(b => (b.level || 1) < 3)
          .sort((a, b) => (a.type === 'tower' ? 0 : 1) - (b.type === 'tower' ? 0 : 1))[0];
        if (cand) {
          const c = DL.Base.upgradeCost(st, cand);
          if (c && DL.Base.canAfford(st, c) && mins < 900) { DL.Base.upgrade(st, cand); acted = true; }
        }
      }
      if (!acted && (st.coreHp < st.coreMax * 0.75 || st.shieldHp < st.shieldMax * 0.5)) {
        const c = DL.Base.cost(st, 'repair');
        if (DL.Base.canAfford(st, c)) { DL.Base.repairCore(st); acted = true; }
      }
      if (mins >= 1010) break;                 // 16:50 后准备入夜
      if (!st.moveTarget) {
        // 采最近的资源点（优先缺的）
        // 按下一建筑/升级的缺口决定采什么（木/石/箱）
        let need = null;
        const nextB = plan.builds.find(([ty, sl]) => !DL.Base.buildingAtSlot(st, sl));
        const cost = nextB ? DL.Base.cost(st, nextB[0]) : { wood: 30, stone: 30, scrap: 8 };
        if (st.wood < cost.wood + 14) need = 'tree';
        else if (st.stone < cost.stone + 14) need = 'stone';
        else if (st.scrap < cost.scrap + 6) need = 'crate';
        else need = st.wood < st.stone ? 'tree' : 'stone';
        const nodes = st.nodes.filter(n => n.remain > 0)
          .sort((a, b) => {
            const pa = need && a.type === need ? 0 : 1, pb = need && b.type === need ? 0 : 1;
            if (pa !== pb) return pa - pb;
            return Math.hypot(a.x - st.player.x, a.y - st.player.y) - Math.hypot(b.x - st.player.x, b.y - st.player.y);
          });
        if (nodes.length) G.onCanvasClick(nodes[0].x, nodes[0].y);
      }
      step(0.1); DL.UI.update(st);
      if (st.eventOpen) { const b = els['event-opt1']; if (b && b.onclick) b.onclick();
      if (st.eventOpen && st.day % 2 === 0) { const b2 = els['event-opt2']; if (b2 && b2.onclick) b2.onclick(); } }
    }
    const before = { core: Math.ceil(st.coreHp), shield: Math.ceil(st.shieldHp) + '/' + st.shieldMax,
      res: [st.wood, st.stone, st.scrap].join('/'),
      bld: st.buildings.map(b => b.type[0] + (b.level || 1)).join(',') };
    if (st.eventOpen) { const b = els['event-opt1']; if (b && b.onclick) b.onclick();
      if (st.eventOpen && st.day % 2 === 0) { const b2 = els['event-opt2']; if (b2 && b2.onclick) b2.onclick(); } }
    G.beginNight();
    let nightSteps = 0;
    while (st.phase === 'night' && nightSteps++ < 6000) {
      // 林夜站到护罩内缘迎敌（自动攻击够得着罩外诡物）
      if (nightSteps % 20 === 0 && st.enemies.length) {
        const e = st.enemies[0];
        const a = Math.atan2(e.y - DL.CONFIG.CORE_Y, e.x - DL.CONFIG.CORE_X);
        const R = DL.Base.shieldRadius(st) - 34;
        G.onCanvasClick(DL.CONFIG.CORE_X + Math.cos(a) * R, DL.CONFIG.CORE_Y + Math.sin(a) * R);
      }
      step(0.05);
    }
    log.push(`第${day}夜前 诡火${before.core} 罩${before.shield} 资源${before.res} 建筑[${before.bld}] -> ${st.phase} 诡火${Math.ceil(st.coreHp)} 罩${Math.ceil(st.shieldHp)}/${st.shieldMax} 击杀${st.kills} 建筑剩${st.buildings.length}`);
    if (st.eventOpen) { const b = els['event-opt1']; if (b && b.onclick) b.onclick();
      if (st.eventOpen && st.day % 2 === 0) { const b2 = els['event-opt2']; if (b2 && b2.onclick) b2.onclick(); } }
  }
  console.log('== ' + name + ' == 结果: ' + st.phase + ' 第' + st.day + '天');
  log.forEach(l => console.log('  ' + l));
  return st;
}

const balanced = playGame('均衡流（2塔+城墙+灯塔+升级）', {
  builds: [['tower', 0], ['tower', 4], ['wall', 2], ['gen', 6], ['tower', 1], ['wall', 5], ['tower', 3], ['gen', 7]],
  upgrade: true
});
const towerHeavy = playGame('塔海流（6塔+灯塔）', {
  builds: [['tower', 0], ['tower', 2], ['tower', 4], ['tower', 6], ['gen', 1], ['tower', 3], ['tower', 5], ['tower', 7]],
  upgrade: true
});
const wallHeavy = playGame('城墙流（4墙+2塔）', {
  builds: [['wall', 0], ['tower', 2], ['wall', 4], ['tower', 6], ['wall', 1], ['wall', 5], ['gen', 3], ['tower', 7]],
  upgrade: true
});
const lazy = playGame('摆烂流（只建1塔不升级）', {
  builds: [['tower', 0]], upgrade: false
});
const none = playGame('裸奔流（不建造）', { builds: [], upgrade: false });

const assert = require('assert');
assert.ok(balanced.phase === 'victory' || balanced.day >= 6, '均衡流应能打到后期/通关');
assert.ok(none.phase === 'gameover', '裸奔应失守');
console.log('✓ 多局自测完成');
