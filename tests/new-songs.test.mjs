// Песни этапа «Обучение»: загружаются, помещаются в первую позицию на трёх тонких струнах, гармония не спорит с мелодией.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSong, timeline, kidRange, LEVELS } from '../app/js/core/song.js';
import { chordTones } from '../app/js/core/harmony.js';
import { bandParts } from '../app/js/core/band.js';
import { parseSF, sfToMidi } from '../app/js/core/notes.js';

const FOLK = ['luna', 'bereza', 'yagnenok', 'saints', 'oda', 'largo', 'zvezda', 'gorka', 'sadu', 'birthday', 'korobeyniki', 'king', 'yagnenok-ak'];
const OWN = ['eho', 'shagi', 'tss', 'dozhd', 'marsh', 'ogonki', 'utro', 'vals', 'rok', 'kristally', 'svet', 'orkestr'];
const song = Object.fromEntries([...FOLK, ...OWN].map((id) => [id, loadSong(JSON.parse(readFileSync(`app/content/songs/${id}.json`, 'utf8')))]));
const NAMES = ['до', 'до#', 'ре', 'ре#', 'ми', 'фа', 'фа#', 'соль', 'соль#', 'ля', 'си♭', 'си'];
const first = (id, n, level = 'yellow') => timeline(song[id], level).events.slice(0, n).map((e) => NAMES[e.midis[0] % 12]).join(' ');

test('25 песен: свои помечены, у чужих указано, откуда мелодия', () => {
  for (const id of OWN) assert.equal(song[id].own, true, id);
  for (const id of FOLK) assert.ok(song[id].by?.length > 3 && !song[id].own, id);
});
test('три уровня, струны 1–3, лады до четвёртого (пятый — только ля на первой струне)', () => {
  for (const [id, s] of Object.entries(song)) for (const lv of LEVELS) {
    const ev = timeline(s, lv).events; assert.ok(ev.length >= 8, `${id} ${lv}: ${ev.length} нот`);
    for (const e of ev) for (const sf of [].concat(e.sf ?? e.sfs)) { const { string, fret } = parseSF(sf); assert.ok(string <= 3 && (fret <= 4 || sf === '1-5'), `${id} ${lv}: ${sf}`); }
  }
});
test('зелёный уровень не труднее жёлтого, темп растёт', () => {
  for (const [id, s] of Object.entries(song)) {
    const n = (lv) => timeline(s, lv).events.length; assert.ok(n('green') <= n('yellow'), id);
    assert.ok(s.tempo.green < s.tempo.yellow && s.tempo.yellow < s.tempo.red, id); assert.ok(s.tempo.green >= 50, id);
  }
});
test('на сильной доле мелодия звучит внутри аккорда хотя бы в 70 % тактов', () => {
  for (const [id, s] of Object.entries(song)) {
    const tl = timeline(s, 'yellow'), per = s.meter[0]; let ok = 0, all = 0;
    s.form ??= s.bars.yellow.map((_, i) => i);
    (s.form.yellow ?? s.form).forEach((bar, i) => {
      const name = s.chords[bar]; if (!name) return;
      const start = tl.countInBeats + i * per - (s.pickup ? per - s.bars.yellow[0].reduce((a, n) => a + n.d, 0) : 0);
      const e = tl.events.find((x) => Math.abs(x.beat - start) < 1e-6); if (!e) return;
      all++; if (e.midis.filter((m) => chordTones(name.split(' ')[0]).includes(m % 12)).length / e.midis.length > 0.6) ok++; // у аккорда совпадают хотя бы две ноты из трёх
    });
    assert.ok(all >= 5, `${id}: проверено ${all}`); assert.ok(ok / all >= 0.7, `${id}: ${ok} из ${all}`);
  }
});
test('известные мелодии начинаются как положено', () => {
  assert.equal(first('luna', 11), 'до до до ре ми ре до ми ре ре до');
  assert.equal(first('yagnenok', 13), 'ми ре до ре ми ми ми ре ре ре ми соль соль');
  assert.equal(first('saints', 8), 'до ми фа соль до ми фа соль');
  assert.equal(first('oda', 15), 'ми ми фа соль соль фа ми ре до до ре ми ми ре ре');
  assert.equal(first('largo', 12), 'ми соль соль ми ре до ре ми соль ми ре ми');
  assert.equal(first('zvezda', 14), 'соль соль ре ре ми ми ре до до си си ля ля соль');
  assert.equal(first('birthday', 12), 'соль соль ля соль до си соль соль ля соль ре до');
  assert.equal(first('bereza', 9), 'ми ми ми ми ре до до си ля');
  assert.equal(first('gorka', 11), 'до до ре ре ми ми фа ми ми ре ре');
  assert.equal(first('sadu', 14), 'фа фа ми ми ре ре ре ми фа фа ми ми ре ре');
  assert.equal(first('korobeyniki', 12), 'ми си до ре до си ля ля до ми ре до');
  assert.equal(first('king', 7), 'ля си до ре ми до ми');
});
test('оркестр не лезет в ноты ребёнка', () => {
  for (const [id, s] of Object.entries(song)) for (const lv of LEVELS) {
    const [min, max] = kidRange(s, lv);
    for (const p of bandParts(s, lv, {}, ['bass', 'violin', 'keys'])) if (p.midi) assert.ok(p.midi < min - 1 || p.midi > max + 1, `${id} ${lv}: ${p.inst} ${p.midi} внутри ${min}–${max}`);
  }
});
