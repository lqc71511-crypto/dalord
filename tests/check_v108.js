// v10.8 回归：资源/小地图去重叠 + 黑边根除（真截图自审）
const fs = require('fs'), assert = require('assert');
const css = fs.readFileSync('css/style.css', 'utf8');
const v108 = css.slice(css.indexOf('v10.8 真机截图修复'));
assert.ok(v108.length > 500, '应有 v10.8 CSS 段');
assert.ok(/body\.css-landscape #app \{[^}]*transform: translate\(-50%, -50%\) rotate\(90deg\);/.test(v108), '旋转容器不应再 scale 缩小');
assert.ok(!/rotate\(90deg\) scale/.test(v108), 'v10.8 段不应有 scale 相框');
assert.ok(v108.includes('body.css-landscape #app::after { content: none;'), '四边暗角应删除');
assert.ok(/\.hud-right \{[^}]*left: 50%;[^}]*translateX\(-50%\)/.test(v108), '资源应顶部居中');
assert.ok(/\.res-bar \{[^}]*background: none;/.test(v108), '资源条应无底板');
assert.ok(/#minimap-wrap \{[^}]*width: 110px; height: 66px; opacity: 0\.88;/.test(v108), '小地图应右上缩小半透明');
assert.ok(v108.includes('body.css-landscape #stage { position: absolute; inset: 0; }'), '旋转模式舞台应全屏');
console.log('v10.8断言通过 | 资源居中无底板/小地图缩小/黑边根除/舞台全屏');
