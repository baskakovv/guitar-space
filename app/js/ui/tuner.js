// Тюнер: крупная стрелка центов, «Подтяни ↑» / «Ослабь ↓», зелёный ±20 (держится до ±28, 0,7 с), стрелка по медиане замеров. Используется шагом tune и экраном «Тюнер».
import { micEnableButton } from './mic-enable.js';
import { h, registerScreen, showScreen } from './screens.js';
import { s, inkOn } from './visuals/svg.js';
import { OPEN_STRINGS, stringColor } from '../core/notes.js';
import { ANIMALS, STRING_NAMES } from './visuals/geometry.js';
import { createTuneLogic } from '../steps/tune-logic.js';
import { voiceTalking, micOk, muteFor } from '../steps/mic-util.js';

const ORD = { 1: 'Первая', 2: 'Вторая', 3: 'Третья', 4: 'Четвёртая', 5: 'Пятая', 6: 'Шестая' };
const CX = 300, CY = 285, R = 235, MAX_DEG = 70, SPAN = 50;
const COL = { ok: '#3ddc84', mid: '#ffd60a', bad: '#ff5a5a', idle: '#8d96c9' };
const pt = (deg, r) => [CX + r * Math.sin((deg * Math.PI) / 180), CY - r * Math.cos((deg * Math.PI) / 180)];
const arc = (a, b, r) => { const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r); return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
const colorOf = (a) => (a <= 10 ? COL.ok : a <= 30 ? COL.mid : COL.bad);

/**
 * createTuner(el, {strings, mic, onEvent, dadButton, onDone}) → {destroy(), logic, select(string), skip()}
 * mic — объект с on('note', fn). onEvent({kind:'low'|'high'|'ok'|'other'|'advance'|'done', string}) — для реплик Аккордия.
 * dadButton — показать «Папа настроил ✓» (skip). onDone — все струны пройдены (или skip).
 * isTalking() — true, пока говорит Аккордий: его голос не должен читаться как звук струны (микрофон без эхоподавления).
 */
/** Лёгкий звоночек «струна принята»: два высоких колокольчика; микрофон на это время глушим, чтобы звон не сошёл за струну. */
export function tunerDing(app) {
  const a = app?.audio; if (!a?.synth || !a.ctx) return;
  try { muteFor(app, 700); } catch { /* без микрофона — просто звон */ }
  const t = a.ctx.currentTime + 0.02;
  a.synth.bell(88, t, { gain: 0.16, dur: 0.55 });
  a.synth.bell(95, t + 0.1, { gain: 0.13, dur: 0.6 });
}

