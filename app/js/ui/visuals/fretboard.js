// Гриф: деревянный, с ладами, цветными струнами, пальцем правой руки и метками левой.
import { OPEN_STRINGS, stringColor, midiToName, sfToMidi, parseSF } from '../../core/notes.js';
import { fretX, noteCenterX, stringY, stringWidth, ANIMALS, restString } from './geometry.js';
import { fingerStyle } from './finger-style.js';
import { fingerBadge } from './finger-badge.js';
import { s, inkOn, tween } from './svg.js';

const NECK_Y = 18;
const VB_X = -16, VB_W = 1032;
const NUT_X = 168;
const STR_X0 = 96;
const ZONE_X = 770, ZONE_W = 140, ZONE_C = ZONE_X + ZONE_W / 2;
const LATIN = { 1: 'E', 2: 'B', 3: 'G', 4: 'D', 5: 'A', 6: 'E' };
const solfege = n => midiToName(OPEN_STRINGS[n - 1].midi).solfege;

let uid = 0;

/**
 * renderFretboard(el, {frets=5, labels, marks, target:{string, finger?}, rest?}) →
 * {setTarget(t|null, rest?), setMarks(m), pluck(string, kind:'hit'|'wrong'|'demo'), destroy()}.
 * rest по умолчанию = restString(target.finger, target.string): стоп-метка только у p.
 * neckOnly — только шейка (подсказка над дорожкой, льдина): без корпуса, розетки и зоны правой руки, метки крупнее; target не используется.
 * neckW — ширина шейки в единицах viewBox (по умолчанию 500). Метка {sf, finger, dim?}: dim — бледная (следующая нота), рисуется под яркими.
 */
