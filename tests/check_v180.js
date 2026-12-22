const fs=require('fs');const m=fs.readFileSync('js/map.js','utf8'),c=fs.readFileSync('css/style.css','utf8'),s=fs.readFileSync('sw.js','utf8');
const ok=[m.includes('v18 暗蓝灰地面'),m.includes('暗蓝灰'),c.includes('--ip-ward'),s.includes("'18.0'")];
if(ok.some(x=>!x)){console.error('FAIL',ok);process.exit(1)}console.log('check_v180 ok');
