import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadSong, timeline, orchestra, kidRange, LEVELS } from '../app/js/core/song.js';
import { judgeSong, WINDOW_MS } from '../app/js/core/judge.js';
import { suggest, slower } from '../app/js/core/tempo.js';
import { midiToFreq } from '../app/js/core/notes.js';
import { emptyState, parse, recordSong } from '../app/js/store/progress.js';
import {
  classifyTiming, createWaitLogic, toggleLoopBar, loopPass, tempoAdvice, bestRecord,
  songFingers, defaultFinger, laneLabels, scheduleItems, matchOnset,
} from '../app/js/steps/song-logic.js';

const song = id => loadSong(JSON.parse(fs.readFileSync(new URL(`../app/content/songs/${id}.json`, import.meta.url))));
const eloc = song('elochka');

// ---------- рано / вовремя / поздно ----------
test('classifyTiming: допуск тот же, что у judgeSong (WINDOW_MS = 180)', () => {
  assert.equal(WINDOW_MS, 180);
  assert.equal(classifyTiming(0), 'ok');
  assert.equal(classifyTiming(-50), 'ok');
  assert.equal(classifyTiming(50), 'ok');
  assert.equal(classifyTiming(-100), 'early');
  assert.equal(classifyTiming(100), 'late');
  assert.equal(classifyTiming(-180), 'early');
  assert.equal(classifyTiming(181), null);   // вне окна judgeSong — это miss, метки нет
  assert.equal(classifyTiming(-181), null);
});
test('judgeSong отдаёт errors (мс, минус — рано) для каждой ноты', () => {
  const events = [0, 1].map(beat => ({ beat, durBeats: 1, midis: [64], sf: ['1-0'] }));
  const E4 = midiToFreq(64);
  const r = judgeSong(events, [{ tMs: -120, freq: E4 }, { tMs: 1090, freq: E4 }], { msPerBeat: 1000, startMs: 0 });
  assert.deepEqual(r.errors, [-120, 90]);
  assert.deepEqual(r.results, ['hit', 'hit']);
  assert.deepEqual(judgeSong(events, [], { msPerBeat: 1000, startMs: 0 }).errors, [null, null]);
});
test('matchOnset: ближайшая свободная нота в окне, ошибка со знаком', () => {
  const events = [0, 1, 2].map(beat => ({ beat, durBeats: 1, midis: [64] }));
  const used = new Set();
  const o = { events, used, msPerBeat: 1000, startMs: 5000, latencyMs: 0 };
  assert.deepEqual(matchOnset({ ...o, tMs: 5900 }), { idx: 1, errMs: -100 });
  used.add(1);
  assert.equal(matchOnset({ ...o, tMs: 5900 }), null);                 // 0-я далеко (900 мс), 1-я занята
  assert.deepEqual(matchOnset({ ...o, tMs: 5120 }), { idx: 0, errMs: 120 });
});

// ---------- ждущий режим ----------
test('ждущий режим: стоит на ноте, верная струна двигает дальше, неверная — wrong, оркестра нет', () => {
  const { events } = timeline(eloc, 'green', { bars: [0, 1] });
  const w = createWaitLogic(events);
  assert.equal(w.index(), 0);
  assert.deepEqual(w.expected().midis, [55]);              // затакт: н (3-я струна)
  assert.equal(w.feed(midiToFreq(64)).kind, 'wrong');      // в вместо н
  assert.equal(w.index(), 0);                               // не сдвинулись
  assert.equal(w.feed(midiToFreq(55)).kind, 'hit');
  assert.equal(w.index(), 1);
  assert.equal(w.beat(), events[1].beat);
  assert.equal(w.feed(null).kind, 'ignored');
  for (let i = 1; i < events.length; i++) assert.equal(w.feed(midiToFreq(events[i].midis[0])).kind, 'hit');
  assert.equal(w.isDone(), true);
  assert.equal(w.expected(), null);
  assert.equal(w.feed(midiToFreq(55)).kind, 'ignored');
  assert.equal(w.stats().wrong, 1);
});
test('ждущий режим: никаких запланированных звуков (оркестр и метроном молчат)', () => {
  const { events } = timeline(eloc, 'green');
  assert.deepEqual(scheduleItems({ orch: orchestra(eloc, 'green'), events, wait: true }), []);
});

