// Пульт упражнения: порядок струн, счётчик-«топливо», гриф, анимация приёма.
import { OPEN_STRINGS, stringColor } from '../../core/notes.js';
import { ANIMALS, STRING_NAMES, RIGHT_FINGERS, fingerForString } from './geometry.js';
import { renderFretboard } from './fretboard.js';
import { createTechnique } from './technique.js';
import { inkOn } from './svg.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CAPTION = {
  p: 'Лягушка прыгает на струну, толкает её вниз и садится на «кочку»',
  i: 'Пальчик просыпается, дёргает струну к ладони и возвращается',
};

export function createExerciseView(el, { targets, count, finger = 'p', labels = 'numbers' }) {
  const multi = targets.length > 1;
  const total = targets.length * count;
  const root = h('div', 'ex');
  const sFinger = s => (finger.length === 1 ? finger : (finger.includes(fingerForString(s)) ? fingerForString(s) : finger[0]));

  // --- верх: порядок + счётчик
  const top = h('div', 'ex-top');
  const order = h('div', 'ex-order');
  const chips = targets.map((st, i) => {
    const c = h('div', 'ex-chip');
    c.style.setProperty('--c', stringColor(st));
    c.style.setProperty('--ink', inkOn(stringColor(st)));
    c.append(h('div', 'ex-chip-n', labels === 'animals' ? ANIMALS[st].emoji : st));
    order.append(c);
    if (i < targets.length - 1) order.append(h('div', 'ex-arrow', '→'));
    return c;
  });
  const round = h('div', 'ex-round');
  order.append(round);

  const counter = h('div', 'ex-counter');
  const num = h('div', 'ex-num');
  const mode = h('div', 'ex-mode', '');
  const fuel = h('div', 'ex-fuel');
  const fuelBar = h('div', 'ex-fuel-bar');
  const rocket = h('div', 'ex-rocket', '🚀');
  fuel.append(fuelBar, rocket);
  counter.append(num, mode, fuel);
  top.append(order, counter);

  // --- середина: гриф + анимация
  const main = h('div', 'ex-main');
  const fbHost = h('div', 'ex-fb');
  const techBox = h('div', 'ex-tech');
  const techHost = h('div', 'ex-tech-svg');
  const cap = h('div', 'ex-cap', CAPTION[finger === 'p' ? 'p' : 'i']);
  techBox.append(techHost, cap);
  main.append(fbHost, techBox);
  root.append(top, main);
  el.replaceChildren(root);

  const fb = renderFretboard(fbHost, { frets: 5, labels });
  const tech = createTechnique(techHost, { finger });

  // --- состояние
  let done = 0, curIdx = -1, curString = null, together = false, expecting = null;
  let demoToken = 0, loopTimer = 0, destroyed = false;

  function chipFor(string) {
    if (!multi) return 0;
    const guess = done % targets.length;
    return targets[guess] === string ? guess : Math.max(0, targets.indexOf(string));
  }
  function highlight(string, idx = chipFor(string)) {
    chips.forEach((c, i) => c.classList.toggle('on', string != null && i === idx));
    curIdx = idx; curString = string;
    if (string == null) { fb.setTarget(null); tech.idle(); return; }
    fb.setTarget({ string, finger: sFinger(string) });
  }
  function setMode(kind) {
    root.dataset.mode = kind ?? '';
    mode.textContent = { demo: 'Смотри 👀', together: 'Вместе 🤝', you: 'Твой ход 🎸' }[kind] ?? '';
  }
  function stopLoop() { clearInterval(loopTimer); loopTimer = 0; }

  function setProgress(d, t = total) {
    done = d;
    num.textContent = `${d} из ${t}`;
    fuelBar.style.width = `${Math.max(0, Math.min(100, (d / t) * 100))}%`;
    rocket.style.left = `${Math.max(0, Math.min(100, (d / t) * 100))}%`;
    if (multi) round.textContent = `круг ${Math.min(Math.floor(d / targets.length) + 1, count)} из ${count}`;
    else round.textContent = `${count} раз`;
    chips.forEach(c => c.classList.toggle('done', multi && d > 0 && false));
    if (expecting != null) highlight(expecting);
  }

  function expect(string) {
    demoToken++;
    stopLoop();
    expecting = string;
    if (string == null) { highlight(null); setMode(null); return; }
    setMode(together ? 'together' : 'you');
    highlight(string);
    tech.setString(string);
    tech.play(string);
    if (!together) loopTimer = setInterval(() => { if (!destroyed) tech.play(string); }, 3200);
  }

  function feedback(kind, string) {
    fb.pluck(string, kind);
    const i = kind === 'hit' ? curIdx : targets.indexOf(string);
    const c = chips[i];
    if (c) {
      c.classList.remove('hit', 'wrong'); void c.offsetWidth; c.classList.add(kind);
      setTimeout(() => c.classList.remove('hit', 'wrong'), 800);
    }
  }

  async function demo({ tempo = 60, pluck, ctx, rounds } = {}) {
    const token = ++demoToken;
    stopLoop();
    const R = rounds ?? Math.max(1, Math.ceil(4 / targets.length));
    const seq = [];
    for (let r = 0; r < R; r++) targets.forEach((st, i) => seq.push([st, i]));
    const dt = 60 / tempo;
    setMode('demo');
    const t0 = performance.now() + 450;
    const base = (ctx?.currentTime ?? 0) + 0.45;
    seq.forEach(([st], i) => pluck?.(OPEN_STRINGS[st - 1].midi, base + i * dt));
    for (let i = 0; i < seq.length; i++) {
      const wait = t0 + i * dt * 1000 - performance.now();
      if (wait > 0) await sleep(wait);
      if (token !== demoToken || destroyed) return;
      const [st, ci] = seq[i];
      highlight(st, ci);
      fb.pluck(st, 'demo');
      tech.play(st);
    }
    await sleep(Math.min(900, dt * 1000));
    if (token !== demoToken || destroyed) return;
    setMode(null);
    if (expecting != null) expect(expecting); else highlight(null);
  }

  setProgress(0);
  setMode(null);
  return {
    setProgress, expect, feedback, demo,
    together(on) { together = !!on; if (expecting != null) { setMode(together ? 'together' : 'you'); stopLoop(); if (!together) loopTimer = setInterval(() => tech.play(expecting), 3200); } },
    destroy() { destroyed = true; demoToken++; stopLoop(); tech.destroy(); fb.destroy(); root.remove(); },
  };
}
