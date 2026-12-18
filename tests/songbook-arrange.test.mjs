// Песенник: аранжировка модели в песню движка (три уровня). Модели синтетические — чужих мелодий нет.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSong } from '../app/js/core/song.js';
import { sfToMidi, parseSF, OPEN_STRINGS } from '../app/js/core/notes.js';
import { bytesHash } from '../app/js/core/hash.js';
import { pickMelodyTrack, fingerOf, chooseShift, buildSong, songKey, reportText } from '../app/js/songbook/arrange.js';

const mb = (num = 4, den = 4, o = {}) => ({ num, den, lengthQ: (num * 4) / den, repeatStart: false, repeatCount: 0, voltas: 0, section: null, anacrusis: false, ...o });
const n = (bar, atQ, durQ, midi, o = {}) => ({ bar, atQ, durQ, midi, voice: 0, tieDest: false, grace: false, lyric: null, ...o });
const model = ({ tempo = 100, bars = [mb()], tracks }) => ({ title: 'Тест', artist: '', tempo, masterBars: bars, tracks: tracks.map((t) => ({ drums: false, program: 0, ...t })) });
const quarters = (bar, midis) => midis.map((m, i) => n(bar, i, 1, m));
const build = (m, o = {}) => buildSong(m, { fileName: 'test.gp5', fileHash: 'abc', dateISO: '2026-12-13', ...o });
const sum = (bar) => bar.reduce((s, x) => s + x.d, 0);
const notesOf = (song, level) => song.bars[level].flat().filter((x) => !x.rest);

