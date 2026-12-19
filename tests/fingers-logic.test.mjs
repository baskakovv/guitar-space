import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnchor, createLadder, drillScore } from '../app/js/steps/fingers-logic.js';

// 2-я струна: до (лад 1) = 60, ре (лад 3) = 62, открытая си = 59. Кадр микрофона — каждые 20 мс.
const F = 20, LOW = 60, HIGH = 62, OPEN = 59;

/** Кадры [tMs, rms, midi|null]: тишина, затем щипок и плавное затухание; parts — [мс, midi] подряд. */
function strum(parts, { at = 200, peak = 0.05, k = 0.985, quiet = 0.001 } = {}) {
  const out = [];
  for (let t = 0; t < at; t += F) out.push([t, quiet, null]);
  let t = at, r = peak;
  for (const [ms, midi] of parts) for (let end = t + ms; t < end; t += F) { out.push([t, r, midi]); r *= k; }
  return out;
}
/** Прогоняет кадры: сначала level, затем note (если высота есть) — как шлёт микрофон. Возвращает непустые ответы. */
function run(a, frames) {
  const got = [];
  for (const [t, rms, midi] of frames) {
    const l = a.level(rms, t); if (l) got.push(l);
    if (midi != null) { const n = a.note(midi, t); if (n) got.push(n); }
  }
  return got;
}
const kinds = (got) => got.map((g) => (g.reason ? `${g.kind}/${g.reason}` : g.kind));
const anchor = (o = {}) => createAnchor({ low: LOW, high: HIGH, open: OPEN, ...o });

test('честный якорь: щипок до → стук ре → отпустил до', () => {
  assert.deepEqual(kinds(run(anchor(), strum([[600, LOW], [500, HIGH], [400, LOW]]))), ['start', 'up', 'done']);
});

test('медленный якорь: до держится 2,5 с, пауза высоты 80 мс — засчитан', () => {
  const fr = strum([[2500, LOW], [500, HIGH], [400, LOW]], { k: 0.996 });
  for (const f of fr) if (f[0] >= 1300 && f[0] < 1380) f[2] = null; // 4 кадра без высоты
  assert.deepEqual(kinds(run(anchor(), fr)), ['start', 'up', 'done']);
});

test('октава — та же нота: один кадр 72 вместо 60 не ломает', () => {
  const fr = strum([[600, LOW], [500, HIGH], [400, LOW]]);
  fr.find((f) => f[0] === 400)[2] = 72;
  assert.deepEqual(kinds(run(anchor(), fr)), ['start', 'up', 'done']);
});

test('один кадр ре посреди до — ещё не «стук»', () => {
  const fr = strum([[600, LOW], [400, OPEN]]);
  fr.find((f) => f[0] === 400)[2] = HIGH;
  assert.deepEqual(kinds(run(anchor(), fr)), ['start', 'broken/open']);
});

test('одним пальцем: между ре и до звучит открытая си 100 мс → broken/open', () => {
  assert.deepEqual(kinds(run(anchor(), strum([[600, LOW], [500, HIGH], [100, OPEN], [400, LOW]]))), ['start', 'up', 'broken/open']);
});

test('скольжение: до-диез 61 между ре и до 80 мс → broken/other', () => {
  assert.deepEqual(kinds(run(anchor(), strum([[600, LOW], [500, HIGH], [80, 61], [400, LOW]]))), ['start', 'up', 'broken/other']);
});

test('новый щипок на возврате к до → broken/pluck', () => {
  const fr = strum([[600, LOW], [500, HIGH], [400, LOW]]);
  fr.find((f) => f[0] === 1300)[1] = 0.08; // громкость скачком вверх — щипок
  const k = kinds(run(anchor(), fr));
  assert.deepEqual(k.slice(0, 3), ['start', 'up', 'broken/pluck']);
  assert.ok(!k.includes('done'));
});

test('тишина 150 мс между до и ре → broken/gap', () => {
  const fr = strum([[600, LOW], [500, HIGH], [400, LOW]]);
  for (const f of fr) if (f[0] >= 800 && f[0] < 950) f[2] = null;
  assert.deepEqual(kinds(run(anchor(), fr)).slice(0, 2), ['start', 'broken/gap']);
});

test('soft: возврат к до новым щипком через 400 мс после up → done; без soft → broken/pluck', () => {
  const fr = () => { const f = strum([[600, LOW], [400, HIGH], [400, LOW]]); f.find((x) => x[0] === 1200)[1] = 0.08; return f; };
  assert.deepEqual(kinds(run(anchor({ soft: true }), fr())), ['start', 'up', 'done']);
  assert.deepEqual(kinds(run(anchor(), fr())).slice(0, 3), ['start', 'up', 'broken/pluck']);
});

