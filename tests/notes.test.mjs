import test from 'node:test'; import assert from 'node:assert/strict';
import { midiToFreq, freqToMidi, midiToName, sfToMidi, parseSF, OPEN_STRINGS, stringColor } from '../app/js/core/notes.js';
test('частоты', () => {
  assert.equal(midiToFreq(69), 440);
  assert.ok(Math.abs(freqToMidi(82.41) - 40) < 0.01);
});
test('струна-лад', () => {
  assert.deepEqual(parseSF('2-3'), { string: 2, fret: 3 });
  assert.equal(sfToMidi('1-5'), 69); assert.equal(sfToMidi('3-2'), 57); assert.equal(sfToMidi('6-0'), 40);
  assert.deepEqual(OPEN_STRINGS.map(s => s.midi), [64, 59, 55, 50, 45, 40]);
});
test('имена и цвета', () => {
  assert.deepEqual(midiToName(60), { letter: 'C', sharp: false, octave: 4, latin: 'C4', solfege: 'до', color: '#ff4d4d' });
  assert.equal(midiToName(66).latin, 'F#4');
  assert.equal(stringColor(3), '#4cc9f0'); assert.equal(stringColor(1), '#ffd60a');
});
test('parseSF отвергает мусор', () => { assert.throws(() => parseSF('7-1')); assert.throws(() => parseSF('a')); });