export function renderFretboard(el, opts = {}) {
  const id = `fb${++uid}`;
  const compact = !!opts.compact;
  const neckOnly = !!opts.neckOnly;
  const NECK_W = opts.neckW ?? 500, NECK_END = NUT_X + NECK_W;
  const STR_X1 = neckOnly ? NECK_END + 12 : 968;
  const MARK_K = neckOnly ? 1.25 : 1; // в подсказке метки крупнее
  const namePill = opts.namePill !== false;
  const HEAD = !namePill ? 10 : compact ? 48 : 58;                 // шапка над грифом: имя пальца
  const NECK_H = compact ? 232 : 284;
  const VB_H = HEAD + NECK_Y + NECK_H + (compact ? 52 : 64);
  const Y = n => NECK_Y + stringY(n, NECK_H, compact ? 30 : 40);
  const frets = opts.frets ?? 5;
  const labels = opts.labels ?? 'numbers';
  let marks = opts.marks ?? [];
  let target = opts.target ?? null;
  let rest = null;
  let dead = false;
  const vibs = new Map();
  const running = new Set();

  const svg = s('svg', { class: neckOnly ? 'fb fb-neck' : 'fb', viewBox: `${VB_X} 0 ${neckOnly ? NECK_END + 24 - VB_X : VB_W} ${VB_H}`, role: 'img', 'aria-label': 'Гриф гитары' });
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

  const root = s('g', { transform: `translate(0 ${HEAD})` });
  svg.append(root);
  const mid = NECK_Y + NECK_H / 2;

  // ---- дерево
  const wood = s('g', { class: 'fb-wood' });
  wood.append(...[
    s('rect', { x: 0, y: NECK_Y, width: NUT_X, height: NECK_H, rx: 26, fill: `url(#${id}-head)`, stroke: '#7ef0d9', 'stroke-opacity': .25, 'stroke-width': 2 }),
    neckOnly ? null : s('path', { d: `M${NECK_END - 4} ${NECK_Y - 4} H${VB_W - 56} Q${VB_W - 20} ${NECK_Y - 4} ${VB_W - 20} ${NECK_Y + 40} V${NECK_Y + NECK_H - 40} Q${VB_W - 20} ${NECK_Y + NECK_H + 4} ${VB_W - 56} ${NECK_Y + NECK_H + 4} H${NECK_END - 4} Z`, fill: `url(#${id}-body)` }),
    s('rect', { x: NUT_X, y: NECK_Y, width: NECK_W + 4, height: NECK_H, fill: `url(#${id}-neck)` })].filter(Boolean)); // в режиме «только шейка» без корпуса
  for (let k = 0; k < 7; k++) {
    const y = NECK_Y + 16 + k * 42 + (k % 2) * 6;
    wood.append(s('path', { d: `M${NUT_X} ${y} q${NECK_W / 3} ${k % 2 ? 6 : -6} ${NECK_W / 2} 0 t${NECK_W / 2} 0`, stroke: '#2a150a', 'stroke-opacity': .35, 'stroke-width': 2, fill: 'none' }));
  }
  for (let k = 0; k < (neckOnly ? 0 : 6); k++) {
    const y = NECK_Y + 20 + k * 50;
    wood.append(s('path', { d: `M${NECK_END} ${y} q60 ${k % 2 ? 8 : -8} 120 0 t120 0 t110 0`, stroke: '#7a4310', 'stroke-opacity': .35, 'stroke-width': 3, fill: 'none' }));
  }
  root.append(wood);
  if (!neckOnly) root.append(
    s('circle', { cx: ZONE_C, cy: mid, r: 100, fill: '#8a4f1c', opacity: .55 }),
    s('circle', { cx: ZONE_C, cy: mid, r: 93, fill: `url(#${id}-hole)`, stroke: '#f2c27a', 'stroke-width': 7 }),
    s('circle', { cx: ZONE_C, cy: mid, r: 78, fill: 'none', stroke: '#c98d3e', 'stroke-width': 3, 'stroke-dasharray': '3 9', 'stroke-linecap': 'round', opacity: .8 }),
    s('rect', { x: 944, y: NECK_Y + 60, width: 26, height: NECK_H - 120, rx: 8, fill: '#2b170b', stroke: '#150a05', 'stroke-width': 2 }));

  for (const n of [3, 5, 7, 9, 12]) {
    if (n > frets) continue;
    const cx = NUT_X + noteCenterX(n, frets, NECK_W);
    for (const cy of n === 12 ? [mid - 52, mid + 52] : [mid]) root.append(s('circle', { cx, cy, r: 11, fill: '#f1e6c9', opacity: .75 }));
  }
  for (let n = 1; n <= frets; n++) {
    const x = NUT_X + fretX(n, frets, NECK_W);
    root.append(s('rect', { x: x - 3.5, y: NECK_Y, width: 7, height: NECK_H, fill: `url(#${id}-fret)`, opacity: .95 }));
  }
  root.append(s('rect', { x: NUT_X - 8, y: NECK_Y - 2, width: 12, height: NECK_H + 4, rx: 3, fill: '#f6efdc', stroke: '#b8ad90', 'stroke-width': 1.5 }));
  const numY = NECK_Y + NECK_H + 40;
  for (let n = 1; n <= frets; n++) root.append(s('text', { x: NUT_X + noteCenterX(n, frets, NECK_W), y: numY, 'text-anchor': 'middle', class: 'fb-fretnum', text: n }));
  root.append(s('text', { x: NUT_X - 22, y: numY, 'text-anchor': 'middle', class: 'fb-fretnum fb-fretnum-open', text: '0' }));
  if (!neckOnly) root.append(s('rect', { class: 'fb-zone', x: ZONE_X, y: NECK_Y + 8, width: ZONE_W, height: NECK_H - 16, rx: 34 }));

  const cells = s('g', { class: 'fb-cells' });
  root.append(cells);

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
  root.append(stringLayer);

  const markLayer = s('g', { class: 'fb-marks' });
  root.append(markLayer);
  const badgeLayer = s('g', { class: 'fb-badges' });
  root.append(badgeLayer);
  function drawBadges() {
    badgeLayer.replaceChildren();
    if (labels === 'none') return;
    for (let n = 1; n <= 6; n++) {
      const y = Y(n), col = stringColor(n);
      const g = s('g', { transform: `translate(52 ${y})`, class: 'fb-badge' });
      if (compact) {
        const txt = labels === 'animals' ? ANIMALS[n].emoji : labels === 'numbers' ? String(n) : labels === 'names' ? LATIN[n] : solfege(n);
        g.append(s('text', { class: labels === 'animals' ? 'fb-emoji-c' : 'fb-badge-plain', 'text-anchor': 'middle', y: 12, fill: col, text: txt }));
      } else if (labels === 'animals') {
        g.append(s('circle', { r: 24, fill: 'rgba(10,16,48,.85)', stroke: col, 'stroke-width': 4 }),
          s('text', { class: 'fb-emoji', 'text-anchor': 'middle', y: 13, text: ANIMALS[n].emoji }));
      } else if (labels === 'numbers') {
        g.append(s('circle', { r: 24, fill: col, stroke: '#fff', 'stroke-width': 3 }),
          s('text', { class: 'fb-badge-text', 'text-anchor': 'middle', y: 13, fill: inkOn(col), 'font-size': 36, text: n }));
      } else {
        const txt = labels === 'names' ? LATIN[n] : solfege(n);
        const w = txt.length > 2 ? 84 : 58;
        g.append(s('rect', { x: -w / 2, y: -22, width: w, height: 44, rx: 22, fill: col, stroke: '#fff', 'stroke-width': 3 }),
          s('text', { class: 'fb-badge-text', 'text-anchor': 'middle', y: 12, fill: inkOn(col), 'font-size': 34, text: txt }));
      }
      badgeLayer.append(g);
    }
  }

  const tagLayer = s('g', { class: 'fb-tags' });
  root.append(tagLayer);
  const fxLayer = s('g', { class: 'fb-fx', 'pointer-events': 'none' });
  root.append(fxLayer);

  function pill(cx, cy, text, fill, ink) {
    const w = [...text].length * 22 + 36;
    return s('g', { class: 'fb-pill', transform: `translate(${cx - w / 2} ${cy})` },
      s('rect', { x: 0, y: -25, width: w, height: 50, rx: 25, fill, stroke: '#fff', 'stroke-opacity': .85, 'stroke-width': 2.5 }),
      s('text', { x: w / 2, y: 11, 'text-anchor': 'middle', class: 'fb-pill-text', fill: ink, text }));
  }

  function drawTarget() {
    tagLayer.replaceChildren();
    for (const [n, st] of Object.entries(strings)) st.g.classList.toggle('is-target', target?.string === Number(n));
    if (!target) return;
    const y = Y(target.string);
    const f = target.finger ? fingerStyle(target.finger) : null;
    const discR = compact ? 24 : 30;
    if (rest != null) {
      // стоп-метка на соседней струне рядом с зоной щипка (не под диском пальца): куда большой палец останавливается после толчка
      const ry = Y(rest);
      tagLayer.append(s('g', { class: 'fb-rest', transform: `translate(${ZONE_C + 90} ${ry})` },
        s('rect', { class: 'fb-rest-ring', x: -60, y: -29, width: 120, height: 58, rx: 29, fill: 'rgba(30,90,56,.92)', stroke: '#3ddc84', 'stroke-width': 4, 'stroke-dasharray': '7 7' }),
        s('text', { class: 'fb-stop', x: 0, y: 13, 'text-anchor': 'middle', text: 'стоп' })));
    }
    if (f) {
      tagLayer.append(
        s('g', { class: 'fb-finger', style: `transform: translate(${ZONE_C - 6}px, ${y}px)` },
          s('circle', { class: 'fb-finger-halo', r: discR + 8, fill: f.color, opacity: .35 }),
          fingerBadge(target.finger, { r: discR, fontSize: compact ? 36 : 44 })),
        ...(namePill ? [pill(ZONE_C, -HEAD / 2 + 4, `${f.emoji ?? '👆'} ${f.name}`, 'rgba(10,16,48,.95)', '#fff')] : []));
    }
  }

  function drawMarks() {
    markLayer.replaceChildren(); cells.replaceChildren();
    const ordered = [...marks.filter((m) => m.dim), ...marks.filter((m) => !m.dim)]; // бледные под яркими
    for (const m of ordered) {
      const { string, fret } = parseSF(m.sf);
      if (fret > frets) continue;
      const midi = sfToMidi(m.sf);
      const nm = midiToName(midi);
      const y = Y(string);
      const x = NUT_X + noteCenterX(fret, frets, NECK_W);
      const x0 = fret === 0 ? NUT_X - 70 : NUT_X + fretX(fret - 1, frets, NECK_W);
      const x1 = fret === 0 ? NUT_X - 8 : NUT_X + fretX(fret, frets, NECK_W);
      cells.append(s('rect', { x: x0 + 4, y: y - 24, width: x1 - x0 - 8, height: 48, rx: 14, fill: nm.color, opacity: m.dim ? .1 : .24 }));
      const g = s('g', { class: m.dim ? 'fb-mark dim' : 'fb-mark', transform: `translate(${x} ${y})${MARK_K !== 1 ? ` scale(${MARK_K})` : ''}`, opacity: m.dim ? 0.4 : undefined });
      // левая рука — скруглённый квадрат цвета пальца с цифрой (рамка — цвет ноты); открытая — пустой кружок «0»
      const inner = s('g', { class: 'fb-mark-in' }, s('circle', { r: 27, fill: '#000', opacity: .3, cy: 3 }));
      if (fret === 0) inner.append(fingerBadge(0, { r: 25, ring: nm.color, strokeW: 5, fontSize: 34 }));
      else if (m.finger) inner.append(fingerBadge(m.finger, { r: 24, ring: nm.color, strokeW: 6, fontSize: 36 }));
      else inner.append(s('circle', { r: 25, fill: nm.color, stroke: '#fff', 'stroke-width': 4 }));
      if (labels === 'notes') {
        const w = nm.solfege.length * 17 + 22;
        inner.append(s('rect', { x: 32, y: -19, width: w, height: 38, rx: 19, fill: 'rgba(8,12,44,.92)', stroke: nm.color, 'stroke-width': 3 }),
          s('text', { class: 'fb-mark-note', 'text-anchor': 'middle', x: 32 + w / 2, y: 9, fill: '#fff', 'font-size': 30, text: nm.solfege }));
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

  function fx(node, anim, o) {
    fxLayer.append(node);
    const a = node.animate(anim, o);
    running.add(a);
    a.onfinish = () => { running.delete(a); node.remove(); };
  }

  function sparks(y) {
    const cols = ['#3ddc84', '#b9ffd6', '#ffe27a', '#ffffff'];
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + Math.random() * .4, dist = 55 + Math.random() * 45;
      const star = s('path', { d: 'M0 -11 L3 -3 L11 0 L3 3 L0 11 L-3 3 L-11 0 L-3 -3 Z', fill: cols[i % 4] });
      fx(star, [
        { transform: `translate(${ZONE_C}px, ${y}px) scale(.3)`, opacity: 1 },
        { transform: `translate(${ZONE_C + Math.cos(ang) * dist}px, ${y + Math.sin(ang) * dist}px) scale(1.1) rotate(90deg)`, opacity: 1, offset: .55 },
        { transform: `translate(${ZONE_C + Math.cos(ang) * dist * 1.25}px, ${y + Math.sin(ang) * dist * 1.25}px) scale(.2)`, opacity: 0 }],
      { duration: 750 + Math.random() * 150, easing: 'ease-out' });
    }
    const ring = s('circle', { cx: ZONE_C, cy: y, r: 30, fill: 'none', stroke: '#3ddc84', 'stroke-width': 6 });
    ring.style.transformOrigin = `${ZONE_C}px ${y}px`;
    fx(ring, [{ transform: 'scale(.6)', opacity: .9 }, { transform: 'scale(2.2)', opacity: 0 }], { duration: 650, easing: 'ease-out' });
  }

  const api = {
    el: svg,
    setTarget(t, r) {
      if (dead) return;
      target = t;
      rest = !t ? null : (r !== undefined ? r : (t.rest !== undefined ? t.rest : restString(t.finger, t.string)));
      if (rest != null && (rest < 1 || rest > 6)) rest = null;
      drawTarget();
    },
    // на шаге «остановись на соседней струне»: метка пульсирует, диск пальца переезжает на эту струну и стоит там
    highlightRest(on) {
      tagLayer.querySelector('.fb-rest')?.classList.toggle('active', !!on);
      const d = tagLayer.querySelector('.fb-finger');
      if (d && target) d.style.transform = `translate(${ZONE_C - 6}px, ${on && rest != null ? Y(rest) : Y(target.string)}px)`;
    },
    setMarks(m) { if (dead) return; marks = m ?? []; drawMarks(); },
    pluck(string, kind = 'demo') {
      const st = strings[string];
      if (dead || !st) return;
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
    destroy() { dead = true; for (const c of vibs.values()) c(); vibs.clear(); for (const a of running) a.cancel(); running.clear(); svg.remove(); },
  };

  drawBadges();
  drawMarks();
  api.setTarget(target, opts.rest);
  el.replaceChildren(svg);
  return api;
}
