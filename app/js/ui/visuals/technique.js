// Анимация приёма: лягушка-большой палец (апояндо) и пальчики-пилоты i/m/a (тирандо).
// Вид со стороны розетки: струны — цветные точки в ряд (6-я слева … 1-я справа), внизу дека-«кроватки».
import { stringColor } from '../../core/notes.js';
import { stringWidth, RIGHT_FINGERS } from './geometry.js';
import { s, tween, reduceMotion } from './svg.js';

const W = 300, H = 330;
const X = n => 40 + (6 - n) * 44;
const SY = 178;                 // y струн
const DECK = 262;               // верх деки
const DUR = 1150;
const HOME = { i: 3, m: 2, a: 1 };
const rad = n => 8 + stringWidth(n) * 1.2;
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
/** кусочная интерполяция по ключам [[t, v], …] */
function track(keys, t) {
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) {
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
    return lerp(v0, v1, ease((t - t0) / (t1 - t0 || 1)));
  }
  return keys[keys.length - 1][1];
}

export function createTechnique(el, { finger = 'p' } = {}) {
  const kind = finger === 'p' ? 'thumb' : 'fingers';
  const set = kind === 'fingers' ? [...finger] : ['p'];
  const svg = s('svg', { class: 'tech', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': kind === 'thumb' ? 'Как играет большой палец' : 'Как играют пальцы' });

  svg.append(s('defs', {},
    s('linearGradient', { id: 'tech-deck', x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: 0, 'stop-color': '#c47a2e' }), s('stop', { offset: 1, 'stop-color': '#8a4f1c' })),
    s('radialGradient', { id: 'tech-sky' }, s('stop', { offset: 0, 'stop-color': 'rgba(76,201,240,.18)' }), s('stop', { offset: 1, 'stop-color': 'rgba(76,201,240,0)' }))));
  svg.append(s('rect', { x: 0, y: 0, width: W, height: H, rx: 26, fill: 'rgba(10,16,48,.55)', stroke: 'rgba(126,240,217,.35)', 'stroke-width': 2 }),
    s('ellipse', { cx: W / 2, cy: 150, rx: 150, ry: 140, fill: 'url(#tech-sky)' }));
  // дека
  svg.append(s('path', { d: `M0 ${DECK + 8} Q${W / 2} ${DECK - 14} ${W} ${DECK + 8} V${H - 26} Q${W} ${H} ${W - 26} ${H} H26 Q0 ${H} 0 ${H - 26} Z`, fill: 'url(#tech-deck)' }),
    s('path', { d: `M10 ${DECK + 26} Q${W / 2} ${DECK + 6} ${W - 10} ${DECK + 26}`, fill: 'none', stroke: '#7a4310', 'stroke-opacity': .5, 'stroke-width': 3 }));
  // кроватки: чей палец на какой струне (закрепление R3)
  const homes = [[6, 'p'], [5, 'p'], [4, 'p'], [3, 'i'], [2, 'm'], [1, 'a']];
  for (const [n, f] of homes) {
    const c = RIGHT_FINGERS[f].color;
    svg.append(s('rect', { x: X(n) - 19, y: DECK + 22, width: 38, height: 36, rx: 12, fill: c, opacity: .92, stroke: '#fff', 'stroke-opacity': .6, 'stroke-width': 2 }),
      s('text', { x: X(n), y: DECK + 49, 'text-anchor': 'middle', class: 'tech-bed', fill: f === 'a' || f === 'i' || f === 'm' || f === 'p' ? '#0b1030' : '#fff', text: n }));
  }

  // струны-точки
  const dots = {};
  for (let n = 1; n <= 6; n++) {
    const g = s('g', { class: 'tech-dot' });
    const ring = s('circle', { cx: X(n), cy: SY, r: rad(n) + 8, fill: 'none', stroke: stringColor(n), 'stroke-width': 3, opacity: 0 });
    const c = s('circle', { cx: X(n), cy: SY, r: rad(n), fill: stringColor(n), stroke: '#fff', 'stroke-width': 2.5 });
    g.append(ring, c);
    svg.append(g);
    dots[n] = { g, ring, c };
  }
  const setDot = (n, dy, ringOp = 0) => {
    dots[n].g.setAttribute('transform', `translate(0 ${dy.toFixed(2)})`);
    dots[n].ring.setAttribute('opacity', ringOp.toFixed(2));
  };

  // «кочка»-подсказка для p
  const restMark = s('circle', { r: 26, fill: 'rgba(61,220,132,.2)', stroke: '#3ddc84', 'stroke-width': 3.5, 'stroke-dasharray': '6 6', class: 'tech-rest', style: 'display:none' });
  svg.append(restMark);

  // ---- персонажи
  function makeFrog() {
    const g = s('g', { class: 'tech-frog' });
    g.append(
      s('ellipse', { cx: 0, cy: 6, rx: 25, ry: 21, fill: '#3ddc84', stroke: '#1a8a52', 'stroke-width': 3 }),
      s('circle', { cx: -14, cy: -12, r: 10, fill: '#3ddc84', stroke: '#1a8a52', 'stroke-width': 3 }),
      s('circle', { cx: 14, cy: -12, r: 10, fill: '#3ddc84', stroke: '#1a8a52', 'stroke-width': 3 }),
      s('circle', { cx: -14, cy: -13, r: 6.5, fill: '#fff' }), s('circle', { cx: 14, cy: -13, r: 6.5, fill: '#fff' }),
      s('circle', { class: 'pupil', cx: -13, cy: -12, r: 3.4, fill: '#0b1030' }), s('circle', { class: 'pupil', cx: 15, cy: -12, r: 3.4, fill: '#0b1030' }),
      s('path', { d: 'M-11 4 Q0 14 11 4', fill: 'none', stroke: '#0f5a34', 'stroke-width': 3, 'stroke-linecap': 'round' }),
      s('text', { x: 0, y: 25, 'text-anchor': 'middle', class: 'tech-frog-p', fill: '#0b3a20', text: 'p' }));
    svg.append(g);
    return g;
  }
  const frog = kind === 'thumb' ? makeFrog() : null;

  const fingers = {};
  function makeFinger(f) {
    const info = RIGHT_FINGERS[f];
    const g = s('g', { class: 'tech-finger' });
    const sleepEyes = s('g', { class: 'eyes-sleep' },
      s('path', { d: 'M-11 -46 q4 5 8 0 M3 -46 q4 5 8 0', fill: 'none', stroke: '#6b3b1d', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    const awakeEyes = s('g', { class: 'eyes-awake' },
      s('circle', { cx: -7, cy: -46, r: 5.5, fill: '#fff' }), s('circle', { cx: 7, cy: -46, r: 5.5, fill: '#fff' }),
      s('circle', { cx: -6, cy: -45, r: 2.8, fill: '#0b1030' }), s('circle', { cx: 8, cy: -45, r: 2.8, fill: '#0b1030' }),
      s('ellipse', { cx: 0, cy: -31, rx: 4, ry: 5, fill: '#8a3d20' }));
    g.append(
      s('rect', { x: -19, y: -86, width: 38, height: 86, rx: 19, fill: '#ffd7b5', stroke: '#c98d5a', 'stroke-width': 3 }),
      s('ellipse', { cx: 0, cy: -9, rx: 12, ry: 8, fill: info.color, stroke: '#fff', 'stroke-width': 2 }),
      sleepEyes, awakeEyes,
      s('text', { x: 0, y: -66, 'text-anchor': 'middle', class: 'tech-fl', fill: '#7a4a2a', text: f }),
      s('text', { class: 'tech-z', x: 24, y: -78, text: 'z' }));
    svg.append(g);
    return g;
  }
  if (kind === 'fingers') for (const f of set) fingers[f] = makeFinger(f);

  // ---- состояние
  let cur = null;              // текущая струна
  let awake = null;            // какой палец бодрствует
  const place = {};            // положение персонажей {x, y}
  let cancel = null;

  const fingerHomeX = f => X(HOME[f]);
  function draw() {
    if (frog) {
      const p = place.frog;
      frog.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${(1.3 * (p.sx ?? 1)).toFixed(3)} ${(1.3 * (p.sy ?? 1)).toFixed(3)})`);
    }
    for (const f of set) {
      if (kind !== 'fingers') continue;
      const p = place[f];
      fingers[f].setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      fingers[f].classList.toggle('awake', awake === f);
    }
  }
  const tipRest = SY - rad(1) - 26; // кончик пальца в «кроватке» над струной
  function resetPlaces(str) {
    if (frog) place.frog = { x: X(str ?? 6), y: SY - 36, sx: 1, sy: 1 };
    if (kind === 'fingers') for (const f of set) place[f] = { x: set.length === 1 && str ? X(str) : fingerHomeX(f), y: tipRest };
    draw();
  }
  for (let n = 1; n <= 6; n++) setDot(n, 0);
  resetPlaces(null);
  el.replaceChildren(svg);

  function activeFinger(str) {
    if (kind !== 'fingers') return null;
    if (set.length === 1) return set[0];
    return set.find(f => HOME[f] === str) ?? set[0];
  }

  function stop() { cancel?.(); cancel = null; }

  function setString(str) {
    stop();
    cur = str;
    for (let n = 1; n <= 6; n++) setDot(n, 0);
    if (str == null) {
      awake = null;
      restMark.style.display = 'none';
      resetPlaces(null);
      return;
    }
    awake = activeFinger(str);
    if (frog) {
      const r = str - 1;
      if (r >= 1) { restMark.setAttribute('transform', `translate(${X(r)} ${SY})`); restMark.style.display = ''; } else restMark.style.display = 'none';
      // лягушка, если уже сидит на этой струне после предыдущего приёма, остаётся
      if (!(place.frog.sat === str)) { place.frog = { x: X(str), y: SY - 36, sx: 1, sy: 1 }; }
    } else {
      restMark.style.display = 'none';
      resetPlaces(str);
    }
    draw();
  }

  /** Один приём на струне str; Promise выполняется по окончании. */
  function play(str) {
    return new Promise(resolve => {
      if (str !== cur) setString(str);
      stop();
      const rm = reduceMotion();
      if (frog) {
        const start = { x: place.frog.x, y: place.frog.y };
        const xs = X(str), xr = X(Math.max(1, str - 1));
        const dyT = rad(str) + 22;           // центр лягушки на струне (опущена)
        const hover = SY - 36 - 4;
        const restY = SY - rad(Math.max(1, str - 1)) - 26;
        cancel = tween(rm ? 200 : DUR, t => {
          const x = track([[0, start.x], [.2, xs], [.42, xs], [.7, xr], [1, xr]], t);
          const y = track([[0, start.y], [.12, hover - 14], [.22, hover], [.42, SY + 8 - dyT + 30], [.52, SY - dyT + 10], [.7, restY + 4], [1, restY + 4]], t);
          const sx = track([[0, 1], [.1, 1.12], [.22, .92], [.42, 1.1], [.7, 1], [1, 1]], t);
          const sy = track([[0, 1], [.1, .85], [.22, 1.12], [.42, .9], [.7, 1], [1, 1]], t);
          place.frog = { x, y, sx, sy };
          // струна: прогиб при толчке, затем дрожь
          let dy = 0, ring = 0;
          if (t < .42) dy = track([[.2, 0], [.42, 24]], Math.max(.2, t));
          else { const tau = t - .42; dy = 24 * Math.cos(tau * 70) * Math.exp(-tau * 10); ring = Math.max(0, 1 - tau * 2.4); }
          setDot(str, dy, ring);
          if (str - 1 >= 1) setDot(str - 1, track([[.5, 0], [.7, 7]], Math.max(.5, t)), 0);
          draw();
        }, () => { place.frog.sat = str - 1 >= 1 ? str - 1 : undefined; place.frog.x = xr; cancel = null; resolve(); });
      } else {
        const f = awake ?? activeFinger(str);
        const p = place[f];
        const x = set.length === 1 ? X(str) : fingerHomeX(f);
        const touch = SY - rad(str) - 2;      // кончик касается струны
        cancel = tween(rm ? 200 : DUR, t => {
          const fy = track([[0, tipRest], [.18, tipRest - 10], [.34, touch], [.5, touch - 40], [.58, touch - 58], [.8, tipRest - 8], [1, tipRest]], t);
          p.x = x; p.y = fy;
          let dy = 0, ring = 0;
          if (t < .5) dy = track([[.34, 0], [.5, -40]], Math.max(.34, t)); else { const tau = t - .5; dy = -40 * Math.cos(tau * 60) * Math.exp(-tau * 9); ring = Math.max(0, 1 - tau * 2.4); }
          setDot(str, dy, ring);
          draw();
        }, () => { cancel = null; resolve(); });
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
