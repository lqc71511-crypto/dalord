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

# ---------------- 游戏截图（横屏 1280x720 + HUD） ----------------
def game_shot(scene, name):
    SS = 2
    W, H = 1280 * SS, 720 * SS
    img = draw_ops(scene['ops'], W, H, W / 960, H / 540)
    d = ImageDraw.Draw(img, 'RGBA')
    hud = scene['hud']
    # 顶栏渐变
    for y in range(0, 120 * SS):
        a = int(225 * (1 - y / (120 * SS)) ** 1.4)
        d.line([(0, y), (W, y)], fill=(5, 8, 14, a))
    def chip(x, y, w, h, fill=(8, 12, 20, 185), border=(255, 205, 130, 90)):
        d.rounded_rectangle([x * SS, y * SS, (x + w) * SS, (y + h) * SS], radius=8 * SS,
                            fill=fill, outline=border, width=max(1, SS))
    # 左：第X夜
    d.text((26 * SS, 34 * SS), '第', font=font(SANS, 15 * SS), fill=(147, 163, 182, 255), anchor='lm')
    d.text((52 * SS, 33 * SS), str(hud['day']), font=font(SERIF, 34 * SS), fill=(255, 213, 138, 255), anchor='mm')
    d.text((78 * SS, 34 * SS), '夜', font=font(SANS, 15 * SS), fill=(147, 163, 182, 255), anchor='lm')
    d.text((104 * SS, 26 * SS), '第一章 · 朔风荒原', font=font(SANSB, 15 * SS), fill=(215, 226, 238, 255), anchor='lm')
    d.text((104 * SS, 47 * SS), '守住诡火，活过今夜', font=font(SANS, 12 * SS), fill=(147, 163, 182, 255), anchor='lm')
    # 中：阶段+时钟
    cx = 640
    night = '永夜' in hud['phase']
    chip(cx - 118, 12, 236, 46)
    d.text((cx * SS, 35 * SS), hud['phase'] + '   ' + hud['clock'], font=font(SANSB, 17 * SS),
           fill=(156, 194, 255, 255) if night else (255, 213, 138, 255), anchor='mm')
    # 右：资源
    res = [('木', hud['wood'], (111, 191, 127)), ('石', hud['stone'], (169, 184, 202)), ('诡石', hud['scrap'], (255, 90, 78))]
    x = 1280 - 26
    for label, val, col in reversed(res):
        w = 92
        x -= w
        chip(x, 12, w - 8, 46)
        d.ellipse([(x + 12) * SS, 27 * SS, (x + 26) * SS, 41 * SS], fill=col + (255,))
        d.text(((x + 33) * SS, 35 * SS), f'{label} {val}', font=font(SANSB, 16 * SS), fill=(233, 239, 246, 255), anchor='lm')
    # 诡火 + 护罩（第二行右侧）
    def bar_chip(x, y, w, label, val, ratio, col):
        chip(x, y, w, 40, border=col + (110,))
        d.text(((x + 12) * SS, (y + 20) * SS), label, font=font(SANSB, 14 * SS), fill=(233, 239, 246, 255), anchor='lm')
        d.text(((x + w - 10) * SS, (y + 13) * SS), val, font=font(SANSB, 13 * SS), fill=(233, 239, 246, 255), anchor='rm')
        bx, bw = x + 74, w - 86
        d.rounded_rectangle([bx * SS, (y + 25) * SS, (bx + bw) * SS, (y + 32) * SS], radius=3 * SS, fill=(255, 255, 255, 28))
        d.rounded_rectangle([bx * SS, (y + 25) * SS, (bx + bw * max(0.02, ratio)) * SS, (y + 32) * SS], radius=3 * SS, fill=col + (255,))
    bar_chip(1280 - 26 - 250 - 262, 66, 250, '诡火祭坛', hud['core'], 1.0, (255, 150, 90))
    sr = hud['shieldRatio']
    scol = (126, 195, 255) if sr > 0.3 else (255, 122, 99)
    bar_chip(1280 - 26 - 250, 66, 250, '庇护罩', hud['shield'], sr, scol)
    # 底栏建造卡
    for y in range(720 * SS - 130 * SS, 720 * SS):
        a = int(230 * ((y - (720 * SS - 130 * SS)) / (130 * SS)) ** 1.4)
        d.line([(0, y), (W, y)], fill=(5, 8, 14, a))
    cards = [('箭塔', '木20 石10', '攻 9 · 射程 152 · 血 85'), ('拒马土墙', '木8 石10', '挡路肉盾 · 血 175'),
             ('火脉阵眼', '木15 石10 诡石10', '箭塔速 +20% · 伤 +15%'), ('添薪续火', '木10 石5 诡石2', '诡火 +25 · 护罩 +70')]
    cw, gap, total = 196, 12, 4 * 196 + 3 * 12
    x = (1280 - total) // 2 - 90
    for name_c, cost, desc in cards:
        chip(x, 720 - 92, cw, 74, fill=(30, 24, 16, 215), border=(255, 205, 130, 110))
        d.text(((x + cw / 2) * SS, (720 - 74) * SS), name_c, font=font(SANSB, 18 * SS), fill=(255, 233, 189, 255), anchor='mm')
        d.text(((x + cw / 2) * SS, (720 - 50) * SS), cost, font=font(SANS, 13 * SS), fill=(214, 190, 150, 255), anchor='mm')
        d.text(((x + cw / 2) * SS, (720 - 30) * SS), desc, font=font(SANS, 11 * SS), fill=(143, 160, 180, 255), anchor='mm')
        x += cw + gap
    # 入城 / 入夜按钮
    chip(26, 720 - 92, 128, 74, fill=(16, 24, 38, 215), border=(143, 199, 255, 130))
    d.text((90 * SS, (720 - 55) * SS), '入城走走', font=font(SANSB, 19 * SS), fill=(220, 235, 255, 255), anchor='mm')
    chip(1280 - 26 - 148, 720 - 92, 148, 74, fill=(120, 70, 20, 230), border=(255, 213, 138, 200))
    d.text(((1280 - 100) * SS, (720 - 55) * SS), '入夜守城' if not night else '守夜中…',
           font=font(SANSB, 19 * SS), fill=(255, 240, 210, 255), anchor='mm')
    # 行动提示
    if hud.get('action'):
        tw = d.textlength(hud['action'], font=font(SANSB, 17 * SS)) / SS + 44
        chip(640 - tw / 2, 720 - 138, tw, 38, fill=(8, 12, 20, 205), border=(255, 205, 130, 130))
        d.text((640 * SS, (720 - 119) * SS), hud['action'], font=font(SANSB, 17 * SS), fill=(255, 233, 189, 255), anchor='mm')
    # 横幅
    if scene.get('banner'):
        main, sub = scene['banner']
        d.text((640 * SS + 2, 150 * SS + 2), main, font=font(SERIF, 54 * SS), fill=(0, 0, 0, 200), anchor='mm')
        d.text((640 * SS, 150 * SS), main, font=font(SERIF, 54 * SS), fill=(255, 226, 170, 255), anchor='mm')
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
    scenes = json.load(open('/tmp/dalord-scenes.json'))
    day = game_shot(scenes['day'], 'v43-day-gather.png')
    night = game_shot(scenes['night'], 'v43-night-shield.png')
    # HUD 特写：夜晚顶栏（剩余诡物/诡火/护罩）+ 白天底栏（建造卡说明）拼一张
    hud_img = Image.new('RGB', (1280, 272), (5, 8, 14))
    hud_img.paste(night.crop((0, 0, 1280, 132)), (0, 0))
    hud_img.paste(day.crop((0, 580, 1280, 720)), (0, 132))
    hud_img.save(os.path.join(OUT, 'v43-hud-closeup.png'))
    print('saved hud closeup')
    # 林夜特写：从白天画面裁玩家周围放大
    # 玩家世界坐标 (620,345) → 画面 (620/960*1280, 345/540*720)
    px, py = int(620 / 960 * 1280), int(345 / 540 * 720)
    crop = day.crop((px - 150, py - 150, px + 190, py + 110)).resize((1020, 780), Image.LANCZOS)
    crop.convert('RGB').save(os.path.join(OUT, 'v43-linye-closeup.png'), quality=92)
    print('saved closeup')
    title_shot(390, 844, 'v43-title-portrait.png')
    title_shot(844, 390, 'v43-title-landscape.png', landscape=True)

if __name__ == '__main__':
    main()