export function createTuner(el, { strings, mic, onEvent, dadButton = false, onDone, holdMs = 700, isTalking, ding }) {
  // папа: «настройка замучала, очень чувствительно» — зелёная ±20 центов (держится до ±28), держать 0,7 с
  const logic = createTuneLogic({ strings, holdMs, okCents: 20, keepCents: 28 });
  const root = h('div', { class: 'tn' });
  const label = h('div', { class: 'tn-label' });
  const hint = h('div', { class: 'tn-hint' }, 'Играй струну');
  const cents = h('div', { class: 'tn-cents' });

  // стрелочный прибор
  const zones = [[-70, -42, COL.bad], [-42, -14, COL.mid], [-14, 14, COL.ok], [14, 42, COL.mid], [42, 70, COL.bad]]
    .map(([a, b, c]) => s('path', { d: arc(a, b, R), stroke: c, 'stroke-width': 40, fill: 'none', 'stroke-linecap': 'butt', opacity: 0.45, class: 'tn-zone' }));
  const ticks = [-50, -25, 0, 25, 50].map((c) => {
    const d = (c / SPAN) * MAX_DEG;
    const [x0, y0] = pt(d, R - 30), [x1, y1] = pt(d, R + 30);
    return s('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: '#0b1030', 'stroke-width': c === 0 ? 8 : 4, opacity: 0.8 });
  });
  const needle = s('g', { class: 'tn-needle' },
    s('line', { x1: CX, y1: CY, x2: CX, y2: CY - R - 24, stroke: '#fff', 'stroke-width': 12, 'stroke-linecap': 'round' }),
    s('circle', { cx: CX, cy: CY, r: 24, fill: '#fff' }));
  const gauge = s('svg', { viewBox: '0 20 600 300', class: 'tn-gauge', role: 'img', 'aria-label': 'Стрелка настройки' },
    ...zones, ...ticks,
    s('text', { x: 92, y: 306, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 800, fill: '#fff', text: 'Подтяни ↑' }),
    s('text', { x: 508, y: 306, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 800, fill: '#fff', text: 'Ослабь ↓' }),
    needle);

  // значки струн
  const chipEls = strings.map((st) => {
    const c = h('button', { class: 'tn-chip', 'aria-label': `Струна ${st}`, onclick: () => select(st) },
      h('span', { class: 'tn-chip-n' }, String(st)), h('span', { class: 'tn-chip-a' }, ANIMALS[st].emoji));
    c.style.setProperty('--c', stringColor(st));
    c.style.setProperty('--chip-ink', inkOn(stringColor(st)));
    return c;
  });
  const dadBtn = dadButton ? h('button', { class: 'btn btn-ghost tn-dad', onclick: () => skip() }, 'Папа настроил ✓') : null;
  root.append(h('div', { class: 'tn-gwrap' }, gauge), h('div', { class: 'tn-side' }, label, hint, cents, h('div', { class: 'tn-chips' }, chipEls), dadBtn));
  el.append(root);

  const doneSet = new Set();
  let dead = false, quietTimer = 0, doneFired = false, lastState = null, since = 0;

  function paintLabel() {
    const cur = logic.current();
    chipEls.forEach((c, i) => {
      c.classList.toggle('on', strings[i] === cur);
      c.classList.toggle('done', doneSet.has(strings[i]));
    });
    if (cur == null) { label.textContent = 'Все струны настроены!'; label.style.setProperty('--c', COL.ok); return; }
    label.replaceChildren(`${ORD[cur]} струна`, h('span', { class: 'tn-label-sub' }, `${STRING_NAMES[cur]} ${ANIMALS[cur].emoji}`));
    label.style.setProperty('--c', stringColor(cur));
  }
  function setNeedle(c, state) {
    const clamped = Math.max(-SPAN, Math.min(SPAN, c));
    needle.style.transform = `rotate(${(clamped / SPAN) * MAX_DEG}deg)`;
    const col = state === 'idle' ? COL.idle : colorOf(Math.abs(c));
    root.dataset.state = state === 'idle' ? 'idle' : Math.abs(c) <= 10 ? 'ok' : Math.abs(c) <= 30 ? 'mid' : 'bad';
    hint.style.color = col;
    return col;
  }
  function idle() {
    setNeedle(0, 'idle');
    chipEls.forEach((c) => c.classList.remove('live'));
    hint.textContent = logic.isDone() ? '' : 'Играй струну';
    cents.textContent = '';
  }
  function fire(kind, string) { try { onEvent?.({ kind, string }); } catch (e) { console.warn(e); } }
  function doneNow() {
    if (doneFired) return;
    doneFired = true;
    hint.textContent = '🎉';
    cents.textContent = '';
    setNeedle(0, 'idle');
    fire('done', null);
    onDone?.();
  }
  function select(st) { logic.select(st); doneFired = false; doneSet.delete(st); lastState = null; paintLabel(); idle(); }
  function skip() { logic.skip(); strings.forEach((x) => doneSet.add(x)); paintLabel(); doneNow(); }

  const off = mic.on('note', (ev) => {
    if (dead || !(ev.freq > 0)) return;
    if (isTalking?.()) { logic.resetHold(); return; }
    const wasCur = logic.current();
    const r = logic.feed({ freq: ev.freq, tMs: ev.tMs ?? performance.now() });
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => { if (!dead) idle(); }, 3200);
    const liveSt = r.free ? r.string : r.prev; // стрелка живая и для «все готовы», и для уже настроенной струны
    const quiet = r.state === 'other';
    const col = setNeedle(quiet ? 0 : r.cents, quiet ? 'idle' : 'on');
    const c = Math.round(r.cents);
    hint.style.color = col;
    chipEls.forEach((el2, i) => el2.classList.toggle('live', liveSt != null && strings[i] === liveSt));
    if (liveSt != null) { // «2-я струна си: подтяни ↑» — без реплик Аккордия, отсчёт текущей струны не трогаем
      const who = `${liveSt}-я струна ${STRING_NAMES[liveSt]}`;
      if (r.state === 'ok') { hint.textContent = `${who}: зелёный!`; cents.textContent = ''; }
      else if (r.state === 'low') { hint.textContent = `${who}: подтяни ↑`; cents.textContent = `${c} центов`; }
      else { hint.textContent = `${who}: ослабь ↓`; cents.textContent = `+${c} центов`; }
      return;
    }
    if (r.state === 'ok') { hint.textContent = 'Зелёный! Держи'; cents.textContent = ''; }
    else if (r.state === 'low') { hint.textContent = 'Подтяни ↑'; cents.textContent = `${c} центов`; }
    else if (r.state === 'high') { hint.textContent = 'Ослабь ↓'; cents.textContent = `+${c} центов`; }
    else { hint.textContent = 'Это другая струна'; hint.style.color = COL.mid; cents.textContent = ''; }
    const now = performance.now();
    if (r.state !== lastState || (now - since > 6000 && r.state !== 'ok')) { lastState = r.state; since = now; fire(r.state, r.string); }
    if (wasCur != null && logic.current() !== wasCur) { // держали зелёную зону достаточно долго
      doneSet.add(wasCur);
      try { ding?.(); } catch { /* звук не обязателен */ }
      fire('advance', wasCur);
      lastState = null;
      paintLabel();
      if (logic.isDone()) doneNow(); else idle();
    }
  });

  paintLabel();
  idle();
  return {
    logic, select, skip, side: root.querySelector?.('.tn-side') ?? null,
    destroy() { dead = true; clearTimeout(quietTimer); off?.(); root.remove(); },
  };
}

