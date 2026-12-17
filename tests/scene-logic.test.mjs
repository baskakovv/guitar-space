// Сцена песни: цели на грифе, услышанная нота, пропуски, тепло и полоса тактов (app/js/ui/scene/logic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sfToMidi } from '../app/js/core/notes.js';
import { sceneTargets, targetsAt, heardSpot, heardText, missedNow, heatOf, barStates, MISS_SLACK_MS } from '../app/js/ui/scene/logic.js';

const ev = (beat, sf, durBeats = 1) => { const list = [].concat(sf); return { beat, durBeats, sf: list, midis: list.map(sfToMidi) }; };

test('sceneTargets: открытая струна тоже цель; повтор той же ноты не «следующая»', () => {
  const E = [ev(0, '1-0'), ev(1, '1-0'), ev(2, '2-1')];
  assert.deepEqual(sceneTargets(E, -1), { now: 0, next: 2 });
  assert.deepEqual(sceneTargets(E, 0.5), { now: 1, next: 2 });
  assert.deepEqual(sceneTargets(E, 2.6), { now: -1, next: -1 });
});
test('targetsAt: «Жду» — ожидаемая нота и следующая другая; после конца пусто', () => {
  const E = [ev(0, '1-0'), ev(1, '1-0'), ev(2, '2-1')];
  assert.deepEqual(targetsAt(E, 1), { now: 1, next: 2 });
  assert.deepEqual(targetsAt(E, 2), { now: 2, next: -1 });
  assert.deepEqual(targetsAt(E, 3), { now: -1, next: -1 });
});
test('heardSpot: та же струна, соседняя, нигде', () => {
  assert.deepEqual(heardSpot(62, '2-1', 5), { string: 2, fret: 3 });
  assert.deepEqual(heardSpot(60, '1-0', 5), { string: 2, fret: 1 });
  assert.equal(heardSpot(30, '1-0', 5), null);
});
test('heardSpot: при равной близости струн — ближе по ладу', () => {
  // 59 (си): от 2-й струны — сама вторая открытая; цель на 3-й: 3-4 есть на своей струне
  assert.deepEqual(heardSpot(59, '3-2', 5), { string: 3, fret: 4 });
  // 50 (ре) при цели 5-0 и 4 ладах: на 5-й это 5-й лад (не видно), соседи 4-0 (4-я) и 6-10 (не видно)
  assert.deepEqual(heardSpot(50, '5-0', 4), { string: 4, fret: 0 });
});
test('heardText: нота, диез, октава, без высоты', () => {
  assert.equal(heardText(60, [64]), 'Не та: слышу до');
  assert.equal(heardText(56, [55]), 'Не та: слышу соль-диез');
  assert.equal(heardText(52, [64]), 'Не та октава');
  assert.equal(heardText(null, [64]), 'Не та');
});
test('missedNow: ждёт окно, задержку и запас; отмеченное и ноты до fromBeat не трогает', () => {
  assert.ok(MISS_SLACK_MS >= 210 + 30, 'высоту микрофон сообщает до 210 мс после атаки (AEC_ONSET_TIMEOUT_MS в mic.js) и шаг опроса 30 мс');
  const p = { events: [ev(1, '1-0'), ev(2, '1-0')], marked: new Set(), msPerBeat: 1000, windowMs: 180, latencyMs: 100 };
  assert.deepEqual(missedNow({ ...p, beatNow: 1.5 }), []);
  assert.deepEqual(missedNow({ ...p, beatNow: 1.54 }), [0]);
  assert.deepEqual(missedNow({ ...p, beatNow: 1.54, marked: new Set([0]) }), []);
  assert.deepEqual(missedNow({ ...p, beatNow: 1.54, fromBeat: 2 }), []);
});
test('heatOf и barStates: доля верных; такт с ошибкой помечен', () => {
  const E = [ev(2, '1-0'), ev(3, '1-0'), ev(4, '1-0')], st = new Map([[0, 'hit'], [1, 'wrong']]);
  assert.equal(heatOf(st, 4), 0.25);
  assert.equal(heatOf(new Map(), 0), 0);
  assert.deepEqual(barStates(E, st, 5, { beatsPerBar: 2, countInBeats: 2, totalBeats: 6 }), [{ fill: 1, bad: true }, { fill: 0.5, bad: false }]);
});
test('barStates: нота затакта (внутри счёта) красит первый такт, а не теряется', () => {
  const E = [ev(1.5, '1-0', 0.5), ev(2, '1-0')], st = new Map([[0, 'miss']]);
  assert.deepEqual(barStates(E, st, 0, { beatsPerBar: 2, countInBeats: 2, totalBeats: 4 }), [{ fill: 0, bad: true }]);
});
