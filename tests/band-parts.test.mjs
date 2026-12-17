// Партии музыкантов: барабаны, контрабас, скрипка, клавиши из аккордов и стиля песни (app/js/core/band.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadSong, kidRange, timeline } from '../app/js/core/song.js';
import { STYLES, MUSICIANS, bandParts, bandStyle, musiciansOf, chordTones } from '../app/js/core/band.js';
import { emptyState, completeLesson } from '../app/js/store/progress.js';

const quarter = (n) => Array.from({ length: n }, () => ({ sf: '1-0', d: 1 }));
const song = (meter, chords, extra = {}) => { const bar = quarter(meter), n = chords.length, bars = { green: Array(n).fill(bar), yellow: Array(n).fill(bar), red: Array(n).fill(bar) }; return loadSong({ id: 'x', title: 'x', meter: [meter, 4], tempo: { green: 60, yellow: 60, red: 60 }, form: chords.map((_, i) => i), chords, accompaniment: {}, pickup: false, bars, ...extra }); };
const at = (parts, beat, inst) => parts.filter((p) => Math.abs(p.beat - beat) < 1e-6 && p.inst === inst);
const hits = (parts, beat) => at(parts, beat, 'drums').map((p) => p.hit).sort();
const files = readdirSync('app/content/songs').map((f) => loadSong(JSON.parse(readFileSync(`app/content/songs/${f}`, 'utf8'))));

