#!/usr/bin/env python3
"""把 scripts/record-scenes.js 录制的 Canvas 指令光栅化成进度截图。
无浏览器环境下的近似渲染（真实游戏在浏览器 Canvas 里跑同一套绘制代码）。
运行：python3 scripts/render-screenshots.py（仓库根目录）"""
import json, math, os, re
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'screenshots')
os.makedirs(OUT, exist_ok=True)
SERIF = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc'
SANS = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
SANSB = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
for f in (SERIF, SANS, SANSB):
    if not os.path.exists(f):
        SERIF = SANS = SANSB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
        break

def font(path, size):
    return ImageFont.truetype(path, max(8, int(round(size))))

# 符号字体回退：Noto CJK 缺 ☾/❄/↻ 等字形（截图豆腐块），真机靠系统字体回退渲染；
# 光栅化时逐字回退到 DejaVu Sans，模拟真机效果。游戏代码里的生僻字形已换通用字符。
SYM = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
SYMB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
_cmap_cache = {}
def _cmap(path):
    if path not in _cmap_cache:
        try:
            from fontTools.ttLib import TTFont
            _cmap_cache[path] = TTFont(path, fontNumber=0).getBestCmap()
        except Exception:
            _cmap_cache[path] = None
    return _cmap_cache[path]

def _runs(text, fnt):
    """按字形覆盖把文本切成 (子串, 字体) 段：主字体缺字时用 DejaVu。"""
    cmap = _cmap(fnt.path)
    bold = 'Bold' in os.path.basename(fnt.path)
    sym = font(SYMB if bold else SYM, fnt.size)
    runs = []
    for ch in text:
        use = fnt if (cmap is None or ord(ch) in cmap) else sym
        if runs and runs[-1][1] is use:
            runs[-1][0] += ch
        else:
            runs.append([ch, use])
    return runs

class DrawProxy:
    """ImageDraw 代理：text/textlength 走字体回退，其余透传。"""
    def __init__(self, d):
        self._d = d
    def __getattr__(self, name):
        return getattr(self._d, name)
    def textlength(self, text, font=None, **kw):
        return sum(self._d.textlength(s, font=f) for s, f in _runs(text, font))
    def text(self, xy, text, font=None, fill=None, anchor=None, **kw):
        runs = _runs(text, font)
        widths = [self._d.textlength(s, font=f) for s, f in runs]
        total = sum(widths)
        x, y = xy
        a = anchor or 'la'
        if a[0] == 'm':
            x -= total / 2
        elif a[0] == 'r':
            x -= total
        for (s, f), w in zip(runs, widths):
            self._d.text((x, y), s, font=f, fill=fill, anchor='l' + a[1], **kw)
            x += w

def parse_color(c, alpha=1.0):
    if isinstance(c, dict):
        return None
    c = str(c).strip()
    m = re.match(r'rgba?\(([^)]+)\)', c)
    if m:
        parts = [float(x) for x in m.group(1).split(',')]
        a = parts[3] if len(parts) > 3 else 1.0
        return (int(parts[0]), int(parts[1]), int(parts[2]), int(255 * a * alpha))
    if c.startswith('#'):
        h = c[1:]
        if len(h) == 3:
            h = ''.join(ch * 2 for ch in h)
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(255 * alpha))
    named = {'white': (255, 255, 255), 'black': (0, 0, 0), 'transparent': (0, 0, 0)}
    rgb = named.get(c, (255, 0, 255))
    return rgb + (int(255 * alpha) if c != 'transparent' else 0,)

def grad_color_at(stops, t):
    t = min(1.0, max(0.0, t))
    stops = sorted(stops)
    for i in range(len(stops) - 1):
        o0, c0 = stops[i]; o1, c1 = stops[i + 1]
        if o0 <= t <= o1:
            f = 0 if o1 == o0 else (t - o0) / (o1 - o0)
            a = parse_color(c0); b = parse_color(c1)
            return tuple(int(a[k] + (b[k] - a[k]) * f) for k in range(4))
    return parse_color(stops[-1][1])