// ---------- экран «Тюнер» (из home): все шесть струн, без завершения ----------
let current = null;
function tunerScreen(el, params, app) {
  const common = app.content.common;
  app.akkordiy.pose('guitar');
  const noMicHint = !micOk(app); // микрофона нет: стрелка не двинется, говорим об этом прямо и ведём в проверку звука
  el.append(h('div', { class: 'topbar' },
    h('button', { class: 'btn btn-ghost', onclick: () => showScreen('home') }, '◀ Домой'),
    h('h1', { class: 'screen-title' }, '🎸 Тюнер'),
    noMicHint ? h('div', { class: 'tn-nomic-bar' }, h('span', { class: 'tn-nomic-cap' }, 'Микрофон выключен'),
      micEnableButton(app, { onOk: () => el.querySelector('.tn-nomic-cap')?.remove() }),
      app.aecOn === false ? null : h('button', { class: 'btn btn-teal tn-nomic-btn', onclick: () => showScreen('soundcheck') }, '🔊 Проверка звука')) : null));
  const box = h('div', { class: 'tn-screen' });
  el.append(box);
  if (app.dev) app.mic.start?.();
  let lastSay = -1e9;
  const say = (l) => { const now = performance.now(); if (now - lastSay > 8000) { lastSay = now; app.akkordiy.say(l); } };
  current = createTuner(box, {
    strings: [6, 5, 4, 3, 2, 1], mic: app.mic, isTalking: () => voiceTalking(app), ding: () => tunerDing(app),
    onEvent: ({ kind }) => {
      if (kind === 'low') say(common.tuneUp);
      else if (kind === 'high') say(common.tuneDown);
      else if (kind === 'other') say(common.tuner.other);
      else if (kind === 'advance') say(common.tuned[Math.floor(Math.random() * common.tuned.length)]);
      else if (kind === 'done') say(common.tuner.done);
    },
  });
  app.akkordiy.say(noMicHint ? common.tunerNoMic : common.tuner.start);
}
export function registerTuner() {
  registerScreen('tuner', { mount: tunerScreen, unmount() { current?.destroy(); current = null; } });
}
