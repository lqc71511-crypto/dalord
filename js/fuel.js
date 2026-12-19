// fuel.js —— 营地日耗：每天黎明按营地规模结算木材/石料
// 欠供 → 诡火受损；富余 → 诡火微回。第 1 天不收。
window.DL = window.DL || {};

DL.FUEL = {
  update: function (state, dt) {
    if (state) DL.state = state;          // 顺手把 state 暴露给 upgrade.js / 控制台
    if (DL.FUEL_DISABLED) return;
    if (!state || state.phase !== 'day') return;
    var day = state.day || 1;
    if (state._fuelDay === day) return;
    state._fuelDay = day;
    if (day <= 1) return;
    this.settle(state, day);
  },

  cost: function (state, day) {
    var tier = Math.max(1, Math.min(5, state.campTier || 1));
    return {
      wood:  5 + tier * 3 + Math.floor((day - 1) * 0.8),
      stone: 4 + tier * 2 + Math.floor((day - 1) * 0.6)
    };
  },

  settle: function (state, day) {
    var need = this.cost(state, day);
    var shortWood  = Math.max(0, need.wood  - (state.wood  || 0));
    var shortStone = Math.max(0, need.stone - (state.stone || 0));
    state.wood  -= Math.min(need.wood,  state.wood  || 0);
    state.stone -= Math.min(need.stone, state.stone || 0);

    var coreMax = state.coreMax || DL.CONFIG.CORE_MAX_HP;

    if (shortWood === 0 && shortStone === 0) {
      var heal = Math.round(coreMax * 0.05);
      state.coreHp = Math.min(coreMax, (state.coreHp || 0) + heal);
      state.fuelStatus = { ok: true, need: need, heal: heal };
      if (DL.UI && DL.UI.toast) {
        DL.UI.toast(state, '日耗：木-' + need.wood + ' 石-' + need.stone + ' · 诡火 +' + heal);
      }
      return;
    }

    var short = shortWood + shortStone;
    var dmg = Math.min(Math.max(0, (state.coreHp || 0) - 1), 6 + short * 2);
    if (dmg > 0) state.coreHp = (state.coreHp || 0) - dmg;
    state.fuelStatus = { ok: false, need: need, shortWood: shortWood, shortStone: shortStone, dmg: dmg };
    if (DL.UI && DL.UI.toast) {
      DL.UI.toast(state, '欠供！木缺' + shortWood + ' 石缺' + shortStone + (dmg > 0 ? ' · 诡火 -' + dmg : ''));
    }
    if (dmg > 0 && DL.Map && DL.Map.addFloat) {
      DL.Map.addFloat(state, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 46, '诡火 -' + dmg, '#ff8f7a', 'core');
    }
  }
};


