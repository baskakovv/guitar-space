// «Растопи лёд»: расчёт положения эффектов поверх нарисованного фона (winter.webp 1600×900, background-size: cover, position: center).
export const IMG_W = 1600, IMG_H = 900;
/** Ледяной блок с ёлкой и сама ёлка на картинке (в пикселях картинки). */
export const ICE_BOX = { x0: 640, x1: 1110, y0: 10, y1: 520 };
export const TREE_BOX = { x0: 740, x1: 1060, y0: 40, y1: 510 };

/** Как рисуется картинка imgW×imgH при `cover` по центру в боксе boxW×boxH: {scale, offX, offY}. */
export function coverMap(imgW, imgH, boxW, boxH) {
  const scale = Math.max(boxW / imgW, boxH / imgH);
  return { scale, offX: (boxW - imgW * scale) / 2, offY: (boxH - imgH * scale) / 2 };
}
/** Точка картинки → точка бокса. */
export function imageToScreen(pt, map) { return { x: map.offX + pt.x * map.scale, y: map.offY + pt.y * map.scale }; }

/** Огоньки гирлянды: ряды внутри треугольного силуэта ёлки (в пикселях картинки). */
export function treeLightPoints() {
  const cx = (TREE_BOX.x0 + TREE_BOX.x1) / 2, half = (TREE_BOX.x1 - TREE_BOX.x0) / 2, h = TREE_BOX.y1 - TREE_BOX.y0;
  const out = [];
  [[130, 1], [210, 2], [290, 3], [370, 3], [440, 4]].forEach(([dy, n], r) => {
    const y = TREE_BOX.y0 + dy, w = half * (dy / h) * 0.78;
    for (let i = 0; i < n; i++) out.push({ x: Math.round(cx + (n === 1 ? 0 : -w + (2 * w * i) / (n - 1) + (r % 2 ? 14 : -14))), y });
  });
  return out;
}
