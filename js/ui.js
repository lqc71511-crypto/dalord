// ui.js —— DOM 界面层：HUD、同伴栏、建造卡、横幅、事件弹窗、牺牲演出、结算面板
window.DL = window.DL || {};

DL.UI = {
  els: null,
  _toastTimer: null,
  _bannerTimer: null,
  _cineTimer: null,
  _cineCb: null,
  _last: {},

  init: function () {
    var id = function (x) { return document.getElementById(x); };
    this.els = {
      title: id('title-screen'), game: id('game-screen'),
      day: id('hud-day'), goal: id('hud-goal'),
      phase: id('hud-phase'), timer: id('hud-timer'), bar: id('hud-bar'), remain: id('hud-remain'), sun: id('hud-sun'), actionHint: id('action-hint'),
      clock: id('hud-clock'), clockOrbit: id('clock-orbit'), clockHand: id('clock-hand'),
      wood: id('hud-wood'), stone: id('hud-stone'), scrap: id('hud-scrap'), food: id('hud-food'),
      core: id('hud-core'), coreFill: id('hud-core-fill'),
      shield: id('hud-shield'), shieldFill: id('hud-shield-fill'), shieldChip: id('shield-chip'),
      team: id('team-row'),
      banner: id('banner'), bannerTitle: id('banner-title'), bannerSub: id('banner-sub'),
      toast: id('toast'), buildHint: id('build-hint'),
      eventOverlay: id('event-overlay'), eventImg: id('event-img'), eventTag: id('event-tag'),
      eventName: id('event-name'), eventBg: id('event-bg'), eventQuote: id('event-quote'),
      eventPerk: id('event-perk'), eventOpt1: id('event-opt1'), eventOpt2: id('event-opt2'),
      eventBanner: id('event-banner'), modalBanner: id('modal-banner'),
      cinematic: id('cinematic'), cineImg: id('cine-img'), cineName: id('cine-name'),
      cineText: id('cine-text'), cineAfter: id('cine-after'),
      modalOverlay: id('modal-overlay'), modalKicker: id('modal-kicker'),
      modalTitle: id('modal-title'), modalDesc: id('modal-desc'),
      modalStats: id('modal-stats'), modalPrimary: id('modal-primary'), modalSecondary: id('modal-secondary'), modalClose: id('modal-close'),
      btnMute: id('btn-mute'), btnCamp: id('btn-camp'),
      btnSave: id('btn-save'), btnCancelAction: id('btn-cancel-action'),
      bp: id('build-panel'), bpName: id('bp-name'), bpLevel: id('bp-level'),
      bpHpFill: id('bp-hpfill'), bpStats: id('bp-stats'), bpUpgrade: id('bp-upgrade'), bpAction: id('bp-action'),
      bpTarget: id('bp-target'), btnCodex: id('btn-codex'), weatherChip: id('weather-chip'),
      settingsOverlay: id('settings-overlay'), settingsInfo: id('settings-save-info'),
      volBgm: id('vol-bgm'), volSfx: id('vol-sfx'),
      volBgmVal: id('vol-bgm-val'), volSfxVal: id('vol-sfx-val'),
      settingsMute: id('settings-mute'), settingsContinue: id('settings-continue'),
      settingsQuality: id('settings-quality'), settingsFps: id('settings-fps'),
      settingsBuild3d: id('settings-build3d'),
      codexOverlay: id('codex-overlay'), codexGrid: id('codex-grid'),
      codexDetail: id('codex-detail'), codexProgress: id('codex-progress')
    };
    var self = this;

    // 建造卡点击 → 交给 Game 处理
    var cards = document.querySelectorAll('.build-card');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        card.addEventListener('click', function () {
          DL.UI.unlockAudio();
          DL.Game.selectBuild(card.getAttribute('data-build'));
          var bl = document.getElementById('build-list');
          if (bl) bl.classList.add('hidden');
        });
      })(cards[i]);
    }
    this.els.btnMute.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var m = DL.Audio.toggleMute();
      DL.UI.els.btnMute.textContent = m ? '× 静音' : '♪ 声音';
    });
    // 设置面板：标题页 + 游戏内两个入口
    ['btn-settings', 'btn-settings-title', 'btn-gear'].forEach(function (bid) {
      var b = document.getElementById(bid);
      if (b) b.addEventListener('click', function () { DL.UI.unlockAudio(); DL.UI.showSettings(); });
    });
    var sc = document.getElementById('settings-close');
    if (sc) sc.addEventListener('click', function () { DL.UI.hideSettings(); });
    if (this.els.settingsOverlay) this.els.settingsOverlay.addEventListener('click', function (ev) {
      if (ev.target === DL.UI.els.settingsOverlay) DL.UI.hideSettings();
    });
    var onVol = function () {
      DL.UI.unlockAudio();
      DL.Audio.setVolumes((+DL.UI.els.volBgm.value) / 100, (+DL.UI.els.volSfx.value) / 100);
      DL.UI.refreshSettings();
    };
    if (this.els.volBgm) this.els.volBgm.addEventListener('input', onVol);
    if (this.els.volSfx) this.els.volSfx.addEventListener('input', function () { onVol(); DL.Audio.click(); });
    var sSave = document.getElementById('settings-save');
    if (sSave) sSave.addEventListener('click', function () {
      DL.UI.unlockAudio();
      if (!DL.Game.state) { DL.UI.toast(null, '还没开局 · 先开始游戏'); return; }
      DL.Game.manualSave();
      DL.UI.refreshSettings();
    });
    if (this.els.settingsContinue) this.els.settingsContinue.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var gs = document.getElementById('game-screen');
      if (DL.Game.state && gs && !gs.classList.contains('hidden')) { DL.UI.hideSettings(); return; }
      var d = DL.Game.readSave();
      if (!d) { DL.UI.toast(null, '暂无存档'); return; }
      DL.UI.hideSettings();
      if (DL.Game.state) {
        DL.UI.showModal({
          kicker: '读取存档', title: '继续第 ' + d.day + ' 夜？',
          desc: '当前未存档的进度会被存档覆盖。', stats: [],
          primary: { label: '继续游戏', fn: function () { DL.UI.hideModal(); DL.Game.continueGame(); } },
          secondary: { label: '取消', fn: function () { DL.UI.hideModal(); } }
        });
      } else {
        DL.Game.continueGame();
      }
    });
    if (this.els.settingsMute) this.els.settingsMute.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var m = DL.Audio.toggleMute();
      DL.UI.els.btnMute.textContent = m ? '× 静音' : '♪ 声音';
      DL.UI.refreshSettings();
    });
    // 画质档位（v10.4 两档）：高画质 ⇄ 流畅画质，切换即时应用到 2D/3D 渲染并持久化
    if (this.els.settingsQuality) this.els.settingsQuality.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var lv = DL.Quality.cycle();
      DL.Quality.apply();
      DL.UI.refreshSettings();
      DL.UI.toast(null, '画质已切换 · ' + DL.QUALITY[lv].name);
    });
    // v6.4 帧率显示：切换实时 FPS/渲染倍率 HUD（仅 3D 视图显示）
    if (this.els.settingsFps) this.els.settingsFps.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var on = DL.Perf.toggleHud();
      DL.UI.refreshSettings();
      DL.UI.toast(null, '帧率显示已' + (on ? '开启' : '关闭'));
    });
    // v10 3D 建筑开关：切回旧版扁平绘制的兜底入口（持久化）
    if (this.els.settingsBuild3d && DL.Build3D) {
      try {
        var b3 = localStorage.getItem('dalingzhu-build3d');
        if (b3 === '1') DL.Build3D.setEnabled(true); // v24 默认纸片立牌，旧存档的开不沿用
      } catch (e3) {}
      this.els.settingsBuild3d.addEventListener('click', function () {
        DL.UI.unlockAudio();
        var nv = !DL.Build3D.isEnabled();
        DL.Build3D.setEnabled(nv);
        try { localStorage.setItem('dalingzhu-build3d', nv ? '1' : '0'); } catch (e4) {}
        DL.UI.refreshSettings();
        DL.UI.toast(null, nv ? '建筑已切换为旧版 3D 立体建模' : '建筑已切回纸片立牌风');
      });
    }
    var sExit = document.getElementById('settings-exit');
    if (sExit) sExit.addEventListener('click', function () {
      DL.UI.unlockAudio();
      DL.UI.hideSettings();
      if (DL.Game.exitToTitle) DL.Game.exitToTitle();
    });
    var sUpd = document.getElementById('settings-update');
    if (sUpd) sUpd.addEventListener('click', function () { DL.UI.forceUpdate(); });
    this.refreshSettings();
    this.els.cinematic.addEventListener('click', function () { self.hideCinematic(); });
  },

  // 首次用户手势时初始化/恢复音频
  unlockAudio: function () {
    DL.Audio.init();
    DL.Audio.resume();
  },

  // ---------- 每帧刷新 HUD ----------
  update: function (state) {
    var e = this.els, C = DL.CONFIG;
    if (!e || !state) return;
    this._frame = (this._frame || 0) + 1; // v13 面板节流见下方，HUD数字走_set脏写
    this._set('day', e.day, state.day);
    this._set('wood', e.wood, state.wood);
    if (e.food) this._set('food', e.food, state.food || 0);
    this._set('stone', e.stone, state.stone);
    this._set('scrap', e.scrap, state.scrap);

    var day = state.phase === 'day';
    if (document.body && document.body.classList) {
      document.body.classList.toggle('phase-night', !day);
      document.body.classList.toggle('phase-day', day);
    }
    var sky = DL.Map.skyPhase(state);
    // v7 章节目标：跟着原著一步步推进，给玩家明确核心目标
    if (e.goal && C.CHAPTERS) {
      var ch = C.CHAPTERS[state.chapter || 0];
      var rain = DL.V30 ? DL.V30.rainInfo(state.day) : null;
      e.goal.textContent = (ch ? ('目标：' + ch.title) : '目标：守住这片荒原') +
        (rain && rain.active ? ' · 🌧雨季第' + rain.stage + '夜' : rain && rain.warn ? ' · 🌧明日雨季' : '');
      e.goal.title = ch ? ch.desc : '';
    }
    if (e.remain) this._set('remain', e.remain, day ? sky.remain : '守住诡火');
    if (e.sun && e.sun.style) {
      e.sun.textContent = sky.icon;
      e.sun.style.left = (sky.sunPos * 100) + '%';
    }

    var prog, clockMins = 720;
    if (day) {
      clockMins = DL.Game.clockMinutes(state);
      this._set('timer', e.timer, DL.Game.formatClock(clockMins));
      if (e.timer && e.timer.classList) e.timer.classList.add('hidden');
      prog = 1 - state.dayTimer / C.DAY_DURATION;
    } else if (state.wave) {
      var remain = Math.max(0, state.wave.total - state.wave.spawned) + state.enemies.length;
      this._set('timer', e.timer, '夜袭诡物 ' + remain + '/' + state.wave.total);
      if (e.timer && e.timer.classList) e.timer.classList.remove('hidden');
      prog = state.wave.total ? 1 - remain / state.wave.total : 0;
    } else { prog = 0; }
    // 当前行动与预计消耗时间（赶路/采集）
    if (e.actionHint) {
      var at = state.actionText || '';
      if (this._last.actionText !== at) {
        this._last.actionText = at;
        e.actionHint.textContent = at;
        e.actionHint.classList.toggle('hidden', !at);
        if (e.btnCancelAction) e.btnCancelAction.classList.toggle('hidden', !at);
      }
    }
    if (e.bar) e.bar.style.width = Math.max(0, Math.min(100, prog * 100)) + '%';

    // 圆形钟表：太阳在轨道顶、月亮在底，整组绕盘心 (36,36) 顺时针转。
    // 白天角度 = (clockMinutes - 720) / 4：06:00→-90° 太阳左地平、
    // 12:00→0° 太阳顶、18:00→+90° 太阳右地平。
    // 夜晚用 wave 已清比例 prog 映射 18:00→06:00：角度 = 90 + prog*180，
    // prog=0.5（午夜）→180° 月亮到顶，prog=1→270°≡-90° 太阳回左地平，与白天衔接。
    var clockAngle = day ? (clockMins - 720) / 4 : 90 + Math.max(0, Math.min(1, prog)) * 180;
    var clockRot = 'rotate(' + clockAngle.toFixed(1) + ' 36 36)';
    if (this._last.clockRot !== clockRot) {
      this._last.clockRot = clockRot;
      if (e.clockOrbit && e.clockOrbit.setAttribute) e.clockOrbit.setAttribute('transform', clockRot);
      if (e.clockHand && e.clockHand.setAttribute) e.clockHand.setAttribute('transform', clockRot);
    }
    if (e.clock && e.clock.classList) {
      e.clock.classList.toggle('is-day', day);
      e.clock.classList.toggle('is-night', !day);
    }

    // 诡火血条
    var ratio = Math.max(0, state.coreHp / state.coreMax);
    if (e.core) this._set('core', e.core, Math.ceil(state.coreHp) + ' / ' + state.coreMax);
    if (e.coreFill) {
      e.coreFill.style.width = (ratio * 100) + '%';
      e.coreFill.className = ratio < 0.3 ? 'low' : (ratio < 0.6 ? 'mid' : '');
    }

    // 庇护罩血条（诡物先攻罩，罩破才进营）
    if (e.shieldFill) {
      var sMax = state.shieldMax || C.SHIELD_MAX_HP;
      var sHp = Math.max(0, state.shieldHp || 0);
      var sRatio = Math.max(0, Math.min(1, sHp / sMax));
      if (e.shield) this._set('shield', e.shield, sHp <= 0 ? '已破！' : Math.ceil(sHp) + ' / ' + sMax);
      e.shieldFill.style.width = (sRatio * 100) + '%';
      e.shieldFill.className = sRatio < 0.3 ? 'low' : (sRatio < 0.6 ? 'mid' : '');
      if (e.shieldChip) e.shieldChip.classList.toggle('broken', sHp <= 0);
    }

    this._set('goal', e.goal, DL.CAMP_TIERS[state.campTier || 1].name + ' · 目标：守住 ' + C.VICTORY_DAY + ' 夜');
    if (this._frame % 3 === 0 || this._forceHud || this._lastSel !== state.selBuilding) { // 面板每3帧刷，选中变化立刻刷
      this._lastSel = state.selBuilding;
      this._forceHud = false;
      this._refreshPanel(state);
      this._refreshTeam(state);
      this._refreshBuild(state);
    }
  },

  _set: function (key, el, val) {
    if (!el) return;
    if (this._last[key] === val) return;
    this._last[key] = val;
    el.textContent = val;
  },

  // 建筑信息面板：点建筑/祭坛显示，血量实时刷新，升级按钮带费用
  _refreshPanel: function (state) {
    var e = this.els;
    if (!e.bp) return;
    var sel = state.selBuilding;
    if (!sel || (sel !== 'core' && state.buildings.indexOf(sel) < 0)) {
      if (sel) state.selBuilding = null;
      e.bp.classList.add('hidden');
      this._last.bpSig = '';
      return;
    }
    e.bp.classList.remove('hidden');
    e.bp.classList.toggle('constructing', !!(sel !== 'core' && sel.constructing));
    var name, level, ratio, rows, upText, upOff;
    if (sel === 'core') {
      var flv = DL.Base.fireLv(state), wlv = DL.Base.wallLv(state);
      name = '诡火祭坛'; level = '诡火 ' + flv + ' 级';
      ratio = Math.max(0, state.coreHp / state.coreMax);
      rows = [['站点', '71号站 · ' + DL.CAMP_TIERS[state.campTier || 1].name], ['诡火', Math.ceil(state.coreHp) + ' / ' + state.coreMax + ' · ' + flv + '级'],
        ['安全区', '直径 ' + DL.FIRE.DIAMETER[flv] + 'm · 震慑 -' + Math.round(((flv - 1) * DL.FIRE.DETER_PER_LV + DL.Base.fireDirCount(state, 'deter') * 0.06) * 100) + '% 移速'],
        ['庇护罩', Math.ceil(state.shieldHp || 0) + ' / ' + (state.shieldMax || DL.CONFIG.SHIELD_MAX_HP)],
        ['环状城墙', wlv ? (wlv + '级 · ' + Math.ceil(state.wallHp || 0) + ' / ' + state.wallMaxHp +
          (wlv >= 5 ? ' · 禁飞' : wlv >= 4 ? ' · 诡血纹路' : wlv >= 3 ? ' · 荆棘反甲' : '')) : '未建造'],
        ['诡石 / 天材地宝', state.scrap + ' / ' + (state.treasure || 0)],
        ['高级材料 / 装备', (Object.keys(state.materials || {}).reduce(function (a, k) { return a + state.materials[k]; }, 0)) + ' 件 / ' + (state.equipment || []).length + ' 件（攻击+' + (state.dmgBonus || 0) + '）']];
      upText = ''; upOff = true;   // v10.8 删死按钮：诡火动作全在下方核心动作区
      this._renderCoreActions(state);
    } else if (sel.constructing) {
      var _cfg = DL.CONFIG.BUILD[sel.type] || {};
      name = _cfg.name || sel.type; level = '建造中';
      ratio = sel.buildTotal ? Math.max(0, 1 - (sel.buildLeft || 0) / sel.buildTotal) : 0;
      var _acc = DL.Base.accelCost(sel);
      rows = [['状态', '施工中 · 还剩 ' + Math.ceil(sel.buildLeft || 0) + ' 秒'],
        ['进度', Math.round(ratio * 100) + '%'],
        ['诡石加速', '立即完成 · 需 ' + _acc + ' 诡石（现有 ' + state.scrap + '）']];
      upText = '⚡ 诡石加速 · 立即完成 · 诡石' + _acc;
      upOff = state.scrap < _acc;
    } else {
      var info = DL.Base.buildingInfo(state, sel);
      name = info.name; level = 'Lv.' + info.level + (info.level >= 3 ? ' · 满级' : '');
      ratio = Math.max(0, sel.hp / sel.maxHp);
      rows = info.rows;
      var c = DL.Base.upgradeCost(state, sel);
      if (!c) { upText = '已满级'; upOff = true; }
      else {
        upText = '升级 Lv.' + (info.level + 1) + ' · 木' + c.wood + ' 石' + c.stone + ' 诡石' + c.scrap;
        upOff = state.phase !== 'day' || !DL.Base.canAfford(state, c);
        if (state.phase === 'day' && !DL.Base.canAfford(state, c)) {
          var lk = [];
          if (state.wood < c.wood) lk.push('木' + (c.wood - state.wood));
          if (state.stone < c.stone) lk.push('石' + (c.stone - state.stone));
          if (state.scrap < c.scrap) lk.push('诡石' + (c.scrap - state.scrap));
          upText += ' · 还差 ' + lk.join(' ');
        }
      }
    }
    var sig = name + level + (sel !== 'core' && sel.constructing ? Math.ceil(sel.buildLeft || 0) : '') + rows.map(function (r) { return r[0] + ':' + String(r[1]).replace(/\d+/g, function (m) { return Math.round(+m / 5) * 5; }); }).join('|') + upText + upOff; // 易变血量分桶，防每帧重建丢点击
    if (this._last.bpSig !== sig) {
      this._last.bpSig = sig;
      e.bpName.textContent = name;
      e.bpLevel.textContent = level;
      e.bpStats.innerHTML = rows.map(function (r) {
        return '<div class="bp-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>';
      }).join('');
      e.bpUpgrade.disabled = false;
      e.bpUpgrade.textContent = upText;
      e.bpUpgrade.classList.toggle('off', !!upOff);
      e.bpUpgrade.classList.toggle('hidden', sel === 'core');
      if (sel !== 'core') this._renderCoreActions(null);
    }
    if (e.bpHpFill && e.bpHpFill.style) e.bpHpFill.style.width = (ratio * 100) + '%';
    if (e.bpAction) {
      var actTxt = '';
      if (sel !== 'core' && sel.type === 'forge') {
        var nx = DL.V30 && DL.V30.WEAPONS[(state.weaponLv || 0) + 1];
        actTxt = nx ? '铸造武器【' + nx.name + '】· 石' + nx.cost.stone + ' 诡石' + nx.cost.scrap + ' 材料' + nx.cost.material : '天道剑已成';
      } else if (sel !== 'core' && sel.type === 'xiulian') actTxt = '修行者 ' + (state.cultivators || []).length + '/' + (DL.V30 ? DL.V30.cultivatorCap(state) : 0) + ' · 黎明招募';
      else if (sel !== 'core' && sel.type === 'tiandao') actTxt = '天道炮 · 雨季镇潮';
      e.bpAction.classList.toggle('hidden', !actTxt);
      if (actTxt && e.bpAction.textContent !== actTxt) e.bpAction.textContent = actTxt;
    }
    if (e.bpTarget) {
      var isTower = sel !== 'core' && (sel.type === 'tower' || sel.type === 'cannon' || sel.type === 'tiandao' || sel.type === 'frost');
      e.bpTarget.classList.toggle('hidden', !isTower);
      if (isTower) {
        var modeName = { near: '最近', elite: '精英优先', low: '残血收割' }[sel.targetMode || 'near'];
        var tt = '索敌：' + modeName + '（点此切换）';
        if (this._last.bpTarget !== tt) { this._last.bpTarget = tt; e.bpTarget.textContent = tt; }
      }
    }
  },

  // v10.4 诡火面板动作区：诡火升级 / 城墙建造升级 / 添薪 / 方向三选一
  _renderCoreActions: function (state) {
    var box = document.getElementById('bp-core-actions');
    if (!box) return;
    if (!state) { if (box.innerHTML) box.innerHTML = ''; box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var fc = DL.Base.fireUpgradeCost(state), wc = DL.Base.wallNextCost(state);
    var day = state.phase === 'day';
    var btn = function (act, label, off) {
      return '<button class="bp-core-btn' + (off ? ' off' : '') + '" data-core="' + act + '">' + label + '</button>';
    };
    var html = '';
    if (state.fireChoicePending && state.fireChoicePending.length) {
      html += '<div class="bp-core-title">诡火升级方向 · 三选一</div>';
      state.fireChoicePending.forEach(function (id) {
        var d = DL.FIRE.DIRS.filter(function (x) { return x.id === id; })[0];
        if (d) html += btn('dir:' + id, d.name + ' · ' + d.desc, false);
      });
    }
    html += btn('fire', fc
      ? '诡火升级 ' + DL.Base.fireLv(state) + '→' + fc.toLv + ' 级 · 诡石' + fc.scrap + (fc.treasure ? ' + 天材地宝×1' : '') +
        (state.scrap < fc.scrap ? '（还差' + (fc.scrap - state.scrap) + '）' : '')
      : '诡火已满级', !day || !fc || state.scrap < (fc ? fc.scrap : 0));
    html += btn('wall', wc
      ? (wc.toLv === 1 ? '建造环状城墙' : '城墙升级 →' + wc.toLv + '级') + ' · 诡石' + wc.scrap +
        '（' + wc.perMeter + '/米×' + DL.WALL_RING.METERS + '米）' +
        (state.scrap < wc.scrap ? '（还差' + (wc.scrap - state.scrap) + '）' : '')
      : '环状城墙已满级', !day || !wc || state.scrap < (wc ? wc.scrap : 0));
    html += btn('repair', '添薪续火 · 木10 石5 诡石2（回诡火/护罩/城墙）', !day);
    // v10.5 居民面板：精进/燃命由玩家自愿选择，不再固定弹窗
    var heroes = state.heroes || [];
    html += btn('residents', (state._residentOpen ? '▾ ' : '▸ ') + '居民（' + heroes.length + ' 人在队）· 精进 / 燃命', false);
    if (state._residentOpen) {
      if (!heroes.length) html += '<div class="bp-res-empty">尚无同伴入队。守住夜晚，火光会引来流民。</div>';
      heroes.forEach(function (h) {
        var d = DL.Heroes.def(h.id); if (!d) return;
        html += '<div class="bp-res"><div class="bp-res-head"><b>' + d.name + '</b><span>' + d.role +
          (h.strengthened ? ' · 已精进' : '') + '</span></div>' +
          '<div class="bp-res-perk">' + (h.strengthened ? d.t2Text : d.t1Text) + '</div>';
        if (!h.strengthened) {
          var lack = state.wood < 15 || state.stone < 15;
          html += btn('strengthen:' + h.id, '助他精进 · 15木/15石 → ' + d.t2Text +
            (lack ? '（还差' + [state.wood < 15 ? '木' + (15 - state.wood) : '', state.stone < 15 ? '石' + (15 - state.stone) : ''].filter(Boolean).join(' ') + '）' : ''), !day || lack);
        }
        if (state._sacrificeConfirm === h.id) {
          html += '<div class="bp-res-warn">' + d.name + ' 将以命续火，永久离队。换：诡火上限 +25 并回满、全体伤害 +8、全箭塔伤害 +12%。不可撤销。</div>' +
            btn('sacrifice-yes:' + h.id, '确认 · 他自愿燃命续火', false) +
            btn('sacrifice-no', '再想想', false);
        } else {
          html += btn('sacrifice:' + h.id, '燃命续火（自愿）· 诡火上限+25回满 · 全体伤害+8', false);
        }
        html += '</div>';
      });
      (state.lost || []).forEach(function (id) {
        var d = DL.Heroes.def(id);
        if (d) html += '<div class="bp-res lost">★ ' + d.name + ' · 已燃命，火光里有他的名字</div>';
      });
    }
    if (box.innerHTML !== html) box.innerHTML = html;
  },

  // 同伴头像栏（在队 + 已逝）
  _refreshTeam: function (state) {
    var sig = state.heroes.map(function (h) { return h.id + (h.strengthened ? '+' : ''); }).join(',') + '|' + state.lost.join(',');
    if (this._last.teamSig === sig) return;
    this._last.teamSig = sig;
    var html = '';
    var i, d;
    for (i = 0; i < state.heroes.length; i++) {
      d = DL.Heroes.def(state.heroes[i].id);
      html += '<div class="team-chip' + (state.heroes[i].strengthened ? ' up' : '') + '" title="' + d.t1Text + '">' +
        '<img src="' + (d.img || (d.id === 'liqingming' && DL.V30Sprites ? DL.V30Sprites.liqingming : '')) + '" alt="' + d.name + '"><span>' + d.name + '</span></div>';
    }
    for (i = 0; i < state.lost.length; i++) {
      d = DL.Heroes.def(state.lost[i]);
      html += '<div class="team-chip lost"><img src="' + d.img + '" alt="' + d.name + '"><span>★ ' + d.name + '</span></div>';
    }
    this.els.team.innerHTML = html;
  },

  // 建造卡：价格随折扣实时更新；不可用时置灰
  _refreshBuild: function (state) {
    var cards = document.querySelectorAll('.build-card');
    var day = state.phase === 'day';
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var type = card.getAttribute('data-build');
      var cfg = DL.CONFIG.BUILD[type];
      var c;
      if (type === 'expand') {
        var tier = state.campTier || 1;
        c = tier >= 5 ? { wood: 0, stone: 0, scrap: 0 } : DL.CAMP_TIERS[tier + 1].cost;
        var en = document.getElementById('expand-name');
        if (en) en.textContent = tier >= 5 ? '巨城已成' : '扩建·' + DL.CAMP_TIERS[tier + 1].name;
      } else {
        c = DL.Base.cost(state, type);
      }
      var costEl = document.getElementById('cost-' + type);
      // 费用逐项标红：缺哪样一眼看清
      var parts = [];
      if (c.wood) parts.push(state.wood < c.wood ? '<em class="lack">木' + c.wood + '</em>' : '木' + c.wood);
      if (c.stone) parts.push(state.stone < c.stone ? '<em class="lack">石' + c.stone + '</em>' : '石' + c.stone);
      if (c.scrap) parts.push(state.scrap < c.scrap ? '<em class="lack">诡石' + c.scrap + '</em>' : '诡石' + c.scrap);
      var txt = parts.join(' ');
      // v9 蓝图锁定：后期建筑未拿到蓝图时置灰并写明获取途径
      var locked = !!(cfg && cfg.blueprint && !DL.Base.isBlueprintUnlocked(state, type));
      if (locked) txt = '🔒 蓝图未解锁';
      if (this._last['cost-' + type] !== txt) {
        this._last['cost-' + type] = txt;
        costEl.innerHTML = txt;
      }
      var afford = DL.Base.canAfford(state, c);
      var usable = day && afford && !locked;
      if (type !== 'repair' && type !== 'expand' && state.buildings.length >= DL.freeBuildCap(state)) usable = false;
      if (cfg && cfg.unlockTier && (state.campTier || 1) < cfg.unlockTier) usable = false;
      if (type === 'expand' && (state.campTier || 1) >= 5) usable = false;
      if (type === 'repair' && state.coreHp >= state.coreMax &&
          (state.shieldHp || 0) >= (state.shieldMax || DL.CONFIG.SHIELD_MAX_HP)) usable = false;
      card.classList.toggle('sel', state.buildSel === type);
      card.classList.toggle('off', !usable);
      card.classList.toggle('locked', locked);
      if (card.setAttribute) card.setAttribute('aria-disabled', usable ? 'false' : 'true');
    }
    // 进入站点只在白天；存档夜里置灰（点仍有提示）。v10.8 无入夜按钮。
    if (this.els.btnCamp) this.els.btnCamp.classList.toggle('hidden', !day);
    if (this.els.btnSave) this.els.btnSave.classList.toggle('off', !day);
  },

  buildHint: function (show, text) {
    var el = this.els.buildHint;
    if (!show) { el.classList.add('hidden'); return; }
    el.textContent = text || '';
    el.classList.remove('hidden');
  },

  toast: function (state, msg) {
    var t = this.els.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._toastTimer);
    // v10.8 长句给够阅读时间：1.9s + 60ms/字，上限 6s
    var dur = Math.min(6000, 1900 + String(msg).length * 60);
    this._toastTimer = setTimeout(function () { t.classList.remove('show'); }, dur);
  },

  // 大横幅（入夜 / 黎明 / Boss 登场）
  banner: function (title, sub, tone) {
    var b = this.els.banner;
    this.els.bannerTitle.textContent = title;
    this.els.bannerSub.textContent = sub || '';
    b.className = 'tone-' + (tone || 'normal');
    void b.offsetWidth;           // 强制重排以重播动画
    b.classList.add('show');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(function () { b.classList.remove('show'); }, 2300);
  },

  flashResource: function (state, type) {
    var el = type === 'tree' ? this.els.wood : (type === 'stone' ? this.els.stone : this.els.scrap);
    el.parentNode.classList.add('bump');
    setTimeout(function () { el.parentNode.classList.remove('bump'); }, 160);
  },

  // ---------- 图鉴（v10.6 六页签：教学/怪物/种子/蓝图/武器/科技） ----------
  CODEX_TABS: [['teach', '教学'], ['monster', '怪物'], ['seed', '种子'],
    ['blueprint', '蓝图'], ['weapon', '武器'], ['tech', '科技']],
  _codexTab: 'monster',
  _renderCodexTabs: function (state) {
    var box = document.getElementById('codex-tabs');
    if (!box) return;
    var self = this;
    box.innerHTML = this.CODEX_TABS.map(function (t) {
      return '<button class="codex-tab' + (self._codexTab === t[0] ? ' sel' : '') +
        '" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('');
    var tabs = box.querySelectorAll ? box.querySelectorAll('.codex-tab') : [];
    for (var i = 0; i < tabs.length; i++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          self._codexTab = tab.getAttribute('data-tab');
          DL.Audio.click();
          self.showCodex(state);
        });
      })(tabs[i]);
    }
  },
  _codexPageHtml: function (state) {
    var tab = this._codexTab;
    if (tab === 'teach') return '<div class="codex-doc">' +
      '<p><b>白天布防</b>：点地面移动，点树/石头/物资箱采集；点右下「建造」打开建筑列表，选建筑后在火光范围内点空地放置。点建筑可升级/切索敌。</p>' +
      '<p><b>诡火与城墙</b>：点中央诡火看站点信息、升级诡火（三选一方向）、用诡石打造环状城墙、管理居民（精进/自愿燃命）。</p>' +
      '<p><b>夜里守城</b>：18:00 夜幕自动降临（提前 2 小时/1 小时/30 分钟提醒），诡物先扑庇护罩，罩破才进营。靠箭塔与护罩迎敌；守满 7 夜通关第一章。</p>' +
      '<p><b>基地</b>：右下基地图点开：进入站点（3D 走动）、居民、添薪、存档、设置。左上时钟看时段，右上小地图点哪镜头去哪。</p></div>';
    if (tab === 'seed') return '<div class="codex-doc">' +
      '<p>🌱 <b>农田种子</b>：建造农田后黎明自动收获木材/粮秣（+9 木），是营地自给的根基。</p>' +
      '<p>🌿 <b>天材地宝</b>（诡草 / 七星草）：祭塔击杀有概率产出，诡火升 7 级必需。</p>' +
      '<p class="codex-soon">更多作物种子（耐寒麦、火纹椒…）尚未实装，后续版本开放。</p></div>';
    if (tab === 'blueprint') {
      var rows = Object.keys(DL.CONFIG.BUILD).filter(function (k) {
        return DL.CONFIG.BUILD[k].blueprint;
      }).map(function (k) {
        var cfg = DL.CONFIG.BUILD[k];
        var got = DL.Base.isBlueprintUnlocked(state, k);
        var bp = DL.CONFIG.BLUEPRINTS[cfg.blueprint];
        return '<p>' + (got ? '📜' : '🔒') + ' <b>' + cfg.name + '</b> · ' +
          (got ? '已解锁，可在建筑列表建造' : '未解锁：' + (bp ? bp.desc : '')) + '</p>';
      }).join('');
      return '<div class="codex-doc">' + (rows || '<p>暂无蓝图建筑。</p>') + '</div>';
    }
    if (tab === 'weapon') return '<div class="codex-doc">' +
      '<p>🦷 <b>犬王獠牙</b>：击杀精英尸犬王·獠掉落的装备。</p>' +
      '<p>🏹 <b>箭塔床弩</b>：自动索敌（最近/精英优先/残血收割），点塔切换。</p>' +
      '<p>⚔️ <b>铸兵坊武器</b>：诡刃→镇诡剑→青冥剑→天道剑，以高级材料+诡石铸造，永久提升领主攻击。</p>' +
      '<p>💥 <b>天道炮</b>：雨季/主城蓝图解锁，天雷大范围溅射，雨季镇潮。</p></div>';
    if (tab === 'tech') {
      var tier = DL.CAMP_TIERS[state.campTier || 1];
      return '<div class="codex-doc">' +
        '<p>🏕 <b>营地等级</b>：' + tier.name + '（扩建营地在建筑列表，孤站→营地→村落→城池→巨城）。</p>' +
        '<p>🔥 <b>诡火方向</b>：每次升级三选一（降炮塔消耗/增强震慑/农作物速熟/护罩坚韧/诡火旺盛/炮塔增伤）。</p>' +
        '<p>🧱 <b>城墙质变</b>：3 级荆棘反甲 · 4 级诡血纹路 · 5 级禁飞（原著）。</p>' +
        '<p>🧘 <b>修行者</b>：问道台黎明招募，炼气→筑基→金丹→元婴，夜里符箓守夜；李青明第5日入队。</p>' +
        '<p>🌧 <b>雨季</b>：第9-11夜首场无尽怪潮，掉落翻倍，资源/异宝/蓝图/材料丰收，之后每14天一场。</p>' +
        '<p>🏯 <b>势力城池</b>：亲至江北主城/夕阳城/平城/丹宗/药王谷赠礼、结盟或攻打。</p></div>';
    }
    return '';
  },
  showCodex: function (state) {
    var e = this.els;
    if (!e.codexOverlay) return;
    this._renderCodexTabs(state);
    var page = document.getElementById('codex-page');
    var isMonster = this._codexTab === 'monster';
    if (page) {
      page.innerHTML = isMonster ? '' : this._codexPageHtml(state);
      page.classList.toggle('hidden', isMonster);
    }
    if (e.codexGrid) e.codexGrid.classList.toggle('hidden', !isMonster);
    if (e.codexDetail) e.codexDetail.classList.toggle('hidden', !isMonster);
    if (!isMonster) { e.codexOverlay.classList.remove('hidden'); return; }
    var codex = (state && state.codex) || {};
    var gotOf = function (c) { return codex[c.type] || (c.alias ? codex[c.alias] : 0) || 0; };
    var unlocked = DL.CODEX.filter(function (c) { return gotOf(c); }).length;
    if (e.codexProgress) e.codexProgress.textContent = '诡物图鉴 ' + unlocked + ' / ' + DL.CODEX.length + '（击杀解锁）';
    var self = this;
    e.codexGrid.innerHTML = DL.CODEX.map(function (c) {
      var got = !!gotOf(c);
      var spr = (DL.MonsterSprites && DL.MonsterSprites[c.type]) || '';
      return '<button class="codex-card' + (got ? '' : ' locked') + (self._codexSel === c.type ? ' sel' : '') + '" data-codex="' + c.type + '">' +
        (spr ? '<img class="ci-img" src="' + spr + '" alt="">' : '<div class="ci">？</div>') +
        '<div class="cn">' + (got ? c.name : '？？？') + '</div>' +
        '<div class="ck">' + c.tier + ' · ' + c.first + '</div></button>';
    }).join('');
    var cards = e.codexGrid.querySelectorAll ? e.codexGrid.querySelectorAll('.codex-card') : [];
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        card.addEventListener('click', function () {
          self._codexSel = card.getAttribute('data-codex');
          self._renderCodexDetail(state);
          var all = e.codexGrid.querySelectorAll('.codex-card');
          for (var j = 0; j < all.length; j++) all[j].classList.toggle('sel', all[j] === card);
        });
      })(cards[i]);
    }
    if (!this._codexSel || !DL.CODEX.some(function (c) { return c.type === self._codexSel; })) {
      var first = DL.CODEX.filter(function (c) { return gotOf(c); })[0];
      this._codexSel = first ? first.type : DL.CODEX[0].type;
    }
    this._renderCodexDetail(state);
    e.codexOverlay.classList.remove('hidden');
  },
  _renderCodexDetail: function (state) {
    var e = this.els;
    if (!e.codexDetail) return;
    var type = this._codexSel || 'walker';
    var c = DL.CODEX.filter(function (x) { return x.type === type; })[0] || DL.CODEX[0];
    var codex = (state && state.codex) || {};
    var got = codex[c.type] || (c.alias ? codex[c.alias] : 0) || 0;
    var spr = (DL.MonsterSprites && DL.MonsterSprites[c.type]) || '';
    if (!got) {
      e.codexDetail.innerHTML = '<div class="cd-wrap">' +
        (spr ? '<img class="cd-img cd-locked" src="' + spr + '" alt="">' : '') +
        '<div class="cd-body"><b class="cd-name">？？？</b>' +
        '<div class="cd-meta">' + c.tier + ' · 首现：' + c.first + '</div>' +
        '<p>还没在夜里遇见它。守住更多夜，击杀后解锁它的来历与打法。</p></div></div>';
      return;
    }
    var stType = DL.CONFIG.ENEMY[c.type] ? c.type : (c.alias || 'walker');
    var st = DL.enemyStats(stType, (state && state.day) || 1);
    e.codexDetail.innerHTML = '<div class="cd-wrap">' +
      (spr ? '<img class="cd-img" src="' + spr + '" alt="' + c.name + '">' : '') +
      '<div class="cd-body"><b class="cd-name">' + c.name + '</b>' +
      '<div class="cd-meta">' + c.tier + ' · 首现：' + c.first + ' · 已击杀 ' + got +
      ' · 血量 ' + st.hp + ' · 速度 ' + Math.round(st.speed) + ' · 攻击 ' + st.dmg +
      ' · 掉落 诡石×' + st.drop +
      (c.type === 'dogking' ? ' + 装备【犬王獠牙】' : '') +
      (c.type === 'boss' ? ' + 玄武炮塔蓝图' : '') + '</div>' +
      '<p><b>来历</b>　' + c.origin + '</p>' +
      '<p><b>习性</b>　' + c.skill + '</p>' +
      '<p><b>打法</b>　' + c.weak + '</p>' +
      '<p class="cd-lore">' + c.lore + '</p></div></div>';
  },
  hideCodex: function () {
    if (this.els && this.els.codexOverlay) this.els.codexOverlay.classList.add('hidden');
  },

  // ---------- 角色事件弹窗 ----------
  // v27 事件背景横幅：按 info.banner 选AI生成图，顶部横幅不遮文字；无图则隐藏
  _setBanner: function (el, key) {
    if (!el) return;
    var src = key && DL.EventBgs ? DL.EventBgs[key] : null;
    if (src) { el.style.backgroundImage = 'url(' + src + ')'; el.style.display = ''; }
    else { el.style.backgroundImage = ''; el.style.display = 'none'; }
  },
  showEvent: function (info, tagText, perkText, options) {
    var e = this.els;
    this._setBanner(e.eventBanner, info.banner);
    e.eventImg.src = info.img || '';
    if (e.eventImg.parentNode && e.eventImg.parentNode.style) {
      e.eventImg.parentNode.style.display = info.img ? '' : 'none'; // 无立绘不留空框/破图
    }
    e.eventTag.textContent = tagText;
    e.eventName.textContent = info.name + ' · ' + info.role;
    e.eventBg.textContent = info.bg;
    e.eventQuote.textContent = info.quote;
    e.eventPerk.textContent = perkText || '';
    var btns = [e.eventOpt1, e.eventOpt2];
    // v27 选项超过2个（如拍卖会三件拍品+只看不拍）动态补按钮，不再截断
    var optBox = e.eventOpt1 && e.eventOpt1.parentNode;
    if (optBox && optBox.querySelectorAll) {
      var olds = optBox.querySelectorAll('[data-opt-extra]');
      for (var oi = 0; oi < olds.length; oi++) olds[oi].remove();
    }
    if (options.length > 2 && optBox && optBox.appendChild && typeof document !== 'undefined') {
      for (var xi = 2; xi < options.length; xi++) {
        var xb = document.createElement('button');
        xb.className = 'opt-btn'; xb.setAttribute('data-opt-extra', '1');
        optBox.appendChild(xb); btns.push(xb);
      }
    }
    for (var i = 0; i < btns.length; i++) {
      (function (btn, opt) {
        if (!opt) { btn.style.display = 'none'; return; }
        btn.style.display = '';
        btn.className = 'opt-btn' + (opt.cls ? ' ' + opt.cls : '') + (opt.lack ? ' lack' : '');
        if (btn.setAttribute) btn.setAttribute('aria-disabled', opt.lack ? 'true' : 'false');
        btn.innerHTML = '<b>' + opt.label + '</b><span>' + (opt.sub || '') + '</span>';
        btn.onclick = opt.onClick;
      })(btns[i], options[i]);
    }
    e.eventOverlay.classList.add('show');
  },

  hideEvent: function () {
    this.els.eventOverlay.classList.remove('show');
  },

  // ---------- 牺牲高光演出 ----------
  showCinematic: function (info, afterText, onClose) {
    var e = this.els, self = this;
    this._cineCb = onClose || null;
    e.cineImg.src = info.img;
    e.cineName.textContent = info.name + ' · ' + info.role;
    e.cineText.textContent = info.highlight;
    e.cineAfter.textContent = afterText || '';
    e.cinematic.classList.remove('show');
    void e.cinematic.offsetWidth;
    e.cinematic.classList.add('show');
    clearTimeout(this._cineTimer);
    this._cineTimer = setTimeout(function () { self.hideCinematic(); }, 6000);
  },

  hideCinematic: function () {
    var e = this.els;
    if (!e.cinematic.classList.contains('show')) return;
    e.cinematic.classList.remove('show');
    clearTimeout(this._cineTimer);
    if (this._cineCb) { var cb = this._cineCb; this._cineCb = null; cb(); }
  },

  // ---------- 通用弹窗（游戏结束 / 通关 / 手册） ----------
  showModal: function (cfg) {
    var e = this.els;
    this._setBanner(e.modalBanner, cfg.banner);
    e.modalKicker.textContent = cfg.kicker || '';
    e.modalTitle.textContent = cfg.title || '';
    e.modalDesc.textContent = cfg.desc || '';
    var html = '';
    var st = cfg.stats || [];
    for (var i = 0; i < st.length; i++) {
      html += '<div class="stat"><span>' + st[i].k + '</span><b>' + st[i].v + '</b></div>';
    }
    e.modalStats.innerHTML = html;
    e.modalPrimary.textContent = cfg.primary.label;
    e.modalPrimary.onclick = function () { DL.UI.unlockAudio(); DL.Audio.click(); cfg.primary.fn(); };
    if (cfg.secondary) {
      e.modalSecondary.classList.remove('hidden');
      e.modalSecondary.textContent = cfg.secondary.label;
      e.modalSecondary.onclick = function () { DL.UI.unlockAudio(); DL.Audio.click(); cfg.secondary.fn(); };
    } else {
      e.modalSecondary.classList.add('hidden');
    }
    var bg = document.getElementById('modal-bg');
    if (bg) {
      bg.className = 'modal-bg' + (cfg.bg ? ' ' + cfg.bg : ' hidden');
      if (cfg.bg === 'gameover') bg.innerHTML = DL.UI._gameoverArt();
    }
    if (e.modalClose) {
      e.modalClose.classList.toggle('hidden', !cfg.closable);
      e.modalClose.onclick = function () { DL.UI.hideModal(); };
    }
    e.modalOverlay.classList.add('show');
  },

  // v10.5 诡火熄灭背景：程序化 SVG（熄灭祭坛/余烬/荒原/残月），零下载
  _gameoverArt: function () {
    var embers = '';
    for (var i = 0; i < 46; i++) {
      var x = (i * 173) % 1000, y = 300 + ((i * 97) % 260), r = 1 + (i % 3);
      embers += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="#ff9a4d" opacity="' + (0.25 + (i % 5) * 0.13) + '"/>';
    }
    return '<svg viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid slice">' +
      '<defs><linearGradient id="go-sky" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#05070f"/><stop offset="0.55" stop-color="#0d1220"/><stop offset="1" stop-color="#1a1410"/></linearGradient>' +
      '<radialGradient id="go-ember" cx="0.5" cy="0.5" r="0.5">' +
      '<stop offset="0" stop-color="#ff8a3d" stop-opacity="0.5"/><stop offset="1" stop-color="#ff8a3d" stop-opacity="0"/></radialGradient></defs>' +
      '<rect width="1000" height="620" fill="url(#go-sky)"/>' +
      '<circle cx="830" cy="92" r="34" fill="#dfe9f5" opacity="0.85"/><circle cx="846" cy="82" r="30" fill="#0a0f1c"/>' +
      '<path d="M0 430 L180 350 L340 415 L520 330 L700 410 L860 345 L1000 420 L1000 620 L0 620 Z" fill="#0a0d14"/>' +
      '<path d="M0 500 L240 445 L470 495 L720 440 L1000 500 L1000 620 L0 620 Z" fill="#07090f"/>' +
      '<ellipse cx="500" cy="520" rx="300" ry="90" fill="url(#go-ember)"/>' +
      // 熄灭的祭坛：石环 + 倒塌的木柴 + 一缕青烟
      '<g fill="#232a36"><ellipse cx="500" cy="535" rx="120" ry="26"/>' +
      '<circle cx="405" cy="528" r="17"/><circle cx="450" cy="545" r="14"/><circle cx="555" cy="545" r="14"/><circle cx="598" cy="526" r="17"/></g>' +
      '<g stroke="#2c2118" stroke-width="13" stroke-linecap="round">' +
      '<line x1="440" y1="540" x2="545" y2="505"/><line x1="565" y1="542" x2="465" y2="508"/><line x1="500" y1="548" x2="505" y2="500"/></g>' +
      '<circle cx="500" cy="522" r="9" fill="#ff7a30" opacity="0.9"/><circle cx="486" cy="530" r="5" fill="#ffb45e"/>' +
      '<path d="M500 500 C 485 460, 520 435, 500 395 C 482 358, 515 330, 502 292" fill="none" stroke="#8fa3ba" stroke-width="7" stroke-linecap="round" opacity="0.35"/>' +
      // 残破箭塔剪影
      '<g fill="#0d1119"><path d="M150 520 L168 400 L182 400 L196 520 Z"/><path d="M128 402 L218 402 L200 372 L146 372 Z"/>' +
      '<path d="M812 525 L826 430 L838 430 L850 525 Z"/><path d="M796 432 L866 432 L850 408 L812 408 Z"/></g>' +
      embers + '</svg>';
  },

  hideModal: function () {
    this.els.modalOverlay.classList.remove('show');
    var bg = document.getElementById('modal-bg');
    if (bg) { bg.className = 'modal-bg hidden'; bg.innerHTML = ''; }
  },

  // ---------- 设置面板 ----------
  showSettings: function () {
    this.refreshSettings();
    if (this.els.settingsOverlay) this.els.settingsOverlay.classList.remove('hidden');
  },
  hideSettings: function () {
    if (this.els.settingsOverlay) this.els.settingsOverlay.classList.add('hidden');
  },
  refreshSettings: function () {
    var e = this.els; if (!e) return;
    var v = DL.Audio.loadSettings();
    if (e.volBgm) e.volBgm.value = Math.round(v.bgm * 100);
    if (e.volSfx) e.volSfx.value = Math.round(v.sfx * 100);
    if (e.volBgmVal) e.volBgmVal.textContent = Math.round(v.bgm * 100) + '%';
    if (e.volSfxVal) e.volSfxVal.textContent = Math.round(v.sfx * 100) + '%';
    if (e.settingsMute) e.settingsMute.textContent = '静音：' + (v.muted ? '开' : '关');
    if (e.btnMute) e.btnMute.textContent = v.muted ? '× 静音' : '♪ 声音';
    if (e.settingsQuality && DL.Quality) e.settingsQuality.textContent = '画质：' + DL.QUALITY[DL.Quality.level()].name;
    if (e.settingsFps && DL.Perf) e.settingsFps.textContent = '帧率显示：' + (DL.Perf.hud() ? '开' : '关');
    if (e.settingsBuild3d && DL.Build3D) e.settingsBuild3d.textContent = '旧版3D建筑：' + (DL.Build3D.isEnabled() ? '开' : '关（纸片风）');
    var d = (DL.Game && DL.Game.readSave) ? DL.Game.readSave() : null;
    if (e.settingsInfo) {
      e.settingsInfo.textContent = d
        ? '存档：第 ' + d.day + ' 夜' + (d.savedAt ? ' · ' + new Date(d.savedAt).toLocaleString() : '')
        : '暂无存档 · 开局后自动存档';
    }
    if (e.settingsContinue) {
      e.settingsContinue.textContent = d ? '继续游戏 · 第' + d.day + '夜' : '继续游戏（无存档）';
      e.settingsContinue.classList.toggle('off', !d);
    }
  },
  // 强制更新：清 SW 缓存 + 注销 SW + 带时间戳重载，绕开一切旧缓存
  forceUpdate: function () {
    var done = function () {
      var u = location.pathname + '?v=' + Date.now();
      if (location.replace) location.replace(u); else location.href = u;
    };
    try {
      var jobs = [];
      if (window.caches && caches.keys) {
        jobs.push(caches.keys().then(function (ks) {
          return Promise.all(ks.map(function (k) { return caches.delete(k); }));
        }));
      }
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.unregister(); }));
        }));
      }
      if (jobs.length && window.Promise) Promise.all(jobs).then(done, done);
      else done();
    } catch (e) { done(); }
  }
};
