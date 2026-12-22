// v5.5 修复断言：BGM 音量走 WebAudio GainNode（iOS 滑块生效）+ 3D 拖拽灵敏度/摇杆
const assert = require('assert'), fs = require('fs');
const { sandbox: S } = require('./harness.js');
const DL = S.DL, A = DL.Audio;

// ---- 注入真实 BGM 数据 + WebAudio mock ----
global.window = {}; global.DL = global.window.DL = {};
require('../js/bgm.js'); S.DL.BGM_DATA = global.DL.BGM_DATA;

function GainMock() { this.gain = { value: 1 }; this.connect = () => {}; }
let audioEls = [];
function AudioMock(src) {
  this.src = src; this._v = 1; this.paused = true;
  Object.defineProperty(this, 'volume', { get() { return this._v; }, set(v) { this._v = v; } });
  this.play = () => { this.paused = false; return Promise.resolve(); };
  this.pause = () => { this.paused = true; };
  audioEls.push(this);
}
S.Audio = AudioMock;
S.AudioContext = function () {
  this.currentTime = 0; this.state = 'running';
  this.createGain = () => new GainMock();
  this.createMediaElementSource = () => ({ connect: () => {} });
  this.createDynamicsCompressor = () => ({
    threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect: () => {}
  });
  this.destination = {}; this.resume = () => {};
};

A.init();
assert.ok(A.musicBus, 'musicBus 已创建');
A.setMusicMode('day');
const el = A._bgmEls['day'];
assert.ok(el && el._gain, 'audio 元素已接入 WebAudio GainNode');
assert.strictEqual(el.volume, 1, 'GainNode 路径 el.volume 拉满');

// 关键修复：拖滑块立即改 GainNode 音量（iOS 上 el.volume 不可靠）
A.setVolumes(0.1, 0.5);
assert.strictEqual(A.musicBus.gain.value, 0.1, '音乐滑块 10% → musicBus.gain=0.1');
assert.strictEqual(el._gain.gain.value, 1, '交叉淡化 gain 拉满（音量交给总线）');
A.setVolumes(0.75, 0.5);
assert.ok(Math.abs(A.musicBus.gain.value - 0.75) < 1e-9, '音乐滑块 75% → 0.75');

// 静音 / 取消静音统一走 GainNode
A.toggleMute();
assert.strictEqual(A.musicBus.gain.value, 0, '静音 → musicBus.gain=0');
A.toggleMute();
assert.strictEqual(A.musicBus.gain.value, 0.75, '取消静音 → 恢复 0.75');

// 战斗 ducking 也作用于总线
A.duck(600);
assert.ok(A.musicBus.gain.value < 0.75, 'ducking 压低 BGM');
clearTimeout(A._duckTimer); A._duckUntil = 0;

// ---- 3D 输入灵敏度静态断言 ----
const camp = fs.readFileSync('js/camp3d.js', 'utf8');
assert.ok(camp.includes("window.PointerEvent"), '3D 用 Pointer Events 为主');
assert.ok(/self\.yaw -= dx \* 0\.0085/.test(camp), '转视角 yaw 灵敏度已提高');
assert.ok(/self\.pitch -= dy \* 0\.0062/.test(camp), '转视角 pitch 灵敏度已提高');
assert.ok(camp.includes('setPointerCapture'), '摇杆用 Pointer Capture 防丢事件');

// ---- 缓存版本随升级更新 ----
const sw = fs.readFileSync('sw.js', 'utf8');
assert.ok(/dalingzhu-v\d+-\d+/.test(sw), 'SW 缓存版本存在');

console.log('✓ v5.5 修复断言通过：BGM 音量走 GainNode（iOS 滑块生效）+ 3D 拖拽灵敏度/指针捕获');
