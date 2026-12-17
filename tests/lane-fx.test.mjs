import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreak } from '../app/js/ui/visuals/lane-fx.js';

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
