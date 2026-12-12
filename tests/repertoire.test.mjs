// «Мои песни»: какие песни и уровни открыты, звёзды из точности (те же пороги, что у итога песни).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRepertoire, songStepsOf } from '../app/js/core/repertoire.js';
import { starsForAccuracy } from '../app/js/core/judge.js';
import { emptyState, recordSong, parse, serialize } from '../app/js/store/progress.js';

const L = {
  K1: { id: 'K1', steps: [{ type: 'say' }, { type: 'song', song: 'pozyvnye', level: 'green' }] },
  Z3: { id: 'Z3', steps: [{ type: 'song', song: 'elochka', level: 'green', bars: [0, 2], finger: { 3: 'p', 1: 'im' } }, { type: 'song', song: 'elochka', level: 'green' }] },
  Z7: { id: 'Z7', steps: [{ type: 'song', song: 'jingle', level: 'yellow', listenOnly: true }, { type: 'song', song: 'elochka', level: 'yellow' }] },
};
const order = ['K1', 'Z3', 'Z7'];
const st = (done = {}, extra = {}) => ({ ...emptyState(), done, ...extra });
const cards = (state, o = {}) => buildRepertoire({ lessons: L, order, state, ...o });

test('звёзды из точности: 0.85 → 3, 0.6 → 2, иначе 1, и это те же пороги, что у judgeSong', () => {
  assert.equal(starsForAccuracy(1), 3);
  assert.equal(starsForAccuracy(0.85), 3);
  assert.equal(starsForAccuracy(0.84), 2);
  assert.equal(starsForAccuracy(0.6), 2);
  assert.equal(starsForAccuracy(0.59), 1);
  assert.equal(starsForAccuracy(0), 1);
});
test('songStepsOf: только шаги song (песня, уровень, пальцы)', () => {
  assert.deepEqual(songStepsOf(L.Z3).map(x => [x.song, x.level]), [['elochka', 'green'], ['elochka', 'green']]);
  assert.deepEqual(songStepsOf(L.Z3)[0].finger, { 3: 'p', 1: 'im' });
});
test('ничего не пройдено: все песни — силуэты «?», открытых уровней нет', () => {
  const r = cards(st());
  assert.deepEqual(r.cards.map(c => [c.id, c.known]), [['pozyvnye', false], ['elochka', false], ['jingle', false]]);
  assert.ok(r.cards.every(c => c.levels.every(l => !l.open)));
  assert.equal(r.nextLesson, 'K1'); // ближайший непройденный урок с песней
});
test('песня известна по пройденному уроку; уровень открыт, если был в нём', () => {
  const r = cards(st({ Z3: { stars: 2 } }));
  const e = r.cards.find(c => c.id === 'elochka');
  assert.equal(e.known, true);
  assert.deepEqual(e.levels.map(l => [l.level, l.open]), [['green', true], ['yellow', false], ['red', false]]);
  assert.equal(r.cards.find(c => c.id === 'pozyvnye').known, false);
  assert.equal(r.nextLesson, 'K1');
});
test('урок, где песня встречается на жёлтом, открывает жёлтый, и первый урок песни запоминается', () => {
  const r = cards(st({ K1: { stars: 3 }, Z3: { stars: 1 }, Z7: { stars: 3 } }));
  const e = r.cards.find(c => c.id === 'elochka');
  assert.deepEqual(e.levels.filter(l => l.open).map(l => l.level), ['green', 'yellow']);
  assert.equal(e.firstLesson, 'Z3');
  assert.equal(r.nextLesson, null);
});
test('unlockAll открывает все песни и все уровни', () => {
  const r = cards(st({}, { settings: { ...emptyState().settings, unlockAll: true } }));
  assert.ok(r.cards.every(c => c.known && c.levels.every(l => l.open)));
});
test('результат: точность, темп, звёзды считаются из точности', () => {
  let s = st({ Z3: { stars: 2 } });
  s = recordSong(s, 'elochka', 'green', { accuracy: 0.9, tempo: 60 });
  s = parse(serialize(s)); // нормализация и круг туда-обратно
  const g = cards(s).cards.find(c => c.id === 'elochka').levels[0];
  assert.deepEqual([g.accuracy, g.tempo, g.stars], [0.9, 60, 3]);
  s = { ...s, songs: { elochka: { green: { accuracy: 0.7, tempo: 70, stars: 3 } } } }; // чужое «stars» не верим
  assert.equal(cards(s).cards.find(c => c.id === 'elochka').levels[0].stars, 2);
});
test('нет результата — нет звёзд', () => {
  const g = cards(st({ Z3: { stars: 2 } })).cards.find(c => c.id === 'elochka').levels[0];
  assert.deepEqual([g.accuracy, g.tempo, g.stars], [null, null, 0]);
});

test('уровень только из listenOnly-шага: открыт для «Послушать», закрыт для «Играть»', () => {
  const lessons = { A: { steps: [{ type: 'song', song: 'jingle', level: 'green' }, { type: 'song', song: 'jingle', level: 'yellow', listenOnly: true }] } };
  const j = buildRepertoire({ lessons, order: ['A'], state: st({ A: { stars: 3 } }) }).cards[0];
  assert.deepEqual(j.levels.map(l => [l.level, l.open, l.playable]), [['green', true, true], ['yellow', true, false], ['red', false, false]]);
  const all = buildRepertoire({ lessons, order: ['A'], state: st({}, { settings: { ...emptyState().settings, unlockAll: true } }) }).cards[0];
  assert.ok(all.levels.every(l => l.open && l.playable));
});
