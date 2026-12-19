// Анимация «Как прижимать струну» (шаг press): живая векторная сцена в стиле игры — без картинок и без сети.
// Три сцены (PRESS_SCENES):
//   rule  — сверху: «свой палец — свой лад»: пальцы 1-2-3 встают на лады 1-2-3 и остаются стоять; для контраста один палец прыгает ✗;
//   shape — сбоку, гриф с торца: «домик», кончик пальца, большой палец за грифом, короткий ноготь;
//   spot  — сверху крупно: три места в ладу — далеко от полоски (дребезг), на полоске (глухо), сразу перед ней (звенит ✓).
// Гриф как в игре: головка слева, 1-я струна сверху. Рука приходит со стороны 1-й струны (как у гитариста), большой палец — за грифом.
// Время сцены идёт по кадрам requestAnimationFrame: движение, звук, вибрация струны и подпись — в одном такте.
import { s } from './svg.js';
import { fingerStyle } from './finger-style.js';
import { fingerBadge } from './finger-badge.js';
import { stringWidth } from './geometry.js';
import { stringColor, midiToFreq, midiToName, sfToMidi } from '../../core/notes.js';
import { playFretSound } from '../../audio/fret-sounds.js';

/**
 * Сцены и их такты. Подпись такта (text) крупно над сценой; mark — ✓ (ok) или ✗ (bad); sound — звук в момент касания струны.
 * rule: finger+fret — палец встаёт на свой лад; jump — один палец прыгает по ладам frets.
 * spot: pos — где палец в ладу: far (далеко от полоски), on (на полоске), near (сразу перед полоской); say — звук словом.
 */
export const PRESS_SCENES = [
  { id: 'rule', view: 'top', string: 2, beats: [
    { id: 'f1', finger: 1, fret: 1, sound: 'ring', text: 'Палец 1 — лад 1' },
    { id: 'f2', finger: 2, fret: 2, sound: 'ring', text: 'Палец 2 — лад 2' },
    { id: 'f3', finger: 3, fret: 3, sound: 'ring', text: 'Палец 3 — лад 3' },
    { id: 'stay', text: 'Пальцы стоят', mark: 'ok' },
    { id: 'jump', finger: 1, frets: [1, 2, 3], sound: 'ring', text: 'Один прыгает', mark: 'bad' },
    { id: 'home', text: 'Свой палец — свой лад', mark: 'ok' },
  ] },
  { id: 'shape', view: 'side', string: 3, beats: [
    { id: 'flat', sound: 'dull', text: 'Лёг — глухо', mark: 'bad' },
    { id: 'arch', sound: 'ring', text: 'Домик', mark: 'ok' },
    { id: 'tip', text: 'Кончиком' },
    { id: 'thumb', text: 'Большой — за грифом' },
    { id: 'nail', text: 'Ноготь короткий' },
    { id: 'done', sound: 'ring', text: 'Вот так!', mark: 'ok' },
  ] },
  { id: 'spot', view: 'top', string: 2, beats: [
    { id: 'far', pos: 'far', sound: 'buzz', text: 'Далеко', say: 'дзззз', mark: 'bad' },
    { id: 'on', pos: 'on', sound: 'dull', text: 'На полоске', say: 'тук', mark: 'bad' },
    { id: 'near', pos: 'near', sound: 'ring', text: 'У полоски', say: 'дзинь!', mark: 'ok' },
  ] },
];

const W = 1280, H = 680;
let sceneUid = 0;
const STOP = Symbol('stop');
const SKIN = '#ffd6ba', SKIN_HI = '#fff1e6', SKIN_SH = '#efb38f', LINE = '#a8623c', CREASE = '#d4906c';
const NAIL = '#fff5ee', NAIL_LINE = '#dda083', GOLD = '#ffd23f', OK = '#3ddc84', BAD = '#ff5d5d';
/** Размах вибрации струны (px) и время затухания (с) у каждого звука. */
const VIB = { ring: { a0: 13, tau: 1.0 }, buzz: { a0: 11, tau: 0.5 }, dull: { a0: 5, tau: 0.07 } };

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smooth = (t) => t * t * (3 - 2 * t);
const easeIn = (t) => t * t;
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const linear = (t) => t;
const back = (t) => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const r1 = (v) => Math.round(v * 10) / 10;
const pt = (x, y) => `${r1(x)} ${r1(y)}`;
const set = (e, attrs) => { for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, typeof v === 'number' ? r1(v) : v); return e; };
const vibAmp = (v, now) => {
  if (!v) return 0;
  const t = (now - v.t0) / 1000;
  return t < 0 ? 0 : v.a0 * Math.min(1, t / 0.03) * Math.exp(-t / v.tau);
};

// ---------------------------------------------------------------------------------------------------------------- часы

