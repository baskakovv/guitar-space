// Где стоит реплика Аккордия в широкой раскладке: по центру между группами кнопок или, если там не помещается, широкой полосой под верхним рядом.
/** Сколько строк занимает текст: высота текста / высота строки (с округлением от погрешности вёрстки). */
export function bubbleLines(textHeight, lineHeight) {
  return lineHeight > 0 ? Math.max(1, Math.round(textHeight / lineHeight - 0.05)) : 1;
}
/** 'center' — в центре; 'wide' — полоса под навигацией. Широкая только если не влезает в maxLines и нет активного прогона. */
export function bubbleMode({ lines, maxLines = 3, running = false }) {
  return lines > maxLines && !running ? 'wide' : 'center';
}
