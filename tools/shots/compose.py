# -*- coding: utf-8 -*-
"""compose.py —— 把截图渲染成商店用图：1280x800 截图 ×5、440x280 促销图、1400x560 横幅、300x300 徽标
运行：python tools/shots/compose.py
"""
import os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BUILD = os.path.join(ROOT, '.shotbuild')
OUT = os.path.join(ROOT, '发布', '02-图形')
os.makedirs(OUT, exist_ok=True)

FONT_R = 'C:/Windows/Fonts/msyh.ttc'
FONT_B = 'C:/Windows/Fonts/msyhbd.ttc'

NAVY_TOP = (12, 34, 58)
NAVY_BOT = (22, 62, 104)
ACCENT = (66, 165, 245)
WHITE = (255, 255, 255)

def font(size, bold=False):
    return ImageFont.truetype(FONT_B if bold else FONT_R, size)

def gradient(w, h, top, bot):
    img = Image.new('RGB', (w, h), top)
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / (h - 1)
        d.line([(0, y), (w, y)], fill=tuple(int(top[i] * (1 - t) + bot[i] * t) for i in range(3)))
    return img

def glow(img, cx, cy, r, color, alpha=60):
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i in range(10, 0, -1):
        rr = int(r * i / 10)
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=color + (int(alpha * (1 - i / 11)),))
    layer = layer.filter(ImageFilter.GaussianBlur(60))
    img.alpha_composite(layer)

def content_bottom(png_path, bg=(250, 250, 250), width=400, tol=8):
    im = Image.open(png_path).convert('RGB').crop((0, 0, width, 900))
    px = im.load()
    last = 0
    for y in range(im.height - 1, -1, -1):
        for x in range(0, width, 3):
            p = px[x, y]
            if abs(p[0]-bg[0]) > tol or abs(p[1]-bg[1]) > tol or abs(p[2]-bg[2]) > tol:
                last = y
                break
        if last:
            break
    return last

def rounded(im, radius=14):
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, im.size[0]-1, im.size[1]-1], radius=radius, fill=255)
    out = im.convert('RGBA').copy()
    out.putalpha(mask)
    return out

def drop_shadow(canvas, box, radius=14, blur=26, offset=(0, 14), alpha=90):
    w = box[2]-box[0]; h = box[3]-box[1]
    sh = Image.new('RGBA', (w + blur*4, h + blur*4), (0, 0, 0, 0))
    d = ImageDraw.Draw(sh)
    d.rounded_rectangle([blur*2, blur*2, blur*2 + w, blur*2 + h], radius=radius, fill=(0, 0, 0, alpha))
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(sh, (box[0] - blur*2 + offset[0], box[1] - blur*2 + offset[1]))

def panel_card(raw_path, target_w=420, max_h=760):
    bottom = content_bottom(raw_path, width=400)
    h = min(bottom + 18, max_h)
    im = Image.open(raw_path).convert('RGB').crop((0, 0, 400, h))
    im = im.resize((target_w, int(round(target_w * h / 400))), Image.LANCZOS)
    return rounded(im, 12), h

def wrap(draw, text, f, max_w):
    lines, cur = [], ''
    for ch in text:
        if draw.textlength(cur + ch, font=f) <= max_w:
            cur += ch
        else:
            lines.append(cur); cur = ch
    if cur:
        lines.append(cur)
    return lines

SHOTS = [
    dict(raw='raw-1-setup.png', file='截图1-设置密码.png', eyebrow='首次使用',
         title='一次设密，开启私有空间',
         bullets=['本地派生密钥，密码不会保存也不会上传', '收藏与历史在此后只写入加密存储'],
         note='AES-256-GCM · PBKDF2 15 万次迭代'),
    dict(raw='raw-2-lock.png', file='截图2-解锁.png', eyebrow='默认锁定',
         title='浏览器重启后自动锁定',
         bullets=['每次启用需输入密码', '连续输错 5 次锁定 30 秒，防暴力尝试'],
         note='密钥仅驻内存，重启即清空'),
    dict(raw='raw-3-bookmarks.png', file='截图3-私有收藏.png', eyebrow='树形收藏',
         title='多级文件夹，拖拽即可整理',
         bullets=['新建 / 重命名 / 删除 / 移动文件夹', '拖拽排序，拖到文件夹上即放入', '原生书签栏完全看不到这些内容'],
         note='收藏数、目录结构均加密存储'),
    dict(raw='raw-4-history.png', file='截图4-私有历史.png', eyebrow='私有历史',
         title='浏览记录留在加密容器里',
         bullets=['启用期间自动采集，可搜索、可单条删除', '退出时清除该时段的浏览器原生历史'],
         note='最多保留 5000 条，同页 3 秒内去重'),
    dict(raw='raw-5-settings.png', file='截图5-设置与清除.png', eyebrow='一键清理',
         title='清除原生历史并退出',
         bullets=['按启用时间点到当前时刻删除原生记录', '备份为 AES-256-GCM 加密文件，导入需密码'],
         note='所有数据仅存于本机，无网络请求'),
]

