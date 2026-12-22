const fs=require('fs');const css=fs.readFileSync('css/style.css','utf8'),map=fs.readFileSync('js/map.js','utf8'),sw=fs.readFileSync('sw.js','utf8');
if(!css.includes('v19 ink'))throw Error('css');if(!map.includes('地面排线'))throw Error('hatch');if(!sw.includes("19.0"))throw Error('ver');console.log('check_v190 ok');