test('fingerOf: первая позиция, меньше лад, при равенстве тоньше струна', () => {
  assert.equal(fingerOf(64), '1-0');
  assert.equal(fingerOf(59), '2-0');
  assert.equal(fingerOf(60), '2-1');
  assert.equal(fingerOf(52), '4-2');
  assert.equal(fingerOf(69), '1-5');
  assert.equal(fingerOf(30), null);
  assert.equal(fingerOf(70), null);
});
test('chooseShift: до-мажорный отрывок ложится на струны 1–3, лады 0–3', () => {
  const { shift } = chooseShift([60, 62, 64, 65, 67, 65, 64, 62, 60]);
  for (const m of [60, 62, 64, 65, 67]) {
    const { string, fret } = parseSF(fingerOf(m + shift));
    assert.ok(string <= 3 && fret <= 3, `${m}+${shift}`);
  }
});
test('chooseShift: знакомые ноты дешевле; при равенстве меньший сдвиг', () => {
  assert.equal(chooseShift([64, 64, 59]).shift, 0);
  const known = new Set(['1-0', '2-0', '3-0', '4-0', '5-0', '6-0', '2-1']);
  assert.ok(chooseShift([60, 60, 60], known).cost <= chooseShift([60, 60, 60]).cost);
});
test('pickMelodyTrack: «вокал» по имени, даже если другая дорожка выше; иначе — самая высокая не ударная', () => {
  const m = model({ tracks: [{ name: 'Guitar', notes: quarters(0, [72, 74, 76, 77]) }, { name: 'Vocal', notes: quarters(0, [60, 62, 64, 65]) }] });
  assert.equal(pickMelodyTrack(m), 1);
  const m2 = model({ tracks: [{ name: 'Bass', notes: quarters(0, [40, 43, 45, 47]) }, { name: 'Drums', drums: true, notes: quarters(0, [80, 80, 80, 80]) }, { name: 'Gtr', notes: quarters(0, [64, 65, 67, 69]) }] });
  assert.equal(pickMelodyTrack(m2), 2);
});
test('buildSong: аккорд → верхняя нота; лига 1+1 → одна нота d 2; форшлаг убран', async () => {
  const m = model({ tracks: [{ name: 'Melody', notes: [
    n(0, 0, 1, 55), n(0, 0, 1, 59), n(0, 0, 1, 64),
    n(0, 1, 1, 62), n(0, 2, 1, 62, { tieDest: true }),
    n(0, 2.9, 0.1, 60, { grace: true }), n(0, 3, 1, 59),
  ] }] });
  const { song, report } = await build(m, { shift: 0 });
  const y = song.bars.yellow[0];
  assert.deepEqual(y.map((x) => [x.sf, x.d]), [['1-0', 1], ['2-3', 2], ['2-0', 1]]);
  assert.equal(report.grace, 1);
  assert.equal(report.tied, 1);
  for (const lv of ['green', 'yellow', 'red']) assert.equal(sum(song.bars[lv][0]), 4);
  loadSong(song);
});
test('buildSong: затакт в одну долю в 3/4 → pickup, первый такт 1 доля, остальные по 3', async () => {
  const m = model({ bars: [mb(3, 4, { lengthQ: 1, anacrusis: true }), mb(3, 4), mb(3, 4)], tracks: [{ name: 'M', notes: [n(0, 0, 1, 59), ...quarters(1, [64, 62, 60]), ...quarters(2, [59, 60, 62])] }] });
  const { song } = await build(m, { shift: 0 });
  assert.equal(song.pickup, true);
  assert.deepEqual(song.meter, [3, 4]);
  assert.deepEqual(song.bars.yellow.map(sum), [1, 3, 3]);
  loadSong(song);
});
test('buildSong: нота через тактовую черту обрезается, report.cut', async () => {
  const m = model({ bars: [mb(3, 4), mb(3, 4)], tracks: [{ name: 'M', notes: [n(0, 0, 2.5, 64), n(0, 2.5, 1.5, 62), n(1, 1, 1, 60)] }] });
  const { song, report } = await build(m, { shift: 0 });
  assert.equal(report.cut, 1);
  assert.deepEqual(song.bars.yellow[0].map((x) => x.d), [2.5, 0.5]);
  assert.deepEqual(song.bars.yellow[1].map((x) => [x.rest ?? false, x.d]), [[true, 1], [false, 1], [true, 1]]);
  loadSong(song);
});
test('buildSong: такт 2/4 посреди 4/4 перекладывается, все такты по 4 доли', async () => {
  const m = model({ bars: [mb(), mb(2, 4), mb()], tracks: [{ name: 'M', notes: [...quarters(0, [60, 62, 64, 65]), ...quarters(1, [67, 65]), ...quarters(2, [64, 62, 60, 59])] }] });
  const { song, report } = await build(m, { shift: 0 });
  assert.equal(report.rebar, 1);
  assert.ok(song.bars.yellow.every((b) => Math.abs(sum(b) - 4) < 1e-9));
  assert.equal(notesOf(song, 'yellow').length, 10);
  loadSong(song);
});
test('buildSong: темпы уровней из темпа файла', async () => {
  const mk = (tempo, durs) => model({ tempo, tracks: [{ name: 'M', notes: durs.map(([at, d], i) => n(0, at, d, 60 + (i % 3))) }] });
  const q4 = [[0, 1], [1, 1], [2, 1], [3, 1]];
  assert.deepEqual((await build(mk(120, q4))).song.tempo, { green: 72, yellow: 72, red: 100 });
  assert.deepEqual((await build(mk(null, q4))).song.tempo, { green: 54, yellow: 54, red: 90 });
  const sixteenths = [...Array.from({ length: 8 }, (_, i) => [i * 0.25, 0.25]), [2, 1], [3, 1]];
  assert.equal((await build(mk(120, sixteenths))).song.tempo.yellow, 50);
});
test('buildSong: 🟢 — тот же ритм на открытых струнах 1–3 по высоте', async () => {
  const m = model({ tracks: [{ name: 'M', notes: quarters(0, [55, 59, 64, 59]) }] });
  const { song } = await build(m, { shift: 0 });
  assert.deepEqual(song.bars.green[0].map((x) => x.sf), ['3-0', '2-0', '1-0', '2-0']);
  assert.deepEqual(song.bars.green[0].map((x) => x.d), song.bars.yellow[0].map((x) => x.d));
  assert.equal(song.accompaniment.melody, 'yellow');
});
test('buildSong: ноты вне первой позиции переносятся на октаву', async () => {
  const m = model({ tracks: [{ name: 'M', notes: quarters(0, [64, 76, 64, 64]) }] });
  const { song, report } = await build(m, { shift: 0 });
  assert.equal(report.folded, 1);
  assert.deepEqual(notesOf(song, 'yellow').map((x) => sfToMidi(x.sf)), [64, 64, 64, 64]);
});
test('buildSong: подыгрывание — без ударных и без мелодии, со сдвигом; поля песни', async () => {
  const m = model({ tracks: [
    { name: 'Melody', notes: quarters(0, [60, 62, 64, 65]) },
    { name: 'Bass', notes: quarters(0, [36, 36, 43, 43]) },
    { name: 'Drums', drums: true, notes: quarters(0, [36, 38, 36, 38]) },
  ] });
  const { song, report } = await build(m, { shift: 2 });
  assert.deepEqual(song.extra.map((x) => x.name), ['Bass']);
  assert.deepEqual(song.extra[0].bars[0].map((x) => [x.at, x.d, x.midi]), [[0, 1, 50], [1, 1, 50], [2, 1, 57], [3, 1, 57]]);
  assert.equal(report.tracksDropped, 1);
  assert.equal(song.custom, true);
  assert.equal(song.source, 'test.gp5');
  assert.equal(song.onShelf, false);
  assert.equal(song.isNew, true);
  assert.match(song.id, /^custom:[0-9a-f]{10}$/);
  assert.deepEqual(song.settings, { track: 0, range: [0, 0], shift: 2, extras: [1] });
  loadSong(song);
});
test('buildSong: слова у нот сохраняются слогами', async () => {
  const m = model({ tracks: [{ name: 'M', notes: [n(0, 0, 2, 64, { lyric: 'Ку-' }), n(0, 2, 2, 62, { lyric: 'зне' })] }] });
  const { song } = await build(m, { shift: 0 });
  assert.deepEqual(song.bars.yellow[0].map((x) => x.syl), ['Ку-', 'зне']);
});
test('songKey: детерминирован; другой кусок — другой ключ; bytesHash — полный SHA-1', async () => {
  const a = await songKey('f00', 1, [0, 15]);
  assert.equal(a, await songKey('f00', 1, [0, 15]));
  assert.notEqual(a, await songKey('f00', 1, [0, 7]));
  assert.match(a, /^custom:[0-9a-f]{10}$/);
  assert.match(await bytesHash(new Uint8Array([1, 2, 3])), /^[0-9a-f]{40}$/);
});
test('reportText: только ненулевые пункты, пустой — «Ничего упрощать не пришлось»', () => {
  assert.equal(reportText({ grace: 2, folded: 3, cut: 0, rebar: 0, tied: 5, tracksDropped: 0, bass: 0 }), '3 ноты перенесены на октаву · 2 форшлага убраны');
  assert.equal(reportText({ grace: 0, folded: 0, cut: 0, rebar: 0, tied: 0, tracksDropped: 0, bass: 0 }), 'Ничего упрощать не пришлось');
  assert.equal(reportText({ grace: 0, folded: 1, cut: 5, rebar: 2, tied: 0, tracksDropped: 1, bass: 0 }), '1 нота перенесена на октаву · 5 нот обрезано на тактовой черте · такты другого размера переложены · ударные заменены метрономом');
});

