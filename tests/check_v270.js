// v27.1 林夜去披风+NPC精灵+事件背景横幅+地图杂物成簇瘦身
const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
assert.ok(sw.includes("VERSION = '27.1'"),'sw 27.1');
assert.ok(html.includes('v27.1')&&(html.match(/\?v=27\.1/g)||[]).length>=20,'index 27.1');
for(const f of ['hero-sprite','npc-sprites','event-art']){
  assert.ok(html.includes('js/'+f+'.js?v=27.1'),f+' 脚本加载');
  assert.ok(sw.includes("'./js/"+f+".js'"),f+' 预缓存');
}
// 林夜新精灵 + fallback 无披风
const hero=fs.readFileSync('js/hero-sprite.js','utf8');
assert.ok(hero.includes('DL.HeroSprite')&&hero.includes('去披风'),'林夜去披风精灵');
const ch=fs.readFileSync('js/characters.js','utf8');
assert.ok(!ch.includes('斗篷'),'characters 无披风残留');
assert.ok(ch.includes('ctx.scale(flip * 1.8, 1.8)'),'代码fallback保留');
// NPC 精灵：张西号+五流民，绘制接入，fallback 保留
const npc=fs.readFileSync('js/npc-sprites.js','utf8');
for(const k of ['zhang','granny','elder','huntress','farmer','child'])
  assert.ok(npc.includes(k+":'data:image/webp"),'NPC精灵 '+k);
const map=fs.readFileSync('js/map.js','utf8');
assert.ok(map.includes('_drawNpcSprite')&&map.includes("npcKeys")&&map.includes("'zhang'"),'NPC billboard接入');
assert.ok(map.includes('function person(')&&map.includes('drawZhang'),'NPC代码fallback保留');
// 事件背景：六类横幅，每张 jpg dataURI 解码 <80KB
const ev=fs.readFileSync('js/event-art.js','utf8');
for(const k of ['dawn','refugees','auction','explore','danger','blessing']){
  const m=ev.match(new RegExp(k+":'data:image/jpeg;base64,([A-Za-z0-9+/=]+)'"));
  assert.ok(m,'事件图 '+k);
  const bytes=Buffer.from(m[1],'base64').length;
  assert.ok(bytes<80*1024,'事件图 '+k+' 应<80KB 实际'+bytes);
}
assert.ok(html.includes('id="event-banner"')&&html.includes('id="modal-banner"'),'横幅DOM');
const ui=fs.readFileSync('js/ui.js','utf8');
assert.ok(ui.includes('_setBanner')&&ui.includes('DL.EventBgs'),'横幅设置逻辑');
const main=fs.readFileSync('js/main.js','utf8');
for(const b of ["banner: 'dawn'","banner: 'auction'","banner: 'refugees'","banner: 'blessing'","banner: 'danger'"])
  assert.ok(main.includes(b),'事件横幅接线 '+b);
assert.ok(main.includes('showDawnEvent'),'黎明事件弹窗');
assert.ok(main.includes("bannerKey"),'探索弹窗横幅');
// 地图杂物成簇：真跑 genDecor 验证数量/成簇/核心区干净，资源点不受影响
assert.ok(map.includes('clusterN = 15')&&!map.includes('decorN = 130'),'杂物成簇生成');
const {sandbox:S}=require('./harness.js');const DL=S.DL;
DL.Game.init();DL.Game.startGame();
const st=DL.Game.state;st.decor=null;st.decorSeed=0;
DL.Map.genDecor(st);
assert.ok(st.decor.length>=20&&st.decor.length<=48,'杂物件数应大幅减少 实际'+st.decor.length);
const C=DL.CONFIG;
for(const d of st.decor){
  const dist=Math.hypot(d.x-C.CORE_X,(d.y-C.CORE_Y)/0.72);
  assert.ok(dist>380,'营地核心区应干净 dist='+Math.round(dist));
}
// 成簇：每件至少有一个 90px 内的同簇邻居
for(const d of st.decor){
  assert.ok(st.decor.some(o=>o!==d&&o.cluster===d.cluster&&Math.hypot(o.x-d.x,o.y-d.y)<95),'杂物应成簇');
}
assert.ok(st.nodes.length>0,'可采集资源点不受影响');
// 黎明事件真跑：弹窗打开且横幅已设（harness 无 EventBgs 时不崩）
st.day=5;st.eventOpen=false;st.dawnEvent={title:'流民馈赠',text:'木+12',banner:'dawn',_fresh:true};
DL.Game.showDawnEvent();
assert.ok(st.eventOpen,'黎明事件弹窗应打开');
console.log('check_v270 ok | 去披风/NPC精灵/事件横幅/杂物成簇('+st.decor.length+'件)/版本27.1');
