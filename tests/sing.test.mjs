// «Голос-ракета»: поём ноты (app/js/core/sing.js, app/js/steps/sing.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSing, GIVE_UP_MS } from '../app/js/core/sing.js';
import { midiToFreq, sfToMidi } from '../app/js/core/notes.js';
import { fakeDom, findAll, byLabel } from './fixtures/fake-dom.mjs';

const cents = (midi, c = 0) => midiToFreq(midi + c / 100);
/** Тянем ноту: кадр каждые 30 мс. */
const hold = (g, freq, from, ms) => { let r; for (let t = from; t <= from + ms; t += 30) { r = g.feed(freq, t); if (r.done) return { ...r, t }; } return r; };

test('нота засчитана после 600 мс удержания в пределах 80 центов', () => {
  const g = createSing({ midis: [64, 67] });
  assert.equal(hold(g, cents(64, 75), 0, 480).done, false); assert.equal(g.current().idx, 0); assert.ok(g.current().progress > 0.7);
  assert.equal(hold(g, cents(64, -75), 510, 200).done, true); assert.equal(g.current().idx, 1);
  assert.equal(hold(g, cents(67, 120), 2000, 900).done, false);
});
test('октавой ниже и выше — тоже верно', () => { for (const m of [52, 76, 40]) assert.equal(hold(createSing({ midis: [64] }), cents(m), 0, 700).done, true, String(m)); });
test('скачок мимо короче 150 мс удержания не сбрасывает, длинный — сбрасывает', () => {
  const g = createSing({ midis: [64] }); hold(g, cents(64), 0, 390); g.feed(cents(69), 420); g.feed(cents(69), 480); assert.equal(hold(g, cents(64), 510, 240).done, true);
  const h = createSing({ midis: [64] }); hold(h, cents(64), 0, 390); hold(h, cents(69), 420, 240); assert.equal(hold(h, cents(64), 700, 300).done, false);
});
test('тишина посреди ноты дольше 150 мс — начинаем тянуть заново', () => { const g = createSing({ midis: [64] }); hold(g, cents(64), 0, 390); assert.equal(hold(g, cents(64), 3000, 300).done, false); });
test('высота ракеты: сколько полутонов до ноты, в пределах половины октавы', () => {
  const g = createSing({ midis: [64] }); assert.ok(Math.abs(g.feed(cents(66), 0).height - 2) < 1e-6); assert.ok(Math.abs(g.feed(cents(50), 10).height + 2) < 1e-6); assert.equal(g.feed(cents(64), 20).on, true);
});
test('двенадцать секунд без попадания — летим к следующей ноте', () => {
  const g = createSing({ midis: [64, 67] }); g.begin(1000); assert.equal(g.tick(1000 + GIVE_UP_MS - 1).gaveUp, false); assert.equal(g.tick(1000 + GIVE_UP_MS).gaveUp, true); assert.equal(g.current().idx, 1);
  g.begin(20000); hold(g, cents(67), 20000, 700); assert.equal(g.result(), 0.5); assert.equal(g.current(), null);
});

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8')), tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = performance.now(); while (!fn()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${fn}`); await tick(3); } };
async function play(step, { mic = 'ok', sing = true } = {}) {
  fakeDom(); globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 8); globalThis.cancelAnimationFrame = clearTimeout;
  let alive = true, next = null, muted = 0; const subs = [], cancels = [], plucks = [];
  const app = { dev: false, silent: true, content: { common }, progress: { get: () => ({ settings: {} }), update() {} }, akkordiy: { talking: false }, audio: { ctx: { currentTime: 0 }, synth: { chime() {}, cancel() {}, pluck: (m) => plucks.push(m) } },
    mic: { state: mic, on: (t, fn) => { subs.push([t, fn]); return () => subs.splice(subs.findIndex((x) => x[1] === fn), 1); }, listening() {}, mute() { muted++; }, unmute() {} } };
  const ui = { alive: () => alive, layout() {}, pose() {}, showDadTip() {}, idleHint() {}, onCancel: (fn) => cancels.push(fn), onExplain() {}, later: (ms, fn) => setTimeout(() => alive && fn(), Math.min(ms, 30)), say: async () => {}, setNext: () => new Promise((r) => { next = r; }) };
  const stage = document.createElement('div'); const { run } = await import('../app/js/steps/sing.js');
  const p = run(stage, { type: 'sing', prompt: { id: 'x', text: 'x' }, ...step }, app, ui); let fake = performance.now();
  if (sing) await (async () => { while (!next) { await tick(4); const tg = findAll(stage, (e) => e.dataset.now === '1')[0]; if (tg) for (let k = 0; k < 5; k++) { fake = Math.max(fake + 60, performance.now()); subs.filter(([t]) => t === 'note').forEach(([, fn]) => fn({ freq: cents(sfToMidi(tg.dataset.sf)), tMs: fake, clarity: 0.95 })); } } })();
  return { stage, p, plucks, muted: () => muted, waiting: () => next, finish: () => next(), cancel: () => { alive = false; cancels.forEach((c) => c()); }, subs };
}
test('без оценок: спел — радость, но звёзд нет; образец звучит до пения, микрофон в это время глух', async () => {
  const t = await play({ notes: ['1-0', '2-1'], rated: false }); assert.deepEqual(t.plucks, [64, 60]); assert.ok(t.muted() >= 2); t.finish(); assert.equal((await t.p).score, null); t.cancel(); assert.equal(t.subs.length, 0);
});
test('с оценкой: спел всё — полный балл', async () => { const t = await play({ notes: ['1-0', '2-1'], rated: true }); t.finish(); assert.equal((await t.p).score, 1); t.cancel(); });
test('без микрофона — «Спели ✓», оценки нет', async () => {
  const t = await play({ notes: ['1-0', '2-1'], rated: true }, { mic: 'denied', sing: false });
  for (let k = 0; k < 2; k++) { await until(() => { const b = byLabel(t.stage, 'Спели'); return b && !b.hidden; }); byLabel(t.stage, 'Спели').click(); await tick(10); }
  await until(() => t.waiting()); t.finish(); assert.equal((await t.p).score, null); t.cancel();
});