// ---------- повтор кусочка ----------
test('повтор: тап по тактам — один такт, диапазон, новый выбор', () => {
  assert.deepEqual(toggleLoopBar(null, 3, 9), [3, 3]);
  assert.deepEqual(toggleLoopBar([3, 3], 5, 9), [3, 5]);
  assert.deepEqual(toggleLoopBar([3, 3], 1, 9), [1, 3]);
  assert.deepEqual(toggleLoopBar([3, 5], 7, 9), [7, 7]);
  assert.equal(toggleLoopBar([3, 3], 3, 9), null);          // повторный тап снимает выбор
  assert.equal(toggleLoopBar(null, 12, 9), null);
});
test('повтор: каждый круг — те же такты; счёт на первом круге и там, где есть затакт', () => {
  const a = loopPass(0, [2, 3], eloc);
  assert.deepEqual(a.bars, [2, 3]); assert.equal(a.countInBars, 1);
  assert.equal(loopPass(1, [2, 3], eloc).countInBars, 0);
  assert.equal(loopPass(1, [0, 1], eloc).countInBars, 1);   // затакт живёт внутри счёта
  assert.equal(loopPass(4, null, eloc).bars, undefined);
});
test('повтор: timeline по выбранным тактам даёт только их ноты', () => {
  const full = timeline(eloc, 'green');
  const part = timeline(eloc, 'green', loopPass(0, [2, 3], eloc));
  assert.ok(part.events.length < full.events.length);
  assert.ok(part.events.every(e => e.formIdx >= 2 && e.formIdx <= 3));
});

// ---------- темп: suggest с base ----------
test('tempoAdvice: передаёт base в suggest, поэтому «вернуться» срабатывает', () => {
  // без base suggest(0.9, 50) молчал бы: base = tempo
  assert.equal(suggest(0.9, 50), null);
  const back = tempoAdvice({ accuracy: 0.9, tempo: 50, base: 60 });
  assert.equal(back.action, 'back'); assert.equal(back.tempo, 60); assert.equal(back.line, 'tempoBack');
  const sl = tempoAdvice({ accuracy: 0.4, tempo: 60, base: 60 });
  assert.equal(sl.action, 'slower'); assert.equal(sl.tempo, slower(60)); assert.equal(sl.line, 'tempoSlower');
  const none = tempoAdvice({ accuracy: 0.7, tempo: 60, base: 60 });
  assert.equal(none.action, null); assert.equal(none.tempo, 60); assert.equal(none.line, null);
  assert.equal(tempoAdvice({ accuracy: 0.2, tempo: 40, base: 60 }).action, null);   // ниже 40 некуда
});

// ---------- рекорд песни ----------
test('bestRecord: лучшая точность и темп, на котором получилась; хуже — не затирает', () => {
  const a = bestRecord(undefined, { accuracy: 0.6, tempo: 50 });
  assert.deepEqual(a, { accuracy: 0.6, tempo: 50, stars: 2 });
  assert.equal(bestRecord(a, { accuracy: 0.5, tempo: 60 }), a);
  assert.deepEqual(bestRecord(a, { accuracy: 0.9, tempo: 60 }), { accuracy: 0.9, tempo: 60, stars: 3 });
});
test('progress.songs: поле по умолчанию, recordSong, мусор отбрасывается', () => {
  assert.deepEqual(emptyState().songs, {});
  const s = recordSong(emptyState(), 'elochka', 'green', { accuracy: 0.8, tempo: 50 });
  assert.deepEqual(s.songs.elochka.green, { accuracy: 0.8, tempo: 50, stars: 2 });
  const s2 = recordSong(s, 'elochka', 'green', { accuracy: 0.7, tempo: 40 });
  assert.equal(s2.songs.elochka.green.accuracy, 0.8);
  const back = parse(JSON.stringify(s));
  assert.deepEqual(back.songs, s.songs);
  const junk = parse(JSON.stringify({ ...emptyState(), songs: { a: { green: { accuracy: 'x', tempo: 5 } }, b: 7, c: { red: { accuracy: 2, tempo: 60 } } } }));
  assert.deepEqual(junk.songs, { c: { red: { accuracy: 1, tempo: 60, stars: 3 } } });
  assert.deepEqual(parse(JSON.stringify({ schemaVersion: 1 })).songs, {});
});

