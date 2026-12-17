// Длительность занятия: папа выбирает 5, 10 или 15 минут, отдых предлагаем между частями урока (app/js/core/session.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { touchSession, restDue, SESSION_MIN, REST_GAP_MS } from '../app/js/core/session.js';
const MIN = 60000;
test('отдых предлагаем, когда время вышло, один раз за занятие и только между частями урока', () => {
  const s = touchSession(null, 0); assert.equal(restDue(s, { nowMs: 9 * MIN, limitMin: 10, from: 'new', to: 'game' }), false);
  assert.equal(restDue(s, { nowMs: 10 * MIN, limitMin: 10, from: 'new', to: 'new' }), false);
  assert.equal(restDue(s, { nowMs: 10 * MIN, limitMin: 10, from: 'new', to: 'game' }), true);
  assert.equal(restDue(s, { nowMs: 10 * MIN, limitMin: 10, from: 'song', to: 'final' }), false, 'до конца одна сцена — не прерываем');
  assert.equal(restDue({ ...s, asked: true }, { nowMs: 30 * MIN, limitMin: 10, from: 'new', to: 'game' }), false);
  assert.deepEqual(SESSION_MIN, [5, 10, 15]);
});
test('после перерыва начинается новое занятие, часы назад ничего не ломают', () => {
  let s = touchSession(null, 0); s = touchSession({ ...s, asked: true }, 2 * MIN); assert.equal(s.startMs, 0); assert.equal(s.asked, true);
  s = touchSession(s, 2 * MIN + REST_GAP_MS + 1); assert.equal(s.startMs, 2 * MIN + REST_GAP_MS + 1); assert.equal(s.asked, false);
  assert.equal(touchSession({ startMs: 100 * MIN, lastMs: 100 * MIN, asked: false }, 5 * MIN).startMs, 5 * MIN);
});