test('звуки аккорда', () => {
  assert.deepEqual(chordTones('C'), [0, 4, 7]); assert.deepEqual(chordTones('Am'), [9, 0, 4]); assert.deepEqual(chordTones('G7'), [7, 11, 2, 5]); assert.deepEqual(chordTones('F#m'), [6, 9, 1]); assert.deepEqual(chordTones('Bb'), [10, 2, 5]); assert.throws(() => chordTones('H'), /аккорд/);
});
test('марш: бочка на сильную долю, малый на слабую, бас — основной тон, клавиши — между', () => {
  const p = bandParts(song(4, ['C', 'G7', 'C']), 'green', {}, MUSICIANS); assert.ok(hits(p, 4).includes('kick')); assert.ok(hits(p, 5).includes('snare')); assert.ok(!hits(p, 5).includes('kick'));
  assert.equal(at(p, 4, 'bass')[0].midi % 12, 0); assert.equal(at(p, 8, 'bass')[0].midi % 12, 7); assert.equal(at(p, 6, 'bass')[0].midi % 12, 7, 'на третью долю — квинта'); assert.equal(at(p, 5, 'keys').length, 3); assert.equal(at(p, 4, 'keys').length, 0);
  assert.ok(p.every((x) => x.beat >= 4), 'во время счёта оркестр молчит'); assert.deepEqual(p.map((x) => x.beat), p.map((x) => x.beat).sort((a, b) => a - b));
});
test('вальс: «ум-ца-ца»', () => {
  const p = bandParts(song(3, ['C', 'F', 'C']), 'green', {}, MUSICIANS); assert.ok(hits(p, 3).includes('kick')); assert.equal(at(p, 3, 'bass').length, 1); assert.equal(at(p, 4, 'bass').length, 0); assert.equal(at(p, 4, 'keys').length, 3); assert.equal(at(p, 5, 'keys').length, 3); assert.equal(at(p, 3, 'keys').length, 0);
});
test('колыбельная: без бочки и малого, клавиши переливаются', () => {
  const p = bandParts(song(4, ['C', 'Am', 'C'], { band: { style: 'lullaby' } }), 'green', {}, MUSICIANS); assert.ok(!p.some((x) => ['kick', 'snare'].includes(x.hit))); assert.equal(new Set(p.filter((x) => x.inst === 'keys' && x.beat < 8).map((x) => x.beat)).size, 4);
});
test('стиль: из песни, иначе по размеру; ошибка в стиле названа', () => {
  assert.equal(bandStyle(song(3, ['C'])), 'waltz'); assert.equal(bandStyle(song(4, ['C'])), 'march'); assert.equal(bandStyle(song(4, ['C'], { band: { style: 'dance' } })), 'dance'); assert.deepEqual(STYLES, ['march', 'waltz', 'lullaby', 'dance']);
  assert.throws(() => song(4, ['C'], { band: { style: 'техно' } }), /стиль/); assert.throws(() => song(4, ['C'], { band: { style: 'waltz' } }), /стиль/); assert.throws(() => song(4, ['H']), /аккорд/i);
});
test('играют только спасённые; песня без аккордов — одни барабаны; этюд — никто', () => {
  const s = song(4, ['C', 'C']); assert.deepEqual([...new Set(bandParts(s, 'green', {}, ['bass']).map((p) => p.inst))], ['bass']); assert.deepEqual(bandParts(s, 'green', {}, []), []);
  assert.deepEqual([...new Set(bandParts(song(4, [null, null]), 'green', {}, MUSICIANS).map((p) => p.inst))], ['drums']); for (const e of files.filter((f) => f.kind === 'etude')) assert.deepEqual(bandParts(e, 'green', {}, MUSICIANS), []);
});
test('два аккорда в такте делят его пополам', () => {
  const p = bandParts(song(4, ['C G7', 'C']), 'green', {}, ['bass', 'violin']); assert.equal(at(p, 4, 'bass')[0].midi % 12, 0); assert.equal(at(p, 6, 'bass')[0].midi % 12, 7); assert.equal(at(p, 6, 'violin').length, 1);
});
test('никто не играет в регистре ребёнка: все песни, уровни, музыканты', () => {
  for (const s of files) for (const level of Object.keys(s.bars)) { const [lo, hi] = kidRange(s, level); for (const p of bandParts(s, level, {}, MUSICIANS)) if (p.inst !== 'drums') { assert.ok(p.midi < lo - 1 || p.midi > hi + 1, `${s.id} ${level} ${p.inst} ${p.midi} в [${lo}, ${hi}]`); const r = { bass: [26, 52], violin: [59, 96], keys: [48, 93] }[p.inst]; assert.ok(p.midi >= r[0] && p.midi <= r[1], `${s.id} ${p.inst} ${p.midi}`); } }
});
test('в затакте молчат, кусочек играет только свои такты и стоит на своих долях', () => {
  const s = files.find((f) => f.id === 'elochka'), all = bandParts(s, 'green', {}, MUSICIANS), tl = timeline(s, 'green'); assert.ok(all.every((p) => p.beat >= tl.countInBeats)); assert.ok(all.every((p) => p.beat + p.durBeats <= tl.totalBeats + 1e-6));
  const part = bandParts(s, 'green', { bars: [2, 3] }, MUSICIANS), one = timeline(s, 'green', { bars: [2, 3] }); assert.ok(part.length && part.every((p) => p.beat >= one.countInBeats && p.beat < one.totalBeats)); assert.ok(hits(part, one.countInBeats).includes('kick'));
});
test('у целой песни есть концовка: последний такт — общий удар и долгие ноты', () => {
  const p = bandParts(song(4, ['C', 'G7', 'C']), 'green', {}, MUSICIANS); assert.ok(hits(p, 12).includes('crash')); assert.equal(p.filter((x) => x.beat > 12).length, 0); assert.ok(at(p, 12, 'bass')[0].durBeats >= 3);
  assert.ok(!bandParts(song(4, ['C', 'G7', 'C']), 'green', { bars: [0, 2] }, MUSICIANS).some((x) => x.hit === 'crash'), 'у кусочка концовки нет');
});
test('музыкант спасён, когда его планета пройдена целиком', () => {
  const planets = { planets: [{ id: 'a', lessons: ['K1', 'K2'], musician: 'drums' }, { id: 'b', lessons: ['Z1'], musician: 'violin' }, { id: 'c', lessons: ['K3'] }] };
  let s = emptyState(); assert.deepEqual(musiciansOf(s, planets), []); s = completeLesson(s, 'K1', 3, '2026-12-17'); assert.deepEqual(musiciansOf(s, planets), []); s = completeLesson(s, 'K2', 1, '2026-12-17'); assert.deepEqual(musiciansOf(s, planets), ['drums']); s = completeLesson(completeLesson(s, 'Z1', 1, '2026-12-17'), 'K3', 1, '2026-12-17'); assert.deepEqual(musiciansOf(s, planets), ['drums', 'violin']);
});
