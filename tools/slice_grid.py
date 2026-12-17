#!/usr/bin/env python3
"""Нарезка листа предметов по сетке: каждая клетка обрезается по непрозрачной части и сохраняется WebP.

Использование: slice_grid.py <лист.png> <папка> имя1 … [--cols 3] [--rows 2] [--max 420]
В отличие от slice_sprites.py годится для предметов из нескольких кусков (гирлянда).
"""
import argparse
import os
from PIL import Image


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('outdir')
    ap.add_argument('names', nargs='+')
    ap.add_argument('--cols', type=int, default=3)
    ap.add_argument('--rows', type=int, default=2)
    ap.add_argument('--max', type=int, default=420)
    a = ap.parse_args()
    im = Image.open(a.src).convert('RGBA')
    cw, ch = im.width / a.cols, im.height / a.rows
    os.makedirs(a.outdir, exist_ok=True)
    for i, name in enumerate(a.names):
        c, r = i % a.cols, i // a.cols
        cell = im.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
        box = cell.getchannel('A').point(lambda v: 255 if v > 14 else 0).getbbox()
        if not box:
            raise SystemExit(f'{name}: клетка пустая')
        if box[0] < 2 or box[2] > cell.width - 2 or box[1] < 2 or box[3] > cell.height - 2:
            print(f'ВНИМАНИЕ {name}: рисунок касается края клетки')
        cell = cell.crop(box)
        k = min(1, a.max / max(cell.size))
        cell = cell.resize((round(cell.width * k), round(cell.height * k)), Image.LANCZOS)
        fn = os.path.join(a.outdir, f'{name}.webp')
        cell.save(fn, 'WEBP', quality=88, method=6)
        print(f'{name}: {cell.size} {os.path.getsize(fn) // 1024} KB')


if __name__ == '__main__':
    main()
