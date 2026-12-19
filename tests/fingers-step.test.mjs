// Шаг fingers «Свой палец»: Лесенка и Якорь (сцена, микрофон, реплики, оценка).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom } from './fixtures/fake-dom.mjs';
import { validateLesson } from '../app/js/core/lesson.js';

// 2-я струна: до (лад 1) = 60, ре (лад 3) = 62, открытая си = 59. Кадр микрофона — каждые 20 мс.
const F = 20, LOW = 60, HIGH = 62, OPEN = 59;
const L = (id) => ({ id: `C-fingers-${id}`, text: id });
const COMMON = {
  fingers: Object.fromEntries(['ladder', 'anchorWarmup', 'honest', 'pluck', 'open', 'other', 'gap', 'run', 'dull', 'slip1', 'slip2', 'slip3', 'slip4'].map((k) => [k, L(k)])),
  praise: [{ id: 'C-praise-1', text: 'ура' }], almost: [{ id: 'C-almost-1', text: 'почти' }],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lineOf = (id) => ({ id: `Z11-${id}`, text: id });

async function mount(step, { mic = 'ok', seen = null } = {}) {
  const mk = fakeDom();
  const box = (tag) => { const e = mk(tag); e.getBoundingClientRect ??= () => ({ width: 0, height: 0, left: 0, top: 0 }); return e; };
  document.createElementNS = (_ns, tag) => box(tag);
  const baseCreate = document.createElement.bind(document);
  document.createElement = (tag) => { const e = baseCreate(tag); e.getBoundingClientRect ??= () => ({ width: 0, height: 0, left: 0, top: 0 }); return e; };
  globalThis.requestAnimationFrame = () => 0;
  const { run } = await import('../app/js/steps/fingers.js');
  const subs = [], said = [], timers = [], tails = [], clicks = [], cancels = [], chimes = [];
  let t = 0, nextCalls = 0, press;
  const nextP = new Promise((r) => { press = r; });
  const ui = {
    alive: () => true, layout() {}, pose() {}, showDadTip() {}, idleHint() {}, onExplain() {},
    onCancel: (fn) => cancels.push(fn),
    say: async (line) => { said.push(line.id); },
    setNext: () => { nextCalls++; return nextP; },
    later(ms, fn) { const x = { ms, fn }; timers.push(x); return x; },
    lesson: { id: 'Z11' },
  };
  const app = {
    mic: { state: mic, on(type, fn) { const s = [type, fn]; subs.push(s); return () => subs.splice(subs.indexOf(s), 1); }, tail: (on) => tails.push(on), listening() {} },
    content: { common: COMMON }, audio: { ctx: { currentTime: 0 }, synth: { click: (...a) => clicks.push(a), chime: (...a) => chimes.push(a) } },
    akkordiy: { talking: false }, dev: false, now: () => t, seen,
  };
  const stage = mk('div'); stage.closest = () => null;
  const p = run(stage, { type: 'fingers', prompt: lineOf('p'), ...step }, app, ui);
  await sleep(5);
  const emit = (type, ev) => subs.filter(([ty]) => ty === type).forEach(([, f]) => f(ev));
  const h = {
    p, said, timers, tails, clicks, chimes, cancels, emit, app, nextCalls: () => nextCalls, press,
    /** кадр: level, затем note (если высота есть) */
    frame(rms, midi) { t += F; emit('level', { rms }); if (midi != null) emit('note', { midi, tMs: t }); },
    /** щипок до, затем части [мс, midi] подряд с затуханием */
    strum(parts, { peak = 0.05, k = 0.985 } = {}) {
      for (let i = 0; i < 10; i++) h.frame(0.001, null);
      let r = peak;
      for (const [ms, midi] of parts) for (let e = 0; e < ms; e += F) { h.frame(r, midi); r *= k; }
    },
    wait: (ms) => { t += ms; },
    pluckMidi(midi) { t += 500; emit('onset', { tMs: t, freq: 440 * 2 ** ((midi - 69) / 12), rms: 0.05 }); },
  };
  return h;
}
const anchorStep = (o = {}) => ({ drill: 'anchor', pairs: [['2-1', '2-3']], rounds: 2, ...o });
const honestRound = (h) => h.strum([[600, LOW], [500, HIGH], [400, LOW]]);

test('валидатор: fingers/anchor без pairs — ошибка; пара с разных струн — ошибка; ladder с frets [3,1] — ошибка', () => {
  const lesson = (step) => ({ id: 'Z11', planet: 'zima', title: 't', kind: 'new', steps: [{ type: 'fingers', block: 'warmup', prompt: lineOf('p'), ...step }, { type: 'finish', block: 'warmup', id: 'Z11-f', text: 'ok' }] });
  const errs = (step) => validateLesson(lesson(step)).filter((e) => /fingers/.test(e));
  assert.equal(errs({ drill: 'anchor', pairs: [['1-1', '1-3']], rounds: 3, seconds: 30 }).length, 0, errs({ drill: 'anchor', pairs: [['1-1', '1-3']], rounds: 3 }).join());
  assert.equal(errs({ drill: 'ladder', string: 2, frets: [1, 2, 3], rounds: 3, tempo: 60 }).length, 0);
  assert.ok(errs({ drill: 'anchor', rounds: 2 }).length > 0);
  assert.ok(errs({ drill: 'anchor', pairs: [['1-1', '2-3']], rounds: 2 }).length > 0);
  assert.ok(errs({ drill: 'anchor', pairs: [['1-3', '1-1']], rounds: 2 }).length > 0);
  assert.ok(errs({ drill: 'anchor', pairs: [['1-0', '1-3']], rounds: 2 }).length > 0);
  assert.ok(errs({ drill: 'ladder', string: 2, frets: [3, 1], rounds: 3 }).length > 0);
  assert.ok(errs({ drill: 'ladder', string: 7, frets: [1, 2], rounds: 3 }).length > 0);
  assert.ok(errs({ drill: 'ladder', string: 2, frets: [1, 2, 5], rounds: 3 }).length > 0);
  assert.ok(errs({ drill: 'other', rounds: 3 }).length > 0);
});

test('якорь: 2 честных из rounds 2 → шаг завершён, score 1, сказано common.fingers.honest', async () => {
  const h = await mount(anchorStep());
  honestRound(h); h.wait(3000); honestRound(h);
  await sleep(10);
  assert.ok(h.said.includes('C-fingers-honest'), h.said.join());
  h.press();
  assert.equal((await h.p).score, 1);
  assert.deepEqual(h.tails.slice(0, 1), [true]);
});

test('якорь: broken/open → сказано common.fingers.open, счёт не растёт', async () => {
  const h = await mount(anchorStep());
  h.strum([[600, LOW], [400, OPEN]]);
  await sleep(10);
  assert.ok(h.said.includes('C-fingers-open'), h.said.join());
  assert.ok(!h.said.includes('C-fingers-honest'));
  h.press();
  assert.equal((await h.p).score, 0.3); // попытка была, честных нет
});

test('якорь: новый щипок на возврате → pluck; скольжение → other; тишина → gap', async () => {
  let h = await mount(anchorStep());
  h.strum([[600, LOW], [500, HIGH]]); h.frame(0.05, LOW); await sleep(5);
  assert.ok(h.said.includes('C-fingers-pluck'), h.said.join());
  h = await mount(anchorStep());
  h.strum([[600, LOW], [200, 61]]); await sleep(5);
  assert.ok(h.said.includes('C-fingers-other'), h.said.join());
  h = await mount(anchorStep());
  h.strum([[600, LOW]]); for (let i = 0; i < 10; i++) h.frame(0.001, null); await sleep(5);
  assert.ok(h.said.includes('C-fingers-gap'), h.said.join());
});

test('реплики-подсказки не чаще раза в 2,5 с', async () => {
  const h = await mount(anchorStep());
  h.strum([[600, LOW], [400, OPEN]]); h.strum([[600, LOW], [400, OPEN]]);
  await sleep(5);
  assert.equal(h.said.filter((x) => x === 'C-fingers-open').length, 1);
});

test('Дальше в начале: нажали сразу → score null (не было попыток)', async () => {
  const h = await mount(anchorStep());
  assert.equal(h.nextCalls(), 1);
  h.press();
  assert.equal((await h.p).score, null);
});

test('нет микрофона: шаг сразу даёт Дальше, score null', async () => {
  const h = await mount(anchorStep(), { mic: 'denied' });
  assert.equal(h.nextCalls(), 1);
  h.press();
  assert.equal((await h.p).score, null);
  assert.equal(h.tails.length, 0);
});

test('seconds: 30 — по истечении показ итога и Дальше, score по drillScore', async () => {
  const h = await mount(anchorStep({ seconds: 30, rounds: 2 }));
  honestRound(h); // одна честная из двух
  const t30 = h.timers.find((x) => x.ms === 30000);
  assert.ok(t30, 'таймер на 30 с');
  t30.fn(); await sleep(10);
  h.emit('level', { rms: 0.05 }); h.emit('note', { midi: LOW, tMs: 1 });
  h.press();
  assert.equal((await h.p).score, 0.4); // 0.8 * 1/2
});

test('повтор шага в уроке — prompt не звучит', async () => {
  const seen = new Map();
  const a = await mount(anchorStep(), { seen });
  assert.ok(a.said.includes('Z11-p'));
  a.press(); await a.p;
  const b = await mount(anchorStep(), { seen });
  assert.ok(!b.said.includes('Z11-p'), b.said.join());
  assert.ok(b.said.includes('C-fingers-anchorWarmup') === false);
});

test('prompt не задан — говорится common.fingers.anchorWarmup / ladder', async () => {
  const a = await mount(anchorStep({ prompt: undefined }));
  assert.ok(a.said.includes('C-fingers-anchorWarmup'), a.said.join());
  const b = await mount({ drill: 'ladder', string: 2, frets: [1, 2, 3], rounds: 3, prompt: undefined });
  assert.ok(b.said.includes('C-fingers-ladder'), b.said.join());
});

test('лесенка: 3 прохода 60-61-62 при rounds 3 → score 1; метроном щёлкает', async () => {
  const h = await mount({ drill: 'ladder', string: 2, frets: [1, 2, 3], rounds: 3, tempo: 90 });
  assert.ok(h.timers.some((x) => x.ms === Math.round(60000 / 90)), 'тик метронома');
  h.timers.find((x) => x.ms === Math.round(60000 / 90)).fn();
  assert.ok(h.clicks.length >= 1);
  for (let r = 0; r < 3; r++) for (const m of [60, 61, 62]) h.pluckMidi(m);
  await sleep(10);
  assert.ok(h.said.includes('C-fingers-run'), h.said.join());
  h.press();
  assert.equal((await h.p).score, 1);
});

test('лесенка: чужая нота — с начала, 1 из 3 кругов → оценка по drillScore', async () => {
  const h = await mount({ drill: 'ladder', string: 2, frets: [1, 2, 3], rounds: 3 });
  for (const m of [60, 61, 62, 60, 65]) h.pluckMidi(m);
  h.press();
  assert.equal((await h.p).score, 0.3); // один круг из трёх: 0.8/3 < 0.3, но попытка была
});

test('«глухо»: ладовая нота затухла сразу → табличка и common.fingers.dull', async () => {
  const h = await mount({ drill: 'ladder', string: 2, frets: [1, 2, 3], rounds: 3 });
  h.pluckMidi(60); h.frame(0.02, 60); h.frame(0.001, null); h.wait(300); h.frame(0.001, null); h.frame(0.001, null);
  await sleep(5);
  assert.ok(h.said.includes('C-fingers-dull'), h.said.join());
});

test('отмена шага: tail(false) и подписки сняты', async () => {
  const h = await mount(anchorStep());
  h.cancels.forEach((fn) => fn());
  assert.deepEqual(h.tails, [true, false]);
});

test('лесенка: между кругами — звон без голоса (метроном идёт, щипки следующего круга не теряются)', async () => {
  const h = await mount({ drill: 'ladder', string: 2, frets: [1, 2, 3], rounds: 3, prompt: undefined });
  const said0 = h.said.length;
  for (const m of [60, 61, 62]) h.pluckMidi(m);
  await sleep(5);
  assert.deepEqual(h.said.slice(said0), [], 'круг пройден — Аккордий молчит');
  assert.ok(h.chimes.length >= 1, 'звон за круг');
  for (const m of [60, 61, 62]) h.pluckMidi(m); // сразу следующий круг — засчитан
  await sleep(5);
  assert.equal(h.chimes.length, 2);
});
