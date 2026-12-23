// v22 2D诡物伪3D体积：侧壁挤出+顶面抬升+顶光，去蓝贴纸圈
const fs=require('fs'); let fail=0;
const ok=(c,m)=>{console.log((c?'ok ':'FAIL ')+m); if(!c)fail++;};
const m=fs.readFileSync('js/monsters.js','utf8'), c=fs.readFileSync('js/combat.js','utf8');
ok(m.includes('function extrude(orig)'),'extrude wrapper');
ok(m.includes("source-in")&&m.includes("'#33241a'"),'dark side-wall silhouette');
ok(m.includes('HEIGHT')&&m.includes('bride:0.95')&&m.includes('boss:0.85'),'per-type height');
['Dog','Monkey','Worm','Bride','Brute','Boss','Mist','Splitter','Bonewing']
 .forEach(n=>ok(m.includes(`_draw${n} = extrude(draw${n})`),'extruded '+n));
ok(!c.includes('170,215,255'),'no pale blue sticker ring');
ok(fs.readFileSync('sw.js','utf8').includes("VERSION = '27.1'"),'sw 27.1');
ok(fs.readFileSync('index.html','utf8').includes('v27.1'),'index v27.1');
console.log(fail?fail+' FAIL':'check_v220 ok'); process.exit(fail?1:0);
