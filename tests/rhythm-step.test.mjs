// Шаг «Ритм-поезд»: услышал, хлопнул, простучал, сыграл (app/js/steps/rhythm.js, app/js/ui/rhythm-train.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, findAll, byLabel, textOf } from './fixtures/fake-dom.mjs';
import { emptyState } from '../app/js/store/progress.js';
import { parseRhythm } from '../app/js/core/rhythm.js';

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 4000) => { const t = performance.now(); while (!f()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${f}`); await tick(2); } };
const cls = (root, c) => findAll(root, (e) => String(e.className).split(' ').includes(c));

function setup(step = {}, { mic = 'ok' } = {}) {
  fakeDom();
  const subs = [], cancels = [], said = [], sounds = [], cues = []; let alive = true, explain = null, next = null, timers = 0;
  let s = emptyState();
  const synth = { click: (t, a) => sounds.push(['click', t, a]), clap: (t) => sounds.push(['clap', t]), pluck: (m, t) => sounds.push(['pluck', t, m]), chime() {}, cancel: () => sounds.push(['cancel']) };
  const app = { dev: false, silent: true, today: () => '2026-12-17', content: { common }, progress: { get: () => s, update: (f) => { s = f(s); } },
    audio: { ctx: { get currentTime() { return performance.now() / 1000; } }, synth }, akkordiy: { talking: false },
    mic: { state: mic, on: (t, f) => { subs.push([t, f]); return () => { const i = subs.findIndex((x) => x[1] === f); if (i >= 0) subs.splice(i, 1); }; }, mute() {}, unmute() {}, listening() {} } };
  const binds = [];
  const ui = { alive: () => alive, hotkeys: { bind: (a) => { binds.push(a); return () => { const i = binds.indexOf(a); if (i >= 0) binds.splice(i, 1); }; } }, layout() {}, pose() {}, showDadTip() {}, idleHint() {}, info: {}, lesson: null,
    onCancel: (f) => cancels.push(f), later: (ms, f) => { timers++; return setTimeout(() => { timers--; if (alive) f(); }, ms); }, onExplain: (x) => { explain = x; },
    say: async (l) => { said.push(l.id); cues.push(`«${l.id}»`); }, cue: (k) => cues.push(k), setNext: () => new Promise((r) => { next = r; }) };
  const stage = document.createElement('div');
  const t = { stage, app, ui, said, cues, sounds, subs, host: () => cls(stage, 'rt-host')[0], explain: () => explain, waiting: () => Boolean(next), finish: () => next(),
    step: { type: 'rhythm', prompt: { id: 'x', text: 'x' }, pattern: 'ta ta ta-a', meter: 4, tempo: 600, ways: ['tap'], ...step },
    onset: (tMs, freq = null) => subs.filter(([k]) => k === 'onset').forEach(([, f]) => f({ freq, tMs, rms: 0.2 })),
    space: (ts = performance.now()) => { for (let i = binds.length - 1; i >= 0; i--) { const f = binds[i].tap; if (f && f(ts) !== false) return true; } return false; },
    cancel: () => { alive = false; cancels.splice(0).forEach((f) => f()); } };
  return t;
}
const start = async (step, opts) => { const t = setup(step, opts); const { run } = await import('../app/js/steps/rhythm.js'); t.done = run(t.stage, t.step, t.app, t.ui); t.done.catch((e) => { t.error = e; }); await tick(1); return t; };
const d = (t) => t.host()?.dataset ?? {};
/** Дождаться круга нужным способом и вернуть время нулевой доли. */
const playing = async (t, way, prev) => { await until(() => { if (t.error) throw t.error; return d(t).way === way && d(t).phase === 'play' && d(t).t0 !== prev; }); return Number(d(t).t0); };
const press = (t) => t.host().listeners.pointerdown.forEach((f) => f({ preventDefault() {} })); // стучать можно по всему полю с поездом
const at = async (ms) => { while (performance.now() < ms) await tick(0); };

test('поезд: вагон на каждую долю, долгая нота тянется через два вагона, счёт под вагонами', async () => {
  fakeDom(); const { createTrain } = await import('../app/js/ui/rhythm-train.js');
  const t = createTrain(parseRhythm('ta ti-ti ta-a'));
  assert.equal(cls(t.el, 'rt-wagon').length, 4); assert.equal(cls(t.el, 'tail').length, 1); assert.equal(cls(t.el, 'rt-loco').length, 1);
  assert.deepEqual(cls(t.el, 'rt-num').map(textOf), ['1', '2', '3', '4']); assert.equal(cls(t.el, 'rt-part').length, 5);
  t.at(1.5); assert.deepEqual(cls(t.el, 'rt-part').map((p) => p.classList.has('on')), [false, false, true, false, false]);
  t.mark(1, 'early'); assert.equal(cls(t.el, 'rt-part')[1].dataset.state, 'early'); t.reset(); assert.equal(cls(t.el, 'rt-part')[1].dataset.state, '');
  t.mark(99, 'hit'); t.at(99); t.destroy();
});
test('длинный рисунок едет в два ряда, по два такта в ряду', async () => {
  fakeDom(); const { createTrain } = await import('../app/js/ui/rhythm-train.js');
  const t = createTrain(parseRhythm('ta ta ta ta ta ta ta ta ta ta ta ta')); assert.equal(cls(t.el, 'rt-row').length, 2); assert.deepEqual(cls(t.el, 'rt-row').map((r) => cls(r, 'rt-bar').length), [2, 1]);
});
test('способы идут по порядку, и каждый объявлен голосом', async () => {
  const t = await start({ ways: ['listen', 'clap', 'tap', 'string'], string: 1 });
  try {
    await playing(t, 'listen'); assert.ok(t.sounds.some(([k]) => k === 'pluck' || k === 'clap'));
    let t0 = await playing(t, 'clap'); for (const b of [0, 1, 2]) t.onset(t0 + b * 100);
    t0 = await playing(t, 'tap'); for (const b of [0, 1, 2]) { await at(t0 + b * 100); press(t); }
    t0 = await playing(t, 'string'); for (const b of [0, 1, 2]) t.onset(t0 + b * 100, 329.63);
    await until(() => t.waiting()); t.finish(); assert.equal((await t.done).score, 1);
    assert.deepEqual(t.said.filter((x) => /rhythm-(listen|clap|tap|string)$/.test(x)), ['C-rhythm-listen', 'C-rhythm-clap', 'C-rhythm-tap', 'C-rhythm-string']);
  } finally { t.cancel(); }
});
test('в «стучи» звук микрофона не считается, в «хлопай» не считается касание', async () => {
  const t = await start({ ways: ['tap'] });
  try { const t0 = await playing(t, 'tap'); for (const b of [0, 1, 2]) t.onset(t0 + b * 100); await tick(120); assert.ok(cls(t.stage, 'rt-part').every((p) => !p.dataset.state)); } finally { t.cancel(); }
});
test('на струне другая струна не считается', async () => {
  const t = await start({ ways: ['string'], string: 1 });
  try { const t0 = await playing(t, 'string'); t.onset(t0, 196); await tick(5); assert.ok(cls(t.stage, 'rt-part').every((p) => !p.dataset.state)); t.onset(t0 + 2, 329.63); assert.equal(cls(t.stage, 'rt-part')[0].dataset.state, 'hit'); } finally { t.cancel(); }
});
test('в «хлопай» и «играй» щелчки звучат только на вступлении (два такта), в «стучи» — всё время', async () => {
  for (const [ways, n] of [[['clap'], 8], [['string'], 8], [['tap'], 12]]) {
    const t = await start({ ways, string: 1 });
    try { await playing(t, ways[0]); assert.equal( // все щелчки круга назначены заранее
      t.sounds.filter(([k]) => k === 'click').length, n, ways[0]); } finally { t.cancel(); }
  }
});
test('не вышло — ещё одна попытка, берётся лучшая; молотить по кнопке не помогает', async () => {
  const t = await start({ ways: ['clap'] });
  try {
    let t0 = await playing(t, 'clap'); t.onset(t0); await until(() => t.said.includes('C-rhythm-again'));
    const prev = String(t0); t0 = await playing(t, 'clap', prev); for (const b of [0, 1, 2]) t.onset(t0 + b * 100);
    await until(() => t.waiting()); t.finish(); assert.equal((await t.done).score, 1);
  } finally { t.cancel(); }
  const m = await start({ ways: ['clap'] });
  try {
    let prev; for (let k = 0; k < 2; k++) { const t0 = await playing(m, 'clap', prev); prev = String(t0); for (let x = 0; x < 440; x += 41) m.onset(t0 + x); await until(() => d(m).phase !== 'play'); }
    await until(() => m.waiting()); m.finish(); assert.ok((await m.done).score <= 0.5);
  } finally { m.cancel(); }
});
test('ничего не услышали — оценки нет, а не ноль', async () => {
  const t = await start({ ways: ['clap'] }); try { await until(() => t.waiting(), 6000); t.finish(); assert.equal((await t.done).score, null); } finally { t.cancel(); }
});
test('объяснение останавливает поезд, после него круг идёт заново, попытка не потрачена', async () => {
  const t = await start({ ways: ['clap'] });
  try {
    const t0 = await playing(t, 'clap'); t.onset(t0); t.explain().pause(); assert.ok(t.sounds.some(([k]) => k === 'cancel'));
    await tick(250); assert.notEqual(d(t).phase, 'play'); t.explain().resume();
    const t1 = await playing(t, 'clap', String(t0)); for (const b of [0, 1, 2]) t.onset(t1 + b * 100);
    await until(() => t.waiting()); t.finish(); assert.equal((await t.done).score, 1); assert.ok(!t.said.includes('C-rhythm-again'));
  } finally { t.cancel(); }
});
test('без микрофона «хлопай» и «играй» ждут кнопку «Получилось», оценки нет', async () => {
  const t = await start({ ways: ['clap', 'string'], string: 2 }, { mic: 'denied' });
  try {
    for (const way of ['clap', 'string']) { await playing(t, way); await until(() => { const b = byLabel(t.stage, 'Получилось'); return b && !b.hidden; }); byLabel(t.stage, 'Получилось').onclick?.(); byLabel(t.stage, 'Получилось').click(); }
    await until(() => t.waiting()); t.finish(); assert.equal((await t.done).score, null);
  } finally { t.cancel(); }
});
test('уход посреди круга снимает слушателей и обрывает звук', async () => {
  const t = await start({ ways: ['clap'] }); await playing(t, 'clap'); t.cancel(); assert.equal(t.subs.length, 0);
  const n = t.sounds.length; await tick(200); assert.equal(t.sounds.filter(([k]) => k !== 'cancel').length, t.sounds.slice(0, n).filter(([k]) => k !== 'cancel').length);
});
test('дуэльный ход (quick): одна попытка, без объяснений и похвалы; строгий допуск не зависит от настройки', async () => {
  const t = await start({ ways: ['tap'], quick: true, strict: true });
  try {
    const t0 = await playing(t, 'tap'); await at(t0 + 25); press(t); await until(() => t.waiting()); t.finish(); const r = await t.done;
    assert.ok(r.score < 0.6); assert.equal(t.said.some((x) => /^C-rhythm-/.test(x)), false); assert.equal(cls(t.stage, 'rt-part')[0].dataset.state, 'miss', '25 мс из 100 — мимо строгих 20 %');
  } finally { t.cancel(); }
});
test('знак «что делать» идёт за очередью: слушаем, хлопаем, стучим', async () => {
  const t = await start({ ways: ['listen', 'clap', 'tap'] });
  try { await playing(t, 'listen'); assert.deepEqual(t.cues.filter((c) => c?.[0] !== '«'), ['listen']); await playing(t, 'clap'); assert.equal(t.cues.filter((c) => c?.[0] !== '«').at(-1), 'clap'); } finally { t.cancel(); }
});
test('эхо: пока играет Аккордий — «слушаем», знак меняется вместе со словами «твоя очередь»', async () => {
  const t = setup({ type: 'echo', input: 'string', string: 1, patterns: ['ta ta ta-a'], prompt: { id: 'x', text: 'x' } }); const { run } = await import('../app/js/steps/echo.js');
  const p = run(t.stage, t.step, t.app, t.ui); p.catch((e) => { t.error = e; });
  try { await until(() => { if (t.error) throw t.error; return t.cues.includes('guitar'); }); const k = t.cues.indexOf('guitar'); assert.ok(t.cues.indexOf('listen') < k); assert.equal(t.cues[k + 1], `«${common.echo?.turn?.id ?? t.cues[k + 1].slice(1, -1)}»`); } finally { t.cancel(); }
});
test('как удобно (дуэль): чем начал круг, тем и играет — стук по планшету микрофон не засчитает второй раз', async () => {
  const t = await start({ ways: ['any'], quick: true });
  try {
    const t0 = await playing(t, 'any'); await at(t0); press(t); t.onset(t0 + 150); // экран, потом «стук» в микрофон
    await until(() => t.waiting()); t.finish(); const r = await t.done;
    assert.ok(Math.abs(r.score - 1 / 3) < 1e-9, `счёт ${r.score}: микрофон после экрана не слушаем`);
  } finally { t.cancel(); }
  const m = await start({ ways: ['any'], quick: true });
  try {
    const t0 = await playing(m, 'any'); m.onset(t0); press(m); // начал хлопком — экран в этом круге не считается
    await until(() => m.waiting()); m.finish(); assert.ok(Math.abs((await m.done).score - 1 / 3) < 1e-9);
  } finally { m.cancel(); }
});
test('«⟲ Заново» во время круга: сразу тот же круг с отсчёта, без реплик и без лишней попытки', async () => {
  const t = await start({ ways: ['tap'], tempo: 300 });
  try {
    const btn = () => cls(t.stage, 'rt-restart')[0];
    const t0 = await playing(t, 'tap'); assert.equal(btn().hidden, false, 'во время игры видна');
    const said = t.said.length;
    btn().listeners.click.forEach((f) => f());
    const t1 = await playing(t, 'tap', String(t0)); assert.ok(t1 > t0);
    assert.equal(t.said.length, said, 'без реплик');
    await until(() => t.waiting(), 6000); assert.equal(btn().hidden, true, 'круг кончился — кнопки нет');
  } finally { t.cancel(); }
});
test('во время круга темп спрятан (не лежит под «Стучи»), идёт прогон — body[data-run]', async () => {
  const t = await start({ ways: ['tap'] });
  try {
    await playing(t, 'tap');
    const tempo = cls(t.stage, 'pl-ctl')[0].children.find((c) => c !== cls(t.stage, 'rt-restart')[0] && typeof c === 'object' && !String(c.className).includes('manual'));
    assert.equal(tempo.hidden, true, 'темп спрятан'); assert.equal(document.body.dataset.run, '1');
    await until(() => t.waiting(), 6000); assert.equal(tempo.hidden, false, 'после круга темп снова есть'); assert.equal(document.body.dataset.run, undefined);
  } finally { t.cancel(); }
});
test('как удобно без микрофона: знак и подпись — «стучи по экрану», а не «хлопай»', async () => {
  const t = await start({ ways: ['any'], quick: true }, { mic: 'denied' });
  try {
    await playing(t, 'any');
    assert.ok(t.cues.includes('tap') && !t.cues.includes('clap'), t.cues.join());
    assert.match(textOf(cls(t.stage, 'rt-ways')[0]), /Стучи по экрану/);
  } finally { t.cancel(); }
});
test('как удобно: звук до первой доли не отнимает круг у экрана; голос (высота не струны) — не удар', async () => {
  const t = await start({ ways: ['any'], quick: true });
  try {
    await until(() => d(t).phase === 'count'); t.onset(performance.now()); // хвост счёта «четыре» ещё до игры
    const t0 = await playing(t, 'any');
    await at(t0); press(t); t.onset(t0 + 50, 280); // экран, потом голос «и» с высотой, не открытая струна
    await until(() => t.waiting()); t.finish(); const r = await t.done;
    assert.ok(Math.abs(r.score - 1 / 3) < 1e-9, `экран засчитан: ${r.score}`);
  } finally { t.cancel(); }
});

test('ритм «стучи»: Пробел на клавиатуре — тот же стук; во время счёта Пробел глотается (не «Стоп»)', async () => {
  const t = await start({ ways: ['tap'] });
  try {
    await until(() => { if (t.error) throw t.error; return d(t).phase === 'count'; }); assert.equal(t.space(), true, 'счёт: Пробел наш, ничего не останавливает');
    const t0 = await playing(t, 'tap'); for (const b of [0, 1, 2]) { await at(t0 + b * 100); t.space(performance.now()); }
    await until(() => t.waiting()); assert.equal(t.space(), false, 'круг кончился — Пробел снова «Дальше»');
    t.finish(); assert.equal((await t.done).score, 1);
  } finally { t.cancel(); }
});
test('ритм «хлопай»: Пробел не стучит — им играют только там, где можно стучать по экрану', async () => {
  const t = await start({ ways: ['clap'] });
  try { await playing(t, 'clap'); assert.equal(t.space(), false); } finally { t.cancel(); }
});
test('эхо: Пробел стучит, пока Аккордий ждёт повтор; пока он играет — Пробел глотается', async () => {
  const t = setup({ type: 'echo', input: 'clap', patterns: ['ta ta ta-a'], prompt: { id: 'x', text: 'x' } }); const { run } = await import('../app/js/steps/echo.js');
  const p = run(t.stage, t.step, t.app, t.ui); p.catch((e) => { t.error = e; });
  const pad = () => cls(t.stage, 'echo-pad')[0];
  try {
    await until(() => { if (t.error) throw t.error; return t.cues.includes('listen'); }); assert.equal(t.space(), true, 'Аккордий играет образец');
    assert.equal(pad().classList.has('hit'), false, 'образец — не стук ребёнка');
    await until(() => t.cues.includes('clap')); await tick(5);
    assert.equal(t.space(), true); assert.equal(pad().classList.has('hit'), true, 'стук виден на кнопке');
  } finally { t.cancel(); }
});
