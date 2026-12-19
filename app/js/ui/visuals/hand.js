// Рука: ладонь с запястьем и манжетой, четыре сужающихся пальца с ногтями, косой большой палец.
// Правая — p/i/m/a с цветными кольцами и линиями к своим струнам; левая — пальцы 1–4 над грифом.
import { stringColor } from '../../core/notes.js';
import { stringY, stringWidth, RIGHT_FINGERS, LEFT_FINGERS } from './geometry.js';
import { s } from './svg.js';
import { fingerStyle } from './finger-style.js';

const W = 1000, H = 460;
const OUTLINE = '#a8623c';
let uid = 0;

// Вид со спины, пальцы смотрят вправо. Правая: сверху вниз мизинец (отдыхает), a, m, i, большой p внизу.
// Левая: большой сверху (рядом с указательным), затем 1, 2, 3, 4 — линии к ладам не пересекаются.
const LAYOUT = {
  right: { rows: [['k', 42, 480], ['a', 114, 515], ['m', 190, 548], ['i', 266, 530]], palm: [14, 320], cuffDy: -30, thumb: { x: 190, y: 336, rot: 14 } },
  left: { rows: [[1, 176, 530], [2, 246, 555], [3, 316, 530], [4, 384, 505]], palm: [128, 420], cuffDy: 74, thumb: { x: 190, y: 146, rot: -18 } },
};
/** Чистая геометрия руки: y пальцев и основания большого (для тестов). */
export function handLayout(hand) {
  const L = LAYOUT[hand === 'left' ? 'left' : 'right'];
  return { fingers: Object.fromEntries(L.rows.map(([k, y]) => [String(k), y])), thumbY: L.thumb.y, thumb: L.thumb };
}

function taper(x0, y, L, w0, w1) {
  const r = w1 / 2;
  return `M${x0} ${y - w0 / 2} L${x0 + L - r} ${y - r} A${r} ${r} 0 0 1 ${x0 + L - r} ${y + r} L${x0} ${y + w0 / 2} Z`;
}

/**
 * opts: {hand:'right'|'left', map, show:'both'|'letters'|'names', compact, onFinger(key)}.
 * compact (только левая): мини-рука для песни — рамка по руке, без имён пальцев и мини-грифа, подсказка гасит чужие пальцы.
 * show скрывает один из видов подписи (для викторины: ответ не подписан); onFinger — касание пальца (p i m a или 1–4).
 * Возвращает {flash(key, kind), setHighlight(key|null), destroy()}.
 */