def apply_gradient(base, mask, grad, alpha, comp, sx, sy):
    """mask: L 图（形状）；按渐变生成 RGBA 并合成到 base。"""
    bbox = mask.getbbox()
    if not bbox:
        return base
    x0, y0, x1, y1 = bbox
    w, h = x1 - x0, y1 - y0
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    if grad.get('__grad') == 'radial':
        cx, cy, r = grad['cx'] * sx, grad['cy'] * sy, max(1.0, grad['r'] * sx)
        t = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r
    else:
        gx0, gy0, gx1, gy1 = grad['x0'] * sx, grad['y0'] * sy, grad['x1'] * sx, grad['y1'] * sy
        dx, dy = gx1 - gx0, gy1 - gy0
        denom = max(1.0, dx * dx + dy * dy)
        t = ((xx - gx0) * dx + (yy - gy0) * dy) / denom
    t = np.clip(t, 0, 1)
    stops = sorted(grad['stops'])
    cols = [parse_color(c) for _, c in stops]
    offs = [o for o, _ in stops]
    rgba = np.zeros((h, w, 4), dtype=np.float32)
    for k in range(4):
        rgba[..., k] = np.interp(t, offs, [c[k] for c in cols])
    m = np.asarray(mask.crop(bbox)).astype(np.float32) / 255.0
    rgba[..., 3] *= m * alpha
    overlay = Image.fromarray(rgba.astype(np.uint8), 'RGBA')
    if comp == 'lighter':
        region = base.crop(bbox).convert('RGBA')
        arr = np.asarray(region).astype(np.float32)
        ov = np.asarray(overlay).astype(np.float32)
        add = ov[..., :3] * (ov[..., 3:4] / 255.0)
        arr[..., :3] = np.clip(arr[..., :3] + add, 0, 255)
        base.paste(Image.fromarray(arr.astype(np.uint8), 'RGBA'), (x0, y0))
    else:
        base.alpha_composite(overlay, (x0, y0))
    return base

def draw_ops(ops, W, H, sx, sy):
    img = Image.new('RGBA', (W, H), (6, 9, 15, 255))
    for op in ops:
        alpha = op.get('alpha', 1.0)
        if alpha <= 0:
            continue
        comp = op.get('comp', 'source-over')
        if op['k'] == 'text':
            col = parse_color(op['style'], alpha)
            if not col or col[3] == 0:
                continue
            d = DrawProxy(ImageDraw.Draw(img, 'RGBA'))
            f = font(SANSB if op.get('bold') else SANS, op['size'] * sx)
            anchor = {'center': 'ms', 'right': 'rs', 'left': 'ls'}.get(op.get('align', 'left'), 'ls')
            # 文字描边阴影
            d.text((op['x'] * sx + 1, op['y'] * sy + 1), op['text'], font=f,
                   fill=(0, 0, 0, int(col[3] * 0.75)), anchor=anchor)
            d.text((op['x'] * sx, op['y'] * sy), op['text'], font=f, fill=col, anchor=anchor)
            continue
        # 形状蒙版
        mask = Image.new('L', (W, H), 0)
        md = ImageDraw.Draw(mask)
        for sub in op['path']:
            pts = [(x * sx, y * sy) for x, y in sub['pts']]
            if len(pts) < 2:
                continue
            if op['k'] == 'fill':
                if len(pts) >= 3:
                    md.polygon(pts, fill=255)
            else:
                width = max(1, int(round(op.get('width', 1) * sx)))
                dash = op.get('dash') or []
                if dash:
                    draw_dashed(md, pts, dash, sx, width, sub.get('closed'))
                else:
                    md.line(pts + ([pts[0]] if sub.get('closed') else []), fill=255, width=width, joint='curve')
        style = op['style']
        if isinstance(style, dict):
            img = apply_gradient(img, mask, style, alpha, comp, sx, sy)
        else:
            col = parse_color(style, alpha)
            if not col or col[3] == 0:
                continue
            if comp == 'lighter':
                overlay = Image.new('RGBA', (W, H), col[:3] + (255,))
                overlay.putalpha(mask.point(lambda v: int(v * col[3] / 255)))
                arr = np.asarray(img).astype(np.float32)
                ov = np.asarray(overlay).astype(np.float32)
                arr[..., :3] = np.clip(arr[..., :3] + ov[..., :3] * (ov[..., 3:4] / 255.0), 0, 255)
                img = Image.fromarray(arr.astype(np.uint8), 'RGBA')
            else:
                overlay = Image.new('RGBA', (W, H), col[:3] + (255,))
                overlay.putalpha(mask.point(lambda v: int(v * col[3] / 255)))
                img.alpha_composite(overlay)
    return img

