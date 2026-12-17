// Навыки: что выходит, что нет, и когда убрать подсказку (app/js/core/skills.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillId, recordSkill, hintFor, weakness, weakest, cleanSkills, SKILLS_MAX } from '../app/js/core/skills.js';

const D = '2026-12-17';
const times = (k, id, ok, n) => { for (let i = 0; i < n; i++) k = recordSkill(k, id, ok, D); return k; };

test('имена навыков', () => {
  assert.equal(skillId.note('2-1'), 'n:2-1');
  assert.equal(skillId.rhythm('ta ti-ti'), 'r:ta ti-ti');
  assert.equal(skillId.piece('elochka', 'yellow', [3, 4]), 's:elochka:yellow:3-4');
  assert.equal(skillId.chord('Em'), 'c:Em');
});
test('подсказка убирается после трёх верных подряд и возвращается после двух ошибок подряд', () => {
  let k = times({}, 'n:2-1', true, 2); assert.equal(hintFor(k, 'n:2-1'), 0);
  k = times(k, 'n:2-1', true, 1); assert.equal(hintFor(k, 'n:2-1'), 1);
  k = times(k, 'n:2-1', true, 6); assert.equal(hintFor(k, 'n:2-1'), 3);
  k = times(k, 'n:2-1', true, 9); assert.equal(hintFor(k, 'n:2-1'), 3, 'дальше «найди сам» некуда');
  k = times(k, 'n:2-1', false, 1); assert.equal(hintFor(k, 'n:2-1'), 3, 'одна ошибка — случайность');
  k = times(k, 'n:2-1', false, 1); assert.equal(hintFor(k, 'n:2-1'), 2);
  k = times(k, 'n:2-1', false, 20); assert.equal(hintFor(k, 'n:2-1'), 0);
  assert.equal(hintFor(k, 'n:1-0'), 0, 'незнакомое — с полной подсказкой');
});
test('запись не меняет прежний объект и помнит день', () => {
  const a = {}, b = recordSkill(a, 'n:1-0', true, D);
  assert.deepEqual(a, {}); assert.deepEqual(b['n:1-0'], { ok: 1, miss: 0, run: 1, hint: 0, last: D });
});
test('слабее то, что чаще не выходит и давно не игралось; незнакомое — первым', () => {
  const k = {
    a: { ok: 9, miss: 1, run: 5, hint: 2, last: D }, b: { ok: 3, miss: 7, run: -1, hint: 0, last: D },
    c: { ok: 9, miss: 1, run: 5, hint: 2, last: '2026-12-01' } };
  assert.deepEqual(weakest(k, ['a', 'b', 'c', 'd'], D, 4), ['d', 'c', 'b', 'a']);
  assert.deepEqual(weakest(k, ['a', 'b', 'c', 'd'], D, 2), ['d', 'c']);
  assert.ok(weakness({ ok: 1, miss: 0, last: '2027-01-30' }, D) >= 0, 'часы перевели назад');
  assert.ok(Number.isFinite(weakness({ ok: 1, miss: 0, last: '' }, D)), 'без даты');
});
test('в памяти не больше SKILLS_MAX записей: уходят самые давние', () => {
  const raw = {}; for (let i = 0; i < SKILLS_MAX + 20; i++) raw[`n:${i}`] = { ok: 1, miss: 0, run: 1, hint: 0, last: i < 20 ? '2026-01-01' : D };
  const k = cleanSkills(raw); assert.equal(Object.keys(k).length, SKILLS_MAX); assert.equal(k['n:0'], undefined); assert.ok(k['n:30']);
});
