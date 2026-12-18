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
            d = ImageDraw.Draw(img, 'RGBA')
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
    img = draw_ops(scene['ops'], W, H, W / 1280, H / 720)
    d = ImageDraw.Draw(img, 'RGBA')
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
    # 中：阶段胶囊 + 时钟 + 进度细线
    cx = 500
    d.rounded_rectangle([(cx - 170) * SS, 20 * SS, (cx - 38) * SS, 44 * SS], radius=12 * SS,
                        fill=(110, 150, 230, 36) if night else (240, 180, 94, 34),
                        outline=(130, 168, 240, 120) if night else (240, 180, 94, 115), width=SS)
    d.text(((cx - 104) * SS, 32 * SS), hud['phase'], font=font(SANSB, 14 * SS),
           fill=(156, 194, 255, 255) if night else (255, 213, 138, 255), anchor='mm')
    d.text(((cx - 26) * SS, 32 * SS), hud['clock'], font=font(SANSB, 15 * SS),
           fill=(232, 240, 249, 255), anchor='lm')
    if hud.get('remain'):
        d.text(((cx + 30) * SS, 33 * SS), hud['remain'], font=font(SANS, 11 * SS),
               fill=(156, 194, 255, 255) if night else (180, 196, 214, 255), anchor='lm')
    glass(cx - 150, 50, 220, 4, r=2, fill=(255, 255, 255, 30), border=(255, 255, 255, 0))
    prog = hud.get('progress', 0.5)
    d.rounded_rectangle([(cx - 150) * SS, 50 * SS, (cx - 150 + 220 * prog) * SS, 54 * SS], radius=2 * SS,
                        fill=(110, 160, 240, 255) if night else (255, 213, 138, 255))
    sxp = cx - 150 + 220 * prog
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
        cards = [('箭塔', '木18 石10'), ('石砌城墙', '木6 石16'),
                 ('诡火灯塔', '木14 石10 诡石8'), ('添薪续火', '木10 石5 诡石2')]
        x = 24
        for name_c, cost in cards:
            glass(x, 663, 196, 38, r=12, fill=(255, 255, 255, 12), border=(255, 255, 255, 28))
            d.text(((x + 98) * SS, 676 * SS), name_c, font=font(SANSB, 14 * SS), fill=(238, 244, 251, 255), anchor='mm')
            d.text(((x + 98) * SS, 692 * SS), cost, font=font(SANS, 10 * SS), fill=(182, 161, 126, 255), anchor='mm')
            x += 202
        glass(844, 663, 118, 38, r=12, fill=(61, 44, 23, 200), border=(232, 179, 75, 140))
        d.text((903 * SS, 682 * SS), '入城走走', font=font(SANSB, 14 * SS), fill=(255, 213, 138, 255), anchor='mm')
        glass(970, 663, 118, 38, r=12, fill=(36, 54, 92, 210), border=(160, 190, 255, 140))
        d.text((1029 * SS, 682 * SS), '入 夜', font=font(SANSB, 15 * SS), fill=(219, 232, 255, 255), anchor='mm')
        d.text((1124 * SS, 682 * SS), '存档', font=font(SANSB, 13 * SS), fill=(255, 230, 187, 255), anchor='mm')
        d.text((1186 * SS, 682 * SS), '♪', font=font(SANSB, 16 * SS), fill=(220, 232, 246, 255), anchor='mm')
    # 右下小钮组：横屏胶囊 + 收起圆钮（+ 缩放时回全景）
    glass(1092, 606, 104, 36, r=18, fill=(10, 15, 24, 150), border=(255, 213, 138, 115))
    d.text((1144 * SS, 624 * SS), '↻ 横屏游玩', font=font(SANSB, 12 * SS), fill=(255, 230, 187, 255), anchor='mm')
    d.ellipse([1208 * SS, 604 * SS, 1248 * SS, 644 * SS], fill=(10, 15, 24, 150), outline=(255, 255, 255, 46), width=SS)
    d.text((1228 * SS, 622 * SS), '⌄', font=font(SANSB, 18 * SS), fill=(255, 230, 187, 255), anchor='mm')
    if scene.get('zoomed'):
        glass(1156, 560, 92, 36, r=18, fill=(10, 15, 24, 150), border=(255, 213, 138, 115))
        d.text((1202 * SS, 578 * SS), '⌂ 全景', font=font(SANSB, 12 * SS), fill=(255, 230, 187, 255), anchor='mm')
    # 建筑信息面板（缩放场景展示）
    if scene.get('panel'):
        glass(24, 392, 218, 196, r=16, fill=(10, 15, 24, 184), border=(255, 213, 138, 90))
        d.text((40 * SS, 416 * SS), '箭塔', font=font(SERIF, 19 * SS), fill=(255, 233, 189, 255), anchor='lm')
        glass(104, 404, 52, 24, r=12, fill=(240, 180, 94, 36), border=(255, 213, 138, 128))
        d.text((130 * SS, 416 * SS), 'Lv.2', font=font(SANSB, 12 * SS), fill=(255, 213, 138, 255), anchor='mm')
        d.text((222 * SS, 416 * SS), '✕', font=font(SANSB, 13 * SS), fill=(223, 232, 242, 255), anchor='mm')
        glass(40, 436, 186, 5, r=2, fill=(255, 255, 255, 30), border=(255, 255, 255, 0))
        d.rounded_rectangle([40 * SS, 436 * SS, (40 + 186 * 0.82) * SS, 441 * SS], radius=2 * SS, fill=(150, 200, 120, 255))
        rows = [('血量', '107 / 132'), ('攻击', '14.2'), ('射程', '164'), ('攻速', '2.0 次/秒')]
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
        d.text((62 * SS, 582 * SS), '✕ 停下', font=font(SANSB, 12 * SS), fill=(255, 217, 204, 255), anchor='mm')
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
    d = ImageDraw.Draw(img, 'RGBA')
    cx = W // 2
    top = int(H * (0.10 if landscape else 0.16))
    d.text((cx * SS, top * SS), '第 一 章 · 朔 风 荒 原', font=font(SANS, 13 * SS),
           fill=(240, 180, 94, 255), anchor='mm')
    logo = Image.open(os.path.join(ROOT, 'assets', 'title_logo.png')).convert('RGBA')
    lw = int(min(430 if landscape else 330, W * 0.86) * SS)
    lh = int(logo.height * lw / logo.width)
    logo = logo.resize((lw, lh), Image.LANCZOS)
    img.alpha_composite(logo, (cx * SS - lw // 2, (top + 16) * SS))
    d = ImageDraw.Draw(img, 'RGBA')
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

def main():
    import sys
    prefix = sys.argv[1] if len(sys.argv) > 1 else 'v44'
    scenes = json.load(open('/tmp/dalord-scenes.json'))
    day = game_shot(scenes['day'], prefix + '-day-gather.png')
    night = game_shot(scenes['night'], prefix + '-night-shield.png')
    zoom = game_shot(scenes['zoom'], prefix + '-zoom-camp.png')
    # HUD 特写：新玻璃细栏顶+底
    hud_img = Image.new('RGB', (1280, 190), (5, 8, 14))
    hud_img.paste(night.crop((0, 0, 1280, 84)), (0, 0))
    hud_img.paste(day.crop((0, 614, 1280, 720)), (0, 84))
    hud_img.save(os.path.join(OUT, prefix + '-hud-closeup.png'))
    print('saved hud closeup')
    # 材质对比：before 基线存在时拼左右对比（左旧右新，夜晚）
    before = os.path.join(OUT, 'v44-before-night-shield.png')
    if prefix == 'v44' and os.path.exists(before):
        b = Image.open(before).convert('RGB').resize((640, 360), Image.LANCZOS)
        a = night.convert('RGB').resize((640, 360), Image.LANCZOS)
        comp = Image.new('RGB', (1280, 396), (5, 8, 14))
        comp.paste(b, (0, 36)); comp.paste(a, (640, 36))
        cd = ImageDraw.Draw(comp)
        cd.text((320, 18), '改前 · 扁平', font=font(SANSB, 17), fill=(200, 210, 225), anchor='mm')
        cd.text((960, 18), '改后 · 厚涂材质', font=font(SANSB, 17), fill=(255, 213, 138), anchor='mm')
        comp.save(os.path.join(OUT, 'v44-compare-night.png'), quality=92)
        print('saved compare')

if __name__ == '__main__':
    main()
