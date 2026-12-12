// Пульт упражнения: порядок струн, счётчик-«топливо», карточка «Что делать», гриф, дорожка, анимация приёма.
import { OPEN_STRINGS, stringColor } from '../../core/notes.js';
import { ANIMALS, fingerFor, fingersUsed, sequenceToEvents, demoSequence, fitScale } from './geometry.js';
import { renderFretboard } from './fretboard.js';
import { createLane } from './lane.js';
import { createTechnique, techniqueMs } from './technique.js';
import { createFingerLegend } from './finger-legend.js';
import { fingerStyle } from './finger-style.js';
import { inkOn } from './svg.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const DEFAULT_STEPS = {
  p: [{ icon: '🐸', text: 'Большой палец на струну', short: 'Большой на струну' }, { icon: '👇', text: 'Толкни струну к полу', short: 'Толкни к полу' }, { icon: '✋', text: 'Остановись на соседней струне', short: 'Стоп на соседней' }],
  fingers: [{ icon: '☝️', text: 'Кончик пальца на струну', short: 'Кончик на струну' }, { icon: '✋', text: 'Дёрни к ладошке', short: 'Дёрни к ладошке' }, { icon: '🔁', text: 'Палец снова на струну', short: 'Снова на струну' }],
};

/**
 * createExerciseView(el, {targets, count, finger, labels}) →
 *  {setProgress(done,total), expect(string|null), feedback(kind, string),
 *   demo({tempo, pluck?, ctx?, rounds?}), together(on), setInstruction(text, steps:[{icon,text,short?}]), destroy()}
 * Опции: legend (по умолчанию true; настройка папы settings.fingerLegend) — полоска «Пальцы» p i m a с цветом и именем,
 * onExplain(key) — нажатие на палец в легенде (Task 13d), onStepTap(step, index) — нажатие на шаг карточки «Что делать»;
 * showStep(i) показывает движение только этого шага (медленно), compact — см. ниже.
 * Опция compact (по умолчанию matchMedia('(max-height:700px)')) — режим для сцены плеера 1024×510.
 * demo(): играет целые круги targets, минимум 4 ноты (у одной струны — 4 щипка); rounds — явное число кругов.
 * Звук только если даны и pluck, и ctx (без ctx звук не планируется).
 */
const loopMs = () => techniqueMs() + 2200; // приём + пауза между повторами (обычно 3400 мс)
const SLOW_STEP = 3.5; // показ одного шага карточки в 3,5 раза медленнее обычного приёма

