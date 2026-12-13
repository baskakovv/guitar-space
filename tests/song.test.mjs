import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSong, syllable, timeline, orchestra, kidRange } from '../app/js/core/song.js';
import { sfToMidi, midiToName } from '../app/js/core/notes.js';

const read = id => JSON.parse(readFileSync(`app/content/songs/${id}.json`, 'utf8'));
const el = loadSong(read('elochka'));

test('эталон Ёлочки (нотная запись Викисклада, до мажор)', () => {
  const red = el.bars.red.flat().filter(n => !n.rest).map(n => midiToName(sfToMidi(n.sf)).latin).join(' ');
  assert.equal(red, el.reference);
});
test('🟢 Ёлочки только 1-0 и 3-0 и совпадает с red по ритму', () => {
  for (let i = 0; i < 10; i++) assert.deepEqual(el.bars.green[i].map(n => n.d), el.bars.red[i].map(n => n.d));
  assert.ok(el.bars.green.flat().every(n => n.rest || ['1-0', '3-0'].includes(n.sf)));
});
test('🟢: «в» там, где red ≥ E4, «н» там, где ниже', () => {
  let checked = 0;
  for (let i = 0; i < 10; i++) el.bars.red[i].forEach((r, j) => {
    const g = el.bars.green[i][j];
    assert.equal(!!r.rest, !!g.rest);
    if (r.rest) return;
    assert.equal(sfToMidi(r.sf) >= 64, g.sf === '1-0', `такт ${i} нота ${j}`);
    checked++;
  });
  assert.equal(checked, 30);
});
test('затакт и счёт', () => {
  const t = timeline(el, 'green');
  assert.equal(t.countInBeats, 2);
  assert.equal(t.events[0].beat, 1.5);
  assert.equal(t.events[1].beat, 2);
});
test('длина формы Ёлочки', () => {
  const t = timeline(el, 'green');
  assert.equal(t.totalBeats, 2 + 12 * 2);
  const last = t.events.at(-1);
  assert.equal(t.totalBeats, last.beat + 2); // конец 2: та + пауза
  const clicks = orchestra(el, 'green').filter(e => e.voice === 'click');
  assert.equal(clicks.at(-1).beat, 25);
});
test('bars [0,2]: totalBeats = конец последнего события', () => {
  const t = timeline(el, 'green', { bars: [0, 2] });
  assert.equal(t.totalBeats, 2 + 4);
  const last = t.events.at(-1);
  assert.equal(t.totalBeats, last.beat + last.durBeats);
});
test('диапазон тактов и countInBars', () => {
  const t = timeline(el, 'green', { countInBars: 2, bars: [1, 2] });
  assert.equal(t.countInBeats, 4);
  assert.equal(t.events[0].beat, 4);
  assert.equal(t.events[0].formIdx, 1);
  assert.equal(t.totalBeats, 4 + 4);
});
test('битый такт → ошибка с номером', () => {
  const bad = JSON.parse(readFileSync('tests/fixtures/song-bad.json', 'utf8'));
  assert.throws(() => loadSong(bad), /Песня bad, уровень green, такт 1/);
});
test('неразбираемый sf → ошибка', () => {
  const s = read('jingle'); s.bars.green[0][0].sf = '9-9';
  assert.throws(() => loadSong(s), /такт 0/);
});
for (const id of ['pozyvnye', 'elochka', 'jingle']) for (const lv of ['green', 'yellow', 'red'])
  test(`оркестр не лезет в партию ребёнка: ${id} ${lv}`, () => {
    const s = loadSong(read(id)); const [lo, hi] = kidRange(s, lv);
    assert.ok(orchestra(s, lv).filter(e => e.voice !== 'click').every(e => e.midi < lo - 1 || e.midi > hi + 1));
  });
test('оркестр: клики, мелодия только на green, бас в 36–47', () => {
  const g = orchestra(el, 'green'), y = orchestra(el, 'yellow');
  const clicks = g.filter(e => e.voice === 'click');
  assert.equal(clicks[0].beat, 0); assert.equal(clicks[0].accent, true);
  assert.equal(clicks[1].accent, false); assert.equal(clicks[2].accent, true);
  assert.ok(g.some(e => e.voice === 'melody'));
  assert.ok(!y.some(e => e.voice === 'melody'));
  const bass = g.filter(e => e.voice === 'bass');
  assert.ok(bass.length > 0 && bass.every(e => e.midi >= 36 && e.midi <= 47));
  assert.equal(bass[0].midi, 36); assert.equal(bass[0].beat, 2);
  const pz = orchestra(loadSong(read('pozyvnye')), 'green').filter(e => e.voice === 'pad');
  assert.deepEqual([...new Set(pz.map(e => e.midi))].sort(), [76, 83]);
});
test('слоги', () => {
  assert.equal(syllable(0.5), 'ти'); assert.equal(syllable(1), 'та');
  assert.equal(syllable(1.5), 'та·'); assert.equal(syllable(2), 'та-а');
  assert.equal(syllable(3), 'та-а-а'); assert.equal(syllable(4), 'та-а-а-а');
});
test('Позывные: у уровней разное число тактов', () => {
  const p = loadSong(read('pozyvnye'));
  assert.equal(timeline(p, 'green').totalBeats, 4 + 16);
  assert.equal(timeline(p, 'red').totalBeats, 4 + 28);
});

// --- песенник (Task 7): подыгрывание из файла и слоги ---
const sbSong = (o = {}) => loadSong({
  id: 'custom:test', title: 'Т', meter: [2, 4], key: '', tempo: { green: 60, yellow: 60, red: 80 },
  bars: { green: [[{ sf: '1-0', d: 2 }], [{ sf: '2-0', d: 2 }]], yellow: [[{ sf: '1-0', d: 1, syl: 'Ку-' }, { sf: '1-1', d: 1 }], [{ sf: '2-0', d: 2 }]], red: [[{ sf: '1-0', d: 2 }], [{ sf: '2-0', d: 2 }]] },
  accompaniment: { melody: 'yellow', melodyShift: 12, bass: false, pad: [] },
  extra: [{ name: 'Bass', bars: [[{ at: 0.5, d: 1, midi: 45 }], [{ at: 0, d: 2, midi: 50 }]] }],
  ...o,
});
test('orchestra: подыгрывание из файла (extra) — на своём месте после счёта', () => {
  const s = sbSong();
  const ex = orchestra(s, 'yellow').filter((o) => o.voice === 'extra');
  const { countInBeats } = timeline(s, 'yellow');
  assert.deepEqual(ex.map((o) => [o.beat, o.durBeats, o.midi]), [[countInBeats + 0.5, 1, 45], [countInBeats + 2, 2, 50]]);
  assert.ok(ex.every((o) => o.accent === false));
});
test('orchestra: кусок bars [1, 1] — только подыгрывание второго такта', () => {
  const ex = orchestra(sbSong(), 'yellow', { bars: [1, 1] }).filter((o) => o.voice === 'extra');
  assert.deepEqual(ex.map((o) => o.midi), [50]);
});
test('timeline: слог из песенника (syl) переносится в событие', () => {
  const ev = timeline(sbSong(), 'yellow').events;
  assert.equal(ev[0].syl, 'Ку-');
  assert.equal(ev[1].syl, undefined);
});
