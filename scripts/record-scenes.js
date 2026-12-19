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
  DL.Map.drawDecor(ctx, state);
  DL.Map.drawCamp(ctx, state);
  DL.Base.drawSlots(ctx, state);
  DL.Map.drawNodes(ctx, state);
  DL.Map.drawMoveTarget(ctx, state);
  DL.Base.drawShield(ctx, state);
  DL.Base.drawLights(ctx, state);
  DL.Base.draw(ctx, state);
  DL.Combat.draw(ctx, state);
  DL.Combat.drawSkillFx(ctx, state);
  DL.Map.drawVisitor(ctx, state);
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
function hudFor(day, phase, clock, remain, progress, action) {
  return { day, phase, clock, remain, progress, action: action || '',
    wood: st.wood, stone: st.stone, scrap: st.scrap,
    core: Math.ceil(st.coreHp) + ' / ' + st.coreMax,
    shield: Math.ceil(st.shieldHp) + ' / ' + st.shieldMax,
    shieldRatio: st.shieldHp / st.shieldMax,
    weather: st.weather ? st.weather.icon + ' ' + st.weather.name : '' };
}
function foe(type, deg, dist, hpRatio, extra) {
  const a = deg * Math.PI / 180;
  const s = DL.enemyStats(type, 6);
  return Object.assign({ type, name: s.name, color: s.color,
    x: C.CORE_X + Math.cos(a) * dist, y: C.CORE_Y + Math.sin(a) * dist * 0.94,
    hp: s.hp * hpRatio, maxHp: s.hp, speed: s.speed, dmg: s.dmg, r: s.r, cd: s.cd,
    atkCd: 0, hit: 0, angle: a + Math.PI, bob: deg, lunge: 0.12, atkAnim: 0.2, seed: deg / 30 }, extra || {});
}

// 场景1 白天：村落扩建+新建筑+暴雪天气+访客+随机地貌
st.day = 6; st.time = 12.4; st.phase = 'day'; st.nightBlend = 0;
st.dayTimer = DL.CONFIG.DAY_DURATION * 0.72;
st.worldSeed = 20261219; st.campTier = 3;
st.weather = { kind: 'snow', name: '朔风暴雪', icon: '❄', desc: '' };
DL.Map.spawnResources(st);
st.wood = 186; st.stone = 142; st.scrap = 38;
st.buildings = [];
[['tower',0,2],['cannon',2,1],['frost',4,1],['wall',6,2],['gen',8,1],['medic',10,1],['warehouse',11,1],['tower',3,1]]
.forEach(([type, slot, lv]) => {
  const p = DL.Base.slotPos(slot, st);
  st.buildings.push({ type, slot, x: p.x, y: p.y, hp: 100, maxHp: 120, level: lv, cd: 0, flash: 0, angle: p.angle + Math.PI, targetMode: 'near' });
});
DL.Base.syncShieldMax(st, false);
st.shieldHp = st.shieldMax;
st.enemies = []; st.tracers = []; st.drops = []; st.corpses = []; st.skillFx = [];
st.visitor = { name: '阿槐', isImpostor: true, flaw: { id: 'eyes' }, asked: 0, resolved: false,
  x: C.CORE_X + 96, y: C.CORE_Y + 66, seed: 2.2 };
st.player.x = C.CORE_X + 150; st.player.y = C.CORE_Y + 96; st.player.faceX = 1; st.player.faceY = 0.2;
st.moveTarget = null; st.actionText = '';
st.selBuilding = null;
G.updateZhang(0.1);
st.floaters = [{ x: C.CORE_X + 96, y: C.CORE_Y + 18, text: '访客？点他盘问', color: '#ffd58a', life: 0.9, max: 1.05 }];
scenes.day = { ops: renderScene(st),
  hud: hudFor(6, '☀ 下午 · 布防', G.formatClock(G.clockMinutes(st)), '距入夜 5时', 0.55,
    '❄ 朔风暴雪 · 村落 · 点访客盘问真伪') };

// 场景2 营地特写 zoom
scenes.zoom = { ops: renderScene(st, { z: 2.1, cx: C.CORE_X, cy: C.CORE_Y }),
  hud: hudFor(6, '☀ 下午 · 布防', G.formatClock(G.clockMinutes(st)), '距入夜 5时', 0.55, ''),
  zoomed: true, panel: true };

