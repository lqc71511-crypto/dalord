const { sandbox: S, els, rafQ } = require('./harness.js');
const DL = S.DL, G = DL.Game;
let err = null;
try {
  G.init();
  console.log('init 完成 | 已入队 raf:', rafQ.length, '| 素材:', Object.keys(DL.Assets.img).join(','));
  G.startGame();
  const st = G.state;
  console.log('开局 | 阶段:', st.phase, '| 木/石/诡石:', st.wood, st.stone, st.scrap, '| 诡火:', st.coreHp + '/' + st.coreMax, '| 资源点:', st.nodes.length);
  console.log('标题页 hidden:', els['title-screen'].classList.contains('hidden'), '| 游戏页 hidden:', els['game-screen'].classList.contains('hidden'));

  // 跑主循环：手动推 rAF
  let t = 1000, frames = 0;
  function step(dt) { t += dt * 1000; S.__now = t; G.loop(t); frames++; }
  step(0.016);

  // 白天：直接放建筑再入夜
  st.wood = 200; st.stone = 200; st.scrap = 100;
  G.selectBuild('tower'); G.onSlotClick(DL.Base.slotPos(0).x + 1, DL.Base.slotPos(0).y + 1);
  DL.Base.build(st, 'tower', 1);
  DL.Base.build(st, 'wall', 2);
  DL.Base.build(st, 'gen', 3);
  console.log('建造后 | 建筑:', st.buildings.map(b => b.type).join(','), '| 剩余 木/石/诡石:', st.wood, st.stone, st.scrap);
  G.requestNight();
  console.log('入夜 | 阶段:', st.phase, '| 本波总数:', st.wave.total, '| 名单:', st.wave.queue.join(','));
  let maxE = 0;
  for (let i = 0; i < 3000 && st.phase === 'night'; i++) { step(0.05); maxE = Math.max(maxE, st.enemies.length); }
  console.log('夜战结束 | 阶段:', st.phase, '| 天数:', st.day, '| 击退:', st.kills, '| 峰值诡物:', maxE, '| 诡火:', Math.ceil(st.coreHp) + '/' + st.coreMax, '| 帧数:', frames);
  console.log('横幅文本:', els['banner-title'].textContent, '/', els['banner-sub'].textContent);

  // 事件：第2天招募
  st.day = 2; st.wood = 100; st.stone = 100;
  G.maybeShowEvent();
  console.log('事件弹窗 | eventOpen:', st.eventOpen, '| 名字:', els['event-name'].textContent, '| tag:', els['event-tag'].textContent);
  console.log('选项1:', els['event-opt1'].innerHTML.replace(/<[^>]+>/g, ' '));
  console.log('选项2:', els['event-opt2'].innerHTML.replace(/<[^>]+>/g, ' '));
  els['event-opt1'].onclick && els['event-opt1'].onclick();
  console.log('招募后 | 同伴:', JSON.stringify(st.heroes), '| eventOpen:', st.eventOpen);

  // 第3天抉择 → 强化
  st.day = 3; st.coreHp = 50;
  G.maybeShowEvent();
  console.log('抉择弹窗 | 名字:', els['event-name'].textContent, '| 选项1:', els['event-opt1'].innerHTML.replace(/<[^>]+>/g, ' '));
  els['event-opt1'].onclick();
  console.log('精进后 | 同伴:', JSON.stringify(st.heroes), '| 木/石:', st.wood, st.stone, '| 诡火:', Math.ceil(st.coreHp) + '/' + st.coreMax);

  // 第3天抉择 → 牺牲（另一个角色需在队，先手动加 lin）
  st.heroes.push({ id: 'lin', strengthened: false });
  G.maybeShowEvent();
  els['event-opt2'].onclick();
  console.log('燃命后 | 演出中:', st.cinematic, '| 同伴:', JSON.stringify(st.heroes), '| 已逝:', st.lost, '| 伤害加成:', st.dmgBonus, '| 诡火:', Math.ceil(st.coreHp) + '/' + st.coreMax);
  DL.UI.hideCinematic();
  console.log('演出关闭 | cinematic:', st.cinematic, '| 提示:', els['toast'].textContent);

  // ---- v2 古代化 + 双视角断言 ----
  const assert = require('assert');
  assert.strictEqual(DL.CONFIG.BUILD.tower.name, '箭塔');
  assert.strictEqual(DL.CONFIG.BUILD.wall.name, '拒马土墙');
  assert.strictEqual(DL.CONFIG.BUILD.gen.name, '火脉阵眼');
  assert.strictEqual(DL.CONFIG.BUILD.repair.name, '添薪续火');
  assert.strictEqual(DL.CONFIG.NODES.scrap.name, '诡石');
  assert.strictEqual(DL.CONFIG.ENEMY.walker.name, '雾行尸');
  assert.strictEqual(DL.CONFIG.ENEMY.runner.name, '疾行诡');
  assert.strictEqual(DL.CONFIG.ENEMY.brute.name, '独眼巨诡');
  assert.strictEqual(DL.CONFIG.ENEMY.boss.name, '诡将·无面');
  assert.strictEqual(DL.Heroes.def('ash').role, '铸火匠');
  assert.ok(!DL.Assets.LIST.terrain && !DL.Assets.LIST.keyart, '现代底图应已停用');
  // 庇护罩：建筑少=蓝白小罩(1)，建筑够多或天数够=红色大罩(2)
  assert.strictEqual(DL.Base.shieldTier({ buildings: [], day: 1 }), 1);
  assert.strictEqual(DL.Base.shieldTier({ buildings: [1,2,3,4,5], day: 1 }), 2);
  assert.strictEqual(DL.Base.shieldTier({ buildings: [], day: 5 }), 2);
  // 3D 联动签名：建筑变化签名必变，顺序无关
  const sig1 = DL.Camp3D.buildingSignature({ buildings: [{type:'tower',slot:0},{type:'gen',slot:6}] });
  const sig2 = DL.Camp3D.buildingSignature({ buildings: [{type:'gen',slot:6},{type:'tower',slot:0}] });
  const sig3 = DL.Camp3D.buildingSignature({ buildings: [{type:'tower',slot:0}] });
  assert.strictEqual(sig1, sig2);
  assert.notStrictEqual(sig1, sig3);
  // Node 环境无 THREE：available 必须安全返回 false，enterCamp 不崩且留在 2D
  assert.strictEqual(DL.Camp3D.available(), false);
  st.phase = 'day'; st.eventOpen = false; st.cinematic = false; st.view = '2d';
  assert.strictEqual(G.enterCamp(), false);
  assert.strictEqual(st.view, '2d');
  // v3：3D 名牌随机名字不重样
  const names = new Set();
  for (let i = 0; i < 30; i++) names.add(DL.Camp3D.randomName());
  assert.strictEqual(names.size, 30, '随机名字应不重样');
  assert.ok([...names].every(n => n.length >= 3), '名字应为姓+名');
  console.log('v3 断言通过 | 随机名字不重样:', [...names].slice(0, 5).join(' '));
  console.log('v2 断言通过 | 古代命名/庇护罩等级/3D联动签名/无WebGL降级');
  // 开场剧情对齐：第1天71号站只有林夜+张西号，无流民；守住第一夜后逐日增多
  assert.strictEqual(DL.campPopulation(1).d2, 0); assert.strictEqual(DL.campPopulation(1).d3, 0);
  assert.strictEqual(DL.campPopulation(2).d2, 3); assert.strictEqual(DL.campPopulation(2).d3, 3);
  assert.ok(DL.campPopulation(3).d2 > DL.campPopulation(2).d2);
  assert.ok(DL.campPopulation(5).d3 >= DL.campPopulation(4).d3);
  assert.strictEqual(DL.Heroes.eventForDay({ day: 1, heroes: [], lost: [] }), null, '第1天不应有招募事件');
  console.log('剧情对齐断言通过 | 第1天无流民/第2天起投奔/第1天无招募');
  // 横屏模式开关：CSS 旋转切换 + 坐标换算（旋转90°: 本地=(dy,-dx)）
  // 游戏内横屏按钮必须真在 index.html 里（harness 会自动造元素，光查 els 不算）
  var fs2 = require('fs');
  assert.ok(fs2.readFileSync('index.html', 'utf8').includes('id="btn-landscape-game"'), '游戏内横屏按钮应在 index.html');
  assert.ok(fs2.readFileSync('css/style.css', 'utf8').includes('.btn-landscape-game'), '游戏内横屏按钮样式应在 style.css');
  G.setCssLandscape(true);
  assert.strictEqual(G.isCssLandscape(), true);
  assert.strictEqual(els['btn-landscape'].textContent, '↻ 退出横屏');
  assert.strictEqual(els['btn-landscape-game'].textContent, '↻ 退出横屏', '游戏内按钮文字应同步');
  var d1 = G.localDelta(10, 3); assert.strictEqual(d1.dx, 3); assert.strictEqual(d1.dy, -10);
  var o1 = G.localOffset(30, 200, { left: 0, top: 0, width: 390, height: 844 }); assert.strictEqual(o1.x, 200); assert.strictEqual(o1.y, 360);
  G.setCssLandscape(false);
  assert.strictEqual(G.isCssLandscape(), false);
  assert.strictEqual(els['btn-landscape-game'].textContent, '↻ 横屏游玩', '退出后游戏内按钮文字应同步');
  var d2 = G.localDelta(10, 3); assert.strictEqual(d2.dx, 10); assert.strictEqual(d2.dy, 3);
  var o2 = G.localOffset(30, 200, { left: 0, top: 0, width: 390, height: 844 }); assert.strictEqual(o2.x, 30); assert.strictEqual(o2.y, 200);
  console.log('横屏模式断言通过 | 开关切换/坐标换算');
  // 存档：保存/读档恢复/继续按钮/覆盖确认
  st.day = 1; st.wood = 77; st.stone = 66; st.scrap = 55; st.coreHp = 88;
  assert.strictEqual(G.saveGame(true), true);
  assert.strictEqual(G.readSave().wood, 77);
  assert.strictEqual(els['btn-continue'].classList.contains('hidden'), false);
  st.wood = 1; st.day = 9; st.buildings = [];
  assert.strictEqual(G.continueGame(), true);
  assert.strictEqual(G.state.day, 1); assert.strictEqual(G.state.wood, 77);
  assert.strictEqual(G.state.coreHp, 88); assert.ok(G.state.buildings.length > 0, '建筑应恢复');
  G.startGame(); // 有存档应弹覆盖确认，不直接重开
  assert.strictEqual(G.state.wood, 77, '确认前不应覆盖');
  els['modal-primary'].onclick();
  assert.strictEqual(G.state.day, 1); assert.strictEqual(G.state.wood, 50, '确认后新游戏');
  console.log('存档断言通过 | 保存/继续恢复/覆盖确认');
  // 入夜转场：3D 时先转场不硬切，0.9s 切2D开波，可跳过
  var st2 = G.state;
  DL.Camp3D.available = function () { return true; };
  st2.phase = 'day'; st2.view = '3d'; st2.eventOpen = false; st2.cinematic = false;
  G.beginNight();
  assert.ok(G.nightTransition, '应进入转场'); assert.strictEqual(st2.phase, 'day');
  G.update(0.5); assert.strictEqual(st2.view, '3d', '转场前半仍在3D');
  G.update(0.5); assert.strictEqual(st2.view, '2d'); assert.strictEqual(st2.phase, 'night');
  G.update(1.0); assert.strictEqual(G.nightTransition, null, '转场应结束');
  st2.phase = 'day'; st2.view = '3d'; st2.enemies = []; st2.wave = null;
  G.beginNight(); G.skipNightTransition();
  assert.strictEqual(G.nightTransition, null); assert.strictEqual(st2.phase, 'night', '跳过应立即开波');
  console.log('入夜转场断言通过 | 拉高转场/中途切换/跳过');
  // 点击移动 + 游戏时钟：无2D摇杆、点地面走过去、点资源赶路采集并显示耗时、18:00自动入夜
  var htmlNow = fs2.readFileSync('index.html', 'utf8');
  assert.ok(!htmlNow.includes('id="joy-zone"'), '2D摇杆应已去掉');
  assert.ok(htmlNow.includes('id="btn-landscape-game"'), '游戏内横屏按钮仍在');
  var st4 = G.state;
  st4.phase = 'day'; st4.view = '2d'; st4.eventOpen = false; st4.cinematic = false;
  st4.dayTimer = DL.CONFIG.DAY_DURATION; st4.buildSel = null; st4.heroes = [];
  assert.strictEqual(G.formatClock(G.clockMinutes(st4)), '06:00');
  st4.dayTimer = DL.CONFIG.DAY_DURATION / 2;
  assert.strictEqual(G.formatClock(G.clockMinutes(st4)), '12:00');
  DL.UI.update(st4);
  assert.strictEqual(els['hud-timer'].textContent, '12:00', 'HUD应显示游戏时钟');
  // 点地面：自动走过去并显示预计耗时
  st4.dayTimer = DL.CONFIG.DAY_DURATION;
  st4.player.x = 480; st4.player.y = 350;
  G.onCanvasClick(700, 350);
  assert.ok(st4.moveTarget && !st4.moveTarget.node, '点地面应设移动目标');
  assert.ok(st4.actionText.includes('移动中'), '应显示移动耗时: ' + st4.actionText);
  for (let i = 0; i < 40 && st4.moveTarget; i++) G.update(0.05);
  assert.ok(Math.abs(st4.player.x - 700) < 6, '林夜应走到点击处 x=' + st4.player.x);
  // 点资源：赶路+采集，资源增加，时钟流逝
  var node = st4.nodes[0];
  node.x = 760; node.y = 350; node.remain = 5; node.max = 5; node.cd = 0;
  var woodBefore = st4.wood + st4.stone + st4.scrap;
  var clockBefore = G.clockMinutes(st4);
  G.onCanvasClick(node.x, node.y);
  assert.ok(st4.moveTarget && st4.moveTarget.node === node, '点资源应锁定采集目标');
  assert.ok(els['toast'].textContent.includes('赶路约'), '应提示预计耗时: ' + els['toast'].textContent);
  for (let i = 0; i < 120 && st4.nodes.indexOf(node) >= 0 && st4.phase === 'day'; i++) G.update(0.05);
  assert.ok(st4.wood + st4.stone + st4.scrap > woodBefore, '采集后资源应增加');
  assert.ok(G.clockMinutes(st4) > clockBefore, '赶路采集应消耗游戏时间');
  // 时间到 18:00 自动入夜
  st4.phase = 'day'; st4.view = '2d'; st4.dayTimer = 0.01; st4.moveTarget = null;
  G.update(0.05);
  assert.strictEqual(st4.phase, 'night', '18:00应自动入夜');
  assert.strictEqual(G.formatClock(G.clockMinutes(st4)), '18:00');
  console.log('点击移动/时钟断言通过 | 点地面/点资源采集耗时/06:00-18:00自动入夜/无2D摇杆');

  // 失败路径：正常入夜，再把诡火打到 1 点，放一只贴脸诡物
  var st3 = G.state; st3.phase = 'day'; st3.view = '2d'; st3.enemies = []; st3.wave = null;
  G.beginNight();
  st3.coreHp = 1;
  st3.enemies.push({ type: 'walker', x: DL.CONFIG.CORE_X, y: DL.CONFIG.CORE_Y, hp: 9999, maxHp: 9999, speed: 0, dmg: 5, r: 11, cd: 1, atkCd: 0, hit: 0, angle: 0, bob: 0, color: '#c8503f' });
  for (let i = 0; i < 40 && st3.phase === 'night'; i++) step(0.05);
  console.log('失败路径 | 阶段:', st3.phase, '| 弹窗标题:', els['modal-title'].textContent, '| 描述:', els['modal-desc'].textContent.slice(0, 30) + '...');
  console.log('循环累计帧数:', frames);
} catch (e) { err = e; }
if (err) { console.log('✗ 运行时异常:', err.stack); process.exit(1); }
console.log('✓ 全流程冒烟通过');
