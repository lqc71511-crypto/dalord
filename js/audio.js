// audio.js —— 纯 WebAudio 合成音效（零素材、零第三方库；首次点击后启动，失败静默降级）
window.DL = window.DL || {};

DL.Audio = {
  ctx: null,
  master: null,
  ok: false,
  muted: false,
  _last: {},        // 同类音效节流时间
  _ambientOn: false,

  init: function () {
    if (this.ctx) { this.resume(); return; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.ok = true;
      this._startAmbient();
    } catch (e) { this.ok = false; }
  },

  resume: function () {
    if (this.ctx && this.ctx.state === 'suspended') {
      try { this.ctx.resume(); } catch (e) {}
    }
  },

  toggleMute: function () {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  },

  // ---------- 底层发声 ----------
  tone: function (freq, dur, type, vol, slideTo, delay) {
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
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.03);
    } catch (e) {}
  },

  noise: function (dur, vol, filterFreq, delay) {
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
      src.connect(f); f.connect(g); g.connect(this.master);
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

  // ---------- 环境音：低频永夜底噪 + 风声 ----------
  _startAmbient: function () {
    if (this._ambientOn || !this.ok) return;
    this._ambientOn = true;
    try {
      var ctx = this.ctx;
      // 低频无人机
      var drone = ctx.createGain(); drone.gain.value = 0.032; drone.connect(this.master);
      var freqs = [55, 82.4, 110];
      for (var i = 0; i < freqs.length; i++) {
        var o = ctx.createOscillator();
        o.type = i === 2 ? 'triangle' : 'sine';
        o.frequency.value = freqs[i];
        var g = ctx.createGain(); g.gain.value = 0.5;
        o.connect(g); g.connect(drone); o.start();
      }
      // 慢速起伏
      var lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
      var lg = ctx.createGain(); lg.gain.value = 0.012;
      lfo.connect(lg); lg.connect(drone.gain); lfo.start();
      // 过滤噪声风声（循环 2 秒缓冲）
      var len = ctx.sampleRate * 2;
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var j = 0; j < len; j++) d[j] = (Math.random() * 2 - 1) * 0.6;
      var ns = ctx.createBufferSource(); ns.buffer = buf; ns.loop = true;
      var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6;
      var ng = ctx.createGain(); ng.gain.value = 0.018;
      ns.connect(f); f.connect(ng); ng.connect(this.master); ns.start();
      var wl = ctx.createOscillator(); wl.frequency.value = 0.11;
      var wg = ctx.createGain(); wg.gain.value = 0.008;
      wl.connect(wg); wg.connect(ng.gain); wl.start();
    } catch (e) {}
  },

  // ---------- 游戏音效 ----------
  click: function () { this.tone(680, 0.05, 'triangle', 0.05, 420); },
  deny:  function () { this.tone(180, 0.12, 'square', 0.045, 120); },
  gather: function () { if (this._throttle('gather', 90)) return; this.tone(520 + Math.random() * 80, 0.04, 'sine', 0.035, 640); },
  build: function () { this.noise(0.14, 0.2, 320); this.tone(96, 0.18, 'sine', 0.16, 55); },
  shoot: function () { if (this._throttle('shoot', 70)) return; this.tone(620, 0.09, 'triangle', 0.03, 180); },  // 弓弦破空
  hit:   function () { if (this._throttle('hit', 60)) return; this.noise(0.05, 0.07, 1600); },
  coreHurt: function () { if (this._throttle('core', 220)) return; this.tone(130, 0.32, 'sawtooth', 0.11, 46); this.noise(0.14, 0.12, 240); },
  death: function () { if (this._throttle('death', 80)) return; this.noise(0.12, 0.09, 900); this.tone(220, 0.14, 'sawtooth', 0.045, 70); },
  night: function () { this.tone(110, 1.0, 'sawtooth', 0.075, 72); this.tone(82, 1.3, 'sine', 0.1, 55); this.noise(1.0, 0.05, 200); },
  dawn: function () {
    this.tone(392, 0.28, 'sine', 0.05, 392, 0);
    this.tone(523, 0.34, 'sine', 0.05, 523, 0.16);
    this.tone(659, 0.55, 'sine', 0.05, 659, 0.34);
  },
  hero: function () { this.tone(72, 0.9, 'sine', 0.16, 40); this.tone(880, 0.5, 'sine', 0.03, 1320, 0.1); },
  victory: function () {
    var notes = [392, 494, 587, 784, 988];
    for (var i = 0; i < notes.length; i++) this.tone(notes[i], 0.6, 'triangle', 0.06, notes[i], i * 0.14);
  }
};
