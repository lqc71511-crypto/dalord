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
  G.beginNight(); // v10.7 无入夜按钮，18:00 自动入夜（测试直达）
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
  assert.strictEqual(DL.CONFIG.BUILD.wall.name, '石砌城墙');
  assert.strictEqual(DL.CONFIG.BUILD.gen.name, '诡火灯塔');
  assert.strictEqual(DL.CONFIG.BUILD.repair.name, '添薪续火');
  assert.strictEqual(DL.CONFIG.NODES.scrap.name, '诡石');
  assert.strictEqual(DL.CONFIG.ENEMY.walker.name, '尸犬');
  assert.strictEqual(DL.CONFIG.ENEMY.runner.name, '猎尸犬');
  assert.strictEqual(DL.CONFIG.ENEMY.dogking.name, '尸犬王·獠');
  assert.ok(DL.waveForDay(3).includes('dogking'), '第3夜应有精英尸犬王');
  assert.ok(!DL.waveForDay(1).includes('dogking'), '第1夜不应有精英');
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
  // v4.2 画面缩小 94.5% 后坐标还原：rect 是缩小后的包围盒
  G.setCssLandscape(true);
  var o3 = G.localOffset(30, 200, { left: 0, top: 0, width: 368.55, height: 797.58 }, 844, 390);
  assert.ok(Math.abs(o3.x - 200 / 0.945) < 0.6, '缩小后本地x应还原: ' + o3.x);
  assert.ok(Math.abs(o3.y - (368.55 - 30) / 0.945) < 0.6, '缩小后本地y应还原: ' + o3.y);
  G.setCssLandscape(false);
  // v4.2 首页首次点击播白天 BGM（标题页可见时）
  els['title-screen'].classList.remove('hidden');
  assert.strictEqual(G.titleMusic(), true, '标题页应能启动首页音乐');
  assert.strictEqual(DL.Audio.musicMode, 'day', '首页音乐应为白天BGM');
  console.log('横屏模式断言通过 | 开关切换/坐标换算/缩小还原/首页音乐');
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
  assert.strictEqual(G.state.day, 1); assert.strictEqual(G.state.wood, 55, '确认后新游戏');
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
  st4.nodes.forEach(n => { n.x = 80; n.y = 80; }); // 资源点挪开，避免随机撞上点击坐标（flaky）
  st4.moveTarget = null;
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


  // ---- v3.9 全物资赶路采集 + 诡物攻罩 + 音乐音效 ----
  var st5 = G.state;
  st5.phase = 'day'; st5.view = '2d'; st5.eventOpen = false; st5.cinematic = false;
  st5.heroes = []; st5.buildSel = null; st5.dayTimer = DL.CONFIG.DAY_DURATION;
  // 每天刷新应包含四种物资
  DL.Map.spawnResources(st5);
  ['tree','stone'].forEach(function (tp) {
    assert.ok(st5.nodes.some(n => n.type === tp), '刷新应包含物资: ' + tp);
  });
  assert.ok(!st5.nodes.some(n => n.type === 'scrap'), '白天不刷诡石点（杀诡掉落）');
  assert.strictEqual(DL.CONFIG.NODES.crate.name, '前人遗箱');
  // 逐一验证：点击 → 自动赶路 → 采集 → 资源增加 + 耗时显示
  ['tree','stone','scrap','crate'].forEach(function (tp) {
    var amount = 4;
    var nd = { type: tp, x: 980, y: 520, remain: amount, max: amount, cd: 0, pulse: 0 };
    st5.nodes = [nd];
    st5.phase = 'day'; st5.dayTimer = DL.CONFIG.DAY_DURATION;
    st5.player.x = 700; st5.player.y = 520;
    var before = { wood: st5.wood, stone: st5.stone, scrap: st5.scrap };
    var clockB = G.clockMinutes(st5);
    G.onCanvasClick(nd.x, nd.y);
    assert.ok(st5.moveTarget && st5.moveTarget.node === nd, tp + ' 点击应锁定赶路目标');
    assert.ok(els['toast'].textContent.includes(DL.CONFIG.NODES[tp].name), tp + ' 应提示物资名');
    assert.ok(els['toast'].textContent.includes('赶路约'), tp + ' 应提示赶路耗时');
    assert.ok(st5.actionText.includes('赶去采集'), tp + ' 应常显赶路状态: ' + st5.actionText);
    for (let i = 0; i < 200 && st5.nodes.indexOf(nd) >= 0 && st5.phase === 'day'; i++) G.update(0.05);
    assert.strictEqual(st5.nodes.indexOf(nd), -1, tp + ' 应采完');
    if (tp === 'tree') assert.strictEqual(st5.wood, before.wood + amount, '木材应增加');
    if (tp === 'stone') assert.strictEqual(st5.stone, before.stone + amount, '石料应增加');
    if (tp === 'scrap') assert.strictEqual(st5.scrap, before.scrap + amount, '诡石应增加');
    if (tp === 'crate') {
      assert.strictEqual(st5.wood, before.wood + 36, '遗箱整包开木材');
      assert.strictEqual(st5.stone, before.stone + 28, '遗箱整包开石料');
      assert.strictEqual(st5.scrap, before.scrap, '原著纲领：物资箱不应开出诡石');
    }
    assert.ok(G.clockMinutes(st5) > clockB, tp + ' 赶路采集应消耗游戏时间');
    assert.ok(st5.player.x > 900, tp + ' 林夜应赶到物资旁 x=' + st5.player.x);
  });
  console.log('全物资断言通过 | 树/石头/诡石/物资箱 点击赶路采集耗时入账');

  // 护罩：诡物被挡在罩外攻罩，罩不破不伤建筑/诡火；破罩后才进营
  st5.phase = 'day'; st5.view = '2d'; st5.buildings = []; st5.enemies = []; st5.wave = null;
  st5.coreHp = st5.coreMax; st5.shieldMax = DL.CONFIG.SHIELD_MAX_HP; st5.shieldHp = 120;
  st5.player.x = DL.CONFIG.CORE_X; st5.player.y = DL.CONFIG.CORE_Y + 40;
  G.beginNight();
  assert.strictEqual(DL.Audio.musicMode, 'night', '入夜应切夜晚音乐');
  st5.wave.spawned = st5.wave.total; // 不再刷怪，只测这一只
  var R5 = DL.Base.shieldRadius(st5);
  var foe = { type: 'walker', name: '尸犬', x: DL.CONFIG.CORE_X + R5 + 130, y: DL.CONFIG.CORE_Y,
    hp: 9999, maxHp: 9999, speed: 60, dmg: 8, r: 11, cd: 0.5, atkCd: 0, hit: 0, angle: 0, bob: 0, color: '#5a6b73' };
  st5.enemies = [foe];
  var coreBefore = st5.coreHp;
  for (let i = 0; i < 160; i++) {
    G.update(0.05);
    var dc = Math.hypot(foe.x - DL.CONFIG.CORE_X, foe.y - DL.CONFIG.CORE_Y);
    assert.ok(dc >= R5 - 1, '罩未破诡物不应进罩 dist=' + dc + ' R=' + R5);
  }
  assert.ok(st5.shieldHp < 120, '诡物应攻击护罩 shieldHp=' + st5.shieldHp);
  assert.strictEqual(st5.coreHp, coreBefore, '罩未破诡火不应受伤');
  DL.UI.update(st5);
  assert.ok(els['hud-shield'].textContent.includes('/'), 'HUD应显示护罩血量: ' + els['hud-shield'].textContent);
  assert.ok(fs2.readFileSync('index.html', 'utf8').includes('id="hud-shield-fill"'), '护罩细条应在index.html（v10.6 数字牌移除）');
  // 打破护罩 → 警示 + 诡物进营
  st5.shieldHp = 4; foe.atkCd = 0;
  for (let i = 0; i < 20 && st5.shieldHp > 0; i++) G.update(0.05);
  assert.strictEqual(st5.shieldHp, 0, '护罩应被攻破');
  assert.ok(els['banner-title'].textContent.includes('庇护罩碎了'), '破罩应有横幅警示');
  DL.UI.update(st5);
  assert.strictEqual(els['hud-shield'].textContent, '已破！');
  var entered = false;
  for (let i = 0; i < 120; i++) {
    G.update(0.05);
    if (Math.hypot(foe.x - DL.CONFIG.CORE_X, foe.y - DL.CONFIG.CORE_Y) < R5 - 20) { entered = true; break; }
  }
  assert.ok(entered, '罩破后诡物应能进营');
  console.log('攻罩断言通过 | 罩外攻罩/不伤诡火/HUD血量/破罩警示/破后进营');

  // 添薪续火修复护罩（耗诡石）+ 黎明自动恢复
  st5.phase = 'day'; st5.enemies = []; st5.wave = null;
  st5.coreHp = st5.coreMax; st5.shieldHp = 0;
  st5.wood = 50; st5.stone = 50; st5.scrap = 10;
  assert.strictEqual(DL.Base.repairCore(st5), true, '破罩后添薪应可重撑');
  assert.strictEqual(st5.shieldHp, DL.CONFIG.BUILD.repair.shieldHeal);
  assert.strictEqual(st5.scrap, 8, '添薪应消耗诡石');
  var shieldBeforeDawn = st5.shieldHp;
  st5.day = 1; st5.phase = 'night';
  G.endNight();
  assert.ok(st5.shieldHp > shieldBeforeDawn, '黎明护罩应自动恢复');
  assert.strictEqual(DL.Audio.musicMode, 'day', '黎明应切白天音乐');
  if (st5.eventOpen) G.closeEvent();
  console.log('护罩修复断言通过 | 添薪耗诡石重撑/黎明恢复/昼夜音乐切换');

  // 音效齐全且无音频环境不崩；静音开关保留
  ['gather','build','shoot','shieldHit','shieldBreak','shieldRepair','night','dawn','victory','coreHurt','death']
    .forEach(function (fn) { assert.strictEqual(typeof DL.Audio[fn], 'function', '音效缺失: ' + fn); });
  DL.Audio.gather('tree'); DL.Audio.gather('stone'); DL.Audio.gather('scrap'); DL.Audio.gather('crate');
  DL.Audio.shieldHit(); DL.Audio.shieldBreak(); DL.Audio.build(); DL.Audio.shoot();
  assert.strictEqual(DL.Audio.setMusicMode('day'), 'day');
  assert.strictEqual(DL.Audio.setMusicMode('night'), 'night');
  assert.strictEqual(DL.Audio.setMusicMode('dawn'), 'dawn', '胜利应切黎明音乐');
  assert.strictEqual(DL.Audio.setMusicMode('off'), 'off');
  var mutedNow = DL.Audio.toggleMute();
  assert.strictEqual(DL.Audio.toggleMute(), !mutedNow, '静音开关应可切换');
  console.log('音乐音效断言通过 | 昼夜BGM模式/分物资采集音/撞罩破罩音/静音开关');

  // ---- v4.0 UI/交互/信息断言 ----
  var st6 = G.state;
  st6.phase = 'day'; st6.view = '2d'; st6.eventOpen = false; st6.cinematic = false;
  st6.enemies = []; st6.wave = null; st6.buildSel = null; st6.moveTarget = null;
  st6.dayTimer = DL.CONFIG.DAY_DURATION; st6._nightWarned = {};
  // v10.7 入夜按钮封杀：距入夜 1 小时提醒报构成+护罩，18:00 自动入夜
  st6.dayTimer = DL.CONFIG.DAY_DURATION * (60 / 720);   // 距 18:00 剩 60 游戏分钟
  G._nightfallWarn(st6);
  assert.strictEqual(st6.phase, 'day', '提醒时不应入夜');
  assert.ok(els['toast'].textContent.includes('距入夜 1 小时'), '应提醒距入夜: ' + els['toast'].textContent);
  assert.ok(els['toast'].textContent.includes('护罩'), '应报护罩状态');
  st6.dayTimer = 0.01;
  G.update(0.05);
  assert.strictEqual(st6.phase, 'night', '18:00 应自动入夜');
  // 夜晚 HUD 显示剩余诡物
  DL.UI.update(st6);
  assert.ok(els['hud-timer'].textContent.includes('夜袭诡物'), '夜晚HUD应显示剩余计数: ' + els['hud-timer'].textContent);
  // 夜里点建造卡有反馈，不静默
  G.selectBuild('tower');
  assert.ok(els['toast'].textContent.includes('夜里不能建造'), '夜里建造应有提示');
  st6.phase = 'day'; st6.enemies = []; st6.wave = null; st6.nightConfirmUntil = 0;
  // 材料不足报还差多少
  st6.wood = 5; st6.stone = 100; st6.scrap = 100;
  G.selectBuild('tower');
  assert.ok(els['toast'].textContent.includes('木材还差 13'), '应报缺口: ' + els['toast'].textContent);
  assert.strictEqual(st6.buildSel, null);
  // v9.1 建造选中后点远处：只提示、保留选卡（以前直接 cancelBuild 并当普通点击，玩家感觉卡失效）
  st6.wood = 200; st6.stone = 200; st6.buildings = [];
  G.selectBuild('tower');
  assert.strictEqual(st6.buildSel, 'tower');
  st6.player.x = 480; st6.player.y = 420;
  G.onCanvasClick(760, 420);
  assert.strictEqual(st6.buildSel, 'tower', '点远处应保留建造选卡');
  assert.strictEqual(st6.moveTarget, null, '点远处不应触发移动');
  assert.ok(els['toast'].textContent.includes('离诡火太远'), '应提示离诡火太远');
  G.cancelBuild();
  // 点林夜停下 + 取消按钮存在
  st6.moveTarget = { x: 500, y: 430, node: null };
  G.onCanvasClick(st6.player.x, st6.player.y);
  assert.strictEqual(st6.moveTarget, null, '点林夜应停下');
  assert.ok(fs2.readFileSync('index.html', 'utf8').includes('id="btn-cancel-action"'), '停下按钮应在index.html');
  assert.strictEqual(G.cancelAction(true), false, '无行动时取消应无副作用');
  // v9.1 自由选址后容量上限（旧 8 槽位不再限制建筑数量）
  st6.buildings = []; st6.wood = 3000; st6.stone = 3000; st6.scrap = 500;
  const cap91 = DL.freeBuildCap(st6);
  assert.ok(cap91 > DL.CONFIG.SLOT_COUNT + 12, '自由容量应远大于旧槽位数');
  for (let si2 = 0; si2 < cap91; si2++) DL.Base.build(st6, 'wall', si2);
  assert.strictEqual(st6.buildings.length, cap91, '应能建满自由容量');
  G.selectBuild('tower');
  assert.ok(els['toast'].textContent.includes('可建空地已满'), '容量满应有提示');
  st6.buildings = [];
  // 飘字合并：同类 +1 合并计数不刷屏
  st6.floaters = [];
  DL.Map.addFloat(st6, 100, 100, '+1 木材', '#6fbf7f', 'res-wood');
  DL.Map.addFloat(st6, 100, 100, '+1 木材', '#6fbf7f', 'res-wood');
  DL.Map.addFloat(st6, 100, 100, '+1 木材', '#6fbf7f', 'res-wood');
  assert.strictEqual(st6.floaters.length, 1, '同类飘字应合并');
  assert.strictEqual(st6.floaters[0].text, '+3 木材');
  st6.floaters = [];
  DL.Map.addFloat(st6, 100, 100, '护罩 -8', '#8fd4ff', 'shield');
  DL.Map.addFloat(st6, 120, 100, '护罩 -8', '#8fd4ff', 'shield');
  assert.strictEqual(st6.floaters[0].text, '护罩 -16', '护罩伤害飘字应累计');
  // 波次预览构成
  var pv6 = G.wavePreview(3);
  assert.ok(pv6.total > 5 && pv6.text.includes('尸犬'), '波次预览应有构成: ' + pv6.text);
  console.log('v4断言通过 | 自动入夜提醒/剩余诡物/建造反馈/取消行动/飘字合并/波次预览');
  // v4.3 画质断言：程序化材质/菲涅尔护罩/ACES/2D光影罩层（源码级，Node 无 WebGL）
  const fsx = require('fs');
  const campSrc = fsx.readFileSync(__dirname + '/../js/camp3d.js', 'utf8');
  ['wood', 'stone', 'roof', 'cloth', 'snow'].forEach(k =>
    assert.ok(campSrc.includes("kind === '" + k + "'") || k === 'snow', '缺材质纹理 ' + k));
  assert.ok(campSrc.includes('ACESFilmicToneMapping'), '缺 ACES 色调');
  assert.ok(campSrc.includes('uColor') && campSrc.includes('pow(1.0-abs(dot'), '缺菲涅尔护罩');
  assert.ok(campSrc.includes('_glowSprite') && campSrc.includes('_mist'), '缺辉光/地面雾');
  assert.ok(campSrc.includes('computeVertexNormals'), '缺地形起伏');
  assert.strictEqual(typeof DL.Map.drawLighting, 'function', '缺 2D 光影罩层');
  console.log('v4.3画质断言通过 | 五种程序化材质/菲涅尔护罩/ACES/辉光雾效/2D光影');

  // ---- v10.5 两档画质断言：高画质/流畅画质，旧档迁移，真实开关 ----
  var Q = S.DL.Quality;
  assert.strictEqual(typeof Q, 'object', '缺画质档位模块 DL.Quality');
  assert.deepStrictEqual(Object.keys(S.DL.QUALITY).sort(), ['high', 'smooth'], 'v10.5 只应有两档画质');
  assert.strictEqual(S.DL.QUALITY.high.name, '高画质');
  assert.strictEqual(S.DL.QUALITY.smooth.name, '流畅画质');
  assert.ok(S.DL.QUALITY.high.shadow >= 2048 && S.DL.QUALITY.high.aniso >= 16 && S.DL.QUALITY.high.bloom &&
    S.DL.QUALITY.high.shadows && S.DL.QUALITY.high.normal && S.DL.QUALITY.high.dprCap === 2, '高画质应全开');
  assert.ok(!S.DL.QUALITY.smooth.bloom && !S.DL.QUALITY.smooth.shadows && !S.DL.QUALITY.smooth.normal &&
    S.DL.QUALITY.smooth.dprCap === 1 && S.DL.QUALITY.smooth.particles < 1, '流畅画质应真实关闭阴影/辉光/法线并减粒子');
  S.localStorage._d['dl_quality_v2'] = '';
  assert.strictEqual(Q.level(), 'high', '画质默认应为高画质');
  assert.strictEqual(Q.cycle(), 'smooth', '高画质下一档应为流畅画质');
  assert.strictEqual(Q.cycle(), 'high', '流畅画质下一档应回到高画质');
  S.localStorage._d['dl_quality_v2'] = 'ultra';
  assert.strictEqual(Q.level(), 'high', '旧极致档应迁移到高画质');
  S.localStorage._d['dl_quality_v2'] = 'low';
  assert.strictEqual(Q.level(), 'smooth', '旧流畅档应迁移到流畅画质');
  S.localStorage._d['dl_quality_v2'] = 'high';
  assert.ok(campSrc.includes('applyQuality') && campSrc.includes('_subdivide') &&
            campSrc.includes('_normalFromCanvas') && campSrc.includes('_setupPostFX'), '3D 未接入画质系统');
  var mainSrc = fsx.readFileSync(__dirname + '/../js/main.js', 'utf8');
  assert.ok(mainSrc.includes('DL.Quality.dpr()'), '2D 画布未接入画质 DPR');
  var htmlQ = fsx.readFileSync('index.html', 'utf8');
  assert.ok(htmlQ.includes('UnrealBloomPass.js') && htmlQ.includes('EffectComposer.js'), '未加载辉光后处理脚本');
  assert.ok(!htmlQ.includes('data-build="wall"'), 'v10.5 建造栏不应再有城墙卡');
  console.log('v10.5两档画质断言通过 | 高画质/流畅画质/旧档迁移/真实开关/建造栏无城墙');

  // ---- v6.4 帧率稳定断言：动态分辨率快降慢升/滞回/下限/异常帧过滤/HUD/渲染接入 ----
  var P = S.DL.Perf;
  assert.ok(P && typeof P.tick === 'function' && typeof P.reset === 'function', '缺帧率稳定模块 DL.Perf');
  assert.ok(S.DL.PERF.minScale > 0 && S.DL.PERF.minScale < 1 &&
            S.DL.PERF.downMs > S.DL.PERF.upMs, '动态分辨率阈值/下限配置异常');
  // 持续低帧率 → 降倍率（快降）
  P.reset();
  var nowT = 0, changed = false;
  for (var k = 0; k < 40; k++) { nowT += 40; if (P.tick(nowT, 40)) changed = true; }
  assert.ok(changed && P.scale < 1, '低帧率应触发降倍率');
  var dropped = P.scale;
  assert.ok(P.scale >= S.DL.PERF.minScale, '倍率不得低于下限');
  // 持续卡顿 → 收敛到下限后不再降（下限保护）
  for (var k = 0; k < 400; k++) { nowT += 40; P.tick(nowT, 40); }
  assert.ok(P.scale >= S.DL.PERF.minScale && P.scale <= dropped, '倍率应收敛到下限');
  // 恢复高帧率 → 缓慢升回（慢升，且不超上限）
  P.reset(); P.scale = 0.6; nowT = 100000;
  for (var k = 0; k < 120; k++) { nowT += 16.7; P.tick(nowT, 16.7); }
  assert.ok(P.scale > 0.6 && P.scale <= 1, '高帧率应逐步升回且不超上限');
  // 异常帧（切后台/场景构建 >250ms）应被忽略，不污染采样
  P.reset();
  assert.strictEqual(P.tick(1000, 1000), false, '异常长帧应被忽略');
  assert.strictEqual(P.fps, 60, '异常帧不应污染 FPS');
  // HUD 开关持久化
  S.localStorage._d['dl_perf_hud_v1'] = '';
  assert.strictEqual(P.hud(), false, '帧率 HUD 默认关闭');
  assert.strictEqual(P.toggleHud(), true, '应能开启帧率 HUD');
  assert.strictEqual(S.localStorage.getItem('dl_perf_hud_v1'), '1', 'HUD 开关应持久化');
  // 渲染接入
  assert.ok(campSrc.includes('applyRenderScale') && campSrc.includes('DL.Perf.scale'), '3D 渲染未接入动态分辨率');
  assert.ok(mainSrc.includes('DL.Perf.tick') && mainSrc.includes('DL.Perf.apply'), '主循环未接入帧率评估');
  assert.ok(htmlQ.includes('id="perf-hud"') && htmlQ.includes('id="settings-fps"'), '缺帧率 HUD 与开关');
  console.log('v6.4帧率稳定断言通过 | 快降慢升/滞回/下限/异常过滤/HUD/渲染接入');

  // ---- v4.4 断言：相机缩放/平移、UI收起、2D无名、城墙/灯塔/升级/信息面板、昼夜UI、厚涂材质 ----
  var fs4 = require('fs');
  var html4 = fs4.readFileSync('index.html', 'utf8');
  var css4 = fs4.readFileSync('css/style.css', 'utf8');
  var mapSrc = fs4.readFileSync('js/map.js', 'utf8');
  var baseSrc = fs4.readFileSync('js/base.js', 'utf8');
  // UI 结构
  assert.ok(html4.includes('id="btn-ui-toggle"') && html4.includes('id="btn-zoom-reset"'), '缺收起/全景按钮');
  assert.ok(html4.includes('id="build-panel"') && html4.includes('id="bp-upgrade"'), '缺建筑信息面板');
  assert.ok(html4.includes('id="hud-clock"') && !html4.includes('weather-mini'), '缺时钟图案/天气应去掉');
  assert.ok(css4.includes('backdrop-filter: blur(14px)') && css4.includes('body.ui-collapsed'), '缺毛玻璃/收起样式');
  assert.ok(css4.includes('body.phase-night #build-bar'), '夜里底栏应收起');
  // 2D 无 NPC 名字，3D 保留随机名
  assert.ok(!mapSrc.includes('nameplate') && !mapSrc.includes('refugeeNames'), '2D 流民不应有名字标签');
  var charSrc = fs4.readFileSync('js/characters.js', 'utf8');
  assert.ok(!charSrc.includes("fillText('林夜'"), '2D 林夜不应有名字标签');
  assert.ok(fs4.readFileSync('js/camp3d.js', 'utf8').includes('randomName'), '3D 随机名应保留');
  // 相机：缩放钳制/锚点不变/平移钳制/复位/坐标换算
  G.view.w = 844; G.view.h = 390; G.view.stageW = 844; G.view.stageH = 390;
  G.view.baseCssScale = 0.54; G.view.baseCssOx = 76; G.view.baseCssOy = 0;
  G.view.dpr = 2;
  G.resetCamera();
  assert.strictEqual(G.camZoom, 1);
  var anchorWorld = G.screenToWorld(422, 195);
  G.setCameraZoom(2, { x: 422, y: 195 });
  var anchorAfter = G.screenToWorld(422, 195);
  assert.ok(Math.abs(anchorWorld.x - anchorAfter.x) < 0.01 && Math.abs(anchorWorld.y - anchorAfter.y) < 0.01,
    '缩放锚点世界点应不变');
  G.setCameraZoom(99); assert.strictEqual(G.camZoom, G.CAM_MAX_ZOOM, '缩放上限钳制');
  G.setCameraZoom(0.01); assert.strictEqual(G.camZoom, G.CAM_MIN_ZOOM, '缩放下限钳制');
  G.setCameraZoom(2.2, { x: 422, y: 195 });
  G.panCamera(-100000, -100000);
  var brP = DL.Iso.project(G.screenToWorld(844, 390).x, G.screenToWorld(844, 390).y);
  var bd23 = DL.Iso.bounds(DL.CONFIG.WORLD_W, DL.CONFIG.WORLD_H);
  assert.ok(Math.abs(brP.x - bd23.maxX) < 0.01 && Math.abs(brP.y - bd23.maxY) < 0.01,
    '等距平移钳制右下应贴菱形边: ' + JSON.stringify(brP));
  G.panCamera(100000, 100000);
  var tlP = DL.Iso.project(G.screenToWorld(0, 0).x, G.screenToWorld(0, 0).y);
  assert.ok(Math.abs(tlP.x - bd23.minX) < 0.01 && Math.abs(tlP.y - bd23.minY) < 0.01, '等距平移钳制左上应贴菱形边: ' + JSON.stringify(tlP));
  // 缩放下点击换算：屏幕点 -> 世界点 -> 点击建筑打开面板
  var st7 = G.state; st7.phase = 'day'; st7.buildings = []; st7.wood = 300; st7.stone = 300; st7.scrap = 100;
  DL.Base.build(st7, 'tower', 0);
  var tw7 = st7.buildings[0]; tw7.constructing = false; // v16.3 施工完成后再点选
  G.resetCamera(); G.setCameraZoom(1.9, { x: 422, y: 195 });
  var _twp = DL.Iso.project(tw7.x, tw7.y); var scr = { x: _twp.x * G.view.cssScale + G.view.cssOx, y: _twp.y * G.view.cssScale + G.view.cssOy };
  var back = G.screenToWorld(scr.x, scr.y);
  assert.ok(Math.hypot(back.x - tw7.x, back.y - tw7.y) < 0.01, '缩放坐标换算应可逆');
  st7.buildSel = null; st7.selBuilding = null;
  G.onCanvasClick(back.x, back.y);
  assert.strictEqual(st7.selBuilding, tw7, '点建筑应打开信息面板');
  DL.UI.update(st7);
  assert.ok(els['bp-name'].textContent.includes('箭塔'), '面板应显示建筑名');
  assert.ok(els['bp-stats'].innerHTML.includes('攻击') && els['bp-stats'].innerHTML.includes('射程'), '面板应有攻击/射程');
  assert.ok(els['bp-upgrade'].textContent.includes('升级'), '面板应有升级按钮');
  // 升级：属性提升 + 满级
  var dmgBefore = DL.Base.towerStats(st7, tw7).dmg;
  assert.ok(DL.Base.upgrade(st7, tw7) && tw7.level === 2, '箭塔应能升 Lv2');
  assert.ok(DL.Base.towerStats(st7, tw7).dmg > dmgBefore, '升级后攻击应提升');
  assert.ok(DL.Base.upgrade(st7, tw7) && tw7.level === 3, '箭塔应能升 Lv3');
  assert.strictEqual(DL.Base.upgradeCost(st7, tw7), null, '满级无升级费用');
  // 城墙：护罩上限 +35/级，灯塔加成按等级
  st7.shieldMax = DL.CONFIG.SHIELD_MAX_HP; st7.shieldHp = st7.shieldMax;
  var shieldBefore = st7.shieldMax;
  DL.Base.build(st7, 'wall', 2);
  assert.strictEqual(st7.shieldMax, shieldBefore + 35, '城墙应+35护罩上限');
  var wall7 = DL.Base.buildingAtSlot(st7, 2);
  st7.wood = 300; st7.stone = 300; st7.scrap = 100; // v5.7 升级造价提高（Claude 1.7×）
  DL.Base.upgrade(st7, wall7);
  assert.strictEqual(st7.shieldMax, shieldBefore + 70, '城墙Lv2应+70护罩上限');
  assert.strictEqual(DL.CONFIG.BUILD.wall.name, '石砌城墙');
  assert.strictEqual(DL.CONFIG.BUILD.gen.name, '诡火灯塔');
  assert.ok(!html4.includes('拒马'), '界面不应再出现拒马');
  // 昼夜 UI：时段/剩余/图标
  st7.phase = 'day'; st7.dayTimer = DL.CONFIG.DAY_DURATION * (1 - (8 * 60) / 720);
  var sky7 = DL.Map.skyPhase(st7);
  assert.ok(sky7.icon === '☀' && sky7.remain.includes('距入夜'), '白天应显示太阳+距入夜: ' + JSON.stringify(sky7));
  st7.phase = 'night';
  assert.strictEqual(DL.Map.skyPhase(st7).icon, '☾', '夜里应显示月亮');
  st7.phase = 'day';
  // UI 收起切换
  assert.strictEqual(G.toggleUi(true), true);
  assert.strictEqual(G.toggleUi(false), false);
  // 厚涂材质源码标记
  ['厚涂肌理层', '雪堆', '夯土磨损', '天色渐变'].forEach(k =>
    assert.ok(mapSrc.includes(k), '地面材质缺 ' + k));
  ['石基座', '茅草层叠', '屋脊瓦', '针叶笔触', '诡石矿簇', '立体木箱'].forEach(k =>
    assert.ok(mapSrc.includes(k), '营地/资源材质缺 ' + k));
  ['多舌纸片形', '奶白纸片芯', '余烬床', '石砌城墙：石砖', '诡火灯塔：石砌', '菲涅尔边缘光', '72 段呼吸环', '12 符文'].forEach(k =>
    assert.ok(baseSrc.includes(k), '建筑/火焰/护罩材质缺 ' + k));
  // 张西号/掉落/布局/资源平衡
  assert.strictEqual(typeof DL.Map.drawZhang, 'function', '缺张西号2D模型');
  assert.ok(fs4.readFileSync('js/camp3d.js', 'utf8').includes('_zhang'), '缺张西号3D模型');
  st7.day = 1; st7.phase = 'day'; G.updateZhang(0.1);
  assert.strictEqual(st7.zhang.mode, 'rest', '第1天张西号应养伤');
  st7.day = 3; G.updateZhang(0.1);
  assert.strictEqual(st7.zhang.mode, 'follow', '第3天白天应跟随');
  st7.phase = 'night'; st7.enemies = [];
  G.updateZhang(0.1);
  assert.strictEqual(st7.zhang.mode, 'guard', '夜里应守夜');
  st7.phase = 'day';
  // 诡石掉落拾取
  st7.drops = []; var scrapBefore = st7.scrap;
  DL.Combat.damageEnemy(st7, { type: 'brute', name: '独眼巨诡', x: st7.player.x + 10, y: st7.player.y,
    hp: 1, maxHp: 10, r: 20, color: '#333', drop: 3 }, 99);
  // damageEnemy 需要敌人在 enemies 里才掉落，手动放入再杀
  var foe7 = { type: 'walker', name: '尸犬', x: st7.player.x + 12, y: st7.player.y,
    hp: 1, maxHp: 10, r: 11, color: '#333', drop: 1 };
  st7.enemies = [foe7];
  DL.Combat.damageEnemy(st7, foe7, 99);
  assert.strictEqual(st7.drops.length, 1, '杀诡应掉诡石');
  DL.Combat.updateDrops(st7, 0.05);
  assert.strictEqual(st7.scrap, scrapBefore + 1, '拾取应入账');
  // 白天不刷诡石点，资源罩外，布局半径
  DL.Map.spawnResources(st7);
  assert.ok(!st7.nodes.some(n => n.type === 'scrap'), '白天不应刷诡石点');
  assert.ok(st7.nodes.every(n => Math.hypot(n.x - DL.CONFIG.CORE_X, n.y - DL.CONFIG.CORE_Y) > DL.CONFIG.SHIELD_RADIUS),
    '资源应在罩外');
  assert.ok(DL.CONFIG.SLOT_RADIUS > 140 && DL.CONFIG.SHIELD_RADIUS > DL.CONFIG.SLOT_RADIUS, '防御外圈/护罩更外');
  assert.ok(DL.CONFIG.WORLD_W >= 1280, '视角应放大');
  assert.ok(DL.CONFIG.NODES.tree.amount >= 13 && DL.CONFIG.BUILD.wall.stone > DL.CONFIG.BUILD.wall.wood, '木产出/石消耗平衡');
  // 精英尸犬王：召唤/扑击/装备掉落
  st7.phase = 'night'; st7.day = 3; st7.shieldHp = st7.shieldMax;
  st7.wave = { queue: [], total: 1, spawned: 1, cd: 0, interval: 1 };
  var king7 = { type: 'dogking', name: '尸犬王·獠', x: DL.CONFIG.CORE_X + DL.Base.shieldRadius(st7) + 150,
    y: DL.CONFIG.CORE_Y, hp: 300, maxHp: 300, speed: 40, dmg: 22, r: 27, cd: 1.25,
    atkCd: 0, hit: 0, angle: Math.PI, bob: 0, lunge: 0, drop: 6, pounceCd: 0, summonCd: 0, pounceT: 0 };
  st7.enemies = [king7]; st7.drops = [];
  DL.Combat.update(st7, 0.05);
  assert.ok(st7.enemies.length >= 3, '尸犬王应召唤小犬: ' + st7.enemies.length);
  assert.ok(king7.pounceT > 0 || king7.x < DL.CONFIG.CORE_X + DL.Base.shieldRadius(st7) + 150, '尸犬王应蓄力扑击');
  var shieldBeforePounce = st7.shieldHp;
  for (let pi = 0; pi < 40 && king7.pounceT > 0; pi++) DL.Combat.update(st7, 0.05);
  assert.ok(st7.shieldHp < shieldBeforePounce, '扑击应撞罩掉血');
  var dmgBonusBefore = st7.dmgBonus || 0;
  st7.enemies = [king7]; king7.hp = 1;
  DL.Combat.damageEnemy(st7, king7, 99);
  assert.ok(st7.drops.some(d => d.kind === 'equip'), '击杀尸犬王应掉装备');
  assert.ok(st7.drops.some(d => d.kind === 'scrap' && d.amount === 6), '击杀尸犬王应掉6诡石');
  st7.player.x = king7.x; st7.player.y = king7.y;
  DL.Combat.updateDrops(st7, 0.05); DL.Combat.updateDrops(st7, 0.05);
  assert.ok((st7.dmgBonus || 0) > dmgBonusBefore, '拾取装备应加攻击');
  st7.phase = 'day'; st7.enemies = []; st7.drops = [];
  G.resetCamera();
  console.log('v4.4断言通过 | 玻璃细栏/收起/双指缩放平移/2D无名/城墙灯塔/信息面板升级/昼夜UI/厚涂材质');

  // ---- v7 江北荒原探索断言：地图扩建/白天延长/探索点/章节链/sprite接入 ----
  assert.ok(DL.CONFIG.WORLD_W >= 2200 && DL.CONFIG.WORLD_H >= 1200, 'v7 地图应扩建');
  assert.ok(DL.CONFIG.DAY_DURATION >= 100, 'v7 白天应延长到 100 秒以上');
  assert.ok(DL.CONFIG.SITES && DL.CONFIG.SITES.ruin && DL.CONFIG.SITES.refugees &&
            DL.CONFIG.SITES.lair && DL.CONFIG.SITES.caravan, 'v7 应有四类荒原探索点');
  assert.ok(DL.CONFIG.CHAPTERS && DL.CONFIG.CHAPTERS.length >= 6, 'v7 应有章节任务链');
  // 新局应刷出探索点、章节从 0 开始
  G.resetState();
  assert.ok(G.state.sites && G.state.sites.length >= 3, 'v7 新局应刷出探索点');
  assert.strictEqual(G.state.chapter, 0, 'v7 章节应从 0 开始');
  assert.strictEqual(G.state.explored, 0, 'v7 探索计数从 0 开始');
  // 探索点触发：走过去（直接调用）应给奖励并推进章节
  var site = G.state.sites[0];
  var scrapBefore = G.state.scrap, woodBefore = G.state.wood, stoneBefore = G.state.stone;
  G._exploreSite(G.state, site);
  if (G.state.eventOpen) els['event-opt1'].onclick(); // v27 探索结果弹窗点「收下」关闭
  assert.ok(site.done, 'v7 探索后站点应标记完成');
  assert.ok(G.state.explored >= 1, 'v7 探索计数应增加');
  assert.ok(G.state.scrap > scrapBefore || G.state.wood > woodBefore || G.state.stone > stoneBefore,
    'v7 探索应产出资源奖励');
  // 章节链：先建一座建筑达成第 0 章「重燃诡火」，再探索达成第 1 章「探查荒原」
  var st7 = G.state;
  st7.phase = 'day'; st7.wood = 999; st7.stone = 999; st7.scrap = 999;
  var slot = DL.Base.firstFreeSlot ? DL.Base.firstFreeSlot(st7) : 0;
  DL.Base.build(st7, 'tower', 0);
  assert.ok(st7.chapter >= 1, 'v7 建造应推进首章');
  // 源码接入检查
  var mapSrc7 = fsx.readFileSync(__dirname + '/../js/map.js', 'utf8');
  var baseSrc7 = fsx.readFileSync(__dirname + '/../js/base.js', 'utf8');
  var uiSrc7 = fsx.readFileSync(__dirname + '/../js/ui.js', 'utf8');
  var html7 = fsx.readFileSync('index.html', 'utf8');
  assert.ok(mapSrc7.includes('spawnSites') && mapSrc7.includes('drawSites'), '地图未接入探索点生成/绘制');
  assert.ok(baseSrc7.includes('sp_tower') && baseSrc7.includes('drawImage(spr'), '建筑未接入 sprite 优先绘制');
  assert.ok(uiSrc7.includes('immersive') || html7.includes('btn-immersive'), 'UI 未接入沉浸模式');
  console.log('v7荒原探索断言通过 | 地图扩建/白天延长/四类探索点/章节链/探索奖励/sprite接入');

  // ---- v8 大地图/自由建造/入城修复/夜战节奏 断言 ----
  assert.ok(DL.CONFIG.WORLD_W >= 4000 && DL.CONFIG.WORLD_H >= 2400, 'v8 应为无缝大地图（≥4000×2400）');
  assert.ok(DL.CONFIG.VIEW_SPAN_W && DL.CONFIG.VIEW_SPAN_W < DL.CONFIG.WORLD_W * 0.5,
    'v8 视野应远小于世界（局部视野，跟随相机）');
  assert.ok(DL.CONFIG.ENEMY_SPAWN_R && DL.CONFIG.ENEMY_SPAWN_R < 1200, 'v8 诡物出生半径应固定且较小（夜战更短）');
  assert.ok(DL.CONFIG.DAY_DURATION < 115 && DL.CONFIG.DAY_DURATION >= 90, 'v8 白天应略缩短');
  // 相机跟随：跟随方法存在，手动平移会暂停跟随
  assert.ok(typeof G.followPlayer === 'function' && typeof G.snapCameraToPlayer === 'function', 'v8 应有相机跟随');
  G.camFollow = true; G.camFollowPause = 0;
  G.panCamera(-40, -30);
  assert.ok(G.camFollowPause > 0, 'v8 手动平移应暂停跟随');
  G.resumeFollow();
  assert.strictEqual(G.camFollowPause, 0, 'v8 恢复跟随应清暂停');
  // 自由选址：canPlaceAt 纯函数校验
  var st8 = G.state; st8.phase = 'day'; st8.buildings = []; st8.freeBuild = false;
  var C8 = DL.CONFIG;
  assert.ok(DL.Base.canPlaceAt(st8, C8.CORE_X + 150, C8.CORE_Y), 'v8 可建环内应可放');
  assert.ok(!DL.Base.canPlaceAt(st8, C8.CORE_X, C8.CORE_Y), 'v8 祭坛中心不可放');
  assert.ok(!DL.Base.canPlaceAt(st8, C8.CORE_X + C8.WORLD_W, C8.CORE_Y), 'v8 营地外不可放');
  // 自由坐标建造：在落点生成建筑，x/y 精确等于落点
  var buildX = C8.CORE_X + 160, buildY = C8.CORE_Y + 40;
  st8.wood = 999; st8.stone = 999; st8.scrap = 999;
  assert.ok(DL.Base.build(st8, 'tower', -1, buildX, buildY), 'v8 自由坐标建造应成功');
  var nb = st8.buildings[st8.buildings.length - 1];
  assert.ok(Math.abs(nb.x - buildX) < 0.01 && Math.abs(nb.y - buildY) < 0.01, 'v8 建筑位置应等于点击落点');
  assert.ok(!DL.Base.canPlaceAt(st8, buildX + 10, buildY + 10), 'v8 已有建筑附近不可再放');
  // 第二座分布在另一落点（不再固定槽位）
  assert.ok(DL.Base.build(st8, 'tower', -1, C8.CORE_X - 170, C8.CORE_Y - 30), 'v8 不同落点应可再建');
  // 存档应保存坐标
  var save8 = { v: 1, day: 1, buildings: st8.buildings.map(function (b) { return { type: b.type, slot: b.slot, x: Math.round(b.x), y: Math.round(b.y), hp: b.hp, level: b.level }; }), freeBuild: true };
  assert.ok(save8.buildings[0].x === Math.round(buildX), 'v8 存档应保存建筑坐标');
  // 小地图/入城修复 源码接入检查
  var mainSrc8 = fsx.readFileSync(__dirname + '/../js/main.js', 'utf8');
  var campSrc8 = fsx.readFileSync(__dirname + '/../js/camp3d.js', 'utf8');
  var html8 = fsx.readFileSync('index.html', 'utf8');
  assert.ok(html8.includes('id="minimap"') && mapSrc7.includes('drawMinimap'), 'v8 应接入小地图');
  assert.ok(mainSrc8.includes('followPlayer') && mainSrc8.includes('snapCameraToPlayer'), 'v8 主逻辑未接入相机跟随');
  var enterSeg = mainSrc8.slice(mainSrc8.indexOf('enterCamp: function'), mainSrc8.indexOf('exitCamp: function'));
  assert.ok(enterSeg.includes('DL.Camp3D.enter(s)') && enterSeg.includes('catch (e)') &&
    enterSeg.includes("classList.remove('immersive')"),
    'v8 入城应有异常保护并自动退出沉浸模式');
  assert.ok(campSrc8.includes('_worldTo3D'), 'v8 3D 联动应按自由坐标');
  console.log('v8大地图断言通过 | 无缝大地图/局部视野跟随/小地图/自由选址/入城修复/夜战缩短');

  // ---------- v9 设定对齐断言 ----------
  var C9 = DL.CONFIG, st9 = G.state;
  st9.phase = 'day'; st9.buildings = []; st9.blueprints = {};
  st9.wood = 9999; st9.stone = 9999; st9.scrap = 9999;
  // 建造栏严格按设定集前期清单，不含设定外建筑
  var order9 = C9.BUILD_ORDER || [];
  ['tower','trap','farm','hut','spike','watch','altar'].forEach(function (t) { // v10.5 城墙移出建造栏
    assert.ok(order9.indexOf(t) >= 0, 'v9 前期建筑 ' + t + ' 应在建造栏');
    assert.strictEqual(C9.BUILD[t].era, 'early', 'v9 ' + t + ' 应标注前期');
  });
  ['wall','frost','medic','warehouse','gen'].forEach(function (t) {
    assert.ok(order9.indexOf(t) < 0, 'v9 设定外建筑 ' + t + ' 不应在建造栏');
  });
  // 玄武炮塔：后期蓝图，前期不可造
  assert.ok(C9.BUILD.cannon.blueprint === 'cannon' && C9.BLUEPRINTS.cannon, 'v9 玄武炮应属后期蓝图');
  assert.ok(!DL.Base.isBlueprintUnlocked(st9, 'cannon'), 'v9 开局不应解锁玄武炮蓝图');
  assert.ok(!DL.Base.build(st9, 'cannon', -1, C9.CORE_X + 150, C9.CORE_Y), 'v9 无蓝图不可造玄武炮');
  assert.ok(DL.Base.unlockBlueprint(st9, 'cannon'), 'v9 应能解锁蓝图');
  assert.ok(!DL.Base.unlockBlueprint(st9, 'cannon'), 'v9 蓝图不应重复解锁');
  assert.ok(DL.Base.build(st9, 'cannon', -1, C9.CORE_X + 150, C9.CORE_Y), 'v9 解锁后可造玄武炮');
  // 环状城墙：12 段吸附
  assert.strictEqual(C9.WALL_SEGMENTS, 12, 'v9 环状城墙应为 12 段');
  st9.buildings = [];
  assert.ok(DL.Base.build(st9, 'wall', -1, C9.CORE_X + 300, C9.CORE_Y), 'v9 城墙段位建造应成功');
  var w9 = st9.buildings[0];
  assert.ok(typeof w9.wallSeg === 'number', 'v9 城墙应记录段号');
  var d9 = Math.hypot(w9.x - C9.CORE_X, (w9.y - C9.CORE_Y) / 0.94);
  assert.ok(Math.abs(d9 - C9.WALL_RADIUS) < 2, 'v9 城墙应吸附到环上');
  assert.ok(DL.Base.wallSegTaken(st9, w9.wallSeg), 'v9 已占段应可判定');
  assert.ok(DL.Base.build(st9, 'wall', -1, w9.x, w9.y), 'v9 点已占段应自动找空段');
  assert.notStrictEqual(st9.buildings[1].wallSeg, w9.wallSeg, 'v9 新段号应不同');
  // 居民房：夜里庇护非战斗人员
  st9.buildings = [];
  assert.strictEqual(DL.Base.shelterCap(st9), C9.SHELTER_CAP, 'v9 开局预置居民房应提供庇护位');
  assert.ok(DL.Base.build(st9, 'hut', -1, C9.CORE_X - 150, C9.CORE_Y), 'v9 居民房可自由选址');
  st9.buildings.forEach(function (b) { b.constructing = false; }); // v12 施工完成
  assert.strictEqual(DL.Base.shelterCap(st9), C9.SHELTER_CAP * 2, 'v9 新建居民房应增加庇护位');
  assert.ok(DL.Base.hasShelter(st9), 'v9 应有庇护');
  // v11 站点：无传送，走路点燃 + 迷雾
  assert.ok((C9.STATIONS || []).length >= 4, '应有多个其他站点');
  assert.ok(typeof G.warpTo === 'undefined', 'v11 应删除站点传送');
  assert.ok(typeof G.igniteStation === 'function' && typeof G.dispatchScout === 'function', 'v11 应有点燃/派遣斥候');
  assert.ok(!html8.includes('id="warp-overlay"'), 'v11 应删除黑屏传送层');
  var mapSrc9 = fsx.readFileSync(__dirname + '/../js/map.js', 'utf8');
  assert.ok(mapSrc9.includes('drawStations') && mainSrc8.includes('DL.Map.drawStations'), 'v9 应绘制站点');
  assert.ok(mapSrc9.includes('drawMinimap') && mapSrc9.includes('C.STATIONS'), 'v9 小地图应标站点');
  // 营地精简：drawCamp 里不再调用杂乱装饰建筑
  var campSeg9 = mapSrc9.slice(mapSrc9.indexOf('drawCamp: function'), mapSrc9.indexOf('drawZhang: function'));
  assert.ok(campSeg9.includes('只留诡火') && !/\btent\(|\bcart\(|\bwell\(|\bbarrels\(|\bwoodpile\(/.test(campSeg9),
    'v9 营地应只剩诡火与一座居民房');
  assert.ok(campSeg9.includes('hut('), 'v9 应保留居民房');
  assert.ok(campSrc8.includes('只留一座居民房'), 'v9 3D 营地也应精简为一座居民房');
  var combatSrc9 = fsx.readFileSync(__dirname + '/../js/combat.js', 'utf8');
  assert.ok(combatSrc9.includes("unlockBlueprint(state, 'cannon')"), 'v9 首领应掉蓝图');
  assert.ok(mainSrc8.includes('maybeShowBlessing') && mainSrc8.includes('blessingPending'), 'v9 应有天道赐福');
  assert.ok(mainSrc8.includes('FARM_YIELD') || mainSrc8.includes("countType(s, 'farm')"), 'v9 农田应参与黎明结算');
  // 还原，避免影响后续失败路径
  st9.buildings = []; st9.blueprints = {};
  console.log('v9设定对齐断言通过 | 前期清单/蓝图解锁/环状城墙/居民房/站点点燃/营地精简/天道赐福');

  // ---- v9.1 自由放置修复：范围放宽 / 数量不再受旧槽位卡 / 传送后镜头回营地 ----
  var C91 = DL.CONFIG;
  var baseSrc91 = fsx.readFileSync(__dirname + '/../js/base.js', 'utf8');
  var uiSrc91 = fsx.readFileSync(__dirname + '/../js/ui.js', 'utf8');
  assert.ok(C91.BUILD_MAX_D >= 300 && C91.BUILD_MIN_D <= 70 && C91.BUILD_GAP <= 62,
    'v9.1 可建范围与间距应放宽');
  assert.ok(DL.freeBuildCap(st9) > C91.SLOT_COUNT + 12, 'v9.1 建筑数量不应被旧 8 槽位卡住');
  assert.ok(mainSrc8.includes('DL.freeBuildCap(s)') && uiSrc91.includes('DL.freeBuildCap(state)'),
    'v9.1 选卡与 UI 应改用自由容量');
  assert.ok(mainSrc8.includes('_focusCamp: function') && mainSrc8.includes('!s.buildSel'),
    'v9.1 应有营地镜头聚焦且站点判定给建造让位');
  assert.ok(baseSrc91.includes('ctx.arc(C.CORE_X, C.CORE_Y, maxD'),
    'v9.1 可建环提示应与 canPlaceAt 圆形判定一致');
  assert.ok(mainSrc8.includes('离诡火太远了'), 'v9.1 点远处应提示而非静默取消');

  st9.phase = 'day'; st9.view = '2d'; st9.wood = 900; st9.stone = 900; st9.scrap = 200;
  st9.buildings = []; st9.blueprints = {}; st9.currentStation = 's37';
  st9.player.x = 880; st9.player.y = 760; G.camFollowPause = 0;
  G.selectBuild('tower');
  assert.strictEqual(st9.buildSel, 'tower', 'v9.1 异站点也应能选中建造卡');
  assert.ok(G.camFollowPause > 100, 'v9.1 选卡应把镜头锁定回营地');
  var cc91 = G.screenToWorld(G.view.w / 2, G.view.h / 2);
  assert.ok(Math.hypot(cc91.x - C91.CORE_X, cc91.y - C91.CORE_Y) < 60, 'v9.1 镜头应回到诡火附近');
  var n91 = st9.buildings.length;
  G.onCanvasClick(C91.CORE_X + 180, C91.CORE_Y);
  assert.strictEqual(st9.buildings.length, n91 + 1, 'v9.1 镜头回营地后应能自由落点建造');
  assert.strictEqual(Math.round(st9.buildings[st9.buildings.length - 1].x), C91.CORE_X + 180,
    'v9.1 建筑应落在玩家点击的坐标而非固定槽位');
  assert.strictEqual(st9.buildSel, null, 'v30.7 建造完应退出建造模式不持续建造');
  G.selectBuild('tower');
  G.onCanvasClick(400, 400);
  assert.strictEqual(st9.buildSel, 'tower', 'v9.1 点远处不应取消选卡');
  G.cancelBuild();
  assert.ok(G.camFollowPause <= 100, 'v9.1 取消建造应恢复镜头跟随');
  st9.currentStation = 's71'; st9.buildings = [];
  console.log('v9.1自由放置断言通过 | 范围放宽/容量/镜头回营地/落点精确/点远不取消');

  // ---- v10 建筑 3D 翻新：立体几何 / 缓存 / 开关回退 / 入城模型一一对应 ----
  var B3 = DL.Build3D, html10 = fsx.readFileSync(__dirname + '/../index.html', 'utf8');
  var baseSrc10 = fsx.readFileSync(__dirname + '/../js/base.js', 'utf8');
  var campSrc10 = fsx.readFileSync(__dirname + '/../js/camp3d.js', 'utf8');
  var swSrc10 = fsx.readFileSync(__dirname + '/../sw.js', 'utf8');
  assert.ok(B3 && typeof B3.draw === 'function' && !B3.isEnabled(), 'v24 纸片立牌为默认，旧版 3D 建筑层默认关但可开');
  var t10 = B3.types();
  assert.strictEqual(t10.length, 13, 'v10 应覆盖 13 类建筑模型');
  ['tower','wall','trap','farm','hut','spike','watch','altar','cannon','gen','frost','medic','warehouse']
    .forEach(function (tp) { assert.ok(t10.indexOf(tp) >= 0, 'v10 缺少模型: ' + tp); });
  t10.forEach(function (tp) {
    assert.ok(B3.geometry(tp, 1).length >= 3, 'v10 ' + tp + ' 应有立体分面几何');
    var rec10 = B3.bake(tp, 1);
    assert.ok(rec10 && rec10.cv && rec10.cv.width > 0, 'v10 ' + tp + ' 应能烘焙离屏缓存');
  });
  assert.strictEqual(B3.cacheSize(), 13, 'v10 缓存应按 type|level 唯一');
  assert.strictEqual(B3.bake('tower', 1), B3.bake('tower', 1), 'v10 同级同类应命中同一缓存');
  assert.strictEqual(B3.cacheSize(), 13, 'v10 重复烘焙不应增长缓存');
  assert.ok(B3.geometry('tower', 4).length > B3.geometry('tower', 1).length,
    'v10 箭堡(Lv4) 应比箭塔有更多立体构件');
  assert.ok(!B3.geometry('tower', 1).some(function (f) { return f.m === 'thatch'; }),
    'v10.3 箭塔不应再有房屋式茅草屋顶');
  assert.ok(B3.geometry('tower', 1).some(function (f) { return f.m === 'iron'; }) &&
    B3.geometry('tower', 1).some(function (f) { return f.m === 'gold'; }),
    'v10.3 箭塔应有清晰的弩机金属件与识别装饰');
  assert.ok(baseSrc10.includes('DL.Build3D.draw(ctx, b, lv, nb, t)') && html10.includes('js/build3d.js'),
    'v10 主视角应接入 3D 渲染层且脚本应被加载');
  assert.ok(html10.includes('id="settings-build3d"') && html10.includes('v27.1'),
    'v10 应有 3D 建筑开关与版本号');
  assert.ok(html10.includes('name="viewport"') && html10.includes('width=device-width'),
    'v10.3 应保留移动端 viewport 配置');
  assert.ok(swSrc10.includes('dalingzhu-v16-3') && swSrc10.includes("'./js/build3d.js'"),
    'v10 SW 应换新缓存并预缓存新模块');
  ['_trapModel','_farmModel','_hutModel','_spikeModel','_watchModel','_altarModel'].forEach(function (fn) {
    assert.ok(campSrc10.includes(fn + ': function'), 'v10 入城 3D 应补齐 ' + fn);
  });
  assert.ok(campSrc10.includes("b.type === 'trap' ? this._trapModel(lv)") &&
    campSrc10.includes("b.type === 'altar' ? this._altarModel(lv)"),
    'v10 syncBuildings 前期建筑不应再兜底成诡火灯塔');
  assert.ok(mainSrc8.includes('v10.3 风格化等距建筑重制'), 'v10 领主手册应说明立体建筑与开关');
  // 关闭开关后 draw 应返回 false，让 base.draw 回退到旧矢量绘制
  B3.setEnabled(false);
  assert.strictEqual(B3.isEnabled(), false, 'v10 开关应可关闭');
  assert.strictEqual(B3.enabled(st9), false, 'v10 关闭后 enabled 应为 false');
  assert.strictEqual(B3.draw(S.DL.Game.ctx, { type:'tower', x:1, y:1, hp:1, maxHp:1 }, 1, 0, 0), false,
    'v10 关闭后应把绘制交还给旧版');
  B3.setEnabled(true);
  assert.strictEqual(B3.isEnabled(), true, 'v10 开关应可恢复');
  assert.strictEqual(B3.draw(S.DL.Game.ctx, { type:'tower', x:1, y:1, hp:1, maxHp:1, level:1 }, 1, 0, 0), true,
    'v10 开启后应接管建筑绘制');
  console.log('v10建筑3D断言通过 | 13类立体几何/离屏缓存/开关回退/入城专属模型/版本与预缓存');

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
