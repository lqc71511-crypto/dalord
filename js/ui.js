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
      phase: id('hud-phase'), timer: id('hud-timer'), bar: id('hud-bar'), actionHint: id('action-hint'),
      wood: id('hud-wood'), stone: id('hud-stone'), scrap: id('hud-scrap'),
      core: id('hud-core'), coreFill: id('hud-core-fill'),
      shield: id('hud-shield'), shieldFill: id('hud-shield-fill'), shieldChip: id('shield-chip'),
      team: id('team-row'),
      banner: id('banner'), bannerTitle: id('banner-title'), bannerSub: id('banner-sub'),
      toast: id('toast'), buildHint: id('build-hint'),
      eventOverlay: id('event-overlay'), eventImg: id('event-img'), eventTag: id('event-tag'),
      eventName: id('event-name'), eventBg: id('event-bg'), eventQuote: id('event-quote'),
      eventPerk: id('event-perk'), eventOpt1: id('event-opt1'), eventOpt2: id('event-opt2'),
      cinematic: id('cinematic'), cineImg: id('cine-img'), cineName: id('cine-name'),
      cineText: id('cine-text'), cineAfter: id('cine-after'),
      modalOverlay: id('modal-overlay'), modalKicker: id('modal-kicker'),
      modalTitle: id('modal-title'), modalDesc: id('modal-desc'),
      modalStats: id('modal-stats'), modalPrimary: id('modal-primary'), modalSecondary: id('modal-secondary'),
      btnNight: id('btn-night'), btnMute: id('btn-mute'), btnCamp: id('btn-camp'),
      btnSave: id('btn-save'), btnCancelAction: id('btn-cancel-action')
    };
    var self = this;

    // 建造卡点击 → 交给 Game 处理
    var cards = document.querySelectorAll('.build-card');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        card.addEventListener('click', function () {
          DL.UI.unlockAudio();
          DL.Game.selectBuild(card.getAttribute('data-build'));
        });
      })(cards[i]);
    }
    this.els.btnNight.addEventListener('click', function () {
      DL.UI.unlockAudio();
      DL.Game.requestNight();
    });
    this.els.btnMute.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var m = DL.Audio.toggleMute();
      DL.UI.els.btnMute.textContent = m ? '×' : '♪';
    });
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
    this._set('day', e.day, state.day);
    this._set('wood', e.wood, state.wood);
    this._set('stone', e.stone, state.stone);
    this._set('scrap', e.scrap, state.scrap);

    var day = state.phase === 'day';
    e.phase.textContent = day ? '伪昼 · 布防' : '永夜 · 守城';
    e.phase.className = 'phase-tag ' + (day ? 'day' : 'night');

    var prog;
    if (day) {
      // HUD 显示游戏时钟（06:00–18:00），进度条为白天流逝比例
      this._set('timer', e.timer, DL.Game.formatClock(DL.Game.clockMinutes(state)));
      prog = 1 - state.dayTimer / C.DAY_DURATION;
    } else if (state.wave) {
      // 剩余 = 还没刷出的 + 场上活着的；进度条 = 已击退比例
      var remain = Math.max(0, state.wave.total - state.wave.spawned) + state.enemies.length;
      this._set('timer', e.timer, '诡物剩余 ' + remain + ' / ' + state.wave.total);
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
    e.bar.style.width = Math.max(0, Math.min(100, prog * 100)) + '%';

    // 诡火血条
    var ratio = Math.max(0, state.coreHp / state.coreMax);
    this._set('core', e.core, Math.ceil(state.coreHp) + ' / ' + state.coreMax);
    e.coreFill.style.width = (ratio * 100) + '%';
    e.coreFill.className = ratio < 0.3 ? 'low' : (ratio < 0.6 ? 'mid' : '');

    // 庇护罩血条（诡物先攻罩，罩破才进营）
    if (e.shield && e.shieldFill) {
      var sMax = state.shieldMax || C.SHIELD_MAX_HP;
      var sHp = Math.max(0, state.shieldHp || 0);
      var sRatio = Math.max(0, Math.min(1, sHp / sMax));
      this._set('shield', e.shield, sHp <= 0 ? '已破！' : Math.ceil(sHp) + ' / ' + sMax);
      e.shieldFill.style.width = (sRatio * 100) + '%';
      e.shieldFill.className = sRatio < 0.3 ? 'low' : (sRatio < 0.6 ? 'mid' : '');
      if (e.shieldChip) e.shieldChip.classList.toggle('broken', sHp <= 0);
    }

    this._set('goal', e.goal, '目标：守住 ' + C.VICTORY_DAY + ' 夜');
    this._refreshTeam(state);
    this._refreshBuild(state);
  },

  _set: function (key, el, val) {
    if (this._last[key] === val) return;
    this._last[key] = val;
    el.textContent = val;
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
        '<img src="' + d.img + '" alt="' + d.name + '"><span>' + d.name + '</span></div>';
    }
    for (i = 0; i < state.lost.length; i++) {
      d = DL.Heroes.def(state.lost[i]);
      html += '<div class="team-chip lost"><img src="' + d.img + '" alt="' + d.name + '"><span>✦ ' + d.name + '</span></div>';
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
      var c = DL.Base.cost(state, type);
      var costEl = document.getElementById('cost-' + type);
      // 费用逐项标红：缺哪样一眼看清
      var parts = [];
      if (c.wood) parts.push(state.wood < c.wood ? '<em class="lack">木' + c.wood + '</em>' : '木' + c.wood);
      if (c.stone) parts.push(state.stone < c.stone ? '<em class="lack">石' + c.stone + '</em>' : '石' + c.stone);
      if (c.scrap) parts.push(state.scrap < c.scrap ? '<em class="lack">诡石' + c.scrap + '</em>' : '诡石' + c.scrap);
      var txt = parts.join(' ');
      if (this._last['cost-' + type] !== txt) {
        this._last['cost-' + type] = txt;
        costEl.innerHTML = txt;
      }
      var afford = DL.Base.canAfford(state, c);
      var usable = day && afford;
      if (type !== 'repair' && state.buildings.length >= DL.CONFIG.SLOT_COUNT) usable = false;
      if (type === 'repair' && state.coreHp >= state.coreMax &&
          (state.shieldHp || 0) >= (state.shieldMax || DL.CONFIG.SHIELD_MAX_HP)) usable = false;
      card.classList.toggle('sel', state.buildSel === type);
      card.classList.toggle('off', !usable);
      if (card.setAttribute) card.setAttribute('aria-disabled', usable ? 'false' : 'true');
    }
    // 入夜 / 入城按钮（入城只在白天）；存档夜里置灰（点仍有提示）
    this.els.btnNight.classList.toggle('hidden', !day);
    if (this.els.btnCamp) this.els.btnCamp.classList.toggle('hidden', !day);
    if (this.els.btnSave) this.els.btnSave.classList.toggle('off', !day);
    this.refreshNightBtn(state);
  },

  // 入夜按钮两段确认态：待确认时变红字「确认入夜？」
  refreshNightBtn: function (state) {
    var b = this.els && this.els.btnNight;
    if (!b) return;
    var confirming = !!(state && state.phase === 'day' &&
      state.nightConfirmUntil && Date.now() <= state.nightConfirmUntil);
    var label = confirming ? '确认入夜？' : '入 夜';
    if (this._last.nightLabel !== label) {
      this._last.nightLabel = label;
      b.innerHTML = label + '<small>' + (confirming ? '再点一次' : '空格') + '</small>';
      b.classList.toggle('confirm', confirming);
    }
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
    this._toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1900);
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

  // ---------- 角色事件弹窗 ----------
  showEvent: function (info, tagText, perkText, options) {
    var e = this.els;
    e.eventImg.src = info.img;
    e.eventTag.textContent = tagText;
    e.eventName.textContent = info.name + ' · ' + info.role;
    e.eventBg.textContent = info.bg;
    e.eventQuote.textContent = info.quote;
    e.eventPerk.textContent = perkText || '';
    var btns = [e.eventOpt1, e.eventOpt2];
    for (var i = 0; i < 2; i++) {
      (function (btn, opt) {
        if (!opt) { btn.style.display = 'none'; return; }
        btn.style.display = '';
        btn.className = 'opt-btn' + (opt.cls ? ' ' + opt.cls : '');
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
    e.modalOverlay.classList.add('show');
  },

  hideModal: function () {
    this.els.modalOverlay.classList.remove('show');
  }
};
