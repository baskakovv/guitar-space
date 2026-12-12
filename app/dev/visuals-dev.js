// Витрина «Пульт упражнения». Звук только если в URL нет silent=1.
import { renderFretboard } from '../js/ui/visuals/fretboard.js';
import { createLane } from '../js/ui/visuals/lane.js';
import { createExerciseView } from '../js/ui/visuals/exercise-view.js';
import { sequenceToEvents } from '../js/ui/visuals/geometry.js';
import { createFingerLegend } from '../js/ui/visuals/finger-legend.js';
import { loadSong, timeline } from '../js/core/song.js';

const silent = new URLSearchParams(location.search).has('silent');
const $ = id => document.getElementById(id);
const btn = (host, text, fn) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; host.append(b); return b; };
$('snd').textContent = silent ? 'выкл (silent=1)' : 'вкл';

// звук: AudioContext создаётся лениво, по клику, и никогда при silent=1
let synth = null, actx = null;
async function audio() {
  if (silent) return {};
  if (!actx) {
    const { getAudioContext, unlockAudio } = await import('../js/audio/context.js');
    const { createSynth } = await import('../js/audio/synth.js');
    await unlockAudio();
    actx = getAudioContext();
    synth = createSynth(actx);
  }
  return { ctx: actx, pluck: (m, w) => synth.pluck(m, w) };
}

// ---------- 1. гриф
const fbHost = $('fb-host');
let fb;
const fbState = { labels: 'numbers', target: true, marks: false };
function drawFb() {
  fb?.destroy();
  fb = renderFretboard(fbHost, {
    frets: 5, labels: fbState.labels,
    target: fbState.target ? { string: 6, finger: 'p' } : undefined,
    marks: fbState.marks ? [{ sf: '2-1', finger: 1 }, { sf: '3-2', finger: 2 }] : [],
  });
}
const fbBtns = $('fb-btns');
for (const l of ['numbers', 'names', 'animals', 'notes']) btn(fbBtns, l, () => { fbState.labels = l; drawFb(); });
btn(fbBtns, 'цель 6 + p', () => { fbState.target = !fbState.target; drawFb(); });
btn(fbBtns, 'метки 2-1, 3-2', () => { fbState.marks = !fbState.marks; drawFb(); });
for (let n = 1; n <= 6; n++) btn(fbBtns, `щипок ${n}`, () => fb.pluck(n, 'hit'));
btn(fbBtns, 'неверно 3', () => fb.pluck(3, 'wrong'));
btn(fbBtns, 'demo 5', () => fb.pluck(5, 'demo'));
drawFb();

