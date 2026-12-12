// Гитара целиком (вид сбоку, головка слева): части нажимаются, подсвечиваются обводкой и получают табличку-название.
import { fretX } from './geometry.js';
import { stringColor } from '../../core/notes.js';
import { s } from './svg.js';

export const PART_NAMES = {
  head: 'головка', pegs: 'колки', neck: 'гриф', frets: 'лады',
  body: 'корпус', soundhole: 'розетка', bridge: 'подставка', strings: 'струны',
};

const W = 1000, H = 460, CY = 230;
const NUT = 200, NECK_END = 540, NECK_Y0 = 196, NECK_Y1 = 264, NECK_LEN = NECK_END - NUT;
const HOLE = { x: 810, y: CY };
const SADDLE_X = 929;
const BODY = 'M505 152 C540 150 560 111 612 111 C665 111 700 146 732 146 C770 146 790 60 870 60 C950 60 988 130 988 230 '
  + 'C988 330 950 400 870 400 C790 400 770 314 732 314 C700 314 665 349 612 349 C560 349 540 310 505 308 Z';
const HEAD = `M${NUT - 4} 196 L72 170 Q34 164 34 200 V260 Q34 296 72 290 L${NUT - 4} 264 Z`;
// колки: [x, верх?, струна]; верхние держат 1–3, нижние 4–6 (без пересечений)
const PEGS = [[164, true, 1], [120, true, 2], [76, true, 3], [76, false, 4], [120, false, 5], [164, false, 6]];
const edgeY = (x, top) => { const y = 170 + (x - 72) / (NUT - 4 - 72) * 26; return top ? y : 2 * CY - y; };
const nutY = n => 205 + (n - 1) * 10.2;
const saddleY = n => 192 + (n - 1) * 15.2;

// где рисовать табличку (центр) и что обводить
const TAG = { head: [120, 124], pegs: [120, 380], neck: [372, 120], frets: [372, 340], body: [700, 392], soundhole: [810, 330], bridge: [858, 132], strings: [650, 150] };

let uid = 0;

/** Повторные нажатия на гриф чередуют части: сначала «гриф», потом «лады», потом снова «гриф». */
export function nextNeckPart(current) { return current === 'neck' ? 'frets' : 'neck'; }

