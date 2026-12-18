// record-scenes.js —— 无浏览器环境下录制游戏 Canvas 绘制指令为 JSON，
// 供 scripts/render-screenshots.py 光栅化成截图（进度截图用）。
// 运行：node scripts/record-scenes.js（仓库根目录）→ /tmp/dalord-scenes.json
const fs = require('fs');
const { sandbox: S } = require('../tests/harness.js');
const DL = S.DL, G = DL.Game, C = DL.CONFIG;

// ---- 记录型 Canvas 2D 上下文：路径采样成折线，样式/变换全记录 ----
function matMul(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
  ];
}
function makeRecorder() {
  const ops = [];
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let path = [];        // [{pts:[[x,y]...], closed}]
  let cur = null;
  const style = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1,
    globalCompositeOperation: 'source-over', font: '12px sans-serif',
    textAlign: 'left', lineCap: 'butt', lineDashOffset: 0
  };
  let dash = [];
  const pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const scaleF = () => Math.hypot(m[0], m[1]) || 1;
  function styleVal(v) {
    if (v && v.__grad) return v;
    return String(v);
  }
  const ctx = {
    save() { stack.push({ m: m.slice(), style: Object.assign({}, style), dash: dash.slice() }); },
    restore() { const s = stack.pop(); if (s) { m = s.m; Object.assign(style, s.style); dash = s.dash; } },
    translate(x, y) { m = matMul(m, [1, 0, 0, 1, x, y]); },
    rotate(a) { const c = Math.cos(a), s = Math.sin(a); m = matMul(m, [c, s, -s, c, 0, 0]); },
    scale(x, y) { m = matMul(m, [x, 0, 0, y, 0, 0]); },
    setTransform(a, b, c, d, e, f) { m = [a, b, c, d, e, f]; },
    transform(a, b, c, d, e, f) { m = matMul(m, [a, b, c, d, e, f]); },
    beginPath() { path = []; cur = null; },
    moveTo(x, y) { cur = { pts: [pt(x, y)], closed: false }; path.push(cur); },
    lineTo(x, y) { if (!cur) ctx.moveTo(x, y); else cur.pts.push(pt(x, y)); },
    quadraticCurveTo(cx, cy, x, y) {
      if (!cur) ctx.moveTo(cx, cy);
      const p0 = cur.pts[cur.pts.length - 1], pc = pt(cx, cy), p1 = pt(x, y);
      for (let i = 1; i <= 12; i++) {
        const t = i / 12, u = 1 - t;
        cur.pts.push([
          u * u * p0[0] + 2 * u * t * pc[0] + t * t * p1[0],
          u * u * p0[1] + 2 * u * t * pc[1] + t * t * p1[1]
        ]);
      }
    },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
      if (!cur) ctx.moveTo(c1x, c1y);
      const p0 = cur.pts[cur.pts.length - 1], pc1 = pt(c1x, c1y), pc2 = pt(c2x, c2y), p1 = pt(x, y);
      for (let i = 1; i <= 16; i++) {
        const t = i / 16, u = 1 - t;
        cur.pts.push([
          u*u*u*p0[0] + 3*u*u*t*pc1[0] + 3*u*t*t*pc2[0] + t*t*t*p1[0],
          u*u*u*p0[1] + 3*u*u*t*pc1[1] + 3*u*t*t*pc2[1] + t*t*t*p1[1]
        ]);
      }
    },
    arc(x, y, r, a0, a1, ccw) { ctx.ellipse(x, y, r, r, 0, a0, a1, ccw); },
    ellipse(x, y, rx, ry, rot, a0, a1, ccw) {
      let sweep = a1 - a0;
      if (!ccw) { while (sweep < 0) sweep += Math.PI * 2; }
      else { while (sweep > 0) sweep -= Math.PI * 2; }
      const steps = Math.max(10, Math.min(72, Math.ceil(Math.abs(sweep) / (Math.PI * 2) * 64)));
      for (let i = 0; i <= steps; i++) {
        const a = a0 + sweep * i / steps;
        const lx = Math.cos(a) * rx, ly = Math.sin(a) * ry;
        const wx = x + lx * Math.cos(rot) - ly * Math.sin(rot);
        const wy = y + lx * Math.sin(rot) + ly * Math.cos(rot);
        if (i === 0 && (!cur || cur.pts.length === 0)) ctx.moveTo(wx, wy);
        else if (i === 0) { cur = { pts: [pt(wx, wy)], closed: false }; path.push(cur); }
        else cur.pts.push(pt(wx, wy));
      }
    },
    rect(x, y, w, h) {
      cur = { pts: [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)], closed: true };
      path.push(cur);
    },
    roundRect(x, y, w, h, r) { ctx.rect(x, y, w, h); },
    closePath() { if (cur) cur.closed = true; },
    fill() {
      ops.push({ k: 'fill', path: JSON.parse(JSON.stringify(path)),
        style: styleVal(style.fillStyle), alpha: style.globalAlpha, comp: style.globalCompositeOperation });
    },
    stroke() {
      ops.push({ k: 'stroke', path: JSON.parse(JSON.stringify(path)),
        style: styleVal(style.strokeStyle), alpha: style.globalAlpha, comp: style.globalCompositeOperation,
        width: style.lineWidth * scaleF(), dash: dash.map(d => d * scaleF()), dashOff: style.lineDashOffset * scaleF() });
    },
    fillRect(x, y, w, h) { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.fill(); },
    strokeRect(x, y, w, h) { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.stroke(); },
    fillText(text, x, y) {
      const p = pt(x, y);
      const size = parseFloat((style.font.match(/(\d+(?:\.\d+)?)px/) || [0, 12])[1]) * scaleF();
      ops.push({ k: 'text', text: String(text), x: p[0], y: p[1], size,
        style: styleVal(style.fillStyle), alpha: style.globalAlpha, align: style.textAlign,
        bold: /700|bold/.test(style.font) });
    },
    strokeText() {},
    measureText(text) { return { width: String(text).length * 11 }; },
    setLineDash(d) { dash = d.slice(); },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const c = pt(x1, y1);
      const g = { __grad: 'radial', cx: c[0], cy: c[1], r: r1 * scaleF(), stops: [] };
      g.addColorStop = (o, col) => g.stops.push([o, String(col)]);
      return g;
    },
    createLinearGradient(x0, y0, x1, y1) {
      const a = pt(x0, y0), b = pt(x1, y1);
      const g = { __grad: 'linear', x0: a[0], y0: a[1], x1: b[0], y1: b[1], stops: [] };
      g.addColorStop = (o, col) => g.stops.push([o, String(col)]);
      return g;
    },
    drawImage() {}, clearRect() {}, clip() {}
  };
  for (const key of Object.keys(style)) {
    Object.defineProperty(ctx, key, {
      get: () => style[key], set: v => { style[key] = v; }
    });
  }
  return { ctx, ops };
}