// --- прогон корпуса (Task 6): воспроизведения на синтетике ---
test('корпус: триоли — сумма долей такта точная, loadSong не падает', async () => {
  const third = 1 / 3;
  const m = model({ bars: [mb(3, 4)], tracks: [{ name: 'M', notes: [0, 1, 2, 3, 4, 5].map((i) => n(0, i * third, third, 60 + (i % 3))).concat([n(0, 2, 1, 64)]) }] });
  const { song } = await build(m, { shift: 0 });
  for (const lv of ['green', 'yellow', 'red']) assert.equal(sum(song.bars[lv][0]), 3);
  loadSong(song);
});
test('корпус: мелодия вступает после 8 тактов вступления — кусок начинается с её первого такта', async () => {
  const bars = Array.from({ length: 40 }, (_, i) => mb(2, 4, { section: i % 8 === 0 ? `S${i}` : null }));
  const vocal = Array.from({ length: 16 }, (_, k) => n(8 + k, 0, 2, 60 + (k % 5)));
  const piano = Array.from({ length: 40 }, (_, k) => n(k, 0, 2, 48));
  const { song } = await build(model({ bars, tracks: [{ name: 'Vocal', notes: vocal }, { name: 'Piano', notes: piano }] }));
  assert.equal(song.settings.track, 0);
  assert.deepEqual(song.settings.range, [8, 15]);
  assert.equal(notesOf(song, 'yellow').length, 8);
});
test('корпус: мелодия записана высоко (75–90) — сдвиг ищется вокруг нужной октавы, без переносов', () => {
  const r = chooseShift([75, 77, 79, 80, 82, 84, 86, 87, 89, 90]);
  assert.equal(r.folded, 0);
});