def draw_dashed(md, pts, dash, sx, width, closed):
    seq = pts + ([pts[0]] if closed else [])
    pattern = [max(1.0, d * sx) for d in dash]
    if len(pattern) % 2:
        pattern = pattern * 2
    idx, remain, on = 0, pattern[0], True
    for i in range(len(seq) - 1):
        x0, y0 = seq[i]; x1, y1 = seq[i + 1]
        seg = math.hypot(x1 - x0, y1 - y0)
        if seg == 0:
            continue
        ux, uy = (x1 - x0) / seg, (y1 - y0) / seg
        pos = 0.0
        while pos < seg:
            step = min(remain, seg - pos)
            if on:
                md.line([(x0 + ux * pos, y0 + uy * pos),
                         (x0 + ux * (pos + step), y0 + uy * (pos + step))], fill=255, width=width)
            pos += step; remain -= step
            if remain <= 0.01:
                idx = (idx + 1) % len(pattern); remain = pattern[idx]; on = not on

# ---------------- 游戏截图（横屏 1280x720 + v4.4 玻璃细栏 UI） ----------------
def game_shot(scene, name):
    SS = 2
    W, H = 1280 * SS, 720 * SS
    img = draw_ops(scene['ops'], W, H, W / 1600, H / 900)
    d = DrawProxy(ImageDraw.Draw(img, 'RGBA'))
    hud = scene['hud']
    night = '永夜' in hud['phase']
    def glass(x, y, w, h, r=16, fill=(10, 15, 24, 132), border=(255, 255, 255, 34)):
        ov = Image.new('RGBA', img.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle([x * SS, y * SS, (x + w) * SS, (y + h) * SS], radius=r * SS,
                             fill=fill, outline=border, width=max(1, SS))
        img.alpha_composite(ov)
    # 顶部浮动玻璃细栏
    glass(12, 10, 1256, 52)
    d.text((34 * SS, 36 * SS), '第', font=font(SANS, 13 * SS), fill=(147, 163, 182, 255), anchor='lm')
    d.text((58 * SS, 35 * SS), str(hud['day']), font=font(SERIF, 26 * SS), fill=(255, 213, 138, 255), anchor='mm')
    d.text((80 * SS, 36 * SS), '夜', font=font(SANS, 13 * SS), fill=(147, 163, 182, 255), anchor='lm')
    # 中：阶段胶囊 + 计时 + 提示，按文字实测宽度顺序排布（旧固定坐标会互相重叠）；
    # 整组左缘不压天数、右缘不压资源栏（782 起），进度细线与整组等宽。
    f_phase, f_clock, f_remain = font(SANSB, 14 * SS), font(SANSB, 15 * SS), font(SANS, 11 * SS)
    pill_w = d.textlength(hud['phase'], font=f_phase) / SS + 28
    clock_w = d.textlength(hud['clock'], font=f_clock) / SS
    remain_w = d.textlength(hud['remain'], font=f_remain) / SS if hud.get('remain') else 0
    group_w = pill_w + 12 + clock_w + (10 + remain_w if remain_w else 0)
    gx = max(190, min(500 - group_w / 2, 770 - group_w))
    # 图案化钟表盘（v5.5）：昼弧上/夜弧下，日月随进度转动
    import math as _m
    _cx, _cy, _r = (gx - 38) * SS, 37 * SS, 27 * SS
    d.ellipse([_cx-_r, _cy-_r, _cx+_r, _cy+_r], fill=(10,16,28,235), outline=(232,180,90,255), width=2*SS)
    d.arc([_cx-_r+5*SS, _cy-_r+5*SS, _cx+_r-5*SS, _cy+_r-5*SS], 180, 360, fill=(255,180,80,255), width=4*SS)
    d.arc([_cx-_r+5*SS, _cy-_r+5*SS, _cx+_r-5*SS, _cy+_r-5*SS], 0, 180, fill=(110,160,240,255), width=4*SS)
    _prog = hud.get('progress', 0.5)
    _ang = _m.radians(-90 + (_prog*180 if not night else 90+_prog*180))
    # 白天 progress=白天流逝比(0=06时左,1=18时右)；夜晚 progress=已清比
    if not night: _ang = _m.radians(180 + _prog*180)
    else: _ang = _m.radians(_prog*180)
    _sx, _sy = _cx + _m.cos(_ang)*17*SS, _cy + _m.sin(_ang)*17*SS
    _mx, _my = _cx - _m.cos(_ang)*17*SS, _cy - _m.sin(_ang)*17*SS
    d.line([_cx, _cy, _sx, _sy], fill=(255,213,138,255), width=2*SS)
    d.ellipse([_sx-6*SS, _sy-6*SS, _sx+6*SS, _sy+6*SS], fill=(255,200,90,255), outline=(255,240,200,255), width=SS)
    d.ellipse([_mx-5*SS, _my-5*SS, _mx+5*SS, _my+5*SS], fill=(190,215,245,255))
    d.ellipse([_cx-2*SS, _cy-2*SS, _cx+2*SS, _cy+2*SS], fill=(255,213,138,255))
    d.rounded_rectangle([gx * SS, 20 * SS, (gx + pill_w) * SS, 44 * SS], radius=12 * SS,
                        fill=(110, 150, 230, 36) if night else (240, 180, 94, 34),
                        outline=(130, 168, 240, 120) if night else (240, 180, 94, 115), width=SS)
    d.text(((gx + pill_w / 2) * SS, 32 * SS), hud['phase'], font=f_phase,
           fill=(156, 194, 255, 255) if night else (255, 213, 138, 255), anchor='mm')
    d.text(((gx + pill_w + 12) * SS, 32 * SS), hud['clock'], font=f_clock,
           fill=(232, 240, 249, 255), anchor='lm')
    if remain_w:
        d.text(((gx + pill_w + 12 + clock_w + 10) * SS, 33 * SS), hud['remain'], font=f_remain,
               fill=(156, 194, 255, 255) if night else (180, 196, 214, 255), anchor='lm')
    glass(gx, 50, group_w, 4, r=2, fill=(255, 255, 255, 30), border=(255, 255, 255, 0))
    prog = hud.get('progress', 0.5)
    d.rounded_rectangle([gx * SS, 50 * SS, (gx + group_w * prog) * SS, 54 * SS], radius=2 * SS,
                        fill=(110, 160, 240, 255) if night else (255, 213, 138, 255))
    sxp = gx + group_w * prog
    d.ellipse([(sxp - 7) * SS, 45 * SS, (sxp + 7) * SS, 59 * SS],
              fill=(156, 194, 255, 255) if night else (255, 213, 138, 255))
    d.text((sxp * SS, 52 * SS), '☾' if night else '☀', font=font(SANSB, 10 * SS),
           fill=(16, 22, 34, 255), anchor='mm')
    # 右：资源色点+数字胶囊
    res = [(hud['wood'], (111, 191, 127)), (hud['stone'], (169, 184, 202)), (hud['scrap'], (255, 90, 78))]
    x = 782
    for val, col in res:
        glass(x, 20, 62, 32, r=16, fill=(255, 255, 255, 14), border=(255, 255, 255, 26))
        d.ellipse([(x + 11) * SS, 29 * SS, (x + 21) * SS, 39 * SS], fill=col + (255,))
        d.text(((x + 52) * SS, 36 * SS), str(val), font=font(SANSB, 15 * SS), fill=(242, 247, 252, 255), anchor='rm')
        x += 68
    # 诡火 / 护罩小血条
    def bar_chip(x, label, val, ratio, col):
        glass(x, 17, 132, 38, r=12, fill=(255, 255, 255, 10), border=(255, 255, 255, 26))
        d.text(((x + 10) * SS, 29 * SS), label, font=font(SANS, 11 * SS), fill=(147, 163, 182, 255), anchor='lm')
        d.text(((x + 122) * SS, 29 * SS), val, font=font(SANSB, 12 * SS), fill=col + (255,), anchor='rm')
        d.rounded_rectangle([(x + 10) * SS, 42 * SS, (x + 122) * SS, 46 * SS], radius=2 * SS, fill=(255, 255, 255, 26))
        d.rounded_rectangle([(x + 10) * SS, 42 * SS, (x + 10 + 112 * max(0.02, ratio)) * SS, 46 * SS],
                            radius=2 * SS, fill=col + (255,))
    bar_chip(992, '诡火祭坛', hud['core'], 1.0, (255, 180, 94))
    sr = hud['shieldRatio']
    bar_chip(1132, '庇护罩', hud['shield'], sr, (143, 212, 255) if sr > 0.3 else (255, 150, 120))
    # 底部浮动玻璃细栏（夜里建造栏收起，只剩右下小胶囊）
    if night:
        glass(1052, 656, 216, 52)
        d.text((1080 * SS, 682 * SS), '存档', font=font(SANSB, 14 * SS), fill=(255, 230, 187, 255), anchor='mm')
        d.text((1140 * SS, 682 * SS), '♪', font=font(SANSB, 17 * SS), fill=(220, 232, 246, 255), anchor='mm')
        d.text((1210 * SS, 682 * SS), '守夜中', font=font(SANSB, 14 * SS), fill=(156, 194, 255, 255), anchor='mm')
    else:
        glass(12, 656, 1256, 52)
        cards = [('箭塔', '木18 石10'), ('城墙', '木6 石16'), ('灯塔', '诡石8'),
                 ('添薪', '木10 石5'), ('炮塔', '溅射'), ('寒霜塔', '减速'),
                 ('药棚', '回罩'), ('仓库', '增产'), ('扩建·城镇', '槽位+2')]
        x = 20
        for name_c, cost in cards:
            glass(x, 663, 92, 38, r=10, fill=(255, 255, 255, 12), border=(255, 255, 255, 28))
            d.text(((x + 46) * SS, 676 * SS), name_c, font=font(SANSB, 12 * SS), fill=(238, 244, 251, 255), anchor='mm')
            d.text(((x + 46) * SS, 692 * SS), cost, font=font(SANS, 9 * SS), fill=(182, 161, 126, 255), anchor='mm')
            x += 97
        glass(900, 663, 104, 38, r=12, fill=(61, 44, 23, 200), border=(232, 179, 75, 140))
        d.text((952 * SS, 682 * SS), '入城走走', font=font(SANSB, 13 * SS), fill=(255, 213, 138, 255), anchor='mm')
        glass(1012, 663, 104, 38, r=12, fill=(36, 54, 92, 210), border=(160, 190, 255, 140))
        d.text((1064 * SS, 682 * SS), '入 夜', font=font(SANSB, 15 * SS), fill=(219, 232, 255, 255), anchor='mm')
        d.text((1150 * SS, 682 * SS), '存档', font=font(SANSB, 13 * SS), fill=(255, 230, 187, 255), anchor='mm')
        d.text((1210 * SS, 682 * SS), '♪', font=font(SANSB, 16 * SS), fill=(220, 232, 246, 255), anchor='mm')
    # 天气牌 + 图鉴钮
    if hud.get('weather'):
        ww = d.textlength(hud['weather'], font=font(SANSB, 12 * SS)) / SS + 28
        glass(1264 - ww, 118, ww, 32, r=16, fill=(10, 15, 24, 150), border=(190, 210, 235, 90))
        d.text(((1264 - ww / 2) * SS, 134 * SS), hud['weather'], font=font(SANSB, 12 * SS), fill=(223, 232, 242, 255), anchor='mm')
    glass(1196, 72, 68, 32, r=8, fill=(10, 15, 24, 150), border=(190, 210, 235, 90))
    d.text((1230 * SS, 88 * SS), '图 鉴', font=font(SANSB, 13 * SS), fill=(223, 232, 242, 255), anchor='mm')
    if night:
        d.ellipse([1186 * SS, 526 * SS, 1262 * SS, 602 * SS], fill=(120, 45, 20, 225),
                  outline=(255, 190, 110, 220), width=2 * SS)
        d.text((1224 * SS, 560 * SS), '燃火斩', font=font(SANSB, 16 * SS), fill=(255, 225, 176, 255), anchor='mm')
        d.text((1224 * SS, 584 * SS), 'Q', font=font(SANSB, 12 * SS), fill=(255, 213, 138, 255), anchor='mm')
    # 右下小钮组：横屏胶囊 + 收起圆钮（+ 缩放时回全景）
    glass(1092, 606, 104, 36, r=18, fill=(10, 15, 24, 150), border=(255, 213, 138, 115))
    d.text((1144 * SS, 624 * SS), '↻ 横屏游玩', font=font(SANSB, 12 * SS), fill=(255, 230, 187, 255), anchor='mm')
    d.ellipse([1208 * SS, 604 * SS, 1248 * SS, 644 * SS], fill=(10, 15, 24, 150), outline=(255, 255, 255, 46), width=SS)
    d.text((1228 * SS, 622 * SS), '∨', font=font(SANSB, 18 * SS), fill=(255, 230, 187, 255), anchor='mm')
    if scene.get('zoomed'):
        glass(1156, 560, 92, 36, r=18, fill=(10, 15, 24, 150), border=(255, 213, 138, 115))
        d.text((1202 * SS, 578 * SS), '◎ 全景', font=font(SANSB, 12 * SS), fill=(255, 230, 187, 255), anchor='mm')
    # 建筑信息面板（缩放场景展示）
    if scene.get('panel'):
        glass(24, 392, 218, 196, r=16, fill=(10, 15, 24, 184), border=(255, 213, 138, 90))
        d.text((40 * SS, 416 * SS), '箭塔', font=font(SERIF, 19 * SS), fill=(255, 233, 189, 255), anchor='lm')
        glass(104, 404, 52, 24, r=12, fill=(240, 180, 94, 36), border=(255, 213, 138, 128))
        d.text((130 * SS, 416 * SS), 'Lv.2', font=font(SANSB, 12 * SS), fill=(255, 213, 138, 255), anchor='mm')
        d.text((222 * SS, 416 * SS), '×', font=font(SANSB, 13 * SS), fill=(223, 232, 242, 255), anchor='mm')
        glass(40, 436, 186, 5, r=2, fill=(255, 255, 255, 30), border=(255, 255, 255, 0))
        d.rounded_rectangle([40 * SS, 436 * SS, (40 + 186 * 0.82) * SS, 441 * SS], radius=2 * SS, fill=(150, 200, 120, 255))
        rows = [('血量', '100 / 120'), ('攻击', '14.2'), ('射程', '212'), ('索敌', '精英优先')]
        ry = 458
        for k, v in rows:
            d.text((40 * SS, ry * SS), k, font=font(SANS, 12 * SS), fill=(147, 163, 182, 255), anchor='lm')
            d.text((226 * SS, ry * SS), v, font=font(SANSB, 12 * SS), fill=(238, 244, 251, 255), anchor='rm')
            ry += 22
        d.rounded_rectangle([40 * SS, 540 * SS, 226 * SS, 574 * SS], radius=11 * SS, fill=(237, 169, 78, 255))
        d.text((133 * SS, 557 * SS), '升级 Lv.3 · 木27 石15 诡石6', font=font(SANSB, 12 * SS), fill=(26, 18, 6, 255), anchor='mm')
    # 行动提示小胶囊
    if hud.get('action'):
        tw = d.textlength(hud['action'], font=font(SANSB, 13 * SS)) / SS + 36
        glass(24, 606, tw, 34, r=17, fill=(10, 15, 24, 150), border=(255, 213, 138, 90))
        d.text(((24 + tw / 2) * SS, 623 * SS), hud['action'], font=font(SANSB, 13 * SS),
               fill=(255, 230, 187, 255), anchor='mm')
        glass(24, 566, 76, 32, r=16, fill=(58, 26, 18, 165), border=(255, 150, 120, 150))
        d.text((62 * SS, 582 * SS), '× 停下', font=font(SANSB, 12 * SS), fill=(255, 217, 204, 255), anchor='mm')
    if scene.get('banner'):
        main_t, sub = scene['banner']
        d.text((640 * SS + 2, 150 * SS + 2), main_t, font=font(SERIF, 54 * SS), fill=(0, 0, 0, 200), anchor='mm')
        d.text((640 * SS, 150 * SS), main_t, font=font(SERIF, 54 * SS), fill=(255, 226, 170, 255), anchor='mm')
        d.text((640 * SS, 196 * SS), sub, font=font(SANS, 19 * SS), fill=(220, 232, 246, 255), anchor='mm')
    img = img.resize((1280, 720), Image.LANCZOS)
    path = os.path.join(OUT, name)
    img.convert('RGB').save(path, quality=92)
    print('saved', path)
    return img

# ---------------- 首页截图（竖屏/横屏） ----------------
def cover(im, W, H, focus_y=0.62):
    scale = max(W / im.width, H / im.height)
    nw, nh = int(im.width * scale), int(im.height * scale)
    im = im.resize((nw, nh), Image.LANCZOS)
    x = (nw - W) // 2
    y = int((nh - H) * focus_y)
    return im.crop((x, y, x + W, y + H))

def title_shot(W, H, name, landscape=False):
    SS = 2
    bg = Image.open(os.path.join(ROOT, 'assets', 'title_bg.jpg')).convert('RGB')
    img = cover(bg, W * SS, H * SS, 0.66 if landscape else 0.5).convert('RGBA')
    # 暗角
    vig = Image.new('L', (W * SS, H * SS), 0)
    vd = ImageDraw.Draw(vig)
    vd.ellipse([-W * 0.25 * SS, -H * 0.2 * SS, W * 1.25 * SS, H * 1.05 * SS], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(90 * SS))
    dark = Image.new('RGBA', (W * SS, H * SS), (3, 5, 10, 235))
    img = Image.composite(img, dark, vig.point(lambda v: int(v * 0.92 + 20)))
    d = DrawProxy(ImageDraw.Draw(img, 'RGBA'))
    cx = W // 2
    top = int(H * (0.10 if landscape else 0.16))
    d.text((cx * SS, top * SS), '第 一 章 · 朔 风 荒 原', font=font(SANS, 13 * SS),
           fill=(240, 180, 94, 255), anchor='mm')
    logo = Image.open(os.path.join(ROOT, 'assets', 'title_logo.png')).convert('RGBA')
    lw = int(min(430 if landscape else 330, W * 0.86) * SS)
    lh = int(logo.height * lw / logo.width)
    logo = logo.resize((lw, lh), Image.LANCZOS)
    img.alpha_composite(logo, (cx * SS - lw // 2, (top + 16) * SS))
    d = DrawProxy(ImageDraw.Draw(img, 'RGBA'))
    y = top + 16 + lh // SS
    d.text((cx * SS, (y + 16) * SS), '永 夜 庇 护 所', font=font(SERIF, 19 * SS),
           fill=(219, 230, 242, 255), anchor='mm')
    d.text((cx * SS, (y + 44) * SS), '火还亮着，就还有人活着。', font=font(SANS, 13 * SS),
           fill=(214, 225, 238, 220), anchor='mm')
    by = y + 78
    # 点火守夜（金）+ 领主手册（描边）
    bw1, bw2, bh, gap = 168, 132, 48, 14
    x0 = cx - (bw1 + gap + bw2) // 2
    d.rounded_rectangle([x0 * SS, by * SS, (x0 + bw1) * SS, (by + bh) * SS], radius=6 * SS,
                        fill=(240, 180, 94, 255), outline=(255, 226, 170, 255), width=SS)
    d.text(((x0 + bw1 / 2) * SS, (by + bh / 2) * SS), '点 火 守 夜', font=font(SANSB, 17 * SS),
           fill=(28, 18, 6, 255), anchor='mm')
    x1 = x0 + bw1 + gap
    d.rounded_rectangle([x1 * SS, by * SS, (x1 + bw2) * SS, (by + bh) * SS], radius=6 * SS,
                        fill=(10, 15, 24, 160), outline=(210, 225, 240, 110), width=SS)
    d.text(((x1 + bw2 / 2) * SS, (by + bh / 2) * SS), '领主手册', font=font(SANS, 16 * SS),
           fill=(230, 238, 247, 255), anchor='mm')
    d.text((cx * SS, (by + bh + 26) * SS), '尚无记录 · 火还未点亮', font=font(SANS, 12 * SS),
           fill=(170, 186, 204, 200), anchor='mm')
    # 唯一横屏提示（小字）+ 横屏按钮（小）
    hint = '横屏玩更爽：点右下「横屏游玩」不用转手机；Safari 分享 → 添加到主屏幕可全屏' if landscape else '横屏玩更爽：点右下「横屏游玩」不用转手机'
    hf = font(SANS, 11 * SS)
    tw = d.textlength(hint, font=hf) / SS
    hx = cx - tw / 2 - 14
    d.rounded_rectangle([hx * SS, (H - 40) * SS, (hx + tw + 28) * SS, (H - 12) * SS], radius=14 * SS,
                        fill=(8, 11, 18, 165), outline=(255, 213, 138, 80), width=SS)
    d.text((cx * SS, (H - 26) * SS), hint, font=hf, fill=(255, 230, 187, 230), anchor='mm')
    btn = '↻ 横屏游玩'
    bf = font(SANSB, 12 * SS)
    btw = d.textlength(btn, font=bf) / SS + 30
    bx = W - 16 - btw
    d.rounded_rectangle([bx * SS, (H - 82) * SS, (bx + btw) * SS, (H - 50) * SS], radius=16 * SS,
                        fill=(240, 180, 94, 255), outline=(255, 213, 138, 230), width=SS)
    d.text(((bx + btw / 2) * SS, (H - 66) * SS), btn, font=bf, fill=(26, 18, 6, 255), anchor='mm')
    img = img.resize((W, H), Image.LANCZOS)
    path = os.path.join(OUT, name)
    img.convert('RGB').save(path, quality=92)
    print('saved', path)

def codex_shot(name):
    W, H, SS = 1280, 720, 2
    img = Image.new('RGBA', (W * SS, H * SS), (6, 10, 18, 255))
    d = DrawProxy(ImageDraw.Draw(img, 'RGBA'))
    d.rounded_rectangle([90 * SS, 46 * SS, 1190 * SS, 674 * SS], radius=18 * SS,
                        fill=(16, 24, 40, 255), outline=(255, 213, 138, 130), width=2 * SS)
    d.text((130 * SS, 92 * SS), '诡 物 图 鉴', font=font(SERIF, 30 * SS), fill=(255, 213, 138, 255), anchor='lm')
    d.text((1150 * SS, 92 * SS), '已解锁 6 / 8（击杀解锁）', font=font(SANS, 14 * SS), fill=(157, 180, 204, 255), anchor='rm')
    cards = [('尸犬', '普通 · 击杀 86', True), ('猎尸犬', '普通 · 击杀 41', True),
             ('雾行者', '进阶 · 击杀 18', True), ('独眼巨诡', '进阶 · 击杀 9', True),
             ('裂口诡', '进阶 · 击杀 7', True), ('骨翼诡', '危险 · 击杀 5', True),
             ('尸犬王·獠', '精英 · 未遇见', False), ('诡将·无面', '首领 · 未遇见', False)]
    for i, (nm, sub, got) in enumerate(cards):
        x = 130 + (i % 4) * 262
        y = 132 + (i // 4) * 168
        d.rounded_rectangle([x * SS, y * SS, (x + 238) * SS, (y + 146) * SS], radius=14 * SS,
                            fill=(28, 38, 56, 255) if got else (18, 26, 40, 255),
                            outline=(255, 213, 138, 160) if i == 5 else (190, 210, 235, 60), width=2 * SS)
        d.text(((x + 119) * SS, (y + 52) * SS), '诡' if got else '？', font=font(SERIF, 52 * SS),
               fill=(255, 150, 120, 255) if got else (120, 135, 155, 255), anchor='mm')
        d.text(((x + 119) * SS, (y + 104) * SS), nm if got else '？？？', font=font(SANSB, 19 * SS),
               fill=(238, 244, 251, 255) if got else (140, 155, 175, 255), anchor='mm')
        d.text(((x + 119) * SS, (y + 128) * SS), sub, font=font(SANS, 12 * SS), fill=(157, 180, 204, 255), anchor='mm')
    d.rounded_rectangle([130 * SS, 486 * SS, 1150 * SS, 640 * SS], radius=14 * SS,
                        fill=(42, 36, 24, 255), outline=(255, 213, 138, 80), width=SS)
    d.text((156 * SS, 522 * SS), '骨翼诡（危险） · 血量 132 · 速度 94 · 攻击 17 · 掉落 诡石×3',
           font=font(SANSB, 17 * SS), fill=(255, 233, 189, 255), anchor='lm')
    d.text((156 * SS, 562 * SS), '弱点：箭塔 · 燃火斩', font=font(SANSB, 15 * SS), fill=(255, 213, 138, 255), anchor='lm')
    d.text((156 * SS, 600 * SS), '骨翼诡能飞越庇护罩，直接扑向建筑与诡火。罩再厚也挡不住它，只能靠塔和你。',
           font=font(SANS, 15 * SS), fill=(220, 232, 246, 255), anchor='lm')
    img = img.resize((W, H), Image.LANCZOS)
    path = os.path.join(OUT, name)
    img.convert('RGB').save(path, quality=92)
    print('saved', path)

def main():
    import sys
    prefix = sys.argv[1] if len(sys.argv) > 1 else 'v5'
    only = set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None
    scenes = json.load(open('/tmp/dalord-scenes.json'))
    def want(name):
        return only is None or name in only
    day = game_shot(scenes['day'], prefix + '-01-day-village-snow.png') if want('day') else None
    if want('zoom'):
        game_shot(scenes['zoom'], prefix + '-02-camp-closeup.png')
    night = game_shot(scenes['night'], prefix + '-03-night-bloodmoon.png') if want('night') else None
    if want('monsters'):
        game_shot(scenes['monsters'], prefix + '-04-monsters.png')
    if want('npc'):
        game_shot(scenes['npc'], prefix + '-05-npc-impostor.png')
    if want('codex'):
        codex_shot(prefix + '-06-codex.png')
    if want('title'):
        title_shot(1280, 720, prefix + '-07-title.png', landscape=True)
    if day is None or night is None:
        return
    hud_img = Image.new('RGB', (1280, 204), (5, 8, 14))
    hud_img.paste(night.crop((0, 0, 1280, 84)), (0, 0))
    hud_img.paste(day.crop((0, 600, 1280, 720)), (0, 84))
    hud_img.save(os.path.join(OUT, prefix + '-08-hud-buildbar.png'))
    print('saved hud closeup')

if __name__ == '__main__':
    main()
