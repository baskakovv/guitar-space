#!/usr/bin/env python3
"""Конвертирует фон PNG в WebP (quality 82), уменьшая до заданной ширины.

Использование: prep_backgrounds.py <src.png> <dst.webp> [--width 1600]
"""
import argparse
import os
from PIL import Image


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--width', type=int, default=1600)
    a = ap.parse_args()
    im = Image.open(a.src).convert('RGB')
    if im.width > a.width:
        h = round(im.height * a.width / im.width)
        im = im.resize((a.width, h), Image.LANCZOS)
    os.makedirs(os.path.dirname(os.path.abspath(a.dst)), exist_ok=True)
    im.save(a.dst, 'WEBP', quality=82, method=6)
    print(f'{a.dst}: {im.width}x{im.height}, {os.path.getsize(a.dst) // 1024} KB')


if __name__ == '__main__':
    main()
