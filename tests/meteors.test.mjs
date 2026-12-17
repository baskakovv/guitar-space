// «Метеориты»: узнать ноту и успеть сыграть (app/js/core/meteors.js, app/js/steps/meteors.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMeteors, MAX_FALLS } from '../app/js/core/meteors.js';
import { sfToMidi, midiToFreq } from '../app/js/core/notes.js';
import { staffStep } from '../app/js/ui/staff.js';
import { fakeDom, findAll, byLabel } from './fixtures/fake-dom.mjs';
import { emptyState } from '../app/js/store/progress.js';

const f = (sf) => midiToFreq(sfToMidi(sf));
const game = (o = {}) => createMeteors({ targets: ['1-0', '2-0', '3-0'], rounds: 4, fallMs: 8000, seed: 1, ...o });
const lowest = (g) => [...g.view().active].sort((a, b) => b.y - a.y)[0];

test('верная нота сбивает нижний подходящий', () => {
  const g = game({ targets: ['1-0', '2-0'], rounds: 6 }); for (let t = 0; t <= 7000; t += 100) g.tick(t);
  const before = g.view().active; assert.ok(before.length >= 2); const low = lowest(g);
  const r = g.feed(f(low.sf), 7000); assert.equal(r.hit.id, low.id); assert.ok(!g.view().active.some((m) => m.id === low.id)); assert.equal(g.view().done, 1);
});
test('одинаковые цели не идут подряд, если есть из чего выбрать', () => {
  for (let seed = 0; seed < 20; seed++) { const g = game({ rounds: 12, seed }); const q = g.order(); assert.equal(q.length, 12); for (let i = 1; i < q.length; i++) assert.notEqual(q[i], q[i - 1]); }
  assert.deepEqual(game({ targets: ['1-0'], rounds: 3 }).order(), ['1-0', '1-0', '1-0']);
});
test('неверная нота ничего не сбивает; дозвучавшая после попадания — не ошибка', () => {
  const g = game(); g.tick(0); g.tick(1000); const m = lowest(g), other = ['1-0', '2-0', '3-0'].find((x) => x !== m.sf);
  const w = g.feed(f(other), 1000); assert.equal(w.hit, null); assert.equal(w.wrong.sf, m.sf); assert.equal(g.view().active.length, 1);
  g.feed(f(m.sf), 1200); g.tick(1300); const n = lowest(g); assert.notEqual(n.sf, m.sf);
  assert.equal(g.feed(f(m.sf), 1500).wrong, null); assert.ok(g.feed(f(m.sf), 4000).wrong);
  assert.deepEqual(g.feed(null, 4100), { hit: null, wrong: null });
});
test('упавший возвращается медленнее в 1,3 раза, жизней нет; после трёх падений улетает мимо', () => {
  const g = game({ targets: ['1-0'], rounds: 1 }); g.tick(0); const falls = []; let t = 0;
  while (!g.view().finished && t < 200000) { t += 50; const r = g.tick(t); falls.push(...r.fallen.map((m) => ({ t, fallMs: m.fallMs }))); }
  assert.equal(falls.length, MAX_FALLS); assert.ok(Math.abs(falls[1].fallMs / falls[0].fallMs - 1.3) < 0.01); assert.equal(g.score(), 0);
});
test('пауза на десять секунд не сдвигает падение', () => {
  const g = game(); g.tick(0); g.tick(2000); const y = lowest(g).y; g.pause(2000); g.tick(9000); g.resume(12000); g.tick(12000); assert.ok(Math.abs(lowest(g).y - y) < 1e-9);
  g.tick(12800); assert.ok(Math.abs(lowest(g).y - y - 0.1) < 1e-9);
});
test('оценка — сбитые с первого раза', () => {
  const g = game({ targets: ['1-0', '2-0'], rounds: 2 }); g.tick(0); const a = lowest(g); g.feed(f(a.sf), 100); g.tick(200); const b = lowest(g); g.feed(f(b.sf === '1-0' ? '2-0' : '1-0'), 2000); g.feed(f(b.sf), 2100);
  assert.equal(g.view().finished, true); assert.equal(g.score(), 0.5);
});
test('место на нотном стане: гитара пишется октавой выше', () => {
  assert.equal(staffStep(sfToMidi('1-0')), 7); // ми второй октавы — верхний промежуток
  assert.equal(staffStep(sfToMidi('3-0')), 2); // соль — вторая линейка
  assert.equal(staffStep(sfToMidi('2-1')), 5); assert.equal(staffStep(sfToMidi('6-0')), -7);
});

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8')), tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = performance.now(); while (!fn()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${fn}`); await tick(3); } };
function setup(step, mic = 'ok') {
  const mk = fakeDom(); document.createElementNS = (_, tag) => { const e = mk(tag); e.animate = () => ({ cancel() {} }); return e; };
  globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 8); globalThis.cancelAnimationFrame = clearTimeout;
  let s = emptyState(), alive = true, next = null; const subs = [], cancels = [], said = [];
  const app = { dev: false, today: () => '2026-12-17', content: { common }, progress: { get: () => s, update: (u) => { s = u(s); } }, akkordiy: { talking: false }, audio: { synth: { chime() {}, cancel() {} } },
    mic: { state: mic, on: (t, fn) => { subs.push([t, fn]); return () => subs.splice(subs.findIndex((x) => x[1] === fn), 1); }, listening() {} } };
  const ui = { alive: () => alive, layout() {}, pose() {}, showDadTip() {}, idleHint() {}, onCancel: (fn) => cancels.push(fn), onExplain() {}, later: (ms, fn) => setTimeout(() => alive && fn(), ms), say: async (l) => { said.push(l.id); }, setNext: () => new Promise((r) => { next = r; }) };
  return { app, ui, subs, said, stage: document.createElement('div'), step, skills: () => s.skills, waiting: () => next, cancel: () => { alive = false; cancels.forEach((c) => c()); }, play: (sf) => subs.filter(([t]) => t === 'onset').forEach(([, fn]) => fn({ freq: f(sf), tMs: performance.now() })) };
}
const STEP = { type: 'meteors', prompt: { id: 'x', text: 'x' }, targets: ['1-0', '2-1'], rounds: 2, fallSec: 8, label: 'note' };
const rocks = (t) => findAll(t.stage, (e) => /(^| )me-rock( |$)/.test(e.className));
test('шаг: сыграл — метеорит лопнул, навык записан, в конце оценка', async () => {
  const t = setup(STEP), { run } = await import('../app/js/steps/meteors.js'); const p = run(t.stage, t.step, t.app, t.ui);
  for (let k = 0; k < 2; k++) { await until(() => rocks(t).some((e) => e.dataset.sf && !e.dataset.boom)); t.play(rocks(t).find((e) => !e.dataset.boom).dataset.sf); await tick(20); }
  await until(() => t.waiting()); t.waiting()(); assert.equal((await p).score, 1); assert.deepEqual(Object.keys(t.skills()).sort(), ['n:1-0', 'n:2-1']); t.cancel(); assert.equal(t.subs.length, 0);
});
test('шаг без микрофона: «Получилось ✓» сбивает нижний, оценки нет', async () => {
  const t = setup(STEP, 'denied'), { run } = await import('../app/js/steps/meteors.js'); const p = run(t.stage, t.step, t.app, t.ui);
  for (let k = 0; k < 2; k++) { await until(() => rocks(t).some((e) => !e.dataset.boom)); byLabel(t.stage, 'Получилось').click(); await tick(20); }
  await until(() => t.waiting()); t.waiting()(); assert.equal((await p).score, null); t.cancel();
});
