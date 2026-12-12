import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateLesson, voiceLines, estimateSeconds, isFirstPlay, STEP_TYPES, BLOCKS } from '../app/js/core/lesson.js';
import { textHash } from '../app/js/core/hash.js';
import { loadSong } from '../app/js/core/song.js';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const ok = read('tests/fixtures/lesson-ok.json');
const bad = read('tests/fixtures/lesson-bad.json');

test('хороший урок валиден', () => assert.deepEqual(validateLesson(ok), []));
test('плохой урок: все ошибки названы', () => {
  const e = validateLesson(bad).join('\n');
  for (const frag of ['неизвестный тип', 'блоки не по порядку', 'нет finish', 'id реплики', 'длиннее 220']) assert.match(e, new RegExp(frag));
});
test('реплики собираются из вложенных полей', () => assert.deepEqual(voiceLines(ok).map(l => l.id), ['T1-01', 'T1-02', 'T1-03', 'T1-04']));
test('хеш совпадает с Python', async () => assert.equal(await textHash('Привет, Фёдор!'), '73e7885b7a'));
test('константы схемы', () => { assert.equal(STEP_TYPES.length, 13); assert.equal(BLOCKS[5], 'final'); });
test('ссылки на песни и спрайты проверяются по ctx', () => {
  const e = validateLesson(ok, { sprites: new Set(), songs: new Set() }).join('\n');
  assert.match(e, /спрайт «crew\/boy_wave» не найден/);
});
test('estimateSeconds: простые шаги', () => {
  const l = { id: 'T2', steps: [
    { type: 'play', prompt: { id: 'T2-01', text: 'x'.repeat(14) }, targets: [1, 2], count: 3, finger: 'p' },
    { type: 'tune', prompt: { id: 'T2-02', text: '' }, strings: [1] },
    { type: 'pulse', prompt: { id: 'T2-03', text: '' }, beats: 8, tempo: 60, action: 'tap' },
    { type: 'finish' }] };
  // 1 (реплика) + 15 + 15 (первое play) + 60 + 13 + 15
  assert.equal(estimateSeconds(l), 1 + 15 + 15 + 60 + 13 + 15);
});
test('estimateSeconds: песня = timeline × repeats + 10', () => {
  const song = loadSong(read('app/content/songs/jingle.json'));
  const l = { id: 'T3', steps: [{ type: 'song', prompt: { id: 'T3-01', text: '' }, song: 'jingle', level: 'green', repeats: 2 }] };
  const sec = estimateSeconds(l, new Map([['jingle', song]]));
  assert.ok(sec > 30 && sec < 300, String(sec));
  const l1 = { ...l, steps: [{ ...l.steps[0], repeats: 1 }] };
  assert.ok(Math.abs(sec - estimateSeconds(l1, new Map([['jingle', song]])) - (sec - 10) / 2) < 1e-9);
});
test('estimateSeconds: play — первое вхождение +15 с, повтор без добавки', () => {
  const p = (id, t, c, f = 'p') => ({ type: 'play', prompt: { id, text: '' }, targets: t, count: c, finger: f });
  const l = { id: 'T4', steps: [p('T4-01', [6], 8), p('T4-02', [6], 8), p('T4-03', [5], 8), p('T4-04', [6], 8, 'i')] };
  assert.equal(estimateSeconds(l), (20 + 15) + 20 + (20 + 15) + (20 + 15));
  assert.equal(isFirstPlay(l.steps, 0), true); assert.equal(isFirstPlay(l.steps, 1), false);
  assert.equal(isFirstPlay(l.steps, 1, 1), true); // урок открыт с середины: «Смотри» ещё не было
});

test('validateLesson: play.finger — карта по струнам; isFirstPlay различает карты', () => {
  const play = (id, targets, finger) => ({ type: 'play', block: 'new', id, prompt: { id, text: 'x' }, targets, count: 2, finger });
  const mk = steps => ({ id: 'T7', planet: 'p', title: 't', kind: 'new', steps: [...steps, { type: 'finish', block: 'final', id: 'T7-99', text: 'пока' }] });
  const errs = f => validateLesson(mk([play('T7-01', [3, 1, 3, 1], f)])).join('\n');
  assert.equal(errs({ 3: 'p', 1: 'im' }), '');
  assert.match(errs({ 3: 'p', 0: 'i' }), /finger/);
  assert.match(errs({ 3: 'p', 1: 'x' }), /finger/);
  assert.match(errs({ 3: 'p' }), /струн/);
  assert.equal(errs('im'), '');
  const s = [play('a', [3, 1], { 3: 'p', 1: 'im' }), play('b', [3, 1], { 1: 'im', 3: 'p' }), play('c', [3, 1], { 3: 'p', 1: 'i' }), play('d', [3, 1], 'im')];
  assert.equal(isFirstPlay(s, 1), false);   // та же карта, другой порядок ключей
  assert.equal(isFirstPlay(s, 2), true);
  assert.equal(isFirstPlay(s, 3), true);
});
