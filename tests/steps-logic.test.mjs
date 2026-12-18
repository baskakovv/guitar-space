import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayLogic } from '../app/js/steps/play-logic.js';
import { createTuneLogic, nearestString } from '../app/js/steps/tune-logic.js';
import { makeEarRounds } from '../app/js/steps/ear-logic.js';
import { patternToBeats, judgeEcho, judgePulse, rhythmTolerances } from '../app/js/steps/echo-logic.js';
import { stringFromOnset } from '../app/js/steps/mic-util.js';

// непрерывный звук: событие каждые 100 мс (как note у настоящего микрофона)
const hold = (t, freq, from, to, step = 100) => { for (let ms = from; ms <= to; ms += step) t.feed({ freq, tMs: ms }); };

function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

test('play: лесенка 6-5-4-3 ×2', () => { const p = createPlayLogic({ targets: [6, 5, 4, 3], count: 2 });
  assert.equal(p.feed({ string: 6, tMs: 0 }).kind, 'hit'); assert.equal(p.feed({ string: 6, tMs: 500 }).kind, 'wrong');
  for (const s of [5, 4, 3, 6, 5, 4, 3]) p.feed({ string: s, tMs: 1000 }); assert.ok(p.isDone()); assert.equal(p.score(), 8 / 9); });
test('play: idle через 20 с и только один раз', () => { const p = createPlayLogic({ targets: [1], count: 4 });
  assert.equal(p.tick(19000), null); assert.equal(p.tick(20001), 'idle'); assert.equal(p.tick(25000), null); });
test('play: после hit idle снова отсчитывается', () => { const p = createPlayLogic({ targets: [1], count: 4 });
  p.tick(20001); p.feed({ string: 1, tMs: 21000 });
  assert.equal(p.tick(30000), null); assert.equal(p.tick(41001), 'idle'); });
test('play: «Получилось ✓» без микрофона завершает шаг', () => { const p = createPlayLogic({ targets: [6], count: 8 }); p.confirm(); assert.ok(p.isDone()); assert.equal(p.score(), null); });
test('play: подтверждено после половины — оценка по попаданиям', () => {
  const p = createPlayLogic({ targets: [6], count: 4 });
  p.feed({ string: 6, tMs: 0 }); p.feed({ string: 6, tMs: 1 }); p.feed({ string: 6, tMs: 2 }); p.confirm();
  assert.equal(p.score(), 1); });
test('play: оценка не ниже 0.5', () => {
  const p = createPlayLogic({ targets: [6], count: 1 });
  for (let i = 0; i < 9; i++) p.feed({ string: 5, tMs: i }); p.feed({ string: 6, tMs: 10 });
  assert.equal(p.score(), 0.5); });
test('play: string null игнорируется', () => { const p = createPlayLogic({ targets: [6], count: 1 }); assert.equal(p.feed({ string: null, tMs: 0 }).kind, 'ignored'); });
test('tune: держим 1 с в зелёной зоне → следующая струна', () => { const t = createTuneLogic({ strings: [6, 5] });
  hold(t, 82.5, 0, 1100); assert.equal(t.current(), 5);
  assert.equal(t.feed({ freq: 104, tMs: 1200 }).state, 'low'); });
test('tune: сорвали зелёную зону — отсчёт заново; чужая струна = other; skip', () => {
  const t = createTuneLogic({ strings: [6, 5] });
  hold(t, 82.41, 0, 400); hold(t, 90, 500, 700); hold(t, 82.41, 800, 1500); assert.equal(t.current(), 6); // сорвали надолго — отсчёт заново
  let st; for (let ms = 1600; ms <= 2000; ms += 100) st = t.feed({ freq: 146.8, tMs: ms }).state; // ре вместо ми: чужая струна
  assert.equal(st, 'other'); t.resetHold();
  hold(t, 82.41, 2100, 3700); assert.equal(t.current(), 5);
  t.skip(); assert.ok(t.isDone()); });
