// Шаг press «Как прижимать струну»: сцены анимации (app/js/ui/visuals/press-scene.js), звуки лада (app/js/audio/fret-sounds.js),
// проверка урока (core/lesson.js) и порядок шага (app/js/steps/press.js): реплика → анимация → «🔁 Ещё раз» / «Дальше ▶».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLesson, estimateSeconds, voiceLines, STEP_TYPES, PRESS_SCENE_IDS } from '../app/js/core/lesson.js';
import { BUILT_STEPS } from '../app/js/ui/lesson-player.js';
import { PRESS_SCENES } from '../app/js/ui/visuals/press-scene.js';
import { FRET_SOUNDS, renderFretSound, playFretSound } from '../app/js/audio/fret-sounds.js';
import { fakeDom, findAll, textOf } from './fixtures/fake-dom.mjs';

const line = (id, text = 'Смотри') => ({ id, text });
const lesson = (step) => ({ id: 'Z11', planet: 'zima', title: 'Проба', kind: 'new', steps: [{ type: 'press', block: 'new', ...step }, { type: 'finish', block: 'final' }] });
const errs = (step) => validateLesson(lesson(step)).filter((e) => /\(press\)/.test(e));

// ---------- проверка урока ----------
test('press: тип известен проверке и плееру', () => {
  assert.ok(STEP_TYPES.includes('press'));
  assert.ok(BUILT_STEPS.includes('press'));
  assert.deepEqual(PRESS_SCENE_IDS, ['rule', 'shape', 'spot']);
});

test('press: сцены из списка и реплика у каждой — ошибок нет; реплики видит озвучка; длительность считается', () => {
  const step = { scenes: [{ id: 'rule', line: line('Z11-p1') }, { id: 'shape', line: line('Z11-p2') }, { id: 'spot', line: line('Z11-p3') }] };
  assert.deepEqual(errs(step), []);
  assert.deepEqual(voiceLines(lesson(step)).map((l) => l.id), ['Z11-p1', 'Z11-p2', 'Z11-p3']);
  assert.ok(estimateSeconds(lesson(step)) >= 30);
});

test('press: неизвестная сцена — ошибка с её именем', () => {
  const e = errs({ scenes: [{ id: 'rule', line: line('Z11-p1') }, { id: 'dance', line: line('Z11-p2') }] });
  assert.equal(e.length, 1); assert.match(e[0], /dance/);
});

test('press: нет сцен, нет реплики, чужой id реплики — ошибки', () => {
  assert.match(errs({}).join(), /scenes/);
  assert.match(errs({ scenes: [] }).join(), /scenes/);
  assert.match(errs({ scenes: [{ id: 'rule' }] }).join(), /реплик/);
  assert.match(errs({ scenes: [{ id: 'rule', line: line('K1-01') }] }).join(), /Z11-/);
});

// ---------- сцены ----------
const byId = Object.fromEntries(PRESS_SCENES.map((sc) => [sc.id, sc]));

test('сцены: rule и spot — сверху, shape — сбоку; список совпадает с проверкой урока', () => {
  assert.deepEqual(PRESS_SCENES.map((sc) => sc.id), PRESS_SCENE_IDS);
  assert.equal(byId.rule.view, 'top'); assert.equal(byId.shape.view, 'side'); assert.equal(byId.spot.view, 'top');
});

test('spot: три положения пальца — далеко (дребезг), на полоске (глухо), сразу перед ней (звенит ✓)', () => {
  const sounding = byId.spot.beats.filter((b) => b.sound);
  assert.deepEqual(sounding.map((b) => b.pos), ['far', 'on', 'near']);
  assert.deepEqual(sounding.map((b) => b.sound), ['buzz', 'dull', 'ring']);
  assert.deepEqual(sounding.map((b) => b.mark), ['bad', 'bad', 'ok']);
});

test('rule: пальцы 1-2-3 встают на лады 1-2-3 и стоят; для контраста один палец прыгает ✗', () => {
  const land = byId.rule.beats.filter((b) => b.finger && b.fret);
  assert.deepEqual(land.map((b) => [b.finger, b.fret]), [[1, 1], [2, 2], [3, 3]]);
  assert.ok(byId.rule.beats.some((b) => b.id === 'stay' && b.mark === 'ok'));
  const jump = byId.rule.beats.find((b) => b.mark === 'bad');
  assert.equal(jump.finger, 1); assert.deepEqual(jump.frets, [1, 2, 3]);
  assert.equal(byId.rule.beats.at(-1).mark, 'ok', 'сцена кончается верной картинкой');
});

test('shape: «домик», кончик, большой палец за грифом, короткий ноготь', () => {
  const ids = byId.shape.beats.map((b) => b.id);
  for (const k of ['arch', 'tip', 'thumb', 'nail']) assert.ok(ids.includes(k), k);
});

