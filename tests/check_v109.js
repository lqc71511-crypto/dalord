// v10.9 回归：资源右上收紧 + 评审 must-fix
const fs = require('fs'), assert = require('assert');
const css = fs.readFileSync('css/style.css', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const v109 = css.slice(css.indexOf('v10.9 资源条右移收紧'));
assert.ok(v109.length > 500, '应有 v10.9 CSS 段');
assert.ok(/\.hud-right \{[^}]*right: calc\(12px/.test(v109), '资源应在右侧');
assert.ok(!/\.hud-right \{[^}]*left: 50%/.test(v109), '资源不应居中');
assert.ok(/\.res-bar \{ gap: 8px; \}/.test(v109), '资源间距应收紧');
assert.ok(html.includes('core-lab fire-lab') && html.includes('core-lab shield-lab'), '双条应带标签');
assert.ok(v109.includes('body:has(#base-panel:not(.hidden)) .hud-right'), '基地面板打开资源应钉顶可见');
assert.ok(v109.includes('.base-panel { position: fixed; }'), '基地面板应 fixed');
assert.ok(html.includes('v16.3') && sw.includes("VERSION = '16.3'") && sw.includes('dalingzhu-v16-3'), '版本号应统一 16.3');
assert.ok((html.match(/\?v=16\.3/g) || []).length >= 20, '脚本查询串应全 16.3');
console.log('v10.9断言通过 | 资源右上收紧/双条标签/面板资源可见/版本统一');