function renderScene(state, cam) {
  const { ctx, ops } = makeRecorder();
  if (cam) ctx.setTransform(cam.z, 0, 0, cam.z, 640 - cam.cx * cam.z, 360 - cam.cy * cam.z);
  ctx.fillStyle = '#06090f';
  ctx.fillRect(0, 0, C.WORLD_W, C.WORLD_H);
  DL.Map.drawGround(ctx, state);
  DL.Map.drawCamp(ctx, state);
  DL.Base.drawSlots(ctx, state);
  DL.Map.drawNodes(ctx, state);
  DL.Map.drawMoveTarget(ctx, state);
  DL.Base.drawShield(ctx, state);
  DL.Base.drawLights(ctx, state);
  DL.Base.draw(ctx, state);
  DL.Combat.draw(ctx, state);
  DL.Combat.drawDrops(ctx, state);
  DL.Map.drawZhang(ctx, state);
  DL.drawPlayer(ctx, state.player, state);
  DL.Map.drawFx(ctx, state);
  DL.Map.drawLighting(ctx, state);
  return ops;
}

G.init();
G.startGame(true);
const st = G.state;
const scenes = {};

// 场景1：白天赶去采物资箱（四种物资都在画面里）
st.day = 3; st.time = 12.4; st.phase = 'day'; st.nightBlend = 0; st.dayTimer = DL.CONFIG.DAY_DURATION * 0.78;
st.nodes = [
  { type: 'tree', x: 190, y: 190, remain: 13, max: 13, cd: 0, pulse: 0 },
  { type: 'stone', x: 1090, y: 170, remain: 12, max: 14, cd: 0, pulse: 0 },
  { type: 'crate', x: 1020, y: 540, remain: 9, max: 11, cd: 0, pulse: 0.25 },
  { type: 'tree', x: 150, y: 540, remain: 9, max: 13, cd: 0, pulse: 0 },
  { type: 'crate', x: 330, y: 110, remain: 11, max: 11, cd: 0, pulse: 0 },
  { type: 'stone', x: 240, y: 640, remain: 14, max: 14, cd: 0, pulse: 0 }
];
st.buildings = [];
[0, 2].forEach(s => { const p = DL.Base.slotPos(s); st.buildings.push({ type: 'tower', slot: s, x: p.x, y: p.y, hp: 107, maxHp: 132, level: 2, cd: 0, flash: 0, angle: p.angle + Math.PI }); });
{ const p = DL.Base.slotPos(4); st.buildings.push({ type: 'wall', slot: 4, x: p.x, y: p.y, hp: 210, maxHp: 260, level: 1, cd: 0, flash: 0, angle: p.angle + Math.PI }); }
{ const p = DL.Base.slotPos(6); st.buildings.push({ type: 'gen', slot: 6, x: p.x, y: p.y, hp: 60, maxHp: 60, level: 1, cd: 0, flash: 0, angle: p.angle + Math.PI }); }
st.player.x = 880; st.player.y = 470; st.player.faceX = 1; st.player.faceY = 0.12;
st.moveTarget = { x: 1020, y: 540, node: st.nodes[2] };
st.actionText = '赶去采集物资箱 · 赶路约 12 分钟 · 采集约 24 分钟';
DL.Base.syncShieldMax(st, false);
st.shieldHp = st.shieldMax; st.enemies = []; st.tracers = [];
st.selBuilding = st.buildings[0];
G.updateZhang(0.1);
st.floaters = [{ x: 1020, y: 500, text: '+3 木材', color: '#e8b45a', life: 0.9, max: 1.05 }];
scenes.day = {
  ops: renderScene(st),
  hud: { day: 3, phase: DL.Map.skyPhase(st).icon + ' ' + DL.Map.skyPhase(st).label, remain: DL.Map.skyPhase(st).remain, progress: DL.Map.skyPhase(st).sunPos, clock: G.formatClock(G.clockMinutes(st)),
    wood: st.wood, stone: st.stone, scrap: st.scrap,
    core: Math.ceil(st.coreHp) + ' / ' + st.coreMax,
    shield: Math.ceil(st.shieldHp) + ' / ' + st.shieldMax, shieldRatio: st.shieldHp / st.shieldMax,
    action: st.actionText }
};

