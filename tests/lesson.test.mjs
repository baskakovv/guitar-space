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
test('константы схемы', () => { assert.equal(STEP_TYPES.length, 22); assert.equal(BLOCKS[5], 'final'); });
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

test('validateLesson: шаг quiz', () => {
  const quiz = extra => ({ type: 'quiz', block: 'new', id: 'T8-01', text: 'Найди струну.', kind: 'string', ask: 'name', items: [5, 2], ...extra });
  const mk = steps => ({ id: 'T8', planet: 'p', title: 't', kind: 'new', steps: [...steps, { type: 'finish', block: 'final', id: 'T8-99', text: 'пока' }] });
  const errs = extra => validateLesson(mk([quiz(extra)])).join('\n');
  assert.equal(errs({}), '');
  assert.equal(errs({ kind: 'finger', hand: 'left', ask: 'number', items: [1, 4] }), '');
  assert.equal(errs({ kind: 'finger', hand: 'right', ask: 'letter', items: ['p', 'i', 'm', 'a'] }), '');
  assert.equal(errs({ kind: 'note', ask: 'letter', items: ['C', 'G'] }), '');
  assert.match(errs({ kind: 'color' }), /kind/);
  assert.match(errs({ items: [9] }), /item/);
  assert.match(errs({ items: [] }), /items/);
  assert.match(errs({ ask: 'color' }), /ask/);
  assert.match(errs({ kind: 'finger', hand: 'right', ask: 'number', items: ['p'] }), /ask/);
  assert.match(errs({ kind: 'note', items: ['H'] }), /item/);
  assert.match(errs({ text: undefined }), /реплик/);
});
test('estimateSeconds: quiz — 8 с на раунд и 6 с', () => {
  const mk = items => ({ id: 'T8', steps: [{ type: 'quiz', id: 'T8-01', text: '', kind: 'string', ask: 'name', items }] });
  assert.equal(estimateSeconds(mk([1, 2, 3])), 3 * 8 + 6);
});

test('fixture T13 (все виды quiz): валиден, а реплики есть в common.quiz', async () => {
  const t13 = JSON.parse(readFileSync('tests/fixtures/T13.json', 'utf8'));
  const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
  const { quizLine, quizIs } = await import('../app/js/core/quiz-logic.js');
  assert.deepEqual(validateLesson(t13, { sprites: null, songs: null }).filter(e => !/finish/.test(e)), []);
  for (const s of t13.steps.filter(x => x.type === 'quiz')) for (const it of s.items) {
    assert.ok(quizLine(common, s.kind, s.ask, it), `${s.id} ${it}`);
    assert.ok(quizIs(common, s.kind, it));
  }
});

