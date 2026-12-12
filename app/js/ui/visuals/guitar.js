// Гитара целиком (вид сбоку, головка слева): каждая часть нажимается и подсвечивается.
import { fretX } from './geometry.js';
import { stringColor } from '../../core/notes.js';
import { s } from './svg.js';

export const PART_NAMES = {
  head: 'головка', pegs: 'колки', neck: 'гриф', frets: 'лады',
  body: 'корпус', soundhole: 'розетка', bridge: 'подставка', strings: 'струны',
};

const W = 1000, H = 440, CY = 220;
const NECK_X0 = 190, NECK_X1 = 580, NECK_Y0 = 178, NECK_Y1 = 262;

export function renderGuitar(el, opts = {}) {
  const showLabels = opts.labels ?? false;
  const onPart = opts.onPart;
  const svg = s('svg', { class: 'vz-svg vz-guitar', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Гитара' });
  svg.append(s('defs', {},
    s('linearGradient', { id: 'gt-body', x1: 0, y1: 0, x2: 1, y2: 1 }, s('stop', { offset: 0, 'stop-color': '#e39a45' }), s('stop', { offset: 1, 'stop-color': '#b46a28' })),
    s('linearGradient', { id: 'gt-neck', x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: 0, 'stop-color': '#7a4826' }), s('stop', { offset: 1, 'stop-color': '#4a2a14' })),
    s('radialGradient', { id: 'gt-hole' }, s('stop', { offset: 0, 'stop-color': '#07040c' }), s('stop', { offset: 1, 'stop-color': '#1d0e12' }))));

  const parts = new Map();
  const part = (name, ...kids) => {
    const g = s('g', { class: 'vz-part', 'data-part': name, style: 'cursor:pointer' }, ...kids);
    parts.set(name, g);
    return g;
  };

  // корпус: две дуги и талия
  svg.append(part('body',
    s('ellipse', { cx: 640, cy: CY, rx: 120, ry: 112, fill: 'url(#gt-body)', stroke: '#6b3a12', 'stroke-width': 4 }),
    s('ellipse', { cx: 830, cy: CY, rx: 152, ry: 160, fill: 'url(#gt-body)', stroke: '#6b3a12', 'stroke-width': 4 }),
    s('rect', { x: 690, y: CY - 92, width: 80, height: 184, fill: 'url(#gt-body)' }),
    s('ellipse', { cx: 830, cy: CY, rx: 140, ry: 148, fill: 'none', stroke: '#fff2cf', 'stroke-opacity': .35, 'stroke-width': 3 })));
  // гриф
  svg.append(part('neck', s('rect', { x: NECK_X0, y: NECK_Y0, width: NECK_X1 - NECK_X0, height: NECK_Y1 - NECK_Y0, fill: 'url(#gt-neck)', stroke: '#2a150a', 'stroke-width': 3 })));
  // лады
  const fr = s('g');
  for (let n = 1; n <= 7; n++) {
    const x = NECK_X0 + fretX(n, 7, NECK_X1 - NECK_X0 + 40);
    fr.append(s('rect', { x: x - 3, y: NECK_Y0, width: 6, height: NECK_Y1 - NECK_Y0, fill: '#e9edf8' }));
  }
  fr.append(s('rect', { x: NECK_X0 - 4, y: NECK_Y0 - 3, width: 10, height: NECK_Y1 - NECK_Y0 + 6, rx: 3, fill: '#f6efdc' }));
  svg.append(part('frets', s('rect', { x: NECK_X0 - 8, y: NECK_Y0, width: NECK_X1 - NECK_X0 + 8, height: NECK_Y1 - NECK_Y0, fill: 'transparent' }), fr));
  // головка и колки
  svg.append(part('head', s('path', { d: `M26 ${CY - 70} Q26 ${CY - 86} 46 ${CY - 86} H${NECK_X0 - 6} V${CY + 86} H46 Q26 ${CY + 86} 26 ${CY + 70} Z`, fill: '#2b1a40', stroke: '#9b7be0', 'stroke-width': 4 })));
  const pegs = [];
  for (const x of [58, 104, 150]) for (const y of [CY - 112, CY + 112]) {
    pegs.push(s('rect', { x: x - 5, y: y < CY ? y + 8 : y - 30, width: 10, height: 22, fill: '#aeb9d8' }), s('circle', { cx: x, cy: y, r: 17, fill: '#f4d77a', stroke: '#8a6a14', 'stroke-width': 3 }));
  }
  svg.append(part('pegs', ...pegs));
  // розетка
  svg.append(part('soundhole',
    s('circle', { cx: 790, cy: CY, r: 68, fill: 'none', stroke: '#f2c27a', 'stroke-width': 8 }),
    s('circle', { cx: 790, cy: CY, r: 60, fill: 'url(#gt-hole)' }),
    s('circle', { cx: 790, cy: CY, r: 76, fill: 'none', stroke: '#6b3a12', 'stroke-width': 3, 'stroke-dasharray': '4 9', 'stroke-linecap': 'round' })));
  // подставка
  svg.append(part('bridge', s('rect', { x: 926, y: CY - 50, width: 30, height: 100, rx: 10, fill: '#3a1d0b', stroke: '#150a05', 'stroke-width': 3 })));
  // струны: нажимаются на корпусе между розеткой и подставкой
  const str = s('g');
  for (let n = 1; n <= 6; n++) {
    const y = CY - 33 + (n - 1) * 13.2;
    str.append(s('line', { x1: NECK_X0 - 2, y1: y, x2: 940, y2: y, stroke: stringColor(n), 'stroke-width': 1.6 + (n - 1) * 0.7, 'pointer-events': 'none' }));
  }
  svg.append(part('strings', str, s('rect', { x: 868, y: CY - 44, width: 58, height: 88, fill: 'transparent' })));

  if (showLabels) {
    const L = (name, x, y) => svg.append(s('text', { class: 'vz-plabel', x, y, 'text-anchor': 'middle', 'font-size': 30, 'font-weight': 800, fill: '#fff', stroke: '#0b1030', 'stroke-width': 7, 'paint-order': 'stroke', 'pointer-events': 'none', text: PART_NAMES[name] }));
    L('head', 100, 56); L('pegs', 100, 424); L('neck', 385, 150); L('frets', 385, 305);
    L('body', 760, 400); L('soundhole', 790, 220); L('bridge', 941, 150);
  }

  let current = null;
  function highlight(name) {
    for (const [k, g] of parts) g.classList.toggle('on', k === name);
    current = name ?? null;
  }
  if (opts.highlight) highlight(opts.highlight);

  svg.addEventListener('click', (e) => {
    const g = e.target.closest?.('[data-part]');
    if (!g) return;
    const name = g.dataset.part;
    highlight(name);
    onPart?.(name);
  });

  el.replaceChildren(svg);
  return { highlight, get current() { return current; }, destroy() { svg.remove(); } };
}