// ---------- 2. табы
async function song(id) { return loadSong(await (await fetch(`../content/songs/${id}.json`)).json()); }
function lanePlayer(host, sl, playBtn, tl, labels) {
  const lane = createLane(host, { events: tl.events, beatsPerBar: tl.beatsPerBar, countInBeats: tl.countInBeats, labels, totalBeats: tl.totalBeats });
  sl.max = tl.totalBeats; sl.value = 0;
  let raf = 0, t0 = 0, playing = false;
  const set = b => { sl.value = b; lane.update(b); };
  sl.oninput = () => set(Number(sl.value));
  const stop = () => { playing = false; cancelAnimationFrame(raf); playBtn.textContent = '▶ прокрутка'; };
  playBtn.onclick = () => {
    if (playing) return stop();
    playing = true; playBtn.textContent = '⏸ стоп';
    const from = Number(sl.value) >= tl.totalBeats - 0.5 ? 0 : Number(sl.value);
    t0 = performance.now() - from * 1000;   // 60 bpm
    const tick = now => {
      const b = (now - t0) / 1000;
      if (b >= tl.totalBeats) { set(tl.totalBeats); return stop(); }
      set(b);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };
  return lane;
}
const poz = await song('pozyvnye'), elo = await song('elochka');
const tl1 = timeline(poz, 'green'), tl2 = timeline(elo, 'green');
lanePlayer($('lane1'), $('l1slider'), $('l1play'), tl1, 'fret');
const lane2 = lanePlayer($('lane2'), $('l2slider'), $('l2play'), tl2, 'vn');
$('l1info').textContent = 'Позывные, green, метки: лад';
// отметки для витрины
const l2 = $('lane2');
const tl3 = timeline(poz, 'green', { bars: [0, 1] });
createLane($('lane3'), { events: tl3.events, beatsPerBar: tl3.beatsPerBar, countInBeats: tl3.countInBeats, labels: 'fret', totalBeats: tl3.totalBeats, fit: true });
window.__lane2 = lane2;

// ---------- 3. пульт + 4. «в плеере»
const EX = {
  R1: { targets: [6], count: 8, finger: 'p', title: 'R1 · лягушка на 6-й' },
  R2: { targets: [6, 5, 4, 3], count: 4, finger: 'p', title: 'R2 · лесенка 6-5-4-3' },
  R3: { targets: [1, 2, 3], count: 4, finger: 'ima', title: 'R3 · дождик i-m-a' },
  R5: { targets: [3, 1], count: 4, finger: { 3: 'p', 1: 'im' }, title: 'R5 · {3:p, 1:im}' },
  R5: { targets: [3, 1, 3, 1], count: 4, finger: { 3: 'p', 1: 'im' }, title: 'R5 · н-в: {3:p, 1:im}' },
};
const CARD_P = ['Большой палец: лягушка', [{ icon: '🐸', text: 'Большой палец на струну', short: 'Большой на струну' }, { icon: '👇', text: 'Толкни струну к полу', short: 'Толкни к полу' }, { icon: '✋', text: 'Остановись на соседней струне', short: 'Стоп на соседней' }]];
const CARD_I = ['Пальчики-пилоты', [{ icon: '☝️', text: 'Кончик пальца на струну', short: 'Кончик на струну' }, { icon: '✋', text: 'Дёрни к ладошке', short: 'Дёрни к ладошке' }, { icon: '🔁', text: 'Палец снова на струну', short: 'Снова на струну' }]];
const ctrls = [];

/** Монтирует пульт в host; возвращает контроллер с кнопками. */
function mountExercise(host, btnHost, pickHost, key, opts = {}) {
  const c = { view: null, cur: null, done: 0, expected: null };
  const seq = () => c.cur.targets[c.done % c.cur.targets.length];
  c.open = k => {
    c.view?.destroy();
    c.cur = EX[k]; c.done = 0; c.expected = null;
    c.view = createExerciseView(host, { targets: c.cur.targets, count: c.cur.count, finger: c.cur.finger, labels: 'numbers', ...opts });
    c.view.setInstruction(...(typeof c.cur.finger === 'object' ? ['Н-в: большой и пальчики', { p: CARD_P[1], fingers: CARD_I[1] }] : c.cur.finger === 'p' ? CARD_P : CARD_I));
    for (const b of pickHost.children) b.classList.toggle('on', b.dataset.k === k);
  };
  for (const k of Object.keys(EX)) { const b = btn(pickHost, EX[k].title, () => c.open(k)); b.dataset.k = k; }
  btn(btnHost, '👀 Покажи (demo)', async () => { const a = await audio(); await c.view.demo({ tempo: 60, ...a }); });
  btn(btnHost, 'Вместе', () => { c.view.together(true); c.expected = seq(); c.view.expect(c.expected); });
  btn(btnHost, 'Ты', () => { c.view.together(false); c.expected = seq(); c.view.expect(c.expected); });
  btn(btnHost, 'Карточка: 🐸', () => c.view.setInstruction(...CARD_P));
  btn(btnHost, 'Карточка: ☝️', () => c.view.setInstruction(...CARD_I));
  btn(btnHost, '↺ сначала', () => { c.done = 0; c.view.setProgress(0); c.expected = null; c.view.expect(null); });
  c.key = n => {
    const total = c.cur.targets.length * c.cur.count;
    if (c.expected == null) c.expected = seq();
    if (n === c.expected) {
      c.view.feedback('hit', n);
      c.done = Math.min(c.done + 1, total);
      c.view.setProgress(c.done);
      c.expected = c.done >= total ? null : seq();
      c.view.expect(c.expected);
    } else c.view.feedback('wrong', n);
  };
  c.open(key);
  ctrls.push(c);
  return c;
}
mountExercise($('ex-host'), $('ex-btns'), $('ex-pick'), 'R2');
mountExercise($('fr1-host'), $('fr1-btns'), $('fr1-pick'), 'R2', { compact: true });
mountExercise($('fr5-stage'), $('fr5-btns'), $('fr5-pick'), 'R2', { compact: true });
mountExercise($('fr6-host'), $('fr6-btns'), $('fr6-pick'), 'R5', { compact: true });
mountExercise($('fr3-host'), $('fr3-btns'), $('fr3-pick'), 'R2', { compact: true });
mountExercise($('fr4-host'), $('fr4-btns'), $('fr4-pick'), 'R2', { compact: true, labels: 'animals' });
mountExercise($('fr2-host'), $('fr2-btns'), $('fr2-pick'), 'R3', { compact: false });
document.addEventListener('keydown', e => {
  const n = Number(e.key);
  if (!(n >= 1 && n <= 6)) return;
  ctrls[0].key(n);
});
// в рамках 1–6 тоже работают: ловим по фокусу на рамке
for (const [id, i] of [['fr1', 1], ['fr5-stage', 2], ['fr3', 3], ['fr4', 4], ['fr2', 5]]) {
  const f = $(id); f.tabIndex = 0;
  f.addEventListener('keydown', e => { const n = Number(e.key); if (n >= 1 && n <= 6) { ctrls[i].key(n); e.stopPropagation(); e.preventDefault(); } });
}
window.__ctrls = ctrls;

// ---------- 5. левая рука: гриф с метками 1–4 и легенда с левым рядом
{
  const host = $('lh-host');
  const fbEl = document.createElement('div'); const lgEl = document.createElement('div');
  host.append(lgEl, fbEl);
  const marks = [{ sf: '2-1', finger: 1 }, { sf: '3-2', finger: 2 }, { sf: '4-3', finger: 3 }, { sf: '5-4', finger: 4 }, { sf: '1-0' }];
  renderFretboard(fbEl, { frets: 5, labels: 'notes', marks, namePill: false, compact: true });
  const lg = createFingerLegend(lgEl, { left: true, active: [1, 2, 3, 4], onExplain: k => { $('lh-info').textContent = `onExplain(${k})`; } });
  lg.setPlaying(2);
}