// 场景1b：双指缩放特写（1.9x 看营地材质/篝火/木屋）
scenes.zoom = {
  ops: renderScene(st, { z: 1.9, cx: 640, cy: 362 }),
  hud: Object.assign({}, scenes.day.hud, { action: '' }), zoomed: true, panel: true
};

// 场景2：夜晚诡物攻罩（罩外撞击、裂纹、涟漪、箭塔开火）
st.time = 30.7; st.phase = 'night'; st.nightBlend = 1; st.moveTarget = null; st.actionText = '';
st.shieldHp = Math.round(st.shieldMax * 0.42);
const R = DL.Base.shieldRadius(st);
function foe(type, deg, dist, hpRatio) {
  const a = deg * Math.PI / 180;
  const s = DL.enemyStats(type, 3);
  return { type, name: s.name, color: s.color,
    x: C.CORE_X + Math.cos(a) * dist, y: C.CORE_Y + Math.sin(a) * dist * 0.94,
    hp: s.hp * hpRatio, maxHp: s.hp, speed: s.speed, dmg: s.dmg, r: s.r, cd: s.cd,
    atkCd: 0, hit: 0, angle: a + Math.PI, bob: deg, lunge: 0.12 };
}
st.enemies = [
  foe('walker', -35, R + 7, 0.8), foe('walker', -8, R + 7, 0.55),
  foe('runner', 28, R + 6, 0.9), foe('walker', 145, R + 7, 0.7),
  foe('brute', 185, R + 12, 0.85), foe('walker', 95, R + 55, 1),
  foe('runner', -120, R + 80, 1),
  foe('dogking', 62, R + 64, 0.72)
];
st.shieldFx = [-35, -8, 28, 185].map(d => ({ angle: d * Math.PI / 180, life: 0.3, max: 0.45 }));
st.shieldFlash = 0.15;
st.player.x = C.CORE_X + 118; st.player.y = C.CORE_Y - 42; st.player.faceX = 1; st.player.faceY = -0.3;
st.tracers = [
  { x1: st.buildings[0].x, y1: st.buildings[0].y, x2: st.enemies[0].x, y2: st.enemies[0].y, color: '#ffd58a', life: 0.1, max: 0.12 },
  { x1: st.buildings[1].x, y1: st.buildings[1].y, x2: st.enemies[2].x, y2: st.enemies[2].y, color: '#ffd58a', life: 0.09, max: 0.12 }
];
st.wave = { queue: [], total: 9, spawned: 7, cd: 0, interval: 1 };
st.drops = [{x:C.CORE_X+R+18,y:C.CORE_Y-40,amount:1,vx:0,vy:0,life:999},{x:C.CORE_X+R-6,y:C.CORE_Y+86,amount:2,vx:0,vy:0,life:999},{x:C.CORE_X-R-14,y:C.CORE_Y+30,amount:1,vx:0,vy:0,life:999}];
G.updateZhang(0.1);
st.floaters = [{ x: C.CORE_X + R, y: C.CORE_Y - 30, text: '护罩 -24', color: '#8fd4ff', life: 0.9, max: 1.05 }];
scenes.night = {
  ops: renderScene(st),
  hud: { day: 3, phase: '☾ 永夜 · 守城', remain: '守住诡火', progress: 1, clock: '诡物剩余 9 / 9',
    wood: st.wood, stone: st.stone, scrap: st.scrap,
    core: Math.ceil(st.coreHp) + ' / ' + st.coreMax,
    shield: Math.ceil(st.shieldHp) + ' / ' + st.shieldMax, shieldRatio: st.shieldHp / st.shieldMax,
    action: '' },
  banner: ['诡潮攻罩', '护罩未破，诡物进不来——守住它']
};

fs.writeFileSync('/tmp/dalord-scenes.json', JSON.stringify(scenes));
console.log('scenes recorded:', Object.keys(scenes).map(k => k + '=' + scenes[k].ops.length + 'ops').join(' '));
