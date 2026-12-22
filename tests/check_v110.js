// v12.0 回归：迷雾/点燃/删传送/镜像平铺/UI换血/资源置顶
const fs = require('fs'), assert = require('assert');
const css = fs.readFileSync('css/style.css', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const main = fs.readFileSync('js/main.js', 'utf8');
const map = fs.readFileSync('js/map.js', 'utf8');
const cfg = fs.readFileSync('js/config.js', 'utf8');
// 删传送
assert.ok(!main.includes('warpTo: function') && !html.includes('warp-overlay'), '传送应删除');
assert.ok(main.includes('igniteStation: function') && main.includes('dispatchScout: function'), '应有点燃+斥候');
assert.ok(html.includes('id="btn-scout"'), '基地面板应有派遣斥候');
// 点燃造价：初级3、高级递增
assert.ok(cfg.includes("igniteCost: 3") && cfg.includes("igniteCost: 6") && cfg.includes("igniteCost: 10") && cfg.includes("igniteCost: 15"), '点燃造价应 3/6/10/15');
assert.ok(cfg.includes('MOUNTS') && cfg.includes('FOG'), '应有代步桩+迷雾配置');
// 迷雾
assert.ok(map.includes('isRevealed: function') && map.includes('drawFog: function'), '应有迷雾判定+绘制');
assert.ok(map.includes('未点燃不露'), '小地图未点燃不露');
assert.ok(main.includes('DL.Map.drawFog(ctx, s)'), '渲染应画迷雾');
assert.ok(main.includes('s.stations[s.currentStation] = 1'), '旧档传送站点应迁移为已点燃');
// 镜像平铺
assert.ok(map.includes('镜像平铺') && map.includes('flipX'), '地面应镜像平铺消分界线');
assert.ok(!map.includes('rgba(74,58,36,0.22)'), '土黄罩应删除');
// UI 换血 + 布局
const v11 = css.slice(css.indexOf('v11.0 UI 大换血'));
assert.ok(v11.length > 800, '应有 v11 CSS 段');
assert.ok(v11.includes('--stone-900: #111a1f') && v11.includes('--gold-500: #8f7444'), '青石阴刻金令牌');
assert.ok(/\.hud-right \{[^}]*top: calc\(8px/.test(v11) && /\.hud-right \{[^}]*left: calc\(118px/.test(v11), '资源应置顶偏左');
assert.ok(/\.btn-build-open \{ height: 46px/.test(v11), '建造钮应缩小到46');
assert.ok(/#minimap-wrap \{ top: calc\(8px/.test(v11), '小地图应靠最右顶');
assert.ok(!css.includes('#ffd58a'), 'CSS 土黄 #ffd58a 应清零');
// 版本
assert.ok(html.includes('v12.0') && sw.includes("VERSION = '12.0'") && sw.includes('dalingzhu-v12-0'), '版本应统一 12.0');
assert.ok((html.match(/\?v=12\.0/g) || []).length >= 20, '脚本查询串应全 12.0');
console.log('v12.0断言通过 | 迷雾点燃/删传送/斥候/镜像平铺/青石阴刻金/资源置顶');
// 原著纲领：诡石只靠杀诡 / 原著怪 / 种子
const cfgSrc = cfg, mainSrc = main;
assert.ok(cfgSrc.includes("name: '猴头鬼'") && cfgSrc.includes("name: '肉虫诡'") && cfgSrc.includes("name: '轿子女诡'"), '原著三诡应入配置');
assert.ok(!/s\.scrap \+= (gain|loot|sc|30|40|5)/.test(mainSrc), '非击杀来源不应给诡石');
assert.ok(mainSrc.includes('monkeyshroom') && mainSrc.includes('wormseed'), '种子应可获得并存档');
console.log('原著纲领断言通过 | 诡石击杀only/猴头鬼肉虫诡轿子女诡/种子');
