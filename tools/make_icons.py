#!/usr/bin/env python3
"""Иконки PWA из app/assets/akkordiy/wave.webp на фоне #0b1030 (Pillow).

В иконку идёт голова кота целиком (в полный рост лицо на 192 px слишком мелкое).
Голова вырезается по дробям рамки видимой части спрайта; поднятая лапа слева и тело отсекаются,
нижний край гасится плавным градиентом, чтобы не было жёсткой линии среза.
Центрирование по рамке альфа-канала готовой головы.
"""
import os
from PIL import Image, ImageChops

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app')
BG = (0x0b, 0x10, 0x30, 255)
# доли рамки спрайта: слева, сверху, справа, снизу
HEAD = (0.27, 0.0, 0.98, 0.44)
FADE_START = 0.82  # с этой доли высоты среза начинается затухание вниз


def head_sprite():
    src = Image.open(os.path.join(APP, 'assets/akkordiy/wave.webp')).convert('RGBA')
    src = src.crop(src.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox())
    w, h = src.size
    src = src.crop((int(w * HEAD[0]), int(h * HEAD[1]), int(w * HEAD[2]), int(h * HEAD[3])))
    # затухание низа: 255 до FADE_START, дальше линейно к 0
    ramp = Image.linear_gradient('L').resize(src.size)  # 0 сверху -> 255 снизу
    cut = int(255 * FADE_START)
    fade = ramp.point(lambda v: 255 if v <= cut else max(0, int(255 * (255 - v) / (255 - cut))))
    src.putalpha(ImageChops.multiply(src.getchannel('A'), fade))
    # рамка по видимым пикселям: центрируем именно голову
    return src.crop(src.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox())


def make(src, size, margin):
    """margin: доля каждой стороны, которую голова не занимает."""
    inner = int(size * (1 - 2 * margin))
    s = min(inner / src.width, inner / src.height)
    im = src.resize((max(1, int(src.width * s)), max(1, int(src.height * s))), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), BG)
    canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return canvas.convert('RGB')


if __name__ == '__main__':
    head = head_sprite()
    out = os.path.join(APP, 'assets/icons')
    os.makedirs(out, exist_ok=True)
    make(head, 192, 0.08).save(os.path.join(out, 'icon-192.png'), optimize=True)
    make(head, 512, 0.08).save(os.path.join(out, 'icon-512.png'), optimize=True)
    make(head, 512, 0.20).save(os.path.join(out, 'icon-maskable-512.png'), optimize=True)  # голова в центральных 60%
