#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成「公交来了」30 秒竖屏宣传片（1080x1920，无音轨）。

素材用仓库里真实 App 界面截图 + 启动动画 + 图标；渲染成逐帧 JPEG 后交给 ffmpeg 编码。
用法：python3 tools/make_promo_video.py [输出 mp4 路径]
"""
import os
import math
import sys
import subprocess
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1080, 1920
FPS = 30
DUR = 30.0
N = int(round(FPS * DUR))

FONT = "/system/fonts/MiSansVF.ttf"
FONT_EMOJI = "/system/fonts/NotoColorEmoji.ttf"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/sdcard/Download/DSH-Go/公交来了-宣传片-竖屏.mp4"
WORK = "/tmp/promo"
FRAMES = os.path.join(WORK, "frames")
os.makedirs(WORK, exist_ok=True)

def ensure_qr():
    """下载页二维码（若尚未生成）。"""
    out = os.path.join(WORK, "qr.png")
    if not os.path.exists(out):
        import qrcode
        qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=12, border=2)
        qr.add_data("https://yangx4250.github.io/chengdu-bus-voice/")
        qr.make(fit=True)
        img = qr.make_image(fill_color=(11, 61, 145), back_color=(255, 255, 255)).convert("RGB")
        img.resize((600, 600), Image.NEAREST).save(out)
    return out

# 品牌色
INK = (15, 42, 66)
INK2 = (60, 86, 110)
MUTED = (103, 124, 146)
ACCENT = (47, 125, 225)
ACCENT2 = (23, 92, 168)
WHITE = (255, 255, 255)

_font_cache = {}
def F(size, weight="Regular"):
    key = (size, weight)
    if key in _font_cache:
        return _font_cache[key]
    f = ImageFont.truetype(FONT, size)
    try:
        f.set_variation_by_name(weight)
    except Exception:
        pass
    _font_cache[key] = f
    return f

def clamp01(v):
    return max(0.0, min(1.0, v))

def ease_out(t):
    t = clamp01(t)
    return 1 - (1 - t) ** 3

def ease_in(t):
    t = clamp01(t)
    return t ** 3

def smooth(t):
    t = clamp01(t)
    return t * t * (3 - 2 * t)

def rgba(c, a=255):
    return (c[0], c[1], c[2], int(a))

def text_w(draw, text, font, spacing=0):
    if not text:
        return 0
    if spacing:
        return sum(draw.textlength(ch, font=font) for ch in text) + spacing * (len(text) - 1)
    return draw.textlength(text, font=font)

def draw_text(draw, xy, text, font, color, alpha=1.0, spacing=0, anchor="lt"):
    """支持透明度的文字绘制。整串绘制，避免逐字绘制在部分字形上出现断笔。"""
    a = int(round(255 * clamp01(alpha)))
    if a <= 0:
        return
    fill = (color[0], color[1], color[2], a)
    draw.text(xy, text, font=font, fill=fill, anchor=anchor)

def rmask(size, radius):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return m

def shadow_card(w, h, radius, margin=34, shadow_alpha=58, shadow_blur=26):
    """返回带柔和投影的透明卡片底板（尺寸为 w+2m, h+2m）。"""
    out = Image.new("RGBA", (w + margin * 2, h + margin * 2), (0, 0, 0, 0))
    sh = Image.new("RGBA", out.size, (0, 0, 0, 0))
    sm = Image.new("L", out.size, 0)
    ImageDraw.Draw(sm).rounded_rectangle((margin, margin + 8, margin + w, margin + h + 8),
                                         radius=radius, fill=shadow_alpha)
    sm = sm.filter(ImageFilter.GaussianBlur(shadow_blur))
    black = Image.new("RGBA", out.size, (0, 0, 0, 255))
    sh.putalpha(sm)
    out.alpha_composite(Image.composite(black, Image.new("RGBA", out.size, (0, 0, 0, 0)), sm))
    card = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=WHITE + (255,),
                        outline=(224, 236, 248, 255), width=2)
    out.alpha_composite(card, (margin, margin))
    return out, margin

def screen_card(path, crop, inner_w, pad=18, radius=44, shot_radius=30):
    im = Image.open(path).convert("RGB").crop(crop)
    h = round(im.height * inner_w / im.width)
    im = im.resize((inner_w, h), Image.LANCZOS)
    cw, ch = inner_w + pad * 2, h + pad * 2
    base, m = shadow_card(cw, ch, radius)
    shot = Image.new("RGBA", im.size, (0, 0, 0, 0))
    shot.paste(im, (0, 0))
    shot.putalpha(rmask(im.size, shot_radius))
    base.alpha_composite(shot, (m + pad, m + pad))
    return base

def paste_alpha(dst, src, pos, alpha=1.0):
    if alpha >= 0.999:
        dst.alpha_composite(src, pos)
    elif alpha > 0:
        tmp = src.copy()
        a = tmp.getchannel("A").point(lambda v: int(v * clamp01(alpha)))
        tmp.putalpha(a)
        dst.alpha_composite(tmp, pos)

# ---------- 背景 ----------
import numpy as np
def radial_glow(size, color, alpha, power=2.2):
    """边缘自然衰减到 0 的径向光晕，避免矩形边界。"""
    yy, xx = np.mgrid[0:size, 0:size]
    cx = cy = (size - 1) / 2.0
    r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (size / 2.0)
    a = np.clip(1.0 - r, 0, 1) ** power * alpha
    rgba = np.empty((size, size, 4), dtype=np.uint8)
    rgba[..., 0] = color[0]
    rgba[..., 1] = color[1]
    rgba[..., 2] = color[2]
    rgba[..., 3] = a.astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")

BLOB_BLUE = radial_glow(1100, (123, 178, 242), 44, 2.0)
BLOB_WHITE = radial_glow(1000, (255, 255, 255), 118, 1.8)

def make_bg():
    top = np.array([251, 253, 255], dtype=float)
    bot = np.array([226, 241, 255], dtype=float)
    t = np.linspace(0, 1, H)[:, None, None]
    arr = top + (bot - top) * t
    arr = np.repeat(arr, W, axis=1)
    img = Image.fromarray(arr.astype("uint8"), "RGB").convert("RGBA")
    img.alpha_composite(BLOB_BLUE, (620, -320))
    img.alpha_composite(BLOB_WHITE, (-360, 1180))
    return img

BASE_BG = make_bg()

def make_bg_frame(t):
    img = BASE_BG.copy()
    d = ImageDraw.Draw(img)
    # 流动的小光点，增加一点“实时”感
    for i in range(12):
        x = (i * 157 + 80 + 18 * math.sin(t * 0.45 + i * 1.7)) % W
        y = (i * 233 + 110 + 16 * math.cos(t * 0.35 + i * 1.1)) % H
        r = 3 if i % 3 else 4
        a = 26 + 14 * (0.5 + 0.5 * math.sin(t * 0.7 + i))
        d.ellipse((x - r, y - r, x + r, y + r), fill=(47, 125, 225, int(a)))
    return img

# ---------- 启动动画 / 图标 ----------
def load_anim_frames():
    p = os.path.join(ROOT, "app/res/drawable-nodpi/splash_anim.webp")
    im = Image.open(p)
    frames = []
    for i in range(getattr(im, "n_frames", 1)):
        im.seek(i)
        frames.append(im.convert("RGBA").resize((620, 620), Image.LANCZOS))
    return frames

ICON_FRAMES = load_anim_frames()
ICON_STATIC = ICON_FRAMES[0]

def icon_at(t):
    if t <= 0:
        return ICON_FRAMES[0]
    idx = int(t * 24)
    if idx >= len(ICON_FRAMES):
        idx = len(ICON_FRAMES) - 1
    return ICON_FRAMES[idx]

# 光晕（边缘衰减到 0）
_glow = radial_glow(1000, (255, 255, 255), 190, 1.7)

# ---------- 卡片素材 ----------
CARD_HOME = screen_card(os.path.join(ROOT, "app/assets/guide/home-cards.jpg"),
                        (0, 0, 720, 700), 880, pad=18, radius=44)
# 详情卡：只用真实的方向卡 + 站名条两段，去掉截图里的「不在运营时段」状态行和顶部提醒条，
# 拼成更适合宣传片的干净卡片。
_detail = Image.open(os.path.join(ROOT, "app/assets/guide/detail-head.jpg")).convert("RGB")
_d_dir = _detail.crop((0, 55, 720, 170))
_d_strip = _detail.crop((0, 258, 720, 486))
_detail_clean = Image.new("RGB", (720, _d_dir.height + 18 + _d_strip.height), (255, 255, 255))
_detail_clean.paste(_d_dir, (0, 0))
_detail_clean.paste(_d_strip, (0, _d_dir.height + 18))
_detail_clean_path = os.path.join(WORK, "detail_clean.jpg")
_detail_clean.save(_detail_clean_path, quality=95)
CARD_DETAIL = screen_card(_detail_clean_path,
                          (0, 0, 720, _detail_clean.height), 920, pad=18, radius=44)
CARD_BTNS = screen_card(os.path.join(ROOT, "app/assets/guide/detail-btns.jpg"),
                        (0, 0, 740, 78), 860, pad=12, radius=32)
CARD_METRO = screen_card(os.path.join(ROOT, "app/assets/guide/metro-sheet.jpg"),
                         (0, 28, 720, 740), 840, pad=18, radius=44)

# 底部 Tab 栏截图片段（真实界面）
# 底部 Tab 栏：只取白色胶囊内部的真实图标/文字，去掉截图自带的灰色背景，
# 放进我们自己的白色圆角卡片里，避免画面里出现一块灰色方块。
_tab = Image.open(os.path.join(ROOT, "app/assets/guide/tabbar.jpg")).convert("RGB")
_tab = _tab.crop((55, 52, 795, 232))
_tab = _tab.resize((720, round(_tab.height * 720 / _tab.width)), Image.LANCZOS)
TABBAR, _tm = shadow_card(_tab.width, _tab.height, 30, margin=24, shadow_alpha=40)
_tshot = Image.new("RGBA", _tab.size, (0, 0, 0, 0))
_tshot.paste(_tab, (0, 0))
_tshot.putalpha(rmask(_tab.size, 24))
TABBAR.alpha_composite(_tshot, (_tm, _tm))

# 二维码卡片
_qr = Image.open(ensure_qr()).convert("RGB").resize((342, 342), Image.LANCZOS)
QR_CARD, _qm = shadow_card(420, 420, 42, margin=28, shadow_alpha=56)
_qshot = Image.new("RGBA", (420, 420), (0, 0, 0, 0))
_qshot.paste(_qr, (39, 39))
QR_CARD.alpha_composite(_qshot, (_qm, _qm))

# ---------- 功能图标 ----------
def tile(icon, title, sub):
    w, h = 470, 300
    base, m = shadow_card(w, h, 36, margin=24, shadow_alpha=42)
    card = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=36, fill=(255, 255, 255, 255),
                        outline=(224, 236, 248, 255), width=2)
    # 图标底
    d.ellipse((28, 28, 128, 128), fill=(234, 244, 255, 255))
    # 图标线条
    cx, cy = 78, 78
    if icon == "route":
        pts = [(cx - 28, cy + 18), (cx - 10, cy - 12), (cx + 10, cy + 0), (cx + 30, cy - 24)]
        d.line(pts, fill=ACCENT + (255,), width=7, joint="curve")
        for px, py in pts:
            d.ellipse((px - 7, py - 7, px + 7, py + 7), fill=WHITE + (255,), outline=ACCENT + (255,), width=5)
    elif icon == "bell":
        # 钟形：半圆顶 + 两侧直边 + 底边 + 小铃舌 + 右上角提醒点
        d.arc((cx - 27, cy - 34, cx + 27, cy + 20), 180, 360, fill=ACCENT + (255,), width=7)
        d.line([(cx - 27, cy - 7), (cx - 27, cy + 13)], fill=ACCENT + (255,), width=7)
        d.line([(cx + 27, cy - 7), (cx + 27, cy + 13)], fill=ACCENT + (255,), width=7)
        d.line([(cx - 31, cy + 15), (cx + 31, cy + 15)], fill=ACCENT + (255,), width=7)
        d.ellipse((cx - 5, cy + 20, cx + 5, cy + 30), fill=ACCENT + (255,))
        d.ellipse((cx + 19, cy - 35, cx + 31, cy - 23), fill=(242, 147, 74, 255))
    elif icon == "speaker":
        d.polygon([(cx - 28, cy - 10), (cx - 10, cy - 10), (cx + 8, cy - 30),
                   (cx + 8, cy + 30), (cx - 10, cy + 10), (cx - 28, cy + 10)],
                  fill=ACCENT + (255,))
        d.arc((cx + 2, cy - 30, cx + 44, cy + 30), -45, 45, fill=ACCENT + (255,), width=6)
        d.arc((cx - 2, cy - 40, cx + 62, cy + 40), -45, 45, fill=(47, 125, 225, 150), width=5)
    else:  # city
        for bx, by, bw, bh in [(cx - 34, cy + 2, 20, 32), (cx - 10, cy - 20, 22, 54), (cx + 16, cy - 4, 20, 36)]:
            d.rounded_rectangle((bx, by, bx + bw, by + bh), radius=4, fill=ACCENT + (255,))
            for wy in range(by + 7, by + bh - 4, 10):
                d.line([(bx + 5, wy), (bx + bw - 5, wy)], fill=WHITE + (210,), width=2)
    # 文案
    d.text((38, 152), title, font=F(48, "Bold"), fill=INK + (255,), anchor="lt")
    d.text((38, 218), sub, font=F(31, "Regular"), fill=MUTED + (255,), anchor="lt")
    base.alpha_composite(card, (m, m))
    return base

TILES = [
    tile("route", "去哪儿规划", "公交换乘 · 步行导航"),
    tile("bell", "到站提醒", "锁屏也能播报"),
    tile("speaker", "语音报站", "到站自动提醒"),
    tile("city", "多城市", "成都及周边城市"),
]

# ---------- 场景 ----------
def scene_intro(t, ov):
    d = ImageDraw.Draw(ov)
    # 顶部小字
    a = ease_out((t - 0.45) / 0.55)
    if a > 0:
        draw_text(d, (W / 2, 262), "出门前，先看一眼", F(42, "Medium"), ACCENT2, a, spacing=4, anchor="mt")
    # 光晕与图标
    ga = ease_out(t / 0.35) * (0.75 + 0.25 * math.sin(t * 1.8))
    paste_alpha(ov, _glow, (W // 2 - 500, 760 - 500), ga * 0.75)
    icon_a = ease_out((t - 0.05) / 0.35)
    icon = icon_at(t - 0.15)
    # 呼吸浮动
    if t > 2.35:
        oy = int(6 * math.sin((t - 2.35) * 2.1))
    else:
        oy = 0
    paste_alpha(ov, icon, (W // 2 - 310, 760 - 310 + oy), icon_a)
    # 标题
    a = ease_out((t - 1.25) / 0.55)
    if a > 0:
        off = int(28 * (1 - a))
        draw_text(d, (W / 2, 1158 + off), "公交来了", F(126, "Bold"), INK, a, spacing=6, anchor="mt")
    # 副标题
    a = ease_out((t - 1.75) / 0.55)
    if a > 0:
        off = int(18 * (1 - a))
        draw_text(d, (W / 2, 1320 + off), "成都公交 · 实时到站", F(52, "Medium"), INK2, a, spacing=2, anchor="mt")
    # 底部小标识
    a = ease_out((t - 2.4) / 0.6)
    if a > 0:
        d.rounded_rectangle((W / 2 - 106, 1436, W / 2 + 106, 1488), radius=26,
                            fill=(255, 255, 255, int(150 * a)), outline=(214, 230, 246, int(180 * a)), width=2)
        tx = W / 2 - 74
        ty = 1448
        d.polygon([(tx, ty), (tx, ty + 28), (tx + 22, ty + 14)], fill=(103, 124, 146, int(255 * a)))
        draw_text(d, (W / 2 - 44, 1449), "30 秒了解", F(30, "Medium"), MUTED, a * 0.95, anchor="lt")

def scene_home(t, ov):
    d = ImageDraw.Draw(ov)
    a = ease_out((t - 0.12) / 0.5)
    if a > 0:
        d.rounded_rectangle((80, 214, 124, 222), radius=4, fill=ACCENT + (int(255 * a),))
        draw_text(d, (142, 198), "实时到站", F(38, "Semibold"), ACCENT, a, spacing=3)
    a = ease_out((t - 0.22) / 0.55)
    if a > 0:
        off = int(26 * (1 - a))
        draw_text(d, (78, 274 + off), "附近站点，一屏看全", F(84, "Bold"), INK, a, spacing=2)
    a = ease_out((t - 0.42) / 0.55)
    if a > 0:
        draw_text(d, (80, 400), "距离排序 · 收藏线路 · 一眼找到要坐的车", F(37, "Regular"), INK2, a)
    # 卡片
    ca = ease_out((t - 0.38) / 0.7)
    if ca > 0:
        off = int(90 * (1 - ca))
        paste_alpha(ov, CARD_HOME, (48, 474 + off), ca)
    # 标注气泡
    a = ease_out((t - 1.9) / 0.5)
    if a > 0:
        off = int(16 * (1 - a))
        x, y = 108, 1600 + off
        d.rounded_rectangle((x, y, x + 864, y + 96), radius=48,
                            fill=(255, 255, 255, int(225 * a)), outline=(220, 234, 247, int(255 * a)), width=2)
        d.ellipse((x + 34, y + 36, x + 58, y + 60), fill=(47, 125, 225, int(255 * a)))
        draw_text(d, (x + 78, y + 27), "车还有几站、几分钟，都在卡片上", F(36, "Medium"), INK2, a)

def scene_detail(t, ov):
    d = ImageDraw.Draw(ov)
    a = ease_out((t - 0.12) / 0.5)
    if a > 0:
        d.rounded_rectangle((80, 214, 124, 222), radius=4, fill=ACCENT + (int(255 * a),))
        draw_text(d, (142, 198), "车辆位置", F(38, "Semibold"), ACCENT, a, spacing=3)
    a = ease_out((t - 0.22) / 0.55)
    if a > 0:
        off = int(26 * (1 - a))
        draw_text(d, (78, 274 + off), "车到哪了，一眼看清", F(84, "Bold"), INK, a, spacing=2)
    a = ease_out((t - 0.42) / 0.55)
    if a > 0:
        draw_text(d, (80, 400), "站名条实时刷新 · 车辆位置清清楚楚", F(37, "Regular"), INK2, a)
    ca = ease_out((t - 0.4) / 0.75)
    if ca > 0:
        off = int(210 * (1 - ca))
        paste_alpha(ov, CARD_DETAIL, (28 + off, 462), ca)
    a = ease_out((t - 1.55) / 0.6)
    if a > 0:
        off = int(70 * (1 - a))
        paste_alpha(ov, CARD_BTNS, (60, 1136 + off), a)
    a = ease_out((t - 2.35) / 0.5)
    if a > 0:
        off = int(16 * (1 - a))
        x, y = 108, 1400 + off
        d.rounded_rectangle((x, y, x + 864, y + 96), radius=48,
                            fill=(255, 255, 255, int(225 * a)), outline=(220, 234, 247, int(255 * a)), width=2)
        d.ellipse((x + 34, y + 36, x + 58, y + 60), fill=(47, 125, 225, int(255 * a)))
        draw_text(d, (x + 78, y + 27), "到站提醒、盯站、导航，都在这一页", F(36, "Medium"), INK2, a)

def scene_metro(t, ov):
    d = ImageDraw.Draw(ov)
    a = ease_out((t - 0.12) / 0.5)
    if a > 0:
        d.rounded_rectangle((80, 214, 124, 222), radius=4, fill=ACCENT + (int(255 * a),))
        draw_text(d, (142, 198), "轨道公交", F(38, "Semibold"), ACCENT, a, spacing=3)
    a = ease_out((t - 0.22) / 0.55)
    if a > 0:
        off = int(26 * (1 - a))
        draw_text(d, (78, 274 + off), "公交 + 地铁，一屏换乘", F(80, "Bold"), INK, a, spacing=1)
    a = ease_out((t - 0.42) / 0.55)
    if a > 0:
        draw_text(d, (80, 400), "地铁到站分钟数 · 轨道公交换乘规划", F(37, "Regular"), INK2, a)
    ca = ease_out((t - 0.38) / 0.7)
    if ca > 0:
        off = int(100 * (1 - ca))
        paste_alpha(ov, CARD_METRO, (68, 466 + off), ca)
    a = ease_out((t - 2.1) / 0.5)
    if a > 0:
        off = int(16 * (1 - a))
        x, y = 108, 1530 + off
        d.rounded_rectangle((x, y, x + 864, y + 96), radius=48,
                            fill=(255, 255, 255, int(225 * a)), outline=(220, 234, 247, int(255 * a)), width=2)
        d.ellipse((x + 34, y + 36, x + 58, y + 60), fill=(47, 125, 225, int(255 * a)))
        draw_text(d, (x + 78, y + 27), "地上地下，时间都算得明明白白", F(36, "Medium"), INK2, a)

def scene_features(t, ov):
    d = ImageDraw.Draw(ov)
    a = ease_out((t - 0.12) / 0.5)
    if a > 0:
        d.rounded_rectangle((80, 214, 124, 222), radius=4, fill=ACCENT + (int(255 * a),))
        draw_text(d, (142, 198), "更多能力", F(38, "Semibold"), ACCENT, a, spacing=3)
    a = ease_out((t - 0.22) / 0.55)
    if a > 0:
        off = int(26 * (1 - a))
        draw_text(d, (78, 274 + off), "路上，还有这些帮手", F(84, "Bold"), INK, a, spacing=2)
    a = ease_out((t - 0.42) / 0.55)
    if a > 0:
        draw_text(d, (80, 400), "从出门到到站，一路更省心", F(37, "Regular"), INK2, a)
    for i, tile_img in enumerate(TILES):
        a = ease_out((t - 0.5 - i * 0.16) / 0.55)
        if a <= 0:
            continue
        off = int(46 * (1 - a))
        x = 50 + (i % 2) * 510
        y = 500 + (i // 2) * 350 + off
        paste_alpha(ov, tile_img, (x, y), a)
    a = ease_out((t - 1.9) / 0.6)
    if a > 0:
        off = int(30 * (1 - a))
        paste_alpha(ov, TABBAR, (160, 1272 + off), a)
    a = ease_out((t - 2.7) / 0.5)
    if a > 0:
        off = int(16 * (1 - a))
        x, y = 108, 1650 + off
        d.rounded_rectangle((x, y, x + 864, y + 96), radius=48,
                            fill=(255, 255, 255, int(225 * a)), outline=(220, 234, 247, int(255 * a)), width=2)
        d.ellipse((x + 34, y + 36, x + 58, y + 60), fill=(47, 125, 225, int(255 * a)))
        draw_text(d, (x + 78, y + 27), "公交、轨道公交，一个 App 就够了", F(36, "Medium"), INK2, a)

def scene_end(t, ov):
    d = ImageDraw.Draw(ov)
    # 图标
    a = ease_out((t - 0.18) / 0.55)
    if a > 0:
        sc = 0.92 + 0.08 * a
        icon = ICON_STATIC.resize((int(340 * sc), int(340 * sc)), Image.LANCZOS)
        paste_alpha(ov, icon, (W // 2 - icon.width // 2, 430 - icon.height // 2 + 120), a)
    a = ease_out((t - 0.5) / 0.55)
    if a > 0:
        off = int(26 * (1 - a))
        draw_text(d, (W / 2, 760 + off), "公交来了", F(112, "Bold"), INK, a, spacing=5, anchor="mt")
    a = ease_out((t - 0.85) / 0.55)
    if a > 0:
        draw_text(d, (W / 2, 912), "成都公交 · 实时到站", F(48, "Medium"), INK2, a, spacing=2, anchor="mt")
    # 二维码
    a = ease_out((t - 1.15) / 0.6)
    if a > 0:
        off = int(34 * (1 - a))
        paste_alpha(ov, QR_CARD, (W // 2 - QR_CARD.width // 2, 1080 + off), a)
    a = ease_out((t - 1.65) / 0.5)
    if a > 0:
        draw_text(d, (W / 2, 1572), "扫码下载 App", F(50, "Bold"), INK, a, spacing=2, anchor="mt")
    a = ease_out((t - 1.95) / 0.5)
    if a > 0:
        draw_text(d, (W / 2, 1656), "各大应用商店搜索「公交来了」", F(38, "Regular"), INK2, a, anchor="mt")
    a = ease_out((t - 2.25) / 0.5)
    if a > 0:
        draw_text(d, (W / 2, 1728), "Android · iOS", F(32, "Medium"), MUTED, a * 0.9, spacing=1, anchor="mt")

SCENES = [
    (0.0, 4.6, scene_intro),
    (4.6, 10.4, scene_home),
    (10.4, 16.2, scene_detail),
    (16.2, 21.8, scene_metro),
    (21.8, 26.6, scene_features),
    (26.6, 30.2, scene_end),
]

def scene_alpha(t, start, end):
    if t < start or t > end:
        return 0.0
    if t < start + 0.45:
        return ease_out((t - start) / 0.45)
    if t > end - 0.35:
        return 1 - ease_in((t - (end - 0.35)) / 0.35)
    return 1.0

def render_frame(i):
    t = i / FPS
    img = make_bg_frame(t)
    for start, end, fn in SCENES:
        if start - 0.01 <= t <= end + 0.01:
            lt = t - start
            a = scene_alpha(t, start, end)
            if a <= 0:
                continue
            ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            fn(lt, ov)
            if a < 0.999:
                al = ov.getchannel("A").point(lambda v: int(v * a))
                ov.putalpha(al)
            img = Image.alpha_composite(img, ov)
    return img.convert("RGB")

def render_all_v2():
    os.makedirs(FRAMES, exist_ok=True)
    for f in os.listdir(FRAMES):
        if f.endswith(".jpg"):
            os.remove(os.path.join(FRAMES, f))
    for i in range(N):
        render_frame(i).save(os.path.join(FRAMES, "f_%05d.jpg" % i), quality=94, subsampling=0)
        if i % 100 == 0:
            print("render %d/%d" % (i, N), flush=True)

def encode():
    exe = None
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        exe = "ffmpeg"
    # JPEG 帧是全范围 yuvj420p；转成平台通用的有限范围 yuv420p + BT.709，
    # 避免抖音/视频号等平台转码时色彩发灰或报错。
    cmd = [exe, "-y", "-hide_banner", "-loglevel", "error",
           "-framerate", str(FPS), "-i", os.path.join(FRAMES, "f_%05d.jpg"),
           "-vf", "scale=in_range=full:out_range=tv,format=yuv420p",
           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-preset", "medium",
           "-color_range", "tv", "-colorspace", "bt709",
           "-color_primaries", "bt709", "-color_trc", "bt709",
           "-movflags", "+faststart", "-an", OUT]
    subprocess.run(cmd, check=True)
    print("OK", OUT)

if __name__ == "__main__":
    render_all_v2()
    encode()
