// v24.1 评审 must-fix 小修：怪物立牌/地面降密/黄圈门控/HUD渐进/石头作物建筑统一
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const combat = fs.readFileSync('js/combat.js', 'utf8');
const monsters = fs.readFileSync('js/monsters.js', 'utf8');
const map = fs.readFileSync('js/map.js', 'utf8');
const base = fs.readFileSync('js/base.js', 'utf8');
const paper = fs.readFileSync('js/paper.js', 'utf8');
const main = fs.readFileSync('js/main.js', 'utf8');
const css = fs.readFileSync('css/style.css', 'utf8');

assert.ok(sw.includes("VERSION = '26.1'"), 'sw VERSION 应为 26.1');
assert.ok(html.includes('v26.1') && (html.match(/\?v=26\.1/g) || []).length >= 20, 'index 版本/查询串应全 26.1');

// 1 怪物永远直立：不再按朝向角旋转 sprite，只翻转；体型封顶；名牌 anchor 水平
assert.ok(!combat.includes('ctx.rotate(DL.Iso.angle(e.angle)'), '怪物不得随朝向旋转躺倒');
assert.ok(!combat.includes('ctx.rotate(DL.Iso.angle(cp.angle)'), '尸体不得随朝向旋转');
assert.ok(combat.includes('立牌直立朝镜头') && combat.includes('ctx.scale(flip * vScale, vScale)'), '应翻转立牌');
assert.ok(combat.includes("e.type === 'boss' ? 23 : (e.type === 'dogking' ? 21 : 16.5)"), '普通怪体型封顶、仅精英可大');
assert.ok(combat.includes('DL.Iso.anchor(ctx, e.x, barY)'), '名牌/血条应水平置头顶');
assert.ok(monsters.includes('e._up ? -1 : 0'), '挤出方向应按立牌本地坐标，不用朝向角');

// 2 地面旋涡降密降对比放大、开放弧、营地渐变
assert.ok(paper.includes('Math.PI * 1.65'), '旋涡应为开放弧不闭合成脸');
assert.ok(map.includes('i < 620') && map.includes('rr(38, 86)') && map.includes('rr(0.10, 0.20)'), '旋涡密度/对比降一半以上且放大');
assert.ok(map.includes('createRadialGradient(0, 0, 60, 0, 0, 430)'), '营地内外应径向渐变过渡');
assert.ok(!map.includes("ell(C.CORE_X, C.CORE_Y, 330, 305"), '营地硬边椭圆应删除');

// 3 黄圈门控 + 标签顶层错开远景淡化
assert.ok(map.includes('var active = nearP || state.gatherNode === n'), '金圈仅靠近/选中/采集中');
assert.ok(map.includes('_labels.push') && map.includes('标签顶层'), '资源标签应顶层绘制错开');
assert.ok(map.includes('far: distP > 430'), '远景标签应缩小淡化');

// 4 HUD：小地图默认收起点击展开、手机横屏缩小无框、计数/全景钮避让
assert.ok(html.includes('id="minimap-wrap" class="mm-collapsed"'), '地区小地图默认收小图标');
assert.ok(main.includes("classList.remove('mm-collapsed')"), '点击应展开地区图');
assert.ok(css.includes('#minimap-wrap.mm-collapsed{width:40px!important'), '收起态小图标');
assert.ok(css.includes('@media (orientation:landscape) and (max-height:520px)') && css.includes('.hud-clock{width:38px!important'), '手机横屏 HUD 缩小');
assert.ok(css.includes('.day-box{background:none!important;border:none!important'), '手机横屏天数去框');
assert.ok(css.includes('.night-count{top:calc(58px'), '夜战计数避开顶部距离文字');
assert.ok(css.includes('body:has(#build-panel:not(.hidden)) .btn-zoom-reset'), '面板打开全景钮让位');
// 铁律不回退
assert.ok(css.includes('.core-bars{width:164px!important}'), '资源区宽度铁律不变');
assert.ok(css.includes('.weather-mini,.weather-chip{display:none!important}'), '天气保持删除');
assert.ok(!html.includes('btn-night'), '不得有入夜按钮');

// 5 石头簇/作物降饱和/建筑平面粗描边/血条缩窄
assert.ok(map.includes('不规则石块簇') && base.includes('降饱和灰绿'), '石头簇+作物降饱和');
assert.ok(!base.includes("ctx.fillStyle = '#7ba85f'"), '作物亮绿应删除');
assert.ok(base.includes('血条缩窄贴合、满血不显') && base.includes('b.x - 13, b.y - 27, 26, 3'), '建筑血条缩窄');
assert.ok(!/createLinearGradient\(b\.x - 11/.test(base), '灯塔身渐变应改平面色');
console.log('check_v241 ok | 评审must-fix五条/版本26.1/铁律');
