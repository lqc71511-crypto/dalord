// v10.5 回归：无固定抉择弹窗 / 居民面板精进燃命 / 时段光照参数 / 3D返回 / 结算背景 / UI渐进披露
const assert = require('assert');
const fs = require('fs');
const { sandbox: S } = require('./harness');
const DL = S.DL;

// 1. 固定抉择弹窗已移除：任何一天 eventForDay 都不返回 choice；护罩破不触发事件
for (let d = 1; d <= 14; d++) {
  const ev = DL.Heroes.eventForDay({ day: d, heroes: [{ id: 'ash' }, { id: 'lin' }, { id: 'mo' }], lost: [] });
  assert.ok(!ev || ev.kind === 'recruit', 'day ' + d + ' 不应有 choice 弹窗');
}
assert.ok(!fs.readFileSync('js/main.js', 'utf8').includes('命运的抉择'), 'main 不应再有抉择弹窗');
assert.ok(!fs.readFileSync('js/combat.js', 'utf8').includes('maybeShowEvent'), '护罩破不应弹事件');

// 2. 居民面板路径：精进扣 15/15、燃命二次确认后生效
DL.Game.init(); DL.Game.startGame(true);
const st = DL.Game.state;
st.phase = 'day'; st.wood = 100; st.stone = 100;
st.heroes = [{ id: 'ash', strengthened: false }, { id: 'lin', strengthened: false }];
st.selBuilding = 'core'; st._residentOpen = true;
DL.UI._refreshPanel(st);
let html = S.document.getElementById('bp-core-actions').innerHTML;
assert.ok(html.includes('data-core="strengthen:ash"'), '居民面板应有精进按钮');
assert.ok(html.includes('data-core="sacrifice:ash"'), '居民面板应有燃命按钮');
assert.ok(DL.Heroes.strengthen(st, 'ash'));
assert.strictEqual(st.wood, 85); assert.strictEqual(st.stone, 85);
st._sacrificeConfirm = 'lin';
DL.UI._last.bpSig = ''; DL.UI._refreshPanel(st);
html = S.document.getElementById('bp-core-actions').innerHTML;
assert.ok(html.includes('data-core="sacrifice-yes:lin"'), '燃命应有二次确认');
const coreMax0 = st.coreMax;
assert.ok(DL.Heroes.sacrifice(st, 'lin'));
assert.strictEqual(st.coreMax, coreMax0 + 25);
assert.ok(st.lost.includes('lin'));

// 3. 时段光照：五时段参数互不相同，黄昏明显比中午暗/暖，插值平滑
const dawn = DL.Daylight.at(420), noon = DL.Daylight.at(720),
      aft = DL.Daylight.at(900), dusk = DL.Daylight.at(1020), night = DL.Daylight.at(1080, true);
assert.strictEqual(dawn.label, '清晨'); assert.strictEqual(noon.label, '中午');
assert.strictEqual(dusk.label, '黄昏'); assert.strictEqual(night.label, '入夜');
assert.ok(dusk.tintA > noon.tintA * 3, '黄昏色罩应明显强于中午');
assert.ok(dusk.dark > 0.2 && noon.dark === 0, '黄昏应压暗、中午不压');
assert.ok(dusk.sun[1] < noon.sun[1] - 80, '黄昏太阳应明显更橙红');
assert.ok(noon.sunI > dusk.sunI && dusk.sunI > night.sunI, '光强 中午>黄昏>入夜');
assert.ok(noon.elev > aft.elev && aft.elev > dusk.elev, '太阳高度 中午>下午>黄昏');
const mid = DL.Daylight.at(960); // 下午→黄昏之间
assert.ok(mid.tintA > aft.tintA && mid.tintA < dusk.tintA, '插值应平滑单调');
assert.ok(fs.readFileSync('js/camp3d.js', 'utf8').includes('applyDaylight'), '3D 应应用时段光照');
assert.ok(fs.readFileSync('js/map.js', 'utf8').includes('DL.Daylight.forState'), '2D 应应用时段光照');

// 4. 3D 返回：按钮存在且文案明确，camp-open 全局隐藏 2D 界面
const index = fs.readFileSync('index.html', 'utf8');
assert.ok(index.includes('id="btn-camp-exit"') && index.includes('返回营地'), '应有返回营地按钮');
const css = fs.readFileSync('css/style.css', 'utf8');
assert.ok(css.includes('body.camp-open #hud') && css.includes('#btn-camp-exit'), 'camp-open 应隐藏 HUD');
assert.ok(css.includes('.weather-chip { display: none !important; }'), '天气牌不应常显');

// 5. 结算背景：gameover 程序化 SVG
assert.ok(index.includes('id="modal-bg"'));
assert.ok(DL.UI._gameoverArt().includes('<svg'), '结算背景应生成 SVG');
assert.ok(fs.readFileSync('js/main.js', 'utf8').includes("bg: 'gameover'"));

console.log('v10.5断言通过 | 无固定弹窗/居民精进燃命/时段光照/3D返回/结算背景/渐进披露');
