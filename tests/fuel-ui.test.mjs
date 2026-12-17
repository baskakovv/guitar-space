// Машинное отделение: новый урок ждёт топлива, знакомые игры наполняют бак (app/js/ui/fuel.js, вход в урок в lesson-player.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, textOf, byLabel } from './fixtures/fake-dom.mjs';
fakeDom();
const { initScreens, showScreen, registerScreen } = await import('../app/js/ui/screens.js');
const { registerLesson } = await import('../app/js/ui/lesson-player.js');
const { registerFuel, fuelRun } = await import('../app/js/ui/fuel.js');
const P = await import('../app/js/store/progress.js');

const D = '2026-12-17', IDS = ['K4', 'K5', 'K6', 'Z1', 'Z2', 'Z3', 'Z4'];
const read = (f) => JSON.parse(readFileSync(new URL(`../app/content/${f}`, import.meta.url), 'utf8'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 1500) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('не дождались'); await tick(5); } };
function makeApp({ micState = 'ok' } = {}) {
  let s = P.emptyState(); for (const id of IDS) s = P.completeLesson(s, id, 3, '2026-12-13');
  const said = [];
  return { said, dev: false, silent: true, today: () => D, mic: { state: micState, on: () => () => {}, start() {} }, voice: { stop() {}, prefetch() {} },
    akkordiy: { pose() {}, say: async (l) => { said.push(l.id); }, clear() {}, show() {}, hide() {} }, audio: { synth: { chime() {}, cancel() {} } },
    progress: { get: () => s, update: (f) => { s = f(s); } },
    content: { common: read('common.json'), planets: read('planets.json'), lesson: async (id) => read(`lessons/${id}.json`), song: async (id) => read(`songs/${id}.json`) } };
}
/** Прогон заправки: каждая игра длится `sec` и даёт оценку `score`. */
function runWith(app, { sec = 100, score = 1, left = null } = {}) {
  let t = 0; const games = [], went = [];
  const el = document.createElement('section');
  const play = async (id, o) => { games.push(o.inline.steps[0]); t += sec * 1000; return games.length === left ? { left: true } : { left: true, finished: true, scores: [score] }; }; // как настоящий плеер
  const p = fuelRun(el, { then: 'Z5' }, app, { play, clock: () => t, go: (...a) => went.push(a), pause: 0 });
  return { el, games, went, p, start: async () => { await until(() => byLabel(el, 'Заправить')); byLabel(el, 'Заправить').click(); await p; } };
}

test('новый урок с пустым баком открывает машинное отделение, с полным — сам урок', async () => {
  const app = makeApp(), root = document.createElement('div'); let fuel = null;
  initScreens(root, app); registerLesson(); registerScreen('fuel', { mount: (el, params) => { fuel = params; } });
  await showScreen('lesson', { lessonId: 'Z5' });
  assert.equal(document.body.dataset.screen, 'fuel'); assert.deepEqual(fuel, { then: 'Z5' });
  fuel = null; showScreen('lesson', { lessonId: 'Z2' }); await tick(60); assert.equal(fuel, null, 'повтор — без топлива');
  app.progress.update((s) => P.addFuel(s, 150)); showScreen('lesson', { lessonId: 'Z5' }); await tick(60); assert.equal(fuel, null); assert.equal(document.body.dataset.screen, 'lesson');
  await showScreen('home');
});
test('знакомые игры наполняют бак, и корабль летит к уроку', async () => {
  const app = makeApp(), r = runWith(app, { sec: 80 }); await r.start();
  assert.equal(r.games.length, 2); assert.deepEqual(r.went, [['lesson', { lessonId: 'Z5' }]]);
  assert.equal(app.progress.get().fuel.sec, 160); assert.ok(app.said.includes('C-fuel-full'));
  assert.ok(r.games.every((g) => g._fuel));
});
test('набор кончился, а бак не полон — собирается новый, другой', async () => {
  const app = makeApp(), r = runWith(app, { sec: 30 }); await r.start();
  assert.equal(r.games.length, 5); assert.notDeepEqual(r.games.slice(0, 3).map((g) => g.type), r.games.slice(3).map((g) => g.type));
});
test('ушёл домой — набранное осталось', async () => {
  const app = makeApp(), r = runWith(app, { sec: 80, left: 2 }); await r.start();
  assert.deepEqual(r.went, [['home', {}]]); assert.equal(app.progress.get().fuel.sec, 80);
});
test('оценок нет вообще (шаги падают) — ребёнок не застревает', async () => {
  const app = makeApp(), r = runWith(app, { score: null }); await r.start();
  assert.ok(r.games.length <= 8); assert.deepEqual(r.went, [['lesson', { lessonId: 'Z5' }]]);
});
test('без микрофона засчитывается время игры', async () => {
  const app = makeApp({ micState: 'denied' }), r = runWith(app, { score: null, sec: 100 }); await r.start();
  assert.equal(r.games.length, 2);
});
test('регистрация экрана', () => { registerFuel(); assert.ok(textOf(document.createElement('div')) === ''); });
test('настоящий плеер: доигранная игра и «Назад» отличаются признаком finished — на него и смотрит заправка', async () => {
  const { playLesson } = await import('../app/js/ui/lesson-player.js');
  const steps = [{ type: 'pulse', prompt: { id: 'x', text: 'x' } }];
  const run = (body) => { const app = makeApp(), el = document.createElement('section'); return { el, p: playLesson('FUEL', { el, inline: { id: 'FUEL', steps }, loadStep: async () => ({ run: body }), backLabel: '◀ Домой' }, app) }; };
  const done = await run(async () => ({ score: 0.9 })).p; assert.equal(done.finished, true); assert.deepEqual(done.scores, [0.9]);
  const t = run(() => new Promise(() => {})); await until(() => byLabel(t.el, 'Домой')); await tick(20); byLabel(t.el, 'Домой').click(); const gone = await t.p; assert.ok(!gone.finished);
});
test('игра внутри другого экрана выглядит как урок, после неё экран и фон — прежние; ушли на другой экран — его не трогаем', async () => {
  const { playLesson } = await import('../app/js/ui/lesson-player.js');
  const play = (body, signal) => { const el = document.createElement('section'); el.style.backgroundImage = 'url(ship)'; document.body.dataset.screen = 'fuel'; return { el, p: playLesson('FUEL', { el, inline: { id: 'FUEL', steps: [{ type: 'pulse', prompt: { id: 'x', text: 'x' } }] }, bgFrom: 'Z1', signal, loadStep: async () => ({ run: body }) }, makeApp()) }; };
  let during = null; const a = play(async () => { during = [document.body.dataset.screen, a.el.classList.has('screen-lesson'), a.el.style.backgroundImage]; return { score: 1 }; }); await a.p;
  assert.equal(during[0], 'lesson'); assert.equal(during[1], true); assert.notEqual(during[2], 'url(ship)'); assert.deepEqual([document.body.dataset.screen, a.el.classList.has('screen-lesson'), a.el.style.backgroundImage], ['fuel', false, 'url(ship)']);
  const ac = new AbortController(), b = play(() => new Promise(() => {}), ac.signal); await tick(20); document.body.dataset.screen = 'home'; ac.abort(); await b.p; assert.equal(document.body.dataset.screen, 'home');
});

