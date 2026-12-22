const fs=require('fs'),path=require('path');
let src=fs.readFileSync('index.html','utf8');
for(const f of fs.readdirSync('js')) if(f.endsWith('.js')) src+=fs.readFileSync(path.join('js',f),'utf8');
for(const bad of ['燃火斩','守夜迎敌','主动技能','btn-skill']) if(src.includes(bad)) throw new Error('residue '+bad);
for(const n of ['江北主城','古战场','诡巢王庭','SITE_TIERS','LANDMARKS']) if(!src.includes(n)) throw new Error('missing '+n);
console.log('v140 ok');
