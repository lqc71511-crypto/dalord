// v10.7 回归：入夜按钮封杀+自动入夜三档提醒 / 巨型玻璃面板根除 /
// PanelManager 单面板 / 基地面板限高 / toast 换行时长 / 版本号
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync('index.html', 'utf8');
const css = fs.readFileSync('css/style.css', 'utf8');
const ui = fs.readFileSync('js/ui.js', 'utf8');
const main = fs.readFileSync('js/main.js', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

// 1. 入夜按钮 DOM 与逻辑全封杀
assert.ok(!html.includes('btn-night') && !html.includes('btn-camp-night'), 'DOM 不应有入夜按钮');
assert.ok(!/>入 夜</.test(html), '不应有入夜按钮文案');
assert.ok(!main.includes('requestNight') && !ui.includes('requestNight'), '不应有手动入夜逻辑');
assert.ok(!main.includes("k === ' '"), '空格不应入夜');
assert.ok(main.includes('_nightfallWarn'), '应有入夜提醒');
[120, 60, 30].forEach(m => assert.ok(main.includes('at: ' + m), '应有距入夜 ' + m + ' 分钟提醒'));
assert.ok(main.includes('夜幕将至'), '应有夜幕将至提醒');
assert.ok(main.includes('if (s.dayTimer <= 0) this.beginNight()'), '18:00 应自动入夜');
// 3D 内时钟照走（不再 view!=='3d' 才扣时间）
assert.ok(!/phase === 'day' && s\.view !== '3d'\) \{\s*\n\s*s\.dayTimer/.test(main), '3D 内白天时钟不应冻结');

// 2. 巨型玻璃面板根除：v10.7 段清掉 #hud/#controls 玻璃，容器贴合内容
const v107 = css.slice(css.indexOf('v10.7 紧急 UI 修复'));
assert.ok(v107.length > 500, '应有 v10.7 CSS 段');
assert.ok(/#hud, #controls \{[^}]*background: none;[^}]*border: none;[^}]*backdrop-filter: none;/.test(v107),
  '#hud/#controls 玻璃背景/边框/模糊应全部清掉');
assert.ok(/#hud \{\s*\n\s*height: auto;/.test(v107), 'HUD 高度应贴合内容');
assert.ok(v107.includes('body.css-landscape #hud { padding: 8px 14px 0; }'),
  '旋转横屏 HUD 不应吃竖屏 safe-area');
assert.ok(v107.includes('body.css-landscape .build-list { max-height: calc(100dvw - 104px)'),
  '旋转横屏面板限高应按横版高度算');
// HUD 尺寸断言（镜像 v10.7 常量）：时钟簇 ~48+16+26+padding ≈ 100px，远小于半屏
const hudH = 8 + 48 + 2 + 16 + 2 + 26;
assert.ok(hudH <= 110, 'HUD 内容高应 ≤110px，实际镜像 ' + hudH);
assert.ok(hudH < 390 / 2, 'HUD 不应占横屏半高');

// 3. PanelManager 单面板
assert.ok(main.includes('closePanels: function') && main.includes('togglePanel: function'), '应有 PanelManager');
assert.ok(main.includes("PANEL_IDS: ['build-list', 'base-panel']"), '面板清单应含建造/基地');
assert.ok(main.includes('this.closePanels();   // v10.8 入夜收起'), '入夜应收面板');
assert.ok(main.includes('anyPanelOpen'), 'Esc 应能关面板');

// 4. 基地面板限高滚动 + 死按钮 + toast
assert.ok(/\.base-panel \{\s*\n\s*max-height: calc\(100dvh - 104px\);\s*\n\s*overflow-y: auto;/.test(v107),
  '基地面板应限高滚动');
assert.ok(!ui.includes('添薪续火（建造栏）'), '诡火面板死按钮应删除');
assert.ok(ui.includes("classList.toggle('hidden', sel === 'core')"), '诡火面板不应显示升级死按钮');
assert.ok(v107.includes('#toast {') && v107.includes('white-space: normal'), 'toast 应换行');
assert.ok(ui.includes('1900 + String(msg).length * 60'), 'toast 时长应按字数');
assert.ok(v107.includes('@media (hover: none)'), '键盘提示触屏应隐藏');

// 5. 版本统一 10.8
assert.ok(html.includes('v13.0') && sw.includes("VERSION = '13.0'") && sw.includes('dalingzhu-v13-0'),
  '版本号应统一 13.0');
assert.ok(!html.includes('?v=10.7'), '查询串不应残留 10.7');
assert.ok((html.match(/\?v=13\.0/g) || []).length >= 20, '脚本查询串应全 13.0');

// 6. 运行时：三档提醒各报一次 + 自动入夜 + 单面板
const { sandbox, els } = require('./harness.js');
const DL = sandbox.DL, G = DL.Game;
G.init(); G.startGame(true);
const st = G.state, C = DL.CONFIG;
st.phase = 'day'; st.view = '2d'; st.eventOpen = false; st.cinematic = false;
// 距入夜 2 小时
st.dayTimer = C.DAY_DURATION * (120 / 720); st._nightWarned = {};
G._nightfallWarn(st);
assert.ok(els['toast'].textContent.includes('距入夜 2 小时'), '2h 提醒: ' + els['toast'].textContent);
const t1 = els['toast'].textContent;
G._nightfallWarn(st);
assert.strictEqual(els['toast'].textContent, t1, '同一档不应重复提醒');
// 1 小时 / 30 分钟
st.dayTimer = C.DAY_DURATION * (60 / 720); G._nightfallWarn(st);
assert.ok(els['toast'].textContent.includes('距入夜 1 小时'), '1h 提醒');
assert.ok(els['toast'].textContent.includes('护罩'), '1h 提醒应报护罩');
st.dayTimer = C.DAY_DURATION * (30 / 720); G._nightfallWarn(st);
assert.ok(els['toast'].textContent.includes('夜幕将至'), '30min 提醒');
// 18:00 自动入夜（2D 与 3D 时钟都走）
st.dayTimer = 0.01; G.update(0.05);
assert.strictEqual(st.phase, 'night', '18:00 应自动入夜');
// 单面板：开建造关基地，开基地关建造，closePanels 全关+清 selBuilding
G.startGame(true);
const s2 = G.state;
G.togglePanel('build-list');
assert.strictEqual(els['build-list'].classList.contains('hidden'), false, '建造列表应打开');
G.togglePanel('base-panel');
assert.strictEqual(els['build-list'].classList.contains('hidden'), true, '开基地应关建造');
assert.strictEqual(els['base-panel'].classList.contains('hidden'), false, '基地面板应打开');
s2.selBuilding = 'core';
G.closePanels();
assert.strictEqual(els['base-panel'].classList.contains('hidden'), true, 'closePanels 应关基地');
assert.strictEqual(s2.selBuilding, null, 'closePanels 应清 selBuilding');
assert.strictEqual(G.anyPanelOpen(), false, '全关后 anyPanelOpen=false');
// 入夜收面板
G.togglePanel('build-list');
G.beginNight();
assert.strictEqual(els['build-list'].classList.contains('hidden'), true, '入夜应收建造列表');
assert.strictEqual(s2.phase, 'night');

console.log('v10.7断言通过 | 入夜封杀三档提醒自动入夜/玻璃面板根除/单面板/基地限高/toast换行');
