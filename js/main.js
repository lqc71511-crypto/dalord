// main.js —— 主循环 / 状态机 / 输入（键盘 + 触屏摇杆 + 槽位点击建造）
window.DL = window.DL || {};

DL.Game = {
  state: null,
  canvas: null,
  ctx: null,
  keys: {},
  joy: { active: false, dx: 0, dy: 0 },
  lastTime: 0,

  init: function () {
    var self = this;
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.canvas.width = DL.CONFIG.WORLD_W;
    this.canvas.height = DL.CONFIG.WORLD_H;

    DL.UI.init();
    this.bindInput();
    this.bindCanvas();

    // 标题界面按钮
    document.getElementById('btn-start').addEventListener('click', function () { self.startGame(); });
    document.getElementById('btn-howto').addEventListener('click', function () { self.showManual(); });

    // 最佳记录
    var best = 0;
    try { best = +(localStorage.getItem('dl_best_day') || 0); } catch (e) {}
    var bestEl = document.getElementById('title-best');
    if (bestEl) bestEl.textContent = best > 0 ? '最佳记录：守住第 ' + best + ' 夜' : '尚无记录 · 灯还未点亮';

    // 预加载素材后再启动渲染循环
    DL.Assets.load(function () {
      self.lastTime = performance.now();
      requestAnimationFrame(function (t) { self.loop(t); });
      // 开发/测试用：URL 带 ?play 直接进游戏，可叠加 &night / &event 截图
      if (/[?&]play\b/.test(location.search)) {
        self.startGame();
        if (/[?&]night\b/.test(location.search)) self.beginNight();
        if (/[?&]event\b/.test(location.search)) { self.state.day = 2; self.maybeShowEvent(); }
      }
    });
  },

  // ---------- 开局 ----------
  startGame: function () {
    DL.UI.unlockAudio();
    DL.Audio.init();
    this.resetState();
    document.getElementById('title-screen').classList.add('hidden');
    document.getElementById('game-screen').classList.remove('hidden');
    DL.UI.hideModal();
    DL.Audio.click();
    DL.UI.banner('荒原小站', '第一章 · 永夜庇护所', 'normal');
  },

  resetState: function () {
    var C = DL.CONFIG;
    this.state = {
      phase: 'day',
      day: 1,
      dayTimer: C.DAY_DURATION,
      wood: 50, stone: 34, scrap: 14,
      coreHp: C.CORE_MAX_HP, coreMax: C.CORE_MAX_HP,
      player: DL.createPlayer(),
      nodes: [], buildings: [], enemies: [], tracers: [],
      floaters: [], particles: [],
      wave: null,
      heroes: [], lost: [], dmgBonus: 0,
      kills: 0,
      buildSel: null,
      eventOpen: false, cinematic: false,
      victoryShown: false,
      time: 0, shake: 0, nightBlend: 0, emberT: 0
    };
    DL.Map.spawnResources(this.state);
    DL.UI.hideEvent();
    DL.UI.hideCinematic();
    DL.UI.buildHint(false);
    DL.UI._last = {};
  },

  // ---------- 建造交互 ----------
  selectBuild: function (type) {
    var s = this.state;
    if (!s || s.phase !== 'day' || s.eventOpen || s.cinematic) return;
    if (type === 'repair') { DL.Base.repairCore(s); return; }
    if (s.buildSel === type) { this.cancelBuild(); return; }
    var c = DL.Base.cost(s, type);
    if (!DL.Base.canAfford(s, c)) {
      DL.Audio.deny();
      DL.UI.toast(s, '资源不足：' + DL.CONFIG.BUILD[type].name + ' 需要 ' + c.wood + ' 木 / ' + c.stone + ' 石' + (c.scrap ? ' / ' + c.scrap + ' 铁' : ''));
      return;
    }
    s.buildSel = type;
    DL.Audio.click();
    this.showBuildHint();
  },

  cancelBuild: function () {
    if (!this.state) return;
    this.state.buildSel = null;
    DL.UI.buildHint(false);
  },

  showBuildHint: function () {
    var s = this.state;
    if (!s.buildSel) { DL.UI.buildHint(false); return; }
    DL.UI.buildHint(true, '点击亮起的槽位 · 放置「' + DL.CONFIG.BUILD[s.buildSel].name + '」 · 右键 / Esc 取消');
  },

  bindCanvas: function () {
    var self = this;
    this.canvas.addEventListener('click', function (ev) {
      var s = self.state;
      if (!s || s.phase !== 'day' || s.eventOpen || s.cinematic || !s.buildSel) return;
      var C = DL.CONFIG;
      var rect = self.canvas.getBoundingClientRect();
      // 画布用 object-fit: contain 缩放，需换算掉黑边
      var scale = Math.min(rect.width / C.WORLD_W, rect.height / C.WORLD_H);
      var dw = C.WORLD_W * scale, dh = C.WORLD_H * scale;
      var ox = rect.left + (rect.width - dw) / 2;
      var oy = rect.top + (rect.height - dh) / 2;
      var x = (ev.clientX - ox) / scale;
      var y = (ev.clientY - oy) / scale;
      self.onSlotClick(x, y);
    });
    this.canvas.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
      self.cancelBuild();
    });
  },

  onSlotClick: function (x, y) {
    var s = this.state, C = DL.CONFIG;
    var best = -1, bd = C.BUILD_CLICK_RADIUS;
    for (var i = 0; i < C.SLOT_COUNT; i++) {
      if (DL.Base.buildingAtSlot(s, i)) continue;
      var p = DL.Base.slotPos(i);
      var d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) { DL.UI.toast(s, '请点击亮起的空槽位'); return; }
    var type = s.buildSel;
    if (DL.Base.build(s, type, best)) {
      var c = DL.Base.cost(s, type);
      if (!DL.Base.canAfford(s, c)) this.cancelBuild();
      else this.showBuildHint();
    }
  },

  // ---------- 昼夜切换 ----------
  requestNight: function () {
    var s = this.state;
    if (!s || s.phase !== 'day' || s.eventOpen || s.cinematic) return;
    this.beginNight();
  },

  beginNight: function () {
    var s = this.state;
    var total = DL.Combat.startNight(s);
    s.buildSel = null;
    DL.UI.buildHint(false);
    DL.Audio.night();
    DL.UI.banner('夜幕降临 · 第 ' + s.day + ' 夜', total + ' 道身影正从黑暗里靠近', 'night');
  },

  // 清空本波 → 黎明
  endNight: function () {
    var s = this.state;
    var C = DL.CONFIG;
    s.day++;
    s.phase = 'day';
    s.wave = null;
    s.buildSel = null;
    DL.UI.buildHint(false);
    s.dayTimer = C.DAY_DURATION;

    var buffs = DL.Heroes.buffs(s);
    var heal = C.DAWN_HEAL + buffs.dawnHeal;
    s.coreHp = Math.min(s.coreMax, s.coreHp + heal);
    s.player.hp = s.player.maxHp;
    DL.Map.spawnResources(s);
    DL.Map.addFloat(s, C.CORE_X, C.CORE_Y - 48, '+' + heal + ' 核心', '#7fd0ff');
    DL.Audio.dawn();

    // 第一章通关判定
    if (s.day > C.VICTORY_DAY && !s.victoryShown) {
      s.victoryShown = true;
      DL.UI.banner('黎明降临', '第 ' + C.VICTORY_DAY + ' 夜，守住了', 'dawn');
      this.recordBest(s.day - 1);
      this.showVictory();
      return;
    }
    DL.UI.banner('黎明降临', '第 ' + s.day + ' 夜将至 · 核心恢复 +' + heal, 'dawn');
    this.maybeShowEvent();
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
    DL.Audio.hero();
    this.recordBest(s.day);
    var self = this;
    DL.UI.showModal({
      kicker: '永夜吞没了灯火',
      title: '核心熄灭',
      desc: '你撑到了第 ' + s.day + ' 夜。灯灭了，但明天还会有人重新点火。',
      stats: [
        { k: '撑到', v: '第 ' + s.day + ' 夜' },
        { k: '击退', v: s.kills + ' 只' },
        { k: '同伴', v: s.heroes.length + ' 人' },
        { k: '牺牲', v: s.lost.length + ' 人' }
      ],
      primary: { label: '重整旗鼓，重新守夜', fn: function () { self.startGame(); } }
    });
  },

  showVictory: function () {
    var s = this.state, C = DL.CONFIG, self = this;
    DL.Audio.victory();
    DL.UI.showModal({
      kicker: '第一章 · 荒原小站 · 通关',
      title: '凡域之门，为你而开',
      desc: '你守住了第 ' + C.VICTORY_DAY + ' 夜。荒原小站亮起的灯，被更远的地方看见了。第二章「凡域」还在路上——但永夜没有尽头，你可以继续守下去。',
      stats: [
        { k: '击退', v: s.kills + ' 只' },
        { k: '同伴', v: s.heroes.length + ' 人' },
        { k: '已逝', v: s.lost.length + ' 人' },
        { k: '核心', v: Math.ceil(s.coreHp) + ' / ' + s.coreMax }
      ],
      primary: { label: '继续守夜 · 无尽模式', fn: function () { DL.UI.hideModal(); self.maybeShowEvent(); } },
      secondary: { label: '重新开始', fn: function () { DL.UI.hideModal(); self.startGame(); } }
    });
  },

  showManual: function () {
    var self = this;
    DL.UI.unlockAudio();
    DL.UI.showModal({
      kicker: '守夜人手册',
      title: '怎么在永夜里活下去',
      desc: '白天：靠近发光的资源点自动采集木料 / 石料 / 废铁；点下方建造卡（或按 1-4），再点核心周围亮起的槽位放置建筑。夜晚：尸潮从四面涌来，哨戒塔和你会自动攻击，誓死守住核心。守住一夜即入黎明，共守 7 夜通关第一章。发电机为全塔加速；路障挡在前面替核心挨打。',
      stats: [
        { k: '移动', v: 'WASD / 方向键 / 摇杆' },
        { k: '建造', v: '1-4 选卡 → 点槽位' },
        { k: '入夜', v: '空格 / 右下按钮' },
        { k: '取消', v: '右键 / Esc' }
      ],
      primary: { label: '明白了', fn: function () { DL.UI.hideModal(); } }
    });
  },

  // ---------- 角色事件 ----------
  maybeShowEvent: function () {
    var s = this.state, self = this;
    var ev = DL.Heroes.eventForDay(s);
    if (!ev) return;
    var info = ev.info;
    s.eventOpen = true;
    if (ev.kind === 'recruit') {
      DL.UI.showEvent(info, '遇到幸存者', '招募后被动：' + info.t1Text, [
        {
          label: '招募入队', sub: '20 木 / 10 石',
          onClick: function () {
            if (DL.Heroes.recruit(s, info.id)) {
              DL.Audio.build();
              self.closeEvent();
              DL.UI.toast(s, info.name + ' 加入了庇护所');
            } else {
              DL.Audio.deny();
              DL.UI.toast(s, '资源不足：招募需要 20 木 / 10 石');
            }
          }
        },
        {
          label: '让他离开', sub: '什么也不会发生', cls: 'ghost',
          onClick: function () { DL.Audio.click(); self.closeEvent(); }
        }
      ]);
    } else {
      DL.UI.showEvent(info, '命运的抉择', '当前：' + info.t1Text + ' ｜ 强化后：' + info.t2Text, [
        {
          label: '强化他', sub: '15 木 / 15 石',
          onClick: function () {
            if (DL.Heroes.strengthen(s, info.id)) {
              DL.Audio.dawn();
              self.closeEvent();
              DL.UI.toast(s, info.name + ' 强化完成：' + info.t2Text);
            } else {
              DL.Audio.deny();
              DL.UI.toast(s, '资源不足：强化需要 15 木 / 15 石');
            }
          }
        },
        {
          label: '让他牺牲', sub: '核心上限 +25 并回满 · 全体伤害 +8', cls: 'sacrifice',
          onClick: function () {
            DL.Heroes.sacrifice(s, info.id);
            s.eventOpen = false;
            DL.UI.hideEvent();
            s.cinematic = true;
            DL.Audio.hero();
            DL.UI.showCinematic(info, '—— 已逝于第 ' + s.day + ' 夜，光留在了核心。', function () {
              s.cinematic = false;
              DL.UI.toast(s, '核心上限 +25，全体伤害 +8');
            });
          }
        }
      ]);
    }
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
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].indexOf(k) >= 0) e.preventDefault();
      if (!self.state) return;
      var s = self.state;
      if (s.eventOpen || s.cinematic) return;
      if (k === '1') self.selectBuild('tower');
      if (k === '2') self.selectBuild('wall');
      if (k === '3') self.selectBuild('gen');
      if (k === '4') self.selectBuild('repair');
      if (k === 'escape') self.cancelBuild();
      if (k === ' ') self.requestNight();
    });
    window.addEventListener('keyup', function (e) { self.keys[e.key.toLowerCase()] = false; });

    // 虚拟摇杆（触屏 + 鼠标拖拽）
    var zone = document.getElementById('joy-zone');
    var knob = document.getElementById('joy-knob');
    function move(clientX, clientY) {
      var r = zone.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var dx = clientX - cx, dy = clientY - cy;
      var max = r.width / 2 - 12;
      var len = Math.hypot(dx, dy);
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      self.joy.dx = dx / max;
      self.joy.dy = dy / max;
    }
    function reset() {
      knob.style.transform = 'translate(0,0)';
      self.joy.dx = 0; self.joy.dy = 0;
    }
    zone.addEventListener('touchstart', function (e) {
      e.preventDefault(); self.joy.active = true; DL.UI.unlockAudio();
      move(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    zone.addEventListener('touchmove', function (e) {
      e.preventDefault(); if (self.joy.active) move(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    zone.addEventListener('touchend', function (e) { e.preventDefault(); self.joy.active = false; reset(); }, { passive: false });
    zone.addEventListener('mousedown', function (e) { self.joy.active = true; move(e.clientX, e.clientY); });
    window.addEventListener('mousemove', function (e) { if (self.joy.active) move(e.clientX, e.clientY); });
    window.addEventListener('mouseup', function () { if (self.joy.active) { self.joy.active = false; reset(); } });
  },

  // ---------- 更新 ----------
  updatePlayer: function (dt) {
    var s = this.state, p = s.player, C = DL.CONFIG;
    var speed = C.PLAYER_SPEED * DL.Heroes.buffs(s).moveMul;
    var dx = 0, dy = 0, k = this.keys;
    if (k['a'] || k['arrowleft']) dx -= 1;
    if (k['d'] || k['arrowright']) dx += 1;
    if (k['w'] || k['arrowup']) dy -= 1;
    if (k['s'] || k['arrowdown']) dy += 1;
    dx += this.joy.dx; dy += this.joy.dy;
    var len = Math.hypot(dx, dy);
    if (len > 0.05) {
      dx /= Math.max(1, len); dy /= Math.max(1, len);
      p.x += dx * speed * dt;
      p.y += dy * speed * dt;
      p.x = Math.max(22, Math.min(C.WORLD_W - 22, p.x));
      p.y = Math.max(22, Math.min(C.WORLD_H - 22, p.y));
      if (s.phase === 'day') { p.faceX = dx; p.faceY = dy; }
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

    if (s.phase === 'gameover') return;
    if (s.eventOpen || s.cinematic) return;

    this.updatePlayer(dt);
    if (s.phase === 'day') {
      s.dayTimer -= dt;
      DL.Map.updateGather(s, dt);
      if (s.dayTimer <= 0) this.beginNight();
    }
    DL.Base.update(s, dt);
    DL.Combat.update(s, dt);
  },

  render: function () {
    var ctx = this.ctx, s = this.state;
    ctx.save();
    if (s.shake > 0) {
      ctx.translate((Math.random() - 0.5) * s.shake * 16, (Math.random() - 0.5) * s.shake * 16);
    }
    DL.Map.drawGround(ctx, s);
    DL.Base.drawSlots(ctx, s);
    DL.Map.drawNodes(ctx, s);
    DL.Base.drawLights(ctx, s);
    DL.Base.draw(ctx, s);
    DL.Combat.draw(ctx, s);
    DL.drawPlayer(ctx, s.player, s);
    DL.Map.drawFx(ctx, s);
    ctx.restore();
    DL.UI.update(s);
  },

  loop: function (t) {
    var dt = Math.min((t - this.lastTime) / 1000, 0.05);
    this.lastTime = t;
    if (this.state) {
      this.update(dt);
      this.render();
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