test('ear: детерминированно и без повторов подряд', () => { const r = makeEarRounds('high-low', [6, 1], 6, seeded(1));
  assert.equal(r.length, 6); assert.ok(r.every(x => (x.play[0] <= 3) === (x.answer === 'high')));
  for (let i = 1; i < r.length; i++) assert.notDeepEqual(r[i], r[i - 1]); });
test('ear: up-down, which-string, same-different', () => {
  const ud = makeEarRounds('up-down', [5, 4, 3], 8, seeded(2));
  assert.ok(ud.every(x => x.play.length === 2 && x.play[0] !== x.play[1] && (x.answer === 'up') === (x.play[1] < x.play[0])));
  const ws = makeEarRounds('which-string', [6, 5, 4], 6, seeded(3));
  assert.ok(ws.every(x => x.answer === String(x.play[0]) && x.options.length === 3));
  const sd = makeEarRounds('same-different', [6, 5, 4], 12, seeded(4));
  assert.ok(sd.every(x => (x.answer === 'same') === (x.play[0] === x.play[1])));
  assert.ok(sd.some(x => x.answer === 'same') && sd.some(x => x.answer === 'different')); });
test('echo: ритм', () => { assert.deepEqual(patternToBeats('ta ti-ti ta-a sh ta'), { onsets: [0, 1, 1.5, 2, 5], totalBeats: 6 });
  assert.equal(judgeEcho([0, 1, 2], [5000, 6100, 7050], 1000).ok, true);
  assert.equal(judgeEcho([0, 1, 2], [5000, 6500, 7000], 1000).timingOk, false);
  assert.equal(judgeEcho([0, 1, 2], [5000, 6000], 1000).countOk, false); });
test('pulse', () => { assert.equal(judgePulse([0, 1010, 1990, 3020], 1000).steady, true);
  assert.equal(judgePulse([0, 500, 1400, 2500], 1000).steady, false);
  // вдвое чаще сердца или вдвое реже — не «ровно», даже если касания на сетке
  assert.equal(judgePulse([0, 500, 1000, 1500, 2000, 2500, 3000, 3500], 1000, 0.2, { beats: 4 }).steady, false);
  assert.equal(judgePulse([0, 2000], 1000, 0.2, { beats: 4 }).steady, false);
  assert.equal(judgePulse([0, 1010, 1990, 3020, 4000], 1000, 0.2, { beats: 4 }).steady, true); });
test('play: reset заново запускает отсчёт бездействия', () => { const p = createPlayLogic({ targets: [1], count: 4 });
  p.reset(30000); assert.equal(p.tick(45000), null); assert.equal(p.tick(50001), 'idle'); });
