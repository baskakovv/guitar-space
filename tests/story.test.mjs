// Шаг «сюжет»: герои говорят кадр за кадром (app/js/core/heroes.js, app/js/steps/story.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLesson, voiceLines, estimateSeconds, STEP_TYPES } from '../app/js/core/lesson.js';
import { HEROES, heroSrc, PHRASES } from '../app/js/core/heroes.js';
import { MUSICIANS } from '../app/js/core/band.js';
import { fakeDom, findAll, textOf } from './fixtures/fake-dom.mjs';

const F = (who, text = 'Привет', extra = {}) => ({ who, pose: 'wave', id: `S-${who}-${text}`, text, ...extra });
/** Ошибки урока из одного такого шага (и обычного конца), без замечаний о длине урока. */
const check = (step) => { const frames = step.frames.map((f, i) => (f.id ? { ...f, id: `R1-0${i + 1}` } : f)); return validateLesson({ id: 'R1', planet: 'ritmus', title: 'Проба', kind: 'new', steps: [{ block: 'ritual', ...step, frames }, { type: 'finish', block: 'final' }] }).filter((e) => /шаг 0|story|кадр|геро/i.test(e)).join('; '); };

test('герои: у каждого музыканта имя, голос, три позы и своя фраза', () => {
  for (const m of MUSICIANS) { assert.ok(HEROES[m].name && HEROES[m].poses.includes('play')); assert.ok(PHRASES[m].length >= 4); assert.equal(heroSrc(m, 'play'), `assets/heroes/${m}-play.webp`); }
  assert.equal(heroSrc('akk', 'think'), 'assets/akkordiy/think.webp'); assert.ok(HEROES.hush); assert.equal(new Set(Object.values(HEROES).map((x) => x.name)).size, 6);
});
test('проверка шага: герой, поза, число кадров', () => {
  assert.ok(STEP_TYPES.includes('story')); assert.equal(check({ type: 'story', frames: [F('drums'), F('akk')] }), '');
  assert.match(check({ type: 'story', frames: [F('wolf')] }), /wolf/); assert.match(check({ type: 'story', frames: [F('drums', 'x', { pose: 'fly' })] }), /fly/); assert.match(check({ type: 'story', frames: [] }), /кадр/i); assert.match(check({ type: 'story', frames: Array(7).fill(F('akk')) }), /кадр/); assert.match(check({ type: 'story', frames: [{ who: 'akk', pose: 'wave' }] }), /реплик|id|text/);
});
test('реплика знает, чей это голос; длительность считается по словам', () => {
  const L = { id: 'R1', steps: [{ type: 'story', frames: [F('drums'), { ...F('akk'), tts: 'При-вет' }] }] }; assert.deepEqual(voiceLines(L).map((l) => l.who), ['drums', 'akk']); assert.equal('who' in voiceLines({ id: 'x', text: 'y' })[0], false); assert.ok(estimateSeconds(L) > 0);
});

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms)), until = async (fn, ms = 3000) => { const t = performance.now(); while (!fn()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${fn}`); await tick(3); } };
async function play(frames, { silent = false, voiceMs = 40, band = null } = {}) {
  fakeDom(); let alive = true, next = null; const cancels = [], log = { said: [], stops: 0, hidden: [], played: [] };
  const app = { silent, akkordiy: { hide: () => log.hidden.push(true), show: () => log.hidden.push(false) }, audio: { ctx: { currentTime: 0 }, band, synth: { cancel() {} } },
    voice: { say: (l) => { log.said.push(l.id); return new Promise((r) => { log.end = r; setTimeout(r, voiceMs); }); }, stop: () => { log.stops++; log.end?.(); } } };
  const ui = { alive: () => alive, layout() {}, onCancel: (f) => cancels.push(f), later: (ms, f) => setTimeout(() => alive && f(), ms), setNext: () => new Promise((r) => { next = r; }) };
  const stage = document.createElement('div'); const { run } = await import('../app/js/steps/story.js'); const p = run(stage, { type: 'story', frames }, app, ui);
  return { stage, p, log, waiting: () => next, finish: () => next(), text: () => textOf(stage), tap: () => findAll(stage, (e) => /\bst\b/.test(e.className))[0].click(), cancel: () => { alive = false; cancels.forEach((f) => f()); } };
}
test('кадры идут сами: имя, реплика, герой; в конце «Дальше»; Аккордий внизу спрятан и возвращён', async () => {
  const t = await play([F('drums', 'Раз'), F('akk', 'Два')]); await tick(); assert.match(t.text(), new RegExp(HEROES.drums.name)); assert.match(t.text(), /Раз/);
  await until(() => /Два/.test(t.text())); await until(t.waiting); assert.deepEqual(t.log.said, ['S-drums-Раз', 'S-akk-Два']); t.finish(); assert.deepEqual(await t.p, { score: null }); t.cancel(); assert.deepEqual(t.log.hidden, [true, false]);
});
test('касание листает и обрывает голос прошлого кадра; двойное касание не перескакивает кадр', async () => {
  const t = await play([F('drums', 'Раз'), F('violin', 'Два'), F('akk', 'Три')], { voiceMs: 5000 }); await tick(10); t.tap(); t.tap(); await tick(10); assert.match(t.text(), /Два/); assert.ok(t.log.stops >= 1); assert.deepEqual(t.log.said.length, 2); t.cancel();
});
test('голоса нет — кадр держится по длине текста, а не мелькает', async () => {
  const t = await play([F('drums', 'Это длинная фраза, её надо успеть прочитать'), F('akk', 'Два')], { voiceMs: 0 }); await tick(400); assert.match(t.text(), /длинная/); t.cancel();
});
test('уход посреди сцены: дальше ничего не звучит', async () => { const t = await play([F('drums', 'Раз'), F('akk', 'Два')], { voiceMs: 30 }); await tick(5); t.cancel(); await tick(900); assert.deepEqual(t.log.said, ['S-drums-Раз']); });
test('музыкант в позе «играет» после слов сыграет свою фразу', async () => {
  const played = [], band = { load: async (i) => new Set(i), has: () => true, play: (x) => { played.push(x); return true; } }; const t = await play([{ ...F('drums', 'Раз'), pose: 'play' }], { band }); await until(() => played.length >= 4); assert.ok(played.every((x) => x.inst === 'drums')); t.cancel();
});
test('рисунок не загрузился — имя и реплика на месте', async () => {
  const t = await play([F('drums', 'Раз')], { voiceMs: 500 }); await tick(); const img = findAll(t.stage, (e) => e.tag === 'img' && /drums/.test(e.src ?? ''))[0]; assert.ok(img); img.listeners.error.forEach((f) => f()); assert.equal(img.hidden, true); assert.match(t.text(), /Раз/); t.cancel();
});

// ---------- показ в объяснениях: ритм-поезд и нотный стан ----------
test('объяснение показывает поезд ритма и ноты на стане', async () => {
  const { fakeDom, findAll, textOf } = await import('./fixtures/fake-dom.mjs'); const mk = document.createElement = fakeDom(); document.createElementNS = (_, tag) => mk(tag);
  const { renderShow } = await import('../app/js/ui/show.js'), { validateLesson } = await import('../app/js/core/lesson.js');
  const train = document.createElement('div'); renderShow(train, { kind: 'train', pattern: 'ta ti-ti ta-a', meter: 4 }, { content: {} });
  assert.equal(findAll(train, (e) => /(^| )rt-wagon( |$)/.test(e.className ?? '')).length, 4);
  const staff = document.createElement('div'); renderShow(staff, { kind: 'staff', notes: ['1-0', '3-0'] }, { content: {} });
  assert.equal(findAll(staff, (e) => e.className === 'show-staff-card').length, 2); assert.match(textOf(staff), /ми.*соль/is);
  const errs = (show) => validateLesson({ id: 'R1', planet: 'p', title: 't', kind: 'new', steps: [{ type: 'say', block: 'new', id: 'R1-01', text: 'а', show }, { type: 'finish', block: 'final' }] });
  assert.deepEqual(errs({ kind: 'train', pattern: 'ta ta', meter: 2 }), []); assert.ok(errs({ kind: 'train', pattern: 'ta bom', meter: 2 }).length);
  assert.deepEqual(errs({ kind: 'staff', notes: ['1-0'] }), []); assert.ok(errs({ kind: 'staff', notes: [] }).length);
});
test('сцена с готовой картинкой: музыканты уже на ней, отдельно стоит только Аккордий', async () => {
  const { fakeDom, findAll } = await import('./fixtures/fake-dom.mjs'); document.createElement = fakeDom();
  const { run } = await import('../app/js/steps/story.js'); let alive = true; const seen = [];
  const stage = document.createElement('div'), app = { silent: true, akkordiy: { hide() {}, show() {} }, voice: { say: async () => {}, stop() {} }, audio: { synth: {} } };
  const ui = { layout() {}, alive: () => alive, onCancel() {}, setNext: async () => {} };
  const frames = [['hush', 'smile'], ['akk', 'wave']].map(([who, pose], i) => ({ who, pose, id: `C10-${i}`, text: 'а' }));
  const done = run(stage, { type: 'story', bg: 'assets/bg/story-concert.webp', frames }, app, ui);
  const shot = () => findAll(stage, (e) => /st-hero/.test(e.className ?? '') && !e.hidden).map((e) => e.src);
  seen.push(shot()); await new Promise((r) => setTimeout(r, 1300)); seen.push(shot()); await done; alive = false;
  assert.deepEqual(seen, [[], ['assets/akkordiy/wave.webp']]); assert.match(findAll(stage, (e) => /(^| )st( |$)/.test(e.className ?? ''))[0].className, /st-pic/);
});
