// Нотный стан для одной ноты. Гитару пишут октавой выше, чем она звучит: открытая первая струна — ми в верхнем промежутке.
import { midiToName } from '../core/notes.js';
import { s } from './visuals/svg.js';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const GAP = 16, TOP = 46, BOTTOM = TOP + 4 * GAP; // нижняя линейка — ступень 0 (ми первой октавы), верхняя — 8

/** Ступень на стане: 0 — нижняя линейка, 1 — промежуток над ней, 8 — верхняя; отрицательные — ниже стана. */
export function staffStep(midi) {
  const n = midiToName(midi + 12);
  return (n.octave - 4) * 7 + LETTERS.indexOf(n.letter) - 2;
}

/** renderStaff(midi, {clef, color}) → SVG: пять линеек, ключ, нота с палочкой и добавочными линейками. */
export function renderStaff(midi, { clef = true, color = '#1b2350' } = {}) {
  const step = staffStep(midi), y = BOTTOM - step * GAP / 2, x = clef ? 112 : 70, w = clef ? 160 : 140;
  const ink = '#1b2350', svg = s('svg', { viewBox: `0 0 ${w} 156`, class: 'staff' });
  for (let i = 0; i < 5; i++) svg.append(s('line', { x1: 6, x2: w - 6, y1: TOP + i * GAP, y2: TOP + i * GAP, stroke: ink, 'stroke-width': 2.4 }));
  if (clef) svg.append(s('path', { d: 'M37 101 C28 101 24 92 29 86 C35 79 49 83 49 95 C49 108 34 114 24 107 C10 97 15 80 28 69 C40 59 49 50 47 37 C46 27 37 27 35 40 C32 56 42 92 44 118 C45 132 30 135 28 124', fill: 'none', stroke: ink, 'stroke-width': 4.2, 'stroke-linecap': 'round' }), s('circle', { cx: 31, cy: 124, r: 5, fill: ink }));
  for (let k = -2; k >= step; k -= 2) svg.append(s('line', { x1: x - 18, x2: x + 18, y1: BOTTOM - k * GAP / 2, y2: BOTTOM - k * GAP / 2, stroke: ink, 'stroke-width': 2.4 }));
  for (let k = 10; k <= step; k += 2) svg.append(s('line', { x1: x - 18, x2: x + 18, y1: BOTTOM - k * GAP / 2, y2: BOTTOM - k * GAP / 2, stroke: ink, 'stroke-width': 2.4 }));
  const up = step < 4;
  svg.append(s('line', { x1: up ? x + 9 : x - 9, x2: up ? x + 9 : x - 9, y1: y, y2: up ? y - 44 : y + 44, stroke: ink, 'stroke-width': 3.2 }),
    s('ellipse', { cx: x, cy: y, rx: 11, ry: 8, transform: `rotate(-20 ${x} ${y})`, fill: color, stroke: ink, 'stroke-width': 2 }));
  if (midiToName(midi).sharp) svg.append(s('text', { x: x - 32, y: y + 9, 'font-size': 28, 'font-weight': 800, fill: ink, text: '♯' }));
  return svg;
}
