import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreak, createMissTracker } from '../app/js/ui/visuals/lane-fx.js';

test('серия: плашка на 5, 10; неверная нота и пропуск обнуляют', () => {
  const s = createStreak();
  assert.deepEqual([1, 2, 3, 4].map(() => s.hit()), [null, null, null, null]);
  assert.equal(s.hit(), 5);
  assert.deepEqual([1, 2, 3, 4].map(() => s.hit()), [null, null, null, null]);
  assert.equal(s.hit(), 10);
  assert.equal(s.count, 10);
  s.wrong();
  assert.equal(s.count, 0);
  for (let i = 0; i < 4; i++) s.hit();
  assert.equal(s.hit(), 5, 'после неверной ноты счёт заново');
  s.miss();
  assert.equal(s.count, 0, 'пропуск тоже обнуляет');
});

test('просроченные ноты: без отметки, старше grace; каждая выдаётся один раз', () => {
  const evs = [0, 1, 2, 3].map((beat) => ({ beat }));
  const states = new Map([[1, 'hit']]);
  const t = createMissTracker();
  assert.deepEqual(t.since(evs, states, 3.5, 1), [0, 2]);
  assert.deepEqual(t.since(evs, states, 3.5, 1), []);
  assert.deepEqual(t.since(evs, states, 5, 1), [3]);
});