// 场景3 夜晚：新怪攻罩+燃火斩+血月
st.time = 30.7; st.phase = 'night'; st.nightBlend = 1; st.visitor = null;
st.weather = { kind: 'fog', name: '黑雾压境', icon: '☁', desc: '' };
st.shieldHp = Math.round(st.shieldMax * 0.46);
const R = DL.Base.shieldRadius(st);
st.enemies = [
  foe('walker', -35, R + 7, 0.8), foe('mist', -8, R + 7, 0.7),
  foe('splitter', 30, R + 12, 0.85), foe('bonewing', 68, R - 90, 0.9),
  foe('brute', 185, R + 12, 0.8), foe('dogking', 120, R + 70, 0.72),
  foe('runner', -120, R + 60, 1), foe('mist', 150, R + 44, 1)
];
st.shieldFx = [-35, -8, 30, 185].map(d => ({ angle: d * Math.PI / 180, life: 0.3, max: 0.45 }));
st.shieldFlash = 0.15;
st.player.x = C.CORE_X + 150; st.player.y = C.CORE_Y - 60; st.player.faceX = 1; st.player.faceY = -0.3; st.player.flash = 0.15;
st.skillFx = [{ x: st.player.x, y: st.player.y, r: 158, a0: -1.2, life: 0.3, max: 0.42 }];
st.tracers = [
  { x1: st.buildings[1].x, y1: st.buildings[1].y, x2: st.enemies[2].x, y2: st.enemies[2].y, color: '#ffb45e', life: 0.1, max: 0.12 },
  { x1: st.buildings[2].x, y1: st.buildings[2].y, x2: st.enemies[1].x, y2: st.enemies[1].y, color: '#a8dcff', life: 0.09, max: 0.12 }
];
st.wave = { queue: [], total: 18, spawned: 11, cd: 0, interval: 1 };
st.drops = [{x:C.CORE_X+R+18,y:C.CORE_Y-40,amount:2,vx:0,vy:0,life:999},{x:C.CORE_X+R-6,y:C.CORE_Y+96,amount:3,vx:0,vy:0,life:999}];
G.updateZhang(0.1);
st.floaters = [{ x: st.player.x, y: st.player.y - 46, text: '燃火斩！命中 4', color: '#ffb45e', life: 0.9, max: 1.05 }];
scenes.night = { ops: renderScene(st),
  hud: hudFor(6, '☾ 永夜 · 守城', '诡物剩余 15/18', '守住诡火', 0.4, ''),
  banner: ['血月狂潮', '主攻东方 · 骨翼诡飞越护罩——燃火斩（Q）'] };

// 场景4 诡物特写：八种怪一字排开
st.phase = 'night'; st.nightBlend = 0.45; st.time = 8.2; st.campTier = 1; st.shieldHp = 0; st.skillFx = []; st.tracers = []; st.drops = [];
st.buildings = []; st.nodes = []; st.decor = []; st.visitor = null; st.floaters = [];
st.weather = { kind: 'clear', name: '晴空伪昼', icon: '☀', desc: '' };
const types = ['walker', 'runner', 'mist', 'splitter', 'bonewing', 'brute', 'dogking', 'boss'];
st.enemies = types.map((type, i) => {
  const s = DL.enemyStats(type, 6);
  return { type, name: s.name, color: s.color,
    x: 260 + (i % 4) * 360, y: i < 4 ? 320 : 620,
    hp: s.hp, maxHp: s.hp, speed: s.speed, dmg: s.dmg, r: s.r * 2.15, cd: s.cd,
    atkCd: 0, hit: 0, angle: 0.15, bob: i * 1.7, lunge: 0, atkAnim: i % 2 ? 0.22 : 0, seed: i };
});
st.player.x = 80; st.player.y = 830;
scenes.monsters = { ops: renderScene(st),
  hud: hudFor(6, '☾ 诡物图鉴', '八种诡物', '击杀解锁', 0.5, '尸犬 / 猎尸犬 / 雾行者 / 裂口诡 / 骨翼诡 / 独眼巨诡 / 尸犬王 / 诡将') };

// 场景5 NPC 特写：白天营地近景（林夜/张西号/流民/访客）
st.phase = 'day'; st.nightBlend = 0; st.day = 6; st.time = 14.6;
st.enemies = []; st.campTier = 3; st.shieldHp = Math.round(st.shieldMax * 0.92);
DL.Map.spawnResources(st);
st.buildings = [];
[['tower',0,1],['cannon',6,1]].forEach(([type, slot, lv]) => {
  const p = DL.Base.slotPos(slot, st);
  st.buildings.push({ type, slot, x: p.x, y: p.y, hp: 100, maxHp: 120, level: lv, cd: 0, flash: 0, angle: p.angle + Math.PI });
});
st.visitor = { name: '阿槐', isImpostor: true, flaw: { id: 'repeat' }, asked: 0, resolved: false,
  x: C.CORE_X + 124, y: C.CORE_Y + 76, seed: 4.4 };
st.player.x = C.CORE_X - 58; st.player.y = C.CORE_Y + 44; st.player.faceX = 1; st.player.faceY = 0.1;
G.updateZhang(0.1);
scenes.npc = { ops: renderScene(st, { z: 2.6, cx: C.CORE_X + 10, cy: C.CORE_Y + 18 }),
  hud: hudFor(6, '☀ 下午 · 布防', '15:24', '距入夜 2时36分', 0.78, '林夜 / 张西号 / 流民 / 伪人访客（重复话破绽）'),
  zoomed: true };

fs.writeFileSync('/tmp/dalord-scenes.json', JSON.stringify(scenes));
console.log('scenes recorded:', Object.keys(scenes).map(k => k + '=' + scenes[k].ops.length + 'ops').join(' '));
