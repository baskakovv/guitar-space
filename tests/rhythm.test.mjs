// Ритм: такты, вагоны и оценка ударов (app/js/core/rhythm.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRhythm, wagons, judgeRhythm, judgeTaps, countWords } from '../app/js/core/rhythm.js';

test('четверти, половинные, восьмые, точка и целая заполняют такт ровно', () => {
  for (const p of ['ta ta ta ta', 'ta-a ta-a', 'ti-ti ti-ti ta sh', 'ta.ti ta-a', 'ta-a-a ta', 'ta-a-a-a']) assert.equal(parseRhythm(p).bars, 1, p);
  assert.equal(parseRhythm('ta-a-a ta ta ta', { meter: 3 }).bars, 2);
  assert.deepEqual(parseRhythm('ta ti-ti ta-a').onsets, [0, 1, 1.5, 2]);
});
test('неполный такт, нота через черту и неизвестный слог — понятная ошибка', () => {
  assert.throws(() => parseRhythm('ta ta ta'), /такт/); assert.throws(() => parseRhythm('ta ta ta ta-a ta ta ta'), /черт/); assert.throws(() => parseRhythm('ta бум'), /бум/); assert.throws(() => parseRhythm(''), /пуст/);
});
test('половинная занимает два вагона, две восьмые едут в одном, в паузе вагон пустой', () => {
  const w = wagons(parseRhythm('ta-a ti-ti sh'));
  assert.equal(w.length, 4); assert.deepEqual(w.map((x) => x.parts.length), [1, 1, 2, 1]);
  assert.equal(w[0].parts[0].from, undefined); assert.equal(w[1].parts[0].from, 0); assert.equal(w[3].parts[0].rest, true);
  assert.deepEqual(w.map((x) => [x.bar, x.beat]), [[0, 0], [0, 1], [0, 2], [0, 3]]);
});
test('четверть с точкой заходит в соседний вагон, а восьмая едет в его второй половине', () => {
  const w = wagons(parseRhythm('ta.ti ta-a')); assert.deepEqual(w[1].parts.map((p) => [p.dur, p.from ?? null]), [[0.5, 0], [0.5, null]]);
});
test('счёт вслух: «раз, два-и, три, четыре»', () => {
  assert.deepEqual(countWords(parseRhythm('ta ti-ti ta-a')), ['раз', 'два', 'и', 'три']); assert.deepEqual(countWords(parseRhythm('ta ta ta', { meter: 3 })), ['раз', 'два', 'три']);
});
const J = (taps, o = {}) => judgeRhythm([0, 1, 2, 3], taps, 1000, { startMs: 0, tol: 0.3, ...o });
test('вовремя, рано, поздно, мимо; касания до счёта и вторым пальцем верных не портят', () => {
  const r = J([-900, 0, 12, 1150, 1840]);
  assert.deepEqual(r.notes.map((n) => n.state), ['hit', 'late', 'early', 'miss']); assert.equal(r.extra, 1, 'второй палец вместе с первым — одно касание');
  assert.equal(r.accuracy, (1 + 0.5 + 0.5) / 4); assert.equal(r.notes[1].errMs, 150); assert.equal(r.notes[3].errMs, null);
});
test('ровная игра — сто процентов, тишина — ноль, порядок касаний не важен', () => {
  assert.equal(J([0, 1000, 2000, 3000]).accuracy, 1); assert.equal(J([]).accuracy, 0); assert.equal(J([3000, 0, 2000, 1000]).accuracy, 1);
});
test('одно касание не закрывает две ноты, быстрые восьмые различаются', () => {
  const r = judgeRhythm([0, 0.5, 1], [0, 480, 1000], 500, { startMs: 0, tol: 0.3 }); assert.deepEqual(r.notes.map((n) => n.state), ['hit', 'miss', 'hit']); assert.equal(r.extra, 1);
  assert.equal(judgeRhythm([0, 0.5, 1], [0, 250, 500], 500, { startMs: 0, tol: 0.3 }).accuracy, 1);
});
test('сбивчивое «молотилово» видно: лишние удары считаются', () => { const t = []; for (let x = 0; x < 3400; x += 100) t.push(x); assert.ok(J(t).extra > 20); });
test('стук двумя пальцами сразу не делает верные касания ошибками', async () => {
  const { judgeRhythm: j } = await import('../app/js/core/rhythm.js'); const on = [0, 1, 2, 3], taps = on.flatMap((b) => [b * 800, b * 800 + 15]);
  const r = j(on, taps, 800); assert.equal(r.accuracy, 1); assert.equal(r.extra, 0);
});

// ---- честный ритм: лишние удары внутри игры снижают оценку, хлопки на счёт — нет ----
test('пулемёт по четвертям не проходит: ниже половины', () => {
  const t = []; for (let x = 0; x < 3400; x += 100) t.push(x);
  const r = J(t);
  assert.ok(r.accuracy < 0.5, `точность ${r.accuracy}`);
  assert.ok(r.extraAt.length > 20);
});
test('хлопки вдвое чаще четвертей — ниже порога «хорошо» (0,6)', () => {
  const on = [0, 1, 2, 3, 4, 5, 6, 7], taps = []; for (let x = 0; x < 8000; x += 500) taps.push(x);
  const r = judgeRhythm(on, taps, 1000, { startMs: 0, tol: 0.3 });
  assert.ok(r.accuracy < 0.6, `точность ${r.accuracy}`);
  assert.deepEqual(r.extraAt.slice(0, 3), [0.5, 1.5, 2.5]);
});
test('один случайный лишний хлопок из восьми почти не снижает', () => {
  const on = [0, 1, 2, 3, 4, 5, 6, 7], taps = [...on.map((b) => b * 1000), 3500];
  assert.ok(judgeRhythm(on, taps, 1000, { startMs: 0, tol: 0.3 }).accuracy >= 0.85);
});
test('хлопки вместе со счётом до игры и после конца не считаются лишними', () => {
  const r = J([-4000, -3000, -2000, -1000, 0, 1000, 2000, 3000, 4500]);
  assert.equal(r.accuracy, 1); assert.deepEqual(r.extraAt, []);
});
test('экран планшета запаздывает ровно — сдвиг подстраивается сам (не больше 120 мс)', () => {
  const on = [0, 1, 2, 3, 4, 5], late = on.map((b) => b * 1000 + 115);
  assert.ok(judgeRhythm(on, late, 1000, { startMs: 0, tol: 0.3 }).accuracy < 0.6);
  const r = judgeTaps(on, late, 1000, { startMs: 0, tol: 0.3 });
  assert.equal(r.accuracy, 1); assert.equal(r.offsetMs, 115);
  assert.equal(judgeTaps(on, on.map((b) => b * 1000 + 250), 1000, { startMs: 0, tol: 0.3 }).offsetMs, 120);
  assert.equal(judgeTaps([0, 1], [110, 1110], 1000, { startMs: 0, tol: 0.3 }).offsetMs, 0); // мало касаний — не сдвигаем
});
