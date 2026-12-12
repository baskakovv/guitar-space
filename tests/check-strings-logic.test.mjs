import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStringCheck, needsDad } from '../app/js/steps/check-strings-logic.js';
import { OPEN_STRINGS, midiToFreq } from '../app/js/core/notes.js';

const freqOf = (s) => midiToFreq(OPEN_STRINGS[s - 1].midi);
const shifted = (s, cents) => freqOf(s) * 2 ** (cents / 1200);
/** Пять замеров одной атаки подряд; возвращает последний ответ. */
function pluck(c, freq, t0 = 0) {
  let r;
  for (let i = 0; i < 5; i++) r = c.feed({ freq, tMs: t0 + i * 50 });
  return r;
}

test('шестая на +10 центов → ok, дальше пятая', () => {
  const c = createStringCheck({ now: () => 0 });
  assert.equal(c.current(), 6);
  const r = pluck(c, shifted(6, 10));
  assert.equal(r.verdict, 'ok'); assert.equal(r.string, 6);
  assert.equal(c.current(), 5);
});
test('+40 → warn, +150 → off', () => {
  const c = createStringCheck({ now: () => 0 });
  assert.equal(pluck(c, shifted(6, 40)).verdict, 'warn');
  assert.equal(pluck(c, shifted(5, 150), 1000).verdict, 'off');
});
test('вердикт не раньше пятого замера', () => {
  const c = createStringCheck({ now: () => 0 });
  for (let i = 0; i < 4; i++) assert.equal(c.feed({ freq: shifted(6, 5), tMs: i * 50 }).verdict, null);
  assert.equal(c.feed({ freq: shifted(6, 5), tMs: 200 }).verdict, 'ok');
});
test('шестая, услышанная на октаву выше (164,8 Гц) → ok', () => {
  const c = createStringCheck({ now: () => 0 });
  assert.equal(pluck(c, 164.81).verdict, 'ok');
});
test('выброс на октаву среди замеров не ломает нижнюю медиану', () => {
  const c = createStringCheck({ now: () => 0 });
  const f = shifted(6, 5);
  let r;
  [f, f * 2, f, f, f].forEach((fr, i) => { r = c.feed({ freq: fr, tMs: i * 50 }); });
  assert.equal(r.verdict, 'ok');
});
test('тишина дольше 8 с → silent один раз на струну', () => {
  const c = createStringCheck({ now: () => 0 });
  assert.equal(c.tick(7999), null);
  assert.equal(c.tick(8001), 'silent');
  assert.equal(c.tick(20000), null);
  c.skip(20000);
  assert.equal(c.current(), 5);
  assert.equal(c.tick(25000), null); // время на новой струне идёт с пропуска
  assert.equal(c.tick(28001), 'silent');
});
test('summary и needsDad', () => {
  const c = createStringCheck({ now: () => 0 });
  pluck(c, shifted(6, 0));            // 6 ok
  pluck(c, shifted(5, 40), 1000);     // 5 warn
  pluck(c, shifted(4, 150), 2000);    // 4 off
  c.skip();                           // 3 silent
  pluck(c, shifted(2, 0), 3000);      // 2 ok
  pluck(c, shifted(1, 0), 4000);      // 1 ok
  assert.equal(c.isDone(), true);
  assert.equal(c.current(), null);
  assert.deepEqual(c.summary(), { ok: [6, 2, 1], warn: [5], off: [4], silent: [3] });
  assert.equal(needsDad(c.summary()), true);
  assert.equal(needsDad({ ok: [6, 5, 4, 3, 2, 1], warn: [], off: [], silent: [] }), false);
});

test('пять замеров дальше 300 центов подряд → off, а не silent', () => {
  const c = createStringCheck({ now: () => 0 });
  const r = pluck(c, shifted(6, 400)); // 450 центов вверх: не октава
  assert.equal(r.verdict, 'off');
  assert.equal(c.current(), 5);
  assert.equal(c.summary().off[0], 6);
});
test('далёкие замеры не копятся через паузу и сбрасываются нормальным', () => {
  const c = createStringCheck({ now: () => 0 });
  for (let i = 0; i < 4; i++) assert.equal(c.feed({ freq: shifted(6, 400), tMs: i * 50 }).verdict, null);
  assert.equal(c.feed({ freq: shifted(6, 5), tMs: 250 }).verdict, null); // нормальный замер прервал серию
  for (let i = 0; i < 4; i++) assert.equal(c.feed({ freq: shifted(6, 400), tMs: 3000 + i * 50 }).verdict, null);
  assert.equal(c.current(), 6);
});
test('часы без now: tick без начала отсчёта не срабатывает сразу', () => {
  const c = createStringCheck();
  assert.equal(c.tick(100000), null); // первый вызов запускает часы
  assert.equal(c.tick(108001), 'silent');
});
test('skip(tMs) запускает отсчёт новой струны от tMs', () => {
  const c = createStringCheck();
  c.skip(50000);
  assert.equal(c.tick(57000), null);
  assert.equal(c.tick(58001), 'silent');
});
test('звон прежней струны не засчитывается следующей как off', () => {
  const c = createStringCheck({ now: () => 0 });
  assert.equal(pluck(c, shifted(6, 10)).verdict, 'ok');
  for (let i = 0; i < 20; i++) assert.equal(c.feed({ freq: shifted(6, 10), tMs: 250 + i * 50 }).verdict, null); // 6-я ещё звенит
  assert.equal(c.current(), 5);
  assert.equal(pluck(c, shifted(5, 0), 3000).verdict, 'ok'); // пауза → новая атака принимается
});
test('звон не засчитывается и после паузы микрофона (звоночек), пока не прошло 2,5 с', () => {
  const c = createStringCheck({ now: () => 0 });
  assert.equal(pluck(c, shifted(6, 0)).verdict, 'ok'); // вердикт на 200 мс
  for (let i = 0; i < 10; i++) assert.equal(c.feed({ freq: shifted(5, 400), tMs: 1000 + i * 50 }).verdict, null); // звон после паузы 800 мс
  assert.equal(c.current(), 5);
});
test('сыграна пятая вместо шестой: verdict null + wrong:5, шестая не краснеет', () => {
  const c = createStringCheck({ now: () => 0 });
  let r;
  for (let i = 0; i < 10; i++) r = c.feed({ freq: shifted(5, 10), tMs: i * 50 });
  assert.equal(r.verdict, null); assert.equal(r.wrong, 5);
  assert.equal(c.current(), 6);
  assert.deepEqual(c.summary().off, []);
});
test('далёкая высота, не совпадающая ни с одной струной (+400 центов) остаётся off', () => {
  const c = createStringCheck({ now: () => 0 });
  const r = pluck(c, shifted(6, 400));
  assert.equal(r.verdict, 'off'); assert.equal(r.wrong, undefined);
});
test('совпадение с чужой струной через октаву (ми первой при ожидании шестой) → wrong:1', () => {
  const c = createStringCheck({ now: () => 0 });
  const r = pluck(c, shifted(1, 0));
  assert.equal(r.wrong, 1); assert.equal(r.verdict, null);
});
test('неясное совпадение (две чужие струны) не даёт ни off, ни wrong; тишина → silent', () => {
  const c = createStringCheck({ now: () => 0, wrongCents: 400 });
  let r;
  for (let i = 0; i < 10; i++) r = c.feed({ freq: shifted(6, 500), tMs: i * 50 });
  assert.equal(r.verdict, null); assert.equal(r.wrong, undefined);
  assert.equal(c.current(), 6);
  assert.equal(c.tick(9000), 'silent');
});
