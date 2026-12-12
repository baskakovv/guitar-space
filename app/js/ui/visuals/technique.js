// Анимация приёма: лягушка-большой палец (апояндо) и пальчики i/m/a (тирандо).
// Струны нарисованы так же, как на грифе: 1-я сверху, 6-я снизу, цвет и номер у каждой.
// Рука подходит справа (там зона щипка), стрелка показывает путь персонажа к своей струне.
import { stringColor } from '../../core/notes.js';
import { stringWidth, restString } from './geometry.js';
import { fingerStyle } from './finger-style.js';
import { s, tween, reduceMotion } from './svg.js';

const W = 360, H = 196;
const Y = n => 24 + (n - 1) * 31;
const LX0 = 58, LX1 = 200;        // линии струн
const HOME_X = 266;               // «кроватка»: где персонаж ждёт
const TOUCH_X = 196;              // у конца струны
/** Длительность приёма, мс. Только для проверок: dev-запуск с ?slowDemo=1 (main.js ставит __akkSlowDemo, лишь когда включён dev) замедляет приём. */
export const techniqueMs = () => (globalThis.__akkSlowDemo ? 7000 : 1200);
const HOME = { i: 3, m: 2, a: 1 };
const OFF = { i: 0, m: 26, a: 0 };   // m чуть правее: лица не налезают друг на друга
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
function track(keys, t) {
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) {
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
    return lerp(v0, v1, ease((t - t0) / (t1 - t0 || 1)));
  }
  return keys[keys.length - 1][1];
}

let uid = 0;

/**
 * createTechnique(el, {finger}) → {setString(n|null), play(n, {onProgress(t|null)}): Promise, idle(), stop(), destroy()}
 */