// ---------- независимая проверка 17.12: заправка не должна запирать ребёнка ----------
test('ноту не слышно: через минуту без верной ноты появляется «Другая игра», после нескольких замен корабль летит', async () => {
  const app = makeApp(), el = document.createElement('section'), went = [], opts = [];
  const play = (id, o) => { opts.push(o); if (o.inline.steps[0].type === 'song') return Promise.resolve({ left: true, finished: true, scores: [null] }); return new Promise((r) => o.quit.addEventListener('abort', () => r({ left: true }))); }; // глухой микрофон: игра сама не кончится
  const p = fuelRun(el, { then: 'Z5' }, app, { play, go: (...a) => went.push(a), pause: 0, stuckMs: 40 });
  await until(() => byLabel(el, 'Заправить')); byLabel(el, 'Заправить').click();
  let swaps = 0; while (!went.length) { const b = byLabel(el, 'Другая игра'); if (b) { swaps++; b.click(); } await tick(10); assert.ok(opts.length < 8); }
  await p; assert.equal(swaps, 3); assert.equal(opts.length, 4); assert.deepEqual(went, [['lesson', { lessonId: 'Z5' }]]);
  assert.deepEqual(opts.map((o) => o.tuned), [false, true, true, true], 'уши настраиваем один раз за заправку'); assert.ok(opts.every((o) => o.dadSkip));
});
test('ребёнок играет верно — «Другая игра» не мешает; уход на другой экран её не показывает', async () => {
  const app = makeApp(), el = document.createElement('section'), ac = new AbortController(); let n = 0;
  const play = (id, o) => new Promise((r) => { const iv = setInterval(() => { n++; app.progress.update((s) => P.practice(s, 'n:1-0', true, D)); if (n === 8) { clearInterval(iv); r({ left: true, finished: true, scores: [1] }); } }, 15); o.signal.addEventListener('abort', () => { clearInterval(iv); r({ left: true }); }); });
  const p = fuelRun(el, { then: 'Z5' }, app, { play, go() {}, pause: 0, stuckMs: 60, signal: ac.signal, clock: () => n * 1e4 });
  await until(() => byLabel(el, 'Заправить')); byLabel(el, 'Заправить').click(); let seen = false;
  while (n < 7) { seen ||= Boolean(byLabel(el, 'Другая игра')); await tick(5); } assert.equal(seen, false); ac.abort(); await p;
});
test('в заправке папа может пропустить шаг, в песнях вне урока — нет', async () => {
  const { playLesson } = await import('../app/js/ui/lesson-player.js');
  const open = async (dadSkip) => { const app = makeApp(), el = document.createElement('section'); const p = playLesson('FUEL', { el, inline: { id: 'FUEL', steps: [{ type: 'pulse', prompt: { id: 'x', text: 'x' } }] }, dadSkip, loadStep: async () => ({ run: (st, s, a, ui) => { ui.showDadTip('подсказка'); return new Promise(() => {}); } }), backLabel: '◀ Домой' }, app); await until(() => byLabel(el, 'Папе')); await tick(20); byLabel(el, 'Папе').click(); const has = Boolean(byLabel(el, 'Пропустить шаг')); byLabel(el, 'Домой').click(); await p; return has; };
  assert.equal(await open(true), true); assert.equal(await open(false), false);
});