test('подписи короткие: до 22 знаков и до 4 слов (ребёнок читает по слогам)', () => {
  for (const sc of PRESS_SCENES) for (const b of sc.beats) {
    assert.ok(b.text && b.text.length <= 22, `${sc.id}/${b.id}: «${b.text}»`);
    assert.ok(b.text.split(/\s+/).filter((w) => w !== '—').length <= 4, `${sc.id}/${b.id}`);
    if (b.sound) assert.ok(FRET_SOUNDS.includes(b.sound));
  }
});

// ---------- звуки лада ----------
const SR = 22050;
const rms = (a, t0, t1) => { const i0 = Math.floor(t0 * SR), i1 = Math.min(a.length, Math.floor(t1 * SR)); let q = 0; for (let i = i0; i < i1; i++) q += a[i] * a[i]; return Math.sqrt(q / Math.max(1, i1 - i0)); };
/** Доля «шершавости»: энергия разности соседних сэмплов к энергии сигнала (чем больше, тем ярче/дребезжаще). */
const rough = (a, t0, t1) => { const i0 = Math.floor(t0 * SR), i1 = Math.floor(t1 * SR); let d = 0, e = 0; for (let i = i0 + 1; i < i1; i++) { d += (a[i] - a[i - 1]) ** 2; e += a[i] * a[i]; } return d / e; };

test('звуки лада: ring — обычный щипок, dull — короткий (~0,15 с) и глухой, buzz — с дребезгом', () => {
  assert.deepEqual(FRET_SOUNDS, ['ring', 'dull', 'buzz']);
  const f = 220;
  const ring = renderFretSound('ring', f, SR), dull = renderFretSound('dull', f, SR), buzz = renderFretSound('buzz', f, SR);
  for (const a of [ring, dull, buzz]) { assert.ok(a.every(Number.isFinite)); assert.ok(Math.max(...a.map(Math.abs)) <= 1.0001); }
  assert.ok(ring.length / SR >= 1.5, 'ring звенит долго');
  assert.ok(dull.length / SR >= 0.1 && dull.length / SR <= 0.22, `dull ${dull.length / SR} с`);
  assert.ok(rms(dull, 0.1, 0.15) < 0.25 * rms(ring, 0.1, 0.15), 'dull гаснет быстро');
  assert.ok(rough(dull, 0, 0.1) < rough(ring, 0, 0.1), 'dull глуше (темнее) обычного');
  assert.ok(rough(buzz, 0.02, 0.4) > 1.5 * rough(ring, 0.02, 0.4), 'buzz шершавее обычного');
  assert.ok(buzz.length / SR >= 0.6);
  assert.throws(() => renderFretSound('boom', f, SR), /boom/);
});

function fakeCtx() {
  const log = { starts: [], connects: [], buffers: 0 };
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = (kind) => ({ kind, gain: param(), connect(n) { log.connects.push([kind, n.kind ?? n]); return n; }, disconnect() {}, start(t) { log.starts.push(t); }, stop() {} });
  const ctx = { sampleRate: SR, currentTime: 0, log,
    createBuffer: (ch, len, sr) => { log.buffers++; const d = new Float32Array(len); return { duration: len / sr, length: len, getChannelData: () => d }; },
    createBufferSource: () => node('src'), createGain: () => node('gain') };
  return ctx;
}

test('playFretSound: звук в нужный момент через свой выход; буфер на ноту и вид звука один', () => {
  const ctx = fakeCtx(), out = { kind: 'out' };
  const a = playFretSound(ctx, out, 'buzz', 59, 1.25);
  assert.deepEqual(ctx.log.starts, [1.25]);
  assert.ok(ctx.log.connects.some(([, to]) => to === 'out'), 'идёт в out');
  assert.ok(a.duration > 0.5 && typeof a.stop === 'function');
  playFretSound(ctx, out, 'buzz', 59, 2); playFretSound(ctx, out, 'dull', 59, 2);
  assert.equal(ctx.log.buffers, 2, 'buzz 59 из кэша');
  assert.throws(() => playFretSound(ctx, out, 'clap', 59, 0), /clap/);
});

// ---------- сцена и шаг на подделках ----------
// Кадры идут «быстро»: каждый вызов requestAnimationFrame двигает часы на 250 мс — сцена в 12 с проходит за доли секунды.
function fakeFrames() {
  let vt = 0;
  globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn((vt += 250)), 0);
  globalThis.cancelAnimationFrame = clearTimeout;
}
function fakeApp() {
  const ctx = fakeCtx();
  return { silent: false, progress: { get: () => ({ settings: { musicVolume: 1 } }) }, audio: { ctx, master: { kind: 'master' }, playlog: { note() {} } } };
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error(`не дождались: ${fn}`); await tick(2); } };

