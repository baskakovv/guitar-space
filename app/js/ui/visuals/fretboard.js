// Гриф: деревянный, с ладами, цветными струнами, пальцем правой руки и метками левой.
import { OPEN_STRINGS, stringColor, midiToName, sfToMidi, parseSF } from '../../core/notes.js';
import { fretX, noteCenterX, stringY, stringWidth, ANIMALS, STRING_NAMES, RIGHT_FINGERS } from './geometry.js';
import { s, inkOn, tween } from './svg.js';

const VB_W = 1000, VB_H = 410;
const NECK_Y = 18, NECK_H = 340;
const NUT_X = 168, NECK_W = 500, NECK_END = NUT_X + NECK_W;
const STR_X0 = 96, STR_X1 = 968;
const ZONE_X = 770, ZONE_W = 140, ZONE_C = ZONE_X + ZONE_W / 2;
const Y = n => NECK_Y + stringY(n, NECK_H, 44);
const LATIN = { 1: 'E', 2: 'B', 3: 'G', 4: 'D', 5: 'A', 6: 'E' };
const solfege = n => midiToName(OPEN_STRINGS[n - 1].midi).solfege;

let uid = 0;

export function renderFretboard(el, opts = {}) {
  const id = `fb${++uid}`;
  const frets = opts.frets ?? 5;
  const labels = opts.labels ?? 'numbers';
  let marks = opts.marks ?? [];
  let target = opts.target ?? null;
  let rest = opts.rest ?? null;
  const vibs = new Map(); // string → cancel

  const svg = s('svg', { class: 'fb', viewBox: `0 0 ${VB_W} ${VB_H}`, role: 'img', 'aria-label': 'Гриф гитары' });

  // ---- defs
  svg.append(s('defs', {},
    s('linearGradient', { id: `${id}-neck`, x1: 0, y1: 0, x2: 0, y2: 1 },
      s('stop', { offset: 0, 'stop-color': '#6b3f20' }), s('stop', { offset: .5, 'stop-color': '#4a2a14' }), s('stop', { offset: 1, 'stop-color': '#3a200f' })),
    s('linearGradient', { id: `${id}-body`, x1: 0, y1: 0, x2: 1, y2: 1 },
      s('stop', { offset: 0, 'stop-color': '#d58a3a' }), s('stop', { offset: 1, 'stop-color': '#a85f22' })),
    s('linearGradient', { id: `${id}-head`, x1: 0, y1: 0, x2: 1, y2: 0 },
      s('stop', { offset: 0, 'stop-color': '#1a1030' }), s('stop', { offset: 1, 'stop-color': '#2b1a40' })),
    s('linearGradient', { id: `${id}-fret`, x1: 0, y1: 0, x2: 1, y2: 0 },
      s('stop', { offset: 0, 'stop-color': '#9aa3b8' }), s('stop', { offset: .5, 'stop-color': '#f4f6ff' }), s('stop', { offset: 1, 'stop-color': '#8d96ab' })),
    s('radialGradient', { id: `${id}-hole` },
      s('stop', { offset: 0, 'stop-color': '#07040c' }), s('stop', { offset: .8, 'stop-color': '#150b16' }), s('stop', { offset: 1, 'stop-color': '#2a1209' }))));

  // ---- дерево
  const wood = s('g', { class: 'fb-wood' });
  wood.append(
    s('rect', { x: 0, y: NECK_Y, width: NUT_X, height: NECK_H, rx: 26, fill: `url(#${id}-head)`, stroke: '#7ef0d9', 'stroke-opacity': .25, 'stroke-width': 2 }),
    s('path', { d: `M${NECK_END - 4} ${NECK_Y - 4} H${VB_W - 40} Q${VB_W - 4} ${NECK_Y - 4} ${VB_W - 4} ${NECK_Y + 40} V${NECK_Y + NECK_H - 40} Q${VB_W - 4} ${NECK_Y + NECK_H + 4} ${VB_W - 40} ${NECK_Y + NECK_H + 4} H${NECK_END - 4} Z`, fill: `url(#${id}-body)` }),
    s('rect', { x: NUT_X, y: NECK_Y, width: NECK_W + 4, height: NECK_H, fill: `url(#${id}-neck)` }));
  // прожилки дерева
  for (let k = 0; k < 9; k++) {
    const y = NECK_Y + 14 + k * 38 + (k % 2) * 6;
    wood.append(s('path', { d: `M${NUT_X} ${y} q${NECK_W / 3} ${k % 2 ? 6 : -6} ${NECK_W / 2} 0 t${NECK_W / 2} 0`, stroke: '#2a150a', 'stroke-opacity': .35, 'stroke-width': 2, fill: 'none' }));
  }
  for (let k = 0; k < 7; k++) {
    const y = NECK_Y + 20 + k * 52;
    wood.append(s('path', { d: `M${NECK_END} ${y} q60 ${k % 2 ? 8 : -8} 120 0 t120 0 t110 0`, stroke: '#7a4310', 'stroke-opacity': .35, 'stroke-width': 3, fill: 'none' }));
  }
  svg.append(wood);

  // розетка и мост
  svg.append(
    s('circle', { cx: ZONE_C, cy: NECK_Y + NECK_H / 2, r: 112, fill: '#8a4f1c', opacity: .55 }),
    s('circle', { cx: ZONE_C, cy: NECK_Y + NECK_H / 2, r: 104, fill: `url(#${id}-hole)`, stroke: '#f2c27a', 'stroke-width': 7 }),
    s('circle', { cx: ZONE_C, cy: NECK_Y + NECK_H / 2, r: 88, fill: 'none', stroke: '#c98d3e', 'stroke-width': 3, 'stroke-dasharray': '3 9', 'stroke-linecap': 'round', opacity: .8 }),
    s('rect', { x: 944, y: NECK_Y + 70, width: 26, height: NECK_H - 140, rx: 8, fill: '#2b170b', stroke: '#150a05', 'stroke-width': 2 }));

  // инкрустации
  const mid = NECK_Y + NECK_H / 2;
  for (const n of [3, 5, 7, 9, 12]) {
    if (n > frets) continue;
    const cx = NUT_X + noteCenterX(n, frets, NECK_W);
    const dots = n === 12 ? [mid - 62, mid + 62] : [mid];
    for (const cy of dots) svg.append(s('circle', { cx, cy, r: 11, fill: '#f1e6c9', opacity: .75 }));
  }
  // лады и порожек
  for (let n = 1; n <= frets; n++) {
    const x = NUT_X + fretX(n, frets, NECK_W);
    svg.append(s('rect', { x: x - 3.5, y: NECK_Y, width: 7, height: NECK_H, fill: `url(#${id}-fret)`, opacity: .95 }));
  }
  svg.append(s('rect', { x: NUT_X - 8, y: NECK_Y - 2, width: 12, height: NECK_H + 4, rx: 3, fill: '#f6efdc', stroke: '#b8ad90', 'stroke-width': 1.5 }));
  for (let n = 1; n <= frets; n++) {
    const x = NUT_X + noteCenterX(n, frets, NECK_W);
    svg.append(s('text', { x, y: NECK_Y + NECK_H + 40, 'text-anchor': 'middle', class: 'fb-fretnum', text: n }));
  }
  svg.append(s('text', { x: NUT_X - 22, y: NECK_Y + NECK_H + 40, 'text-anchor': 'middle', class: 'fb-fretnum fb-fretnum-open', text: '0' }));

  // зона щипка
  svg.append(s('rect', { class: 'fb-zone', x: ZONE_X, y: NECK_Y + 8, width: ZONE_W, height: NECK_H - 16, rx: 34 }));

  // подсветка клеток меток (под струнами)
  const cells = s('g', { class: 'fb-cells' });
  svg.append(cells);

  // ---- струны
  const strings = {};
  const stringLayer = s('g', { class: 'fb-strings' });
  for (let n = 1; n <= 6; n++) {
    const y = Y(n), col = stringColor(n), w = stringWidth(n);
    const g = s('g', { class: 'fb-string', 'data-string': n });
    const glow = s('g', { class: 'glow' },
      s('line', { x1: STR_X0, x2: STR_X1, y1: y, y2: y, stroke: col, 'stroke-width': 30, 'stroke-linecap': 'round', opacity: .22 }),
      s('line', { x1: STR_X0, x2: STR_X1, y1: y, y2: y, stroke: col, 'stroke-width': 16, 'stroke-linecap': 'round', opacity: .4 }));
    const still = s('g', { class: 'still' },
      s('line', { x1: STR_X0, x2: STR_X1, y1: y + 3, y2: y + 3, stroke: '#000', 'stroke-opacity': .4, 'stroke-width': w }),
      s('line', { x1: STR_X0, x2: STR_X1, y1: y, y2: y, stroke: col, 'stroke-width': w, 'stroke-linecap': 'round' }),
      s('line', { x1: STR_X0, x2: STR_X1, y1: y - w * .22, y2: y - w * .22, stroke: '#fff', 'stroke-opacity': .5, 'stroke-width': Math.max(.8, w * .22) }));
    const vib = s('path', { class: 'vib', fill: 'none', stroke: col, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    g.append(glow, still, vib);
    stringLayer.append(g);
    strings[n] = { g, vib, y, col, w };
  }
  svg.append(stringLayer);

  // метки левой руки
  const markLayer = s('g', { class: 'fb-marks' });
  svg.append(markLayer);

  // подписи струн на «головке»
  const badgeLayer = s('g', { class: 'fb-badges' });
  svg.append(badgeLayer);
  function drawBadges() {
    badgeLayer.replaceChildren();
    if (labels === 'none') return;
    for (let n = 1; n <= 6; n++) {
      const y = Y(n), col = stringColor(n);
      const g = s('g', { transform: `translate(52 ${y})`, class: 'fb-badge' });
      if (labels === 'animals') {
        g.append(s('circle', { r: 27, fill: 'rgba(10,16,48,.85)', stroke: col, 'stroke-width': 4 }),
          s('text', { class: 'fb-emoji', 'text-anchor': 'middle', y: 11, text: ANIMALS[n].emoji }));
      } else {
        const txt = labels === 'numbers' ? String(n) : labels === 'names' ? LATIN[n] : solfege(n);
        const big = labels === 'notes' && txt.length > 2;
        g.append(s('circle', { r: 27, fill: col, stroke: '#fff', 'stroke-width': 3 }),
          s('text', { class: 'fb-badge-text', 'text-anchor': 'middle', y: big ? 8 : 11, fill: inkOn(col), 'font-size': big ? 22 : 32, text: txt }));
      }
      badgeLayer.append(g);
    }
  }

  // слой подсказок правой руки
  const tagLayer = s('g', { class: 'fb-tags' });
  svg.append(tagLayer);
  const fxLayer = s('g', { class: 'fb-fx', 'pointer-events': 'none' });
  svg.append(fxLayer);

  function pill(x, y, text, fill, ink, extra = '') {
    const w = text.length * 17.5 + 34;
    return s('g', { class: `fb-pill ${extra}`, transform: `translate(${x - w} ${y})` },
      s('rect', { x: 0, y: -25, width: w, height: 50, rx: 25, fill, stroke: '#fff', 'stroke-opacity': .85, 'stroke-width': 2.5 }),
      s('text', { x: w / 2, y: 11, 'text-anchor': 'middle', class: 'fb-pill-text', fill: ink, text }));
  }

  function drawTarget() {
    tagLayer.replaceChildren();
    for (const [n, st] of Object.entries(strings)) st.g.classList.toggle('is-target', target?.string === Number(n));
    if (!target) return;
    const y = Y(target.string);
    const f = target.finger ? RIGHT_FINGERS[target.finger] : null;
    if (rest != null && rest >= 1 && rest <= 6) {
      const ry = Y(rest);
      tagLayer.append(s('g', { class: 'fb-rest' },
        s('circle', { cx: ZONE_C, cy: ry, r: 25, fill: 'rgba(61,220,132,.18)', stroke: '#3ddc84', 'stroke-width': 4, 'stroke-dasharray': '7 7' }),
        pill(ZONE_C - 32, ry, 'кочка', 'rgba(14,60,36,.92)', '#b9ffd6')));
    }
    if (f) {
      const g = s('g', { class: 'fb-finger', transform: `translate(${ZONE_C} ${y})` },
        s('circle', { class: 'fb-finger-halo', r: 40, fill: f.color, opacity: .35 }),
        s('circle', { r: 31, fill: f.color, stroke: '#fff', 'stroke-width': 4 }),
        s('text', { class: 'fb-finger-letter', 'text-anchor': 'middle', y: 13, fill: inkOn(f.color), text: f.letter }));
      tagLayer.append(g, pill(ZONE_C - 40, y, `${f.name}${f.emoji ? ' ' + f.emoji : ''}`, 'rgba(10,16,48,.92)', '#fff'));
    }
  }

  function drawMarks() {
    markLayer.replaceChildren(); cells.replaceChildren();
    for (const m of marks) {
      const { string, fret } = parseSF(m.sf);
      if (fret > frets) continue;
      const color = midiToName(sfToMidi(m.sf)).color;
      const y = Y(string);
      const x = NUT_X + noteCenterX(fret, frets, NECK_W);
      const x0 = fret === 0 ? NUT_X - 70 : NUT_X + fretX(fret - 1, frets, NECK_W);
      const x1 = fret === 0 ? NUT_X - 8 : NUT_X + fretX(fret, frets, NECK_W);
      cells.append(s('rect', { x: x0 + 4, y: y - 27, width: x1 - x0 - 8, height: 54, rx: 14, fill: color, opacity: .24 }));
      const g = s('g', { class: 'fb-mark', transform: `translate(${x} ${y})` });
      const inner = s('g', { class: 'fb-mark-in' },
        s('circle', { r: 28, fill: '#000', opacity: .35, cy: 3 }),
        s('circle', { r: 27, fill: color, stroke: '#fff', 'stroke-width': 4 }));
      if (m.finger) inner.append(s('text', { class: 'fb-mark-text', 'text-anchor': 'middle', y: 12, fill: inkOn(color), text: m.finger }));
      if (labels === 'notes') {
        const t = midiToName(sfToMidi(m.sf)).solfege;
        inner.append(s('text', { class: 'fb-mark-note', 'text-anchor': 'middle', x: 0, y: 47, text: t }));
      }
      g.append(inner);
      markLayer.append(g);
    }
  }

  // ---- пульс / эффекты
  function vibrate(n, amp = 9) {
    const st = strings[n]; if (!st) return;
    vibs.get(n)?.();
    st.g.classList.add('vibrating');
    const N = 40, dx = STR_X1 - STR_X0;
    const cancel = tween(1100, t => {
      const decay = Math.exp(-4.2 * t), ph = Math.sin(t * 2 * Math.PI * 9);
      let d = '';
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const yy = st.y + amp * decay * ph * Math.sin(Math.PI * u) * (1 + 0.35 * Math.sin(2 * Math.PI * u * 2) * Math.cos(t * 40));
        d += `${i ? 'L' : 'M'}${(STR_X0 + dx * u).toFixed(1)} ${yy.toFixed(2)}`;
      }
      st.vib.setAttribute('d', d);
    }, () => { st.g.classList.remove('vibrating'); vibs.delete(n); });
    vibs.set(n, () => { cancel(); st.g.classList.remove('vibrating'); });
  }

  function fx(node, anim, opts) {
    fxLayer.append(node);
    const a = node.animate(anim, opts);
    a.onfinish = () => node.remove();
  }

  function sparks(y) {
    const cols = ['#3ddc84', '#b9ffd6', '#ffe27a', '#ffffff'];
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + Math.random() * .4, dist = 55 + Math.random() * 45;
      const star = s('path', { d: 'M0 -11 L3 -3 L11 0 L3 3 L0 11 L-3 3 L-11 0 L-3 -3 Z', fill: cols[i % 4], transform: `translate(${ZONE_C} ${y})` });
      fx(star, [
        { transform: `translate(${ZONE_C}px, ${y}px) scale(.3)`, opacity: 1 },
        { transform: `translate(${ZONE_C + Math.cos(ang) * dist}px, ${y + Math.sin(ang) * dist}px) scale(1.1) rotate(90deg)`, opacity: 1, offset: .55 },
        { transform: `translate(${ZONE_C + Math.cos(ang) * dist * 1.25}px, ${y + Math.sin(ang) * dist * 1.25}px) scale(.2)`, opacity: 0 }],
      { duration: 750 + Math.random() * 150, easing: 'ease-out' });
    }
    const ring = s('circle', { cx: ZONE_C, cy: y, r: 30, fill: 'none', stroke: '#3ddc84', 'stroke-width': 6 });
    fx(ring, [{ transform: 'scale(.6)', opacity: .9 }, { transform: 'scale(2.2)', opacity: 0 }], { duration: 650, easing: 'ease-out' });
    ring.style.transformOrigin = `${ZONE_C}px ${y}px`;
  }

  const api = {
    el: svg,
    setTarget(t, r) {
      target = t;
      rest = !t ? null : (r ?? t.rest ?? (t.finger === 'p' ? t.string - 1 : null));
      if (rest !== null && (rest < 1 || rest > 6)) rest = null;
      drawTarget();
    },
    setMarks(m) { marks = m ?? []; drawMarks(); },
    pluck(string, kind = 'demo') {
      const st = strings[string]; if (!st) return;
      const y = st.y;
      vibrate(string, kind === 'wrong' ? 5 : 10);
      if (kind === 'hit') sparks(y);
      else if (kind === 'wrong') {
        const r = s('rect', { x: STR_X0 - 8, y: y - 26, width: STR_X1 - STR_X0 + 16, height: 52, rx: 26, fill: '#ff6b6b' });
        fx(r, [{ opacity: 0 }, { opacity: .5, offset: .25 }, { opacity: .12, offset: .5 }, { opacity: .4, offset: .7 }, { opacity: 0 }], { duration: 800, easing: 'ease-in-out' });
      } else {
        const c = s('circle', { cx: ZONE_C, cy: y, r: 22, fill: '#9fe8ff', opacity: .7 });
        c.style.transformOrigin = `${ZONE_C}px ${y}px`;
        fx(c, [{ transform: 'scale(.4)', opacity: .85 }, { transform: 'scale(2.1)', opacity: 0 }], { duration: 600, easing: 'ease-out' });
      }
    },
    destroy() { for (const c of vibs.values()) c(); vibs.clear(); svg.remove(); },
  };

  // первичная прорисовка (rest: для p по умолчанию соседняя струна)
  drawBadges();
  drawMarks();
  api.setTarget(target, opts.rest);
  el.replaceChildren(svg);
  return api;
}
