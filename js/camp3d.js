// camp3d.js —— 入城视角：3D 第一人称营地走动（Three.js，本地 vendor 离线可用）
// 双视角混合：建造/夜晚塔防 = 2D 俯视（领主视角）；白天营地走动 = 3D 第一人称（入城视角）
// 场景：诡火篝火（粒子火焰+点光源）/ 破木屋 / 篱笆 / 石圈 / 流民 / 蓝白庇护罩穹顶 / 永夜星空雾
// 2D 建造状态联动：建了箭塔/石砌城墙/诡火灯塔，3D 营地里同步出现对应模型（槽位一一对应）
window.DL = window.DL || {};

DL.Camp3D = {
  active: false,
  built: false,
  renderer: null, scene: null, camera: null,
  yaw: 0, pitch: -0.06,
  pos: null,               // {x,z} 玩家在营地内的位置（米）
  keys: {},
  joy: { dx: 0, dy: 0 },
  _sig: '',                // 建筑同步签名
  _fire: null, _fireLight: null, _dome: null, _domeWire: null,
  _villagers: [], _snow: null, _embers: null, _crystals: [],
  _time: 0,

  // 是否可用（Three.js 加载成功且 WebGL 可用）
  available: function () {
    if (typeof THREE === 'undefined') return false;
    if (this._availCache !== undefined) return this._availCache;
    try {
      var c = document.createElement('canvas');
      var gl = window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'));
      this._availCache = !!gl;
      // 探测用的上下文必须释放：iOS WebGL 上下文数量有限，每次入城漏一个
      // 会把真正的渲染器挤到建不出来（且切画质无效）。
      if (gl) { var ext = gl.getExtension && gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
      return this._availCache;
    } catch (e) { return false; }
  },

  // 建筑同步签名（纯函数，可单测）：类型+坐标（自由选址）排序拼接
  buildingSignature: function (state) {
    return state.buildings.map(function (b) {
      return b.type + '@' + Math.round(b.x) + '_' + Math.round(b.y) + ':' + (b.level || 1);
    }).sort().join(',');
  },

  // v8：2D 世界坐标 → 3D 营地坐标（x,z 米），随自由选址精确定位。
  // 2D 可建环半径 ~208-268 映射到 3D 半径 ~13.8，让建筑落在篝火周围对应方位。
  _worldTo3D: function (b) {
    var C = DL.CONFIG;
    var dx = b.x - C.CORE_X, dy = b.y - C.CORE_Y;
    var d = Math.hypot(dx, dy) || 1;
    var scale = 13.8 / (C.SLOT_RADIUS || 208);
    var r = Math.min(20, d * scale);
    return { x: dx / d * r, z: dy / d * r, angle: Math.atan2(dy, dx) };
  },

  // 进入营地（白天）：构建/同步场景，显示 3D 层
  enter: function (state) {
    if (!this.available()) return false;
    if (!this.built) {
      try { this._build(); }
      catch (e) {
        // v8：构建失败不留下半初始化场景，重置标志让下次可重试
        try { if (this.renderer) this.renderer.dispose(); } catch (e2) {}
        this.renderer = null; this.scene = null; this.camera = null;
        this._composer = null; this.built = false; this.active = false;
        throw e;   // 交给上层 enterCamp 统一提示
      }
      this.built = true;
    }
    this.active = true;
    this.applyDaylight(state);
    this.pos = { x: 4.6, z: 15.2 };   // 南门内侧偏东，避开正南槽位建筑
    this.yaw = 0.29;               // 面向篝火（祭坛在营地中央）
    this.pitch = -0.04;
    try {
      this.syncBuildings(state);
      this._syncDome(state);
      this._syncPopulation(state);
      this.resize();
    } catch (e) {
      // 同步阶段失败也不能锁死：清签名+标志，下次点击从头重试
      this.active = false; this._sig = '';
      throw e;
    }
    return true;
  },

  exit: function () { this.active = false; this._transP = null; this._transFrom = null; },

  // 入夜转场进度 0..1：镜头从第一人称拉高俯瞰营地；null 清除
  setNightTransition: function (p) {
    if (p === null || p === undefined) { this._transP = null; this._transFrom = null; return; }
    if (!this._transFrom) {
      var pp = this.pos || { x: 4.6, z: 15.2 };
      this._transFrom = { x: pp.x, z: pp.z, yaw: this.yaw || 0, pitch: this.pitch || 0 };
    }
    this._transP = Math.max(0, Math.min(1, p));
  },

  resize: function () {
    if (!this.renderer) return;
    var wrap = document.getElementById('camp3d-wrap');
    var w = wrap.clientWidth || 960, h = wrap.clientHeight || 540;
    this.renderer.setSize(w, h, false);
    if (this._composer) {
      try {
        // composer 内部 renderTarget 按 pixelRatio 分配，DPR 变化后必须同步，否则辉光分辨率错位
        if (this._composer.setPixelRatio) this._composer.setPixelRatio(this.renderer.getPixelRatio());
        this._composer.setSize(w, h);
      } catch (e) {}
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  },

  // v6.4 动态分辨率：只改渲染倍率，不重建场景/材质（切画质档位才重建）
  applyRenderScale: function () {
    if (!this.renderer) return;
    var q = DL.Quality ? DL.Quality.get() : DL.QUALITY.high;
    var base = DL.Quality ? DL.Quality.dpr(q) : (window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(base * (DL.Perf ? DL.Perf.scale : 1));
    this.resize();   // resize 内会同步 composer 的 pixelRatio 与尺寸
  },

  // 切换画质档位：运行时调整像素比/阴影贴图/曝光/各向异性，无需重建场景
  applyQuality: function (q) {
    if (!this.renderer) return;   // 还没进过 3D，下次 _build 会按新档位建
    q = q || (DL.Quality ? DL.Quality.get() : DL.QUALITY.high);
    this.renderer.setPixelRatio((DL.Quality ? DL.Quality.dpr(q) : Math.min(window.devicePixelRatio || 1, 2)) * (DL.Perf ? DL.Perf.scale : 1));
    // v10.4 两档真实开关：流畅关阴影/法线/减粒子，高画质全开（旧档位这些常开，故切换无感）
    var shadowOn = q.shadows !== false;
    if (this.renderer.shadowMap.enabled !== shadowOn) {
      this.renderer.shadowMap.enabled = shadowOn;
      if (this.scene) this.scene.traverse(function (o) { if (o.material) o.material.needsUpdate = true; });
    }
    if (this._moon) this._moon.castShadow = shadowOn;
    var selfQ = this;
    Object.keys(this._matCache).forEach(function (k) {
      var m = selfQ._matCache[k];
      if (!m) return;
      if (q.normal === false && m.normalMap) { m.userData._savedNormal = m.normalMap; m.normalMap = null; m.needsUpdate = true; }
      else if (q.normal !== false && !m.normalMap && m.userData._savedNormal) { m.normalMap = m.userData._savedNormal; m.needsUpdate = true; }
    });
    if (this._snow) this._snow.visible = (q.particles || 1) > 0.5;
    if (this._embers) this._embers.visible = true;
    if (THREE.ACESFilmicToneMapping !== undefined) this.renderer.toneMappingExposure = q.exposure;
    // 辉光后处理随档位开关（极低档省电关闭）
    if (q.bloom && !this._composer && this.scene && this.camera) this._setupPostFX(q); // 低档进3D后切回高档补建辉光（Muse修复）
    if (this._bloomPass) this._bloomPass.enabled = !!q.bloom;
    // 阴影贴图改尺寸后必须丢弃旧纹理，否则 three 不会重建 depth map
    if (this._moon && this._moon.shadow && q.shadow > 0 && this._moon.shadow.mapSize.x !== q.shadow) {
      this._moon.shadow.mapSize.set(q.shadow || 2048, q.shadow || 2048);
      if (this._moon.shadow.map) { this._moon.shadow.map.dispose(); this._moon.shadow.map = null; }
      this._moon.shadow.needsUpdate = true;
    }
    // 已建纹理的 anisotropy 同步（缓存 + 已克隆的材质贴图）
    var self = this;
    Object.keys(this._texCache).forEach(function (k) {
      var t = self._texCache[k]; if (t && t.anisotropy !== q.aniso) { t.anisotropy = q.aniso; t.needsUpdate = true; }
      var n = self._normalCache[k]; if (n && n.anisotropy !== q.aniso) { n.anisotropy = q.aniso; n.needsUpdate = true; }
    });
    Object.keys(this._matCache).forEach(function (k) {
      var m = self._matCache[k];
      if (m && m.map && m.map.anisotropy !== q.aniso) { m.map.anisotropy = q.aniso; m.map.needsUpdate = true; }
      if (m && m.normalMap && m.normalMap.anisotropy !== q.aniso) { m.normalMap.anisotropy = q.aniso; m.normalMap.needsUpdate = true; }
    });
    this.resize();
  },

  // 终极画质：UnrealBloom 辉光后处理——篝火/灯笼/护罩/火眼自然泛光。
  // 后处理脚本由 index.html 在 three.min.js 之后按需加载；缺失或 WebGL 不支持时静默降级直出。
  _setupPostFX: function (q) {
    this._composer = null; this._bloomPass = null;
    if (!q.bloom || typeof THREE.EffectComposer === 'undefined' || typeof THREE.UnrealBloomPass === 'undefined') return;
    try {
      var composer = new THREE.EffectComposer(this.renderer);
      composer.addPass(new THREE.RenderPass(this.scene, this.camera));
      var bloom = new THREE.UnrealBloomPass(new THREE.Vector2(960, 540), 0.62, 0.55, 0.82);
      bloom.threshold = 0.82; bloom.strength = 0.62; bloom.radius = 0.55;
      composer.addPass(bloom);
      this._composer = composer; this._bloomPass = bloom;
    } catch (e) {
      this._composer = null; this._bloomPass = null;
      try { console.warn('辉光后处理不可用，已降级为直出:', e && e.message); } catch (e2) {}
    }
  },

  // 终极画质：把低模几何体按 parameters 换成高分段版本（圆滑建模）。
  // Three 的几何体都保留构造参数，可用原参数重建高分段版本；只对已知类型处理，
  // 且只提高分段数、不改尺寸/形状，缓存复用避免重复创建。
  _subdivCache: {},
  _subdivide: function (root) {
    var q = DL.Quality ? DL.Quality.get() : DL.QUALITY.high;
    var f = q.subdiv || 1;
    if (f <= 1) return;
    var self = this;
    var cap = function (v, hi) { return Math.max(2, Math.min(Math.round(v * f), hi)); };
    root.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      var g = o.geometry, p = g.parameters;
      if (!p) return;                       // 程序化/自定义几何无参数，跳过
      var ng = null, key = '';
      try {
        // 圆柱/圆台：径向段 ×f；球：经纬段 ×f；圆锥：径向段 ×f
        if (g.type === 'CylinderGeometry') {
          var rs = cap(p.radialSegments || 8, 96), hs = cap(p.heightSegments || 1, 8);
          key = 'C' + p.radiusTop + '_' + p.radiusBottom + '_' + p.height + '_' + rs + '_' + hs + '_' + p.openEnded + '_' + p.thetaStart + '_' + p.thetaLength;
          ng = self._subdivCache[key] || (self._subdivCache[key] = new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, rs, hs, p.openEnded, p.thetaStart, p.thetaLength));
        } else if (g.type === 'SphereGeometry') {
          var ws = cap(p.widthSegments || 8, 96), hseg = cap(p.heightSegments || 6, 64);
          key = 'S' + p.radius + '_' + ws + '_' + hseg + '_' + p.phiStart + '_' + p.phiLength + '_' + p.thetaStart + '_' + p.thetaLength;
          ng = self._subdivCache[key] || (self._subdivCache[key] = new THREE.SphereGeometry(p.radius, ws, hseg, p.phiStart, p.phiLength, p.thetaStart, p.thetaLength));
        } else if (g.type === 'ConeGeometry') {
          var cs = cap(p.radialSegments || 8, 96), ch = cap(p.heightSegments || 1, 8);
          key = 'N' + p.radius + '_' + p.height + '_' + cs + '_' + ch + '_' + p.openEnded;
          ng = self._subdivCache[key] || (self._subdivCache[key] = new THREE.ConeGeometry(p.radius, p.height, cs, ch, p.openEnded, p.thetaStart, p.thetaLength));
        } else if (g.type === 'TorusGeometry') {
          var tr = cap(p.radialSegments || 8, 64), tt = cap(p.tubularSegments || 24, 160);
          key = 'T' + p.radius + '_' + p.tube + '_' + tr + '_' + tt + '_' + p.arc;
          ng = self._subdivCache[key] || (self._subdivCache[key] = new THREE.TorusGeometry(p.radius, p.tube, tr, tt, p.arc));
        } else if (g.type === 'CircleGeometry') {
          var cg = cap(p.segments || 32, 160);
          key = 'G' + p.radius + '_' + cg + '_' + p.thetaStart + '_' + p.thetaLength;
          ng = self._subdivCache[key] || (self._subdivCache[key] = new THREE.CircleGeometry(p.radius, cg, p.thetaStart, p.thetaLength));
        } else if (g.type === 'PlaneGeometry') {
          var pw = cap(p.widthSegments || 1, 16), ph = cap(p.heightSegments || 1, 16);
          key = 'P' + p.width + '_' + p.height + '_' + pw + '_' + ph;
          ng = self._subdivCache[key] || (self._subdivCache[key] = new THREE.PlaneGeometry(p.width, p.height, pw, ph));
        }
      } catch (e) { ng = null; }
      if (ng && ng !== g) {
        // 地形做了顶点位移：保留原几何，避免抹平地貌起伏
        if (o.userData && o.userData.noSubdivide) return;
        o.geometry = ng;
      }
    });
  },

  // ---------- 场景构建（只建一次） ----------
  // 材质缓存：同参数只建一份（旧实现每次调用新建，建筑重建/流民批量建模时
  // 材质数无上限增长）。缓存材质标记 shared，释放几何时不误杀。
  _matCache2: {},
  _mat: function (color, opts) {
    var o = { color: color, roughness: 0.92, metalness: 0.02 };
    if (opts) for (var k in opts) o[k] = opts[k];
    var keys = Object.keys(o).sort(), key = '';
    for (var i = 0; i < keys.length; i++) key += keys[i] + '=' + o[keys[i]] + '|';
    if (this._matCache2[key]) return this._matCache2[key];
    var m = new THREE.MeshStandardMaterial(o);
    m.userData.shared = true;
    this._matCache2[key] = m;
    return m;
  },
  _basicCache: {},
  _basicMat: function (color, opts) {
    var o = { color: color };
    if (opts) for (var k in opts) o[k] = opts[k];
    var keys = Object.keys(o).sort(), key = '';
    for (var i = 0; i < keys.length; i++) key += keys[i] + '=' + o[keys[i]] + '|';
    if (this._basicCache[key]) return this._basicCache[key];
    var m = new THREE.MeshBasicMaterial(o);
    m.userData.shared = true;
    this._basicCache[key] = m;
    return m;
  },
  // 材质语言：旧铁（高金属/中粗糙，冷反光）≠ 皮革（零金属/油润粗糙，暖哑光）
  // ≠ 旧铜（暖金属，边缘光靠它和火光）≠ 矿化灰骨（高粗糙粉质）
  _ironMat: function () { return this._texMat('iron', 0xb8c0c8, 1, 1, 0.42, 0.86); },
  _ironDarkMat: function () { return this._texMat('iron', 0x6a727c, 1, 1, 0.5, 0.82); },
  _leatherMat: function (tint) { return this._texMat('leather', tint || 0x9a7a5c, 1.4, 1.4, 0.64, 0.0); },
  _copperMat: function () { return this._mat(0xb07a3e, { roughness: 0.34, metalness: 0.88 }); },
  _boneMat: function () { return this._mat(0xcabfa4, { roughness: 0.86, flatShading: true }); },
  // 释放一棵子树的几何（建筑同步重建时调用）；缓存材质/贴图不释放，
  // 仅释放标记 own 的一次性材质（如辉光精灵材质，贴图是共享的）
  _disposeGroup: function (root) {
    root.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.userData && o.material.userData.own) o.material.dispose();
      o.userData._dead = true;
    });
  },

  // 程序化材质纹理（木纹/石墙/茅草/帆布/雪地/皮革/旧铁）：512px canvas（原 256，终极画质翻倍），
  // 绘图坐标沿用原 256 基准，靠 ctx.scale(2,2) 让线条/曲线按 2x 精度抗锯齿渲染，更细腻。
  _texCache: {},
  _normalCache: {},
  _procTex: function (kind) {
    if (this._texCache[kind]) return this._texCache[kind];
    var TEX = 512;                         // 终极画质：4 倍像素
    var c = document.createElement('canvas'); c.width = c.height = TEX;
    var x = c.getContext('2d'), i, j;
    x.scale(TEX / 256, TEX / 256);         // 沿用原 256 坐标，2x 精度绘制
    function rnd(n) { var v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
    if (kind === 'wood' || kind === 'woodV') {
      // woodV：整图旋转 90°，木纹沿构件长轴（立柱/矛杆/门柱用），
      // 横梁/板材用 wood——纹理方向跟随构件方向，不再一律横纹
      if (kind === 'woodV') { x.translate(128, 128); x.rotate(Math.PI / 2); x.translate(-128, -128); }
      x.fillStyle = '#7a5636'; x.fillRect(0, 0, 256, 256);
      for (i = 0; i < 4; i++) { // 横板
        var y0 = i * 64;
        x.fillStyle = 'rgba(' + (96 + rnd(i) * 40 | 0) + ',' + (64 + rnd(i + 9) * 26 | 0) + ',36,0.55)';
        x.fillRect(0, y0, 256, 64);
        for (j = 0; j < 26; j++) { // 木纹丝
          x.strokeStyle = 'rgba(52,34,18,' + (0.12 + rnd(i * 31 + j) * 0.25) + ')';
          x.lineWidth = 1 + rnd(j + i) * 1.6;
          x.beginPath();
          var gy = y0 + 4 + rnd(j * 3 + i) * 56;
          x.moveTo(0, gy);
          x.bezierCurveTo(80, gy + (rnd(j) - 0.5) * 7, 170, gy + (rnd(j + 4) - 0.5) * 7, 256, gy + (rnd(j + 8) - 0.5) * 5);
          x.stroke();
        }
        x.fillStyle = 'rgba(28,18,10,0.9)'; x.fillRect(0, y0 + 61, 256, 3); // 板缝
        x.fillStyle = 'rgba(255,220,170,0.16)'; x.fillRect(0, y0, 256, 2); // 板沿高光
        var kx = 30 + rnd(i * 7) * 190, ky = y0 + 16 + rnd(i * 13) * 32; // 木结
        x.strokeStyle = 'rgba(44,28,14,0.75)'; x.lineWidth = 2;
        x.beginPath(); x.ellipse(kx, ky, 7, 4.5, 0.3, 0, 6.29); x.stroke();
        x.beginPath(); x.ellipse(kx, ky, 3.4, 2.2, 0.3, 0, 6.29); x.stroke();
      }
    } else if (kind === 'stone') {
      x.fillStyle = '#4c525a'; x.fillRect(0, 0, 256, 256);
      for (i = 0; i < 5; i++) for (j = 0; j < 4; j++) { // 砌石错缝
        var sx = j * 64 + (i % 2) * 32 - 32, sy = i * 52;
        var tone = 74 + rnd(i * 17 + j * 5) * 34;
        x.fillStyle = 'rgb(' + (tone | 0) + ',' + (tone + 5 | 0) + ',' + (tone + 12 | 0) + ')';
        x.beginPath();
        x.moveTo(sx + 4, sy + 6); x.lineTo(sx + 58, sy + 3); x.lineTo(sx + 61, sy + 44);
        x.lineTo(sx + 30, sy + 49); x.lineTo(sx + 3, sy + 42); x.closePath(); x.fill();
        x.fillStyle = 'rgba(230,238,246,0.20)'; x.fillRect(sx + 6, sy + 4, 50, 3); // 雪沿
        for (var q = 0; q < 22; q++) {
          x.fillStyle = 'rgba(20,24,30,' + (0.1 + rnd(q + i * 40 + j) * 0.22) + ')';
          x.fillRect(sx + 6 + rnd(q * 3 + j) * 50, sy + 6 + rnd(q * 7 + i) * 38, 2.4, 2);
        }
      }
    } else if (kind === 'roof') {
      x.fillStyle = '#8a6d3f'; x.fillRect(0, 0, 256, 256);
      for (i = 0; i < 900; i++) { // 茅草丝
        var gx = rnd(i * 3) * 256, gy2 = rnd(i * 5) * 256, gl = 16 + rnd(i * 7) * 30;
        x.strokeStyle = 'rgba(' + (104 + rnd(i) * 70 | 0) + ',' + (78 + rnd(i + 2) * 46 | 0) + ',34,' + (0.35 + rnd(i + 4) * 0.4) + ')';
        x.lineWidth = 1.4;
        x.beginPath(); x.moveTo(gx, gy2); x.lineTo(gx + (rnd(i + 6) - 0.5) * 6, gy2 + gl); x.stroke();
      }
      for (i = 0; i < 4; i++) { x.fillStyle = 'rgba(52,38,18,0.5)'; x.fillRect(0, i * 64 + 56, 256, 8); } // 草层影
      for (i = 0; i < 12; i++) { // 残雪
        x.fillStyle = 'rgba(226,234,240,' + (0.25 + rnd(i) * 0.35) + ')';
        x.beginPath(); x.ellipse(rnd(i * 11) * 256, rnd(i * 13) * 256, 16 + rnd(i) * 30, 6 + rnd(i + 3) * 10, rnd(i) * 3, 0, 6.29); x.fill();
      }
    } else if (kind === 'cloth') {
      x.fillStyle = '#a08c6e'; x.fillRect(0, 0, 256, 256);
      for (i = 0; i < 256; i += 4) {
        x.fillStyle = i % 8 ? 'rgba(70,58,40,0.16)' : 'rgba(255,244,220,0.13)';
        x.fillRect(i, 0, 2, 256); x.fillRect(0, i, 256, 2);
      }
      for (i = 0; i < 14; i++) { // 补丁
        x.fillStyle = 'rgba(' + (110 + rnd(i) * 50 | 0) + ',' + (88 + rnd(i + 2) * 36 | 0) + ',58,0.5)';
        x.fillRect(rnd(i * 7) * 210, rnd(i * 11) * 210, 26 + rnd(i) * 30, 20 + rnd(i + 5) * 26);
      }
    } else if (kind === 'leather') {
      // 磨损皮革：深棕底 + 油渍斑 + 细裂纹 + 边缘磨白
      x.fillStyle = '#5c4030'; x.fillRect(0, 0, 256, 256);
      for (i = 0; i < 90; i++) {
        x.fillStyle = 'rgba(' + (52 + rnd(i) * 60 | 0) + ',' + (34 + rnd(i + 2) * 40 | 0) + ',22,' + (0.2 + rnd(i + 4) * 0.3) + ')';
        x.beginPath(); x.ellipse(rnd(i * 3) * 256, rnd(i * 5) * 256, 12 + rnd(i) * 42, 7 + rnd(i + 3) * 22, rnd(i) * 3, 0, 6.29); x.fill();
      }
      x.strokeStyle = 'rgba(30,19,12,0.55)'; x.lineWidth = 1;
      for (i = 0; i < 70; i++) {
        var lx2 = rnd(i * 7) * 256, ly2 = rnd(i * 11) * 256;
        x.beginPath(); x.moveTo(lx2, ly2);
        x.lineTo(lx2 + (rnd(i + 1) - 0.5) * 44, ly2 + (rnd(i + 6) - 0.5) * 44); x.stroke();
      }
      for (i = 0; i < 260; i++) { // 磨白毛边
        x.fillStyle = 'rgba(214,188,150,' + (0.12 + rnd(i * 9) * 0.3) + ')';
        x.fillRect(rnd(i * 13) * 256, rnd(i * 17) * 256, 3.2, 1.4);
      }
    } else if (kind === 'iron') {
      // 旧铁：冷灰底 + 拉丝 + 锈斑 + 敲痕（金属度在材质层给，贴图只给色差）
      x.fillStyle = '#565e68'; x.fillRect(0, 0, 256, 256);
      for (i = 0; i < 240; i++) {
        x.strokeStyle = 'rgba(' + (140 + rnd(i) * 70 | 0) + ',' + (150 + rnd(i + 2) * 66 | 0) + ',' + (162 + rnd(i + 4) * 60 | 0) + ',' + (0.1 + rnd(i + 6) * 0.22) + ')';
        x.lineWidth = 1;
        var iy = rnd(i * 3) * 256;
        x.beginPath(); x.moveTo(0, iy); x.lineTo(256, iy + (rnd(i + 8) - 0.5) * 14); x.stroke();
      }
      for (i = 0; i < 46; i++) { // 锈
        x.fillStyle = 'rgba(' + (112 + rnd(i) * 40 | 0) + ',' + (62 + rnd(i + 2) * 26 | 0) + ',34,' + (0.18 + rnd(i + 4) * 0.34) + ')';
        x.beginPath(); x.ellipse(rnd(i * 7) * 256, rnd(i * 11) * 256, 4 + rnd(i) * 17, 3 + rnd(i + 3) * 9, rnd(i) * 3, 0, 6.29); x.fill();
      }
      for (i = 0; i < 60; i++) {
        x.fillStyle = 'rgba(22,26,32,' + (0.16 + rnd(i * 9) * 0.3) + ')';
        x.fillRect(rnd(i * 13) * 256, rnd(i * 17) * 256, 2.6, 1.8);
      }
    } else { // snow
      x.fillStyle = '#c7d2da'; x.fillRect(0, 0, 256, 256);
      for (i = 0; i < 40; i++) {
        var g2 = x.createRadialGradient(rnd(i * 3) * 256, rnd(i * 5) * 256, 0, rnd(i * 3) * 256, rnd(i * 5) * 256, 30 + rnd(i) * 60);
        g2.addColorStop(0, i % 2 ? 'rgba(255,255,255,0.35)' : 'rgba(150,168,188,0.30)');
        g2.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g2; x.fillRect(0, 0, 256, 256);
      }
      for (i = 0; i < 500; i++) { // 雪晶闪点
        x.fillStyle = 'rgba(255,255,255,' + (0.35 + rnd(i * 9) * 0.6) + ')';
        x.fillRect(rnd(i * 13) * 256, rnd(i * 17) * 256, 1.6, 1.6);
      }
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = DL.Quality ? DL.Quality.get().aniso : 4;
    if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    this._texCache[kind] = tex;
    return tex;
  },
  // 从色图亮度用 Sobel 差分生成切线空间法线贴图（终极画质：真实法线 > 弱 bump）
  _normalFromCanvas: function (src, strength) {
    if (!src || !src.getContext || !src.width) return null;
    var w = src.width, h = src.height;
    var sctx = src.getContext('2d');
    var data;
    try { data = sctx.getImageData(0, 0, w, h).data; } catch (e) { return null; }
    var nc = document.createElement('canvas'); nc.width = w; nc.height = h;
    var nctx = nc.getContext('2d');
    var out = nctx.createImageData(w, h), od = out.data;
    var lum = new Float32Array(w * h);
    for (var p = 0; p < w * h; p++) {
      lum[p] = (data[p * 4] * 0.299 + data[p * 4 + 1] * 0.587 + data[p * 4 + 2] * 0.114) / 255;
    }
    var S = strength || 2.2;
    function L(x, y) { x = (x + w) % w; y = (y + h) % h; return lum[y * w + x]; }
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      // Sobel 梯度
      var gx = -L(x-1,y-1) - 2*L(x-1,y) - L(x-1,y+1) + L(x+1,y-1) + 2*L(x+1,y) + L(x+1,y+1);
      var gy = -L(x-1,y-1) - 2*L(x,y-1) - L(x+1,y-1) + L(x-1,y+1) + 2*L(x,y+1) + L(x+1,y+1);
      var nx = gx * S, ny = gy * S, nz = 1;
      var len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      var idx = (y * w + x) * 4;
      od[idx]     = (nx / len * 0.5 + 0.5) * 255;
      od[idx + 1] = (ny / len * 0.5 + 0.5) * 255;
      od[idx + 2] = (nz / len * 0.5 + 0.5) * 255;
      od[idx + 3] = 255;
    }
    nctx.putImageData(out, 0, 0);
    var nt = new THREE.CanvasTexture(nc);
    nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
    nt.anisotropy = DL.Quality ? DL.Quality.get().aniso : 4;
    return nt;
  },
  _normalTex: function (kind) {
    if (this._normalCache[kind]) return this._normalCache[kind];
    // v10.3.1 修入城打不开：_procTex 返回 CanvasTexture，_normalFromCanvas 要的是
    // canvas 本体（texture.image）；此前传错类型必抛 TypeError，_texMat 全灭、
    // 3D 场景构建第一步就失败，切画质也救不回来（与画质无关）。
    var tex = this._procTex(kind);
    var src = tex && tex.image && tex.image.getContext ? tex.image : null;
    var nt = src ? this._normalFromCanvas(src, 2.0) : null;
    if (!nt) nt = new THREE.Texture(); // 降级：空法线图
    this._normalCache[kind] = nt;
    return nt;
  },
  // 带纹理+bump 的 PBR 材质（同纹理克隆设 repeat，避免互相污染）
  _matCache: {},
  _texMat: function (kind, color, rx, ry, rough, metal) {
    var key = kind + '|' + color + '|' + rx + '|' + ry + '|' + rough + '|' + metal;
    if (this._matCache[key]) return this._matCache[key];
    var tex = this._procTex(kind).clone();
    tex.needsUpdate = true;
    tex.repeat.set(rx || 1, ry || 1);
    // 终极画质：真实法线贴图（共享法线图 clone 后同 repeat），保留轻 bump 叠加细节
    var useNormal = !(DL.Quality && DL.Quality.get().normal === false);
    var ntex = useNormal ? this._normalTex(kind).clone() : null;
    if (ntex) { ntex.needsUpdate = true; ntex.repeat.set(rx || 1, ry || 1); }
    var mat = new THREE.MeshStandardMaterial({
      map: tex, normalMap: ntex, bumpMap: tex, bumpScale: 0.28,
      color: color === undefined ? 0xffffff : color,
      roughness: rough === undefined ? 0.92 : rough,
      metalness: metal === undefined ? 0.02 : metal
    });
    if (THREE.Vector2 !== undefined) mat.normalScale = new THREE.Vector2(0.85, 0.85);
    mat.userData.shared = true;
    this._matCache[key] = mat;
    return mat;
  },
  // 径向辉光精灵（灯笼/火焰/窗光的空气感）
  _glowSprite: function (color, scale, opacity) {
    if (!this._glowTex) {
      var c = document.createElement('canvas'); c.width = c.height = 256; // 终极画质：辉光贴图 256²（原 128²）
      var x = c.getContext('2d');
      var g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.28, 'rgba(255,255,255,0.42)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 256, 256);
      this._glowTex = new THREE.CanvasTexture(c);
    }
    var sm = new THREE.SpriteMaterial({
      map: this._glowTex, color: color, transparent: true,
      opacity: opacity === undefined ? 0.5 : opacity,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    sm.userData.own = true;   // 建筑重建释放时只放材质，辉光贴图共享不放
    var sp = new THREE.Sprite(sm);
    sp.scale.set(scale, scale, 1);
    return sp;
  },

  _build: function () {
    var self = this;
    var canvas = document.getElementById('camp3d');
    var q = DL.Quality ? DL.Quality.get() : DL.QUALITY.high;
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio((DL.Quality ? DL.Quality.dpr(q) : Math.min(window.devicePixelRatio || 1, 2)) * (DL.Perf ? DL.Perf.scale : 1));
    this.renderer.shadowMap.enabled = q.shadows !== false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // 电影级色调：sRGB 输出 + ACES 胶片曲线，火光高光不死白、暗部有层次
    if (THREE.sRGBEncoding !== undefined) this.renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping !== undefined) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = q.exposure;
    }
    // 物理正确光照：光强按距离平方衰减，火光更真实
    if ('physicallyCorrectLights' in this.renderer) this.renderer.physicallyCorrectLights = false; // 关闭以保留原美术光强，靠补光增强
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1220);          // 墨夜蓝
    this.scene.fog = new THREE.FogExp2(0x141c2a, 0.016);
    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.1, 300);
    this._setupPostFX(q);   // 辉光后处理必须在 scene/camera 建好后（此前顺序反了，RenderPass 拿到 undefined）

    // 灯光：冷月光 + 篝火暖光（唯一暖光源）
    this._hemi = new THREE.HemisphereLight(0x8fa8c8, 0x2a2118, 0.85);
    this.scene.add(this._hemi);
    this._amb = new THREE.AmbientLight(0x46587a, 0.42);
    this.scene.add(this._amb);
    var moon = new THREE.DirectionalLight(0xaac4e8, 0.95);
    moon.position.set(-30, 42, -18);
    moon.castShadow = q.shadows !== false;
    moon.shadow.mapSize.set(q.shadow, q.shadow);
    this._moon = moon;   // 存引用：切换画质档位时可调阴影贴图尺寸
    moon.shadow.camera.left = -26; moon.shadow.camera.right = 26;
    moon.shadow.camera.top = 26; moon.shadow.camera.bottom = -26;
    moon.shadow.camera.far = 110; moon.shadow.bias = -0.0008;
    this.scene.add(moon);
    this._fireLight = new THREE.PointLight(0xff8a3d, 2.6, 52, 1.55);
    this._fireLight.position.set(0, 1.6, 0);
    this.scene.add(this._fireLight);
    var domeLight = new THREE.PointLight(0x3fa7ff, 0.5, 60, 1.8);
    domeLight.position.set(0, 14, 0);
    this.scene.add(domeLight);

    this._buildSky();
    this._buildGround();
    this._buildGeography();   // 四分区地貌+南门古道（与 2D 同方位，全部罩外）
    this._buildAltar();
    this._buildHuts();
    this._buildFence();
    this._buildVillagers();
    this._buildDome();
    this._buildSnow();
    this._buildMountains();
    this._buildProps();
    this._buildSouthRoute();   // 南门样板路线：踏石视线/风标/破边防/霜脊
    // 阴影：营地内实体投射、地面接收（名牌/粒子/穹顶不参与）
    this.scene.traverse(function (o) {
      if (o.isMesh && o.material && !o.material.transparent && !o.material.isShaderMaterial) {
        var wp = new THREE.Vector3(); o.getWorldPosition(wp);
        var br = o.geometry && o.geometry.boundingSphere ? o.geometry.boundingSphere.radius : 0;
        if (!br && o.geometry && o.geometry.computeBoundingSphere) { o.geometry.computeBoundingSphere(); br = o.geometry.boundingSphere.radius; }
        if (Math.hypot(wp.x, wp.z) < 30 && br < 30) {
          o.castShadow = br >= 0.1;   // 小件（缠圈/碎发/钉）不进阴影通道，省 draw call
          o.receiveShadow = true;
        }
      }
    });
    this._buildGroup = new THREE.Group();
    this.scene.add(this._buildGroup);
    this._bindInput(canvas);
    this._subdivide(this.scene);   // 终极画质：低模几何体按档位细分（圆滑建模）
    // 场景首次构建（含细分/法线贴图生成）会有一次长卡顿，不计入帧率采样，避免开局误降倍率
    if (DL.Perf) DL.Perf.reset();
    this.built = true;
  },

  _buildSky: function () {
    // 天空渐变穹（墨夜蓝→地平线青灰雾光，shader 无贴图感）
    var sky = new THREE.Mesh(
      new THREE.SphereGeometry(220, 24, 14),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color(0x060b18) }, mid: { value: new THREE.Color(0x14203a) }, low: { value: new THREE.Color(0x3a4a5e) } },
        vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP;' +
          'void main(){ float h=normalize(vP).y; vec3 c=h>0.25?mix(mid,top,smoothstep(0.25,0.85,h)):mix(low,mid,smoothstep(-0.05,0.25,h));' +
          ' gl_FragColor=vec4(c,1.0); }'
      })
    );
    this.scene.add(sky);
    // 星空
    var n = 900, pos = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.48 + 0.06, r = 190;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
      pos[i * 3 + 1] = Math.sin(e) * r;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this._stars = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xd8e4f2, size: 1.25, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9
    }));
    this.scene.add(this._stars);
    // 惨白月亮
    var moonMesh = new THREE.Mesh(
      new THREE.CircleGeometry(9, 32),
      new THREE.MeshBasicMaterial({ color: 0xe6ecf2, fog: false })
    );
    moonMesh.position.set(-85, 95, -150);
    moonMesh.lookAt(0, 4, 0);
    this.scene.add(moonMesh);
    var halo = new THREE.Mesh(
      new THREE.CircleGeometry(17, 32),
      new THREE.MeshBasicMaterial({ color: 0x8fa8c8, fog: false, transparent: true, opacity: 0.16 })
    );
    halo.position.copy(moonMesh.position).multiplyScalar(0.99);
    halo.lookAt(0, 4, 0);
    this.scene.add(halo);
    var moonGlow = this._glowSprite(0xbdd2ea, 52, 0.32);
    moonGlow.position.copy(moonMesh.position);
    this.scene.add(moonGlow);
    // 远山剪影
    for (var m = 0; m < 9; m++) {
      var ma = m / 9 * Math.PI * 2 + 0.3;
      var mh = 16 + (m * 37 % 13);
      var mtn = new THREE.Mesh(
        new THREE.ConeGeometry(34 + (m * 23 % 18), mh, 6),
        new THREE.MeshStandardMaterial({ color: 0x2a3648, roughness: 1, flatShading: true })
      );
      mtn.position.set(Math.cos(ma) * 130, mh / 2 - 2, Math.sin(ma) * 130);
      this.scene.add(mtn);
      var cap2 = new THREE.Mesh(
        new THREE.ConeGeometry((34 + (m * 23 % 18)) * 0.38, mh * 0.38, 6),
        this._texMat('snow', 0xdfe8f0, 2, 1, 0.9)
      );
      cap2.position.set(mtn.position.x, mh - 2 - mh * 0.19, mtn.position.z);
      this.scene.add(cap2);
    }
  },

  // 干裂荒原地面纹理（程序绘制 CanvasTexture）
  _groundTexture: function () {
    var c = document.createElement('canvas');
    c.width = c.height = 1024;                 // 终极画质：地面 1024²（原 512²）
    var x = c.getContext('2d');
    x.scale(2, 2);                             // 沿用原 512 绘图坐标，2x 精度
    x.fillStyle = '#5d4f3a';
    x.fillRect(0, 0, 512, 512);
    var i, j;
    for (i = 0; i < 2600; i++) {
      x.fillStyle = 'rgba(' + (60 + Math.random() * 60 | 0) + ',' + (48 + Math.random() * 44 | 0) + ',' + (30 + Math.random() * 30 | 0) + ',0.5)';
      x.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 5, 2 + Math.random() * 4);
    }
    // 残雪
    for (i = 0; i < 34; i++) {
      x.fillStyle = 'rgba(201,210,214,' + (0.12 + Math.random() * 0.22) + ')';
      x.beginPath();
      x.ellipse(Math.random() * 512, Math.random() * 512, 18 + Math.random() * 52, 8 + Math.random() * 20, Math.random() * 3, 0, Math.PI * 2);
      x.fill();
    }
    // 裂纹
    x.strokeStyle = 'rgba(28,21,13,0.65)';
    x.lineWidth = 1.6;
    for (i = 0; i < 52; i++) {
      var cx = Math.random() * 512, cy = Math.random() * 512, ang = Math.random() * 6.28;
      x.beginPath(); x.moveTo(cx, cy);
      for (j = 0; j < 5; j++) {
        ang += (Math.random() - 0.5) * 1.6;
        cx += Math.cos(ang) * (14 + Math.random() * 30);
        cy += Math.sin(ang) * (14 + Math.random() * 30);
        x.lineTo(cx, cy);
      }
      x.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 9);
    tex.anisotropy = DL.Quality ? DL.Quality.get().aniso : 4; // 终极画质：斜视地面更清晰
    return tex;
  },

  _buildGround: function () {
    var groundGeo = new THREE.CircleGeometry(150, 96);
    // 地形起伏：罩外荒原隆起雪丘，营地内保持平整（顶点位移+重算法线）
    var gp = groundGeo.attributes.position;
    for (var gi = 0; gi < gp.count; gi++) {
      var gx = gp.getX(gi), gy = gp.getY(gi), gr = Math.hypot(gx, gy);
      if (gr > 26) {
        var lift = Math.min(1, (gr - 26) / 34);
        gp.setZ(gi, lift * (Math.sin(gx * 0.11) * Math.cos(gy * 0.09) * 1.6 + Math.sin(gr * 0.16) * 0.9));
      }
    }
    groundGeo.computeVertexNormals();
    var ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({ map: this._groundTexture(), bumpMap: this._procTex('snow'), bumpScale: 0.35, roughness: 0.96 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.userData.noSubdivide = true;   // 顶点位移地貌：保留原始网格，细分会抹平起伏
    this.scene.add(ground);
    // 营地夯土圈
    var yardTex = this._groundTexture();
    yardTex.repeat.set(3.2, 3.2);
    var yard = new THREE.Mesh(
      new THREE.CircleGeometry(19.5, 40),
      new THREE.MeshStandardMaterial({ map: yardTex, bumpMap: yardTex, bumpScale: 0.3, color: 0xd8c8a8, roughness: 1 })
    );
    yard.rotation.x = -Math.PI / 2;
    yard.position.y = 0.02;
    this.scene.add(yard);
    // 散石与枯树（罩外荒原）
    var i, a, d;
    for (i = 0; i < 42; i++) {
      a = Math.random() * Math.PI * 2;
      d = 24 + Math.random() * 70;
      var rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.4 + Math.random() * 1.3, 0),
        this._texMat('stone', 0x9aa2ac, 1, 1, 0.95)
      );
      rock.position.set(Math.cos(a) * d, 0.25, Math.sin(a) * d);
      rock.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      this.scene.add(rock);
    }
    for (i = 0; i < 14; i++) {
      a = i / 14 * Math.PI * 2 + 0.22;
      d = 30 + (i * 29 % 34);
      this.scene.add(this._deadTree(Math.cos(a) * d, Math.sin(a) * d, 0.8 + (i * 13 % 10) / 14));
    }
  },

  // 四分区地貌（与 2D 同方位：北=-z 西=-x 东=+x 南=+z，全部罩外 r>=28，
  // 不挡南门路线/建筑槽位）：西北雪松林 / 东北石原 / 西南冻湖 /
  // 东南旧站废墟 / 南门古道东西向横贯南侧。落座高度复刻 _buildGround
  // 罩外起伏公式，物件贴地不悬空。新增网格约 232。
  _buildGeography: function () {
    var self = this, i, j;
    function rnd(n) { var v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
    function groundY(x, z) {
      var r = Math.hypot(x, z);
      if (r <= 26) return 0;
      var lift = Math.min(1, (r - 26) / 34);
      return lift * (Math.sin(x * 0.11) * Math.cos(z * 0.09) * 1.6 + Math.sin(r * 0.16) * 0.9);
    }
    var snowMat = this._texMat('snow', 0xe8eef4, 1.6, 1, 0.88);
    var stoneMat = this._texMat('stone', 0x9aa5b2, 1.4, 1.4, 0.96);

    // ---- 西北（-x,-z）雪松林：18 棵，半径 33-60，锥体层叠针叶+雪顶 ----
    var needleMats = [
      this._mat(0x22453a, { roughness: 1, flatShading: true }),
      this._mat(0x2a5040, { roughness: 1, flatShading: true })
    ];
    var trunkMat = this._texMat('woodV', 0x6e5236, 0.6, 1.6, 0.96);
    for (i = 0; i < 18; i++) {
      var ring = i % 3, idx = Math.floor(i / 3);
      var pa = (192 + idx * 13 + ring * 4 + rnd(i * 3) * 5) * Math.PI / 180;
      var pr = 33 + ring * 12 + (idx % 2) * 3 + rnd(i * 7) * 3;
      var px = Math.cos(pa) * pr, pz = Math.sin(pa) * pr;
      var ps = 0.85 + ((i * 37) % 10) / 22;
      var pine = new THREE.Group();
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 1.9, 6), trunkMat);
      trunk.position.y = 0.75;
      pine.add(trunk);
      var layers = [[1.9, 2.6, 2.2], [1.45, 2.2, 3.6], [0.95, 1.8, 4.9]];
      for (j = 0; j < 3; j++) {
        var cone = new THREE.Mesh(
          new THREE.ConeGeometry(layers[j][0], layers[j][1], 8), needleMats[(i + j) % 2]);
        cone.position.y = layers[j][2];
        cone.rotation.y = rnd(i * 11 + j) * 0.8;
        pine.add(cone);
      }
      var snowTop = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.05, 8), snowMat);
      snowTop.position.y = 5.72;
      pine.add(snowTop);
      pine.position.set(px, groundY(px, pz) - 0.15, pz);
      pine.scale.setScalar(ps);
      pine.rotation.y = rnd(i * 13) * Math.PI * 2;
      this.scene.add(pine);
    }

    // ---- 东北（+x,-z）石原：大岩块群 + 石柱（带雪帽） ----
    for (i = 0; i < 14; i++) {
      var ra = (-78 + (i * 53 % 68) + rnd(i * 5) * 6) * Math.PI / 180;
      var rr = 34 + (i * 29 % 27) + rnd(i * 9) * 4;
      var rx = Math.cos(ra) * rr, rz = Math.sin(ra) * rr;
      var rSize = 1.2 + rnd(i * 17) * 1.7;
      var rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rSize, 0), stoneMat);
      rock.position.set(rx, groundY(rx, rz) + rSize * 0.32, rz);
      rock.scale.y = 0.7 + rnd(i * 19) * 0.6;
      rock.rotation.set(rnd(i) * 3, rnd(i + 40) * 3, rnd(i + 80) * 0.6);
      this.scene.add(rock);
    }
    for (i = 0; i < 6; i++) {
      var ca = (-70 + i * 12 + rnd(i * 23) * 5) * Math.PI / 180;
      var cr2 = 38 + (i % 3) * 9 + rnd(i * 29) * 4;
      var cx = Math.cos(ca) * cr2, cz = Math.sin(ca) * cr2;
      var ch = (i % 3 === 2) ? 2.4 + rnd(i) : 4.2 + rnd(i * 31) * 2.4;   // 每三根一根断柱
      var cRad = 0.55 + rnd(i * 37) * 0.28;
      var pillarG = new THREE.Group();
      var pillar = new THREE.Mesh(new THREE.CylinderGeometry(cRad * 0.82, cRad, ch, 7), stoneMat);
      pillar.position.y = ch / 2 - 0.4;
      pillarG.add(pillar);
      var pCap = new THREE.Mesh(new THREE.SphereGeometry(cRad * 1.12, 8, 6), snowMat);
      pCap.scale.y = 0.34;
      pCap.position.y = ch - 0.38;
      pillarG.add(pCap);
      pillarG.position.set(cx, groundY(cx, cz), cz);
      pillarG.rotation.z = (rnd(i * 41) - 0.5) * 0.14;
      pillarG.rotation.x = (rnd(i * 43) - 0.5) * 0.1;
      this.scene.add(pillarG);
    }

    // ---- 西南（-x,+z）冻湖：扁圆冰面 + 雪岸 + 裂纹线 + 岸石 ----
    var lake = new THREE.Group();
    // 湖体加深：冰面抬至岸缘高程，低岸一侧靠深雪岸贴地，不悬空
    var shore = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.05, 2.4, 36), snowMat);
    shore.scale.set(13, 1, 9.5);
    shore.position.y = -0.85;                 // 雪岸顶 y=0.35
    lake.add(shore);
    var ice = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1.04, 2.0, 36),
      this._mat(0x9fc8dc, { transparent: true, opacity: 0.78, roughness: 0.16, metalness: 0.05 }));
    ice.scale.set(12, 1, 8.5);
    ice.position.y = -0.43;                   // 冰面顶 y=0.57，高于雪岸顶
    lake.add(ice);
    var crackMat = this._mat(0x2c4a5e, { roughness: 0.4 });
    for (i = 0; i < 8; i++) {
      var crack = new THREE.Mesh(new THREE.BoxGeometry(3 + rnd(i * 3) * 4.5, 0.03, 0.09), crackMat);
      crack.position.set((rnd(i * 7) - 0.5) * 15, 0.59, (rnd(i * 11) - 0.5) * 10);
      crack.rotation.y = rnd(i * 13) * Math.PI;
      lake.add(crack);
    }
    for (i = 0; i < 3; i++) {                 // 冰面残雪斑
      var patch = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), snowMat);
      patch.scale.set(2 + rnd(i * 5) * 1.6, 0.12, 1.1 + rnd(i * 7));
      patch.position.set((rnd(i * 17) - 0.5) * 13, 0.56, (rnd(i * 19) - 0.5) * 8);
      patch.rotation.y = rnd(i * 23) * 3;
      lake.add(patch);
    }
    for (i = 0; i < 6; i++) {                 // 岸石（避开北侧古道一线）
      var sa = (0.35 + i * 0.95) % (Math.PI * 2);
      var sx3 = Math.cos(sa) * 12.6, sz3 = Math.sin(sa) * 9.2;
      if (sz3 < -6) sz3 = -6 - rnd(i) * 1.5;
      var sSize = 0.55 + rnd(i * 29) * 0.7;
      var sRock = new THREE.Mesh(new THREE.DodecahedronGeometry(sSize, 0), stoneMat);
      sRock.position.set(sx3, 0.25, sz3);
      sRock.rotation.set(rnd(i) * 3, rnd(i + 9) * 3, 0);
      lake.add(sRock);
    }
    lake.position.set(-46, groundY(-46, 44) + 1.08, 44);   // 洼地湖心，冰面≈岸缘高程
    lake.rotation.y = 0.42;
    this.scene.add(lake);

    // ---- 东南（+x,+z）旧站废墟：残墙 + 断柱 + 倒梁 + 瓦砾 ----
    var ruins = new THREE.Group();
    var ruinsBaseY = groundY(42, 44) - 0.25;
    // 废墟占地内地面高差大，逐件按世界坐标落座（rotY=-0.4 的逆变换）
    function seatY(lx, lz) {
      var wx = 42 + lx * Math.cos(0.4) - lz * Math.sin(0.4);
      var wz = 44 + lx * Math.sin(0.4) + lz * Math.cos(0.4);
      return groundY(wx, wz) - ruinsBaseY;
    }
    var wallMat = this._texMat('stone', 0x8f99a6, 2.4, 1.2, 0.97);
    // [x, z, 长, 高, rotY]：北墙留门洞、西墙半塌、南墙只剩墙基
    var walls = [
      [-4.6, -5, 5.2, 3.1, 0], [3.8, -5, 6.4, 2.5, 0],
      [-7.2, -1.2, 7.6, 2.0, Math.PI / 2], [-7.2, 4.4, 3.6, 1.1, Math.PI / 2],
      [7.2, -0.6, 8.8, 2.7, Math.PI / 2],
      [-2.5, 5.2, 9.4, 0.85, 0], [5.6, 5.2, 3.2, 1.5, 0.06]
    ];
    for (i = 0; i < walls.length; i++) {
      var w = walls[i];
      var wall = new THREE.Mesh(new THREE.BoxGeometry(w[2], w[3], 0.72), wallMat);
      wall.position.set(w[0], seatY(w[0], w[1]) + w[3] / 2 - 0.45, w[1]);
      wall.rotation.y = w[4];
      wall.rotation.z = (rnd(i * 7) - 0.5) * 0.03;
      ruins.add(wall);
    }
    var colSpots = [[-3.6, -1.6, 3.4], [0.2, -1.6, 2.1], [4.0, -1.6, 3.9]];
    for (i = 0; i < colSpots.length; i++) {
      var col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.46, colSpots[i][2], 9), wallMat);
      col.position.set(colSpots[i][0], seatY(colSpots[i][0], colSpots[i][1]) + colSpots[i][2] / 2 - 0.3, colSpots[i][1]);
      ruins.add(col);
      var capital = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.34, 1.05), stoneMat);
      capital.position.set(colSpots[i][0], seatY(colSpots[i][0], colSpots[i][1]) + colSpots[i][2] - 0.13, colSpots[i][1]);
      capital.rotation.y = rnd(i * 11) * 0.5;
      ruins.add(capital);
    }
    for (i = 0; i < 2; i++) {                 // 倒塌断柱两截
      var fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.44, 2.2 - i * 0.7, 9), wallMat);
      fallen.position.set(1.8 + i * 2.3, seatY(1.8 + i * 2.3, 2.2 + i * 0.9) + 0.05, 2.2 + i * 0.9);
      fallen.rotation.z = Math.PI / 2;
      fallen.rotation.y = 0.5 + i * 0.35;
      ruins.add(fallen);
    }
    var lintelF = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.5, 0.8), wallMat);
    lintelF.position.set(-1.2, seatY(-1.2, 3.6) + 0.02, 3.6);
    lintelF.rotation.y = -0.38;
    lintelF.rotation.z = 0.05;
    ruins.add(lintelF);
    for (i = 0; i < 10; i++) {                // 瓦砾
      var rub = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.32 + rnd(i * 13) * 0.5, 0), stoneMat);
      var rubX = (rnd(i * 17) - 0.5) * 13, rubZ = (rnd(i * 19) - 0.5) * 9;
      rub.position.set(rubX, seatY(rubX, rubZ) + 0.02, rubZ);
      rub.rotation.set(rnd(i) * 3, rnd(i + 5) * 3, 0);
      ruins.add(rub);
    }
    ruins.position.set(42, ruinsBaseY, 44);
    ruins.rotation.y = -0.4;
    this.scene.add(ruins);

    // ---- 南门古道：东西向土路带 z=30 横贯 x=-70..70，穿过南门轴线；
    //      一条平坦支路自南门（z≈19）接至古道。分段贴合地面起伏 ----
    var dirtMat = this._texMat('snow', 0x8a7a5e, 6, 1.6, 1);
    var rutMat = this._mat(0x3d3326, { roughness: 1 });
    function roadSeg(cx, cz, len, wid, alongX) {
      var seg = new THREE.Group();
      var band = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? len : wid, 0.5, alongX ? wid : len), dirtMat);
      seg.add(band);
      for (var s2 = -1; s2 <= 1; s2 += 2) {   // 双车辙深色带
        var rut = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? len : 0.55, 0.05, alongX ? 0.55 : len), rutMat);
        if (alongX) rut.position.set(0, 0.27, s2 * wid * 0.24);
        else rut.position.set(s2 * wid * 0.24, 0.27, 0);
        seg.add(rut);
      }
      seg.position.set(cx, groundY(cx, cz) + 0.15, cz);
      if (alongX) seg.rotation.z = Math.atan((groundY(cx + len / 2, cz) - groundY(cx - len / 2, cz)) / len);
      else seg.rotation.x = -Math.atan((groundY(cx, cz + len / 2) - groundY(cx, cz - len / 2)) / len);
      self.scene.add(seg);
    }
    for (i = 0; i < 14; i++) roadSeg(-65 + i * 10, 30, 10.6, 5.2, true);
    for (i = 0; i < 3; i++) roadSeg(0, 21 + i * 4, 4.4, 3.6, false);
    for (i = 0; i < 10; i++) {                // 路边石（双侧，支路口两块作门柱石）
      var ex = -63 + i * 14;
      for (j = -1; j <= 1; j += 2) {
        var ez = 30 + j * 3.1;
        var eSize = 0.42 + rnd(i * 7 + j) * 0.35;
        var eStone = new THREE.Mesh(new THREE.DodecahedronGeometry(eSize, 0), stoneMat);
        eStone.position.set(ex, groundY(ex, ez) + eSize * 0.4, ez);
        eStone.rotation.set(rnd(i + j) * 3, rnd(i * 3 + j) * 3, 0);
        this.scene.add(eStone);
      }
    }
  },

  _deadTree: function (x, z, s) {
    var g = new THREE.Group();
    var bark = this._mat(0x35291c);
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * s, 0.2 * s, 2.6 * s, 6), bark);
    trunk.position.y = 1.3 * s;
    trunk.rotation.z = 0.08;
    g.add(trunk);
    for (var i = 0; i < 5; i++) {
      var br = new THREE.Mesh(new THREE.CylinderGeometry(0.02 * s, 0.06 * s, 1.5 * s, 5), bark);
      br.position.y = (1.7 + i * 0.22) * s;
      br.rotation.z = 0.7 + (i % 3) * 0.35;
      br.rotation.y = i * 1.26;
      br.translateY(0.6 * s);
      g.add(br);
    }
    g.position.set(x, 0, z);
    return g;
  },

  _buildAltar: function () {
    var g = new THREE.Group();
    // 祭坛台
    var platform = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.9, 0.42, 24), this._texMat('stone', 0x8a7a66, 3, 1, 0.95));
    platform.position.y = 0.21;
    g.add(platform);
    // 石圈
    for (var i = 0; i < 12; i++) {
      var a = i / 12 * Math.PI * 2;
      var stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), this._texMat('stone', i % 2 ? 0xaab2bc : 0x8b939e, 1, 1, 0.95));
      stone.position.set(Math.cos(a) * 1.55, 0.55, Math.sin(a) * 1.55);
      stone.rotation.set(i, i * 2.1, 0);
      g.add(stone);
    }
    // 柴堆
    var logMat = this._texMat('wood', 0x9a7a58, 2, 1, 0.95);
    for (var l = 0; l < 7; l++) {
      var log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.7, 6), logMat);
      var la = l / 7 * Math.PI;
      log.position.set(Math.cos(la) * 0.18, 0.52 + (l % 2) * 0.13, Math.sin(la) * 0.18);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = -la;
      g.add(log);
    }
    // 火焰：三层锥体（外橙/中金/芯蓝白）+ 粒子火星
    this._fire = new THREE.Group();
    var layers = [
      [0.78, 2.1, 0xff6e28, 0.62],
      [0.54, 1.65, 0xffaa3c, 0.78],
      [0.32, 1.2, 0xffe1a0, 0.92],
      [0.17, 0.72, 0x8cd2ff, 0.9]
    ];
    for (var f = 0; f < layers.length; f++) {
      var cone = new THREE.Mesh(
        new THREE.ConeGeometry(layers[f][0], layers[f][1], 10),
        new THREE.MeshBasicMaterial({
          color: layers[f][2], transparent: true, opacity: layers[f][3],
          blending: THREE.AdditiveBlending, depthWrite: false
        })
      );
      cone.position.y = 0.55 + layers[f][1] / 2;
      cone.userData.baseH = layers[f][1];
      this._fire.add(cone);
    }
    g.add(this._fire);
    this._fireGlow = this._glowSprite(0xff9a4a, 7.5, 0.5);
    this._fireGlow.position.y = 1.5;
    g.add(this._fireGlow);
    // 火星粒子（v7.1 稳帧：130→64，视觉几乎无差，省每帧 buffer 更新）
    var en = 64, epos = new Float32Array(en * 3);
    for (var e = 0; e < en; e++) {
      epos[e * 3] = (Math.random() - 0.5) * 1.1;
      epos[e * 3 + 1] = Math.random() * 3.4;
      epos[e * 3 + 2] = (Math.random() - 0.5) * 1.1;
    }
    var egeo = new THREE.BufferGeometry();
    egeo.setAttribute('position', new THREE.BufferAttribute(epos, 3));
    this._embers = new THREE.Points(egeo, new THREE.PointsMaterial({
      color: 0xffb45e, size: 0.07, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    this._embers.position.y = 0.6;
    g.add(this._embers);
    // 诡石红晶（祭坛四角）
    this._crystals = [];
    for (var ci = 0; ci < 4; ci++) {
      var ca = ci / 4 * Math.PI * 2 + Math.PI / 4;
      var cry = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.3, 0),
        new THREE.MeshStandardMaterial({ color: 0xd83a30, emissive: 0x9e1a12, emissiveIntensity: 0.9, roughness: 0.16, metalness: 0.15, flatShading: true })
      );
      cry.position.set(Math.cos(ca) * 2.35, 0.62, Math.sin(ca) * 2.35);
      cry.scale.y = 1.7;
      g.add(cry);
      this._crystals.push(cry);
    }
    // 围坐的圆木凳
    for (var si = 0; si < 4; si++) {
      var sa2 = si / 4 * Math.PI * 2 + 0.5;
      var bench = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.2, 8), logMat);
      bench.position.set(Math.cos(sa2) * 3.6, 0.26, Math.sin(sa2) * 3.6);
      bench.rotation.z = Math.PI / 2;
      bench.rotation.y = -sa2;
      g.add(bench);
    }
    this.scene.add(g);
  },

  _hut: function (x, z, rotY, scale) {
    var g = new THREE.Group();
    var wallMat = this._texMat('wood', 0xb08a62, 2, 1.2, 0.94);
    var walls = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.1, 2.8), wallMat);
    walls.position.y = 1.05;
    g.add(walls);
    // 木板纹（横梁）
    for (var i = 0; i < 3; i++) {
      var beam = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.12, 2.9), this._texMat('wood', 0x7a5c3c, 2, 0.4, 0.95));
      beam.position.y = 0.5 + i * 0.7;
      g.add(beam);
    }
    // 茅草尖顶
    var roof = new THREE.Mesh(new THREE.ConeGeometry(2.9, 1.5, 4), this._texMat('roof', 0xcbb083, 3, 1.6, 1));
    roof.position.y = 2.85;
    roof.rotation.y = Math.PI / 4;
    roof.scale.z = 0.82;
    g.add(roof);
    // 门洞 + 暖窗（灯火点位）
    var door = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.6),
      new THREE.MeshBasicMaterial({ color: 0x1a120a }));
    door.position.set(-0.7, 0.82, 1.41);
    g.add(door);
    var win = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.55),
      new THREE.MeshStandardMaterial({ color: 0xffc06a, emissive: 0xff9a3c, emissiveIntensity: 1.6, roughness: 0.4 }));
    win.position.set(0.85, 1.3, 1.41);
    g.add(win);
    // 窗棂十字 + 门框 + 屋顶积雪 + 石基座 + 门口灯笼辉光
    var frameMat = this._texMat('wood', 0x6e5236, 1, 0.3, 0.95);
    [[0.85, 1.3, 0.66, 0.06], [0.85, 1.3, 0.06, 0.59]].forEach(function (f) {
      var bar2 = new THREE.Mesh(new THREE.BoxGeometry(f[2], f[3], 0.05), frameMat);
      bar2.position.set(f[0], f[1], 1.43); g.add(bar2);
    });
    var lintel2 = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.14, 0.1), frameMat);
    lintel2.position.set(-0.7, 1.68, 1.43); g.add(lintel2);
    var snowCap = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.72, 4), this._texMat('snow', 0xffffff, 2, 1, 0.85));
    snowCap.position.y = 3.28; snowCap.rotation.y = Math.PI / 4; snowCap.scale.z = 0.82; g.add(snowCap);
    // 屋檐积雪顺坡：四面坡上各贴一层雪板（倾角=屋面坡角，雪沿坡面走、
    // 檐口厚于屋脊），不是只在顶上扣一顶雪帽；背风面（东南）雪层更厚
    var eaveSnow = this._texMat('snow', 0xf2f6f9, 2.4, 1, 0.86);
    for (var ef = 0; ef < 4; ef++) {
      var holder = new THREE.Group();
      holder.rotation.y = ef * Math.PI / 2;
      var thick = (ef === 0 || ef === 1) ? 0.13 : 0.07;   // 南/东背风厚，北/西迎风薄
      var slabS = new THREE.Mesh(new THREE.BoxGeometry(2.5, thick, 1.5), eaveSnow);
      slabS.position.set(0, 2.78, 1.18);
      slabS.rotation.x = -0.5;                              // 与茅草坡面同倾角
      holder.add(slabS);
      var lip = new THREE.Mesh(new THREE.BoxGeometry(2.55, thick * 1.7, 0.34), eaveSnow);
      lip.position.set(0, 2.38, 1.78);                      // 檐口雪舌垂边
      holder.add(lip);
      g.add(holder);
    }
    // 檐下冰棱（南檐向阳融雪再冻，长短不一）
    var iceMat = this._mat(0xcfe4f2, { roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.82 });
    for (var ic = 0; ic < 7; ic++) {
      var icicle = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.22 + (ic % 3) * 0.13, 6), iceMat);
      icicle.position.set(-1.35 + ic * 0.45, 2.18, 1.86);
      icicle.rotation.x = Math.PI;
      g.add(icicle);
    }
    // 背风雪堆：风从西北来，雪在屋东南墙根堆成流线型雪丘，贴墙最高
    var drift = new THREE.Mesh(new THREE.SphereGeometry(1.35, 12, 8), eaveSnow);
    drift.scale.set(1.55, 0.34, 1.0);
    drift.position.set(1.95, 0.02, 1.5);
    drift.rotation.y = -0.6;
    g.add(drift);
    var drift2 = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 7), eaveSnow);
    drift2.scale.set(1.7, 0.26, 0.85);
    drift2.position.set(0.4, 0.0, 2.05);
    drift2.rotation.y = 0.25;
    g.add(drift2);
    var baseStone = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.34, 3.0), this._texMat('stone', 0x9aa2ac, 3, 0.5, 0.95));
    baseStone.position.y = 0.17; g.add(baseStone);
    var chimney = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.9, 0.42), this._texMat('stone', 0xa8b0ba, 1, 1, 0.95));
    chimney.position.set(1.05, 3.15, -0.5); g.add(chimney);
    var doorLan = new THREE.Mesh(new THREE.SphereGeometry(0.13, 9, 8),
      new THREE.MeshStandardMaterial({ color: 0xffb45e, emissive: 0xff8a3c, emissiveIntensity: 2.0, roughness: 0.5 }));
    doorLan.position.set(-1.35, 1.75, 1.5); doorLan.scale.y = 1.18; g.add(doorLan);
    var doorGlow = this._glowSprite(0xffa050, 1.7, 0.42);
    doorGlow.position.copy(doorLan.position); g.add(doorGlow);
    var winGlow = this._glowSprite(0xffb45e, 1.9, 0.3);
    winGlow.position.set(0.85, 1.3, 1.55); g.add(winGlow);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    g.scale.setScalar(scale || 1);
    return g;
  },

  _buildHuts: function () {
    // v9 按设定集精简营地：3D 里同样只留一座居民房（袖珍小屋 / 木屋）。
    // 入夜后非战斗人员躲进屋里；原先的 10 座木屋 + 5 顶帐篷 + 水缸全部移除，
    // 营地观感不再杂乱，只剩诡火与一座房子。
    this.scene.add(this._hut(-8.5, -7.5, 0.7, 1));
  },

  _tent: function (x, z, rotY, scale) {
    var g = new THREE.Group();
    var canvasMat = this._texMat('cloth', 0xcbbda2, 3, 1.6, 1);
    var body = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.2, 8), canvasMat);
    body.position.y = 1.1; g.add(body);
    var skirt = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 2.0, 0.35, 8), this._texMat('cloth', 0xa08c6e, 3, 0.5, 1));
    skirt.position.y = 0.18; g.add(skirt);
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 5), this._texMat('woodV', 0x8a6a48, 0.4, 1, 0.95));
    pole.position.y = 2.55; g.add(pole);
    // 帐顶积雪顺锥坡（上半截雪壳）+ 背风雪堆
    var tentSnow = new THREE.Mesh(new THREE.ConeGeometry(1.18, 1.35, 8, 1, true), this._texMat('snow', 0xeef3f7, 2.4, 1, 0.88));
    tentSnow.position.y = 1.62; g.add(tentSnow);
    var tDrift = new THREE.Mesh(new THREE.SphereGeometry(1.0, 10, 7), this._texMat('snow', 0xe8eef4, 2, 1, 0.9));
    tDrift.scale.set(1.5, 0.3, 0.9); tDrift.position.set(1.35, 0.0, 1.05); tDrift.rotation.y = -0.5; g.add(tDrift);
    var mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.15),
      new THREE.MeshBasicMaterial({ color: 0xffb45e }));
    mouth.position.set(0, 0.62, 1.78); mouth.rotation.x = -0.32; g.add(mouth);
    // 帐绳
    for (var i = 0; i < 4; i++) {
      var a = i / 4 * Math.PI * 2 + 0.4;
      var rope = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.2, 3), this._mat(0x6b5a40));
      rope.position.set(Math.cos(a) * 2.2, 0.7, Math.sin(a) * 2.2);
      rope.rotation.z = Math.cos(a) * 0.7; rope.rotation.x = -Math.sin(a) * 0.7;
      g.add(rope);
    }
    g.position.set(x, 0, z); g.rotation.y = rotY; g.scale.setScalar(scale || 1);
    return g;
  },

  // 营地生活道具：石板路/水井/推车/木桶/柴堆/晾晒架/旗帜/灯笼串/篝火烟
  _buildProps: function () {
    var self = this, i;
    var wood = this._texMat('wood', 0xa87f56, 1.6, 1, 0.94), darkWood = this._texMat('wood', 0x7c5c3a, 1.6, 1, 0.95);
    // 石板路：南门→篝火 + 环火小径
    var stoneMat = this._texMat('stone', 0xb2bac4, 1, 1, 0.92);
    // 南门踏石带：厚边踏石一路引向诡火（视线轴），石面冻土色、裂缝沿厚边
    // 走向、石缘一圈霜边；石间是踩实的冻土暗斑，不是悬空的薄石片
    var frostMat = this._texMat('snow', 0xdfe9f0, 1.4, 1.4, 0.8);
    for (i = 0; i < 13; i++) {
      var sz = 16.5 - i * 1.05, sx2 = Math.sin(i * 1.7) * 0.32;
      var earth = new THREE.Mesh(new THREE.CircleGeometry(0.95, 9), this._mat(0x40382c, { roughness: 1 }));
      earth.rotation.x = -Math.PI / 2;
      earth.position.set(sx2, 0.035, sz);
      earth.scale.set(1, 1.25, 1);
      this.scene.add(earth);
      var rim = new THREE.Mesh(new THREE.CylinderGeometry(0.72 + (i % 3) * 0.1, 0.8, 0.07, 7), frostMat);
      rim.position.set(sx2, 0.055, sz);
      rim.rotation.y = i * 0.8;
      this.scene.add(rim);
      var slab = new THREE.Mesh(new THREE.CylinderGeometry(0.6 + (i % 3) * 0.1, 0.7, 0.17, 7), stoneMat);
      slab.position.set(sx2, 0.1, sz);
      slab.rotation.y = i * 0.8;
      slab.rotation.z = Math.sin(i * 2.3) * 0.02;
      this.scene.add(slab);
      // 裂缝：沿石边切向的暗线（冻胀裂口），每石两道
      for (var cr = 0; cr < 2; cr++) {
        var crackL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.012, 0.035), this._basicMat(0x1e242c));
        var ca2 = i * 0.8 + cr * 2.2;
        crackL.position.set(sx2 + Math.cos(ca2) * 0.34, 0.19, sz + Math.sin(ca2) * 0.34);
        crackL.rotation.y = -ca2 + Math.PI / 2;
        this.scene.add(crackL);
      }
    }
    for (i = 0; i < 16; i++) {
      var a2 = i / 16 * Math.PI * 2;
      var ring = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.08, 7), stoneMat);
      ring.position.set(Math.cos(a2) * 5.1, 0.04, Math.sin(a2) * 5.1);
      this.scene.add(ring);
    }
    // 水井（石圈+木架+吊桶）
    var well = new THREE.Group();
    var wellRing = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.8, 12, 1, true), this._texMat('stone', 0xaab2bc, 4, 1, 0.95));
    wellRing.position.y = 0.4; well.add(wellRing);
    var wellWater = new THREE.Mesh(new THREE.CircleGeometry(0.88, 12),
      new THREE.MeshStandardMaterial({ color: 0x24425e, roughness: 0.08, metalness: 0.55, emissive: 0x0a1a2c }));
    wellWater.rotation.x = -Math.PI / 2; wellWater.position.y = 0.55; well.add(wellWater);
    [-0.95, 0.95].forEach(function (px) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 6), darkWood);
      post.position.set(px, 1.05, 0); well.add(post);
    });
    var cross = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 6), darkWood);
    cross.rotation.z = Math.PI / 2; cross.position.y = 2.0; well.add(cross);
    var bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.3, 8), wood);
    bucket.position.y = 1.25; well.add(bucket);
    well.position.set(7.2, 0, 3.2);
    this.scene.add(well);
    // 推车（车斗+双轮+把手，装柴）
    var cart = new THREE.Group();
    var bed = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.18, 1.05), wood);
    bed.position.y = 0.62; cart.add(bed);
    [[0, 0.5], [0, -0.5]].forEach(function (sd) {
      var side = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.42, 0.08), wood);
      side.position.set(sd[0], 0.88, sd[1]); cart.add(side);
    });
    [-0.62, 0.62].forEach(function (wz) {
      var wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 6, 14), darkWood);
      wheel.position.set(-0.15, 0.42, wz); cart.add(wheel);
    });
    [-0.4, 0.4].forEach(function (hz) {
      var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 5), darkWood);
      handle.position.set(1.35, 0.55, hz); handle.rotation.z = 1.25; cart.add(handle);
    });
    for (i = 0; i < 5; i++) {
      var clog = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.25, 6), this._mat(0x4a3018));
      clog.position.set((i % 3 - 1) * 0.3, 0.85 + Math.floor(i / 3) * 0.16, (i % 2 - 0.5) * 0.4);
      clog.rotation.z = Math.PI / 2; cart.add(clog);
    }
    cart.position.set(-6.8, 0, 5.4); cart.rotation.y = 0.7;
    this.scene.add(cart);
    // 木桶群 + 麻袋
    var barrels = [[4.8, 6.2], [5.5, 5.6], [-9.8, -4.2], [9.6, 1.8], [-3.4, -8.8]];
    barrels.forEach(function (bp) {
      var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.78, 10), wood);
      barrel.position.set(bp[0], 0.39, bp[1]); self.scene.add(barrel);
      var hoop = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.025, 4, 14), new THREE.MeshStandardMaterial({ color: 0x8a929c, roughness: 0.34, metalness: 0.85 }));
      hoop.rotation.x = Math.PI / 2; hoop.position.set(bp[0], 0.55, bp[1]); self.scene.add(hoop);
    });
    [[5.1, 6.9], [-9.2, -3.6], [2.8, 11.2]].forEach(function (sp) {
      var sack = new THREE.Mesh(new THREE.SphereGeometry(0.42, 9, 7), self._mat(0x8a7a5c));
      sack.scale.y = 0.82; sack.position.set(sp[0], 0.34, sp[1]); self.scene.add(sack);
    });
    // 大柴堆（劈柴区）
    for (i = 0; i < 22; i++) {
      var log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 1.5, 6), this._mat(i % 2 ? 0x4a3018 : 0x5c3d20));
      var row = Math.floor(i / 8);
      log.position.set(-8.6 + (i % 8) * 0.21 - row * 0.1, 0.12 + row * 0.19, -1.8 + (i % 3) * 0.05);
      log.rotation.x = Math.PI / 2;
      this.scene.add(log);
    }
    var stump = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.45, 9), this._mat(0x6b4a2f));
    stump.position.set(-7.6, 0.22, -0.6); this.scene.add(stump);
    // 晾晒架（衣物/鱼干）
    var rack = new THREE.Group();
    [-1.3, 1.3].forEach(function (px) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 5), darkWood);
      post.position.set(px, 0.95, 0); rack.add(post);
    });
    var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.8, 5), darkWood);
    bar.rotation.z = Math.PI / 2; bar.position.y = 1.85; rack.add(bar);
    var clothCols = [0x7a4a3a, 0x4a5a6e, 0x9a8a72, 0x5c6e4a];
    for (i = 0; i < 4; i++) {
      var cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.8),
        new THREE.MeshStandardMaterial({ color: clothCols[i], side: THREE.DoubleSide, roughness: 1 }));
      cloth.position.set(-1 + i * 0.66, 1.42, 0);
      cloth.userData.cloth = i;
      rack.add(cloth);
      (this._cloths = this._cloths || []).push(cloth);
    }
    rack.position.set(8.6, 0, 8.8); rack.rotation.y = -0.6;
    this.scene.add(rack);
    // 旗帜（营地四角+南门，红底金纹，飘动）
    this._flags = [];
    var flagSpots = [[-15, -15], [15, -15], [-15, 13], [15, 13], [2.6, 17.5]];
    flagSpots.forEach(function (fp, fi) {
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 4.6, 6), darkWood);
      pole.position.set(fp[0], 2.3, fp[1]); self.scene.add(pole);
      var flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95, 6, 1),
        new THREE.MeshStandardMaterial({ color: 0x7e2320, side: THREE.DoubleSide, roughness: 0.9, emissive: 0x2a0a08 }));
      flag.position.set(fp[0] + 0.78, 4.05, fp[1]);
      flag.userData.phase = fi * 1.3;
      self.scene.add(flag); self._flags.push(flag);
      var finial = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffc06a }));
      finial.position.set(fp[0], 4.68, fp[1]); self.scene.add(finial);
    });
    // 灯笼串（南门→篝火、木屋之间，暖光点列）
    this._lanterns = [];
    var strings = [[[0, 3.0, 17.5], [0, 3.4, 6]], [[-8.5, 2.8, -7.5], [8.8, 2.8, -6.8]], [[-10.5, 2.6, 3.5], [-6.8, 2.6, 5.4]]];
    strings.forEach(function (sg) {
      for (var li = 1; li < 8; li++) {
        var tt = li / 8;
        var lx = sg[0][0] + (sg[1][0] - sg[0][0]) * tt;
        var ly = sg[0][1] + (sg[1][1] - sg[0][1]) * tt - Math.sin(tt * Math.PI) * 0.55;
        var lz = sg[0][2] + (sg[1][2] - sg[0][2]) * tt;
        var lan = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 7),
          new THREE.MeshStandardMaterial({ color: li % 2 ? 0xffb45e : 0xff8a4a, emissive: 0xff8a3c, emissiveIntensity: 1.9, roughness: 0.5 }));
        lan.scale.y = 1.15; lan.position.set(lx, ly, lz);
        lan.userData.phase = li * 0.7 + lx;
        self.scene.add(lan); self._lanterns.push(lan);
      }
    });
    // 篝火烟柱（半透明灰球上飘扩散）
    this._smoke = [];
    for (i = 0; i < 12; i++) {
      var puff = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0x8a97a8, transparent: true, opacity: 0.13, depthWrite: false }));
      puff.userData.phase = i / 12;
      this.scene.add(puff); this._smoke.push(puff);
    }
    // 地形起伏：罩外雪丘环
    for (i = 0; i < 26; i++) {
      var ha = i / 26 * Math.PI * 2 + 0.12;
      var hd = 34 + (i * 37 % 46);
      var hill = new THREE.Mesh(new THREE.SphereGeometry(6 + (i % 5) * 2.2, 10, 7),
        this._texMat('snow', i % 2 ? 0x8fa2b4 : 0xa4b6c6, 3, 2, 0.9));
      hill.scale.y = 0.22 + (i % 4) * 0.05;
      hill.position.set(Math.cos(ha) * hd, -0.4, Math.sin(ha) * hd);
      this.scene.add(hill);
    }
  },

  // 南门样板路线：从南门踏石带到诡火的视线走廊——
  // 两列收分引路石 + 交替矮灯柱把目光一路送到火边；门外霜脊与霜草
  // 全部顺西北风方向倾伏，荒原的方向感与风标一致
  _buildSouthRoute: function () {
    var i, sd;
    var guideStone = this._texMat('stone', 0x9aa5b2, 1, 1, 0.95);
    var snowMat = this._texMat('snow', 0xe6edf3, 1.6, 1, 0.88);
    for (i = 0; i < 9; i++) {
      var gz = 16.8 - i * 1.45;
      var gx = 1.5 - i * 0.055;                 // 向火收分，透视引导
      for (sd = -1; sd <= 1; sd += 2) {
        var gs = new THREE.Mesh(new THREE.DodecahedronGeometry(0.21, 0), guideStone);
        gs.scale.y = 0.72;
        gs.position.set(sd * gx, 0.12, gz);
        gs.rotation.set(i * 1.3, sd * i, 0);
        this.scene.add(gs);
        var gsSnow = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), snowMat);
        gsSnow.scale.y = 0.4;
        gsSnow.position.set(sd * gx, 0.27, gz);
        this.scene.add(gsSnow);
      }
      if (i % 3 === 1) {                        // 矮灯柱交替两侧，暖光接力
        var lsd = (i % 6 === 1) ? -1 : 1;
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.15, 6),
          this._texMat('woodV', 0x6e5236, 0.5, 1.2, 0.95));
        post.position.set(lsd * (gx + 0.42), 0.57, gz);
        this.scene.add(post);
        var lampBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.24), this._ironDarkMat());
        lampBox.position.set(lsd * (gx + 0.42), 1.3, gz);
        this.scene.add(lampBox);
        var lampCore = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 7),
          this._mat(0xffc06a, { emissive: 0xff8a3c, emissiveIntensity: 2.0, roughness: 0.5 }));
        lampCore.scale.y = 1.2;
        lampCore.position.set(lsd * (gx + 0.42), 1.3, gz);
        this.scene.add(lampCore);
        var lampSnow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 4), snowMat);
        lampSnow.rotation.y = Math.PI / 4;
        lampSnow.position.set(lsd * (gx + 0.42), 1.52, gz);
        this.scene.add(lampSnow);
        var lampGlow = this._glowSprite(0xffa050, 1.6, 0.34);
        lampGlow.position.copy(lampCore.position);
        this.scene.add(lampGlow);
      }
    }
    // 门外霜脊：低矮雪脊一列列朝东南延伸（风的雕刻），脊线方向一致
    for (i = 0; i < 12; i++) {
      var ridge = new THREE.Mesh(new THREE.SphereGeometry(1.5, 10, 7), snowMat);
      ridge.scale.set(2.6 + (i % 3) * 0.8, 0.2, 0.62);
      ridge.position.set(-9 + (i % 4) * 5.6 + Math.sin(i * 2.1) * 1.4, -0.06, 21 + Math.floor(i / 4) * 4.6);
      ridge.rotation.y = -0.78;                  // 脊线顺西北→东南
      this.scene.add(ridge);
    }
    // 霜草丛：枯草全朝东南倒伏，草尖结霜
    var grassMat = this._mat(0x8a7a52, { roughness: 1 });
    for (i = 0; i < 26; i++) {
      var ga = (i * 137.5 % 360) * Math.PI / 180;
      var gd = 19.5 + (i * 29 % 17);
      var tuft = new THREE.Group();
      for (var bl = 0; bl < 4; bl++) {
        var bladeG = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.62, 5), grassMat);
        bladeG.position.set((bl % 2 - 0.5) * 0.12, 0.26, (Math.floor(bl / 2) - 0.5) * 0.12);
        bladeG.rotation.z = -0.62;               // 向东南（+x）倒伏
        bladeG.rotation.x = 0.4;
        tuft.add(bladeG);
      }
      var frostTip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 7, 5), snowMat);
      frostTip.scale.y = 0.5;
      frostTip.position.set(0.24, 0.42, 0.12);
      tuft.add(frostTip);
      tuft.position.set(Math.cos(ga) * gd, 0, Math.abs(Math.sin(ga)) * gd * 0.9 + 6);
      this.scene.add(tuft);
    }
  },

  _buildFence: function () {
    var postMat = this._texMat('woodV', 0x8a6a48, 0.6, 1.4, 0.95);   // 立柱竖纹
    var R = 17.5, i, a;
    for (i = 0; i < 64; i++) {
      a = i / 64 * Math.PI * 2;
      if (Math.abs(a - Math.PI / 2) < 0.075) continue;      // 南门
      var broken = (i % 17 === 5);            // 个别桩被啃断/冻裂，参差不齐
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, broken ? 0.72 : 1.35, 5), postMat);
      post.position.set(Math.cos(a) * R, broken ? 0.34 : 0.62, Math.sin(a) * R);
      post.rotation.z = Math.sin(i * 7.3) * (broken ? 0.3 : 0.05);
      post.rotation.x = Math.cos(i * 5.1) * 0.04;
      this.scene.add(post);
      if (i % 6 === 0) {                      // 桩顶积雪小帽
        var pSnow = new THREE.Mesh(new THREE.SphereGeometry(0.09, 7, 5), this._texMat('snow', 0xeef3f7, 1, 1, 0.88));
        pSnow.scale.y = 0.55;
        pSnow.position.set(Math.cos(a) * R, (broken ? 0.72 : 1.32), Math.sin(a) * R);
        this.scene.add(pSnow);
      }
    }
    // 横杆两圈：弧线留出南门缺口（旧版整圈圆环横穿门洞，人进不来）
    for (var ring = 0; ring < 2; ring++) {
      var railHolder = new THREE.Group();
      railHolder.rotation.y = -Math.PI / 2 + 0.085;   // 把弧线缺口转到正南（+z）
      var rail = new THREE.Mesh(
        new THREE.TorusGeometry(R, 0.035, 5, 72, Math.PI * 2 - 0.17),
        this._texMat('wood', 0x7c5c3a, 24, 0.4, 0.95)   // 横杆横纹沿杆长
      );
      rail.rotation.x = Math.PI / 2;
      rail.position.y = 0.55 + ring * 0.5;
      railHolder.add(rail);
      this.scene.add(railHolder);
    }
    // 南门牌楼（两柱一梁，挂灯笼）
    var gateMat = this._texMat('woodV', 0x7c5c3a, 1.4, 1.4, 0.94);   // 门柱竖纹
    [-1.5, 1.5].forEach(function (gx) {
      var pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 3.1, 7), gateMat);
      pillar.position.set(gx, 1.55, R);
      this.scene.add(pillar);
    }, this);
    var lintel = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.22, 0.3), this._texMat('wood', 0x7c5c3a, 2.6, 0.5, 0.94));
    lintel.position.set(0, 3.05, R);
    this.scene.add(lintel);
    var lintelSnow = new THREE.Mesh(new THREE.BoxGeometry(4.16, 0.13, 0.42), this._texMat('snow', 0xf2f6f9, 3, 1, 0.86));
    lintelSnow.position.set(0, 3.22, R);
    this.scene.add(lintelSnow);
    // 斜撑 + 柱脚石 + 铁箍（旧铁冷反光）+ 皮绳捆扎（皮革哑光）
    [-1.5, 1.5].forEach(function (gx) {
      var brace = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.7, 6), gateMat);
      brace.position.set(gx * 1.32, 0.75, R);
      brace.rotation.z = gx > 0 ? 0.72 : -0.72;
      this.scene.add(brace);
      var foot = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), this._texMat('stone', 0x8b939e, 1, 1, 0.95));
      foot.position.set(gx, 0.16, R);
      this.scene.add(foot);
      var hoopG = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.028, 6, 14), this._ironMat());
      hoopG.rotation.x = Math.PI / 2;
      hoopG.position.set(gx, 2.62, R);
      this.scene.add(hoopG);
      var lash = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.04, 6, 14), this._leatherMat(0x8a6a4c));
      lash.rotation.x = Math.PI / 2;
      lash.position.set(gx, 0.62, R);
      this.scene.add(lash);
    }, this);
    // 门楣木牌（刻痕三道，71号站的标记）
    var sign = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.06), this._texMat('wood', 0x9a7a52, 1.2, 0.6, 0.94));
    sign.position.set(0, 2.68, R - 0.24);
    this.scene.add(sign);
    for (var sg2 = 0; sg2 < 3; sg2++) {
      var notch = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 0.02), this._basicMat(0x2c1e12));
      notch.position.set(-0.26 + sg2 * 0.26, 2.68, R - 0.285);
      this.scene.add(notch);
    }
    // 南门风标：杆顶风向箭 + 布带（西北风，布带飘向东南，动画在 update）
    var vanePole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.15, 6), this._ironDarkMat());
    vanePole.position.set(1.5, 3.72, R);
    this.scene.add(vanePole);
    this._vane = new THREE.Group();
    this._vane.position.set(1.5, 4.22, R);
    var vaneArrow = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 5), this._ironMat());
    vaneArrow.rotation.z = Math.PI / 2;
    this._vane.add(vaneArrow);
    var vaneTip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 6), this._copperMat());
    vaneTip.rotation.z = -Math.PI / 2;
    vaneTip.position.x = 0.56;
    this._vane.add(vaneTip);
    var vaneTail = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.03), this._texMat('cloth', 0x8a3a34, 1, 1, 1));
    vaneTail.position.x = -0.58;
    this._vane.add(vaneTail);
    this._vaneStreamer = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.13, 5, 1),
      new THREE.MeshStandardMaterial({ color: 0xc9b48c, side: THREE.DoubleSide, roughness: 1 }));
    this._vaneStreamer.material.userData.own = true;
    this._vaneStreamer.position.set(-1.05, -0.12, 0);
    this._vane.add(this._vaneStreamer);
    this._vane.rotation.y = -0.78;   // 箭指西北来风，布带顺向东南
    this.scene.add(this._vane);
    // 破边防设施：门外两侧拒马（削尖木桩交叉，一架已断）+ 土袋垒 + 破盾靠柱
    [-2.9, 2.9].forEach(function (hx, hi) {
      var horse = new THREE.Group();
      var beamH = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.3, 7), gateMat);
      beamH.rotation.z = Math.PI / 2;
      beamH.position.y = 0.62;
      horse.add(beamH);
      for (var sp2 = 0; sp2 < 5; sp2++) {
        if (hi === 1 && sp2 === 3) continue;          // 断掉的一根
        var stake = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.05, 1.5, 6), this._texMat('woodV', 0x9a7a52, 0.4, 1.2, 0.95));
        stake.position.set(-0.95 + sp2 * 0.48, 0.62, 0.18);
        stake.rotation.x = 0.85;                       // 尖朝门外（南）
        horse.add(stake);
        var legH = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.05, 6), gateMat);
        legH.position.set(-0.95 + sp2 * 0.48, 0.34, -0.16);
        legH.rotation.x = -0.6;
        horse.add(legH);
      }
      if (hi === 1) {                                  // 断桩倒在雪里
        var fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.05, 1.1, 6), this._texMat('woodV', 0x8a6a48, 0.4, 1, 0.95));
        fallen.position.set(0.75, 0.1, 0.85);
        fallen.rotation.set(Math.PI / 2.2, 0, 0.7);
        horse.add(fallen);
      }
      horse.position.set(hx, 0, R + 1.7);
      horse.rotation.y = hi ? -0.16 : 0.16;
      this.scene.add(horse);
    }, this);
    for (var bag = 0; bag < 7; bag++) {               // 土袋垒（门内东侧）
      var sackB = new THREE.Mesh(new THREE.SphereGeometry(0.34, 9, 7), this._texMat('cloth', bag % 2 ? 0x9a8a6e : 0x8a7a5e, 1.6, 1, 1));
      sackB.scale.set(1.25, 0.62, 0.9);
      sackB.position.set(2.35 + (bag % 3) * 0.55, 0.2 + Math.floor(bag / 3) * 0.34, R - 1.15);
      sackB.rotation.y = bag * 0.7;
      this.scene.add(sackB);
    }
    var shieldB = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.07, 14, 1, false, 0, Math.PI * 1.55),
      this._texMat('wood', 0x6e5236, 1.6, 1.6, 0.94));
    shieldB.position.set(-1.95, 0.52, R - 0.42);       // 破盾（缺一角）靠西门柱
    shieldB.rotation.set(1.25, 0.4, 0.9);
    this.scene.add(shieldB);
    var shieldBoss = new THREE.Mesh(new THREE.SphereGeometry(0.13, 9, 7), this._ironMat());
    shieldBoss.scale.y = 0.55;
    shieldBoss.position.set(-1.98, 0.56, R - 0.62);
    this.scene.add(shieldBoss);
    var lantern = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffb45e, emissive: 0xff8a3c, emissiveIntensity: 2.1, roughness: 0.5 }));
    lantern.position.set(0, 2.55, R);
    lantern.scale.y = 1.15;
    this.scene.add(lantern);
    var gateLight = new THREE.PointLight(0xffa050, 0.7, 12, 1.8);
    gateLight.position.set(0, 2.55, R);
    this.scene.add(gateLight);
    var gateGlow = this._glowSprite(0xffa050, 3.2, 0.45);
    gateGlow.position.set(0, 2.55, R);
    this.scene.add(gateGlow);
  },

  // 随机古代名字池（姓+名，组合不重样优先）
  _surnames: ['沈','陆','顾','苏','江','林','陈','萧','叶','秦','楚','谢','裴','姜','温','柳','韩','程','宋','唐'],
  _given: ['青禾','长安','小满','阿篱','归鸿','听雪','望舒','半夏','拾光','南乔','子衿','怀瑾','清晏','昭昭','云起','星野','晚晴','知遥','栖迟','未央','长宁','素问','临渊','抱朴'],
  _usedNames: {},
  randomName: function () {
    for (var i = 0; i < 40; i++) {
      var n = this._surnames[Math.floor(Math.random() * this._surnames.length)] +
              this._given[Math.floor(Math.random() * this._given.length)];
      if (!this._usedNames[n]) { this._usedNames[n] = 1; return n; }
    }
    return '无名氏';
  },

  // 头顶名牌：canvas 纹理 sprite，永远朝向镜头；名字+身份小字，金边暗底
  _nameplate: function (name, role) {
    var c = document.createElement('canvas'); c.width = 256; c.height = 96;
    var x = c.getContext('2d');
    x.fillStyle = 'rgba(6,9,15,0.66)';
    x.strokeStyle = 'rgba(255,205,130,0.75)'; x.lineWidth = 2;
    var r = 14, w = 236, h = 76, ox = 10, oy = 10;
    x.beginPath();
    x.moveTo(ox + r, oy); x.lineTo(ox + w - r, oy); x.quadraticCurveTo(ox + w, oy, ox + w, oy + r);
    x.lineTo(ox + w, oy + h - r); x.quadraticCurveTo(ox + w, oy + h, ox + w - r, oy + h);
    x.lineTo(ox + r, oy + h); x.quadraticCurveTo(ox, oy + h, ox, oy + h - r);
    x.lineTo(ox, oy + r); x.quadraticCurveTo(ox, oy, ox + r, oy); x.closePath();
    x.fill(); x.stroke();
    x.textAlign = 'center';
    x.fillStyle = '#ffe9bd';
    x.font = '700 34px "Songti SC","STSong",serif';
    x.shadowColor = 'rgba(255,170,70,0.8)'; x.shadowBlur = 8;
    x.fillText(name, 128, 48);
    x.shadowBlur = 0;
    x.fillStyle = 'rgba(200,214,230,0.92)';
    x.font = '20px "PingFang SC","Microsoft YaHei",sans-serif';
    x.fillText(role, 128, 76);
    var tex = new THREE.CanvasTexture(c);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.95, 0.73, 1);
    return sp;
  },

  // 流民 v4.5：分层建模——袍身/交领/腰带/肩/双臂关节/手/靴/脸/发型变体，
  // 手臂存 userData.arms 供行走/劈柴/取暖动画；靠袍色+发型+配饰辨认身份
  // kind 三类剪影（3 米外靠轮廓辨认，不靠名牌）：
  //   artisan 瘦窄匠人（窄肩驼背+皮围裙+头巾）、child 矮小孩童（大头短身+红围巾）、
  //   watcher 披肩守夜人（宽披肩+兜帽，轮廓最宽）；null 为普通流民
  // seatH 坐面高：袍底正落在坐面上（原木凳 0.48/矮凳 0.34/地面 0.04），
  // 双脚另行垂到地面，坐姿接触点不再悬空
  _villager: function (robeColor, scale, seated, variant, kind, seatH) {
    var g = new THREE.Group();
    var v = variant === undefined ? Math.floor(Math.random() * 8) : variant;
    var widthMul = kind === 'artisan' ? 0.78 : kind === 'child' ? 0.9 : kind === 'watcher' ? 1.14 : 1;
    var hunch = kind === 'artisan' ? 0.09 : 0;      // 匠人常年低头，胸肩前探
    var robeH = seated ? 0.85 : (kind === 'child' ? 0.92 : 1.22);
    var baseY = seated ? (seatH === undefined ? 0.48 : seatH) : 0;
    var cloth = this._texMat('cloth', robeColor, 2, 1.4, 1);
    var darkCloth = this._mat(new THREE.Color(robeColor).multiplyScalar(0.62).getHex());
    // 袍身（上窄下宽）+ 下摆褶皱锥
    var robe = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * widthMul, 0.4 * widthMul, robeH, 11), cloth);
    robe.position.y = robeH / 2 + baseY;
    g.add(robe);
    for (var fold = 0; fold < 5; fold++) {
      var fa = fold / 5 * Math.PI * 2;
      var pleat = new THREE.Mesh(new THREE.ConeGeometry(0.09, robeH * 0.72, 4), darkCloth);
      pleat.position.set(Math.cos(fa) * 0.31 * widthMul, robeH * 0.36 + baseY, Math.sin(fa) * 0.31 * widthMul);
      pleat.rotation.x = Math.PI;
      pleat.rotation.z = Math.cos(fa) * 0.16;
      g.add(pleat);
    }
    // 胸肩 + 交领
    var chest = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 9), cloth);
    chest.scale.set(1.12 * widthMul, 0.82, 0.92);
    chest.position.set(0, robeH + baseY - 0.04, hunch);
    g.add(chest);
    [-1, 1].forEach(function (sd) {
      var collar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.03), this._mat(0xe8dcc2));
      collar.position.set(sd * 0.09, robeH + baseY - 0.1, 0.235 + hunch);
      collar.rotation.z = sd * 0.55;
      g.add(collar);
    }, this);
    // 腰带 + 铜扣 + 绳结
    var belt = new THREE.Mesh(new THREE.CylinderGeometry(0.285 * widthMul, 0.315 * widthMul, 0.13, 11), this._leatherMat(0x7a5c40));
    belt.position.y = robeH * 0.6 + baseY;
    g.add(belt);
    var buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xc9973f, roughness: 0.35, metalness: 0.85 }));
    buckle.position.set(0, robeH * 0.6 + baseY, 0.31 * widthMul);
    g.add(buckle);
    // 腰包（旧皮，挂右侧腰）+ 袍身补丁——流民的家当与穷相
    var pouch = new THREE.Mesh(new THREE.SphereGeometry(0.13, 9, 7), this._leatherMat(0x8a6a4c));
    pouch.scale.set(1, 1.15, 0.62);
    pouch.position.set(0.3 * widthMul, robeH * 0.52 + baseY, 0.12);
    g.add(pouch);
    var pouchFlap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.05), this._leatherMat(0x6e5238));
    pouchFlap.position.set(0.3 * widthMul, robeH * 0.6 + baseY, 0.17);
    pouchFlap.rotation.x = -0.3;
    g.add(pouchFlap);
    [[-0.18, 0.34, 0.3, 0x8a6a52], [0.22, 0.2, 0.26, 0x5c6e7a]].forEach(function (pt) {
      var patch = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.2, 0.02), this._texMat('cloth', pt[3], 1, 1, 1));
      patch.position.set(pt[0] * widthMul, robeH * pt[1] + baseY, pt[2] * widthMul);
      patch.rotation.y = pt[0] * 1.4;
      patch.rotation.z = pt[0];
      g.add(patch);
    }, this);
    if (kind === 'artisan') {
      // 皮围裙（胸口到膝，工具痕）+ 围裙口袋里露出的凿子柄
      var apron = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.78, 0.035), this._leatherMat(0xa8845e));
      apron.position.set(0, robeH * 0.52 + baseY, 0.27 + hunch * 0.5);
      apron.rotation.x = 0.1;
      g.add(apron);
      var apronPocket = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.03), this._leatherMat(0x8a6a48));
      apronPocket.position.set(0, robeH * 0.34 + baseY, 0.32);
      g.add(apronPocket);
      var chisel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.22, 6), this._texMat('woodV', 0xb08a62, 0.3, 0.6, 0.9));
      chisel.position.set(0.09, robeH * 0.47 + baseY, 0.34);
      chisel.rotation.z = 0.24;
      g.add(chisel);
    }
    if (kind === 'watcher') {
      // 宽披肩（毛边织物，罩住双肩垂到腰）+ 兜帽——守夜人最宽的轮廓
      var shawl = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.56, 0.62, 12, 1, true),
        this._texMat('cloth', 0x3d4c5e, 3, 1.4, 1));
      shawl.position.set(0, robeH + baseY - 0.2, 0.01);
      g.add(shawl);
      for (var fr = 0; fr < 8; fr++) {           // 披肩下摆毛边
        var fa2 = fr / 8 * Math.PI * 2;
        var fringe = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 5), this._mat(0x2e3c4c));
        fringe.position.set(Math.cos(fa2) * 0.55, robeH + baseY - 0.56, Math.sin(fa2) * 0.55);
        fringe.rotation.x = Math.PI;
        g.add(fringe);
      }
      var hood = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.62),
        this._texMat('cloth', 0x35465a, 2, 1, 1));
      hood.position.set(0, robeH + baseY + 0.36, -0.03);
      hood.rotation.x = -0.24;
      g.add(hood);
    }
    // 双臂：肩关节组（上臂+前臂+手），动画摆动
    g.userData.arms = [];
    [-1, 1].forEach(function (sd) {
      var shoulder = new THREE.Group();
      shoulder.position.set(sd * 0.3 * widthMul, robeH + baseY - 0.02, 0.02 + hunch);
      var pad = new THREE.Mesh(new THREE.SphereGeometry(0.14, 9, 7), cloth);
      shoulder.add(pad);
      var upper = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.42, 7), cloth);
      upper.position.y = -0.2;
      shoulder.add(upper);
      var elbow = new THREE.Group();
      elbow.position.y = -0.42;
      var fore = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.38, 7), darkCloth);
      fore.position.y = -0.17;
      elbow.add(fore);
      // 旧皮护腕（匠人/守夜人双腕，普通流民单腕）——皮革哑光，与袖口布边分开
      if (kind === 'artisan' || kind === 'watcher' || sd > 0) {
        var bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.09, 0.2, 8), this._leatherMat(0x7d5c3e));
        bracer.position.y = -0.24;
        elbow.add(bracer);
        var bracerStrap = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.016, 5, 12), this._leatherMat(0x5c4230));
        bracerStrap.rotation.x = Math.PI / 2;
        bracerStrap.position.y = -0.17;
        elbow.add(bracerStrap);
      }
      var cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.1, 7), this._mat(0xe8dcc2));
      cuff.position.y = -0.32;
      elbow.add(cuff);
      var hand = new THREE.Mesh(new THREE.SphereGeometry(kind === 'child' ? 0.085 : 0.075, 8, 7),
        kind === 'child'
          ? this._texMat('cloth', 0xa83a44, 1, 1, 1)   // 小孩红毛线手套
          : this._mat([0xe0b48c, 0xc98f5f, 0xeec39b, 0xd9a878][v % 4], { roughness: 0.62 }));
      hand.scale.set(0.85, 1.25, 0.95);                // 手掌拉长，不是圆球
      hand.position.y = -0.43;
      elbow.add(hand);
      var thumb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), hand.material);
      thumb.position.set(-sd * 0.055, -0.4, 0.045);
      elbow.add(thumb);
      elbow.userData.hand = hand;
      elbow.rotation.x = seated ? -0.95 : -0.32;
      shoulder.add(elbow);
      shoulder.rotation.z = sd * (seated ? 0.42 : 0.2);
      shoulder.rotation.x = seated ? -0.35 : -0.08;
      shoulder.userData.elbow = elbow;
      shoulder.userData.side = sd;
      g.add(shoulder);
      g.userData.arms.push(shoulder);
    }, this);
    // 靴子（站立）/ 盘腿（坐）
    if (!seated) {
      [-1, 1].forEach(function (sd) {
        var boot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.3), this._mat(0x241a10));
        boot.position.set(sd * 0.15, 0.055, 0.07);
        g.add(boot);
        var wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.2, 7), this._mat(0x5c4a34));
        wrap.position.set(sd * 0.15, 0.2, 0);
        g.add(wrap);
      }, this);
    } else {
      // 坐姿双腿：大腿水平探出（臀贴坐面）、小腿垂下、靴底踩地——三点接触
      [-1, 1].forEach(function (sd) {
        var thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.44, 7), darkCloth);
        thigh.position.set(sd * 0.17 * widthMul, baseY + 0.03, 0.26);
        thigh.rotation.x = Math.PI / 2.15;
        g.add(thigh);
        var shinLen = Math.max(0.18, baseY - 0.02);
        var shin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, shinLen, 7), darkCloth);
        shin.position.set(sd * 0.19 * widthMul, baseY - shinLen / 2 + 0.04, 0.47);
        g.add(shin);
        var bootS = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.29), this._mat(0x241a10));
        bootS.position.set(sd * 0.19 * widthMul, 0.05, 0.54);
        g.add(bootS);
      }, this);
    }
    // 头：脸/耳/鼻/眼 + 发型变体
    var headY = robeH + baseY + (kind === 'child' ? 0.27 : 0.3);
    var headR = kind === 'child' ? 0.265 : kind === 'artisan' ? 0.2 : 0.215;
    var headZ = hunch * 1.3;
    var skinMat = this._mat([0xe0b48c, 0xc98f5f, 0xeec39b, 0xd9a878][v % 4], { roughness: 0.62 });
    var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.2, 8), skinMat);
    neck.position.set(0, headY - 0.24, headZ * 0.7);
    neck.rotation.x = hunch * 1.2;
    g.add(neck);
    var head = new THREE.Mesh(new THREE.SphereGeometry(headR, 16, 13), skinMat);
    head.scale.set(0.92, 1.06, 0.98);
    head.position.set(0, headY, headZ);
    g.add(head);
    if (kind === 'child') {                    // 红围巾（小孩的识别色）
      var scarfC = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.075, 8, 16), this._texMat('cloth', 0xa83a44, 2, 1, 1));
      scarfC.rotation.x = Math.PI / 2;
      scarfC.position.set(0, headY - 0.24, 0.02);
      g.add(scarfC);
      var scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.34, 0.035), this._texMat('cloth', 0x96323e, 1, 1.4, 1));
      scarfTail.position.set(0.13, headY - 0.46, 0.2);
      scarfTail.rotation.z = 0.14;
      g.add(scarfTail);
    }
    [-1, 1].forEach(function (sd) {
      var ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 6), skinMat);
      ear.position.set(sd * headR * 0.93, headY, headZ);
      g.add(ear);
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 5),
        new THREE.MeshBasicMaterial({ color: 0x1c130c }));
      eye.position.set(sd * headR * 0.35, headY + 0.03, headZ + headR * 0.93);
      g.add(eye);
      var brow = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.02), this._mat(0x241a12));
      brow.position.set(sd * headR * 0.36, headY + headR * 0.49, headZ + headR * 0.95);
      brow.rotation.z = -sd * 0.18;
      g.add(brow);
    }, this);
    var nose = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.11, 6), skinMat);
    nose.position.set(0, headY - 0.03, headZ + headR * 1.02);
    nose.rotation.x = Math.PI / 2.2;
    g.add(nose);
    var hairCols = [0x5a4632, 0x8a8a86, 0x1c1611, 0x2a2018, 0x1c1611, 0x3a2c1e, 0x16110d, 0x6e5a44];
    var hairMat = this._mat(hairCols[v % 8], { roughness: 0.85 });
    if (kind === 'artisan') { // 匠人头巾（汗巾束发，结在侧后）
      var hscarf = new THREE.Mesh(new THREE.SphereGeometry(0.225, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
        this._texMat('cloth', 0x5c6e7a, 1.8, 1, 1));
      hscarf.position.set(0, headY + 0.045, headZ - 0.01);
      g.add(hscarf);
      var hBand = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.22, 0.09, 14, 1, true),
        this._texMat('cloth', 0x4a5c6a, 2.4, 0.5, 1));
      hBand.position.set(0, headY + 0.09, headZ);
      g.add(hBand);
      var hKnot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), this._mat(0x4a5c6a));
      hKnot.position.set(-0.19, headY + 0.05, headZ - 0.08);
      g.add(hKnot);
      var hTail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.03), this._mat(0x5c6e7a));
      hTail.position.set(-0.21, headY - 0.14, headZ - 0.1);
      hTail.rotation.z = 0.2;
      g.add(hTail);
    } else if (v === 0) { // 头巾（织补婆婆）
      var scarf = new THREE.Mesh(new THREE.SphereGeometry(0.245, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        this._texMat('cloth', 0xa83a44, 1.6, 1, 1));
      scarf.position.set(0, headY + 0.035, headZ);
      g.add(scarf);
      var knot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 7), this._mat(0xa83a44));
      knot.position.set(-0.21, headY + 0.06, headZ + 0.05);
      g.add(knot);
    } else if (v === 5) { // 斗笠
      var cap = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
      cap.position.set(0, headY + 0.03, headZ);
      g.add(cap);
      var brim = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.16, 14, 1, true),
        this._texMat('roof', 0xcbb083, 2.2, 1, 1));
      brim.position.set(0, headY + 0.17, headZ);
      g.add(brim);
    } else {
      var cap2 = new THREE.Mesh(new THREE.SphereGeometry(0.232, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
      cap2.position.set(0, headY + 0.035, headZ - 0.018);
      g.add(cap2);
      if (kind === 'watcher') { // 兜帽下只露发际，不再顶发髻/斗笠
      } else if (v === 2 || kind === 'child') { // 小孩呆毛
        var tuft = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.22, 6), hairMat);
        tuft.position.set(0.05, headY + headR + 0.08, headZ);
        tuft.rotation.z = -0.5;
        g.add(tuft);
      } else {
        var bun = new THREE.Mesh(new THREE.SphereGeometry(0.105, 9, 8), hairMat);
        bun.position.set(0, headY + 0.27, headZ - 0.07);
        g.add(bun);
        var pin = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 5),
          new THREE.MeshStandardMaterial({ color: 0xc9973f, roughness: 0.3, metalness: 0.9 }));
        pin.position.copy(bun.position);
        pin.rotation.z = Math.PI / 2.15;
        g.add(pin);
      }
      if (v === 6 || v === 3) { // 长辫
        for (var seg = 0; seg < 4; seg++) {
          var braid = new THREE.Mesh(new THREE.SphereGeometry(0.07 - seg * 0.008, 7, 6), hairMat);
          braid.position.set(-0.19 - Math.sin(seg * 1.2) * 0.03, headY - 0.12 - seg * 0.15, -0.1);
          g.add(braid);
        }
        var tie = new THREE.Mesh(new THREE.SphereGeometry(0.045, 7, 6), this._mat(0xa83a44));
        tie.position.set(-0.2, headY - 0.72, -0.1);
        g.add(tie);
      }
    }
    if (v === 1) { // 白须（老账房）
      var beard = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.52, 9), this._mat(0xd8d8d2, { roughness: 0.9 }));
      beard.position.set(0, headY - 0.34, headZ + 0.13);
      beard.rotation.x = Math.PI;
      g.add(beard);
    }
    if (v === 3) { // 额头绷带（伤员）
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.228, 0.228, 0.11, 14, 1, true), this._mat(0xece4d2));
      band.position.set(0, headY + 0.1, headZ);
      band.rotation.z = 0.1;
      g.add(band);
    }
    g.scale.setScalar(scale || 1);
    g.userData.phase = Math.random() * 6.28;
    g.userData.seated = !!seated;
    g.userData.variant = v;
    g.userData.kind = kind || null;
    g.userData.baseY = 0;
    return g;
  },

  _attachPlate: function (v, role, scale, seated, fixedName) {
    var name = fixedName || this.randomName();
    v.userData.name = name; v.userData.role = role;
    var plate = this._nameplate(name, role);
    plate.position.y = (seated ? 1.62 : 2.05) / (scale || 1);
    v.add(plate);
    v.userData.plate = plate;
  },

  // 按天数同步营地人口：第1天只有张西号，流民守住第一夜后逐日到来
  _syncPopulation: function (state) {
    var day = (state && state.day) || 1;
    if (this._zhang) {
      var mode = (state && state.zhang && state.zhang.mode) ||
        (day <= 2 ? 'rest' : (state && state.phase === 'night' ? 'guard' : 'follow'));
      this._zhang.userData.zmode = mode;
      if (this._zhangLog) this._zhangLog.visible = mode === 'rest';
    }
    for (var i = 0; i < this._villagers.length; i++) {
      var v = this._villagers[i];
      // v9 入夜后流民躲进居民房，屋外不再有人影
      v.visible = day >= (v.userData.minDay || 1) && !(state && state.phase === 'night');
    }
  },

  // 张西号专属模型（副手）：高髻+太阳穴散发+短须，宽肩厚灰黑交领战袍
  // （衣层/下摆），刀柄从右肩后露出+皮带绕肩背+旧铜边缘，绷带前臂+补丁。
  // 关节全保留：养伤坐姿（臀贴原木/双脚支点/手放膝侧/背刀绕开木座）与
  // 跟随/守夜站姿由 _poseZhang 切换，update 只做呼吸与步态微动。
  _zhangXihao: function () {
    var g = new THREE.Group();
    var robe = this._texMat('cloth', 0x4a4e55, 2.2, 1.6, 1);          // 厚灰黑战袍
    var robeDk = this._texMat('cloth', 0x353a41, 2, 1.4, 1);
    var inner = this._mat(0xd8cdb2, { roughness: 1 });                 // 内衬米白
    var leather = this._leatherMat(0x7d5c3e);
    var copper = this._copperMat();
    var skin = this._mat(0xd9a878, { roughness: 0.6 });
    var hairM = this._mat(0x1e1812, { roughness: 0.88 });

    // ---- 髋部与下摆（衣层：外袍下摆+前襟片+内衬边）----
    var hips = new THREE.Group();
    hips.position.y = 0.94;
    g.add(hips);
    var skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.47, 0.6, 13), robe);
    skirt.scale.z = 0.88;
    skirt.position.y = -0.24;
    hips.add(skirt);
    var skirtHem = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.49, 0.09, 13, 1, true), robeDk);
    skirtHem.scale.z = 0.88;
    skirtHem.position.y = -0.5;
    hips.add(skirtHem);
    [-1, 1].forEach(function (sd) {                 // 前襟两片，行走时分开
      var flap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.56, 0.035), robeDk);
      flap.position.set(sd * 0.14, -0.26, 0.34);
      flap.rotation.x = 0.13;
      flap.rotation.z = sd * 0.07;
      hips.add(flap);
      var flapEdge = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.56, 0.04), inner);
      flapEdge.position.set(sd * 0.035, -0.26, 0.355);
      flapEdge.rotation.x = 0.13;
      hips.add(flapEdge);
    });
    var patchH = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.025), this._texMat('cloth', 0x6e5a44, 1, 1, 1));
    patchH.position.set(-0.3, -0.34, 0.26);         // 下摆补丁（缝线边）
    patchH.rotation.y = -0.7;
    hips.add(patchH);

    // ---- 躯干：宽肩厚胸+交领衣层+腰带+绕肩背皮带 ----
    var torso = new THREE.Group();
    torso.position.y = 0.02;
    hips.add(torso);
    var waist = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.34, 13), robe);
    waist.scale.z = 0.86;
    waist.position.y = 0.14;
    torso.add(waist);
    var chest = new THREE.Mesh(new THREE.SphereGeometry(0.32, 15, 11), robe);
    chest.scale.set(1.38, 0.98, 0.94);              // 宽肩厚胸，与流民窄袍拉开
    chest.position.y = 0.4;
    torso.add(chest);
    [-1, 1].forEach(function (sd) {                 // 交领：外领压内衬，层层叠
      var lapel = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.52, 0.045), robeDk);
      lapel.position.set(sd * 0.13, 0.42, 0.285);
      lapel.rotation.z = sd * 0.52;
      torso.add(lapel);
      var collarIn = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.44, 0.04), inner);
      collarIn.position.set(sd * 0.075, 0.44, 0.3);
      collarIn.rotation.z = sd * 0.52;
      torso.add(collarIn);
    });
    var belt = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.35, 0.15, 13), leather);
    belt.scale.z = 0.87;
    belt.position.y = 0.1;
    torso.add(belt);
    var buckle = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.1, 0.045), copper);
    buckle.position.set(0, 0.1, 0.31);
    torso.add(buckle);
    var sashTail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.42, 0.03), this._mat(0x7e2f2a, { roughness: 1 }));
    sashTail.position.set(0.24, -0.14, 0.27);       // 腰间暗红绦带垂尾
    sashTail.rotation.z = 0.12;
    torso.add(sashTail);
    // 绕肩背皮带：胸前斜带+右肩过肩段，与背后刀鞘连成一条受力线
    var strap = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.92, 0.04), leather);
    strap.position.set(-0.02, 0.38, 0.315);
    strap.rotation.z = 0.62;
    torso.add(strap);
    var strapBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.05), copper);
    strapBuckle.position.set(0.14, 0.24, 0.33);
    strapBuckle.rotation.z = 0.62;
    torso.add(strapBuckle);
    var shoulderStrap = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.52), leather);
    shoulderStrap.position.set(-0.3, 0.66, 0);      // 过右肩（解剖右 = 本地 -x）
    torso.add(shoulderStrap);
    // 伤处绷带斜缠（左胸，养伤来历）+ 补丁
    var wound = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.62, 0.035), this._mat(0xece2cc, { roughness: 1 }));
    wound.position.set(0.17, 0.44, 0.3);
    wound.rotation.z = -0.55;
    torso.add(wound);
    var patchT = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.025), this._texMat('cloth', 0x5c5148, 1, 1, 1));
    patchT.position.set(-0.34, 0.28, 0.22);
    patchT.rotation.y = -0.65;
    torso.add(patchT);

    // ---- 背刀：刀柄从右肩后露出，刀鞘斜贴背，旧铜护手/鞘口/鞘尾 ----
    var bladeG = new THREE.Group();
    bladeG.position.set(0.02, 0.34, -0.36);
    bladeG.rotation.z = 0.58;                       // 柄朝右肩上，鞘尾落左胯后
    torso.add(bladeG);
    var scabbard = new THREE.Mesh(new THREE.BoxGeometry(0.085, 1.06, 0.15), this._leatherMat(0x4c3826));
    scabbard.position.y = -0.14;
    bladeG.add(scabbard);
    var scabBand1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.17), copper);
    scabBand1.position.y = 0.34;
    bladeG.add(scabBand1);
    var scabTip = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.14, 0.165), copper);
    scabTip.position.y = -0.66;
    bladeG.add(scabTip);
    var guard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 12), copper);
    guard.position.y = 0.44;
    bladeG.add(guard);
    var grip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.34, 8), this._leatherMat(0x3a2c1e));
    grip.position.y = 0.62;
    bladeG.add(grip);
    for (var gw = 0; gw < 3; gw++) {                // 柄绳缠圈
      var wrap = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.012, 5, 12), copper);
      wrap.rotation.x = Math.PI / 2;
      wrap.position.y = 0.52 + gw * 0.1;
      bladeG.add(wrap);
    }
    var pommel = new THREE.Mesh(new THREE.SphereGeometry(0.06, 9, 7), copper);
    pommel.position.y = 0.82;
    bladeG.add(pommel);

    // ---- 双臂：宽袖上臂+绷带前臂+自然手 ----
    g.userData.arms = [];
    [-1, 1].forEach(function (sd) {
      var shoulder = new THREE.Group();
      shoulder.position.set(sd * 0.42, 0.52, 0.02);
      torso.add(shoulder);
      var pad = new THREE.Mesh(new THREE.SphereGeometry(0.19, 11, 8), robeDk);
      pad.scale.set(1.05, 0.78, 1.05);
      shoulder.add(pad);
      for (var lp = 0; lp < 3; lp++) {              // 肩甲叠片（旧铁，边缘铜钉）
        var lam = new THREE.Mesh(new THREE.BoxGeometry(0.3 - lp * 0.03, 0.07, 0.3), this._ironDarkMat());
        lam.position.set(sd * 0.03, -0.04 - lp * 0.085, 0);
        lam.rotation.z = sd * (0.18 + lp * 0.14);
        shoulder.add(lam);
      }
      var rivet = new THREE.Mesh(new THREE.SphereGeometry(0.028, 7, 6), copper);
      rivet.position.set(sd * 0.16, 0.02, 0.13);
      shoulder.add(rivet);
      var upper = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.145, 0.44, 9), robe);
      upper.position.y = -0.22;
      shoulder.add(upper);
      var sleeveCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.13, 9), robeDk);
      sleeveCuff.position.y = -0.42;
      shoulder.add(sleeveCuff);
      var elbow = new THREE.Group();
      elbow.position.y = -0.46;
      shoulder.add(elbow);
      // 前臂绷带缠绕（米白布带+三道缠圈+一块补丁），手腕处收口
      var fore = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.095, 0.4, 9), this._mat(0xe2d6ba, { roughness: 1 }));
      fore.position.y = -0.19;
      elbow.add(fore);
      for (var bw = 0; bw < 3; bw++) {
        var band = new THREE.Mesh(new THREE.TorusGeometry(0.092 - bw * 0.006, 0.02, 6, 13),
          this._mat(bw % 2 ? 0xd2c4a4 : 0xece2cc, { roughness: 1 }));
        band.rotation.x = Math.PI / 2;
        band.rotation.y = 0.3;
        band.position.y = -0.08 - bw * 0.12;
        elbow.add(band);
      }
      var forePatch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.025), this._texMat('cloth', 0x8a6a52, 1, 1, 1));
      forePatch.position.set(sd * 0.05, -0.22, 0.075);
      forePatch.rotation.y = sd * 0.5;
      elbow.add(forePatch);
      var hand = new THREE.Mesh(new THREE.SphereGeometry(0.082, 9, 8), skin);
      hand.scale.set(0.88, 1.3, 0.98);              // 手掌比例自然，非圆球
      hand.position.y = -0.47;
      elbow.add(hand);
      var thumb = new THREE.Mesh(new THREE.SphereGeometry(0.034, 7, 6), skin);
      thumb.position.set(-sd * 0.06, -0.43, 0.05);
      elbow.add(thumb);
      shoulder.userData.elbow = elbow;
      shoulder.userData.side = sd;
      g.userData.arms.push(shoulder);
    }, this);

    // ---- 头颈：颈粗短于头宽、高髻、太阳穴散发、短须 ----
    var headG = new THREE.Group();
    headG.position.y = 0.68;
    torso.add(headG);
    var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.115, 0.22, 9), skin);
    neck.position.y = 0.02;
    headG.add(neck);
    var collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.045, 7, 14), robeDk);
    collarRing.rotation.x = Math.PI / 2;
    collarRing.position.y = -0.06;
    headG.add(collarRing);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.215, 16, 13), skin);
    head.scale.set(0.94, 1.08, 0.98);
    head.position.y = 0.27;
    headG.add(head);
    var jaw = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.22), skin);
    jaw.position.set(0, 0.1, 0.05);
    headG.add(jaw);
    [-1, 1].forEach(function (sd) {
      var ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 6), skin);
      ear.position.set(sd * 0.2, 0.27, 0);
      headG.add(ear);
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.027, 6, 5), this._basicMat(0x1c130c));
      eye.position.set(sd * 0.078, 0.31, 0.2);
      headG.add(eye);
      var brow = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.028, 0.025), hairM);
      brow.position.set(sd * 0.082, 0.385, 0.205);
      brow.rotation.z = -sd * 0.22;                 // 浓眉压眼，武人相
      headG.add(brow);
      // 太阳穴散发：三缕碎发贴鬓垂下，与高髻的整肃成对比
      for (var st = 0; st < 3; st++) {
        var strand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.24 - st * 0.045, 5), hairM);
        strand.position.set(sd * (0.185 - st * 0.028), 0.34 - st * 0.02, 0.1 - st * 0.055);
        strand.rotation.z = sd * (0.14 + st * 0.1);
        strand.rotation.x = 0.12;
        headG.add(strand);
      }
      var cheekBeard = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 7), hairM);
      cheekBeard.scale.set(0.55, 1.15, 0.8);
      cheekBeard.position.set(sd * 0.155, 0.08, 0.1);
      headG.add(cheekBeard);
    }, this);
    var nose = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.12, 6), skin);
    nose.position.set(0, 0.24, 0.225);
    nose.rotation.x = Math.PI / 2.2;
    headG.add(nose);
    // 短须：下颌一圈硬须+唇上髭，不拖长（与老账房白长须区分）
    var beard = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.3, 10), hairM);
    beard.scale.z = 0.78;
    beard.position.set(0, -0.02, 0.11);
    beard.rotation.x = Math.PI;
    headG.add(beard);
    [-1, 1].forEach(function (sd) {
      var mustache = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.035), hairM);
      mustache.position.set(sd * 0.062, 0.155, 0.2);
      mustache.rotation.z = -sd * 0.42;
      headG.add(mustache);
    });
    // 高髻：发冠束起+铜簪横贯+脑后散发片
    var hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.232, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54), hairM);
    hairCap.position.set(0, 0.31, -0.02);
    headG.add(hairCap);
    var topknot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.17, 9), hairM);
    topknot.position.set(0, 0.56, -0.05);
    headG.add(topknot);
    var knotTop = new THREE.Mesh(new THREE.SphereGeometry(0.088, 9, 8), hairM);
    knotTop.position.set(0, 0.66, -0.05);
    headG.add(knotTop);
    var hairBand = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.026, 6, 14), this._mat(0x7e2f2a, { roughness: 1 }));
    hairBand.rotation.x = Math.PI / 2;
    hairBand.position.set(0, 0.5, -0.05);
    headG.add(hairBand);
    var pin = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.42, 6), copper);
    pin.position.set(0, 0.6, -0.05);
    pin.rotation.z = Math.PI / 2.1;
    headG.add(pin);
    var backHair = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 0.06), hairM);
    backHair.position.set(0, 0.14, -0.2);
    backHair.rotation.x = 0.1;
    headG.add(backHair);

    // ---- 双腿：大腿/小腿关节+绑腿+靴，坐站两姿共用 ----
    g.userData.legs = [];
    [-1, 1].forEach(function (sd) {
      var thigh = new THREE.Group();
      thigh.position.set(sd * 0.18, 0.94, 0);
      g.add(thigh);
      var thighMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.105, 0.46, 9), robeDk);
      thighMesh.position.y = -0.23;
      thigh.add(thighMesh);
      var knee = new THREE.Group();
      knee.position.y = -0.46;
      thigh.add(knee);
      var shinMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.44, 8), this._mat(0x3d3830, { roughness: 1 }));
      shinMesh.position.y = -0.22;
      knee.add(shinMesh);
      for (var lw = 0; lw < 2; lw++) {              // 绑腿带
        var legWrap = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 5, 12), leather);
        legWrap.rotation.x = Math.PI / 2;
        legWrap.position.y = -0.14 - lw * 0.16;
        knee.add(legWrap);
      }
      var boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.34), this._leatherMat(0x4c3826));
      boot.position.set(0, -0.44, 0.07);
      knee.add(boot);
      var bootToe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.12), this._leatherMat(0x5c4630));
      bootToe.position.set(0, -0.46, 0.27);
      bootToe.rotation.x = -0.18;
      knee.add(bootToe);
      thigh.userData.knee = knee;
      thigh.userData.side = sd;
      g.userData.legs.push(thigh);
    }, this);

    g.userData.hips = hips;
    g.userData.torso = torso;
    g.userData.headG = headG;
    g.userData.bladeG = bladeG;
    g.userData.skirt = skirt;
    g.userData.skirtHem = skirtHem;
    g.userData.phase = 1.7;
    g.userData.seated = false;
    g.userData.kind = 'zhang';
    g.userData.baseY = 0;
    return g;
  },

  // 张西号姿态切换：rest 养伤坐姿 / follow·guard 站姿（步态在 update 叠加）
  _poseZhang: function (mode) {
    var z = this._zhang;
    if (!z || z.userData.poseMode === mode) return;
    z.userData.poseMode = mode;
    var u = z.userData, rest = mode === 'rest';
    u.hips.position.set(0, rest ? 0.62 : 0.94, rest ? -0.05 : 0);
    u.torso.rotation.x = rest ? 0.17 : 0.04;        // 坐时微前倾护伤
    u.headG.rotation.x = rest ? 0.14 : 0;           // 低头养神
    u.skirt.scale.y = rest ? 0.55 : 1;              // 下摆坐时堆叠垂落
    u.skirt.position.y = rest ? -0.15 : -0.24;
    u.skirtHem.position.y = rest ? -0.3 : -0.5;
    // 背刀绕开木座：坐时刀身再外偏+后移，鞘尾从原木后侧错过不穿座
    u.bladeG.position.set(rest ? 0.12 : 0.02, 0.34, rest ? -0.42 : -0.36);
    u.bladeG.rotation.z = rest ? 0.66 : 0.58;
    u.legs.forEach(function (leg) {
      leg.position.y = rest ? 0.62 : 0.94;
      leg.position.z = rest ? 0.03 : 0;
      leg.rotation.x = rest ? -1.31 : 0;            // 大腿探出微下斜，臀贴原木
      leg.userData.knee.rotation.x = rest ? 1.29 : 0.06; // 小腿垂下，靴底正踩地
    });
    u.arms.forEach(function (arm) {
      var sd = arm.userData.side;
      if (rest) {                                   // 手垂放膝侧（实测手高≈膝高）
        arm.rotation.set(-0.45, 0, sd * 0.05);
        arm.userData.elbow.rotation.x = -0.75;
      } else {
        arm.rotation.set(-0.06, 0, sd * 0.16);
        arm.userData.elbow.rotation.x = -0.3;
      }
    });
    if (u.plate) u.plate.position.y = rest ? 1.98 : 2.34;
  },

  // 守夜人长矛：矛杆竖直、矛尖旧铁、红缨一簇；右手握杆位置与
  // update 里固定的握矛臂姿对齐（手掌正落在杆身上）
  _giveSpear: function (v) {
    var spear = new THREE.Group();
    var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 2.35, 6),
      this._texMat('woodV', 0x6e5236, 0.4, 2, 0.94));
    shaft.position.y = 1.22;
    spear.add(shaft);
    var tip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.36, 7), this._ironMat());
    tip.position.y = 2.56;
    spear.add(tip);
    var socket = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.16, 7), this._ironDarkMat());
    socket.position.y = 2.36;
    spear.add(socket);
    var tassel = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.3, 7), this._mat(0x8a2f2a, { roughness: 1 }));
    tassel.position.y = 2.18;
    tassel.rotation.x = Math.PI;
    spear.add(tassel);
    var butt = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.16, 6), this._ironDarkMat());
    butt.position.y = 0.02;
    butt.rotation.x = Math.PI;
    spear.add(butt);
    spear.position.set(0.46, 0, 0.36);
    spear.rotation.z = -0.04;
    v.add(spear);
    v.userData.spear = spear;
  },

  _buildVillagers: function () {
    this._villagers = [];
    // 副手张西号（专属模型，见 _zhangXihao）：养伤坐火边原木，
    // 臀部正压原木中心线、双脚在火侧支地、背刀从原木后侧错开
    var zhang = this._zhangXihao();
    zhang.position.set(3.24, 0, 3.48);
    zhang.rotation.y = Math.atan2(-3.24, -3.48);
    zhang.userData.minDay = 1;
    zhang.userData.act = 'zhang';
    zhang.userData.zmode = 'rest';
    this._attachPlate(zhang, '副手', 1, false, '张西号');
    this.scene.add(zhang);
    this._villagers.push(zhang);
    this._zhang = zhang;
    this._poseZhang('rest');
    // 养伤原木座：轴向与张西号朝向垂直（切线），树皮竖纹沿木长、
    // 两端年轮面、座面磨光带+背风雪堆
    var logGroup = new THREE.Group();
    var logGeo = new THREE.CylinderGeometry(0.24, 0.26, 1.6, 11);
    logGeo.rotateZ(Math.PI / 2);
    var logSeat = new THREE.Mesh(logGeo, this._texMat('wood', 0x8a6a48, 2.2, 0.8, 0.95));
    logSeat.position.y = 0.25;
    logGroup.add(logSeat);
    [-0.81, 0.81].forEach(function (lx) {
      var endCap = new THREE.Mesh(new THREE.CircleGeometry(0.235, 14), this._texMat('wood', 0xc9a878, 1, 1, 0.92));
      endCap.position.set(lx, 0.25, 0);
      endCap.rotation.y = lx > 0 ? Math.PI / 2 : -Math.PI / 2;
      logGroup.add(endCap);
      [0.16, 0.09].forEach(function (rr) {
        var ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.012, 5, 18), this._mat(0x7a5c3a));
        ring.position.set(lx * 1.005, 0.25, 0);
        ring.rotation.y = Math.PI / 2;
        logGroup.add(ring);
      }, this);
    }, this);
    var logSnow = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.07, 0.3), this._texMat('snow', 0xeef3f7, 1.4, 1, 0.88));
    logSnow.position.set(0.52, 0.47, 0.02);
    logGroup.add(logSnow);
    logGroup.position.set(3.3, 0, 3.55);
    logGroup.rotation.y = Math.atan2(3.55, 3.3) + Math.PI / 2;
    this.scene.add(logGroup);
    this._zhangLog = logGroup;
    // 围火而坐：老妇（旧橙袍）、老者、孩子——弱者是情绪锚点
    var seated = [
      { c: 0xc96a2b, a: 0.5, s: 0.96, role: '流民 · 织补婆婆', minDay: 2, kind: null, seatH: 0.48 },
      { c: 0x4a5a6e, a: 2.05, s: 1.0, role: '流民 · 老账房', minDay: 2, kind: null, seatH: 0.48 },
      { c: 0x7a6a4a, a: 3.6, s: 0.72, role: '流民 · 小孩', minDay: 3, kind: 'child', seatH: 0.36 },
      { c: 0x5c4a3a, a: 5.15, s: 0.9, role: '流民 · 伤员', minDay: 3, kind: null, seatH: 0.48 }
    ];
    var i, v;
    for (i = 0; i < seated.length; i++) {
      v = this._villager(seated[i].c, seated[i].s, true, i, seated[i].kind, seated[i].seatH);
      v.position.set(Math.cos(seated[i].a) * 3.6, 0, Math.sin(seated[i].a) * 3.6);
      v.lookAt(0, 0, 0);
      // 膝上道具：织补线团+针 / 账册 / 木马 / 拐杖靠腿
      if (i === 0) {
        var yarn = new THREE.Mesh(new THREE.SphereGeometry(0.11, 9, 8), this._texMat('cloth', 0xa83a44, 2, 2, 1));
        yarn.position.set(0, 0.78, 0.42); v.add(yarn);
        [-1, 1].forEach(function (sd) {
          var needle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 4), this._ironMat());
          needle.position.set(sd * 0.14, 0.86, 0.46);
          needle.rotation.z = sd * 0.7; needle.rotation.x = -0.5;
          v.add(needle);
        }, this);
      } else if (i === 1) {
        var ledger = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.32), this._texMat('cloth', 0x3d4c5e, 1.4, 1, 1));
        ledger.position.set(0, 0.72, 0.4); ledger.rotation.x = -0.42; v.add(ledger);
        var ledgerPage = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.28), this._mat(0xe8dcc2));
        ledgerPage.position.set(0, 0.76, 0.41); ledgerPage.rotation.x = -0.42; v.add(ledgerPage);
      } else if (i === 2) {
        var horseToy = new THREE.Group();
        var hBody = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.12), this._texMat('wood', 0xb08a62, 1, 0.6, 0.92));
        horseToy.add(hBody);
        var hHead = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.11), this._texMat('wood', 0xa87f56, 1, 0.6, 0.92));
        hHead.position.set(0.18, 0.13, 0); hHead.rotation.z = -0.4; horseToy.add(hHead);
        horseToy.position.set(0, 0.66, 0.44); horseToy.rotation.y = 0.5;
        v.add(horseToy);
      } else if (i === 3) {
        var crutch = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.35, 6), this._texMat('woodV', 0x8a6a48, 0.4, 1.2, 0.95));
        crutch.position.set(0.52, 0.62, 0.3);
        crutch.rotation.z = 0.34;
        v.add(crutch);
        var crutchTop = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.08), this._texMat('wood', 0x7c5c3a, 1, 0.4, 0.95));
        crutchTop.position.set(0.3, 1.26, 0.3);
        v.add(crutchTop);
      }
      v.userData.minDay = seated[i].minDay;
      this._attachPlate(v, seated[i].role, seated[i].s, true);
      this.scene.add(v);
      this._villagers.push(v);
    }
    // 站立：守夜人（持矛巡逻）、匠人（木屋旁）
    var guard = this._villager(0x2c3e5c, 1.05, false, 5, 'watcher');
    this._giveSpear(guard);
    guard.userData.patrol = true;
    guard.userData.minDay = 3;
    this._attachPlate(guard, '守夜人', 1.05, false);
    this.scene.add(guard);
    this._villagers.push(guard);
    var smith = this._villager(0x6e4a2f, 1.0, false, 7, 'artisan');
    smith.userData.act = 'smith';
    smith.userData.minDay = 4;
    // 锤子握在右手（挂肘关节组，手到哪锤到哪，不再悬空摆设）
    var hammer = new THREE.Group();
    var hammerHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.46, 6), this._texMat('woodV', 0x9a7a52, 0.3, 0.8, 0.92));
    hammerHandle.position.y = -0.1;
    hammer.add(hammerHandle);
    var hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.11), this._ironMat());
    hammerHead.position.y = 0.16;
    hammer.add(hammerHead);
    hammer.position.set(0, -0.43, 0.03);
    hammer.rotation.x = 1.15;
    smith.userData.arms[1].userData.elbow.add(hammer);
    var workPiece = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.14), this._ironDarkMat());
    workPiece.position.set(-0.1, 0.78, 0.42);
    smith.add(workPiece);
    smith.position.set(-6.2, 0, -4.6);
    smith.lookAt(0, 0, 0);
    this._attachPlate(smith, '匠人', 1.0, false);
    this.scene.add(smith);
    this._villagers.push(smith);
    // 更多流民：搬柴 / 劈柴 / 汲水 / 巡营 / 守门 / 织补（动作各异）
    var extras = [
      { c: 0x6e5a3a, role: '流民 · 搬柴', act: 'carry', r: 6.4, sp: 0.16, minDay: 2, kind: null },
      { c: 0x4a4e3a, role: '流民 · 劈柴', act: 'chop', x: -7.6, z: 0.35, minDay: 3, kind: 'artisan' },
      { c: 0x5a4a6e, role: '流民 · 汲水', act: 'stand', x: 6.1, z: 3.4, minDay: 4, kind: null },
      { c: 0x3a4a5c, role: '巡营人', act: 'walk', r: 13.5, sp: -0.07, minDay: 4, kind: 'watcher' },
      { c: 0x2c3e5c, role: '守门人', act: 'stand', x: 1.9, z: 16.2, minDay: 5, kind: 'watcher' },
      { c: 0x7a5a4a, role: '流民 · 织补', act: 'seated2', x: 5.6, z: -3.4, minDay: 5, kind: null }
    ];
    for (var ei = 0; ei < extras.length; ei++) {
      var ex = extras[ei];
      var ev = this._villager(ex.c, 0.94 + (ei % 3) * 0.05, ex.act === 'seated2', (ei + 4) % 8,
        ex.kind, ex.act === 'seated2' ? 0.34 : undefined);
      ev.userData.act = ex.act; ev.userData.r = ex.r; ev.userData.sp = ex.sp; ev.userData.minDay = ex.minDay;
      if (ex.x !== undefined) { ev.position.set(ex.x, 0, ex.z); ev.lookAt(0, 0, 0); }
      if (ex.act === 'seated2') {   // 矮木墩坐面，袍底正落在墩面上
        var stool = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.36, 10), this._texMat('wood', 0x8a6a48, 1.6, 0.7, 0.95));
        stool.position.set(ex.x, 0.18, ex.z);
        this.scene.add(stool);
        var basket = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.22, 0.34, 9, 1, true), this._texMat('cloth', 0x9a7a52, 2.4, 1, 1));
        basket.position.set(ex.x + 0.75, 0.17, ex.z + 0.4);
        this.scene.add(basket);
      }
      if (ex.act === 'carry') {
        // 搂柴：三根柴横抱胸前，双手托在柴下（手臂姿态在 update 固定）
        var bundle = new THREE.Group();
        for (var bl2 = 0; bl2 < 3; bl2++) {
          var clog2 = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 1.0, 7),
            this._texMat('wood', bl2 % 2 ? 0x7c5c3a : 0x8a6a48, 1.6, 0.6, 0.95));
          clog2.rotation.z = Math.PI / 2;
          clog2.position.set(0, (bl2 === 2 ? 0.15 : 0), (bl2 % 2 - 0.5) * 0.19);
          bundle.add(clog2);
          [-0.51, 0.51].forEach(function (exx) {
            var logEnd = new THREE.Mesh(new THREE.CircleGeometry(0.082, 10), this._mat(0xc9a878));
            logEnd.position.set(exx, clog2.position.y, clog2.position.z);
            logEnd.rotation.y = exx > 0 ? Math.PI / 2 : -Math.PI / 2;
            bundle.add(logEnd);
          }, this);
        }
        var bundleRope = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.022, 5, 14), this._leatherMat(0x6e5238));
        bundleRope.rotation.y = Math.PI / 2;
        bundle.add(bundleRope);
        bundle.position.set(0, 0.95, 0.52);
        bundle.rotation.x = 0.08;
        ev.add(bundle);
      }
      if (ex.act === 'chop') {
        // 挥斧：斧柄穿过右手掌心（挂肘关节），斧刃旧铁
        var axe = new THREE.Group();
        var axeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.92, 6), this._texMat('woodV', 0x9a7a52, 0.3, 1, 0.92));
        axeHandle.position.y = 0.12;
        axe.add(axeHandle);
        var axeHead = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.34), this._ironMat());
        axeHead.position.set(0, 0.52, 0.1);
        axe.add(axeHead);
        var axeEdge = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 4), this._ironMat());
        axeEdge.scale.set(0.22, 1, 1);
        axeEdge.position.set(0, 0.52, 0.34);
        axeEdge.rotation.x = Math.PI / 2;
        axe.add(axeEdge);
        axe.position.set(0, -0.43, 0.02);
        axe.rotation.x = 2.55;      // 斧头朝前上方，挥砍弧线对准木墩
        ev.userData.arms[1].userData.elbow.add(axe);
      }
      if (ex.role === '流民 · 汲水') {
        // 水桶提在左手，桶身随手臂垂落
        var pail = new THREE.Group();
        var pailBody = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.3, 10, 1, true), this._texMat('wood', 0x8a6a48, 2, 0.8, 0.94));
        pailBody.position.y = -0.32;
        pail.add(pailBody);
        var pailWater = new THREE.Mesh(new THREE.CircleGeometry(0.17, 10),
          this._mat(0x2c4c66, { roughness: 0.12, metalness: 0.4 }));
        pailWater.rotation.x = -Math.PI / 2;
        pailWater.position.y = -0.2;
        pail.add(pailWater);
        var pailHandle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.016, 5, 14, Math.PI), this._ironDarkMat());
        pailHandle.position.y = -0.17;
        pail.add(pailHandle);
        pail.position.set(0, -0.45, 0.02);
        ev.userData.arms[0].userData.elbow.add(pail);
      }
      if (ex.kind === 'watcher') this._giveSpear(ev);
      this._attachPlate(ev, ex.role, 1, ex.act === 'seated2');
      this.scene.add(ev);
      this._villagers.push(ev);
    }
  },

  _buildDome: function () {
    // 庇护罩穹顶：半透明蓝白（小罩），建筑够多升红色大罩
    // 菲涅尔护罩：边缘亮、正面透，带缓慢流光带——能量罩质感
    this._dome = new THREE.Mesh(
      new THREE.SphereGeometry(24, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, side: THREE.DoubleSide, depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(0xff3b30) },
          uTime: { value: 0 }, uStrength: { value: 1 }
        },
        vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal);' +
          ' vec4 wp=modelMatrix*vec4(position,1.0); vW=wp.xyz;' +
          ' gl_Position=projectionMatrix*viewMatrix*wp; }',
        fragmentShader: 'uniform vec3 uColor; uniform float uTime; uniform float uStrength;' +
          ' varying vec3 vN; varying vec3 vW;' +
          'void main(){ vec3 V=normalize(cameraPosition-vW);' +
          ' float fr=pow(1.0-abs(dot(V,normalize(vN))),2.4);' +
          ' float band=0.5+0.5*sin(vW.y*1.4-uTime*1.6);' +
          ' float a=(0.035+fr*0.5+band*fr*0.16)*uStrength;' +
          ' gl_FragColor=vec4(uColor*(0.75+fr*1.15),a); }'
      })
    );
    this.scene.add(this._dome);
    this._domeWire = new THREE.Mesh(
      new THREE.SphereGeometry(24.05, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x3fa7ff, transparent: true, opacity: 0.035, wireframe: true,
        depthWrite: false, blending: THREE.AdditiveBlending
      })
    );
    this.scene.add(this._domeWire);
    // 穹顶符文环（地面光圈刻度，流转）
    this._runeRing = new THREE.Group();
    for (var ri = 0; ri < 40; ri++) {
      var ra = ri / 40 * Math.PI * 2;
      var tick = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.5, 0.28),
        new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      tick.position.set(Math.cos(ra) * 23.6, 0.28, Math.sin(ra) * 23.6);
      tick.rotation.y = -ra;
      this._runeRing.add(tick);
    }
    this.scene.add(this._runeRing);
  },

  _syncDome: function (state) {
    if (!this._dome) return;
    var tier = DL.Base.shieldTier(state);
    if (tier === 2) {
      if (this._dome.material.uniforms) this._dome.material.uniforms.uColor.value.setHex(0xff5a44);
      else this._dome.material.color.setHex(0xff6a55);
      this._domeWire.material.color.setHex(0xff483a);
      this._dome.scale.setScalar(1.14);
      if (this._runeRing) this._runeRing.children.forEach(function (tk) { tk.material.color.setHex(0xff6a55); });
      this._domeWire.scale.setScalar(1.14);
    } else {
      if (this._dome.material.uniforms) this._dome.material.uniforms.uColor.value.setHex(0xff3b30);
      else this._dome.material.color.setHex(0x9fd4ff);
      this._domeWire.material.color.setHex(0x3fa7ff);
      this._dome.scale.setScalar(1);
      this._domeWire.scale.setScalar(1);
      if (this._runeRing) this._runeRing.children.forEach(function (tk) { tk.material.color.setHex(0xff3b30); });
    }
  },

  _buildSnow: function () {
    var n = 340, pos = new Float32Array(n * 3);   // v7.1 稳帧：700→340，罩内雪仍密
    for (var i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 90;
      pos[i * 3 + 1] = Math.random() * 26;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this._snow = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xdfe8ee, size: 0.09, transparent: true, opacity: 0.75, depthWrite: false
    }));
    this.scene.add(this._snow);
    // 地面雾：大面积柔边精灵贴地漂移（罩外更浓，营地内薄雾）
    this._mist = [];
    for (var mi2 = 0; mi2 < 16; mi2++) {
      var ma2 = mi2 / 16 * Math.PI * 2 + 0.2;
      var md = mi2 < 5 ? 9 + mi2 * 2.2 : 27 + (mi2 * 13 % 26);
      var mist = this._glowSprite(mi2 < 5 ? 0x9db4cc : 0x5a6c84, 15 + (mi2 % 4) * 5, 0.07);
      mist.material.blending = THREE.NormalBlending;
      mist.position.set(Math.cos(ma2) * md, 0.9 + (mi2 % 3) * 0.5, Math.sin(ma2) * md);
      mist.scale.y = mist.scale.x * 0.32;
      mist.userData.phase = mi2 * 1.7;
      mist.userData.baseO = mi2 < 5 ? 0.05 : 0.11;
      this.scene.add(mist);
      this._mist.push(mist);
    }
  },

  // 3D 尸犬模型（与 2D 同设计语言）：躯干/胸腔/骨面具/獠牙/立耳/背刺/
  // 甲壳红裂纹/锁链项圈/分节骨尾/四足关节，userData 存关节供步态动画
  _hellhound: function (scale, king) {
    var g = new THREE.Group();
    var fur = this._mat(king ? 0x2a2133 : 0x2e343e, { roughness: 0.92, flatShading: true });
    var furDk = this._mat(0x171b22, { roughness: 0.95, flatShading: true });
    var bone = this._mat(0xcabfa4, { roughness: 0.82, flatShading: true });   // 矿化灰骨
    var boneDk = this._mat(0x9a8c70, { roughness: 0.88, flatShading: true });
    var glowRed = this._basicMat(0xff4636);
    // 躯干：低肩窄胸——肩线压低、胸腔收窄，头颈前探如伏击的猎手；
    // 臀部略高，背线自臀向肩斜降（不再是等高的大圆筒）
    var body = new THREE.Mesh(new THREE.SphereGeometry(1.05, 14, 11), fur);
    body.scale.set(1.65, 0.86, 0.74);
    body.position.set(-0.1, 1.4, 0);
    body.rotation.z = 0.07;
    g.add(body);
    var chest = new THREE.Mesh(new THREE.SphereGeometry(0.74, 12, 10), fur);
    chest.scale.set(1.0, 0.92, 0.78);               // 窄胸
    chest.position.set(1.02, 1.3, 0);                // 低肩
    g.add(chest);
    var neckMass = new THREE.Mesh(new THREE.SphereGeometry(0.58, 11, 9), furDk);
    neckMass.scale.set(1.25, 0.9, 0.82);
    neckMass.position.set(1.52, 1.44, 0);
    neckMass.rotation.z = -0.32;
    g.add(neckMass);
    if (king) {
      // 獠：肩颈一侧异常膨大（左侧重瘤），轮廓左右不对称
      var shoulderLump = new THREE.Mesh(new THREE.SphereGeometry(0.52, 11, 9), fur);
      shoulderLump.scale.set(1.15, 1.0, 0.9);
      shoulderLump.position.set(1.28, 1.62, 0.42);
      g.add(shoulderLump);
      var lumpPlate = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8),
        this._mat(0x241c2c, { roughness: 0.55, metalness: 0.25, flatShading: true }));
      lumpPlate.scale.set(0.7, 0.8, 0.9);
      lumpPlate.position.set(1.34, 1.86, 0.46);
      lumpPlate.rotation.z = -0.3;
      g.add(lumpPlate);
    }
    var hips = new THREE.Mesh(new THREE.SphereGeometry(0.78, 12, 10), furDk);
    hips.scale.set(1.05, 0.95, 0.84);
    hips.position.set(-1.15, 1.48, 0);
    g.add(hips);
    // 背甲搭接：甲片自肩向臀逐片压叠（前片压后片），每片后缘有损伤
    // 凸边（翘起的甲唇）；红色只出现在少数甲缝深处，细而暗，不再满背红条
    for (var plate = 0; plate < 5; plate++) {
      var px = 0.92 - plate * 0.52;
      var shell = new THREE.Mesh(new THREE.SphereGeometry(0.66 - plate * 0.04, 11, 8),
        this._mat(plate % 2 ? 0x1c212b : 0x2c333f, { roughness: 0.52, metalness: 0.3, flatShading: true }));
      shell.scale.set(0.58, 0.74, 0.92);
      shell.position.set(px, 1.74 - plate * 0.015, 0);
      shell.rotation.z = 0.1 + (plate === 2 ? 0.16 : 0);   // 第三片被撕歪
      g.add(shell);
      var lip = new THREE.Mesh(new THREE.TorusGeometry(0.52 - plate * 0.03, 0.045, 6, 14, Math.PI),
        this._mat(0x39424f, { roughness: 0.45, metalness: 0.35, flatShading: true }));
      lip.position.set(px - 0.3, 1.78, 0);
      lip.rotation.y = Math.PI / 2;
      lip.rotation.z = plate === 2 ? 0.5 : 0.12;           // 凸边翘起，伤处更甚
      lip.scale.set(1, 1, 1.15);
      g.add(lip);
      if (plate === 1 || plate === 3) {                    // 仅两道甲缝透红
        var seam = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 0.62),
          this._basicMat(0xa8231c));
        seam.position.set(px - 0.33, 1.82, 0);
        seam.rotation.z = 0.3;
        g.add(seam);
      }
      if (plate === 2) {                                   // 甲片缺口露骨
        var notchB = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 7), boneDk);
        notchB.scale.set(0.7, 0.8, 1);
        notchB.position.set(px - 0.18, 1.66, 0.44);
        g.add(notchB);
      }
    }
    // 肩胛侧甲（左右各一，搭在窄胸两侧）
    [-1, 1].forEach(function (sd) {
      var sidePlate = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8),
        this._mat(0x232a34, { roughness: 0.52, metalness: 0.3, flatShading: true }));
      sidePlate.scale.set(0.85, 0.95, 0.42);
      sidePlate.position.set(0.98, 1.42, sd * 0.52);
      sidePlate.rotation.x = sd * 0.35;
      g.add(sidePlate);
    }, this);
    // 背脊骨刺双列
    var spikes = king ? 7 : 5;
    for (var sk = 0; sk < spikes; sk++) {
      [-1, 1].forEach(function (sd) {
        var spike = new THREE.Mesh(new THREE.ConeGeometry(0.13, king ? 0.85 : 0.6, 6), sk % 2 ? boneDk : bone);
        spike.position.set(0.95 - sk * 0.42, 2.16 + sk * 0.02, sd * 0.27);
        spike.rotation.z = 0.5;
        spike.rotation.x = sd * 0.42;
        g.add(spike);
      });
    }
    // 肋骨外露（胸侧骨弧）
    [-1, 1].forEach(function (sd) {
      for (var rib = 0; rib < 3; rib++) {
        var ribM = new THREE.Mesh(new THREE.TorusGeometry(0.62 - rib * 0.05, 0.045, 6, 12, Math.PI * 1.15), bone);
        ribM.position.set(0.72 - rib * 0.34, 1.36, sd * 0.6);
        ribM.rotation.y = Math.PI / 2;
        ribM.rotation.z = Math.PI * 0.92;
        g.add(ribM);
      }
    });
    // 锁链项圈
    var collar = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.09, 8, 18),
      king ? this._copperMat() : this._ironMat());
    collar.position.set(1.6, 1.5, 0);
    collar.rotation.y = Math.PI / 2;
    g.add(collar);
    for (var lk = 0; lk < 8; lk++) {
      var la = lk / 8 * Math.PI * 2;
      var link = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 6, 10), collar.material);
      link.position.set(1.6, 1.5 + Math.cos(la) * 0.62, Math.sin(la) * 0.62);
      link.rotation.x = la;
      g.add(link);
    }
    // 头组（可摆动）：骨面具/长吻/下颌/獠牙/立耳/红眼
    var head = new THREE.Group();
    head.position.set(2.08, 1.62, 0);
    var skull = new THREE.Mesh(new THREE.SphereGeometry(0.56, 13, 10), fur);
    skull.scale.set(1.12, 0.92, 0.88);
    head.add(skull);
    var mask = new THREE.Mesh(new THREE.SphereGeometry(0.57, 13, 10), bone);
    mask.scale.set(0.96, 0.88, 0.9);
    mask.position.set(0.14, 0.1, 0);
    head.add(mask);
    var snout = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, 0.95, 8), furDk);
    snout.rotation.z = Math.PI / 2.12;
    snout.position.set(0.78, -0.14, 0);
    head.add(snout);
    var nose = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 7),
      this._mat(0x0d0a10, { roughness: 0.35 }));
    nose.position.set(1.24, -0.08, 0);
    head.add(nose);
    var jaw = new THREE.Group();
    jaw.position.set(0.28, -0.34, 0);
    var jawMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 0.92, 8),
      this._mat(0x33262a, { roughness: 0.85, flatShading: true }));
    jawMesh.rotation.z = Math.PI / 2.05;
    jawMesh.position.set(0.48, -0.08, 0);
    jaw.add(jawMesh);
    head.add(jaw);
    // 獠牙上下交错
    [[0.98, -0.24, 1], [0.98, 0.24, 1], [0.68, -0.3, 0.66], [0.68, 0.3, 0.66]].forEach(function (f) {
      var fang = new THREE.Mesh(new THREE.ConeGeometry(0.075, (king ? 0.52 : 0.4) * f[2], 6), bone);
      fang.position.set(f[0], -0.42, f[1]);
      fang.rotation.x = Math.PI;
      head.add(fang);
    });
    [[0.9, -0.2], [0.9, 0.2]].forEach(function (f) {
      var fang = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.36, 6), bone);
      fang.position.set(f[0], 0.02, f[1]);
      jaw.add(fang);
    });
    [-1, 1].forEach(function (sd) {
      var ear = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.78, 6), furDk);
      ear.position.set(-0.28, 0.62, sd * 0.34);
      ear.rotation.z = 0.55;
      ear.rotation.x = sd * 0.4;
      head.add(ear);
      var inner = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.52, 6),
        this._mat(0x4a3a3c, { roughness: 0.85 }));   // 耳内暗肉色，红色只留眼睛
      inner.position.set(-0.22, 0.58, sd * 0.38);
      inner.rotation.z = 0.55;
      inner.rotation.x = sd * 0.4;
      head.add(inner);
      var socket = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 7),
        new THREE.MeshBasicMaterial({ color: 0x120a0c }));
      socket.position.set(0.48, 0.18, sd * 0.3);
      head.add(socket);
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 7), glowRed);
      eye.position.set(0.56, 0.18, sd * 0.3);
      head.add(eye);
      var eyeGlow = this._glowSprite(0xff4636, 0.55, 0.5);
      eyeGlow.position.copy(eye.position);
      head.add(eyeGlow);
      if (king) {
        if (sd > 0) {
          // 左冠角完整：长角后掠
          var horn = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.05, 7), bone);
          horn.position.set(-0.42, 0.78, sd * 0.46);
          horn.rotation.z = 0.85;
          horn.rotation.x = sd * 0.55;
          head.add(horn);
          var hornRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 6, 12), boneDk);
          hornRing.position.set(-0.3, 0.58, sd * 0.42);
          hornRing.rotation.x = sd * 0.55;
          hornRing.rotation.y = 0.6;
          head.add(hornRing);
        } else {
          // 右冠角断裂：只剩参差断茬，断面露矿化骨芯
          var stub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.34, 7), boneDk);
          stub.position.set(-0.34, 0.56, sd * 0.44);
          stub.rotation.z = 0.7;
          stub.rotation.x = sd * 0.5;
          head.add(stub);
          var stubCore = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.2, 6), bone);
          stubCore.position.set(-0.46, 0.66, sd * 0.5);
          stubCore.rotation.z = 1.15;
          stubCore.rotation.x = sd * 0.5;
          head.add(stubCore);
          var stubShard = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.26, 5), bone);
          stubShard.position.set(-0.4, 0.6, sd * 0.36);
          stubShard.rotation.z = 0.4;
          head.add(stubShard);
        }
      }
    }, this);
    // 鬃毛尖刺
    for (var mn = 0; mn < 7; mn++) {
      var ma = (mn - 3) * 0.42;
      var mane = new THREE.Mesh(new THREE.ConeGeometry(0.13, king ? 0.9 : 0.65, 6), furDk);
      mane.position.set(-0.52, Math.cos(ma) * 0.42, Math.sin(ma) * 0.55);
      mane.rotation.z = 1.25;
      mane.rotation.x = ma * 0.7;
      head.add(mane);
    }
    g.add(head);
    // 四足关节（大腿/小腿/爪）+ 前腿骨甲
    g.userData.legs = [];
    [[1.02, -0.44], [1.02, 0.44], [-1.18, -0.46], [-1.18, 0.46]].forEach(function (lp, idx) {
      var hip = new THREE.Group();
      hip.position.set(lp[0], 1.22, lp[1]);
      var thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.14, 0.6, 8), idx % 2 ? fur : furDk);
      thigh.position.y = -0.28;
      hip.add(thigh);
      var hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.2, 9, 8), furDk);
      hip.add(hipJoint);
      var knee = new THREE.Group();
      knee.position.y = -0.58;
      var kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 7), boneDk);  // 关节骨节外露
      knee.add(kneeJoint);
      var shin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.56, 7), furDk);
      shin.position.y = -0.26;   // 爪尖正触地（旧版整爪埋进地下）
      knee.add(shin);
      if (idx < 2) {
        // 前腿骨甲搭接两片，甲唇外翻
        var bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.3, 8, 1, true), boneDk);
        bracer.position.y = -0.22;
        knee.add(bracer);
        var bracerLip = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.032, 6, 12), bone);
        bracerLip.rotation.x = Math.PI / 2;
        bracerLip.position.y = -0.36;
        knee.add(bracerLip);
      } else {
        var hock = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 6), boneDk);
        hock.position.set(-0.14, -0.3, 0);
        hock.rotation.z = 0.9;
        knee.add(hock);
      }
      for (var toe = -1; toe <= 1; toe++) {
        var claw = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34, 6), bone);
        claw.position.set(0.2, -0.56, toe * 0.13);
        claw.rotation.z = -Math.PI / 2.25;
        knee.add(claw);
      }
      hip.add(knee);
      hip.userData.knee = knee;
      hip.userData.front = idx < 2;
      g.add(hip);
      g.userData.legs.push(hip);
    });
    // 分节骨尾
    g.userData.tail = [];
    var tailParent = g, tailX = -1.85, tailY = 1.66;
    for (var ts = 0; ts < 4; ts++) {
      var seg = new THREE.Group();
      seg.position.set(ts === 0 ? tailX : -0.48, ts === 0 ? tailY : 0.14, 0);
      var segMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.13 - ts * 0.022, 0.15 - ts * 0.022, 0.56, 7),
        ts % 2 ? boneDk : furDk);
      segMesh.rotation.z = Math.PI / 2.25;
      segMesh.position.x = -0.24;
      seg.add(segMesh);
      tailParent.add(seg);
      g.userData.tail.push(seg);
      tailParent = seg;
    }
    var tailSpike = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.62, 6), bone);
    tailSpike.position.set(-0.62, 0.22, 0);
    tailSpike.rotation.z = 1.9;
    tailParent.add(tailSpike);
    if (king) {
      var crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0),
        this._mat(0x7e1f1c, { emissive: 0x5c100d, emissiveIntensity: 0.8, roughness: 0.2, flatShading: true }));
      crystal.scale.y = 1.6;
      crystal.position.set(1.72, 1.14, 0);
      g.add(crystal);
    }
    g.scale.setScalar(scale || 1);
    g.userData.head = head;
    g.userData.jaw = jaw;
    return g;
  },

  /* ============ v21 3D 诡物（黑暗地牢风，与 v20 2D 同语言）============
     粗黑描边：反壳法（黑 BackSide 放大壳）/ 尸灰血朱骨白 / 红眼辉光。
     全部面朝 +x，护罩外（半径≥29.2，大罩 27.4 之外）绕罩徘徊。 */
  _ddMats: function () {
    if (this._dd) return this._dd;
    var M = function (c, r, m) {
      return new THREE.MeshStandardMaterial({ color: c, roughness: r === undefined ? 0.92 : r,
        metalness: m || 0.02, flatShading: true });
    };
    this._dd = {
      ink: new THREE.MeshBasicMaterial({ color: 0x120e0c, side: THREE.BackSide }),
      corpse: M(0x39332a), corpseD: M(0x211c16), corpseL: M(0x5c5344),
      bone: M(0xb3a37f, 0.85), boneD: M(0x77694c, 0.88),
      blood: M(0x420d0d, 0.7), bloodL: M(0x6e1616, 0.62),
      flesh: M(0x281410, 0.78), fleshL: M(0x3a211a, 0.75),
      robe: M(0x16121e, 0.96), cape: M(0x100d0a, 0.97),
      armor: M(0x16130f, 0.5, 0.55), wood: M(0x33241a, 0.9),
      cabin: M(0x1e0f12, 0.85), pale: M(0x9fb0aa, 0.8),
      brass: M(0x5c4a1e, 0.42, 0.7), dark: M(0x120e0b, 0.95),
      eye: new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
      mouth: new THREE.MeshBasicMaterial({ color: 0x2a0d0d }),
      lantern: new THREE.MeshBasicMaterial({ color: 0xffb45e })
    };
    return this._dd;
  },
  // 粗黑描边壳：同几何放大一圈的黑色背面，黑暗地牢的墨线
  _inkShell: function (mesh, amt) {
    var shell = new THREE.Mesh(mesh.geometry, this._ddMats().ink);
    var s = 1 + (amt || 0.055);
    shell.scale.set(s, s, s);
    shell.userData.inkShell = true;
    mesh.add(shell);
    return mesh;
  },
  _part: function (parent, geo, mat, x, y, z, o) {
    o = o || {};
    var m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    if (o.s) m.scale.set(o.s[0], o.s[1], o.s[2]);
    if (o.r) m.rotation.set(o.r[0] || 0, o.r[1] || 0, o.r[2] || 0);
    if (o.ink !== 0) this._inkShell(m, o.ink);
    parent.add(m);
    return m;
  },
  _eye3d: function (parent, x, y, z, r) {
    var D = this._ddMats();
    var e = this._part(parent, new THREE.SphereGeometry(r, 10, 8), D.eye, x, y, z, { ink: 0 });
    var glow = this._glowSprite(0xff2a1e, r * 7, 0.5);
    glow.position.set(x, y, z);
    parent.add(glow);
    return e;
  },
  _spike: function (parent, x, y, z, len, rad, rx, ry, rz, mat) {
    return this._part(parent, new THREE.ConeGeometry(rad, len, 6), mat || this._ddMats().bone,
      x, y, z, { r: [rx || 0, ry || 0, rz || 0], ink: 0.09 });
  },
  _claws3d: function (parent, x, y, z, len, spread) {
    var D = this._ddMats();
    for (var i = -1; i <= 1; i++)
      this._spike(parent, x + len * 0.32, y - len * 0.18, z + i * spread, len, len * 0.13,
        i * 0.38, 0, -Math.PI / 2 + 0.55, D.bone);
  },
  // 锯齿下摆（破袍/披风/轿帘的墨线锯齿）
  _jaggedHem: function (parent, radius, y, n, len, mat) {
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2;
      this._spike(parent, Math.cos(a) * radius, y, Math.sin(a) * radius,
        len * (i % 2 ? 0.7 : 1.15), radius * 0.16, Math.PI, 0, 0, mat);
    }
  },

  /* ---- 猴头鬼：亡僧猴面 / 破袍 / 念珠破铃 / 长臂长爪 ---- */
  _monkey3d: function (scale) {
    var D = this._ddMats(), self = this;
    var g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    // 破烂僧袍：上窄下宽的墨紫锥体 + 锯齿下摆
    this._part(inner, new THREE.CylinderGeometry(0.52, 1.08, 2.0, 9), D.robe, -0.15, 1.0, 0, { r: [0, 0, 0.14] });
    this._jaggedHem(inner, 1.02, 0.12, 11, 0.5, D.robe);
    this._part(inner, new THREE.SphereGeometry(0.62, 11, 9), D.robe, 0.05, 1.95, 0, { s: [1.05, 0.9, 0.95] });
    // 长臂：肩→肘→爪，垂地探爪
    var arms = [];
    [-1, 1].forEach(function (side) {
      var sh = new THREE.Group(); sh.position.set(0.28, 2.05, side * 0.58); inner.add(sh);
      self._part(sh, new THREE.CylinderGeometry(0.19, 0.13, 1.45, 7), D.corpseD, 0.2, -0.66, side * 0.14, { r: [side * 0.2, 0, 0.3] });
      var el = new THREE.Group(); el.position.set(0.42, -1.34, side * 0.28); sh.add(el);
      self._part(el, new THREE.CylinderGeometry(0.13, 0.09, 1.2, 7), D.corpse, 0.34, -0.48, 0, { r: [0, 0, 0.62] });
      self._claws3d(el, 0.82, -0.95, 0, 0.78, 0.2);
      arms.push({ sh: sh, el: el, side: side });
    });
    // 念珠 + 破铃
    for (var i = 0; i < 9; i++) {
      var a = -1.25 + i * 0.31;
      this._part(inner, new THREE.SphereGeometry(0.085, 7, 6), D.wood,
        0.55 + Math.cos(a) * 0.16, 1.78 + Math.sin(a) * 0.42, Math.sin(a) * 0.0 + (i - 4) * 0.115, { ink: 0.12 });
    }
    this._part(inner, new THREE.ConeGeometry(0.17, 0.3, 8), D.brass, 0.68, 1.32, 0, { r: [0, 0, Math.PI] });
    // 猴头：骨面 + 凸吻 + 鬃毛刺 + 大耳
    var head = new THREE.Group(); head.position.set(0.52, 2.62, 0); inner.add(head);
    this._part(head, new THREE.SphereGeometry(0.54, 12, 10), D.bone, 0, 0, 0, { s: [1, 0.95, 0.9] });
    this._part(head, new THREE.SphereGeometry(0.27, 10, 8), D.corpseL, 0.38, -0.14, 0, { s: [1.15, 0.8, 0.85] });
    this._part(head, new THREE.BoxGeometry(0.3, 0.13, 0.62), D.boneD, 0.3, 0.22, 0, {}); // 眉骨
    [-1, 1].forEach(function (side) {
      self._part(head, new THREE.ConeGeometry(0.2, 0.42, 7), D.corpseD, -0.12, 0.12, side * 0.52,
        { r: [side * 1.25, 0, 0.3], s: [1, 1, 0.45] }); // 大耳
      self._eye3d(head, 0.4, 0.08, side * 0.19, 0.075);
      for (var tI = 0; tI < 3; tI++) // 獠牙
        self._spike(head, 0.58, -0.3, side * (0.06 + tI * 0.11), 0.24 - tI * 0.04, 0.04, Math.PI, 0, 0, D.bone);
    });
    for (i = 0; i < 10; i++) { // 鬃毛墨刺
      var ma = i / 10 * Math.PI * 2;
      this._spike(head, -0.18 + Math.cos(ma) * 0.1, Math.sin(ma) * 0.44, Math.cos(ma) * 0.42,
        0.42, 0.07, Math.cos(ma) * 1.2, 0, 0.9, D.dark);
    }
    g.scale.setScalar(scale || 1);
    g.userData.kind = 'monkey';
    g.userData.tick = function (t, ph) {
      inner.position.y = Math.abs(Math.sin(t * 3.4 + ph)) * 0.16;      // 猴跳
      inner.rotation.z = Math.sin(t * 3.4 + ph) * 0.07;
      inner.rotation.y = Math.sin(t * 1.1 + ph) * 0.22;                // 左顾右盼
      arms.forEach(function (arm) {
        arm.sh.rotation.z = Math.sin(t * 3.4 + ph + (arm.side > 0 ? Math.PI : 0)) * 0.5 - 0.1;
        arm.el.rotation.z = -0.25 + Math.sin(t * 3.4 + ph + arm.side) * 0.35;
      });
      head.rotation.y = Math.sin(t * 1.7 + ph) * 0.4;
      head.rotation.z = Math.sin(t * 2.3 + ph) * 0.14;
    };
    return g;
  },

  /* ---- 肉虫诡：肉山 / 巨口环牙 / 虫触手 / 半埋骷髅 ---- */
  _worm3d: function (scale) {
    var D = this._ddMats(), self = this;
    var g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    // 肉山主体 + 肉瘤
    this._part(inner, new THREE.SphereGeometry(1.55, 14, 11), D.flesh, -0.2, 1.25, 0, { s: [1.15, 0.88, 1] });
    [[-0.9, 1.9, -0.7, 0.72], [0.15, 2.15, 0.55, 0.62], [-1.25, 1.0, 0.75, 0.68],
     [0.45, 0.75, -1.05, 0.6], [-0.35, 2.35, -0.15, 0.55]].forEach(function (b) {
      self._part(inner, new THREE.SphereGeometry(b[3], 11, 9), D.fleshL, b[0], b[1], b[2], { s: [1, 0.85, 1] });
    });
    // 背脊骨刺 + 缝线骨钉
    for (var i = 0; i < 5; i++)
      this._spike(inner, -1.15 + i * 0.52, 2.35 - Math.abs(i - 2) * 0.22, (i % 2 ? 0.35 : -0.35),
        0.85, 0.13, (i % 2 ? 0.4 : -0.4), 0, 0.35, D.bone);
    for (i = 0; i < 6; i++)
      this._part(inner, new THREE.BoxGeometry(0.09, 0.3, 0.09), D.bone,
        -1.3 + i * 0.34, 1.55 + Math.sin(i * 1.1) * 0.35, 1.32 - i * 0.1, { r: [0.5, 0, 0.7], ink: 0.1 });
    // 巨口：暗腔 + 肉唇环 + 环牙向内
    var mouth = new THREE.Group(); mouth.position.set(1.42, 1.3, 0); inner.add(mouth);
    this._part(mouth, new THREE.SphereGeometry(0.82, 13, 10), D.mouth, 0, 0, 0, { s: [0.55, 1, 1], ink: 0 });
    this._part(mouth, new THREE.TorusGeometry(0.8, 0.2, 8, 18), D.fleshL, 0.18, 0, 0, { r: [0, Math.PI / 2, 0] });
    var teeth = new THREE.Group(); mouth.add(teeth);
    for (i = 0; i < 12; i++) {
      var ta = i / 12 * Math.PI * 2;
      this._spike(teeth, 0.34, Math.cos(ta) * 0.72, Math.sin(ta) * 0.72, 0.52, 0.09,
        Math.sin(ta) * 1.15, 0, -Math.cos(ta) * 1.15 + 0.0, D.bone);
    }
    // 眼柄小红眼
    var stalks = [];
    [[0.55, 2.5, -0.8], [-0.7, 2.3, 0.95]].forEach(function (p) {
      var st = new THREE.Group(); st.position.set(p[0], p[1] - 0.5, p[2]); inner.add(st);
      self._part(st, new THREE.CylinderGeometry(0.07, 0.11, 0.65, 6), D.fleshL, 0, 0.3, 0, { r: [0, 0, -0.25] });
      self._eye3d(st, 0.1, 0.66, 0, 0.11);
      stalks.push(st);
    });
    // 虫触手：分节探出体外蠕动
    var tents = [];
    for (i = 0; i < 7; i++) {
      var aa = i / 7 * Math.PI * 2 + 0.35;
      if (Math.cos(aa) > 0.82) continue; // 口前不挡
      var tg = new THREE.Group();
      tg.position.set(Math.cos(aa) * 1.35 - 0.2, 0.75, Math.sin(aa) * 1.35);
      tg.rotation.y = -aa;
      inner.add(tg);
      for (var sI = 0; sI < 3; sI++)
        this._part(tg, new THREE.SphereGeometry(0.3 - sI * 0.07, 9, 7), sI % 2 ? D.flesh : D.fleshL,
          0.42 + sI * 0.5, -0.12 + sI * 0.16, 0, { s: [1.25, 0.8, 0.8] });
      this._spike(tg, 2.0, 0.42, 0, 0.55, 0.1, 0, 0, -1.15, D.bone);
      tents.push({ g: tg, i: i });
    }
    // 半埋骷髅
    var skull = new THREE.Group(); skull.position.set(-1.7, 0.32, 1.25); skull.rotation.y = 0.8; inner.add(skull);
    this._part(skull, new THREE.SphereGeometry(0.42, 11, 9), D.bone, 0, 0, 0, { s: [1, 0.9, 0.9] });
    [-1, 1].forEach(function (side) {
      self._part(skull, new THREE.SphereGeometry(0.11, 8, 6), D.mouth, 0.34, 0.05, side * 0.16, { ink: 0 });
    });
    g.scale.setScalar(scale || 1);
    g.userData.kind = 'worm';
    g.userData.tick = function (t, ph) {
      var pulse = 1 + Math.sin(t * 1.9 + ph) * 0.045;                  // 肉山呼吸蠕动
      inner.scale.set(pulse, 2 - pulse, pulse);
      inner.position.y = Math.sin(t * 1.9 + ph) * 0.06;
      var open = 0.88 + Math.max(0, Math.sin(t * 0.9 + ph)) * 0.3;     // 巨口开合
      mouth.scale.set(1, open, open);
      teeth.rotation.x = t * 0.35 + ph;                                // 环牙缓转
      tents.forEach(function (tn) {
        tn.g.rotation.z = Math.sin(t * 2.6 + tn.i * 1.7 + ph) * 0.3;
        tn.g.rotation.y += Math.sin(t * 1.8 + tn.i + ph) * 0.0016;
      });
      stalks.forEach(function (st, si) { st.rotation.z = Math.sin(t * 1.6 + si * 2.4 + ph) * 0.3; });
    };
    return g;
  },

  /* ---- 轿子女诡：红轿 / 苍白新娘 / 提灯 ---- */
  _bride3d: function (scale) {
    var D = this._ddMats(), self = this;
    var g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    // 轿杆（无人抬，悬空漂移）
    [-1, 1].forEach(function (side) {
      self._part(inner, new THREE.CylinderGeometry(0.09, 0.09, 5.4, 7), D.wood, 0, 1.5, side * 1.12, { r: [0, 0, Math.PI / 2] });
    });
    // 轿厢 + 轿顶（四角翘檐）
    this._part(inner, new THREE.BoxGeometry(2.5, 2.1, 2.0), D.cabin, -0.15, 1.95, 0, {});
    this._part(inner, new THREE.ConeGeometry(2.05, 0.95, 4), D.dark, -0.15, 3.45, 0, { r: [0, Math.PI / 4, 0], s: [1, 1, 0.82] });
    [[-1.35, -1.05], [-1.35, 1.05], [1.05, -1.05], [1.05, 1.05]].forEach(function (c) {
      self._spike(inner, c[0], 3.15, c[1], 0.62, 0.11, c[1] > 0 ? -0.7 : 0.7, 0, c[0] > 0 ? -0.7 : 0.7, D.dark);
    });
    this._spike(inner, -0.15, 4.15, 0, 0.55, 0.12, 0, 0, 0, D.blood); // 轿顶红缨
    // 侧帘红布 + 囍纹墨块（不写字）
    [-1, 1].forEach(function (side) {
      self._part(inner, new THREE.BoxGeometry(1.7, 1.5, 0.08), D.blood, -0.3, 2.0, side * 1.02, {});
      self._part(inner, new THREE.BoxGeometry(0.62, 0.1, 0.05), D.dark, -0.3, 2.28, side * 1.08, { ink: 0 });
      self._part(inner, new THREE.BoxGeometry(0.62, 0.1, 0.05), D.dark, -0.3, 1.95, side * 1.08, { ink: 0 });
      self._part(inner, new THREE.BoxGeometry(0.1, 0.72, 0.05), D.dark, -0.3, 2.1, side * 1.08, { ink: 0 });
    });
    // 前帘半开（新娘探身处）
    var curtains = [];
    [-1, 1].forEach(function (side) {
      var cg = new THREE.Group(); cg.position.set(1.12, 2.95, side * 0.95); inner.add(cg);
      self._part(cg, new THREE.BoxGeometry(0.08, 1.85, 0.72), D.bloodL, 0.06, -0.92, -side * 0.3, { r: [side * 0.22, 0, 0] });
      curtains.push({ g: cg, side: side });
    });
    // 新娘：红嫁衣 + 苍白脸 + 垂发 + 红盖头边
    var bride = new THREE.Group(); bride.position.set(1.18, 1.15, 0); inner.add(bride);
    this._part(bride, new THREE.CylinderGeometry(0.34, 0.78, 1.7, 9), D.bloodL, 0, 0.85, 0, { r: [0, 0, -0.1] });
    this._jaggedHem(bride, 0.72, 0.08, 9, 0.42, D.blood);
    var head = new THREE.Group(); head.position.set(0.14, 2.0, 0); bride.add(head);
    this._part(head, new THREE.SphereGeometry(0.4, 12, 10), D.pale, 0, 0, 0, { s: [0.92, 1.05, 0.88] });
    this._part(head, new THREE.SphereGeometry(0.43, 12, 10), D.dark, -0.14, 0.16, 0, { s: [0.95, 1, 0.95] }); // 发盖
    var hairs = [];
    for (var i = 0; i < 7; i++) {
      var ha = -1.15 + i * 0.38;
      var hg = new THREE.Group(); hg.position.set(Math.sin(ha) * 0.1 - 0.05, 0.28, Math.sin(ha) * 0.38); head.add(hg);
      this._part(hg, new THREE.CylinderGeometry(0.055, 0.03, 1.25, 5), D.dark, -0.06, -0.6, 0, { r: [Math.sin(ha) * 0.35, 0, 0.12] });
      hairs.push(hg);
    }
    this._part(head, new THREE.TorusGeometry(0.42, 0.07, 6, 16, Math.PI * 1.25), D.bloodL, 0.02, 0.1, 0,
      { r: [0, Math.PI / 2, 2.25] }); // 红盖头边
    [-1, 1].forEach(function (side) {
      self._eye3d(head, 0.34, 0.05, side * 0.15, 0.06);
      self._part(head, new THREE.BoxGeometry(0.04, 0.34, 0.045), D.bloodL, 0.36, -0.18, side * 0.15, { ink: 0 }); // 血泪
    });
    this._spike(head, -0.05, 0.62, 0, 0.4, 0.08, 0, 0, 0.25, D.brass); // 凤冠簪
    // 提灯（轿杆前端双灯，烛火辉光）
    var lanterns = [];
    [-1, 1].forEach(function (side) {
      var lg = new THREE.Group(); lg.position.set(2.55, 1.5, side * 1.12); inner.add(lg);
      self._part(lg, new THREE.CylinderGeometry(0.035, 0.035, 0.5, 5), D.dark, 0, -0.25, 0, { ink: 0 });
      self._part(lg, new THREE.CylinderGeometry(0.21, 0.26, 0.52, 8), D.lantern, 0, -0.78, 0, { ink: 0.1 });
      self._part(lg, new THREE.ConeGeometry(0.3, 0.22, 8), D.dark, 0, -0.44, 0, {});
      var glow = self._glowSprite(0xffa64d, 2.4, 0.55); glow.position.set(0, -0.78, 0); lg.add(glow);
      lanterns.push({ g: lg, glow: glow, side: side });
    });
    g.scale.setScalar(scale || 1);
    g.userData.kind = 'bride';
    g.userData.tick = function (t, ph) {
      inner.position.y = 0.55 + Math.sin(t * 1.15 + ph) * 0.22;        // 悬空漂移
      inner.rotation.z = Math.sin(t * 0.8 + ph) * 0.045;
      inner.rotation.x = Math.sin(t * 0.63 + ph) * 0.04;
      head.rotation.z = Math.sin(t * 0.55 + ph) * 0.16;                // 缓缓歪头
      head.rotation.y = Math.sin(t * 0.42 + ph) * 0.3;
      hairs.forEach(function (hg, hi) { hg.rotation.x = Math.sin(t * 1.3 + hi + ph) * 0.13; });
      curtains.forEach(function (c) { c.g.rotation.x = c.side * (0.1 + Math.sin(t * 1.4 + ph) * 0.12); });
      lanterns.forEach(function (l) {
        l.g.rotation.x = Math.sin(t * 1.5 + ph + l.side) * 0.22;
        l.g.rotation.z = Math.sin(t * 1.15 + ph) * 0.16;
        l.glow.material.opacity = 0.45 + Math.sin(t * 7 + l.side * 3) * 0.13;
      });
    };
    return g;
  },

  /* ---- 诡将·无面：破披风 / 甲胄 / 红角骨面具 / 长戟 ---- */
  _boss3d: function (scale) {
    var D = this._ddMats(), self = this;
    var g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    // 破披风（开口锥 + 锯齿下摆，墨黑）
    var cape = new THREE.Group(); cape.position.set(-0.66, 0, 0); inner.add(cape);
    var capeMesh = this._part(cape, new THREE.CylinderGeometry(0.55, 1.22, 3.1, 10, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x100d0a, roughness: 0.97, flatShading: true, side: THREE.DoubleSide }),
      0, 1.65, 0, { r: [0, 0, 0.1] });
    capeMesh.material.userData.own = true;
    this._jaggedHem(cape, 1.16, 0.22, 13, 0.65, D.cape);
    // 甲胄躯干 + 甲片横纹 + 胸口诡石
    this._part(inner, new THREE.CylinderGeometry(0.58, 0.85, 1.9, 9), D.armor, 0, 2.05, 0, { s: [0.92, 1, 1.08] });
    for (var i = 0; i < 3; i++)
      this._part(inner, new THREE.TorusGeometry(0.72 - i * 0.07, 0.055, 6, 18), D.dark, 0, 1.55 + i * 0.48, 0,
        { r: [Math.PI / 2, 0, 0], s: [0.92, 1.08, 1], ink: 0 });
    var crystal = this._part(inner, new THREE.OctahedronGeometry(0.3), D.eye, 0.62, 2.45, 0, { s: [0.7, 1.25, 0.7], ink: 0.08 });
    var cGlow = this._glowSprite(0xff2a1e, 1.7, 0.5); cGlow.position.set(0.7, 2.45, 0); inner.add(cGlow);
    // 肩甲 + 骨刺
    [-1, 1].forEach(function (side) {
      self._part(inner, new THREE.SphereGeometry(0.5, 11, 9), D.armor, 0.02, 2.92, side * 0.78, { s: [1, 0.82, 1] });
      for (var sI = 0; sI < 3; sI++)
        self._spike(inner, -0.18 + sI * 0.2, 3.38, side * (0.72 + sI * 0.12), 0.62 - sI * 0.1, 0.09,
          side * 0.5, 0, 0.3 - sI * 0.25, D.bone);
    });
    // 双臂：右持戟，左垂爪
    var armR = new THREE.Group(); armR.position.set(0.05, 2.85, 0.85); inner.add(armR);
    this._part(armR, new THREE.CylinderGeometry(0.17, 0.13, 1.15, 7), D.armor, 0.12, -0.52, 0.08, { r: [0.14, 0, 0.22] });
    this._part(armR, new THREE.SphereGeometry(0.21, 9, 7), D.corpseD, 0.3, -1.12, 0.16, {}); // 握戟手
    var halberd = new THREE.Group(); halberd.position.set(0.3, -1.12, 0.16); armR.add(halberd);
    this._part(halberd, new THREE.CylinderGeometry(0.055, 0.055, 4.6, 6), D.wood, 0.85, 0.55, 0, { r: [0, 0, -1.05] });
    this._spike(halberd, 2.62, 1.72, 0, 1.05, 0.15, 0, 0, -1.05, D.bone);           // 戟尖
    this._part(halberd, new THREE.ConeGeometry(0.34, 0.85, 4), D.boneD, 2.28, 1.28, 0,
      { r: [0, 0, -2.2], s: [1, 1, 0.28] });                                        // 月牙刃
    this._spike(halberd, 2.42, 1.5, 0, 0.7, 0.13, Math.PI, 0, -0.5, D.blood);       // 红缨
    var armL = new THREE.Group(); armL.position.set(0.05, 2.85, -0.85); inner.add(armL);
    this._part(armL, new THREE.CylinderGeometry(0.17, 0.12, 1.3, 7), D.armor, 0.1, -0.6, -0.1, { r: [-0.15, 0, 0.18] });
    this._claws3d(armL, 0.34, -1.32, -0.2, 0.66, 0.18);
    // 无面骨面具 + 红角 + 竖缝无口
    var head = new THREE.Group(); head.position.set(0.16, 3.55, 0); inner.add(head);
    this._part(head, new THREE.SphereGeometry(0.58, 13, 11), D.bone, 0, 0, 0, { s: [0.88, 1.08, 0.92] });
    [-1, 1].forEach(function (side) {
      self._spike(head, -0.08, 0.52, side * 0.42, 0.95, 0.13, side * 0.85, 0, 0.55, D.blood);  // 红角（下段）
      self._spike(head, -0.42, 0.88, side * 0.78, 0.7, 0.09, side * 1.15, 0, 1.0, D.bloodL);   // 红角（尖）
      self._eye3d(head, 0.4, 0.1, side * 0.19, 0.08);
    });
    this._part(head, new THREE.BoxGeometry(0.06, 0.42, 0.07), D.mouth, 0.43, -0.3, 0, { ink: 0 }); // 无口竖缝
    this._part(head, new THREE.BoxGeometry(0.2, 0.1, 0.66), D.boneD, 0.3, 0.34, 0, {});            // 眉骨
    g.scale.setScalar(scale || 1);
    g.userData.kind = 'boss';
    g.userData.tick = function (t, ph) {
      inner.position.y = Math.sin(t * 0.9 + ph) * 0.09;                // 沉重悬浮步
      inner.rotation.z = Math.sin(t * 0.9 + ph) * 0.03;
      cape.rotation.z = 0.06 + Math.sin(t * 1.25 + ph) * 0.07;         // 披风猎猎
      cape.rotation.x = Math.sin(t * 1.05 + ph) * 0.05;
      armR.rotation.z = -0.12 + Math.sin(t * 0.7 + ph) * 0.16;         // 持戟缓压
      halberd.rotation.z = Math.sin(t * 0.7 + ph) * 0.1;
      armL.rotation.z = Math.sin(t * 0.9 + ph + Math.PI) * 0.14;
      head.rotation.y = Math.sin(t * 0.5 + ph) * 0.38;                 // 无面巡视
      var cp = 1 + Math.sin(t * 2.6 + ph) * 0.16;
      crystal.scale.set(0.7 * cp, 1.25 * cp, 0.7 * cp);
      cGlow.material.opacity = 0.4 + Math.sin(t * 2.6 + ph) * 0.16;
    };
    return g;
  },

  /* ---- 尸犬/尸犬王：复用既有 _hellhound，补粗黑描边统一画风 ---- */
  _dog3d: function (scale, king) {
    var g = this._hellhound(scale, king);
    var self = this;
    g.traverse(function (o) {
      if (!o.isMesh || o.userData.inkShell) return;
      if (o.material && o.material.isMeshBasicMaterial) return; // 红眼/裂纹不描边
      var geo = o.geometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      if (geo.boundingSphere.radius > 0.34) self._inkShell(o, 0.05);
    });
    g.userData.kind = king ? 'dogking' : 'dog';
    g.userData.tick = function (t, ph) {
      var gait = t * 5.2 + ph;
      if (g.userData.legs) g.userData.legs.forEach(function (leg, li) {
        var p = gait + (li === 0 || li === 3 ? 0 : Math.PI);
        leg.rotation.z = Math.sin(p) * 0.52;
        if (leg.userData.knee) leg.userData.knee.rotation.z = Math.max(0, Math.sin(p + 0.9)) * 0.62 - 0.12;
      });
      if (g.userData.head) {
        g.userData.head.rotation.z = Math.sin(gait * 0.5) * 0.07;
        g.userData.head.rotation.y = Math.sin(t * 0.7 + ph) * 0.24;
        g.userData.head.position.y = 1.62 + Math.sin(gait) * 0.05;
      }
      if (g.userData.jaw) g.userData.jaw.rotation.z = -(0.08 + Math.max(0, Math.sin(t * 1.15 + ph)) * 0.32);
      if (g.userData.tail) g.userData.tail.forEach(function (seg, si) {
        seg.rotation.y = Math.sin(t * 2.6 + si * 0.8 + ph) * 0.24;
      });
    };
    return g;
  },

  /* ---- 护罩外诡物阵容：六类齐全，绕罩徘徊（半径呼吸/双向/偶尔驻足凝视） ---- */
  _buildMonsters3D: function () {
    var roster = [
      { make: function (s) { return s._dog3d(0.95, false); }, r: 31, ph: 0.3, sp: 0.05, dir: 1 },
      { make: function (s) { return s._dog3d(1.22, true); }, r: 33.5, ph: 2.4, sp: 0.037, dir: 1 },
      { make: function (s) { return s._monkey3d(1.28); }, r: 30.5, ph: 4.2, sp: 0.056, dir: -1 },
      { make: function (s) { return s._worm3d(1.12); }, r: 36, ph: 1.2, sp: 0.02, dir: 1 },
      { make: function (s) { return s._bride3d(1.12); }, r: 34.5, ph: 5.3, sp: 0.03, dir: -1 },
      { make: function (s) { return s._boss3d(1.14); }, r: 38, ph: 3.4, sp: 0.025, dir: 1 },
      { make: function (s) { return s._dog3d(0.9, false); }, r: 40.5, ph: 5.9, sp: 0.044, dir: -1 },
      { make: function (s) { return s._monkey3d(1.05); }, r: 42, ph: 0.9, sp: 0.048, dir: 1 }
    ];
    this._monsters3d = [];
    for (var i = 0; i < roster.length; i++) {
      var cfg = roster[i], m = cfg.make(this);
      m.userData.angle = cfg.ph;
      m.userData.radius = cfg.r;
      m.userData.speed = cfg.sp;
      m.userData.dir = cfg.dir;
      m.userData.phase = cfg.ph * 1.7;
      // 地面墨影：贴地暗盘，压住悬浮感（黑暗地牢式投影）
      var shadow = new THREE.Mesh(new THREE.CircleGeometry(1.9, 20),
        new THREE.MeshBasicMaterial({ color: 0x05070a, transparent: true, opacity: 0.42, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.03;
      shadow.material.userData.own = true;
      m.add(shadow);
      this.scene.add(m);
      this._monsters3d.push(m);
    }
    this._beasts = this._monsters3d; // 兼容旧引用
  },
  _updateMonsters3D: function (t, dt) {
    if (!this._monsters3d) return;
    for (var i = 0; i < this._monsters3d.length; i++) {
      var m = this._monsters3d[i], u = m.userData;
      // 驻足凝视：速度随正弦门控，偶尔停下盯着篝火
      var gate = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 0.21 + u.phase * 2.3), 1.6);
      u.angle += u.dir * u.speed * gate * dt;
      var rad = Math.max(29.2, u.radius + Math.sin(t * 0.13 + u.phase) * 1.7);
      m.position.set(Math.cos(u.angle) * rad, 0, Math.sin(u.angle) * rad);
      // 面朝行进切线 + 缓慢扭头望向营地
      var face = -u.angle + (u.dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      m.rotation.y = face + (u.faceBias || 0) + Math.sin(t * 0.34 + u.phase) * 0.2 * (1 - gate + 0.4);
      if (u.tick) u.tick(t, u.phase);
    }
  },

  // 远山剪影 + 罩外尸犬（主视觉同款氛围）
  _buildMountains: function () {
    var mat = new THREE.MeshStandardMaterial({ color: 0x243146, roughness: 1, flatShading: true });
    for (var i = 0; i < 14; i++) {
      var a = i / 14 * Math.PI * 2 + 0.2;
      var h = 16 + (i % 5) * 5;
      var m = new THREE.Mesh(new THREE.ConeGeometry(22 + (i % 4) * 7, h, 5), mat);
      m.position.set(Math.cos(a) * 105, h / 2 - 2, Math.sin(a) * 105);
      m.rotation.y = a;
      this.scene.add(m);
      var mcap = new THREE.Mesh(new THREE.ConeGeometry((22 + (i % 4) * 7) * 0.36, h * 0.36, 5),
        this._texMat('snow', 0xe2ebf2, 2, 1, 0.9));
      mcap.position.set(m.position.x, h - 2 - h * 0.18, m.position.z);
      mcap.rotation.y = a;
      this.scene.add(mcap);
    }
    // 罩外诡物阵容（v21 六类黑暗地牢风 3D 诡物绕罩徘徊）
    this._buildMonsters3D();
  },

  // ---------- 2D 建筑 → 3D 模型联动 ----------
  _slotPos3D: function (slot) {
    var a = slot / (this._slotTotal || DL.CONFIG.SLOT_COUNT) * Math.PI * 2 - Math.PI / 2;
    return { x: Math.cos(a) * 13.8, z: Math.sin(a) * 13.8, angle: a };  // 外圈防御
  },

  syncBuildings: function (state) {
    if (!this.built) return;
    this._slotTotal = DL.slotCount(state);
    var sig = this.buildingSignature(state);
    if (sig === this._sig) { this._syncDome(state); return; }
    // 签名在重建成功后才写入：中途抛错时下次重试会真正重建，不会被误判已同步
    // 重建前释放旧模型几何并剔除其旋转晶核引用（旧版只摘除不释放，
    // _crystals 无限增长且几何泄漏）；缓存材质/贴图保留复用
    while (this._buildGroup.children.length) {
      var old = this._buildGroup.children[0];
      this._buildGroup.remove(old);
      this._disposeGroup(old);
    }
    this._crystals = this._crystals.filter(function (c) { return !c.userData._dead; });
    for (var i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      var p = this._worldTo3D(b);
      var lv = b.level || 1;
      // v10：13 类建筑各有专属模型（v9 前期 6 类曾全部被兜底成诡火灯塔）
      var model = b.type === 'tower' ? this._arrowTower(lv)
        : (b.type === 'cannon' || b.type === 'tiandao') ? this._cannonTower(lv)
        : b.type === 'frost' ? this._frostTower(lv)
        : b.type === 'medic' ? this._medicShed(lv)
        : (b.type === 'warehouse' || b.type === 'forge') ? this._warehouse(lv)
        : b.type === 'wall' ? this._cityWall(lv)
        : b.type === 'trap' ? this._trapModel(lv)
        : b.type === 'farm' ? this._farmModel(lv)
        : b.type === 'hut' ? this._hutModel(lv)
        : b.type === 'spike' ? this._spikeModel(lv)
        : b.type === 'watch' ? this._watchModel(lv)
        : b.type === 'altar' ? this._altarModel(lv)
        : b.type === 'xiulian' ? this._altarModel(lv)
        : this._fireEye(lv);   // gen 及未知旧档类型的兼容兜底
      model.position.set(p.x, 0, p.z);
      // 槽位与 2D 一一对应（同角度公式）；防御建筑朝外，药棚/仓库/居民房/农田门朝营地内
      model.rotation.y = -p.angle + Math.PI / 2 +
        ((b.type === 'medic' || b.type === 'warehouse' || b.type === 'hut' || b.type === 'farm') ? Math.PI : 0);
      model.traverse(function (o) {
        if (o.isMesh && o.material && !o.material.transparent) {
          if (o.geometry && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          o.castShadow = !o.geometry || !o.geometry.boundingSphere || o.geometry.boundingSphere.radius >= 0.1;
          o.receiveShadow = true;
        }
      });
      this._buildGroup.add(model);
      if (b.type === 'gen') this._buildGroup.add(this._fireVein(p.x, p.z));
    }
    this._subdivide(this._buildGroup);   // 终极画质：新建建筑同样细分
    this._sig = sig;
    this._syncDome(state);
  },

  // 箭塔：四腿木架 + 平台 + 茅草尖顶 + 床弩
  // 玄武炮塔：石砌炮台+玄武龟甲穹顶（甲片搭接）+旧铁炮管朝外+炮弹堆
  _cannonTower: function (level) {
    var g = new THREE.Group();
    var stone = this._texMat('stone', 0x8f99a6, 3, 1.6, 0.97);
    var base = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.85, 1.1, 10), stone);
    base.position.y = 0.55;
    g.add(base);
    var deck = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.6, 0.24, 10), this._texMat('wood', 0x8a6a48, 2.4, 1, 0.94));
    deck.position.y = 1.22;
    g.add(deck);
    // 玄武甲穹：半球甲壳+六边甲片环+脊线骨节
    var shell = new THREE.Mesh(new THREE.SphereGeometry(1.28, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.52),
      this._mat(0x2e3d3a, { roughness: 0.5, metalness: 0.3, flatShading: true }));
    shell.scale.y = 0.82;
    shell.position.y = 1.34;
    g.add(shell);
    for (var ap = 0; ap < 8; ap++) {
      var aa = ap / 8 * Math.PI * 2;
      var plate = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.1, 6),
        this._mat(ap % 2 ? 0x36463f : 0x2a3833, { roughness: 0.48, metalness: 0.32, flatShading: true }));
      plate.position.set(Math.cos(aa) * 0.82, 1.98, Math.sin(aa) * 0.82);
      plate.rotation.z = Math.cos(aa) * 0.62;
      plate.rotation.x = -Math.sin(aa) * 0.62;
      g.add(plate);
    }
    var shellSnow = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.5),
      this._texMat('snow', 0xeef3f7, 2, 1, 0.88));
    shellSnow.scale.y = 0.6;
    shellSnow.position.set(-0.34, 2.06, -0.3);       // 背风侧积雪
    g.add(shellSnow);
    // 炮管：旧铁（冷反光）朝外 +z 微仰，炮口铜箍，炮身铁箍三道
    var barrelG = new THREE.Group();
    barrelG.position.set(0, 1.78, 0.55);
    barrelG.rotation.x = -0.14;
    g.add(barrelG);
    var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.3, 2.1, 12), this._ironMat());
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = 0.75;
    barrelG.add(barrel);
    var muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.055, 7, 14), this._copperMat());
    muzzle.position.z = 1.78;
    barrelG.add(muzzle);
    var bore = new THREE.Mesh(new THREE.CircleGeometry(0.17, 12), this._basicMat(0x0a0d11));
    bore.position.z = 1.81;
    barrelG.add(bore);
    [-0.05, 0.62, 1.25].forEach(function (bz) {
      var hoop = new THREE.Mesh(new THREE.TorusGeometry(0.3 - bz * 0.045, 0.04, 6, 14), this._ironDarkMat());
      hoop.position.z = bz;
      barrelG.add(hoop);
    }, this);
    var breech = new THREE.Mesh(new THREE.SphereGeometry(0.34, 11, 9), this._ironDarkMat());
    breech.position.z = -0.38;
    barrelG.add(breech);
    // 炮架轮+炮弹堆+红绸（暖色点缀，只在炮尾）
    [-0.78, 0.78].forEach(function (wx) {
      var wheel = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.09, 7, 15), this._texMat('wood', 0x6e5236, 1.6, 0.6, 0.94));
      wheel.position.set(wx, 0.78, 0.42);
      wheel.rotation.y = Math.PI / 2;
      g.add(wheel);
      var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.16, 8), this._ironMat());
      hub.rotation.z = Math.PI / 2;
      hub.position.set(wx, 0.78, 0.42);
      g.add(hub);
    }, this);
    for (var cb = 0; cb < 5; cb++) {
      var ball = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), this._ironDarkMat());
      ball.position.set(1.25 + (cb % 3) * 0.4, 0.21 + Math.floor(cb / 3) * 0.34, -0.7 + (cb % 2) * 0.3);
      g.add(ball);
    }
    var sash = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.7, 0.04), this._mat(0x8a2f2a, { roughness: 1 }));
    sash.position.set(0.42, 1.62, -0.28);
    sash.rotation.z = 0.2;
    g.add(sash);
    if (level >= 2) {                                // 升级：双侧挡板+铜钉
      [-1.35, 1.35].forEach(function (sx3) {
        var guardP = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 1.7), this._texMat('wood', 0x7c5c3a, 1.4, 1, 0.94));
        guardP.position.set(sx3, 1.75, 0.25);
        g.add(guardP);
      }, this);
    }
    return g;
  },

  // 寒霜塔：木石基座+冰晶簇+悬浮霜核（旋转）+霜环+垂冰，冷蓝与诡火暖光对照
  _frostTower: function (level) {
    var g = new THREE.Group();
    var base = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.35, 0.7, 9), this._texMat('stone', 0x93a2b2, 3, 1, 0.95));
    base.position.y = 0.35;
    g.add(base);
    for (var lp = 0; lp < 3; lp++) {                 // 三足木架托晶
      var la = lp / 3 * Math.PI * 2 + 0.5;
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.3, 6), this._texMat('woodV', 0x5c6a72, 0.5, 1.6, 0.94));
      leg.position.set(Math.cos(la) * 0.72, 1.55, Math.sin(la) * 0.72);
      leg.rotation.z = Math.cos(la) * 0.3;
      leg.rotation.x = -Math.sin(la) * 0.3;
      g.add(leg);
    }
    var iceMat = this._mat(0xa8d4ea, { roughness: 0.16, metalness: 0.08, emissive: 0x1e4a66, emissiveIntensity: 0.55, flatShading: true });
    var iceDk = this._mat(0x6ea8c8, { roughness: 0.22, metalness: 0.06, emissive: 0x14384e, emissiveIntensity: 0.5, flatShading: true });
    // 主晶簇：大小冰锥交错上指
    var shards = [[0, 2.2, 0, 0.42, 1.9], [0.45, 1.8, 0.2, 0.28, 1.25], [-0.42, 1.9, -0.15, 0.3, 1.4],
                  [0.2, 1.65, -0.45, 0.22, 1.0], [-0.25, 1.6, 0.42, 0.24, 1.05]];
    shards.forEach(function (sh, si) {
      var shard = new THREE.Mesh(new THREE.ConeGeometry(sh[3], sh[4], 6), si % 2 ? iceDk : iceMat);
      shard.position.set(sh[0], sh[1], sh[2]);
      shard.rotation.z = sh[0] * -0.5;
      shard.rotation.x = sh[2] * 0.5;
      g.add(shard);
    });
    var core = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0),
      this._mat(0xd6f0ff, { emissive: 0x3a8ac8, emissiveIntensity: 1.15, roughness: 0.12, flatShading: true }));
    core.scale.y = 1.7;
    core.position.y = 3.55;
    core.userData.spin = true;
    g.add(core);
    this._crystals.push(core);
    var frostRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.035, 6, 30),
      this._basicMat(0x8cd2ff, { transparent: true, opacity: 0.65 }));
    frostRing.position.y = 3.0;
    frostRing.rotation.x = Math.PI / 2.3;
    frostRing.userData.spin = true;
    g.add(frostRing);
    this._crystals.push(frostRing);
    var coreGlow = this._glowSprite(0x8cd2ff, 2.6, 0.32);
    coreGlow.position.y = 3.55;
    g.add(coreGlow);
    // 基座霜蔓+垂冰+地面霜圈
    for (var ic = 0; ic < 8; ic++) {
      var ia = ic / 8 * Math.PI * 2;
      var icicle = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.42 + (ic % 3) * 0.16, 6), iceMat);
      icicle.position.set(Math.cos(ia) * 1.02, 0.62, Math.sin(ia) * 1.02);
      icicle.rotation.x = Math.PI;
      g.add(icicle);
    }
    var frostGround = new THREE.Mesh(new THREE.CircleGeometry(1.9, 22),
      this._basicMat(0xbfe0f2, { transparent: true, opacity: 0.22, depthWrite: false }));
    frostGround.rotation.x = -Math.PI / 2;
    frostGround.position.y = 0.045;
    g.add(frostGround);
    if (level >= 2) {
      var core2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), iceMat);
      core2.scale.y = 1.7;
      core2.position.set(0.95, 2.7, 0.4);
      core2.userData.spin = true;
      g.add(core2);
      this._crystals.push(core2);
    }
    return g;
  },

  // 药棚：布棚（毛边织物）+木架+药桌药罐+悬挂药草+白幡红十字；门朝营地内
  _medicShed: function (level) {
    var g = new THREE.Group();
    var postMat = this._texMat('woodV', 0x7c5c3a, 0.5, 1.4, 0.94);
    [[-1.35, -1.05], [1.35, -1.05], [-1.35, 1.05], [1.35, 1.05]].forEach(function (c) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.3, 6), postMat);
      post.position.set(c[0], 1.15, c[1]);
      g.add(post);
    });
    // 棚顶：双坡布面+积雪顺坡（南坡厚）
    [-1, 1].forEach(function (sd) {
      var roofP = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.07, 1.65), this._texMat('cloth', 0xb8a888, 3, 1.6, 1));
      roofP.position.set(0, 2.62, sd * 0.68);
      roofP.rotation.x = sd * 0.52;
      g.add(roofP);
      var roofSnow = new THREE.Mesh(new THREE.BoxGeometry(3.34, sd > 0 ? 0.13 : 0.07, 1.5), this._texMat('snow', 0xf2f6f9, 3, 1.4, 0.88));
      roofSnow.position.set(0, 2.72, sd * 0.66);
      roofSnow.rotation.x = sd * 0.52;
      g.add(roofSnow);
      var eaveFringe = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.22, 0.04), this._texMat('cloth', 0x9a8a6e, 4, 0.5, 1));
      eaveFringe.position.set(0, 2.22, sd * 1.38);
      g.add(eaveFringe);
    }, this);
    var ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6), postMat);
    ridge.rotation.z = Math.PI / 2;
    ridge.position.y = 3.02;
    g.add(ridge);
    // 后墙布帘+侧帘半卷
    var backCurtain = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.9, 0.05), this._texMat('cloth', 0xa08c6e, 3, 2, 1));
    backCurtain.position.set(0, 1.25, -1.05);
    g.add(backCurtain);
    var sideRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.0, 8), this._texMat('cloth', 0x8a7a5e, 2, 1, 1));
    sideRoll.position.set(-1.38, 1.9, 0.2);
    sideRoll.rotation.x = Math.PI / 2;
    g.add(sideRoll);
    // 药桌+药罐（陶/铜）+碾子+药草束悬挂
    var table = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.85), this._texMat('wood', 0x8a6a48, 2, 0.8, 0.94));
    table.position.set(0, 0.92, 0.35);
    g.add(table);
    [[-0.95, 0.05], [0.95, 0.05], [-0.95, 0.65], [0.95, 0.65]].forEach(function (c) {
      var tleg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.9, 6), postMat);
      tleg.position.set(c[0], 0.45, c[1]);
      g.add(tleg);
    });
    var jarCols = [0x7a5c44, 0x5c6e5a, 0x8a6a4c];
    for (var jr = 0; jr < 4; jr++) {
      var jar = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8),
        jr === 3 ? this._copperMat() : this._mat(jarCols[jr], { roughness: 0.55 }));
      jar.scale.y = 0.92;
      jar.position.set(-0.8 + jr * 0.48, 1.12, 0.28 + (jr % 2) * 0.22);
      g.add(jar);
      var jarLid = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.06, 8), this._texMat('wood', 0x6e5236, 1, 0.4, 0.94));
      jarLid.position.set(jar.position.x, 1.29, jar.position.z);
      g.add(jarLid);
    }
    var mortar = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.13, 0.16, 10), this._texMat('stone', 0x8b939e, 1.4, 0.7, 0.9));
    mortar.position.set(0.72, 1.06, 0.62);
    g.add(mortar);
    for (var hb = 0; hb < 3; hb++) {
      var herb = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.52, 7), this._mat(hb % 2 ? 0x5c6e4a : 0x6e7a52, { roughness: 1 }));
      herb.position.set(-1.0 + hb * 0.55, 1.95, -0.85);
      herb.rotation.x = Math.PI;
      g.add(herb);
      var herbString = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 4), this._mat(0x8a7a5c));
      herbString.position.set(-1.0 + hb * 0.55, 2.4, -0.85);
      g.add(herbString);
    }
    // 伤员铺位（草席+毯）+白幡红十字（3 米外认得出是药棚）
    var bedRoll = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 0.75), this._texMat('cloth', 0x8a7a5e, 2.4, 1, 1));
    bedRoll.position.set(-0.3, 0.22, -0.55);
    g.add(bedRoll);
    var blanket = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.72), this._texMat('cloth', 0x7a4a44, 2, 1, 1));
    blanket.position.set(-0.65, 0.34, -0.55);
    g.add(blanket);
    var bannerPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 3.1, 6), postMat);
    bannerPole.position.set(1.62, 1.55, 1.1);
    g.add(bannerPole);
    var banner = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.95, 0.04), this._texMat('cloth', 0xece4d2, 1.4, 1.8, 1));
    banner.position.set(1.62, 2.45, 1.1);
    g.add(banner);
    var crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.58, 0.05), this._mat(0xa83a34, { roughness: 0.9 }));
    crossV.position.set(1.62, 2.45, 1.13);
    g.add(crossV);
    var crossH = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.05), this._mat(0xa83a34, { roughness: 0.9 }));
    crossH.position.set(1.62, 2.52, 1.13);
    g.add(crossH);
    var lampM = new THREE.Mesh(new THREE.SphereGeometry(0.13, 9, 8),
      this._mat(0xffc06a, { emissive: 0xff8a3c, emissiveIntensity: 1.9, roughness: 0.5 }));
    lampM.scale.y = 1.18;
    lampM.position.set(-1.35, 2.0, 1.15);
    g.add(lampM);
    var lampGlowM = this._glowSprite(0xffa050, 1.8, 0.36);
    lampGlowM.position.copy(lampM.position);
    g.add(lampGlowM);
    if (level >= 2) {
      var crateM = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.7), this._texMat('wood', 0x9a7a52, 1.4, 1, 0.94));
      crateM.position.set(1.15, 0.28, -0.55);
      crateM.rotation.y = 0.3;
      g.add(crateM);
    }
    return g;
  },

  // 仓库：大木屋+双开门（铁铰链/皮拉环）+顺坡积雪屋顶+门前木箱麻袋+粮囤
  _warehouse: function (level) {
    var g = new THREE.Group();
    var wallMat = this._texMat('wood', 0xa07a52, 3, 1.8, 0.94);
    var walls = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.3, 3.0), wallMat);
    walls.position.y = 1.15;
    g.add(walls);
    var baseStone = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.4, 3.25), this._texMat('stone', 0x8f99a6, 3.4, 0.6, 0.96));
    baseStone.position.y = 0.2;
    g.add(baseStone);
    [-1.82, 1.82].forEach(function (cx) {             // 四角立柱竖纹
      [-1.52, 1.52].forEach(function (cz) {
        var corner = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.5, 7), this._texMat('woodV', 0x6e5236, 0.5, 1.8, 0.94));
        corner.position.set(cx, 1.25, cz);
        g.add(corner);
      }, this);
    }, this);
    // 双坡屋顶+顺坡雪（南坡厚北坡薄）+檐口冰棱
    [-1, 1].forEach(function (sd) {
      var roofP = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.12, 2.15), this._texMat('roof', 0xbfa678, 3.4, 1.8, 1));
      roofP.position.set(0, 2.95, sd * 0.85);
      roofP.rotation.x = sd * 0.55;
      g.add(roofP);
      var roofSnow = new THREE.Mesh(new THREE.BoxGeometry(4.34, sd > 0 ? 0.16 : 0.08, 1.95), this._texMat('snow', 0xf2f6f9, 3.4, 1.6, 0.88));
      roofSnow.position.set(0, 3.06, sd * 0.83);
      roofSnow.rotation.x = sd * 0.55;
      g.add(roofSnow);
    }, this);
    var ridgeW = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.4, 7), this._texMat('wood', 0x6e5236, 2.6, 0.5, 0.94));
    ridgeW.rotation.z = Math.PI / 2;
    ridgeW.position.y = 3.52;
    g.add(ridgeW);
    // 双开大门（竖板纹）+铁铰链+铜环+门楣雪
    [-0.62, 0.62].forEach(function (dx) {
      var door = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.95, 0.09), this._texMat('woodV', 0x7c5c3a, 1.8, 1.6, 0.94));
      door.position.set(dx, 1.18, 1.53);
      g.add(door);
      [0.55, 1.75].forEach(function (hy) {
        var hinge = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.09, 0.04), this._ironMat());
        hinge.position.set(dx * 1.45, hy, 1.59);
        g.add(hinge);
      }, this);
      var ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 14), this._copperMat());
      ring.position.set(dx * 0.28, 1.2, 1.62);
      g.add(ring);
    }, this);
    var lintelW = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.2, 0.16), this._texMat('wood', 0x6e5236, 2.2, 0.5, 0.94));
    lintelW.position.set(0, 2.28, 1.55);
    g.add(lintelW);
    var lintelSnowW = new THREE.Mesh(new THREE.BoxGeometry(2.94, 0.11, 0.24), this._texMat('snow', 0xf2f6f9, 2.6, 1, 0.88));
    lintelSnowW.position.set(0, 2.43, 1.55);
    g.add(lintelSnowW);
    var signW = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.4, 0.06), this._texMat('wood', 0xb08a62, 1.2, 0.6, 0.92));
    signW.position.set(0, 2.62, 1.58);
    g.add(signW);
    // 门前堆货：木箱（铁角）+麻袋+粮囤+推车轮靠墙
    [[-2.25, 0.35, 1.15, 0.2], [-2.2, 1.02, 1.05, -0.15], [2.3, 0.35, 0.9, 0.5]].forEach(function (c) {
      var crate = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.66, 0.78), this._texMat('wood', 0x9a7a52, 1.5, 1.1, 0.94));
      crate.position.set(c[0], c[1], c[2]);
      crate.rotation.y = c[3];
      g.add(crate);
      var crateBand = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.09, 0.82), this._ironDarkMat());
      crateBand.position.set(c[0], c[1] + 0.2, c[2]);
      crateBand.rotation.y = c[3];
      g.add(crateBand);
    }, this);
    [[2.15, 1.75], [1.55, 2.0], [-1.5, 2.05]].forEach(function (sp) {
      var sack = new THREE.Mesh(new THREE.SphereGeometry(0.42, 9, 7), this._texMat('cloth', 0x9a8a6e, 1.8, 1.2, 1));
      sack.scale.y = 0.8;
      sack.position.set(sp[0], 0.32, sp[1]);
      g.add(sack);
    }, this);
    var granary = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.82, 1.35, 11), this._texMat('cloth', 0xa8946e, 3, 1.6, 1));
    granary.position.set(-2.45, 0.68, -0.6);
    g.add(granary);
    var granaryLid = new THREE.Mesh(new THREE.ConeGeometry(0.92, 0.5, 11), this._texMat('roof', 0xbfa678, 2.6, 1, 1));
    granaryLid.position.set(-2.45, 1.6, -0.6);
    g.add(granaryLid);
    var granarySnow = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.32, 11), this._texMat('snow', 0xf2f6f9, 2, 1, 0.88));
    granarySnow.position.set(-2.45, 1.78, -0.6);
    g.add(granarySnow);
    var driftW = new THREE.Mesh(new THREE.SphereGeometry(1.25, 11, 8), this._texMat('snow', 0xe8eef4, 2.2, 1, 0.9));
    driftW.scale.set(1.6, 0.32, 0.95);
    driftW.position.set(2.1, 0.0, 1.7);              // 背风雪堆堵墙根
    driftW.rotation.y = -0.55;
    g.add(driftW);
    if (level >= 2) {
      var lampW = new THREE.Mesh(new THREE.SphereGeometry(0.14, 9, 8),
        this._mat(0xffc06a, { emissive: 0xff8a3c, emissiveIntensity: 1.9, roughness: 0.5 }));
      lampW.scale.y = 1.18;
      lampW.position.set(1.55, 2.15, 1.65);
      g.add(lampW);
      var lampGlowW = this._glowSprite(0xffa050, 2.0, 0.38);
      lampGlowW.position.copy(lampW.position);
      g.add(lampGlowW);
    }
    return g;
  },

  _arrowTower: function (level) {
    // Open defensive platform: the automated ballista is the unmistakable focal point.
    var g = new THREE.Group();
    var wood = this._texMat('wood', 0xb98550, 1.8, 1, 0.94);
    var dark = this._texMat('woodV', 0x62412a, 0.7, 1.8, 0.95);
    var iron = this._ironMat(), ironDark = this._ironDarkMat();
    var stone = this._texMat('stone', 0x8495a7, 2.2, 1.2, 0.96);
    var brass = this._mat(0xd7a84e, { roughness: 0.48, metalness: 0.62 });
    var base = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.52, 0.48, 8), stone);
    base.position.y = 0.24; g.add(base);
    var footRing = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.42, 0.12, 8), brass);
    footRing.position.y = 0.52; g.add(footRing);
    // Four tall, slightly splayed timber legs and visible diagonal braces.
    [[-0.88, -0.82], [0.88, -0.82], [-0.88, 0.82], [0.88, 0.82]].forEach(function (c) {
      var leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.75, 0.22), dark);
      leg.position.set(c[0], 2.42, c[1]);
      leg.rotation.z = c[0] * -0.045; leg.rotation.x = c[1] * 0.045; g.add(leg);
      var collar = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.18, 0.31), brass);
      collar.position.set(c[0], 0.86, c[1]); g.add(collar);
    });
    function brace(a, b) {
      var d = new THREE.Vector3().subVectors(b, a);
      var m = new THREE.Mesh(new THREE.BoxGeometry(0.13, d.length(), 0.13), wood);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(m);
    }
    brace(new THREE.Vector3(-0.86, 0.95, 0.82), new THREE.Vector3(-0.12, 2.5, 0.82));
    brace(new THREE.Vector3(0.86, 0.95, 0.82), new THREE.Vector3(0.12, 2.5, 0.82));
    brace(new THREE.Vector3(-0.88, 0.95, -0.82), new THREE.Vector3(-0.12, 2.5, -0.82));
    brace(new THREE.Vector3(0.88, 0.95, -0.82), new THREE.Vector3(0.12, 2.5, -0.82));
    var deck = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.24, 2.65), wood);
    deck.position.y = 4.28; g.add(deck);
    var deckRim = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.1, 2.72), ironDark);
    deckRim.position.y = 4.14; g.add(deckRim);
    // Waist-high open rails with broad gaps; no roof, no hut silhouette.
    for (var i = 0; i < 4; i++) {
      var a = i * Math.PI / 2;
      var rail = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.14, 0.13), wood);
      rail.position.set(Math.sin(a) * 1.2, 4.72, Math.cos(a) * 1.2);
      rail.rotation.y = a; g.add(rail);
      for (var j = -1; j <= 1; j++) {
        var post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.16), dark);
        post.position.set(Math.sin(a) * 1.2 + Math.cos(a) * j * 0.76, 4.68,
          Math.cos(a) * 1.2 - Math.sin(a) * j * 0.76); g.add(post);
      }
    }
    // Rotating weapon mount, heavy stock, steel prod and taut bowstring.
    var mount = new THREE.Group(); mount.position.set(0, 4.55, 0.02); g.add(mount);
    var turntable = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.18, 10), ironDark);
    turntable.position.y = 0.18; mount.add(turntable);
    var pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.3, 8), brass);
    pivot.position.y = 0.42; mount.add(pivot);
    var stock = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 1.85), dark);
    stock.position.set(0, 0.56, 0.56); mount.add(stock);
    var railTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 1.65), brass);
    railTop.position.set(0, 0.7, 0.55); mount.add(railTop);
    var prod = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.16, 0.2), iron);
    prod.position.set(0, 0.57, 1.25); mount.add(prod);
    var bowLeft = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.15, 0.76), wood);
    bowLeft.position.set(-0.9, 0.59, 1.2); bowLeft.rotation.y = -0.28; mount.add(bowLeft);
    var bowRight = bowLeft.clone(); bowRight.position.x = 0.9; bowRight.rotation.y = 0.28; mount.add(bowRight);
    var stringGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.9, 0.59, 1.2), new THREE.Vector3(0, 0.59, 0.86), new THREE.Vector3(0.9, 0.59, 1.2)
    ]);
    var string = new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: 0xe4d7b9 })); mount.add(string);
    var bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 5), brass);
    bolt.rotation.x = Math.PI / 2; bolt.position.set(0, 0.68, 1.0); mount.add(bolt);
    var boltTip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 5), ironDark);
    boltTip.rotation.x = Math.PI / 2; boltTip.position.set(0, 0.68, 1.82); mount.add(boltTip);
    // Ammo rack and red watch pennant make its military purpose readable at a glance.
    var rack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.42), dark);
    rack.position.set(-1.0, 4.55, -0.68); g.add(rack);
    for (var ar = 0; ar < 5; ar++) {
      var arrow = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.76, 4), wood);
      arrow.position.set(-1.2 + ar * 0.1, 4.95, -0.7); arrow.rotation.z = 0.16; g.add(arrow);
    }
    var flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.55, 6), brass);
    flagPole.position.set(1.12, 5.12, -1.0); g.add(flagPole);
    var flag = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.045), this._texMat('cloth', 0xb84a3d, 1.4, 1, 1));
    flag.position.set(1.43, 5.45, -1.0); g.add(flag);
    if (level >= 2) {
      var upgrade = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.12, 2.76), brass);
      upgrade.position.y = 4.02; g.add(upgrade);
      for (var riv = 0; riv < 4; riv++) {
        var plate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.08), ironDark);
        plate.position.set(-1.08 + riv * 0.72, 4.78, 1.31); g.add(plate);
      }
    }
    if (level >= 3) {
      var shield = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.8), stone);
      shield.position.set(-1.28, 4.76, 0.05); g.add(shield);
    }
    if (level >= 4) {
      var crown = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.065, 6, 12), brass);
      crown.rotation.x = Math.PI / 2; crown.position.y = 5.55; g.add(crown);
    }
    return g;
  },

  // 石砌城墙：石砖墙体 + 垛口 + 墙顶积雪 + 两端火把
  _cityWall: function (level) {
    var g = new THREE.Group();
    var stone = this._texMat('stone', 0x9aa5b2, 3.2, 1.4, 0.97);
    var wall = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.0, 1.05), stone);
    wall.position.y = 1.0;
    g.add(wall);
    var walk = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.16, 1.25), this._texMat('stone', 0x7d8896, 3, 1, 0.97));
    walk.position.y = 2.05;
    g.add(walk);
    for (var i = -2; i <= 2; i++) {
      var merlon = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.62, 0.42), stone);
      merlon.position.set(i * 0.86, 2.42, 0.38);
      g.add(merlon);
      var snowCap = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.12, 0.48), this._texMat('snow', 0xe8eef2, 1, 1, 0.88));
      snowCap.position.set(i * 0.86, 2.78, 0.38);
      g.add(snowCap);
    }
    [-1.95, 1.95].forEach(function (x) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.5, 6), this._texMat('woodV', 0x8a6a48, 0.5, 1.4, 0.95));
      post.position.set(x, 2.7, 0);
      g.add(post);
      var flame = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 7),
        this._mat(0xffb45e, { emissive: 0xff8a3c, emissiveIntensity: 2.0, roughness: 0.5 }));
      flame.position.set(x, 3.55, 0);
      flame.scale.y = 1.5;
      g.add(flame);
      var flameGlow = this._glowSprite(0xffa050, 2.2, 0.4);
      flameGlow.position.copy(flame.position);
      g.add(flameGlow);
    }, this);
    // 墙外铁刺拒诡+一处垛口破损露砖+墙根背风雪堆
    for (var spk = 0; spk < 6; spk++) {
      var spikeW = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.85, 6), this._ironMat());
      spikeW.position.set(-1.75 + spk * 0.7, 0.42, 0.95);
      spikeW.rotation.x = 0.72;
      g.add(spikeW);
    }
    var brokenMerlon = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), stone);
    brokenMerlon.position.set(1.35, 0.28, 1.15);
    brokenMerlon.rotation.set(1.2, 0.6, 0);
    g.add(brokenMerlon);
    var wallDrift = new THREE.Mesh(new THREE.SphereGeometry(1.1, 11, 8), this._texMat('snow', 0xe8eef4, 2.4, 1, 0.9));
    wallDrift.scale.set(2.1, 0.3, 0.8);
    wallDrift.position.set(0.7, 0.0, -0.95);
    g.add(wallDrift);
    if (level >= 2) {
      var wallTrim = new THREE.Mesh(new THREE.BoxGeometry(4.34, 0.12, 1.3), this._ironDarkMat());
      wallTrim.position.y = 2.18;
      g.add(wallTrim);
    }
    return g;
  },

  // ---------- v10 前期建筑专属 3D 模型 ----------
  // v9 新增的 6 类设定集建筑此前在 syncBuildings 里全部兜底成 _fireEye（诡火灯塔），
  // 入城后「农田/居民房/捕兽夹/地刺/哨塔/祭塔」长得一模一样。这里逐一补建模，
  // 尺度与 _arrowTower / _cityWall 对齐，材质沿用 _texMat 缓存，避免额外贴图开销。
  _trapModel: function (level) {
    var g = new THREE.Group();
    var iron = this._ironDarkMat(), ironL = this._ironMat();
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.13, 7, 20), iron);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.14;
    g.add(ring);
    var plate = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.1, 12), this._texMat('wood', 0x8a6a48, 1.4, 1, 0.95));
    plate.position.y = 0.14; g.add(plate);
    for (var i = 0; i < 10; i++) {
      var a = i / 10 * Math.PI * 2;
      var tooth = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.46, 5), ironL);
      tooth.position.set(Math.cos(a) * 0.78, 0.38, Math.sin(a) * 0.78);
      tooth.rotation.z = -Math.cos(a) * 0.34;
      tooth.rotation.x = Math.sin(a) * 0.34;
      g.add(tooth);
    }
    var chain = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 5, 14), iron);
    chain.rotation.x = Math.PI / 2; chain.position.set(0.95, 0.1, 0.3);
    g.add(chain);
    if (level >= 2) {
      var rim = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.055, 6, 22), ironL);
      rim.rotation.x = Math.PI / 2; rim.position.y = 0.1; g.add(rim);
    }
    return g;
  },

  _farmModel: function (level) {
    var g = new THREE.Group();
    var soil = this._texMat('dirt', 0x6b5636, 2.6, 1.6, 1);
    var bed = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.26, 2.5), soil);
    bed.position.y = 0.13; g.add(bed);
    var leaf = this._mat(0x78a85c, { roughness: 0.9 });
    var stalk = this._texMat('woodV', 0x9a8258, 0.5, 1, 1);
    for (var r = 0; r < 4; r++) {
      var rz = -0.88 + r * 0.58;
      var ridge = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.16, 0.3), this._texMat('dirt', 0x554328, 2.6, 1, 1));
      ridge.position.set(0, 0.3, rz); g.add(ridge);
      for (var k = 0; k < 5; k++) {
        var mx = -1.15 + k * 0.57 + (r % 2) * 0.12;
        var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.3, 5), stalk);
        stem.position.set(mx, 0.5, rz); g.add(stem);
        var cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), leaf);
        cap.scale.y = 0.72; cap.position.set(mx, 0.69, rz); g.add(cap);
      }
    }
    [-1.65, 1.65].forEach(function (x) {
      var rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 2.6), this._texMat('wood', 0x7c5c3a, 0.6, 2, 0.95));
      rail.position.set(x, 0.4, 0); g.add(rail);
    }, this);
    if (level >= 2) {
      var scare = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.1, 5), stalk);
      scare.position.set(1.35, 0.8, -0.95); g.add(scare);
      var arms = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.07, 0.07), stalk);
      arms.position.set(1.35, 1.15, -0.95); g.add(arms);
    }
    return g;
  },

  _hutModel: function (level) {
    var g = new THREE.Group();
    var wood = this._texMat('wood', 0x9a7648, 2, 1.2, 0.95);
    var dark = this._texMat('woodV', 0x6b4a2c, 0.7, 2, 0.95);
    var stone = this._texMat('stone', 0x8b939e, 2.4, 1, 0.97);
    var base = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.3, 2.9), stone);
    base.position.y = 0.15; g.add(base);
    var walls = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.9, 2.6), wood);
    walls.position.y = 1.22; g.add(walls);
    for (var b = 0; b < 4; b++) {
      var beam = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.09, 2.68), dark);
      beam.position.y = 0.55 + b * 0.46; g.add(beam);
    }
    // 双坡茅草顶：用旋转 45° 的四棱锥近似（与 _arrowTower 顶同款材质）
    var roof = new THREE.Mesh(new THREE.ConeGeometry(2.35, 1.3, 4), this._texMat('roof', 0xc4a272, 2.6, 1.6, 1));
    roof.position.y = 2.82; roof.rotation.y = Math.PI / 4; roof.scale.z = 0.86;
    g.add(roof);
    // 门（朝营地外 +z）
    var door = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.25, 0.08), dark);
    door.position.set(0, 0.94, 1.33); g.add(door);
    var knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), this._copperMat());
    knob.position.set(0.3, 0.95, 1.39); g.add(knob);
    // 窗：夜里透出暖光（非战斗人员躲进屋）
    var winMat = this._mat(0xffc879, { emissive: 0xff9338, emissiveIntensity: 1.5, roughness: 0.6 });
    var win = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.07), winMat);
    win.position.set(-1.05, 1.4, 1.33); g.add(win);
    var winGlow = this._glowSprite(0xffb060, 2.4, 0.30);
    winGlow.position.set(-1.05, 1.4, 1.5); g.add(winGlow);
    [-0.34, 0.34].forEach(function (dx) {
      var bar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.52, 0.09), dark);
      bar.position.set(-1.05 + dx, 1.4, 1.39); g.add(bar);
    });
    var chimney = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.95, 0.38), stone);
    chimney.position.set(-0.9, 3.0, -0.6); g.add(chimney);
    if (level >= 2) {
      var lean = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.9), wood);
      lean.position.set(1.7, 0.72, -0.7); g.add(lean);
    }
    return g;
  },

  _spikeModel: function (level) {
    var g = new THREE.Group();
    var wood = this._texMat('wood', 0x6b4a2c, 2, 1, 0.96);
    var base = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.24, 1.7), wood);
    base.position.y = 0.12; g.add(base);
    var ironL = this._ironMat(), ironD = this._ironDarkMat();
    for (var i = 0; i < 7; i++) {
      var row = i % 3, h = 0.9 + row * 0.28;
      var sp = new THREE.Mesh(new THREE.ConeGeometry(0.14, h, 4), i % 2 ? ironL : ironD);
      sp.position.set(-1.4 + i * 0.47, 0.24 + h / 2, -0.55 + row * 0.53);
      sp.rotation.y = Math.PI / 4;
      sp.rotation.x = (row - 1) * 0.16;
      g.add(sp);
    }
    for (var s = -1; s <= 1; s += 2) {
      var brace = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 0.12), ironD);
      brace.position.set(0, 0.3, s * 0.78); g.add(brace);
    }
    if (level >= 2) {
      for (var q = 0; q < 3; q++) {
        var sp2 = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.75, 4), ironL);
        sp2.position.set(-0.8 + q * 0.8, 0.62, 0); g.add(sp2);
      }
    }
    return g;
  },

  _watchModel: function (level) {
    var g = new THREE.Group();
    var wood = this._texMat('wood', 0xb08a62, 1.6, 1, 0.95), dark = this._texMat('woodV', 0x7c5c3a, 0.7, 2, 0.95);
    [[-0.9, -0.7], [0.9, -0.7], [-0.9, 0.7], [0.9, 0.7]].forEach(function (c) {
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 3.1, 6), dark);
      leg.position.set(c[0], 1.55, c[1]); g.add(leg);
    });
    var deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 2.0), wood);
    deck.position.y = 3.15; g.add(deck);
    for (var i = 0; i < 4; i++) {
      var a = i * Math.PI / 2;
      var rail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.34, 0.07), wood);
      rail.position.set(Math.sin(a) * 1.05, 3.42, Math.cos(a) * 0.9);
      rail.rotation.y = a; g.add(rail);
    }
    var roof = new THREE.Mesh(new THREE.ConeGeometry(1.95, 1.05, 4), this._texMat('roof', 0xcbb083, 2.2, 1.4, 1));
    roof.position.y = 4.35; roof.rotation.y = Math.PI / 4; g.add(roof);
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.15, 5), dark);
    pole.position.set(0, 5.35, 0); g.add(pole);
    var flag = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.38, 0.03), this._texMat('cloth', 0x8a3a34, 1.2, 1, 1));
    flag.position.set(0.35, 5.66, 0); g.add(flag);
    var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 7),
      this._mat(0xffc06a, { emissive: 0xff8a3c, emissiveIntensity: 1.8, roughness: 0.5 }));
    lamp.position.set(-0.95, 3.5, 0.85); g.add(lamp);
    var lg = this._glowSprite(0xffa050, 1.7, 0.32); lg.position.copy(lamp.position); g.add(lg);
    if (level >= 2) {
      var trim = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.1, 2.08), this._ironDarkMat());
      trim.position.y = 3.03; g.add(trim);
    }
    return g;
  },

  _altarModel: function (level) {
    var g = new THREE.Group();
    var st = this._texMat('stone', 0x9aa2ac, 2.6, 1, 0.97);
    var stD = this._texMat('stone', 0x6f7883, 2.4, 1, 0.97);
    [[1.65, 1.45, 0.5], [1.3, 1.1, 0.5], [0.95, 0.8, 0.5]].forEach(function (t, i) {
      var step = new THREE.Mesh(new THREE.CylinderGeometry(t[1], t[0], t[2], 10), i === 1 ? stD : st);
      step.position.y = 0.25 + i * 0.5; g.add(step);
    });
    var basin = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.6, 0.42, 10), this._ironDarkMat());
    basin.position.y = 1.7; g.add(basin);
    var flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.95, 8),
      this._mat(0xffb45e, { emissive: 0xff7a30, emissiveIntensity: 2.2, roughness: 0.4 }));
    flame.position.y = 2.35; g.add(flame);
    var core = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 7),
      this._mat(0xa8dcff, { emissive: 0x2a7ac8, emissiveIntensity: 1.6, roughness: 0.3 }));
    core.position.y = 2.25; g.add(core);
    var glow = this._glowSprite(0xff9a48, 3.2, 0.36); glow.position.y = 2.3; g.add(glow);
    for (var i2 = 0; i2 < 6; i2++) {
      var a2 = i2 / 6 * Math.PI * 2;
      var gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0),
        this._mat(0xc22a2e, { emissive: 0x8a1418, emissiveIntensity: 1.2, roughness: 0.3 }));
      gem.position.set(Math.cos(a2) * 1.5, 0.6, Math.sin(a2) * 1.5); g.add(gem);
    }
    if (level >= 2) {
      var ring = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.045, 6, 26), this._copperMat());
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.12; g.add(ring);
    }
    return g;
  },

  // 诡火灯塔：石柱塔身 + 幽蓝灯焰晶（旋转）
  _fireEye: function (level) {
    var g = new THREE.Group();
    var base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 0.5, 9), this._texMat('stone', 0x8b939e, 3, 1, 0.95));
    base.position.y = 0.25;
    g.add(base);
    var pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.48, 1.5, 8), this._texMat('stone', 0x9aa2ac, 2, 1.6, 0.95));
    pillar.position.y = 1.2;
    g.add(pillar);
    var cry = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial({ color: 0xaadcff, emissive: 0x2a7ac8, emissiveIntensity: 1.1, roughness: 0.14, metalness: 0.12, flatShading: true })
    );
    cry.position.y = 2.35;
    cry.scale.y = 1.8;
    cry.userData.spin = true;
    g.add(cry);
    this._crystals.push(cry);
    var ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.035, 6, 28),
      new THREE.MeshBasicMaterial({ color: 0x3fa7ff, transparent: true, opacity: 0.75 })
    );
    ring.position.y = 2.35;
    ring.rotation.x = Math.PI / 2.4;
    ring.userData.spin = true;
    g.add(ring);
    this._crystals.push(ring);
    // 铜笼竖栏护晶+柱身铜箍+基座暖灯（诡火灯塔的暖色锚点）
    for (var cg = 0; cg < 4; cg++) {
      var ca3 = cg / 4 * Math.PI * 2 + Math.PI / 4;
      var cageBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.25, 6), this._copperMat());
      cageBar.position.set(Math.cos(ca3) * 0.58, 2.3, Math.sin(ca3) * 0.58);
      g.add(cageBar);
    }
    var cageTop = new THREE.Mesh(new THREE.ConeGeometry(0.72, 0.42, 8), this._copperMat());
    cageTop.position.y = 3.12;
    g.add(cageTop);
    var cageSnow = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.28, 8), this._texMat('snow', 0xf2f6f9, 1.6, 1, 0.88));
    cageSnow.position.y = 3.28;
    g.add(cageSnow);
    var pillarBand = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.04, 6, 16), this._copperMat());
    pillarBand.rotation.x = Math.PI / 2;
    pillarBand.position.y = 1.72;
    g.add(pillarBand);
    var eyeGlow = this._glowSprite(0x7ec8ff, 3.0, 0.34);
    eyeGlow.position.y = 2.35;
    g.add(eyeGlow);
    if (level >= 2) {
      var ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.03, 6, 30),
        this._basicMat(0x3fa7ff, { transparent: true, opacity: 0.55 }));
      ring2.position.y = 2.35;
      ring2.rotation.x = Math.PI / 1.7;
      ring2.userData.spin = true;
      g.add(ring2);
      this._crystals.push(ring2);
    }
    return g;
  },

  // 火脉管线：祭坛到灯塔的贴地光纹
  _fireVein: function (x, z) {
    var len = Math.hypot(x, z);
    var vein = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, len),
      new THREE.MeshBasicMaterial({
        color: 0x3fa7ff, transparent: true, opacity: 0.4,
        blending: THREE.AdditiveBlending, depthWrite: false
      })
    );
    vein.rotation.x = -Math.PI / 2;
    vein.rotation.z = Math.atan2(x, z);
    vein.position.set(x / 2, 0.05, z / 2);
    return vein;
  },

  // ---------- 输入：拖拽转视角 + WASD + 手机摇杆 ----------
  _bindInput: function (canvas) {
    var self = this;
    function isLand() {
      return !!(document.body && document.body.classList && document.body.classList.contains('css-landscape'));
    }

    // 摇杆（移动角色）：以触点相对元素中心计算；用 Pointer Capture 防止手指滑出丢事件
    var zone = document.getElementById('camp-joy');
    var knob = document.getElementById('camp-joy-knob');
    var joyActive = false, joyId = null;
    function joyMove(cx, cy) {
      if (!zone) return;
      var r = zone.getBoundingClientRect();
      var dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
      if (isLand()) { var t = dx; dx = dy; dy = -t; }
      // 画面缩小 94.5% 后屏幕位移要还原成本地像素，旋钮才跟手
      var zScale = zone.offsetWidth ? r.width / zone.offsetWidth : 1;
      if (zScale > 0 && zScale !== 1) { dx /= zScale; dy /= zScale; }
      var max = (zone.offsetWidth || r.width) / 2 - 10, len = Math.hypot(dx, dy);
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      if (knob) knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      self.joy.dx = max ? dx / max : 0;
      self.joy.dy = max ? dy / max : 0;
    }
    function joyReset() {
      if (knob) knob.style.transform = 'translate(0,0)';
      self.joy.dx = 0; self.joy.dy = 0; joyActive = false; joyId = null;
    }

    // 拖拽转视角：增量式；灵敏度较旧版提高约 2 倍，横屏旋转下换算屏幕增量
    var lookId = null, lastX = 0, lastY = 0;
    function lookDown(id, x, y) {
      if (!self.active) return;
      lookId = id; lastX = x; lastY = y;
    }
    function lookMove(id, x, y) {
      if (lookId !== id || !self.active) return;
      var dx = x - lastX, dy = y - lastY;
      lastX = x; lastY = y;
      if (isLand()) { var t = dx; dx = dy; dy = -t; }
      self.yaw -= dx * 0.0085;
      self.pitch -= dy * 0.0062;
      self.pitch = Math.max(-1.1, Math.min(1.1, self.pitch));
    }
    function lookUp(id) { if (lookId === id) lookId = null; }

    if (window.PointerEvent) {
      // 现代浏览器 / iOS 13+：Pointer Events 统一鼠标、触摸、触控笔
      canvas.addEventListener('pointerdown', function (e) { lookDown(e.pointerId, e.clientX, e.clientY); });
      canvas.addEventListener('pointermove', function (e) { lookMove(e.pointerId, e.clientX, e.clientY); });
      window.addEventListener('pointerup', function (e) { lookUp(e.pointerId); });
      window.addEventListener('pointercancel', function (e) { lookUp(e.pointerId); });
      if (zone) {
        zone.addEventListener('pointerdown', function (e) {
          e.preventDefault(); joyActive = true; joyId = e.pointerId;
          if (zone.setPointerCapture) { try { zone.setPointerCapture(e.pointerId); } catch (err) {} }
          joyMove(e.clientX, e.clientY);
        });
        zone.addEventListener('pointermove', function (e) {
          e.preventDefault();
          if (joyActive && joyId === e.pointerId) joyMove(e.clientX, e.clientY);
        });
        zone.addEventListener('pointerup', function (e) { e.preventDefault(); if (joyId === e.pointerId) joyReset(); });
        zone.addEventListener('pointercancel', function (e) { if (joyId === e.pointerId) joyReset(); });
      }
    } else {
      // 旧设备兜底：mouse + touch
      canvas.addEventListener('mousedown', function (e) { lookDown('m', e.clientX, e.clientY); });
      window.addEventListener('mousemove', function (e) { lookMove('m', e.clientX, e.clientY); });
      window.addEventListener('mouseup', function () { lookUp('m'); });
      canvas.addEventListener('touchstart', function (e) {
        if (e.touches.length) lookDown('t', e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });
      canvas.addEventListener('touchmove', function (e) {
        if (e.touches.length) lookMove('t', e.touches[0].clientX, e.touches[0].clientY);
        e.preventDefault();
      }, { passive: false });
      window.addEventListener('touchend', function () { lookUp('t'); });
      if (zone && knob) {
        zone.addEventListener('touchstart', function (e) {
          e.preventDefault(); e.stopPropagation(); joyActive = true;
          joyMove(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: false });
        zone.addEventListener('touchmove', function (e) {
          e.preventDefault(); e.stopPropagation();
          if (joyActive) joyMove(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: false });
        zone.addEventListener('touchend', function (e) { e.preventDefault(); joyReset(); }, { passive: false });
        zone.addEventListener('mousedown', function (e) { joyActive = true; joyMove(e.clientX, e.clientY); });
        window.addEventListener('mousemove', function (e) { if (joyActive) joyMove(e.clientX, e.clientY); });
        window.addEventListener('mouseup', function () { if (joyActive) joyReset(); });
      }
    }
    window.addEventListener('resize', function () { if (self.active) self.resize(); });
  },

  // ---------- 每帧更新 ----------
  // v10.5 时段光照：太阳色温/角度/强度、天空、雾、环境光随游戏时钟平滑变化
  applyDaylight: function (state) {
    if (!this.scene || !DL.Daylight || !state) return;
    var dl = DL.Daylight.forState(state);
    if (this.scene.background && this.scene.background.setHex) this.scene.background.setHex(DL.Daylight.hex(dl.bg));
    if (this.scene.fog && this.scene.fog.color) this.scene.fog.color.setHex(DL.Daylight.hex(dl.fog));
    if (this._hemi) {
      this._hemi.color.setHex(DL.Daylight.hex(dl.hemiSky));
      this._hemi.groundColor.setHex(DL.Daylight.hex(dl.hemiGnd));
      this._hemi.intensity = dl.hemiI;
    }
    if (this._amb) { this._amb.color.setHex(DL.Daylight.hex(dl.amb)); this._amb.intensity = dl.ambI; }
    if (this._moon) {
      this._moon.color.setHex(DL.Daylight.hex(dl.sun));
      this._moon.intensity = dl.sunI;
      var mins = DL.Game ? DL.Game.clockMinutes(state) : 720;
      var az = Math.PI * Math.max(0, Math.min(1, (mins - 360) / 720)); // 东→西
      this._moon.position.set(-Math.cos(az) * 42, 10 + dl.elev * 44, -18 + Math.sin(az) * 10);
    }
    this._daylightId = dl.id;
  },

  update: function (dt, keys) {
    if (!this.active || !this.built) return;
    this._time += dt;
    // 时段光照每 0.5s 跟随游戏时钟（白天在 3D 里时间也走，黄昏会真的暗下来）
    this._dlT = (this._dlT || 0) + dt;
    if (this._dlT > 0.5) { this._dlT = 0; if (DL.Game && DL.Game.state) this.applyDaylight(DL.Game.state); }
    var t = this._time;

    // 移动：WASD/方向键/摇杆，相对朝向
    var fwd = 0, strafe = 0;
    if (keys['w'] || keys['arrowup']) fwd += 1;
    if (keys['s'] || keys['arrowdown']) fwd -= 1;
    if (keys['a'] || keys['arrowleft']) strafe -= 1;
    if (keys['d'] || keys['arrowright']) strafe += 1;
    fwd += -this.joy.dy;
    strafe += this.joy.dx;
    if (this._transP !== null && this._transP !== undefined) { fwd = 0; strafe = 0; }
    var speed = 5.2;
    var sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // yaw=π 时面向 -z（篝火）：forward = (-sin? ) 用标准 FPS 公式
    var fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    var rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    var mx = (fx * fwd + rx * strafe) * speed * dt;
    var mz = (fz * fwd + rz * strafe) * speed * dt;
    this.pos.x += mx;
    this.pos.z += mz;
    // 活动范围：庇护罩内（光圈边缘即生死线，走不出罩子）
    var dist = Math.hypot(this.pos.x, this.pos.z);
    var maxR = 21.5;
    if (dist > maxR) {
      this.pos.x *= maxR / dist;
      this.pos.z *= maxR / dist;
    }
    // 不能穿过祭坛
    if (dist < 3.1 && dist > 0.001) {
      this.pos.x *= 3.1 / dist;
      this.pos.z *= 3.1 / dist;
    }
    var moving = Math.abs(fwd) + Math.abs(strafe) > 0.08;
    var bobY = moving ? Math.sin(t * 9) * 0.045 : 0;
    if (this._transP !== null && this._transP !== undefined && this._transFrom) {
      // 转场：缓动拉高到营地上空俯瞰篝火，玩家输入冻结
      var e = this._transP * this._transP * (3 - 2 * this._transP);
      var fx0 = this._transFrom.x, fz0 = this._transFrom.z;
      this.camera.position.set(
        fx0 + (fx0 * 0.25 - fx0) * e,
        1.68 + (27 - 1.68) * e,
        fz0 + (19 - fz0) * e
      );
      this.camera.lookAt(0, 1.2, 0);
    } else {
      this.camera.position.set(this.pos.x, 1.68 + bobY, this.pos.z);
      if (!this._lookVec) this._lookVec = new THREE.Vector3();
      this._lookVec.set(
        this.pos.x + fx * Math.cos(this.pitch),
        1.68 + Math.sin(this.pitch),
        this.pos.z + fz * Math.cos(this.pitch)
      );
      this.camera.lookAt(this._lookVec);
    }

    // 火焰摇曳 + 光源闪烁
    var flick = 0.88 + 0.12 * Math.sin(t * 11) + 0.06 * Math.sin(t * 23 + 1.7);
    if (this._transP) flick *= 1 + this._transP * 0.35 * Math.sin(t * 31);
    for (var i = 0; i < this._fire.children.length; i++) {
      var cone = this._fire.children[i];
      cone.scale.set(1, flick * (1 - i * 0.05), 1);
      cone.rotation.y = t * (0.7 + i * 0.35);
      cone.position.x = Math.sin(t * 3.1 + i) * 0.05;
    }
    this._fireLight.intensity = 2.6 * flick;
    // 火星上飘
    var ep = this._embers.geometry.attributes.position;
    for (var e = 0; e < ep.count; e++) {
      var y = ep.getY(e) + dt * (0.7 + (e % 5) * 0.16);
      if (y > 3.6) y = 0;
      ep.setY(e, y);
      ep.setX(e, ep.getX(e) + Math.sin(t * 2 + e) * dt * 0.12);
    }
    ep.needsUpdate = true;
    // 雪花飘落（落在罩上融化——罩内雪弱）
    var sp = this._snow.geometry.attributes.position;
    for (var s = 0; s < sp.count; s++) {
      var sy = sp.getY(s) - dt * (1.1 + (s % 4) * 0.3);
      if (sy < 0) sy = 26;
      sp.setY(s, sy);
      sp.setX(s, sp.getX(s) + Math.sin(t * 0.8 + s) * dt * 0.35);
    }
    sp.needsUpdate = true;
    // 流民 idle：呼吸起伏；守夜人绕篝火巡逻
    for (var v = 0; v < this._villagers.length; v++) {
      var vil = this._villagers[v];
      if (vil.userData.act === 'zhang') {
        var zm = vil.userData.zmode || 'rest';
        this._poseZhang(zm);            // 姿态切换（同模式内直接返回）
        if (zm === 'rest') {
          // 养伤：臀贴原木不动，只有呼吸与偶尔抬眼望火
          vil.position.set(3.24, 0, 3.48);
          vil.rotation.y = Math.atan2(-3.24, -3.48);
          vil.userData.torso.rotation.x = 0.17 + Math.sin(t * 1.35) * 0.014;
          vil.userData.headG.rotation.x = 0.14 + Math.sin(t * 0.42) * 0.07;
          vil.userData.arms.forEach(function (arm) {
            arm.rotation.x = -0.45 + Math.sin(t * 1.35) * 0.012;   // 手不离膝侧
          });
        } else {
          var zr = zm === 'guard' ? 7.4 : 5.6;
          var zsp = zm === 'guard' ? 0.14 : 0.07;
          var ga = t * zsp + (zm === 'guard' ? 0 : 2.2);
          var stride = t * (zm === 'guard' ? 5.4 : 4.8);
          vil.position.set(Math.cos(ga) * zr, Math.abs(Math.sin(stride)) * 0.045, Math.sin(ga) * zr);
          vil.rotation.y = -ga + (zm === 'guard' ? Math.PI / 2 : 0);
          vil.userData.torso.rotation.x = 0.04 + Math.sin(stride * 2) * 0.015;
          vil.userData.headG.rotation.x = 0;
          // 步态：双腿交替迈步+膝弯，靴底离地/落地有相位
          vil.userData.legs.forEach(function (leg, li3) {
            var ph3 = stride + (li3 ? Math.PI : 0);
            leg.rotation.x = Math.sin(ph3) * 0.52;
            leg.userData.knee.rotation.x = 0.08 + Math.max(0, -Math.sin(ph3)) * 0.75;
          });
          vil.userData.arms.forEach(function (arm, ai3) {
            if (zm === 'guard' && ai3 === 0) {
              // 守夜：右手虚按腰侧（随时拔刀），不摆臂
              arm.rotation.x = -0.34;
              arm.rotation.z = 0.3;
              arm.userData.elbow.rotation.x = -0.72;
            } else {
              arm.rotation.x = Math.sin(stride + (ai3 ? 0 : Math.PI)) * 0.42 - 0.05;
              arm.rotation.z = arm.userData.side * 0.16;
              arm.userData.elbow.rotation.x = -0.34;
            }
          });
        }
      } else if (vil.userData.patrol) {
        var pa = t * 0.11;
        vil.position.set(Math.cos(pa) * 8.6, Math.abs(Math.sin(t * 5.2)) * 0.05, Math.sin(pa) * 8.6);
        vil.rotation.y = -pa;
      } else if (vil.userData.act === 'walk' || vil.userData.act === 'carry') {
        var wa = t * vil.userData.sp + vil.userData.phase;
        vil.position.set(Math.cos(wa) * vil.userData.r, Math.abs(Math.sin(t * 4.6 + vil.userData.phase)) * 0.05, Math.sin(wa) * vil.userData.r);
        vil.rotation.y = -wa + (vil.userData.sp > 0 ? 0 : Math.PI);
        vil.rotation.z = Math.sin(t * 4.6 + vil.userData.phase) * 0.03;
      } else if (vil.userData.act === 'chop') {
        vil.rotation.x = Math.max(0, Math.sin(t * 2.6)) * 0.34;
        vil.position.y = Math.abs(Math.sin(t * 2.6)) * 0.03;
      } else {
        vil.position.y = (vil.userData.baseY || 0) + (vil.userData.seated ? 0 : Math.sin(t * 1.6 + vil.userData.phase) * 0.022);
        vil.rotation.z = Math.sin(t * 0.9 + vil.userData.phase) * 0.02;
      }
    }
    // 流民手臂动画：行走摆臂/劈柴挥斧/坐着取暖/守夜握矛
    for (var av = 0; av < this._villagers.length; av++) {
      var avil = this._villagers[av];
      if (!avil.userData.arms || avil.userData.act === 'zhang') continue;
      var aAct = avil.userData.act;
      var aPh = t * 4.8 + avil.userData.phase;
      avil.userData.arms.forEach(function (arm, ai) {
        var sd2 = arm.userData.side;
        if (aAct === 'chop') {
          var chopPh = Math.max(0, Math.sin(t * 2.6));
          arm.rotation.x = -0.4 - chopPh * 1.15;
          arm.userData.elbow.rotation.x = -0.25 - chopPh * 0.5;
        } else if (aAct === 'carry') {
          arm.rotation.x = -0.62;                    // 双手托柴下沿
          arm.userData.elbow.rotation.x = -0.75;
          arm.rotation.z = sd2 * -0.14;
          return;
        } else if (aAct === 'smith') {
          if (ai === 1) {                            // 右手抡锤敲打
            var tap = Math.max(0, Math.sin(t * 3.4));
            arm.rotation.x = -0.55 - tap * 0.55;
            arm.userData.elbow.rotation.x = -0.35 - tap * 0.4;
          } else {                                   // 左手按住工件
            arm.rotation.x = -0.72;
            arm.userData.elbow.rotation.x = -0.4;
          }
        } else if (avil.userData.spear && ai === 1) {
          arm.rotation.x = -0.22;                    // 右手握矛杆（与矛位对齐）
          arm.rotation.z = 0.14;
          arm.userData.elbow.rotation.x = -0.42;
          return;
        } else if (avil.userData.patrol) {
          arm.rotation.x = Math.sin(aPh + (ai ? Math.PI : 0)) * 0.42 - 0.12;
          arm.userData.elbow.rotation.x = -0.4;
        } else if (aAct === 'walk') {
          arm.rotation.x = Math.sin(aPh + (ai ? Math.PI : 0)) * 0.5;
          arm.userData.elbow.rotation.x = -0.35;
        } else if (avil.userData.seated) {
          arm.rotation.x = -0.62 + Math.sin(t * 1.7 + avil.userData.phase + ai) * 0.12;
          arm.userData.elbow.rotation.x = -0.85 + Math.sin(t * 2.3 + ai * 2) * 0.14;
        } else {
          arm.rotation.x = -0.08 + Math.sin(t * 1.5 + avil.userData.phase + ai * 2) * 0.09;
          arm.userData.elbow.rotation.x = -0.32;
        }
        arm.rotation.z = sd2 * (avil.userData.seated ? 0.42 : 0.2);
      });
    }
    // 名牌距离淡出（太近太远都淡，10 米内最清晰）
    for (var np = 0; np < this._villagers.length; np++) {
      var pv = this._villagers[np], plate = pv.userData.plate;
      if (!plate) continue;
      var pd = Math.hypot(pv.position.x - this.pos.x, pv.position.z - this.pos.z);
      plate.material.opacity = pd < 2.2 ? Math.max(0, (pd - 1.2) / 1) : (pd > 17 ? Math.max(0, 1 - (pd - 17) / 6) : 1);
      plate.visible = plate.material.opacity > 0.02;
    }
    // 阵晶旋转
    for (var c = 0; c < this._crystals.length; c++) {
      if (this._crystals[c].userData.spin) {
        this._crystals[c].rotation.y += dt * 1.6;
      }
    }
    // 罩外诡物绕罩徘徊（v21 六类：步态/蠕动/悬浮/巡视各自 tick）
    this._updateMonsters3D(t, dt);
    // 旗帜飘动 / 晾衣摆动 / 灯笼摇曳 / 烟柱上飘
    if (this._flags) for (var fi = 0; fi < this._flags.length; fi++) {
      var fl = this._flags[fi];
      fl.rotation.y = Math.sin(t * 2.2 + fl.userData.phase) * 0.38;
      fl.scale.x = 1 + Math.sin(t * 3.4 + fl.userData.phase) * 0.07;
    }
    if (this._vane) {
      // 风标：箭头在西北来风方向小幅摆动，布带波浪飘向东南
      this._vane.rotation.y = -0.78 + Math.sin(t * 0.9) * 0.16 + Math.sin(t * 2.7) * 0.045;
      if (this._vaneStreamer) {
        this._vaneStreamer.rotation.y = Math.sin(t * 5.2) * 0.34;
        this._vaneStreamer.rotation.z = Math.sin(t * 3.9 + 1) * 0.14;
      }
    }
    if (this._cloths) for (var ci2 = 0; ci2 < this._cloths.length; ci2++) {
      this._cloths[ci2].rotation.x = Math.sin(t * 1.8 + ci2 * 1.4) * 0.22;
    }
    if (this._lanterns) for (var li2 = 0; li2 < this._lanterns.length; li2++) {
      var ln = this._lanterns[li2];
      ln.position.x += Math.sin(t * 1.6 + ln.userData.phase) * dt * 0.05;
      ln.material.color.setHex(Math.sin(t * 7 + ln.userData.phase) > -0.6 ? 0xffb45e : 0xff9a4a);
    }
    if (this._smoke) for (var sm = 0; sm < this._smoke.length; sm++) {
      var puff2 = this._smoke[sm];
      var prog = (t * 0.09 + puff2.userData.phase) % 1;
      puff2.position.set(Math.sin(prog * 5 + sm) * 0.7 + prog * 2.4, 2.6 + prog * 7.5, Math.cos(prog * 4) * 0.5);
      var ps = 0.6 + prog * 2.6;
      puff2.scale.set(ps, ps * 0.75, ps);
      puff2.material.opacity = 0.15 * (1 - prog);
    }
    // 穹顶呼吸 + 菲涅尔流光计时
    if (this._dome.material.uniforms) {
      this._dome.material.uniforms.uTime.value = t;
      this._dome.material.uniforms.uStrength.value = 0.92 + 0.16 * Math.sin(t * 1.8);
    } else {
      this._dome.material.opacity = 0.09 + 0.025 * Math.sin(t * 1.8);
    }
    if (this._fireGlow) {
      var gs = 7.5 * (0.92 + 0.14 * flick);
      this._fireGlow.scale.set(gs, gs, 1);
      this._fireGlow.material.opacity = 0.42 + 0.16 * flick;
    }
    if (this._stars) this._stars.material.opacity = 0.78 + 0.18 * Math.sin(t * 1.3);
    // 地面雾漂移（罩外黑雾贴地流动）
    if (this._mist) for (var mi = 0; mi < this._mist.length; mi++) {
      var mp = this._mist[mi];
      mp.position.x += Math.sin(t * 0.07 + mp.userData.phase) * dt * 0.55;
      mp.position.z += Math.cos(t * 0.05 + mp.userData.phase) * dt * 0.4;
      mp.material.opacity = mp.userData.baseO * (0.75 + 0.25 * Math.sin(t * 0.24 + mp.userData.phase));
    }
    this._domeWire.rotation.y = t * 0.014;
    if (this._runeRing) this._runeRing.rotation.y = t * 0.05;

    // 终极画质：辉光后处理合成（失败降级直出）
    if (this._composer && this._bloomPass && this._bloomPass.enabled) {
      try { this._composer.render(dt); } catch (e) { this._composer = null; this.renderer.render(this.scene, this.camera); }
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
};
