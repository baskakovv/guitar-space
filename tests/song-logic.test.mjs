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
  songFingers, defaultFinger, SONG_LABELS, scheduleItems, matchOnset,
  dropLeaks, leakItems, firstBarNo, isFullSong, defaultTogether,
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

test('карточка «нужен микрофон»: на последнем прогоне «Дальше» урока показывается сразу, а в songs ничего не пишется', () => {
  assert.deepEqual(noStarsPlan(1, 1), { more: false, showNext: true });   // последний прогон: дедлока нет
  assert.deepEqual(noStarsPlan(1, 3), { more: true, showNext: false });   // ещё есть прогоны: «Дальше ▶» на карточке
  const s0 = emptyState();
  const after = applySongResult(s0, { songId: 'elochka', level: 'green', tempo: 60, fullSong: true, solo: true, verdict: null }, recordSong);
  assert.equal(after, s0);
  assert.deepEqual(after.songs, {});
});

import { afterWaitPass } from '../app/js/steps/song-logic.js';
test('«Жду»: полный проход считается практикой, режим ожидания снимается, «Дальше» — когда прогонов набралось', () => {
  assert.deepEqual(afterWaitPass('done', 0, 1), { runs: 1, showNext: true, leaveWait: true });
  assert.deepEqual(afterWaitPass('done', 0, 2), { runs: 1, showNext: false, leaveWait: true });
  assert.deepEqual(afterWaitPass('aborted', 0, 1), { runs: 0, showNext: false, leaveWait: false });
});
