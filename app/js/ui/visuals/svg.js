// Крошечный помощник для SVG без внешних библиотек.
export const NS = 'http://www.w3.org/2000/svg';

export function s(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k) e.append(k);
  return e;
}

/** Тёмный или белый текст поверх цвета. */
export function inkOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.58 ? '#0b1030' : '#ffffff';
}

/** Один rAF-цикл на время `ms`; fn(t∈[0,1]); возвращает отмену. */
export function tween(ms, fn, done) {
  let raf = 0, t0 = 0, dead = false;
  const step = now => {
    if (dead) return;
    t0 ||= now;
    const t = Math.min(1, (now - t0) / ms);
    fn(t);
    if (t < 1) raf = requestAnimationFrame(step); else done?.();
  };
  raf = requestAnimationFrame(step);
  return () => { dead = true; cancelAnimationFrame(raf); };
}

export const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
