#!/usr/bin/env python3
"""把仓库版打包成单文件 HTML：CSS/JS/图片全部内嵌。
PWA 说明：单文件靠 apple-mobile-web-app-capable + apple-touch-icon(data URI)
在 iOS 上「添加到主屏幕」后全屏运行；manifest/sw 在单文件里无同源 URL，
打包时移除，仓库版（https 托管）则保留完整 PWA。"""
import base64, mimetypes, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dalingzhu-single.html'

def data_uri(p: pathlib.Path) -> str:
    mime = mimetypes.guess_type(p.name)[0] or 'application/octet-stream'
    return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()

html = (ROOT / 'index.html').read_text(encoding='utf-8')
# 内嵌 CSS
html = html.replace('<link rel="stylesheet" href="css/style.css">',
                    '<style>\n' + (ROOT / 'css/style.css').read_text(encoding='utf-8') + '\n</style>')
# manifest 在单文件里不可用，移除；图标换 data URI（iOS 主屏幕图标靠它）
html = re.sub(r'\s*<link rel="manifest"[^>]*>', '', html)
for icon in ['assets/apple-touch-icon.png', 'assets/icon-192.png']:
    html = html.replace(f'href="{icon}"', f'href="{data_uri(ROOT / icon)}"')
# 内嵌 JS（按 index.html 顺序）
def inline_js(m):
    src = m.group(1)
    code = (ROOT / src).read_text(encoding='utf-8')
    code = code.replace('</script', '<\\/script')
    return '<script>\n' + code + '\n</script>'
html = re.sub(r'<script src="([^"]+)"></script>', inline_js, html)
# 图片引用（img src + JS 里的 assets/*.jpg）换 data URI（须在 JS 内嵌之后）
for img in sorted((ROOT / 'assets').glob('*.jpg')):
    html = html.replace(f'assets/{img.name}', data_uri(img))
OUT.write_text(html, encoding='utf-8')
print(f'{OUT}  {OUT.stat().st_size/1024/1024:.2f} MB')
assert 'src="js/' not in html and 'href="css/' not in html and 'assets/' not in html, '仍有外部引用!'
print('外部引用检查通过')
