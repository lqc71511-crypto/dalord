// v27.1 林夜AI精灵
const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
assert.ok(sw.includes("VERSION = '27.1'"),'sw 27.1');
assert.ok(html.includes('js/hero-sprite.js?v=27.1'),'精灵脚本');
assert.ok(sw.includes("'./js/hero-sprite.js'"),'精灵预缓存');
const spr=fs.readFileSync('js/hero-sprite.js','utf8');
assert.ok(spr.includes('DL.HeroSprite')&&spr.includes('data:image/webp'),'精灵数据');
const ch=fs.readFileSync('js/characters.js','utf8');
assert.ok(ch.includes('DL._heroReady')&&ch.includes('drawImage(DL._heroImg'),'drawPlayer精灵分支');
assert.ok(ch.includes('ctx.scale(flip * 1.8, 1.8)'),'代码绘fallback保留');
console.log('check_v262 ok | 林夜AI精灵/版本27.1');
