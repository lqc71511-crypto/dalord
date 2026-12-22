const fs=require('fs');const a=(c,m)=>{if(!c)throw Error(m)};
const h=fs.readFileSync('index.html','utf8');
a(!h.includes('🪵')&&!h.includes('🪨')&&!h.includes('🌾'),'no emoji icons');
a((h.match(/res-svg/g)||[]).length>=3,'svg icons');
a(fs.readFileSync('sw.js','utf8').includes('18.0'),'version');
console.log('v170 ok');
