const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('index.html','utf8'),css=fs.readFileSync('css/style.css','utf8');
assert.ok(!html.includes('weather-mini')&&!html.includes('weather-chip'),'天气DOM应去掉');
assert.ok(css.includes('.res-ico,.res-svg,.res-crystal{width:12px!important'),'资源图标缩小');
assert.ok(/\.res-bar\{background:none!important;border:none!important/.test(css),'资源无外框');
console.log('check_v193 ok');
