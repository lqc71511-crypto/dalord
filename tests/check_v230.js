const fs=require('fs');global.window=global;eval(fs.readFileSync('js/config.js','utf8').replace(/window\.DL/g,'global.DL'));
const I=DL.Iso;let p=I.project(2050,860),w=I.inverse(p.x,p.y);
if(Math.abs(w.x-2050)>1e-6||Math.abs(w.y-860)>1e-6)throw new Error('iso inverse');
if(Math.abs(I.angle(0)-Math.atan(0.5))>0.01)throw new Error('iso angle east');
const main=fs.readFileSync('js/main.js','utf8');
if(!main.includes('DL.Iso.apply'))throw new Error('no iso render');
if(!fs.readFileSync('sw.js','utf8').includes("VERSION = '24.1'"))throw new Error('version');
console.log('check_v230 ok');