export function renderHand(el, opts = {}) {
  const right = opts.hand !== 'left';
  const compact = !right && Boolean(opts.compact);
  const showLetters = opts.show !== 'names', showNames = opts.show !== 'letters' && !compact;
  const hits = new Map(), bodies = new Map();
  const id = `hd${++uid}`;
  const map = right ? opts.map : null;
  const svg = s('svg', { class: 'vz-svg vz-hand', viewBox: compact ? '15 15 625 420' : `0 0 ${W} ${H}`, role: 'img', 'aria-label': right ? 'Правая рука' : 'Левая рука' });
  svg.append(
    s('defs', {}, s('linearGradient', { id: `${id}-skin`, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: 0, 'stop-color': '#ffdcbd' }), s('stop', { offset: 1, 'stop-color': '#efb085' }))),
    s('rect', { x: compact ? 21 : 6, y: compact ? 21 : 6, width: compact ? 613 : W - 12, height: compact ? 408 : H - 12, rx: 36, fill: 'rgba(8,12,44,.78)', stroke: 'rgba(126,240,217,.4)', 'stroke-width': 3 }));

  const LY = LAYOUT[right ? 'right' : 'left'];
  const [palmT, palmB] = LY.palm, cdy = LY.cuffDy, TH = LY.thumb;
  const withTarget = Boolean(map) || !right;
  const shift = withTarget ? 0 : 150;
  const g = s('g', { transform: `translate(${shift} 0)` });
  const skin = { fill: `url(#${id}-skin)`, stroke: OUTLINE, 'stroke-width': 4, 'stroke-linejoin': 'round' };

  // манжета скафандра, запястье и ладонь
  g.append(
    s('rect', { x: 100, y: 140 + cdy, width: 110, height: 120, ...skin }),
    s('rect', { x: 30, y: 106 + cdy, width: 84, height: 188, rx: 18, fill: '#f4f6ff', stroke: '#8d96ab', 'stroke-width': 4 }),
    s('rect', { x: 30, y: 176 + cdy, width: 84, height: 18, fill: '#2cc7b0' }),
    s('rect', { x: 30, y: 206 + cdy, width: 84, height: 8, fill: '#2cc7b0', opacity: .6 }),
    s('path', { d: `M150 ${palmT + 98} Q150 ${palmT} 200 ${palmT} H300 V${palmB} H210 Q150 ${palmB} 150 ${palmB - 66} Z`, ...skin }),
    s('ellipse', { cx: 200, cy: right ? TH.y + 4 : TH.y - 6, rx: 96, ry: 44, ...skin }));

  const ends = {};
  const finger = (key, y, xt, color, name, badge, base = 292, dim = false) => {
    const L = xt - base, w0 = dim ? 56 : 66, w1 = dim ? 46 : 54;
    const fg = s('g', { class: 'vz-fbody', 'data-finger': String(key), ...(dim ? { opacity: .45 } : {}) });
    g.append(fg); bodies.set(String(key), fg);
    fg.append(s('path', { d: taper(base, y, L, w0, w1), ...skin }));
    // кольцо цвета пальца и ноготь
    fg.append(
      s('rect', { x: xt - 78, y: y - 30, width: 20, height: 60, fill: color, opacity: .95, rx: 4 }),
      s('path', { d: `M${xt - 38} ${y - 17} H${xt - 18} a15 15 0 0 1 0 34 H${xt - 38} Z`, fill: '#ffeede', stroke: '#d79a78', 'stroke-width': 2 }),
      s('path', { d: `M${xt - 108} ${y - 27} q8 27 0 54`, stroke: '#c98a63', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }),
      s('path', { d: `M${base + 3} ${y - 28} q-9 28 0 56`, stroke: '#c98a63', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }));
    if (name && showNames) fg.append(s('text', { x: base + 20, y: y + 11, 'font-size': name.length > 11 ? 26 : 32, 'font-weight': 800, fill: '#3a2412', text: name }));
    // значок-буква снаружи руки
    if (badge !== null) {
      const bx = xt + 38;
      fg.append(
        right ? s('circle', { cx: bx, cy: y, r: 30, fill: color, stroke: '#fff', 'stroke-width': 5 })
          : s('rect', { x: bx - 30, y: y - 30, width: 60, height: 60, rx: 16, fill: color, stroke: '#fff', 'stroke-width': 5 }),
        s('text', { x: bx, y: y + 13, 'text-anchor': 'middle', 'font-size': 38, 'font-weight': 900, fill: '#0b1030', text: showLetters ? badge : '' }));
      ends[key] = { x: bx + 30, y };
    }
  };

  // большой палец под углом (без подписи у левой)
  const thumbInfo = right ? RIGHT_FINGERS.p : null;
  const tg = s('g', { transform: `translate(${TH.x} ${TH.y}) rotate(${TH.rot})` });
  g.append(tg);
  tg.append(s('path', { d: taper(0, 0, 250, 84, 66), ...skin }),
    s('rect', { x: 250 - 80, y: -33, width: 20, height: 66, fill: thumbInfo ? thumbInfo.color : '#d9c2ae', opacity: thumbInfo ? .95 : .5, rx: 4 }),
    s('path', { d: 'M212 -20 H232 a17 17 0 0 1 0 40 H212 Z', fill: '#ffeede', stroke: '#d79a78', 'stroke-width': 2 }));
  if (thumbInfo) {
    if (showNames) tg.append(s('text', { x: 66, y: 12, 'font-size': 32, 'font-weight': 800, fill: '#3a2412', text: thumbInfo.name }));
    const a = TH.rot * Math.PI / 180;
    const tipX = TH.x + 250 * Math.cos(a), tipY = TH.y + 250 * Math.sin(a);
    const bx = tipX + 34, by = tipY + 14;
    g.append(
      s('circle', { cx: bx, cy: by, r: 30, fill: thumbInfo.color, stroke: '#fff', 'stroke-width': 5 }),
      s('text', { x: bx, y: by + 13, 'text-anchor': 'middle', 'font-size': 38, 'font-weight': 900, fill: '#0b1030', text: showLetters ? 'p' : '' }),
      s('text', { x: bx + 30, y: by - 22, 'text-anchor': 'middle', 'font-size': 34, text: thumbInfo.emoji }));
    ends.p = { x: bx + 30, y: by };
  }

  if (right) {
    for (const [key, y, xt] of LY.rows) {
      if (key === 'k') { finger('k', y, xt, fingerStyle(4).color, '', null, 292, true); continue; } // мизинец правой: отдыхает, без подписи
      const f = RIGHT_FINGERS[key]; finger(key, y, xt, f.color, f.name, f.letter);
    }
  } else {
    for (const [key, y, xt] of LY.rows) finger(key, y, xt, fingerStyle(key).color, LEFT_FINGERS[key], String(key));
  }
  svg.append(g);

  if (map) {
    const SX0 = 790, SX1 = 975;
    const sy = n => stringY(n, H, 56);
    const links = s('g', { fill: 'none', 'stroke-width': 6, 'stroke-linecap': 'round' });
    const strs = s('g');
    for (let n = 1; n <= 6; n++) {
      strs.append(
        s('line', { x1: SX0, y1: sy(n), x2: SX1, y2: sy(n), stroke: stringColor(n), 'stroke-width': stringWidth(n) + 1, 'stroke-linecap': 'round' }),
        s('text', { x: SX0 + 8, y: sy(n) - 12, 'font-size': 28, 'font-weight': 800, fill: '#fff', stroke: '#0b1030', 'stroke-width': 5, 'paint-order': 'stroke', text: String(n) }));
    }
    for (const [k, v] of Object.entries(map)) {
      const e = ends[k];
      if (!e) continue;
      for (const n of [].concat(v)) {
        const x0 = e.x + shift, y0 = e.y, y1 = sy(n);
        links.append(s('path', { d: `M${x0} ${y0} C ${x0 + 50} ${y0}, ${SX0 - 50} ${y1}, ${SX0 - 6} ${y1}`, stroke: RIGHT_FINGERS[k].color }));
      }
    }
    svg.append(links, strs);
  } else if (!right && !compact) {
    // мини-гриф: пальцы 1–4 на ладах 1–4, соседние струны
    const FX0 = 730, FW = 235, frets = 4;
    const sy = n => stringY(n, 330, 30) + 66;
    svg.append(s('rect', { x: FX0 - 14, y: 70, width: FW + 40, height: 320, rx: 16, fill: '#4a2812', stroke: '#1f1008', 'stroke-width': 4 }),
      s('rect', { x: FX0 - 14, y: 70, width: 12, height: 320, fill: '#f6efdc' }));
    for (let f = 1; f <= frets; f++) svg.append(s('rect', { x: FX0 + (f * FW) / frets - 3, y: 70, width: 6, height: 320, fill: '#d4daea' }));
    for (let n = 1; n <= 6; n++) svg.append(s('line', { x1: FX0 - 10, y1: sy(n), x2: FX0 + FW + 22, y2: sy(n), stroke: stringColor(n), 'stroke-width': stringWidth(n) }));
    const place = { 1: [2, 1], 2: [3, 2], 3: [4, 3], 4: [5, 4] }; // палец → [струна, лад]
    for (const [f, [str, fr]] of Object.entries(place)) {
      const cx = FX0 + ((fr - 0.5) * FW) / frets, cy = sy(str);
      const e = ends[f];
      if (e) svg.append(s('path', { d: `M${e.x} ${e.y} C ${e.x + 40} ${e.y}, ${cx - 90} ${cy}, ${cx - 28} ${cy}`, stroke: fingerStyle(f).color, 'stroke-width': 5, fill: 'none', 'stroke-linecap': 'round', opacity: .9 }));
      svg.append(s('rect', { x: cx - 26, y: cy - 26, width: 52, height: 52, rx: 14, fill: fingerStyle(f).color, stroke: '#fff', 'stroke-width': 4 }),
        s('text', { x: cx, y: cy + 12, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 900, fill: '#0b1030', text: showLetters ? f : '' }));
    }
  }

  // области касания: невидимые прямоугольники на каждый палец (крупнее самого пальца)
  const hit = (key, shapes) => {
    const grp = s('g', { class: 'vz-finger', 'data-finger': key, style: 'cursor:pointer' }, shapes);
    grp.addEventListener('click', () => { flash(key, 'demo'); opts.onFinger?.(Number.isNaN(Number(key)) ? key : Number(key)); });
    g.append(grp);
    hits.set(String(key), grp);
  };
  const area = (x, y, w, h, r = 22) => s('rect', { class: 'vz-hit', x, y, width: w, height: h, rx: r, fill: 'rgba(255,255,255,0)', stroke: 'rgba(255,255,255,0)', 'stroke-width': compact ? 14 : 6 });
  for (const [key, y, xt] of LY.rows) if (key !== 'k') hit(key, [area(292, y - 41, xt + 74 - 292, 82)]);
  if (right) {
    const a = TH.rot * Math.PI / 180;
    const bx = TH.x + 250 * Math.cos(a) + 34, by = TH.y + 250 * Math.sin(a) + 14;
    hit('p', [s('g', { transform: `translate(${TH.x} ${TH.y}) rotate(${TH.rot})` }, area(0, -46, 330, 92, 30)), area(bx - 46, by - 46, 92, 92, 46)]);
  }
  const FL = { hit: '#3ddc84', wrong: '#ff6b6b', demo: '#ffffff', hint: '#ffe27a' };
  const timers = new Map();
  function paintHit(key, color, fill) {
    const r = hits.get(String(key));
    if (!r) return;
    for (const e of r.querySelectorAll('.vz-hit')) { e.setAttribute('stroke', color); e.setAttribute('fill', fill); }
  }
  function flash(key, kind = 'hit') {
    const c = FL[kind] ?? FL.demo;
    paintHit(key, c, `${c}40`);
    clearTimeout(timers.get(String(key)));
    timers.set(String(key), setTimeout(() => paintHit(key, 'rgba(255,255,255,0)', 'rgba(255,255,255,0)'), 900));
  }
  let lit = null;
  el.replaceChildren(svg);
  return {
    flash,
    /** Мягкая подсказка: рамка вокруг пальца остаётся, пока не вызвать setHighlight(null). */
    setHighlight(key) {
      if (lit != null) paintHit(lit, 'rgba(255,255,255,0)', 'rgba(255,255,255,0)');
      lit = key == null ? null : key;
      if (lit != null) paintHit(lit, FL.hint, `${FL.hint}40`);
      if (compact) for (const [k, b] of bodies) { if (lit != null && k !== String(lit)) b.setAttribute('opacity', '0.3'); else b.removeAttribute('opacity'); }
    },
    destroy() { timers.forEach(clearTimeout); svg.remove(); },
  };
}
