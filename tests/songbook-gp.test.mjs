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
test('приёмы из файла: молоточек, сдёргивание и подтяжка доходят до песни', async () => {
  const { buildSong } = await import('../app/js/songbook/arrange.js');
  const m = scoreToModel(fromTex('\\track "Melody"\n\\ts 4 4 1.2{h}.4 3.2{h}.4 1.2.4 3.1{b (0 4)}.4 | 3.1{b (0 2)}.4 0.1.4 1.2.2'));
  assert.deepEqual(m.tracks[0].notes.map((n) => [n.tech ?? null, n.semis ?? null]), [[null, null], ['h', null], ['p', null], ['b', 2], ['b', 1], [null, null], [null, null]]);
  const { song } = await buildSong(m, { fileName: 'x', fileHash: 'h', shift: 0 }), { loadSong } = await import('../app/js/core/song.js'); loadSong(song);
  assert.deepEqual(song.bars.yellow[0].map((n) => [n.sf, n.tech ?? null]), [['2-1', null], ['2-3', 'h'], ['2-1', 'p'], ['1-3', 'b']]);
  assert.ok(song.bars.green.flat().every((n) => !n.tech), 'на зелёном только открытые струны');
});
test('приём, который после переноса тональности сыграть нельзя, убирается, а песня остаётся', async () => {
  const { buildSong } = await import('../app/js/songbook/arrange.js'), { loadSong } = await import('../app/js/core/song.js');
  const m = scoreToModel(fromTex('\\track "Melody"\n\\ts 4 4 3.2{h}.4 5.2.4 3.2.4 0.1.4')); // ре → ми: у нас это вторая и первая струны
  const { song } = await buildSong(m, { fileName: 'x', fileHash: 'h', shift: 0 }); loadSong(song); assert.ok(song.bars.yellow.flat().every((n) => !n.tech));
});
