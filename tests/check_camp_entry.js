// 回归测试：入城走走打不开（v10.3.1）
// 根因：_normalTex 把 CanvasTexture 传给期望 canvas 的 _normalFromCanvas，
// _texMat 必抛 TypeError，3D 场景构建第一步失败，切画质无效。
// 本测试无头驱动真实构建路径：_texMat → 全部建筑模型 → syncBuildings 签名重试。
'use strict';
const assert = require('assert');

global.window = global;
global.THREE = require('../js/vendor/three.min.js');

function mkCtx() {
  return new Proxy({}, {
    get(t, p) {
      if (p === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (p === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (p in t) return t[p];
      return () => {};
    },
    set(t, p, v) { t[p] = v; return true; }
  });
}
function mkCanvas() {
  return { width: 0, height: 0, style: {}, clientWidth: 960, clientHeight: 540,
    getContext: () => mkCtx(), addEventListener() {} };
}
global.document = {
  createElement: () => mkCanvas(),
  getElementById: () => mkCanvas(),
  body: { classList: { add() {}, remove() {} } }
};
global.DL = {
  Quality: { get: () => ({ aniso: 4, bloom: true, shadow: 2048, exposure: 1, subdiv: 2 }), dpr: () => 1 },
  CONFIG: { CORE_X: 2400, CORE_Y: 1400, SLOT_RADIUS: 208 },
  slotCount: () => 12
};
require('../js/camp3d.js');
const C = global.DL.Camp3D;

// 1) _texMat 不再抛错（原 bug 的直接触发点）
const m = C._texMat('wood', 0xb98550, 1.8, 1, 0.94);
assert.ok(m && m.isMeshStandardMaterial, '_texMat 应返回材质');
assert.ok(m.normalMap, '_texMat 应带法线贴图');

// 2) 全部建筑模型可构建（入城 syncBuildings 的真实模型路径）
const builders = ['_arrowTower', '_cannonTower', '_frostTower', '_medicShed', '_warehouse',
  '_cityWall', '_trapModel', '_farmModel', '_hutModel', '_spikeModel', '_watchModel',
  '_altarModel', '_fireEye'];
for (const name of builders) {
  for (const lv of [1, 4]) {
    const g = C[name](lv);
    assert.ok(g && g.children.length > 0, name + ' Lv' + lv + ' 应构建出模型');
  }
}

// 3) syncBuildings 失败不锁死：签名只在成功后写入，修好后重试能真正重建
C.built = true;
C.scene = new THREE.Scene();
C._buildGroup = new THREE.Group();
C.scene.add(C._buildGroup);
C._sig = '';
C._syncDome = () => {};
const state = { buildings: [{ type: 'tower', x: 2600, y: 1400, level: 2 }] };
const realTower = C._arrowTower;
C._arrowTower = () => { throw new Error('模拟构建失败'); };
assert.throws(() => C.syncBuildings(state), /模拟构建失败/);
assert.strictEqual(C._sig, '', '构建失败后签名不应写入（否则重试被误判已同步）');
C._arrowTower = realTower;
C.syncBuildings(state);
assert.ok(C._sig.length > 0, '重试成功后签名应写入');
assert.ok(C._buildGroup.children.length > 0, '重试后建筑模型应出现在场景里');

// 4) available() 结果缓存：重复调用不重复创建 WebGL 上下文
let probeCount = 0;
const realCreate = global.document.createElement;
global.document.createElement = () => { probeCount++; return mkCanvas(); };
delete C._availCache;
global.WebGLRenderingContext = function () {};
const a1 = C.available(), a2 = C.available();
assert.strictEqual(a1, a2);
assert.ok(probeCount <= 1, 'available 应缓存探测结果，实际探测 ' + probeCount + ' 次');
global.document.createElement = realCreate;

console.log('camp entry regression checks passed: _texMat,', builders.length, 'building models x2 levels, sync retry, available cache');