// --- финальная проверка: затакт и размер ---
test('финал: затакт записан тактом 1/4 перед 3/4 → размер 3/4, pickup, суммы [1, 3, 3…]', async () => {
  const bars = [mb(1, 4), ...Array.from({ length: 8 }, () => mb(3, 4))];
  const notes = [n(0, 0, 1, 59), ...Array.from({ length: 8 }, (_, b) => quarters(b + 1, [64, 62, 60])).flat()];
  const { song } = await build(model({ bars, tracks: [{ name: 'M', notes }] }), { shift: 0 });
  assert.deepEqual(song.meter, [3, 4]);
  assert.equal(song.pickup, true);
  assert.deepEqual(song.bars.yellow.map(sum).slice(0, 3), [1, 3, 3]);
  loadSong(song);
});
test('финал: флаг затакта у такта полной длины — не затакт, loadSong не падает', async () => {
  const bars = [mb(4, 4, { anacrusis: true }), mb(), mb()];
  const { song } = await build(model({ bars, tracks: [{ name: 'M', notes: [...quarters(0, [60, 62, 64, 65]), ...quarters(1, [67, 65, 64, 62]), ...quarters(2, [60, 60, 60, 60])] }] }), { shift: 0 });
  assert.equal(song.pickup, false);
  loadSong(song);
});
test('финал: первый такт длиннее основного (3/4 перед 2/4) — не затакт, перекладка, loadSong не падает', async () => {
  const bars = [mb(3, 4), ...Array.from({ length: 6 }, () => mb(2, 4))];
  const notes = [...quarters(0, [60, 62, 64]), ...Array.from({ length: 6 }, (_, b) => quarters(b + 1, [64, 62])).flat()];
  const { song } = await build(model({ bars, tracks: [{ name: 'M', notes }] }), { shift: 0 });
  assert.deepEqual(song.meter, [2, 4]);
  assert.equal(song.pickup, false);
  assert.ok(song.bars.yellow.every((b) => Math.abs(sum(b) - 2) < 1e-9));
  loadSong(song);
});
test('финал: buildSong проверяет песню движком (loadSong) и отдаёт понятную ошибку', async () => {
  const m = model({ tracks: [{ name: 'M', notes: quarters(0, [60, 62, 64, 65]) }] });
  const { song } = await build(m, { shift: 0 });
  assert.ok(song.bars.yellow.length > 0); // обычная песня собирается
  // три сотни случайных синтетических моделей: buildSong либо отдаёт песню, которую принимает loadSong, либо бросает
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const metas = [[1, 4], [2, 4], [3, 4], [4, 4], [3, 8], [6, 8], [2, 2]];
  for (let k = 0; k < 300; k++) {
    const nb = 2 + Math.floor(rnd() * 10);
    const bs = Array.from({ length: nb }, (_, i) => { const [a, d] = metas[Math.floor(rnd() * metas.length)]; return mb(a, d, i === 0 && rnd() < 0.3 ? { anacrusis: true, lengthQ: rnd() < 0.5 ? 1 : (a * 4) / d } : {}); });
    const ns = [];
    bs.forEach((b, bi) => { let t = 0; while (t < b.lengthQ - 1e-9) { const d = [0.25, 0.5, 1, 1.5, 2, 1 / 3][Math.floor(rnd() * 6)]; ns.push(n(bi, t, d, 50 + Math.floor(rnd() * 30))); t += d; } });
    let out = null;
    try { out = await build(model({ bars: bs, tracks: [{ name: 'M', notes: ns }] })); } catch { continue; }
    for (const lv of ['green', 'yellow', 'red']) loadSong({ ...out.song, bars: { ...out.song.bars, [lv]: out.song.bars[lv] } });
  }
});

