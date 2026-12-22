const fs=require('fs');const assert=(c,m)=>{if(!c)throw new Error(m)};
const map=fs.readFileSync('js/map.js','utf8'),main=fs.readFileSync('js/main.js','utf8');
for(const k of ['_bakeTerrain','drawTerrain','北海','大江','江南绿林','关西农田','江西山脉','镇诡关','无名山','官道','渡口石桥'])assert(map.includes(k),'terrain '+k);
assert(main.includes('drawTerrain'),'main calls terrain');
assert(!map.includes("ctx.fillRect(620, r.y0"),'flat region fill removed');
console.log('v160 ok');
