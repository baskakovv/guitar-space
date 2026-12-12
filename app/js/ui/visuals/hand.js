// Рука: пальцы подписаны. Правая — p/i/m/a с цветом и линиями к струнам; левая — номера 1–4.
import { stringColor } from '../../core/notes.js';
import { stringY, RIGHT_FINGERS, LEFT_FINGERS } from './geometry.js';
import { s, inkOn } from './svg.js';

const W = 1000, H = 440;
const SKIN = '#f3c9a1';

/** Правая рука сверху вниз как струны: a (1-я), m (2-я), i (3-я), p (4–6). */
const RIGHT_ROWS = ['a', 'm', 'i', 'p'];
const LEFT_ROWS = [1, 2, 3, 4];

export function renderHand(el, opts = {}) {
  const right = opts.hand !== 'left';
  const map = right ? opts.map : null;
  const svg = s('svg', { class: 'vz-svg vz-hand', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': right ? 'Правая рука' : 'Левая рука' });
  svg.append(s('rect', { x: 8, y: 8, width: W - 16, height: H - 16, rx: 34, fill: 'rgba(8,12,44,.72)', stroke: 'rgba(126,240,217,.35)', 'stroke-width': 3 }));

  const shift = map ? 0 : 150; // без струн — рука по центру
  const rowY = i => 78 + i * 94;
  const tip = r => (map ? 470 : 520) + (r === 3 ? -50 : 0);
  const rows = right ? RIGHT_ROWS : LEFT_ROWS;
  const g = s('g', { transform: `translate(${shift} 0)` });
  g.append(
    s('rect', { x: 30, y: 28, width: 190, height: 384, rx: 70, fill: SKIN, stroke: '#c79566', 'stroke-width': 4 }),
    s('rect', { x: 0, y: 150, width: 60, height: 140, rx: 24, fill: SKIN, stroke: '#c79566', 'stroke-width': 4 }));

  const fingerEnd = {};
  rows.forEach((key, i) => {
    const y = rowY(i);
    const info = right ? RIGHT_FINGERS[key] : null;
    const color = right ? info.color : '#ffd9b3';
    const x1 = tip(i), h = key === 'p' ? 84 : 70;
    g.append(s('rect', { x: 160, y: y - h / 2, width: x1 - 160, height: h, rx: h / 2, fill: color, stroke: 'rgba(0,0,0,.35)', 'stroke-width': 4 }));
    const ink = inkOn(color);
    const name = right ? info.name : LEFT_FINGERS[key];
    g.append(
      s('text', { x: 190, y: y + 12, 'font-size': 34, 'font-weight': 800, fill: ink, text: name }));
    const bx = x1 - 36;
    g.append(
      s('circle', { cx: bx, cy: y, r: 30, fill: '#fff', stroke: '#0b1030', 'stroke-width': 4 }),
      s('text', { x: bx, y: y + 14, 'text-anchor': 'middle', 'font-size': 40, 'font-weight': 900, fill: '#0b1030', text: right ? (key === 'p' ? '🐸' : key) : String(key) }));
    fingerEnd[key] = { x: x1, y };
  });
  svg.append(g);

  if (map) {
    // колонка струн справа и линии от пальцев к своим струнам
    const SX0 = 700, SX1 = 970;
    const sy = n => stringY(n, H, 52);
    const strs = s('g');
    for (let n = 1; n <= 6; n++) {
      strs.append(
        s('line', { x1: SX0, y1: sy(n), x2: SX1, y2: sy(n), stroke: stringColor(n), 'stroke-width': 3 + n * 1.3, 'stroke-linecap': 'round' }),
        s('circle', { cx: SX1 + 0, cy: sy(n), r: 0 }));
      strs.append(s('text', { x: SX0 + 14, y: sy(n) - 14, 'font-size': 26, 'font-weight': 800, fill: '#fff', text: String(n) }));
    }
    const links = s('g', { fill: 'none', 'stroke-width': 6, 'stroke-linecap': 'round', opacity: 0.95 });
    for (const [k, v] of Object.entries(map)) {
      const e = fingerEnd[k];
      if (!e) continue;
      for (const n of [].concat(v)) {
        const x0 = e.x + shift + 4, y0 = e.y, y1 = sy(n);
        links.append(s('path', { d: `M${x0} ${y0} C ${x0 + 90} ${y0}, ${SX0 - 90} ${y1}, ${SX0 - 6} ${y1}`, stroke: RIGHT_FINGERS[k].color }));
      }
    }
    svg.append(links, strs);
  }

  el.replaceChildren(svg);
  return { destroy() { svg.remove(); } };
}
