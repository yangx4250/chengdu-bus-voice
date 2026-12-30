#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""为 74.5 秒宣传片合成中文旁白并生成配音版视频。

依赖：edge-tts、ffmpeg（本机已装 edge-tts）。
用法：python3 tools/make_promo_voiceover.py [voice]
默认女声 zh-CN-XiaoxiaoNeural；可用 zh-CN-YunxiNeural 等。
"""
import asyncio
import os
import subprocess
import sys
import time
import wave
import edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VIDEO = "/sdcard/Download/DSH-Go/公交来了-宣传片-竖屏.mp4"
OUT_MP4 = "/sdcard/Download/DSH-Go/公交来了-宣传片-配音版.mp4"
OUT_MP3 = "/sdcard/Download/DSH-Go/公交来了-宣传片-旁白.mp3"
WORK = "/tmp/promo_vo"
SR = 48000
SEGMENTS = [
    (0.0, 4.5, "出门前，先看一眼。公交来了，实时到站，公交地铁，老人模式。"),
    (4.5, 10.5, "首页附近站点按距离排好，到站时间一眼看清；常坐线路收藏后一键直达。"),
    (10.5, 16.5, "线路详情里，站名条实时刷新，车辆位置一目了然；到站、换向和地图同屏看。"),
    (16.5, 22.5, "公交和轨道线路统一入口，方向、站点信息清楚列出，快速找到要坐的车。"),
    (22.5, 28.5, "地铁详情页展示线路站点、首末班和到站信息，下一班还有几分钟一眼看到。"),
    (28.5, 34.5, "线路地图使用高德三维矢量底图，拖动缩放顺滑，线路、站点和车辆位置同步显示。"),
    (34.5, 40.5, "发车时刻表列清首末班和发车时刻，出门前先看下一班，深浅模式都清晰。"),
    (40.5, 46.5, "去哪儿输入起终点，公交换乘和步行方案一屏算明白；收藏方案，下次直接用。"),
    (46.5, 52.5, "城市切换按省查找全国城市，也支持定位当前城市；切换后附近站点自动更新。"),
    (52.5, 58.5, "深色浅色跟随系统，也能手动切换；老人模式、字体、定位和播报开关都在设置里。"),
    (58.5, 64.5, "老人模式首页用大字卡片，常用线路一屏直达；附近站点状态看得清，操作更简单。"),
    (64.5, 70.5, "老人模式详情有到站语音播报、换站和上下车提醒，大字按钮，让爸妈出行更安心。"),
    (70.5, 74.5, "四川公交实时到站，公交来了，陪你轻松出行。"),
]
# 初测语速，后续按实际时长自动微调
RATES = [70, 36, 49, 33, 38, 53, 35, 38, 49, 54, 40, 40, 20]

def duration(path):
    return float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", path]))

async def synth(text, path, rate):
    c = edge_tts.Communicate(text, VOICE, rate="+%d%%" % rate)
    await c.save(path)

async def synth_retry(text, path, rate):
    last = None
    for attempt in range(6):
        try:
            await synth(text, path, rate)
            if os.path.exists(path) and os.path.getsize(path) > 1000:
                return duration(path)
        except Exception as e:
            last = e
        await asyncio.sleep(1.2 + attempt * 0.8)
    raise RuntimeError("TTS 失败: %s" % last)

async def main():
    os.makedirs(WORK, exist_ok=True)
    wavs = []
    for i, (s, e, text) in enumerate(SEGMENTS):
        slot = e - s
        max_dur = slot - 0.25
        rate = RATES[i]
        mp3 = os.path.join(WORK, "seg_%02d.mp3" % i)
        wav = os.path.join(WORK, "seg_%02d.wav" % i)
        for _ in range(4):
            d = await synth_retry(text, mp3, rate)
            print("seg %02d slot=%.1f rate=+%d%% dur=%.2f" % (i, slot, rate, d), flush=True)
            if d <= max_dur:
                break
            rate = min(100, rate + max(2, int((d / max_dur - 1) * 100 + 2)))
            await asyncio.sleep(0.5)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", mp3,
                        "-ar", str(SR), "-ac", "1", wav], check=True)
        wavs.append((s, e, wav))
        await asyncio.sleep(0.35)

    total = int(round(74.5 * SR))
    master = bytearray(total * 2)
    for (s, e, wav) in wavs:
        with wave.open(wav, "rb") as w:
            frames = w.readframes(w.getnframes())
        # 对齐到每段画面开始后 0.15s（片尾 0.1s）
        start = s + (0.10 if s >= 70.0 else 0.15)
        pos = int(round(start * SR)) * 2
        end = min(len(master), pos + len(frames))
        master[pos:end] = frames[:end - pos]
    out_wav = os.path.join(WORK, "voiceover.wav")
    with wave.open(out_wav, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(bytes(master))
    # 单独旁白 mp3
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", out_wav,
                    "-codec:a", "libmp3lame", "-b:a", "160k", OUT_MP3], check=True)
    # 合入视频（视频流直接复制）
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", VIDEO, "-i", out_wav,
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", str(SR),
                    "-shortest", "-movflags", "+faststart", OUT_MP4], check=True)
    print("OK", OUT_MP4, OUT_MP3)

if __name__ == "__main__":
    VOICE = sys.argv[1] if len(sys.argv) > 1 else "zh-CN-XiaoxiaoNeural"
    asyncio.run(main())
