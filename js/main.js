// main.js —— 主循环 / 状态机 / 输入（点击移动/采集 + 自由选址建造 + 跟随相机 + 游戏时钟）
window.DL = window.DL || {};

DL.Game = {
  state: null,
  canvas: null,
  ctx: null,
  keys: {},
  lastTime: 0,

  init: function () {
    var self = this;
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.view = { scale: 1, ox: 0, oy: 0, w: DL.CONFIG.WORLD_W, h: DL.CONFIG.WORLD_H };
    this.resizeCanvas();
    window.addEventListener('resize', function () { self.resizeCanvas(); });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () { self.resizeCanvas(); }, 120);
    });
    this.initShell();

    DL.UI.init();
    var btnCamp = document.getElementById('btn-camp');
    if (btnCamp) btnCamp.addEventListener('click', function () {
      DL.UI.unlockAudio();
      self.closePanels();
      self.enterCamp();
    });
    // v10.8 PanelManager：任一时刻只开一个面板（建造列表/基地/建筑信息/图鉴），
    // 点画布空白 / Esc / 入夜 / 进 3D 全部收起，不再三块面板叠屏盖营地。
    var btnBuildOpen = document.getElementById('btn-build-open');
    if (btnBuildOpen) btnBuildOpen.addEventListener('click', function () {
      DL.UI.unlockAudio(); self.togglePanel('build-list');
    });
    var blClose = document.getElementById('build-list-close');
    if (blClose) blClose.addEventListener('click', function () { self.closePanels(); });
    var btnBase = document.getElementById('btn-base');
    if (btnBase) btnBase.addEventListener('click', function () {
      DL.UI.unlockAudio(); self.togglePanel('base-panel');
    });
    var baseClose = document.getElementById('base-close');
    if (baseClose) baseClose.addEventListener('click', function () { self.closePanels(); });
    var btnRes = document.getElementById('btn-base-residents');
    if (btnRes) btnRes.addEventListener('click', function () {
      DL.UI.unlockAudio();
      self.closePanels();
      if (self.state) {
        self.state.selBuilding = 'core';
        self.state._residentOpen = true;
        DL.UI._last.bpSig = '';
        self._focusCamp();
      }
    });
    var btnRepair = document.getElementById('btn-base-repair');
    var btnScout = document.getElementById('btn-scout');
    if (btnScout) btnScout.addEventListener('click', function () { DL.UI.unlockAudio(); self.dispatchScout(); });
    if (btnRepair) btnRepair.addEventListener('click', function () {
      DL.UI.unlockAudio();
      self.closePanels();
      self.selectBuild('repair');
    });
    var btnBaseLand = document.getElementById('btn-base-landscape');
    if (btnBaseLand) btnBaseLand.addEventListener('click', function () { self.enterLandscape(); });
    // 基地小图：用 GPT 画的诡火祭坛素材（内嵌 data URI，零下载）
    var baseThumb = document.getElementById('base-thumb');
    if (baseThumb && DL.Assets && DL.Assets.LIST && DL.Assets.LIST.altar) {
      baseThumb.src = DL.Assets.LIST.altar;
      baseThumb.onload = function () {
        var fb = document.querySelector('.base-thumb-fallback');
        if (fb) fb.style.display = 'none';
      };
    }
    var btnCampExit = document.getElementById('btn-camp-exit');
    if (btnCampExit) btnCampExit.addEventListener('click', function () { DL.UI.unlockAudio(); self.exitCamp(); DL.Audio.click(); });
    this.bindInput();
    this.bindCanvas();

    // 标题界面按钮
    document.getElementById('btn-start').addEventListener('click', function () { self.startGame(); });
    document.getElementById('btn-howto').addEventListener('click', function () { self.showManual(); });
    var btnContinue = document.getElementById('btn-continue');
    if (btnContinue) btnContinue.addEventListener('click', function () { self.continueGame(); });
    var btnSave = document.getElementById('btn-save');
    if (btnSave) btnSave.addEventListener('click', function () { DL.UI.unlockAudio(); self.manualSave(); });
    var btnCancelAction = document.getElementById('btn-cancel-action');
    if (btnCancelAction) btnCancelAction.addEventListener('click', function () { DL.UI.unlockAudio(); self.cancelAction(true); });
    var nt = document.getElementById('night-transition');
    if (nt) nt.addEventListener('click', function () { self.skipNightTransition(); });
    var btnUi = document.getElementById('btn-ui-toggle');
    if (btnUi) btnUi.addEventListener('click', function () { DL.UI.unlockAudio(); self.toggleUi(); });
    // v7 沉浸模式：隐藏 HUD/底栏，专心看建筑与画面
    var btnIm = document.getElementById('btn-immersive');
    if (btnIm) btnIm.addEventListener('click', function () { DL.UI.unlockAudio(); self.toggleImmersive(); });
    var bpClose = document.getElementById('bp-close');
    if (bpClose) bpClose.addEventListener('click', function () { self.closePanels(); });
    var bpUp = document.getElementById('bp-upgrade');
    if (bpUp) bpUp.addEventListener('click', function () {
      DL.UI.unlockAudio();
      if (self.state && self.state.selBuilding && self.state.selBuilding !== 'core') {
        var _sb = self.state.selBuilding;
        if (_sb.constructing) { DL.Base.accelerate(self.state, _sb); DL.UI._last.bpSig = ''; }
        else DL.Base.upgrade(self.state, _sb);
      }
    });
    var bpTarget = document.getElementById('bp-target');
    if (bpTarget) bpTarget.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var b = self.state && self.state.selBuilding;
      if (b && b !== 'core') {
        var modes = ['near', 'elite', 'low'];
        b.targetMode = modes[(modes.indexOf(b.targetMode || 'near') + 1) % 3];
        DL.Audio.click();
        DL.UI.toast(self.state, '索敌切换：' + { near: '最近', elite: '精英优先', low: '残血收割' }[b.targetMode]);
      }
    });
    var bpAction = document.getElementById('bp-action');
    if (bpAction) bpAction.addEventListener('click', function () {
      DL.UI.unlockAudio();
      var s = self.state, b = s && s.selBuilding;
      if (!s || !b || b === 'core') return;
      if (b.type === 'forge' && DL.V30) DL.V30.forgeWeapon(s);
      else if (b.type === 'xiulian') DL.UI.toast(s, '问道台：黎明自动招募修行者（耗粮6），夜里符箓守夜');
      else if (b.type === 'tiandao') DL.UI.toast(s, '天道炮：射程370 · 大范围天雷溅射 · 雨季镇潮');
      DL.UI._last.bpSig = '';
    });
    // v10.4 诡火面板：诡火升级 / 城墙建造升级 / 添薪 / 升级方向三选一
    var coreAct = document.getElementById('bp-core-actions');
    if (coreAct) coreAct.addEventListener('click', function (ev) {
      var t = ev.target;
      while (t && t !== coreAct && !(t.getAttribute && t.getAttribute('data-core'))) t = t.parentNode;
      if (!t || !t.getAttribute) return;
      var act = t.getAttribute('data-core');
      if (!self.state) return;
      DL.UI.unlockAudio();
      var s = self.state;
      if (act === 'fire') DL.Base.upgradeFire(s);
      else if (act === 'wall') DL.Base.buildOrUpgradeWall(s);
      else if (act === 'repair') DL.Base.repairCore(s);
      else if (act.indexOf('dir:') === 0) DL.Base.chooseFireDir(s, act.slice(4));
      else if (act === 'residents') { s._residentOpen = !s._residentOpen; s._sacrificeConfirm = null; DL.Audio.click(); }
      else if (act.indexOf('strengthen:') === 0) {
        var sid = act.slice(11), sd = DL.Heroes.def(sid);
        if (DL.Heroes.strengthen(s, sid)) { DL.Audio.dawn(); DL.UI.toast(s, sd.name + ' 精进完成：' + sd.t2Text); }
        else { DL.Audio.deny(); DL.UI.toast(s, '材料不足，精进需要 15 木 / 15 石'); }
      }
      else if (act.indexOf('sacrifice-yes:') === 0) {
        var hid = act.slice(14), hd = DL.Heroes.def(hid);
        s._sacrificeConfirm = null;
        if (DL.Heroes.sacrifice(s, hid)) {
          s.cinematic = true; DL.Audio.hero();
          DL.UI.showCinematic(hd, '—— 燃命于第 ' + s.day + ' 夜，火光里有他的名字。', function () {
            s.cinematic = false; DL.UI.toast(s, '诡火上限 +25，全体伤害 +8');
          });
        }
      }
      else if (act.indexOf('sacrifice:') === 0) { s._sacrificeConfirm = act.slice(10); DL.Audio.click(); }
      else if (act === 'sacrifice-no') { s._sacrificeConfirm = null; DL.Audio.click(); }
      DL.UI._last.bpSig = '';
    });
    var phaseTag = document.getElementById('hud-phase');
    if (phaseTag) phaseTag.addEventListener('click', function () {
      if (!self.state) return;
      var w = self.state.weather;
      var dl = DL.Daylight ? DL.Daylight.forState(self.state) : null;
      DL.UI.toast(self.state, (dl ? dl.label + ' · ' : '') + (w ? w.icon + ' ' + w.name + '：' + w.desc : '天色无异'));
    });
    var btnCodex = document.getElementById('btn-codex');
    if (btnCodex) btnCodex.addEventListener('click', function () {
      DL.UI.unlockAudio(); DL.Audio.click();
      self.closePanels();
      if (self.state) DL.UI.showCodex(self.state);
    });
    var codexClose = document.getElementById('codex-close');
    if (codexClose) codexClose.addEventListener('click', function () { DL.UI.hideCodex(); });
    var btnZoom = document.getElementById('btn-zoom-reset');
    if (btnZoom) btnZoom.addEventListener('click', function () { DL.UI.unlockAudio(); self.resetCamera(); DL.Audio.click(); });
    // v8 小地图点击跳转：把点击位置换算成世界坐标，镜头平滑移过去
    var mmWrap = document.getElementById('minimap-wrap');
    var mm = document.getElementById('minimap');
    if (mmWrap && mm) mmWrap.addEventListener('click', function (ev) {
      if (!self.state || self.state.view === '3d') return;
      DL.UI.unlockAudio();
      // v24.1 渐进披露：默认收小图标，点开地区图；展开时点右上角 × 收起，其余区域点击跳镜头
      if (mmWrap.classList.contains('mm-collapsed')) { mmWrap.classList.remove('mm-collapsed'); DL.Audio.click(); return; }
      var wr = mmWrap.getBoundingClientRect();
      if (ev.clientX > wr.right - 28 && ev.clientY < wr.top + 28) { mmWrap.classList.add('mm-collapsed'); DL.Audio.click(); return; }
      var rect = mm.getBoundingClientRect();
      var fx = (ev.clientX - rect.left) / rect.width;
      var fy = (ev.clientY - rect.top) / rect.height;
      var C = DL.CONFIG;
      var wx = fx * C.WORLD_W, wy = fy * C.WORLD_H;
      if (!DL.Map.isRevealed(self.state, wx, wy)) { DL.UI.toast(self.state, '那片荒原还在迷雾里 · 点燃站点或派斥候探索'); return; }
      var v = self.view, sc = v.baseCssScale * self.camZoom;
      // v10.6 平滑滑过去，不瞬移、不乱滑动；停留 6 秒再回跟随
      var _mp = DL.Iso.project(wx, wy);
      self._camTween = { ox: v.w / 2 - _mp.x * sc, oy: v.h / 2 - _mp.y * sc };
      self.camFollowPause = 6;
      DL.Audio.click();
    });
    this.refreshSaveUI();
    this.bindTitleMusic();

    // 最佳记录
    var best = 0;
    try { best = +(localStorage.getItem('dl_best_day') || 0); } catch (e) {}
    var bestEl = document.getElementById('title-best');
    if (bestEl) bestEl.textContent = best > 0 ? '最佳记录：守住第 ' + best + ' 夜' : '尚无记录 · 火还未点亮';

    // 预加载素材后再启动渲染循环
    DL.Assets.load(function () {
      self.lastTime = performance.now();
      requestAnimationFrame(function (t) { self.loop(t); });
      // 开发/测试用：URL 带 ?play 直接进游戏，可叠加 &night / &event 截图
      if (/[?&]play\b/.test(location.search)) {
        self.startGame();
        if (/[?&]build\b/.test(location.search)) {
          self.state.wood = 300; self.state.stone = 300; self.state.scrap = 100;
          DL.Base.build(self.state, 'tower', 0);
          DL.Base.build(self.state, 'tower', 2);
          DL.Base.build(self.state, 'wall', 4);
          DL.Base.build(self.state, 'gen', 6);
          DL.Base.build(self.state, 'wall', 1);
        }
        if (/[?&]night\b/.test(location.search)) self.beginNight();
        if (/[?&]event\b/.test(location.search)) { self.state.day = 2; self.maybeShowEvent(); }
        if (/[?&]camp\b/.test(location.search)) self.enterCamp();
      }
    });
  },

  // 首页音乐：浏览器不许自动播放，标题页首次点击/触摸后播白天 BGM
  titleMusic: function () {
    var ts = document.getElementById('title-screen');
    if (ts && ts.classList && ts.classList.contains('hidden')) return false;
    DL.Audio.init();
    DL.Audio.resume();
    DL.Audio.setMusicMode('day');
    return true;
  },
  bindTitleMusic: function () {
    var self = this;
    var ts = document.getElementById('title-screen');
    if (!ts || !ts.addEventListener) return;
    var kick = function () { self.titleMusic(); };
    ts.addEventListener('pointerdown', kick);
    ts.addEventListener('click', kick);
    ts.addEventListener('touchstart', kick, { passive: true });
  },

  // ---------- 2D 相机：双指缩放 + 拖动平移（v4.4） ----------
  // camZoom 相对基础适配倍率；camOx/camOy 是世界原点的 CSS 像素偏移。
  // view.cssScale/cssOx/cssOy 始终是「有效变换」，点击换算与渲染共用，
  // 缩放/平移后点树、点槽位坐标自动正确。
  camZoom: 1, camOx: null, camOy: null,
  CAM_MIN_ZOOM: 0.7, CAM_MAX_ZOOM: 2.6,
  // v8 大地图：镜头跟随玩家。玩家手动平移/缩放后暂时脱离跟随，几秒后自动回跟。
  camFollow: true, camFollowPause: 0,

  // 让镜头平滑跟随玩家（每帧调用）；只在没有手动手势且未暂停时生效
  followPlayer: function (dt) {
    var s = this.state, v = this.view;
    if (!s || !v || !v.baseCssScale || s.view === '3d') return;
    if (this._camTween) {
      var kt = Math.min(1, dt * 4.5);
      this.camOx += (this._camTween.ox - this.camOx) * kt;
      this.camOy += (this._camTween.oy - this.camOy) * kt;
      if (Math.abs(this._camTween.ox - this.camOx) < 1.5 &&
          Math.abs(this._camTween.oy - this.camOy) < 1.5) this._camTween = null;
      this._clampCamera();
      if (this.camFollowPause > 0) this.camFollowPause -= dt;
      return;
    }
    if (!this.camFollow) return;
    if (this.camFollowPause > 0) { this.camFollowPause -= dt; return; }
    var sc = v.baseCssScale * this.camZoom;
    var _ip = DL.Iso.project(s.player.x, s.player.y);
    var targetOx = v.w / 2 - _ip.x * sc;
    var targetOy = v.h / 2 - _ip.y * sc;
    var k = Math.min(1, dt * 5.5);   // 平滑系数：跟得上又不生硬
    this.camOx += (targetOx - this.camOx) * k;
    this.camOy += (targetOy - this.camOy) * k;
    this._clampCamera();
  },

  // 恢复跟随玩家（双击/按钮/点击地面移动时）
  resumeFollow: function () {
    this.camFollow = true;
    this.camFollowPause = 0;
  },

  // v9.1 选卡建造时把镜头拉回营地：站点传送后玩家可能离诡火上千世界单位，
  // 而可建环固定在 CORE_X/CORE_Y，不拉回来就完全看不见、点不到。
  _focusCamp: function () {
    var v = this.view, C = DL.CONFIG;
    if (!v || !v.baseCssScale) return;
    var sc = v.baseCssScale * this.camZoom;
    this.camFollow = true;
    this.camFollowPause = 999;   // 选卡期间锁定营地镜头（cancelBuild 后由 resumeFollow 恢复）
    var _cp = DL.Iso.project(C.CORE_X, C.CORE_Y);
    this.camOx = v.w / 2 - _cp.x * sc;
    this.camOy = v.h / 2 - _cp.y * sc;
    this._clampCamera();
  },

  // 立即把镜头对准玩家（进游戏/读档时用，避免从世界左上角开始）
  snapCameraToPlayer: function () {
    var s = this.state, v = this.view;
    if (!s || !v || !v.baseCssScale) return;
    var sc = v.baseCssScale * this.camZoom;
    var _sp = DL.Iso.project(s.player.x, s.player.y);
    this.camOx = v.w / 2 - _sp.x * sc;
    this.camOy = v.h / 2 - _sp.y * sc;
    this._clampCamera();
  },

  _clampCamera: function () {
    var v = this.view, C = DL.CONFIG;
    if (!v || !v.w) return;
    var s = v.baseCssScale * this.camZoom;
    var bd = DL.Iso.bounds(C.WORLD_W, C.WORLD_H);
    var ww = (bd.maxX - bd.minX) * s, wh = (bd.maxY - bd.minY) * s;
    this.camOx = ww <= v.w ? (v.w - ww) / 2 - bd.minX * s : Math.max(v.w - bd.maxX * s, Math.min(-bd.minX * s, this.camOx));
    this.camOy = wh <= v.h ? (v.h - wh) / 2 - bd.minY * s : Math.max(v.h - bd.maxY * s, Math.min(-bd.minY * s, this.camOy));
    v.cssScale = s; v.cssOx = this.camOx; v.cssOy = this.camOy;
    v.scale = s * v.dpr; v.ox = this.camOx * v.dpr; v.oy = this.camOy * v.dpr;
    var zb = document.getElementById('btn-zoom-reset');
    if (zb && zb.classList) zb.classList.toggle('hidden', Math.abs(this.camZoom - 1) < 0.02);
  },

  // 以舞台本地坐标 anchor 为中心缩放（捏合中点/滚轮位置不动）
  setCameraZoom: function (zoom, anchor) {
    var v = this.view;
    if (!v || !v.baseCssScale) return this.camZoom;
    zoom = Math.max(this.CAM_MIN_ZOOM, Math.min(this.CAM_MAX_ZOOM, zoom));
    var a = anchor || { x: v.w / 2, y: v.h / 2 };
    var _w = this.screenToWorld(a.x, a.y);
    var _ip2 = DL.Iso.project(_w.x, _w.y);
    this.camZoom = zoom;
    var s = v.baseCssScale * zoom;
    this.camOx = a.x - _ip2.x * s;
    this.camOy = a.y - _ip2.y * s;
    this.camFollowPause = 3.2;   // 手动缩放后暂停跟随
    this._clampCamera();
    return this.camZoom;
  },

  panCamera: function (dx, dy) {
    if (!this.view || !this.view.baseCssScale) return;
    this.camOx += dx; this.camOy += dy;
    this.camFollowPause = 3.2;   // 手动平移后暂停跟随 3.2 秒
    this._clampCamera();
  },

  resetCamera: function () {
    this.camZoom = 1;
    this.resumeFollow();   // v8 回到玩家并恢复跟随
    if (this.view && this.view.baseCssScale && this.state) {
      var sc = this.view.baseCssScale;
      var _rp = DL.Iso.project(this.state.player.x, this.state.player.y);
      this.camOx = this.view.w / 2 - _rp.x * sc;
      this.camOy = this.view.h / 2 - _rp.y * sc;
      this._clampCamera();
    }
  },

  // 舞台本地坐标 → 世界坐标（点击/测试共用）
  screenToWorld: function (x, y) {
    var v = this.view;
    return DL.Iso.inverse((x - v.cssOx) / v.cssScale, (y - v.cssOy) / v.cssScale);
  },

  // ---------- 画布适配：横版铺满全屏（cover 裁上下），竖版完整显示（contain） ----------
  resizeCanvas: function () {
    var stage = document.getElementById('stage');
    var w = (stage && stage.clientWidth) || window.innerWidth;
    var h = (stage && stage.clientHeight) || window.innerHeight;
    if (!w || !h) return;
    var dpr = DL.Quality ? DL.Quality.dpr() : Math.min(window.devicePixelRatio || 1, 2); // 终极画质：2D 超采样
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    var C = DL.CONFIG;
    // v8 真·大地图：相机不再 fit 整个世界，而是按 VIEW_SPAN_W 只显示局部视野，
    // 一屏约 1560 世界单位宽，玩家/建筑变得清晰，镜头跟随玩家滚动探索（饥荒/星露谷式）。
    var spanW = C.VIEW_SPAN_W || 1560;
    var scale = w / spanW;
    var baseOx = (w - C.WORLD_W * scale) / 2;
    var baseOy = (h - C.WORLD_H * scale) / 2;
    // 尺寸变化（旋转/横屏切换）时保留缩放倍率与画面中心的世界点
    var center = null;
    if (this.view && this.view.cssScale && this.camOx !== null) {
      center = this.screenToWorld(this.view.w / 2, this.view.h / 2);
    }
    this.view = {
      baseCssScale: scale, baseCssOx: baseOx, baseCssOy: baseOy, dpr: dpr,
      scale: scale * dpr, ox: baseOx * dpr, oy: baseOy * dpr,
      cssScale: scale, cssOx: baseOx, cssOy: baseOy,
      w: w, h: h
    };
    if (center) {
      var s = scale * this.camZoom;
      var _cip = DL.Iso.project(center.x, center.y);
      this.camOx = w / 2 - _cip.x * s;
      this.camOy = h / 2 - _cip.y * s;
    } else {
      this.camOx = baseOx; this.camOy = baseOy;
    }
    this._clampCamera();
    if (DL.Camp3D && this.state && this.state.view === '3d') DL.Camp3D.resize();
  },

  // ---------- 横屏模式开关 / 全屏 / PWA 外壳 ----------
  // manifest orientation:landscape 保留（已安装 PWA/安卓生效），但 iPhone
  // Safari 忽略它、也没有元素全屏与 orientation.lock。兜底：CSS 旋转模式——
  // 竖屏时把 #app rotate(90deg) 且宽高互换（100dvh × 100dvw），不用转手机
  // 画面就是横版；按钮即开关，可在 CSS 横屏 / 正常之间切换。
  // 坐标换算：旋转后屏幕增量 (dx,dy) 对应本地增量 (dy,-dx)；
  // 元素内本地偏移 = (clientY-rect.top, rect.width-(clientX-rect.left))。
  cssLandscape: false,

  isCssLandscape: function () {
    return !!(document.body && document.body.classList.contains('css-landscape'));
  },
  localDelta: function (dx, dy) {
    return this.isCssLandscape() ? { dx: dy, dy: -dx } : { dx: dx, dy: dy };
  },
  localOffset: function (clientX, clientY, rect, elW, elH) {
    // rect 是变换后（旋转+缩小94.5%）的包围盒，要按元素本地尺寸还原，
    // 否则画面缩小后点击坐标整体偏小。
    if (this.isCssLandscape()) {
      var sx = elW && rect.height ? elW / rect.height : 1;
      var sy = elH && rect.width ? elH / rect.width : 1;
      return { x: (clientY - rect.top) * sx, y: (rect.width - (clientX - rect.left)) * sy };
    }
    var fx = elW && rect.width ? elW / rect.width : 1;
    var fy = elH && rect.height ? elH / rect.height : 1;
    return { x: (clientX - rect.left) * fx, y: (clientY - rect.top) * fy };
  },

  setCssLandscape: function (on) {
    this.cssLandscape = !!on;
    if (document.body) document.body.classList.toggle('css-landscape', !!on);
    // 标题页 + 游戏内两个横屏按钮文字同步
    ['btn-landscape', 'btn-landscape-game'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.textContent = on ? '↻ 退出横屏' : '↻ 横屏游玩';
    });
    try { localStorage.setItem('dl_css_landscape', on ? '1' : '0'); } catch (e) {}
    var self = this;
    setTimeout(function () {
      self.resizeCanvas();
      if (DL.Camp3D && self.state && self.state.view === '3d') DL.Camp3D.resize();
    }, 60);
  },

  enterLandscape: function () {
    var self = this;
    // 已在 CSS 横屏：再点即切回正常（开关）
    if (this.isCssLandscape()) { this.setCssLandscape(false); return Promise.resolve(); }
    var hint = document.getElementById('pwa-hint');
    function showHint(text) {
      if (hint) { hint.textContent = text; hint.classList.remove('hidden'); }
      if (self.state && DL.UI && DL.UI.toast) DL.UI.toast(self.state, text);
    }
    var nav = window.navigator || {};
    var isIOS = /iPhone|iPad|iPod/.test(nav.userAgent || '');
    // 已是真横屏：不用旋转，只提示可全屏/加主屏幕
    if (window.innerWidth > window.innerHeight) {
      showHint(isIOS ? '已是横屏 · Safari 分享 →「添加到主屏幕」可全屏玩' : '已是横屏 · 开始游戏');
      return Promise.resolve();
    }
    var el = document.documentElement;
    var reqFs = el && (el.requestFullscreen || el.webkitRequestFullscreen);
    var orient = (window.screen && window.screen.orientation) || null;
    function tryLock() {
      if (orient && orient.lock) {
        return orient.lock('landscape').then(function () {
          showHint('已横屏锁定 · 开始游戏');
          self.resizeCanvas();
        });
      }
      return Promise.reject(new Error('orientation lock unsupported'));
    }
    var chain;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      chain = tryLock();
    } else if (reqFs) {
      try {
        var r = reqFs.call(el);
        chain = (r && r.then ? r : Promise.resolve()).then(tryLock);
      } catch (e) { chain = Promise.reject(e); }
    } else {
      chain = Promise.reject(new Error('fullscreen unsupported'));
    }
    return chain.catch(function () {
      // iPhone Safari 等锁不了：自动切 CSS 旋转横屏，不用转手机
      self.setCssLandscape(true);
      showHint('横屏模式已开 · 不用转手机，再点「退出横屏」切回');
    });
  },

  initShell: function () {
    var self = this;
    // 横屏按钮常显：标题页 + 游戏内各一个（游戏内右下，底栏上方）
    ['btn-landscape', 'btn-landscape-game'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () { self.enterLandscape(); });
    });
    var nav = window.navigator || {};
    var standalone = nav.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    var isIOS = /iPhone|iPad|iPod/.test(nav.userAgent || '');
    var hint = document.getElementById('pwa-hint');
    if (hint && isIOS && !standalone) hint.classList.remove('hidden');
    // 恢复上次的横屏模式（仅竖屏时；真横屏不叠加旋转）
    try {
      if (localStorage.getItem('dl_css_landscape') === '1' &&
          window.innerWidth && window.innerWidth < window.innerHeight) {
        this.setCssLandscape(true);
      }
    } catch (e) {}
    // 用户把手机真转成横屏时自动退出 CSS 旋转，避免画面被转两次
    window.addEventListener('resize', function () {
      if (self.isCssLandscape() && window.innerWidth > window.innerHeight) {
        self.setCssLandscape(false);
      }
    });
    // v13 pagehide 自动存档：切后台/关页面不丢进度（白天才存，夜里不打断结算）
    try { window.addEventListener('pagehide', function () {
      if (self.state && self.state.phase === 'day') self.saveGame(true);
    }); } catch (e) {}
    // PWA 离线缓存（仅 https / localhost；单文件版自动跳过）
    try {
      if ('serviceWorker' in nav && /^https?:$/.test(location.protocol)) {
        // updateViaCache:'none' 绕 HTTP 缓存查新版；新 SW 激活后会导航刷新旧页面
        nav.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
          if (reg && reg.update) reg.update().catch(function () {});
        }).catch(function () {});
      }
    } catch (e) {}
  },

  // ---------- 开局 / 存档 ----------
  // localStorage 自动存档：天亮（每天结束）自动存，手动按钮随时存（白天）。
  // 存：天数、资源、建筑、同伴、核心血量等；读档回到当天白天布防。
  SAVE_KEY: 'dl_save_v1',

  SAVE_BACKUP_KEY: 'dl_save_v1_backup',
  _sanitizeSave: function (d) { // v13 存档清洗：数值钳制，脏档不崩
    if (!d || d.v !== 1) return null;
    var num = function (v, lo, hi, def) { v = +v; return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def; };
    d.day = Math.round(num(d.day, 1, 999, 1));
    ['wood','stone','scrap','food','treasure','kills','explored','popBonus','factionsDefeated','factionAnger'].forEach(function (k) { d[k] = Math.round(num(d[k], 0, 999999, k === 'food' ? 24 : 0)); });
    d.coreMax = num(d.coreMax, 10, 100000, DL.CONFIG.CORE_MAX_HP);
    d.coreHp = num(d.coreHp, 1, d.coreMax, d.coreMax);
    d.shieldMax = num(d.shieldMax, 0, 100000, DL.CONFIG.SHIELD_MAX_HP);
    d.shieldHp = num(d.shieldHp, 0, d.shieldMax, d.shieldMax);
    ['buildings','heroes','lost','sites','fireDirs','blueprintsOwned','equipment'].forEach(function (k) { if (!Array.isArray(d[k])) d[k] = []; });
    d.buildings = d.buildings.filter(function (b) { return b && typeof b === 'object' && b.type; });
    d.sites = d.sites.filter(function (x) { return x && typeof x === 'object' && x.kind; });
    d.heroes = d.heroes.filter(function (x) { return x && typeof x === 'object'; });
    if (!d.materials || typeof d.materials !== 'object' || Array.isArray(d.materials)) d.materials = {};
        return d;
  },
  readSave: function () {
    var keys = [this.SAVE_KEY, this.SAVE_BACKUP_KEY]; // 主档坏了回退备份槽
    for (var i = 0; i < keys.length; i++) {
      try {
        var raw = localStorage.getItem(keys[i]);
        if (!raw) continue;
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed._sum === 'number') { // 校验和不符视为坏档，回退备份
          var expect = parsed._sum; delete parsed._sum;
          var body = JSON.stringify(parsed), sum = 0;
          for (var ci = 0; ci < body.length; ci++) sum = (sum * 31 + body.charCodeAt(ci)) >>> 0;
          if (sum !== expect) continue;
        }
        var d = this._sanitizeSave(parsed);
        if (d) return d;
      } catch (e) {}
    }
    return null;
  },

  refreshSaveUI: function () {
    var btn = document.getElementById('btn-continue');
    if (!btn) return;
    var d = this.readSave();
    if (d) {
      btn.textContent = '继续游戏 · 第' + d.day + '夜';
      btn.classList.remove('hidden');
    } else {
      btn.classList.add('hidden');
    }
  },

  saveGame: function (silent) {
    var s = this.state;
    if (!s || s.phase === 'gameover') return false;
    var d = {
      v: 1, mapVersion: 15, savedAt: Date.now(),
      day: s.day, wood: s.wood, stone: s.stone, scrap: s.scrap, food: s.food || 0,
      coreHp: Math.ceil(s.coreHp), coreMax: s.coreMax,
      shieldHp: Math.ceil(s.shieldHp || 0), shieldMax: s.shieldMax || DL.CONFIG.SHIELD_MAX_HP,
      freeBuild: !!s.freeBuild,
      buildings: s.buildings.map(function (b) { return { type: b.type, slot: b.slot, x: Math.round(b.x), y: Math.round(b.y), hp: Math.ceil(b.hp), level: b.level || 1, targetMode: b.targetMode || 'near', wallSeg: (typeof b.wallSeg === 'number' ? b.wallSeg : null), constructing: !!b.constructing, buildLeft: b.buildLeft || 0, buildTotal: b.buildTotal || 0 }; }),
      // v9 蓝图 / 站点传送进度
      blueprints: s.blueprints || {}, blueprintsOwned: s.blueprintsOwned || [], factionsDefeated: s.factionsDefeated || 0, factionAnger: s.factionAnger || 0, auctionDay: s._auctionDay || 0, auctionUnlocked: !!s.auctionUnlocked, stations: s.stations || {}, currentStation: s.currentStation || 's71', scout: s.scout || null, mount: s.mount || 'walk', seeds: s.seeds || {},
      blessingPending: !!s.blessingPending,
      worldSeed: s.worldSeed, campTier: s.campTier || 1, codex: s.codex || {},
      fireLv: s.fireLv || 1, wallLv: s.wallLv || 0, wallHp: Math.ceil(s.wallHp || 0),
      wallMaxHp: s.wallMaxHp || 0, fireDirs: s.fireDirs || [],
      fireChoicePending: s.fireChoicePending || null, treasure: s.treasure || 0,
      weatherKind: s.weather ? s.weather.kind : 'clear',
      heroes: s.heroes.map(function (h) { return { id: h.id, strengthened: !!h.strengthened }; }),
      lost: s.lost.slice(), dmgBonus: s.dmgBonus, materials: s.materials || {}, equipment: s.equipment || [], towerDmgBonus: s.towerDmgBonus || 0,
      kills: s.kills,
      visitor: s.visitor ? {
        name: s.visitor.name, isImpostor: s.visitor.isImpostor,
        flaw: s.visitor.flaw, asked: s.visitor.asked, resolved: s.visitor.resolved,
        kept: !!s.visitor.kept, x: s.visitor.x, y: s.visitor.y, seed: s.visitor.seed
      } : null,
      victoryShown: !!s.victoryShown,
      fuelDay: s._fuelDay || 0, fuelStatus: s.fuelStatus || null,
      // v7 探索/章节进度
      chapter: s.chapter || 0, explored: s.explored || 0, popBonus: s.popBonus || 0,
      cultivators: (s.cultivators || []).map(function(c){return {name:c.name,realm:c.realm||0,xp:c.xp||0};}),
      factions: s.factions || {}, storyFlags: s.storyFlags || {}, weaponLv: s.weaponLv || 0,
      rainKills: s.rainKills || 0, rainNightsSurvived: s.rainNightsSurvived || 0, factionWins: s.factionWins || 0,
      liJoined: !!(s.li && s.li.joined),
      sites: (s.sites || []).map(function (site) {
        return { type: site.type, x: Math.round(site.x), y: Math.round(site.y), done: !!site.done, pulse: site.pulse || 0, wallHp: (site.wallHp != null ? Math.round(site.wallHp) : null) };
      }),
      playerHp: Math.ceil(s.player.hp),
      dayTimer: Math.max(0, s.dayTimer), playerX: Math.round(s.player.x), playerY: Math.round(s.player.y)
    };
    try { // v13 双槽+校验和：旧主档挪备份，新档带 checksum
      var body = JSON.stringify(d), sum = 0;
      for (var ci = 0; ci < body.length; ci++) sum = (sum * 31 + body.charCodeAt(ci)) >>> 0;
      d._sum = sum;
      var prev = localStorage.getItem(this.SAVE_KEY);
      if (prev) localStorage.setItem(this.SAVE_BACKUP_KEY, prev);
      localStorage.setItem(this.SAVE_KEY, JSON.stringify(d));
    } catch (e) { return false; }
    this.refreshSaveUI();
    if (!silent) DL.UI.toast(s, '已存档 · 第 ' + s.day + ' 夜');
    return true;
  },

  manualSave: function () {
    var s = this.state;
    if (!s) return;
    if (s.phase !== 'day' || s.eventOpen || s.cinematic || this.nightTransition) {
      DL.UI.toast(s, '夜里不能存档 · 天亮会自动存');
      return;
    }
    if (this.saveGame(false)) DL.Audio.click();
  },

  applySave: function (d) {
    // v15 地图迁移：旧核心(2400,1400)→新核心(2050,860)，坐标实体整体平移，营地布局不变
    if (!d.mapVersion || d.mapVersion < 15) {
      var dx = -350, dy = -540;
      (d.buildings || []).forEach(function (b) { if (typeof b.x === 'number') { b.x += dx; b.y += dy; } });
      (d.sites || []).forEach(function (x) { if (typeof x.x === 'number') { x.x += dx; x.y += dy; } });
      if (typeof d.playerX === 'number') { d.playerX += dx; d.playerY += dy; }
      if (d.visitor && typeof d.visitor.x === 'number') { d.visitor.x += dx; d.visitor.y += dy; }
      if (d.scout && typeof d.scout.x === 'number') { d.scout.x += dx; d.scout.y += dy; }
      d.mapVersion = 15;
    }
    this.resetState();
    var s = this.state, C = DL.CONFIG;
    s.day = d.day; s.wood = d.wood | 0; s.stone = d.stone | 0; s.scrap = d.scrap | 0; s.food = (typeof d.food === 'number' ? d.food : 24);
    s.coreMax = d.coreMax || C.CORE_MAX_HP;
    s.coreHp = Math.max(1, Math.min(s.coreMax, d.coreHp || s.coreMax));
    s.shieldMax = d.shieldMax || C.SHIELD_MAX_HP;
    s.shieldHp = Math.max(0, Math.min(s.shieldMax,
      typeof d.shieldHp === 'number' ? d.shieldHp : s.shieldMax));
    s.heroes = (d.heroes || []).filter(function (h) { return DL.Heroes.def(h.id); })
      .map(function (h) { return { id: h.id, strengthened: !!h.strengthened }; });
    s.lost = (d.lost || []).filter(function (id) { return DL.Heroes.def(id); });
    s.dmgBonus = d.dmgBonus || 0;
    s.materials = (d.materials && typeof d.materials === 'object') ? d.materials : {};
    s.equipment = Array.isArray(d.equipment) ? d.equipment : [];
    s.towerDmgBonus = d.towerDmgBonus || 0;
    s.kills = d.kills || 0;
    s.visitor = d.visitor ? JSON.parse(JSON.stringify(d.visitor)) : null;
    if (d.worldSeed) s.worldSeed = d.worldSeed;
    s.campTier = Math.max(1, Math.min(5, d.campTier || 1));
    // v10.4 诡火/环墙（旧档无字段 → 诡火1级、无环墙；旧城墙段建筑保留原样）
    s.fireLv = Math.max(1, Math.min(DL.FIRE.MAX_LV, d.fireLv || 1));
    s.wallLv = Math.max(0, Math.min(DL.WALL_RING.MAX_LV, d.wallLv || 0));
    s.wallMaxHp = s.wallLv ? (d.wallMaxHp || DL.WALL_RING.HP[s.wallLv]) : 0;
    s.wallHp = s.wallLv ? Math.max(0, Math.min(s.wallMaxHp, typeof d.wallHp === 'number' ? d.wallHp : s.wallMaxHp)) : 0;
    s.fireDirs = Array.isArray(d.fireDirs) ? d.fireDirs : [];
    s.fireChoicePending = Array.isArray(d.fireChoicePending) ? d.fireChoicePending : null;
    s.treasure = d.treasure || 0;
    s.codex = d.codex || {};
    if (d.weatherKind && DL.WEATHERS[d.weatherKind]) {
      var wk = DL.WEATHERS[d.weatherKind];
      s.weather = { kind: d.weatherKind, name: wk.name, icon: wk.icon, desc: wk.desc };
    }
    s.victoryShown = !!d.victoryShown;
    s._fuelDay = d.fuelDay || 0; // 读档不重复扣当天日耗（旧档无此字段=0，黎明存档读回会补扣一次）
    s.fuelStatus = d.fuelStatus || null;
    // v7 探索/章节进度（站点的 done 状态在 spawnResources 之后恢复，见下方）
    s.chapter = d.chapter || 0;
    s.cultivators = (d.cultivators || []).map(function(c,i){return {name:c.name,realm:c.realm||0,xp:c.xp||0,atkCd:0,x:DL.CONFIG.CORE_X-120+i*34,y:DL.CONFIG.CORE_Y+96,faceX:1};});
    s.factions = d.factions || {}; s.storyFlags = d.storyFlags || {}; s.weaponLv = d.weaponLv || 0;
    s.rainKills = d.rainKills || 0; s.rainNightsSurvived = d.rainNightsSurvived || 0; s.factionWins = d.factionWins || 0;
    if (DL.V30) { DL.V30.ensure(s); if (d.liJoined) s.li.joined = true; }
    s.explored = d.explored || 0;
    s.popBonus = d.popBonus || 0;
    s.blueprints = d.blueprints || {}; s.blueprintsOwned = d.blueprintsOwned || []; if (s.blueprintsOwned.indexOf('bp_tower') >= 0 && !(s.towerDmgBonus >= 0.10)) s.towerDmgBonus = (s.towerDmgBonus || 0) + 0.10; s.factionsDefeated = d.factionsDefeated || 0; s.factionAnger = d.factionAnger || 0; s._auctionDay = d.auctionDay || 0; s.auctionUnlocked = !!d.auctionUnlocked || !!(s.stations||{}).market;
    s.stations = d.stations || {};
    s.currentStation = d.currentStation || 's71';
    // v11 存档迁移：旧档靠传送到过的站点视为已点燃；71号站恒亮
    s.stations.s71 = 1;
    if (s.currentStation !== 's71') s.stations[s.currentStation] = 1;
    s.scout = (d.scout && d.scout.active) ? d.scout : null;
    s.mount = d.mount || 'walk';
    s.seeds = d.seeds || {};
    s.blessingPending = !!d.blessingPending;
    if (d.playerHp) s.player.hp = Math.max(1, Math.min(s.player.maxHp, d.playerHp));
    s.buildings = [];
    s.freeBuild = !!d.freeBuild;
    (d.buildings || []).forEach(function (b) {
      var cfg = C.BUILD[b.type];
      if (!cfg || !cfg.hp || b.slot < 0 || b.slot >= 32) return;
      if (DL.Base.buildingAtSlot(s, b.slot)) return;
      // v8：有保存坐标就用它（自由选址），否则退回槽位坐标（旧档兼容）
      var pos, px, py;
      if (s.freeBuild && typeof b.x === 'number' && typeof b.y === 'number') {
        px = b.x; py = b.y;
        pos = { angle: Math.atan2(py - C.CORE_Y, px - C.CORE_X) };
      } else {
        pos = DL.Base.slotPos(b.slot, s); px = pos.x; py = pos.y;
      }
      var lv = Math.max(1, Math.min(3, b.level || 1));
      var maxHp = DL.Base.maxHpFor(b.type, lv);
      var rb = {
        type: b.type, slot: b.slot, x: px, y: py, level: lv,
        hp: Math.max(1, Math.min(maxHp, b.hp || maxHp)), maxHp: maxHp,
        cd: 0, flash: 0, angle: pos.angle + Math.PI, targetMode: b.targetMode || 'near'
      };
      if (typeof b.wallSeg === 'number') rb.wallSeg = b.wallSeg;
      if (b.constructing) { rb.constructing = true; rb.buildLeft = b.buildLeft || 5; rb.buildTotal = b.buildTotal || rb.buildLeft; }
      s.buildings.push(rb);
    });
    DL.Base.syncShieldMax(s, false);
    // 读档后按恢复的 day + worldSeed 重建当天资源布局。
    // 必须在 syncShieldMax 之后：spawnResources 读 shieldRadius，
    // 依赖 campTier / buildings.length / day
    DL.Map.spawnResources(s);
    // v7 恢复探索点完成状态（spawnResources 会重刷站点，这里按存档标记 done）
    if (d.sites && d.sites.length) {
      s.sites.forEach(function (site) {
        for (var k = 0; k < d.sites.length; k++) {
          if (d.sites[k].type === site.type &&
              Math.abs(d.sites[k].x - site.x) < 2 && Math.abs(d.sites[k].y - site.y) < 2) {
            site.done = !!d.sites[k].done; if (d.sites[k].wallHp != null) site.wallHp = d.sites[k].wallHp;
            break;
          }
        }
      });
    }
    s.phase = 'day'; s.view = '2d';
    s.dayTimer = (typeof d.dayTimer === 'number') ? Math.max(1, Math.min(C.DAY_DURATION, d.dayTimer)) : C.DAY_DURATION;
    if (typeof d.playerX === 'number') s.player.x = Math.max(22, Math.min(C.WORLD_W - 22, d.playerX));
    if (typeof d.playerY === 'number') s.player.y = Math.max(22, Math.min(C.WORLD_H - 22, d.playerY));
  },

  _enterGameScreen: function (title, sub) {
    document.getElementById('title-screen').classList.add('hidden');
    document.getElementById('game-screen').classList.remove('hidden');
    this.resizeCanvas();
    this.resumeFollow();
    this.snapCameraToPlayer();   // v8 大地图：进场镜头对准玩家
    DL.UI.hideModal();
    this.exitCamp();
    DL.Audio.click();
    DL.Audio.setMusicMode('day');
    DL.UI.banner(title, sub, 'normal');
  },

  startGame: function (force) {
    var self = this;
    // 有存档时新游戏先确认，避免误覆盖
    if (!force && this.readSave()) {
      DL.UI.unlockAudio();
      DL.UI.showModal({
        kicker: '已有存档',
        title: '覆盖重开？',
        closable: true,
        desc: '新游戏会覆盖第 ' + this.readSave().day + ' 夜的存档，旧营地就回不来了。',
        stats: [],
        primary: { label: '覆盖重开', fn: function () { self.startGame(true); } },
        secondary: { label: '继续游戏', fn: function () { self.continueGame(); } }
      });
      return;
    }
    DL.UI.unlockAudio();
    DL.Audio.init();
    this.resetState();
    this.saveGame(true);
    this._enterGameScreen('朔风荒原', '第一章 · 一堆诡火，护一营人');
    if (window.DLPlayOpeningFirst) window.DLPlayOpeningFirst(); // v30.4 仅第一次开游戏自动播开场
  },

  // v30.5 齿轮设置退出：白天先存档，回首页（继续游戏可读档回来）
  exitToTitle: function () {
    if (this.state && this.state.phase === 'day' && !this.state.eventOpen) this.saveGame(true);
    this.exitCamp();
    DL.UI.hideModal(); DL.UI.hideSettings();
    document.getElementById('game-screen').classList.add('hidden');
    document.getElementById('title-screen').classList.remove('hidden');
    this.state = null;
    this.refreshSaveUI();
    DL.Audio.setMusicMode('day');
  },

  continueGame: function () {
    var d = this.readSave();
    if (!d) { this.refreshSaveUI(); return false; }
    DL.UI.unlockAudio();
    DL.Audio.init();
    this.applySave(d);
    this._enterGameScreen('火还亮着', '第 ' + d.day + ' 夜 · 继续守下去');
    if (d.day > 1) this.maybeShowEvent();
    return true;
  },

  resetState: function () {
    var C = DL.CONFIG;
    this.state = {
      phase: 'day',
      day: 1,
      dayTimer: C.DAY_DURATION,
      wood: 55, stone: 45, scrap: 10, food: 24,
      coreHp: C.CORE_MAX_HP, coreMax: C.CORE_MAX_HP,
      shieldHp: C.SHIELD_MAX_HP, shieldMax: C.SHIELD_MAX_HP,
      shieldFx: [], shieldFlash: 0, _shieldWarned: false,
      player: Object.assign(DL.createPlayer(), { state: 'idle', moving: false }),
      nodes: [], sites: [], explored: 0, chapter: 0, popBonus: 0, blueprintsOwned: [], factionsDefeated: 0, factionAnger: 0, exploring: null,
      // v9：蓝图（后期建筑解锁）、已发现站点、当前所在站点
      blueprints: {}, stations: { s71: 1 }, currentStation: 's71', scout: null, mount: 'walk', seeds: {},
      buildings: [], enemies: [], tracers: [], drops: [],
      zhang: { x: C.CORE_X + 92, y: C.CORE_Y + 30, mode: 'rest', atkCd: 0, faceX: -0.7, faceY: -0.7, moving: false },
      floaters: [], particles: [],
      wave: null,
      heroes: [], lost: [], dmgBonus: 0, towerDmgBonus: 0, materials: {}, equipment: [], visitor: null,
      worldSeed: Math.floor(Math.random() * 1e9) + 1,
      campTier: 1, weather: null, decor: null, decorSeed: 0,
      fireLv: 1, wallLv: 0, wallHp: 0, wallMaxHp: 0, fireDirs: [], fireChoicePending: null, treasure: 0,
      killStreak: 0, streakT: 0, nightMod: null, dawnEvent: null, codex: {}, visitor: null, skillFx: [],
      kills: 0,
      buildSel: null, selBuilding: null,   // 点选查看信息的建筑（或 'core' 祭坛）
      moveTarget: null, gatherNode: null, // 到点清moveTarget，采集目标单独存
      actionText: '',          // 当前行动与预计消耗时间（HUD 下方常显）
      view: '2d',               // '2d' 领主视角 / '3d' 入城视角
      eventOpen: false, cinematic: false,
      victoryShown: false, _nightWarned: {},
      time: 0, shake: 0, nightBlend: 0, emberT: 0
    };
    if (DL.V30) DL.V30.ensure(this.state);
    DL.rollWeather(this.state);
    DL.Map.spawnResources(this.state);
    DL.UI.hideEvent();
    DL.UI.hideCinematic();
    DL.UI.buildHint(false);
    DL.UI._last = {};
  },

  // ---------- 建造交互 ----------
  selectBuild: function (type) {
    var s = this.state;
    if (!s || s.eventOpen || s.cinematic) return;
    if (s.phase !== 'day') { DL.Audio.deny(); DL.UI.toast(s, '夜里不能建造 · 守住这一夜，天亮再布防'); return; }
    if (s.view === '3d') { DL.Audio.deny(); DL.UI.toast(s, '先回领主视角再建造'); return; }
    if (!DL.Base.isBlueprintUnlocked(s, type)) {
      DL.Audio.deny();
      var cfgB = DL.CONFIG.BUILD[type], bpB = cfgB && DL.CONFIG.BLUEPRINTS[cfgB.blueprint];
      DL.UI.toast(s, cfgB.name + ' 是后期建筑 · 需先拿到蓝图：' + (bpB ? bpB.desc : '击杀首领或天道赐福'));
      return;
    }
    var cfgU = DL.CONFIG.BUILD[type];
    if (cfgU && cfgU.unlockTier && (s.campTier || 1) < cfgU.unlockTier) {
      DL.Audio.deny();
      DL.UI.toast(s, cfgU.name + ' 需要营地扩建到「' + DL.CAMP_TIERS[cfgU.unlockTier].name + '」'); return;
    }
    if (type === 'wall') { // v10.4 城墙已移入诡火祭坛面板（原著：诡石打造环墙）
      s.selBuilding = 'core';
      DL.UI.toast(s, '城墙在诡火祭坛里建造/升级 · 只耗诡石');
      return;
    }
    if (type === 'repair') { DL.Base.repairCore(s); return; }
    if (type === 'expand') { DL.Base.expandCamp(s); return; }
    if (s.buildSel === type) { this.cancelBuild(); DL.UI.toast(s, '已取消建造'); return; }
    // v9.1 自由选址后不再受旧「8 个槽位」限制，改用宽松的可建容量
    if (s.buildings.length >= DL.freeBuildCap(s)) {
      DL.Audio.deny(); DL.UI.toast(s, '营地可建空地已满 · 扩建营地可扩大范围'); return;
    }
    // 玩家远在荒原时可建环不在视野里；选卡时把镜头带回营地
    if (Math.hypot(s.player.x - DL.CONFIG.CORE_X, s.player.y - DL.CONFIG.CORE_Y) > 700) {
      this._focusCamp();
      DL.UI.toast(s, '镜头已回到 71 号站营地 · 在火光范围内选点放置');
    }
    var c = DL.Base.cost(s, type);
    if (!DL.Base.canAfford(s, c)) {
      DL.Audio.deny();
      var lack = [];
      if (s.wood < c.wood) lack.push('木材还差 ' + (c.wood - s.wood));
      if (s.stone < c.stone) lack.push('石料还差 ' + (c.stone - s.stone));
      if (s.scrap < c.scrap) lack.push('诡石还差 ' + (c.scrap - s.scrap));
      DL.UI.toast(s, DL.CONFIG.BUILD[type].name + ' 材料不足：' + lack.join(' · '));
      return;
    }
    s.buildSel = type;
    DL.Audio.click();
    this.showBuildHint();
  },

  cancelBuild: function () {
    if (!this.state) return;
    this.state.buildSel = null;
    // v9.1 结束建造后把镜头交还给玩家（此前为布防锁定在营地）
    if (this.camFollowPause > 100) this.resumeFollow();
    DL.UI.buildHint(false);
  },

  // 停下当前移动/采集（点林夜、点「停下」按钮或 Esc）
  cancelAction: function (notify) {
    var s = this.state;
    if (!s || (!s.moveTarget && !s.gatherNode)) return false;
    s.moveTarget = null; s.gatherNode = null; s.player.state = 'idle'; s.actionText = '';
    if (notify) { DL.Audio.click(); DL.UI.toast(s, '已停下'); }
    return true;
  },

  // 界面收起/展开：收起后只剩细顶栏 + 入夜/横屏/展开小钮，画面全露
  toggleUi: function (force) {
    var on = typeof force === 'boolean' ? force :
      !(document.body && document.body.classList.contains('ui-collapsed'));
    if (document.body) document.body.classList.toggle('ui-collapsed', on);
    var b = document.getElementById('btn-ui-toggle');
    if (b) b.textContent = on ? '∧' : '∨';
    DL.Audio.click();
    return on;
  },

  // v7 沉浸模式：隐藏 HUD 与建造栏，画面全露，方便看建筑/截图
  toggleImmersive: function (force) {
    var on = typeof force === 'boolean' ? force :
      !(document.body && document.body.classList.contains('immersive'));
    if (document.body) document.body.classList.toggle('immersive', on);
    DL.Audio.click();
    return on;
  },

  showBuildHint: function () {
    var s = this.state;
    if (!s.buildSel) { DL.UI.buildHint(false); return; }
    if (s.buildSel === 'wall') {
      DL.UI.buildHint(true, '点亮的环上任意一处立起「石砌城墙」 · 自动吸附到 12 段环状城墙的空段 · 右键/Esc 取消');
      return;
    }
    DL.UI.buildHint(true, '在营地火光范围内点击放置「' + DL.CONFIG.BUILD[s.buildSel].name + '」 · 避开祭坛与已有建筑 · 右键/Esc 取消');
  },

  bindCanvas: function () {
    var self = this;
    // 手势：单指轻点=点击移动/采集/建造；单指拖动=平移画面；
    // 双指捏合=以中点为中心缩放（同时可拖动平移）；滚轮=缩放。
    // 坐标先换到舞台本地系（CSS 旋转横屏轴互换+缩小还原），
    // 再经相机有效变换 screenToWorld，点击位置与画面严格对应。
    var pointers = {};   // pointerId -> {x,y} 舞台本地坐标
    var gesture = null;  // {kind:'tap'|'pan'|'pinch', ...}
    function localPos(ev) {
      var rect = self.canvas.getBoundingClientRect();
      return self.localOffset(ev.clientX, ev.clientY, rect,
        self.canvas.clientWidth, self.canvas.clientHeight);
    }
    function active() {
      var st = self.state;
      return st && !st.eventOpen && !st.cinematic && st.view !== '3d' && st.phase !== 'gameover';
    }
    function pinchInfo() {
      var ids = Object.keys(pointers);
      var a = pointers[ids[0]], b = pointers[ids[1]];
      return {
        dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      };
    }
    this.canvas.addEventListener('pointerdown', function (ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      if (!active()) return;
      DL.UI.unlockAudio();
      var pos = localPos(ev);
      pointers[ev.pointerId] = pos;
      var n = Object.keys(pointers).length;
      if (n === 1) {
        gesture = { kind: 'tap', id: ev.pointerId, sx: pos.x, sy: pos.y, lx: pos.x, ly: pos.y, t: Date.now() };
      } else if (n === 2) {
        var pi = pinchInfo();
        gesture = { kind: 'pinch', dist: pi.dist, mid: pi.mid, zoom: self.camZoom };
      }
      if (self.canvas.setPointerCapture) {
        try { self.canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      }
    });
    this.canvas.addEventListener('pointermove', function (ev) {
      if (ev.pointerType==='mouse' && !ev.buttons && active() && self.state) {
        var hp=localPos(ev); self.state.hoverWorld=self.screenToWorld(hp.x,hp.y);
      }
      if (!pointers[ev.pointerId] || !gesture) return;
      var pos = localPos(ev);
      pointers[ev.pointerId] = pos;
      if (gesture.kind === 'pinch' && Object.keys(pointers).length >= 2) {
        var pi = pinchInfo();
        // 先按中点位移平移，再以新中点为锚缩放
        self.panCamera(pi.mid.x - gesture.mid.x, pi.mid.y - gesture.mid.y);
        self.setCameraZoom(gesture.zoom * pi.dist / gesture.dist, pi.mid);
        gesture.mid = pi.mid;
        return;
      }
      if (gesture.id !== ev.pointerId) return;
      var dx = pos.x - gesture.lx, dy = pos.y - gesture.ly;
      gesture.lx = pos.x; gesture.ly = pos.y;
      if (gesture.kind === 'tap' &&
          Math.hypot(pos.x - gesture.sx, pos.y - gesture.sy) > 9) {
        gesture.kind = 'pan';   // 拖动超过阈值：改平移，不再触发点击
      }
      if (gesture.kind === 'pan') self.panCamera(dx, dy);
      // v8 自由建造：拖动/悬停时更新落点预览（世界坐标）
      if (self.state && self.state.buildSel && self.state.view !== '3d') {
        var wc = self.screenToWorld(pos.x, pos.y);
        self.state.buildCursor = wc;
      }
    });
    function endPointer(ev, cancelled) {
      var was = pointers[ev.pointerId];
      delete pointers[ev.pointerId];
      if (!gesture) return;
      if (gesture.kind === 'pinch') {
        if (Object.keys(pointers).length < 2) gesture = null;  // 松一指结束手势，不误点
        return;
      }
      if (gesture.id !== ev.pointerId) return;
      var g = gesture; gesture = null;
      if (cancelled || g.kind !== 'tap' || !was || !active()) return;
      if (Date.now() - g.t > 600) return;   // 长按不算点击
      var w = self.screenToWorld(g.sx, g.sy);
      self.onCanvasClick(w.x, w.y);
    }
    this.canvas.addEventListener('pointerup', function (ev) { endPointer(ev, false); });
    this.canvas.addEventListener('pointercancel', function (ev) { endPointer(ev, true); });
    this.canvas.addEventListener('pointerleave', function(){ if(self.state) self.state.hoverWorld=null; });
    this.canvas.addEventListener('wheel', function (ev) {
      if (!active()) return;
      ev.preventDefault();
      var pos = localPos(ev);
      self.setCameraZoom(self.camZoom * Math.exp(-ev.deltaY * 0.0016), pos);
    }, { passive: false });
    this.canvas.addEventListener('dblclick', function (ev) {
      if (!active()) return;
      var pos = localPos(ev);
      if (self.camZoom > 1.05) self.resetCamera();
      else self.setCameraZoom(1.9, pos);
    });
    this.canvas.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
      self.cancelBuild();
    });
  },

  // ---------- 游戏时钟 / 点击移动与采集 ----------
  // 伪昼 06:00–18:00 映射到 DAY_DURATION 真实秒；赶路与采集都在
  // 这段时间里进行，所以都会消耗游戏时间，18:00 自动入夜。
  clockMinutes: function (s) {
    var C = DL.CONFIG;
    if (s.phase !== 'day') return C.DAY_END_MIN;
    var p = 1 - Math.max(0, Math.min(C.DAY_DURATION, s.dayTimer)) / C.DAY_DURATION;
    return C.DAY_START_MIN + p * (C.DAY_END_MIN - C.DAY_START_MIN);
  },
  formatClock: function (mins) {
    mins = Math.max(0, Math.min(1439, Math.floor(mins)));
    var h = Math.floor(mins / 60), m = mins % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  },
  gameMinutesForSeconds: function (sec) {
    var C = DL.CONFIG;
    return sec * (C.DAY_END_MIN - C.DAY_START_MIN) / C.DAY_DURATION;
  },
  _fmtCost: function (gameMin) {
    gameMin = Math.max(1, Math.round(gameMin));
    if (gameMin < 60) return gameMin + ' 分钟';
    var h = Math.floor(gameMin / 60), m = gameMin % 60;
    return h + ' 小时' + (m ? m + ' 分' : '');
  },
  // 预计耗时：赶路（到采集距离为止）+ 采完剩余量
  estimateNodeCost: function (s, node) {
    var C = DL.CONFIG, p = s.player;
    var buffs = DL.Heroes.buffs(s);
    var dist = Math.max(0, Math.hypot(node.x - p.x, node.y - p.y) - C.GATHER_RANGE * 0.75);
    var travelSec = dist / (C.PLAYER_SPEED * buffs.moveMul * DL.weatherMods(s).move);
    var gatherSec = node.remain * C.GATHER_TICK / buffs.gatherMul;
    return {
      travelMin: this.gameMinutesForSeconds(travelSec),
      gatherMin: this.gameMinutesForSeconds(gatherSec),
      totalMin: this.gameMinutesForSeconds(travelSec + gatherSec)
    };
  },
  // ---------- v11 站点：走路抵达 + 点燃诡火揭图（无传送）----------
  stationById: function (id) {
    var list = DL.CONFIG.STATIONS || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  },
  // v30.7 宝箱抽奖：荒野宝箱不在地图刷，解锁站点/探索遗迹概率弹出，分档奖励
  maybeChestLottery: function (s, source, chance) {
    if (!s || Math.random() >= (chance || 0.4)) return false;
    var roll = Math.random();
    var tier = roll < 0.04 ? 'diamond' : roll < 0.17 ? 'gold' : roll < 0.45 ? 'silver' : 'bronze';
    var R = {
      bronze:  { name: '青铜宝箱', wood: 18, stone: 14, food: 10, scrap: 2 },
      silver:  { name: '白银宝箱', wood: 34, stone: 28, food: 20, scrap: 6, material: 1 },
      gold:    { name: '黄金宝箱', wood: 58, stone: 48, food: 36, scrap: 14, material: 2, treasure: 0.6 },
      diamond: { name: '钻石宝箱', wood: 96, stone: 80, food: 60, scrap: 30, material: 4, treasure: 1, dmg: 2 }
    }[tier];
    var ov = document.getElementById('chest-overlay');
    if (!ov) return false;
    var box = document.getElementById('chest-box');
    box.className = 'chest-box ' + tier;
    document.getElementById('chest-tier').textContent = R.name;
    document.getElementById('chest-src').textContent = source + ' · 前人留下的宝箱';
    var rw = document.getElementById('chest-rewards');
    rw.textContent = '箱子在微微发烫……';
    var btn = document.getElementById('chest-claim');
    btn.textContent = '开 箱';
    ov.classList.remove('hidden');
    s.eventOpen = true;
    DL.Audio.click();
    var claimed = false, self = this;
    btn.onclick = function () {
      if (!claimed) {
        claimed = true;
        box.classList.add('opened');
        s.wood += R.wood; s.stone += R.stone; s.food = (s.food || 0) + R.food; s.scrap += R.scrap;
        var lines = ['木 +' + R.wood + ' · 石 +' + R.stone + ' · 粮 +' + R.food + ' · 诡石 +' + R.scrap];
        if (R.material) {
          s.materials = s.materials || {};
          var mk = ['巨诡骨', '骨翼膜', '轿木芯'][Math.floor(Math.random() * 3)];
          s.materials[mk] = (s.materials[mk] || 0) + R.material;
          lines.push('高级材料 ' + mk + ' +' + R.material);
        }
        if (R.treasure && Math.random() < R.treasure) { s.treasure = (s.treasure || 0) + 1; lines.push('天材地宝 +1'); }
        if (R.dmg) { s.dmgBonus = (s.dmgBonus || 0) + R.dmg; lines.push('领主攻击 +' + R.dmg + '（钻石宝箱淬火）'); }
        rw.innerHTML = lines.join('<br>');
        btn.textContent = '收 下';
        DL.Audio.build();
        self.saveGame(true);
      } else {
        ov.classList.add('hidden');
        s.eventOpen = false;
        DL.Audio.click();
      }
    };
    return true;
  },
  igniteStation: function (st) {
    var s = this.state;
    if (!s || !st) return false;
    s.stations = s.stations || {};
    if (s.stations[st.id]) { DL.UI.toast(s, st.name + ' 诡火已燃 · 这片荒原已揭开'); return false; }
    var cost = st.igniteCost || 3;
    if (s.scrap < cost) {
      DL.Audio.deny();
      DL.UI.toast(s, '点燃 ' + st.name + ' 需 ' + cost + ' 枚诡石 · 还差 ' + (cost - s.scrap) + '（夜里杀诡掉落）');
      return false;
    }
    s.scrap -= cost;
    s.stations[st.id] = 1;
    if (st.id === 'market' && !s.auctionUnlocked) { s.auctionUnlocked = true; DL.UI.toast(s, '剧情解锁 · 江北主城拍卖会（每7天大拍，自愿参加）'); }
    s.currentStation = st.id;
    DL.Audio.click();
    DL.Map.addFloat(s, st.x, st.y - 54, '诡火点燃 · ' + st.name, '#ffcf70');
    DL.UI.banner('诡火点燃', st.name + ' 火光揭开荒原', 'good');
    this.saveGame(true);
    var _self = this;
    setTimeout(function () { _self.maybeChestLottery(s, '解锁站点 · ' + st.name, 0.5); }, 650);
    return true;
  },
  // 派遣斥候探索：阿青走向最近的未点燃站点，沿途揭图，到站回报后返回（点火须领主亲至）
  dispatchScout: function () {
    var s = this.state, C = DL.CONFIG;
    if (!s) return false;
    if (s.phase !== 'day') { DL.Audio.deny(); DL.UI.toast(s, '夜里不能派遣斥候 · 天亮再探'); return false; }
    if (s.scout && s.scout.active) { DL.UI.toast(s, '斥候·阿青 已在荒原上探索'); return false; }
    var best = null, bd = 1e18;
    for (var i = 0; i < (C.STATIONS || []).length; i++) {
      var st = C.STATIONS[i];
      if (st.home || (s.stations || {})[st.id]) continue;
      var d = Math.hypot(st.x - C.CORE_X, st.y - C.CORE_Y);
      if (d < bd) { bd = d; best = st; }
    }
    if (!best) { DL.UI.toast(s, '荒原站点已全部点燃 · 无需再探'); return false; }
    s.scout = { active: true, phase: 'out', targetId: best.id, x: C.CORE_X + 40, y: C.CORE_Y + 30 };
    DL.Audio.click();
    DL.UI.toast(s, '斥候·阿青 出发探索 · 沿途揭图，点火还得你亲至');
    return true;
  },
  updateScout: function (dt) {
    var s = this.state, C = DL.CONFIG, sc = s.scout;
    if (!sc || !sc.active || s.phase !== 'day') return;
    var st = this.stationById(sc.targetId);
    var tx = sc.phase === 'out' && st ? st.x : C.CORE_X + 40;
    var ty = sc.phase === 'out' && st ? st.y : C.CORE_Y + 30;
    var vx = tx - sc.x, vy = ty - sc.y, dist = Math.hypot(vx, vy);
    var step = 215 * dt;
    if (dist > 26) { sc.x += vx / dist * Math.min(step, dist); sc.y += vy / dist * Math.min(step, dist); return; }
    if (sc.phase === 'out') {
      sc.phase = 'back';
      DL.UI.toast(s, '斥候回报：' + (st ? st.name : '荒原') + ' 冷火盆尚在 · 带 ' + (st ? (st.igniteCost || 3) : 3) + ' 枚诡石亲至点燃');
    } else {
      s.scout = null;
      DL.UI.toast(s, '斥候·阿青 已回营');
    }
  },

  // ---------- v10.8 PanelManager ----------
  PANEL_IDS: ['build-list', 'base-panel'],
  closePanels: function () {
    for (var i = 0; i < this.PANEL_IDS.length; i++) {
      var el = document.getElementById(this.PANEL_IDS[i]);
      if (el) el.classList.add('hidden');
    }
    if (this.state) this.state.selBuilding = null;
    if (DL.UI && DL.UI.hideCodex) DL.UI.hideCodex();
  },
  anyPanelOpen: function () {
    for (var i = 0; i < this.PANEL_IDS.length; i++) {
      var el = document.getElementById(this.PANEL_IDS[i]);
      if (el && !el.classList.contains('hidden')) return true;
    }
    return !!(this.state && this.state.selBuilding);
  },
  togglePanel: function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    var willShow = el.classList.contains('hidden');
    this.closePanels();
    if (willShow) el.classList.remove('hidden');
    DL.Audio.click();
  },

  onCanvasClick: function (x, y) {
    var s = this.state, C = DL.CONFIG;
    // v10.8 点画布先收建造列表/基地面板/图鉴；点建筑/诡火再开信息面板（单面板）
    for (var pi = 0; pi < this.PANEL_IDS.length; pi++) {
      var pel = document.getElementById(this.PANEL_IDS[pi]);
      if (pel) pel.classList.add('hidden');
    }
    if (DL.UI && DL.UI.hideCodex) DL.UI.hideCodex();
    // v11 点站点：已在近旁 → 点燃；否则走路过去（无传送，选卡建造期间不抢点击）
    if (s.phase === 'day' && !s.buildSel) {
      for (var wi = 0; wi < (C.STATIONS || []).length; wi++) {
        var stt = C.STATIONS[wi];
        if (stt.home) continue;
        if (!DL.Map.isRevealed(s, stt.x, stt.y)) continue;
        if (Math.hypot(stt.x - x, stt.y - y) < C.STATION_CLICK_RADIUS) {
          if (Math.hypot(stt.x - s.player.x, stt.y - s.player.y) <= 120) { this.igniteStation(stt); return; }
          s.gatherNode = null; s.moveTarget = { x: stt.x, y: stt.y, station: stt };
          this.resumeFollow(); DL.Audio.click();
          DL.UI.toast(s, '前往 ' + stt.name + ' · 靠走路（后期解锁代步工具）');
          this._refreshActionText();
          return;
        }
      }
    }
    if (s.buildSel && s.phase === 'day') {
      // v9.1 自由选址：点在营地可建范围内就落点建造；
      // 点到远处只提示、不取消选卡（以前会直接 cancelBuild，玩家感觉「点了没反应/卡自动没了」）
      var maxD = C.BUILD_MAX_D + (DL.CAMP_TIERS[Math.max(1, Math.min(5, s.campTier || 1))].shieldR || 0);
      var dCore = Math.hypot(x - C.CORE_X, y - C.CORE_Y);
      if (dCore <= maxD + 70) { this.onSlotClick(x, y); return; }
      DL.Audio.deny();
      DL.UI.toast(s, '离诡火太远了 · 请点营地黄圈内空地放置 · Esc 取消');
      this._focusCamp();
      return;
    }
    // 点访客 = 盘问真伪（伪人系统）
    if (s.visitor && !s.visitor.resolved && s.phase === 'day' &&
        Math.hypot(s.visitor.x - x, s.visitor.y - y) < 30) {
      DL.Audio.click();
      this.openVisitor();
      return;
    }
    // 点张西号 = 看他的状态
    if (s.zhang && Math.hypot(s.zhang.x - x, s.zhang.y - y) < 26) {
      DL.Audio.click();
      DL.UI.toast(s, s.zhang.mode === 'rest' ? '张西号：肩伤未愈，在火边养伤（第3天起跟随守夜）'
        : s.zhang.mode === 'guard' ? '张西号：守夜中，替你盯着罩外'
        : '张西号：跟随中，夜里自动守夜');
      return;
    }
    // 点建筑/祭坛 = 打开信息面板（攻击/射程/血量/等级/升级），不移动
    var _bbBest = null, _bbD = 1e9;
    for (var bi = 0; bi < s.buildings.length; bi++) {
      var bb = s.buildings[bi];
      // v30.7 点击判定覆盖整个建筑立牌（椭圆：宽±62 高以建筑身为中心±58）
      var _dx = (x - bb.x) / 62, _dy = (y - (bb.y - 26)) / 58, _dd = _dx * _dx + _dy * _dy;
      if (_dd < 1 && _dd < _bbD) { _bbD = _dd; _bbBest = bb; }
    }
    if (_bbBest) { s.selBuilding = _bbBest; DL.Audio.click(); return; } // 建造中也只开面板，加速在面板里点（部落冲突式）
    if (Math.pow((x - C.CORE_X) / 72, 2) + Math.pow((y - (C.CORE_Y - 24)) / 64, 2) < 1) {
      s.selBuilding = 'core'; DL.Audio.click(); return;
    }
    s.selBuilding = null;
    // 点林夜本人 = 停下当前移动/采集
    if ((s.moveTarget || s.gatherNode) && Math.hypot(s.player.x - x, s.player.y - y) < 28) {
      this.cancelAction(true);
      return;
    }
    // v30 势力城池：点击地标前往交涉，亲至打开赠礼/结盟/攻打
    for (var li = 0; li < (C.LANDMARKS || []).length; li++) {
      var lm = C.LANDMARKS[li];
      if (Math.hypot(lm.x - x, lm.y - y) < 90) {
        var fac = DL.V30 && DL.V30.factionAtLandmark(lm);
        if (fac && s.phase === 'day') {
          if (Math.hypot(s.player.x - lm.x, s.player.y - lm.y) < 190) { DL.V30.openFaction(s, fac.id); return; }
          s.pendingFaction = fac.id; s.gatherNode = null;
          s.moveTarget = { x: lm.x, y: lm.y, node: null };
          this.resumeFollow(); DL.Audio.click();
          DL.UI.toast(s, '前往' + fac.name + '交涉 · 亲至城下开谈');
          this._refreshActionText(); return;
        }
        DL.UI.toast(s, lm.name + ' · ' + lm.desc); DL.Audio.click(); return;
      }
    }
    // v7 先判探索点（白天点击 = 赶去探索，核心玩法入口）
    if (s.phase === 'day' && s.sites) {
      for (var si = 0; si < s.sites.length; si++) {
        var site = s.sites[si];
        if (site.done) continue;
        if (Math.hypot(site.x - x, site.y - y) < 46) {
          s.gatherNode = null; s.moveTarget = { x: site.x, y: site.y, site: site };
          DL.Audio.click();
          this._refreshActionText();
          return;
        }
      }
    }
    // 再判资源点（白天点击 = 赶去采集；夜里只移动）
    var best = null, bd = C.NODE_CLICK_RADIUS;
    if (s.phase === 'day') {
      for (var i = 0; i < s.nodes.length; i++) {
        var n = s.nodes[i];
        var d = Math.hypot(n.x - x, n.y - y);
        if (d < bd) { bd = d; best = n; }
      }
    }
    if (best) {
      s.gatherNode = null; s.moveTarget = { x: best.x, y: best.y, node: best };
      var est = this.estimateNodeCost(s, best);
      var name = C.NODES[best.type].name;
      DL.UI.toast(s, '去采集' + name + ' · 赶路约 ' + this._fmtCost(est.travelMin) +
        ' · 采集约 ' + this._fmtCost(est.gatherMin) + '（共约 ' + this._fmtCost(est.totalMin) + '）');
      DL.Audio.click();
      this._refreshActionText();
      return;
    }
    // 点地面：林夜自动走过去
    s.gatherNode = null; s.moveTarget = {
      x: Math.max(22, Math.min(C.WORLD_W - 22, x)),
      y: Math.max(22, Math.min(C.WORLD_H - 22, y)),
      node: null
    };
    this.resumeFollow();   // 点击移动后镜头重新跟随玩家
    DL.Audio.click();
    this._refreshActionText();
  },
  _refreshActionText: function () {
    var s = this.state;
    if (!s || (!s.moveTarget && !s.gatherNode)) { if (s) s.actionText = ''; return; }
    if (s.gatherNode) { var gn=s.gatherNode; if (s.nodes.indexOf(gn)<0||gn.remain<=0){s.gatherNode=null;s.player.state='idle';s.actionText='';return;} var gest=this.estimateNodeCost(s,gn); s.actionText='采集中 · '+DL.CONFIG.NODES[gn.type].name+' 剩 '+gn.remain+' · 还需约 '+this._fmtCost(gest.gatherMin); return; }
    var t = s.moveTarget, p = s.player, C = DL.CONFIG;
    if (t.station) {
      var std = Math.hypot(t.station.x - p.x, t.station.y - p.y);
      s.actionText = '前往' + t.station.name + ' · 还需约 ' + this._fmtCost(this.gameMinutesForSeconds(std / C.PLAYER_SPEED));
    } else if (t.site) {
      var sd = Math.hypot(t.site.x - p.x, t.site.y - p.y);
      var scfg = C.SITES[t.site.type];
      s.actionText = sd <= 44
        ? '探索中 · ' + scfg.name
        : '赶去探索' + scfg.name + ' · 约 ' + this._fmtCost(scfg.costMin) + '（游戏时间）';
    } else if (t.node) {
      if (s.nodes.indexOf(t.node) < 0 || t.node.remain <= 0) {
        s.moveTarget = null; s.actionText = ''; return;
      }
      var est = this.estimateNodeCost(s, t.node);
      var name = C.NODES[t.node.type].name;
      var dist = Math.hypot(t.node.x - p.x, t.node.y - p.y);
      s.actionText = dist <= C.GATHER_RANGE
        ? '采集中 · ' + name + ' 剩 ' + t.node.remain + ' · 还需约 ' + this._fmtCost(est.gatherMin)
        : '赶去采集' + name + ' · 赶路约 ' + this._fmtCost(est.travelMin) + ' · 采集约 ' + this._fmtCost(est.gatherMin);
    } else {
      var d = Math.hypot(t.x - p.x, t.y - p.y);
      var sec = d / (C.PLAYER_SPEED * DL.Heroes.buffs(s).moveMul);
      s.actionText = '移动中 · 还需约 ' + this._fmtCost(this.gameMinutesForSeconds(sec));
    }
  },

  onSlotClick: function (x, y) {
    var s = this.state, C = DL.CONFIG;
    var type = s.buildSel;
    if (!type) return;
    // v8 自由选址：直接以点击的世界坐标落点建造（槽号参数传 -1 由 base 分配）
    if (DL.Base.build(s, type, -1, x, y)) {
      s.freeBuild = true;
      this.cancelBuild(); // v30.7 建造完即退出建造模式，不持续建造（Evan定）
    }
  },

  // ---------- 昼夜切换 ----------
  // 今夜诡潮构成预览（入夜提醒与横幅共用）
  wavePreview: function (day) {
    var list = DL.waveForDay(day), counts = {}, order = [];
    for (var i = 0; i < list.length; i++) {
      if (!counts[list[i]]) { counts[list[i]] = 0; order.push(list[i]); }
      counts[list[i]]++;
    }
    return {
      total: list.length,
      text: order.map(function (t) { return DL.CONFIG.ENEMY[t].name + '×' + counts[t]; }).join(' · ')
    };
  },

  // v10.8 入夜按钮彻底封杀（Evan 定版）：没有手动入夜，18:00 夜幕自动降临；
  // 白天只在距入夜 2 小时 / 1 小时 / 30 分钟各提醒一次（游戏时间）。
  _nightfallWarn: function (s) {
    if (!s || s.phase !== 'day') return;
    var remainMin = DL.CONFIG.DAY_END_MIN - this.clockMinutes(s);
    var marks = [
      { at: 120, key: 'w120', msg: function (g) { return '距入夜 2 小时 · 今夜诡潮 ' + g.wavePreview(s.day).total + ' 只，抓紧布防'; } },
      { at: 60, key: 'w60', msg: function (g) {
          var pv = g.wavePreview(s.day);
          return '距入夜 1 小时 · 今夜 ' + pv.total + ' 只（' + pv.text + '）· 护罩 ' +
            Math.ceil(s.shieldHp) + '/' + s.shieldMax + ' · 诡火 ' + Math.ceil(s.coreHp) + '/' + s.coreMax;
        } },
      { at: 30, key: 'w30', msg: function () { return '夜幕将至 · 距入夜 30 分钟，守住诡火'; } }
    ];
    s._nightWarned = s._nightWarned || {};
    // 只报最紧迫的一档；探索跳时跨档时旧档直接标记已过，不补报
    var due = null;
    for (var i = 0; i < marks.length; i++) {
      if (remainMin <= marks[i].at + 0.5 && remainMin > 0) {
        if (!s._nightWarned[marks[i].key]) due = marks[i];
        s._nightWarned[marks[i].key] = 1;
      }
    }
    if (due) { DL.UI.toast(s, due.msg(this)); DL.Audio.click(); }
  },

  // ---------- 双视角切换 ----------
  // 入城视角：白天切 3D 第一人称走营地（建造/守城仍在 2D 领主视角）
  enterCamp: function () {
    var s = this.state;
    if (!s || s.phase !== 'day' || s.eventOpen || s.cinematic || s.view === '3d' || this.nightTransition) return false;
    // v8 修复"入城走走点击无反应"：沉浸/收起界面时按钮被 CSS 隐藏，先自动恢复 UI
    if (document.body) {
      document.body.classList.remove('immersive');
      document.body.classList.remove('ui-collapsed');
    }
    var uiToggle = document.getElementById('btn-ui-toggle');
    if (uiToggle) uiToggle.textContent = '∨';
    if (!DL.Camp3D.available()) {
      DL.UI.toast(s, '此设备未开启 WebGL，无法进入 3D 入城视角（可在设置里换浏览器/开启硬件加速）');
      return false;
    }
    s.buildSel = null;
    this.closePanels();
    DL.UI.buildHint(false);
    // 关键：把整个 3D 进入流程包进 try/catch，任何构建异常都给明确提示而非静默无反应
    try {
      if (!DL.Camp3D.enter(s)) {
        DL.UI.toast(s, '3D 营地加载失败，已留在领主视角');
        return false;
      }
    } catch (e) {
      // 构建失败时清理可能已创建的半初始化状态，允许下次重试
      try { DL.Camp3D.exit(); } catch (e2) {}
      DL.Camp3D.built = false;
      DL.UI.toast(s, '3D 营地未能启动（' + (e && e.message ? e.message : '渲染异常') + '），再点一次「进入站点」重试');
      return false;
    }
    s.view = '3d';
    document.body.classList.add('camp-open');
    var wrap = document.getElementById('camp3d-wrap');
    if (wrap) wrap.classList.remove('hidden');
    try { DL.Camp3D.resize(); } catch (e3) {}
    DL.Audio.click();
    return true;
  },

  exitCamp: function () {
    var s = this.state;
    if (DL.Camp3D) DL.Camp3D.exit();
    var wrap = document.getElementById('camp3d-wrap');
    if (wrap) wrap.classList.add('hidden');
    document.body.classList.remove('camp-open');
    this.resizeCanvas();
    if (s) s.view = '2d';
  },

  // 入夜：2D 直接开波；3D 视角先播转场（镜头拉高俯瞰+黑雾+大字，
  // 0.9s 切 2D 开波，淡出到 1.8s），点击/按键可跳过，不硬切。
  nightTransition: null,

  beginNight: function () {
    var s = this.state;
    if (this.nightTransition) return;
    this.closePanels();   // v10.8 入夜收起所有面板，夜里不挂建造列表
    if (s.view === '3d' && DL.Camp3D.available()) {
      this.nightTransition = { t: 0, dur: 1.8, switched: false };
      var el = document.getElementById('night-transition');
      if (el) el.classList.remove('hidden');
      DL.Audio.night();
      this._renderNightTransition();
      return;
    }
    if (s.view === '3d') this.exitCamp();
    this._startNightNow();
  },

  _startNightNow: function () {
    var s = this.state;
    s.moveTarget = null; s.actionText = '';
    var total = DL.Combat.startNight(s);
    if (s._extraWalkers) {
      for (var ew = 0; ew < s._extraWalkers; ew++) s.wave.queue.unshift('walker');
      s.wave.total = s.wave.queue.length;
      s._extraWalkers = 0;
    }
    if (s.visitor && !s.visitor.resolved || (s.visitor && s.visitor.kept)) {
      var v = s.visitor;
      if (v.isImpostor) {
        var sab = Math.round((s.shieldMax || 340) * 0.18);
        s.shieldHp = Math.max(0, (s.shieldHp || 0) - sab);
        s.wood = Math.max(0, s.wood - 10);
        DL.UI.banner('伪人现形！', v.name + ' 半夜撕开人皮：护罩-' + sab + '，木材被毁10，它还在营里！', 'danger');
        var kst = DL.enemyStats('dogking', s.day);
        s.enemies.push({
          type: 'dogking', name: '伪人·' + v.name, color: kst.color,
          x: v.x, y: v.y, hp: Math.round(kst.hp * 0.55), maxHp: Math.round(kst.hp * 0.55),
          speed: kst.speed, dmg: kst.dmg, r: kst.r, cd: kst.cd, atkCd: 0.6, hit: 0,
          angle: 0, bob: 0, lunge: 0, atkAnim: 0, seed: v.seed, drop: 5,
          slowT: 0, slowMul: 1, elite: true, pounceCd: 99, summonCd: 99, pounceT: 0
        });
        DL.Audio.hero();
      } else {
        DL.UI.toast(s, v.name + ' 是真流民，夜里帮着添柴，诡火+6');
        s.coreHp = Math.min(s.coreMax, s.coreHp + 6);
      }
      s.visitor = null;
    }
    s.buildSel = null;
    DL.UI.buildHint(false);
    if (!this.nightTransition) DL.Audio.night();
    DL.UI.banner('诡潮将至 · 第 ' + s.day + ' 夜',
      (s.nightMod ? s.nightMod.name + ' · 主攻' + s.nightMod.dir + '方 · ' : '') +
      this.wavePreview(s.day).text + ' —— 罩不破，它们进不来', 'night');
  },

  _renderNightTransition: function () {
    var tr = this.nightTransition;
    if (!tr) return;
    var el = document.getElementById('night-transition');
    if (!el) return;
    var t = tr.t;
    var fog = t < 0.9 ? Math.min(1, t / 0.75) : Math.max(0, 1 - (t - 0.9) / 0.9);
    el.style.opacity = fog.toFixed(3);
    var title = el.querySelector ? el.querySelector('.nt-title') : null;
    if (title && title.style) {
      var tp = t < 0.25 ? 0 : (t < 0.8 ? (t - 0.25) / 0.55 : (t < 1.15 ? 1 : Math.max(0, 1 - (t - 1.15) / 0.5)));
      title.style.opacity = tp.toFixed(3);
      title.style.transform = 'scale(' + (1.18 - 0.18 * Math.min(1, tp)).toFixed(3) + ')';
    }
    if (!tr.switched && DL.Camp3D.setNightTransition) {
      DL.Camp3D.setNightTransition(Math.min(1, t / 0.9));
    }
  },

  _updateNightTransition: function (dt) {
    var tr = this.nightTransition;
    if (!tr) return;
    tr.t += dt;
    if (!tr.switched && tr.t >= 0.9) {
      tr.switched = true;
      if (DL.Camp3D.setNightTransition) DL.Camp3D.setNightTransition(null);
      this.exitCamp();
      this._startNightNow();
    }
    this._renderNightTransition();
    if (tr.t >= tr.dur) this._endNightTransition();
  },

  _endNightTransition: function () {
    this.nightTransition = null;
    var el = document.getElementById('night-transition');
    if (el) { el.classList.add('hidden'); el.style.opacity = ''; }
    if (DL.Camp3D.setNightTransition) DL.Camp3D.setNightTransition(null);
  },

  skipNightTransition: function () {
    var tr = this.nightTransition;
    if (!tr) return;
    if (!tr.switched) {
      tr.switched = true;
      if (DL.Camp3D.setNightTransition) DL.Camp3D.setNightTransition(null);
      this.exitCamp();
      this._startNightNow();
    }
    this._endNightTransition();
  },

  // 清空本波 → 黎明
  endNight: function () {
    var s = this.state;
    var C = DL.CONFIG;
    // 黎明清扫：没捡完的诡石自动入账
    if (s.drops && s.drops.length) {
      // v26.1 清扫全入账：诡石+蓝图/异宝/材料/装备一件不落
      var swept = 0, lootMsgs = [];
      for (var di = 0; di < s.drops.length; di++) {
        if (s.drops[di].kind === 'scrap') swept += s.drops[di].amount;
        else lootMsgs.push(DL.Combat.grantLoot(s, s.drops[di]));
      }
      s.scrap += swept; s.drops = [];
      DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 84,
        '清扫战场 +' + swept + ' 诡石' + (lootMsgs.length ? ' · ' + lootMsgs.join(' · ') : ''), '#ff8a7a');
      if (lootMsgs.length) DL.UI.toast(s, '清扫战场入手：' + lootMsgs.join('；'));
    }
    if (DL.V30) DL.V30.onRainNightSurvived(s);
    s.day++;
    s.phase = 'day';
    s.wave = null;
    s.buildSel = null;
    DL.UI.buildHint(false);
    s.dayTimer = C.DAY_DURATION;
    s._nightWarned = {};
    s.moveTarget = null; s.actionText = '';

    var buffs = DL.Heroes.buffs(s);
    var heal = C.DAWN_HEAL + buffs.dawnHeal;
    s.coreHp = Math.min(s.coreMax, s.coreHp + heal);
    // 黎明护罩自动恢复一部分（破罩也能重新撑起一部分，其余靠添薪修）
    s.shieldMax = s.shieldMax || C.SHIELD_MAX_HP;
    var shieldRestore = Math.round(s.shieldMax * C.SHIELD_DAWN_RESTORE);
    s.shieldHp = Math.min(s.shieldMax, (s.shieldHp || 0) + shieldRestore);
    s.shieldFx = []; s._shieldWarned = false;
    s.player.hp = s.player.maxHp;
    DL.rollWeather(s);
    var whN = DL.Base.countType(s, 'warehouse');
    if (whN) {
      var whWood = 8 * whN, whStone = 5 * whN;
      s.wood += whWood; s.stone += whStone;
      DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 122, '仓库清点 +' + whWood + '木 +' + whStone + '石', '#ffd58a');
    }
    var medicN = DL.Base.countType(s, 'medic');
    if (medicN) s.coreHp = Math.min(s.coreMax, s.coreHp + 6 * medicN);
    // v9 前期建筑结算（严格按设定集）：农田收成 / 居民房庇护流民
    var farmN = DL.Base.countType(s, 'farm');
    if (farmN) {
      var fy = Math.round(C.FARM_YIELD * farmN * (1 + DL.Base.fireDirCount(s, 'farm') * 0.6));
      var ff = Math.round(((C.FARM_FOOD || 8) + ((s.blueprintsOwned || []).indexOf('bp_farm') >= 0 ? 4 : 0)) * farmN * (1 + DL.Base.fireDirCount(s, 'farm') * 0.6));
      s.wood += fy; s.food = (s.food || 0) + ff;
      DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 140, '农田收成 +' + fy + ' 木 +' + ff + ' 粮', '#9fd07a');
    }
    // v12 粮食：每名居民黎明耗粮 1（林夜+张西号+流民），缺粮人心浮动
    var residents = 2 + DL.campPopulation(s.day - 1).d2 + (s.popBonus || 0);
    var needFood = residents * (C.FOOD_PER_RESIDENT || 1);
    if ((s.food || 0) >= needFood) {
      s.food -= needFood;
      DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 176, '口粮 -' + needFood + ' · 余粮 ' + s.food, '#e4d2ac');
    } else {
      var shortFood = needFood - (s.food || 0);
      s.food = 0;
      s.coreHp = Math.max(1, s.coreHp - Math.min(10, shortFood * 2));
      DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 176, '缺粮 ' + shortFood + ' · 人心浮动（建农田！）', '#ff9a80');
      DL.UI.toast(s, '粮食不足：' + residents + ' 人需粮 ' + needFood + ' · 建农田产粮');
    }
    var pop = DL.campPopulation(s.day - 1).d2 + (s.popBonus || 0);
    if (pop > 0) {
      var cap = DL.Base.shelterCap(s);
      if (cap >= pop) {
        s.coreHp = Math.min(s.coreMax, s.coreHp + 3);
        DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 158, '流民躲进居民房 · 人心安稳', '#ffd58a');
      } else if (cap > 0) {
        DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 158, '居民房不够住 · 部分流民露宿', '#ffb09e');
      } else {
        var loss = Math.min(14, pop * C.SHELTER_LOSS);
        s.coreHp = Math.max(1, s.coreHp - loss);
        DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 158, '无居民房庇护 · 流民遭诡物所伤（诡火-' + loss + '）', '#ff9a80');
      }
    }
    DL.Map.spawnResources(s);
    if (DL.V30) DL.V30.onDawn(s);
    DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 48, '+' + heal + ' 诡火', '#ffb45e');
    DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 66, '护罩恢复 +' + shieldRestore, '#ff8a7a');
    DL.Audio.dawn();

    // 第一章通关判定
    if (s.day > C.VICTORY_DAY && !s.victoryShown) {
      s.victoryShown = true;
      s.blessingPending = true;   // v9 天道赐福：翠雨天降，下一夜黎明三选一
      DL.UI.banner('雾亮天明', '第 ' + C.VICTORY_DAY + ' 夜，守住了', 'dawn');
      this.recordBest(s.day - 1);
      this.showVictory();
      return;
    }
    if (s.day === 2) {
      DL.UI.banner('火光引来了人', '71号站的火，荒原上有人看见了 · 诡火恢复 +' + heal, 'dawn');
    } else {
      DL.UI.banner('雾亮天明', '第 ' + s.day + ' 夜将至 · 诡火恢复 +' + heal, 'dawn');
    }
    this.rollDawnEvent();
    this.maybeSpawnVisitor();
    this.maybeShowEvent();
    this.maybeShowBlessing();
    if (!s.eventOpen && s.dawnEvent && s.dawnEvent._fresh) this.showDawnEvent();
    if (!s.eventOpen && DL.V30) DL.V30.maybeStory(s);
    this._updateChapter();   // v7 章节：survive7 等按天数推进
    this.saveGame(true);   // 天亮自动存档（含黎明事件奖励与访客）
  },

  recordBest: function (day) {
    try {
      var best = +(localStorage.getItem('dl_best_day') || 0);
      if (day > best) localStorage.setItem('dl_best_day', day);
    } catch (e) {}
  },

  // ---------- 结算 ----------
  endGame: function () {
    var s = this.state;
    if (s.phase === 'gameover') return;
    s.phase = 'gameover';
    s.shake = 0.8;
    s.buildSel = null;
    DL.UI.buildHint(false);
    DL.UI.hideEvent();
    DL.Audio.setMusicMode('off');
    DL.Audio.hero();
    this.recordBest(s.day);
    var self = this;
    DL.UI.showModal({
      bg: 'gameover', banner: 'danger',
      kicker: '永夜吞没了诡火',
      title: '诡火熄灭',
      desc: '你撑到了第 ' + s.day + ' 夜。火灭了，但荒原上还会有人重新点火。',
      stats: [
        { k: '撑到', v: '第 ' + s.day + ' 夜' },
        { k: '击退', v: s.kills + ' 只' },
        { k: '同伴', v: s.heroes.length + ' 人' },
        { k: '燃命', v: s.lost.length + ' 人' }
      ],
      primary: { label: '重整旗鼓，重新守夜', fn: function () { self.startGame(true); } }
    });
  },

  showVictory: function () {
    var s = this.state, C = DL.CONFIG, self = this;
    DL.Audio.victory();
    DL.UI.showModal({
      banner: 'dawn', kicker: '第一章 · 朔风荒原 · 通关',
      title: '巨城之路，为你而开',
      desc: '你守住了第 ' + C.VICTORY_DAY + ' 夜。荒原营地亮起的火，被更远的地方看见了，流民正成队赶来。第二章「立城」已开启：李青明、修行者、势力城池与第9夜雨季怪潮都在前方。',
      stats: [
        { k: '击退', v: s.kills + ' 只' },
        { k: '同伴', v: s.heroes.length + ' 人' },
        { k: '已逝', v: s.lost.length + ' 人' },
        { k: '诡火', v: Math.ceil(s.coreHp) + ' / ' + s.coreMax }
      ],
      primary: { label: '继续守夜 · 无尽模式', fn: function () { DL.UI.hideModal(); self.maybeShowEvent(); } },
      secondary: { label: '重新开始', fn: function () { DL.UI.hideModal(); self.startGame(true); } }
    });
  },

  castSkill: function () { return false; }, // 主角技能已删除（兼容旧调用）

  // 黎明随机事件（种子随机）：馈赠/拾荒/诡石矿脉/寒潮/商队/犬群踪迹
  rollDawnEvent: function () {
    var s = this.state;
    if (s.day < 2) return null;
    var rng = DL.makeRng((s.worldSeed || 1) ^ Math.imul(s.day, 6151));
    var roll = rng();
    var ev = null;
    if (roll < 0.16) {
      var w = 12 + Math.floor(rng() * 14), st = 8 + Math.floor(rng() * 10);
      s.wood += w; s.stone += st;
      ev = { banner: 'dawn', title: '流民馈赠', text: '夜里被火光护住的旅人留下了木' + w + ' 石' + st };
    } else if (roll < 0.32) {
      var sc = 6 + Math.floor(rng() * 8);
      s.stone += sc;
      ev = { banner: 'explore', title: '拾荒发现', text: '巡逻队在残垣里挖出石料 +' + sc + '（诡石只靠杀诡）' };
    } else if (roll < 0.44) {
      s.dmgBonus = (s.dmgBonus || 0) + 1;
      ev = { banner: 'explore', title: '诡石矿脉', text: '营地边露出一条小矿脉，林夜武器淬火，攻击 +1' };
    } else if (roll < 0.56) {
      var dmgS = Math.round((s.shieldMax || 340) * 0.12);
      s.shieldHp = Math.max(0, (s.shieldHp || 0) - dmgS);
      ev = { banner: 'danger', title: '寒潮裂罩', text: '极寒夜冻裂了庇护罩，护罩 -' + dmgS + '（白天添薪可修）' };
    } else if (roll < 0.7) {
      var gain = 18 + Math.floor(rng() * 16);
      s.wood += gain;
      ev = { banner: 'auction', title: '荒原商队', text: '商队在站里过夜，留下木材 +' + gain + ' 抵宿费' };
    } else if (roll < 0.82) {
      s._extraWalkers = 3;
      ev = { banner: 'danger', title: '犬群踪迹', text: '罩外发现成片犬爪印——今夜多 3 只尸犬，提前布防！' };
    }
    if (ev) {
      ev._fresh = true; // v27 黎明事件弹窗（若无招募/拍卖/赐福抢先）
      s.dawnEvent = ev;
      DL.UI.toast(s, '【' + ev.title + '】' + ev.text);
      DL.Map.addFloat(s, DL.CONFIG.CORE_X, DL.CONFIG.CORE_Y - 104, ev.title, '#ffd58a');
    }
    return ev;
  },

  // v27 黎明随机事件弹窗：背景横幅按事件类型，奖励已在 rollDawnEvent 入账
  showDawnEvent: function () {
    var s = this.state, self = this, ev = s.dawnEvent;
    if (!ev) return;
    ev._fresh = false; s.eventOpen = true;
    DL.UI.showEvent(
      { img: '', banner: ev.banner || 'dawn', name: ev.title, role: '黎明随机事件',
        bg: ev.text, quote: '「雾亮天明，火还在。」' },
      '黎明事件', '', [
        { label: '知道了', sub: '继续布防，迎接下一夜',
          onClick: function () { DL.Audio.click(); self.closeEvent(); } }
      ]);
  },

  // 伪人访客：有时诡物假扮流民混入营地，有时只是古怪的真流民。
  // 玩家点访客盘问看破绽，决定驱逐或收留；放任伪人入夜会搞破坏+现形。
  maybeSpawnVisitor: function () {
    var s = this.state;
    s.visitor = null;
    if (s.day < 3) return null;
    var rng = DL.makeRng((s.worldSeed || 1) ^ Math.imul(s.day, 8191));
    if (rng() > 0.55) return null;
    var names = ['老周', '阿槐', '沈婆', '小满', '陈三', '阿萝', '铁柱', '青禾'];
    var flaws = [
      { id: 'shadow', tell: '他的影子朝着火的方向倒——正常人的影子都背着火。', real: '他站得离火很远，影子被火光拉得很长，看着怪，其实没毛病。' },
      { id: 'fire', tell: '他把手伸进火苗里烤了半天，一点不怕烫，皮肤都没红。', real: '他烤火时缩着手，烫得直抽气，是活人怕烫的样子。' },
      { id: 'repeat', tell: '问他从哪来，他把同一句话原样重复了三遍，语调一模一样。', real: '他说话结巴，同一句说了两遍，是紧张，不是复读。' },
      { id: 'eyes', tell: '火光映在他眼睛里，反的是红光——像罩外诡物的眼睛。', real: '他眼睛里有血丝，火光映着发红，是熬了几夜没睡。' },
      { id: 'breath', tell: '这么冷的天，营里人人哈白气，他嘴边一点白雾都没有。', real: '他哈出的白气很淡，是饿得太久、气息弱。' },
      { id: 'name', tell: '问他名字，他先愣了两秒，像在现编；再问一遍，名字变了。', real: '他报了名字又改口，是小名和大名混着叫，乡下人常这样。' }
    ];
    var flaw = flaws[Math.floor(rng() * flaws.length)];
    var isImpostor = rng() < 0.62;
    var ang = rng() * Math.PI * 2;
    s.visitor = {
      name: names[Math.floor(rng() * names.length)],
      isImpostor: isImpostor, flaw: flaw, asked: 0, resolved: false,
      x: DL.CONFIG.CORE_X + Math.cos(ang) * 92,
      y: DL.CONFIG.CORE_Y + Math.sin(ang) * 78,
      seed: rng() * 10
    };
    DL.UI.toast(s, '有访客在火边徘徊——点他盘问，别让伪人混进来');
    return s.visitor;
  },

  openVisitor: function () {
    var s = this.state, self = this, v = s.visitor;
    if (!v || v.resolved) return;
    s.eventOpen = true;
    var clue = v.asked === 0
      ? '一个自称「' + v.name + '」的流民蹲在火边。张西号压低声音：领主，这人有点不对劲，你仔细看看。'
      : (v.isImpostor ? v.flaw.tell : v.flaw.real);
    DL.UI.showEvent(
      { img: '', banner: 'refugees', name: v.name, role: '访客 · 真伪难辨', bg: clue,
        quote: v.asked === 0 ? '「领主……让我在火边睡一夜吧。」' : '「我、我真的是人啊……」' },
      '伪人疑云', v.asked === 0 ? '先盘问看破绽，再决定驱逐还是收留' : '破绽已露：你怎么判？',
      [
        {
          label: v.asked === 0 ? '盘问他' : '驱逐出营',
          sub: v.asked === 0 ? '看细节破绽' : '宁可错杀？判错会寒了人心',
          onClick: function () {
            if (v.asked === 0) { v.asked = 1; DL.Audio.click(); self.openVisitor(); return; }
            self.resolveVisitor(false);
          }
        },
        {
          label: '收留他', sub: '真流民会报恩，伪人入夜会搞破坏', cls: 'ghost',
          onClick: function () { self.resolveVisitor(true); }
        }
      ]);
  },

  resolveVisitor: function (keep) {
    var s = this.state, v = s.visitor;
    if (!v) { this.closeEvent(); return; }
    v.resolved = true;
    if (keep && !v.isImpostor) {
      s.wood += 14; s.stone += 8;
      DL.UI.toast(s, v.name + ' 是真流民，感恩留下木14 石8，营里人心更稳');
      DL.Audio.dawn();
      s.visitor = null;
    } else if (!keep && v.isImpostor) {
      DL.UI.toast(s, '识破伪人！' + v.name + ' 现出黑雾原形逃窜（诡石须击杀才掉）');
      DL.Map.addSparks(s, v.x, v.y, '#ff7a5a', 24);
      DL.Audio.hero();
      s.visitor = null;
    } else if (!keep && !v.isImpostor) {
      s.coreHp = Math.max(1, s.coreHp - 8);
      DL.UI.toast(s, '判错了：' + v.name + ' 是真流民，含泪离去，营里人心浮动（诡火-8）');
      DL.Audio.deny();
      s.visitor = null;
    } else {
      // 收留伪人：先留着，入夜搞破坏
      v.kept = true;
      DL.UI.toast(s, v.name + ' 在火边睡下了……希望你的判断是对的');
      DL.Audio.click();
    }
    this.closeEvent();
  },

  showManual: function () {
    var self = this;
    DL.UI.unlockAudio();
    DL.UI.showModal({
      kicker: '领主手册',
      title: '怎么在永夜里护住一营人',
      desc: '你是林夜，22 岁。驻守67号站整整一个月，临回主城前被未婚妻王鑫与萧炎陷害：他们埋下引诡香、卷走全部诡石，诡潮破站，死伤惨重。你带着替你挡了一爪的副手张西号逃到废弃的71号站，用残存的三枚诡石重新点燃诡火。第一天，站里只有你们两个人；守住第一夜，火光才会引来流民。数百年来一到黑夜诡物便出来猎杀人类，这现象叫做永夜——火在，人在。【v9 设定对齐】营地只留诡火与一座居民房：入夜后非战斗人员会躲进屋里，没有居民房则流民会在永夜里受伤。建筑严格按《三千庇护》前期设定：捕兽夹、农田、袖珍小屋、地刺、哨塔、箭塔、城墙、祭塔；玄武炮塔属后期，需击杀诡将·无面掉蓝图或守满七夜后天道赐福才能造。【v11 迷雾与站点】江北荒原散布着 37 号站点、江北坊市、丘壑王家站、无名山、极寒窟，地图默认被迷雾罩住（文明6式）：只能靠走路抵达（无传送，后期解锁代步工具），亲至冷火盆耗诡石点燃（初级3枚、高级递增）才揭开该区域；基地面板可派遣斥候·阿青先行探索沿途揭图。右上角小地图只显示已揭开区域，未点燃站点不露，点树/石头/物资箱赶去采集，点带光环的【遗迹/流民/诡巢/商队】赶去探索。偶有 Tab 隐藏界面专心看营地。伪昼 06:00–18:00：林夜自动走过去；诡石靠夜里杀诡掉落，靠近自动拾取，黎明自动清扫。张西号第1-2天在火边养伤，第3天起白天跟随、夜里守夜。布局：诡火居中、居民房在侧、防御工事由你自由选点、资源在罩外，赶路和采集都会消耗游戏时间，18:00 自动入夜；点下方建造卡（或按 1-9 / 0 / E），再在营地火光范围内任意空地点击立起建筑（避开祭坛与已有建筑，可自由选址）。城墙不在建造栏：点诡火祭坛，在面板里用诡石打造环状城墙（原著价：10诡石/米×32米=320，升2级1600，后续每米500/1000/2000）。v9.1 起可建范围放宽到整个护罩内缘（黄色圈内任意空地），建筑数量不再受旧槽位数限制；点圈外只会提示「离诡火太远」而不会取消选卡，选卡时 Esc / 右键取消。若你远在荒原，选建造卡时镜头会自动回到 71 号站营地，方便就地布防。按 V 或「入城走走」切 3D 第一人称，在71号站里走动，点「布防」切回俯视。入夜：尸犬群从黑雾涌来（四足黑甲红眼），第3夜起精英尸犬王·獠会扑击护罩、召唤小犬，击杀掉诡石+装备。诡潮先扑击庇护罩——护罩有血量（HUD 红条），罩不破诡物进不了营，箭塔与你在罩内迎敌；罩破了它们才会拆建筑、扑篝火。白天「添薪续火」耗木/石/诡石同时回诡火并修复护罩，黎明护罩也会自动恢复一部分。环状城墙撑起护罩上限，罩破后诡物被挡在墙外啃墙（3级荆棘反甲/4级诡血纹路回血/5级禁飞）；哨塔为全塔提供射程加成，农田黎明收粮，捕兽夹与地刺贴地猎诡，祭塔献祭尸体多产诡石。点任意建筑可看攻击/射程/血量并升级（最高 Lv.3）。双指捏合缩放、拖动平移画面，右下 ∨ 可收起界面。黎明随机事件，夜晚异象与主攻方向随机；建造栏按前期设定排列（箭塔/捕兽夹/农田/居民房/地刺/哨塔/祭塔/添薪续火；城墙与诡火升级在祭坛面板，只耗诡石：诡火1→2需10、5→6需500、6→7需1000+天材地宝，每次升级三选一方向），扩建营地从孤站升到巨城（可建范围扩大、罩扩大、新建筑解锁）；夜里靠箭塔与护罩迎敌，连杀有奖励；点塔可切换索敌（最近/精英优先/残血收割）；有时访客混入营地，点他盘问看破绽（影子/眼睛/白气/话术），伪人放任入夜会搞破坏现形，真流民误逐会寒人心；右上角图鉴击杀解锁，雾行者/裂口诡/骨翼诡（飞越护罩）等新诡物逐夜登场。守满 7 夜通关第一章，之后无尽模式继续扩建。【v14.0】前人遗箱稀有化（每天至多1只远荒、70/25/5稀有度、开3次耗尽）；遗迹/废弃站点/宝箱花时间+粮食搜刮，掉宝箱物资/异宝/蓝图；可攻打丘壑王家站·外寨（城墙400+守军，不直接掉诡石，夜里诡潮报复）；可采集资源高饱和+金色脚环，装饰物压扁低透明无环；护罩原著红（白天#C92A2A夜晚#FF3B30）分层菲涅尔+72段呼吸环+12符文。【v11.0】资源置顶偏左缩小、小地图靠最右、建造钮缩小；UI 换磨砂青石+阴刻金线；地面镜像平铺无分界线；删传送纯走路，迷雾按站点点火揭图，可派斥候探索。【v10.7 入夜自动】入夜按钮已移除：18:00 夜幕自动降临，距入夜 2 小时/1 小时/30 分钟各提醒一次；面板任一时刻只开一个，点空白处收起。【v10.6 界面精简】页面只留骨架：左上时钟（图案）+天数，顶部图标资源条（🪵🪨+红晶诡石），右上小地图与图鉴书（教学/怪物/种子/蓝图/武器/科技）；底部建造钮打开建筑列表，右下基地图打开基地面板（进入站点/居民/添薪/存档/设置），中央诡火点开才显示站点信息。\n【v10.5 居民与光照】精进/燃命不再固定弹窗：点诡火祭坛→「居民」面板，自己选人精进或自愿燃命（二次确认）；场景光照随清晨/上午/中午/下午/黄昏/入夜平滑变化，2D 与入城 3D 同步；入城左上「返回营地」；图鉴在右下小钮组。\n【v10.4 诡火与城墙】画质只留高画质/流畅画质两档且真实生效；诡火可升级（安全区扩大、震慑增强、三选一方向），环状城墙移入诡火祭坛面板按原著诡石价建造升级。【v10.3 风格化等距建筑重制】13类建筑统一为暖木、冷石、黄铜与朱红的 stylized fantasy 识别语言，强化轮廓和高对比细节；箭塔改为无屋顶开放式高架平台，顶部自动床弩成为视觉焦点，四柱支撑、开放护栏、箭槽与军旗清晰可见。原有等距静态烘焙、动态床弩朝向、建筑等级与入城专属模型继续保留；存档和战斗规则不变。设置面板「3D 建筑」仍可一键切回旧版绘制。',
      stats: [
        { k: '移动 / 采集', v: '点地面移动 · 点资源采集 · 双指缩放拖动看全景' },
        { k: '建造 / 升级', v: '1-9 选卡 → 点营地空地自由选址；点建筑升级/切索敌' },
        { k: '图鉴', v: '右上图鉴 · 点访客盘问真伪' },
        { k: '进入站点 / 入夜', v: '基地面板进入站点 · 18:00 自动入夜（提前提醒）' },
        { k: '3D 建筑', v: '设置里切换立体建模 / 旧版扁平绘制' },
        { k: '取消', v: '右键 / Esc' }
      ],
      primary: { label: '明白了', fn: function () { DL.UI.hideModal(); } }
    });
  },

  // ---------- 角色事件 ----------
  // v9 天道赐福：设定集「翠雨天降 / 天道赐福」，守满七夜后百息内任选其一。
  // 是后期玄武炮塔蓝图的第二条获取路径（另一条为击杀诡将·无面掉落）。
  maybeShowBlessing: function () {
    var s = this.state, self = this;
    if (!s.blessingPending || s.eventOpen) return;
    s.blessingPending = false;
    s.eventOpen = true;
    var linye = DL.Assets && DL.Assets.img && DL.Assets.img.linye;
    var info = { img: linye ? linye.src : '', banner: 'blessing', name: '天道赐福', role: '翠雨天降',
      bg: '雨季终结时的天道异象，巨城镇守江北后触发。', quote: '「万物刍狗，天地同寿」' };
    var unlocked = DL.Base.isBlueprintUnlocked(s, 'cannon');
    DL.UI.showEvent(info, '天道赐福 · 百息内任选其一', '满级建筑可获三选一效果', [
      { label: unlocked ? '蓝图已在手 · 改赐物资' : '玄武炮塔蓝图',
        sub: unlocked ? '木 +60 石 +45' : '解锁后期建筑「玄武炮塔」的建造蓝图',
        onClick: function () {
          if (!unlocked) DL.Base.unlockBlueprint(s, 'cannon');
          else { s.wood += 60; s.stone += 45; DL.UI.toast(s, '天道赐福 · 木+60 石+45'); }
          DL.Audio.dawn(); self.closeEvent();
        } },
      { label: '物资 + 诡火回满', sub: '立刻补足守夜消耗，稳住下一夜', cls: 'ghost',
        onClick: function () {
          s.wood += 50; s.stone += 40; s.coreHp = s.coreMax;
          s.shieldHp = s.shieldMax || DL.CONFIG.SHIELD_MAX_HP;
          DL.UI.toast(s, '天道赐福 · 木+50 石+40，诡火与护罩回满');
          DL.Audio.dawn(); self.closeEvent();
        } }
    ]);
  },

  // v13 江北拍卖会（大事件）：点燃江北坊市后每7天大拍，诡石竞价蓝图/异宝/粮仓
  maybeShowAuction: function () {
    var s = this.state, self = this;
    if (!s || s.eventOpen || s.phase !== 'day') return false;
    if (!(s.stations || {}).market || !s.auctionUnlocked) return false; // 剧情解锁：点燃江北坊市后开启
    if (s.day % 7 !== 0 || s._auctionDay === s.day) return false;
    s._auctionDay = s.day; s.eventOpen = true;
    var lots = [
      { label: '竞拍【蓝图图卷】· 起价 25 诡石', sub: '随机未拥有蓝图（箭塔/城墙/农田/玄武炮）', cost: 25,
        buy: function () { return self._grantDrop(s, Math.random, 1, 0); } },
      { label: '竞拍【天材地宝·诡草】· 起价 18 诡石', sub: '诡火升7级材料', cost: 18,
        buy: function () { s.treasure = (s.treasure || 0) + 1; return '天材地宝 +1'; } },
      { label: '竞拍【粮仓整包】· 起价 12 诡石', sub: '粮食 +60 木 +30', cost: 12,
        buy: function () { s.food = (s.food || 0) + 60; s.wood += 30; return '粮 +60 木 +30'; } }
    ];
    var opts = lots.map(function (lot) {
      return { label: lot.label, sub: lot.sub + '（现有诡石 ' + s.scrap + '）', lack: s.scrap < lot.cost,
        onClick: function () {
          if (s.scrap < lot.cost) { DL.Audio.deny(); DL.UI.toast(s, '诡石不足，拍不下'); return; }
          var got = lot.buy();
          if (!got) { DL.UI.toast(s, '图卷已被人拍走，诡石未扣'); DL.Audio.deny(); return; }
          s.scrap -= lot.cost;
          DL.UI.toast(s, '落槌成交 · ' + got);
          DL.Audio.dawn(); self.closeEvent();
        } };
    });
    opts.push({ label: '只看不拍', sub: '江北主城的热闹，看看也好', cls: 'ghost',
      onClick: function () { DL.Audio.click(); self.closeEvent(); } });
    var leak = '';
    if (Math.random() < 0.3) { // NPC 偶尔漏口风：宝物位置/小道消息
      var tips = ['邻座散人领主压低声音：「荒原深处有前人遗箱，史诗箱底藏异宝。」',
        '坊市伙计漏口风：「废弃站点搜刮前带够粮，图卷就压在冷火盆下。」',
        '王家管事冷笑：「外寨粮仓堆满了——就看谁敢来取。」',
        '老站长提醒：「拍卖图卷别上头，诡火升级才是命根子。」'];
      leak = tips[Math.floor(Math.random() * tips.length)];
    }
    DL.UI.showEvent({ img: '', banner: 'auction', name: '江北拍卖会', role: '江北主城 · 坊市大拍（自愿参加）',
      bg: '江北主城灯火通明，各站站长云集——荒原孤站与主城繁华天壤之别。' + (leak ? ' ' + leak : ''),
      quote: '「诡石开道，价高者得。」' }, '拍卖会 · 三件拍品', '诡石竞价，落槌即得', opts);
    return true;
  },

  maybeShowEvent: function () {
    var s = this.state, self = this;
    var ev = DL.Heroes.eventForDay(s);
    if (!ev && this.maybeShowAuction()) return; // 招募优先
    if (!ev) { if (DL.V30) DL.V30.maybeStory(s); return; }
    var info = ev.info;
    info.banner = 'refugees'; // v27 流民投奔横幅
    s.eventOpen = true;
    if (ev.kind === 'recruit') {
      var rLack = [];
      if (s.wood < 16) rLack.push('木' + (16 - s.wood));
      if (s.stone < 6) rLack.push('石' + (6 - s.stone));
      DL.UI.showEvent(info, '流民投奔', '入营后被动：' + info.t1Text, [
        {
          label: '迎入营中', lack: rLack.length > 0,
          sub: '16 木 / 6 石（现有 木' + s.wood + ' 石' + s.stone + '）' +
            (rLack.length ? ' · <em class="lack">资源不足，还差 ' + rLack.join(' ') + '</em>' : ''),
          onClick: function (e) {
            if (DL.Heroes.recruit(s, info.id)) {
              DL.Audio.build();
              self.closeEvent();
              DL.UI.toast(s, info.name + ' 加入了营地');
            } else {
              DL.Audio.deny();
              var lk = [];
              if (s.wood < 16) lk.push('木' + (16 - s.wood));
              if (s.stone < 6) lk.push('石' + (6 - s.stone));
              DL.UI.toast(s, '资源不足，无法招募：还差 ' + lk.join(' ') + '（需要 16 木 / 6 石）');
              var btn = e && e.currentTarget;
              if (btn && btn.classList) { btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake'); }
            }
          }
        },
        {
          label: '任他离去', sub: '荒原会替你记住', cls: 'ghost',
          onClick: function () { DL.Audio.click(); self.closeEvent(); }
        }
      ]);
    }
    // v10.5：精进/燃命已移入诡火祭坛「居民」面板，玩家自愿选择，此处不再弹窗。
  },

  closeEvent: function () {
    this.state.eventOpen = false;
    DL.UI.hideEvent();
  },

  // ---------- 输入 ----------
  bindInput: function () {
    var self = this;
    window.addEventListener('keydown', function (e) {
      var k = e.key.toLowerCase();
      self.keys[k] = true;
      if (e.key === 'Tab') { e.preventDefault(); self.toggleImmersive(); return; }  // v7 沉浸模式
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].indexOf(k) >= 0) e.preventDefault();
      if (self.nightTransition) { self.skipNightTransition(); return; }
      if (!self.state) return;
      var s = self.state;
      if (s.eventOpen || s.cinematic) return;
      // v9 建造快捷键跟随 BUILD_ORDER（1-9 / 0 / E）
      var bo = DL.CONFIG.BUILD_ORDER || [], kb = ['1','2','3','4','5','6','7','8','9','0','e','r','t','y','u'];
      for (var bi2 = 0; bi2 < bo.length && bi2 < kb.length; bi2++) {
        if (k === kb[bi2]) { self.selectBuild(bo[bi2]); break; }
      }
      if (k === 'escape') {
        if (s.view === '3d') self.exitCamp();
        else if (s.buildSel) self.cancelBuild();
        else if (self.anyPanelOpen()) self.closePanels();
        else self.cancelAction(true);
      }
      if (k === 'v') { if (s.view === '3d') self.exitCamp(); else self.enterCamp(); }
      // v10.8 入夜按钮封杀：空格不再入夜，18:00 自动降临
    });
    window.addEventListener('keyup', function (e) { self.keys[e.key.toLowerCase()] = false; });

  },

  // v13 探索频道： tiers 时间+粮食；攻寨先打墙400+守军
  _startExplore: function (s, site) {
    if (site.done || (s.exploring && s.exploring.site === site)) return false;
    var cfg = DL.CONFIG.SITES[site.type];
    var foodCost = cfg.foodCost || 0;
    if ((s.food || 0) < foodCost) { DL.UI.toast(s, '粮食不足 · 探索' + cfg.name + '需粮 ' + foodCost); return false; }
    s.food -= foodCost;
    if (site.type === 'faction' && site.wallHp == null) site.wallHp = cfg.wallHp || 400;
    s.exploring = { site: site, t: 0, dur: cfg.channelSec || 5, foodCost: foodCost };
    s.actionText = (site.type === 'faction' ? '攻打' : '探索中 · ') + cfg.name + '（耗粮' + foodCost + '）';
    return true;
  },
  _tickExplore: function (s, dt) {
    if (!s.exploring) return;
    var ex = s.exploring, site = ex.site;
    if (s.phase !== 'day') { s.food = (s.food || 0) + (ex.foodCost || 0); s.exploring = null; return; }
    var pdx = s.player.x - site.x, pdy = s.player.y - site.y;
    if (pdx * pdx + pdy * pdy > 90 * 90) {
      s.food = (s.food || 0) + (ex.foodCost || 0); s.exploring = null;
      DL.UI.toast(s, '离开现场，搜刮中断（粮食退回）'); return;
    }
    if (site.type === 'faction') { // 墙400：林夜+张西号合力约50dps，守军反伤诡火
      site.wallHp -= 50 * dt;
      ex.t = ex.dur * Math.min(1, 1 - Math.max(0, site.wallHp) / 400);
      if (Math.random() < dt * 0.5) s.coreHp = Math.max(1, s.coreHp - 2);
      s.actionText = '攻打丘壑王家站·外寨 · 城墙 ' + Math.max(0, Math.ceil(site.wallHp)) + '/400';
      if (site.wallHp <= 0) { s.exploring = null; this._exploreSite(s, site); }
      return;
    }
    ex.t += dt;
    if (ex.t >= ex.dur) { s.exploring = null; this._exploreSite(s, site); }
  },
  // v13 掉落：蓝图/异宝（诡石不直接掉，守原著）
  _grantDrop: function (s, r, bpChance, treasureChance) {
    var C = DL.CONFIG, out = '';
    if (r() < bpChance) {
      s.blueprintsOwned = s.blueprintsOwned || [];
      var pool = C.DROP_BLUEPRINTS.filter(function (b) { return s.blueprintsOwned.indexOf(b.id) < 0; });
      if (pool.length) {
        var bp = pool[Math.floor(r() * pool.length)];
        s.blueprintsOwned.push(bp.id);
        if (bp.id === 'bp_tower') s.towerDmgBonus = (s.towerDmgBonus || 0) + 0.10;
        if (bp.id === 'bp_wall') { s.shieldMax = (s.shieldMax || C.SHIELD_MAX_HP) + 40; s.shieldHp = (s.shieldHp || 0) + 40; }
        if (bp.id === 'bp_cannon') { s.blueprints = s.blueprints || {}; s.blueprints.cannon = 1; }
        out += ' 【蓝图】' + bp.name + '（' + bp.desc + '）';
      }
    }
    if (r() < treasureChance) {
      var tr = C.DROP_TREASURES[Math.floor(r() * C.DROP_TREASURES.length)];
      if (tr.id === 'treasure') s.treasure = (s.treasure || 0) + 1;
      else { s.seeds = s.seeds || {}; s.seeds[tr.id] = (s.seeds[tr.id] || 0) + 1; }
      out += ' 【异宝】' + tr.name;
    }
    return out;
  },

  // v7 核心玩法：探索荒原点，消耗游戏时间后按类型触发奖励/剧情。
  _exploreSite: function (s, site) {
    if (site.done) return;                      // 一次性，防重复领取
    site.done = true;
    var C = DL.CONFIG, cfg = C.SITES[site.type];
    // 探索消耗白天时间（costMin 游戏分钟折算到 dayTimer）
    var secRatio = (C.DAY_END_MIN - C.DAY_START_MIN) / C.DAY_DURATION;
    s.dayTimer = Math.max(0, s.dayTimer - (cfg.costMin / secRatio));
    var r = DL.makeRng((s.worldSeed || 1) ^ Math.imul(s.day * 97 + Math.round(site.x), 2654435761));
    var title = '', msg = '', tone = 'good';
    if (site.type === 'ruin') {
      var gain = 10 + Math.floor(r() * 10);
      s.stone += gain;
      s.seeds = s.seeds || {}; s.seeds.monkeyshroom = (s.seeds.monkeyshroom || 0) + 1;
      title = '荒原遗迹';
      msg = '倒塌的古驿站里，你从碎砖下翻出石料 +' + gain + '，还找到一包猴头菇种子（农田异宝）。残碑上刻着：「永夜已三百载，唯火不灭。」';
    } else if (site.type === 'refugees') {
      var wood = 12 + Math.floor(r() * 10);
      s.wood += wood;
      s.popBonus = (s.popBonus || 0) + 1;
      title = '流民营地';
      msg = '几名流民围着火堆。你分给他们木柴（+' + wood + '归还），说动一人前往71号站入伙。营地人口 +1。';
      if (s.heroes.length < 3 && r() < 0.5) {
        msg += ' 其中有个身手利落的，愿意听你调遣。';
      }
    } else if (site.type === 'lair') {
      var loot = 14 + Math.floor(r() * 12);
      var cost = 8 + Math.floor(r() * 6);
      s.wood += loot;
      s.seeds = s.seeds || {}; s.seeds.wormseed = (s.seeds.wormseed || 0) + 1;
      s.coreHp = Math.max(1, s.coreHp - cost);
      title = '诡物巢穴';
      msg = '你烧掉了巢穴，夺回木材 +' + loot + ' 与一枚肉诡子母种，但被扑出的诡物抓伤，诡火 -' + cost + '。（诡石须击杀诡物才掉）';
      tone = 'warn';
    } else if (site.type === 'caravan') {
      var spend = Math.min(s.wood, 10);
      s.wood -= spend;
      var stone = spend + 4 + Math.floor(r() * 5);
      s.stone += stone;
      title = '荒原商队';
      msg = '行商收下 ' + spend + ' 木材，回赠你 ' + stone + ' 石料。「荒原上，能换的都不算贵。」';
    } else if (site.type === 'abandoned') {
      var aw = 14 + Math.floor(r() * 12), as = 12 + Math.floor(r() * 10), af = 8 + Math.floor(r() * 8);
      s.wood += aw; s.stone += as; s.food = (s.food || 0) + af;
      title = '废弃站点';
      msg = '冷火盆下压着前人的补给：木 +' + aw + ' 石 +' + as + ' 粮 +' + af + '。' + this._grantDrop(s, r, 0.22, 0.35);
    } else if (site.type === 'chest') {
      var cw = 18 + Math.floor(r() * 14), cs = 14 + Math.floor(r() * 12), cf = 10 + Math.floor(r() * 10);
      s.wood += cw; s.stone += cs; s.food = (s.food || 0) + cf;
      title = '荒原宝箱';
      msg = '铁箍宝箱撬开：木 +' + cw + ' 石 +' + cs + ' 粮 +' + cf + '。' + this._grantDrop(s, r, 0.30, 0.55);
    } else if (site.type === 'faction') {
      var fw = 30 + Math.floor(r() * 20), fs = 24 + Math.floor(r() * 16), ff = 26 + Math.floor(r() * 16);
      s.wood += fw; s.stone += fs; s.food = (s.food || 0) + ff;
      s.factionsDefeated = (s.factionsDefeated || 0) + 1;
      s.factionAnger = (s.factionAnger || 0) + 1; // 夜里诡潮报复（不直接掉诡石）
      title = '攻陷丘壑王家站·外寨';
      msg = '城墙告破，粮仓易主：木 +' + fw + ' 石 +' + fs + ' 粮 +' + ff + '。' + this._grantDrop(s, r, 0.45, 0.40) + ' 王家记仇，今夜诡潮会更凶。';
      tone = 'warn';
    }
    if (site.type === 'ruin' || site.type === 'lair') msg += this._grantDrop(s, r, 0.15, 0.20);
    // 章节进度：探索过任意点
    s.explored = (s.explored || 0) + 1;
    // v27 探索/遗箱结果弹窗 + 背景横幅（按站点类型）
    var bannerKey = { ruin: 'explore', abandoned: 'explore', chest: 'explore',
      refugees: 'refugees', caravan: 'auction', lair: 'danger', faction: 'danger' }[site.type] || 'explore';
    s.eventOpen = true;
    var self = this;
    DL.UI.showEvent(
      { img: '', banner: bannerKey, name: title, role: '荒原探索',
        bg: msg, quote: tone === 'warn' ? '「荒原从不白给。」' : '「火光之外，也有人留过东西。」' },
      '探索发现', '', [
        { label: '收下', sub: '继续赶路，天黑前回营',
          onClick: function () { DL.Audio.click(); self.closeEvent();
            if (site.type === 'ruin') self.maybeChestLottery(s, '探索遗迹', 0.4);
            else if (site.type === 'abandoned') self.maybeChestLottery(s, '探索废弃站点', 0.35); } }
      ]);
    DL.Audio.click();
    this._refreshActionText();
    this._updateChapter();
  },

  // v7 章节任务链：检查当前目标是否达成，达成则推进并给奖励提示。
  _updateChapter: function () {
    var s = this.state;
    if (!s || s.chapter >= DL.CONFIG.CHAPTERS.length) return;
    var ch = DL.CONFIG.CHAPTERS[s.chapter];
    var done = false;
    switch (ch.check) {
      case 'buildAny':   done = s.buildings.length >= 1; break;
      case 'exploreAny': done = (s.explored || 0) >= 1; break;
      case 'buildWall':  done = (s.wallLv || 0) >= 1 || s.buildings.some(function (b) { return b.type === 'wall'; }); break;
      case 'survive7':   done = s.day >= 8; break;
      case 'tier3':      done = (s.campTier || 1) >= 3; break;
      case 'tier5':      done = (s.campTier || 1) >= 5; break;
    }
    if (!done) return;
    var title = '章节达成 · ' + ch.title;
    var next = DL.CONFIG.CHAPTERS[s.chapter + 1];
    var msg = ch.desc + (next ? ' 下一目标：' + next.title + '。' : ' 第一章全部完成。');
    s.chapter++;
    DL.UI.banner(title, msg, 'good');
  },

  // ---------- 更新 ----------
  updatePlayer: function (dt) {
    var s = this.state, p = s.player, C = DL.CONFIG;
    var mountMul = (C.MOUNTS && C.MOUNTS[s.mount || 'walk']) ? C.MOUNTS[s.mount || 'walk'].speedMul : 1;
    var speed = C.PLAYER_SPEED * mountMul * DL.Heroes.buffs(s).moveMul * DL.weatherMods(s).move;
    var dx = 0, dy = 0, k = this.keys; p.moving = false; if (!s.gatherNode) p.state = 'idle';
    if (k['a'] || k['arrowleft']) dx -= 1;
    if (k['d'] || k['arrowright']) dx += 1;
    if (k['w'] || k['arrowup']) dy -= 1;
    if (k['s'] || k['arrowdown']) dy += 1;
    if (dx || dy) {
      // 键盘手动移动取消点击目标
      s.moveTarget = null; s.gatherNode = null; s.actionText = '';
      var len = Math.hypot(dx, dy);
      dx /= len; dy /= len;
      p.x += dx * speed * dt;
      p.y += dy * speed * dt;
      p.faceX = dx; p.faceY = dy; p.moving = true; p.state = 'walk';
    } else if (s.moveTarget) {
      var t = s.moveTarget;
      if (t.node && (s.nodes.indexOf(t.node) < 0 || t.node.remain <= 0)) {
        s.moveTarget = null; s.actionText = '';
      } else if (t.site && t.site.done) {
        s.moveTarget = null; s.actionText = '';
      } else {
        var tx = (t.node || t.site || t.station) ? (t.node || t.site || t.station).x : t.x;
        var ty = (t.node || t.site || t.station) ? (t.node || t.site || t.station).y : t.y;
        var vx = tx - p.x, vy = ty - p.y;
        var dist = Math.hypot(vx, vy);
        var stop = t.node ? C.GATHER_RANGE * 0.75 : (t.site ? 40 : (t.station ? 70 : 4));
        if (dist > stop) {
          var step = Math.min(dist - stop, speed * dt);
          p.x += vx / dist * step;
          p.y += vy / dist * step;
          p.faceX = vx / dist; p.faceY = vy / dist; p.moving = step > 0.01; p.state = p.moving ? 'walk' : 'idle';
        } else if (t.station) {
          // v11 走到站点：点燃诡火揭图（诡石不足则提示）
          var stn = t.station;
          s.moveTarget = null; p.state='idle'; s.actionText = '';
          this.igniteStation(stn);
        } else if (t.site) {
          // v13 到达探索点：先花时间搜刮/攻寨（频道进度），完成才结算
          var site = t.site;
          s.moveTarget = null; p.state='idle';
          this._startExplore(s, site);
        } else if (!t.node) {
          s.moveTarget = null; s.actionText = '';
        } else {
          // 到点arrive：清moveTarget切gather（动画单一事实源 player.state）
          if (dist > 0.01) { p.faceX = vx / dist; p.faceY = vy / dist; }
          s.gatherNode = t.node; s.moveTarget = null; p.moving = false; p.state = 'gather';
        }
      }
    }
    p.x = Math.max(22, Math.min(C.WORLD_W - 22, p.x));
    p.y = Math.max(22, Math.min(C.WORLD_H - 22, p.y));
    this._refreshActionText();
  },

  // 副手张西号：养伤（第1-2天火边）→ 跟随（白天）→ 守夜（夜里迎敌射击）
  updateZhang: function (dt) {
    var s = this.state, C = DL.CONFIG;
    if (!s.zhang) s.zhang = { x: C.CORE_X + 92, y: C.CORE_Y + 30, mode: 'rest', atkCd: 0, faceX: -0.7, faceY: -0.7, moving: false };
    var z = s.zhang, p = s.player;
    var tx, ty;
    if (s.day <= 2 && s.phase === 'day') {
      z.mode = 'rest'; tx = C.CORE_X + 92; ty = C.CORE_Y + 30;
    } else if (s.phase === 'night') {
      z.mode = 'guard';
      var foe = null, best = 1e9;
      for (var i = 0; i < s.enemies.length; i++) {
        var d = Math.hypot(s.enemies[i].x - C.CORE_X, s.enemies[i].y - C.CORE_Y);
        if (d < best) { best = d; foe = s.enemies[i]; }
      }
      if (foe) {
        var a = Math.atan2(foe.y - C.CORE_Y, foe.x - C.CORE_X);
        var R = DL.Base.shieldRadius(s) - 52;
        tx = C.CORE_X + Math.cos(a) * R; ty = C.CORE_Y + Math.sin(a) * R * 0.94;
        z.faceX = Math.cos(a); z.faceY = Math.sin(a);
        z.atkCd -= dt;
        var fd = Math.hypot(foe.x - z.x, foe.y - z.y);
        if (z.atkCd <= 0 && fd < 190) {
          z.atkCd = 1.15;
          z.atkAnimT = 0.3; z.atkKind = 'slash'; DL.Combat.addTracer(s, z.x, z.y - 26, foe.x, foe.y - 8, '#cfe0f2', 'slash');
          DL.Combat.damageEnemy(s, foe, 7);
          DL.Audio.shoot();
        }
      } else { tx = C.CORE_X + 72; ty = C.CORE_Y + 30; }
    } else {
      z.mode = 'follow';
      tx = p.x - p.faceX * 42 + 14; ty = p.y - p.faceY * 42 + 18;
    }
    var vx = tx - z.x, vy = ty - z.y, dist = Math.hypot(vx, vy);
    z.moving = dist > 7;
    if (z.moving) {
      var sp = (z.mode === 'guard' ? 205 : 190) * dt;
      var step = Math.min(dist, sp);
      z.x += vx / dist * step; z.y += vy / dist * step;
      if (z.mode !== 'guard') { z.faceX = vx / dist; z.faceY = vy / dist; }
    }
  },

  update: function (dt) {
    var s = this.state;
    s.time += dt;
    if (s.shake > 0) s.shake = Math.max(0, s.shake - dt * 1.8);
    // 昼夜色调过渡：夜间压暗，白天回暖
    var target = (s.phase === 'night') ? 1 : (s.phase === 'gameover' ? 1 : 0);
    s.nightBlend += (target - s.nightBlend) * Math.min(1, dt * 1.6);
    DL.Map.updateFx(s, dt);

    if (this.nightTransition) { this._updateNightTransition(dt); return; }
    if (s.phase === 'gameover') return;
    if (s.eventOpen || s.cinematic) return;

    if (s.view !== '3d') {
      this.updatePlayer(dt); this._tickExplore(s, dt);
      this.followPlayer(dt);   // v8 大地图：镜头跟随玩家滚动
    }
    this.updateZhang(dt);
    if (DL.V30) DL.V30.update(s, dt);
    this.updateScout(dt);
    if (s.phase === 'day') {
      // v10.8 时间不等人：3D 站内走动时钟照走，18:00 自动入夜（转场回 2D 守城）
      s.dayTimer -= dt;
      if (s.view !== '3d') DL.Map.updateGather(s, dt, s.gatherNode || (s.moveTarget && s.moveTarget.node)); if (s.gatherNode && s.nodes.indexOf(s.gatherNode) < 0) { s.gatherNode = null; s.player.state = 'idle'; }
      this._nightfallWarn(s);
      if (s.dayTimer <= 0) this.beginNight();
    }
    DL.Base.update(s, dt);
    DL.Combat.update(s, dt);
  },

  render: function () {
    var ctx = this.ctx, s = this.state;
    if (s.view === '3d') {
      DL.Camp3D.syncBuildings(s);
      DL.Camp3D.update(this._dt || 1 / 60, this.keys);
      DL.UI.update(s);
      return;
    }
    // 铺满变换：先清屏，再把 960x540 世界坐标映射到全屏画布
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = s.nightBlend > 0.5 ? '#0d1020' : '#2e4448'; // v29.1 菱形外海色，不再棕色虚空
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.view.scale, 0, 0, this.view.scale, this.view.ox, this.view.oy);
    ctx.save();
    DL.Iso.apply(ctx); // v23 等距斜45，取消俯视
    if (s.shake > 0) {
      ctx.translate((Math.random() - 0.5) * s.shake * 16, (Math.random() - 0.5) * s.shake * 16);
    }
    DL.Map.drawGround(ctx, s); if (DL.Map.drawTerrain) DL.Map.drawTerrain(ctx, s); if (DL.Map.drawRegions) DL.Map.drawRegions(ctx, s);
    DL.Map.drawDecor(ctx, s);
    DL.Map.drawCamp(ctx, s);
    DL.Base.drawSlots(ctx, s);
    DL.Map.drawSites(ctx, s);
    DL.Map.drawNodes(ctx, s);
    DL.Map.drawMoveTarget(ctx, s);
    DL.Base.drawShield(ctx, s);
    DL.Base.drawLights(ctx, s);
    DL.Base.draw(ctx, s);
    DL.Base.drawConstruction(ctx, s);
    DL.Combat.draw(ctx, s);
    DL.Combat.drawSkillFx(ctx, s);
    DL.Map.drawVisitor(ctx, s);
    DL.Combat.drawDrops(ctx, s);
    DL.Map.drawFx(ctx, s);
    DL.Map.drawLighting(ctx, s);
    DL.Map.drawFog(ctx, s);        // v11 迷雾：未点燃区域全黑
    DL.Map.drawStations(ctx, s); if (DL.Map.drawLandmarks) DL.Map.drawLandmarks(ctx, s);   // 站点画在迷雾之上（已揭图才露）
    DL.Map.drawZhang(ctx, s);      // v29.1 人物在墙/屋之后绘制，不被吞只剩腿
    if (DL.V30) DL.V30.draw(ctx, s); // v30 李青明/修行者/雨幕
    DL.drawPlayer(ctx, s.player, s);
    DL.Map.drawScout(ctx, s);
    ctx.restore();
    if (DL.Paper) DL.Paper.overlay(ctx, this.canvas.width, this.canvas.height, s.nightBlend || 0); // v24 纸纹+暗角
    // v8 小地图：降频绘制（每 6 帧一次），点击地图可跳转镜头
    this._mmTick = (this._mmTick || 0) + 1;
    if (this._mmTick % 6 === 0) DL.Map.drawMinimap(s);
    DL.UI.update(s);
  },

  loop: function (t) {
    var rawMs = t - this.lastTime;                 // 真实帧时间（未 clamp），用于动态分辨率评估
    var dt = Math.min(rawMs / 1000, 0.05);
    this._dt = dt;
    this.lastTime = t;
    if (this.state) {
      // v6.4 帧率稳定：进入 3D 时重置采样，切视图的瞬时卡顿不计入
      if (this._lastView !== this.state.view) {
        this._lastView = this.state.view;
        if (this.state.view === '3d' && DL.Perf) DL.Perf.reset();
      }
      // 只在 3D 视图评估帧率（2D 画布很轻，无需动态分辨率）
      if (this.state.view === '3d' && DL.Perf && DL.Perf.enabled && DL.Perf.tick(t, rawMs)) {
        DL.Perf.apply();
      }
      this.update(dt);
      this.render();
      // v6.4 帧率 HUD：开启后仅 3D 视图显示，每 15 帧刷新一次 DOM
      var hud = this._hudEl || (this._hudEl = document.getElementById('perf-hud'));
      if (hud) {
        if (DL.Perf && DL.Perf.hud() && this.state.view === '3d') {
          this._hudTick = (this._hudTick || 0) + 1;
          if (this._hudTick % 15 === 0) {
            var fps = DL.Perf.fps;
            hud.textContent = 'FPS ' + fps + ' · 渲染 ' + Math.round(DL.Perf.scale * 100) + '%';
            hud.style.color = fps >= 50 ? '#7ee787' : (fps >= 35 ? '#ffd866' : '#ff7b72');
          }
          if (hud.style.display === 'none') hud.style.display = 'block';
        } else if (hud.style.display !== 'none') {
          hud.style.display = 'none';
        }
      }
    }
    var self = this;
    requestAnimationFrame(function (nt) { self.loop(nt); });
  }
};

// ---------- 启动 ----------
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', function () { DL.Game.init(); });
} else {
  DL.Game.init();
}