test('tune: пауза между звуками сбрасывает удержание зелёной зоны', () => {
  const t = createTuneLogic({ strings: [6, 5] });
  t.feed({ freq: 82.41, tMs: 0 });
  t.feed({ freq: 82.41, tMs: 10000 }); // тот же щипок «спустя 10 с» не должен засчитаться
  assert.equal(t.current(), 6);
  t.feed({ freq: 82.41, tMs: 11100 }); // пауза 1,1 с > gapMs
  assert.equal(t.current(), 6);
  hold(t, 82.41, 12000, 13000); assert.equal(t.current(), 5);
});
test('tune: resetHold обнуляет отсчёт', () => {
  const t = createTuneLogic({ strings: [6, 5] });
  hold(t, 82.41, 0, 800); t.resetHold(); hold(t, 82.41, 900, 1500); assert.equal(t.current(), 6);
});
test('tune: граница «другой струны» — 299 и 301 цент, зелёная ±12', () => {
  const f0 = 82.4069;
  const at = (c) => createTuneLogic({ strings: [6] }).feed({ freq: f0 * 2 ** (c / 1200), tMs: 0 }).state;
  assert.equal(at(299), 'high'); assert.equal(at(301), 'other'); assert.equal(at(-299), 'low'); assert.equal(at(-301), 'other');
  assert.equal(at(11.9), 'ok'); assert.equal(at(12.5), 'high'); // значения по умолчанию у логики; тюнер в игре берёт ±20
});
test('echo: граница допуска 0,35 доли', () => {
  assert.equal(judgeEcho([0, 1], [0, 1349], 1000).timingOk, true);
  assert.equal(judgeEcho([0, 1], [0, 1351], 1000).timingOk, false);
  assert.equal(judgeEcho([0, 1], [0, 651], 1000).timingOk, true);
  assert.equal(judgeEcho([0, 1], [0, 649], 1000).timingOk, false);
});
test('echo: пауза в конце образца', () => {
  assert.deepEqual(patternToBeats('ta sh'), { onsets: [0], totalBeats: 2 });
  assert.deepEqual(patternToBeats('ta-a sh sh'), { onsets: [0], totalBeats: 4 });
});
test('mic-util: stringFromOnset', () => {
  assert.equal(stringFromOnset(null), null); assert.equal(stringFromOnset({ freq: null }), null);
  assert.equal(stringFromOnset({ freq: 82.41 }), 6); assert.equal(stringFromOnset({ freq: 1000 }), null);
  // шестую микрофон слышит на октаву выше — это всё равно шестая; первая струна остаётся первой
  assert.equal(stringFromOnset({ freq: 164.8 }), 6); assert.equal(stringFromOnset({ freq: 220 }), 5);
  assert.equal(stringFromOnset({ freq: 329.6 }), 1); assert.equal(stringFromOnset({ freq: 659.3 }), 1);
  for (const s of [1, 2, 3, 4, 5, 6]) { // ±1 октава каждой открытой струны — она же
    const f = [329.63, 246.94, 196, 146.83, 110, 82.41][s - 1];
    assert.equal(stringFromOnset({ freq: f * 2 }), s);
    if (s !== 1) assert.equal(stringFromOnset({ freq: f / 2 }), s);
  }
  // ми малой октавы — и шестая на октаву выше, и первая на октаву ниже: ошибка «на октаву выше» у толстой струны частая → шестая
  assert.equal(stringFromOnset({ freq: 164.8 }), 6);
});

// ---------- микрофон: сокращение глушения ----------
import { muteFor, holdMute, shortenMute } from '../app/js/steps/mic-util.js';
test('shortenMute: сокращает глушение, не удлиняет и не снимает удержание объяснения', async () => {
  const calls = [];
  const mk = () => ({ mic: { mute: () => calls.push('mute'), unmute: () => calls.push('unmute') } });
  // сокращает: 60 с → 40 мс, микрофон оживает быстро
  let app = mk();
  muteFor(app, 60000);
  shortenMute(app, 40);
  assert.ok(app.muteState.until - performance.now() <= 41);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(calls.at(-1), 'unmute');
  // не удлиняет
  app = mk(); muteFor(app, 30);
  const before = app.muteState.until;
  shortenMute(app, 5000);
  assert.equal(app.muteState.until, before);
  await new Promise((r) => setTimeout(r, 60));
  // не снимает удержание
  app = mk(); calls.length = 0;
  holdMute(app); shortenMute(app, 10);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(app.muteState.until, Infinity);
  assert.ok(!calls.includes('unmute'));
  // удержание объяснения: остаток глушения «Послушать» урезается, после закрытия карточки микрофон не глух 25 с
  app = mk(); muteFor(app, 25000); holdMute(app);
  shortenMute(app, 50);
  assert.equal(app.muteState.until, Infinity);
  assert.ok(app.muteState.held - performance.now() <= 51, 'held урезан до хвоста');
  const { releaseMute } = await import('../app/js/steps/mic-util.js');
  releaseMute(app, 20);
  assert.ok(app.muteState.until - performance.now() <= 60, 'после закрытия глушение короткое');
  clearTimeout(app.muteState.timer);
  // без глушения — ничего
  app = mk(); shortenMute(app, 10); assert.equal(app.muteState, undefined);
  clearTimeout(app.muteState?.timer);
});

