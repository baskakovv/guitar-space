// Раскладка сцены песни: шапка, гриф слева, Аккордий справа, дорожка во всю ширину. Всё в CSS-пикселях сцены, без DOM.
const lerp = (a, b, k) => a + (b - a) * k;

export const HEAD_H = 34;       // шапка: полоса тактов, «N подряд», подпись режима
export const CAT_ASPECT = 0.75; // ширина картинки Аккордия к высоте (с запасом)
const GAP = 8, LANE_MIN = 170, NECK_MIN = 80, SYL_H = 18, BAR_H = 14;
const NECK_SONG = 0.335, NECK_LEARN = 0.55, LANE_NO_NECK = 0.62;

/**
 * sceneLayout({w, h, grow: 0 песня … 1 разучивание, neck, frets, minGap}) →
 * {neck, lane: {y, h}, nowX, ppb, r, rowGap, top, cat: {x, y, h}, legend}
 * Экран слишком низкий (телефон набок): гриф ниже NECK_MIN не читается — его и букв пальцев нет, всё место у дорожки.
 * top — первая струна от верха дорожки; ppb — пикселей на долю; minGap — самое малое расстояние между соседними нотами (в долях).
 */
export function sceneLayout({ w, h, grow = 0, neck: wantNeck = true, frets = 5, minGap = 0.5 }) {
  const hasNeck = wantNeck && h - HEAD_H - GAP - LANE_MIN >= NECK_MIN;
  let neck = null, laneY;
  if (hasNeck) {
    const nh = Math.min(h * lerp(NECK_SONG, NECK_LEARN, grow), h - HEAD_H - GAP - LANE_MIN);
    const nx = lerp(Math.max(16, w * 0.04), 16, grow);
    const nw = lerp(Math.min(w * 0.6, nh * (frets > 6 ? 4.2 : 2.9)), w * 0.79, grow);
    neck = { x: nx, y: HEAD_H, w: nw, h: nh };
    laneY = HEAD_H + nh + GAP;
  } else laneY = Math.max(0, h - Math.max(LANE_MIN, h * LANE_NO_NECK));
  const lane = { y: laneY, h: h - laneY };

  const top = lane.h * 0.17, rowGap = lane.h * 0.13;
  const r = Math.max(4, Math.min(0.64 * rowGap, 40, top - BAR_H, lane.h - SYL_H - top - 5 * rowGap));
  const nowX = Math.max(w * 0.27, 120);
  const base = w * 0.153 * (hasNeck ? lerp(1, 0.8, grow) : 1);
  const ppb = Math.max(base, Math.min(base * 1.7, (2.1 * r) / minGap));

  // Аккордий: в свободном месте справа от грифа, ногами у края дорожки
  const left = (neck ? neck.x + neck.w : w * 0.5) + 10, room = w - left - 10;
  const catH = Math.max(0, Math.min(laneY - 4, room / CAT_ASPECT, hasNeck ? h * 0.36 : laneY - 4));
  const cat = { x: Math.max(left, w - 10 - Math.max(catH * CAT_ASPECT, Math.min(room, w * 0.17))), y: laneY + 2 - catH, h: catH };
  return { neck, lane, nowX, ppb, r, rowGap, top, cat, legend: hasNeck ? grow < 0.5 : !wantNeck };
}