// ---------- пальцы и подписи ----------
test('пальцы: по умолчанию {3:p, 1:im} для «в/н»; im чередуется по всем нотам струны', () => {
  const { events } = timeline(eloc, 'green', { bars: [0, 1] });   // н | в в н в
  assert.deepEqual(defaultFinger(events), { 3: 'p', 1: 'im' });
  assert.deepEqual(songFingers(events, { 3: 'p', 1: 'im' }), ['p', 'i', 'm', 'p', 'i']);
  assert.deepEqual(songFingers(events, 'p'), ['p', 'p', 'p', 'p', 'p']);
});
test('пальцы: песня на басах — по струне (R3), шаг может задать finger', () => {
  const poz = timeline(song('pozyvnye'), 'green', { bars: [0, 0] }).events;
  const f = defaultFinger(poz);
  assert.equal(typeof f, 'object');
  assert.ok(Object.values(f).every(v => ['p', 'i', 'm', 'a'].includes(v)));
});
test('подписи дорожки: только открытые 1 и 3 → «в/н», ноты с ладом → сольфеджио, басы → номера струн', () => {
  assert.equal(laneLabels(timeline(eloc, 'green').events), 'vn');
  assert.equal(laneLabels(timeline(eloc, 'yellow').events), 'notes');
  assert.equal(laneLabels(timeline(song('pozyvnye'), 'green').events), 'string');
});

// ---------- звук: оркестр не в регистре ребёнка, удвоение звонкое и выше ----------
test('оркестр никогда не звучит в регистре ребёнка ±1 (все песни и уровни)', () => {
  for (const id of ['elochka', 'jingle', 'pozyvnye']) {
    const s = song(id);
    for (const l of LEVELS) {
      const [lo, hi] = kidRange(s, l);
      for (const e of orchestra(s, l)) if (e.voice !== 'click') assert.ok(e.midi < lo - 1 || e.midi > hi + 1, `${id} ${l} ${e.voice} ${e.midi} в [${lo},${hi}]`);
    }
  }
});
test('scheduleItems: клики, оркестр; listenOnly добавляет партию ребёнка; удвоение — колокольчик на октаву выше', () => {
  const tl = timeline(eloc, 'green', { bars: [0, 1] });
  const orch = orchestra(eloc, 'green', { bars: [0, 1] });
  const plain = scheduleItems({ orch, events: tl.events });
  assert.ok(plain.some(i => i.kind === 'click'));
  assert.ok(!plain.some(i => i.kind === 'bell'));
  assert.ok(plain.every(i => i.midi === 0 || i.midi < 54 || i.midi > 65));    // нет партии ребёнка
  const kid = scheduleItems({ orch, events: tl.events, kidPlays: true });
  assert.ok(kid.some(i => i.kind === 'pluck' && i.midi === 55));
  const dbl = scheduleItems({ orch, events: tl.events, double: true });
  const bells = dbl.filter(i => i.kind === 'bell');
  assert.equal(bells.length, tl.events.length);
  tl.events.forEach((e, i) => { assert.equal(bells[i].midi, e.midis[0] + 12); assert.equal(bells[i].beat, e.beat); });
  assert.ok(!dbl.some(i => i.kind === 'pluck' && i.midi === 55));              // обычное щипковое не дублируется
});