export function createExerciseView(el, { targets, count, finger = 'p', labels = 'numbers', compact, legend: showLegend = true, onExplain, onStepTap }) {
  compact ??= typeof matchMedia === 'function' && matchMedia('(max-height:700px)').matches;
  const multi = targets.length > 1;
  const total = targets.length * count;
  const root = h('div', compact ? 'ex ex-compact' : 'ex');
  if ((el.getBoundingClientRect?.().width || globalThis.innerWidth || 0) >= 1200) root.classList.add('ex-wide');
  // палец каждой цели круга; finger — код ('p', 'ima'…) или карта по струнам {3:'p', 1:'im'}
  let allFingers = fingerFor(finger, targets, count);   // по нотам всего упражнения: im чередуется через круги
  const used = fingersUsed(finger, targets, count);
  const mapMode = typeof finger === 'object';
  const fingerAt = abs => allFingers[abs % allFingers.length] ?? allFingers[0];
  const groupOf = f => (f === 'p' ? 'p' : 'fingers');

  // --- верх: порядок + счётчик
  const top = h('div', 'ex-top');
  const order = h('div', 'ex-order');
  const chips = targets.map((st, i) => {
    const c = h('div', 'ex-chip');
    c.style.setProperty('--c', stringColor(st));
    c.style.setProperty('--ink', inkOn(stringColor(st)));
    c.append(h('div', 'ex-chip-glow'), h('div', 'ex-chip-n', labels === 'animals' ? ANIMALS[st].emoji : st));
    if (mapMode || used.length > 1) {   // у каждой цели свой палец: буква на кружке
      c.append(h('div', 'ex-chip-f', allFingers[i]));
    }
    order.append(c);
    if (i < targets.length - 1) order.append(h('div', 'ex-arrow', '→'));
    return c;
  });
  const round = h('div', 'ex-round');
  const mode = h('div', 'ex-mode', '');
  order.append(round);
  const counter = h('div', 'ex-counter');
  const num = h('div', 'ex-num');
  const fuel = h('div', 'ex-fuel');
  const fuelBar = h('div', 'ex-fuel-bar');
  const rocket = h('div', 'ex-rocket', '🚀');
  fuel.append(fuelBar, rocket);
  counter.append(num, fuel);
  top.append(order, counter);

  // --- середина: слева гриф и дорожка, справа «Что делать» и приём
  const main = h('div', 'ex-main');
  const left = h('div', 'ex-left');
  const fbHost = h('div', 'ex-fb');
  const laneHost = h('div', 'ex-lane');
  left.append(fbHost, laneHost);
  const right = h('div', 'ex-right');
  const card = h('div', 'ex-card');
  const cardText = h('div', 'ex-card-text');
  const stepsEl = h('div', 'ex-steps');
  card.append(cardText, stepsEl);
  const techBox = h('div', 'ex-tech');
  const techHost = h('div', 'ex-tech-svg');
  techBox.append(techHost);
  right.append(card, techBox);
  main.append(left, right);
  // легенда пальцев: своя строка между порядком и грифом (не перекрывает дорожку и кружки)
  let legendComp = null;
  const legendRow = h('div', 'ex-legend-row');
  if (showLegend) { legendComp = createFingerLegend(legendRow, { onExplain, active: used }); legendRow.append(mode); }
  root.append(top, ...(showLegend ? [legendRow] : []), main);
  el.replaceChildren(root);

  const fb = renderFretboard(fbHost, { frets: 5, labels, compact, namePill: !showLegend });
  if (!showLegend) fbHost.append(mode);
  // приём: у карты — по одному персонажу на палец (лягушка для p, пальчик для i/m/a), меняем, когда цель сменила палец
  let tech = createTechnique(techHost, { finger: mapMode ? allFingers[0] : finger });
  let techFinger = mapMode ? allFingers[0] : null;
  let curFinger = mapMode ? allFingers[0] : (finger === 'p' ? 'p' : finger);
  const rows = [...new Set(targets)].sort((a, b) => a - b);
  const laneLabels = labels === 'animals' ? 'animals' : labels === 'numbers' ? 'string' : 'notes';
  const events = sequenceToEvents(targets, count);
  const lane = createLane(laneHost, { events, beatsPerBar: multi ? targets.length : 4, countInBeats: 0, labels: laneLabels, compact: true, rows, totalBeats: total, syllables: !compact });

  // --- карточка «Что делать»
  // st — массив шагов или {p:[…], fingers:[…]}: тогда карточка показывает шаги пальца текущей цели и переключается вместе с ней
  let activeStep = -1;
  let steps = [], stepSets = null, cardTitle = '', shownGroup = null;
  function paintSteps() {
    stepsEl.replaceChildren(...steps.map((x, i) => {
      const row = h('div', 'ex-step');
      const tx = h('div', 'ex-step-text');
      tx.append(h('span', 'ex-long', x.text), h('span', 'ex-short', x.short ?? x.text));
      row.append(h('div', 'ex-step-n', i + 1), h('div', 'ex-step-icon', x.icon), tx);
      if (onStepTap) { row.setAttribute('role', 'button'); row.setAttribute('tabindex', '0'); row.addEventListener('click', () => onStepTap(x, i)); row.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onStepTap(x, i); } }); }
      return row;
    }));
  }
  function setInstruction(text, st) {
    cardTitle = text || 'Что делать';
    stepSets = st && !Array.isArray(st) ? st : null;
    shownGroup = groupOf(curFinger);
    steps = (stepSets ? stepSets[shownGroup] : st) ?? [];
    cardText.textContent = cardTitle;
    activeStep = -1;
    paintSteps();
  }
  function useFinger(f) {
    if (f === curFinger && shownGroup) return;
    curFinger = f;
    if (mapMode && f !== techFinger) { tech.destroy(); tech = createTechnique(techHost, { finger: f }); techFinger = f; }
    const g = groupOf(f);
    if (stepSets && g !== shownGroup) { shownGroup = g; steps = stepSets[g] ?? []; activeStep = -1; paintSteps(); }
  }
  setInstruction(finger === 'p' ? 'Лягушка-большой' : 'Пальчики-пилоты', mapMode ? { p: DEFAULT_STEPS.p, fingers: DEFAULT_STEPS.fingers } : finger === 'p' ? DEFAULT_STEPS.p : DEFAULT_STEPS.fingers);
  function stepProgress(t) {
    const n = steps.length;
    const idx = t == null || !n ? -1 : Math.min(n - 1, Math.floor(t * n));
    if (idx === activeStep) return;
    activeStep = idx;
    [...stepsEl.children].forEach((c, i) => c.classList.toggle('on', i === idx));
    fb.highlightRest(curFinger === 'p' && idx === 2);
  }
  const play = st => tech.play(st, { onProgress: stepProgress });

  // --- состояние
  let done = 0, curIdx = -1, together = false, expecting = null;
  let demoToken = 0, loopTimer = 0, destroyed = false, demoing = false, laneRaf = 0;
  const timers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); if (!destroyed) fn(); }, ms); timers.add(id); };

  function chipIndex(string) {
    if (!multi) return 0;
    const guess = done % targets.length;
    return targets[guess] === string ? guess : Math.max(0, targets.indexOf(string));
  }
  // буквы на кружках — пальцы текущего круга
  let chipRound = 0;
  function paintChipFingers(r) {
    chipRound = r;
    chips.forEach((c, i) => {
      const f = c.querySelector('.ex-chip-f');
      if (!f) return;
      const letter = fingerAt(r * targets.length + i);
      f.textContent = letter;
      f.style.setProperty('--f', fingerStyle(letter).color);
    });
  }
  if (mapMode || used.length > 1) paintChipFingers(0);
  function paintChips(idx) {
    const pos = idx ?? -1;
    chips.forEach((c, i) => {
      c.classList.toggle('on', i === pos);
      c.classList.toggle('done', multi && pos >= 0 && i < pos);
      c.classList.toggle('next', multi && pos >= 0 && i === pos + 1);
    });
  }
  function highlight(string, idx = chipIndex(string), abs = Math.min(done, total - 1)) {
    curIdx = idx;
    paintChips(string == null ? null : idx);
    if (string == null) { fb.setTarget(null); tech.idle(); stepProgress(null); legendComp?.setActive(null); legendComp?.setPlaying(null); return; }
    const rnd = Math.floor(abs / targets.length);
    if (rnd !== chipRound && (mapMode || used.length > 1)) paintChipFingers(rnd);
    const f = fingerAt(abs);
    useFinger(f);
    legendComp?.setActive(f); legendComp?.setPlaying(f);
    fb.setTarget({ string, finger: f });
  }
  function setMode(kind) {
    root.dataset.mode = kind ?? '';
    const m = { demo: ['👀', 'Смотри'], together: ['🤝', 'Вместе'], you: ['🎸', 'Сам'] }[kind];
    mode.replaceChildren(...(m ? [h('span', 'ex-mode-e', m[0]), h('span', 'ex-mode-t', m[1])] : []));
  }
  function stopLoop() { clearInterval(loopTimer); loopTimer = 0; }
  function markLane() { for (let i = 0; i < total; i++) lane.mark(i, i < done ? 'hit' : null); }

  function setProgress(d, t = total) {
    done = d;
    num.textContent = `${d} из ${t}`;
    const pct = Math.max(0, Math.min(100, (d / t) * 100));
    fuelBar.style.width = `${pct}%`;
    rocket.style.left = `${pct}%`;
    round.textContent = multi ? `круг ${Math.min(Math.floor(d / targets.length) + 1, count)} из ${count}` : `${count} раз`;
    if (!demoing) { markLane(); lane.update(Math.min(d, total - 1) + 0.01); }
    if (expecting != null) highlight(expecting);
  }

  function expect(string) {
    demoToken++; demoing = false; cancelAnimationFrame(laneRaf);
    stopLoop();
    expecting = string;
    markLane(); lane.update(Math.min(done, total - 1) + 0.01);
    if (string == null) { highlight(null); setMode(null); return; }
    setMode(together ? 'together' : 'you');
    highlight(string);
    tech.setString(string);
    play(string);
    if (!together) loopTimer = setInterval(() => { if (!destroyed) play(string); }, loopMs());
  }

  function feedback(kind, string) {
    fb.pluck(string, kind);
    const i = kind === 'hit' ? curIdx : targets.indexOf(string);
    const c = chips[i];
    if (c) {
      c.classList.remove('hit', 'wrong'); void c.offsetWidth; c.classList.add(kind);
      later(() => c.classList.remove('hit', 'wrong'), 800);
    }
    if (kind === 'wrong' && !demoing && done < total) { lane.mark(done, 'wrong'); later(() => { if (!demoing) lane.mark(done, null); }, 700); }
  }

  async function demo({ tempo = 60, pluck, ctx, rounds } = {}) {
    const token = ++demoToken;
    stopLoop(); demoing = true;
    const seq = demoSequence(targets, rounds);
    allFingers = fingerFor(finger, targets, Math.max(count, Math.ceil(seq.length / targets.length)));
    const dt = 60 / tempo;
    setMode('demo');
    for (let i = 0; i < total; i++) lane.mark(i, null);
    const t0 = performance.now() + 450;
    if (pluck && ctx) { const base = ctx.currentTime + 0.45; seq.forEach(([st], i) => pluck(OPEN_STRINGS[st - 1].midi, base + i * dt)); }
    const tickLane = () => {
      if (token !== demoToken || destroyed) return;
      lane.update(Math.max(0, (performance.now() - t0) / (dt * 1000)));
      laneRaf = requestAnimationFrame(tickLane);
    };
    laneRaf = requestAnimationFrame(tickLane);
    for (let i = 0; i < seq.length; i++) {
      const wait = t0 + i * dt * 1000 - performance.now();
      if (wait > 0) await sleep(wait);
      if (token !== demoToken || destroyed) return;
      const [st, ci] = seq[i];
      highlight(st, ci, i);
      fb.pluck(st, 'demo');
      play(st);
    }
    await sleep(Math.min(900, dt * 1000));
    if (token !== demoToken || destroyed) return;
    cancelAnimationFrame(laneRaf); demoing = false;
    setMode(null);
    markLane(); lane.update(Math.min(done, total - 1) + 0.01);
    if (expecting != null) expect(expecting); else highlight(null);
  }

  // страховка: если панель больше хоста (el), уменьшаем её целиком от верхнего края; ничего не обрезается молча
  let lastK = 1;
  const fit = () => {
    if (destroyed) return;
    root.style.transform = ''; root.style.marginBottom = '';
    const cs = getComputedStyle(el);
    const hw = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const hh = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const natural = root.offsetHeight;
    let k = fitScale(root.scrollWidth, natural, hw, hh);
    if (Math.abs(k - lastK) < 0.01) k = lastK;
    lastK = k;
    if (k < 1) {
      root.style.transformOrigin = 'top center';
      root.style.transform = `scale(${k.toFixed(4)})`;
      root.style.marginBottom = `${(natural * (k - 1)).toFixed(1)}px`;
      root.dataset.fit = k.toFixed(3);
    } else delete root.dataset.fit;
  };
  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => fit());
    ro.observe(el); ro.observe(root);
  }
  requestAnimationFrame(fit);

  // Показать движение только одного шага карточки: тот же приём, но медленно и только его кусок (шаг i из n)
  async function showStep(i) {
    if (destroyed || demoing) return;
    const st = expecting ?? targets[0];
    stopLoop();
    highlight(st);
    tech.setString(st);
    const n = steps.length || 3;
    await tech.play(st, { onProgress: stepProgress, dur: techniqueMs() * SLOW_STEP, from: i / n, to: (i + 1) / n });
    if (destroyed || demoing) return;
    if (expecting != null) {
      tech.setString(expecting);
      if (!together) loopTimer = setInterval(() => { if (!destroyed) play(expecting); }, loopMs());
    } else highlight(null);
  }

  setProgress(0);
  setMode(null);
  return {
    setProgress, expect, feedback, demo, setInstruction, fit, showStep,
    together(on) { together = !!on; if (expecting != null) { setMode(together ? 'together' : 'you'); stopLoop(); if (!together) loopTimer = setInterval(() => play(expecting), loopMs()); } },
    destroy() {
      destroyed = true; demoToken++; stopLoop(); cancelAnimationFrame(laneRaf);
      for (const t of timers) clearTimeout(t); timers.clear();
      ro?.disconnect();
      tech.destroy(); fb.destroy(); lane.destroy(); legendComp?.destroy(); root.remove();
    },
  };
}
