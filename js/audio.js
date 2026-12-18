// audio.js —— 纯 WebAudio 合成音效（零素材、零第三方库；首次点击后启动，失败静默降级）
window.DL = window.DL || {};

DL.Audio = {
  ctx: null,
  master: null,
  musicGain: null,
  ok: false,
  muted: false,
  _last: {},        // 同类音效节流时间
  _ambientOn: false,
  // 背景音乐：day=低沉弦乐+风声 / night=紧张鼓点+低音律动 / off=停
  musicMode: 'off',
  _musicTimer: null,
  _musicStep: 0,
  _nextNoteAt: 0,

  init: function () {
    if (this.ctx) { this.resume(); this._startMusicLoop(); return; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.9;
      this.musicGain.connect(this.master);
      this.ok = true;
      this._startAmbient();
      this._startMusicLoop();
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

  // ---------- 背景音乐（WebAudio 合成调度，白天/夜晚两套） ----------
  // 白天：低沉弦乐长音和弦（锯齿波+低通，慢起慢落）+ 稀疏拨弦旋律，
  //       风声底噪在 _startAmbient 里常驻。
  // 夜晚：低鼓脉冲 + 低音律动 + 偶发弦乐刺音，步进更密、更紧张。
  setMusicMode: function (mode) {
    if (mode !== 'day' && mode !== 'night') mode = 'off';
    if (this.musicMode === mode) return this.musicMode;
    this.musicMode = mode;
    this._musicStep = 0;
    if (this.ok && this.ctx) this._nextNoteAt = this.ctx.currentTime + 0.06;
    this._startMusicLoop();
    return this.musicMode;
  },
  _startMusicLoop: function () {
    if (!this.ok || this._musicTimer) return;
    var self = this;
    if (!this._nextNoteAt) this._nextNoteAt = this.ctx.currentTime + 0.06;
    this._musicTimer = setInterval(function () { self._scheduleMusic(); }, 120);
  },
  _scheduleMusic: function () {
    if (!this.ok || !this.ctx || this.musicMode === 'off') return;
    var ahead = this.ctx.currentTime + 0.35;
    var guard = 0;
    while (this._nextNoteAt < ahead && guard++ < 16) {
      var delay = Math.max(0, this._nextNoteAt - this.ctx.currentTime);
      var stepDur = this.musicMode === 'night' ? 0.42 : 0.5;
      this._playMusicStep(this._musicStep, delay);
      this._musicStep++;
      this._nextNoteAt += stepDur;
    }
    if (this._nextNoteAt < this.ctx.currentTime) this._nextNoteAt = this.ctx.currentTime + 0.06;
  },
  // 弦乐长音：多振荡器微失谐 + 低通，慢攻击
  _stringPad: function (freqs, dur, vol, delay) {
    if (!this.ok) return;
    try {
      var t = this.ctx.currentTime + (delay || 0);
      var f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 0.4;
      var g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + Math.min(1.2, dur * 0.35));
      g.gain.setValueAtTime(vol, t + Math.max(0.1, dur - 0.8));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      f.connect(g); g.connect(this.musicGain || this.master);
      for (var i = 0; i < freqs.length; i++) {
        for (var d = -1; d <= 1; d += 2) {
          var o = this.ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = freqs[i];
          o.detune.value = d * 5;
          o.connect(f); o.start(t); o.stop(t + dur + 0.05);
        }
      }
    } catch (e) {}
  },
  _drum: function (delay, vol) {
    this.tone(92, 0.22, 'sine', vol || 0.16, 42, delay, this.musicGain);
    this.noise(0.07, 0.05, 500, delay, this.musicGain);
  },
  _playMusicStep: function (step, delay) {
    var M = this.musicGain;
    if (this.musicMode === 'day') {
      // 每 8 步（4 秒）换一个低沉和弦：Dm - Bb - F - Am 循环
      var chords = [
        [73.4, 110, 146.8, 174.6],   // D2 A2 D3 F3
        [58.3, 87.3, 116.5, 146.8],  // Bb1 F2 Bb2 D3
        [65.4, 98, 130.8, 174.6],    // C2 G2 C3 F3
        [55, 82.4, 110, 164.8]       // A1 E2 A2 E3
      ];
      if (step % 8 === 0) this._stringPad(chords[Math.floor(step / 8) % 4], 4.4, 0.028, delay);
      // 稀疏拨弦（五声音阶），不是每步都有
      var melody = [293.7, 0, 349.2, 0, 440, 0, 349.2, 293.7, 261.6, 0, 293.7, 0, 220, 0, 0, 0];
      var note = melody[step % 16];
      if (note) this.tone(note, 0.7, 'triangle', 0.022, note * 0.995, delay, M);
    } else if (this.musicMode === 'night') {
      // 鼓点：重拍 + 切分
      if (step % 2 === 0) this._drum(delay, step % 8 === 0 ? 0.2 : 0.13);
      if (step % 8 === 3 || step % 8 === 6) this._drum(delay, 0.08);
      // 低音律动 D 小调
      var bass = [73.4, 73.4, 87.3, 73.4, 65.4, 65.4, 98, 82.4];
      this.tone(bass[step % 8], 0.34, 'sawtooth', 0.045, bass[step % 8] * 0.99, delay, M);
      // 每 16 步一次弦乐刺音（小二度摩擦，紧张感）
      if (step % 16 === 12) this._stringPad([311.1, 329.6], 0.9, 0.02, delay);
      if (step % 16 === 0) this._stringPad([73.4, 110, 138.6], 3.6, 0.02, delay);
    }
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
  shoot: function () { if (this._throttle('shoot', 70)) return; this.noise(0.08, 0.05, 2800); this.tone(720, 0.1, 'triangle', 0.035, 190); },  // 箭塔弓弦破空
  hit:   function () { if (this._throttle('hit', 60)) return; this.noise(0.05, 0.07, 1600); },
  // 诡物撞罩：闷响 + 结界嗡鸣涟漪
  shieldHit: function () {
    if (this._throttle('shieldHit', 110)) return;
    this.noise(0.12, 0.14, 420);
    this.tone(196, 0.34, 'sine', 0.09, 147);
    this.tone(587, 0.22, 'sine', 0.035, 440, 0.02);
  },
  shieldBreak: function () {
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
  coreHurt: function () { if (this._throttle('core', 220)) return; this.tone(130, 0.32, 'sawtooth', 0.11, 46); this.noise(0.14, 0.12, 240); },
  death: function () { if (this._throttle('death', 80)) return; this.noise(0.12, 0.09, 900); this.tone(220, 0.14, 'sawtooth', 0.045, 70); },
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
    this.setMusicMode('day');
    var notes = [392, 494, 587, 784, 988];
    for (var i = 0; i < notes.length; i++) this.tone(notes[i], 0.6, 'triangle', 0.06, notes[i], i * 0.14);
  }
};