export function renderGuitar(el, opts = {}) {
  const id = `gt${++uid}`;
  const showAll = opts.labels === true;
  const onPart = opts.onPart;
  const svg = s('svg', { class: 'vz-svg vz-guitar', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Гитара' });
  const grad = (name, x2, y2, stops) => s('linearGradient', { id: `${id}-${name}`, x1: 0, y1: 0, x2, y2 }, stops.map(([o, c]) => s('stop', { offset: o, 'stop-color': c })));
  svg.append(s('defs', {},
    grad('body', 1, 1, [[0, '#f0b25c'], [0.55, '#c97a2e'], [1, '#9a5420']]),
    grad('neck', 0, 1, [[0, '#6a3a1c'], [0.5, '#4a2812'], [1, '#341a0b']]),
    grad('head', 0, 1, [[0, '#7a4524'], [1, '#3b2010']]),
    grad('fret', 0, 1, [[0, '#8e98ae'], [0.5, '#f4f6ff'], [1, '#7f8aa3']]),
    grad('bridge', 0, 1, [[0, '#6a3a1c'], [1, '#2b150a']]),
    s('radialGradient', { id: `${id}-hole`, cx: .5, cy: .5, r: .5 }, s('stop', { offset: 0, 'stop-color': '#030106' }), s('stop', { offset: .75, 'stop-color': '#120a10' }), s('stop', { offset: 1, 'stop-color': '#3a1a0c' })),
    s('radialGradient', { id: `${id}-knob`, cx: .35, cy: .3, r: .8 }, s('stop', { offset: 0, 'stop-color': '#fff6c8' }), s('stop', { offset: .5, 'stop-color': '#f1c94e' }), s('stop', { offset: 1, 'stop-color': '#8a6a14' })),
    s('filter', { id: `${id}-glow`, x: '-20%', y: '-20%', width: '140%', height: '140%' }, s('feGaussianBlur', { stdDeviation: 6 }))));

  // тёмная подложка: гитара не сливается с закатом
  svg.append(s('rect', { x: 6, y: 6, width: W - 12, height: H - 12, rx: 36, fill: 'rgba(8,12,44,.82)', stroke: 'rgba(126,240,217,.4)', 'stroke-width': 3 }));
  const art = s('g', { 'pointer-events': 'none' });
  svg.append(art);

  // ---- головка и струны до колков
  art.append(s('path', { d: HEAD, fill: `url(#${id}-head)`, stroke: '#1f1008', 'stroke-width': 4, 'stroke-linejoin': 'round' }));
  for (let k = 0; k < 4; k++) art.append(s('path', { d: `M${50 + k * 18} ${190 + k * 18} q60 -6 120 4`, stroke: '#2a150a', 'stroke-opacity': .35, 'stroke-width': 2, fill: 'none' }));
  for (const [px, top, str] of PEGS) {
    const ey = edgeY(px, top);
    const my = top ? ey + 14 : ey - 14;
    art.append(s('line', { x1: NUT - 4, y1: nutY(str), x2: px, y2: my, stroke: stringColor(str), 'stroke-width': 1.8 + (str - 1) * 0.8, 'stroke-linecap': 'round' }));
  }
  for (const [px, top] of PEGS) {
    const ey = edgeY(px, top);
    const ky = top ? ey - 22 : ey + 22;
    art.append(
      s('line', { x1: px, y1: top ? ey + 14 : ey - 14, x2: px, y2: ky, stroke: '#b9c3dc', 'stroke-width': 7, 'stroke-linecap': 'round' }),
      s('circle', { cx: px, cy: top ? ey + 14 : ey - 14, r: 7, fill: '#cfd7ea', stroke: '#6b7694', 'stroke-width': 2 }),
      s('circle', { cx: px, cy: ky, r: 16, fill: `url(#${id}-knob)`, stroke: '#6a4f10', 'stroke-width': 3 }),
      s('circle', { cx: px - 5, cy: ky - 6, r: 4.5, fill: '#fff', opacity: .9 }));
  }

  // ---- корпус
  art.append(
    s('path', { d: BODY, fill: `url(#${id}-body)`, stroke: '#f6e8c4', 'stroke-width': 7, 'stroke-linejoin': 'round' }),
    s('path', { d: BODY, fill: 'none', stroke: '#3a1d0b', 'stroke-width': 2, 'stroke-opacity': .7, transform: 'translate(747 230) scale(.962) translate(-747 -230)' }),
    s('ellipse', { cx: 640, cy: 150, rx: 95, ry: 22, fill: '#fff', opacity: .13, transform: 'rotate(-12 640 150)' }),
    s('ellipse', { cx: 850, cy: 120, rx: 110, ry: 26, fill: '#fff', opacity: .12, transform: 'rotate(-6 850 120)' }));
  for (let k = 0; k < 5; k++) art.append(s('path', { d: `M${560 + k * 30} ${120 + k * 6} q150 ${k % 2 ? 10 : -10} 340 ${k * 2}`, stroke: '#7a3f12', 'stroke-opacity': .22, 'stroke-width': 2, fill: 'none' }));

  // ---- гриф: палисандр, лады, инкрустации
  art.append(
    s('rect', { x: NUT, y: NECK_Y0, width: NECK_LEN + 10, height: NECK_Y1 - NECK_Y0, fill: `url(#${id}-neck)`, stroke: '#1f1008', 'stroke-width': 3 }));
  for (let k = 0; k < 7; k++) art.append(s('path', { d: `M${NUT + 4} ${NECK_Y0 + 8 + k * 9} q${NECK_LEN / 3} ${k % 2 ? 4 : -4} ${NECK_LEN / 2} 0 t${NECK_LEN / 2} 0`, stroke: '#1b0d06', 'stroke-opacity': .4, 'stroke-width': 1.6, fill: 'none' }));
  const fx = n => NUT + fretX(n, 7, NECK_LEN);
  for (const n of [3, 5, 7]) art.append(s('circle', { cx: (fx(n - 1) + fx(n)) / 2, cy: CY, r: 7, fill: '#f3e7c8', opacity: .9 }));
  for (let n = 1; n <= 7; n++) art.append(s('rect', { x: fx(n) - 3, y: NECK_Y0, width: 6, height: NECK_Y1 - NECK_Y0, fill: `url(#${id}-fret)` }));
  // порожек из слоновой кости с прорезями
  art.append(s('rect', { x: NUT - 8, y: NECK_Y0 - 4, width: 12, height: NECK_Y1 - NECK_Y0 + 8, rx: 3, fill: '#f6efdc', stroke: '#b8ad90', 'stroke-width': 1.5 }));
  for (let n = 1; n <= 6; n++) art.append(s('rect', { x: NUT - 8, y: nutY(n) - 1.2, width: 12, height: 2.4, fill: '#8a7d5c' }));

  // ---- розетка: три кольца и тёмное отверстие
  art.append(
    s('circle', { cx: HOLE.x, cy: HOLE.y, r: 80, fill: 'none', stroke: '#f6e8c4', 'stroke-width': 4 }),
    s('circle', { cx: HOLE.x, cy: HOLE.y, r: 72, fill: 'none', stroke: '#3a1d0b', 'stroke-width': 4 }),
    s('circle', { cx: HOLE.x, cy: HOLE.y, r: 65, fill: 'none', stroke: '#e0883a', 'stroke-width': 4, 'stroke-dasharray': '6 5' }),
    s('circle', { cx: HOLE.x, cy: HOLE.y, r: 60, fill: `url(#${id}-hole)`, stroke: '#2a1209', 'stroke-width': 3 }));

  // ---- подставка: костяной порожек и шесть колышков
  art.append(
    s('rect', { x: 912, y: 176, width: 52, height: 108, rx: 12, fill: `url(#${id}-bridge)`, stroke: '#150a05', 'stroke-width': 3 }),
    s('rect', { x: SADDLE_X - 3, y: 182, width: 7, height: 96, rx: 3, fill: '#f6efdc', stroke: '#b8ad90', 'stroke-width': 1 }));
  for (let n = 1; n <= 6; n++) art.append(s('circle', { cx: 951, cy: 190 + (n - 1) * 16.4, r: 4.6, fill: '#f6efdc', stroke: '#8a7d5c', 'stroke-width': 1.2 }));

  // ---- струны
  for (let n = 1; n <= 6; n++) {
    art.append(s('line', { x1: NUT - 4, y1: nutY(n), x2: SADDLE_X, y2: saddleY(n), stroke: stringColor(n), 'stroke-width': 1.8 + (n - 1) * 0.8, 'stroke-linecap': 'round' }));
  }

  // ---- зоны нажатия (прозрачные, не меньше 48 px при 1024×600), сверху вниз по порядку наложения
  const hits = s('g', { fill: 'transparent', style: 'cursor:pointer' });
  const hit = (name, el2) => { el2.setAttribute('data-part', name); hits.append(el2); };
  hit('body', s('path', { d: BODY }));
  hit('strings', s('rect', { x: 540, y: 184, width: 380, height: 92, rx: 12 }));
  hit('neck', s('rect', { x: NUT - 6, y: NECK_Y0 - 10, width: NECK_END - NUT + 12, height: NECK_Y1 - NECK_Y0 + 20 })); // весь гриф — одна зона
  hit('head', s('path', { d: HEAD, stroke: 'transparent', 'stroke-width': 24 }));
  for (const [px, top] of PEGS) hit('pegs', s('circle', { cx: px, cy: top ? edgeY(px, top) - 22 : edgeY(px, top) + 22, r: 36 }));
  hit('bridge', s('rect', { x: 900, y: 166, width: 70, height: 128, rx: 14 }));
  hit('soundhole', s('circle', { cx: HOLE.x, cy: HOLE.y, r: 62 }));
  svg.append(hits);

  // ---- подсветка и табличка поверх всего
  const hl = s('g', { 'pointer-events': 'none' });
  const tags = s('g', { 'pointer-events': 'none' });
  svg.append(hl, tags);

  const outlines = {
    head: () => [s('path', { d: HEAD })],
    pegs: () => PEGS.map(([px, top]) => s('circle', { cx: px, cy: top ? edgeY(px, top) - 22 : edgeY(px, top) + 22, r: 21 })),
    neck: () => [s('rect', { x: NUT, y: NECK_Y0, width: NECK_LEN + 10, height: NECK_Y1 - NECK_Y0 })],
    frets: () => Array.from({ length: 7 }, (_, i) => s('rect', { x: fx(i + 1) - 6, y: NECK_Y0 - 3, width: 12, height: NECK_Y1 - NECK_Y0 + 6, rx: 3 })),
    body: () => [s('path', { d: BODY })],
    soundhole: () => [s('circle', { cx: HOLE.x, cy: HOLE.y, r: 84 })],
    bridge: () => [s('rect', { x: 910, y: 174, width: 56, height: 112, rx: 14 })],
    strings: () => [s('rect', { x: NUT - 6, y: 186, width: SADDLE_X - NUT + 10, height: 88, rx: 14 })],
  };

  function drawOutline(name) {
    const style = { fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
    const halo = s('g', { filter: `url(#${id}-glow)`, opacity: .85 });
    const line = s('g');
    for (const e of outlines[name]()) {
      const a = e.cloneNode(true);
      for (const [k, v] of Object.entries({ ...style, stroke: '#ffc83d', 'stroke-width': 12 })) a.setAttribute(k, v);
      halo.append(a);
      for (const [k, v] of Object.entries({ ...style, stroke: '#ffe27a', 'stroke-width': 6 })) e.setAttribute(k, v);
      e.append(s('animate', { attributeName: 'stroke-width', values: '4;9;4', dur: '1.1s', repeatCount: 'indefinite' }));
      line.append(e);
    }
    hl.append(halo, line);
  }

  function tagFor(name) {
    const k = Math.min((svg.clientWidth || 700) / W, (svg.clientHeight || 320) / H) || 0.7;
    const fs = Math.round(Math.max(26, 26 / k));
    const text = PART_NAMES[name];
    const w = text.length * fs * 0.62 + 30, h = fs + 18;
    let [cx, cy] = TAG[name];
    cx = Math.min(W - w / 2 - 14, Math.max(w / 2 + 14, cx));
    cy = Math.min(H - h / 2 - 14, Math.max(h / 2 + 14, cy));
    return s('g', { class: 'vz-tag' },
      s('rect', { x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: h / 2, fill: '#fffdf4', stroke: '#ffc83d', 'stroke-width': 4 }),
      s('text', { x: cx, y: cy + fs * 0.34, 'text-anchor': 'middle', 'font-size': fs, 'font-weight': 800, fill: '#1b1f4a', text }));
  }

  let current = null;
  function paint() {
    hl.replaceChildren();
    tags.replaceChildren();
    if (showAll) for (const name of Object.keys(PART_NAMES)) tags.append(tagFor(name));
    if (current) {
      drawOutline(current);
      if (!showAll) tags.append(tagFor(current));
    }
  }
  function highlight(name) { current = name && outlines[name] ? name : null; paint(); }

  svg.addEventListener('click', (e) => {
    const t = e.target.closest?.('[data-part]');
    if (!t) return;
    const name = t.dataset.part === 'neck' ? nextNeckPart(current) : t.dataset.part;
    highlight(name);
    onPart?.(name);
  });

  el.replaceChildren(svg);
  highlight(opts.highlight);
  // размер таблички зависит от масштаба: пересчитываем при изменении размера
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => paint()); ro.observe(svg); }
  return { highlight, get current() { return current; }, destroy() { ro?.disconnect(); svg.remove(); } };
}