export function createTechnique(el, { finger = 'p' } = {}) {
  const id = `tq${++uid}`;
  const kind = finger === 'p' ? 'thumb' : 'fingers';
  const set = kind === 'fingers' ? [...finger] : ['p'];
  const svg = s('svg', { class: 'tech', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': kind === 'thumb' ? 'Как играет большой палец' : 'Как играют пальцы' });
  svg.append(s('defs', {}, s('marker', { id: `${id}-ar`, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, s('path', { d: 'M0 0 L10 5 L0 10 Z', fill: '#fff' }))));
  svg.append(s('rect', { x: 0, y: 0, width: W, height: H, rx: 24, fill: 'rgba(10,16,48,.6)', stroke: 'rgba(126,240,217,.35)', 'stroke-width': 2 }),
    s('rect', { x: 46, y: 6, width: 178, height: H - 12, rx: 18, fill: 'rgba(168,95,34,.30)' }));

  // строки-струны
  const rows = {};
  for (let n = 1; n <= 6; n++) {
    const col = stringColor(n), w = stringWidth(n) * .75;
    const glow = s('path', { fill: 'none', stroke: col, 'stroke-width': 16, 'stroke-linecap': 'round', opacity: 0 });
    const line = s('path', { fill: 'none', stroke: col, 'stroke-width': w, 'stroke-linecap': 'round' });
    svg.append(glow, line,
      s('circle', { cx: 26, cy: Y(n), r: 17, fill: col, stroke: '#fff', 'stroke-width': 2.5 }),
      s('text', { x: 26, y: Y(n) + 8.5, 'text-anchor': 'middle', class: 'tech-badge', fill: ['#ffd60a', '#4cc9f0', '#ff9f1c'].includes(col) ? '#0b1030' : '#fff', text: n }));
    rows[n] = { glow, line };
  }
  const bow = (n, A, glow = 0) => {
    const y = Y(n), d = `M${LX0} ${y} Q${(LX0 + LX1) / 2} ${(y + 2 * A).toFixed(2)} ${LX1} ${y}`;
    rows[n].line.setAttribute('d', d); rows[n].glow.setAttribute('d', d);
    rows[n].glow.setAttribute('opacity', glow.toFixed(2));
  };
  for (let n = 1; n <= 6; n++) bow(n, 0);

  // стрелки «персонаж → своя струна» и кочка
  const arrows = {};
  const mkArrow = key => { const a = s('line', { stroke: '#fff', 'stroke-width': 3, 'stroke-dasharray': '7 6', 'stroke-linecap': 'round', opacity: .8, 'marker-end': `url(#${id}-ar)`, style: 'display:none' }); svg.append(a); arrows[key] = a; return a; };
  const placeArrow = (key, row) => { const a = arrows[key]; const ox = OFF[key] ?? 0; a.setAttribute('x1', HOME_X + ox - 26); a.setAttribute('x2', LX1 + 16); a.setAttribute('y1', Y(row)); a.setAttribute('y2', Y(row)); a.style.display = ''; };
  const restMark = s('circle', { r: 21, fill: 'rgba(30,90,56,.75)', stroke: '#3ddc84', 'stroke-width': 3.5, 'stroke-dasharray': '6 6', class: 'tech-rest', style: 'display:none' });
  svg.append(restMark);

  function makeFrog() {
    const g = s('g', { class: 'tech-frog' });
    g.append(
      s('ellipse', { cx: 0, cy: 4, rx: 23, ry: 18, fill: fingerStyle('p').color, stroke: '#1a8a52', 'stroke-width': 3 }),
      s('circle', { cx: -13, cy: -11, r: 9, fill: fingerStyle('p').color, stroke: '#1a8a52', 'stroke-width': 3 }),
      s('circle', { cx: 13, cy: -11, r: 9, fill: fingerStyle('p').color, stroke: '#1a8a52', 'stroke-width': 3 }),
      s('circle', { cx: -13, cy: -12, r: 6, fill: '#fff' }), s('circle', { cx: 13, cy: -12, r: 6, fill: '#fff' }),
      s('circle', { cx: -12, cy: -11, r: 3.2, fill: '#0b1030' }), s('circle', { cx: 14, cy: -11, r: 3.2, fill: '#0b1030' }),
      s('path', { d: 'M-10 3 Q0 13 10 3', fill: 'none', stroke: '#0f5a34', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    svg.append(g);
    return g;
  }
  const frog = kind === 'thumb' ? makeFrog() : null;
  if (kind === 'thumb') mkArrow('p');

  const fingers = {};
  function makeFinger(f) {
    const info = fingerStyle(f);
    const g = s('g', { class: 'tech-finger' });
    g.append(
      s('circle', { r: 19, fill: '#ffd7b5', stroke: info.color, 'stroke-width': 5 }),
      s('path', { class: 'eyes-sleep', d: 'M-10 -3 q4 5 8 0 M2 -3 q4 5 8 0 M-6 9 q6 4 12 0', fill: 'none', stroke: '#6b3b1d', 'stroke-width': 2.8, 'stroke-linecap': 'round' }),
      s('g', { class: 'eyes-awake' },
        s('circle', { cx: -6, cy: -3, r: 4.2, fill: '#fff' }), s('circle', { cx: 6, cy: -3, r: 4.2, fill: '#fff' }),
        s('circle', { cx: -5, cy: -2.5, r: 2.2, fill: '#0b1030' }), s('circle', { cx: 7, cy: -2.5, r: 2.2, fill: '#0b1030' }),
        s('ellipse', { cx: 0, cy: 9, rx: 3.5, ry: 4.5, fill: '#8a3d20' })),
      s('text', { class: 'tech-emoji', x: 30, y: 9, text: info.emoji }),
      s('text', { class: 'tech-z', x: -4, y: -24, text: 'z' }));
    svg.append(g);
    return g;
  }
  if (kind === 'fingers') for (const f of set) { fingers[f] = makeFinger(f); mkArrow(f); }

  const place = {};
  let cur = null, awake = null, cancel = null, onProg = null;
  const rowOf = f => (set.length === 1 && cur ? cur : HOME[f]);

  function draw() {
    if (frog) {
      const p = place.frog;
      frog.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${(1.1 * (p.sx ?? 1)).toFixed(3)} ${(1.1 * (p.sy ?? 1)).toFixed(3)})`);
    }
    for (const f of set) {
      if (kind !== 'fingers') continue;
      const p = place[f];
      fingers[f].setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      fingers[f].classList.toggle('awake', awake === f);
    }
  }
  function resetPlaces() {
    if (frog) place.frog = { x: HOME_X, y: Y(cur ?? 6), sx: 1, sy: 1 };
    if (kind === 'fingers') for (const f of set) {
      const r = rowOf(f);
      place[f] = { x: HOME_X + (OFF[f] ?? 0), y: Y(r) };
      placeArrow(f, r);
    }
    draw();
  }
  resetPlaces();
  el.replaceChildren(svg);

  const activeFinger = str => (kind !== 'fingers' ? null : set.length === 1 ? set[0] : (set.find(f => HOME[f] === str) ?? set[0]));
  const stop = () => { cancel?.(); cancel = null; onProg?.(null); onProg = null; };

  function setString(str) {
    stop();
    cur = str;
    for (let n = 1; n <= 6; n++) bow(n, 0);
    awake = str == null ? null : activeFinger(str);
    const r = str == null ? null : restString(finger === 'p' ? 'p' : finger[0], str);
    if (frog) {
      if (str == null) { restMark.style.display = 'none'; arrows.p.style.display = 'none'; place.frog = { x: HOME_X, y: Y(6), sx: 1, sy: 1 }; }
      else {
        placeArrow('p', str);
        if (r != null) { restMark.setAttribute('cx', TOUCH_X); restMark.setAttribute('cy', Y(r)); restMark.style.display = ''; } else restMark.style.display = 'none';
        if (place.frog.sat !== str) place.frog = { x: HOME_X, y: Y(str), sx: 1, sy: 1 };
        else place.frog = { x: TOUCH_X, y: Y(str), sx: 1, sy: 1, sat: str };
      }
    } else resetPlaces();
    draw();
  }

  /** play(str, {onProgress, dur, from, to}): from..to — кусок анимации (0..1), dur — длительность всей анимации; нужны для показа одного шага карточки. */
  function play(str, { onProgress, dur, from = 0, to = 1 } = {}) {
    return new Promise(resolve => {
      if (str !== cur) setString(str);
      stop();
      onProg = onProgress ?? null;
      const rm = reduceMotion();
      const done = () => { cancel = null; onProg?.(null); onProg = null; resolve(); };
      if (frog) {
        const r = restString('p', str);
        const start = { ...place.frog };
        const ys = Y(str), yr = r != null ? Y(r) : ys;
        const xr = r != null ? TOUCH_X : HOME_X;
        const dir = r != null ? Math.sign(yr - ys) : 1;   // струна выгибается в сторону кочки
        cancel = tween(rm ? 200 : (dur ?? techniqueMs()) * (to - from), u => {
          const t = from + u * (to - from);
          const x = track([[0, start.x], [.22, TOUCH_X], [.46, TOUCH_X], [.72, xr], [1, xr]], t);
          const y = track([[0, start.y], [.12, ys - 16], [.26, ys - 3], [.46, ys + 5], [.58, Math.min(ys, yr) - 12], [.72, yr], [1, yr]], t);
          const sx = track([[0, 1], [.14, 1.1], [.26, .9], [.46, 1.15], [.72, 1], [1, 1]], t);
          const sy = track([[0, 1], [.14, .85], [.26, 1.1], [.46, .82], [.72, 1], [1, 1]], t);
          place.frog = { x, y, sx, sy };
          let A = 0, g = 0;
          if (t < .46) A = dir * track([[.26, 0], [.46, 11]], Math.max(.26, t));
          else { const tau = t - .46; A = dir * 11 * Math.cos(tau * 75) * Math.exp(-tau * 9); g = Math.max(0, .8 - tau * 2); }
          bow(str, A, g);
          draw();
          onProg?.(t);
        }, () => { place.frog.sat = r != null ? r : undefined; place.frog.x = xr; draw(); done(); });
      } else {
        const f = awake ?? activeFinger(str);
        const p = place[f];
        const row = rowOf(f), y = Y(row);
        cancel = tween(rm ? 200 : (dur ?? techniqueMs()) * (to - from), u => {
          const t = from + u * (to - from);
          const hx = HOME_X + (OFF[f] ?? 0);
          p.x = track([[0, hx], [.28, TOUCH_X + 6], [.4, TOUCH_X + 6], [.58, hx + 20], [.62, hx + 20], [.82, hx], [1, hx]], t);
          p.y = y;
          let A = 0, g = 0;
          if (t < .58) A = -track([[.4, 0], [.58, 12]], Math.max(.4, t)); else { const tau = t - .58; A = -12 * Math.cos(tau * 70) * Math.exp(-tau * 9); g = Math.max(0, .8 - tau * 2); }
          bow(row, A, g);
          draw();
          onProg?.(t);
        }, done);
      }
    });
  }

  return {
    setString, play,
    idle() { setString(null); },
    stop,
    destroy() { stop(); svg.remove(); },
  };
}
