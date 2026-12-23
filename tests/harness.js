// 极简 DOM/Canvas 桩：在 Node 里跑完整游戏逻辑，验证重写后的模块能跑通
const fs = require('fs'), vm = require('vm');
const noop = () => {};
function mkCtx() {
  const grad = { addColorStop: noop };
  return new Proxy({}, {
    get(t, k) {
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (k === 'measureText') return () => ({ width: 10 });
      if (['fillRect','rect','beginPath','arc','ellipse','fill','moveTo','lineTo','closePath','stroke','strokeRect','setLineDash','clearRect','save','restore','translate','rotate','scale','clip','roundRect','quadraticCurveTo','bezierCurveTo','drawImage','fillText','strokeText','setTransform','transform'].includes(k)) return noop;
      return t[k];
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}
const els = {};
function mkEl(id) {
  const cls = new Set();
  const el = {
    id, style: {}, textContent: '', innerHTML: '', value: '', src: '', width: 960, height: 540,
    offsetWidth: 100, onclick: null, parentNode: null,
    classList: {
      add: (...a) => a.forEach(x => cls.add(x)), remove: (...a) => a.forEach(x => cls.delete(x)),
      toggle: (x, f) => { if (f === undefined) { cls.has(x) ? cls.delete(x) : cls.add(x); } else if (f) cls.add(x); else cls.delete(x); },
      contains: x => cls.has(x)
    },
    addEventListener: noop, removeEventListener: noop, getAttribute: () => null,
    getContext: () => mkCtx(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 })
  };
  el.parentNode = { classList: { add: noop, remove: noop } };
  return el;
}
const rafQ = [];
const sandbox = {
  console, Math, Date, JSON, Object, Array, String, Number, Boolean, Error, parseInt, parseFloat, isNaN,
  setTimeout, clearTimeout, setInterval, clearInterval,
  performance: { now: () => sandbox.__now || 0 },
  requestAnimationFrame: fn => { rafQ.push(fn); return rafQ.length; },
  addEventListener: noop, location: { search: '' },
  localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = '' + v; } },
  Image: function () { this.naturalWidth = 1; const s = {}; Object.defineProperty(this, 'src', { set(v) { s.v = v; if (this.onload) this.onload(); }, get() { return s.v; } }); },
  __now: 0
};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
sandbox.document = {
  getElementById: id => els[id] || (els[id] = mkEl(id)),
  querySelectorAll: () => [],
  addEventListener: noop, readyState: 'loading', body: mkEl('body'),
  createElement: () => mkEl('canvas')
};
vm.createContext(sandbox);
['config', 'paper', 'assets', 'audio', 'fuel', 'upgrade', 'characters', 'map', 'build3d', 'base', 'combat', 'ui', 'camp3d', 'main'].forEach(n =>
  vm.runInContext(fs.readFileSync('js/' + n + '.js', 'utf8'), sandbox, { filename: n + '.js' }));

module.exports = { sandbox, els, rafQ };
