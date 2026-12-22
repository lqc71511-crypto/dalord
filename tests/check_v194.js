const fs=require('fs'),assert=require('assert');
const css=fs.readFileSync('css/style.css','utf8'),sw=fs.readFileSync('sw.js','utf8');
assert.ok(css.includes('gap:4px!important;border-radius:0'),'间距4');
assert.ok(css.includes('.res-chip{width:38px!important;flex:0 0 38px!important}'),'槽宽38');
assert.ok(css.includes('width:12px!important;height:12px!important'),'图标12');
assert.ok(/\.res-bar\{background:none!important;border:none!important/.test(css),'无框');
assert.ok(sw.includes("VERSION = '19.4'"),'version');
console.log('check_v194 ok');
