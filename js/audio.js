// audio.js —— 音效 WebAudio 合成 + 背景音乐 mp3（js/bgm.js 内嵌，scripts/make_bgm.py 渲染）
// 首次点击后启动（浏览器自动播放限制），失败静默降级
window.DL = window.DL || {};

DL.Audio = {
  ctx: null,
  master: null,
  musicGain: null,
  ok: false,
  muted: false,
  _last: {},        // 同类音效节流时间
  _ambientOn: false,
  // 背景音乐 mp3：day=白天营地 / night=夜晚诡潮 / dawn=胜利黎明 / off=停
  musicMode: 'off',
  _bgmEls: {},
  _bgmFade: null,
  _unlocked: false,
  // 音量协调（Evan 反馈：BGM 太大声盖住音效）
  BGM_VOL: 0.3,        // 背景音乐音量（原 0.55）
  SFX_VOL: 0.9,        // 音效总线增益（原 0.5），经压缩器防爆音
  DUCK_FACTOR: 0.4,    // 战斗 ducking 时 BGM 压到 40%（0.3→0.12）
  _duckUntil: 0,
  _duckTimer: null,
  SETTINGS_KEY: 'dl_settings_v1',

  // 音量设置持久化：滑杆改完存 localStorage，下次打开自动恢复
  loadSettings: function () {
    try {
      var d = JSON.parse(localStorage.getItem(this.SETTINGS_KEY) || 'null');
      if (d) {
        if (typeof d.bgm === 'number') this.BGM_VOL = Math.max(0, Math.min(1, d.bgm));
        if (typeof d.sfx === 'number') this.SFX_VOL = Math.max(0, Math.min(1, d.sfx));
        if (typeof d.muted === 'boolean') this.muted = d.muted;
      }
    } catch (e) {}
    return { bgm: this.BGM_VOL, sfx: this.SFX_VOL, muted: this.muted };
  },
  saveSettings: function () {
    try {
      localStorage.setItem(this.SETTINGS_KEY, JSON.stringify(
        { bgm: this.BGM_VOL, sfx: this.SFX_VOL, muted: this.muted }));
    } catch (e) {}
  },
  // 滑杆入口：0~1，立即生效（BGM 即时、音效总线即时）并持久化
  setVolumes: function (bgm, sfx) {
    if (typeof bgm === 'number' && isFinite(bgm)) this.BGM_VOL = Math.max(0, Math.min(1, bgm));
    if (typeof sfx === 'number' && isFinite(sfx)) this.SFX_VOL = Math.max(0, Math.min(1, sfx));
    if (this.master) this.master.gain.value = this.muted ? 0 : this.SFX_VOL;
    this._applyMusic(true);
    this.saveSettings();
    return { bgm: this.BGM_VOL, sfx: this.SFX_VOL, muted: this.muted };
  },

  init: function () {
    this.loadSettings();
    this._unlocked = true;
    this._applyMusic();
    if (this.ctx) { this.resume(); return; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.SFX_VOL;
      // 压缩器做限幅：音效增益抬高后多音叠加不爆音
      if (this.ctx.createDynamicsCompressor) {
        var comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 8;
        comp.attack.value = 0.003;
        comp.release.value = 0.18;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
      } else {
        this.master.connect(this.ctx.destination);
      }
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.9;
      this.musicGain.connect(this.master);
      // BGM 专用总线：直连 destination，音量由 GainNode 控制。
      // iOS Safari 对 data URI <audio> 的 el.volume 支持不稳定（滑块拖了没声），
      // 改用 WebAudio GainNode 控制音量，静音/ducking/滑块统一走这里，可靠生效。
      try {
        if (!this.musicBus) {
          this.musicBus = this.ctx.createGain();
          this.musicBus.gain.value = this.muted ? 0 : this.BGM_VOL;
          this.musicBus.connect(this.ctx.destination);
        }
      } catch (e) { this.musicBus = null; }
      this.ok = true;
    } catch (e) { this.ok = false; }
  },

  resume: function () {
    if (this.ctx && this.ctx.state === 'suspended') {
      try { this.ctx.resume(); } catch (e) {}
    }
  },

  toggleMute: function () {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.SFX_VOL;
    this._applyMusic(true);
    this.saveSettings();
    return this.muted;
  },

  // ---------- 底层发声 ----------
  tone: function (freq, dur, type, vol, slideTo, delay, dest) {
    if (!this.ok) return;
    try {
      var t = this.ctx.currentTime + (delay || 0);
      var o = this.ctx.createOscillator();
      var g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol || 0.08), t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(dest || this.master);
      o.start(t); o.stop(t + dur + 0.03);
    } catch (e) {}
  },

  noise: function (dur, vol, filterFreq, delay, dest) {
    if (!this.ok) return;
    try {
      var t = this.ctx.currentTime + (delay || 0);
      var len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = this.ctx.createBufferSource();
      src.buffer = buf;
      var f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq || 800;
      var g = this.ctx.createGain();
      g.gain.value = vol || 0.1;
      src.connect(f); f.connect(g); g.connect(dest || this.master);
      src.start(t);
    } catch (e) {}
  },

  // 同类音效节流（同一毫秒内多座塔开火只响一次）
  _throttle: function (key, gap) {
    var now = Date.now();
    if (this._last[key] && now - this._last[key] < gap) return true;
    this._last[key] = now;
    return false;
  },

  // ---------- 背景音乐（mp3 循环 + 交叉淡化切换） ----------
  _bgmEl: function (mode) {
    if (this._bgmEls[mode]) return this._bgmEls[mode];
    if (typeof Audio === 'undefined' || !DL.BGM_DATA || !DL.BGM_DATA[mode]) return null;
    try {
      var el = new Audio('data:audio/mpeg;base64,' + DL.BGM_DATA[mode]);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      // 关键：把 <audio> 接入 WebAudio 图，音量改由 GainNode 控制（iOS 可靠）。
      // 每个曲目一个专属 gain 节点，既做交叉淡化，又统一受 musicBus 总音量控制。
      // 失败则降级为原来的 el.volume 方案（普通浏览器仍可用）。
      try {
        if (this.ctx && this.ctx.createMediaElementSource && this.musicBus) {
          var node = this.ctx.createMediaElementSource(el);
          var g = this.ctx.createGain();
          g.gain.value = 0;
          node.connect(g);
          g.connect(this.musicBus);
          el._gain = g;
          el.volume = 1; // 音量交给 GainNode，元素本身拉满防二次衰减/静音（v5.6 修复）
        }
      } catch (e) { el._gain = null; }
      this._bgmEls[mode] = el;
      return el;
    } catch (e) { return null; }
  },
  setMusicMode: function (mode) {
    if (mode !== 'day' && mode !== 'night' && mode !== 'dawn') mode = 'off';
    if (this.musicMode === mode) { this._applyMusic(); return this.musicMode; }
    this.musicMode = mode;
    this._applyMusic();
    return this.musicMode;
  },
  // 当前 BGM 目标音量：静音 0 / 战斗 ducking 压低 / 平时 BGM_VOL
  _bgmTargetVol: function () {
    if (this.muted) return 0;
    return Date.now() < this._duckUntil ? this.BGM_VOL * this.DUCK_FACTOR : this.BGM_VOL;
  },
  // 战斗 ducking：战斗音效触发，BGM 临时压低，holdMs 内无新战斗自动恢复；
  // 夜战射击/命中频繁触发会持续保持压低，战斗结束才回升
  duck: function (holdMs) {
    var wasDucked = Date.now() < this._duckUntil;
    this._duckUntil = Date.now() + (holdMs || 600);
    if (this._duckTimer) clearTimeout(this._duckTimer);
    var self = this;
    this._duckTimer = setTimeout(function () {
      self._duckTimer = null;
      self._applyMusic();
    }, holdMs || 600);
    if (this._duckTimer && this._duckTimer.unref) this._duckTimer.unref();
    if (!wasDucked) this._applyMusic();
  },
  _applyMusic: function (instant) {
    if (!this._unlocked) return;  // 首次点击 init 后才播，避开自动播放限制
    var target = this.musicMode === 'off' ? null : this._bgmEl(this.musicMode);
    var targetVol = this._bgmTargetVol();
    var self = this;
    // 总音量（滑块/静音/ducking）统一写入 GainNode：iOS 上可靠生效。
    // 同时把 el.volume 也设为满值，避免它和总线增益相乘导致二次衰减。
    if (this.musicBus) {
      try { this.musicBus.gain.value = targetVol; } catch (e) {}
    }
    if (target && target.paused) {
      var p = target.play();
      if (p && p.catch) p.catch(function () {});
    }
    if (this._bgmFade) { clearInterval(this._bgmFade); this._bgmFade = null; }
    var step = instant ? 1 : 0.04;
    // 交叉淡化只负责"谁在响"：目标曲目 gain→1，其余→0。
    // 有 GainNode 走 g.gain；降级路径走 el.volume（含目标音量）。
    var tick = function () {
      var done = true;
      for (var mode in self._bgmEls) {
        var el = self._bgmEls[mode];
        var want = (el === target) ? 1 : 0;
        if (el._gain) {
          var g = el._gain.gain;
          if (Math.abs(g.value - want) > step) {
            g.value += (want > g.value ? step : -step);
            done = false;
          } else {
            g.value = want;
            if (want === 0 && !el.paused) el.pause();
          }
        } else {
          var v = want * targetVol;
          if (Math.abs(el.volume - v) > step) {
            el.volume += (want > el.volume ? step : -step);
            done = false;
          } else {
            el.volume = v;
            if (want === 0 && !el.paused) el.pause();
          }
        }
      }
      if (done && self._bgmFade) { clearInterval(self._bgmFade); self._bgmFade = null; }
    };
    tick();
    if (!instant) this._bgmFade = setInterval(tick, 60);
  },
  _drum: function (delay, vol) {
    this.tone(92, 0.22, 'sine', vol || 0.16, 42, delay, this.musicGain);
    this.noise(0.07, 0.05, 500, delay, this.musicGain);
  },

  // ---------- 游戏音效 ----------
  click: function () { this.tone(680, 0.05, 'triangle', 0.05, 420); },
  deny:  function () { this.tone(180, 0.12, 'square', 0.045, 120); },
  // 采集音按物资区分：砍木 / 敲石 / 采诡石结晶 / 翻物资箱
  gather: function (type) {
    if (this._throttle('gather', 90)) return;
    if (type === 'tree') { this.noise(0.07, 0.11, 700); this.tone(150, 0.09, 'triangle', 0.07, 90); }
    else if (type === 'stone') { this.noise(0.05, 0.09, 2400); this.tone(1150 + Math.random() * 300, 0.06, 'square', 0.025, 800); }
    else if (type === 'scrap') { this.tone(1320 + Math.random() * 240, 0.16, 'sine', 0.045, 1980); this.tone(880, 0.1, 'triangle', 0.03, 1320, 0.03); }
    else if (type === 'crate') { this.noise(0.1, 0.1, 1100); this.tone(340, 0.08, 'triangle', 0.06, 260, 0.02); this.tone(620, 0.07, 'sine', 0.04, 780, 0.07); }
    else this.tone(520 + Math.random() * 80, 0.04, 'sine', 0.035, 640);
  },
  build: function () { this.noise(0.14, 0.2, 320); this.tone(96, 0.18, 'sine', 0.16, 55); this.tone(392, 0.22, 'triangle', 0.05, 392, 0.1); },
  shoot: function () { if (this._throttle('shoot', 70)) return; this.duck(500); this.noise(0.08, 0.08, 2800); this.tone(720, 0.1, 'triangle', 0.055, 190); },  // 箭塔弓弦破空
  hit:   function () { if (this._throttle('hit', 60)) return; this.duck(400); this.noise(0.05, 0.1, 1600); },
  // 诡物撞罩：闷响 + 结界嗡鸣涟漪
  shieldHit: function () {
    if (this._throttle('shieldHit', 110)) return;
    this.duck(800);
    this.noise(0.12, 0.18, 420);
    this.tone(196, 0.34, 'sine', 0.09, 147);
    this.tone(587, 0.22, 'sine', 0.035, 440, 0.02);
  },
  shieldBreak: function () {
    this.duck(1600);
    this.noise(0.55, 0.22, 2600);
    this.tone(880, 0.6, 'sawtooth', 0.08, 110);
    this.tone(65, 0.8, 'sine', 0.18, 34, 0.05);
    this.noise(0.4, 0.12, 300, 0.08);
  },
  shieldRepair: function () {
    this.tone(523, 0.3, 'sine', 0.05, 523);
    this.tone(784, 0.42, 'sine', 0.05, 784, 0.12);
    this.noise(0.18, 0.05, 1800, 0.05);
  },
  coreHurt: function () { if (this._throttle('core', 220)) return; this.duck(1000); this.tone(130, 0.32, 'sawtooth', 0.14, 46); this.noise(0.14, 0.15, 240); },
  death: function () { if (this._throttle('death', 80)) return; this.duck(500); this.noise(0.12, 0.12, 900); this.tone(220, 0.14, 'sawtooth', 0.06, 70); },
  night: function () {
    this.setMusicMode('night');
    this.tone(110, 1.0, 'sawtooth', 0.075, 72); this.tone(82, 1.3, 'sine', 0.1, 55); this.noise(1.0, 0.05, 200);
    this._drum(0.15, 0.18); this._drum(0.55, 0.14);
  },
  dawn: function () {
    this.setMusicMode('day');
    this.tone(392, 0.28, 'sine', 0.05, 392, 0);
    this.tone(523, 0.34, 'sine', 0.05, 523, 0.16);
    this.tone(659, 0.55, 'sine', 0.05, 659, 0.34);
  },
  hero: function () { this.tone(72, 0.9, 'sine', 0.16, 40); this.tone(880, 0.5, 'sine', 0.03, 1320, 0.1); },
  victory: function () {
    this.setMusicMode('dawn');
    var notes = [392, 494, 587, 784, 988];
    for (var i = 0; i < notes.length; i++) this.tone(notes[i], 0.6, 'triangle', 0.06, notes[i], i * 0.14);
  }
};

DL.Audio.loadSettings();
