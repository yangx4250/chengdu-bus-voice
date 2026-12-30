#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""新宣传片模板：深色氛围背景 + 深/浅色成对手机界面展示（1080x1920，无音轨）。

使用 tools/promo-assets/showcase/ 里已裁掉状态栏(90px)和底部导航条(64px)的 22 张界面截图。
用法：
  python3 tools/make_promo_video_dual.py [输出 mp4]
  python3 tools/make_promo_video_dual.py --still 6.0 /tmp/frame.jpg
"""
import os
import math
import sys
import subprocess
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSET_DIR = os.path.join(ROOT, "tools/promo-assets/showcase")
W, H = 1080, 1920
FPS = 30

FONT = "/system/fonts/MiSansVF.ttf"
WHITE = (255, 255, 255)
TEXT2 = (154, 180, 208)
MUTED = (96, 120, 148)
CYAN = (111, 196, 255)
BLUE = (64, 140, 255)
TEAL = (70, 210, 196)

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

def lerp(a, b, t):
    return a + (b - a) * t

def draw_text(draw, xy, text, font, color, alpha=1.0, spacing=0, anchor="lt"):
    a = int(round(255 * clamp01(alpha)))
    if a <= 0 or not text:
        return
    draw.text(xy, text, font=font, fill=(color[0], color[1], color[2], a), anchor=anchor, spacing=spacing)

def rmask(size, radius):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return m

def paste_alpha(dst, src, pos, alpha=1.0):
    if alpha >= 0.999:
        dst.alpha_composite(src, pos)
    elif alpha > 0:
        tmp = src.copy()
        a = tmp.getchannel("A").point(lambda v: int(v * clamp01(alpha)))
        tmp.putalpha(a)
        dst.alpha_composite(tmp, pos)

def make_card(path, inner_w):
    im = Image.open(path).convert("RGB")
    h = round(im.height * inner_w / im.width)
    im = im.resize((inner_w, h), Image.LANCZOS)
    pad, radius, shot_radius, margin = 10, 40, 30, 30
    cw, ch = inner_w + pad * 2, h + pad * 2
    out = Image.new("RGBA", (cw + margin * 2, ch + margin * 2), (0, 0, 0, 0))
    # 外发光 + 投影
    glow = Image.new("L", out.size, 0)
    ImageDraw.Draw(glow).rounded_rectangle((margin, margin, margin + cw, margin + ch),
                                           radius=radius, fill=54)
    glow = glow.filter(ImageFilter.GaussianBlur(24))
    tint = Image.new("RGBA", out.size, (70, 150, 255, 255))
    tint.putalpha(glow)
    out.alpha_composite(tint)
    sh = Image.new("L", out.size, 0)
    ImageDraw.Draw(sh).rounded_rectangle((margin, margin + 14, margin + cw, margin + ch + 14),
                                         radius=radius, fill=140)
    sh = sh.filter(ImageFilter.GaussianBlur(18))
    shadow = Image.new("RGBA", out.size, (0, 0, 0, 255))
    shadow.putalpha(sh)
    out.alpha_composite(shadow)
    # 机身
    frame = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame)
    fd.rounded_rectangle((0, 0, cw - 1, ch - 1), radius=radius,
                         fill=(12, 22, 37, 255), outline=(118, 170, 228, 235), width=2)
    out.alpha_composite(frame, (margin, margin))
    shot = im.convert("RGBA")
    shot.putalpha(rmask(im.size, shot_radius))
    out.alpha_composite(shot, (margin + pad, margin + pad))
    return out

# ---------- 主背景：深色 + 青蓝光晕 ----------
def radial(size, color, alpha, power=2.0):
    yy, xx = np.mgrid[0:size, 0:size]
    cx = cy = (size - 1) / 2.0
    r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (size / 2.0)
    a = np.clip(1.0 - r, 0, 1) ** power * alpha
    out = np.empty((size, size, 4), dtype=np.uint8)
    out[..., 0], out[..., 1], out[..., 2] = color
    out[..., 3] = a.astype(np.uint8)
    return Image.fromarray(out, "RGBA")

def make_dark_bg():
    top = np.array([5, 11, 22], dtype=float)
    bot = np.array([10, 22, 40], dtype=float)
    t = np.linspace(0, 1, H)[:, None, None]
    arr = np.repeat(top + (bot - top) * t, W, axis=1)
    img = Image.fromarray(arr.astype("uint8"), "RGB").convert("RGBA")
    img.alpha_composite(radial(1150, (48, 122, 235), 62, 1.9), (610, -380))
    img.alpha_composite(radial(1050, (32, 180, 176), 34, 2.0), (-420, 1160))
    img.alpha_composite(radial(820, (108, 82, 220), 26, 2.1), (500, 1260))
    # 细网格点
    d = ImageDraw.Draw(img)
    for y in range(80, H, 96):
        for x in range(40, W, 96):
            d.point((x, y), fill=(150, 190, 235, 16))
    return img

MAIN_BG = make_dark_bg()

def moving_bg(t):
    img = MAIN_BG.copy()
    d = ImageDraw.Draw(img)
    for i in range(16):
        x = (i * 173 + 50 + 26 * math.sin(t * 0.38 + i * 1.4)) % W
        y = (i * 227 + 70 + 22 * math.cos(t * 0.31 + i * 0.9)) % H
        r = 2 if i % 4 else 3
        a = 24 + 20 * (0.5 + 0.5 * math.sin(t * 0.55 + i * 1.3))
        d.ellipse((x - r, y - r, x + r, y + r), fill=(120, 190, 255, int(a)))
    return img

# ---------- 拼贴背景（片头/片尾） ----------
ALL_FILES = [
    "01-dark-line-picker.jpg", "02-dark-settings.jpg", "03-dark-route.jpg",
    "04-dark-city-picker.jpg", "04b-light-city-picker.jpg", "05-light-line-picker.jpg",
    "06-light-route.jpg", "07-light-settings.jpg", "08-light-home.jpg", "08b-dark-home.jpg",
    "09-light-detail.jpg", "10-light-map.jpg", "11-dark-map.jpg",
    "12-dark-detail.jpg", "13-dark-elder-home.jpg", "14-dark-elder-detail.jpg",
    "15-dark-timetable.jpg", "16-light-timetable.jpg", "17-light-elder-home.jpg",
    "18-light-elder-detail.jpg", "19-dark-metro-detail.jpg", "19b-light-metro-detail.jpg",
]

def make_mosaic_bg():
    cols, rows = 5, 4
    cw, ch = W // cols, H // rows
    canvas = Image.new("RGB", (W, H), (8, 16, 28))
    files = ALL_FILES + [ALL_FILES[7]]
    for i in range(cols * rows):
        im = Image.open(os.path.join(ASSET_DIR, files[i % len(files)])).convert("RGB")
        # 按格子比例裁切填满
        target_ratio = cw / ch
        w, h = im.size
        if w / h > target_ratio:
            nw = round(h * target_ratio)
            im = im.crop(((w - nw) // 2, 0, (w + nw) // 2, h))
        else:
            nh = round(w / target_ratio)
            im = im.crop((0, (h - nh) // 2, w, (h + nh) // 2))
        im = im.resize((cw, ch), Image.LANCZOS)
        canvas.paste(im, ((i % cols) * cw, (i // cols) * ch))
    canvas = canvas.filter(ImageFilter.GaussianBlur(2))
    dark = Image.new("RGBA", (W, H), (4, 10, 20, 210))
    out = canvas.convert("RGBA")
    out.alpha_composite(dark)
    # 顶部和底部再加一层渐深
    grad = np.zeros((H, W, 4), dtype=np.uint8)
    a = (np.linspace(0, 1, H) ** 1.4 * 125).astype(np.uint8)
    grad[..., 3] = a[:, None]
    grad[..., 0:3] = (4, 10, 20)
    out.alpha_composite(Image.fromarray(grad, "RGBA"))
    return out

MOSAIC_BG = make_mosaic_bg()

# ---------- 内容 ----------
GROUPS = [
    {
        "kicker": "实时到站", "title": "附近站点，一眼看清",
        "sub": "到站时间 · 距离排序 · 收藏线路",
        "cards": [("08-light-home.jpg", "light", "浅色"), ("08b-dark-home.jpg", "dark", "深色")],
        "caption": "首页 · 浅色 / 深色",
        "points": ['附近站点按距离排序，到站分钟一眼看清', '收藏常坐线路，常用站点一键直达'],
        "caption2": "距离排序 · 收藏线路 · 实时刷新",
        "dur": 6.0,
    },
    {
        "kicker": "线路详情", "title": "站名条上，车在哪一站",
        "sub": "到站分钟 · 车辆位置 · 换向",
        "cards": [("09-light-detail.jpg", "light", "浅色"), ("12-dark-detail.jpg", "dark", "深色")],
        "caption": "线路详情 · 浅色 / 深色",
        "points": ['站名条实时刷新，车辆在哪一站一目了然', '到站时间、距离、换向和线路地图同屏查看'],
        "caption2": "同一界面 · 双主题适配",
        "dur": 6.0,
    },
    {
        "kicker": "公交 + 轨道", "title": "线路选择，一屏切换",
        "sub": "轨道公交线路 · 城市出行",
        "cards": [("05-light-line-picker.jpg", "light", "浅色"), ("01-dark-line-picker.jpg", "dark", "深色")],
        "caption": "轨道公交 · 浅色 / 深色",
        "points": ['公交、轨道线路统一入口，快捷找到要坐的车', '线路方向、起终点和站点信息清楚列出'],
        "caption2": "公交、轨道，一个 App 就够了",
        "dur": 6.0,
    },
    {
        "kicker": "地铁详情", "title": "地铁到站，一屏看清",
        "sub": "线路站点 · 到站时间 · 首末班",
        "cards": [("19b-light-metro-detail.jpg", "light", "浅色"), ("19-dark-metro-detail.jpg", "dark", "深色")],
        "caption": "地铁详情 · 浅色 / 深色",
        "points": ['线路站点、首末班时间和到站信息集中展示', '第一辆、第二辆还有几分钟，打开就能看到'],
        "caption2": "到站信息 · 线路站点 · 换乘信息",
        "dur": 6.0,
    },
    {
        "kicker": "线路地图", "title": "高德矢量地图，缩放丝滑",
        "sub": "车辆位置 · 站点名称 · 路线全貌",
        "cards": [("10-light-map.jpg", "light", "浅色"), ("11-dark-map.jpg", "dark", "深色")],
        "caption": "线路地图 · 浅色 / 深色",
        "points": ['高德 3D 矢量地图，拖动缩放旋转都顺滑', '线路、站点、车辆位置和站名标签同步显示'],
        "caption2": "3D 矢量底图 · 拖动缩放跟手",
        "dur": 6.0,
    },
    {
        "kicker": "发车时刻", "title": "下一班，什么时候发车",
        "sub": "首末班 · 发车时刻表 · 运营状态",
        "cards": [("16-light-timetable.jpg", "light", "浅色"), ("15-dark-timetable.jpg", "dark", "深色")],
        "caption": "发车时刻表 · 浅色 / 深色",
        "points": ['首末班、发车时刻与运营状态一眼掌握', '出门前先看下一班，深浅模式都清晰'],
        "caption2": "每一班发车时间，都列清楚",
        "dur": 6.0,
    },
    {
        "kicker": "去哪儿规划", "title": "换乘路线，一屏算明白",
        "sub": "公交换乘 · 步行导航 · 收藏方案",
        "cards": [("06-light-route.jpg", "light", "浅色"), ("03-dark-route.jpg", "dark", "深色")],
        "caption": "去哪儿 · 浅色 / 深色",
        "points": ['输入起终点，公交换乘与步行方案一屏算明白', '方案可收藏，常用路线下次直接使用'],
        "caption2": "起点终点一填，方案就出来",
        "dur": 6.0,
    },
    {
        "kicker": "全国城市", "title": "城市切换，快速定位",
        "sub": "按省查找 · 定位当前城市 · 覆盖全国",
        "cards": [("04b-light-city-picker.jpg", "light", "浅色"), ("04-dark-city-picker.jpg", "dark", "深色")],
        "caption": "城市切换 · 浅色 / 深色",
        "points": ['按省查找全国城市，支持定位当前城市', '切换城市后附近站点、线路自动跟着更新'],
        "caption2": "全国城市分级查找，定位一键切换",
        "dur": 6.0,
    },
    {
        "kicker": "主题与设置", "title": "深色浅色，随心切换",
        "sub": "跟随系统 · 字体大小 · 常用设置",
        "cards": [("07-light-settings.jpg", "light", "浅色"), ("02-dark-settings.jpg", "dark", "深色")],
        "caption": "设置 · 浅色 / 深色",
        "points": ['深色、浅色跟随系统，也可以手动切换', '老人模式、字体、定位刷新和播报开关集中设置'],
        "caption2": "夜间出行也舒服",
        "dur": 6.0,
    },
    {
        "kicker": "老人模式", "title": "大字卡片，爸妈也会用",
        "sub": "大字号 · 常用站点 · 一屏直达",
        "cards": [("17-light-elder-home.jpg", "light", "浅色"), ("13-dark-elder-home.jpg", "dark", "深色")],
        "caption": "老人模式首页 · 浅色 / 深色",
        "points": ['大字卡片、超大字号，常用线路一屏直达', '附近站点状态看得清，操作更简单'],
        "caption2": "大字站点卡片，常用线路不用找",
        "dur": 6.0,
    },
    {
        "kicker": "语音优先", "title": "到哪了，读给你听",
        "sub": "到站播报 · 换站 · 上下车提醒",
        "cards": [("18-light-elder-detail.jpg", "light", "浅色"), ("14-dark-elder-detail.jpg", "dark", "深色")],
        "caption": "老人模式详情 · 浅色 / 深色",
        "points": ['到站语音播报、换站、上下车提醒一应俱全', '大字按钮和清晰信息，让爸妈出行更安心'],
        "caption2": "语音报站 · 上下车提醒",
        "dur": 6.0,
    },
]

INTRO_DUR = 4.5
OUTRO_DUR = 4.0
GROUP_STARTS = []
_t = INTRO_DUR
for g in GROUPS:
    GROUP_STARTS.append(_t)
    _t += g["dur"]
OUTRO_START = _t
DUR = OUTRO_START + OUTRO_DUR
N = int(round(FPS * DUR))

CARD_CACHE = {}
def get_card(fname, width):
    key = (fname, width)
    if key not in CARD_CACHE:
        CARD_CACHE[key] = make_card(os.path.join(ASSET_DIR, fname), width)
    return CARD_CACHE[key]

# 预生成两种宽度的卡片
for _g in GROUPS:
    _w = 480 if len(_g["cards"]) == 1 else 390
    for _f, _m, _l in _g["cards"]:
        get_card(_f, _w)

# ---------- 片头/片尾 ----------
def draw_icon(ov, y_center, size, alpha):
    p = os.path.join(ROOT, "app/res/drawable-nodpi/splash_anim.webp")
    im = Image.open(p)
    im.seek(0)
    icon = im.convert("RGBA").resize((size, size), Image.LANCZOS)
    # 圆形柔光底
    glow = Image.new("RGBA", (size + 220, size + 220), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((30, 30, size + 190, size + 190), fill=(64, 140, 255, int(52 * alpha)))
    glow = glow.filter(ImageFilter.GaussianBlur(40))
    paste_alpha(ov, glow, (W // 2 - glow.width // 2, y_center - glow.height // 2), 1.0)
    paste_alpha(ov, icon, (W // 2 - size // 2, y_center - size // 2), alpha)

def scene_intro(t, ov):
    d = ImageDraw.Draw(ov)
    a = ease_out((t - 0.25) / 0.55)
    if a > 0:
        draw_text(d, (W / 2, 250), "全国公交 · 实时到站", F(36, "Medium"), CYAN, a, spacing=4, anchor="mt")
    draw_icon(ov, 650, 300, ease_out((t - 0.05) / 0.45))
    a = ease_out((t - 0.75) / 0.55)
    if a > 0:
        off = int(30 * (1 - a))
        draw_text(d, (W / 2, 870 + off), "公交来了", F(140, "Bold"), WHITE, a, spacing=7, anchor="mt")
    # 渐变装饰线
    if a > 0:
        x0, x1 = W // 2 - 180, W // 2 + 180
        d.rounded_rectangle((x0, 1060, x1, 1067), radius=3, fill=(80, 160, 255, int(230 * a)))
    a = ease_out((t - 1.15) / 0.55)
    if a > 0:
        off = int(16 * (1 - a))
        draw_text(d, (W / 2, 1108 + off), "实时到站 · 公交地铁 · 老人模式", F(42, "Medium"), TEXT2, a, spacing=2, anchor="mt")
    # 功能胶囊
    pills = ["实时到站", "深色 / 浅色", "老人模式"]
    for i, text in enumerate(pills):
        pa = ease_out((t - 1.55 - i * 0.12) / 0.45)
        if pa <= 0:
            continue
        w = 286 if i == 1 else 220
        gap = 18
        total = 220 + 286 + 220 + gap * 2
        x = W // 2 - total // 2 + (0 if i == 0 else (220 + gap if i == 1 else 220 + 286 + gap * 2))
        y = 1290 + int(16 * (1 - pa))
        d.rounded_rectangle((x, y, x + w, y + 66), radius=33,
                            fill=(17, 34, 57, int(200 * pa)),
                            outline=(84, 145, 210, int(200 * pa)), width=2)
        draw_text(d, (x + w / 2, y + 19), text, F(28, "Medium"), (182, 216, 250), pa, anchor="mt")
    a = ease_out((t - 2.15) / 0.5)
    if a > 0:
        draw_text(d, (W / 2, 1636), "22 张真实界面 · 深色 / 浅色 双主题", F(30, "Regular"), MUTED, a, anchor="mt")
    a = ease_out((t - 2.65) / 0.5)
    if a > 0:
        draw_text(d, (W / 2, 1690), "11 个功能场景，逐一仔细看", F(28, "Regular"), MUTED, a, anchor="mt")

def scene_outro(t, ov):
    d = ImageDraw.Draw(ov)
    draw_icon(ov, 690, 280, ease_out((t - 0.1) / 0.45))
    a = ease_out((t - 0.45) / 0.5)
    if a > 0:
        off = int(26 * (1 - a))
        draw_text(d, (W / 2, 900 + off), "公交来了", F(126, "Bold"), WHITE, a, spacing=6, anchor="mt")
    a = ease_out((t - 0.85) / 0.5)
    if a > 0:
        draw_text(d, (W / 2, 1068), "实时到站，陪你轻松出行", F(46, "Medium"), TEXT2, a, spacing=2, anchor="mt")
    a = ease_out((t - 1.3) / 0.5)
    if a > 0:
        d.rounded_rectangle((W // 2 - 240, 1200, W // 2 + 240, 1260), radius=30,
                            fill=(16, 32, 54, int(210 * a)),
                            outline=(84, 145, 210, int(200 * a)), width=2)
        draw_text(d, (W / 2, 1217), "深色 · 浅色 · 老人模式", F(29, "Medium"), (175, 207, 240), a, anchor="mt")
    a = ease_out((t - 1.65) / 0.5)
    if a > 0:
        draw_text(d, (W / 2, 1304), "11 个功能场景 · 22 张真实界面", F(27, "Regular"), (105, 134, 166), a, anchor="mt")

# ---------- 主场景 ----------
def scene_header(g, idx, lt, gt, alpha, ov):
    d = ImageDraw.Draw(ov)
    # 大号幽灵序号
    num = "%02d" % (idx + 1)
    a_num = alpha * 0.12
    draw_text(d, (W - 58, 88), num, F(250, "Bold"), (170, 205, 245), a_num, anchor="rt")
    d.rounded_rectangle((78, 148, 120, 156), radius=4, fill=(80, 160, 255, int(245 * alpha)))
    draw_text(d, (136, 132), g["kicker"], F(34, "Semibold"), CYAN, alpha, spacing=2)
    off = int(24 * (1 - ease_out((lt + 0.05) / 0.45)))
    draw_text(d, (74, 198 + off), g["title"], F(76, "Bold"), WHITE, alpha, spacing=1)
    draw_text(d, (80, 310), g["sub"], F(32, "Regular"), TEXT2, alpha)
    # 右上角序号进度
    draw_text(d, (W - 78, 148), "%02d / %02d" % (idx + 1, len(GROUPS)), F(26, "Medium"), MUTED, alpha, anchor="rt")

def draw_mode_label(ov, cx, y, mode, label, alpha):
    d = ImageDraw.Draw(ov)
    w, h = 92, 42
    x = cx - w // 2
    if mode == "light":
        fill = (234, 245, 255, int(255 * alpha))
        outline = (180, 216, 250, int(255 * alpha))
        color = (20, 85, 160)
    else:
        fill = (16, 34, 58, int(240 * alpha))
        outline = (90, 150, 215, int(235 * alpha))
        color = (190, 223, 255)
    d.rounded_rectangle((x, y, x + w, y + h), radius=21, fill=fill, outline=outline, width=2)
    draw_text(d, (cx, y + 9), label, F(25, "Semibold"), color, alpha, anchor="mt")

def draw_group(g, idx, lt, gt, alpha, ov):
    d = ImageDraw.Draw(ov)
    single = len(g["cards"]) == 1
    card_alpha = ease_out((lt + 0.10) / 0.42) * alpha
    if card_alpha <= 0:
        return
    if single:
        fname, mode, label = g["cards"][0]
        card = get_card(fname, 480)
        cx = W // 2
        y = 444 + int(24 * (1 - ease_out((lt + 0.10) / 0.5))) + int(4 * math.sin(gt * 1.7))
        x = cx - card.width // 2
        draw_mode_label(ov, cx, 390, mode, label, card_alpha)
        paste_alpha(ov, card, (x, y), card_alpha)
    else:
        for i, (fname, mode, label) in enumerate(g["cards"]):
            card = get_card(fname, 390)
            if i == 0:  # 浅色在左
                cx = 268
                slide = -66 * (1 - ease_out((lt + 0.10) / 0.5))
                base_y = 500
            else:       # 深色在右
                cx = 812
                slide = 66 * (1 - ease_out((lt + 0.10) / 0.5))
                base_y = 462
            x = int(cx - card.width // 2 + slide)
            y = base_y + int(22 * (1 - ease_out((lt + 0.10) / 0.5))) + int(4 * math.sin(gt * 1.6 + i * 1.2))
            label_y = (430 if i == 0 else 392) + int(22 * (1 - ease_out((lt + 0.10) / 0.5)))
            draw_mode_label(ov, cx, label_y, mode, label, card_alpha)
            paste_alpha(ov, card, (x, y), card_alpha)
    # 底部说明 + 两行详细功能点
    ca = ease_out((lt - 0.05) / 0.45) * alpha
    if ca > 0:
        draw_text(d, (80, 1464), g["caption"], F(46, "Bold"), WHITE, ca)
        # 两行介绍依次淡入，留足阅读时间
        for j, text in enumerate(g.get("points", [])):
            pa = ease_out((lt - 0.45 - j * 0.55) / 0.45) * alpha
            if pa <= 0:
                continue
            y = 1536 + j * 48 + int(10 * (1 - ease_out((lt - 0.45 - j * 0.55) / 0.45)))
            d.ellipse((82, y + 14, 94, y + 26), fill=(88, 168, 255, int(240 * pa)))
            draw_text(d, (112, y), text, F(30, "Regular"), TEXT2, pa)
        # 底部进度条
        bar_alpha = alpha
        x0, x1, y = 80, 1000, 1694
        d.rounded_rectangle((x0, y, x1, y + 6), radius=3, fill=(42, 64, 92, int(220 * bar_alpha)))
        prog = clamp01((gt - INTRO_DUR) / (OUTRO_START - INTRO_DUR))
        fill_w = int((x1 - x0) * prog)
        if fill_w > 6:
            d.rounded_rectangle((x0, y, x0 + fill_w, y + 6), radius=3, fill=(88, 168, 255, int(245 * bar_alpha)))
        draw_text(d, (80, 1790), "公交来了 · 实时到站", F(27, "Medium"), MUTED, bar_alpha)
        draw_text(d, (1000, 1790), "双主题 · 老人模式", F(26, "Regular"), MUTED, bar_alpha, anchor="rt")

def alpha_window(t, start, end, fade_in=0.18, fade_out=0.18):
    if t < start or t > end:
        return 0.0
    if t < start + fade_in:
        return ease_out((t - start) / fade_in)
    if t > end - fade_out:
        return 1 - ease_in((t - (end - fade_out)) / fade_out)
    return 1.0

def render_frame(t):
    if t < INTRO_DUR + 0.15:
        img = MOSAIC_BG.copy()
        # 细微流动光斑
        d = ImageDraw.Draw(img)
        for i in range(8):
            x = (i * 211 + 40 + 18 * math.sin(t * 0.5 + i)) % W
            y = (i * 287 + 80 + 14 * math.cos(t * 0.4 + i)) % H
            d.ellipse((x - 3, y - 3, x + 3, y + 3), fill=(110, 180, 255, 60))
        a = alpha_window(t, 0.0, INTRO_DUR, 0.25, 0.35)
        if a > 0:
            ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            scene_intro(t, ov)
            if a < 0.999:
                ov.putalpha(ov.getchannel("A").point(lambda v: int(v * a)))
            img = Image.alpha_composite(img, ov)
        return img.convert("RGB")

    if t >= OUTRO_START:
        img = MOSAIC_BG.copy()
        a = alpha_window(t, OUTRO_START, DUR, 0.35, 0.25)
        ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        scene_outro(t - OUTRO_START, ov)
        if a < 0.999:
            ov.putalpha(ov.getchannel("A").point(lambda v: int(v * a)))
        img = Image.alpha_composite(img, ov)
        return img.convert("RGB")

    img = moving_bg(t)
    for idx, g in enumerate(GROUPS):
        s = GROUP_STARTS[idx]
        e = s + g["dur"]
        if s - 0.16 <= t <= e + 0.16:
            a = alpha_window(t, s - 0.02, e + 0.02, 0.20, 0.20)
            if a <= 0:
                continue
            lt = t - s
            ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            scene_header(g, idx, lt, t, a, ov)
            draw_group(g, idx, lt, t, a, ov)
            img = Image.alpha_composite(img, ov)
    return img.convert("RGB")

def render_all(out):
    frames = "/tmp/promo19_frames"
    os.makedirs(frames, exist_ok=True)
    for f in os.listdir(frames):
        if f.endswith(".jpg"):
            os.remove(os.path.join(frames, f))
    for i in range(N):
        render_frame(i / FPS).save(os.path.join(frames, "f_%05d.jpg" % i), quality=92, subsampling=1)
        if i % 60 == 0:
            print("render %d/%d (%.1fs)" % (i, N, i / FPS), flush=True)
    encode(frames, out)

def encode(frames, out):
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        exe = "ffmpeg"
    cmd = [exe, "-y", "-hide_banner", "-loglevel", "error",
           "-framerate", str(FPS), "-i", os.path.join(frames, "f_%05d.jpg"),
           "-vf", "scale=in_range=full:out_range=tv,format=yuv420p",
           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-preset", "medium",
           "-color_range", "tv", "-colorspace", "bt709",
           "-color_primaries", "bt709", "-color_trc", "bt709",
           "-movflags", "+faststart", "-an", out]
    subprocess.run(cmd, check=True)
    print("OK", out, "duration=%.2fs frames=%d" % (DUR, N))

if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "--still":
        t = float(sys.argv[2])
        render_frame(t).save(sys.argv[3], quality=94)
        print("still", sys.argv[3], "t=", t)
    else:
        out = sys.argv[1] if len(sys.argv) > 1 else "/sdcard/Download/DSH-Go/公交来了-宣传片-竖屏.mp4"
        render_all(out)