// ---------- ear: ответ вне вариантов ----------
test('ear: ответ микрофона вне вариантов игнорируется без штрафа и без падения', async () => {
  const { fakeDom, findAll } = await import('./fixtures/fake-dom.mjs');
  const mk = fakeDom();
  const { run } = await import('../app/js/steps/ear.js');
  const subs = new Set();
  const said = [], played = [];
  const ui = { alive: () => true, layout() {}, pose() {}, showDadTip() {}, onCancel() {}, later: (ms, fn) => setTimeout(fn, ms), say: async (l) => { said.push(l); }, setNext: async () => {} };
  const app = {
    dev: true, silent: true, mic: { state: 'ok', on: (t, f) => { subs.add(f); return () => subs.delete(f); }, mute() {}, unmute() {}, listening() {} },
    audio: { ctx: { currentTime: 0 }, synth: { pluck: (m) => played.push(m), chime() {}, bell() {} } }, akkordiy: { talking: false },
    content: { common: { ear: {}, earLines: { listen: { id: 'l', text: 'l' }, touch: { id: 't', text: 't' }, play: { id: 'pl', text: 'pl' } }, praise: [{ id: 'p', text: 'p' }], retry: [{ id: 'r', text: 'r' }] } },
  };
  const step = { game: 'which-string', rounds: 1, prompt: { id: 'x', text: 'x' }, strings: [1, 2, 3] };
  const stage = mk('div');
  const p = run(stage, step, app, ui);
  for (let i = 0; i < 100 && !played.length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(played.length, 'раунд сыгран');
  findAll(stage, (e) => e.attrs?.['data-v'] != null).forEach((e) => { e.dataset.v = e.attrs['data-v']; }); // fake-dom не зеркалит data-* в dataset
  const errs = [];
  for (const f of subs) { try { f({ freq: 110, tMs: 0 }); } catch (e) { errs.push(e); } } // A2 = 5-я струна, вне 1..3
  assert.deepEqual(errs, []);
  assert.ok(!said.some((l) => l.id === 'r'), 'реплика «попробуй ещё» не звучит');
  // раунд заканчивается верным ответом с первой попытки: ответ вне вариантов не снял балл
  const { OPEN_STRINGS } = await import('../app/js/core/notes.js');
  const right = String(OPEN_STRINGS.findIndex((x) => x.midi === played[0]) + 1);
  const card = findAll(stage, (e) => e.attrs?.['data-v'] === right)[0];
  assert.ok(card, 'карточка верной струны есть');
  assert.ok(String(card.attrs?.class ?? card.className).includes('ear-view'), 'микрофон ок: карточки только для просмотра');
  assert.ok(!card.listeners?.click?.length, 'у карточки нет обработчика нажатия');
  assert.ok(said.some((l) => l.id === 'pl') && !said.some((l) => l.id === 't'), 'говорит «Сыграй», а не «Нажми»');
  const hz = 440 * 2 ** ((played[0] - 69) / 12);
  for (const f of subs) f({ freq: hz, tMs: 0 }); // ответ — игрой
  const res = await p;
  assert.equal(res.score, 1);
});

test('tune: дрожащие замеры — медиана держит зелёную зону, одиночный выброс не сбивает', () => {
  const t = createTuneLogic({ strings: [3, 2] }); const f0 = 196;
  const jit = [5, -9, 14, -3, 40, 8, -11, 6, -700, 2, 9, -6, 11];
  jit.forEach((c, k) => t.feed({ freq: f0 * 2 ** (c / 1200), tMs: k * 100 }));
  assert.equal(t.current(), 2, 'удержание 1 с прошло, несмотря на выбросы 40 и −700 центов');
});
test('tune: гистерезис — вошли в ±12, держимся до ±18', () => {
  const t = createTuneLogic({ strings: [3] }); const f = (c) => 196 * 2 ** (c / 1200);
  for (let k = 0; k < 5; k++) t.feed({ freq: f(10), tMs: k * 100 });
  assert.equal(t.feed({ freq: f(16), tMs: 500 }).state, 'ok');
  for (let k = 6; k < 12; k++) t.feed({ freq: f(25), tMs: k * 100 });
  assert.equal(t.feed({ freq: f(25), tMs: 1200 }).state, 'high');
});
test('tune: сильно расстроенная струна (−2,5 тона) — «подтяни», а не «другая струна»; октава — та же струна', () => {
  const at = (c, s = 6) => { const t = createTuneLogic({ strings: [s] }); let r; for (let k = 0; k < 5; k++) r = t.feed({ freq: 82.41 * 2 ** (c / 1200), tMs: k * 50 }); return r; };
  assert.equal(at(-280).state, 'low');
  const oct = at(1205); assert.equal(oct.state, 'ok'); assert.ok(Math.abs(oct.cents - 5) < 0.5, 'обертон на октаву свёрнут к струне');
  assert.equal(at(1000).state, 'other', 'ре вместо ми (не октава) — другая струна');
  assert.equal(at(2400).state, 'other', 'первая струна (две октавы выше шестой) — не шестая');
});
test('tune: настроенная шестая ещё звенит после перехода на пятую — «уже настроена», а не «другая струна»', () => {
  const t = createTuneLogic({ strings: [6, 5] });
  hold(t, 82.41, 0, 1100); assert.equal(t.current(), 5);
  const r = t.feed({ freq: 82.5, tMs: 1150 }); assert.equal(r.prev, 6); assert.equal(r.state, 'ok');
  assert.equal(t.feed({ freq: 165, tMs: 1200 }).prev, 6, 'и её обертон на октаву');
  assert.equal(t.feed({ freq: 146.8, tMs: 1300 }).state, 'other', 'ре — по-прежнему другая струна');
  hold(t, 110, 1800, 2900); assert.ok(t.isDone());
});

test('tune: мягкий режим тюнера в игре — зелёная ±20, держится до ±28', () => {
  const t = createTuneLogic({ strings: [6], okCents: 20, keepCents: 28, holdMs: 1e9 }); const f = (c) => 82.41 * 2 ** (c / 1200);
  for (let k = 0; k < 5; k++) t.feed({ freq: f(19), tMs: k * 100 });
  assert.equal(t.feed({ freq: f(19), tMs: 500 }).state, 'ok');
  for (let k = 6; k < 12; k++) t.feed({ freq: f(26), tMs: k * 100 });
  assert.equal(t.feed({ freq: f(26), tMs: 1200 }).state, 'ok', 'гистерезис держит до ±28');
  const u = createTuneLogic({ strings: [6], okCents: 20, keepCents: 28 }); let r;
  for (let k = 0; k < 5; k++) r = u.feed({ freq: f(22), tMs: k * 100 });
  assert.equal(r.state, 'high', 'вход — только в ±20');
});

test('earMode: играть — при живом микрофоне и вариантах-струнах; иначе нажимать', async () => {
  const { earMode } = await import('../app/js/steps/ear-logic.js');
  assert.equal(earMode({ micOk: true, options: ['1', '2', '3'] }), 'play');
  assert.equal(earMode({ micOk: false, options: ['1', '2', '3'] }), 'tap');
  assert.equal(earMode({ micOk: true, options: ['high', 'low'] }), 'tap');
  assert.equal(earMode({ micOk: true, options: ['same', 'different'] }), 'tap');
  assert.equal(earMode({ micOk: true, options: ['1', 'low'] }), 'tap');
  assert.equal(earMode({ micOk: true, options: [] }), 'tap');
});

test('createThrottle: не чаще раза в интервал', async () => {
  const { createThrottle } = await import('../app/js/steps/ear-logic.js');
  let t = 0; const th = createThrottle(5000, () => t);
  assert.equal(th.allow(), true);
  t = 4999; assert.equal(th.allow(), false);
  t = 5000; assert.equal(th.allow(), true);
});

test('ear (игра): через 12 с молчания «Сыграй…» повторяется и звучит подсказка; нераспознанная нота — намёк без голоса и без штрафа', async () => {
  const { fakeDom } = await import('./fixtures/fake-dom.mjs');
  const mk = fakeDom();
  const { run } = await import('../app/js/steps/ear.js');
  const subs = new Set(), said = [], played = [], timers = [];
  let idle = 0;
  const ui = { alive: () => true, layout() {}, pose() {}, showDadTip() {}, onCancel() {}, idleHint: async () => { idle++; },
    later: (ms, fn) => { const t = { ms, fn }; timers.push(t); return ms < 1000 ? setTimeout(fn, 0) : 0; }, say: async (l) => { said.push(l.id); }, setNext: async () => {} };
  const app = {
    dev: true, silent: true, mic: { state: 'ok', on: (t, f) => { subs.add(f); return () => subs.delete(f); }, mute() {}, unmute() {}, listening() {} },
    audio: { ctx: { currentTime: 0 }, synth: { pluck: (m) => played.push(m), chime() {}, bell() {} } }, akkordiy: { talking: false },
    content: { common: { ear: {}, earLines: { listen: { id: 'l', text: 'l' }, touch: { id: 't', text: 't' }, play: { id: 'pl', text: 'pl' } }, praise: [{ id: 'p', text: 'p' }], retry: [{ id: 'r', text: 'r' }] } },
  };
  const stage = mk('div');
  run(stage, { game: 'which-string', rounds: 1, prompt: { id: 'x', text: 'x' }, strings: [1, 2, 3] }, app, ui);
  for (let i = 0; i < 100 && !played.length; i++) await new Promise((r) => setTimeout(r, 20));
  const before = said.length;
  for (const f of subs) f({ freq: 110, tMs: 0 }); // чужая струна
  for (const f of subs) f({ freq: 110, tMs: 0 });
  assert.equal(timers.filter((t) => t.ms === 1800).length, 1, 'намёк «не расслышал» не чаще раза в 5 с');
  assert.ok(!said.slice(before).includes('r'), 'не штраф и не голос');
  const t12 = timers.filter((t) => t.ms === 12000).pop();
  assert.ok(t12, 'таймер молчания на 12 с');
  await t12.fn(); await new Promise((r) => setTimeout(r, 5));
  assert.equal(said.slice(before).filter((x) => x === 'pl').length, 1);
  assert.equal(idle, 1);
});

test('мягкий ритм в «Повтори» и «Пульсе»: по умолчанию шире, «Ритм построже» — прежние 0,35 и 0,2', () => {
  assert.deepEqual(rhythmTolerances({}), { echo: 0.5, pulse: 0.3 });
  assert.deepEqual(rhythmTolerances(undefined), { echo: 0.5, pulse: 0.3 });
  assert.deepEqual(rhythmTolerances({ rhythmStrict: true }), { echo: 0.35, pulse: 0.2 });
  // хлопок на 0,4 доли позже: строго — мимо, мягко — засчитан
  assert.equal(judgeEcho([0, 1, 2], [0, 1400, 2000], 1000, 0.35).ok, false);
  assert.equal(judgeEcho([0, 1, 2], [0, 1400, 2000], 1000, 0.5).ok, true);
  // шаги с ошибкой ~0,25 доли: строго — неровно, мягко — ровно
  assert.equal(judgePulse([0, 1250, 1750, 3250], 1000).steady, false);
  assert.equal(judgePulse([0, 1250, 1750, 3250], 1000, 0.3).steady, true);
});

test('ear «светлый или грустный»: играет аккорд целиком, ответ по мажору и минору', () => {
  const r = makeEarRounds('major-minor', ['C', 'Am', 'Em', 'G'], 8, seeded(5));
  assert.equal(r.length, 8); for (const x of r) { assert.deepEqual(x.options, ['major', 'minor']); assert.equal(x.play.length, 1); assert.equal(x.answer, /m$/.test(x.play[0]) ? 'minor' : 'major'); }
  assert.ok(new Set(r.map((x) => x.answer)).size === 2); for (let i = 1; i < r.length; i++) assert.notEqual(r[i].play[0], r[i - 1].play[0]);
});

// ---------- подсказка уху: какие ноты ждёт шаг ----------
test('listen(…, expect): ухо узнаёт ожидаемые ноты, пока шаг жив; микрофон без expect (фальшивый) не мешает', async () => {
  const { listen, openMidis } = await import('../app/js/steps/mic-util.js');
  const cancels = []; let fn = null;
  const app = { mic: { on: () => () => {}, listening() {}, expect: (f) => { fn = f; return () => { fn = null; }; } } }, ui = { onCancel: (f) => cancels.push(f) };
  listen(app, ui, 'onset', () => {}, () => openMidis([1, null, 6]));
  assert.deepEqual(fn(), [64, 40]); cancels.forEach((f) => f()); assert.equal(fn, null);
  assert.equal(openMidis([null, undefined]), null, 'ждать нечего');
  assert.doesNotThrow(() => listen({ mic: { on: () => () => {}, listening() {} } }, ui, 'onset', () => {}, () => [64]));
});
test('каждый шаг, который слушает щипки по высоте, говорит уху, чего ждёт', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['steps/song', 'steps/play', 'steps/echo', 'steps/rhythm', 'steps/ear', 'steps/melt', 'steps/meteors', 'steps/chord', 'ui/cabin']) {
    const src = readFileSync(new URL(`../app/js/${f}.js`, import.meta.url), 'utf8'), from = src.lastIndexOf("listen(app, ui, 'onset'");
    assert.ok(from > 0, f); assert.match(src.slice(from), /\n  \}, (isString \? )?\(\) =>/, `${f}: нет подсказки`);
  }
});

