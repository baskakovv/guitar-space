// Витрина «Пульт упражнения». Звук только если в URL нет silent=1.
import { renderFretboard } from '../js/ui/visuals/fretboard.js';
import { createLane } from '../js/ui/visuals/lane.js';
import { createExerciseView } from '../js/ui/visuals/exercise-view.js';
import { sequenceToEvents } from '../js/ui/visuals/geometry.js';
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

// ---------- 3. пульт
const EX = {
  R1: { targets: [6], count: 8, finger: 'p', title: 'R1 · лягушка на 6-й' },
  R2: { targets: [6, 5, 4, 3], count: 4, finger: 'p', title: 'R2 · лесенка 6-5-4-3' },
  R3: { targets: [1, 2, 3], count: 4, finger: 'ima', title: 'R3 · дождик i-m-a' },
};
const CARD_P = ['Большой палец: лягушка', [{ icon: '🐸', text: 'Большой палец на струну' }, { icon: '⬇️', text: 'Толкни вниз' }, { icon: '🪨', text: 'Сядь на кочку' }]];
const CARD_I = ['Пальчики-пилоты', [{ icon: '😴', text: 'Пальчик спит на своей струне' }, { icon: '✋', text: 'Дёрни к ладошке' }, { icon: '↩️', text: 'Вернись в кроватку' }]];
let view = null, cur = null, done = 0, expected = null, mode = 'you';
const exBtns = $('ex-btns');
function seqString() { return cur.targets[done % cur.targets.length]; }
function open(key) {
  view?.destroy();
  cur = EX[key]; done = 0; expected = null;
  view = createExerciseView($('ex-host'), { targets: cur.targets, count: cur.count, finger: cur.finger, labels: 'numbers' });
  view.setInstruction(...(cur.finger === 'p' ? CARD_P : CARD_I));
  window.__view = view;
  for (const b of $('ex-pick').children) b.classList.toggle('on', b.dataset.k === key);
}
for (const k of Object.keys(EX)) { const b = btn($('ex-pick'), EX[k].title, () => open(k)); b.dataset.k = k; }
btn(exBtns, '👀 Покажи (demo)', async () => { const a = await audio(); await view.demo({ tempo: 60, ...a }); });
btn(exBtns, 'Вместе', () => { mode = 'together'; view.together(true); expected = seqString(); view.expect(expected); });
btn(exBtns, 'Ты', () => { mode = 'you'; view.together(false); expected = seqString(); view.expect(expected); });
btn(exBtns, 'Карточка: 🐸', () => view.setInstruction(...CARD_P));
btn(exBtns, 'Карточка: 😴', () => view.setInstruction(...CARD_I));
btn(exBtns, '↺ сначала', () => { done = 0; view.setProgress(0); expected = null; view.expect(null); });
document.addEventListener('keydown', e => {
  const n = Number(e.key);
  if (!(n >= 1 && n <= 6) || !view) return;
  if (expected == null) expected = seqString();
  if (n === expected) {
    view.feedback('hit', n);
    done = Math.min(done + 1, cur.targets.length * cur.count);
    view.setProgress(done);
    expected = done >= cur.targets.length * cur.count ? null : seqString();
    view.expect(expected);
  } else view.feedback('wrong', n);
});
open('R2');
