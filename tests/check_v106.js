// v10.6 回归：精简骨架 HUD / 建造列表 / 基地面板 / 图鉴六页签 / 资源图标无文字 /
// 诡火无黑框名称牌 / 小地图平滑 / 版本号
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync('index.html', 'utf8');
const css = fs.readFileSync('css/style.css', 'utf8');
const ui = fs.readFileSync('js/ui.js', 'utf8');
const main = fs.readFileSync('js/main.js', 'utf8');
const map = fs.readFileSync('js/map.js', 'utf8');
const base = fs.readFileSync('js/base.js', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

// 1. 左上时钟簇：天数：N + 天气小图标，时钟无文字说明
assert.ok(html.includes('天数：<b id="hud-day">'), '应显示天数：N');
assert.ok(html.includes('class="weather-mini"'), '天气应缩小在时钟下方');
assert.ok(!html.includes('hud-clock-side') && !html.includes('chapter-name'), '时钟文字/章节墙应移除');
assert.ok(!html.includes('id="hud-remain"') && !html.includes('id="hud-bar"'), '阶段文字条应移除');

// 2. 资源图标化无文字
assert.ok(html.includes('🪵') && html.includes('🪨'), '木材/石料应图标化');
assert.ok(html.includes('res-crystal'), '诡石应有自绘红晶图标');
assert.ok(!/>木材<b/.test(html) && !/>石料<b/.test(html) && !/>诡石<b/.test(html), '资源条不应有文字标签');
assert.ok(!html.includes('core-head'), '诡火/护罩数字牌应移除（点诡火看）');

// 3. 底部三钮 + 建筑列表 + 基地面板
assert.ok(html.includes('id="btn-build-open"') && html.includes('id="build-list"'), '应有建造钮打开建筑列表');
assert.ok(html.includes('id="btn-base"') && html.includes('id="base-panel"'), '右下应有基地小图+基地面板');
assert.ok(html.includes('进入站点') && !html.includes('入城走走'), '入城走走应改名进入站点');
const basePanel = html.slice(html.indexOf('id="base-panel"'), html.indexOf('id="btn-base"'));
['btn-camp', 'btn-base-residents', 'btn-base-repair', 'btn-save', 'btn-settings', 'btn-mute']
  .forEach(id => assert.ok(basePanel.includes('id="' + id + '"'), '基地面板应含 ' + id));
assert.ok(main.includes("togglePanel('build-list'") && main.includes("togglePanel('base-panel'"),
  '建造/基地面板应点开才出现');
assert.ok(ui.includes("getElementById('build-list')"), '选建筑后应收起列表');

// 4. 图鉴书 + 六页签
assert.ok(html.includes('id="btn-codex"') && html.includes('id="codex-tabs"'), '图鉴应为书图标+页签');
['教学', '怪物', '种子', '蓝图', '武器', '科技'].forEach(t =>
  assert.ok(ui.includes("'" + t + "'"), '图鉴应有页签 ' + t));
assert.ok(ui.includes('尚未实装'), '未实装系统应诚实标注');

// 5. 诡火本体：本站无石碑黑框，祭坛素材放大，信息点诡火浮现
assert.ok(map.includes('if (st.home) continue;'), '本站不应画石碑/名称牌');
assert.ok(base.includes('var aw = 152'), '祭坛素材应放大为中心件');
assert.ok(ui.includes("'71号站 · '"), '站点信息应在诡火面板浮现');

// 6. 小地图右上固定 + 平滑
assert.ok(css.includes('#minimap-wrap {') && css.includes('top: calc(74px'), '小地图应固定右上');
assert.ok(map.includes('_mmView'), '小地图视野框应平滑插值');
assert.ok(main.includes('_camTween'), '小地图点击应平滑滑镜');
assert.ok(!html.includes('minimap-label'), '小地图文字标签应移除');

// 7. 布局骨架 + 版本
assert.ok(css.includes('v10.6 精简美学'), '应有 v10.6 CSS 段');
assert.ok(css.includes('#build-bar { display: grid'), '建筑列表应网格完整显示');
assert.ok(html.includes('v10.6') && sw.includes("VERSION = '10.6'") && sw.includes('dalingzhu-v10-6'),
  '版本号应统一 10.6');
assert.ok(!html.includes('?v=10.5'), '资源查询串不应残留 10.5');

// 8. 运行时：图鉴页签切换 + HUD 精简刷新不崩
const { sandbox, els } = require('./harness.js');
const DL = sandbox.DL;
DL.Game.state = null;
sandbox.document.readyState = 'complete';
// harness els 自动创建；直接测 UI 逻辑
DL.UI.els = DL.UI.els || {};
['codexOverlay', 'codexGrid', 'codexDetail', 'codexProgress'].forEach(k => {
  DL.UI.els[k] = els['x-' + k] || (els['x-' + k] = {
    style: {}, textContent: '', innerHTML: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    querySelectorAll: () => []
  });
});
assert.strictEqual(DL.UI.CODEX_TABS.length, 6, '图鉴应六页签');
DL.UI._codexTab = 'seed';
assert.ok(DL.UI._codexPageHtml({}).includes('农田'), '种子页应有内容');
DL.UI._codexTab = 'tech';
assert.ok(DL.UI._codexPageHtml({ campTier: 1 }).includes('营地等级'), '科技页应有内容');

console.log('v10.6断言通过 | 精简骨架/建造列表/基地面板/图鉴六页签/图标资源/诡火无黑框/小地图平滑');

// 9. 三视口布局几何：骨架元素互不重叠（坐标镜像 v10.6 CSS 常量）
function boxes(W, H, portrait) {
  const mw = portrait ? 118 : 148, mh = portrait ? 72 : 88;
  return {
    clock: [12, 8, 60, 108],
    resbar: [W - 208, 8, W - 12, 58],
    minimap: [W - 12 - mw, 74, W - 12, 74 + mh],
    book: [W - 12 - mw - 50, 74, W - 12 - mw - 8, 116],
    buildBtn: [14, H - 58, 128, H - 14],
    nightBtn: [W / 2 - 29, H - 58, W / 2 + 89, H - 14],
    baseBtn: [W - 80, H - 80, W - 14, H - 14]
  };
}
[[844, 390, false], [932, 430, false], [390, 844, true]].forEach(([W, H, p]) => {
  const b = boxes(W, H, p), keys = Object.keys(b);
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const a = b[keys[i]], c = b[keys[j]];
    const overlap = a[0] < c[2] && c[0] < a[2] && a[1] < c[3] && c[1] < a[3];
    assert.ok(!overlap, W + 'x' + H + ' ' + keys[i] + ' 与 ' + keys[j] + ' 重叠');
  }
});
console.log('v10.6布局几何通过 | 844x390/932x430/390x844 骨架无重叠');
