#!/usr/bin/env python3
"""Нарезка листа персонажей с прозрачным фоном на отдельные спрайты WebP.

Использование:
  python3 tools/slice_sprites.py <лист.png> <папка_вывода> имя1 имя2 ... [--rows] [--max-h 640]

Фигуры ищутся как связные области непрозрачных пикселей (по уменьшенной маске),
сортируются слева направо (или по рядам с --rows) и сохраняются под заданными именами.
"""
import sys, os
from collections import deque
from PIL import Image, ImageFilter, ImageChops


def components(alpha, scale=4, thr=20, min_px=2000):
    W, H = alpha.size
    small = alpha.resize((W // scale, H // scale), Image.BILINEAR)
    w, h = small.size
    px = small.load()
    seen = bytearray(w * h)
    comps = []
    for y in range(h):
        for x in range(w):
            if px[x, y] > thr and not seen[y * w + x]:
                q = deque([(x, y)]); seen[y * w + x] = 1; pts = []
                while q:
                    cx, cy = q.popleft(); pts.append((cx, cy))
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and px[nx, ny] > thr and not seen[ny * w + nx]:
                            seen[ny * w + nx] = 1; q.append((nx, ny))
                if len(pts) >= min_px:
                    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
                    comps.append(((min(xs), min(ys), max(xs), max(ys)), pts))
    return comps, (w, h)


def main():
    args = [a for a in sys.argv[1:]]
    rows = "--rows" in args
    max_h = 640
    if "--max-h" in args:
        i = args.index("--max-h"); max_h = int(args[i + 1]); del args[i:i + 2]
    args = [a for a in args if a != "--rows"]
    src, outdir, names = args[0], args[1], args[2:]
    os.makedirs(outdir, exist_ok=True)
    im = Image.open(src).convert("RGBA")
    W, H = im.size; S = 4
    comps, (w, h) = components(im.split()[3], S)
    if rows:
        comps.sort(key=lambda c: ((c[0][1] + c[0][3]) / 2 > h / 2, (c[0][0] + c[0][2]) / 2))
    else:
        comps.sort(key=lambda c: c[0][0])
    if len(comps) != len(names):
        sys.exit(f"Ожидал {len(names)} фигур, нашёл {len(comps)}: {[c[0] for c in comps]}")
    for name, ((x0, y0, x1, y1), pts) in zip(names, comps):
        m = Image.new("L", (w, h), 0); mp = m.load()
        for a, b in pts: mp[a, b] = 255
        m = m.filter(ImageFilter.MaxFilter(5)).resize((W, H), Image.NEAREST)
        box = (max(0, (x0 - 3) * S), max(0, (y0 - 3) * S), min(W, (x1 + 4) * S), min(H, (y1 + 4) * S))
        spr = im.crop(box); r, g, b, a = spr.split()
        spr = Image.merge("RGBA", (r, g, b, ImageChops.multiply(a, m.crop(box))))
        spr = spr.crop(spr.split()[3].point(lambda v: 255 if v > 10 else 0).getbbox())
        out = Image.new("RGBA", (spr.width + 16, spr.height + 16), (0, 0, 0, 0)); out.paste(spr, (8, 8))
        if out.height > max_h:
            out = out.resize((round(out.width * max_h / out.height), max_h), Image.LANCZOS)
        fn = os.path.join(outdir, f"{name}.webp")
        out.save(fn, "WEBP", quality=90, method=6)
        print(f"{name:12s} {out.size} {os.path.getsize(fn) // 1024} KB")


if __name__ == "__main__":
    main()
