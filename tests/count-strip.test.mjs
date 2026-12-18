import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countCells, cellState } from '../app/js/ui/count-strip-logic.js';

test('полоска счёта 4/4, два такта: «1 и 2 и 3 и 4 и» дважды', () => {
  const c = countCells({ beatsPerBar: 4, bars: 2 });
  assert.equal(c.length, 16);
  assert.deepEqual(c.slice(0, 8).map((x) => x.label), ['1', 'и', '2', 'и', '3', 'и', '4', 'и']);
  assert.deepEqual(c.slice(8, 10).map((x) => [x.label, x.bar, x.beat]), [['1', 1, 4], ['и', 1, 4.5]]);
  assert.ok(c.every((x) => x.and === (x.label === 'и')));
  assert.ok(c.every((x) => !x.entry));
});
test('полоска счёта 3/4 и 2/4: числа по размеру', () => {
  assert.deepEqual(countCells({ beatsPerBar: 3, bars: 2 }).filter((x) => !x.and).map((x) => x.label), ['1', '2', '3', '1', '2', '3']);
  assert.equal(countCells({ beatsPerBar: 2, bars: 4 }).length, 16);
});
test('затакт: клетка, где вступает первая нота, помечена', () => {
  const c = countCells({ beatsPerBar: 2, bars: 4, pickupBeats: [7.5] });
  assert.deepEqual(c.filter((x) => x.entry).map((x) => x.beat), [7.5]);
  const d = countCells({ beatsPerBar: 4, bars: 2, pickupBeats: [7, 7.5] });
  assert.deepEqual(d.filter((x) => x.entry).map((x) => x.beat), [7]);
});
test('состояние клетки: прошла, сейчас, впереди', () => {
  assert.equal(cellState(2, 1.9), 'next');
  assert.equal(cellState(2, 2), 'now');
  assert.equal(cellState(2, 2.49), 'now');
  assert.equal(cellState(2, 2.5), 'past');
});
