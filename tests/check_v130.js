// v13: 遗箱稀有/探索频道+粮食/宝箱异宝蓝图/攻寨400/红罩规格/资源脚环
const assert=require('assert'),fs=require('fs');
const {sandbox:S}=require('./harness'); const DL=S.DL,C=DL.CONFIG;
assert.ok(C.SITES.abandoned&&C.SITES.chest&&C.SITES.faction,'新探索点');
assert.strictEqual(C.SITES.faction.wallHp,400);
assert.ok(C.DROP_BLUEPRINTS.length>=4&&C.DROP_TREASURES.length>=3);
const map=fs.readFileSync('js/map.js','utf8'),base=fs.readFileSync('js/base.js','utf8'),main=fs.readFileSync('js/main.js','utf8');
assert.ok(map.includes('0.70')&&map.includes('0.95'),'遗箱70/25/5');
assert.ok(map.includes('脚环椭圆')&&!map.includes('工具标')&&map.includes('装饰压扁'));
assert.ok(base.includes('72 段呼吸环')&&base.includes('12 符文')&&base.includes('201 + (255'));
assert.ok(!base.includes("'120,200,255'"),'蓝罩已删');
assert.ok(main.includes('_startExplore')&&main.includes('_grantDrop')&&main.includes('factionAnger'));
DL.Game.init();DL.Game.startGame(true);const s=DL.Game.state;
let crates=0;for(let d=1;d<=20;d++){s.day=d;DL.Map.spawnResources(s);
 const cs=s.nodes.filter(n=>n.type==='crate');assert.ok(cs.length<=1,'每天至多1遗箱');
 crates+=cs.length;cs.forEach(n=>{assert.strictEqual(n.max,3,'开3次耗尽');
  assert.ok(Math.hypot(n.x-C.CORE_X,(n.y-C.CORE_Y)/0.72)>900,'遗箱远荒');});}
assert.ok(crates>=2&&crates<=16,'遗箱稀有但会出现:'+crates);
// 探索频道+粮食+攻寨
s.phase='day';s.food=20;s.scrap=0;
const site={type:'chest',x:s.player.x+30,y:s.player.y,done:false,pulse:0};
assert.ok(DL.Game._startExplore(s,site));assert.strictEqual(s.food,18,'探索耗粮');
DL.Game._tickExplore(s,10);assert.ok(site.done,'频道完成结算');
const fac={type:'faction',x:s.player.x+30,y:s.player.y,done:false,pulse:0};
DL.Game._startExplore(s,fac);assert.strictEqual(fac.wallHp,400);
for(let i=0;i<20&&!fac.done;i++)DL.Game._tickExplore(s,1);
assert.ok(fac.done&&s.factionsDefeated>=1&&s.factionAnger>=1,'攻寨+记仇');
assert.strictEqual(s.scrap,0,'攻寨不直接掉诡石');
// 存档往返
DL.Game.saveGame(true);
const sw=fs.readFileSync('sw.js','utf8'),ui=fs.readFileSync('js/ui.js','utf8');
assert.ok(!sw.includes('client.navigate')&&!sw.includes('self.skipWaiting()'),'SW不打断游戏');
assert.ok(!sw.includes("'./js/bgm.js'"),'预缓存瘦身');
assert.ok(ui.includes('_frame % 3'),'HUD节流');
assert.ok(main.includes('_sanitizeSave')&&main.includes('SAVE_BACKUP_KEY')&&main.includes('pagehide')&&main.includes('_sum'),'双槽+校验+pagehide');
console.log('v13断言通过 | 遗箱稀有/探索频道/攻寨400/红罩/脚环');