test('сцена: каждая проигрывается до конца; в spot звуки идут buzz → dull → ring, подписи крупные', async () => {
  const mk = fakeDom(); document.createElementNS = (_, tag) => mk(tag); fakeFrames();
  const { createPressScene } = await import('../app/js/ui/visuals/press-scene.js');
  const el = document.createElement('div'), ev = [];
  const sc = createPressScene(el, { app: fakeApp(), onEvent: (e) => ev.push(e) });
  await sc.play('spot');
  assert.deepEqual(ev.filter((e) => e.type === 'sound').map((e) => e.kind), ['buzz', 'dull', 'ring']);
  assert.match(textOf(el), /У полоски/);
  ev.length = 0; await sc.play('rule');
  const notes = ev.filter((e) => e.type === 'sound');
  assert.ok(notes.length >= 6 && notes.every((e) => e.kind === 'ring'), 'лесенка и прыжки звучат');
  assert.deepEqual(ev.filter((e) => e.type === 'beat').map((e) => e.beat.id), PRESS_SCENES[0].beats.map((b) => b.id));
  await sc.play('shape');
  assert.equal(el.dataset.scene, 'shape'); assert.equal(el.dataset.state, 'done');
  await assert.rejects(sc.play('dance'), /dance/);
  sc.destroy();
});

test('сцена: stop() посреди — промис завершается сразу, звуков дальше нет', async () => {
  const mk = fakeDom(); document.createElementNS = (_, tag) => mk(tag); fakeFrames();
  const { createPressScene } = await import('../app/js/ui/visuals/press-scene.js');
  const el = document.createElement('div'), ev = [];
  const sc = createPressScene(el, { app: fakeApp(), onEvent: (e) => ev.push(e) });
  const p = sc.play('rule');
  await until(() => ev.some((e) => e.type === 'sound'));
  sc.stop(); await p;
  const n = ev.length; await tick(60);
  assert.equal(ev.length, n);
  sc.destroy();
});

async function mountStep(scenes) {
  const mk = fakeDom(); document.createElementNS = (_, tag) => mk(tag); fakeFrames();
  let alive = true, nextR = null, result;
  const said = [], cancels = [], poses = [], log = { setNext: 0 };
  const ui = { alive: () => alive, layout() {}, pose: (p) => poses.push(p), showDadTip() {}, hotkeys: { bind: () => () => {} },
    onCancel: (f) => cancels.push(f), later: (ms, f) => setTimeout(() => alive && f(), ms),
    say: async (l) => { if (alive) said.push(l.id); await tick(1); },
    setNext: () => { log.setNext++; return new Promise((r) => { nextR = r; }); } };
  const stage = document.createElement('div');
  const { run } = await import('../app/js/steps/press.js');
  const p = run(stage, { type: 'press', scenes }, fakeApp(), ui).then((r) => { result = r; });
  const sceneEl = () => findAll(stage, (e) => /(^| )pr-scene( |$)/.test(e.className))[0];
  const again = () => findAll(stage, (e) => e.tag === 'button' && /Ещё раз/.test(textOf(e)))[0];
  return { stage, said, poses, log, p, result: () => result, sceneEl, again,
    waitButtons: () => until(() => nextR && again() && !again().hidden && sceneEl().dataset.state === 'done'),
    next: () => { const r = nextR; nextR = null; r(); }, cancel: () => { alive = false; cancels.forEach((f) => f()); } };
}

test('шаг: реплики по порядку, после анимации «Ещё раз» и «Дальше»; повтор без реплики; конец — {score:null}', async () => {
  const t = await mountStep([{ id: 'rule', line: line('Z11-a') }, { id: 'spot', line: line('Z11-b') }]);
  await t.waitButtons();
  assert.deepEqual(t.said, ['Z11-a']); assert.equal(t.sceneEl().dataset.scene, 'rule');
  t.again().click();
  assert.equal(t.again().hidden, true, 'на время повтора кнопки нет');
  await until(() => t.sceneEl().dataset.state === 'playing');
  await t.waitButtons();
  assert.deepEqual(t.said, ['Z11-a'], 'повтор без реплики');
  t.next();
  await until(() => t.said.length === 2); assert.deepEqual(t.said, ['Z11-a', 'Z11-b']);
  await t.waitButtons(); assert.equal(t.sceneEl().dataset.scene, 'spot');
  t.next(); await t.p;
  assert.deepEqual(t.result(), { score: null });
  t.cancel();
});

test('шаг: «Дальше» во время повтора — сразу к следующей сцене', async () => {
  const t = await mountStep([{ id: 'spot', line: line('Z11-a') }, { id: 'shape', line: line('Z11-b') }]);
  await t.waitButtons();
  const nextNow = t.next; // «Дальше» остаётся на экране и во время повтора
  t.again().click(); await until(() => t.sceneEl().dataset.state === 'playing');
  nextNow();
  await until(() => t.said.length === 2);
  await until(() => t.sceneEl().dataset.scene === 'shape');
  t.cancel();
});

test('шаг: уход посреди анимации — дальше ни реплик, ни звуков', async () => {
  const t = await mountStep([{ id: 'rule', line: line('Z11-a') }, { id: 'spot', line: line('Z11-b') }]);
  await until(() => t.sceneEl()?.dataset.state === 'playing');
  t.cancel(); await tick(80);
  assert.deepEqual(t.said, ['Z11-a']);
});
