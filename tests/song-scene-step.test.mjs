// Шаг песни на новой сцене: режимы, микрофон, пропуски, отмена (app/js/steps/song.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, findAll, byLabel, textOf } from './fixtures/fake-dom.mjs';
import { fakeCanvas } from './fixtures/fake-canvas.mjs';
import { makeProgress } from '../app/js/store/app-progress.js';
import { sceneView } from '../app/js/steps/song-logic.js';
import { sfToMidi } from '../app/js/core/notes.js';

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t = performance.now(); while (!f()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${f}`); await tick(5); } };
const freqOf = (sf) => 440 * 2 ** ((sfToMidi(sf) - 69) / 12);
const note = (sf, d = 1) => ({ sf, d });
const SONG = { id: 'user-t', title: 'Проба', meter: [2, 4], tempo: { green: 150, yellow: 150, red: 150 }, form: [0, 1], accompaniment: {}, pickup: false,
  bars: Object.fromEntries(['green', 'yellow', 'red'].map((l) => [l, [[note('1-0'), note('2-1')], [note('2-3'), note('1-0')]]])) };

function setup({ step = {}, song = SONG, mic = 'ok', settings = {} } = {}) {
  const mk = fakeDom();
  document.createElement = (tag) => {
    const e = mk(tag); e.getBoundingClientRect = () => ({ left: 0, top: 90, width: 1280, height: 560, right: 1280, bottom: 650 });
    if (tag === 'canvas') { const { ctx } = fakeCanvas(); e.getContext = () => ctx; document.mainCanvas ??= ctx.canvas; }
    return e;
  };
  document.createElementNS = (_ns, tag) => Object.assign(document.createElement(tag), { querySelectorAll: () => [] }); // рука рисуется SVG
  const frameErrors = []; // браузер тоже только пишет ошибку кадра в консоль
  globalThis.requestAnimationFrame = (f) => setTimeout(() => { try { f(performance.now()); } catch (e) { frameErrors.push(e); } }, 4); globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
  let hint = null; const subs = [], cancels = [], poses = [], said = []; let alive = true;
  const m = new Map(), progress = makeProgress({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) });
  progress.update((s) => ({ ...s, settings: { ...s.settings, ...settings } }));
  const app = { progress, silent: true, dev: false, today: () => '2026-12-17', content: { common },
    audio: { ctx: { currentTime: 0 }, synth: { click() {}, bell() {}, pluck() {}, cancel() {}, chime() {} } },
    mic: { state: mic, on: (t, f) => { subs.push([t, f]); return () => {}; }, mute() {}, unmute() {}, listening() {}, expect: (f) => { hint = f; return () => { hint = null; }; } },
    voice: { stop() {}, cancelScheduled() {} }, akkordiy: { clear() {}, pose() {}, talking: false } };
  const ui = { alive: () => alive, lesson: null, info: {}, hotkeys: { bind: () => () => {} }, layout() {}, pose: (p) => poses.push(p), showDadTip() {},
    onCancel: (f) => cancels.push(f), later: (ms, f) => setTimeout(() => alive && f(), ms), onExplain() {}, say: async (l, pose) => { said.push(l); if (pose) poses.push(pose); }, setNext: () => new Promise(() => {}) };
  const stage = document.createElement('div');
  const sc = () => findAll(stage, (e) => e.className === 'sc')[0]?.dataset;
  return { stage, app, ui, poses, hint: () => hint?.(), frameErrors, said, sc, step: { songData: song, level: 'green', prompt: { id: 'x', text: 'x' }, ...step },
    emit: (type, ev) => subs.filter(([k]) => k === type).forEach(([, f]) => f(ev)),
    play: (freq, tMs = performance.now()) => subs.filter(([t]) => t === 'onset').forEach(([, f]) => f({ freq, tMs, strength: 1, level: 1 })),
    cancel: () => { alive = false; cancels.splice(0).forEach((f) => f()); } };
}
const start = async (opts) => { const t = setup(opts); const { run } = await import('../app/js/steps/song.js'); t.done = run(t.stage, t.step, t.app, t.ui); t.done.catch((e) => { t.error = e; }); await tick(20); if (t.error) throw t.error; return t; };

test('большой гриф — только там, где разучивают: «Жду» и «Кусочек» вне выступления', () => {
  assert.deepEqual([sceneView('song', false), sceneView('wait', false), sceneView('loop', false), sceneView('wait', true), sceneView('loop', true)], [false, true, true, false, false]);
});
test('шаг песни не тянет старую дорожку и старую подсказку грифа', () => {
  const src = readFileSync('app/js/steps/song.js', 'utf8');
  assert.equal(/visuals\/lane\.js|visuals\/fret-hint\.js|tempo-ctl\.js'.*createTempoControl/.test(src), false);
});
test('«Жду»: большой гриф, верная нота ведёт дальше, неверная гаснет через 900 мс, отмена убирает всё', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0'); assert.equal(t.sc().view, 'learn'); assert.equal(document.body.dataset.scene, 'song');
    t.play(freqOf('1-0')); assert.deepEqual([t.sc().hits, t.sc().now, t.sc().next], ['1', '2-1', '2-3']);
    t.play(freqOf('2-3')); assert.equal(t.sc().wrongs, '1'); await tick(600); assert.equal(t.sc().wrongs, '1', 'ещё видна');
    await tick(400); assert.deepEqual([t.sc().wrongs, t.sc().now], ['0', '2-1']);
    t.play(freqOf('2-1')); t.play(freqOf('2-3')); t.play(freqOf('1-0'));
    assert.deepEqual([t.sc().hits, t.sc().now], ['4', '']);
    await until(() => t.sc().view === 'song'); // полный проход — назад к обычной игре
  } finally { t.cancel(); }
  assert.equal(document.body.dataset.scene, undefined); assert.equal(findAll(t.stage, (e) => e.className === 'sc').length, 0);
});
test('«Жду»: вторая ошибка подряд живёт свои 900 мс, а не остаток первой', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0');
    t.play(freqOf('2-3')); await tick(600); t.play(freqOf('2-1')); await tick(500); assert.equal(t.sc().wrongs, '1');
    await tick(500); assert.equal(t.sc().wrongs, '0');
  } finally { t.cancel(); }
});
test('песня: верная, неверная и пропущенная нота различаются по ходу игры; гриф обычный', async () => {
  const t = await start();
  try {
    await until(() => t.sc()?.next); const t0 = performance.now(); await until(() => findAll(t.stage, (e) => e.className === 'sc-count')[0].textContent === '1');
    const s0 = performance.now(), beat = 400; void t0;
    await tick(s0 + 8 * beat - performance.now()); t.play(freqOf('1-0')); // счёт 2/4 — четыре такта, первая нота на восьмой доле
    await tick(s0 + 9 * beat - performance.now()); t.play(freqOf('2-3'));
    await until(() => t.sc().misses === '1', 2500);
    assert.deepEqual([t.sc().hits, t.sc().wrongs, t.sc().view], ['1', '1', 'song']);
  } finally { t.cancel(); }
});
test('ошибка рисования одного кадра не обрывает прогон', async () => {
  const t = await start();
  try {
    await until(() => document.body.dataset.run); await tick(50); document.mainCanvas.failDraws = 3;
    await until(() => /Теперь сам|Звёзды появятся/.test(textOf(t.stage)), 9000);
    assert.ok(t.frameErrors.length >= 1, 'сбой кадра был');
  } finally { t.cancel(); }
});
test('без микрофона пропусков и ошибок нет', async () => {
  const t = await start({ mic: 'denied' });
  try { await until(() => /Теперь сам|Звёзды появятся/.test(textOf(t.stage)), 8000); assert.deepEqual([t.sc().misses, t.sc().wrongs], ['0', '0']); } finally { t.cancel(); }
});
test('без микрофона: «Получилось ✓» видна, только пока дорожка ждёт, и не теснится с выключенными переключателями', async () => {
  const t = await start({ mic: 'denied', step: { practice: 'wait' } }), ctl = () => findAll(t.stage, (e) => e.className === 'sg-ctl')[0], hidden = (l) => Boolean(byLabel(t.stage, l).hidden);
  try {
    await until(() => t.sc()?.now === '1-0'); assert.equal(Boolean(ctl().classList.has('no-manual')), false); assert.deepEqual(['Жду', 'Кусочек'].map(hidden), [true, true]);
    byLabel(t.stage, 'Получилось').click(); assert.equal(t.sc().hits, '1');
    byLabel(t.stage, 'Стоп').click(); await until(() => !byLabel(t.stage, 'Жду').disabled);
    assert.equal(ctl().classList.has('no-manual'), true); assert.deepEqual(['Жду', 'Кусочек'].map(hidden), [false, false]);
  } finally { t.cancel(); }
});
test('остановили и выбрали «Жду» или «Кусочек»: гриф растёт и сразу показывает первую ноту', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0'); t.play(freqOf('1-0')); t.play(freqOf('2-1'));
    byLabel(t.stage, 'Стоп').click(); await until(() => !byLabel(t.stage, 'Жду').disabled);
    byLabel(t.stage, 'Жду').click(); assert.equal(t.sc().view, 'song');
    byLabel(t.stage, 'Кусочек').click(); assert.deepEqual([t.sc().view, t.sc().now, t.sc().hits], ['learn', '1-0', '0']);
  } finally { t.cancel(); }
});
test('десять верных подряд: Аккордий радуется и возвращается к гитаре', async () => {
  const song = { ...SONG, form: [0, 1, 0, 1, 0, 1] }, t = await start({ step: { practice: 'wait' }, song });
  try {
    await until(() => t.sc()?.now === '1-0'); const order = ['1-0', '2-1', '2-3', '1-0'];
    for (let i = 0; i < 9; i++) t.play(freqOf(order[i % 4])); assert.equal(t.poses.includes('celebrate'), false);
    t.play(freqOf(order[1])); assert.equal(t.poses.at(-1), 'celebrate'); await tick(1600); assert.equal(t.poses.at(-1), 'guitar');
  } finally { t.cancel(); }
});
test('во время игры Аккордий с гитарой, даже если до этого объяснял или радовался', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try { await until(() => t.sc()?.now === '1-0'); assert.ok(t.poses.includes('explain')); assert.equal(t.poses.at(-1), 'guitar'); } finally { t.cancel(); }
});
test('папа выключил подсказку пальцев: нет ни ряда p i m a, ни букв', async () => {
  const on = await start(), legend = (t) => findAll(t.stage, (e) => /fl-chip/.test(e.className)).length;
  assert.ok(legend(on) >= 4); on.cancel();
  const off = await start({ settings: { fingerLegend: false } }); assert.equal(legend(off), 0); off.cancel();
});

// ---------- музыканты оркестра ----------
const BANDED = { ...SONG, chords: ['C', 'G'], accompaniment: { bass: true } };
const PLANETS = { planets: [{ id: 'a', lessons: ['K1'], musician: 'drums' }, { id: 'b', lessons: ['Z1'], musician: 'bass' }] };
async function withBand({ step = {}, ready = ['drums', 'bass'], done = { K1: { stars: 3 } }, settings = {} }) {
  const t = setup({ song: BANDED, step, settings }), log = { loaded: [], played: [], clicks: 0, plucks: 0 };
  t.app.content.planets = PLANETS; t.app.progress.update((s) => ({ ...s, done }));
  t.app.audio.synth = { click: () => log.clicks++, bell() {}, pluck: () => log.plucks++, cancel() {}, chime() {} };
  t.app.audio.band = { load: async (i) => { log.loaded.push(...i); return new Set(i); }, has: (i) => ready.includes(i), play: (x) => { log.played.push(x); return true; } };
  const clock = performance.now(); Object.defineProperty(t.app.audio.ctx, 'currentTime', { get: () => (performance.now() - clock) / 1000 });
  const { run } = await import('../app/js/steps/song.js'); t.done = run(t.stage, t.step, t.app, t.ui); t.done.catch((e) => { t.error = e; }); await tick(20); t.log = log; return t;
}
test('спасённый музыкант играет во «Вместе», неспасённый — нет', async () => {
  const t = await withBand({});
  try {
    assert.deepEqual(t.log.loaded, ['drums']); await until(() => t.log.played.length > 3, 5000);
    assert.deepEqual([...new Set(t.log.played.map((x) => x.inst))], ['drums']); assert.ok(t.log.played.every((x) => x.hit && x.when >= 0 && x.gain > 0)); assert.ok(t.log.plucks > 0, 'бас пока прежний'); assert.equal(t.error, undefined);
  } finally { t.cancel(); }
});
test('записи ещё не загрузились — песня начинается сразу, прежним звуком', async () => {
  const t = await withBand({ ready: [] });
  try { await until(() => t.log.plucks > 0, 5000); assert.equal(t.log.played.length, 0); assert.ok(t.log.clicks > 2); } finally { t.cancel(); }
});
test('«Стоп» и уход сразу обрывают долгие ноты музыкантов', async () => {
  const t = await withBand({}); let cut = 0; t.app.audio.synth.cancel = () => cut++;
  try { await until(() => t.log.played.length > 0, 5000); byLabel(t.stage, 'Стоп').click(); await until(() => !document.body.dataset.run); assert.ok(cut >= 1, 'после «Стоп»'); const n = cut; t.cancel(); assert.ok(cut > n, 'после ухода'); } finally { t.cancel(); }
});

// ---------- гость урока и концерт с оркестром ----------
const LONG = { ...BANDED, form: [0, 1, 0, 1, 0, 1], tempo: { green: 240, yellow: 240, red: 240 } };
test('гость урока играет, хотя ещё не спасён; спасённый не удваивается', async () => {
  const t = await withBand({ done: {}, step: { guests: ['drums'] } });
  try { assert.deepEqual(t.log.loaded, ['drums']); await until(() => t.log.played.length > 2, 5000); assert.deepEqual([...new Set(t.log.played.map((x) => x.inst))], ['drums']); } finally { t.cancel(); }
  const two = await withBand({ step: { guests: ['drums'] } }); try { assert.deepEqual(two.log.loaded, ['drums']); } finally { two.cancel(); }
});
test('концерт с оркестром: в выступлении играют музыканты, без гостей — только метроном', async () => {
  const run = async (step) => {
    const t = await withBand({ ready: ['drums', 'bass'], step: { songData: LONG, perform: true, concert: true, ...step } });
    try { await until(() => t.log.clicks > 14, 8000); return t.log.played.length; } finally { t.cancel(); } // счёт — два такта щелчков, дальше играет оркестр
  };
  assert.equal(await run({}), 0); assert.ok(await run({ guests: ['drums'] }) > 0);
});

// ---------- песня на аккордах: удар по трём струнам слышно без высоты ----------
import { renderPluck } from '../app/js/audio/synth.js';
import { EASY_CHORDS } from '../app/js/core/chords.js';
const ringing = (name) => { const out = new Float32Array(9600); EASY_CHORDS[name].sf.forEach((sf) => { const p = renderPluck(freqOf(sf), 48000, 0.25); for (let i = 0; i < out.length; i++) out[i] += p[i] * 0.2; }); return { buf: out.slice(-4096), rate: 48000 }; };
const CH = (c) => [{ sf: EASY_CHORDS[c].sf, d: 2 }], STRUMMED = { ...SONG, form: [0, 1], tempo: { green: 60, yellow: 60, red: 60 }, bars: Object.fromEntries(['green', 'yellow', 'red'].map((l) => [l, [CH('Em'), CH('C')]])) };
test('«Жду» на аккордах: верный удар ведёт дальше, прошлый аккорд — ошибка, щелчок не считается', async () => {
  const t = setup({ song: STRUMMED, step: { practice: 'wait' } }); let frame = null; t.app.mic.frame = () => frame;
  const { run } = await import('../app/js/steps/song.js'); t.done = run(t.stage, t.step, t.app, t.ui); t.done.catch((e) => { t.error = e; }); const hit = async (f) => { frame = f; t.play(null); t.play(null); await tick(260); };
  try {
    await until(() => document.body.dataset.scene === 'song' && t.sc()); await tick(300);
    await hit({ buf: new Float32Array(4096).fill(0), rate: 48000 }); assert.equal(t.sc().hits, '0');
    await hit(ringing('Em')); assert.equal(t.sc().hits, '1', 'двойное срабатывание — один удар');
    await hit(ringing('Em')); assert.deepEqual([t.sc().hits, t.sc().wrongs], ['1', '1']);
    await hit(ringing('C')); assert.equal(t.sc().hits, '2'); assert.equal(t.error, undefined);
  } finally { t.cancel(); }
});
test('«Сам» на аккордах: удары вовремя дают попадания', async () => {
  const t = setup({ song: STRUMMED, step: {}, settings: {} }); t.app.progress.update((s) => ({ ...s, songs: { [STRUMMED.id]: { green: { accuracy: 0.9, tempo: 60, stars: 3 } } } }));
  let frame = ringing('Em'); t.app.mic.frame = () => frame; const { run } = await import('../app/js/steps/song.js'); t.done = run(t.stage, t.step, t.app, t.ui); t.done.catch((e) => { t.error = e; });
  try {
    await until(() => document.body.dataset.run === '1', 5000); const t0 = performance.now() + 400 + 8000; // запас и счёт (2/4 — четыре такта)
    await tick(t0 - performance.now()); t.play(null); await tick(1500); frame = ringing('C'); await tick(t0 + 2000 - performance.now()); t.play(null); await tick(300);
    assert.equal(t.sc().hits, '2'); assert.equal(t.error, undefined);
  } finally { t.cancel(); }
});
// ---------- урок с порогом и заправка ----------
const lessonStart = async (opts) => { const t = setup(opts); let next = false; t.app.progress.update((s) => ({ ...s, songs: { [opts.song.id]: { green: { accuracy: 0.9, tempo: 60, stars: 3 } } } })); // уже играл — сразу «Сам»
  t.ui.lesson = { id: 'C5' }; t.ui.setNext = () => { next = true; return new Promise(() => {}); }; t.next = () => next; const { run } = await import('../app/js/steps/song.js'); t.done = run(t.stage, t.step, t.app, t.ui); t.done.catch((e) => { t.error = e; }); await tick(20); if (t.error) throw t.error; return t; };
test('песня на аккордах в уроке: после первого целого «Сам» можно дальше, хотя удары не засчитаны; с нотами порог остаётся', async () => {
  const seen = async (song) => { const t = await lessonStart({ song: { ...song, tempo: { green: 240, yellow: 240, red: 240 } }, step: { tempo: 240 } });
    try { await until(() => document.body.dataset.run === '1', 5000); await until(() => document.body.dataset.run !== '1' || t.error, 15000); await tick(500); assert.equal(t.error, undefined); return t.next(); } finally { t.cancel(); } };
  assert.equal(await seen(STRUMMED), true); assert.equal(await seen(SONG), false);
});
test('заправка: песня, пройденная в «Жду», приносит топливо, а сразу нажатое «Дальше» — нет', async () => {
  const play = async (doIt) => { const t = setup({ step: doIt ? { practice: 'wait', _fuel: true } : { perform: true, _fuel: true } }); let go = null; t.ui.setNext = () => new Promise((r) => { go = r; });
    const { run } = await import('../app/js/steps/song.js'); t.done = run(t.stage, t.step, t.app, t.ui);
    try { if (doIt) { await until(() => t.sc()?.now === '1-0'); for (const n of ['1-0', '2-1', '2-3', '1-0']) t.play(freqOf(n)); await until(() => t.sc().view === 'song'); } await until(() => go, 5000); go(); return (await t.done).score; } finally { t.cancel(); } };
  assert.equal(await play(true), 0.5); assert.equal(await play(false), null);
});

test('посторонний звук перед верной нотой не занимает её место: «не та» сменяется попаданием', async () => {
  const slow = { ...SONG, tempo: { green: 100, yellow: 100, red: 100 } };
  const t = await start({ song: slow, step: { together: true, double: true } });
  try {
    await until(() => t.hint?.()?.includes(sfToMidi('1-0')), 5000); // шаг говорит уху, какую ноту ждёт
    await tick(160);
    t.play(freqOf('3-0')); assert.equal(t.sc().wrongs, '1');
    t.play(freqOf('1-0')); assert.deepEqual([t.sc().wrongs, t.sc().hits], ['0', '1']);
  } finally { t.cancel(); }
});

// ---------- «⟲ Заново»: ошибся посреди песни — сразу заново, без реплик и показа ----------
const SLOW = { ...SONG, form: [0, 1, 0, 1], tempo: { green: 120, yellow: 120, red: 120 } };
const shown = (t, l) => { const b = byLabel(t.stage, l); return Boolean(b) && !b.hidden; };
test('во время игры видны только «Стоп» и «Заново»: темп и переключатели прячутся', async () => {
  const t = await start({ song: SLOW });
  try {
    await until(() => shown(t, 'Стоп'));
    assert.deepEqual(['Заново', 'Жду', 'Кусочек'].map((l) => shown(t, l)), [true, false, false]);
    assert.equal(findAll(t.stage, (e) => /sg-tempo|song-tempo|tc-/.test(e.className ?? '') && !e.hidden && e.parentElement?.className?.includes?.('sg-ctl')).length, 0);
  } finally { t.cancel(); }
});
test('«Заново» посреди «Сам»: тот же прогон сразу с отсчёта, без реплик и без остановки', async () => {
  const t = await start({ song: SLOW });
  try {
    await until(() => shown(t, 'Заново')); await tick(150);
    const said = t.said.length;
    byLabel(t.stage, 'Заново').click(); await tick(120);
    assert.ok(shown(t, 'Стоп') && /Стоп/.test(byLabel(t.stage, 'Стоп').textContent), 'прогон идёт, «Играть» не ждём');
    assert.equal(t.said.length, said, 'без реплик');
    assert.ok(findAll(t.stage, (e) => e.className === 'cnt').length === 1, 'снова счёт «1 и 2 и»');
  } finally { t.cancel(); }
});
test('«Заново» в выступлении: сразу новое выступление с отсчётом, без итога и без «Смотри»', async () => {
  const t = await start({ song: SLOW, step: { perform: true, concert: true } });
  try {
    await until(() => shown(t, 'Заново'), 6000); await tick(100);
    const said = t.said.length;
    byLabel(t.stage, 'Заново').click(); await tick(150);
    assert.ok(shown(t, 'Стоп')); assert.equal(t.said.length, said);
    assert.equal(findAll(t.stage, (e) => /sg-result/.test(e.className ?? '') && !e.hidden).length, 0);
  } finally { t.cancel(); }
});

test('голос счёта «раз, два…» загружается заранее и для «Сам», не только для выступления', async () => {
  const t = setup({ song: SLOW }); const pre = []; t.app.voice.preload = (lines) => pre.push(...lines);
  const { run } = await import('../app/js/steps/song.js'); run(t.stage, t.step, t.app, t.ui).catch(() => {});
  try { await tick(30); assert.ok(pre.some((l) => /countIn|^C-count/.test(l?.id ?? '')) || pre.length >= 2, `загружено: ${pre.map((l) => l?.id).join()}`); } finally { t.cancel(); }
});
test('«Жду» (и репетиция) — тоже «идёт игра»: body[data-run], пальчик-подсказка молчит; после прохода признак снят', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0'); assert.equal(document.body.dataset.run, '1', 'ждём ноту — идёт игра');
    for (const n of ['1-0', '2-1', '2-3', '1-0']) t.play(freqOf(n));
    await until(() => t.sc().view === 'song'); await until(() => document.body.dataset.run === undefined, 3000);
  } finally { t.cancel(); }
});
// Выступление: показ «Смотри» — один раз за урок; повтор шага — сразу игра; объяснение и показ заново — по «👀 Покажи» (решение папы 18.12)
const modeOf = (t) => findAll(t.stage, (e) => e.dataset?.mode)[0]?.dataset.mode;
const ids = (t) => t.said.map((l) => l?.id);
async function again(prev, opts) { // тот же урок, тот же app: шаг заново («Шаг заново» у папы или вернулись с корабля)
  const t = setup(opts); t.ui.lesson = prev.ui.lesson; t.ui.info = prev.ui.info;
  const { run } = await import('../app/js/steps/song.js'); t.done = run(t.stage, t.step, prev.app, t.ui); t.done.catch((e) => { t.error = e; }); await tick(20); return t;
}
test('выступление: первый раз — вступление и показ; шаг заново — без речи и показа, сразу репетиция', async () => {
  const t1 = setup({ step: { perform: true } }); t1.ui.lesson = { id: 'Z9' }; t1.ui.info = { index: 4 };
  const { run } = await import('../app/js/steps/song.js'); run(t1.stage, t1.step, t1.app, t1.ui).catch(() => {});
  try { await until(() => modeOf(t1) === 'watch'); assert.ok(ids(t1).includes('x') && ids(t1).includes('C-perf-watch'), ids(t1).join()); } finally { t1.cancel(); }
  const t2 = await again(t1, { step: { perform: true } });
  try {
    await until(() => modeOf(t2) === 'rehearse');
    assert.ok(!ids(t2).includes('x') && !ids(t2).includes('C-perf-watch'), `без вступления и показа: ${ids(t2).join()}`);
    assert.equal(Boolean(byLabel(t2.stage, 'Покажи')?.hidden), false, '«👀 Покажи» есть');
  } finally { t2.cancel(); }
});
test('выступление: «👀 Покажи» — снова объяснение шага и показ', async () => {
  const t1 = setup({ step: { perform: true } }); t1.ui.lesson = { id: 'Z9' }; t1.ui.info = { index: 4 };
  const { run } = await import('../app/js/steps/song.js'); run(t1.stage, t1.step, t1.app, t1.ui).catch(() => {});
  try { await until(() => modeOf(t1) === 'watch'); } finally { t1.cancel(); }
  const t2 = await again(t1, { step: { perform: true } });
  try {
    await until(() => modeOf(t2) === 'rehearse'); byLabel(t2.stage, 'Покажи').click();
    await until(() => modeOf(t2) === 'watch'); assert.deepEqual(ids(t2).filter((i) => i === 'x' || i === 'C-perf-watch'), ['x', 'C-perf-watch']);
  } finally { t2.cancel(); }
});
test('выступление: репетиция уже пройдена в этом уроке — шаг заново сразу выступает (отсчёт и игра)', async () => {
  const t1 = setup({ step: { perform: true } }); t1.ui.lesson = { id: 'Z9' }; t1.ui.info = { index: 4 };
  const { run } = await import('../app/js/steps/song.js'); run(t1.stage, t1.step, t1.app, t1.ui).catch(() => {});
  try {
    await until(() => modeOf(t1) === 'watch'); byLabel(t1.stage, 'Стоп').click();
    await until(() => modeOf(t1) === 'rehearse' && t1.sc()?.now === '1-0', 6000);
    for (const n of ['1-0', '2-1', '2-3', '1-0']) t1.play(freqOf(n));
    await until(() => ids(t1).includes('C-perf-ready'), 4000);
  } finally { t1.cancel(); }
  const t2 = await again(t1, { step: { perform: true } });
  try { await until(() => modeOf(t2) === 'perform'); assert.ok(!ids(t2).includes('C-perf-rehearse'), ids(t2).join()); } finally { t2.cancel(); }
});
test('показ одного урока не отменяет показ в другом уроке', async () => {
  const t1 = setup({ step: { perform: true } }); t1.ui.lesson = { id: 'Z9' }; t1.ui.info = { index: 4 };
  const { run } = await import('../app/js/steps/song.js'); run(t1.stage, t1.step, t1.app, t1.ui).catch(() => {});
  try { await until(() => modeOf(t1) === 'watch'); } finally { t1.cancel(); }
  const t2 = setup({ step: { perform: true } }); t2.ui.lesson = { id: 'Z10' }; t2.ui.info = { index: 4 };
  run(t2.stage, t2.step, t1.app, t2.ui).catch(() => {});
  try { await until(() => modeOf(t2) === 'watch'); } finally { t2.cancel(); }
});

// ---------- подсказки левой руке: «палец соскочил?», «глухо», мини-рука ----------
const tip = (t) => findAll(t.stage, (e) => e.className === 'fret-tip')[0];
const lit = (t) => findAll(t.stage, (e) => e.className === 'sg-hand')[0]?.dataset.lit;
test('песня «Жду»: ждали 2-1, сыграна открытая 59 → показан slip с пальцем 1', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0'); t.play(freqOf('1-0')); await until(() => t.sc().now === '2-1');
    assert.equal(tip(t).hidden, true); t.play(freqOf('2-0'));
    assert.equal(tip(t).hidden, false); assert.deepEqual([tip(t).dataset.kind, tip(t).dataset.finger], ['slip', '1']);
    assert.ok(t.said.some((l) => l.id === 'C-fingers-slip1'));
  } finally { t.cancel(); }
});
test('песня «Жду»: ждали 2-1, сыграна 62 → slip не показан (просто неверная нота)', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0'); t.play(freqOf('1-0')); await until(() => t.sc().now === '2-1');
    t.play(freqOf('2-3')); assert.equal(t.sc().wrongs, '1'); assert.equal(tip(t).hidden, true); assert.equal(t.said.filter((l) => /fingers/.test(l.id ?? '')).length, 0);
  } finally { t.cancel(); }
});
test('«соскочил» не чаще раза в 8 с', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0'); t.play(freqOf('1-0')); await until(() => t.sc().now === '2-1');
    t.play(freqOf('2-0')); t.play(freqOf('2-0')); await tick(900); t.play(freqOf('2-0'));
    assert.equal(t.said.filter((l) => /slip/.test(l.id)).length, 1);
  } finally { t.cancel(); }
});
test('«Жду»: щипок ладовой ноты и тишина — «глухо» с пальцем ноты; открытая нота «глухо» не вызывает', async () => {
  const t = await start({ step: { practice: 'wait' } });
  const frames = async (ms) => { for (let k = 0; k < ms; k += 20) { t.emit('level', { rms: 0.001 }); await tick(20); } };
  try {
    await until(() => t.sc()?.now === '1-0'); t.play(freqOf('1-0')); await frames(500);
    assert.equal(tip(t).hidden, true, 'открытая струна — не глухо');
    await until(() => t.sc().now === '2-1'); t.play(freqOf('2-1')); await frames(500);
    assert.equal(tip(t).hidden, false); assert.deepEqual([tip(t).dataset.kind, tip(t).dataset.finger], ['dull', '1']);
    assert.ok(t.said.some((l) => l.id === 'C-fingers-dull'));
  } finally { t.cancel(); }
});
test('выступление: глухая ладовая нота — подсказки нет', async () => {
  const t = await start({ song: SLOW, step: { perform: true, concert: true } });
  try {
    await until(() => document.body.dataset.run === '1', 6000);
    for (let k = 0; k < 20; k++) { t.play(freqOf('2-1')); t.emit('level', { rms: 0.001 }); await tick(30); t.emit('level', { rms: 0.001 }); await tick(30); }
    assert.equal(tip(t).hidden, true); assert.equal(t.said.filter((l) => /fingers/.test(l.id ?? '')).length, 0);
  } finally { t.cancel(); }
});
test('мини-рука: есть, когда в куске ладовые ноты; подсвечивает палец текущей ладовой ноты; на открытых нотах и без ладов её нет', async () => {
  const t = await start({ step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now === '1-0'); assert.equal(lit(t), '', 'открытая нота — палец не подсвечен');
    assert.equal(findAll(t.stage, (e) => e.className === 'sg-hand')[0].children[0]?.attrs?.viewBox, '15 15 625 420', 'мини-рука — компактная (рамка по руке, без подписей)');
    const host = findAll(t.stage, (e) => e.className === 'sg-scene')[0], akkX = parseInt(document.body.style['--akk-x'], 10);
    assert.equal(parseInt(host.style['--tip-right'], 10), 1280 - akkX + 8, 'карточка «соскочил/глухо» встаёт левее кота, кот её не закрывает');
    t.play(freqOf('1-0')); await until(() => lit(t) === '1'); // 2-1: палец 1
    t.play(freqOf('2-1')); await until(() => lit(t) === '3'); // 2-3: палец 3
  } finally { t.cancel(); }
  const open = { ...SONG, bars: Object.fromEntries(['green', 'yellow', 'red'].map((l) => [l, [[note('1-0'), note('2-0')], [note('3-0'), note('1-0')]]])) };
  const o = await start({ song: open, step: { practice: 'wait' } });
  try { assert.equal(findAll(o.stage, (e) => e.className === 'sg-hand').length, 0); } finally { o.cancel(); }
});

// ---------- финальное ревью I2/I3: «глухо» только там, где оно честно, и голос подсказки не глушит игру ----------
const FRET = { ...SONG, form: [0, 1, 0, 1], tempo: { green: 120, yellow: 120, red: 120 }, bars: Object.fromEntries(['green', 'yellow', 'red'].map((l) => [l, [[note('2-1'), note('2-3')], [note('2-1'), note('2-3')]]])) };
const quietFor = async (t, ms) => { for (let k = 0; k < ms; k += 30) { t.emit('level', { rms: 0.001 }); await tick(30); } };
test('«глухо»: аккорд с ладом в «Жду» — не глухо (у аккорда часто нет одной высоты)', async () => {
  const CH = { ...SONG, bars: Object.fromEntries(['green', 'yellow', 'red'].map((l) => [l, [[{ sf: ['3-0', '2-1', '1-0'], d: 2 }], [{ sf: ['3-0', '2-1', '1-0'], d: 2 }]]])) };
  const t = await start({ song: CH, step: { practice: 'wait' } });
  try {
    await until(() => t.sc()?.now); t.play(freqOf('2-1')); await quietFor(t, 600);
    assert.equal(tip(t).hidden, true);
  } finally { t.cancel(); }
});
test('«глухо» молчит, пока звучит приложение («Вместе»): высоту ребёнка глушит подавитель эха', async () => {
  const t = await start({ song: FRET, step: { together: true } });
  try {
    await until(() => document.body.dataset.run === '1', 6000); await tick(600);
    for (let k = 0; k < 4; k++) { await until(() => t.hint()?.length > 0, 8000); t.play(freqOf('2-1')); await quietFor(t, 450); } // щипок — в окне ноты (после отсчёта)
    assert.equal(tip(t).hidden, true);
  } finally { t.cancel(); }
});
test('«глухо» в «Сам» (приложение молчит): карточка есть, а голоса нет — щипки ребёнка не теряются', async () => {
  const t = await start({ song: FRET, step: { double: false } }); // «Сам»: колокольчик не звучит
  try {
    await until(() => document.body.dataset.run === '1', 6000); await tick(600);
    for (let k = 0; k < 4 && tip(t).hidden; k++) { await until(() => t.hint()?.length > 0, 8000); t.play(freqOf('2-1')); await quietFor(t, 450); }
    assert.equal(tip(t).hidden, false); assert.equal(tip(t).dataset.kind, 'dull');
    assert.equal(t.said.filter((l) => /fingers/.test(l.id ?? '')).length, 0, 'во время прохода — карточка без голоса');
  } finally { t.cancel(); }
});