test('tune: после всех струн стрелка живая — ближайшая струна и центы (free)', () => {
  const t = createTuneLogic({ strings: [6, 5] }); t.skip();
  const f2 = 246.94 * 2 ** (20 / 1200); let r;
  for (let k = 0; k < 5; k++) r = t.feed({ freq: f2, tMs: k * 50 });
  assert.equal(r.string, 2); assert.equal(r.state, 'high'); assert.equal(r.free, true); assert.ok(Math.abs(r.cents - 20) < 1, `cents ${r.cents}`);
  const u = createTuneLogic({ strings: [6] }); hold(u, 82.41, 0, 1100); assert.ok(u.isDone());
  assert.equal(u.feed({ freq: 110, tMs: 1200 }).free, true, 'и после настройки по порядку');
});
test('tune: уже настроенная струна — живые центы (prev), порядок не меняется', () => {
  const t = createTuneLogic({ strings: [6, 5] }); hold(t, 82.41, 0, 1100); assert.equal(t.current(), 5);
  let r; for (let k = 0; k < 5; k++) r = t.feed({ freq: 82.41 * 2 ** (-25 / 1200), tMs: 1200 + k * 50 });
  assert.equal(r.state, 'low'); assert.equal(r.prev, 6); assert.ok(Math.abs(r.cents + 25) < 1);
  assert.equal(t.current(), 5); assert.ok(!r.free);
  hold(t, 110, 2000, 3100); assert.ok(t.isDone(), 'пятая принимается как обычно');
});
test('nearestString: ближайшая струна, октавный скачок у шестой', () => {
  const a = nearestString(82.41 * 2 * 2 ** (5 / 1200)); assert.equal(a.string, 6); assert.ok(Math.abs(a.cents - 5) < 0.5);
  const b = nearestString(110 * 2 ** (-30 / 1200)); assert.equal(b.string, 5); assert.ok(Math.abs(b.cents + 30) < 0.5);
  assert.equal(nearestString(329.63).string, 1);
});