// ---- Task 8: мелодия из гитарной обработки (мелодия + бас + перебор в одной дорожке) ----
const midiOf = (x) => OPEN_STRINGS[parseSF(x.sf).string - 1].midi + parseSF(x.sf).fret;
const yellowMidis = (song) => song.bars.yellow.flat().filter((x) => !x.rest).map(midiOf);
const intervals = (a) => a.slice(1).map((v, i) => v - a[i]);
// «Ёлочка» (Бекман), до мажор, 2/4: затакт + 7 тактов; ноты — четверти
const YOLKA = [[60], [69, 69], [67, 69], [65, 60], [60, 60], [65, 65], [64, 65], [67, 60]];
const YOLKA_FLAT = YOLKA.flat();
const yolkaBars = () => [mb(2, 4, { lengthQ: 1, anacrusis: true }), ...YOLKA.slice(1).map(() => mb(2, 4))];
/** Мелодия + бас на сильных долях + перебор восьмыми между нотами мелодии. dur — длительность мелодии и перебора (0.5 → «любительский таб»). */
function yolkaGuitar({ voices = false, melDur = 1, rollDur = 0.5 } = {}) {
  const ns = [];
  YOLKA.forEach((bar, bi) => {
    bar.forEach((m, k) => {
      const at = bi === 0 ? 0 : k;
      ns.push(n(bi, at, melDur, m));
      if (bi > 0 && k === 0) ns.push(n(bi, 0, 1, 43, voices ? { voice: 1 } : {})); // бас с мелодией
      if (bi > 0) ns.push(n(bi, at + 0.5, rollDur, 50 + (k ? 5 : 2), voices ? { voice: 1 } : {})); // перебор ниже мелодии
    });
  });
  return ns;
}
test('мелодия из гитарной обработки: перебор под звучащей нотой убран (один голос)', async () => {
  const m = model({ bars: yolkaBars(), tracks: [{ name: 'Guitar', notes: yolkaGuitar() }] });
  const { song, report } = await build(m, { shift: 0 });
  assert.deepEqual(yellowMidis(song), YOLKA_FLAT);
  assert.ok(report.accomp > 0);
  assert.match(reportText(report), /перебор/);
  loadSong(song);
});
test('мелодия из гитарной обработки: у всех нот одна длительность (восьмая) — перебор убран по скачку вниз', async () => {
  const m = model({ bars: yolkaBars(), tracks: [{ name: 'Guitar', notes: yolkaGuitar({ melDur: 0.5, rollDur: 0.5 }) }] });
  const { song } = await build(m, { shift: 0 });
  assert.deepEqual(yellowMidis(song), YOLKA_FLAT);
});
test('мелодия из гитарной обработки: мелодия в голосе 0, бас и перебор в голосе 1', async () => {
  const m = model({ bars: yolkaBars(), tracks: [{ name: 'Guitar', notes: yolkaGuitar({ voices: true, melDur: 0.5 }) }] });
  const { song } = await build(m, { shift: 0 });
  assert.deepEqual(yellowMidis(song), YOLKA_FLAT);
  // и с любым сдвигом тональности интервалы те же
  const r = await build(m);
  assert.deepEqual(intervals(yellowMidis(r.song)), intervals(YOLKA_FLAT));
});
test('pickMelodyTrack: одноголосная «Track 1» побеждает аккорды выше («Track 2»)', () => {
  const mel = quarters(0, [64, 65, 67, 64]);
  const chords = [0, 1, 2, 3].flatMap((i) => [n(0, i, 1, 67), n(0, i, 1, 72), n(0, i, 1, 76)]);
  const m = model({ tracks: [{ name: 'Track 2', notes: chords }, { name: 'Track 1', notes: mel }] });
  assert.equal(pickMelodyTrack(m), 1);
  const m2 = model({ tracks: [{ name: 'Track 1', notes: mel }, { name: 'Track 2', notes: chords }, { name: 'Drums', drums: true, notes: quarters(0, [90, 90, 90, 90]) }] });
  assert.equal(pickMelodyTrack(m2), 0);
});
test('pickMelodyTrack: дорожка со словами побеждает дорожку без слов, даже ниже и не единственную', () => {
  const high = quarters(0, [76, 77, 79, 76]);
  const sung = quarters(0, [60, 62, 64, 60]).map((x, i) => ({ ...x, lyric: i ? null : 'ля' }));
  const m = model({ tracks: [{ name: 'Track 1', notes: high }, { name: 'Track 2', notes: sung }] });
  assert.equal(pickMelodyTrack(m), 1);
});
test('reportText: перебор склоняется', () => {
  assert.match(reportText({ accomp: 1 }), /1 нота перебора убрана/);
  assert.match(reportText({ accomp: 3 }), /3 ноты перебора убраны/);
  assert.match(reportText({ accomp: 11 }), /11 нот перебора убрано/);
});
