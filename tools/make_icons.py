#!/usr/bin/env python3
"""Иконки PWA из app/assets/akkordiy/wave.webp на фоне #0b1030 (Pillow)."""
import os
from PIL import Image

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app')
BG = (0x0b, 0x10, 0x30, 255)
src = Image.open(os.path.join(APP, 'assets/akkordiy/wave.webp')).convert('RGBA')
bbox = src.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
src = src.crop(bbox)
# для иконки берём голову и плечи кота (в полный рост лицо на 192 px слишком мелкое)
w, h = src.size
src = src.crop((int(w * 0.27), 0, int(w * 0.98), int(h * 0.41)))
# плавно гасим нижний край среза, чтобы не было жёсткой линии
a = src.getchannel('A')
fade = Image.linear_gradient('L').resize(src.size).transpose(Image.FLIP_TOP_BOTTOM)  # 255 сверху -> 0 снизу
fade = fade.point(lambda v: 255 if v > 255 * 0.9 else int(v / 0.9))
from PIL import ImageChops
src.putalpha(ImageChops.multiply(a, fade))


def make(size, pad):
    inner = int(size * (1 - 2 * pad))
    s = min(inner / src.width, inner / src.height)
    im = src.resize((max(1, int(src.width * s)), max(1, int(src.height * s))), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), BG)
    canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return canvas.convert('RGB')


out = os.path.join(APP, 'assets/icons')
os.makedirs(out, exist_ok=True)
make(192, 0.08).save(os.path.join(out, 'icon-192.png'), optimize=True)
make(512, 0.08).save(os.path.join(out, 'icon-512.png'), optimize=True)
make(512, 0.20).save(os.path.join(out, 'icon-maskable-512.png'), optimize=True)