test('validateLesson: ритм-поезд', async () => {
  const { estimateSeconds: est } = await import('../app/js/core/lesson.js');
  const good = { type: 'rhythm', block: 'new', prompt: { id: 'R1-02', text: 'Поезд' }, pattern: 'ta ti-ti ta-a', meter: 4, tempo: 60, ways: ['listen', 'clap', 'tap', 'string'], string: 1 };
  const errs = (o) => validateLesson({ id: 'R1', planet: 'p', title: 't', kind: 'new', steps: [{ ...good, ...o }, { type: 'finish', block: 'final' }] }).filter((e) => e.includes('rhythm'));
  assert.deepEqual(errs({}), []);
  assert.match(errs({ pattern: 'ta ta ta' })[0], /такт/); assert.match(errs({ pattern: 'ta ta ta ta '.repeat(5) })[0], /4 такт/);
  assert.match(errs({ ways: ['listen', 'прыгай'] })[0], /ways/); assert.match(errs({ ways: [] })[0], /ways/);
  assert.match(errs({ string: undefined })[0], /string/); assert.deepEqual(errs({ string: undefined, ways: ['tap'] }), []);
  assert.match(errs({ meter: 5 })[0], /meter/); assert.match(errs({ tempo: 0 })[0], /tempo/); assert.match(errs({ rounds: 0 })[0], /rounds/);
  assert.ok(est({ steps: [good] }) > 30);
});
test('validateLesson: метеориты', () => {
  const good = { type: 'meteors', block: 'game', prompt: { id: 'R1-03', text: 'Метеориты' }, targets: ['1-0', '2-1'], rounds: 8, fallSec: 9, label: 'staff' };
  const errs = (o) => validateLesson({ id: 'R1', planet: 'p', title: 't', kind: 'new', steps: [{ ...good, ...o }, { type: 'finish', block: 'final' }] }).filter((e) => e.includes('meteors'));
  assert.deepEqual(errs({}), []); assert.match(errs({ targets: ['7-1'] })[0], /targets/); assert.match(errs({ fallSec: 3 })[0], /fallSec/); assert.match(errs({ label: 'x' })[0], /label/); assert.match(errs({ rounds: 0 })[0], /rounds/);
  assert.ok(estimateSeconds({ steps: [good] }) > 20);
});
test('validateLesson: пение', () => {
  const good = { type: 'sing', block: 'song', prompt: { id: 'R1-04', text: 'Поём' }, notes: ['1-0', '2-1'], rated: false };
  const errs = (o) => validateLesson({ id: 'R1', planet: 'p', title: 't', kind: 'new', steps: [{ ...good, ...o }, { type: 'finish', block: 'final' }] }).filter((e) => e.includes('sing'));
  assert.deepEqual(errs({}), []); assert.match(errs({ notes: [] })[0], /notes/); assert.match(errs({ rated: undefined })[0], /rated/); assert.ok(estimateSeconds({ steps: [good] }) > 5);
});
test('validateLesson: аккорд', () => {
  const good = { type: 'chord', block: 'new', prompt: { id: 'R1-05', text: 'Аккорд' }, chords: ['Em', 'C'], parts: ['shape', 'strings', 'strum', 'change'], changes: 8 };
  const errs = (o) => validateLesson({ id: 'R1', planet: 'p', title: 't', kind: 'new', steps: [{ ...good, ...o }, { type: 'finish', block: 'final' }] }).filter((e) => e.includes('chord'));
  assert.deepEqual(errs({}), []); assert.match(errs({ chords: ['H9'] })[0], /H9/); assert.match(errs({ parts: ['x'] })[0], /parts/); assert.match(errs({ chords: ['Em'] })[0], /change/); assert.match(errs({ changes: 1 })[0], /changes/);
  assert.ok(estimateSeconds({ steps: [good] }) > 30);
});

test('новое для уроков: гости песни, слух мажор и минор, ритм на две доли', () => {
  const errs = (o) => validateLesson({ id: 'R1', planet: 'p', title: 't', kind: 'new', steps: [{ block: 'new', prompt: { id: 'R1-01', text: 'а' }, ...o }, { type: 'finish', block: 'final', id: 'R1-99', text: 'б' }] }, { sprites: null, songs: null });
  const song = { type: 'song', song: 'x', level: 'green', repeats: 1 };
  assert.deepEqual(errs({ ...song, guests: ['drums', 'keys'] }), []); assert.ok(errs({ ...song, guests: ['piano'] }).length); assert.ok(errs({ ...song, guests: [] }).length);
  assert.deepEqual(errs({ type: 'ear', game: 'major-minor', chords: ['C', 'Am'], rounds: 4 }), []); assert.ok(errs({ type: 'ear', game: 'major-minor', chords: ['C', 'Hm'], rounds: 4 }).length); assert.ok(errs({ type: 'ear', game: 'major-minor', chords: ['C', 'G'], rounds: 4 }).length, 'нужны и мажор, и минор');
  assert.deepEqual(errs({ type: 'rhythm', pattern: 'ti-ti ti-ti ta ti-ti ta ta', meter: 2, tempo: 70, ways: ['clap'] }), []);
});

test('поле шага after: id урока (^[A-Z]\\d+$), не свой урок', () => {
  const base = { id: 'Z4', planet: 'zima', title: 't', kind: 'new', dad: 'x'.repeat(50), steps: [{ type: 'say', block: 'ritual', text: 'Привет', id: 'Z4-01' }, { type: 'finish', block: 'final' }] };
  const withAfter = (after) => ({ ...base, steps: [{ ...base.steps[0], after }, base.steps[1]] });
  assert.equal(validateLesson(withAfter('Z11')).filter((e) => /after/.test(e)).length, 0);
  assert.ok(validateLesson(withAfter('z11')).some((e) => /after/.test(e)));
  assert.ok(validateLesson(withAfter('Z4')).some((e) => /after/.test(e)));
});
