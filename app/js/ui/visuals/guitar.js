// Гитара целиком (вид сбоку, головка слева): каждая часть нажимается и подсвечивается.
import { fretX } from './geometry.js';
import { stringColor } from '../../core/notes.js';
import { s } from './svg.js';

export const PART_NAMES = {
  head: 'головка', pegs: 'колки', neck: 'гриф', frets: 'лады',
  body: 'корпус', soundhole: 'розетка', bridge: 'подставка', strings: 'струны',
};

const W = 1000, H = 440, CY = 220;
const NECK_X0 = 190, NECK_X1 = 530, NECK_Y0 = 178, NECK_Y1 = 262;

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

  // корпус: один контур с талией
  const BODY = 'M500 152 C540 150 560 105 610 105 C665 105 690 160 725 160 C765 160 790 58 860 58 C940 58 985 130 985 220 '
    + 'C985 310 940 382 860 382 C790 382 765 280 725 280 C690 280 665 335 610 335 C560 335 540 290 500 288 Z';
  svg.append(part('body',
    s('path', { d: BODY, fill: '#d98f3f', stroke: '#6b3a12', 'stroke-width': 5, 'stroke-linejoin': 'round' }),
    s('path', { d: BODY, fill: 'none', stroke: '#fff2cf', 'stroke-opacity': .4, 'stroke-width': 3, transform: 'translate(492 220) scale(.94) translate(-492 -220)' })));
  // гриф
  svg.append(part('neck', s('rect', { x: NECK_X0, y: NECK_Y0, width: NECK_X1 - NECK_X0, height: NECK_Y1 - NECK_Y0, fill: 'url(#gt-neck)', stroke: '#2a150a', 'stroke-width': 3 })));
  // лады
  const fr = s('g');
  for (let n = 1; n <= 7; n++) {
    const x = NECK_X0 + fretX(n, 7, NECK_X1 - NECK_X0);
    fr.append(s('rect', { x: x - 9, y: NECK_Y0, width: 18, height: NECK_Y1 - NECK_Y0, fill: 'transparent' }), s('rect', { x: x - 3, y: NECK_Y0, width: 6, height: NECK_Y1 - NECK_Y0, fill: '#e9edf8' }));
  }
  fr.append(s('rect', { x: NECK_X0 - 4, y: NECK_Y0 - 3, width: 10, height: NECK_Y1 - NECK_Y0 + 6, rx: 3, fill: '#f6efdc' }));
  svg.append(part('frets', fr));
  // головка и колки
  svg.append(part('head', s('path', { d: `M40 ${CY - 48} Q22 ${CY} 40 ${CY + 48} H${NECK_X0 - 4} V${CY - 48} Z`, fill: '#2b1a40', stroke: '#9b7be0', 'stroke-width': 4, 'stroke-linejoin': 'round' })));
  const pegs = [];
  for (const x of [66, 110, 154]) for (const up of [true, false]) {
    const y = up ? CY - 64 : CY + 64;
    pegs.push(s('rect', { x: x - 4, y: up ? y : y - 16, width: 8, height: 16, fill: '#aeb9d8' }), s('circle', { cx: x, cy: up ? y - 8 : y + 8, r: 15, fill: '#f4d77a', stroke: '#8a6a14', 'stroke-width': 3 }));
  }
  svg.append(part('pegs', ...pegs));
  // розетка
  svg.append(part('soundhole',
    s('circle', { cx: 800, cy: CY, r: 62, fill: 'none', stroke: '#f2c27a', 'stroke-width': 8 }),
    s('circle', { cx: 800, cy: CY, r: 55, fill: 'url(#gt-hole)' }),
    s('circle', { cx: 800, cy: CY, r: 72, fill: 'none', stroke: '#6b3a12', 'stroke-width': 3, 'stroke-dasharray': '4 9', 'stroke-linecap': 'round' })));
  // подставка
  svg.append(part('bridge', s('rect', { x: 920, y: CY - 52, width: 30, height: 104, rx: 10, fill: '#3a1d0b', stroke: '#150a05', 'stroke-width': 3 })));
  // струны: нажимаются на корпусе между розеткой и подставкой
  const str = s('g');
  for (let n = 1; n <= 6; n++) {
    const y = 188 + (n - 1) * 12.8;
    str.append(s('line', { x1: NECK_X0 - 2, y1: y, x2: 935, y2: y, stroke: stringColor(n), 'stroke-width': 1.8 + (n - 1) * 0.8, 'pointer-events': 'none' }));
  }
  svg.append(part('strings', str, s('rect', { x: 876, y: 176, width: 42, height: 88, fill: 'transparent' })));

  if (showLabels) {
    const L = (name, x, y) => svg.append(s('text', { class: 'vz-plabel', x, y, 'text-anchor': 'middle', 'font-size': 30, 'font-weight': 800, fill: '#fff', stroke: '#0b1030', 'stroke-width': 7, 'paint-order': 'stroke', 'pointer-events': 'none', text: PART_NAMES[name] }));
    L('head', 110, 120); L('pegs', 110, 348); L('neck', 355, 150); L('frets', 355, 300);
    L('body', 700, 400); L('soundhole', 800, 320); L('bridge', 935, 150); L('strings', 640, 220);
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
