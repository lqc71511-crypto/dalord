// v5.4 设置/音量持久化/SW 策略断言
const assert = require('assert'), fs = require('fs');
const { sandbox: S, els } = require('./harness.js');
const DL = S.DL, G = DL.Game;
G.init();
// 默认音量
assert.strictEqual(DL.Audio.BGM_VOL, 0.3);
assert.strictEqual(DL.Audio.SFX_VOL, 0.9);
// 滑杆改音量 -> 立即生效 + 持久化
DL.Audio.setVolumes(0.12, 0.55);
assert.strictEqual(DL.Audio.BGM_VOL, 0.12);
assert.strictEqual(DL.Audio.SFX_VOL, 0.55);
let saved = JSON.parse(S.localStorage.getItem('dl_settings_v1'));
assert.deepStrictEqual(saved, { bgm: 0.12, sfx: 0.55, muted: false });
// 模拟重开：改内存值后 loadSettings 恢复
DL.Audio.BGM_VOL = 0.99; DL.Audio.SFX_VOL = 0.01;
DL.Audio.loadSettings();
assert.strictEqual(DL.Audio.BGM_VOL, 0.12);
assert.strictEqual(DL.Audio.SFX_VOL, 0.55);
// clamp
DL.Audio.setVolumes(2, -1);
assert.strictEqual(DL.Audio.BGM_VOL, 1);
assert.strictEqual(DL.Audio.SFX_VOL, 0);
DL.Audio.setVolumes(0.3, 0.9);
// 静音持久化
assert.strictEqual(DL.Audio.toggleMute(), true);
assert.strictEqual(JSON.parse(S.localStorage.getItem('dl_settings_v1')).muted, true);
assert.strictEqual(DL.Audio.toggleMute(), false);
// 设置面板刷新：滑杆/百分比/存档信息
G.startGame(true);
DL.UI.showSettings();
assert.strictEqual(els['settings-overlay'].classList.contains('hidden'), false);
assert.strictEqual(+els['vol-bgm'].value, 30);
assert.strictEqual(+els['vol-sfx'].value, 90);
assert.strictEqual(els['vol-bgm-val'].textContent, '30%');
assert.ok(els['settings-save-info'].textContent.includes('第 1 夜'));
assert.ok(els['settings-continue'].textContent.includes('继续游戏'));
DL.UI.hideSettings();
assert.strictEqual(els['settings-overlay'].classList.contains('hidden'), true);
// SW 策略静态断言：network-first + 版本 + 激活导航
const sw = fs.readFileSync('sw.js', 'utf8');
assert.ok(/dalingzhu-v\d+-\d+/.test(sw), 'SW 缓存版本存在');
assert.ok(sw.includes("cache: 'no-store'"), '代码 network-first');
assert.ok(sw.includes("cache: 'reload'"), '预缓存绕 HTTP 缓存');
assert.ok(!sw.includes('client.navigate'), 'v13激活不打断游戏');
const html = fs.readFileSync('index.html', 'utf8');
assert.ok(html.includes('settings-overlay') && html.includes('vol-bgm') && /\?v=\d+\.\d+/.test(html));
console.log('✓ v5.4 设置/音量持久化/SW 更新策略断言通过');
