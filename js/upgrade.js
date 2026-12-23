// upgrade.js —— 建筑升级：等级 / 造价 / 属性缩放 / 面板接管
window.DL = window.DL || {};

DL.Upgrade = {
  MAX_LEVEL: 3,
  COST_MUL: [0, 0, 1.7, 3.0],

  _mul: {
    tower:     { dmg: 1.45, range: 1.06, hp: 1.40 },
    cannon:    { dmg: 1.50, range: 1.05, hp: 1.40, splash: 1.10 },
    tiandao:   { dmg: 1.55, range: 1.05, hp: 1.45, splash: 1.12 },
    xiulian:   { hp: 1.35 }, forge: { hp: 1.35 },
    frost:     { dmg: 1.35, hp: 1.35, slow: 1.12 },
    wall:      { hp: 1.55 }, // shieldBonus 线性 +35/级，见 stat() 修正
    medic:     { hp: 1.30 },
    warehouse: { hp: 1.30 },
    gen:       { hp: 1.30 }
  },

  _cache: {},
  _installed: false,

  levelOf: function (b) {
    return Math.max(1, Math.min(this.MAX_LEVEL, (b && b.level) || 1));
  },

  // Lv.1 直接返回 CONFIG 原对象（零开销）；Lv.2+ 按 type@level 缓存
  stat: function (b) {
    var def = DL.CONFIG.BUILD[b.type];
    if (!def) return {};
    var lv = this.levelOf(b);
    if (lv <= 1) return def;
    var key = b.type + '@' + lv;
    if (this._cache[key]) return this._cache[key];
    var out = {}, k;
    for (k in def) out[k] = def[k];
    var m = this._mul[b.type] || {}, p = lv - 1;
    for (k in m) if (typeof out[k] === 'number') out[k] = out[k] * Math.pow(m[k], p);
    if (out.dmg)    out.dmg    = Math.round(out.dmg);
    if (out.hp)     out.hp     = Math.round(out.hp);
    if (out.range)  out.range  = Math.round(out.range);
    if (out.splash) out.splash = Math.round(out.splash);
    if (out.slow)   out.slow   = Math.min(0.72, Math.round(out.slow * 100) / 100);
    // 修正：城墙护罩保持原线性 +35/级（35/70/105），不按 1.15^n 缩水
    if (def.shieldBonus) out.shieldBonus = def.shieldBonus * lv;
    this._cache[key] = out;
    return out;
  },

  cost: function (b) {
    var lv = this.levelOf(b);
    if (lv >= this.MAX_LEVEL) return null;
    var def = DL.CONFIG.BUILD[b.type];
    if (!def) return null;
    var mul = this.COST_MUL[lv + 1] || 3.0;
    return {
      wood:  Math.ceil((def.wood  || 0) * mul),
      stone: Math.ceil((def.stone || 0) * mul),
      scrap: Math.ceil((def.scrap || 0) * mul)
    };
  },

  // 实际扣费：Claude 造价 × 灰烬建造折扣，与面板 Base.upgradeCost 共用同一公式
  costFor: function (s, b) {
    var c = this.cost(b);
    if (!c) return null;
    var disc = (DL.Heroes && s) ? DL.Heroes.buffs(s).buildDiscount : 0;
    if (!disc) return c;
    return { wood: Math.ceil(c.wood * (1 - disc)), stone: Math.ceil(c.stone * (1 - disc)),
             scrap: Math.ceil(c.scrap * (1 - disc)) };
  },

  canUpgrade: function (s, b) {
    var c = this.costFor(s, b);
    if (!c) return { ok: false, reason: 'max' };
    if ((s.wood  || 0) < c.wood)  return { ok: false, reason: 'wood',  need: c };
    if ((s.stone || 0) < c.stone) return { ok: false, reason: 'stone', need: c };
    if ((s.scrap || 0) < c.scrap) return { ok: false, reason: 'scrap', need: c };
    return { ok: true, cost: c };
  },

  doUpgrade: function (s, b) {
    var c = this.canUpgrade(s, b);
    if (!c.ok) return false;
    var k = c.cost;
    s.wood -= k.wood; s.stone -= k.stone; s.scrap -= k.scrap;

    var om = b.maxHp || this.stat(b).hp || 1;
    var ra = Math.max(0, Math.min(1, (b.hp || 0) / om));

    b.level = this.levelOf(b) + 1;
    var ns = this.stat(b);
    b.maxHp = ns.hp || om;
    b.hp = Math.min(b.maxHp, b.maxHp * Math.max(ra, 0.6));  // 升级顺带补到 ≥60%
    return true;
  },

  costText: function (b, s) {
    var c = s ? this.costFor(s, b) : this.cost(b);
    if (!c) return '已满级';
    var t = [];
    if (c.wood)  t.push('木' + c.wood);
    if (c.stone) t.push('石' + c.stone);
    if (c.scrap) t.push('诡石' + c.scrap);
    return t.join(' ') || '免费';
  },

  refreshPanel: function (s, b) {
    if (!b || b === 'core' || b.constructing || typeof document === 'undefined') return; // 建造中面板归 ui.js（诡石加速）
    var l = document.getElementById('bp-level');
    var u = document.getElementById('bp-upgrade');
    if (l) l.textContent = 'Lv.' + this.levelOf(b);
    if (u) {
      var c = this.costFor(s, b);
      // 修正：不用 disabled（ui.js 只切 off 样式，清不掉 disabled 会把按钮锁死）
      u.disabled = false;
      if (!c) { u.textContent = '已满级'; }
      else { u.textContent = '升级 Lv.' + (this.levelOf(b) + 1) + ' · ' + this.costText(b, s); }
    }
  },

  // ---- UI 接管：ui.js 一行都不用改 ----
  install: function () {
    if (this._installed || typeof document === 'undefined') return;
    var panel = document.getElementById('build-panel');
    if (!panel) return;
    this._installed = true;

    // 捕获阶段拦下 #bp-upgrade 点击，ui.js 原有逻辑不再执行
    panel.addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== panel && t.id !== 'bp-upgrade') t = t.parentNode;
      if (!t || t.id !== 'bp-upgrade') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      DL.Upgrade._onUpgrade();
    }, true);

    // 面板切换建筑时同步 Lv / 按钮文案
    var name = document.getElementById('bp-name'), self = this;
    if (name && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        setTimeout(function () {
          var s = DL.state;
          if (s && s.selBuilding && s.selBuilding !== 'core') self.refreshPanel(s, s.selBuilding);
        }, 0);
      }).observe(name, { childList: true, characterData: true, subtree: true });
    }
  },

  _onUpgrade: function () {
    var s = DL.state, b = s && s.selBuilding;
    if (!b || b === 'core') { if (DL.Audio) DL.Audio.deny(); return; }
    if (b.constructing) { if (DL.Base) DL.Base.accelerate(s, b); return; } // 部落冲突式：面板按钮诡石加速
    if (s.phase !== 'day') {
      if (DL.Audio) DL.Audio.deny();
      if (DL.UI && DL.UI.toast) DL.UI.toast(s, '夜里不能升级 · 天亮再说');
      return;
    }
    var c = this.canUpgrade(s, b);
    if (!c.ok) {
      if (DL.Audio) DL.Audio.deny();
      if (DL.UI && DL.UI.toast) {
        DL.UI.toast(s, c.reason === 'max' ? '已满级' : '资源不足：需 ' + this.costText(b, s));
      }
      return;
    }
    var n = DL.CONFIG.BUILD[b.type] ? DL.CONFIG.BUILD[b.type].name : b.type;
    if (this.doUpgrade(s, b)) {
      if (b.type === 'wall' && DL.Base) DL.Base.syncShieldMax(s, true);
      if (DL.Map && DL.Map.addSparks) DL.Map.addSparks(s, b.x, b.y, '#ffcf7a', 12);
      if (DL.Audio) DL.Audio.build();
      if (DL.UI && DL.UI.toast) DL.UI.toast(s, n + ' 升至 Lv.' + this.levelOf(b));
      if (DL.Map && DL.Map.addFloat) DL.Map.addFloat(s, b.x, b.y - 30, 'Lv.' + this.levelOf(b), '#ffd58a');
      this.refreshPanel(s, b);
    }
  },

  summary: function (state) {
    var a = { total: 0, maxed: 0, upgradable: 0 };
    for (var i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      a.total++;
      if (this.levelOf(b) >= this.MAX_LEVEL) a.maxed++;
      else if (this.canUpgrade(state, b).ok) a.upgradable++;
    }
    return a;
  }
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { DL.Upgrade.install(); });
  } else {
    DL.Upgrade.install();
  }
}
