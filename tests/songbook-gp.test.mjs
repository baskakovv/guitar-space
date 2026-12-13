// Песенник: Guitar Pro (через alphaTab) → нейтральная модель ParsedScore. Ноты строим сами (AlphaTex), чужих файлов нет.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAlphaTab } from '../app/js/songbook/alphatab.js';
import { fixMojibake, scoreToModel, readGuitarPro } from '../app/js/songbook/gp-read.js';

const at = await loadAlphaTab();
const fromTex = (tex) => { const imp = new at.importer.AlphaTexImporter(); imp.initFromString(tex, new at.Settings()); return imp.readScore(); };

test('fixMojibake: GP5 хранит имена в cp1251 — чиним, нормальные строки не трогаем', () => {
  assert.equal(fixMojibake('Ìåëîäèÿ'), 'Мелодия');
  assert.equal(fixMojibake('Melody'), 'Melody');
  assert.equal(fixMojibake('Мелодия'), 'Мелодия');
  assert.equal(fixMojibake(''), '');
  assert.equal(fixMojibake(undefined), '');
});

const TEX = `\\title "T" \\tempo 90
\\track "Melody"
\\ts 3 4 \\ro 0.1.4 2.1.4 3.1.4 | \\rc 2 0.1.2 r.8 2.1.8 | 0.2.4 1.2.4 3.2.4
\\track "Drums"
\\instrument percussion
r.4 r.4 r.4 | r.4 r.4 r.4 | r.4 r.4 r.4`;

test('scoreToModel: темп, размер, длина такта, повторы, ударные', () => {
  const m = scoreToModel(fromTex(TEX));
  assert.equal(m.title, 'T');
  assert.equal(m.tempo, 90);
  assert.equal(m.masterBars[0].num, 3);
  assert.equal(m.masterBars[0].den, 4);
  assert.equal(m.masterBars[0].lengthQ, 3);
  assert.equal(m.masterBars[0].repeatStart, true);
  assert.equal(m.masterBars[1].repeatCount, 2);
  assert.equal(m.masterBars[1].repeatStart, false);
  assert.equal(m.tracks[0].name, 'Melody');
  assert.equal(m.tracks[0].drums, false);
  assert.equal(m.tracks[1].drums, true);
});
test('scoreToModel: ноты — высота, начало и длительность в четвертях, такт; паузы не попадают', () => {
  const notes = scoreToModel(fromTex(TEX)).tracks[0].notes;
  assert.deepEqual(notes[0], { bar: 0, atQ: 0, durQ: 1, midi: 64, voice: 0, tieDest: false, grace: false, lyric: null });
  const bar1 = notes.filter((n) => n.bar === 1);
  assert.deepEqual(bar1.map((n) => [n.atQ, n.durQ, n.midi]), [[0, 2, 64], [2.5, 0.5, 66]]);
});
test('readGuitarPro: мусор вместо файла — понятная ошибка', () => {
  assert.throws(() => readGuitarPro(new Uint8Array([1, 2, 3]), at), /Не получилось прочитать/);
});
