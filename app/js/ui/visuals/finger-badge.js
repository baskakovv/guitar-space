// Значок пальца в SVG: кружок с буквой (правая), скруглённый квадрат с цифрой (левая), пустой кружок «0» (открытая струна).
import { fingerStyle } from './finger-style.js';
import { s, inkOn } from './svg.js';

/** fingerBadge(key, {r, fontSize, ring}) → <g> с центром в (0,0). ring — цвет обводки (по умолчанию белый). */
export function fingerBadge(key, { r = 26, fontSize = Math.round(r * 1.35), ring = '#fff', strokeW = 4 } = {}) {
  const st = fingerStyle(key);
  const g = s('g', { class: `finger-badge finger-${st.hand}` });
  if (st.shape === 'square') {
    g.append(s('rect', { x: -r, y: -r, width: 2 * r, height: 2 * r, rx: r * 0.34, fill: st.color, stroke: ring, 'stroke-width': strokeW }));
  } else if (st.shape === 'ring') {
    g.append(s('circle', { r, fill: 'rgba(8,12,44,.55)', stroke: ring, 'stroke-width': strokeW }));
  } else {
    g.append(s('circle', { r, fill: st.color, stroke: ring, 'stroke-width': strokeW }));
  }
  g.append(s('text', { class: 'finger-badge-text', 'text-anchor': 'middle', y: fontSize * 0.36, 'font-size': fontSize, 'font-weight': 900, fill: st.shape === 'ring' ? '#fff' : inkOn(st.color), text: st.label }));
  return g;
}
