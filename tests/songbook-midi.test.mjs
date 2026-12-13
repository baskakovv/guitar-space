// Песенник: свой разбор MIDI (форматы 0 и 1) → нейтральная модель ParsedScore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readMidi } from '../app/js/songbook/midi-read.js';
import { smf, on, off, raw, tempo, timeSig, name, lyric } from './fixtures/midi-writer.mjs';

const Q = 480;
test('формат 0: темп 120, 4/4, три четверти 60/62/64 → одна дорожка, один такт', () => {
  const bytes = smf({ format: 0, tracks: [[tempo(0, 500000), timeSig(0, 4, 4),
    on(0, 0, 60), off(Q, 0, 60), on(0, 0, 62), off(Q, 0, 62), on(0, 0, 64), off(Q, 0, 64)]] });
  const m = readMidi(bytes, 'Песня.mid');
  assert.equal(m.tempo, 120);
  assert.equal(m.title, 'Песня');
  assert.equal(m.masterBars.length, 1);
  assert.deepEqual(m.masterBars[0], { num: 4, den: 4, lengthQ: 4, repeatStart: false, repeatCount: 0, voltas: 0, section: null, anacrusis: false });
  assert.equal(m.tracks.length, 1);
  assert.deepEqual(m.tracks[0].notes.map((n) => [n.bar, n.atQ, n.durQ, n.midi]), [[0, 0, 1, 60], [0, 1, 1, 62], [0, 2, 1, 64]]);
});
test('формат 1: дорожка «Мелодия» и ударные на 10-м канале; такты по размеру 3/4', () => {
  const bytes = smf({ format: 1, tracks: [
    [name(0, 'Кузнечик'), tempo(0, 600000), timeSig(0, 3, 4)],
    [name(0, 'Мелодия'), on(0, 0, 67), off(Q * 3, 0, 67), on(0, 0, 69), off(Q, 0, 69)],
    [name(0, 'Drums'), on(0, 9, 36), off(Q, 9, 36)],
  ] });
  const m = readMidi(bytes, 'x.mid');
  assert.equal(m.tempo, 100);
  assert.equal(m.title, 'Кузнечик');
  assert.deepEqual(m.tracks.map((t) => [t.name, t.drums]), [['Мелодия', false], ['Drums', true]]);
  assert.equal(m.masterBars.length, 2);
  assert.equal(m.masterBars[0].lengthQ, 3);
  assert.deepEqual(m.tracks[0].notes.map((n) => [n.bar, n.atQ, n.durQ]), [[0, 0, 3], [1, 0, 1]]);
});
test('running status и note-on с velocity 0 вместо note-off', () => {
  const bytes = smf({ format: 0, tracks: [[on(0, 0, 60), raw(Q, 60, 0), raw(0, 62, 90), raw(Q * 2, 62, 0)]] });
  assert.deepEqual(readMidi(bytes, 'a.mid').tracks[0].notes.map((n) => [n.atQ, n.durQ, n.midi]), [[0, 1, 60], [1, 2, 62]]);
});
test('слог (мета 0x05) в тик ноты попадает в её lyric; без темпа tempo = null', () => {
  const bytes = smf({ format: 0, tracks: [[lyric(0, 'Ку-'), on(0, 0, 60), off(Q, 0, 60), lyric(0, 'зне'), on(0, 0, 62), off(Q, 0, 62)]] });
  const m = readMidi(bytes, 'a.mid');
  assert.deepEqual(m.tracks[0].notes.map((n) => n.lyric), ['Ку-', 'зне']);
  assert.equal(m.tempo, null);
});
test('не MIDI — понятная ошибка', () => {
  assert.throws(() => readMidi(new Uint8Array([0, 1, 2]), 'a.mid'), /не MIDI/);
});

// --- финальная проверка ---
test('финал: смена размера в MIDI — такт 1/4 (затакт), дальше 3/4', () => {
  const Q = 480;
  const bytes = smf({ format: 0, tracks: [[timeSig(0, 1, 4), on(0, 0, 59), off(Q, 0, 59), timeSig(0, 3, 4),
    on(0, 0, 64), off(Q, 0, 64), on(0, 0, 62), off(Q, 0, 62), on(0, 0, 60), off(Q, 0, 60), on(0, 0, 64), off(Q * 3, 0, 64)]] });
  const m = readMidi(bytes, 'a.mid');
  assert.deepEqual(m.masterBars.map((b) => [b.num, b.den, b.lengthQ]), [[1, 4, 1], [3, 4, 3], [3, 4, 3]]);
  assert.deepEqual(m.tracks[0].notes.map((n) => [n.bar, n.atQ, n.midi]), [[0, 0, 59], [1, 0, 64], [1, 1, 62], [1, 2, 60], [2, 0, 64]]);
});
test('финал: битый MIDI с нотой на огромном тике — понятная ошибка, а не зависание', () => {
  const bytes = smf({ format: 0, division: 1, tracks: [[on(0, 0, 60), off(0x0fffffff, 0, 60)]] });
  const t0 = Date.now();
  assert.throws(() => readMidi(bytes, 'a.mid'), /слишком длинн/);
  assert.ok(Date.now() - t0 < 1000);
});
