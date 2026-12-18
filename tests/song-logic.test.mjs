import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadSong, timeline, orchestra, kidRange, LEVELS } from '../app/js/core/song.js';
import { judgeSong, WINDOW_MS } from '../app/js/core/judge.js';
import { suggest, slower, startTempo } from '../app/js/core/tempo.js';
import { midiToFreq } from '../app/js/core/notes.js';
import { emptyState, parse, recordSong } from '../app/js/store/progress.js';
import {
  classifyTiming, createWaitLogic, toggleLoopBar, loopPass, tempoAdvice, bestRecord,
  songFingers, defaultFinger, scheduleItems, matchOnset, expectedNow,
  dropLeaks, leakItems, firstBarNo, isFullSong, defaultTogether,
} from '../app/js/steps/song-logic.js';
import { bandParts, RING } from '../app/js/core/band.js';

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

test('matchOnset с высотой: верная нота берёт своё место, даже если ближе по времени соседняя', () => {
  const events = [60, 64, 67].map((m, beat) => ({ beat, durBeats: 1, midis: [m] })), f = (m) => 440 * 2 ** ((m - 69) / 12);
  const o = { events, used: new Set(), msPerBeat: 1000, startMs: 5000, latencyMs: 0, windowMs: 700 };
  assert.deepEqual(matchOnset({ ...o, tMs: 5600, freq: f(60) }), { idx: 0, errMs: 600 }, 'опоздал: ближе вторая нота, но сыграна первая');
  assert.deepEqual(matchOnset({ ...o, windowMs: 1000, tMs: 6020, freq: f(67) }), { idx: 1, errMs: 20 }, 'третья нота вместо второй — это «не та», а не «рано»');
  assert.deepEqual(matchOnset({ ...o, tMs: 5600, freq: f(62) }), { idx: 1, errMs: -400 }, 'чужая высота — ближайшая нота');
});
test('expectedNow: ноты рядом с тем моментом, когда прозвучал щипок (его слышно позже), без уже сыгранных', () => {
  const events = [60, 64, 67, 72].map((m, beat) => ({ beat, durBeats: 1, midis: [m] }));
  const o = { events, used: new Set(), startMs: 5000, msPerBeat: 1000, latencyMs: 100, windowMs: 450 };
  assert.deepEqual(expectedNow({ ...o, nowMs: 6250 }), [64], 'щипок был ~130 мс назад, ещё 100 мс — задержка: это доля 1');
  assert.deepEqual(expectedNow({ ...o, nowMs: 6250, used: new Set([1]) }), []);
  assert.deepEqual(expectedNow({ ...o, nowMs: 6730 }), [64, 67], 'посередине — обе');
  assert.deepEqual(expectedNow({ ...o, nowMs: 4000 }), []);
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
  assert.deepEqual(a.bars, [2, 3]); assert.equal(a.countInBars, 4); // «Ёлочка» в 2/4: отсчёт четыре такта
  assert.equal(loopPass(1, [2, 3], eloc).countInBars, 0);
  assert.equal(loopPass(1, [0, 1], eloc).countInBars, 4);   // затакт живёт внутри счёта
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


// ======================= Fix round 1 =======================
const bin = (m) => midiToFreq(m);

test('защита от утечки: собственные ноты оркестра и колокольчика → все miss', () => {
  const opts = { bars: [0, 1], countInBars: 1 };
  const tl = timeline(eloc, 'green', opts), orch = orchestra(eloc, 'green', opts);
  const msPerBeat = 1000, startMs = 10000;
  const items = scheduleItems({ orch, events: tl.events, double: true });
  const leaks = leakItems(items, startMs, msPerBeat);
  assert.ok(leaks.length > 5);
  assert.ok(leaks.every(l => Number.isFinite(l.tSec) && l.midi > 0));
  // микрофон «слышит» оркестр: атаки в момент и с высотой каждого звука
  const heard = items.filter(i => i.kind !== 'click').map(i => ({ tMs: startMs + i.beat * msPerBeat + 20, freq: bin(i.midi) }));
  const jopt = { msPerBeat, startMs };
  assert.ok(judgeSong(tl.events, heard, jopt).results.some(r => r !== 'miss'), 'без защиты оркестр засчитывается');
  const expected = tl.events.map(e => ({ tSec: (startMs + e.beat * msPerBeat) / 1000, midis: e.midis }));
  const kept = dropLeaks(heard, leaks, expected);
  assert.deepEqual(judgeSong(tl.events, kept, jopt).results.every(r => r === 'miss'), true);
});
test('защита: своя нота ребёнка рядом с утечкой сохраняется; октавная путаница на колокольчике — нет', () => {
  const leaks = [{ tSec: 10, midi: 67 }];                       // колокольчик/оркестр: G4
  const expected = [{ tSec: 10, midis: [55] }];                 // ребёнок: G3, колокольчик на +12 → 67
  assert.equal(dropLeaks([{ tMs: 10020, freq: bin(55) }], leaks, expected).length, 1);      // верная своя нота
  assert.equal(dropLeaks([{ tMs: 10020, freq: bin(67) }], leaks, expected).length, 0);      // сам колокольчик
  assert.equal(dropLeaks([{ tMs: 10020, freq: bin(68) }], leaks, expected).length, 0);      // ±1 полутон
  assert.equal(dropLeaks([{ tMs: 10020, freq: bin(70) }], leaks, expected).length, 1);      // далеко от утечки
  assert.equal(dropLeaks([{ tMs: 10200, freq: bin(67) }], leaks, expected).length, 1);      // вне ±150 мс
  assert.equal(dropLeaks([{ tMs: 10020, freq: null }], leaks, expected).length, 1);         // без высоты не трогаем
  // нота ребёнка в одном полутоне от утечки и ожидается именно она — остаётся
  assert.equal(dropLeaks([{ tMs: 10000, freq: bin(66) }], [{ tSec: 10, midi: 67 }], [{ tSec: 10, midis: [66] }]).length, 1);
});

test('номер первого такта на дорожке совпадает с номерами чипов', () => {
  // у ёлочки есть затакт: чип 0 = затакт, остальные = индекс такта
  assert.equal(eloc.pickup, true);
  assert.equal(firstBarNo(eloc, undefined), 1);
  assert.equal(firstBarNo(eloc, [0, 2]), 1);
  assert.equal(firstBarNo(eloc, [2, 3]), 2);
  assert.equal(firstBarNo({ pickup: false }, [2, 3]), 3);
  assert.equal(firstBarNo({ pickup: false }, undefined), 1);
});
test('рекорд только за всю песню целиком', () => {
  assert.equal(isFullSong(eloc, 'green', undefined), true);
  assert.equal(isFullSong(eloc, 'green', [0, 12]), true);
  assert.equal(isFullSong(eloc, 'green', [0, 2]), false);
  assert.equal(isFullSong(eloc, 'green', [0, 9]), false);
  assert.equal(isFullSong(eloc, 'green', [3, 12]), false);
});
test('Вместе / Сам по умолчанию: без рекорда — Вместе, с рекордом — Сам, step.double перекрывает', () => {
  assert.equal(defaultTogether({ record: undefined }), true);
  assert.equal(defaultTogether({ record: { accuracy: 0.5, tempo: 50, stars: 1 } }), false);
  assert.equal(defaultTogether({ record: undefined, double: false }), false);
  assert.equal(defaultTogether({ record: { accuracy: 1 }, double: true }), true);
});
test('рекорд: при равной точности выигрывает более высокий темп', () => {
  const a = { accuracy: 0.8, tempo: 50, stars: 2 };
  assert.deepEqual(bestRecord(a, { accuracy: 0.8, tempo: 60 }), { accuracy: 0.8, tempo: 60, stars: 2 });
  assert.equal(bestRecord(a, { accuracy: 0.8, tempo: 40 }), a);
  const s = recordSong(emptyState(), 'x', 'green', { accuracy: 0.8, tempo: 50 });
  assert.equal(recordSong(s, 'x', 'green', { accuracy: 0.8, tempo: 60 }).songs.x.green.tempo, 60);
  assert.equal(recordSong(s, 'x', 'green', { accuracy: 0.8, tempo: 40 }), s);
});
test('progress.songs: ключи-прототипы отбрасываются', () => {
  const raw = '{"schemaVersion":1,"songs":{"__proto__":{"green":{"accuracy":1,"tempo":60}},"ok":{"green":{"accuracy":0.9,"tempo":60}}}}';
  const st = parse(raw);
  assert.deepEqual(Object.keys(st.songs), ['ok']);
  assert.equal({}.green, undefined);
  assert.equal(Object.getPrototypeOf(st.songs), Object.prototype);
});
test('совет по темпу считается от папиного стартового темпа (Всё помедленнее)', () => {
  const base = startTempo(60, { tempoFactor: 0.8 });          // 50
  assert.equal(base, 50);
  assert.equal(tempoAdvice({ accuracy: 0.9, tempo: 50, base }).action, null);   // не «вернуться к 60»
  assert.equal(tempoAdvice({ accuracy: 0.9, tempo: 40, base }).tempo, 50);
});
test('ждущий режим: isHit — нота уже сыграна; стирать «неверно» можно только у не сыгранной', () => {
  const w = createWaitLogic([{ beat: 0, midis: [55] }, { beat: 1, midis: [64] }]);
  w.feed(bin(64));                                         // wrong на ноте 0
  assert.equal(w.isHit(0), false);
  w.feed(bin(55));
  assert.equal(w.isHit(0), true);
  assert.equal(w.index(), 1);
});

// ---------- «Сам» молчит: только метроном ----------
import { isScorableOnset } from '../app/js/steps/song-logic.js';
test('scheduleItems silent: от оркестра остаются только щелчки; колокольчика нет', () => {
  const tl = timeline(eloc, 'green', { countInBars: 1 }), orch = orchestra(eloc, 'green', { countInBars: 1 });
  const all = scheduleItems({ orch, events: tl.events, kidPlays: false, double: false });
  const quiet = scheduleItems({ orch, events: tl.events, kidPlays: false, double: false, silent: true });
  assert.ok(all.some(i => i.kind === 'pluck'));
  assert.ok(quiet.length > 0 && quiet.every(i => i.kind === 'click'));
  assert.ok(quiet.some(i => i.accent) && quiet.length < all.length);
});
test('щелчок метронома никогда не засчитывается: без высоты — не годится, а без атак все ноты промах', () => {
  assert.equal(isScorableOnset({ freq: 0 }), false);
  assert.equal(isScorableOnset({ freq: null }), false);
  assert.equal(isScorableOnset({ freq: 220 }), true);
  const tl = timeline(eloc, 'green', { countInBars: 1 });
  const v = judgeSong(tl.events, [], { msPerBeat: 1000, startMs: 0, windowMs: WINDOW_MS, latencyMs: 0 });
  assert.equal(v.accuracy, 0);
});
test('dropLeaks: окно утечки равно WINDOW_MS (170 мс рано на той же высоте не теряется как утечка вне ноты)', () => {
  const leaks = [{ tSec: 1, midi: 60 }];
  const on = [{ tMs: 1000 + 170, freq: midiToFreq(60) }];
  assert.equal(dropLeaks(on, leaks, [{ tSec: 1.17, midis: [60] }]).length, 1);
  assert.equal(dropLeaks([{ tMs: 1000 + 185, freq: midiToFreq(60) }], leaks, [{ tSec: 5, midis: [40] }]).length, 1);
});

test('dropLeaks: утечка в 165 мс от звука приложения отбрасывается (различает 180 и 150)', () => {
  const leaks = [{ tSec: 1, midi: 60 }];
  assert.equal(dropLeaks([{ tMs: 1165, freq: midiToFreq(60) }], leaks, [{ tSec: 5, midis: [40] }]).length, 0);
  assert.equal(dropLeaks([{ tMs: 1185, freq: midiToFreq(60) }], leaks, [{ tSec: 5, midis: [40] }]).length, 1);
});
test('settings.orchestraSolo: по умолчанию false, true переживает normalize, мусор → false', () => {
  assert.equal(emptyState().settings.orchestraSolo, false);
  const mk = v => parse(JSON.stringify({ ...emptyState(), settings: { orchestraSolo: v } })).settings.orchestraSolo;
  assert.equal(mk(true), true);
  assert.equal(mk('yes'), false);
  assert.equal(mk(false), false);
});
test('defaultFinger песни и карта пальцев дорожки — одна функция', async () => {
  const g = await import('../app/js/ui/visuals/geometry.js');
  assert.equal(defaultFinger, g.defaultFingerMap);
});

// ---------- итог прогона → рекорд ----------
import { applySongResult, noStarsPlan } from '../app/js/steps/song-logic.js';
import { starsForAccuracy } from '../app/js/core/judge.js';
test('звёзды judgeSong и recordSong совпадают со starsForAccuracy', () => {
  const tl = timeline(eloc, 'green', {});
  for (const frac of [1, 0.7, 0.3]) {
    const n = Math.round(tl.events.length * frac);
    const onsets = tl.events.slice(0, n).map(e => ({ tMs: e.beat * 1000, freq: midiToFreq(e.midis[0]) }));
    const v = judgeSong(tl.events, onsets, { msPerBeat: 1000, startMs: 0, windowMs: WINDOW_MS, latencyMs: 0 });
    assert.equal(v.stars, starsForAccuracy(v.accuracy));
    const s = recordSong(emptyState(), 'elochka', 'green', { accuracy: v.accuracy, tempo: 60 });
    assert.equal(s.songs.elochka.green.stars, starsForAccuracy(v.accuracy));
  }
});
test('«Сам» на всей песне с микрофоном пишет рекорд; без микрофона, «Вместе» и кусок — нет', () => {
  const tl = timeline(eloc, 'green', {});
  const onsets = tl.events.map(e => ({ tMs: e.beat * 1000, freq: midiToFreq(e.midis[0]) }));
  const verdict = judgeSong(tl.events, onsets, { msPerBeat: 1000, startMs: 0, windowMs: WINDOW_MS, latencyMs: 0 });
  const base = { songId: 'elochka', level: 'green', tempo: 60, fullSong: true };
  const s0 = emptyState();
  const solo = applySongResult(s0, { ...base, solo: true, verdict }, recordSong);
  assert.equal(solo.songs.elochka.green.accuracy, 1);
  assert.equal(solo.songs.elochka.green.stars, 3);
  assert.equal(applySongResult(s0, { ...base, solo: true, verdict: null }, recordSong), s0);   // нет микрофона
  assert.equal(applySongResult(s0, { ...base, solo: false, verdict }, recordSong), s0);        // «Вместе»
  assert.equal(applySongResult(s0, { ...base, solo: true, verdict, fullSong: false }, recordSong), s0); // кусок
});

test('карточка «нужен микрофон»: без порога на последнем прогоне «Дальше» показывается сразу, в уроке — нет; в songs ничего не пишется', () => {
  assert.deepEqual(noStarsPlan(1, 1, { gated: false }), { more: false, showNext: true });   // последний прогон: дедлока нет
  assert.deepEqual(noStarsPlan(1, 3, { gated: false }), { more: true, showNext: false });   // ещё есть прогоны: «Дальше ▶» на карточке
  assert.deepEqual(noStarsPlan(1, 1), { more: false, showNext: false });   // урок: без звёзд порог не пройден (микрофон включает кнопка, пропуск — папа)
  assert.deepEqual(noStarsPlan(1, 3, { gated: true }), { more: true, showNext: false });
  const s0 = emptyState();
  const after = applySongResult(s0, { songId: 'elochka', level: 'green', tempo: 60, fullSong: true, solo: true, verdict: null }, recordSong);
  assert.equal(after, s0);
  assert.deepEqual(after.songs, {});
});

import { afterWaitPass } from '../app/js/steps/song-logic.js';
test('«Жду»: полный проход считается практикой, режим ожидания снимается; «Дальше» в уроке он больше не открывает', () => {
  // урок (порог по умолчанию): «Дальше» — только после выступления на ≥ 2★
  assert.deepEqual(afterWaitPass('done', 0, 1), { runs: 1, showNext: false, leaveWait: true });
  assert.deepEqual(afterWaitPass('done', 0, 1, { gated: true }), { runs: 1, showNext: false, leaveWait: true });
  assert.deepEqual(afterWaitPass('done', 0, 2), { runs: 1, showNext: false, leaveWait: true });
  assert.deepEqual(afterWaitPass('aborted', 0, 1), { runs: 0, showNext: false, leaveWait: false });
  // без порога («Мои песни»): как раньше, «Дальше» — когда прогонов набралось
  assert.deepEqual(afterWaitPass('done', 0, 1, { gated: false }), { runs: 1, showNext: true, leaveWait: true });
  assert.deepEqual(afterWaitPass('done', 0, 2, { gated: false }), { runs: 1, showNext: false, leaveWait: true });
  assert.deepEqual(afterWaitPass('aborted', 0, 1, { gated: false }), { runs: 0, showNext: false, leaveWait: false });
});

// ---------- выступление: порог, лесенка, отсчёт, строгая оценка ----------
import {
  nextLadderStep, slowerStep, perfNextAllowed, songGate, judgeTiming, WIDE_WINDOW_MS, rhythmBonus,
  loopTimeline, perfItems, countInSchedule, judgePerform, perfSummary, perfSummaryText, stepBest,
} from '../app/js/steps/song-logic.js';
import { countIn, loopsForMinNotes } from '../app/js/core/perform.js';

test('лесенка: ≥ 2★ и есть ступень выше — «Быстрее?» (idx — ступень для «Быстрее»), иначе остаёмся', () => {
  const L = [40, 50, 60];
  assert.deepEqual(nextLadderStep(L, 0, 2), { idx: 1, offerFaster: true });
  assert.deepEqual(nextLadderStep(L, 1, 3), { idx: 2, offerFaster: true });
  assert.deepEqual(nextLadderStep(L, 2, 3), { idx: 2, offerFaster: false });   // верхняя ступень
  assert.deepEqual(nextLadderStep(L, 0, 1), { idx: 0, offerFaster: false });   // одна звезда — не быстрее
  assert.deepEqual(nextLadderStep([40], 0, 3), { idx: 0, offerFaster: false });
});
test('лесенка: «Помедленнее» — ступень вниз, ниже нижней не уходит', () => {
  assert.equal(slowerStep([40, 50, 60], 2), 1);
  assert.equal(slowerStep([40, 50, 60], 1), 0);
  assert.equal(slowerStep([40, 50, 60], 0), 0);
});
test('«Дальше» после выступления: в тренировке всегда, в уроке — только ≥ 2★ при темпе ≥ 40', () => {
  assert.equal(perfNextAllowed({ inTraining: true, stars: 1, tempo: 40 }), true);
  assert.equal(perfNextAllowed({ inTraining: false, stars: 2, tempo: 40 }), true);
  assert.equal(perfNextAllowed({ inTraining: false, stars: 3, tempo: 60 }), true);
  assert.equal(perfNextAllowed({ inTraining: false, stars: 1, tempo: 60 }), false);
  assert.equal(perfNextAllowed({ inTraining: false, stars: 3, tempo: 35 }), false);
  assert.equal(perfNextAllowed({ inTraining: false, concert: true, stars: 1, tempo: 40 }), true);   // концерт — без порога
});
test('порог включён только в настоящем уроке: не в тренировке, не в «Моих песнях», не в listenOnly', () => {
  assert.equal(songGate({ lessonId: 'K4' }), true);
  assert.equal(songGate({ lessonId: 'Z10' }), true);
  assert.equal(songGate({ lessonId: 'K4', listenOnly: true }), false);
  assert.equal(songGate({ lessonId: 'T-t01', training: 't01' }), false);
  assert.equal(songGate({ lessonId: 'K4', training: 't01' }), false);
  assert.equal(songGate({ lessonId: 'S-elochka' }), false);   // «Мои песни»: inline-урок
  assert.equal(songGate({ lessonId: undefined }), false);
});
test('задержка и окно: известна → её мс и 180 мс; неизвестна → 0 и 400 мс', () => {
  assert.equal(WIDE_WINDOW_MS, 400);
  assert.deepEqual(judgeTiming({ settings: { latencyMs: 90, measuredLatencyMs: null }, aec: null }), { latencyMs: 90, windowMs: 180, known: true, extraFree: 2 });
  assert.deepEqual(judgeTiming({ settings: { latencyMs: 0, measuredLatencyMs: null }, aec: { delayMs: 120, converged: true } }), { latencyMs: 150, windowMs: 180, known: true, extraFree: 2 });
  assert.deepEqual(judgeTiming({ settings: { latencyMs: 0, measuredLatencyMs: 70 }, aec: { delayMs: 120, converged: false } }), { latencyMs: 70, windowMs: 180, known: true, extraFree: 2 });
  assert.deepEqual(judgeTiming({ settings: { latencyMs: 0, measuredLatencyMs: null }, aec: undefined }), { latencyMs: 0, windowMs: 400, known: false, extraFree: 2 });
  assert.deepEqual(judgeTiming({}), { latencyMs: 0, windowMs: 400, known: false, extraFree: 2 });
});

// этюд-фикстура: 4/4, два такта четвертями (шестая, пятая, четвёртая, пятая), оркестра нет
const etude = loadSong({
  id: 'etude-test', kind: 'etude', title: 'Тест', meter: [4, 4], tempo: { green: 60 }, chords: [], accompaniment: {},
  bars: { green: [[{ sf: '6-0', d: 1 }, { sf: '5-0', d: 1 }, { sf: '4-0', d: 1 }, { sf: '5-0', d: 1 }], [{ sf: '6-0', d: 1 }, { sf: '5-0', d: 1 }, { sf: '4-0', d: 2 }]] },
});
test('выступление: короткий кусок петлёй — тот же счёт, ноты повторяются подряд', () => {
  const tl = timeline(etude, 'green', { countInBars: countIn(4).bars });
  assert.equal(tl.events.length, 7);
  const loops = loopsForMinNotes(tl.events.length);
  assert.equal(loops, 2);
  const lt = loopTimeline(tl, loops);
  assert.equal(lt.countInBeats, 8); // два такта счёта
  assert.equal(lt.totalBeats, 8 + 8 * 2);
  assert.equal(lt.events.length, 14);
  assert.deepEqual(lt.events.slice(7).map(e => e.beat), tl.events.map(e => e.beat + 8));
  assert.deepEqual(lt.events.slice(7).map(e => e.midis), tl.events.map(e => e.midis));
  assert.equal(loopTimeline(tl, 1), tl);
});
test('выступление: затакт (ноты внутри счёта) только в первом круге', () => {
  const tl = timeline(eloc, 'green', { bars: [0, 1], countInBars: countIn(2).bars });
  assert.equal(tl.countInBeats, 8); // 2/4: четыре такта счёта
  const pick = tl.events.filter(e => e.beat < tl.countInBeats).length;
  assert.ok(pick > 0);
  const lt = loopTimeline(tl, 3);
  assert.equal(lt.events.filter(e => e.beat < lt.countInBeats).length, pick);
  assert.equal(lt.events.length, pick + (tl.events.length - pick) * 3);
});
test('звуки выступления: только метроном на каждую долю (акцент на сильной); «Смотри» — ещё щипок каждой ноты', () => {
  const tl = loopTimeline(timeline(etude, 'green', { countInBars: 1 }), 2);
  const perf = perfItems({ tl });
  assert.equal(perf.length, tl.totalBeats);
  assert.ok(perf.every(it => it.kind === 'click'));
  assert.deepEqual(perf.filter(it => it.accent).map(it => it.beat), [0, 4, 8, 12, 16]);
  const watch = perfItems({ tl, demo: true });
  const plucks = watch.filter(it => it.kind === 'pluck');
  assert.equal(plucks.length, tl.events.length);
  assert.deepEqual(plucks.map(p => p.midi), tl.events.map(e => e.midis[0]));
  assert.ok(watch.every((it, i) => i === 0 || watch[i - 1].beat <= it.beat), 'по порядку долей');
});
test('голосовой отсчёт: «Раз, Два, Три, Четыре» в каждом из двух тактов счёта; 2/4 — четыре такта «Раз, Два»; цифры для дорожки', () => {
  const lines = { one: { id: 'C-count-1', text: 'Раз!' }, two: { id: 'C-count-2', text: 'Два!' }, three: { id: 'C-count-3', text: 'Три!' }, four: { id: 'C-count-4', text: 'Четыре!' } };
  const four = [[0, 'Раз!', '1'], [1, 'Два!', '2'], [2, 'Три!', '3'], [3, 'Четыре!', '4']];
  assert.deepEqual(countInSchedule(4, lines).map(c => [c.beat, c.line.text, c.label]), [...four, ...four.map(([b, t, l]) => [b + 4, t, l])]);
  assert.deepEqual(countInSchedule(3, lines).map(c => c.line.id), ['C-count-1', 'C-count-2', 'C-count-3', 'C-count-1', 'C-count-2', 'C-count-3']);
  assert.deepEqual(countInSchedule(2, lines).map(c => c.line.id), Array(4).fill(['C-count-1', 'C-count-2']).flat());
  // реплик нет (старый common.json): доли и цифры остаются, голоса нет
  assert.deepEqual(countInSchedule(4, undefined).slice(0, 4).map(c => [c.beat, c.line, c.label]), [[0, null, '1'], [1, null, '2'], [2, null, '3'], [3, null, '4']]);
  assert.equal(countInSchedule(4, undefined).length, 8);
});

const at = (tl, k, dMs = 0, midi = tl.events[k].midis[0]) => ({ tMs: tl.events[k].beat * 1000 + dMs, freq: midiToFreq(midi) });
test('оценка выступления строгая: не та струна — 0, щипки на счёт не считаются лишними', () => {
  const tl = loopTimeline(timeline(etude, 'green', { countInBars: 1 }), 2);
  const o = { countInBeats: tl.countInBeats, msPerBeat: 1000, startMs: 0, latencyMs: 0, windowMs: 180 };
  const exact = tl.events.map((_, k) => at(tl, k));
  const v = judgePerform(tl.events, exact, o);
  assert.equal(v.accuracy, 1);
  assert.equal(v.stars, 3);
  // щипки на «Раз, Два, Три, Четыре» (счёт) — не лишние атаки
  const counted = [0, 1, 2, 3].map(b => ({ tMs: b * 1000, freq: midiToFreq(40) }));
  assert.equal(judgePerform(tl.events, [...counted, ...exact], o).accuracy, 1);
  // половина нот — не та струна: строго 0 за каждую (не 0,5) → 0,5 → 1★
  const half = tl.events.map((_, k) => at(tl, k, 0, k % 2 ? 64 : tl.events[k].midis[0]));
  const vh = judgePerform(tl.events, half, o);
  assert.equal(vh.accuracy, 0.5);
  assert.equal(vh.stars, 1);
});
test('оценка выступления: затакт не входит, его щипок — не лишний; результаты по всем нотам дорожки (у затакта null)', () => {
  const tl = timeline(eloc, 'green', { bars: [0, 3], countInBars: 2 });
  const pk = tl.events.filter(e => e.beat < tl.countInBeats).length;
  const o = { countInBeats: tl.countInBeats, msPerBeat: 1000, startMs: 0, latencyMs: 0, windowMs: 180 };
  const withPick = judgePerform(tl.events, tl.events.map((_, k) => at(tl, k)), o);
  assert.equal(withPick.accuracy, 1);
  assert.equal(withPick.results.length, tl.events.length);
  assert.ok(withPick.results.slice(0, pk).every(r => r === null));
  assert.equal(withPick.scored, tl.events.length - pk);
  const noPick = judgePerform(tl.events, tl.events.slice(pk).map((_, k) => at(tl, k + pk)), o);
  assert.equal(noPick.accuracy, 1);   // затакт не сыгран — не промах
});
test('оценка выступления учитывает задержку микрофона и окно', () => {
  const tl = timeline(etude, 'green', { countInBars: 1 });
  const late = tl.events.map((_, k) => at(tl, k, 150));
  const base = { countInBeats: tl.countInBeats, msPerBeat: 1000, startMs: 0 };
  assert.equal(judgePerform(tl.events, late, { ...base, latencyMs: 150, windowMs: 180 }).accuracy, 1);
  const lag = tl.events.map((_, k) => at(tl, k, 300));
  assert.equal(judgePerform(tl.events, lag, { ...base, latencyMs: 0, windowMs: 180 }).accuracy, 0);
  assert.equal(judgePerform(tl.events, lag, { ...base, latencyMs: 0, windowMs: 400 }).accuracy, 1);   // задержка неизвестна: оценка по высоте
});
test('итог выступления: вовремя / рано / поздно / не та струна / не слышу', () => {
  const v = { results: [null, 'hit', 'hit', 'hit', 'wrong', 'miss', 'hit'], errors: [null, 0, -120, 100, 10, null, 30] };
  const s = perfSummary(v, 180);
  assert.deepEqual(s, { ok: 2, early: 1, late: 1, wrong: 1, miss: 1 });
  assert.equal(perfSummaryText(s), 'вовремя 2 · рано 1 · поздно 1 · не та струна 1 · не слышу 1');
  assert.equal(perfSummaryText({ ok: 8, early: 0, late: 0, wrong: 0, miss: 0 }), 'вовремя 8 · рано 0 · поздно 0 · не та струна 0');
});
test('лучшее за шаг: точность и звёзды — максимум, темп — самый быстрый из пройденных на ≥ 2★', () => {
  let b = stepBest(null, { accuracy: 0.5, stars: 1, tempo: 40 });
  assert.deepEqual(b, { score: 0.5, stars: 1, tempo: null });
  b = stepBest(b, { accuracy: 0.7, stars: 2, tempo: 40 });
  assert.deepEqual(b, { score: 0.7, stars: 2, tempo: 40 });
  b = stepBest(b, { accuracy: 0.65, stars: 2, tempo: 50 });
  assert.deepEqual(b, { score: 0.7, stars: 2, tempo: 50 });
  b = stepBest(b, { accuracy: 0.3, stars: 1, tempo: 60 });
  assert.deepEqual(b, { score: 0.7, stars: 2, tempo: 50 });
});

// ---------- Fix round 1: реплики итога, порог обычной песни, зелёный путь, задержка по самому прогону ----------
import { createSpeaker, songNextAllowed, perfOptions, hasGreenLevel, judgePass, trustLatency } from '../app/js/steps/song-logic.js';

test('реплики итога: новый прогон обрывает очередь — вторая строка не звучит поверх отсчёта', async () => {
  // поддельный ui.say: реплика кончается, когда её оборвали voice.stop() (как в приложении)
  const said = []; let finish = null;
  const say = (l) => { said.push(l); return new Promise((r) => { finish = r; }); };
  const stop = () => { const f = finish; finish = null; f?.(); };
  const sp = createSpeaker(say);
  sp.speak(['Почти!', 'Новый рекорд!']);
  await Promise.resolve();
  assert.deepEqual(said, ['Почти!']);
  sp.cancel(); stop();                          // runPass: сначала cancel, потом voice.stop()
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.deepEqual(said, ['Почти!']);           // «Новый рекорд!» так и не прозвучал
  // без обрыва очередь договаривается до конца
  const sp2 = createSpeaker(say);
  sp2.speak(['a', 'b']);
  await Promise.resolve(); stop();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.deepEqual(said.slice(1), ['a', 'b']);
  // новый speak тоже обрывает старую очередь
  stop(); said.length = 0;
  sp2.speak(['x1', 'x2']); await Promise.resolve();
  sp2.speak(['y1']); stop();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.deepEqual(said, ['x1', 'y1']);
});

test('«Дальше» обычной песни: когда прогонов набралось; в уроке — ещё и был прогон на ≥ 2★', () => {
  assert.equal(songNextAllowed({ gated: true, fin: true, best: { tempo: 60 } }), true);
  assert.equal(songNextAllowed({ gated: true, fin: true, best: { tempo: null } }), false);   // только 1★
  assert.equal(songNextAllowed({ gated: true, fin: true, best: null }), false);
  assert.equal(songNextAllowed({ gated: true, fin: false, best: { tempo: 60 } }), false);
  assert.equal(songNextAllowed({ gated: false, fin: true, best: { tempo: null } }), true);    // «Мои песни»
  assert.equal(songNextAllowed({ gated: false, fin: false, best: null }), false);
});

test('кнопки после трёх неудач: помедленнее (если есть куда), репетиция, на жёлтом/красном — зелёный', () => {
  assert.deepEqual(perfOptions({ failStreak: 2, level: 'yellow', hasGreen: true, canSlower: true }), { advice: false, slower: false, green: false });
  assert.deepEqual(perfOptions({ failStreak: 3, level: 'yellow', hasGreen: true, canSlower: true }), { advice: true, slower: true, green: true });
  assert.deepEqual(perfOptions({ failStreak: 3, level: 'red', hasGreen: true, canSlower: false }), { advice: true, slower: false, green: true });
  assert.deepEqual(perfOptions({ failStreak: 4, level: 'green', hasGreen: true, canSlower: false }), { advice: true, slower: false, green: false }); // уже зелёный
  assert.deepEqual(perfOptions({ failStreak: 3, level: 'yellow', hasGreen: false, canSlower: true }), { advice: true, slower: true, green: false });
  assert.equal(hasGreenLevel({ bars: { green: [[]], yellow: [[]] } }, null, 4), true);
  assert.equal(hasGreenLevel({ bars: { green: [[]] } }, [0, 3], 4), true);
  assert.equal(hasGreenLevel({ bars: { green: [[]] } }, [2, 5], 4), false);   // таких тактов на зелёном нет
  assert.equal(hasGreenLevel({ bars: { yellow: [[]] } }, null, 0), false);
});

// Случаи ревью (I2): задержка неизвестна (known: false) — окно 400 мс и замер задержки по самому прогону
const f = (m) => midiToFreq(m);
const ARP = [45, 55, 59, 64];
const eighths = (n, from = 4, pitch = (k) => ARP[k % 4]) => Array.from({ length: n }, (_, k) => ({ beat: from + k * 0.5, durBeats: 0.5, midis: [pitch(k)] }));
const play = (ev, mpb, L, { miss = -1 } = {}) => ev.map((e, k) => (k === miss ? null : { tMs: e.beat * mpb + L, freq: f(e.midis[0]) })).filter(Boolean);
const unknown = (mpb) => ({ strict: true, countInBeats: 4, msPerBeat: mpb, startMs: 0, latencyMs: 0, windowMs: WIDE_WINDOW_MS, known: false });

test('I2: затакт + 12 восьмых, 80 bpm, задержка 200 мс — три звезды, задержка замерена', () => {
  const ev = [{ beat: 3.5, durBeats: 0.5, midis: [50] }, ...eighths(12)];
  const j = judgePass(ev, play(ev, 750, 200), unknown(750));
  assert.equal(j.verdict.stars, 3);
  assert.ok(Math.abs(j.latencyMs - 200) <= 10, `latency ${j.latencyMs}`);
  assert.ok(perfSummary(j.verdict, WIDE_WINDOW_MS).ok >= 11);   // «вовремя», а не «поздно»
});
test('I2: 16 восьмых, 80 bpm, задержка 200 мс, повторный щипок через 150 мс — не меньше двух звёзд', () => {
  const ev = eighths(16);
  const on = play(ev, 750, 200);
  on.push({ tMs: ev[3].beat * 750 + 200 + 150, freq: f(64) }); on.sort((a, b) => a.tMs - b.tMs);
  const j = judgePass(ev, on, unknown(750));
  assert.ok(j.verdict.stars >= 2, `stars ${j.verdict.stars}`);
  assert.equal(j.verdict.results.filter((r) => r === 'hit').length, 16);
});
test('I2: 16 восьмых, 100 bpm, задержка 60 мс, одна нота пропущена — 15/16, без сдвига остальных', () => {
  const ev = eighths(16);
  const j = judgePass(ev, play(ev, 600, 60, { miss: 5 }), unknown(600));
  assert.ok(Math.abs(j.verdict.accuracy - 15 / 16) < 1e-9, `acc ${j.verdict.accuracy}`);
  assert.equal(j.verdict.results[5], 'miss');
  // и в обычной песне (не строго) то же самое
  const s = judgePass(ev, play(ev, 600, 60, { miss: 5 }), { ...unknown(600), strict: false });
  assert.equal(s.verdict.results.filter((r) => r === 'hit').length, 15);
});
test('I2: одна и та же струна восьмыми, задержка 200 мс, пропуск — не «поздно» у всех следующих нот', () => {
  const ev = eighths(16, 4, () => 59);
  const j = judgePass(ev, play(ev, 750, 200, { miss: 5 }), unknown(750));
  assert.ok(Math.abs(j.latencyMs - 200) <= 10, `latency ${j.latencyMs}`);   // не «−175» (соседняя нота той же высоты)
  assert.equal(j.verdict.results[5], 'miss');
  const sum = perfSummary(j.verdict, WIDE_WINDOW_MS);
  assert.equal(sum.ok, 15); assert.equal(sum.late, 0);
});
test('I2: задержка известна — замера нет; мало нот — остаётся данная задержка', () => {
  const ev = eighths(16);
  const k = judgePass(ev, play(ev, 750, 120), { ...unknown(750), known: true, latencyMs: 120, windowMs: 180 });
  assert.equal(k.est, null); assert.equal(k.latencyMs, 120); assert.equal(k.verdict.stars, 3);
  const few = eighths(4);
  const u = judgePass(few, play(few, 750, 200), { ...unknown(750), latencyMs: 0 });
  assert.equal(u.est.ok, false); assert.equal(u.latencyMs, 0);
});
test('I2: замеру верим дальше в шаге — ≥ 8 нот и разброс < 60 мс', () => {
  assert.equal(trustLatency(null), false);
  assert.equal(trustLatency({ ok: true, n: 8, iqr: 20, ms: 150 }), true);
  assert.equal(trustLatency({ ok: true, n: 7, iqr: 20, ms: 150 }), false);
  assert.equal(trustLatency({ ok: true, n: 12, iqr: 60, ms: 150 }), false);
  assert.equal(trustLatency({ ok: false, n: 2, iqr: null, ms: 0 }), false);
});

test('createWaitLogic.confirm: ручное «Получилось ✓» двигает ожидание как верная нота', () => {
  const w = createWaitLogic([{ beat: 0, midis: [55] }, { beat: 1, midis: [64] }]);
  assert.deepEqual(w.confirm(), { kind: 'hit', idx: 0 });
  assert.equal(w.index(), 1);
  assert.equal(w.isHit(0), true);
  assert.deepEqual(w.confirm(), { kind: 'hit', idx: 1 });
  assert.equal(w.isDone(), true);
  assert.equal(w.stats().hits, 2);
  assert.equal(w.confirm().kind, 'ignored');
});

test('задержка неизвестна: ребёнок на ~150 мс раньше на ёлочкоподобном узоре — не хуже, чем с задержкой 0', () => {
  const ev = eighths(16, 4, (k) => ARP[[0, 1, 2, 1][k % 4]]);   // «ёлочка»: низ-середина-верх-середина, повтор через такт
  const on = play(ev, 600, -150);
  const base = judgePass(ev, on, { ...unknown(600), known: true, latencyMs: 0 });
  const j = judgePass(ev, on, unknown(600));
  assert.ok(j.verdict.accuracy >= base.verdict.accuracy, `${j.verdict.accuracy} < ${base.verdict.accuracy}`);
  assert.equal(j.verdict.stars, base.verdict.stars);
  assert.equal(j.latencyMs, 0);                    // замер «захлопнулся» на соседней ноте (450 мс) — взят ноль
  assert.ok(j.est.ok);
});

// ---------- мягкий ритм: главное — нота, ритм — бонус ----------
test('judgeTiming: мягко по умолчанию — окно 0,45 доли (≤ 700 мс, не меньше обычного); «Ритм построже» — как раньше', () => {
  const known = { latencyMs: 90, measuredLatencyMs: null };
  assert.deepEqual(judgeTiming({ settings: known, msPerBeat: 1500 }), { latencyMs: 90, windowMs: 675, known: true, extraFree: 2 }); // ♩ = 40
  assert.equal(judgeTiming({ settings: known, msPerBeat: 1000 }).windowMs, 450); // ♩ = 60
  assert.equal(judgeTiming({ settings: known, msPerBeat: 3000 }).windowMs, 700); // очень медленно — потолок
  assert.equal(judgeTiming({ settings: known, msPerBeat: 300 }).windowMs, 180); // быстро — не уже обычного
  assert.equal(judgeTiming({ settings: {}, msPerBeat: 750 }).windowMs, 400); // задержка неизвестна — не уже широкого
  assert.deepEqual(judgeTiming({ settings: { ...known, rhythmStrict: true }, msPerBeat: 1500 }), { latencyMs: 90, windowMs: 180, known: true, extraFree: 0.25 });
});
test('мягкий ритм: нота на 0,5 с позже доли при ♩ = 40 засчитана, а строго — нет', () => {
  const ev = [4, 5, 6, 7].map((beat) => ({ beat, durBeats: 1, midis: [64], sf: ['1-0'], bar: 1, formIdx: 0 }));
  const on = ev.map((e) => ({ tMs: e.beat * 1500 + 500, freq: 329.63 }));
  const soft = judgeTiming({ settings: { latencyMs: 0 }, msPerBeat: 1500 });
  const o = { strict: true, countInBeats: 4, msPerBeat: 1500, startMs: 0, latencyMs: 0, known: true };
  assert.equal(judgePass(ev, on, { ...o, windowMs: soft.windowMs, extraFree: soft.extraFree }).verdict.stars, 3);
  assert.equal(judgePass(ev, on, { ...o, windowMs: 180 }).verdict.stars, 1);
});
test('rhythmBonus: ≥ 80 % нот верные и близко к доле (0,12 доли, 90–180 мс); не та нота и промах — не в ритм', () => {
  const v = (errs, res) => ({ results: res ?? errs.map(() => 'hit'), errors: errs });
  assert.equal(rhythmBonus(v([0, 50, -100, 150, 30]), 1500), true); // ♩ = 40: допуск 180
  assert.equal(rhythmBonus(v([0, 50, -100, 250, 300]), 1500), false); // 3 из 5
  assert.equal(rhythmBonus(v([0, 50, -100, 150, 30]), 750), false); // ♩ = 80: допуск 90 → 3 из 5
  assert.equal(rhythmBonus(v([0, 0, 0, 0, 0], ['hit', 'hit', 'hit', 'wrong', 'miss']), 1000), false);
  assert.equal(rhythmBonus(v([0, 0, 0]), 1000), false, 'меньше 4 нот — без бонуса');
  assert.equal(rhythmBonus({ results: [null, null, 'hit', 'hit', 'hit', 'hit'], errors: [null, null, 0, 0, 0, 0] }, 1000), true, 'затакт (null) не считается');
});

// ---------- запись выступления в альбом ----------
import { perfTakeAction, saveTake } from '../app/js/steps/song-logic.js';
test('perfTakeAction: в альбом — только законченное выступление на 2–3★ с записью', () => {
  const take = { blob: new Blob(['x']), seconds: 12 };
  assert.equal(perfTakeAction({ aborted: true, stars: 3, take }), 'drop');
  assert.equal(perfTakeAction({ aborted: false, stars: 1, take }), 'drop');
  assert.equal(perfTakeAction({ aborted: false, stars: 2, take: null }), 'drop');
  assert.equal(perfTakeAction({ aborted: false, stars: 2, take }), 'save');
  assert.equal(perfTakeAction({ aborted: false, stars: 3, take }), 'save');
});
test('saveTake: поля выступления уходят в альбом; квота и прочие ошибки — без исключений', async () => {
  const take = { blob: new Blob(['x']), seconds: 12 };
  const meta = { take, title: 'В лесу родилась ёлочка', lessonId: 'Z6', dateISO: '2026-12-13', stars: 2, level: 'green', tempo: 60 };
  const got = [];
  const ok = await saveTake({ add: async (m) => { got.push(m); return 7; } }, meta);
  assert.deepEqual(ok, { id: 7, seconds: 12 });
  assert.equal(got[0].kind, 'perf');
  assert.equal(got[0].stars, 2);
  assert.equal(got[0].level, 'green');
  assert.equal(got[0].tempo, 60);
  assert.equal(got[0].title, 'В лесу родилась ёлочка');
  assert.equal(got[0].blob, take.blob);
  assert.equal(got[0].seconds, 12);
  const warn = console.warn; console.warn = () => {};
  try {
    assert.deepEqual(await saveTake({ add: async () => { throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); } }, meta), { error: 'quota' });
    assert.deepEqual(await saveTake({ add: async () => { throw new Error('io'); } }, meta), { error: 'fail' });
  } finally { console.warn = warn; }
});

test('scheduleItems: подыгрывание из файла (extra) тихо, gain 0.1; в «Сам» без оркестра его нет', () => {
  const orch = [{ beat: 0, durBeats: 0.1, midi: 0, voice: 'click', accent: true }, { beat: 0.5, durBeats: 1, midi: 45, voice: 'extra', accent: false }];
  const ex = scheduleItems({ orch }).filter((i) => i.midi === 45);
  assert.equal(ex.length, 1);
  assert.equal(ex[0].gain, 0.1);
  assert.deepEqual(scheduleItems({ orch, silent: true }).filter((i) => i.midi === 45), []);
});

// ---------- музыканты оркестра ----------
const bandOf = (musicians, opts = { countInBars: 1 }, level = 'green') => { const tl = timeline(eloc, level, opts); return { tl, orch: orchestra(eloc, level, opts), band: bandParts(eloc, level, opts, musicians) }; };
test('музыкантов нет — расписание прежнее, нота в ноту', () => {
  const { tl, orch, band } = bandOf([]); assert.deepEqual(scheduleItems({ orch, events: tl.events, band, countInBeats: tl.countInBeats }), scheduleItems({ orch, events: tl.events }));
});
test('барабаны вместо щелчков, но счёт перед песней щёлкает', () => {
  const { tl, orch, band } = bandOf(['drums']), it = scheduleItems({ orch, events: tl.events, band, countInBeats: tl.countInBeats });
  assert.deepEqual(it.filter((i) => i.kind === 'click').map((i) => i.beat), [0, 1]); assert.ok(it.some((i) => i.kind === 'band' && i.hit === 'kick')); assert.ok(it.some((i) => i.kind === 'pluck' && i.midi < 50), 'контрабаса ещё нет — бас прежний');
});
test('контрабас вместо прежнего баса, скрипка ведёт мелодию вместо щипков', () => {
  const { tl, orch, band } = bandOf(['bass', 'violin']), it = scheduleItems({ orch, events: tl.events, band, countInBeats: tl.countInBeats });
  assert.equal(it.filter((i) => i.kind === 'pluck').length, 0); assert.ok(it.some((i) => i.inst === 'bass')); const tune = orch.filter((o) => o.voice === 'melody'); assert.deepEqual(it.filter((i) => i.inst === 'violin').map((i) => i.midi), tune.map((o) => o.midi)); assert.ok(it.some((i) => i.kind === 'click'), 'барабанов нет — щелчки остались');
});
test('«Сам» без оркестра: музыканты молчат, слышен только метроном', () => {
  const { tl, orch, band } = bandOf(['drums', 'bass', 'violin', 'keys']), it = scheduleItems({ orch, events: tl.events, band, silent: true, countInBeats: tl.countInBeats }); assert.ok(it.every((i) => i.kind === 'click')); assert.equal(it.length, tl.totalBeats);
});
test('ноты музыкантов — в списке утечек, удары — нет, кроме звенящего треугольника', () => {
  const items = [{ beat: 0, kind: 'band', inst: 'drums', hit: 'kick', midi: 0 }, { beat: 1, kind: 'band', inst: 'drums', hit: 'triangle', midi: RING.triangle }, { beat: 2, kind: 'band', inst: 'bass', hit: null, midi: 36 }];
  assert.deepEqual(leakItems(items, 0, 1000), [{ tSec: 1, midi: 77 }, { tSec: 2, midi: 36 }]);
  const { tl, orch } = bandOf([]), band = [{ beat: 2, durBeats: 1, inst: 'drums', hit: 'triangle', gain: 0.1 }, { beat: 2, durBeats: 1, inst: 'drums', hit: 'kick', gain: 0.3 }]; assert.deepEqual(scheduleItems({ orch: [], events: tl.events, band }).map((i) => i.midi), [77, 0]); assert.ok(orch.length);
});

test('отсчёт перед игрой — два такта (2/4 — четыре): дорожка и петля кусочка', () => {
  assert.equal(timeline(etude, 'green', { countInBars: countIn(4).bars }).countInBeats, 8);
  assert.equal(timeline(eloc, 'green', { countInBars: countIn(2).bars }).countInBeats, 8);
  assert.deepEqual(loopPass(0, [0, 1], etude), { bars: [0, 1], countInBars: 2 });
  assert.deepEqual(loopPass(1, [0, 1], etude), { bars: [0, 1], countInBars: 0 });
  assert.equal(loopPass(0, null, etude).countInBars, 2);
});
