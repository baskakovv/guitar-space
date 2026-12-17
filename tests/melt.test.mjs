import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMelt, meltLeftFinger } from '../app/js/steps/melt-logic.js';

// детерминированный «случайный» ряд
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('melt: верная нота растапливает, чужая — wrong, шесть льдинок → готово', () => {
  const m = createMelt({ targets: ['1-0', '3-0'], rounds: 6, rng: seq(0, 0.9, 0.1) });
  assert.equal(m.current(), '1-0');
  assert.equal(m.feed(55), 'wrong');          // G3 при цели 1-0
  assert.equal(m.feed(64), 'melt');           // E4
  assert.equal(m.isDone(), false);
  const cur = [];
  for (let i = 1; i < 6; i++) { cur.push(m.current()); assert.equal(m.feed(cur.at(-1) === '1-0' ? 64 : 55), 'melt'); }
  assert.equal(m.isDone(), true);
  assert.equal(m.feed(64), null);             // после конца нота ничего не значит
  assert.equal(m.score(), 6 / 7);
});

test('melt: две одинаковые цели подряд не встречаются при нескольких целях', () => {
  for (const r of [Math.random, seq(0), seq(0.99), seq(0.5, 0.2)]) {
    const m = createMelt({ targets: ['1-0', '3-0', '2-0'], rounds: 40, rng: r });
    let prev = null;
    while (!m.isDone()) {
      const c = m.current();
      assert.notEqual(c, prev);
      prev = c;
      m.feed({ '1-0': 64, '2-0': 59, '3-0': 55 }[c]);
    }
  }
});

test('melt: одна цель повторяется (2-1 = до, 60); fret-нота принимается как есть', () => {
  const m = createMelt({ targets: ['2-1'], rounds: 4 });
  for (let i = 0; i < 4; i++) { assert.equal(m.current(), '2-1'); assert.equal(m.feed(60), 'melt'); }
  assert.equal(m.isDone(), true);
  assert.equal(m.score(), 1);
});

test('melt: нота на полутон мимо — wrong, нечисло — null', () => {
  const m = createMelt({ targets: ['2-1'], rounds: 1 });
  assert.equal(m.feed(61), 'wrong');
  assert.equal(m.feed(NaN), null);
  assert.equal(m.feed(null), null);
  assert.equal(m.score(), 0.5);
});

test('melt: каким пальцем левой руки прижать (лад = палец, открытая — никаким)', () => {
  assert.equal(meltLeftFinger('1-0'), null);
  assert.equal(meltLeftFinger('2-1'), 1);
  assert.equal(meltLeftFinger('2-3'), 3);
  assert.equal(meltLeftFinger('2-7'), null);
});

test('meltBoard: гриф в льдине, если есть хоть одна цель с ладом', async () => {
  const { meltBoard } = await import('../app/js/steps/melt-logic.js');
  assert.equal(meltBoard(['1-0', '3-0']), false);
  assert.equal(meltBoard(['1-0', '2-1']), true);
});

test('подсказка на льду исчезает по мере успеха и возвращается после двух ошибок', async () => {
  const { meltMarks } = await import('../app/js/steps/melt-logic.js');
  assert.deepEqual(meltMarks('2-1', 0, 0), [{ sf: '2-1', finger: 1 }]);
  assert.deepEqual(meltMarks('2-1', 1, 0), [{ sf: '2-1' }]);
  assert.deepEqual(meltMarks('2-1', 2, 0), []); assert.deepEqual(meltMarks('2-1', 3, 1), []);
  assert.deepEqual(meltMarks('2-1', 3, 2), [{ sf: '2-1', finger: 1 }]);
});
