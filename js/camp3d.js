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
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  },

  // 建筑同步签名（纯函数，可单测）：类型+槽位排序拼接
  buildingSignature: function (state) {
    return state.buildings.map(function (b) { return b.type + '@' + b.slot; }).sort().join(',');
  },

  // 进入营地（白天）：构建/同步场景，显示 3D 层
  enter: function (state) {
    if (!this.available()) return false;
    if (!this.built) this._build();
    this.active = true;
    this.pos = { x: 4.6, z: 15.2 };   // 南门内侧偏东，避开正南槽位建筑
    this.yaw = 0.29;               // 面向篝火（祭坛在营地中央）
    this.pitch = -0.04;
    this.syncBuildings(state);
    this._syncDome(state);
    this._syncPopulation(state);
    this.resize();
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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  },

  // ---------- 场景构建（只建一次） ----------
  _mat: function (color, opts) {
    var o = { color: color, roughness: 0.92, metalness: 0.02 };
    if (opts) for (var k in opts) o[k] = opts[k];
    return new THREE.MeshStandardMaterial(o);
  },

  // 程序化材质纹理（木纹/石墙/茅草/帆布/雪地）：256px canvas，带 bump 凹凸感
  _texCache: {},
  _procTex: function (kind) {
    if (this._texCache[kind]) return this._texCache[kind];
    var c = document.createElement('canvas'); c.width = c.height = 256;
    var x = c.getContext('2d'), i, j;
    function rnd(n) { var v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
    if (kind === 'wood') {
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
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    this._texCache[kind] = tex;
    return tex;
  },
  // 带纹理+bump 的 PBR 材质（同纹理克隆设 repeat，避免互相污染）
  _matCache: {},
  _texMat: function (kind, color, rx, ry, rough, metal) {
    var key = kind + '|' + color + '|' + rx + '|' + ry + '|' + rough + '|' + metal;
    if (this._matCache[key]) return this._matCache[key];
    var tex = this._procTex(kind).clone();
    tex.needsUpdate = true;
    tex.repeat.set(rx || 1, ry || 1);
    var mat = new THREE.MeshStandardMaterial({
      map: tex, bumpMap: tex, bumpScale: 0.55,
      color: color === undefined ? 0xffffff : color,
      roughness: rough === undefined ? 0.92 : rough,
      metalness: metal || 0.02
    });
    this._matCache[key] = mat;
    return mat;
  },
  // 径向辉光精灵（灯笼/火焰/窗光的空气感）
  _glowSprite: function (color, scale, opacity) {
    if (!this._glowTex) {
      var c = document.createElement('canvas'); c.width = c.height = 128;
      var x = c.getContext('2d');
      var g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.28, 'rgba(255,255,255,0.42)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      this._glowTex = new THREE.CanvasTexture(c);
    }
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this._glowTex, color: color, transparent: true,
      opacity: opacity === undefined ? 0.5 : opacity,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sp.scale.set(scale, scale, 1);
    return sp;
  },

  _build: function () {
    var self = this;
    var canvas = document.getElementById('camp3d');
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // 电影级色调：sRGB 输出 + ACES 胶片曲线，火光高光不死白、暗部有层次
    if (THREE.sRGBEncoding !== undefined) this.renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping !== undefined) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.18;
    }
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1220);          // 墨夜蓝
    this.scene.fog = new THREE.FogExp2(0x141c2a, 0.016);
    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.1, 300);

    // 灯光：冷月光 + 篝火暖光（唯一暖光源）
    this.scene.add(new THREE.HemisphereLight(0x8fa8c8, 0x2a2118, 0.85)); // 天光蓝/地光褐
    this.scene.add(new THREE.AmbientLight(0x46587a, 0.42));
    var moon = new THREE.DirectionalLight(0xaac4e8, 0.95);
    moon.position.set(-30, 42, -18);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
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
    this._buildAltar();
    this._buildHuts();
    this._buildFence();
    this._buildVillagers();
    this._buildDome();
    this._buildSnow();
    this._buildMountains();
    this._buildProps();
    // 阴影：营地内实体投射、地面接收（名牌/粒子/穹顶不参与）
    this.scene.traverse(function (o) {
      if (o.isMesh && o.material && !o.material.transparent && !o.material.isShaderMaterial) {
        var wp = new THREE.Vector3(); o.getWorldPosition(wp);
        var br = o.geometry && o.geometry.boundingSphere ? o.geometry.boundingSphere.radius : 0;
        if (!br && o.geometry && o.geometry.computeBoundingSphere) { o.geometry.computeBoundingSphere(); br = o.geometry.boundingSphere.radius; }
        if (Math.hypot(wp.x, wp.z) < 30 && br < 30) { o.castShadow = true; o.receiveShadow = true; }
      }
    });
    this._buildGroup = new THREE.Group();
    this.scene.add(this._buildGroup);
    this._bindInput(canvas);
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
    c.width = c.height = 512;
    var x = c.getContext('2d');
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
    // 火星粒子
    var en = 130, epos = new Float32Array(en * 3);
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
    this.scene.add(this._hut(-8.5, -7.5, 0.7, 1));
    this.scene.add(this._hut(8.8, -6.8, -0.75, 0.92));
    this.scene.add(this._hut(-10.5, 3.5, 1.85, 0.85));
    this.scene.add(this._hut(10.8, 4.2, -1.9, 0.8));
    // 粮仓小棚 + 水缸
    var shed = this._hut(5.5, 10.5, Math.PI + 0.4, 0.66);
    this.scene.add(shed);
    var vat = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 0.9, 10), this._mat(0x54402c));
    vat.position.set(-4.6, 0.45, 6.8);
    this.scene.add(vat);
    // 更多木屋（大小朝向各异，围成营地建筑群）
    this.scene.add(this._hut(-6.5, -11.5, 0.25, 0.78));
    this.scene.add(this._hut(3.5, -12.5, -0.15, 0.88));
    this.scene.add(this._hut(13.5, -2.5, -1.35, 0.72));
    this.scene.add(this._hut(-13.8, -3.5, 1.45, 0.7));
    this.scene.add(this._hut(-7.5, 11.8, 2.7, 0.68));
    // 帐篷群（流民临时栖身，帆布+木杆+暖光口）
    var tents = [[6.8, 7.8, 2.4, 1], [-5.8, 8.6, -2.2, 0.9], [11.5, 9.5, 2.9, 0.82], [-12.5, 7.5, -1.1, 0.86], [0.5, -9.8, 0.1, 0.75]];
    for (var ti = 0; ti < tents.length; ti++) this.scene.add(this._tent(tents[ti][0], tents[ti][1], tents[ti][2], tents[ti][3]));
  },

  _tent: function (x, z, rotY, scale) {
    var g = new THREE.Group();
    var canvasMat = this._texMat('cloth', 0xcbbda2, 3, 1.6, 1);
    var body = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.2, 8), canvasMat);
    body.position.y = 1.1; g.add(body);
    var skirt = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 2.0, 0.35, 8), this._texMat('cloth', 0xa08c6e, 3, 0.5, 1));
    skirt.position.y = 0.18; g.add(skirt);
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 5), this._mat(0x4a3421));
    pole.position.y = 2.55; g.add(pole);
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
    for (i = 0; i < 13; i++) {
      var slab = new THREE.Mesh(new THREE.CylinderGeometry(0.62 + (i % 3) * 0.1, 0.7, 0.09, 7), stoneMat);
      slab.position.set(Math.sin(i * 1.7) * 0.35, 0.05, 16.5 - i * 1.05);
      slab.rotation.y = i * 0.8;
      this.scene.add(slab);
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

  _buildFence: function () {
    var postMat = this._texMat('wood', 0x8a6a48, 0.6, 1.4, 0.95);
    var R = 17.5, i, a;
    for (i = 0; i < 64; i++) {
      a = i / 64 * Math.PI * 2;
      if (Math.abs(a - Math.PI / 2) < 0.075) continue;      // 南门
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.35, 5), postMat);
      post.position.set(Math.cos(a) * R, 0.62, Math.sin(a) * R);
      post.rotation.z = Math.sin(i * 7.3) * 0.05;
      this.scene.add(post);
    }
    // 横杆两圈（分段近似圆环）
    for (var ring = 0; ring < 2; ring++) {
      var rail = new THREE.Mesh(
        new THREE.TorusGeometry(R, 0.035, 5, 72),
        postMat
      );
      rail.rotation.x = Math.PI / 2;
      rail.position.y = 0.55 + ring * 0.5;
      this.scene.add(rail);
    }
    // 南门牌楼（两柱一梁，挂灯笼）
    var gateMat = this._texMat('wood', 0x7c5c3a, 1.4, 1.4, 0.94);
    [-1.5, 1.5].forEach(function (gx) {
      var pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 3.1, 7), gateMat);
      pillar.position.set(gx, 1.55, R);
      this.scene.add(pillar);
    }, this);
    var lintel = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.22, 0.3), gateMat);
    lintel.position.set(0, 3.05, R);
    this.scene.add(lintel);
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
  _villager: function (robeColor, scale, seated, variant) {
    var g = new THREE.Group();
    var v = variant === undefined ? Math.floor(Math.random() * 8) : variant;
    var robeH = seated ? 0.85 : 1.22;
    var baseY = seated ? 0.3 : 0;
    var cloth = this._texMat('cloth', robeColor, 2, 1.4, 1);
    var darkCloth = this._mat(new THREE.Color(robeColor).multiplyScalar(0.62).getHex());
    // 袍身（上窄下宽）+ 下摆褶皱锥
    var robe = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, robeH, 11), cloth);
    robe.position.y = robeH / 2 + baseY;
    g.add(robe);
    for (var fold = 0; fold < 7; fold++) {
      var fa = fold / 7 * Math.PI * 2;
      var pleat = new THREE.Mesh(new THREE.ConeGeometry(0.09, robeH * 0.72, 4), darkCloth);
      pleat.position.set(Math.cos(fa) * 0.31, robeH * 0.36 + baseY, Math.sin(fa) * 0.31);
      pleat.rotation.x = Math.PI;
      pleat.rotation.z = Math.cos(fa) * 0.16;
      g.add(pleat);
    }
    // 胸肩 + 交领
    var chest = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 9), cloth);
    chest.scale.set(1.12, 0.82, 0.92);
    chest.position.y = robeH + baseY - 0.04;
    g.add(chest);
    [-1, 1].forEach(function (sd) {
      var collar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.03), this._mat(0xe8dcc2));
      collar.position.set(sd * 0.09, robeH + baseY - 0.1, 0.235);
      collar.rotation.z = sd * 0.55;
      g.add(collar);
    }, this);
    // 腰带 + 铜扣 + 绳结
    var belt = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.315, 0.13, 11), this._mat(0x3a2c1c));
    belt.position.y = robeH * 0.6 + baseY;
    g.add(belt);
    var buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xc9973f, roughness: 0.35, metalness: 0.85 }));
    buckle.position.set(0, robeH * 0.6 + baseY, 0.31);
    g.add(buckle);
    // 双臂：肩关节组（上臂+前臂+手），动画摆动
    g.userData.arms = [];
    [-1, 1].forEach(function (sd) {
      var shoulder = new THREE.Group();
      shoulder.position.set(sd * 0.3, robeH + baseY - 0.02, 0.02);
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
      var cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.1, 7), this._mat(0xe8dcc2));
      cuff.position.y = -0.32;
      elbow.add(cuff);
      var hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 7),
        this._mat([0xe0b48c, 0xc98f5f, 0xeec39b, 0xd9a878][v % 4], { roughness: 0.62 }));
      hand.position.y = -0.42;
      elbow.add(hand);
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
      [-1, 1].forEach(function (sd) {
        var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.62, 7), darkCloth);
        leg.position.set(sd * 0.26, 0.34, 0.24);
        leg.rotation.z = Math.PI / 2.25;
        leg.rotation.y = sd * 0.5;
        g.add(leg);
      }, this);
    }
    // 头：脸/耳/鼻/眼 + 发型变体
    var headY = robeH + baseY + 0.3;
    var skinMat = this._mat([0xe0b48c, 0xc98f5f, 0xeec39b, 0xd9a878][v % 4], { roughness: 0.62 });
    var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 8), skinMat);
    neck.position.y = headY - 0.22;
    g.add(neck);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.215, 16, 13), skinMat);
    head.scale.set(0.92, 1.06, 0.98);
    head.position.y = headY;
    g.add(head);
    [-1, 1].forEach(function (sd) {
      var ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 6), skinMat);
      ear.position.set(sd * 0.2, headY, 0);
      g.add(ear);
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 5),
        new THREE.MeshBasicMaterial({ color: 0x1c130c }));
      eye.position.set(sd * 0.075, headY + 0.03, 0.2);
      g.add(eye);
      var brow = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.02), this._mat(0x241a12));
      brow.position.set(sd * 0.078, headY + 0.105, 0.205);
      brow.rotation.z = -sd * 0.18;
      g.add(brow);
    }, this);
    var nose = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.11, 6), skinMat);
    nose.position.set(0, headY - 0.03, 0.22);
    nose.rotation.x = Math.PI / 2.2;
    g.add(nose);
    var hairCols = [0x5a4632, 0x8a8a86, 0x1c1611, 0x2a2018, 0x1c1611, 0x3a2c1e, 0x16110d, 0x6e5a44];
    var hairMat = this._mat(hairCols[v % 8], { roughness: 0.85 });
    if (v === 0) { // 头巾（织补婆婆）
      var scarf = new THREE.Mesh(new THREE.SphereGeometry(0.245, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        this._texMat('cloth', 0xa83a44, 1.6, 1, 1));
      scarf.position.y = headY + 0.035;
      g.add(scarf);
      var knot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 7), this._mat(0xa83a44));
      knot.position.set(-0.21, headY + 0.06, 0.05);
      g.add(knot);
    } else if (v === 5) { // 斗笠
      var cap = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
      cap.position.y = headY + 0.03;
      g.add(cap);
      var brim = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.16, 14, 1, true),
        this._texMat('roof', 0xcbb083, 2.2, 1, 1));
      brim.position.y = headY + 0.17;
      g.add(brim);
    } else {
      var cap2 = new THREE.Mesh(new THREE.SphereGeometry(0.232, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
      cap2.position.set(0, headY + 0.035, -0.018);
      g.add(cap2);
      if (v === 2) { // 小孩呆毛
        var tuft = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.22, 6), hairMat);
        tuft.position.set(0.05, headY + 0.32, 0);
        tuft.rotation.z = -0.5;
        g.add(tuft);
      } else {
        var bun = new THREE.Mesh(new THREE.SphereGeometry(0.105, 9, 8), hairMat);
        bun.position.set(0, headY + 0.27, -0.07);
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
      beard.position.set(0, headY - 0.34, 0.13);
      beard.rotation.x = Math.PI;
      g.add(beard);
    }
    if (v === 3) { // 额头绷带（伤员）
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.228, 0.228, 0.11, 14, 1, true), this._mat(0xece4d2));
      band.position.y = headY + 0.1;
      band.rotation.z = 0.1;
      g.add(band);
    }
    g.scale.setScalar(scale || 1);
    g.userData.phase = Math.random() * 6.28;
    g.userData.seated = !!seated;
    g.userData.variant = v;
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
      v.visible = day >= (v.userData.minDay || 1);
    }
  },

  _buildVillagers: function () {
    this._villagers = [];
    // 副手张西号（专属模型）：灰袍/短须/绷带斜挎/长刀，体型放大一眼认出
    var zhang = this._villager(0x4a4e55, 1.18, false, 4);
    zhang.position.set(3.3, 0, 3.1);
    zhang.lookAt(0, 0, 0);
    var sash = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 0.5), this._mat(0xece4d2));
    sash.position.set(0, 1.02, 0.1); sash.rotation.z = 0.62;
    zhang.add(sash);
    var beard = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 8), this._mat(0x241c14));
    beard.position.set(0, 1.34, 0.15); beard.rotation.x = Math.PI;
    zhang.add(beard);
    var blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.25, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xd6dee6, roughness: 0.2, metalness: 0.92 }));
    blade.position.set(0.48, 1.0, 0.22); blade.rotation.z = -0.5;
    zhang.add(blade);
    var guard2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), this._mat(0x43301e));
    guard2.position.set(0.36, 0.52, 0.22);
    zhang.add(guard2);
    [-1, 1].forEach(function (sd) {
      var pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 7), this._mat(0x3c4149, { roughness: 0.45, metalness: 0.65 }));
      pauldron.scale.set(1, 0.72, 1);
      pauldron.position.set(sd * 0.32, 1.24, 0.02);
      zhang.add(pauldron);
    }, this);
    var scabbard = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.95, 0.16), this._mat(0x33241a));
    scabbard.position.set(-0.34, 0.62, 0.08);
    scabbard.rotation.z = 0.42;
    zhang.add(scabbard);
    // 养伤原木座（第1-2天坐火边）
    var logSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.5, 9), this._texMat('wood', 0x8a6a48, 1.4, 0.6, 0.95));
    logSeat.rotation.z = Math.PI / 2;
    logSeat.position.set(3.3, 0.24, 3.55);
    this.scene.add(logSeat);
    this._zhangLog = logSeat;
    zhang.userData.minDay = 1;
    zhang.userData.act = 'zhang';
    this._attachPlate(zhang, '副手', 1.18, false, '张西号');
    this.scene.add(zhang);
    this._villagers.push(zhang);
    this._zhang = zhang;
    // 围火而坐：老妇（旧橙袍）、老者、孩子——弱者是情绪锚点
    var seated = [
      { c: 0xc96a2b, a: 0.5, s: 0.96, role: '流民 · 织补婆婆', minDay: 2 },
      { c: 0x4a5a6e, a: 2.05, s: 1.0, role: '流民 · 老账房', minDay: 2 },
      { c: 0x7a6a4a, a: 3.6, s: 0.62, role: '流民 · 小孩', minDay: 3 },
      { c: 0x5c4a3a, a: 5.15, s: 0.9, role: '流民 · 伤员', minDay: 3 }
    ];
    var i, v;
    for (i = 0; i < seated.length; i++) {
      v = this._villager(seated[i].c, seated[i].s, true, i);
      v.position.set(Math.cos(seated[i].a) * 3.6, 0.3, Math.sin(seated[i].a) * 3.6);
      v.lookAt(0, 0.3, 0);
      v.userData.minDay = seated[i].minDay;
      this._attachPlate(v, seated[i].role, seated[i].s, true);
      this.scene.add(v);
      this._villagers.push(v);
    }
    // 站立：守夜人（持矛巡逻）、匠人（木屋旁）
    var guard = this._villager(0x2c3e5c, 1.05, false, 5);
    var spear = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 5), this._mat(0x4a3421));
    spear.position.set(0.42, 1.15, 0.1);
    guard.add(spear);
    var tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.34, 6), new THREE.MeshStandardMaterial({ color: 0xd2dce4, roughness: 0.2, metalness: 0.92 }));
    tip.position.set(0.42, 2.45, 0.1);
    guard.add(tip);
    guard.userData.patrol = true;
    guard.userData.minDay = 3;
    this._attachPlate(guard, '守夜人', 1.05, false);
    this.scene.add(guard);
    this._villagers.push(guard);
    var smith = this._villager(0x6e4a2f, 1.0, false, 7);
    smith.userData.minDay = 4;
    smith.position.set(-6.2, 0, -4.6);
    smith.lookAt(0, 0, 0);
    this._attachPlate(smith, '匠人', 1.0, false);
    this.scene.add(smith);
    this._villagers.push(smith);
    // 更多流民：搬柴 / 劈柴 / 汲水 / 巡营 / 守门 / 织补（动作各异）
    var extras = [
      { c: 0x6e5a3a, role: '流民 · 搬柴', act: 'carry', r: 6.4, sp: 0.16, minDay: 2 },
      { c: 0x4a4e3a, role: '流民 · 劈柴', act: 'chop', x: -7.6, z: 0.35, minDay: 3 },
      { c: 0x5a4a6e, role: '流民 · 汲水', act: 'stand', x: 6.1, z: 3.4, minDay: 4 },
      { c: 0x3a4a5c, role: '巡营人', act: 'walk', r: 13.5, sp: -0.07, minDay: 4 },
      { c: 0x2c3e5c, role: '守门人', act: 'stand', x: 1.9, z: 16.2, minDay: 5 },
      { c: 0x7a5a4a, role: '流民 · 织补', act: 'seated2', x: 5.6, z: -3.4, minDay: 5 }
    ];
    for (var ei = 0; ei < extras.length; ei++) {
      var ex = extras[ei];
      var ev = this._villager(ex.c, 0.94 + (ei % 3) * 0.05, ex.act === 'seated2', (ei + 4) % 8);
      ev.userData.act = ex.act; ev.userData.r = ex.r; ev.userData.sp = ex.sp; ev.userData.minDay = ex.minDay;
      if (ex.x !== undefined) { ev.position.set(ex.x, ex.act === 'seated2' ? 0.3 : 0, ex.z); ev.lookAt(0, ev.position.y, 0); }
      if (ex.act === 'carry') {
        var bundle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.95, 7), this._mat(0x4a3018));
        bundle.position.set(0, 1.05, 0.38); bundle.rotation.z = Math.PI / 2;
        ev.add(bundle);
      }
      if (ex.act === 'chop') {
        var axe = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 5), this._mat(0x4a3421));
        axe.position.set(0.3, 1.15, 0.25); axe.rotation.x = -0.7;
        ev.add(axe);
      }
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
          uColor: { value: new THREE.Color(0x6fc4ff) },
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
        new THREE.MeshBasicMaterial({ color: 0x6fc4ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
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
      if (this._dome.material.uniforms) this._dome.material.uniforms.uColor.value.setHex(0x6fc4ff);
      else this._dome.material.color.setHex(0x9fd4ff);
      this._domeWire.material.color.setHex(0x3fa7ff);
      this._dome.scale.setScalar(1);
      this._domeWire.scale.setScalar(1);
    }
  },

  _buildSnow: function () {
    var n = 700, pos = new Float32Array(n * 3);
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
    var fur = new THREE.MeshStandardMaterial({ color: king ? 0x2a2133 : 0x2e343e, roughness: 0.92, flatShading: true });
    var furDk = new THREE.MeshStandardMaterial({ color: 0x171b22, roughness: 0.95, flatShading: true });
    var bone = new THREE.MeshStandardMaterial({ color: 0xd9cfb4, roughness: 0.72, flatShading: true });
    var boneDk = new THREE.MeshStandardMaterial({ color: 0xa89a7c, roughness: 0.8, flatShading: true });
    var glowRed = new THREE.MeshBasicMaterial({ color: 0xff4636 });
    // 躯干 + 胸腔 + 臀
    var body = new THREE.Mesh(new THREE.SphereGeometry(1.05, 14, 11), fur);
    body.scale.set(1.65, 0.92, 0.86);
    body.position.y = 1.42;
    g.add(body);
    var chest = new THREE.Mesh(new THREE.SphereGeometry(0.82, 12, 10), fur);
    chest.scale.set(1.05, 1.02, 0.98);
    chest.position.set(1.05, 1.46, 0);
    g.add(chest);
    var hips = new THREE.Mesh(new THREE.SphereGeometry(0.78, 12, 10), furDk);
    hips.scale.set(1.05, 0.95, 0.92);
    hips.position.set(-1.15, 1.44, 0);
    g.add(hips);
    // 背甲分片 + 红裂纹发光条
    for (var plate = 0; plate < 4; plate++) {
      var px = 0.78 - plate * 0.62;
      var shell = new THREE.Mesh(new THREE.SphereGeometry(0.72 - plate * 0.05, 11, 8),
        new THREE.MeshStandardMaterial({ color: plate % 2 ? 0x1c212b : 0x2c333f, roughness: 0.55, metalness: 0.28, flatShading: true }));
      shell.scale.set(0.52, 0.78, 1.02);
      shell.position.set(px, 1.78, 0);
      g.add(shell);
      var crack = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.9), glowRed);
      crack.position.set(px, 1.92, 0);
      crack.rotation.z = 0.35;
      g.add(crack);
    }
    // 背脊骨刺双列
    var spikes = king ? 7 : 5;
    for (var sk = 0; sk < spikes; sk++) {
      [-1, 1].forEach(function (sd) {
        var spike = new THREE.Mesh(new THREE.ConeGeometry(0.13, king ? 0.85 : 0.6, 6), sk % 2 ? boneDk : bone);
        spike.position.set(0.95 - sk * 0.42, 2.28, sd * 0.3);
        spike.rotation.z = 0.5;
        spike.rotation.x = sd * 0.42;
        g.add(spike);
      });
    }
    // 肋骨外露（胸侧骨弧）
    [-1, 1].forEach(function (sd) {
      for (var rib = 0; rib < 3; rib++) {
        var ribM = new THREE.Mesh(new THREE.TorusGeometry(0.62 - rib * 0.05, 0.045, 6, 12, Math.PI * 1.15), bone);
        ribM.position.set(0.72 - rib * 0.34, 1.42, sd * 0.72);
        ribM.rotation.y = Math.PI / 2;
        ribM.rotation.z = Math.PI * 0.92;
        g.add(ribM);
      }
    });
    // 锁链项圈
    var collar = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.09, 8, 18),
      new THREE.MeshStandardMaterial({ color: king ? 0xc9973f : 0x78828e, roughness: 0.32, metalness: 0.9 }));
    collar.position.set(1.62, 1.62, 0);
    collar.rotation.y = Math.PI / 2;
    g.add(collar);
    for (var lk = 0; lk < 8; lk++) {
      var la = lk / 8 * Math.PI * 2;
      var link = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 6, 10), collar.material);
      link.position.set(1.62, 1.62 + Math.cos(la) * 0.68, Math.sin(la) * 0.68);
      link.rotation.x = la;
      g.add(link);
    }
    // 头组（可摆动）：骨面具/长吻/下颌/獠牙/立耳/红眼
    var head = new THREE.Group();
    head.position.set(2.05, 1.78, 0);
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
      new THREE.MeshStandardMaterial({ color: 0x0d0a10, roughness: 0.35 }));
    nose.position.set(1.24, -0.08, 0);
    head.add(nose);
    var jaw = new THREE.Group();
    jaw.position.set(0.28, -0.34, 0);
    var jawMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 0.92, 8),
      new THREE.MeshStandardMaterial({ color: 0x3d2028, roughness: 0.85, flatShading: true }));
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
        new THREE.MeshStandardMaterial({ color: 0x8e2f2c, roughness: 0.8 }));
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
      var eyeGlow = this._glowSprite(0xff4636, 0.85, 0.55);
      eyeGlow.position.copy(eye.position);
      head.add(eyeGlow);
      if (king) {
        var horn = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.05, 7), bone);
        horn.position.set(-0.42, 0.78, sd * 0.46);
        horn.rotation.z = 0.85;
        horn.rotation.x = sd * 0.55;
        head.add(horn);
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
    [[1.02, -0.52], [1.02, 0.52], [-1.18, -0.52], [-1.18, 0.52]].forEach(function (lp, idx) {
      var hip = new THREE.Group();
      hip.position.set(lp[0], 1.28, lp[1]);
      var thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.15, 0.78, 8), idx % 2 ? fur : furDk);
      thigh.position.y = -0.36;
      hip.add(thigh);
      var knee = new THREE.Group();
      knee.position.y = -0.74;
      var shin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.72, 7), furDk);
      shin.position.y = -0.33;
      knee.add(shin);
      if (idx < 2) {
        var bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.34, 8), boneDk);
        bracer.position.y = -0.3;
        knee.add(bracer);
      }
      for (var toe = -1; toe <= 1; toe++) {
        var claw = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34, 6), bone);
        claw.position.set(0.2, -0.72, toe * 0.13);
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
    var tailParent = g, tailX = -1.85, tailY = 1.72;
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
      var crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0),
        new THREE.MeshStandardMaterial({ color: 0xff5a44, emissive: 0xb3232a, emissiveIntensity: 1.5, roughness: 0.15, flatShading: true }));
      crystal.scale.y = 1.6;
      crystal.position.set(1.78, 1.28, 0);
      g.add(crystal);
      var cGlow = this._glowSprite(0xff4636, 1.7, 0.5);
      cGlow.position.copy(crystal.position);
      g.add(cGlow);
    }
    g.scale.setScalar(scale || 1);
    g.userData.head = head;
    g.userData.jaw = jaw;
    return g;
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
    // 罩外尸犬（完整建模：骨面具/背脊骨刺/锁链项圈/红裂纹甲壳/四足步态，
    // 雾里绕罩游荡——3D 入城也能看清诡物压迫感）
    this._beasts = [];
    for (var b = 0; b < 3; b++) {
      var g = this._hellhound(b === 0 ? 1.35 : 1.0, b === 0);
      g.userData.phase = b * 2.1;
      g.userData.radius = b === 0 ? 34 : 39 + b * 3;
      this.scene.add(g); this._beasts.push(g);
    }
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
    this._sig = sig;
    while (this._buildGroup.children.length) {
      this._buildGroup.remove(this._buildGroup.children[0]);
    }
    for (var i = 0; i < state.buildings.length; i++) {
      var b = state.buildings[i];
      var p = this._slotPos3D(b.slot);
      var model = b.type === 'tower' ? this._arrowTower()
        : b.type === 'wall' ? this._cityWall()
        : this._fireEye();
      model.position.set(p.x, 0, p.z);
      model.rotation.y = -p.angle + Math.PI / 2;
      this._buildGroup.add(model);
      if (b.type === 'gen') this._buildGroup.add(this._fireVein(p.x, p.z));
    }
    this._syncDome(state);
  },

  // 箭塔：四腿木架 + 平台 + 茅草尖顶 + 床弩
  _arrowTower: function () {
    var g = new THREE.Group();
    var wood = this._texMat('wood', 0xb08a62, 1.8, 1, 0.94), dark = this._texMat('wood', 0x7c5c3a, 1.2, 1.4, 0.95);
    [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]].forEach(function (c) {
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.4, 6), dark);
      leg.position.set(c[0], 1.7, c[1]);
      leg.rotation.z = c[0] * 0.06;
      leg.rotation.x = -c[1] * 0.06;
      g.add(leg);
    });
    var platform = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.22, 2.5), wood);
    platform.position.y = 3.45;
    g.add(platform);
    // 栏杆
    for (var i = 0; i < 4; i++) {
      var rail = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.5, 0.08), wood);
      var a = i * Math.PI / 2;
      rail.position.set(Math.sin(a) * 1.2, 3.85, Math.cos(a) * 1.2);
      rail.rotation.y = a;
      g.add(rail);
    }
    [[-1.05, -1.05], [1.05, -1.05], [-1.05, 1.05], [1.05, 1.05]].forEach(function (c) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.7, 5), dark);
      post.position.set(c[0], 4.4, c[1]);
      g.add(post);
    });
    var roof = new THREE.Mesh(new THREE.ConeGeometry(2.15, 1.25, 4), this._texMat('roof', 0xcbb083, 2.4, 1.4, 1));
    roof.position.y = 5.85;
    roof.rotation.y = Math.PI / 4;
    g.add(roof);
    // 床弩（朝外 +z）
    var bed = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 1.5), dark);
    bed.position.set(0, 3.95, 0.55);
    g.add(bed);
    var bow = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 12, Math.PI), dark);
    bow.position.set(0, 4.05, 1.2);
    bow.rotation.z = 0;
    bow.rotation.y = Math.PI / 2;
    bow.rotation.x = Math.PI / 2;
    g.add(bow);
    // 塔灯
    var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 7),
      new THREE.MeshBasicMaterial({ color: 0xffc06a }));
    lamp.position.set(1.05, 4.9, 1.05);
    g.add(lamp);
    return g;
  },

  // 石砌城墙：石砖墙体 + 垛口 + 墙顶积雪 + 两端火把
  _cityWall: function () {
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
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.5, 6), this._texMat('wood', 0x8a6a48, 0.5, 1.4, 0.95));
      post.position.set(x, 2.7, 0);
      g.add(post);
      var flame = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 7),
        new THREE.MeshBasicMaterial({ color: 0xffb45e }));
      flame.position.set(x, 3.55, 0);
      flame.scale.y = 1.5;
      g.add(flame);
    }, this);
    return g;
  },

  // 诡火灯塔：石柱塔身 + 幽蓝灯焰晶（旋转）
  _fireEye: function () {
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
    var dragging = false, lastX = 0, lastY = 0;
    function down(x, y) { dragging = true; lastX = x; lastY = y; }
    function move(x, y) {
      if (!dragging || !self.active) return;
      // CSS 旋转横屏时屏幕增量换本地增量：(dx,dy)->(dy,-dx)
      var dx = x - lastX, dy = y - lastY;
      if (document.body && document.body.classList.contains('css-landscape')) {
        var t = dx; dx = dy; dy = -t;
      }
      self.yaw -= dx * 0.0042;
      self.pitch -= dy * 0.0032;
      self.pitch = Math.max(-1.1, Math.min(1.1, self.pitch));
      lastX = x; lastY = y;
    }
    function up() { dragging = false; }
    canvas.addEventListener('mousedown', function (e) { down(e.clientX, e.clientY); });
    window.addEventListener('mousemove', function (e) { move(e.clientX, e.clientY); });
    window.addEventListener('mouseup', up);
    canvas.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1) down(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    canvas.addEventListener('touchmove', function (e) {
      if (e.touches.length === 1) { move(e.touches[0].clientX, e.touches[0].clientY); e.preventDefault(); }
    }, { passive: false });
    canvas.addEventListener('touchend', up);
    // 手机摇杆（3D 专用，左下）
    var zone = document.getElementById('camp-joy');
    var knob = document.getElementById('camp-joy-knob');
    if (zone && knob) {
      var joyActive = false;
      function joyMove(cx, cy) {
        var r = zone.getBoundingClientRect();
        var dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
        if (document.body && document.body.classList.contains('css-landscape')) {
          var t = dx; dx = dy; dy = -t;
        }
        // 画面缩小 94.5% 后屏幕位移要还原成本地像素，旋钮才跟手
        var zScale = zone.offsetWidth ? r.width / zone.offsetWidth : 1;
        if (zScale > 0 && zScale !== 1) { dx /= zScale; dy /= zScale; }
        var max = (zone.offsetWidth || r.width) / 2 - 10, len = Math.hypot(dx, dy);
        if (len > max) { dx = dx / len * max; dy = dy / len * max; }
        knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
        self.joy.dx = dx / max;
        self.joy.dy = dy / max;
      }
      function joyReset() {
        knob.style.transform = 'translate(0,0)';
        self.joy.dx = 0; self.joy.dy = 0; joyActive = false;
      }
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
    window.addEventListener('resize', function () { if (self.active) self.resize(); });
  },

  // ---------- 每帧更新 ----------
  update: function (dt, keys) {
    if (!this.active || !this.built) return;
    this._time += dt;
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
      var look = new THREE.Vector3(
        this.pos.x + fx * Math.cos(this.pitch),
        1.68 + Math.sin(this.pitch),
        this.pos.z + fz * Math.cos(this.pitch)
      );
      this.camera.lookAt(look);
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
        if (zm === 'rest') {
          vil.position.set(3.3, 0.42 + Math.sin(t * 1.6) * 0.015, 3.1);
          vil.rotation.y = Math.atan2(-3.3, -3.1);
        } else if (zm === 'guard') {
          var ga = t * 0.14;
          vil.position.set(Math.cos(ga) * 7.4, Math.abs(Math.sin(t * 5.4)) * 0.05, Math.sin(ga) * 7.4);
          vil.rotation.y = -ga + Math.PI / 2;
        } else {
          var fa = t * 0.07 + 2.2;
          vil.position.set(Math.cos(fa) * 5.6, Math.abs(Math.sin(t * 4.8)) * 0.05, Math.sin(fa) * 5.6);
          vil.rotation.y = -fa;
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
        vil.position.y = (vil.userData.seated ? 0.3 : 0) + Math.sin(t * 1.6 + vil.userData.phase) * 0.022;
        vil.rotation.z = Math.sin(t * 0.9 + vil.userData.phase) * 0.02;
      }
    }
    // 流民手臂动画：行走摆臂/劈柴挥斧/坐着取暖/守夜握矛
    for (var av = 0; av < this._villagers.length; av++) {
      var avil = this._villagers[av];
      if (!avil.userData.arms) continue;
      var aAct = avil.userData.act;
      var aPh = t * 4.8 + avil.userData.phase;
      avil.userData.arms.forEach(function (arm, ai) {
        var sd2 = arm.userData.side;
        if (aAct === 'chop') {
          var chopPh = Math.max(0, Math.sin(t * 2.6));
          arm.rotation.x = -0.4 - chopPh * 1.15;
          arm.userData.elbow.rotation.x = -0.25 - chopPh * 0.5;
        } else if (aAct === 'carry') {
          arm.rotation.x = -0.95;
          arm.userData.elbow.rotation.x = -0.55;
        } else if (avil.userData.patrol || aAct === 'zhang') {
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
    // 罩外尸犬绕罩游荡：四足步态/头摆/下颌张合/骨尾摆动
    if (this._beasts) for (var bi = 0; bi < this._beasts.length; bi++) {
      var beast = this._beasts[bi];
      var ba = t * 0.032 + beast.userData.phase;
      var brad = beast.userData.radius || 38;
      beast.position.set(Math.cos(ba) * brad, Math.abs(Math.sin(t * 3.1 + bi * 2)) * 0.09, Math.sin(ba) * brad);
      beast.rotation.y = -ba - Math.PI / 2;
      var gait3 = t * 5.2 + bi * 2.3;
      if (beast.userData.legs) beast.userData.legs.forEach(function (leg, li2) {
        var ph = gait3 + (li2 === 0 || li2 === 3 ? 0 : Math.PI);
        leg.rotation.z = Math.sin(ph) * 0.52;
        leg.userData.knee.rotation.z = Math.max(0, Math.sin(ph + 0.9)) * 0.62 - 0.12;
      });
      if (beast.userData.head) {
        beast.userData.head.rotation.z = Math.sin(gait3 * 0.5) * 0.07;
        beast.userData.head.rotation.y = Math.sin(t * 0.7 + bi) * 0.22;
        beast.userData.head.position.y = 1.78 + Math.sin(gait3) * 0.05;
      }
      if (beast.userData.jaw) {
        beast.userData.jaw.rotation.z = -(0.08 + Math.max(0, Math.sin(t * 1.15 + bi * 2)) * 0.3);
      }
      if (beast.userData.tail) beast.userData.tail.forEach(function (seg2, si2) {
        seg2.rotation.y = Math.sin(t * 2.6 + si2 * 0.8 + bi) * 0.24;
      });
    }
    // 旗帜飘动 / 晾衣摆动 / 灯笼摇曳 / 烟柱上飘
    if (this._flags) for (var fi = 0; fi < this._flags.length; fi++) {
      var fl = this._flags[fi];
      fl.rotation.y = Math.sin(t * 2.2 + fl.userData.phase) * 0.38;
      fl.scale.x = 1 + Math.sin(t * 3.4 + fl.userData.phase) * 0.07;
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

    this.renderer.render(this.scene, this.camera);
  }
};