def make_screenshot(cfg):
    W, H = 1280, 800
    canvas = gradient(W, H, NAVY_TOP, NAVY_BOT).convert('RGBA')
    glow(canvas, 980, 120, 420, ACCENT, 55)
    glow(canvas, 120, 700, 380, (120, 200, 255), 35)

    # 右侧面板卡片
    card, raw_h = panel_card(os.path.join(BUILD, cfg['raw']))
    cw, ch = card.size
    x = W - cw - 88
    y = (H - ch) // 2
    drop_shadow(canvas, (x, y, x + cw, y + ch))
    canvas.alpha_composite(card, (x, y))

    # 左侧文案
    d = ImageDraw.Draw(canvas)
    left = 96
    maxw = x - left - 56
    d.text((left, 176), cfg['eyebrow'], font=font(26), fill=(150, 205, 255))
    d.text((left, 216), cfg['title'], font=font(52, True), fill=WHITE)
    by = 318
    for b in cfg['bullets']:
        d.ellipse([left, by + 13, left + 9, by + 22], fill=ACCENT)
        lines = wrap(d, b, font(24), maxw - 34)
        for i, ln in enumerate(lines):
            d.text((left + 28, by + i * 36), ln, font=font(24), fill=(226, 236, 246))
        by += 36 * len(lines) + 18
    d.line([left, 700, left + 64, 700], fill=ACCENT, width=3)
    d.text((left, 722), cfg['note'], font=font(19), fill=(150, 172, 196))
    canvas.convert('RGB').save(os.path.join(OUT, cfg['file']), 'PNG')
    print('screenshot ->', cfg['file'])

def make_promo():
    W, H = 440, 280
    img = gradient(W, H, (14, 38, 66), (26, 74, 124)).convert('RGBA')
    glow(img, 400, 20, 220, ACCENT, 60)
    icon = Image.open(os.path.join(ROOT, 'icons', 'icon128.png')).convert('RGBA').resize((92, 92), Image.LANCZOS)
    img.alpha_composite(icon, (32, 34))
    d = ImageDraw.Draw(img)
    d.text((32, 148), '私有收藏与历史', font=font(30, True), fill=WHITE)
    d.text((32, 196), '密码保护 · AES-256 加密 · 纯本地', font=font(16), fill=(178, 202, 226))
    d.text((32, 226), 'Private Vault & History', font=font(14), fill=(120, 168, 214))
    img.convert('RGB').save(os.path.join(OUT, '促销图-440x280.png'), 'PNG')
    print('promo -> 促销图-440x280.png')

    W2, H2 = 1400, 560
    mq = gradient(W2, H2, (10, 30, 52), (24, 70, 118)).convert('RGBA')
    glow(mq, 1150, 60, 460, ACCENT, 55)
    ic = Image.open(os.path.join(ROOT, 'icons', 'icon128.png')).convert('RGBA').resize((180, 180), Image.LANCZOS)
    mq.alpha_composite(ic, (96, 150))
    d2 = ImageDraw.Draw(mq)
    d2.text((316, 158), '私有收藏与历史', font=font(72, True), fill=WHITE)
    d2.text((320, 262), '密码保护的私有收藏与浏览记录', font=font(34), fill=(206, 222, 238))
    d2.text((320, 318), 'AES-256-GCM 加密 · 树形目录 · 纯本地无网络请求', font=font(26), fill=(140, 182, 220))
    d2.text((100, 430), 'Private Vault & History', font=font(24), fill=(110, 156, 200))
    mq.convert('RGB').save(os.path.join(OUT, '横幅-1400x560.png'), 'PNG')
    print('marquee -> 横幅-1400x560.png')

def make_logo():
    src = Image.open('C:/Users/lipeng/AppData/Local/Doubao/User Data/Default/.doubao/agent_mode/workspace/iconsrc/color.png').convert('RGBA')
    src.resize((300, 300), Image.LANCZOS).save(os.path.join(OUT, '徽标-300x300.png'), 'PNG')
    sh = Image.open(os.path.join(ROOT, 'icons', 'icon128.png')).convert('RGBA')
    sh.resize((128, 128), Image.LANCZOS).save(os.path.join(OUT, '商店图标-128.png'), 'PNG')
    print('logo -> 徽标-300x300.png / 商店图标-128.png')

if __name__ == '__main__':
    for cfg in SHOTS:
        make_screenshot(cfg)
    make_promo()
    make_logo()
    print('done ->', OUT)
