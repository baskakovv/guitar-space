// Гриф на сцене песни: нужен ли и сколько ладов.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hintFrets } from '../app/js/ui/visuals/fret-hint-logic.js';

test('hintFrets: открытые — 0; лады до 5 — 5; песенник с 7-м ладом — 7; паузы и аккорды учтены', () => {
  const song = (lv) => ({ bars: { green: [[{ sf: '1-0', d: 2 }, { rest: true, d: 2 }]], yellow: [[{ sf: ['2-1', '1-0'], d: 4 }]], red: [[{ sf: '1-7', d: 4 }]], ...lv } });
  assert.deepEqual([hintFrets(song(), 'green'), hintFrets(song(), 'yellow'), hintFrets(song(), 'red')], [0, 5, 7]);
});