/** Часы сцены: время идёт по кадрам; tween(ms, fn, ease) — промис до конца движения; stop() обрывает все ожидания (STOP). */
function makeClock(render) {
  let now = 0, last = null, raf = 0, keep = 0;
  const jobs = new Set();
  const frame = (ts) => {
    raf = 0;
    now += last == null ? 16 : Math.min(250, Math.max(0, ts - last));
    last = ts;
    for (const j of [...jobs]) {
      const t = Math.min(1, (now - j.t0) / j.ms);
      j.fn(j.ease(t));
      if (t >= 1) { jobs.delete(j); j.done(); }
    }
    render(now);
    if (jobs.size || now < keep) raf = requestAnimationFrame(frame); else last = null;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  return {
    now: () => now,
    tween: (ms, fn, ease = smooth) => new Promise((done, fail) => { jobs.add({ t0: now, ms: Math.max(1, ms), fn, ease, done, fail }); kick(); }),
    /** Не останавливать кадры до момента t (затухает вибрация, летят ноты). */
    keepUntil(t) { keep = Math.max(keep, t); kick(); },
    stop() { for (const j of jobs) j.fail(STOP); jobs.clear(); keep = 0; },
    destroy() { this.stop(); if (raf) cancelAnimationFrame(raf); raf = 0; },
  };
}

// ---------------------------------------------------------------------------------------------------------------- общие детали

/** Цепочка «сосисок» (фаланги пальца): контур, кожа, тень и блик; кружок на стыке — сустав. */
function limb(w) {
  const cap = { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  const out = s('path', { ...cap, stroke: LINE, 'stroke-width': w + 9 });
  const fill = s('path', { ...cap, stroke: SKIN, 'stroke-width': w });
  const shade = s('path', { ...cap, stroke: SKIN_SH, 'stroke-width': w * 0.3, opacity: 0.55 });
  const hi = s('path', { ...cap, stroke: SKIN_HI, 'stroke-width': w * 0.24, opacity: 0.8 });
  return {
    out, fill, shade, hi, w,
    set(d, { width = w, hiD = d, lx = -1, ly = -1 } = {}) {
      out.setAttribute('d', d); fill.setAttribute('d', d); shade.setAttribute('d', hiD); hi.setAttribute('d', hiD);
      out.setAttribute('stroke-width', r1(width + 9)); fill.setAttribute('stroke-width', r1(width));
      shade.setAttribute('stroke-width', r1(width * 0.3)); hi.setAttribute('stroke-width', r1(width * 0.24));
      const o = width * 0.18; // свет сверху-слева: блик к свету, тень от него
      shade.setAttribute('transform', `translate(${r1(-lx * o)} ${r1(-ly * o)})`);
      hi.setAttribute('transform', `translate(${r1(lx * o)} ${r1(ly * o)})`);
    },
  };
}

/** Ноготь: «щиток» со скруглённым краем у кончика. Локально +y — к кончику пальца. */
function nailShape(a, b) {
  return `M${pt(-a, -b)} H${r1(a)} V${r1(b - a)} A${r1(a)} ${r1(a)} 0 0 1 ${pt(-a, b - a)} Z`;
}
/** Угол поворота, при котором локальная ось +y смотрит вдоль (ux, uy). */
const alongDeg = (ux, uy) => (Math.atan2(-ux, uy) * 180) / Math.PI;

/** Кружок ✓ или ✗. */
function markBadge(kind, r) {
  const g = s('g', { class: `pr-mark pr-mark-${kind}` });
  g.append(s('circle', { r, fill: kind === 'ok' ? OK : BAD, stroke: '#fff', 'stroke-width': r * 0.16 }));
  const k = r * 0.46;
  g.append(s('path', {
    d: kind === 'ok' ? `M${pt(-k, 0)} L${pt(-k * 0.25, k * 0.72)} L${pt(k, -k * 0.62)}` : `M${pt(-k * 0.8, -k * 0.8)} L${pt(k * 0.8, k * 0.8)} M${pt(k * 0.8, -k * 0.8)} L${pt(-k * 0.8, k * 0.8)}`,
    fill: 'none', stroke: '#fff', 'stroke-width': r * 0.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  }));
  return g;
}

/** Подпись такта: табличка справа сверху; знак ✓/✗ слева от слов; появляется «пружинкой». */
function makeCaption(parent) {
  const g = s('g', { class: 'pr-cap', opacity: 0 });
  const plate = s('rect', { y: 16, height: 88, rx: 44, fill: 'rgba(10,16,48,.9)', stroke: 'rgba(126,240,217,.7)', 'stroke-width': 4 });
  const markG = s('g');
  const text = s('text', { class: 'pr-cap-text', y: 78, 'font-size': 54, 'font-weight': 900, fill: '#fff' });
  g.append(plate, markG, text);
  parent.append(g);
  const RIGHT = 1258;
  let born = -1e9, cx = RIGHT - 200;
  return {
    set(str, mark, now) {
      text.textContent = str;
      let tw = 0;
      try { tw = text.getComputedTextLength?.() ?? 0; } catch { tw = 0; }
      if (!(tw > 0)) tw = str.length * 54 * 0.6;
      const mw = mark ? 74 : 0, w = 34 + mw + tw + 38, x0 = RIGHT - w;
      set(plate, { x: x0, width: w, stroke: mark === 'ok' ? OK : mark === 'bad' ? BAD : 'rgba(126,240,217,.7)' });
      text.setAttribute('x', r1(x0 + 34 + mw));
      markG.replaceChildren();
      if (mark) { markG.append(markBadge(mark, 29)); markG.setAttribute('transform', `translate(${r1(x0 + 34 + 29)} 60)`); }
      cx = x0 + w / 2; born = now;
    },
    render(now) {
      const t = clamp01((now - born) / 340);
      if (born < 0) return;
      const k = lerp(0.7, 1, back(t));
      g.setAttribute('opacity', r1(Math.min(1, t * 2.5)));
      g.setAttribute('transform', `translate(${r1(cx)} 60) scale(${k.toFixed(3)}) translate(${r1(-cx)} -60)`);
    },
  };
}

/** Звук словом («дзззз», «тук», «дзинь!»): выскакивает у струны, дрожит (дребезг), уплывает вверх и гаснет. */
function makeWords(parent) {
  const live = [];
  return {
    pop(str, x, y, now, { color = '#fff', shake = false, size = 60 } = {}) {
      const t = s('text', { class: 'pr-word', x, y, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 900, fill: color, stroke: '#0b1030', 'stroke-width': 10, 'paint-order': 'stroke', 'stroke-linejoin': 'round', text: str });
      parent.append(t);
      live.push({ t, x, y, born: now, shake });
    },
    render(now) {
      for (let i = live.length - 1; i >= 0; i--) {
        const w = live[i], a = (now - w.born) / 1000;
        if (a > 1.9) { w.t.remove(); live.splice(i, 1); continue; }
        const k = lerp(0.5, 1, back(clamp01(a / 0.25)));
        const jx = w.shake && a < 0.9 ? (Math.random() - 0.5) * 9 : 0, jy = w.shake && a < 0.9 ? (Math.random() - 0.5) * 7 : 0;
        const x = w.x + jx, y = w.y - a * 26 + jy;
        w.t.setAttribute('transform', `translate(${r1(x)} ${r1(y)}) scale(${k.toFixed(3)}) translate(${r1(-w.x)} ${r1(-w.y)})`);
        w.t.setAttribute('opacity', r1(a < 1.3 ? 1 : 1 - (a - 1.3) / 0.6));
      }
    },
    clear() { live.splice(0).forEach((w) => w.t.remove()); },
  };
}

/** Ноты ♪ цвета ноты: вылетают из звенящей струны. */
function makeNotes(parent) {
  const live = [];
  return {
    burst(x, y, color, now, n = 2) {
      for (let i = 0; i < n; i++) {
        const t = s('text', { 'font-size': 46, 'font-weight': 900, fill: color, stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke', 'text-anchor': 'middle', text: i % 2 ? '♫' : '♪' });
        parent.append(t);
        live.push({ t, x: x + i * 70, y, born: now + i * 160, dx: 18 + i * 10 });
      }
    },
    render(now) {
      for (let i = live.length - 1; i >= 0; i--) {
        const n = live[i], a = (now - n.born) / 1000;
        if (a > 1.6) { n.t.remove(); live.splice(i, 1); continue; }
        const v = clamp01(a);
        n.t.setAttribute('transform', `translate(${r1(n.x + Math.sin(a * 5) * n.dx)} ${r1(n.y - a * 90)})`);
        n.t.setAttribute('opacity', r1(a < 0 ? 0 : a < 1.1 ? Math.min(1, v * 5) : 1 - (a - 1.1) / 0.5));
      }
    },
    clear() { live.splice(0).forEach((n) => n.t.remove()); },
  };
}

/** Линия струны с вибрацией от x0 (где её остановили) до x1: размытая «линза» размаха и сама струна. */
function wavePaths(x0, x1, y, amp, now, jag = 0) {
  const n = 44, ph = Math.sin((now / 1000) * 2 * Math.PI * 9);
  let up = '', down = '', line = '';
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = x0 + (x1 - x0) * u;
    const env = Math.sin((Math.PI / 2) * Math.min(1, u / 0.7));
    const j = jag ? (Math.random() - 0.5) * jag * (1.1 - u * 0.6) : 0;
    up += `${i ? 'L' : 'M'}${pt(x, y - amp * env)}`;
    down = `L${pt(x, y + amp * env)}${down}`;
    line += `${i ? 'L' : 'M'}${pt(x, y + amp * env * ph + j)}`;
  }
  return { band: `${up}${down}Z`, line };
}

/** Струна сверху: тень, цвет, блик; у живой струны (play) — отдельный кусок с вибрацией. */
function topString(layer, n, x0, x1, y, k = 1) {
  const col = stringColor(n), w = stringWidth(n) * k;
  const g = s('g', { class: 'pr-string', 'data-string': n });
  g.append(
    s('line', { x1: x0, x2: x1, y1: y + 3 * k, y2: y + 3 * k, stroke: '#000', 'stroke-opacity': 0.45, 'stroke-width': w }),
  );
  const body = s('path', { fill: 'none', stroke: col, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: `M${pt(x0, y)} L${pt(x1, y)}` });
  const shine = s('path', { fill: 'none', stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-width': Math.max(1, w * 0.24), d: `M${pt(x0, y - w * 0.22)} L${pt(x1, y - w * 0.22)}` });
  const band = s('path', { fill: col, opacity: 0, stroke: 'none' });
  const glow = s('path', { fill: 'none', stroke: col, 'stroke-width': w * 4, 'stroke-linecap': 'round', opacity: 0 });
  g.append(glow, band, body, shine);
  layer.append(g);
  return {
    y, col, w,
    /** Перерисовать: от x0 до stop струна стоит, от stop до x1 колеблется с размахом amp. */
    draw(stop, amp, now, { jag = 0, glowK = 1 } = {}) {
      if (amp < 0.15) {
        body.setAttribute('d', `M${pt(x0, y)} L${pt(x1, y)}`);
        band.setAttribute('opacity', 0); glow.setAttribute('opacity', 0);
        return;
      }
      const wv = wavePaths(stop, x1 + 40, y, amp, now, jag);
      body.setAttribute('d', `M${pt(x0, y)} L${pt(stop, y)} ${wv.line.replace(/^M/, 'L')}`);
      band.setAttribute('d', wv.band); band.setAttribute('opacity', r1(Math.min(0.4, amp / 30)));
      glow.setAttribute('d', `M${pt(stop, y)} L${pt(x1 + 40, y)}`); glow.setAttribute('opacity', r1(Math.min(0.32, (amp / 40) * glowK)));
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------- сцена rule (сверху)

const RULE = {
  nut: 150, wires: [318, 476, 625, 766, 899, 1024, 1142], y0: 276, y1: 520,
  sy: (n) => 300 + (n - 1) * 39.2,
  // костяшки пальцев (рука «дома») и толщина пальцев
  knuckle: { 1: [342, 172], 2: [428, 158], 3: [512, 163], 4: [588, 182] },
  width: { 1: 66, 2: 68, 3: 64, 4: 56 },
};
const ruleWire = (f) => (f === 0 ? RULE.nut : RULE.wires[f - 1]);
const rulePress = (f) => ruleWire(f) - 38; // кончик сразу перед полоской
const ruleCenter = (f) => (ruleWire(f - 1) + ruleWire(f)) / 2;

function woodDefs(defs, id) {
  defs.append(
    s('linearGradient', { id: `${id}-wood`, x1: 0, y1: 0, x2: 0, y2: 1 },
      s('stop', { offset: 0, 'stop-color': '#7a4824' }), s('stop', { offset: 0.5, 'stop-color': '#5a3218' }), s('stop', { offset: 1, 'stop-color': '#3e2210' })),
    s('linearGradient', { id: `${id}-fret`, x1: 0, y1: 0, x2: 1, y2: 0 },
      s('stop', { offset: 0, 'stop-color': '#8a93a8' }), s('stop', { offset: 0.45, 'stop-color': '#ffffff' }), s('stop', { offset: 1, 'stop-color': '#7d869b' })),
    s('linearGradient', { id: `${id}-head`, x1: 0, y1: 0, x2: 1, y2: 0 },
      s('stop', { offset: 0, 'stop-color': '#1a1030' }), s('stop', { offset: 1, 'stop-color': '#2f1d48' })),
    s('linearGradient', { id: `${id}-cuff`, x1: 0, y1: 0, x2: 1, y2: 0 },
      s('stop', { offset: 0, 'stop-color': '#d9def0' }), s('stop', { offset: 0.4, 'stop-color': '#ffffff' }), s('stop', { offset: 1, 'stop-color': '#c4cbe0' })),
    s('filter', { id: `${id}-blur`, x: '-30%', y: '-30%', width: '160%', height: '160%' }, s('feGaussianBlur', { stdDeviation: 7 })),
    s('filter', { id: `${id}-glow`, x: '-40%', y: '-40%', width: '180%', height: '180%' }, s('feGaussianBlur', { stdDeviation: 9 })),
    s('radialGradient', { id: `${id}-back`, cx: 0.42, cy: 0.42, r: 0.7 },
      s('stop', { offset: 0, 'stop-color': '#ffe9d9' }), s('stop', { offset: 0.6, 'stop-color': SKIN }), s('stop', { offset: 1, 'stop-color': '#f4be9a' })));
}

/** Гриф сверху (сцена rule): головка, порожек, лады, точки, 6 струн, номера ладов снизу. */
function buildRuleNeck(root, id) {
  const { nut, wires, y0, y1, sy } = RULE;
  const g = s('g', { class: 'pr-neck' });
  // колки (за головкой), головка: шире грифа, с вырезом-«короной» на конце
  for (const x of [36, 88]) for (const [y, dy] of [[y0 - 26, -1], [y1 + 26, 1]]) {
    g.append(s('rect', { x: x - 7, y: Math.min(y, y + dy * 16), width: 14, height: 16, rx: 4, fill: '#b9a06a', stroke: '#5f4a22', 'stroke-width': 3 }),
      s('ellipse', { cx: x, cy: y + dy * 22, rx: 17, ry: 10, fill: '#e8d39a', stroke: '#6f5a2c', 'stroke-width': 3 }));
  }
  g.append(
    s('path', { d: `M${nut} ${y0} L${nut - 26} ${y0 - 26} H18 Q-4 ${y0 - 26} -6 ${y0 - 4} V${y1 + 4} Q-4 ${y1 + 26} 18 ${y1 + 26} H${nut - 26} L${nut} ${y1} Z`, fill: `url(#${id}-head)`, stroke: 'rgba(126,240,217,.35)', 'stroke-width': 3, 'stroke-linejoin': 'round' }),
    s('path', { d: `M14 ${(y0 + y1) / 2 - 60} Q34 ${(y0 + y1) / 2} 14 ${(y0 + y1) / 2 + 60}`, fill: 'none', stroke: 'rgba(255,255,255,.12)', 'stroke-width': 10, 'stroke-linecap': 'round' }),
    s('rect', { x: nut, y: y0, width: W - nut + 20, height: y1 - y0, fill: `url(#${id}-wood)` }));
  for (let k = 0; k < 6; k++) {
    const y = y0 + 22 + k * 40 + (k % 2) * 7;
    g.append(s('path', { d: `M${nut} ${y} q 260 ${k % 2 ? 7 : -7} 520 0 t 520 0 t 300 0`, stroke: '#24120a', 'stroke-opacity': 0.35, 'stroke-width': 2.5, fill: 'none' }));
  }
  for (const f of [3, 5]) g.append(s('circle', { cx: ruleCenter(f), cy: (y0 + y1) / 2, r: 12, fill: '#f1e6c9', opacity: 0.8 }));
  for (const x of wires) g.append(s('rect', { x: x - 4.5, y: y0, width: 9, height: y1 - y0, rx: 3, fill: `url(#${id}-fret)` }));
  g.append(s('rect', { x: nut - 12, y: y0 - 3, width: 13, height: y1 - y0 + 6, rx: 3, fill: '#f6efdc', stroke: '#b8ad90', 'stroke-width': 1.5 }));
  root.append(g);
  const strLayer = s('g', { class: 'pr-strings' });
  root.append(strLayer);
  const strings = {};
  for (let n = 1; n <= 6; n++) strings[n] = topString(strLayer, n, nut - 6, W + 20, sy(n), 0.9);
  return strings;
}

function buildRule(root, defs, id) {
  woodDefs(defs, id);
  const strings = buildRuleNeck(root, id);
  // номера ладов: загораются цветом пальца, который встал на лад
  const nums = {};
  const numLayer = s('g', { class: 'pr-fretnums' });
  for (let f = 1; f <= 5; f++) {
    const c = s('circle', { r: 30, fill: 'rgba(10,16,48,.85)', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 3 });
    const t = s('text', { y: 13, 'text-anchor': 'middle', 'font-size': 38, 'font-weight': 900, fill: '#fff', text: String(f) });
    const g = s('g', { transform: `translate(${r1(ruleCenter(f))} 568)` }, c, t);
    numLayer.append(g);
    nums[f] = { g, c, t, color: null, born: -1e9 };
  }
  root.append(numLayer,
    s('text', { x: ruleCenter(1) - 96, y: 580, 'text-anchor': 'middle', 'font-size': 30, 'font-weight': 800, fill: '#cfe9ff', text: 'лад' }));

  const glowL = s('g', { class: 'pr-touch' }), shadowL = s('g', { filter: `url(#${id}-blur)` }), handL = s('g', { class: 'pr-hand' });
  const trailL = s('g', { class: 'pr-trail' });
  root.append(glowL, shadowL, handL, trailL);

  // рука: контуры всех частей, потом заливки (контур остаётся только снаружи), потом детали
  const outL = s('g'), fillL = s('g'), detL = s('g');
  handL.append(outL, fillL, detL);
  const back = s('path', { fill: LINE, stroke: LINE, 'stroke-width': 9, 'stroke-linejoin': 'round' });
  const backFill = s('path', { fill: `url(#${id}-back)` });
  const backHi = s('path', { fill: 'none', stroke: CREASE, 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.55 });
  const cuff = s('g');
  const fingers = {};
  outL.append(back);
  fillL.append(backFill);
  for (const k of [1, 2, 3, 4]) {
    const L = limb(RULE.width[k]);
    const baseOut = s('path', { fill: 'none', stroke: LINE, 'stroke-linecap': 'round' }), baseFill = s('path', { fill: 'none', stroke: SKIN, 'stroke-linecap': 'round' });
    const pip = s('ellipse', { fill: SKIN_HI, opacity: 0.75 });
    const sh = s('path', { fill: 'none', stroke: '#05030a', 'stroke-linecap': 'round', opacity: 0.35 });
    const ring = s('circle', { fill: 'none', stroke: fingerStyle(k).color, 'stroke-width': 7, opacity: 0 });
    const crease = s('path', { fill: 'none', stroke: CREASE, 'stroke-width': 3, 'stroke-linecap': 'round' });
    const nail = s('path', { fill: NAIL, stroke: NAIL_LINE, 'stroke-width': 2.5 });
    const badge = fingerBadge(k, { r: 19, fontSize: 26, strokeW: 3.5 });
    const knob = s('ellipse', { fill: SKIN_HI, opacity: 0.55 });
    shadowL.append(sh); glowL.append(ring);
    outL.append(baseOut, L.out); fillL.append(baseFill, L.fill); detL.append(L.shade, L.hi, pip, knob, crease, nail, badge);
    fingers[k] = { k, L, baseOut, baseFill, pip, sh, ring, crease, nail, badge, knob, x: rulePress(k), lift: 1, curl: 0, landed: -1e9, ok: -1e9 };
  }
  fingers[4].x = rulePress(4) - 62;
  detL.append(backHi);
  handL.append(cuff);

  const st = { hand: { x: 0, y: 0 }, fingers, vib: null, trail: [], trailK: 0, okAll: -1e9 };
  const knuckle = (k) => { const [x, y] = RULE.knuckle[k]; return { x: x + st.hand.x, y: y + st.hand.y }; };
  const tipY = (k) => RULE.sy(2) - RULE.width[k] * 0.22;

  function drawFinger(f, now) {
    const K = knuckle(f.k), w0 = RULE.width[f.k];
    // поднятый палец ближе к нам: крупнее, кончик выше; согнутый — короче
    let tx = f.x, ty = tipY(f.k) - 34 * f.lift;
    tx = lerp(tx, K.x, f.curl * 0.45); ty = lerp(ty, K.y, f.curl * 0.45);
    const w = w0 * (1 + 0.08 * f.lift + 0.06 * f.curl);
    const dx = tx - K.x, dy = ty - K.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, px = -uy, py = ux;
    const C = { x: (K.x + tx) / 2 + px * 5, y: (K.y + ty) / 2 + py * 5 };
    const at = (t) => ({ x: (1 - t) * (1 - t) * K.x + 2 * (1 - t) * t * C.x + t * t * tx, y: (1 - t) * (1 - t) * K.y + 2 * (1 - t) * t * C.y + t * t * ty });
    const d = `M${pt(K.x, K.y)} Q${pt(C.x, C.y)} ${pt(tx, ty)}`;
    const a = at(0.22), b = at(0.6), m = at(0.42);
    f.L.set(d, { width: w, hiD: `M${pt(a.x, a.y)} L${pt(b.x, b.y)} L${pt(tx, ty)}` });
    const bd = `M${pt(K.x, K.y)} L${pt(m.x, m.y)}`;
    f.baseOut.setAttribute('d', bd); f.baseOut.setAttribute('stroke-width', r1(w * 1.14 + 9));
    f.baseFill.setAttribute('d', bd); f.baseFill.setAttribute('stroke-width', r1(w * 1.14));
    const pp = at(0.55);
    set(f.pip, { cx: pp.x - px * w * 0.08, cy: pp.y - py * w * 0.08, rx: w * 0.26, ry: w * 0.2, transform: `rotate(${r1((Math.atan2(uy, ux) * 180) / Math.PI)} ${r1(pp.x - px * w * 0.08)} ${r1(pp.y - py * w * 0.08)})` });
    f.sh.setAttribute('d', d); f.sh.setAttribute('stroke-width', r1(w));
    f.sh.setAttribute('transform', `translate(${r1(7 + 16 * f.lift + 8 * f.curl)} ${r1(9 + 24 * f.lift + 10 * f.curl)})`);
    f.sh.setAttribute('opacity', r1(0.38 - 0.14 * f.lift));
    const c = at(0.7);
    f.crease.setAttribute('d', `M${pt(c.x - px * w * 0.22, c.y - py * w * 0.22)} Q${pt(c.x + ux * 5, c.y + uy * 5)} ${pt(c.x + px * w * 0.22, c.y + py * w * 0.22)}`);
    const nx = tx - ux * w * 0.12, ny = ty - uy * w * 0.12;
    f.nail.setAttribute('d', nailShape(w * 0.27, w * 0.3 * (1 - f.curl * 0.4)));
    f.nail.setAttribute('transform', `translate(${pt(nx, ny)}) rotate(${r1(alongDeg(ux, uy))})`);
    const bp = at(0.36);
    f.badge.setAttribute('transform', `translate(${pt(bp.x, bp.y)}) scale(${(w / w0).toFixed(3)})`);
    set(f.knob, { cx: K.x - 4, cy: K.y - 2, rx: w * 0.3, ry: w * 0.18, opacity: 0.4 });
    // касание струны: кольцо цвета пальца пульсирует и остаётся, пока палец стоит
    const pressed = f.lift < 0.15 && f.curl < 0.1;
    const age = (now - f.landed) / 1000;
    const okGlow = (now - st.okAll) / 1000;
    const pulse = age < 0.5 ? 1 - age / 0.5 : 0;
    set(f.ring, { cx: tx + ux * w * 0.2, cy: RULE.sy(2), r: w * (0.55 + pulse * 0.45), opacity: pressed ? 0.55 + 0.45 * pulse : 0 });
    f.ring.setAttribute('stroke', okGlow >= 0 && okGlow < 1.6 && pressed ? OK : fingerStyle(f.k).color);
    return { tx, pressed };
  }

  function drawBack() {
    const k1 = knuckle(1), k2 = knuckle(2), k3 = knuckle(3), k4 = knuckle(4);
    const top = 30 + st.hand.y, cx = (k1.x + k4.x) / 2;
    const d = `M${pt(k1.x - 38, k1.y + 8)} C${pt(k1.x - 60, k1.y - 50)} ${pt(cx - 128, k1.y - 70)} ${pt(cx - 116, top)}`
      + ` L${pt(cx + 112, top)} C${pt(cx + 122, k4.y - 90)} ${pt(k4.x + 50, k4.y - 50)} ${pt(k4.x + 30, k4.y + 10)}`
      + ` Q${pt((k3.x + k4.x) / 2, k4.y + 26)} ${pt(k3.x, k3.y + 22)} Q${pt((k2.x + k3.x) / 2, k3.y + 22)} ${pt(k2.x, k2.y + 22)}`
      + ` Q${pt((k1.x + k2.x) / 2, k2.y + 22)} ${pt(k1.x, k1.y + 20)} Z`;
    back.setAttribute('d', d); backFill.setAttribute('d', d);
    // жилки-«лучики» к костяшкам — тыльная сторона ладони
    backHi.setAttribute('d', [k1, k2, k3, k4].map((k) => `M${pt(lerp(cx, k.x, 0.35), top + 60)} Q${pt(lerp(cx, k.x, 0.7), k.y - 70)} ${pt(k.x, k.y - 28)}`).join(' '));
    // манжета скафандра
    const cw = 252, cy = top - 30;
    cuff.replaceChildren(
      s('rect', { x: cx - cw / 2, y: cy - 40, width: cw, height: 84, rx: 26, fill: `url(#${id}-cuff)`, stroke: '#8d96ab', 'stroke-width': 4 }),
      s('rect', { x: cx - cw / 2 + 2, y: cy + 4, width: cw - 4, height: 15, fill: '#2cc7b0' }),
      s('rect', { x: cx - cw / 2 + 2, y: cy + 26, width: cw - 4, height: 6, fill: '#2cc7b0', opacity: 0.6 }));
  }

  function drawTrail() {
    const pts = st.trail;
    if (pts.length < 2 || st.trailK <= 0) { trailL.replaceChildren(); return; }
    let d = `M${pt(pts[0].x, pts[0].y)}`;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      d += ` Q${pt((a.x + b.x) / 2, a.y - 95)} ${pt(b.x, b.y)}`;
    }
    trailL.replaceChildren(
      s('path', { d, fill: 'none', stroke: BAD, 'stroke-width': 7, 'stroke-dasharray': '4 16', 'stroke-linecap': 'round', opacity: r1(st.trailK) }),
      ...pts.slice(1).map((p) => s('path', { d: `M${pt(p.x - 12, p.y - 26)} L${pt(p.x, p.y - 8)} L${pt(p.x + 12, p.y - 26)}`, fill: 'none', stroke: BAD, 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: r1(st.trailK) })));
  }

  function render(now) {
    let stop = RULE.nut;
    for (const k of [4, 3, 2, 1]) { const r = drawFinger(fingers[k], now); if (r.pressed) stop = Math.max(stop, r.tx); }
    drawBack();
    drawTrail();
    for (let n = 1; n <= 6; n++) strings[n].draw(stop, n === 2 ? vibAmp(st.vib, now) : 0, now);
    for (let f = 1; f <= 5; f++) {
      const nm = nums[f], a = (now - nm.born) / 1000;
      const k = nm.color ? lerp(1.35, 1, clamp01(a / 0.35)) : 1;
      set(nm.c, { fill: nm.color ?? 'rgba(10,16,48,.85)', stroke: nm.color ? '#fff' : 'rgba(255,255,255,.55)' });
      nm.t.setAttribute('fill', nm.color ? '#0b1030' : '#fff');
      nm.g.setAttribute('transform', `translate(${r1(ruleCenter(f))} 568) scale(${k.toFixed(3)})`);
    }
  }

  return {
    st, render, strings,
    light(fret, color, now) { const nm = nums[fret]; if (!nm) return; if (nm.color !== color) nm.born = now; nm.color = color; },
    unlight(fret) { if (nums[fret]) nums[fret].color = null; },
    tip: (k) => ({ x: fingers[k].x, y: tipY(k) }),
  };
}

// ---------------------------------------------------------------------------------------------------------------- сцена shape (сбоку)

const SIDE = {
  fbL: 410, fbR: 710, top: 320, fbBot: 342, bottom: 462, depth: { x: -250, y: -196 },
  strX: (n) => 436 + (6 - n) * 45.6, strR: (n) => 4 + n,
  string: 3,
  len: [150, 100, 80], wid: [60, 56, 52], // фаланги указательного: длина и толщина (к кончику тоньше)
  // позы: углы фаланг (0° — вправо, 90° — вниз) и где кончик
  arch: { ang: [-108, 172, 100], tip: [582, 279] },
  flat: { ang: [-135, 179, 183], tip: [524, 277] },
  thumbTip: [552, 491], thumbTipFlat: [604, 490], thumbLen: [140, 135], tw: 58,
  lens: { x: 1088, y: 292, r: 112 },
};
const rad = (d) => (d * Math.PI) / 180;

function sideDefs(defs, id) {
  const { x, y } = SIDE.depth;
  defs.append(
    s('linearGradient', { id: `${id}-neckF`, x1: 0, y1: 0, x2: 0, y2: 1 },
      s('stop', { offset: 0, 'stop-color': '#c07a3a' }), s('stop', { offset: 1, 'stop-color': '#86491c' })),
    // накладка в глубину: ближе — светлее, вдали гаснет
    s('linearGradient', { id: `${id}-board`, gradientUnits: 'userSpaceOnUse', x1: SIDE.fbL, y1: SIDE.top, x2: SIDE.fbL + x, y2: SIDE.top + y },
      s('stop', { offset: 0, 'stop-color': '#8c5a33' }), s('stop', { offset: 1, 'stop-color': '#5c3519' })),
    s('linearGradient', { id: `${id}-fade`, gradientUnits: 'userSpaceOnUse', x1: SIDE.fbL, y1: SIDE.top, x2: SIDE.fbL + x, y2: SIDE.top + y },
      s('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 1 }), s('stop', { offset: 0.6, 'stop-color': '#fff', 'stop-opacity': 1 }), s('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0.2 })),
    s('mask', { id: `${id}-far`, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H }, s('rect', { x: 0, y: 0, width: W, height: H, fill: `url(#${id}-fade)` })),
    s('radialGradient', { id: `${id}-palm`, cx: 0.3, cy: 0.25, r: 0.85 },
      s('stop', { offset: 0, 'stop-color': SKIN_HI }), s('stop', { offset: 0.5, 'stop-color': SKIN }), s('stop', { offset: 1, 'stop-color': SKIN_SH })),
    s('clipPath', { id: `${id}-lens` }, s('circle', { cx: SIDE.lens.x, cy: SIDE.lens.y, r: SIDE.lens.r })));
}

/** Кривая через точки (замкнутая), сглаженная Катмулл–Ромом. */
function smoothClosed(p) {
  let d = `M${pt(p[0][0], p[0][1])}`;
  for (let i = 0; i < p.length; i++) {
    const p0 = p[(i - 1 + p.length) % p.length], p1 = p[i], p2 = p[(i + 1) % p.length], p3 = p[(i + 2) % p.length];
    d += ` C${pt(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)} ${pt(p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)} ${pt(p2[0], p2[1])}`;
  }
  return `${d} Z`;
}

/** Сустав между двумя точками на расстояниях l1/l2 (двухзвенная «рука»); bend = ±1 — в какую сторону гнётся. */
function ik(a, b, l1, l2, bend = 1) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01);
  const base = Math.atan2(dy, dx), cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const t = base + bend * Math.acos(Math.max(-1, Math.min(1, cos)));
  return [a[0] + l1 * Math.cos(t), a[1] + l1 * Math.sin(t)];
}

/** Палец сбоку: три фаланги своей толщины (к кончику тоньше); контуры и заливки — в разные слои (общий контур снаружи). */
function sideFinger(outL, fillL, detL, wid, { ghost = false } = {}) {
  const segs = wid.map((w) => {
    const o = s('path', { fill: 'none', stroke: LINE, 'stroke-width': w + 9, 'stroke-linecap': 'round' });
    const f = s('path', { fill: 'none', stroke: ghost ? '#e9a983' : SKIN, 'stroke-width': w, 'stroke-linecap': 'round' });
    outL.append(o); fillL.append(f);
    return { o, f };
  });
  const shade = s('path', { fill: 'none', stroke: SKIN_SH, 'stroke-width': 15, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: ghost ? 0 : 0.5 });
  const hi = s('path', { fill: 'none', stroke: SKIN_HI, 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: ghost ? 0 : 0.85 });
  detL.append(shade, hi);
  return {
    set(P) {
      const pts = [P.mcp, P.pip, P.dip, P.tip];
      segs.forEach((sg, i) => { const d = `M${pt(...pts[i])} L${pt(...pts[i + 1])}`; sg.o.setAttribute('d', d); sg.f.setAttribute('d', d); });
      // блик по внешней стороне дуги, тень — по внутренней
      const off = (k) => pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(3, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        return [p[0] + (dy / l) * k, p[1] - (dx / l) * k];
      });
      const hp = off(-15).slice(1), sp = off(16).slice(1);
      hi.setAttribute('d', `M${hp.map((p) => pt(...p)).join(' L')}`);
      shade.setAttribute('d', `M${sp.map((p) => pt(...p)).join(' L')}`);
    },
  };
}

function buildShape(root, defs, id) {
  woodDefs(defs, id); sideDefs(defs, id);
  const { fbL, fbR, top, fbBot, bottom, depth } = SIDE;
  const cx = (fbL + fbR) / 2;
  const dShape = `M${fbL} ${top} H${fbR} V${fbBot} C${fbR} ${bottom - 52} ${cx + 92} ${bottom} ${cx} ${bottom} C${cx - 92} ${bottom} ${fbL} ${bottom - 52} ${fbL} ${fbBot} Z`;
  // гриф уходит вдаль: стопка сечений от дальнего к ближнему, вдали гаснет
  const far = s('g', { mask: `url(#${id}-far)` });
  const N = 40;
  for (let i = N; i >= 1; i--) {
    const k = i / N, c = Math.round(lerp(150, 96, k));
    far.append(s('path', { d: dShape, fill: `rgb(${c},${Math.round(c * 0.56)},${Math.round(c * 0.26)})`, transform: `translate(${r1(depth.x * k)} ${r1(depth.y * k)})` }));
  }
  const P1 = [fbL, top], P2 = [fbR, top], P3 = [fbR + depth.x, top + depth.y], P4 = [fbL + depth.x, top + depth.y];
  far.append(s('path', { d: `M${pt(...P1)} L${pt(...P2)} L${pt(...P3)} L${pt(...P4)} Z`, fill: `url(#${id}-board)` }));
  // лады поперёк накладки — ближе к нам реже, вдали чаще
  for (const f of [0.16, 0.38, 0.57, 0.73, 0.87]) {
    const a = [lerp(P1[0], P4[0], f), lerp(P1[1], P4[1], f)], b = [lerp(P2[0], P3[0], f), lerp(P2[1], P3[1], f)];
    far.append(
      s('line', { x1: a[0] + 2, y1: a[1] + 4, x2: b[0] + 2, y2: b[1] + 4, stroke: '#000', 'stroke-opacity': 0.45, 'stroke-width': 6 }),
      s('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#eef1fb', 'stroke-width': 6, 'stroke-linecap': 'round' }));
  }
  const strLines = {};
  for (let n = 6; n >= 1; n--) {
    const x = SIDE.strX(n), y = top - SIDE.strR(n) * 2 - 5;
    const l = s('line', { x1: x, y1: y, x2: x + depth.x, y2: y + depth.y, stroke: stringColor(n), 'stroke-width': stringWidth(n) * 0.8, 'stroke-linecap': 'round' });
    far.append(l); strLines[n] = l;
  }
  root.append(far);
  // ближний торец грифа: накладка и шейка, «срез» дерева
  root.append(
    s('path', { d: dShape, fill: `url(#${id}-neckF)`, stroke: '#3a1d0a', 'stroke-width': 4 }),
    s('path', { d: `M${cx - 96} ${fbBot + 34} Q${cx} ${fbBot + 70} ${cx + 96} ${fbBot + 34}`, fill: 'none', stroke: '#6e3a14', 'stroke-width': 3, opacity: 0.6 }),
    s('path', { d: `M${cx - 50} ${fbBot + 64} Q${cx} ${fbBot + 86} ${cx + 50} ${fbBot + 64}`, fill: 'none', stroke: '#6e3a14', 'stroke-width': 3, opacity: 0.5 }),
    s('rect', { x: fbL, y: top, width: fbR - fbL, height: fbBot - top, fill: '#3a2010', stroke: '#1a0e05', 'stroke-width': 3 }));
  // струны в сечении: кружки цвета струны
  const strDots = {}, muteL = s('g');
  for (let n = 1; n <= 6; n++) {
    const r = SIDE.strR(n);
    const blur = s('ellipse', { fill: stringColor(n), opacity: 0 });
    const c = s('circle', { r, fill: stringColor(n), stroke: '#fff', 'stroke-width': 2 });
    const mute = s('path', { fill: 'none', stroke: BAD, 'stroke-width': 7, 'stroke-linecap': 'round', opacity: 0 });
    root.append(blur, c); muteL.append(mute);
    strDots[n] = { blur, c, mute, x: SIDE.strX(n), r };
  }

  // подсветки (под рукой): ореол «домика» и большого пальца
  const haloL = s('g', { filter: `url(#${id}-glow)` });
  root.append(haloL);
  const halo = (w) => s('path', { fill: 'none', stroke: GOLD, 'stroke-width': w + 36, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0 });
  const haloArch = halo(58), haloThumb = halo(SIDE.tw);
  haloL.append(haloArch, haloThumb);

  // рука: контуры → заливки → детали (общий контур только снаружи)
  const handL = s('g', { class: 'pr-hand' });
  const outL = s('g'), fillL = s('g'), detL = s('g');
  handL.append(outL, fillL, detL);
  root.append(handL);
  const palmOut = s('path', { fill: LINE, stroke: LINE, 'stroke-width': 9, 'stroke-linejoin': 'round' });
  const palmFill = s('path', { fill: `url(#${id}-palm)` });
  const thumb = limb(SIDE.tw);
  outL.append(thumb.out, palmOut);
  fillL.append(thumb.fill, palmFill);
  const finger = sideFinger(outL, fillL, detL, SIDE.wid);
  const thumbNail = s('path', { fill: NAIL, stroke: NAIL_LINE, 'stroke-width': 2.5 });
  const nail = s('path', { fill: NAIL, stroke: NAIL_LINE, 'stroke-width': 2.5 });
  const creases = s('path', { fill: 'none', stroke: CREASE, 'stroke-width': 3.5, 'stroke-linecap': 'round' });
  const knob = s('ellipse', { fill: SKIN_HI, opacity: 0.5 });
  const badge = fingerBadge(1, { r: 21, fontSize: 28, strokeW: 3.5 });
  const cuff = s('g');
  detL.append(thumb.shade, thumb.hi, knob, creases, thumbNail, nail, badge);
  root.append(cuff);

  // кольцо у кончика, домик-значок, лупа с ногтем
  const tipRing = s('circle', { fill: 'none', stroke: GOLD, 'stroke-width': 7, opacity: 0 });
  const house = s('text', { 'font-size': 48, 'text-anchor': 'middle', opacity: 0, text: '🏠' });
  const lens = buildLens(id);
  root.append(tipRing, house, muteL, lens.g);

  const st = { mix: 0, lift: 1, vib: null, mute: 0, focus: null, focusT: -1e9, lensK: 0, houseK: 0 };

  function pose() {
    const A = SIDE.arch, F = SIDE.flat;
    const ang = A.ang.map((a, i) => lerp(F.ang[i], a, st.mix));
    const tip = [lerp(F.tip[0], A.tip[0], st.mix), lerp(F.tip[1], A.tip[1], st.mix) - 46 * st.lift];
    const v = ang.map((a, i) => [SIDE.len[i] * Math.cos(rad(a)), SIDE.len[i] * Math.sin(rad(a))]);
    const dip = [tip[0] - v[2][0], tip[1] - v[2][1]], pip = [dip[0] - v[1][0], dip[1] - v[1][1]], mcp = [pip[0] - v[0][0], pip[1] - v[0][1]];
    return { ang, tip, dip, pip, mcp };
  }

  function render(now) {
    const P = pose(), M = P.mcp;
    finger.set(P);
    // ладонь сбоку: от костяшки вниз-вправо к запястью; между ладонью и грифом остаётся «воздух»
    const Q = (dx, dy) => [M[0] + dx, M[1] + dy];
    // ось ладони: от костяшки к запястью; dorsal — наружу (тыльная сторона), к грифу — ладонная
    const Wr = Q(150, 200), mid = [(M[0] + Wr[0]) / 2, (M[1] + Wr[1]) / 2], pv = [0.8, -0.6];
    const at = (c, k) => [c[0] + pv[0] * k, c[1] + pv[1] * k];
    const pd = smoothClosed([at(M, 32), at([lerp(M[0], Wr[0], 0.35), lerp(M[1], Wr[1], 0.35)], 46), at(Wr, 50), at(Wr, -48),
      at([lerp(M[0], Wr[0], 0.62), lerp(M[1], Wr[1], 0.62)], -62), at(mid, -46), at(M, -30)]);
    palmOut.setAttribute('d', pd); palmFill.setAttribute('d', pd);
    // большой палец: от подушки на ладони к задней стороне грифа (снизу на рисунке)
    const B = at([lerp(M[0], Wr[0], 0.6), lerp(M[1], Wr[1], 0.6)], -36), T = [lerp(SIDE.thumbTipFlat[0], SIDE.thumbTip[0], st.mix), lerp(SIDE.thumbTipFlat[1], SIDE.thumbTip[1], st.mix)], J = ik(B, T, SIDE.thumbLen[0], SIDE.thumbLen[1], -1);
    const td = Math.hypot(T[0] - J[0], T[1] - J[1]), reach = [J[0] + ((T[0] - J[0]) / td) * SIDE.thumbLen[1], J[1] + ((T[1] - J[1]) / td) * SIDE.thumbLen[1]];
    thumb.set(`M${pt(...B)} L${pt(...J)} L${pt(...reach)}`, { hiD: `M${pt(...J)} L${pt(...reach)}`, lx: -0.3, ly: -1 });
    {
      const nx = (reach[0] - J[0]) / SIDE.thumbLen[1], ny = (reach[1] - J[1]) / SIDE.thumbLen[1], w = SIDE.tw;
      // ноготь большого — снаружи (снизу), у самого кончика
      thumbNail.setAttribute('d', nailShape(w * 0.2, w * 0.32));
      thumbNail.setAttribute('transform', `translate(${pt(reach[0] - nx * 10 + ny * w * 0.3, reach[1] - ny * 10 - nx * w * 0.3)}) rotate(${r1(alongDeg(nx, ny))})`);
    }
    // ноготь указательного — на внешней стороне последней фаланги и не длиннее подушечки
    {
      const ux = P.tip[0] - P.dip[0], uy = P.tip[1] - P.dip[1], l = Math.hypot(ux, uy), nx = ux / l, ny = uy / l, w = SIDE.wid[2];
      const ox = -ny * w * 0.33, oy = nx * w * 0.33;
      nail.setAttribute('d', nailShape(w * 0.15, w * 0.42));
      nail.setAttribute('transform', `translate(${pt(P.tip[0] - nx * w * 0.24 + ox, P.tip[1] - ny * w * 0.24 + oy)}) rotate(${r1(alongDeg(nx, ny))})`);
      // складки на сгибах — с внутренней стороны дуги
      const inner = (J2, prev, next) => {
        const a = [prev[0] - J2[0], prev[1] - J2[1]], b = [next[0] - J2[0], next[1] - J2[1]];
        const la = Math.hypot(...a), lb = Math.hypot(...b), m = [a[0] / la + b[0] / lb, a[1] / la + b[1] / lb], ml = Math.hypot(...m) || 1;
        const u = [m[0] / ml, m[1] / ml], c = [J2[0] + u[0] * 22, J2[1] + u[1] * 22];
        return `M${pt(c[0] - u[1] * 9, c[1] + u[0] * 9)} L${pt(c[0] + u[1] * 9, c[1] - u[0] * 9)}`;
      };
      creases.setAttribute('d', `${inner(P.pip, M, P.dip)} ${inner(P.dip, P.pip, P.tip)}`);
    }
    set(knob, { cx: M[0] + 2, cy: M[1] - 10, rx: 22, ry: 14 });
    const bp = [lerp(M[0], P.pip[0], 0.45), lerp(M[1], P.pip[1], 0.45)];
    badge.setAttribute('transform', `translate(${pt(bp[0] + 2, bp[1])})`);
    // манжета скафандра на запястье
    cuff.setAttribute('transform', `translate(${pt(...Wr)}) rotate(-37)`);
    if (!cuff.firstChild) cuff.append(
      s('rect', { x: -72, y: -6, width: 144, height: 220, rx: 28, fill: `url(#${id}-cuff)`, stroke: '#8d96ab', 'stroke-width': 4 }),
      s('rect', { x: -70, y: 30, width: 140, height: 16, fill: '#2cc7b0' }), s('rect', { x: -70, y: 56, width: 140, height: 7, fill: '#2cc7b0', opacity: 0.6 }));

    // струны: прижатая (3-я) опускается к накладке; звенящая дрожит; заглушённые плоским пальцем — «×»
    const press = (1 - st.lift) * (st.mix > 0.5 ? 1 : 0);
    const amp = vibAmp(st.vib, now);
    const ph = Math.sin((now / 1000) * 2 * Math.PI * 9);
    for (let n = 1; n <= 6; n++) {
      const d = strDots[n], baseY = top - d.r - 5;
      const y = n === SIDE.string ? lerp(baseY, top - d.r, press) : baseY;
      const a = n === SIDE.string ? amp : 0;
      set(d.c, { cx: d.x, cy: y + a * 0.4 * ph });
      set(d.blur, { cx: d.x, cy: y, rx: d.r + 2, ry: d.r + a, opacity: a > 0.3 ? 0.45 : 0 });
      strLines[n].setAttribute('y1', r1(y));
      const k = 13, my = top - 128, muted = n < SIDE.string ? st.mute : 0; // ✗ над пальцем: эти струны он заглушил
      d.mute.setAttribute('d', `M${pt(d.x - k, my - k)} L${pt(d.x + k, my + k)} M${pt(d.x + k, my - k)} L${pt(d.x - k, my + k)}`);
      d.mute.setAttribute('opacity', r1(muted));
    }

    // подсветка по такту
    const fa = (now - st.focusT) / 1000, pulse = 0.55 + 0.45 * Math.sin(fa * 6);
    haloArch.setAttribute('d', `M${pt(...M)} L${pt(...P.pip)} L${pt(...P.dip)} L${pt(...P.tip)}`);
    haloArch.setAttribute('opacity', r1(st.focus === 'arch' ? Math.min(1, fa * 3) * 0.75 * pulse : 0));
    haloThumb.setAttribute('d', `M${pt(...B)} L${pt(...J)} L${pt(...reach)}`);
    haloThumb.setAttribute('opacity', r1(st.focus === 'thumb' ? Math.min(1, fa * 3) * 0.85 * pulse : 0));
    set(tipRing, { cx: P.tip[0] - 4, cy: top - 16, r: 38 + 14 * (1 - pulse), opacity: st.focus === 'tip' ? Math.min(1, fa * 3) * (0.55 + 0.45 * pulse) : 0 });
    set(house, { x: P.pip[0] - 96, y: P.pip[1] - 30, opacity: st.houseK });
    lens.render(st.lensK, P);
  }

  return { st, render };
}

/** Лупа: кончик пальца крупно — подушечка на струне, ноготь короткий (с внешней стороны и не длиннее подушечки). */
function buildLens(id) {
  const { x: cx, y: cy, r: R } = SIDE.lens;
  const g = s('g', { class: 'pr-lens', opacity: 0 });
  const link = s('path', { fill: 'none', stroke: '#fff', 'stroke-width': 5, 'stroke-dasharray': '2 13', 'stroke-linecap': 'round', opacity: 0.85 });
  const inner = s('g', { 'clip-path': `url(#${id}-lens)` });
  inner.append(
    s('rect', { x: cx - R, y: cy - R, width: 2 * R, height: 2 * R, fill: '#1b1440' }),
    s('rect', { x: cx - R, y: cy + 66, width: 2 * R, height: 60, fill: '#3a2010' }),
    s('circle', { cx: cx + 6, cy: cy + 50, r: 16, fill: stringColor(3), stroke: '#fff', 'stroke-width': 3 }),
    s('path', { d: `M${cx - 52} ${cy - 140} L${cx - 52} ${cy - 16} A58 58 0 0 0 ${cx + 64} ${cy - 16} L${cx + 64} ${cy - 140} Z`, fill: SKIN, stroke: LINE, 'stroke-width': 7 }),
    s('path', { d: `M${cx + 40} ${cy - 120} L${cx + 40} ${cy - 30}`, stroke: SKIN_SH, 'stroke-width': 16, 'stroke-linecap': 'round', opacity: 0.6 }),
    s('path', { d: `M${cx - 52} ${cy - 104} L${cx - 52} ${cy - 24} Q${cx - 51} ${cy - 6} ${cx - 34} ${cy - 10} L${cx - 26} ${cy - 100} Z`, fill: NAIL, stroke: NAIL_LINE, 'stroke-width': 4 }),
    s('path', { d: `M${cx - 30} ${cy - 120} L${cx - 30} ${cy - 40}`, stroke: SKIN_HI, 'stroke-width': 10, 'stroke-linecap': 'round', opacity: 0.7 }));
  const ok = markBadge('ok', 26);
  ok.setAttribute('transform', `translate(${cx + R - 18} ${cy - R + 22})`);
  g.append(link,
    s('circle', { cx, cy, r: R + 10, fill: 'none', stroke: '#0b1030', 'stroke-width': 8, opacity: 0.55 }),
    inner,
    s('circle', { cx, cy, r: R, fill: 'none', stroke: '#e9f4ff', 'stroke-width': 10 }),
    s('rect', { x: cx + R * 0.66, y: cy + R * 0.66, width: 26, height: 84, rx: 12, fill: '#8a5a2c', stroke: '#2a1405', 'stroke-width': 4, transform: `rotate(-45 ${cx + R * 0.66 + 13} ${cy + R * 0.66})` }),
    ok);
  return {
    g,
    render(k, P) {
      g.setAttribute('opacity', r1(k));
      const sc = lerp(0.6, 1, back(clamp01(k)));
      g.setAttribute('transform', `translate(${cx} ${cy}) scale(${sc.toFixed(3)}) translate(${-cx} ${-cy})`);
      link.setAttribute('d', `M${pt(P.tip[0] - 40, P.tip[1] - 30)} Q${pt(P.tip[0] - 20, P.tip[1] - 170)} ${pt(cx - R * 0.8, cy - R * 0.6)}`);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------- сцена spot (сверху крупно)

const SPOT = {
  edge: 156, wires: [210, 760, 1250], sy: (n) => 226 + (n - 1) * 114, k: 2.3, fw: 150,
  pos: { far: 340, on: 760, near: 668, hover: 485 },
};

function buildSpot(root, defs, id) {
  woodDefs(defs, id);
  const { edge, wires, sy } = SPOT;
  const g = s('g', { class: 'pr-neck' });
  g.append(
    s('rect', { x: -20, y: edge, width: W + 40, height: H - edge + 20, fill: `url(#${id}-wood)` }),
    s('rect', { x: -20, y: edge - 6, width: W + 40, height: 10, rx: 5, fill: '#8a5630' }));
  for (let k = 0; k < 6; k++) {
    const y = edge + 40 + k * 90 + (k % 2) * 14;
    g.append(s('path', { d: `M-20 ${y} q 330 ${k % 2 ? 12 : -12} 660 0 t 660 0`, stroke: '#24120a', 'stroke-opacity': 0.3, 'stroke-width': 4, fill: 'none' }));
  }
  // «зелёная зона» у полоски (показывается в конце)
  const zone = s('rect', { x: SPOT.pos.near - 22, y: edge, width: wires[1] - 11 - (SPOT.pos.near - 22), height: H - edge, fill: OK, opacity: 0 });
  g.append(zone);
  const wireEls = [];
  for (const x of wires) {
    const shine = s('rect', { x: x - 11, y: edge, width: 22, height: H - edge, rx: 6, fill: '#fff', opacity: 0 });
    g.append(
      s('rect', { x: x + 8, y: edge, width: 14, height: H - edge, fill: '#000', opacity: 0.28 }),
      s('rect', { x: x - 11, y: edge - 6, width: 22, height: H - edge + 6, rx: 6, fill: `url(#${id}-fret)`, stroke: '#5d6478', 'stroke-width': 2 }),
      shine);
    wireEls.push(shine);
  }
  root.append(g);
  const strLayer = s('g', { class: 'pr-strings' });
  root.append(strLayer);
  const strings = {};
  for (let n = 1; n <= 4; n++) strings[n] = topString(strLayer, n, -20, W + 20, sy(n), SPOT.k);

  // подписи «полоска» и «лад»
  const tagL = s('g', { class: 'pr-tags', opacity: 0 });
  const yLad = (sy(3) + sy(4)) / 2;
  tagL.append(
    s('path', { d: `M${wires[0] + 22} ${yLad} H${wires[1] - 22} M${wires[0] + 40} ${yLad - 16} L${wires[0] + 22} ${yLad} L${wires[0] + 40} ${yLad + 16} M${wires[1] - 40} ${yLad - 16} L${wires[1] - 22} ${yLad} L${wires[1] - 40} ${yLad + 16}`, fill: 'none', stroke: '#fff', 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    s('rect', { x: (wires[0] + wires[1]) / 2 - 64, y: yLad - 36, width: 128, height: 72, rx: 36, fill: 'rgba(10,16,48,.92)', stroke: '#fff', 'stroke-width': 4 }),
    s('text', { x: (wires[0] + wires[1]) / 2, y: yLad + 16, 'text-anchor': 'middle', 'font-size': 46, 'font-weight': 900, fill: '#fff', text: 'лад' }),
    s('rect', { x: wires[1] - 118, y: 34, width: 236, height: 76, rx: 38, fill: 'rgba(10,16,48,.92)', stroke: GOLD, 'stroke-width': 4 }),
    s('text', { x: wires[1], y: 88, 'text-anchor': 'middle', 'font-size': 46, 'font-weight': 900, fill: GOLD, text: 'полоска' }),
    s('path', { d: `M${wires[1]} 112 V${edge - 8} M${wires[1] - 16} ${edge - 26} L${wires[1]} ${edge - 8} L${wires[1] + 16} ${edge - 26}`, fill: 'none', stroke: GOLD, 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  root.append(tagL);

  // палец: тень, кольцо касания, сам палец с ногтем и номером
  const shadowL = s('g', { filter: `url(#${id}-blur)` }), ringL = s('g');
  const fw = SPOT.fw;
  const sh = s('path', { fill: 'none', stroke: '#05030a', 'stroke-width': fw, 'stroke-linecap': 'round', opacity: 0.4 });
  shadowL.append(sh);
  const ring = s('circle', { fill: 'none', stroke: fingerStyle(1).color, 'stroke-width': 10, opacity: 0 });
  ringL.append(ring);
  const L = limb(fw);
  const hand = s('g', { class: 'pr-hand' });
  const crease = s('path', { fill: 'none', stroke: CREASE, 'stroke-width': 5, 'stroke-linecap': 'round' });
  const crease2 = s('path', { fill: 'none', stroke: CREASE, 'stroke-width': 4, 'stroke-linecap': 'round', opacity: 0.7 });
  const nail = s('path', { fill: NAIL, stroke: NAIL_LINE, 'stroke-width': 4 });
  const nailHi = s('path', { fill: 'none', stroke: '#fff', 'stroke-width': 6, 'stroke-linecap': 'round', opacity: 0.8 });
  const badge = fingerBadge(1, { r: 30, fontSize: 40, strokeW: 5 });
  hand.append(L.out, L.fill, L.shade, L.hi, crease, crease2, nail, nailHi, badge);
  const fx = s('g', { class: 'pr-fx' });
  const marksL = s('g'); // ✗/✓ там, куда ставили палец, — остаются до конца: видно все три места сразу
  root.append(ringL, shadowL, marksL, hand, fx);

  const st = { x: SPOT.pos.hover, lift: 1, vib: null, kind: null, tagK: 0, zoneK: 0, shineT: -1e9, marks: [] };
  const sparks = [];
  for (let i = 0; i < 7; i++) { const p = s('path', { fill: 'none', stroke: i % 2 ? '#fff6b0' : GOLD, 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0 }); fx.append(p); sparks.push(p); }

  function render(now) {
    const y2 = sy(2);
    const tipY = y2 - fw * 0.24 - 40 * st.lift;
    const w = fw * (1 + 0.06 * st.lift);
    const K = { x: st.x + 46, y: -220 };
    const d = `M${pt(K.x, K.y)} L${pt(st.x, tipY)}`;
    L.set(d, { width: w, hiD: `M${pt(lerp(K.x, st.x, 0.3), lerp(K.y, tipY, 0.3))} L${pt(st.x, tipY)}` });
    sh.setAttribute('d', d); sh.setAttribute('stroke-width', r1(w));
    sh.setAttribute('transform', `translate(${r1(14 + 26 * st.lift)} ${r1(14 + 34 * st.lift)})`);
    sh.setAttribute('opacity', r1(0.42 - 0.16 * st.lift));
    const dx = st.x - K.x, dy = tipY - K.y, l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l, px = -uy, py = ux;
    const at = (t) => [lerp(K.x, st.x, t), lerp(K.y, tipY, t)];
    const c1 = at(0.66), c2 = at(0.84);
    crease.setAttribute('d', `M${pt(c1[0] - px * w * 0.24, c1[1] - py * w * 0.24)} Q${pt(c1[0] + ux * 8, c1[1] + uy * 8)} ${pt(c1[0] + px * w * 0.24, c1[1] + py * w * 0.24)}`);
    crease2.setAttribute('d', `M${pt(c2[0] - px * w * 0.18, c2[1] - py * w * 0.18)} Q${pt(c2[0] + ux * 6, c2[1] + uy * 6)} ${pt(c2[0] + px * w * 0.18, c2[1] + py * w * 0.18)}`);
    const nx = st.x - ux * w * 0.1, ny = tipY - uy * w * 0.1;
    nail.setAttribute('d', nailShape(w * 0.27, w * 0.32));
    nail.setAttribute('transform', `translate(${pt(nx, ny)}) rotate(${r1(alongDeg(ux, uy))})`);
    nailHi.setAttribute('d', `M${pt(nx - w * 0.14, ny - w * 0.12)} L${pt(nx - w * 0.14, ny + w * 0.02)}`);
    const bp = at(0.5);
    badge.setAttribute('transform', `translate(${pt(bp[0], bp[1])})`);
    // касание: короткая «волна» от кончика в момент нажима, потом тонкий след
    const pressed = st.lift < 0.12;
    if (pressed && !st.pressed) st.pressT = now;
    st.pressed = pressed;
    const rk = clamp01((now - (st.pressT ?? -1e9)) / 650);
    set(ring, { cx: st.x, cy: y2, r: w * (0.34 + 0.32 * rk), opacity: pressed ? 0.25 + 0.6 * (1 - rk) : 0, 'stroke-width': r1(10 - 5 * rk) });

    // струна 2 звучит от полоски вправо; остальные стоят
    const amp = vibAmp(st.vib, now);
    const buzz = st.kind === 'buzz';
    strings[2].draw(wires[1] + 11, amp, now, { jag: buzz ? amp * 0.9 : 0, glowK: st.kind === 'ring' ? 1.4 : 0.4 });
    for (const n of [1, 3, 4]) strings[n].draw(0, 0, now);
    // искры дребезга у полоски
    sparks.forEach((p, i) => {
      if (!buzz || amp < 1.5) { p.setAttribute('opacity', 0); return; }
      const a = (i / sparks.length) * Math.PI * 2 + Math.random() * 0.6, r0 = 18, r1x = 34 + Math.random() * 30;
      const x0 = wires[1] + Math.cos(a) * r0, y0 = y2 + Math.sin(a) * r0, mx = wires[1] + Math.cos(a + 0.3) * (r0 + r1x) * 0.6, my = y2 + Math.sin(a + 0.3) * (r0 + r1x) * 0.6;
      p.setAttribute('d', `M${pt(x0, y0)} L${pt(mx, my)} L${pt(wires[1] + Math.cos(a) * (r0 + r1x), y2 + Math.sin(a) * (r0 + r1x))}`);
      p.setAttribute('opacity', r1(Math.min(1, amp / 6) * (Math.random() > 0.25 ? 1 : 0)));
    });
    // полоска поблёскивает, когда о ней говорят
    const sa = (now - st.shineT) / 1000;
    wireEls[1].setAttribute('opacity', r1(sa >= 0 && sa < 2.4 ? 0.55 * Math.abs(Math.sin(sa * 4)) : 0));
    tagL.setAttribute('opacity', r1(st.tagK));
    zone.setAttribute('opacity', r1(st.zoneK * (0.22 + 0.08 * Math.sin(now / 160))));
    for (const m of st.marks) {
      if (!m.el) { m.el = markBadge(m.kind, 32); marksL.append(m.el); }
      const k = clamp01((now - m.born) / 320);
      m.el.setAttribute('transform', `translate(${r1(m.x)} ${r1((sy(3) + sy(4)) / 2)}) scale(${lerp(0.3, 1, back(k)).toFixed(3)})`);
      m.el.setAttribute('opacity', r1(Math.min(1, k * 2)));
    }
  }
  return { st, render, wires, sy };
}

// ---------------------------------------------------------------------------------------------------------------- режиссура

const BUILD = { rule: buildRule, shape: buildShape, spot: buildSpot };

async function directRule(v, run, def) {
  const { st } = v, f = st.fingers;
  const midi = (fret) => sfToMidi(`${def.string}-${fret}`);
  st.hand.y = -150;
  await run.tween(750, (t) => { st.hand.y = lerp(-150, 0, t); }, easeOut);
  await run.wait(150);
  const landOn = async (k, fret, ms = 360) => {
    await run.tween(ms, (t) => { f[k].lift = 1 - t; }, easeIn);
    f[k].landed = run.now();
    v.light(fret, fingerStyle(k).color, run.now());
    run.sound('ring', midi(fret), (vib) => { st.vib = vib; });
  };
  for (const b of def.beats.filter((x) => x.finger && x.fret)) {
    run.beat(b);
    await landOn(b.finger, b.fret);
    await run.wait(1050);
  }
  run.beat(def.beats.find((b) => b.id === 'stay'));
  st.okAll = run.now();
  await run.wait(1600);
  // контраст: пальцы поднялись, 2-3-4 поджались, палец 1 прыгает по ладам
  await run.tween(380, (t) => { for (const k of [1, 2, 3]) f[k].lift = t; });
  for (const fr of [1, 2, 3]) v.unlight(fr);
  const jump = def.beats.find((b) => b.id === 'jump');
  run.beat(jump);
  await run.tween(420, (t) => { for (const k of [2, 3, 4]) f[k].curl = t; });
  const x0 = f[1].x;
  st.trail = []; st.trailK = 1;
  for (const [i, fret] of jump.frets.entries()) {
    if (i > 0) {
      await run.tween(200, (t) => { f[1].lift = t; }, easeOut);
      v.unlight(jump.frets[i - 1]);
      const from = st.hand.x, to = rulePress(fret) - x0;
      await run.tween(420, (t) => { st.hand.x = lerp(from, to, t); });
    }
    await run.tween(240, (t) => { f[1].lift = 1 - t; }, easeIn);
    f[1].landed = run.now();
    v.light(fret, fingerStyle(1).color, run.now());
    st.trail.push({ x: rulePress(fret), y: RULE.sy(2) - 52 });
    run.sound('ring', midi(fret), (vib) => { st.vib = vib; });
    await run.wait(480);
  }
  await run.wait(500);
  // назад: рука на место, пальцы распрямились
  await run.tween(240, (t) => { f[1].lift = t; }, easeOut);
  v.unlight(3);
  const hx = st.hand.x;
  await run.tween(650, (t) => { st.hand.x = lerp(hx, 0, t); for (const k of [2, 3, 4]) f[k].curl = 1 - t; st.trailK = 1 - t; });
  st.trail = [];
  run.beat(def.beats.find((b) => b.id === 'home'));
  for (const k of [1, 2, 3]) { await landOn(k, k, 230); await run.wait(260); }
  st.okAll = run.now();
  await run.wait(1300);
}

async function directShape(v, run, def) {
  const { st } = v;
  const midi = sfToMidi(`${def.string}-2`);
  const beat = (id) => def.beats.find((b) => b.id === id);
  st.mix = 0; st.lift = 1;
  await run.wait(350);
  run.beat(beat('flat'));
  await run.tween(420, (t) => { st.lift = 1 - t; }, easeIn);
  st.mute = 1;
  run.sound('dull', midi, (vib) => { st.vib = vib; });
  run.say('тук', 330, 250, { color: '#d9dbe8' });
  await run.wait(1500);
  // палец встаёт «домиком»: поднялся, согнулся, опустился кончиком
  run.beat(beat('arch'));
  st.mute = 0;
  await run.tween(760, (t) => { st.mix = t; st.lift = Math.sin(Math.PI * t) * 0.9 + t * 0.5; });
  await run.tween(280, (t) => { st.lift = 0.5 * (1 - t); }, easeIn);
  st.focus = 'arch'; st.focusT = run.now();
  run.sound('ring', midi, (vib) => { st.vib = vib; });
  await run.tween(300, (t) => { st.houseK = t; });
  await run.wait(1300);
  st.houseK = 0;
  run.beat(beat('tip')); st.focus = 'tip'; st.focusT = run.now();
  await run.wait(1700);
  run.beat(beat('thumb')); st.focus = 'thumb'; st.focusT = run.now();
  await run.wait(1900);
  run.beat(beat('nail')); st.focus = null;
  await run.tween(420, (t) => { st.lensK = t; }, linear);
  await run.wait(1900);
  run.beat(beat('done'));
  run.sound('ring', midi, (vib) => { st.vib = vib; });
  st.focus = 'arch'; st.focusT = run.now();
  await run.wait(1400);
}

async function directSpot(v, run, def) {
  const { st } = v;
  const midi = sfToMidi(`${def.string}-1`);
  st.x = SPOT.pos.hover; st.lift = 1;
  st.shineT = run.now();
  await run.tween(400, (t) => { st.tagK = t; });
  await run.wait(1500);
  await run.tween(300, (t) => { st.tagK = 1 - t; });
  for (const [i, b] of def.beats.entries()) {
    run.beat(b);
    const from = st.x, to = SPOT.pos[b.pos];
    if (i > 0) await run.tween(200, (t) => { st.lift = t; }, easeOut);
    await run.tween(480, (t) => { st.x = lerp(from, to, t); });
    await run.tween(260, (t) => { st.lift = 1 - t; }, easeIn);
    st.kind = b.sound;
    run.sound(b.sound, midi, (vib) => { st.vib = vib; });
    const y = v.sy(2) - 86;
    run.say(b.say, 1010, y, { color: b.sound === 'ring' ? GOLD : b.sound === 'buzz' ? '#ffe45c' : '#d9dbe8', shake: b.sound === 'buzz' });
    if (b.sound === 'ring') run.notes(1110, v.sy(2) - 40, midiToName(midi).color);
    if (b.mark) st.marks.push({ kind: b.mark, x: to, born: run.now() });
    await run.wait(b.sound === 'dull' ? 1500 : 1800);
  }
  await run.tween(420, (t) => { st.zoneK = t; });
  await run.wait(1100);
}

const DIRECT = { rule: directRule, shape: directShape, spot: directSpot };

// ---------------------------------------------------------------------------------------------------------------- сцена

/** Громкость музыки, как у синтезатора (main.js, applyVolume): в ?silent=1 — тишина. */
function musicGain(app) {
  if (app?.silent) return 0;
  return 2.0 * (app?.progress?.get?.()?.settings?.musicVolume ?? 1);
}

/**
 * createPressScene(el, {app, onEvent}) → {play(sceneId) → Promise, stop(), destroy()}.
 * play рисует сцену заново и проигрывает её до конца (промис резолвится и после stop()); неизвестная сцена — ошибка.
 * onEvent({type:'beat', scene, beat} | {type:'sound', kind, midi}) — для позы Аккордия и проверок.
 * el.dataset.scene — какая сцена, el.dataset.state — playing | done | stopped.
 */
export function createPressScene(el, { app = null, onEvent = null } = {}) {
  const id = `prs${++sceneUid}`;
  const svg = s('svg', { class: 'pr-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Как прижимать струну' });
  el.replaceChildren(svg);
  let view = null, cap = null, words = null, notes = null, playId = 0, bus = null;
  const live = new Set();
  const clock = makeClock((now) => { view?.render(now); cap?.render(now); words?.render(now); notes?.render(now); });

  function out() {
    const a = app?.audio;
    if (!a?.ctx?.createGain || !a.master) return null;
    if (!bus) { bus = a.ctx.createGain(); bus.gain.value = musicGain(app); bus.connect(a.master); }
    return bus;
  }
  function silence() { for (const h of live) h.stop(); live.clear(); }

  function build(def) {
    const defs = s('defs');
    defs.append(s('clipPath', { id: `${id}-panel` }, s('rect', { x: 6, y: 6, width: W - 12, height: H - 12, rx: 34 })));
    const root = s('g', { 'clip-path': `url(#${id}-panel)` });
    svg.replaceChildren(defs,
      s('rect', { x: 6, y: 6, width: W - 12, height: H - 12, rx: 34, fill: 'rgba(8,12,44,.9)' }),
      root,
      s('rect', { x: 6, y: 6, width: W - 12, height: H - 12, rx: 34, fill: 'none', stroke: 'rgba(126,240,217,.4)', 'stroke-width': 3 }));
    view = BUILD[def.id](root, defs, id);
    const fx = s('g', { class: 'pr-top' });
    svg.append(fx);
    cap = makeCaption(fx); words = makeWords(fx); notes = makeNotes(fx);
    svg.setAttribute('data-view', def.view);
  }

  async function play(sceneId) {
    const def = PRESS_SCENES.find((x) => x.id === sceneId);
    if (!def) throw new Error(`Нет сцены «${sceneId}»`);
    stop();
    const my = ++playId;
    el.dataset.scene = sceneId; el.dataset.state = 'playing';
    build(def);
    view.render(clock.now());
    const run = {
      now: clock.now,
      tween: clock.tween,
      wait: (ms) => clock.tween(ms, () => {}, linear),
      beat(b) {
        cap.set(b.text, b.mark, clock.now());
        onEvent?.({ type: 'beat', scene: sceneId, beat: b });
      },
      /** Звук в момент касания: вид звука задаёт и размах вибрации струны (onVib получает её описание). */
      sound(kind, midi, onVib) {
        const now = clock.now();
        onVib?.({ t0: now, ...VIB[kind] });
        clock.keepUntil(now + VIB[kind].tau * 5000 + 400);
        onEvent?.({ type: 'sound', kind, midi });
        const a = app?.audio, node = out();
        if (!node) return;
        try {
          const t = a.ctx.currentTime + 0.01;
          live.add(playFretSound(a.ctx, node, kind, midi, t));
          a.playlog?.note?.(midiToFreq(midi), t, kind === 'dull' ? 0.16 : 1.2);
        } catch (e) { console.warn('press: звук', e); }
      },
      say(str, x, y, o) { if (str) { words.pop(str, x, y, clock.now(), o); clock.keepUntil(clock.now() + 2000); } },
      notes(x, y, color) { notes.burst(x, y, color, clock.now()); clock.keepUntil(clock.now() + 2000); },
    };
    try {
      await DIRECT[sceneId](view, run, def);
    } catch (e) {
      if (e !== STOP) throw e;
      return;
    }
    if (my === playId) el.dataset.state = 'done';
  }

  function stop() {
    playId++;
    clock.stop();
    silence();
    if (el.dataset.state === 'playing') el.dataset.state = 'stopped';
  }

  return {
    play,
    stop,
    destroy() {
      stop();
      clock.destroy();
      try { bus?.disconnect(); } catch { /* уже отключён */ }
      bus = null;
      svg.remove();
    },
  };
}