test('без щипка нота до не начинает якорь', () => {
  const fr = strum([[600, LOW]], { peak: 0.001, k: 1 });
  assert.deepEqual(run(anchor(), fr), []);
});

test('после done снова idle: второй якорь подряд засчитывается', () => {
  const a = anchor();
  const one = strum([[600, LOW], [500, HIGH], [400, LOW]]);
  const two = strum([[600, LOW], [500, HIGH], [400, LOW]]).map(([t, r, m]) => [t + 2000, r, m]);
  assert.deepEqual(kinds(run(a, [...one, ...two])), ['start', 'up', 'done', 'start', 'up', 'done']);
  assert.equal(a.stage(), 'idle');
});

test('лесенка: 60,61,62 → step, step, run; чужая нота → wrong и с начала', () => {
  const l = createLadder({ midis: [60, 61, 62], rounds: 2 });
  assert.deepEqual([60, 61, 62].map((m) => l.feed(m)), ['step', 'step', 'run']);
  assert.equal(l.runs(), 1);
  assert.equal(l.feed(60), 'step');
  assert.equal(l.feed(64), 'wrong');
  assert.equal(l.index(), 0);
  assert.equal(l.done(), false);
});

test('лесенка: повтор той же ноты не сбивает, первая нота посреди — начало заново', () => {
  const l = createLadder({ midis: [60, 61, 62], rounds: 1 });
  assert.equal(l.feed(60), 'step');
  assert.equal(l.feed(60), null);
  assert.equal(l.feed(61), 'step');
  assert.equal(l.feed(60), 'step');
  assert.equal(l.index(), 1);
  assert.deepEqual([61, 62].map((m) => l.feed(m)), ['step', 'run']);
  assert.equal(l.done(), true);
});

test('drillScore: 4 из 4 → 1; 2 из 4 → 0.4; 0 из 4 с попыткой → 0.3; без попыток → null', () => {
  assert.equal(drillScore(4, 4, true), 1);
  assert.equal(drillScore(2, 4, true), 0.4);
  assert.equal(drillScore(0, 4, true), 0.3);
  assert.equal(drillScore(0, 4, false), null);
});

// Как у настоящего микрофона (финальное ревью C1/I1): кадр 30 мс, нейлон затухает −12 дБ/с,
// «стук» пальцем 3 по затихшей струне — короткий всплеск громкости, на стыке нот 3 кадра без высоты.
const R = 30, DECAY = 10 ** (-12 * R / 1000 / 20);
/** parts — [мс, midi, всплеск громкости в начале части (доля пика) или 0]. Пустые кадры на стыке — gap. */
function real(parts, { at = 210, peak = 0.05, gap = 3 } = {}) {
  const out = [];
  for (let t = 0; t < at; t += R) out.push([t, 0.001, null]);
  let t = at, r = peak, first = true;
  for (const [ms, midi, burst] of parts) {
    if (!first) for (let i = 0; i < gap; i++, t += R) { out.push([t, r, null]); r *= DECAY; }
    if (burst) r = Math.max(r, burst * peak);
    for (const end = t + ms; t < end; t += R) { out.push([t, r, midi]); r *= DECAY; }
    first = false;
  }
  return out;
}

test('медленный якорь как дома: держит до 2,5 с, стук ре — всплеск 25 % пика, снятие — 15 %, 3 пустых кадра на стыках → засчитан', () => {
  const fr = real([[2500, LOW, 0], [600, HIGH, 0.25], [500, LOW, 0.15]]);
  assert.deepEqual(kinds(run(anchor(), fr)), ['start', 'up', 'done']);
});

test('новый щипок на возврате в 80 % силы первого (после 2,5 с) → broken/pluck', () => {
  const fr = real([[2500, LOW, 0], [600, HIGH, 0.25], [500, LOW, 0.8]]);
  assert.deepEqual(kinds(run(anchor(), fr)).slice(0, 3), ['start', 'up', 'broken/pluck']);
});

test('заминка планшета: кадр опоздал на 140 мс, высота в нём есть → не «звук пропал»', () => {
  const fr = real([[600, LOW, 0], [600, HIGH, 0.25], [500, LOW, 0]], { gap: 0 });
  for (const f of fr) if (f[0] >= 900) f[0] += 110; // после 900 мс все кадры сдвинуты: между двумя кадрами 140 мс
  assert.deepEqual(kinds(run(anchor(), fr)), ['start', 'up', 'done']);
});

test('тишина 5 кадров подряд (150 мс) посреди до → broken/gap', () => {
  const fr = real([[1200, LOW, 0]], { gap: 0 });
  for (const f of fr) if (f[0] >= 600 && f[0] < 750) f[2] = null;
  assert.deepEqual(kinds(run(anchor(), fr)), ['start', 'broken/gap']);
});
